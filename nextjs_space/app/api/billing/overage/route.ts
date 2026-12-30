export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { PLANS, effectivePlanId, MAX_OVERAGE_CAP_CENTS } from '@/lib/billing/plans'
import { audit } from '@/lib/audit'

const Body = z.object({ enabled: z.boolean(), capCents: z.number().int().min(0).max(MAX_OVERAGE_CAP_CENTS) })

/** Dépassement à l'usage : activation volontaire, plafond obligatoire, facturé au renouvellement. */
export async function PATCH(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Requête invalide' }, { status: 400 })
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id, role: { in: ['owner', 'admin'] } }, include: { workspace: true }, orderBy: { createdAt: 'asc' } })
  if (!member) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const ws = member.workspace
  const plan = PLANS[effectivePlanId(ws)]
  if (parsed.data.enabled && (!plan.overage || !ws.stripeSubscriptionId || ws.subscriptionStatus !== 'active')) {
    // Exclut l'essai gratuit et les impayés : sinon un dépassement pourrait être consommé puis jamais facturé.
    return NextResponse.json({ error: 'Le dépassement nécessite un abonnement payant actif (hors période d\'essai et impayé).' }, { status: 403 })
  }
  if (parsed.data.enabled && parsed.data.capCents < 100) return NextResponse.json({ error: 'Plafond minimum : 1 €' }, { status: 400 })
  await prisma.workspace.update({ where: { id: ws.id }, data: { overageEnabled: parsed.data.enabled, overageCapCents: parsed.data.capCents } })
  await audit(session.user.id, 'overage.updated', ws.id, parsed.data)
  return NextResponse.json({ ok: true })
}
