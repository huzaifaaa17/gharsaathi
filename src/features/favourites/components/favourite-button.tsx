"use client";

import { useOptimistic, useTransition } from "react";
import { Heart } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { setFavouriteAction } from "../actions";

export function FavouriteButton({ providerId, saved }: { providerId: string; saved: boolean }) {
  const [pending, start] = useTransition();
  const [optimistic, setOptimistic] = useOptimistic(saved);
  return (
    <Button
      type="button"
      variant="outline"
      aria-pressed={optimistic}
      disabled={pending}
      onClick={() =>
        start(async () => {
          setOptimistic(!optimistic);
          const r = await setFavouriteAction(providerId, !optimistic);
          if (!r.ok) toast.error(r.error);
          else toast.success(optimistic ? "Removed from favourites." : "Saved to favourites.");
        })
      }
    >
      <Heart aria-hidden className={optimistic ? "fill-primary text-primary" : ""} />
      {optimistic ? "Saved" : "Save"}
    </Button>
  );
}
