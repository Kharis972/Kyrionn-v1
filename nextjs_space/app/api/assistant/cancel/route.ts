export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { cancelRun, isRunning } from '@/lib/tools/runs'

/** Annulation explicite de l'exécution en cours d'une conversation (bouton Arrêter). */
export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const { conversationId } = (await req.json().catch(() => ({}))) ?? {}
  if (typeof conversationId !== 'string') return NextResponse.json({ error: 'Requête invalide' }, { status: 400 })
  return NextResponse.json({ ok: cancelRun(conversationId, session.user.id) })
}

/** Indique si une exécution est encore en cours (utilisé après une coupure de connexion). */
export async function GET(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const id = new URL(req.url).searchParams.get('conversationId') ?? ''
  return NextResponse.json({ running: isRunning(id) })
}
