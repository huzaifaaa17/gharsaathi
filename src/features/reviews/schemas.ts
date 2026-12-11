import { z } from "zod";

export const replySchema = z.object({
  reviewId: z.string().uuid(),
  reply: z.string().trim().max(1000, "Keep your reply under 1000 characters."),
});
export type ReplyInput = z.input<typeof replySchema>;

/** Admin moderation filters for /admin/reviews. */
export const REVIEW_FILTERS = ["all", "reported", "hidden", "low"] as const;
export type ReviewFilter = (typeof REVIEW_FILTERS)[number];
export const REVIEW_FILTER_LABELS: Record<ReviewFilter, string> = {
  all: "All",
  reported: "Reported",
  hidden: "Hidden",
  low: "1–2 stars",
};
export function parseReviewFilter(v: unknown): ReviewFilter {
  return (REVIEW_FILTERS as readonly unknown[]).includes(v) ? (v as ReviewFilter) : "all";
}
