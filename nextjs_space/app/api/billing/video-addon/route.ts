export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { VIDEO_ENABLED } from '@/lib/features'
import { getStripe, priceIdFor, videoLookupKey, parseLookupKey } from '@/lib/stripe'
import { VIDEO_ADDON, effectivePlanId } from '@/lib/billing/plans'
import { syncSubscription } from '@/lib/billing/webhook'
import { rateLimit } from '@/lib/rate-limit'
import { audit } from '@/lib/audit'
import { log } from '@/lib/logger'

/** Active (POST) ou retire (DELETE) l'option Vidéo IA sur l'abonnement Stripe en cours, avec prorata. */
async function context() {
  const session = await auth()
  if (!session?.user?.id) return { error: NextResponse.json({ error: 'Non autorisé' }, { status: 401 }) }
  if (!rateLimit(`video-addon:${session.user.id}`, 6, 60_000)) return { error: NextResponse.json({ error: 'Trop de tentatives, réessayez dans une minute' }, { status: 429 }) }
  const stripe = getStripe()
  if (!stripe) return { error: NextResponse.json({ error: 'Paiements non activés : la clé Stripe n’est pas encore configurée.' }, { status: 503 }) }
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id, role: { in: ['owner', 'admin'] } }, include: { workspace: true }, orderBy: { createdAt: 'asc' } })
  if (!member) return { error: NextResponse.json({ error: 'Seul le propriétaire de l’espace peut gérer la facturation' }, { status: 403 }) }
  const ws = member.workspace
  if (!ws.stripeSubscriptionId || !['active', 'trialing', 'past_due'].includes(ws.subscriptionStatus) || !VIDEO_ADDON.eligiblePlans.includes(effectivePlanId(ws))) {
    return { error: NextResponse.json({ error: 'Souscrivez d’abord une offre payante (Starter ou supérieure) pour ajouter l’option Vidéo IA.' }, { status: 409 }) }
  }
  return { userId: session.user.id, stripe, ws }
}

const videoItem = (sub: Stripe.Subscription) => sub.items.data.find((i) => parseLookupKey(i.price?.lookup_key ?? null)?.type === 'video')

export async function POST() {
  if (!VIDEO_ENABLED) return NextResponse.json({ error: 'L’option Vidéo IA n’est plus proposée pour le moment.' }, { status: 410 })
  const c = await context()
  if ('error' in c) return c.error
  const { stripe, ws, userId } = c
  try {
    const sub = await stripe.subscriptions.retrieve(ws.stripeSubscriptionId!)
    if (!videoItem(sub)) {
      const interval = ws.billingInterval === 'year' ? 'year' : 'month'
      await stripe.subscriptionItems.create(
        { subscription: sub.id, price: await priceIdFor(stripe, videoLookupKey(interval)), quantity: 1, proration_behavior: 'create_prorations' },
        { idempotencyKey: `video-addon:${sub.id}:${Date.now() - (Date.now() % 60_000)}` },
      )
    }
    await syncSubscription(await stripe.subscriptions.retrieve(sub.id))
    await audit(userId, 'billing.video_addon_enabled', ws.id)
    return NextResponse.json({ ok: true, videoAddon: true })
  } catch (e) {
    log('error', 'video_addon.enable_failed', { workspaceId: ws.id, error: (e as Error).message })
    return NextResponse.json({ error: 'Impossible d’activer l’option Vidéo IA pour le moment.' }, { status: 502 })
  }
}

export async function DELETE() {
  const c = await context()
  if ('error' in c) return c.error
  const { stripe, ws, userId } = c
  try {
    const sub = await stripe.subscriptions.retrieve(ws.stripeSubscriptionId!)
    const item = videoItem(sub)
    if (item) await stripe.subscriptionItems.del(item.id, { proration_behavior: 'create_prorations' })
    await syncSubscription(await stripe.subscriptions.retrieve(sub.id))
    await audit(userId, 'billing.video_addon_disabled', ws.id)
    return NextResponse.json({ ok: true, videoAddon: false })
  } catch (e) {
    log('error', 'video_addon.disable_failed', { workspaceId: ws.id, error: (e as Error).message })
    return NextResponse.json({ error: 'Impossible de retirer l’option Vidéo IA pour le moment.' }, { status: 502 })
  }
}
