export const dynamic = 'force-dynamic'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/db'
import { requireAdmin } from '@/lib/audit'
import { formatEuros } from '@/lib/billing/plans'
import { microsToCents } from '@/lib/billing/metrics'
import { COST_LABEL, CREDIT_NOMINAL_CENTS, overlapRatio, recognizedSubscriptionCents, type CostCategory } from '@/lib/billing/finance'
import { CostForm } from './cost-form'

const DAY = 86_400_000
const card = 'rounded-xl bg-card p-5 shadow-sm'
const th = 'px-3 py-2 text-left font-medium text-muted-foreground'
const td = 'px-3 py-2'
const n = (v: number) => new Intl.NumberFormat('fr-FR').format(v)

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className={card}>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-2 text-2xl font-bold ${tone === 'bad' ? 'text-destructive' : tone === 'good' ? 'text-emerald-500' : ''}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ jours?: string }> }) {
  const admin = await requireAdmin()
  if (!admin) notFound()
  const days = Math.min(365, Math.max(1, Number((await searchParams).jours) || 30))
  const to = new Date()
  const from = new Date(to.getTime() - days * DAY)
  const since = { createdAt: { gte: from } }

  const [subs, packs, payAgg, consumed, platAgent, platModel, byok, grants, costs] = await Promise.all([
    prisma.payment.findMany({ where: { kind: 'subscription', createdAt: { gte: new Date(from.getTime() - 365 * DAY) } }, select: { amountCents: true, refundedCents: true, createdAt: true, workspace: { select: { billingInterval: true } } } }),
    prisma.payment.aggregate({ where: { kind: 'credits', ...since }, _sum: { amountCents: true, refundedCents: true }, _count: true }),
    prisma.payment.aggregate({ where: since, _sum: { amountCents: true, refundedCents: true, feeCents: true } }),
    prisma.usageEvent.aggregate({ where: since, _sum: { creditsIncluded: true, creditsRollover: true, creditsPromo: true, creditsPurchased: true, creditsOverage: true, orchestrationCredits: true } }),
    prisma.usageEvent.groupBy({ by: ['agentSlug'], where: { ...since, platformKey: true }, _sum: { costMicros: true }, _count: true }),
    prisma.usageEvent.groupBy({ by: ['model'], where: { ...since, platformKey: true }, _sum: { costMicros: true }, _count: true }),
    prisma.usageEvent.aggregate({ where: { ...since, platformKey: false }, _sum: { tokens: true, orchestrationCredits: true, creditsIncluded: true, creditsRollover: true, creditsPromo: true, creditsPurchased: true }, _count: true }),
    prisma.creditLedger.groupBy({ by: ['reason'], where: { ...since, delta: { gt: 0 } }, _sum: { delta: true } }),
    prisma.platformCost.findMany({ where: { periodEnd: { gt: from }, periodStart: { lt: to } }, orderBy: { periodStart: 'desc' } }),
  ])

  // Chiffre d'affaires reconnu : abonnements étalés sur leur période ; packs reconnus à la consommation (valeur nominale).
  const subRecognized = subs.reduce((s, p) => s + recognizedSubscriptionCents({ ...p, annual: p.workspace.billingInterval === 'year' }, from, to), 0)
  const purchasedConsumed = consumed._sum.creditsPurchased ?? 0
  const packRecognized = purchasedConsumed * CREDIT_NOMINAL_CENTS
  const overageRecognized = (consumed._sum.creditsOverage ?? 0) * CREDIT_NOMINAL_CENTS
  const recognized = subRecognized + packRecognized + overageRecognized
  const cash = (payAgg._sum.amountCents ?? 0) - (payAgg._sum.refundedCents ?? 0) - (payAgg._sum.feeCents ?? 0)
  const packSales = (packs._sum.amountCents ?? 0) - (packs._sum.refundedCents ?? 0)

  // Coûts OBSYR : IA plateforme uniquement (BYOK exclu) + dépenses saisies, au prorata de la fenêtre.
  const aiCost = microsToCents(platAgent.reduce((s, r) => s + (r._sum.costMicros ?? 0), 0))
  const byCat = new Map<string, number>()
  for (const c of costs) byCat.set(c.category, (byCat.get(c.category) ?? 0) + Math.round(c.amountCents * overlapRatio(c.periodStart, c.periodEnd, from, to)))
  const otherCosts = [...byCat.values()].reduce((a, b) => a + b, 0)
  const fees = payAgg._sum.feeCents ?? 0
  const totalCost = aiCost + otherCosts + fees
  const margin = recognized - totalCost

  const granted = grants.reduce((s, g) => s + (g._sum.delta ?? 0), 0)
  const consumedTotal = (consumed._sum.creditsIncluded ?? 0) + (consumed._sum.creditsRollover ?? 0) + (consumed._sum.creditsPromo ?? 0) + purchasedConsumed + (consumed._sum.creditsOverage ?? 0)
  const reasonLabel: Record<string, string> = { purchase: 'Achats de packs', rollover: 'Reports (rollover)', referral: 'Parrainage (promo)', admin: 'Gestes admin' }

  return (
    <div className="mx-auto max-w-7xl space-y-8 p-4 sm:p-6 md:p-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/admin" className="text-sm text-primary hover:underline">← Back-office</Link>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Finance OBSYR CORP</h1>
          <p className="mt-1 text-muted-foreground">Période glissante : {days} jours. Tableau privé (administrateurs).</p>
        </div>
        <div className="flex gap-2 text-sm">
          {[30, 90, 365].map((d) => <Link key={d} href={`/admin/finance?jours=${d}`} className={`rounded-lg px-3 py-1.5 ${d === days ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>{d} j</Link>)}
        </div>
      </div>

      <div className="rounded-xl bg-primary/10 p-4 text-sm">
        <strong>Trois notions distinctes.</strong> La <em>valeur nominale</em> des crédits (0,01 €/crédit) mesure un engagement, pas un revenu. Le <em>chiffre d&apos;affaires reconnu</em> étale les abonnements sur leur période et reconnaît les packs à la consommation. La <em>trésorerie</em> correspond aux encaissements Stripe nets de remboursements et de frais. Les coûts des clés personnelles (BYOK) sont payés par les clients et exclus des coûts OBSYR.
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Trésorerie nette" value={formatEuros(cash)} hint="Encaissé − remboursé − frais" />
        <Kpi label="CA reconnu" value={formatEuros(recognized)} hint={`Abonnements ${formatEuros(subRecognized)} · packs ${formatEuros(packRecognized)} · dépassement ${formatEuros(overageRecognized)}`} />
        <Kpi label="Coûts OBSYR" value={formatEuros(totalCost)} hint={`IA plateforme ${formatEuros(aiCost)} · autres ${formatEuros(otherCosts)} · frais ${formatEuros(fees)}`} />
        <Kpi label="Marge brute" value={formatEuros(margin)} hint={recognized > 0 ? `${Math.round((margin / recognized) * 100)} % du CA reconnu` : 'Pas de CA reconnu'} tone={margin >= 0 ? 'good' : 'bad'} />
        <Kpi label="Ventes de crédits (encaissé)" value={formatEuros(packSales)} hint={`${n(packs._count)} achat(s)`} />
        <Kpi label="Crédits attribués (journal)" value={n(granted)} hint={`Valeur nominale ${formatEuros(granted * CREDIT_NOMINAL_CENTS)} — hors inclus des offres`} />
        <Kpi label="Crédits consommés" value={n(consumedTotal)} hint={`Inclus ${n(consumed._sum.creditsIncluded ?? 0)} · reportés ${n(consumed._sum.creditsRollover ?? 0)} · promo ${n(consumed._sum.creditsPromo ?? 0)} · achetés ${n(purchasedConsumed)}`} />
        <Kpi label="BYOK (exclu des coûts)" value={`${n(byok._count)} appels`} hint={`${n(byok._sum.tokens ?? 0)} tokens payés par les clients · ${n(byok._sum.orchestrationCredits ?? 0)} crédits d'orchestration facturés`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className={card}>
          <h2 className="mb-3 font-semibold">Dépenses par catégorie</h2>
          <table className="w-full text-sm"><tbody>
            <tr><td className={td}>IA plateforme (mesurée par appel)</td><td className={`${td} text-right`}>{formatEuros(aiCost)}</td></tr>
            {(Object.keys(COST_LABEL) as CostCategory[]).map((c) => <tr key={c}><td className={td}>{COST_LABEL[c]}</td><td className={`${td} text-right`}>{formatEuros(byCat.get(c) ?? 0)}</td></tr>)}
            <tr><td className={td}>Frais Stripe estimés</td><td className={`${td} text-right`}>{formatEuros(fees)}</td></tr>
          </tbody></table>
          <CostForm />
        </div>
        <div className={card}>
          <h2 className="mb-3 font-semibold">Crédits attribués par origine</h2>
          <table className="w-full text-sm"><tbody>
            {grants.length === 0 && <tr><td className={td}>Aucune attribution sur la période.</td></tr>}
            {grants.map((g) => <tr key={g.reason}><td className={td}>{reasonLabel[g.reason] ?? g.reason}</td><td className={`${td} text-right`}>{n(g._sum.delta ?? 0)}</td></tr>)}
          </tbody></table>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {[{ title: 'Coût IA plateforme par agent', rows: platAgent.map((r) => ({ k: r.agentSlug ?? 'assistant', c: r._count, m: r._sum.costMicros ?? 0 })) }, { title: 'Coût IA plateforme par modèle', rows: platModel.map((r) => ({ k: r.model, c: r._count, m: r._sum.costMicros ?? 0 })) }].map((t) => (
          <div key={t.title} className={`${card} overflow-x-auto`}>
            <h2 className="mb-3 font-semibold">{t.title}</h2>
            <table className="w-full text-sm">
              <thead><tr><th className={th}>Élément</th><th className={th}>Appels</th><th className={`${th} text-right`}>Coût</th></tr></thead>
              <tbody>
                {t.rows.length === 0 && <tr><td className={td} colSpan={3}>Aucun appel plateforme.</td></tr>}
                {t.rows.sort((a, b) => b.m - a.m).slice(0, 20).map((r) => <tr key={r.k} className="border-t border-border/40"><td className={td}>{r.k}</td><td className={td}>{n(r.c)}</td><td className={`${td} text-right`}>{formatEuros(microsToCents(r.m))}</td></tr>)}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  )
}
