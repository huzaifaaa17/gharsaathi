import type { Enums } from "@/types/database";
import type { EngagementType } from "@/features/services/labels";

export type BookingStatus = Enums<"booking_status">;
export type PaymentStatus = Enums<"payment_status">;
export type BookingRole = "customer" | "provider";

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  pending: "Pending",
  confirmed: "Accepted",
  rejected: "Declined",
  cancelled: "Cancelled",
  completed: "Completed",
  expired: "Expired",
};

export const BOOKING_STATUS_VARIANT: Record<BookingStatus, "default" | "secondary" | "destructive" | "outline"> = {
  pending: "outline",
  confirmed: "default",
  rejected: "destructive",
  cancelled: "secondary",
  completed: "secondary",
  expired: "secondary",
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: "Not paid yet",
  paid: "Paid (cash)",
  disputed: "Payment disputed",
};

/** The facts the action rules need (a subset of a booking). */
export type BookingFacts = {
  status: BookingStatus;
  engagementType: EngagementType;
  isHealthcare: boolean;
  startsAt: string;
  endsAt: string | null;
  responseDueAt: string;
  packageId: string | null;
  proposedStartsAt: string | null;
  proposedBy: string | null;
  rescheduleCount: number;
  paymentStatus: PaymentStatus;
  hasReview: boolean;
  noticeGiven: boolean;
};

export type BookingActions = {
  accept: boolean;
  decline: boolean;
  cancel: boolean;
  /** Cancelling an accepted booking needs a reason (database rule). */
  cancelNeedsReason: boolean;
  cancelPackage: boolean;
  complete: boolean;
  reschedule: boolean;
  /** Customer moving their own pending request applies immediately; anything else is a proposal. */
  rescheduleIsDirect: boolean;
  answerProposal: boolean;
  giveNotice: boolean;
  markPaid: boolean;
  disputePayment: boolean;
  review: boolean;
  followUp: boolean;
  report: boolean;
};

/**
 * What the signed-in party may do with a booking right now. Mirrors the
 * database functions so only meaningful buttons are shown; the database still
 * re-checks every action.
 */
export function bookingActions(b: BookingFacts, role: BookingRole, userId: string, now: Date = new Date()): BookingActions {
  const t = now.getTime();
  const started = new Date(b.startsAt).getTime() <= t;
  const due = new Date(b.responseDueAt).getTime() <= t;
  const oneTime = b.engagementType === "one_time";
  const open = b.status === "pending" && !due && !started;
  const live = b.status === "pending" || b.status === "confirmed";
  const proposalFromOther = !!b.proposedStartsAt && b.proposedBy !== userId;

  return {
    accept: role === "provider" && open,
    decline: role === "provider" && open,
    cancel: live && (!oneTime || !started) && !b.packageId,
    cancelNeedsReason: b.status === "confirmed",
    cancelPackage: live && !!b.packageId && !started,
    complete: role === "provider" && b.status === "confirmed" && oneTime && started,
    reschedule: live && oneTime && !started && b.rescheduleCount < 5 && !(b.proposedStartsAt && b.proposedBy === userId),
    rescheduleIsDirect: role === "customer" && b.status === "pending",
    answerProposal: live && proposalFromOther,
    giveNotice: b.status === "confirmed" && !oneTime && !b.noticeGiven,
    markPaid: (b.status === "confirmed" || b.status === "completed") && b.paymentStatus === "unpaid",
    disputePayment: (b.status === "confirmed" || b.status === "completed") && b.paymentStatus !== "disputed",
    review: role === "customer" && b.status === "completed" && !b.hasReview,
    followUp: role === "customer" && b.isHealthcare && oneTime && (b.status === "confirmed" || b.status === "completed"),
    report: b.status !== "pending" || role === "provider",
  };
}

/** Human summary of when a pending request lapses. */
export function responseDeadlineText(responseDueAt: string, now: Date = new Date()): string {
  const ms = new Date(responseDueAt).getTime() - now.getTime();
  if (ms <= 0) return "The response time has passed.";
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 48) return `Expires in ${Math.floor(hours / 24)} days if not answered.`;
  if (hours >= 1) return `Expires in ${hours} hour${hours > 1 ? "s" : ""} if not answered.`;
  return `Expires in ${Math.max(1, Math.floor(ms / 60_000))} minutes if not answered.`;
}
