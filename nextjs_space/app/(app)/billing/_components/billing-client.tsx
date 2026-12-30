'use client'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import Link from 'next/link'
import { AlertTriangle, CreditCard, Gift, Loader2, Sparkles, Zap, Check, Copy, Clock, Clapperboard } from 'lucide-react'
import { PLANS, CREDIT_PACKS, SELF_SERVE_PLANS, MAX_OVERAGE_CAP_CENTS, VIDEO_ADDON, formatEuros, overageCents, type PlanId, type Interval } from '@/lib/billing/plans'
import { VIDEO_ENABLED } from '@/lib/features'

interface State {
  planId: PlanId; status: string; interval: string | null; periodStart: string; periodEnd: string | null; cancelAtPeriodEnd: boolean
  hasCustomer: boolean; hasSubscription: boolean; trialUsed: boolean; includedUsed: number; includedLeft: number; purchased: number
  overageUsed: number; overageEnabled: boolean; overageCapCents: number; missionsUsed: number; missionsDone: number; extraSeats: number; videoAddon: boolean
}
interface Props {
  canManage: boolean; stripeEnabled: boolean; state: State
  referral: { code: string | null; count: number }
  payments: { id: string; kind: string; plan: string | null; amountCents: number; refundedCents: number; status: string; createdAt: string }[]
  ledger: { id: string; delta: number; reason: string; note: string | null; createdAt: string }[]
}

const STATUS: Record<string, string> = { none: 'Gratuit', active: 'Actif', trialing: 'Essai en cours', past_due: 'Paiement en retard', canceled: 'Résilié', unpaid: 'Impayé', incomplete: 'Paiement incomplet', incomplete_expired: 'Expiré' }
const REASONS: [string, string][] = [['trop_cher', 'Trop cher'], ['pas_assez_utilise', 'Je ne l\'utilise pas assez'], ['fonctionnalite_manquante', 'Fonctionnalité manquante'], ['qualite_resultats', 'Qualité des résultats'], ['passe_concurrent', 'Je passe à un concurrent'], ['projet_termine', 'Projet terminé'], ['autre', 'Autre']]
const LEDGER: Record<string, string> = { purchase: 'Achat de pack', referral: 'Parrainage', refund: 'Remboursement', admin_grant: 'Ajustement administrateur' }
const fmtDate = (iso: string) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(iso))
const fmtInt = (n: number) => new Intl.NumberFormat('fr-FR').format(n)
const card = 'rounded-xl border border-border/50 bg-card p-6 shadow-sm'
const btn = 'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed'

function Bar({ used, total, label }: { used: number; total: number; label: string }) {
  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0
  return (
    <div>
      <div className="flex justify-between text-sm"><span className="text-muted-foreground">{label}</span><span className="font-medium">{fmtInt(used)} / {fmtInt(total)}</span></div>
      <div className="mt-2 h-2 rounded-full bg-muted"><div className={`h-2 rounded-full ${pct >= 100 ? 'bg-destructive' : pct >= 80 ? 'bg-amber-500' : 'bg-primary'}`} style={{ width: `${pct}%` }} /></div>
    </div>
  )
}

export function BillingClient({ canManage, stripeEnabled, state, referral, payments, ledger }: Props) {
  const params = useSearchParams()
  const [interval, setInterval] = useState<Interval>('year')
  const [busy, setBusy] = useState<string | null>(null)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [reason, setReason] = useState('trop_cher')
  const [comment, setComment] = useState('')
  const [overage, setOverage] = useState(state.overageEnabled)
  const [capEuros, setCapEuros] = useState(String(Math.floor(state.overageCapCents / 100) || 20))
  const [code, setCode] = useState(referral.code)
  const [origin, setOrigin] = useState('')
  const [withVideo, setWithVideo] = useState(false)
  const [videoOn, setVideoOn] = useState(state.videoAddon)
  const plan = PLANS[state.planId]
  const checkout = params?.get('checkout')
  useEffect(() => { setOrigin(window.location.origin) }, [])

  async function post(url: string, body: unknown, key: string, method = 'POST') {
    setBusy(key)
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(data?.error ?? 'Opération impossible'); return null }
      return data
    } catch (e) { console.error(e); toast.error('Erreur réseau'); return null } finally { setBusy(null) }
  }
  async function subscribe(id: PlanId) {
    if (state.hasSubscription) return openPortal(false)
    const d = await post('/api/billing/checkout', { kind: 'subscription', plan: id, interval, extraSeats: 0, video: withVideo }, `plan:${id}`)
    if (d?.url) window.location.href = d.url
  }
  async function buyPack(id: string) {
    const d = await post('/api/billing/checkout', { kind: 'credits', pack: id }, `pack:${id}`)
    if (d?.url) window.location.href = d.url
  }
  async function openPortal(cancel: boolean) {
    const d = await post('/api/billing/portal', cancel ? { cancel: true, reason, comment: comment || undefined } : {}, cancel ? 'cancel' : 'portal')
    if (d?.url) window.location.href = d.url
  }
  async function saveOverage() {
    const euros = parseInt(capEuros, 10)
    if (overage && (!Number.isInteger(euros) || euros < 1 || euros * 100 > MAX_OVERAGE_CAP_CENTS)) return toast.error(`Plafond entre 1 € et ${MAX_OVERAGE_CAP_CENTS / 100} €`)
    const d = await post('/api/billing/overage', { enabled: overage, capCents: overage ? euros * 100 : 0 }, 'overage', 'PATCH')
    if (d) toast.success(overage ? 'Dépassement plafonné activé' : 'Dépassement désactivé')
  }
  async function toggleVideo(enable: boolean) {
    const d = await post('/api/billing/video-addon', {}, 'video', enable ? 'POST' : 'DELETE')
    if (d) { setVideoOn(!!d.videoAddon); toast.success(enable ? 'Option Vidéo IA activée' : 'Option Vidéo IA retirée (au prorata)') }
  }
  async function genCode() {
    const d = await post('/api/billing/referral', {}, 'ref')
    if (d?.code) setCode(d.code)
  }
  const refLink = code && origin ? `${origin}/signup?ref=${code}` : ''
  const disabledPay = !stripeEnabled || !canManage

  return (
    <div className="mx-auto max-w-6xl space-y-8 p-4 sm:p-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">Abonnement et consommation</h1>
        <p className="mt-1 text-muted-foreground">Votre offre, vos crédits IA, vos factures et vos options de facturation.</p>
      </div>

      {!stripeEnabled && (
        <div className="flex gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />
          <div><strong>Paiements pas encore activés.</strong> La connexion au prestataire de paiement n&apos;est pas configurée : aucun paiement ne peut être effectué pour l&apos;instant. Les quotas de votre offre s&apos;appliquent normalement.</div>
        </div>
      )}
      {checkout === 'success' && <div className="rounded-xl border border-primary/40 bg-primary/10 p-4 text-sm">Paiement transmis. Votre offre sera mise à jour dès la confirmation du prestataire de paiement (généralement quelques secondes) : actualisez la page.</div>}
      {checkout === 'credits' && <div className="rounded-xl border border-primary/40 bg-primary/10 p-4 text-sm">Achat transmis. Les crédits sont ajoutés dès la confirmation du paiement : actualisez la page dans quelques secondes.</div>}
      {checkout === 'cancel' && <div className="rounded-xl border border-border bg-muted/40 p-4 text-sm">Paiement annulé. Aucun montant n&apos;a été débité.</div>}
      {!canManage && <div className="rounded-xl border border-border bg-muted/40 p-4 text-sm">Seuls le propriétaire et les administrateurs de l&apos;espace peuvent modifier la facturation.</div>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className={`${card} lg:col-span-1`}>
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><CreditCard className="h-4 w-4" /> Offre actuelle</div>
          <div className="mt-2 font-display text-3xl font-bold">{plan.name}</div>
          <div className="mt-1 text-sm text-muted-foreground">{STATUS[state.status] ?? state.status}{state.interval ? ` · ${state.interval === 'year' ? 'annuel' : 'mensuel'}` : ''}</div>
          {state.periodEnd && <div className="mt-3 text-sm">{state.cancelAtPeriodEnd ? 'Prend fin le ' : 'Renouvellement le '}<strong>{fmtDate(state.periodEnd)}</strong></div>}
          {state.status === 'past_due' && <div className="mt-3 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">Le dernier paiement a échoué. Mettez à jour votre moyen de paiement pour conserver votre offre.</div>}
          <div className="mt-5 flex flex-wrap gap-2">
            {state.hasCustomer && <button onClick={() => openPortal(false)} disabled={disabledPay || busy === 'portal'} className={`${btn} border border-border hover:bg-accent`}>{busy === 'portal' && <Loader2 className="h-4 w-4 animate-spin" />}Factures et paiement</button>}
            {state.hasSubscription && !state.cancelAtPeriodEnd && <button onClick={() => setCancelOpen(true)} disabled={disabledPay} className={`${btn} text-muted-foreground hover:text-destructive`}>Résilier</button>}
          </div>
        </div>

        <div className={`${card} space-y-5 lg:col-span-2`}>
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Zap className="h-4 w-4" /> Consommation depuis le {fmtDate(state.periodStart)}</div>
          <Bar label="Crédits IA inclus" used={state.includedUsed} total={plan.includedCredits} />
          <Bar label="Missions" used={state.missionsUsed} total={plan.missionsPerPeriod} />
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg bg-muted/40 p-3"><div className="text-xs text-muted-foreground">Crédits achetés (sans expiration)</div><div className="mt-1 text-lg font-semibold">{fmtInt(state.purchased)}</div></div>
            <div className="rounded-lg bg-muted/40 p-3"><div className="text-xs text-muted-foreground">Dépassement ce cycle</div><div className="mt-1 text-lg font-semibold">{fmtInt(state.overageUsed)} cr. · {formatEuros(overageCents(state.overageUsed))}</div></div>
            <div className="rounded-lg bg-muted/40 p-3"><div className="flex items-center gap-1 text-xs text-muted-foreground"><Clock className="h-3 w-3" /> Missions terminées</div><div className="mt-1 text-lg font-semibold">{fmtInt(state.missionsDone)}</div><div className="text-[11px] text-muted-foreground">≈ {fmtInt(Math.round((state.missionsDone * 20) / 60))} h économisées (estimation : 20 min/mission)</div></div>
          </div>
          <p className="text-xs text-muted-foreground">1 crédit = 0,01 € de valeur. Ordre de débit : crédits inclus, puis crédits achetés, puis dépassement (s&apos;il est activé). Alertes envoyées à 80 % et 100 %.</p>
        </div>
      </div>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-semibold">Offres</h2>
          <div className="inline-flex rounded-lg border border-border p-1 text-sm">
            {(['month', 'year'] as Interval[]).map((i) => (
              <button key={i} onClick={() => setInterval(i)} className={`rounded-md px-3 py-1.5 ${interval === i ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>{i === 'month' ? 'Mensuel' : 'Annuel (≈ 2 mois offerts)'}</button>
            ))}
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {SELF_SERVE_PLANS.map((id) => {
            const p = PLANS[id]
            const price = interval === 'year' ? p.priceYearCents! : p.priceMonthCents!
            const current = state.planId === id
            return (
              <div key={id} className={`${card} flex flex-col ${id === 'pro' ? 'ring-2 ring-primary' : ''}`}>
                <div className="flex items-center justify-between"><h3 className="font-display text-lg font-semibold">{p.name}</h3>{id === 'pro' && <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs text-primary">Recommandé</span>}</div>
                <p className="text-sm text-muted-foreground">{p.tagline}</p>
                <div className="mt-4"><span className="font-display text-3xl font-bold">{formatEuros(price)}</span><span className="text-sm text-muted-foreground"> TTC / {interval === 'year' ? 'an' : 'mois'}</span></div>
                {interval === 'year' && <div className="text-xs text-muted-foreground">soit {formatEuros(Math.floor(price / 12))} / mois</div>}
                <ul className="mt-4 flex-1 space-y-2 text-sm">{p.highlights.map((h) => <li key={h} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{h}</li>)}</ul>
                <button onClick={() => subscribe(id)} disabled={current || disabledPay || busy === `plan:${id}`} className={`${btn} mt-5 ${id === 'pro' ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'border border-border hover:bg-accent'}`}>
                  {busy === `plan:${id}` && <Loader2 className="h-4 w-4 animate-spin" />}
                  {current ? 'Offre actuelle' : state.hasSubscription ? 'Changer d\'offre' : p.trialDays && !state.trialUsed ? `Essai gratuit ${p.trialDays} jours` : `Choisir ${p.name}`}
                </button>
              </div>
            )
          })}
        </div>
        {VIDEO_ENABLED && !state.hasSubscription && (
          <label className="flex items-start gap-2 rounded-lg border border-border/50 bg-muted/30 p-3 text-sm">
            <input type="checkbox" checked={withVideo} onChange={(e) => setWithVideo(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" />
            <span>Ajouter l&apos;option <strong>Vidéo IA</strong> (+{formatEuros(interval === 'year' ? VIDEO_ADDON.priceYearCents : VIDEO_ADDON.priceMonthCents)} TTC / {interval === 'year' ? 'an' : 'mois'}) — facultatif, activable ou retirable à tout moment.</span>
          </label>
        )}
        <p className="text-xs text-muted-foreground">Besoin de SSO, SLA ou volumes spécifiques ? L&apos;offre Enterprise est proposée sur devis. Changement d&apos;offre au prorata, résiliation possible à tout moment (effective en fin de période).</p>
      </section>

      {(VIDEO_ENABLED || videoOn) && <section className={`${card} border-rose-500/30`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><Clapperboard className="h-5 w-5 text-rose-500" /> Option {VIDEO_ADDON.name}{videoOn && <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-500">Activée</span>}</h2>
            {!VIDEO_ENABLED && <p className="mt-1 text-sm font-medium text-amber-500">Cette option n&apos;est plus proposée pour le moment : retirez-la pour ne plus être facturé.</p>}
            <p className="mt-1 text-sm text-muted-foreground">Module facultatif : l&apos;agent Vidéo IA transforme vos demandes en vidéos. {formatEuros(VIDEO_ADDON.priceMonthCents)} TTC / mois ou {formatEuros(VIDEO_ADDON.priceYearCents)} TTC / an, en plus de votre offre.</p>
            <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">{VIDEO_ADDON.highlights.map((h) => <li key={h} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />{h}</li>)}</ul>
          </div>
          <div className="flex flex-wrap gap-2">
            {VIDEO_ENABLED && videoOn && <Link href="/videos" className={`${btn} bg-primary text-primary-foreground hover:bg-primary/90`}>Ouvrir le studio</Link>}
            {state.hasSubscription && state.planId !== 'free' ? (
              <button onClick={() => toggleVideo(!videoOn)} disabled={disabledPay || busy === 'video'} className={`${btn} border border-border hover:bg-accent`}>{busy === 'video' && <Loader2 className="h-4 w-4 animate-spin" />}{videoOn ? 'Retirer l\'option' : 'Activer l\'option'}</button>
            ) : <span className="rounded-lg bg-muted/40 px-3 py-2 text-sm text-muted-foreground">Disponible avec une offre payante : cochez l&apos;option lors de la souscription.</span>}
          </div>
        </div>
      </section>}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={card}>
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><Sparkles className="h-5 w-5 text-primary" /> Packs de crédits</h2>
          <p className="mt-1 text-sm text-muted-foreground">Paiement unique, crédits sans date d&apos;expiration, utilisables après vos crédits inclus.</p>
          <div className="mt-4 space-y-3">
            {CREDIT_PACKS.map((pk) => (
              <div key={pk.id} className="flex items-center justify-between gap-3 rounded-lg border border-border/50 p-3">
                <div><div className="font-medium">{pk.label}</div><div className="text-xs text-muted-foreground">{formatEuros(pk.priceCents)} TTC</div></div>
                <button onClick={() => buyPack(pk.id)} disabled={disabledPay || busy === `pack:${pk.id}`} className={`${btn} border border-border hover:bg-accent`}>{busy === `pack:${pk.id}` && <Loader2 className="h-4 w-4 animate-spin" />}Acheter</button>
              </div>
            ))}
          </div>
        </section>

        <section className={card}>
          <h2 className="font-display text-lg font-semibold">Dépassement plafonné</h2>
          <p className="mt-1 text-sm text-muted-foreground">Optionnel. Au-delà de vos crédits, continuez à 0,012 € par crédit jusqu&apos;au plafond choisi, facturé avec le renouvellement suivant. Jamais activé par défaut.</p>
          {plan.overage && state.hasSubscription && state.status === 'active' ? (
            <div className="mt-4 space-y-3">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={overage} onChange={(e) => setOverage(e.target.checked)} className="h-4 w-4 accent-primary" /> Autoriser le dépassement</label>
              <label className="block text-sm">Plafond mensuel (€, entier)
                <input value={capEuros} onChange={(e) => setCapEuros(e.target.value.replace(/\D/g, ''))} inputMode="numeric" disabled={!overage} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/50 disabled:opacity-50" />
              </label>
              <button onClick={saveOverage} disabled={!canManage || busy === 'overage'} className={`${btn} bg-primary text-primary-foreground hover:bg-primary/90`}>{busy === 'overage' && <Loader2 className="h-4 w-4 animate-spin" />}Enregistrer</button>
            </div>
          ) : <p className="mt-4 rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">Disponible avec un abonnement payant actif (hors période d&apos;essai).</p>}
        </section>
      </div>

      <section className={card}>
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><Gift className="h-5 w-5 text-primary" /> Parrainage</h2>
        <p className="mt-1 text-sm text-muted-foreground">Votre filleul s&apos;inscrit avec votre lien ; lorsqu&apos;il régle son premier abonnement payant, vous recevez 1 000 crédits (une fois par filleul).</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {refLink ? (
            <>
              <code className="rounded-lg bg-muted px-3 py-2 text-sm">{refLink}</code>
              <button onClick={() => { navigator.clipboard.writeText(refLink).then(() => toast.success('Lien copié')).catch(() => toast.error('Copie impossible')) }} className={`${btn} border border-border hover:bg-accent`}><Copy className="h-4 w-4" />Copier</button>
            </>
          ) : <button onClick={genCode} disabled={busy === 'ref'} className={`${btn} border border-border hover:bg-accent`}>{busy === 'ref' && <Loader2 className="h-4 w-4 animate-spin" />}Générer mon lien</button>}
          <span className="text-sm text-muted-foreground">{fmtInt(referral.count)} inscription(s) parrainée(s)</span>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={card}>
          <h2 className="font-display text-lg font-semibold">Paiements</h2>
          {payments.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Aucun paiement.</p> : (
            <ul className="mt-3 divide-y divide-border/50 text-sm">{payments.map((p) => (
              <li key={p.id} className="flex justify-between gap-3 py-2"><span className="min-w-0">{fmtDate(p.createdAt)} · {p.kind === 'credits' ? 'Crédits' : `Abonnement ${p.plan ?? ''}`}</span><span className="font-medium">{formatEuros(p.amountCents)}{p.refundedCents > 0 && <span className="ml-2 text-xs text-muted-foreground">(remboursé {formatEuros(p.refundedCents)})</span>}</span></li>
            ))}</ul>
          )}
          <p className="mt-3 text-xs text-muted-foreground">Les factures PDF sont disponibles dans « Factures et paiement ».</p>
        </section>
        <section className={card}>
          <h2 className="font-display text-lg font-semibold">Mouvements de crédits</h2>
          {ledger.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Aucun mouvement.</p> : (
            <ul className="mt-3 divide-y divide-border/50 text-sm">{ledger.map((l) => (
              <li key={l.id} className="flex justify-between gap-3 py-2"><span className="min-w-0">{fmtDate(l.createdAt)} · {LEDGER[l.reason] ?? l.reason}</span><span className={`font-medium ${l.delta < 0 ? 'text-destructive' : 'text-emerald-500'}`}>{l.delta > 0 ? '+' : ''}{fmtInt(l.delta)}</span></li>
            ))}</ul>
          )}
        </section>
      </div>

      {cancelOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
          <div className={`${card} w-full max-w-md`}>
            <h3 className="font-display text-lg font-semibold">Résilier l&apos;abonnement</h3>
            <p className="mt-1 text-sm text-muted-foreground">Votre offre reste active jusqu&apos;à la fin de la période payée. Indiquer un motif nous aide à améliorer le produit ; il ne bloque pas la résiliation.</p>
            <select value={reason} onChange={(e) => setReason(e.target.value)} className="mt-4 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm">{REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <textarea value={comment} onChange={(e) => setComment(e.target.value.slice(0, 1000))} placeholder="Commentaire (facultatif)" rows={3} className="mt-3 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm" />
            {reason === 'trop_cher' && state.interval !== 'year' && <p className="mt-3 rounded-lg bg-primary/10 p-3 text-sm">Astuce : la facturation annuelle revient à environ 2 mois offerts. Vous pouvez aussi passer à une offre inférieure depuis « Factures et paiement ».</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setCancelOpen(false)} className={`${btn} border border-border hover:bg-accent`}>Garder mon offre</button>
              <button onClick={() => openPortal(true)} disabled={busy === 'cancel'} className={`${btn} bg-destructive text-destructive-foreground hover:bg-destructive/90`}>{busy === 'cancel' && <Loader2 className="h-4 w-4 animate-spin" />}Continuer la résiliation</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
