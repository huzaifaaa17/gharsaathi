import Link from "next/link";
import { CircleAlert, CircleCheck, Clock, ShieldQuestion } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { formatKarachi } from "@/lib/i18n/format";
import type { MyVerification } from "../queries";
import { IDENTITY_REJECTION_REASONS } from "../schemas";

const COPY = {
  not_submitted: {
    icon: ShieldQuestion,
    title: "Identity not verified yet",
    body: "Submit your CNIC to book services or offer your services on GharSaathi.",
  },
  pending: { icon: Clock, title: "Under review", body: "We are checking your documents. This usually takes 1–2 working days." },
  verified: { icon: CircleCheck, title: "Identity verified", body: "Your CNIC documents were reviewed by GharSaathi staff." },
  rejected: { icon: CircleAlert, title: "Verification not approved", body: "Please read the reason below and submit again." },
  resubmission_required: { icon: CircleAlert, title: "Please resubmit", body: "We need clearer or updated documents." },
} as const;

export function VerificationStatusCard({ verification, showAction = false }: { verification: MyVerification; showAction?: boolean }) {
  const copy = COPY[verification.status];
  const Icon = copy.icon;
  const negative = verification.status === "rejected" || verification.status === "resubmission_required";

  return (
    <Alert variant={negative ? "destructive" : "default"} aria-live="polite">
      <Icon aria-hidden />
      <AlertTitle>{copy.title}</AlertTitle>
      <AlertDescription className="flex flex-col gap-2">
        <p>{copy.body}</p>
        {verification.cnicMasked && <p>CNIC: <span dir="ltr">{verification.cnicMasked}</span></p>}
        {verification.submittedAt && <p>Submitted: {formatKarachi(verification.submittedAt)}</p>}
        {verification.rejectionReason && verification.rejectionReason !== "other" && negative && (
          <p className="font-medium">Problem: {IDENTITY_REJECTION_REASONS[verification.rejectionReason]}</p>
        )}
        {verification.reviewNote && negative && <p className="font-medium">Note from our team: {verification.reviewNote}</p>}
        {showAction && verification.status !== "pending" && verification.status !== "verified" && (
          <Link href="/account/verification" className={buttonVariants({ className: "mt-1 w-fit" })}>
            {verification.status === "not_submitted" ? "Verify my identity" : "Submit again"}
          </Link>
        )}
      </AlertDescription>
    </Alert>
  );
}
