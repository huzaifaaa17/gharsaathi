"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Check, CheckCheck, FileText, Loader2, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { createClient } from "@/lib/supabase/client";
import { formatKarachi } from "@/lib/i18n/format";
import { cn } from "@/lib/utils";
import { loadOlderMessagesAction, sendMessageAction } from "../actions";
import {
  ATTACHMENT_ACCEPT,
  CHAT_BUCKET,
  MAX_ATTACHMENTS,
  attachmentProblem,
  chatFilePath,
  cleanFileName,
  containsCnicNumber,
  formatBytes,
  isImage,
  type AttachmentMime,
} from "../attachments";
import type { ChatAttachment, ChatMessage } from "../queries";
import { ReportDialog } from "@/features/safety/components/safety-actions";

type Props = {
  conversationId: string;
  userId: string;
  counterpartName: string;
  initial: readonly ChatMessage[];
  initialHasMore: boolean;
  initialCounterpartLastReadAt: string | null;
  /** Set when a block stops this chat: replaces the composer with this text. */
  closedReason?: string | null;
};

type MessageRow = {
  id: number;
  sender_id: string;
  body: string;
  created_at: string;
  attachment_count: number;
};

const ATTACHMENT_COLUMNS = "id, storage_path, file_name, mime_type, size_bytes";

function mergeMessages(prev: readonly ChatMessage[], incoming: readonly ChatMessage[]): ChatMessage[] {
  const byId = new Map(prev.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, { ...byId.get(m.id), ...m });
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

const dayKey = (iso: string) => formatKarachi(iso, "yyyy-MM-dd");

/**
 * Live chat. Messages are stored in Postgres and arrive through Supabase
 * Realtime; the subscription obeys the same RLS as reads, so only the two
 * participants receive them. Files go to a private bucket and are shown
 * through short-lived signed URLs.
 */
export function ChatThread({ conversationId, userId, counterpartName, initial, initialHasMore, initialCounterpartLastReadAt, closedReason }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [messages, setMessages] = useState<ChatMessage[]>([...initial]);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [counterpartReadAt, setCounterpartReadAt] = useState(initialCounterpartLastReadAt);
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sending, startSending] = useTransition();
  const [loadingOlder, startLoadingOlder] = useTransition();
  const [urls, setUrls] = useState<Record<string, string>>({});
  const log = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const stickToBottom = useRef(true);

  // Read receipt straight through Supabase: mark_conversation_read checks
  // participation itself. (A Server Action here could still be in flight after
  // the user navigates away, and then fail on the next page.)
  const active = useRef(true);
  const markRead = useCallback(() => {
    // Query builders run only when awaited / then-ed.
    if (active.current && document.visibilityState === "visible") void supabase.rpc("mark_conversation_read", { p_conversation_id: conversationId }).then(() => undefined);
  }, [supabase, conversationId]);

  // Realtime: new messages, and the other side's read pointer (read receipts).
  useEffect(() => {
    const channel = supabase
      .channel(`chat:${conversationId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
        async (payload) => {
          const m = payload.new as MessageRow;
          let attachments: ChatAttachment[] = [];
          if (m.attachment_count > 0) {
            const { data } = await supabase.from("message_attachments").select(ATTACHMENT_COLUMNS).eq("message_id", m.id).order("id");
            attachments = (data ?? []).map((a) => ({ id: a.id, path: a.storage_path, name: a.file_name, mime: a.mime_type, size: a.size_bytes }));
          }
          setMessages((prev) => mergeMessages(prev, [{ id: m.id, senderId: m.sender_id, body: m.body, createdAt: m.created_at, attachments }]));
          if (m.sender_id !== userId) markRead();
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "conversations", filter: `id=eq.${conversationId}` },
        (payload) => {
          const c = payload.new as { customer_id: string; customer_last_read_at: string | null; provider_last_read_at: string | null };
          setCounterpartReadAt(c.customer_id === userId ? c.provider_last_read_at : c.customer_last_read_at);
        },
      )
      .subscribe();
    active.current = true;
    markRead();
    const onVisible = () => markRead();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active.current = false;
      document.removeEventListener("visibilitychange", onVisible);
      void supabase.removeChannel(channel);
    };
  }, [supabase, conversationId, userId, markRead]);

  // Signed URLs (1 hour) for attachments we have not resolved yet.
  const missingPaths = useMemo(
    () => [...new Set(messages.flatMap((m) => m.attachments.map((a) => a.path)))].filter((p) => !urls[p]),
    [messages, urls],
  );
  useEffect(() => {
    if (!missingPaths.length) return;
    let cancelled = false;
    void supabase.storage
      .from(CHAT_BUCKET)
      .createSignedUrls(missingPaths, 3600)
      .then(({ data }) => {
        if (cancelled || !data) return;
        setUrls((prev) => {
          const next = { ...prev };
          for (const d of data) if (d.path && d.signedUrl) next[d.path] = d.signedUrl;
          return next;
        });
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, missingPaths]);

  // Keep the newest message in view unless the user scrolled up to read history.
  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    const el = log.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [lastId]);

  const loadOlder = () => {
    const first = messages[0];
    if (!first) return;
    startLoadingOlder(async () => {
      const el = log.current;
      const before = el ? el.scrollHeight - el.scrollTop : 0;
      const r = await loadOlderMessagesAction(conversationId, first.id);
      if (!r.ok || !r.data) return setError(r.ok ? null : r.error);
      stickToBottom.current = false;
      setMessages((prev) => mergeMessages(prev, r.data!.messages));
      setHasMore(r.data.hasMore);
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - before;
      });
    });
  };

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const picked = [...files];
    for (const f of Array.from(list)) {
      const problem = attachmentProblem(f);
      if (problem) return setError(problem);
      if (picked.length >= MAX_ATTACHMENTS) return setError(`Attach at most ${MAX_ATTACHMENTS} files.`);
      picked.push(f);
    }
    setError(null);
    setFiles(picked);
    if (fileInput.current) fileInput.current.value = "";
  };

  const send = () => {
    const text = body.trim();
    if (!text && !files.length) return;
    if (containsCnicNumber(text)) return setError("For your safety, CNIC numbers cannot be shared in chat.");
    setError(null);
    startSending(async () => {
      const uploaded: { path: string; name: string }[] = [];
      for (const f of files) {
        const path = chatFilePath(conversationId, userId, f.type as AttachmentMime, crypto.randomUUID().replaceAll("-", ""));
        const { error: upErr } = await supabase.storage.from(CHAT_BUCKET).upload(path, f, { contentType: f.type, upsert: false });
        if (upErr) {
          if (uploaded.length) await supabase.storage.from(CHAT_BUCKET).remove(uploaded.map((u) => u.path));
          return setError(`Could not upload ${f.name}. Please try again.`);
        }
        uploaded.push({ path, name: cleanFileName(f.name) });
      }
      const r = await sendMessageAction({ conversationId, body: text, attachments: uploaded });
      if (!r.ok) {
        // Unsent uploads may be removed by their uploader (storage policy).
        if (uploaded.length) await supabase.storage.from(CHAT_BUCKET).remove(uploaded.map((u) => u.path));
        return setError(r.error);
      }
      setBody("");
      setFiles([]);
      stickToBottom.current = true;
      if (r.data) setMessages((prev) => mergeMessages(prev, [r.data!]));
    });
  };

  const lastMineId = [...messages].reverse().find((m) => m.senderId === userId)?.id;
  const isSeen = (m: ChatMessage) => !!counterpartReadAt && m.createdAt <= counterpartReadAt;

  return (
    <div className="flex flex-col gap-3">
      <div
        ref={log}
        role="log"
        aria-live="polite"
        aria-label={`Messages with ${counterpartName}`}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="flex h-[60vh] min-h-72 flex-col gap-2 overflow-y-auto rounded-xl border bg-muted/30 p-3"
      >
        {hasMore && (
          <Button type="button" variant="ghost" size="sm" className="self-center" onClick={loadOlder} disabled={loadingOlder}>
            {loadingOlder ? "Loading…" : "Load earlier messages"}
          </Button>
        )}
        {messages.length === 0 && <p className="m-auto text-sm text-muted-foreground">No messages yet. Say hello!</p>}
        {messages.map((m, i) => {
          const mine = m.senderId === userId;
          const newDay = i === 0 || dayKey(messages[i - 1]!.createdAt) !== dayKey(m.createdAt);
          return (
            <div key={m.id} className="flex flex-col gap-2">
              {newDay && (
                <p className="self-center rounded-full bg-background px-3 py-0.5 text-xs text-muted-foreground shadow-xs">
                  {formatKarachi(m.createdAt, "EEEE, d MMMM yyyy")}
                </p>
              )}
              <div className={cn("flex max-w-[85%] flex-col gap-1", mine ? "items-end self-end" : "self-start")}>
                <span className="sr-only">{mine ? "You" : counterpartName}:</span>
                {m.attachments.length > 0 && (
                  <div className={cn("flex flex-wrap gap-2", mine && "justify-end")}>
                    {m.attachments.map((a) => (
                      <AttachmentView key={a.id} attachment={a} url={urls[a.path]} />
                    ))}
                  </div>
                )}
                {m.body.trim() && (
                  <p
                    className={cn(
                      "whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm",
                      mine ? "bg-primary text-primary-foreground" : "border bg-background",
                    )}
                  >
                    {m.body}
                  </p>
                )}
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <time dateTime={m.createdAt}>{formatKarachi(m.createdAt, "h:mm a")}</time>
                  {mine &&
                    (isSeen(m) ? (
                      <CheckCheck aria-label="Seen" className="size-3.5 text-primary" />
                    ) : (
                      <Check aria-label="Sent" className="size-3.5" />
                    ))}
                  {mine && m.id === lastMineId && <span>{isSeen(m) ? "Seen" : "Sent"}</span>}
                  {!mine && (
                    <ReportDialog
                      subject={{ messageId: m.id }}
                      label="Report"
                      title="Report this message"
                      defaultReason="harassment"
                      className="h-auto px-1.5 py-0.5 text-xs text-muted-foreground"
                    />
                  )}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {closedReason ? (
        <p role="status" className="rounded-2xl border bg-muted p-4 text-center">
          {closedReason}
        </p>
      ) : (
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        {files.length > 0 && (
          <ul aria-label="Files to send" className="flex flex-wrap gap-2">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg border bg-background px-2 py-1 text-xs">
                {isImage(f.type) ? <Paperclip aria-hidden className="size-3.5" /> : <FileText aria-hidden className="size-3.5" />}
                <span className="max-w-40 truncate">{f.name}</span>
                <span className="text-muted-foreground">{formatBytes(f.size)}</span>
                <button
                  type="button"
                  onClick={() => setFiles(files.filter((_, j) => j !== i))}
                  aria-label={`Remove ${f.name}`}
                  className="rounded p-0.5 hover:bg-muted"
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-2">
          <input
            ref={fileInput}
            id="chat-files"
            type="file"
            multiple
            accept={ATTACHMENT_ACCEPT}
            className="sr-only"
            onChange={(e) => addFiles(e.target.files)}
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Attach photos or PDF documents"
            onClick={() => fileInput.current?.click()}
            disabled={sending || files.length >= MAX_ATTACHMENTS}
          >
            <Paperclip aria-hidden />
          </Button>
          <label htmlFor="chat-body" className="sr-only">
            Message
          </label>
          <Textarea
            id="chat-body"
            rows={2}
            maxLength={4000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="Write a message… (Enter to send, Shift+Enter for a new line)"
            className="flex-1"
          />
          <Button type="submit" disabled={sending || (!body.trim() && !files.length)}>
            {sending ? <Loader2 aria-hidden className="animate-spin" /> : null}
            {sending ? "Sending" : "Send"}
          </Button>
        </div>
      </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Photos (JPEG, PNG, WebP) and PDFs up to 10 MB. For your safety, never share CNIC cards, CNIC numbers, bank details or
        passwords in chat — identity documents are only accepted on the verification page.
      </p>
    </div>
  );
}

function AttachmentView({ attachment: a, url }: { attachment: ChatAttachment; url?: string }) {
  if (isImage(a.mime)) {
    return url ? (
      <a href={url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-xl border bg-background">
        {/* Private file behind a short-lived signed URL, so next/image optimisation does not apply. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={a.name} className="max-h-60 max-w-60 object-cover" loading="lazy" />
      </a>
    ) : (
      <div className="flex size-40 items-center justify-center rounded-xl border bg-background text-xs text-muted-foreground">Loading photo…</div>
    );
  }
  return (
    <a
      href={url ?? "#"}
      target="_blank"
      rel="noopener noreferrer"
      aria-disabled={!url}
      className="flex items-center gap-2 rounded-xl border bg-background px-3 py-2 text-sm hover:bg-muted"
    >
      <FileText aria-hidden className="size-5 text-primary" />
      <span className="flex flex-col">
        <span className="max-w-48 truncate font-medium">{a.name}</span>
        <span className="text-xs text-muted-foreground">PDF · {formatBytes(a.size)}</span>
      </span>
    </a>
  );
}
