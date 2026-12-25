//! API keys live in the operating system's keychain (Windows Credential Manager, macOS Keychain, Secret Service).
//! Settings hold only a reference id; a key never reaches the webview, a log or an error message.
use crate::error::AiError;

/// A key held in memory for one request. Debug prints nothing of it; it has no `Serialize`.
#[derive(Clone)]
pub struct Secret(String);

impl Secret {
    pub fn new(s: impl Into<String>) -> Self {
        Secret(s.into())
    }
    pub fn expose(&self) -> &str {
        &self.0
    }
}

/// The key is wiped from memory when it is dropped.
impl Drop for Secret {
    fn drop(&mut self) {
        use zeroize::Zeroize;
        self.0.zeroize();
    }
}

impl std::fmt::Debug for Secret {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Secret(<redacted>)")
    }
}

/// Where keys are kept. The real one is the OS keychain; tests use `MemoryKeyStore`.
pub trait KeyStore: Send + Sync {
    fn set(&self, key_ref: &str, secret: &str) -> Result<(), AiError>;
    fn get(&self, key_ref: &str) -> Result<Option<Secret>, AiError>;
    /// Removing a key that is not there is not an error.
    fn delete(&self, key_ref: &str) -> Result<(), AiError>;
}

const SERVICE: &str = "MarkFlow AI";

pub struct OsKeyStore;

fn keychain(e: keyring::Error) -> AiError {
    AiError::Keychain(e.to_string())
}

impl OsKeyStore {
    fn entry(key_ref: &str) -> Result<keyring::Entry, AiError> {
        keyring::Entry::new(SERVICE, key_ref).map_err(keychain)
    }
}

/// A Linux system with no keyring at all holds no keys: a local provider, which needs none, must still work there.
/// Saving a key says what is wrong instead.
fn no_keyring(e: &keyring::Error) -> bool {
    let text = e.to_string();
    cfg!(target_os = "linux") && (text.contains("org.freedesktop.secrets was not provided") || text.contains("Unable to autolaunch a dbus-daemon"))
}

impl KeyStore for OsKeyStore {
    fn set(&self, key_ref: &str, secret: &str) -> Result<(), AiError> {
        Self::entry(key_ref)?.set_password(secret).map_err(keychain)
    }
    fn get(&self, key_ref: &str) -> Result<Option<Secret>, AiError> {
        match Self::entry(key_ref)?.get_password() {
            Ok(p) => Ok(Some(Secret::new(p))),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) if no_keyring(&e) => Ok(None),
            Err(e) => Err(keychain(e)),
        }
    }
    fn delete(&self, key_ref: &str) -> Result<(), AiError> {
        match Self::entry(key_ref)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) if no_keyring(&e) => Ok(()),
            Err(e) => Err(keychain(e)),
        }
    }
}

/// An in-memory store (tests, and nothing else).
#[cfg(test)]
#[derive(Default)]
pub struct MemoryKeyStore(std::sync::Mutex<std::collections::HashMap<String, String>>);

#[cfg(test)]
impl KeyStore for MemoryKeyStore {
    fn set(&self, key_ref: &str, secret: &str) -> Result<(), AiError> {
        self.0.lock().expect("store lock").insert(key_ref.into(), secret.into());
        Ok(())
    }
    fn get(&self, key_ref: &str) -> Result<Option<Secret>, AiError> {
        Ok(self.0.lock().expect("store lock").get(key_ref).map(Secret::new))
    }
    fn delete(&self, key_ref: &str) -> Result<(), AiError> {
        self.0.lock().expect("store lock").remove(key_ref);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn debug_never_shows_the_key() {
        let s = Secret::new("sk-test-123456");
        assert!(!format!("{s:?}").contains("sk-test"));
    }

    #[test]
    fn memory_store_round_trips() {
        let k = MemoryKeyStore::default();
        assert!(k.get("a").unwrap().is_none());
        k.set("a", "one").unwrap();
        assert_eq!(k.get("a").unwrap().unwrap().expose(), "one");
        k.set("a", "two").unwrap();
        assert_eq!(k.get("a").unwrap().unwrap().expose(), "two");
        k.delete("a").unwrap();
        k.delete("a").unwrap();
        assert!(k.get("a").unwrap().is_none());
    }

    /// The real Credential Manager, with a throw-away entry that is removed again.
    #[cfg(windows)]
    #[test]
    fn os_keychain_round_trips() {
        let k = OsKeyStore;
        let r = format!("test-roundtrip-{}", std::process::id());
        k.set(&r, "not-a-real-key").unwrap();
        let got = k.get(&r).unwrap();
        k.delete(&r).unwrap();
        assert_eq!(got.unwrap().expose(), "not-a-real-key");
        assert!(k.get(&r).unwrap().is_none());
    }
}
