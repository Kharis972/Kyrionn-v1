import { prisma } from '@/lib/db'
import { PLANS, effectivePlanId } from './plans'

/** Vérifie les limites d'automatisations de l'offre. Renvoie un message d'erreur ou null. */
export async function automationLimitError(workspaceId: string, opts: { scheduled: boolean; activating: boolean; excludeId?: string }): Promise<string | null> {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { plan: true, subscriptionStatus: true } })
  const plan = PLANS[effectivePlanId(ws)]
  if (opts.scheduled && !plan.scheduledAutomations) return `Les automatisations planifiées sont disponibles à partir de l'offre Starter.`
  if (!opts.activating) return null
  const active = await prisma.automation.count({ where: { workspaceId, enabled: true, ...(opts.excludeId ? { id: { not: opts.excludeId } } : {}) } })
  if (active >= plan.activeAutomations) return `Limite de ${plan.activeAutomations} automatisation(s) active(s) atteinte pour l'offre ${plan.name}.`
  return null
}
