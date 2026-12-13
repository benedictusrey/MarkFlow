use markflow_lib::doc::encoding::{Enc, Eol};
use markflow_lib::doc::io::{atomic_write, open, save};
use markflow_lib::error::DocError;
use std::path::{Path, PathBuf};

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures").join(name)
}

fn entries(dir: &Path) -> Vec<String> {
    let mut v: Vec<String> = std::fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    v.sort();
    v
}

/// open -> save with the same text/enc/bom/eol -> bytes identical.
fn assert_round_trip(name: &str, bytes: &[u8]) -> markflow_lib::doc::io::LoadedDoc {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join(name);
    std::fs::write(&p, bytes).unwrap();
    let doc = open(&p).unwrap();
    assert!(!doc.text.contains('\r'), "{name}: text must be normalised to \\n");
    save(&p, &doc.text, &doc.encoding, doc.bom, doc.eol).unwrap();
    assert_eq!(std::fs::read(&p).unwrap(), bytes, "{name} not byte-identical");
    assert_eq!(entries(dir.path()), vec![name.to_string()], "{name}: stray files");
    doc
}

fn round_trip_fixture(name: &str) -> markflow_lib::doc::io::LoadedDoc {
    assert_round_trip(name, &std::fs::read(fixture(name)).unwrap())
}

#[test]
fn utf8_round_trips() {
    let d = round_trip_fixture("utf8.md");
    assert_eq!((d.encoding, d.bom, d.eol), (Enc::Utf8, false, Eol::Lf));
}

#[test]
fn utf8_bom_round_trips() {
    let d = round_trip_fixture("utf8-bom.md");
    assert_eq!((d.encoding, d.bom), (Enc::Utf8, true));
    assert!(!d.text.starts_with('\u{FEFF}'));
}

#[test]
fn utf16_le_bom_round_trips() {
    let d = round_trip_fixture("utf16le-bom.md");
    assert_eq!((d.encoding, d.bom, d.eol), (Enc::Utf16Le, true, Eol::Crlf));
    assert!(d.text.contains("Café"));
}

#[test]
fn utf16_be_bom_round_trips() {
    let d = round_trip_fixture("utf16be-bom.md");
    assert_eq!((d.encoding, d.bom), (Enc::Utf16Be, true));
}

#[test]
fn windows_1252_round_trips() {
    let d = round_trip_fixture("windows1252.md");
    assert_eq!((d.encoding, d.bom), (Enc::Windows1252, false));
    assert!(d.text.contains("café") && d.text.contains('\u{2014}'));
}

#[test]
fn crlf_round_trips() {
    let d = round_trip_fixture("crlf.md");
    assert_eq!(d.eol, Eol::Crlf);
    assert!(!d.mixed_eol);
}

#[test]
fn no_final_newline_round_trips() {
    let d = round_trip_fixture("no-final-newline.md");
    assert!(!d.text.ends_with('\n'));
}

#[test]
fn one_megabyte_single_line_round_trips() {
    let bytes = vec![b'x'; 1_000_000];
    let d = assert_round_trip("big.md", &bytes);
    assert_eq!(d.text.len(), 1_000_000);
}

#[test]
fn mixed_line_endings_keep_majority_and_report() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("m.md");
    std::fs::copy(fixture("mixed.md"), &p).unwrap();
    let d = open(&p).unwrap();
    assert!(d.mixed_eol);
    assert_eq!(d.eol, Eol::Crlf);
    assert_eq!(d.text, "one\ntwo\nthree\nfour\nfive\n");
    save(&p, &d.text, &d.encoding, d.bom, d.eol).unwrap();
    assert_eq!(std::fs::read(&p).unwrap(), b"one\r\ntwo\r\nthree\r\nfour\r\nfive\r\n");
}

#[test]
fn edits_keep_detected_encoding_and_eol() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("e.md");
    std::fs::copy(fixture("utf16le-bom.md"), &p).unwrap();
    let d = open(&p).unwrap();
    save(&p, &format!("{}extra\n", d.text), &d.encoding, d.bom, d.eol).unwrap();
    let bytes = std::fs::read(&p).unwrap();
    assert_eq!(&bytes[..2], &[0xFF, 0xFE]);
    assert!(bytes.ends_with(&"extra\r\n".encode_utf16().flat_map(|u| u.to_le_bytes()).collect::<Vec<u8>>()));
}

#[test]
fn save_returns_mtime_and_size() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("s.md");
    let info = save(&p, "hello\n", &Enc::Utf8, false, Eol::Lf).unwrap();
    assert_eq!(info.size, 6);
    assert_eq!(info.mtime, std::fs::metadata(&p).unwrap().modified().unwrap());
}

#[test]
fn open_missing_file_is_not_found() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(open(&dir.path().join("nope.md")).unwrap_err(), DocError::NotFound);
}

#[test]
fn save_into_missing_folder_is_not_found() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("gone").join("a.md");
    assert_eq!(save(&p, "x", &Enc::Utf8, false, Eol::Lf).unwrap_err(), DocError::NotFound);
}

#[test]
fn utf16_with_odd_length_is_invalid_encoding() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("odd.md");
    std::fs::write(&p, [0xFF, 0xFE, 0x41, 0x00, 0x42]).unwrap();
    assert!(matches!(open(&p).unwrap_err(), DocError::InvalidEncoding(_)));
}

#[test]
fn unrepresentable_text_does_not_touch_the_file() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("w.md");
    std::fs::copy(fixture("windows1252.md"), &p).unwrap();
    let before = std::fs::read(&p).unwrap();
    assert!(matches!(save(&p, "snow \u{2603}", &Enc::Windows1252, false, Eol::Lf), Err(DocError::InvalidEncoding(_))));
    assert_eq!(std::fs::read(&p).unwrap(), before);
    assert_eq!(entries(dir.path()), vec!["w.md".to_string()]);
}

#[test]
fn save_to_read_only_file_returns_read_only_and_leaves_content() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("ro.md");
    std::fs::write(&p, b"original\n").unwrap();
    let mut perms = std::fs::metadata(&p).unwrap().permissions();
    perms.set_readonly(true);
    std::fs::set_permissions(&p, perms).unwrap();
    let err = save(&p, "changed\n", &Enc::Utf8, false, Eol::Lf).unwrap_err();
    assert_eq!(err, DocError::ReadOnly);
    assert_eq!(std::fs::read(&p).unwrap(), b"original\n");
    assert_eq!(entries(dir.path()), vec!["ro.md".to_string()], "temp file left behind");
    let mut perms = std::fs::metadata(&p).unwrap().permissions();
    #[allow(clippy::permissions_set_readonly_false)]
    perms.set_readonly(false);
    std::fs::set_permissions(&p, perms).unwrap();
}

#[test]
fn save_preserves_readonly_free_permissions_of_existing_file() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("p.md");
    std::fs::write(&p, b"a").unwrap();
    atomic_write(&p, b"b").unwrap();
    assert_eq!(std::fs::read(&p).unwrap(), b"b");
    assert!(!std::fs::metadata(&p).unwrap().permissions().readonly());
}

#[cfg(windows)]
#[test]
fn save_while_target_is_exclusively_open_returns_locked_and_cleans_up() {
    use std::os::windows::fs::OpenOptionsExt;
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("locked.md");
    std::fs::write(&p, b"original\n").unwrap();
    let _held = std::fs::OpenOptions::new().read(true).share_mode(0).open(&p).unwrap();
    let err = save(&p, "changed\n", &Enc::Utf8, false, Eol::Lf).unwrap_err();
    assert_eq!(err, DocError::Locked);
    drop(_held);
    assert_eq!(std::fs::read(&p).unwrap(), b"original\n");
    assert_eq!(entries(dir.path()), vec!["locked.md".to_string()], "temp file left behind");
}

#[test]
fn doc_error_serialises_kind_and_message() {
    let v = serde_json::to_value(DocError::ReadOnly).unwrap();
    assert_eq!(v["kind"], "ReadOnly");
    assert!(v["message"].as_str().unwrap().len() > 3);
    assert_eq!(serde_json::to_value(DocError::Io("x".into())).unwrap()["kind"], "Io");
}

#[test]
fn clean_fixtures_are_not_lossy() {
    for n in ["utf8.md", "utf8-bom.md", "utf16le-bom.md", "utf16be-bom.md", "windows1252.md", "crlf.md", "mixed.md", "no-final-newline.md"] {
        assert!(!open(&fixture(n)).unwrap().lossy, "{n}");
    }
}

#[test]
fn malformed_bytes_are_flagged_lossy() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("bad.md");
    std::fs::write(&p, [0xEF, 0xBB, 0xBF, b'a', 0xFF, b'b']).unwrap();
    assert!(open(&p).unwrap().lossy);
    std::fs::write(&p, [0xFF, 0xFE, 0x00, 0xD8, 0x41, 0x00]).unwrap();
    assert!(open(&p).unwrap().lossy);
}

#[test]
fn save_through_symlink_keeps_the_link() {
    let dir = tempfile::tempdir().unwrap();
    let real = dir.path().join("real.md");
    let link = dir.path().join("link.md");
    std::fs::write(&real, b"old\n").unwrap();
    #[cfg(windows)]
    let made = std::os::windows::fs::symlink_file(&real, &link);
    #[cfg(unix)]
    let made = std::os::unix::fs::symlink(&real, &link);
    if let Err(e) = made {
        eprintln!("skipping symlink test: cannot create symlink ({e})");
        return;
    }
    save(&link, "new\n", &Enc::Utf8, false, Eol::Lf).unwrap();
    assert!(std::fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
    assert_eq!(std::fs::read(&real).unwrap(), b"new\n");
    assert_eq!(entries(dir.path()), vec!["link.md".to_string(), "real.md".to_string()]);
}

#[cfg(windows)]
#[test]
fn save_keeps_hidden_attribute() {
    use std::os::windows::fs::MetadataExt;
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("h.md");
    std::fs::write(&p, b"old\n").unwrap();
    assert!(std::process::Command::new("attrib").arg("+H").arg(&p).status().unwrap().success());
    save(&p, "new\n", &Enc::Utf8, false, Eol::Lf).unwrap();
    assert_ne!(std::fs::metadata(&p).unwrap().file_attributes() & 0x2, 0, "Hidden lost");
    assert_eq!(std::fs::read(&p).unwrap(), b"new\n");
}

mod recovery {
    use super::*;
    use markflow_lib::doc::io::recover_after_replace_failure;

    /// Stage the folder the way Windows leaves it when the original was moved to the backup.
    fn staged(dir: &Path) -> (PathBuf, PathBuf, PathBuf) {
        let (t, b, r) = (dir.join("doc.md"), dir.join(".doc.md.markflow-bak-1"), dir.join(".markflow-new.tmp"));
        std::fs::write(&b, b"original").unwrap();
        std::fs::write(&r, b"new").unwrap();
        (t, b, r)
    }

    #[test]
    fn codes_1176_and_1177_restore_the_original() {
        for code in [1176u32, 1177] {
            let dir = tempfile::tempdir().unwrap();
            let (t, b, r) = staged(dir.path());
            assert!(recover_after_replace_failure(code, &t, &b, &r).is_err());
            assert_eq!(std::fs::read(&t).unwrap(), b"original", "code {code}");
            assert!(!r.exists() && !b.exists(), "code {code}");
            assert_eq!(entries(dir.path()), vec!["doc.md".to_string()]);
        }
    }

    #[test]
    fn unrestorable_original_keeps_backup_and_replacement_and_names_the_backup() {
        let dir = tempfile::tempdir().unwrap();
        let (_t, b, r) = staged(dir.path());
        // The restore rename cannot succeed: the target's folder does not exist.
        let bad_target = dir.path().join("no-such-folder").join("doc.md");
        let err = recover_after_replace_failure(1177, &bad_target, &b, &r).unwrap_err();
        assert!(b.exists() && r.exists());
        assert_eq!(std::fs::read(&b).unwrap(), b"original");
        // F5: a kind of its own, so the front end can say where the original is (an `Io` message was dropped).
        match &err {
            DocError::OriginalKept { backup } => assert_eq!(backup, &b.display().to_string()),
            other => panic!("{other:?}"),
        }
        let v = serde_json::to_value(&err).unwrap();
        assert_eq!(v["kind"], "OriginalKept");
        assert_eq!(v["backup"], b.display().to_string());
        assert!(v["message"].as_str().unwrap().contains(&b.display().to_string()));
    }

    #[test]
    fn code_1175_removes_replacement_and_leaves_target() {
        let dir = tempfile::tempdir().unwrap();
        let t = dir.path().join("doc.md");
        let (b, r) = (dir.path().join(".doc.md.markflow-bak-1"), dir.path().join(".markflow-new.tmp"));
        std::fs::write(&t, b"original").unwrap();
        std::fs::write(&r, b"new").unwrap();
        assert!(recover_after_replace_failure(1175, &t, &b, &r).is_err());
        assert_eq!(std::fs::read(&t).unwrap(), b"original");
        assert!(!r.exists());
    }

    #[test]
    fn successful_save_leaves_no_backup() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("ok.md");
        std::fs::write(&p, b"a").unwrap();
        save(&p, "b", &Enc::Utf8, false, Eol::Lf).unwrap();
        assert_eq!(entries(dir.path()), vec!["ok.md".to_string()]);
    }
}
