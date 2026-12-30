import fs from 'node:fs'
import path from 'node:path'
import { githubApi, GithubError } from '@/lib/github'
import type { CommandResult } from './exec'
import { assertSafeRepoConfig, authHint, checkBranch, normalizeRepoUrl, repoDir, runGit } from './git'
import { relativeTo, resolveInside, ToolError } from './workspace-fs'

/** Contexte GitHub de l'exécution : jeton déchiffré côté serveur (jamais transmis au modèle) et identité des commits. */
export interface GitContext { token: string | null; login: string | null; identity: { name: string; email: string } }

export interface GitToolCtx { ws: string; signal: AbortSignal; github?: GitContext }

type Out = { ok: boolean; result: Record<string, unknown>; summary: string }

const LONG = 600_000
const s = (v: unknown, d = '') => (typeof v === 'string' ? v : d)

function brief(r: CommandResult) {
  return { commande: r.commande, code_retour: r.code_retour, stdout: r.stdout, stderr: r.stderr, delai_depasse: r.delai_depasse, annule: r.annule }
}
const okRun = (r: CommandResult) => !r.annule && !r.delai_depasse && r.code_retour === 0

function failed(r: CommandResult, what: string, host = 'github.com', hasToken = false): Out {
  const hint = authHint(r.stderr, hasToken, host)
  const state = r.annule ? 'annulé' : r.delai_depasse ? 'délai dépassé' : `code ${r.code_retour}`
  return { ok: false, result: { ...brief(r), ...(hint ? { conseil: hint } : {}) }, summary: `${what} → ${state}${hint ? ` (${hint.split(':')[0]})` : ''}` }
}

/** Crée les dossiers manquants en écriture partagée (Git s'exécute sous l'utilisateur isolé). */
export function mkdirShared(ws: string, dir: string) {
  const missing: string[] = []
  for (let d = dir; d.startsWith(ws) && d !== ws && !fs.existsSync(d); d = path.dirname(d)) missing.unshift(d)
  for (const d of missing) { fs.mkdirSync(d); try { fs.chmodSync(d, 0o777) } catch { /* ignore */ } }
}

function tokenFor(host: string, c: GitToolCtx) { return host === 'github.com' ? c.github?.token ?? null : null }

function needToken(c: GitToolCtx) {
  if (!c.github?.token) throw new ToolError('Aucun jeton GitHub n\'est configuré pour cet espace : le propriétaire doit en ajouter un dans Paramètres → GitHub (droits « Contents » et « Administration » en lecture/écriture pour créer des dépôts).', 'indisponible')
  return c.github.token
}

async function originOf(dir: string, c: GitToolCtx) {
  const r = await runGit(['remote', 'get-url', 'origin'], { cwd: dir, ws: c.ws, signal: c.signal, timeoutMs: 20_000 })
  if (!okRun(r)) throw new ToolError('Aucun dépôt distant « origin » : utilisez github_creer_depot avec ce dossier, ou clonez le dépôt avec git_cloner.', 'invalide')
  return normalizeRepoUrl(r.stdout.trim())
}

export async function gitClone(args: Record<string, unknown>, c: GitToolCtx): Promise<Out> {
  const ref = normalizeRepoUrl(s(args.url))
  const rel = s(args.dossier).trim() || ref.repo
  const target = resolveInside(c.ws, rel)
  if (fs.existsSync(target) && fs.readdirSync(target).length) {
    const isRepo = fs.existsSync(path.join(target, '.git'))
    throw new ToolError(`Le dossier « ${relativeTo(c.ws, target)} » existe déjà${isRepo ? ' et contient un dépôt : utilisez git_tirer pour le mettre à jour' : ' et n\'est pas vide : choisissez un autre « dossier »'}.`, 'invalide')
  }
  mkdirShared(c.ws, path.dirname(target))
  const token = tokenFor(ref.host, c)
  const branch = s(args.branche).trim()
  const r = await runGit(['clone', ...(branch ? ['--branch', checkBranch(branch)] : []), '--', ref.url, relativeTo(c.ws, target)], { cwd: c.ws, ws: c.ws, token, signal: c.signal, timeoutMs: LONG })
  if (!okRun(r)) return failed(r, `Clonage de ${ref.fullName}`, ref.host, !!token)
  const head = await runGit(['log', '-1', '--format=%h %s (%an, %ar)'], { cwd: target, ws: c.ws, signal: c.signal, timeoutMs: 20_000 })
  const entries = fs.readdirSync(target).filter((e) => e !== '.git').sort().slice(0, 80)
  return {
    ok: true,
    result: { depot: ref.fullName, hote: ref.host, dossier: relativeTo(c.ws, target), dernier_commit: head.stdout.trim(), contenu_racine: entries, prive_avec_jeton: !!token },
    summary: `Dépôt ${ref.fullName} cloné dans ${relativeTo(c.ws, target)}`,
  }
}

export async function gitInit(args: Record<string, unknown>, c: GitToolCtx): Promise<Out> {
  const dir = resolveInside(c.ws, s(args.dossier, '.'))
  if (fs.existsSync(path.join(dir, '.git'))) return { ok: true, result: { dossier: relativeTo(c.ws, dir), deja_initialise: true }, summary: `${relativeTo(c.ws, dir)} est déjà un dépôt Git` }
  mkdirShared(c.ws, dir)
  const r = await runGit(['init', '-b', checkBranch(s(args.branche).trim() || 'main')], { cwd: dir, ws: c.ws, signal: c.signal, timeoutMs: 30_000 })
  if (!okRun(r)) return failed(r, 'git init')
  return { ok: true, result: { dossier: relativeTo(c.ws, dir), ...brief(r) }, summary: `Dépôt Git initialisé dans ${relativeTo(c.ws, dir)}` }
}

export async function gitStatus(args: Record<string, unknown>, c: GitToolCtx): Promise<Out> {
  const dir = repoDir(c.ws, s(args.dossier, '.'))
  const o = { cwd: dir, ws: c.ws, signal: c.signal, timeoutMs: 30_000 }
  const [st, log, rem, br] = [await runGit(['status', '-sb'], o), await runGit(['log', '--oneline', '-10'], o), await runGit(['remote', '-v'], o), await runGit(['branch', '-a'], o)]
  if (!okRun(st)) return failed(st, 'git status')
  const changes = st.stdout.split('\n').slice(1).filter(Boolean).length
  return {
    ok: true,
    result: { dossier: relativeTo(c.ws, dir), etat: st.stdout, derniers_commits: log.stdout || log.stderr, distants: rem.stdout, branches: br.stdout },
    summary: `${relativeTo(c.ws, dir)} : ${st.stdout.split('\n')[0] ?? ''}, ${changes} changement(s)`,
  }
}

export async function gitDiff(args: Record<string, unknown>, c: GitToolCtx): Promise<Out> {
  const dir = repoDir(c.ws, s(args.dossier, '.'))
  const o = { cwd: dir, ws: c.ws, signal: c.signal, timeoutMs: 30_000 }
  const file = s(args.fichier).trim()
  const scope = file ? ['--', relativeTo(dir, resolveInside(dir, file))] : []
  const [stat, diff, untracked] = [await runGit(['diff', 'HEAD', '--stat', ...scope], o), await runGit(['diff', 'HEAD', ...scope], o), await runGit(['ls-files', '--others', '--exclude-standard'], o)]
  const d = okRun(diff) ? diff : await runGit(['diff', ...scope], o) // dépôt sans commit : diff de l'arbre de travail
  return { ok: true, result: { dossier: relativeTo(c.ws, dir), resume: stat.stdout, diff: d.stdout, non_suivis: untracked.stdout.split('\n').filter(Boolean).slice(0, 200) }, summary: `Diff de ${relativeTo(c.ws, dir)}${file ? ` (${file})` : ''}` }
}

export async function gitCommit(args: Record<string, unknown>, c: GitToolCtx): Promise<Out> {
  const dir = repoDir(c.ws, s(args.dossier, '.'))
  const message = s(args.message).trim()
  if (!message) throw new ToolError('Message de commit requis', 'invalide')
  const files = Array.isArray(args.fichiers) ? args.fichiers.filter((f): f is string => typeof f === 'string' && !!f.trim()) : []
  const o = { cwd: dir, ws: c.ws, signal: c.signal, timeoutMs: 120_000, identity: c.github?.identity }
  const add = await runGit(files.length ? ['add', '-A', '--', ...files.map((f) => relativeTo(dir, resolveInside(dir, f)))] : ['add', '-A'], o)
  if (!okRun(add)) return failed(add, 'git add')
  const staged = await runGit(['diff', '--cached', '--name-status'], o)
  if (!staged.stdout.trim()) return { ok: true, result: { dossier: relativeTo(c.ws, dir), rien_a_valider: true }, summary: `Aucun changement à valider dans ${relativeTo(c.ws, dir)}` }
  const r = await runGit(['commit', '-m', message.slice(0, 5000)], o)
  if (!okRun(r)) return failed(r, 'git commit')
  const head = await runGit(['log', '-1', '--format=%h'], o)
  const count = staged.stdout.split('\n').filter(Boolean).length
  return { ok: true, result: { dossier: relativeTo(c.ws, dir), commit: head.stdout.trim(), fichiers: staged.stdout.split('\n').filter(Boolean).slice(0, 300), sortie: r.stdout }, summary: `Commit ${head.stdout.trim()} (${count} fichier(s)) : ${message.split('\n')[0].slice(0, 80)}` }
}

export async function gitBranch(args: Record<string, unknown>, c: GitToolCtx): Promise<Out> {
  const dir = repoDir(c.ws, s(args.dossier, '.'))
  const name = checkBranch(s(args.nom).trim())
  const r = await runGit(args.creer === true ? ['switch', '-c', name] : ['switch', name], { cwd: dir, ws: c.ws, signal: c.signal, timeoutMs: 60_000 })
  if (!okRun(r)) return failed(r, `git switch ${name}`)
  return { ok: true, result: { dossier: relativeTo(c.ws, dir), branche: name, ...brief(r) }, summary: `Branche ${name}${args.creer === true ? ' créée et' : ''} active` }
}

export async function gitPull(args: Record<string, unknown>, c: GitToolCtx): Promise<Out> {
  const dir = repoDir(c.ws, s(args.dossier, '.'))
  assertSafeRepoConfig(dir)
  const ref = await originOf(dir, c)
  const token = tokenFor(ref.host, c)
  const r = await runGit(['pull', '--ff-only', '--no-rebase'], { cwd: dir, ws: c.ws, token, signal: c.signal, timeoutMs: LONG, identity: c.github?.identity })
  if (!okRun(r)) return failed(r, `git pull ${ref.fullName}`, ref.host, !!token)
  return { ok: true, result: { dossier: relativeTo(c.ws, dir), depot: ref.fullName, ...brief(r) }, summary: `${ref.fullName} mis à jour` }
}

export async function gitPush(args: Record<string, unknown>, c: GitToolCtx): Promise<Out> {
  const dir = repoDir(c.ws, s(args.dossier, '.'))
  assertSafeRepoConfig(dir)
  const ref = await originOf(dir, c)
  const token = tokenFor(ref.host, c)
  if (!token) throw new ToolError(ref.host === 'github.com' ? 'Envoi impossible : aucun jeton GitHub configuré pour cet espace (Paramètres → GitHub).' : `Envoi vers ${ref.host} non pris en charge (seul GitHub l'est, avec le jeton de l'espace).`, 'indisponible')
  const branch = s(args.branche).trim()
  const r = await runGit(['push', '-u', 'origin', branch ? checkBranch(branch) : 'HEAD'], { cwd: dir, ws: c.ws, token, signal: c.signal, timeoutMs: LONG })
  if (!okRun(r)) return failed(r, `git push ${ref.fullName}`, ref.host, true)
  return { ok: true, result: { dossier: relativeTo(c.ws, dir), depot: ref.fullName, url: `https://github.com/${ref.fullName}`, ...brief(r) }, summary: `Envoyé sur ${ref.fullName}${branch ? ` (${branch})` : ''}` }
}

export async function githubCreateRepo(args: Record<string, unknown>, c: GitToolCtx): Promise<Out> {
  const token = needToken(c)
  const name = s(args.nom).trim()
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(name)) throw new ToolError('Nom de dépôt invalide (lettres, chiffres, « - », « _ », « . »)', 'invalide')
  const org = s(args.organisation).trim()
  if (org && !/^[A-Za-z0-9-]{1,39}$/.test(org)) throw new ToolError('Nom d\'organisation invalide', 'invalide')
  let repo: any
  try {
    repo = await githubApi(token, org ? `/orgs/${org}/repos` : '/user/repos', { method: 'POST', body: { name, private: args.prive !== false, description: s(args.description).slice(0, 300) || undefined, auto_init: false }, signal: c.signal })
  } catch (e) {
    if (e instanceof GithubError) throw new ToolError(e.status === 422 ? `Le dépôt « ${name} » existe déjà sur ce compte (ou nom refusé).` : e.message, 'externe')
    throw e
  }
  const result: Record<string, unknown> = { depot: repo.full_name, url: repo.html_url, prive: repo.private, branche_defaut: repo.default_branch }
  const folder = s(args.dossier).trim()
  if (folder) {
    const dir = resolveInside(c.ws, folder)
    if (!fs.existsSync(path.join(dir, '.git'))) { const i = await gitInit({ dossier: folder }, c); if (!i.ok) return i }
    const o = { cwd: dir, ws: c.ws, signal: c.signal, timeoutMs: 20_000 }
    const url = `https://github.com/${repo.full_name}.git`
    const has = await runGit(['remote', 'get-url', 'origin'], o)
    const r = await runGit(okRun(has) ? ['remote', 'set-url', 'origin', url] : ['remote', 'add', 'origin', url], o)
    result.dossier_relie = relativeTo(c.ws, dir)
    result.distant_configure = okRun(r)
    result.suite = 'Utilisez git_commit puis git_pousser pour publier le contenu.'
  }
  return { ok: true, result, summary: `Dépôt GitHub ${repo.full_name} créé (${repo.private ? 'privé' : 'public'})` }
}

export async function githubListRepos(args: Record<string, unknown>, c: GitToolCtx): Promise<Out> {
  const token = needToken(c)
  let list: any[]
  try {
    list = await githubApi<any[]>(token, '/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member', { signal: c.signal })
  } catch (e) {
    throw new ToolError((e as Error).message, 'externe')
  }
  const q = s(args.recherche).trim().toLowerCase()
  const repos = list.filter((r) => !q || String(r.full_name).toLowerCase().includes(q) || String(r.description ?? '').toLowerCase().includes(q)).slice(0, 60)
    .map((r) => ({ depot: r.full_name, prive: r.private, url: r.html_url, branche_defaut: r.default_branch, maj: r.pushed_at, description: r.description ?? '' }))
  return { ok: true, result: { compte: c.github?.login, depots: repos }, summary: `${repos.length} dépôt(s) GitHub${q ? ` pour « ${q} »` : ''}` }
}

export const GIT_HANDLERS: Record<string, (args: Record<string, unknown>, c: GitToolCtx) => Promise<Out>> = {
  git_cloner: gitClone, git_initialiser: gitInit, git_etat: gitStatus, git_diff: gitDiff, git_commit: gitCommit,
  git_branche: gitBranch, git_tirer: gitPull, git_pousser: gitPush, github_creer_depot: githubCreateRepo, github_lister_depots: githubListRepos,
}
