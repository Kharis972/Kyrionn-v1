'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'

const card = 'rounded-xl border border-border/50 bg-card p-6 shadow-sm'
const input = 'w-full rounded-lg border border-input bg-background px-3 py-2 text-sm'
const btn = 'inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50'

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? `Erreur ${res.status}`)
  return data
}

export function AdminActions({ workspaces }: { workspaces: { id: string; name: string; credits: number }[] }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [ws, setWs] = useState(workspaces[0]?.id ?? '')
  const [delta, setDelta] = useState('')
  const [note, setNote] = useState('')
  const [channel, setChannel] = useState('')
  const [month, setMonth] = useState('')
  const [amount, setAmount] = useState('')

  const adjust = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = Number(delta)
    if (!Number.isInteger(n) || n === 0) return toast.error('Indiquez un nombre entier de crédits (positif ou négatif).')
    setBusy('credits')
    try {
      const r = await post('/api/admin/credits', { workspaceId: ws, delta: n, note })
      toast.success(`Crédits ajustés. Nouveau solde : ${r.balance}`)
      setDelta(''); setNote(''); router.refresh()
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(null) }
  }

  const saveSpend = async (e: React.FormEvent) => {
    e.preventDefault()
    const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(amount.trim())
    if (!m) return toast.error('Montant invalide (ex. 250 ou 250,50).')
    const cents = Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'))
    setBusy('spend')
    try {
      await post('/api/admin/marketing', { channel, month, amountCents: cents })
      toast.success('Dépense enregistrée.')
      setAmount(''); router.refresh()
    } catch (err) { toast.error((err as Error).message) } finally { setBusy(null) }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form onSubmit={adjust} className={`${card} space-y-3`}>
        <h2 className="text-lg font-semibold">Ajuster des crédits</h2>
        <p className="text-xs text-muted-foreground">Geste commercial ou correction. Chaque ajustement est tracé dans le registre et le journal d&apos;audit. Un débit est plafonné au solde.</p>
        <select className={input} value={ws} onChange={(e) => setWs(e.target.value)} aria-label="Espace">
          {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name} — {w.credits} crédits achetés</option>)}
        </select>
        <input className={input} value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="Crédits (ex. 500 ou -200)" inputMode="numeric" />
        <input className={input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Motif (obligatoire)" />
        <button className={btn} disabled={busy !== null || !ws || note.trim().length < 3}>{busy === 'credits' && <Loader2 className="h-4 w-4 animate-spin" />}Appliquer</button>
      </form>
      <form onSubmit={saveSpend} className={`${card} space-y-3`}>
        <h2 className="text-lg font-semibold">Dépenses marketing</h2>
        <p className="text-xs text-muted-foreground">Saisissez la dépense mensuelle par canal (même nom que le utm_source) pour calculer le CAC. Une nouvelle saisie remplace la précédente.</p>
        <input className={input} value={channel} onChange={(e) => setChannel(e.target.value)} placeholder="Canal (ex. google, linkedin, newsletter)" />
        <input className={input} value={month} onChange={(e) => setMonth(e.target.value)} placeholder="Mois (AAAA-MM)" />
        <input className={input} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Montant en euros (ex. 250,50)" inputMode="decimal" />
        <button className={btn} disabled={busy !== null || !channel || !month || !amount}>{busy === 'spend' && <Loader2 className="h-4 w-4 animate-spin" />}Enregistrer</button>
      </form>
    </div>
  )
}
