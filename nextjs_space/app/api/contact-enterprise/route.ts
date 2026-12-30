import { NextResponse } from 'next/server'
import { z } from 'zod'
import { rateLimit } from '@/lib/rate-limit'
import { audit } from '@/lib/audit'
import { log } from '@/lib/logger'

export const dynamic = 'force-dynamic'

const OWNER_EMAIL = 'khajor97@gmail.com'
const Body = z.object({
  name: z.string({ error: 'Nom requis' }).trim().min(2, 'Nom trop court').max(100),
  email: z.string({ error: 'E-mail requis' }).trim().email('E-mail invalide').max(200),
  company: z.string().trim().max(150).optional(),
  seats: z.string().trim().max(20).optional(),
  message: z.string({ error: 'Message requis' }).trim().min(10, 'Message trop court').max(3000),
})
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

export async function POST(req: Request) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (!rateLimit(`contact:${ip}`, 5, 3_600_000)) return NextResponse.json({ error: 'Trop de demandes, réessayez plus tard.' }, { status: 429 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Formulaire invalide' }, { status: 400 })
  const d = { ...parsed.data, company: parsed.data.company || 'Non précisée' }
  await audit(null, 'lead.enterprise', d.company, { email: d.email, seats: d.seats ?? null })

  const appUrl = process.env.NEXTAUTH_URL || 'https://kyrionn.com'
  const html = `<div style="font-family:Arial,sans-serif;max-width:600px"><h2 style="color:#7C3AED">Nouvelle demande Enterprise</h2>
<p><strong>Nom :</strong> ${esc(d.name)}</p><p><strong>E-mail :</strong> ${esc(d.email)}</p><p><strong>Société :</strong> ${esc(d.company)}</p>
<p><strong>Utilisateurs prévus :</strong> ${esc(d.seats ?? 'non précisé')}</p><p><strong>Message :</strong></p><div style="background:#f5f3ff;padding:12px;border-left:4px solid #7C3AED;white-space:pre-wrap">${esc(d.message)}</div></div>`
  try {
    const res = await fetch('https://apps.abacus.ai/api/sendNotificationEmail', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.ABACUSAI_API_KEY}` },
      body: JSON.stringify({
        app_id: process.env.WEB_APP_ID,
        notification_id: process.env.NOTIF_ID_DEMANDE_ENTERPRISE,
        subject: `Demande Enterprise — ${d.company}`.slice(0, 500),
        body: html, is_html: true,
        recipient_email: OWNER_EMAIL, reply_to: d.email,
        sender_email: `noreply@${new URL(appUrl).hostname}`, sender_alias: 'KYRIONN',
      }),
    })
    const r = await res.json().catch(() => ({}))
    if (r.sender_fallback) log('warn', 'contact.sender_fallback', { reason: r.sender_fallback_reason })
    if (!r.success && !r.notification_disabled) throw new Error(r.message || `HTTP ${res.status}`)
  } catch (e) {
    log('error', 'contact.email_failed', { error: (e as Error).message })
    return NextResponse.json({ error: 'Envoi impossible pour le moment. Votre demande a été enregistrée ; réessayez plus tard.' }, { status: 502 })
  }
  return NextResponse.json({ ok: true })
}
