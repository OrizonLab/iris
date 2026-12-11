-- NC-2 (issue #809, avis de l'expert-comptable du 06-12-2026 ; réponse de Nelson du 06-12-2026, « QC3 : A »,
-- option « gardées au moins six ans ») : une entrée qui trace un référentiel de facturation ne se supprime
-- qu'au-delà de dix ans, quelle que soit la durée de conservation réglée. Périmètre : BOI-BIC-DECLA-30-10-20-40
-- § 230, 490, 590, 620. Durée : LPF art. L102 B, I, al. 1, rédaction issue de l'art. 36 de la loi n° 2026-534
-- du 25-06-2026 (dix ans, pour les documents dont le délai expire après le 01-01-2027 ; avis de
-- l'expert-comptable du 06-12-2026 sur la PR #811). Règle légale, gardée dans le code (règle permanente 1). La liste des types protégés est identique à
-- TYPES_JOURNAL_REFERENTIELS_FACTURATION (server/src/commun/journal-administration.ts) ; un test compare les
-- deux. Les autres types gardent la seule durée réglée. Le déclencheur journal_administration_ajout_seul est
-- inchangé : seule sa fonction est remplacée, ses deux contrôles actuels gardés au mot près. Aucune reprise de
-- données (règle 4) : une entrée déjà purgée ne se recrée pas.
CREATE OR REPLACE FUNCTION "proteger_journal_administration"() RETURNS trigger AS $$
DECLARE
  conservation INTEGER;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Journal des paramètres et des droits immuable : modification interdite';
  END IF;
  SELECT "journalConservationJours" INTO conservation FROM "Parametres" WHERE "id" = 'singleton';
  IF OLD."createdAt" >= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - make_interval(days => COALESCE(conservation, 90)) THEN
    RAISE EXCEPTION 'Journal des paramètres et des droits : une entrée ne se supprime qu''au-delà de la durée de conservation';
  END IF;
  IF OLD."type" IN ('SOCIETE', 'PARAMETRES', 'MAIN_OEUVRE', 'CONSERVATION_JOURNAL') AND OLD."createdAt" >= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - make_interval(years => 10) THEN
    RAISE EXCEPTION 'Journal des paramètres et des droits : une entrée d''un référentiel de facturation ne se supprime qu''au-delà de dix ans';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
