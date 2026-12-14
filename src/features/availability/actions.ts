"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/session";
import { PROVIDER_ROLES } from "@/lib/auth/roles";
import { dbFailure, failure, invalid, type ActionResult } from "@/lib/action-result";
import { WEEKDAYS } from "@/lib/time";
import {
  availabilitySlotSchema,
  daysOffSchema,
  overlapsExisting,
  timeOffSchema,
  weekdaySchema,
  type AvailabilitySlotInput,
  type DaysOffInput,
  type TimeOffInput,
} from "./schemas";

const refresh = () => {
  revalidatePath("/provider/availability");
  revalidatePath("/provider");
};

/** Adds the same working window to each chosen weekday (Pakistan time). */
export async function addAvailabilityAction(input: AvailabilitySlotInput): Promise<ActionResult> {
  const user = await requireRole(PROVIDER_ROLES);
  const parsed = availabilitySlotSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const { weekdays, startTime, endTime } = parsed.data;

  const supabase = await createClient();
  const { data: existing } = await supabase.from("availability").select("weekday, start_time, end_time").eq("provider_id", user.id);
  const slots = (existing ?? []).map((s) => ({ weekday: s.weekday, startTime: s.start_time, endTime: s.end_time }));
  const clash = weekdays.find((d) => overlapsExisting(slots, d, startTime, endTime));
  if (clash !== undefined) return failure(`This overlaps your existing hours on ${WEEKDAYS[clash]}. Remove or change those first.`);
  if (slots.length + weekdays.length > 28) return failure("You can have at most 28 weekly time windows.");

  const { error } = await supabase
    .from("availability")
    .insert([...new Set(weekdays)].map((weekday) => ({ provider_id: user.id, weekday, start_time: startTime, end_time: endTime })));
  if (error) return dbFailure(error, { "23P01": "This overlaps hours you already have on that day." });
  refresh();
  return { ok: true };
}

export async function deleteAvailabilityAction(slotId: string): Promise<ActionResult> {
  const user = await requireRole(PROVIDER_ROLES);
  const supabase = await createClient();
  const { error, count } = await supabase.from("availability").delete({ count: "exact" }).eq("id", slotId).eq("provider_id", user.id);
  if (error) return dbFailure(error);
  if (!count) return failure("Time window not found.");
  refresh();
  return { ok: true };
}

/** Makes a weekday a regular day off by removing all of its weekly hours. */
export async function setWeeklyDayOffAction(weekday: number): Promise<ActionResult> {
  const user = await requireRole(PROVIDER_ROLES);
  const parsed = weekdaySchema.safeParse(weekday);
  if (!parsed.success) return failure("Choose a valid day.");
  const supabase = await createClient();
  const { error } = await supabase.from("availability").delete().eq("provider_id", user.id).eq("weekday", parsed.data);
  if (error) return dbFailure(error);
  refresh();
  return { ok: true };
}

/** Clears the whole weekly schedule so the provider can start again. */
export async function clearWeeklyHoursAction(): Promise<ActionResult> {
  const user = await requireRole(PROVIDER_ROLES);
  const supabase = await createClient();
  const { error } = await supabase.from("availability").delete().eq("provider_id", user.id);
  if (error) return dbFailure(error);
  refresh();
  return { ok: true };
}

/**
 * Time off blocks NEW requests (the booking functions check it). Bookings that
 * are already confirmed stay; the provider should cancel or reschedule them.
 */
export async function addTimeOffAction(input: TimeOffInput): Promise<ActionResult<{ affected: number }>> {
  const user = await requireRole(PROVIDER_ROLES);
  const parsed = timeOffSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  return insertTimeOff(user.id, parsed.data);
}

/** Whole days off (from midnight on the first day to midnight after the last). */
export async function addDaysOffAction(input: DaysOffInput): Promise<ActionResult<{ affected: number }>> {
  const user = await requireRole(PROVIDER_ROLES);
  const parsed = daysOffSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  return insertTimeOff(user.id, parsed.data);
}

/** Inserts time off for the signed-in provider (RLS: owner insert) and counts confirmed visits it overlaps. */
async function insertTimeOff(
  userId: string,
  d: { startsAt: string; endsAt: string; reason: string },
): Promise<ActionResult<{ affected: number }>> {
  if (new Date(d.endsAt) <= new Date()) return failure("Time off must end in the future.");

  const supabase = await createClient();
  const { error } = await supabase
    .from("time_off")
    .insert({ provider_id: userId, starts_at: d.startsAt, ends_at: d.endsAt, reason: d.reason || null });
  if (error) return dbFailure(error, { "23P01": "This overlaps time off you already added." });

  const { count } = await supabase
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("provider_id", userId)
    .eq("status", "confirmed")
    .eq("engagement_type", "one_time")
    .lt("starts_at", d.endsAt)
    .gt("ends_at", d.startsAt);
  refresh();
  return { ok: true, data: { affected: count ?? 0 } };
}

export async function deleteTimeOffAction(id: string): Promise<ActionResult> {
  const user = await requireRole(PROVIDER_ROLES);
  const supabase = await createClient();
  const { error, count } = await supabase.from("time_off").delete({ count: "exact" }).eq("id", id).eq("provider_id", user.id);
  if (error) return dbFailure(error);
  if (!count) return failure("Time off not found.");
  refresh();
  return { ok: true };
}
