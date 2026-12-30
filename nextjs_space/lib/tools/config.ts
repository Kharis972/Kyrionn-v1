import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { productionBlockReason } from '../exec-engine/capabilities'

/** Identifiants des outils exposés au modèle, regroupés par famille. */
export const TOOL_GROUPS = {
  fichiers: ['lister_fichiers', 'lire_fichier', 'ecrire_fichier', 'modifier_fichier', 'supprimer_fichier'],
  terminal: ['executer_commande', 'demarrer_serveur', 'etat_serveur', 'arreter_serveur', 'tester_serveur'],
  web: ['rechercher_web', 'lire_page_web'],
  git: ['git_cloner', 'git_initialiser', 'git_etat', 'git_diff', 'git_commit', 'git_branche', 'git_tirer', 'git_pousser', 'github_creer_depot', 'github_lister_depots'],
  deploiement: ['lister_secrets', 'ecrire_env', 'deployer_vercel'],
  studio: ['preparer_espace', 'suivi_taches', 'generer_image', 'creer_archive'],
} as const
export type ToolGroup = keyof typeof TOOL_GROUPS
/** Outil de délégation aux agents spécialisés (« Mode agents ») : hors familles, disponible pour tous les membres. */
export const AGENT_TOOL = 'deleguer_agent'
export const ALL_GROUPS = Object.keys(TOOL_GROUPS) as ToolGroup[]

const env = (k: string, d: string) => process.env[k] ?? d

/** Racine par défaut : dossier personnel, ou dossier temporaire si le dossier personnel n'est pas utilisable (ex. « / » en production). */
function defaultRoot() {
  const home = os.homedir()
  if (home && home !== path.parse(home).root) {
    try { fs.accessSync(home, fs.constants.W_OK); return path.join(home, 'kyrionn-workspaces') } catch { /* repli */ }
  }
  return path.join(os.tmpdir(), 'kyrionn-workspaces')
}
const num = (k: string, d: number) => { const v = Number(process.env[k]); return Number.isFinite(v) && v > 0 ? v : d }

/** Configuration lue à l'exécution (modifiable par variables d'environnement, voir docs/OUTILS_KYRIONN.md). */
export function toolsConfig() {
  const prod = process.env.NODE_ENV === 'production'
  return {
    enabled: env('KYRIONN_TOOLS_ENABLED', 'false') === 'true',
    /** Fichiers + terminal : refusés en production sauf autorisation explicite (pas d'isolation forte sur l'hôte de production). */
    localAllowed: !prod || env('KYRIONN_TOOLS_ALLOW_PRODUCTION', 'false') === 'true',
    root: path.resolve(/*turbopackIgnore: true*/ env('KYRIONN_WORKSPACES_ROOT', defaultRoot())),
    sandboxUser: env('KYRIONN_SANDBOX_USER', ''),
    sandboxPath: env('KYRIONN_SANDBOX_PATH', `${path.dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`),
    cmdDefaultTimeoutMs: num('KYRIONN_CMD_TIMEOUT_MS', 120_000),
    cmdMaxTimeoutMs: num('KYRIONN_CMD_MAX_TIMEOUT_MS', 600_000),
    outputMaxBytes: num('KYRIONN_OUTPUT_MAX_BYTES', 64_000),
    fileMaxBytes: num('KYRIONN_FILE_MAX_BYTES', 512_000),
    maxProcessesPerWorkspace: num('KYRIONN_MAX_PROCESSES', 3),
    processMaxLifetimeMs: num('KYRIONN_PROCESS_MAX_LIFETIME_MS', 30 * 60_000),
    portRange: [num('KYRIONN_PORT_MIN', 4100), num('KYRIONN_PORT_MAX', 4199)] as [number, number],
    maxSteps: num('KYRIONN_MAX_STEPS', 25),
    maxLoopMs: num('KYRIONN_MAX_LOOP_MS', 10 * 60_000),
    maxProcs: num('KYRIONN_MAX_USER_PROCS', 512),
    /** Mode agents : actions de l'orchestrateur, actions par sous-agent, total de la demande, durée totale. */
    agentMaxSteps: num('KYRIONN_AGENT_MAX_STEPS', 60),
    agentSubSteps: num('KYRIONN_AGENT_SUB_STEPS', 40),
    agentTotalSteps: num('KYRIONN_AGENT_TOTAL_STEPS', 300),
    agentMaxMs: num('KYRIONN_AGENT_MAX_MS', 60 * 60_000),
    maxFileSizeKb: num('KYRIONN_MAX_WRITE_KB', 1_048_576),
    braveKey: env('BRAVE_SEARCH_API_KEY', ''),
  }
}
export type ToolsConfig = ReturnType<typeof toolsConfig>

export type Role = 'owner' | 'admin' | 'member' | string

export interface GroupAvailability { group: ToolGroup; available: boolean; reason?: string; permission: string }

/** Disponibilité réelle des familles d'outils pour un rôle donné (source unique pour l'UI, le prompt et l'exécution). */
export function availability(role: Role, cfg: ToolsConfig = toolsConfig()): GroupAvailability[] {
  const privileged = role === 'owner' || role === 'admin'
  return ALL_GROUPS.map((group) => {
    const permission = group === 'web' ? 'Tous les membres' : 'Propriétaire ou administrateur de l\'espace'
    if (!cfg.enabled) return { group, available: false, reason: 'Outils désactivés sur ce serveur (KYRIONN_TOOLS_ENABLED)', permission }
    if (group === 'web') return { group, available: true, permission }
    // Production : jamais d'activation par variable d'environnement seule ; il faut un worker isolé vérifié (lib/exec-engine)
    if (process.env.NODE_ENV === 'production' || !cfg.localAllowed) return { group, available: false, reason: productionBlockReason(), permission }
    if (!privileged) return { group, available: false, reason: 'Réservé au propriétaire ou à un administrateur', permission }
    return { group, available: true, permission }
  })
}

export function groupOf(tool: string): ToolGroup | null {
  for (const g of ALL_GROUPS) if ((TOOL_GROUPS[g] as readonly string[]).includes(tool)) return g
  return null
}
