//! The core without a window, for the Linux app: Electron draws the window (`electron/`) and starts `markflow-core`
//! beside it. One JSON object per line, in on stdin and out on stdout. The commands, their permissions and the files
//! they may touch are exactly those of the windowed app; the end of stdin (the shell is gone) writes unsaved work to
//! recovery and ends the process.
use crate::host::Rt;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, LazyLock, Mutex};
use tauri::ipc::{CallbackFn, InvokeBody, InvokeResponse, InvokeResponseBody};
use tauri::{Listener, Manager};

/// The events the page listens to; everything the core emits under these names goes to the shell.
pub const FORWARDED: [&str; 4] = [crate::doc::watch::CHANGED_EVENT, crate::workspace::watch::CHANGED_EVENT, crate::platform::jumplist::TASK_EVENT, crate::OPEN_PATHS_EVENT];

/// What the shell sends.
#[derive(Debug, Deserialize)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum In {
    /// The page called a command. `args` is its JSON, or `bytes` (base64) a raw body.
    Invoke {
        id: u64,
        cmd: String,
        #[serde(default)]
        args: Value,
        bytes: Option<String>,
        #[serde(default)]
        headers: HashMap<String, String>,
    },
    /// Files dropped on the window: usable from now on, as in the windowed app.
    Drop { id: u64, paths: Vec<PathBuf> },
    /// A second launch, with its arguments after the program name.
    Launch { args: Vec<String>, cwd: PathBuf },
    /// May the page show this picture?
    Asset { id: u64, path: PathBuf },
    /// The page is loading (again): what it had running stops.
    Load,
    /// The answer to an `ask`.
    Reply { id: u64, value: Value },
}

/// One line out. A write that fails means the shell is gone; the end of stdin deals with that.
fn send(line: &str) {
    let mut out = std::io::stdout().lock();
    let _ = out.write_all(line.as_bytes()).and_then(|()| out.write_all(b"\n")).and_then(|()| out.flush());
}

/// `body` is already JSON text, so a large document is not parsed again only to be written again.
fn result_line(id: u64, response: InvokeResponse) -> String {
    match response {
        InvokeResponse::Ok(InvokeResponseBody::Json(body)) => format!(r#"{{"t":"result","id":{id},"ok":{body}}}"#),
        InvokeResponse::Ok(InvokeResponseBody::Raw(bytes)) => json!({ "t": "result", "id": id, "bytes": STANDARD.encode(bytes) }).to_string(),
        InvokeResponse::Err(e) => json!({ "t": "result", "id": id, "err": e.0 }).to_string(),
    }
}

static WAITING: LazyLock<Mutex<HashMap<u64, mpsc::Sender<Value>>>> = LazyLock::new(Default::default);

/// Have the shell do something only a window can (a file dialog, a PDF) and wait for its answer. Blocks: call it from
/// a blocking task. `None` when the shell has gone.
pub fn ask(what: &str, args: Value) -> Option<Value> {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = mpsc::channel();
    WAITING.lock().ok()?.insert(id, tx);
    send(&json!({ "t": "ask", "id": id, "what": what, "args": args }).to_string());
    rx.recv().ok()
}

fn handle(app: &crate::host::AppHandle, msg: In) {
    match msg {
        In::Invoke { id, cmd, args, bytes, headers } => {
            let Some(page) = app.get_webview_window("main") else { return };
            let body = match bytes.map(|b| STANDARD.decode(b)) {
                Some(Ok(raw)) => InvokeBody::Raw(raw),
                Some(Err(e)) => return send(&json!({ "t": "result", "id": id, "err": e.to_string() }).to_string()),
                None => InvokeBody::Json(args),
            };
            let headers = headers.iter().filter_map(|(k, v)| Some((k.parse().ok()?, v.parse().ok()?))).collect();
            let request = tauri::webview::InvokeRequest {
                cmd,
                callback: CallbackFn(0),
                error: CallbackFn(1),
                url: "tauri://localhost".parse().expect("a fixed address"),
                body,
                headers,
                invoke_key: tauri::test::INVOKE_KEY.to_string(),
            };
            let page: &tauri::Webview<Rt> = page.as_ref();
            page.clone().on_message(request, Box::new(move |_, _, response, _, _| send(&result_line(id, response))));
        }
        In::Drop { id, paths } => {
            crate::note_dropped(app, &paths);
            send(&json!({ "t": "result", "id": id, "ok": null }).to_string());
        }
        In::Launch { args, cwd } => crate::second_launch(app, args, &cwd),
        In::Asset { id, path } => {
            let ok = app.asset_protocol_scope().is_allowed(path);
            send(&json!({ "t": "result", "id": id, "ok": ok }).to_string());
        }
        In::Load => crate::page_is_loading(app),
        In::Reply { id, value } => {
            if let Some(tx) = WAITING.lock().ok().and_then(|mut w| w.remove(&id)) {
                let _ = tx.send(value);
            }
        }
    }
}

fn read_shell(app: crate::host::AppHandle) {
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        match serde_json::from_str::<In>(&line) {
            Ok(msg) => handle(&app, msg),
            Err(e) => eprintln!("markflow-core: a line from the shell was not understood ({e})"),
        }
    }
    crate::flush_recovery(&app);
    std::process::exit(0);
}

pub fn run() {
    let builder = tauri::test::mock_builder()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .channel_interceptor(|_, id, index, body| {
            if let InvokeResponseBody::Json(message) = body {
                send(&format!(r#"{{"t":"channel","id":{},"index":{index},"message":{message}}}"#, id.0));
            }
            true
        })
        .setup(|app| {
            crate::manage_state(app, false)?;
            for name in FORWARDED {
                app.listen_any(name, move |e| send(&format!(r#"{{"t":"event","name":"{name}","payload":{}}}"#, e.payload())));
            }
            let handle = app.handle().clone();
            std::thread::spawn(move || read_shell(handle));
            Ok(())
        })
        .invoke_handler(crate::command_handler());
    builder.build(tauri::generate_context!()).expect("error while building MarkFlow").run(|_, _| {});
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_shells_lines_are_understood() {
        let m: In = serde_json::from_str(r#"{"t":"invoke","id":7,"cmd":"doc_open","args":{"path":"/a b/é#.md"}}"#).unwrap();
        assert!(matches!(m, In::Invoke { id: 7, bytes: None, ref args, .. } if args["path"] == "/a b/é#.md"));
        let m: In = serde_json::from_str(r#"{"t":"invoke","id":8,"cmd":"image_save","bytes":"AAE=","headers":{"x-doc-path":"a"}}"#).unwrap();
        assert!(matches!(m, In::Invoke { bytes: Some(ref b), .. } if b == "AAE="));
        assert!(matches!(serde_json::from_str(r#"{"t":"load"}"#).unwrap(), In::Load));
        assert!(matches!(serde_json::from_str(r#"{"t":"reply","id":1,"value":["/x.md"]}"#).unwrap(), In::Reply { id: 1, .. }));
    }

    #[test]
    fn results_are_one_line_of_json() {
        let ok = result_line(3, InvokeResponse::Ok(InvokeResponseBody::Json(serde_json::to_string("a\nb").unwrap())));
        assert!(!ok.contains('\n'));
        assert_eq!(serde_json::from_str::<Value>(&ok).unwrap()["ok"], "a\nb");
        let err = result_line(4, InvokeResponse::Err(tauri::ipc::InvokeError(json!({"kind":"notFound"}))));
        assert_eq!(serde_json::from_str::<Value>(&err).unwrap()["err"]["kind"], "notFound");
    }

    /// An event the page waits for that is not forwarded would simply never arrive on Linux.
    #[test]
    fn every_event_the_page_listens_to_is_forwarded() {
        for source in [include_str!("../../src/lib/ipc/api.ts"), include_str!("../../src/lib/ipc/workspace.ts")] {
            for name in source.split('\'').filter(|s| s.contains("://") && !s.contains(' ') && !s.starts_with("http")) {
                assert!(FORWARDED.contains(&name), "{name} is not in FORWARDED");
            }
        }
    }
}
