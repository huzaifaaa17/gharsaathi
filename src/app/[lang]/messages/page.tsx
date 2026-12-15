import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyState, PageHeader } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { requireUser } from "@/lib/auth/session";
import { listConversations } from "@/features/messaging/queries";
import { ConversationList } from "@/features/messaging/components/conversation-list";

export const metadata: Metadata = { title: "Messages" };

export default function MessagesPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:py-10">
      <PageHeader title="Messages" description="Only you and the other person can read a conversation. Never share your CNIC, bank details or passwords in chat." />
      <Suspense fallback={<PageLoading />}>
        <Conversations />
      </Suspense>
    </div>
  );
}

async function Conversations() {
  const [user, conversations] = await Promise.all([requireUser(), listConversations()]);
  if (!conversations.length) {
    return <EmptyState title="No messages yet">Start a conversation from a provider&apos;s profile or a booking.</EmptyState>;
  }
  return <ConversationList userId={user.id} conversations={conversations} />;
}
