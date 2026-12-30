import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { AutomationsClient } from './_components/automations-client'

export default async function AutomationsPage() {
  const session = await auth()
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session?.user?.id ?? '' } })
  const workspaceId = member?.workspaceId ?? ''
  const automations = await prisma.automation.findMany({
    where: { workspaceId },
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { jobs: true } } },
  })
  return <AutomationsClient initialAutomations={automations.map((a: any) => ({ ...a, createdAt: a.createdAt.toISOString(), updatedAt: a.updatedAt.toISOString(), lastRunAt: a.lastRunAt?.toISOString() ?? null, nextRunAt: a.nextRunAt?.toISOString() ?? null, jobCount: a._count?.jobs ?? 0 }))} workspaceId={workspaceId} />
}
