import { formatPKR } from "@/lib/i18n/format";
import { WEEKDAYS, formatTime } from "@/lib/time";

export type TermsView = {
  monthlySalaryPkr: number;
  startDate: string;
  endDate?: string | null;
  durationMonths?: number | null;
  workingDays: readonly number[];
  weeklyHoliday: number | null;
  dailyStartTime: string | null;
  dailyEndTime: string | null;
  accommodationProvided: boolean;
  roomDetails: string | null;
  mealsProvided: boolean;
  foodDetails: string | null;
  duties: string;
  trialPeriodDays?: number;
  noticePeriodDays?: number;
  annualLeaveDays?: number;
  liveIn: boolean;
};

const days = (list: readonly number[]) =>
  [1, 2, 3, 4, 5, 6, 0].filter((d) => list.includes(d)).map((d) => WEEKDAYS[d]).join(", ");

/** The agreed (or offered) terms of a permanent / live-in arrangement. */
export function EmploymentTermsList({ terms }: { terms: TermsView }) {
  const rows: [string, string][] = [
    ["Monthly salary", formatPKR(terms.monthlySalaryPkr)],
    ["Start date", terms.startDate],
    [
      "Duration",
      terms.endDate ? `Until ${terms.endDate}` : terms.durationMonths ? `${terms.durationMonths} months` : "Ongoing (no end date)",
    ],
    ["Working days", days(terms.workingDays)],
    ["Weekly holiday", terms.weeklyHoliday === null ? "Not set" : WEEKDAYS[terms.weeklyHoliday]],
    [
      "Working hours",
      terms.dailyStartTime && terms.dailyEndTime
        ? `${formatTime(terms.dailyStartTime)} – ${formatTime(terms.dailyEndTime)}`
        : terms.liveIn
          ? "Live-in (hours as agreed)"
          : "Not set",
    ],
    ["Accommodation", terms.accommodationProvided ? (terms.roomDetails ?? "Provided") : "Not provided"],
    ["Food", terms.mealsProvided ? (terms.foodDetails ?? "Provided") : "Not provided"],
  ];
  if (terms.trialPeriodDays !== undefined) rows.push(["Trial period", terms.trialPeriodDays ? `${terms.trialPeriodDays} days` : "None"]);
  if (terms.noticePeriodDays !== undefined) rows.push(["Notice period", `${terms.noticePeriodDays} days`]);
  if (terms.annualLeaveDays !== undefined) rows.push(["Annual leave", `${terms.annualLeaveDays} days`]);

  return (
    <div className="flex flex-col gap-3">
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[10rem_1fr]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-sm text-muted-foreground">{k}</dt>
            <dd className="text-sm font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      <div>
        <p className="text-sm text-muted-foreground">Responsibilities</p>
        <p className="whitespace-pre-line text-sm">{terms.duties}</p>
      </div>
    </div>
  );
}
