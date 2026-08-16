import { NextRequest, NextResponse } from "next/server";
import { getDiscoveryJobStatus } from "@/actions/leads.actions";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const jobId = request.nextUrl.searchParams.get("jobId");
  if (!jobId) {
    return NextResponse.json(
      { error: "jobId query param is required" },
      { status: 400 },
    );
  }

  const status = await getDiscoveryJobStatus(jobId);
  if (!status) {
    return NextResponse.json(
      { error: "Job not found" },
      { status: 404 },
    );
  }

  return NextResponse.json(status);
}
