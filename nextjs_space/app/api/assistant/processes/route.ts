export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { availability } from '@/lib/tools/config'
import { stopProcess } from '@/lib/tools/processes'
import { ToolError } from '@/lib/tools/workspace-fs'

/** Arrêt manuel d'un processus persistant depuis l'interface. */
export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const { workspaceId, id } = (await req.json().catch(() => ({}))) ?? {}
  if (typeof workspaceId !== 'string' || typeof id !== 'string') return NextResponse.json({ error: 'Requête invalide' }, { status: 400 })
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id, workspaceId }, select: { role: true } })
  if (!member) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  if (!availability(member.role).find((g) => g.group === 'terminal')?.available) return NextResponse.json({ error: 'Terminal indisponible pour votre rôle' }, { status: 403 })
  try {
    const r = stopProcess(workspaceId, id)
    await audit(session.user.id, 'outil.arreter_serveur.manuel', workspaceId, { id })
    return NextResponse.json({ ok: true, processus: r })
  } catch (e) {
    return NextResponse.json({ error: e instanceof ToolError ? e.message : 'Erreur' }, { status: 404 })
  }
}
