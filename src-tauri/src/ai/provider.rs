//! What every provider shares: the request and reply types, the endpoint a profile turns into, and the HTTP
//! plumbing (idle timeout, one 429 retry, cancellation, error mapping). The two wire formats sit on top.
use crate::ai::keystore::Secret;
use crate::ai::profiles::{self, Auth, Profile, WireFormat};
use crate::ai::sse::{SseEvent, SseParser};
use crate::error::AiError;
use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_TYPE, RETRY_AFTER};
use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::time::{Duration, Instant};
use tokio_util::sync::CancellationToken;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Effort {
    Low,
    Medium,
}

impl Effort {
    pub fn as_str(self) -> &'static str {
        match self {
            Effort::Low => "low",
            Effort::Medium => "medium",
        }
    }
}

/// One request to a model: a system prompt and a single user message.
#[derive(Debug, Clone)]
pub struct AiRequest {
    pub system: String,
    pub user: String,
    pub max_tokens: u32,
    pub effort: Effort,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiUsage {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub stop_reason: Option<String>,
}

/// What `ai_run` streams to the webview.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "type")]
pub enum AiChunk {
    Text { text: String },
    Done { usage: AiUsage },
    Error { error: AiError },
}

/// Where chunks go. `send` says whether they were delivered; a receiver that is gone (the page reloaded or the
/// window closed) answers `false` and the request is stopped.
pub trait ChunkSink: Send + Sync {
    fn send(&self, chunk: AiChunk) -> bool;
}

impl ChunkSink for tauri::ipc::Channel<AiChunk> {
    fn send(&self, chunk: AiChunk) -> bool {
        tauri::ipc::Channel::send(self, chunk).is_ok()
    }
}

/// Cancels `token` the first time `inner` fails to deliver a chunk.
pub struct GuardedSink<S: ChunkSink> {
    pub inner: S,
    pub token: CancellationToken,
}

impl<S: ChunkSink> ChunkSink for GuardedSink<S> {
    fn send(&self, chunk: AiChunk) -> bool {
        let ok = self.inner.send(chunk);
        if !ok {
            self.token.cancel();
        }
        ok
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestReport {
    pub latency_ms: u64,
    pub reply: String,
    pub model: String,
    pub model_count: usize,
    pub models: Vec<ModelInfo>,
    /// Why the model list could not be read, when the test reply itself worked.
    pub models_error: Option<String>,
}

/// The timings, injectable so tests need not wait 30 seconds.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    /// No bytes for this long ends the request with `Timeout`.
    pub idle: Duration,
    /// The longest `retry-after` that is waited out (once).
    pub retry_cap: Duration,
}

impl Default for Limits {
    fn default() -> Self {
        Limits { idle: Duration::from_secs(30), retry_cap: Duration::from_secs(20) }
    }
}

/// A profile plus its key, ready to talk to a server.
#[derive(Clone)]
pub struct Endpoint {
    pub wire: WireFormat,
    pub base_url: String,
    pub model: String,
    pub auth: Auth,
    pub key: Option<Secret>,
    pub extra_headers: BTreeMap<String, String>,
    pub extra_body: Option<Map<String, Value>>,
    pub fallbacks: bool,
    pub max_tokens_field: &'static str,
}

impl std::fmt::Debug for Endpoint {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Endpoint").field("wire", &self.wire).field("base_url", &self.base_url).field("model", &self.model).field("key", &self.key.as_ref().map(|_| "<redacted>")).finish()
    }
}

impl Endpoint {
    /// Re-checks the profile (a hand-edited settings file gets no shortcut) before any key is used.
    pub fn from_profile(profile: &Profile, key: Option<Secret>) -> Result<Endpoint, AiError> {
        profiles::validate(profile)?;
        Ok(Endpoint {
            wire: profile.wire,
            base_url: profile.base_url.trim().trim_end_matches('/').to_string(),
            model: profile.model.trim().to_string(),
            auth: profile.auth.clone(),
            key,
            extra_headers: profile.extra_headers.clone(),
            extra_body: profile.extra_body.clone(),
            fallbacks: profile.fallbacks,
            max_tokens_field: profiles::max_tokens_field(profile),
        })
    }

    pub fn require_model(&self) -> Result<(), AiError> {
        if self.model.is_empty() {
            return Err(AiError::Invalid("Choose a model for this profile first (Fetch models, or type its name).".into()));
        }
        Ok(())
    }

    fn secret(&self) -> &str {
        self.key.as_ref().map(Secret::expose).unwrap_or("")
    }

    pub fn scrub(&self, e: AiError) -> AiError {
        e.scrubbed(self.secret())
    }

    pub fn url(&self, path: &str) -> String {
        format!("{}{}", self.base_url, path)
    }

    /// Extra headers first, then the fixed ones on top, so nothing the user typed can win.
    pub fn headers(&self, fixed: &[(&'static str, &str)]) -> Result<HeaderMap, AiError> {
        let mut map = HeaderMap::new();
        let bad = |what: &str| AiError::Invalid(format!("The {what} contains characters a header cannot hold."));
        for (k, v) in &self.extra_headers {
            map.insert(HeaderName::from_bytes(k.as_bytes()).map_err(|_| bad("extra header name"))?, HeaderValue::from_str(v).map_err(|_| bad("extra header value"))?);
        }
        for (k, v) in fixed {
            map.insert(HeaderName::from_static(k), HeaderValue::from_str(v).map_err(|_| bad("header"))?);
        }
        if let (Some(key), Auth::Header { name }) = (&self.key, &self.auth) {
            map.insert(HeaderName::from_bytes(name.as_bytes()).map_err(|_| bad("auth header name"))?, secret_value(key.expose())?);
        }
        Ok(map)
    }

    /// The `Authorization: Bearer` header of the OpenAI wire (when auth is the default and a key exists).
    pub fn bearer(&self, map: &mut HeaderMap) -> Result<(), AiError> {
        if let (Some(key), Auth::Default) = (&self.key, &self.auth) {
            map.insert(AUTHORIZATION, secret_value(&format!("Bearer {}", key.expose()))?);
        }
        Ok(())
    }

    pub fn merge_body(&self, body: &mut Map<String, Value>) {
        if let Some(extra) = &self.extra_body {
            for (k, v) in extra {
                if !profiles::PROTECTED_BODY_KEYS.contains(&k.as_str()) {
                    body.entry(k.clone()).or_insert_with(|| v.clone());
                }
            }
        }
    }
}

fn secret_value(s: &str) -> Result<HeaderValue, AiError> {
    let mut v = HeaderValue::from_str(s).map_err(|_| AiError::Invalid("The key contains characters a header cannot hold. Paste it again without line breaks.".into()))?;
    v.set_sensitive(true);
    Ok(v)
}

pub fn json_headers(map: &mut HeaderMap) {
    map.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    map.insert(ACCEPT, HeaderValue::from_static("text/event-stream"));
}

/// The two wire formats, behind one shape.
#[allow(async_fn_in_trait)]
pub trait Provider: Send + Sync {
    async fn stream(&self, req: &AiRequest, sink: &dyn ChunkSink, cancel: &CancellationToken) -> Result<AiUsage, AiError>;
    async fn list_models(&self, cancel: &CancellationToken) -> Result<Vec<ModelInfo>, AiError>;
}

/// Every event of a reply goes through one of these.
pub enum Flow {
    Continue,
    Done,
}

pub trait Decoder {
    fn event(&mut self, ev: &SseEvent, sink: &dyn ChunkSink) -> Result<Flow, AiError>;
    /// The stream ended (cleanly, or after `Done`).
    fn finish(self, done: bool) -> Result<AiUsage, AiError>;
}

fn net_error(e: reqwest::Error) -> AiError {
    if e.is_timeout() {
        return AiError::Timeout;
    }
    let hint = if e.is_connect() { "check the base URL and your connection" } else { "the connection dropped" };
    AiError::Network(format!("{hint} ({})", e.without_url()))
}

async fn guarded<T>(cancel: &CancellationToken, idle: Duration, fut: impl std::future::Future<Output = T>) -> Result<T, AiError> {
    tokio::select! {
        biased;
        _ = cancel.cancelled() => Err(AiError::Cancelled),
        r = tokio::time::timeout(idle, fut) => r.map_err(|_| AiError::Timeout),
    }
}

/// The service's own words for what went wrong, short and free of anything but text.
fn message_of(body: &str) -> String {
    let from_json = serde_json::from_str::<Value>(body).ok().and_then(|v| {
        v.pointer("/error/message").or_else(|| v.get("message")).or_else(|| v.get("error")).and_then(Value::as_str).map(str::to_string)
    });
    let text = from_json.unwrap_or_else(|| body.trim().to_string());
    let text: String = text.chars().filter(|c| !c.is_control() || *c == ' ').take(240).collect();
    if text.is_empty() { "no details given".into() } else { text }
}

/// The longest wait a service can ask for that is still reported as such.
pub const MAX_RETRY_SECS: u64 = 86_400;

/// `retry-after` as seconds: a number, or an HTTP date (counted from now). Never more than a day.
pub fn retry_after_secs(headers: &HeaderMap) -> Option<u64> {
    let v = headers.get(RETRY_AFTER)?.to_str().ok()?.trim();
    let secs = match v.parse::<f64>() {
        Ok(f) if f.is_finite() && f >= 0.0 => f.ceil() as u64,
        Ok(_) => return None,
        Err(_) => {
            let when = chrono::DateTime::parse_from_rfc2822(v).ok()?;
            (when.timestamp() - chrono::Utc::now().timestamp()).max(0) as u64
        }
    };
    Some(secs.min(MAX_RETRY_SECS))
}

/// The most of an error or non-stream body that is read.
const MAX_BODY_BYTES: usize = 1024 * 1024;

async fn read_capped(mut resp: reqwest::Response, cancel: &CancellationToken, idle: Duration) -> Result<Vec<u8>, AiError> {
    let mut out = Vec::new();
    loop {
        match guarded(cancel, idle, resp.chunk()).await?.map_err(net_error)? {
            None => return Ok(out),
            Some(c) => {
                out.extend_from_slice(&c);
                if out.len() > MAX_BODY_BYTES {
                    return Err(AiError::Malformed("the reply was larger than MarkFlow reads (1 MB)".into()));
                }
            }
        }
    }
}

async fn error_for(resp: reqwest::Response, cancel: &CancellationToken, idle: Duration) -> AiError {
    let status = resp.status();
    let retry = retry_after_secs(resp.headers());
    match status.as_u16() {
        401 | 403 => return AiError::Unauthorized,
        429 => return AiError::RateLimited { retry_after: retry },
        _ => {}
    }
    if status.is_redirection() {
        // Never followed: the key and the request would go wherever the answer points.
        return AiError::Http { status: status.as_u16(), message: "The address redirects somewhere else, so MarkFlow stopped to keep your key safe. Use the final address as the base URL.".into() };
    }
    let body = match read_capped(resp, cancel, idle).await {
        Ok(b) => String::from_utf8_lossy(&b).into_owned(),
        Err(AiError::Malformed(_)) => String::new(),
        Err(e) => return e,
    };
    AiError::Http { status: status.as_u16(), message: message_of(&body) }
}

/// Sends a request: honours one `retry-after` (up to the cap), maps failures to `AiError`.
pub async fn send(make: impl Fn() -> reqwest::RequestBuilder, cancel: &CancellationToken, limits: Limits) -> Result<reqwest::Response, AiError> {
    let mut retried = false;
    loop {
        let resp = guarded(cancel, limits.idle, make().send()).await?.map_err(net_error)?;
        if resp.status().as_u16() == 429 {
            let wait = retry_after_secs(resp.headers());
            let secs = wait.unwrap_or(1);
            if !retried && Duration::from_secs(secs) <= limits.retry_cap {
                retried = true;
                tokio::select! {
                    biased;
                    _ = cancel.cancelled() => return Err(AiError::Cancelled),
                    _ = tokio::time::sleep(Duration::from_secs(secs)) => {}
                }
                continue;
            }
            return Err(AiError::RateLimited { retry_after: wait });
        }
        if !resp.status().is_success() {
            return Err(error_for(resp, cancel, limits.idle).await);
        }
        return Ok(resp);
    }
}

/// Reads a successful reply as an event stream through `decoder`.
pub async fn drive<D: Decoder>(resp: reqwest::Response, mut decoder: D, sink: &dyn ChunkSink, cancel: &CancellationToken, limits: Limits) -> Result<AiUsage, AiError> {
    let ctype = resp.headers().get(CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_ascii_lowercase();
    if ctype.contains("text/html") || ctype.contains("application/json") {
        let body = String::from_utf8_lossy(&read_capped(resp, cancel, limits.idle).await?).into_owned();
        let detail = if ctype.contains("json") { message_of(&body) } else { "a web page".into() };
        return Err(AiError::Malformed(format!("the server answered with {detail} instead of a stream; check the base URL")));
    }
    let mut parser = SseParser::default();
    let mut stream = resp.bytes_stream();
    let mut done = false;
    'read: loop {
        let next = guarded(cancel, limits.idle, stream.next()).await?;
        match next {
            None => break,
            Some(Err(e)) => return Err(net_error(e)),
            Some(Ok(bytes)) => {
                let events = parser.feed(&bytes).map_err(|_| AiError::Malformed("a piece of the stream was larger than MarkFlow reads (1 MB)".into()))?;
                for ev in events {
                    if let Flow::Done = decoder.event(&ev, sink)? {
                        done = true;
                        break 'read;
                    }
                }
            }
        }
    }
    if !done {
        if let Some(ev) = parser.finish() {
            if let Flow::Done = decoder.event(&ev, sink)? {
                done = true;
            }
        }
    }
    decoder.finish(done)
}

/// A short GET with the same guards (the model lists).
pub async fn get_json(client: &reqwest::Client, url: String, headers: HeaderMap, cancel: &CancellationToken, limits: Limits) -> Result<Value, AiError> {
    let resp = send(|| client.get(&url).headers(headers.clone()), cancel, limits).await?;
    let bytes = read_capped(resp, cancel, limits.idle).await?;
    serde_json::from_slice(&bytes).map_err(|_| AiError::Malformed("the model list was not JSON; check the base URL".into()))
}

/// Model ids from either wire format's list reply (`data` array, or Ollama-style `models`).
pub fn parse_models(v: &Value) -> Vec<ModelInfo> {
    let arr = v.get("data").or_else(|| v.get("models")).and_then(Value::as_array).cloned().unwrap_or_default();
    let mut out: Vec<ModelInfo> = arr
        .iter()
        .filter_map(|m| {
            let raw = m.get("id").or_else(|| m.get("name")).and_then(Value::as_str)?;
            let id = raw.strip_prefix("models/").unwrap_or(raw).to_string();
            let name = m.get("display_name").and_then(Value::as_str).unwrap_or(&id).to_string();
            Some(ModelInfo { id, name })
        })
        .collect();
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out.dedup_by(|a, b| a.id == b.id);
    out
}

/// The oldest TLS an AI request accepts: TLS 1.0 and 1.1 are refused before a key is sent.
pub const MIN_TLS: reqwest::tls::Version = reqwest::tls::Version::TLS_1_2;

/// Redirects are never followed: a 3xx would carry the key and the request body to wherever it points. HTTPS needs
/// TLS 1.2 or later (`MIN_TLS`).
pub fn build_client_with(no_proxy: bool) -> reqwest::Client {
    let mut b = reqwest::Client::builder()
        .user_agent(concat!("MarkFlow/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .min_tls_version(MIN_TLS);
    if no_proxy {
        b = b.no_proxy();
    }
    b.build().expect("HTTP client")
}

pub fn build_client() -> reqwest::Client {
    build_client_with(false)
}

/// One client for the internet (system proxy settings apply) and one for this computer (never proxied).
pub struct Clients {
    net: reqwest::Client,
    local: reqwest::Client,
}

impl Default for Clients {
    fn default() -> Self {
        Clients { net: build_client_with(false), local: build_client_with(true) }
    }
}

impl Clients {
    pub fn for_url(&self, base_url: &str) -> &reqwest::Client {
        let local = url::Url::parse(base_url.trim()).ok().and_then(|u| u.host_str().map(profiles::is_loopback_host)).unwrap_or(false);
        if local { &self.local } else { &self.net }
    }
}

/// Runs one request to completion: chunks go to `sink`, then exactly one `Done` or `Error`. Nothing returned or
/// sent carries the key.
pub async fn run_to_sink(client: &reqwest::Client, ep: &Endpoint, limits: Limits, req: &AiRequest, sink: &dyn ChunkSink, cancel: &CancellationToken) {
    let result = match ep.wire {
        WireFormat::AnthropicMessages => crate::ai::anthropic::Anthropic::new(client.clone(), ep.clone(), limits).stream(req, sink, cancel).await,
        WireFormat::OpenAiChat => crate::ai::openai_compat::OpenAiCompat::new(client.clone(), ep.clone(), limits).stream(req, sink, cancel).await,
    };
    let _ = match result {
        Ok(usage) => sink.send(AiChunk::Done { usage }),
        Err(e) => sink.send(AiChunk::Error { error: ep.scrub(e) }),
    };
}

pub async fn list_models(client: &reqwest::Client, ep: &Endpoint, limits: Limits, cancel: &CancellationToken) -> Result<Vec<ModelInfo>, AiError> {
    let r = match ep.wire {
        WireFormat::AnthropicMessages => crate::ai::anthropic::Anthropic::new(client.clone(), ep.clone(), limits).list_models(cancel).await,
        WireFormat::OpenAiChat => crate::ai::openai_compat::OpenAiCompat::new(client.clone(), ep.clone(), limits).list_models(cancel).await,
    };
    r.map_err(|e| ep.scrub(e))
}

struct Collect(std::sync::Mutex<String>);
impl ChunkSink for Collect {
    fn send(&self, chunk: AiChunk) -> bool {
        if let AiChunk::Text { text } = chunk {
            self.0.lock().expect("collect lock").push_str(&text);
        }
        true
    }
}

/// A tiny request, its latency and the model list.
pub async fn test(client: &reqwest::Client, ep: &Endpoint, limits: Limits, cancel: &CancellationToken) -> Result<TestReport, AiError> {
    ep.require_model()?;
    let req = AiRequest { system: "Answer with the single word: ok".into(), user: "ok?".into(), max_tokens: 256, effort: Effort::Low };
    let sink = Collect(Default::default());
    let started = Instant::now();
    let result = match ep.wire {
        WireFormat::AnthropicMessages => crate::ai::anthropic::Anthropic::new(client.clone(), ep.clone(), limits).stream(&req, &sink, cancel).await,
        WireFormat::OpenAiChat => crate::ai::openai_compat::OpenAiCompat::new(client.clone(), ep.clone(), limits).stream(&req, &sink, cancel).await,
    };
    result.map_err(|e| ep.scrub(e))?;
    let latency_ms = started.elapsed().as_millis() as u64;
    let reply = sink.0.lock().expect("collect lock").trim().to_string();
    let (models, models_error) = match list_models(client, ep, limits, cancel).await {
        Ok(m) => (m, None),
        Err(e) => (Vec::new(), Some(e.to_string())),
    };
    Ok(TestReport { latency_ms, reply, model: ep.model.clone(), model_count: models.len(), models, models_error })
}

#[cfg(test)]
mod tls_tests {
    /// Both clients build with the TLS floor (schannel and the other native backends accept it).
    #[test]
    fn clients_build_with_a_tls_1_2_floor() {
        assert_eq!(super::MIN_TLS, reqwest::tls::Version::TLS_1_2);
        let _ = super::Clients::default();
    }

    /// Every HTTP client in the app is made by `build_client_with`, which sets the floor: a client built elsewhere
    /// would not have it.
    #[test]
    fn no_http_client_is_built_without_the_tls_floor() {
        fn walk(dir: &std::path::Path, out: &mut Vec<std::path::PathBuf>) {
            for e in std::fs::read_dir(dir).unwrap().flatten() {
                let p = e.path();
                if p.is_dir() {
                    walk(&p, out);
                } else if p.extension().is_some_and(|x| x == "rs") {
                    out.push(p);
                }
            }
        }
        let mut files = Vec::new();
        walk(&std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut files);
        let needle = ["Client::", "builder("].concat();
        let builders: Vec<_> = files.iter().filter(|f| std::fs::read_to_string(f).unwrap().contains(&needle)).collect();
        assert_eq!(builders.len(), 1, "{builders:?}");
        assert!(builders[0].ends_with("ai/provider.rs") || builders[0].ends_with("ai\\provider.rs"));
    }
}
