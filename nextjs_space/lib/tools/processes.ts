import net from 'node:net'
import crypto from 'node:crypto'
import { spawnSandboxed, killSandboxed, cleanupPidFile, type SandboxSpawn } from './exec'
import { toolsConfig, type ToolsConfig } from './config'
import { ToolError } from './workspace-fs'

export type ProcessStatus = 'en_cours' | 'arrete' | 'termine' | 'echec'

interface ManagedProcess {
  id: string; workspaceId: string; conversationId: string | null; userId: string
  command: string; cwd: string; port: number; status: ProcessStatus; exitCode: number | null
  startedAt: number; stoppedAt: number | null; logs: string[]; logChars: number
  spawn: SandboxSpawn; lifetimeTimer: NodeJS.Timeout
}

const g = globalThis as unknown as { __kyProcs?: Map<string, ManagedProcess>; __kyProcsHook?: boolean }
const store: Map<string, ManagedProcess> = (g.__kyProcs ??= new Map())
if (!g.__kyProcsHook) {
  g.__kyProcsHook = true
  const all = () => { for (const p of store.values()) if (p.status === 'en_cours') killSandboxed(p.spawn) }
  process.once('exit', all)
}

const MAX_LOG_CHARS = 100_000

function pushLog(p: ManagedProcess, chunk: string) {
  for (const line of chunk.split(/\r?\n/)) {
    if (!line) continue
    p.logs.push(line.slice(0, 2000))
    p.logChars += line.length
  }
  while (p.logChars > MAX_LOG_CHARS && p.logs.length) p.logChars -= p.logs.shift()!.length
}

function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer().once('error', () => resolve(false)).once('listening', () => srv.close(() => resolve(true)))
    srv.listen(port, '127.0.0.1')
  })
}

async function allocatePort(cfg: ToolsConfig): Promise<number> {
  const used = new Set([...store.values()].filter((p) => p.status === 'en_cours').map((p) => p.port))
  for (let port = cfg.portRange[0]; port <= cfg.portRange[1]; port++) {
    if (!used.has(port) && (await portFree(port))) return port
  }
  throw new ToolError('Aucun port local disponible pour un nouveau serveur', 'limite')
}

function portOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect({ port, host: '127.0.0.1' })
    const done = (v: boolean) => { s.destroy(); resolve(v) }
    s.setTimeout(800, () => done(false)).once('connect', () => done(true)).once('error', () => done(false))
  })
}

function view(p: ManagedProcess) {
  return {
    id: p.id, commande: p.command, repertoire: p.cwd, port: p.port, etat: p.status, code_retour: p.exitCode,
    demarre_le: new Date(p.startedAt).toISOString(), arrete_le: p.stoppedAt ? new Date(p.stoppedAt).toISOString() : null,
    conversationId: p.conversationId,
  }
}

export async function startProcess(o: { workspaceId: string; conversationId: string | null; userId: string; command: string; cwd: string; displayCwd: string; cfg?: ToolsConfig }) {
  const cfg = o.cfg ?? toolsConfig()
  const running = [...store.values()].filter((p) => p.workspaceId === o.workspaceId && p.status === 'en_cours')
  if (running.length >= cfg.maxProcessesPerWorkspace) throw new ToolError(`Limite atteinte : ${cfg.maxProcessesPerWorkspace} processus persistants par espace. Arrêtez-en un d'abord.`, 'limite')
  const port = await allocatePort(cfg)
  const s = spawnSandboxed(o.command, o.cwd, { PORT: String(port), HOST: '127.0.0.1', HOSTNAME: '127.0.0.1' }, cfg)
  const id = `proc_${crypto.randomBytes(5).toString('hex')}`
  const p: ManagedProcess = {
    id, workspaceId: o.workspaceId, conversationId: o.conversationId, userId: o.userId, command: o.command, cwd: o.displayCwd,
    port, status: 'en_cours', exitCode: null, startedAt: Date.now(), stoppedAt: null, logs: [], logChars: 0, spawn: s,
    lifetimeTimer: setTimeout(() => { pushLog(p, '[KYRIONN] Durée de vie maximale atteinte : arrêt automatique'); stop(p) }, cfg.processMaxLifetimeMs),
  }
  s.child.stdout?.setEncoding('utf8').on('data', (d: string) => pushLog(p, d))
  s.child.stderr?.setEncoding('utf8').on('data', (d: string) => pushLog(p, d))
  s.child.on('error', (e) => { pushLog(p, `[KYRIONN] Erreur de lancement : ${e.message}`); p.status = 'echec' })
  s.child.on('exit', (code) => {
    clearTimeout(p.lifetimeTimer)
    if (p.status === 'en_cours') { p.status = code === 0 ? 'termine' : 'echec'; p.exitCode = code; p.stoppedAt = Date.now() }
    killSandboxed(s) // aucun sous-processus ne doit survivre au processus principal
    cleanupPidFile(s.pidFile)
  })
  store.set(id, p)
  return view(p)
}

function stop(p: ManagedProcess) {
  if (p.status === 'en_cours') { p.status = 'arrete'; p.stoppedAt = Date.now() }
  clearTimeout(p.lifetimeTimer)
  killSandboxed(p.spawn, 'TERM')
  setTimeout(() => killSandboxed(p.spawn, 'KILL'), 1500)
}

function get(workspaceId: string, id: string) {
  const p = store.get(id)
  if (!p || p.workspaceId !== workspaceId) throw new ToolError(`Processus « ${id} » introuvable dans cet espace`, 'introuvable')
  return p
}

export async function processStatus(workspaceId: string, id: string, lines = 80) {
  const p = get(workspaceId, id)
  const pret = p.status === 'en_cours' ? await portOpen(p.port) : false
  return { ...view(p), pret, journaux: p.logs.slice(-Math.min(Math.max(lines, 1), 400)).join('\n') }
}

export function stopProcess(workspaceId: string, id: string) {
  const p = get(workspaceId, id)
  stop(p)
  return view(p)
}

export function listProcesses(workspaceId: string) {
  return [...store.values()].filter((p) => p.workspaceId === workspaceId).sort((a, b) => b.startedAt - a.startedAt).slice(0, 20).map(view)
}

/** Processus en cours retrouvé par identifiant (pour le proxy d'aperçu, qui vérifie ensuite l'appartenance à l'espace). */
export function findRunningProcess(id: string): { workspaceId: string; port: number } | null {
  const p = store.get(id)
  return p && p.status === 'en_cours' ? { workspaceId: p.workspaceId, port: p.port } : null
}

/** Arrête les processus d'une liste (nettoyage en cas d'erreur de la boucle). */
export function stopMany(ids: string[]) {
  for (const id of ids) { const p = store.get(id); if (p) stop(p) }
}

/** Requête HTTP locale vers un serveur de la session : seul accès local autorisé, limité aux ports des processus de l'espace. */
export async function testServer(workspaceId: string, id: string, pathname = '/') {
  const p = get(workspaceId, id)
  if (p.status !== 'en_cours') throw new ToolError(`Le processus ${id} n'est pas en cours (état : ${p.status})`, 'arrete')
  const safePath = pathname.startsWith('/') ? pathname : `/${pathname}`
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 15_000)
  const started = Date.now()
  try {
    const res = await fetch(`http://127.0.0.1:${p.port}${safePath}`, { signal: ctrl.signal, redirect: 'manual' })
    const body = await res.text()
    return { url: `http://127.0.0.1:${p.port}${safePath}`, statut_http: res.status, type: res.headers.get('content-type'), duree_ms: Date.now() - started, extrait: body.slice(0, 4000), tronque: body.length > 4000 }
  } catch (e) {
    const msg = (e as Error).name === 'AbortError' ? 'délai dépassé (15 s)' : (e as Error).message
    throw new ToolError(`Le serveur ne répond pas sur le port ${p.port} : ${msg}`, 'injoignable')
  } finally { clearTimeout(timer) }
}
