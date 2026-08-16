/**
 * Env access is intentionally lenient: a missing third-party key must degrade a
 * single pipeline node, never crash the app at import time. Only DATABASE_URL is
 * treated as required, and only at the point of first use.
 */

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Missing required environment variable: ${name}. Copy .env.example to .env.local and fill it in.`,
    );
  }
  return value;
}

function optional(name: string, fallback = ""): string {
  return process.env[name] ?? fallback;
}

function flag(name: string, fallback: boolean): boolean {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  return value === "true" || value === "1";
}

export const env = {
  get DATABASE_URL() {
    return required("DATABASE_URL");
  },

  /** Railway injects PORT; the fallback is only for local `pnpm dev`. */
  PORT: Number(optional("PORT", "8080")),

  /**
   * Shared secret the Vercel frontend presents as `Authorization: Bearer …`
   * on every /api call. Unset means the API is open — fine locally, never in
   * production (server.ts logs a startup warning when it's missing).
   */
  INTERNAL_API_TOKEN: optional("INTERNAL_API_TOKEN"),

  /** Comma-separated origins allowed to call the API from a browser. */
  CORS_ORIGINS: optional("CORS_ORIGINS"),

  PINECONE_API_KEY: optional("PINECONE_API_KEY"),
  PINECONE_INDEX_NAME: optional("PINECONE_INDEX_NAME", "nexaflow-knowledge"),
  PINECONE_ENVIRONMENT: optional("PINECONE_ENVIRONMENT"),

  // Highest-priority embedding provider — see services/rag/embed.ts's chain.
  GEMINI_API_KEY: optional("GEMINI_API_KEY"),
  GEMINI_EMBED_MODEL: optional("GEMINI_EMBED_MODEL", "gemini-embedding-001"),
  // Must match the target Pinecone index's fixed dimension (MRL truncation).
  GEMINI_EMBED_DIMENSION: Number(optional("GEMINI_EMBED_DIMENSION", "768")),
  // Sole LLM provider (services/claude/client.ts) — Anthropic/Claude was
  // fully removed in the Gemini migration. "-latest" aliases used
  // deliberately: pinned model names go stale as Google retires them
  // (gemini-2.5-pro/-flash both 404 "no longer available to new users" as
  // of this migration).
  GEMINI_MODEL_HEAVY: optional("GEMINI_MODEL_HEAVY", "gemini-flash-latest"),
  GEMINI_MODEL_LIGHT: optional("GEMINI_MODEL_LIGHT", "gemini-flash-lite-latest"),

  TAVILY_API_KEY: optional("TAVILY_API_KEY"),
  USE_SEEDED_LEADS: flag("USE_SEEDED_LEADS", true),
  ENABLE_PAGE_SCRAPE: flag("ENABLE_PAGE_SCRAPE", false),
  QUALIFICATION_THRESHOLD: Number(optional("QUALIFICATION_THRESHOLD", "60")),

  APOLLO_API_KEY: optional("APOLLO_API_KEY"),
  HUNTER_API_KEY: optional("HUNTER_API_KEY"),

  RESEND_API_KEY: optional("RESEND_API_KEY"),
  RESEND_INBOUND_WEBHOOK_SECRET: optional("RESEND_INBOUND_WEBHOOK_SECRET"),
  FROM_EMAIL: optional("FROM_EMAIL", "sales@nexaflow.ai"),

  /**
   * Pins the WhatsApp provider: "meta" | "twilio" | "openwa". Empty
   * auto-detects from whichever credentials are present, preferring Meta.
   */
  WHATSAPP_PROVIDER: optional("WHATSAPP_PROVIDER"),

  // Meta WhatsApp Cloud API (first-party; no sandbox join, no Twilio account).
  META_WHATSAPP_PHONE_NUMBER_ID: optional("META_WHATSAPP_PHONE_NUMBER_ID"),
  META_WHATSAPP_ACCESS_TOKEN: optional("META_WHATSAPP_ACCESS_TOKEN"),
  /** Signs inbound webhooks (X-Hub-Signature-256) — see lib/meta-signature.ts. */
  META_APP_SECRET: optional("META_APP_SECRET"),

  TWILIO_ACCOUNT_SID: optional("TWILIO_ACCOUNT_SID"),
  TWILIO_AUTH_TOKEN: optional("TWILIO_AUTH_TOKEN"),
  TWILIO_WHATSAPP_FROM: optional("TWILIO_WHATSAPP_FROM"),
  ADMIN_WHATSAPP_NUMBER: optional("ADMIN_WHATSAPP_NUMBER"),
  /**
   * Only needed when the URL Twilio signs differs from what the proxy headers
   * reconstruct — see lib/twilio-signature.ts.
   */
  TWILIO_WEBHOOK_URL: optional("TWILIO_WEBHOOK_URL"),

  // Self-hosted OpenWA gateway (github.com/rmyndharis/OpenWA) — sends from a
  // real WhatsApp account you own instead of a third-party API. Deployed as
  // its own service (own Chromium + persistent volume); see
  // services/whatsapp/openwa.ts and backend/.env.example for setup.
  OPENWA_BASE_URL: optional("OPENWA_BASE_URL"),
  /** Sent as `X-API-Key`. Use a scoped `operator`-role key, not the master key. */
  OPENWA_API_KEY: optional("OPENWA_API_KEY"),
  OPENWA_SESSION_ID: optional("OPENWA_SESSION_ID", "nexaflow"),
  /** Signs inbound webhooks (X-OpenWA-Signature) — see lib/openwa-signature.ts. */
  OPENWA_WEBHOOK_SECRET: optional("OPENWA_WEBHOOK_SECRET"),
  OPENWA_TIMEOUT_MS: Number(optional("OPENWA_TIMEOUT_MS", "15000")),

  CAL_COM_API_KEY: optional("CAL_COM_API_KEY"),
  CAL_COM_EVENT_TYPE_ID: optional("CAL_COM_EVENT_TYPE_ID"),

  INNGEST_EVENT_KEY: optional("INNGEST_EVENT_KEY"),
  INNGEST_SIGNING_KEY: optional("INNGEST_SIGNING_KEY"),

  CRON_SECRET: optional("CRON_SECRET"),

  ADMIN_MODE: flag("ADMIN_MODE", true),
  ADMIN_EMAIL: optional("ADMIN_EMAIL"),
};

/** True when a real key is configured, so callers can pick a fallback path. */
export const has = {
  pinecone: () => Boolean(process.env.PINECONE_API_KEY),
  gemini: () => Boolean(process.env.GEMINI_API_KEY),
  /** Alias for has.gemini() — kept as the name agent nodes gate on, so a future
   *  second provider wouldn't require touching every node file again. */
  llm: () => Boolean(process.env.GEMINI_API_KEY),
  tavily: () => Boolean(process.env.TAVILY_API_KEY),
  resend: () => Boolean(process.env.RESEND_API_KEY),
  twilio: () =>
    Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN),
  metaWhatsApp: () =>
    Boolean(
      process.env.META_WHATSAPP_PHONE_NUMBER_ID &&
        process.env.META_WHATSAPP_ACCESS_TOKEN,
    ),
  openwa: () =>
    Boolean(process.env.OPENWA_BASE_URL && process.env.OPENWA_API_KEY),
  /**
   * True when any WhatsApp provider can actually send. Kept as a raw
   * process.env OR here rather than delegating to
   * services/whatsapp's activeWhatsAppProvider() — that module imports
   * {env, has} from this file, so the reverse import would be circular.
   */
  whatsapp: () =>
    Boolean(
      (process.env.META_WHATSAPP_PHONE_NUMBER_ID &&
        process.env.META_WHATSAPP_ACCESS_TOKEN) ||
        (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) ||
        (process.env.OPENWA_BASE_URL && process.env.OPENWA_API_KEY),
    ),
  calcom: () => Boolean(process.env.CAL_COM_API_KEY),
  apollo: () => Boolean(process.env.APOLLO_API_KEY),
  hunter: () => Boolean(process.env.HUNTER_API_KEY),
};
