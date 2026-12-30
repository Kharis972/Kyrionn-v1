export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/db'
import { availability, toolsConfig, TOOL_GROUPS } from '@/lib/tools/config'
import { TOOL_DEFS } from '@/lib/tools/registry'
import { getExecutionCapabilities } from '@/lib/exec-engine/capabilities'
import { listProcesses } from '@/lib/tools/processes'
import { listSecretNames } from '@/lib/project-secrets'
import { DELEGABLE_AGENTS, AGENT_NAMES } from '@/lib/agents'

/** État réel des outils pour l'utilisateur courant : disponibilité, permissions, espace, isolation, processus. */
export async function GET(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })
  const workspaceId = new URL(req.url).searchParams.get('workspaceId')
  if (!workspaceId) return NextResponse.json({ error: 'Espace requis' }, { status: 400 })
  const member = await prisma.workspaceMember.findFirst({ where: { userId: session.user.id, workspaceId }, select: { role: true, workspace: { select: { githubLogin: true, githubTokenEnc: true, vercelLogin: true, vercelTokenEnc: true } } } })
  if (!member) return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
  const ghConnected = !!member.workspace.githubTokenEnc
  const cfg = toolsConfig()
  const capabilities = await getExecutionCapabilities()
  const groups = availability(member.role, cfg).map((g) => ({
    ...g,
    outils: TOOL_GROUPS[g.group].map((name) => ({ name, description: TOOL_DEFS[name]?.description ?? '' })),
  }))
  const localOk = groups.some((g) => g.group !== 'web' && g.available)
  return NextResponse.json({
    enabled: cfg.enabled,
    capabilities,
    role: member.role,
    groups,
    espace: localOk ? `${cfg.root}/ws-${workspaceId}` : null,
    isolation: cfg.sandboxUser ? `Utilisateur non privilégié « ${cfg.sandboxUser} », environnement sans secrets` : 'Utilisateur de l\'application, environnement sans secrets (isolation faible)',
    reseau: 'Terminal : accès réseau non restreint au niveau système. Outils Web : adresses publiques uniquement.',
    recherche: cfg.braveKey ? 'Brave Search' : 'Wikipédia (repli, aucune clé de recherche configurée)',
    limites: { actions: cfg.maxSteps, duree_min: Math.round(cfg.maxLoopMs / 60000), delai_commande_s: cfg.cmdDefaultTimeoutMs / 1000, delai_max_s: cfg.cmdMaxTimeoutMs / 1000, sortie_octets: cfg.outputMaxBytes, processus: cfg.maxProcessesPerWorkspace },
    processus: localOk ? listProcesses(workspaceId) : [],
    github: { connecte: ghConnected, compte: ghConnected ? member.workspace.githubLogin : null },
    vercel: { connecte: !!member.workspace.vercelTokenEnc, compte: member.workspace.vercelTokenEnc ? member.workspace.vercelLogin : null },
    secrets: (await listSecretNames(workspaceId)).map((s) => s.name),
    agents: {
      disponible: cfg.enabled,
      liste: DELEGABLE_AGENTS.map((id) => ({ id, nom: AGENT_NAMES[id] ?? id })),
      limites: { actions_orchestrateur: cfg.agentMaxSteps, actions_par_agent: cfg.agentSubSteps, actions_totales: cfg.agentTotalSteps, duree_min: Math.round(cfg.agentMaxMs / 60000) },
    },
  })
}
