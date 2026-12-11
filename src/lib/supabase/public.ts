import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { supabaseUrl, supabasePublishableKey } from "@/lib/env";

/**
 * Anonymous Supabase client for PUBLIC data (no cookies, publishable key only).
 * Safe inside "use cache" and only ever sees rows that RLS shows to anyone.
 */
export function createPublicClient() {
  return createSupabaseClient<Database>(
    supabaseUrl(),
    supabasePublishableKey(),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/** Public URL of an avatar in the public `avatars` bucket. */
export function avatarUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return `${supabaseUrl()}/storage/v1/object/public/avatars/${path.split("/").map(encodeURIComponent).join("/")}`;
}
