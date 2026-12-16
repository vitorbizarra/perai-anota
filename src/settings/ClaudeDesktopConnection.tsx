import { useEffect, useState } from "react";

import {
  claudeDesktopStatus,
  connectClaudeDesktop,
  disconnectClaudeDesktop,
  type ClaudeDesktopStatus,
} from "../api/claudeDesktop";
import { t, type MessageKey } from "../i18n";
import { translateError } from "../i18n/errors";
import { AlertIcon, CheckIcon, PlugIcon, RefreshIcon } from "../sidebar/icons";
import { SettingRow } from "../ui/SettingRow";

const TEXTS: Record<ClaudeDesktopStatus, { title: MessageKey; description: MessageKey }> = {
  notFound: { title: "claudeNotFound", description: "claudeNotFoundDescription" },
  disconnected: { title: "claudeDisconnected", description: "claudeDisconnectedDescription" },
  outdated: { title: "claudeOutdated", description: "claudeOutdatedDescription" },
  connected: { title: "claudeConnected", description: "claudeConnectedDescription" },
  invalid: { title: "claudeInvalid", description: "claudeInvalidDescription" },
};

/** Connects Claude Desktop in one click, and shows whether it is connected. */
export function ClaudeDesktopConnection() {
  const [status, setStatus] = useState<ClaudeDesktopStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = (request: () => Promise<ClaudeDesktopStatus>) => {
    setBusy(true);
    setError(null);
    request()
      .then(setStatus)
      .catch((e: unknown) => setError(translateError(e)))
      .finally(() => setBusy(false));
  };

  // Read again when the user comes back from Claude, which may have been
  // installed, or have written its settings over the app's entry.
  useEffect(() => {
    const refresh = () => {
      claudeDesktopStatus()
        .then(setStatus)
        .catch((e: unknown) => setError(translateError(e)));
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  if (!status) return error ? <p className="settings-error">{error}</p> : null;

  const connected = status === "connected";
  const canConnect = status === "disconnected" || status === "outdated";
  return (
    <>
      <div className="setting-rows">
        <SettingRow
          icon={connected ? <CheckIcon /> : canConnect ? <PlugIcon /> : <AlertIcon />}
          title={t(TEXTS[status].title)}
          description={t(TEXTS[status].description)}
          action={
            connected ? (
              <button type="button" className="button" disabled={busy} onClick={() => run(disconnectClaudeDesktop)}>
                {t("claudeDisconnect")}
              </button>
            ) : canConnect ? (
              <button type="button" className="button primary" disabled={busy} onClick={() => run(connectClaudeDesktop)}>
                <PlugIcon />
                {t(status === "outdated" ? "claudeReconnect" : "claudeConnect")}
              </button>
            ) : (
              <button type="button" className="button" disabled={busy} onClick={() => run(claudeDesktopStatus)}>
                <RefreshIcon />
                {t("claudeCheckAgain")}
              </button>
            )
          }
        />
      </div>
      {error && <p className="settings-error">{error}</p>}
    </>
  );
}
