import "server-only";
import { createClient } from "@/lib/supabase/server";
import { avatarUrl } from "@/lib/supabase/public";
import { requireUser } from "@/lib/auth/session";
import type { EngagementType } from "@/features/services/labels";
import type { JobApplicationStatus, JobPostStatus } from "./schemas";

export type JobTerms = {
  title: string;
  categoryIds: number[];
  engagementType: EngagementType;
  monthlySalaryPkr: number;
  cityName: string;
  areaName: string;
  workingDays: number[];
  weeklyHoliday: number | null;
  dailyStartTime: string | null;
  dailyEndTime: string | null;
  accommodationProvided: boolean;
  roomDetails: string | null;
  mealsProvided: boolean;
  foodDetails: string | null;
  startDate: string;
  durationMonths: number | null;
  responsibilities: string;
};

export type MyJobPost = JobTerms & { id: string; status: JobPostStatus; cityId: number; createdAt: string; applicants: number };
export type OpenJob = JobTerms & { id: string; postedAt: string; myStatus: JobApplicationStatus | null };
export type MyApplication = {
  id: string;
  status: JobApplicationStatus;
  bookingId: string | null;
  appliedAt: string;
  jobId: string;
  title: string;
  engagementType: EngagementType;
  monthlySalaryPkr: number;
  cityName: string;
  areaName: string;
  startDate: string;
  jobStatus: JobPostStatus;
};
export type Applicant = {
  id: string;
  workerId: string;
  status: JobApplicationStatus;
  coverNote: string | null;
  expectedSalaryPkr: number | null;
  appliedAt: string;
  bookingId: string | null;
  name: string;
  avatarUrl: string | null;
  headline: string;
  yearsExperience: number;
  ratingAvg: number;
  ratingCount: number;
  identityVerified: boolean;
  policeVerified: boolean;
  acceptsLiveIn: boolean;
};

type PostRow = {
  id: string;
  status: JobPostStatus;
  title: string;
  category_ids: number[];
  engagement_type: EngagementType;
  monthly_salary_pkr: number;
  city_id: number;
  area_name: string;
  working_days: number[];
  weekly_holiday: number | null;
  daily_start_time: string | null;
  daily_end_time: string | null;
  accommodation_provided: boolean;
  room_details: string | null;
  meals_provided: boolean;
  food_details: string | null;
  start_date: string;
  duration_months: number | null;
  responsibilities: string;
  created_at: string;
  cities: { name: string } | null;
};

const POST_COLUMNS =
  "id, status, title, category_ids, engagement_type, monthly_salary_pkr, city_id, area_name, working_days, weekly_holiday, daily_start_time, daily_end_time, accommodation_provided, room_details, meals_provided, food_details, start_date, duration_months, responsibilities, created_at, cities(name)";

const toPost = (r: PostRow, applicants = 0): MyJobPost => ({
  id: r.id,
  status: r.status,
  cityId: r.city_id,
  createdAt: r.created_at,
  applicants,
  title: r.title,
  categoryIds: r.category_ids,
  engagementType: r.engagement_type,
  monthlySalaryPkr: r.monthly_salary_pkr,
  cityName: r.cities?.name ?? "",
  areaName: r.area_name,
  workingDays: r.working_days,
  weeklyHoliday: r.weekly_holiday,
  dailyStartTime: r.daily_start_time,
  dailyEndTime: r.daily_end_time,
  accommodationProvided: r.accommodation_provided,
  roomDetails: r.room_details,
  mealsProvided: r.meals_provided,
  foodDetails: r.food_details,
  startDate: r.start_date,
  durationMonths: r.duration_months,
  responsibilities: r.responsibilities,
});

/** The customer's own job posts (RLS: owner or admin). */
export async function getMyJobPosts(): Promise<MyJobPost[]> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase.from("job_posts").select(POST_COLUMNS).eq("customer_id", user.id).order("created_at", { ascending: false }).returns<PostRow[]>();
  const posts = data ?? [];
  const { data: apps } = posts.length
    ? await supabase.from("job_applications").select("job_id, status").in("job_id", posts.map((p) => p.id)).neq("status", "withdrawn")
    : { data: [] };
  const counts = new Map<string, number>();
  for (const a of apps ?? []) counts.set(a.job_id, (counts.get(a.job_id) ?? 0) + 1);
  return posts.map((p) => toPost(p, counts.get(p.id) ?? 0));
}

export async function getMyJobPost(id: string): Promise<MyJobPost | null> {
  const user = await requireUser();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("job_posts").select(POST_COLUMNS).eq("id", id).eq("customer_id", user.id).maybeSingle().returns<PostRow>();
  return data ? toPost(data) : null;
}

export async function listApplicants(jobId: string): Promise<Applicant[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_job_applicants", { p_job_id: jobId });
  if (error) return [];
  return (data ?? []).map((a) => ({
    id: a.application_id,
    workerId: a.worker_id,
    status: a.status,
    coverNote: a.cover_note,
    expectedSalaryPkr: a.expected_salary_pkr,
    appliedAt: a.applied_at,
    bookingId: a.booking_id,
    name: a.display_name,
    avatarUrl: avatarUrl(a.avatar_path),
    headline: a.headline,
    yearsExperience: a.years_experience,
    ratingAvg: Number(a.rating_avg),
    ratingCount: a.rating_count,
    identityVerified: a.identity_verified,
    policeVerified: a.police_verified,
    acceptsLiveIn: a.accepts_live_in,
  }));
}

/** Open jobs for house helpers: terms and general location only (no employer identity). */
export async function listOpenJobs(filters: { cityId?: number; engagementType?: EngagementType; minSalary?: number }): Promise<OpenJob[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_open_jobs", {
    p_city_id: filters.cityId,
    p_engagement_type: filters.engagementType,
    p_min_salary: filters.minSalary,
    p_limit: 50,
  });
  if (error) return [];
  return (data ?? []).map((j) => ({
    id: j.id,
    postedAt: j.posted_at,
    myStatus: j.my_application_status,
    title: j.title,
    categoryIds: j.category_ids,
    engagementType: j.engagement_type,
    monthlySalaryPkr: j.monthly_salary_pkr,
    cityName: j.city_name,
    areaName: j.area_name,
    workingDays: j.working_days,
    weeklyHoliday: j.weekly_holiday,
    dailyStartTime: j.daily_start_time,
    dailyEndTime: j.daily_end_time,
    accommodationProvided: j.accommodation_provided,
    roomDetails: j.room_details,
    mealsProvided: j.meals_provided,
    foodDetails: j.food_details,
    startDate: j.start_date,
    durationMonths: j.duration_months,
    responsibilities: j.responsibilities,
  }));
}

export async function listMyApplications(): Promise<MyApplication[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_my_job_applications");
  if (error) return [];
  return (data ?? []).map((a) => ({
    id: a.application_id,
    status: a.status,
    bookingId: a.booking_id,
    appliedAt: a.applied_at,
    jobId: a.job_id,
    title: a.title,
    engagementType: a.engagement_type,
    monthlySalaryPkr: a.monthly_salary_pkr,
    cityName: a.city_name,
    areaName: a.area_name,
    startDate: a.start_date,
    jobStatus: a.job_status,
  }));
}
