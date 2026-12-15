import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { PageLoading } from "@/components/shared/page-loading";
import { OnboardingChecklist, OnboardingProgress } from "@/features/onboarding/components/onboarding-checklist";
import { getMyOnboarding } from "@/features/onboarding/queries";
import { getDictionary, type Dictionary } from "@/lib/i18n/dictionaries";

export const metadata: Metadata = { title: "Finish setting up" };

export default async function OnboardingPage() {
  const dict = await getDictionary();
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:py-10">
      <header className="flex flex-col gap-3 rounded-3xl bg-primary p-4 text-primary-foreground shadow-sm sm:p-8">
        <p className="font-semibold text-highlight">Welcome to GharSaathi</p>
        <h1 className="text-2xl sm:text-3xl font-bold md:text-4xl">{dict.onboarding.title}</h1>
        <p className="text-lg text-primary-foreground/85">{dict.onboarding.body}</p>
      </header>
      <Suspense fallback={<PageLoading />}>
        <Onboarding dict={dict} />
      </Suspense>
      <p className="rounded-2xl border bg-card p-5 text-muted-foreground shadow-sm">{dict.onboarding.disclaimer}</p>
    </div>
  );
}

async function Onboarding({ dict }: { dict: Dictionary }) {
  const { onboarding } = await getMyOnboarding();
  // Admin-only accounts have nothing to do here.
  if (onboarding.steps.length === 0) redirect("/dashboard");

  return (
    <>
      <OnboardingProgress onboarding={onboarding} label="Your progress" />
      <OnboardingChecklist onboarding={onboarding} dict={dict.onboarding} />
      {onboarding.complete && (
        <div className="flex flex-col gap-4">
          <Alert role="status">
            <AlertDescription>{dict.onboarding.reviewNote}</AlertDescription>
          </Alert>
          <Link href="/dashboard" className={buttonVariants({ size: "lg" })}>
            {dict.onboarding.continue}
          </Link>
        </div>
      )}
    </>
  );
}
