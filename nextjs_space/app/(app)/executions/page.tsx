import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import Link from 'next/link'
import { Cpu } from 'lucide-react'

export default async function ExecutionsPage() {
  const session = await auth()
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session?.user?.id ?? '' } })
  const executions = await prisma.agentExecution.findMany({
    where: { workspaceId: member?.workspaceId ?? '' },
    orderBy: { createdAt: 'desc' },
    take: 50,
  })

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto">
      <div className="mb-8">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">Exécutions multi-agents</h1>
        <p className="mt-1 text-muted-foreground">Historique de toutes les missions orchestrées.</p>
      </div>
      {(executions ?? []).length === 0 ? (
        <div className="rounded-xl border border-border/50 bg-card p-12 text-center">
          <Cpu className="mx-auto h-12 w-12 text-muted-foreground/30" />
          <p className="mt-4 text-muted-foreground">Aucune exécution pour le moment.</p>
          <Link href="/assistant" className="mt-4 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90">Lancer une conversation</Link>
        </div>
      ) : (
        <div className="space-y-2">
          {executions.map((ex: any) => (
            <Link key={ex.id} href={`/executions/${ex.id}`} className="flex items-center justify-between gap-3 rounded-lg border border-border/50 bg-card px-4 sm:px-5 py-4 [&>*:first-child]:min-w-0 [&>*:last-child]:shrink-0 hover:border-primary/30 transition-colors">
              <div>
                <div className="font-medium">{ex?.title ?? 'Sans titre'}</div>
                <div className="text-sm text-muted-foreground mt-0.5">{ex?.query?.slice(0, 80) ?? ''}</div>
              </div>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${ex.status === 'completed' ? 'bg-emerald-500/10 text-emerald-500' : ex.status === 'running' ? 'bg-blue-500/10 text-blue-500' : ex.status === 'failed' ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground'}`}>
                {ex.status === 'completed' ? 'Terminé' : ex.status === 'running' ? 'En cours' : ex.status === 'failed' ? 'Échoué' : 'En attente'}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
