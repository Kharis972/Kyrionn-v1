export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import bcrypt from 'bcryptjs'
import { VIDEO_AGENT, STUDIO_NEW_AGENTS } from '@/lib/agents'
import { VIDEO_ENABLED } from '@/lib/features'

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const { email, password, name } = body ?? {}
    const clean = (v: unknown, max: number) => (typeof v === 'string' && /^[\w.-]{1,64}$/.test(v) ? v.slice(0, max) : null)
    const ref = clean(body?.ref, 16)
    const signupSource = clean(body?.utmSource, 64)
    const signupCampaign = clean(body?.utmCampaign, 64)
    if (!email || !password) {
      return NextResponse.json({ error: 'Email et mot de passe requis' }, { status: 400 })
    }
    const existing = await prisma.user.findUnique({ where: { email } })
    if (existing) {
      return NextResponse.json({ error: 'Cet email est déjà utilisé' }, { status: 409 })
    }
    const hashedPassword = await bcrypt.hash(password, 12)
    const referrer = ref ? await prisma.user.findUnique({ where: { referralCode: ref }, select: { id: true } }) : null
    const user = await prisma.user.create({
      data: { email, hashedPassword, name: name || email.split('@')[0], role: 'user', referredById: referrer?.id ?? null, signupSource: signupSource ?? (referrer ? 'referral' : null), signupCampaign },
    })
    // Create default workspace
    const workspace = await prisma.workspace.create({
      data: {
        name: `Espace de ${name || email.split('@')[0]}`,
        slug: `ws-${user.id.slice(0, 8)}`,
        members: { create: { userId: user.id, role: 'owner' } },
      },
    })
    // Seed default agents for workspace
    const defaultAgents = [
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
      ...(VIDEO_ENABLED ? [VIDEO_AGENT] : []),
      ...STUDIO_NEW_AGENTS,
    ]
    await prisma.agent.createMany({
      data: defaultAgents.map((a: any) => ({ ...a, workspaceId: workspace.id })),
    })
    // Seed default RouteLLM provider
    await prisma.aiProvider.create({
      data: {
        workspaceId: workspace.id,
        name: 'Abacus RouteLLM',
        type: 'openai_compatible',
        baseUrl: 'https://apps.abacus.ai/v1',
        apiKey: null, // clé plateforme lue côté serveur depuis l'environnement, jamais stockée en base
        models: ['gpt-6.1-terra', 'gpt-6-luna', 'gemini-4-neon', 'claude-sonnet-5-5'],
        isPrimary: true,
        enabled: true,
        priority: 1,
      },
    })
    return NextResponse.json({ success: true, userId: user.id })
  } catch (error: any) {
    console.error('Signup error:', error)
    return NextResponse.json({ error: 'Erreur lors de l\'inscription' }, { status: 500 })
  }
}
