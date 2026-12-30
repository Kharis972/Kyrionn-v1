import fs from 'node:fs/promises'
import path from 'node:path'
import { resolveInside, relativeTo, ToolError } from './workspace-fs'
import { SECRET_NAME_RE } from '../project-secrets'
import { deployToVercel, VercelError, type VercelCtx } from '../vercel'
import { redact } from './redact'
import type { ToolOutcome } from './registry'

/** Contexte de déploiement d'une exécution (serveur uniquement) : jeton Vercel et coffre de secrets, jamais transmis au modèle. */
export interface DeployContext { vercel: VercelCtx | null; secrets: Record<string, string> }

interface H { ws: string; signal: AbortSignal; deploy?: DeployContext }
const s = (v: unknown, d = '') => (typeof v === 'string' ? v : d)
const names = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean) : [])

/** Valeur .env : entre guillemets si elle contient des caractères spéciaux. */
export function envLine(name: string, value: string) {
  return /^[A-Za-z0-9_./:@+-]*$/.test(value) ? `${name}=${value}` : `${name}=${JSON.stringify(value)}`
}

function pick(deploy: DeployContext | undefined, wanted: string[]) {
  const vault = deploy?.secrets ?? {}
  const bad = wanted.filter((n) => !SECRET_NAME_RE.test(n))
  if (bad.length) throw new ToolError(`Nom(s) de secret invalide(s) : ${bad.join(', ')}`, 'invalide')
  const found: Record<string, string> = {}
  const missing: string[] = []
  for (const n of wanted) { if (n in vault) found[n] = vault[n]; else missing.push(n) }
  return { found, missing }
}

async function ensureGitignore(dir: string) {
  const p = path.join(dir, '.gitignore')
  const cur = await fs.readFile(p, 'utf8').catch(() => '')
  if (/^\.env\*\s*$/m.test(cur)) return false
  await fs.writeFile(p, `${cur}${cur && !cur.endsWith('\n') ? '\n' : ''}.env*\n!.env.example\n`, { mode: 0o666 })
  await fs.chmod(p, 0o666).catch(() => {})
  return true
}

export const DEPLOY_HANDLERS: Record<string, (args: Record<string, unknown>, h: H) => Promise<ToolOutcome>> = {
  async lister_secrets(_args, h) {
    const list = Object.keys(h.deploy?.secrets ?? {}).sort()
    return {
      ok: true,
      result: { secrets: list, vercel: h.deploy?.vercel ? `connecté (${h.deploy.vercel.login ?? 'compte'})` : 'non connecté (Paramètres → Vercel)', note: 'Seuls les NOMS sont visibles. Pour en ajouter, l\'utilisateur passe par Paramètres → Secrets de projet.' },
      summary: `${list.length} secret(s) disponible(s)`,
    }
  },

  async ecrire_env(args, h) {
    const dir = resolveInside(h.ws, s(args.dossier, '.'))
    const file = s(args.fichier, '.env')
    if (!/^\.env(\.[\w-]+)?$/.test(file)) throw new ToolError('Nom de fichier refusé : utilisez .env ou .env.local', 'invalide')
    const wanted = names(args.noms)
    if (!wanted.length) throw new ToolError('Indiquez au moins un nom de secret (liste « noms »)', 'invalide')
    const { found, missing } = pick(h.deploy, wanted)
    if (!Object.keys(found).length) throw new ToolError(`Aucun de ces secrets n'existe dans le coffre : ${missing.join(', ')}. L'utilisateur doit les ajouter dans Paramètres → Secrets de projet.`, 'introuvable')
    await fs.mkdir(dir, { recursive: true })
    const target = path.join(dir, file)
    const existing = (await fs.readFile(target, 'utf8').catch(() => '')).split('\n').filter((l) => l.trim() && !Object.keys(found).some((n) => l.startsWith(`${n}=`)))
    await fs.writeFile(target, [...existing, ...Object.entries(found).map(([n, v]) => envLine(n, v))].join('\n') + '\n', { mode: 0o666 })
    await fs.chmod(target, 0o666).catch(() => {})
    const gi = await ensureGitignore(dir)
    return {
      ok: true,
      result: { fichier: relativeTo(h.ws, target), variables_ecrites: Object.keys(found), manquantes: missing, gitignore: gi ? '.env* ajouté au .gitignore' : 'déjà ignoré', note: 'Les valeurs ne sont jamais affichées. Ne lis pas ce fichier.' },
      summary: `${Object.keys(found).length} variable(s) écrite(s) dans ${relativeTo(h.ws, target)}${missing.length ? `, ${missing.length} manquante(s)` : ''}`,
    }
  },

  async deployer_vercel(args, h) {
    if (!h.deploy?.vercel) throw new ToolError('Vercel n\'est pas connecté : le propriétaire doit ajouter un jeton dans Paramètres → Vercel. En attendant, le projet reste téléchargeable en .zip ou envoyable sur GitHub.', 'non_configure')
    const dir = resolveInside(h.ws, s(args.dossier, '.'))
    const stat = await fs.stat(dir).catch(() => null)
    if (!stat?.isDirectory()) throw new ToolError(`Dossier introuvable : ${s(args.dossier, '.')}`, 'introuvable')
    const { found, missing } = pick(h.deploy, names(args.secrets))
    if (missing.length) throw new ToolError(`Secret(s) absent(s) du coffre : ${missing.join(', ')}. Ajoutez-les dans Paramètres → Secrets de projet ou retirez-les de la liste.`, 'introuvable')
    try {
      const r = await deployToVercel(h.deploy.vercel, { dir, name: s(args.nom_projet) || path.basename(dir), env: found, production: args.production !== false, signal: h.signal })
      const live = r.etat === 'READY'
      return { ok: live, result: { ...r, note: live ? 'Déploiement en ligne : vérifie-le avec lire_page_web sur l\'URL.' : `Déploiement toujours en cours (${r.etat}) : vérifie l'URL plus tard.` }, summary: `Vercel : ${r.etat} → ${r.production_url ?? r.url}` }
    } catch (e) {
      if (e instanceof VercelError) return { ok: false, result: { erreur: e.message, journaux_construction: e.logs.map((l) => redact(l, 500)) }, summary: `Vercel : ${e.message}` }
      throw e
    }
  },
}
