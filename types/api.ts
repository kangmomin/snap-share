export interface Project {
  id: string;
  title: string;
  folderId: string;
  shareMode: "token" | "public";
  purpose: "download" | "select";
  slug: string;
  updatedAt: string;
}
