//! OpenAI-compatible chat: `POST {base}/chat/completions` with `stream: true`, `GET {base}/models`.
use crate::ai::provider::*;
use crate::ai::sse::SseEvent;
use crate::error::AiError;
use serde_json::{json, Map, Value};
use tokio_util::sync::CancellationToken;

pub struct OpenAiCompat {
    client: reqwest::Client,
    ep: Endpoint,
    limits: Limits,
}

impl OpenAiCompat {
    pub fn new(client: reqwest::Client, ep: Endpoint, limits: Limits) -> Self {
        OpenAiCompat { client, ep, limits }
    }

    /// Kept minimal: no temperature or other sampling parameters.
    pub fn body(&self, req: &AiRequest) -> Value {
        let mut b = Map::new();
        b.insert("model".into(), json!(self.ep.model));
        b.insert("stream".into(), json!(true));
        b.insert(self.ep.max_tokens_field.into(), json!(req.max_tokens));
        b.insert("messages".into(), json!([{ "role": "system", "content": req.system }, { "role": "user", "content": req.user }]));
        self.ep.merge_body(&mut b);
        Value::Object(b)
    }

    fn headers(&self) -> Result<reqwest::header::HeaderMap, AiError> {
        let mut h = self.ep.headers(&[])?;
        self.ep.bearer(&mut h)?;
        Ok(h)
    }
}

impl Provider for OpenAiCompat {
    async fn stream(&self, req: &AiRequest, sink: &dyn ChunkSink, cancel: &CancellationToken) -> Result<AiUsage, AiError> {
        self.ep.require_model()?;
        let mut headers = self.headers()?;
        json_headers(&mut headers);
        let body = serde_json::to_vec(&self.body(req)).map_err(|e| AiError::Invalid(e.to_string()))?;
        let url = self.ep.url("/chat/completions");
        let resp = send(|| self.client.post(&url).headers(headers.clone()).body(body.clone()), cancel, self.limits).await?;
        drive(resp, OpenAiDecoder::default(), sink, cancel, self.limits).await
    }

    async fn list_models(&self, cancel: &CancellationToken) -> Result<Vec<ModelInfo>, AiError> {
        let v = get_json(&self.client, self.ep.url("/models"), self.headers()?, cancel, self.limits).await?;
        Ok(parse_models(&v))
    }
}

#[derive(Default)]
pub struct OpenAiDecoder {
    input: u64,
    output: u64,
    stop: Option<String>,
    saw_chunk: bool,
}

impl Decoder for OpenAiDecoder {
    fn event(&mut self, ev: &SseEvent, sink: &dyn ChunkSink) -> Result<Flow, AiError> {
        let data = ev.data.trim();
        if data.is_empty() {
            return Ok(Flow::Continue);
        }
        if data == "[DONE]" {
            return Ok(Flow::Done);
        }
        let v: Value = serde_json::from_str(data).map_err(|_| AiError::Malformed("a piece of the stream was not valid JSON".into()))?;
        if let Some(e) = v.get("error").filter(|e| !e.is_null()) {
            let message = e.get("message").and_then(Value::as_str).or_else(|| e.as_str()).unwrap_or("no details given").chars().take(240).collect();
            return Err(AiError::Http { status: 500, message });
        }
        self.saw_chunk = true;
        if let Some(u) = v.get("usage").filter(|u| u.is_object()) {
            self.input = u.get("prompt_tokens").and_then(Value::as_u64).unwrap_or(self.input);
            self.output = u.get("completion_tokens").and_then(Value::as_u64).unwrap_or(self.output);
        }
        if let Some(choice) = v.pointer("/choices/0") {
            if let Some(t) = choice.pointer("/delta/content").and_then(Value::as_str).filter(|t| !t.is_empty()) {
                if !sink.send(AiChunk::Text { text: t.to_string() }) {
                    return Err(AiError::Cancelled);
                }
            }
            if let Some(r) = choice.get("finish_reason").and_then(Value::as_str) {
                if r == "content_filter" {
                    return Err(AiError::Refused);
                }
                self.stop = Some(r.to_string());
            }
        }
        Ok(Flow::Continue)
    }

    fn finish(self, done: bool) -> Result<AiUsage, AiError> {
        // Some local servers close the stream without `[DONE]`; that is fine once a finish reason arrived.
        if !done && !(self.saw_chunk && self.stop.is_some()) {
            return Err(AiError::Malformed("the reply ended before it was complete".into()));
        }
        Ok(AiUsage { input_tokens: self.input, output_tokens: self.output, stop_reason: self.stop })
    }
}
