import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { notFound } from 'next/navigation'
import { ArrowLeft, Bot } from 'lucide-react'
import Link from 'next/link'

export default async function ExecutionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await auth()
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session?.user?.id ?? '' } })
  const execution = await prisma.agentExecution.findFirst({
    where: { id, workspaceId: member?.workspaceId ?? '' },
    include: { steps: { include: { agent: true }, orderBy: { order: 'asc' } } },
  })
  if (!execution) notFound()

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto">
      <Link href="/executions" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-6">
        <ArrowLeft className="h-4 w-4" /> Retour
      </Link>
      <h1 className="font-display text-2xl font-bold mb-2">{execution.title}</h1>
      <p className="text-muted-foreground mb-6">{execution.query}</p>

      <div className="space-y-4">
        {(execution.steps ?? []).map((step: any, i: number) => (
          <div key={step.id} className="rounded-xl border border-border/50 bg-card p-5">
            <div className="flex items-center gap-3 mb-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg text-sm font-bold" style={{ backgroundColor: `${step?.agent?.color ?? '#7C3AED'}15`, color: step?.agent?.color ?? '#7C3AED' }}>
                {i + 1}
              </div>
              <div>
                <div className="font-medium text-sm">{step?.agent?.name ?? 'Agent'}</div>
                <span className={`text-xs ${step.status === 'completed' ? 'text-emerald-500' : step.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}`}>{step.status}</span>
              </div>
              {step.duration ? <span className="ml-auto text-xs text-muted-foreground">{step.duration}ms</span> : null}
            </div>
            {step.output && <div className="rounded-lg bg-muted/50 p-3 text-sm whitespace-pre-wrap">{step.output}</div>}
            {step.error && <div className="mt-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{step.error}</div>}
          </div>
        ))}
      </div>

      {execution.qaReport && (
        <div className="mt-8 rounded-xl border border-primary/30 bg-primary/5 p-5">
          <h2 className="font-semibold mb-3 flex items-center gap-2"><Bot className="h-5 w-5 text-primary" /> Rapport QA</h2>
          <div className="text-sm whitespace-pre-wrap">{execution.qaReport}</div>
        </div>
      )}
    </div>
  )
}
