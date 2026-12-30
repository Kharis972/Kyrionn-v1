/** Ajoute (sans rien supprimer ni écraser) les agents du studio de production dans tous les espaces existants. Idempotent. */
import { prisma } from '../lib/db'
import { STUDIO_NEW_AGENTS } from '../lib/agents'

async function main() {
  const workspaces = await prisma.workspace.findMany({ select: { id: true } })
  let created = 0
  for (const ws of workspaces) {
    for (const a of STUDIO_NEW_AGENTS) {
      const exists = await prisma.agent.findUnique({ where: { slug_workspaceId: { slug: a.slug, workspaceId: ws.id } }, select: { id: true } })
      if (exists) continue
      await prisma.agent.create({ data: { ...a, workspaceId: ws.id } })
      created++
    }
  }
  console.log(`Espaces : ${workspaces.length} ; agents créés : ${created}`)
}

main().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => prisma.$disconnect())
