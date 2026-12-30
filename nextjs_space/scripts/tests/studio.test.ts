import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { unzipSync } from 'fflate'
import { prepareProject, updateTasks, createArchive, resolveDownload, sniffImage, generateImageFile, listProjects, readManifest, MAX_TENTATIVES } from '../../lib/tools/studio'
import { parseReport } from '../../lib/tools/agents-mode'
import { executeTool, type ToolContext } from '../../lib/tools/registry'

const tmpRoot = path.join(process.env.TMPDIR || os.tmpdir(), 'studio-tests')
fs.mkdirSync(tmpRoot, { recursive: true })
const newWs = () => fs.mkdtempSync(path.join(tmpRoot, 'ws-'))
// PNG minimal valide (1×1)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

test('preparer : arborescence, reprise et conflit de nom', () => {
  const ws = newWs()
  const a = prepareProject(ws, { projet: 'Site Vitrine Café', type: 'vitrine', demande: 'un site' }, 'orchestrator')
  assert.equal(a.reprise, false)
  assert.equal(a.projet, 'site-vitrine-cafe')
  for (const d of ['project', 'assets', 'source', 'tests', 'documentation', 'build', 'exports', 'logs']) assert.ok(fs.statSync(path.join(ws, 'projets/site-vitrine-cafe', d)).isDirectory(), d)
  assert.ok(fs.existsSync(path.join(ws, 'projets/site-vitrine-cafe/manifest.json')))
  const b = prepareProject(ws, { projet: 'Site Vitrine Café' })
  assert.equal(b.reprise, true)
  const c = prepareProject(ws, { projet: 'Site Vitrine Café', nouveau: true })
  assert.equal(c.projet, 'site-vitrine-cafe-2')
  assert.equal(listProjects(ws).length, 2)
})

test('suivi : progression, preuve obligatoire, blocage après échecs répétés', () => {
  const ws = newWs()
  prepareProject(ws, { projet: 'api' })
  let r = updateTasks(ws, { projet: 'api', phase: 5, taches: [{ id: 't1', titre: 'Endpoints', agent: 'backend', statut: 'en_cours' }, { id: 't2', titre: 'Doc', agent: 'documentation', statut: 'en_attente' }] })
  assert.equal(r.phase, 5)
  assert.equal(r.progression.total, 2)
  r = updateTasks(ws, { projet: 'api', taches: [{ id: 't1', statut: 'termine' }] })
  assert.equal(r.taches.find((t) => t.id === 't1')!.statut, 'en_validation')
  assert.ok(r.alertes.some((x) => x.includes('sans preuve')))
  r = updateTasks(ws, { projet: 'api', taches: [{ id: 't1', statut: 'termine', preuve: 'curl → HTTP 200' }] })
  assert.equal(r.progression.terminees, 1)
  assert.equal(r.progression.pourcentage, 50)
  for (let i = 1; i <= MAX_TENTATIVES; i++) r = updateTasks(ws, { projet: 'api', taches: [{ id: 't2', statut: 'echec', erreur: `essai ${i}` }] })
  assert.equal(r.taches.find((t) => t.id === 't2')!.statut, 'bloque')
  assert.equal(r.statut, 'bloque')
  assert.ok(r.alertes.some((x) => x.includes('boucle de correction')))
  const m = readManifest(ws, 'api')
  assert.ok(m.journal.length >= 4)
  assert.ok(fs.readFileSync(path.join(ws, 'projets/api/logs/journal.log'), 'utf8').includes('t2'))
})

test('suivi : un livrable inexistant est refusé, un vrai est enregistré avec SHA-256', () => {
  const ws = newWs()
  prepareProject(ws, { projet: 'p' })
  updateTasks(ws, { projet: 'p', livrables: ['exports/fantome.zip'] })
  assert.equal(readManifest(ws, 'p').livrables.length, 0)
  fs.writeFileSync(path.join(ws, 'projets/p/documentation/README.md'), '# Doc')
  const r = updateTasks(ws, { projet: 'p', livrables: ['documentation/README.md'] })
  assert.equal(r.livrables.length, 1)
  assert.equal(r.livrables[0].sha256.length, 64)
})

test('archive : relue, sans secrets ni node_modules, téléchargeable', () => {
  const ws = newWs()
  prepareProject(ws, { projet: 'zipme' })
  const p = path.join(ws, 'projets/zipme')
  fs.writeFileSync(path.join(p, 'source/index.html'), '<h1>ok</h1>')
  fs.writeFileSync(path.join(p, 'source/.env'), 'SECRET=1')
  fs.writeFileSync(path.join(p, 'source/.env.local'), 'SECRET=2')
  fs.writeFileSync(path.join(p, 'source/.env.example'), 'SECRET=')
  fs.writeFileSync(path.join(p, 'README.md'), '# Zip')
  fs.mkdirSync(path.join(p, 'source/node_modules/x'), { recursive: true })
  fs.writeFileSync(path.join(p, 'source/node_modules/x/i.js'), '1')
  const r = createArchive(ws, 'wsid', { projet: 'zipme' })
  assert.equal(r.archive, 'projets/zipme/exports/zipme.zip')
  const names = Object.keys(unzipSync(fs.readFileSync(path.join(ws, r.archive))))
  assert.ok(names.includes('source/index.html'))
  assert.ok(names.includes('source/.env.example'))
  assert.ok(!names.some((n) => n.endsWith('/.env') || n.endsWith('.env.local')))
  assert.ok(!names.some((n) => n.includes('node_modules')))
  assert.ok(!names.some((n) => n.startsWith('logs/') || n.startsWith('exports/')))
  assert.equal(r.readme_present, true)
  assert.ok(r.url.includes('fichier=projets%2Fzipme%2Fexports%2Fzipme.zip'))
  assert.equal(resolveDownload(ws, r.archive), path.join(ws, r.archive))
  assert.ok(readManifest(ws, 'zipme').livrables.some((l) => l.fichier === 'exports/zipme.zip'))
})

test('téléchargement : seuls exports/ et assets/ des projets sont servis', () => {
  const ws = newWs()
  prepareProject(ws, { projet: 'dl' })
  fs.writeFileSync(path.join(ws, 'projets/dl/source/a.txt'), 'x')
  assert.throws(() => resolveDownload(ws, 'projets/dl/source/a.txt'))
  assert.throws(() => resolveDownload(ws, 'projets/dl/exports/../source/a.txt'))
  assert.throws(() => resolveDownload(ws, '../../etc/passwd'))
  assert.throws(() => resolveDownload(ws, 'projets/dl/exports/absent.zip'), /introuvable/)
})

test('images : signature vérifiée, fichier réel écrit dans assets/', async () => {
  assert.deepEqual(sniffImage(PNG), { ext: 'png', mime: 'image/png' })
  assert.equal(sniffImage(Buffer.from('<html>pas une image</html>')), null)
  const ws = newWs()
  prepareProject(ws, { projet: 'img' })
  const ctrl = new AbortController()
  const r = await generateImageFile(ws, 'wsid', { projet: 'img', prompt: 'Logo violet minimaliste', fichier: 'logo.png' }, async () => ({ data: PNG, tokens: 10 }), ctrl.signal)
  assert.equal(r.fichier, 'projets/img/assets/logo.png')
  assert.ok(fs.readFileSync(path.join(ws, r.fichier)).equals(PNG))
  await assert.rejects(generateImageFile(ws, 'wsid', { projet: 'img', prompt: 'faux' }, async () => ({ data: Buffer.from('nope nope nope'), tokens: 1 }), ctrl.signal), /image valide/)
  await assert.rejects(generateImageFile(ws, 'wsid', { projet: 'img', prompt: 'x y z' }, undefined, ctrl.signal), /indisponible/)
})

test('rapport d\'agent : statut et demande d\'intervention', () => {
  assert.deepEqual(parseReport('STATUT : terminé\nFICHIERS : a'), { statut: 'terminé' })
  assert.equal(parseReport('**STATUT :** bloqué').statut, 'bloqué')
  assert.equal(parseReport('STATUT: echec').statut, 'échec')
  assert.deepEqual(parseReport('STATUT : bloqué\nDEMANDE_AGENT : backend — route /api/x manquante').demande, { agent: 'backend', raison: 'route /api/x manquante' })
  assert.equal(parseReport('DEMANDE_AGENT : inconnu — x').demande, undefined)
})

test('registre : outils studio exécutés via executeTool', async () => {
  const ws = newWs()
  const ctx: ToolContext = { workspaceId: 'wsid', userId: 'u', conversationId: null, wsDir: ws, enabled: new Set(['preparer_espace', 'suivi_taches', 'creer_archive', 'generer_image']), signal: new AbortController().signal, startedProcesses: [], agentName: 'delivery' }
  const a = await executeTool('preparer_espace', { projet: 'Reg', type: 'script' }, ctx)
  assert.equal(a.ok, true)
  fs.writeFileSync(path.join(ws, 'projets/reg/source/run.sh'), 'echo ok')
  const z = await executeTool('creer_archive', { projet: 'reg' }, ctx)
  assert.equal(z.ok, true, JSON.stringify(z.result))
  assert.equal((z.result as any).fichiers >= 1, true)
  const img = await executeTool('generer_image', { projet: 'reg', prompt: 'test image' }, ctx)
  assert.equal(img.ok, false) // aucun moteur dans ce contexte : erreur explicite, jamais simulée
  assert.equal(readManifest(ws, 'reg').journal.some((j) => j.agent === 'delivery'), true)
})
