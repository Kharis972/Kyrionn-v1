export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { videoContext } from '@/lib/video-context'
import { refreshVideo, toClient } from '@/lib/video'
import { deleteFile } from '@/lib/s3'
import { audit } from '@/lib/audit'
import { log } from '@/lib/logger'

async function load(id: string) {
  const ctx = await videoContext()
  if (!ctx) return { ctx: null, video: null }
  const video = await prisma.videoGeneration.findFirst({ where: { id, workspaceId: ctx.workspace.id } })
  return { ctx, video }
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { ctx, video } = await load(id)
  if (!ctx) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  if (!video) return NextResponse.json({ error: 'Vidéo introuvable' }, { status: 404 })
  return NextResponse.json({ video: await toClient(await refreshVideo(video)) })
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { ctx, video } = await load(id)
  if (!ctx) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  if (!video) return NextResponse.json({ error: 'Vidéo introuvable' }, { status: 404 })
  if (video.userId !== ctx.userId && !['owner', 'admin'].includes(ctx.member.role)) return NextResponse.json({ error: 'Seul l’auteur ou un administrateur de l’espace peut supprimer cette vidéo.' }, { status: 403 })
  if (video.cloud_storage_path) {
    try { await deleteFile(video.cloud_storage_path) } catch (e) { log('warn', 'video.delete_file_failed', { id, error: (e as Error).message }) }
  }
  await prisma.videoGeneration.delete({ where: { id } })
  await audit(ctx.userId, 'video.deleted', ctx.workspace.id, { videoId: id })
  return NextResponse.json({ ok: true })
}
