import Stripe from 'stripe'
import type { Interval, PlanId, CreditPackId } from '@/lib/billing/plans'

let client: Stripe | null = null

/** Client Stripe côté serveur. Renvoie null tant que STRIPE_SECRET_KEY n'est pas configurée (aucune simulation). */
export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY
  if (!key) return null
  if (!client) client = new Stripe(key, { maxNetworkRetries: 2, appInfo: { name: 'KYRIONN' } })
  return client
}

export function stripeConfigured(): boolean {
  return !!process.env.STRIPE_SECRET_KEY
}

export const planLookupKey = (plan: PlanId, interval: Interval) => `fp_${plan}_${interval}`
export const seatLookupKey = (interval: Interval) => `fp_seat_${interval}`
export const packLookupKey = (pack: CreditPackId) => `fp_credits_${pack}`
export const videoLookupKey = (interval: Interval) => `fp_video_${interval}`

/** Analyse une lookup_key de prix d'abonnement : fp_<plan>_<interval>, fp_seat_<interval> ou fp_video_<interval>. */
export function parseLookupKey(key: string | null | undefined): { type: 'plan'; plan: PlanId; interval: Interval } | { type: 'seat' | 'video'; interval: Interval } | null {
  const m = /^fp_(starter|pro|business|seat|video)_(month|year)$/.exec(key ?? '')
  if (!m) return null
  if (m[1] === 'seat' || m[1] === 'video') return { type: m[1], interval: m[2] as Interval }
  return { type: 'plan', plan: m[1] as PlanId, interval: m[2] as Interval }
}

export async function priceIdFor(stripe: Stripe, lookupKey: string): Promise<string> {
  const res = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 })
  const p = res.data[0]
  if (!p) throw new Error(`Prix Stripe introuvable pour ${lookupKey} : exécutez scripts/stripe-setup.ts`)
  return p.id
}

/** Frais Stripe estimés (cartes UE standard : 1,5 % + 0,25 €). Hypothèse, à remplacer par balance_transaction si besoin. */
export function estimateFeeCents(amountCents: number): number {
  return amountCents > 0 ? Math.round((amountCents * 15) / 1000) + 25 : 0
}
