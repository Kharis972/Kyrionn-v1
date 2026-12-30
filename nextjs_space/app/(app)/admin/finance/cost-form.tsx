'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { COST_CATEGORIES, COST_LABEL } from '@/lib/billing/finance'

const input = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm'

export function CostForm() {
  const router = useRouter()
  const [category, setCategory] = useState<string>('abacus')
  const [euros, setEuros] = useState('')
  const [month, setMonth] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const amountCents = Math.round(Number(euros.replace(',', '.')) * 100)
    if (!amountCents || amountCents < 1 || !month) return toast.error('Montant et mois requis')
    setBusy(true)
    const r = await fetch('/api/admin/finance/costs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ category, amountCents, month, note: note || undefined }) })
    const j = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) return toast.error(j.error ?? 'Erreur')
    toast.success('Dépense enregistrée')
    setEuros(''); setNote('')
    router.refresh()
  }
  return (
    <form onSubmit={submit} className="mt-4 grid gap-2 sm:grid-cols-2">
      <select aria-label="Catégorie" className={input} value={category} onChange={(e) => setCategory(e.target.value)}>
        {COST_CATEGORIES.map((c) => <option key={c} value={c}>{COST_LABEL[c]}</option>)}
      </select>
      <input aria-label="Mois" type="month" className={input} value={month} onChange={(e) => setMonth(e.target.value)} />
      <input aria-label="Montant en euros" inputMode="decimal" placeholder="Montant (€)" className={input} value={euros} onChange={(e) => setEuros(e.target.value)} />
      <input aria-label="Note" placeholder="Note (facultatif)" className={input} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
      <button type="submit" disabled={busy} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50 sm:col-span-2">{busy ? 'Enregistrement…' : 'Ajouter une dépense'}</button>
    </form>
  )
}
