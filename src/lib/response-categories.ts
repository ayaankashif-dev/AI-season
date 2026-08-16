import type { ResponseCategory } from "@/services/db/schema";

/** Mirrors the mapping in actions/responses.actions.ts — categories that don't move the pipeline stage. */
const REVIEW_REQUIRED_CATEGORIES: ResponseCategory[] = [
  "question",
  "pricing_objection",
  "technical_objection",
  "not_now",
  "wrong_person_referral",
  "other",
];

export function needsAdminReview(category: ResponseCategory): boolean {
  return REVIEW_REQUIRED_CATEGORIES.includes(category);
}

export const CATEGORY_LABELS: Record<ResponseCategory, string> = {
  positive_interested: "Positive / Interested",
  meeting_requested: "Meeting Requested",
  question: "Question",
  pricing_objection: "Pricing Objection",
  technical_objection: "Technical Objection",
  not_interested: "Not Interested",
  not_now: "Not Now",
  wrong_person_referral: "Wrong Person / Referral",
  other: "Other",
};
