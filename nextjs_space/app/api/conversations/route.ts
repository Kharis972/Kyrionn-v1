export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'

export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const body = await req.json()
  const { workspaceId } = body ?? {}
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id, workspaceId } })
  if (!member) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const conversation = await prisma.conversation.create({
    data: { title: 'Nouvelle conversation', userId: session.user.id, workspaceId },
  })
  return NextResponse.json({ conversation: { id: conversation.id, title: conversation.title, updatedAt: conversation.updatedAt.toISOString() } })
}

export async function GET(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const { searchParams } = new URL(req.url)
  const workspaceId = searchParams.get('workspaceId') ?? ''
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id, workspaceId } })
  if (!member) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const conversations = await prisma.conversation.findMany({
    where: { workspaceId, archived: false },
    orderBy: { updatedAt: 'desc' },
    take: 50,
  })
  return NextResponse.json({ conversations })
}
