import "server-only";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import type { ReportReason, ReportStatus } from "./schemas";

export type MyReport = {
  id: string;
  reason: ReportReason;
  details: string;
  status: ReportStatus;
  bookingId: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Reports the user filed (RLS: reporter or admin). Admin notes are not shown. */
export async function getMyReports(): Promise<MyReport[]> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("reports")
    .select("id, reason, details, status, booking_id, created_at, updated_at")
    .eq("reporter_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);
  return (data ?? []).map((r) => ({
    id: r.id,
    reason: r.reason,
    details: r.details,
    status: r.status,
    bookingId: r.booking_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}
