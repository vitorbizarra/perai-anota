/**
 * Running on a phone or tablet (the Android build). There the app has one
 * screen instead of a window: the sidebar is a drawer, there are no tabs, and
 * what only a desktop has (the tray, quick capture, updates, AI assistants'
 * settings, printing) is left out.
 */
export const IS_MOBILE = /Android|iPhone|iPad/i.test(navigator.userAgent);
