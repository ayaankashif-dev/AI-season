"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ingestInboundResponse } from "@/lib/api/client";
import { forceFollowUpNow } from "@/lib/api/client";
import { needsAdminReview, CATEGORY_LABELS } from "@/lib/response-categories";
import { cn } from "@/lib/utils";
import type { LeadResponse } from "@/lib/types";

export function EngagementPanel({
  leadId,
  initialResponses,
  stage,
}: {
  leadId: string;
  initialResponses: LeadResponse[];
  stage: string;
}) {
  const router = useRouter();
  const [responses, setResponses] = useState(initialResponses);
  const [replyText, setReplyText] = useState("");
  const [channel, setChannel] = useState<"email" | "whatsapp">("email");
  const [error, setError] = useState<string | null>(null);
  const [followUpMessage, setFollowUpMessage] = useState<string | null>(null);
  const [isClassifying, startClassifying] = useTransition();
  const [isForcingFollowUp, startForcingFollowUp] = useTransition();

  function handleSimulateReply(e: React.FormEvent) {
    e.preventDefault();
    if (!replyText.trim()) return;
    setError(null);

    startClassifying(async () => {
      const result = await ingestInboundResponse({ leadId, rawText: replyText, channel });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setResponses((prev) => [result.response, ...prev]);
      setReplyText("");
      // Classification can move the lead's stage — pull the page's server data
      // again so the header badge and panels agree with the board.
      router.refresh();
    });
  }

  function handleForceFollowUp() {
    setError(null);
    setFollowUpMessage(null);

    startForcingFollowUp(async () => {
      const result = await forceFollowUpNow({ leadId });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setFollowUpMessage(
        result.mode === "logged"
          ? "Follow-up drafted and logged (no RESEND_API_KEY configured — not actually sent)."
          : "Follow-up sent.",
      );
    });
  }

  return (
    <section className="rounded-lg border bg-card p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        Engagement &amp; Dev Tools
      </h2>

      {error && (
        <div className="mt-3 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </div>
      )}
      {followUpMessage && (
        <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-400">
          {followUpMessage}
        </div>
      )}

      {/* Responses timeline */}
      <div className="mt-4">
        <h3 className="text-xs font-medium text-muted-foreground">
          Responses ({responses.length})
        </h3>
        {responses.length === 0 ? (
          <p className="mt-2 text-xs text-muted-foreground">No replies logged yet.</p>
        ) : (
          <div className="mt-2 space-y-2">
            {responses.map((r) => (
              <article key={r.id} className="rounded-md border bg-background p-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  {r.category && (
                    <span className="rounded-full bg-muted px-2 py-0.5 font-medium">
                      {CATEGORY_LABELS[r.category]}
                    </span>
                  )}
                  {r.category && needsAdminReview(r.category) && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      Needs Review
                    </span>
                  )}
                  <span className="text-muted-foreground">
                    {r.channel === "whatsapp" ? "📱" : "✉️"} {r.receivedAt ? new Date(r.receivedAt).toLocaleString() : ""}
                  </span>
                </div>
                <p className="mt-2 whitespace-pre-line text-muted-foreground">{r.rawText}</p>
                {r.nextAction && (
                  <p className="mt-2 border-t pt-2 text-foreground">
                    <span className="font-medium">Next: </span>
                    {r.nextAction}
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Simulate Reply */}
      <form onSubmit={handleSimulateReply} className="mt-5 space-y-2 border-t pt-4">
        <div className="flex items-center justify-between">
          <label htmlFor="simulate-reply" className="text-xs font-medium">
            🧪 Simulate Reply
          </label>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as "email" | "whatsapp")}
            className="rounded-md border border-input bg-background px-2 py-1 text-xs"
          >
            <option value="email">Email</option>
            <option value="whatsapp">WhatsApp</option>
          </select>
        </div>
        <textarea
          id="simulate-reply"
          rows={3}
          value={replyText}
          onChange={(e) => setReplyText(e.target.value)}
          placeholder="Paste or type a reply to see it classified and moved on the pipeline board…"
          className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
        <button
          type="submit"
          disabled={isClassifying || !replyText.trim()}
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
        >
          {isClassifying ? "Classifying…" : "Classify & Log Reply"}
        </button>
      </form>

      {/* Dev: force follow-up */}
      {stage === "contacted" && (
        <div className="mt-4 border-t pt-4">
          <p className="text-xs font-medium">⏩ Force Follow-Up Now</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Bypasses the 3-day wait for this lead only — the real cron sweep still enforces it
            for everyone else.
          </p>
          <button
            onClick={handleForceFollowUp}
            disabled={isForcingFollowUp}
            className={cn(
              "mt-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-50",
            )}
          >
            {isForcingFollowUp ? "Sending…" : "Send Follow-Up Now"}
          </button>
        </div>
      )}
    </section>
  );
}
