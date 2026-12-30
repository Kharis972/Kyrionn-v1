# KYRIONN — Base Supabase

## Choix d'architecture
- La base Supabase existante (projet `biwdmgdgixdwdkoayxvl`) contient déjà un schéma `public`
  lié à Supabase Auth (`auth.users`) avec RLS. Il n'est **ni modifié ni supprimé**.
- L'application utilise son propre schéma **`flowpilot`** dans la même base, géré par Prisma
  (`DATABASE_URL=...?schema=flowpilot`). Aucun conflit de noms avec `public`.
- Connexion via le **Session pooler** (port 5432, compatible Prisma), `sslmode=require`,
  `connection_limit=5` pour respecter la taille du pool Supabase.
- Sécurité : le schéma `flowpilot` n'est pas exposé à l'API REST Supabase ; les rôles
  `anon` et `authenticated` n'y ont aucun droit et RLS est activé sur toutes les tables
  (aucune politique = tout refusé). Seul le serveur de l'application (rôle propriétaire) y accède,
  avec l'isolation par espace de travail appliquée dans chaque route API.

## Données importées (`import_existing.sql`, idempotent)
- `auth.users` → `User` : même UUID et même hash bcrypt, donc **mêmes e-mail/mot de passe**.
- `workspaces`, `workspace_members` → `Workspace`, `WorkspaceMember` (+ un espace personnel
  pour tout utilisateur qui n'en avait pas).
- `ai_conversations`, `ai_messages` → `Conversation`, `Message`.
- `agent_executions`, `agent_execution_steps` → `AgentExecution`, `ExecutionStep`
  (slugs : `backend-api`→`backend`, `supabase-data`→`data`, `fullstack-nextjs`→`fullstack`).
- Les 12 agents système et le fournisseur IA par défaut sont créés pour chaque espace.
- Non importés (vides au moment de la migration) : `automations`, `automation_runs`,
  `subscriptions`, `usage_events`, `profiles`.

## Procédure (réexécutable)
```bash
DATABASE_URL="<URL_SUPABASE>?schema=flowpilot&sslmode=require&connection_limit=5" yarn prisma db push
DATABASE_URL="..." yarn tsx scripts/seed.ts
psql "<URL_SUPABASE>" -f db/supabase/import_existing.sql
psql "<URL_SUPABASE>" -f db/supabase/secure_flowpilot_schema.sql
DATABASE_URL="..." yarn tsx scripts/check-db.ts   # vérification lecture seule
```

## Sauvegarde / restauration
- Sauvegarde : `pg_dump "<URL_SUPABASE>" -n flowpilot -Fc -f flowpilot.dump`
  (ou sauvegardes automatiques Supabase, *Database → Backups*).
- Restauration : `pg_restore -d "<URL_SUPABASE>" --clean -n flowpilot flowpilot.dump`.

## Limites connues
- Les nouvelles inscriptions passent par l'authentification de l'application (pas par
  Supabase Auth) : un compte créé dans KYRIONN n'apparaît pas dans `auth.users`.
- Le mot de passe de la base n'est jamais stocké dans le code : uniquement dans `.env`.
