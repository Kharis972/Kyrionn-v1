import { NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { audit, requireAdmin } from '@/lib/audit'
import { grantCredits } from '@/lib/billing/usage'

export const dynamic = 'force-dynamic'

const Body = z.object({
  workspaceId: z.string().min(1),
  delta: z.number().int().refine((n) => n !== 0 && Math.abs(n) <= 1_000_000, 'Montant invalide'),
  note: z.string().trim().min(3, 'Motif obligatoire').max(300),
})

export async function POST(req: Request) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Requête invalide' }, { status: 400 })
  const { workspaceId, delta, note } = parsed.data
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { id: true } })
  if (!ws) return NextResponse.json({ error: 'Espace introuvable' }, { status: 404 })
  const r = await grantCredits(workspaceId, delta, 'admin_grant', `admin:${randomUUID()}`, admin.id, note)
  await audit(admin.id, 'admin.credits.adjust', workspaceId, { delta, note, balance: r.balance })
  return NextResponse.json({ ok: true, balance: r.balance })
}
