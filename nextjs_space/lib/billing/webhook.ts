import type Stripe from 'stripe'
import { prisma } from '@/lib/db'
import { log } from '@/lib/logger'
import { audit } from '@/lib/audit'
import { getStripe, parseLookupKey, estimateFeeCents } from '@/lib/stripe'
import { CREDIT_PACKS, REFERRAL_REWARD_CREDITS, overageCents } from './plans'
import { grantCredits, grantPromo, grantCycle, expireLots } from './usage'

/* eslint-disable @typescript-eslint/no-explicit-any */
const ts = (s?: number | null) => (s ? new Date(s * 1000) : null)
const idOf = (v: any): string | null => (typeof v === 'string' ? v : v?.id ?? null)

async function workspaceForCustomer(customerId: string | null) {
  if (!customerId) return null
  return prisma.workspace.findUnique({ where: { stripeCustomerId: customerId } })
}

/** Synchronise l'abonnement depuis l'objet Stripe (source de vérité). */
export async function syncSubscription(sub: Stripe.Subscription) {
  const wsId = (sub.metadata?.workspaceId as string | undefined) ?? (await workspaceForCustomer(idOf(sub.customer)))?.id
  if (!wsId) { log('warn', 'stripe.sub_unknown_workspace', { subscription: sub.id }); return null }
  let plan: string | null = null
  let interval: string | null = null
  let extraSeats = 0
  let videoAddon = false
  let periodStart: Date | null = null
  let periodEnd: Date | null = null
  for (const item of sub.items.data as any[]) {
    const parsed = parseLookupKey(item.price?.lookup_key)
    if (parsed?.type === 'plan') { plan = parsed.plan; interval = parsed.interval }
    if (parsed?.type === 'seat') extraSeats = item.quantity ?? 0
    if (parsed?.type === 'video') videoAddon = (item.quantity ?? 0) > 0
    periodStart ??= ts(item.current_period_start)
    periodEnd ??= ts(item.current_period_end)
  }
  periodStart ??= ts((sub as any).current_period_start)
  periodEnd ??= ts((sub as any).current_period_end)
  const ended = ['canceled', 'incomplete_expired'].includes(sub.status)
  const data = {
    stripeCustomerId: idOf(sub.customer),
    stripeSubscriptionId: ended ? null : sub.id,
    subscriptionStatus: sub.status,
    plan: ended ? 'free' : plan ?? 'free',
    billingInterval: ended ? null : interval,
    extraSeats: ended ? 0 : extraSeats,
    videoAddon: ended ? false : videoAddon,
    currentPeriodStart: ended ? null : periodStart,
    currentPeriodEnd: ended ? null : periodEnd,
    cancelAtPeriodEnd: !!sub.cancel_at_period_end || !!sub.cancel_at,
    ...(sub.status === 'trialing' ? { trialUsed: true } : {}),
    ...(ended ? { overageEnabled: false } : {}),
  }
  await prisma.workspace.update({ where: { id: wsId }, data })
  await audit(null, 'subscription.sync', wsId, { status: sub.status, plan: data.plan, interval: data.billingInterval })
  return wsId
}

async function recordPayment(workspaceId: string, stripeObjectId: string, kind: string, amountCents: number, currency: string, plan?: string | null) {
  await prisma.payment.upsert({
    where: { stripeObjectId },
    create: { workspaceId, stripeObjectId, kind, plan: plan ?? null, amountCents, feeCents: estimateFeeCents(amountCents), currency, status: 'paid' },
    update: { status: 'paid' },
  })
}

/** Récompense de parrainage : une seule fois par filleul, au premier paiement réel. */
async function rewardReferral(workspaceId: string) {
  const owner = await prisma.workspaceMember.findFirst({ where: { workspaceId, role: 'owner' }, include: { user: true } })
  const referrerId = owner?.user.referredById
  if (!referrerId || referrerId === owner.userId) return
  const refWs = await prisma.workspaceMember.findFirst({ where: { userId: referrerId, role: 'owner' }, orderBy: { createdAt: 'asc' } })
  if (!refWs) return
  // Crédits offerts = lot promotionnel distinct (jamais mélangé aux crédits achetés).
  await grantPromo(refWs.workspaceId, REFERRAL_REWARD_CREDITS, 'referral', `referral:${owner.userId}`, { note: 'Parrainage : premier paiement du filleul' })
}

async function fulfillCreditCheckout(session: Stripe.Checkout.Session) {
  if (session.payment_status !== 'paid') return
  const wsId = session.metadata?.workspaceId
  const pack = CREDIT_PACKS.find((p) => p.id === session.metadata?.pack)
  if (!wsId || !pack) { log('warn', 'stripe.credit_checkout_invalid', { session: session.id }); return }
  // Le montant encaissé doit correspondre au pack : pas de crédit si le prix a été altéré (hors code promo Stripe).
  const paid = session.amount_total ?? 0
  const subtotal = session.amount_subtotal ?? 0
  if (subtotal !== pack.priceCents) { log('error', 'stripe.credit_amount_mismatch', { session: session.id, subtotal, expected: pack.priceCents }); return }
  await grantCredits(wsId, pack.credits, 'purchase', `checkout:${session.id}`, undefined, `Achat ${pack.label}`)
  await recordPayment(wsId, idOf(session.payment_intent) ?? session.id, 'credits', paid, session.currency ?? 'eur', pack.id)
  await rewardReferral(wsId)
}
/** Ajoute le dépassement non facturé à la facture de renouvellement (encore en brouillon). */
async function billOverage(invoice: Stripe.Invoice) {
  if (invoice.status !== 'draft' || invoice.billing_reason !== 'subscription_cycle') return
  const ws = await workspaceForCustomer(idOf(invoice.customer))
  const stripe = getStripe()
  if (!ws || !stripe) return
  const cutoff = new Date()
  const agg = await prisma.usageEvent.aggregate({ where: { workspaceId: ws.id, overageBilled: false, creditsOverage: { gt: 0 }, createdAt: { lt: cutoff } }, _sum: { creditsOverage: true } })
  const credits = agg._sum.creditsOverage ?? 0
  if (credits <= 0) return
  const amount = overageCents(credits)
  await stripe.invoiceItems.create(
    { customer: idOf(invoice.customer)!, invoice: invoice.id, amount, currency: invoice.currency, description: `Dépassement : ${credits} crédits IA` },
    { idempotencyKey: `overage:${invoice.id}` },
  )
  await prisma.usageEvent.updateMany({ where: { workspaceId: ws.id, overageBilled: false, creditsOverage: { gt: 0 }, createdAt: { lt: cutoff } }, data: { overageBilled: true } })
  await audit(null, 'overage.billed', ws.id, { credits, amount, invoice: invoice.id })
}

/** Retrouve le paiement local : paiement ponctuel (PaymentIntent) ou facture d'abonnement (via InvoicePayment). */
async function paymentForCharge(pi: string | null) {
  if (!pi) return null
  const direct = await prisma.payment.findUnique({ where: { stripeObjectId: pi } })
  if (direct) return direct
  const stripe = getStripe()
  if (!stripe) return null
  const list = await stripe.invoicePayments.list({ payment: { type: 'payment_intent', payment_intent: pi }, limit: 1 })
  const invoiceId = idOf(list.data[0]?.invoice)
  return invoiceId ? prisma.payment.findUnique({ where: { stripeObjectId: invoiceId } }) : null
}

async function handleRefund(charge: Stripe.Charge) {
  const pi = idOf(charge.payment_intent)
  const payment = await paymentForCharge(pi)
  if (!payment) { log('info', 'stripe.refund_unmatched', { charge: charge.id }); return }
  const refunded = charge.amount_refunded ?? 0 // cumulé par Stripe
  await prisma.payment.update({ where: { id: payment.id }, data: { refundedCents: refunded, status: refunded >= payment.amountCents ? 'refunded' : 'partially_refunded' } })
  if (payment.kind === 'credits' && payment.amountCents > 0) {
    // Pack identifié par son id (champ plan) ; repli sur le prix pour les anciens paiements.
    const pack = CREDIT_PACKS.find((p) => p.id === payment.plan) ?? CREDIT_PACKS.find((p) => p.priceCents === payment.amountCents)
    const target = pack ? Math.floor((pack.credits * Math.min(refunded, payment.amountCents)) / payment.amountCents) : 0
    // Remboursements partiels successifs : on ne reprend que la différence avec ce qui a déjà été repris.
    const prior = await prisma.creditLedger.aggregate({ where: { workspaceId: payment.workspaceId, reason: 'refund', idempotencyKey: { startsWith: `refund:${payment.stripeObjectId}:` } }, _sum: { delta: true } })
    const toClaw = target + (prior._sum.delta ?? 0)
    if (toClaw > 0) await grantCredits(payment.workspaceId, -toClaw, 'refund', `refund:${payment.stripeObjectId}:${refunded}`, undefined, 'Remboursement Stripe')
  }
  await audit(null, 'payment.refunded', payment.workspaceId, { charge: charge.id, refunded })
}

/** Traite un événement déjà vérifié par signature. Idempotent (déduplication sur event.id + clés métier). */
export async function processStripeEvent(event: Stripe.Event): Promise<'processed' | 'duplicate' | 'ignored'> {
  if (await prisma.paymentEvent.findUnique({ where: { id: event.id } })) return 'duplicate'
  const obj: any = event.data.object
  let wsId: string | null = null
  let handled = true
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const s = obj as Stripe.Checkout.Session
      wsId = s.metadata?.workspaceId ?? null
      if (s.mode === 'payment') await fulfillCreditCheckout(s)
      else if (s.mode === 'subscription' && s.subscription) {
        const stripe = getStripe()
        if (stripe) wsId = await syncSubscription(await stripe.subscriptions.retrieve(idOf(s.subscription)!))
      }
      break
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      wsId = await syncSubscription(obj as Stripe.Subscription)
      break
    case 'invoice.paid': {
      const inv = obj as Stripe.Invoice
      const ws = await workspaceForCustomer(idOf(inv.customer))
      if (ws && (inv.amount_paid ?? 0) > 0) {
        await recordPayment(ws.id, inv.id!, 'subscription', inv.amount_paid, inv.currency, ws.plan)
        await rewardReferral(ws.id)
      }
      // Cycle payé confirmé : report des crédits inclus non utilisés du cycle précédent (idempotent par facture).
      if (ws && inv.billing_reason === 'subscription_cycle' && inv.status === 'paid') {
        const start = ts((inv as any).lines?.data?.[0]?.period?.start) ?? ts(inv.period_end) ?? new Date()
        await expireLots(ws.id)
        const r = await grantCycle(ws.id, inv.id!, start)
        if (r.applied) await audit(null, 'credits.rollover', ws.id, { invoice: inv.id, carry: r.carry, excess: r.excess })
      }
      wsId = ws?.id ?? null
      break
    }
    case 'invoice.payment_failed': {
      const ws = await workspaceForCustomer(idOf(obj.customer))
      if (ws) {
        await prisma.workspace.update({ where: { id: ws.id }, data: { subscriptionStatus: 'past_due' } })
        const owners = await prisma.workspaceMember.findMany({ where: { workspaceId: ws.id, role: { in: ['owner', 'admin'] } } })
        await prisma.notification.createMany({ data: owners.map((o) => ({ userId: o.userId, workspaceId: ws.id, type: 'billing', title: 'Échec de paiement', message: 'Le renouvellement de votre abonnement a échoué. Mettez à jour votre moyen de paiement depuis la page Abonnement.' })) })
      }
      wsId = ws?.id ?? null
      break
    }
    case 'invoice.created':
      await billOverage(obj as Stripe.Invoice)
      break
    case 'charge.refunded':
      await handleRefund(obj as Stripe.Charge)
      break
    default:
      handled = false
  }
  await prisma.paymentEvent.create({ data: { id: event.id, type: event.type, workspaceId: wsId } }).catch(() => undefined)
  log('info', 'stripe.event', { id: event.id, type: event.type, handled })
  return handled ? 'processed' : 'ignored'
}
