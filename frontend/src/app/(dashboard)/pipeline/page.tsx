import { Suspense } from "react";
import { PIPELINE_STAGES } from "@/lib/pipeline-stages";
import { getActiveCompany, getPipelineCards } from "@/lib/api/server";
import { PipelineClient } from "@/components/pipeline/PipelineClient";
import { Sparkles, Layers, Activity } from "lucide-react";

export const dynamic = "force-dynamic";

async function PipelineBoard() {
  const [company, cards] = await Promise.all([
    getActiveCompany(),
    getPipelineCards(),
  ]);

  return (
    <PipelineClient
      initialCards={cards}
      companyId={company?.id ?? null}
    />
  );
}

export default function PipelinePage() {
  return (
    <div className="flex flex-col gap-6 py-6 px-4 sm:px-6">
      {/* 3D Glass Hero Banner */}
      <div className="glass-card rounded-2xl p-6 relative overflow-hidden">
        {/* Glow accent */}
        <div className="absolute top-0 right-0 w-80 h-80 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-1/3 w-60 h-60 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="flex h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
              <span className="text-xs font-mono font-semibold uppercase tracking-wider text-indigo-400">
                Live Sales Pipeline
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white flex items-center gap-3">
              Autonomous Pipeline Board
              <Sparkles className="w-6 h-6 text-indigo-400 drop-shadow-[0_0_8px_rgba(99,102,241,0.6)]" />
            </h1>
            <p className="mt-1.5 text-sm text-slate-300 max-w-2xl">
              11 continuous agent stages from automated discovery and grounded qualification to personalized outreach and booked meetings.
            </p>
          </div>

          <div className="flex items-center gap-3 self-start md:self-auto">
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900/80 border border-white/10 shadow-inner text-xs text-slate-300">
              <Layers className="w-4 h-4 text-indigo-400" />
              <span className="font-semibold text-white">{PIPELINE_STAGES.length}</span> Stages
            </div>
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900/80 border border-white/10 shadow-inner text-xs text-slate-300">
              <Activity className="w-4 h-4 text-emerald-400 animate-pulse" />
              <span>Auto-Sync <span className="font-mono text-emerald-400">Active</span></span>
            </div>
          </div>
        </div>
      </div>

      <Suspense
        fallback={
          <div className="flex items-center justify-center gap-3 p-12 glass-card rounded-2xl text-sm text-slate-300">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-indigo-400/30 border-t-indigo-400 shadow-[0_0_10px_rgba(99,102,241,0.5)]" />
            <span>Loading autonomous pipeline stream…</span>
          </div>
        }
      >
        <PipelineBoard />
      </Suspense>
    </div>
  );
}
