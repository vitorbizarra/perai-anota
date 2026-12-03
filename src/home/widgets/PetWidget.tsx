import { useEffect, useRef, useState } from "react";

import { daysBetween } from "../../calendar/calendarDates";
import { format, t, type MessageKey } from "../../i18n";
import type { WidgetProps } from "../widgetTypes";
import { useActivity } from "./activity";
import { useNow, useToday } from "./shared";

type Mood = "sleeping" | "excited" | "happy" | "bored" | "sad" | "petted" | "dizzy";

/** What it says in each mood; one is picked per day, so it does not change at every look. */
const MESSAGES: Record<Mood, MessageKey[]> = {
  sleeping: ["widgetPetSleeping1", "widgetPetSleeping2"],
  excited: ["widgetPetExcited1", "widgetPetExcited2", "widgetPetExcited3"],
  happy: ["widgetPetHappy1", "widgetPetHappy2", "widgetPetHappy3"],
  bored: ["widgetPetBored1", "widgetPetBored2", "widgetPetBored3"],
  sad: ["widgetPetSad1", "widgetPetSad2"],
  petted: ["widgetPetPetted1", "widgetPetPetted2", "widgetPetPetted3"],
  dizzy: ["widgetPetDizzy"],
};

/** Clicks within a few seconds that make it dizzy. */
const DIZZY_CLICKS = 8;
const PETTED_MS = 1800;
const DIZZY_MS = 4000;

function pick<T>(list: readonly T[], seed: string): T {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return list[Math.abs(hash) % list.length];
}

function Eyes({ mood }: { mood: Mood }) {
  switch (mood) {
    case "sleeping":
      return (
        <g className="pet-stroke">
          <path d="M37 67 Q41 70.5 45 67" />
          <path d="M55 67 Q59 70.5 63 67" />
        </g>
      );
    case "excited":
    case "petted":
      return (
        <g className="pet-stroke">
          <path d="M37 68.5 Q41 63.5 45 68.5" />
          <path d="M55 68.5 Q59 63.5 63 68.5" />
        </g>
      );
    case "dizzy":
      return (
        <g className="pet-stroke">
          <path d="M38 64 L44 70 M44 64 L38 70" />
          <path d="M56 64 L62 70 M62 64 L56 70" />
        </g>
      );
    case "sad":
      return (
        <>
          <g className="pet-eyes">
            <ellipse cx="41" cy="68" rx="2.6" ry="3.2" />
            <ellipse cx="59" cy="68" rx="2.6" ry="3.2" />
          </g>
          <g className="pet-stroke thin">
            <path d="M36.5 62.5 L44 61" />
            <path d="M63.5 62.5 L56 61" />
          </g>
        </>
      );
    default:
      return (
        <g className="pet-eyes blink">
          <ellipse cx="41" cy="67.5" rx="2.6" ry="3.4" />
          <ellipse cx="59" cy="67.5" rx="2.6" ry="3.4" />
          <circle className="pet-glint" cx="42" cy="66.2" r="0.9" />
          <circle className="pet-glint" cx="60" cy="66.2" r="0.9" />
        </g>
      );
  }
}

function Mouth({ mood }: { mood: Mood }) {
  switch (mood) {
    case "sleeping":
      return <circle className="pet-fill" cx="50" cy="78" r="1.8" />;
    case "excited":
    case "petted":
      return <path className="pet-fill" d="M44 75.5 Q50 85 56 75.5 Z" />;
    case "bored":
      return <path className="pet-stroke" d="M46 78.5 L54 78.5" />;
    case "sad":
      return <path className="pet-stroke" d="M45 80 Q50 75.5 55 80" />;
    case "dizzy":
      return <path className="pet-stroke" d="M44 78 Q47 75.5 50 78 T56 78" />;
    default:
      return <path className="pet-stroke" d="M45 76.5 Q50 81.5 55 76.5" />;
  }
}

/** The pear itself: a body, a stem and a leaf, and a face that shows its mood. */
function Pear({ mood }: { mood: Mood }) {
  return (
    <svg className="pet-pear" viewBox="0 0 100 112" aria-hidden="true">
      <ellipse className="pet-shadow" cx="50" cy="106" rx="22" ry="3.5" />
      <g className="pet-body-group">
        <path className="pet-stem" d="M50 22 Q50.5 13 55 8" />
        <path className="pet-leaf" d="M53.5 13.5 Q63 3.5 73 9 Q64 19.5 53.5 13.5 Z" />
        <path
          className="pet-body"
          d="M50 20 C40 20 36.5 29 37.5 39 C38.5 47 25 55 23.5 72 C22 91 35 103 50 103 C65 103 78 91 76.5 72 C75 55 61.5 47 62.5 39 C63.5 29 60 20 50 20 Z"
        />
        <path className="pet-shine" d="M33 66 C33 58 37 53 41 50" />
        <ellipse className="pet-cheek" cx="34.5" cy="75" rx="4.5" ry="2.8" />
        <ellipse className="pet-cheek" cx="65.5" cy="75" rx="4.5" ry="2.8" />
        <Eyes mood={mood} />
        <Mouth mood={mood} />
      </g>
      {mood === "sleeping" && (
        <g className="pet-zzz">
          <text x="70" y="40">z</text>
          <text x="78" y="30">z</text>
          <text x="86" y="20">Z</text>
        </g>
      )}
      {mood === "excited" && (
        <g className="pet-sparkles">
          <path d="M18 34 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 Z" />
          <path d="M82 44 l1.5 3.5 3.5 1.5 -3.5 1.5 -1.5 3.5 -1.5 -3.5 -3.5 -1.5 3.5 -1.5 Z" />
        </g>
      )}
    </svg>
  );
}

/** A pear that lives on the start screen: happy when you write, sleepy at night, glad to be petted. */
export function PetWidget({ widget, context, onChange }: WidgetProps) {
  const activity = useActivity(context);
  const today = useToday();
  const now = useNow();
  const [petted, setPetted] = useState<number[]>([]);
  const [hearts, setHearts] = useState<{ id: number; x: number }[]>([]);
  const [renaming, setRenaming] = useState(false);
  const [, setTick] = useState(0);
  const nextHeart = useRef(0);

  // Back to its own mood a moment after the last pat, and over the dizziness a bit later.
  useEffect(() => {
    if (petted.length === 0) return;
    const glad = window.setTimeout(() => setTick((tick) => tick + 1), PETTED_MS);
    const over = window.setTimeout(() => setPetted([]), DIZZY_MS);
    return () => {
      window.clearTimeout(glad);
      window.clearTimeout(over);
    };
  }, [petted]);

  const hour = now.getHours();
  const recentPats = petted.filter((at) => Date.now() - at < DIZZY_MS);
  let mood: Mood;
  if (recentPats.length >= DIZZY_CLICKS) mood = "dizzy";
  else if (petted.length > 0 && Date.now() - petted[petted.length - 1] < PETTED_MS) mood = "petted";
  else if (hour >= 23 || hour < 6) mood = "sleeping";
  else if (activity.today > 0 && (activity.today >= 5 || activity.streak >= 3)) mood = "excited";
  else if (activity.today > 0) mood = "happy";
  else if (activity.loaded && (!activity.last || daysBetween(activity.last, today) >= 3)) mood = "sad";
  else mood = "bored";

  const name = widget.title?.trim() || t("widgetPetDefaultName");
  const message = format(pick(MESSAGES[mood], `${today}:${mood}:${petted.length}`), { name });
  const pagesToday = activity.days.get(today)?.pages ?? 0;

  const pet = () => {
    setPetted((current) => [...current.filter((at) => Date.now() - at < DIZZY_MS), Date.now()]);
    const id = nextHeart.current++;
    setHearts((current) => [...current, { id, x: 25 + Math.random() * 50 }]);
    window.setTimeout(() => setHearts((current) => current.filter((heart) => heart.id !== id)), 1200);
  };

  return (
    <div className={`pet-widget mood-${mood}`}>
      <p className="pet-bubble" aria-live="polite">
        {message}
      </p>
      <button
        type="button"
        className="pet-button"
        onClick={pet}
        aria-label={format("widgetPetPat", { name })}
        title={format("widgetPetPat", { name })}
      >
        <Pear mood={mood} />
        {hearts.map((heart) => (
          <span key={heart.id} className="pet-heart" style={{ left: `${heart.x}%` }} aria-hidden="true">
            ♥
          </span>
        ))}
      </button>
      <div className="pet-footer">
        {renaming ? (
          <input
            className="pet-name-input"
            defaultValue={widget.title ?? ""}
            placeholder={t("widgetPetDefaultName")}
            aria-label={t("widgetPetName")}
            maxLength={24}
            autoFocus
            onBlur={(event) => {
              onChange({ title: event.target.value.trim() });
              setRenaming(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") setRenaming(false);
            }}
          />
        ) : (
          <button
            type="button"
            className="pet-name"
            onClick={() => setRenaming(true)}
            title={t("widgetPetRename")}
          >
            {name}
          </button>
        )}
        <span className="pet-status">
          {activity.streak > 0 && <span title={format("widgetActivityStreak", { count: String(activity.streak) })}>🔥 {activity.streak}</span>}
          {pagesToday > 0
            ? format(pagesToday === 1 ? "widgetPetFedOne" : "widgetPetFed", { count: String(pagesToday) })
            : t("widgetPetHungry")}
        </span>
      </div>
    </div>
  );
}
