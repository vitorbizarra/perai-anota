import { WORKSPACE_COLORS, workspaceColorKey, type Workspace } from "../api/workspaces";
import { t } from "../i18n";
import { IconContent } from "../ui/IconContent";

export function workspaceLabel(workspace: Pick<Workspace, "name"> | undefined): string {
  return workspace?.name || t("defaultWorkspaceName");
}

/** Up to two initials: the first letters of the first two words of the name. */
export function workspaceInitials(workspace: Pick<Workspace, "name"> | undefined): string {
  const words = workspaceLabel(workspace).trim().split(/\s+/);
  const initials = words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("");
  return initials.toUpperCase() || "?";
}

/** What a workspace looks like, possibly with unsaved edits. */
export type Appearance = Pick<Workspace, "id" | "name" | "icon" | "color">;

/** The workspace's emoji or image, or its initials on its background color. */
export function WorkspaceAvatar({
  workspace,
  size = "small",
}: {
  workspace: Appearance | undefined;
  size?: "small" | "large";
}) {
  const className = `workspace-avatar${size === "large" ? " workspace-avatar-large" : ""}`;
  if (workspace?.icon) {
    return (
      <span className={`${className} has-icon`} aria-hidden="true">
        <IconContent icon={workspace.icon} />
      </span>
    );
  }
  const initials = workspaceInitials(workspace);
  return (
    <span
      className={className}
      style={{ background: WORKSPACE_COLORS[workspaceColorKey(workspace)] }}
      data-letters={Array.from(initials).length}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}
