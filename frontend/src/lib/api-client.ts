import "server-only";

import { env } from "./env";

/**
 * Server-side client for the Railway backend.
 *
 * `server-only` is deliberate: this module reads INTERNAL_API_TOKEN, which
 * must never reach the browser bundle. Client components go through
 * `browserApi` in ./api-browser instead, which hits the same-origin proxy at
 * /api/backend/* — that route attaches the token server-side after checking
 * the admin session.
 */

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function backendUrl(path: string): string {
  const base = env.BACKEND_URL.replace(/\/+$/, "");
  return `${base}/${path.replace(/^\/+/, "")}`;
}

/** Auth header for the backend. Empty when no token is configured (local dev). */
export function serviceAuthHeaders(): Record<string, string> {
  return env.INTERNAL_API_TOKEN
    ? { authorization: `Bearer ${env.INTERNAL_API_TOKEN}` }
    : {};
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(backendUrl(path), {
    ...init,
    headers: {
      ...serviceAuthHeaders(),
      ...(init.headers ?? {}),
    },
    // Pipeline state changes constantly; a cached read would show a stale board.
    cache: "no-store",
  });

  const text = await response.text();
  const body = text ? safeJsonParse(text) : null;

  if (!response.ok) {
    const message =
      (body as { error?: string } | null)?.error ??
      `Backend responded ${response.status}`;
    throw new ApiError(message, response.status);
  }

  return body as T;
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function apiGet<T>(path: string): Promise<T> {
  return request<T>(path, { method: "GET" });
}

export function apiPost<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}

/**
 * GET that returns null instead of throwing on 404 — for the "does this exist
 * yet?" reads (active company, meeting for a lead) where absence is normal.
 */
export async function apiGetOrNull<T>(path: string): Promise<T | null> {
  try {
    return await apiGet<T>(path);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
