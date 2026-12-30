/**
 * Grille tarifaire KYRIONN. Montants en centimes d'euro (entiers, jamais de flottants).
 * 1 crédit = 0,01 € de valeur de vente. Les crédits ne sont débités que pour les appels
 * passant par la clé plateforme ; avec sa propre clé (BYOK, Pro+), seule l'exécution est comptée.
 */
export type PlanId = 'free' | 'starter' | 'pro' | 'business' | 'enterprise'
export type Interval = 'month' | 'year'

export interface PlanDef {
  id: PlanId
  name: string
  tagline: string
  priceMonthCents: number | null
  priceYearCents: number | null
  includedCredits: number
  missionsPerPeriod: number
  allowedAgents: 'all' | string[]
  activeAutomations: number
  scheduledAutomations: boolean
  includedSeats: number
  extraSeatMonthCents: number | null
  extraSeatYearCents: number | null
  historyDays: number | null
  byok: boolean
  overage: boolean
  priority: 'standard' | 'haute' | 'maximale'
  support: string
  trialDays: number
  highlights: string[]
}

export const FREE_AGENTS = ['fullstack', 'backend', 'uiux', 'security', 'qa-debug', 'product-manager', 'architect', 'frontend', 'documentation', 'assets', 'delivery', 'reviewer']

export const PLANS: Record<PlanId, PlanDef> = {
  free: {
    id: 'free', name: 'Free', tagline: 'Découvrir l\'orchestration multi-agents',
    priceMonthCents: 0, priceYearCents: 0, includedCredits: 150, missionsPerPeriod: 15,
    allowedAgents: FREE_AGENTS, activeAutomations: 1, scheduledAutomations: false,
    includedSeats: 1, extraSeatMonthCents: null, extraSeatYearCents: null, historyDays: 30,
    byok: false, overage: false, priority: 'standard', support: 'Documentation', trialDays: 0,
    highlights: ['150 crédits IA / mois', '15 missions / mois', '12 agents dont le studio de production', 'Historique 30 jours'],
  },
  starter: {
    id: 'starter', name: 'Starter', tagline: 'Pour les indépendants et makers',
    priceMonthCents: 1200, priceYearCents: 11500, includedCredits: 1000, missionsPerPeriod: 150,
    allowedAgents: 'all', activeAutomations: 5, scheduledAutomations: true,
    includedSeats: 1, extraSeatMonthCents: null, extraSeatYearCents: null, historyDays: 90,
    byok: false, overage: true, priority: 'standard', support: 'E-mail (72 h ouvrées)', trialDays: 0,
    highlights: ['1 000 crédits IA / mois', '150 missions / mois', 'Les 20 agents', '5 automatisations planifiées', 'Historique 90 jours'],
  },
  pro: {
    id: 'pro', name: 'Pro', tagline: 'Pour les développeurs et utilisateurs avancés',
    priceMonthCents: 3900, priceYearCents: 37400, includedCredits: 3500, missionsPerPeriod: 750,
    allowedAgents: 'all', activeAutomations: 25, scheduledAutomations: true,
    includedSeats: 1, extraSeatMonthCents: null, extraSeatYearCents: null, historyDays: 365,
    byok: true, overage: true, priority: 'haute', support: 'E-mail (24 h ouvrées)', trialDays: 14,
    highlights: ['3 500 crédits IA / mois', '750 missions / mois', 'Vos propres clés IA (BYOK) : tokens facturés par votre fournisseur, seule l’orchestration consomme des crédits', '25 automatisations', 'Historique 1 an', 'Essai 14 jours'],
  },
  business: {
    id: 'business', name: 'Business', tagline: 'Pour les équipes et PME',
    priceMonthCents: 12900, priceYearCents: 123800, includedCredits: 15000, missionsPerPeriod: 4000,
    allowedAgents: 'all', activeAutomations: 150, scheduledAutomations: true,
    includedSeats: 3, extraSeatMonthCents: 1900, extraSeatYearCents: 18200, historyDays: null,
    byok: true, overage: true, priority: 'maximale', support: 'Support prioritaire (8 h ouvrées)', trialDays: 0,
    highlights: ['15 000 crédits IA / mois (mutualisés)', '4 000 missions / mois', '3 sièges inclus, +19 €/siège', '150 automatisations', 'Historique illimité', 'Traitement prioritaire'],
  },
  enterprise: {
    id: 'enterprise', name: 'Enterprise', tagline: 'Pour les organisations aux besoins avancés',
    priceMonthCents: null, priceYearCents: null, includedCredits: 100000, missionsPerPeriod: 50000,
    allowedAgents: 'all', activeAutomations: 2000, scheduledAutomations: true,
    includedSeats: 10, extraSeatMonthCents: null, extraSeatYearCents: null, historyDays: null,
    byok: true, overage: true, priority: 'maximale', support: 'Interlocuteur dédié, SLA contractuel', trialDays: 0,
    highlights: ['Volumes sur mesure', 'SSO / SLA / DPA', 'Déploiement accompagné', 'Facturation sur devis'],
  },
}

export const SELF_SERVE_PLANS: PlanId[] = ['starter', 'pro', 'business']

/** Packs de crédits (paiement ponctuel). Les bonus sont réels, sans date limite artificielle. */
export const CREDIT_PACKS = [
  { id: 'pack_1000', credits: 1000, priceCents: 1000, label: '1 000 crédits' },
  { id: 'pack_5500', credits: 5500, priceCents: 5000, label: '5 500 crédits (+10 %)' },
  { id: 'pack_24000', credits: 24000, priceCents: 20000, label: '24 000 crédits (+20 %)' },
] as const
export type CreditPackId = (typeof CREDIT_PACKS)[number]['id']

/**
 * Option « Vidéo IA » : module complémentaire facultatif ajouté à un abonnement payant (Starter, Pro, Business).
 * L'abonnement à l'option donne accès à l'agent Vidéo ; chaque vidéo réussie débite des crédits selon sa durée.
 * Coût fournisseur (hypothèse) : Kling v3 standard sans audio ≈ 0,084 $/s ≈ 0,078 €/s, × CREDIT_MARKUP (3) ≈ 24 cr./s → 25 cr./s.
 */
export const VIDEO_ADDON = {
  name: 'Vidéo IA',
  priceMonthCents: 900,
  priceYearCents: 8600,
  creditsPerSecond: 25,
  durations: [5, 10] as const,
  aspectRatios: ['16:9', '9:16', '1:1'] as const,
  eligiblePlans: ['starter', 'pro', 'business', 'enterprise'] as PlanId[],
  highlights: ['Agent Vidéo IA : vos demandes transformées en vidéos', 'Clips de 5 ou 10 secondes, formats 16:9, 9:16 et 1:1', '25 crédits par seconde de vidéo réussie (aucun débit en cas d’échec)', 'Vidéos conservées dans votre espace, téléchargeables en MP4'],
}
export type VideoDuration = (typeof VIDEO_ADDON.durations)[number]
export type VideoAspect = (typeof VIDEO_ADDON.aspectRatios)[number]
export const videoCredits = (seconds: number) => Math.max(0, Math.ceil(seconds)) * VIDEO_ADDON.creditsPerSecond

/** Prix d'un crédit en dépassement : 1,2 centime (millièmes de centime pour rester entier). */
export const OVERAGE_MILLICENTS_PER_CREDIT = 1200
export const MAX_OVERAGE_CAP_CENTS = 50000
export const REFERRAL_REWARD_CREDITS = 1000

export function overageCents(credits: number): number {
  return Math.ceil((credits * OVERAGE_MILLICENTS_PER_CREDIT) / 1000)
}
export function overageCreditsForCap(capCents: number): number {
  return Math.floor((capCents * 1000) / OVERAGE_MILLICENTS_PER_CREDIT)
}

export function isPlanId(v: unknown): v is PlanId {
  return typeof v === 'string' && v in PLANS
}

/** Plan réellement applicable : un abonnement non actif retombe sur Free. past_due garde le plan (période de grâce Stripe). */
export function effectivePlanId(ws: { plan: string; subscriptionStatus: string }): PlanId {
  if (!isPlanId(ws.plan) || ws.plan === 'free') return 'free'
  return ['active', 'trialing', 'past_due'].includes(ws.subscriptionStatus) ? ws.plan : 'free'
}

export function agentAllowed(plan: PlanDef, slug: string): boolean {
  return plan.allowedAgents === 'all' || plan.allowedAgents.includes(slug)
}

export function seatsAllowed(plan: PlanDef, extraSeats: number): number {
  return plan.includedSeats + (plan.extraSeatMonthCents ? Math.max(0, extraSeats) : 0)
}

/** Revenu mensuel récurrent d'un abonnement (centimes). L'annuel est ramené au mois (arrondi inférieur). */
export function monthlyRecurringCents(planId: PlanId, interval: Interval | null, extraSeats = 0): number {
  const p = PLANS[planId]
  if (interval === 'year') return Math.floor(((p.priceYearCents ?? 0) + extraSeats * (p.extraSeatYearCents ?? 0)) / 12)
  return (p.priceMonthCents ?? 0) + extraSeats * (p.extraSeatMonthCents ?? 0)
}

export function formatEuros(cents: number): string {
  const neg = cents < 0
  const abs = Math.abs(cents)
  const s = `${Math.floor(abs / 100).toLocaleString('fr-FR')},${String(abs % 100).padStart(2, '0')} €`
  return neg ? `-${s}` : s
}
