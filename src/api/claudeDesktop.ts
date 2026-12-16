import { invoke } from "@tauri-apps/api/core";

/**
 * Mirrors `claude_desktop::Status` in Rust. "outdated": connected to another
 * executable, e.g. after the app moved; "invalid": Claude's settings file
 * cannot be read, so the app does not touch it.
 */
export type ClaudeDesktopStatus = "notFound" | "disconnected" | "outdated" | "connected" | "invalid";

export function claudeDesktopStatus(): Promise<ClaudeDesktopStatus> {
  return invoke("claude_desktop_status");
}

/** Adds the app's MCP server to Claude Desktop's settings; Claude reads them when it opens. */
export function connectClaudeDesktop(): Promise<ClaudeDesktopStatus> {
  return invoke("connect_claude_desktop");
}

export function disconnectClaudeDesktop(): Promise<ClaudeDesktopStatus> {
  return invoke("disconnect_claude_desktop");
}
