import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { prisma } from '@/lib/db'
import { decryptSecret } from '@/lib/secrets'

const API = 'https://api.vercel.com'

export class VercelError extends Error {
  constructor(message: string, public status = 0, public logs: string[] = []) { super(message) }
}

export interface VercelCtx { token: string; teamId: string | null; login: string | null }

/** Jeton Vercel déchiffré de l'espace (usage serveur uniquement), ou null. */
export async function loadVercelContext(workspaceId: string): Promise<VercelCtx | null> {
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { vercelTokenEnc: true, vercelLogin: true, vercelTeamId: true } })
  const token = decryptSecret(ws?.vercelTokenEnc, 'vercel')
  return token ? { token, teamId: ws?.vercelTeamId ?? null, login: ws?.vercelLogin ?? null } : null
}

function withTeam(p: string, teamId: string | null) {
  if (!teamId) return p
  return `${p}${p.includes('?') ? '&' : '?'}teamId=${encodeURIComponent(teamId)}`
}

async function vercelApi<T = any>(v: VercelCtx, p: string, init: { method?: string; body?: unknown; raw?: Buffer; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch(`${API}${withTeam(p, v.teamId)}`, {
    method: init.method ?? 'GET',
    signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000),
    headers: { Authorization: `Bearer ${v.token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) },
    body: init.raw ? new Uint8Array(init.raw) : init.body ? JSON.stringify(init.body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const m = data?.error?.message ?? data?.message ?? ''
    const msg = res.status === 401 || res.status === 403 ? `Jeton Vercel refusé ou droits insuffisants (Paramètres → Vercel)${m ? ` : ${m}` : ''}` : `Vercel HTTP ${res.status}${m ? ` : ${m}` : ''}`
    throw new VercelError(msg, res.status)
  }
  return data as T
}

/** Vérifie un jeton et renvoie le compte associé. */
export async function verifyVercelToken(token: string, teamId: string | null) {
  const d = await vercelApi<{ user?: { username?: string; email?: string } }>({ token, teamId, login: null }, '/v2/user')
  return { login: String(d.user?.username ?? d.user?.email ?? '') }
}

const SKIP_DIRS = new Set(['node_modules', '.git', '.next', '.vercel', '.turbo', '.cache', '.svelte-kit', '.nuxt', '.output', '__pycache__', '.venv'])
export const DEPLOY_LIMITS = { files: 5000, fileBytes: 20 * 1024 * 1024, totalBytes: 100 * 1024 * 1024 }

export interface DeployFile { file: string; abs: string; size: number }

/** Fichiers à envoyer : sans dépendances installées, sans Git, sans fichiers .env (les secrets passent par les variables du projet). */
export async function collectDeployFiles(root: string): Promise<{ files: DeployFile[]; ignored: string[] }> {
  const files: DeployFile[] = []
  const ignored: string[] = []
  let total = 0
  async function walk(dir: string) {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name)
      const rel = path.relative(root, abs).split(path.sep).join('/')
      if (e.isSymbolicLink()) { ignored.push(`${rel} (lien symbolique)`); continue }
      if (e.isDirectory()) { if (SKIP_DIRS.has(e.name)) ignored.push(`${rel}/`); else await walk(abs); continue }
      if (!e.isFile()) continue
      if (/^\.env(\..*)?$/.test(e.name) && e.name !== '.env.example') { ignored.push(`${rel} (secrets)`); continue }
      const { size } = await fs.stat(abs)
      if (size > DEPLOY_LIMITS.fileBytes) throw new VercelError(`Fichier trop volumineux pour le déploiement : ${rel} (${Math.round(size / 1048576)} Mo, max ${DEPLOY_LIMITS.fileBytes / 1048576} Mo)`)
      total += size
      if (total > DEPLOY_LIMITS.totalBytes) throw new VercelError(`Projet trop volumineux (plus de ${DEPLOY_LIMITS.totalBytes / 1048576} Mo hors node_modules)`)
      files.push({ file: rel, abs, size })
      if (files.length > DEPLOY_LIMITS.files) throw new VercelError(`Trop de fichiers (plus de ${DEPLOY_LIMITS.files})`)
    }
  }
  await walk(root)
  if (!files.length) throw new VercelError('Dossier vide : rien à déployer')
  return { files, ignored }
}

/** Framework Vercel déduit de package.json (null = site statique ou détection automatique). */
export function detectFramework(pkg: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> } | null): string | null {
  if (!pkg) return null
  const d = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) }
  if (d.next) return 'nextjs'
  if (d['@remix-run/react']) return 'remix'
  if (d['@sveltejs/kit']) return 'sveltekit'
  if (d.nuxt) return 'nuxtjs'
  if (d.astro) return 'astro'
  if (d['@angular/core']) return 'angular'
  if (d['react-scripts']) return 'create-react-app'
  if (d.vite) return 'vite'
  return null
}

export function projectSlug(name: string) {
  return name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9-]+/g, '-').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '').slice(0, 90) || 'projet-kyrionn'
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]) }))
}

export interface DeployResult { id: string; url: string; production_url: string | null; etat: string; framework: string | null; fichiers: number; ignores: string[]; variables: string[]; journaux?: string[] }

/** Déploie un dossier sur Vercel : projet (créé si absent), variables d'environnement, envoi des fichiers, construction, attente du résultat. */
export async function deployToVercel(v: VercelCtx, o: { dir: string; name: string; env: Record<string, string>; production: boolean; signal?: AbortSignal; waitMs?: number }): Promise<DeployResult> {
  const name = projectSlug(o.name)
  const { files, ignored } = await collectDeployFiles(o.dir)
  const pkg = await fs.readFile(path.join(o.dir, 'package.json'), 'utf8').then((t) => JSON.parse(t)).catch(() => null)
  const framework = detectFramework(pkg)
  try { await vercelApi(v, '/v11/projects', { method: 'POST', body: { name, framework }, signal: o.signal }) } catch (e) { if (!(e instanceof VercelError) || e.status !== 409) throw e }
  const keys = Object.keys(o.env)
  if (keys.length) await vercelApi(v, `/v10/projects/${encodeURIComponent(name)}/env?upsert=true`, { method: 'POST', signal: o.signal, body: keys.map((key) => ({ key, value: o.env[key], type: 'encrypted', target: ['production', 'preview', 'development'] })) })
  const manifest: { file: string; sha: string; size: number }[] = []
  await pool(files, 8, async (f) => {
    const buf = await fs.readFile(f.abs)
    const sha = crypto.createHash('sha1').update(buf).digest('hex')
    await vercelApi(v, '/v2/files', { method: 'POST', raw: buf, signal: o.signal, headers: { 'Content-Type': 'application/octet-stream', 'x-vercel-digest': sha } })
    manifest.push({ file: f.file, sha, size: f.size })
  })
  const dep = await vercelApi<{ id: string; url: string; readyState?: string }>(v, '/v13/deployments?skipAutoDetectionConfirmation=1', {
    method: 'POST', signal: o.signal,
    body: { name, project: name, files: manifest, ...(o.production ? { target: 'production' } : {}), projectSettings: { framework } },
  })
  const deadline = Date.now() + (o.waitMs ?? 10 * 60_000)
  let state = dep.readyState ?? 'QUEUED'
  let info: any = dep
  while (!['READY', 'ERROR', 'CANCELED'].includes(state) && Date.now() < deadline) {
    if (o.signal?.aborted) throw new VercelError('Déploiement interrompu (annulation)')
    await new Promise((r) => setTimeout(r, 4000))
    info = await vercelApi(v, `/v13/deployments/${dep.id}`, { signal: o.signal })
    state = info.readyState ?? state
  }
  const aliases: string[] = Array.isArray(info.alias) ? info.alias : []
  const result: DeployResult = {
    id: dep.id, url: `https://${info.url ?? dep.url}`, production_url: o.production ? `https://${aliases[0] ?? `${name}.vercel.app`}` : null,
    etat: state, framework, fichiers: manifest.length, ignores: ignored.slice(0, 30), variables: keys,
  }
  if (state === 'ERROR' || state === 'CANCELED') {
    const events = await vercelApi<any[]>(v, `/v3/deployments/${dep.id}/events?builds=1&limit=200`).catch(() => [])
    const lines = (Array.isArray(events) ? events : []).map((e) => String(e?.payload?.text ?? e?.text ?? '')).filter(Boolean)
    throw new VercelError(`La construction a échoué sur Vercel (état ${state})`, 0, lines.slice(-60))
  }
  return result
}
