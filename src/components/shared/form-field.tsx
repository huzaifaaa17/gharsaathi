import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";

/** Label + control + description + error, wired for screen readers. */
export function FormField({
  id,
  label,
  error,
  description,
  children,
  className,
}: {
  id: string;
  label: ReactNode;
  error?: { message?: string } | string | null;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const message = typeof error === "string" ? error : error?.message;
  return (
    <Field data-invalid={!!message} className={className}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
      {description && <FieldDescription>{description}</FieldDescription>}
      {message && <FieldError>{message}</FieldError>}
    </Field>
  );
}

/** A labelled checkbox row (native input: keyboard and screen-reader friendly). */
export function CheckboxRow({ id, label, description, ...props }: { id: string; label: ReactNode; description?: ReactNode } & React.ComponentProps<"input">) {
  return (
    <div className="flex items-start gap-3">
      <input id={id} type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" {...props} />
      <div className="flex flex-col">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <Alert variant="destructive" role="alert">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
