export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const { id } = await params
  const conv = await prisma.conversation.findUnique({ where: { id } })
  if (!conv || conv.userId !== session.user.id) return NextResponse.json({ error: 'Non trouvé' }, { status: 404 })
  const messages = await prisma.message.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: 'asc' },
  })
  return NextResponse.json({ messages: messages.map((m: any) => ({ id: m.id, role: m.role, content: m.content, agentId: m.agentId })) })
}
