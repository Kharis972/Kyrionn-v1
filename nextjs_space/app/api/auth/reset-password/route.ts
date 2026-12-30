import { NextResponse } from 'next/server'
import { createHash } from 'crypto'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { rateLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

const Body = z.object({
  token: z.string({ error: 'Lien invalide' }).regex(/^[a-f0-9]{64}$/, 'Lien invalide'),
  password: z.string({ error: 'Mot de passe requis' }).min(8, 'Le mot de passe doit contenir au moins 8 caractères').max(200),
})
const INVALID = 'Ce lien est invalide ou a expiré. Faites une nouvelle demande.'

export async function POST(req: Request) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (!rateLimit(`pwreset-confirm:${ip}`, 10, 3_600_000)) return NextResponse.json({ error: 'Trop de tentatives, réessayez plus tard.' }, { status: 429 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Requête invalide' }, { status: 400 })

  const hashed = createHash('sha256').update(parsed.data.token).digest('hex')
  const record = await prisma.verificationToken.findUnique({ where: { token: hashed } })
  if (!record || !record.identifier.startsWith('pwreset:')) return NextResponse.json({ error: INVALID }, { status: 400 })
  // Usage unique : le jeton est supprimé avant toute autre opération
  await prisma.verificationToken.delete({ where: { token: hashed } }).catch(() => null)
  if (record.expires.getTime() < Date.now()) return NextResponse.json({ error: INVALID }, { status: 400 })

  const userId = record.identifier.slice('pwreset:'.length)
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
  if (!user) return NextResponse.json({ error: INVALID }, { status: 400 })
  await prisma.user.update({ where: { id: userId }, data: { hashedPassword: await bcrypt.hash(parsed.data.password, 12) } })
  return NextResponse.json({ ok: true })
}
