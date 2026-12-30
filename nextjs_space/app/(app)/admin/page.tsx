export const dynamic = 'force-dynamic'
import { notFound } from 'next/navigation'
import { prisma } from '@/lib/db'
import { requireAdmin } from '@/lib/audit'
import { PLANS, effectivePlanId, monthlyRecurringCents, formatEuros, type PlanId, type Interval } from '@/lib/billing/plans'
import { microsToCents, grossMarginPct, estimateLtvCents, ratioPct } from '@/lib/billing/metrics'
import { AdminActions } from './_components/admin-actions'

const DAY = 86_400_000
const card = 'rounded-xl border border-border/50 bg-card p-6 shadow-sm'
const th = 'px-3 py-2 text-left font-medium text-muted-foreground'
const td = 'px-3 py-2'
const fmtInt = (n: number) => new Intl.NumberFormat('fr-FR').format(n)
const fmtDate = (d: Date) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' }).format(d)
const pct = (v: number | null) => (v === null ? '—' : `${String(v).replace('.', ',')} %`)

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'bad' | 'good' }) {
  return (
    <div className={card}>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-2 text-2xl font-bold ${tone === 'bad' ? 'text-destructive' : tone === 'good' ? 'text-emerald-500' : ''}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export default async function AdminPage() {
  const admin = await requireAdmin()
  if (!admin) notFound()

  const now = Date.now()
  const d30 = new Date(now - 30 * DAY)
  const d1 = new Date(now - DAY)

  const [workspaces, payAll, pay30, cost30, costAll, byAgent, byModel, byWs, byWs24, missionCost, users, spend, feedback, feedbackAll, auditRows, lastPayments, referrers] = await Promise.all([
    prisma.workspace.findMany({
      select: { id: true, name: true, plan: true, subscriptionStatus: true, billingInterval: true, extraSeats: true, purchasedCredits: true, createdAt: true, members: { where: { role: 'owner' }, select: { user: { select: { email: true } } }, take: 1 } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.payment.aggregate({ _sum: { amountCents: true, feeCents: true, refundedCents: true }, _count: true }),
    prisma.payment.aggregate({ where: { createdAt: { gte: d30 } }, _sum: { amountCents: true, feeCents: true, refundedCents: true } }),
    prisma.usageEvent.aggregate({ where: { createdAt: { gte: d30 } }, _sum: { costMicros: true }, _count: true }),
    prisma.usageEvent.aggregate({ _sum: { costMicros: true } }),
    prisma.usageEvent.groupBy({ by: ['agentSlug'], where: { createdAt: { gte: d30 } }, _sum: { costMicros: true, tokens: true }, _count: true }),
    prisma.usageEvent.groupBy({ by: ['model'], where: { createdAt: { gte: d30 } }, _sum: { costMicros: true, tokens: true }, _count: true }),
    prisma.usageEvent.groupBy({ by: ['workspaceId'], where: { createdAt: { gte: d30 } }, _sum: { costMicros: true } }),
    prisma.usageEvent.groupBy({ by: ['workspaceId'], where: { createdAt: { gte: d1 } }, _count: true, _sum: { costMicros: true } }),
    prisma.usageEvent.groupBy({ by: ['refId'], where: { createdAt: { gte: d30 }, kind: 'mission' }, _sum: { costMicros: true } }),
    prisma.user.findMany({ select: { id: true, signupSource: true, createdAt: true, workspaceMembers: { where: { role: 'owner' }, select: { workspace: { select: { plan: true, subscriptionStatus: true } } } } }, take: 20000 }),
    prisma.marketingSpend.findMany({ orderBy: [{ month: 'desc' }, { channel: 'asc' }] }),
    prisma.cancellationFeedback.groupBy({ by: ['reason'], where: { createdAt: { gte: d30 } }, _count: true }),
    prisma.cancellationFeedback.count({ where: { createdAt: { gte: d30 } } }),
    prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 25 }),
    prisma.payment.findMany({ orderBy: { createdAt: 'desc' }, take: 15, include: { workspace: { select: { name: true } } } }),
    prisma.user.groupBy({ by: ['referredById'], where: { referredById: { not: null } }, _count: true }),
  ])

  // --- Revenus récurrents (essais exclus du MRR) ---
  const wsInfo = workspaces.map((w) => {
    const planId = effectivePlanId(w)
    const paying = planId !== 'free' && planId !== 'enterprise' && ['active', 'past_due'].includes(w.subscriptionStatus)
    const mrr = paying ? monthlyRecurringCents(planId, (w.billingInterval as Interval) ?? 'month', w.extraSeats) : 0
    return { ...w, planId, paying, trialing: w.subscriptionStatus === 'trialing', mrr }
  })
  const payingWs = wsInfo.filter((w) => w.paying)
  const mrr = payingWs.reduce((s, w) => s + w.mrr, 0)
  const arpu = payingWs.length ? Math.round(mrr / payingWs.length) : 0
  const trialing = wsInfo.filter((w) => w.trialing).length

  // --- Encaissements, coûts, marges ---
  const cashAll = (payAll._sum.amountCents ?? 0) - (payAll._sum.refundedCents ?? 0)
  const cash30 = (pay30._sum.amountCents ?? 0) - (pay30._sum.refundedCents ?? 0)
  const fees30 = pay30._sum.feeCents ?? 0
  const aiCost30 = microsToCents(cost30._sum.costMicros ?? 0)
  const aiCostAll = microsToCents(costAll._sum.costMicros ?? 0)
  const margin30 = cash30 - fees30 - aiCost30
  const marginPct = grossMarginPct(cash30, fees30 + aiCost30)
  const mrrMarginPct = grossMarginPct(mrr, aiCost30)
  const churnPct = ratioPct(feedbackAll, payingWs.length + feedbackAll)
  const ltv = estimateLtvCents(arpu, mrrMarginPct, churnPct)
  const conversion = ratioPct(payingWs.length, workspaces.length)
  const activeUsers = new Set(byWs.map((b) => b.workspaceId)).size
  const costPerActive = activeUsers ? Math.round(aiCost30 / activeUsers) : 0
  const missions = missionCost.filter((m) => m.refId)
  const costPerMission = missions.length ? Math.round(missions.reduce((s, m) => s + (m._sum.costMicros ?? 0), 0) / missions.length) : 0

  // --- Rentabilité par offre et comptes déficitaires ---
  const costByWs = new Map(byWs.map((b) => [b.workspaceId, microsToCents(b._sum.costMicros ?? 0)]))
  const planRows = (Object.keys(PLANS) as PlanId[]).map((id) => {
    const list = wsInfo.filter((w) => w.planId === id)
    const rev = list.reduce((s, w) => s + w.mrr, 0)
    const cost = list.reduce((s, w) => s + (costByWs.get(w.id) ?? 0), 0)
    return { id, count: list.length, paying: list.filter((w) => w.paying).length, rev, cost, margin: rev - cost, pct: grossMarginPct(rev, cost) }
  })
  const deficit = wsInfo
    .map((w) => ({ ...w, cost: costByWs.get(w.id) ?? 0 }))
    .filter((w) => w.cost > 0 && w.cost > w.mrr)
    .sort((a, b) => b.cost - b.mrr - (a.cost - a.mrr))
    .slice(0, 15)

  // --- Acquisition : inscriptions, conversions et CAC par canal ---
  const channels = new Map<string, { signups: number; paying: number; spend: number }>()
  for (const u of users) {
    const c = u.signupSource || 'direct'
    const row = channels.get(c) ?? { signups: 0, paying: 0, spend: 0 }
    row.signups++
    if (u.workspaceMembers.some((m) => effectivePlanId(m.workspace) !== 'free' && ['active', 'past_due'].includes(m.workspace.subscriptionStatus))) row.paying++
    channels.set(c, row)
  }
  for (const s of spend) {
    const row = channels.get(s.channel) ?? { signups: 0, paying: 0, spend: 0 }
    row.spend += s.amountCents
    channels.set(s.channel, row)
  }
  const channelRows = [...channels.entries()].sort((a, b) => b[1].signups - a[1].signups)
  const signups30 = users.filter((u) => u.createdAt >= d30).length

  // --- Alertes (règles explicites, aucune donnée inventée) ---
  const alerts: string[] = []
  if (mrrMarginPct !== null && mrrMarginPct < 70) alerts.push(`Marge brute sur MRR à ${mrrMarginPct} % (< 70 %) : vérifier le coût des modèles et les quotas.`)
  if (deficit.length) alerts.push(`${deficit.length} espace(s) coûtent plus en IA (30 j) qu'ils ne rapportent en MRR.`)
  const burst = byWs24.filter((b) => b._count > 300)
  if (burst.length) alerts.push(`${burst.length} espace(s) avec plus de 300 appels IA sur 24 h (abus possible).`)
  const bigReferrers = referrers.filter((r) => r._count >= 10)
  if (bigReferrers.length) alerts.push(`${bigReferrers.length} parrain(s) avec 10 filleuls ou plus : contrôler les comptes multiples.`)
  const wsName = new Map(workspaces.map((w) => [w.id, w.name]))

  return (
    <div className="mx-auto max-w-7xl space-y-8 p-4 sm:p-6 md:p-8">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Back-office</h1>
          <a href="/admin/finance" className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Finance OBSYR CORP</a>
        </div>
        <p className="mt-1 text-muted-foreground">Données réelles issues de la base. Les encaissements ne proviennent que des webhooks Stripe vérifiés. Période glissante : 30 jours.</p>
      </div>

      {alerts.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <p className="font-semibold text-amber-500">Alertes</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">{alerts.map((a) => <li key={a}>{a}</li>)}</ul>
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="MRR" value={formatEuros(mrr)} hint={`${payingWs.length} abonnement(s) payant(s) · ${trialing} essai(s) exclus`} />
        <Kpi label="ARR" value={formatEuros(mrr * 12)} hint="MRR × 12" />
        <Kpi label="ARPU mensuel" value={formatEuros(arpu)} hint="MRR / clients payants" />
        <Kpi label="Conversion gratuit → payant" value={pct(conversion)} hint={`${workspaces.length} espace(s) au total`} />
        <Kpi label="Encaissements 30 j" value={formatEuros(cash30)} hint={`Total historique : ${formatEuros(cashAll)} (remboursements déduits)`} />
        <Kpi label="Frais de paiement 30 j" value={formatEuros(fees30)} hint="Frais Stripe (estimés si non fournis)" />
        <Kpi label="Coût IA 30 j" value={formatEuros(aiCost30)} hint={`Historique : ${formatEuros(aiCostAll)} · ${fmtInt(cost30._count)} appels`} />
        <Kpi label="Marge brute 30 j" value={formatEuros(margin30)} hint={`Encaissements − frais − coût IA · ${pct(marginPct)}`} tone={margin30 < 0 ? 'bad' : 'good'} />
        <Kpi label="Churn 30 j" value={pct(churnPct)} hint="Résiliations motivées / base payante" />
        <Kpi label="LTV (estimation)" value={ltv === null ? '—' : formatEuros(ltv)} hint="ARPU × marge / churn — indicative" />
        <Kpi label="Coût IA / utilisateur actif" value={formatEuros(costPerActive)} hint={`${activeUsers} espace(s) actif(s) sur 30 j`} />
        <Kpi label="Coût IA / mission" value={formatEuros(microsToCents(costPerMission))} hint={`${missions.length} mission(s) sur 30 j · ${signups30} inscription(s)`} />
      </section>

      <section className={card}>
        <h2 className="text-lg font-semibold">Rentabilité par offre</h2>
        <p className="text-xs text-muted-foreground">Revenu = MRR des abonnements actifs. Coût = coût IA réel sur 30 jours de tous les espaces de l&apos;offre (gratuits inclus).</p>
        <div className="mt-4 overflow-x-auto"><table className="w-full text-sm">
          <thead><tr><th className={th}>Offre</th><th className={th}>Espaces</th><th className={th}>Payants</th><th className={th}>MRR</th><th className={th}>Coût IA 30 j</th><th className={th}>Marge</th><th className={th}>Marge %</th></tr></thead>
          <tbody>{planRows.map((r) => (
            <tr key={r.id} className="border-t border-border/40"><td className={td}>{PLANS[r.id].name}</td><td className={td}>{r.count}</td><td className={td}>{r.paying}</td><td className={td}>{formatEuros(r.rev)}</td><td className={td}>{formatEuros(r.cost)}</td><td className={`${td} ${r.margin < 0 ? 'text-destructive' : ''}`}>{formatEuros(r.margin)}</td><td className={td}>{pct(r.pct)}</td></tr>
          ))}</tbody>
        </table></div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={card}>
          <h2 className="text-lg font-semibold">Coût IA par agent (30 j)</h2>
          <div className="mt-4 overflow-x-auto"><table className="w-full text-sm">
            <thead><tr><th className={th}>Agent</th><th className={th}>Appels</th><th className={th}>Tokens</th><th className={th}>Coût</th></tr></thead>
            <tbody>{byAgent.sort((a, b) => (b._sum.costMicros ?? 0) - (a._sum.costMicros ?? 0)).map((r) => (
              <tr key={r.agentSlug ?? 'chat'} className="border-t border-border/40"><td className={td}>{r.agentSlug ?? 'assistant'}</td><td className={td}>{fmtInt(r._count)}</td><td className={td}>{fmtInt(r._sum.tokens ?? 0)}</td><td className={td}>{formatEuros(microsToCents(r._sum.costMicros ?? 0))}</td></tr>
            ))}{byAgent.length === 0 && <tr><td className={td} colSpan={4}>Aucune consommation.</td></tr>}</tbody>
          </table></div>
        </section>
        <section className={card}>
          <h2 className="text-lg font-semibold">Coût IA par modèle (30 j)</h2>
          <div className="mt-4 overflow-x-auto"><table className="w-full text-sm">
            <thead><tr><th className={th}>Modèle</th><th className={th}>Appels</th><th className={th}>Tokens</th><th className={th}>Coût</th></tr></thead>
            <tbody>{byModel.map((r) => (
              <tr key={r.model} className="border-t border-border/40"><td className={td}>{r.model}</td><td className={td}>{fmtInt(r._count)}</td><td className={td}>{fmtInt(r._sum.tokens ?? 0)}</td><td className={td}>{formatEuros(microsToCents(r._sum.costMicros ?? 0))}</td></tr>
            ))}{byModel.length === 0 && <tr><td className={td} colSpan={4}>Aucune consommation.</td></tr>}</tbody>
          </table></div>
        </section>
      </div>

      <section className={card}>
        <h2 className="text-lg font-semibold">Espaces déficitaires (coût IA 30 j &gt; MRR)</h2>
        <div className="mt-4 overflow-x-auto"><table className="w-full text-sm">
          <thead><tr><th className={th}>Espace</th><th className={th}>Propriétaire</th><th className={th}>Offre</th><th className={th}>MRR</th><th className={th}>Coût IA</th><th className={th}>Perte</th></tr></thead>
          <tbody>{deficit.map((w) => (
            <tr key={w.id} className="border-t border-border/40"><td className={td}>{w.name}</td><td className={td}><span suppressHydrationWarning>{w.members[0]?.user.email ?? '—'}</span></td><td className={td}>{PLANS[w.planId].name}</td><td className={td}>{formatEuros(w.mrr)}</td><td className={td}>{formatEuros(w.cost)}</td><td className={`${td} text-destructive`}>{formatEuros(w.mrr - w.cost)}</td></tr>
          ))}{deficit.length === 0 && <tr><td className={td} colSpan={6}>Aucun espace déficitaire.</td></tr>}</tbody>
        </table></div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={card}>
          <h2 className="text-lg font-semibold">Acquisition par canal</h2>
          <p className="text-xs text-muted-foreground">Canal = paramètre utm_source à l&apos;inscription. CAC = dépenses saisies / clients payants du canal.</p>
          <div className="mt-4 overflow-x-auto"><table className="w-full text-sm">
            <thead><tr><th className={th}>Canal</th><th className={th}>Inscrits</th><th className={th}>Payants</th><th className={th}>Dépenses</th><th className={th}>CAC</th></tr></thead>
            <tbody>{channelRows.map(([c, r]) => (
              <tr key={c} className="border-t border-border/40"><td className={td}>{c}</td><td className={td}>{r.signups}</td><td className={td}>{r.paying}</td><td className={td}>{formatEuros(r.spend)}</td><td className={td}>{r.paying ? formatEuros(Math.round(r.spend / r.paying)) : '—'}</td></tr>
            ))}</tbody>
          </table></div>
        </section>
        <section className={card}>
          <h2 className="text-lg font-semibold">Motifs de résiliation (30 j)</h2>
          <ul className="mt-4 space-y-2 text-sm">
            {feedback.map((f) => <li key={f.reason} className="flex justify-between gap-3"><span className="min-w-0 break-words">{f.reason}</span><span className="font-medium">{f._count}</span></li>)}
            {feedback.length === 0 && <li className="text-muted-foreground">Aucune résiliation.</li>}
          </ul>
        </section>
      </div>

      <AdminActions workspaces={workspaces.slice(0, 500).map((w) => ({ id: w.id, name: w.name, credits: w.purchasedCredits }))} />

      <section className={card}>
        <h2 className="text-lg font-semibold">Clients récents</h2>
        <div className="mt-4 overflow-x-auto"><table className="w-full text-sm">
          <thead><tr><th className={th}>Espace</th><th className={th}>Propriétaire</th><th className={th}>Offre</th><th className={th}>Statut</th><th className={th}>MRR</th><th className={th}>Crédits achetés</th><th className={th}>Créé le</th></tr></thead>
          <tbody>{wsInfo.slice(0, 25).map((w) => (
            <tr key={w.id} className="border-t border-border/40"><td className={td}>{w.name}</td><td className={td}><span suppressHydrationWarning>{w.members[0]?.user.email ?? '—'}</span></td><td className={td}>{PLANS[w.planId].name}</td><td className={td}>{w.subscriptionStatus}</td><td className={td}>{formatEuros(w.mrr)}</td><td className={td}>{fmtInt(w.purchasedCredits)}</td><td className={td}>{fmtDate(w.createdAt)}</td></tr>
          ))}</tbody>
        </table></div>
      </section>

      <section className={card}>
        <h2 className="text-lg font-semibold">Derniers paiements</h2>
        <p className="text-xs text-muted-foreground">Les remboursements se font depuis le tableau de bord Stripe ; le webhook charge.refunded met à jour ces lignes et reprend les crédits.</p>
        <div className="mt-4 overflow-x-auto"><table className="w-full text-sm">
          <thead><tr><th className={th}>Date</th><th className={th}>Espace</th><th className={th}>Type</th><th className={th}>Montant</th><th className={th}>Remboursé</th><th className={th}>Frais</th><th className={th}>Statut</th></tr></thead>
          <tbody>{lastPayments.map((p) => (
            <tr key={p.id} className="border-t border-border/40"><td className={td}>{fmtDate(p.createdAt)}</td><td className={td}>{p.workspace.name}</td><td className={td}>{p.kind}{p.plan ? ` (${p.plan})` : ''}</td><td className={td}>{formatEuros(p.amountCents)}</td><td className={td}>{formatEuros(p.refundedCents)}</td><td className={td}>{formatEuros(p.feeCents)}</td><td className={td}>{p.status}</td></tr>
          ))}{lastPayments.length === 0 && <tr><td className={td} colSpan={7}>Aucun paiement enregistré (Stripe non configuré ou aucune vente).</td></tr>}</tbody>
        </table></div>
      </section>

      <section className={card}>
        <h2 className="text-lg font-semibold">Journal d&apos;audit</h2>
        <div className="mt-4 overflow-x-auto"><table className="w-full text-sm">
          <thead><tr><th className={th}>Date</th><th className={th}>Action</th><th className={th}>Cible</th><th className={th}>Détails</th></tr></thead>
          <tbody>{auditRows.map((a) => (
            <tr key={a.id} className="border-t border-border/40"><td className={td}>{fmtDate(a.createdAt)}</td><td className={td}>{a.action}</td><td className={td}>{a.target ? (wsName.get(a.target) ?? a.target) : '—'}</td><td className={`${td} max-w-xs truncate text-xs text-muted-foreground`}>{a.data ?? ''}</td></tr>
          ))}{auditRows.length === 0 && <tr><td className={td} colSpan={4}>Journal vide.</td></tr>}</tbody>
        </table></div>
      </section>
    </div>
  )
}
