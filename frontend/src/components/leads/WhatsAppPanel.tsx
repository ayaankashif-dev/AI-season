"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import {
  draftWhatsAppForLead,
  approveAndSendWhatsApp,
  setContactWhatsAppNumber,
} from "@/lib/api/client";
import type { Contact, WhatsAppMessageWithContact } from "@/lib/types";
import { cn } from "@/lib/utils";

type DraftInModal = {
  messageId: string;
  body: string;
  toNumber: string;
  contactName: string | null;
  contactRole: string | null;
  citedCount: number;
  flaggedForReview: boolean;
};

/** evidenceChunkIds is jsonb — shape written by modules/whatsapp.ts. */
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

function toDraft(m: WhatsAppMessageWithContact): DraftInModal {
  const guardrail = parseGuardrailMeta(m.evidenceChunkIds);
  return {
    messageId: m.id,
    body: m.body,
    toNumber: m.toNumber,
    contactName: m.contactName,
    contactRole: m.contactRole,
    citedCount: guardrail.citedCount,
    flaggedForReview: guardrail.flaggedForReview,
  };
}

/** Display form — the stored value carries Twilio's `whatsapp:` prefix. */
function displayNumber(value: string): string {
  return value.replace(/^whatsapp:/, "");
}

/**
 * Prospect-facing WhatsApp channel. Mirrors OutreachPanel's draft → review →
 * approve flow deliberately: nothing reaches a real prospect number without an
 * explicit human click, and the guardrail verdict is shown before that click,
 * not after.
 *
 * Unlike email, the destination usually has to be entered by hand — contact
 * enrichment returns emails far more reliably than mobile numbers — so number
 * entry lives here rather than being assumed present.
 */
export function WhatsAppPanel({
  leadId,
  initialMessages,
  contacts,
  canDraft,
}: {
  leadId: string;
  initialMessages: WhatsAppMessageWithContact[];
  contacts: Contact[];
  canDraft: boolean;
}) {
  const router = useRouter();
  const [messages, setMessages] = useState(initialMessages);
  const [localContacts, setLocalContacts] = useState(contacts);
  const [numberDrafts, setNumberDrafts] = useState<Record<string, string>>({});
  const [modalDraft, setModalDraft] = useState<DraftInModal | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isDrafting, startDrafting] = useTransition();
  const [isSending, startSending] = useTransition();
  const [isSavingNumber, startSavingNumber] = useTransition();

  const reachableContacts = localContacts.filter((c) => c.whatsappNumber);
  const hasPendingDraft = messages.some((m) => !m.sentAt);

  function handleSaveNumber(contactId: string) {
    const value = (numberDrafts[contactId] ?? "").trim();
    if (!value) return;
    setError(null);
    setNotice(null);

    startSavingNumber(async () => {
      const result = await setContactWhatsAppNumber({ contactId, whatsappNumber: value });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setLocalContacts((prev) =>
        prev.map((c) => (c.id === contactId ? result.contact : c)),
      );
      setNumberDrafts((prev) => ({ ...prev, [contactId]: "" }));
      setNotice(`Saved ${displayNumber(result.contact.whatsappNumber ?? "")}.`);
    });
  }

  function handleDraft() {
    setError(null);
    setNotice(null);

    startDrafting(async () => {
      const result = await draftWhatsAppForLead({ leadId });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          ...result.message,
          contactName: result.contact.fullName,
          contactRole: result.contact.role,
        },
      ]);
      const guardrail = parseGuardrailMeta(result.message.evidenceChunkIds);
      setModalDraft({
        messageId: result.message.id,
        body: result.message.body,
        toNumber: result.message.toNumber,
        contactName: result.contact.fullName,
        contactRole: result.contact.role,
        citedCount: guardrail.citedCount,
        flaggedForReview: guardrail.flaggedForReview,
      });
      setOpen(true);
    });
  }

  function handleReview(m: WhatsAppMessageWithContact) {
    setError(null);
    setModalDraft(toDraft(m));
    setOpen(true);
  }

  function handleSend() {
    if (!modalDraft) return;
    setError(null);

    startSending(async () => {
      const result = await approveAndSendWhatsApp({
        leadId,
        messageId: modalDraft.messageId,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // sentAt is an ISO string on the wire, not a Date — see lib/types.ts.
      setMessages((prev) =>
        prev.map((m) =>
          m.id === modalDraft.messageId
            ? { ...m, sentAt: new Date().toISOString() }
            : m,
        ),
      );
      setOpen(false);
      setModalDraft(null);
      setNotice(
        result.mode === "logged"
          ? "Logged only — no Twilio credentials configured, so nothing was actually sent."
          : "WhatsApp message sent.",
      );
      // Sending moves the lead to 'contacted' — refresh the server-rendered
      // header/stage badge to match.
      router.refresh();
    });
  }

  return (
    <section className="rounded-lg border bg-card p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          WhatsApp
        </h2>
        {canDraft && !hasPendingDraft && reachableContacts.length > 0 && (
          <button
            onClick={handleDraft}
            disabled={isDrafting}
            className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
          >
            {isDrafting ? "Drafting…" : "📱 Draft WhatsApp Message"}
          </button>
        )}
      </div>

      {error && (
        <div className="mt-3 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-400">
          {notice}
        </div>
      )}

      {/* Number entry — the destination is rarely known from enrichment */}
      {canDraft && (
        <div className="mt-4 space-y-2 border-b pb-4">
          <p className="text-xs font-medium text-muted-foreground">
            Prospect numbers
          </p>
          {localContacts.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No decision-makers identified yet.
            </p>
          ) : (
            localContacts.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="min-w-32 font-medium">
                  {c.fullName ?? c.role ?? "Unknown contact"}
                </span>
                {c.whatsappNumber ? (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400">
                    {displayNumber(c.whatsappNumber)}
                  </span>
                ) : (
                  <>
                    <input
                      value={numberDrafts[c.id] ?? ""}
                      onChange={(e) =>
                        setNumberDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))
                      }
                      placeholder="+15551234567"
                      className="w-40 rounded-md border border-input bg-background px-2 py-1 text-xs"
                    />
                    <button
                      onClick={() => handleSaveNumber(c.id)}
                      disabled={isSavingNumber || !(numberDrafts[c.id] ?? "").trim()}
                      className="rounded-md border px-2 py-1 font-medium hover:bg-muted disabled:opacity-50"
                    >
                      Save
                    </button>
                  </>
                )}
              </div>
            ))
          )}
          <p className="text-xs text-muted-foreground">
            Twilio&apos;s sandbox can only deliver to numbers that have joined it — send
            <code className="mx-1 rounded bg-muted px-1">join &lt;code&gt;</code>
            from that phone first.
          </p>
        </div>
      )}

      {messages.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {canDraft
            ? "No WhatsApp message drafted yet."
            : "WhatsApp becomes available once a service is matched and a contact is identified."}
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          {messages.map((m) => (
            <article key={m.id} className="rounded-md border bg-background p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">
                  #{m.sequenceNumber} → {displayNumber(m.toNumber)}
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                    m.sentAt
                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
                      : "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400",
                  )}
                >
                  {m.sentAt ? "Sent" : "Draft — pending approval"}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                To: {m.contactName ?? m.contactRole ?? "Unknown"}
                {m.contactRole && m.contactName && ` (${m.contactRole})`}
              </p>
              <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
                {m.body}
              </p>
              {!m.sentAt && (
                <button
                  onClick={() => handleReview(m)}
                  className="mt-2 rounded-md bg-emerald-600 px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-emerald-500"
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
              Review WhatsApp Message
            </Dialog.Title>
            <Dialog.Description className="mt-1 text-xs text-muted-foreground">
              This goes to a real phone number. Every specific claim is grounded in research
              evidence or the company knowledge base before it reaches you for approval.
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
                <div className="text-xs text-muted-foreground">
                  To: {modalDraft.contactName ?? modalDraft.contactRole ?? "Unknown"}
                  {` <${displayNumber(modalDraft.toNumber)}>`}
                </div>
                <div className="rounded-lg bg-emerald-50 p-3 dark:bg-emerald-950/40">
                  <p className="whitespace-pre-line text-sm leading-relaxed">
                    {modalDraft.body}
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">
                  {modalDraft.body.length} characters
                </p>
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
                disabled={isSending}
                className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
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
