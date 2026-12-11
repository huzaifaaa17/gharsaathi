/**
 * Pure helpers for notifications (no server-only imports, safe in tests and
 * client components).
 */

export type NotificationCategory = "booking" | "message" | "verification" | "review" | "safety" | "job" | "listing" | "other";

const PREFIX_CATEGORY: Record<string, NotificationCategory> = {
  booking: "booking",
  message: "message",
  identity: "verification",
  credential: "verification",
  police: "verification",
  review: "review",
  report: "safety",
  job: "job",
  listing: "listing",
  service: "listing",
};

export function notificationCategory(type: string): NotificationCategory {
  return PREFIX_CATEGORY[type.split(".")[0] ?? ""] ?? "other";
}

export const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  booking: "Bookings",
  message: "Messages",
  verification: "Verification",
  review: "Reviews",
  safety: "Safety",
  job: "Jobs",
  listing: "Your listing",
  other: "Other",
};

/**
 * Only same-site relative links are followed. The database already enforces
 * a leading "/", this also rejects protocol-relative ("//evil") and
 * backslash tricks in case a row was written some other way.
 */
export function safeNotificationLink(link: string | null | undefined): string | null {
  if (!link) return null;
  if (!link.startsWith("/") || link.startsWith("//") || link.includes("\\")) return null;
  return link;
}

/** "3" / "99+" for badges. */
export function badgeCount(n: number): string {
  return n > 99 ? "99+" : String(n);
}

/** Toasts for new notifications: messages have their own live toast. */
export function shouldToast(type: string): boolean {
  return notificationCategory(type) !== "message";
}

export const NOTIFICATION_FILTERS = ["all", "unread"] as const;
export type NotificationFilter = (typeof NOTIFICATION_FILTERS)[number];
export function parseNotificationFilter(v: unknown): NotificationFilter {
  return v === "unread" ? "unread" : "all";
}
