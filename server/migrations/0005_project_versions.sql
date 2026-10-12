ALTER TABLE projects ADD COLUMN primary_version_name text NOT NULL DEFAULT '셀렉'
 CHECK (char_length(primary_version_name) BETWEEN 1 AND 40);
--> statement-breakpoint
-- Additional delivery rounds (e.g. 1차 보정). The project folder itself stays the primary version.
CREATE TABLE project_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
 source text NOT NULL CHECK (source IN ('link','subfolder')),
 folder_id text NOT NULL,
 resource_key text NOT NULL DEFAULT '',
 published boolean NOT NULL DEFAULT true,
 allow_download boolean NOT NULL DEFAULT true,
 position integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX project_versions_project_idx ON project_versions(project_id, position, created_at);
