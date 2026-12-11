import { BadgeCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { PublicCredential, Specialty } from "../queries";
import { CREDENTIAL_LABELS, QUALIFICATION_LEVEL_LABELS } from "../schemas";

/**
 * Customer-facing list of APPROVED credentials. The data comes from
 * get_provider_credentials, which already excludes pending/rejected/expired
 * items, registration numbers, documents and reviewer details.
 */
export function ApprovedCredentials({
  credentials,
  specialties,
  emptyText = "No verified professional credentials yet.",
}: {
  credentials: readonly PublicCredential[];
  specialties: readonly Specialty[];
  emptyText?: string;
}) {
  if (!credentials.length) return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  const names = new Map(specialties.map((s) => [s.slug, s.name]));

  return (
    <ul className="flex flex-col gap-3">
      {credentials.map((c, i) => (
        <li key={`${c.type}-${i}`} className="flex gap-3">
          <BadgeCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="flex flex-col gap-1">
            <p className="font-medium">
              {c.title}
              <span className="sr-only"> — verified by GharSaathi</span>
            </p>
            <p className="text-sm text-muted-foreground">
              {[
                CREDENTIAL_LABELS[c.type],
                c.qualificationLevel ? QUALIFICATION_LEVEL_LABELS[c.qualificationLevel] : null,
                c.institution,
                c.issuingBody ? `Registered with ${c.issuingBody}` : null,
                c.completedYear ? String(c.completedYear) : null,
                c.experienceYears !== null ? `${c.experienceYears} yrs experience` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {c.specialties.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {c.specialties.map((s) => (
                  <Badge key={s} variant="outline">
                    {names.get(s) ?? s}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
