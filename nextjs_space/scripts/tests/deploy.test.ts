import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = path.join(process.env.KYRIONN_TEST_ROOT ?? path.join(os.homedir(), 'kyrionn-workspaces'), `test-deploy-${process.pid}`)
process.env.KYRIONN_WORKSPACES_ROOT = ROOT
process.env.KYRIONN_TOOLS_ENABLED = 'true'
process.env.AUTH_SECRET ??= 'secret-de-test'
fs.mkdirSync(ROOT, { recursive: true, mode: 0o711 })
after(() => fs.rmSync(ROOT, { recursive: true, force: true }))

const ws = path.join(ROOT, 'ws')
fs.mkdirSync(ws, { recursive: true })
const ac = new AbortController()

test('collectDeployFiles ignore node_modules, .git et .env mais garde .env.example', async () => {
  const { collectDeployFiles } = await import('../../lib/vercel')
  const p = path.join(ws, 'site')
  for (const d of ['node_modules/x', '.git', 'src']) fs.mkdirSync(path.join(p, d), { recursive: true })
  fs.writeFileSync(path.join(p, 'index.html'), '<h1>ok</h1>')
  fs.writeFileSync(path.join(p, 'src/app.js'), 'x')
  fs.writeFileSync(path.join(p, 'node_modules/x/i.js'), 'x')
  fs.writeFileSync(path.join(p, '.git/HEAD'), 'x')
  fs.writeFileSync(path.join(p, '.env'), 'A=1')
  fs.writeFileSync(path.join(p, '.env.local'), 'A=1')
  fs.writeFileSync(path.join(p, '.env.example'), 'A=')
  const { files, ignored } = await collectDeployFiles(p)
  assert.deepEqual(files.map((f) => f.file).sort(), ['.env.example', 'index.html', 'src/app.js'])
  assert.ok(ignored.includes('node_modules/') && ignored.includes('.git/'))
  assert.ok(ignored.some((i) => i.startsWith('.env ')) && ignored.some((i) => i.startsWith('.env.local')))
})

test('collectDeployFiles refuse un dossier vide', async () => {
  const { collectDeployFiles, VercelError } = await import('../../lib/vercel')
  const p = path.join(ws, 'vide'); fs.mkdirSync(p)
  await assert.rejects(collectDeployFiles(p), VercelError)
})

test('detectFramework et projectSlug', async () => {
  const { detectFramework, projectSlug } = await import('../../lib/vercel')
  assert.equal(detectFramework({ dependencies: { next: '16' } }), 'nextjs')
  assert.equal(detectFramework({ devDependencies: { vite: '5' } }), 'vite')
  assert.equal(detectFramework(null), null)
  assert.equal(projectSlug('Mon Café — Été 2026!'), 'mon-cafe-ete-2026')
  assert.equal(projectSlug('***'), 'projet-kyrionn')
})

test('envLine met entre guillemets les valeurs spéciales', async () => {
  const { envLine } = await import('../../lib/tools/deploy-tools')
  assert.equal(envLine('A', 'https://x.supabase.co'), 'A=https://x.supabase.co')
  assert.equal(envLine('B', 'a b"c'), 'B="a b\\"c"')
})

test('maskValues masque les valeurs du coffre partout', async () => {
  const { maskValues } = await import('../../lib/tools/redact')
  const out = maskValues({ a: 'clé=sk_live_ABCDEF123', b: ['ok sk_live_ABCDEF123'], c: 'abc' }, ['sk_live_ABCDEF123', 'abc'])
  assert.equal(out.a, 'clé=[SECRET MASQUÉ]')
  assert.equal(out.b[0], 'ok [SECRET MASQUÉ]')
  assert.equal(out.c, 'abc') // valeurs trop courtes ignorées
})

test('rewriteHtml et filterCookies', async () => {
  const { rewriteHtml, filterCookies, previewPrefix } = await import('../../lib/tools/preview')
  const pre = previewPrefix('proc_0123456789')
  const html = rewriteHtml('<html><head><title>t</title></head><body><script src="/a.js"></script><a href="//cdn.x/y">c</a><form action="/go"></form></body></html>', pre)
  assert.match(html, /<head><base href="\/api\/assistant\/preview\/proc_0123456789\/">/)
  assert.match(html, /src="\/api\/assistant\/preview\/proc_0123456789\/a\.js"/)
  assert.match(html, /action="\/api\/assistant\/preview\/proc_0123456789\/go"/)
  assert.match(html, /href="\/\/cdn\.x\/y"/)
  assert.equal(filterCookies('authjs.session-token=1; theme=dark; __Secure-authjs.csrf=2; next-auth.x=3'), 'theme=dark')
  assert.equal(filterCookies(null), '')
})

const deployCtx = { vercel: null, secrets: { SUPABASE_URL: 'https://abc.supabase.co', STRIPE_KEY: 'sk_live avec espace' } }

test('ecrire_env écrit les secrets, protège le .gitignore et signale les manquants', async () => {
  const { DEPLOY_HANDLERS } = await import('../../lib/tools/deploy-tools')
  fs.mkdirSync(path.join(ws, 'app'), { recursive: true })
  fs.writeFileSync(path.join(ws, 'app/.env'), 'SUPABASE_URL=ancien\nAUTRE=1\n')
  const r = await DEPLOY_HANDLERS.ecrire_env({ dossier: 'app', noms: ['SUPABASE_URL', 'STRIPE_KEY', 'ABSENT'] }, { ws, signal: ac.signal, deploy: deployCtx })
  assert.equal(r.ok, true)
  assert.deepEqual(r.result.manquantes, ['ABSENT'])
  const env = fs.readFileSync(path.join(ws, 'app/.env'), 'utf8')
  assert.equal(env, 'AUTRE=1\nSUPABASE_URL=https://abc.supabase.co\nSTRIPE_KEY="sk_live avec espace"\n')
  assert.match(fs.readFileSync(path.join(ws, 'app/.gitignore'), 'utf8'), /^\.env\*$/m)
  assert.ok(!JSON.stringify(r).includes('abc.supabase.co'))
  await assert.rejects(DEPLOY_HANDLERS.ecrire_env({ dossier: 'app', noms: ['X'], fichier: '../secret' }, { ws, signal: ac.signal, deploy: deployCtx }), /Nom de fichier refusé/)
  await assert.rejects(DEPLOY_HANDLERS.ecrire_env({ dossier: 'app', noms: ['ABSENT'] }, { ws, signal: ac.signal, deploy: deployCtx }), /Aucun de ces secrets/)
  await assert.rejects(DEPLOY_HANDLERS.ecrire_env({ dossier: '../..', noms: ['SUPABASE_URL'] }, { ws, signal: ac.signal, deploy: deployCtx }))
})

test('deployer_vercel exige un jeton Vercel', async () => {
  const { DEPLOY_HANDLERS } = await import('../../lib/tools/deploy-tools')
  await assert.rejects(DEPLOY_HANDLERS.deployer_vercel({ dossier: 'app' }, { ws, signal: ac.signal, deploy: deployCtx }), (e: { code?: string }) => e.code === 'non_configure')
})

test('executeTool masque les valeurs et exige une confirmation pour .env et Vercel', async () => {
  const { executeTool, confirmationReasons } = await import('../../lib/tools/registry')
  const ctx = { workspaceId: 'w', userId: 'u', conversationId: null, wsDir: ws, enabled: new Set(['lire_fichier', 'lister_secrets']), signal: ac.signal, startedProcesses: [], deploy: deployCtx }
  const r = await executeTool('lire_fichier', { chemin: 'app/.env' }, ctx)
  const txt = JSON.stringify(r)
  assert.ok(!txt.includes('abc.supabase.co') && txt.includes('[SECRET MASQUÉ]'))
  const l = await executeTool('lister_secrets', {}, ctx)
  assert.deepEqual(l.result.secrets, ['STRIPE_KEY', 'SUPABASE_URL'])
  assert.equal(confirmationReasons('ecrire_env', {}, ctx).length, 1)
  assert.equal(confirmationReasons('deployer_vercel', { secrets: ['STRIPE_KEY'] }, ctx).length, 2)
  assert.equal(confirmationReasons('lister_secrets', {}, ctx).length, 0)
})
