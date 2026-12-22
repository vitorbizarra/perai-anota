import { invoke } from "@tauri-apps/api/core";

/** Assistants that install an MCP server from a link. */
export type LinkAssistant = "vscode" | "cursor" | "lmstudio";

/** Opens the installation in the assistant, which asks to confirm it. False when it is not installed. */
export function connectAssistant(client: LinkAssistant): Promise<boolean> {
  return invoke("connect_assistant", { client });
}
