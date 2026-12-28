// Runs right after the loading screen's elements: once its image is in, asks
// the app to show the window, which waits hidden so it never opens blank.
// Not in an animation frame, which a hidden window may not get.
(function () {
  var tauri = window.__TAURI_INTERNALS__;
  if (!tauri) return;
  var background = document.documentElement.style.getPropertyValue("--splash-bg");
  function ready() {
    tauri.invoke("main_window_ready", { background: background }).catch(function (error) {
      // The app shows the window by itself after a moment.
      console.error("Failed to show the window", error);
    });
  }
  var image = document.querySelector("#splash img");
  if (!image || image.complete) {
    ready();
  } else {
    image.addEventListener("load", ready, { once: true });
    image.addEventListener("error", ready, { once: true });
  }
})();
