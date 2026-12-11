import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/components/shared/auth-card";
import { SignupForm } from "@/features/auth/components/signup-form";
import { getDictionary } from "@/lib/i18n/dictionaries";

export const metadata: Metadata = { title: "Sign up" };

export default async function SignupPage() {
  const dict = await getDictionary();
  return (
    <AuthCard
      title={dict.auth.signupTitle}
      description={dict.auth.signupBody}
      footer={
        <p>
          {dict.auth.haveAccount}{" "}
          <Link href="/login" className="font-medium text-primary underline underline-offset-4">
            {dict.nav.login}
          </Link>
        </p>
      }
    >
      <SignupForm dict={dict.auth} errors={dict.errors} />
    </AuthCard>
  );
}
