/**
 * Tests des outils Git et de l'import de fichiers/dossiers KYRIONN.
 * Lancement : node_modules/.bin/tsx --test scripts/tests/git.test.ts
 * Variante isolée réelle : KYRIONN_TEST_SANDBOX_USER=kyrionn-sbx (exige `sudo -n -u kyrionn-sbx true`).
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { zipSync, strToU8 } from 'fflate'

const ROOT = path.join(process.env.KYRIONN_TEST_ROOT ?? path.join(os.homedir(), 'kyrionn-workspaces'), `test-git-${process.pid}`)
process.env.KYRIONN_WORKSPACES_ROOT = ROOT
process.env.KYRIONN_TOOLS_ENABLED = 'true'
process.env.KYRIONN_SANDBOX_USER = process.env.KYRIONN_TEST_SANDBOX_USER ?? ''
process.env.DATABASE_URL ??= 'postgres://secret-db-url-for-test'
process.env.AUTH_SECRET ??= 'secret-de-test'
fs.mkdirSync(ROOT, { recursive: true, mode: 0o711 })
fs.chmodSync(ROOT, 0o711)

const gitMod = () => import('../../lib/tools/git')
const gitToolsMod = () => import('../../lib/tools/git-tools')
const inputsMod = () => import('../../lib/tools/inputs')
const secretsMod = () => import('../../lib/secrets')
const wsMod = () => import('../../lib/tools/workspace-fs')

after(() => { fs.rmSync(ROOT, { recursive: true, force: true }) })

async function ws(id: string) { return (await wsMod()).workspaceDir(id, ROOT) }
const identity = { name: 'KYRIONN Test', email: 'test@users.noreply.github.com' }

/* ---------------- Adresses de dépôts ---------------- */
test('normalizeRepoUrl : formes acceptées', async () => {
  const { normalizeRepoUrl } = await gitMod()
  assert.equal(normalizeRepoUrl('Kharis972/nail-saas').url, 'https://github.com/Kharis972/nail-saas.git')
  assert.equal(normalizeRepoUrl('git@github.com:octo/repo.git').fullName, 'octo/repo')
  assert.equal(normalizeRepoUrl('https://github.com/octo/repo/tree/main/src').url, 'https://github.com/octo/repo.git')
  assert.equal(normalizeRepoUrl('https://www.github.com/octo/repo.git').host, 'github.com')
})

test('normalizeRepoUrl : refus (http, identifiants, hôte inconnu, chemin incomplet)', async () => {
  const { normalizeRepoUrl } = await gitMod()
  assert.throws(() => normalizeRepoUrl('http://github.com/o/r'))
  assert.throws(() => normalizeRepoUrl('https://user:pass@github.com/o/r'))
  assert.throws(() => normalizeRepoUrl('https://evil.example.com/o/r'))
  assert.throws(() => normalizeRepoUrl('https://github.com/o'))
  assert.throws(() => normalizeRepoUrl('file:///etc/passwd'))
})

test('checkBranch refuse les noms dangereux', async () => {
  const { checkBranch } = await gitMod()
  assert.equal(checkBranch('feature/login'), 'feature/login')
  assert.throws(() => checkBranch('-x'))
  assert.throws(() => checkBranch('a..b'))
  assert.throws(() => checkBranch('main.lock'))
})

test('redactGit masque le jeton et les identifiants d\'URL', async () => {
  const { redactGit } = await gitMod()
  const out = redactGit('erreur ghp_SECRET123 sur https://x-access-token:abc@github.com/o/r', 'ghp_SECRET123')
  assert.ok(!out.includes('ghp_SECRET123'))
  assert.ok(!out.includes(':abc@'))
})

/* ---------------- Chiffrement du jeton ---------------- */
test('chiffrement du jeton : aller-retour et altération détectée', async () => {
  const { encryptSecret, decryptSecret } = await secretsMod()
  const enc = encryptSecret('github_pat_exemple')
  assert.ok(!enc.includes('github_pat_exemple'))
  assert.equal(decryptSecret(enc), 'github_pat_exemple')
  const parts = enc.split('.')
  parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith('AA') ? 'BB' : 'AA')
  assert.equal(decryptSecret(parts.join('.')), null)
  assert.equal(decryptSecret(null), null)
})

/* ---------------- Import de fichiers / dossiers ---------------- */
test('cleanRelPath refuse « .. » et normalise', async () => {
  const { cleanRelPath } = await inputsMod()
  assert.equal(cleanRelPath('../etc/passwd'), null)
  assert.equal(cleanRelPath('a/../../b'), null)
  assert.equal(cleanRelPath('/projet\\src/./index.ts'), 'projet/src/index.ts')
})

test('importFiles : dossier + archive .zip extraite, node_modules ignoré', async () => {
  const { importFiles } = await inputsMod()
  const dir = await ws('gitimport1')
  const zip = zipSync({ 'app/page.tsx': strToU8('export default 1'), 'node_modules/x/index.js': strToU8('x'), 'README.md': strToU8('# Lisez-moi') })
  const r = importFiles(dir, [
    { path: 'mon-dossier/src/a.ts', data: strToU8('const a = 1') },
    { path: 'mon-dossier/node_modules/lib/b.js', data: strToU8('b') },
    { path: 'projet.zip', data: zip },
  ])
  assert.equal(r.fichiers, 3)
  assert.equal(r.ignores, 2)
  assert.deepEqual(r.archives, ['projet'])
  assert.equal(fs.readFileSync(path.join(dir, r.dossier, 'projet', 'app', 'page.tsx'), 'utf8'), 'export default 1')
  assert.ok(fs.existsSync(path.join(dir, r.dossier, 'mon-dossier', 'src', 'a.ts')))
  assert.ok(!fs.existsSync(path.join(dir, r.dossier, 'projet', 'node_modules')))
  const r2 = importFiles(dir, [{ path: 'mon-app.zip', data: zipSync({ 'mon-app/src/a.ts': strToU8('a') }) }])
  assert.ok(fs.existsSync(path.join(dir, r2.dossier, 'mon-app', 'src', 'a.ts')))
})

test('message très long enregistré dans entrees/', async () => {
  const { saveLongMessage, longMessagePointer } = await inputsMod()
  const dir = await ws('gitlong1')
  const msg = 'ligne\n'.repeat(10_000)
  const rel = saveLongMessage(dir, msg)
  assert.ok(rel.startsWith('entrees/'))
  assert.equal(fs.readFileSync(path.join(dir, rel), 'utf8'), msg)
  assert.ok(longMessagePointer(msg, rel).includes(rel))
})

/* ---------------- Git réel ---------------- */
test('git : init, création de fichier, commit, statut, diff', async () => {
  const { gitInit, gitCommit, gitStatus, gitDiff } = await gitToolsMod()
  const dir = await ws('gitlive1')
  const c = { ws: dir, signal: new AbortController().signal, github: { token: null, login: null, identity } }
  const init = await gitInit({ dossier: 'demo' }, c)
  assert.ok(init.ok, JSON.stringify(init.result))
  fs.writeFileSync(path.join(dir, 'demo', 'index.ts'), 'console.log(1)\n')
  fs.chmodSync(path.join(dir, 'demo', 'index.ts'), 0o666)
  const commit = await gitCommit({ dossier: 'demo', message: 'Premier commit' }, c)
  assert.ok(commit.ok, JSON.stringify(commit.result))
  assert.match(commit.summary, /1 fichier/)
  fs.writeFileSync(path.join(dir, 'demo', 'index.ts'), 'console.log(2)\n')
  const diff = await gitDiff({ dossier: 'demo' }, c)
  assert.match(String(diff.result.diff), /console\.log\(2\)/)
  fs.rmSync(path.join(dir, 'demo', 'index.ts'))
  const commit2 = await gitCommit({ dossier: 'demo', message: 'Suppression' }, c)
  assert.ok(commit2.ok, JSON.stringify(commit2.result))
  const st = await gitStatus({ dossier: 'demo' }, c)
  assert.ok(st.ok)
  assert.match(String(st.result.derniers_commits), /Suppression/)
})

test('git : refus d\'un dossier qui n\'est pas un dépôt', async () => {
  const { gitStatus } = await gitToolsMod()
  const dir = await ws('gitlive2')
  await assert.rejects(gitStatus({ dossier: '.' }, { ws: dir, signal: new AbortController().signal }))
})

test('git : clonage d\'un dépôt public (réseau)', async (t) => {
  const { gitClone } = await gitToolsMod()
  const dir = await ws('gitlive3')
  const r = await gitClone({ url: 'octocat/Hello-World' }, { ws: dir, signal: new AbortController().signal })
  if (!r.ok && /resolve host|Could not resolve|timed out|délai/i.test(JSON.stringify(r.result))) { t.skip('réseau indisponible'); return }
  assert.ok(r.ok, JSON.stringify(r.result))
  assert.ok(fs.existsSync(path.join(dir, 'Hello-World', 'README')))
  await assert.rejects(gitClone({ url: 'octocat/Hello-World' }, { ws: dir, signal: new AbortController().signal }))
})
