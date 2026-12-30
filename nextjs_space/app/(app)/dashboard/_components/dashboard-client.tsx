'use client'
import { MessageSquare, Bot, Cpu, Zap, ArrowRight } from 'lucide-react'
import Link from 'next/link'

interface Props {
  stats: { conversations: number; executions: number; agents: number; automations: number }
  recentExecutions: { id: string; title: string; status: string; createdAt: string }[]
  userName: string
}

export function DashboardClient({ stats, recentExecutions, userName }: Props) {
  const statCards = [
    { label: 'Conversations', value: stats?.conversations ?? 0, icon: MessageSquare, href: '/assistant' },
    { label: 'Exécutions', value: stats?.executions ?? 0, icon: Cpu, href: '/executions' },
    { label: 'Agents', value: stats?.agents ?? 0, icon: Bot, href: '/agents' },
    { label: 'Automatisations', value: stats?.automations ?? 0, icon: Zap, href: '/automations' },
  ]

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto">
      <div className="mb-8">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight break-words">Bonjour, {userName} 👋</h1>
        <p className="mt-1 text-muted-foreground">Voici un aperçu de votre espace de travail.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {statCards.map((s: any) => (
          <Link key={s.label} href={s.href} className="group rounded-xl border border-border/50 bg-card p-5 transition-all hover:border-primary/30 hover:shadow-lg">
            <div className="flex items-center justify-between">
              <div className="rounded-lg bg-primary/10 p-2.5"><s.icon className="h-5 w-5 text-primary" /></div>
              <ArrowRight className="h-4 w-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
            <div className="mt-4 font-display text-3xl font-bold">{s.value}</div>
            <div className="mt-1 text-sm text-muted-foreground">{s.label}</div>
          </Link>
        ))}
      </div>

      <div className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="font-display text-xl font-semibold">Dernières exécutions</h2>
          <Link href="/executions" className="text-sm text-primary hover:underline">Tout voir</Link>
        </div>
        {(recentExecutions ?? []).length === 0 ? (
          <div className="rounded-xl border border-border/50 bg-card p-6 sm:p-8 text-center">
            <Cpu className="mx-auto h-10 w-10 text-muted-foreground/50" />
            <p className="mt-3 text-muted-foreground">Aucune exécution pour le moment.</p>
            <Link href="/assistant" className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors">
              Lancer une conversation <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : (
          <div className="space-y-2">
            {recentExecutions.map((ex: any) => (
              <Link key={ex.id} href={`/executions/${ex.id}`} className="flex items-center justify-between gap-3 rounded-lg border border-border/50 bg-card px-4 py-3 [&>*:first-child]:min-w-0 [&>*:last-child]:shrink-0 hover:border-primary/30 transition-colors">
                <div>
                  <div className="text-sm font-medium">{ex?.title ?? 'Sans titre'}</div>
                  <div className="text-xs text-muted-foreground">{new Date(ex.createdAt).toLocaleDateString('fr-FR')}</div>
                </div>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${ex.status === 'completed' ? 'bg-emerald-500/10 text-emerald-500' : ex.status === 'running' ? 'bg-blue-500/10 text-blue-500' : ex.status === 'failed' ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground'}`}>
                  {ex.status === 'completed' ? 'Terminé' : ex.status === 'running' ? 'En cours' : ex.status === 'failed' ? 'Échoué' : 'En attente'}
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
