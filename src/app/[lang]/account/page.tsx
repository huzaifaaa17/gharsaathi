import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageLoading } from "@/components/shared/page-loading";
import { AddRoleButtons } from "@/features/auth/components/add-role-buttons";
import { PhoneVerificationForm } from "@/features/auth/components/phone-verification-form";
import { PHONE_AUTH_ENABLED } from "@/features/auth/config";
import { formatPakistaniMobile } from "@/features/auth/phone";
import { SIGNUP_ROLES } from "@/features/auth/schemas";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { getDictionary, type Dictionary } from "@/lib/i18n/dictionaries";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage() {
  const dict = await getDictionary();
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10">
      <h1 className="text-3xl font-bold text-primary">{dict.nav.account}</h1>
      <Suspense fallback={<PageLoading />}>
        <Account dict={dict} />
      </Suspense>
    </div>
  );
}

async function Account({ dict }: { dict: Dictionary }) {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: priv } = await supabase
    .from("user_private")
    .select("phone, phone_verified_at")
    .eq("user_id", user.id)
    .maybeSingle();
  const missing = SIGNUP_ROLES.filter((r) => !user.roles.includes(r));

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{dict.account.rolesTitle}</CardTitle>
          <CardDescription>{dict.account.rolesBody}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            {user.roles.map((role) => (
              <Badge key={role} variant="secondary" className="text-sm">
                {dict.roles[role]}
              </Badge>
            ))}
          </div>
          <AddRoleButtons missing={[...missing]} dict={dict.auth.roles} errors={dict.errors} />
          <p className="text-sm text-muted-foreground">{dict.account.addRoleNote}</p>
          <p className="text-sm text-muted-foreground">{dict.account.adminNote}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{dict.account.phoneTitle}</CardTitle>
          <CardDescription dir="ltr" className="text-start">
            {priv?.phone ? formatPakistaniMobile(priv.phone) : "—"}{" "}
            <Badge variant={priv?.phone_verified_at ? "default" : "outline"}>
              {priv?.phone_verified_at ? dict.account.phoneVerified : dict.account.phoneUnverified}
            </Badge>
          </CardDescription>
        </CardHeader>
        <CardContent>
          {PHONE_AUTH_ENABLED ? (
            !priv?.phone_verified_at && (
              <PhoneVerificationForm
                initialPhone={priv?.phone ? formatPakistaniMobile(priv.phone) : ""}
                dict={dict.account}
                authDict={dict.auth}
                errors={dict.errors}
              />
            )
          ) : (
            <p className="text-sm text-muted-foreground">{dict.account.phoneDisabledNote}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{dict.account.securityTitle}</CardTitle>
        </CardHeader>
        <CardContent>
          <Link href="/reset-password" className={buttonVariants({ variant: "outline" })}>
            {dict.account.changePassword}
          </Link>
        </CardContent>
      </Card>
    </>
  );
}
