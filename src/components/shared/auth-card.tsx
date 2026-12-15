import type { ReactNode } from "react";
import { BadgeCheck, LockKeyhole, ShieldCheck } from "lucide-react";
import { BrandMark } from "./brand-mark";

const TRUST_POINTS = [
  { icon: BadgeCheck, text: "Every provider's CNIC is checked by our team before they appear in search." },
  { icon: ShieldCheck, text: "Nurses and physiotherapists show only qualifications we have approved." },
  { icon: LockKeyhole, text: "Your CNIC documents and home address stay private." },
];

/**
 * Shared frame for log in, sign up, verification code and password pages:
 * a calm teal panel with what GharSaathi does for safety (large screens), and
 * one clear white card with the form. Large text and generous spacing for
 * older users.
 */
export function AuthCard({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-8 md:py-14 lg:grid-cols-[1fr_minmax(0,32rem)] lg:items-center">
      <aside className="hidden flex-col gap-6 rounded-3xl bg-primary p-10 text-primary-foreground shadow-sm lg:flex">
        <div className="flex items-center gap-3 text-2xl font-bold">
          <BrandMark className="bg-primary-foreground text-primary" />
          GharSaathi
        </div>
        <p className="text-2xl sm:text-3xl leading-snug font-bold">Trusted help at home, for your family.</p>
        <p className="text-lg text-primary-foreground/85">House helpers, nurses and physiotherapists across Pakistan.</p>
        <ul className="flex flex-col gap-4">
          {TRUST_POINTS.map((p) => (
            <li key={p.text} className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-foreground/15">
                <p.icon aria-hidden className="size-5 text-highlight" />
              </span>
              <span className="pt-1.5 text-primary-foreground/90">{p.text}</span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-primary-foreground/70">
          Document checks are done by GharSaathi staff. They are not NADRA or police verification.
        </p>
      </aside>

      <section className="flex w-full flex-col gap-6 rounded-3xl border bg-card p-4 shadow-sm sm:p-8">
        <header className="flex flex-col gap-2">
          <h1 className="text-2xl sm:text-3xl font-bold text-primary">{title}</h1>
          {description && <div className="text-lg text-muted-foreground">{description}</div>}
        </header>
        <div>{children}</div>
        {footer && <div className="border-t pt-5 text-center text-base">{footer}</div>}
      </section>
    </div>
  );
}
