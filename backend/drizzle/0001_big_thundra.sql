ALTER TABLE "companies" ADD COLUMN "ingest_status" varchar(20) DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "ingest_error" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "chunk_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "vector_backend" varchar(20);--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "embedding_provider" varchar(20);--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD COLUMN "chunk_index" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD COLUMN "has_conflict" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD COLUMN "record_date" text;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD COLUMN "record_date_iso" text;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD COLUMN "char_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD COLUMN "embedding" jsonb;