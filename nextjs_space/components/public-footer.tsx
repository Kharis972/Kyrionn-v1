import Link from 'next/link'
import { Brain } from 'lucide-react'
import { CONTACT_EMAIL, PUBLISHER } from '@/lib/brand'

const LEGAL_LINKS = [
  { href: '/mentions-legales', label: 'Mentions légales' },
  { href: '/cgv', label: 'Conditions générales de vente' },
  { href: '/confidentialite', label: 'Politique de confidentialité' },
  { href: '/remboursement', label: 'Politique de remboursement' },
  { href: '/annulation', label: "Politique d'annulation" },
]

export function PublicFooter() {
  return (
    <footer className="border-t border-border/50 py-10">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-6 px-4 text-center">
        <div className="flex w-full flex-col items-center gap-3 md:flex-row md:justify-between">
          <Link href="/" className="flex items-center gap-2">
            <Brain aria-hidden="true" className="h-5 w-5 text-primary" />
            <span className="text-sm font-medium">KYRIONN v1</span>
          </Link>
          <nav aria-label="Liens du pied de page" className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
            <Link href="/pricing" className="hover:text-foreground transition-colors">Tarifs</Link>
            <Link href="/cgu" className="hover:text-foreground transition-colors">CGU</Link>
          </nav>
        </div>

        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          KYRIONN est une plateforme logicielle en ligne (SaaS) proposant des solutions d&apos;intelligence artificielle, d&apos;automatisation et d&apos;orchestration d&apos;agents IA.
        </p>

        <div className="flex flex-col items-center gap-1 text-xs text-muted-foreground">
          <span>Éditeur : <span className="font-semibold text-foreground/80">{PUBLISHER}</span></span>
          <span>
            Contact :{' '}
            {CONTACT_EMAIL ? (
              <a href={`mailto:${CONTACT_EMAIL}`} className="underline-offset-2 hover:text-foreground hover:underline" suppressHydrationWarning>{CONTACT_EMAIL}</a>
            ) : (
              <Link href="/contact-enterprise" className="underline-offset-2 hover:text-foreground hover:underline">formulaire de contact</Link>
            )}
          </span>
        </div>

        <nav aria-label="Informations légales" className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {LEGAL_LINKS.map((l, i) => (
            <span key={l.href} className="flex items-center gap-2">
              {i > 0 && <span aria-hidden="true">·</span>}
              <Link href={l.href} className="inline-flex min-h-6 items-center hover:text-foreground transition-colors">{l.label}</Link>
            </span>
          ))}
        </nav>

        <div className="flex flex-col items-center gap-1 text-xs text-muted-foreground">
          <span>Un studio <span className="font-semibold">OBSYR</span> — Independent Creative &amp; Technology Company</span>
          <span className="flex flex-wrap justify-center gap-x-3 gap-y-1">
            <span className="font-medium">VYDRAN</span> <span>Web &amp; Software</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium">KYRIONN</span> <span>AI &amp; Automation</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium">VELKRON</span> <span>Clothing</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium">ARKYON</span> <span>Games</span>
          </span>
          <span className="mt-2">© 2026 KYRIONN — Une marque commerciale d&apos;OBSYR CORP.</span>
        </div>
      </div>
    </footer>
  )
}
