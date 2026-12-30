export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { rateLimit } from '@/lib/rate-limit'
import { encryptSecret } from '@/lib/secrets'
import { verifyVercelToken, VercelError } from '@/lib/vercel'

/** Jeton Vercel de l'espace (mise en ligne des projets créés par les agents). Chiffré, jamais renvoyé. */
async function memberOf(userId: string, workspaceId?: string | null) {
  return prisma.workspaceMember.findFirst({
    where: { userId, ...(workspaceId ? { workspaceId } : {}) },
    orderBy: { createdAt: 'asc' },
    select: { role: true, workspaceId: true, workspace: { select: { vercelLogin: true, vercelTokenEnc: true, vercelTeamId: true } } },
  })
}
const privileged = (role: string) => role === 'owner' || role === 'admin'

export async function GET(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const m = await memberOf(session.user.id, new URL(req.url).searchParams.get('workspaceId'))
  if (!m) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const connected = !!m.workspace.vercelTokenEnc
  return NextResponse.json({ connected, login: connected ? m.workspace.vercelLogin : null, teamId: connected ? m.workspace.vercelTeamId : null, canEdit: privileged(m.role) })
}

const Body = z.object({
  token: z.string().trim().min(20, 'Jeton trop court').max(400),
  teamId: z.string().trim().max(80).regex(/^[A-Za-z0-9_-]*$/, 'Équipe invalide').optional(),
  workspaceId: z.string().max(60).optional(),
})

export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  if (!rateLimit(`vercel:${session.user.id}`, 10, 60_000)) return NextResponse.json({ error: 'Trop de requêtes' }, { status: 429 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Données invalides' }, { status: 400 })
  const m = await memberOf(session.user.id, parsed.data.workspaceId)
  if (!m) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  if (!privileged(m.role)) return NextResponse.json({ error: 'Réservé aux propriétaires et administrateurs' }, { status: 403 })
  const teamId = parsed.data.teamId || null
  try {
    const info = await verifyVercelToken(parsed.data.token, teamId)
    await prisma.workspace.update({ where: { id: m.workspaceId }, data: { vercelTokenEnc: encryptSecret(parsed.data.token, 'vercel'), vercelLogin: info.login || 'compte Vercel', vercelTeamId: teamId } })
    await audit(session.user.id, 'vercel.connexion', m.workspaceId, { login: info.login, equipe: teamId })
    return NextResponse.json({ connected: true, login: info.login, teamId })
  } catch (e) {
    if (e instanceof VercelError) return NextResponse.json({ error: e.message }, { status: 400 })
    console.error('[vercel]', e)
    return NextResponse.json({ error: 'Vérification du jeton impossible' }, { status: 502 })
  }
}

export async function DELETE(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const m = await memberOf(session.user.id, new URL(req.url).searchParams.get('workspaceId'))
  if (!m) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  if (!privileged(m.role)) return NextResponse.json({ error: 'Réservé aux propriétaires et administrateurs' }, { status: 403 })
  await prisma.workspace.update({ where: { id: m.workspaceId }, data: { vercelTokenEnc: null, vercelLogin: null, vercelTeamId: null } })
  await audit(session.user.id, 'vercel.deconnexion', m.workspaceId)
  return NextResponse.json({ connected: false, login: null })
}
