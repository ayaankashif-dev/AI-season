"use client";

import { useState, useTransition } from "react";
import {
  ingestCompanyPdf,
  ingestCompanyText,
  queryKnowledgeBase,
} from "@/lib/api/client";
import type { IngestResult, RetrievedChunk } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  UploadCloud,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Search,
  Sparkles,
  Layers,
  FileCheck,
  ChevronRight,
} from "lucide-react";

type Mode = "pdf" | "text";

type Props = {
  existing: {
    id: string;
    name: string;
    chunkCount: number;
    ingestStatus: string;
    ingestError: string | null;
    vectorBackend: string | null;
    embeddingProvider: string | null;
  } | null;
};

const SUGGESTED_QUERIES = [
  "What does the company charge for a WhatsApp assistant?",
  "Which industries and company sizes are the ideal customers?",
  "Show me a case study with measurable results",
  "What information has been superseded or updated?",
];

export function OnboardingClient({ existing }: Props) {
  const [mode, setMode] = useState<Mode>("pdf");
  const [companyName, setCompanyName] = useState(existing?.name ?? "");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<IngestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const companyId = result?.companyId ?? existing?.id ?? null;
  const isReady = Boolean(result) || existing?.ingestStatus === "ready";

  function handleIngest() {
    setError(null);

    startTransition(async () => {
      const response =
        mode === "pdf"
          ? await (() => {
              if (!file) return Promise.resolve({ ok: false as const, error: "Select a PDF first" });
              const formData = new FormData();
              formData.set("file", file);
              formData.set("companyName", companyName);
              if (existing?.id) formData.set("companyId", existing.id);
              return ingestCompanyPdf(formData);
            })()
          : await ingestCompanyText({
              companyName,
              text,
              companyId: existing?.id,
            });

      if (response.ok) {
        setResult(response.result);
      } else {
        setError(response.error);
      }
    });
  }

  const canSubmit =
    companyName.trim().length > 0 &&
    (mode === "pdf" ? file !== null : text.trim().length >= 200) &&
    !isPending;

  return (
    <div className="space-y-8">
      {/* Ready Banner */}
      {isReady && (
        <ReadyBanner
          result={result}
          existing={existing}
          chunkCount={result?.chunkCount ?? existing?.chunkCount ?? 0}
        />
      )}

      {existing?.ingestStatus === "failed" && !result && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-950/40 p-5 text-sm backdrop-blur-xl">
          <div className="flex items-center gap-2 font-semibold text-rose-400">
            <AlertTriangle className="w-5 h-5" />
            <span>Previous Ingestion Encountered an Error</span>
          </div>
          <p className="mt-2 text-slate-300 text-xs font-mono">{existing.ingestError}</p>
        </div>
      )}

      {/* Main Ingestion Card */}
      <section className="glass-card rounded-2xl overflow-hidden">
        <div className="border-b border-white/10 p-5 sm:p-6 bg-white/[0.02]">
          <h2 className="text-base font-bold tracking-tight text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-400" />
            {existing ? "Re-Ingest & Synchronize Knowledge Base" : "Ingest New Company Dossier"}
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Upload the company PDF or paste structured knowledge. Both paths execute section-aware chunking and vector indexing.
          </p>
        </div>

        <div className="space-y-6 p-5 sm:p-6">
          {/* Company Name Input */}
          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Company Name
            </span>
            <input
              value={companyName}
              onChange={(event) => setCompanyName(event.target.value)}
              placeholder="e.g. NexaFlow AI"
              className="glass-input mt-2 h-11 w-full rounded-xl px-4 text-sm text-white placeholder:text-slate-500 font-medium"
            />
          </label>

          {/* Mode Selector Tabs (3D Pill Style) */}
          <div className="flex p-1.5 rounded-xl bg-slate-950/70 border border-white/10">
            {(["pdf", "text"] as Mode[]).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setMode(value)}
                className={cn(
                  "flex-1 flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-semibold transition-all duration-200 cursor-pointer",
                  mode === value
                    ? "bg-indigo-600 text-white shadow-[0_2px_12px_rgba(99,102,241,0.5)] border border-indigo-400/40"
                    : "text-slate-400 hover:text-slate-200 hover:bg-white/5",
                )}
              >
                {value === "pdf" ? (
                  <>
                    <UploadCloud className="w-4 h-4" />
                    <span>Upload PDF Dossier</span>
                  </>
                ) : (
                  <>
                    <FileText className="w-4 h-4" />
                    <span>Paste Raw Text</span>
                  </>
                )}
              </button>
            ))}
          </div>

          {/* Upload Dropzone or Text Area */}
          {mode === "pdf" ? (
            <label className="card-3d flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-indigo-500/30 bg-indigo-950/20 p-8 sm:p-12 text-center transition-all hover:border-indigo-400 hover:bg-indigo-950/30">
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
              <div className="grid h-14 w-14 place-items-center rounded-2xl bg-indigo-600/20 border border-indigo-400/40 text-indigo-300 shadow-[0_0_20px_rgba(99,102,241,0.3)]">
                <UploadCloud className="w-7 h-7" />
              </div>
              <div>
                <span className="text-sm font-semibold text-white">
                  {file ? file.name : "Click to browse or drop company PDF"}
                </span>
                <p className="mt-1 text-xs text-slate-400">
                  {file
                    ? `${(file.size / 1024 / 1024).toFixed(2)} MB · Ready for ingestion`
                    : "Table structures and pricing tiers preserved automatically (up to 25MB)"}
                </p>
              </div>
            </label>
          ) : (
            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Company Knowledge Raw Text
              </span>
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                rows={12}
                placeholder={
                  "Paste services, pricing, ICP criteria, case studies…\n\nPipe-delimited rows are preserved as tables:\nService | Setup Fee | Monthly Retainer\nWhatsApp AI Assistant | $1,200 | $400"
                }
                className="glass-input mt-2 w-full rounded-xl p-4 font-mono text-xs leading-relaxed text-slate-200 placeholder:text-slate-600"
              />
              <div className="mt-1.5 flex justify-between text-xs text-slate-400 font-mono">
                <span>{text.trim().length} characters</span>
                <span>Minimum 200 characters</span>
              </div>
            </label>
          )}

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-xs text-rose-300">
              <strong className="font-semibold">Error: </strong>
              {error}
            </div>
          )}

          {/* Submit Button */}
          <button
            type="button"
            onClick={handleIngest}
            disabled={!canSubmit}
            className="btn-3d-primary w-full h-12 rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isPending ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                <span>Chunking, Embedding & Ingesting…</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 text-indigo-200" />
                <span>Build RAG Vector Index</span>
              </>
            )}
          </button>
        </div>
      </section>

      {/* Spot Check Retrieval */}
      {companyId && isReady && <RetrievalProbe companyId={companyId} />}
    </div>
  );
}

function ReadyBanner({
  result,
  existing,
  chunkCount,
}: {
  result: IngestResult | null;
  existing: Props["existing"];
  chunkCount: number;
}) {
  const backend = result?.vectorBackend ?? existing?.vectorBackend ?? "local";
  const provider = result?.embeddingProvider ?? existing?.embeddingProvider ?? "none";

  const stats: [string, string, string][] = [
    ["Chunks Indexed", String(chunkCount), "bg-indigo-500/20 text-indigo-300"],
    ...(result ? ([["Pages Processed", String(result.pageCount), "bg-sky-500/20 text-sky-300"]] as [string, string, string][]) : []),
    ...(result ? ([["Tables Parsed", String(result.tableChunkCount), "bg-purple-500/20 text-purple-300"]] as [string, string, string][]) : []),
    ...(result ? ([["Temporal Conflicts", String(result.conflictChunkCount), "bg-amber-500/20 text-amber-300"]] as [string, string, string][]) : []),
    ["Vector Backend", backend, "bg-emerald-500/20 text-emerald-300"],
    ["Embedding Model", provider, "bg-blue-500/20 text-blue-300"],
  ];

  return (
    <div className="glass-card rounded-2xl p-6 border-emerald-500/30 bg-emerald-950/20 relative overflow-hidden shadow-[0_0_30px_rgba(16,185,129,0.15)]">
      <div className="flex items-center gap-3">
        <div className="grid h-8 w-8 place-items-center rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.4)]">
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
        </div>
        <div>
          <h2 className="text-base font-bold text-emerald-300">
            Knowledge Base Synchronized & Ready
          </h2>
          <p className="text-xs text-slate-300">
            RAG vectors are indexed and ready to ground all autonomous agent queries.
          </p>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {stats.map(([label, value, colorClass]) => (
          <div
            key={label}
            className="rounded-xl border border-white/5 bg-slate-900/60 p-3.5 shadow-inner"
          >
            <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider block mb-1">
              {label}
            </span>
            <span className={cn("inline-block rounded-lg px-2 py-0.5 text-xs font-mono font-bold", colorClass)}>
              {value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function RetrievalProbe({ companyId }: { companyId: string }) {
  const [query, setQuery] = useState(SUGGESTED_QUERIES[0]);
  const [results, setResults] = useState<RetrievedChunk[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function run(nextQuery: string) {
    setQuery(nextQuery);
    setError(null);

    startTransition(async () => {
      const response = await queryKnowledgeBase({ companyId, query: nextQuery });
      if (response.ok) setResults(response.results);
      else setError(response.error);
    });
  }

  return (
    <section className="glass-card rounded-2xl overflow-hidden">
      <div className="border-b border-white/10 p-5 sm:p-6 bg-white/[0.02]">
        <h2 className="text-base font-bold tracking-tight text-white flex items-center gap-2">
          <Search className="w-4 h-4 text-indigo-400" />
          RAG Retrieval Interactive Inspector
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          Probe your vector index in real time. Verify citation accuracy and chunk grounding scores.
        </p>
      </div>

      <div className="space-y-5 p-5 sm:p-6">
        {/* Search Bar */}
        <div className="flex gap-3">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") run(query);
            }}
            placeholder="Type a query to test semantic retrieval…"
            className="glass-input h-11 flex-1 rounded-xl px-4 text-sm text-white placeholder:text-slate-500 font-medium"
          />
          <button
            type="button"
            onClick={() => run(query)}
            disabled={isPending}
            className="btn-3d-secondary h-11 px-5 rounded-xl text-xs font-bold text-white flex items-center gap-2 cursor-pointer disabled:opacity-40"
          >
            {isPending ? (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-400/30 border-t-indigo-400" />
            ) : (
              <>
                <Search className="w-3.5 h-3.5 text-indigo-400" />
                <span>Test Probe</span>
              </>
            )}
          </button>
        </div>

        {/* Suggested Queries Chips */}
        <div className="flex flex-wrap gap-2">
          {SUGGESTED_QUERIES.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => run(suggestion)}
              className="rounded-full border border-white/10 bg-slate-900/60 px-3 py-1 text-xs text-slate-300 transition-all hover:bg-indigo-600/20 hover:border-indigo-500/40 hover:text-white cursor-pointer"
            >
              {suggestion}
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        {results && results.length === 0 && (
          <div className="rounded-xl border border-white/10 bg-slate-950/40 p-6 text-center text-xs text-slate-500 font-mono">
            No matching semantic chunks found for this query.
          </div>
        )}

        {results && results.length > 0 && (
          <ol className="space-y-3 pt-2">
            {results.map((chunk, idx) => (
              <li
                key={chunk.id}
                className="card-3d rounded-xl border border-white/10 bg-slate-900/80 p-4 shadow-inner"
              >
                <div className="flex flex-wrap items-center gap-2 text-[11px] pb-2 border-b border-white/5">
                  <span className="rounded-md bg-indigo-500/20 border border-indigo-500/30 px-2 py-0.5 font-mono text-indigo-300 font-bold">
                    Chunk #{idx + 1}
                  </span>
                  <span className="text-slate-400 font-mono">
                    Page {chunk.pageNumber}
                  </span>
                  {chunk.sectionTitle && (
                    <span className="text-slate-300 font-medium truncate max-w-xs">
                      · {chunk.sectionTitle}
                    </span>
                  )}
                  <span className="ml-auto rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-emerald-400 font-mono font-bold">
                    Score: {chunk.score.toFixed(3)}
                  </span>
                </div>

                {chunk.hasConflict && (
                  <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                    <span>Conflicting Record ({chunk.recordDate || "undated"})</span>
                  </div>
                )}

                <p className="mt-2.5 whitespace-pre-wrap text-xs leading-relaxed text-slate-300 font-mono bg-slate-950/60 p-3 rounded-lg border border-white/5">
                  {chunk.text}
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
