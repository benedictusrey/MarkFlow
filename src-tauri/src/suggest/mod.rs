//! Suggestions that need the document read in Rust (A7): Markdown hygiene (`lint`), spelling (`proof` and `spell`)
//! and style (`style`), plus the per-document ignores. The editor sends the changed, visible top-level blocks of a
//! document with its outline; this module answers with diagnostics per block, positions in UTF-16 units from the
//! start of the block, and rule ids with parameters (the editor words the messages, so they go through `t()`).
pub mod ignores;
pub mod lint;
pub mod links;
pub mod proof;
pub mod scan;
pub mod spell;
pub mod style;

use crate::settings::Intensity;
use crate::workspace::Workspace;
use scan::{Kind, Utf16};
use serde::{Deserialize, Serialize};
use spell::SpellService;
use std::collections::{BTreeMap, HashMap};
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

/// A block that is larger than this is not looked at (a wall of text with no blank line is not prose to proofread).
pub const BLOCK_MAX: usize = 200_000;
/// Results kept for blocks that came back unchanged.
const CACHE_CAP: usize = 4096;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DiagKind {
    Spelling,
    Style,
    Hygiene,
}

/// A top-level block of the document.
#[derive(Debug, Clone, Deserialize)]
pub struct BlockText {
    /// Where the editor knows it from (its start offset); handed back with the answer.
    pub id: u32,
    /// The Lezer node name, a heading's level left off (`Paragraph`, `ATXHeading`, `FencedCode`, `List`, ...).
    pub kind: String,
    pub text: String,
}

/// A heading of the document, in order.
#[derive(Debug, Clone, Deserialize)]
pub struct OutlineItem {
    /// The `id` of the block the heading is (the heading may also be inside a list or a quote, then no block has it).
    pub block: u32,
    pub level: u8,
    pub slug: String,
    pub text: String,
}

/// Which checks to run (the editor asks only for the kinds that are on).
#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
pub struct Families {
    pub lint: bool,
    pub spelling: bool,
    pub style: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Change {
    pub from: u32,
    pub to: u32,
    pub insert: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DiagFix {
    /// The key of the label in the editor's strings, with `params`.
    pub key: String,
    pub params: BTreeMap<String, String>,
    pub safe: bool,
    pub changes: Vec<Change>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Diag {
    pub from: u32,
    pub to: u32,
    pub kind: DiagKind,
    pub rule: String,
    pub params: BTreeMap<String, String>,
    pub fixes: Vec<DiagFix>,
}

/// What the spell checker was when an answer was made: the generation of its answers (it moves when a word is added
/// or the checker went away or came back), and whether it was there. An answer made without it is not to be kept.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct SpellState {
    pub generation: u64,
    pub available: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CheckResponse {
    pub blocks: Vec<BlockDiags>,
    pub spell: SpellState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BlockDiags {
    pub id: u32,
    pub diags: Vec<Diag>,
}

/// A finding in byte offsets of the block, before it is turned into a `Diag`.
#[derive(Debug, Clone)]
pub struct Hit {
    pub from: usize,
    pub to: usize,
    pub kind: DiagKind,
    pub rule: &'static str,
    pub params: Vec<(&'static str, String)>,
    pub fixes: Vec<HitFix>,
}

#[derive(Debug, Clone)]
pub struct HitFix {
    pub key: &'static str,
    pub params: Vec<(&'static str, String)>,
    pub safe: bool,
    pub changes: Vec<(usize, usize, String)>,
}

fn params(p: Vec<(&'static str, String)>) -> BTreeMap<String, String> {
    p.into_iter().map(|(k, v)| (k.to_string(), v)).collect()
}

fn convert(hits: Vec<Hit>, text: &str) -> Vec<Diag> {
    let u = Utf16::new(text);
    hits.into_iter()
        .map(|h| Diag {
            from: u.at(h.from),
            to: u.at(h.to),
            kind: h.kind,
            rule: h.rule.to_string(),
            params: params(h.params),
            fixes: h
                .fixes
                .into_iter()
                .map(|f| DiagFix {
                    key: f.key.to_string(),
                    params: params(f.params),
                    safe: f.safe,
                    changes: f.changes.into_iter().map(|(a, b, insert)| Change { from: u.at(a), to: u.at(b), insert }).collect(),
                })
                .collect(),
        })
        .collect()
}

/// What one request asks about.
pub struct Request<'a> {
    pub blocks: &'a [BlockText],
    pub outline: &'a [OutlineItem],
    /// Other anchors of the document: HTML `id`/`name` values and footnote targets.
    pub anchors: &'a [String],
    /// False when the editor could not read the whole outline (a parse that timed out): no check that needs it runs.
    pub outline_complete: bool,
    pub level: Intensity,
    pub families: Families,
    pub doc_path: Option<&'a Path>,
    /// The opened folder, when there is one.
    pub root: Option<&'a Path>,
    /// The setting `suggestions.spellingLanguage`.
    pub language: &'a str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct CacheStats {
    pub hits: u64,
    pub misses: u64,
}

struct Inner {
    spell: SpellService,
    cache: Mutex<HashMap<u64, Arc<Vec<Diag>>>>,
    hits: AtomicU64,
    misses: AtomicU64,
}

/// The checks, with the cache of what was found for each block. Cheap to clone (one shared state).
#[derive(Clone)]
pub struct Checker(Arc<Inner>);

impl Checker {
    pub fn new(spell: SpellService) -> Self {
        Checker(Arc::new(Inner { spell, cache: Mutex::new(HashMap::new()), hits: AtomicU64::new(0), misses: AtomicU64::new(0) }))
    }

    pub fn spell(&self) -> &SpellService {
        &self.0.spell
    }

    /// How many blocks were answered from the cache and how many were checked, since the start.
    pub fn stats(&self) -> CacheStats {
        CacheStats { hits: self.0.hits.load(Ordering::Relaxed), misses: self.0.misses.load(Ordering::Relaxed) }
    }

    /// `check`, with the state of the spell checker that the answer was made with.
    pub fn respond(&self, req: &Request) -> CheckResponse {
        let blocks = self.check(req);
        let spell = &self.0.spell;
        let wanted = req.level != Intensity::Off && req.families.spelling;
        // Asked after the check, so a failure during it is in the state; the generation after the availability.
        let available = !wanted || spell.available();
        CheckResponse { blocks, spell: SpellState { generation: spell.generation(), available } }
    }

    /// The diagnostics of each block, in the order the blocks came. A panic in a check is caught, logged and answered
    /// with no diagnostics, so one bad block does not take the editor down (in a build that unwinds).
    pub fn check(&self, req: &Request) -> Vec<BlockDiags> {
        match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| self.check_blocks(req))) {
            Ok(d) => d,
            Err(_) => {
                eprintln!("markflow: a suggestion check failed; this request is answered without diagnostics");
                req.blocks.iter().map(|b| BlockDiags { id: b.id, diags: Vec::new() }).collect()
            }
        }
    }

    fn check_blocks(&self, req: &Request) -> Vec<BlockDiags> {
        if req.level == Intensity::Off {
            return req.blocks.iter().map(|b| BlockDiags { id: b.id, diags: Vec::new() }).collect();
        }
        let spell = &self.0.spell;
        let language = if req.families.spelling || req.families.style { spell.resolve(req.language) } else { String::new() };
        let english = language.to_ascii_lowercase().starts_with("en");
        let outline_key = outline_hash(req.outline);
        let anchors_key = {
            let mut h = std::collections::hash_map::DefaultHasher::new();
            req.anchors.hash(&mut h);
            h.finish()
        };
        req.blocks
            .iter()
            .map(|b| {
                if b.text.len() > BLOCK_MAX {
                    return BlockDiags { id: b.id, diags: Vec::new() };
                }
                let kind = Kind::parse(&b.kind);
                let uses_outline = kind.is_heading() || kind == Kind::Reference || b.text.contains("(#") || b.text.contains("(<#");
                let mut h = std::collections::hash_map::DefaultHasher::new();
                (&b.text, kind, req.level as u8, req.families.lint, req.families.spelling, req.families.style, &language, spell.generation()).hash(&mut h);
                if uses_outline {
                    // A heading depends on the ones before it; a link, on the slugs of the document.
                    (outline_key, anchors_key, req.outline_complete, req.outline.iter().position(|o| o.block == b.id)).hash(&mut h);
                }
                let key = h.finish();
                // An outline that is not whole answers nothing that is kept: it is neither read from nor written to the cache.
                let keep = req.outline_complete || !uses_outline;
                let cached = if keep { self.0.cache.lock().expect("cache lock").get(&key).cloned() } else { None };
                let mut diags: Vec<Diag> = match cached {
                    Some(d) => {
                        self.0.hits.fetch_add(1, Ordering::Relaxed);
                        (*d).clone()
                    }
                    None => {
                        self.0.misses.fetch_add(1, Ordering::Relaxed);
                        let found = convert(self.compute(b, kind, req, &language, english), &b.text);
                        if keep {
                            let mut cache = self.0.cache.lock().expect("cache lock");
                            if cache.len() >= CACHE_CAP {
                                cache.clear();
                            }
                            cache.insert(key, Arc::new(found.clone()));
                        }
                        found
                    }
                };
                // What depends on the disk is asked every time.
                if req.families.lint && (b.text.contains("](") || kind == Kind::Reference) {
                    let env = lint::FileEnv { doc: req.doc_path, root: req.root, outline: req.outline, anchors: req.anchors, complete: req.outline_complete };
                    diags.extend(convert(lint::files(b, kind, &env), &b.text));
                }
                diags.sort_by_key(|d| (d.from, d.to));
                BlockDiags { id: b.id, diags }
            })
            .collect()
    }

    fn compute(&self, b: &BlockText, kind: Kind, req: &Request, language: &str, english: bool) -> Vec<Hit> {
        let mut hits = Vec::new();
        if req.families.lint {
            hits.extend(lint::pure(b, kind, req.outline, req.anchors, req.outline_complete));
        }
        if kind.is_code() || !(req.families.spelling || req.families.style) {
            return hits;
        }
        let masked = scan::prose_masked(&b.text, kind);
        if req.families.spelling {
            let spell = &self.0.spell;
            hits.extend(proof::check(&b.text, &masked, spell.available().then_some((spell, language))));
        }
        // Style hints are a Helpful-mode thing, and only for English.
        if req.families.style && req.level == Intensity::Helpful && english {
            hits.extend(style::check(&masked, kind.is_heading() || matches!(kind, Kind::Table | Kind::Reference)));
        }
        hits
    }
}

fn outline_hash(outline: &[OutlineItem]) -> u64 {
    let mut h = std::collections::hash_map::DefaultHasher::new();
    for o in outline {
        (o.level, &o.slug, &o.text).hash(&mut h);
    }
    h.finish()
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn suggest_check(
    _doc_id: String,
    blocks: Vec<BlockText>,
    level: Intensity,
    outline: Vec<OutlineItem>,
    anchors: Vec<String>,
    outline_complete: bool,
    doc_path: Option<PathBuf>,
    language: String,
    families: Families,
    checker: tauri::State<'_, Checker>,
    ws: tauri::State<'_, Workspace>,
    grants: tauri::State<'_, crate::grants::Grants>,
) -> Result<CheckResponse, String> {
    let root = ws.granted_root(&grants).ok();
    // The link checks look beside the document: only a granted document's folder is looked at (R131). An ungranted
    // path is checked as an untitled document would be.
    let doc_path = doc_path.filter(|p| grants.check_read(p).is_ok());
    let c = checker.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        c.respond(&Request { blocks: &blocks, outline: &outline, anchors: &anchors, outline_complete, level, families, doc_path: doc_path.as_deref(), root: root.as_deref(), language: &language })
    })
    .await
    .map_err(|e| e.to_string())
}

#[derive(Debug, Serialize)]
pub struct Languages {
    pub languages: Vec<spell::Language>,
    /// The language the setting resolves to.
    pub current: String,
    pub available: bool,
}

/// The languages the system can check, and the one `setting` stands for.
#[tauri::command]
pub async fn suggest_spell_languages(setting: String, checker: tauri::State<'_, Checker>) -> Result<Languages, String> {
    let c = checker.inner().clone();
    tauri::async_runtime::spawn_blocking(move || Languages { languages: c.spell().languages(), current: c.spell().resolve(&setting), available: c.spell().available() })
        .await
        .map_err(|e| e.to_string())
}

/// Add a word to MarkFlow's own list (never the system's).
#[tauri::command]
pub async fn suggest_spell_add(word: String, checker: tauri::State<'_, Checker>) -> Result<(), String> {
    let c = checker.inner().clone();
    tauri::async_runtime::spawn_blocking(move || c.spell().add_word(&word)).await.map_err(|e| e.to_string())?
}

/// How many blocks the cache answered and how many were checked (the tests read it).
#[tauri::command]
pub fn suggest_cache_stats(checker: tauri::State<'_, Checker>) -> CacheStats {
    checker.stats()
}

#[cfg(test)]
mod tests {
    use super::spell::fake::Fake;
    use super::*;
    use std::sync::atomic::Ordering;

    const ALL: Families = Families { lint: true, spelling: true, style: true };

    fn b(id: u32, kind: &str, text: &str) -> BlockText {
        BlockText { id, kind: kind.into(), text: text.into() }
    }
    fn o(block: u32, level: u8, text: &str) -> OutlineItem {
        OutlineItem { block, level, slug: text.to_lowercase().replace(' ', "-"), text: text.into() }
    }
    fn checker(dir: Option<&Path>) -> (Checker, Arc<Fake>) {
        let fake = Fake::new();
        (Checker::new(SpellService::new(Arc::new(fake.clone()), dir.map(|d| d.join("spelling").join("dictionary.txt")))), fake)
    }
    struct Run<'a> {
        blocks: Vec<BlockText>,
        outline: Vec<OutlineItem>,
        anchors: Vec<String>,
        complete: bool,
        level: Intensity,
        doc: Option<&'a Path>,
        root: Option<&'a Path>,
        language: &'a str,
        families: Families,
    }
    fn run(blocks: Vec<BlockText>) -> Run<'static> {
        Run { blocks, outline: Vec::new(), anchors: Vec::new(), complete: true, level: Intensity::Helpful, doc: None, root: None, language: "auto", families: ALL }
    }
    impl Run<'_> {
        fn go(&self, c: &Checker) -> Vec<BlockDiags> {
            c.check(&Request { blocks: &self.blocks, outline: &self.outline, anchors: &self.anchors, outline_complete: self.complete, level: self.level, families: self.families, doc_path: self.doc, root: self.root, language: self.language })
        }
        fn go_uncaught(&self, c: &Checker) -> Vec<BlockDiags> {
            c.check_blocks(&Request { blocks: &self.blocks, outline: &self.outline, anchors: &self.anchors, outline_complete: self.complete, level: self.level, families: self.families, doc_path: self.doc, root: self.root, language: self.language })
        }
        fn respond(&self, c: &Checker) -> CheckResponse {
            c.respond(&Request { blocks: &self.blocks, outline: &self.outline, anchors: &self.anchors, outline_complete: self.complete, level: self.level, families: self.families, doc_path: self.doc, root: self.root, language: self.language })
        }
        fn rules(&self, c: &Checker) -> Vec<Vec<String>> {
            self.go(c).into_iter().map(|d| d.diags.into_iter().map(|d| d.rule).collect()).collect()
        }
    }
    fn only_rule(c: &Checker, r: &Run, rule: &str) -> Vec<Diag> {
        r.go(c).into_iter().flat_map(|d| d.diags).filter(|d| d.rule == rule).collect()
    }

    // ---- Headings ----

    #[test]
    fn a_jump_from_h1_to_h3_is_flagged_with_the_fix_change_to_h2() {
        let (c, _) = checker(None);
        let mut r = run(vec![b(0, "ATXHeading", "# One"), b(10, "ATXHeading", "### Three")]);
        r.outline = vec![o(0, 1, "One"), o(10, 3, "Three")];
        let found = only_rule(&c, &r, "hygiene.heading-jump");
        assert_eq!(found.len(), 1);
        let d = &found[0];
        assert_eq!((d.from, d.to, d.kind), (4, 9, DiagKind::Hygiene));
        let f = &d.fixes[0];
        assert_eq!((f.key.as_str(), f.params["level"].as_str(), f.safe), ("suggest.fix.headingLevel", "2", false));
        assert_eq!(f.changes, vec![Change { from: 0, to: 3, insert: "##".into() }]);
        // One level down, or the first heading of the document, is not a jump.
        let mut ok = run(vec![b(0, "ATXHeading", "### Start"), b(20, "ATXHeading", "#### Next")]);
        ok.outline = vec![o(0, 3, "Start"), o(20, 4, "Next")];
        assert!(only_rule(&c, &ok, "hygiene.heading-jump").is_empty());
    }

    #[test]
    fn a_heading_that_repeats_an_earlier_one_is_flagged() {
        let (c, _) = checker(None);
        let mut r = run(vec![b(0, "ATXHeading", "## Setup"), b(30, "ATXHeading", "## setup ##")]);
        r.outline = vec![o(0, 2, "Setup"), o(30, 2, "setup")];
        let found = only_rule(&c, &r, "hygiene.duplicate-heading");
        assert_eq!(found.len(), 1);
        assert_eq!((found[0].from, found[0].to), (3, 8));
    }

    // ---- Images, links, anchors ----

    #[test]
    fn an_image_without_alt_text_is_flagged_and_has_no_fix() {
        let (c, _) = checker(None);
        let r = run(vec![b(0, "Paragraph", "Look: ![](pic.png) and ![fine](pic.png) and ![ ](x.png)")]);
        let found = only_rule(&c, &r, "hygiene.missing-alt");
        assert_eq!(found.iter().map(|d| (d.from, d.to)).collect::<Vec<_>>(), vec![(6, 9), (44, 48)]);
        assert!(found.iter().all(|d| d.fixes.is_empty()));
    }

    fn site() -> (tempfile::TempDir, PathBuf) {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().canonicalize().unwrap();
        let root = crate::workspace::confine::simplify(&root);
        std::fs::create_dir_all(root.join("docs")).unwrap();
        std::fs::write(root.join("docs/main.md"), "# Main\n").unwrap();
        std::fs::write(root.join("docs/other.md"), "# Real heading\n\n## Second\n").unwrap();
        std::fs::write(root.join("docs/a b#c.md"), "x").unwrap();
        std::fs::write(root.join("outside.md"), "# Outside\n").unwrap();
        (d, root)
    }

    #[test]
    fn a_broken_relative_link_is_flagged_and_offers_the_closest_file_name() {
        let (_d, root) = site();
        let (c, _) = checker(None);
        let doc = root.join("docs/main.md");
        let mut r = run(vec![b(0, "Paragraph", "[a](other.md) [b](othr.md) ![i](gone/pic.png)")]);
        r.doc = Some(&doc);
        let found = only_rule(&c, &r, "hygiene.broken-link");
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].params["target"], "othr.md");
        let fix = &found[0].fixes[0];
        assert_eq!((fix.key.as_str(), fix.params["name"].as_str(), fix.safe), ("suggest.fix.linkTo", "other.md", false));
        assert_eq!(fix.changes, vec![Change { from: 18, to: 25, insert: "other.md".into() }]);
        assert!(found[1].fixes.is_empty());
    }

    #[test]
    fn web_links_unc_paths_and_untitled_documents_are_never_checked() {
        let (_d, root) = site();
        let (c, _) = checker(None);
        let text = "[w](https://nowhere.invalid/a.md) [m](mailto:a@b.c) [u](\\\\server\\share\\a.md) [v](//server/share/a.md) [r](/rooted.md) [d](C:/nope/a.md)";
        let doc = root.join("docs/main.md");
        let mut r = run(vec![b(0, "Paragraph", text)]);
        r.doc = Some(&doc);
        assert!(only_rule(&c, &r, "hygiene.broken-link").is_empty());
        // No document path: nothing relative to resolve.
        let r = run(vec![b(0, "Paragraph", "[a](missing.md)")]);
        assert!(only_rule(&c, &r, "hygiene.broken-link").is_empty());
    }

    #[test]
    fn a_percent_encoded_destination_is_decoded_before_the_check() {
        let (_d, root) = site();
        let (c, _) = checker(None);
        let doc = root.join("docs/main.md");
        let mut r = run(vec![b(0, "Paragraph", "[ok](a%20b%23c.md) [wrapped](<a b%23c.md>) [no](a%20b%23d.md)")]);
        r.doc = Some(&doc);
        let found = only_rule(&c, &r, "hygiene.broken-link");
        assert_eq!(found.iter().map(|d| d.params["target"].as_str()).collect::<Vec<_>>(), ["a b#d.md"]);
    }

    #[test]
    fn a_same_document_anchor_is_checked_against_the_outline() {
        let (c, _) = checker(None);
        let mut r = run(vec![b(5, "Paragraph", "[a](#intro) [b](#Intro) [c](#nope) [d](#top)")]);
        r.outline = vec![o(0, 1, "Intro")];
        let found = only_rule(&c, &r, "hygiene.broken-anchor");
        assert_eq!(found.iter().map(|d| d.params["anchor"].as_str()).collect::<Vec<_>>(), ["nope"]);
    }

    #[test]
    fn an_anchor_in_another_file_is_read_only_inside_the_folder_or_the_document_subtree() {
        let (_d, root) = site();
        let (c, _) = checker(None);
        let doc = root.join("docs/main.md");
        let mut r = run(vec![b(0, "Paragraph", "[a](other.md#real-heading) [b](other.md#nope) [c](../outside.md#nope) [d](other.md)")]);
        r.doc = Some(&doc);
        // The opened folder is the document's own: `../outside.md` is above it, so only the file part is checked.
        let docs = root.join("docs");
        r.root = Some(&docs);
        let found = only_rule(&c, &r, "hygiene.broken-anchor");
        assert_eq!(found.iter().map(|d| d.params["anchor"].as_str()).collect::<Vec<_>>(), ["nope"]);
        assert_eq!((found[0].from, found[0].to), (39, 44));
        assert!(only_rule(&c, &r, "hygiene.broken-link").is_empty());
        // With the whole tree opened, the file above is read as well.
        r.root = Some(&root);
        assert_eq!(only_rule(&c, &r, "hygiene.broken-anchor").len(), 2);
        // A missing file is still a broken link, wherever it is.
        r.blocks = vec![b(0, "Paragraph", "[x](../nowhere.md#a)")];
        assert_eq!(only_rule(&c, &r, "hygiene.broken-link").len(), 1);
    }

    // ---- Fences, URLs, lists ----

    #[test]
    fn an_unclosed_fence_is_flagged_and_a_closed_one_is_not() {
        let (c, _) = checker(None);
        let r = run(vec![b(0, "FencedCode", "```js\nlet a = 1;"), b(20, "FencedCode", "~~~\nx\n~~~"), b(40, "FencedCode", "````\nx\n```")]);
        let rules = r.rules(&c);
        assert_eq!(rules[0], ["hygiene.unclosed-fence"]);
        assert!(rules[1].is_empty());
        assert_eq!(rules[2], ["hygiene.unclosed-fence"]);
        let d = &r.go(&c)[0].diags[0];
        assert_eq!((d.from, d.to), (0, 5));
        assert_eq!(d.fixes[0].changes, vec![Change { from: 16, to: 16, insert: "\n```".into() }]);
    }

    #[test]
    fn a_bare_url_is_flagged_without_its_trailing_punctuation_and_wrapped_ones_are_not() {
        let (c, _) = checker(None);
        let text = "See https://example.com/a(b), and <https://ok.dev/x> or [t](https://ok.dev/y) or `https://code.dev/z`. Also www.example.org.";
        let r = run(vec![b(0, "Paragraph", text)]);
        let found = only_rule(&c, &r, "hygiene.bare-url");
        let seen: Vec<&str> = found.iter().map(|d| &text[d.from as usize..d.to as usize]).collect();
        assert_eq!(seen, ["https://example.com/a(b)", "www.example.org"]);
        assert!(!found[0].fixes[0].safe);
        assert_eq!(found[0].fixes[0].changes.len(), 2);
    }

    #[test]
    fn mixed_list_markers_are_a_hint_with_no_fix_and_nesting_is_not_mixing() {
        let (c, _) = checker(None);
        let r = run(vec![b(0, "List", "- a\n* b\n- c"), b(20, "List", "- a\n  * b\n- c\n\n- ---")]);
        let found = r.go(&c);
        assert_eq!(found[0].diags.len(), 1);
        let d = &found[0].diags[0];
        assert_eq!((d.rule.as_str(), d.from, d.to, d.fixes.len()), ("hygiene.mixed-list-markers", 4, 5, 0));
        assert!(found[1].diags.is_empty());
    }

    // ---- Spelling ----

    #[test]
    fn a_repeated_word_is_flagged_with_a_fix_at_quiet_too() {
        let (c, _) = checker(None);
        let mut r = run(vec![b(0, "Paragraph", "This is the the end. We had had enough.")]);
        r.level = Intensity::Quiet;
        let found = only_rule(&c, &r, "spelling.repeated-word");
        assert_eq!(found.len(), 1);
        let d = &found[0];
        assert_eq!((d.from, d.to, d.kind), (12, 15, DiagKind::Spelling));
        assert_eq!((d.fixes[0].safe, d.fixes[0].changes.clone()), (false, vec![Change { from: 11, to: 15, insert: String::new() }]));
    }

    #[test]
    fn a_misspelling_is_flagged_with_the_top_suggestions_as_unsafe_fixes() {
        let (c, _) = checker(None);
        let r = run(vec![b(0, "Paragraph", "Fix teh word.")]);
        let found = only_rule(&c, &r, "spelling.misspelled");
        assert_eq!(found.len(), 1);
        assert_eq!((found[0].from, found[0].to, found[0].params["word"].as_str()), (4, 7, "teh"));
        let labels: Vec<_> = found[0].fixes.iter().map(|f| (f.params["word"].as_str(), f.safe)).collect();
        assert_eq!(labels, [("the", false), ("tech", false)]);
        assert_eq!(found[0].fixes[0].changes, vec![Change { from: 4, to: 7, insert: "the".into() }]);
    }

    #[test]
    fn code_is_never_flagged() {
        let (c, _) = checker(None);
        let r = run(vec![
            b(0, "Paragraph", "Use `teh the the` and ``teh ` teh`` here."),
            b(50, "FencedCode", "```\nteh teh\n```"),
            b(70, "CodeBlock", "    teh teh"),
            b(90, "List", "- item\n  ```\n  teh teh\n  ```\n- more"),
            b(120, "HTMLBlock", "<div class=\"teh\">teh teh</div>"),
        ]);
        assert!(r.rules(&c).iter().all(|d| d.is_empty()), "{:?}", r.rules(&c));
    }

    #[test]
    fn urls_emails_html_math_link_addresses_digits_and_short_capitals_are_skipped() {
        let (c, _) = checker(None);
        let text = "Visit https://teh.example.com/teh or mail teh@teh.org, <span class=\"teh\">x</span> $teh$ and $$ teh teh $$ [word](teh.md \"teh\") ![word](teh.png) teh2 NASA ABCDE :tehsmile: &teh; [word][teh]";
        let r = run(vec![b(0, "Paragraph", text)]);
        let all = r.go(&c);
        let seen: Vec<_> = all[0].diags.iter().filter(|d| d.rule.starts_with("spelling")).map(|d| &text[d.from as usize..d.to as usize]).collect();
        assert!(seen.is_empty(), "{seen:?}");
        // The same words in plain prose are flagged.
        let plain = run(vec![b(0, "Paragraph", "Plain teh and ABCDEF here.")]);
        assert_eq!(only_rule(&c, &plain, "spelling.misspelled").len(), 2);
    }

    #[test]
    fn offsets_count_utf16_units_so_an_emoji_before_a_misspelling_shifts_it_by_two() {
        let (c, _) = checker(None);
        let r = run(vec![b(0, "Paragraph", "\u{1F600}\u{1F600} café teh end")]);
        let d = &only_rule(&c, &r, "spelling.misspelled")[0];
        // Two emoji are 4 units, then " café " is 6 more.
        assert_eq!((d.from, d.to), (10, 13));
        assert_eq!(d.fixes[0].changes[0].from, 10);
    }

    #[test]
    fn a_word_added_to_the_dictionary_stays_quiet_even_after_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let (c, _) = checker(Some(dir.path()));
        let r = run(vec![b(0, "Paragraph", "Meet Flurbo today.")]);
        assert_eq!(only_rule(&c, &r, "spelling.misspelled").len(), 1);
        c.spell().add_word("flurbo").unwrap();
        assert!(only_rule(&c, &r, "spelling.misspelled").is_empty());
        let (fresh, _) = checker(Some(dir.path()));
        assert!(only_rule(&fresh, &r, "spelling.misspelled").is_empty());
    }

    // ---- Style ----

    #[test]
    fn style_hints_come_at_helpful_only_and_in_english_only() {
        let (c, _) = checker(None);
        let long = vec!["word"; 40].join(" ");
        let text = format!("{long}. It is really fine. The word was written by hand.");
        let mut r = run(vec![b(0, "Paragraph", &text)]);
        let at = |c: &Checker, r: &Run| -> Vec<String> { r.rules(c).remove(0).into_iter().filter(|x| x.starts_with("style.")).collect() };
        r.level = Intensity::Quiet;
        assert!(at(&c, &r).is_empty());
        r.level = Intensity::Helpful;
        let found = at(&c, &r);
        assert!(found.contains(&"style.long-sentence".to_string()) && found.contains(&"style.filler".to_string()) && found.contains(&"style.passive".to_string()), "{found:?}");
        // Not English: the checker has de-DE; no style hints (a misspelling is still reported).
        r.language = "de-DE";
        assert!(at(&c, &r).is_empty());
        r.language = "auto";
        r.families = Families { lint: true, spelling: true, style: false };
        assert!(at(&c, &r).is_empty());
    }

    // ---- Cache ----

    #[test]
    fn unchanged_blocks_are_not_checked_again() {
        let (c, fake) = checker(None);
        let mut r = run(vec![b(0, "Paragraph", "Fix teh word."), b(30, "Paragraph", "Another paragraph here.")]);
        let first = r.go(&c);
        assert_eq!(c.stats(), CacheStats { hits: 0, misses: 2 });
        let asked = fake.asked.load(Ordering::Relaxed);
        assert!(asked > 0);
        // The same blocks again, in another position: answered from the cache, the checker asked nothing.
        r.blocks[0].id = 100;
        r.blocks[1].id = 130;
        let again = r.go(&c);
        assert_eq!(c.stats(), CacheStats { hits: 2, misses: 2 });
        assert_eq!(fake.asked.load(Ordering::Relaxed), asked);
        assert_eq!(first[0].diags, again[0].diags);
        assert_eq!(again[0].id, 100);
        // A changed block, another level or another language is a new question.
        r.blocks[0].text.push_str(" Teh.");
        r.go(&c);
        assert_eq!(c.stats().misses, 3);
        r.level = Intensity::Quiet;
        r.go(&c);
        assert_eq!(c.stats().misses, 5);
        // A word added to the dictionary changes the answer, so the cache does not serve the old one.
        c.spell().add_word("another").unwrap();
        r.go(&c);
        assert_eq!(c.stats().misses, 7);
    }

    #[test]
    fn a_heading_block_is_rechecked_when_the_outline_changes() {
        let (c, _) = checker(None);
        let mut r = run(vec![b(0, "ATXHeading", "### Three")]);
        r.outline = vec![o(0, 3, "Three")];
        assert!(only_rule(&c, &r, "hygiene.heading-jump").is_empty());
        r.outline = vec![o(100, 1, "One"), o(0, 3, "Three")];
        assert_eq!(only_rule(&c, &r, "hygiene.heading-jump").len(), 1);
    }

    #[test]
    fn a_link_is_looked_at_again_on_every_request_because_the_disk_can_change() {
        let (_d, root) = site();
        let (c, _) = checker(None);
        let doc = root.join("docs/main.md");
        let mut r = run(vec![b(0, "Paragraph", "[a](later.md)")]);
        r.doc = Some(&doc);
        assert_eq!(only_rule(&c, &r, "hygiene.broken-link").len(), 1);
        std::fs::write(root.join("docs/later.md"), "x").unwrap();
        assert!(only_rule(&c, &r, "hygiene.broken-link").is_empty());
    }

    #[test]
    fn off_checks_nothing() {
        let (c, _) = checker(None);
        let mut r = run(vec![b(0, "Paragraph", "teh the the ![](x.png)")]);
        r.level = Intensity::Off;
        assert!(r.go(&c)[0].diags.is_empty());
    }

    #[cfg(windows)]
    #[test]
    fn the_windows_checker_flags_teh() {
        let c = Checker::new(SpellService::new(spell::platform_backend(), None));
        if !c.spell().available() {
            eprintln!("SKIPPED: ISpellCheckerFactory is not available on this machine");
            return;
        }
        let r = run(vec![b(0, "Paragraph", "Please fix teh typo here.")]);
        let found = only_rule(&c, &r, "spelling.misspelled");
        assert_eq!(found.len(), 1, "{:?}", c.spell().languages());
        assert_eq!((found[0].from, found[0].to), (11, 14));
        assert!(found[0].fixes.iter().any(|f| f.params["word"] == "the"));
    }

    // ---- Fix round 1 ----

    #[test]
    fn html_ids_and_footnote_targets_are_valid_anchors() {
        let (c, _) = checker(None);
        let mut r = run(vec![b(5, "Paragraph", "[go](#x) [f](#fn-1) [r](#fnref-1) [p](#user-content-x) [no](#y)")]);
        r.outline = vec![o(0, 1, "Intro")];
        assert_eq!(only_rule(&c, &r, "hygiene.broken-anchor").len(), 5);
        r.anchors = scan::extra_anchors("<a id=\"x\"></a>\n\nText[^1].\n\n[^1]: One.\n");
        let found = only_rule(&c, &r, "hygiene.broken-anchor");
        assert_eq!(found.iter().map(|d| d.params["anchor"].as_str()).collect::<Vec<_>>(), ["y"]);
    }

    #[test]
    fn extra_anchors_read_ids_names_and_footnote_labels() {
        let a = scan::extra_anchors("<a id=\"x\"></a> <a name='n'>t</a>\n[^note]: Two.\n    [^no]: indented\n");
        for want in ["x", "user-content-x", "n", "fn-note", "fnref-note", "user-content-fn-note"] {
            assert!(a.iter().any(|v| v == want), "{want} missing in {a:?}");
        }
        assert!(!a.iter().any(|v| v == "fn-no" || v == "fnref-no"));
    }

    #[test]
    fn anchors_in_another_file_include_its_html_ids_and_footnotes() {
        let (_d, root) = site();
        std::fs::write(root.join("docs/other.md"), "# Real heading\n\n<a id=\"deep\"></a>\n\nSee[^1].\n\n[^1]: Note.\n").unwrap();
        let (c, _) = checker(None);
        let doc = root.join("docs/main.md");
        let mut r = run(vec![b(0, "Paragraph", "[a](other.md#deep) [b](other.md#fn-1) [c](other.md#nope)")]);
        r.doc = Some(&doc);
        r.root = Some(&root);
        let found = only_rule(&c, &r, "hygiene.broken-anchor");
        assert_eq!(found.iter().map(|d| d.params["anchor"].as_str()).collect::<Vec<_>>(), ["nope"]);
    }

    #[test]
    fn an_incomplete_outline_makes_no_anchor_jump_or_duplicate_diagnostics_and_caches_nothing() {
        let (c, _) = checker(None);
        let mut r = run(vec![b(0, "ATXHeading", "# One"), b(10, "ATXHeading", "### Three"), b(30, "ATXHeading", "# One"), b(40, "Paragraph", "[x](#nope)")]);
        r.outline = vec![o(0, 1, "One"), o(10, 3, "Three"), o(30, 1, "One")];
        r.complete = false;
        assert!(r.rules(&c).iter().all(|d| d.is_empty()), "{:?}", r.rules(&c));
        r.complete = true;
        let rules = r.rules(&c);
        assert_eq!(rules[1], ["hygiene.heading-jump"]);
        assert_eq!(rules[2], ["hygiene.duplicate-heading"]);
        assert_eq!(rules[3], ["hygiene.broken-anchor"]);
    }

    #[test]
    fn destinations_with_multibyte_text_and_spaces_do_not_panic_and_point_at_the_name() {
        let (_d, root) = site();
        let (c, _) = checker(None);
        let doc = root.join("docs/main.md");
        for (text, want) in [
            ("[a](<  \u{e9}\u{e9}.md>)", "\u{e9}\u{e9}.md"),
            ("[a](<\u{e9}\u{e9}.md  >)", "\u{e9}\u{e9}.md"),
            ("[a](  \u{e9}\u{e9}.md  )", "\u{e9}\u{e9}.md"),
            ("[a](<\u{3000}\u{e9}.md#\u{e9}>)", "\u{e9}.md"),
        ] {
            let mut r = run(vec![b(0, "Paragraph", text)]);
            r.doc = Some(&doc);
            let found = only_rule(&c, &r, "hygiene.broken-link");
            assert_eq!(found.len(), 1, "{text}");
            let units: Vec<u16> = text.encode_utf16().collect();
            assert_eq!(String::from_utf16_lossy(&units[found[0].from as usize..found[0].to as usize]), want, "{text}");
        }
    }

    #[test]
    fn a_panic_in_a_check_gives_no_diagnostics_and_the_next_call_works() {
        let c = Checker::new(SpellService::new(Arc::new(spell::fake::Panics), None));
        let r = run(vec![b(0, "Paragraph", "Some words here."), b(20, "Paragraph", "More words.")]);
        let out = r.go(&c);
        assert_eq!(out.len(), 2);
        assert!(out.iter().all(|d| d.diags.is_empty()));
        let (ok, _) = checker(None);
        assert!(!run(vec![b(0, "Paragraph", "teh")]).go(&ok)[0].diags.is_empty());
    }

    #[test]
    fn a_repeated_word_is_not_found_across_code_or_math() {
        let (c, _) = checker(None);
        let r = run(vec![b(0, "Paragraph", "the `x` the and the $x$ the and the <b>x</b> the, then the  the ok")]);
        let found = only_rule(&c, &r, "spelling.repeated-word");
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].from, 60);
    }

    #[test]
    fn a_hyphenated_word_is_checked_whole_and_by_parts_only_when_the_whole_is_unknown() {
        let (c, _) = checker(None);
        let r = run(vec![b(0, "Paragraph", "A co-op and teh-foo and teh.")]);
        let words: Vec<_> = only_rule(&c, &r, "spelling.misspelled").iter().map(|d| (d.from, d.to)).collect();
        // `co-op` is known whole (its parts `co` and `op` would not be); `teh-foo` is not, so its parts are looked at.
        assert_eq!(words, vec![(12, 15), (24, 27)]);
    }

    #[test]
    fn multibyte_text_around_every_construct_never_panics() {
        let (_d, root) = site();
        let (c, _) = checker(None);
        let doc = root.join("docs/main.md");
        let atoms = ["\u{e9}", "\u{1F600}", "\u{3000}", " ", "[", "](", ")", "<", ">", "`", "$", "#", "*", "-", "_", "!", "[^", "]:", "\n", "http://", "a.md", "\u{2019}", "```", "~~~", "<a id=", "| a |", "1. ", "\u{200b}"];
        let mut seed = 12345u64;
        let mut next = || {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (seed >> 33) as usize
        };
        for round in 0..600 {
            let text: String = (0..(4 + next() % 14)).map(|_| atoms[next() % atoms.len()]).collect();
            for kind in ["Paragraph", "ATXHeading", "List", "Table", "LinkReference", "Blockquote", "FencedCode", "SetextHeading"] {
                let mut r = run(vec![b(0, kind, &text)]);
                r.doc = Some(&doc);
                r.root = Some(&root);
                r.level = Intensity::Helpful;
                r.families = ALL;
                // `check_blocks`, not `check`: a panic caught there would hide the failure.
                let out = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| r.go_uncaught(&c)));
                assert!(out.is_ok(), "round {round}, {kind}: {text:?}");
            }
        }
    }

    #[test]
    fn the_answer_says_which_spell_state_it_used_and_whether_the_checker_was_there() {
        let flaky = spell::fake::Flaky::new();
        let c = Checker::new(SpellService::new(Arc::new(flaky.clone()), None).with_cooldown(std::time::Duration::from_millis(60)));
        let r = run(vec![b(0, "Paragraph", "say teh thing")]);
        let down = r.respond(&c);
        assert!(!down.spell.available);
        flaky.broken.store(false, Ordering::Relaxed);
        std::thread::sleep(std::time::Duration::from_millis(100));
        let up = r.respond(&c);
        assert!(up.spell.available);
        assert!(up.spell.generation > down.spell.generation, "{} !> {}", up.spell.generation, down.spell.generation);
        assert!(up.blocks[0].diags.iter().any(|d| d.rule == "spelling.misspelled"));
        // Without the spelling family there is nothing to be unavailable.
        let mut r = run(vec![b(0, "Paragraph", "say teh thing")]);
        r.families = Families { lint: true, spelling: false, style: false };
        assert!(r.respond(&c).spell.available);
    }

    #[test]
    fn the_parts_of_a_hyphenated_word_are_checked_when_another_part_has_digits() {
        let (c, _) = checker(None);
        let r = run(vec![b(0, "Paragraph", "A teh-2fa case and teh-foo.")]);
        let words: Vec<_> = only_rule(&c, &r, "spelling.misspelled").iter().map(|d| (d.from, d.to)).collect();
        assert_eq!(words, vec![(2, 5), (19, 22)]);
    }
}
