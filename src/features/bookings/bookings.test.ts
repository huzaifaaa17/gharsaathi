import { describe, expect, it } from "vitest";
import { bookingActions, responseDeadlineText, type BookingFacts } from "./status";
import { employmentRequestSchema, oneTimeRequestSchema, packageRequestSchema, reviewSchema } from "./schemas";

const NOW = new Date("2026-12-11T06:00:00Z");
const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const UUID = "33333333-3333-4333-8333-333333333333";

const facts = (over: Partial<BookingFacts> = {}): BookingFacts => ({
  status: "pending",
  engagementType: "one_time",
  isHealthcare: false,
  startsAt: "2026-12-12T05:00:00Z",
  endsAt: "2026-12-12T08:00:00Z",
  responseDueAt: "2026-12-13T06:00:00Z",
  packageId: null,
  proposedStartsAt: null,
  proposedBy: null,
  rescheduleCount: 0,
  paymentStatus: "unpaid",
  hasReview: false,
  noticeGiven: false,
  ...over,
});

describe("bookingActions", () => {
  it("lets only the provider answer an open request", () => {
    expect(bookingActions(facts(), "provider", ME, NOW).accept).toBe(true);
    expect(bookingActions(facts(), "customer", ME, NOW).accept).toBe(false);
  });

  it("closes requests after the response deadline", () => {
    const a = bookingActions(facts({ responseDueAt: "2026-12-11T05:00:00Z" }), "provider", ME, NOW);
    expect(a.accept).toBe(false);
    expect(a.decline).toBe(false);
  });

  it("moves a customer's pending request directly but proposes changes otherwise", () => {
    expect(bookingActions(facts(), "customer", ME, NOW).rescheduleIsDirect).toBe(true);
    expect(bookingActions(facts({ status: "confirmed" }), "customer", ME, NOW).rescheduleIsDirect).toBe(false);
    expect(bookingActions(facts({ status: "confirmed" }), "provider", ME, NOW).rescheduleIsDirect).toBe(false);
  });

  it("does not let you answer your own proposal", () => {
    const mine = facts({ status: "confirmed", proposedStartsAt: "2026-12-12T09:00:00Z", proposedBy: ME });
    expect(bookingActions(mine, "customer", ME, NOW).answerProposal).toBe(false);
    expect(bookingActions(mine, "customer", ME, NOW).reschedule).toBe(false);
    expect(bookingActions({ ...mine, proposedBy: OTHER }, "customer", ME, NOW).answerProposal).toBe(true);
  });

  it("requires a reason to cancel a confirmed booking and uses package cancel for packages", () => {
    expect(bookingActions(facts({ status: "confirmed" }), "customer", ME, NOW).cancelNeedsReason).toBe(true);
    const pkg = bookingActions(facts({ packageId: UUID }), "customer", ME, NOW);
    expect(pkg.cancel).toBe(false);
    expect(pkg.cancelPackage).toBe(true);
  });

  it("completes only started one-time bookings, by the provider", () => {
    const started = facts({ status: "confirmed", startsAt: "2026-12-11T05:00:00Z" });
    expect(bookingActions(started, "provider", ME, NOW).complete).toBe(true);
    expect(bookingActions(started, "customer", ME, NOW).complete).toBe(false);
    expect(bookingActions(facts({ status: "confirmed" }), "provider", ME, NOW).complete).toBe(false);
  });

  it("gives notice on employment, not visits", () => {
    expect(bookingActions(facts({ status: "confirmed", engagementType: "live_in", endsAt: null }), "provider", ME, NOW).giveNotice).toBe(true);
    expect(bookingActions(facts({ status: "confirmed" }), "provider", ME, NOW).giveNotice).toBe(false);
  });

  it("allows a review once per completed booking and follow-ups for healthcare", () => {
    expect(bookingActions(facts({ status: "completed" }), "customer", ME, NOW).review).toBe(true);
    expect(bookingActions(facts({ status: "completed", hasReview: true }), "customer", ME, NOW).review).toBe(false);
    expect(bookingActions(facts({ status: "completed", isHealthcare: true }), "customer", ME, NOW).followUp).toBe(true);
    expect(bookingActions(facts({ status: "completed" }), "customer", ME, NOW).followUp).toBe(false);
  });
});

describe("responseDeadlineText", () => {
  it("describes the time left", () => {
    expect(responseDeadlineText("2026-12-13T06:00:00Z", NOW)).toMatch(/2 days/);
    expect(responseDeadlineText("2026-12-11T09:00:00Z", NOW)).toMatch(/3 hours/);
    expect(responseDeadlineText("2026-12-11T06:10:00Z", NOW)).toMatch(/10 minutes/);
    expect(responseDeadlineText("2026-12-11T05:00:00Z", NOW)).toMatch(/passed/);
  });
});

describe("booking request schemas", () => {
  it("converts the start time to an instant", () => {
    const r = oneTimeRequestSchema.safeParse({ serviceId: UUID, startsAt: "2026-12-20T10:00", quantity: "3", addressId: UUID });
    expect(r.success).toBe(true);
    expect(r.data?.startsAt).toBe("2026-12-20T05:00:00.000Z");
  });

  it("rejects packages with duplicate session times", () => {
    const r = packageRequestSchema.safeParse({ serviceId: UUID, sessionStarts: ["2026-12-20T10:00", "2026-12-20T10:00"], addressId: UUID });
    expect(r.success).toBe(false);
  });

  const employment = {
    serviceId: UUID,
    liveIn: true,
    startDate: "2027-01-01",
    endDate: "",
    workingDays: ["1", "2", "3", "4", "5", "6"],
    weeklyHoliday: "0",
    dailyStartTime: "",
    dailyEndTime: "",
    accommodation: true,
    roomDetails: "Own room",
    meals: true,
    foodDetails: "",
    duties: "Cooking and cleaning",
    trialPeriodDays: "7",
    noticePeriodDays: "15",
    annualLeaveDays: "14",
    addressId: UUID,
  };

  it("requires accommodation for live-in and hours for other arrangements", () => {
    expect(employmentRequestSchema.safeParse(employment).success).toBe(true);
    expect(employmentRequestSchema.safeParse({ ...employment, accommodation: false }).success).toBe(false);
    expect(employmentRequestSchema.safeParse({ ...employment, liveIn: false }).success).toBe(false);
    expect(employmentRequestSchema.safeParse({ ...employment, liveIn: false, dailyStartTime: "09:00", dailyEndTime: "17:00" }).success).toBe(true);
  });

  it("does not allow the weekly holiday to be a working day", () => {
    expect(employmentRequestSchema.safeParse({ ...employment, weeklyHoliday: "1" }).success).toBe(false);
  });

  it("limits ratings to 1-5 stars", () => {
    expect(reviewSchema.safeParse({ bookingId: UUID, rating: "6" }).success).toBe(false);
    expect(reviewSchema.safeParse({ bookingId: UUID, rating: "5" }).success).toBe(true);
  });
});
