//! Persisted user settings: raw JSON on disk (unknown keys preserved), typed view on top.
use crate::ai::profiles::{Profile, ProfileId};
use crate::error::SettingsError;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;

pub const CURRENT_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub version: u32,
    pub theme: ThemeSettings,
    pub editor: EditorSettings,
    pub ui: UiSettings,
    pub files: FileSettings,
    pub suggestions: SuggestionSettings,
    pub preview: PreviewSettings,
    pub appearance: AppearanceSettings,
    pub keys: KeySettings,
    pub ai: AiSettings,
    pub updates: UpdateSettings,
    pub general: GeneralSettings,
    pub explorer: ExplorerSettings,
    pub writing: WritingSettings,
}

/// What MarkFlow does when it starts and when a file opens.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GeneralSettings {
    pub on_start: OnStart,
    /// The view a file opened from the disk is shown in.
    pub open_in: OpenIn,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OnStart {
    /// The documents that were open last time.
    #[default]
    Session,
    Empty,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OpenIn {
    #[default]
    Markdown,
    Preview,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ExplorerSettings {
    pub sort: ExplorerSort,
    /// Files and folders kept at the top of the Explorer: absolute paths, in the order they were added.
    pub favourites: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ExplorerSort {
    #[default]
    Name,
    Newest,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WritingSettings {
    /// Word goal by document path.
    pub goals: std::collections::BTreeMap<String, u32>,
    /// Quick Parts: named pieces of Markdown to insert.
    pub quick_parts: Vec<QuickPart>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickPart {
    pub name: String,
    pub text: String,
}

/// Update checks (R136): off until the user turns them on.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UpdateSettings {
    /// Look for a new version each time MarkFlow starts.
    pub check_on_start: bool,
}

/// AI providers: the profiles (never a key; that is in the keychain) and which one does quick and quality work.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiSettings {
    /// Ghost text and other quick actions.
    pub quick_profile: Option<ProfileId>,
    /// Rewrite, summarise, ask.
    pub quality_profile: Option<ProfileId>,
    /// Profiles that do not parse, or whose id is not valid, are left out here (and left alone in the file).
    #[serde(deserialize_with = "crate::ai::profiles::lenient_profiles")]
    pub profiles: Vec<Profile>,
    /// Origins the user agreed to send text to (shown the exact text first). Invalid entries are left out here.
    #[serde(deserialize_with = "crate::ai::profiles::lenient_origins")]
    pub acknowledged: Vec<String>,
}

/// Keyboard shortcuts the user changed: command id to its chords (an empty list means no shortcut).
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct KeySettings {
    pub overrides: std::collections::BTreeMap<String, Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppearanceSettings {
    /// Mica backdrop behind the title bar on Windows 11 (a solid colour elsewhere or when off).
    pub mica: bool,
    /// Show the Snap Layouts flyout when the pointer rests on the maximise button (Windows 11).
    pub snap_hover: bool,
    /// Size of everything around the page: title bar, ribbon, tabs, sidebar and status bar.
    pub density: Density,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Density {
    Compact,
    Normal,
    Comfortable,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ThemeSettings {
    pub id: String,
    pub follow_system: bool,
    /// The theme used while following the system and the system is dark.
    pub dark: String,
    /// The theme used while following the system and the system is light.
    pub light: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct EditorSettings {
    pub font: EditorFont,
    pub font_size: f64,
    pub line_height: f64,
    pub readable_width: bool,
    pub word_wrap: bool,
    pub line_numbers: bool,
    /// Show Markdown syntax marks all the time, not only around the caret.
    pub syntax_marks: bool,
    /// Dim everything but the paragraph being written.
    pub focus_mode: bool,
    /// Keep the caret line in the middle of the window.
    pub typewriter: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EditorFont {
    /// The bundled monospaced face.
    Mono,
    /// The system's own monospaced face.
    System,
    Sans,
    Serif,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UiSettings {
    pub ribbon_mode: RibbonMode,
    /// Quick Access Toolbar: command ids, in order.
    pub qat: Vec<String>,
    /// One-time hints already shown (ids), so each appears once.
    pub hints_seen: Vec<String>,
    /// The sidebar: shown or not, and which panel.
    pub sidebar: SidebarSettings,
    /// The commands run from the palette most recently, newest first (at most 20).
    pub recent_commands: Vec<String>,
    /// Width of the editor in split view, percent.
    pub split_pct: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SidebarSettings {
    pub open: bool,
    pub panel: SidebarPanel,
    /// Width in pixels.
    pub width: f64,
    pub side: Side,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Side {
    Left,
    Right,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SidebarPanel {
    Explorer,
    Outline,
    Search,
    Review,
    Assist,
}

impl Default for SidebarSettings {
    fn default() -> Self {
        Self { open: false, panel: SidebarPanel::Explorer, width: 240.0, side: Side::Left }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FileSettings {
    pub autosave: Autosave,
    /// How pasted and dropped images are named in `assets/` (A10): `<doc-name>` and date/time tokens.
    pub image_name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SuggestionSettings {
    pub intensity: Intensity,
    /// Spelling marks on or off.
    pub spelling: bool,
    /// Rules the user turned off everywhere (ids such as `hygiene.trailing-spaces`).
    pub disabled_rules: Vec<String>,
    /// Which kinds of suggestion are on (the intensity decides which of them may run at all).
    pub kinds: SuggestionKinds,
    /// The language spelling is checked in: a BCP 47 tag such as `en-US`, or `auto` (the language of the user's
    /// account when the system can check it, else en-US).
    pub spelling_language: SpellingLanguage,
}

/// `auto` or a language tag (`en`, `en-US`, `zh-Hans-CN`): letters and digits in dash-separated parts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct SpellingLanguage(String);

impl SpellingLanguage {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl Default for SpellingLanguage {
    fn default() -> Self {
        SpellingLanguage("auto".into())
    }
}

impl TryFrom<String> for SpellingLanguage {
    type Error = String;
    fn try_from(s: String) -> Result<Self, String> {
        let ok = s == "auto" || {
            let mut parts = s.split('-');
            let first = parts.next().unwrap_or("");
            s.len() <= 35 && (2..=3).contains(&first.len()) && first.bytes().all(|b| b.is_ascii_alphabetic()) && parts.all(|p| (1..=8).contains(&p.len()) && p.bytes().all(|b| b.is_ascii_alphanumeric()))
        };
        if ok {
            Ok(SpellingLanguage(s))
        } else {
            Err(format!("`{s}` is not a language tag such as en-US (or auto)"))
        }
    }
}

impl From<SpellingLanguage> for String {
    fn from(l: SpellingLanguage) -> String {
        l.0
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SuggestionKinds {
    pub spelling: bool,
    pub style: bool,
    pub hygiene: bool,
    pub completions: bool,
    pub ai: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PreviewSettings {
    pub font: PreviewFont,
    /// Load http and https images in the preview and the editor. Off: a placeholder with a Load image button.
    pub remote_images: bool,
    pub font_size: f64,
    pub line_height: f64,
    pub width: PageWidth,
    /// Both edges of the text straight.
    pub justify: bool,
    /// Page view: the text on a sheet of paper.
    pub page: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PageWidth {
    Narrow,
    Normal,
    Wide,
    Full,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PreviewFont {
    Sans,
    Serif,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RibbonMode {
    Classic,
    Simplified,
    AutoHide,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Autosave {
    Off,
    AfterDelay,
    OnFocusChange,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Intensity {
    Off,
    Quiet,
    Helpful,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            version: CURRENT_VERSION,
            theme: ThemeSettings::default(),
            editor: EditorSettings::default(),
            ui: UiSettings::default(),
            files: FileSettings::default(),
            suggestions: SuggestionSettings::default(),
            preview: PreviewSettings::default(),
            appearance: AppearanceSettings::default(),
            keys: KeySettings::default(),
            ai: AiSettings::default(),
            updates: UpdateSettings::default(),
            general: GeneralSettings::default(),
            explorer: ExplorerSettings::default(),
            writing: WritingSettings::default(),
        }
    }
}
impl Default for AppearanceSettings {
    fn default() -> Self {
        Self { mica: true, snap_hover: true, density: Density::Normal }
    }
}
impl Default for ThemeSettings {
    fn default() -> Self {
        Self { id: "dusk".into(), follow_system: true, dark: "dusk".into(), light: "dawn".into() }
    }
}
impl Default for EditorSettings {
    fn default() -> Self {
        Self { font: EditorFont::Mono, font_size: 16.0, line_height: 1.65, readable_width: true, word_wrap: true, line_numbers: false, syntax_marks: false, focus_mode: false, typewriter: false }
    }
}
impl Default for UiSettings {
    fn default() -> Self {
        Self { ribbon_mode: RibbonMode::Classic, qat: vec!["file.save".into(), "edit.undo".into(), "edit.redo".into()], hints_seen: Vec::new(), sidebar: SidebarSettings::default(), recent_commands: Vec::new(), split_pct: 50.0 }
    }
}
impl Default for FileSettings {
    fn default() -> Self {
        Self { autosave: Autosave::Off, image_name: crate::doc::image::DEFAULT_IMAGE_NAME.into() }
    }
}
impl Default for PreviewSettings {
    fn default() -> Self {
        Self { font: PreviewFont::Sans, remote_images: true, font_size: 17.0, line_height: 1.7, width: PageWidth::Normal, justify: false, page: false }
    }
}
impl Default for SuggestionSettings {
    fn default() -> Self {
        Self { intensity: Intensity::Quiet, spelling: true, disabled_rules: Vec::new(), kinds: SuggestionKinds::default(), spelling_language: SpellingLanguage::default() }
    }
}
impl Default for SuggestionKinds {
    fn default() -> Self {
        Self { spelling: true, style: true, hygiene: true, completions: true, ai: true }
    }
}

/// Recursively merge `patch` into `base`. Objects merge, arrays/scalars replace, `null` removes the key.
pub fn deep_merge(base: &mut Value, patch: &Value) {
    match (base, patch) {
        (Value::Object(b), Value::Object(p)) => {
            for (k, v) in p {
                if v.is_null() {
                    b.remove(k);
                } else if let Some(slot) = b.get_mut(k) {
                    deep_merge(slot, v);
                } else {
                    b.insert(k.clone(), v.clone());
                }
            }
        }
        (b, p) => *b = p.clone(),
    }
}

/// Upgrade a raw settings value to the current version. Returns true when it changed.
pub fn migrate(raw: &mut Value) -> bool {
    let Some(obj) = raw.as_object_mut() else { return false };
    let version = obj.get("version").and_then(Value::as_u64).unwrap_or(0);
    if version >= CURRENT_VERSION as u64 {
        return false;
    }
    if version == 0 {
        if let Some(Value::String(id)) = obj.get("theme").cloned() {
            obj.insert("theme".into(), serde_json::json!({ "id": id, "followSystem": false }));
        }
    }
    obj.insert("version".into(), Value::from(CURRENT_VERSION));
    true
}

fn defaults_value() -> Value {
    serde_json::to_value(Settings::default()).expect("defaults serialize")
}

fn merged_over_defaults(raw: &Value) -> Value {
    let mut merged = defaults_value();
    deep_merge(&mut merged, raw);
    merged
}

/// Typed settings: the raw value deep-merged over the defaults. An invalid section falls back to
/// that section's default; valid sections keep their values.
pub fn typed(raw: &Value) -> Settings {
    let m = merged_over_defaults(raw);
    fn section<T: serde::de::DeserializeOwned + Default>(m: &Value, key: &str) -> T {
        m.get(key).and_then(|v| serde_json::from_value(v.clone()).ok()).unwrap_or_default()
    }
    Settings {
        version: m.get("version").and_then(Value::as_u64).and_then(|v| u32::try_from(v).ok()).unwrap_or(CURRENT_VERSION),
        theme: section(&m, "theme"),
        editor: section(&m, "editor"),
        ui: section(&m, "ui"),
        files: section(&m, "files"),
        suggestions: section(&m, "suggestions"),
        preview: section(&m, "preview"),
        appearance: section(&m, "appearance"),
        keys: section(&m, "keys"),
        ai: section(&m, "ai"),
        updates: section(&m, "updates"),
        general: section(&m, "general"),
        explorer: section(&m, "explorer"),
        writing: section(&m, "writing"),
    }
}

/// The sections of the stored file that are not valid, by the name they have in `settings.json`. Those sections
/// run on their defaults. `["json"]` when the file is not valid JSON at all.
pub fn issues(dir: &Path) -> Vec<String> {
    let text = match read_stored(&path_of(dir)) {
        Ok(Stored::Text(t)) => t,
        Ok(Stored::NotUtf8) => return vec!["json".into()],
        _ => return Vec::new(),
    };
    let Ok(raw) = serde_json::from_str::<Value>(&text) else { return vec!["json".into()] };
    if !raw.is_object() {
        return vec!["json".into()];
    }
    let mut raw = raw;
    migrate(&mut raw);
    let m = merged_over_defaults(&raw);
    fn bad<T: serde::de::DeserializeOwned>(m: &Value, key: &str, out: &mut Vec<String>) {
        if let Some(v) = m.get(key) {
            if serde_json::from_value::<T>(v.clone()).is_err() {
                out.push(key.to_string());
            }
        }
    }
    let mut out = Vec::new();
    bad::<ThemeSettings>(&m, "theme", &mut out);
    bad::<EditorSettings>(&m, "editor", &mut out);
    bad::<UiSettings>(&m, "ui", &mut out);
    bad::<FileSettings>(&m, "files", &mut out);
    bad::<SuggestionSettings>(&m, "suggestions", &mut out);
    bad::<PreviewSettings>(&m, "preview", &mut out);
    bad::<AppearanceSettings>(&m, "appearance", &mut out);
    bad::<KeySettings>(&m, "keys", &mut out);
    bad::<AiSettings>(&m, "ai", &mut out);
    bad::<UpdateSettings>(&m, "updates", &mut out);
    bad::<GeneralSettings>(&m, "general", &mut out);
    bad::<ExplorerSettings>(&m, "explorer", &mut out);
    bad::<WritingSettings>(&m, "writing", &mut out);
    if !out.contains(&"ai".to_string()) && (crate::ai::profiles::has_invalid(m.pointer("/ai/profiles")) || crate::ai::profiles::has_invalid_origins(m.pointer("/ai/acknowledged"))) {
        out.push("ai".into());
    }
    out
}

fn path_of(dir: &Path) -> std::path::PathBuf {
    dir.join("settings.json")
}

fn write_atomic(dir: &Path, raw: &Value) -> Result<(), SettingsError> {
    std::fs::create_dir_all(dir)?;
    crate::doc::io::atomic_write(&path_of(dir), serde_json::to_string_pretty(raw)?.as_bytes())?;
    Ok(())
}

enum Stored {
    Missing,
    Text(String),
    /// Bytes that are not UTF-8 (an ANSI save by another editor): treated like corrupt JSON (T3).
    NotUtf8,
}

/// The stored file's text, a leading UTF-8 byte order mark dropped (F6: Notepad may add one).
fn read_stored(path: &Path) -> std::io::Result<Stored> {
    let bytes = match std::fs::read(path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Stored::Missing),
        Err(e) => return Err(e),
    };
    let body = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF][..]).unwrap_or(&bytes);
    Ok(match String::from_utf8(body.to_vec()) {
        Ok(t) => Stored::Text(t),
        Err(_) => Stored::NotUtf8,
    })
}

/// Load the raw stored value: handles missing file, corrupt JSON or non-UTF-8 bytes (backed up) and migration.
fn load_raw(dir: &Path) -> Result<Value, SettingsError> {
    let path = path_of(dir);
    let text = match read_stored(&path)? {
        Stored::Text(t) => t,
        Stored::NotUtf8 => String::new(),
        Stored::Missing => {
            let raw = defaults_value();
            write_atomic(dir, &raw)?;
            return Ok(raw);
        }
    };
    match serde_json::from_str::<Value>(&text) {
        Ok(mut raw) if raw.is_object() => {
            if migrate(&mut raw) {
                write_atomic(dir, &raw)?;
            }
            Ok(raw)
        }
        _ => {
            let bad = dir.join("settings.bad.json");
            let _ = std::fs::remove_file(&bad);
            std::fs::rename(&path, &bad)?;
            let raw = defaults_value();
            write_atomic(dir, &raw)?;
            Ok(raw)
        }
    }
}

pub fn load(dir: &Path) -> Result<Settings, SettingsError> {
    Ok(typed(&load_raw(dir)?))
}

/// The stored file as raw JSON (unknown keys and invalid profiles included).
pub fn raw(dir: &Path) -> Result<Value, SettingsError> {
    load_raw(dir)
}

pub fn set(dir: &Path, patch: Value) -> Result<Settings, SettingsError> {
    if let Some(items) = patch.pointer("/ai/profiles") {
        crate::ai::profiles::check_patch(items).map_err(SettingsError::State)?;
    }
    if let Some(items) = patch.pointer("/ai/acknowledged") {
        crate::ai::profiles::check_origins_patch(items).map_err(SettingsError::State)?;
    }
    set_trusted(dir, patch)
}

/// `set` without the check of `ai.profiles` in the patch: for the AI commands, which validate the profile they
/// change and pass the others through exactly as stored.
pub fn set_trusted(dir: &Path, patch: Value) -> Result<Settings, SettingsError> {
    if !patch.is_object() {
        return Err(SettingsError::State("settings patch must be a JSON object".into()));
    }
    let mut raw = load_raw(dir)?;
    deep_merge(&mut raw, &patch);
    // Strict validation: reject the whole patch (nothing written) if the result is not a valid Settings.
    let strict: Settings = serde_json::from_value(merged_over_defaults(&raw))?;
    write_atomic(dir, &raw)?;
    Ok(strict)
}

pub struct SettingsState {
    pub dir: std::path::PathBuf,
    pub lock: std::sync::Mutex<()>,
    /// Bumped by every write made through a command; caches of parsed settings use it to know they are stale.
    pub generation: std::sync::atomic::AtomicU64,
}

#[tauri::command]
pub fn settings_get(state: tauri::State<'_, SettingsState>) -> Result<Settings, SettingsError> {
    let _g = state.lock.lock().map_err(|_| SettingsError::State("settings lock poisoned".into()))?;
    load(&state.dir)
}

/// Where `settings.json` lives (the Advanced page opens it as a document).
#[tauri::command]
pub fn settings_path(state: tauri::State<'_, SettingsState>, grants: tauri::State<'_, crate::grants::Grants>) -> Result<String, SettingsError> {
    let _g = state.lock.lock().map_err(|_| SettingsError::State("settings lock poisoned".into()))?;
    // Written with its defaults when it does not exist yet, so the document opens.
    load_raw(&state.dir)?;
    // The settings file is a Rust-side origin: Advanced opens it as a document (R131).
    grants.grant_file(&path_of(&state.dir));
    Ok(path_of(&state.dir).to_string_lossy().into_owned())
}

/// The sections of `settings.json` that are not valid (see `issues`); reads the file and changes nothing.
#[tauri::command]
pub fn settings_issues(state: tauri::State<'_, SettingsState>) -> Result<Vec<String>, SettingsError> {
    let _g = state.lock.lock().map_err(|_| SettingsError::State("settings lock poisoned".into()))?;
    Ok(issues(&state.dir))
}

#[tauri::command]
pub fn settings_set(state: tauri::State<'_, SettingsState>, patch: Value) -> Result<Settings, SettingsError> {
    let _g = state.lock.lock().map_err(|_| SettingsError::State("settings lock poisoned".into()))?;
    let r = set(&state.dir, patch);
    state.generation.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    r
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn write(dir: &Path, v: &str) {
        std::fs::write(dir.join("settings.json"), v).unwrap();
    }
    fn read(dir: &Path) -> Value {
        serde_json::from_str(&std::fs::read_to_string(dir.join("settings.json")).unwrap()).unwrap()
    }

    #[test]
    fn the_image_name_pattern_defaults_to_the_a10_pattern_and_is_kept() {
        assert_eq!(Settings::default().files.image_name, "<doc-name>-<yyyyMMdd-HHmmss>.png");
        let d = tempfile::tempdir().unwrap();
        set(d.path(), json!({ "files": { "imageName": "shot-<HHmmss>" } })).unwrap();
        assert_eq!(load(d.path()).unwrap().files.image_name, "shot-<HHmmss>");
    }

    #[test]
    fn missing_file_yields_defaults() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(load(d.path()).unwrap(), Settings::default());
    }

    #[test]
    fn corrupt_json_is_backed_up_and_defaults_load() {
        let d = tempfile::tempdir().unwrap();
        write(d.path(), "{ not json");
        assert_eq!(load(d.path()).unwrap(), Settings::default());
        assert_eq!(std::fs::read_to_string(d.path().join("settings.bad.json")).unwrap(), "{ not json");
        assert_eq!(read(d.path())["version"], 1);
    }

    /// F6: Notepad and other editors may save with a UTF-8 byte order mark: the file is still valid settings.
    #[test]
    fn a_byte_order_mark_is_accepted_and_nothing_is_reset() {
        let d = tempfile::tempdir().unwrap();
        let mut bytes = vec![0xEF, 0xBB, 0xBF];
        bytes.extend_from_slice(br#"{"version":1,"editor":{"fontSize":20}}"#);
        std::fs::write(d.path().join("settings.json"), &bytes).unwrap();
        assert_eq!(load(d.path()).unwrap().editor.font_size, 20.0);
        assert!(!d.path().join("settings.bad.json").exists());
        assert!(issues(d.path()).is_empty());
        set(d.path(), json!({ "editor": { "lineNumbers": true } })).unwrap();
        assert_eq!(read(d.path())["editor"]["fontSize"], 20);
    }

    /// T3: a file saved in an ANSI code page is not UTF-8: it is backed up like corrupt JSON (its bytes kept), not
    /// an error on every load and every set.
    #[test]
    fn a_file_that_is_not_utf8_is_backed_up_not_an_error_forever() {
        let d = tempfile::tempdir().unwrap();
        let bytes = b"{\"version\":1,\"theme\":{\"id\":\"caf\xe9\"}}".to_vec();
        std::fs::write(d.path().join("settings.json"), &bytes).unwrap();
        assert_eq!(issues(d.path()), vec!["json".to_string()]);
        assert_eq!(load(d.path()).unwrap(), Settings::default());
        assert_eq!(std::fs::read(d.path().join("settings.bad.json")).unwrap(), bytes);
        set(d.path(), json!({ "editor": { "lineNumbers": true } })).unwrap();
    }

    #[test]
    fn corrupt_backup_overwrites_older_backup() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("settings.bad.json"), "old").unwrap();
        write(d.path(), "garbage");
        load(d.path()).unwrap();
        assert_eq!(std::fs::read_to_string(d.path().join("settings.bad.json")).unwrap(), "garbage");
    }

    #[test]
    fn version_0_migrates_to_1_and_is_written_back() {
        let d = tempfile::tempdir().unwrap();
        write(d.path(), r#"{"theme":"dawn","extra":true}"#);
        let s = load(d.path()).unwrap();
        assert_eq!(s.version, 1);
        assert_eq!(s.theme.id, "dawn");
        assert!(!s.theme.follow_system);
        let on_disk = read(d.path());
        assert_eq!(on_disk["version"], 1);
        assert_eq!(on_disk["theme"], json!({"id":"dawn","followSystem":false}));
        assert_eq!(on_disk["extra"], true);
    }

    #[test]
    fn patch_merges_deeply() {
        let d = tempfile::tempdir().unwrap();
        let s = set(d.path(), json!({"editor":{"fontSize":20}})).unwrap();
        assert_eq!(s.editor.font_size, 20.0);
        assert_eq!(s.editor.line_height, 1.65);
        assert_eq!(s.theme, ThemeSettings::default());
        assert_eq!(load(d.path()).unwrap().editor.font_size, 20.0);
    }

    #[test]
    fn unknown_keys_preserved_at_depth() {
        let d = tempfile::tempdir().unwrap();
        write(d.path(), r#"{"version":1,"top":1,"editor":{"future":{"a":[1,2]},"fontSize":18}}"#);
        set(d.path(), json!({"editor":{"lineNumbers":true}})).unwrap();
        let raw = read(d.path());
        assert_eq!(raw["top"], 1);
        assert_eq!(raw["editor"]["future"], json!({"a":[1,2]}));
        assert_eq!(raw["editor"]["fontSize"], 18);
        assert_eq!(raw["editor"]["lineNumbers"], true);
    }

    #[test]
    fn null_in_patch_resets_to_default() {
        let d = tempfile::tempdir().unwrap();
        set(d.path(), json!({"editor":{"fontSize":30}})).unwrap();
        let s = set(d.path(), json!({"editor":{"fontSize":null}})).unwrap();
        assert_eq!(s.editor.font_size, 16.0);
        assert!(read(d.path())["editor"].get("fontSize").is_none());
    }

    #[test]
    fn invalid_values_fall_back_to_defaults() {
        let d = tempfile::tempdir().unwrap();
        write(d.path(), r#"{"version":1,"ui":{"ribbonMode":"bogus"}}"#);
        assert_eq!(load(d.path()).unwrap(), Settings::default());
    }

    #[test]
    fn invalid_section_falls_back_but_other_sections_kept() {
        let d = tempfile::tempdir().unwrap();
        let text = r#"{"version":1,"ui":{"ribbonMode":"bogus"},"editor":{"fontSize":22},"theme":{"id":"dawn"}}"#;
        write(d.path(), text);
        let s = load(d.path()).unwrap();
        assert_eq!(s.ui, UiSettings::default());
        assert_eq!(s.editor.font_size, 22.0);
        assert_eq!(s.theme.id, "dawn");
        assert_eq!(std::fs::read_to_string(d.path().join("settings.json")).unwrap(), text);
    }

    #[test]
    fn set_with_invalid_value_errors_and_file_unchanged() {
        let d = tempfile::tempdir().unwrap();
        set(d.path(), json!({"editor":{"fontSize":20}})).unwrap();
        let before = std::fs::read_to_string(d.path().join("settings.json")).unwrap();
        assert!(set(d.path(), json!({"editor":{"fontSize":"x"}})).is_err());
        assert!(set(d.path(), json!({"theme":"dawn"})).is_err());
        assert!(set(d.path(), json!({"ui":{"ribbonMode":"bogus"}})).is_err());
        assert_eq!(std::fs::read_to_string(d.path().join("settings.json")).unwrap(), before);
    }

    #[test]
    fn set_with_non_object_patch_errors_and_file_unchanged() {
        let d = tempfile::tempdir().unwrap();
        set(d.path(), json!({"editor":{"fontSize":20}})).unwrap();
        let before = std::fs::read_to_string(d.path().join("settings.json")).unwrap();
        for p in [json!(5), json!([]), Value::Null] {
            assert!(set(d.path(), p).is_err());
        }
        assert_eq!(std::fs::read_to_string(d.path().join("settings.json")).unwrap(), before);
    }

    /// 1.1.0 only adds: a file 1.0.0 wrote loads with what it had and the new settings at their defaults.
    #[test]
    fn a_one_oh_file_loads_unchanged_and_the_new_settings_validate() {
        let old = json!({ "version": 1, "editor": { "fontSize": 18.0 }, "preview": { "font": "serif", "remoteImages": false }, "ui": { "sidebar": { "open": true, "panel": "outline" } }, "files": { "autosave": "afterDelay" } });
        let s = typed(&old);
        assert_eq!((s.editor.font_size, s.editor.font), (18.0, EditorFont::Mono));
        assert_eq!((s.preview.font, s.preview.remote_images, s.preview.font_size, s.preview.width), (PreviewFont::Serif, false, 17.0, PageWidth::Normal));
        assert_eq!((s.ui.sidebar.open, s.ui.sidebar.width, s.ui.sidebar.side), (true, 240.0, Side::Left));
        assert_eq!((s.files.autosave, s.general.on_start, s.general.open_in), (Autosave::AfterDelay, OnStart::Session, OpenIn::Markdown));
        let dir = tempfile::tempdir().unwrap();
        for bad in [json!({ "preview": { "width": "huge" } }), json!({ "editor": { "font": "comic" } }), json!({ "general": { "onStart": 1 } }), json!({ "appearance": { "density": "tiny" } }), json!({ "writing": { "quickParts": [{ "name": "x" }] } })] {
            assert!(set(dir.path(), bad.clone()).is_err(), "{bad}");
        }
        let s = set(dir.path(), json!({ "writing": { "goals": { "C:/a.md": 500 }, "quickParts": [{ "name": "Sign-off", "text": "Kind regards" }] }, "explorer": { "sort": "newest", "favourites": ["C:/a.md"] } })).unwrap();
        assert_eq!((s.writing.goals["C:/a.md"], s.writing.quick_parts[0].name.as_str(), s.explorer.sort), (500, "Sign-off", ExplorerSort::Newest));
    }

    #[test]
    fn preview_font_defaults_to_sans_and_accepts_serif() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(load(d.path()).unwrap().preview.font, PreviewFont::Sans);
        assert_eq!(set(d.path(), json!({"preview":{"font":"serif"}})).unwrap().preview.font, PreviewFont::Serif);
        assert!(set(d.path(), json!({"preview":{"font":"comic"}})).is_err());
    }

    #[test]
    fn theme_pair_is_additive_and_defaults_to_dusk_and_dawn() {
        let d = tempfile::tempdir().unwrap();
        // A file from before the pair existed gets it from the defaults, and keeps what it had.
        write(d.path(), r#"{"version":1,"theme":{"id":"dawn","followSystem":false}}"#);
        let s = load(d.path()).unwrap();
        assert_eq!((s.theme.id.as_str(), s.theme.follow_system), ("dawn", false));
        assert_eq!((s.theme.dark.as_str(), s.theme.light.as_str()), ("dusk", "dawn"));
        let s = set(d.path(), json!({"theme":{"dark":"graphite","light":"linen"}})).unwrap();
        assert_eq!((s.theme.id.as_str(), s.theme.dark.as_str(), s.theme.light.as_str()), ("dawn", "graphite", "linen"));
        assert!(set(d.path(), json!({"theme":{"dark":3}})).is_err());
    }

    #[test]
    fn qat_and_mica_have_defaults_and_validate_strictly() {
        let d = tempfile::tempdir().unwrap();
        let s = load(d.path()).unwrap();
        assert_eq!(s.ui.qat, ["file.save", "edit.undo", "edit.redo"]);
        assert!(s.appearance.mica);
        let s = set(d.path(), json!({"ui":{"qat":["file.save"]},"appearance":{"mica":false}})).unwrap();
        assert_eq!(s.ui.qat, ["file.save"]);
        assert!(!s.appearance.mica);
        assert!(set(d.path(), json!({"ui":{"qat":"file.save"}})).is_err());
        assert!(set(d.path(), json!({"appearance":{"mica":"yes"}})).is_err());
        assert!(s.appearance.snap_hover);
        let s = set(d.path(), json!({"appearance":{"snapHover":false}})).unwrap();
        assert!(!s.appearance.snap_hover);
        assert!(set(d.path(), json!({"appearance":{"snapHover":1}})).is_err());
    }

    #[test]
    fn view_and_hint_settings_default_and_validate() {
        let d = tempfile::tempdir().unwrap();
        let s = load(d.path()).unwrap();
        assert!(!s.editor.syntax_marks && !s.editor.focus_mode && !s.editor.typewriter);
        assert!(s.suggestions.spelling);
        assert!(s.ui.hints_seen.is_empty());
        let s = set(d.path(), json!({"editor":{"focusMode":true,"typewriter":true,"syntaxMarks":true},"suggestions":{"spelling":false},"ui":{"hintsSeen":["nonPortable"]}})).unwrap();
        assert!(s.editor.focus_mode && s.editor.typewriter && s.editor.syntax_marks);
        assert!(!s.suggestions.spelling);
        assert_eq!(s.ui.hints_seen, vec!["nonPortable".to_string()]);
        assert!(set(d.path(), json!({"editor":{"focusMode":"yes"}})).is_err());
        assert!(set(d.path(), json!({"ui":{"hintsSeen":"x"}})).is_err());
    }

    #[test]
    fn suggestion_rules_and_kinds_default_on_and_validate() {
        let d = tempfile::tempdir().unwrap();
        let s = load(d.path()).unwrap();
        assert!(s.suggestions.disabled_rules.is_empty());
        assert_eq!(s.suggestions.kinds, SuggestionKinds { spelling: true, style: true, hygiene: true, completions: true, ai: true });
        let s = set(d.path(), json!({"suggestions":{"disabledRules":["hygiene.trailing-spaces"],"kinds":{"style":false}}})).unwrap();
        assert_eq!(s.suggestions.disabled_rules, ["hygiene.trailing-spaces"]);
        assert!(!s.suggestions.kinds.style && s.suggestions.kinds.hygiene);
        assert_eq!(s.suggestions.intensity, Intensity::Quiet);
        assert!(set(d.path(), json!({"suggestions":{"disabledRules":"x"}})).is_err());
        assert!(set(d.path(), json!({"suggestions":{"kinds":{"ai":"no"}}})).is_err());
        let s = set(d.path(), json!({"ui":{"sidebar":{"open":true,"panel":"review"}}})).unwrap();
        assert_eq!(s.ui.sidebar.panel, SidebarPanel::Review);
    }

    #[test]
    fn the_spelling_language_is_auto_or_a_language_tag() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(load(d.path()).unwrap().suggestions.spelling_language.as_str(), "auto");
        for ok in ["en-US", "de", "fr-CA", "zh-Hans-CN", "auto", "es-419"] {
            let s = set(d.path(), json!({"suggestions":{"spellingLanguage":ok}})).unwrap();
            assert_eq!(s.suggestions.spelling_language.as_str(), ok);
        }
        assert_eq!(read(d.path())["suggestions"]["spellingLanguage"], "es-419");
        for bad in ["", "english", "en_US", "e", "en-", "-US", "123", "en-US-toolongpart", "en US", "Auto"] {
            assert!(set(d.path(), json!({"suggestions":{"spellingLanguage":bad}})).is_err(), "{bad:?} was accepted");
        }
        assert!(set(d.path(), json!({"suggestions":{"spellingLanguage":5}})).is_err());
        // Nothing invalid was written.
        assert_eq!(read(d.path())["suggestions"]["spellingLanguage"], "es-419");
    }

    #[test]
    fn remote_images_default_on_and_validate() {
        let d = tempfile::tempdir().unwrap();
        assert!(load(d.path()).unwrap().preview.remote_images);
        let s = set(d.path(), json!({"preview":{"remoteImages":false}})).unwrap();
        assert!(!s.preview.remote_images);
        assert_eq!(s.preview.font, PreviewFont::Sans);
        assert!(set(d.path(), json!({"preview":{"remoteImages":"no"}})).is_err());
    }

    #[test]
    fn key_overrides_store_chords_and_null_removes_one() {
        let d = tempfile::tempdir().unwrap();
        assert!(load(d.path()).unwrap().keys.overrides.is_empty());
        let s = set(d.path(), json!({"keys":{"overrides":{"file.save":["Mod-Alt-s"],"edit.undo":[]}}})).unwrap();
        assert_eq!(s.keys.overrides["file.save"], ["Mod-Alt-s"]);
        assert!(s.keys.overrides["edit.undo"].is_empty());
        let s = set(d.path(), json!({"keys":{"overrides":{"file.save":null}}})).unwrap();
        assert!(!s.keys.overrides.contains_key("file.save"));
        assert!(s.keys.overrides.contains_key("edit.undo"));
        assert!(set(d.path(), json!({"keys":{"overrides":{"file.save":"Mod-s"}}})).is_err());
    }

    #[test]
    fn ai_assignments_default_to_none_and_validate() {
        let d = tempfile::tempdir().unwrap();
        let s = load(d.path()).unwrap();
        assert!(s.ai.quick_profile.is_none() && s.ai.quality_profile.is_none() && s.ai.profiles.is_empty());
        let s = set(d.path(), json!({"ai":{"quickProfile":"p1","qualityProfile":"work_2-b"}})).unwrap();
        assert_eq!(s.ai.quick_profile.unwrap().as_str(), "p1");
        assert_eq!(read(d.path())["ai"]["qualityProfile"], "work_2-b");
        for bad in [json!(5), json!(""), json!("has space"), json!("../x"), json!("a".repeat(65)), json!(["p"])] {
            assert!(set(d.path(), json!({"ai":{"quickProfile":bad.clone()}})).is_err(), "{bad} was accepted");
        }
        assert!(set(d.path(), json!({"ai":{"profiles":"x"}})).is_err());
        assert!(set(d.path(), json!({"ai":{"profiles":[{"id":"p"}]}})).is_err());
        // The earlier good values survive the refused writes; null clears one.
        assert_eq!(read(d.path())["ai"]["quickProfile"], "p1");
        let s = set(d.path(), json!({"ai":{"quickProfile":null}})).unwrap();
        assert!(s.ai.quick_profile.is_none() && s.ai.quality_profile.is_some());
    }

    #[test]
    fn ai_acknowledged_origins_validate_and_default_to_none() {
        let d = tempfile::tempdir().unwrap();
        assert!(load(d.path()).unwrap().ai.acknowledged.is_empty());
        let s = set(d.path(), json!({"ai":{"acknowledged":["https://api.anthropic.com","http://localhost:11434"]}})).unwrap();
        assert_eq!(s.ai.acknowledged, ["https://api.anthropic.com", "http://localhost:11434"]);
        for bad in [json!("x"), json!([5]), json!(["ftp://a.com"]), json!(["https://a.com/v1"]), json!(["https://u:p@a.com"]), json!(["a.com"]), json!([""]), json!(["https://a.com?x=1"]), json!(["HTTPS://A.COM"])] {
            assert!(set(d.path(), json!({"ai":{"acknowledged":bad.clone()}})).is_err(), "{bad} was accepted");
        }
        // The refused writes left the good list in place; an empty list revokes everything.
        assert_eq!(read(d.path())["ai"]["acknowledged"].as_array().unwrap().len(), 2);
        assert!(set(d.path(), json!({"ai":{"acknowledged":[]}})).unwrap().ai.acknowledged.is_empty());
    }

    #[test]
    fn a_hand_edited_bad_origin_is_named_and_left_out_but_the_rest_loads() {
        let d = tempfile::tempdir().unwrap();
        write(d.path(), r#"{"version":1,"ai":{"quickProfile":"p1","acknowledged":["https://a.com","nonsense","https://a.com"]}}"#);
        assert_eq!(issues(d.path()), ["ai"]);
        let s = load(d.path()).unwrap();
        assert_eq!(s.ai.acknowledged, ["https://a.com"]);
        assert_eq!(s.ai.quick_profile.unwrap().as_str(), "p1");
    }

    #[test]
    fn the_assist_sidebar_panel_is_accepted() {
        let d = tempfile::tempdir().unwrap();
        let s = set(d.path(), json!({"ui":{"sidebar":{"open":true,"panel":"assist"}}})).unwrap();
        assert_eq!(s.ui.sidebar.panel, SidebarPanel::Assist);
    }

    #[test]
    fn issues_names_invalid_sections_and_leaves_the_file_alone() {
        let d = tempfile::tempdir().unwrap();
        assert!(issues(d.path()).is_empty());
        let text = r#"{"version":1,"ui":{"ribbonMode":"bogus"},"editor":{"fontSize":"big"},"theme":{"id":"dawn"}}"#;
        write(d.path(), text);
        assert_eq!(issues(d.path()), ["editor", "ui"]);
        assert_eq!(std::fs::read_to_string(d.path().join("settings.json")).unwrap(), text);
        write(d.path(), "{ nope");
        assert_eq!(issues(d.path()), ["json"]);
        assert_eq!(std::fs::read_to_string(d.path().join("settings.json")).unwrap(), "{ nope");
    }
}
