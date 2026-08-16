"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ingestInboundResponse, forceFollowUpNow } from "@/lib/api/client";
import { needsAdminReview, CATEGORY_LABELS } from "@/lib/response-categories";
import { cn } from "@/lib/utils";
import type { LeadResponse } from "@/lib/types";
import { MessageSquare, Sparkles, AlertTriangle, FastForward, CheckCircle2 } from "lucide-react";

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
          ? "Follow-up drafted and logged in timeline (dev mode)."
          : "Follow-up sequence #2 sent successfully.",
      );
    });
  }

  return (
    <section className="glass-card rounded-2xl p-6">
      <div className="flex items-center justify-between border-b border-white/10 pb-3">
        <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-2">
          <MessageSquare className="w-4 h-4" />
          Conversational Engagement &amp; AI Response Engine
        </h2>
        <span className="text-[11px] font-mono text-slate-400">
          8 Classified Intents
        </span>
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-rose-300">
          {error}
        </div>
      )}
      {followUpMessage && (
        <div className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-950/40 p-3 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{followUpMessage}</span>
        </div>
      )}

      {/* Responses timeline */}
      <div className="mt-4">
        <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-400">
          Inbound Prospect Replies ({responses.length})
        </h3>
        {responses.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500 font-mono">
            No prospect replies received yet. Use the simulator below to test intent classification.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            {responses.map((r) => (
              <article
                key={r.id}
                className="card-3d rounded-xl border border-white/10 bg-slate-900/80 p-4 shadow-inner"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {r.category && (
                      <span className="rounded-full bg-indigo-500/20 border border-indigo-500/30 px-2.5 py-0.5 text-[11px] font-mono font-bold text-indigo-300">
                        {CATEGORY_LABELS[r.category]}
                      </span>
                    )}
                    {r.category && needsAdminReview(r.category) && (
                      <span className="rounded-full bg-amber-500/20 border border-amber-500/40 px-2 py-0.5 text-[10px] font-mono font-bold text-amber-300">
                        ⚡ Needs Admin Review
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-mono text-slate-400">
                    {r.channel === "whatsapp" ? "📱 WhatsApp" : "✉️ Email"} ·{" "}
                    {r.receivedAt ? new Date(r.receivedAt).toLocaleTimeString() : ""}
                  </span>
                </div>
                <p className="mt-2.5 whitespace-pre-line text-xs text-slate-200 font-mono bg-slate-950/60 p-3 rounded-lg border border-white/5">
                  &ldquo;{r.rawText}&rdquo;
                </p>
                {r.nextAction && (
                  <p className="mt-2.5 border-t border-white/5 pt-2 text-xs font-mono text-emerald-300">
                    <strong className="text-white">Autonomous Next Step: </strong>
                    {r.nextAction}
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Simulate Reply */}
      <form onSubmit={handleSimulateReply} className="mt-6 space-y-3 border-t border-white/10 pt-5">
        <div className="flex items-center justify-between">
          <label htmlFor="simulate-reply" className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
            Simulate Inbound Prospect Reply
          </label>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as "email" | "whatsapp")}
            className="glass-input h-8 rounded-lg px-2.5 text-xs text-slate-200 font-mono"
          >
            <option value="email" className="bg-slate-900">Email Channel</option>
            <option value="whatsapp" className="bg-slate-900">WhatsApp Channel</option>
          </select>
        </div>
        <textarea
          id="simulate-reply"
          rows={3}
          value={replyText}
          onChange={(e) => setReplyText(e.target.value)}
          placeholder="e.g. 'Sounds interesting, can we book a demo this Thursday afternoon?' or 'What is your pricing model?'"
          className="glass-input w-full rounded-xl p-3 text-xs leading-relaxed text-slate-200 placeholder:text-slate-600 font-mono"
        />
        <button
          type="submit"
          disabled={isClassifying || !replyText.trim()}
          className="btn-3d-primary h-9 px-4 rounded-xl text-xs font-bold text-white flex items-center gap-2 cursor-pointer disabled:opacity-40"
        >
          {isClassifying ? (
            <>
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
              <span>Gemini Classifying Intent…</span>
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              <span>Trigger Intent Classifier & Advance Stage</span>
            </>
          )}
        </button>
      </form>

      {/* Dev: force follow-up */}
      {stage === "contacted" && (
        <div className="mt-5 border-t border-white/10 pt-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-mono font-bold text-amber-300 flex items-center gap-1.5">
                <FastForward className="w-3.5 h-3.5" />
                Force 3-Day Silence Follow-Up Sweep
              </p>
              <p className="mt-0.5 text-xs text-slate-400">
                Bypasses the 3-day quiet period timer to test Sequence #2 outreach dispatch immediately.
              </p>
            </div>
            <button
              onClick={handleForceFollowUp}
              disabled={isForcingFollowUp}
              className="btn-3d-secondary h-8 px-3 rounded-lg text-xs font-bold text-white cursor-pointer disabled:opacity-40"
            >
              {isForcingFollowUp ? "Dispatching…" : "Send Follow-Up #2"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
