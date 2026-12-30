'use client'
import { useState } from 'react'
import Link from 'next/link'
import { Loader2, CheckCircle2 } from 'lucide-react'
import { PublicFooter } from '@/components/public-footer'
import { PublicHeader } from '@/components/public-header'

const input = 'w-full rounded-lg border border-input bg-background px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/50'

export default function ContactEnterprisePage() {
  const [f, setF] = useState({ name: '', email: '', company: '', seats: '', message: '' })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setLoading(true)
    try {
      const res = await fetch('/api/contact-enterprise', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) setError(data.error ?? 'Erreur'); else setSent(true)
    } catch { setError('Erreur réseau') } finally { setLoading(false) }
  }

  return (
    <div className="min-h-screen bg-background">
      <PublicHeader />
      <main id="contenu" tabIndex={-1} className="mx-auto max-w-xl px-4 py-12 outline-none sm:py-16">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">Offre Enterprise</h1>
        <p className="mt-2 text-muted-foreground">Volumes sur mesure, SLA, DPA et accompagnement. Décrivez votre besoin, nous revenons vers vous par e-mail.</p>
        {sent ? (
          <div className="mt-8 flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-sm"><CheckCircle2 className="h-5 w-5 text-emerald-500" />Demande envoyée. Merci, nous vous répondrons rapidement.</div>
        ) : (
          <form onSubmit={submit} className="mt-8 space-y-4 rounded-xl border border-border/50 bg-card p-6">
            {error && <div role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
            <input className={input} placeholder="Nom" aria-label="Nom" autoComplete="name" value={f.name} onChange={set('name')} required />
            <input className={input} type="email" placeholder="E-mail" aria-label="E-mail" autoComplete="email" value={f.email} onChange={set('email')} required />
            <input className={input} placeholder="Société (facultatif)" aria-label="Société (facultatif)" autoComplete="organization" value={f.company} onChange={set('company')} />
            <input className={input} placeholder="Nombre d'utilisateurs prévus (facultatif)" aria-label="Nombre d'utilisateurs prévus (facultatif)" value={f.seats} onChange={set('seats')} />
            <textarea className={`${input} min-h-32`} placeholder="Votre besoin" aria-label="Votre besoin" value={f.message} onChange={set('message')} required />
            <button disabled={loading} className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{loading && <Loader2 className="h-4 w-4 animate-spin" />}Envoyer</button>
            <p className="text-xs text-muted-foreground">Vos données servent uniquement à répondre à votre demande. <Link href="/confidentialite" className="underline">Confidentialité</Link></p>
          </form>
        )}
      </main>
      <PublicFooter />
    </div>
  )
}
