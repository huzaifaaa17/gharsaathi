import type { Metadata } from "next";
import Link from "next/link";
import { Ban, Flag, Home, IdCard, MessageCircle, ShieldCheck, Wallet } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { EmergencyContacts } from "@/features/safety/components/emergency-contacts";

export const metadata: Metadata = {
  title: "Safety guidelines",
  description: "How to stay safe when hiring or working through GharSaathi, and emergency numbers in Pakistan.",
};

const FOR_FAMILIES = [
  { icon: IdCard, title: "Check the badges", text: "Look for “CNIC checked” and, for nurses and physiotherapists, approved qualifications. A police badge appears only after an authorised check was completed." },
  { icon: MessageCircle, title: "Talk inside GharSaathi first", text: "Keep messages in the app until you have met. Never send CNIC pictures or bank details in chat." },
  { icon: Home, title: "Meet safely", text: "For a first visit, have a family member at home. Your exact address is shared with the provider only after they accept your booking." },
  { icon: Wallet, title: "Pay for work done", text: "Do not pay large amounts in advance. Agree the price in the booking so there is a record." },
];

const FOR_PROVIDERS = [
  { icon: ShieldCheck, title: "Know who you visit", text: "Bookings come only from customers who verified their identity. Read the booking details before you accept." },
  { icon: MessageCircle, title: "Keep a record", text: "Agree times, tasks and pay through the booking and chat, so our team can help if there is a dispute." },
  { icon: Home, title: "Trust your instincts", text: "If a visit feels unsafe, leave and call for help. You can cancel with a reason, and report the customer." },
  { icon: Wallet, title: "Never pay to get work", text: "GharSaathi will never ask you for money by phone or chat to get bookings or verification." },
];

export default function SafetyPage() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-12 px-4 py-6 sm:py-10">
      <header className="flex flex-col gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold text-primary md:text-4xl">Safety guidelines</h1>
        <p className="max-w-3xl text-lg text-muted-foreground">
          Practical steps for families and providers. GharSaathi staff check CNIC documents and qualifications by hand. This is not NADRA or police
          verification, so please also use your own judgement.
        </p>
      </header>

      <section id="emergency" aria-labelledby="emergency-title" className="flex scroll-mt-24 flex-col gap-4 rounded-3xl border-2 border-destructive/30 bg-card p-6 shadow-sm">
        <h2 id="emergency-title" className="text-2xl font-bold text-destructive">
          In an emergency, call first
        </h2>
        <p className="text-muted-foreground">
          GharSaathi is not an emergency service and cannot send help. Tap a number to call. These are public services; GharSaathi is not affiliated
          with them. Some numbers work only in certain provinces.
        </p>
        <EmergencyContacts />
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <Guidelines title="For families" items={FOR_FAMILIES} />
        <Guidelines title="For house helpers, nurses and physiotherapists" items={FOR_PROVIDERS} />
      </div>

      <section aria-labelledby="tools-title" className="flex flex-col gap-4">
        <h2 id="tools-title" className="text-2xl font-bold">
          Tools to protect yourself
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-2 rounded-2xl border bg-card p-6 shadow-sm">
            <Flag aria-hidden className="size-7 text-primary" />
            <h3 className="text-lg font-semibold">Report</h3>
            <p className="text-muted-foreground">
              Use “Report” on a profile, booking, message or review. Only our staff see reports; the other person is not told who reported them. We
              review every report and tell you when it is updated.
            </p>
          </div>
          <div className="flex flex-col gap-2 rounded-2xl border bg-card p-6 shadow-sm">
            <Ban aria-hidden className="size-7 text-primary" />
            <h3 className="text-lg font-semibold">Block</h3>
            <p className="text-muted-foreground">
              Blocking someone stops messages, new bookings and job applications between you. They are not told. You can unblock them later from your
              safety page.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href="/account/safety" className={buttonVariants({ size: "lg" })}>
            My reports & blocked people
          </Link>
          <Link href="/find" className={buttonVariants({ variant: "outline", size: "lg" })}>
            Find verified help
          </Link>
        </div>
      </section>
    </div>
  );
}

function Guidelines({ title, items }: { title: string; items: { icon: typeof Ban; title: string; text: string }[] }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-2xl font-bold">{title}</h2>
      <ul className="flex flex-col gap-3">
        {items.map((i) => (
          <li key={i.title} className="flex gap-4 rounded-2xl border bg-card p-5 shadow-sm">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
              <i.icon aria-hidden className="size-5" />
            </span>
            <div>
              <h3 className="font-semibold">{i.title}</h3>
              <p className="text-muted-foreground">{i.text}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
