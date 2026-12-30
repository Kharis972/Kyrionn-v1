import { prisma } from '../lib/db'
import bcrypt from 'bcryptjs'
import { VIDEO_AGENT, STUDIO_NEW_AGENTS } from '../lib/agents'

async function main() {
  // Compte administrateur initial : identifiants lus dans .env, jamais écrits dans le code
  const seedEmail = process.env.SEED_ADMIN_EMAIL
  const seedPassword = process.env.SEED_ADMIN_PASSWORD
  if (!seedEmail || !seedPassword) throw new Error('SEED_ADMIN_EMAIL et SEED_ADMIN_PASSWORD sont requis dans .env')
  const hashedPw = await bcrypt.hash(seedPassword, 12)
  const testUser = await prisma.user.upsert({
    where: { email: seedEmail },
    update: {},
    create: { email: seedEmail, name: 'Admin Test', hashedPassword: hashedPw, role: 'admin' },
  })
  // Create workspace for test user
  const ws = await prisma.workspace.upsert({
    where: { slug: `ws-${testUser.id.slice(0, 8)}` },
    update: {},
    create: {
      name: 'Espace principal',
      slug: `ws-${testUser.id.slice(0, 8)}`,
      members: { create: { userId: testUser.id, role: 'owner' } },
    },
  })
  // Seed agents
  const agents = [
    { name: 'Orchestrateur', slug: 'orchestrator', icon: 'brain', color: '#7C3AED', description: 'Analyse et décompose les demandes en tâches', capabilities: ['planning', 'routing', 'synthesis'], tools: ['agent_dispatch'], isSystem: true },
    { name: 'Full-Stack', slug: 'fullstack', icon: 'code', color: '#3B82F6', description: 'Développement web complet', capabilities: ['frontend', 'backend', 'api'], tools: ['code_gen', 'review'], isSystem: true },
    { name: 'Next.js', slug: 'nextjs', icon: 'layout', color: '#000000', description: 'Expert Next.js / React', capabilities: ['nextjs', 'react', 'ssr'], tools: ['code_gen'], isSystem: true },
    { name: 'Backend / API', slug: 'backend', icon: 'server', color: '#10B981', description: 'Architecture serveur et APIs', capabilities: ['api', 'database', 'auth'], tools: ['code_gen', 'schema'], isSystem: true },
    { name: 'Data', slug: 'data', icon: 'database', color: '#F59E0B', description: 'Base de données et modélisation', capabilities: ['sql', 'prisma', 'migration'], tools: ['query', 'schema'], isSystem: true },
    { name: 'Sécurité', slug: 'security', icon: 'shield', color: '#EF4444', description: 'Audit et correctifs de sécurité', capabilities: ['audit', 'pentest', 'compliance'], tools: ['scan', 'review'], isSystem: true },
    { name: 'IA / LLM', slug: 'ai-llm', icon: 'sparkles', color: '#8B5CF6', description: 'Intégration IA et prompt engineering', capabilities: ['prompt', 'embedding', 'fine-tune'], tools: ['llm_call'], isSystem: true },
    { name: 'UI/UX', slug: 'uiux', icon: 'palette', color: '#EC4899', description: "Design d'interface et expérience utilisateur", capabilities: ['design', 'accessibility', 'responsive'], tools: ['mockup', 'review'], isSystem: true },
    { name: 'Analytics', slug: 'analytics', icon: 'bar-chart-3', color: '#06B6D4', description: 'Analyse de données et métriques', capabilities: ['metrics', 'reporting', 'tracking'], tools: ['query', 'chart'], isSystem: true },
    { name: 'DevOps', slug: 'devops', icon: 'cloud', color: '#6366F1', description: 'Déploiement et infrastructure', capabilities: ['ci-cd', 'docker', 'monitoring'], tools: ['deploy', 'config'], isSystem: true },
    { name: 'Facturation', slug: 'billing', icon: 'credit-card', color: '#F97316', description: 'Gestion des abonnements et paiements', capabilities: ['billing', 'invoicing', 'subscription'], tools: ['payment', 'invoice'], isSystem: true },
    { name: 'QA / Debug', slug: 'qa-debug', icon: 'bug', color: '#14B8A6', description: 'Tests, validation et débogage', capabilities: ['testing', 'validation', 'debugging'], tools: ['test', 'lint', 'review'], isSystem: true },
    VIDEO_AGENT,
    ...STUDIO_NEW_AGENTS,
  ]
  for (const a of agents) {
    await prisma.agent.upsert({
      where: { slug_workspaceId: { slug: a.slug, workspaceId: ws.id } },
      update: {},
      create: { ...a, workspaceId: ws.id },
    })
  }
  // Seed default provider
  const existingProvider = await prisma.aiProvider.findFirst({ where: { workspaceId: ws.id, name: 'Abacus RouteLLM' } })
  if (!existingProvider) {
    await prisma.aiProvider.create({
      data: {
        workspaceId: ws.id,
        name: 'Abacus RouteLLM',
        type: 'openai_compatible',
        baseUrl: 'https://apps.abacus.ai/v1',
        apiKey: process.env.ABACUSAI_API_KEY || '',
        models: ['gpt-6.1-terra', 'gpt-6-luna', 'gemini-4-neon'],
        isPrimary: true,
        enabled: true,
        priority: 1,
      },
    })
  }
  console.log('Seed completed')
}

main().catch(console.error).finally(() => prisma.$disconnect())
