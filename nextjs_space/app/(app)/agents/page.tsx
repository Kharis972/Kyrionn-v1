import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import Link from 'next/link'
import { Bot } from 'lucide-react'
import { VIDEO_ENABLED } from '@/lib/features'

export default async function AgentsPage() {
  const session = await auth()
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session?.user?.id ?? '' } })
  const agents = await prisma.agent.findMany({ where: { workspaceId: member?.workspaceId ?? '', ...(VIDEO_ENABLED ? {} : { slug: { not: 'video' } }) }, orderBy: { name: 'asc' } })

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto">
      <div className="mb-8">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">Centre des agents</h1>
        <p className="mt-1 text-muted-foreground">{VIDEO_ENABLED ? '21 agents spécialisés à votre disposition, dont l’agent Vidéo IA (option).' : '20 agents spécialisés à votre disposition, dont les 15 rôles du studio de production.'}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {(agents ?? []).map((agent: any) => (
          <Link key={agent.id} href={`/agents/${agent.id}`} className="group rounded-xl border border-border/50 bg-card p-5 transition-all hover:border-primary/30 hover:shadow-lg">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg" style={{ backgroundColor: `${agent?.color ?? '#7C3AED'}15` }}>
                <Bot className="h-5 w-5" style={{ color: agent?.color ?? '#7C3AED' }} />
              </div>
              <div>
                <h3 className="font-semibold">{agent?.name ?? 'Agent'}</h3>
                <p className="text-xs text-muted-foreground">{agent?.description ?? ''}</p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {(agent?.capabilities ?? []).map((cap: string) => (
                <span key={cap} className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{cap}</span>
              ))}
            </div>
          </Link>
        ))}
      </div>
    </div>
  )
}
