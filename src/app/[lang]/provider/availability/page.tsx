import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { requireRole } from "@/lib/auth/session";
import { PROVIDER_ROLES } from "@/lib/auth/roles";
import { getMyAvailability, getMyTimeOff } from "@/features/availability/queries";
import { AddHoursForm, ClearWeeklyHoursButton, TimeOffForms, TimeOffList, WeeklyHours } from "@/features/availability/components/availability-editor";
import { AvailabilityCalendar } from "@/features/marketplace/components/availability-calendar";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "Availability" };

export default function ProviderAvailabilityPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <ProviderAvailabilityPageContent />
    </Suspense>
  );
}

async function ProviderAvailabilityPageContent() {
  const user = await requireRole(PROVIDER_ROLES);
  const [slots, timeOff] = await Promise.all([getMyAvailability(), getMyTimeOff()]);
  return (
    <>
      <PageHeader
        title="Availability"
        description="Customers can request times only inside your weekly hours. Time off and confirmed bookings block those times automatically."
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Weekly hours</CardTitle>
            <CardDescription>Pakistan time. Add several blocks for a day if you take a break. Use “Day off” for days you never work.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <WeeklyHours slots={slots} />
            <ClearWeeklyHoursButton disabled={slots.length === 0} />
            <AddHoursForm />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Time off</CardTitle>
            <CardDescription>Holidays or dates you cannot work: whole days or specific hours. Existing confirmed bookings are not cancelled automatically.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <TimeOffList items={timeOff} />
            <TimeOffForms />
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">What customers see</CardTitle>
          <CardDescription>The next two weeks. Booked times show as unavailable without any booking details.</CardDescription>
        </CardHeader>
        <CardContent>
          <AvailabilityCalendar providerId={user.id} weekly={slots.map((s) => ({ weekday: s.weekday, startTime: s.startTime, endTime: s.endTime }))} />
        </CardContent>
      </Card>
    </>
  );
}
