'use client'
import { useState } from 'react'
import { signIn } from 'next-auth/react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Brain, Loader2 } from 'lucide-react'
import { readAttribution } from '@/components/attribution-capture'

export default function SignupPage() {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (password.length < 6) {
      setError('Le mot de passe doit contenir au moins 6 caractères')
      return
    }
    setLoading(true)
    try {
      const res = await fetch('/api/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, name, ...readAttribution() }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data?.error || 'Erreur lors de l\'inscription')
        return
      }
      // Auto-login after signup
      const signInRes = await signIn('credentials', { email, password, redirect: false })
      if (signInRes?.error) {
        setError('Compte créé, mais connexion échouée. Veuillez vous connecter.')
      } else {
        const plan = new URLSearchParams(window.location.search).get('plan')
        router.replace(plan && ['starter', 'pro', 'business'].includes(plan) ? '/billing' : '/dashboard')
      }
    } catch {
      setError('Une erreur est survenue')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background hero-gradient px-4">
      <div className="w-full max-w-md rounded-xl border border-border/50 bg-card p-6 sm:p-8">
        <Link href="/" className="mb-4 inline-flex text-xs text-muted-foreground hover:text-foreground">← Retour à l&apos;accueil</Link>
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10">
            <Brain className="h-7 w-7 text-primary" />
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Créer un compte</h1>
          <p className="mt-2 text-sm text-muted-foreground">Rejoignez KYRIONN en quelques secondes</p>
        </div>
        {error && <div role="alert" className="mb-4 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="name" className="mb-1.5 block text-sm font-medium">Nom</label>
            <input id="name" autoComplete="name" type="text" value={name} onChange={e => setName(e.target.value)} className="w-full rounded-lg border border-input bg-background px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/50" placeholder="Votre nom" />
          </div>
          <div>
            <label htmlFor="email" className="mb-1.5 block text-sm font-medium">Email</label>
            <input id="email" autoComplete="email" type="email" value={email} onChange={e => setEmail(e.target.value)} required className="w-full rounded-lg border border-input bg-background px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/50" placeholder="vous@exemple.com" />
          </div>
          <div>
            <label htmlFor="password" className="mb-1.5 block text-sm font-medium">Mot de passe</label>
            <input id="password" autoComplete="new-password" type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={6} className="w-full rounded-lg border border-input bg-background px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/50" placeholder="Min. 6 caractères" />
          </div>
          <button type="submit" disabled={loading} className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Créer mon compte
          </button>
        </form>
        <p className="mt-6 text-center text-sm text-muted-foreground">
          Déjà un compte ? <Link href="/login" className="font-medium text-primary hover:underline">Se connecter</Link>
        </p>
        <p className="mt-3 text-center text-xs text-muted-foreground">
          En créant un compte, vous acceptez les <Link href="/cgu" className="underline">CGU</Link> et la <Link href="/confidentialite" className="underline">politique de confidentialité</Link>.
        </p>
      </div>
    </main>
  )
}
