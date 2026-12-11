"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { CheckboxRow, FormError } from "@/components/shared/form-field";
import { formatPKR } from "@/lib/i18n/format";
import { WEEKDAYS, addDays, formatDuration, karachiToday } from "@/lib/time";
import { formatRate, isEmployment, type EngagementType, type PricingUnit } from "@/features/services/labels";
import { requestBookingAction, requestEmploymentAction, requestPackageAction } from "../actions";

export type BookableService = {
  id: string;
  title: string;
  categoryName: string;
  engagementType: EngagementType;
  pricingUnit: PricingUnit;
  pricePkr: number;
  sessionMinutes: number | null;
  packageSessions: number | null;
};

export type Viewer =
  | { kind: "guest" }
  | { kind: "not_customer" }
  | { kind: "self" }
  | { kind: "unverified" }
  | { kind: "customer"; addresses: { id: string; label: string; areaName: string; cityName: string }[] };

const QUANTITY_LABEL: Partial<Record<PricingUnit, string>> = { hourly: "Hours", daily: "Days", per_session: "Sessions" };

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

/**
 * Booking request form on a provider's public page. Only identity-verified
 * customers can send requests (enforced again by the database); everyone
 * else is told what to do first.
 */
/**
 * `minStart` is the earliest bookable start ("YYYY-MM-DDTHH:mm", Karachi time),
 * computed once on the server so server and browser render the same value.
 */
export function BookingRequestPanel({
  providerName,
  services,
  viewer,
  minStart,
}: {
  providerName: string;
  services: readonly BookableService[];
  viewer: Viewer;
  minStart: string;
}) {
  if (viewer.kind === "guest") {
    return (
      <Alert>
        <AlertTitle>Sign in to book</AlertTitle>
        <AlertDescription className="flex flex-col gap-2">
          <p>Create a free customer account and verify your identity to send booking requests.</p>
          <div className="flex gap-2">
            <Link href="/login" className={buttonVariants()}>
              Log in
            </Link>
            <Link href="/signup" className={buttonVariants({ variant: "outline" })}>
              Sign up
            </Link>
          </div>
        </AlertDescription>
      </Alert>
    );
  }
  if (viewer.kind === "self") return <p className="text-sm text-muted-foreground">This is how customers see your profile.</p>;
  if (viewer.kind === "not_customer") {
    return (
      <Alert>
        <AlertTitle>Customer account needed</AlertTitle>
        <AlertDescription>
          Add the customer role from your <Link href="/account" className="underline">account page</Link> to book services.
        </AlertDescription>
      </Alert>
    );
  }
  if (viewer.kind === "unverified") {
    return (
      <Alert>
        <AlertTitle>Verify your identity to book</AlertTitle>
        <AlertDescription className="flex flex-col gap-2">
          <p>For everyone&apos;s safety, only customers whose CNIC has been checked can send booking requests.</p>
          <Link href="/account/verification" className={buttonVariants({ className: "w-fit" })}>
            Verify my identity
          </Link>
        </AlertDescription>
      </Alert>
    );
  }
  if (!viewer.addresses.length) {
    return (
      <Alert>
        <AlertTitle>Add an address first</AlertTitle>
        <AlertDescription>
          Add the address where you need help on your <Link href="/customer/profile" className="underline">profile page</Link>.
        </AlertDescription>
      </Alert>
    );
  }
  if (!services.length) return <p className="text-sm text-muted-foreground">{providerName} has no bookable services right now.</p>;
  return <RequestForm services={services} addresses={viewer.addresses} providerName={providerName} minWhen={minStart} />;
}

function RequestForm({
  services,
  addresses,
  providerName,
  minWhen,
}: {
  services: readonly BookableService[];
  addresses: { id: string; label: string; areaName: string; cityName: string }[];
  providerName: string;
  minWhen: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [serviceId, setServiceId] = useState(services[0]!.id);
  const [addressId, setAddressId] = useState(addresses[0]!.id);
  const [note, setNote] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [sessions, setSessions] = useState<string[]>([]);
  // Employment
  const tomorrow = addDays(karachiToday(), 1);
  const [startDate, setStartDate] = useState(addDays(karachiToday(), 7));
  const [endDate, setEndDate] = useState("");
  const [workingDays, setWorkingDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [holiday, setHoliday] = useState("0");
  const [dayStart, setDayStart] = useState("09:00");
  const [dayEnd, setDayEnd] = useState("17:00");
  const [accommodation, setAccommodation] = useState(false);
  const [roomDetails, setRoomDetails] = useState("");
  const [meals, setMeals] = useState(true);
  const [foodDetails, setFoodDetails] = useState("");
  const [duties, setDuties] = useState("");
  const [trial, setTrial] = useState("7");
  const [notice, setNotice] = useState("15");
  const [leave, setLeave] = useState("0");

  const service = services.find((s) => s.id === serviceId)!;
  const employment = isEmployment(service.engagementType);
  const liveIn = service.engagementType === "live_in";
  const isPackage = service.pricingUnit === "package";
  const sessionInputs = isPackage ? Array.from({ length: service.packageSessions ?? 2 }, (_, i) => sessions[i] ?? "") : [];
  const estimate = useMemo(() => {
    const q = Number(quantity);
    if (employment || isPackage || !Number.isFinite(q) || q <= 0) return null;
    return Math.round(service.pricePkr * (service.pricingUnit === "fixed" ? 1 : q));
  }, [employment, isPackage, quantity, service]);

  const done = (message: string, href: string) => {
    toast.success(message);
    router.push(href);
  };

  const submit = () => {
    setError(null);
    start(async () => {
      if (employment) {
        const r = await requestEmploymentAction({
          serviceId,
          liveIn,
          startDate,
          endDate,
          workingDays,
          weeklyHoliday: holiday,
          dailyStartTime: liveIn ? "" : dayStart,
          dailyEndTime: liveIn ? "" : dayEnd,
          accommodation: liveIn ? true : accommodation,
          roomDetails,
          meals,
          foodDetails,
          duties,
          trialPeriodDays: trial,
          noticePeriodDays: notice,
          annualLeaveDays: leave,
          addressId,
          note,
        });
        if (!r.ok) return setError(Object.values(r.fieldErrors ?? {}).flat()[0] ?? r.error);
        return done("Request sent. The provider has 72 hours to answer.", `/customer/bookings/${r.data!.id}`);
      }
      if (isPackage) {
        const r = await requestPackageAction({ serviceId, sessionStarts: sessionInputs, addressId, note });
        if (!r.ok) return setError(Object.values(r.fieldErrors ?? {}).flat()[0] ?? r.error);
        return done("Package request sent.", "/customer/bookings");
      }
      const r = await requestBookingAction({
        serviceId,
        startsAt,
        quantity: service.pricingUnit === "fixed" ? "1" : quantity,
        addressId,
        note,
      });
      if (!r.ok) return setError(Object.values(r.fieldErrors ?? {}).flat()[0] ?? r.error);
      done("Request sent. You will be notified when the provider answers.", `/customer/bookings/${r.data!.id}`);
    });
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      noValidate
    >
      <div aria-live="polite">
        <FormError message={error} />
      </div>
      <Field id="req-service" label="Service">
        <NativeSelect id="req-service" className="w-full" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
          {services.map((s) => (
            <NativeSelectOption key={s.id} value={s.id}>
              {s.title} · {formatRate(s.pricePkr, s.pricingUnit, s.packageSessions)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>

      {!employment && !isPackage && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="req-start" label="Date and start time" hint="Pakistan time.">
            <Input id="req-start" type="datetime-local" min={minWhen} value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
          </Field>
          {service.pricingUnit !== "fixed" ? (
            <Field
              id="req-qty"
              label={QUANTITY_LABEL[service.pricingUnit] ?? "Quantity"}
              hint={service.pricingUnit === "per_session" && service.sessionMinutes ? `${formatDuration(service.sessionMinutes)} each, back to back.` : undefined}
            >
              <Input
                id="req-qty"
                type="number"
                inputMode="decimal"
                min={1}
                step={service.pricingUnit === "hourly" ? 0.5 : 1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </Field>
          ) : (
            <p className="self-end text-sm text-muted-foreground">One visit of {formatDuration(service.sessionMinutes ?? 60)}.</p>
          )}
        </div>
      )}

      {isPackage && (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-medium">
            Choose a time for each of the {service.packageSessions} sessions ({formatDuration(service.sessionMinutes ?? 60)} each)
          </legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {sessionInputs.map((v, i) => (
              <Field key={i} id={`req-session-${i}`} label={`Session ${i + 1}`}>
                <Input
                  id={`req-session-${i}`}
                  type="datetime-local"
                  min={minWhen}
                  value={v}
                  onChange={(e) => {
                    const next = [...sessionInputs];
                    next[i] = e.target.value;
                    setSessions(next);
                  }}
                />
              </Field>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">The provider accepts or declines the whole package. Sessions must be within 120 days.</p>
        </fieldset>
      )}

      {employment && (
        <fieldset className="flex flex-col gap-4">
          <legend className="mb-1 text-sm font-medium">Employment terms (monthly salary {formatPKR(service.pricePkr)})</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="emp-start" label="Start date">
              <Input id="emp-start" type="date" min={tomorrow} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </Field>
            <Field id="emp-end" label="End date (optional)" hint="Leave empty for an ongoing job.">
              <Input id="emp-end" type="date" min={startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </Field>
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Working days</legend>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <label key={d} className="flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm has-checked:border-primary has-checked:bg-primary/10">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={workingDays.includes(d)}
                    onChange={(e) => setWorkingDays((prev) => (e.target.checked ? [...prev, d] : prev.filter((x) => x !== d)))}
                  />
                  {WEEKDAYS[d]}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="emp-holiday" label="Weekly holiday">
              <NativeSelect id="emp-holiday" className="w-full" value={holiday} onChange={(e) => setHoliday(e.target.value)}>
                <NativeSelectOption value="">None</NativeSelectOption>
                {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                  <NativeSelectOption key={d} value={d}>
                    {WEEKDAYS[d]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            {!liveIn && (
              <>
                <Field id="emp-from" label="Daily start">
                  <Input id="emp-from" type="time" step={900} value={dayStart} onChange={(e) => setDayStart(e.target.value)} />
                </Field>
                <Field id="emp-to" label="Daily end">
                  <Input id="emp-to" type="time" step={900} value={dayEnd} onChange={(e) => setDayEnd(e.target.value)} />
                </Field>
              </>
            )}
          </div>
          {!liveIn && <CheckboxRow id="emp-room" label="Accommodation provided" checked={accommodation} onChange={(e) => setAccommodation(e.target.checked)} />}
          {(liveIn || accommodation) && (
            <Field id="emp-room-details" label="Room details" hint="e.g. separate room with fan, attached bathroom.">
              <Input id="emp-room-details" maxLength={300} value={roomDetails} onChange={(e) => setRoomDetails(e.target.value)} />
            </Field>
          )}
          <CheckboxRow id="emp-meals" label="Meals provided" checked={meals} onChange={(e) => setMeals(e.target.checked)} />
          {meals && (
            <Field id="emp-food" label="Food details">
              <Input id="emp-food" maxLength={300} value={foodDetails} onChange={(e) => setFoodDetails(e.target.value)} />
            </Field>
          )}
          <Field id="emp-duties" label="Duties">
            <Textarea id="emp-duties" rows={3} maxLength={2000} value={duties} onChange={(e) => setDuties(e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="emp-trial" label="Trial period (days)">
              <Input id="emp-trial" type="number" min={0} max={90} value={trial} onChange={(e) => setTrial(e.target.value)} />
            </Field>
            <Field id="emp-notice" label="Notice period (days)">
              <Input id="emp-notice" type="number" min={0} max={90} value={notice} onChange={(e) => setNotice(e.target.value)} />
            </Field>
            <Field id="emp-leave" label="Annual leave (days)">
              <Input id="emp-leave" type="number" min={0} max={60} value={leave} onChange={(e) => setLeave(e.target.value)} />
            </Field>
          </div>
        </fieldset>
      )}

      <Field id="req-address" label="Where" hint={`Your full address is shared with ${providerName} only after they accept.`}>
        <NativeSelect id="req-address" className="w-full" value={addressId} onChange={(e) => setAddressId(e.target.value)}>
          {addresses.map((a) => (
            <NativeSelectOption key={a.id} value={a.id}>
              {a.label} · {a.areaName}, {a.cityName}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field id="req-note" label={`Message to ${providerName} (optional)`}>
        <Textarea id="req-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>

      {estimate !== null && (
        <p className="text-sm">
          Estimated price: <strong>{formatPKR(estimate)}</strong> (confirmed by the server; paid in cash to the provider).
        </p>
      )}
      {isPackage && (
        <p className="text-sm">
          Package price: <strong>{formatPKR(service.pricePkr)}</strong> for {service.packageSessions} sessions.
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-fit">
        {pending ? "Sending…" : employment ? "Send job request" : isPackage ? "Request package" : "Request booking"}
      </Button>
      <p className="text-xs text-muted-foreground">
        A request does not reserve the time until the provider accepts. Unanswered requests expire after 48 hours (72 hours for jobs).
      </p>
    </form>
  );
}
