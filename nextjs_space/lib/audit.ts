import { prisma } from '@/lib/db'
import { auth } from '@/auth'
import { log } from '@/lib/logger'

export async function audit(actorId: string | null, action: string, target?: string, data?: Record<string, unknown>) {
  try {
    await prisma.auditLog.create({ data: { actorId, action, target, data: data ? JSON.stringify(data) : null } })
  } catch (e) {
    log('error', 'audit.failed', { action, error: (e as Error).message })
  }
}

/** Rôle administrateur vérifié en base (jamais déduit du client). */
export async function requireAdmin(): Promise<{ id: string } | null> {
  const session = await auth()
  if (!session?.user?.id) return null
  const u = await prisma.user.findUnique({ where: { id: session.user.id }, select: { id: true, role: true } })
  return u?.role === 'admin' ? { id: u.id } : null
}
