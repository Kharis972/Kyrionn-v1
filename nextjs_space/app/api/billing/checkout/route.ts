export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { VIDEO_ENABLED } from '@/lib/features'
import { getStripe, priceIdFor, planLookupKey, seatLookupKey, packLookupKey, videoLookupKey } from '@/lib/stripe'
import { CREDIT_PACKS, PLANS } from '@/lib/billing/plans'
import { rateLimit } from '@/lib/rate-limit'
import { audit } from '@/lib/audit'
import { log } from '@/lib/logger'

const Body = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('subscription'), plan: z.enum(['starter', 'pro', 'business']), interval: z.enum(['month', 'year']), extraSeats: z.number().int().min(0).max(200).default(0), video: z.boolean().default(false) }),
  z.object({ kind: z.literal('credits'), pack: z.enum(CREDIT_PACKS.map((p) => p.id) as [string, ...string[]]) }),
])

export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  if (!rateLimit(`checkout:${session.user.id}`, 10, 60_000)) return NextResponse.json({ error: 'Trop de tentatives, réessayez dans une minute' }, { status: 429 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Requête invalide' }, { status: 400 })
  const stripe = getStripe()
  if (!stripe) return NextResponse.json({ error: 'Paiements non activés : la clé Stripe n\'est pas encore configurée.' }, { status: 503 })

  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id, role: { in: ['owner', 'admin'] } }, include: { workspace: true, user: true }, orderBy: { createdAt: 'asc' } })
  if (!member) return NextResponse.json({ error: 'Seul le propriétaire de l\'espace peut gérer la facturation' }, { status: 403 })
  const ws = member.workspace
  const origin = req.headers.get('origin') ?? new URL(req.url).origin

  try {
    let customerId = ws.stripeCustomerId
    if (!customerId) {
      const c = await stripe.customers.create({ email: member.user.email, name: ws.name, metadata: { workspaceId: ws.id } }, { idempotencyKey: `customer:${ws.id}` })
      customerId = c.id
      await prisma.workspace.update({ where: { id: ws.id }, data: { stripeCustomerId: customerId } })
    }
    const common = {
      customer: customerId,
      client_reference_id: ws.id,
      allow_promotion_codes: true,
      billing_address_collection: 'required' as const,
      customer_update: { address: 'auto' as const, name: 'auto' as const },
      tax_id_collection: { enabled: true },
      ...(process.env.STRIPE_AUTOMATIC_TAX === 'true' ? { automatic_tax: { enabled: true } } : {}),
      cancel_url: `${origin}/billing?checkout=cancel`,
    }
    const data = parsed.data
    if (data.kind === 'subscription') {
      if (ws.stripeSubscriptionId && ['active', 'trialing', 'past_due'].includes(ws.subscriptionStatus)) {
        return NextResponse.json({ error: 'Un abonnement est déjà actif : changez d\'offre depuis « Gérer mon abonnement ».', usePortal: true }, { status: 409 })
      }
      const plan = PLANS[data.plan]
      const items = [{ price: await priceIdFor(stripe, planLookupKey(data.plan, data.interval)), quantity: 1 }]
      if (data.extraSeats > 0 && plan.extraSeatMonthCents) items.push({ price: await priceIdFor(stripe, seatLookupKey(data.interval)), quantity: data.extraSeats })
      if (data.video && VIDEO_ENABLED) items.push({ price: await priceIdFor(stripe, videoLookupKey(data.interval)), quantity: 1 })
      const cs = await stripe.checkout.sessions.create({
        ...common,
        mode: 'subscription',
        line_items: items,
        metadata: { workspaceId: ws.id, userId: session.user.id, plan: data.plan },
        subscription_data: { metadata: { workspaceId: ws.id, plan: data.plan }, ...(plan.trialDays && !ws.trialUsed ? { trial_period_days: plan.trialDays } : {}) },
        success_url: `${origin}/billing?checkout=success`,
      })
      await audit(session.user.id, 'checkout.subscription_started', ws.id, { plan: data.plan, interval: data.interval, video: data.video })
      return NextResponse.json({ url: cs.url })
    }
    const pack = CREDIT_PACKS.find((p) => p.id === data.pack)!
    const cs = await stripe.checkout.sessions.create({
      ...common,
      mode: 'payment',
      line_items: [{ price: await priceIdFor(stripe, packLookupKey(pack.id)), quantity: 1 }],
      metadata: { workspaceId: ws.id, userId: session.user.id, kind: 'credits', pack: pack.id },
      invoice_creation: { enabled: true },
      success_url: `${origin}/billing?checkout=credits`,
    })
    await audit(session.user.id, 'checkout.credits_started', ws.id, { pack: pack.id })
    return NextResponse.json({ url: cs.url })
  } catch (e) {
    log('error', 'checkout.failed', { workspaceId: ws.id, error: (e as Error).message })
    return NextResponse.json({ error: 'Impossible de créer la session de paiement' }, { status: 502 })
  }
}
