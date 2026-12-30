'use client'
import { useState } from 'react'
import { Zap, Plus, Trash2, Power, PowerOff } from 'lucide-react'
import { toast } from 'sonner'

interface Automation {
  id: string; name: string; description: string | null; schedule: string | null
  enabled: boolean; lastRunAt: string | null; nextRunAt: string | null; jobCount: number
}

export function AutomationsClient({ initialAutomations, workspaceId }: { initialAutomations: Automation[]; workspaceId: string }) {
  const [automations, setAutomations] = useState<Automation[]>(initialAutomations ?? [])
  const [showCreate, setShowCreate] = useState(false)
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [schedule, setSchedule] = useState('')

  async function createAutomation() {
    if (!name.trim()) return
    try {
      const res = await fetch('/api/automations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, name, description: desc, schedule }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        setAutomations(prev => [data?.automation, ...(prev ?? [])])
        setShowCreate(false)
        setName(''); setDesc(''); setSchedule('')
        toast.success('Automatisation créée')
      } else {
        toast.error(data?.error ?? `Échec (${res.status})`)
      }
    } catch { toast.error('Erreur') }
  }

  async function toggleAutomation(id: string, enabled: boolean) {
    try {
      const res = await fetch(`/api/automations/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !enabled }),
      })
      if (res.ok) {
        setAutomations(prev => (prev ?? []).map((a: any) => a.id === id ? { ...a, enabled: !enabled } : a))
        toast.success(enabled ? 'Désactivée' : 'Activée')
      } else {
        const data = await res.json().catch(() => ({}))
        toast.error(data?.error ?? `Échec (${res.status})`)
      }
    } catch { toast.error('Erreur') }
  }

  async function deleteAutomation(id: string) {
    try {
      await fetch(`/api/automations/${id}`, { method: 'DELETE' })
      setAutomations(prev => (prev ?? []).filter((a: any) => a.id !== id))
      toast.success('Supprimée')
    } catch { toast.error('Erreur') }
  }

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between mb-8">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">Automatisations</h1>
          <p className="mt-1 text-muted-foreground">Planifiez des tâches récurrentes avec vos agents.</p>
        </div>
        <button onClick={() => setShowCreate(true)} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
          <Plus className="h-4 w-4" /> Créer
        </button>
      </div>

      {showCreate && (
        <div className="mb-6 rounded-xl border border-border/50 bg-card p-5">
          <h3 className="font-semibold mb-4">Nouvelle automatisation</h3>
          <div className="space-y-3">
            <input value={name} onChange={e => setName(e.target.value)} placeholder="Nom" className="w-full rounded-lg border border-input bg-background px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/50" />
            <input value={desc} onChange={e => setDesc(e.target.value)} placeholder="Description (optionnel)" className="w-full rounded-lg border border-input bg-background px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/50" />
            <input value={schedule} onChange={e => setSchedule(e.target.value)} placeholder="Expression cron (ex: 0 9 * * *)" className="w-full rounded-lg border border-input bg-background px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/50" />
            <div className="flex gap-2">
              <button onClick={createAutomation} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90">Créer</button>
              <button onClick={() => setShowCreate(false)} className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-accent">Annuler</button>
            </div>
          </div>
        </div>
      )}

      {(automations ?? []).length === 0 ? (
        <div className="rounded-xl border border-border/50 bg-card p-12 text-center">
          <Zap className="mx-auto h-12 w-12 text-muted-foreground/30" />
          <p className="mt-4 text-muted-foreground">Aucune automatisation.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {automations.map((a: any) => (
            <div key={a.id} className="flex flex-col gap-3 rounded-lg border border-border/50 bg-card px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 [&>*:first-child]:min-w-0">
              <div className="flex items-center gap-3">
                <div className={`h-2.5 w-2.5 rounded-full ${a.enabled ? 'bg-emerald-500' : 'bg-muted-foreground/30'}`} />
                <div>
                  <div className="font-medium">{a?.name ?? 'Sans nom'}</div>
                  <div className="text-xs text-muted-foreground">{a?.schedule ? `Cron: ${a.schedule}` : 'Manuel'} · {a?.jobCount ?? 0} exécutions</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => toggleAutomation(a.id, a.enabled)} className="rounded-lg p-2 text-muted-foreground hover:bg-accent transition-colors">
                  {a.enabled ? <PowerOff className="h-4 w-4" /> : <Power className="h-4 w-4" />}
                </button>
                <button onClick={() => deleteAutomation(a.id)} className="rounded-lg p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
