'use client'
import { useState } from 'react'
import { CheckCircle2, XCircle, Loader2, ChevronDown, ChevronRight, ShieldAlert, Terminal, FileText, Globe, Server, Square, AlertTriangle, Users, Download, GitBranch, Rocket, Eye, KeyRound, Factory } from 'lucide-react'
import { AGENT_NAMES } from '@/lib/agents'
import { ProductionPanel, StatutBadge } from './production-panel'

export const AGENT_TOOL = 'deleguer_agent'

export interface ToolEvent {
  callId: string; name: string; args: Record<string, unknown>
  status: 'running' | 'ok' | 'error' | 'refused'
  summary?: string; result?: Record<string, any>; duration_ms?: number; agent?: string
}
export interface PendingConfirm { pendingId: string; callId: string; name: string; args: Record<string, unknown>; reasons: string[]; decided?: 'approved' | 'refused' }
export interface ToolsInfo {
  enabled: boolean; role: string; espace: string | null; isolation: string; reseau: string; recherche: string
  groups: { group: 'fichiers' | 'terminal' | 'web' | 'git' | 'deploiement' | 'studio'; available: boolean; reason?: string; permission: string; outils: { name: string; description: string }[] }[]
  limites: { actions: number; duree_min: number; delai_commande_s: number; delai_max_s: number; sortie_octets: number; processus: number }
  processus: { id: string; commande: string; port: number; etat: string; demarre_le: string; repertoire: string }[]
  github?: { connecte: boolean; compte: string | null }
  vercel?: { connecte: boolean; compte: string | null }
  secrets?: string[]
  capabilities?: Record<'worker' | 'isolation' | 'filesystem' | 'terminal' | 'git' | 'build' | 'zip' | 'deployment' | 'studio', { ok: boolean; cause?: string; type?: string }> & { mode: string; verifie_le: string }
  agents?: { disponible: boolean; liste: { id: string; nom: string }[]; limites: { actions_orchestrateur: number; actions_par_agent: number; actions_totales: number; duree_min: number } }
}

const GROUP_LABEL = { fichiers: 'Fichiers', terminal: 'Terminal', web: 'Web', git: 'Git / GitHub', deploiement: 'Déploiement', studio: 'Studio de production' } as const
const GROUP_ICON = { fichiers: FileText, terminal: Terminal, web: Globe, git: GitBranch, deploiement: Rocket, studio: Factory } as const
const CAP_ROWS = [['worker', 'Worker d\'exécution'], ['isolation', 'Isolation'], ['filesystem', 'Système de fichiers'], ['terminal', 'Terminal'], ['git', 'Git'], ['build', 'Build'], ['zip', 'Archives ZIP'], ['deployment', 'Déploiement'], ['studio', 'Studio']] as const
const previewUrl = (id: string) => `/api/assistant/preview/${encodeURIComponent(id)}/`
const TOOL_LABEL: Record<string, string> = {
  lister_fichiers: 'Lister les fichiers', lire_fichier: 'Lire un fichier', ecrire_fichier: 'Créer / remplacer un fichier', modifier_fichier: 'Modifier un fichier', supprimer_fichier: 'Supprimer un fichier',
  executer_commande: 'Exécuter une commande', demarrer_serveur: 'Démarrer un serveur', etat_serveur: 'État d\'un serveur', arreter_serveur: 'Arrêter un serveur', tester_serveur: 'Tester un serveur',
  rechercher_web: 'Rechercher sur le Web', lire_page_web: 'Lire une page Web',
  git_cloner: 'Cloner un dépôt', git_initialiser: 'Initialiser un dépôt', git_etat: 'État du dépôt', git_diff: 'Différences (diff)', git_commit: 'Commit', git_branche: 'Changer / créer une branche', git_tirer: 'Récupérer (pull)', git_pousser: 'Envoyer (push)', github_creer_depot: 'Créer un dépôt GitHub', github_lister_depots: 'Lister les dépôts GitHub',
  lister_secrets: 'Lister les secrets du coffre', ecrire_env: 'Écrire le fichier .env', deployer_vercel: 'Mettre en ligne (Vercel)',
  deleguer_agent: 'Déléguer à un agent',
  preparer_espace: 'Préparer l\'espace projet', suivi_taches: 'Suivi des tâches', generer_image: 'Générer une image', creer_archive: 'Créer une archive ZIP',
}
const agentName = (id: unknown) => AGENT_NAMES[String(id)] ?? String(id ?? '')
export const toolLabel = (n: string) => TOOL_LABEL[n] ?? n

function argLine(name: string, a: Record<string, unknown>) {
  if (name === AGENT_TOOL) return `${agentName(a.agent)} — ${String(a.tache ?? '')}`
  if (name === 'git_commit') return `${String(a.dossier ?? '')} — « ${String(a.message ?? '')} »`
  if (name === 'git_branche') return `${String(a.dossier ?? '')} → ${String(a.nom ?? '')}`
  if (name === 'github_creer_depot') return String(a.organisation ? `${a.organisation}/${a.nom ?? ''}` : a.nom ?? '')
  if (name.startsWith('git_') || name.startsWith('github_')) return String(a.url ?? a.dossier ?? a.recherche ?? '')
  if (name === 'deployer_vercel') return `${String(a.dossier ?? '.')} → ${String(a.nom_projet ?? '')}${a.production === false ? ' (prévisualisation)' : ' (production)'}`
  if (name === 'generer_image') return `${String(a.projet ?? '')} — ${String(a.prompt ?? '').slice(0, 120)}`
  if (name === 'preparer_espace' || name === 'suivi_taches' || name === 'creer_archive') return `${String(a.projet ?? '')}${a.phase ? ` · phase ${a.phase}` : ''}${a.type ? ` · ${a.type}` : ''}`
  if (name === 'ecrire_env') return `${String(a.dossier ?? '.')}/${String(a.fichier ?? '.env')} — ${Array.isArray(a.noms) ? a.noms.join(', ') : ''}`
  const v = (a.commande ?? a.chemin ?? a.url ?? a.requete ?? a.id ?? '') as string
  const dir = a.repertoire && a.repertoire !== '.' ? ` (dans ${a.repertoire})` : ''
  return name === 'executer_commande' || name === 'demarrer_serveur' ? `$ ${v}${dir}` : String(v)
}

function Pre({ children, tone }: { children: string; tone?: 'err' }) {
  return <pre className={`mt-1 max-h-72 overflow-auto rounded-md bg-background/80 p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all ${tone === 'err' ? 'text-red-300' : 'text-foreground/90'}`}>{children}</pre>
}

function Diff({ text }: { text: string }) {
  return (
    <pre className="mt-1 max-h-72 overflow-auto rounded-md bg-background/80 p-2 font-mono text-[11px] leading-relaxed">
      {text.split('\n').map((l, i) => (
        <div key={i} className={l.startsWith('+') && !l.startsWith('+++') ? 'text-emerald-400' : l.startsWith('-') && !l.startsWith('---') ? 'text-red-400' : l.startsWith('@@') ? 'text-primary' : 'text-muted-foreground'}>{l || ' '}</div>
      ))}
    </pre>
  )
}

function Details({ e }: { e: ToolEvent }) {
  const r = e.result ?? {}
  if (r.erreur) return <div>{<Pre tone="err">{String(r.erreur)}</Pre>}{r.journaux_construction ? <div><span className="text-[11px] font-semibold">Journaux de construction</span><Pre tone="err">{String(r.journaux_construction)}</Pre></div> : null}</div>
  if (e.name === 'deployer_vercel' && (r.url || r.production_url)) return (
    <div className="space-y-1 text-[11px]">
      {[r.production_url, r.url].filter(Boolean).map((u: string) => <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="block font-medium text-primary hover:underline break-all">{u}</a>)}
      <p className="text-muted-foreground">État : {r.etat ?? '—'} · framework : {r.framework ?? 'auto'} · {r.fichiers ?? 0} fichier(s) · {Array.isArray(r.variables) ? r.variables.length : 0} variable(s)</p>
    </div>
  )
  if (e.name === AGENT_TOOL) return (
    <div className="space-y-2">
      <p className="text-[11px] text-muted-foreground">Agent : <b className="text-foreground">{r.nom ?? agentName(r.agent)}</b> · statut : {r.statut ?? '—'} · {r.actions_executees ?? 0} action(s)</p>
      {Array.isArray(r.actions) && r.actions.length ? <Pre>{(r.actions as any[]).map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n')}</Pre> : null}
      {r.rapport ? <div><span className="text-[11px] font-semibold">Rapport</span><Pre>{String(r.rapport)}</Pre></div> : null}
    </div>
  )
  if (e.name === 'executer_commande') return (
    <div className="space-y-2">
      <p className="text-[11px] text-muted-foreground">Code de retour : <b className="text-foreground">{r.code_retour ?? '—'}</b>{r.delai_depasse ? ' · délai dépassé' : ''}{r.annule ? ' · annulée' : ''}{r.tronque ? ' · sortie tronquée' : ''} · répertoire : {r.repertoire}</p>
      {r.stdout ? <div><span className="text-[11px] font-semibold">stdout</span><Pre>{r.stdout}</Pre></div> : null}
      {r.stderr ? <div><span className="text-[11px] font-semibold">stderr</span><Pre tone="err">{r.stderr}</Pre></div> : null}
      {!r.stdout && !r.stderr ? <p className="text-[11px] text-muted-foreground">(aucune sortie)</p> : null}
    </div>
  )
  if (e.name === 'generer_image' && r.url) return (
    <div className="space-y-1.5 text-[11px]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`${r.url}&apercu=1`} alt={`Image générée : ${String(e.args.prompt ?? '').slice(0, 80)}`} className="max-h-64 rounded-md border border-border/50" />
      <p className="text-muted-foreground">{r.fichier} · {r.mime} · {r.octets} octets · {r.format}</p>
      <a href={r.url} download className="inline-flex items-center gap-1 font-medium text-primary hover:underline"><Download className="h-3 w-3" /> Télécharger l&apos;image</a>
    </div>
  )
  if (e.name === 'creer_archive' && r.url) return (
    <div className="space-y-1.5 text-[11px]">
      <a href={r.url} download className="inline-flex items-center gap-1 font-medium text-primary hover:underline"><Download className="h-3 w-3" /> Télécharger {String(r.archive ?? '').split('/').pop()}</a>
      <p className="text-muted-foreground">{r.fichiers} fichier(s) · {r.octets} octets · {r.verification}</p>
      {Array.isArray(r.contenu) ? <Pre>{(r.contenu as string[]).join('\n')}</Pre> : null}
      {Array.isArray(r.exclus) && r.exclus.length ? <p className="text-muted-foreground">Exclus : {(r.exclus as string[]).join(', ')}</p> : null}
    </div>
  )
  if ((e.name === 'suivi_taches' || e.name === 'preparer_espace') && (r.taches || r.manifeste)) {
    const taches: any[] = Array.isArray(r.taches) ? r.taches : []
    return (
      <div className="space-y-1 text-[11px]">
        <p className="text-muted-foreground">Projet {r.projet} · {r.reprise ? 'reprise · ' : ''}phase {r.phase ?? r.manifeste?.phase ?? 1}/10 · {r.progression?.pourcentage ?? r.manifeste?.progression?.pourcentage ?? 0} %</p>
        {(r.alertes ?? []).map((x: string, i: number) => <p key={i} className="text-amber-300">{x}</p>)}
        {taches.map((t) => <div key={t.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate"><b className="font-mono">{t.id}</b> {t.titre} <span className="text-muted-foreground">({agentName(t.agent)})</span></span><StatutBadge s={t.statut} /></div>)}
      </div>
    )
  }
  if (r.diff) return <Diff text={String(r.diff)} />
  if (e.name === 'rechercher_web') return (
    <div className="space-y-1.5">
      {r.avertissement ? <p className="text-[11px] text-amber-400">{r.avertissement}</p> : null}
      {(r.resultats ?? []).map((x: any, i: number) => (
        <div key={i} className="text-xs"><a href={x.url} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-primary hover:underline break-all">{x.titre || x.url}</a><p className="text-muted-foreground">{x.extrait}</p></div>
      ))}
    </div>
  )
  if (e.name === 'lire_page_web') return (
    <div><a href={r.source} target="_blank" rel="noopener noreferrer nofollow" className="text-xs text-primary hover:underline break-all">{r.titre || r.source}</a><Pre>{String(r.contenu ?? '').slice(0, 3000)}</Pre></div>
  )
  if (r.journaux !== undefined) return <div><p className="text-[11px] text-muted-foreground">Port local {r.port} · {r.etat}{r.pret ? ' · prêt' : ''}{r.etat === 'en_cours' && r.id ? <> · <a href={previewUrl(String(r.id))} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">Ouvrir l&apos;aperçu</a></> : null}</p><Pre>{r.journaux || '(aucun journal)'}</Pre></div>
  if (r.contenu) return <Pre>{String(r.contenu)}</Pre>
  if (r.entrees) return <Pre>{(r.entrees as any[]).map((x) => (typeof x === 'string' ? x : x.chemin ?? JSON.stringify(x))).join('\n')}</Pre>
  if (r.extrait !== undefined) return <div><p className="text-[11px] text-muted-foreground">HTTP {r.statut_http} · {r.duree_ms} ms</p><Pre>{String(r.extrait)}</Pre></div>
  return <Pre>{JSON.stringify(r, null, 2)}</Pre>
}

export function ActionCard({ e }: { e: ToolEvent }) {
  const [open, setOpen] = useState(false)
  const Icon = e.name === AGENT_TOOL ? Users : ['preparer_espace', 'suivi_taches', 'generer_image', 'creer_archive'].includes(e.name) ? Factory : e.name === 'deployer_vercel' ? Rocket : e.name === 'ecrire_env' || e.name === 'lister_secrets' ? KeyRound : e.name.startsWith('git') ? GitBranch : e.name.includes('serveur') ? Server : e.name.includes('web') ? Globe : e.name.includes('fichier') ? FileText : Terminal
  return (
    <div className="rounded-lg border border-border/50 bg-background/40 text-xs">
      <button onClick={() => setOpen((v) => !v)} disabled={e.status === 'running'} className="flex w-full items-start gap-2 px-2.5 py-2 text-left">
        {e.status === 'running' ? <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-primary" /> : e.status === 'ok' ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" /> : <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />}
        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          {e.agent ? <span className="mr-1.5 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">{agentName(e.agent)}</span> : null}
          <span className="font-medium">{toolLabel(e.name)}</span>
          <span className="block truncate font-mono text-[11px] text-muted-foreground">{argLine(e.name, e.args)}</span>
          {e.summary && e.status !== 'running' ? <span className={`block ${e.status === 'ok' ? 'text-muted-foreground' : 'text-red-300'}`}>{e.status === 'refused' ? 'Refusée par vous' : e.summary}{e.duration_ms ? ` · ${(e.duration_ms / 1000).toFixed(1)} s` : ''}</span> : null}
          {e.status === 'running' ? <span className="block text-muted-foreground">En cours…</span> : null}
        </span>
        {e.status !== 'running' ? (open ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />) : null}
      </button>
      {open && e.result ? <div className="border-t border-border/50 px-2.5 py-2"><Details e={e} /></div> : null}
    </div>
  )
}

export function ConfirmCard({ c, onDecide, busy }: { c: PendingConfirm; onDecide: (approve: boolean) => void; busy: boolean }) {
  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
      <p className="flex items-center gap-1.5 font-semibold text-amber-300"><ShieldAlert className="h-4 w-4" /> Confirmation requise : {toolLabel(c.name)}</p>
      <p className="mt-1.5 break-all font-mono text-[11px]">{argLine(c.name, c.args)}</p>
      <ul className="mt-1.5 list-disc pl-4 text-amber-100/90">{c.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
      {c.decided ? (
        <p className="mt-2 text-muted-foreground">{c.decided === 'approved' ? 'Vous avez autorisé cette action.' : 'Vous avez refusé cette action.'}</p>
      ) : (
        <div className="mt-2.5 flex gap-2">
          <button disabled={busy} onClick={() => onDecide(true)} className="rounded-md bg-primary px-3 py-1.5 font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">Autoriser</button>
          <button disabled={busy} onClick={() => onDecide(false)} className="rounded-md bg-secondary px-3 py-1.5 font-semibold hover:bg-secondary/80 disabled:opacity-50">Refuser</button>
        </div>
      )}
    </div>
  )
}

export function NoticeLine({ kind, text }: { kind: 'limit' | 'error'; text: string }) {
  return <p className={`flex items-start gap-1.5 rounded-md px-2 py-1.5 text-xs ${kind === 'error' ? 'bg-destructive/10 text-red-300' : 'bg-amber-500/10 text-amber-300'}`}><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{text}</p>
}

export function ToolsPanel({ info, selected, onToggle, onStop, loading, workspaceId }: { info: ToolsInfo | null; selected: Set<string>; onToggle: (names: string[], on: boolean) => void; onStop: (id: string) => void; loading: boolean; workspaceId: string }) {
  if (loading && !info) return <div className="p-3 text-xs text-muted-foreground"><Loader2 className="inline h-3.5 w-3.5 animate-spin" /> Chargement des outils…</div>
  if (!info) return <div className="p-3 text-xs text-muted-foreground">État des outils indisponible.</div>
  return (
    <div className="space-y-3 p-3 text-xs">
      {!info.enabled ? <NoticeLine kind="limit" text="Les outils sont désactivés sur ce serveur. KYRIONN répond sans outils." /> : null}
      {info.enabled ? (
        <div className="rounded-lg border border-primary/40 bg-primary/5 p-2.5">
          <label className="flex cursor-pointer items-center gap-2 font-semibold">
            <input type="checkbox" className="accent-primary" checked={selected.has(AGENT_TOOL)} onChange={(ev) => onToggle([AGENT_TOOL], ev.target.checked)} />
            <Users className="h-3.5 w-3.5" /> Mode agents
            <span className={`ml-auto rounded px-1.5 py-0.5 text-[10px] ${selected.has(AGENT_TOOL) ? 'bg-emerald-500/15 text-emerald-300' : 'bg-muted text-muted-foreground'}`}>{selected.has(AGENT_TOOL) ? 'Activé' : 'Désactivé'}</span>
          </label>
          <p className="mt-1 text-[11px] text-muted-foreground">L&apos;orchestrateur planifie la tâche puis la confie réellement aux agents spécialisés ({(info.agents?.liste ?? []).map((a) => a.nom).join(', ') || 'Full-Stack, Backend, UI/UX, QA…'}). Chaque agent agit avec les outils cochés ci-dessous dans le même espace de travail.</p>
          {info.agents ? <p className="mt-1 text-[11px] text-muted-foreground">Limites : {info.agents.limites.actions_orchestrateur} étapes d&apos;orchestration · {info.agents.limites.actions_par_agent} actions par agent · {info.agents.limites.actions_totales} actions au total · {info.agents.limites.duree_min} min par demande. Les actions sensibles sont refusées automatiquement aux agents délégués.</p> : null}
        </div>
      ) : null}
      {info.espace ? (
        <a href={`/api/assistant/workspace?workspaceId=${encodeURIComponent(workspaceId)}`} download className="inline-flex items-center gap-1.5 rounded-md bg-secondary px-3 py-1.5 font-semibold hover:bg-secondary/80">
          <Download className="h-3.5 w-3.5" /> Télécharger le projet (.zip)
        </a>
      ) : null}
      {info.github ? (
        <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
          <GitBranch className="h-3.5 w-3.5" />
          {info.github.connecte
            ? <>GitHub connecté : <b className="text-foreground">{info.github.compte ?? 'compte'}</b> — dépôts privés, push et création de dépôts disponibles.</>
            : <>GitHub non connecté : les dépôts publics se clonent sans jeton ; pour les dépôts privés et le push, ajoutez un jeton dans <a href="/settings" className="text-primary hover:underline">Paramètres → GitHub</a>.</>}
        </p>
      ) : null}
      {info.vercel ? (
        <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
          <Rocket className="h-3.5 w-3.5" />
          {info.vercel.connecte
            ? <>Vercel connecté : <b className="text-foreground">{info.vercel.compte ?? 'compte'}</b> — mise en ligne disponible (avec votre confirmation).</>
            : <>Vercel non connecté : pour mettre un projet en ligne, ajoutez un jeton dans <a href="/settings" className="text-primary hover:underline">Paramètres → Vercel</a>.</>}
          <KeyRound className="ml-2 h-3.5 w-3.5" />
          {info.secrets?.length ? <>Coffre : {info.secrets.join(', ')}</> : <>Coffre vide (<a href="/settings" className="text-primary hover:underline">ajouter des clés</a>)</>}
        </p>
      ) : null}
      {info.groups.some((g) => g.group === 'studio' && g.available) ? <ProductionPanel workspaceId={workspaceId} /> : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {info.groups.map((g) => {
          const Icon = GROUP_ICON[g.group]
          const names = g.outils.map((o) => o.name)
          const all = g.available && names.every((n) => selected.has(n))
          return (
            <div key={g.group} className={`rounded-lg border border-border/50 bg-background/40 p-2.5 ${g.available ? '' : 'opacity-60'}`}>
              <label className="flex cursor-pointer items-center gap-2 font-semibold">
                <input type="checkbox" className="accent-primary" disabled={!g.available} checked={all} onChange={(ev) => onToggle(names, ev.target.checked)} />
                <Icon className="h-3.5 w-3.5" /> {GROUP_LABEL[g.group]}
                <span className={`ml-auto rounded px-1.5 py-0.5 text-[10px] ${g.available ? 'bg-emerald-500/15 text-emerald-300' : 'bg-muted text-muted-foreground'}`}>{g.available ? 'Disponible' : 'Indisponible'}</span>
              </label>
              <p className="mt-1 text-[11px] text-muted-foreground">{g.available ? `Permission : ${g.permission}` : g.reason}</p>
              <div className="mt-1.5 space-y-1">
                {g.outils.map((o) => (
                  <label key={o.name} title={o.description} className="flex cursor-pointer items-center gap-2">
                    <input type="checkbox" className="accent-primary" disabled={!g.available} checked={g.available && selected.has(o.name)} onChange={(ev) => onToggle([o.name], ev.target.checked)} />
                    <span className="truncate">{toolLabel(o.name)}</span>
                  </label>
                ))}
              </div>
            </div>
          )
        })}
      </div>
      <div className="space-y-0.5 text-[11px] text-muted-foreground">
        <p>Espace de travail : <span className="break-all font-mono text-foreground/80">{info.espace ?? 'aucun (fichiers/terminal indisponibles)'}</span></p>
        <p>Isolation : {info.isolation}</p>
        {info.capabilities ? (
          <details className="rounded-md bg-background/40 px-2 py-1.5">
            <summary className="cursor-pointer font-semibold text-foreground/90">Diagnostic d&apos;exécution ({info.capabilities.mode === 'production' ? 'production' : 'développement'}) — contrôles réels</summary>
            <ul className="mt-1.5 grid gap-1 sm:grid-cols-2">
              {CAP_ROWS.map(([k, label]) => {
                const c = info.capabilities![k]
                return (
                  <li key={k} className="flex items-start gap-1.5">
                    {c.ok ? <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" /> : <XCircle className="mt-0.5 h-3 w-3 shrink-0 text-rose-400" />}
                    <span><b className="text-foreground/90">{label}</b>{c.type ? ` (${c.type})` : ''}{c.cause ? ` — ${c.cause}` : ''}</span>
                  </li>
                )
              })}
            </ul>
            <p className="mt-1">Vérifié le {new Date(info.capabilities.verifie_le).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}.</p>
          </details>
        ) : null}
        <p>Réseau : {info.reseau} Recherche : {info.recherche}.</p>
        <p>Limites : {info.limites.actions} actions et {info.limites.duree_min} min par demande · commande {info.limites.delai_commande_s} s par défaut (max {info.limites.delai_max_s} s) · sorties {Math.round(info.limites.sortie_octets / 1000)} Ko · {info.limites.processus} serveurs max.</p>
        <p>Les suppressions, chemins hors de l&apos;espace, secrets et actions externes demandent votre confirmation.</p>
      </div>
      {info.processus.length ? (
        <div>
          <p className="mb-1 font-semibold">Processus de l&apos;espace</p>
          <div className="space-y-1">
            {info.processus.map((p) => (
              <div key={p.id} className="flex items-center gap-2 rounded-md bg-background/40 px-2 py-1.5">
                <Server className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{p.id} · :{p.port} · {p.commande}</span>
                <span className={`text-[10px] ${p.etat === 'en_cours' ? 'text-emerald-300' : 'text-muted-foreground'}`}>{p.etat.replace('_', ' ')}</span>
                {p.etat === 'en_cours' ? <a href={previewUrl(p.id)} target="_blank" rel="noopener noreferrer" aria-label={`Aperçu de ${p.id}`} title="Ouvrir l'aperçu" className="rounded p-1 text-primary hover:bg-primary/10"><Eye className="h-3 w-3" /></a> : null}
                {p.etat === 'en_cours' ? <button onClick={() => onStop(p.id)} aria-label={`Arrêter ${p.id}`} className="rounded p-1 text-red-300 hover:bg-destructive/10"><Square className="h-3 w-3" /></button> : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

