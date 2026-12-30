import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { log } from '@/lib/logger'
import { PLANS, effectivePlanId, overageCreditsForCap, type PlanDef, type PlanId } from './plans'
import { costMicros, creditsForCall, type Balance } from './costs'
import {
  allocateWallet, walletAvailable, sumLots, computeRollover, rolloverPolicy, addCycles,
  BYOK_ORCHESTRATION_CREDITS_PER_CALL, type Wallet, type LotRef,
} from './wallet-core'

type Db = Prisma.TransactionClient | typeof prisma

export class QuotaError extends Error {
  constructor(message: string, public code: 'credits' | 'missions' | 'agent' | 'automations' | 'feature' | 'funding') { super(message) }
}

export function periodStartFor(ws: { currentPeriodStart: Date | null; subscriptionStatus: string }, now = new Date()): Date {
  if (ws.currentPeriodStart && ['active', 'trialing', 'past_due'].includes(ws.subscriptionStatus) && ws.currentPeriodStart <= now) return ws.currentPeriodStart
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
}

export interface BillingState {
  planId: PlanId
  plan: PlanDef
  periodStart: Date
  includedUsed: number
  overageUsed: number
  missionsUsed: number
  balance: Balance
  wallet: Wallet
  costMicrosPeriod: number
}

const lotRef = (l: { id: string; remaining: number; expiresAt: Date | null }): LotRef => ({ id: l.id, remaining: l.remaining, expiresAt: l.expiresAt })

export async function getBillingState(workspaceId: string, preloaded?: Prisma.WorkspaceGetPayload<object>, db: Db = prisma): Promise<BillingState> {
  const ws = preloaded ?? await db.workspace.findUniqueOrThrow({ where: { id: workspaceId } })
  const planId = effectivePlanId(ws)
  const plan = PLANS[planId]
  const periodStart = periodStartFor(ws)
  const now = new Date()
  const [agg, missionsUsed, lots, holds] = await Promise.all([
    db.usageEvent.aggregate({ where: { workspaceId, createdAt: { gte: periodStart } }, _sum: { creditsIncluded: true, creditsOverage: true, costMicros: true } }),
    db.agentExecution.count({ where: { workspaceId, createdAt: { gte: periodStart } } }),
    db.creditLot.findMany({ where: { workspaceId, remaining: { gt: 0 }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true, source: true, remaining: true, expiresAt: true } }),
    db.creditReservation.aggregate({ where: { workspaceId, status: 'reserved', expiresAt: { gt: now } }, _sum: { credits: true } }),
  ])
  const includedUsed = agg._sum.creditsIncluded ?? 0
  const overageUsed = agg._sum.creditsOverage ?? 0
  const overageLeft = plan.overage && ws.overageEnabled && ws.subscriptionStatus === 'active' && ws.stripeSubscriptionId ? Math.max(0, overageCreditsForCap(ws.overageCapCents) - overageUsed) : 0
  const rollover = lots.filter((l) => l.source === 'rollover').map(lotRef)
  const promo = lots.filter((l) => l.source === 'promo').map(lotRef)
  const includedLeft = Math.max(0, plan.includedCredits - includedUsed)
  const reserved = holds._sum.credits ?? 0
  return {
    planId, plan, periodStart, includedUsed, overageUsed, missionsUsed,
    balance: { includedLeft, purchased: ws.purchasedCredits, overageLeft, rollover: sumLots(rollover), promo: sumLots(promo), reserved },
    wallet: { included: includedLeft, rollover, promo, purchased: ws.purchasedCredits, overage: overageLeft, reserved },
    costMicrosPeriod: agg._sum.costMicros ?? 0,
  }
}

/** Vérification côté serveur avant toute action consommatrice. En BYOK, les frais d'orchestration restent dus. */
export async function assertCanConsume(workspaceId: string, opts: { mission?: boolean; platformKey?: boolean } = {}): Promise<BillingState> {
  const st = await getBillingState(workspaceId)
  if (opts.mission && st.missionsUsed >= st.plan.missionsPerPeriod) {
    throw new QuotaError(`Quota de missions atteint pour l'offre ${st.plan.name} (${st.plan.missionsPerPeriod} par période). Passez à l'offre supérieure ou attendez le renouvellement.`, 'missions')
  }
  const need = opts.platformKey === false ? BYOK_ORCHESTRATION_CREDITS_PER_CALL : 1
  if (walletAvailable(st.wallet) < need) {
    throw new QuotaError(opts.platformKey === false
      ? 'Crédits Kyrionn épuisés : avec vos propres clés, les tokens sont facturés par votre fournisseur mais l\'orchestration Kyrionn consomme des crédits. Achetez un pack ou passez à l\'offre supérieure.'
      : 'Crédits IA épuisés. Achetez un pack, activez le dépassement plafonné ou passez à l\'offre supérieure.', 'credits')
  }
  return st
}

export interface UsageInput {
  kind: 'chat' | 'mission' | 'automation' | 'video'
  refId?: string
  agentSlug?: string
  userId?: string
  provider: string
  model: string
  tokens: number
  platformKey: boolean
  /** Montant forfaitaire (ex. vidéo facturée à la seconde) au lieu du calcul par tokens. */
  fixedCredits?: number
  fixedCostMicros?: number
}

/** Crédits d'un appel : tokens plateforme (BYOK = 0) + frais d'orchestration BYOK. Coût OBSYR : 0 en BYOK. */
export function priceUsage(u: Pick<UsageInput, 'model' | 'tokens' | 'platformKey' | 'fixedCredits' | 'fixedCostMicros'>) {
  const orchestration = u.platformKey || u.fixedCredits !== undefined ? 0 : BYOK_ORCHESTRATION_CREDITS_PER_CALL
  const credits = u.fixedCredits ?? creditsForCall(u.model, u.tokens, u.platformKey) + orchestration
  const cost = u.platformKey ? u.fixedCostMicros ?? costMicros(u.model, u.tokens) : 0
  return { credits, cost, orchestration }
}

/** Verrou pessimiste par portefeuille : sérialise débits et réservations concurrents d'un même espace. */
async function lockWallet(tx: Prisma.TransactionClient, workspaceId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "flowpilot"."Workspace" WHERE id = ${workspaceId} FOR UPDATE`
  if (!rows.length) throw new Error('Espace introuvable')
}

/** Débit définitif, à appeler sous verrou. Retourne la répartition par lot. */
async function debitLocked(tx: Prisma.TransactionClient, workspaceId: string, u: UsageInput, reservationId?: string) {
  const { credits, cost, orchestration } = priceUsage(u)
  const st = await getBillingState(workspaceId, undefined, tx)
  // Le débit d'une réservation peut utiliser ses propres crédits réservés.
  const a = allocateWallet(credits, { ...st.wallet, reserved: 0 })
  for (const l of [...a.rollover, ...a.promo]) {
    const r = await tx.creditLot.updateMany({ where: { id: l.id, remaining: { gte: l.n } }, data: { remaining: { decrement: l.n } } })
    if (r.count === 0) throw new Error('lot_conflict')
  }
  if (a.purchased > 0) {
    const r = await tx.workspace.updateMany({ where: { id: workspaceId, purchasedCredits: { gte: a.purchased } }, data: { purchasedCredits: { decrement: a.purchased } } })
    if (r.count === 0) throw new Error('purchased_conflict')
  }
  if (a.absorbed > 0) log('warn', 'usage.absorbed', { workspaceId, absorbed: a.absorbed })
  const sum = (xs: { n: number }[]) => xs.reduce((s, x) => s + x.n, 0)
  await tx.usageEvent.create({
    data: {
      workspaceId, userId: u.userId, kind: u.kind, refId: u.refId, agentSlug: u.agentSlug, provider: u.provider, model: u.model,
      platformKey: u.platformKey, funding: u.platformKey ? 'platform' : 'byok', tokens: u.tokens, costMicros: cost,
      creditsIncluded: a.included + a.absorbed, creditsRollover: sum(a.rollover), creditsPromo: sum(a.promo),
      creditsPurchased: a.purchased, creditsOverage: a.overage, orchestrationCredits: orchestration, reservationId,
    },
  })
  return { st, credits, included: a.included }
}

/** Enregistre une consommation réelle et débite le portefeuille (transaction verrouillée, aucun solde négatif). */
export async function recordUsage(workspaceId: string, u: UsageInput): Promise<{ credits: number }> {
  const { credits } = priceUsage(u)
  try {
    const r = await prisma.$transaction(async (tx) => { await lockWallet(tx, workspaceId); return debitLocked(tx, workspaceId, u) }, { timeout: 15000 })
    await maybeAlert(workspaceId, r.st, r.included).catch(() => undefined)
  } catch (e) {
    log('error', 'usage.record_failed', { workspaceId, error: (e as Error).message })
  }
  return { credits }
}

/* ---------- Moteur transactionnel : prévision → réservation → débit réel → libération ---------- */

export interface ReserveInput { key: string; credits: number; kind: UsageInput['kind']; funding?: 'platform' | 'byok'; refId?: string; agentSlug?: string; ttlMs?: number }

/** Réserve des crédits (idempotent sur `key`). Refuse si le disponible, réservations comprises, est insuffisant. */
export async function reserveCredits(workspaceId: string, r: ReserveInput) {
  if (!Number.isInteger(r.credits) || r.credits < 0) throw new Error('Réservation invalide')
  return prisma.$transaction(async (tx) => {
    await lockWallet(tx, workspaceId)
    const existing = await tx.creditReservation.findUnique({ where: { key: r.key } })
    if (existing) {
      if (existing.workspaceId !== workspaceId) throw new Error('Réservation d\'un autre espace')
      return existing
    }
    const st = await getBillingState(workspaceId, undefined, tx)
    if (walletAvailable(st.wallet) < r.credits) throw new QuotaError(`Crédits insuffisants : ${r.credits} requis, ${walletAvailable(st.wallet)} disponibles.`, 'credits')
    return tx.creditReservation.create({
      data: { workspaceId, key: r.key, credits: r.credits, kind: r.kind, funding: r.funding ?? 'platform', refId: r.refId, agentSlug: r.agentSlug, expiresAt: new Date(Date.now() + (r.ttlMs ?? 2 * 3600_000)) },
    })
  }, { timeout: 15000 })
}

/** Débit définitif d'une réservation sur la mesure réelle ; le reliquat est libéré. Rejouable sans double débit. */
export async function settleReservation(workspaceId: string, key: string, actual: UsageInput) {
  return prisma.$transaction(async (tx) => {
    await lockWallet(tx, workspaceId)
    const res = await tx.creditReservation.findUnique({ where: { key } })
    if (!res || res.workspaceId !== workspaceId) throw new Error('Réservation introuvable')
    if (res.status !== 'reserved') return { status: res.status, credits: res.settledCredits, replay: true }
    const fundingOk = (res.funding === 'byok') === !actual.platformKey
    if (!fundingOk) throw new QuotaError('Le mode de financement a changé en cours d\'exécution : refusé.', 'funding')
    const d = await debitLocked(tx, workspaceId, actual, res.id)
    await tx.creditReservation.update({ where: { id: res.id }, data: { status: 'settled', settledCredits: d.credits } })
    return { status: 'settled', credits: d.credits, released: Math.max(0, res.credits - d.credits), replay: false }
  }, { timeout: 15000 })
}

/** Libère une réservation sans débit (échec, annulation). `refunded` = échec du fournisseur. */
export async function releaseReservation(workspaceId: string, key: string, reason: 'released' | 'refunded' = 'released') {
  const r = await prisma.creditReservation.updateMany({ where: { key, workspaceId, status: 'reserved' }, data: { status: reason } })
  return r.count === 1
}

async function maybeAlert(workspaceId: string, st: BillingState, addedIncluded: number) {
  const total = st.plan.includedCredits
  if (!total) return
  const before = st.includedUsed / total
  const after = (st.includedUsed + addedIncluded) / total
  const threshold = before < 1 && after >= 1 ? 100 : before < 0.8 && after >= 0.8 ? 80 : null
  if (!threshold) return
  const owners = await prisma.workspaceMember.findMany({ where: { workspaceId, role: { in: ['owner', 'admin'] } }, select: { userId: true } })
  await prisma.notification.createMany({
    data: owners.map((o) => ({
      userId: o.userId, workspaceId, type: 'billing',
      title: threshold === 100 ? 'Crédits inclus épuisés' : '80 % des crédits inclus utilisés',
      message: threshold === 100
        ? 'Vos crédits inclus sont épuisés. Les crédits reportés, promotionnels, achetés puis le dépassement (si activé) prennent le relais.'
        : `Vous avez utilisé 80 % des ${total} crédits inclus de la période.`,
      data: JSON.stringify({ threshold, periodStart: st.periodStart.toISOString() }),
    })),
  })
}

/** Crédite (ou débite) des crédits achetés de façon idempotente : une même clé n'est appliquée qu'une fois. */
export async function grantCredits(workspaceId: string, delta: number, reason: string, idempotencyKey: string, actorId?: string, note?: string): Promise<{ applied: boolean; balance: number }> {
  if (!Number.isInteger(delta) || delta === 0) throw new Error('Montant de crédits invalide')
  try {
    return await prisma.$transaction(async (tx) => {
      await lockWallet(tx, workspaceId)
      const existing = await tx.creditLedger.findUnique({ where: { idempotencyKey } })
      if (existing) return { applied: false, balance: existing.balanceAfter }
      const ws = await tx.workspace.findUniqueOrThrow({ where: { id: workspaceId } })
      const applied = delta < 0 ? -Math.min(-delta, ws.purchasedCredits) : delta
      const upd = await tx.workspace.update({ where: { id: workspaceId }, data: { purchasedCredits: { increment: applied } } })
      await tx.creditLedger.create({ data: { workspaceId, delta: applied, reason, idempotencyKey, balanceAfter: upd.purchasedCredits, actorId, note } })
      return { applied: true, balance: upd.purchasedCredits }
    })
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      const row = await prisma.creditLedger.findUnique({ where: { idempotencyKey } })
      return { applied: false, balance: row?.balanceAfter ?? 0 }
    }
    throw e
  }
}

/** Lot promotionnel (parrainage, geste commercial) : distinct des crédits achetés, sans expiration par défaut. */
export async function grantPromo(workspaceId: string, credits: number, reason: string, idempotencyKey: string, opts: { actorId?: string; note?: string; expiresAt?: Date } = {}) {
  if (!Number.isInteger(credits) || credits <= 0) throw new Error('Montant de crédits invalide')
  try {
    return await prisma.$transaction(async (tx) => {
      if (await tx.creditLedger.findUnique({ where: { idempotencyKey } })) return { applied: false }
      await tx.creditLot.create({ data: { workspaceId, source: 'promo', granted: credits, remaining: credits, expiresAt: opts.expiresAt, idempotencyKey: `lot:${idempotencyKey}`, note: opts.note } })
      const total = await tx.creditLot.aggregate({ where: { workspaceId, source: 'promo', remaining: { gt: 0 } }, _sum: { remaining: true } })
      await tx.creditLedger.create({ data: { workspaceId, delta: credits, reason, idempotencyKey, balanceAfter: total._sum.remaining ?? credits, actorId: opts.actorId, note: `[promo] ${opts.note ?? ''}`.trim() } })
      return { applied: true }
    })
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { applied: false }
    throw e
  }
}

/**
 * Attribution d'un cycle payé (renouvellement confirmé par Stripe) : report des crédits inclus non utilisés du cycle
 * précédent dans un lot « rollover » daté, plafonné par l'offre. Idempotent sur cycleKey (id de facture).
 */
export async function grantCycle(workspaceId: string, cycleKey: string, newPeriodStart: Date) {
  return prisma.$transaction(async (tx) => {
    await lockWallet(tx, workspaceId)
    if (await tx.creditLedger.findUnique({ where: { idempotencyKey: `cycle:${cycleKey}` } })) return { applied: false, carry: 0, excess: 0 }
    const ws = await tx.workspace.findUniqueOrThrow({ where: { id: workspaceId } })
    const plan = PLANS[effectivePlanId(ws)]
    const policy = rolloverPolicy(plan)
    const prevStart = addCycles(newPeriodStart, ws.billingInterval, -1)
    const now = new Date()
    const [used, active] = await Promise.all([
      tx.usageEvent.aggregate({ where: { workspaceId, createdAt: { gte: prevStart, lt: newPeriodStart } }, _sum: { creditsIncluded: true } }),
      tx.creditLot.aggregate({ where: { workspaceId, source: 'rollover', remaining: { gt: 0 }, expiresAt: { gt: newPeriodStart > now ? newPeriodStart : now } }, _sum: { remaining: true } }),
    ])
    const unused = Math.max(0, plan.includedCredits - (used._sum.creditsIncluded ?? 0))
    const { carry, excess } = computeRollover({ allocation: plan.includedCredits, unusedIncluded: unused, activeRollover: active._sum.remaining ?? 0, policy })
    if (carry > 0) {
      await tx.creditLot.create({ data: { workspaceId, source: 'rollover', granted: carry, remaining: carry, expiresAt: addCycles(newPeriodStart, ws.billingInterval, policy.validityCycles), cycleKey, idempotencyKey: `rollover:${cycleKey}`, note: `Report du cycle ${prevStart.toISOString().slice(0, 10)}` } })
    }
    const totalRollover = (active._sum.remaining ?? 0) + carry
    await tx.creditLedger.create({ data: { workspaceId, delta: carry, reason: 'rollover', idempotencyKey: `cycle:${cycleKey}`, balanceAfter: totalRollover, note: `[rollover] report ${carry}, non reporté (plafond ${policy.capMultiplier}×) ${excess}` } })
    return { applied: true, carry, excess }
  }, { timeout: 15000 })
}

/** Journalise l'expiration des lots échus (la lecture les ignore déjà). Ne touche jamais aux crédits achetés. */
export async function expireLots(workspaceId: string) {
  const now = new Date()
  const lots = await prisma.creditLot.findMany({ where: { workspaceId, remaining: { gt: 0 }, expiresAt: { lte: now } } })
  for (const l of lots) {
    await prisma.$transaction(async (tx) => {
      const r = await tx.creditLot.updateMany({ where: { id: l.id, remaining: l.remaining }, data: { remaining: 0 } })
      if (r.count === 1) await tx.creditLedger.create({ data: { workspaceId, delta: -l.remaining, reason: `${l.source}_expired`, idempotencyKey: `expire:${l.id}`, balanceAfter: 0, note: `[${l.source}] lot expiré le ${l.expiresAt!.toISOString().slice(0, 10)}` } })
    })
  }
  return lots.length
}
