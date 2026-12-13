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

impl From<DocError> for SettingsError {
    fn from(e: DocError) -> Self {
        SettingsError::Io(std::io::Error::other(e.to_string()))
    }
}

/// Document IO failure. Serializes to the front-end as `{ "kind": "<Variant>", "message": "<text>" }`.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum DocError {
    #[error("The file or folder no longer exists.")]
    NotFound,
    #[error("MarkFlow does not have permission to access this file.")]
    PermissionDenied,
    #[error("The file is read-only.")]
    ReadOnly,
    #[error("The file is in use by another program.")]
    Locked,
    #[error("The disk is full.")]
    DiskFull,
    #[error("{0}")]
    InvalidEncoding(String),
    #[error("That is not a PNG, JPEG, GIF or WebP image.")]
    UnsupportedImage,
    #[error("That image is larger than 50 MB.")]
    ImageTooLarge,
    #[error("{0}")]
    Io(String),
    /// A save failed and the original file could not be put back where it was: it is kept at `backup` (F5).
    #[error("Saving failed and the original file could not be put back. It is kept at {backup}.")]
    OriginalKept { backup: String },
    /// The file's timestamp is not the one the save expected: another program changed it (F10). Nothing was written.
    #[error("The file changed on disk since MarkFlow last read or saved it.")]
    ChangedOnDisk,
    /// The path did not come from a dialog, a drop, the command line, the recent list or an open folder (R131).
    #[error("MarkFlow has not been given access to that file or folder.")]
    PathNotGranted,
}

impl From<crate::grants::PathNotGranted> for DocError {
    fn from(_: crate::grants::PathNotGranted) -> Self {
        DocError::PathNotGranted
    }
}

impl DocError {
    pub fn kind(&self) -> &'static str {
        match self {
            DocError::NotFound => "NotFound",
            DocError::PermissionDenied => "PermissionDenied",
            DocError::ReadOnly => "ReadOnly",
            DocError::Locked => "Locked",
            DocError::DiskFull => "DiskFull",
            DocError::InvalidEncoding(_) => "InvalidEncoding",
            DocError::UnsupportedImage => "UnsupportedImage",
            DocError::ImageTooLarge => "ImageTooLarge",
            DocError::Io(_) => "Io",
            DocError::OriginalKept { .. } => "OriginalKept",
            DocError::ChangedOnDisk => "ChangedOnDisk",
            DocError::PathNotGranted => "PathNotGranted",
        }
    }
}

impl Serialize for DocError {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let backup = match self {
            DocError::OriginalKept { backup } => Some(backup),
            _ => None,
        };
        let mut st = s.serialize_struct("DocError", if backup.is_some() { 3 } else { 2 })?;
        st.serialize_field("kind", self.kind())?;
        st.serialize_field("message", &self.to_string())?;
        if let Some(b) = backup {
            st.serialize_field("backup", b)?;
        }
        st.end()
    }
}

/// An AI request failed. Serializes to the front-end as `{ "kind": "<Variant>", "message": "<text>", "retryAfter"?: seconds }`.
/// None of the messages carries a key: errors are scrubbed of the key before they leave the provider layer.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum AiError {
    #[error("The provider did not accept the key. Check it under Preferences, AI providers.")]
    Unauthorized,
    #[error("{}", rate_limited_text(*.retry_after))]
    RateLimited { retry_after: Option<u64> },
    #[error("The provider stopped answering for 30 seconds. Try again in a moment.")]
    Timeout,
    #[error("Couldn't reach the provider: {0}")]
    Network(String),
    #[error("The provider sent a reply MarkFlow could not read: {0}")]
    Malformed(String),
    #[error("The model declined this request. Try different wording or another provider.")]
    Refused,
    #[error("The request was cancelled.")]
    Cancelled,
    #[error("The provider returned an error ({status}): {message}")]
    Http { status: u16, message: String },
    #[error("{0}")]
    Invalid(String),
    #[error("No key is saved for this provider. Add one under Preferences, AI providers.")]
    NoKey,
    #[error("That provider profile no longer exists.")]
    NotFound,
    #[error("The system keychain refused the request: {0}")]
    Keychain(String),
    #[error("{0}")]
    Settings(String),
    #[error("This document is set to never send text to AI.")]
    NeverSend,
    #[error("This provider has not been agreed to yet.")]
    Unacknowledged,
    #[error("The provider's address changed. Try again.")]
    OriginChanged,
}

fn rate_limited_text(retry_after: Option<u64>) -> String {
    match retry_after {
        Some(s) => format!("The provider is limiting requests. Try again in {s} seconds."),
        None => "The provider is limiting requests. Try again in a moment.".into(),
    }
}

impl AiError {
    pub fn kind(&self) -> &'static str {
        match self {
            AiError::Unauthorized => "Unauthorized",
            AiError::RateLimited { .. } => "RateLimited",
            AiError::Timeout => "Timeout",
            AiError::Network(_) => "Network",
            AiError::Malformed(_) => "Malformed",
            AiError::Refused => "Refused",
            AiError::Cancelled => "Cancelled",
            AiError::Http { .. } => "Http",
            AiError::Invalid(_) => "Invalid",
            AiError::NoKey => "NoKey",
            AiError::NotFound => "NotFound",
            AiError::Keychain(_) => "Keychain",
            AiError::Settings(_) => "Settings",
            AiError::NeverSend => "NeverSend",
            AiError::Unacknowledged => "Unacknowledged",
            AiError::OriginChanged => "OriginChanged",
        }
    }

    /// The same error with every occurrence of `secret` removed from the text it carries.
    pub fn scrubbed(self, secret: &str) -> Self {
        if secret.is_empty() {
            return self;
        }
        let s = |t: String| t.replace(secret, "[key]");
        match self {
            AiError::Network(m) => AiError::Network(s(m)),
            AiError::Malformed(m) => AiError::Malformed(s(m)),
            AiError::Http { status, message } => AiError::Http { status, message: s(message) },
            AiError::Invalid(m) => AiError::Invalid(s(m)),
            AiError::Keychain(m) => AiError::Keychain(s(m)),
            AiError::Settings(m) => AiError::Settings(s(m)),
            other => other,
        }
    }
}

impl Serialize for AiError {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let retry = match self {
            AiError::RateLimited { retry_after: Some(r) } => Some(*r),
            _ => None,
        };
        let mut st = s.serialize_struct("AiError", if retry.is_some() { 3 } else { 2 })?;
        st.serialize_field("kind", self.kind())?;
        st.serialize_field("message", &self.to_string())?;
        if let Some(r) = retry {
            st.serialize_field("retryAfter", &r)?;
        }
        st.end()
    }
}

impl From<SettingsError> for AiError {
    fn from(e: SettingsError) -> Self {
        AiError::Settings(e.to_string())
    }
}
