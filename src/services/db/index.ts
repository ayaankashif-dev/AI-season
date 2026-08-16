import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/lib/env";
import * as schema from "./schema";

// Supabase's pooler runs in transaction mode, which cannot use prepared
// statements; `max: 1` keeps a serverless invocation from exhausting the pool.
function createClient() {
  return postgres(env.DATABASE_URL, {
    prepare: false,
    max: 1,
    idle_timeout: 20,
    connect_timeout: 15,
  });
}

const globalForDb = globalThis as unknown as {
  __nexaflowSql?: ReturnType<typeof createClient>;
  __nexaflowDb?: PostgresJsDatabase<typeof schema>;
};

function getDb(): PostgresJsDatabase<typeof schema> {
  if (!globalForDb.__nexaflowDb) {
    const sql = globalForDb.__nexaflowSql ?? createClient();
    if (process.env.NODE_ENV !== "production") globalForDb.__nexaflowSql = sql;
    globalForDb.__nexaflowDb = drizzle(sql, { schema });
  }
  return globalForDb.__nexaflowDb;
}

/**
 * Lazy proxy: the connection is opened on first query, not at import. Importing
 * a module that touches the DB must not crash when DATABASE_URL is unset — the
 * pipeline degrades per-node instead of failing at module load.
 */
export const db = new Proxy({} as PostgresJsDatabase<typeof schema>, {
  get(_target, property, receiver) {
    return Reflect.get(getDb(), property, receiver);
  },
});

export { schema };
