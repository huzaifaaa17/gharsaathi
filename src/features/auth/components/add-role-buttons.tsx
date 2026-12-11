"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { requestRoleAction } from "../actions";
import type { SignupRole } from "../schemas";

/** Lets a user add another self-service role. The server and database re-check everything. */
export function AddRoleButtons({
  missing,
  dict,
  errors,
}: {
  missing: SignupRole[];
  dict: Dictionary["auth"]["roles"];
  errors: Dictionary["errors"];
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (missing.length === 0) return null;

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <ul className="flex flex-col gap-2">
        {missing.map((role) => (
          <li key={role}>
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={pending}
              className="w-full justify-start"
              onClick={() =>
                startTransition(async () => {
                  setError(null);
                  // Success redirects to onboarding (new roles may need credentials).
                  const result = await requestRoleAction({ role });
                  if (!result.ok) setError(errors[result.error]);
                })
              }
            >
              + {dict[role]}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
