'use client'
import { useState } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { VIDEO_ENABLED } from '@/lib/features'

type AgentCard = {
  id: string; name: string; color: string; icon: string; role: string
  mission: string; skills: string[]; status: string; mode: string
}

const AGENTS: AgentCard[] = [
  { id: 'KYR-01', name: 'Orchestrateur', color: '#7C3AED', icon: '🧠', role: 'Chef d\'orchestre', mission: 'Analyse votre demande, la découpe en tâches et choisit uniquement les spécialistes nécessaires pour la traiter.', skills: ['Décomposition', 'Planification', 'Sélection d\'agents'], status: 'Actif', mode: 'Pilote chaque mission' },
  { id: 'KYR-02', name: 'Full-Stack', color: '#3B82F6', icon: '💻', role: 'Ingénieur polyvalent', mission: 'Conçoit des solutions complètes, du frontend au backend, avec du code concret et cohérent.', skills: ['Frontend', 'Backend', 'Architecture'], status: 'Actif', mode: 'Mobilisé par l\'orchestrateur' },
  { id: 'KYR-03', name: 'Next.js', color: '#6366F1', icon: '⚡', role: 'Expert frontend', mission: 'Spécialiste du routage, du rendu côté serveur, des composants React et de la performance frontend.', skills: ['App Router', 'Rendu serveur', 'Performance'], status: 'Actif', mode: 'Mobilisé par l\'orchestrateur' },
  { id: 'KYR-04', name: 'Backend', color: '#10B981', icon: '🔧', role: 'Architecte API', mission: 'Conçoit les services, routes API, la logique métier, la validation des données et la gestion d\'erreurs.', skills: ['API', 'Logique métier', 'Validation'], status: 'Actif', mode: 'Mobilisé par l\'orchestrateur' },
  { id: 'KYR-05', name: 'Data', color: '#F59E0B', icon: '🗄️', role: 'Expert bases de données', mission: 'Modélise vos données : schémas, migrations, index et politiques de sécurité au niveau des lignes.', skills: ['PostgreSQL', 'Migrations', 'RLS'], status: 'Actif', mode: 'Mobilisé par l\'orchestrateur' },
  { id: 'KYR-06', name: 'Sécurité', color: '#EF4444', icon: '🛡️', role: 'Gardien', mission: 'Repère les vulnérabilités, vérifie les contrôles d\'accès et la gestion des secrets, puis propose des correctifs.', skills: ['OWASP', 'Contrôle d\'accès', 'Secrets'], status: 'Actif', mode: 'Mobilisé par l\'orchestrateur' },
  { id: 'KYR-07', name: 'IA / LLM', color: '#8B5CF6', icon: '✨', role: 'Spécialiste IA', mission: 'Conseille sur les fournisseurs de modèles, l\'écriture de prompts, les coûts, les limites et les intégrations IA.', skills: ['Prompts', 'Modèles', 'Coûts'], status: 'Actif', mode: 'Mobilisé par l\'orchestrateur' },
  { id: 'KYR-08', name: 'UI/UX', color: '#EC4899', icon: '🎨', role: 'Designer', mission: 'Propose l\'ergonomie, la hiérarchie visuelle, l\'accessibilité et les parcours utilisateurs.', skills: ['Ergonomie', 'Accessibilité', 'Parcours'], status: 'Actif', mode: 'Mobilisé par l\'orchestrateur' },
  { id: 'KYR-09', name: 'Analytics', color: '#06B6D4', icon: '📊', role: 'Analyste', mission: 'Définit les métriques à suivre, analyse les données et imagine vos tableaux de bord.', skills: ['Métriques', 'Analyse', 'Tableaux de bord'], status: 'Actif', mode: 'Mobilisé par l\'orchestrateur' },
  { id: 'KYR-10', name: 'DevOps', color: '#6366F1', icon: '☁️', role: 'Ingénieur fiabilité', mission: 'Prend en charge le déploiement, l\'intégration continue, la supervision, les sauvegardes et la fiabilité.', skills: ['CI/CD', 'Observabilité', 'Sauvegardes'], status: 'Actif', mode: 'Mobilisé par l\'orchestrateur' },
  { id: 'KYR-11', name: 'Facturation', color: '#F97316', icon: '💳', role: 'Expert paiements', mission: 'Spécialiste des abonnements, paiements, webhooks et de la conformité financière.', skills: ['Abonnements', 'Paiements', 'Webhooks'], status: 'Actif', mode: 'Mobilisé par l\'orchestrateur' },
  { id: 'KYR-12', name: 'QA / Debug', color: '#14B8A6', icon: '🐛', role: 'Contrôleur indépendant', mission: 'Relit les résultats des autres agents, détecte erreurs et contradictions, sans jamais inventer de test ou de validation.', skills: ['Relecture', 'Contradictions', 'Rapport QA'], status: 'Actif', mode: 'Vérifie chaque mission' },
  { id: 'KYR-14', name: 'Product Manager', color: '#0EA5E9', icon: '📋', role: 'Chef de produit', mission: 'Rédige le cahier des charges, priorise les fonctionnalités et fixe des critères d\'acceptation vérifiables.', skills: ['Spécifications', 'Priorisation', 'Critères d\'acceptation'], status: 'Actif', mode: 'Studio de production' },
  { id: 'KYR-15', name: 'Architecte', color: '#22C55E', icon: '🧭', role: 'Architecte logiciel', mission: 'Choisit les technologies, les dépendances et l\'arborescence du projet avant que le code ne soit écrit.', skills: ['Architecture', 'Stack technique', 'Structure'], status: 'Actif', mode: 'Studio de production' },
  { id: 'KYR-16', name: 'Frontend', color: '#3B82F6', icon: '🖥️', role: 'Intégrateur', mission: 'Construit les interfaces, composants et interactions, adaptés au mobile.', skills: ['HTML/CSS', 'React', 'Responsive'], status: 'Actif', mode: 'Studio de production' },
  { id: 'KYR-17', name: 'Mobile', color: '#A855F7', icon: '📱', role: 'Développeur mobile', mission: 'Prépare des applications Android et iOS ou des applications web installables.', skills: ['React Native', 'Expo', 'PWA'], status: 'Actif', mode: 'Studio de production' },
  { id: 'KYR-18', name: 'Documentation', color: '#64748B', icon: '📘', role: 'Rédacteur technique', mission: 'Écrit le README, les guides d\'installation et la documentation d\'API.', skills: ['README', 'Guides', 'API'], status: 'Actif', mode: 'Studio de production' },
  { id: 'KYR-19', name: 'Création visuelle', color: '#F43F5E', icon: '🖼️', role: 'Directeur artistique', mission: 'Génère images, illustrations, logos et icônes pour vos projets.', skills: ['Images', 'Logos', 'Icônes'], status: 'Actif', mode: 'Studio de production' },
  { id: 'KYR-20', name: 'Livraison', color: '#EAB308', icon: '📦', role: 'Responsable livraison', mission: 'Assemble et vérifie l\'archive finale, sans secrets, prête à être téléchargée.', skills: ['Archive ZIP', 'Vérification', 'Export'], status: 'Actif', mode: 'Studio de production' },
  { id: 'KYR-21', name: 'Relecteur', color: '#14B8A6', icon: '✅', role: 'Contrôle indépendant', mission: 'Compare le livrable à la demande initiale et rend un verdict factuel avant livraison.', skills: ['Relecture', 'Conformité', 'Verdict'], status: 'Actif', mode: 'Studio de production' },
  { id: 'KYR-13', name: 'Vidéo IA', color: '#E11D48', icon: '🎬', role: 'Réalisateur', mission: 'Transforme votre demande en prompt optimisé puis génère une vidéo de 5 ou 10 secondes (16:9, 9:16 ou 1:1).', skills: ['Texte → vidéo', 'Prompt vidéo', 'Storyboard'], status: 'Option payante', mode: 'Studio Vidéo dédié' },
]

export function AgentHologramGrid() {
  const [open, setOpen] = useState<AgentCard | null>(null)
  return (
    <>
      <div className="mt-12 grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
        {AGENTS.filter((a) => VIDEO_ENABLED || a.id !== 'KYR-13').map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={() => setOpen(a)}
            style={{ '--agent': a.color } as React.CSSProperties}
            className="agent-card group relative flex items-center gap-3 overflow-hidden rounded-lg border border-border/50 bg-card p-4 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label={`Voir la fiche de l'agent ${a.name}`}
          >
            <span aria-hidden="true" className="text-2xl transition-transform duration-300 group-hover:scale-110">{a.icon}</span>
            <div className="min-w-0">
              <div className="text-sm font-semibold">{a.name}{a.status !== 'Actif' && <span className="font-normal text-muted-foreground"> (option)</span>}</div>
              <div className="mt-1 h-1.5 w-8 rounded-full transition-all duration-300 group-hover:w-14" style={{ backgroundColor: a.color }} />
            </div>
          </button>
        ))}
      </div>

      <DialogPrimitive.Root open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="holo-overlay fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px]" />
          {open && (
            <DialogPrimitive.Content
              style={{ '--holo': open.color } as React.CSSProperties}
              className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 focus:outline-none"
            >
              <div className="holo-panel relative rounded-2xl p-5 sm:p-6">
                <div className="holo-scan pointer-events-none absolute inset-0 rounded-2xl" />
                <div className="holo-sweep pointer-events-none absolute inset-0 overflow-hidden rounded-2xl" />
                <DialogPrimitive.Close className="holo-text absolute right-3 top-3 rounded-md p-1 opacity-80 hover:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--holo)]" aria-label="Fermer">
                  <X className="h-4 w-4" />
                </DialogPrimitive.Close>

                <div className="holo-text relative font-mono text-[10px] uppercase tracking-[0.25em] opacity-90">KYRIONN · Carte d'identité agent</div>
                <div className="relative mt-4 flex items-center gap-4">
                  <div aria-hidden="true" className="holo-avatar flex h-20 w-20 shrink-0 items-center justify-center rounded-xl text-4xl">{open.icon}</div>
                  <div className="min-w-0">
                    <DialogPrimitive.Title className="holo-title font-display text-2xl font-bold leading-tight">{open.name}</DialogPrimitive.Title>
                    <div className="holo-text text-sm opacity-90">{open.role}</div>
                    <div className="holo-text mt-1 font-mono text-xs opacity-90">Matricule {open.id}</div>
                  </div>
                </div>

                <DialogPrimitive.Description className="holo-text relative mt-5 text-sm leading-relaxed">{open.mission}</DialogPrimitive.Description>

                <dl className="relative mt-5 grid grid-cols-2 gap-3 text-xs">
                  <div className="holo-field rounded-lg p-2.5"><dt className="holo-text font-mono uppercase tracking-wider opacity-90">Statut</dt><dd className="holo-text mt-0.5 font-semibold">{open.status}</dd></div>
                  <div className="holo-field rounded-lg p-2.5"><dt className="holo-text font-mono uppercase tracking-wider opacity-90">Mode</dt><dd className="holo-text mt-0.5 font-semibold">{open.mode}</dd></div>
                </dl>

                <div className="relative mt-4">
                  <div className="holo-text font-mono text-[10px] uppercase tracking-wider opacity-90">Spécialités</div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {open.skills.map((s) => <span key={s} className="holo-chip rounded-full px-2.5 py-1 text-xs">{s}</span>)}
                  </div>
                </div>

                <div className="holo-text relative mt-5 flex items-center justify-between holo-divider border-t pt-3 font-mono text-[10px] uppercase tracking-widest opacity-90">
                  <span>OBSYR CORP.</span><span className="holo-blink">● Transmission</span>
                </div>
              </div>
              <div className="holo-beam pointer-events-none mx-auto" aria-hidden />
            </DialogPrimitive.Content>
          )}
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  )
}
