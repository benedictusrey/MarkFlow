//! Clipboard HTML to Markdown (smart paste). Scripts, styles and comments never reach the output.
use htmd::HtmlToMarkdown;

/// Convert `html` to Markdown. Returns an empty string when the conversion fails, so the caller falls back
/// to the plain text on the clipboard.
pub fn convert(html: &str) -> String {
    let converter = HtmlToMarkdown::builder().skip_tags(vec!["script", "style", "head", "meta", "link", "title"]).build();
    converter.convert(html).map(|s| s.trim().to_string()).unwrap_or_default()
}

/// Runs off the main thread: a large paste must not freeze the window.
#[tauri::command]
pub async fn html_to_markdown(html: String) -> String {
    tauri::async_runtime::spawn_blocking(move || convert(&html)).await.unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bold_becomes_strong_marks() {
        assert_eq!(convert("<b>x</b>"), "**x**");
    }

    #[test]
    fn links_and_lists_convert() {
        assert_eq!(convert("<a href=\"https://a.example/\">site</a>"), "[site](https://a.example/)");
        let md = convert("<ul><li>one</li><li>two</li></ul>");
        assert!(md.contains("one") && md.contains("two"), "{md}");
        assert!(md.lines().all(|l| l.starts_with('*') || l.starts_with('-')), "{md}");
    }

    #[test]
    fn tables_keep_their_text() {
        let md = convert("<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>");
        for cell in ["A", "B", "1", "2"] {
            assert!(md.contains(cell), "{md}");
        }
    }

    #[test]
    fn scripts_styles_and_comments_are_dropped() {
        let md = convert("<style>p{color:red}</style><script>alert(1)</script><!-- note --><p>kept</p>");
        assert_eq!(md, "kept");
    }

    #[test]
    fn empty_html_gives_empty_markdown() {
        assert_eq!(convert(""), "");
    }
}
