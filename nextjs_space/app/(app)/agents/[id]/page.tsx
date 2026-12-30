import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { notFound } from 'next/navigation'
import { Bot, ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { VIDEO_ENABLED } from '@/lib/features'

export default async function AgentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await auth()
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session?.user?.id ?? '' } })
  const agent = await prisma.agent.findFirst({ where: { id, workspaceId: member?.workspaceId ?? '' } })
  if (!agent || (agent.slug === 'video' && !VIDEO_ENABLED)) notFound()

  const steps = await prisma.executionStep.findMany({ where: { agentId: id }, orderBy: { createdAt: 'desc' }, take: 10 })

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto">
      <Link href="/agents" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors mb-6">
        <ArrowLeft className="h-4 w-4" /> Retour
      </Link>
      <div className="flex items-center gap-4 mb-8">
        <div className="flex h-14 w-14 items-center justify-center rounded-xl" style={{ backgroundColor: `${agent.color}15` }}>
          <Bot className="h-7 w-7" style={{ color: agent.color }} />
        </div>
        <div>
          <h1 className="font-display text-2xl font-bold">{agent.name}</h1>
          <p className="text-muted-foreground">{agent.description}</p>
        </div>
      </div>

      {agent.slug === 'video' && (
        <Link href="/videos" className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm transition-colors hover:bg-rose-500/15">
          <span>Cet agent génère de vraies vidéos à partir de vos demandes dans le <strong>Studio Vidéo IA</strong> (option facultative).</span>
          <span className="shrink-0 font-semibold text-rose-500">Ouvrir le studio →</span>
        </Link>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-xl border border-border/50 bg-card p-5">
          <h2 className="font-semibold mb-3">Compétences</h2>
          <div className="flex flex-wrap gap-2">
            {(agent.capabilities ?? []).map((c: string) => (
              <span key={c} className="rounded-full bg-primary/10 px-3 py-1 text-sm text-primary">{c}</span>
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-border/50 bg-card p-5">
          <h2 className="font-semibold mb-3">Outils</h2>
          <div className="flex flex-wrap gap-2">
            {(agent.tools ?? []).map((t: string) => (
              <span key={t} className="rounded-full bg-muted px-3 py-1 text-sm text-muted-foreground">{t}</span>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-8">
        <h2 className="font-semibold mb-4">Dernières interventions</h2>
        {(steps ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune intervention enregistrée.</p>
        ) : (
          <div className="space-y-2">
            {steps.map((s: any) => (
              <div key={s.id} className="rounded-lg border border-border/50 bg-card p-4">
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${s.status === 'completed' ? 'bg-emerald-500/10 text-emerald-500' : s.status === 'failed' ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground'}`}>{s.status}</span>
                  <span className="text-xs text-muted-foreground">{s.duration ? `${s.duration}ms` : ''}</span>
                </div>
                {s.output && <p className="mt-2 text-sm text-muted-foreground line-clamp-2">{s.output}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
