"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, type DefaultValues, type FieldValues, type Path, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";
import type { ActionResult } from "@/lib/action-result";

type Options<S extends z.ZodType<FieldValues, FieldValues>, D> = {
  schema: S;
  defaultValues: DefaultValues<z.input<S>>;
  /** Receives the RAW form values; the Server Action validates them again. */
  action: (values: z.input<S>) => Promise<ActionResult<D>>;
  success?: string;
  resetOnSuccess?: boolean;
  onSuccess?: (data: D | undefined) => void;
  /** Refresh the server components after success (default true). */
  refresh?: boolean;
};

/**
 * React Hook Form + Zod on the client for instant feedback, then a Server Action
 * that re-validates and writes through Supabase. Server field errors are mapped
 * back onto the inputs; other errors go to `formError` (shown in an alert).
 */
export function useActionForm<S extends z.ZodType<FieldValues, FieldValues>, D = undefined>(opts: Options<S, D>) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<z.input<S>>({
    resolver: zodResolver(opts.schema as never) as unknown as Resolver<z.input<S>>,
    defaultValues: opts.defaultValues,
  });

  const onSubmit = form.handleSubmit(() => {
    setFormError(null);
    const values = form.getValues();
    start(async () => {
      const result = await opts.action(values);
      if (!result.ok) {
        setFormError(result.error);
        for (const [name, messages] of Object.entries(result.fieldErrors ?? {})) {
          if (messages?.[0]) form.setError(name as Path<z.input<S>>, { message: messages[0] });
        }
        return;
      }
      if (opts.success) toast.success(opts.success);
      if (opts.resetOnSuccess) form.reset(opts.defaultValues);
      opts.onSuccess?.(result.data);
      if (opts.refresh !== false) router.refresh();
    });
  });

  return { form, onSubmit, pending, formError, errors: form.formState.errors };
}
