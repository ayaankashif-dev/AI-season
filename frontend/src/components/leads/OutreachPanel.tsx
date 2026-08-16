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

/** evidenceChunkIds is jsonb — shape written by outreach.actions.ts's draftOutreachForLead. */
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
      // sentAt is an ISO string on the wire, not a Date — see lib/types.ts.
      setEmails((prev) =>
        prev.map((e) =>
          e.id === modalDraft.emailId
            ? { ...e, sentAt: new Date().toISOString() }
            : e,
        ),
      );
      setOpen(false);
      setModalDraft(null);
      // Sending moves the lead to 'contacted' — refresh the server-rendered
      // header/stage badge to match.
      router.refresh();
    });
  }

  const hasPendingDraft = emails.some((e) => !e.sentAt);

  return (
    <section className="rounded-lg border bg-card p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Outreach
        </h2>
        {canDraft && !hasPendingDraft && (
          <button
            onClick={handleDraft}
            disabled={isDrafting}
            className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
          >
            {isDrafting ? "Drafting…" : "✉️ Draft Outreach Email"}
          </button>
        )}
      </div>

      {error && (
        <div className="mt-3 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </div>
      )}

      {emails.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {canDraft
            ? "No outreach drafted yet."
            : "Outreach becomes available once a service is matched and a contact is identified."}
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          {emails.map((e) => (
            <article key={e.id} className="rounded-md border bg-background p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">
                  #{e.sequenceNumber} {e.subject}
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                    e.sentAt
                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
                      : "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400",
                  )}
                >
                  {e.sentAt ? "Sent" : "Draft — pending approval"}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                To: {e.contactName ?? e.contactRole ?? "Unknown"}
                {e.contactRole && e.contactName && ` (${e.contactRole})`}
              </p>
              <p className="mt-2 line-clamp-3 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
                {e.body}
              </p>
              {!e.sentAt && (
                <button
                  onClick={() => handleReview(e)}
                  className="mt-2 rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  Review &amp; Send
                </button>
              )}
            </article>
          ))}
        </div>
      )}

      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(32rem,90vw)] -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-card p-6 shadow-lg">
            <Dialog.Title className="text-sm font-semibold">
              Review Outreach Email
            </Dialog.Title>
            <Dialog.Description className="mt-1 text-xs text-muted-foreground">
              Every specific claim in this draft is grounded in research evidence or the
              company knowledge base before it reaches you for approval.
            </Dialog.Description>

            {modalDraft && (
              <div className="mt-4 max-h-[60vh] space-y-3 overflow-y-auto text-sm">
                <div
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium",
                    modalDraft.flaggedForReview
                      ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                      : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400",
                  )}
                >
                  {modalDraft.flaggedForReview
                    ? "⚠ Guardrail flagged an unverified claim after regeneration — review closely before sending"
                    : `✓ Guardrail passed — ${modalDraft.citedCount} claim${modalDraft.citedCount === 1 ? "" : "s"} traced to evidence/knowledge-base citations`}
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span>
                    To: {modalDraft.contactName ?? modalDraft.contactRole ?? "Unknown"}
                    {modalDraft.contactEmail && ` <${modalDraft.contactEmail}>`}
                  </span>
                  {modalDraft.contactSource && (
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-medium",
                        modalDraft.contactSource === "enriched"
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
                          : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
                      )}
                    >
                      {modalDraft.contactSource === "enriched" ? "Enriched" : "Inferred"}
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-xs font-medium text-muted-foreground">Subject</span>
                  <p className="font-medium">{modalDraft.subject}</p>
                </div>
                <div>
                  <span className="text-xs font-medium text-muted-foreground">Body</span>
                  <p className="mt-1 whitespace-pre-line text-sm leading-relaxed">
                    {modalDraft.body}
                  </p>
                </div>
              </div>
            )}

            <div className="mt-6 flex justify-end gap-2">
              <Dialog.Close asChild>
                <button className="rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-muted">
                  Cancel
                </button>
              </Dialog.Close>
              <button
                onClick={handleSend}
                disabled={isSending || !modalDraft?.contactEmail}
                className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
                title={!modalDraft?.contactEmail ? "This contact has no email address" : undefined}
              >
                {isSending ? "Sending…" : "Approve & Send"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
