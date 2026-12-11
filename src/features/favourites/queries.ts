import "server-only";
import { createClient } from "@/lib/supabase/server";
import { avatarUrl } from "@/lib/supabase/public";
import { requireUser } from "@/lib/auth/session";

export type Favourite = {
  providerId: string;
  name: string;
  avatarUrl: string | null;
  headline: string | null;
  areaName: string | null;
  /** False when the provider is no longer listed / verified (their profile is then hidden). */
  available: boolean;
  savedAt: string;
};

export async function getMyFavourites(): Promise<Favourite[]> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: favs } = await supabase
    .from("favourites")
    .select("provider_id, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });
  const ids = (favs ?? []).map((f) => f.provider_id);
  if (!ids.length) return [];
  const [{ data: profiles }, { data: pps }] = await Promise.all([
    supabase.from("profiles").select("id, display_name, avatar_path, area_name").in("id", ids),
    supabase.from("provider_profiles").select("user_id, headline").in("user_id", ids),
  ]);
  const p = new Map((profiles ?? []).map((x) => [x.id, x]));
  const h = new Map((pps ?? []).map((x) => [x.user_id, x.headline]));
  return (favs ?? []).map((f) => {
    const prof = p.get(f.provider_id);
    return {
      providerId: f.provider_id,
      name: prof?.display_name ?? "Provider no longer available",
      avatarUrl: avatarUrl(prof?.avatar_path),
      headline: h.get(f.provider_id) ?? null,
      areaName: prof?.area_name ?? null,
      available: !!prof && h.has(f.provider_id),
      savedAt: f.created_at,
    };
  });
}
