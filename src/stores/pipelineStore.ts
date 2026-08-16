import { create } from "zustand";
import type { KanbanCard } from "@/components/pipeline/KanbanBoard";
import type { PipelineStage } from "@/services/db/schema";

type PipelineState = {
  leads: KanbanCard[];
  isPolling: boolean;
  lastSyncedAt: number | null;
  hydrate: (leads: KanbanCard[]) => void;
  moveLead: (leadId: string, stage: PipelineStage) => void;
  setPolling: (isPolling: boolean) => void;
};

export const usePipelineStore = create<PipelineState>((set) => ({
  leads: [],
  isPolling: false,
  lastSyncedAt: null,

  hydrate: (leads) => set({ leads, lastSyncedAt: Date.now() }),

  // Optimistic move so the board reacts before the server round-trip lands.
  moveLead: (leadId, stage) =>
    set((state) => ({
      leads: state.leads.map((lead) =>
        lead.id === leadId ? { ...lead, stage } : lead,
      ),
    })),

  setPolling: (isPolling) => set({ isPolling }),
}));
