-- KYRIONN — facturation hybride (lots de crédits, réservations, coûts plateforme)
-- Additif uniquement. Les tables sont créées par le schéma applicatif ; ce fichier
-- verrouille l'accès direct et rend le journal comptable immuable.

ALTER TABLE flowpilot."CreditLot" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON flowpilot."CreditLot" FROM anon, authenticated;
ALTER TABLE flowpilot."CreditReservation" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON flowpilot."CreditReservation" FROM anon, authenticated;
ALTER TABLE flowpilot."PlatformCost" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON flowpilot."PlatformCost" FROM anon, authenticated;

-- Journal comptable immuable : aucune modification ; suppression uniquement
-- si la session l'autorise explicitement (purge d'un espace de test supprimé).
CREATE OR REPLACE FUNCTION flowpilot.credit_ledger_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'CreditLedger est immuable (UPDATE interdit)';
  END IF;
  IF coalesce(current_setting('kyrionn.allow_ledger_purge', true), '') <> 'on' THEN
    RAISE EXCEPTION 'CreditLedger est immuable (DELETE interdit)';
  END IF;
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS kyrionn_credit_ledger_immutable ON flowpilot."CreditLedger";
CREATE TRIGGER kyrionn_credit_ledger_immutable
  BEFORE UPDATE OR DELETE ON flowpilot."CreditLedger"
  FOR EACH ROW EXECUTE FUNCTION flowpilot.credit_ledger_immutable();
