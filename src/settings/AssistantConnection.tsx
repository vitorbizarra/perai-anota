import { useState } from "react";

import { connectAssistant, type LinkAssistant } from "../api/assistants";
import { format, t } from "../i18n";
import { translateError } from "../i18n/errors";
import { AlertIcon, CheckIcon, PlugIcon } from "../sidebar/icons";
import { SettingRow } from "../ui/SettingRow";

type Step = "idle" | "opening" | "opened" | "missing";

/** Connects an assistant that installs the server from a link: it opens and asks to confirm. */
export function AssistantConnection({ client, name }: { client: LinkAssistant; name: string }) {
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);

  const connect = () => {
    setStep("opening");
    setError(null);
    connectAssistant(client)
      .then((opened) => setStep(opened ? "opened" : "missing"))
      .catch((e: unknown) => {
        setStep("idle");
        setError(translateError(e));
      });
  };

  const opened = step === "opened";
  const missing = step === "missing";
  return (
    <>
      <div className="setting-rows" role="status">
        <SettingRow
          icon={missing ? <AlertIcon /> : opened ? <CheckIcon /> : <PlugIcon />}
          title={format(missing ? "assistantNotFound" : opened ? "assistantOpened" : "assistantConnect", { name })}
          description={format(
            missing
              ? "assistantNotFoundDescription"
              : opened
                ? "assistantOpenedDescription"
                : "assistantConnectDescription",
            { name },
          )}
          action={
            <button
              type="button"
              className={opened ? "button" : "button primary"}
              disabled={step === "opening"}
              onClick={connect}
            >
              <PlugIcon />
              {t(opened || missing ? "assistantTryAgain" : "claudeConnect")}
            </button>
          }
        />
      </div>
      {error && <p className="settings-error">{error}</p>}
    </>
  );
}
