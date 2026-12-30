/**
 * Tests des outils KYRIONN (fichiers, terminal, serveurs, Web, boucle assistant ↔ outils).
 * Lancement : node_modules/.bin/tsx --test scripts/tests/tools.test.ts
 * Variante isolée réelle : KYRIONN_TEST_SANDBOX_USER=kyrionn-sbx (exige `sudo -n -u kyrionn-sbx true`).
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const ROOT = path.join(process.env.KYRIONN_TEST_ROOT ?? path.join(os.homedir(), 'kyrionn-workspaces'), `test-${process.pid}`)
process.env.KYRIONN_WORKSPACES_ROOT = ROOT
process.env.KYRIONN_TOOLS_ENABLED = 'true'
process.env.KYRIONN_SANDBOX_USER = ''
process.env.DATABASE_URL ??= 'postgres://secret-db-url-for-test'
process.env.KYRIONN_FAKE_SECRET = 'ne-doit-jamais-fuiter'
fs.mkdirSync(ROOT, { recursive: true, mode: 0o711 })
fs.chmodSync(ROOT, 0o711)

const cfgMod = () => import('../../lib/tools/config')
const execMod = () => import('../../lib/tools/exec')
const wsMod = () => import('../../lib/tools/workspace-fs')
const filesMod = () => import('../../lib/tools/files')
const policyMod = () => import('../../lib/tools/policy')
const webMod = () => import('../../lib/tools/web')
const procMod = () => import('../../lib/tools/processes')
const loopMod = () => import('../../lib/tools/loop')
const regMod = () => import('../../lib/tools/registry')
const redactMod = () => import('../../lib/tools/redact')

after(() => { fs.rmSync(ROOT, { recursive: true, force: true }) })

async function ws(id = 'testws01') { return (await wsMod()).workspaceDir(id, ROOT) }
async function run(command: string, extra: { timeoutMs?: number; signal?: AbortSignal; cfg?: Record<string, unknown> } = {}) {
  const { runCommand } = await execMod()
  const { toolsConfig } = await cfgMod()
  const cfg = { ...toolsConfig(), ...(extra.cfg ?? {}) }
  return runCommand({ command, cwd: await ws(), timeoutMs: extra.timeoutMs ?? 10_000, signal: extra.signal, cfg })
}

/* ---------------- Terminal ---------------- */
test('commande réussie : stdout et code 0', async () => {
  const r = await run('echo bonjour && pwd')
  assert.equal(r.code_retour, 0)
  assert.match(r.stdout, /bonjour/)
  assert.match(r.stdout, /ws-testws01/)
  assert.equal(r.delai_depasse, false)
})

test('erreur remontée : stderr et code de retour non nul', async () => {
  const r = await run('echo oups >&2; exit 3')
  assert.equal(r.code_retour, 3)
  assert.match(r.stderr, /oups/)
})

test('délai dépassé : processus tué, indicateur positionné', async () => {
  const t0 = Date.now()
  const r = await run('sleep 20', { timeoutMs: 500 })
  assert.equal(r.delai_depasse, true)
  assert.equal(r.code_retour, null)
  assert.ok(Date.now() - t0 < 5000)
})

test('annulation : AbortController interrompt la commande et ses sous-processus', async () => {
  const ctrl = new AbortController()
  const marker = `kyrionn_cancel_${process.pid}`
  setTimeout(() => ctrl.abort(), 400)
  const r = await run(`(sleep 30; echo ${marker}) & sleep 30`, { signal: ctrl.signal })
  assert.equal(r.annule, true)
  await new Promise((res) => setTimeout(res, 300))
  const ps = spawnSync('pgrep', ['-f', 'sleep 30']).stdout.toString().trim()
  assert.equal(ps, '', 'aucun processus « sleep 30 » ne doit survivre')
})

test('sortie bornée : troncature signalée', async () => {
  const r = await run(`node -e "process.stdout.write('x'.repeat(50000))"`, { cfg: { outputMaxBytes: 1000 } })
  assert.equal(r.tronque, true)
  assert.ok(r.stdout.length < 1200)
  assert.match(r.stdout, /caractères omis/)
})

test('aucun secret transmis : environnement vide', async () => {
  const r = await run('env')
  assert.doesNotMatch(r.stdout, /DATABASE_URL|ABACUSAI_API_KEY|STRIPE|NEXTAUTH|KYRIONN_FAKE_SECRET|ne-doit-jamais-fuiter/)
  assert.match(r.stdout, /PATH=/)
})

/* ---------------- Isolation de l'espace de travail ---------------- */
test('isolation : remontée et lien symbolique hors espace refusés', async () => {
  const { resolveInside, workspaceDir } = await wsMod()
  const base = await ws()
  assert.throws(() => resolveInside(base, '../../etc/passwd'), /hors|espace/i)
  assert.throws(() => resolveInside(base, '/etc/passwd'), /hors|espace/i)
  fs.symlinkSync('/etc', path.join(base, 'lien-etc'))
  assert.throws(() => resolveInside(base, 'lien-etc/passwd'), /hors|espace/i)
  assert.throws(() => workspaceDir('../evil', ROOT), /invalide|identifiant/i)
  assert.equal(resolveInside(base, 'src/a.ts'), path.join(base, 'src/a.ts'))
})

test('fichiers : écriture, modification avec diff, suppression de la racine refusée', async () => {
  const f = await filesMod()
  const base = await ws()
  const w = await f.writeFile(base, 'src/app.js', 'const a = 1\nconsole.log(a)\n')
  assert.equal(w.cree, true)
  const e = await f.editFile(base, 'src/app.js', 'const a = 1', 'const a = 2')
  assert.match(e.diff, /-const a = 1/)
  assert.match(e.diff, /\+const a = 2/)
  const r = await f.readFile(base, 'src/app.js', 1, 10)
  assert.match(r.contenu, /const a = 2/)
  const l = await f.listFiles(base, '.', 2)
  assert.ok(l.entrees.includes('src/app.js'))
  await assert.rejects(() => f.deleteFile(base, '.'), /racine/i)
  await assert.rejects(() => f.writeFile(base, '../dehors.txt', 'x'), /hors|espace/i)
  await assert.rejects(() => f.editFile(base, 'src/app.js', 'introuvable', 'y'))
})

/* ---------------- Permissions et confirmations ---------------- */
test('confirmations : opérations sensibles détectées, commandes courantes libres', async () => {
  const { commandSensitivity, fileSensitivity } = await policyMod()
  const base = await ws()
  assert.ok(commandSensitivity('rm -rf node_modules', base).length)
  assert.ok(commandSensitivity('cat .env', base).length)
  assert.ok(commandSensitivity('git push origin main', base).length)
  assert.ok(commandSensitivity('cat /etc/hosts', base).some((r) => /hors de l'espace/.test(r)))
  assert.ok(commandSensitivity('curl -X POST https://api.example.com', base).length)
  assert.deepEqual(commandSensitivity('npm install && npm test', base), [])
  assert.deepEqual(commandSensitivity('npx tsc --noEmit', base), [])
  assert.ok(fileSensitivity('supprimer_fichier', 'a.txt').length)
  assert.ok(fileSensitivity('lire_fichier', '.env.local').length)
  assert.deepEqual(fileSensitivity('ecrire_fichier', 'src/index.ts'), [])
})

test('permissions : disponibilité selon le rôle et l\'environnement', async () => {
  const { availability, toolsConfig } = await cfgMod()
  const cfg = toolsConfig()
  const av = (role: string, c = cfg) => Object.fromEntries(availability(role, c).map((g) => [g.group, g.available]))
  assert.deepEqual(av('owner'), { fichiers: true, terminal: true, web: true, git: true, deploiement: true, studio: true })
  assert.deepEqual(av('admin'), { fichiers: true, terminal: true, web: true, git: true, deploiement: true, studio: true })
  assert.deepEqual(av('member'), { fichiers: false, terminal: false, web: true, git: false, deploiement: false, studio: false })
  assert.deepEqual(av('owner', { ...cfg, localAllowed: false }), { fichiers: false, terminal: false, web: true, git: false, deploiement: false, studio: false })
  assert.deepEqual(av('owner', { ...cfg, enabled: false }), { fichiers: false, terminal: false, web: false, git: false, deploiement: false, studio: false })
})

test('outil non activé dans la session : refusé', async () => {
  const { executeTool } = await regMod()
  const r = await executeTool('executer_commande', { commande: 'echo x' }, { workspaceId: 'testws01', userId: 'u', conversationId: null, wsDir: await ws(), enabled: new Set(['lire_fichier']), signal: new AbortController().signal, startedProcesses: [] })
  assert.equal(r.ok, false)
  assert.match(String(r.result.erreur), /indisponible|désactivé/)
})

/* ---------------- Web ---------------- */
test('Web : adresses internes et protocoles non HTTP refusés', async () => {
  const { isPublicIp, validatePublicUrl } = await webMod()
  for (const ip of ['127.0.0.1', '10.0.0.1', '192.168.1.1', '169.254.169.254', '172.16.0.1', '::1', '::ffff:127.0.0.1', '100.64.0.1']) assert.equal(isPublicIp(ip), false, ip)
  assert.equal(isPublicIp('93.184.216.34'), true)
  for (const u of ['http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data', 'http://localhost:3000', 'file:///etc/passwd', 'ftp://example.com', 'http://user:pw@example.com', 'http://example.com:8080/']) assert.throws(() => validatePublicUrl(u), Error, u)
  assert.equal(validatePublicUrl('https://fr.wikipedia.org/wiki/Node.js').hostname, 'fr.wikipedia.org')
})

/* ---------------- Processus persistants ---------------- */
test('serveur persistant : démarrage, prêt, test HTTP, journaux, arrêt', async () => {
  const p = await procMod()
  const base = await ws()
  const cmd = `node -e "require('http').createServer((q,r)=>r.end('ok kyrionn')).listen(process.env.PORT,'127.0.0.1',()=>console.log('pret sur '+process.env.PORT))"`
  const started = await p.startProcess({ workspaceId: 'testws01', conversationId: 'c1', userId: 'u', command: cmd, cwd: base, displayCwd: '.' })
  assert.equal(started.etat, 'en_cours')
  let st = await p.processStatus('testws01', started.id)
  for (let i = 0; i < 40 && !st.pret; i++) { await new Promise((r) => setTimeout(r, 250)); st = await p.processStatus('testws01', started.id) }
  assert.equal(st.pret, true)
  assert.match(st.journaux, /pret sur/)
  const t = await p.testServer('testws01', started.id, '/')
  assert.equal(t.statut_http, 200)
  assert.equal(t.extrait, 'ok kyrionn')
  assert.ok(p.listProcesses('testws01').some((x) => x.id === started.id && x.conversationId === 'c1'))
  await assert.rejects(() => p.processStatus('autre-espace', started.id), /introuvable/)
  const stopped = p.stopProcess('testws01', started.id)
  assert.equal(stopped.etat, 'arrete')
  await new Promise((r) => setTimeout(r, 2000))
  const net = await import('node:net')
  const open = await new Promise<boolean>((res) => { const s = net.connect({ port: started.port, host: '127.0.0.1' }); s.once('connect', () => { s.destroy(); res(true) }).once('error', () => res(false)) })
  assert.equal(open, false, 'le port doit être libéré après l\'arrêt')
  await assert.rejects(() => p.testServer('testws01', started.id, '/'), /pas en cours/)
})

/* ---------------- Boucle assistant ↔ outils ---------------- */
type Msg = { role: string; content?: string; tool_call_id?: string }
async function loopCtx(enabled: string[]) {
  return { workspaceId: 'testws01', userId: 'u1', conversationId: 'c1', wsDir: await ws(), enabled: new Set(enabled), signal: new AbortController().signal, startedProcesses: [] as string[] }
}
const state0 = () => ({ messages: [{ role: 'system' as const, content: 's' }, { role: 'user' as const, content: 'go' }], pendingCalls: [], steps: 0, startedAt: Date.now(), trace: [] })
const meta = { userId: 'u1', workspaceId: 'testws01', conversationId: 'c1', enabled: ['executer_commande'] }

test('boucle : le modèle appelle un outil, reçoit le résultat réel, puis répond', async () => {
  const { runToolLoop } = await loopMod()
  let n = 0
  const seen: Msg[][] = []
  const events: string[] = []
  const res = await runToolLoop(state0(), await loopCtx(['executer_commande']), {
    emit: (e) => events.push(e.type),
    callModel: async (msgs) => {
      seen.push(msgs as Msg[]); n++
      if (n === 1) return { content: '', toolCalls: [{ id: 'call1', name: 'executer_commande', arguments: JSON.stringify({ commande: 'echo resultat-reel-42' }) }] }
      return { content: 'Terminé', toolCalls: [] }
    },
  }, {}, meta)
  assert.equal(res.status, 'done')
  const toolMsg = seen[1].find((m) => m.role === 'tool')
  assert.match(String(toolMsg?.content), /resultat-reel-42/)
  assert.match(String(toolMsg?.content), /"code_retour":0/)
  assert.deepEqual(events, ['tool_start', 'tool_result', 'text'])
})

test('boucle : opération sensible mise en pause, refus puis approbation', async () => {
  const { runToolLoop, takePending } = await loopMod()
  const base = await ws()
  fs.mkdirSync(path.join(base, 'a-supprimer'), { recursive: true })
  const ask = { content: '', toolCalls: [{ id: 'callrm', name: 'executer_commande', arguments: JSON.stringify({ commande: 'rm -rf a-supprimer' }) }] }
  const mk = () => { let n = 0; return async () => (++n === 1 ? ask : { content: 'fin', toolCalls: [] }) }

  const paused = await runToolLoop(state0(), await loopCtx(['executer_commande']), { emit: () => {}, callModel: mk() }, {}, meta)
  assert.equal(paused.status, 'paused')
  assert.ok(fs.existsSync(path.join(base, 'a-supprimer')), 'rien ne doit être exécuté avant confirmation')
  if (paused.status !== 'paused') return
  assert.equal(takePending(paused.pendingId, 'autre-utilisateur'), null, 'un autre utilisateur ne peut pas confirmer')
  const p1 = takePending(paused.pendingId, 'u1')!
  assert.ok(p1)
  assert.equal(takePending(paused.pendingId, 'u1'), null, 'usage unique')

  const ev: { type: string; refused?: boolean }[] = []
  const refused = await runToolLoop(p1.state, await loopCtx(['executer_commande']), { emit: (e) => ev.push(e as never), callModel: async () => ({ content: 'refus noté', toolCalls: [] }) }, { callrm: false }, meta)
  assert.equal(refused.status, 'done')
  assert.ok(ev.some((e) => e.type === 'tool_result' && e.refused))
  assert.ok(fs.existsSync(path.join(base, 'a-supprimer')))

  const paused2 = await runToolLoop(state0(), await loopCtx(['executer_commande']), { emit: () => {}, callModel: mk() }, {}, meta)
  if (paused2.status !== 'paused') throw new Error('pause attendue')
  const p2 = takePending(paused2.pendingId, 'u1')!
  const approved = await runToolLoop(p2.state, await loopCtx(['executer_commande']), { emit: () => {}, callModel: async () => ({ content: 'supprimé', toolCalls: [] }) }, { callrm: true }, meta)
  assert.equal(approved.status, 'done')
  assert.equal(fs.existsSync(path.join(base, 'a-supprimer')), false)
})

test('boucle : limite du nombre d\'actions puis résumé final sans outils', async () => {
  const { runToolLoop } = await loopMod()
  let toolsOffered: unknown = 'x'
  let calls = 0
  const res = await runToolLoop(state0(), await loopCtx(['executer_commande']), {
    emit: () => {}, maxSteps: 2,
    callModel: async (_m, tools) => {
      toolsOffered = tools
      if (tools === null) return { content: 'résumé', toolCalls: [] }
      calls++
      return { content: '', toolCalls: [{ id: `c${calls}`, name: 'executer_commande', arguments: '{"commande":"true"}' }] }
    },
  }, {}, meta)
  assert.equal(res.status, 'limit')
  assert.equal(res.state.steps, 2)
  assert.equal(toolsOffered, null, 'le dernier appel du modèle se fait sans outils')
})

test('boucle : annulation pendant une commande', async () => {
  const { runToolLoop } = await loopMod()
  const ctrl = new AbortController()
  const ctx = { ...(await loopCtx(['executer_commande'])), signal: ctrl.signal }
  setTimeout(() => ctrl.abort(), 400)
  const res = await runToolLoop(state0(), ctx, { emit: () => {}, callModel: async () => ({ content: '', toolCalls: [{ id: 'cs', name: 'executer_commande', arguments: '{"commande":"sleep 20"}' }] }) }, {}, meta)
  assert.equal(res.status, 'cancelled')
})

test('boucle : outil non proposé au modèle refusé à l\'exécution', async () => {
  const { runToolLoop } = await loopMod()
  let toolContent = ''
  let n = 0
  await runToolLoop(state0(), await loopCtx(['lire_fichier']), {
    emit: () => {},
    callModel: async (msgs) => {
      if (++n === 1) return { content: '', toolCalls: [{ id: 'x', name: 'executer_commande', arguments: '{"commande":"echo pirate"}' }] }
      toolContent = String((msgs as Msg[]).find((m) => m.role === 'tool')?.content)
      return { content: 'ok', toolCalls: [] }
    },
  }, {}, meta)
  assert.match(toolContent, /indisponible|désactivé/)
  assert.doesNotMatch(toolContent, /"stdout":"pirate/)
})

/* ---------------- Historique sans secrets ---------------- */
test('historique : masquage des secrets', async () => {
  const { redact } = await redactMod()
  // Fausse clé assemblée à l'exécution, pour ne pas déclencher la détection de secrets de GitHub
  const fakeKey = ['sk', 'live', 'abcdefghijklmnop1234'].join('_')
  const out = redact('API_KEY=' + fakeKey + ' password=hunter2 Bearer abcdefghijklmnopqrstuvwxyz123456')
  assert.ok(!out.includes(fakeKey))
  assert.doesNotMatch(out, /hunter2/)
  assert.doesNotMatch(out, /abcdefghijklmnopqrstuvwxyz123456/)
})

/* ---------------- Utilisateur isolé réel (optionnel) ---------------- */
const SBX = process.env.KYRIONN_TEST_SANDBOX_USER
const sbxOk = !!SBX && spawnSync('sudo', ['-n', '-u', SBX, 'true']).status === 0
test('isolation réelle : utilisateur non privilégié sans accès aux secrets de l\'hôte', { skip: sbxOk ? false : 'KYRIONN_TEST_SANDBOX_USER non défini ou sudo indisponible' }, async () => {
  const r = await run(`whoami; id -u; cat ${path.join(process.cwd(), '.env')}; echo rc=$?; ls ${os.homedir()}; echo rc2=$?;` + ' touch fichier-sbx && echo ecrit', { cfg: { sandboxUser: SBX } })
  assert.match(r.stdout, new RegExp(`^${SBX}`))
  assert.match(r.stdout, /rc=1/)
  assert.match(r.stdout, /rc2=2/)
  assert.match(r.stdout, /ecrit/)
  assert.match(r.stderr, /Permission denied/)
  const t0 = Date.now()
  const r2 = await run('sleep 20 & sleep 20', { timeoutMs: 500, cfg: { sandboxUser: SBX } })
  assert.equal(r2.delai_depasse, true)
  assert.ok(Date.now() - t0 < 8000)
  await new Promise((res) => setTimeout(res, 500))
  assert.equal(spawnSync('pgrep', ['-u', SBX!, 'sleep']).stdout.toString().trim(), '', 'aucun processus isolé ne doit survivre')
})
