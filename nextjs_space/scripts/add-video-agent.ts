// Ajoute (idempotent) l'agent Vidéo IA aux espaces de travail existants.
import { PrismaClient } from '@prisma/client'
import { VIDEO_AGENT } from '../lib/agents'

const prisma = new PrismaClient()

async function main() {
  const workspaces = await prisma.workspace.findMany({ select: { id: true } })
  let created = 0
  for (const ws of workspaces) {
    const existing = await prisma.agent.findUnique({ where: { slug_workspaceId: { slug: VIDEO_AGENT.slug, workspaceId: ws.id } }, select: { id: true } })
    if (existing) continue
    await prisma.agent.create({ data: { ...VIDEO_AGENT, workspaceId: ws.id } })
    created++
  }
  console.log(`Espaces : ${workspaces.length}, agents Vidéo IA créés : ${created}`)
}

main().catch((e) => { console.error(e); process.exit(1) }).finally(() => prisma.$disconnect())
