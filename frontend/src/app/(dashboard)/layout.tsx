import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/auth";
import { Database, Target, Kanban, Bot, Sparkles } from "lucide-react";

const NAV = [
  { href: "/onboarding", label: "Knowledge Base", icon: Database },
  { href: "/icp", label: "ICP Target", icon: Target },
  { href: "/pipeline", label: "Autonomous Pipeline", icon: Kanban },
];

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getAdminSession();
  if (!session) redirect("/login");

  return (
    <div className="flex min-h-screen flex-col">
      {/* 3D Glass Header */}
      <header className="sticky top-0 z-30 glass-header border-b border-white/10 backdrop-blur-xl">
        <div className="flex h-16 items-center justify-between gap-6 px-6 max-w-7xl mx-auto w-full">
          {/* Logo with 3D glowing badge */}
          <div className="flex items-center gap-6">
            <Link href="/pipeline" className="flex items-center gap-3 group">
              <div className="relative grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 via-purple-600 to-indigo-700 text-white font-bold text-sm shadow-[0_0_20px_rgba(99,102,241,0.5)] border border-indigo-400/40 transform-gpu group-hover:scale-105 group-hover:rotate-3 transition-all duration-300">
                <Bot className="w-5 h-5 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]" />
                <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500 border border-black/40"></span>
                </span>
              </div>
              <div className="flex flex-col">
                <div className="flex items-center gap-1.5">
                  <span className="text-base font-bold tracking-tight text-white group-hover:text-indigo-300 transition-colors">
                    NexaFlow
                  </span>
                  <span className="rounded-full bg-indigo-500/20 border border-indigo-500/30 px-1.5 py-0.2 text-[10px] font-semibold text-indigo-300 tracking-wide uppercase">
                    AI Agent
                  </span>
                </div>
                <span className="text-[11px] text-muted-foreground font-mono">
                  Autonomous Sales Engine
                </span>
              </div>
            </Link>

            {/* Navigation Tabs with 3D pill design */}
            <nav className="hidden md:flex items-center gap-1.5 p-1 rounded-xl bg-slate-900/60 border border-white/5 shadow-inner">
              {NAV.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium text-slate-300 transition-all hover:bg-white/10 hover:text-white hover:shadow-[0_2px_8px_rgba(0,0,0,0.4)] active:scale-95"
                  >
                    <Icon className="w-3.5 h-3.5 text-indigo-400" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Right Header Status & Admin Badge */}
          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-950/40 border border-indigo-500/20 text-xs text-indigo-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400 animate-pulse" />
              <span className="font-mono text-[11px]">Gemini AI Active</span>
            </div>

            {session.via === "admin_mode" && (
              <span className="badge-3d rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.2)]">
                ⚡ ADMIN
              </span>
            )}

            <div className="flex items-center gap-2 pl-2 border-l border-white/10 text-xs text-slate-400 font-mono">
              <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
              <span className="hidden lg:inline">{session.email}</span>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl mx-auto w-full">{children}</main>
    </div>
  );
}
