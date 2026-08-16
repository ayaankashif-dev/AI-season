/**
 * Deletes every company (and everything cascaded from it) created by
 * scripts/smoke-test.ts, identified by its "NexaFlow Smoke Test " name
 * prefix. Schema has no ON DELETE CASCADE, so this deletes children before
 * parents in dependency order.
 *
 *   pnpm cleanup:smoke-test
 */

import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env.local" });

import { like, inArray, eq } from "drizzle-orm";
import { db } from "../src/services/db";
import {
  companies,
  icps,
  leads,
  contacts,
  researchEvidence,
  outreachEmails,
  responses,
  meetings,
  longTermMemory,
  shortTermMemory,
  knowledgeChunks,
} from "../src/services/db/schema";

async function main() {
  const testCompanies = await db
    .select({ id: companies.id, name: companies.name })
    .from(companies)
    .where(like(companies.name, "NexaFlow Smoke Test %"));

  if (testCompanies.length === 0) {
    console.log("No smoke-test data found — nothing to clean up.");
    return;
  }

  const companyIds = testCompanies.map((c) => c.id);
  console.log(`Deleting ${testCompanies.length} smoke-test company/companies:`);
  for (const c of testCompanies) console.log(`  - ${c.name} (${c.id})`);

  const testLeads = await db
    .select({ id: leads.id })
    .from(leads)
    .where(inArray(leads.companyId, companyIds));
  const leadIds = testLeads.map((l) => l.id);
  console.log(`  -> ${leadIds.length} leads`);

  if (leadIds.length > 0) {
    await db.delete(responses).where(inArray(responses.leadId, leadIds));
    await db.delete(meetings).where(inArray(meetings.leadId, leadIds));
    await db.delete(outreachEmails).where(inArray(outreachEmails.leadId, leadIds));
    await db.delete(researchEvidence).where(inArray(researchEvidence.leadId, leadIds));
    await db.delete(longTermMemory).where(inArray(longTermMemory.leadId, leadIds));
    await db.delete(shortTermMemory).where(inArray(shortTermMemory.leadId, leadIds));
    await db.delete(contacts).where(inArray(contacts.leadId, leadIds));
    await db.delete(leads).where(inArray(leads.id, leadIds));
  }

  await db.delete(icps).where(inArray(icps.companyId, companyIds));
  await db.delete(knowledgeChunks).where(inArray(knowledgeChunks.companyId, companyIds));
  for (const id of companyIds) {
    await db.delete(companies).where(eq(companies.id, id));
  }

  console.log("Done.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => process.exit(process.exitCode ?? 0));
