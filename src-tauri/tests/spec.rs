//! CommonMark 0.31.2 and GFM extension spec examples against the comrak options MarkFlow renders with.
//! Each example runs with sourcepos and header ids off. CommonMark examples run with every extension off;
//! a GFM section runs with only its own extension on.
use comrak::{markdown_to_html, Options};
use markflow_lib::render::markdown::{comrak_options, RenderOpts};
use serde::Deserialize;

#[derive(Deserialize)]
struct Example {
    markdown: String,
    html: String,
    example: u32,
    section: String,
    #[serde(default)]
    extension: String,
    #[serde(default)]
    tag: String,
}

/// Examples not run, with the reason. Empty for CommonMark.
const COMMONMARK_SKIPS: &[(u32, &str)] = &[];
/// GFM examples not run, with the reason.
const GFM_SKIPS: &[(u32, &str)] = &[];

fn base() -> Options<'static> {
    let mut o = comrak_options(&RenderOpts { sourcepos: false, front_matter: false, ..RenderOpts::default() });
    // MarkFlow's own options turn extensions on; the spec runs start from none.
    o.extension = Default::default();
    o
}

fn options_for(ext: &str) -> Options<'static> {
    let mut o = base();
    match ext {
        "" => {}
        "table" => o.extension.table = true,
        "tasklist" => o.extension.tasklist = true,
        "strikethrough" => o.extension.strikethrough = true,
        "autolink" => o.extension.autolink = true,
        "tagfilter" => o.extension.tagfilter = true,
        other => panic!("unknown extension {other}"),
    }
    o
}

/// The comparison the spec runners use: whitespace between tags does not matter.
fn normalize(html: &str) -> String {
    let s = html.replace("\r\n", "\n");
    let mut out = String::with_capacity(s.len());
    let mut pending_ws = String::new();
    let mut prev_gt = false;
    for c in s.chars() {
        if c.is_whitespace() && (prev_gt || !pending_ws.is_empty()) {
            pending_ws.push(c);
            continue;
        }
        if c == '<' && !pending_ws.is_empty() {
            pending_ws.clear();
        } else if !pending_ws.is_empty() {
            out.push_str(&pending_ws);
            pending_ws.clear();
        }
        prev_gt = c == '>';
        out.push(c);
    }
    out.push_str(&pending_ws);
    out.trim().to_owned()
}

fn run(name: &str, examples: &[Example], skips: &[(u32, &str)], ext_of: impl Fn(&Example) -> String) {
    let (mut pass, mut skipped) = (0, 0);
    let mut failures = Vec::new();
    for ex in examples {
        if skips.iter().any(|(n, _)| *n == ex.example) || ex.tag == "disabled" {
            skipped += 1;
            continue;
        }
        let got = markdown_to_html(&ex.markdown, &options_for(&ext_of(ex)));
        if normalize(&got) == normalize(&ex.html) {
            pass += 1;
        } else {
            failures.push(format!("#{} ({})\n--- markdown\n{:?}\n--- expected\n{:?}\n--- got\n{:?}", ex.example, ex.section, ex.markdown, ex.html, got));
        }
    }
    eprintln!("{name}: {pass} passed, {skipped} skipped, {} failed of {}", failures.len(), examples.len());
    assert!(failures.is_empty(), "{} {name} examples failed:\n{}", failures.len(), failures.join("\n\n"));
}

#[test]
fn commonmark_0_31_2() {
    let examples: Vec<Example> = serde_json::from_str(include_str!("spec/commonmark-0.31.2.json")).unwrap();
    assert_eq!(examples.len(), 652);
    run("CommonMark 0.31.2", &examples, COMMONMARK_SKIPS, |_| String::new());
}

#[test]
fn gfm_extensions() {
    let examples: Vec<Example> = serde_json::from_str(include_str!("spec/gfm-extensions.json")).unwrap();
    assert_eq!(examples.len(), 24);
    run("GFM extensions", &examples, GFM_SKIPS, |e| e.extension.clone());
}
