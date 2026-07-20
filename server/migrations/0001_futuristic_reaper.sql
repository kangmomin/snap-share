CREATE TABLE "selections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"code_id" uuid NOT NULL,
	"drive_file_id" varchar(255) NOT NULL,
	"file_name" varchar(512) NOT NULL,
	"liked" boolean DEFAULT false NOT NULL,
	"rating" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "selections_rating_range" CHECK ("selections"."rating" IS NULL OR ("selections"."rating" >= 1 AND "selections"."rating" <= 5))
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "purpose" text DEFAULT 'download' NOT NULL;--> statement-breakpoint
ALTER TABLE "selections" ADD CONSTRAINT "selections_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "selections" ADD CONSTRAINT "selections_code_id_share_codes_id_fk" FOREIGN KEY ("code_id") REFERENCES "public"."share_codes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "selections_project_code_file_uniq" ON "selections" USING btree ("project_id","code_id","drive_file_id");--> statement-breakpoint
CREATE INDEX "selections_project_file_idx" ON "selections" USING btree ("project_id","drive_file_id");