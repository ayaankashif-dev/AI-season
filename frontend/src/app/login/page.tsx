import Link from "next/link";
import { redirect } from "next/navigation";
import { authMode, getAdminSession } from "@/lib/auth";
import { Bot, Sparkles, ArrowRight, ShieldCheck } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const session = await getAdminSession();
  if (session) redirect("/pipeline");

  const mode = authMode();

  return (
    <div className="grid min-h-screen place-items-center px-4 py-12 relative overflow-hidden">
      {/* 3D Glass Login Card */}
      <div className="glass-card w-full max-w-md rounded-3xl p-8 text-center relative border-indigo-500/30 shadow-[0_20px_60px_rgba(0,0,0,0.8)]">
        {/* Glow */}
        <div className="absolute -top-10 left-1/2 -translate-x-1/2 w-40 h-40 bg-indigo-500/20 rounded-full blur-2xl pointer-events-none" />

        {/* 3D Logo Icon */}
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-indigo-500 via-purple-600 to-indigo-700 text-white font-bold text-lg shadow-[0_0_24px_rgba(99,102,241,0.5)] border border-indigo-400/40">
          <Bot className="w-7 h-7 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]" />
        </div>

        <div className="mt-5 space-y-1">
          <h1 className="text-2xl font-extrabold tracking-tight text-white flex items-center justify-center gap-2">
            NexaFlow AI
            <Sparkles className="w-4 h-4 text-indigo-400" />
          </h1>
          <p className="text-xs text-slate-400 font-mono">
            Autonomous Sales Ops Authentication
          </p>
        </div>

        <div className="mt-6 rounded-2xl border border-white/5 bg-slate-900/60 p-4 text-xs text-slate-300 font-mono">
          {mode === "locked" ? (
            <p className="text-rose-300">
              Access locked. Enable <code>ADMIN_MODE=true</code> in your environment or configure Supabase credentials.
            </p>
          ) : (
            <div className="flex items-center gap-2 text-emerald-300">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Admin Mode Active — One-click direct pipeline entry.</span>
            </div>
          )}
        </div>

        <Link
          href="/pipeline"
          className="btn-3d-primary mt-6 h-12 w-full rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_24px_rgba(99,102,241,0.5)]"
        >
          <span>Enter Sales Pipeline</span>
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    </div>
  );
}
