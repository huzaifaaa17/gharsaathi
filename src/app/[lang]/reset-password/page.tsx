import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/shared/auth-card";
import { PageLoading } from "@/components/shared/page-loading";
import { NewPasswordForm } from "@/features/auth/components/new-password-form";
import { getCurrentUser } from "@/lib/auth/session";
import { getDictionary, type Dictionary } from "@/lib/i18n/dictionaries";

export const metadata: Metadata = { title: "Choose a new password" };

/**
 * Reached after a recovery code or link signs the user in, or from account
 * settings. Without a session there is nothing to update, so start over.
 */
export default async function ResetPasswordPage() {
  const dict = await getDictionary();
  return (
    <AuthCard title={dict.auth.resetTitle} description={dict.auth.resetBody}>
      <Suspense fallback={<PageLoading />}>
        <ResetPassword dict={dict} />
      </Suspense>
    </AuthCard>
  );
}

async function ResetPassword({ dict }: { dict: Dictionary }) {
  const user = await getCurrentUser();
  if (!user) redirect("/forgot-password");
  return <NewPasswordForm dict={dict.auth} errors={dict.errors} />;
}
