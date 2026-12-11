import { Check, Circle } from "lucide-react";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { passwordChecks } from "../schemas";

/** Live password rule checklist. Guidance only; the server validates again. */
export function PasswordChecklist({ value, rules }: { value: string; rules: Dictionary["auth"]["passwordRules"] }) {
  const checks = passwordChecks(value);
  return (
    <ul className="grid gap-1 text-sm sm:grid-cols-2" aria-live="polite">
      {(Object.keys(rules) as (keyof typeof rules)[]).map((key) => (
        <li key={key} className={checks[key] ? "flex items-center gap-2 text-primary" : "flex items-center gap-2 text-muted-foreground"}>
          {checks[key] ? <Check aria-hidden className="size-4" /> : <Circle aria-hidden className="size-4" />}
          <span>
            {rules[key]}
            <span className="sr-only">{checks[key] ? " ✓" : ""}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
