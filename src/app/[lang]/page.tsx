import { Suspense } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  BadgeCheck,
  CalendarCheck,
  GraduationCap,
  HandHeart,
  House,
  Lock,
  MessageCircle,
  Search,
  ShieldCheck,
  Stethoscope,
  UserRoundCheck,
  Wallet,
} from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { CardSkeleton } from "@/components/shared/page-loading";
import { EmptyState } from "@/components/shared/dashboard-shell";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { SECTIONS, SECTION_SLUGS, type SectionSlug } from "@/features/marketplace/search";
import { getFeaturedProviders } from "@/features/marketplace/queries";
import { ProviderCard } from "@/features/marketplace/components/provider-card";
import { getServiceCategories } from "@/features/services/queries";
import { getCities } from "@/features/locations/queries";
import { cn } from "@/lib/utils";

const SECTION_ICONS: Record<SectionSlug, typeof House> = {
  "house-helpers": House,
  nurses: Stethoscope,
  physiotherapists: Activity,
  "elderly-care": HandHeart,
};

export default async function HomePage() {
  const dict = await getDictionary();
  return (
    <>
      <Hero title={dict.home.heroTitle} body={dict.home.heroBody} trustNote={dict.home.trustNote} />
      <Categories />
      <Featured />
      <Trust />
      <HowItWorks />
      <BecomeProvider cta={dict.home.ctaProvide} />
    </>
  );
}

function Container({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("mx-auto w-full max-w-7xl px-4", className)}>{children}</div>;
}

function SectionHeading({ eyebrow, title, body, id }: { eyebrow: string; title: string; body?: string; id?: string }) {
  return (
    <div className="flex max-w-2xl flex-col gap-3">
      <p className="text-sm font-semibold tracking-wider text-highlight-foreground uppercase">{eyebrow}</p>
      <h2 id={id} className="text-2xl font-bold text-primary sm:text-4xl">
        {title}
      </h2>
      {body && <p className="text-lg text-muted-foreground">{body}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hero with search (service + city come from the database)
// ---------------------------------------------------------------------------
async function Hero({ title, body, trustNote }: { title: string; body: string; trustNote: string }) {
  const [categories, cities] = await Promise.all([getServiceCategories(), getCities()]);
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden border-b bg-gradient-to-b from-primary-soft via-background to-background">
      <div aria-hidden className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-highlight/15 blur-3xl" />
      <Container className="relative grid gap-10 py-8 sm:py-20 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
        <div className="flex flex-col gap-6">
          <p className="inline-flex w-fit items-center gap-2 rounded-full bg-card px-4 py-1.5 font-medium text-primary shadow-sm ring-1 ring-border">
            <BadgeCheck aria-hidden className="size-5 text-success" />
            Help at home across Pakistan
          </p>
          <h1 id="hero-title" className="text-3xl font-extrabold tracking-tight text-primary sm:text-5xl lg:text-6xl">
            {title}
          </h1>
          <p className="max-w-xl text-xl text-muted-foreground">{body}</p>

          <form action="/find" method="get" role="search" aria-label="Find help" className="flex flex-col gap-3 rounded-2xl bg-card p-4 shadow-lg ring-1 ring-border sm:p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="font-semibold">What do you need?</span>
                <NativeSelect name="service" defaultValue="" className="w-full">
                  <NativeSelectOption value="">Any kind of help</NativeSelectOption>
                  {categories.map((c) => (
                    <NativeSelectOption key={c.slug} value={c.slug}>
                      {c.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-semibold">Where?</span>
                <NativeSelect name="city" defaultValue="" className="w-full">
                  <NativeSelectOption value="">Any city</NativeSelectOption>
                  {cities.map((c) => (
                    <NativeSelectOption key={c.id} value={c.id}>
                      {c.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
            </div>
            <button type="submit" className={cn(buttonVariants({ variant: "highlight", size: "lg" }), "w-full")}>
              <Search aria-hidden className="size-5" />
              Search for help
            </button>
          </form>

          <p className="flex max-w-xl items-start gap-2 text-muted-foreground">
            <ShieldCheck aria-hidden className="mt-1 size-5 shrink-0 text-primary" />
            {trustNote}
          </p>
        </div>

        <ul aria-label="What GharSaathi checks" className="hidden flex-col gap-4 lg:flex">
          {[
            { icon: BadgeCheck, title: "Identity checked", body: "Every listed provider's CNIC documents are reviewed by our staff." },
            { icon: GraduationCap, title: "Qualifications approved", body: "Nurses and physiotherapists appear only after their qualifications are checked." },
            { icon: Lock, title: "Your address stays private", body: "A provider sees your exact address only after accepting your booking." },
          ].map(({ icon: Icon, title: t, body: b }, i) => (
            <li key={t} className={cn("flex items-start gap-4 rounded-2xl bg-card p-5 shadow-md ring-1 ring-border", i === 1 && "lg:ms-10")}>
              <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                <Icon aria-hidden className="size-6" />
              </span>
              <span className="flex flex-col gap-1">
                <span className="text-lg font-semibold">{t}</span>
                <span className="text-muted-foreground">{b}</span>
              </span>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Categories (marketplace sections + live service categories)
// ---------------------------------------------------------------------------
async function Categories() {
  const categories = await getServiceCategories();
  return (
    <section aria-labelledby="categories-title" className="py-10 sm:py-20">
      <Container className="flex flex-col gap-10">
        <SectionHeading id="categories-title" eyebrow="Services" title="What kind of help do you need?" body="Choose a service to see providers near you." />
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {SECTION_SLUGS.map((s) => {
            const Icon = SECTION_ICONS[s];
            return (
              <li key={s}>
                <Link
                  href={`/find/${s}`}
                  className="group flex h-full flex-col gap-4 rounded-2xl border bg-card p-6 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span className="flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground transition-colors group-hover:bg-highlight group-hover:text-highlight-foreground">
                    <Icon aria-hidden className="size-7" />
                  </span>
                  <span className="text-xl font-semibold text-primary">{SECTIONS[s].title}</span>
                  <span className="text-muted-foreground">{SECTIONS[s].description}</span>
                  <span aria-hidden className="mt-auto inline-flex items-center gap-1 font-semibold text-primary">
                    Browse <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        {categories.length > 0 && (
          <div className="flex flex-col gap-3">
            <p className="font-semibold">Or search by service:</p>
            <ul className="flex flex-wrap gap-2">
              {categories.map((c) => (
                <li key={c.slug}>
                  <Link
                    href={`/find?service=${c.slug}`}
                    className="inline-flex min-h-11 items-center rounded-full border bg-card px-5 font-medium transition-colors hover:border-primary hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Container>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Featured providers (real, best-rated, verified providers)
// ---------------------------------------------------------------------------
function Featured() {
  return (
    <section aria-labelledby="featured-title" className="border-y bg-card/60 py-10 sm:py-20">
      <Container className="flex flex-col gap-10">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <SectionHeading id="featured-title" eyebrow="Top rated" title="Providers families trust" body="Highly rated providers whose identity has been checked." />
          <Link href="/find" className={buttonVariants({ variant: "outline", size: "lg" })}>
            See all providers
          </Link>
        </div>
        <Suspense
          fallback={
            <div role="status" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <span className="sr-only">Loading providers…</span>
              {Array.from({ length: 3 }, (_, i) => (
                <CardSkeleton key={i} />
              ))}
            </div>
          }
        >
          <FeaturedList />
        </Suspense>
      </Container>
    </section>
  );
}

async function FeaturedList() {
  const providers = await getFeaturedProviders(6);
  if (!providers.length) {
    return (
      <EmptyState title="New providers are joining" icon={UserRoundCheck} action={{ href: "/signup", label: "Offer your services" }}>
        Providers appear here once our staff have checked their identity. Check back soon, or join as a provider.
      </EmptyState>
    );
  }
  return (
    <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {providers.map((p) => (
        <li key={p.id}>
          <ProviderCard p={p} />
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Trust and verification (honest wording: manual checks, not NADRA)
// ---------------------------------------------------------------------------
function Trust() {
  const items = [
    {
      icon: BadgeCheck,
      title: "CNIC identity review",
      body: "Our staff compare each provider's CNIC and photo by hand before they can be listed. Customers verify too before booking.",
    },
    {
      icon: GraduationCap,
      title: "Qualifications for healthcare",
      body: "Nurses and physiotherapists can offer healthcare services only after their degree and registration are approved.",
    },
    {
      icon: ShieldCheck,
      title: "Police verification, when completed",
      body: "The police badge appears only when a certificate from an authorised body has been confirmed. We never guess from a CNIC.",
    },
    {
      icon: Lock,
      title: "Private by design",
      body: "CNIC documents are never shown to other users, and your exact address is shared only with a provider who has accepted your booking.",
    },
  ];
  return (
    <section aria-labelledby="trust-title" className="py-10 sm:py-20">
      <Container className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
        <div className="flex flex-col gap-6 lg:sticky lg:top-28">
          <SectionHeading
            id="trust-title"
            eyebrow="Safety first"
            title="How we check every provider"
            body="Letting someone into your home is a big decision. Here is exactly what our staff check, and what we do not claim."
          />
          <p className="rounded-2xl border-s-4 border-highlight bg-highlight-soft p-5 text-highlight-foreground">
            Our checks are done by GharSaathi staff. They are not NADRA verification, and we never infer criminal history from a CNIC.
          </p>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2">
          {items.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex flex-col gap-3 rounded-2xl border bg-card p-6 shadow-sm">
              <span className="flex size-12 items-center justify-center rounded-xl bg-success-soft text-success">
                <Icon aria-hidden className="size-6" />
              </span>
              <h3 className="text-xl font-semibold">{title}</h3>
              <p className="text-muted-foreground">{body}</p>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

// ---------------------------------------------------------------------------
// How it works
// ---------------------------------------------------------------------------
function HowItWorks() {
  const steps = [
    { icon: Search, title: "Search", body: "Choose a service and your city. Compare checked providers, prices and reviews." },
    { icon: MessageCircle, title: "Ask questions", body: "Message a provider before you book. Your phone number and address stay private." },
    { icon: CalendarCheck, title: "Book a time", body: "Pick a visit, hourly help or a monthly arrangement. The provider accepts or suggests a new time." },
    { icon: Wallet, title: "Pay and review", body: "Pay the provider in cash as agreed, then leave a review to help other families." },
  ];
  return (
    <section id="how-it-works" aria-labelledby="how-title" className="scroll-mt-24 border-y bg-primary py-16 text-primary-foreground sm:py-20">
      <Container className="flex flex-col gap-10">
        <div className="flex max-w-2xl flex-col gap-3">
          <p className="text-sm font-semibold tracking-wider text-highlight uppercase">How it works</p>
          <h2 id="how-title" className="text-2xl font-bold sm:text-4xl">
            Help at home in four simple steps
          </h2>
        </div>
        <ol className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(({ icon: Icon, title, body }, i) => (
            <li key={title} className="flex flex-col gap-3 rounded-2xl bg-primary-foreground/10 p-6 ring-1 ring-primary-foreground/15">
              <span className="flex items-center gap-3">
                <span className="flex size-11 items-center justify-center rounded-full bg-highlight text-lg font-bold text-highlight-foreground">{i + 1}</span>
                <Icon aria-hidden className="size-6" />
              </span>
              <h3 className="text-xl font-semibold">{title}</h3>
              <p className="text-primary-foreground/85">{body}</p>
            </li>
          ))}
        </ol>
        <Link href="/find" className={cn(buttonVariants({ variant: "highlight", size: "lg" }), "w-fit")}>
          Find help now <ArrowRight aria-hidden className="size-5" />
        </Link>
      </Container>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Become a provider
// ---------------------------------------------------------------------------
function BecomeProvider({ cta }: { cta: string }) {
  const steps = [
    "Create an account and choose house helper, nurse or physiotherapist.",
    "Upload your CNIC (and qualifications for healthcare work) for our staff to check.",
    "Set your services, prices and working hours, then appear in search.",
  ];
  return (
    <section id="become-provider" aria-labelledby="provider-title" className="scroll-mt-24 py-10 sm:py-20">
      <Container>
        <div className="grid gap-8 overflow-hidden rounded-3xl bg-highlight-soft p-5 sm:p-8 ring-1 ring-highlight/30 sm:p-12 lg:grid-cols-2 lg:items-center">
          <div className="flex flex-col gap-4">
            <p className="text-sm font-semibold tracking-wider text-highlight-foreground uppercase">For house helpers, nurses and physiotherapists</p>
            <h2 id="provider-title" className="text-2xl font-bold text-primary sm:text-4xl">
              Find respectful work with families near you
            </h2>
            <p className="text-lg text-muted-foreground">
              Set your own prices and hours. Families see that your identity, and your qualifications for healthcare work, have been checked.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Link href="/signup" className={buttonVariants({ size: "lg" })}>
                {cta}
              </Link>
              <Link href="/login" className={buttonVariants({ variant: "outline", size: "lg" })}>
                I already have an account
              </Link>
            </div>
          </div>
          <ol className="flex flex-col gap-4">
            {steps.map((s, i) => (
              <li key={s} className="flex items-start gap-4 rounded-2xl bg-card p-5 shadow-sm">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">{i + 1}</span>
                <span className="pt-1.5 text-lg">{s}</span>
              </li>
            ))}
          </ol>
        </div>
      </Container>
    </section>
  );
}
