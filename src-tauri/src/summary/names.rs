//! Resolve spelling locally after generation. Never guess phonetic matches
//! between unrelated products or edit the transcript used as evidence.
use crate::transcript::TranscriptSegment;
use std::collections::BTreeMap;

// Non-equivalent spellings need an explicit alias and a canonical name in
// this recording or its vocabulary. In particular, "Agent Document" is ambiguous.
const ALIASES: &[(&str, &[&str])] = &[(
    "iGen Document",
    &[
        "AIGEN Document",
        "i-gen document",
        "i-gen-document",
        "iGen-Document",
    ],
)];

fn identifier(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '_' | '-')
}

pub(super) fn normalize(markdown: &str, rows: &[TranscriptSegment], vocabulary: &str) -> String {
    let mut names = BTreeMap::new();
    // Repeated mixed-case spellings can settle casing, never different words.
    let mut counts = BTreeMap::new();
    for word in rows
        .iter()
        .flat_map(|row| row.text.split(|c| !identifier(c)))
    {
        if word.len() >= 4
            && word.chars().any(|c| c.is_ascii_lowercase())
            && word.chars().skip(1).any(|c| c.is_ascii_uppercase())
        {
            *counts.entry(word).or_insert(0usize) += 1;
        }
    }
    for (word, count) in counts {
        if count >= 2 {
            names
                .entry(word.to_ascii_lowercase())
                .and_modify(|name| *name = "")
                .or_insert(word);
        }
    }
    for word in vocabulary.split([',', '\n', ';']).map(str::trim) {
        if word.starts_with(|c: char| c.is_ascii_alphabetic())
            && word.contains(|c: char| c.is_ascii_uppercase())
            && word.chars().all(|c| identifier(c) || c == ' ')
        {
            names.insert(word.to_ascii_lowercase(), word);
        }
    }
    for &(canonical, variants) in ALIASES {
        let key = canonical.to_ascii_lowercase();
        if names.contains_key(&key)
            || rows.iter().any(|row| {
                row.text.match_indices(canonical).any(|(i, _)| {
                    !row.text[..i].ends_with(identifier)
                        && !row.text[i + canonical.len()..].starts_with(identifier)
                })
            })
        {
            let preferred = *names.entry(key).or_insert(canonical);
            for alias in variants {
                names.entry(alias.to_ascii_lowercase()).or_insert(preferred);
            }
        }
    }
    let mut rules: Vec<_> = names
        .into_iter()
        .filter(|(_, name)| !name.is_empty())
        .collect();
    rules.sort_by_key(|(alias, _)| std::cmp::Reverse(alias.len()));
    let mut result = String::with_capacity(markdown.len());
    let mut rest = markdown;
    while let Some(c) = rest.chars().next() {
        // Preserve code, source labels, link destinations and URLs verbatim.
        let protected = match c {
            '`' => Some('`'),
            '[' => Some(']'),
            '(' if result.ends_with(']') => Some(')'),
            _ => None,
        };
        let len = if let Some(end) = protected {
            rest[1..].find(end).map_or(rest.len(), |i| i + 2)
        } else if rest.starts_with("https://") || rest.starts_with("http://") {
            rest.find(char::is_whitespace).unwrap_or(rest.len())
        } else if c.is_ascii_alphabetic() && !result.ends_with(identifier) {
            if let Some((alias, name)) = rules.iter().find(|(alias, _)| {
                rest.get(..alias.len())
                    .is_some_and(|s| s.eq_ignore_ascii_case(alias))
                    && !rest[alias.len()..].starts_with(identifier)
            }) {
                result.push_str(name);
                rest = &rest[alias.len()..];
                continue;
            }
            c.len_utf8()
        } else {
            c.len_utf8()
        };
        result.push_str(&rest[..len]);
        rest = &rest[len..];
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aliases_need_source_support_and_preserve_unrelated_names() {
        let text = "**AIGEN Document** และi-gen-document ใช้ AI Space [S000001]";
        assert_eq!(normalize(text, &[], ""), text);
        let rows = [TranscriptSegment {
            start: 0.,
            end: 1.,
            text: "ใช้ iGen Document".into(),
        }];
        assert_eq!(
            normalize(text, &rows, ""),
            "**iGen Document** และiGen Document ใช้ AI Space [S000001]"
        );
        let other =
            "Agent Document, AIGEN Documents, `i-gen-document`, https://example.org/i-gen-document";
        assert_eq!(normalize(other, &rows, ""), other);
    }

    #[test]
    fn repeated_brand_casing_is_used_only_when_unambiguous() {
        let mut rows = [TranscriptSegment {
            start: 0.,
            end: 1.,
            text: "DemoCloud DemoCloud".into(),
        }];
        assert_eq!(normalize("DEMOCLOUD", &rows, ""), "DemoCloud");
        rows[0].text.push_str(" DemoCLOUD DemoCLOUD");
        assert_eq!(normalize("DEMOCLOUD", &rows, ""), "DEMOCLOUD");
    }

    #[test]
    fn vocabulary_controls_spelling_without_rewriting_identifiers() {
        assert_eq!(
            normalize(
                "OPENROUTER, OpenRouter_ID, **acme cloud**",
                &[],
                "OpenRouter, Acme Cloud"
            ),
            "OpenRouter, OpenRouter_ID, **Acme Cloud**"
        );
    }
}
