'use client'
import { useSession } from 'next-auth/react'
import { useState, useEffect } from 'react'
import { TestTube, Loader2, CheckCircle, XCircle, GitBranch } from 'lucide-react'
import { toast } from 'sonner'
import { VercelCard, SecretsCard } from './_components/delivery-cards'

interface Provider { id: string; name: string; type: string; baseUrl: string; models: string[]; isPrimary: boolean; isFallback: boolean; enabled: boolean }

export default function SettingsPage() {
  const { data: session } = useSession()
  const [providers, setProviders] = useState<Provider[]>([])
  const [loading, setLoading] = useState(true)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<Record<string, boolean | null>>({})

  // Add provider form
  const [showAdd, setShowAdd] = useState(false)
  const [newName, setNewName] = useState('')
  const [newUrl, setNewUrl] = useState('')
  const [newKey, setNewKey] = useState('')
  const [newModels, setNewModels] = useState('')

  // GitHub (jeton de l'espace, chiffré côté serveur, jamais renvoyé)
  const [gh, setGh] = useState<{ connected: boolean; login: string | null; canEdit: boolean } | null>(null)
  const [ghToken, setGhToken] = useState('')
  const [ghBusy, setGhBusy] = useState(false)

  useEffect(() => {
    fetch('/api/integrations/github').then(r => r.json()).then(d => { if (typeof d?.connected === 'boolean') setGh(d) }).catch(e => console.error('GitHub : état indisponible', e))
  }, [])

  async function saveGithub() {
    if (!ghToken.trim()) return
    setGhBusy(true)
    try {
      const res = await fetch('/api/integrations/github', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: ghToken.trim() }) })
      const data = await res.json().catch(() => ({}))
      if (res.ok) { setGh(prev => ({ canEdit: true, ...(prev ?? {}), connected: true, login: data.login })); setGhToken(''); toast.success(`GitHub connecté : ${data.login}`) }
      else toast.error(data?.error ?? `Échec (${res.status})`)
    } catch { toast.error('Erreur réseau') } finally { setGhBusy(false) }
  }

  async function removeGithub() {
    setGhBusy(true)
    try {
      const res = await fetch('/api/integrations/github', { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (res.ok) { setGh(prev => (prev ? { ...prev, connected: false, login: null } : prev)); toast.success('Jeton GitHub supprimé') }
      else toast.error(data?.error ?? `Échec (${res.status})`)
    } catch { toast.error('Erreur réseau') } finally { setGhBusy(false) }
  }

  useEffect(() => {
    fetch('/api/providers').then(r => r.json()).then(d => { setProviders(d?.providers ?? []); setLoading(false) }).catch(() => setLoading(false))
  }, [])

  async function testConnection(id: string) {
    setTestingId(id)
    setTestResult(prev => ({ ...(prev ?? {}), [id]: null }))
    try {
      const res = await fetch(`/api/providers/${id}/test`, { method: 'POST' })
      const data = await res.json()
      setTestResult(prev => ({ ...(prev ?? {}), [id]: data?.success ?? false }))
      toast[data?.success ? 'success' : 'error'](data?.success ? 'Connexion réussie' : (data?.error ?? 'Échec'))
    } catch {
      setTestResult(prev => ({ ...(prev ?? {}), [id]: false }))
      toast.error('Erreur de test')
    } finally {
      setTestingId(null)
    }
  }

  async function addProvider() {
    if (!newName.trim() || !newUrl.trim()) return
    try {
      const res = await fetch('/api/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName, baseUrl: newUrl, apiKey: newKey, models: newModels.split(',').map((m: string) => m.trim()).filter(Boolean) }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        setProviders(prev => [...(prev ?? []), data?.provider])
        setShowAdd(false)
        setNewName(''); setNewUrl(''); setNewKey(''); setNewModels('')
        toast.success('Fournisseur ajouté')
      } else {
        toast.error(data?.error ?? `Échec (${res.status})`)
      }
    } catch { toast.error('Erreur') }
  }

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto">
      <div className="mb-8">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">Paramètres</h1>
        <p className="mt-1 text-muted-foreground">Configurez vos fournisseurs IA et préférences.</p>
      </div>

      <div className="rounded-xl border border-border/50 bg-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <h2 className="font-display text-xl font-semibold">Fournisseurs IA</h2>
          <button onClick={() => setShowAdd(true)} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90">Ajouter</button>
        </div>

        {showAdd && (
          <div className="mb-6 rounded-lg border border-border/50 p-4 space-y-3">
            <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Nom (ex: Ollama local)" className="w-full rounded-lg border border-input bg-background px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/50" />
            <input value={newUrl} onChange={e => setNewUrl(e.target.value)} placeholder="URL de base (ex: https://api.openai.com/v1)" className="w-full rounded-lg border border-input bg-background px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/50" />
            <input value={newKey} onChange={e => setNewKey(e.target.value)} type="password" placeholder="Clé API (optionnel)" className="w-full rounded-lg border border-input bg-background px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/50" />
            <input value={newModels} onChange={e => setNewModels(e.target.value)} placeholder="Modèles (séparés par virgule)" className="w-full rounded-lg border border-input bg-background px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/50" />
            <div className="flex gap-2">
              <button onClick={addProvider} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Ajouter</button>
              <button onClick={() => setShowAdd(false)} className="rounded-lg border border-border px-4 py-2 text-sm">Annuler</button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="py-8 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" /></div>
        ) : (providers ?? []).length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucun fournisseur configuré.</p>
        ) : (
          <div className="space-y-3">
            {providers.map((p: any) => (
              <div key={p.id} className="flex flex-col gap-3 rounded-lg border border-border/50 p-4 sm:flex-row sm:items-center sm:justify-between [&>*:first-child]:min-w-0 [&>*:first-child]:break-all">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm">{p?.name ?? 'Fournisseur'}</span>
                    {p.isPrimary && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">Principal</span>}
                    {p.isFallback && <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Secours</span>}
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">{p?.baseUrl ?? ''}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">Modèles: {(p?.models ?? []).join(', ') || 'aucun'}</div>
                </div>
                <div className="flex items-center gap-2">
                  {testResult?.[p.id] === true && <CheckCircle className="h-5 w-5 text-emerald-500" />}
                  {testResult?.[p.id] === false && <XCircle className="h-5 w-5 text-destructive" />}
                  <button onClick={() => testConnection(p.id)} disabled={testingId === p.id} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent transition-colors disabled:opacity-50">
                    {testingId === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <TestTube className="h-3.5 w-3.5" />}
                    Tester
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mt-6 rounded-xl border border-border/50 bg-card p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-display text-xl font-semibold"><GitBranch className="h-5 w-5 text-primary" /> GitHub</h2>
          {gh ? (
            <span className={`rounded-full px-2.5 py-0.5 text-xs ${gh.connected ? 'bg-emerald-500/15 text-emerald-400' : 'bg-muted text-muted-foreground'}`}>
              {gh.connected ? `Connecté : ${gh.login ?? 'compte'}` : 'Non connecté'}
            </span>
          ) : null}
        </div>
        <p className="text-sm text-muted-foreground">
          Les agents de KYRIONN clonent, modifient, committent et poussent vos dépôts directement depuis la conversation. Les dépôts publics fonctionnent sans jeton ; pour les dépôts privés, le push et la création de dépôts, ajoutez un jeton d&apos;accès personnel GitHub.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          Créez-le sur <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">github.com → Settings → Developer settings → Fine-grained tokens</a> : accès aux dépôts voulus (ou « All repositories »), permissions <b>Contents : Read and write</b> et <b>Metadata : Read</b> ; ajoutez <b>Administration : Read and write</b> pour créer des dépôts. Un jeton classique avec la portée « repo » fonctionne aussi. Le jeton est chiffré, n&apos;est jamais réaffiché et n&apos;est jamais transmis au modèle d&apos;IA.
        </p>
        {gh?.canEdit === false ? (
          <p className="mt-4 text-sm text-muted-foreground">Seuls le propriétaire et les administrateurs de l&apos;espace peuvent modifier ce jeton.</p>
        ) : (
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <input value={ghToken} onChange={e => setGhToken(e.target.value)} type="password" autoComplete="off" placeholder={gh?.connected ? 'Remplacer le jeton (github_pat_… ou ghp_…)' : 'Jeton GitHub (github_pat_… ou ghp_…)'} className="min-w-0 flex-1 rounded-lg border border-input bg-background px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/50" />
            <button onClick={saveGithub} disabled={ghBusy || !ghToken.trim()} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
              {ghBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Vérifier et enregistrer
            </button>
            {gh?.connected ? <button onClick={removeGithub} disabled={ghBusy} className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-destructive/10 hover:text-destructive disabled:opacity-50">Supprimer</button> : null}
          </div>
        )}
      </div>

      <VercelCard />
      <SecretsCard />
    </div>
  )
}
