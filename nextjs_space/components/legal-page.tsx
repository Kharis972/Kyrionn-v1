import Link from 'next/link'
import { AlertTriangle } from 'lucide-react'
import { PublicFooter } from '@/components/public-footer'
import { PublicHeader } from '@/components/public-header'

export interface LegalSection { title: string; body: string[] }

/** Gabarit commun des documents légaux. Les mentions [À COMPLÉTER] doivent être remplies avant toute mise en ligne commerciale. */
export function LegalPage({ title, updated, sections }: { title: string; updated: string; sections: LegalSection[] }) {
  return (
    <div className="min-h-screen bg-background">
      <PublicHeader />
      <main id="contenu" tabIndex={-1} className="mx-auto max-w-3xl px-4 py-10 outline-none sm:py-14">
        <nav className="mb-6 text-sm text-muted-foreground" aria-label="Fil d'Ariane">
          <Link href="/" className="hover:text-foreground">Accueil</Link> <span className="mx-1">/</span> <span className="text-foreground">{title}</span>
        </nav>
        <div className="mb-8 flex gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />
          <p>Modèle de document à faire relire et valider par un juriste avant toute commercialisation. Il ne garantit pas la conformité légale. Les mentions entre crochets [À COMPLÉTER] doivent être renseignées.</p>
        </div>
        <h1 className="font-display text-3xl font-bold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Dernière mise à jour : {updated}</p>
        <div className="mt-10 space-y-8">
          {sections.map((s) => (
            <section key={s.title}>
              <h2 className="font-display text-xl font-semibold">{s.title}</h2>
              <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted-foreground">{s.body.map((p, i) => <p key={i}>{p}</p>)}</div>
            </section>
          ))}
        </div>
      </main>
      <PublicFooter />
    </div>
  )
}

export const EDITOR = '[À COMPLÉTER : raison sociale, forme juridique, capital], SIREN [À COMPLÉTER], siège social [À COMPLÉTER], TVA intracommunautaire [À COMPLÉTER], contact [À COMPLÉTER : e-mail]'
export const UPDATED = '12 décembre 2026'
