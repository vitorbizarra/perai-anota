import { useEffect, useState } from "react";

import { t } from "../../i18n";
import { PauseIcon, PlayIcon, RefreshIcon } from "../../sidebar/icons";
import { BREAK_MS, FOCUS_MS, type PomodoroTimer } from "../layout";
import { WIDGET_INFO } from "../widgetCatalog";
import type { WidgetProps } from "../widgetTypes";
import { WidgetHeader } from "./shared";

/** A timer that rang longer ago than this, e.g. while another page was open, rings no more. */
const LATE_RING_MS = 10_000;

function fullTime(mode: PomodoroTimer["mode"]): number {
  return mode === "focus" ? FOCUS_MS : BREAK_MS;
}

function clock(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Two short tones, made on the spot: the app ships no sound files. */
function ring(): void {
  try {
    const audio = new AudioContext();
    for (const [offset, frequency] of [
      [0, 880],
      [0.25, 1175],
    ]) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, audio.currentTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.2, audio.currentTime + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + offset + 0.22);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(audio.currentTime + offset);
      oscillator.stop(audio.currentTime + offset + 0.25);
    }
    window.setTimeout(() => void audio.close(), 1000);
  } catch {
    // No sound: the time on screen still says it is over.
  }
}

/** Focus for 25 minutes, then a 5-minute break. Keeps running while another page is open. */
export function PomodoroWidget({ widget, onChange }: WidgetProps) {
  const info = WIDGET_INFO[widget.kind];
  const timer = widget.timer ?? { mode: "focus", endsAt: null, remaining: FOCUS_MS };
  const running = timer.endsAt !== null;
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, [running]);

  const left = timer.endsAt !== null ? Math.max(0, timer.endsAt - now) : timer.remaining;

  // Over: ring (unless it was long ago) and get the next round ready.
  useEffect(() => {
    if (timer.endsAt === null || timer.endsAt > now) return;
    if (now - timer.endsAt < LATE_RING_MS) ring();
    const mode = timer.mode === "focus" ? "break" : "focus";
    onChange({ timer: { mode, endsAt: null, remaining: fullTime(mode) } });
  }, [timer.endsAt, timer.mode, now, onChange]);

  const setMode = (mode: PomodoroTimer["mode"]) =>
    onChange({ timer: { mode, endsAt: null, remaining: fullTime(mode) } });
  const toggle = () =>
    onChange({
      timer: running
        ? { ...timer, endsAt: null, remaining: left }
        : { ...timer, endsAt: Date.now() + timer.remaining },
    });
  const progress = 1 - left / fullTime(timer.mode);

  return (
    <>
      <WidgetHeader
        icon={info.icon}
        title={t(info.title)}
        actions={
          <div className="widget-segmented" role="radiogroup" aria-label={t(info.title)}>
            {(["focus", "break"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={timer.mode === mode}
                className={timer.mode === mode ? "active" : undefined}
                onClick={() => setMode(mode)}
              >
                {t(mode === "focus" ? "widgetPomodoroFocus" : "widgetPomodoroBreak")}
              </button>
            ))}
          </div>
        }
      />
      <div className="widget-pomodoro">
        <span className={running ? "widget-big-number running" : "widget-big-number"}>{clock(left)}</span>
        <div className="widget-pomodoro-buttons">
          <button
            type="button"
            className="widget-round-button primary"
            onClick={toggle}
            aria-label={t(running ? "widgetPomodoroPause" : "widgetPomodoroStart")}
            title={t(running ? "widgetPomodoroPause" : "widgetPomodoroStart")}
          >
            {running ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button
            type="button"
            className="widget-round-button"
            onClick={() => setMode(timer.mode)}
            aria-label={t("widgetPomodoroReset")}
            title={t("widgetPomodoroReset")}
          >
            <RefreshIcon />
          </button>
        </div>
      </div>
      <div className="widget-progress-track" aria-hidden="true">
        <div className="widget-progress-fill" style={{ width: `${progress * 100}%` }} />
      </div>
    </>
  );
}
