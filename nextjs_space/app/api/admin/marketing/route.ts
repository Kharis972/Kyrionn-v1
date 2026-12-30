import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { audit, requireAdmin } from '@/lib/audit'

export const dynamic = 'force-dynamic'

const Body = z.object({
  channel: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,40}$/, 'Canal invalide (lettres, chiffres, - et _)'),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mois au format AAAA-MM'),
  amountCents: z.number().int().min(0).max(100_000_000),
})

export async function POST(req: Request) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Requête invalide' }, { status: 400 })
  const { channel, month, amountCents } = parsed.data
  await prisma.marketingSpend.upsert({ where: { channel_month: { channel, month } }, create: { channel, month, amountCents }, update: { amountCents } })
  await audit(admin.id, 'admin.marketing.upsert', `${channel}:${month}`, { amountCents })
  return NextResponse.json({ ok: true })
}
