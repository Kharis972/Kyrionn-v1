import { prisma } from '@/lib/db'
import { decryptSecret } from '@/lib/secrets'

const API = 'https://api.github.com'

export class GithubError extends Error {
  constructor(message: string, public status = 0) { super(message) }
}

/** Jeton GitHub déchiffré de l'espace (usage serveur uniquement), ou null. */
export async function getGithubToken(workspaceId: string): Promise<string | null> {
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { githubTokenEnc: true } })
  return decryptSecret(ws?.githubTokenEnc)
}

/** Contexte Git d'une exécution d'outils : jeton de l'espace + identité des commits (adresse GitHub « noreply » si possible). */
export async function loadGitContext(workspaceId: string, userId: string) {
  const [ws, user] = await Promise.all([
    prisma.workspace.findUnique({ where: { id: workspaceId }, select: { githubTokenEnc: true, githubLogin: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } }),
  ])
  const login = ws?.githubLogin ?? null
  const token = decryptSecret(ws?.githubTokenEnc)
  const name = user?.name?.trim() || login || 'KYRIONN'
  const email = login ? `${login}@users.noreply.github.com` : user?.email || 'agents@kyrionn-v1.com'
  return { token, login: token ? login : null, identity: { name, email } }
}

/** Appel à l'API GitHub avec le jeton de l'espace (jamais transmis au navigateur ni au modèle). */
export async function githubApi<T = any>(token: string, path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: init.method ?? 'GET',
    signal: init.signal ?? AbortSignal.timeout(20_000),
    headers: {
      Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'KYRIONN',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const detail = Array.isArray(data?.errors) ? data.errors.map((e: any) => e?.message ?? e?.code).filter(Boolean).join(' ; ') : ''
    const msg = res.status === 401 ? 'Jeton GitHub invalide ou expiré (Paramètres → GitHub)'
      : res.status === 403 ? `Accès refusé par GitHub (droits du jeton insuffisants ou limite atteinte)${data?.message ? ` : ${data.message}` : ''}`
      : res.status === 404 ? 'Introuvable sur GitHub (ou le jeton n\'y a pas accès)'
      : `GitHub HTTP ${res.status}${data?.message ? ` : ${data.message}` : ''}${detail ? ` (${detail})` : ''}`
    throw new GithubError(msg, res.status)
  }
  return data as T
}

/** Vérifie un jeton : renvoie le compte GitHub associé et les droits déclarés. */
export async function verifyGithubToken(token: string) {
  const res = await fetch(`${API}/user`, { headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': 'KYRIONN' }, signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new GithubError(res.status === 401 ? 'Jeton GitHub refusé (invalide ou expiré)' : `GitHub HTTP ${res.status}`, res.status)
  const u = await res.json()
  return { login: String(u.login ?? ''), name: u.name ? String(u.name) : null, scopes: res.headers.get('x-oauth-scopes') }
}
