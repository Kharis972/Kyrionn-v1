import Link from 'next/link'
import { Brain, Zap, Shield, Bot, Layers, ArrowRight, Cpu, Users } from 'lucide-react'
import { PricingTable } from '@/components/pricing-table'
import { PublicFooter } from '@/components/public-footer'
import { PublicHeader } from '@/components/public-header'
import { AgentHologramGrid } from '@/components/agent-hologram-grid'

export default function HomePage() {
  return (
    <div className="min-h-screen bg-background">
      <PublicHeader />

      <main id="contenu" tabIndex={-1} className="outline-none">
      {/* Hero */}
      <section className="hero-gradient relative overflow-hidden">
        <div className="mx-auto max-w-6xl px-4 py-16 text-center sm:py-24 md:py-32">
          <div className="mx-auto mb-4 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-4 py-1.5 text-sm text-primary">
            <Cpu className="h-4 w-4" /> Orchestration multi-agents
          </div>
          <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl md:text-6xl">
            Pilotez vos <span className="text-primary">agents IA</span><br />en toute simplicité
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base text-muted-foreground sm:text-lg">
            KYRIONN v1 orchestre 20 agents spécialisés pour décomposer, exécuter et valider vos tâches complexes — avec un contrôle qualité intégré.
          </p>
          <div className="mt-10 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center sm:gap-4">
            <Link href="/signup" className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors">
              Essayer gratuitement <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="#features" className="inline-flex items-center justify-center gap-2 rounded-lg border border-border px-6 py-3 text-sm font-medium hover:bg-accent transition-colors">
              Découvrir
            </Link>
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="mx-auto max-w-6xl px-4 py-14 sm:py-20">
        <h2 className="font-display text-center text-2xl sm:text-3xl font-bold tracking-tight">Fonctionnalités clés</h2>
        <p className="mx-auto mt-3 max-w-xl text-center text-muted-foreground">Une plateforme complète pour orchestrer vos workflows IA.</p>
        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {[
            { icon: Layers, title: 'Orchestration DAG', desc: 'Décomposition automatique en tâches avec dépendances, exécution parallèle ou séquentielle.' },
            { icon: Bot, title: '20 agents spécialisés', desc: 'Product Manager, Architecte, Full-Stack, Sécurité, DevOps, QA, Relecteur… chacun expert de son domaine.' },
            { icon: Shield, title: 'QA intégré', desc: 'L\'agent QA relit chaque résultat, signale les contradictions et produit un rapport factuel.' },
            { icon: Zap, title: 'Multi-fournisseurs', desc: 'Abacus RouteLLM, Ollama, OpenAI, Anthropic, Gemini — avec bascule automatique.' },
            { icon: Users, title: 'Espaces de travail', desc: 'Collaboration avec rôles et permissions, isolation des données par workspace.' },
            { icon: Cpu, title: 'Automatisations', desc: 'Planifiez des tâches récurrentes avec conditions, historique et reprises.' },
          ].map((f: any, i: number) => (
            <div key={i} className="group rounded-xl border border-border/50 bg-card p-6 transition-all hover:border-primary/30 hover:shadow-lg">
              <div className="mb-4 inline-flex rounded-lg bg-primary/10 p-3">
                <f.icon className="h-6 w-6 text-primary" />
              </div>
              <h3 className="font-display text-lg font-semibold">{f.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Agents */}
      <section id="agents" className="bg-card/50 py-14 sm:py-20">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="font-display text-center text-2xl sm:text-3xl font-bold tracking-tight">20 agents spécialisés</h2>
          <p className="mx-auto mt-3 max-w-xl text-center text-muted-foreground">Chaque agent a son domaine d'expertise. L'orchestrateur sélectionne dynamiquement les plus pertinents.</p>
          <AgentHologramGrid />
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="mx-auto max-w-7xl px-4 py-14 sm:py-20">
        <h2 className="font-display text-center text-2xl sm:text-3xl font-bold tracking-tight">Tarifs transparents</h2>
        <p className="mx-auto mt-3 max-w-xl text-center text-muted-foreground">Gratuit pour démarrer, sans engagement ensuite. Limites affichées clairement, consommation visible en temps réel.</p>
        <div className="mt-10"><PricingTable /></div>
        <p className="mt-8 text-center text-sm"><Link href="/pricing" className="font-medium text-primary hover:underline">Voir le comparatif détaillé, les packs de crédits et la FAQ →</Link></p>
      </section>
      </main>

      <PublicFooter />
    </div>
  )
}
