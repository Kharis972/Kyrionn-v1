// Vérification en lecture seule de la base configurée (DATABASE_URL).
import { prisma } from '../lib/db'
import bcrypt from 'bcryptjs'

async function main() {
  const users = await prisma.user.findMany({
    select: { id: true, hashedPassword: true, workspaceMembers: { select: { workspace: { select: { id: true, _count: { select: { agents: true, conversations: true, executions: true, providers: true } } } } } } },
  })
  for (const u of users) {
    const ws = u.workspaceMembers[0]?.workspace
    console.log(`user ${u.id.slice(0, 8)} bcrypt=${/^\$2[aby]\$/.test(u.hashedPassword ?? '')} workspace=${!!ws}`, ws?._count)
  }
  const test = await prisma.user.findUnique({ where: { email: process.env.SEED_ADMIN_EMAIL ?? '' } })
  console.log('test login password ok:', test?.hashedPassword ? await bcrypt.compare(process.env.SEED_ADMIN_PASSWORD ?? '', test.hashedPassword) : false)
  const conv = await prisma.conversation.findFirst({ where: { NOT: { userId: test?.id } }, include: { _count: { select: { messages: true } } } })
  console.log('imported conversation:', conv?.title, conv?._count)
}

main().catch((e) => { console.error(e); process.exit(1) }).finally(() => prisma.$disconnect())
