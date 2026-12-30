import { prisma } from '@/lib/db'
import { auth } from '@/auth'

import { isOwnerEmail } from '@/lib/owner-email'
export { OWNER_ADMIN_EMAIL, isOwnerEmail } from '@/lib/owner-email'

/** Vérifié en base à chaque appel (jamais déduit du client). */
export async function requireOwner(): Promise<{ id: string } | null> {
  const session = await auth()
  if (!session?.user?.id) return null
  const u = await prisma.user.findUnique({ where: { id: session.user.id }, select: { id: true, email: true } })
  return u && isOwnerEmail(u.email) ? { id: u.id } : null
}
