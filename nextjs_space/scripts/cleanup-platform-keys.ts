/**
 * Retire de la base les copies en clair de la clé plateforme (anciens seeds). Idempotent.
 * Cible : toute ligne dont la clé = clé plateforme actuelle, et les fournisseurs seedés « Abacus RouteLLM »
 * sur un hôte Abacus (y compris si la clé plateforme a été renouvelée depuis).
 */
import { PrismaClient } from '@prisma/client'

const HOSTS = new Set(['apps.abacus.ai', 'routellm.abacus.ai'])

async function main() {
  const prisma = new PrismaClient()
  const key = process.env.ABACUSAI_API_KEY
  if (!key) throw new Error('ABACUSAI_API_KEY absente')
  const byKey = await prisma.aiProvider.updateMany({ where: { apiKey: key }, data: { apiKey: null } })
  const seeded = await prisma.aiProvider.findMany({ where: { name: 'Abacus RouteLLM', NOT: { apiKey: null } }, select: { id: true, baseUrl: true } })
  const ids = seeded.filter((p) => { try { return HOSTS.has(new URL(p.baseUrl).hostname) } catch { return false } }).map((p) => p.id)
  const bySeed = ids.length ? await prisma.aiProvider.updateMany({ where: { id: { in: ids } }, data: { apiKey: null } }) : { count: 0 }
  console.log(`Fournisseurs nettoyés : ${byKey.count} (clé actuelle) + ${bySeed.count} (seeds Abacus)`)
  await prisma.$disconnect()
}
main().catch((e) => { console.error(e); process.exit(1) })
