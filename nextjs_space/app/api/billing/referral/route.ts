export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { randomBytes } from 'crypto'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'

/** Génère (une fois) le code de parrainage de l'utilisateur connecté. */
export async function POST() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { referralCode: true } })
  if (user?.referralCode) return NextResponse.json({ code: user.referralCode })
  for (let i = 0; i < 5; i++) {
    const code = randomBytes(6).toString('base64url').replace(/[^\w]/g, '').slice(0, 8)
    try {
      await prisma.user.update({ where: { id: session.user.id }, data: { referralCode: code } })
      return NextResponse.json({ code })
    } catch { /* collision : nouvel essai */ }
  }
  return NextResponse.json({ error: 'Génération impossible' }, { status: 500 })
}
