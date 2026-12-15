import { Badge } from "@/components/ui/badge";
import { ACCOUNT_STATUS_LABELS, type AccountStatus } from "@/lib/account-status";

/** "Suspended account" / "Deleted account" label next to a person's name. Renders nothing for active accounts. */
export function AccountStatusBadge({ status, className }: { status: AccountStatus; className?: string }) {
  if (status === "active") return null;
  return (
    <Badge variant={status === "suspended" ? "destructive" : "outline"} className={className} data-account-status={status}>
      {ACCOUNT_STATUS_LABELS[status]}
    </Badge>
  );
}
