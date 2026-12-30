export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { PLANS, effectivePlanId } from '@/lib/billing/plans'
import { isPlatformHost, validateProviderUrl } from '@/lib/providers'
import { rateLimit } from '@/lib/rate-limit'

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id } })
  if (!member) return NextResponse.json({ providers: [] })
  const providers = await prisma.aiProvider.findMany({
    where: { workspaceId: member.workspaceId },
    select: { id: true, name: true, type: true, baseUrl: true, models: true, isPrimary: true, isFallback: true, enabled: true, priority: true },
  })
  return NextResponse.json({ providers })
}

const Body = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  baseUrl: z.string().trim().max(300),
  apiKey: z.string().trim().max(500).optional(),
  models: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
})

export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  if (!rateLimit(`providers:${session.user.id}`, 10, 60_000)) return NextResponse.json({ error: 'Trop de requêtes' }, { status: 429 })
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id }, include: { workspace: true } })
  if (!member) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  if (!['owner', 'admin'].includes(member.role)) return NextResponse.json({ error: 'Réservé aux propriétaires et administrateurs' }, { status: 403 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Données invalides' }, { status: 400 })
  const { name, baseUrl, apiKey, models } = parsed.data

  const urlError = validateProviderUrl(baseUrl)
  if (urlError) return NextResponse.json({ error: urlError }, { status: 400 })
  const platform = isPlatformHost(baseUrl)
  if (!platform) {
    // Fournisseur client = BYOK : réservé aux offres qui l'incluent, et une clé est obligatoire.
    const plan = PLANS[effectivePlanId(member.workspace)]
    if (!plan.byok) return NextResponse.json({ error: `Vos propres fournisseurs IA (BYOK) sont disponibles à partir de l'offre Pro.`, upgrade: true }, { status: 402 })
    if (!apiKey) return NextResponse.json({ error: 'Clé API requise pour un fournisseur externe' }, { status: 400 })
  }
  const provider = await prisma.aiProvider.create({
    data: {
      workspaceId: member.workspaceId,
      name: name || 'Fournisseur',
      type: 'openai_compatible',
      baseUrl,
      // Jamais la clé plateforme en base : null = clé plateforme lue depuis l'environnement côté serveur.
      apiKey: apiKey && apiKey !== process.env.ABACUSAI_API_KEY ? apiKey : null,
      models: models ?? [],
    },
  })
  return NextResponse.json({ provider: { id: provider.id, name: provider.name, type: provider.type, baseUrl: provider.baseUrl, models: provider.models, isPrimary: provider.isPrimary, isFallback: provider.isFallback, enabled: provider.enabled } })
}
