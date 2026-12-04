//! Each generation makes one request. The pipeline owns bounded splitting.
use super::{completion_request, prompt, transport, validation, JobInput};
use crate::errors::{ModelErrorCode, Result, VeloError};
use std::{
    collections::BTreeSet,
    sync::atomic::{AtomicBool, Ordering},
};

pub(super) fn check_cancel(cancel: &AtomicBool) -> Result<()> {
    if cancel.load(Ordering::Relaxed) {
        Err(VeloError::Summary("Summary cancelled".into()))
    } else {
        Ok(())
    }
}

// The gateway mistakes compact source IDs for passport numbers. Only change
// application-generated labels on the wire. Keep quoted transcript text intact.
pub(super) fn igenco(base: &str) -> bool {
    base.trim().trim_end_matches('/') == "https://llm-gateway.igenco.dev/v1"
}

fn translate_labels(text: &str, from: &str, to: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut pieces = text.split('[');
    out.push_str(pieces.next().unwrap_or_default());
    for piece in pieces {
        out.push('[');
        if let Some(rest) = piece.strip_prefix(from) {
            if let Some((digits, _)) = rest.split_once(']') {
                if digits.len() >= 6 && digits.bytes().all(|b| b.is_ascii_digit()) {
                    out.push_str(to);
                    out.push_str(rest);
                    continue;
                }
            }
        }
        out.push_str(piece);
    }
    out
}

// Preserve ranges for canonical_references, which checks every intermediate
// row against the supplied source before expanding it.
fn gateway_references(text: &str) -> String {
    fn number(raw: &str) -> Option<String> {
        let raw = raw.trim();
        let digits = raw.strip_prefix("segment ").unwrap_or(raw).trim();
        if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        Some(format!("S{}", digits.parse::<usize>().ok()?))
    }
    fn group(raw: &str) -> Option<String> {
        let lower = raw.trim().to_ascii_lowercase();
        let ids = lower
            .strip_prefix("segment ")
            .or_else(|| lower.strip_prefix("segments "))?;
        let mut refs = Vec::new();
        for item in ids.split(',') {
            let mut range = item.split(['-', '–', '—']);
            let start = number(range.next()?)?;
            let id = match range.next() {
                Some(end) if range.next().is_none() => format!("{start}-{}", number(end)?),
                Some(_) => return None,
                None => start,
            };
            refs.push(format!("[{id}]"));
        }
        Some(refs.join(" "))
    }
    let mut rest = text;
    let mut out = String::with_capacity(text.len());
    while let Some(index) = rest.find(['[', '【', '［']) {
        out.push_str(&rest[..index]);
        let open = rest[index..].chars().next().unwrap();
        let close = match open {
            '【' => '】',
            '［' => '］',
            _ => ']',
        };
        rest = &rest[index + open.len_utf8()..];
        if let Some((raw, tail)) = rest.split_once(close) {
            if let Some(ids) = group(raw) {
                out.push_str(&ids);
                rest = tail;
                continue;
            }
        }
        out.push(open);
    }
    out.push_str(rest);
    out
}

fn segment_rows(source: &str) -> String {
    let mut out = String::with_capacity(source.len());
    for line in source.split_inclusive('\n') {
        if let Some(rest) = line.strip_prefix("[S") {
            out.push_str("[Segment ");
            out.push_str(rest);
        } else {
            out.push_str(line);
        }
    }
    out
}

pub(super) struct Generation<'a> {
    input: &'a JobInput,
    cancel: &'a AtomicBool,
    used: usize,
}
impl<'a> Generation<'a> {
    pub fn new(input: &'a JobInput, cancel: &'a AtomicBool) -> Self {
        Self {
            input,
            cancel,
            used: 0,
        }
    }
    fn request(&self, source: &str, notes: bool, combine: bool) -> transport::ChatRequest {
        let mut system = prompt::direct_system(&self.input.settings, &self.input.vocabulary, notes);
        if combine {
            system.push_str("\nCombine these chronological excerpt summaries into ONE final answer. They are generated notes, not verbatim source. Preserve distinct topics, reasons, numbers, conditions, uncertainty and explicit later resolutions; merge only repetition. Never infer a resolution merely from a later timestamp. Keep the supporting source IDs supplied in the notes. Do not introduce new facts.");
        }
        if notes {
            system.push_str("\nThese excerpt notes will be combined once. Aim for at most 2000 tokens including citations; keep material topics, reasons, numbers and conditions, omit repetition and use only the smallest sufficient citation set. Final-document layout instructions apply to the combination, not these notes.");
        }
        let reminder = prompt::direct_reminder(&self.input.settings, notes);
        let user = if igenco(&self.input.settings.base_url) {
            system = system.replace("[S000001]", "[Segment 000001]");
            let mut text = if combine {
                translate_labels(source, "S", "Segment ")
            } else {
                segment_rows(source)
            };
            text.push_str(&reminder.replace("[S000001]", "[Segment 000001]"));
            text.push_str("\nFor every factual paragraph and every bullet, put the supporting labels on that same line. Copy each label exactly as supplied, including all digits. Use separate square brackets for each source. Never share one citation across multiple bullets. Use only actual supplied labels.");
            text
        } else {
            format!("{source}{reminder}")
        };
        let mut req = completion_request(&self.input.settings, system, user, notes);
        // Allocate answer room up front, rather than pay to regenerate a cut-off answer.
        if self.input.settings.provider == "deepseek" || igenco(&self.input.settings.base_url) {
            req.max_tokens = if notes { 4096 } else { 8192 }.min(req.context_tokens / 4);
        }
        req.system.push_str(&format!("\nFinish the complete answer within {} output tokens including citations. Avoid repetition and long verbatim quotations.", req.max_tokens));
        req
    }
    pub fn fits(&self, source: &str, notes: bool, combine: bool) -> bool {
        let req = self.request(source, notes, combine);
        fits(&req)
    }
    pub async fn generate(
        &mut self,
        source: &str,
        labels: &BTreeSet<String>,
        notes: bool,
        combine: bool,
    ) -> Result<String> {
        check_cancel(self.cancel)?;
        let req = self.request(source, notes, combine);
        if !fits(&req) {
            return Err(VeloError::Summary("summary_context_limit".into()));
        }
        // At most 32 terminal excerpts, their failed ancestors, and one combination.
        if self.used >= 64 {
            return Err(VeloError::Summary("summary_work_limit".into()));
        }
        self.used += 1;
        tracing::debug!(
            phase = if combine {
                "combine"
            } else if notes {
                "excerpt"
            } else {
                "direct"
            },
            physical_call = self.used,
            source_bytes = source.len(),
            output_tokens = req.max_tokens,
            "summary request"
        );
        let result = transport::stream_chat(
            transport::dialect_for(&self.input.settings.provider).as_ref(),
            &self.input.settings.base_url,
            self.input.api_key.as_deref(),
            &req,
            self.cancel,
            |_| {},
            || {},
        )
        .await;
        check_cancel(self.cancel)?;
        let answer = result.map_err(|error| match error {
            VeloError::Model {
                code: ModelErrorCode::OutputLimit,
                ..
            } => VeloError::Summary("summary_output_limit".into()),
            other => other,
        })?;
        let answer = if igenco(&self.input.settings.base_url) {
            gateway_references(&answer)
        } else {
            answer
        };
        let labels = labels.iter().map(String::as_str).collect();
        let mut answer = validation::canonical_references(answer.trim(), &labels);
        if combine {
            // Combining notes can introduce an ID absent from those notes. Drop
            // that link locally; never guess a replacement or rewrite the prose.
            // Validation below still requires a supplied citation in every block.
            let unknown: Vec<_> = validation::note_labels(&answer)
                .into_iter()
                .filter(|id| !labels.contains(id))
                .map(str::to_owned)
                .collect();
            for id in &unknown {
                answer = answer.replace(&format!("[{id}]"), "");
            }
            if !unknown.is_empty() {
                tracing::debug!(
                    removed = unknown.len(),
                    "discarded unsupplied combination references"
                );
            }
        }
        validation::validate(&answer, &labels).map_err(|reason| {
            if igenco(&self.input.settings.base_url) {
                VeloError::Summary("summary_gateway_invalid_sources".into())
            } else {
                VeloError::Summary(reason)
            }
        })?;
        Ok(answer)
    }
}
fn fits(req: &transport::ChatRequest) -> bool {
    // Conservative UTF-8 estimate retained for Thai and escaped source rows.
    req.max_tokens > 0
        && req.max_tokens < req.context_tokens
        && req.system.len().saturating_add(req.user.len())
            <= req.context_tokens.saturating_sub(req.max_tokens) as usize * 3
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn gateway_output_budget_follows_destination_and_context() {
        for (base, context, notes, final_limit) in [
            ("https://llm-gateway.igenco.dev/v1/", 32768, 4096, 8192),
            ("https://llm-gateway.igenco.dev/v1", 8192, 2048, 2048),
            ("https://other.example/v1", 32768, 1024, 2048),
        ] {
            let input = JobInput {
                path: String::new(),
                segments: vec![],
                vocabulary: String::new(),
                transcript_language: "th".into(),
                api_key: None,
                settings: crate::storage::settings_store::SummarySettings {
                    provider: "openai".into(),
                    base_url: base.into(),
                    context_tokens: context,
                    ..Default::default()
                },
            };
            let cancel = AtomicBool::new(false);
            let session = Generation::new(&input, &cancel);
            assert_eq!(session.request("", true, false).max_tokens, notes);
            assert_eq!(session.request("", false, true).max_tokens, final_limit);
            assert_eq!(session.request("", false, false).max_tokens, final_limit);
        }
    }

    #[test]
    fn gateway_range_requires_every_intermediate_source() {
        assert_eq!(
            gateway_references("【หัวข้อ】 【Segment 000013–000018】 [Segment 20]"),
            "【หัวข้อ】 [S13-S18] [S20]"
        );
        let wire = gateway_references("Overview [Segment 000217–000220]");
        let all = BTreeSet::from(["S000217", "S000218", "S000219", "S000220"]);
        let normalized = validation::canonical_references(&wire, &all);
        assert_eq!(
            normalized,
            "Overview [S000217] [S000218] [S000219] [S000220]"
        );
        validation::validate(&normalized, &all).unwrap();
        let incomplete = BTreeSet::from(["S000217", "S000219", "S000220"]);
        let invalid = validation::canonical_references(&wire, &incomplete);
        assert!(validation::validate(&invalid, &incomplete).is_err());
    }

    #[test]
    fn gateway_citations_keep_only_exact_numeric_identities() {
        let labels = BTreeSet::from(["S000001", "S000002", "S000003"]);
        for wire in [
            "[Segment 1–3]",
            "[Segments 1, 2, 3]",
            "[Segment 1–Segment 3]",
        ] {
            let text = validation::canonical_references(&gateway_references(wire), &labels);
            assert_eq!(validation::note_labels(&text), labels);
        }
        for wire in [
            "[Segment 1-unknown]",
            "[Segment 1-4]",
            "[Segment 9]",
            "[[PASSPORT REDACTED]]",
            "no citation",
        ] {
            let text = validation::canonical_references(&gateway_references(wire), &labels);
            assert!(validation::validate(&text, &labels).is_err());
        }
    }
    #[test]
    fn only_the_igenco_endpoint_uses_segment_labels() {
        assert!(igenco("https://llm-gateway.igenco.dev/v1/"));
        assert!(!igenco("https://other.example/v1"));
        assert!(!igenco("https://llm-gateway.igenco.dev/v2"));
        let rows = "[S000001] \"literal [S000002]\"\n[S000002] \"next\"\n";
        assert_eq!(
            segment_rows(rows),
            "[Segment 000001] \"literal [S000002]\"\n[Segment 000002] \"next\"\n"
        );
        let notes = "A [S000001] B [S000002]";
        let wire = translate_labels(notes, "S", "Segment ");
        assert_eq!(wire, "A [Segment 000001] B [Segment 000002]");
        assert_eq!(translate_labels(&wire, "Segment ", "S"), notes);
        assert_eq!(
            translate_labels("[[PASSPORT REDACTED]]", "Segment ", "S"),
            "[[PASSPORT REDACTED]]"
        );
    }
}
