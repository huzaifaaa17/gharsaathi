import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/shared/auth-card";
import { VerifyOtpForm } from "@/features/auth/components/verify-otp-form";
import { getPendingOtp } from "@/features/auth/pending-otp";
import { formatPakistaniMobile } from "@/features/auth/phone";
import { otpLength, safeNextPath } from "@/features/auth/schemas";
import { getDictionary, type Dictionary } from "@/lib/i18n/dictionaries";
import { t } from "@/lib/i18n/interpolate";

export const metadata: Metadata = { title: "Enter your code" };

/** a.khan@example.com → a****@example.com */
function maskEmail(email: string) {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 1)}${"*".repeat(Math.max(local.length - 1, 3))}@${domain}`;
}

/** +923001234567 → 0300 ***4567 */
function maskPhone(e164: string) {
  const local = formatPakistaniMobile(e164);
  return local.replace(/^(\d{4}) (\d{3})(\d{4})$/, "$1 ***$3");
}

export default async function VerifyOtpPage({ searchParams }: PageProps<"/[lang]/verify-otp">) {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<AuthCard title={dict.auth.verifyTitle}>…</AuthCard>}>
      <VerifyOtp dict={dict} searchParams={searchParams} />
    </Suspense>
  );
}

async function VerifyOtp({
  dict,
  searchParams,
}: {
  dict: Dictionary;
  searchParams: PageProps<"/[lang]/verify-otp">["searchParams"];
}) {
  const pending = await getPendingOtp();
  if (!pending) redirect("/login");
  const { next } = await searchParams;

  const description =
    pending.channel === "phone"
      ? t(dict.auth.verifyBodyPhone, { phone: maskPhone(pending.value) })
      : t(
          pending.purpose === "signup"
            ? dict.auth.verifyBodySignup
            : pending.purpose === "recovery"
              ? dict.auth.verifyBodyRecovery
              : dict.auth.verifyBody,
          { email: maskEmail(pending.value) },
        );

  return (
    <AuthCard
      title={dict.auth.verifyTitle}
      description={description}
      footer={
        <div className="flex flex-col items-center gap-2 text-center">
          {pending.purpose === "signup" && <p className="text-sm text-muted-foreground">{dict.auth.alreadyRegisteredNote}</p>}
          <Link href="/login" className="font-medium text-primary underline underline-offset-4">
            {pending.purpose === "signup" ? dict.auth.backToLogin : dict.auth.wrongEmail}
          </Link>
        </div>
      }
    >
      <VerifyOtpForm
        dict={dict.auth}
        errors={dict.errors}
        next={typeof next === "string" ? safeNextPath(next) : undefined}
        length={otpLength(pending.channel)}
      />
    </AuthCard>
  );
}
