-- Trace d'un gel en cas de litige (pose, motif, levée) gardée comme les données sans lien comptable, et tant que le client
-- est gelé (réponse de Nelson du 21-12-2026 à la question QN-964-1, « Cinq ans, gardée pendant le gel » ; option B de l'avis
-- de l'expert-comptable du 19-12-2026 sur #964 ; RGPD art. 5, 2 : la société doit pouvoir démontrer qu'elle a gardé puis
-- supprimé des données pour un litige). Pour le seul type GEL_CONSERVATION, cette décision remplace la borne de « 90 jours
-- au plus » de la décision du 14-10-2026 (comme NC-2 pour les types qui tracent un référentiel de facturation).

-- Entrée d'un gel échue : durée des données sans lien comptable échue (Parametres.conservationSansLienComptableAns, 1 à 5 ans,
-- comptée depuis le 31-12 de l'année de l'entrée au fuseau de la société) et client non gelé. Tant qu'un client est gelé,
-- toutes ses entrées de gel sont gardées, y compris celles d'un gel antérieur (choix par défaut C1, à confirmer). Une entrée
-- sans client (aucune écrite par le code) suit la seule durée (client_conservation_gele(NULL) est faux, choix C3).
CREATE FUNCTION "trace_gel_echue"(client text, cree timestamp, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT "conservation_sans_lien_echue"(cree, maintenant) AND NOT "client_conservation_gele"(client);
$$;

-- Fonction du déclencheur journal_administration_ajout_seul (inchangé) : contrôles existants identiques au mot près
-- (migration 20261217200000), plus le refus de supprimer une entrée d'un gel non échue.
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
  IF OLD."type" IN ('SOCIETE', 'PARAMETRES', 'MAIN_OEUVRE', 'CONSERVATION_JOURNAL') AND NOT "conservation_dix_ans_echue"(OLD."createdAt") THEN
    RAISE EXCEPTION 'Journal des paramètres et des droits : une entrée d''un référentiel de facturation ne se supprime qu''au-delà de dix ans après la plus tardive de deux dates, le 31-12 de son année ou la clôture de l''exercice qui la contient, une fois cet exercice connu';
  END IF;
  IF OLD."type" = 'GEL_CONSERVATION' AND NOT "trace_gel_echue"(OLD."cibleId", OLD."createdAt") THEN
    RAISE EXCEPTION 'Journal des paramètres et des droits : une entrée d''un gel en cas de litige ne se supprime qu''au-delà de la durée des données sans lien comptable, comptée depuis le 31-12 de son année, et jamais tant que le client est gelé';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
