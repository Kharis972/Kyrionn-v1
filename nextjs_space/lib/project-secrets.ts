import { prisma } from '@/lib/db'
import { decryptSecret, encryptSecret } from '@/lib/secrets'

/** Nom de variable d'environnement accepté dans le coffre (ex. NEXT_PUBLIC_SUPABASE_URL). */
export const SECRET_NAME_RE = /^[A-Z][A-Z0-9_]{1,63}$/
export const MAX_SECRETS = 50

export async function listSecretNames(workspaceId: string) {
  return prisma.projectSecret.findMany({ where: { workspaceId }, select: { name: true, updatedAt: true }, orderBy: { name: 'asc' } })
}

/** Valeurs déchiffrées (serveur uniquement : jamais envoyées au modèle ni au navigateur). */
export async function loadSecrets(workspaceId: string): Promise<Record<string, string>> {
  const rows = await prisma.projectSecret.findMany({ where: { workspaceId }, select: { name: true, valueEnc: true } })
  const out: Record<string, string> = {}
  for (const r of rows) { const v = decryptSecret(r.valueEnc, 'project-secret'); if (v !== null) out[r.name] = v }
  return out
}

export async function saveSecret(workspaceId: string, name: string, value: string) {
  const valueEnc = encryptSecret(value, 'project-secret')
  return prisma.projectSecret.upsert({ where: { workspaceId_name: { workspaceId, name } }, create: { workspaceId, name, valueEnc }, update: { valueEnc }, select: { name: true, updatedAt: true } })
}

export async function deleteSecret(workspaceId: string, name: string) {
  const row = await prisma.projectSecret.findUnique({ where: { workspaceId_name: { workspaceId, name } }, select: { id: true } })
  if (row) await prisma.projectSecret.delete({ where: { id: row.id } })
  return !!row
}
