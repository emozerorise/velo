use std::{
    fs::{File, OpenOptions},
    io::{self, Read, Seek, SeekFrom, Write},
    path::Path,
};

pub const RATE: usize = 16_000;
const HEADER: usize = 44;

fn header(samples: usize) -> [u8; HEADER] {
    let bytes = (samples * 2) as u32;
    let mut h =
        *b"RIFF\0\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\0\0\0\0\0\0\0\0\x02\0\x10\0data\0\0\0\0";
    h[4..8].copy_from_slice(&(36 + bytes).to_le_bytes());
    h[24..28].copy_from_slice(&(RATE as u32).to_le_bytes());
    h[28..32].copy_from_slice(&(RATE as u32 * 2).to_le_bytes());
    h[40..44].copy_from_slice(&bytes.to_le_bytes());
    h
}

pub struct Recording {
    file: File,
    pub samples: usize,
}

impl Recording {
    pub fn create(path: &Path) -> io::Result<Self> {
        let mut file = OpenOptions::new().create_new(true).write(true).open(path)?;
        file.write_all(&header(0))?;
        Ok(Self { file, samples: 0 })
    }

    pub fn append(&mut self, samples: &[f32]) -> io::Result<()> {
        let bytes: Vec<_> = samples
            .iter()
            .flat_map(|x| ((x.clamp(-1.0, 1.0) * f32::from(i16::MAX)) as i16).to_le_bytes())
            .collect();
        self.file
            .seek(SeekFrom::Start((HEADER + self.samples * 2) as u64))?;
        self.file.write_all(&bytes)?;
        self.samples += samples.len();
        // Keep an interrupted session playable up to the last committed block.
        self.file.seek(SeekFrom::Start(4))?;
        self.file.write_all(&header(self.samples)[4..8])?;
        self.file.seek(SeekFrom::Start(40))?;
        self.file.write_all(&header(self.samples)[40..])?;
        self.file.flush()
    }
}

fn committed_samples(file: &mut File) -> io::Result<usize> {
    file.seek(SeekFrom::Start(40))?;
    let mut size = [0; 4];
    file.read_exact(&mut size)?;
    let committed = u32::from_le_bytes(size) as usize / 2;
    let present = file.metadata()?.len().saturating_sub(HEADER as u64) as usize / 2;
    Ok(committed.min(present))
}

pub fn duration(path: &Path) -> io::Result<f64> {
    Ok(committed_samples(&mut File::open(path)?)? as f64 / RATE as f64)
}

fn read_samples(path: &Path, offset: usize, count: usize) -> io::Result<Vec<u8>> {
    let mut file = File::open(path)?;
    let available = committed_samples(&mut file)?;
    let count = count.min(available.saturating_sub(offset));
    file.seek(SeekFrom::Start((HEADER + offset * 2) as u64))?;
    let mut bytes = vec![0; count * 2];
    file.read_exact(&mut bytes)?;
    Ok(bytes)
}

pub fn pcm(path: &Path, start: f64, end: f64) -> io::Result<Vec<f32>> {
    Ok(read_samples(
        path,
        (start * RATE as f64) as usize,
        ((end - start) * RATE as f64).round() as usize,
    )?
    .as_chunks::<2>()
    .0
    .iter()
    .map(|s| f32::from(i16::from_le_bytes(*s)) / f32::from(i16::MAX))
    .collect())
}

pub fn clip(path: &Path, start: f64, end: f64) -> io::Result<Vec<u8>> {
    let bytes = read_samples(
        path,
        (start * RATE as f64) as usize,
        ((end - start) * RATE as f64).round() as usize,
    )?;
    let mut wav = header(bytes.len() / 2).to_vec();
    wav.extend(bytes);
    Ok(wav)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn committed_audio_can_be_read_while_recording() {
        let path = std::env::temp_dir().join(format!("velo-live-wave-{}.wav", std::process::id()));
        let mut writer = Recording::create(&path).unwrap();
        writer.append(&vec![0.5; RATE]).unwrap();
        writer.append(&vec![-0.5; RATE]).unwrap();
        assert_eq!(duration(&path).unwrap(), 2.0);
        assert_eq!(pcm(&path, 1.0, 3.0).unwrap().len(), RATE);
        let audio = clip(&path, 1.0, 1.5).unwrap();
        assert_eq!(audio.len(), HEADER + RATE);
        assert_eq!(&audio[..4], b"RIFF");
        assert!(pcm(&path, 1.0, 1.5).unwrap()[0] < -0.49);
        drop(writer);
        std::fs::remove_file(path).unwrap();
    }
}
