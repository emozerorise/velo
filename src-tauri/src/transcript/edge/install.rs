// Only this exact uncompressed NeMo checkpoint matches the byte map. Avoid
// running Python, unpickling weights, or extracting archive paths on user PCs.
use crate::errors::{Result, VeloError};
use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
const URL: &str = concat!(
    "https://huggingface.co/typhoon-ai/typhoon-asr-edge-streaming/resolve/",
    "2794936b8ce171e670d44be0556e6377dfe2e1c3/typhoon_asr_edge_streaming.nemo"
);
const HASH: &str = "a774f657929f1ddc014f2b66ac310ccdadfef09a01a6fbbb4c229f76d2daedc2";
pub const SIZE: usize = 133601280;
fn error(e: impl std::fmt::Display) -> VeloError {
    VeloError::Storage(format!("Typhoon: {e}"))
}

fn convert(data: &[u8], dir: &Path, cancel: &AtomicBool) -> io::Result<()> {
    let vocab = std::str::from_utf8(&data[3072..26076])
        .map_err(io::Error::other)?
        .lines()
        .collect::<Vec<_>>();
    fs::write(dir.join("vocab.json"), serde_json::to_vec(&vocab)?)?;
    fs::write(dir.join("config.json"), include_bytes!("config.json"))?;
    let mut out = io::BufWriter::new(fs::File::create(dir.join("model.safetensors"))?);
    let mut header = include_bytes!("header.json").to_vec();
    header.resize(header.len().next_multiple_of(8), b' ');
    out.write_all(&(header.len() as u64).to_le_bytes())?;
    out.write_all(&header)?;
    for (start, len) in serde_json::from_slice::<Vec<(usize, usize)>>(include_bytes!("spans.json"))?
    {
        if cancel.load(Ordering::Relaxed) {
            return Err(io::Error::other("Cancelled"));
        }
        out.write_all(&data[start..start + len])?;
    }
    out.flush()
}

fn install(root: &Path, data: &[u8], cancel: &AtomicBool) -> Result<PathBuf> {
    if data.len() != SIZE || format!("{:x}", Sha256::digest(data)) != HASH {
        return Err(error("Invalid checkpoint checksum"));
    }
    let target = root.join("typhoon-edge-33m");
    let staged = root.join(format!(
        "typhoon-edge-{:016x}.part",
        getrandom::u64().map_err(error)?
    ));
    fs::create_dir(&staged).map_err(error)?;
    if let Err(e) = convert(data, &staged, cancel).and_then(|_| fs::rename(&staged, &target)) {
        let _ = fs::remove_dir_all(&staged);
        return Err(error(e));
    }
    Ok(target)
}

pub async fn download(
    root: &Path,
    cancel: Arc<AtomicBool>,
    progress: impl Fn(u64, u64),
) -> Result<PathBuf> {
    fs::create_dir_all(root).map_err(error)?;
    let mut stream = reqwest::get(URL)
        .await
        .and_then(|r| r.error_for_status())
        .map_err(error)?
        .bytes_stream();
    let mut data = Vec::with_capacity(SIZE);
    while let Some(bytes) = stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            return Err(error("Cancelled"));
        }
        let bytes = bytes.map_err(error)?;
        if data.len() + bytes.len() > SIZE {
            return Err(error("Unexpected model size"));
        }
        data.extend_from_slice(&bytes);
        progress(data.len() as u64, SIZE as u64);
    }
    let root = root.to_owned();
    tokio::task::spawn_blocking(move || install(&root, &data, &cancel))
        .await
        .map_err(error)?
}

pub fn remove(root: &Path) -> Result<u64> {
    let dir = root.join("typhoon-edge-33m");
    if std::env::var_os("VELO_TYPHOON_MODEL").is_some() || dir.is_symlink() {
        return Err(error("Cannot remove an external model"));
    }
    let mut freed = 0;
    for file in ["model.safetensors", "config.json", "vocab.json"] {
        let path = dir.join(file);
        if path.is_file() {
            freed += path.metadata().map_err(error)?.len();
            fs::remove_file(path).map_err(error)?;
        }
    }
    if dir.exists() {
        fs::remove_dir(dir).map_err(error)?;
    }
    Ok(freed)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_truncated_model() {
        assert!(install(Path::new("."), &[], &AtomicBool::new(false)).is_err());
    }
    #[test]
    #[ignore = "requires VELO_EDGE_NEMO and VELO_EDGE_WAV"]
    fn offline_install_and_decode() {
        let root =
            std::env::temp_dir().join(format!("velo-edge-test-{}", getrandom::u64().unwrap()));
        fs::create_dir(&root).unwrap();
        let data = fs::read(std::env::var("VELO_EDGE_NEMO").unwrap()).unwrap();
        let dir = install(&root, &data, &AtomicBool::new(false)).unwrap();
        let samples = crate::transcript::audio::read_samples(Path::new(
            &std::env::var("VELO_EDGE_WAV").unwrap(),
        ))
        .unwrap();
        let mut opts = super::super::Options {
            enabled: true,
            ..Default::default()
        };
        opts.dictionary = typhoon_asr::parse_list(
            include_str!("../../../../scripts/asr/support-keywords.txt"),
            false,
        )
        .unwrap()
        .into_iter()
        .map(|e| crate::transcript::options::Term {
            text: e.text,
            spoken: e.spoken,
        })
        .collect();
        let decoder = super::super::Decoder::new(&dir, &opts, "").unwrap();
        let text = decoder.decode(&samples).unwrap();
        assert!(
            text.contains("Workflow") && text.contains("Database"),
            "{text}"
        );
        assert!(decoder
            .transcribe(&[0.; 16000], true, |_| {})
            .unwrap()
            .1
            .is_empty());
        drop(decoder);
        fs::remove_dir_all(root).unwrap();
    }
}
