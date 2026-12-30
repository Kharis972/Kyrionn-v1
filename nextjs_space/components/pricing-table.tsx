'use client'
import { useState } from 'react'
import Link from 'next/link'
import { Check } from 'lucide-react'
import { PLANS, formatEuros, type Interval, type PlanId } from '@/lib/billing/plans'

const ORDER: PlanId[] = ['free', 'starter', 'pro', 'business', 'enterprise']

export function PricingTable() {
  const [interval, setInterval] = useState<Interval>('month')
  return (
    <div>
      <div className="flex flex-wrap items-center justify-center gap-3 text-center">
        <div role="group" aria-label="Période de facturation" className="inline-flex rounded-lg border border-border/60 bg-card p-1">
          {(['month', 'year'] as Interval[]).map((i) => (
            <button key={i} type="button" aria-pressed={interval === i} onClick={() => setInterval(i)} className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${interval === i ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              {i === 'month' ? 'Mensuel' : 'Annuel'}
            </button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">Annuel : −20 % par rapport au mensuel</span>
      </div>
      <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {ORDER.map((id) => {
          const p = PLANS[id]
          const popular = id === 'pro'
          const price = id === 'enterprise' ? 'Sur devis' : interval === 'month' ? formatEuros(p.priceMonthCents ?? 0) : formatEuros(p.priceYearCents ?? 0)
          const unit = id === 'enterprise' || id === 'free' ? '' : interval === 'month' ? '/mois TTC' : '/an TTC'
          const monthEq = interval === 'year' && p.priceYearCents ? `soit ${formatEuros(Math.floor(p.priceYearCents / 12))}/mois` : null
          const href = id === 'enterprise' ? '/contact-enterprise' : `/signup?plan=${id}`
          return (
            <div key={id} className={`flex flex-col rounded-xl border p-6 ${popular ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'border-border/50 bg-card'}`}>
              {popular && <span className="mb-3 inline-block w-fit rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">Recommandé</span>}
              <h3 className="font-display text-xl font-bold">{p.name}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{p.tagline}</p>
              <div className="mt-4"><span className="font-display text-3xl font-bold">{price}</span><span className="text-sm text-muted-foreground"> {unit}</span></div>
              {monthEq && <p className="text-xs text-muted-foreground">{monthEq}</p>}
              <ul className="mt-6 flex-1 space-y-2.5">
                {p.highlights.map((h) => <li key={h} className="flex gap-2 text-sm text-muted-foreground"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{h}</li>)}
              </ul>
              <Link href={href} className={`mt-8 block rounded-lg py-2.5 text-center text-sm font-semibold transition-colors ${popular ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'border border-border hover:bg-accent'}`}>
                {id === 'free' ? 'Commencer gratuitement' : id === 'enterprise' ? 'Nous contacter' : p.trialDays ? `Essai ${p.trialDays} jours` : `Choisir ${p.name}`}
              </Link>
            </div>
          )
        })}
      </div>
    </div>
  )
}
