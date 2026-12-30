'use client'
import { useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Brain, Loader2, CheckCircle2, Eye, EyeOff } from 'lucide-react'

export function ResetPasswordForm() {
  const token = useSearchParams()?.get('token') ?? ''
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (password.length < 8) return setError('Le mot de passe doit contenir au moins 8 caractères')
    if (password !== confirm) return setError('Les deux mots de passe ne correspondent pas')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/reset-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) setError(data.error ?? 'Une erreur est survenue')
      else { setDone(true); setTimeout(() => router.replace('/login'), 2500) }
    } catch (err) {
      console.error(err)
      setError('Une erreur est survenue')
    } finally {
      setLoading(false)
    }
  }

  const input = 'w-full rounded-lg border border-input bg-background px-4 py-2.5 text-base sm:text-sm outline-none focus:ring-2 focus:ring-primary/50'

  return (
    <main className="flex min-h-screen items-center justify-center bg-background hero-gradient px-4 py-10">
      <div className="w-full max-w-md rounded-xl border border-border/50 bg-card p-6 sm:p-8">
        <Link href="/" className="mb-4 inline-flex text-xs text-muted-foreground hover:text-foreground">← Retour à l&apos;accueil</Link>
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10">
            <Brain className="h-7 w-7 text-primary" />
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Nouveau mot de passe</h1>
          <p className="mt-2 text-sm text-muted-foreground">Choisissez un mot de passe d’au moins 8 caractères.</p>
        </div>
        {!token ? (
          <div className="rounded-lg bg-destructive/10 p-4 text-sm text-destructive">
            Lien incomplet. <Link href="/forgot-password" className="font-medium underline">Faire une nouvelle demande</Link>
          </div>
        ) : done ? (
          <div className="flex items-start gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
            <p>Mot de passe modifié. Redirection vers la connexion…</p>
          </div>
        ) : (
          <>
            {error && (
              <div role="alert" className="mb-4 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                {error} {error.includes('expir') && <Link href="/forgot-password" className="font-medium underline">Nouvelle demande</Link>}
              </div>
            )}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="pw" className="mb-1.5 block text-sm font-medium">Nouveau mot de passe</label>
                <div className="relative">
                  <input id="pw" type={show ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" className={`${input} pr-11`} />
                  <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground">
                    {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="pw2" className="mb-1.5 block text-sm font-medium">Confirmer le mot de passe</label>
                <input id="pw2" type={show ? 'text' : 'password'} value={confirm} onChange={e => setConfirm(e.target.value)} required minLength={8} autoComplete="new-password" className={input} />
              </div>
              <button type="submit" disabled={loading} className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50">
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                Enregistrer le mot de passe
              </button>
            </form>
          </>
        )}
        <p className="mt-6 text-center text-sm text-muted-foreground">
          <Link href="/login" className="font-medium text-primary hover:underline">Retour à la connexion</Link>
        </p>
      </div>
    </main>
  )
}
