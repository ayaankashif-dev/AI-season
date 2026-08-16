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

export const dynamic = "force-dynamic";

function scoreColor(score: number) {
  if (score >= 80) return "text-emerald-600 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950 dark:border-emerald-800";
  if (score >= 60) return "text-sky-600 bg-sky-50 border-sky-200 dark:text-sky-400 dark:bg-sky-950 dark:border-sky-800";
  if (score >= 40) return "text-amber-600 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-950 dark:border-amber-800";
  return "text-rose-600 bg-rose-50 border-rose-200 dark:text-rose-400 dark:bg-rose-950 dark:border-rose-800";
}

function sourceTypeLabel(type: string | null) {
  switch (type) {
    case "website": return "🌐 Website";
    case "news": return "📰 News";
    case "tech_signal": return "⚡ Tech Signal";
    case "funding": return "💰 Funding";
    default: return "📄 Other";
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

  return (
    <div className="px-6 py-6">
      {/* Breadcrumb */}
      <nav className="mb-4 text-sm text-muted-foreground">
        <Link href="/pipeline" className="hover:text-foreground hover:underline">
          ← Pipeline
        </Link>
      </nav>

      {/* Header */}
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {lead.prospectName}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {lead.industry && <span>{lead.industry}</span>}
            {lead.website && (
              <>
                <span>·</span>
                <a
                  href={lead.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  {lead.website.replace(/^https?:\/\//, "").split("/")[0]}
                </a>
              </>
            )}
            {stageConfig && (
              <>
                <span>·</span>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-xs font-medium",
                    stageConfig.badge,
                  )}
                >
                  {stageConfig.label}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Score badge */}
        {lead.qualificationScore !== null && (
          <div
            className={cn(
              "flex flex-col items-center rounded-xl border px-5 py-3",
              scoreColor(lead.qualificationScore),
            )}
          >
            <span className="text-3xl font-bold tabular-nums">
              {Math.round(lead.qualificationScore)}%
            </span>
            <span className="text-xs font-medium">
              {lead.qualificationScore >= 60 ? "Qualified Lead" : "Below Threshold"}
            </span>
          </div>
        )}
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-3">
        {/* Left column: Rationale + ICP context */}
        <div className="space-y-6 lg:col-span-2">
          {/* Full history, rendered from the long-term-memory event log */}
          <Timeline events={timelineEvents} />

          {/* Qualification rationale */}
          {lead.qualificationRationale && (
            <section className="rounded-lg border bg-card p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                Qualification Rationale
              </h2>
              <p className="mt-3 text-sm leading-relaxed">
                {lead.qualificationRationale}
              </p>
            </section>
          )}

          {/* Matched service */}
          {lead.matchedServiceId && (
            <section className="rounded-lg border bg-card p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                  Matched Service
                </h2>
                {Array.isArray(lead.matchedServiceChunkIds) &&
                  lead.matchedServiceChunkIds.length > 0 && (
                    <span className="text-xs text-muted-foreground">
                      {lead.matchedServiceChunkIds.length} cited source
                      {lead.matchedServiceChunkIds.length === 1 ? "" : "s"}
                    </span>
                  )}
              </div>
              <p className="mt-2 text-base font-medium text-primary">
                {lead.matchedServiceId}
              </p>
              {lead.matchedServiceRationale && (
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {lead.matchedServiceRationale}
                </p>
              )}
            </section>
          )}

          {/* Decision-maker contacts */}
          {contacts.length > 0 && (
            <section>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                Decision Makers ({contacts.length})
              </h2>
              <div className="mt-3 space-y-3">
                {contacts.map((c) => (
                  <article
                    key={c.id}
                    className="flex items-start justify-between gap-3 rounded-lg border bg-card p-4 text-sm"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                          #{c.relevanceRank}
                        </span>
                        <span className="font-medium">
                          {c.fullName ?? c.role}
                        </span>
                      </div>
                      {c.fullName && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {c.role}
                        </p>
                      )}
                      {c.email && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {c.email}
                        </p>
                      )}
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                        c.source === "enriched"
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
                          : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
                      )}
                      title={
                        c.source === "enriched"
                          ? "Verified via contact enrichment"
                          : "No enrichment match — role-only inferred contact"
                      }
                    >
                      {c.source === "enriched" ? "Enriched" : "Inferred"}
                    </span>
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* Outreach: draft, review, and send */}
          <OutreachPanel
            leadId={lead.id}
            initialEmails={outreachEmails}
            canDraft={Boolean(lead.matchedServiceId) && contacts.length > 0}
          />

          {/* Prospect-facing WhatsApp: number entry, draft, review and send */}
          <WhatsAppPanel
            leadId={lead.id}
            initialMessages={whatsappMessages}
            contacts={contacts}
            canDraft={Boolean(lead.matchedServiceId) && contacts.length > 0}
          />

          {/* Response classification, simulate reply, and follow-up dev tools */}
          <EngagementPanel
            leadId={lead.id}
            initialResponses={leadResponses}
            stage={lead.stage}
          />

          {/* Meeting scheduling + admin reminder */}
          <MeetingPanel leadId={lead.id} stage={lead.stage} initialMeeting={meeting} />

          {/* Not qualified reason (if different from rationale) */}
          {lead.stage === "not_qualified" && lead.notQualifiedReason && (
            <section className="rounded-lg border border-rose-200 bg-rose-50 p-5 dark:border-rose-900 dark:bg-rose-950">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-400">
                Not Qualified — Reason
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-rose-800 dark:text-rose-300">
                {lead.notQualifiedReason}
              </p>
            </section>
          )}

          {/* Evidence list */}
          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Research Evidence ({evidence.length})
            </h2>
            {evidence.length === 0 ? (
              <div className="mt-3 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                No evidence has been gathered yet. Run qualification to trigger deep research.
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                {evidence.map((e) => (
                  <article
                    key={e.id}
                    className="rounded-lg border bg-card p-4 text-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium">
                        {sourceTypeLabel(e.sourceType)}
                      </span>
                      {e.sourceUrl && (
                        <a
                          href={e.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 text-xs text-primary hover:underline"
                        >
                          Source ↗
                        </a>
                      )}
                    </div>
                    <p className="mt-2 leading-relaxed text-muted-foreground">
                      {e.summary}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* Cheap filter info */}
          {lead.cheapFilterReason && (
            <section className="rounded-lg border bg-card p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                Pre-Filter Result
              </h2>
              <div className="mt-3 flex items-center gap-2 text-sm">
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-xs font-medium",
                    lead.cheapFilterPassed
                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
                      : "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-400",
                  )}
                >
                  {lead.cheapFilterPassed ? "Passed" : "Failed"}
                </span>
                <span className="text-muted-foreground">
                  {lead.cheapFilterReason}
                </span>
              </div>
            </section>
          )}
        </div>

        {/* Right sidebar: Lead info + ICP */}
        <div className="space-y-6">
          {/* Lead info card */}
          <section className="rounded-lg border bg-card p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Lead Details
            </h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div>
                <dt className="text-muted-foreground">Company</dt>
                <dd className="font-medium">{lead.prospectName}</dd>
              </div>
              {lead.industry && (
                <div>
                  <dt className="text-muted-foreground">Industry</dt>
                  <dd>{lead.industry}</dd>
                </div>
              )}
              {lead.website && (
                <div>
                  <dt className="text-muted-foreground">Website</dt>
                  <dd>
                    <a
                      href={lead.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline"
                    >
                      {lead.website}
                    </a>
                  </dd>
                </div>
              )}
              {lead.blurb && (
                <div>
                  <dt className="text-muted-foreground">Description</dt>
                  <dd className="text-xs leading-relaxed">{lead.blurb}</dd>
                </div>
              )}
            </dl>
          </section>

          {/* ICP context */}
          {icp && (
            <section className="rounded-lg border bg-card p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                Matched ICP
              </h2>
              <dl className="mt-3 space-y-2 text-sm">
                {icp.industry && (
                  <div>
                    <dt className="text-muted-foreground">Industry</dt>
                    <dd>{icp.industry}</dd>
                  </div>
                )}
                {icp.location && (
                  <div>
                    <dt className="text-muted-foreground">Location</dt>
                    <dd>{icp.location}</dd>
                  </div>
                )}
                {(icp.companySizeMin || icp.companySizeMax) && (
                  <div>
                    <dt className="text-muted-foreground">Company Size</dt>
                    <dd>
                      {icp.companySizeMin ?? "?"} – {icp.companySizeMax ?? "?"} employees
                    </dd>
                  </div>
                )}
                {icp.specialTarget && (
                  <div>
                    <dt className="text-muted-foreground">Special Target</dt>
                    <dd className="text-xs leading-relaxed">{icp.specialTarget}</dd>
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
