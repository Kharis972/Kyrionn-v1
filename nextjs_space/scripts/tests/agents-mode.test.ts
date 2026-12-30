/**
 * Tests du Mode agents : l'Orchestrateur délègue réellement à des agents spécialisés qui exécutent des outils.
 * Lancement : node_modules/.bin/tsx --test scripts/tests/agents-mode.test.ts
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = path.join(process.env.KYRIONN_TEST_ROOT ?? path.join(os.homedir(), 'kyrionn-workspaces'), `test-agents-${process.pid}`)
process.env.KYRIONN_WORKSPACES_ROOT = ROOT
process.env.KYRIONN_TOOLS_ENABLED = 'true'
process.env.KYRIONN_SANDBOX_USER = ''
process.env.DATABASE_URL ??= 'postgres://secret-db-url-for-test'
fs.mkdirSync(ROOT, { recursive: true, mode: 0o711 })
fs.chmodSync(ROOT, 0o711)

const loopMod = () => import('../../lib/tools/loop')
const regMod = () => import('../../lib/tools/registry')
const agentsMod = () => import('../../lib/tools/agents-mode')
const wsMod = () => import('../../lib/tools/workspace-fs')

after(() => { fs.rmSync(ROOT, { recursive: true, force: true }) })

const LOCAL = ['lister_fichiers', 'lire_fichier', 'ecrire_fichier', 'modifier_fichier', 'supprimer_fichier', 'executer_commande']
type Msgs = { role: string; content?: string }[]
const isSub = (m: Msgs) => String(m[0]?.content ?? '').includes('sous-agent de KYRIONN')
const toolCount = (m: Msgs) => m.filter((x) => x.role === 'tool').length
const call = (id: string, name: string, args: Record<string, unknown>) => ({ id, name, arguments: JSON.stringify(args) })

async function setup(id: string, opts: { allowed?: (s: string) => boolean; max?: number; sub?: number } = {}) {
  const { makeDelegate } = await agentsMod()
  const wsDir = (await wsMod()).workspaceDir(id, ROOT)
  const events: any[] = []
  const ctx: any = { workspaceId: id, userId: 'u1', conversationId: 'c1', wsDir, enabled: new Set([...LOCAL, 'deleguer_agent']), signal: new AbortController().signal, startedProcesses: [] }
  const budget = { used: 0, max: opts.max ?? 150 }
  return { ctx, events, budget, wsDir, attach: (callModel: any) => {
    ctx.delegate = makeDelegate({ ctx, callModel, emit: (e) => events.push(e), isAllowed: opts.allowed ?? (() => true), budget, subMaxSteps: opts.sub ?? 25, deadline: Date.now() + 600_000 })
  } }
}
const state0 = (text = 'Crée une petite application') => ({ messages: [{ role: 'system' as const, content: 'orchestrateur' }, { role: 'user' as const, content: text }], pendingCalls: [], steps: 0, startedAt: Date.now(), trace: [] })
const meta = { userId: 'u1', workspaceId: 'x', conversationId: 'c1', enabled: [] as string[] }

test('délégation réelle : l\'Orchestrateur confie la tâche à Full-Stack qui crée et exécute une application', async () => {
  const { runToolLoop } = await loopMod()
  const s = await setup('agws01')
  const orchSeen: Msgs[] = []
  const callModel = async (msgs: Msgs) => {
    if (isSub(msgs)) {
      const n = toolCount(msgs)
      if (n === 0) return { content: '', toolCalls: [call('s1', 'ecrire_fichier', { chemin: 'app.js', contenu: "console.log('application-ok', 2 + 3)" })] }
      if (n === 1) return { content: '', toolCalls: [call('s2', 'executer_commande', { commande: 'node app.js' })] }
      return { content: 'RAPPORT : app.js créé, `node app.js` → code 0.', toolCalls: [] }
    }
    orchSeen.push(msgs)
    if (toolCount(msgs) === 0) return { content: 'Plan : Full-Stack crée app.js.', toolCalls: [call('o1', 'deleguer_agent', { agent: 'fullstack', tache: 'Créer app.js et le lancer', contexte: 'Node' })] }
    return { content: 'Application réalisée par Full-Stack.', toolCalls: [] }
  }
  s.attach(callModel)
  const res = await runToolLoop(state0(), s.ctx, { callModel, emit: (e) => s.events.push(e) }, {}, meta)
  assert.equal(res.status, 'done')
  assert.equal(fs.readFileSync(path.join(s.wsDir, 'app.js'), 'utf8').includes('application-ok'), true)
  const sub = s.events.filter((e) => e.type === 'tool_result' && e.agent === 'Full-Stack')
  assert.equal(sub.length, 2)
  assert.ok(sub.every((e) => e.ok && String(e.callId).startsWith('a1_fullstack:')))
  const deleg = s.events.find((e) => e.type === 'tool_result' && e.name === 'deleguer_agent')
  assert.equal(deleg.ok, true)
  assert.equal(deleg.result.actions_executees, 2)
  assert.match(String(deleg.result.rapport), /RAPPORT/)
  // L'Orchestrateur reçoit bien le résultat réel de l'exécution (stdout dans les actions / rapport)
  const toolMsg = orchSeen[1].find((m) => m.role === 'tool')
  assert.match(String(toolMsg?.content), /code 0|application-ok|terminé/)
  assert.equal(s.budget.used, 2)
})

test('sous-agent : pas d\'outil de délégation, action sensible refusée automatiquement sans suspendre', async () => {
  const s = await setup('agws02')
  fs.writeFileSync(path.join(s.wsDir, 'garder.txt'), 'x')
  let subTools: string[] = []
  const callModel = async (msgs: Msgs, tools: any[] | null) => {
    if (toolCount(msgs) === 0) { subTools = (tools ?? []).map((t: any) => t.function?.name); return { content: '', toolCalls: [call('s1', 'supprimer_fichier', { chemin: 'garder.txt' })] } }
    return { content: 'RAPPORT : suppression non effectuée (confirmation requise).', toolCalls: [] }
  }
  s.attach(callModel)
  const out = await s.ctx.delegate('qa-debug', 'Nettoyer', '')
  assert.equal(out.ok, true)
  assert.ok(!subTools.includes('deleguer_agent'))
  assert.ok(fs.existsSync(path.join(s.wsDir, 'garder.txt')), 'le fichier ne doit pas être supprimé')
  assert.ok(s.events.some((e) => e.type === 'tool_result' && e.refused && e.agent === 'QA/Debug'))
  assert.ok(!s.events.some((e) => e.type === 'confirmation'))
})

test('refus : agent inconnu, orchestrateur, tâche vide, agent hors offre, budget épuisé', async () => {
  const s = await setup('agws03', { allowed: (a) => a !== 'security', max: 0 })
  s.attach(async () => ({ content: 'x', toolCalls: [] }))
  assert.match(String((await s.ctx.delegate('inexistant', 't', '')).result.erreur), /inconnu/)
  assert.match(String((await s.ctx.delegate('orchestrator', 't', '')).result.erreur), /inconnu/)
  assert.match(String((await s.ctx.delegate('fullstack', '  ', '')).result.erreur), /vide/)
  assert.match(String((await s.ctx.delegate('security', 't', '')).result.erreur), /offre/)
  assert.match(String((await s.ctx.delegate('fullstack', 't', '')).result.erreur), /budget/)
})

test('budget : un sous-agent est borné par les actions restantes', async () => {
  const s = await setup('agws04', { max: 2, sub: 25 })
  const callModel = async (msgs: Msgs, tools: any[] | null) => {
    if (tools === null) return { content: 'RAPPORT partiel', toolCalls: [] }
    return { content: '', toolCalls: [call(`s${toolCount(msgs)}`, 'executer_commande', { commande: 'echo boucle' })] }
  }
  s.attach(callModel)
  const out = await s.ctx.delegate('backend', 'Boucle', '')
  assert.equal(out.ok, false)
  assert.equal(out.result.statut, 'limite atteinte')
  assert.equal(s.budget.used, 2)
  assert.match(String((await s.ctx.delegate('backend', 'encore', '')).result.erreur), /budget/)
})

test('deleguer_agent sans Mode agents (pas de fonction de délégation) : erreur explicite', async () => {
  const { executeTool } = await regMod()
  const r = await executeTool('deleguer_agent', { agent: 'fullstack', tache: 't' }, { workspaceId: 'w', userId: 'u', conversationId: null, wsDir: null, enabled: new Set(['deleguer_agent']), signal: new AbortController().signal, startedProcesses: [] })
  assert.equal(r.ok, false)
  assert.match(String(r.result.erreur), /déléguer|délégu/i)
})

test('production : Web + Mode agents ne crée aucun espace de travail (racine non inscriptible)', async () => {
  const prev = process.env.KYRIONN_WORKSPACES_ROOT
  process.env.KYRIONN_WORKSPACES_ROOT = '/kyrionn-ro-test/sub'
  try {
    const { workspaceForTools } = await import('../../lib/tools/server')
    assert.equal(workspaceForTools('prodws01', new Set(['rechercher_web', 'lire_page_web', 'deleguer_agent'])), null)
    assert.equal(fs.existsSync('/kyrionn-ro-test'), false)
    // Outil local demandé mais dossier impossible à créer : pas d'exception, espace indisponible
    assert.equal(workspaceForTools('prodws01', new Set(['lire_fichier', 'deleguer_agent'])), null)
  } finally { process.env.KYRIONN_WORKSPACES_ROOT = prev }
})
