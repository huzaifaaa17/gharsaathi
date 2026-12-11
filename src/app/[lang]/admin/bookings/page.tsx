import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { Badge } from "@/components/ui/badge";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FilterBar, FilterField, Pagination } from "@/features/admin/components/admin-ui";
import { listBookings } from "@/features/admin/queries";
import { BOOKING_STATUSES, PAYMENT_STATUSES, parseBookingFilters } from "@/features/admin/schemas";
import { BOOKING_STATUS_LABELS, BOOKING_STATUS_VARIANT, PAYMENT_STATUS_LABELS } from "@/features/bookings/status";
import { ENGAGEMENT_LABELS } from "@/features/services/labels";
import { formatKarachi, formatPKR } from "@/lib/i18n/format";

export const metadata: Metadata = { title: "Bookings" };

export default function BookingsPage({ searchParams }: PageProps<"/[lang]/admin/bookings">) {
  return (
    <>
      <PageHeader title="Bookings" description="Appointments and employment agreements. Only the area is shown; exact home addresses stay private." />
      <Suspense fallback={<PageLoading />}>
        <Bookings searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Bookings({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = parseBookingFilters(await searchParams);
  const result = await listBookings(f);
  return (
    <>
      <FilterBar action="/admin/bookings">
        {f.user && <input type="hidden" name="user" value={f.user} />}
        <FilterField id="status" label="Status">
          <NativeSelect id="status" name="status" defaultValue={f.status ?? ""}>
            <NativeSelectOption value="">Any</NativeSelectOption>
            {BOOKING_STATUSES.map((s) => (
              <NativeSelectOption key={s} value={s}>
                {BOOKING_STATUS_LABELS[s]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </FilterField>
        <FilterField id="payment" label="Payment">
          <NativeSelect id="payment" name="payment" defaultValue={f.payment ?? ""}>
            <NativeSelectOption value="">Any</NativeSelectOption>
            {PAYMENT_STATUSES.map((s) => (
              <NativeSelectOption key={s} value={s}>
                {PAYMENT_STATUS_LABELS[s]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </FilterField>
        <FilterField id="kind" label="Type">
          <NativeSelect id="kind" name="kind" defaultValue={f.kind ?? ""}>
            <NativeSelectOption value="">Any</NativeSelectOption>
            <NativeSelectOption value="one_time">Visits / appointments</NativeSelectOption>
            <NativeSelectOption value="employment">Employment (part-time, permanent, live-in)</NativeSelectOption>
          </NativeSelect>
        </FilterField>
      </FilterBar>
      {f.user && <p className="text-sm text-muted-foreground">Showing bookings for one person only.</p>}
      {!result.rows.length ? (
        <p className="rounded-2xl border bg-card p-6 shadow-sm">No bookings match these filters.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Service</TableHead>
              <TableHead>Customer → provider</TableHead>
              <TableHead>Starts</TableHead>
              <TableHead>Total</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.map((b) => (
              <TableRow key={b.id}>
                <TableCell>
                  <Link href={`/admin/bookings/${b.id}`} className="font-medium underline-offset-4 hover:underline">
                    {b.category}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {ENGAGEMENT_LABELS[b.engagementType]} · {b.area}
                  </span>
                </TableCell>
                <TableCell className="text-sm">
                  {b.customerName} → {b.providerName}
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm">{formatKarachi(b.startsAt)}</TableCell>
                <TableCell className="whitespace-nowrap text-sm">{formatPKR(b.totalPricePkr)}</TableCell>
                <TableCell>
                  <span className="flex flex-col items-start gap-1">
                    <Badge variant={BOOKING_STATUS_VARIANT[b.status]}>{BOOKING_STATUS_LABELS[b.status]}</Badge>
                    {b.paymentStatus === "disputed" && <Badge variant="destructive">Disputed</Badge>}
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pagination
        basePath="/admin/bookings"
        page={result.page}
        pageCount={result.pageCount}
        total={result.total}
        params={{ status: f.status, payment: f.payment, kind: f.kind, user: f.user }}
      />
    </>
  );
}
