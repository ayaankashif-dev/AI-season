import { NextResponse } from "next/server";
import { getActiveCompany } from "@/actions/knowledge.actions";
import { getLeadsForPipeline } from "@/actions/leads.actions";

export const dynamic = "force-dynamic";

export async function GET() {
  const company = await getActiveCompany();
  if (!company) {
    return NextResponse.json([]);
  }

  const dbLeads = await getLeadsForPipeline(company.id);
  const cards = dbLeads.map((lead) => ({
    id: lead.id,
    prospectName: lead.prospectName,
    stage: lead.stage,
    qualificationScore: lead.qualificationScore,
    industry: lead.industry,
    cheapFilterReason: lead.cheapFilterReason,
    qualificationRationale: lead.qualificationRationale,
    notQualifiedReason: lead.notQualifiedReason,
    blurb: lead.blurb,
    website: lead.website,
  }));

  return NextResponse.json(cards);
}
