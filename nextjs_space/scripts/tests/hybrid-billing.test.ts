import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allocateWallet, walletAvailable, computeRollover, rolloverPolicy, resolveFunding, filterChain, modelCompatible, ROLLOVER_DEFAULT } from '../../lib/billing/wallet-core'
import { priceUsage } from '../../lib/billing/usage'
import { PLANS } from '../../lib/billing/plans'
import { recognizedSubscriptionCents } from '../../lib/billing/finance'

const d = (days: number) => new Date(Date.now() + days * 86_400_000)
const wallet = { included: 10, rollover: [{ id: 'r2', remaining: 5, expiresAt: d(20) }, { id: 'r1', remaining: 5, expiresAt: d(5) }], promo: [{ id: 'p', remaining: 3, expiresAt: null }], purchased: 100, overage: 0, reserved: 0 }

test('portefeuille : ordre inclus → reportés (expiration proche d\'abord) → promo → achetés, lots jamais mélangés', () => {
  const a = allocateWallet(20, wallet)
  assert.equal(a.included, 10)
  assert.deepEqual(a.rollover, [{ id: 'r1', n: 5 }, { id: 'r2', n: 5 }])
  assert.equal(a.purchased, 0)
  const b = allocateWallet(130, wallet)
  assert.deepEqual(b.promo, [{ id: 'p', n: 3 }])
  assert.equal(b.purchased, 100)
  assert.equal(b.absorbed, 7) // jamais de solde négatif
  assert.equal(walletAvailable({ ...wallet, reserved: 20 }), 103)
})

test('rollover : plafond 2× par défaut, report partiel, offre gratuite sans report', () => {
  assert.deepEqual(ROLLOVER_DEFAULT, { enabled: true, capMultiplier: 2, validityCycles: 2 })
  const p = rolloverPolicy(PLANS.pro)
  assert.deepEqual(computeRollover({ allocation: 3500, unusedIncluded: 3000, activeRollover: 0, policy: p }), { carry: 3000, excess: 0 })
  assert.deepEqual(computeRollover({ allocation: 3500, unusedIncluded: 3000, activeRollover: 2000, policy: p }), { carry: 1500, excess: 1500 })
  assert.deepEqual(computeRollover({ allocation: 150, unusedIncluded: 150, activeRollover: 0, policy: rolloverPolicy(PLANS.free) }), { carry: 0, excess: 150 })
})

test('routage : financement mission > agent > espace, aucune bascule payante silencieuse', () => {
  assert.equal(resolveFunding('auto', 'byok', 'platform'), 'byok')
  assert.equal(resolveFunding(undefined, null, 'auto'), 'auto')
  const chain = [{ id: 'mine', platformKey: false }, { id: 'abacus', platformKey: true }, { id: 'mine2', platformKey: false }]
  // BYOK indisponible → secours BYOK uniquement, jamais la clé plateforme
  assert.deepEqual(filterChain(chain, { funding: 'auto' }).map((c) => c.id), ['mine', 'mine2'])
  assert.deepEqual(filterChain(chain, { funding: 'platform' }).map((c) => c.id), ['abacus'])
  assert.deepEqual(filterChain(chain, { funding: 'byok', providerId: 'mine2', manual: true }).map((c) => c.id), ['mine2'])
  assert.deepEqual(filterChain(chain, { funding: 'byok', providerId: 'abacus', manual: true }), [])
  assert.deepEqual(filterChain([{ id: 'abacus', platformKey: true }], { funding: 'byok' }), [])
})

test('compatibilité des modèles', () => {
  assert.equal(modelCompatible(['a', 'b'], 'a'), true)
  assert.equal(modelCompatible(['a', 'b'], 'c'), false)
  assert.equal(modelCompatible([], 'any-model'), true)
  assert.equal(modelCompatible([], 'bad model; drop'), false)
})

test('BYOK : tokens jamais facturés ni coûtés chez OBSYR, orchestration facturée', () => {
  const byok = priceUsage({ model: 'gpt-6.1-terra', tokens: 500_000, platformKey: false })
  assert.equal(byok.cost, 0)
  assert.equal(byok.credits, 1)
  assert.equal(byok.orchestration, 1)
  const plat = priceUsage({ model: 'gpt-6.1-terra', tokens: 500_000, platformKey: true })
  assert.ok(plat.credits > 1 && plat.cost > 0 && plat.orchestration === 0)
})

test('finance : CA reconnu étalé (annuel sur 365 j), distinct de la trésorerie encaissée', () => {
  const from = new Date('2026-01-01T00:00:00Z'); const to = new Date('2026-01-31T00:00:00Z')
  const annual = recognizedSubscriptionCents({ amountCents: 36500, refundedCents: 0, createdAt: from, annual: true }, from, to)
  assert.equal(annual, 3000) // 30 jours sur 365 : 30 €, alors que 365 € ont été encaissés
  const monthly = recognizedSubscriptionCents({ amountCents: 3000, refundedCents: 1000, createdAt: from, annual: false }, from, to)
  assert.equal(monthly, 2000)
})
