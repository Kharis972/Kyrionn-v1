/**
 * Test réel (réseau + modèle) : boucle KYRIONN ↔ outils avec le modèle par défaut et une recherche Web réelle.
 * Lancement : node_modules/.bin/tsx --require dotenv/config scripts/tests/tools-live.ts
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = path.join(os.homedir(), 'kyrionn-workspaces', `live-${process.pid}`)
process.env.KYRIONN_WORKSPACES_ROOT = ROOT
process.env.KYRIONN_TOOLS_ENABLED = 'true'
process.env.KYRIONN_SANDBOX_USER = process.env.KYRIONN_TEST_SANDBOX_USER ?? ''

async function main() {
  fs.mkdirSync(ROOT, { recursive: true, mode: 0o711 })
  const { workspaceDir } = await import('../../lib/tools/workspace-fs')
  const { runToolLoop } = await import('../../lib/tools/loop')
  const { toolsPrompt } = await import('../../lib/tools/registry')
  const { readWebPage, searchWeb } = await import('../../lib/tools/web')
  const wsDir = workspaceDir('livetest01', ROOT)

  const page = await readWebPage('https://fr.wikipedia.org/wiki/Node.js')
  console.log('lire_page_web :', page.statut_http, page.titre, page.contenu.length, 'caractères')
  const sr = await searchWeb('Node.js')
  console.log('rechercher_web :', sr.fournisseur, sr.resultats.length, 'résultat(s)', sr.resultats[0]?.url)

  const enabled = new Set(['ecrire_fichier', 'lire_fichier', 'executer_commande'])
  const callModel = async (messages: unknown[], tools: unknown[] | null) => {
    const res = await fetch('https://apps.abacus.ai/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.ABACUSAI_API_KEY}` },
      body: JSON.stringify({ model: 'gpt-6.1-terra', messages, ...(tools ? { tools } : {}), temperature: 0 }),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const j = await res.json()
    const m = j.choices[0].message
    return { content: m.content ?? '', toolCalls: (m.tool_calls ?? []).map((c: { id: string; function: { name: string; arguments: string } }) => ({ id: c.id, name: c.function.name, arguments: c.function.arguments })) }
  }
  const sys = 'Tu es KYRIONN.' + toolsPrompt(enabled, [{ group: 'fichiers', available: true }, { group: 'terminal', available: true }, { group: 'web', available: false, reason: 'test' }], wsDir)
  const user = 'Crée somme.js qui exporte une fonction somme(a,b) boguée (a-b), puis test.js qui vérifie somme(2,3)===5 avec assert et sort en erreur sinon. Exécute node test.js, constate l\'échec, corrige somme.js, relance node test.js et donne le code de retour final.'
  const res = await runToolLoop(
    { messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], pendingCalls: [], steps: 0, startedAt: Date.now(), trace: [] },
    { workspaceId: 'livetest01', userId: 'u', conversationId: null, wsDir, enabled, signal: new AbortController().signal, startedProcesses: [] },
    { callModel, emit: (e) => { if (e.type === 'tool_result') console.log(' •', e.ok ? 'OK ' : 'ERR', e.summary) }, maxSteps: 12 },
    {}, { userId: 'u', workspaceId: 'livetest01', conversationId: '', enabled: [...enabled] },
  )
  console.log('statut :', res.status, '| actions :', res.state.steps)
  if (res.status === 'done' || res.status === 'limit') console.log('réponse finale :', res.final.slice(0, 600))
  console.log('somme.js final :', fs.readFileSync(path.join(wsDir, 'somme.js'), 'utf8').trim())
}
main().catch((e) => { console.error('ÉCHEC', e); process.exitCode = 1 }).finally(() => fs.rmSync(ROOT, { recursive: true, force: true }))
