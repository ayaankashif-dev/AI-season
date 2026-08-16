import Link from "next/link";
import { PIPELINE_STAGES } from "@/lib/pipeline-stages";
import type { PipelineStage } from "@/services/db/schema";
import { cn } from "@/lib/utils";

export type KanbanCard = {
  id: string;
  prospectName: string;
  stage: PipelineStage;
  qualificationScore: number | null;
  industry: string | null;
  cheapFilterReason: string | null;
  qualificationRationale: string | null;
  notQualifiedReason: string | null;
  blurb: string | null;
  website: string | null;
};

function scoreColor(score: number) {
  if (score >= 80) return "text-emerald-700 bg-emerald-100 dark:text-emerald-400 dark:bg-emerald-950";
  if (score >= 60) return "text-sky-700 bg-sky-100 dark:text-sky-400 dark:bg-sky-950";
  if (score >= 40) return "text-amber-700 bg-amber-100 dark:text-amber-400 dark:bg-amber-950";
  return "text-rose-700 bg-rose-100 dark:text-rose-400 dark:bg-rose-950";
}

export function KanbanBoard({ cards = [] }: { cards?: KanbanCard[] }) {
  const byStage = new Map<PipelineStage, KanbanCard[]>();
  for (const card of cards) {
    const bucket = byStage.get(card.stage);
    if (bucket) bucket.push(card);
    else byStage.set(card.stage, [card]);
  }

  return (
    <div className="flex gap-4 overflow-x-auto px-6 pb-6">
      {PIPELINE_STAGES.map((stage) => {
        const stageCards = byStage.get(stage.id) ?? [];
        return (
          <section
            key={stage.id}
            className="flex w-72 shrink-0 flex-col rounded-lg border bg-card"
            aria-label={stage.label}
          >
            <div className={cn("h-1 rounded-t-lg", stage.accent)} />
            <header className="flex items-start justify-between gap-2 px-3 pb-2 pt-3">
              <div>
                <h2 className="text-sm font-semibold">{stage.label}</h2>
                <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                  {stage.description}
                </p>
              </div>
              <span
                className={cn(
                  "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums",
                  stage.badge,
                )}
              >
                {stageCards.length}
              </span>
            </header>

            <div className="flex min-h-[8rem] flex-col gap-2 p-3 pt-1">
              {stageCards.length === 0 ? (
                <div className="grid flex-1 place-items-center rounded-md border border-dashed py-6 text-xs text-muted-foreground">
                  No leads
                </div>
              ) : (
                stageCards.map((card) => (
                  <Link
                    key={card.id}
                    href={`/leads/${card.id}`}
                    className="block"
                  >
                    <article className="group relative rounded-md border bg-background p-3 text-sm shadow-sm transition-shadow hover:shadow-md hover:border-primary/30">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-medium">{card.prospectName}</div>
                        {card.qualificationScore !== null && (
                          <span
                            className={cn(
                              "shrink-0 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums",
                              scoreColor(card.qualificationScore),
                            )}
                          >
                            {Math.round(card.qualificationScore)}%
                          </span>
                        )}
                      </div>
                      {card.industry && (
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {card.industry}
                        </div>
                      )}

                      {/* Cheap filter reason for potential leads */}
                      {card.cheapFilterReason && card.stage === "potential" && (
                        <div className="mt-2 rounded border border-sky-200 bg-sky-50 px-2 py-1.5 text-xs text-sky-800 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-300">
                          <span className="font-medium">Why: </span>
                          {card.cheapFilterReason}
                        </div>
                      )}

                      {/* Qualification rationale snippet for qualified leads */}
                      {card.qualificationRationale && card.stage === "qualified" && (
                        <div className="mt-2 line-clamp-2 text-xs text-muted-foreground">
                          {card.qualificationRationale}
                        </div>
                      )}

                      {/* Not-qualified reason */}
                      {card.notQualifiedReason && card.stage === "not_qualified" && (
                        <div className="mt-2 rounded border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-400">
                          <span className="font-medium">Reason: </span>
                          <span className="line-clamp-2">{card.notQualifiedReason}</span>
                        </div>
                      )}

                      {/* Researching indicator */}
                      {card.stage === "researching" && (
                        <div className="mt-2 flex items-center gap-1.5 text-xs text-indigo-600 dark:text-indigo-400">
                          <span className="h-3 w-3 animate-spin rounded-full border-2 border-indigo-300 border-t-indigo-600" />
                          Researching…
                        </div>
                      )}
                    </article>
                  </Link>
                ))
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
