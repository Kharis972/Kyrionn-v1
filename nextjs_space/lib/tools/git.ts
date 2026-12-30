import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { toolsConfig, type ToolsConfig } from './config'
import { runCommand, type CommandResult } from './exec'
import { relativeTo, resolveInside, ToolError } from './workspace-fs'

/**
 * Outils Git des agents KYRIONN. Git s'exécute dans le bac à sable (utilisateur isolé, environnement vide).
 * Le jeton GitHub de l'espace n'apparaît jamais dans une ligne de commande, une variable d'environnement,
 * une URL distante ou une sortie : il est remis une seule fois à Git via un tube nommé à nom aléatoire,
 * lu par un script askpass qui ne le donne qu'à https://github.com.
 */

export const shq = (v: string) => `'${v.replace(/'/g, `'\\''`)}'`

const HOSTS = ['github.com', 'gitlab.com', 'bitbucket.org', 'codeberg.org']
const SEG = /^[A-Za-z0-9_.-]+$/
const BRANCH = /^(?!-)(?!.*\.\.)[A-Za-z0-9._/-]{1,120}$/

export interface RepoRef { url: string; host: string; owner: string; repo: string; fullName: string }

/** Normalise une adresse de dépôt (https, git@…, ou « propriétaire/dépôt » pour GitHub). Hôtes publics connus uniquement. */
export function normalizeRepoUrl(input: string): RepoRef {
  let v = (input ?? '').trim()
  const short = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/.exec(v)
  if (short && !v.includes(':')) v = `https://github.com/${short[1]}/${short[2]}`
  const ssh = /^(?:ssh:\/\/)?git@([a-z0-9.-]+)[:/](.+)$/i.exec(v)
  if (ssh) v = `https://${ssh[1]}/${ssh[2]}`
  let u: URL
  try { u = new URL(v) } catch { throw new ToolError(`Adresse de dépôt invalide : « ${input} »`, 'invalide') }
  if (u.protocol !== 'https:') throw new ToolError('Seules les adresses https:// (ou git@…, propriétaire/dépôt) sont acceptées', 'invalide')
  if (u.username || u.password) throw new ToolError('N\'incluez pas d\'identifiants dans l\'adresse : le jeton GitHub se configure dans Paramètres → GitHub', 'invalide')
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  if (!HOSTS.includes(host) || u.port) throw new ToolError(`Hôte non pris en charge : ${host}. Hôtes acceptés : ${HOSTS.join(', ')}`, 'invalide')
  let parts = u.pathname.replace(/^\/+|\/+$/g, '').split('/')
  const cut = parts.findIndex((p) => p === '-' || p === 'tree' || p === 'blob' || p === 'src')
  if (cut > 0) parts = parts.slice(0, cut)
  if (host === 'github.com' || host === 'bitbucket.org' || host === 'codeberg.org') parts = parts.slice(0, 2)
  if (parts.length) parts[parts.length - 1] = parts[parts.length - 1].replace(/\.git$/, '')
  if (parts.length < 2 || parts.some((p) => !SEG.test(p) || p === '.' || p === '..')) throw new ToolError(`Adresse de dépôt incomplète : « ${input} » (attendu : propriétaire/dépôt)`, 'invalide')
  const fullName = parts.join('/')
  return { url: `https://${host}/${fullName}.git`, host, owner: parts[0], repo: parts[parts.length - 1], fullName }
}

export function checkBranch(name: string) {
  if (!BRANCH.test(name) || name.endsWith('/') || name.endsWith('.lock')) throw new ToolError(`Nom de branche invalide : « ${name} »`, 'invalide')
  return name
}

/** Masque toute occurrence du jeton (défense en profondeur) et les identifiants d'URL. */
export function redactGit(text: string, token: string | null) {
  let out = text.replace(/(https?:\/\/)[^\s/@:]+(?::[^\s/@]*)?@/g, '$1***@')
  if (token) out = out.split(token).join('***')
  return out
}

function authDir(cfg: ToolsConfig) {
  const d = path.join(cfg.root, '.git-auth')
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true })
  fs.chmodSync(d, 0o711) // traversable par l'utilisateur isolé, mais pas listable
  return d
}

const ASKPASS = `#!/bin/sh
# KYRIONN : ne remet le jeton qu'à https://github.com (jamais à une URL réécrite ou à un autre hôte)
case "$1" in
  "Username for 'https://github.com'"*) echo x-access-token ;;
  "Password for 'https://x-access-token@github.com'"*) [ -n "$KY_CRED" ] && [ -p "$KY_CRED" ] && exec cat "$KY_CRED" ;;
esac
exit 1
`

function askpassPath(cfg: ToolsConfig) {
  const p = path.join(authDir(cfg), 'askpass.sh')
  let cur = ''
  try { cur = fs.readFileSync(p, 'utf8') } catch { /* absent */ }
  if (cur !== ASKPASS) fs.writeFileSync(p, ASKPASS)
  fs.chmodSync(p, 0o755)
  return p
}

/** Prépare l'authentification : tube nommé à usage unique contenant le jeton, détruit après l'opération. */
async function withCredential<T>(token: string | null, cfg: ToolsConfig, fn: (env: Record<string, string>) => Promise<T>): Promise<T> {
  const env: Record<string, string> = { GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ASKPASS: askpassPath(cfg) }
  if (!token) return fn(env)
  const fifo = path.join(authDir(cfg), `c-${crypto.randomBytes(18).toString('hex')}`)
  const mk = spawnSync('mkfifo', ['-m', '644', fifo], { stdio: 'ignore' })
  if (mk.status !== 0) throw new ToolError('Préparation de l\'authentification GitHub impossible', 'interne')
  const writer = (async () => {
    const fh = await fs.promises.open(fifo, 'w') // bloque jusqu'à la lecture par askpass
    try { await fh.writeFile(token + '\n') } finally { await fh.close() }
  })().catch(() => {})
  try {
    return await fn({ ...env, KY_CRED: fifo })
  } finally {
    let fd: number | null = null
    try { fd = fs.openSync(fifo, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK) } catch { /* déjà supprimé */ }
    await Promise.race([writer, new Promise((r) => setTimeout(r, 2000))])
    if (fd !== null) try { fs.closeSync(fd) } catch { /* ignore */ }
    fs.rmSync(fifo, { force: true })
  }
}

/** Refuse une opération authentifiée si la configuration locale du dépôt a été modifiée de façon dangereuse. */
export function assertSafeRepoConfig(repoDir: string) {
  const gitDir = path.join(repoDir, '.git')
  let st: fs.Stats
  try { st = fs.lstatSync(gitDir) } catch { throw new ToolError(`« ${path.basename(repoDir)} » n'est pas un dépôt Git (dossier .git absent)`, 'invalide') }
  if (!st.isDirectory()) throw new ToolError('Dossier .git non standard : opération authentifiée refusée', 'refuse')
  for (const f of ['config', 'config.worktree']) {
    const p = path.join(gitDir, f)
    if (!fs.existsSync(p)) continue
    if (fs.lstatSync(p).isSymbolicLink()) throw new ToolError('Configuration Git liée symboliquement : opération authentifiée refusée', 'refuse')
    const txt = fs.readFileSync(p, 'utf8').toLowerCase()
    if (/\[\s*(?:url|http|include|includeif|credential)\b|askpass|proxy|sslverify|sslcainfo|sslcapath|sslcert|sshcommand|insteadof/.test(txt)) {
      throw new ToolError('La configuration locale du dépôt contient des réglages réseau ou d\'identifiants (proxy, réécriture d\'URL, inclusion…) : opération authentifiée refusée par sécurité. Reclonez le dépôt avec git_cloner.', 'refuse')
    }
  }
}

/** Options imposées à chaque appel : aucun assistant d'identifiants, aucun hook, protocoles locaux interdits. */
const SAFE = ['-c', 'safe.directory=*', '-c', 'credential.helper=', '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'http.sslVerify=true', '-c', 'protocol.file.allow=never', '-c', 'protocol.ext.allow=never', '-c', 'color.ui=false', '-c', 'core.pager=cat']

export interface GitRun { cwd: string; ws: string; token?: string | null; identity?: { name: string; email: string }; timeoutMs?: number; signal?: AbortSignal }

export async function runGit(args: string[], o: GitRun): Promise<CommandResult> {
  const cfg = toolsConfig()
  const command = ['git', ...SAFE, ...args].map((a, i) => (i === 0 ? a : shq(a))).join(' ')
  const id: Record<string, string> = o.identity ? { GIT_AUTHOR_NAME: o.identity.name, GIT_AUTHOR_EMAIL: o.identity.email, GIT_COMMITTER_NAME: o.identity.name, GIT_COMMITTER_EMAIL: o.identity.email } : {}
  const r = await withCredential(o.token ?? null, cfg, (env) => runCommand({ command, cwd: o.cwd, displayCwd: relativeTo(o.ws, o.cwd), timeoutMs: Math.min(o.timeoutMs ?? cfg.cmdDefaultTimeoutMs, cfg.cmdMaxTimeoutMs), signal: o.signal, cfg, env: { ...env, ...id } }))
  const t = o.token ?? null
  return { ...r, commande: `git ${args.join(' ')}`.slice(0, 300), stdout: redactGit(r.stdout, t), stderr: redactGit(r.stderr, t) }
}

/** Dossier d'un dépôt de l'espace (relatif), qui doit contenir .git. */
export function repoDir(ws: string, rel: string) {
  const dir = resolveInside(ws, rel || '.')
  if (!fs.existsSync(path.join(dir, '.git'))) throw new ToolError(`« ${relativeTo(ws, dir)} » n'est pas un dépôt Git. Utilisez git_cloner ou git_initialiser d'abord.`, 'invalide')
  return dir
}

export function authHint(stderr: string, hasToken: boolean, host: string) {
  if (!/Authentication failed|could not read Username|terminal prompts disabled|Repository not found|not found|403|401|Permission to .* denied/i.test(stderr)) return ''
  if (host !== 'github.com') return 'Dépôt privé ou introuvable : seuls les dépôts publics sont accessibles sur cet hôte.'
  return hasToken
    ? 'GitHub refuse l\'accès : vérifiez que le jeton (Paramètres → GitHub) a accès à ce dépôt avec les droits « Contents : lecture et écriture », et que l\'adresse est exacte.'
    : 'Dépôt privé ou introuvable : aucun jeton GitHub n\'est configuré pour cet espace. Le propriétaire doit en ajouter un dans Paramètres → GitHub, puis relancer la demande.'
}
