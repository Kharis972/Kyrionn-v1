import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { getBillingState, recordUsage } from '@/lib/billing/usage'
import type { ProviderCfg } from '@/lib/llm'
import { agentAllowed } from '@/lib/billing/plans'
import { AGENT_TOOL, availability, toolsConfig, TOOL_GROUPS, type Role } from './config'
import { makeDelegate } from './agents-mode'
import { workspaceDir } from './workspace-fs'
import { runToolLoop, type CallModel, type ChatMsg, type LoopEvent, type LoopState } from './loop'
import { stopMany } from './processes'
import { redact, redactArgs, maskValues } from './redact'
import { loadVercelContext } from '@/lib/vercel'
import { loadSecrets } from '@/lib/project-secrets'
import type { ToolContext } from './registry'
import { groupOf } from './config'
import { loadGitContext } from '@/lib/github'
import type { GitContext } from './git-tools'
import { finishRun, registerRun } from './runs'
import { IMAGE_MODEL, platformImage } from './studio'

/** Longueur maximale d'un message d'historique renvoyé au modèle (le message complet reste en base). */
const HISTORY_MAX = 20_000
/** Délai minimal d'un appel au modèle en mode outils. */
const TOOL_CALL_MIN_TIMEOUT_MS = 240_000
const clip = (t: string) => (t.length > HISTORY_MAX ? `${t.slice(0, HISTORY_MAX)}\n… [message tronqué dans l'historique : ${t.length} caractères]` : t)

/** Outils effectivement actifs : demandés par l'utilisateur ∩ disponibles pour son rôle et sur ce serveur. */
export function resolveEnabledTools(role: Role, requested: unknown) {
  const groups = availability(role)
  const req = new Set(Array.isArray(requested) ? requested.filter((x): x is string => typeof x === 'string') : [])
  const enabled = new Set<string>()
  for (const g of groups) if (g.available) for (const t of TOOL_GROUPS[g.group]) if (req.has(t) || req.has(g.group)) enabled.add(t)
  if (req.has(AGENT_TOOL) && toolsConfig().enabled) enabled.add(AGENT_TOOL)
  return { groups, enabled }
}

/**
 * Dossier de travail, uniquement si un outil local (fichiers, terminal, Git, déploiement) est actif.
 * Le Web et la délégation aux agents n'en ont pas besoin. Un dossier impossible à créer ne fait
 * jamais échouer la demande : les outils locaux renvoient alors « Espace de travail indisponible ».
 */
export function workspaceForTools(workspaceId: string, enabled: Set<string>) {
  const local = [...enabled].some((t) => { const g = groupOf(t); return g !== null && g !== 'web' })
  if (!local) return null
  try { return workspaceDir(workspaceId) } catch (e) {
    console.error('[outils] espace de travail indisponible :', e instanceof Error ? e.message : e)
    return null
  }
}

/** Appel non diffusé du modèle avec déclaration d'outils (format OpenAI tools / tool_calls), avec repli entre fournisseurs. */
export function makeCallModel(chain: ProviderCfg[], meta: { workspaceId: string; userId: string; conversationId: string; signal: AbortSignal }): CallModel {
  return async (messages, tools) => {
    const errors: string[] = []
    for (const p of chain) {
      for (let attempt = 0; attempt <= p.maxRetries; attempt++) {
        if (meta.signal.aborted) throw new Error('Annulé')
        const ctrl = new AbortController()
        const onAbort = () => ctrl.abort()
        meta.signal.addEventListener('abort', onAbort)
        // Une réponse longue (8000 jetons, code complet) dépasse souvent 60 s : délai minimal de 4 min en mode outils
        const timer = setTimeout(() => ctrl.abort(), Math.max(p.timeout, TOOL_CALL_MIN_TIMEOUT_MS))
        try {
          const res = await fetch(`${p.baseUrl}/chat/completions`, {
            method: 'POST', signal: ctrl.signal,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.apiKey}` },
            body: JSON.stringify({ model: p.model, messages, max_tokens: 8000, temperature: 0.2, ...(tools ? { tools, tool_choice: 'auto' } : {}) }),
          })
          if (!res.ok) {
            errors.push(`${p.name}: HTTP ${res.status}`)
            if (res.status !== 429 && res.status < 500) break
            await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)))
            continue
          }
          const data = await res.json()
          const msg = data?.choices?.[0]?.message ?? {}
          const toolCalls = (msg.tool_calls ?? []).filter((c: any) => c?.function?.name).map((c: any, i: number) => ({ id: String(c.id ?? `call_${Date.now()}_${i}`), name: String(c.function.name), arguments: String(c.function.arguments ?? '{}') }))
          const content = typeof msg.content === 'string' ? msg.content : ''
          const tokens = data?.usage?.total_tokens ?? Math.ceil((JSON.stringify(messages).length + content.length) / 4)
          await recordUsage(meta.workspaceId, { kind: 'chat', refId: meta.conversationId, userId: meta.userId, provider: p.name, model: p.model, tokens, platformKey: p.platformKey })
          return { content, toolCalls }
        } catch (e) {
          if (meta.signal.aborted) throw new Error('Annulé')
          const timedOut = (e as Error).name === 'AbortError'
          errors.push(`${p.name}: ${timedOut ? 'délai dépassé' : (e as Error).message}`)
          // Le fournisseur facture la génération même si on abandonne l'attente : ne pas relancer la même demande
          if (timedOut) break
        } finally {
          clearTimeout(timer)
          meta.signal.removeEventListener('abort', onAbort)
        }
      }
    }
    throw new Error(`Le fournisseur IA ne répond pas (${errors.join(' ; ')})`)
  }
}

/** Réduit les résultats envoyés à l'interface (les sorties complètes restent bornées côté outil). */
function forUi(e: LoopEvent): LoopEvent {
  if (e.type !== 'tool_result') return e
  const result: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(e.result)) result[k] = typeof v === 'string' && v.length > 20_000 ? v.slice(0, 20_000) + '…' : v
  return { ...e, result }
}

export interface RunOptions {
  req: Request; userId: string; workspaceId: string; conversationId: string; chain: ProviderCfg[]
  enabled: Set<string>; wsDir: string | null; state: LoopState; decisions?: Record<string, boolean>
  sessionInfo: Record<string, unknown>
  github?: GitContext
}

/** Exécute la boucle et diffuse les événements (SSE). Le texte final reste au format delta compatible avec le client existant. */
export function streamToolRun(o: RunOptions): Response {
  const encoder = new TextEncoder()
  // L'exécution survit à une coupure réseau (proxy, mise en veille) : le résultat est enregistré en base et
  // récupéré par l'interface. Seule l'annulation explicite (/api/assistant/cancel) l'interrompt.
  const ctrl = new AbortController()
  registerRun(o.conversationId, o.userId, ctrl)
  const ctx: ToolContext = { workspaceId: o.workspaceId, userId: o.userId, conversationId: o.conversationId, wsDir: o.wsDir, enabled: o.enabled, signal: ctrl.signal, startedProcesses: [], github: o.github,
    // Studio : images réelles via le moteur de la plateforme (clé serveur), facturées comme une consommation IA de l'espace
    imageGen: platformImage,
    onImageUsage: (tokens) => recordUsage(o.workspaceId, { kind: 'chat', refId: o.conversationId, userId: o.userId, provider: 'Abacus RouteLLM', model: IMAGE_MODEL, tokens, platformKey: true }).then(() => undefined),
  }
  const stream = new ReadableStream({
    async start(controller) {
      let closed = false
      const send = (obj: unknown) => { if (!closed) try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`)) } catch { closed = true } }
      // Battement de cœur : évite la coupure par les proxys pendant les longs appels au modèle
      const heartbeat = setInterval(() => { if (!closed) try { controller.enqueue(encoder.encode(': ping\n\n')) } catch { closed = true } }, 15_000)
      o.req.signal.addEventListener('abort', () => { closed = true })
      const agentTrace: string[] = []
      const mask = <T,>(v: T): T => (ctx.deploy ? maskValues(v, Object.values(ctx.deploy.secrets)) : v)
      const emit = (e: LoopEvent) => {
        e = mask(e)
        if (e.type === 'tool_result' && e.agent) agentTrace.push(`[${e.agent}] ${e.ok ? '✅' : '⚠️'} ${e.summary}`)
        if (e.type === 'text') send({ choices: [{ delta: { content: e.content } }] })
        else send({ kyrionn: forUi(e) })
      }
      send({ kyrionn: { type: 'session', ...o.sessionInfo } })
      let finalText = ''
      let trace: string[] = o.state.trace
      let status = 'error'
      try {
        if (!ctx.github && [...o.enabled].some((t) => groupOf(t) === 'git')) ctx.github = await loadGitContext(o.workspaceId, o.userId)
        if (!ctx.deploy && [...o.enabled].some((t) => groupOf(t) === 'deploiement')) {
          const [vercel, secrets] = await Promise.all([loadVercelContext(o.workspaceId), loadSecrets(o.workspaceId)])
          ctx.deploy = { vercel, secrets }
        }
        const callModel = makeCallModel(o.chain, { workspaceId: o.workspaceId, userId: o.userId, conversationId: o.conversationId, signal: ctrl.signal })
        const onToolDone = (name: string, args: Record<string, unknown>, outcome: { ok: boolean; summary: string; result: Record<string, unknown> }, meta: { confirmed: boolean; refused: boolean; durationMs: number }) => audit(o.userId, `outil.${name}`, o.workspaceId, {
          conversationId: o.conversationId, args: redactArgs(name === AGENT_TOOL ? { agent: args.agent, tache: String(args.tache ?? '').slice(0, 300) } : args), ok: outcome.ok, resume: redact(outcome.summary, 300),
          code_retour: (outcome.result as any).code_retour ?? null, confirme: meta.confirmed, refuse: meta.refused, duree_ms: meta.durationMs,
        })
        // Mode agents : l'orchestrateur délègue à de vrais sous-agents (sous-boucles d'outils) dans le même espace
        const agentMode = o.enabled.has(AGENT_TOOL)
        const cfg = toolsConfig()
        if (agentMode) {
          let planPromise: ReturnType<typeof getBillingState> | null = null
          ctx.delegate = makeDelegate({
            ctx, callModel, emit, onToolDone,
            isAllowed: async (slug) => { planPromise ??= getBillingState(o.workspaceId); return agentAllowed((await planPromise).plan, slug) },
            budget: { used: 0, max: cfg.agentTotalSteps }, subMaxSteps: cfg.agentSubSteps, deadline: o.state.startedAt + cfg.agentMaxMs,
          })
        }
        const result = await runToolLoop(o.state, ctx, {
          callModel, emit, onToolDone,
          ...(agentMode ? { maxSteps: cfg.agentMaxSteps, maxMs: cfg.agentMaxMs } : {}),
        }, o.decisions ?? {}, { userId: o.userId, workspaceId: o.workspaceId, conversationId: o.conversationId, enabled: [...o.enabled] })
        status = result.status
        trace = result.state.trace
        if (result.status === 'done' || result.status === 'limit') finalText = result.final
        if (result.status === 'cancelled') finalText = '_(Exécution annulée par l\'utilisateur.)_'
      } catch (e) {
        stopMany(ctx.startedProcesses) // nettoyage des serveurs lancés pendant une exécution en erreur
        const msg = ctrl.signal.aborted ? 'Exécution annulée.' : (e as Error).message
        send({ kyrionn: { type: 'error', message: msg } })
        finalText = `⚠️ ${msg}`
        if (ctrl.signal.aborted) status = 'cancelled'
      }
      if (status !== 'paused') {
        let content = trace.length ? `${finalText}\n\n---\n**Actions exécutées (${trace.length})**\n${trace.map((t) => `- ${t}`).join('\n')}` : finalText
        if (agentTrace.length) content += `\n\n**Actions des agents (${agentTrace.length})**\n${agentTrace.map((t) => `- ${t}`).join('\n')}`
        try { await prisma.message.create({ data: { conversationId: o.conversationId, role: 'assistant', content: redact(mask(content), 60_000) } }) } catch { /* ignore */ }
      }
      clearInterval(heartbeat)
      finishRun(o.conversationId, ctrl)
      send({ kyrionn: { type: 'done', status } })
      if (!closed) { closed = true; try { controller.close() } catch { /* ignore */ } }
    },
    cancel() { /* coupure côté client : l'exécution continue et sera enregistrée */ },
  })
  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Conversation-Id': o.conversationId } })
}

export function sessionInfo(groups: ReturnType<typeof availability>, enabled: Set<string>, wsDir: string | null) {
  const cfg = toolsConfig()
  return {
    groups, outils: [...enabled], espace: wsDir, mode_agents: enabled.has(AGENT_TOOL),
    isolation: cfg.sandboxUser ? `utilisateur non privilégié « ${cfg.sandboxUser} », environnement vide` : 'utilisateur de l\'application, environnement vide (isolation faible)',
    limites: { actions: cfg.maxSteps, duree_min: Math.round(cfg.maxLoopMs / 60000), delai_commande_s: cfg.cmdDefaultTimeoutMs / 1000 },
  }
}

export function baseMessages(system: string, history: { role: string; content: string }[], user: string): ChatMsg[] {
  return [
    { role: 'system', content: system },
    ...history.filter((m) => m.content && (m.role === 'user' || m.role === 'assistant')).map((m) => ({ role: m.role as 'user' | 'assistant', content: clip(m.content) })),
    { role: 'user', content: user },
  ]
}
