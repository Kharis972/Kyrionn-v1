import { groupOf, type ToolGroup } from './config'

/**
 * Permissions par agent (Mode agents) : familles d'outils qu'un sous-agent peut utiliser,
 * en plus des contrôles de rôle et d'environnement (availability). Le Web est toujours autorisé.
 * Seul l'Orchestrateur (hors de cette table) publie ou écrit des secrets : aucun sous-agent n'a `deploiement`.
 */
export const AGENT_PERMISSIONS: Record<string, readonly ToolGroup[]> = {
  fullstack: ['fichiers', 'terminal', 'git', 'studio'],
  nextjs: ['fichiers', 'terminal', 'git', 'studio'],
  backend: ['fichiers', 'terminal', 'git', 'studio'],
  frontend: ['fichiers', 'terminal', 'git', 'studio'],
  mobile: ['fichiers', 'terminal', 'git', 'studio'],
  data: ['fichiers', 'terminal', 'studio'],
  devops: ['fichiers', 'terminal', 'git', 'studio'],
  'qa-debug': ['fichiers', 'terminal', 'studio'],
  reviewer: ['fichiers', 'terminal', 'studio'],
  security: ['fichiers', 'terminal', 'studio'],
  architect: ['fichiers', 'terminal', 'studio'],
  uiux: ['fichiers', 'studio'],
  documentation: ['fichiers', 'studio'],
  assets: ['fichiers', 'studio'],
  delivery: ['fichiers', 'studio'],
  'product-manager': ['fichiers', 'studio'],
  'ai-llm': ['fichiers', 'terminal', 'studio'],
  analytics: ['fichiers'],
  billing: ['fichiers'],
}

/** Agent absent de la table : lecture/écriture de fichiers uniquement (principe du moindre privilège). */
const DEFAULT_GROUPS: readonly ToolGroup[] = ['fichiers']

export function agentGroups(slug: string): readonly ToolGroup[] {
  return AGENT_PERMISSIONS[slug] ?? DEFAULT_GROUPS
}

/** Filtre les outils activés selon les permissions de l'agent (outils hors familles exclus, Web toujours conservé). */
export function filterToolsForAgent(slug: string, enabled: Iterable<string>): Set<string> {
  const allowed = new Set<ToolGroup>(['web', ...agentGroups(slug)])
  const out = new Set<string>()
  for (const t of enabled) {
    const g = groupOf(t)
    if (g && allowed.has(g)) out.add(t)
  }
  return out
}
