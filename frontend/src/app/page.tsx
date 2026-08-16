import Link from "next/link";
import {
  Bot,
  Sparkles,
  ArrowRight,
  Database,
  Target,
  Kanban,
  ShieldCheck,
  Search,
  MessageSquare,
  Mail,
  Calendar,
  Layers,
  Cpu,
  Zap,
  CheckCircle2,
  Lock,
} from "lucide-react";

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col justify-between overflow-x-hidden selection:bg-indigo-500/30 selection:text-indigo-200">
      {/* 3D Glass Header */}
      <header className="sticky top-0 z-30 glass-header border-b border-white/10 backdrop-blur-xl">
        <div className="flex h-16 items-center justify-between gap-6 px-6 max-w-7xl mx-auto w-full">
          <Link href="/" className="flex items-center gap-3 group">
            <div className="relative grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 via-purple-600 to-indigo-700 text-white font-bold text-sm shadow-[0_0_20px_rgba(99,102,241,0.5)] border border-indigo-400/40 transform-gpu group-hover:scale-105 group-hover:rotate-3 transition-all duration-300">
              <Bot className="w-5 h-5 text-white" />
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
                  AI Sales Agent
                </span>
              </div>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-2 p-1 rounded-xl bg-slate-900/60 border border-white/5 shadow-inner">
            <Link
              href="/pipeline"
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-all"
            >
              <Kanban className="w-3.5 h-3.5 text-indigo-400" />
              Pipeline Board
            </Link>
            <Link
              href="/onboarding"
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-all"
            >
              <Database className="w-3.5 h-3.5 text-sky-400" />
              Knowledge Base
            </Link>
            <Link
              href="/icp"
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-all"
            >
              <Target className="w-3.5 h-3.5 text-purple-400" />
              ICP Targets
            </Link>
          </nav>

          <div className="flex items-center gap-3">
            <Link
              href="/pipeline"
              className="btn-3d-primary h-9 px-4 rounded-xl text-xs font-bold text-white flex items-center gap-2 cursor-pointer"
            >
              <span>Launch App</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* Main Hero Section */}
      <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-20 space-y-24">
        {/* Hero Top */}
        <section className="text-center space-y-6 max-w-4xl mx-auto relative">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-indigo-950/60 border border-indigo-500/30 text-xs font-semibold text-indigo-300 shadow-[0_0_20px_rgba(99,102,241,0.2)] backdrop-blur-xl">
            <Sparkles className="w-4 h-4 text-indigo-400 animate-pulse" />
            <span className="font-mono uppercase tracking-wider text-[11px]">
              Autonomous End-to-End B2B Sales Engine
            </span>
          </div>

          <h1 className="text-4xl sm:text-6xl font-black tracking-tight text-white leading-tight">
            Run your entire sales lifecycle{" "}
            <span className="text-gradient-neon">without writing an email by hand</span>
          </h1>

          <p className="text-base sm:text-lg text-slate-300 max-w-2xl mx-auto leading-relaxed">
            From PDF knowledge ingestion and web discovery to grounded qualification, role-specific outreach, reply classification, and calendar booking.
          </p>

          {/* 3D Action Buttons */}
          <div className="flex flex-wrap items-center justify-center gap-4 pt-4">
            <Link
              href="/pipeline"
              className="btn-3d-primary h-12 px-8 rounded-xl text-sm font-bold text-white flex items-center gap-2.5 cursor-pointer shadow-[0_0_30px_rgba(99,102,241,0.5)]"
            >
              <Kanban className="w-4 h-4" />
              <span>Explore Sales Pipeline Board</span>
              <ArrowRight className="w-4 h-4" />
            </Link>

            <Link
              href="/onboarding"
              className="btn-3d-secondary h-12 px-7 rounded-xl text-sm font-bold text-white flex items-center gap-2 cursor-pointer"
            >
              <Database className="w-4 h-4 text-sky-400" />
              <span>Ingest Company Knowledge</span>
            </Link>
          </div>
        </section>

        {/* 3D Interactive Pipeline Lifecycle Mockup Preview */}
        <section className="glass-card rounded-3xl p-6 sm:p-8 relative overflow-hidden border-indigo-500/20 shadow-[0_20px_60px_rgba(0,0,0,0.6)]">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5 mb-6">
            <div className="flex items-center gap-3">
              <span className="flex h-3 w-3 rounded-full bg-emerald-400 shadow-[0_0_10px_#34d399]" />
              <h2 className="text-base font-bold text-white tracking-tight">
                Live Agentic Lifecycle Simulation
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>100% Grounded Claims Guardrail</span>
            </div>
          </div>

          {/* Lifecycle Flow Grid */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {/* Step 1 */}
            <div className="card-3d rounded-2xl border border-white/10 bg-slate-900/80 p-5 shadow-inner space-y-3">
              <div className="flex items-center justify-between">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 font-mono font-bold text-xs">
                  01
                </span>
                <span className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] font-mono font-bold text-indigo-300">
                  RAG &amp; ICP
                </span>
              </div>
              <h3 className="font-bold text-sm text-white">Dossier Ingestion</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Section-aware chunking of company PDFs with table row preservation and vector indexation.
              </p>
            </div>

            {/* Step 2 */}
            <div className="card-3d rounded-2xl border border-white/10 bg-slate-900/80 p-5 shadow-inner space-y-3">
              <div className="flex items-center justify-between">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-sky-500/20 border border-sky-500/30 text-sky-300 font-mono font-bold text-xs">
                  02
                </span>
                <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-mono font-bold text-sky-300">
                  Discovery
                </span>
              </div>
              <h3 className="font-bold text-sm text-white">Target Lead Search</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Automated web search seeded by location and industry parameters, followed by cheap heuristic filtering.
              </p>
            </div>

            {/* Step 3 */}
            <div className="card-3d rounded-2xl border border-white/10 bg-slate-900/80 p-5 shadow-inner space-y-3">
              <div className="flex items-center justify-between">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 font-mono font-bold text-xs">
                  03
                </span>
                <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-mono font-bold text-emerald-300">
                  Scoring
                </span>
              </div>
              <h3 className="font-bold text-sm text-white">Deep Qualification</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Deep website scrapes &amp; tech signals scored 0–100% with grounded rationale citations and service matching.
              </p>
            </div>

            {/* Step 4 */}
            <div className="card-3d rounded-2xl border border-white/10 bg-slate-900/80 p-5 shadow-inner space-y-3">
              <div className="flex items-center justify-between">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-purple-500/20 border border-purple-500/30 text-purple-300 font-mono font-bold text-xs">
                  04
                </span>
                <span className="rounded-full bg-purple-500/20 px-2 py-0.5 text-[10px] font-mono font-bold text-purple-300">
                  Outreach
                </span>
              </div>
              <h3 className="font-bold text-sm text-white">Email &amp; WhatsApp</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Evidence-backed personalized copy with Cal.com booking link and automated 3-day follow-up sequences.
              </p>
            </div>
          </div>
        </section>

        {/* Feature Grid */}
        <section className="space-y-8">
          <div className="text-center space-y-2">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Enterprise AI Agent Capabilities
            </h2>
            <p className="text-xs sm:text-sm text-slate-400">
              Built to guarantee factual accuracy, continuous execution, and multi-channel reach.
            </p>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {/* Feature 1 */}
            <div className="glass-card rounded-2xl p-6 space-y-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 shadow-[0_0_12px_rgba(99,102,241,0.3)]">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">Grounded Claim Guardrail</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Outreach emails and WhatsApp messages are programmatically verified against cited knowledge chunk IDs. Unsupported claims are blocked automatically.
              </p>
            </div>

            {/* Feature 2 */}
            <div className="glass-card rounded-2xl p-6 space-y-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.3)]">
                <MessageSquare className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">Dual Channel Outreach</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Send evidence-grounded sequences via Resend (Email) and Meta Cloud API / Twilio (WhatsApp) with opt-out STOP detection.
              </p>
            </div>

            {/* Feature 3 */}
            <div className="glass-card rounded-2xl p-6 space-y-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-purple-500/20 border border-purple-500/40 text-purple-300 shadow-[0_0_12px_rgba(168,85,247,0.3)]">
                <Calendar className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-white">30-Min Pre-Meeting Briefing</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                When a prospect books, the admin receives a WhatsApp message 30 minutes prior containing the prospect&apos;s pain point, recommended service, and talking points.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* 3D Glass Footer */}
      <footer className="border-t border-white/10 bg-slate-950/80 backdrop-blur-xl py-8 mt-16">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 font-mono">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
            <span className="text-slate-300 font-bold">NexaFlow AI Sales Agent</span>
            <span>· Powered by Google Gemini</span>
          </div>
          <div className="flex items-center gap-4 text-slate-400">
            <Link href="/pipeline" className="hover:text-white transition-colors">
              Pipeline
            </Link>
            <Link href="/onboarding" className="hover:text-white transition-colors">
              Knowledge Base
            </Link>
            <Link href="/icp" className="hover:text-white transition-colors">
              ICP Targeting
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
