//! Error type shared by Tauri commands: serializes to the front-end as a plain string message.
use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum SettingsError {
    #[error("settings I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("settings JSON error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("settings state error: {0}")]
    State(String),
}

impl Serialize for SettingsError {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}
