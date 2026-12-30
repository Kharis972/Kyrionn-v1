/**
 * Test réel (modèle par défaut) du Mode agents : l'Orchestrateur doit déléguer à des agents qui créent et testent une petite application.
 * Lancement : node_modules/.bin/tsx --require dotenv/config scripts/tests/agents-live.ts
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = path.join(os.homedir(), 'kyrionn-workspaces', `live-agents-${process.pid}`)
process.env.KYRIONN_WORKSPACES_ROOT = ROOT
process.env.KYRIONN_TOOLS_ENABLED = 'true'
process.env.KYRIONN_SANDBOX_USER = process.env.KYRIONN_TEST_SANDBOX_USER ?? ''

async function main() {
  fs.mkdirSync(ROOT, { recursive: true, mode: 0o711 })
  const { workspaceDir } = await import('../../lib/tools/workspace-fs')
  const { runToolLoop } = await import('../../lib/tools/loop')
  const { toolsPrompt } = await import('../../lib/tools/registry')
  const { orchestratorPrompt, makeDelegate } = await import('../../lib/tools/agents-mode')
  const wsDir = workspaceDir('liveagents01', ROOT)
  const enabled = new Set(['lister_fichiers', 'lire_fichier', 'ecrire_fichier', 'modifier_fichier', 'executer_commande', 'deleguer_agent'])
  const callModel = async (messages: unknown[], tools: unknown[] | null) => {
    const res = await fetch('https://apps.abacus.ai/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.ABACUSAI_API_KEY}` },
      body: JSON.stringify({ model: 'gpt-6.1-terra', messages, ...(tools ? { tools } : {}), temperature: 0.2, max_tokens: 8000 }),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status} ${await res.text()}`)
    const m = (await res.json()).choices[0].message
    return { content: m.content ?? '', toolCalls: (m.tool_calls ?? []).map((c: { id: string; function: { name: string; arguments: string } }) => ({ id: c.id, name: c.function.name, arguments: c.function.arguments })) }
  }
  const emit = (e: any) => {
    if (e.type === 'tool_result') console.log(e.agent ? `   [${e.agent}]` : ' •', e.ok ? 'OK ' : 'ERR', e.summary)
    if (e.type === 'limit') console.log(' ! ', e.message)
  }
  const ctx: any = { workspaceId: 'liveagents01', userId: 'u', conversationId: null, wsDir, enabled, signal: new AbortController().signal, startedProcesses: [] }
  ctx.delegate = makeDelegate({ ctx, callModel, emit, isAllowed: () => true, budget: { used: 0, max: 80 }, subMaxSteps: 20, deadline: Date.now() + 15 * 60_000 })
  const sys = 'Tu es KYRIONN, assistant d\'OBSYR, avec 12 agents spécialisés.' + orchestratorPrompt(true) + toolsPrompt(new Set([...enabled].filter((t) => t !== 'deleguer_agent')), [], wsDir)
  const user = 'Fais-moi une petite application de liste de tâches en Node.js sans dépendance : un module todo.js (ajouter, terminer, lister, supprimer), un serveur HTTP server.js avec une API JSON /api/todos et une page index.html, et des tests node:test. Vérifie que les tests passent.'
  const t0 = Date.now()
  const res = await runToolLoop(
    { messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], pendingCalls: [], steps: 0, startedAt: Date.now(), trace: [] },
    ctx, { callModel, emit, maxSteps: 40, maxMs: 20 * 60_000 }, {}, { userId: 'u', workspaceId: 'liveagents01', conversationId: '', enabled: [...enabled] },
  )
  console.log('statut :', res.status, '| étapes orchestrateur :', res.state.steps, '| durée :', Math.round((Date.now() - t0) / 1000), 's')
  if (res.status === 'done' || res.status === 'limit') console.log('RÉPONSE FINALE :\n', res.final.slice(0, 2500))
  const list = (d: string, p = ''): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.name === 'node_modules' ? [] : e.isDirectory() ? list(path.join(d, e.name), p + e.name + '/') : [p + e.name])
  console.log('FICHIERS :', list(wsDir).join(', '))
}
main().catch((e) => { console.error('ÉCHEC', e); process.exitCode = 1 }).finally(() => fs.rmSync(ROOT, { recursive: true, force: true }))
