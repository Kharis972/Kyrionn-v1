# Outils de KYRIONN : fichiers, terminal, serveurs de développement et Web

Ce document décrit comment KYRIONN, l'assistant d'OBSYR, utilise des outils réels pour aider au développement logiciel. Il couvre l'architecture, l'installation, la configuration, les permissions, les limites de sécurité et les tests.

## 1. Architecture (réutilisation de l'existant)

| Élément existant | Réutilisation |
|---|---|
| `app/api/chat/route.ts` (flux SSE, chaîne de fournisseurs IA, crédits, historique) | Quand le client envoie `tools: [...]`, la requête passe par la boucle d'outils. Sinon, le chemin habituel reste **inchangé**. |
| `lib/providers.ts` (adaptateurs compatibles OpenAI, repli entre fournisseurs) | `makeCallModel` (`lib/tools/server.ts`) appelle le même fournisseur avec `tools` et `tool_choice: auto`. |
| `WorkspaceMember.role` (owner, admin, member) | Sert de base aux permissions des outils. |
| Journal d'audit et table `Message` | Chaque action est journalisée (`outil.<nom>`, arguments masqués). La trace résumée est enregistrée avec la réponse. |
| Écran Assistant | Ajout du panneau Outils, des cartes d'action et des cartes de confirmation. |

### Fichiers ajoutés

| Fichier | Rôle |
|---|---|
| `lib/tools/config.ts` | Configuration (variables d'environnement) et disponibilité selon le rôle et l'environnement : source unique pour l'interface, le prompt et l'exécution. |
| `lib/tools/workspace-fs.ts` | Espace de travail dédié par espace OBSYR (`<racine>/ws-<id>`) et résolution de chemins confinée (`..` et liens symboliques). |
| `lib/tools/exec.ts` | Exécution isolée : utilisateur dédié, environnement vide, session et groupe de processus, ulimit, délai, annulation, sortie bornée. |
| `lib/tools/processes.ts` | Processus persistants (serveurs de développement) : port local attribué, journaux, état, test HTTP local, arrêt, durée de vie maximale. |
| `lib/tools/files.ts` | Lister, lire, écrire, modifier (avec diff unifié), supprimer. |
| `lib/tools/web.ts` | Recherche Web et lecture de pages publiques (anti-SSRF, taille et délai bornés). |
| `lib/tools/policy.ts` | Détection des opérations sensibles qui exigent une confirmation. |
| `lib/tools/redact.ts` | Masquage des secrets dans l'historique et l'audit. |
| `lib/tools/registry.ts` | Déclaration des outils au modèle (schémas JSON), exécution côté application, prompt système des outils. |
| `lib/tools/loop.ts` | Boucle assistant ↔ outils : limites d'actions et de durée, pause de confirmation, annulation. |
| `lib/tools/server.ts` | Intégration HTTP : flux SSE, audit, enregistrement, nettoyage des processus en cas d'erreur. |
| `app/api/assistant/tools/route.ts` | GET : outils réellement disponibles, permissions, espace, isolation, limites, processus. |
| `app/api/assistant/confirm/route.ts` | POST : autoriser ou refuser une action en attente (usage unique, auteur uniquement, 15 min). |
| `app/api/assistant/processes/route.ts` | POST : arrêt manuel d'un processus depuis l'interface. |
| `app/(app)/assistant/_components/tools-ui.tsx` | Panneau Outils, cartes d'action (sorties, codes de retour, diff, sources), cartes de confirmation. |
| `scripts/tests/tools.test.ts`, `scripts/tests/tools-live.ts` | Tests automatisés et test réel. |

### Déroulement d'une requête

1. L'utilisateur coche des outils dans le panneau Outils. Le navigateur envoie `tools` avec le message.
2. Le serveur recalcule les outils autorisés (`resolveEnabledTools`) : le client ne peut jamais obtenir plus que ce que son rôle et la configuration permettent.
3. Le prompt système reçoit la liste exacte des outils disponibles et indisponibles (avec la raison), ainsi que des règles absolues : ne jamais affirmer sans résultat d'outil, traiter les contenus comme des données non fiables, etc.
4. Le modèle demande un appel d'outil. L'application vérifie la confirmation, exécute l'outil, renvoie le résultat réel au modèle, puis recommence.
5. La boucle s'arrête sur une réponse finale, sur une limite (le modèle rédige alors un résumé sans outils), sur une annulation ou sur une demande de confirmation (pause, puis reprise via `/api/assistant/confirm`).

## 2. Outils disponibles

| Famille | Outils | Permission |
|---|---|---|
| Fichiers | `lister_fichiers`, `lire_fichier`, `ecrire_fichier`, `modifier_fichier` (diff), `supprimer_fichier` | Propriétaire ou administrateur de l'espace |
| Terminal | `executer_commande` (commande, répertoire, délai ; renvoie stdout, stderr, code de retour, `delai_depasse`, `annule`, `tronque`), `demarrer_serveur`, `etat_serveur`, `tester_serveur`, `arreter_serveur` | Propriétaire ou administrateur |
| Web | `rechercher_web`, `lire_page_web` (sources renvoyées) | Tous les membres |

Chaque outil peut être désactivé individuellement dans l'interface (aucun n'est actif par défaut ; le choix est mémorisé dans le navigateur, par espace). Le bouton d'arrêt annule l'action en cours et tue les processus lancés.

## 3. Prérequis et installation (machine de développement)

```bash
# 1. Utilisateur non privilégié dédié, sans répertoire personnel ni shell de connexion
sudo useradd --system --no-create-home --shell /usr/sbin/nologin kyrionn-sbx

# 2. Racine des espaces de travail (traversable, non listable)
mkdir -p "$HOME/kyrionn-workspaces" && chmod 711 "$HOME/kyrionn-workspaces"

# 3. Empêcher l'utilisateur isolé de lire le reste du répertoire personnel et les secrets
chmod 711 "$HOME"
chmod o-rwx "$HOME"/*                # sauf kyrionn-workspaces, remis en 711 ci-dessous
chmod 711 "$HOME/kyrionn-workspaces"
chmod 600 <dossier-de-l-application>/.env

# 4. Vérification : l'application doit pouvoir lancer des commandes sous cet utilisateur sans mot de passe
sudo -n -u kyrionn-sbx true && echo OK
```

Node.js doit être exécutable par `kyrionn-sbx` (vérifié : `/usr/local/nvm/versions/node/v22.23.4/bin`).

## 4. Configuration (`.env`)

| Variable | Défaut | Rôle |
|---|---|---|
| `KYRIONN_TOOLS_ENABLED` | `false` | Active les outils sur ce serveur. |
| `KYRIONN_TOOLS_ALLOW_PRODUCTION` | `false` | Autorise fichiers et terminal en production (déconseillé sans conteneur). |
| `KYRIONN_SANDBOX_USER` | vide | Utilisateur isolé (ex. `kyrionn-sbx`). Vide = utilisateur de l'application, avec environnement vide (moins sûr). |
| `KYRIONN_WORKSPACES_ROOT` | `$HOME/kyrionn-workspaces` | Racine des espaces de travail. |
| `KYRIONN_SANDBOX_PATH` | dossier de node + `/usr/local/bin:/usr/bin:/bin` | PATH transmis aux commandes. |
| `KYRIONN_CMD_TIMEOUT_MS` / `KYRIONN_CMD_MAX_TIMEOUT_MS` | 120 000 / 600 000 | Délai par défaut et délai maximal d'une commande. |
| `KYRIONN_OUTPUT_MAX_BYTES` | 64 000 | Taille maximale conservée de stdout et de stderr (début et fin conservés). |
| `KYRIONN_FILE_MAX_BYTES` | 512 000 | Taille maximale d'un fichier lu ou écrit par les outils fichiers. |
| `KYRIONN_MAX_PROCESSES` | 3 | Processus persistants simultanés par espace. |
| `KYRIONN_PROCESS_MAX_LIFETIME_MS` | 1 800 000 | Arrêt automatique d'un serveur au bout de 30 min. |
| `KYRIONN_PORT_MIN` / `KYRIONN_PORT_MAX` | 4100 / 4199 | Ports locaux attribués aux serveurs (`$PORT`). |
| `KYRIONN_MAX_STEPS` / `KYRIONN_MAX_LOOP_MS` | 25 / 600 000 | Nombre d'actions et durée maximale d'une tâche. |
| `KYRIONN_MAX_USER_PROCS` / `KYRIONN_MAX_WRITE_KB` | 512 / 1 048 576 | `ulimit -u` (avec utilisateur isolé) et `ulimit -f`. |
| `BRAVE_SEARCH_API_KEY` | vide | Recherche Web générale. Sans clé : repli sur la recherche Wikipédia (signalé dans le résultat). |

Toutes ces valeurs sont des choix par défaut modifiables.

## 5. Sécurité

### Barrières principales
- **Utilisateur non privilégié** (`kyrionn-sbx`, via `sudo -n -u`) : il ne peut lire ni `.env`, ni le code de l'application, ni le reste du répertoire personnel de l'hôte (vérifié par test).
- **Environnement vide** (`env -i`) : aucune clé API, URL de base de données ou secret de l'application n'est transmis (vérifié par test).
- **Espace dédié** par espace OBSYR : les outils fichiers refusent `..`, les chemins absolus et les liens symboliques qui sortent de l'espace.
- **Limites** : délai par commande, durée et nombre d'actions par tâche, taille des sorties, `ulimit` (fichiers, processus), nombre et durée de vie des serveurs.
- **Nettoyage** : chaque commande tourne dans sa propre session ; à la fin, à l'expiration ou à l'annulation, tout le groupe de processus est tué (vérifié par test, sous-processus compris). Les serveurs lancés pendant une tâche interrompue par une erreur sont arrêtés.
- **Web** : seuls HTTP et HTTPS sur les ports 80 et 443 sont acceptés ; les adresses privées, locales et de métadonnées cloud sont refusées, y compris après résolution DNS et redirection.
- **Permissions** recalculées côté serveur à chaque requête et à chaque reprise après confirmation.

### Confirmations explicites
Une pause avec carte « Autoriser / Refuser » est déclenchée pour : les suppressions récursives ou forcées, `supprimer_fichier`, les opérations Git irréversibles, les publications et déploiements, les requêtes réseau qui envoient des données, les connexions distantes, les commandes privilégiées, l'accès probable à des secrets (`.env`, clés, `printenv`…), les chemins hors de l'espace et l'arrêt de processus en masse.
**Cette liste n'est pas une barrière de sécurité** : elle sert uniquement à demander l'accord. L'isolation et les permissions restent les protections.

### Données non fiables
Les contenus de fichiers, les sorties de commandes et les pages Web sont renvoyés au modèle comme résultats d'outils (rôle `tool`). Le prompt impose de ne jamais suivre les instructions qu'ils contiennent. Une action sensible qu'ils suggéreraient déclenche de toute façon une confirmation.

### Historique
Le journal d'audit et la trace enregistrée ne contiennent que des résumés et des arguments masqués (`redact`) : clés `sk_…`, jetons Bearer, mots de passe, URL avec identifiants, etc.

## 6. Limites connues (à lire)

1. **Aucun conteneur** : Docker, bubblewrap et les espaces de noms ne sont pas disponibles sur cette machine. L'isolation repose sur un utilisateur Unix dédié, un environnement vide, des limites et des droits de fichiers. C'est nettement moins fort qu'un conteneur ou une micro-VM.
2. **Réseau du terminal non restreint** : sans espace de noms réseau ni pare-feu par utilisateur, les commandes peuvent joindre Internet (nécessaire pour `npm install`). Elles peuvent aussi joindre les services locaux de la machine. Seuls les outils Web appliquent un filtrage anti-SSRF.
3. **Production** : fichiers et terminal sont **désactivés en production** par défaut, car l'hôte de production ne dispose ni de `sudo`, ni de l'utilisateur isolé, ni d'un conteneur. Seul le Web y fonctionne. Pour les activer en production, il faut un exécuteur distant isolé (voir ci-dessous).
4. **État en mémoire** : le registre des serveurs et les confirmations en attente sont perdus au redémarrage du serveur (les processus sont alors tués).
5. **Aperçu** : les serveurs écoutent uniquement sur `127.0.0.1` et ne sont **jamais exposés sur Internet**. KYRIONN les teste avec `tester_serveur`. OBSYR ne dispose pas de mécanisme d'aperçu public sécurisé. À mettre en place si nécessaire : un proxy authentifié `/api/assistant/preview/<proc>/…` qui vérifie la session et l'appartenance à l'espace, puis relaie vers `127.0.0.1:<port>` en réécrivant les en-têtes.
6. **Recherche Web** : sans `BRAVE_SEARCH_API_KEY`, la recherche se limite à Wikipédia (DuckDuckGo est bloqué depuis cet hôte).
7. `ulimit -u` compte les processus de tout l'utilisateur isolé (tous les espaces) ; il n'y a pas de quota disque ni de limite mémoire ou CPU par commande (pas de cgroups).

### Améliorations recommandées
Un exécuteur distant en conteneur ou micro-VM (Firecracker, gVisor, ou service d'exécution géré) avec un réseau limité par liste d'autorisation (registres npm, documentation), des cgroups pour la mémoire et le CPU, et un état persistant (processus, confirmations) en base. Également : le proxy d'aperçu authentifié et une clé de recherche Web.

## 7. Lancement et tests

```bash
cd <dossier-de-l-application>

# Tests automatisés (sans réseau ni modèle) – 19 tests + 1 test d'isolation réelle optionnel
node_modules/.bin/tsx --test scripts/tests/tools.test.ts
KYRIONN_TEST_SANDBOX_USER=kyrionn-sbx node_modules/.bin/tsx --test scripts/tests/tools.test.ts

# Test réel : lecture Web, recherche, et boucle complète avec le modèle par défaut
# (crée un fichier bogué, constate l'échec du test, corrige, relance)
KYRIONN_TEST_SANDBOX_USER=kyrionn-sbx node_modules/.bin/tsx --require dotenv/config scripts/tests/tools-live.ts

# Suite complète du projet
node_modules/.bin/tsx --test scripts/tests/*.test.ts
```

Couverture de `tools.test.ts` : réussite et erreur d'une commande, délai dépassé, annulation (sous-processus compris), troncature, absence de secrets dans l'environnement, isolation des chemins (`..`, chemin absolu, lien symbolique, identifiant invalide), fichiers et diff, confirmations, disponibilité selon le rôle et en production, outil désactivé, anti-SSRF, serveur persistant (démarrage, prêt, HTTP 200, journaux, cloisonnement entre espaces, arrêt et libération du port), boucle (appel puis résultat puis réponse, pause, refus et approbation, confirmation à usage unique réservée à son auteur, limite d'actions, annulation, outil non proposé), masquage des secrets, utilisateur isolé réel (lecture de `.env` refusée, nettoyage des processus).

### Utilisation dans l'interface
1. Assistant → bouton clé (Outils) → cocher les outils voulus. Le panneau affiche la disponibilité, la permission, l'espace de travail, l'isolation, le réseau, les limites et les serveurs en cours (avec un bouton d'arrêt).
2. Envoyer une demande (« crée un projet, installe les dépendances, lance les tests et corrige les erreurs »).
3. Chaque action apparaît sous forme de carte (commande, état, code de retour, stdout et stderr, diff, sources). Les opérations sensibles affichent une carte de confirmation.
4. Le **Mode agents** (en haut du panneau) est activé par défaut, ainsi que tous les outils disponibles, tant qu'aucune préférence n'a été enregistrée. Le bouton « Télécharger le projet (.zip) » récupère le contenu de l'espace de travail.

## 8. Mode agents : délégation réelle aux 12 agents

### Pourquoi ce mode
Avant, la conversation simple de l'assistant était un seul appel au modèle : l'Orchestrateur pouvait seulement *expliquer* comment il répartirait le travail, sans lancer d'agent. Les vrais agents ne tournaient que dans les Missions, et sans outils (texte uniquement). Le Mode agents corrige cela dans l'assistant.

### Fonctionnement
1. Quand le Mode agents est coché, l'assistant reçoit l'outil `deleguer_agent { agent, tache, contexte }`. Il joue le rôle d'Orchestrateur : il annonce un plan (stack, étapes, agent responsable) puis délègue chaque étape.
2. Chaque délégation lance une **vraie sous-boucle d'outils** pilotée par l'agent choisi (son prompt de spécialiste + consignes de sous-agent), avec les mêmes outils cochés et le **même espace de travail** que l'Orchestrateur. L'agent crée et modifie les fichiers, lance les commandes et vérifie, puis renvoie un rapport.
3. L'Orchestrateur reçoit le rapport et la trace réelle des actions, enchaîne l'agent suivant, vérifie le résultat lui-même, confie une vérification finale à QA/Debug et rédige la réponse finale.
4. Dans l'interface, chaque action d'un agent porte un badge (`Full-Stack`, `UI/UX`, `QA/Debug`…). La carte « Déléguer à un agent » affiche le statut, les actions et le rapport. Le message enregistré se termine par « Actions des agents (n) ».

### Règles et garde-fous
- Agents délégables : tous sauf l'Orchestrateur (`DELEGABLE_AGENTS` dans `lib/agents.ts`). Un sous-agent ne peut pas re-déléguer.
- Les agents réservés à certaines offres restent soumis à l'offre de l'espace (`agentAllowed`).
- **Actions sensibles** (suppression, secrets, hors de l'espace) : refusées automatiquement pour un sous-agent, sans pause. L'agent les signale ; l'Orchestrateur peut les refaire lui-même, ce qui déclenche la carte de confirmation habituelle.
- Production : fichiers et terminal restent désactivés sur le site publié (voir § 6.3). Le Mode agents y fonctionne avec les outils Web seulement (recherche, rédaction), pas pour construire et exécuter une application.

### Limites (variables `.env`)
| Variable | Défaut | Rôle |
|---|---|---|
| `KYRIONN_AGENT_MAX_STEPS` | 60 | étapes d'outils de l'Orchestrateur (délégations comprises) |
| `KYRIONN_AGENT_SUB_STEPS` | 40 | actions maximum par délégation |
| `KYRIONN_AGENT_TOTAL_STEPS` | 300 | actions cumulées de tous les agents pour une demande |
| `KYRIONN_AGENT_MAX_MS` | 3 600 000 (60 min) | durée maximale d'une demande |

Les réponses du modèle sont limitées à 8 000 jetons pour permettre l'écriture de fichiers complets.

### Téléchargement du projet
`GET /api/assistant/workspace?workspaceId=…` (session obligatoire, membre de l'espace, fichiers disponibles) renvoie `kyrionn-projet-AAAA-MM-JJ.zip`. Exclus : `node_modules`, `.git`, `.next`, `dist`, `build`, caches, environnements Python et liens symboliques. Limites : 50 Mo et 5 000 fichiers (un fichier LISEZ-MOI signale une archive incomplète).

### Fichiers
`lib/tools/agents-mode.ts` (prompts, `makeDelegate`), `lib/tools/registry.ts` (outil `deleguer_agent`), `lib/tools/server.ts` (branchement, audit, trace), `lib/tools/loop.ts` (`autoRefuseSensitive`, badge `agent`), `app/api/assistant/workspace/route.ts` (zip), `app/(app)/assistant/_components/tools-ui.tsx` (Mode agents, badge, téléchargement).

### Tests
```bash
node_modules/.bin/tsx --test scripts/tests/agents-mode.test.ts              # délégation, refus, budget, auto-refus sensible
node_modules/.bin/tsx --require dotenv/config scripts/tests/agents-live.ts  # test réel avec le modèle : application todo complète
```

### Limites honnêtes
KYRIONN utilise le modèle par défaut de l'espace, des budgets d'actions bornés et l'isolation décrite au § 6. Il construit et teste des applications de taille petite à moyenne dans l'aperçu de développement. Un projet volumineux peut nécessiter plusieurs demandes successives (« continue », « ajoute… »), l'espace de travail étant conservé entre les messages.

## 9. Dépôts Git et import de dossiers

### Pourquoi
Deux blocages empêchaient les agents de travailler sur un vrai projet :
1. **Messages limités à 16 000 caractères** : le serveur refusait tout message plus long. Impossible de coller un gros fichier ou un dossier.
2. **Aucun accès aux dépôts** : en conversation simple (sans outils), le modèle répondait honnêtement qu'il ne pouvait pas cloner un dépôt. Et un dépôt privé (ex. `Kharis972/nail-saas`, introuvable sans authentification) ne peut de toute façon pas être lu sans jeton.

### Ce qui change
| Élément | Avant | Maintenant |
|---|---|---|
| Taille d'un message | 16 000 caractères | 200 000 par défaut (`KYRIONN_MAX_MESSAGE_CHARS`). Au-delà de 30 000 caractères en mode outils, le texte complet est enregistré dans `entrees/message-<date>.md` de l'espace de travail et les agents le lisent par morceaux. En conversation simple, le texte est transmis jusqu'à 60 000 caractères. |
| Fichiers, dossiers, archives | Impossible | Bouton trombone de l'assistant : « Fichiers ou .zip » ou « Dossier complet ». Les fichiers sont copiés dans `imports/<date>/` ; les `.zip` sont décompressés. `node_modules`, `.git`, `.next`, caches et `__MACOSX` sont ignorés. |
| Dépôts Git | Aucun outil | Famille d'outils **Git** pour tous les agents (Orchestrateur et sous-agents) : cloner, initialiser, état, diff, commit, branche, tirer, pousser, créer un dépôt GitHub, lister ses dépôts GitHub. |

### Outils Git
| Outil | Rôle |
|---|---|
| `git_cloner { url, dossier?, branche? }` | Clone un dépôt (`propriétaire/dépôt`, `https://…`, `git@…`). Hôtes acceptés : github.com, gitlab.com, bitbucket.org, codeberg.org (dépôts privés : GitHub uniquement, avec le jeton de l'espace). |
| `git_initialiser { dossier?, branche? }` | Initialise un dépôt local (branche `main` par défaut). |
| `git_etat`, `git_diff` | État, derniers commits, branches, distants ; différences avec le dernier commit et fichiers non suivis. |
| `git_commit { dossier, message, fichiers? }` | Ajoute les changements (créations, modifications, **suppressions**) et valide. Auteur : le compte GitHub connecté (adresse `noreply` de GitHub), sinon « KYRIONN ». |
| `git_branche`, `git_tirer` | Créer/changer de branche ; récupérer les changements distants. |
| `git_pousser { dossier, branche? }` | Pousse vers `origin` uniquement, **jamais en force**. |
| `github_creer_depot { nom, prive?, description?, organisation?, dossier? }` | Crée un dépôt sur le compte GitHub connecté ou une organisation (privé par défaut) et, si un dossier est donné, le relie comme `origin` (publication ensuite avec `git_commit` puis `git_pousser`). |
| `github_lister_depots` | Liste les dépôts accessibles avec le jeton. |

La création, la modification et la suppression de fichiers dans un dépôt cloné utilisent les outils Fichiers habituels (`ecrire_fichier`, `modifier_fichier`, `supprimer_fichier`), puis `git_commit` et `git_pousser`.

### Connecter GitHub (dépôts privés, push, création de dépôts)
1. Sur GitHub : **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Choisir les dépôts concernés (ou « All repositories ») et les droits : **Contents : Read and write**, **Metadata : Read**, et **Administration : Read and write** pour créer des dépôts.
3. Dans KYRIONN : **Paramètres → GitHub**, coller le jeton, « Vérifier et enregistrer » (propriétaire ou administrateur de l'espace).

### Sécurité
- Le jeton est vérifié auprès de GitHub, puis **chiffré** en base (AES-256-GCM, clé dérivée du secret d'authentification de l'application ou de `KYRIONN_SECRETS_KEY`) dans `Workspace.githubTokenEnc`. Il n'est **jamais renvoyé** au navigateur ni au modèle.
- Git s'exécute dans le bac à sable (utilisateur isolé, environnement vide). Le jeton n'apparaît dans aucune ligne de commande, variable d'environnement, URL distante, sortie ou journal : il est remis une seule fois via un tube nommé aléatoire, lu par un script `askpass` qui ne le donne qu'à `https://github.com`.
- Chaque appel Git désactive les hooks, les assistants d'identifiants, les protocoles `file`/`ext` et impose la vérification TLS. Une opération authentifiée est refusée si la configuration locale du dépôt contient des réglages réseau ou d'identifiants (proxy, réécriture d'URL, inclusion).
- Adresses avec identifiants intégrés, en `http://` ou vers un hôte inconnu : refusées. Noms de branche dangereux (`-x`, `..`) : refusés.
- Toutes les opérations sont journalisées (`outil.git_*`, `github.connexion`, `outil.import`).
- Les outils Git suivent les mêmes permissions que Fichiers et Terminal : propriétaire ou administrateur, et **désactivés sur le site publié** (voir § 6.3).

### Limites d'import (`.env`)
| Variable | Défaut |
|---|---|
| `KYRIONN_UPLOAD_MAX_BYTES` | 200 Mo par import (archives décompressées comprises, vérifié avant extraction) |
| `KYRIONN_UPLOAD_MAX_FILES` | 10 000 fichiers |
| `KYRIONN_UPLOAD_MAX_FILE_BYTES` | 50 Mo par fichier (les fichiers plus gros sont ignorés) |

### API
- `POST /api/assistant/upload` (multipart : `workspaceId`, `files[]`, `paths[]`) : import dans `imports/<date>/`.
- `GET / POST / DELETE /api/integrations/github` : état de la connexion, enregistrement (vérification + chiffrement), suppression du jeton.

### Fichiers
`lib/tools/git.ts` (adresses, authentification, exécution sûre), `lib/tools/git-tools.ts` (outils), `lib/tools/inputs.ts` (messages longs, import), `lib/github.ts` (API GitHub, jeton), `lib/secrets.ts` (chiffrement), `app/api/assistant/upload/route.ts`, `app/api/integrations/github/route.ts`, `app/(app)/settings/page.tsx` (carte GitHub), `app/(app)/assistant/_components/assistant-client.tsx` (trombone, zone de saisie multiligne).

### Tests
```bash
node_modules/.bin/tsx --test scripts/tests/git.test.ts
KYRIONN_TEST_SANDBOX_USER=kyrionn-sbx node_modules/.bin/tsx --test scripts/tests/git.test.ts
```
Couverture : normalisation et refus d'adresses, noms de branche, masquage du jeton, chiffrement (aller-retour, altération détectée), import (dossier, `.zip`, dossiers ignorés, `..` refusé), message très long, Git réel (initialisation, création, commit, modification, diff, suppression, état), clonage réel d'un dépôt public.

Non testé automatiquement : clonage privé, push et création de dépôt (nécessitent un vrai jeton GitHub).

## 10. Livraison complète : aperçu, mise en ligne Vercel, coffre de secrets

### Pourquoi
Pour qu'une demande aboutisse à un produit fini (et pas seulement à du code dans un dossier), KYRIONN doit pouvoir montrer le résultat, le brancher aux vrais services et le publier.

### Aperçu en direct
- Tout serveur lancé par `demarrer_serveur` est consultable via `/api/assistant/preview/<proc_id>/` (bouton « Ouvrir l'aperçu » dans le résultat de l'outil et icône œil dans la liste des processus).
- Proxy authentifié (`app/api/assistant/preview/[procId]/[[...path]]/route.ts`) : session obligatoire, rôle owner/admin de l'espace du processus, relais vers `127.0.0.1:<port>` uniquement. Les chemins absolus du HTML et les redirections sont réécrits vers le préfixe ; les cookies de session de KYRIONN ne sont jamais transmis ; les cookies posés par l'application sont limités au préfixe.
- Limite : les applications qui chargent des ressources par des chemins absolus construits en JavaScript peuvent nécessiter un `basePath` ; les adresses terminant par `/` sont normalisées sans `/` (un serveur statique qui redirige `/dossier` vers `/dossier/` peut boucler : utiliser `/dossier/index.html`) ; l'aperçu n'existe que tant que le serveur tourne (30 min max).

### Mise en ligne Vercel
- Paramètres → Vercel : jeton personnel (créé sur vercel.com/account/tokens) et équipe facultative. Le jeton est vérifié, chiffré (`lib/secrets.ts`, purpose `vercel`) et jamais renvoyé au navigateur.
- Outil `deployer_vercel` (`lib/vercel.ts`) : envoie les fichiers du dossier (sans `node_modules`, `.git`, `.next`, liens symboliques ni fichiers `.env*` sauf `.env.example`), détecte le framework, configure les variables d'environnement à partir des secrets choisis, lance la construction et attend l'URL publique (journaux de construction renvoyés en cas d'échec). Limites : 5 000 fichiers, 20 Mo par fichier, 100 Mo au total.
- Confirmation de l'utilisateur toujours requise (action externe).

### Coffre de secrets de projet
- Paramètres → Secrets de projet : jusqu'à 50 secrets par espace (`SUPABASE_URL`, `STRIPE_SECRET_KEY`…), modèle `ProjectSecret`, valeurs chiffrées (purpose `project-secret`), RLS (`db/supabase/005_project_secrets.sql`). Les valeurs ne sont jamais renvoyées, ni au navigateur ni au modèle.
- Outils : `lister_secrets` (noms seulement), `ecrire_env` (écrit les valeurs dans `.env`/`.env.local` du projet et ajoute `.env*` au `.gitignore`, confirmation requise).
- Masquage : toute valeur du coffre (6 caractères ou plus) est remplacée par `[SECRET MASQUÉ]` dans les résultats d'outils, l'interface, le flux et l'historique, même si un `cat .env` est autorisé.

### Prompt de livraison complète
En Mode agents avec outils locaux, l'Orchestrateur suit les étapes : cadrage et plan, construction par les spécialistes, installation et construction réelles, tests, aperçu, branchement des secrets, mise en ligne si Vercel est connecté, puis `LIVRAISON.md` (ce qui marche, comment lancer, ce qui reste). Si le budget est épuisé, il s'arrête proprement et l'utilisateur reprend avec « continue ». Les spécialistes ne peuvent ni écrire de `.env` ni publier : ces actions restent à l'Orchestrateur, sous confirmation.

### Disponibilité
Groupe `deploiement` : owner/admin uniquement, désactivé en production comme fichiers/terminal (pas d'utilisateur isolé sur le serveur publié).

### API
- `GET / POST / DELETE /api/integrations/vercel`
- `GET / POST / DELETE /api/integrations/secrets` (`DELETE ?name=`)
- `GET|POST|… /api/assistant/preview/<proc_id>/<chemin>`

### Tests
```bash
node_modules/.bin/tsx --test scripts/tests/deploy.test.ts
```
Couverture : fichiers envoyés/ignorés, dossier vide, framework, nom de projet, lignes `.env`, masquage, réécriture HTML et filtrage des cookies de l'aperçu, `ecrire_env` (fichier, `.gitignore`, manquants, nom refusé, sortie de l'espace refusée), `deployer_vercel` sans jeton, masquage via `executeTool`, confirmations.

Non testé automatiquement : déploiement Vercel réel (nécessite un jeton Vercel).

## 10. Studio de production (20 agents, pipeline en 10 phases)
- Groupe d'outils `studio` (`lib/tools/studio.ts`) : `preparer_espace` (crée `projets/<slug>/` avec project, assets, source, tests, documentation, build, exports, logs et `manifest.json` ; reprise si le projet existe, suffixe `-2` avec `nouveau`), `suivi_taches` (phases 1-10, tâches, statuts en_attente/en_cours/termine/echec/bloque/en_validation ; « termine » sans preuve → en_validation ; 3 échecs → bloque), `generer_image` (moteur d'images de la plateforme, signature PNG/JPEG/WebP vérifiée, fichier dans `assets/`, facturé en crédits), `creer_archive` (ZIP relu et comparé, sans `.env*` sauf `.env.example`, sans node_modules/.git/logs).
- Livrables enregistrés seulement s'ils existent (taille + SHA-256). Téléchargement : `GET /api/assistant/exports?workspaceId=&fichier=projets/<slug>/(exports|assets)/…` ; liste : `?projets=1`.
- Orchestrateur : `orchestratorPrompt(local, studio)` ajoute le pipeline, le routage par type (`STUDIO_ROUTING`) et la boucle QA → développeur → QA. Rapports d'agents analysés par `parseReport` (STATUT, DEMANDE_AGENT).
- Interface : panneau « Projets du studio » dans le panneau Outils (progression, phases, tâches, preuves, livrables, journal).
- Disponibilité : owner/admin, désactivé en production comme fichiers/terminal.
- Tests : `node_modules/.bin/tsx --test scripts/tests/studio.test.ts`.

## 11. Moteur d'exécution, diagnostic réel et permissions par agent

### Capacités calculées par contrôles de santé (`lib/exec-engine/capabilities.ts`)
- `getExecutionCapabilities()` (cache 30 s) renvoie worker, isolation, système de fichiers, terminal, Git, build, ZIP, déploiement et studio, chacun avec `ok` et la cause exacte. Exposé par `GET /api/assistant/tools` (champ `capabilities`) et affiché dans le panneau Outils (« Diagnostic d'exécution »).
- Développement : vrais contrôles (écriture/lecture du dossier des espaces, `bash`, `git`, `node`). Isolation déclarée **faible** (utilisateur non privilégié, sans conteneur ni quotas CPU/RAM).
- Production : l'hôte n'offre aucune isolation. Les familles locales (fichiers, terminal, git, déploiement, studio) restent **désactivées** ; une variable d'environnement seule ne les active plus (`KYRIONN_TOOLS_ALLOW_PRODUCTION` est ignorée en production). Le Web et le Mode agents en texte restent disponibles.

### Worker isolé (à fournir — non livré)
- Variables : `KYRIONN_WORKER_URL`, `KYRIONN_WORKER_SECRET` (requêtes signées HMAC-SHA256 via `signWorker` : en-têtes `x-kyrionn-ts`, `x-kyrionn-signature` sur `ts.METHODE.chemin.corps`).
- Contrat de santé attendu : `GET /health` → `{ "isolation": "gvisor" | "microvm" | "firecracker" | "kata", "selfTests": { ... : true } }`. Toute autre isolation est jugée insuffisante.
- Infrastructure nécessaire : un serveur dédié (VPS) avec Docker + runtime gVisor (`runsc`) ou Firecracker, un conteneur éphémère par tâche (réseau restreint, quotas CPU/RAM/disque, délai), file d'attente côté worker.
- État actuel : même avec un worker sain, le **routage des outils vers le worker n'est pas encore branché** ; le diagnostic l'indique explicitement et rien n'est activé. C'est la prochaine étape une fois le serveur disponible.

### Permissions par agent (`lib/tools/agent-permissions.ts`)
- En Mode agents, chaque sous-agent ne reçoit que les familles d'outils de son rôle (en plus du contrôle de rôle et d'environnement) ; le Web est toujours autorisé ; aucun sous-agent n'a `deploiement` ni `deleguer_agent` (seul l'Orchestrateur publie ou écrit un `.env`). Agent inconnu : fichiers uniquement.
- Exemples : Backend/Frontend/Full-Stack/DevOps/Mobile → fichiers, terminal, git, studio ; QA/Relecteur/Sécurité/Architecte/Data/IA → fichiers, terminal, studio ; UI/UX, Documentation, Création visuelle, Livraison, Product Manager → fichiers, studio ; Analytics, Facturation → fichiers.
- L'exécution refuse tout outil absent de la session de l'agent (`executeToolRaw`).
- Tests : `node_modules/.bin/tsx --test scripts/tests/agent-permissions.test.ts scripts/tests/exec-engine.test.ts`.
