export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { requireAdmin, audit } from '@/lib/audit'
import { COST_CATEGORIES } from '@/lib/billing/finance'

const Body = z.object({
  category: z.enum(COST_CATEGORIES),
  amountCents: z.number().int().min(1).max(100_000_000),
  month: z.string().regex(/^\d{4}-\d{2}$/),
  note: z.string().max(300).optional(),
})

/** Saisie des dépenses internes OBSYR CORP (Abacus, cloud, Ollama/infra…). Ajout uniquement, jamais de dépense BYOK. */
export async function POST(req: Request) {
  const admin = await requireAdmin()
  if (!admin) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Requête invalide' }, { status: 400 })
  const [y, m] = parsed.data.month.split('-').map(Number)
  const row = await prisma.platformCost.create({
    data: { category: parsed.data.category, amountCents: parsed.data.amountCents, periodStart: new Date(Date.UTC(y, m - 1, 1)), periodEnd: new Date(Date.UTC(y, m, 1)), note: parsed.data.note, actorId: admin.id },
  })
  await audit(admin.id, 'finance.cost_added', row.id, parsed.data)
  return NextResponse.json({ ok: true, id: row.id })
}
