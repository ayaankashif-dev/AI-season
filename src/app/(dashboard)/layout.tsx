import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/auth";

const NAV = [
  { href: "/onboarding", label: "Knowledge Base" },
  { href: "/icp", label: "ICP" },
  { href: "/pipeline", label: "Pipeline" },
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
      <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur">
        <div className="flex h-14 items-center gap-6 px-6">
          <Link href="/pipeline" className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
              NF
            </span>
            <span className="text-sm font-semibold tracking-tight">
              NexaFlow
            </span>
          </Link>

          <nav className="flex items-center gap-1">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
            {session.via === "admin_mode" && (
              <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-medium text-amber-700 dark:text-amber-400">
                ADMIN_MODE
              </span>
            )}
            <span>{session.email}</span>
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>
    </div>
  );
}
