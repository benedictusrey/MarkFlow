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

/// SVG elements Mermaid draws with. No `foreignObject`, `use`, `image`, `style`, `script` or animation element.
pub const SVG_TAGS: &[&str] = &[
    "svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan", "textPath", "defs", "marker", "title", "desc",
    "linearGradient", "radialGradient", "stop", "clipPath", "pattern", "symbol",
];
/// SVG attributes kept (html5ever gives SVG attribute names their camel case).
pub const SVG_ATTRS: &[&str] = &[
    "id", "class", "style", "viewBox", "width", "height", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "d", "points",
    "transform", "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-dasharray", "stroke-dashoffset", "stroke-linecap",
    "stroke-linejoin", "stroke-miterlimit", "stroke-opacity", "opacity", "font-family", "font-size", "font-weight", "font-style", "text-anchor",
    "dominant-baseline", "alignment-baseline", "baseline-shift", "letter-spacing", "dx", "dy", "refX", "refY", "markerWidth", "markerHeight",
    "markerUnits", "orient", "marker-start", "marker-mid", "marker-end", "offset", "stop-color", "stop-opacity", "gradientUnits",
    "gradientTransform", "patternUnits", "patternTransform", "clip-path", "clipPathUnits", "preserveAspectRatio", "visibility", "display",
    "role", "aria-roledescription", "aria-labelledby", "aria-describedby", "aria-label", "aria-hidden", "text-decoration", "writing-mode",
    "spreadMethod", "lengthAdjust", "textLength",
];
/// MathML (Core) elements KaTeX writes with `output: 'mathml'`. No `annotation-xml` (it can hold HTML or SVG).
pub const MATHML_TAGS: &[&str] = &[
    "math", "semantics", "annotation", "mrow", "mi", "mo", "mn", "ms", "mtext", "mspace", "msup", "msub", "msubsup", "mfrac", "msqrt", "mroot",
    "mover", "munder", "munderover", "mtable", "mtr", "mtd", "mlabeledtr", "mstyle", "mpadded", "mphantom", "menclose", "merror", "mprescripts",
    "mmultiscripts", "none",
];
pub const MATHML_ATTRS: &[&str] = &[
    "display", "mathvariant", "stretchy", "fence", "separator", "lspace", "rspace", "minsize", "maxsize", "movablelimits", "largeop", "symmetric",
    "accent", "accentunder", "linethickness", "columnalign", "rowalign", "columnspacing", "rowspacing", "columnlines", "rowlines", "frame",
    "framespacing", "equalrows", "equalcolumns", "scriptlevel", "displaystyle", "width", "height", "depth", "voffset", "encoding", "notation",
    "mathcolor", "mathbackground", "columnspan", "rowspan", "align", "side", "class",
];

/// Classes an exported page keeps beyond the preview's: highlight tokens, KaTeX's wrappers, render notes, diagram classes.
fn export_class_ok(tag: &str, class: &str) -> bool {
    let ident = |c: &str| !c.is_empty() && c.len() <= 64 && c.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_');
    class_ok(tag, class)
        || match tag {
            "span" => {
                (class.starts_with("tok-") && ident(class))
                    || matches!(class, "katex" | "katex-display" | "katex-mathml" | "mf-render-error" | "mf-render-note")
            }
            "pre" => class == "mf-render-error",
            t if SVG_TAGS.contains(&t) || MATHML_TAGS.contains(&t) => ident(class),
            _ => false,
        }
}

/// An SVG or MathML attribute value: never script, never an outside address. `url()` may only point into the document.
fn foreign_value_ok(attr: &str, value: &str) -> bool {
    let lower = value.to_ascii_lowercase();
    if value.len() > 100_000 || lower.contains("javascript:") || lower.contains("expression") || lower.contains('\\') {
        return false;
    }
    if attr == "style" {
        return crate::render::export_html::css_safe(value);
    }
    // `url(#id)` only.
    let mut rest = lower.as_str();
    while let Some(i) = rest.find("url(") {
        let after = rest[i + 4..].trim_start().trim_start_matches(['"', '\'']);
        if !after.starts_with('#') {
            return false;
        }
        rest = &rest[i + 4..];
    }
    true
}

fn base_builder(export: bool) -> Builder<'static> {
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
    if export {
        b.add_tags(SVG_TAGS.iter().copied());
        b.add_tags(MATHML_TAGS.iter().copied());
        for t in SVG_TAGS {
            b.add_tag_attributes(*t, SVG_ATTRS.iter().copied());
        }
        for t in MATHML_TAGS {
            b.add_tag_attributes(*t, MATHML_ATTRS.iter().copied());
        }
        b.add_tag_attributes("span", ["class", "data-mf-key"]);
        b.add_tag_attributes("pre", ["data-mf-kind", "data-mf-key"]);
        b.add_tag_attributes("code", ["data-mf-key"]);
    }
    // ammonia allows `title` and `alt` on images by default; anything it lets through is checked once more here.
    b.attribute_filter(move |tag, attr, value| -> Option<Cow<'_, str>> {
        let foreign = export && (SVG_TAGS.contains(&tag) || MATHML_TAGS.contains(&tag));
        match attr {
            "class" => {
                let ok = |c: &&str| if export { export_class_ok(tag, c) } else { class_ok(tag, c) };
                let kept: Vec<&str> = value.split_whitespace().filter(ok).collect();
                (!kept.is_empty()).then(|| Cow::Owned(kept.join(" ")))
            }
            "href" | "src" => {
                // In-document links follow the prefixed ids below (an export keeps ids as they are).
                if attr == "href" && value.len() > 1 && value.starts_with('#') {
                    return Some(if export { Cow::Borrowed(value) } else { Cow::Owned(format!("#{ID_PREFIX}{}", &value[1..])) });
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
            "align" if !foreign => matches!(value, "left" | "center" | "right").then(|| Cow::Borrowed(value)),
            "width" | "height" if !foreign => (!value.is_empty() && value.len() < 8 && value.chars().all(|c| c.is_ascii_digit())).then(|| Cow::Borrowed(value)),
            "id" => {
                let ok = value.len() < 256 && !value.chars().any(char::is_whitespace);
                // An exported page has no app around it: ids stay as they are, so diagrams' `url(#id)` and style rules still find them.
                (ok).then(|| if export { Cow::Borrowed(value) } else { Cow::Owned(format!("{ID_PREFIX}{value}")) })
            }
            "data-math-style" => matches!(value, "inline" | "display").then(|| Cow::Borrowed(value)),
            "data-mf-kind" => (value == "diagram").then(|| Cow::Borrowed(value)),
            "data-mf-key" => (value.len() < 64 && value.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == ':')).then(|| Cow::Borrowed(value)),
            _ if foreign => foreign_value_ok(attr, value).then(|| Cow::Borrowed(value)),
            _ => Some(Cow::Borrowed(value)),
        }
    });
    // Checkboxes in task lists are display only.
    b.set_tag_attribute_value("input", "disabled", "");
    b
}

fn builder() -> &'static Builder<'static> {
    static B: OnceLock<Builder<'static>> = OnceLock::new();
    B.get_or_init(|| base_builder(false))
}

fn export_builder() -> &'static Builder<'static> {
    static B: OnceLock<Builder<'static>> = OnceLock::new();
    B.get_or_init(|| base_builder(true))
}

/// Strip everything unsafe from `html`: scripts, styles, frames, event handlers, `javascript:`-style URLs.
pub fn sanitize_html(html: &str) -> String {
    builder().clean(html).to_string()
}

/// Strip everything unsafe from HTML on its way into an exported file. The preview's rules, plus the SVG and MathML
/// Mermaid and KaTeX write (R132); still no script, handler, frame, `javascript:` or `data:` link, or `foreignObject`.
pub fn sanitize_export(html: &str) -> String {
    export_builder().clean(html).to_string()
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
