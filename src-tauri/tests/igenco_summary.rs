//! Explicit live check using synthetic data and the app's configured gateway key.
use velo_lib::{
    summary::{credentials::ApiKeyStore, pipeline, transport, JobInput, SummaryStore},
    transcript::TranscriptSegment,
};

#[tokio::test]
#[ignore = "requires the IGENCO gateway and a saved key"]
async fn thai_meeting_with_source_links() {
    let base = "https://llm-gateway.igenco.dev/v1";
    let model = std::env::var("VELO_IGENCO_TEST_MODEL")
        .expect("set the model for this opt-in synthetic test");
    let key = ApiKeyStore::default()
        .get(base)
        .unwrap()
        .expect("No saved gateway key");
    let dialect = transport::dialect_for("igenco");
    let start = std::time::Instant::now();
    let models = transport::list_models(dialect.as_ref(), base, Some(&key))
        .await
        .unwrap();
    println!(
        "Gateway returned {} models in {:?}; selected {model}, preset available: {}",
        models.len(),
        start.elapsed(),
        models.iter().any(|m| m == "gpt-6.1-terra")
    );
    assert!(models.contains(&model), "requested model is unavailable");
    let settings = velo_lib::storage::settings_store::SummarySettings {
        provider: "igenco".into(),
        base_url: base.into(),
        model,
        context_tokens: 65_536,
        ..Default::default()
    };
    let segments = [
        "วันนี้ประชุมเรื่องเปิดระบบจองห้อง เดิมกำหนดเปิดวันพุธ",
        "ที่ประชุมตกลงเลื่อนเปิดเป็นวันศุกร์ เพราะต้องทดสอบสิทธิ์ให้ครบ",
        "ฝนรับผิดชอบทดสอบสิทธิ์ให้เสร็จภายในวันพฤหัสบดี",
        "ต้นจะแจ้งวันเปิดใหม่ให้ทุกแผนกภายในวันนี้",
        "งบซื้อจอเพิ่มยังไม่ได้อนุมัติ รอหารือครั้งหน้า",
    ]
    .into_iter()
    .enumerate()
    .map(|(i, t)| TranscriptSegment {
        start: i as f64 * 30.,
        end: i as f64 * 30. + 20.,
        text: t.into(),
    })
    .collect();
    let input = JobInput {
        path: "synthetic.mp3".into(),
        segments,
        settings,
        vocabulary: String::new(),
        transcript_language: "th".into(),
        api_key: Some(key),
    };
    let store = SummaryStore::open(
        std::env::temp_dir().join(format!("velo-meeting-check-{}", std::process::id())),
    )
    .unwrap();
    let started = std::time::Instant::now();
    let result = pipeline::run(&store, &input, &false.into(), |_, _, _| {})
        .await
        .unwrap();
    println!("Summary time {:?}", started.elapsed());
    assert_eq!(store.load(&input.path).unwrap().markdown, result.markdown);
    println!("{}", result.markdown);
    assert!(!result.markdown.contains("REDACTED"));
    for fact in ["ศุกร์", "ฝน", "พฤหัส", "ต้น", "วันนี้", "จอ"]
    {
        assert!(result.markdown.contains(fact), "missing {fact}");
    }
    for time in ["[00:30]", "[01:00]", "[01:30]", "[02:00]"] {
        assert!(result.markdown.contains(time), "missing citation {time}");
    }
    store.delete(&input.path).unwrap();
    assert!(store.load(&input.path).is_none());
}
