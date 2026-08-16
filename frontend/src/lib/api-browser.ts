/**
 * Browser-side client. Calls the same-origin proxy at /api/backend/*, which
 * checks the admin session and then forwards to the Railway backend with the
 * internal service token attached. The token itself never reaches this file.
 *
 * Mirrors the old Server Action contract: mutations resolve to an
 * `ActionResult`, so callers keep checking `result.ok` exactly as before, and
 * transport failures are converted into `{ ok: false, error }` rather than
 * thrown — a rejected promise inside a `useTransition` would otherwise
 * surface as an unhandled error boundary instead of an inline message.
 */

import type { ActionResult } from "./types";

const PROXY_PREFIX = "/api/backend";

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function parse(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** GET that throws on failure — for reads where the caller has a catch. */
export async function browserGet<T>(path: string): Promise<T> {
  const response = await fetch(`${PROXY_PREFIX}${path}`, { cache: "no-store" });
  const body = await parse(response);

  if (!response.ok) {
    throw new Error(
      (body as { error?: string } | null)?.error ??
        `Request failed with ${response.status}`,
    );
  }
  return body as T;
}

/** POST returning an ActionResult, never throwing. */
export async function browserAction<T>(
  path: string,
  body?: unknown,
): Promise<ActionResult<T>> {
  try {
    const response = await fetch(`${PROXY_PREFIX}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
      cache: "no-store",
    });

    const parsed = (await parse(response)) as ActionResult<T> | null;

    if (parsed && typeof parsed === "object" && "ok" in parsed) return parsed;

    return {
      ok: false,
      error:
        (parsed as { error?: string } | null)?.error ??
        `Request failed with ${response.status}`,
    };
  } catch (error) {
    return { ok: false, error: toMessage(error) };
  }
}

/** Multipart POST (PDF ingestion), same non-throwing contract. */
export async function browserUpload<T>(
  path: string,
  formData: FormData,
): Promise<ActionResult<T>> {
  try {
    // No content-type header: the browser must set the multipart boundary.
    const response = await fetch(`${PROXY_PREFIX}${path}`, {
      method: "POST",
      body: formData,
      cache: "no-store",
    });

    const parsed = (await parse(response)) as ActionResult<T> | null;

    if (parsed && typeof parsed === "object" && "ok" in parsed) return parsed;

    return {
      ok: false,
      error:
        (parsed as { error?: string } | null)?.error ??
        `Upload failed with ${response.status}`,
    };
  } catch (error) {
    return { ok: false, error: toMessage(error) };
  }
}
