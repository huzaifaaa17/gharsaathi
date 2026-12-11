import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { throwSupabaseError } from "@/lib/supabase/errors";
import { supabaseUrl, supabasePublishableKey } from "@/lib/env";

export type City = { id: number; name: string };

/**
 * Public reference data, cached on the server. Uses an anonymous client (no
 * cookies), which is allowed inside "use cache" and only sees public rows.
 */
export async function getCities(): Promise<City[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("locations");

  const supabase = createSupabaseClient(
    supabaseUrl(),
    supabasePublishableKey(),
    { auth: { persistSession: false } },
  );
  const { data, error } = await supabase
    .from("cities")
    .select("id, name")
    .order("sort_order")
    .order("name");
  if (error) throwSupabaseError(error);
  return data ?? [];
}
