import "server-only";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { listMyBookings, type BookingSummary } from "./queries";

export type MyReview = { id: string; bookingId: string; rating: number; comment: string | null; createdAt: string; hidden: boolean; reply: string | null; repliedAt: string | null };

/** Reviews the customer wrote, and completed bookings still waiting for one (RLS: own rows). */
export async function getMyReviewState(): Promise<{ written: (MyReview & { booking: BookingSummary | undefined })[]; toReview: BookingSummary[] }> {
  const user = await requireUser();
  const supabase = await createClient();
  const [{ data }, past] = await Promise.all([
    supabase
      .from("reviews")
      .select("id, booking_id, rating, comment, created_at, is_hidden, provider_reply, provider_replied_at")
      .eq("customer_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100),
    listMyBookings("customer", "past"),
  ]);
  const reviewed = new Set((data ?? []).map((r) => r.booking_id));
  const byId = new Map(past.map((b) => [b.id, b]));
  return {
    written: (data ?? []).map((r) => ({
      id: r.id,
      bookingId: r.booking_id,
      rating: r.rating,
      comment: r.comment,
      createdAt: r.created_at,
      hidden: r.is_hidden,
      reply: r.provider_reply,
      repliedAt: r.provider_replied_at,
      booking: byId.get(r.booking_id),
    })),
    toReview: past.filter((b) => b.status === "completed" && !reviewed.has(b.id)),
  };
}

export type ProviderReview = {
  id: string;
  rating: number;
  comment: string | null;
  createdAt: string;
  hidden: boolean;
  reply: string | null;
  repliedAt: string | null;
};

/** Reviews about the signed-in provider (RLS: participants read). Reviewer identity is not selected. */
export async function getReviewsAboutMe(): Promise<ProviderReview[]> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("reviews")
    .select("id, rating, comment, created_at, is_hidden, provider_reply, provider_replied_at")
    .eq("provider_id", user.id)
    .order("created_at", { ascending: false })
    .limit(200);
  return (data ?? []).map((r) => ({
    id: r.id,
    rating: r.rating,
    comment: r.comment,
    createdAt: r.created_at,
    hidden: r.is_hidden,
    reply: r.provider_reply,
    repliedAt: r.provider_replied_at,
  }));
}
