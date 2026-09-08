export interface Project {
  id: string;
  title: string;
  folderId: string;
  resourceKey: string;
  shareMode: "token" | "public" | "private";
  purpose: "download" | "select";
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
  maxSelections?: number | null;
  submittedAt?: string | null;
  lastActiveAt?: string | null;
}
