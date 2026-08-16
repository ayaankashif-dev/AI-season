import { Suspense } from "react";
import { PIPELINE_STAGES } from "@/lib/pipeline-stages";
import { getActiveCompany } from "@/actions/knowledge.actions";
import { getLeadsForPipeline } from "@/actions/leads.actions";
import { PipelineClient } from "@/components/pipeline/PipelineClient";
import type { KanbanCard } from "@/components/pipeline/KanbanBoard";

export const dynamic = "force-dynamic";

async function PipelineBoard() {
  const company = await getActiveCompany();

  let cards: KanbanCard[] = [];
  if (company) {
    const dbLeads = await getLeadsForPipeline(company.id);
    cards = dbLeads.map((lead) => ({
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
  }

  return (
    <PipelineClient
      initialCards={cards}
      companyId={company?.id ?? null}
    />
  );
}

export default function PipelinePage() {
  return (
    <div className="flex flex-col gap-4 py-6">
      <div className="px-6">
        <h1 className="text-xl font-semibold tracking-tight">Sales Pipeline</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {PIPELINE_STAGES.length} stages, from discovery through converted.
          Leads appear here once discovery runs.
        </p>
      </div>

      <Suspense
        fallback={
          <div className="flex items-center gap-2 px-6 py-8 text-sm text-muted-foreground">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
            Loading pipeline…
          </div>
        }
      >
        <PipelineBoard />
      </Suspense>
    </div>
  );
}
