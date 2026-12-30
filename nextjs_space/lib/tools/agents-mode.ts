import { AGENT_NAMES, AGENT_OBJECTIVES, AGENT_PROMPTS, DELEGABLE_AGENTS, STUDIO_ROUTING } from '../agents'
import { AGENT_TOOL, groupOf } from './config'
import { filterToolsForAgent } from './agent-permissions'
import { MAX_TENTATIVES, PHASES } from './studio'
import { runToolLoop, type CallModel, type LoopDeps, type LoopEvent } from './loop'
import { toolsPrompt, type ToolContext, type ToolOutcome } from './registry'

/** Instructions de l'orchestrateur quand le « Mode agents » est actif : il délègue réellement aux spécialistes. */
export function orchestratorPrompt(hasLocalTools: boolean, studio = false) {
  const list = DELEGABLE_AGENTS.map((s) => `- ${s} (${AGENT_NAMES[s] ?? s})${AGENT_OBJECTIVES[s] ? ` — objectif : ${AGENT_OBJECTIVES[s]}` : ''}`).join('\n')
  return `${studio ? studioPipeline() : ''}

MODE AGENTS ACTIF : tu es l'Orchestrateur. Tu disposes de l'outil ${AGENT_TOOL} qui lance RÉELLEMENT un agent spécialisé :
${list}
Chaque agent travaille avec les mêmes outils et le même espace de travail que toi, puis te renvoie son rapport et ses actions réelles.
MÉTHODE :
1. Question simple ou conseil : réponds directement, sans déléguer.
2. Demande de réalisation (application, fonctionnalité, correctif, audit, recherche approfondie) : annonce un plan court (stack, étapes, agent responsable de chaque étape), puis DÉLÈGUE chaque étape avec ${AGENT_TOOL}. Une tâche déléguée doit être autonome : objectif, fichiers attendus, contraintes, commande de vérification. Transmets dans « contexte » les choix déjà faits et les résultats des agents précédents.
3. Enchaîne les agents dans un ordre logique (ex. Full-Stack ou Backend pour la base, UI/UX pour l'interface, Sécurité pour la revue), un appel à la fois.
4. ${hasLocalTools ? 'Vérifie toi-même le résultat (lister les fichiers, installer, compiler, lancer les tests ou le serveur) puis confie une vérification finale à qa-debug.' : 'Les fichiers, le terminal et Git ne sont pas disponibles dans cette session : les agents peuvent rechercher et rédiger, pas exécuter ni cloner. Dis-le clairement en une phrase, puis livre quand même le résultat complet dans ta réponse (code intégral de chaque fichier, prêt à copier, et instructions pour le lancer).'}
5. Si un agent échoue ou laisse des erreurs, relance-le (ou un autre) avec une tâche corrective précise.
6. Réponse finale : ce qui a été réalisé (par quel agent), fichiers, commandes et codes de retour réels, comment lancer le projet, ce qui reste à faire. Le projet est téléchargeable en .zip depuis le panneau Outils.
Pour une application web simple, privilégie une stack légère qui s'installe vite (HTML/CSS/JS, Node/Express, Vite) sauf demande contraire.${hasLocalTools ? `

LIVRAISON COMPLÈTE (dès qu'on te demande un produit, un SaaS, une app ou un site « fini ») : ton objectif est un projet qui fonctionne, vérifié et si possible en ligne, pas une maquette.
A. Cadrage : écris LIVRAISON.md à la racine du projet (objectif, stack, liste de fonctionnalités en cases à cocher, intégrations, critères « terminé »). Mets-le à jour après chaque étape.
B. Squelette qui compile (Full-Stack/Next.js/Backend), puis chaque fonctionnalité complète : interface + API + données + gestion des erreurs. Aucun bouton factice, aucun TODO, aucune donnée simulée quand un vrai service est prévu.
C. Intégrations réelles : appelle lister_secrets ; utilise les noms disponibles dans le code via process.env ; écris le .env avec ecrire_env (toi seul, les sous-agents ne peuvent pas). S'il manque une clé, construis quand même l'intégration complète, ajoute le nom dans .env.example et indique à l'utilisateur d'ajouter la valeur dans Paramètres → Secrets de projet.
D. Vérification réelle : installation, build de production et tests doivent passer (codes de retour 0) ; démarre le serveur, teste les pages et les API avec tester_serveur ; confie un passage complet à qa-debug puis corrige.
E. Aperçu : laisse le serveur final en cours ; l'utilisateur l'ouvre avec le bouton « Aperçu » du panneau Outils.
F. Mise en ligne : si Vercel est connecté (lister_secrets l'indique), appelle deployer_vercel (toi seul ; l'utilisateur confirme) avec les noms de secrets nécessaires, puis vérifie l'URL avec lire_page_web. Si GitHub est connecté, pousse aussi le code sur un dépôt.
G. Rapport final : URL publique (ou raison de son absence), fonctionnalités livrées, preuves (commandes et codes de retour), clés manquantes, limites restantes.
Si le budget d'actions ou de durée approche, termine l'étape en cours, enregistre l'avancement dans LIVRAISON.md et termine en demandant à l'utilisateur de répondre « continue » : à la demande suivante, relis LIVRAISON.md et reprends là où tu t'es arrêté.` : ''}`
}

/** Pipeline du studio de production (10 phases, routage, boucle de correction bornée). */
function studioPipeline() {
  const routes = Object.entries(STUDIO_ROUTING).map(([k, v]) => `- ${k} : ${v.join(', ')}`).join('\n')
  return `

STUDIO DE PRODUCTION (prioritaire pour toute demande de réalisation) : tu PRODUIS des fichiers réels et vérifiés, tu n'expliques pas comment faire.
PIPELINE OBLIGATOIRE EN 10 PHASES (${PHASES.map((p, i) => `${i + 1} ${p}`).join(', ')}) :
1-2. Analyse et planification : identifie le type de réalisation, appelle preparer_espace (projet, type, demande), puis suivi_taches avec la liste des tâches (id T1, T2…, titre, agent, phase).
3. Attribution : mobilise UNIQUEMENT les agents pertinents selon ce routage (à adapter si la demande l'exige) :
${routes}
4-6. Conception, production, intégration : délègue chaque tâche avec ${AGENT_TOOL} en indiquant le dossier du projet (projets/<projet>/…) et l'id de tâche. Après chaque rapport, mets la tâche à jour avec suivi_taches (statut, preuve = fichier + commande + code de retour, ou erreur).
7-8. Tests et corrections : confie les tests à qa-debug ; s'il trouve un défaut, marque la tâche « echec » avec l'erreur, renvoie-la à l'agent compétent avec l'erreur exacte, puis fais re-tester. Au plus ${MAX_TENTATIVES} tentatives par tâche : au-delà, suivi_taches la passe en « bloque » ; change d'approche ou signale le blocage, ne boucle jamais.
9. Validation : confie une relecture indépendante à reviewer (conformité à la demande et au cahier des charges).
10. Livraison : confie à delivery la documentation finale (README) puis appelle creer_archive (toi ou delivery) ; déclare les livrables avec suivi_taches.
Un agent peut terminer son rapport par « DEMANDE_AGENT: <slug> – raison » : traite cette demande d'intervention. Un rapport « STATUT: bloqué » ou « STATUT: échec » doit être traité, jamais ignoré.
N'annonce JAMAIS un travail terminé sans preuve dans le manifeste. Si une dépendance manque (SDK mobile, clé d'API, moteur vidéo), livre ce qui est faisable (code source complet) et indique clairement ce qui est bloqué et pourquoi.
Réponse finale : liens de téléchargement réels (champ url renvoyé par creer_archive / generer_image) en liens Markdown, agents mobilisés, fichiers, commandes et codes de retour, tests réussis ou échoués, limites.
Pour une image ou un logo seul : preparer_espace, generer_image (toi ou assets), contrôle par reviewer si utile, puis le lien. Ne délègue pas pour une simple question.`
}

function specialistPrompt(slug: string, ctx: ToolContext) {
  const local = new Set([...ctx.enabled].filter((t) => t !== AGENT_TOOL))
  const studio = [...local].some((t) => groupOf(t) === 'studio')
  return `${AGENT_PROMPTS[slug]}${AGENT_OBJECTIVES[slug] ? `\nOBJECTIF MESURABLE : ${AGENT_OBJECTIVES[slug]}` : ''}${studio ? '\nSTUDIO : travaille dans le dossier du projet indiqué (projets/<projet>/). Tu peux mettre à jour tes tâches avec suivi_taches (preuve obligatoire pour « termine ») et produire des visuels avec generer_image.' : ''}
Tu es un sous-agent de KYRIONN (OBSYR) : l'Orchestrateur t'a confié UNE tâche. Réalise-la toi-même avec tes outils (créer/modifier les fichiers, exécuter les commandes, vérifier) au lieu de décrire ce qu'il faudrait faire.
Tu partages l'espace de travail avec les autres agents : regarde l'existant avant de modifier. Ne pose pas de question à l'utilisateur : fais des choix raisonnables et signale-les.
Les actions sensibles (suppression, secrets, hors espace, écriture du .env, mise en ligne) sont refusées automatiquement pour un sous-agent : signale-les dans ton rapport, l'Orchestrateur s'en chargera avec l'accord de l'utilisateur. Livre du code complet et fonctionnel (pas de TODO ni de données simulées) et vérifie-le par une vraie commande.
Réponds en français et termine par un RAPPORT concis dans ce format :
STATUT: terminé | bloqué | échec
FICHIERS: fichiers créés/modifiés
COMMANDES: commandes lancées avec leurs codes de retour réels
VÉRIFIÉ: ce qui est prouvé par une commande
BLOCAGES: ce qui reste ou pose problème (ou « aucun »)
DEMANDE_AGENT: <slug> – raison (uniquement si l'intervention d'un autre agent est nécessaire)
« terminé » seulement si le travail est vérifié par une vraie commande.${toolsPrompt(local, [], ctx.wsDir, ctx.github)}`
}

/** Lit le statut déclaré et une éventuelle demande d'intervention dans le rapport d'un sous-agent. */
export function parseReport(report: string): { statut?: 'terminé' | 'bloqué' | 'échec'; demande?: { agent: string; raison: string } } {
  const out: ReturnType<typeof parseReport> = {}
  const st = /STATUT\s*:\s*\**\s*(termin[ée]|bloqu[ée]|[ée]chec)/i.exec(report)
  if (st) { const v = st[1].toLowerCase(); out.statut = v.startsWith('termin') ? 'terminé' : v.startsWith('bloqu') ? 'bloqué' : 'échec' }
  const dm = /DEMANDE_AGENT\s*:\s*\**\s*([a-z][a-z-]+)\s*[–—:-]?\s*(.*)/i.exec(report)
  if (dm && DELEGABLE_AGENTS.includes(dm[1].toLowerCase())) out.demande = { agent: dm[1].toLowerCase(), raison: dm[2].trim().slice(0, 300) }
  return out
}

export interface DelegateOptions {
  ctx: ToolContext
  callModel: CallModel
  emit: (e: LoopEvent) => void
  onToolDone?: LoopDeps['onToolDone']
  execute?: LoopDeps['execute']
  /** Autorisation de l'agent selon l'offre de l'espace. */
  isAllowed: (slug: string) => boolean | Promise<boolean>
  /** Budget d'actions partagé par tous les sous-agents d'une même demande. */
  budget: { used: number; max: number }
  subMaxSteps: number
  deadline: number
}

/** Fabrique la fonction de délégation : chaque appel exécute une vraie sous-boucle d'outils pilotée par l'agent choisi. */
export function makeDelegate(o: DelegateOptions): NonNullable<ToolContext['delegate']> {
  let n = 0
  return async (slug, task, context) => {
    const name = AGENT_NAMES[slug] ?? slug
    const fail = (erreur: string): ToolOutcome => ({ ok: false, result: { agent: slug, erreur }, summary: `Agent ${name} : ${erreur}` })
    if (!DELEGABLE_AGENTS.includes(slug)) return fail(`agent inconnu. Agents disponibles : ${DELEGABLE_AGENTS.join(', ')}`)
    if (!task.trim()) return fail('tâche vide')
    if (!(await o.isAllowed(slug))) return fail('non inclus dans l\'offre de cet espace (voir la page Abonnement). Confie la tâche à un autre agent ou traite-la toi-même.')
    const remaining = o.budget.max - o.budget.used
    if (remaining <= 0) return fail(`budget total de ${o.budget.max} actions des agents épuisé pour cette demande`)
    const timeLeft = o.deadline - Date.now()
    if (timeLeft < 15_000) return fail('durée maximale de la demande presque atteinte')

    const prefix = `a${++n}_${slug}:`
    // Permissions par agent : chaque sous-agent ne reçoit que les familles d'outils de son rôle (lib/tools/agent-permissions.ts)
    const subCtx: ToolContext = { ...o.ctx, enabled: filterToolsForAgent(slug, o.ctx.enabled), delegate: undefined, agentName: slug }
    const user = `TÂCHE CONFIÉE PAR L'ORCHESTRATEUR :\n${task}${context.trim() ? `\n\nCONTEXTE :\n${context}` : ''}`
    const result = await runToolLoop(
      { messages: [{ role: 'system', content: specialistPrompt(slug, subCtx) }, { role: 'user', content: user }], pendingCalls: [], steps: 0, startedAt: Date.now(), trace: [] },
      subCtx,
      {
        callModel: o.callModel,
        execute: o.execute,
        maxSteps: Math.min(o.subMaxSteps, remaining),
        maxMs: timeLeft,
        autoRefuseSensitive: 'Action sensible non exécutée : un sous-agent ne peut pas obtenir de confirmation. Signale-la dans ton rapport ; l\'Orchestrateur la demandera à l\'utilisateur.',
        onToolDone: o.onToolDone,
        emit: (e) => {
          if (e.type === 'tool_start' || e.type === 'tool_result') o.emit({ ...e, callId: prefix + e.callId, agent: name })
          else if (e.type === 'limit') o.emit({ type: 'limit', message: `Agent ${name} : ${e.message}` })
          // Le texte du sous-agent revient à l'Orchestrateur sous forme de rapport (pas affiché directement)
        },
      },
    )
    o.budget.used += result.state.steps
    if (result.status === 'cancelled') return fail('exécution annulée')
    const report = result.status === 'paused' ? '' : result.final
    const declared = parseReport(report)
    const statut = result.status !== 'done' ? 'limite atteinte' : declared.statut ?? 'terminé'
    return {
      ok: statut === 'terminé',
      result: { agent: slug, nom: name, statut, actions_executees: result.state.steps, actions: result.state.trace, rapport: report, ...(declared.demande ? { demande_agent: declared.demande } : {}) },
      summary: `Agent ${name} : ${result.state.steps} action(s), ${statut}${declared.demande ? ` — demande l'agent ${declared.demande.agent}` : ''}`,
    }
  }
}
