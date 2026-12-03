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
pub fn on_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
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
