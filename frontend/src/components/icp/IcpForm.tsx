"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createIcp, startLeadDiscovery } from "@/lib/api/client";
import type { Icp } from "@/lib/types";
import {
  Target,
  Sparkles,
  Search,
  MapPin,
  Building2,
  Users,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
} from "lucide-react";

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
      router.push(`/pipeline?jobId=${result.jobId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setIsDiscovering(false);
    }
  }

  return (
    <div className="space-y-10">
      {/* Existing ICPs */}
      {existingIcps.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              Active Saved Profiles ({existingIcps.length})
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {existingIcps.map((icp) => (
              <div
                key={icp.id}
                className="card-3d relative rounded-2xl border border-white/10 bg-slate-950/70 p-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.1),0_8px_24px_rgba(0,0,0,0.4)] backdrop-blur-xl flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-base flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-sky-400" />
                      {icp.industry || "General Industry"}
                    </span>
                    <span className="rounded-full bg-sky-500/15 border border-sky-500/30 px-2 py-0.5 text-[10px] font-mono font-bold text-sky-300">
                      SAVED
                    </span>
                  </div>

                  <div className="space-y-1.5 text-xs text-slate-300">
                    {icp.location && (
                      <div className="flex items-center gap-1.5 text-slate-400">
                        <MapPin className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                        <span>{icp.location}</span>
                      </div>
                    )}
                    {(icp.companySizeMin || icp.companySizeMax) && (
                      <div className="flex items-center gap-1.5 text-slate-400">
                        <Users className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                        <span>
                          {icp.companySizeMin ?? "1"} – {icp.companySizeMax ?? "∞"} employees
                        </span>
                      </div>
                    )}
                    {icp.specialTarget && (
                      <div className="mt-2.5 rounded-xl border border-white/5 bg-slate-900/80 p-3 text-xs leading-relaxed text-slate-300 font-mono">
                        <span className="text-indigo-400 font-semibold block mb-1">
                          🎯 Target Pain Point:
                        </span>
                        {icp.specialTarget}
                      </div>
                    )}
                  </div>
                </div>

                <button
                  onClick={() => handleFindLeads(icp.id)}
                  disabled={isDiscovering}
                  className="btn-3d-primary mt-4 w-full h-10 rounded-xl text-xs font-bold text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isDiscovering ? (
                    <>
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                      <span>Launching Discovery…</span>
                    </>
                  ) : (
                    <>
                      <Search className="w-3.5 h-3.5" />
                      <span>Find Leads with This ICP</span>
                    </>
                  )}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create New ICP Form */}
      <section className="glass-card rounded-2xl overflow-hidden">
        <div className="border-b border-white/10 p-5 sm:p-6 bg-white/[0.02]">
          <h2 className="text-base font-bold tracking-tight text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-400" />
            {existingIcps.length > 0 ? "Configure New ICP Target" : "Define Ideal Customer Parameters"}
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Provide company criteria to guide discovery queries and cheap filtering heuristics.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6 p-5 sm:p-6">
          <div className="grid gap-5 sm:grid-cols-2">
            {/* Location */}
            <div className="space-y-2">
              <label htmlFor="location" className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Geographic Location
              </label>
              <input
                id="location"
                name="location"
                type="text"
                placeholder="e.g., United States, London, EMEA"
                className="glass-input h-11 w-full rounded-xl px-4 text-sm text-white placeholder:text-slate-600 font-medium"
              />
            </div>

            {/* Industry */}
            <div className="space-y-2">
              <label htmlFor="industry" className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Target Industry / Vertical
              </label>
              <input
                id="industry"
                name="industry"
                type="text"
                placeholder="e.g., FinTech, SaaS, Healthcare, E-Commerce"
                className="glass-input h-11 w-full rounded-xl px-4 text-sm text-white placeholder:text-slate-600 font-medium"
              />
            </div>

            {/* Min Size */}
            <div className="space-y-2">
              <label htmlFor="companySizeMin" className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Minimum Employees
              </label>
              <input
                id="companySizeMin"
                name="companySizeMin"
                type="number"
                min={1}
                placeholder="e.g., 10"
                className="glass-input h-11 w-full rounded-xl px-4 text-sm text-white placeholder:text-slate-600 font-medium font-mono"
              />
            </div>

            {/* Max Size */}
            <div className="space-y-2">
              <label htmlFor="companySizeMax" className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Maximum Employees
              </label>
              <input
                id="companySizeMax"
                name="companySizeMax"
                type="number"
                min={1}
                placeholder="e.g., 500"
                className="glass-input h-11 w-full rounded-xl px-4 text-sm text-white placeholder:text-slate-600 font-medium font-mono"
              />
            </div>
          </div>

          {/* Special Target Pain Point */}
          <div className="space-y-2">
            <label htmlFor="specialTarget" className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Specific Pain Point / Qualification Focus
            </label>
            <textarea
              id="specialTarget"
              name="specialTarget"
              rows={4}
              placeholder="Describe the exact bottleneck or need to target (e.g., 'Companies looking to automate customer qualification on WhatsApp or experiencing high outbound response friction.')."
              className="glass-input w-full rounded-xl p-4 text-xs leading-relaxed text-slate-200 placeholder:text-slate-600 font-medium"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-xs text-rose-300">
              <strong className="font-semibold">Error: </strong>
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={isPending}
              className="btn-3d-secondary h-11 px-6 rounded-xl text-xs font-bold text-white flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isPending ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  <span>Saving Profile…</span>
                </>
              ) : (
                <>
                  <Target className="w-4 h-4 text-sky-400" />
                  <span>Save ICP Configuration</span>
                </>
              )}
            </button>

            {createdIcp && (
              <button
                type="button"
                onClick={() => handleFindLeads(createdIcp.id)}
                disabled={isDiscovering}
                className="btn-3d-primary h-11 px-6 rounded-xl text-xs font-bold text-white flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isDiscovering ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    <span>Agent Searching Web…</span>
                  </>
                ) : (
                  <>
                    <Search className="w-4 h-4" />
                    <span>Trigger Lead Discovery</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
