import fs from 'node:fs/promises'
import fss from 'node:fs'
import path from 'node:path'
import { resolveInside, relativeTo, ToolError } from './workspace-fs'
import { toolsConfig } from './config'

const SKIP_DESCEND = new Set(['node_modules', '.git', '.next', '.build', 'dist', '.cache', '.npm-cache'])

export async function listFiles(base: string, rel = '.', profondeur = 2) {
  const root = resolveInside(base, rel)
  const st = await fs.stat(root).catch(() => null)
  if (!st) throw new ToolError(`« ${rel} » n'existe pas`, 'introuvable')
  if (!st.isDirectory()) throw new ToolError(`« ${rel} » n'est pas un dossier`, 'invalide')
  const entries: string[] = []
  const maxDepth = Math.min(Math.max(profondeur, 1), 4)
  async function walk(dir: string, depth: number) {
    const items = (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))
    for (const it of items) {
      if (entries.length >= 500) return
      const full = path.join(dir, it.name)
      const r = relativeTo(base, full)
      if (it.isDirectory()) {
        entries.push(`${r}/`)
        if (depth < maxDepth && !SKIP_DESCEND.has(it.name)) await walk(full, depth + 1)
      } else if (it.isSymbolicLink()) entries.push(`${r} -> (lien)`)
      else entries.push(r)
    }
  }
  await walk(root, 1)
  return { dossier: relativeTo(base, root), entrees: entries, tronque: entries.length >= 500 }
}

export async function readFile(base: string, rel: string, debut = 1, lignes = 400) {
  const p = resolveInside(base, rel)
  const st = await fs.stat(p).catch(() => null)
  if (!st || !st.isFile()) throw new ToolError(`Fichier « ${rel} » introuvable`, 'introuvable')
  if (st.size > toolsConfig().fileMaxBytes) throw new ToolError(`Fichier trop volumineux (${st.size} octets) : utilisez une commande (head, sed -n) pour en lire une partie`, 'limite')
  const buf = await fs.readFile(p)
  if (buf.includes(0)) throw new ToolError('Fichier binaire : lecture texte impossible', 'binaire')
  const all = buf.toString('utf8').split('\n')
  const start = Math.max(1, Math.floor(debut))
  const count = Math.min(Math.max(1, Math.floor(lignes)), 2000)
  const slice = all.slice(start - 1, start - 1 + count)
  return { fichier: relativeTo(base, p), total_lignes: all.length, debut: start, fin: start + slice.length - 1, contenu: slice.map((l, i) => `${String(start + i).padStart(5)}| ${l}`).join('\n') }
}

async function writeRaw(p: string, content: string) {
  if (Buffer.byteLength(content) > toolsConfig().fileMaxBytes) throw new ToolError('Contenu trop volumineux', 'limite')
  await fs.mkdir(path.dirname(p), { recursive: true, mode: 0o777 })
  await fs.writeFile(p, content, { mode: 0o666 })
  await fs.chmod(p, 0o666).catch(() => {})
}

export async function writeFile(base: string, rel: string, contenu: string) {
  const p = resolveInside(base, rel)
  const existed = fss.existsSync(p)
  if (existed && !(await fs.stat(p)).isFile()) throw new ToolError(`« ${rel} » est un dossier`, 'invalide')
  const before = existed ? await fs.readFile(p, 'utf8') : ''
  await writeRaw(p, contenu)
  return { fichier: relativeTo(base, p), cree: !existed, octets: Buffer.byteLength(contenu), diff: unifiedDiff(before, contenu, relativeTo(base, p)) }
}

export async function editFile(base: string, rel: string, ancien: string, nouveau: string) {
  const p = resolveInside(base, rel)
  const st = await fs.stat(p).catch(() => null)
  if (!st || !st.isFile()) throw new ToolError(`Fichier « ${rel} » introuvable`, 'introuvable')
  const before = await fs.readFile(p, 'utf8')
  if (!ancien) throw new ToolError('Le texte à remplacer est vide', 'invalide')
  const count = before.split(ancien).length - 1
  if (count === 0) throw new ToolError('Texte à remplacer introuvable (il doit correspondre exactement, espaces compris)', 'introuvable')
  if (count > 1) throw new ToolError(`Texte à remplacer présent ${count} fois : ajoutez du contexte pour qu'il soit unique`, 'ambigu')
  const after = before.replace(ancien, () => nouveau)
  await writeRaw(p, after)
  return { fichier: relativeTo(base, p), diff: unifiedDiff(before, after, relativeTo(base, p)) }
}

export async function deleteFile(base: string, rel: string) {
  const p = resolveInside(base, rel)
  if (p === base) throw new ToolError('Impossible de supprimer la racine de l\'espace de travail', 'refuse')
  const st = await fs.lstat(p).catch(() => null)
  if (!st) throw new ToolError(`« ${rel} » n'existe pas`, 'introuvable')
  await fs.rm(p, { recursive: true, force: true })
  return { supprime: relativeTo(base, p), type: st.isDirectory() ? 'dossier' : 'fichier' }
}

/** Diff unifié ligne à ligne (préfixe/suffixe communs + LCS sur la partie modifiée), borné en taille. */
export function unifiedDiff(a: string, b: string, name: string, context = 3): string {
  if (a === b) return '(aucun changement)'
  const A = a === '' ? [] : a.split('\n')
  const B = b === '' ? [] : b.split('\n')
  let pre = 0
  while (pre < A.length && pre < B.length && A[pre] === B[pre]) pre++
  let suf = 0
  while (suf < A.length - pre && suf < B.length - pre && A[A.length - 1 - suf] === B[B.length - 1 - suf]) suf++
  const a2 = A.slice(pre, A.length - suf)
  const b2 = B.slice(pre, B.length - suf)
  const ops: string[] = []
  if (a2.length * b2.length > 4_000_000) {
    a2.forEach((l) => ops.push(`-${l}`)); b2.forEach((l) => ops.push(`+${l}`))
  } else {
    const n = a2.length, m = b2.length
    const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a2[i] === b2[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    let i = 0, j = 0
    while (i < n && j < m) {
      if (a2[i] === b2[j]) { ops.push(` ${a2[i]}`); i++; j++ }
      else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push(`-${a2[i++]}`)
      else ops.push(`+${b2[j++]}`)
    }
    while (i < n) ops.push(`-${a2[i++]}`)
    while (j < m) ops.push(`+${b2[j++]}`)
  }
  const before = A.slice(Math.max(0, pre - context), pre).map((l) => ` ${l}`)
  const after = A.slice(A.length - suf, A.length - suf + context).map((l) => ` ${l}`)
  const startA = Math.max(1, pre - context + 1)
  const lines = [`--- ${A.length ? name : '/dev/null'}`, `+++ ${name}`, `@@ -${startA} +${startA} @@`, ...before, ...ops, ...after]
  const out = lines.join('\n')
  return out.length > 20_000 ? out.slice(0, 20_000) + '\n… [diff tronqué]' : out
}
