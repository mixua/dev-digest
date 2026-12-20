ALTER TABLE "ci_installations" ADD COLUMN "status" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "pr_url" text;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "repository_id" bigint;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "workflow_version" text;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "manifest_hash" text;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "manifest_name" text;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "triggers" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "post_as" text DEFAULT 'github_review' NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "ci_fail_on" text DEFAULT 'critical' NOT NULL;--> statement-breakpoint
ALTER TABLE "ci_installations" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "ci_installation_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "ci_repo" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "ci_pr_number" integer;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "ci_commit_sha" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "ci_run_id" bigint;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "ci_run_attempt" integer;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "ci_run_url" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "ci_verdict" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "ci_critical" integer;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "ci_warning" integer;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "ci_suggestion" integer;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_ci_installation_id_ci_installations_id_fk" FOREIGN KEY ("ci_installation_id") REFERENCES "public"."ci_installations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ci_installations_agent_repo_uq" ON "ci_installations" USING btree ("agent_id","repo");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_runs_ci_run_uq" ON "agent_runs" USING btree ("ci_installation_id","ci_run_id","ci_run_attempt");--> statement-breakpoint
CREATE INDEX "agent_runs_ci_installation_idx" ON "agent_runs" USING btree ("ci_installation_id");--> statement-breakpoint
CREATE INDEX "agent_runs_ws_source_ran_idx" ON "agent_runs" USING btree ("workspace_id","source","ran_at");