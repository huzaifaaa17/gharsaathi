import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/components/shared/auth-card";
import { ForgotPasswordForm } from "@/features/auth/components/forgot-password-form";
import { getDictionary } from "@/lib/i18n/dictionaries";

export const metadata: Metadata = { title: "Reset password" };

export default async function ForgotPasswordPage() {
  const dict = await getDictionary();
  return (
    <AuthCard
      title={dict.auth.forgotTitle}
      description={dict.auth.forgotBody}
      footer={
        <Link href="/login" className="font-medium text-primary underline underline-offset-4">
          {dict.auth.backToLogin}
        </Link>
      }
    >
      <ForgotPasswordForm dict={dict.auth} errors={dict.errors} />
    </AuthCard>
  );
}
