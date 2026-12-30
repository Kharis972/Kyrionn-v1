-- Import idempotent des données Supabase existantes (schéma public + auth.users)
-- vers le schéma flowpilot utilisé par l'application. Ne modifie ni ne supprime
-- aucune donnée du schéma public. Peut être relancé sans créer de doublons.
BEGIN;

-- 1. Utilisateurs : même UUID, même hash bcrypt => mêmes identifiants de connexion
INSERT INTO flowpilot."User" (id, name, email, "emailVerified", "hashedPassword", role, "createdAt", "updatedAt")
SELECT u.id::text,
       COALESCE(p.full_name, u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)),
       lower(u.email), u.email_confirmed_at, u.encrypted_password, 'user', u.created_at, now()
FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
WHERE u.email IS NOT NULL
ON CONFLICT (email) DO NOTHING;

-- 2. Espaces de travail et membres
INSERT INTO flowpilot."Workspace" (id, name, slug, "createdAt", "updatedAt")
SELECT w.id::text, w.name, w.slug, w.created_at, w.updated_at FROM public.workspaces w
ON CONFLICT DO NOTHING;

INSERT INTO flowpilot."WorkspaceMember" (id, "userId", "workspaceId", role, "createdAt")
SELECT m.id::text, m.user_id::text, m.workspace_id::text, m.role, m.created_at
FROM public.workspace_members m
JOIN flowpilot."User" u ON u.id = m.user_id::text
ON CONFLICT DO NOTHING;

-- 3. Un espace personnel pour chaque utilisateur importé qui n'en a pas
INSERT INTO flowpilot."Workspace" (id, name, slug, "createdAt", "updatedAt")
SELECT 'ws-' || u.id, 'Espace principal', 'ws-' || left(u.id, 8), now(), now()
FROM flowpilot."User" u
WHERE u.id ~ '^[0-9a-f-]{36}$'
  AND NOT EXISTS (SELECT 1 FROM flowpilot."WorkspaceMember" m WHERE m."userId" = u.id)
ON CONFLICT DO NOTHING;

INSERT INTO flowpilot."WorkspaceMember" (id, "userId", "workspaceId", role, "createdAt")
SELECT 'wm-' || u.id, u.id, 'ws-' || u.id, 'owner', now()
FROM flowpilot."User" u
WHERE EXISTS (SELECT 1 FROM flowpilot."Workspace" w WHERE w.id = 'ws-' || u.id)
  AND NOT EXISTS (SELECT 1 FROM flowpilot."WorkspaceMember" m WHERE m."userId" = u.id)
ON CONFLICT DO NOTHING;

-- 4. Les 12 agents système et le fournisseur IA par défaut, copiés depuis l'espace de référence
WITH ref AS (
  SELECT "workspaceId" AS id FROM flowpilot."Agent" WHERE slug = 'orchestrator' ORDER BY "createdAt" LIMIT 1
)
INSERT INTO flowpilot."Agent" (id, name, slug, description, "systemPrompt", capabilities, tools, icon, color, "isSystem", "workspaceId", "createdAt", "updatedAt")
SELECT 'ag-' || w.id || '-' || a.slug, a.name, a.slug, a.description, a."systemPrompt", a.capabilities, a.tools, a.icon, a.color, a."isSystem", w.id, now(), now()
FROM flowpilot."Workspace" w
CROSS JOIN ref
JOIN flowpilot."Agent" a ON a."workspaceId" = ref.id
WHERE w.id <> ref.id
ON CONFLICT (slug, "workspaceId") DO NOTHING;

WITH ref AS (
  SELECT * FROM flowpilot."AiProvider" WHERE "isPrimary" ORDER BY "createdAt" LIMIT 1
)
INSERT INTO flowpilot."AiProvider" (id, "workspaceId", name, type, "baseUrl", "apiKey", models, timeout, priority, "isPrimary", "isFallback", enabled, "maxRetries", "rateLimit", "createdAt", "updatedAt")
SELECT 'pv-' || w.id, w.id, ref.name, ref.type, ref."baseUrl", ref."apiKey", ref.models, ref.timeout, ref.priority, true, false, true, ref."maxRetries", ref."rateLimit", now(), now()
FROM flowpilot."Workspace" w CROSS JOIN ref
WHERE NOT EXISTS (SELECT 1 FROM flowpilot."AiProvider" p WHERE p."workspaceId" = w.id)
ON CONFLICT DO NOTHING;

-- 5. Conversations et messages
INSERT INTO flowpilot."Conversation" (id, title, "userId", "workspaceId", archived, "createdAt", "updatedAt")
SELECT c.id::text, c.title, c.user_id::text, c.workspace_id::text, false, c.created_at, c.updated_at
FROM public.ai_conversations c
JOIN flowpilot."User" u ON u.id = c.user_id::text
ON CONFLICT DO NOTHING;

INSERT INTO flowpilot."Message" (id, "conversationId", role, content, "tokenCount", "createdAt")
SELECT m.id::text, m.conversation_id::text, m.role, m.content, m.input_tokens + m.output_tokens, m.created_at
FROM public.ai_messages m
JOIN flowpilot."Conversation" c ON c.id = m.conversation_id::text
ON CONFLICT DO NOTHING;

-- 6. Exécutions d'agents et étapes (slugs historiques convertis vers les agents KYRIONN)
CREATE TEMP TABLE slug_map (old text PRIMARY KEY, new text) ON COMMIT DROP;
INSERT INTO slug_map VALUES ('backend-api','backend'),('supabase-data','data'),('fullstack-nextjs','fullstack'),
  ('security','security'),('ai-llm','ai-llm'),('qa-debug','qa-debug'),('orchestrator','orchestrator');

INSERT INTO flowpilot."AgentExecution" (id, "workspaceId", title, query, status, result, "agentIds", "totalTokens", "startedAt", "completedAt", "createdAt")
SELECT e.id::text, c.workspace_id::text, c.title,
       COALESCE((SELECT m.content FROM public.ai_messages m WHERE m.conversation_id = e.conversation_id AND m.role = 'user' ORDER BY m.created_at LIMIT 1), c.title),
       CASE e.status WHEN 'success' THEN 'completed' ELSE e.status END,
       CASE WHEN e.error_message IS NOT NULL THEN 'Erreur : ' || e.error_message END,
       ARRAY[COALESCE(sm.new, e.agent_id)], 0, e.started_at, e.finished_at, e.created_at
FROM public.agent_executions e
JOIN public.ai_conversations c ON c.id = e.conversation_id
JOIN flowpilot."Workspace" w ON w.id = c.workspace_id::text
LEFT JOIN slug_map sm ON sm.old = e.agent_id
ON CONFLICT DO NOTHING;

INSERT INTO flowpilot."ExecutionStep" (id, "executionId", "agentId", "order", input, output, status, "tokenCount", duration, error, "createdAt")
SELECT s.id::text, s.execution_id::text, a.id, s.position, s.input_summary, s.output_summary,
       CASE s.status WHEN 'success' THEN 'completed' ELSE s.status END, 0, COALESCE(s.duration_ms, 0)::int, s.error_message, s.created_at
FROM public.agent_execution_steps s
JOIN flowpilot."AgentExecution" e ON e.id = s.execution_id::text
JOIN slug_map sm ON sm.old = s.agent_id
JOIN flowpilot."Agent" a ON a.slug = sm.new AND a."workspaceId" = e."workspaceId"
ON CONFLICT DO NOTHING;

COMMIT;
