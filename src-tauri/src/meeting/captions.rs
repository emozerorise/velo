use serde::{Deserialize, Serialize};
use std::{
    io::{Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter};

const MAX_HEADERS: usize = 4096;
const MAX_BODY: usize = 32 * 1024;

pub(super) struct Bridge {
    stopped: Arc<AtomicBool>,
}

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Caption {
    id: String,
    speaker: String,
    text: String,
}

#[derive(Deserialize)]
struct Envelope {
    captions: Vec<Caption>,
}

#[derive(Clone, Serialize)]
struct CaptionEvent {
    id: String,
    elapsed: f64,
    captions: Vec<Caption>,
}

impl Drop for Bridge {
    fn drop(&mut self) {
        self.stopped.store(true, Ordering::Release);
    }
}

impl Bridge {
    pub(super) fn start(
        app: AppHandle,
        id: String,
        clock: Arc<AtomicU64>,
        paused: Arc<AtomicBool>,
    ) -> Result<(Self, String), String> {
        let mut random = [0u8; 16];
        getrandom::fill(&mut random).map_err(|_| "caption_bridge")?;
        let token = random
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>();
        let authorization = format!("Bearer {token}");
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(|_| "caption_bridge")?;
        listener
            .set_nonblocking(true)
            .map_err(|_| "caption_bridge")?;
        let port = listener.local_addr().map_err(|_| "caption_bridge")?.port();
        let bridge = Self {
            stopped: Arc::new(AtomicBool::new(false)),
        };
        let stopped = bridge.stopped.clone();
        std::thread::Builder::new()
            .name("velo-meet-captions".into())
            .spawn(move || {
                while !stopped.load(Ordering::Acquire) {
                    match listener.accept() {
                        Ok((mut stream, peer)) if peer.ip().is_loopback() => {
                            let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
                            let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));
                            handle(&mut stream, &authorization, |captions| {
                                if !stopped.load(Ordering::Acquire)
                                    && !paused.load(Ordering::Acquire)
                                {
                                    let _ = app.emit(
                                        "velo://meeting-captions",
                                        CaptionEvent {
                                            id: id.clone(),
                                            elapsed: clock.load(Ordering::Acquire) as f64 / 1000.0,
                                            captions,
                                        },
                                    );
                                }
                            });
                        }
                        Ok(_) => {}
                        Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                            std::thread::sleep(Duration::from_millis(30));
                        }
                        Err(_) => break,
                    }
                }
            })
            .map_err(|_| "caption_bridge")?;
        Ok((bridge, format!("{port}:{token}")))
    }
}

fn extension_origin(value: &str) -> bool {
    value
        .strip_prefix("chrome-extension://")
        .is_some_and(|id| id.len() == 32 && id.bytes().all(|byte| (b'a'..=b'p').contains(&byte)))
}

struct Request {
    length: usize,
    origin: Option<String>,
    preflight: bool,
}

fn parse_request(bytes: &[u8], authorization: &str) -> Result<Request, u16> {
    let mut headers = [httparse::EMPTY_HEADER; 32];
    let mut request = httparse::Request::new(&mut headers);
    if !matches!(request.parse(bytes), Ok(httparse::Status::Complete(_))) {
        return Err(400);
    }
    if request.path != Some("/v1/captions") {
        return Err(404);
    }
    let header = |name: &str| -> Result<Option<&str>, u16> {
        let mut values = request
            .headers
            .iter()
            .filter(|h| h.name.eq_ignore_ascii_case(name));
        let value = values
            .next()
            .map(|h| std::str::from_utf8(h.value).map(str::trim))
            .transpose()
            .map_err(|_| 400u16)?;
        if values.next().is_some() {
            return Err(400);
        }
        Ok(value)
    };
    let origin = header("Origin")?;
    if origin.is_some_and(|value| !extension_origin(value)) {
        return Err(403);
    }
    if request.method == Some("OPTIONS") && origin.is_some() {
        return Ok(Request {
            length: 0,
            origin: origin.map(str::to_owned),
            preflight: true,
        });
    }
    if request.method != Some("POST") {
        return Err(405);
    }
    if header("Authorization")? != Some(authorization) {
        return Err(403);
    }
    if header("Transfer-Encoding")?.is_some() || header("Content-Encoding")?.is_some() {
        return Err(400);
    }
    if header("Content-Type")? != Some("application/json") {
        return Err(415);
    }
    let length: usize = header("Content-Length")?
        .and_then(|v| v.parse().ok())
        .ok_or(400u16)?;
    if length > MAX_BODY {
        return Err(413);
    }
    Ok(Request {
        length,
        origin: origin.map(str::to_owned),
        preflight: false,
    })
}

fn response(stream: &mut TcpStream, status: u16, origin: Option<&str>) {
    let origin = origin.map(|origin| format!(
        "Access-Control-Allow-Origin: {origin}\r\nAccess-Control-Allow-Methods: POST\r\nAccess-Control-Allow-Headers: authorization, content-type\r\nAccess-Control-Allow-Private-Network: true\r\n"
    )).unwrap_or_default();
    let _ = write!(stream, "HTTP/1.1 {status} Velo\r\nContent-Length: 0\r\nConnection: close\r\nCache-Control: no-store\r\n{origin}\r\n");
}

fn handle(stream: &mut TcpStream, authorization: &str, publish: impl FnOnce(Vec<Caption>)) {
    let deadline = Instant::now() + Duration::from_secs(1);
    let mut input = Vec::with_capacity(1024);
    let mut buffer = [0u8; 1024];
    let end = loop {
        if input.len() >= MAX_HEADERS || Instant::now() >= deadline {
            response(stream, 431, None);
            return;
        }
        let Ok(count) = stream.read(&mut buffer) else {
            return;
        };
        if count == 0 {
            return;
        }
        input.extend_from_slice(&buffer[..count]);
        if let Some(index) = input.windows(4).position(|p| p == b"\r\n\r\n") {
            break index + 4;
        }
    };
    if end > MAX_HEADERS {
        response(stream, 431, None);
        return;
    }
    let request = match parse_request(&input[..end], authorization) {
        Ok(request) => request,
        Err(status) => {
            response(stream, status, None);
            return;
        }
    };
    if !request.preflight {
        let needed = end + request.length;
        while input.len() < needed {
            if Instant::now() >= deadline {
                return;
            }
            let Ok(count) = stream.read(&mut buffer) else {
                return;
            };
            if count == 0 {
                return;
            }
            input.extend_from_slice(&buffer[..count]);
        }
        let Ok(envelope) = serde_json::from_slice::<Envelope>(&input[end..needed]) else {
            response(stream, 400, request.origin.as_deref());
            return;
        };
        if envelope.captions.len() > 12
            || envelope.captions.iter().any(|caption| {
                caption.id.len() != 36
                    || !caption
                        .id
                        .bytes()
                        .all(|b| b.is_ascii_hexdigit() || b == b'-')
                    || caption.speaker.is_empty()
                    || caption.speaker.chars().count() > 80
                    || caption.text.is_empty()
                    || caption.text.chars().count() > 2000
            })
        {
            response(stream, 400, request.origin.as_deref());
            return;
        }
        publish(envelope.captions);
    }
    response(stream, 204, request.origin.as_deref());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_a_valid_local_protocol_request() {
        let make = |origin, token, length| {
            format!(
            "POST /v1/captions HTTP/1.1\r\nOrigin: {origin}\r\nAuthorization: Bearer {token}\r\nContent-Type: application/json\r\nContent-Length: {length}\r\n\r\n"
        )
        };
        let extension = "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        assert!(parse_request(make(extension, "right", 30).as_bytes(), "Bearer right").is_ok());
        assert_eq!(
            parse_request(
                make("https://meet.google.com", "right", 30).as_bytes(),
                "Bearer right"
            )
            .err(),
            Some(403)
        );
        assert_eq!(
            parse_request(make(extension, "wrong", 30).as_bytes(), "Bearer right").err(),
            Some(403)
        );
        assert_eq!(
            parse_request(
                make(extension, "right", MAX_BODY + 1).as_bytes(),
                "Bearer right"
            )
            .err(),
            Some(413)
        );
    }

    #[test]
    fn delivers_a_caption_over_a_real_loopback_request() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let address = listener.local_addr().unwrap();
        let (sender, receiver) = std::sync::mpsc::channel();
        let server = std::thread::spawn(move || {
            let (mut stream, address) = listener.accept().unwrap();
            assert!(address.ip().is_loopback());
            handle(&mut stream, "Bearer key", |items| {
                sender.send(items).unwrap()
            });
        });
        let body = r#"{"captions":[{"id":"b8173c41-e456-4216-a0fe-0357d235e840","speaker":"Ann","text":"Check the inventory list."}]}"#;
        let mut client = TcpStream::connect(address).unwrap();
        write!(client,
            "POST /v1/captions HTTP/1.1\r\nHost: {address}\r\nContent-Type: application/json\r\nAuthorization: Bearer key\r\nContent-Length: {}\r\n\r\n{body}",
            body.len(),
        ).unwrap();
        let mut reply = String::new();
        client.read_to_string(&mut reply).unwrap();
        assert!(reply.starts_with("HTTP/1.1 204"));
        let items = receiver.recv_timeout(Duration::from_secs(1)).unwrap();
        assert_eq!(items[0].speaker, "Ann");
        assert_eq!(items[0].text, "Check the inventory list.");
        server.join().unwrap();
    }
}
