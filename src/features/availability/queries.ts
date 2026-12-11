import "server-only";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";

export type AvailabilitySlot = { id: string; weekday: number; startTime: string; endTime: string };
export type TimeOff = { id: string; startsAt: string; endsAt: string; reason: string | null };

export async function getMyAvailability(): Promise<AvailabilitySlot[]> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("availability")
    .select("id, weekday, start_time, end_time")
    .eq("provider_id", user.id)
    .order("weekday")
    .order("start_time");
  return (data ?? []).map((a) => ({ id: a.id, weekday: a.weekday, startTime: a.start_time, endTime: a.end_time }));
}

/** Upcoming and current time off (past entries are hidden). */
export async function getMyTimeOff(): Promise<TimeOff[]> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("time_off")
    .select("id, starts_at, ends_at, reason")
    .eq("provider_id", user.id)
    .gte("ends_at", new Date().toISOString())
    .order("starts_at");
  return (data ?? []).map((t) => ({ id: t.id, startsAt: t.starts_at, endsAt: t.ends_at, reason: t.reason }));
}
