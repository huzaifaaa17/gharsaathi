import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { AuthCard } from "@/components/shared/auth-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { LoginForm } from "@/features/auth/components/login-form";
import { PHONE_AUTH_ENABLED } from "@/features/auth/config";
import { safeNextPath } from "@/features/auth/schemas";
import { getDictionary, type Dictionary } from "@/lib/i18n/dictionaries";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({ searchParams }: PageProps<"/[lang]/login">) {
  const dict = await getDictionary();
  return (
    <AuthCard
      title={dict.auth.loginTitle}
      description={dict.auth.loginBody}
      footer={
        <p>
          {dict.auth.noAccount}{" "}
          <Link href="/signup" className="font-medium text-primary underline underline-offset-4">
            {dict.nav.signup}
          </Link>
        </p>
      }
    >
      <Suspense fallback={<LoginForm dict={dict.auth} errors={dict.errors} phoneEnabled={PHONE_AUTH_ENABLED} />}>
        <LoginWithParams dict={dict} searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}

async function LoginWithParams({
  dict,
  searchParams,
}: {
  dict: Dictionary;
  searchParams: PageProps<"/[lang]/login">["searchParams"];
}) {
  const { next, notice, error } = await searchParams;
  const safe = typeof next === "string" ? safeNextPath(next) : undefined;
  const noticeText =
    notice === "signed-out" || notice === "password-updated" || notice === "account-deleted" ? dict.auth.notices[notice] : null;

  return (
    <div className="flex flex-col gap-4">
      {noticeText && (
        <Alert role="status">
          <AlertDescription>{noticeText}</AlertDescription>
        </Alert>
      )}
      {error === "link" && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{dict.auth.linkInvalid}</AlertDescription>
        </Alert>
      )}
      <LoginForm dict={dict.auth} errors={dict.errors} next={safe} phoneEnabled={PHONE_AUTH_ENABLED} />
    </div>
  );
}
