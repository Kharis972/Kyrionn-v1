export const dynamic = 'force-dynamic'
import { notFound } from 'next/navigation'
import { requireOwner } from '@/lib/owner'
import { PLANS } from '@/lib/billing/plans'
import { GestionClient } from './_components/gestion-client'

export const metadata = { title: 'Administration — KYRIONN', robots: { index: false, follow: false } }

export default async function GestionPage() {
  if (!(await requireOwner())) notFound()
  const plans = Object.entries(PLANS).map(([id, p]) => ({ id, name: p.name }))
  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Administration</h1>
        <p className="mt-1 text-sm text-muted-foreground">Accès réservé au propriétaire. Création, modification et suppression des utilisateurs et des espaces. Chaque action est inscrite dans le journal d&apos;audit.</p>
      </div>
      <GestionClient plans={plans} />
    </div>
  )
}
