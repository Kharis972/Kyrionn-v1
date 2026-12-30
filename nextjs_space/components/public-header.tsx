import Link from 'next/link'
import { Brain } from 'lucide-react'
import { BrandWordmark } from '@/components/brand-wordmark'

const NAV = [
  { href: '/#features', label: 'Fonctionnalités' },
  { href: '/#agents', label: 'Agents' },
  { href: '/pricing', label: 'Tarifs' },
  { href: '/contact-enterprise', label: 'Entreprise' },
]

/** En-tête commun à toutes les pages publiques : logo (retour à l'accueil), navigation et accès au compte. */
export function PublicHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-border/50 bg-background/80 backdrop-blur-xl">
      <a href="#contenu" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-10 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground">Aller au contenu</a>
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:px-4">
        <Link href="/" className="flex min-w-0 items-center gap-2">
          <Brain aria-hidden="true" className="h-6 w-6 shrink-0 text-primary sm:h-7 sm:w-7" />
          <BrandWordmark className="font-display text-lg font-bold tracking-tight sm:text-xl" />
        </Link>
        <nav aria-label="Navigation principale" className="hidden items-center gap-6 md:flex">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="text-sm text-muted-foreground transition-colors hover:text-foreground">{n.label}</Link>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-1 sm:gap-3">
          <Link href="/login" className="rounded-lg px-2 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground sm:px-4">Connexion</Link>
          <Link href="/signup" className="rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 sm:px-4">Commencer</Link>
        </div>
      </div>
      <nav aria-label="Navigation mobile" className="flex items-center justify-center gap-5 overflow-x-auto border-t border-border/50 px-3 py-2 md:hidden">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className="whitespace-nowrap text-sm text-muted-foreground hover:text-foreground">{n.label}</Link>
        ))}
      </nav>
    </header>
  )
}
