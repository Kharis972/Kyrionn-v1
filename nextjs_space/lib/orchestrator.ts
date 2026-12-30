import { z } from 'zod'
import { prisma } from '@/lib/db'
import { callLlm, extractJson } from '@/lib/llm'
import { AGENT_PROMPTS, SPECIALIST_SLUGS, HONESTY_RULES } from '@/lib/agents'
import { log } from '@/lib/logger'
import { assertCanConsume, getBillingState } from '@/lib/billing/usage'
import { agentAllowed } from '@/lib/billing/plans'

const PlanSchema = z.object({
  mode: z.enum(['single', 'multi']),
  title: z.string().min(1).max(120),
  tasks: z.array(z.object({
    id: z.string().min(1),
    agent: z.string(),
    instruction: z.string().min(1),
    dependsOn: z.array(z.string()).default([]),
  })).min(1).max(6),
})
export type Plan = z.infer<typeof PlanSchema>

const QaSchema = z.object({
  verdict: z.enum(['valide', 'valide_avec_reserves', 'corrections_requises', 'echec']),
  verified: z.array(z.string()).default([]),
  deductions: z.array(z.string()).default([]),
  hypotheses: z.array(z.string()).default([]),
  unverified: z.array(z.string()).default([]),
  issues: z.array(z.string()).default([]),
  corrections: z.array(z.object({ taskId: z.string(), request: z.string() })).default([]),
  synthesis: z.string().min(1),
})
export type QaReport = z.infer<typeof QaSchema>

/** Valide le plan : agents connus, dépendances existantes, pas de cycle. */
export function validatePlan(raw: unknown, allowed: string[] = SPECIALIST_SLUGS): Plan {
  const plan = PlanSchema.parse(raw)
  const ids = new Set(plan.tasks.map((t) => t.id))
  for (const t of plan.tasks) {
    if (!allowed.includes(t.agent)) throw new Error(`Agent inconnu ou non inclus dans l'offre : ${t.agent}`)
    t.dependsOn = t.dependsOn.filter((d) => ids.has(d) && d !== t.id)
  }
  topoWaves(plan.tasks)
  if (plan.tasks.length === 1) plan.mode = 'single'
  return plan
}

/** Regroupe les tâches en vagues exécutables en parallèle. Lève une erreur en cas de cycle. */
export function topoWaves<T extends { id: string; dependsOn: string[] }>(tasks: T[]): T[][] {
  const done = new Set<string>()
  const waves: T[][] = []
  let remaining = [...tasks]
  while (remaining.length) {
    const ready = remaining.filter((t) => t.dependsOn.every((d) => done.has(d)))
    if (!ready.length) throw new Error('Dépendances circulaires dans le plan')
    waves.push(ready)
    ready.forEach((t) => done.add(t.id))
    remaining = remaining.filter((t) => !done.has(t.id))
  }
  return waves
}

async function planMission(workspaceId: string, query: string, allowed: string[], executionId: string): Promise<{ plan: Plan; tokens: number }> {
  const sys = `${AGENT_PROMPTS.orchestrator}
Spécialistes disponibles (slug : rôle) :
${allowed.map((s) => `- ${s} : ${AGENT_PROMPTS[s]}`).join('\n')}
Réponds UNIQUEMENT en JSON : {"mode":"single"|"multi","title":"titre court","tasks":[{"id":"t1","agent":"slug","instruction":"consigne précise","dependsOn":["id"]}]}
Utilise "single" avec une seule tâche pour une question simple. N'utilise que les spécialistes nécessaires (6 tâches max).
Mets en dépendance une tâche qui a besoin du résultat d'une autre ; les tâches indépendantes s'exécuteront en parallèle.`
  let lastErr: unknown
  let tokens = 0
  for (let i = 0; i < 2; i++) {
    const r = await callLlm(workspaceId, [{ role: 'system', content: sys }, { role: 'user', content: query }], { json: true, maxTokens: 1200, usage: { kind: 'mission', refId: executionId, agentSlug: 'orchestrator' } })
    tokens += r.tokens
    try { return { plan: validatePlan(extractJson(r.content), allowed), tokens } } catch (e) { lastErr = e }
  }
  throw new Error(`Plan invalide produit par l'orchestrateur : ${(lastErr as Error)?.message}`)
}

interface StepOutput { taskId: string; agent: string; output: string }

async function runTask(executionId: string, workspaceId: string, query: string, task: Plan['tasks'][number], order: number, context: StepOutput[], feedback?: string) {
  const agent = await prisma.agent.findFirst({ where: { workspaceId, slug: task.agent } })
  if (!agent) throw new Error(`Agent ${task.agent} absent de l'espace`)
  const input = [
    `Mission globale : ${query}`,
    `Ta tâche (${task.id}) : ${task.instruction}`,
    context.length ? `Résultats des tâches dont tu dépends :\n${context.map((c) => `### ${c.taskId} (${c.agent})\n${c.output}`).join('\n\n')}` : '',
    feedback ? `Correction demandée par le QA : ${feedback}` : '',
  ].filter(Boolean).join('\n\n')
  const step = await prisma.executionStep.create({
    data: { executionId, agentId: agent.id, order, input: input.slice(0, 20000), status: 'running' },
  })
  const t0 = Date.now()
  try {
    await assertCanConsume(workspaceId)
    const r = await callLlm(workspaceId, [
      { role: 'system', content: `${agent.systemPrompt || AGENT_PROMPTS[task.agent]}\n${HONESTY_RULES}` },
      { role: 'user', content: input },
    ], { usage: { kind: 'mission', refId: executionId, agentSlug: task.agent } })
    await prisma.executionStep.update({ where: { id: step.id }, data: { status: 'completed', output: r.content, tokenCount: r.tokens, duration: Date.now() - t0 } })
    return { output: { taskId: task.id, agent: task.agent, output: r.content }, tokens: r.tokens }
  } catch (e) {
    await prisma.executionStep.update({ where: { id: step.id }, data: { status: 'failed', error: (e as Error).message, duration: Date.now() - t0 } })
    throw e
  }
}

async function runQa(executionId: string, workspaceId: string, query: string, outputs: StepOutput[], failures: string[], order: number): Promise<{ report: QaReport; tokens: number }> {
  const qa = await prisma.agent.findFirst({ where: { workspaceId, slug: 'qa-debug' } })
  const input = `Demande initiale : ${query}\n\nRésultats des spécialistes :\n${outputs.map((o) => `### ${o.taskId} (${o.agent})\n${o.output}`).join('\n\n')}${failures.length ? `\n\nÉchecs : ${failures.join(' ; ')}` : ''}`
  const sys = `${AGENT_PROMPTS['qa-debug']}
Aucun agent n'a exécuté de code ni de test : ne classe JAMAIS une affirmation comme vérifiée par un test.
"verified" ne contient que ce qui découle directement de la demande ou d'un fait cohérent entre agents.
Réponds UNIQUEMENT en JSON : {"verdict":"valide|valide_avec_reserves|corrections_requises|echec","verified":[],"deductions":[],"hypotheses":[],"unverified":[],"issues":["erreurs ou contradictions"],"corrections":[{"taskId":"t1","request":"..."}],"synthesis":"réponse finale complète en markdown pour l'utilisateur"}`
  const step = qa ? await prisma.executionStep.create({ data: { executionId, agentId: qa.id, order, input: input.slice(0, 20000), status: 'running' } }) : null
  const t0 = Date.now()
  try {
    const r = await callLlm(workspaceId, [{ role: 'system', content: sys }, { role: 'user', content: input }], { json: true, maxTokens: 4000, usage: { kind: 'mission', refId: executionId, agentSlug: 'qa-debug' } })
    const report = QaSchema.parse(extractJson(r.content))
    if (step) await prisma.executionStep.update({ where: { id: step.id }, data: { status: 'completed', output: `Verdict : ${report.verdict}\n${report.issues.join('\n')}`, tokenCount: r.tokens, duration: Date.now() - t0 } })
    return { report, tokens: r.tokens }
  } catch (e) {
    if (step) await prisma.executionStep.update({ where: { id: step.id }, data: { status: 'failed', error: (e as Error).message, duration: Date.now() - t0 } })
    throw e
  }
}

export function formatQaReport(r: QaReport): string {
  const sec = (t: string, items: string[]) => (items.length ? `## ${t}\n${items.map((i) => `- ${i}`).join('\n')}\n` : '')
  return [`**Verdict : ${r.verdict.replace(/_/g, ' ')}**\n`, sec('Faits vérifiés', r.verified), sec('Déductions', r.deductions), sec('Hypothèses', r.hypotheses), sec('Éléments non vérifiés', r.unverified), sec('Erreurs, contradictions et blocages', r.issues)].join('\n')
}

/** Exécute une mission complète. Toute la progression est persistée (lue par le flux temps réel). */
export async function runMission(executionId: string): Promise<void> {
  const ex = await prisma.agentExecution.findUnique({ where: { id: executionId } })
  if (!ex || ex.status !== 'pending') return
  const { workspaceId, query } = ex
  let tokens = 0
  let order = 0
  await prisma.agentExecution.update({ where: { id: executionId }, data: { status: 'running', startedAt: new Date() } })
  log('info', 'mission.start', { executionId })
  try {
    const orch = await prisma.agent.findFirst({ where: { workspaceId, slug: 'orchestrator' } })
    const planStep = orch ? await prisma.executionStep.create({ data: { executionId, agentId: orch.id, order: order++, input: query, status: 'running' } }) : null
    const t0 = Date.now()
    const { plan: offer } = await getBillingState(workspaceId)
    const allowed = SPECIALIST_SLUGS.filter((s) => agentAllowed(offer, s))
    const { plan, tokens: pt } = await planMission(workspaceId, query, allowed, executionId)
    tokens += pt
    if (planStep) await prisma.executionStep.update({ where: { id: planStep.id }, data: { status: 'completed', duration: Date.now() - t0, tokenCount: pt, output: `Mode : ${plan.mode === 'multi' ? 'multi-agents' : 'agent unique'}\n${plan.tasks.map((t) => `- ${t.id} → ${t.agent}${t.dependsOn.length ? ` (après ${t.dependsOn.join(', ')})` : ''} : ${t.instruction}`).join('\n')}` } })
    await prisma.agentExecution.update({ where: { id: executionId }, data: { title: plan.title, agentIds: plan.tasks.map((t) => t.agent) } })

    const outputs = new Map<string, StepOutput>()
    const failures: string[] = []
    for (const wave of topoWaves(plan.tasks)) {
      const results = await Promise.allSettled(wave.map((task) => {
        const deps = task.dependsOn.map((d) => outputs.get(d)).filter((x): x is StepOutput => !!x)
        if (deps.length < task.dependsOn.length) return Promise.reject(new Error(`${task.id} ignorée : une dépendance a échoué`))
        return runTask(executionId, workspaceId, query, task, order++, deps)
      }))
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') { outputs.set(wave[i].id, r.value.output); tokens += r.value.tokens }
        else failures.push(`${wave[i].id} (${wave[i].agent}) : ${(r.reason as Error).message}`)
      })
    }
    if (!outputs.size) throw new Error(`Aucune tâche n'a abouti — ${failures.join(' ; ')}`)

    let result: string
    let qaReport: string | null = null
    if (plan.mode === 'multi') {
      let { report, tokens: qt } = await runQa(executionId, workspaceId, query, [...outputs.values()], failures, order++)
      tokens += qt
      const fixable = report.corrections.filter((c) => outputs.has(c.taskId)).slice(0, 3)
      if (report.verdict === 'corrections_requises' && fixable.length) {
        for (const c of fixable) {
          const task = plan.tasks.find((t) => t.id === c.taskId)!
          const deps = task.dependsOn.map((d) => outputs.get(d)).filter((x): x is StepOutput => !!x)
          try {
            const r = await runTask(executionId, workspaceId, query, task, order++, deps, c.request)
            outputs.set(task.id, r.output); tokens += r.tokens
          } catch (e) { failures.push(`Correction ${task.id} : ${(e as Error).message}`) }
        }
        ;({ report, tokens: qt } = await runQa(executionId, workspaceId, query, [...outputs.values()], failures, order++))
        tokens += qt
      }
      result = report.synthesis
      qaReport = formatQaReport(report)
    } else {
      result = [...outputs.values()][0].output
    }
    const status = failures.length ? 'completed_with_errors' : 'completed'
    await prisma.agentExecution.update({ where: { id: executionId }, data: { status, result, qaReport, totalTokens: tokens, completedAt: new Date() } })
    log('info', 'mission.done', { executionId, status, tokens })
  } catch (e) {
    const msg = (e as Error).message
    await prisma.agentExecution.update({ where: { id: executionId }, data: { status: 'failed', result: `Échec de la mission : ${msg}`, totalTokens: tokens, completedAt: new Date() } })
    log('error', 'mission.failed', { executionId, error: msg })
  }
}
