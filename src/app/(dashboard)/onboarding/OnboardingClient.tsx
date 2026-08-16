"use client";

import { useState, useTransition } from "react";
import {
  ingestCompanyPdf,
  ingestCompanyText,
  queryKnowledgeBase,
} from "@/actions/knowledge.actions";
import type { IngestResult } from "@/services/rag/ingest";
import type { RetrievedChunk } from "@/services/rag/types";
import { cn } from "@/lib/utils";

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

/** The four spot-checks the phase's acceptance criteria call for. */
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
    <div className="space-y-6">
      {isReady && (
        <ReadyBanner
          result={result}
          existing={existing}
          chunkCount={result?.chunkCount ?? existing?.chunkCount ?? 0}
        />
      )}

      {existing?.ingestStatus === "failed" && !result && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
          <p className="font-medium text-destructive">Last ingestion failed</p>
          <p className="mt-1 text-muted-foreground">{existing.ingestError}</p>
        </div>
      )}

      <section className="rounded-lg border bg-card">
        <div className="border-b px-5 py-4">
          <h2 className="text-sm font-semibold">
            {existing ? "Re-ingest knowledge base" : "Ingest company knowledge"}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Upload the company PDF or paste raw text. Both take the same
            chunk → embed → index path.
          </p>
        </div>

        <div className="space-y-5 p-5">
          <label className="block">
            <span className="text-xs font-medium">Company name</span>
            <input
              value={companyName}
              onChange={(event) => setCompanyName(event.target.value)}
              placeholder="NexaFlow AI"
              className="mt-1.5 h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>

          <div className="flex gap-1 rounded-md bg-muted p-1">
            {(["pdf", "text"] as Mode[]).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setMode(value)}
                className={cn(
                  "flex-1 rounded px-3 py-1.5 text-xs font-medium transition-colors",
                  mode === value
                    ? "bg-background shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {value === "pdf" ? "Upload PDF" : "Paste text"}
              </button>
            ))}
          </div>

          {mode === "pdf" ? (
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-10 text-center transition-colors hover:bg-accent/40">
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
              <span className="text-sm font-medium">
                {file ? file.name : "Choose a PDF"}
              </span>
              <span className="text-xs text-muted-foreground">
                {file
                  ? `${(file.size / 1024 / 1024).toFixed(2)} MB`
                  : "Tables are preserved as rows — up to 25MB"}
              </span>
            </label>
          ) : (
            <label className="block">
              <span className="text-xs font-medium">Company description</span>
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                rows={12}
                placeholder={
                  "Paste services, pricing, ICP, case studies…\n\nPipe-delimited rows are read as tables:\nService | Setup | Monthly\nWhatsApp Assistant | $1,200 | $400"
                }
                className="mt-1.5 w-full rounded-md border bg-background p-3 font-mono text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <span className="mt-1 block text-xs text-muted-foreground">
                {text.trim().length} characters (200 minimum)
              </span>
            </label>
          )}

          {error && (
            <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          )}

          <button
            type="button"
            onClick={handleIngest}
            disabled={!canSubmit}
            className="inline-flex h-9 w-full items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isPending ? "Ingesting…" : "Build knowledge base"}
          </button>
        </div>
      </section>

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

  const stats: [string, string][] = [
    ["Chunks", String(chunkCount)],
    ...(result ? ([["Pages", String(result.pageCount)]] as [string, string][]) : []),
    ...(result
      ? ([["Tables", String(result.tableChunkCount)]] as [string, string][])
      : []),
    ...(result
      ? ([["Conflicting records", String(result.conflictChunkCount)]] as [string, string][])
      : []),
    ["Vectors", backend],
    ["Embeddings", provider],
  ];

  return (
    <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-5">
      <div className="flex items-center gap-2">
        <span className="grid h-5 w-5 place-items-center rounded-full bg-emerald-500 text-[11px] font-bold text-white">
          ✓
        </span>
        <h2 className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
          Knowledge base ready
        </h2>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-sm font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      {provider === "none" && (
        <p className="mt-4 text-xs text-muted-foreground">
          No embedding key configured — retrieval is running on BM25 lexical
          search. Set <code>PINECONE_API_KEY</code> or <code>VOYAGE_API_KEY</code>{" "}
          for semantic search.
        </p>
      )}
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
    <section className="rounded-lg border bg-card">
      <div className="border-b px-5 py-4">
        <h2 className="text-sm font-semibold">Spot-check retrieval</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Confirm the chunks that ground every downstream claim are actually
          retrievable, with their citations.
        </p>
      </div>

      <div className="space-y-4 p-5">
        <div className="flex gap-2">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") run(query);
            }}
            className="h-9 flex-1 rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <button
            type="button"
            onClick={() => run(query)}
            disabled={isPending}
            className="inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-40"
          >
            {isPending ? "…" : "Query"}
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {SUGGESTED_QUERIES.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => run(suggestion)}
              className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              {suggestion.length > 42 ? `${suggestion.slice(0, 42)}…` : suggestion}
            </button>
          ))}
        </div>

        {error && <p className="text-xs text-destructive">{error}</p>}

        {results && results.length === 0 && (
          <p className="text-xs text-muted-foreground">No matching chunks.</p>
        )}

        {results && results.length > 0 && (
          <ol className="space-y-3">
            {results.map((chunk) => (
              <li key={chunk.id} className="rounded-md border bg-background p-3">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <code className="rounded bg-muted px-1.5 py-0.5 font-medium">
                    {chunk.id}
                  </code>
                  <span className="text-muted-foreground">
                    page {chunk.pageNumber}
                  </span>
                  {chunk.sectionTitle && (
                    <span className="text-muted-foreground">
                      · {chunk.sectionTitle}
                    </span>
                  )}
                  <span className="ml-auto text-muted-foreground tabular-nums">
                    {chunk.matchedBy} {chunk.score.toFixed(3)}
                  </span>
                </div>

                {chunk.hasConflict && (
                  <div className="mt-2 inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                    Conflicting record
                    {chunk.recordDate ? ` · ${chunk.recordDate}` : " · undated"}
                  </div>
                )}

                <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                  {chunk.text.length > 480
                    ? `${chunk.text.slice(0, 480)}…`
                    : chunk.text}
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
