import crypto from 'node:crypto'
import { toolsConfig } from './config'
import { confirmationReasons, executeTool, toolSchemas, type ToolContext, type ToolOutcome } from './registry'

export interface ToolCall { id: string; name: string; arguments: string }
export type ChatMsg =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[] }
  | { role: 'tool'; tool_call_id: string; content: string }

export interface ModelReply { content: string; toolCalls: ToolCall[] }
export type CallModel = (messages: ChatMsg[], tools: unknown[] | null) => Promise<ModelReply>

export type LoopEvent =
  | { type: 'tool_start'; callId: string; name: string; args: Record<string, unknown>; agent?: string }
  | { type: 'tool_result'; callId: string; name: string; ok: boolean; summary: string; result: Record<string, unknown>; duration_ms: number; refused?: boolean; agent?: string }
  | { type: 'confirmation'; pendingId: string; callId: string; name: string; args: Record<string, unknown>; reasons: string[] }
  | { type: 'text'; content: string }
  | { type: 'limit'; message: string }

export interface LoopState { messages: ChatMsg[]; pendingCalls: ToolCall[]; steps: number; startedAt: number; trace: string[] }
export interface LoopDeps {
  callModel: CallModel
  emit: (e: LoopEvent) => void
  execute?: (name: string, args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolOutcome>
  onToolDone?: (name: string, args: Record<string, unknown>, outcome: ToolOutcome, meta: { confirmed: boolean; refused: boolean; durationMs: number }) => void | Promise<void>
  maxSteps?: number
  maxMs?: number
  /** Sous-agent : une action sensible est refusée automatiquement (avec ce message) au lieu de suspendre la boucle. */
  autoRefuseSensitive?: string
}
export type LoopResult =
  | { status: 'done' | 'limit'; final: string; state: LoopState }
  | { status: 'paused'; pendingId: string; state: LoopState }
  | { status: 'cancelled'; state: LoopState }

/* ---------- Confirmations en attente (mémoire du serveur, 15 min) ---------- */
export interface PendingRun { id: string; userId: string; workspaceId: string; conversationId: string; enabled: string[]; state: LoopState; createdAt: number }
const g = globalThis as unknown as { __kyPending?: Map<string, PendingRun> }
const pending: Map<string, PendingRun> = (g.__kyPending ??= new Map())
const PENDING_TTL = 15 * 60_000
export function savePending(p: Omit<PendingRun, 'id' | 'createdAt'>, id = `conf_${crypto.randomBytes(8).toString('hex')}`) {
  for (const [k, v] of pending) if (Date.now() - v.createdAt > PENDING_TTL) pending.delete(k)
  pending.set(id, { ...p, id, createdAt: Date.now() })
  return id
}
/** Récupère ET consomme une confirmation (usage unique), uniquement pour son auteur. */
export function takePending(id: string, userId: string): PendingRun | null {
  const p = pending.get(id)
  if (!p || p.userId !== userId || Date.now() - p.createdAt > PENDING_TTL) return null
  pending.delete(id)
  return p
}

const MAX_TOOL_CONTENT = 20_000
function toolMessage(callId: string, payload: unknown): ChatMsg {
  let content = JSON.stringify(payload)
  if (content.length > MAX_TOOL_CONTENT) content = content.slice(0, MAX_TOOL_CONTENT) + '…[tronqué]'
  return { role: 'tool', tool_call_id: callId, content }
}

function parseArgs(raw: string): Record<string, unknown> | null {
  try { const v = JSON.parse(raw || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : null } catch { return null }
}

/**
 * Boucle assistant ↔ outils : le modèle demande des appels, l'application les exécute (si autorisés), renvoie les résultats,
 * et recommence jusqu'à une réponse finale, une limite (actions / durée), une annulation ou une demande de confirmation.
 */
export async function runToolLoop(initial: LoopState, ctx: ToolContext, deps: LoopDeps, decisions: Record<string, boolean> = {}, pendingMeta?: Omit<PendingRun, 'id' | 'createdAt' | 'state'>): Promise<LoopResult> {
  const cfg = toolsConfig()
  const maxSteps = deps.maxSteps ?? cfg.maxSteps
  const maxMs = deps.maxMs ?? cfg.maxLoopMs
  const exec = deps.execute ?? executeTool
  const state: LoopState = { ...initial, messages: [...initial.messages], pendingCalls: [...initial.pendingCalls], trace: [...initial.trace] }
  const tools = toolSchemas(ctx.enabled)
  let limitHit: string | null = null

  const finalize = async (reason: string): Promise<LoopResult> => {
    deps.emit({ type: 'limit', message: reason })
    state.messages.push({ role: 'user', content: `[Système KYRIONN] ${reason} Aucune autre action n'est possible. Résume ce qui a réellement été fait (avec les résultats d'outils obtenus) et ce qu'il reste à faire.` })
    const reply = await deps.callModel(state.messages, null)
    state.messages.push({ role: 'assistant', content: reply.content })
    deps.emit({ type: 'text', content: reply.content })
    return { status: 'limit', final: reply.content, state }
  }

  while (true) {
    while (state.pendingCalls.length) {
      if (ctx.signal.aborted) return { status: 'cancelled', state }
      const call = state.pendingCalls[0]
      const args = parseArgs(call.arguments)
      if (!args) {
        state.pendingCalls.shift()
        state.messages.push(toolMessage(call.id, { erreur: 'Arguments JSON invalides' }))
        continue
      }
      if (limitHit || state.steps >= maxSteps || Date.now() - state.startedAt > maxMs) {
        limitHit ??= state.steps >= maxSteps ? `Limite de ${maxSteps} actions automatiques atteinte.` : `Durée maximale de ${Math.round(maxMs / 60000)} min atteinte.`
        state.pendingCalls.shift()
        state.messages.push(toolMessage(call.id, { erreur: `Non exécuté : ${limitHit}` }))
        continue
      }
      const reasons = confirmationReasons(call.name, args, ctx)
      const decision = decisions[call.id]
      const autoRefused = reasons.length > 0 && decision === undefined && !!deps.autoRefuseSensitive
      if (reasons.length && decision === undefined && !autoRefused) {
        if (!pendingMeta) throw new Error('Confirmation requise sans contexte de reprise')
        const pendingId = savePending({ ...pendingMeta, state })
        deps.emit({ type: 'confirmation', pendingId, callId: call.id, name: call.name, args, reasons })
        return { status: 'paused', pendingId, state }
      }
      state.pendingCalls.shift()
      if (reasons.length && (decision === false || autoRefused)) {
        const outcome: ToolOutcome = autoRefused
          ? { ok: false, result: { refuse: true, erreur: `${deps.autoRefuseSensitive} Raisons : ${reasons.join(' ; ')}` }, summary: `${call.name} : action sensible non exécutée (confirmation requise)` }
          : { ok: false, result: { refuse: true, erreur: 'Action refusée par l\'utilisateur. Ne la relance pas ; propose une alternative.' }, summary: `${call.name} : refusé par l'utilisateur` }
        deps.emit({ type: 'tool_result', callId: call.id, name: call.name, ok: false, summary: outcome.summary, result: outcome.result, duration_ms: 0, refused: true })
        state.messages.push(toolMessage(call.id, outcome.result))
        state.trace.push(outcome.summary)
        await deps.onToolDone?.(call.name, args, outcome, { confirmed: false, refused: true, durationMs: 0 })
        continue
      }
      deps.emit({ type: 'tool_start', callId: call.id, name: call.name, args })
      const t0 = Date.now()
      const outcome = await exec(call.name, args, ctx)
      const durationMs = Date.now() - t0
      state.steps++
      deps.emit({ type: 'tool_result', callId: call.id, name: call.name, ok: outcome.ok, summary: outcome.summary, result: outcome.result, duration_ms: durationMs })
      state.messages.push(toolMessage(call.id, outcome.result))
      state.trace.push(`${outcome.ok ? '✅' : '⚠️'} ${outcome.summary}`)
      await deps.onToolDone?.(call.name, args, outcome, { confirmed: reasons.length > 0, refused: false, durationMs })
      if (ctx.signal.aborted) return { status: 'cancelled', state }
    }
    if (limitHit) return finalize(limitHit)
    if (Date.now() - state.startedAt > maxMs) return finalize(`Durée maximale de ${Math.round(maxMs / 60000)} min atteinte.`)
    if (ctx.signal.aborted) return { status: 'cancelled', state }

    const reply = await deps.callModel(state.messages, tools.length ? tools : null)
    state.messages.push({
      role: 'assistant', content: reply.content ?? '',
      ...(reply.toolCalls.length ? { tool_calls: reply.toolCalls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: c.arguments } })) } : {}),
    })
    if (!reply.toolCalls.length) {
      deps.emit({ type: 'text', content: reply.content })
      return { status: 'done', final: reply.content, state }
    }
    if (reply.content) deps.emit({ type: 'text', content: reply.content + '\n\n' })
    state.pendingCalls = reply.toolCalls
  }
}
