//! Model-written prose with local source-reference checks and one atomic save.
use super::{
    generation::{check_cancel, Generation},
    igenco_meeting, names,
    parts::{self, SourceSnapshot},
    prompt, validation, JobInput, Summary, SummaryStore,
};
use crate::{
    errors::{Result, VeloError},
    storage::settings_store::SummaryFormat,
    transcript::TranscriptSegment,
};
use std::{
    sync::atomic::AtomicBool,
    time::{SystemTime, UNIX_EPOCH},
};

// A gateway can impose a smaller input limit than the configured model window.
// Reuse the bounded split path and keep already accepted excerpts.
fn can_split(code: &str) -> bool {
    matches!(code, "summary_context_limit" | "summary_output_limit")
}

// A short opening can mislead transcription language detection. Count distinct
// utterances so repeated captions cannot outweigh the meeting itself.
fn meeting_language<'a>(
    configured: &str,
    detected: &str,
    rows: impl Iterator<Item = &'a str>,
) -> String {
    let fallback = prompt::resolve_language(configured, detected);
    if configured != "auto" || !matches!(fallback.as_str(), "auto" | "th" | "en") {
        return fallback;
    }
    let mut seen = std::collections::HashSet::new();
    let (mut thai, mut latin, mut total) = (0usize, 0usize, 0usize);
    for row in rows.map(str::trim).filter(|row| seen.insert(*row)) {
        for c in row.chars().filter(|c| c.is_alphabetic()) {
            total += 1;
            thai += usize::from(('ก'..='๎').contains(&c));
            latin += usize::from(c.is_ascii_alphabetic());
        }
    }
    if thai >= 40 && thai * 3 >= total * 2 {
        "th".into()
    } else if fallback == "th" && latin >= 40 && latin * 4 >= total * 3 {
        "en".into()
    } else {
        fallback
    }
}

pub async fn run(
    store: &SummaryStore,
    input: &JobInput,
    cancel: &AtomicBool,
    progress: impl Fn(&str, usize, usize),
) -> Result<Summary> {
    run_internal(store, input, cancel, progress, false, None).await
}

pub async fn run_meeting(
    store: &SummaryStore,
    input: &JobInput,
    cancel: &AtomicBool,
    progress: impl Fn(&str, usize, usize),
) -> Result<Summary> {
    run_internal(store, input, cancel, progress, true, None).await
}

fn transcript_excerpts(rows: &[TranscriptSegment], thai: bool) -> Option<String> {
    let mut seen = std::collections::HashSet::new();
    let distinct: Vec<_> = rows
        .iter()
        .enumerate()
        .filter_map(|(index, row)| {
            let text = row.text.split_whitespace().collect::<Vec<_>>().join(" ");
            (!text.is_empty() && seen.insert(text.clone())).then_some((index, text))
        })
        .collect();
    let count = distinct.len().min(6);
    if count == 0 {
        return None;
    }
    let mut result = if thai {
        "## ข้อความจากบทถอดเสียง

### สรุป AI ไม่ผ่านการตรวจอ้างอิง

"
        .to_owned()
    } else {
        "## Transcript excerpts

### AI summary could not verify its citations

"
        .to_owned()
    };
    for i in 0..count {
        let (index, text) = &distinct[i * (distinct.len() - 1) / count.saturating_sub(1).max(1)];
        let mut chars = text.chars();
        let excerpt: String = chars
            .by_ref()
            .take(240)
            .collect::<String>()
            .replace('[', "［")
            .replace(']', "］");
        let ellipsis = if chars.next().is_some() { "…" } else { "" };
        result.push_str(&format!(
            "- “{excerpt}{ellipsis}” [{}]\n",
            super::chunk::source_id(*index)
        ));
    }
    Some(result)
}

pub(super) async fn run_internal(
    store: &SummaryStore,
    input: &JobInput,
    cancel: &AtomicBool,
    progress: impl Fn(&str, usize, usize),
    live_meeting: bool,
    source_created_at: Option<u64>,
) -> Result<Summary> {
    let started = std::time::Instant::now();
    check_cancel(cancel)?;
    let snapshot = SourceSnapshot::new(&input.segments, &input.settings.base_url)?;
    let mut resolved = input.clone();
    resolved.settings.language = meeting_language(
        &input.settings.language,
        &input.transcript_language,
        input.segments.iter().map(|row| row.text.as_str()),
    );
    let mut session = Generation::new(&resolved, cancel);
    let meeting_retry = live_meeting && resolved.settings.format != SummaryFormat::Custom;
    if meeting_retry {
        session.enable_live_meeting_retry();
    }
    let mut excerpts = false;
    let all = snapshot.packet(std::slice::from_ref(&(0..snapshot.len())))?;
    let mut direct_limited = false;
    let thai_gateway = igenco_meeting::enabled(&resolved.settings);
    let budget = if thai_gateway {
        igenco_meeting::budget(all.text.len())
    } else {
        usize::MAX
    };
    let direct = if all.text.len() <= budget && session.fits(&all.text, false, false) {
        progress("writing_summary", 0, 1);
        match session.generate(&all.text, &all.labels, false, false).await {
            Ok(text) => Some(text),
            Err(VeloError::Summary(code)) if can_split(&code) && snapshot.len() > 1 => {
                direct_limited = true;
                None
            }
            Err(VeloError::Summary(code))
                if meeting_retry
                    && code == "live_meeting_invalid_sources"
                    && store.load(&input.path).is_none() =>
            {
                excerpts = true;
                Some(
                    transcript_excerpts(&input.segments, resolved.settings.language == "th")
                        .ok_or(VeloError::Summary(code))?,
                )
            }
            Err(error) => return Err(error),
        }
    } else {
        None
    };
    let markdown = if let Some(text) = direct {
        if thai_gateway {
            igenco_meeting::assemble(&[text])
        } else {
            text
        }
    } else {
        let mut pending = parts::partition(&snapshot, |packet| {
            (packet.text.len() <= budget || packet.labels.len() == 1)
                && session.fits(&packet.text, true, false)
        })?;
        if direct_limited && pending.len() == 1 {
            pending = Vec::from(parts::split(&snapshot, &pending[0], 1, |packet| {
                session.fits(&packet.text, true, false)
            })?);
        }
        let mut notes = Vec::new();
        let mut labels = std::collections::BTreeSet::new();
        let mut index = 0;
        while index < pending.len() {
            check_cancel(cancel)?;
            progress("writing_parts", index, pending.len());
            let packet = snapshot.packet(&pending[index].ranges())?;
            match session
                .generate(&packet.text, &packet.labels, true, false)
                .await
            {
                Ok(text) => {
                    labels.extend(
                        validation::note_labels(&text)
                            .into_iter()
                            .map(str::to_owned),
                    );
                    notes.push(text);
                    index += 1;
                }
                Err(VeloError::Summary(code))
                    if can_split(&code) && pending[index].owned.len() > 1 =>
                {
                    let children =
                        parts::split(&snapshot, &pending[index], pending.len(), |packet| {
                            session.fits(&packet.text, true, false)
                        })?;
                    pending.splice(index..index + 1, children);
                }
                Err(error) => return Err(error),
            }
        }
        parts::validate_coverage(&pending, &snapshot)?;
        progress("assembling_summary", 0, 1);
        if thai_gateway {
            igenco_meeting::assemble(&notes)
        } else {
            // One combination, never a recursive reduction or an AI approval gate.
            match session
                .generate(&notes.join("\n\n"), &labels, false, true)
                .await
            {
                Ok(text) => text,
                Err(VeloError::Summary(code))
                    if (can_split(&code) || code == "summary_gateway_invalid_sources")
                        && resolved.settings.format
                            != crate::storage::settings_store::SummaryFormat::Custom =>
                {
                    // Completed excerpts are useful on their own. Keep every word
                    // when a single final answer fails validation or cannot fit; never recursively
                    // summarize the summaries or reuse a truncated final response.
                    let thai = resolved.settings.language == "th";
                    let key_points = resolved.settings.format
                        == crate::storage::settings_store::SummaryFormat::KeyPoints;
                    let (prefix, level) = match (key_points, thai) {
                        (true, true) => ("## ประเด็นสำคัญ\n\n", "###"),
                        (true, false) => ("## Key points\n\n", "###"),
                        (false, _) => ("", "##"),
                    };
                    tracing::debug!(
                        parts = notes.len(),
                        reason = code,
                        "assembled complete excerpts locally"
                    );
                    format!(
                        "{prefix}{}",
                        notes
                            .iter()
                            .enumerate()
                            .map(|(i, text)| format!(
                                "{level} {} {}\n\n{text}",
                                if thai {
                                    "ช่วงที่"
                                } else {
                                    "Part"
                                },
                                i + 1
                            ))
                            .collect::<Vec<_>>()
                            .join("\n\n")
                    )
                }
                Err(error) => return Err(error),
            }
        }
    };
    progress("checking_references", 0, 1);
    let markdown = if excerpts {
        markdown
    } else {
        names::normalize(&markdown, &input.segments, &input.vocabulary)
    };
    let all = snapshot.packet(std::slice::from_ref(&(0..snapshot.len())))?;
    let (markdown, omitted) = if resolved.settings.language == "th" && !excerpts {
        super::generation::review_lines(&markdown, &input.segments, &input.vocabulary)
    } else {
        (markdown, 0)
    };
    let labels = all.labels.iter().map(String::as_str).collect();
    if omitted > 0 && validation::blocks(&markdown).is_empty() {
        return Err(VeloError::Summary("summary_thai_review".into()));
    }
    validation::validate(&markdown, &labels).map_err(VeloError::Summary)?;
    check_cancel(cancel)?;
    let summary = Summary {
        elapsed_ms: Some(started.elapsed().as_millis() as u64),
        source_created_at,
        format: resolved.settings.format,
        meeting_detail: if prompt::detailed_meeting(&resolved.settings) {
            crate::storage::settings_store::MeetingDetail::Detailed
        } else {
            Default::default()
        },
        path: resolved.path,
        model: resolved.settings.model,
        language: resolved.settings.language,
        markdown: validation::render_references(&markdown, &input.segments),
        omitted_uncertain_claims: (omitted > 0).then_some(omitted),
        created_at: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|t| t.as_secs())
            .unwrap_or(0),
        source_segments: input.segments.len(),
    };
    store.save(&summary)?;
    Ok(summary)
}

#[cfg(test)]
mod tests {
    use super::{can_split, meeting_language};

    #[test]
    fn mixed_speech_and_repeated_captions_keep_the_detected_language() {
        let thai = "วันนี้ประชุมเรื่องการติดตามผลการดำเนินงานและการตรวจเอกสารของคณะกรรมการ";
        let english = "We agreed to review the complete proposal before sharing the next revision";
        let rows = std::iter::repeat_n(thai, 100).chain([english]);
        assert_eq!(meeting_language("auto", "en", rows), "en");
        assert_eq!(meeting_language("auto", "ja", [thai].into_iter()), "ja");
    }

    #[test]
    fn auto_uses_clear_body_evidence_and_respects_overrides() {
        let thai = [
            "วันนี้ประชุมเรื่องการติดตามผลการดำเนินงานและการตรวจเอกสารของคณะกรรมการ",
            "API",
        ];
        assert_eq!(meeting_language("auto", "en", thai.into_iter()), "th");
        assert_eq!(meeting_language("en", "th", thai.into_iter()), "en");
        assert_eq!(
            meeting_language("auto", "th", ["API", "OK"].into_iter()),
            "th"
        );
        assert_eq!(
            meeting_language(
                "auto",
                "th",
                ["We agreed to review the complete proposal before sharing the next revision"]
                    .into_iter()
            ),
            "en"
        );
    }

    #[test]
    fn recover_from_context_rejections_but_never_retry_generic_provider_errors() {
        assert!(!can_split("summary_gateway_invalid_sources"));
        assert!(can_split("summary_context_limit"));
        assert!(!can_split("The provider returned 400 Bad Request"));
        assert!(!can_split("summary_work_limit"));
    }
}
