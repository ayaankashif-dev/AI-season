import Link from "next/link";
import { redirect } from "next/navigation";
import { authMode, getAdminSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const session = await getAdminSession();
  if (session) redirect("/pipeline");

  const mode = authMode();

  return (
    <div className="grid min-h-screen place-items-center px-6">
      <div className="w-full max-w-sm rounded-lg border bg-card p-6 text-center">
        <div className="mx-auto grid h-10 w-10 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
          NF
        </div>
        <h1 className="mt-4 text-lg font-semibold">NexaFlow</h1>

        {mode === "locked" ? (
          <p className="mt-2 text-sm text-muted-foreground">
            Access is disabled. Set <code>ADMIN_MODE=true</code> in your
            environment, or configure Supabase Auth and sign in.
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            Sign in with the admin account to continue.
          </p>
        )}

        <Link
          href="/pipeline"
          className="mt-6 inline-flex h-9 w-full items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
        >
          Continue to pipeline
        </Link>
      </div>
    </div>
  );
}
