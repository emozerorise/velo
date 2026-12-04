// File-provider flags describe availability. Allocated bytes are unreliable for
// sparse or compressed files, so never interpret them as download progress.
use serde::Serialize;
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, Serialize)]
pub struct CloudSource {
    provider: Option<&'static str>,
    partial: bool,
}

fn provider(path: &str) -> Option<&'static str> {
    let mut cloud_root = false;
    for part in path.split(['/', '\\']) {
        if cloud_root && part.starts_with("GoogleDrive-") {
            return Some("Google Drive");
        }
        if part == "com~apple~CloudDocs" || part == "iCloudDrive" {
            return Some("iCloud Drive");
        }
        if part == "OneDrive"
            || part.starts_with("OneDrive - ")
            || (cloud_root && part.starts_with("OneDrive-"))
        {
            return Some("OneDrive");
        }
        if part == "Dropbox" || (cloud_root && part.starts_with("Dropbox-")) {
            return Some("Dropbox");
        }
        cloud_root = part == "CloudStorage";
    }
    None
}

#[cfg(any(target_os = "macos", test))]
fn partial_mac(flags: u32) -> bool {
    flags & 0x4000_0000 != 0 // SF_DATALESS
}

#[cfg(any(windows, test))]
fn partial_windows(attributes: u32) -> bool {
    // OFFLINE, RECALL_ON_OPEN or RECALL_ON_DATA_ACCESS.
    attributes & (0x1000 | 0x40000 | 0x400000) != 0
}

fn partial(path: &str) -> bool {
    #[cfg(target_os = "macos")]
    {
        use std::os::macos::fs::MetadataExt;
        std::fs::metadata(path).is_ok_and(|m| partial_mac(m.st_flags()))
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        std::fs::metadata(path).is_ok_and(|m| partial_windows(m.file_attributes()))
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = path;
        false
    }
}

pub fn monitor(path: &str) -> impl FnMut() -> Option<CloudSource> + '_ {
    let provider = provider(path);
    let mut last = None::<Instant>;
    let mut source = None;
    move || {
        if last.is_none_or(|time| time.elapsed() >= Duration::from_secs(3)) {
            let partial = partial(path);
            source = (partial || provider.is_some()).then_some(CloudSource { provider, partial });
            last = Some(Instant::now());
        }
        source
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn identifies_provider_without_exposing_account_or_confusing_local_names() {
        assert_eq!(
            provider("/Users/a/Library/CloudStorage/GoogleDrive-private/My Drive/a.mp4"),
            Some("Google Drive")
        );
        assert_eq!(
            provider("/Users/a/Library/Mobile Documents/com~apple~CloudDocs/a"),
            Some("iCloud Drive")
        );
        assert_eq!(provider(r"C:\Users\a\OneDrive - Team\x"), Some("OneDrive"));
        assert_eq!(provider("/tmp/GoogleDrive-video.mp4"), None);
    }

    #[test]
    fn only_os_placeholder_flags_indicate_missing_data() {
        assert!(partial_mac(0x40000060));
        assert!(!partial_mac(0x60));
        assert!(partial_windows(0x00400000));
        assert!(!partial_windows(0x20));
    }
}
