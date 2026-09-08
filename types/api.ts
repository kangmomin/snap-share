export interface Project {
  id: string;
  title: string;
  folderId: string;
  resourceKey: string;
  shareMode: "token" | "public" | "private";
  /** Compatibility with galleries created before independent permissions. */
  purpose?: "download" | "select";
  allowSelection?: boolean;
  allowDownload?: boolean;
  slug: string;
  updatedAt: string;
  role?: "owner" | "editor" | "viewer";
  lifecycle?: "active" | "archived" | "trashed";
  sharingPaused?: boolean;
  selectionDeadline?: string | null;
  folderVersion?: number;
  favorite?: boolean;
  codeCount?: number;
  submittedCount?: number;
  selectionCount?: number;
}

export interface GuestPolicy {
  label?: string | null;
  allowDownload?: boolean;
  allowSelection?: boolean;
  maxSelections?: number | null;
  submittedAt?: string | null;
  lastActiveAt?: string | null;
}

export function projectPermissions(
  project: Pick<Project, "purpose" | "allowSelection" | "allowDownload">,
) {
  return {
    allowSelection: project.allowSelection ?? project.purpose === "select",
    allowDownload: project.allowDownload ?? project.purpose !== "select",
  };
}
