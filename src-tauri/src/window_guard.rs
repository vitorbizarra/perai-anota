//! Keeps the main window closable and alive when its page stops responding.
//!
//! The page listens for close requests to write pending edits first, so Tauri
//! waits for it before closing. A crashed or hung page never answers, which
//! left a blank window that only the Task Manager could close.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{Manager, Runtime, State, Window, WindowEvent};

/// How long the page has to acknowledge a close request before the window
/// closes anyway. Edits are saved at every pause in typing, so at most the
/// last few keystrokes are lost.
const CLOSE_TIMEOUT: Duration = Duration::from_secs(3);

/// The acknowledgement and the close request travel separately, so one may
/// be seen before the other: an acknowledgement this close before the
/// request still counts as its answer.
const ACK_SLACK: Duration = Duration::from_secs(1);

/// When the page last acknowledged a close request.
#[derive(Default)]
pub struct CloseAck(Mutex<Option<Instant>>);

/// Called by the page once it has written pending edits for a close request.
#[tauri::command]
pub fn acknowledge_close(ack: State<'_, CloseAck>) {
    *ack.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
}

/// Closes the window if the page leaves a close request unanswered.
/// Only the main window: the quick capture window closes without asking.
/// Closing the main window for good quits the app, even while the quick
/// capture window, hidden, is still open.
pub fn on_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if window.label() != "main" {
        return;
    }
    if matches!(event, WindowEvent::Destroyed) {
        window.app_handle().exit(0);
        return;
    }
    if !matches!(event, WindowEvent::CloseRequested { .. }) {
        return;
    }
    let requested = Instant::now();
    let window = window.clone();
    std::thread::spawn(move || {
        std::thread::sleep(CLOSE_TIMEOUT);
        let Some(state) = window.try_state::<CloseAck>() else {
            return;
        };
        let ack = *state.0.lock().unwrap_or_else(|e| e.into_inner());
        let answered = ack.is_some_and(|at| at + ACK_SLACK >= requested);
        if !answered {
            eprintln!("perai-anota: the page did not answer the close request, closing anyway");
            let _ = window.destroy();
        }
    });
}

/// Reloads the page when its WebView2 renderer crashes or hangs, instead of
/// leaving the window blank.
#[cfg(windows)]
pub fn reload_on_renderer_failure<R: Runtime>(webview: &tauri::WebviewWindow<R>) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PROCESS_FAILED_KIND, COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE,
    };
    use webview2_com::ProcessFailedEventHandler;

    let result = webview.with_webview(|platform| unsafe {
        let Ok(core) = platform.controller().CoreWebView2() else {
            eprintln!("perai-anota: cannot reach the WebView2 to watch for crashes");
            return;
        };
        let handler = ProcessFailedEventHandler::create(Box::new(|sender, args| {
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            if let Some(args) = args {
                args.ProcessFailedKind(&mut kind)?;
            }
            if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE
            {
                eprintln!("perai-anota: the page stopped ({kind:?}), reloading it");
                if let Some(sender) = sender {
                    sender.Reload()?;
                }
            }
            Ok(())
        }));
        let mut token = 0;
        if let Err(e) = core.add_ProcessFailed(&handler, &mut token) {
            eprintln!("perai-anota: cannot watch the WebView2 for crashes: {e}");
        }
    });
    if let Err(e) = result {
        eprintln!("perai-anota: cannot reach the WebView2 to watch for crashes: {e}");
    }
}

#[cfg(not(windows))]
pub fn reload_on_renderer_failure<R: Runtime>(_webview: &tauri::WebviewWindow<R>) {}
