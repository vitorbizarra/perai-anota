import { useState } from "react";

import type { AppInfo } from "../api/app";
import { t } from "../i18n";
import { AlertIcon, CheckIcon, CopyIcon } from "../sidebar/icons";

const COPIED_FEEDBACK_MS = 2000;

/** A code snippet with a copy button. */
function Snippet({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
    } catch (error) {
      console.error("Failed to copy to clipboard", error);
    }
  };

  return (
    <div className="snippet">
      <pre>
        <code>{code}</code>
      </pre>
      <button type="button" className="button snippet-copy" onClick={() => void copy()}>
        {copied ? <CheckIcon /> : <CopyIcon />}
        {copied ? t("copied") : t("copy")}
      </button>
    </div>
  );
}

/** How to connect AI assistants (Claude Desktop, Claude Code) through MCP. */
export function IntegrationsSection({ info }: { info: AppInfo | null }) {
  const executable = info?.executablePath ?? "";
  const desktopConfig = JSON.stringify(
    { mcpServers: { "perai-anota": { command: executable, args: ["--mcp"] } } },
    null,
    2,
  );
  const claudeCodeCommand = `claude mcp add perai-anota -- "${executable}" --mcp`;

  return (
    <>
      <section className="settings-group">
        <h3>{t("mcpTitle")}</h3>
        <p className="settings-description">{t("mcpDescription")}</p>
        <ul className="mcp-examples">
          <li>{t("mcpExample1")}</li>
          <li>{t("mcpExample2")}</li>
          <li>{t("mcpExample3")}</li>
        </ul>
      </section>

      <section className="settings-group">
        <h3>{t("mcpClaudeDesktop")}</h3>
        <p className="settings-description">{t("mcpClaudeDesktopSteps")}</p>
        {info && <Snippet code={desktopConfig} />}
      </section>

      <section className="settings-group">
        <h3>{t("mcpClaudeCode")}</h3>
        <p className="settings-description">{t("mcpClaudeCodeSteps")}</p>
        {info && <Snippet code={claudeCodeCommand} />}
      </section>

      <section className="settings-group">
        <div className="storage-card mcp-privacy">
          <AlertIcon />
          <div>
            <div className="setting-row-title">{t("mcpPrivacyTitle")}</div>
            <p className="settings-description">{t("mcpPrivacyDescription")}</p>
            <p className="settings-description mcp-path-hint">{t("mcpPathHint")}</p>
          </div>
        </div>
      </section>
    </>
  );
}
