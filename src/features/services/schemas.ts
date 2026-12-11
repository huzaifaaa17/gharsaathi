import { z } from "zod";
import { ENGAGEMENT_TYPES, PRICING_UNITS, type EngagementType, type PricingUnit } from "./labels";

export type CategoryRules = {
  allowedEngagements: readonly EngagementType[];
  allowedPricing: readonly PricingUnit[];
};

const SESSION_UNITS: readonly PricingUnit[] = ["per_session", "fixed", "package"];
export const needsSessionLength = (u: PricingUnit) => SESSION_UNITS.includes(u);

const optionalInt = (min: number, max: number, label: string) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => (v === "" ? null : Number(v)))
    .pipe(
      z
        .number({ message: `Enter ${label}.` })
        .int(`${label[0]!.toUpperCase() + label.slice(1)} must be a whole number.`)
        .min(min, `At least ${min}.`)
        .max(max, `At most ${max}.`)
        .nullable(),
    );

/**
 * A provider's service and rate. The same shape rules are enforced by the
 * database (check constraints + category rules trigger); these give instant
 * feedback in the form.
 */
export const serviceSchema = z
  .object({
    id: z.string().uuid().optional(),
    categoryId: z.coerce.number().int().positive("Choose a service type."),
    title: z.string().transform((s) => s.trim().replace(/\s+/g, " ")).pipe(z.string().min(3, "Give the service a name.").max(100)),
    description: z.string().trim().max(1000, "At most 1,000 characters.").optional().default(""),
    engagementType: z.enum(ENGAGEMENT_TYPES),
    pricingUnit: z.enum(PRICING_UNITS),
    pricePkr: z.coerce.number({ message: "Enter a price." }).int("Whole rupees only.").min(1, "Enter a price.").max(10_000_000),
    sessionMinutes: optionalInt(15, 720, "the session length in minutes"),
    packageSessions: optionalInt(2, 50, "the number of sessions"),
  })
  .superRefine((v, ctx) => {
    if (v.engagementType === "one_time" && v.pricingUnit === "monthly") {
      ctx.addIssue({ code: "custom", path: ["pricingUnit"], message: "Monthly rates are for part-time, permanent or live-in work." });
    }
    if (v.engagementType !== "one_time" && v.pricingUnit !== "monthly") {
      ctx.addIssue({ code: "custom", path: ["pricingUnit"], message: "Long-term work is priced per month." });
    }
    if (needsSessionLength(v.pricingUnit) && v.sessionMinutes === null) {
      ctx.addIssue({ code: "custom", path: ["sessionMinutes"], message: "Enter how long each session or visit lasts." });
    }
    if (v.pricingUnit === "package") {
      if (v.packageSessions === null) {
        ctx.addIssue({ code: "custom", path: ["packageSessions"], message: "Enter how many sessions the package includes." });
      } else if (v.pricePkr < v.packageSessions) {
        ctx.addIssue({ code: "custom", path: ["pricePkr"], message: "The package price is too low." });
      }
    }
  })
  .transform((v) => ({
    ...v,
    sessionMinutes: needsSessionLength(v.pricingUnit) ? v.sessionMinutes : null,
    packageSessions: v.pricingUnit === "package" ? v.packageSessions : null,
  }));
export type ServiceInput = z.input<typeof serviceSchema>;

/** Checks a service against its category's allowed arrangements and prices. */
export function categoryProblem(rules: CategoryRules, engagement: EngagementType, unit: PricingUnit): string | null {
  if (!rules.allowedEngagements.includes(engagement)) return "This service is not offered as that kind of arrangement.";
  if (!rules.allowedPricing.includes(unit)) return "This service cannot be priced that way.";
  return null;
}
