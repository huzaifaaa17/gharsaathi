import { describe, expect, it } from "vitest";
import { applySchema, jobPostSchema, offerSchema } from "./schemas";

const UUID = "33333333-3333-4333-8333-333333333333";
const job = {
  title: "Live-in cook and housekeeper",
  categoryIds: ["1", "2"],
  engagementType: "live_in",
  monthlySalary: "40000",
  cityId: "1",
  areaName: "  DHA   Phase 5 ",
  workingDays: ["1", "2", "3", "4", "5", "6"],
  weeklyHoliday: "0",
  dailyStartTime: "",
  dailyEndTime: "",
  accommodation: true,
  roomDetails: "Separate room",
  meals: true,
  foodDetails: "Three meals",
  startDate: "2027-01-01",
  durationMonths: "",
  responsibilities: "Cooking for a family of four and keeping the house clean.",
} as const;

describe("jobPostSchema", () => {
  it("accepts a live-in job and normalises the area", () => {
    const r = jobPostSchema.safeParse(job);
    expect(r.success).toBe(true);
    expect(r.data?.areaName).toBe("DHA Phase 5");
    expect(r.data?.weeklyHoliday).toBe(0);
    expect(r.data?.durationMonths).toBeNull();
  });

  it("requires accommodation for live-in jobs", () => {
    expect(jobPostSchema.safeParse({ ...job, accommodation: false }).success).toBe(false);
  });

  it("requires daily hours for permanent and part-time jobs", () => {
    expect(jobPostSchema.safeParse({ ...job, engagementType: "permanent" }).success).toBe(false);
    expect(jobPostSchema.safeParse({ ...job, engagementType: "permanent", dailyStartTime: "09:00", dailyEndTime: "18:00" }).success).toBe(true);
    expect(jobPostSchema.safeParse({ ...job, engagementType: "permanent", dailyStartTime: "18:00", dailyEndTime: "09:00" }).success).toBe(false);
  });

  it("rejects a holiday on a working day, tiny salaries and hourly types", () => {
    expect(jobPostSchema.safeParse({ ...job, weeklyHoliday: "3" }).success).toBe(false);
    expect(jobPostSchema.safeParse({ ...job, monthlySalary: "500" }).success).toBe(false);
    expect(jobPostSchema.safeParse({ ...job, engagementType: "one_time" }).success).toBe(false);
  });
});

describe("applySchema and offerSchema", () => {
  it("treats empty salary fields as not given", () => {
    expect(applySchema.parse({ jobId: UUID, expectedSalary: " " }).expectedSalary).toBeNull();
    expect(offerSchema.parse({ applicationId: UUID, addressId: UUID, monthlySalary: "", startDate: "" })).toMatchObject({ monthlySalary: null, startDate: null });
  });

  it("requires a work address for an offer", () => {
    expect(offerSchema.safeParse({ applicationId: UUID, addressId: "", monthlySalary: "", startDate: "" }).success).toBe(false);
  });
});
