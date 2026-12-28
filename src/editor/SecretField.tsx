import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { createReactBlockSpec } from "@blocknote/react";

import { revealSecret, sealSecret } from "../api/vault";
import { t } from "../i18n";
import { translateError } from "../i18n/errors";
import { CheckIcon, CloseIcon, CopyIcon, EyeIcon, EyeOffIcon, LockIcon, PencilIcon } from "../sidebar/icons";
import { Dialog } from "../ui/Dialog";
import { ensureUnlocked, useVault } from "../vault/vault";
import type { SecretProps } from "./secretFormat";

/**
 * A secret field: a label anyone can read and a value, such as an API key,
 * encrypted with the vault's key in any page. The document only ever holds the
 * encrypted value; the readable one is asked for when shown, copied or edited.
 */

/** How long a shown value stays on screen. */
const SHOWN_MS = 30_000;
const COPIED_MS = 1_500;

// A field just inserted from the slash menu opens its editor right away.
let editNext = false;

/** Marks the field about to be inserted to open its editor once drawn. */
export function editNextSecret(): void {
  editNext = true;
}

function SecretDialog(props: {
  label: string;
  /** The current value, readable. */
  value: string;
  onSave: (label: string, value: string) => Promise<void>;
  onClose: () => void;
}) {
  const [label, setLabel] = useState(props.label);
  const [value, setValue] = useState(props.value);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    props.onSave(label.trim(), value).catch((err: unknown) => {
      setError(translateError(err));
      setBusy(false);
    });
  };

  return (
    <Dialog
      title={t("slashSecretTitle")}
      description={t("secretEditDescription")}
      icon={<LockIcon />}
      onClose={props.onClose}
    >
      <form className="dialog-form vault-form" onSubmit={handleSubmit}>
        <label className="field">
          <span className="field-label">{t("secretLabel")}</span>
          <input
            className="input"
            value={label}
            autoFocus={!props.label}
            placeholder={t("secretLabelPlaceholder")}
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">{t("secretValue")}</span>
          <span className="password-input">
            {/* Several lines, for keys such as SSH's; masked by the style sheet. */}
            <textarea
              className={shown ? "input secret-input" : "input secret-input masked"}
              value={value}
              rows={3}
              autoFocus={Boolean(props.label)}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => setValue(event.target.value)}
            />
            <button
              type="button"
              className="icon-button"
              onClick={() => setShown((current) => !current)}
              aria-label={t(shown ? "secretHide" : "secretReveal")}
              title={t(shown ? "secretHide" : "secretReveal")}
            >
              {shown ? <EyeOffIcon /> : <EyeIcon />}
            </button>
          </span>
        </label>
        {error && (
          <p className="settings-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-footer dialog-footer-inline">
          <button type="button" className="button" onClick={props.onClose}>
            <CloseIcon />
            {t("cancel")}
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            <CheckIcon />
            {t("save")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function SecretField(props: SecretProps & { editable: boolean; onChange: (props: SecretProps) => void }) {
  const { label, value, editable } = props;
  const { unlocked } = useVault();
  const [shown, setShown] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Nothing readable stays behind after locking, or once the value changes.
  useEffect(() => {
    setShown(null);
    if (!unlocked) setEditing(null);
  }, [unlocked, value]);
  useEffect(() => {
    if (shown === null) return;
    const timer = window.setTimeout(() => setShown(null), SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [shown]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  /** Unlocks if needed and hands the readable value to `use`. */
  const withValue = async (use: (value: string) => unknown) => {
    setError(null);
    try {
      if (!(await ensureUnlocked())) return;
      await use(value ? await revealSecret(value) : "");
    } catch (err) {
      setError(translateError(err));
    }
  };
  const edit = () => void withValue(setEditing);

  const openOnInsert = useRef(edit);
  useEffect(() => {
    if (!editNext || !editable || value) return;
    editNext = false;
    openOnInsert.current();
    // Only on the first draw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async (nextLabel: string, nextValue: string) => {
    const before = editing;
    // An unchanged value keeps its encrypted text, so the page does not change.
    const sealed = nextValue === before ? value : nextValue ? await sealSecret(nextValue) : "";
    props.onChange({ label: nextLabel, value: sealed });
    setEditing(null);
  };

  return (
    <div className="secret-field" contentEditable={false}>
      <span className="icon-tile">
        <LockIcon />
      </span>
      <div className="secret-text">
        <div className="secret-label">{label || t("slashSecretTitle")}</div>
        {error ? (
          <div className="settings-error">{error}</div>
        ) : shown !== null ? (
          <pre className="secret-value">{shown}</pre>
        ) : (
          <div className="secret-value is-hidden">{value ? "••••••••••••" : t("secretEmpty")}</div>
        )}
      </div>
      <div className="secret-actions">
        {value && (
          <>
            <button
              type="button"
              className="icon-button"
              onClick={() => (shown === null ? void withValue(setShown) : setShown(null))}
              aria-label={t(shown === null ? "secretReveal" : "secretHide")}
              title={t(shown === null ? "secretReveal" : "secretHide")}
            >
              {shown === null ? <EyeIcon /> : <EyeOffIcon />}
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={() =>
                void withValue(async (text) => {
                  await navigator.clipboard.writeText(text);
                  setCopied(true);
                })
              }
              aria-label={t(copied ? "secretCopied" : "secretCopy")}
              title={t(copied ? "secretCopied" : "secretCopy")}
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
            </button>
          </>
        )}
        {editable && (
          <button type="button" className={value ? "icon-button" : "button"} onClick={edit} aria-label={value ? t("secretEdit") : undefined} title={t("secretEdit")}>
            <PencilIcon />
            {!value && t("secretFill")}
          </button>
        )}
      </div>
      {editing !== null &&
        createPortal(
          <SecretDialog label={label} value={editing} onSave={save} onClose={() => setEditing(null)} />,
          document.body,
        )}
    </div>
  );
}

export const secretBlockSpec = createReactBlockSpec(
  {
    type: "secret",
    propSchema: { label: { default: "" }, value: { default: "" } },
    content: "none",
  },
  {
    render: ({ block, editor }) => (
      <SecretField
        label={block.props.label}
        value={block.props.value}
        editable={editor.isEditable}
        onChange={(props) => editor.updateBlock(block.id, { props })}
      />
    ),
    // Copied or exported as HTML, only the label goes along.
    toExternalHTML: ({ block }) => <p>{`🔒 ${block.props.label || t("slashSecretTitle")}`}</p>,
  },
);
