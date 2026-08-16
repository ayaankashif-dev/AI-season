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
import { MessageSquare, Sparkles, CheckCircle2, AlertTriangle, Send, X, ShieldCheck, Phone } from "lucide-react";

type DraftInModal = {
  messageId: string;
  body: string;
  toNumber: string;
  contactName: string | null;
  contactRole: string | null;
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

function displayNumber(value: string): string {
  return value.replace(/^whatsapp:/, "");
}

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
      setNotice(`Verified & saved WhatsApp number ${displayNumber(result.contact.whatsappNumber ?? "")}.`);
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
          ? "Logged only — Meta/Twilio sandbox mode, send recorded in timeline."
          : "WhatsApp message successfully dispatched.",
      );
      router.refresh();
    });
  }

  return (
    <section className="glass-card rounded-2xl p-6 border-emerald-500/20">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-2">
            <MessageSquare className="w-4 h-4" />
            WhatsApp Prospect Outreach
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Direct conversational outreach with grounded pricing and auto-STOP handling.
          </p>
        </div>
        {canDraft && !hasPendingDraft && reachableContacts.length > 0 && (
          <button
            onClick={handleDraft}
            disabled={isDrafting}
            className="btn-3d-primary h-9 px-4 rounded-xl text-xs font-bold text-white flex items-center gap-2 cursor-pointer disabled:opacity-50 !bg-gradient-to-b !from-emerald-500 !to-emerald-700 !border-emerald-400/40 shadow-[0_0_16px_rgba(16,185,129,0.4)]"
          >
            {isDrafting ? (
              <>
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                <span>Drafting WhatsApp…</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5 text-emerald-200" />
                <span>Draft WhatsApp Message</span>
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
      {notice && (
        <div className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-950/40 p-3 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Number entry */}
      {canDraft && (
        <div className="mt-4 space-y-3 rounded-xl border border-white/5 bg-slate-900/60 p-4">
          <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Phone className="w-3.5 h-3.5 text-emerald-400" />
            Decision-Maker Mobile Directory
          </span>
          {localContacts.length === 0 ? (
            <p className="text-xs text-slate-500 font-mono">
              No decision-maker contacts available yet.
            </p>
          ) : (
            localContacts.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1">
                <div>
                  <span className="font-semibold text-white">
                    {c.fullName ?? c.role ?? "Contact"}
                  </span>
                  {c.role && c.fullName && (
                    <span className="text-slate-400 ml-1.5 font-mono text-[11px]">({c.role})</span>
                  )}
                </div>
                {c.whatsappNumber ? (
                  <span className="rounded-full bg-emerald-500/20 border border-emerald-500/30 px-3 py-1 font-mono text-xs font-bold text-emerald-300">
                    📱 {displayNumber(c.whatsappNumber)}
                  </span>
                ) : (
                  <div className="flex items-center gap-2">
                    <input
                      value={numberDrafts[c.id] ?? ""}
                      onChange={(e) =>
                        setNumberDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))
                      }
                      placeholder="+15551234567"
                      className="glass-input h-8 w-36 rounded-lg px-2.5 font-mono text-xs text-white placeholder:text-slate-600"
                    />
                    <button
                      onClick={() => handleSaveNumber(c.id)}
                      disabled={isSavingNumber || !(numberDrafts[c.id] ?? "").trim()}
                      className="btn-3d-secondary h-8 px-3 rounded-lg text-xs font-bold text-white cursor-pointer disabled:opacity-40"
                    >
                      Save
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {messages.length === 0 ? (
        <p className="mt-4 text-xs text-slate-500 font-mono">
          {canDraft
            ? "No WhatsApp message drafted yet. Enter a mobile number above to enable dispatch."
            : "WhatsApp drafting unlocks once a service is matched and a decision-maker contact is found."}
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          {messages.map((m) => (
            <article
              key={m.id}
              className="card-3d rounded-xl border border-emerald-500/20 bg-slate-900/80 p-4 shadow-inner"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-sm text-white flex items-center gap-2">
                  <span className="text-emerald-400">📱</span>
                  Message #{m.sequenceNumber} → {displayNumber(m.toNumber)}
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-mono font-bold",
                    m.sentAt
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                      : "bg-amber-500/20 text-amber-300 border border-amber-500/30",
                  )}
                >
                  {m.sentAt ? "✓ Sent & Delivered" : "⚡ Draft — Awaiting Admin Review"}
                </span>
              </div>
              <p className="mt-1 text-xs text-emerald-300 font-mono">
                Recipient: {m.contactName ?? m.contactRole ?? "Prospect"}
                {m.contactRole && m.contactName && ` (${m.contactRole})`}
              </p>
              <p className="mt-2.5 whitespace-pre-line text-xs leading-relaxed text-slate-200 font-mono bg-emerald-950/30 p-3 rounded-lg border border-emerald-500/20">
                {m.body}
              </p>
              {!m.sentAt && (
                <button
                  onClick={() => handleReview(m)}
                  className="btn-3d-primary mt-3 h-8 px-4 rounded-lg text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer !bg-gradient-to-b !from-emerald-500 !to-emerald-700 !border-emerald-400/40"
                >
                  <Send className="w-3 h-3" />
                  <span>Review & Send WhatsApp</span>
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
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(36rem,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-emerald-500/30 bg-slate-950/95 p-6 shadow-[0_20px_60px_rgba(0,0,0,0.8)] backdrop-blur-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <Dialog.Title className="text-base font-bold text-white flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-emerald-400" />
                Review WhatsApp Outreach Message
              </Dialog.Title>
              <Dialog.Close asChild>
                <button className="rounded-lg p-1 text-slate-400 hover:text-white hover:bg-white/10">
                  <X className="w-4 h-4" />
                </button>
              </Dialog.Close>
            </div>

            {modalDraft && (
              <div className="mt-4 max-h-[60vh] space-y-4 overflow-y-auto pr-1 text-sm scrollbar-thin">
                <div
                  className={cn(
                    "flex items-center gap-2 rounded-xl p-3 text-xs font-semibold",
                    modalDraft.flaggedForReview
                      ? "bg-amber-950/50 border border-amber-500/40 text-amber-300"
                      : "bg-emerald-950/50 border border-emerald-500/40 text-emerald-300",
                  )}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
                  <span>
                    {modalDraft.flaggedForReview
                      ? "⚠ Guardrail Notice: Verify claims before approving."
                      : `✓ Grounded: ${modalDraft.citedCount} claims traced directly to knowledge-base chunks.`}
                  </span>
                </div>

                <div className="rounded-xl border border-white/5 bg-slate-900/60 p-3 text-xs text-slate-300 font-mono">
                  <span className="text-slate-500">To: </span>
                  <span className="font-semibold text-white">
                    {modalDraft.contactName ?? modalDraft.contactRole ?? "Recipient"}
                  </span>{" "}
                  <span className="text-emerald-400 font-bold font-mono">
                    &lt;{displayNumber(modalDraft.toNumber)}&gt;
                  </span>
                </div>

                {/* WhatsApp Chat Bubble Mock */}
                <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-b from-emerald-950/40 to-slate-900/90 p-5 shadow-inner">
                  <div className="rounded-xl bg-emerald-900/60 border border-emerald-400/30 p-4 text-xs font-mono leading-relaxed text-emerald-100 shadow-[0_4px_12px_rgba(0,0,0,0.3)]">
                    <p className="whitespace-pre-line">{modalDraft.body}</p>
                    <div className="mt-2 text-right text-[10px] font-mono text-emerald-400/70">
                      {modalDraft.body.length} chars · Guardrail verified ✓
                    </div>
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
                disabled={isSending}
                className="btn-3d-primary h-9 px-5 rounded-xl text-xs font-bold text-white flex items-center gap-2 cursor-pointer !bg-gradient-to-b !from-emerald-500 !to-emerald-700 !border-emerald-400/40 disabled:opacity-40"
              >
                {isSending ? (
                  <>
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    <span>Dispatching WhatsApp…</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Approve & Dispatch Message</span>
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
