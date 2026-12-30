import fs from 'node:fs'
import path from 'node:path'
import { unzipSync } from 'fflate'
import { mkdirShared } from './git-tools'
import { relativeTo, resolveInside, ToolError } from './workspace-fs'

/** Entrées volumineuses de l'utilisateur (messages très longs, fichiers, dossiers, archives .zip) déposées dans l'espace de travail. */

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-')

function writeShared(file: string, data: Uint8Array | string) {
  fs.writeFileSync(file, data)
  try { fs.chmodSync(file, 0o666) } catch { /* ignore */ }
}

/** Enregistre un message très long dans entrees/ et renvoie son chemin relatif. */
export function saveLongMessage(ws: string, message: string) {
  const dir = resolveInside(ws, 'entrees')
  mkdirShared(ws, dir)
  const file = path.join(dir, `message-${stamp()}.md`)
  writeShared(file, message)
  return relativeTo(ws, file)
}

/** Message transmis au modèle pour un message trop long : début du texte + emplacement du texte complet. */
export function longMessagePointer(message: string, rel: string, head = 4000) {
  const lines = message.split('\n').length
  return `${message.slice(0, head)}\n\n[… MESSAGE TRÈS LONG : ${message.length} caractères, ${lines} lignes. Le texte COMPLET est enregistré dans l'espace de travail : « ${rel} ». Lis-le entièrement par morceaux avec lire_fichier (paramètres debut/lignes) avant de répondre, et traite TOUT son contenu.]`
}

export const UPLOAD_LIMITS = {
  maxTotalBytes: Number(process.env.KYRIONN_UPLOAD_MAX_BYTES) || 200 * 1024 * 1024,
  maxFiles: Number(process.env.KYRIONN_UPLOAD_MAX_FILES) || 10_000,
  maxFileBytes: Number(process.env.KYRIONN_UPLOAD_MAX_FILE_BYTES) || 50 * 1024 * 1024,
}

const SKIP = /(^|\/)(node_modules|\.git|\.next|\.turbo|\.cache|__pycache__|\.venv|venv|dist\/\.cache)(\/|$)|(^|\/)\.DS_Store$|(^|\/)__MACOSX(\/|$)/

/** Nettoie un chemin relatif fourni par le navigateur (dossier importé) : pas de chemin absolu, pas de « .. ». */
export function cleanRelPath(p: string) {
  const parts = p.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.')
  if (!parts.length || parts.some((s) => s === '..' || s.includes('\0'))) return null
  return parts.map((s) => s.slice(0, 200)).join('/')
}

export interface ImportEntry { path: string; data: Uint8Array }
export interface ImportResult { dossier: string; fichiers: number; octets: number; ignores: number; archives: string[]; apercu: string[] }

/** Écrit les fichiers importés sous imports/<horodatage>/ ; les archives .zip sont extraites dans un dossier du même nom. */
export function importFiles(ws: string, entries: ImportEntry[]): ImportResult {
  const base = resolveInside(ws, path.join('imports', stamp()))
  mkdirShared(ws, base)
  let files = 0
  let bytes = 0
  let skipped = 0
  const archives: string[] = []
  const written: string[] = []
  const put = (rel: string, data: Uint8Array) => {
    const clean = cleanRelPath(rel)
    if (!clean || SKIP.test(clean)) { skipped++; return }
    if (data.byteLength > UPLOAD_LIMITS.maxFileBytes) { skipped++; return }
    if (++files > UPLOAD_LIMITS.maxFiles) throw new ToolError(`Trop de fichiers (max. ${UPLOAD_LIMITS.maxFiles})`, 'invalide')
    bytes += data.byteLength
    if (bytes > UPLOAD_LIMITS.maxTotalBytes) throw new ToolError(`Import trop volumineux (max. ${Math.round(UPLOAD_LIMITS.maxTotalBytes / 1048576)} Mo, archives décompressées comprises)`, 'invalide')
    const target = resolveInside(base, clean)
    mkdirShared(ws, path.dirname(target))
    writeShared(target, data)
    if (written.length < 60) written.push(relativeTo(ws, target))
  }
  for (const e of entries) {
    const clean = cleanRelPath(e.path)
    if (clean && /\.zip$/i.test(clean)) {
      let unz: Record<string, Uint8Array>
      // Protection contre les « bombes zip » : tailles décompressées déclarées vérifiées AVANT extraction
      let planned = bytes
      let tooBig = false
      const filter = (f: { name: string; originalSize: number }) => {
        if (f.name.endsWith('/')) return false
        if (SKIP.test(f.name) || f.originalSize > UPLOAD_LIMITS.maxFileBytes) { skipped++; return false }
        planned += f.originalSize
        if (planned > UPLOAD_LIMITS.maxTotalBytes) tooBig = true
        return !tooBig
      }
      try { unz = unzipSync(e.data, { filter }) } catch { put(clean, e.data); continue }
      if (tooBig) throw new ToolError(`Archive ${clean} trop volumineuse une fois décompressée (max. ${Math.round(UPLOAD_LIMITS.maxTotalBytes / 1048576)} Mo)`, 'invalide')
      const folder = clean.replace(/\.zip$/i, '')
      archives.push(folder)
      const names = Object.keys(unz).filter((n) => !n.endsWith('/'))
      // Archive « mon-app.zip » contenant déjà un dossier racine « mon-app/ » : pas de dossier en double
      const root = `${path.posix.basename(folder)}/`
      const strip = names.length > 0 && names.every((n) => n.startsWith(root))
      for (const name of names) put(`${folder}/${strip ? name.slice(root.length) : name}`, unz[name])
    } else put(e.path, e.data)
  }
  return { dossier: relativeTo(ws, base), fichiers: Math.min(files, UPLOAD_LIMITS.maxFiles), octets: bytes, ignores: skipped, archives, apercu: written }
}
