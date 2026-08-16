import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NexaFlow — Autonomous Sales Agent",
  description:
    "Autonomous AI sales agent: RAG-grounded lead discovery, qualification, outreach, and meeting booking.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
