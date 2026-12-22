// Small inline icons, bundled with the app (no icon fonts or remote assets).

const common = {
  width: 14,
  height: 14,
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

export function ChevronIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg {...common} style={{ transform: expanded ? "rotate(90deg)" : undefined }}>
      <path d="M6 4l4 4-4 4" />
    </svg>
  );
}

export function PlusIcon() {
  return (
    <svg {...common}>
      <path d="M8 3v10M3 8h10" />
    </svg>
  );
}

/** Arrows from the middle to both margins. */
export function FitWidthIcon() {
  return (
    <svg {...common}>
      <path d="M2 3v10M14 3v10M4.5 8h7M6.5 6l-2 2 2 2M9.5 6l2 2-2 2" />
    </svg>
  );
}

export function PencilIcon() {
  return (
    <svg {...common}>
      <path d="M10.5 2.5l3 3L6 13H3v-3z" />
    </svg>
  );
}

export function TrashIcon() {
  return (
    <svg {...common}>
      <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" />
    </svg>
  );
}

export function PanelLeftIcon() {
  return (
    <svg {...common}>
      <rect x="2" y="3" width="12" height="10" rx="1.5" />
      <path d="M6 3v10" />
    </svg>
  );
}

export function BellIcon() {
  return (
    <svg {...common}>
      <path d="M4 11.5V7a4 4 0 0 1 8 0v4.5l1 1H3z" />
      <path d="M6.5 14a1.5 1.5 0 0 0 3 0" />
    </svg>
  );
}

export function HashIcon() {
  return (
    <svg {...common}>
      <path d="M6.5 2.5L5 13.5M11 2.5L9.5 13.5M2.5 6h11M2 10h11" />
    </svg>
  );
}

export function GearIcon() {
  return (
    <svg {...common} strokeWidth={1.3}>
      <path d="M13.03 6.03L14.87 6.63L14.87 9.37L13.03 9.97L12.95 10.16L13.82 11.89L11.89 13.82L10.16 12.95L9.97 13.03L9.37 14.87L6.63 14.87L6.03 13.03L5.84 12.95L4.11 13.82L2.18 11.89L3.05 10.16L2.97 9.97L1.13 9.37L1.13 6.63L2.97 6.03L3.05 5.84L2.18 4.11L4.11 2.18L5.84 3.05L6.03 2.97L6.63 1.13L9.37 1.13L9.97 2.97L10.16 3.05L11.89 2.18L13.82 4.11L12.95 5.84Z" />
      <circle cx="8" cy="8" r="2.3" />
    </svg>
  );
}

export function DotsIcon() {
  return (
    <svg {...common} fill="currentColor" stroke="none">
      <circle cx="3.5" cy="8" r="1.3" />
      <circle cx="8" cy="8" r="1.3" />
      <circle cx="12.5" cy="8" r="1.3" />
    </svg>
  );
}

export function FullWidthIcon() {
  return (
    <svg {...common}>
      <path d="M2 3v10M14 3v10" />
      <path d="M4.5 8h7M6 6l-1.5 2L6 10M10 6l1.5 2-1.5 2" />
    </svg>
  );
}

export function ImageIcon() {
  return (
    <svg {...common}>
      <rect x="2" y="3" width="12" height="10" rx="1.5" />
      <circle cx="5.8" cy="6.5" r="1.1" />
      <path d="m3 12 3.5-3.5 2.5 2.5 1.5-1.5L13.5 12" />
    </svg>
  );
}

export function ClockIcon() {
  return (
    <svg {...common}>
      <circle cx="8" cy="8" r="6.2" />
      <path d="M8 4.6V8l2.3 1.5" />
    </svg>
  );
}

export function HomeIcon() {
  return (
    <svg {...common}>
      <path d="M2.5 7.2 8 2.5l5.5 4.7" />
      <path d="M4 6v7.5h3V10h2v3.5h3V6" />
    </svg>
  );
}

export function CalendarIcon() {
  return (
    <svg {...common}>
      <rect x="2.5" y="3.2" width="11" height="10.3" rx="1.5" />
      <path d="M2.5 6.6h11M5.5 1.8v2.6M10.5 1.8v2.6" />
    </svg>
  );
}

export function ChevronLeftIcon() {
  return (
    <svg {...common}>
      <path d="M10 4L6 8l4 4" />
    </svg>
  );
}

export function PageIcon() {
  return (
    <svg {...common}>
      <path d="M4 2h5.5L12.5 5v9h-8.5z" />
      <path d="M9.5 2v3h3" />
    </svg>
  );
}

/** A summation sign: a formula. */
export function SigmaIcon() {
  return (
    <svg {...common}>
      <path d="M12 3.5V2.5H4l4.5 5.5L4 13.5h8v-1" />
    </svg>
  );
}

/** Corners of a frame around the text: focus mode. */
export function FocusIcon() {
  return (
    <svg {...common}>
      <path d="M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3" />
      <path d="M5.5 6.5h5M5.5 9.5h5" />
    </svg>
  );
}

export function SunIcon() {
  return (
    <svg {...common}>
      <circle cx="8" cy="8" r="2.8" />
      <path d="M8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" />
    </svg>
  );
}

export function MoonIcon() {
  return (
    <svg {...common}>
      <path d="M13.5 9.8A5.8 5.8 0 0 1 6.2 2.5a5.8 5.8 0 1 0 7.3 7.3z" />
    </svg>
  );
}

export function MonitorIcon() {
  return (
    <svg {...common}>
      <rect x="1.8" y="2.5" width="12.4" height="8.5" rx="1.3" />
      <path d="M5.5 14h5M8 11v3" />
    </svg>
  );
}

export function DownloadIcon() {
  return (
    <svg {...common}>
      <path d="M8 2v8M4.8 7l3.2 3.2L11.2 7M2.5 12v1.5h11V12" />
    </svg>
  );
}

export function DatabaseIcon() {
  return (
    <svg {...common}>
      <ellipse cx="8" cy="3.6" rx="5" ry="1.8" />
      <path d="M3 3.6v8.8c0 1 2.2 1.8 5 1.8s5-.8 5-1.8V3.6M3 8c0 1 2.2 1.8 5 1.8S13 9 13 8" />
    </svg>
  );
}

export function PaletteIcon() {
  return (
    <svg {...common}>
      <path d="M8 1.8a6.2 6.2 0 0 0 0 12.4c.9 0 1.4-.6 1.4-1.3 0-.9-.8-1.2-.8-2 0-.7.6-1.2 1.3-1.2h1.6a2.7 2.7 0 0 0 2.7-2.7C14.2 4.2 11.4 1.8 8 1.8z" />
      <circle cx="5" cy="7" r=".7" fill="currentColor" />
      <circle cx="7.2" cy="4.6" r=".7" fill="currentColor" />
      <circle cx="10.2" cy="4.8" r=".7" fill="currentColor" />
    </svg>
  );
}

export function InfoIcon() {
  return (
    <svg {...common}>
      <circle cx="8" cy="8" r="6.2" />
      <path d="M8 7.2v4M8 4.9v.1" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg {...common}>
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}

/** A capital T: text and fonts. */
export function TextIcon() {
  return (
    <svg {...common}>
      <path d="M3.5 4V2.8h9V4M8 2.8v10.4M6 13.2h4" />
    </svg>
  );
}

/** Lines of text, closer together when compact. */
export function DensityIcon({ compact = false }: { compact?: boolean }) {
  const ys = compact ? [3.5, 6.5, 9.5, 12.5] : [4, 8, 12];
  return (
    <svg {...common}>
      {ys.map((y) => (
        <path key={y} d={`M3 ${y}h10`} />
      ))}
    </svg>
  );
}

/** A star, filled for favorites. */
export function StarIcon({ filled = false }: { filled?: boolean }) {
  return (
    <svg {...common} fill={filled ? "currentColor" : "none"}>
      <path d="M8 1.9l1.85 3.75 4.15.6-3 2.92.71 4.13L8 11.35 4.29 13.3 5 9.17 2 6.25l4.15-.6z" />
    </svg>
  );
}

export function CheckIcon() {
  return (
    <svg {...common} strokeWidth={2}>
      <path d="M3.5 8.3l3 3 6-6.6" />
    </svg>
  );
}

export function LockIcon() {
  return (
    <svg {...common}>
      <rect x="3" y="7" width="10" height="7" rx="1.3" />
      <path d="M5.3 7V5.2a2.7 2.7 0 0 1 5.4 0V7" />
    </svg>
  );
}

export function AlertIcon() {
  return (
    <svg {...common}>
      <path d="M8 2.2l6.2 11H1.8z" />
      <path d="M8 6.6v3M8 11.4v.1" />
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg {...common}>
      <circle cx="7" cy="7" r="4.6" />
      <path d="M10.4 10.4l3.6 3.6" />
    </svg>
  );
}

/** Two arrows going round: checking for updates. */
export function RefreshIcon() {
  return (
    <svg {...common}>
      <path d="M13 7.5A5 5 0 0 0 3.6 5.2" />
      <path d="M3 8.5a5 5 0 0 0 9.4 2.3" />
      <path d="M3.2 2.6v2.9h2.9M12.8 13.4v-2.9H9.9" />
    </svg>
  );
}

export function RestoreIcon() {
  return (
    <svg {...common}>
      <path d="M3 7.5A5 5 0 1 1 4.6 11.4" />
      <path d="M2.8 3.8v3.9h3.9" />
    </svg>
  );
}

export function MoveIcon() {
  return (
    <svg {...common}>
      <path d="M2.5 8h8M7.5 5l3 3-3 3" />
      <path d="M10 2.5h2.2a1.3 1.3 0 0 1 1.3 1.3v8.4a1.3 1.3 0 0 1-1.3 1.3H10" />
    </svg>
  );
}

export function GlobeIcon() {
  return (
    <svg {...common}>
      <circle cx="8" cy="8" r="6.2" />
      <path d="M1.8 8h12.4M8 1.8c1.7 1.7 2.5 3.8 2.5 6.2S9.7 12.5 8 14.2C6.3 12.5 5.5 10.4 5.5 8S6.3 3.5 8 1.8z" />
    </svg>
  );
}

export function FileTextIcon() {
  return (
    <svg {...common}>
      <path d="M4 2h5.5L12.5 5v9h-8.5z" />
      <path d="M9.5 2v3h3M6 8.5h4M6 11h4" />
    </svg>
  );
}

export function CopyIcon() {
  return (
    <svg {...common}>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5V3.8a1.3 1.3 0 0 0-1.3-1.3H3.8a1.3 1.3 0 0 0-1.3 1.3v5.4a1.3 1.3 0 0 0 1.3 1.3h1.7" />
    </svg>
  );
}

export function PlugIcon() {
  return (
    <svg {...common}>
      <path d="M6 2v3M10 2v3M4.5 5h7v2.5a3.5 3.5 0 0 1-7 0zM8 11v3" />
    </svg>
  );
}

export function UndoIcon() {
  return (
    <svg {...common}>
      <path d="M5.5 3.5L2.5 6.5l3 3" />
      <path d="M2.5 6.5h7a3.5 3.5 0 010 7H7" />
    </svg>
  );
}

export function RedoIcon() {
  return (
    <svg {...common}>
      <path d="M10.5 3.5l3 3-3 3" />
      <path d="M13.5 6.5h-7a3.5 3.5 0 000 7H9" />
    </svg>
  );
}

export function EyeIcon() {
  return (
    <svg {...common}>
      <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="2" />
    </svg>
  );
}

export function EyeOffIcon() {
  return (
    <svg {...common}>
      <path d="M6.6 3.7A6.6 6.6 0 0 1 8 3.5c4 0 6.5 4.5 6.5 4.5a11.6 11.6 0 0 1-1.7 2.2M10.1 11.9A6.3 6.3 0 0 1 8 12.5C4 12.5 1.5 8 1.5 8a11.4 11.4 0 0 1 2.6-3" />
      <path d="M6.6 6.6a2 2 0 0 0 2.8 2.8M2 2l12 12" />
    </svg>
  );
}

export function SmileIcon() {
  return (
    <svg {...common}>
      <circle cx="8" cy="8" r="6.2" />
      <path d="M5.5 9.5a3 3 0 0 0 5 0M6 6.3h.01M10 6.3h.01" />
    </svg>
  );
}

/** A letter, for "use initials". */
export function InitialsIcon() {
  return (
    <svg {...common}>
      <path d="M3.5 13 8 3l4.5 10M5.2 9.5h5.6" />
    </svg>
  );
}

export function ShuffleIcon() {
  return (
    <svg {...common}>
      <path d="M2 4.5h2.5c3 0 4 7 7 7H14M2 11.5h2.5c1.2 0 2-1 2.7-2.3M9 6.8c.7-1.3 1.5-2.3 2.5-2.3H14" />
      <path d="M12 2.5l2 2-2 2M12 9.5l2 2-2 2" />
    </svg>
  );
}

export function FolderIcon() {
  return (
    <svg {...common}>
      <path d="M2 4.3A1.3 1.3 0 0 1 3.3 3h2.9l1.5 1.6h5A1.3 1.3 0 0 1 14 5.9v6.8a1.3 1.3 0 0 1-1.3 1.3H3.3A1.3 1.3 0 0 1 2 12.7z" />
    </svg>
  );
}

/** A box with a lid: a zip archive to import. */
export function ArchiveIcon() {
  return (
    <svg {...common}>
      <rect x="2" y="2.8" width="12" height="3.2" rx="0.8" />
      <path d="M3 6v6.7A1.3 1.3 0 0 0 4.3 14h7.4a1.3 1.3 0 0 0 1.3-1.3V6" />
      <path d="M6.5 8.8h3" />
    </svg>
  );
}

/** A bound notebook: a vault of notes to import. */
export function NotebookIcon() {
  return (
    <svg {...common}>
      <path d="M4 2h7.7A1.3 1.3 0 0 1 13 3.3v9.4a1.3 1.3 0 0 1-1.3 1.3H4z" />
      <path d="M4 2v12M2.5 5h3M2.5 8h3M2.5 11h3M7 5.5h3.5" />
    </svg>
  );
}

export function UploadIcon() {
  return (
    <svg {...common}>
      <path d="M8 10.5V2.5M5 5.5l3-3 3 3" />
      <path d="M2.5 10.5v2a1.3 1.3 0 0 0 1.3 1.3h8.4a1.3 1.3 0 0 0 1.3-1.3v-2" />
    </svg>
  );
}

/** A folded map: the app tour. */
export function MapIcon() {
  return (
    <svg {...common}>
      <path d="M2 4l4-1.5 4 1.5 4-1.5v9.5L10 13.5 6 12 2 13.5z" />
      <path d="M6 2.5V12M10 4v9.5" />
    </svg>
  );
}

export function ArrowLeftIcon() {
  return (
    <svg {...common}>
      <path d="M13.5 8h-11M6.5 4l-4 4 4 4" />
    </svg>
  );
}

export function ArrowRightIcon() {
  return (
    <svg {...common}>
      <path d="M2.5 8h11M9.5 4l4 4-4 4" />
    </svg>
  );
}

export function ArrowUpIcon() {
  return (
    <svg {...common}>
      <path d="M8 13.5v-11M4 6.5l4-4 4 4" />
    </svg>
  );
}

export function ArrowDownIcon() {
  return (
    <svg {...common}>
      <path d="M8 2.5v11M4 9.5l4 4 4-4" />
    </svg>
  );
}

/** Four arrows, for moving something around (e.g. repositioning a cover). */
export function ArrowsMoveIcon() {
  return (
    <svg {...common}>
      <path d="M8 1.8v12.4M1.8 8h12.4" />
      <path d="M6 3.8l2-2 2 2M6 12.2l2 2 2-2M3.8 6l-2 2 2 2M12.2 6l2 2-2 2" />
    </svg>
  );
}

/** Two arrows in a loop, for turning something into something else. */
export function ConvertIcon() {
  return (
    <svg {...common}>
      <path d="M2.5 6.5a5 5 0 0 1 9-2.3M13.5 9.5a5 5 0 0 1-9 2.3" />
      <path d="M11.8 1.8v2.6H9.2M4.2 14.2v-2.6h2.6" />
    </svg>
  );
}

export function DuplicateIcon() {
  return (
    <svg {...common}>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5V3.8a1.3 1.3 0 0 0-1.3-1.3H3.8a1.3 1.3 0 0 0-1.3 1.3v5.4a1.3 1.3 0 0 0 1.3 1.3h1.7M9.5 7.7v3.6M7.7 9.5h3.6" />
    </svg>
  );
}

export function ScissorsIcon() {
  return (
    <svg {...common}>
      <circle cx="4" cy="4.5" r="2" />
      <circle cx="4" cy="11.5" r="2" />
      <path d="M5.7 5.6 13.5 12M5.7 10.4 13.5 4" />
    </svg>
  );
}

/** A clipboard with an arrow pointing up: paste above. */
export function PasteAboveIcon() {
  return (
    <svg {...common}>
      <path d="M5.5 3H4.3A1.3 1.3 0 0 0 3 4.3v8.4A1.3 1.3 0 0 0 4.3 14h7.4a1.3 1.3 0 0 0 1.3-1.3V4.3A1.3 1.3 0 0 0 11.7 3h-1.2" />
      <rect x="5.5" y="1.8" width="5" height="2.4" rx="0.8" />
      <path d="M8 11.5V7M6.2 8.8 8 7l1.8 1.8" />
    </svg>
  );
}

/** A clipboard with an arrow pointing down: paste below. */
export function PasteBelowIcon() {
  return (
    <svg {...common}>
      <path d="M5.5 3H4.3A1.3 1.3 0 0 0 3 4.3v8.4A1.3 1.3 0 0 0 4.3 14h7.4a1.3 1.3 0 0 0 1.3-1.3V4.3A1.3 1.3 0 0 0 11.7 3h-1.2" />
      <rect x="5.5" y="1.8" width="5" height="2.4" rx="0.8" />
      <path d="M8 6.5V11M6.2 9.2 8 11l1.8-1.8" />
    </svg>
  );
}

/** Four tiles of different sizes, for the start screen's widgets. */
export function LayoutIcon() {
  return (
    <svg {...common}>
      <rect x="2" y="2" width="5.2" height="7" rx="1.2" />
      <rect x="8.8" y="2" width="5.2" height="4" rx="1.2" />
      <rect x="8.8" y="7.6" width="5.2" height="6.4" rx="1.2" />
      <rect x="2" y="10.6" width="5.2" height="3.4" rx="1.2" />
    </svg>
  );
}

/** A list of events, each with a dot. */
export function AgendaIcon() {
  return (
    <svg {...common}>
      <path d="M6.5 4h7M6.5 8h7M6.5 12h7" />
      <circle cx="3" cy="4" r="0.9" fill="currentColor" />
      <circle cx="3" cy="8" r="0.9" fill="currentColor" />
      <circle cx="3" cy="12" r="0.9" fill="currentColor" />
    </svg>
  );
}

/** A sticky note with a folded corner. */
export function NoteIcon() {
  return (
    <svg {...common}>
      <path d="M13.5 9.5V3.8a1.3 1.3 0 0 0-1.3-1.3H3.8a1.3 1.3 0 0 0-1.3 1.3v8.4a1.3 1.3 0 0 0 1.3 1.3h5.7z" />
      <path d="M9.5 13.5v-2.7a1.3 1.3 0 0 1 1.3-1.3h2.7" />
    </svg>
  );
}

/** A pushpin. */
export function PinIcon() {
  return (
    <svg {...common}>
      <path d="M9.8 2.2l4 4-2.3.9-2.6 2.6.3 2.6-1.1 1.1-5.5-5.5 1.1-1.1 2.6.3 2.6-2.6z" />
      <path d="M5.3 10.7 2.2 13.8" />
    </svg>
  );
}

/** Checked boxes in a list, for tasks. */
export function TasksIcon() {
  return (
    <svg {...common}>
      <rect x="2" y="2.5" width="4" height="4" rx="1" />
      <rect x="2" y="9.5" width="4" height="4" rx="1" />
      <path d="M8.5 4.5h5.5M8.5 11.5h5.5" />
    </svg>
  );
}

/** Two diagonal arrows apart, for resizing. */
export function ResizeIcon() {
  return (
    <svg {...common}>
      <path d="M13.5 9v4.5H9M2.5 7V2.5H7M13.5 13.5l-4-4M2.5 2.5l4 4" />
    </svg>
  );
}

/** A grip of six dots, to drag something by. */
export function GripIcon() {
  return (
    <svg {...common} fill="currentColor" stroke="none">
      {[4.5, 8, 11.5].flatMap((y) => [6, 10].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.1" />))}
    </svg>
  );
}

/** A box with a check mark, for a checklist. */
export function ChecklistIcon() {
  return (
    <svg {...common}>
      <rect x="2.5" y="2.5" width="11" height="11" rx="2.2" />
      <path d="M5.4 8.2l1.8 1.8 3.5-3.7" />
    </svg>
  );
}

/** An hourglass, for counting down. */
export function HourglassIcon() {
  return (
    <svg {...common}>
      <path d="M4 2h8M4 14h8" />
      <path d="M5 2v1.8c0 1.3.7 2.4 1.8 3.1L8 8l1.2-.9A3.7 3.7 0 0 0 11 3.8V2" />
      <path d="M5 14v-1.8c0-1.3.7-2.4 1.8-3.1L8 8l1.2.9a3.7 3.7 0 0 1 1.8 3.3V14" />
    </svg>
  );
}

/** A stopwatch, for a focus timer. */
export function TimerIcon() {
  return (
    <svg {...common}>
      <circle cx="8" cy="9" r="5.3" />
      <path d="M8 6.2V9l1.8 1.2M6.3 1.8h3.4M12.4 4.1l1-1" />
    </svg>
  );
}

/** Bars partly filled, for the passing of time. */
export function ProgressIcon() {
  return (
    <svg {...common}>
      <path d="M2.5 4h11M2.5 8h11M2.5 12h11" strokeOpacity="0.35" />
      <path d="M2.5 4h8M2.5 8h4.5M2.5 12h9.5" />
    </svg>
  );
}

/** A flag, for holidays. */
export function FlagIcon() {
  return (
    <svg {...common}>
      <path d="M3.5 14V2.5" />
      <path d="M3.5 3h8.2l-1.6 2.7 1.6 2.8H3.5" />
    </svg>
  );
}

/** A triangle pointing right, to start. */
export function PlayIcon() {
  return (
    <svg {...common}>
      <path d="M5 3.2v9.6L12.5 8z" fill="currentColor" />
    </svg>
  );
}

/** Two bars, to pause. */
export function PauseIcon() {
  return (
    <svg {...common}>
      <path d="M5.5 3.5v9M10.5 3.5v9" strokeWidth="2.2" />
    </svg>
  );
}

/** A clock with an arrow going back around it, for what was opened before. */
export function HistoryIcon() {
  return (
    <svg {...common}>
      <path d="M2.6 8a5.4 5.4 0 1 0 1.6-3.8" />
      <path d="M2.4 2.6v2.6H5" />
      <path d="M8 5.2V8l2 1.3" />
    </svg>
  );
}

/** A grid of squares, some filled: days written on. */
export function ActivityIcon() {
  return (
    <svg {...common}>
      <rect x="2" y="2" width="3.4" height="3.4" rx="0.8" />
      <rect x="6.3" y="2" width="3.4" height="3.4" rx="0.8" fill="currentColor" />
      <rect x="10.6" y="2" width="3.4" height="3.4" rx="0.8" />
      <rect x="2" y="6.3" width="3.4" height="3.4" rx="0.8" fill="currentColor" />
      <rect x="6.3" y="6.3" width="3.4" height="3.4" rx="0.8" />
      <rect x="10.6" y="6.3" width="3.4" height="3.4" rx="0.8" fill="currentColor" />
      <rect x="2" y="10.6" width="3.4" height="3.4" rx="0.8" />
      <rect x="6.3" y="10.6" width="3.4" height="3.4" rx="0.8" fill="currentColor" />
      <rect x="10.6" y="10.6" width="3.4" height="3.4" rx="0.8" />
    </svg>
  );
}

/** A calendar page with an arrow going back: days like today, before. */
export function OnThisDayIcon() {
  return (
    <svg {...common}>
      <path d="M13.5 7.5V4.5a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4.5V12A1.5 1.5 0 0 0 4 13.5h3.5" />
      <path d="M2.5 6.5h11M5.5 1.8v2.4M10.5 1.8v2.4" />
      <path d="M10.2 10.4a2.6 2.6 0 1 1 .8 2.4" />
      <path d="M10 8.9v1.6h1.6" />
    </svg>
  );
}

/** A pear. */
export function PearIcon() {
  return (
    <svg {...common}>
      <path d="M8 4.2c-1.6 0-2.1 1.4-2 2.6.1 1-1.8 2-2 4.1-.2 2.3 1.6 3.6 4 3.6s4.2-1.3 4-3.6c-.2-2.1-2.1-3.1-2-4.1.1-1.2-.4-2.6-2-2.6Z" />
      <path d="M8 4.2c0-1 .3-1.8 1-2.4M9.2 2.6c1-.8 2.2-.7 2.8-.2-.7.8-1.8 1-2.8.2Z" />
    </svg>
  );
}

/** A flame: things kept up day after day. */
export function FlameIcon() {
  return (
    <svg {...common}>
      <path d="M8 14.2c2.6 0 4.3-1.7 4.3-4.1 0-2.6-2-4-2.7-6.6-.9 1-1.2 2.1-1.2 3C7.2 5.2 6.3 3.6 6.5 1.8 4.6 3.4 3.7 6 3.7 10.1c0 2.4 1.7 4.1 4.3 4.1Z" />
      <path d="M8 14.2c-1.1 0-1.9-.8-1.9-1.9 0-1.2.9-1.7 1.3-2.9.6.6 2.4 1.5 2.4 2.9 0 1.1-.8 1.9-1.8 1.9Z" />
    </svg>
  );
}

export function TagIcon() {
  return (
    <svg {...common}>
      <path d="M2.5 2.5h5.2l6 6a1.2 1.2 0 0 1 0 1.7l-3.5 3.5a1.2 1.2 0 0 1-1.7 0l-6-6z" />
      <circle cx="5.4" cy="5.4" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** The system tray: a screen with a small icon at its bottom right corner. */
export function TrayIcon() {
  return (
    <svg {...common}>
      <rect x="1.8" y="2.5" width="12.4" height="9" rx="1.4" />
      <path d="M5.5 14h5" />
      <rect x="9.6" y="7.8" width="2.4" height="1.9" rx="0.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** A power symbol, for starting with the system. */
export function PowerIcon() {
  return (
    <svg {...common}>
      <path d="M8 2v5.5" />
      <path d="M4.6 4.3a5 5 0 1 0 6.8 0" />
    </svg>
  );
}

/** A keyboard, for a shortcut. */
export function KeyboardIcon() {
  return (
    <svg {...common}>
      <rect x="1.5" y="4" width="13" height="8.5" rx="1.4" />
      <path d="M4.3 6.9h.01M6.8 6.9h.01M9.3 6.9h.01M11.8 6.9h.01M5.2 9.8h5.6" />
    </svg>
  );
}

/** An inbox tray, where quick notes land. */
export function InboxIcon() {
  return (
    <svg {...common}>
      <path d="M2 9.2 3.9 3.6a1 1 0 0 1 .9-.6h6.4a1 1 0 0 1 .9.6L14 9.2V12a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 12Z" />
      <path d="M2 9.2h3.3l.9 1.6h3.6l.9-1.6H14" />
    </svg>
  );
}

/** A window with a tab: open in a new tab. */
export function TabIcon() {
  return (
    <svg {...common}>
      <rect x="2" y="3" width="12" height="10" rx="1.5" />
      <path d="M2 6.5h6.5V3" />
    </svg>
  );
}

/** A question mark in a speech bubble: a quiz. */
export function QuizIcon() {
  return (
    <svg {...common}>
      <path d="M2.5 3.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H7l-3 2.5v-2.5h-.5a1 1 0 0 1-1-1z" />
      <path d="M6.6 5.4a1.45 1.45 0 1 1 1.9 1.4c-.35.13-.5.4-.5.75v.25M8 9.6v.1" />
    </svg>
  );
}

export function TableIcon() {
  return (
    <svg {...common}>
      <rect x="2" y="3" width="12" height="10" rx="1.5" />
      <path d="M2 6.5h12M6.5 6.5V13" />
    </svg>
  );
}

export function CodeIcon() {
  return (
    <svg {...common}>
      <path d="M5 4.5L1.5 8 5 11.5M11 4.5L14.5 8 11 11.5M9 3.5l-2 9" />
    </svg>
  );
}
