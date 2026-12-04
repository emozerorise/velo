//! Explicit live check using synthetic data and the app's configured gateway key.
use velo_lib::{
    summary::{credentials::ApiKeyStore, pipeline, JobInput, SummaryStore},
    transcript::TranscriptSegment,
};

#[tokio::test]
#[ignore = "requires the IGENCO gateway and a saved key"]
async fn thai_meeting_with_source_links() {
    let base = "https://llm-gateway.igenco.dev/v1";
    let settings = velo_lib::storage::settings_store::SummarySettings {
        provider: "igenco".into(),
        base_url: base.into(),
        model: "gpt-6-luna".into(),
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
        api_key: Some(
            ApiKeyStore::default()
                .get(base)
                .unwrap()
                .expect("No saved gateway key"),
        ),
    };
    let store = SummaryStore::open(
        std::env::temp_dir().join(format!("velo-meeting-check-{}", std::process::id())),
    )
    .unwrap();
    let result = pipeline::run(&store, &input, &false.into(), |_, _, _| {})
        .await
        .unwrap();
    assert_eq!(store.load(&input.path).unwrap().markdown, result.markdown);
    println!("{}", result.markdown);
    assert!(!result.markdown.contains("REDACTED"));
    assert!(result.markdown.contains("ศุกร์"));
}
