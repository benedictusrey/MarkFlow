# Vendored specification test data

These files are test inputs only. They are not compiled into MarkFlow.

| File | Source | Licence |
|---|---|---|
| `commonmark-0.31.2.json` | CommonMark 0.31.2 `spec.json`, <https://spec.commonmark.org/0.31.2/spec.json> (John MacFarlane and contributors) | CC-BY-SA 4.0 |
| `gfm-extensions.json` | The extension sections (Tables, Task list items, Strikethrough, Autolinks, Disallowed Raw HTML) of GitHub Flavored Markdown spec 0.29, `test/spec.txt` in <https://github.com/github/cmark-gfm>, converted to JSON (examples only, `→` turned into a tab). The `tag` field is the example's tag in the source (`disabled` marks examples the spec itself switches off). | CC-BY-SA 4.0 |

CC-BY-SA 4.0: <https://creativecommons.org/licenses/by-sa/4.0/>. The examples are unchanged apart from the JSON
conversion described above.

`src-tauri/tests/spec.rs` runs every example against `markflow_lib::render::markdown::comrak_options`.
