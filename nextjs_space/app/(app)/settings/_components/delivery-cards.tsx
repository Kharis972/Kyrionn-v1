'use client'
import { useEffect, useState } from 'react'
import { Loader2, Rocket, KeyRound, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

const input = 'min-w-0 flex-1 rounded-lg border border-input bg-background px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/50'
const primaryBtn = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50'

async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, init)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error ?? `Échec (${res.status})`)
  return data
}

/** Jeton Vercel de l'espace : permet aux agents de mettre en ligne les projets livrés. */
export function VercelCard() {
  const [st, setSt] = useState<{ connected: boolean; login: string | null; teamId: string | null; canEdit: boolean } | null>(null)
  const [token, setToken] = useState('')
  const [team, setTeam] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { call('/api/integrations/vercel').then(setSt).catch((e) => console.error('Vercel : état indisponible', e)) }, [])

  async function save() {
    setBusy(true)
    try {
      const d = await call('/api/integrations/vercel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: token.trim(), ...(team.trim() ? { teamId: team.trim() } : {}) }) })
      setSt((p) => ({ canEdit: true, ...(p ?? {}), connected: true, login: d.login, teamId: d.teamId })); setToken(''); toast.success(`Vercel connecté : ${d.login || 'compte'}`)
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  async function remove() {
    setBusy(true)
    try { await call('/api/integrations/vercel', { method: 'DELETE' }); setSt((p) => (p ? { ...p, connected: false, login: null, teamId: null } : p)); toast.success('Jeton Vercel supprimé') }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <div className="mt-6 rounded-xl border border-border/50 bg-card p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold"><Rocket className="h-5 w-5 text-primary" /> Vercel (mise en ligne)</h2>
        {st ? <span className={`rounded-full px-2.5 py-0.5 text-xs ${st.connected ? 'bg-emerald-500/15 text-emerald-400' : 'bg-muted text-muted-foreground'}`}>{st.connected ? `Connecté : ${st.login ?? 'compte'}${st.teamId ? ` (équipe ${st.teamId})` : ''}` : 'Non connecté'}</span> : null}
      </div>
      <p className="text-sm text-muted-foreground">En Mode agents, KYRIONN construit le projet puis le met en ligne sur votre compte Vercel et vous donne l&apos;adresse publique. Chaque mise en ligne vous est demandée en confirmation.</p>
      <p className="mt-2 text-xs text-muted-foreground">Créez un jeton sur <a href="https://vercel.com/account/settings/tokens" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">vercel.com → Account Settings → Tokens</a> (portée : votre compte ou l&apos;équipe voulue). Pour déployer dans une équipe, indiquez son identifiant (team_…). Le jeton est chiffré, jamais réaffiché et jamais transmis au modèle d&apos;IA.</p>
      {st?.canEdit === false ? (
        <p className="mt-4 text-sm text-muted-foreground">Seuls le propriétaire et les administrateurs de l&apos;espace peuvent modifier ce jeton.</p>
      ) : (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input value={token} onChange={(e) => setToken(e.target.value)} type="password" autoComplete="off" placeholder={st?.connected ? 'Remplacer le jeton Vercel' : 'Jeton Vercel'} className={input} />
          <input value={team} onChange={(e) => setTeam(e.target.value)} autoComplete="off" placeholder="Équipe (facultatif)" className={`${input} sm:max-w-[180px]`} />
          <button onClick={save} disabled={busy || token.trim().length < 20} className={primaryBtn}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Vérifier et enregistrer</button>
          {st?.connected ? <button onClick={remove} disabled={busy} className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-destructive/10 hover:text-destructive disabled:opacity-50">Supprimer</button> : null}
        </div>
      )}
    </div>
  )
}

/** Coffre de secrets : clés des services utilisés par les projets livrés (jamais montrées au modèle). */
export function SecretsCard() {
  const [list, setList] = useState<{ name: string; updatedAt: string }[]>([])
  const [canEdit, setCanEdit] = useState(true)
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { call('/api/integrations/secrets').then((d) => { setList(d.secrets ?? []); setCanEdit(!!d.canEdit) }).catch((e) => console.error('Coffre : état indisponible', e)) }, [])

  async function save() {
    setBusy(true)
    try {
      const d = await call('/api/integrations/secrets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name.trim().toUpperCase(), value }) })
      setList((l) => [...l.filter((s) => s.name !== d.name), d].sort((a, b) => a.name.localeCompare(b.name))); setName(''); setValue(''); toast.success(`Secret ${d.name} enregistré`)
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  async function remove(n: string) {
    setBusy(true)
    try { await call(`/api/integrations/secrets?name=${encodeURIComponent(n)}`, { method: 'DELETE' }); setList((l) => l.filter((s) => s.name !== n)); toast.success(`Secret ${n} supprimé`) }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <div className="mt-6 rounded-xl border border-border/50 bg-card p-6">
      <h2 className="mb-4 flex items-center gap-2 font-display text-xl font-semibold"><KeyRound className="h-5 w-5 text-primary" /> Secrets de projet</h2>
      <p className="text-sm text-muted-foreground">Clés des services que vos projets utilisent (ex. <code className="text-xs">STRIPE_SECRET_KEY</code>, <code className="text-xs">DATABASE_URL</code>, <code className="text-xs">OPENAI_API_KEY</code>). Les agents ne voient que les <b>noms</b> : ils écrivent le fichier .env du projet et les transmettent à Vercel lors de la mise en ligne, après votre confirmation. Les valeurs sont chiffrées et masquées dans les réponses.</p>
      {list.length ? (
        <div className="mt-4 space-y-1.5">
          {list.map((s) => (
            <div key={s.name} className="flex items-center gap-2 rounded-lg border border-border/50 px-3 py-2">
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{s.name}</span>
              <span className="text-xs text-muted-foreground">••••••</span>
              {canEdit ? <button onClick={() => remove(s.name)} disabled={busy} aria-label={`Supprimer ${s.name}`} className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" /></button> : null}
            </div>
          ))}
        </div>
      ) : <p className="mt-4 text-sm text-muted-foreground">Aucun secret enregistré.</p>}
      {canEdit ? (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input value={name} onChange={(e) => setName(e.target.value.toUpperCase())} autoComplete="off" placeholder="NOM_DU_SECRET" className={`${input} font-mono sm:max-w-[240px]`} />
          <input value={value} onChange={(e) => setValue(e.target.value)} type="password" autoComplete="off" placeholder="Valeur" className={input} />
          <button onClick={save} disabled={busy || !name.trim() || !value} className={primaryBtn}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Enregistrer</button>
        </div>
      ) : <p className="mt-4 text-sm text-muted-foreground">Seuls le propriétaire et les administrateurs de l&apos;espace peuvent modifier le coffre.</p>}
    </div>
  )
}
