import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { zipSync, unzipSync } from 'fflate'
import { resolveInside, ToolError } from './workspace-fs'

/** Studio de production : espace par projet, manifeste de suivi, images réelles, archives vérifiées. */
export const PROJECTS_DIR = 'projets'
export const PROJECT_DIRS = ['project', 'assets', 'source', 'tests', 'documentation', 'build', 'exports', 'logs'] as const
export const PHASES = ['Analyse', 'Planification', 'Attribution', 'Conception', 'Production', 'Intégration', 'Tests', 'Corrections', 'Validation', 'Livraison'] as const
export const STATUTS = ['en_attente', 'en_cours', 'termine', 'echec', 'bloque', 'en_validation'] as const
export type Statut = typeof STATUTS[number]
/** Nombre d'échecs d'une même tâche avant blocage (détection des boucles de correction). */
export const MAX_TENTATIVES = 3

export interface Tache { id: string; titre: string; agent: string; phase: number; statut: Statut; tentatives: number; preuve?: string; erreur?: string; maj_le: string }
export interface Livrable { fichier: string; type: string; octets: number; sha256: string; cree_le: string; url?: string }
export interface Manifest {
  version: 1; projet: string; slug: string; type: string; demande: string; cree_le: string; maj_le: string
  statut: Statut; phase_courante: number
  phases: { num: number; nom: string; statut: Statut }[]
  taches: Tache[]; livrables: Livrable[]
  journal: { t: string; agent?: string; message: string }[]
  progression: { terminees: number; total: number; pourcentage: number }
}

const now = () => new Date().toISOString()
export const slugify = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)

function projectDir(ws: string, projet: string) {
  const slug = slugify(projet)
  if (!slug) throw new ToolError('Nom de projet invalide', 'invalide')
  return { slug, dir: resolveInside(ws, `${PROJECTS_DIR}/${slug}`) }
}

function writeShared(file: string, data: string | Uint8Array) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o777 })
  fs.writeFileSync(file, data, { mode: 0o666 })
  try { fs.chmodSync(file, 0o666) } catch { /* fichier d'un autre utilisateur */ }
}

export function readManifest(ws: string, projet: string): Manifest {
  const { dir } = projectDir(ws, projet)
  const f = path.join(dir, 'manifest.json')
  if (!fs.existsSync(f)) throw new ToolError(`Projet « ${projet} » introuvable : appelez d'abord preparer_espace`, 'introuvable')
  try { return JSON.parse(fs.readFileSync(f, 'utf8')) as Manifest } catch { throw new ToolError('manifest.json illisible (JSON invalide)', 'invalide') }
}

export function computeProgress(m: Manifest) {
  const total = m.taches.length
  const terminees = m.taches.filter((t) => t.statut === 'termine').length
  m.progression = { terminees, total, pourcentage: total ? Math.round((terminees / total) * 100) : 0 }
  if (m.taches.some((t) => t.statut === 'bloque')) m.statut = 'bloque'
  else if (m.phase_courante >= 10 && total > 0 && terminees === total) m.statut = 'termine'
  else if (m.taches.some((t) => t.statut === 'en_validation') && m.phase_courante >= 9) m.statut = 'en_validation'
  else m.statut = total ? 'en_cours' : 'en_attente'
  return m.progression
}

function saveManifest(ws: string, m: Manifest, logLine?: string, agent?: string) {
  const { dir } = projectDir(ws, m.slug)
  m.maj_le = now()
  if (logLine) {
    m.journal.push({ t: m.maj_le, ...(agent ? { agent } : {}), message: logLine.slice(0, 500) })
    if (m.journal.length > 300) m.journal = m.journal.slice(-300)
    fs.appendFileSync(path.join(dir, 'logs', 'journal.log'), `${m.maj_le} [${agent ?? 'orchestrator'}] ${logLine.replace(/\n/g, ' ')}\n`)
  }
  computeProgress(m)
  writeShared(path.join(dir, 'manifest.json'), JSON.stringify(m, null, 2))
}

export function prepareProject(ws: string, a: { projet: string; type?: string; demande?: string; nouveau?: boolean }, agent?: string) {
  let { slug, dir } = projectDir(ws, a.projet)
  const exists = fs.existsSync(path.join(dir, 'manifest.json'))
  if (exists && !a.nouveau) {
    const m = readManifest(ws, slug)
    saveManifest(ws, m, 'Reprise du projet existant', agent)
    return { reprise: true, projet: slug, dossier: `${PROJECTS_DIR}/${slug}`, manifeste: m }
  }
  if (exists) { // conflit de nom : nouveau dossier suffixé, l'existant n'est jamais écrasé
    let i = 2
    while (fs.existsSync(resolveInside(ws, `${PROJECTS_DIR}/${slug}-${i}`))) i++
    slug = `${slug}-${i}`; dir = resolveInside(ws, `${PROJECTS_DIR}/${slug}`)
  }
  for (const d of PROJECT_DIRS) { fs.mkdirSync(path.join(dir, d), { recursive: true, mode: 0o777 }); try { fs.chmodSync(path.join(dir, d), 0o777) } catch { /* ignore */ } }
  const t = now()
  const m: Manifest = {
    version: 1, projet: a.projet.slice(0, 120), slug, type: (a.type ?? 'non précisé').slice(0, 80), demande: (a.demande ?? '').slice(0, 4000), cree_le: t, maj_le: t,
    statut: 'en_cours', phase_courante: 1, phases: PHASES.map((nom, i) => ({ num: i + 1, nom, statut: i === 0 ? 'en_cours' : 'en_attente' })),
    taches: [], livrables: [], journal: [], progression: { terminees: 0, total: 0, pourcentage: 0 },
  }
  writeShared(path.join(dir, 'logs', 'journal.log'), '')
  saveManifest(ws, m, `Espace de projet créé (${PROJECT_DIRS.join(', ')})`, agent)
  return { reprise: false, projet: slug, dossier: `${PROJECTS_DIR}/${slug}`, sous_dossiers: PROJECT_DIRS, manifeste: m }
}

const asStatut = (v: unknown): Statut | null => (typeof v === 'string' && (STATUTS as readonly string[]).includes(v) ? (v as Statut) : null)

export function updateTasks(ws: string, a: { projet: string; phase?: number; taches?: unknown[]; livrables?: unknown[]; note?: string }, agent?: string) {
  const m = readManifest(ws, a.projet)
  const alerts: string[] = []
  const lines: string[] = []
  if (typeof a.phase === 'number' && a.phase >= 1 && a.phase <= 10) {
    m.phase_courante = Math.floor(a.phase)
    for (const p of m.phases) p.statut = p.num < m.phase_courante ? 'termine' : p.num === m.phase_courante ? 'en_cours' : 'en_attente'
    lines.push(`Phase ${m.phase_courante} – ${PHASES[m.phase_courante - 1]}`)
  }
  for (const raw of a.taches ?? []) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 40) : null
    if (!id) continue
    let t = m.taches.find((x) => x.id === id)
    if (!t) {
      if (m.taches.length >= 200) { alerts.push('Limite de 200 tâches atteinte'); continue }
      t = { id, titre: '', agent: agent ?? 'orchestrator', phase: m.phase_courante, statut: 'en_attente', tentatives: 0, maj_le: now() }
      m.taches.push(t)
    }
    if (typeof r.titre === 'string') t.titre = r.titre.slice(0, 200)
    if (typeof r.agent === 'string') t.agent = r.agent.slice(0, 40)
    if (typeof r.phase === 'number' && r.phase >= 1 && r.phase <= 10) t.phase = Math.floor(r.phase)
    if (typeof r.preuve === 'string') t.preuve = r.preuve.slice(0, 500)
    if (typeof r.erreur === 'string') t.erreur = r.erreur.slice(0, 800)
    const st = asStatut(r.statut)
    if (st) {
      if (st === 'echec') {
        t.tentatives += 1
        if (t.tentatives >= MAX_TENTATIVES) {
          t.statut = 'bloque'
          alerts.push(`Tâche ${id} : ${t.tentatives} échecs, boucle de correction arrêtée → statut « bloque ». Changez d'approche ou signalez le blocage à l'utilisateur.`)
        } else t.statut = 'echec'
      } else if (st === 'termine' && !t.preuve) {
        t.statut = 'en_validation'
        alerts.push(`Tâche ${id} : « termine » refusé sans preuve (fichier, commande et code de retour) → statut « en_validation ».`)
      } else t.statut = st
    }
    t.maj_le = now()
    lines.push(`Tâche ${id} → ${t.statut}${t.tentatives ? ` (échecs ${t.tentatives})` : ''}`)
  }
  for (const f of a.livrables ?? []) if (typeof f === 'string' && f.trim()) lines.push(addDeliverable(ws, m, f.trim()).message)
  if (a.note) lines.push(a.note.slice(0, 300))
  saveManifest(ws, m, lines.join(' ; ') || 'Mise à jour', agent)
  return { projet: m.slug, statut: m.statut, phase: m.phase_courante, progression: m.progression, alertes: alerts, taches: m.taches, livrables: m.livrables }
}

export function downloadUrl(workspaceId: string, rel: string) {
  return `/api/assistant/exports?workspaceId=${encodeURIComponent(workspaceId)}&fichier=${encodeURIComponent(rel)}`
}

/** Ajoute un livrable après avoir vérifié qu'il existe réellement (taille et empreinte SHA-256). */
function addDeliverable(ws: string, m: Manifest, relToProject: string, type?: string) {
  const { dir } = projectDir(ws, m.slug)
  const abs = resolveInside(dir, relToProject)
  const st = fs.existsSync(abs) ? fs.statSync(abs) : null
  if (!st?.isFile()) return { ok: false, message: `Livrable refusé : ${relToProject} n'existe pas` }
  const rel = path.relative(dir, abs).split(path.sep).join('/')
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex')
  const ext = path.extname(rel).slice(1).toLowerCase()
  const l: Livrable = { fichier: rel, type: type ?? (ext || 'fichier'), octets: st.size, sha256, cree_le: now() }
  m.livrables = [...m.livrables.filter((x) => x.fichier !== rel), l]
  return { ok: true, message: `Livrable ${rel} (${st.size} octets)`, livrable: l }
}

const ASPECTS = ['1:1', '16:9', '9:16', '4:3', '3:4'] as const
export type ImageGenerator = (prompt: string, aspect: string, signal: AbortSignal) => Promise<{ data: Buffer; tokens: number }>

export function sniffImage(b: Uint8Array): { ext: string; mime: string } | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: 'png', mime: 'image/png' }
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' }
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return { ext: 'webp', mime: 'image/webp' }
  return null
}

export async function generateImageFile(ws: string, workspaceId: string, a: { projet: string; prompt: string; fichier?: string; format?: string }, gen: ImageGenerator | undefined, signal: AbortSignal, agent?: string) {
  if (!gen) throw new ToolError('Génération d\'image indisponible dans cette session', 'indisponible')
  const prompt = a.prompt.trim()
  if (prompt.length < 3) throw new ToolError('Description de l\'image trop courte', 'invalide')
  const m = readManifest(ws, a.projet)
  const aspect = (ASPECTS as readonly string[]).includes(a.format ?? '') ? a.format! : '1:1'
  const { data, tokens } = await gen(prompt.slice(0, 3000), aspect, signal)
  const kind = sniffImage(data)
  if (!kind) throw new ToolError('Le moteur n\'a pas renvoyé une image valide (signature PNG/JPEG/WebP absente)', 'invalide')
  const base = slugify((a.fichier ?? '').replace(/\.[a-z0-9]+$/i, '')) || `image-${Date.now()}`
  const rel = `assets/${base}.${kind.ext}`
  const { dir } = projectDir(ws, m.slug)
  writeShared(resolveInside(dir, rel), data)
  const d = addDeliverable(ws, m, rel, kind.mime)
  saveManifest(ws, m, `Image générée : ${rel} (${data.length} octets, ${aspect})`, agent)
  const full = `${PROJECTS_DIR}/${m.slug}/${rel}`
  return { fichier: full, mime: kind.mime, octets: data.length, format: aspect, sha256: d.livrable?.sha256, jetons: tokens, url: downloadUrl(workspaceId, full) }
}

const ZIP_SKIP_DIRS = new Set(['node_modules', '.git', '.next', '.cache', '.turbo', '.npm', '.npm-cache', '.yarn', '__pycache__', '.venv', 'venv', '.expo', '.gradle', 'exports'])
const SECRET_FILE = /^(\.env(\..*)?|\.npmrc|\.pypirc|id_rsa.*|id_ed25519.*|.*\.pem|.*\.key|.*\.p12|.*\.pfx|credentials\.json|service-account.*\.json)$/i
const ZIP_MAX_TOTAL = 50 * 1024 * 1024
const ZIP_MAX_FILES = 5000

export function isExcludedFromArchive(name: string) { return SECRET_FILE.test(name) && name !== '.env.example' }

export function createArchive(ws: string, workspaceId: string, a: { projet: string; nom?: string; dossier?: string }, agent?: string) {
  const m = readManifest(ws, a.projet)
  const { dir } = projectDir(ws, m.slug)
  const src = a.dossier ? resolveInside(ws, a.dossier) : dir
  if (!fs.existsSync(src) || !fs.statSync(src).isDirectory()) throw new ToolError(`Dossier « ${a.dossier} » introuvable`, 'introuvable')
  const entries: Record<string, Uint8Array> = {}
  const excluded: string[] = []
  let total = 0
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name)
      const rel = path.relative(src, full).split(path.sep).join('/')
      if (e.isSymbolicLink()) { excluded.push(`${rel} (lien)`); continue }
      if (e.isDirectory()) { if (ZIP_SKIP_DIRS.has(e.name) || (d === src && e.name === 'logs' && src === dir)) { excluded.push(`${rel}/`); continue } walk(full); continue }
      if (!e.isFile()) continue
      if (isExcludedFromArchive(e.name)) { excluded.push(`${rel} (secret)`); continue }
      const size = fs.statSync(full).size
      if (total + size > ZIP_MAX_TOTAL || Object.keys(entries).length >= ZIP_MAX_FILES) throw new ToolError('Archive trop volumineuse (limite 50 Mo / 5000 fichiers)', 'limite')
      entries[rel] = new Uint8Array(fs.readFileSync(full)); total += size
    }
  }
  walk(src)
  const names = Object.keys(entries)
  if (!names.length) throw new ToolError('Aucun fichier à archiver', 'vide')
  const zip = zipSync(entries, { level: 6 })
  // Vérification d'intégrité : relecture de l'archive, mêmes fichiers et mêmes contenus, aucun secret
  const back = unzipSync(zip)
  const backNames = Object.keys(back)
  const mismatch = names.filter((n) => !back[n] || Buffer.compare(Buffer.from(back[n]), Buffer.from(entries[n])) !== 0)
  const leaked = backNames.filter((n) => isExcludedFromArchive(n.split('/').pop() ?? ''))
  if (backNames.length !== names.length || mismatch.length || leaked.length) throw new ToolError(`Vérification de l'archive échouée (fichiers différents : ${mismatch.length}, secrets : ${leaked.length})`, 'integrite')
  const nom = slugify((a.nom ?? m.slug).replace(/\.zip$/i, '')) || m.slug
  const rel = `exports/${nom}.zip`
  writeShared(resolveInside(dir, rel), zip)
  const d = addDeliverable(ws, m, rel, 'application/zip')
  saveManifest(ws, m, `Archive ${rel} : ${names.length} fichiers, ${zip.length} octets, intégrité vérifiée`, agent)
  const full = `${PROJECTS_DIR}/${m.slug}/${rel}`
  return {
    archive: full, octets: zip.length, fichiers: names.length, contenu: names.slice(0, 200), contenu_tronque: names.length > 200,
    exclus: excluded.slice(0, 100), sha256: d.livrable?.sha256, verification: 'archive relue : mêmes fichiers, contenus identiques, aucun fichier secret',
    readme_present: names.some((n) => /(^|\/)readme(\.md|\.txt)?$/i.test(n)), url: downloadUrl(workspaceId, full),
  }
}

/** Liste des projets du studio d'un espace (pour l'interface). */
export function listProjects(ws: string) {
  const root = path.join(ws, PROJECTS_DIR)
  if (!fs.existsSync(root)) return []
  const out: Manifest[] = []
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (!e.isDirectory()) continue
    try { out.push(JSON.parse(fs.readFileSync(path.join(root, e.name, 'manifest.json'), 'utf8'))) } catch { /* pas un projet */ }
  }
  return out.sort((x, y) => (y.maj_le ?? '').localeCompare(x.maj_le ?? ''))
}

/** Chemin téléchargeable : uniquement projets/<slug>/(exports|assets)/… */
export function resolveDownload(ws: string, rel: string) {
  if (!/^projets\/[a-z0-9-]+\/(exports|assets)\/[^\0]+$/.test(rel) || rel.includes('..')) throw new ToolError('Fichier non téléchargeable', 'refuse')
  const abs = resolveInside(ws, rel)
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new ToolError('Fichier introuvable', 'introuvable')
  return abs
}

/** Appel réel du moteur d'images de la plateforme (clé serveur, jamais transmise au modèle). */
export async function platformImage(prompt: string, aspect: string, signal: AbortSignal): Promise<{ data: Buffer; tokens: number }> {
  const key = process.env.ABACUSAI_API_KEY
  if (!key) throw new ToolError('Moteur d\'images non configuré sur ce serveur', 'indisponible')
  const ctrl = new AbortController()
  const onAbort = () => ctrl.abort()
  signal.addEventListener('abort', onAbort)
  const timer = setTimeout(() => ctrl.abort(), 180_000)
  try {
    const res = await fetch('https://apps.abacus.ai/v1/chat/completions', {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: IMAGE_MODEL, messages: [{ role: 'user', content: prompt }], modalities: ['image'], image_config: { num_images: 1, aspect_ratio: aspect } }),
    })
    if (!res.ok) throw new ToolError(`Moteur d'images : HTTP ${res.status}`, 'externe')
    const j = await res.json()
    const url: string | undefined = j?.choices?.[0]?.message?.images?.[0]?.image_url?.url
    if (!url) throw new ToolError('Moteur d\'images : aucune image renvoyée', 'externe')
    let data: Buffer
    if (url.startsWith('data:')) data = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
    else {
      const r = await fetch(url, { signal: ctrl.signal })
      if (!r.ok) throw new ToolError(`Téléchargement de l'image : HTTP ${r.status}`, 'externe')
      data = Buffer.from(await r.arrayBuffer())
    }
    return { data, tokens: Number(j?.usage?.total_tokens) || 2000 }
  } catch (e) {
    if (e instanceof ToolError) throw e
    throw new ToolError(signal.aborted ? 'Annulé' : `Moteur d'images : ${(e as Error).message}`, 'externe')
  } finally { clearTimeout(timer); signal.removeEventListener('abort', onAbort) }
}
export const IMAGE_MODEL = 'gpt-6.1-terra'
