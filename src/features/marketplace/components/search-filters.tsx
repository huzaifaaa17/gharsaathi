import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { PRICING_NAMES, type PricingUnit } from "@/features/services/labels";
import { SORTS, type Filters } from "../search";
import Link from "next/link";

type Option = { value: string; label: string };

function Select({ id, name, label, value, options, any }: { id: string; name: string; label: string; value?: string | number; options: Option[]; any: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <NativeSelect id={id} name={name} defaultValue={value?.toString() ?? ""} className="w-full">
        <NativeSelectOption value="">{any}</NativeSelectOption>
        {options.map((o) => (
          <NativeSelectOption key={o.value} value={o.value}>
            {o.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}

function Text({ id, name, label, value, ...props }: { id: string; name: string; label: string; value?: string | number } & React.ComponentProps<"input">) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Input id={id} name={name} defaultValue={value?.toString() ?? ""} {...props} />
    </div>
  );
}

function Check({ id, name, label, checked }: { id: string; name: string; label: string; checked: boolean }) {
  return (
    <label htmlFor={id} className="flex min-h-11 items-center gap-2 text-sm">
      <input id={id} type="checkbox" name={name} value="1" defaultChecked={checked} className="size-5 accent-primary" />
      {label}
    </label>
  );
}

/**
 * Search form. A plain GET form: works without JavaScript, every filter is in
 * the URL (shareable, back-button friendly) and validated again on the server.
 */
export function SearchFilters({
  action,
  filters,
  cities,
  services,
  units,
  showLongTerm,
  showQualified,
}: {
  action: string;
  filters: Filters;
  cities: readonly { id: number; name: string }[];
  services: readonly { slug: string; name: string }[];
  units: readonly PricingUnit[];
  showLongTerm: boolean;
  showQualified: boolean;
}) {
  return (
    <form action={action} method="get" role="search" aria-label="Filter providers" className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Select id="f-city" name="city" label="City" value={filters.city} any="Any city" options={cities.map((c) => ({ value: String(c.id), label: c.name }))} />
        <Text id="f-area" name="area" label="Town or area" value={filters.area} placeholder="e.g. Gulberg" maxLength={80} />
        <Select id="f-service" name="service" label="Service" value={filters.service} any="Any service" options={services.map((s) => ({ value: s.slug, label: s.name }))} />
        <Select id="f-sort" name="sort" label="Sort by" value={filters.sort} any="Best rated" options={Object.entries(SORTS).slice(1).map(([value, label]) => ({ value, label }))} />
      </div>
      <details className="group" open={!!(filters.unit || filters.min || filters.max || filters.exp || filters.rating || filters.date || filters.police || filters.qualified || filters.liveIn || filters.permanent)}>
        <summary className="cursor-pointer text-sm font-medium text-primary">More filters: price, experience, rating, availability</summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Select id="f-unit" name="unit" label="Price type" value={filters.unit} any="Any" options={units.map((u) => ({ value: u, label: PRICING_NAMES[u] }))} />
          <Text id="f-min" name="min" label="Min price (PKR)" value={filters.min} type="number" inputMode="numeric" min={0} />
          <Text id="f-max" name="max" label="Max budget (PKR)" value={filters.max} type="number" inputMode="numeric" min={0} />
          <Text id="f-exp" name="exp" label="Min years of experience" value={filters.exp} type="number" inputMode="numeric" min={0} max={60} />
          <Select
            id="f-rating"
            name="rating"
            label="Minimum rating"
            value={filters.rating}
            any="Any rating"
            options={[4, 3].map((n) => ({ value: String(n), label: `${n}★ and above` }))}
          />
          <Text id="f-date" name="date" label="Available on" value={filters.date} type="date" />
          <Text id="f-time" name="time" label="From (time)" value={filters.time} type="time" step={900} />
          <Select
            id="f-duration"
            name="duration"
            label="For how long"
            value={filters.duration === 60 ? "" : filters.duration}
            any="1 hour"
            options={[120, 180, 240, 480].map((m) => ({ value: String(m), label: `${m / 60} hours` }))}
          />
        </div>
        <fieldset className="mt-4 flex flex-wrap gap-x-6">
          <legend className="sr-only">Verification and arrangements</legend>
          <Check id="f-police" name="police" label="Police verified" checked={filters.police} />
          {showQualified && <Check id="f-qualified" name="qualified" label="Qualifications checked" checked={filters.qualified} />}
          {showLongTerm && <Check id="f-permanent" name="permanent" label="Open to permanent work" checked={filters.permanent} />}
          {showLongTerm && <Check id="f-livein" name="livein" label="Open to live-in" checked={filters.liveIn} />}
        </fieldset>
        <p className="mt-2 text-sm text-muted-foreground">Every provider listed has had their identity documents checked by GharSaathi staff.</p>
      </details>
      <div className="flex flex-wrap gap-2">
        <Button type="submit">Search</Button>
        <Link href={action} className={buttonVariants({ variant: "ghost" })}>
          Clear filters
        </Link>
      </div>
    </form>
  );
}
