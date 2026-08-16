"use client";

import { useEffect, useState, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { startQualification } from "@/actions/qualification.actions";
import { KanbanBoard, type KanbanCard } from "./KanbanBoard";

type DiscoveryJobStatus = {
  id: string;
  status: "running" | "completed" | "failed";
  leadsFound: number;
  totalCandidates: number;
  error?: string;
};

type QualificationJobStatus = {
  id: string;
  status: "running" | "completed" | "failed";
  processed: number;
  total: number;
  qualified: number;
  notQualified: number;
  error?: string;
};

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
      const res = await fetch("/api/leads/list");
      if (res.ok) {
        const data = (await res.json()) as KanbanCard[];
        setCards(data);
      }
    } catch {
      // ignore
    }
  }, []);

  // Count potential leads for the qualify button
  const potentialCount = cards.filter((c) => c.stage === "potential").length;

  // Baseline live polling: keeps the board current even for stage changes
  // triggered elsewhere (simulating a reply, sending outreach, finalizing a
  // meeting from a lead detail page open in another tab). The job-specific
  // polling below is faster while a job is active; this just guarantees the
  // board never goes stale between jobs.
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
        const res = await fetch(`/api/leads/status?jobId=${jobId}`);
        if (!res.ok) return;
        const status = (await res.json()) as DiscoveryJobStatus;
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
        const res = await fetch(
          `/api/qualification/status?jobId=${qualJobId}`,
        );
        if (!res.ok) return;
        const status = (await res.json()) as QualificationJobStatus;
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
    <div className="flex flex-col gap-4">
      {/* Discovery progress banner */}
      {jobId && discoveryStatus && (
        <div className="mx-6">
          {discoveryStatus.status === "running" && (
            <div className="flex items-center gap-3 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm dark:border-sky-900 dark:bg-sky-950">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-sky-400/30 border-t-sky-500" />
              <span>
                Discovering leads…{" "}
                <span className="font-medium tabular-nums">
                  {discoveryStatus.leadsFound}
                </span>{" "}
                found so far
                {discoveryStatus.totalCandidates > 0 && (
                  <span className="text-muted-foreground">
                    {" "}
                    / {discoveryStatus.totalCandidates} candidates
                  </span>
                )}
              </span>
            </div>
          )}
          {discoveryStatus.status === "completed" && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm dark:border-emerald-900 dark:bg-emerald-950">
              <span>✅</span>
              <span>
                Discovery complete!{" "}
                <span className="font-medium">
                  {discoveryStatus.leadsFound} leads
                </span>{" "}
                passed the cheap filter.
              </span>
            </div>
          )}
          {discoveryStatus.status === "failed" && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              <span>❌</span>
              <span>Discovery failed: {discoveryStatus.error}</span>
            </div>
          )}
        </div>
      )}

      {/* Qualification controls + progress */}
      <div className="mx-6 flex flex-wrap items-center gap-3">
        {potentialCount > 0 && !isPollingQual && (
          <button
            onClick={handleStartQualification}
            disabled={isStartingQual}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow transition-colors hover:bg-indigo-500 disabled:opacity-50"
          >
            {isStartingQual ? (
              <span className="flex items-center gap-2">
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                Starting…
              </span>
            ) : (
              `🔬 Research & Qualify (${potentialCount} leads)`
            )}
          </button>
        )}

        {isPollingQual && qualStatus && (
          <div className="flex items-center gap-3 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm dark:border-indigo-900 dark:bg-indigo-950">
            {qualStatus.status === "running" && (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-400/30 border-t-indigo-500" />
                <span>
                  Researching & qualifying…{" "}
                  <span className="font-medium tabular-nums">
                    {qualStatus.processed}/{qualStatus.total}
                  </span>{" "}
                  processed
                  {qualStatus.qualified > 0 && (
                    <span className="ml-2 text-emerald-600 dark:text-emerald-400">
                      ✓ {qualStatus.qualified} qualified
                    </span>
                  )}
                  {qualStatus.notQualified > 0 && (
                    <span className="ml-2 text-muted-foreground">
                      ✗ {qualStatus.notQualified} not qualified
                    </span>
                  )}
                </span>
              </>
            )}
            {qualStatus.status === "completed" && (
              <>
                <span>✅</span>
                <span>
                  Qualification complete!{" "}
                  <span className="font-medium text-emerald-600 dark:text-emerald-400">
                    {qualStatus.qualified} qualified
                  </span>
                  {qualStatus.notQualified > 0 && (
                    <span className="text-muted-foreground">
                      , {qualStatus.notQualified} not qualified
                    </span>
                  )}
                </span>
              </>
            )}
            {qualStatus.status === "failed" && (
              <>
                <span>❌</span>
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
