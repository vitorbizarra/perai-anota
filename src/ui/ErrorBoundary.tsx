import { Component, type ErrorInfo, type ReactNode } from "react";

import { t } from "../i18n";
import { AlertIcon, HomeIcon, RefreshIcon } from "../sidebar/icons";
import { hideSplash } from "../splash";

interface ErrorBoundaryProps {
  children: ReactNode;
  /** What to show instead of the children after one of them threw while rendering. */
  fallback: (error: unknown, retry: () => void) => ReactNode;
}

interface ErrorBoundaryState {
  error: unknown;
  failed: boolean;
}

/**
 * Catches an error thrown while rendering its children (a page BlockNote
 * cannot draw, a widget that breaks) and shows `fallback` in their place.
 * Without it React unmounts the whole app and leaves a blank window. Give it
 * a `key` that changes with what it shows, so moving elsewhere starts afresh.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, failed: false };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error, failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("A screen failed to render", error, info.componentStack);
    // An error before the app finished loading would otherwise stay behind it.
    hideSplash();
  }

  private retry = () => this.setState({ error: null, failed: false });

  render() {
    return this.state.failed ? this.props.fallback(this.state.error, this.retry) : this.props.children;
  }
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  return String(error);
}

interface CrashNoticeProps {
  error: unknown;
  /** Draws the screen again, for an error that may not happen twice. */
  onRetry?: () => void;
  /** Leaves for the start screen. */
  onHome?: () => void;
  /** Reloads the whole app: for an error outside a single screen. */
  onReload?: () => void;
}

/** What an error boundary shows: what happened, the error and a way out. */
export function CrashNotice({ error, onRetry, onHome, onReload }: CrashNoticeProps) {
  return (
    <div className="empty-state">
      <div className="crash-notice" role="alert">
        <span className="crash-notice-icon">
          <AlertIcon />
        </span>
        <h2 className="crash-notice-title">{t(onReload ? "crashAppTitle" : "crashTitle")}</h2>
        <p className="crash-notice-text">{t(onReload ? "crashAppHint" : "crashHint")}</p>
        <details className="crash-notice-details">
          <summary>{t("crashDetails")}</summary>
          <pre>{errorText(error)}</pre>
        </details>
        <div className="crash-notice-actions">
          {onRetry && (
            <button type="button" className="button" onClick={onRetry}>
              <RefreshIcon />
              {t("crashRetry")}
            </button>
          )}
          {onHome && (
            <button type="button" className="button primary" onClick={onHome}>
              <HomeIcon />
              {t("crashGoHome")}
            </button>
          )}
          {onReload && (
            <button type="button" className="button primary" onClick={onReload}>
              <RefreshIcon />
              {t("crashReload")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
