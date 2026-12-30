export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { getProviderChain } from '@/lib/llm'
import { takePending } from '@/lib/tools/loop'
import { resolveEnabledTools, sessionInfo, streamToolRun, workspaceForTools } from '@/lib/tools/server'

/** Réponse de l'utilisateur à une demande de confirmation : reprend la boucle d'outils là où elle s'était arrêtée. */
export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const { pendingId, approve } = (await req.json().catch(() => ({}))) ?? {}
  if (typeof pendingId !== 'string' || typeof approve !== 'boolean') return NextResponse.json({ error: 'Requête invalide' }, { status: 400 })
  const p = takePending(pendingId, session.user.id)
  if (!p) return NextResponse.json({ error: 'Demande de confirmation expirée ou déjà traitée' }, { status: 410 })
  // Les droits sont revérifiés au moment de la reprise (le rôle a pu changer)
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id, workspaceId: p.workspaceId }, select: { role: true } })
  if (!member) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const { groups, enabled } = resolveEnabledTools(member.role, p.enabled)
  const call = p.state.pendingCalls[0]
  if (!call) return NextResponse.json({ error: 'Aucune action en attente' }, { status: 409 })
  const chain = await getProviderChain(p.workspaceId)
  const wsDir = workspaceForTools(p.workspaceId, enabled)
  return streamToolRun({
    req, userId: session.user.id, workspaceId: p.workspaceId, conversationId: p.conversationId, chain, enabled, wsDir,
    state: p.state, decisions: { [call.id]: approve }, sessionInfo: sessionInfo(groups, enabled, wsDir),
  })
}
