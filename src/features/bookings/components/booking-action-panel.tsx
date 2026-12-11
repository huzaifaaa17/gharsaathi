"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useConfirm } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { FormError } from "@/components/shared/form-field";
import type { ActionResult } from "@/lib/action-result";
import { karachiToday } from "@/lib/time";
import { formatKarachi } from "@/lib/i18n/format";
import { REPORT_REASON_LABELS, REPORT_REASONS, type ReportReason } from "@/features/reports/schemas";
import { fileReportAction } from "@/features/reports/actions";
import {
  cancelBookingAction,
  cancelPackageAction,
  completeBookingAction,
  giveNoticeAction,
  proposeRescheduleAction,
  requestFollowUpAction,
  respondToBookingAction,
  respondToRescheduleAction,
  setPaymentStatusAction,
  submitReviewAction,
} from "../actions";
import type { BookingActions, BookingRole } from "../status";

type Props = {
  /** Earliest new start ("YYYY-MM-DDTHH:mm", Karachi), computed on the server to avoid hydration mismatches. */
  minStart: string;
  bookingId: string;
  packageId: string | null;
  role: BookingRole;
  actions: BookingActions;
  counterpartId: string;
  counterpartName: string;
  employment: boolean;
  proposal: { startsAt: string; note: string | null } | null;
};

/** Runs a Server Action with a pending state; shows errors inline and refreshes on success. */
function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<ActionResult<unknown>>, success: string, after?: () => void) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) {
        const field = Object.values(r.fieldErrors ?? {}).flat()[0];
        setError(field ?? r.error);
        return;
      }
      toast.success(success);
      after?.();
      router.refresh();
    });
  return { pending, error, run };
}

function Section({ title, children, open = false }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="group rounded-2xl border bg-card p-5 shadow-sm" open={open}>
      <summary className="cursor-pointer font-medium marker:text-muted-foreground">{title}</summary>
      <div className="mt-4 flex flex-col gap-3">{children}</div>
    </details>
  );
}

function Labelled({ id, label, children, hint }: { id: string; label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function BookingActionPanel({ bookingId, packageId, role, actions: a, counterpartId, counterpartName, employment, proposal, minStart: minWhen }: Props) {
  const { pending, error, run } = useRun();
  const ask = useConfirm();
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [when, setWhen] = useState("");
  const [lastDay, setLastDay] = useState("");
  const [rating, setRating] = useState("5");
  const [comment, setComment] = useState("");
  const [dispute, setDispute] = useState("");
  const [reportReason, setReportReason] = useState<ReportReason>(employment ? "employment_terms" : "poor_service");
  const [reportText, setReportText] = useState("");
  const nothing = !Object.entries(a).some(([k, v]) => v && k !== "cancelNeedsReason" && k !== "rescheduleIsDirect");

  if (nothing) return null;

  return (
    <section aria-labelledby="actions-heading" className="flex flex-col gap-3">
      <h2 id="actions-heading" className="text-xl font-semibold">
        What you can do
      </h2>
      <div aria-live="polite">
        <FormError message={error} />
      </div>

      {(a.accept || a.decline) && (
        <Section title={packageId ? "Answer this package request" : "Answer this request"} open>
          <Labelled id="respond-note" label={`Message to ${counterpartName} (optional)`}>
            <Textarea id="respond-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Labelled>
          {packageId && <p className="text-sm text-muted-foreground">All sessions of the package are accepted or declined together.</p>}
          <div className="flex flex-wrap gap-2">
            {a.accept && (
              <Button disabled={pending} onClick={() => run(() => respondToBookingAction(bookingId, true, note), "Accepted. The customer has been told.")}>
                Accept
              </Button>
            )}
            {a.decline && (
              <Button
                variant="outline"
                disabled={pending}
                onClick={() => run(() => respondToBookingAction(bookingId, false, note), "Declined.")}
              >
                Decline
              </Button>
            )}
          </div>
        </Section>
      )}

      {a.answerProposal && proposal && (
        <Section title="A new time was proposed" open>
          <p>
            Proposed: <strong>{formatKarachi(proposal.startsAt, "EEE d MMM yyyy, h:mm a")}</strong>
          </p>
          {proposal.note && <p className="text-sm text-muted-foreground">“{proposal.note}”</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={pending} onClick={() => run(() => respondToRescheduleAction(bookingId, true), "The booking moved to the new time.")}>
              Accept new time
            </Button>
            <Button variant="outline" disabled={pending} onClick={() => run(() => respondToRescheduleAction(bookingId, false), "Kept the original time.")}>
              Keep original time
            </Button>
          </div>
        </Section>
      )}

      {a.complete && (
        <Section title="Mark as completed">
          <p className="text-sm text-muted-foreground">After the visit has taken place. The customer can then leave a review.</p>
          <Button className="w-fit" disabled={pending} onClick={() => run(() => completeBookingAction(bookingId), "Marked as completed.")}>
            Mark completed
          </Button>
        </Section>
      )}

      {a.reschedule && (
        <Section title={a.rescheduleIsDirect ? "Change the time" : "Propose a new time"}>
          <Labelled
            id="new-time"
            label="New date and start time (Pakistan time)"
            hint={a.rescheduleIsDirect ? "Your request moves straight away; the provider answers the new time." : `${counterpartName} must accept the new time.`}
          >
            <Input id="new-time" type="datetime-local" min={minWhen} value={when} onChange={(e) => setWhen(e.target.value)} />
          </Labelled>
          {!a.rescheduleIsDirect && (
            <Labelled id="new-time-note" label="Message (optional)">
              <Input id="new-time-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </Labelled>
          )}
          <Button
            className="w-fit"
            disabled={pending || !when}
            onClick={() =>
              run(
                () => proposeRescheduleAction({ bookingId, startsAt: when, note }),
                a.rescheduleIsDirect ? "Request moved." : "New time proposed.",
                () => setWhen(""),
              )
            }
          >
            {a.rescheduleIsDirect ? "Move request" : "Send proposal"}
          </Button>
        </Section>
      )}

      {a.followUp && (
        <Section title="Book a follow-up visit">
          <Labelled id="follow-up" label="Date and start time (Pakistan time)" hint="Same service and address; priced by the provider's current rate.">
            <Input id="follow-up" type="datetime-local" min={minWhen} value={when} onChange={(e) => setWhen(e.target.value)} />
          </Labelled>
          <Button
            className="w-fit"
            disabled={pending || !when}
            onClick={() => run(() => requestFollowUpAction({ bookingId, startsAt: when, note: "" }), "Follow-up requested.", () => setWhen(""))}
          >
            Request follow-up
          </Button>
        </Section>
      )}

      {a.giveNotice && (
        <Section title="End this agreement (give notice)">
          <Labelled id="last-day" label="Last working day">
            <Input id="last-day" type="date" min={karachiToday()} value={lastDay} onChange={(e) => setLastDay(e.target.value)} />
          </Labelled>
          <Labelled id="notice-reason" label="Reason">
            <Textarea id="notice-reason" rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Labelled>
          <Button
            variant="destructive"
            className="w-fit"
            disabled={pending || !lastDay}
            onClick={async () => {
              if (!(await ask({ title: "Give notice to end this agreement?", description: "The other person is told straight away, and the agreement ends on the last working day you chose.", confirmLabel: "Give notice", destructive: true }))) return;
              run(() => giveNoticeAction({ bookingId, lastDay, reason }), "Notice given. The other party has been told.");
            }}
          >
            Give notice
          </Button>
        </Section>
      )}

      {a.markPaid || a.disputePayment ? (
        <Section title="Cash payment">
          {a.markPaid && (
            <Button
              variant="outline"
              className="w-fit"
              disabled={pending}
              onClick={() => run(() => setPaymentStatusAction({ bookingId, status: "paid", reason: "" }), "Marked as paid.")}
            >
              {role === "provider" ? "I received the payment" : "I have paid"}
            </Button>
          )}
          {a.disputePayment && (
            <>
              <Labelled id="dispute" label="Report a payment problem">
                <Textarea id="dispute" rows={2} maxLength={1000} value={dispute} onChange={(e) => setDispute(e.target.value)} />
              </Labelled>
              <Button
                variant="outline"
                className="w-fit"
                disabled={pending || dispute.trim().length < 5}
                onClick={() => run(() => setPaymentStatusAction({ bookingId, status: "disputed", reason: dispute }), "Payment dispute recorded.")}
              >
                Dispute payment
              </Button>
            </>
          )}
        </Section>
      ) : null}

      {a.review && (
        <Section title="Leave a review" open>
          <Labelled id="rating" label="Rating">
            <NativeSelect id="rating" value={rating} onChange={(e) => setRating(e.target.value)}>
              {[5, 4, 3, 2, 1].map((n) => (
                <NativeSelectOption key={n} value={n}>
                  {"★".repeat(n)} {n} star{n > 1 ? "s" : ""}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Labelled>
          <Labelled id="comment" label="Comment (optional)" hint="Shown publicly on the provider's profile without your name.">
            <Textarea id="comment" rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
          </Labelled>
          <Button className="w-fit" disabled={pending} onClick={() => run(() => submitReviewAction({ bookingId, rating, comment }), "Thank you for your review.")}>
            Submit review
          </Button>
        </Section>
      )}

      {(a.cancel || a.cancelPackage) && (
        <Section title={a.cancelPackage ? "Cancel the remaining package sessions" : "Cancel"}>
          <Labelled id="cancel-reason" label={a.cancelNeedsReason ? "Reason (required)" : "Reason (optional)"}>
            <Textarea id="cancel-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Labelled>
          <Button
            variant="destructive"
            className="w-fit"
            disabled={pending || (a.cancelNeedsReason && reason.trim().length < 3)}
            onClick={async () => {
              if (!(await ask({ title: a.cancelPackage ? "Cancel this package?" : "Cancel this booking?", description: "The other person is told straight away. This cannot be undone.", confirmLabel: a.cancelPackage ? "Cancel package" : "Cancel booking", cancelLabel: "Keep it", destructive: true }))) return;
              if (a.cancelPackage && packageId) run(() => cancelPackageAction(packageId, reason), "Package cancelled.");
              else run(() => cancelBookingAction({ bookingId, reason }), "Booking cancelled.");
            }}
          >
            {a.cancelPackage ? "Cancel package" : "Cancel booking"}
          </Button>
        </Section>
      )}

      {a.report && (
        <Section title={employment ? "Report a problem or dispute the terms" : "Report a problem"}>
          <Labelled id="report-reason" label="What happened?">
            <NativeSelect id="report-reason" value={reportReason} onChange={(e) => setReportReason(e.target.value as ReportReason)}>
              {REPORT_REASONS.map((r) => (
                <NativeSelectOption key={r} value={r}>
                  {REPORT_REASON_LABELS[r]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Labelled>
          <Labelled id="report-text" label="Details" hint="Seen only by GharSaathi staff.">
            <Textarea id="report-text" rows={3} maxLength={2000} value={reportText} onChange={(e) => setReportText(e.target.value)} />
          </Labelled>
          <Button
            variant="outline"
            className="w-fit"
            disabled={pending || reportText.trim().length < 10}
            onClick={() =>
              run(
                () => fileReportAction({ bookingId, reportedUserId: counterpartId, reason: reportReason, details: reportText }),
                "Report sent. Our team will review it.",
                () => setReportText(""),
              )
            }
          >
            Send report
          </Button>
        </Section>
      )}
    </section>
  );
}
