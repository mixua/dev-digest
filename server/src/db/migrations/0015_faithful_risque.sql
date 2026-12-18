ALTER TABLE "eval_cases" ADD COLUMN "origin" text DEFAULT 'finding' NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_run_results" ADD COLUMN "arm" text DEFAULT 'agent' NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "owner_kind" text DEFAULT 'agent' NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "skill_id" uuid;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "scope" text DEFAULT 'all' NOT NULL;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "skill_config" jsonb;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "control_metrics" jsonb;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "delta_metrics" jsonb;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD COLUMN "arm_stats" jsonb;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD CONSTRAINT "eval_runs_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "eval_runs_skill_ran_idx" ON "eval_runs" USING btree ("skill_id","ran_at");