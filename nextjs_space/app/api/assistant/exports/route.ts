export const dynamic = 'force-dynamic'
import fs from 'node:fs'
import path from 'node:path'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { availability, toolsConfig } from '@/lib/tools/config'
import { workspaceDir, ToolError } from '@/lib/tools/workspace-fs'
import { listProjects, resolveDownload } from '@/lib/tools/studio'

const MIME: Record<string, string> = {
  zip: 'application/zip', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml',
  pdf: 'application/pdf', md: 'text/markdown; charset=utf-8', txt: 'text/plain; charset=utf-8', json: 'application/json',
}

/**
 * Studio de production : liste des projets (?projets=1) ou téléchargement d'un livrable
 * (?fichier=projets/<projet>/exports|assets/…). Réservé aux membres autorisés à utiliser les fichiers.
 */
export async function GET(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const url = new URL(req.url)
  const workspaceId = url.searchParams.get('workspaceId')
  if (!workspaceId) return NextResponse.json({ error: 'Espace requis' }, { status: 400 })
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id, workspaceId }, select: { role: true } })
  if (!member) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const studio = availability(member.role, toolsConfig()).find((g) => g.group === 'studio')
  if (!studio?.available) return NextResponse.json({ error: studio?.reason ?? 'Studio indisponible', projets: [] }, { status: 403 })

  let base: string
  try { base = workspaceDir(workspaceId) } catch { return NextResponse.json({ error: 'Espace de travail indisponible', projets: [] }, { status: 503 }) }

  if (url.searchParams.get('projets')) {
    const projets = listProjects(base).map((m) => ({
      ...m,
      journal: m.journal.slice(-60),
      livrables: m.livrables.map((l) => ({ ...l, url: /^(exports|assets)\//.test(l.fichier) ? `/api/assistant/exports?workspaceId=${encodeURIComponent(workspaceId)}&fichier=${encodeURIComponent(`projets/${m.slug}/${l.fichier}`)}` : undefined })),
    }))
    return NextResponse.json({ projets }, { headers: { 'Cache-Control': 'no-store' } })
  }

  const fichier = url.searchParams.get('fichier') ?? ''
  try {
    const abs = resolveDownload(base, fichier)
    const ext = path.extname(abs).slice(1).toLowerCase()
    const name = path.basename(abs).replace(/[^\w.-]/g, '_')
    return new Response(new Uint8Array(fs.readFileSync(abs)), {
      headers: {
        'Content-Type': MIME[ext] ?? 'application/octet-stream',
        'Content-Disposition': `${url.searchParams.get('apercu') && /^(png|jpe?g|webp)$/.test(ext) ? 'inline' : 'attachment'}; filename="${name}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (e) {
    const msg = e instanceof ToolError ? e.message : 'Fichier indisponible'
    return NextResponse.json({ error: msg }, { status: e instanceof ToolError && e.code === 'introuvable' ? 404 : 400 })
  }
}
