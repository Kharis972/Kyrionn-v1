import { auth } from '@/auth'
import { prisma } from '@/lib/db'

export async function getSessionAndWorkspace() {
  const session = await auth()
  if (!session?.user?.id) return { session: null, workspace: null, member: null }
  const member = await prisma.workspaceMember.findFirst({
    where: { userId: session.user.id },
    include: { workspace: true },
    orderBy: { createdAt: 'asc' },
  })
  return { session, workspace: member?.workspace ?? null, member: member ?? null }
}
