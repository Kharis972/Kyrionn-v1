/**
 * Test réel de bout en bout contre le serveur en cours d'exécution (http://localhost:3000) :
 * message de plus de 16 000 caractères, import d'une archive .zip, et agents KYRIONN qui clonent un dépôt,
 * créent / suppriment des fichiers et valident un commit dans la conversation.
 * Lancement : node_modules/.bin/tsx --require dotenv/config scripts/tests/git-live.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { zipSync, strToU8 } from 'fflate'
import { prisma } from '../../lib/db'
import { workspaceDir } from '../../lib/tools/workspace-fs'
import { toolsConfig } from '../../lib/tools/config'

const B = process.env.TEST_BASE_URL ?? 'http://localhost:3000'
const results: string[] = []
const check = (name: string, cond: boolean, detail = '') => { results.push(`${cond ? 'OK   ' : 'ÉCHEC'} ${name}${detail ? ` (${detail})` : ''}`); if (!cond) process.exitCode = 1 }

const jar = new Map<string, string>()
async function req(p: string, init: RequestInit = {}) {
  const res = await fetch(B + p, { ...init, redirect: 'manual', headers: { ...(init.headers ?? {}), cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } })
  for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)) }
  return res
}
const post = (p: string, body: unknown) => req(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

async function chat(body: Record<string, unknown>) {
  const res = await post('/api/chat', body)
  const events: any[] = []
  let text = ''
  if (res.status === 200 && res.body) {
    const raw = await res.text()
    for (const line of raw.split('\n')) {
      if (!line.startsWith('data:')) continue
      try {
        const j = JSON.parse(line.slice(5).trim())
        if (j.kyrionn) events.push(j.kyrionn)
        const d = j.choices?.[0]?.delta?.content
        if (typeof d === 'string') text += d
      } catch { /* [DONE] */ }
    }
  } else text = await res.text()
  return { status: res.status, events, text }
}

async function main() {
  const tag = randomUUID().slice(0, 8)
  const email = `qa+git${tag}@example.com`
  const password = `Qa!${randomUUID().slice(0, 12)}`
  const s = await post('/api/signup', { email, password, name: 'QA Git' })
  check('inscription', s.status === 200, String(s.status))
  const { csrfToken } = await (await req('/api/auth/csrf')).json()
  await req('/api/auth/callback/credentials', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrfToken, email, password, json: 'true' }).toString() })
  const m = await prisma.workspaceMember.findFirstOrThrow({ where: { user: { email } }, orderBy: { createdAt: 'asc' } })
  const workspaceId = m.workspaceId
  const ws = workspaceDir(workspaceId, toolsConfig().root)

  // 1. Outils disponibles (dont Git)
  const t = await (await req(`/api/assistant/tools?workspaceId=${workspaceId}`)).json()
  const git = (t.groups ?? t.groupes ?? []).find((g: any) => g.group === 'git')
  check('famille Git proposée et disponible', !!git?.available, JSON.stringify(git ?? t).slice(0, 200))

  // 2. Import d'une archive .zip
  const zip = zipSync({ 'mon-app/package.json': strToU8('{"name":"mon-app"}'), 'mon-app/src/index.ts': strToU8('console.log("ok")'), 'mon-app/node_modules/x.js': strToU8('x') })
  const fd = new FormData()
  fd.append('workspaceId', workspaceId)
  fd.append('files', new Blob([zip]), 'mon-app.zip')
  fd.append('paths', 'mon-app.zip')
  const up = await req('/api/assistant/upload', { method: 'POST', body: fd })
  const upj = await up.json()
  check('import .zip', up.status === 200 && upj.fichiers === 2, `${up.status} ${JSON.stringify(upj).slice(0, 200)}`)

  // 3. Message de 40 000 caractères en mode outils : texte complet enregistré dans entrees/
  const filler = Array.from({ length: 800 }, (_, i) => `Ligne ${i + 1} : ${'données '.repeat(5)}`).join('\n')
  const long = `Réponds uniquement par le numéro de la DERNIÈRE ligne du texte ci-dessous (lis le fichier complet si nécessaire).\n${filler}`
  check('message > 16 000 caractères préparé', long.length > 30_000, `${long.length} caractères`)
  const r1 = await chat({ workspaceId, message: long, tools: ['lister_fichiers', 'lire_fichier'] })
  const saved = fs.existsSync(path.join(ws, 'entrees')) ? fs.readdirSync(path.join(ws, 'entrees')) : []
  check('message long accepté (pas d\'erreur 400)', r1.status === 200, `${r1.status} ${r1.text.slice(0, 200)}`)
  check('texte complet enregistré dans entrees/', saved.length === 1 && fs.readFileSync(path.join(ws, 'entrees', saved[0]), 'utf8') === long)
  const reads = r1.events.filter((e) => e.type === 'tool_result' && e.name === 'lire_fichier').length
  check('le modèle a lu le fichier et trouvé la dernière ligne (800)', /800/.test(r1.text), `lectures=${reads}, réponse=${r1.text.slice(-200).replace(/\n/g, ' ')}`)

  // 4. Mode agents + Git : cloner, créer, supprimer, commit
  const tools = ['deleguer_agent', 'lister_fichiers', 'lire_fichier', 'ecrire_fichier', 'modifier_fichier', 'supprimer_fichier', 'executer_commande', 'git_cloner', 'git_etat', 'git_diff', 'git_commit']
  const r2 = await chat({ workspaceId, tools, message: 'Travaille sur le dépôt https://github.com/octocat/Hello-World : clone-le, crée un fichier NOTES.md contenant « Bonjour depuis KYRIONN », ajoute la ligne « Modifié par KYRIONN » à la fin du fichier README, puis fais un commit « Test KYRIONN » et montre l\'état du dépôt. Confie le travail à l\'agent Full-Stack.' })
  check('requête agents acceptée', r2.status === 200, `${r2.status} ${r2.text.slice(0, 200)}`)
  const results2 = r2.events.filter((e) => e.type === 'tool_result')
  const names = results2.map((e) => `${e.agent ? e.agent + ':' : ''}${e.name}${e.ok ? '' : '✗'}`)
  check('actions d\'outils réelles', results2.length > 0, names.join(', ').slice(0, 400))
  check('délégation à un agent', r2.events.some((e) => e.type === 'tool_start' && e.name === 'deleguer_agent'))
  check('un agent a utilisé Git', results2.some((e) => e.agent && String(e.name).startsWith('git_')))
  const repo = path.join(ws, 'Hello-World')
  check('dépôt cloné dans l\'espace', fs.existsSync(path.join(repo, '.git')))
  check('NOTES.md créé', fs.existsSync(path.join(repo, 'NOTES.md')) && /Bonjour depuis KYRIONN/.test(fs.readFileSync(path.join(repo, 'NOTES.md'), 'utf8')))
  check('README modifié', fs.existsSync(path.join(repo, 'README')) && /Modifié par KYRIONN/.test(fs.readFileSync(path.join(repo, 'README'), 'utf8')))
  let log = ''
  try { log = execFileSync('git', ['-c', 'safe.directory=*', '-C', repo, 'log', '-3', '--format=%s'], { encoding: 'utf8' }) } catch { /* absent */ }
  check('commit « Test KYRIONN » créé', /Test KYRIONN/i.test(log), log.replace(/\n/g, ' | '))
  check('aucune réponse « je ne peux pas cloner »', !/ne dispose (toutefois )?pas d.un outil|pas d.outil permettant de cloner/i.test(r2.text))

  console.log(results.join('\n'))
  console.log('\nRéponse finale (extrait) :\n' + r2.text.slice(-800))
  fs.rmSync(ws, { recursive: true, force: true })
}

main().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => prisma.$disconnect())
