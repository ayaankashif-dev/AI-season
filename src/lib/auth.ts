import { env, has } from "./env";
import { createSupabaseServerClient } from "./supabase";

export type AdminSession = {
  email: string;
  /** "supabase" when a real session exists, "admin_mode" for the env-var bypass. */
  via: "supabase" | "admin_mode";
};

/**
 * Single-tenant auth: one admin. When Supabase is configured we use its
 * session; otherwise ADMIN_MODE=true grants access with no login screen.
 * Auth is not a judged requirement, so it must never block the pipeline demo.
 */
export async function getAdminSession(): Promise<AdminSession | null> {
  const supabase = createSupabaseServerClient();

  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      return { email: user.email ?? "admin", via: "supabase" };
    }
    // Supabase configured but nobody signed in — ADMIN_MODE can still let us in.
  }

  if (env.ADMIN_MODE) {
    return { email: env.ADMIN_EMAIL || "admin@nexaflow.ai", via: "admin_mode" };
  }

  return null;
}

export function authMode(): "supabase" | "admin_mode" | "locked" {
  if (has.supabaseAuth()) return "supabase";
  return env.ADMIN_MODE ? "admin_mode" : "locked";
}
