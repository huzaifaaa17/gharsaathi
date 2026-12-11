import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { ENGAGEMENT_LABELS, PRICING_LABELS } from "@/features/services/labels";
import { formatPKR } from "@/lib/i18n/format";
import { formatKarachi } from "@/lib/i18n/format";
import { setServiceDisabledAction } from "../actions";
import type { AdminServiceRow } from "../queries";
import { ReasonForm } from "./reason-form";

/** Provider services with an admin disable / re-enable control per row. */
export function ServiceTable({ rows, showProvider = true }: { rows: AdminServiceRow[]; showProvider?: boolean }) {
  return (
    <ul className="flex flex-col divide-y rounded-xl border">
      {rows.map((s) => (
        <li key={s.id} className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 flex-col">
              <span className="font-medium">{s.title}</span>
              <span className="text-sm text-muted-foreground">
                {s.category} · {ENGAGEMENT_LABELS[s.engagementType]} · {formatPKR(s.pricePkr)} {PRICING_LABELS[s.pricingUnit]}
              </span>
              {showProvider && (
                <Link href={`/admin/users/${s.providerId}`} className="text-sm underline underline-offset-4">
                  {s.providerName}
                </Link>
              )}
            </div>
            {s.disabledAt ? (
              <Badge variant="destructive">Disabled by admin</Badge>
            ) : s.isActive ? (
              <Badge>Active</Badge>
            ) : (
              <Badge variant="outline">Inactive</Badge>
            )}
          </div>
          {s.disabledAt && (
            <p className="text-sm text-muted-foreground">
              Disabled {formatKarachi(s.disabledAt)}: {s.disabledReason}
            </p>
          )}
          <details>
            <summary className="cursor-pointer text-sm font-medium">{s.disabledAt ? "Re-enable" : "Disable this service"}</summary>
            <div className="mt-3">
              {s.disabledAt ? (
                <ReasonForm
                  action={setServiceDisabledAction.bind(null, s.id, false)}
                  submitLabel="Allow the provider to offer it again"
                  success="Service re-enabled. The provider can switch it back on."
                />
              ) : (
                <ReasonForm
                  action={setServiceDisabledAction.bind(null, s.id, true)}
                  submitLabel="Disable service"
                  variant="destructive"
                  success="Service disabled."
                  description="Takes the service out of search and stops new bookings. The provider is told the reason."
                />
              )}
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}
