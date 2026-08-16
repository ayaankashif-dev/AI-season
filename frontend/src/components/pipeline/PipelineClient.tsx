"use client";

import { useEffect, useState, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import {
  getDiscoveryJobStatus,
  getPipelineCards,
  getQualificationJobStatus,
  startQualification,
} from "@/lib/api/client";
import type {
  DiscoveryJobStatus,
  QualificationJobStatus,
} from "@/lib/types";
import { KanbanBoard, type KanbanCard } from "./KanbanBoard";
import { Sparkles, CheckCircle2, AlertTriangle, Search, Cpu } from "lucide-react";

export function PipelineClient({
  initialCards,
  companyId,
}: {
  initialCards: KanbanCard[];
  companyId: string | null;
}) {
  const searchParams = useSearchParams();
  const jobId = searchParams.get("jobId");
  const [cards, setCards] = useState<KanbanCard[]>(initialCards);
  const [discoveryStatus, setDiscoveryStatus] =
    useState<DiscoveryJobStatus | null>(null);
  const [qualStatus, setQualStatus] =
    useState<QualificationJobStatus | null>(null);
  const [isPollingDiscovery, setIsPollingDiscovery] = useState(!!jobId);
  const [isPollingQual, setIsPollingQual] = useState(false);
  const [qualJobId, setQualJobId] = useState<string | null>(null);
  const [isStartingQual, setIsStartingQual] = useState(false);

  const refreshLeads = useCallback(async () => {
    try {
      setCards(await getPipelineCards());
    } catch {
      // ignore — the next poll tick retries
    }
  }, []);

  // Count potential leads for the qualify button
  const potentialCount = cards.filter((c) => c.stage === "potential").length;

  // Baseline live polling: keeps the board current
  useEffect(() => {
    const interval = setInterval(refreshLeads, 4000);
    return () => clearInterval(interval);
  }, [refreshLeads]);

  // Discovery job polling
  useEffect(() => {
    if (!jobId || !isPollingDiscovery) return;

    let cancelled = false;
    const poll = async () => {
      try {
        const status = await getDiscoveryJobStatus(jobId);
        if (cancelled) return;

        setDiscoveryStatus(status);
        await refreshLeads();

        if (status.status === "completed" || status.status === "failed") {
          setIsPollingDiscovery(false);
        }
      } catch {
        // retry
      }
    };

    poll();
    const interval = setInterval(poll, 2000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [jobId, isPollingDiscovery, refreshLeads]);

  // Qualification job polling
  useEffect(() => {
    if (!qualJobId || !isPollingQual) return;

    let cancelled = false;
    const poll = async () => {
      try {
        const status = await getQualificationJobStatus(qualJobId);
        if (cancelled) return;

        setQualStatus(status);
        await refreshLeads();

        if (status.status === "completed" || status.status === "failed") {
          setIsPollingQual(false);
        }
      } catch {
        // retry
      }
    };

    poll();
    const interval = setInterval(poll, 2500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [qualJobId, isPollingQual, refreshLeads]);

  async function handleStartQualification() {
    if (!companyId) return;
    setIsStartingQual(true);

    try {
      const result = await startQualification({ companyId });
      if (result.ok) {
        setQualJobId(result.jobId);
        setIsPollingQual(true);
        setQualStatus(null);
      }
    } catch (err) {
      console.error("Failed to start qualification:", err);
    } finally {
      setIsStartingQual(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Discovery progress banner */}
      {jobId && discoveryStatus && (
        <div className="mx-2 sm:mx-0">
          {discoveryStatus.status === "running" && (
            <div className="flex items-center gap-3.5 rounded-2xl border border-sky-500/30 bg-sky-950/40 p-4 text-sm text-sky-200 backdrop-blur-xl shadow-[0_0_20px_rgba(6,182,212,0.15)]">
              <span className="relative flex h-5 w-5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-sky-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-5 w-5 bg-sky-500/30 border border-sky-400 items-center justify-center">
                  <Search className="w-3 h-3 text-sky-300 animate-spin" />
                </span>
              </span>
              <div className="flex-1">
                <span className="font-semibold text-white">Autonomous Agent Active: </span>
                <span>
                  Discovering matching leads…{" "}
                  <span className="font-mono font-bold text-sky-400">
                    {discoveryStatus.leadsFound}
                  </span>{" "}
                  found so far
                  {discoveryStatus.totalCandidates > 0 && (
                    <span className="text-slate-400">
                      {" "}
                      / {discoveryStatus.totalCandidates} candidates evaluated
                    </span>
                  )}
                </span>
              </div>
            </div>
          )}
          {discoveryStatus.status === "completed" && (
            <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-950/40 p-4 text-sm text-emerald-200 backdrop-blur-xl shadow-[0_0_20px_rgba(16,185,129,0.15)]">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
              <span>
                <strong className="text-white">Discovery Complete! </strong>
                <span className="font-mono font-bold text-emerald-400">
                  {discoveryStatus.leadsFound} leads
                </span>{" "}
                passed cheap filtering and are queued in the Potential stage.
              </span>
            </div>
          )}
          {discoveryStatus.status === "failed" && (
            <div className="flex items-center gap-3 rounded-2xl border border-rose-500/40 bg-rose-950/40 p-4 text-sm text-rose-200 backdrop-blur-xl">
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
              <span>Discovery failed: {discoveryStatus.error}</span>
            </div>
          )}
        </div>
      )}

      {/* Qualification controls & progress */}
      <div className="flex flex-wrap items-center gap-4 mx-2 sm:mx-0">
        {potentialCount > 0 && !isPollingQual && (
          <button
            onClick={handleStartQualification}
            disabled={isStartingQual}
            className="btn-3d-primary rounded-xl px-5 py-2.5 text-sm font-semibold text-white flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
          >
            {isStartingQual ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                <span>Launching Agent…</span>
              </>
            ) : (
              <>
                <Cpu className="w-4 h-4 text-indigo-200" />
                <span>Trigger Deep Research & Qualify</span>
                <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-mono font-bold">
                  {potentialCount} leads
                </span>
              </>
            )}
          </button>
        )}

        {isPollingQual && qualStatus && (
          <div className="flex items-center gap-3.5 rounded-2xl border border-indigo-500/30 bg-indigo-950/40 p-4 text-sm text-indigo-200 backdrop-blur-xl shadow-[0_0_20px_rgba(99,102,241,0.2)]">
            {qualStatus.status === "running" && (
              <>
                <span className="relative flex h-5 w-5 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-5 w-5 bg-indigo-500/30 border border-indigo-400 items-center justify-center">
                    <Sparkles className="w-3 h-3 text-indigo-300 animate-spin" />
                  </span>
                </span>
                <div>
                  <span className="font-semibold text-white">Qualification Pipeline Running: </span>
                  <span className="font-mono font-bold text-indigo-300">
                    {qualStatus.processed}/{qualStatus.total}
                  </span>{" "}
                  processed
                  {qualStatus.qualified > 0 && (
                    <span className="ml-2.5 text-emerald-400 font-mono">
                      ✓ {qualStatus.qualified} qualified
                    </span>
                  )}
                  {qualStatus.notQualified > 0 && (
                    <span className="ml-2 text-slate-400 font-mono">
                      ✗ {qualStatus.notQualified} not qualified
                    </span>
                  )}
                </div>
              </>
            )}
            {qualStatus.status === "completed" && (
              <>
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <span>
                  <strong className="text-white">Qualification Completed! </strong>
                  <span className="font-mono font-bold text-emerald-400">
                    {qualStatus.qualified} qualified
                  </span>
                  {qualStatus.notQualified > 0 && (
                    <span className="text-slate-400">
                      , {qualStatus.notQualified} not qualified
                    </span>
                  )}
                </span>
              </>
            )}
            {qualStatus.status === "failed" && (
              <>
                <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
                <span>Qualification failed: {qualStatus.error}</span>
              </>
            )}
          </div>
        )}
      </div>

      <KanbanBoard cards={cards} />
    </div>
  );
}
