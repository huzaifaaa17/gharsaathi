import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageLoading } from "@/components/shared/page-loading";
import { UserAvatar } from "@/components/shared/user-avatar";
import { AccountStatusBadge } from "@/components/shared/account-status-badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { requireUser } from "@/lib/auth/session";
import { getConversation } from "@/features/messaging/queries";
import { ChatThread } from "@/features/messaging/components/chat-thread";
import { getContactState } from "@/features/safety/queries";
import { BlockUserButton, ReportDialog } from "@/features/safety/components/safety-actions";
import { SafetyNotice } from "@/features/safety/components/emergency-contacts";

export const metadata: Metadata = { title: "Conversation" };

export default function ConversationPage({ params }: PageProps<"/[lang]/messages/[conversationId]">) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6">
      <Link href="/messages" className="w-fit text-sm text-primary underline-offset-4 hover:underline">
        ← All messages
      </Link>
      <Suspense fallback={<PageLoading />}>
        <Conversation params={params} />
      </Suspense>
    </div>
  );
}

async function Conversation({ params }: { params: PageProps<"/[lang]/messages/[conversationId]">["params"] }) {
  const user = await requireUser();
  const { conversationId } = await params;
  const data = await getConversation(conversationId);
  if (!data) notFound();
  const { conversation, messages, hasMore, counterpartLastReadAt } = data;
  const contact = await getContactState(conversation.counterpartId);
  const name = conversation.counterpartName;
  const closedReason = contact.canContact
    ? null
    : contact.deleted
      ? "This person deleted their account. You can still read your past messages."
      : contact.iBlocked
      ? `You blocked ${name}. Unblock them to send messages again.`
      : "You can no longer send messages in this conversation.";
  return (
    <>
      <header className="flex flex-wrap items-center gap-3">
        <UserAvatar name={name} url={conversation.counterpartAvatarUrl} />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <h1 className="min-w-0 text-xl font-semibold">{name}</h1>
          <AccountStatusBadge status={conversation.counterpartStatus} />
        </div>
        <div className="flex flex-wrap gap-1">
          <ReportDialog subject={{ reportedUserId: conversation.counterpartId }} label="Report" title={`Report ${name}`} defaultReason="harassment" />
          <BlockUserButton userId={conversation.counterpartId} name={name} blocked={contact.iBlocked} />
        </div>
      </header>
      {conversation.counterpartStatus === "suspended" && (
        <Alert>
          <AlertDescription>This account is suspended by GharSaathi. {name} cannot reply until the suspension ends.</AlertDescription>
        </Alert>
      )}
      <SafetyNotice />
      <ChatThread
        conversationId={conversation.id}
        userId={user.id}
        counterpartName={conversation.counterpartName}
        initial={messages}
        initialHasMore={hasMore}
        initialCounterpartLastReadAt={counterpartLastReadAt}
        closedReason={closedReason}
      />
    </>
  );
}
