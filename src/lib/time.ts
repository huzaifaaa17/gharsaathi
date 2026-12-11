/**
 * Time helpers for Pakistan time (Asia/Karachi, UTC+5, no daylight saving).
 * Pure module: safe in server, client and tests. Browsers may be in any time
 * zone, so form inputs are always read and written as Karachi wall-clock time.
 *
 * Pakistan has used a fixed UTC+5 offset with no daylight saving since 2009,
 * so conversions are plain arithmetic. This also keeps the helpers free of
 * "current time" reads, which Next.js Cache Components flags during prerender.
 */
const OFFSET_MS = 5 * 60 * 60 * 1000;

/** 0 = Sunday … 6 = Saturday, matching PostgreSQL extract(dow). */
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const LOCAL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_TIME = /^([01]\d|2[0-3]):([0-5]\d)(:00)?$/;

export const isLocalDateTime = (v: string) => LOCAL_DATETIME.test(v);
export const isLocalDate = (v: string) => LOCAL_DATE.test(v);
export const isLocalTime = (v: string) => LOCAL_TIME.test(v);

/** "2026-12-20T10:30" read as Karachi time → ISO instant. Throws on bad input. */
export function karachiLocalToIso(local: string): string {
  const m = LOCAL_DATETIME.exec(local);
  if (!m) throw new Error("Invalid date and time");
  const [, y, mo, d, h, mi] = m.map(Number);
  const wall = new Date(Date.UTC(y, mo - 1, d, h, mi));
  // Reject impossible dates such as 31 February (Date would roll them over).
  if (wall.getUTCFullYear() !== y || wall.getUTCMonth() !== mo - 1 || wall.getUTCDate() !== d || wall.getUTCHours() !== h) {
    throw new Error("Invalid date");
  }
  return new Date(wall.getTime() - OFFSET_MS).toISOString();
}

/** ISO instant → "YYYY-MM-DDTHH:mm" in Karachi time (for datetime-local inputs). */
export function isoToKarachiLocal(iso: string | Date): string {
  const z = new Date(new Date(iso).getTime() + OFFSET_MS);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${z.getUTCFullYear()}-${p(z.getUTCMonth() + 1)}-${p(z.getUTCDate())}T${p(z.getUTCHours())}:${p(z.getUTCMinutes())}`;
}

/** Today's calendar date in Karachi, "YYYY-MM-DD". */
export function karachiToday(now: Date = new Date()): string {
  return isoToKarachiLocal(now).slice(0, 10);
}

/** Adds whole days to a "YYYY-MM-DD" date. */
export function addDays(date: string, days: number): string {
  const m = LOCAL_DATE.exec(date);
  if (!m) throw new Error("Invalid date");
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return d.toISOString().slice(0, 10);
}

/** "09:00:00" → "9:00 AM". */
export function formatTime(t: string): string {
  const m = LOCAL_TIME.exec(t);
  if (!m) return t;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

/** Minutes → "1 h 30 min". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ") || "0 min";
}

/**
 * Earliest start a customer may pick: one hour from now, as a Karachi
 * "YYYY-MM-DDTHH:mm" value. Computed on the server (per request) and passed to
 * client forms so server and browser render the same `min` attribute.
 */
export function earliestBookableStart(now: number = Date.now()): string {
  return isoToKarachiLocal(new Date(now + 60 * 60_000));
}
