export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { requireOwner } from '@/lib/owner'
import { PLANS } from '@/lib/billing/plans'
import { grantCredits } from '@/lib/billing/usage'
import { randomUUID } from 'crypto'

const PLAN_IDS = Object.keys(PLANS) as [string, ...string[]]
const Body = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  plan: z.enum(PLAN_IDS).optional(),
  billingInterval: z.enum(['month', 'year']).nullable().optional(),
  subscriptionStatus: z.enum(['none', 'active', 'trialing', 'past_due', 'canceled']).optional(),
  currentPeriodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  extraSeats: z.number().int().min(0).max(1000).optional(),
  purchasedCredits: z.number().int().min(0).max(100_000_000).optional(),
})

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner()
  if (!owner) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const { id } = await params
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Requête invalide' }, { status: 400 })
  const ws = await prisma.workspace.findUnique({ where: { id }, select: { id: true, purchasedCredits: true } })
  if (!ws) return NextResponse.json({ error: 'Espace introuvable' }, { status: 404 })
  const { currentPeriodEnd, purchasedCredits, ...rest } = parsed.data
  // Règle métier : on ne retire jamais de crédits à un espace, on peut seulement en ajouter.
  if (purchasedCredits !== undefined && purchasedCredits < ws.purchasedCredits) {
    return NextResponse.json({ error: 'Les crédits ne peuvent qu’augmenter (aucun retrait de crédits)' }, { status: 400 })
  }
  const added = purchasedCredits !== undefined ? purchasedCredits - ws.purchasedCredits : 0
  await prisma.workspace.update({
    where: { id },
    data: { ...rest, ...(currentPeriodEnd !== undefined ? { currentPeriodEnd: currentPeriodEnd ? new Date(`${currentPeriodEnd}T23:59:59Z`) : null } : {}) },
  })
  if (added > 0) await grantCredits(id, added, 'admin_grant', `gestion:${id}:${randomUUID()}`, owner.id, 'Ajout manuel (administration propriétaire)')
  await audit(owner.id, 'gestion.workspace_updated', id, { ...parsed.data, creditsAdded: added })
  return NextResponse.json({ ok: true })
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner()
  if (!owner) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const { id } = await params
  const ws = await prisma.workspace.findUnique({ where: { id }, select: { id: true, name: true, stripeSubscriptionId: true, _count: { select: { payments: true } } } })
  if (!ws) return NextResponse.json({ error: 'Espace introuvable' }, { status: 404 })
  // Les espaces facturés gardent leur historique comptable : pas de suppression.
  if (ws.stripeSubscriptionId || ws._count.payments > 0) {
    return NextResponse.json({ error: 'Espace avec abonnement Stripe ou paiements enregistrés : suppression bloquée pour conserver la comptabilité' }, { status: 409 })
  }
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL kyrionn.allow_ledger_purge = 'on'`)
      await tx.workspace.delete({ where: { id } })
    }, { timeout: 20_000 })
  } catch (e) {
    return NextResponse.json({ error: `Suppression impossible : ${(e as Error).message.split('\n').pop()}` }, { status: 409 })
  }
  await audit(owner.id, 'gestion.workspace_deleted', id, { name: ws.name })
  return NextResponse.json({ ok: true })
}
