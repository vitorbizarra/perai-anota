import { useState, type ComponentType } from "react";

import type { AppInfo } from "../api/app";
import type { LinkAssistant } from "../api/assistants";
import { t, type MessageKey } from "../i18n";
import { AlertIcon, CheckIcon, CopyIcon } from "../sidebar/icons";
import {
  ClaudeCodeIcon,
  ClaudeIcon,
  CodexIcon,
  CopilotIcon,
  CursorIcon,
  GeminiIcon,
  LmStudioIcon,
  OpenAiIcon,
} from "../ui/brandIcons";
import { AssistantConnection } from "./AssistantConnection";
import { ClaudeDesktopConnection } from "./ClaudeDesktopConnection";

const COPIED_FEEDBACK_MS = 2000;
const SERVER_NAME = "perai-anota";
const SERVER_ARG = "--mcp";

/** A code snippet with a copy button. */
function Snippet({ code, label }: { code: string; label?: string }) {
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
    <div className="snippet-block">
      {label && <div className="snippet-label">{label}</div>}
      <div className="snippet">
        <pre>
          <code>{code}</code>
        </pre>
        <button type="button" className="button small snippet-copy" onClick={() => void copy()}>
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? t("copied") : t("copy")}
        </button>
      </div>
    </div>
  );
}

interface ClientGuide {
  id: string;
  /** Product names are not translated. */
  name: string;
  icon?: ComponentType;
  /** Installs the server from a link, in one click. */
  link?: LinkAssistant;
  steps: MessageKey;
  /** False for apps that only reach remote MCP servers by URL. */
  supported: boolean;
  snippets: (exe: string) => { label?: MessageKey; code: string }[];
}

/** JSON config with the common `mcpServers` shape (Claude Desktop, Gemini CLI...). */
function mcpServersJson(exe: string, extra: Record<string, string> = {}): string {
  return JSON.stringify(
    { mcpServers: { [SERVER_NAME]: { ...extra, command: exe, args: [SERVER_ARG] } } },
    null,
    2,
  );
}

/** Command and argument, for apps where the server is added through a form. */
function commandFields(exe: string): string {
  return `${exe}\n${SERVER_ARG}`;
}

const CLIENTS: ClientGuide[] = [
  {
    id: "claude-desktop",
    name: "Claude Desktop",
    icon: ClaudeIcon,
    steps: "mcpClaudeDesktopSteps",
    supported: true,
    snippets: (exe) => [{ code: mcpServersJson(exe) }],
  },
  {
    id: "claude-code",
    name: "Claude Code",
    icon: ClaudeCodeIcon,
    steps: "mcpClaudeCodeSteps",
    supported: true,
    snippets: (exe) => [{ code: `claude mcp add ${SERVER_NAME} -- "${exe}" ${SERVER_ARG}` }],
  },
  {
    id: "codex",
    name: "Codex",
    icon: CodexIcon,
    steps: "mcpCodexSteps",
    supported: true,
    snippets: (exe) => [
      { label: "mcpSnippetCommand", code: `codex mcp add ${SERVER_NAME} -- "${exe}" ${SERVER_ARG}` },
      {
        label: "mcpSnippetCodexConfig",
        // A TOML literal string ('...') keeps Windows backslashes as they are.
        code: `[mcp_servers.${SERVER_NAME}]\ncommand = '${exe}'\nargs = ["${SERVER_ARG}"]`,
      },
    ],
  },
  {
    id: "gemini-cli",
    name: "Gemini CLI",
    icon: GeminiIcon,
    steps: "mcpGeminiCliSteps",
    supported: true,
    snippets: (exe) => [
      { label: "mcpSnippetCommand", code: `gemini mcp add -s user ${SERVER_NAME} "${exe}" ${SERVER_ARG}` },
      { label: "mcpSnippetGeminiConfig", code: mcpServersJson(exe) },
    ],
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    icon: OpenAiIcon,
    steps: "mcpChatGptSteps",
    supported: true,
    snippets: (exe) => [
      { label: "mcpSnippetName", code: SERVER_NAME },
      { label: "mcpSnippetCommandField", code: exe },
      { label: "mcpSnippetArgument", code: SERVER_ARG },
    ],
  },
  {
    id: "vscode",
    name: "VS Code (Copilot)",
    icon: CopilotIcon,
    link: "vscode",
    steps: "mcpVsCodeSteps",
    supported: true,
    snippets: (exe) => [
      { label: "mcpSnippetVsCodeConfig", code: mcpServersJson(exe, { type: "stdio" }) },
    ],
  },
  {
    id: "cursor",
    name: "Cursor",
    icon: CursorIcon,
    link: "cursor",
    steps: "mcpCursorSteps",
    supported: true,
    snippets: (exe) => [{ code: mcpServersJson(exe) }],
  },
  {
    id: "lmstudio",
    name: "LM Studio",
    icon: LmStudioIcon,
    link: "lmstudio",
    steps: "mcpLmStudioSteps",
    supported: true,
    snippets: (exe) => [{ code: mcpServersJson(exe) }],
  },
  {
    id: "gemini-app",
    name: "Gemini (app)",
    icon: GeminiIcon,
    steps: "mcpGeminiAppSteps",
    supported: false,
    snippets: () => [],
  },
  {
    id: "other",
    name: "",
    steps: "mcpOtherSteps",
    supported: true,
    snippets: (exe) => [
      { label: "mcpSnippetFields", code: commandFields(exe) },
      { label: "mcpSnippetJson", code: mcpServersJson(exe) },
    ],
  },
];

/** How to connect AI assistants through MCP, one guide per app. */
export function IntegrationsSection({ info }: { info: AppInfo | null }) {
  const [clientId, setClientId] = useState(CLIENTS[0].id);
  const client = CLIENTS.find((c) => c.id === clientId) ?? CLIENTS[0];
  const executable = info?.executablePath ?? "";
  const manualSteps = (
    <>
      <p className="settings-description">{t(client.steps)}</p>
      {info &&
        client
          .snippets(executable)
          .map((snippet, index) => (
            <Snippet
              key={`${client.id}-${index}`}
              code={snippet.code}
              label={snippet.label ? t(snippet.label) : undefined}
            />
          ))}
    </>
  );
  const clientName = (c: ClientGuide) => c.name || t("mcpOtherApps");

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
        <h3>{t("mcpChooseApp")}</h3>
        <div className="chip-group" role="tablist" aria-label={t("mcpChooseApp")}>
          {CLIENTS.map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={c.id === client.id}
              className={c.id === client.id ? "chip active" : "chip"}
              onClick={() => setClientId(c.id)}
            >
              {c.icon && <c.icon />}
              {clientName(c)}
              {!c.supported && <span className="chip-note">{t("mcpRemoteOnly")}</span>}
            </button>
          ))}
        </div>

        <div className="mcp-guide" role="tabpanel">
          {!client.supported && (
            <div className="storage-card mcp-unsupported">
              <AlertIcon />
              <p className="settings-description">{t("mcpRemoteOnlyDescription")}</p>
            </div>
          )}
          {client.id === "claude-desktop" || client.link ? (
            <>
              {client.link ? (
                <AssistantConnection key={client.id} client={client.link} name={client.name} />
              ) : (
                <ClaudeDesktopConnection />
              )}
              <details className="mcp-manual">
                <summary>{t("mcpManualSetup")}</summary>
                {manualSteps}
              </details>
            </>
          ) : (
            manualSteps
          )}
        </div>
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
