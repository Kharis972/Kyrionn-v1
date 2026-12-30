import { NextResponse } from 'next/server'
import { createHash, randomBytes } from 'crypto'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { rateLimit } from '@/lib/rate-limit'
import { log } from '@/lib/logger'

export const dynamic = 'force-dynamic'

const Body = z.object({ email: z.string({ error: 'E-mail requis' }).trim().email('E-mail invalide').max(200) })
const TTL_MS = 60 * 60 * 1000
const OK = { ok: true, message: 'Si un compte existe pour cette adresse, un e-mail de réinitialisation vient d’être envoyé.' }

export async function POST(req: Request) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (!rateLimit(`pwreset:${ip}`, 5, 3_600_000)) return NextResponse.json({ error: 'Trop de demandes, réessayez plus tard.' }, { status: 429 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'E-mail invalide' }, { status: 400 })
  const raw = parsed.data.email
  if (!rateLimit(`pwreset-mail:${raw.toLowerCase()}`, 3, 3_600_000)) return NextResponse.json(OK)

  const user = (await prisma.user.findUnique({ where: { email: raw } })) ?? (await prisma.user.findUnique({ where: { email: raw.toLowerCase() } }))
  // Réponse identique que le compte existe ou non (pas d'énumération des comptes)
  if (!user?.hashedPassword) return NextResponse.json(OK)

  const identifier = `pwreset:${user.id}`
  const old = await prisma.verificationToken.findMany({ where: { identifier }, select: { token: true } })
  for (const t of old) await prisma.verificationToken.delete({ where: { token: t.token } }).catch(() => null)

  const token = randomBytes(32).toString('hex')
  await prisma.verificationToken.create({
    data: { identifier, token: createHash('sha256').update(token).digest('hex'), expires: new Date(Date.now() + TTL_MS) },
  })

  const appUrl = process.env.NEXTAUTH_URL || 'http://localhost:3000'
  const link = `${appUrl}/reset-password?token=${token}`
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto"><h2 style="color:#7C3AED">Réinitialiser votre mot de passe</h2>
<p>Bonjour${user.name ? ' ' + user.name.replace(/[<>&"']/g, '') : ''},</p>
<p>Vous avez demandé à réinitialiser le mot de passe de votre compte KYRIONN. Cliquez sur le bouton ci-dessous pour en choisir un nouveau. Ce lien est valable 1 heure et ne peut servir qu’une fois.</p>
<p style="text-align:center;margin:28px 0"><a href="${link}" style="background:#7C3AED;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold">Choisir un nouveau mot de passe</a></p>
<p style="font-size:13px;color:#666">Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br><span style="word-break:break-all">${link}</span></p>
<p style="font-size:13px;color:#666">Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail : votre mot de passe reste inchangé.</p></div>`

  try {
    const res = await fetch('https://apps.abacus.ai/api/sendNotificationEmail', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.ABACUSAI_API_KEY}` },
      body: JSON.stringify({
        app_id: process.env.WEB_APP_ID,
        notification_id: process.env.NOTIF_ID_RINITIALISATION_DU_MOT_DE_PASSE,
        subject: 'Réinitialisation de votre mot de passe KYRIONN',
        body: html, is_html: true,
        recipient_email: user.email,
        sender_email: `noreply@${new URL(appUrl).hostname}`, sender_alias: 'KYRIONN',
      }),
    })
    const r = await res.json().catch(() => ({}))
    if (!r.success && !r.notification_disabled) throw new Error(r.message || `HTTP ${res.status}`)
  } catch (e) {
    log('error', 'pwreset.email_failed', { error: (e as Error).message })
    return NextResponse.json({ error: 'Envoi de l’e-mail impossible pour le moment. Réessayez plus tard.' }, { status: 502 })
  }
  return NextResponse.json(OK)
}
