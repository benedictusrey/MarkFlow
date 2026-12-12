//! The Anthropic Messages API over raw HTTPS: `POST /v1/messages` with `stream: true`, `GET /v1/models`.
use crate::ai::profiles::model_accepts_fallbacks;
use crate::ai::provider::*;
use crate::ai::sse::SseEvent;
use crate::error::AiError;
use serde_json::{json, Map, Value};
use tokio_util::sync::CancellationToken;

pub const API_VERSION: &str = "2026-10-21";
pub const FALLBACK_BETA: &str = "server-side-fallback-2026-07-01";

pub struct Anthropic {
    client: reqwest::Client,
    ep: Endpoint,
    limits: Limits,
}

impl Anthropic {
    pub fn new(client: reqwest::Client, ep: Endpoint, limits: Limits) -> Self {
        Anthropic { client, ep, limits }
    }

    /// Fallbacks are sent only when the profile asks for them and the model is one that accepts them.
    fn use_fallbacks(&self) -> bool {
        self.ep.fallbacks && model_accepts_fallbacks(&self.ep.model)
    }

    /// No `temperature`, `top_p`, `top_k` and no thinking parameter: current models reject the first and always think.
    pub fn body(&self, req: &AiRequest) -> Value {
        let mut b = Map::new();
        b.insert("model".into(), json!(self.ep.model));
        b.insert("max_tokens".into(), json!(req.max_tokens));
        b.insert("stream".into(), json!(true));
        b.insert("system".into(), json!(req.system));
        b.insert("messages".into(), json!([{ "role": "user", "content": req.user }]));
        b.insert("output_config".into(), json!({ "effort": req.effort.as_str() }));
        if self.use_fallbacks() {
            b.insert("fallbacks".into(), json!("default"));
        }
        self.ep.merge_body(&mut b);
        Value::Object(b)
    }

    pub fn request_headers(&self) -> Result<reqwest::header::HeaderMap, AiError> {
        let mut h = self.ep.headers(&[("anthropic-version", API_VERSION)])?;
        if self.use_fallbacks() {
            h.insert("anthropic-beta", reqwest::header::HeaderValue::from_static(FALLBACK_BETA));
        }
        self.add_key(&mut h)?;
        Ok(h)
    }

    fn add_key(&self, h: &mut reqwest::header::HeaderMap) -> Result<(), AiError> {
        if let (Some(key), crate::ai::profiles::Auth::Default) = (&self.ep.key, &self.ep.auth) {
            let mut v = reqwest::header::HeaderValue::from_str(key.expose()).map_err(|_| AiError::Invalid("The key contains characters a header cannot hold. Paste it again without line breaks.".into()))?;
            v.set_sensitive(true);
            h.insert("x-api-key", v);
        }
        Ok(())
    }
}

impl Provider for Anthropic {
    async fn stream(&self, req: &AiRequest, sink: &dyn ChunkSink, cancel: &CancellationToken) -> Result<AiUsage, AiError> {
        self.ep.require_model()?;
        let mut headers = self.request_headers()?;
        json_headers(&mut headers);
        let body = serde_json::to_vec(&self.body(req)).map_err(|e| AiError::Invalid(e.to_string()))?;
        let url = self.ep.url("/messages");
        let resp = send(|| self.client.post(&url).headers(headers.clone()).body(body.clone()), cancel, self.limits).await?;
        drive(resp, AnthropicDecoder::default(), sink, cancel, self.limits).await
    }

    async fn list_models(&self, cancel: &CancellationToken) -> Result<Vec<ModelInfo>, AiError> {
        let headers = self.request_headers()?;
        let v = get_json(&self.client, self.ep.url("/models?limit=1000"), headers, cancel, self.limits).await?;
        Ok(parse_models(&v))
    }
}

#[derive(Default)]
pub struct AnthropicDecoder {
    input: u64,
    output: u64,
    stop: Option<String>,
}

fn api_error(v: &Value) -> AiError {
    let kind = v.pointer("/error/type").and_then(Value::as_str).unwrap_or("");
    let message = v.pointer("/error/message").and_then(Value::as_str).unwrap_or("no details given").chars().take(240).collect::<String>();
    match kind {
        "authentication_error" | "permission_error" => AiError::Unauthorized,
        "rate_limit_error" => AiError::RateLimited { retry_after: None },
        "overloaded_error" => AiError::Http { status: 529, message: "The service is overloaded. Try again in a moment.".into() },
        _ => AiError::Http { status: 500, message },
    }
}

impl Decoder for AnthropicDecoder {
    fn event(&mut self, ev: &SseEvent, sink: &dyn ChunkSink) -> Result<Flow, AiError> {
        if ev.event.as_deref() == Some("ping") || ev.data.trim().is_empty() {
            return Ok(Flow::Continue);
        }
        let v: Value = serde_json::from_str(&ev.data).map_err(|_| AiError::Malformed("a piece of the stream was not valid JSON".into()))?;
        match v.get("type").and_then(Value::as_str) {
            Some("message_start") => {
                self.input = v.pointer("/message/usage/input_tokens").and_then(Value::as_u64).unwrap_or(0);
            }
            Some("content_block_delta") => {
                // Thinking, signature and any future delta kinds are not text: skipped.
                if v.pointer("/delta/type").and_then(Value::as_str) == Some("text_delta") {
                    if let Some(t) = v.pointer("/delta/text").and_then(Value::as_str).filter(|t| !t.is_empty()) {
                        if !sink.send(AiChunk::Text { text: t.to_string() }) {
                            return Err(AiError::Cancelled);
                        }
                    }
                }
            }
            Some("message_delta") => {
                if let Some(r) = v.pointer("/delta/stop_reason").and_then(Value::as_str) {
                    if r == "refusal" {
                        return Err(AiError::Refused);
                    }
                    self.stop = Some(r.to_string());
                }
                if let Some(o) = v.pointer("/usage/output_tokens").and_then(Value::as_u64) {
                    self.output = o;
                }
            }
            Some("message_stop") => return Ok(Flow::Done),
            Some("error") => return Err(api_error(&v)),
            _ => {}
        }
        Ok(Flow::Continue)
    }

    fn finish(self, done: bool) -> Result<AiUsage, AiError> {
        if !done {
            return Err(AiError::Malformed("the reply ended before it was complete".into()));
        }
        Ok(AiUsage { input_tokens: self.input, output_tokens: self.output, stop_reason: self.stop })
    }
}
