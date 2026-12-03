import { formatDayTitle, toIsoDate } from "../../calendar/calendarDates";
import { formatTime, useDateFormats } from "../../dateFormats";
import type { WidgetProps } from "../widgetTypes";
import { useNow } from "./shared";

/** A clock face with hour, minute and second hands. */
function ClockFace({ now }: { now: Date }) {
  const seconds = now.getSeconds();
  const minutes = now.getMinutes() + seconds / 60;
  const hours = (now.getHours() % 12) + minutes / 60;
  const hand = (angle: number, length: number, className: string, tail = 0) => (
    <line
      className={className}
      x1="50"
      y1={50 + tail}
      x2="50"
      y2={50 - length}
      transform={`rotate(${angle} 50 50)`}
    />
  );
  return (
    <svg className="clock-face" viewBox="0 0 100 100" aria-hidden="true">
      <circle className="clock-dial" cx="50" cy="50" r="47" />
      {Array.from({ length: 12 }, (_, i) => (
        <line
          key={i}
          className={i % 3 === 0 ? "clock-tick major" : "clock-tick"}
          x1="50"
          y1="7"
          x2="50"
          y2={i % 3 === 0 ? 14 : 11}
          transform={`rotate(${i * 30} 50 50)`}
        />
      ))}
      {hand(hours * 30, 24, "clock-hand hour", 4)}
      {hand(minutes * 6, 35, "clock-hand minute", 5)}
      {hand(seconds * 6, 38, "clock-hand second", 9)}
      <circle className="clock-pin" cx="50" cy="50" r="2.6" />
    </svg>
  );
}

/** The time and the date; with room for it (two rows or more), a clock face too. */
export function ClockWidget({ widget }: WidgetProps) {
  const face = widget.h >= 2;
  // The second hand moves every second; the digits alone change by the minute.
  const now = useNow(face ? 1000 : 60_000);
  // Re-render when the hour format changes.
  useDateFormats();
  return (
    <div className={face ? "clock-widget with-face" : "clock-widget"}>
      {face && <ClockFace now={now} />}
      <div className="clock-text">
        <span className="clock-time">{formatTime(now)}</span>
        <span className="clock-date">{formatDayTitle(toIsoDate(now))}</span>
      </div>
    </div>
  );
}
