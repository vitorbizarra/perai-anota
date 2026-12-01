import type { ReactNode } from "react";

interface SettingRowProps {
  icon: ReactNode;
  title: string;
  description: string;
  action: ReactNode;
}

/** A row with an icon tile, a title, a description and an action on the right. */
export function SettingRow({ icon, title, description, action }: SettingRowProps) {
  return (
    <div className="setting-row">
      <span className="icon-tile">{icon}</span>
      <div className="setting-row-text">
        <div className="setting-row-title">{title}</div>
        <div className="settings-description">{description}</div>
      </div>
      <div className="setting-row-action">{action}</div>
    </div>
  );
}
