import { getActiveCompany, getIcps } from "@/lib/api/server";
import { IcpForm } from "@/components/icp/IcpForm";
import { Target, Sparkles, AlertCircle } from "lucide-react";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function IcpPage() {
  const company = await getActiveCompany();

  if (!company) {
    return (
      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-8">
        <div className="glass-card rounded-2xl p-8 text-center border-dashed border-white/20">
          <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-indigo-600/20 text-indigo-400">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-white">Knowledge Base Required First</h2>
          <p className="mt-2 text-sm text-slate-400 max-w-md mx-auto">
            Please complete onboarding and ingest your company dossier before creating ICP target profiles.
          </p>
          <Link
            href="/onboarding"
            className="btn-3d-primary mt-5 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold text-white"
          >
            <span>Proceed to Onboarding</span>
            <span>→</span>
          </Link>
        </div>
      </div>
    );
  }

  const existingIcps = await getIcps(company.id);

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 py-8">
      {/* 3D Glass Hero Banner */}
      <div className="glass-card rounded-2xl p-6 mb-8 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-2">
            <span className="flex h-2 w-2 rounded-full bg-sky-400 shadow-[0_0_8px_#38bdf8]" />
            <span className="text-xs font-mono font-semibold uppercase tracking-wider text-sky-400">
              Target Profile Engine
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white flex items-center gap-3">
            Ideal Customer Profile (ICP)
            <Target className="w-6 h-6 text-sky-400 drop-shadow-[0_0_10px_rgba(56,189,248,0.5)]" />
          </h1>
          <p className="mt-1.5 text-sm text-slate-300 max-w-2xl leading-relaxed">
            Define targeted geographies, industries, employee thresholds, and specific pain points. The Discovery Agent searches and filters high-intent prospect companies matching these parameters.
          </p>
        </div>
      </div>

      <div className="max-w-3xl">
        <IcpForm companyId={company.id} existingIcps={existingIcps} />
      </div>
    </div>
  );
}
