import Link from "next/link";
import { PIPELINE_STAGES } from "@/lib/pipeline-stages";
import type { PipelineStage } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ExternalLink, Sparkles, AlertCircle, ArrowUpRight, CheckCircle2 } from "lucide-react";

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

function scoreBadgeStyle(score: number) {
  if (score >= 80) {
    return "text-emerald-300 bg-emerald-950/70 border-emerald-500/40 shadow-[0_0_12px_rgba(16,185,129,0.35)]";
  }
  if (score >= 60) {
    return "text-sky-300 bg-sky-950/70 border-sky-500/40 shadow-[0_0_12px_rgba(6,182,212,0.35)]";
  }
  if (score >= 40) {
    return "text-amber-300 bg-amber-950/70 border-amber-500/40 shadow-[0_0_12px_rgba(245,158,11,0.35)]";
  }
  return "text-rose-300 bg-rose-950/70 border-rose-500/40 shadow-[0_0_12px_rgba(244,63,94,0.35)]";
}

export function KanbanBoard({ cards = [] }: { cards?: KanbanCard[] }) {
  const byStage = new Map<PipelineStage, KanbanCard[]>();
  for (const card of cards) {
    const bucket = byStage.get(card.stage);
    if (bucket) bucket.push(card);
    else byStage.set(card.stage, [card]);
  }

  return (
    <div className="flex gap-4 overflow-x-auto pb-8 pt-2 scrollbar-thin">
      {PIPELINE_STAGES.map((stage) => {
        const stageCards = byStage.get(stage.id) ?? [];
        return (
          <section
            key={stage.id}
            className="flex w-80 shrink-0 flex-col rounded-2xl border border-white/10 bg-slate-950/60 backdrop-blur-xl shadow-[0_8px_30px_rgb(0,0,0,0.4)] relative overflow-hidden"
            aria-label={stage.label}
          >
            {/* Top 3D Glowing Accent Line */}
            <div className={cn("h-1.5 w-full", stage.accent, "shadow-[0_0_10px_currentColor]")} />

            {/* Column Header */}
            <header className="flex items-start justify-between gap-2 p-4 pb-3 border-b border-white/5 bg-white/[0.02]">
              <div>
                <h2 className="text-sm font-bold tracking-tight text-white flex items-center gap-2">
                  {stage.label}
                </h2>
                <p className="mt-1 text-[11px] leading-snug text-slate-400">
                  {stage.description}
                </p>
              </div>
              <span
                className={cn(
                  "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-mono font-bold badge-3d",
                  stage.badge,
                )}
              >
                {stageCards.length}
              </span>
            </header>

            {/* Cards Container */}
            <div className="flex min-h-[14rem] flex-col gap-3 p-3.5">
              {stageCards.length === 0 ? (
                <div className="grid flex-1 place-items-center rounded-xl border border-dashed border-white/10 py-10 text-xs text-slate-500 font-mono">
                  No active leads
                </div>
              ) : (
                stageCards.map((card) => (
                  <Link
                    key={card.id}
                    href={`/leads/${card.id}`}
                    className="block group"
                  >
                    <article className="card-3d relative rounded-xl border border-white/10 bg-gradient-to-b from-slate-900/90 to-slate-950/90 p-4 text-sm shadow-[inset_0_1px_0_0_rgba(255,255,255,0.1),0_4px_16px_rgba(0,0,0,0.4)]">
                      {/* Top Header: Company name + Score */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-white group-hover:text-indigo-300 transition-colors flex items-center gap-1.5">
                          {card.prospectName}
                          <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all text-indigo-400" />
                        </div>
                        {card.qualificationScore !== null && (
                          <span
                            className={cn(
                              "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-mono font-bold",
                              scoreBadgeStyle(card.qualificationScore),
                            )}
                          >
                            {Math.round(card.qualificationScore)}%
                          </span>
                        )}
                      </div>

                      {/* Industry / Website */}
                      <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                        {card.industry && (
                          <span className="truncate">{card.industry}</span>
                        )}
                        {card.website && (
                          <>
                            <span>·</span>
                            <span className="font-mono text-[11px] text-indigo-400 flex items-center gap-0.5">
                              {card.website.replace(/^https?:\/\//, "").split("/")[0]}
                            </span>
                          </>
                        )}
                      </div>

                      {/* Cheap filter reason for potential leads */}
                      {card.cheapFilterReason && card.stage === "potential" && (
                        <div className="mt-2.5 rounded-lg border border-sky-500/20 bg-sky-950/50 p-2 text-[11px] text-sky-200 shadow-inner">
                          <span className="font-semibold text-sky-400">Filter Match: </span>
                          <span className="line-clamp-2">{card.cheapFilterReason}</span>
                        </div>
                      )}

                      {/* Qualification rationale snippet for qualified leads */}
                      {card.qualificationRationale && card.stage === "qualified" && (
                        <div className="mt-2.5 rounded-lg border border-emerald-500/20 bg-emerald-950/40 p-2 text-[11px] text-emerald-200/90 shadow-inner">
                          <div className="flex items-center gap-1 font-semibold text-emerald-400 mb-0.5">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Qualified Match</span>
                          </div>
                          <p className="line-clamp-2 text-slate-300">
                            {card.qualificationRationale}
                          </p>
                        </div>
                      )}

                      {/* Not-qualified reason */}
                      {card.notQualifiedReason && card.stage === "not_qualified" && (
                        <div className="mt-2.5 rounded-lg border border-rose-500/20 bg-rose-950/50 p-2 text-[11px] text-rose-300 shadow-inner">
                          <div className="flex items-center gap-1 font-semibold text-rose-400 mb-0.5">
                            <AlertCircle className="w-3 h-3" />
                            <span>Disqualified</span>
                          </div>
                          <p className="line-clamp-2 text-rose-300/80">
                            {card.notQualifiedReason}
                          </p>
                        </div>
                      )}

                      {/* Researching active indicator */}
                      {card.stage === "researching" && (
                        <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-indigo-500/30 bg-indigo-950/60 px-2.5 py-1.5 text-xs text-indigo-300 shadow-[0_0_12px_rgba(99,102,241,0.2)]">
                          <span className="h-3 w-3 animate-spin rounded-full border-2 border-indigo-400/30 border-t-indigo-400" />
                          <span className="font-mono text-[11px]">Deep Agent Researching…</span>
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
