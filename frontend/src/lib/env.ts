/**
 * Frontend env access. Only the values the Vercel deployment actually needs —
 * every third-party key now lives in the Railway backend's environment.
 */

function optional(name: string, fallback = ""): string {
  return process.env[name] ?? fallback;
}

function flag(name: string, fallback: boolean): boolean {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  return value === "true" || value === "1";
}

export const env = {
  /** Railway service URL, e.g. https://nexaflow-backend.up.railway.app */
  BACKEND_URL: optional("BACKEND_URL", "http://localhost:8080"),

  /** Shared secret sent to the backend as `Authorization: Bearer <token>`. */
  INTERNAL_API_TOKEN: optional("INTERNAL_API_TOKEN"),

  /** Forwarded to the backend's /api/cron/* endpoints by the Vercel Cron proxy. */
  CRON_SECRET: optional("CRON_SECRET"),

  // Supabase Auth (optional — falls back to ADMIN_MODE when unset). These stay
  // on the frontend: the session lives in the browser's cookies, not in the
  // backend, which authenticates by service token instead.
  NEXT_PUBLIC_SUPABASE_URL: optional("NEXT_PUBLIC_SUPABASE_URL"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: optional("NEXT_PUBLIC_SUPABASE_ANON_KEY"),

  /** Single-admin bypass: true = no login screen. */
  ADMIN_MODE: flag("ADMIN_MODE", true),
  ADMIN_EMAIL: optional("ADMIN_EMAIL"),
};

export const has = {
  supabaseAuth: () =>
    Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    ),
};
