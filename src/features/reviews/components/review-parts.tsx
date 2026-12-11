import { MessageSquareReply } from "lucide-react";
import { formatKarachi } from "@/lib/i18n/format";

/** The provider's public reply under a review. */
export function ProviderReply({ reply, repliedAt, name = "Provider" }: { reply: string; repliedAt: string | null; name?: string }) {
  return (
    <div className="flex gap-3 rounded-xl border-s-4 border-primary bg-primary-soft/50 p-4">
      <MessageSquareReply aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
      <div className="flex flex-col gap-1">
        <p className="text-sm font-semibold">
          Reply from {name}
          {repliedAt && <span className="font-normal text-muted-foreground"> · {formatKarachi(repliedAt, "d MMM yyyy")}</span>}
        </p>
        <p>{reply}</p>
      </div>
    </div>
  );
}
