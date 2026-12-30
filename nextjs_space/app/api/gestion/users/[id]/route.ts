export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { requireOwner, isOwnerEmail } from '@/lib/owner'

const Body = z.object({
  email: z.string().trim().toLowerCase().email('E-mail invalide').max(200).optional(),
  name: z.string().trim().max(100).optional(),
  role: z.enum(['user', 'admin']).optional(),
  password: z.string().min(8, 'Mot de passe : 8 caractères minimum').max(200).optional(),
})

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner()
  if (!owner) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const { id } = await params
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Requête invalide' }, { status: 400 })
  const target = await prisma.user.findUnique({ where: { id }, select: { id: true, email: true } })
  if (!target) return NextResponse.json({ error: 'Utilisateur introuvable' }, { status: 404 })
  const { password, ...rest } = parsed.data
  // Le compte propriétaire ne peut pas perdre son e-mail ni son rôle (sinon plus personne n'accède à cette page).
  if (isOwnerEmail(target.email) && ((rest.email && !isOwnerEmail(rest.email)) || rest.role === 'user')) {
    return NextResponse.json({ error: 'Le compte propriétaire doit garder son e-mail et le rôle admin' }, { status: 400 })
  }
  if (rest.email && rest.email !== target.email && (await prisma.user.findUnique({ where: { email: rest.email }, select: { id: true } }))) {
    return NextResponse.json({ error: 'Cet e-mail est déjà utilisé' }, { status: 409 })
  }
  await prisma.user.update({ where: { id }, data: { ...rest, ...(password ? { hashedPassword: await bcrypt.hash(password, 12) } : {}) } })
  await audit(owner.id, 'gestion.user_updated', id, { ...rest, passwordChanged: !!password })
  return NextResponse.json({ ok: true })
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner()
  if (!owner) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const { id } = await params
  const target = await prisma.user.findUnique({ where: { id }, select: { id: true, email: true } })
  if (!target) return NextResponse.json({ error: 'Utilisateur introuvable' }, { status: 404 })
  if (target.id === owner.id || isOwnerEmail(target.email)) return NextResponse.json({ error: 'Vous ne pouvez pas supprimer votre propre compte' }, { status: 400 })
  try {
    await prisma.user.delete({ where: { id } })
  } catch (e) {
    return NextResponse.json({ error: `Suppression impossible : ${(e as Error).message.split('\n').pop()}` }, { status: 409 })
  }
  // Miroir Supabase Auth : retire le compte correspondant (sans bloquer si le schéma auth est absent).
  await prisma.$executeRawUnsafe(`DELETE FROM auth.users WHERE raw_app_meta_data->>'kyrionn_user_id' = $1`, id).catch(() => 0)
  await audit(owner.id, 'gestion.user_deleted', id, { email: target.email })
  return NextResponse.json({ ok: true })
}
