import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { toolsConfig, type ToolsConfig } from '../tools/config'

/**
 * Capacités d'exécution RÉELLES, calculées par des contrôles de santé (jamais par une simple variable d'environnement).
 * En production, les outils locaux exigent un worker distant dont le contrôle de santé confirme une isolation forte
 * (conteneur gVisor ou microVM). Le routage des outils vers ce worker n'est pas encore branché : tant qu'il ne l'est pas,
 * la production reste désactivée, avec la cause exacte.
 */
export interface Check { ok: boolean; cause?: string }
export interface ExecutionCapabilities {
  mode: 'local-dev' | 'production'
  worker: Check & { url?: string; isolation?: string }
  isolation: Check & { forte: boolean; type: string }
  filesystem: Check; terminal: Check; git: Check; build: Check; zip: Check; deployment: Check; studio: Check
  verifie_le: string
}

const STRONG = ['gvisor', 'microvm', 'firecracker', 'kata']

/** Signature HMAC des requêtes app → worker (secret partagé KYRIONN_WORKER_SECRET). */
export function signWorker(secret: string, method: string, pathName: string, body: string, ts = Date.now()) {
  const sig = crypto.createHmac('sha256', secret).update(`${ts}.${method}.${pathName}.${body}`).digest('hex')
  return { 'x-kyrionn-ts': String(ts), 'x-kyrionn-signature': sig }
}

function localChecks(cfg: ToolsConfig) {
  const fsCheck: Check = (() => {
    try {
      fs.mkdirSync(cfg.root, { recursive: true })
      const f = path.join(cfg.root, `.health-${process.pid}`)
      fs.writeFileSync(f, 'ok'); const ok = fs.readFileSync(f, 'utf8') === 'ok'; fs.rmSync(f, { force: true })
      return ok ? { ok } : { ok: false, cause: 'Lecture après écriture incohérente' }
    } catch (e) { return { ok: false, cause: `Dossier des espaces non inscriptible : ${(e as Error).message}` } }
  })()
  const bin = (cmd: string, args: string[]): Check => {
    const r = spawnSync(cmd, args, { timeout: 5000, stdio: 'ignore' })
    return r.status === 0 ? { ok: true } : { ok: false, cause: `« ${cmd} » introuvable ou en échec sur cet hôte` }
  }
  return { fs: fsCheck, bash: bin('bash', ['-c', 'echo ok']), git: bin('git', ['--version']), node: bin(process.execPath, ['-v']) }
}

let cache: { at: number; value: ExecutionCapabilities } | null = null

/** Contrôle de santé du worker distant (GET /health signé). */
async function workerHealth(url: string, secret: string): Promise<{ ok: boolean; cause?: string; isolation?: string; routing?: boolean }> {
  try {
    const res = await fetch(`${url.replace(/\/$/, '')}/health`, { headers: signWorker(secret, 'GET', '/health', ''), signal: AbortSignal.timeout(5000) })
    if (!res.ok) return { ok: false, cause: `Worker injoignable : HTTP ${res.status}` }
    const j = await res.json() as { isolation?: string; selfTests?: Record<string, boolean> }
    const failed = Object.entries(j.selfTests ?? {}).filter(([, v]) => !v).map(([k]) => k)
    if (failed.length) return { ok: false, isolation: j.isolation, cause: `Auto-tests du worker en échec : ${failed.join(', ')}` }
    return { ok: true, isolation: j.isolation }
  } catch (e) { return { ok: false, cause: `Worker injoignable : ${(e as Error).message}` } }
}

export async function getExecutionCapabilities(force = false): Promise<ExecutionCapabilities> {
  if (!force && cache && Date.now() - cache.at < 30_000) return cache.value
  const cfg = toolsConfig()
  const prod = process.env.NODE_ENV === 'production'
  const url = process.env.KYRIONN_WORKER_URL ?? ''
  const secret = process.env.KYRIONN_WORKER_SECRET ?? ''
  const now = new Date().toISOString()
  let value: ExecutionCapabilities
  if (prod) {
    const w = !url ? { ok: false, cause: 'Aucun worker d\'exécution isolé configuré (KYRIONN_WORKER_URL absent)' }
      : !secret ? { ok: false, cause: 'KYRIONN_WORKER_SECRET absent : le worker ne peut pas être authentifié' }
      : await workerHealth(url, secret)
    const forte = !!w.ok && STRONG.includes(String(w.isolation ?? '').toLowerCase())
    const isoCause = !w.ok ? 'Pas de worker vérifié : l\'hôte de production n\'offre aucune isolation (ni conteneur ni microVM)'
      : !forte ? `Isolation déclarée par le worker insuffisante : « ${w.isolation ?? 'inconnue'} » (attendu : gVisor ou microVM)`
      : 'Isolation forte confirmée, mais le routage des outils vers le worker n\'est pas encore activé dans cette version'
    const down: Check = { ok: false, cause: isoCause }
    value = { mode: 'production', worker: { ok: !!w.ok, cause: w.cause, url: url || undefined, isolation: w.isolation }, isolation: { ok: false, forte, type: w.isolation ?? 'aucune', cause: isoCause },
      filesystem: down, terminal: down, git: down, build: down, zip: down, deployment: down, studio: down, verifie_le: now }
  } else {
    const l = localChecks(cfg)
    const term: Check = l.bash.ok ? { ok: true } : l.bash
    value = { mode: 'local-dev', worker: { ok: true, cause: 'Exécution locale de développement (pas de worker distant)' },
      isolation: { ok: false, forte: false, type: cfg.sandboxUser ? `utilisateur non privilégié ${cfg.sandboxUser}` : 'aucune', cause: 'Isolation faible : pas de conteneur, pas de limite CPU/RAM, réseau non restreint' },
      filesystem: l.fs, terminal: term, git: l.git.ok && term.ok ? { ok: true } : l.git, build: l.node.ok && term.ok ? { ok: true } : l.node,
      zip: l.fs, deployment: l.fs.ok ? { ok: true, cause: 'Selon les intégrations configurées (Vercel)' } : l.fs, studio: l.fs, verifie_le: now }
  }
  cache = { at: Date.now(), value }
  return value
}

/** Dernière cause connue pour la production (utilisée par availability(), synchrone). */
export function productionBlockReason(): string {
  const c = cache?.value
  if (c?.mode === 'production') return c.isolation.cause ?? 'Aucune isolation forte vérifiée'
  return process.env.KYRIONN_WORKER_URL ? 'Worker configuré, contrôle de santé en attente : aucune isolation forte vérifiée' : 'Aucun worker d\'exécution isolé configuré (KYRIONN_WORKER_URL absent) : l\'hôte de production n\'offre aucune isolation forte'
}
