//! ammonia allow-list for rendered Markdown (raw HTML in a document is untrusted).
use ammonia::Builder;
use std::borrow::Cow;
use std::collections::HashSet;
use std::sync::OnceLock;

fn set<const N: usize>(items: [&'static str; N]) -> HashSet<&'static str> {
    items.into_iter().collect()
}

/// Classes comrak and the preview rely on, per element. `language-*` on code is handled separately.
fn class_ok(tag: &str, class: &str) -> bool {
    match tag {
        "code" | "pre" => class.starts_with("language-") && class.len() < 64 && class[9..].chars().all(|c| c.is_ascii_alphanumeric() || "-_+#.".contains(c)),
        "div" => class == "markdown-alert" || (class.starts_with("markdown-alert-") && class[15..].chars().all(|c| c.is_ascii_lowercase())),
        "p" => class == "markdown-alert-title",
        "a" => matches!(class, "anchor" | "footnote-backref"),
        "sup" => class == "footnote-ref",
        "section" => class == "footnotes",
        "ul" | "ol" => class == "contains-task-list",
        "li" => class == "task-list-item",
        "input" => class == "task-list-item-checkbox",
        _ => false,
    }
}

/// Every id from the document is namespaced so it cannot shadow the app's own elements or globals.
const ID_PREFIX: &str = "user-content-";

fn builder() -> &'static Builder<'static> {
    static B: OnceLock<Builder<'static>> = OnceLock::new();
    B.get_or_init(|| {
        let mut b = Builder::default();
        b.add_tags(["input", "mark", "figure", "figcaption", "section"]);
        b.link_rel(Some("noopener noreferrer"));
        // `data` is only kept for images below; every other element loses such a URL in the filter.
        b.url_schemes(set(["http", "https", "mailto", "data"]));
        b.add_generic_attributes(["data-sourcepos", "data-math-style"]);
        b.add_tag_attributes("a", ["id", "class", "aria-hidden", "data-footnote-backref", "data-footnote-ref", "data-wikilink"]);
        for h in ["h1", "h2", "h3", "h4", "h5", "h6", "li", "sup"] {
            b.add_tag_attributes(h, ["id", "class"]);
        }
        b.add_tag_attributes("section", ["class", "data-footnotes"]);
        b.add_tag_attributes("ul", ["class"]);
        b.add_tag_attributes("ol", ["class"]);
        b.add_tag_attributes("div", ["class"]);
        b.add_tag_attributes("p", ["class"]);
        b.add_tag_attributes("code", ["class"]);
        b.add_tag_attributes("pre", ["class"]);
        b.add_tag_attributes("input", ["type", "checked", "disabled", "class"]);
        b.add_tag_attributes("img", ["width", "height"]);
        b.add_tag_attributes("td", ["align"]);
        b.add_tag_attributes("th", ["align"]);
        b.add_tag_attributes("details", ["open"]);
        // ammonia allows `title` and `alt` on images by default; anything it lets through is checked once more here.
        b.attribute_filter(|tag, attr, value| -> Option<Cow<'_, str>> {
            match attr {
                "class" => {
                    let kept: Vec<&str> = value.split_whitespace().filter(|c| class_ok(tag, c)).collect();
                    (!kept.is_empty()).then(|| Cow::Owned(kept.join(" ")))
                }
                "href" | "src" => {
                    // In-document links follow the prefixed ids below.
                    if attr == "href" && value.len() > 1 && value.starts_with('#') {
                        return Some(Cow::Owned(format!("#{ID_PREFIX}{}", &value[1..])));
                    }
                    let v = value.trim_start();
                    let is_data = v.len() >= 5 && v[..5].eq_ignore_ascii_case("data:");
                    if !is_data {
                        return Some(Cow::Borrowed(value));
                    }
                    let lower = v.to_ascii_lowercase();
                    let ok = tag == "img"
                        && attr == "src"
                        && ["png", "jpeg", "jpg", "gif", "webp", "avif", "bmp"].iter().any(|t| lower.starts_with(&format!("data:image/{t}")));
                    ok.then(|| Cow::Borrowed(value))
                }
                "type" if tag == "input" => (value == "checkbox").then(|| Cow::Borrowed(value)),
                "align" => matches!(value, "left" | "center" | "right").then(|| Cow::Borrowed(value)),
                "width" | "height" => (!value.is_empty() && value.len() < 8 && value.chars().all(|c| c.is_ascii_digit())).then(|| Cow::Borrowed(value)),
                "id" => (value.len() < 256 && !value.chars().any(char::is_whitespace)).then(|| Cow::Owned(format!("{ID_PREFIX}{value}"))),
                "data-math-style" => matches!(value, "inline" | "display").then(|| Cow::Borrowed(value)),
                _ => Some(Cow::Borrowed(value)),
            }
        });
        // Checkboxes in task lists are display only.
        b.set_tag_attribute_value("input", "disabled", "");
        b
    })
}

/// Strip everything unsafe from `html`: scripts, styles, frames, event handlers, `javascript:`-style URLs.
pub fn sanitize_html(html: &str) -> String {
    builder().clean(html).to_string()
}

#[cfg(test)]
mod tests {
    use super::sanitize_html as s;

    #[test]
    fn strips_scripts_and_frames() {
        assert_eq!(s("<p>a</p><script>alert(1)</script>"), "<p>a</p>");
        assert_eq!(s("<style>p{}</style><p>a</p>"), "<p>a</p>");
        assert!(!s("<iframe src=\"https://e.com\"></iframe>x").contains("iframe"));
        assert!(!s("<object data=x></object><embed src=x>").contains("object"));
        let svg = s("<svg><script>alert(1)</script></svg>");
        assert!(!svg.contains("script") && !svg.contains("alert"), "{svg}");
    }

    #[test]
    fn strips_event_handlers_and_style() {
        let h = s("<img src=x onerror=alert(1)>");
        assert!(h.contains("<img") && !h.contains("onerror") && !h.contains("alert"), "{h}");
        let h = s("<p onclick=\"x()\" style=\"color:red\" onmouseover=y>t</p>");
        assert_eq!(h, "<p>t</p>");
        let h = s("<div style=\"width:expression(alert(1))\">t</div>");
        assert!(!h.contains("expression") && !h.contains("style"), "{h}");
    }

    #[test]
    fn strips_dangerous_urls() {
        for href in ["javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "java\tscript:alert(1)", "vbscript:x", "data:text/html,<script>alert(1)</script>", "&#106;avascript:alert(1)"] {
            let h = s(&format!("<a href=\"{href}\">x</a>"));
            assert!(!h.to_lowercase().contains("script:") && !h.contains("data:"), "{href} -> {h}");
        }
    }

    #[test]
    fn images_keep_safe_attributes_and_data_images_only() {
        let h = s("<img src=\"a.png\" alt=\"A\" title=\"T\" width=\"10\" height=\"5\" onload=x>");
        assert!(h.contains("src=\"a.png\"") && h.contains("alt=\"A\"") && h.contains("title=\"T\"") && h.contains("width=\"10\"") && h.contains("height=\"5\""), "{h}");
        assert!(!h.contains("onload"));
        assert!(s("<img src=\"data:image/png;base64,AAAA\">").contains("data:image/png"));
        assert!(!s("<img src=\"data:image/svg+xml;base64,AAAA\">").contains("src="));
        assert!(!s("<img src=\"data:text/html,x\">").contains("src="));
        assert!(!s("<img src=\"javascript:alert(1)\">").contains("javascript"));
    }

    #[test]
    fn links_get_rel() {
        let h = s("<a href=\"https://e.com\" target=\"_blank\">x</a>");
        assert!(h.contains("rel=\"noopener noreferrer\"") && !h.contains("target"), "{h}");
    }

    #[test]
    fn classes_are_limited() {
        assert!(s("<pre><code class=\"language-rust\">x</code></pre>").contains("class=\"language-rust\""));
        let h = s("<code class=\"language-rust evil\">x</code>");
        assert!(h.contains("class=\"language-rust\""), "{h}");
        assert!(!s("<p class=\"x\">a</p>").contains("class"));
        assert!(s("<div class=\"markdown-alert markdown-alert-note\"><p class=\"markdown-alert-title\">Note</p></div>").contains("markdown-alert-note"));
        assert!(!s("<span class=\"katex\">x</span>").contains("class"));
    }

    #[test]
    fn keeps_structure_markers() {
        let h = s("<p data-sourcepos=\"1:1-1:3\">a</p><span data-math-style=\"inline\">x</span><span data-math-style=\"bad\">x</span>");
        assert!(h.contains("data-sourcepos=\"1:1-1:3\"") && h.contains("data-math-style=\"inline\""), "{h}");
        assert!(!h.contains("\"bad\""));
        assert!(s("<details open><summary>S</summary>x</details>").contains("<details open"));
        let h = s("<input type=\"checkbox\" checked=\"\" disabled=\"\"><input type=\"text\" value=\"x\">");
        assert!(h.contains("type=\"checkbox\"") && h.contains("checked") && h.contains("disabled") && !h.contains("text"), "{h}");
    }
}
