import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/db'
import { VIDEO_AGENT, STUDIO_NEW_AGENTS } from '@/lib/agents'
import { VIDEO_ENABLED } from '@/lib/features'

const DEFAULT_AGENTS = [
  { name: 'Orchestrateur', slug: 'orchestrator', icon: 'brain', color: '#7C3AED', description: 'Analyse et décompose les demandes en tâches', capabilities: ['planning', 'routing', 'synthesis'], tools: ['agent_dispatch'], isSystem: true },
  { name: 'Full-Stack', slug: 'fullstack', icon: 'code', color: '#3B82F6', description: 'Développement web complet', capabilities: ['frontend', 'backend', 'api'], tools: ['code_gen', 'review'], isSystem: true },
  { name: 'Next.js', slug: 'nextjs', icon: 'layout', color: '#000000', description: 'Expert Next.js / React', capabilities: ['nextjs', 'react', 'ssr'], tools: ['code_gen'], isSystem: true },
  { name: 'Backend / API', slug: 'backend', icon: 'server', color: '#10B981', description: 'Architecture serveur et APIs', capabilities: ['api', 'database', 'auth'], tools: ['code_gen', 'schema'], isSystem: true },
  { name: 'Data', slug: 'data', icon: 'database', color: '#F59E0B', description: 'Base de données et modélisation', capabilities: ['sql', 'prisma', 'migration'], tools: ['query', 'schema'], isSystem: true },
  { name: 'Sécurité', slug: 'security', icon: 'shield', color: '#EF4444', description: 'Audit et correctifs de sécurité', capabilities: ['audit', 'pentest', 'compliance'], tools: ['scan', 'review'], isSystem: true },
  { name: 'IA / LLM', slug: 'ai-llm', icon: 'sparkles', color: '#8B5CF6', description: 'Intégration IA et prompt engineering', capabilities: ['prompt', 'embedding', 'fine-tune'], tools: ['llm_call'], isSystem: true },
  { name: 'UI/UX', slug: 'uiux', icon: 'palette', color: '#EC4899', description: 'Design d\'interface et expérience utilisateur', capabilities: ['design', 'accessibility', 'responsive'], tools: ['mockup', 'review'], isSystem: true },
  { name: 'Analytics', slug: 'analytics', icon: 'bar-chart-3', color: '#06B6D4', description: 'Analyse de données et métriques', capabilities: ['metrics', 'reporting', 'tracking'], tools: ['query', 'chart'], isSystem: true },
  { name: 'DevOps', slug: 'devops', icon: 'cloud', color: '#6366F1', description: 'Déploiement et infrastructure', capabilities: ['ci-cd', 'docker', 'monitoring'], tools: ['deploy', 'config'], isSystem: true },
  { name: 'Facturation', slug: 'billing', icon: 'credit-card', color: '#F97316', description: 'Gestion des abonnements et paiements', capabilities: ['billing', 'invoicing', 'subscription'], tools: ['payment', 'invoice'], isSystem: true },
  { name: 'QA / Debug', slug: 'qa-debug', icon: 'bug', color: '#14B8A6', description: 'Tests, validation et débogage', capabilities: ['testing', 'validation', 'debugging'], tools: ['test', 'lint', 'review'], isSystem: true },
]

async function seedWorkspace(workspaceId: string) {
  const agents = [...DEFAULT_AGENTS, ...(VIDEO_ENABLED ? [VIDEO_AGENT] : []), ...STUDIO_NEW_AGENTS]
  await prisma.agent.createMany({ data: agents.map((a: any) => ({ ...a, workspaceId })) })
  await prisma.aiProvider.create({
    data: {
      workspaceId, name: 'Abacus RouteLLM', type: 'openai_compatible', baseUrl: 'https://apps.abacus.ai/v1',
      apiKey: null, // clé plateforme lue côté serveur depuis l'environnement, jamais stockée en base
      models: ['gpt-6.1-terra', 'gpt-6-luna', 'gemini-4-neon', 'claude-sonnet-5-5'], isPrimary: true, enabled: true, priority: 1,
    },
  })
}

/** Crée un espace de travail avec ses agents et le fournisseur RouteLLM par défaut. */
export async function createWorkspaceFor(userId: string, name: string, slug = `ws-${userId.slice(0, 8)}-${Date.now().toString(36)}`) {
  const workspace = await prisma.workspace.create({ data: { name, slug, members: { create: { userId, role: 'owner' } } } })
  await seedWorkspace(workspace.id)
  return workspace
}

export type NewAccount = { email: string; password: string; name?: string | null; role?: string; referredById?: string | null; signupSource?: string | null; signupCampaign?: string | null }

/** Inscription complète : utilisateur + espace par défaut (inscription publique et administration). */
export async function createAccount(a: NewAccount) {
  const display = a.name || a.email.split('@')[0]
  const user = await prisma.user.create({
    data: { email: a.email, hashedPassword: await bcrypt.hash(a.password, 12), name: display, role: a.role ?? 'user', referredById: a.referredById ?? null, signupSource: a.signupSource ?? null, signupCampaign: a.signupCampaign ?? null },
  })
  const workspace = await createWorkspaceFor(user.id, `Espace de ${display}`, `ws-${user.id.slice(0, 8)}`)
  return { user, workspace }
}
