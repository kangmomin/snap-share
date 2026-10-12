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
  /** 프로젝트 폴더 자체(기본 버전)의 이름 — 예: "셀렉" */
  primaryVersionName?: string;
}

/** 기본 폴더 외의 추가 버전 (1차 보정 등) */
export interface ProjectVersion {
  id: string;
  name: string;
  source: "link" | "subfolder";
  folderId: string;
  published: boolean;
  allowDownload: boolean;
  position: number;
}

/** 게스트 메타에 내려오는 버전 요약 (폴더 정보 제외) */
export interface GuestVersion {
  id: string;
  name: string;
  published: boolean;
  allowDownload: boolean;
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
