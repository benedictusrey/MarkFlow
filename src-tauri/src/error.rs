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
        }
    }
}

impl Serialize for DocError {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut st = s.serialize_struct("DocError", 2)?;
        st.serialize_field("kind", self.kind())?;
        st.serialize_field("message", &self.to_string())?;
        st.end()
    }
}
