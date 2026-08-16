ALTER TABLE "leads" ADD COLUMN "blurb" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "cheap_filter_reason" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "matched_service_chunk_ids" jsonb;