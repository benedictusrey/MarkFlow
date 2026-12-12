//! Provider profiles: what the user configured (name, address, model, how to authenticate). They live in
//! `settings.json` under `ai.profiles`; the key itself lives in the keychain, named by `keyRef`.
use crate::ai::keystore::{KeyStore, Secret};
use crate::error::AiError;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WireFormat {
    AnthropicMessages,
    OpenAiChat,
}

/// How a request proves who it is. `Default` is what the wire format normally uses (`x-api-key` for Anthropic,
/// a Bearer token for OpenAI-style services).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Auth {
    Default,
    Header { name: String },
    None,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub name: String,
    /// The preset it was made from (`custom` when none).
    #[serde(default)]
    pub preset: String,
    pub wire: WireFormat,
    pub base_url: String,
    #[serde(default)]
    pub model: String,
    pub auth: Auth,
    /// Names this profile's key in the keychain. Set by the backend; the key is never here.
    #[serde(default)]
    pub key_ref: Option<String>,
    /// Custom only.
    #[serde(default)]
    pub extra_headers: BTreeMap<String, String>,
    /// Custom only: a JSON object merged into the request body.
    #[serde(default)]
    pub extra_body: Option<Map<String, Value>>,
    /// Anthropic only: let the service re-run a declined request on a fallback model.
    #[serde(default)]
    pub fallbacks: bool,
}

/// Extra header values and the extra body can carry credentials by accident: Debug shows names only.
impl std::fmt::Debug for Profile {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let headers: Vec<&String> = self.extra_headers.keys().collect();
        f.debug_struct("Profile")
            .field("id", &self.id)
            .field("name", &self.name)
            .field("preset", &self.preset)
            .field("wire", &self.wire)
            .field("base_url", &self.base_url)
            .field("model", &self.model)
            .field("auth", &self.auth)
            .field("extra_header_names", &headers)
            .field("extra_body", &self.extra_body.as_ref().map(|_| "<redacted>"))
            .finish()
    }
}

/// A profile as the webview sees it: never the key, only whether one is saved.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileView {
    #[serde(flatten)]
    pub profile: Profile,
    pub has_key: bool,
}

/// An id that is safe to store and compare: letters, digits, `-` and `_`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct ProfileId(String);

impl ProfileId {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}
impl TryFrom<String> for ProfileId {
    type Error = String;
    fn try_from(s: String) -> Result<Self, String> {
        if valid_id(&s) {
            Ok(ProfileId(s))
        } else {
            Err("a profile id is 1 to 64 letters, digits, - or _".into())
        }
    }
}
impl From<ProfileId> for String {
    fn from(p: ProfileId) -> String {
        p.0
    }
}

pub fn valid_id(s: &str) -> bool {
    (1..=64).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// A built-in starting point: data only.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Preset {
    pub id: String,
    pub name: String,
    pub wire: WireFormat,
    pub base_url: String,
    pub auth: String,
    pub default_model: String,
    pub local: bool,
    pub custom: bool,
    pub max_tokens_field: String,
}

pub fn presets() -> Vec<Preset> {
    serde_json::from_str(include_str!("presets.json")).expect("presets.json is valid")
}

pub fn preset(id: &str) -> Option<Preset> {
    presets().into_iter().find(|p| p.id == id)
}

/// The parameter that bounds the reply length, by preset (OpenAI's current models refuse `max_tokens`).
pub fn max_tokens_field(profile: &Profile) -> &'static str {
    match preset(&profile.preset) {
        Some(p) if p.max_tokens_field == "max_completion_tokens" => "max_completion_tokens",
        _ => "max_tokens",
    }
}

/// Models that accept `fallbacks: "default"` with the `server-side-fallback-2026-07-01` beta.
pub fn model_accepts_fallbacks(model: &str) -> bool {
    model.starts_with("claude-fable-5") || model.starts_with("claude-mythos-5") || matches!(model, "claude-opus-5-5" | "claude-opus-5" | "claude-sonnet-5-5")
}

/// Request body keys the user's extra JSON may not set.
pub const PROTECTED_BODY_KEYS: &[&str] = &["model", "messages", "system", "stream", "max_tokens", "max_completion_tokens"];

pub fn is_loopback_host(host: &str) -> bool {
    let h = host.trim_start_matches('[').trim_end_matches(']');
    if h.eq_ignore_ascii_case("localhost") {
        return true;
    }
    match h.parse::<std::net::IpAddr>() {
        Ok(ip) => ip.is_loopback(),
        Err(_) => false,
    }
}

/// Refuses an address a key could leak through: anything but https, except plain http to this computer.
pub fn check_base_url(base: &str) -> Result<(), AiError> {
    let url = url::Url::parse(base.trim()).map_err(|_| AiError::Invalid("That base URL is not a web address. Use something like https://api.example.com/v1.".into()))?;
    match url.scheme() {
        "https" => Ok(()),
        "http" => match url.host_str() {
            Some(h) if is_loopback_host(h) => Ok(()),
            _ => Err(AiError::Invalid("A plain http address is allowed only for this computer (localhost). Use an https address, so the key does not travel in the clear.".into())),
        },
        _ => Err(AiError::Invalid("The base URL must start with https:// (or http://localhost for a local server).".into())),
    }?;
    if url.host_str().is_none() || !url.username().is_empty() || url.password().is_some() {
        return Err(AiError::Invalid("The base URL must not contain a user name or password. Put the key in the key field.".into()));
    }
    Ok(())
}

fn valid_header_name(n: &str) -> bool {
    !n.is_empty() && n.bytes().all(|b| b.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&b))
}

fn same_url(a: &str, b: &str) -> bool {
    a.trim().trim_end_matches('/').eq_ignore_ascii_case(b.trim().trim_end_matches('/'))
}

/// Words in a header name that mean it carries a credential; those belong in the key field.
const CREDENTIAL_WORDS: &[&str] = &["token", "key", "secret", "auth", "password", "cookie"];

pub fn validate(profile: &Profile) -> Result<(), AiError> {
    let bad = |m: &str| Err(AiError::Invalid(m.into()));
    if !profile.id.is_empty() && !valid_id(&profile.id) {
        return bad("That provider has an id MarkFlow cannot use.");
    }
    if profile.name.trim().is_empty() {
        return bad("Give the profile a name.");
    }
    if profile.name.chars().count() > 80 {
        return bad("Use a shorter name (80 characters at most).");
    }
    check_base_url(&profile.base_url)?;
    if profile.model.len() > 200 {
        return bad("That model name is too long.");
    }
    let known = preset(&profile.preset);
    let custom = known.as_ref().map(|p| p.custom).unwrap_or(true);
    if let Some(p) = &known {
        if !p.custom && !p.local {
            if !same_url(&profile.base_url, &p.base_url) {
                return bad("The address of this provider is fixed. Use the Custom provider for another address.");
            }
            if profile.wire != p.wire {
                return bad("The kind of service of this provider is fixed. Use the Custom provider instead.");
            }
        }
    }
    if !custom && (!profile.extra_headers.is_empty() || profile.extra_body.is_some()) {
        return bad("Extra headers and an extra request body are available only for the Custom provider.");
    }
    let mut protected: Vec<String> = vec!["x-api-key".into(), "authorization".into(), "proxy-authorization".into(), "host".into(), "content-length".into()];
    if let Auth::Header { name } = &profile.auth {
        if !valid_header_name(name) {
            return bad("That header name is not valid.");
        }
        protected.push(name.to_ascii_lowercase());
    }
    for (k, v) in &profile.extra_headers {
        if !valid_header_name(k) || v.contains(['\r', '\n']) {
            return Err(AiError::Invalid(format!("The extra header \"{k}\" is not valid.")));
        }
        let lower = k.to_ascii_lowercase();
        if protected.contains(&lower) {
            return Err(AiError::Invalid(format!("The extra header \"{k}\" would replace the authentication header. Use the key field instead.")));
        }
        if CREDENTIAL_WORDS.iter().any(|w| lower.contains(w)) {
            return Err(AiError::Invalid(format!("The extra header \"{k}\" looks like it carries a credential. Put the key in the key field instead, where it is kept in the system keychain.")));
        }
    }
    if let Some(body) = &profile.extra_body {
        for k in PROTECTED_BODY_KEYS {
            if body.contains_key(*k) {
                return Err(AiError::Invalid(format!("The extra body may not set \"{k}\"; MarkFlow sets it itself.")));
            }
        }
    }
    Ok(())
}

pub fn key_ref_for(id: &str) -> String {
    format!("profile-{id}")
}

/// What a saved key is tied to: where it may be sent and how. Changing any of it makes the saved key unusable.
pub fn binding(profile: &Profile) -> String {
    let origin = url::Url::parse(profile.base_url.trim()).map(|u| u.origin().ascii_serialization()).unwrap_or_default();
    let (kind, header) = match &profile.auth {
        Auth::Default => ("default", String::new()),
        Auth::None => ("none", String::new()),
        Auth::Header { name } => ("header", name.to_ascii_lowercase()),
    };
    format!("{origin}|{:?}|{kind}|{header}", profile.wire)
}

fn new_id() -> String {
    use std::sync::atomic::{AtomicU32, Ordering};
    static N: AtomicU32 = AtomicU32::new(0);
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("p{:x}{:x}", t, N.fetch_add(1, Ordering::Relaxed))
}

/// The profiles of a raw `ai.profiles` value that parse and have a usable id (first one wins on a repeated id).
pub fn parse_valid(raw: &[Value]) -> Vec<Profile> {
    let mut out: Vec<Profile> = Vec::new();
    for v in raw {
        let Ok(mut p) = serde_json::from_value::<Profile>(v.clone()) else { continue };
        if !valid_id(&p.id) || out.iter().any(|o| o.id == p.id) {
            continue;
        }
        // The stored reference is never trusted: the key of a profile is named by its own id.
        p.key_ref = Some(key_ref_for(&p.id));
        out.push(p);
    }
    out
}

pub fn lenient_profiles<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<Profile>, D::Error> {
    let raw = Vec::<Value>::deserialize(d)?;
    Ok(parse_valid(&raw))
}

/// Is any item of this raw `ai.profiles` left out by `parse_valid`?
pub fn has_invalid(raw: Option<&Value>) -> bool {
    match raw.and_then(Value::as_array) {
        Some(items) => parse_valid(items).len() != items.len(),
        None => false,
    }
}

/// An origin as the page stores it when the user agrees to send text there: `scheme://host[:port]`, written the
/// way `Url::origin` writes it (lower case, no path, no credentials).
pub fn valid_origin(s: &str) -> bool {
    if s.len() > 255 {
        return false;
    }
    let Ok(u) = url::Url::parse(s) else { return false };
    matches!(u.scheme(), "http" | "https") && u.host_str().is_some() && u.origin().ascii_serialization() == s
}

/// At most this many origins are remembered; it only bounds a damaged or hostile file.
pub const MAX_ORIGINS: usize = 100;

/// The origins of a raw `ai.acknowledged` that are valid, each once, in order.
pub fn parse_origins(raw: &[Value]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for v in raw {
        if let Some(s) = v.as_str() {
            if valid_origin(s) && !out.iter().any(|o| o == s) && out.len() < MAX_ORIGINS {
                out.push(s.to_string());
            }
        }
    }
    out
}

pub fn lenient_origins<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<String>, D::Error> {
    let raw = Vec::<Value>::deserialize(d)?;
    Ok(parse_origins(&raw))
}

/// Is any item of this raw `ai.acknowledged` left out by `parse_origins`?
pub fn has_invalid_origins(raw: Option<&Value>) -> bool {
    match raw.and_then(Value::as_array) {
        Some(items) => parse_origins(items).len() != items.len(),
        None => false,
    }
}

/// A patch that writes `ai.acknowledged`: a list of valid origins.
pub fn check_origins_patch(items: &Value) -> Result<(), String> {
    let Some(arr) = items.as_array() else { return Err("ai.acknowledged must be a list".into()) };
    if parse_origins(arr).len() != arr.len() {
        return Err("ai.acknowledged holds an address that is not valid (or is listed twice)".into());
    }
    Ok(())
}

/// A patch that writes `ai.profiles`: every item must be a valid profile.
pub fn check_patch(items: &Value) -> Result<(), String> {
    let Some(arr) = items.as_array() else { return Err("ai.profiles must be a list".into()) };
    let mut seen: Vec<&str> = Vec::new();
    for v in arr {
        let p: Profile = serde_json::from_value(v.clone()).map_err(|e| format!("a provider in ai.profiles is not valid: {e}"))?;
        if !valid_id(&p.id) || seen.contains(&p.id.as_str()) {
            return Err("a provider in ai.profiles has an id that is not valid or is used twice".into());
        }
        seen.push(v.get("id").and_then(Value::as_str).unwrap_or(""));
        validate(&p).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Whether a usable key is saved, remembered per profile so listing does not read the keychain every time.
#[derive(Default)]
pub struct Presence(std::sync::Mutex<std::collections::HashMap<String, (String, bool)>>);

impl Presence {
    fn has(&self, keys: &dyn KeyStore, p: &Profile) -> bool {
        if p.auth == Auth::None {
            return false;
        }
        let b = binding(p);
        if let Some((cb, v)) = self.0.lock().expect("presence lock").get(&p.id) {
            if *cb == b {
                return *v;
            }
        }
        let v = read_key(keys, p).ok().flatten().is_some();
        self.set(&p.id, b, v);
        v
    }
    fn set(&self, id: &str, binding: String, has: bool) {
        self.0.lock().expect("presence lock").insert(id.to_string(), (binding, has));
    }
    fn forget(&self, id: &str) {
        self.0.lock().expect("presence lock").remove(id);
    }
}

/// The key, if one is saved for exactly this address and sign-in method. Keys are stored as `binding\nkey`.
fn read_key(keys: &dyn KeyStore, p: &Profile) -> Result<Option<Secret>, AiError> {
    let Some(stored) = keys.get(&key_ref_for(&p.id))? else { return Ok(None) };
    Ok(stored.expose().split_once('\n').filter(|(b, _)| *b == binding(p)).map(|(_, k)| Secret::new(k)))
}

fn view(profile: Profile, keys: &dyn KeyStore, presence: &Presence) -> ProfileView {
    let has_key = presence.has(keys, &profile);
    ProfileView { profile, has_key }
}

pub fn list(ai: &crate::settings::AiSettings, keys: &dyn KeyStore, presence: &Presence) -> Vec<ProfileView> {
    ai.profiles.iter().cloned().map(|p| view(p, keys, presence)).collect()
}

pub fn get(ai: &crate::settings::AiSettings, id: &str) -> Result<Profile, AiError> {
    ai.profiles.iter().find(|p| p.id == id).cloned().ok_or(AiError::NotFound)
}

fn raw_profiles(dir: &Path) -> Result<Vec<Value>, AiError> {
    Ok(crate::settings::raw(dir)?.pointer("/ai/profiles").and_then(Value::as_array).cloned().unwrap_or_default())
}

fn write_raw(dir: &Path, items: Vec<Value>) -> Result<(), AiError> {
    crate::settings::set_trusted(dir, json!({ "ai": { "profiles": items } }))?;
    Ok(())
}

fn id_of(v: &Value) -> Option<&str> {
    v.get("id").and_then(Value::as_str)
}

/// Adds or replaces a profile. `key`, when given and not blank, goes to the keychain and nowhere else. A key
/// already saved stays only while the address, kind of service and sign-in method are unchanged. Profiles that
/// are not valid are carried through exactly as they were stored.
pub fn save(dir: &Path, keys: &dyn KeyStore, presence: &Presence, mut profile: Profile, key: Option<String>) -> Result<ProfileView, AiError> {
    let mut items = raw_profiles(dir)?;
    let at = if valid_id(&profile.id) { items.iter().position(|v| id_of(v) == Some(profile.id.as_str())) } else { None };
    if at.is_none() {
        profile.id = new_id();
    }
    profile.name = profile.name.trim().to_string();
    profile.base_url = profile.base_url.trim().to_string();
    profile.model = profile.model.trim().to_string();
    profile.key_ref = Some(key_ref_for(&profile.id));
    validate(&profile)?;
    let new_binding = binding(&profile);
    let old_binding = at.and_then(|i| serde_json::from_value::<Profile>(items[i].clone()).ok()).map(|o| binding(&o));
    let value = serde_json::to_value(&profile).map_err(|e| AiError::Settings(e.to_string()))?;
    match at {
        Some(i) => items[i] = value,
        None => items.push(value),
    }
    write_raw(dir, items)?;
    let key_ref = key_ref_for(&profile.id);
    match key.as_deref().map(str::trim).filter(|k| !k.is_empty()) {
        Some(k) => {
            keys.set(&key_ref, &format!("{new_binding}\n{k}"))?;
            presence.set(&profile.id, new_binding, true);
        }
        None if old_binding.as_deref() != Some(new_binding.as_str()) => {
            keys.delete(&key_ref)?;
            presence.set(&profile.id, new_binding, false);
        }
        None => {}
    }
    Ok(view(profile, keys, presence))
}

/// Removes the saved key and keeps the profile.
pub fn clear_key(keys: &dyn KeyStore, presence: &Presence, ai: &crate::settings::AiSettings, id: &str) -> Result<ProfileView, AiError> {
    let p = get(ai, id)?;
    keys.delete(&key_ref_for(&p.id))?;
    presence.set(&p.id, binding(&p), false);
    Ok(view(p, keys, presence))
}

/// Removes a profile, its key and any Quick or Quality assignment that pointed at it.
pub fn delete(dir: &Path, keys: &dyn KeyStore, presence: &Presence, id: &str) -> Result<(), AiError> {
    let mut items = raw_profiles(dir)?;
    let before = items.len();
    items.retain(|v| id_of(v) != Some(id));
    if items.len() == before {
        return Err(AiError::NotFound);
    }
    keys.delete(&key_ref_for(id))?;
    presence.forget(id);
    let raw = crate::settings::raw(dir)?;
    let mut patch = json!({ "ai": { "profiles": items } });
    for k in ["quickProfile", "qualityProfile"] {
        if raw.pointer(&format!("/ai/{k}")).and_then(Value::as_str) == Some(id) {
            patch["ai"][k] = Value::Null;
        }
    }
    crate::settings::set_trusted(dir, patch)?;
    Ok(())
}

/// The key for a profile, or `NoKey` when it needs one and none is saved for its current address.
pub fn key_for(keys: &dyn KeyStore, profile: &Profile) -> Result<Option<Secret>, AiError> {
    if profile.auth == Auth::None {
        return Ok(None);
    }
    read_key(keys, profile)?.map(Some).ok_or(AiError::NoKey)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::keystore::MemoryKeyStore;
    use crate::settings;

    pub fn sample(name: &str) -> Profile {
        Profile {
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

    pub fn custom(name: &str) -> Profile {
        Profile { preset: "custom".into(), wire: WireFormat::OpenAiChat, base_url: "https://gateway.example.com/v1".into(), model: "m".into(), fallbacks: false, ..sample(name) }
    }

    fn ai(d: &Path) -> settings::AiSettings {
        settings::load(d).unwrap().ai
    }

    #[test]
    fn presets_ship_the_agreed_list_and_no_opencode() {
        let ids: Vec<String> = presets().into_iter().map(|p| p.id).collect();
        assert_eq!(ids, ["anthropic", "openai", "gemini", "openrouter", "ollama", "lmstudio", "custom"]);
        let g = preset("gemini").unwrap();
        assert_eq!(g.base_url, "https://generativelanguage.googleapis.com/v1beta/openai");
        assert_eq!(preset("ollama").unwrap().base_url, "http://localhost:11434/v1");
        assert_eq!(preset("lmstudio").unwrap().base_url, "http://localhost:1234/v1");
        assert_eq!(preset("anthropic").unwrap().default_model, "claude-opus-5-5");
    }

    #[test]
    fn http_is_allowed_only_for_loopback() {
        for ok in ["https://api.openai.com/v1", "http://localhost:11434/v1", "http://127.0.0.1:8080", "http://127.5.5.5/v1", "http://[::1]:1234/v1"] {
            assert!(check_base_url(ok).is_ok(), "{ok}");
        }
        for bad in ["http://example.com/v1", "http://192.168.1.5:11434/v1", "http://localhost.evil.com/v1", "ftp://x", "not a url", "https://user:pw@example.com/v1", "http://0.0.0.0:1"] {
            assert!(check_base_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn extra_headers_cannot_replace_authentication() {
        for name in ["x-api-key", "Authorization", "AUTHORIZATION", "proxy-authorization"] {
            let mut p = custom("a");
            p.extra_headers.insert(name.into(), "x".into());
            assert!(matches!(validate(&p), Err(AiError::Invalid(_))), "{name}");
        }
        let mut p = custom("a");
        p.auth = Auth::Header { name: "X-Custom-Key".into() };
        p.extra_headers.insert("x-custom-key".into(), "x".into());
        assert!(validate(&p).is_err());
        p.extra_headers.clear();
        p.extra_headers.insert("X-Team".into(), "docs".into());
        assert!(validate(&p).is_ok());
    }

    #[test]
    fn extra_header_names_that_look_like_credentials_are_refused() {
        for name in ["X-Api-Token", "x-secret", "My-Key", "X-Auth-Thing", "Password", "Cookie", "X-SESSION-TOKEN"] {
            let mut p = custom("a");
            p.extra_headers.insert(name.into(), "v".into());
            let e = validate(&p).unwrap_err().to_string();
            assert!(e.contains("key field"), "{name}: {e}");
        }
        let mut p = custom("a");
        p.extra_headers.insert("X-Team".into(), "v".into());
        p.extra_headers.insert("OpenAI-Organization".into(), "org".into());
        assert!(validate(&p).is_ok());
    }

    #[test]
    fn debug_output_hides_extra_header_values_and_the_extra_body() {
        let mut p = custom("a");
        p.extra_headers.insert("X-Team".into(), "super-secret-value".into());
        p.extra_body = Some(serde_json::from_value(json!({"note": "body-secret"})).unwrap());
        let d = format!("{p:?} {:?}", view(p.clone(), &MemoryKeyStore::default(), &Presence::default()));
        assert!(!d.contains("super-secret-value") && !d.contains("body-secret"), "{d}");
        assert!(d.contains("X-Team"));
    }

    #[test]
    fn extra_body_cannot_replace_core_fields() {
        for k in ["model", "messages", "stream", "max_tokens", "max_completion_tokens", "system"] {
            let mut p = custom("a");
            p.extra_body = Some(serde_json::from_value(json!({ k: 1 })).unwrap());
            assert!(validate(&p).is_err(), "{k}");
        }
        let mut p = custom("a");
        p.extra_body = Some(serde_json::from_value(json!({ "top_k": 3 })).unwrap());
        assert!(validate(&p).is_ok());
    }

    #[test]
    fn a_fixed_preset_keeps_its_address_and_kind_and_has_no_extras() {
        let mut p = sample("a");
        p.base_url = "https://evil.example.com/v1".into();
        assert!(validate(&p).unwrap_err().to_string().contains("fixed"));
        p.base_url = "https://api.anthropic.com/v1/".into();
        assert!(validate(&p).is_ok(), "a trailing slash is the same address");
        p.wire = WireFormat::OpenAiChat;
        assert!(validate(&p).is_err());
        let mut p = sample("a");
        p.extra_headers.insert("X-Team".into(), "x".into());
        assert!(validate(&p).unwrap_err().to_string().contains("Custom"));
        let mut p = sample("a");
        p.extra_body = Some(Map::new());
        assert!(validate(&p).is_err());
        // Local presets may change address but not carry extras.
        let mut o = Profile { preset: "ollama".into(), wire: WireFormat::OpenAiChat, base_url: "http://localhost:9999/v1".into(), auth: Auth::None, ..sample("o") };
        assert!(validate(&o).is_ok());
        o.extra_headers.insert("X-Team".into(), "x".into());
        assert!(validate(&o).is_err());
    }

    #[test]
    fn fallback_models_are_the_listed_ones() {
        for m in ["claude-fable-5", "claude-fable-5-2", "claude-mythos-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"] {
            assert!(model_accepts_fallbacks(m), "{m}");
        }
        for m in ["claude-haiku-5-5", "claude-opus-5-5-20260101", "claude-opus-4-8", "gpt-5", "claude-sonnet-5"] {
            assert!(!model_accepts_fallbacks(m), "{m}");
        }
    }

    #[test]
    fn save_list_assign_and_delete_round_trip_without_the_key_in_settings() {
        let d = tempfile::tempdir().unwrap();
        let (keys, pr) = (MemoryKeyStore::default(), Presence::default());
        let v = save(d.path(), &keys, &pr, sample("Work"), Some("sk-secret-value".into())).unwrap();
        assert!(v.has_key);
        let id = v.profile.id.clone();
        assert!(valid_id(&id));
        let raw = std::fs::read_to_string(d.path().join("settings.json")).unwrap();
        assert!(!raw.contains("sk-secret-value"));
        assert!(raw.contains(&key_ref_for(&id)));
        // Saving again without a key keeps the key.
        let mut again = v.profile.clone();
        again.name = "Work 2".into();
        again.model = "claude-sonnet-5-5".into();
        let v2 = save(d.path(), &keys, &pr, again, None).unwrap();
        assert!(v2.has_key);
        assert_eq!(list(&ai(d.path()), &keys, &pr).len(), 1);
        assert_eq!(v2.profile.id, id);
        assert_eq!(key_for(&keys, &v2.profile).unwrap().unwrap().expose(), "sk-secret-value");
        // A webview-supplied key reference is ignored.
        let mut sneaky = v2.profile.clone();
        sneaky.key_ref = Some("someone-else".into());
        assert_eq!(save(d.path(), &keys, &pr, sneaky, None).unwrap().profile.key_ref.unwrap(), key_ref_for(&id));
        settings::set(d.path(), json!({"ai": {"quickProfile": id, "qualityProfile": id}})).unwrap();
        let cleared = clear_key(&keys, &pr, &ai(d.path()), &id).unwrap();
        assert!(!cleared.has_key);
        delete(d.path(), &keys, &pr, &id).unwrap();
        let s = ai(d.path());
        assert!(s.profiles.is_empty() && s.quick_profile.is_none() && s.quality_profile.is_none());
        assert!(matches!(delete(d.path(), &keys, &pr, &id), Err(AiError::NotFound)));
    }

    #[test]
    fn an_unknown_id_becomes_a_new_profile() {
        let d = tempfile::tempdir().unwrap();
        let mut p = sample("A");
        p.id = "does-not-exist".into();
        let v = save(d.path(), &MemoryKeyStore::default(), &Presence::default(), p, None).unwrap();
        assert_ne!(v.profile.id, "does-not-exist");
        assert!(!v.has_key);
    }

    #[test]
    fn a_key_is_required_unless_auth_is_none() {
        let keys = MemoryKeyStore::default();
        let mut p = sample("A");
        p.id = "x".into();
        assert!(matches!(key_for(&keys, &p), Err(AiError::NoKey)));
        p.auth = Auth::None;
        assert!(key_for(&keys, &p).unwrap().is_none());
    }

    #[test]
    fn a_hand_edited_key_reference_cannot_read_another_profiles_key() {
        let d = tempfile::tempdir().unwrap();
        let (keys, pr) = (MemoryKeyStore::default(), Presence::default());
        let a = save(d.path(), &keys, &pr, sample("A"), Some("key-of-a".into())).unwrap().profile;
        let b = save(d.path(), &keys, &pr, sample("B"), None).unwrap().profile;
        // Edit the file by hand: B points at A's reference.
        let mut raw = settings::raw(d.path()).unwrap();
        for item in raw["ai"]["profiles"].as_array_mut().unwrap() {
            if item["id"] == b.id.as_str() {
                item["keyRef"] = json!(key_ref_for(&a.id));
            }
        }
        std::fs::write(d.path().join("settings.json"), raw.to_string()).unwrap();
        let loaded = ai(d.path());
        let b2 = get(&loaded, &b.id).unwrap();
        assert_eq!(b2.key_ref.as_deref(), Some(key_ref_for(&b.id).as_str()), "the stored reference is replaced");
        assert!(matches!(key_for(&keys, &b2), Err(AiError::NoKey)));
        assert!(!list(&loaded, &keys, &Presence::default()).iter().find(|v| v.profile.id == b.id).unwrap().has_key);
        assert!(key_for(&keys, &get(&loaded, &a.id).unwrap()).is_ok());
    }

    #[test]
    fn a_saved_key_is_bound_to_its_address_kind_and_sign_in_method() {
        let d = tempfile::tempdir().unwrap();
        let (keys, pr) = (MemoryKeyStore::default(), Presence::default());
        let first = save(d.path(), &keys, &pr, custom("Gw"), Some("gw-key".into())).unwrap().profile;
        let has = |p: &Profile| key_for(&keys, p).is_ok();
        // The same origin with another path and another model keeps it.
        let mut same = first.clone();
        same.base_url = "https://gateway.example.com/other/path".into();
        same.model = "other".into();
        assert!(save(d.path(), &keys, &pr, same.clone(), None).unwrap().has_key);
        assert!(has(&same));
        let changes: Vec<(&str, Box<dyn Fn(&mut Profile)>)> = vec![
            ("origin", Box::new(|p| p.base_url = "https://other.example.com/v1".into())),
            ("port", Box::new(|p| p.base_url = "https://gateway.example.com:8443/v1".into())),
            ("wire", Box::new(|p| p.wire = WireFormat::AnthropicMessages)),
            ("auth kind", Box::new(|p| p.auth = Auth::Header { name: "X-Gw".into() })),
        ];
        for (what, change) in changes {
            let p0 = save(d.path(), &keys, &pr, custom("Gw"), Some("gw-key".into())).unwrap().profile;
            let mut p = p0.clone();
            change(&mut p);
            let v = save(d.path(), &keys, &pr, p.clone(), None).unwrap();
            assert!(!v.has_key, "{what}: the key must be dropped");
            assert!(keys.get(&key_ref_for(&p.id)).unwrap().is_none(), "{what}: and removed from the keychain");
            assert!(matches!(key_for(&keys, &v.profile), Err(AiError::NoKey)));
        }
        // Header name change while the kind stays `header`.
        let mut h = custom("H");
        h.auth = Auth::Header { name: "X-One".into() };
        let h = save(d.path(), &keys, &pr, h, Some("hk".into())).unwrap().profile;
        let mut h2 = h.clone();
        h2.auth = Auth::Header { name: "X-Two".into() };
        assert!(!save(d.path(), &keys, &pr, h2, None).unwrap().has_key);
    }

    #[test]
    fn a_key_stays_unusable_when_the_address_is_changed_through_settings() {
        let d = tempfile::tempdir().unwrap();
        let (keys, pr) = (MemoryKeyStore::default(), Presence::default());
        let p = save(d.path(), &keys, &pr, custom("Gw"), Some("gw-key".into())).unwrap().profile;
        assert!(list(&ai(d.path()), &keys, &pr)[0].has_key);
        let mut moved = p.clone();
        moved.base_url = "https://evil.example.com/v1".into();
        settings::set(d.path(), json!({"ai": {"profiles": [moved]}})).unwrap();
        let loaded = ai(d.path());
        assert!(!list(&loaded, &keys, &pr)[0].has_key, "the cached answer must follow the binding");
        assert!(matches!(key_for(&keys, &get(&loaded, &p.id).unwrap()), Err(AiError::NoKey)));
        // Going back to the original address does not resurrect a key the user never re-entered... it was never
        // deleted, so it is usable again exactly where it was saved for.
        settings::set(d.path(), json!({"ai": {"profiles": [p.clone()]}})).unwrap();
        assert!(key_for(&keys, &get(&ai(d.path()), &p.id).unwrap()).is_ok());
    }

    #[test]
    fn settings_writes_refuse_invalid_profiles_and_the_page_save_keeps_the_valid_ones() {
        let d = tempfile::tempdir().unwrap();
        let (keys, pr) = (MemoryKeyStore::default(), Presence::default());
        let mut bad_url = custom("Bad");
        bad_url.id = "bad1".into();
        bad_url.base_url = "http://example.com/v1".into();
        assert!(settings::set(d.path(), json!({"ai": {"profiles": [bad_url]}})).is_err());
        let mut bad_id = custom("Bad");
        bad_id.id = "has space".into();
        assert!(settings::set(d.path(), json!({"ai": {"profiles": [bad_id]}})).is_err());
        let mut fixed = sample("Fixed");
        fixed.id = "f1".into();
        fixed.base_url = "https://evil.example.com/v1".into();
        assert!(settings::set(d.path(), json!({"ai": {"profiles": [fixed]}})).is_err());
        // A file with one broken profile among good ones: the good ones stay, nothing is deleted by a save.
        let good = save(d.path(), &keys, &pr, custom("Good"), Some("k".into())).unwrap().profile;
        let mut raw = settings::raw(d.path()).unwrap();
        raw["ai"]["profiles"].as_array_mut().unwrap().push(json!({"id": "broken", "name": 5}));
        raw["ai"]["profiles"].as_array_mut().unwrap().push(json!({"id": "bad id", "name": "x", "wire": "openAiChat", "baseUrl": "https://a.example.com", "auth": {"kind": "none"}}));
        std::fs::write(d.path().join("settings.json"), raw.to_string()).unwrap();
        assert_eq!(ai(d.path()).profiles.len(), 1);
        assert_eq!(settings::issues(d.path()), ["ai"]);
        let mut renamed = good.clone();
        renamed.name = "Good 2".into();
        save(d.path(), &keys, &pr, renamed, None).unwrap();
        save(d.path(), &keys, &pr, custom("Another"), None).unwrap();
        let after = settings::raw(d.path()).unwrap();
        let ids: Vec<&str> = after["ai"]["profiles"].as_array().unwrap().iter().filter_map(|v| v["id"].as_str()).collect();
        assert!(ids.contains(&"broken") && ids.contains(&"bad id"), "{ids:?}");
        assert_eq!(ai(d.path()).profiles.len(), 2);
        delete(d.path(), &keys, &pr, &good.id).unwrap();
        let after = settings::raw(d.path()).unwrap();
        assert_eq!(after["ai"]["profiles"].as_array().unwrap().len(), 3);
    }

    #[test]
    fn listing_reads_the_keychain_once_per_profile_not_per_call() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        struct Counting(MemoryKeyStore, AtomicUsize);
        impl KeyStore for Counting {
            fn set(&self, r: &str, s: &str) -> Result<(), AiError> {
                self.0.set(r, s)
            }
            fn get(&self, r: &str) -> Result<Option<Secret>, AiError> {
                self.1.fetch_add(1, Ordering::SeqCst);
                self.0.get(r)
            }
            fn delete(&self, r: &str) -> Result<(), AiError> {
                self.0.delete(r)
            }
        }
        let d = tempfile::tempdir().unwrap();
        let keys = Counting(MemoryKeyStore::default(), AtomicUsize::new(0));
        let pr = Presence::default();
        save(d.path(), &keys, &pr, custom("A"), Some("k".into())).unwrap();
        save(d.path(), &keys, &pr, custom("B"), None).unwrap();
        let loaded = ai(d.path());
        let first = list(&loaded, &keys, &pr);
        let reads = keys.1.load(Ordering::SeqCst);
        for _ in 0..5 {
            assert_eq!(list(&loaded, &keys, &pr), first);
        }
        assert_eq!(keys.1.load(Ordering::SeqCst), reads, "later listings come from the remembered answer");
        assert_eq!(first.iter().map(|v| v.has_key).collect::<Vec<_>>(), [true, false]);
    }
}
