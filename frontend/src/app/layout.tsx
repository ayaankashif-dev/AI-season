import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Outfit, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
});

const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-outfit",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "NexaFlow — Autonomous AI Sales Agent",
  description:
    "Autonomous AI sales agent: RAG-grounded lead discovery, qualification, outreach, and meeting booking.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`dark ${jakarta.variable} ${outfit.variable} ${mono.variable}`}>
      <body className="min-h-screen bg-[#060913] text-foreground font-sans antialiased relative selection:bg-indigo-500/30 selection:text-indigo-200">
        {/* Ambient 3D Mesh Glow Orbs */}
        <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
          <div className="absolute -top-[20%] left-1/4 w-[600px] h-[600px] rounded-full bg-gradient-to-br from-indigo-600/15 via-purple-600/10 to-transparent blur-3xl" />
          <div className="absolute top-[40%] -right-[10%] w-[500px] h-[500px] rounded-full bg-gradient-to-bl from-sky-500/10 via-indigo-600/10 to-transparent blur-3xl" />
          <div className="absolute -bottom-[10%] left-[10%] w-[600px] h-[600px] rounded-full bg-gradient-to-tr from-violet-600/10 via-emerald-500/5 to-transparent blur-3xl" />
          {/* Subtle Cyber Grid */}
          <div className="absolute inset-0 bg-grid-cyber opacity-70" />
        </div>

        {/* App Content */}
        <div className="relative z-10">{children}</div>
      </body>
    </html>
  );
}
