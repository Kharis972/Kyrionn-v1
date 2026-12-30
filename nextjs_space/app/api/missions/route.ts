export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { runMission } from '@/lib/orchestrator'
import { assertCanConsume, QuotaError } from '@/lib/billing/usage'
import { rateLimit } from '@/lib/rate-limit'
import { log } from '@/lib/logger'

const Body = z.object({ query: z.string().trim().min(5, 'Décrivez la mission (5 caractères minimum)').max(8000) })

/** Lance une mission multi-agents (exécution asynchrone, progression persistée). */
export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  if (!rateLimit(`mission:${session.user.id}`, 5, 60_000)) return NextResponse.json({ error: 'Trop de missions lancées, réessayez dans une minute' }, { status: 429 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 })
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id }, orderBy: { createdAt: 'asc' } })
  if (!member) return NextResponse.json({ error: 'Aucun espace de travail' }, { status: 403 })
  try {
    await assertCanConsume(member.workspaceId, { mission: true })
  } catch (e) {
    if (e instanceof QuotaError) return NextResponse.json({ error: e.message, code: e.code, upgrade: true }, { status: 402 })
    throw e
  }
  const ex = await prisma.agentExecution.create({ data: { workspaceId: member.workspaceId, title: parsed.data.query.slice(0, 80), query: parsed.data.query, status: 'pending' } })
  runMission(ex.id).catch((e) => log('error', 'mission.unhandled', { executionId: ex.id, error: (e as Error).message }))
  return NextResponse.json({ id: ex.id }, { status: 202 })
}
