import Link from "next/link";
import { notFound } from "next/navigation";
import {
  getLeadDetail,
  getMeetingForLead,
  getOutreachEmailsForLead,
  getResponsesForLead,
  getTimelineForLead,
  getWhatsAppMessagesForLead,
} from "@/lib/api/server";
import { OutreachPanel } from "@/components/leads/OutreachPanel";
import { WhatsAppPanel } from "@/components/leads/WhatsAppPanel";
import { EngagementPanel } from "@/components/leads/EngagementPanel";
import { MeetingPanel } from "@/components/leads/MeetingPanel";
import { Timeline } from "@/components/leads/Timeline";
import { cn } from "@/lib/utils";
import { STAGE_BY_ID } from "@/lib/pipeline-stages";
import {
  ArrowLeft,
  Globe,
  Building2,
  Users,
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Target,
} from "lucide-react";

export const dynamic = "force-dynamic";

function scoreStyle(score: number) {
  if (score >= 80) {
    return {
      text: "text-emerald-400",
      border: "border-emerald-500/40",
      bg: "bg-emerald-950/50",
      glow: "shadow-[0_0_24px_rgba(16,185,129,0.3)]",
      label: "Highly Qualified",
    };
  }
  if (score >= 60) {
    return {
      text: "text-sky-400",
      border: "border-sky-500/40",
      bg: "bg-sky-950/50",
      glow: "shadow-[0_0_24px_rgba(6,182,212,0.3)]",
      label: "Qualified Match",
    };
  }
  if (score >= 40) {
    return {
      text: "text-amber-400",
      border: "border-amber-500/40",
      bg: "bg-amber-950/50",
      glow: "shadow-[0_0_24px_rgba(245,158,11,0.3)]",
      label: "Borderline Fit",
    };
  }
  return {
    text: "text-rose-400",
    border: "border-rose-500/40",
    bg: "bg-rose-950/50",
    glow: "shadow-[0_0_24px_rgba(244,63,94,0.3)]",
    label: "Below Threshold",
  };
}

function sourceTypeLabel(type: string | null) {
  switch (type) {
    case "website":
      return "🌐 Live Website Scrape";
    case "news":
      return "📰 Recent Press & News";
    case "tech_signal":
      return "⚡ Technology Stack Signal";
    case "funding":
      return "💰 Funding & Growth Event";
    default:
      return "📄 Intelligence Signal";
  }
}

export default async function LeadDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const data = await getLeadDetail(params.id);
  if (!data) notFound();

  const { lead, evidence, contacts, icp } = data;
  const outreachEmails = await getOutreachEmailsForLead(lead.id);
  const whatsappMessages = await getWhatsAppMessagesForLead(lead.id);
  const leadResponses = await getResponsesForLead(lead.id);
  const meeting = await getMeetingForLead(lead.id);
  const timelineEvents = await getTimelineForLead(lead.id);
  const stageConfig = STAGE_BY_ID.get(lead.stage);
  const scoreConfig = lead.qualificationScore !== null ? scoreStyle(lead.qualificationScore) : null;

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-6 space-y-8">
      {/* Breadcrumb navigation */}
      <nav>
        <Link
          href="/pipeline"
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-slate-900/60 px-3.5 py-1.5 text-xs font-semibold text-slate-300 transition-all hover:bg-white/10 hover:text-white hover:border-white/20 active:scale-95"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-indigo-400" />
          <span>Back to Sales Pipeline</span>
        </Link>
      </nav>

      {/* 3D Glass Hero Header Card */}
      <div className="glass-card rounded-2xl p-6 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div>
            <div className="flex flex-wrap items-center gap-2.5 mb-2">
              {stageConfig && (
                <span
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-mono font-bold badge-3d",
                    stageConfig.badge,
                  )}
                >
                  {stageConfig.label}
                </span>
              )}
              {lead.industry && (
                <span className="rounded-full bg-slate-800/80 border border-white/10 px-2.5 py-0.5 text-xs text-slate-300">
                  {lead.industry}
                </span>
              )}
              {lead.website && (
                <a
                  href={lead.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 px-2.5 py-0.5 text-xs font-mono text-indigo-300 hover:text-white hover:bg-indigo-500/30 transition-all"
                >
                  <Globe className="w-3 h-3 text-indigo-400" />
                  <span>{lead.website.replace(/^https?:\/\//, "").split("/")[0]}</span>
                  <ExternalLink className="w-2.5 h-2.5 opacity-70" />
                </a>
              )}
            </div>

            <h1 className="text-3xl font-extrabold tracking-tight text-white flex items-center gap-3">
              {lead.prospectName}
            </h1>

            {lead.blurb && (
              <p className="mt-2 text-sm text-slate-300 max-w-2xl leading-relaxed">
                {lead.blurb}
              </p>
            )}
          </div>

          {/* 3D Confidence Score Gauge */}
          {lead.qualificationScore !== null && scoreConfig && (
            <div
              className={cn(
                "flex flex-col items-center justify-center rounded-2xl border px-6 py-4 backdrop-blur-xl shadow-inner min-w-[150px] card-3d",
                scoreConfig.border,
                scoreConfig.bg,
                scoreConfig.glow,
              )}
            >
              <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-semibold mb-0.5">
                AI Confidence
              </span>
              <span className={cn("text-4xl font-extrabold font-mono tabular-nums", scoreConfig.text)}>
                {Math.round(lead.qualificationScore)}%
              </span>
              <span className={cn("mt-1 text-xs font-semibold", scoreConfig.text)}>
                {scoreConfig.label}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Main Grid Content */}
      <div className="grid gap-8 lg:grid-cols-3">
        {/* Left 2 Columns: Main Actions & Agent Insights */}
        <div className="space-y-6 lg:col-span-2">
          {/* Long-Term Memory Event Timeline */}
          <Timeline events={timelineEvents} />

          {/* Qualification Rationale */}
          {lead.qualificationRationale && (
            <section className="glass-card rounded-2xl p-6">
              <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-2">
                <Sparkles className="w-4 h-4" />
                Autonomous Qualification Rationale
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-200">
                {lead.qualificationRationale}
              </p>
            </section>
          )}

          {/* Matched Service Card */}
          {lead.matchedServiceId && (
            <section className="glass-card rounded-2xl p-6 border-indigo-500/30">
              <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
                <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  RAG Grounded Recommended Service
                </h2>
                {Array.isArray(lead.matchedServiceChunkIds) &&
                  lead.matchedServiceChunkIds.length > 0 && (
                    <span className="rounded-full bg-indigo-500/20 border border-indigo-500/30 px-2 py-0.5 text-[11px] font-mono text-indigo-300 font-bold">
                      {lead.matchedServiceChunkIds.length} Grounded Citation{lead.matchedServiceChunkIds.length === 1 ? "" : "s"}
                    </span>
                  )}
              </div>
              <p className="mt-3 text-lg font-bold text-white flex items-center gap-2">
                <span className="text-indigo-400">⚡</span>
                {lead.matchedServiceId}
              </p>
              {lead.matchedServiceRationale && (
                <p className="mt-2 text-xs leading-relaxed text-slate-300 font-mono bg-slate-900/60 p-3 rounded-xl border border-white/5">
                  {lead.matchedServiceRationale}
                </p>
              )}
            </section>
          )}

          {/* Decision-Maker Contacts */}
          {contacts.length > 0 && (
            <section className="glass-card rounded-2xl p-6">
              <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2 mb-4">
                <Users className="w-4 h-4 text-purple-400" />
                Identified Decision Makers ({contacts.length})
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {contacts.map((c) => (
                  <article
                    key={c.id}
                    className="card-3d rounded-xl border border-white/10 bg-slate-900/80 p-4 shadow-inner flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white text-sm">
                          {c.fullName ?? c.role}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-mono font-bold",
                            c.source === "enriched"
                              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                              : "bg-slate-800 text-slate-400 border border-slate-700",
                          )}
                        >
                          {c.source === "enriched" ? "Enriched" : "Inferred"}
                        </span>
                      </div>
                      {c.fullName && (
                        <p className="mt-1 text-xs text-indigo-300 font-medium">
                          {c.role}
                        </p>
                      )}
                      {c.email && (
                        <p className="mt-1 text-xs text-slate-400 font-mono truncate">
                          {c.email}
                        </p>
                      )}
                    </div>
                    <div className="mt-3 pt-2 border-t border-white/5 flex items-center justify-between text-[11px] text-slate-400 font-mono">
                      <span>Priority Rank</span>
                      <span className="font-bold text-white">#{c.relevanceRank}</span>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* Outreach: Draft, Review & Send Email */}
          <OutreachPanel
            leadId={lead.id}
            initialEmails={outreachEmails}
            canDraft={Boolean(lead.matchedServiceId) && contacts.length > 0}
          />

          {/* WhatsApp Outreach */}
          <WhatsAppPanel
            leadId={lead.id}
            initialMessages={whatsappMessages}
            contacts={contacts}
            canDraft={Boolean(lead.matchedServiceId) && contacts.length > 0}
          />

          {/* Engagement & Reply Classifier Simulator */}
          <EngagementPanel
            leadId={lead.id}
            initialResponses={leadResponses}
            stage={lead.stage}
          />

          {/* Meeting Scheduling */}
          <MeetingPanel leadId={lead.id} stage={lead.stage} initialMeeting={meeting} />

          {/* Research Evidence List */}
          <section className="glass-card rounded-2xl p-6">
            <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2 mb-4">
              <Globe className="w-4 h-4 text-sky-400" />
              Deep Research Evidence Dossier ({evidence.length})
            </h2>
            {evidence.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-xs text-slate-500 font-mono">
                No deep research evidence gathered yet. Run qualification on the pipeline board to trigger research agents.
              </div>
            ) : (
              <div className="space-y-3">
                {evidence.map((e) => (
                  <article
                    key={e.id}
                    className="card-3d rounded-xl border border-white/10 bg-slate-900/70 p-4 shadow-inner"
                  >
                    <div className="flex items-start justify-between gap-2 pb-2 border-b border-white/5">
                      <span className="text-xs font-bold text-white">
                        {sourceTypeLabel(e.sourceType)}
                      </span>
                      {e.sourceUrl && (
                        <a
                          href={e.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-indigo-400 hover:underline flex items-center gap-1 font-mono"
                        >
                          <span>Source URL</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                    <p className="mt-2.5 text-xs leading-relaxed text-slate-300 font-mono">
                      {e.summary}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Sidebar: Lead Meta + Matched ICP Target */}
        <div className="space-y-6">
          {/* Company Meta Card */}
          <section className="glass-card rounded-2xl p-6">
            <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2 mb-4">
              <Building2 className="w-4 h-4 text-sky-400" />
              Lead Profile Details
            </h2>
            <dl className="space-y-3 text-xs">
              <div className="rounded-xl border border-white/5 bg-slate-900/60 p-3">
                <dt className="text-slate-400 font-medium">Company Name</dt>
                <dd className="font-bold text-white text-sm mt-0.5">{lead.prospectName}</dd>
              </div>
              {lead.industry && (
                <div className="rounded-xl border border-white/5 bg-slate-900/60 p-3">
                  <dt className="text-slate-400 font-medium">Industry</dt>
                  <dd className="font-semibold text-slate-200 mt-0.5">{lead.industry}</dd>
                </div>
              )}
              {lead.website && (
                <div className="rounded-xl border border-white/5 bg-slate-900/60 p-3">
                  <dt className="text-slate-400 font-medium">Website</dt>
                  <dd className="mt-0.5">
                    <a
                      href={lead.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-indigo-400 font-mono hover:underline flex items-center gap-1"
                    >
                      <span>{lead.website}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </dd>
                </div>
              )}
            </dl>
          </section>

          {/* Matched ICP Target Card */}
          {icp && (
            <section className="glass-card rounded-2xl p-6 border-sky-500/20">
              <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-sky-400 flex items-center gap-2 mb-4">
                <Target className="w-4 h-4" />
                Originating ICP Target
              </h2>
              <dl className="space-y-3 text-xs">
                {icp.industry && (
                  <div className="rounded-xl border border-white/5 bg-slate-900/60 p-3">
                    <dt className="text-slate-400 font-medium">Target Industry</dt>
                    <dd className="font-semibold text-slate-200 mt-0.5">{icp.industry}</dd>
                  </div>
                )}
                {icp.location && (
                  <div className="rounded-xl border border-white/5 bg-slate-900/60 p-3">
                    <dt className="text-slate-400 font-medium">Target Location</dt>
                    <dd className="font-semibold text-slate-200 mt-0.5">{icp.location}</dd>
                  </div>
                )}
                {(icp.companySizeMin || icp.companySizeMax) && (
                  <div className="rounded-xl border border-white/5 bg-slate-900/60 p-3">
                    <dt className="text-slate-400 font-medium">Company Size</dt>
                    <dd className="font-mono text-slate-200 mt-0.5">
                      {icp.companySizeMin ?? "1"} – {icp.companySizeMax ?? "∞"} employees
                    </dd>
                  </div>
                )}
                {icp.specialTarget && (
                  <div className="rounded-xl border border-white/5 bg-slate-900/60 p-3">
                    <dt className="text-slate-400 font-medium">Target Pain Point</dt>
                    <dd className="text-xs text-slate-300 font-mono leading-relaxed mt-1">
                      {icp.specialTarget}
                    </dd>
                  </div>
                )}
              </dl>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
