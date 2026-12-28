import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { MIN_PASSWORD_CHARS, setupVault, unlockVault, unlockVaultWithHello } from "../api/vault";
import { format, t } from "../i18n";
import { translateError } from "../i18n/errors";
import { AlertIcon, CheckIcon, CloseIcon, EyeIcon, EyeOffIcon, LockIcon, SmileIcon } from "../sidebar/icons";
import { Dialog } from "../ui/Dialog";
import { answerRequest, lockNow, setVaultInfo, useVault, useVaultRequested } from "./vault";

/** How often the time without use is checked. */
const IDLE_CHECK_MS = 5_000;

/** A password input with a button to show what was typed. */
export function PasswordField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  /** Tells password managers a new password from the current one. */
  isNew?: boolean;
  hint?: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <label className="field password-field">
      <span className="field-label">{props.label}</span>
      <span className="password-input">
        <input
          className="input"
          type={shown ? "text" : "password"}
          value={props.value}
          autoFocus={props.autoFocus}
          autoComplete={props.isNew ? "new-password" : "current-password"}
          spellCheck={false}
          onChange={(event) => props.onChange(event.target.value)}
        />
        <button
          type="button"
          className="icon-button"
          onClick={() => setShown((value) => !value)}
          aria-label={t(shown ? "passwordHide" : "passwordShow")}
          title={t(shown ? "passwordHide" : "passwordShow")}
        >
          {shown ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </span>
      {props.hint && <span className="settings-description">{props.hint}</span>}
    </label>
  );
}

/** What is wrong with a new password typed twice, or null. */
export function newPasswordProblem(password: string, repeated: string): string | null {
  if ([...password].length < MIN_PASSWORD_CHARS) {
    return format("vaultPasswordHint", { count: String(MIN_PASSWORD_CHARS) });
  }
  return password === repeated ? null : t("vaultPasswordMismatch");
}

/** A dialog with a form of passwords: shows its error and is busy while it runs. */
export function PasswordDialog(props: {
  title: string;
  description?: ReactNode;
  submitLabel: string;
  canSubmit: boolean;
  onSubmit: () => Promise<void>;
  onClose: () => void;
  /** Another way to finish, shown before the buttons. */
  extra?: (run: (action: () => Promise<void>) => void, busy: boolean) => ReactNode;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    action()
      .catch((err: unknown) => setError(translateError(err)))
      .finally(() => setBusy(false));
  };
  return (
    <Dialog
      title={props.title}
      description={props.description}
      icon={<LockIcon />}
      onClose={props.onClose}
    >
      <form
        className="dialog-form vault-form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (props.canSubmit) run(props.onSubmit);
        }}
      >
        {props.children}
        {error && (
          <p className="settings-error" role="alert">
            {error}
          </p>
        )}
        {props.extra?.(run, busy)}
        <div className="dialog-footer dialog-footer-inline">
          <button type="button" className="button" onClick={props.onClose}>
            <CloseIcon />
            {t("cancel")}
          </button>
          <button type="submit" className="button primary" disabled={busy || !props.canSubmit}>
            <CheckIcon />
            {props.submitLabel}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function SetupDialog() {
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [understood, setUnderstood] = useState(false);
  const problem = newPasswordProblem(password, repeated);
  return (
    <PasswordDialog
      title={t("vaultSetupTitle")}
      description={t("vaultSetupDescription")}
      submitLabel={t("vaultSetupAction")}
      canSubmit={problem === null && understood}
      onSubmit={async () => {
        setVaultInfo(await setupVault(password));
        answerRequest(true);
      }}
      onClose={() => answerRequest(false)}
    >
      <PasswordField
        label={t("vaultPassword")}
        value={password}
        onChange={setPassword}
        autoFocus
        isNew
        hint={format("vaultPasswordHint", { count: String(MIN_PASSWORD_CHARS) })}
      />
      <PasswordField
        label={t("vaultPasswordRepeat")}
        value={repeated}
        onChange={setRepeated}
        isNew
        hint={repeated && password !== repeated ? t("vaultPasswordMismatch") : undefined}
      />
      <div className="vault-warning">
        <AlertIcon />
        <div>
          <strong>{t("vaultNoRecoveryTitle")}</strong>
          <p>{t("vaultNoRecovery")}</p>
          <label className="vault-understood">
            <input
              type="checkbox"
              checked={understood}
              onChange={(event) => setUnderstood(event.target.checked)}
            />
            {t("vaultNoRecoveryConfirm")}
          </label>
        </div>
      </div>
      <p className="settings-description">{t("vaultStaysVisible")}</p>
    </PasswordDialog>
  );
}

function UnlockDialog({ hello }: { hello: boolean }) {
  const [password, setPassword] = useState("");
  return (
    <PasswordDialog
      title={t("vaultUnlockTitle")}
      description={t("vaultUnlockDescription")}
      submitLabel={t("vaultUnlock")}
      canSubmit={password !== ""}
      onSubmit={async () => {
        setVaultInfo(await unlockVault(password));
        answerRequest(true);
      }}
      onClose={() => answerRequest(false)}
      extra={(run, busy) =>
        hello && (
          <button
            type="button"
            className="button vault-hello"
            disabled={busy}
            onClick={() =>
              run(async () => {
                setVaultInfo(await unlockVaultWithHello());
                answerRequest(true);
              })
            }
          >
            <SmileIcon />
            {t("vaultUseHello")}
          </button>
        )
      }
    >
      <PasswordField label={t("vaultPassword")} value={password} onChange={setPassword} autoFocus />
    </PasswordDialog>
  );
}

/** Locks after the time without use chosen in Settings. */
function useAutoLock(unlocked: boolean, minutes: number): void {
  useEffect(() => {
    if (!unlocked || minutes <= 0) return;
    let lastUse = Date.now();
    const used = () => {
      lastUse = Date.now();
    };
    const events = ["keydown", "pointerdown", "pointermove", "wheel"] as const;
    for (const name of events) window.addEventListener(name, used, { capture: true, passive: true });
    // Compares clock times, so time asleep counts too.
    const timer = window.setInterval(() => {
      if (Date.now() - lastUse < minutes * 60_000) return;
      used();
      lockNow().catch((error: unknown) => console.error("Failed to lock", error));
    }, IDLE_CHECK_MS);
    return () => {
      window.clearInterval(timer);
      for (const name of events) window.removeEventListener(name, used, { capture: true });
    };
  }, [unlocked, minutes]);
}

/** Shows the dialogs `ensureUnlocked` asks for, above everything, and locks when idle. */
export function VaultDialogs() {
  const vault = useVault();
  const requested = useVaultRequested();
  useAutoLock(vault.unlocked, vault.lockMinutes);
  if (!requested) return null;
  return createPortal(
    vault.configured ? <UnlockDialog hello={vault.hello && vault.helloAvailable} /> : <SetupDialog />,
    document.body,
  );
}
