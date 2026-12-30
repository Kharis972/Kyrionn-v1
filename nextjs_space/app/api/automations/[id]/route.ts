export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { automationLimitError } from '@/lib/billing/limits'

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const { id } = await params
  const body = await req.json()
  const auto = await prisma.automation.findUnique({ where: { id }, include: { workspace: { include: { members: true } } } })
  if (!auto) return NextResponse.json({ error: 'Non trouvé' }, { status: 404 })
  const isMember = (auto.workspace?.members ?? []).some((m: any) => m.userId === session.user.id)
  if (!isMember) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  if (typeof body?.enabled !== 'boolean') return NextResponse.json({ error: 'Champ enabled requis' }, { status: 400 })
  if (body.enabled && !auto.enabled) {
    const limit = await automationLimitError(auto.workspaceId, { scheduled: !!auto.schedule, activating: true, excludeId: id })
    if (limit) return NextResponse.json({ error: limit, upgrade: true }, { status: 402 })
  }
  const updated = await prisma.automation.update({ where: { id }, data: { enabled: body.enabled } })
  return NextResponse.json({ automation: updated })
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const { id } = await params
  const auto = await prisma.automation.findUnique({ where: { id }, include: { workspace: { include: { members: true } } } })
  if (!auto) return NextResponse.json({ error: 'Non trouvé' }, { status: 404 })
  const isMember = (auto.workspace?.members ?? []).some((m: any) => m.userId === session.user.id)
  if (!isMember) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  await prisma.automation.delete({ where: { id } })
  return NextResponse.json({ success: true })
}
