export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { requireOwner } from '@/lib/owner'
import { createWorkspaceFor } from '@/lib/accounts'

const Body = z.object({ name: z.string().trim().min(1, 'Nom requis').max(100), ownerId: z.string().min(1, 'Propriétaire requis') })

export async function GET() {
  if (!(await requireOwner())) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const workspaces = await prisma.workspace.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, name: true, plan: true, billingInterval: true, subscriptionStatus: true, currentPeriodEnd: true, purchasedCredits: true, extraSeats: true, stripeSubscriptionId: true, createdAt: true,
      members: { select: { role: true, user: { select: { id: true, email: true } } } },
      _count: { select: { payments: true, conversations: true } },
    },
  })
  return NextResponse.json({ workspaces })
}

export async function POST(req: Request) {
  const owner = await requireOwner()
  if (!owner) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Requête invalide' }, { status: 400 })
  if (!(await prisma.user.findUnique({ where: { id: parsed.data.ownerId }, select: { id: true } }))) return NextResponse.json({ error: 'Propriétaire introuvable' }, { status: 404 })
  const ws = await createWorkspaceFor(parsed.data.ownerId, parsed.data.name)
  await audit(owner.id, 'gestion.workspace_created', ws.id, parsed.data)
  return NextResponse.json({ ok: true, id: ws.id })
}
