import type { Metadata } from "next";
import { Geist_Mono, Inter } from "next/font/google";
import { notFound } from "next/navigation";
import { lang } from "next/root-params";
import { Toaster } from "@/components/ui/sonner";
import { SiteHeader } from "@/components/shared/site-header";
import { SiteFooter } from "@/components/shared/site-footer";
import { ConfirmProvider } from "@/components/shared/confirm-dialog";
import { ENABLED_LOCALES, isEnabledLocale, LOCALE_DIRECTION } from "@/lib/i18n/config";
import "../globals.css";

const inter = Inter({ variable: "--font-sans", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "GharSaathi — Trusted help at home", template: "%s · GharSaathi" },
  description:
    "Find identity-checked house helpers, nurses and physiotherapists near you in Pakistan.",
};

// The locale segment is internal (set by the proxy from a cookie), never shown in URLs.
export function generateStaticParams() {
  return ENABLED_LOCALES.map((l) => ({ lang: l }));
}

export default async function RootLayout({ children }: LayoutProps<"/[lang]">) {
  const locale = await lang();
  if (!isEnabledLocale(locale)) notFound();
  return (
    <html
      lang={locale}
      dir={LOCALE_DIRECTION[locale]}
      className={`${inter.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-50 focus:rounded-xl focus:bg-primary focus:px-5 focus:py-3 focus:text-primary-foreground">
          Skip to content
        </a>
        <ConfirmProvider>
          <SiteHeader />
          <main id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
            {children}
          </main>
          <SiteFooter />
          <Toaster />
        </ConfirmProvider>
      </body>
    </html>
  );
}
