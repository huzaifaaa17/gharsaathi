import type { Metadata } from "next";
import { Suspense } from "react";
import { CheckCircle2, CircleAlert, CircleDashed, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageLoading } from "@/components/shared/page-loading";
import { ApprovedCredentials } from "@/features/credentials/components/approved-credentials";
import { CredentialForm } from "@/features/credentials/components/credential-form";
import { getMyCredentials, getPublicCredentials, getSpecialties, type MyCredential } from "@/features/credentials/queries";
import { CREDENTIAL_LABELS, QUALIFICATION_LEVEL_LABELS } from "@/features/credentials/schemas";
import {
  REQUIRED_CREDENTIALS,
  SUBMITTABLE_CREDENTIALS,
  singleCredentialState,
  type CredentialType,
  type StepState,
} from "@/features/onboarding/status";
import { todayInKarachi } from "@/features/onboarding/queries";
import { requireRole } from "@/lib/auth/session";
import { PROVIDER_ROLES } from "@/lib/auth/roles";
import { formatKarachi } from "@/lib/i18n/format";

export const metadata: Metadata = { title: "Professional credentials" };

const STATUS_LABEL = {
  not_submitted: "Not submitted",
  pending: "In review",
  verified: "Approved",
  rejected: "Rejected",
  resubmission_required: "Resubmission needed",
} as const;

const STATE_ICON: Record<StepState, typeof CheckCircle2> = {
  todo: CircleDashed,
  action_needed: CircleAlert,
  in_review: Clock,
  done: CheckCircle2,
};
const STATE_TEXT: Record<StepState, string> = {
  todo: "Not submitted",
  action_needed: "Action needed",
  in_review: "In review",
  done: "Approved",
};

const SERVICE_FOR = { nurse: "Nursing", physiotherapist: "Physiotherapy" } as const;

export default function CredentialsPage() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6 sm:py-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl sm:text-3xl font-bold text-primary">Professional credentials</h1>
        <p className="text-muted-foreground">
          Nurses and physiotherapists must have their qualification (and, for nurses, their council registration)
          approved before offering healthcare services. GharSaathi staff check every document by hand and confirm
          registrations with the council; nothing is approved automatically. This is separate from your CNIC identity
          check and from police verification.
        </p>
      </header>
      <Suspense fallback={<PageLoading />}>
        <Credentials />
      </Suspense>
    </div>
  );
}

function Details({ c }: { c: MyCredential }) {
  const parts = [
    c.qualificationLevel ? QUALIFICATION_LEVEL_LABELS[c.qualificationLevel] : null,
    c.institution,
    c.issuingBody,
    c.registrationNumber ? `No. ${c.registrationNumber}` : null,
    c.issuedOn,
    c.expiresOn ? `valid until ${c.expiresOn}` : null,
    c.experienceYears !== null ? `${c.experienceYears} yrs` : null,
    c.supportingCount ? `${c.supportingCount} supporting document${c.supportingCount > 1 ? "s" : ""}` : null,
  ].filter(Boolean);
  return parts.length ? <p className="text-sm text-muted-foreground">{parts.join(" · ")}</p> : null;
}

async function Credentials() {
  const user = await requireRole(PROVIDER_ROLES);
  const [credentials, specialties, approved] = await Promise.all([
    getMyCredentials(),
    getSpecialties(),
    getPublicCredentials(user.id),
  ]);
  const today = todayInKarachi();

  const providerRoles = user.roles.filter((r): r is (typeof PROVIDER_ROLES)[number] =>
    (PROVIDER_ROLES as readonly string[]).includes(r),
  );
  const allowed = [...new Set(providerRoles.flatMap((r) => SUBMITTABLE_CREDENTIALS[r]))] as CredentialType[];
  const healthcareRoles = providerRoles.filter((r): r is "nurse" | "physiotherapist" => r === "nurse" || r === "physiotherapist");
  const summaries = credentials.map((c) => ({ type: c.type, status: c.status, expiresOn: c.expiresOn }));
  const firstMissing = healthcareRoles
    .flatMap((r) => REQUIRED_CREDENTIALS[r] ?? [])
    .find((t) => singleCredentialState(t, summaries, today) !== "done");
  const defaultType = firstMissing ?? allowed[0] ?? "experience_reference";
  const canResubmit = (c: MyCredential) =>
    c.status === "rejected" || c.status === "resubmission_required" || (c.status === "verified" && !!c.expiresOn && c.expiresOn < today);

  return (
    <>
      {healthcareRoles.map((role) => (
        <Card key={role}>
          <CardHeader>
            <CardTitle className="text-base">Needed to offer {SERVICE_FOR[role]}</CardTitle>
            <CardDescription>All of these must be approved and in date.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-2">
              {(REQUIRED_CREDENTIALS[role] ?? []).map((t) => {
                const state = singleCredentialState(t, summaries, today);
                const Icon = STATE_ICON[state];
                return (
                  <li key={t} className="flex items-center gap-2">
                    <Icon aria-hidden className={state === "done" ? "size-5 text-primary" : state === "action_needed" ? "size-5 text-destructive" : "size-5 text-muted-foreground"} />
                    <span className="flex-1">{CREDENTIAL_LABELS[t]}</span>
                    <Badge variant={state === "action_needed" ? "destructive" : "secondary"}>{STATE_TEXT[state]}</Badge>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      ))}

      {credentials.length > 0 && (
        <section aria-labelledby="submitted-heading" className="flex flex-col gap-3">
          <h2 id="submitted-heading" className="text-xl font-semibold">
            Submitted
          </h2>
          <ul className="flex flex-col gap-3">
            {credentials.map((c) => {
              const expired = c.status === "verified" && !!c.expiresOn && c.expiresOn < today;
              return (
                <li key={c.id}>
                  <Card>
                    <CardHeader className="flex flex-row items-start justify-between gap-3">
                      <div className="flex flex-col gap-1">
                        <CardTitle className="text-base">{c.title}</CardTitle>
                        <CardDescription>
                          {CREDENTIAL_LABELS[c.type]} · submitted {formatKarachi(c.submittedAt, "d MMM yyyy")}
                          {c.submissionCount > 1 ? ` · attempt ${c.submissionCount}` : ""}
                        </CardDescription>
                        <Details c={c} />
                        {c.reviewNote && <p className="text-sm">Reviewer note: {c.reviewNote}</p>}
                      </div>
                      <Badge variant={expired || c.status === "rejected" || c.status === "resubmission_required" ? "destructive" : "secondary"}>
                        {expired ? "Expired" : STATUS_LABEL[c.status]}
                      </Badge>
                    </CardHeader>
                    {canResubmit(c) && (
                      <CardContent>
                        <details className="group rounded-2xl border bg-card p-5 shadow-sm">
                          <summary className="cursor-pointer font-medium">
                            {expired ? "Renew this credential" : "Fix and resubmit"}
                          </summary>
                          <div className="mt-4">
                            <CredentialForm userId={user.id} allowedTypes={[c.type]} defaultType={c.type} specialties={specialties} resubmit={c} />
                          </div>
                        </details>
                      </CardContent>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {healthcareRoles.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">What customers see</CardTitle>
            <CardDescription>Only approved credentials. Registration numbers and documents are never shown.</CardDescription>
          </CardHeader>
          <CardContent>
            <ApprovedCredentials credentials={approved} specialties={specialties} />
          </CardContent>
        </Card>
      )}

      <section aria-labelledby="add-heading" className="flex flex-col gap-3">
        <h2 id="add-heading" className="text-xl font-semibold">
          Add a credential
        </h2>
        <CredentialForm userId={user.id} allowedTypes={allowed} defaultType={defaultType} specialties={specialties} />
      </section>
    </>
  );
}
