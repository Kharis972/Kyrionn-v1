export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { rateLimit } from '@/lib/rate-limit'
import { listSecretNames, saveSecret, deleteSecret, SECRET_NAME_RE, MAX_SECRETS } from '@/lib/project-secrets'

/** Coffre de secrets de projet (clés Stripe, Supabase, OpenAI… des projets livrés). Les valeurs ne sont jamais renvoyées. */
async function memberOf(userId: string, workspaceId?: string | null) {
  return prisma.workspaceMember.findFirst({ where: { userId, ...(workspaceId ? { workspaceId } : {}) }, orderBy: { createdAt: 'asc' }, select: { role: true, workspaceId: true } })
}
const privileged = (role: string) => role === 'owner' || role === 'admin'

export async function GET(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const m = await memberOf(session.user.id, new URL(req.url).searchParams.get('workspaceId'))
  if (!m) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const rows = await listSecretNames(m.workspaceId)
  return NextResponse.json({ secrets: rows.map((r) => ({ name: r.name, updatedAt: r.updatedAt })), canEdit: privileged(m.role), max: MAX_SECRETS })
}

const Body = z.object({
  name: z.string().trim().regex(SECRET_NAME_RE, 'Nom invalide : majuscules, chiffres et _ (ex. STRIPE_SECRET_KEY)'),
  value: z.string().min(1, 'Valeur requise').max(10_000, 'Valeur trop longue'),
  workspaceId: z.string().max(60).optional(),
})

export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  if (!rateLimit(`secrets:${session.user.id}`, 30, 60_000)) return NextResponse.json({ error: 'Trop de requêtes' }, { status: 429 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Données invalides' }, { status: 400 })
  const m = await memberOf(session.user.id, parsed.data.workspaceId)
  if (!m) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  if (!privileged(m.role)) return NextResponse.json({ error: 'Réservé aux propriétaires et administrateurs' }, { status: 403 })
  const existing = await listSecretNames(m.workspaceId)
  if (!existing.some((s) => s.name === parsed.data.name) && existing.length >= MAX_SECRETS) return NextResponse.json({ error: `Limite de ${MAX_SECRETS} secrets atteinte` }, { status: 400 })
  const row = await saveSecret(m.workspaceId, parsed.data.name, parsed.data.value)
  await audit(session.user.id, 'secret.enregistrement', m.workspaceId, { nom: row.name })
  return NextResponse.json({ name: row.name, updatedAt: row.updatedAt })
}

export async function DELETE(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const url = new URL(req.url)
  const name = url.searchParams.get('name') ?? ''
  if (!SECRET_NAME_RE.test(name)) return NextResponse.json({ error: 'Nom invalide' }, { status: 400 })
  const m = await memberOf(session.user.id, url.searchParams.get('workspaceId'))
  if (!m) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  if (!privileged(m.role)) return NextResponse.json({ error: 'Réservé aux propriétaires et administrateurs' }, { status: 403 })
  const deleted = await deleteSecret(m.workspaceId, name)
  if (deleted) await audit(session.user.id, 'secret.suppression', m.workspaceId, { nom: name })
  return NextResponse.json({ deleted })
}
