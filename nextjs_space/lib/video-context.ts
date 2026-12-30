import { prisma } from '@/lib/db'
import { getSessionAndWorkspace } from '@/lib/workspace'
import { videoAccess } from '@/lib/video'

/** Session + espace + droits Vidéo IA (rôle admin lu en base, jamais depuis le client). */
export async function videoContext() {
  const { session, workspace, member } = await getSessionAndWorkspace()
  if (!session?.user?.id || !workspace || !member) return null
  const u = await prisma.user.findUnique({ where: { id: session.user.id }, select: { role: true } })
  const isPlatformAdmin = u?.role === 'admin'
  return { userId: session.user.id, workspace, member, isPlatformAdmin, access: videoAccess(workspace, isPlatformAdmin) }
}
