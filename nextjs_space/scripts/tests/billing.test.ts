import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allocate, available, costMicros, creditsForCall } from '../../lib/billing/costs'
import {
  PLANS, CREDIT_PACKS, MAX_OVERAGE_CAP_CENTS, overageCents, overageCreditsForCap, effectivePlanId,
  agentAllowed, seatsAllowed, monthlyRecurringCents, formatEuros,
} from '../../lib/billing/plans'
import { parseLookupKey, estimateFeeCents, planLookupKey } from '../../lib/stripe'
import { grossMarginPct, estimateLtvCents, ratioPct, microsToCents } from '../../lib/billing/metrics'

test('tous les montants de la grille sont des centimes entiers', () => {
  for (const p of Object.values(PLANS)) {
    for (const v of [p.priceMonthCents, p.priceYearCents, p.extraSeatMonthCents, p.extraSeatYearCents]) {
      if (v !== null) assert.ok(Number.isInteger(v) && v >= 0, `${p.id}: ${v}`)
    }
  }
  for (const k of CREDIT_PACKS) assert.ok(Number.isInteger(k.priceCents) && Number.isInteger(k.credits))
})

test('annuel = environ -20 % du mensuel × 12', () => {
  for (const id of ['starter', 'pro', 'business'] as const) {
    const p = PLANS[id]
    const ratio = p.priceYearCents! / (p.priceMonthCents! * 12)
    assert.ok(ratio > 0.79 && ratio < 0.81, `${id}: ${ratio}`)
  }
})

test('creditsForCall : BYOK = 0, plateforme >= 1, marge x3', () => {
  assert.equal(creditsForCall('gpt-6.1-terra', 10_000, false), 0)
  assert.equal(creditsForCall('gpt-6.1-terra', 1, true), 1)
  // 1 M tokens à 3 € de coût -> 9 € de crédits = 900 crédits
  assert.equal(costMicros('gpt-6.1-terra', 1_000_000), 3_000_000)
  assert.equal(creditsForCall('gpt-6.1-terra', 1_000_000, true), 900)
  // Modèle inconnu : tarif par défaut (pas de sous-facturation)
  assert.equal(creditsForCall('modele-inconnu', 1_000_000, true), 900)
  assert.equal(costMicros('gpt-6.1-terra', -5), 0)
})

test('allocate : inclus, puis achetés, puis dépassement, reliquat absorbé', () => {
  assert.deepEqual(allocate(50, { includedLeft: 100, purchased: 0, overageLeft: 0 }), { included: 50, purchased: 0, overage: 0 })
  assert.deepEqual(allocate(150, { includedLeft: 100, purchased: 30, overageLeft: 100 }), { included: 100, purchased: 30, overage: 20 })
  // Reliquat : jamais facturé en dépassement au-delà du plafond
  assert.deepEqual(allocate(500, { includedLeft: 10, purchased: 10, overageLeft: 10 }), { included: 480, purchased: 10, overage: 10 })
  assert.deepEqual(allocate(-3, { includedLeft: 10, purchased: 0, overageLeft: 0 }), { included: 0, purchased: 0, overage: 0 })
  assert.equal(available({ includedLeft: -5, purchased: 3, overageLeft: 2 }), 5)
})

test('dépassement : prix entier arrondi au supérieur, plafond respecté', () => {
  assert.equal(overageCents(1), 2) // 1,2 c -> 2 c
  assert.equal(overageCents(1000), 1200)
  assert.equal(overageCreditsForCap(1200), 1000)
  const maxCredits = overageCreditsForCap(MAX_OVERAGE_CAP_CENTS)
  assert.ok(overageCents(maxCredits) <= MAX_OVERAGE_CAP_CENTS)
  assert.equal(overageCreditsForCap(0), 0)
})

test('effectivePlanId : abonnement non actif = Free (pas de fonctions payantes gratuites)', () => {
  assert.equal(effectivePlanId({ plan: 'pro', subscriptionStatus: 'active' }), 'pro')
  assert.equal(effectivePlanId({ plan: 'pro', subscriptionStatus: 'trialing' }), 'pro')
  assert.equal(effectivePlanId({ plan: 'pro', subscriptionStatus: 'past_due' }), 'pro')
  for (const s of ['canceled', 'unpaid', 'incomplete', 'incomplete_expired', 'none', '']) {
    assert.equal(effectivePlanId({ plan: 'business', subscriptionStatus: s }), 'free', s)
  }
  assert.equal(effectivePlanId({ plan: 'hacker', subscriptionStatus: 'active' }), 'free')
})

test('agentAllowed / seatsAllowed', () => {
  assert.equal(agentAllowed(PLANS.free, 'fullstack'), true)
  assert.equal(agentAllowed(PLANS.free, 'devops'), false)
  assert.equal(agentAllowed(PLANS.starter, 'devops'), true)
  assert.equal(seatsAllowed(PLANS.business, 2), 5)
  assert.equal(seatsAllowed(PLANS.pro, 5), 1) // pas de sièges vendus sur Pro
  assert.equal(seatsAllowed(PLANS.business, -4), 3)
})

test('monthlyRecurringCents', () => {
  assert.equal(monthlyRecurringCents('pro', 'month'), 3900)
  assert.equal(monthlyRecurringCents('pro', 'year'), Math.floor(37400 / 12))
  assert.equal(monthlyRecurringCents('business', 'month', 2), 12900 + 3800)
  assert.equal(monthlyRecurringCents('free', null), 0)
})

test('formatEuros', () => {
  assert.match(formatEuros(3900), /^39,00 €$/)
  assert.match(formatEuros(5), /^0,05 €$/)
  assert.match(formatEuros(-1250), /^-12,50 €$/)
})

test('parseLookupKey : refuse les clés inconnues ou forgées', () => {
  assert.deepEqual(parseLookupKey(planLookupKey('pro', 'year')), { type: 'plan', plan: 'pro', interval: 'year' })
  assert.deepEqual(parseLookupKey('fp_seat_month'), { type: 'seat', interval: 'month' })
  for (const k of ['fp_enterprise_month', 'fp_free_month', 'fp_pro_week', 'xfp_pro_month', 'fp_pro_month_x', null, undefined, '']) {
    assert.equal(parseLookupKey(k as string | null | undefined), null, String(k))
  }
})

test('frais Stripe et métriques', () => {
  assert.equal(estimateFeeCents(0), 0)
  assert.equal(estimateFeeCents(3900), 59 + 25)
  assert.equal(grossMarginPct(0, 10), null)
  assert.equal(grossMarginPct(1000, 300), 70)
  assert.equal(estimateLtvCents(3000, 70, 5), 42000)
  assert.equal(estimateLtvCents(3000, 70, 0), null)
  assert.equal(ratioPct(1, 3), 33.3)
  assert.equal(ratioPct(1, 0), null)
  assert.equal(microsToCents(3_000_000), 300)
})
