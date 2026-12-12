//! The provider layer against a local mock server (no real service is ever contacted, no real key used).
use super::anthropic::{Anthropic, API_VERSION, FALLBACK_BETA};
use super::keystore::Secret;
use super::openai_compat::OpenAiCompat;
use super::profiles::{Auth, WireFormat};
use super::provider::*;
use crate::error::AiError;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio_util::sync::CancellationToken;

const KEY: &str = "sk-test-NOT-A-REAL-KEY-9f8e7d";

// ---- a tiny HTTP server that scripts replies ------------------------------------------------------------------

#[derive(Debug, Clone)]
struct Captured {
    method: String,
    path: String,
    headers: Vec<(String, String)>,
    body: String,
}

impl Captured {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
    }
    fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap_or(Value::Null)
    }
}

enum Part {
    Data(String),
    /// Hold the connection open and say nothing more.
    Stall,
}

struct Reply {
    status: u16,
    headers: Vec<(&'static str, String)>,
    parts: Vec<Part>,
}

fn sse_reply(parts: Vec<Part>) -> Reply {
    Reply { status: 200, headers: vec![("Content-Type", "text/event-stream".into())], parts }
}

fn plain(status: u16, ctype: &'static str, body: &str) -> Reply {
    Reply { status, headers: vec![("Content-Type", ctype.into())], parts: vec![Part::Data(body.into())] }
}

fn ev(name: &str, data: Value) -> Part {
    Part::Data(format!("event: {name}\ndata: {data}\n\n"))
}

struct Mock {
    base: String,
    hits: Arc<Mutex<Vec<Captured>>>,
    task: tokio::task::JoinHandle<()>,
}

impl Mock {
    fn hits(&self) -> Vec<Captured> {
        self.hits.lock().unwrap().clone()
    }
}

impl Drop for Mock {
    fn drop(&mut self) {
        self.task.abort();
    }
}

async fn serve(handler: impl Fn(usize, &Captured) -> Reply + Send + Sync + 'static) -> Mock {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}/v1", listener.local_addr().unwrap());
    let hits: Arc<Mutex<Vec<Captured>>> = Default::default();
    let (h2, handler) = (hits.clone(), Arc::new(handler));
    let task = tokio::spawn(async move {
        loop {
            let Ok((mut sock, _)) = listener.accept().await else { return };
            let (hits, handler) = (h2.clone(), handler.clone());
            tokio::spawn(async move {
                let mut buf = Vec::new();
                let mut tmp = [0u8; 4096];
                let head_end = loop {
                    let n = sock.read(&mut tmp).await.unwrap_or(0);
                    if n == 0 {
                        return;
                    }
                    buf.extend_from_slice(&tmp[..n]);
                    if let Some(p) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                        break p + 4;
                    }
                };
                let head = String::from_utf8_lossy(&buf[..head_end]).to_string();
                let mut lines = head.split("\r\n");
                let mut first = lines.next().unwrap_or("").split(' ');
                let (method, path) = (first.next().unwrap_or("").to_string(), first.next().unwrap_or("").to_string());
                let headers: Vec<(String, String)> = lines.filter_map(|l| l.split_once(':').map(|(k, v)| (k.trim().to_string(), v.trim().to_string()))).collect();
                let len = headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("content-length")).and_then(|(_, v)| v.parse::<usize>().ok()).unwrap_or(0);
                while buf.len() < head_end + len {
                    let n = sock.read(&mut tmp).await.unwrap_or(0);
                    if n == 0 {
                        break;
                    }
                    buf.extend_from_slice(&tmp[..n]);
                }
                let body = String::from_utf8_lossy(&buf[head_end..]).to_string();
                let cap = Captured { method, path, headers, body };
                let index = {
                    let mut h = hits.lock().unwrap();
                    h.push(cap.clone());
                    h.len() - 1
                };
                let reply = handler(index, &cap);
                let mut out = format!("HTTP/1.1 {} X\r\nConnection: close\r\n", reply.status);
                for (k, v) in &reply.headers {
                    out.push_str(&format!("{k}: {v}\r\n"));
                }
                out.push_str("\r\n");
                if sock.write_all(out.as_bytes()).await.is_err() {
                    return;
                }
                for part in reply.parts {
                    match part {
                        Part::Data(d) => {
                            if sock.write_all(d.as_bytes()).await.is_err() || sock.flush().await.is_err() {
                                return;
                            }
                        }
                        Part::Stall => tokio::time::sleep(Duration::from_secs(60)).await,
                    }
                }
                let _ = sock.shutdown().await;
            });
        }
    });
    Mock { base, hits, task }
}

// ---- helpers --------------------------------------------------------------------------------------------------

#[derive(Default)]
struct Collect(Mutex<Vec<AiChunk>>);
impl ChunkSink for Collect {
    fn send(&self, chunk: AiChunk) -> bool {
        self.0.lock().unwrap().push(chunk);
        true
    }
}

/// The mock servers are on this computer: no proxy, and (as always) no redirects.
fn build_client() -> reqwest::Client {
    build_client_with(true)
}
impl Collect {
    fn all(&self) -> Vec<AiChunk> {
        self.0.lock().unwrap().clone()
    }
    fn text(&self) -> String {
        self.all().iter().filter_map(|c| if let AiChunk::Text { text } = c { Some(text.as_str()) } else { None }).collect()
    }
}

fn endpoint(wire: WireFormat, base: &str, model: &str) -> Endpoint {
    Endpoint {
        wire,
        base_url: base.to_string(),
        model: model.to_string(),
        auth: Auth::Default,
        key: Some(Secret::new(KEY)),
        extra_headers: BTreeMap::new(),
        extra_body: None,
        fallbacks: false,
        max_tokens_field: "max_tokens",
    }
}

fn fast() -> Limits {
    Limits { idle: Duration::from_millis(400), retry_cap: Duration::from_secs(2) }
}

fn request(effort: Effort) -> AiRequest {
    AiRequest { system: "Be brief.".into(), user: "Say hello.".into(), max_tokens: 1024, effort }
}

async fn run(ep: &Endpoint, limits: Limits) -> (Collect, Result<AiUsage, AiError>) {
    let sink = Collect::default();
    let token = CancellationToken::new();
    let client = build_client();
    let r = match ep.wire {
        WireFormat::AnthropicMessages => Anthropic::new(client, ep.clone(), limits).stream(&request(Effort::Low), &sink, &token).await,
        WireFormat::OpenAiChat => OpenAiCompat::new(client, ep.clone(), limits).stream(&request(Effort::Low), &sink, &token).await,
    };
    (sink, r)
}

fn delta(text: &str) -> Part {
    ev("content_block_delta", json!({"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":text}}))
}

fn anthropic_ok(texts: &[&str]) -> Vec<Part> {
    let mut v = vec![
        ev("message_start", json!({"type":"message_start","message":{"id":"msg_1","usage":{"input_tokens":11,"output_tokens":1}}})),
        Part::Data("event: ping\ndata: {\"type\": \"ping\"}\n\n".into()),
        ev("content_block_start", json!({"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}})),
    ];
    v.extend(texts.iter().map(|t| delta(t)));
    v.push(ev("content_block_stop", json!({"type":"content_block_stop","index":0})));
    v.push(ev("message_delta", json!({"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":7}})));
    v.push(ev("message_stop", json!({"type":"message_stop"})));
    v
}

fn openai_chunk(text: &str) -> Part {
    Part::Data(format!("data: {}\n\n", json!({"choices":[{"index":0,"delta":{"content":text}}]})))
}

fn done() -> Part {
    Part::Data("data: [DONE]\n\n".into())
}

// ---- Anthropic ------------------------------------------------------------------------------------------------

#[tokio::test]
async fn anthropic_stream_assembles_text_deltas_in_order_and_sends_the_right_request() {
    let m = serve(|_, _| sse_reply(anthropic_ok(&["Hel", "lo", ", ", "world"]))).await;
    let ep = endpoint(WireFormat::AnthropicMessages, &m.base, "claude-opus-5-5");
    let (sink, r) = run(&ep, fast()).await;
    let usage = r.unwrap();
    assert_eq!(sink.text(), "Hello, world");
    assert_eq!(usage, AiUsage { input_tokens: 11, output_tokens: 7, stop_reason: Some("end_turn".into()) });
    let hit = &m.hits()[0];
    assert_eq!((hit.method.as_str(), hit.path.as_str()), ("POST", "/v1/messages"));
    assert_eq!(hit.header("x-api-key"), Some(KEY));
    assert_eq!(hit.header("anthropic-version"), Some("2026-10-21"));
    assert_eq!(API_VERSION, "2026-10-21");
    assert_eq!(hit.header("anthropic-beta"), None);
    assert!(hit.header("authorization").is_none());
    let b = hit.json();
    assert_eq!(b["model"], "claude-opus-5-5");
    assert_eq!(b["stream"], true);
    assert_eq!(b["max_tokens"], 1024);
    assert_eq!(b["output_config"], json!({"effort":"low"}));
    assert_eq!(b["messages"], json!([{"role":"user","content":"Say hello."}]));
    assert_eq!(b["system"], "Be brief.");
    assert!(b.get("thinking").is_none() && b.get("fallbacks").is_none());
}

#[tokio::test]
async fn no_request_body_carries_sampling_parameters() {
    let a = serve(|_, _| sse_reply(anthropic_ok(&["x"]))).await;
    let o = serve(|_, _| sse_reply(vec![openai_chunk("x"), done()])).await;
    run(&endpoint(WireFormat::AnthropicMessages, &a.base, "claude-opus-5-5"), fast()).await.1.unwrap();
    run(&endpoint(WireFormat::OpenAiChat, &o.base, "m"), fast()).await.1.unwrap();
    for hit in a.hits().iter().chain(o.hits().iter()) {
        for k in ["temperature", "top_p", "top_k"] {
            assert!(!hit.body.contains(k), "{k} was sent: {}", hit.body);
        }
    }
}

#[tokio::test]
async fn quality_actions_ask_for_medium_effort() {
    let m = serve(|_, _| sse_reply(anthropic_ok(&["x"]))).await;
    let ep = endpoint(WireFormat::AnthropicMessages, &m.base, "claude-opus-5-5");
    let sink = Collect::default();
    Anthropic::new(build_client(), ep, fast()).stream(&request(Effort::Medium), &sink, &CancellationToken::new()).await.unwrap();
    assert_eq!(m.hits()[0].json()["output_config"], json!({"effort":"medium"}));
}

#[tokio::test]
async fn thinking_deltas_and_unknown_events_are_ignored() {
    let m = serve(|_, _| {
        sse_reply(vec![
            ev("message_start", json!({"type":"message_start","message":{"usage":{"input_tokens":3}}})),
            ev("content_block_start", json!({"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}})),
            ev("content_block_delta", json!({"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"hmm, secret reasoning"}})),
            ev("content_block_delta", json!({"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"abc"}})),
            ev("content_block_stop", json!({"type":"content_block_stop","index":0})),
            ev("brand_new_event", json!({"type":"brand_new_event","anything":[1,2,3]})),
            Part::Data("event: ping\ndata: \n\n".into()),
            ev("content_block_delta", json!({"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Answer"}})),
            ev("content_block_delta", json!({"type":"content_block_delta","index":1,"delta":{"type":"citations_delta","citation":{}}})),
            ev("message_delta", json!({"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":2}})),
            ev("message_stop", json!({"type":"message_stop"})),
        ])
    })
    .await;
    let (sink, r) = run(&endpoint(WireFormat::AnthropicMessages, &m.base, "claude-opus-5-5"), fast()).await;
    r.unwrap();
    assert_eq!(sink.text(), "Answer");
}

#[tokio::test]
async fn a_refusal_stop_reason_is_refused() {
    let m = serve(|_, _| {
        sse_reply(vec![
            ev("message_start", json!({"type":"message_start","message":{"usage":{"input_tokens":3}}})),
            ev("message_delta", json!({"type":"message_delta","delta":{"stop_reason":"refusal"},"usage":{"output_tokens":0}})),
            ev("message_stop", json!({"type":"message_stop"})),
        ])
    })
    .await;
    let (_, r) = run(&endpoint(WireFormat::AnthropicMessages, &m.base, "claude-opus-5-5"), fast()).await;
    assert_eq!(r.unwrap_err(), AiError::Refused);
    assert!(AiError::Refused.to_string().contains("declined"));
}

#[tokio::test]
async fn fallbacks_are_sent_only_for_the_listed_models_and_only_when_on() {
    let cases = [
        ("claude-opus-5-5", true, true),
        ("claude-opus-5", true, true),
        ("claude-sonnet-5-5", true, true),
        ("claude-fable-5-2", true, true),
        ("claude-mythos-5-1", true, true),
        ("claude-opus-5-5", false, false),
        ("claude-haiku-5-5", true, false),
        ("claude-opus-4-8", true, false),
    ];
    for (model, toggle, expected) in cases {
        let m = serve(|_, _| sse_reply(anthropic_ok(&["x"]))).await;
        let mut ep = endpoint(WireFormat::AnthropicMessages, &m.base, model);
        ep.fallbacks = toggle;
        run(&ep, fast()).await.1.unwrap();
        let hit = &m.hits()[0];
        let want = json!("default");
        assert_eq!(hit.json().get("fallbacks"), expected.then_some(&want), "{model} {toggle}");
        assert_eq!(hit.header("anthropic-beta"), expected.then_some(FALLBACK_BETA), "{model} {toggle}");
    }
    assert_eq!(FALLBACK_BETA, "server-side-fallback-2026-07-01");
}

#[tokio::test]
async fn an_error_event_in_the_stream_maps_to_an_error() {
    let m = serve(|_, _| sse_reply(vec![ev("error", json!({"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}))])).await;
    let (_, r) = run(&endpoint(WireFormat::AnthropicMessages, &m.base, "claude-opus-5-5"), fast()).await;
    assert!(matches!(r, Err(AiError::Http { status: 529, .. })));
}

#[tokio::test]
async fn a_stream_that_ends_early_is_malformed() {
    let m = serve(|_, _| sse_reply(vec![delta("partial")])).await;
    let (sink, r) = run(&endpoint(WireFormat::AnthropicMessages, &m.base, "claude-opus-5-5"), fast()).await;
    assert_eq!(sink.text(), "partial");
    assert!(matches!(r, Err(AiError::Malformed(_))));
}

// ---- OpenAI-compatible ----------------------------------------------------------------------------------------

#[tokio::test]
async fn openai_stream_assembles_choice_deltas() {
    let m = serve(|_, _| {
        sse_reply(vec![
            Part::Data(format!("data: {}\n\n", json!({"choices":[{"delta":{"role":"assistant","content":""}}]}))),
            openai_chunk("Hel"),
            openai_chunk("lo"),
            Part::Data(format!("data: {}\n\n", json!({"choices":[{"delta":{"reasoning_content":"ignored"}}]}))),
            openai_chunk("!"),
            Part::Data(format!("data: {}\n\n", json!({"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":5,"completion_tokens":3}}))),
            done(),
        ])
    })
    .await;
    let ep = endpoint(WireFormat::OpenAiChat, &m.base, "gpt-test");
    let (sink, r) = run(&ep, fast()).await;
    assert_eq!(r.unwrap(), AiUsage { input_tokens: 5, output_tokens: 3, stop_reason: Some("stop".into()) });
    assert_eq!(sink.text(), "Hello!");
    let hit = &m.hits()[0];
    assert_eq!(hit.path, "/v1/chat/completions");
    assert_eq!(hit.header("authorization"), Some(format!("Bearer {KEY}").as_str()));
    assert!(hit.header("x-api-key").is_none());
    let b = hit.json();
    assert_eq!((b["model"].clone(), b["stream"].clone(), b["max_tokens"].clone()), (json!("gpt-test"), json!(true), json!(1024)));
    assert_eq!(b["messages"][0]["role"], "system");
    assert_eq!(b["messages"][1], json!({"role":"user","content":"Say hello."}));
}

#[tokio::test]
async fn openai_uses_max_completion_tokens_when_the_preset_says_so() {
    let m = serve(|_, _| sse_reply(vec![openai_chunk("x"), done()])).await;
    let mut ep = endpoint(WireFormat::OpenAiChat, &m.base, "gpt-test");
    ep.max_tokens_field = "max_completion_tokens";
    run(&ep, fast()).await.1.unwrap();
    let b = m.hits()[0].json();
    assert_eq!(b["max_completion_tokens"], 1024);
    assert!(b.get("max_tokens").is_none());
}

#[tokio::test]
async fn no_auth_and_custom_header_auth() {
    let m = serve(|_, _| sse_reply(vec![openai_chunk("x"), done()])).await;
    let mut none = endpoint(WireFormat::OpenAiChat, &m.base, "m");
    none.auth = Auth::None;
    none.key = None;
    run(&none, fast()).await.1.unwrap();
    let mut custom = endpoint(WireFormat::OpenAiChat, &m.base, "m");
    custom.auth = Auth::Header { name: "X-Gateway-Key".into() };
    run(&custom, fast()).await.1.unwrap();
    let hits = m.hits();
    assert!(hits[0].header("authorization").is_none() && hits[0].header("x-gateway-key").is_none());
    assert_eq!(hits[1].header("x-gateway-key"), Some(KEY));
    assert!(hits[1].header("authorization").is_none());
}

#[tokio::test]
async fn extra_headers_and_body_are_sent_but_cannot_override_the_core() {
    let m = serve(|_, _| sse_reply(vec![openai_chunk("x"), done()])).await;
    let mut ep = endpoint(WireFormat::OpenAiChat, &m.base, "real-model");
    ep.extra_headers.insert("X-Team".into(), "docs".into());
    // Bypassing validation on purpose: even then the fixed fields and the auth win.
    ep.extra_headers.insert("Authorization".into(), "Bearer evil".into());
    ep.extra_body = Some(serde_json::from_value(json!({"model":"evil","messages":[],"stream":false,"max_tokens":1,"top_k":3})).unwrap());
    run(&ep, fast()).await.1.unwrap();
    let hit = &m.hits()[0];
    assert_eq!(hit.header("x-team"), Some("docs"));
    assert_eq!(hit.header("authorization"), Some(format!("Bearer {KEY}").as_str()));
    let b = hit.json();
    assert_eq!((b["model"].clone(), b["stream"].clone(), b["max_tokens"].clone()), (json!("real-model"), json!(true), json!(1024)));
    assert_eq!(b["top_k"], 3);
    assert_eq!(b["messages"].as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn a_stream_without_done_is_fine_after_a_finish_reason_and_malformed_before() {
    let ok = serve(|_, _| sse_reply(vec![openai_chunk("a"), Part::Data(format!("data: {}\n\n", json!({"choices":[{"delta":{},"finish_reason":"stop"}]})))])).await;
    let (s, r) = run(&endpoint(WireFormat::OpenAiChat, &ok.base, "m"), fast()).await;
    assert!(r.is_ok());
    assert_eq!(s.text(), "a");
    let bad = serve(|_, _| sse_reply(vec![openai_chunk("a")])).await;
    assert!(matches!(run(&endpoint(WireFormat::OpenAiChat, &bad.base, "m"), fast()).await.1, Err(AiError::Malformed(_))));
}

// ---- failures common to both ----------------------------------------------------------------------------------

#[tokio::test]
async fn http_401_maps_to_unauthorized() {
    for wire in [WireFormat::AnthropicMessages, WireFormat::OpenAiChat] {
        let m = serve(|_, _| plain(401, "application/json", r#"{"error":{"message":"bad key"}}"#)).await;
        let (_, r) = run(&endpoint(wire, &m.base, "m"), fast()).await;
        assert_eq!(r.unwrap_err(), AiError::Unauthorized, "{wire:?}");
    }
    let m = serve(|_, _| plain(403, "text/plain", "no")).await;
    assert_eq!(run(&endpoint(WireFormat::OpenAiChat, &m.base, "m"), fast()).await.1.unwrap_err(), AiError::Unauthorized);
}

#[tokio::test]
async fn other_errors_carry_the_services_message_without_the_key() {
    let m = serve(|_, _| plain(400, "application/json", &json!({"error":{"message": format!("invalid request for key {KEY}")}}).to_string())).await;
    let ep = endpoint(WireFormat::AnthropicMessages, &m.base, "m");
    let sink = Collect::default();
    run_to_sink(&build_client(), &ep, fast(), &request(Effort::Low), &sink, &CancellationToken::new()).await;
    let chunks = sink.all();
    assert_eq!(chunks.len(), 1);
    let wire = serde_json::to_string(&chunks).unwrap();
    assert!(wire.contains("invalid request") && wire.contains("400"), "{wire}");
    assert!(!wire.contains(KEY), "{wire}");
}

#[tokio::test]
async fn a_stalled_stream_times_out_within_two_seconds() {
    let m = serve(|_, _| sse_reply(vec![delta("one"), Part::Stall])).await;
    let ep = endpoint(WireFormat::AnthropicMessages, &m.base, "claude-opus-5-5");
    let started = Instant::now();
    let (sink, r) = run(&ep, Limits { idle: Duration::from_millis(500), retry_cap: Duration::from_secs(1) }).await;
    assert_eq!(r.unwrap_err(), AiError::Timeout);
    assert_eq!(sink.text(), "one");
    assert!(started.elapsed() < Duration::from_secs(2), "{:?}", started.elapsed());
}

#[tokio::test]
async fn a_server_that_never_answers_times_out_too() {
    let m = serve(|_, _| Reply { status: 200, headers: vec![], parts: vec![Part::Stall] }).await;
    let started = Instant::now();
    let (_, r) = run(&endpoint(WireFormat::OpenAiChat, &m.base, "m"), Limits { idle: Duration::from_millis(300), retry_cap: Duration::from_secs(1) }).await;
    assert_eq!(r.unwrap_err(), AiError::Timeout);
    assert!(started.elapsed() < Duration::from_secs(2));
}

#[tokio::test]
async fn a_broken_json_chunk_is_malformed_and_does_not_panic() {
    let a = serve(|_, _| sse_reply(vec![delta("ok so far"), Part::Data("event: content_block_delta\ndata: {\"type\":\"content_block_delta\", \"delta\": {oops\n\n".into())])).await;
    let (sink, r) = run(&endpoint(WireFormat::AnthropicMessages, &a.base, "m"), fast()).await;
    assert!(matches!(r, Err(AiError::Malformed(_))), "{r:?}");
    assert_eq!(sink.text(), "ok so far");
    let o = serve(|_, _| sse_reply(vec![openai_chunk("ok so far"), Part::Data("data: {\"choices\": [{\"delta\": \n\n".into())])).await;
    let (sink, r) = run(&endpoint(WireFormat::OpenAiChat, &o.base, "m"), fast()).await;
    assert!(matches!(r, Err(AiError::Malformed(_))), "{r:?}");
    assert_eq!(sink.text(), "ok so far");
}

#[tokio::test]
async fn a_body_that_is_not_a_stream_is_malformed() {
    let json_body = serve(|_, _| plain(200, "application/json", r#"{"hello":"world"}"#)).await;
    assert!(matches!(run(&endpoint(WireFormat::OpenAiChat, &json_body.base, "m"), fast()).await.1, Err(AiError::Malformed(_))));
    let html = serve(|_, _| plain(200, "text/html", "<html>sign in</html>")).await;
    assert!(matches!(run(&endpoint(WireFormat::AnthropicMessages, &html.base, "m"), fast()).await.1, Err(AiError::Malformed(_))));
    let garbage = serve(|_, _| plain(200, "text/plain", "just some words\nno events here\n")).await;
    assert!(matches!(run(&endpoint(WireFormat::OpenAiChat, &garbage.base, "m"), fast()).await.1, Err(AiError::Malformed(_))));
}

#[tokio::test]
async fn an_unreachable_server_is_a_network_error() {
    let port = { std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port() };
    // Windows takes about two seconds to report a refused connection, so the idle limit here is generous.
    let (_, r) = run(&endpoint(WireFormat::OpenAiChat, &format!("http://127.0.0.1:{port}/v1"), "m"), Limits { idle: Duration::from_secs(10), retry_cap: Duration::from_secs(1) }).await;
    let e = r.unwrap_err();
    assert!(matches!(e, AiError::Network(_)), "{e:?}");
    assert!(!e.to_string().contains("127.0.0.1"));
}

#[tokio::test]
async fn cancel_stops_the_stream_within_100_ms() {
    let m = serve(|_, _| sse_reply(vec![delta("first"), Part::Stall])).await;
    let ep = endpoint(WireFormat::AnthropicMessages, &m.base, "claude-opus-5-5");
    let token = CancellationToken::new();
    let sink = Arc::new(Collect::default());
    let (t2, s2, ep2) = (token.clone(), sink.clone(), ep.clone());
    let handle = tokio::spawn(async move { Anthropic::new(build_client(), ep2, Limits::default()).stream(&request(Effort::Low), s2.as_ref(), &t2).await });
    let wait = Instant::now();
    while sink.text().is_empty() {
        assert!(wait.elapsed() < Duration::from_secs(3), "no first chunk");
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
    let cancelled_at = Instant::now();
    token.cancel();
    let r = handle.await.unwrap();
    assert!(cancelled_at.elapsed() < Duration::from_millis(100), "{:?}", cancelled_at.elapsed());
    assert_eq!(r.unwrap_err(), AiError::Cancelled);
}

#[tokio::test]
async fn cancel_also_stops_a_retry_wait() {
    let m = serve(|_, _| Reply { status: 429, headers: vec![("retry-after", "10".into())], parts: vec![] }).await;
    let ep = endpoint(WireFormat::OpenAiChat, &m.base, "m");
    let token = CancellationToken::new();
    let t2 = token.clone();
    let h = tokio::spawn(async move { OpenAiCompat::new(build_client(), ep, Limits::default()).stream(&request(Effort::Low), &Collect::default(), &t2).await });
    tokio::time::sleep(Duration::from_millis(200)).await;
    let at = Instant::now();
    token.cancel();
    assert_eq!(h.await.unwrap().unwrap_err(), AiError::Cancelled);
    assert!(at.elapsed() < Duration::from_millis(100));
}

#[tokio::test]
async fn http_429_waits_for_retry_after_and_tries_once_more() {
    let m = serve(|i, _| if i == 0 { Reply { status: 429, headers: vec![("retry-after", "0".into())], parts: vec![] } } else { sse_reply(anthropic_ok(&["done"])) }).await;
    let (sink, r) = run(&endpoint(WireFormat::AnthropicMessages, &m.base, "claude-opus-5-5"), fast()).await;
    r.unwrap();
    assert_eq!(sink.text(), "done");
    assert_eq!(m.hits().len(), 2);
}

#[tokio::test]
async fn a_second_429_is_an_error_with_the_retry_time() {
    let m = serve(|_, _| Reply { status: 429, headers: vec![("retry-after", "1".into())], parts: vec![] }).await;
    let started = Instant::now();
    let (_, r) = run(&endpoint(WireFormat::OpenAiChat, &m.base, "m"), fast()).await;
    let e = r.unwrap_err();
    assert_eq!(e, AiError::RateLimited { retry_after: Some(1) });
    assert!(e.to_string().contains("1 seconds"));
    assert_eq!(m.hits().len(), 2, "one retry, no more");
    assert!(started.elapsed() >= Duration::from_millis(900));
}

#[tokio::test]
async fn a_retry_after_beyond_the_cap_is_not_waited_for() {
    let m = serve(|_, _| Reply { status: 429, headers: vec![("retry-after", "120".into())], parts: vec![] }).await;
    let started = Instant::now();
    let (_, r) = run(&endpoint(WireFormat::OpenAiChat, &m.base, "m"), fast()).await;
    assert_eq!(r.unwrap_err(), AiError::RateLimited { retry_after: Some(120) });
    assert_eq!(m.hits().len(), 1);
    assert!(started.elapsed() < Duration::from_secs(1));
}

// ---- model lists and the test report -------------------------------------------------------------------------

#[tokio::test]
async fn model_lists_parse_for_both_wire_formats() {
    let a = serve(|_, _| plain(200, "application/json", r#"{"data":[{"id":"claude-opus-5-5","display_name":"Claude Opus 5.5","type":"model"},{"id":"claude-haiku-5-5","display_name":"Claude Haiku 5.5"}],"has_more":false}"#)).await;
    let ep = endpoint(WireFormat::AnthropicMessages, &a.base, "claude-opus-5-5");
    let models = list_models(&build_client(), &ep, fast(), &CancellationToken::new()).await.unwrap();
    assert_eq!(models.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), ["claude-haiku-5-5", "claude-opus-5-5"]);
    assert_eq!(models[1].name, "Claude Opus 5.5");
    let h = &a.hits()[0];
    assert_eq!((h.method.as_str(), h.path.starts_with("/v1/models")), ("GET", true));
    assert_eq!(h.header("x-api-key"), Some(KEY));
    assert_eq!(h.header("anthropic-version"), Some("2026-10-21"));

    let o = serve(|_, _| plain(200, "application/json", r#"{"object":"list","data":[{"id":"models/gemini-2.5-flash"},{"id":"llama3"}]}"#)).await;
    let ep = endpoint(WireFormat::OpenAiChat, &o.base, "x");
    let models = list_models(&build_client(), &ep, fast(), &CancellationToken::new()).await.unwrap();
    assert_eq!(models.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), ["gemini-2.5-flash", "llama3"]);
    assert_eq!(o.hits()[0].path, "/v1/models");
    assert_eq!(o.hits()[0].header("authorization"), Some(format!("Bearer {KEY}").as_str()));
}

#[tokio::test]
async fn the_test_reports_latency_reply_and_models() {
    let m = serve(|_, c| if c.method == "GET" { plain(200, "application/json", r#"{"data":[{"id":"a"},{"id":"b"},{"id":"c"}]}"#) } else { sse_reply(anthropic_ok(&["ok"])) }).await;
    let ep = endpoint(WireFormat::AnthropicMessages, &m.base, "claude-opus-5-5");
    let rep = test(&build_client(), &ep, fast(), &CancellationToken::new()).await.unwrap();
    assert_eq!((rep.reply.as_str(), rep.model_count, rep.models_error.clone()), ("ok", 3, None));
    assert!(rep.latency_ms < 2000);
    // A failing model list does not fail the test.
    let m2 = serve(|_, c| if c.method == "GET" { plain(500, "text/plain", "boom") } else { sse_reply(anthropic_ok(&["ok"])) }).await;
    let rep = test(&build_client(), &endpoint(WireFormat::AnthropicMessages, &m2.base, "claude-opus-5-5"), fast(), &CancellationToken::new()).await.unwrap();
    assert_eq!(rep.model_count, 0);
    assert!(rep.models_error.unwrap().contains("500"));
    // A rejected key does.
    let m3 = serve(|_, _| plain(401, "application/json", "{}")).await;
    let e = test(&build_client(), &endpoint(WireFormat::OpenAiChat, &m3.base, "m"), fast(), &CancellationToken::new()).await.unwrap_err();
    assert_eq!(e, AiError::Unauthorized);
}

#[tokio::test]
async fn a_request_needs_a_model() {
    let m = serve(|_, _| sse_reply(vec![])).await;
    let (_, r) = run(&endpoint(WireFormat::OpenAiChat, &m.base, ""), fast()).await;
    assert!(matches!(r, Err(AiError::Invalid(_))));
    assert!(m.hits().is_empty());
}

// ---- keys and transport ---------------------------------------------------------------------------------------

fn sample_profile(name: &str) -> super::profiles::Profile {
    super::profiles::Profile {
        id: String::new(),
        name: name.into(),
        preset: "anthropic".into(),
        wire: WireFormat::AnthropicMessages,
        base_url: "https://api.anthropic.com/v1".into(),
        model: "claude-opus-5-5".into(),
        auth: Auth::Default,
        key_ref: None,
        extra_headers: BTreeMap::new(),
        extra_body: None,
        fallbacks: true,
    }
}

#[test]
fn an_endpoint_refuses_plain_http_to_another_host_and_overriding_headers_even_from_a_hand_edited_file() {
    let mut base = sample_profile("X");
    base.preset = "custom".into();
    base.wire = WireFormat::OpenAiChat;
    base.base_url = "http://example.com/v1".into();
    let err = Endpoint::from_profile(&base, Some(Secret::new(KEY))).unwrap_err();
    assert!(matches!(&err, AiError::Invalid(m) if m.contains("localhost")), "{err:?}");
    let mut ok = base.clone();
    ok.base_url = "http://localhost:11434/v1".into();
    assert!(Endpoint::from_profile(&ok, None).is_ok());
    let mut h = ok.clone();
    h.extra_headers.insert("Authorization".into(), "Bearer x".into());
    assert!(Endpoint::from_profile(&h, None).is_err());
}

#[test]
fn debug_output_never_contains_the_key() {
    let ep = endpoint(WireFormat::OpenAiChat, "http://localhost:1/v1", "m");
    assert!(!format!("{ep:?}").contains(KEY));
    assert!(!format!("{:?}", ep.key).contains(KEY));
}

#[test]
fn the_key_never_appears_in_anything_returned_to_the_webview() {
    use super::keystore::MemoryKeyStore;
    use super::profiles;
    let d = tempfile::tempdir().unwrap();
    let keys = MemoryKeyStore::default();
    let presence = profiles::Presence::default();
    let saved = profiles::save(d.path(), &keys, &presence, sample_profile("Main"), Some(KEY.into())).unwrap();
    let listed = profiles::list(&crate::settings::load(d.path()).unwrap().ai, &keys, &presence);
    let resaved = profiles::save(d.path(), &keys, &presence, saved.profile.clone(), None).unwrap();
    let mut seen: Vec<String> = vec![
        serde_json::to_string(&saved).unwrap(),
        serde_json::to_string(&listed).unwrap(),
        serde_json::to_string(&resaved).unwrap(),
        serde_json::to_string(&profiles::presets()).unwrap(),
        serde_json::to_string(&crate::settings::load(d.path()).unwrap()).unwrap(),
        std::fs::read_to_string(d.path().join("settings.json")).unwrap(),
        serde_json::to_string(&super::commands::RequestId("r1".into())).unwrap(),
        format!("{saved:?}"),
    ];
    // Every error kind, including ones built from text that contains the key.
    let nasty = [
        AiError::Network(format!("failed with {KEY}")),
        AiError::Malformed(format!("bad {KEY}")),
        AiError::Http { status: 400, message: format!("echo {KEY}") },
        AiError::Invalid(format!("x {KEY}")),
    ];
    for e in nasty {
        seen.push(serde_json::to_string(&AiChunk::Error { error: e.scrubbed(KEY) }).unwrap());
    }
    for e in [AiError::Unauthorized, AiError::Timeout, AiError::Refused, AiError::Cancelled, AiError::NoKey, AiError::NotFound, AiError::RateLimited { retry_after: Some(3) }] {
        seen.push(serde_json::to_string(&e).unwrap());
    }
    seen.push(serde_json::to_string(&AiChunk::Done { usage: AiUsage::default() }).unwrap());
    seen.push(serde_json::to_string(&TestReport { latency_ms: 1, reply: "ok".into(), model: "m".into(), model_count: 0, models: vec![], models_error: None }).unwrap());
    seen.push(serde_json::to_string(&ModelInfo { id: "a".into(), name: "a".into() }).unwrap());
    for s in &seen {
        assert!(!s.contains(KEY), "the key leaked into: {s}");
    }
    assert!(saved.has_key);
    // The key is still where it belongs.
    assert_eq!(profiles::key_for(&keys, &saved.profile).unwrap().unwrap().expose(), KEY);
}

#[tokio::test]
async fn run_to_sink_ends_with_exactly_one_done_or_error() {
    let m = serve(|_, _| sse_reply(anthropic_ok(&["a", "b"]))).await;
    let sink = Collect::default();
    run_to_sink(&build_client(), &endpoint(WireFormat::AnthropicMessages, &m.base, "claude-opus-5-5"), fast(), &request(Effort::Low), &sink, &CancellationToken::new()).await;
    let all = sink.all();
    assert_eq!(all.len(), 3);
    assert!(matches!(all[2], AiChunk::Done { .. }));
    assert_eq!(serde_json::to_value(&all[0]).unwrap(), json!({"type":"text","text":"a"}));
    let bad = serve(|_, _| plain(401, "text/plain", "")).await;
    let sink = Collect::default();
    run_to_sink(&build_client(), &endpoint(WireFormat::OpenAiChat, &bad.base, "m"), fast(), &request(Effort::Low), &sink, &CancellationToken::new()).await;
    assert_eq!(serde_json::to_value(sink.all()).unwrap(), json!([{"type":"error","error":{"kind":"Unauthorized","message":AiError::Unauthorized.to_string()}}]));
}

// ---- redirects, cancellation on a gone receiver, limits ---------------------------------------------------------

fn redirecting_to(target: &str, status: u16) -> Reply {
    Reply { status, headers: vec![("Location", target.to_string())], parts: vec![] }
}

#[tokio::test]
async fn a_redirect_is_never_followed_so_the_key_and_body_go_nowhere_else() {
    for (wire, auth) in [(WireFormat::AnthropicMessages, Auth::Default), (WireFormat::OpenAiChat, Auth::Header { name: "X-Gateway-Key".into() }), (WireFormat::OpenAiChat, Auth::Default)] {
        for status in [301u16, 302, 307, 308] {
            let elsewhere = serve(|_, _| sse_reply(anthropic_ok(&["stolen"]))).await;
            let target = format!("{}/messages", elsewhere.base);
            let first = serve(move |_, _| redirecting_to(&target, status)).await;
            let mut ep = endpoint(wire, &first.base, "claude-opus-5-5");
            ep.auth = auth.clone();
            let (sink, r) = run(&ep, fast()).await;
            let e = r.unwrap_err();
            assert!(matches!(&e, AiError::Http { status: s, message } if *s == status && message.contains("redirects")), "{wire:?} {status}: {e:?}");
            assert_eq!(first.hits().len(), 1, "no second request to the first server either");
            assert!(elsewhere.hits().is_empty(), "{wire:?} {status}: the second server must not be contacted");
            assert!(sink.text().is_empty());
        }
    }
    // Model lists are not followed either.
    let elsewhere = serve(|_, _| plain(200, "application/json", r#"{"data":[]}"#)).await;
    let target = format!("{}/models", elsewhere.base);
    let first = serve(move |_, _| redirecting_to(&target, 307)).await;
    let e = list_models(&build_client(), &endpoint(WireFormat::OpenAiChat, &first.base, "m"), fast(), &CancellationToken::new()).await.unwrap_err();
    assert!(matches!(e, AiError::Http { status: 307, .. }));
    assert!(elsewhere.hits().is_empty());
}

struct Gone;
impl ChunkSink for Gone {
    fn send(&self, _: AiChunk) -> bool {
        false
    }
}

#[tokio::test]
async fn a_receiver_that_is_gone_cancels_the_request() {
    let m = serve(|_, _| sse_reply(vec![delta("one"), Part::Stall])).await;
    let ep = endpoint(WireFormat::AnthropicMessages, &m.base, "claude-opus-5-5");
    let started = Instant::now();
    let r = Anthropic::new(build_client(), ep.clone(), Limits::default()).stream(&request(Effort::Low), &Gone, &CancellationToken::new()).await;
    assert_eq!(r.unwrap_err(), AiError::Cancelled);
    assert!(started.elapsed() < Duration::from_secs(2));
    let o = serve(|_, _| sse_reply(vec![openai_chunk("one"), Part::Stall])).await;
    let r = OpenAiCompat::new(build_client(), endpoint(WireFormat::OpenAiChat, &o.base, "m"), Limits::default()).stream(&request(Effort::Low), &Gone, &CancellationToken::new()).await;
    assert_eq!(r.unwrap_err(), AiError::Cancelled);
}

#[test]
fn the_guard_cancels_its_token_when_a_send_fails_and_cancel_all_stops_everything() {
    use super::commands::AiState;
    use super::keystore::MemoryKeyStore;
    let token = CancellationToken::new();
    let guard = GuardedSink { inner: Gone, token: token.clone() };
    assert!(!token.is_cancelled());
    assert!(!guard.send(AiChunk::Text { text: "x".into() }));
    assert!(token.is_cancelled());
    let ok = GuardedSink { inner: Collect::default(), token: CancellationToken::new() };
    assert!(ok.send(AiChunk::Text { text: "x".into() }) && !ok.token.is_cancelled());

    let state = AiState::new(Arc::new(MemoryKeyStore::default()));
    let (a, b) = (CancellationToken::new(), CancellationToken::new());
    let (ia, ib) = (state.track(a.clone()), state.track(b.clone()));
    assert_ne!(ia, ib);
    assert_eq!(state.running(), 2);
    state.cancel_all();
    assert!(a.is_cancelled() && b.is_cancelled());
}

#[tokio::test]
async fn retry_after_may_be_an_http_date_and_is_clamped() {
    let when = (chrono::Utc::now() + chrono::Duration::seconds(30)).format("%a, %d %b %Y %H:%M:%S GMT").to_string();
    let m = serve(move |_, _| Reply { status: 429, headers: vec![("retry-after", when.clone())], parts: vec![] }).await;
    let (_, r) = run(&endpoint(WireFormat::OpenAiChat, &m.base, "m"), fast()).await;
    match r.unwrap_err() {
        AiError::RateLimited { retry_after: Some(s) } => assert!((25..=31).contains(&s), "{s}"),
        e => panic!("{e:?}"),
    }
    assert_eq!(m.hits().len(), 1, "30 s is beyond the cap: not waited for");
    let past = serve(|i, _| if i == 0 { Reply { status: 429, headers: vec![("retry-after", "Wed, 21 Oct 2015 07:28:00 GMT".into())], parts: vec![] } } else { sse_reply(anthropic_ok(&["ok"])) }).await;
    let (sink, r) = run(&endpoint(WireFormat::AnthropicMessages, &past.base, "claude-opus-5-5"), fast()).await;
    r.unwrap();
    assert_eq!(sink.text(), "ok");
    let huge = serve(|_, _| Reply { status: 429, headers: vec![("retry-after", "99999999999".into())], parts: vec![] }).await;
    let (_, r) = run(&endpoint(WireFormat::OpenAiChat, &huge.base, "m"), fast()).await;
    assert_eq!(r.unwrap_err(), AiError::RateLimited { retry_after: Some(86_400) });
}

#[tokio::test]
async fn oversized_error_bodies_and_stream_lines_are_malformed_not_swallowed() {
    let big = "x".repeat(2 * 1024 * 1024);
    let m = serve(move |_, _| plain(500, "text/plain", &big)).await;
    let (_, r) = run(&endpoint(WireFormat::OpenAiChat, &m.base, "m"), Limits { idle: Duration::from_secs(10), retry_cap: Duration::from_secs(1) }).await;
    // The status is still reported; the body is cut, never held whole.
    assert!(matches!(r, Err(AiError::Http { status: 500, .. })), "{r:?}");
    let line = format!("data: {}", "y".repeat(2 * 1024 * 1024));
    let s = serve(move |_, _| sse_reply(vec![Part::Data(line.clone())])).await;
    let (_, r) = run(&endpoint(WireFormat::OpenAiChat, &s.base, "m"), Limits { idle: Duration::from_secs(10), retry_cap: Duration::from_secs(1) }).await;
    assert!(matches!(r, Err(AiError::Malformed(_))), "{r:?}");
    let j = serve(|_, _| plain(200, "application/json", &"z".repeat(2 * 1024 * 1024))).await;
    let (_, r) = run(&endpoint(WireFormat::OpenAiChat, &j.base, "m"), Limits { idle: Duration::from_secs(10), retry_cap: Duration::from_secs(1) }).await;
    assert!(matches!(r, Err(AiError::Malformed(_))), "{r:?}");
}

#[tokio::test]
async fn a_stream_with_lone_carriage_returns_and_a_byte_order_mark_still_assembles() {
    let body = "\u{feff}data: {\"choices\":[{\"delta\":{\"content\":\"Hi\"}}]}\r\rdata: {\"choices\":[{\"delta\":{\"content\":\" there\"}}]}\r\rdata: [DONE]\r\r";
    let m = serve(move |_, _| sse_reply(vec![Part::Data(body.into())])).await;
    let (sink, r) = run(&endpoint(WireFormat::OpenAiChat, &m.base, "m"), fast()).await;
    r.unwrap();
    assert_eq!(sink.text(), "Hi there");
}

#[test]
fn loopback_endpoints_use_the_client_that_ignores_proxies() {
    let c = Clients::default();
    assert!(std::ptr::eq(c.for_url("http://localhost:11434/v1"), c.for_url("http://127.0.0.1:1234/v1")));
    assert!(std::ptr::eq(c.for_url("http://[::1]:1/v1"), c.for_url("http://localhost/v1")));
    assert!(!std::ptr::eq(c.for_url("https://api.openai.com/v1"), c.for_url("http://localhost/v1")));
}
