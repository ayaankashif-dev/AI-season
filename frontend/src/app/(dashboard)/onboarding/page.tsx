import { getActiveCompany } from "@/lib/api/server";
import { OnboardingClient } from "./OnboardingClient";
import { Database, ShieldCheck, Sparkles } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  let existing: Awaited<ReturnType<typeof getActiveCompany>> | null = null;
  let dbError: string | null = null;

  try {
    existing = await getActiveCompany();
  } catch (error) {
    dbError = error instanceof Error ? error.message : String(error);
  }

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 py-8">
      {/* 3D Glass Hero Header */}
      <div className="glass-card rounded-2xl p-6 mb-8 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="flex h-2 w-2 rounded-full bg-indigo-400 shadow-[0_0_8px_#818cf8]" />
              <span className="text-xs font-mono font-semibold uppercase tracking-wider text-indigo-400">
                RAG Knowledge Ingestion
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white flex items-center gap-3">
              Company Knowledge Base
              <Database className="w-6 h-6 text-indigo-400 drop-shadow-[0_0_10px_rgba(99,102,241,0.5)]" />
            </h1>
            <p className="mt-1.5 text-sm text-slate-300 max-w-2xl leading-relaxed">
              Upload your company dossier or catalog. All downstream agent claims, service recommendations, and outreach statements are grounded directly against ingested chunks.
            </p>
          </div>
          <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900/80 border border-white/10 text-xs text-indigo-300">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span className="font-mono">Guardrails Active</span>
          </div>
        </div>
      </div>

      {dbError && (
        <div className="mb-6 rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-xs text-rose-300 backdrop-blur-xl">
          <strong className="font-semibold text-white">Database connection notice: </strong>
          {dbError}
        </div>
      )}

      <div>
        <OnboardingClient
          existing={
            existing
              ? {
                  id: existing.id,
                  name: existing.name,
                  chunkCount: existing.chunkCount,
                  ingestStatus: existing.ingestStatus,
                  ingestError: existing.ingestError,
                  vectorBackend: existing.vectorBackend,
                  embeddingProvider: existing.embeddingProvider,
                }
              : null
          }
        />
      </div>
    </div>
  );
}
