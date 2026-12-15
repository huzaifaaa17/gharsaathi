import type { Metadata } from "next";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";
import { IdentityVerificationForm } from "@/features/verification/components/identity-verification-form";
import { VerificationStatusCard } from "@/features/verification/components/verification-status-card";
import { getMyVerification } from "@/features/verification/queries";
import { canSubmit } from "@/features/verification/status";
import { getCities } from "@/features/locations/queries";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Identity verification" };

export default function VerificationPage() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6 sm:py-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl sm:text-3xl font-bold text-primary">Identity verification</h1>
        <p className="text-muted-foreground">
          Everyone on GharSaathi — customers and providers — verifies their identity. You can browse without it,
          but you need it to book or to offer services.
        </p>
      </header>
      <Suspense fallback={<PageLoading />}>
        <VerificationContent />
      </Suspense>
    </div>
  );
}

async function VerificationContent() {
  const [user, verification, cities] = await Promise.all([requireUser(), getMyVerification(), getCities()]);
  return (
    <>
      <VerificationStatusCard verification={verification} />
      {canSubmit(verification.status) && <IdentityVerificationForm userId={user.id} cities={cities} />}
    </>
  );
}
