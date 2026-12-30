-- Verrouillage du schéma flowpilot : l'application s'y connecte côté serveur avec le rôle
-- propriétaire (qui contourne RLS). Les rôles exposés par l'API Supabase (anon,
-- authenticated) n'ont aucun accès : RLS activé sans politique = tout refusé.
REVOKE ALL ON SCHEMA flowpilot FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA flowpilot FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA flowpilot REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;

DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'flowpilot' LOOP
    EXECUTE format('ALTER TABLE flowpilot.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
