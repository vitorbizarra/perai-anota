import { useState } from "react";

import { changeVaultPassword, disableVaultHello, enableVaultHello, setVaultLockMinutes } from "../api/vault";
import { format, t } from "../i18n";
import { translateError } from "../i18n/errors";
import { AlertIcon, ChevronIcon, ClockIcon, InfoIcon, LockIcon, PencilIcon, SmileIcon } from "../sidebar/icons";
import { SettingRow } from "../ui/SettingRow";
import { Switch } from "../ui/Switch";
import { ensureUnlocked, lockNow, setVaultInfo, useVault } from "../vault/vault";
import { newPasswordProblem, PasswordDialog, PasswordField } from "../vault/VaultDialogs";

/** Minutes without use before locking; 0 waits for the app to close. */
const LOCK_CHOICES = [1, 5, 10, 15, 30, 60, 0];

function lockChoiceLabel(minutes: number): string {
  if (minutes === 0) return t("vaultLockNever");
  return minutes === 1 ? t("vaultLockMinuteOne") : format("vaultLockMinutes", { count: String(minutes) });
}

/** Settings › Privacy: the password of private pages, and when they lock. */
export function PrivacySection() {
  const vault = useVault();
  const [dialog, setDialog] = useState<"password" | "hello" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const attempt = (action: Promise<unknown>) => {
    setError(null);
    setSaved(false);
    action.catch((err: unknown) => setError(translateError(err)));
  };
  const close = () => setDialog(null);

  return (
    <>
      <section className="settings-group">
        <h3>{t("privacyTitle")}</h3>
        <p className="settings-description">{t("privacyDescription")}</p>
        <div className="setting-rows">
          <SettingRow
            icon={<LockIcon />}
            title={t(!vault.configured ? "vaultStatusNone" : vault.unlocked ? "vaultStatusUnlocked" : "vaultStatusLocked")}
            description={t(
              !vault.configured
                ? "vaultStatusNoneDescription"
                : vault.unlocked
                  ? "vaultStatusUnlockedDescription"
                  : "vaultStatusLockedDescription",
            )}
            action={
              <button
                type="button"
                className={vault.configured ? "button" : "button primary"}
                onClick={() => attempt(vault.unlocked ? lockNow() : ensureUnlocked())}
              >
                <LockIcon />
                {t(!vault.configured ? "vaultSetupAction" : vault.unlocked ? "vaultLock" : "vaultUnlock")}
              </button>
            }
          />
          {vault.configured && (
            <>
              <SettingRow
                icon={<ClockIcon />}
                title={t("vaultAutoLock")}
                description={t("vaultAutoLockDescription")}
                action={
                  <span className="select">
                    <select
                      aria-label={t("vaultAutoLock")}
                      value={vault.lockMinutes}
                      onChange={(event) =>
                        attempt(setVaultLockMinutes(Number(event.target.value)).then(setVaultInfo))
                      }
                    >
                      {LOCK_CHOICES.map((minutes) => (
                        <option key={minutes} value={minutes}>
                          {lockChoiceLabel(minutes)}
                        </option>
                      ))}
                    </select>
                    <ChevronIcon expanded />
                  </span>
                }
              />
              <SettingRow
                icon={<PencilIcon />}
                title={t("vaultChangePassword")}
                description={t(saved ? "vaultPasswordChanged" : "vaultChangePasswordDescription")}
                action={
                  <button type="button" className="button" onClick={() => setDialog("password")}>
                    <PencilIcon />
                    {t("vaultChange")}
                  </button>
                }
              />
              {(vault.helloAvailable || vault.hello) && (
                <SettingRow
                  icon={<SmileIcon />}
                  title={t("vaultHello")}
                  description={t("vaultHelloDescription")}
                  action={
                    <Switch
                      label={t("vaultHello")}
                      checked={vault.hello}
                      onChange={(on) =>
                        on ? setDialog("hello") : attempt(disableVaultHello().then(setVaultInfo))
                      }
                    />
                  }
                />
              )}
            </>
          )}
        </div>
        {error && <p className="settings-error">{error}</p>}
      </section>

      <section className="settings-group">
        <h3>{t("privacyKnowTitle")}</h3>
        <div className="storage-card">
          <AlertIcon />
          <p className="settings-description">{t("vaultNoRecovery")}</p>
        </div>
        <div className="storage-card">
          <InfoIcon />
          <p className="settings-description">{t("vaultStaysVisible")}</p>
        </div>
      </section>

      {dialog === "password" && (
        <ChangePasswordDialog
          onDone={() => {
            setSaved(true);
            close();
          }}
          onClose={close}
        />
      )}
      {dialog === "hello" && <EnableHelloDialog onClose={close} />}
    </>
  );
}

function ChangePasswordDialog({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const problem = newPasswordProblem(password, repeated);
  return (
    <PasswordDialog
      title={t("vaultChangePassword")}
      description={t("vaultNoRecovery")}
      submitLabel={t("save")}
      canSubmit={current !== "" && problem === null}
      onSubmit={async () => {
        await changeVaultPassword(current, password);
        onDone();
      }}
      onClose={onClose}
    >
      <PasswordField label={t("vaultCurrentPassword")} value={current} onChange={setCurrent} autoFocus />
      <PasswordField label={t("vaultNewPassword")} value={password} onChange={setPassword} isNew />
      <PasswordField
        label={t("vaultPasswordRepeat")}
        value={repeated}
        onChange={setRepeated}
        isNew
        hint={password && problem ? problem : undefined}
      />
    </PasswordDialog>
  );
}

function EnableHelloDialog({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState("");
  return (
    <PasswordDialog
      title={t("vaultHello")}
      description={t("vaultHelloEnableDescription")}
      submitLabel={t("vaultHelloEnable")}
      canSubmit={password !== ""}
      onSubmit={async () => {
        setVaultInfo(await enableVaultHello(password));
        onClose();
      }}
      onClose={onClose}
    >
      <PasswordField label={t("vaultPassword")} value={password} onChange={setPassword} autoFocus />
    </PasswordDialog>
  );
}
