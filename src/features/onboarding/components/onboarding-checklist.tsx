import Link from "next/link";
import { CheckCircle2, CircleAlert, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { cn } from "@/lib/utils";
import type { Onboarding, StepState } from "../status";

const STATE_ICON: Partial<Record<StepState, typeof CheckCircle2>> = {
  action_needed: CircleAlert,
  in_review: Clock,
  done: CheckCircle2,
};

const STATE_BADGE: Record<StepState, "secondary" | "destructive" | "success" | "highlight"> = {
  todo: "highlight",
  action_needed: "destructive",
  in_review: "secondary",
  done: "success",
};

/** Progress across the required steps (in review counts as submitted). */
export function OnboardingProgress({ onboarding, label }: { onboarding: Onboarding; label: string }) {
  const required = onboarding.steps.filter((s) => !s.optional);
  const done = required.filter((s) => s.state === "done" || s.state === "in_review").length;
  const pct = required.length ? Math.round((done / required.length) * 100) : 100;
  return (
    <div className="flex flex-col gap-2 rounded-2xl border bg-card p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold">{label}</p>
        <p className="text-muted-foreground">
          {done} of {required.length}
        </p>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={required.length}
        aria-valuenow={done}
        className="h-3 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function OnboardingChecklist({ onboarding, dict }: { onboarding: Onboarding; dict: Dictionary["onboarding"] }) {
  return (
    <ol className="flex flex-col gap-4">
      {onboarding.steps.map((step, i) => {
        const Icon = STATE_ICON[step.state];
        const text = dict.steps[step.key];
        const actionLabel = step.state === "todo" ? dict.start : step.state === "action_needed" ? dict.fix : dict.view;
        const primary = step.state === "todo" || step.state === "action_needed";
        return (
          <li
            key={step.key}
            className={cn(
              "flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm sm:flex-row sm:items-center",
              step.state === "action_needed" && "border-destructive/40",
              step.state === "done" && "bg-success-soft/40",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "flex size-12 shrink-0 items-center justify-center rounded-full text-lg font-bold",
                step.state === "done" ? "bg-success text-white" : step.state === "action_needed" ? "bg-destructive text-white" : primary ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
              )}
            >
              {Icon ? <Icon className="size-6" /> : i + 1}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold">
                  <span className="sr-only">Step {i + 1}: </span>
                  {text.title}
                </h2>
                <Badge variant={STATE_BADGE[step.state]}>{dict.states[step.state]}</Badge>
                {step.optional && <Badge variant="outline">{dict.optional}</Badge>}
              </div>
              <p className="text-muted-foreground">{text.body}</p>
            </div>
            <Link href={step.href} className={cn(buttonVariants({ variant: primary ? "default" : "outline", size: "lg" }), "w-full sm:w-auto")}>
              {actionLabel}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
