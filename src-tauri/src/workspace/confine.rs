//! Root confinement and name rules. Nothing outside the opened root is ever read, listed, searched or changed.
use super::WsError;
use std::path::{Path, PathBuf};

/// Names Windows reserves, with or without an extension.
const RESERVED: [&str; 22] = [
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4",
    "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Drop the `\\?\` prefix canonicalisation adds, so paths match the ones the user opened (`C:\a`, `\\host\share`).
pub fn simplify(p: &Path) -> PathBuf {
    let s = p.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        let b = rest.as_bytes();
        if b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':' {
            return PathBuf::from(rest);
        }
    }
    p.to_path_buf()
}

/// The canonical form of an existing folder, for use as a root.
pub fn canonical_root(dir: &Path) -> Result<PathBuf, WsError> {
    let c = dir.canonicalize()?;
    if !c.is_dir() {
        return Err(WsError::NotFound);
    }
    Ok(c)
}

/// An existing `path`, canonicalised (symlinks and junctions resolved), that lies inside `root`.
pub fn existing_inside(root: &Path, path: &Path) -> Result<PathBuf, WsError> {
    let full = if path.is_absolute() { path.to_path_buf() } else { root.join(path) };
    // Before anything is read: a path that does not even name the root's drive or share is refused unread, so a
    // made-up `\\server\share` never opens a network connection (R138).
    if crate::grants::lexical_prefix(&full) != crate::grants::lexical_prefix(root) {
        return Err(WsError::Outside);
    }
    let c = full.canonicalize()?;
    if inside(root, &c) {
        Ok(c)
    } else {
        Err(WsError::Outside)
    }
}

/// True when the canonical `path` is `root` or below it (component-wise, case-insensitive on Windows).
pub fn inside(root: &Path, path: &Path) -> bool {
    if cfg!(windows) {
        let lower = |p: &Path| PathBuf::from(p.to_string_lossy().to_lowercase());
        lower(path).starts_with(lower(root))
    } else {
        path.starts_with(root)
    }
}

/// Why `name` cannot be the name of a file or folder, or `Ok`.
pub fn validate_name(name: &str) -> Result<(), WsError> {
    let bad = |why: &str| Err(WsError::InvalidName(why.to_string()));
    if name.is_empty() {
        return bad("Type a name.");
    }
    if name.chars().count() > 255 {
        return bad("That name is too long.");
    }
    if name == "." || name == ".." {
        return bad("That name is not allowed.");
    }
    if name.chars().any(|c| matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control()) {
        return bad("A name cannot contain / \\ : * ? \" < > |");
    }
    if name.ends_with('.') || name.ends_with(' ') {
        return bad("A name cannot end with a dot or a space.");
    }
    let stem = name.split('.').next().unwrap_or("").trim_end().to_uppercase();
    if RESERVED.contains(&stem.as_str()) {
        return bad("Windows reserves that name.");
    }
    Ok(())
}

/// The path a new entry called `name` would have inside the existing folder `parent` (which must be inside the root).
pub fn child_inside(root: &Path, parent: &Path, name: &str) -> Result<PathBuf, WsError> {
    validate_name(name)?;
    let dir = existing_inside(root, parent)?;
    if !dir.is_dir() {
        return Err(WsError::NotFound);
    }
    Ok(dir.join(name))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn root() -> (tempfile::TempDir, PathBuf) {
        let d = tempfile::tempdir().unwrap();
        let r = canonical_root(d.path()).unwrap();
        std::fs::create_dir(r.join("sub")).unwrap();
        std::fs::write(r.join("sub").join("a.md"), "x").unwrap();
        (d, r)
    }

    #[test]
    fn a_path_inside_resolves_and_a_dotdot_escape_is_refused() {
        let (_d, r) = root();
        assert!(existing_inside(&r, &r.join("sub").join("a.md")).is_ok());
        assert!(existing_inside(&r, Path::new("sub/a.md")).is_ok());
        let outside = r.parent().unwrap().to_path_buf();
        assert_eq!(existing_inside(&r, &r.join("sub").join("..").join("..")), Err(WsError::Outside));
        assert_eq!(existing_inside(&r, &outside), Err(WsError::Outside));
    }

    #[test]
    fn an_absolute_path_elsewhere_is_refused() {
        let (_d, r) = root();
        let other = tempfile::tempdir().unwrap();
        std::fs::write(other.path().join("b.md"), "x").unwrap();
        assert_eq!(existing_inside(&r, &other.path().join("b.md")), Err(WsError::Outside));
    }

    #[test]
    fn a_sibling_folder_sharing_the_roots_name_prefix_is_outside() {
        let (_d, r) = root();
        let sibling = PathBuf::from(format!("{}-copy", r.display()));
        std::fs::create_dir(&sibling).unwrap();
        let res = existing_inside(&r, &sibling);
        let _ = std::fs::remove_dir(&sibling);
        assert_eq!(res, Err(WsError::Outside));
    }

    #[test]
    fn a_directory_symlink_or_junction_out_of_the_root_is_not_followed() {
        let (_d, r) = root();
        let other = tempfile::tempdir().unwrap();
        std::fs::write(other.path().join("secret.md"), "x").unwrap();
        let link = r.join("link");
        #[cfg(windows)]
        let made = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J", &link.to_string_lossy(), &other.path().to_string_lossy()])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
        #[cfg(not(windows))]
        let made = std::os::unix::fs::symlink(other.path(), &link).is_ok();
        if !made {
            eprintln!("could not create a link here; skipped");
            return;
        }
        assert_eq!(existing_inside(&r, &link.join("secret.md")), Err(WsError::Outside));
        assert_eq!(existing_inside(&r, &link), Err(WsError::Outside));
        #[cfg(windows)]
        let _ = std::fs::remove_dir(&link);
    }

    #[cfg(windows)]
    #[test]
    fn a_path_on_another_share_or_device_is_refused_without_being_opened() {
        let (_d, r) = root();
        // Canonicalising these would open an SMB/WebDAV connection or a pipe: the lexical check refuses them first.
        for bad in [r"\\attacker.example\s\a.md", r"\\.\pipe\x", r"\\?\UNC\attacker.example\s\a.md"] {
            assert_eq!(existing_inside(&r, Path::new(bad)), Err(WsError::Outside), "{bad}");
        }
    }

    #[test]
    fn names_are_validated() {
        for ok in ["a.md", "My notes", ".hidden", "CONSOLE.md", "COM10"] {
            assert!(validate_name(ok).is_ok(), "{ok}");
        }
        for bad in ["", ".", "..", "a/b", "a\\b", "a:b", "x*", "q?", "a.", "a ", "CON", "con", "Nul.txt", "COM1", "lpt9.md", "a|b", "a\"b", "a\nb"] {
            assert!(validate_name(bad).is_err(), "{bad:?}");
        }
        assert!(validate_name(&"x".repeat(256)).is_err());
    }

    #[test]
    fn a_new_child_needs_a_valid_name_and_a_folder_inside_the_root() {
        let (_d, r) = root();
        assert_eq!(child_inside(&r, &r.join("sub"), "n.md").unwrap(), r.join("sub").join("n.md"));
        assert!(child_inside(&r, &r.join("sub"), "..").is_err());
        assert_eq!(child_inside(&r, &r.parent().unwrap().to_path_buf(), "n.md"), Err(WsError::Outside));
        assert!(child_inside(&r, &r.join("sub").join("a.md"), "n.md").is_err());
    }

    #[test]
    fn simplify_strips_the_verbatim_prefix() {
        assert_eq!(simplify(Path::new(r"\\?\C:\a\b")), PathBuf::from(r"C:\a\b"));
        assert_eq!(simplify(Path::new(r"\\?\UNC\host\share\a")), PathBuf::from(r"\\host\share\a"));
        assert_eq!(simplify(Path::new(r"C:\a")), PathBuf::from(r"C:\a"));
    }
}
