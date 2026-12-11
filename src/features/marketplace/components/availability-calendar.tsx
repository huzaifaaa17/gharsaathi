"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatKarachi } from "@/lib/i18n/format";
import { WEEKDAYS_SHORT, addDays, formatTime, karachiLocalToIso, karachiToday } from "@/lib/time";

type Weekly = { weekday: number; startTime: string; endTime: string };
type Busy = { start: number; end: number };

const DAYS = 14;

/**
 * Next two weeks of working hours with booked times struck out. Booked times
 * come from get_provider_busy_periods (times only, no booking details) and
 * refresh live when the provider's public calendar signal changes.
 */
export function AvailabilityCalendar({ providerId, weekly }: { providerId: string; weekly: readonly Weekly[] }) {
  const [busy, setBusy] = useState<Busy[] | null>(null);
  const [live, setLive] = useState(false);
  const today = karachiToday();

  const load = useCallback(async () => {
    const supabase = createClient();
    const from = new Date().toISOString();
    const to = karachiLocalToIso(`${addDays(today, DAYS)}T00:00`);
    const { data } = await supabase.rpc("get_provider_busy_periods", { p_provider_id: providerId, p_from: from, p_to: to });
    setBusy((data ?? []).map((b) => ({ start: new Date(b.starts_at).getTime(), end: new Date(b.ends_at).getTime() })));
  }, [providerId, today]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`calendar:${providerId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "provider_calendar_signals", filter: `provider_id=eq.${providerId}` }, () => {
        void load();
      })
      // Load once the channel settles (subscribed or failed), so no change is missed in between.
      .subscribe((status) => {
        setLive(status === "SUBSCRIBED");
        void load();
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [load, providerId]);

  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i));

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {busy === null ? "Loading availability…" : live ? "Updates live." : "Pakistan time."}
      </p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {days.map((day) => {
          const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
          const hours = weekly.filter((w) => w.weekday === dow);
          const dayStart = new Date(karachiLocalToIso(`${day}T00:00`)).getTime();
          const dayEnd = new Date(karachiLocalToIso(`${addDays(day, 1)}T00:00`)).getTime();
          const booked = (busy ?? []).filter((b) => b.start < dayEnd && b.end > dayStart);
          return (
            <li key={day} className="rounded-lg border p-2 text-sm">
              <p className="font-medium">
                {WEEKDAYS_SHORT[dow]} {formatKarachi(dayStart, "d MMM")}
              </p>
              {hours.length === 0 ? (
                <p className="text-muted-foreground">Not working</p>
              ) : (
                <p>{hours.map((h) => `${formatTime(h.startTime)}–${formatTime(h.endTime)}`).join(", ")}</p>
              )}
              {booked.length > 0 && (
                <p className="text-muted-foreground">
                  Booked:{" "}
                  {booked
                    .map((b) => {
                      const s = Math.max(b.start, dayStart);
                      const e = Math.min(b.end, dayEnd);
                      return e === dayEnd && s === dayStart ? "all day" : `${formatKarachi(s, "h:mm a")}–${formatKarachi(e, "h:mm a")}`;
                    })
                    .join(", ")}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
