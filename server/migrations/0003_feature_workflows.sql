ALTER TABLE projects
 ADD COLUMN sharing_paused boolean NOT NULL DEFAULT false,
 ADD COLUMN lifecycle text NOT NULL DEFAULT 'active' CHECK (lifecycle IN ('active','archived','trashed')),
 ADD COLUMN selection_deadline timestamptz,
 ADD COLUMN folder_version integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE share_codes
 ADD COLUMN allow_download boolean,
 ADD COLUMN max_uses integer CHECK (max_uses > 0),
 ADD COLUMN use_count integer NOT NULL DEFAULT 0,
 ADD COLUMN max_selections integer CHECK (max_selections > 0),
 ADD COLUMN submitted_at timestamptz,
 ADD COLUMN last_active_at timestamptz;
--> statement-breakpoint
ALTER TABLE selections ADD COLUMN folder_path text NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE project_members (
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 role text NOT NULL CHECK (role IN ('editor','viewer')),
 PRIMARY KEY (project_id,user_id)
);
CREATE INDEX project_members_user_idx ON project_members(user_id);
--> statement-breakpoint
CREATE TABLE project_favorites (
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 PRIMARY KEY (project_id,user_id)
);
--> statement-breakpoint
CREATE TABLE owner_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 device text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 last_seen_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
 revoked_at timestamptz
);
CREATE INDEX owner_sessions_user_idx ON owner_sessions(user_id);
--> statement-breakpoint
CREATE TABLE drive_credentials (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 encrypted_token text NOT NULL,
 version integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE project_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 code_id uuid REFERENCES share_codes(id) ON DELETE CASCADE,
 kind text NOT NULL,
 detail jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX project_events_project_idx ON project_events(project_id,id DESC);
--> statement-breakpoint
ALTER TABLE "user"
 ADD COLUMN notifications_enabled boolean NOT NULL DEFAULT true,
 ADD COLUMN notifications_read_at timestamptz NOT NULL DEFAULT 'epoch';
--> statement-breakpoint
-- Login does not use these historical tokens. Private Drive credentials use encrypted storage.
UPDATE account SET access_token=NULL,refresh_token=NULL,id_token=NULL;
