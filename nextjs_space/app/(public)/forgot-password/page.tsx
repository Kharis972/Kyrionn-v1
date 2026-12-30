'use client'
import { useState } from 'react'
import Link from 'next/link'
import { Brain, Loader2, MailCheck, ArrowLeft } from 'lucide-react'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/forgot-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) setError(data.error ?? 'Une erreur est survenue')
      else setSent(data.message ?? 'E-mail envoyé.')
    } catch (err) {
      console.error(err)
      setError('Une erreur est survenue')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background hero-gradient px-4 py-10">
      <div className="w-full max-w-md rounded-xl border border-border/50 bg-card p-6 sm:p-8">
        <Link href="/" className="mb-4 inline-flex text-xs text-muted-foreground hover:text-foreground">← Retour à l&apos;accueil</Link>
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10">
            <Brain className="h-7 w-7 text-primary" />
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Mot de passe oublié</h1>
          <p className="mt-2 text-sm text-muted-foreground">Indiquez votre e-mail : nous vous envoyons un lien pour choisir un nouveau mot de passe.</p>
        </div>
        {sent ? (
          <div className="flex items-start gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm">
            <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
            <div><p>{sent}</p><p className="mt-2 text-muted-foreground">Pensez à vérifier vos courriers indésirables. Le lien expire dans 1 heure.</p></div>
          </div>
        ) : (
          <>
            {error && <div role="alert" className="mb-4 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="email" className="mb-1.5 block text-sm font-medium">Email</label>
                <input id="email" type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" className="w-full rounded-lg border border-input bg-background px-4 py-2.5 text-base sm:text-sm outline-none focus:ring-2 focus:ring-primary/50" placeholder="vous@exemple.com" />
              </div>
              <button type="submit" disabled={loading} className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50">
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                Envoyer le lien
              </button>
            </form>
          </>
        )}
        <p className="mt-6 text-center text-sm">
          <Link href="/login" className="inline-flex items-center gap-1 font-medium text-primary hover:underline"><ArrowLeft className="h-4 w-4" /> Retour à la connexion</Link>
        </p>
      </div>
    </main>
  )
}
