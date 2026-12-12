//! User themes: `<data>/themes/<slug>.markflow-theme.json`, each `{ "format": "markflow-theme", "version": 1, "theme": {..} }`.
//! A theme is only colours, so a file is checked hard on its way in and out: the right shape, every token present and
//! no other, every value a plain CSS value. Files over 1 MB are never read.
use crate::doc::io::atomic_write;
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};

pub const MAX_BYTES: u64 = 1024 * 1024;
pub const FORMAT: &str = "markflow-theme";
pub const VERSION: u64 = 1;
const SUFFIX: &str = ".markflow-theme.json";
/// More than this many theme files are not listed (a folder full of something else).
const MAX_THEMES: usize = 500;

/// The token names of `src/lib/theme/schema.ts` (a test keeps them equal).
pub const UI_TOKENS: &[&str] = &[
    "--bg-editor", "--bg-chrome", "--bg-panel", "--bg-elevated", "--border-subtle", "--border-control", "--text-primary", "--text-muted", "--accent",
    "--text-on-accent", "--signal-teal", "--signal-coral", "--signal-amber", "--brand-violet", "--signal-teal-ink", "--signal-coral-ink",
    "--signal-amber-ink", "--brand-violet-ink", "--close-hover-bg", "--close-hover-text", "--shadow-popover", "--shadow-raised", "--scrim", "--selection",
];
pub const MD_TOKENS: &[&str] = &[
    "--md-heading", "--md-link", "--md-mark", "--md-code-bg", "--md-quote-bar", "--syntax-keyword", "--syntax-string", "--syntax-number",
    "--syntax-comment", "--syntax-function", "--syntax-type", "--syntax-property", "--syntax-punctuation", "--syntax-invalid",
];
pub const PROSE_TOKENS: &[&str] = &["--prose-link", "--prose-quote-bar", "--prose-code-bg", "--prose-table-rule"];

/// A theme as the list gives it back: `id` is `user:<slug>`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UserTheme {
    pub id: String,
    pub def: Value,
}

pub struct ThemesState {
    pub dir: PathBuf,
    pub lock: std::sync::Mutex<()>,
}

/// The id part for a name: lower case letters and digits, single dashes between, at most 48 characters; `theme` if none are left.
pub fn slug_of(name: &str) -> String {
    let mut slug = String::new();
    for c in name.to_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            slug.push(c);
        } else if !slug.is_empty() && !slug.ends_with('-') {
            slug.push('-');
        }
    }
    slug.truncate(48);
    let slug = slug.trim_end_matches('-').to_string();
    if slug.is_empty() {
        "theme".into()
    } else {
        slug
    }
}

/// Is `s` something `slug_of` could have made (so it is a safe file name part)?
fn is_slug(s: &str) -> bool {
    !s.is_empty() && s.len() <= 48 && !s.starts_with('-') && !s.ends_with('-') && !s.contains("--") && s.chars().all(|c| c.is_ascii_digit() || c.is_ascii_lowercase() || c == '-')
}

/// A value that can be written into a rule: no way out of the declaration or the block, no url() or comment.
pub fn is_safe_value(v: &Value) -> bool {
    let Some(s) = v.as_str() else { return false };
    let n = s.chars().count();
    if n == 0 || n > 200 || s.chars().any(|c| matches!(c, ';' | '{' | '}' | '<' | '>' | '\\' | '@')) {
        return false;
    }
    let lower = s.to_lowercase();
    !(lower.contains("/*") || lower.contains("url(") || lower.contains("expression("))
}

fn section(obj: Option<&Value>, label: &str, tokens: &[&str], out: &mut Vec<String>) {
    let Some(rec) = obj.and_then(Value::as_object) else {
        out.push(format!("{label} must be an object"));
        return;
    };
    for k in tokens {
        match rec.get(*k) {
            None => out.push(format!("{label}: {k} is missing")),
            Some(v) if !is_safe_value(v) => out.push(format!("{label}: {k} is not a usable value")),
            Some(_) => {}
        }
    }
    for k in rec.keys() {
        if !tokens.contains(&k.as_str()) {
            out.push(format!("{label}: {k} is not a theme token"));
        }
    }
}

/// What is wrong with a value meant to be a theme; empty when it is one.
pub fn theme_problems(def: &Value) -> Vec<String> {
    let Some(d) = def.as_object() else { return vec!["a theme must be an object".into()] };
    let mut out = Vec::new();
    if !d.get("name").and_then(Value::as_str).is_some_and(|n| !n.trim().is_empty()) {
        out.push("name must be a non-empty string".into());
    }
    if !matches!(d.get("kind").and_then(Value::as_str), Some("dark" | "light" | "hc")) {
        out.push("kind must be dark, light or hc".into());
    }
    section(d.get("colors"), "colors", UI_TOKENS, &mut out);
    section(d.get("syntax"), "syntax", MD_TOKENS, &mut out);
    section(d.get("preview"), "preview", PROSE_TOKENS, &mut out);
    out
}

/// The theme inside the text of a theme file, or what is wrong with the file.
pub fn parse_file(text: &str) -> Result<Value, String> {
    if text.len() as u64 > MAX_BYTES {
        return Err("the file is larger than 1 MB".into());
    }
    let root: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|e| e.to_string())?;
    if root.get("format").and_then(Value::as_str) != Some(FORMAT) {
        return Err("not a MarkFlow theme file".into());
    }
    if root.get("version").and_then(Value::as_u64) != Some(VERSION) {
        return Err("unsupported theme file version".into());
    }
    let theme = root.get("theme").cloned().unwrap_or(Value::Null);
    let problems = theme_problems(&theme);
    if problems.is_empty() {
        Ok(theme)
    } else {
        Err(problems.join("; "))
    }
}

pub fn file_text(def: &Value) -> String {
    let file = serde_json::json!({ "format": FORMAT, "version": VERSION, "theme": def });
    format!("{}\n", serde_json::to_string_pretty(&file).unwrap_or_default())
}

fn theme_path(dir: &Path, slug: &str) -> PathBuf {
    dir.join(format!("{slug}{SUFFIX}"))
}

/// Every valid theme in `dir`, by name; a file that is not a valid theme is left out.
pub fn list_in(dir: &Path) -> Vec<UserTheme> {
    let mut out: Vec<UserTheme> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let path = e.path();
            let name = path.file_name()?.to_str()?.to_string();
            let slug = name.strip_suffix(SUFFIX)?;
            if !is_slug(slug) {
                return None;
            }
            let meta = std::fs::metadata(&path).ok()?;
            if !meta.is_file() || meta.len() > MAX_BYTES {
                return None;
            }
            let def = parse_file(&std::fs::read_to_string(&path).ok()?).ok()?;
            Some(UserTheme { id: format!("user:{slug}"), def })
        })
        .take(MAX_THEMES)
        .collect();
    out.sort_by_key(|t| (t.def["name"].as_str().unwrap_or("").to_lowercase(), t.id.clone()));
    out
}

/// Write `def` as `<slug>.markflow-theme.json` in `dir` (made if missing), replacing a theme of the same name; resolves to the id.
pub fn save_in(dir: &Path, def: &Value) -> Result<String, String> {
    let problems = theme_problems(def);
    if !problems.is_empty() {
        return Err(problems.join("; "));
    }
    let slug = slug_of(def["name"].as_str().unwrap_or(""));
    let text = file_text(def);
    if text.len() as u64 > MAX_BYTES {
        return Err("the theme is larger than 1 MB".into());
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    atomic_write(&theme_path(dir, &slug), text.as_bytes()).map_err(|e| e.to_string())?;
    Ok(format!("user:{slug}"))
}

/// Remove the theme with this id; a theme that is not there is fine.
pub fn delete_in(dir: &Path, id: &str) -> Result<(), String> {
    let slug = id.strip_prefix("user:").filter(|s| is_slug(s)).ok_or_else(|| "not the id of a user theme".to_string())?;
    match std::fs::remove_file(theme_path(dir, slug)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

fn is_json_file(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("json") || e.eq_ignore_ascii_case("jsonc"))
}

/// The text of a file the user picked, as long as it is a small JSON file.
pub fn read_picked(path: &Path) -> Result<String, String> {
    if !is_json_file(path) {
        return Err("not a JSON file".into());
    }
    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > MAX_BYTES {
        return Err("the file is larger than 1 MB".into());
    }
    String::from_utf8(std::fs::read(path).map_err(|e| e.to_string())?).map_err(|_| "the file is not UTF-8 text".to_string())
}

/// Write an exported theme where the user said.
pub fn write_picked(path: &Path, text: &str) -> Result<(), String> {
    if !is_json_file(path) {
        return Err("not a JSON file".into());
    }
    if text.len() as u64 > MAX_BYTES {
        return Err("the file is larger than 1 MB".into());
    }
    atomic_write(path, text.as_bytes()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn themes_list(state: tauri::State<'_, ThemesState>) -> Vec<UserTheme> {
    let _g = state.lock.lock().unwrap_or_else(|e| e.into_inner());
    list_in(&state.dir)
}

#[tauri::command]
pub fn themes_save(state: tauri::State<'_, ThemesState>, def: Value) -> Result<String, String> {
    let _g = state.lock.lock().unwrap_or_else(|e| e.into_inner());
    save_in(&state.dir, &def)
}

#[tauri::command]
pub fn themes_delete(state: tauri::State<'_, ThemesState>, id: String) -> Result<(), String> {
    let _g = state.lock.lock().unwrap_or_else(|e| e.into_inner());
    delete_in(&state.dir, &id)
}

#[tauri::command]
pub fn themes_read_file(path: PathBuf) -> Result<String, String> {
    read_picked(&path)
}

#[tauri::command]
pub fn themes_write_file(path: PathBuf, text: String) -> Result<(), String> {
    write_picked(&path, &text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn theme(name: &str) -> Value {
        let mut colors = serde_json::Map::new();
        for k in UI_TOKENS {
            colors.insert((*k).into(), json!("#112233"));
        }
        let mut syntax = serde_json::Map::new();
        for k in MD_TOKENS {
            syntax.insert((*k).into(), json!("#445566"));
        }
        let mut preview = serde_json::Map::new();
        for k in PROSE_TOKENS {
            preview.insert((*k).into(), json!("#778899"));
        }
        json!({ "name": name, "kind": "dark", "colors": colors, "syntax": syntax, "preview": preview })
    }

    #[test]
    fn slugs_are_short_and_plain() {
        assert_eq!(slug_of("My Theme!"), "my-theme");
        assert_eq!(slug_of("  --A  b--  "), "a-b");
        assert_eq!(slug_of("Ünï"), "n");
        assert_eq!(slug_of("???"), "theme");
        assert_eq!(slug_of(&"x".repeat(100)).len(), 48);
        assert_eq!(slug_of(&format!("{}-{}", "a".repeat(47), "b")), "a".repeat(47));
    }

    #[test]
    fn values_that_could_break_out_of_a_rule_are_refused() {
        for bad in ["red; } body { display: none", "a{b}", "<x>", "a\\b", "@import", "x/*y*/", "url(http://x)", "URL( x )", "expression(1)", ""] {
            assert!(!is_safe_value(&json!(bad)), "{bad}");
        }
        assert!(!is_safe_value(&json!(5)));
        assert!(!is_safe_value(&json!("x".repeat(201))));
        for good in ["#6d8bff", "#6d8bff80", "rgb(109 139 255 / 0.25)", "0 8px 24px rgb(0 0 0 / 0.28)", "0 1px 2px rgb(0 0 0 / 0.32), 0 0 0 1px rgb(255 255 255 / 0.03)"] {
            assert!(is_safe_value(&json!(good)), "{good}");
        }
    }

    #[test]
    fn a_complete_theme_has_no_problems() {
        assert_eq!(theme_problems(&theme("Ok")), Vec::<String>::new());
    }

    #[test]
    fn problems_are_named() {
        let mut t = theme("x");
        t["colors"].as_object_mut().unwrap().remove("--accent");
        assert!(theme_problems(&t).iter().any(|p| p.contains("--accent")));
        let mut t = theme("x");
        t["colors"]["--accent"] = json!("red; }");
        assert!(theme_problems(&t).iter().any(|p| p.contains("--accent")));
        let mut t = theme("x");
        t["kind"] = json!("sepia");
        assert!(theme_problems(&t).iter().any(|p| p.contains("kind")));
        let mut t = theme("x");
        t["syntax"]["--not-a-token"] = json!("#000000");
        assert!(theme_problems(&t).iter().any(|p| p.contains("--not-a-token")));
        let mut t = theme(" ");
        t["name"] = json!("  ");
        assert!(!theme_problems(&t).is_empty());
        assert!(!theme_problems(&json!(null)).is_empty());
        assert!(!theme_problems(&json!([])).is_empty());
    }

    #[test]
    fn the_token_lists_are_the_ones_the_front_end_has() {
        let src = std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("src").join("lib").join("theme").join("schema.ts")).unwrap();
        let mut names = Vec::new();
        for line in src.lines() {
            let l = line.trim();
            if l.starts_with("'--") {
                names.push(l.trim_end_matches(',').trim_matches('\'').to_string());
            } else if l.starts_with("export const PROSE_TOKENS") {
                let inner = l.split('[').nth(1).unwrap().split(']').next().unwrap();
                for part in inner.split(',') {
                    names.push(part.trim().trim_matches('\'').to_string());
                }
            }
        }
        let mut mine: Vec<String> = UI_TOKENS.iter().chain(MD_TOKENS).chain(PROSE_TOKENS).map(|s| s.to_string()).collect();
        assert_eq!(names, mine.drain(..).collect::<Vec<_>>());
    }

    #[test]
    fn a_file_round_trips() {
        let t = theme("Rose");
        let text = file_text(&t);
        assert_eq!(parse_file(&text).unwrap(), t);
        let f: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(f["format"], "markflow-theme");
        assert_eq!(f["version"], 1);
    }

    #[test]
    fn a_file_that_is_not_ours_is_refused() {
        assert!(parse_file("nope").is_err());
        assert!(parse_file("{}").is_err());
        assert!(parse_file(&json!({"format": "x", "version": 1, "theme": theme("a")}).to_string()).is_err());
        assert!(parse_file(&json!({"format": "markflow-theme", "version": 2, "theme": theme("a")}).to_string()).is_err());
        let mut t = theme("a");
        t["colors"]["--accent"] = json!("url(x)");
        assert!(parse_file(&json!({"format": "markflow-theme", "version": 1, "theme": t}).to_string()).is_err());
        assert!(parse_file(&" ".repeat(MAX_BYTES as usize + 1)).is_err());
    }

    #[test]
    fn save_list_delete() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path().join("themes");
        assert!(list_in(&dir).is_empty());
        let id = save_in(&dir, &theme("Rose Gold")).unwrap();
        assert_eq!(id, "user:rose-gold");
        assert!(dir.join("rose-gold.markflow-theme.json").is_file());
        let id2 = save_in(&dir, &theme("Alpha")).unwrap();
        let list = list_in(&dir);
        assert_eq!(list.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(), vec![id2.as_str(), id.as_str()]);
        assert_eq!(list[1].def, theme("Rose Gold"));
        // The same name replaces the theme.
        let mut changed = theme("Rose Gold");
        changed["colors"]["--accent"] = json!("#00aa88");
        assert_eq!(save_in(&dir, &changed).unwrap(), id);
        assert_eq!(list_in(&dir).len(), 2);
        assert_eq!(list_in(&dir)[1].def["colors"]["--accent"], "#00aa88");
        delete_in(&dir, &id).unwrap();
        assert_eq!(list_in(&dir).len(), 1);
        delete_in(&dir, &id).unwrap();
        assert!(!dir.join("rose-gold.markflow-theme.json").exists());
    }

    #[test]
    fn save_refuses_an_unsafe_theme_and_leaves_nothing() {
        let d = tempfile::tempdir().unwrap();
        let mut t = theme("Bad");
        t["preview"]["--prose-link"] = json!("red; } * { display: none");
        assert!(save_in(d.path(), &t).is_err());
        assert!(std::fs::read_dir(d.path()).unwrap().next().is_none());
    }

    #[test]
    fn list_leaves_out_what_is_not_a_theme() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path();
        save_in(dir, &theme("Good")).unwrap();
        std::fs::write(dir.join("junk.markflow-theme.json"), "not json").unwrap();
        std::fs::write(dir.join("other.json"), file_text(&theme("Other"))).unwrap();
        std::fs::write(dir.join("Weird Name.markflow-theme.json"), file_text(&theme("Weird"))).unwrap();
        let mut unsafe_theme = theme("Unsafe");
        unsafe_theme["colors"]["--accent"] = json!("url(x)");
        std::fs::write(dir.join("unsafe.markflow-theme.json"), json!({"format": "markflow-theme", "version": 1, "theme": unsafe_theme}).to_string()).unwrap();
        std::fs::write(dir.join("big.markflow-theme.json"), " ".repeat(MAX_BYTES as usize + 1)).unwrap();
        std::fs::create_dir(dir.join("folder.markflow-theme.json")).unwrap();
        assert_eq!(list_in(dir).iter().map(|t| t.id.as_str()).collect::<Vec<_>>(), vec!["user:good"]);
    }

    #[test]
    fn delete_only_takes_ids_of_user_themes() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path().join("themes");
        save_in(&dir, &theme("Keep")).unwrap();
        for bad in ["dusk", "user:", "user:../keep", "user:a/b", "user:a\\b", "user:UPPER", "../x", "user:keep.markflow-theme"] {
            assert!(delete_in(&dir, bad).is_err(), "{bad}");
        }
        assert_eq!(list_in(&dir).len(), 1);
    }

    #[test]
    fn picked_files_are_small_json_files() {
        let d = tempfile::tempdir().unwrap();
        let ok = d.path().join("a.markflow-theme.json");
        write_picked(&ok, "{\"a\":1}").unwrap();
        assert_eq!(read_picked(&ok).unwrap(), "{\"a\":1}");
        let jsonc = d.path().join("vs.jsonc");
        std::fs::write(&jsonc, "{}").unwrap();
        assert!(read_picked(&jsonc).is_ok());
        let other = d.path().join("a.txt");
        std::fs::write(&other, "x").unwrap();
        assert!(read_picked(&other).is_err());
        assert!(write_picked(&other, "x").is_err());
        let big = d.path().join("big.json");
        std::fs::write(&big, vec![b' '; MAX_BYTES as usize + 1]).unwrap();
        assert!(read_picked(&big).is_err());
        assert!(write_picked(&d.path().join("b.json"), &" ".repeat(MAX_BYTES as usize + 1)).is_err());
        assert!(read_picked(&d.path().join("missing.json")).is_err());
        // A byte order mark is left for the reader (VS Code themes have them).
        std::fs::write(d.path().join("bom.json"), b"\xEF\xBB\xBF{}").unwrap();
        assert!(read_picked(&d.path().join("bom.json")).unwrap().ends_with("{}"));
    }
}
