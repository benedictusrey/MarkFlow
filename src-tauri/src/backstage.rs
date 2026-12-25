//! What the File backstage asks the backend for: a file's details, the user's templates, and About.
use crate::error::DocError;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

fn ms(t: std::io::Result<SystemTime>) -> Option<u64> {
    t.ok().and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    pub size: u64,
    /// Milliseconds since the Unix epoch; absent where the file system does not keep it.
    pub created: Option<u64>,
    pub modified: Option<u64>,
}

pub fn file_info(path: &Path) -> Result<FileInfo, DocError> {
    let meta = std::fs::metadata(path).map_err(crate::doc::io::map_io)?;
    Ok(FileInfo { size: meta.len(), created: ms(meta.created()), modified: ms(meta.modified()) })
}

#[tauri::command]
pub fn doc_info(path: PathBuf, grants: tauri::State<'_, crate::grants::Grants>) -> Result<FileInfo, DocError> {
    grants.check(&path)?;
    file_info(&path)
}

pub struct TemplatesState {
    pub dir: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Template {
    /// The file name without its extension.
    pub name: String,
    pub path: PathBuf,
}

/// The `.md` files in `dir`, by name; a missing folder is an empty list.
pub fn list_templates(dir: &Path) -> Vec<Template> {
    let mut out: Vec<Template> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let path = e.path();
            if !path.is_file() || path.extension()?.to_str()?.to_lowercase() != "md" {
                return None;
            }
            Some(Template { name: path.file_stem()?.to_string_lossy().into_owned(), path })
        })
        .collect();
    out.sort_by_key(|t| t.name.to_lowercase());
    out
}

#[tauri::command]
pub fn templates_list(state: tauri::State<'_, TemplatesState>, grants: tauri::State<'_, crate::grants::Grants>) -> Vec<Template> {
    let list = list_templates(&state.dir);
    // The template files are a Rust-side origin: New from template opens them (R131).
    for t in &list {
        grants.grant_file(&t.path);
    }
    list
}

/// Open the templates folder (made first if it is missing) in Explorer. This is the only folder the front end can
/// open this way.
#[tauri::command]
pub fn templates_open_folder(app: crate::host::AppHandle, state: tauri::State<'_, TemplatesState>) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    std::fs::create_dir_all(&state.dir).map_err(|e| e.to_string())?;
    app.opener().open_path(state.dir.to_string_lossy().into_owned(), None::<&str>).map_err(|e| e.to_string())
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AboutInfo {
    pub webview: String,
    pub os: String,
}

/// "Windows 11 23H2 (build 22631.3593)" from the registry; falls back to the build number alone.
fn os_version() -> String {
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_DWORD, RRF_RT_REG_SZ};
        const KEY: &str = "SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\0";
        fn wide(s: &str) -> Vec<u16> {
            s.encode_utf16().collect()
        }
        fn text(name: &str) -> Option<String> {
            let key = wide(KEY);
            let name = wide(&format!("{name}\0"));
            let mut buf = [0u16; 128];
            let mut size = (buf.len() * 2) as u32;
            // SAFETY: names are NUL-terminated; `buf` and `size` describe the same writable buffer.
            let status = unsafe { RegGetValueW(HKEY_LOCAL_MACHINE, key.as_ptr(), name.as_ptr(), RRF_RT_REG_SZ, std::ptr::null_mut(), buf.as_mut_ptr() as *mut _, &mut size) };
            if status != 0 {
                return None;
            }
            let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
            Some(String::from_utf16_lossy(&buf[..len]))
        }
        fn number(name: &str) -> Option<u32> {
            let key = wide(KEY);
            let name = wide(&format!("{name}\0"));
            let mut value: u32 = 0;
            let mut size = 4u32;
            // SAFETY: as above, with a 4-byte DWORD.
            let status = unsafe { RegGetValueW(HKEY_LOCAL_MACHINE, key.as_ptr(), name.as_ptr(), RRF_RT_REG_DWORD, std::ptr::null_mut(), &mut value as *mut u32 as *mut _, &mut size) };
            (status == 0).then_some(value)
        }
        let build = crate::platform::chrome::windows_build();
        if build > 0 {
            let family = if build >= crate::platform::chrome::WINDOWS_11_BUILD { "Windows 11" } else { "Windows 10" };
            return describe_os(family, text("DisplayVersion").as_deref(), build, number("UBR"));
        }
    }
    format!("{} {}", std::env::consts::OS, std::env::consts::ARCH)
}

pub fn describe_os(family: &str, version: Option<&str>, build: u32, revision: Option<u32>) -> String {
    let build = match revision {
        Some(r) => format!("{build}.{r}"),
        None => build.to_string(),
    };
    match version.filter(|v| !v.is_empty()) {
        Some(v) => format!("{family} {v} (build {build})"),
        None => format!("{family} (build {build})"),
    }
}

#[tauri::command]
pub fn about_info() -> AboutInfo {
    AboutInfo { webview: webview_version().unwrap_or_else(|| "unknown".into()), os: os_version() }
}

fn webview_version() -> Option<String> {
    #[cfg(feature = "headless")]
    return std::env::var("MARKFLOW_CHROMIUM").ok(); // Set by the Electron shell.
    #[cfg(not(feature = "headless"))]
    tauri::webview_version().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_info_reports_size_and_times() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.md");
        std::fs::write(&p, "hello").unwrap();
        let i = file_info(&p).unwrap();
        assert_eq!(i.size, 5);
        assert!(i.modified.unwrap() > 0);
        assert!(matches!(file_info(&d.path().join("none.md")), Err(DocError::NotFound)));
    }

    #[test]
    fn templates_are_the_markdown_files_sorted_by_name() {
        let d = tempfile::tempdir().unwrap();
        assert!(list_templates(&d.path().join("missing")).is_empty());
        std::fs::write(d.path().join("Zeta.md"), "z").unwrap();
        std::fs::write(d.path().join("alpha.MD"), "a").unwrap();
        std::fs::write(d.path().join("notes.txt"), "n").unwrap();
        std::fs::create_dir(d.path().join("sub.md")).unwrap();
        let names: Vec<String> = list_templates(d.path()).into_iter().map(|t| t.name).collect();
        assert_eq!(names, ["alpha", "Zeta"]);
    }

    #[test]
    fn os_description_names_family_version_and_build() {
        assert_eq!(describe_os("Windows 11", Some("23H2"), 22631, Some(3593)), "Windows 11 23H2 (build 22631.3593)");
        assert_eq!(describe_os("Windows 10", None, 19045, None), "Windows 10 (build 19045)");
    }
}
