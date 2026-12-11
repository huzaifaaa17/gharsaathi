/**
 * Shared result type for Server Actions and the mapping from database errors
 * to messages people can act on. Pure module (no server-only imports).
 */
export type FieldErrors = Record<string, string[] | undefined>;

export type ActionResult<T = undefined> =
  | { ok: true; data?: T }
  | { ok: false; error: string; fieldErrors?: FieldErrors };

export const invalid = (fieldErrors: FieldErrors): { ok: false; error: string; fieldErrors: FieldErrors } => ({
  ok: false,
  error: "Please fix the highlighted fields.",
  fieldErrors,
});

export const failure = (error: string): { ok: false; error: string } => ({ ok: false, error });

type DbError = { code?: string; message: string };

/**
 * Our SECURITY DEFINER functions raise these codes with messages written for
 * people (they never include private data), so those messages are shown as is.
 * Anything else (RLS, constraint names, internal errors) gets a generic text.
 */
const READABLE_CODES = new Set(["22023", "55000", "GS001", "GS002", "GS003", "GS004", "GS005"]);

const FALLBACK: Record<string, string> = {
  GS001: "Identity verification is required first. Verify your CNIC from your account page.",
  GS002: "This service is not available. The provider may not be verified for it.",
  GS003: "The provider is not available at that time.",
  GS004: "That time is already booked. Please choose another time.",
  GS005: "You cannot contact this person.",
  "42501": "You are not allowed to do this.",
  "23505": "This already exists.",
  "23514": "Some details are missing or not allowed.",
  "23P01": "That time is already booked. Please choose another time.",
  P0002: "Not found.",
};

export function dbErrorMessage(error: DbError, overrides: Partial<Record<string, string>> = {}): string {
  const code = error.code ?? "";
  if (overrides[code]) return overrides[code]!;
  if (READABLE_CODES.has(code) && error.message && !/[a-z_]+\.[a-z_]+/.test(error.message)) return error.message;
  return FALLBACK[code] ?? "Something went wrong. Please try again.";
}

export const dbFailure = (error: DbError, overrides?: Partial<Record<string, string>>) => failure(dbErrorMessage(error, overrides));
