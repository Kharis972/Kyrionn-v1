'use client'
import { useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Wallet, Route } from 'lucide-react'

type Funding = 'auto' | 'platform' | 'byok'
interface Lot { id: string; source: string; remaining: number; expiresAt: string | null }
interface Props {
  canManage: boolean; byokAllowed: boolean
  wallet: { included: number; rollover: number; promo: number; purchased: number; reserved: number; available: number }
  lots: Lot[]
  routing: { mode: string; funding: string }
  providers: { id: string; name: string; byok: boolean; models: string[] }[]
  agents: { id: string; name: string; providerId: string | null; model: string | null; funding: string }[]
}

const FUNDING_LABEL: Record<Funding, string> = { auto: 'Automatique', platform: 'Crédits Kyrionn', byok: 'Mes clés (BYOK)' }
const sel = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm'
const fmtDate = (s: string) => new Date(s).toLocaleDateString('fr-FR', { timeZone: 'UTC' })

async function save(body: unknown) {
  const r = await fetch('/api/billing/routing', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error ?? 'Erreur')
}

export function HybridWallet({ canManage, byokAllowed, wallet, lots, routing, providers, agents }: Props) {
  const [mode, setMode] = useState(routing.mode)
  const [funding, setFunding] = useState(routing.funding as Funding)
  const [rows, setRows] = useState(agents)
  const [busy, setBusy] = useState<string | null>(null)
  const fundings: Funding[] = byokAllowed ? ['auto', 'platform', 'byok'] : ['auto', 'platform']

  const run = async (key: string, body: unknown) => {
    setBusy(key)
    try { await save(body); toast.success('Routage enregistré') } catch (e) { toast.error((e as Error).message) } finally { setBusy(null) }
  }
  const cards = [
    { label: 'Inclus (cycle en cours)', v: wallet.included, hint: 'Allocation de votre offre' },
    { label: 'Reportés', v: wallet.rollover, hint: 'Inclus non utilisés, plafond 2×' },
    { label: 'Promotionnels', v: wallet.promo, hint: 'Parrainage, gestes commerciaux' },
    { label: 'Achetés', v: wallet.purchased, hint: 'Sans expiration' },
    { label: 'Réservés', v: wallet.reserved, hint: 'Bloqués par une exécution en cours' },
  ]

  return (
    <section className="space-y-6">
      <div className="rounded-2xl bg-card p-4 shadow-sm sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Wallet className="h-5 w-5 text-primary" />Portefeuille de crédits</h2>
          <span className="text-sm text-muted-foreground">Disponible : <strong className="text-foreground">{wallet.available.toLocaleString('fr-FR')}</strong> crédits</span>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {cards.map((c) => (
            <div key={c.label} className="rounded-xl bg-muted/40 p-3">
              <p className="text-xs text-muted-foreground">{c.label}</p>
              <p className="mt-1 text-xl font-bold">{c.v.toLocaleString('fr-FR')}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">{c.hint}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Ordre de consommation : inclus → reportés (expiration la plus proche d&apos;abord) → promotionnels → achetés → dépassement si activé. Avec vos propres clés, les tokens sont facturés par votre fournisseur ; seule l&apos;orchestration Kyrionn consomme 1 crédit par appel.</p>
        {lots.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm">
            {lots.map((l) => (
              <li key={l.id} className="flex justify-between gap-2 rounded-lg bg-muted/30 px-3 py-1.5">
                <span>{l.source === 'rollover' ? 'Lot reporté' : 'Lot promotionnel'} — {l.remaining.toLocaleString('fr-FR')} crédits</span>
                <span className="text-muted-foreground">{l.expiresAt ? `expire le ${fmtDate(l.expiresAt)}` : 'sans expiration'}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-2xl bg-card p-4 shadow-sm sm:p-6">
        <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold"><Route className="h-5 w-5 text-primary" />Routage IA</h2>
        <p className="mb-4 text-sm text-muted-foreground">Choisissez qui finance chaque appel. Le financement est figé pendant toute une exécution : aucune bascule silencieuse vers une source payante. Une mission peut aussi imposer son propre financement.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm">Mode
            <select className={sel} value={mode} disabled={!canManage} onChange={(e) => setMode(e.target.value)}>
              <option value="auto">Automatique (principal puis secours du même financement)</option>
              <option value="manual">Manuel (uniquement le fournisseur choisi)</option>
            </select>
          </label>
          <label className="text-sm">Financement par défaut
            <select className={sel} value={funding} disabled={!canManage} onChange={(e) => setFunding(e.target.value as Funding)}>
              {fundings.map((f) => <option key={f} value={f}>{FUNDING_LABEL[f]}</option>)}
            </select>
          </label>
          <div className="flex items-end">
            <button type="button" disabled={!canManage || busy === 'ws'} onClick={() => run('ws', { routingMode: mode, defaultFunding: funding })} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50">
              {busy === 'ws' && <Loader2 className="h-4 w-4 animate-spin" />}Enregistrer
            </button>
          </div>
        </div>

        {rows.length > 0 && (
          <div className="mt-6">
            <h3 className="mb-2 text-sm font-semibold">Par agent</h3>
            <div className="space-y-2">
              {rows.map((a, i) => {
                const prov = providers.find((p) => p.id === a.providerId)
                const set = (patch: Partial<typeof a>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)))
                return (
                  <div key={a.id} className="grid gap-2 rounded-xl bg-muted/30 p-3 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] sm:items-center">
                    <span className="text-sm font-medium">{a.name}</span>
                    <select aria-label={`Fournisseur de ${a.name}`} className={sel} value={a.providerId ?? ''} disabled={!canManage} onChange={(e) => { const p = providers.find((x) => x.id === e.target.value); set({ providerId: e.target.value || null, model: null, funding: p ? (p.byok ? 'byok' : 'platform') : a.funding }) }}>
                      <option value="">Fournisseur automatique</option>
                      {providers.map((p) => <option key={p.id} value={p.id}>{p.name}{p.byok ? ' (ma clé)' : ''}</option>)}
                    </select>
                    {prov && prov.models.length > 0 ? (
                      <select aria-label={`Modèle de ${a.name}`} className={sel} value={a.model ?? ''} disabled={!canManage} onChange={(e) => set({ model: e.target.value || null })}>
                        <option value="">Modèle par défaut</option>
                        {prov.models.map((m) => <option key={m} value={m}>{m}</option>)}
                      </select>
                    ) : (
                      <input aria-label={`Modèle de ${a.name}`} className={sel} placeholder="Modèle par défaut" value={a.model ?? ''} disabled={!canManage} onChange={(e) => set({ model: e.target.value || null })} />
                    )}
                    <select aria-label={`Financement de ${a.name}`} className={sel} value={a.funding} disabled={!canManage || !!prov} onChange={(e) => set({ funding: e.target.value })}>
                      {fundings.map((f) => <option key={f} value={f}>{FUNDING_LABEL[f]}</option>)}
                    </select>
                    <button type="button" disabled={!canManage || busy === a.id} onClick={() => run(a.id, { agent: { id: a.id, providerId: a.providerId, model: a.model, funding: a.funding } })} className="rounded-lg bg-primary/15 px-3 py-2 text-sm font-medium text-primary disabled:opacity-50">
                      {busy === a.id ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : 'OK'}
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
