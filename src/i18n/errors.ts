import { t, type MessageKey } from ".";

// Error messages from the Rust side are stable English strings
// (see `db::Error`'s Display impl). Map them to translated UI messages.
const ERROR_PREFIXES: [prefix: string, key: MessageKey][] = [
  ["page not found", "errorPageNotFound"],
  ["version not found", "errorVersionNotFound"],
  ["parent page not found", "errorParentNotFound"],
  ["workspace not found", "errorWorkspaceNotFound"],
  ["cannot delete the last workspace", "errorLastWorkspace"],
  ["page is not in the trash", "errorNotInTrash"],
  ["workspace is in the trash", "errorWorkspaceInTrash"],
  ["invalid move", "errorInvalidMove"],
  ["invalid content", "errorInvalidContent"],
  ["invalid icon", "errorInvalidIcon"],
  ["invalid cover", "errorInvalidCover"],
  ["invalid color", "errorInvalidColor"],
  ["invalid label", "errorInvalidLabel"],
  ["label already exists", "errorLabelExists"],
  ["label not found", "errorLabelNotFound"],
  ["template not found", "errorTemplateNotFound"],
  ["private page", "errorPrivateTemplate"],
  ["invalid theme", "errorInvalidTheme"],
  ["invalid recurrence", "errorInvalidRecurrence"],
  ["event not found", "errorEventNotFound"],
  ["invalid event date", "errorInvalidEventDate"],
  ["invalid reminder", "errorInvalidReminder"],
  ["unsupported database version", "errorUnsupportedVersion"],
  ["database error", "errorDatabase"],
  ["invalid backup target", "errorBackupTarget"],
  ["file error: folder not found", "errorBackupFolderMissing"],
  ["invalid path", "errorFile"],
  ["file error", "errorFile"],
  ["print error", "errorPrint"],
  ["database lock poisoned", "errorDatabase"],
  ["update error", "errorUpdate"],
  ["invalid shortcut", "errorInvalidShortcut"],
  ["shortcut taken", "errorShortcutTaken"],
  ["shortcut error", "errorShortcutTaken"],
  ["autostart error", "errorAutostart"],
  ["tray error", "errorTray"],
  ["invalid claude config", "claudeInvalidDescription"],
  ["claude desktop not found", "claudeNotFoundDescription"],
  ["vault locked", "errorLocked"],
  ["vault not set up", "errorNoVault"],
  ["vault already set up", "errorVaultExists"],
  ["wrong password", "errorWrongPassword"],
  ["password too short", "errorWeakPassword"],
  ["private place", "errorPrivatePlace"],
  ["windows hello canceled", "errorHelloCanceled"],
  ["windows hello unavailable", "errorHello"],
  ["cannot decrypt", "errorUndecryptable"],
];

export function translateError(error: unknown): string {
  const message = typeof error === "string" ? error : String(error);
  const match = ERROR_PREFIXES.find(([prefix]) => message.startsWith(prefix));
  return t(match ? match[1] : "errorUnknown");
}
