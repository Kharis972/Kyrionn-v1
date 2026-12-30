export const dynamic = 'force-dynamic'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { findRunningProcess } from '@/lib/tools/processes'
import { filterCookies, previewPrefix, rewriteHtml } from '@/lib/tools/preview'

/**
 * Aperçu d'un serveur lancé par KYRIONN (outil lancer_processus) : relais HTTP authentifié vers 127.0.0.1:<port>.
 * Accès réservé aux owner/admin de l'espace du processus (mêmes droits que les outils locaux).
 */
const HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'te', 'trailer', 'upgrade', 'proxy-authorization', 'proxy-authenticate', 'host', 'content-length', 'content-encoding', 'cookie', 'x-frame-options', 'content-security-policy'])

function page(status: number, message: string) {
  return new Response(`<!doctype html><meta charset="utf-8"><title>Aperçu KYRIONN</title><body style="font-family:system-ui;background:#0b0b12;color:#e5e5f0;display:grid;place-items:center;min-height:100vh;margin:0"><div style="max-width:480px;text-align:center"><h1 style="font-size:18px">Aperçu indisponible</h1><p style="opacity:.8">${message}</p></div></body>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
}

async function handler(req: Request, { params }: { params: Promise<{ procId: string; path?: string[] }> }) {
  const { procId, path = [] } = await params
  const session = await auth()
  if (!session?.user?.id) return page(401, 'Connectez-vous à KYRIONN pour voir cet aperçu.')
  const proc = /^proc_[a-f0-9]{10}$/.test(procId) ? findRunningProcess(procId) : null
  if (!proc) return page(404, 'Ce serveur n\'est plus en cours d\'exécution. Relancez-le depuis l\'assistant.')
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id, workspaceId: proc.workspaceId }, select: { role: true } })
  if (!member || !['owner', 'admin'].includes(member.role)) return page(403, 'Accès réservé aux propriétaires et administrateurs de l\'espace.')

  const url = new URL(req.url)
  const prefix = previewPrefix(procId)
  const target = `http://127.0.0.1:${proc.port}/${path.map(encodeURIComponent).join('/')}${url.search}`
  const headers = new Headers()
  req.headers.forEach((v, k) => { if (!HOP.has(k.toLowerCase()) && !k.toLowerCase().startsWith('x-forwarded')) headers.set(k, v) })
  const cookies = filterCookies(req.headers.get('cookie'))
  if (cookies) headers.set('cookie', cookies)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 30_000)
  let res: Response
  try {
    res = await fetch(target, {
      method: req.method, headers, redirect: 'manual', signal: ctrl.signal,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : await req.arrayBuffer(),
    })
  } catch (e) {
    clearTimeout(timer)
    return page(502, `Le serveur ne répond pas sur le port ${proc.port} (${(e as Error).name === 'AbortError' ? 'délai dépassé' : 'connexion refusée'}). Il démarre peut-être encore.`)
  }
  clearTimeout(timer)
  const out = new Headers()
  res.headers.forEach((v, k) => { if (!HOP.has(k.toLowerCase()) && k.toLowerCase() !== 'set-cookie') out.set(k, v) })
  for (const c of res.headers.getSetCookie?.() ?? []) out.append('set-cookie', c.replace(/;\s*path=[^;]*/i, '') + `; Path=${prefix}`)
  const loc = res.headers.get('location')
  if (loc) {
    const l = new URL(loc, `http://127.0.0.1:${proc.port}/`)
    out.set('location', l.host === `127.0.0.1:${proc.port}` || l.hostname === 'localhost' ? `${prefix}${l.pathname.replace(/^\//, '')}${l.search}` : loc)
  }
  out.set('Cache-Control', 'no-store')
  if ((res.headers.get('content-type') ?? '').includes('text/html') && req.method !== 'HEAD') {
    return new Response(rewriteHtml(await res.text(), prefix), { status: res.status, headers: out })
  }
  return new Response(req.method === 'HEAD' ? null : res.body, { status: res.status, headers: out })
}

export { handler as GET, handler as POST, handler as PUT, handler as PATCH, handler as DELETE, handler as HEAD, handler as OPTIONS }
