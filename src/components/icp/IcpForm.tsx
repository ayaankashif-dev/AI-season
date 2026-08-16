"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createIcp } from "@/actions/icp.actions";
import { startLeadDiscovery } from "@/actions/leads.actions";
import type { Icp } from "@/services/db/schema";

export function IcpForm({
  companyId,
  existingIcps,
}: {
  companyId: string;
  existingIcps: Icp[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [createdIcp, setCreatedIcp] = useState<Icp | null>(null);
  const [isDiscovering, setIsDiscovering] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const formData = new FormData(e.currentTarget);
    const input = {
      companyId,
      location: formData.get("location") as string,
      industry: formData.get("industry") as string,
      companySizeMin: formData.get("companySizeMin")
        ? Number(formData.get("companySizeMin"))
        : undefined,
      companySizeMax: formData.get("companySizeMax")
        ? Number(formData.get("companySizeMax"))
        : undefined,
      specialTarget: formData.get("specialTarget") as string,
    };

    startTransition(async () => {
      const result = await createIcp(input);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCreatedIcp(result.icp);
    });
  }

  async function handleFindLeads(icpId: string) {
    setIsDiscovering(true);
    setError(null);

    try {
      const result = await startLeadDiscovery({ icpId });
      if (!result.ok) {
        setError(result.error);
        setIsDiscovering(false);
        return;
      }
      // Navigate to pipeline with the jobId so it can poll
      router.push(`/pipeline?jobId=${result.jobId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setIsDiscovering(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Existing ICPs */}
      {existingIcps.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
            Saved Profiles
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {existingIcps.map((icp) => (
              <div
                key={icp.id}
                className="group relative rounded-lg border bg-card p-4 text-sm transition-shadow hover:shadow-md"
              >
                <div className="space-y-1">
                  {icp.industry && (
                    <div className="font-medium">{icp.industry}</div>
                  )}
                  {icp.location && (
                    <div className="text-xs text-muted-foreground">
                      📍 {icp.location}
                    </div>
                  )}
                  {(icp.companySizeMin || icp.companySizeMax) && (
                    <div className="text-xs text-muted-foreground">
                      👥 {icp.companySizeMin ?? "?"} – {icp.companySizeMax ?? "?"}{" "}
                      employees
                    </div>
                  )}
                  {icp.specialTarget && (
                    <div className="mt-2 text-xs text-muted-foreground line-clamp-2">
                      🎯 {icp.specialTarget}
                    </div>
                  )}
                </div>
                <button
                  onClick={() => handleFindLeads(icp.id)}
                  disabled={isDiscovering}
                  className="mt-3 w-full rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
                >
                  {isDiscovering ? "Searching…" : "Find Leads"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create New ICP */}
      <form onSubmit={handleSubmit} className="space-y-5">
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
          {existingIcps.length > 0 ? "Create New Profile" : "Define Your Ideal Customer"}
        </h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="location" className="text-sm font-medium">
              Location
            </label>
            <input
              id="location"
              name="location"
              type="text"
              placeholder="e.g., United States, London, EMEA"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="industry" className="text-sm font-medium">
              Industry
            </label>
            <input
              id="industry"
              name="industry"
              type="text"
              placeholder="e.g., FinTech, HealthTech, SaaS"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="companySizeMin" className="text-sm font-medium">
              Min Employees
            </label>
            <input
              id="companySizeMin"
              name="companySizeMin"
              type="number"
              min={1}
              placeholder="e.g., 10"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="companySizeMax" className="text-sm font-medium">
              Max Employees
            </label>
            <input
              id="companySizeMax"
              name="companySizeMax"
              type="number"
              min={1}
              placeholder="e.g., 500"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="specialTarget" className="text-sm font-medium">
            What to Target Specially
          </label>
          <textarea
            id="specialTarget"
            name="specialTarget"
            rows={3}
            placeholder="Describe the problem, use-case, or pain point you want to focus on. E.g., 'Companies struggling with manual lead qualification and outreach that have recently raised Series A funding.'"
            className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        </div>

        {error && (
          <div className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}

        <div className="flex gap-3">
          <button
            type="submit"
            disabled={isPending}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90 disabled:opacity-50"
          >
            {isPending ? "Saving…" : "Save ICP"}
          </button>

          {createdIcp && (
            <button
              type="button"
              onClick={() => handleFindLeads(createdIcp.id)}
              disabled={isDiscovering}
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow transition-colors hover:bg-emerald-500 disabled:opacity-50"
            >
              {isDiscovering ? (
                <span className="flex items-center gap-2">
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  Discovering Leads…
                </span>
              ) : (
                "🔍 Find Leads"
              )}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
