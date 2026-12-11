"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "@base-ui/react/dialog";
import { Ban, Flag, X } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useConfirm } from "@/components/shared/confirm-dialog";
import { cn } from "@/lib/utils";
import { fileReportAction } from "@/features/reports/actions";
import { REPORT_REASONS, REPORT_REASON_LABELS, type ReportReason } from "@/features/reports/schemas";
import { blockUserAction, unblockUserAction } from "../actions";

type Size = "sm" | "default";

/**
 * Block / unblock a person. Blocking stops chats, new bookings and job
 * applications between the two of you (enforced in the database). The other
 * person is not told.
 */
export function BlockUserButton({ userId, name, blocked, size = "sm", className }: { userId: string; name: string; blocked: boolean; size?: Size; className?: string }) {
  const confirm = useConfirm();
  const router = useRouter();
  const [pending, start] = useTransition();

  const onClick = async () => {
    const ok = await confirm(
      blocked
        ? { title: `Unblock ${name}?`, description: "You will be able to message and book each other again.", confirmLabel: "Unblock" }
        : {
            title: `Block ${name}?`,
            description: (
              <>
                You will not be able to message, book or hire each other. Existing bookings are not cancelled; cancel them from the booking page if
                needed. {name} is not told that you blocked them. If you feel unsafe, also report them so our team can act.
              </>
            ),
            confirmLabel: "Block",
            destructive: true,
          },
    );
    if (!ok) return;
    start(async () => {
      const r = blocked ? await unblockUserAction({ userId }) : await blockUserAction({ userId });
      if (!r.ok) toast.error(r.error);
      else {
        toast.success(blocked ? `${name} is unblocked.` : `${name} is blocked.`);
        router.refresh();
      }
    });
  };

  return (
    <Button variant={blocked ? "outline" : "ghost"} size={size} disabled={pending} onClick={onClick} className={className}>
      <Ban aria-hidden className="size-4" />
      {blocked ? "Unblock" : "Block"}
    </Button>
  );
}

export type ReportSubject = { reportedUserId?: string; bookingId?: string; reviewId?: string; messageId?: number };

/** A dialog to report a person, review or message to GharSaathi staff. */
export function ReportDialog({
  subject,
  label = "Report",
  title = "Report a problem",
  defaultReason = "safety",
  size = "sm",
  className,
}: {
  subject: ReportSubject;
  label?: string;
  title?: string;
  defaultReason?: ReportReason;
  size?: Size;
  className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>(defaultReason);
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      setError(null);
      const r = await fileReportAction({ ...subject, reason, details });
      if (!r.ok) {
        setError(r.fieldErrors?.details?.[0] ?? r.error);
        return;
      }
      toast.success("Report sent. Our team will review it and update you.");
      setDetails("");
      setOpen(false);
    });

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className={cn(buttonVariants({ variant: "ghost", size }), className)}>
        <Flag aria-hidden className="size-4" />
        {label}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-foreground/40 transition-opacity data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[min(94vw,32rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-2xl bg-card p-6 shadow-2xl transition-all data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0">
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="text-xl font-bold">{title}</Dialog.Title>
            <Dialog.Close className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="Close">
              <X aria-hidden className="size-5" />
            </Dialog.Close>
          </div>
          <Dialog.Description className="text-muted-foreground">
            Only GharSaathi staff see reports. The person you report is not told who reported them. If someone is in danger, call Police 15 or Rescue
            1122 first.
          </Dialog.Description>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-reason`}>What happened?</Label>
            <NativeSelect id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value as ReportReason)}>
              {REPORT_REASONS.filter((r) => r !== "employment_terms").map((r) => (
                <NativeSelectOption key={r} value={r}>
                  {REPORT_REASON_LABELS[r]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-details`}>Details</Label>
            <Textarea
              id={`${id}-details`}
              rows={4}
              maxLength={2000}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={`${id}-hint`}
            />
            <p id={`${id}-hint`} className={cn("text-sm", error ? "font-medium text-destructive" : "text-muted-foreground")} role={error ? "alert" : undefined}>
              {error ?? "At least 10 characters. Do not include CNIC numbers or home addresses."}
            </p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Dialog.Close className={buttonVariants({ variant: "outline" })}>Cancel</Dialog.Close>
            <Button onClick={submit} disabled={pending || details.trim().length < 10}>
              Send report
            </Button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
