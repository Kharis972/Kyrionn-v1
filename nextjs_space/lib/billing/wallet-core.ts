/**
 * Portefeuille KYRIONN — règles pures (sans base de données), testées par scripts/tests/hybrid-billing.test.ts.
 * Lots distincts, jamais mélangés : inclus du cycle → reportés (rollover) → promotionnels → achetés → dépassement.
 */
import type { PlanDef, PlanId } from './plans'

export interface LotRef { id: string; remaining: number; expiresAt: Date | null }
export interface Wallet {
  included: number
  rollover: LotRef[]
  promo: LotRef[]
  purchased: number
  overage: number
  reserved: number
}
export interface WalletAllocation {
  included: number
  rollover: { id: string; n: number }[]
  promo: { id: string; n: number }[]
  purchased: number
  overage: number
  /** Part non couverte d'un appel déjà exécuté : perte absorbée par la plateforme, jamais un solde négatif. */
  absorbed: number
}

const byExpiry = (a: LotRef, b: LotRef) => (a.expiresAt?.getTime() ?? Infinity) - (b.expiresAt?.getTime() ?? Infinity)
export const sumLots = (lots: LotRef[]) => lots.reduce((s, l) => s + Math.max(0, l.remaining), 0)

export function walletAvailable(w: Wallet): number {
  return Math.max(0, Math.max(0, w.included) + sumLots(w.rollover) + sumLots(w.promo) + Math.max(0, w.purchased) + Math.max(0, w.overage) - Math.max(0, w.reserved))
}

export function allocateWallet(charge: number, w: Wallet): WalletAllocation {
  let rest = Math.max(0, Math.floor(charge))
  const take = (avail: number) => { const n = Math.min(rest, Math.max(0, avail)); rest -= n; return n }
  const included = take(w.included)
  const fromLots = (lots: LotRef[]) => [...lots].sort(byExpiry).map((l) => ({ id: l.id, n: take(l.remaining) })).filter((x) => x.n > 0)
  const rollover = fromLots(w.rollover)
  const promo = fromLots(w.promo)
  const purchased = take(w.purchased)
  const overage = take(w.overage)
  return { included, rollover, promo, purchased, overage, absorbed: rest }
}

/* ---------- Rollover ---------- */

export interface RolloverPolicy { enabled: boolean; capMultiplier: number; validityCycles: number }
/** Valeurs commerciales officielles : rollover activé, plafond 2× l'allocation d'un cycle, validité 2 cycles. */
export const ROLLOVER_DEFAULT: RolloverPolicy = { enabled: true, capMultiplier: 2, validityCycles: 2 }
/** Paramètres modifiables par offre. Free n'a pas de cycle payé : pas de report. */
export const ROLLOVER_BY_PLAN: Partial<Record<PlanId, Partial<RolloverPolicy>>> = {
  free: { enabled: false },
}
export function rolloverPolicy(plan: Pick<PlanDef, 'id'>): RolloverPolicy {
  return { ...ROLLOVER_DEFAULT, ...(ROLLOVER_BY_PLAN[plan.id] ?? {}) }
}

/**
 * Report en fin de cycle. Le plafond s'applique au total des crédits d'origine « inclus » disponibles au début
 * du nouveau cycle (allocation du cycle + lots reportés encore valides) : il vaut capMultiplier × allocation.
 * L'excédent n'est pas reporté et est journalisé (jamais de crédit acheté concerné).
 */
export function computeRollover(p: { allocation: number; unusedIncluded: number; activeRollover: number; policy: RolloverPolicy }): { carry: number; excess: number } {
  const unused = Math.max(0, Math.floor(p.unusedIncluded))
  if (!p.policy.enabled || p.allocation <= 0) return { carry: 0, excess: unused }
  const room = Math.max(0, Math.floor((p.policy.capMultiplier - 1) * p.allocation) - Math.max(0, p.activeRollover))
  const carry = Math.min(unused, room)
  return { carry, excess: unused - carry }
}

export function addCycles(d: Date, interval: string | null, n: number): Date {
  const r = new Date(d)
  if (interval === 'year') r.setUTCFullYear(r.getUTCFullYear() + n)
  else r.setUTCMonth(r.getUTCMonth() + n)
  return r
}

/* ---------- BYOK ---------- */

/** Frais d'orchestration Kyrionn par appel modèle BYOK (orchestration, coordination multi-agents, workflows, outils). */
export const BYOK_ORCHESTRATION_CREDITS_PER_CALL = 1

export type Funding = 'auto' | 'platform' | 'byok'
export const isFunding = (v: unknown): v is Funding => v === 'auto' || v === 'platform' || v === 'byok'

/** Mission > agent > espace. Le résultat est figé pour toute l'exécution. */
export function resolveFunding(...choices: (string | null | undefined)[]): Funding {
  for (const c of choices) if (isFunding(c) && c !== 'auto') return c
  return 'auto'
}

/**
 * Chaîne de fournisseurs autorisée. Jamais de basculement payant silencieux : tous les maillons partagent le mode de
 * financement du premier ; en routage manuel, seul le fournisseur imposé est utilisé.
 */
export function filterChain<T extends { id?: string; platformKey: boolean }>(chain: T[], o: { funding: Funding; providerId?: string | null; manual?: boolean }): T[] {
  let c = chain
  if (o.funding === 'platform') c = c.filter((p) => p.platformKey)
  if (o.funding === 'byok') c = c.filter((p) => !p.platformKey)
  if (o.providerId) {
    const forced = c.find((p) => p.id === o.providerId)
    if (forced) c = o.manual ? [forced] : [forced, ...c.filter((p) => p !== forced)]
    else if (o.manual) return []
  }
  if (!c.length) return []
  const head = c[0].platformKey
  return c.filter((p) => p.platformKey === head)
}

/** Compatibilité modèle / fournisseur : un fournisseur qui déclare ses modèles n'accepte que ceux-là. */
export function modelCompatible(providerModels: string[], model: string | null | undefined): boolean {
  if (!model) return true
  if (!/^[\w.:/-]{1,100}$/.test(model)) return false
  return providerModels.length === 0 || providerModels.includes(model)
}
