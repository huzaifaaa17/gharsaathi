import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Ban, FileWarning } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { formatKarachi } from "@/lib/i18n/format";
import { getMyReports } from "@/features/reports/queries";
import { REPORT_REASON_LABELS, REPORT_STATUS_LABELS } from "@/features/reports/schemas";
import { getMyBlocks } from "@/features/safety/queries";
import { BlockUserButton } from "@/features/safety/components/safety-actions";
import { SafetyNotice } from "@/features/safety/components/emergency-contacts";

export const metadata: Metadata = { title: "Safety & reports" };

export default function AccountSafetyPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-6 sm:py-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl sm:text-3xl font-bold text-primary md:text-4xl">Safety & reports</h1>
        <p className="text-lg text-muted-foreground">
          Reports and complaints you sent to GharSaathi, and people you blocked. Read our{" "}
          <Link href="/safety">safety guidelines</Link>.
        </p>
      </header>
      <SafetyNotice />
      <Suspense fallback={<PageLoading variant="list" />}>
        <Content />
      </Suspense>
    </div>
  );
}

async function Content() {
  const [reports, blocks] = await Promise.all([getMyReports(), getMyBlocks()]);
  return (
    <>
      <section aria-labelledby="reports-title" className="flex flex-col gap-4">
        <h2 id="reports-title" className="text-2xl font-bold">
          My reports & complaints
        </h2>
        {reports.length === 0 ? (
          <EmptyState icon={FileWarning} title="No reports">
            To report a problem, use “Report” on a booking, profile, message or review. Our team reviews every report.
          </EmptyState>
        ) : (
          <ul className="flex flex-col gap-3">
            {reports.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 rounded-2xl border bg-card p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">{REPORT_REASON_LABELS[r.reason]}</p>
                  <Badge variant={r.status === "resolved" ? "success" : r.status === "dismissed" ? "outline" : "secondary"}>{REPORT_STATUS_LABELS[r.status]}</Badge>
                </div>
                <p>{r.details}</p>
                <p className="text-sm text-muted-foreground">
                  Filed {formatKarachi(r.createdAt, "d MMM yyyy")}
                  {r.updatedAt !== r.createdAt ? ` · updated ${formatKarachi(r.updatedAt, "d MMM yyyy")}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="blocks-title" className="flex flex-col gap-4">
        <h2 id="blocks-title" className="text-2xl font-bold">
          Blocked people
        </h2>
        <p className="text-muted-foreground">You and these people cannot message, book or hire each other. They are not told that you blocked them.</p>
        {blocks.length === 0 ? (
          <EmptyState icon={Ban} title="You have not blocked anyone" />
        ) : (
          <ul className="flex flex-col gap-3">
            {blocks.map((b) => (
              <li key={b.userId} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-5 shadow-sm">
                <div>
                  <p className="font-semibold">{b.name}</p>
                  <p className="text-sm text-muted-foreground">Blocked {formatKarachi(b.blockedAt, "d MMM yyyy")}</p>
                </div>
                <BlockUserButton userId={b.userId} name={b.name} blocked />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
