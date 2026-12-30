export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { requireOwner } from '@/lib/owner'
import { createAccount } from '@/lib/accounts'

const Body = z.object({
  email: z.string().trim().toLowerCase().email('E-mail invalide').max(200),
  password: z.string().min(8, 'Mot de passe : 8 caractères minimum').max(200),
  name: z.string().trim().max(100).optional(),
  role: z.enum(['user', 'admin']).default('user'),
})

export async function GET() {
  if (!(await requireOwner())) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const users = await prisma.user.findMany({
    orderBy: { createdAt: 'desc' },
    select: { id: true, email: true, name: true, role: true, createdAt: true, workspaceMembers: { select: { role: true, workspace: { select: { id: true, name: true, plan: true } } } } },
  })
  return NextResponse.json({ users })
}

export async function POST(req: Request) {
  const owner = await requireOwner()
  if (!owner) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Requête invalide' }, { status: 400 })
  if (await prisma.user.findUnique({ where: { email: parsed.data.email }, select: { id: true } })) return NextResponse.json({ error: 'Cet e-mail est déjà utilisé' }, { status: 409 })
  const { user, workspace } = await createAccount({ ...parsed.data, signupSource: 'admin' })
  await audit(owner.id, 'gestion.user_created', user.id, { email: user.email, role: user.role, workspaceId: workspace.id })
  return NextResponse.json({ ok: true, id: user.id })
}
