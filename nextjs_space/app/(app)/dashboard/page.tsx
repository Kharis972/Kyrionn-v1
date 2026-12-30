import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { DashboardClient } from './_components/dashboard-client'

export default async function DashboardPage() {
  const session = await auth()
  const member = await prisma.workspaceMember.findFirst({
    where: { userId: session?.user?.id ?? '' },
    include: { workspace: true },
  })
  const workspaceId = member?.workspaceId ?? ''
  const [convCount, execCount, agentCount, autoCount, recentExecs] = await Promise.all([
    prisma.conversation.count({ where: { workspaceId } }),
    prisma.agentExecution.count({ where: { workspaceId } }),
    prisma.agent.count({ where: { workspaceId } }),
    prisma.automation.count({ where: { workspaceId } }),
    prisma.agentExecution.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { id: true, title: true, status: true, createdAt: true },
    }),
  ])
  return (
    <DashboardClient
      stats={{ conversations: convCount, executions: execCount, agents: agentCount, automations: autoCount }}
      recentExecutions={recentExecs.map((e: any) => ({ id: e.id, title: e.title, status: e.status, createdAt: e.createdAt.toISOString() }))}
      userName={session?.user?.name ?? 'Utilisateur'}
    />
  )
}
