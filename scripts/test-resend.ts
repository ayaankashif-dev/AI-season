/**
 * One-off Resend connectivity check — sends a single test email via the
 * `resend` SDK to confirm RESEND_API_KEY and FROM_EMAIL are wired correctly.
 * This does NOT touch the app's actual outreach-sending path (that already
 * exists separately at src/services/email/resend.ts, via a raw fetch call,
 * and is already wired into approveAndSendOutreach/followUp/meeting-notify —
 * this script is purely a standalone credentials check, per the request).
 *
 * Resend's test domain (onboarding@resend.dev) can only send to the email
 * address your Resend account is registered under — that's why this script
 * requires the destination explicitly rather than guessing it.
 *
 *   pnpm test:resend <your-resend-account-email>
 *   (or set RESEND_TEST_EMAIL in .env.local and just run `pnpm test:resend`)
 */

import { Resend } from "resend";

async function main() {
  const to = process.argv[2] || process.env.RESEND_TEST_EMAIL;
  if (!to) {
    console.error("Usage: pnpm test:resend <your-resend-account-email>");
    console.error("(or set RESEND_TEST_EMAIL in .env.local)");
    process.exitCode = 1;
    return;
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error("RESEND_API_KEY is not set in .env.local");
    process.exitCode = 1;
    return;
  }

  const from = process.env.FROM_EMAIL || "onboarding@resend.dev";
  const resend = new Resend(apiKey);

  console.log(`Sending test email from ${from} to ${to}...`);

  const result = await resend.emails.send({
    from,
    to,
    subject: "AgentHack - Resend Test",
    text: "This confirms the Resend integration for the NexaFlow project is working correctly.",
  });

  if (result.error) {
    console.error("FAILED:", JSON.stringify(result.error, null, 2));
    process.exitCode = 1;
    return;
  }

  console.log(`SUCCESS — email id: ${result.data.id}`);
}

main().finally(() => process.exit(process.exitCode ?? 0));
