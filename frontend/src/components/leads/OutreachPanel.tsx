"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import {
  draftOutreachForLead,
  approveAndSendOutreach,
} from "@/lib/api/client";
import type { OutreachEmailWithContact } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Mail, Sparkles, CheckCircle2, AlertTriangle, Send, X, ShieldCheck } from "lucide-react";

type DraftInModal = {
  emailId: string;
  subject: string;
  body: string;
  meetingLink: string | null;
  contactName: string | null;
  contactRole: string | null;
  contactEmail: string | null;
  contactSource: string | null;
  citedCount: number;
  flaggedForReview: boolean;
};

function parseGuardrailMeta(value: unknown): { citedCount: number; flaggedForReview: boolean } {
  if (value && typeof value === "object") {
    const v = value as { citedIds?: unknown; flaggedForReview?: unknown };
    return {
      citedCount: Array.isArray(v.citedIds) ? v.citedIds.length : 0,
      flaggedForReview: Boolean(v.flaggedForReview),
    };
  }
  return { citedCount: 0, flaggedForReview: false };
}

function toDraft(e: OutreachEmailWithContact): DraftInModal {
  const guardrail = parseGuardrailMeta(e.evidenceChunkIds);
  return {
    emailId: e.id,
    subject: e.subject,
    body: e.body,
    meetingLink: e.meetingLink,
    contactName: e.contactName,
    contactRole: e.contactRole,
    contactEmail: e.contactEmail,
    contactSource: e.contactSource,
    citedCount: guardrail.citedCount,
    flaggedForReview: guardrail.flaggedForReview,
  };
}

export function OutreachPanel({
  leadId,
  initialEmails,
  canDraft,
}: {
  leadId: string;
  initialEmails: OutreachEmailWithContact[];
  canDraft: boolean;
}) {
  const router = useRouter();
  const [emails, setEmails] = useState(initialEmails);
  const [modalDraft, setModalDraft] = useState<DraftInModal | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDrafting, startDrafting] = useTransition();
  const [isSending, startSending] = useTransition();

  function handleDraft() {
    setError(null);
    startDrafting(async () => {
      const result = await draftOutreachForLead({ leadId });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const guardrail = parseGuardrailMeta(result.email.evidenceChunkIds);
      const draft: DraftInModal = {
        emailId: result.email.id,
        subject: result.email.subject,
        body: result.email.body,
        meetingLink: result.email.meetingLink,
        contactName: result.contact.fullName,
        contactRole: result.contact.role,
        contactEmail: result.contact.email,
        contactSource: result.contact.source,
        citedCount: guardrail.citedCount,
        flaggedForReview: guardrail.flaggedForReview,
      };
      setEmails((prev) => [
        ...prev,
        {
          ...result.email,
          contactName: result.contact.fullName,
          contactRole: result.contact.role,
          contactEmail: result.contact.email,
          contactSource: result.contact.source,
        },
      ]);
      setModalDraft(draft);
      setOpen(true);
    });
  }

  function handleReview(e: OutreachEmailWithContact) {
    setError(null);
    setModalDraft(toDraft(e));
    setOpen(true);
  }

  function handleSend() {
    if (!modalDraft) return;
    setError(null);
    startSending(async () => {
      const result = await approveAndSendOutreach({
        leadId,
        emailId: modalDraft.emailId,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setEmails((prev) =>
        prev.map((e) =>
          e.id === modalDraft.emailId
            ? { ...e, sentAt: new Date().toISOString() }
            : e,
        ),
      );
      setOpen(false);
      setModalDraft(null);
      router.refresh();
    });
  }

  const hasPendingDraft = emails.some((e) => !e.sentAt);

  return (
    <section className="glass-card rounded-2xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-2">
            <Mail className="w-4 h-4" />
            Personalized Email Sequences
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Evidence-grounded role-specific outreach with dynamic booking link embedding.
          </p>
        </div>
        {canDraft && !hasPendingDraft && (
          <button
            onClick={handleDraft}
            disabled={isDrafting}
            className="btn-3d-primary h-9 px-4 rounded-xl text-xs font-bold text-white flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {isDrafting ? (
              <>
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                <span>Agent Drafting…</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5 text-indigo-200" />
                <span>Draft Outreach Email</span>
              </>
            )}
          </button>
        )}
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      {emails.length === 0 ? (
        <p className="mt-4 text-xs text-slate-500 font-mono">
          {canDraft
            ? "No email sequence drafted yet. Click 'Draft Outreach Email' to generate an evidence-grounded copy."
            : "Email drafting unlocks once a service is matched and a decision-maker contact is found."}
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          {emails.map((e) => (
            <article
              key={e.id}
              className="card-3d rounded-xl border border-white/10 bg-slate-900/80 p-4 shadow-inner"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-sm text-white">
                  Sequence #{e.sequenceNumber}: {e.subject}
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-mono font-bold",
                    e.sentAt
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                      : "bg-amber-500/20 text-amber-300 border border-amber-500/30",
                  )}
                >
                  {e.sentAt ? "✓ Sent & Delivered" : "⚡ Draft — Awaiting Admin Review"}
                </span>
              </div>
              <p className="mt-1 text-xs text-indigo-300 font-mono">
                Recipient: {e.contactName ?? e.contactRole ?? "Prospect Contact"}
                {e.contactRole && e.contactName && ` (${e.contactRole})`}
              </p>
              <p className="mt-2.5 line-clamp-3 whitespace-pre-line text-xs leading-relaxed text-slate-300 font-mono bg-slate-950/60 p-3 rounded-lg border border-white/5">
                {e.body}
              </p>
              {!e.sentAt && (
                <button
                  onClick={() => handleReview(e)}
                  className="btn-3d-primary mt-3 h-8 px-4 rounded-lg text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3 h-3" />
                  <span>Review & Send</span>
                </button>
              )}
            </article>
          ))}
        </div>
      )}

      {/* 3D Glass Modal Dialog */}
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/80 backdrop-blur-md" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(36rem,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/10 bg-slate-950/95 p-6 shadow-[0_20px_60px_rgba(0,0,0,0.8)] backdrop-blur-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <Dialog.Title className="text-base font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-400" />
                Review Evidence-Grounded Email Draft
              </Dialog.Title>
              <Dialog.Close asChild>
                <button className="rounded-lg p-1 text-slate-400 hover:text-white hover:bg-white/10">
                  <X className="w-4 h-4" />
                </button>
              </Dialog.Close>
            </div>

            {modalDraft && (
              <div className="mt-4 max-h-[60vh] space-y-4 overflow-y-auto pr-1 text-sm scrollbar-thin">
                {/* Guardrail Status */}
                <div
                  className={cn(
                    "flex items-center gap-2 rounded-xl p-3 text-xs font-semibold",
                    modalDraft.flaggedForReview
                      ? "bg-amber-950/50 border border-amber-500/40 text-amber-300"
                      : "bg-emerald-950/50 border border-emerald-500/40 text-emerald-300",
                  )}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>
                    {modalDraft.flaggedForReview
                      ? "⚠ Guardrail Notice: Review factual claims closely before approving."
                      : `✓ Grounded: ${modalDraft.citedCount} claims traced directly to knowledge-base chunks.`}
                  </span>
                </div>

                <div className="rounded-xl border border-white/5 bg-slate-900/60 p-3 text-xs text-slate-300 font-mono space-y-1">
                  <div>
                    <span className="text-slate-500">To: </span>
                    <span className="font-semibold text-white">
                      {modalDraft.contactName ?? modalDraft.contactRole}
                    </span>{" "}
                    {modalDraft.contactEmail && `<${modalDraft.contactEmail}>`}
                  </div>
                </div>

                <div>
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-400">
                    Subject Line
                  </span>
                  <div className="mt-1 rounded-xl border border-white/5 bg-slate-900/80 p-3 text-sm font-semibold text-white">
                    {modalDraft.subject}
                  </div>
                </div>

                <div>
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-400">
                    Email Body
                  </span>
                  <div className="mt-1 whitespace-pre-line rounded-xl border border-white/5 bg-slate-900/80 p-4 text-xs font-mono leading-relaxed text-slate-200">
                    {modalDraft.body}
                  </div>
                </div>
              </div>
            )}

            <div className="mt-6 flex items-center justify-end gap-3 border-t border-white/10 pt-4">
              <Dialog.Close asChild>
                <button className="btn-3d-secondary h-9 px-4 rounded-xl text-xs font-bold text-slate-300 hover:text-white cursor-pointer">
                  Cancel
                </button>
              </Dialog.Close>
              <button
                onClick={handleSend}
                disabled={isSending || !modalDraft?.contactEmail}
                className="btn-3d-primary h-9 px-5 rounded-xl text-xs font-bold text-white flex items-center gap-2 cursor-pointer disabled:opacity-40"
              >
                {isSending ? (
                  <>
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    <span>Sending via Resend…</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Approve & Dispatch Outreach</span>
                  </>
                )}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
