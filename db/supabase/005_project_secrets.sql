-- KYRIONN : coffre de secrets de projet. Schéma flowpilot uniquement (le schéma public n'est jamais modifié).
-- Table créée par Prisma ; ce script verrouille l'accès direct via l'API Supabase.
ALTER TABLE flowpilot."ProjectSecret" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON flowpilot."ProjectSecret" FROM anon, authenticated;
