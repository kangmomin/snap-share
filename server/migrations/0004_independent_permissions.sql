ALTER TABLE projects
 ADD COLUMN allow_selection boolean NOT NULL DEFAULT false,
 ADD COLUMN allow_download boolean NOT NULL DEFAULT true;
--> statement-breakpoint
UPDATE projects SET allow_selection = purpose = 'select', allow_download = purpose = 'download';
--> statement-breakpoint
-- Preserve existing select-project exceptions without granting downloads to other codes.
UPDATE share_codes c SET allow_download = false
WHERE c.allow_download IS NULL
 AND EXISTS (
  SELECT 1 FROM projects p WHERE p.id = c.project_id AND p.purpose = 'select'
   AND EXISTS (SELECT 1 FROM share_codes allowed WHERE allowed.project_id = p.id AND allowed.allow_download = true)
 );
--> statement-breakpoint
UPDATE projects p SET allow_download = true
WHERE p.purpose = 'select'
 AND EXISTS (SELECT 1 FROM share_codes c WHERE c.project_id = p.id AND c.allow_download = true);
--> statement-breakpoint
ALTER TABLE projects ADD CONSTRAINT projects_has_permission CHECK (allow_selection OR allow_download);
--> statement-breakpoint
ALTER TABLE share_codes ADD COLUMN allow_selection boolean;
--> statement-breakpoint
CREATE TABLE download_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 code_id uuid REFERENCES share_codes(id) ON DELETE CASCADE,
 user_id text REFERENCES "user"(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK (kind IN ('session','stream')),
 parent_id uuid,
 cancelled_at timestamptz,
 expires_at timestamptz NOT NULL DEFAULT now() + interval '15 seconds',
 CHECK ((code_id IS NULL) <> (user_id IS NULL))
);
--> statement-breakpoint
CREATE INDEX download_jobs_project_active_idx ON download_jobs(project_id,expires_at);
--> statement-breakpoint
CREATE TABLE permission_transitions (
 project_id uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
 code_id uuid REFERENCES share_codes(id) ON DELETE CASCADE,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 expires_at timestamptz NOT NULL DEFAULT now() + interval '30 seconds'
);
