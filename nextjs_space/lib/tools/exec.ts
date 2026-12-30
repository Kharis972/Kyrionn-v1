import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { toolsConfig, type ToolsConfig } from './config'

export interface SandboxSpawn { child: ChildProcess; runId: string; pidFile: string; cfg: ToolsConfig }

function runDir(cfg: ToolsConfig) {
  const d = path.join(cfg.root, '.run')
  if (!fs.existsSync(d)) { fs.mkdirSync(d, { recursive: true }); fs.chmodSync(d, 0o1777) }
  return d
}

function cacheDir(cfg: ToolsConfig, cwd: string) {
  const d = path.join(cfg.root, '.cache', path.basename(cwd.split(path.sep).find((s) => s.startsWith('ws-')) ?? 'commun'))
  if (!fs.existsSync(d)) { fs.mkdirSync(d, { recursive: true }); fs.chmodSync(d, 0o777) }
  return d
}

const checkedUsers = new Set<string>()

/** L'utilisateur isolé disparaît quand la machine de développement est réinitialisée : il est recréé (sans shell ni répertoire personnel) au premier besoin. */
function ensureSandboxUser(user: string) {
  if (checkedUsers.has(user)) return
  if (spawnSync('id', ['-u', user], { stdio: 'ignore' }).status !== 0) {
    const r = spawnSync('sudo', ['-n', 'useradd', '--system', '--no-create-home', '--shell', '/usr/sbin/nologin', user], { stdio: 'ignore', timeout: 10_000 })
    if (r.status !== 0) return // échec : la commande renverra l'erreur de sudo ; nouvel essai au prochain appel
  }
  checkedUsers.add(user)
}

/**
 * Lance une commande dans l'environnement isolé :
 * - utilisateur non privilégié dédié (KYRIONN_SANDBOX_USER, via sudo) quand il est configuré ;
 * - environnement VIDE (env -i) : aucune variable de l'application (clés, base de données) n'est transmise ;
 * - nouvelle session (setsid) pour pouvoir tuer tout le groupe de processus ;
 * - limites ulimit (taille de fichier, nombre de processus de l'utilisateur isolé).
 */
export function spawnSandboxed(command: string, cwd: string, extraEnv: Record<string, string> = {}, cfg = toolsConfig()): SandboxSpawn {
  if (cfg.sandboxUser) ensureSandboxUser(cfg.sandboxUser)
  const runId = crypto.randomBytes(8).toString('hex')
  const pidFile = path.join(runDir(cfg), `${runId}.pid`)
  const cache = cacheDir(cfg, cwd)
  const limits = [`ulimit -f ${cfg.maxFileSizeKb}`]
  if (cfg.sandboxUser) limits.push(`ulimit -u ${cfg.maxProcs}`)
  const script = `umask 000; ${limits.join('; ')}; echo $$ > "$KY_PIDFILE"; cd "$KY_CWD" || exit 97; exec bash -c "$KY_CMD"`
  const envList = {
    PATH: cfg.sandboxPath, HOME: cwd, LANG: 'C.UTF-8', TERM: 'dumb', CI: '1',
    npm_config_cache: path.join(cache, 'npm'), XDG_CACHE_HOME: cache, YARN_CACHE_FOLDER: path.join(cache, 'yarn'),
    NEXT_TELEMETRY_DISABLED: '1',
    ...extraEnv,
    KY_CMD: command, KY_CWD: cwd, KY_PIDFILE: pidFile,
  }
  const inner = ['/usr/bin/env', '-i', ...Object.entries(envList).map(([k, v]) => `${k}=${v}`), '/usr/bin/setsid', '-w', '/bin/bash', '-c', script]
  const child = cfg.sandboxUser
    ? spawn('sudo', ['-n', '-u', cfg.sandboxUser, '--', ...inner], { stdio: ['ignore', 'pipe', 'pipe'] })
    : spawn(inner[0], inner.slice(1), { stdio: ['ignore', 'pipe', 'pipe'] })
  return { child, runId, pidFile, cfg }
}

/** Tue tout le groupe de processus lancé par spawnSandboxed (y compris les sous-processus). */
export function killSandboxed(s: Pick<SandboxSpawn, 'pidFile' | 'cfg' | 'child'>, signal: 'TERM' | 'KILL' = 'KILL') {
  let pgid = 0
  try { pgid = Number(fs.readFileSync(s.pidFile, 'utf8').trim()) } catch { /* pas encore écrit */ }
  if (pgid > 1) {
    if (s.cfg.sandboxUser) spawnSync('sudo', ['-n', '-u', s.cfg.sandboxUser, '--', '/bin/kill', `-${signal}`, '--', `-${pgid}`], { stdio: 'ignore', timeout: 5000 })
    else { try { process.kill(-pgid, `SIG${signal}`) } catch { /* déjà terminé */ } }
  }
  try { s.child.kill(`SIG${signal}`) } catch { /* ignore */ }
}

export function cleanupPidFile(pidFile: string) { fs.rm(pidFile, { force: true }, () => {}) }

/** Capture bornée : conserve le début et la fin de la sortie. */
export class BoundedBuffer {
  private head = ''
  private tail = ''
  private total = 0
  constructor(private max: number) {}
  push(chunk: string) {
    this.total += chunk.length
    const half = Math.floor(this.max / 2)
    if (this.head.length < half) {
      const take = chunk.slice(0, half - this.head.length)
      this.head += take
      chunk = chunk.slice(take.length)
    }
    if (chunk) this.tail = (this.tail + chunk).slice(-half)
  }
  get truncated() { return this.total > this.head.length + this.tail.length }
  toString() {
    if (!this.truncated) return this.head + this.tail
    return `${this.head}\n… [${this.total - this.head.length - this.tail.length} caractères omis] …\n${this.tail}`
  }
}

export interface CommandResult {
  commande: string; repertoire: string; code_retour: number | null; signal: string | null
  stdout: string; stderr: string; delai_depasse: boolean; annule: boolean; tronque: boolean; duree_ms: number
}

/** Exécute une commande avec délai maximal, limite de sortie, annulation et nettoyage du groupe de processus. */
export function runCommand(opts: { command: string; cwd: string; displayCwd?: string; timeoutMs: number; signal?: AbortSignal; cfg?: ToolsConfig; env?: Record<string, string> }): Promise<CommandResult> {
  const cfg = opts.cfg ?? toolsConfig()
  const started = Date.now()
  return new Promise((resolve) => {
    const s = spawnSandboxed(opts.command, opts.cwd, opts.env ?? {}, cfg)
    const out = new BoundedBuffer(cfg.outputMaxBytes)
    const err = new BoundedBuffer(cfg.outputMaxBytes)
    let timedOut = false
    let cancelled = false
    let settled = false
    s.child.stdout?.setEncoding('utf8').on('data', (d: string) => out.push(d))
    s.child.stderr?.setEncoding('utf8').on('data', (d: string) => err.push(d))
    const timer = setTimeout(() => { timedOut = true; killSandboxed(s) }, opts.timeoutMs)
    const onAbort = () => { cancelled = true; killSandboxed(s) }
    if (opts.signal?.aborted) onAbort()
    opts.signal?.addEventListener('abort', onAbort)
    const finish = (code: number | null, sig: string | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
      killSandboxed(s, 'KILL') // nettoie d'éventuels processus orphelins restés dans le groupe
      cleanupPidFile(s.pidFile)
      resolve({
        commande: opts.command, repertoire: opts.displayCwd ?? opts.cwd,
        code_retour: timedOut || cancelled ? null : code, signal: sig,
        stdout: out.toString(), stderr: err.toString(),
        delai_depasse: timedOut, annule: cancelled, tronque: out.truncated || err.truncated,
        duree_ms: Date.now() - started,
      })
    }
    s.child.on('error', (e) => { err.push(`Erreur de lancement : ${e.message}`); finish(127, null) })
    s.child.on('close', (code, sig) => finish(code, sig))
    // Un processus d'arrière-plan peut garder les sorties ouvertes : on termine peu après la fin du processus principal
    s.child.on('exit', (code, sig) => setTimeout(() => finish(code, sig), 500))
  })
}
