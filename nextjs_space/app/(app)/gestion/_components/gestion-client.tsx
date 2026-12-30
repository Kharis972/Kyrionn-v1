'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Pencil, Plus, Trash2, Search, Users, Building2 } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

type Member = { role: string; workspace: { id: string; name: string; plan: string } }
type U = { id: string; email: string; name: string | null; role: string; createdAt: string; workspaceMembers: Member[] }
type W = { id: string; name: string; plan: string; billingInterval: string | null; subscriptionStatus: string; currentPeriodEnd: string | null; purchasedCredits: number; extraSeats: number; stripeSubscriptionId: string | null; createdAt: string; members: { role: string; user: { id: string; email: string } }[]; _count: { payments: number; conversations: number } }

const input = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm'
const th = 'px-3 py-2 text-left font-medium text-muted-foreground'
const td = 'px-3 py-2 align-top'
const fmt = (d: string | null) => (d ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeZone: 'Europe/Paris' }).format(new Date(d)) : '—')

async function call(url: string, method: string, body?: unknown) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error ?? `Erreur ${r.status}`)
  return j
}

export function GestionClient({ plans }: { plans: { id: string; name: string }[] }) {
  const [tab, setTab] = useState<'users' | 'ws'>('users')
  const [users, setUsers] = useState<U[]>([])
  const [wss, setWss] = useState<W[]>([])
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(true)
  const [userForm, setUserForm] = useState<null | { id?: string; email: string; name: string; role: string; password: string }>(null)
  const [wsForm, setWsForm] = useState<null | { id?: string; name: string; ownerId: string; plan: string; billingInterval: string; subscriptionStatus: string; currentPeriodEnd: string; extraSeats: number; purchasedCredits: number; minCredits: number }>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [u, w] = await Promise.all([call('/api/gestion/users', 'GET'), call('/api/gestion/workspaces', 'GET')])
      setUsers(u.users); setWss(w.workspaces)
    } catch (e) { toast.error((e as Error).message) }
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const term = q.trim().toLowerCase()
  const fUsers = useMemo(() => users.filter((u) => !term || u.email.toLowerCase().includes(term) || (u.name ?? '').toLowerCase().includes(term)), [users, term])
  const fWss = useMemo(() => wss.filter((w) => !term || w.name.toLowerCase().includes(term) || w.members.some((m) => m.user.email.toLowerCase().includes(term))), [wss, term])

  async function saveUser() {
    if (!userForm) return
    setBusy(true)
    try {
      const { id, password, ...rest } = userForm
      if (id) await call(`/api/gestion/users/${id}`, 'PATCH', { ...rest, ...(password ? { password } : {}) })
      else await call('/api/gestion/users', 'POST', { ...rest, password })
      toast.success(id ? 'Utilisateur modifié' : 'Utilisateur créé'); setUserForm(null); await load()
    } catch (e) { toast.error((e as Error).message) }
    setBusy(false)
  }

  async function saveWs() {
    if (!wsForm) return
    setBusy(true)
    try {
      if (wsForm.id) {
        await call(`/api/gestion/workspaces/${wsForm.id}`, 'PATCH', {
          name: wsForm.name, plan: wsForm.plan, billingInterval: wsForm.billingInterval || null, subscriptionStatus: wsForm.subscriptionStatus,
          currentPeriodEnd: wsForm.currentPeriodEnd || null, extraSeats: Number(wsForm.extraSeats), purchasedCredits: Number(wsForm.purchasedCredits),
        })
      } else await call('/api/gestion/workspaces', 'POST', { name: wsForm.name, ownerId: wsForm.ownerId })
      toast.success(wsForm.id ? 'Espace modifié' : 'Espace créé'); setWsForm(null); await load()
    } catch (e) { toast.error((e as Error).message) }
    setBusy(false)
  }

  async function remove(kind: 'users' | 'workspaces', id: string, label: string) {
    if (!window.confirm(`Supprimer définitivement « ${label} » ? Cette action est irréversible.`)) return
    try { await call(`/api/gestion/${kind}/${id}`, 'DELETE'); toast.success('Supprimé'); await load() } catch (e) { toast.error((e as Error).message) }
  }

  const tabBtn = (id: 'users' | 'ws', label: string, Icon: typeof Users, n: number) => (
    <button onClick={() => setTab(id)} className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium ${tab === id ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'}`}>
      <Icon className="h-4 w-4" />{label} <span className="opacity-70">({n})</span>
    </button>
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {tabBtn('users', 'Utilisateurs', Users, users.length)}
        {tabBtn('ws', 'Espaces', Building2, wss.length)}
        <div className="relative ml-auto w-full sm:w-72">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher (e-mail, nom)…" className={`${input} pl-9`} />
        </div>
        <Button onClick={() => tab === 'users'
          ? setUserForm({ email: '', name: '', role: 'user', password: '' })
          : setWsForm({ name: '', ownerId: users[0]?.id ?? '', plan: 'free', billingInterval: '', subscriptionStatus: 'none', currentPeriodEnd: '', extraSeats: 0, purchasedCredits: 0, minCredits: 0 })}>
          <Plus className="mr-1 h-4 w-4" />{tab === 'users' ? 'Nouvel utilisateur' : 'Nouvel espace'}
        </Button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border/50 bg-card shadow-sm">
        {loading ? <p className="p-6 text-sm text-muted-foreground">Chargement…</p> : tab === 'users' ? (
          <table className="w-full text-sm">
            <thead><tr><th className={th}>E-mail</th><th className={th}>Nom</th><th className={th}>Rôle</th><th className={th}>Espaces</th><th className={th}>Créé le</th><th className={th}></th></tr></thead>
            <tbody>{fUsers.map((u) => (
              <tr key={u.id} className="border-t border-border/40">
                <td className={`${td} font-medium`}>{u.email}</td>
                <td className={td}>{u.name ?? '—'}</td>
                <td className={td}><span className={`rounded-full px-2 py-0.5 text-xs ${u.role === 'admin' ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'}`}>{u.role}</span></td>
                <td className={`${td} text-xs text-muted-foreground`}>{u.workspaceMembers.map((m) => `${m.workspace.name} (${m.role}, ${m.workspace.plan})`).join(' · ') || '—'}</td>
                <td className={td}>{fmt(u.createdAt)}</td>
                <td className={`${td} whitespace-nowrap text-right`}>
                  <button aria-label="Modifier" onClick={() => setUserForm({ id: u.id, email: u.email, name: u.name ?? '', role: u.role, password: '' })} className="rounded p-1.5 hover:bg-accent"><Pencil className="h-4 w-4" /></button>
                  <button aria-label="Supprimer" onClick={() => remove('users', u.id, u.email)} className="rounded p-1.5 text-destructive hover:bg-destructive/10"><Trash2 className="h-4 w-4" /></button>
                </td>
              </tr>
            ))}</tbody>
          </table>
        ) : (
          <table className="w-full text-sm">
            <thead><tr><th className={th}>Espace</th><th className={th}>Propriétaire</th><th className={th}>Offre</th><th className={th}>Statut</th><th className={th}>Fin de période</th><th className={th}>Crédits achetés</th><th className={th}>Paiements</th><th className={th}></th></tr></thead>
            <tbody>{fWss.map((w) => {
              const ownerM = w.members.find((m) => m.role === 'owner')
              return (
                <tr key={w.id} className="border-t border-border/40">
                  <td className={`${td} font-medium`}>{w.name}</td>
                  <td className={`${td} text-xs`}>{ownerM?.user.email ?? <span className="text-amber-500">sans propriétaire</span>}</td>
                  <td className={td}>{w.plan}{w.billingInterval ? ` · ${w.billingInterval === 'year' ? 'annuel' : 'mensuel'}` : ''}</td>
                  <td className={td}>{w.subscriptionStatus}{w.stripeSubscriptionId ? ' (Stripe)' : ''}</td>
                  <td className={td}>{fmt(w.currentPeriodEnd)}</td>
                  <td className={td}>{new Intl.NumberFormat('fr-FR').format(w.purchasedCredits)}</td>
                  <td className={td}>{w._count.payments}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>
                    <button aria-label="Modifier" onClick={() => setWsForm({ id: w.id, name: w.name, ownerId: ownerM?.user.id ?? '', plan: w.plan, billingInterval: w.billingInterval ?? '', subscriptionStatus: w.subscriptionStatus, currentPeriodEnd: w.currentPeriodEnd ? w.currentPeriodEnd.slice(0, 10) : '', extraSeats: w.extraSeats, purchasedCredits: w.purchasedCredits, minCredits: w.purchasedCredits })} className="rounded p-1.5 hover:bg-accent"><Pencil className="h-4 w-4" /></button>
                    <button aria-label="Supprimer" onClick={() => remove('workspaces', w.id, w.name)} className="rounded p-1.5 text-destructive hover:bg-destructive/10"><Trash2 className="h-4 w-4" /></button>
                  </td>
                </tr>
              )
            })}</tbody>
          </table>
        )}
      </div>

      <Dialog open={!!userForm} onOpenChange={(o) => !o && setUserForm(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{userForm?.id ? 'Modifier l’utilisateur' : 'Nouvel utilisateur'}</DialogTitle></DialogHeader>
          {userForm && <div className="space-y-3">
            <label className="block text-sm">E-mail<input className={input} type="email" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} /></label>
            <label className="block text-sm">Nom<input className={input} value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} /></label>
            <label className="block text-sm">Rôle<select className={input} value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}><option value="user">user</option><option value="admin">admin</option></select></label>
            <label className="block text-sm">{userForm.id ? 'Nouveau mot de passe (laisser vide pour ne pas changer)' : 'Mot de passe (8 caractères min.)'}<input className={input} type="password" autoComplete="new-password" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} /></label>
            {!userForm.id && <p className="text-xs text-muted-foreground">Un espace gratuit avec les agents par défaut est créé automatiquement.</p>}
          </div>}
          <DialogFooter><Button variant="outline" onClick={() => setUserForm(null)}>Annuler</Button><Button disabled={busy} onClick={saveUser}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!wsForm} onOpenChange={(o) => !o && setWsForm(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{wsForm?.id ? 'Modifier l’espace' : 'Nouvel espace'}</DialogTitle></DialogHeader>
          {wsForm && <div className="space-y-3">
            <label className="block text-sm">Nom<input className={input} value={wsForm.name} onChange={(e) => setWsForm({ ...wsForm, name: e.target.value })} /></label>
            {!wsForm.id ? (
              <label className="block text-sm">Propriétaire<select className={input} value={wsForm.ownerId} onChange={(e) => setWsForm({ ...wsForm, ownerId: e.target.value })}>{users.map((u) => <option key={u.id} value={u.id}>{u.email}</option>)}</select></label>
            ) : (<>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-sm">Offre<select className={input} value={wsForm.plan} onChange={(e) => setWsForm({ ...wsForm, plan: e.target.value })}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                <label className="block text-sm">Périodicité<select className={input} value={wsForm.billingInterval} onChange={(e) => setWsForm({ ...wsForm, billingInterval: e.target.value })}><option value="">—</option><option value="month">Mensuel</option><option value="year">Annuel</option></select></label>
                <label className="block text-sm">Statut<select className={input} value={wsForm.subscriptionStatus} onChange={(e) => setWsForm({ ...wsForm, subscriptionStatus: e.target.value })}>{['none', 'active', 'trialing', 'past_due', 'canceled'].map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
                <label className="block text-sm">Fin de période<input className={input} type="date" value={wsForm.currentPeriodEnd} onChange={(e) => setWsForm({ ...wsForm, currentPeriodEnd: e.target.value })} /></label>
                <label className="block text-sm">Sièges supplémentaires<input className={input} type="number" min={0} value={wsForm.extraSeats} onChange={(e) => setWsForm({ ...wsForm, extraSeats: Number(e.target.value) })} /></label>
                <label className="block text-sm">Crédits achetés<input className={input} type="number" min={wsForm.minCredits} value={wsForm.purchasedCredits} onChange={(e) => setWsForm({ ...wsForm, purchasedCredits: Number(e.target.value) })} /></label>
              </div>
              <p className="text-xs text-muted-foreground">Les crédits peuvent seulement être augmentés (aucun retrait). Les espaces facturés par Stripe sont normalement mis à jour par les webhooks.</p>
            </>)}
          </div>}
          <DialogFooter><Button variant="outline" onClick={() => setWsForm(null)}>Annuler</Button><Button disabled={busy} onClick={saveWs}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
