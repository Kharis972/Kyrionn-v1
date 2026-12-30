export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { automationLimitError } from '@/lib/billing/limits'

const Body = z.object({
  workspaceId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional().nullable(),
  schedule: z.string().trim().max(100).optional().nullable(),
})

export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Données invalides' }, { status: 400 })
  const { workspaceId, name, description, schedule } = parsed.data
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id, workspaceId } })
  if (!member) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const limit = await automationLimitError(workspaceId, { scheduled: !!schedule, activating: false })
  if (limit) return NextResponse.json({ error: limit, upgrade: true }, { status: 402 })
  const automation = await prisma.automation.create({
    data: { workspaceId, name, description: description ?? null, schedule: schedule || null },
  })
  return NextResponse.json({ automation: { ...automation, createdAt: automation.createdAt.toISOString(), updatedAt: automation.updatedAt.toISOString(), lastRunAt: null, nextRunAt: null, jobCount: 0 } })
}
