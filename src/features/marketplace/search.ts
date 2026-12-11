import { isLocalDate, isLocalTime, karachiLocalToIso } from "@/lib/time";
import { PRICING_UNITS, type PricingUnit } from "@/features/services/labels";

export const SECTIONS = {
  "house-helpers": {
    key: "house_helper",
    title: "House Helpers",
    description: "Cooks, cleaners and laundry help: by the hour, day or month, including permanent and live-in.",
    services: ["cooking", "cleaning", "laundry", "elderly-assistance"],
  },
  nurses: {
    key: "nurse",
    title: "Nurses",
    description: "Home nursing visits and hourly, daily or monthly care from nurses whose qualifications and registration were checked.",
    services: ["nursing", "elderly-assistance"],
  },
  physiotherapists: {
    key: "physiotherapist",
    title: "Physiotherapists",
    description: "Home physiotherapy sessions, rehabilitation packages and follow-ups from physiotherapists with checked qualifications.",
    services: ["physiotherapy"],
  },
  "elderly-care": {
    key: "elderly_care",
    title: "Elderly Care",
    description: "Companions, carers and nurses experienced in caring for elderly family members.",
    services: ["elderly-assistance", "nursing", "physiotherapy"],
  },
} as const;

export type SectionSlug = keyof typeof SECTIONS;
export const SECTION_SLUGS = Object.keys(SECTIONS) as SectionSlug[];
export const isSectionSlug = (v: string): v is SectionSlug => v in SECTIONS;

export const SORTS = { rating: "Best rated", price: "Lowest price", experience: "Most experienced" } as const;
export const PAGE_SIZE = 12;

type Raw = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

const int = (v: string, min: number, max: number) => {
  if (!/^\d+$/.test(v)) return undefined;
  const n = Number(v);
  return n >= min && n <= max ? n : undefined;
};

/** Normalised filters (what the form shows) from the URL. Invalid values are dropped. */
export function parseFilters(raw: Raw) {
  const unit = one(raw.unit);
  const sort = one(raw.sort);
  const date = one(raw.date);
  const time = one(raw.time);
  return {
    city: int(one(raw.city), 1, 32767),
    area: one(raw.area).slice(0, 80) || undefined,
    service: /^[a-z-]{2,40}$/.test(one(raw.service)) ? one(raw.service) : undefined,
    unit: (PRICING_UNITS as readonly string[]).includes(unit) ? (unit as PricingUnit) : undefined,
    min: int(one(raw.min), 0, 10_000_000),
    max: int(one(raw.max), 0, 10_000_000),
    exp: int(one(raw.exp), 0, 60),
    police: one(raw.police) === "1",
    qualified: one(raw.qualified) === "1",
    rating: int(one(raw.rating), 1, 5),
    date: isLocalDate(date) ? date : undefined,
    time: isLocalTime(time) ? time.slice(0, 5) : undefined,
    duration: int(one(raw.duration), 15, 1440) ?? 60,
    liveIn: one(raw.livein) === "1",
    permanent: one(raw.permanent) === "1",
    sort: (sort in SORTS ? sort : "rating") as keyof typeof SORTS,
    page: int(one(raw.page), 1, 500) ?? 1,
  };
}
export type Filters = ReturnType<typeof parseFilters>;

/** Arguments for the search_providers RPC. */
export function toSearchArgs(section: SectionSlug | null, f: Filters) {
  let availableAt: string | undefined;
  if (f.date) {
    try {
      availableAt = karachiLocalToIso(`${f.date}T${f.time ?? "09:00"}`);
    } catch {
      availableAt = undefined;
    }
  }
  return {
    p_section: section ? SECTIONS[section].key : undefined,
    p_city_id: f.city,
    p_area: f.area,
    p_category_slug: f.service,
    p_pricing_unit: f.unit,
    p_min_price: f.min,
    p_max_price: f.max,
    p_min_experience: f.exp,
    p_police_verified: f.police || undefined,
    p_qualified: f.qualified || undefined,
    p_min_rating: f.rating,
    p_available_at: availableAt,
    p_duration_minutes: f.duration,
    p_live_in: f.liveIn || undefined,
    p_permanent: f.permanent || undefined,
    p_sort: f.sort,
    p_limit: PAGE_SIZE,
    p_offset: (f.page - 1) * PAGE_SIZE,
  };
}

/** Rebuilds a query string (for pagination links), dropping empty values. */
export function filtersToQuery(f: Filters, overrides: Partial<Record<keyof Filters, string | number | boolean | undefined>> = {}) {
  const merged = { ...f, ...overrides } as Record<string, unknown>;
  const map: Record<string, string> = { liveIn: "livein" };
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(merged)) {
    if (v === undefined || v === false || v === "" || (k === "page" && v === 1) || (k === "sort" && v === "rating") || (k === "duration" && v === 60)) continue;
    q.set(map[k] ?? k, v === true ? "1" : String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

