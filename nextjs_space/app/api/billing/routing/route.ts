export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { PLANS, effectivePlanId } from '@/lib/billing/plans'
import { modelCompatible } from '@/lib/billing/wallet-core'

const Funding = z.enum(['auto', 'platform', 'byok'])
const Body = z.object({
  routingMode: z.enum(['auto', 'manual']).optional(),
  defaultFunding: Funding.optional(),
  agent: z.object({ id: z.string().min(1).max(64), providerId: z.string().max(64).nullable(), model: z.string().max(100).nullable(), funding: Funding }).optional(),
})

/** Routage IA au choix de l'utilisateur : mode global, financement par défaut, et fournisseur / modèle / financement par agent. */
export async function PATCH(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Requête invalide' }, { status: 400 })
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id, role: { in: ['owner', 'admin'] } }, include: { workspace: true }, orderBy: { createdAt: 'asc' } })
  if (!member) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const ws = member.workspace
  const byokAllowed = PLANS[effectivePlanId(ws)].byok
  const { routingMode, defaultFunding, agent } = parsed.data
  if ((defaultFunding === 'byok' || agent?.funding === 'byok') && !byokAllowed) return NextResponse.json({ error: 'Vos propres clés (BYOK) nécessitent l\'offre Pro ou supérieure.' }, { status: 403 })
  if (routingMode || defaultFunding) {
    await prisma.workspace.update({ where: { id: ws.id }, data: { ...(routingMode && { routingMode }), ...(defaultFunding && { defaultFunding }) } })
  }
  if (agent) {
    // Vérification du propriétaire : l'agent et le fournisseur doivent appartenir au même espace.
    const a = await prisma.agent.findFirst({ where: { id: agent.id, workspaceId: ws.id } })
    if (!a) return NextResponse.json({ error: 'Agent introuvable' }, { status: 404 })
    if (agent.providerId) {
      const p = await prisma.aiProvider.findFirst({ where: { id: agent.providerId, workspaceId: ws.id, enabled: true } })
      if (!p) return NextResponse.json({ error: 'Fournisseur introuvable ou désactivé' }, { status: 404 })
      const isByok = !!p.apiKey
      if (agent.funding === 'platform' && isByok) return NextResponse.json({ error: 'Ce fournisseur utilise votre clé : choisissez le financement « Mes clés ».' }, { status: 400 })
      if (agent.funding === 'byok' && !isByok) return NextResponse.json({ error: 'Ce fournisseur est financé par Kyrionn : choisissez le financement « Crédits Kyrionn ».' }, { status: 400 })
      if (!modelCompatible(p.models, agent.model)) return NextResponse.json({ error: `Modèle incompatible avec ${p.name}.` }, { status: 400 })
    } else if (agent.model && !modelCompatible([], agent.model)) return NextResponse.json({ error: 'Nom de modèle invalide' }, { status: 400 })
    await prisma.agent.update({ where: { id: a.id }, data: { providerId: agent.providerId, model: agent.model, funding: agent.funding } })
  }
  await audit(session.user.id, 'routing.updated', ws.id, parsed.data)
  return NextResponse.json({ ok: true })
}
