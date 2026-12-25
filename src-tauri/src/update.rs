//! Update checks (R136): tauri-plugin-updater, signed with the user's own key, and opt-in.
//!
//! No endpoint and no public key are committed. A build without `plugins.updater.pubkey` and
//! `plugins.updater.endpoints` (see README, "Updates") does not register the plugin at all: Help → Check for updates
//! stays disabled ("Not available yet") and the app makes no update request. With them, a check runs only when the
//! user asks (Check for updates) or has turned on "Check for updates when MarkFlow starts"; the opt-in is checked
//! here, not only in the page. An update is installed only after its minisign signature checks against the public key.
use serde::Serialize;

/// Whether this build carries an updater configuration: a public key and at least one endpoint.
pub fn configured(plugins: &tauri::utils::config::PluginConfig) -> bool {
    let Some(u) = plugins.0.get("updater") else { return false };
    let key = u.get("pubkey").and_then(|k| k.as_str()).is_some_and(|k| !k.trim().is_empty());
    let endpoints = u.get("endpoints").and_then(|e| e.as_array()).is_some_and(|e| !e.is_empty());
    key && endpoints
}

pub struct UpdateState {
    pub configured: bool,
    /// The update the last check found, kept for Install.
    found: tokio::sync::Mutex<Option<tauri_plugin_updater::Update>>,
}

impl UpdateState {
    pub fn new(configured: bool) -> Self {
        Self {
            configured,
            found: tokio::sync::Mutex::new(None),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    /// False until the build is configured: the command is shown disabled.
    pub configured: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFound {
    pub version: String,
    pub notes: Option<String>,
}

/// Why a check or an install did not happen. The page words each kind with `t()`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, thiserror::Error)]
#[serde(tag = "kind")]
pub enum UpdateError {
    #[error("updates are not configured in this build")]
    NotConfigured,
    #[error("automatic update checks are off")]
    NotOptedIn,
    #[error("the update server could not be reached")]
    Network,
    #[error("the update's signature did not match")]
    Signature,
    #[error("no update was found to install")]
    NothingToInstall,
    #[error("the update failed")]
    Failed,
}

/// May this check run? A check the user asked for always may (in a configured build); an automatic one only when
/// the user turned automatic checks on.
pub fn may_check(configured: bool, manual: bool, opted_in: bool) -> Result<(), UpdateError> {
    if !configured {
        return Err(UpdateError::NotConfigured);
    }
    if !manual && !opted_in {
        return Err(UpdateError::NotOptedIn);
    }
    Ok(())
}

#[tauri::command]
pub fn update_status(state: tauri::State<'_, UpdateState>) -> UpdateStatus {
    UpdateStatus { configured: state.configured }
}

fn classify(e: tauri_plugin_updater::Error) -> UpdateError {
    use tauri_plugin_updater::Error as E;
    match e {
        E::Reqwest(_) | E::Network(_) => UpdateError::Network,
        E::Minisign(_) | E::Base64(_) | E::SignatureUtf8(_) | E::SignedVersionMismatch { .. } | E::MissingSignedVersion => UpdateError::Signature,
        E::EmptyEndpoints => UpdateError::NotConfigured,
        _ => UpdateError::Failed,
    }
}

fn updater(app: &crate::host::AppHandle) -> Result<tauri_plugin_updater::Updater, UpdateError> {
    use tauri_plugin_updater::UpdaterExt;
    app.updater_builder()
        // The same TLS floor as the AI requests.
        .configure_client(|b| b.min_tls_version(crate::ai::provider::MIN_TLS))
        .build()
        .map_err(classify)
}

/// Ask the configured endpoint for a newer version. `manual`: the user chose Check for updates.
#[tauri::command]
pub async fn update_check(app: crate::host::AppHandle, state: tauri::State<'_, UpdateState>, settings: tauri::State<'_, crate::settings::SettingsState>, manual: bool) -> Result<Option<UpdateFound>, UpdateError> {
    let opted_in = crate::settings::load(&settings.dir).map(|s| s.updates.check_on_start).unwrap_or(false);
    may_check(state.configured, manual, opted_in)?;
    let update = updater(&app)?.check().await.map_err(classify)?;
    let found = update.as_ref().map(|u| UpdateFound { version: u.version.clone(), notes: u.body.clone() });
    *state.found.lock().await = update;
    Ok(found)
}

/// Download the update found by the last check, verify its signature, run its installer and restart.
#[tauri::command]
pub async fn update_install(app: crate::host::AppHandle, state: tauri::State<'_, UpdateState>) -> Result<(), UpdateError> {
    if !state.configured {
        return Err(UpdateError::NotConfigured);
    }
    let Some(update) = state.found.lock().await.take() else { return Err(UpdateError::NothingToInstall) };
    // Unsaved work is written to recovery first: the installer closes the app.
    {
        use tauri::Manager;
        if let Some(r) = app.try_state::<crate::doc::recovery::Recovery>() {
            r.flush();
        }
    }
    update.download_and_install(|_, _| {}, || {}).await.map_err(classify)?;
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::utils::config::PluginConfig;

    fn plugins(v: serde_json::Value) -> PluginConfig {
        PluginConfig(serde_json::from_value(v).unwrap())
    }

    #[test]
    fn configured_needs_a_key_and_an_endpoint() {
        assert!(!configured(&plugins(serde_json::json!({}))));
        assert!(!configured(&plugins(serde_json::json!({"updater": {"pubkey": "", "endpoints": ["https://u.example/latest.json"]}}))));
        assert!(!configured(&plugins(serde_json::json!({"updater": {"pubkey": "KEY", "endpoints": []}}))));
        assert!(configured(&plugins(serde_json::json!({"updater": {"pubkey": "KEY", "endpoints": ["https://u.example/latest.json"]}}))));
    }

    /// R136: the committed configuration has no updater key or endpoint, and builds make no updater artifacts
    /// (they would need the private key).
    #[test]
    fn the_committed_config_has_no_updater_key_or_endpoint() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert!(conf.pointer("/plugins/updater").is_none(), "no updater block is committed");
        assert_ne!(conf.pointer("/bundle/createUpdaterArtifacts"), Some(&serde_json::json!(true)));
        let p: PluginConfig = serde_json::from_value(conf.get("plugins").cloned().unwrap_or(serde_json::json!({}))).unwrap();
        assert!(!configured(&p));
    }

    #[test]
    fn automatic_checks_need_the_opt_in_and_manual_ones_a_configured_build() {
        assert_eq!(may_check(false, true, true), Err(UpdateError::NotConfigured));
        assert_eq!(may_check(true, false, false), Err(UpdateError::NotOptedIn));
        assert_eq!(may_check(true, false, true), Ok(()));
        assert_eq!(may_check(true, true, false), Ok(()));
    }

    #[test]
    fn errors_reach_the_page_as_kinds() {
        assert_eq!(serde_json::to_value(UpdateError::Network).unwrap(), serde_json::json!({"kind": "Network"}));
    }
}
