ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "whatsapp_number" text;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "whatsapp_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"sequence_number" integer NOT NULL,
	"body" text NOT NULL,
	"to_number" text NOT NULL,
	"evidence_chunk_ids" jsonb,
	"meeting_link" text,
	"provider_sid" text,
	"sent_at" timestamp,
	"created_at" timestamp DEFAULT now()
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
-- Inbound webhook resolves a lead by looking up the sender's number.
CREATE INDEX IF NOT EXISTS "contacts_whatsapp_number_idx" ON "contacts" ("whatsapp_number");
