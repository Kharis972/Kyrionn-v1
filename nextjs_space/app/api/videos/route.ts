export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { videoContext } from '@/lib/video-context'
import { ACTIVE_STATUSES, VIDEO_MODEL, refreshVideo, submitToProvider, toClient, videoProviderConfigured } from '@/lib/video'
import { VIDEO_ADDON, videoCredits } from '@/lib/billing/plans'
import { getBillingState } from '@/lib/billing/usage'
import { available } from '@/lib/billing/costs'
import { callLlm, extractJson } from '@/lib/llm'
import { VIDEO_AGENT_PROMPT } from '@/lib/agents'
import { rateLimit } from '@/lib/rate-limit'
import { audit } from '@/lib/audit'
import { log } from '@/lib/logger'
import { VIDEO_ENABLED } from '@/lib/features'

const PAUSED = () => NextResponse.json({ error: 'La génération de vidéos n’est pas disponible pour le moment.', reason: 'paused' }, { status: 410 })

const ACCESS_ERRORS = {
  plan: 'La génération de vidéos est réservée aux offres payantes (Starter et supérieures).',
  addon: 'Activez l’option Vidéo IA depuis la page Facturation pour générer des vidéos.',
} as const

const Body = z.object({
  request: z.string().trim().min(10, { error: 'Décrivez la vidéo en au moins 10 caractères.' }).max(1500, { error: 'Demande trop longue (1 500 caractères max).' }),
  durationSec: z.union([z.literal(5), z.literal(10)]),
  aspectRatio: z.enum(VIDEO_ADDON.aspectRatios as unknown as [string, ...string[]]),
})

export async function GET() {
  if (!VIDEO_ENABLED) return PAUSED()
  const ctx = await videoContext()
  if (!ctx) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const rows = await prisma.videoGeneration.findMany({ where: { workspaceId: ctx.workspace.id }, orderBy: { createdAt: 'desc' }, take: 50 })
  const fresh = await Promise.all(rows.map((v) => (ACTIVE_STATUSES.includes(v.status) ? refreshVideo(v) : v)))
  const st = await getBillingState(ctx.workspace.id)
  return NextResponse.json({ videos: await Promise.all(fresh.map(toClient)), access: ctx.access, configured: videoProviderConfigured(), credits: available(st.balance) })
}

export async function POST(req: Request) {
  if (!VIDEO_ENABLED) return PAUSED()
  const ctx = await videoContext()
  if (!ctx) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  if (!ctx.access.allowed) return NextResponse.json({ error: ACCESS_ERRORS[ctx.access.reason as 'plan' | 'addon'], reason: ctx.access.reason }, { status: 403 })
  if (!videoProviderConfigured()) return NextResponse.json({ error: 'Le service de génération vidéo n’est pas encore configuré. Réessayez plus tard.', reason: 'config' }, { status: 503 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Requête invalide' }, { status: 400 })
  const { request, durationSec, aspectRatio } = parsed.data
  const wsId = ctx.workspace.id

  const cost = videoCredits(durationSec)
  const st = await getBillingState(wsId)
  if (available(st.balance) < cost) return NextResponse.json({ error: `Crédits insuffisants : cette vidéo coûte ${cost} crédits. Achetez un pack ou activez le dépassement.`, reason: 'credits' }, { status: 402 })
  if (!rateLimit(`video:${wsId}`, 5, 10 * 60_000)) return NextResponse.json({ error: 'Limite atteinte : 5 vidéos toutes les 10 minutes.' }, { status: 429 })
  const active = await prisma.videoGeneration.count({ where: { workspaceId: wsId, status: { in: ACTIVE_STATUSES } } })
  if (active >= 3) return NextResponse.json({ error: '3 vidéos sont déjà en cours : attendez qu’une se termine.' }, { status: 429 })

  // 1. L'agent Vidéo IA reformule la demande en prompt optimisé.
  let title = request.slice(0, 60)
  let prompt = ''
  try {
    const r = await callLlm(wsId, [
      { role: 'system', content: VIDEO_AGENT_PROMPT },
      { role: 'user', content: `Durée : ${durationSec} s. Format : ${aspectRatio}.\nDemande : ${request}` },
    ], { json: true, maxTokens: 700, usage: { kind: 'video', agentSlug: 'video', userId: ctx.userId } })
    const j = extractJson(r.content) as { title?: unknown; prompt?: unknown }
    if (typeof j.title === 'string' && j.title.trim()) title = j.title.trim().slice(0, 80)
    prompt = typeof j.prompt === 'string' ? j.prompt.trim().slice(0, 2000) : ''
  } catch (e) {
    log('warn', 'video.prompt_failed', { wsId, error: (e as Error).message })
    return NextResponse.json({ error: 'L’agent Vidéo IA est momentanément indisponible. Réessayez dans un instant.' }, { status: 502 })
  }
  if (!prompt) return NextResponse.json({ error: 'Cette demande ne peut pas être générée (contenu non autorisé).', reason: 'refused' }, { status: 422 })

  // 2. Envoi au modèle vidéo ; les crédits ne sont débités qu'à la livraison.
  try {
    const sub = await submitToProvider(prompt, durationSec, aspectRatio)
    const v = await prisma.videoGeneration.create({
      data: {
        workspaceId: wsId, userId: ctx.userId, title, request, prompt, durationSec, aspectRatio, model: VIDEO_MODEL,
        status: 'queued', providerRequestId: sub.requestId, statusUrl: sub.statusUrl, responseUrl: sub.responseUrl, credits: cost,
      },
    })
    await audit(ctx.userId, 'video.requested', wsId, { videoId: v.id, durationSec, aspectRatio, viaAdmin: ctx.access.viaAdmin })
    return NextResponse.json({ video: await toClient(v) }, { status: 201 })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 })
  }
}
