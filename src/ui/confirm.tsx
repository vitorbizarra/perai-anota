import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

import { t } from "../i18n";
import { AlertIcon, CheckIcon, CloseIcon } from "../sidebar/icons";
import { Dialog } from "./Dialog";

export interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel: string;
  /** "danger" styles the confirm button for destructive actions. */
  tone?: "default" | "danger";
  /** Icon of the confirm button; a check mark by default. */
  confirmIcon?: ReactNode;
}

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Confirm | null>(null);

/** Provides `useConfirm`, an in-app replacement for `window.confirm`. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolveRef = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback<Confirm>((next) => {
    // A new request answers any pending one with "no".
    resolveRef.current?.(false);
    setOptions(next);
    return new Promise<boolean>((resolve) => {
      resolveRef.current = resolve;
    });
  }, []);

  const answer = (value: boolean) => {
    resolveRef.current?.(value);
    resolveRef.current = null;
    setOptions(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {options && (
        <Dialog
          title={options.title}
          description={options.description}
          icon={<AlertIcon />}
          tone={options.tone}
          onClose={() => answer(false)}
          footer={
            <>
              <button type="button" className="button" onClick={() => answer(false)}>
                <CloseIcon />
                {t("cancel")}
              </button>
              <button
                type="button"
                className={options.tone === "danger" ? "button danger" : "button primary"}
                autoFocus
                onClick={() => answer(true)}
              >
                {options.confirmIcon ?? <CheckIcon />}
                {options.confirmLabel}
              </button>
            </>
          }
        />
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): Confirm {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error("useConfirm must be used inside ConfirmProvider");
  return confirm;
}
