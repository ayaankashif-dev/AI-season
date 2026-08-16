import { getActiveCompany } from "@/actions/knowledge.actions";
import { OnboardingClient } from "./OnboardingClient";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  // The DB may be unreachable (no DATABASE_URL yet) — render the form anyway
  // rather than failing the whole route.
  let existing: Awaited<ReturnType<typeof getActiveCompany>> | null = null;
  let dbError: string | null = null;

  try {
    existing = await getActiveCompany();
  } catch (error) {
    dbError = error instanceof Error ? error.message : String(error);
  }

  return (
    <div className="mx-auto max-w-3xl px-6 py-6">
      <h1 className="text-xl font-semibold tracking-tight">Company Knowledge</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Everything the agents claim about what the company offers must trace
        back to a chunk ingested here.
      </p>

      {dbError && (
        <p className="mt-4 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          Database unreachable: {dbError}
        </p>
      )}

      <div className="mt-6">
        <OnboardingClient
          existing={
            existing
              ? {
                  id: existing.id,
                  name: existing.name,
                  chunkCount: existing.chunkCount,
                  ingestStatus: existing.ingestStatus,
                  ingestError: existing.ingestError,
                  vectorBackend: existing.vectorBackend,
                  embeddingProvider: existing.embeddingProvider,
                }
              : null
          }
        />
      </div>
    </div>
  );
}
