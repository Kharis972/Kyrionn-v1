import fs from 'node:fs'
import path from 'node:path'
import { toolsConfig } from './config'

export class ToolError extends Error {
  constructor(message: string, public code: string = 'erreur') { super(message) }
}

const ID = /^[a-zA-Z0-9_-]{6,64}$/

/** Dossier dédié à un espace de travail (créé au besoin). Les fichiers de l'application n'y sont jamais montés. */
export function workspaceDir(workspaceId: string, root = toolsConfig().root): string {
  if (!ID.test(workspaceId)) throw new ToolError('Identifiant d\'espace invalide', 'invalide')
  const dir = path.join(root, `ws-${workspaceId}`)
  if (!fs.existsSync(root)) fs.mkdirSync(root, { recursive: true, mode: 0o711 })
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { mode: 0o777 })
    fs.chmodSync(dir, 0o777) // l'utilisateur isolé et l'application doivent tous deux pouvoir écrire
  }
  return fs.realpathSync(dir)
}

/**
 * Résout un chemin demandé par le modèle en restant DANS l'espace de travail.
 * Les liens symboliques sont résolus : un lien pointant hors de l'espace est refusé.
 */
export function resolveInside(base: string, requested: string | undefined): string {
  const rel = (requested ?? '.').trim() || '.'
  if (rel.includes('\0')) throw new ToolError('Chemin invalide', 'invalide')
  const target = path.resolve(base, rel)
  const check = (p: string) => {
    if (p !== base && !p.startsWith(base + path.sep)) throw new ToolError(`Accès refusé : « ${rel} » est en dehors de l'espace de travail`, 'hors_espace')
  }
  check(target)
  // Résolution du chemin réel de l'ancêtre existant le plus proche (protection contre les liens symboliques)
  let probe = target
  while (!fs.existsSync(/*turbopackIgnore: true*/ probe)) probe = path.dirname(probe)
  const real = fs.realpathSync(/*turbopackIgnore: true*/ probe)
  check(real)
  return target
}

export function relativeTo(base: string, p: string) { return path.relative(base, p) || '.' }
