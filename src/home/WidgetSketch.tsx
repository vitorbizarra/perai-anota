// Small drawings of each widget for the gallery: shapes, not real content, so
// they look the same in every workspace and cost nothing to show.

import type { ReactNode } from "react";

import type { WidgetKind } from "./layout";

const Bar = ({ w, strong = false }: { w: number; strong?: boolean }) => (
  <span className={strong ? "sk-bar strong" : "sk-bar"} style={{ width: `${w}%` }} />
);

function Rows({ count, check = false, dot = false }: { count: number; check?: boolean; dot?: boolean }) {
  return (
    <span className="sk-rows">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="sk-row">
          {check && <span className={i === 1 ? "sk-check done" : "sk-check"} />}
          {dot && <span className="sk-square" />}
          <Bar w={[70, 52, 62, 44][i % 4]} />
        </span>
      ))}
    </span>
  );
}

function Calendar() {
  return (
    <span className="sk-calendar">
      {Array.from({ length: 28 }, (_, i) => (
        <span key={i} className={i === 10 ? "sk-day today" : i === 17 || i === 4 ? "sk-day event" : "sk-day"} />
      ))}
    </span>
  );
}

const SKETCHES: Record<WidgetKind, () => ReactNode> = {
  activity: () => (
    <span className="sk-heat">
      {Array.from({ length: 70 }, (_, i) => (
        <span key={i} className={`sk-heat-cell l${[0, 1, 0, 2, 3, 0, 1, 4, 2, 0, 3, 1][(i * 7) % 12]}`} />
      ))}
    </span>
  ),
  onThisDay: () => (
    <span className="sk-stack">
      <span className="sk-label" />
      <span className="sk-row">
        <span className="sk-square" />
        <Bar w={58} />
      </span>
      <span className="sk-label" />
      <span className="sk-row">
        <span className="sk-square" />
        <Bar w={46} />
      </span>
    </span>
  ),
  pet: () => (
    <span className="sk-center">
      <span className="sk-pear">🍐</span>
      <span className="sk-speech" />
    </span>
  ),
  mood: () => (
    <span className="sk-stack sk-mood">
      <span className="sk-faces">😕😐🙂😄</span>
      <span className="sk-dots">
        {[4, 3, 5, 0, 4, 2, 5].map((level, i) => (
          <span key={i} className={`sk-dot m${level}`} />
        ))}
      </span>
    </span>
  ),
  habits: () => (
    <span className="sk-rows">
      {[[1, 1, 0, 1, 1], [0, 1, 1, 1, 0], [1, 0, 1, 1, 1]].map((row, i) => (
        <span key={i} className="sk-row">
          <Bar w={30} />
          <span className="sk-habit">
            {row.map((done, j) => (
              <span key={j} className={done ? "on" : undefined} />
            ))}
          </span>
        </span>
      ))}
    </span>
  ),
  greeting: () => (
    <span className="sk-stack">
      <Bar w={55} strong />
      <Bar w={35} />
      <span className="sk-buttons">
        <span className="sk-button accent" />
        <span className="sk-button" />
      </span>
    </span>
  ),
  clock: () => (
    <span className="sk-center">
      <span className="sk-clock">
        <span className="sk-hand hour" />
        <span className="sk-hand minute" />
      </span>
      <span className="sk-big">15:01</span>
    </span>
  ),
  recent: () => <Rows count={4} dot />,
  favorites: () => (
    <span className="sk-rows">
      {[64, 48, 56].map((w, i) => (
        <span key={i} className="sk-row">
          <span className="sk-star">★</span>
          <Bar w={w} />
        </span>
      ))}
    </span>
  ),
  labelPages: () => (
    <span className="sk-rows">
      {[60, 46, 54].map((w, i) => (
        <span key={i} className="sk-row">
          <span className="sk-square" />
          <Bar w={w} />
          <span className={`sk-label-dot c${i}`} />
        </span>
      ))}
    </span>
  ),
  agenda: () => (
    <span className="sk-rows">
      {[0, 1, 2].map((i) => (
        <span key={i} className={`sk-row sk-event c${i}`}>
          <Bar w={[58, 44, 50][i]} />
          <span className="sk-time" />
        </span>
      ))}
    </span>
  ),
  month: () => <Calendar />,
  quickNote: () => (
    <span className="sk-note">
      <Bar w={80} />
      <Bar w={66} />
      <Bar w={40} />
      <span className="sk-caret" />
    </span>
  ),
  templates: () => (
    <span className="sk-tiles">
      {Array.from({ length: 6 }, (_, i) => (
        <span key={i} className="sk-tile">
          <span className="sk-square" />
          <Bar w={60} />
        </span>
      ))}
    </span>
  ),
  pinnedPage: () => (
    <span className="sk-stack sk-fade">
      <Bar w={50} strong />
      <Bar w={90} />
      <Bar w={84} />
      <Bar w={70} />
      <Bar w={88} />
    </span>
  ),
  tasks: () => <Rows count={4} check />,
  checklist: () => <Rows count={3} check />,
  countdown: () => (
    <span className="sk-center">
      <span className="sk-big">12</span>
      <Bar w={40} />
    </span>
  ),
  pomodoro: () => (
    <span className="sk-center">
      <span className="sk-ring" />
      <span className="sk-big small">25:00</span>
    </span>
  ),
  randomPage: () => (
    <span className="sk-stack sk-fade">
      <span className="sk-row">
        <span className="sk-square" />
        <Bar w={46} strong />
      </span>
      <Bar w={86} />
      <Bar w={74} />
      <Bar w={80} />
    </span>
  ),
  timeProgress: () => (
    <span className="sk-stack sk-progress">
      {[72, 40, 18, 92].map((value, i) => (
        <span key={i} className="sk-meter">
          <span style={{ width: `${value}%` }} />
        </span>
      ))}
    </span>
  ),
  holidays: () => (
    <span className="sk-rows">
      {[0, 1, 2].map((i) => (
        <span key={i} className="sk-row">
          <span className="sk-date" />
          <Bar w={[54, 40, 48][i]} />
        </span>
      ))}
    </span>
  ),
};

export function WidgetSketch({ kind }: { kind: WidgetKind }) {
  return <span className={`sk sk-kind-${kind}`}>{SKETCHES[kind]()}</span>;
}
