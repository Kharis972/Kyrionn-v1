/** Comptabilité OBSYR CORP — règles pures. Montants en centimes entiers. */
export const COST_CATEGORIES = ['abacus', 'cloud', 'ollama_infra', 'stripe_fees', 'other'] as const
export type CostCategory = (typeof COST_CATEGORIES)[number]
export const COST_LABEL: Record<CostCategory, string> = { abacus: 'Abacus (IA)', cloud: 'Cloud / hébergement', ollama_infra: 'Ollama / infrastructure', stripe_fees: 'Frais de paiement (hors estimation)', other: 'Autre' }

/** Valeur nominale d'un crédit : 1 crédit = 0,01 €. Ce n'est ni du chiffre d'affaires ni de la trésorerie. */
export const CREDIT_NOMINAL_CENTS = 1

const DAY = 86_400_000
/** Part d'un intervalle [s, e[ comprise dans la fenêtre [from, to[ (0..1). */
export function overlapRatio(s: Date, e: Date, from: Date, to: Date): number {
  const span = e.getTime() - s.getTime()
  if (span <= 0) return s >= from && s < to ? 1 : 0
  const o = Math.min(e.getTime(), to.getTime()) - Math.max(s.getTime(), from.getTime())
  return Math.max(0, Math.min(1, o / span))
}

/**
 * Chiffre d'affaires reconnu d'un abonnement sur la fenêtre : étalé sur la période payée (30 j mensuel, 365 j annuel),
 * net des remboursements. La trésorerie, elle, est encaissée en une fois.
 */
export function recognizedSubscriptionCents(p: { amountCents: number; refundedCents: number; createdAt: Date; annual: boolean }, from: Date, to: Date): number {
  const end = new Date(p.createdAt.getTime() + (p.annual ? 365 : 30) * DAY)
  return Math.round((p.amountCents - p.refundedCents) * overlapRatio(p.createdAt, end, from, to))
}
