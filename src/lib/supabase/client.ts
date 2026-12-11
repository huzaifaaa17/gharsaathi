import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/types/database";
import { supabaseUrl, supabasePublishableKey } from "@/lib/env";

/**
 * Supabase client for Client Components (runs in the browser).
 */
export function createClient() {
  return createBrowserClient<Database>(
    supabaseUrl(),
    supabasePublishableKey()
  );
}
