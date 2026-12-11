import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { BrandMark } from "./brand-mark";
import { SECTIONS, SECTION_SLUGS } from "@/features/marketplace/search";

const LINKS = {
  "For families": [
    { href: "/find", label: "Find help" },
    { href: "/#how-it-works", label: "How it works" },
    { href: "/signup", label: "Create an account" },
    { href: "/safety", label: "Safety guidelines" },
    { href: "/safety#emergency", label: "Emergency numbers" },
  ],
  "For providers": [
    { href: "/signup", label: "Offer your services" },
    { href: "/#become-provider", label: "How verification works" },
    { href: "/login", label: "Provider log in" },
  ],
} as const;

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t bg-primary text-primary-foreground">
      <div className="mx-auto grid w-full max-w-7xl gap-10 px-4 py-12 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-4">
          <Link href="/" className="flex w-fit items-center gap-3 text-xl font-bold">
            <BrandMark className="bg-primary-foreground text-primary" />
            GharSaathi
          </Link>
          <p className="text-primary-foreground/85">Trusted house helpers, nurses and physiotherapists for Pakistani homes.</p>
        </div>
        <nav aria-label="Services" className="flex flex-col gap-3">
          <h2 className="font-semibold">Services</h2>
          <ul className="flex flex-col gap-2">
            {SECTION_SLUGS.map((s) => (
              <li key={s}>
                <Link prefetch={false} href={`/find/${s}`} className="text-primary-foreground/85 underline-offset-4 hover:text-primary-foreground hover:underline">
                  {SECTIONS[s].title}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {Object.entries(LINKS).map(([title, links]) => (
          <nav key={title} aria-label={title} className="flex flex-col gap-3">
            <h2 className="font-semibold">{title}</h2>
            <ul className="flex flex-col gap-2">
              {links.map((l) => (
                <li key={l.label}>
                  <Link prefetch={false} href={l.href} className="text-primary-foreground/85 underline-offset-4 hover:text-primary-foreground hover:underline">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-primary-foreground/15">
        <p className="mx-auto flex w-full max-w-7xl items-start gap-2 px-4 py-5 text-sm text-primary-foreground/85">
          <ShieldCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-highlight" />
          In an emergency call Police 15 or Rescue 1122 first. GharSaathi is not an emergency service. GharSaathi staff check CNIC documents and professional qualifications by hand. This is not NADRA or police verification; police
          verification is shown only where an authorised check was completed. © GharSaathi Pakistan.
        </p>
      </div>
    </footer>
  );
}
