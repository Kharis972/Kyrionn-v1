export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import Stripe from 'stripe'
import { processStripeEvent } from '@/lib/billing/webhook'
import { log } from '@/lib/logger'

/** Webhook Stripe : corps brut + signature obligatoires. Aucun traitement sans vérification. */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  if (!secret) {
    log('error', 'stripe.webhook_secret_missing')
    return NextResponse.json({ error: 'Webhook non configuré' }, { status: 503 })
  }
  const signature = req.headers.get('stripe-signature')
  if (!signature) return NextResponse.json({ error: 'Signature manquante' }, { status: 400 })
  const raw = await req.text()
  let event: Stripe.Event
  try {
    event = Stripe.webhooks.constructEvent(raw, signature, secret)
  } catch {
    log('warn', 'stripe.webhook_bad_signature')
    return NextResponse.json({ error: 'Signature invalide' }, { status: 400 })
  }
  try {
    const result = await processStripeEvent(event)
    return NextResponse.json({ received: true, result })
  } catch (e) {
    log('error', 'stripe.webhook_failed', { id: event.id, type: event.type, error: (e as Error).message })
    return NextResponse.json({ error: 'Traitement échoué' }, { status: 500 }) // Stripe réessaiera
  }
}
