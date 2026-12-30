/**
 * Crée (ou réutilise) les produits et prix Stripe de KYRIONN, identifiés par lookup_key.
 * Idempotent : un prix existant avec le bon montant est conservé ; si le montant a changé,
 * un nouveau prix est créé et la lookup_key lui est transférée (les abonnements existants gardent l'ancien prix).
 * Usage : yarn tsx --require dotenv/config scripts/stripe-setup.ts   (nécessite STRIPE_SECRET_KEY)
 */
import Stripe from 'stripe'
import { PLANS, CREDIT_PACKS, SELF_SERVE_PLANS, VIDEO_ADDON, type Interval } from '../lib/billing/plans'
import { planLookupKey, seatLookupKey, packLookupKey, videoLookupKey } from '../lib/stripe'

const key = process.env.STRIPE_SECRET_KEY
if (!key) { console.error('STRIPE_SECRET_KEY manquante : aucun prix créé.'); process.exit(1) }
const stripe = new Stripe(key)

async function product(id: string, name: string, description: string): Promise<string> {
  try { return (await stripe.products.retrieve(id)).id } catch {
    return (await stripe.products.create({ id, name, description, tax_code: 'txcd_10103001' })).id // SaaS - usage professionnel
  }
}

async function price(lookup: string, productId: string, amount: number, recurring: Interval | null, nickname: string) {
  const existing = (await stripe.prices.list({ lookup_keys: [lookup], limit: 1 })).data[0]
  if (existing && existing.active && existing.unit_amount === amount && existing.currency === 'eur' && (existing.recurring?.interval ?? null) === recurring) {
    console.log(`= ${lookup} (${existing.id})`); return
  }
  const created = await stripe.prices.create({
    product: productId, currency: 'eur', unit_amount: amount, nickname, lookup_key: lookup, transfer_lookup_key: true,
    tax_behavior: 'inclusive', ...(recurring ? { recurring: { interval: recurring } } : {}),
  })
  console.log(`+ ${lookup} (${created.id})`)
}

async function main() {
  for (const id of SELF_SERVE_PLANS) {
    const p = PLANS[id]
    const prod = await product(`fp_plan_${id}`, `KYRIONN ${p.name}`, p.tagline)
    await price(planLookupKey(id, 'month'), prod, p.priceMonthCents!, 'month', `${p.name} mensuel`)
    await price(planLookupKey(id, 'year'), prod, p.priceYearCents!, 'year', `${p.name} annuel`)
  }
  const b = PLANS.business
  const seat = await product('fp_seat', 'KYRIONN — siège supplémentaire', 'Siège additionnel (offre Business)')
  await price(seatLookupKey('month'), seat, b.extraSeatMonthCents!, 'month', 'Siège mensuel')
  await price(seatLookupKey('year'), seat, b.extraSeatYearCents!, 'year', 'Siège annuel')
  const video = await product('fp_video', 'KYRIONN — option Vidéo IA', 'Module complémentaire : génération de vidéos par l\'agent Vidéo IA')
  await price(videoLookupKey('month'), video, VIDEO_ADDON.priceMonthCents, 'month', 'Option Vidéo IA mensuelle')
  await price(videoLookupKey('year'), video, VIDEO_ADDON.priceYearCents, 'year', 'Option Vidéo IA annuelle')
  const credits = await product('fp_credits', 'KYRIONN — crédits IA', 'Pack de crédits IA (sans expiration)')
  for (const pack of CREDIT_PACKS) await price(packLookupKey(pack.id), credits, pack.priceCents, null, pack.label)
  console.log('Terminé. Pensez à configurer le portail client et le webhook (voir docs/MONETISATION.md).')
}
main().catch((e) => { console.error(e); process.exit(1) })
