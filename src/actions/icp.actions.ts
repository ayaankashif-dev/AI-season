"use server";

import { desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/services/db";
import { icps, type Icp } from "@/services/db/schema";
import type { ActionResult } from "./knowledge.actions";

const icpSchema = z.object({
  companyId: z.string().uuid(),
  location: z.string().trim().max(200).optional(),
  industry: z.string().trim().max(200).optional(),
  companySizeMin: z.coerce.number().int().min(1).optional(),
  companySizeMax: z.coerce.number().int().min(1).optional(),
  specialTarget: z.string().trim().max(2000).optional(),
});

export async function createIcp(
  input: z.input<typeof icpSchema>,
): Promise<ActionResult<{ icp: Icp }>> {
  try {
    const parsed = icpSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0].message };
    }

    const [icp] = await db
      .insert(icps)
      .values({
        companyId: parsed.data.companyId,
        location: parsed.data.location || null,
        industry: parsed.data.industry || null,
        companySizeMin: parsed.data.companySizeMin ?? null,
        companySizeMax: parsed.data.companySizeMax ?? null,
        specialTarget: parsed.data.specialTarget || null,
      })
      .returning();

    revalidatePath("/icp");
    return { ok: true, icp };
  } catch (error) {
    console.error("[action:createIcp]", error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function getIcps(companyId: string): Promise<Icp[]> {
  return db
    .select()
    .from(icps)
    .where(eq(icps.companyId, companyId))
    .orderBy(desc(icps.createdAt));
}

export async function getIcp(icpId: string): Promise<Icp | null> {
  const [icp] = await db
    .select()
    .from(icps)
    .where(eq(icps.id, icpId))
    .limit(1);
  return icp ?? null;
}
