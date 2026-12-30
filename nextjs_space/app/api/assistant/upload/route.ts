export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { audit } from '@/lib/audit'
import { rateLimit } from '@/lib/rate-limit'
import { availability } from '@/lib/tools/config'
import { workspaceDir, ToolError } from '@/lib/tools/workspace-fs'
import { importFiles, UPLOAD_LIMITS, type ImportEntry } from '@/lib/tools/inputs'

/** Import de fichiers, d'un dossier complet ou d'archives .zip dans l'espace de travail des agents (imports/<horodatage>/). */
export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const userId = session.user.id
  if (!rateLimit(`upload:${userId}`, 20, 60_000)) return NextResponse.json({ error: 'Trop d\'imports, réessayez dans une minute' }, { status: 429 })

  let form: FormData
  try { form = await req.formData() } catch { return NextResponse.json({ error: 'Envoi invalide ou trop volumineux' }, { status: 400 }) }
  const workspaceId = String(form.get('workspaceId') ?? '')
  if (!workspaceId) return NextResponse.json({ error: 'Espace requis' }, { status: 400 })
  const member = await prisma.workspaceMember.findFirst({ where: { userId, workspaceId }, select: { role: true } })
  if (!member) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const files = availability(member.role).find((g) => g.group === 'fichiers')
  if (!files?.available) return NextResponse.json({ error: files?.reason ?? 'Outils fichiers indisponibles' }, { status: 403 })

  const blobs = form.getAll('files').filter((f): f is File => typeof f === 'object' && f !== null && 'arrayBuffer' in f)
  const paths = form.getAll('paths').map(String)
  if (!blobs.length) return NextResponse.json({ error: 'Aucun fichier reçu' }, { status: 400 })
  if (blobs.length > UPLOAD_LIMITS.maxFiles) return NextResponse.json({ error: `Trop de fichiers (max. ${UPLOAD_LIMITS.maxFiles})` }, { status: 400 })
  const total = blobs.reduce((s, f) => s + f.size, 0)
  if (total > UPLOAD_LIMITS.maxTotalBytes) return NextResponse.json({ error: `Import trop volumineux (max. ${Math.round(UPLOAD_LIMITS.maxTotalBytes / 1048576)} Mo)` }, { status: 400 })

  try {
    const entries: ImportEntry[] = []
    for (let i = 0; i < blobs.length; i++) {
      entries.push({ path: paths[i] || blobs[i].name || `fichier-${i + 1}`, data: new Uint8Array(await blobs[i].arrayBuffer()) })
    }
    const result = importFiles(workspaceDir(workspaceId), entries)
    await audit(userId, 'outil.import', workspaceId, { dossier: result.dossier, fichiers: result.fichiers, octets: result.octets, archives: result.archives.length })
    return NextResponse.json({ ok: true, ...result })
  } catch (e) {
    if (e instanceof ToolError) return NextResponse.json({ error: e.message }, { status: 400 })
    console.error('[upload]', e)
    return NextResponse.json({ error: 'Échec de l\'import' }, { status: 500 })
  }
}
