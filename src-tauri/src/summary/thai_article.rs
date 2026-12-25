//! Local Thai articles keep sentence-level support until the last rendering step.
use serde::Deserialize;
use serde_json::json;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Deserialize)]
pub(super) struct Article {
    sections: Vec<Section>,
    summary: Sentence,
}

#[derive(Deserialize)]
struct Section {
    #[serde(rename = "heading", alias = "title")]
    title: String,
    sentences: Vec<Sentence>,
}

#[derive(Deserialize)]
struct Sentence {
    text: String,
    sources: Vec<String>,
}

pub(super) fn schema(source: &str, labels: &BTreeSet<String>, reviewed: bool) -> serde_json::Value {
    let pattern = if reviewed {
        // Keep the grammar bounded and never interpolate regex syntax from the recording.
        let words: BTreeSet<_> = source
            .split(|c: char| !c.is_ascii_alphabetic() && c != '-')
            .map(|s| s.trim_matches('-'))
            .filter(|s| (2..=40).contains(&s.len()) && s.split('-').all(|p| !p.is_empty()))
            .take(512)
            .collect();
        let mut allowed = String::from("^([ก-๛0-9 .,()%/“”–-]");
        for term in words.into_iter().take(96) {
            allowed.push('|');
            allowed.push_str(term);
        }
        allowed.push_str(")+$");
        allowed
    } else {
        "^[ก-๛A-Za-z0-9 .,()%/“”–-]+$".to_string()
    };
    let thai = json!({"type":"string","pattern":pattern});
    let sources = json!({"type":"array","minItems":1,"maxItems":4,
        "items":{"type":"string","enum":labels}});
    let sentence = json!({"type":"object","required":["sources","text"],"additionalProperties":false,
        "properties":{"sources":sources,"text":thai}});
    // The overview is mandatory and can cite only four turns. Keep Latin
    // identifiers in their individually sourced paragraphs, not the overview.
    let mut overview = sentence.clone();
    if reviewed {
        overview["properties"]["text"]["pattern"] = json!("^[ก-๛0-9 .,()%/“”–-]+$");
    }
    let sentences = json!({"type":"array","minItems":1,"items":sentence});
    // Ollama may order properties alphabetically. Pick the topic before
    // generating its paragraphs so the model can group related evidence.
    json!({
        "type":"object","required":["sections","summary"],"additionalProperties":false,
        "properties":{
            "sections":{"type":"array","minItems":1,"items":{
                "type":"object","required":["heading","sentences"],"additionalProperties":false,
                "properties":{"heading":thai,"sentences":sentences}
            }},
            "summary":overview
        }
    })
}

// Recognize spelling variations like e-mail vs email without accepting a
// different acronym. A vocabulary entry helps spelling but is not evidence.
fn terms(text: &str) -> impl Iterator<Item = String> + '_ {
    text.split(|c: char| !c.is_ascii_alphabetic() && c != '-')
        .map(|s| s.replace('-', "").to_ascii_lowercase())
        .filter(|s| s.len() > 1)
}

fn prose(text: &str, known: &BTreeSet<String>) -> bool {
    text.chars().any(|c| ('ก'..='ฮ').contains(&c))
        && text.chars().all(|c| {
            ('ก'..='๛').contains(&c) || c.is_ascii_alphanumeric() || " .,()%/“”–-".contains(c)
        })
        && terms(text).all(|word| known.contains(&word))
        && !text
            .as_bytes()
            .windows(7)
            .any(|w| w[0] == b'S' && w[1..].iter().all(u8::is_ascii_digit))
}

// A quoted name or a vocative in the transcript is not a speaker label.
// Limit this check to explicit speech attributions, not ordinary Thai nouns.
fn attributed(text: &str, speakers: &BTreeMap<&str, &str>, ids: &[String]) -> bool {
    const VERBS: &[&str] = &[
        "เสนอ",
        "ถาม",
        "ระบุ",
        "อธิบาย",
        "รับปาก",
        "ยืนยัน",
        "แจ้ง",
        "กล่าว",
        "สรุป",
        "ชี้แจง",
        "ตอบ",
        "แนะนำ",
        "บอก",
    ];
    ["คุณ", "พี่", "น้อง"].iter().all(|title| {
        text.match_indices(title).all(|(offset, _)| {
            let rest = text[offset + title.len()..].trim_start();
            if *title == "คุณ"
                && ["ภาพ", "สมบัติ", "ค่า", "ประโยชน์", "ลักษณะ"]
                    .iter()
                    .any(|word| rest.starts_with(word))
            {
                return true;
            }
            let Some(end) = VERBS.iter().filter_map(|verb| rest.find(verb)).min() else {
                return true;
            };
            let name = rest[..end].trim_end().trim_end_matches("ได้").trim_end();
            if name.is_empty() || name.chars().count() > 30 || name.contains(char::is_whitespace) {
                return true;
            }
            ids.iter().any(|id| {
                speakers
                    .get(id.as_str())
                    .is_some_and(|label| *label == name || label.strip_prefix(title) == Some(name))
            })
        })
    })
}

impl Sentence {
    fn refs(&self) -> String {
        self.sources
            .iter()
            .map(|id| format!("[{id}]"))
            .collect::<Vec<_>>()
            .join(" ")
    }
}

impl Article {
    pub(super) fn parse(
        raw: &str,
        source: &str,
        labels: &BTreeSet<String>,
        reviewed: bool,
    ) -> Option<Self> {
        let mut article: Self = serde_json::from_str(raw).ok()?;
        if article.sections.is_empty() {
            return None;
        }
        let known: BTreeSet<_> = terms(source).collect();
        // A name in a different part of the meeting cannot establish that
        // the same product or system was used in this paragraph.
        let row_terms: BTreeMap<_, BTreeSet<_>> = source
            .lines()
            .filter_map(|row| row.strip_prefix('[')?.split_once("] "))
            .map(|(id, row)| (id, terms(row).collect()))
            .collect();
        let speakers: BTreeMap<_, _> = source
            .lines()
            .filter_map(|row| row.strip_prefix('[')?.split_once("] "))
            .filter_map(|(id, row)| {
                row.trim_start_matches('"')
                    .split_once(": ")
                    .map(|(name, _)| (id, name))
            })
            .collect();
        let supported = |s: &Sentence| {
            prose(&s.text, &known)
                && (1..=4).contains(&s.sources.len())
                && s.sources.iter().all(|id| labels.contains(id))
                && attributed(&s.text, &speakers, &s.sources)
                && terms(&s.text).all(|word| {
                    s.sources.iter().any(|id| {
                        row_terms
                            .get(id.as_str())
                            .is_some_and(|row| row.contains(&word))
                    })
                })
        };
        if reviewed && !supported(&article.summary) {
            return None;
        }
        let mut seen = BTreeSet::new();
        for part in &mut article.sections {
            if !reviewed {
                for note in &mut part.sentences {
                    note.sources.retain(|id| labels.contains(id));
                }
                part.sentences.retain(|s| !s.sources.is_empty());
                continue;
            }
            part.title = part.title.trim().to_owned();
            part.sentences
                .retain(|s| supported(s) && seen.insert(s.text.trim().to_owned()));
        }
        article.sections.retain(|part| {
            !part.sentences.is_empty()
                && (!reviewed
                    || (prose(&part.title, &known)
                        && !matches!(part.title.trim(), "ภาพรวม" | "ประเด็นสำคัญ")))
        });
        (!article.sections.is_empty() || !reviewed).then_some(article)
    }

    // The draft can invent relationships even when its references exist.
    // Carry only the grouping of original rows into the editorial pass.
    pub(super) fn notes(&self) -> String {
        self.sections
            .iter()
            .map(|part| {
                part.sentences
                    .iter()
                    .map(Sentence::refs)
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .collect::<Vec<_>>()
            .join("\n")
    }

    pub(super) fn markdown(&self) -> String {
        let mut md = format!(
            "## ภาพรวม\n\n{} {}",
            self.summary.text.trim(),
            self.summary.refs()
        );
        // Keep the first appearance of each topic. Only explicit outcome
        // headings may move a paragraph into the reader's closing sections.
        const OUTCOMES: [&str; 3] = ["มติที่ประชุม", "เรื่องที่ยังค้าง", "ขั้นตอนถัดไป"];
        let mut titles = Vec::new();
        let mut groups = BTreeMap::new();
        for section in &self.sections {
            let title = section.title.as_str();
            let body = groups.entry(title).or_insert_with(|| {
                if !OUTCOMES.contains(&title) {
                    titles.push(title);
                }
                String::new()
            });
            for s in &section.sentences {
                body.push_str(&format!("\n\n{} {}", s.text.trim(), s.refs()));
            }
        }
        if !titles.is_empty() {
            md.push_str("\n\n## ประเด็นสำคัญ");
            for title in titles {
                md.push_str(&format!("\n\n### {title}{}", groups[title]));
            }
        }
        for title in OUTCOMES {
            if let Some(body) = groups.get(title) {
                md.push_str(&format!("\n\n## {title}{body}"));
            }
        }
        md
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paragraph(text: &str) -> serde_json::Value {
        json!({"sources":["S000001"],"text":text})
    }

    #[test]
    fn a_mention_or_an_uncited_turn_does_not_identify_the_speaker() {
        let source = "[S000001] \"นิด: แยกสองรายการไหมคะ\"\n[S000002] \"แจ้งพี่เอกด้วย\"";
        let labels = BTreeSet::from(["S000001".into(), "S000002".into()]);
        let raw = json!({"summary":paragraph("หารือการแยกรายการ"),
        "sections":[{"heading":"การแสดงผล","sentences":[
            paragraph("คุณนิดถามว่าจะแยกรายการหรือไม่"),
            {"sources":["S000002"],"text":"พี่เอกรับปากว่าจะแก้ไข"},
            {"sources":["S000002"],"text":"คุณนิดเสนอให้แก้ไข"},
            paragraph("ตรวจคุณภาพข้อมูล")
        ]}]})
        .to_string();
        let text = Article::parse(&raw, source, &labels, true)
            .unwrap()
            .markdown();
        assert!(text.contains("คุณนิดถาม") && text.contains("คุณภาพข้อมูล"));
        assert!(!text.contains("รับปาก") && !text.contains("คุณนิดเสนอ"));
    }

    #[test]
    fn reviewed_overview_cannot_borrow_latin_terms_from_distant_turns() {
        let source = "[S000001] นิด: ยังทดสอบไม่ได้\n[S000002] ต้องเลือก Process Line";
        let labels = BTreeSet::from(["S000001".into(), "S000002".into()]);
        let rules = schema(source, &labels, true);
        let fields = &rules["properties"];
        let overview = &fields["summary"]["properties"]["text"]["pattern"];
        let body = &fields["sections"]["items"]["properties"]["sentences"]["items"]["properties"]
            ["text"]["pattern"];
        assert!(body.as_str().unwrap().contains("Process"));
        assert_eq!(overview, "^[ก-๛0-9 .,()%/“”–-]+$");
        let mut raw = json!({"summary":paragraph("ปัญหา Process Line"),
            "sections":[{"heading":"การทดสอบ","sentences":[paragraph("คุณนิดแจ้งว่ายังทดสอบไม่ได้"),
                {"sources":["S000002"],"text":"ต้องเลือก Process Line"}]}]});
        assert!(Article::parse(&raw.to_string(), source, &labels, true).is_none());
        raw["summary"] = paragraph("ยังทดสอบไม่ได้");
        let text = Article::parse(&raw.to_string(), source, &labels, true)
            .unwrap()
            .markdown();
        assert!(text.contains("คุณนิดแจ้งว่ายังทดสอบไม่ได้ [S000001]"));
        assert!(text.contains("ต้องเลือก Process Line [S000002]"));
    }

    #[test]
    fn both_passes_allow_every_distinct_topic_and_longer_explanations() {
        let labels = BTreeSet::from(["S000001".to_owned()]);
        let mut sections = vec![];
        for i in 1..=6 {
            let sentences: Vec<_> = (1..=5)
                .map(|j| paragraph(&format!("เรื่องที่ {i} รายละเอียดที่ {j}")))
                .collect();
            sections.push(json!({"title":format!("ประเด็นที่ {i}"), "sentences":sentences}));
        }
        let raw = json!({"sections":sections,"summary":paragraph("ภาพรวมการประชุม")}).to_string();
        for reviewed in [false, true] {
            let limits = schema("ทดสอบ", &labels, reviewed);
            let topics = &limits["properties"]["sections"];
            assert!(topics.get("maxItems").is_none());
            assert_eq!(topics["items"]["required"][0], "heading");
            assert!(topics["items"]["properties"]["sentences"]
                .get("maxItems")
                .is_none());
            let result = Article::parse(&raw, "ทดสอบ", &labels, reviewed).unwrap();
            assert_eq!(result.notes().lines().count(), 6);
            assert_eq!(result.notes().matches("[S000001]").count(), 30);
            assert!(result.markdown().contains("เรื่องที่ 6 รายละเอียดที่ 5 [S000001]"));
        }
    }

    #[test]
    fn unrelated_product_names_do_not_carry_over_from_other_topics() {
        let source = "[S000001] \"นำเข้าไฟล์รายงาน\"\n[S000002] \"เปิดระบบ Portal\"\n";
        let labels = BTreeSet::from(["S000001".to_owned(), "S000002".to_owned()]);
        let raw = json!({
            "summary":paragraph("หารือการนำเข้าข้อมูล"),
            "sections":[{"heading":"การนำเข้า","sentences":[
                paragraph("นำเข้าไฟล์จาก Portal"),
                paragraph("นำเข้าไฟล์รายงาน"),
                {"sources":["S000002"],"text":"เปิดระบบ Portal"}
            ]}]
        })
        .to_string();
        let notes = Article::parse(&raw, source, &labels, false)
            .unwrap()
            .notes();
        assert_eq!(notes, "[S000001] [S000001] [S000002]");
        let body = Article::parse(&raw, source, &labels, true)
            .unwrap()
            .markdown();
        assert!(!body.contains("จาก Portal"));
        assert!(body.contains("เปิดระบบ Portal"));
    }

    #[test]
    fn article_groups_related_paragraphs_before_only_the_supported_outcomes() {
        let raw=json!({
            "summary":paragraph("ทบทวนรอบทดสอบ"),
            "sections":[
                {"title":"ขั้นตอนถัดไป","sentences":[paragraph("ทีมจะตรวจข้อมูล")]},
                {"title":"ผลทดสอบ","sentences":[paragraph("ระบบยังไม่พร้อม")]},
                {"title":"มติที่ประชุม","sentences":[{"text":"อนุมัติแล้ว","sources":["S000002"]}]},
                {"title":"เรื่องที่ยังค้าง","sentences":[paragraph("รอข้อมูลทดสอบ")]},
                {"title":"ผลทดสอบ","sentences":[paragraph("ยังยืนยันผลไม่ได้"),paragraph("ระบบยังไม่พร้อม")]}
            ]
        }).to_string();
        let labels = BTreeSet::from(["S000001".to_owned()]);
        let text = Article::parse(&raw, "ทดสอบ", &labels, true)
            .unwrap()
            .markdown();
        assert_eq!(text.matches("### ผลทดสอบ").count(), 1);
        assert!(text.contains("ระบบยังไม่พร้อม [S000001]\n\nยังยืนยันผลไม่ได้ [S000001]"));
        assert!(text.ends_with(
            "## เรื่องที่ยังค้าง\n\nรอข้อมูลทดสอบ [S000001]\n\n## ขั้นตอนถัดไป\n\nทีมจะตรวจข้อมูล [S000001]"
        ));
        assert!(!text.contains("มติที่ประชุม"));
    }
}
