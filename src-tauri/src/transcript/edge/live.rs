// One worker per meeting. The local server sends a bounded JSON setup line
// followed by length-prefixed mono PCM16 turns. No recording path is needed.
use super::{Decoder, Options};
use std::{
    io::{self, BufRead, Read, Write},
    path::PathBuf,
};

pub fn run() -> io::Result<()> {
    let path = std::env::var_os("VELO_TYPHOON_MODEL")
        .map(PathBuf::from)
        .ok_or_else(|| io::Error::other("Missing model"))?;
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut header = String::new();
    input.by_ref().take(32768).read_line(&mut header)?;
    let mut options: Options = serde_json::from_str(&header)?;
    options.resolve(true, true).map_err(io::Error::other)?;
    let decoder = Decoder::new(&path, &options, "").map_err(io::Error::other)?;
    while !input.fill_buf()?.is_empty() {
        let mut size = [0; 4];
        input.read_exact(&mut size)?;
        let len = u32::from_le_bytes(size) as usize;
        if !(2..=320000).contains(&len) || !len.is_multiple_of(2) {
            return Err(io::Error::other("Invalid audio frame"));
        }
        let mut bytes = vec![0; len];
        input.read_exact(&mut bytes)?;
        let samples: Vec<_> = bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|b| i16::from_le_bytes(*b) as f32 / 32768.)
            .collect();
        let text = decoder.decode(&samples).map_err(io::Error::other)?;
        serde_json::to_writer(&mut output, &text)?;
        output.write_all(b"\n")?;
        output.flush()?;
    }
    Ok(())
}
