export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { getStripe } from '@/lib/stripe'
import { audit } from '@/lib/audit'

const Body = z.object({
  cancel: z.boolean().optional(),
  reason: z.enum(['trop_cher', 'pas_assez_utilise', 'fonctionnalite_manquante', 'qualite_resultats', 'passe_concurrent', 'projet_termine', 'autre']).optional(),
  comment: z.string().max(1000).optional(),
})

/** Ouvre le portail client Stripe (factures, moyen de paiement, changement d'offre, résiliation). */
export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const parsed = Body.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: 'Requête invalide' }, { status: 400 })
  const stripe = getStripe()
  if (!stripe) return NextResponse.json({ error: 'Paiements non activés : la clé Stripe n\'est pas encore configurée.' }, { status: 503 })
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id, role: { in: ['owner', 'admin'] } }, include: { workspace: true }, orderBy: { createdAt: 'asc' } })
  if (!member?.workspace.stripeCustomerId) return NextResponse.json({ error: 'Aucun compte de facturation pour cet espace' }, { status: 404 })
  const ws = member.workspace
  const origin = req.headers.get('origin') ?? new URL(req.url).origin
  const { cancel, reason, comment } = parsed.data
  if (cancel && reason) {
    await prisma.cancellationFeedback.create({ data: { workspaceId: ws.id, userId: session.user.id, reason, comment } })
    await audit(session.user.id, 'subscription.cancel_requested', ws.id, { reason })
  }
  const portal = await stripe.billingPortal.sessions.create({
    customer: ws.stripeCustomerId!,
    return_url: `${origin}/billing`,
    ...(cancel && ws.stripeSubscriptionId ? { flow_data: { type: 'subscription_cancel' as const, subscription_cancel: { subscription: ws.stripeSubscriptionId } } } : {}),
  })
  return NextResponse.json({ url: portal.url })
}
