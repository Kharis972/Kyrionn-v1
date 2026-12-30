import Link from 'next/link'
import { Check, Clapperboard, Minus } from 'lucide-react'
import { PricingTable } from '@/components/pricing-table'
import { PublicFooter } from '@/components/public-footer'
import { PublicHeader } from '@/components/public-header'
import { PLANS, CREDIT_PACKS, OVERAGE_MILLICENTS_PER_CREDIT, VIDEO_ADDON, formatEuros, type PlanId } from '@/lib/billing/plans'
import { VIDEO_ENABLED } from '@/lib/features'

export const metadata = { title: 'Tarifs — KYRIONN v1', description: 'Offres Free, Starter, Pro, Business et Enterprise. Limites transparentes, sans engagement.' }

const COLS: PlanId[] = ['free', 'starter', 'pro', 'business', 'enterprise']
const fmt = (n: number) => new Intl.NumberFormat('fr-FR').format(n)
const yes = <><Check aria-hidden="true" className="mx-auto h-4 w-4 text-primary" /><span className="sr-only">Oui</span></>
const no = <><Minus aria-hidden="true" className="mx-auto h-4 w-4 text-muted-foreground" /><span className="sr-only">Non</span></>

const ROWS: [string, (id: PlanId) => React.ReactNode][] = [
  ['Crédits IA inclus / mois', (id) => fmt(PLANS[id].includedCredits)],
  ['Missions multi-agents / mois', (id) => fmt(PLANS[id].missionsPerPeriod)],
  ['Agents disponibles', (id) => (PLANS[id].allowedAgents === 'all' ? 'Les 20' : `${(PLANS[id].allowedAgents as string[]).length} + orchestrateur`)],
  ['Automatisations actives', (id) => fmt(PLANS[id].activeAutomations)],
  ['Automatisations planifiées', (id) => (PLANS[id].scheduledAutomations ? yes : no)],
  ['Sièges inclus', (id) => PLANS[id].includedSeats],
  ['Historique', (id) => (PLANS[id].historyDays ? `${PLANS[id].historyDays} jours` : 'Illimité')],
  ['Vos propres clés IA (BYOK)', (id) => (PLANS[id].byok ? yes : no)],
  ['Dépassement plafonné (optionnel)', (id) => (PLANS[id].overage ? yes : no)],
  ...(VIDEO_ENABLED ? [['Option Vidéo IA (en supplément)', (id: PlanId) => (VIDEO_ADDON.eligiblePlans.includes(id) ? yes : no)] as [string, (id: PlanId) => React.ReactNode]] : []),
  ['Priorité de traitement', (id) => PLANS[id].priority],
  ['Support', (id) => PLANS[id].support],
]

const FAQ: [string, string][] = [
  ['Qu’est-ce qu’un crédit ?', 'Un crédit vaut 0,01 € de consommation IA. Une réponse courte de l’assistant coûte généralement quelques crédits ; une mission complète avec plusieurs agents et contrôle QA en consomme davantage selon sa longueur. Votre consommation réelle est affichée en direct dans l’onglet Abonnement.'],
  ['Que se passe-t-il si j’atteins ma limite ?', 'Vous êtes prévenu à 80 % et à 100 %. Ensuite, vous pouvez acheter un pack de crédits, passer à l’offre supérieure ou activer un dépassement dont vous fixez vous-même le plafond. Aucun dépassement n’est facturé sans votre activation.'],
  ['Avec mes propres clés IA, suis-je facturé en crédits ?', 'Non. À partir de l’offre Pro, les appels faits avec vos propres clés ne débitent aucun crédit : seul le quota de missions s’applique.'],
  ['Puis-je résilier à tout moment ?', 'Oui, en deux clics depuis l’onglet Abonnement. L’accès reste actif jusqu’à la fin de la période payée. Nous vous demandons un motif, facultatif, pour nous améliorer.'],
  ['Les prix incluent-ils la TVA ?', 'Les prix affichés sont TTC pour les particuliers en France. Les professionnels de l’UE disposant d’un numéro de TVA valide peuvent le saisir au paiement ; la TVA est calculée automatiquement selon le pays.'],
  ...(!VIDEO_ENABLED ? [] : [['Comment fonctionne l’option Vidéo IA ?', `C’est un supplément facultatif de ${formatEuros(VIDEO_ADDON.priceMonthCents)}/mois ou ${formatEuros(VIDEO_ADDON.priceYearCents)}/an, disponible sur les offres payantes. Il active l’agent Vidéo IA : vous décrivez la vidéo voulue, l’agent rédige un prompt optimisé puis génère le clip (5 ou 10 secondes). Chaque vidéo livrée débite ${VIDEO_ADDON.creditsPerSecond} crédits par seconde ; une génération qui échoue n’est jamais débitée. Vous l’activez ou la retirez à tout moment depuis l’onglet Abonnement.`] as [string, string]]),
  ['Les crédits achetés expirent-ils ?', 'Les crédits des packs n’expirent pas tant que le compte est actif. Les crédits inclus dans l’abonnement sont renouvelés chaque mois et ne sont pas reportés.'],
]

export default function PricingPage() {
  return (
    <div className="min-h-screen bg-background">
      <PublicHeader />
      <main id="contenu" tabIndex={-1} className="outline-none">

      <section className="mx-auto max-w-7xl px-4 py-16">
        <h1 className="font-display text-center text-3xl sm:text-4xl font-bold tracking-tight">Des tarifs clairs, sans surprise</h1>
        <p className="mx-auto mt-3 max-w-2xl text-center text-muted-foreground">Commencez gratuitement. Passez à l’offre supérieure quand vos agents vous font gagner du temps. Sans engagement, résiliable à tout moment.</p>
        <h2 className="sr-only">Nos offres</h2>
        <div className="mt-10"><PricingTable /></div>
      </section>

      <section className="mx-auto max-w-7xl px-4 pb-16">
        <h2 className="font-display text-2xl font-bold">Comparatif détaillé</h2>
        <div role="region" aria-label="Comparatif détaillé des offres" tabIndex={0} className="relative mt-6 overflow-x-auto rounded-xl border border-border/50 bg-card">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-b border-border/50"><th className="px-4 py-3 text-left font-medium text-muted-foreground">Fonctionnalité</th>{COLS.map((c) => <th key={c} className="px-4 py-3 text-center font-semibold">{PLANS[c].name}</th>)}</tr></thead>
            <tbody>{ROWS.map(([label, f]) => (
              <tr key={label} className="border-b border-border/30 last:border-0"><td className="px-4 py-3 text-muted-foreground">{label}</td>{COLS.map((c) => <td key={c} className="px-4 py-3 text-center">{f(c)}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">Siège supplémentaire Business : {formatEuros(PLANS.business.extraSeatMonthCents ?? 0)}/mois ou {formatEuros(PLANS.business.extraSeatYearCents ?? 0)}/an. Enterprise : volumes indicatifs, ajustés par contrat.</p>
      </section>

      {VIDEO_ENABLED && <section className="mx-auto max-w-7xl px-4 pb-16">
        <div className="rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/10 via-card to-card p-6 sm:p-8 shadow-lg">
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full bg-primary/15 px-3 py-1 text-xs font-medium text-primary"><Clapperboard className="h-3.5 w-3.5" /> Option facultative</div>
              <h2 className="mt-3 font-display text-2xl font-bold">Option {VIDEO_ADDON.name}</h2>
              <p className="mt-2 text-sm text-muted-foreground">Ajoutez la génération de vidéos à votre offre payante, uniquement si vous en avez besoin.</p>
              <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                {VIDEO_ADDON.highlights.map((h) => <li key={h} className="flex items-start gap-2 text-sm"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{h}</li>)}
              </ul>
            </div>
            <div className="shrink-0 rounded-xl border border-border/50 bg-background/60 p-5 text-center md:min-w-[220px]">
              <p className="font-display text-3xl font-bold">{formatEuros(VIDEO_ADDON.priceMonthCents)}<span className="text-base font-normal text-muted-foreground">/mois</span></p>
              <p className="mt-1 text-sm text-muted-foreground">ou {formatEuros(VIDEO_ADDON.priceYearCents)}/an</p>
              <p className="mt-3 text-xs text-muted-foreground">Starter, Pro, Business et Enterprise</p>
            </div>
          </div>
        </div>
      </section>}

      <section className="mx-auto max-w-7xl px-4 pb-16">
        <h2 className="font-display text-2xl font-bold">Packs de crédits et dépassement</h2>
        <p className="mt-2 text-sm text-muted-foreground">Paiement unique, disponible sur toutes les offres, y compris Free. Les crédits achetés sont utilisés après les crédits inclus.</p>
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {CREDIT_PACKS.map((p) => (
            <div key={p.id} className="rounded-xl border border-border/50 bg-card p-5"><p className="font-semibold">{p.label}</p><p className="mt-1 font-display text-2xl font-bold">{formatEuros(p.priceCents)}</p></div>
          ))}
        </div>
        <p className="mt-4 text-sm text-muted-foreground">Dépassement (offres payantes, désactivé par défaut) : {String(OVERAGE_MILLICENTS_PER_CREDIT / 1000).replace('.', ',')} centime par crédit, dans la limite du plafond mensuel que vous choisissez, facturé sur la facture suivante.</p>
      </section>

      <section className="mx-auto max-w-3xl px-4 pb-20">
        <h2 className="font-display text-2xl font-bold">Questions fréquentes</h2>
        <div className="mt-6 space-y-3">
          {FAQ.map(([q, a]) => (
            <details key={q} className="rounded-xl border border-border/50 bg-card p-5"><summary className="cursor-pointer font-medium">{q}</summary><p className="mt-3 text-sm text-muted-foreground">{a}</p></details>
          ))}
        </div>
      </section>
      </main>
      <PublicFooter />
    </div>
  )
}
