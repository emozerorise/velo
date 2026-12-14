//! Short, independently cited meeting sections for the Thai Qwen gateway.
//! Assemble cited points locally without a second model pass.
use super::{generation, validation};
use crate::storage::settings_store::{SummaryFormat, SummarySettings};
use std::collections::HashSet;

pub(super) fn enabled(s: &SummarySettings) -> bool {
    s.provider == "igenco"
        && generation::igenco(&s.base_url)
        && s.model == "qwen3-14b"
        && s.language == "th"
        && s.format == SummaryFormat::Meeting
}

// Reserve some of the 32-part limit for unusually long or indivisible rows.
pub(super) fn budget(bytes: usize) -> usize {
    (8 * 1024).max(bytes.div_ceil(24))
}

const HEADINGS: [&str; 4] = ["ภาพรวม", "สิ่งที่ตัดสินใจ", "งานที่ต้องทำ", "เรื่องที่ยังค้าง"];

fn category(line: &str) -> Option<usize> {
    let title = line.trim_matches(['#', ' ', '*', ':']);
    match title {
        "มติ" => Some(1),
        "งาน" => Some(2),
        "ค้าง" => Some(3),
        _ => HEADINGS.iter().position(|&h| h == title),
    }
}

pub(super) fn assemble(notes: &[String]) -> String {
    let mut sections: [Vec<String>; 4] = Default::default();
    let mut seen = HashSet::new();
    for note in notes {
        let mut section = 0;
        for line in note.lines().map(str::trim).filter(|line| !line.is_empty()) {
            if let Some(i) = category(line) {
                section = i;
                continue;
            }
            let point = line
                .strip_prefix("- ")
                .or_else(|| line.strip_prefix("* "))
                .unwrap_or(line);
            let point = point.strip_prefix("[ ] ").unwrap_or(point).trim();
            let (section_id, point) = point
                .split_once(' ')
                .and_then(|(tag, text)| category(tag).map(|id| (id, text.trim())))
                .unwrap_or((section, point));
            // Only suppress exact repeated bullets with the same evidence.
            // Similar sentences at different times can record distinct decisions.
            if !validation::note_labels(point).is_empty() && !seen.insert(point) {
                continue;
            }
            let bullet = if section_id == 2 { "- [ ] " } else { "- " };
            sections[section_id].push(format!("{bullet}{point}"));
        }
    }
    HEADINGS
        .iter()
        .zip(sections)
        .filter(|(_, rows)| !rows.is_empty())
        .map(|(heading, rows)| format!("## {heading}\n{}", rows.join("\n")))
        .collect::<Vec<_>>()
        .join("\n\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_cited_dates_and_quantities_as_written() {
        let notes = assemble(&["- งาน นัดตรวจวันที่ 12 [S000001]\n- มติ เพิ่ม 3 รายการ [S000002]".into()]);
        assert!(notes.contains("นัดตรวจวันที่ 12 [S000001]"));
        assert!(notes.contains("เพิ่ม 3 รายการ [S000002]"));
    }

    #[test]
    fn keeps_late_actions_and_separate_evidence_but_not_duplicate_rows() {
        let result = assemble(&[
            "- มติ เปิดระบบ [S000001]\n- ภาพรวม เปิดระบบ [S000001]".into(),
            "- งาน ส่งเอกสาร [S000101]\n- ค้าง รอผล [S000102]\n- มติ เปิดระบบ [S000103]".into(),
        ]);
        assert_eq!(result.matches("เปิดระบบ").count(), 2);
        assert!(result.contains("## งานที่ต้องทำ\n- [ ] ส่งเอกสาร [S000101]"));
        assert!(result.contains("## เรื่องที่ยังค้าง\n- รอผล [S000102]"));
        assert!(!result.contains("## ภาพรวม"));
        validation::validate(
            &result,
            &["S000001", "S000101", "S000102", "S000103"].into(),
        )
        .unwrap();
    }

    #[test]
    fn applies_only_to_thai_qwen_gateway_meetings() {
        let mut s = SummarySettings {
            provider: "igenco".into(),
            base_url: "https://llm-gateway.igenco.dev/v1".into(),
            model: "qwen3-14b".into(),
            language: "th".into(),
            ..Default::default()
        };
        assert!(enabled(&s));
        s.format = SummaryFormat::Custom;
        assert!(!enabled(&s));
        s.format = SummaryFormat::Meeting;
        s.language = "en".into();
        assert!(!enabled(&s));
    }
}
