import { Constants, type Enums } from "@/types/database";
import { formatPKR } from "@/lib/i18n/format";

export type PricingUnit = Enums<"pricing_unit">;
export type EngagementType = Enums<"engagement_type">;

export const PRICING_UNITS = Constants.public.Enums.pricing_unit;
export const ENGAGEMENT_TYPES = Constants.public.Enums.engagement_type;

export const PRICING_LABELS: Record<PricingUnit, string> = {
  hourly: "per hour",
  daily: "per day",
  monthly: "per month",
  per_session: "per session",
  fixed: "per visit",
  package: "per package",
};

export const PRICING_NAMES: Record<PricingUnit, string> = {
  hourly: "Hourly",
  daily: "Daily",
  monthly: "Monthly",
  per_session: "Per session",
  fixed: "Fixed price visit",
  package: "Package of sessions",
};

export const ENGAGEMENT_LABELS: Record<EngagementType, string> = {
  one_time: "Visits / appointments",
  part_time: "Part-time (monthly)",
  permanent: "Permanent (monthly)",
  live_in: "Live-in (monthly)",
};

/** Long-term arrangements are agreed as monthly employment, not booked by the hour. */
export const isEmployment = (e: EngagementType) => e !== "one_time";

/** "Rs 2,500 per session" / "Rs 12,000 for 5 sessions". */
export function formatRate(price: number, unit: PricingUnit, packageSessions?: number | null): string {
  if (unit === "package" && packageSessions) return `${formatPKR(price)} for ${packageSessions} sessions`;
  return `${formatPKR(price)} ${PRICING_LABELS[unit]}`;
}
