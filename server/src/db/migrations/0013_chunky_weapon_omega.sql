ALTER TABLE "skills" ADD COLUMN "context_doc_paths" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "context_doc_paths" jsonb DEFAULT '[]'::jsonb NOT NULL;