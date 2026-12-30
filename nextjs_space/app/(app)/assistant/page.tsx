import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { AssistantClient } from './_components/assistant-client'

export default async function AssistantPage() {
  const session = await auth()
  const member = await prisma.workspaceMember.findFirst({
    where: { userId: session?.user?.id ?? '' },
    include: { workspace: true },
  })
  const workspaceId = member?.workspaceId ?? ''
  const conversations = await prisma.conversation.findMany({
    where: { workspaceId, archived: false },
    orderBy: { updatedAt: 'desc' },
    take: 50,
  })
  return <AssistantClient initialConversations={conversations.map((c: any) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt.toISOString() }))} workspaceId={workspaceId} />
}
