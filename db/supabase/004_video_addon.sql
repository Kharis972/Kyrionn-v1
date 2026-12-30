-- KYRIONN : option Vidéo IA. Schéma flowpilot uniquement (le schéma public n'est jamais modifié).
-- Les colonnes/tables sont créées par Prisma ; ce script verrouille l'accès direct via l'API Supabase.
ALTER TABLE flowpilot."VideoGeneration" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON flowpilot."VideoGeneration" FROM anon, authenticated;
