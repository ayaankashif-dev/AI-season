import { getActiveCompany } from "@/actions/knowledge.actions";
import { getIcps } from "@/actions/icp.actions";
import { IcpForm } from "@/components/icp/IcpForm";

export const dynamic = "force-dynamic";

export default async function IcpPage() {
  const company = await getActiveCompany();

  if (!company) {
    return (
      <div className="px-6 py-6">
        <h1 className="text-xl font-semibold tracking-tight">
          Ideal Customer Profile
        </h1>
        <div className="mt-6 rounded-lg border border-dashed p-8 text-sm text-muted-foreground">
          <p>No company found. Please complete onboarding first to set up your knowledge base.</p>
          <a href="/onboarding" className="mt-3 inline-block text-primary underline">
            Go to Onboarding →
          </a>
        </div>
      </div>
    );
  }

  const existingIcps = await getIcps(company.id);

  return (
    <div className="px-6 py-6">
      <h1 className="text-xl font-semibold tracking-tight">
        Ideal Customer Profile
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Define who your ideal customers are, then discover matching leads.
      </p>

      <div className="mt-6 max-w-2xl">
        <IcpForm companyId={company.id} existingIcps={existingIcps} />
      </div>
    </div>
  );
}
