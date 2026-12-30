import type { VideoGeneration } from '@prisma/client'
import { prisma } from '@/lib/db'
import { log } from '@/lib/logger'
import { recordUsage } from '@/lib/billing/usage'
import { PLANS, VIDEO_ADDON, effectivePlanId, videoCredits } from '@/lib/billing/plans'
import { uploadBuffer, getFileUrl } from '@/lib/s3'

/** Fournisseur vidéo : file d'attente fal.ai, modèle Kling v3 standard (texte → vidéo). */
const FAL_QUEUE = 'https://queue.fal.run'
export const VIDEO_MODEL = 'fal-ai/kling-video/v3/standard/text-to-video'
export const VIDEO_PROVIDER = 'fal.ai'
/** Coût fournisseur estimé en micro-euros par seconde (≈ 0,084 $/s sans audio). Hypothèse à recaler sur les factures. */
const COST_MICROS_PER_SECOND = 78_000
const MAX_VIDEO_BYTES = 200 * 1024 * 1024
const STALE_MS = 45 * 60_000
export const ACTIVE_STATUSES = ['queued', 'processing', 'finalizing']

export const videoProviderConfigured = () => !!process.env.FAL_KEY
const falHeaders = () => ({ Authorization: `Key ${process.env.FAL_KEY ?? ''}`, 'Content-Type': 'application/json' })
const isFalUrl = (u: string | null | undefined): u is string => !!u && u.startsWith(`${FAL_QUEUE}/`)

export interface VideoAccess { allowed: boolean; reason: 'ok' | 'plan' | 'addon'; viaAdmin: boolean }

/** Accès : offre payante éligible + option Vidéo IA activée (accordée par le webhook Stripe). Les administrateurs plateforme y ont accès pour les tests. */
export function videoAccess(ws: { plan: string; subscriptionStatus: string; videoAddon: boolean }, isPlatformAdmin: boolean): VideoAccess {
  if (isPlatformAdmin) return { allowed: true, reason: 'ok', viaAdmin: !ws.videoAddon }
  const planId = effectivePlanId(ws)
  if (!VIDEO_ADDON.eligiblePlans.includes(planId)) return { allowed: false, reason: 'plan', viaAdmin: false }
  if (!ws.videoAddon) return { allowed: false, reason: 'addon', viaAdmin: false }
  return { allowed: true, reason: 'ok', viaAdmin: false }
}
export const planName = (ws: { plan: string; subscriptionStatus: string }) => PLANS[effectivePlanId(ws)].name

export async function submitToProvider(prompt: string, durationSec: number, aspectRatio: string) {
  const res = await fetch(`${FAL_QUEUE}/${VIDEO_MODEL}`, {
    method: 'POST', headers: falHeaders(),
    body: JSON.stringify({ prompt, duration: String(durationSec), aspect_ratio: aspectRatio, generate_audio: false, negative_prompt: 'blur, distort, low quality, watermark, text artifacts' }),
    signal: AbortSignal.timeout(30_000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data?.request_id) {
    log('error', 'video.submit_failed', { status: res.status, detail: JSON.stringify(data).slice(0, 300) })
    throw new Error(res.status === 401 || res.status === 403 ? 'Clé du fournisseur vidéo refusée.' : res.status === 422 ? 'Demande refusée par le modèle vidéo (contenu ou paramètres).' : 'Le fournisseur vidéo est indisponible, réessayez plus tard.')
  }
  return { requestId: String(data.request_id), statusUrl: String(data.status_url ?? ''), responseUrl: String(data.response_url ?? '') }
}

async function fail(id: string, error: string) {
  await prisma.videoGeneration.updateMany({ where: { id, status: { in: ACTIVE_STATUSES } }, data: { status: 'failed', error } })
}

/** Interroge le fournisseur et finalise (stockage + débit) une seule fois, même en cas d'appels concurrents. */
export async function refreshVideo(v: VideoGeneration): Promise<VideoGeneration> {
  if (!ACTIVE_STATUSES.includes(v.status)) return v
  if (Date.now() - v.createdAt.getTime() > STALE_MS) { await fail(v.id, 'Délai de génération dépassé. Aucun crédit n’a été débité.'); return reload(v.id) }
  if (v.status === 'finalizing' && Date.now() - v.updatedAt.getTime() < 5 * 60_000) return v
  if (!isFalUrl(v.statusUrl) || !isFalUrl(v.responseUrl) || !videoProviderConfigured()) return v
  try {
    const st = await fetch(v.statusUrl, { headers: falHeaders(), signal: AbortSignal.timeout(15_000) })
    const sd = await st.json().catch(() => ({}))
    if (!st.ok && st.status !== 202) {
      if (st.status >= 400 && st.status < 500) await fail(v.id, 'La génération a été interrompue par le fournisseur. Aucun crédit n’a été débité.')
      return reload(v.id)
    }
    if (sd?.status === 'IN_QUEUE' || sd?.status === 'IN_PROGRESS') {
      const next = sd.status === 'IN_QUEUE' ? 'queued' : 'processing'
      if (next !== v.status) await prisma.videoGeneration.updateMany({ where: { id: v.id, status: { in: ['queued', 'processing'] } }, data: { status: next } })
      return reload(v.id)
    }
    if (sd?.status !== 'COMPLETED') return v
    // Verrou : seul l'appel qui passe l'état à « finalizing » télécharge, stocke et débite.
    const claim = await prisma.videoGeneration.updateMany({
      where: { id: v.id, OR: [{ status: { in: ['queued', 'processing'] } }, { status: 'finalizing', updatedAt: { lt: new Date(Date.now() - 5 * 60_000) } }] },
      data: { status: 'finalizing' },
    })
    if (claim.count === 0) return reload(v.id)
    const rr = await fetch(v.responseUrl, { headers: falHeaders(), signal: AbortSignal.timeout(30_000) })
    const rd = await rr.json().catch(() => ({}))
    const sourceUrl: string | undefined = rd?.video?.url
    if (!rr.ok || !sourceUrl) {
      log('warn', 'video.result_error', { id: v.id, status: rr.status, detail: JSON.stringify(rd).slice(0, 300) })
      await fail(v.id, 'Le modèle n’a pas pu produire cette vidéo (contenu refusé ou erreur). Aucun crédit n’a été débité.')
      return reload(v.id)
    }
    let cloud_storage_path: string | null = null
    try {
      const file = await fetch(sourceUrl, { signal: AbortSignal.timeout(120_000) })
      const buf = new Uint8Array(await file.arrayBuffer())
      if (!file.ok || buf.byteLength === 0 || buf.byteLength > MAX_VIDEO_BYTES) throw new Error(`téléchargement ${file.status} (${buf.byteLength} o)`)
      cloud_storage_path = await uploadBuffer(`videos/${v.workspaceId}/${v.id}.mp4`, buf, 'video/mp4', false)
    } catch (e) {
      log('error', 'video.store_failed', { id: v.id, error: (e as Error).message }) // repli : URL du fournisseur (durée de vie limitée)
    }
    const credits = videoCredits(v.durationSec)
    const done = await prisma.videoGeneration.updateMany({
      where: { id: v.id, status: 'finalizing' },
      data: { status: 'completed', cloud_storage_path, isPublic: false, sourceUrl, credits, completedAt: new Date(), error: null },
    })
    if (done.count === 1) {
      await recordUsage(v.workspaceId, {
        kind: 'video', refId: v.id, agentSlug: 'video', userId: v.userId ?? undefined, provider: VIDEO_PROVIDER, model: VIDEO_MODEL,
        tokens: 0, platformKey: true, fixedCredits: credits, fixedCostMicros: v.durationSec * COST_MICROS_PER_SECOND,
      })
    }
  } catch (e) {
    log('warn', 'video.refresh_error', { id: v.id, error: (e as Error).message })
  }
  return reload(v.id)
}

const reload = (id: string) => prisma.videoGeneration.findUniqueOrThrow({ where: { id } })

/** Vue client : jamais les URL internes du fournisseur ; URL de lecture/téléchargement signées à la volée. */
export async function toClient(v: VideoGeneration) {
  let url: string | null = null
  let downloadUrl: string | null = null
  if (v.status === 'completed') {
    if (v.cloud_storage_path) {
      const name = `${v.title || 'video'}.mp4`
      ;[url, downloadUrl] = await Promise.all([getFileUrl(v.cloud_storage_path, 'video/mp4', v.isPublic), getFileUrl(v.cloud_storage_path, 'video/mp4', v.isPublic, name)])
    } else if (v.sourceUrl) { url = v.sourceUrl; downloadUrl = v.sourceUrl }
  }
  return {
    id: v.id, title: v.title, request: v.request, prompt: v.prompt, durationSec: v.durationSec, aspectRatio: v.aspectRatio,
    status: v.status, error: v.error, credits: v.credits, createdAt: v.createdAt.toISOString(), url, downloadUrl,
  }
}
export type ClientVideo = Awaited<ReturnType<typeof toClient>>
