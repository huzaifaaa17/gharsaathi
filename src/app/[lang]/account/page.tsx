import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageLoading } from "@/components/shared/page-loading";
import { AddRoleButtons } from "@/features/auth/components/add-role-buttons";
import { ActionButton } from "@/components/shared/action-button";
import { removeRoleAction } from "@/features/auth/actions";
import { t } from "@/lib/i18n/interpolate";
import { DeleteAccountForm } from "@/features/account/components/delete-account-form";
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
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6 sm:py-10">
      <h1 className="text-2xl sm:text-3xl font-bold text-primary">{dict.nav.account}</h1>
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
          <ul className="flex flex-col gap-2">
            {user.roles.map((role) => {
              const name = dict.roles[role];
              const removable = role !== "admin" && user.roles.length > 1;
              return (
                <li key={role} className="flex min-h-11 items-center justify-between gap-3 rounded-lg border px-3 py-1.5">
                  <Badge variant="secondary" className="text-sm">
                    {name}
                  </Badge>
                  {removable && (
                    <ActionButton
                      variant="ghost"
                      size="sm"
                      action={removeRoleAction.bind(null, role)}
                      confirm={t(dict.account.removeRoleConfirm, { role: name })}
                      confirmDescription={role === "customer" ? dict.account.removeRoleCustomerBody : dict.account.removeRoleProviderBody}
                      confirmLabel={dict.account.removeRoleConfirmButton}
                      success={t(dict.account.removeRoleDone, { role: name })}
                    >
                      <span aria-hidden>{dict.account.removeRole}</span>
                      <span className="sr-only">{t(dict.account.removeRoleLabel, { role: name })}</span>
                    </ActionButton>
                  )}
                </li>
              );
            })}
          </ul>
          {user.roles.length > 1 && <p className="text-sm text-muted-foreground">{dict.account.removeRoleNote}</p>}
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

      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle className="text-destructive">{dict.account.deleteTitle}</CardTitle>
          <CardDescription>{dict.account.deleteBody}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {user.roles.includes("admin") ? (
            <p className="text-sm text-muted-foreground">{dict.account.deleteAdmin}</p>
          ) : (
            <>
              <ul className="flex list-disc flex-col gap-2 ps-5 text-sm text-muted-foreground">
                <li>{dict.account.deleteErased}</li>
                <li>{dict.account.deleteKept}</li>
                <li>{dict.account.deleteBlocked}</li>
              </ul>
              <DeleteAccountForm />
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}
