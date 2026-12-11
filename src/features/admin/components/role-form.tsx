"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { APP_ROLES, type AppRole } from "@/lib/auth/roles";
import { setRoleAction } from "../actions";
import { ROLE_LABELS, reasonField } from "../schemas";
import { useConfirm } from "@/components/shared/confirm-dialog";

/**
 * Grant or remove a role. The database refuses to let an admin remove their
 * own admin role, and records every change in the audit log. Healthcare roles
 * granted here still cannot publish services until credentials are approved.
 */
export function RoleForm({ userId, roles, isSelf }: { userId: string; roles: AppRole[]; isSelf: boolean }) {
  const id = useId();
  const router = useRouter();
  const [role, setRole] = useState<AppRole | "">("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ask = useConfirm();
  const has = role !== "" && roles.includes(role);
  const blocked = has && isSelf && role === "admin";

  const submit = async () => {
    if (!role) return setError("Choose a role.");
    const r = reasonField.safeParse(reason);
    if (!r.success) return setError(r.error.issues[0]?.message ?? "Give a reason.");
    const grant = !has;
    if (
      role === "admin" &&
      grant &&
      !(await ask({
        title: "Give this person full admin access?",
        description: "They will be able to see private verification documents and change other accounts.",
        confirmLabel: "Grant admin access",
        destructive: true,
      }))
    )
      return;
    setError(null);
    start(async () => {
      const result = await setRoleAction(userId, role, grant, { reason });
      if (!result.ok) return setError(result.error);
      toast.success(grant ? `${ROLE_LABELS[role]} role granted.` : `${ROLE_LABELS[role]} role removed.`);
      setReason("");
      setRole("");
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <Alert variant="destructive">
          <AlertDescription role="alert">{error}</AlertDescription>
        </Alert>
      )}
      <FormField id={`${id}-role`} label="Role">
        <NativeSelect id={`${id}-role`} value={role} onChange={(e) => setRole(e.target.value as AppRole | "")} className="w-full sm:w-64">
          <NativeSelectOption value="">Choose a role…</NativeSelectOption>
          {APP_ROLES.map((r) => (
            <NativeSelectOption key={r} value={r}>
              {ROLE_LABELS[r]} {roles.includes(r) ? "(has it)" : ""}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </FormField>
      <FormField id={`${id}-reason`} label="Reason" description="Kept in the audit log.">
        <Textarea id={`${id}-reason`} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </FormField>
      <Button type="button" onClick={submit} disabled={pending || blocked || !role} variant={has ? "destructive" : "default"} className="self-start">
        {pending ? "Saving…" : blocked ? "You cannot remove your own admin role" : has ? "Remove role" : "Grant role"}
      </Button>
    </div>
  );
}
