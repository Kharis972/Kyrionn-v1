/**
 * Réconciliation avant application du plafond de rollover (lecture seule sur les soldes : aucun crédit retiré).
 * - Les crédits achetés existants restent dans Workspace.purchasedCredits, sans expiration.
 * - Les anciens gains de parrainage (déjà cumulés aux achetés) sont conservés tels quels et seulement documentés.
 * - Le plafond 2× ne s'applique qu'aux reports futurs (lots rollover créés au renouvellement).
 * Usage : tsx --require dotenv/config scripts/reconcile-credit-lots.ts <rapport.md>
 */
import { writeFileSync } from 'node:fs'
import { prisma } from '../lib/db'
import { PLANS, effectivePlanId } from '../lib/billing/plans'
import { rolloverPolicy } from '../lib/billing/wallet-core'

async function main() {
  const out = process.argv[2] ?? 'RECONCILIATION_CREDITS.md'
  const wss = await prisma.workspace.findMany({ select: { id: true, name: true, plan: true, subscriptionStatus: true, stripeSubscriptionId: true, currentPeriodEnd: true, purchasedCredits: true } })
  const referral = await prisma.creditLedger.groupBy({ by: ['workspaceId'], where: { reason: 'referral' }, _sum: { delta: true } })
  const refMap = new Map(referral.map((r) => [r.workspaceId, r._sum.delta ?? 0]))
  const rows: string[] = []
  let over = 0
  for (const w of wss) {
    const plan = PLANS[effectivePlanId(w as never)]
    const cap = rolloverPolicy(plan).enabled ? rolloverPolicy(plan).capMultiplier * plan.includedCredits : plan.includedCredits
    const ref = refMap.get(w.id) ?? 0
    const flag = plan.includedCredits > 0 && w.purchasedCredits > cap
    if (flag) over++
    if (w.purchasedCredits > 0 || ref > 0 || flag) rows.push(`| ${w.name.replace(/\|/g, '/')} | ${plan.name} | ${w.purchasedCredits} | ${ref} | ${cap} | ${flag ? 'oui (conservé, hors plafond : crédits achetés)' : 'non'} |`)
  }
  const md = `# Réconciliation des crédits — ${new Date().toISOString().slice(0, 10)}

Aucun crédit n'a été retiré ni déplacé. Espaces analysés : ${wss.length}. Espaces dont le solde acheté dépasse 2× l'allocation : ${over} (aucune action : le plafond ne concerne que les crédits inclus reportés, jamais les crédits achetés).

Règles appliquées :
- Crédits achetés existants : conservés dans le solde « achetés », sans expiration.
- Anciens crédits de parrainage (avant la création des lots promotionnels) : conservés dans le solde acheté où ils avaient été versés ; les nouveaux parrainages créent un lot promotionnel distinct.
- Aucun lot de report n'est créé rétroactivement : le premier report sera calculé au prochain renouvellement payé confirmé par Stripe.
- Offres Business accordées manuellement : inchangées (pas de facture Stripe, donc pas de report automatique).

| Espace | Offre effective | Crédits achetés | Dont parrainage historique | Plafond de report | Dépassement historique |
|---|---|---|---|---|---|
${rows.join('\n') || '| — | — | — | — | — | — |'}
`
  writeFileSync(out, md)
  await prisma.auditLog.create({ data: { action: 'credits.reconciliation', target: 'billing', data: JSON.stringify({ workspaces: wss.length, historicalOverCap: over, removed: 0 }) } }).catch((e) => console.error('audit', e.message))
  console.log(`Rapport écrit : ${out} (${wss.length} espaces, ${over} dépassements documentés, 0 retrait)`)
}
main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1) })
