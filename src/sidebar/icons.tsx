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

export function PageIcon() {
  return (
    <svg {...common}>
      <path d="M4 2h5.5L12.5 5v9h-8.5z" />
      <path d="M9.5 2v3h3" />
    </svg>
  );
}
