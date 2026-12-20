//! Opt-in acceptance runs. The remote test cannot read a real transcript.
use velo_lib::{
    storage::settings_store::{MeetingDetail, SummarySettings},
    summary::{credentials::ApiKeyStore, pipeline, JobInput, SummaryStore},
    transcript::{Transcript, TranscriptSegment},
};

async fn check(input: JobInput) -> String {
    let dir = std::env::temp_dir().join(format!(
        "velo-support-{}-{}",
        std::process::id(),
        input.settings.provider
    ));
    std::fs::create_dir(&dir).unwrap();
    let store = SummaryStore::open(dir.clone()).unwrap();
    let start = std::time::Instant::now();
    let result = pipeline::run(&store, &input, &false.into(), |stage, done, total| {
        eprintln!("{stage} {done}/{total}");
    })
    .await;
    eprintln!("elapsed {:?}", start.elapsed());
    let summary = result.unwrap();
    drop(store);
    let reopened = SummaryStore::open(dir.clone()).unwrap();
    assert_eq!(
        reopened.load(&input.path).unwrap().markdown,
        summary.markdown
    );
    reopened.delete(&input.path).unwrap();
    assert!(SummaryStore::open(dir.clone())
        .unwrap()
        .load(&input.path)
        .is_none());
    std::fs::remove_dir_all(dir).unwrap();
    if input.settings.provider == "deepseek"
        || std::env::var("VELO_PRINT_LOCAL_SUMMARY").as_deref() == Ok("1")
    {
        println!("{}", summary.markdown);
    }
    summary.markdown
}

#[tokio::test]
#[ignore = "billed DeepSeek request with fixed synthetic text only"]
async fn deepseek_synthetic() {
    if std::env::var("VELO_DEEPSEEK_SYNTHETIC").as_deref() != Ok("1") {
        eprintln!("skipping paid test without VELO_DEEPSEEK_SYNTHETIC=1");
        return;
    }
    let base = "https://api.deepseek.com";
    let segments = [
        "ระบบจองห้องมีปัญหาสิทธิ์ เดิมกำหนดเปิดวันพุธ",
        "ที่ประชุมตกลงเลื่อนเปิดเป็นวันศุกร์ เพราะต้องทดสอบสิทธิ์ให้ครบ",
        "ฝนรับผิดชอบทดสอบสิทธิ์ให้เสร็จภายในวันพฤหัสบดี",
        "ต้นจะแจ้งวันเปิดใหม่ให้ทุกแผนกภายในวันนี้",
        "งบซื้อจอเพิ่มยังไม่ได้อนุมัติ ยังไม่มีผู้รับผิดชอบและไม่มีกำหนดวัน",
    ]
    .into_iter()
    .enumerate()
    .map(|(i, t)| TranscriptSegment {
        start: i as f64 * 30.,
        end: i as f64 * 30. + 20.,
        text: t.into(),
    })
    .collect();
    let text = check(JobInput {
        path: "synthetic.mp3".into(),
        segments,
        transcript_language: "th".into(),
        vocabulary: String::new(),
        settings: SummarySettings {
            provider: "deepseek".into(),
            base_url: base.into(),
            model: "deepseek-flash".into(),
            ..Default::default()
        },
        api_key: Some(
            ApiKeyStore::default()
                .get(base)
                .unwrap()
                .expect("saved DeepSeek key required"),
        ),
    })
    .await;
    for word in ["ศุกร์", "ฝน", "พฤหัส", "ต้น", "วันนี้", "จอ"]
    {
        assert!(text.contains(word), "missing {word}");
    }
}

#[tokio::test]
#[ignore = "requires local Ollama and a transcript"]
async fn ollama_local_file() {
    local_meeting(MeetingDetail::Detailed, "").await;
}

#[tokio::test]
#[ignore = "requires local Ollama and a transcript"]
async fn ollama_focused() {
    local_meeting(MeetingDetail::Standard,
        "อ่านจนถึงช่วงท้ายการประชุม สรุปไม่เกิน 8 ข้อ เน้นมติ งานที่ต้องทำ ผู้รับผิดชอบ กำหนดทดสอบ วันนัดครั้งถัดไป และเรื่องค้างที่มีหลักฐานชัดเจน หากไม่แน่ใจชื่อให้ละชื่อ ห้ามเติมข้อมูลเอง").await;
}

async fn local_meeting(meeting_detail: MeetingDetail, instructions: &str) {
    let source: Transcript = serde_json::from_slice(
        &std::fs::read(std::env::var("VELO_TEST_TRANSCRIPT").unwrap()).unwrap(),
    )
    .unwrap();
    let text = check(JobInput {
        path: "local.mp3".into(),
        segments: source.segments,
        transcript_language: source.language,
        vocabulary: String::new(),
        settings: SummarySettings {
            base_url: "http://127.0.0.1:11434".into(),
            provider: "ollama".into(),
            model: "qwen3:1.7b".into(),
            meeting_detail,
            instructions: instructions.into(),
            ..Default::default()
        },
        api_key: None,
    })
    .await;
    assert!(text.chars().any(|c| ('ก'..='๛').contains(&c)));
}
