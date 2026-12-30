export const dynamic = 'force-dynamic'
import fs from 'node:fs'
import path from 'node:path'
import { NextResponse } from 'next/server'
import { zipSync } from 'fflate'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { availability, toolsConfig } from '@/lib/tools/config'
import { workspaceDir } from '@/lib/tools/workspace-fs'
import { isExcludedFromArchive } from '@/lib/tools/studio'

const SKIP = new Set(['node_modules', '.git', '.next', '.cache', '.turbo', '.npm', '.yarn', 'dist', 'build', '__pycache__', '.venv'])
const MAX_TOTAL = 50 * 1024 * 1024
const MAX_FILES = 5000

/** Télécharge l'espace de travail des agents (projet produit) en .zip, sans dépendances installées ni dossiers de build. */
export async function GET(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const workspaceId = new URL(req.url).searchParams.get('workspaceId')
  if (!workspaceId) return NextResponse.json({ error: 'Espace requis' }, { status: 400 })
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id, workspaceId }, select: { role: true } })
  if (!member) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const files = availability(member.role, toolsConfig()).find((g) => g.group === 'fichiers')
  if (!files?.available) return NextResponse.json({ error: files?.reason ?? 'Fichiers indisponibles' }, { status: 403 })

  const base = workspaceDir(workspaceId)
  const entries: Record<string, Uint8Array> = {}
  let total = 0
  let count = 0
  let truncated = false
  const walk = (dir: string) => {
    let list: fs.Dirent[] = []
    try { list = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const d of list) {
      if (truncated) return
      const full = path.join(dir, d.name)
      if (d.isSymbolicLink()) continue // jamais de lien hors de l'espace
      if (d.isDirectory()) { if (!SKIP.has(d.name)) walk(full); continue }
      if (!d.isFile() || isExcludedFromArchive(d.name)) continue // jamais de .env ni de clé privée dans un téléchargement
      try {
        const st = fs.statSync(full)
        if (total + st.size > MAX_TOTAL || count >= MAX_FILES) { truncated = true; return }
        entries[path.relative(base, full).split(path.sep).join('/')] = new Uint8Array(fs.readFileSync(full))
        total += st.size
        count++
      } catch { /* fichier illisible : ignoré */ }
    }
  }
  walk(base)
  if (!count) return NextResponse.json({ error: 'L\'espace de travail est vide.' }, { status: 404 })
  if (truncated) entries['LISEZ-MOI-KYRIONN.txt'] = new TextEncoder().encode('Archive tronquée : limite de 50 Mo ou 5000 fichiers atteinte.\n')
  const zip = zipSync(entries, { level: 6 })
  return new Response(Buffer.from(zip), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="kyrionn-projet-${new Date().toISOString().slice(0, 10)}.zip"`,
      'Cache-Control': 'no-store',
    },
  })
}
