//! User themes: `<data>/themes/<slug>.markflow-theme.json`, each `{ "format": "markflow-theme", "version": 1, "theme": {..} }`.
//! A theme is only colours, so a file is checked hard on its way in and out: the right shape, every token present and
//! no other, every value from a short allowlist (colours, shadows). Files over 1 MB are never read.
//! No command here takes a path from the page: the files the user picks or names are picked in a native dialog the
//! backend opens itself, so a script in the webview cannot read or write any file it likes.
use crate::doc::io::atomic_write;
use serde::Serialize;
use serde_json::Value;
use std::io::Read;
use std::path::{Path, PathBuf};

pub const MAX_BYTES: u64 = 1024 * 1024;
pub const FORMAT: &str = "markflow-theme";
pub const VERSION: u64 = 1;
const SUFFIX: &str = ".markflow-theme.json";
/// More than this many theme files are not listed (a folder full of something else).
const MAX_THEMES: usize = 500;
/// The longest theme name.
pub const MAX_NAME: usize = 60;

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
/// The tokens that hold a shadow; every other token holds a colour.
pub const SHADOW_TOKENS: &[&str] = &["--shadow-popover", "--shadow-raised"];

/// Control characters, bidi controls, zero-width characters and the byte order mark: nothing a name or value may hold.
pub fn is_hidden_char(c: char) -> bool {
    c.is_control() || matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}')
}

/// A theme as the list gives it back: `id` is `user:<slug>`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UserTheme {
    pub id: String,
    pub def: Value,
}

/// A theme file the user picked: its name and its text.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PickedTheme {
    pub name: String,
    pub text: String,
}

pub struct ThemesState {
    pub dir: PathBuf,
    pub lock: std::sync::Mutex<()>,
}

/// FNV-1a over the bytes of the name: the same short hash the front end makes, for names with nothing to build a slug from.
pub fn name_hash(name: &str) -> String {
    let mut h: u32 = 0x811c_9dc5;
    for b in name.as_bytes() {
        h ^= u32::from(*b);
        h = h.wrapping_mul(0x0100_0193);
    }
    format!("{h:08x}")
}

fn is_reserved(slug: &str) -> bool {
    matches!(slug, "con" | "prn" | "aux" | "nul")
        || ((slug.starts_with("com") || slug.starts_with("lpt")) && slug.len() == 4 && slug.as_bytes()[3].is_ascii_digit() && slug.as_bytes()[3] != b'0')
}

/// The id part for a name: lower case letters and digits, single dashes between, at most 48 characters. A name with no
/// letters or digits to build it from gets `theme-<hash>`, and a name Windows keeps for devices gets `-theme` after it.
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
        return format!("theme-{}", name_hash(name));
    }
    if is_reserved(&slug) {
        return format!("{slug}-theme");
    }
    slug
}

/// Is `s` something `slug_of` could have made (so it is a safe file name part)?
fn is_slug(s: &str) -> bool {
    !s.is_empty() && s.len() <= 54 && !s.starts_with('-') && !s.ends_with('-') && !s.contains("--") && s.chars().all(|c| c.is_ascii_digit() || c.is_ascii_lowercase() || c == '-')
}

fn is_number(s: &str) -> bool {
    let s = s.strip_prefix('-').unwrap_or(s);
    !s.is_empty() && s.chars().filter(|c| *c == '.').count() <= 1 && s.chars().all(|c| c.is_ascii_digit() || c == '.') && s.chars().any(|c| c.is_ascii_digit())
}

/// A number with an optional unit, as a colour function takes it.
fn is_arg(s: &str) -> bool {
    let s = s.strip_suffix('%').or_else(|| s.strip_suffix("deg")).unwrap_or(s);
    is_number(s)
}

/// A colour: `#` and 3, 4, 6 or 8 hex digits, `transparent`, or `rgb()`, `rgba()`, `hsl()`, `hsla()` with numbers only.
pub fn is_colour(s: &str) -> bool {
    if let Some(hex) = s.strip_prefix('#') {
        return matches!(hex.len(), 3 | 4 | 6 | 8) && hex.chars().all(|c| c.is_ascii_hexdigit());
    }
    if s.eq_ignore_ascii_case("transparent") {
        return true;
    }
    let lower = s.to_ascii_lowercase();
    let Some(open) = lower.find('(') else { return false };
    if !matches!(&lower[..open], "rgb" | "rgba" | "hsl" | "hsla") || !lower.ends_with(')') {
        return false;
    }
    let inner = &lower[open + 1..lower.len() - 1];
    let args: Vec<&str> = inner.split(|c: char| c == ',' || c == '/' || c.is_whitespace()).filter(|a| !a.is_empty()).collect();
    (3..=4).contains(&args.len()) && args.iter().all(|a| is_arg(a))
}

fn is_length(s: &str) -> bool {
    is_number(s.strip_suffix("px").unwrap_or(s))
}

/// Split at `sep` where no bracket is open; None when the brackets do not balance.
fn split_top(s: &str, sep: impl Fn(char) -> bool) -> Option<Vec<&str>> {
    let mut parts = Vec::new();
    let mut depth = 0i32;
    let mut from = 0;
    for (i, c) in s.char_indices() {
        match c {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth < 0 {
                    return None;
                }
            }
            c if depth == 0 && sep(c) => {
                if i > from {
                    parts.push(&s[from..i]);
                }
                from = i + c.len_utf8();
            }
            _ => {}
        }
    }
    if depth != 0 {
        return None;
    }
    if from < s.len() {
        parts.push(&s[from..]);
    }
    Some(parts)
}

/// A shadow: `none`, or layers split by commas, each some lengths (2 to 4), an optional `inset` and one colour at an end.
pub fn is_shadow(s: &str) -> bool {
    if s.trim() == "none" {
        return true;
    }
    let Some(layers) = split_top(s, |c| c == ',') else { return false };
    !layers.is_empty()
        && layers.iter().all(|layer| {
            let Some(tokens) = split_top(layer, char::is_whitespace) else { return false };
            let insets = tokens.iter().filter(|t| **t == "inset").count();
            let rest: Vec<&str> = tokens.iter().copied().filter(|t| *t != "inset").collect();
            let colours: Vec<usize> = rest.iter().enumerate().filter(|(_, t)| is_colour(t)).map(|(i, _)| i).collect();
            let lengths = tokens.iter().filter(|t| is_length(t)).count();
            insets <= 1 && colours.len() == 1 && (colours[0] == 0 || colours[0] == rest.len() - 1) && (2..=4).contains(&lengths) && insets + colours.len() + lengths == tokens.len()
        })
}

/// A value for `token`: a shadow for the shadow tokens, a colour for every other, in at most 200 characters.
pub fn is_token_value(token: &str, v: &Value) -> bool {
    let Some(s) = v.as_str() else { return false };
    if s.chars().count() > 200 || s.trim() != s || s.chars().any(is_hidden_char) {
        return false;
    }
    if SHADOW_TOKENS.contains(&token) {
        is_shadow(s)
    } else {
        is_colour(s)
    }
}

fn section(obj: Option<&Value>, label: &str, tokens: &[&str], out: &mut Vec<String>) {
    let Some(rec) = obj.and_then(Value::as_object) else {
        out.push(format!("{label} must be an object"));
        return;
    };
    for k in tokens {
        match rec.get(*k) {
            None => out.push(format!("{label}: {k} is missing")),
            Some(v) if !is_token_value(k, v) => out.push(format!("{label}: {k} is not a usable value")),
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
    let name_ok = d.get("name").and_then(Value::as_str).is_some_and(|n| !n.trim().is_empty() && n.chars().count() <= MAX_NAME && !n.chars().any(is_hidden_char));
    if !name_ok {
        out.push(format!("name must be 1 to {MAX_NAME} characters without control characters"));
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
        return Err("too-large".into());
    }
    let root: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|_| "not-json".to_string())?;
    if root.get("format").and_then(Value::as_str) != Some(FORMAT) || root.get("version").and_then(Value::as_u64) != Some(VERSION) {
        return Err("not-theme".into());
    }
    let theme = root.get("theme").cloned().unwrap_or(Value::Null);
    if theme_problems(&theme).is_empty() {
        Ok(theme)
    } else {
        Err("invalid".into())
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

/// Write `def` as `<slug>.markflow-theme.json` in `dir` (made if missing); resolves to the id. A different theme already
/// there is only replaced when `replace` says so (`exists` otherwise): two names can make one slug.
pub fn save_in(dir: &Path, def: &Value, replace: bool) -> Result<String, String> {
    if !theme_problems(def).is_empty() {
        return Err("invalid".into());
    }
    let slug = slug_of(def["name"].as_str().unwrap_or(""));
    let text = file_text(def);
    if text.len() as u64 > MAX_BYTES {
        return Err("too-large".into());
    }
    let path = theme_path(dir, &slug);
    if let Ok(existing) = std::fs::read_to_string(&path) {
        match parse_file(&existing) {
            Ok(old) if &old == def => return Ok(format!("user:{slug}")),
            _ if !replace => return Err("exists".into()),
            _ => {}
        }
    }
    std::fs::create_dir_all(dir).map_err(|_| "io".to_string())?;
    atomic_write(&path, text.as_bytes()).map_err(|_| "io".to_string())?;
    Ok(format!("user:{slug}"))
}

/// Remove the theme with this id; a theme that is not there is fine.
pub fn delete_in(dir: &Path, id: &str) -> Result<(), String> {
    let slug = id.strip_prefix("user:").filter(|s| is_slug(s)).ok_or_else(|| "invalid".to_string())?;
    match std::fs::remove_file(theme_path(dir, slug)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err("io".into()),
    }
}

fn has_extension(path: &Path, allowed: &[&str]) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| allowed.iter().any(|a| e.eq_ignore_ascii_case(a)))
}

/// The text of a theme file the user picked: a small `.json` or `.jsonc` file, never more than 1 MB (checked while reading, not before).
pub fn read_theme_file(path: &Path) -> Result<String, String> {
    if !has_extension(path, &["json", "jsonc"]) {
        return Err("bad-extension".into());
    }
    let file = std::fs::File::open(path).map_err(|_| "io".to_string())?;
    if !file.metadata().map_err(|_| "io".to_string())?.is_file() {
        return Err("io".into());
    }
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1).read_to_end(&mut bytes).map_err(|_| "io".to_string())?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("too-large".into());
    }
    String::from_utf8(bytes).map_err(|_| "not-json".to_string())
}

/// Write an exported theme where the user said in the save dialog: only a `.json` name is written, nothing is added to it.
pub fn write_export(path: &Path, text: &str) -> Result<(), String> {
    if !has_extension(path, &["json"]) {
        return Err("bad-extension".into());
    }
    if text.len() as u64 > MAX_BYTES {
        return Err("too-large".into());
    }
    atomic_write(path, text.as_bytes()).map_err(|_| "io".to_string())
}

#[tauri::command]
pub fn themes_list(state: tauri::State<'_, ThemesState>) -> Vec<UserTheme> {
    let _g = state.lock.lock().unwrap_or_else(|e| e.into_inner());
    list_in(&state.dir)
}

#[tauri::command]
pub fn themes_save(state: tauri::State<'_, ThemesState>, def: Value, replace: Option<bool>) -> Result<String, String> {
    let _g = state.lock.lock().unwrap_or_else(|e| e.into_inner());
    save_in(&state.dir, &def, replace.unwrap_or(false))
}

#[tauri::command]
pub fn themes_delete(state: tauri::State<'_, ThemesState>, id: String) -> Result<(), String> {
    let _g = state.lock.lock().unwrap_or_else(|e| e.into_inner());
    delete_in(&state.dir, &id)
}

/// Open the native dialog for a theme file and read what is picked. `None` when the dialog is cancelled.
#[tauri::command]
pub async fn themes_import_pick(app: crate::host::AppHandle) -> Result<Option<PickedTheme>, String> {
    let Some(path) = crate::commands::pick_theme_file(&app).await else { return Ok(None) };
    tauri::async_runtime::spawn_blocking(move || {
        let text = read_theme_file(&path)?;
        Ok(Some(PickedTheme { name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), text }))
    })
    .await
    .map_err(|_| "io".to_string())?
}

/// Check `def`, ask where to write it in the native save dialog (named `<slug>.markflow-theme.json`), and write it there.
/// Resolves to the file name written, or `None` when the dialog is cancelled.
#[tauri::command]
pub async fn themes_export(app: crate::host::AppHandle, def: Value) -> Result<Option<String>, String> {
    if !theme_problems(&def).is_empty() {
        return Err("invalid".into());
    }
    let name = format!("{}{SUFFIX}", slug_of(def["name"].as_str().unwrap_or("")));
    let Some(path) = crate::commands::save_theme_file(&app, name).await else { return Ok(None) };
    let text = file_text(&def);
    tauri::async_runtime::spawn_blocking(move || {
        write_export(&path, &text)?;
        Ok(Some(path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()))
    })
    .await
    .map_err(|_| "io".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn theme(name: &str) -> Value {
        let mut colors = serde_json::Map::new();
        for k in UI_TOKENS {
            colors.insert((*k).into(), json!(if SHADOW_TOKENS.contains(k) { "0 1px 2px rgb(0 0 0 / 0.3)" } else { "#112233" }));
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
        assert_eq!(slug_of("\u{dc}n\u{ef}"), "n");
        assert_eq!(slug_of(&"x".repeat(100)).len(), 48);
        assert_eq!(slug_of(&format!("{}-{}", "a".repeat(47), "b")), "a".repeat(47));
    }

    #[test]
    fn names_with_nothing_to_build_a_slug_from_get_a_hash() {
        assert_eq!(slug_of("\u{65e5}\u{672c}\u{8a9e}"), "theme-805f5ce7");
        assert_eq!(slug_of("???"), "theme-7bcac794");
        assert_ne!(slug_of("\u{65e5}\u{672c}"), slug_of("\u{672c}\u{8a9e}"));
        assert!(is_slug(&slug_of("\u{65e5}\u{672c}\u{8a9e}")));
    }

    #[test]
    fn windows_device_names_get_a_suffix() {
        for n in ["con", "NUL", "aux", "prn", "com1", "COM9", "lpt1", "lpt9"] {
            let s = slug_of(n);
            assert!(s.ends_with("-theme"), "{n} -> {s}");
            assert!(is_slug(&s));
        }
        assert_eq!(slug_of("com0"), "com0");
        assert_eq!(slug_of("console"), "console");
    }

    #[test]
    fn only_plain_colours_and_shadows_are_values() {
        for bad in [
            "red; } body { display: none", "a{b}", "<x>", "a\\b", "@import", "x/*y*/", "url(http://x)", "URL( x )", "expression(1)", "", "red", "image-set(\"a.png\" 1x)",
            "cross-fade(#fff, #000)", "var(--x)", "rgb(0 0 0", "rgb(0 0 0))", "#12", "#12345", "#ggg", "rgb(var(--a) 0 0)", "rgb(1 2 \"3\")", "rgb(0, 0)", "linear-gradient(#000, #fff)",
            " #fff", "#fff ",
        ] {
            assert!(!is_token_value("--accent", &json!(bad)), "{bad}");
        }
        assert!(!is_token_value("--accent", &json!(5)));
        assert!(!is_token_value("--accent", &json!("#".to_string() + &"a".repeat(201))));
        for good in ["#abc", "#abcd", "#6d8bff", "#6d8bff80", "transparent", "rgb(109 139 255 / 0.25)", "rgba(0, 0, 0, 0.5)", "hsl(210 50% 40%)", "hsla(210deg, 50%, 40%, .5)"] {
            assert!(is_token_value("--accent", &json!(good)), "{good}");
            assert!(is_token_value("--selection", &json!(good)), "{good}");
        }
    }

    #[test]
    fn shadows_follow_a_grammar() {
        for good in ["0 8px 24px rgb(0 0 0 / 0.28)", "0 1px 2px rgb(0 0 0 / 0.32), 0 0 0 1px rgb(255 255 255 / 0.03)", "inset 0 1px #fff", "0 0 0 1px #000 inset", "none", "#000 0 1px 2px"] {
            assert!(is_token_value("--shadow-popover", &json!(good)), "{good}");
        }
        for bad in [
            "0 8px 24px", "0 8px 24px url(x)", "0 8px 24px image-set(\"a\" 1x)", "0 8px 24px var(--x)", "0 8px 24px rgb(0 0 0", "0 8px 24px #000, ", "0 8px 24px red",
            "0 8px 24px #000 #fff", "8px #000", "0 1px 2px 3px 4px #000", "0 8px 24px #000; }", "0 8px 24px rgb(0 0 0))", "inset inset 0 1px #fff",
        ] {
            assert!(!is_token_value("--shadow-popover", &json!(bad)), "{bad}");
        }
        // A shadow is not a colour and a colour is not a shadow.
        assert!(!is_token_value("--accent", &json!("0 1px 2px #000")));
        assert!(!is_token_value("--shadow-raised", &json!("#000")));
    }

    #[test]
    fn hidden_characters_are_refused_in_names_and_values() {
        for c in ['\u{200b}', '\u{200f}', '\u{202a}', '\u{202e}', '\u{2066}', '\u{2069}', '\u{feff}', '\u{7}'] {
            assert!(!theme_problems(&theme(&format!("a{c}b"))).is_empty(), "{c:?}");
            assert!(!is_token_value("--accent", &json!(format!("#fff{c}"))), "{c:?}");
        }
        assert!(!theme_problems(&theme("\u{feff}")).is_empty());
        assert!(theme_problems(&theme("Caf\u{e9} \u{65e5}\u{672c}")).is_empty());
    }

    #[test]
    fn names_are_short_and_plain_text() {
        assert!(theme_problems(&theme(&"n".repeat(60))).is_empty());
        assert!(!theme_problems(&theme(&"n".repeat(61))).is_empty());
        assert!(!theme_problems(&theme("")).is_empty());
        assert!(!theme_problems(&theme("a\nb")).is_empty());
        assert!(!theme_problems(&theme("a\u{7}b")).is_empty());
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
        let id = save_in(&dir, &theme("Rose Gold"), false).unwrap();
        assert_eq!(id, "user:rose-gold");
        assert!(dir.join("rose-gold.markflow-theme.json").is_file());
        let id2 = save_in(&dir, &theme("Alpha"), false).unwrap();
        let list = list_in(&dir);
        assert_eq!(list.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(), vec![id2.as_str(), id.as_str()]);
        assert_eq!(list[1].def, theme("Rose Gold"));
        // The same slug with a different theme is only replaced when asked for.
        let mut changed = theme("Rose Gold");
        changed["colors"]["--accent"] = json!("#00aa88");
        assert_eq!(save_in(&dir, &changed, false), Err("exists".to_string()));
        assert_eq!(list_in(&dir)[1].def, theme("Rose Gold"));
        assert_eq!(save_in(&dir, &theme("Rose Gold"), false).unwrap(), id);
        assert_eq!(save_in(&dir, &changed, true).unwrap(), id);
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
        assert!(save_in(d.path(), &t, false).is_err());
        assert!(std::fs::read_dir(d.path()).unwrap().next().is_none());
    }

    #[test]
    fn list_leaves_out_what_is_not_a_theme() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path();
        save_in(dir, &theme("Good"), false).unwrap();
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
        save_in(&dir, &theme("Keep"), false).unwrap();
        for bad in ["dusk", "user:", "user:../keep", "user:a/b", "user:a\\b", "user:UPPER", "../x", "user:keep.markflow-theme"] {
            assert!(delete_in(&dir, bad).is_err(), "{bad}");
        }
        assert_eq!(list_in(&dir).len(), 1);
    }

    #[test]
    fn two_names_with_one_slug_do_not_overwrite_each_other() {
        let d = tempfile::tempdir().unwrap();
        save_in(d.path(), &theme("My Theme"), false).unwrap();
        assert_eq!(save_in(d.path(), &theme("my-theme!"), false), Err("exists".to_string()));
        assert_eq!(list_in(d.path()).len(), 1);
    }

    #[test]
    fn read_takes_small_json_files_only() {
        let d = tempfile::tempdir().unwrap();
        let ok = d.path().join("a.markflow-theme.json");
        std::fs::write(&ok, "{\"a\":1}").unwrap();
        assert_eq!(read_theme_file(&ok).unwrap(), "{\"a\":1}");
        let jsonc = d.path().join("vs.JSONC");
        std::fs::write(&jsonc, "{}").unwrap();
        assert!(read_theme_file(&jsonc).is_ok());
        let other = d.path().join("a.txt");
        std::fs::write(&other, "x").unwrap();
        assert_eq!(read_theme_file(&other), Err("bad-extension".to_string()));
        let big = d.path().join("big.json");
        std::fs::write(&big, vec![b' '; MAX_BYTES as usize + 1]).unwrap();
        assert_eq!(read_theme_file(&big), Err("too-large".to_string()));
        std::fs::write(d.path().join("edge.json"), vec![b' '; MAX_BYTES as usize]).unwrap();
        assert!(read_theme_file(&d.path().join("edge.json")).is_ok());
        assert!(read_theme_file(&d.path().join("missing.json")).is_err());
        std::fs::create_dir(d.path().join("dir.json")).unwrap();
        assert!(read_theme_file(&d.path().join("dir.json")).is_err());
        std::fs::write(d.path().join("bom.json"), b"\xEF\xBB\xBF{}").unwrap();
        assert!(read_theme_file(&d.path().join("bom.json")).unwrap().ends_with("{}"));
    }

    #[test]
    fn export_writes_json_files_only_and_never_renames() {
        let d = tempfile::tempdir().unwrap();
        let ok = d.path().join("a.markflow-theme.json");
        write_export(&ok, "{}").unwrap();
        assert_eq!(std::fs::read_to_string(&ok).unwrap(), "{}");
        for bad in ["a.exe", "a.json.exe", "a", "a.jsonc", "a.bat", "a.markflow-theme"] {
            assert_eq!(write_export(&d.path().join(bad), "{}"), Err("bad-extension".to_string()), "{bad}");
            assert!(!d.path().join(bad).exists());
        }
        assert_eq!(write_export(&d.path().join("b.json"), &" ".repeat(MAX_BYTES as usize + 1)), Err("too-large".to_string()));
    }

    #[test]
    fn no_command_takes_a_path_from_the_page() {
        let src = include_str!("themes.rs");
        let code = &src[..src.find("#[cfg(test)]").unwrap()];
        for chunk in code.split("#[tauri::command]").skip(1) {
            let sig = &chunk[..chunk.find('{').unwrap()];
            assert!(!sig.contains("PathBuf") && !sig.contains("Path") && !sig.contains("path"), "{sig}");
        }
        assert!(!code.contains("themes_read_file") && !code.contains("themes_write_file"));
        assert_eq!(code.matches("#[tauri::command]").count(), 5);
    }
}
