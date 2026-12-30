export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { isPlatformHost, platformModel, resolveApiKey, validateProviderUrl } from '@/lib/providers'
import { rateLimit } from '@/lib/rate-limit'

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  if (!rateLimit(`provider-test:${session.user.id}`, 10, 60_000)) return NextResponse.json({ error: 'Trop de tests, patientez une minute' }, { status: 429 })
  const { id } = await params
  // Le fournisseur doit appartenir à un espace dont l'utilisateur est membre (pas d'accès inter-clients).
  const provider = await prisma.aiProvider.findFirst({ where: { id, workspace: { members: { some: { userId: session.user.id } } } } })
  if (!provider) return NextResponse.json({ error: 'Non trouvé' }, { status: 404 })
  const urlError = validateProviderUrl(provider.baseUrl)
  if (urlError) return NextResponse.json({ success: false, error: urlError })

  try {
    const base = provider.baseUrl.replace(/\/$/, '')
    const apiKey = resolveApiKey(base, provider.apiKey)
    if (!apiKey) return NextResponse.json({ success: false, error: 'Aucune clé API configurée' })
    const model = isPlatformHost(base) ? platformModel(provider.models[0]) : provider.models[0] || 'gpt-6-luna'
    const response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Dis bonjour en un mot.' }], max_tokens: 10 }),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    })
    if (response.ok) return NextResponse.json({ success: true })
    const errText = await response.text().catch(() => '')
    return NextResponse.json({ success: false, error: `Erreur ${response.status}: ${errText.slice(0, 200)}` })
  } catch (err) {
    return NextResponse.json({ success: false, error: (err as Error)?.message ?? 'Connexion échouée' })
  }
}
