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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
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

pub fn validate(profile: &Profile) -> Result<(), AiError> {
    let bad = |m: &str| Err(AiError::Invalid(m.into()));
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
        if protected.contains(&k.to_ascii_lowercase()) {
            return Err(AiError::Invalid(format!("The extra header \"{k}\" would replace the authentication header. Use the key field instead.")));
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

fn new_id() -> String {
    use std::sync::atomic::{AtomicU32, Ordering};
    static N: AtomicU32 = AtomicU32::new(0);
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("p{:x}{:x}", t, N.fetch_add(1, Ordering::Relaxed))
}

fn view(profile: Profile, keys: &dyn KeyStore) -> ProfileView {
    let has_key = profile.key_ref.as_deref().map(|r| keys.get(r).ok().flatten().is_some()).unwrap_or(false);
    ProfileView { profile, has_key }
}

pub fn list(dir: &Path, keys: &dyn KeyStore) -> Result<Vec<ProfileView>, AiError> {
    Ok(crate::settings::load(dir)?.ai.profiles.into_iter().map(|p| view(p, keys)).collect())
}

pub fn get(dir: &Path, id: &str) -> Result<Profile, AiError> {
    crate::settings::load(dir)?.ai.profiles.into_iter().find(|p| p.id == id).ok_or(AiError::NotFound)
}

fn write_profiles(dir: &Path, profiles: &[Profile]) -> Result<(), AiError> {
    crate::settings::set(dir, json!({ "ai": { "profiles": profiles } }))?;
    Ok(())
}

/// Adds or replaces a profile. `key`, when given and not blank, goes to the keychain and nowhere else.
pub fn save(dir: &Path, keys: &dyn KeyStore, mut profile: Profile, key: Option<String>) -> Result<ProfileView, AiError> {
    validate(&profile)?;
    let mut all = crate::settings::load(dir)?.ai.profiles;
    if !valid_id(&profile.id) || !all.iter().any(|p| p.id == profile.id) {
        profile.id = new_id();
    }
    profile.name = profile.name.trim().to_string();
    profile.base_url = profile.base_url.trim().to_string();
    profile.model = profile.model.trim().to_string();
    // The backend alone decides where the key lives.
    let key_ref = key_ref_for(&profile.id);
    profile.key_ref = Some(key_ref.clone());
    if let Some(k) = key.as_deref().map(str::trim).filter(|k| !k.is_empty()) {
        keys.set(&key_ref, k)?;
    }
    match all.iter_mut().find(|p| p.id == profile.id) {
        Some(slot) => *slot = profile.clone(),
        None => all.push(profile.clone()),
    }
    write_profiles(dir, &all)?;
    Ok(view(profile, keys))
}

/// Removes the saved key and keeps the profile.
pub fn clear_key(dir: &Path, keys: &dyn KeyStore, id: &str) -> Result<ProfileView, AiError> {
    let p = get(dir, id)?;
    keys.delete(&key_ref_for(&p.id))?;
    Ok(view(p, keys))
}

/// Removes a profile, its key and any Quick or Quality assignment that pointed at it.
pub fn delete(dir: &Path, keys: &dyn KeyStore, id: &str) -> Result<(), AiError> {
    let s = crate::settings::load(dir)?;
    let mut all = s.ai.profiles;
    let before = all.len();
    all.retain(|p| p.id != id);
    if all.len() == before {
        return Err(AiError::NotFound);
    }
    keys.delete(&key_ref_for(id))?;
    let mut patch = json!({ "ai": { "profiles": all } });
    if s.ai.quick_profile.as_ref().map(ProfileId::as_str) == Some(id) {
        patch["ai"]["quickProfile"] = Value::Null;
    }
    if s.ai.quality_profile.as_ref().map(ProfileId::as_str) == Some(id) {
        patch["ai"]["qualityProfile"] = Value::Null;
    }
    crate::settings::set(dir, patch)?;
    Ok(())
}

/// The key for a profile, or `NoKey` when it needs one and none is saved.
pub fn key_for(keys: &dyn KeyStore, profile: &Profile) -> Result<Option<Secret>, AiError> {
    if profile.auth == Auth::None {
        return Ok(None);
    }
    match profile.key_ref.as_deref() {
        Some(r) => keys.get(r)?.map(Some).ok_or(AiError::NoKey),
        None => Err(AiError::NoKey),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::keystore::MemoryKeyStore;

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
            let mut p = sample("a");
            p.extra_headers.insert(name.into(), "x".into());
            assert!(matches!(validate(&p), Err(AiError::Invalid(_))), "{name}");
        }
        let mut p = sample("a");
        p.auth = Auth::Header { name: "X-Custom-Key".into() };
        p.extra_headers.insert("x-custom-key".into(), "x".into());
        assert!(validate(&p).is_err());
        p.extra_headers.clear();
        p.extra_headers.insert("X-Team".into(), "docs".into());
        assert!(validate(&p).is_ok());
    }

    #[test]
    fn extra_body_cannot_replace_core_fields() {
        for k in ["model", "messages", "stream", "max_tokens", "max_completion_tokens", "system"] {
            let mut p = sample("a");
            p.extra_body = Some(serde_json::from_value(json!({ k: 1 })).unwrap());
            assert!(validate(&p).is_err(), "{k}");
        }
        let mut p = sample("a");
        p.extra_body = Some(serde_json::from_value(json!({ "top_k": 3 })).unwrap());
        assert!(validate(&p).is_ok());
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
        let keys = MemoryKeyStore::default();
        let v = save(d.path(), &keys, sample("Work"), Some("sk-secret-value".into())).unwrap();
        assert!(v.has_key);
        let id = v.profile.id.clone();
        assert!(valid_id(&id));
        let raw = std::fs::read_to_string(d.path().join("settings.json")).unwrap();
        assert!(!raw.contains("sk-secret-value"));
        assert!(raw.contains(&key_ref_for(&id)));
        assert_eq!(keys.get(&key_ref_for(&id)).unwrap().unwrap().expose(), "sk-secret-value");
        // Saving again without a key keeps the key.
        let mut again = v.profile.clone();
        again.name = "Work 2".into();
        let v2 = save(d.path(), &keys, again, None).unwrap();
        assert!(v2.has_key);
        assert_eq!(list(d.path(), &keys).unwrap().len(), 1);
        assert_eq!(v2.profile.id, id);
        // A webview-supplied key reference is ignored.
        let mut sneaky = v2.profile.clone();
        sneaky.key_ref = Some("someone-else".into());
        assert_eq!(save(d.path(), &keys, sneaky, None).unwrap().profile.key_ref.unwrap(), key_ref_for(&id));
        crate::settings::set(d.path(), json!({"ai": {"quickProfile": id, "qualityProfile": id}})).unwrap();
        let cleared = clear_key(d.path(), &keys, &id).unwrap();
        assert!(!cleared.has_key);
        delete(d.path(), &keys, &id).unwrap();
        let s = crate::settings::load(d.path()).unwrap();
        assert!(s.ai.profiles.is_empty() && s.ai.quick_profile.is_none() && s.ai.quality_profile.is_none());
        assert!(matches!(delete(d.path(), &keys, &id), Err(AiError::NotFound)));
    }

    #[test]
    fn an_unknown_id_becomes_a_new_profile() {
        let d = tempfile::tempdir().unwrap();
        let keys = MemoryKeyStore::default();
        let mut p = sample("A");
        p.id = "does-not-exist".into();
        let v = save(d.path(), &keys, p, None).unwrap();
        assert_ne!(v.profile.id, "does-not-exist");
        assert!(!v.has_key);
    }

    #[test]
    fn a_key_is_required_unless_auth_is_none() {
        let keys = MemoryKeyStore::default();
        let mut p = sample("A");
        p.key_ref = Some("profile-x".into());
        assert!(matches!(key_for(&keys, &p), Err(AiError::NoKey)));
        p.auth = Auth::None;
        assert!(key_for(&keys, &p).unwrap().is_none());
    }
}
