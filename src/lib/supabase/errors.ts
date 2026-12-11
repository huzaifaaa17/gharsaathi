/**
 * Re-throwing Supabase errors from server code.
 *
 * supabase-js does not throw when a request is aborted; it returns an error
 * object whose details contain "AbortError". Next.js aborts speculative
 * renders (for example while filling a "use cache" entry in development) and
 * deliberately ignores errors named AbortError, so an aborted request is
 * re-thrown as a real AbortError instead of being logged as a failure.
 */
type SupabaseError = { message: string; details?: string | null; hint?: string | null; code?: string };

export function isAbortedRequest(error: SupabaseError): boolean {
  return /AbortError/.test(`${error.message} ${error.details ?? ""}`);
}

export function throwSupabaseError(error: SupabaseError): never {
  if (isAbortedRequest(error)) throw new DOMException("The request was aborted.", "AbortError");
  throw error;
}
