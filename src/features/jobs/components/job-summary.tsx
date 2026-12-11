import { MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatPKR } from "@/lib/i18n/format";
import { ENGAGEMENT_LABELS } from "@/features/services/labels";
import { EmploymentTermsList, type TermsView } from "@/features/bookings/components/employment-terms";
import type { JobTerms } from "../queries";

export function jobTermsView(t: JobTerms): TermsView {
  return {
    monthlySalaryPkr: t.monthlySalaryPkr,
    startDate: t.startDate,
    durationMonths: t.durationMonths,
    workingDays: t.workingDays,
    weeklyHoliday: t.weeklyHoliday,
    dailyStartTime: t.dailyStartTime,
    dailyEndTime: t.dailyEndTime,
    accommodationProvided: t.accommodationProvided,
    roomDetails: t.roomDetails,
    mealsProvided: t.mealsProvided,
    foodDetails: t.foodDetails,
    duties: t.responsibilities,
    liveIn: t.engagementType === "live_in",
  };
}

/** Title line of a job: type, salary and general location (never the address). */
export function JobHeading({ job, as: Tag = "h3", services }: { job: JobTerms; as?: "h2" | "h3"; services?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <Tag className="text-lg font-semibold">{job.title}</Tag>
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge variant="secondary">{ENGAGEMENT_LABELS[job.engagementType]}</Badge>
        <span className="font-medium text-foreground">{formatPKR(job.monthlySalaryPkr)} / month</span>
        <span className="flex items-center gap-1">
          <MapPin aria-hidden className="size-4" />
          {[job.areaName, job.cityName].filter(Boolean).join(", ")}
        </span>
      </div>
      {services && <p className="text-sm text-muted-foreground">{services}</p>}
    </div>
  );
}

export function JobTermsDetails({ job }: { job: JobTerms }) {
  return <EmploymentTermsList terms={jobTermsView(job)} />;
}
