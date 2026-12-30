/**
 * Tests d'intégration (base Supabase réelle + route webhook réelle avec signature HMAC Stripe).
 * Utilise un espace de travail dédié « [QA] », supprimé avec toutes ses données de test à la fin.
 * Lancement : yarn -s tsx --require dotenv/config --test scripts/tests/integration.db.ts
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import Stripe from 'stripe'

const SECRET = `whsec_test_${randomUUID().replace(/-/g, '')}`
process.env.STRIPE_WEBHOOK_SECRET = SECRET

const run = randomUUID().slice(0, 8)
let wsId = ''
const eventIds: string[] = []

async function ctx() {
  const { prisma } = await import('../../lib/db')
  const { grantCredits } = await import('../../lib/billing/usage')
  const { POST } = await import('../../app/api/webhooks/stripe/route')
  if (!wsId) {
    const ws = await prisma.workspace.create({ data: { name: `[QA] Tests ${run}`, slug: `qa-tests-${run}` } })
    wsId = ws.id
  }
  return { prisma, grantCredits, POST }
}

async function send(POST: (r: Request) => Promise<Response>, type: string, object: Record<string, unknown>, opts: { sign?: boolean; id?: string } = {}) {
  const id = opts.id ?? `evt_qa_${randomUUID().replace(/-/g, '')}`
  eventIds.push(id)
  const payload = JSON.stringify({ id, object: 'event', type, api_version: '2026-11-18.endive', created: Math.floor(Date.now() / 1000), data: { object } })
  const header = opts.sign === false ? 't=1,v1=deadbeef' : Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET })
  const res = await POST(new Request('http://localhost/api/webhooks/stripe', { method: 'POST', body: payload, headers: { 'stripe-signature': header } }))
  return { status: res.status, body: await res.json(), id }
}

const balance = async () => (await (await ctx()).prisma.workspace.findUniqueOrThrow({ where: { id: wsId } })).purchasedCredits

test('grantCredits : idempotent, y compris en concurrence', async () => {
  const { grantCredits } = await ctx()
  const key = `qa:${run}:grant`
  const [a, b] = await Promise.all([grantCredits(wsId, 100, 'admin', key), grantCredits(wsId, 100, 'admin', key)])
  assert.equal([a.applied, b.applied].filter(Boolean).length, 1)
  assert.equal(await balance(), 100)
  const again = await grantCredits(wsId, 100, 'admin', key)
  assert.equal(again.applied, false)
  // Un débit ne peut jamais rendre le solde négatif
  await grantCredits(wsId, -500, 'admin', `qa:${run}:debit`)
  assert.equal(await balance(), 0)
  await assert.rejects(grantCredits(wsId, 1.5, 'admin', `qa:${run}:float`))
})

test('webhook : signature absente ou invalide refusée (400)', async () => {
  const { POST } = await ctx()
  const noSig = await POST(new Request('http://localhost/api/webhooks/stripe', { method: 'POST', body: '{}' }))
  assert.equal(noSig.status, 400)
  const bad = await send(POST, 'checkout.session.completed', {}, { sign: false })
  assert.equal(bad.status, 400)
})

const session = (over: Record<string, unknown>) => ({
  id: `cs_qa_${randomUUID().slice(0, 8)}`, object: 'checkout.session', mode: 'payment', payment_status: 'paid',
  amount_subtotal: 1000, amount_total: 1000, currency: 'eur', payment_intent: `pi_qa_${randomUUID().slice(0, 8)}`,
  metadata: { workspaceId: wsId, pack: 'pack_1000' }, ...over,
})

test('fraude : session non payée ou montant altéré = aucun crédit', async () => {
  const { POST } = await ctx()
  const unpaid = await send(POST, 'checkout.session.completed', session({ payment_status: 'unpaid' }))
  assert.equal(unpaid.status, 200)
  const tampered = await send(POST, 'checkout.session.completed', session({ metadata: { workspaceId: wsId, pack: 'pack_24000' } }))
  assert.equal(tampered.status, 200)
  const fakePack = await send(POST, 'checkout.session.completed', session({ metadata: { workspaceId: wsId, pack: 'pack_999999' } }))
  assert.equal(fakePack.status, 200)
  assert.equal(await balance(), 0)
})

test('achat de pack : crédité une seule fois, puis remboursements partiels successifs repris exactement', async () => {
  const { POST, prisma } = await ctx()
  const s = session({})
  const first = await send(POST, 'checkout.session.completed', s)
  assert.equal(first.body.result, 'processed')
  assert.equal(await balance(), 1000)
  // Même événement rejoué par Stripe
  const dup = await send(POST, 'checkout.session.completed', s, { id: first.id })
  assert.equal(dup.body.result, 'duplicate')
  // Nouvel événement pour la même session (async_payment_succeeded) : clé métier idempotente
  await send(POST, 'checkout.session.async_payment_succeeded', s)
  assert.equal(await balance(), 1000)
  const payment = await prisma.payment.findUniqueOrThrow({ where: { stripeObjectId: s.payment_intent as string } })
  assert.equal(payment.amountCents, 1000)
  assert.equal(payment.plan, 'pack_1000')

  const charge = (refunded: number) => ({ id: 'ch_qa_1', object: 'charge', payment_intent: s.payment_intent, amount_refunded: refunded })
  await send(POST, 'charge.refunded', charge(300))
  assert.equal(await balance(), 700)
  await send(POST, 'charge.refunded', charge(300)) // même cumul rejoué
  assert.equal(await balance(), 700)
  await send(POST, 'charge.refunded', charge(1000))
  assert.equal(await balance(), 0)
  const p2 = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })
  assert.equal(p2.status, 'refunded')
  assert.equal(p2.refundedCents, 1000)
})

test('quotas : crédits épuisés bloqués côté serveur ; plan résilié ou dépassement sans abonnement = rien de gratuit', async () => {
  const { prisma } = await ctx()
  const { recordUsage, assertCanConsume, getBillingState } = await import('../../lib/billing/usage')
  // Faux statut : plan Business en base mais abonnement résilié + dépassement activé sans abonnement Stripe
  await prisma.workspace.update({ where: { id: wsId }, data: { plan: 'business', subscriptionStatus: 'canceled', overageEnabled: true, overageCapCents: 50000 } })
  const st = await getBillingState(wsId)
  assert.equal(st.planId, 'free')
  assert.equal(st.balance.includedLeft, 150)
  assert.equal(st.balance.overageLeft, 0)
  // Appel plateforme de 200 000 tokens = 180 crédits > 150 inclus : le reliquat est absorbé, jamais facturé
  const r = await recordUsage(wsId, { kind: 'chat', provider: 'QA', model: 'gpt-6.1-terra', tokens: 200_000, platformKey: true })
  assert.equal(r.credits, 180)
  const st2 = await getBillingState(wsId)
  assert.equal(st2.overageUsed, 0)
  await assert.rejects(assertCanConsume(wsId), /Crédits IA épuisés/)
  // BYOK : tokens jamais facturés, mais l'orchestration (1 crédit/appel) exige un solde disponible
  await assert.rejects(assertCanConsume(wsId, { platformKey: false }), /orchestration|Crédits/)
})

test('rollover : attribution par cycle payé, idempotence, plafond 2×, expiration', async () => {
  const { prisma } = await ctx()
  const { grantCycle, expireLots, getBillingState } = await import('../../lib/billing/usage')
  const start = new Date(Date.now() - 86_400_000)
  await prisma.workspace.update({ where: { id: wsId }, data: { plan: 'starter', subscriptionStatus: 'active', billingInterval: 'month', currentPeriodStart: start, overageEnabled: false } })
  const a = await grantCycle(wsId, `in_qa_${run}_1`, start)
  assert.equal(a.applied, true)
  assert.equal(a.carry, 1000) // cycle précédent sans consommation : 1000 inclus reportés
  const replay = await grantCycle(wsId, `in_qa_${run}_1`, start)
  assert.equal(replay.applied, false)
  const b = await grantCycle(wsId, `in_qa_${run}_2`, start)
  assert.equal(b.carry, 0) // plafond 2× atteint : 1000 inclus + 1000 reportés
  assert.equal(b.excess, 1000)
  const st = await getBillingState(wsId)
  assert.equal(st.balance.rollover, 1000)
  // Lot échu : ignoré à la lecture puis journalisé à l'expiration ; les achetés ne sont jamais touchés
  await prisma.creditLot.create({ data: { workspaceId: wsId, source: 'promo', granted: 50, remaining: 50, expiresAt: new Date(Date.now() - 1000), idempotencyKey: `lot:qa:${run}:old` } })
  assert.equal((await getBillingState(wsId)).balance.promo, 0)
  assert.equal(await expireLots(wsId), 1)
  assert.ok(await prisma.creditLedger.findFirst({ where: { workspaceId: wsId, reason: 'promo_expired' } }))
})

test('moteur : réservation concurrente, débit définitif rejouable, libération, financement figé, isolation', async () => {
  const { prisma } = await ctx()
  const { reserveCredits, settleReservation, releaseReservation, getBillingState } = await import('../../lib/billing/usage')
  const { walletAvailable } = await import('../../lib/billing/wallet-core')
  const avail = async () => walletAvailable((await getBillingState(wsId)).wallet)
  const free = await avail()
  assert.ok(free > 100)
  const big = free - 10
  const res = await Promise.allSettled([
    reserveCredits(wsId, { key: `qa:${run}:r1`, credits: big, kind: 'chat' }),
    reserveCredits(wsId, { key: `qa:${run}:r2`, credits: big, kind: 'chat' }),
  ])
  assert.equal(res.filter((r) => r.status === 'fulfilled').length, 1) // jamais deux réservations au-delà du solde
  const okKey = res[0].status === 'fulfilled' ? `qa:${run}:r1` : `qa:${run}:r2`
  assert.equal(await avail(), 10)
  const usage = { kind: 'chat' as const, provider: 'QA', model: 'gpt-6.1-terra', tokens: 10_000, platformKey: true }
  const s1 = await settleReservation(wsId, okKey, usage)
  const s2 = await settleReservation(wsId, okKey, usage)
  assert.equal(s2.replay, true) // rejoué : aucun second débit
  assert.equal(await prisma.usageEvent.count({ where: { workspaceId: wsId, reservationId: { not: null } } }), 1)
  assert.equal(await avail(), free - s1.credits) // reliquat libéré
  // Échec fournisseur : remboursement intégral de la réservation
  await reserveCredits(wsId, { key: `qa:${run}:r3`, credits: 20, kind: 'chat' })
  assert.equal(await releaseReservation(wsId, `qa:${run}:r3`, 'refunded'), true)
  assert.equal(await avail(), free - s1.credits)
  // Financement figé : une réservation BYOK ne peut pas être débitée en plateforme
  await reserveCredits(wsId, { key: `qa:${run}:r4`, credits: 5, kind: 'chat', funding: 'byok' })
  await assert.rejects(settleReservation(wsId, `qa:${run}:r4`, usage), /financement/)
  // BYOK : coût fournisseur nul, seule l'orchestration est débitée
  const byok = await settleReservation(wsId, `qa:${run}:r4`, { ...usage, platformKey: false })
  assert.equal(byok.credits, 1)
  const ev = await prisma.usageEvent.findFirstOrThrow({ where: { workspaceId: wsId, funding: 'byok' } })
  assert.equal(Number(ev.costMicros), 0)
  // Isolation : un autre espace ne peut ni régler ni libérer la réservation
  await assert.rejects(settleReservation('autre-espace', `qa:${run}:r1`, usage))
  assert.equal(await releaseReservation('autre-espace', okKey), false)
})

test('journal comptable immuable', async () => {
  const { prisma } = await ctx()
  const row = await prisma.creditLedger.findFirstOrThrow({ where: { workspaceId: wsId } })
  await assert.rejects(prisma.creditLedger.update({ where: { id: row.id }, data: { note: 'falsifié' } }), /immuable/)
  await assert.rejects(prisma.creditLedger.delete({ where: { id: row.id } }), /immuable/)
})

after(async () => {
  if (!wsId) return
  const { prisma } = await import('../../lib/db')
  for (const r of await prisma.usageEvent.findMany({ where: { workspaceId: wsId }, select: { id: true } })) await prisma.usageEvent.delete({ where: { id: r.id } })
  for (const r of await prisma.payment.findMany({ where: { workspaceId: wsId }, select: { id: true } })) await prisma.payment.delete({ where: { id: r.id } })
  for (const id of eventIds) await prisma.paymentEvent.delete({ where: { id } }).catch(() => undefined)
  // Purge explicitement autorisée du journal de l'espace de test (trigger d'immuabilité), puis suppression de l'espace.
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SET LOCAL kyrionn.allow_ledger_purge = 'on'`)
    for (const r of await tx.creditLedger.findMany({ where: { workspaceId: wsId }, select: { id: true } })) await tx.creditLedger.delete({ where: { id: r.id } })
    await tx.workspace.delete({ where: { id: wsId } })
  }, { timeout: 30000 })
  await prisma.$disconnect()
})
