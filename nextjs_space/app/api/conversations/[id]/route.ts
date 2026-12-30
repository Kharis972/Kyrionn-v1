export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const { id } = await params
  const conv = await prisma.conversation.findUnique({ where: { id } })
  if (!conv || conv.userId !== session.user.id) return NextResponse.json({ error: 'Non trouvé' }, { status: 404 })
  await prisma.conversation.delete({ where: { id } })
  return NextResponse.json({ success: true })
}
