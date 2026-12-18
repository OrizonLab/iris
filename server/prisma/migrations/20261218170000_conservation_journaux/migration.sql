-- Lot B des durées de conservation (C-2 de l'avis de l'expert-comptable du 18-12-2026, #953 ; page docs/CONSERVATION-DONNEES.md).
-- Réponse de Nelson du 18-12-2026 à 15:47:46 UTC à la carte « Retenir toutes les recommandations de l'expert sur la
-- conservation (QN-C1 à QN-C7) ? » : « Oui, toutes les recommandations ». Les journaux en ajout seul n'admettent plus que la
-- suppression d'une entrée dont la durée de conservation est échue ; une purge quotidienne les applique
-- (src/commun/conservation.ts). Classement des entrées : avis de classement de l'expert-comptable du 18-12-2026 (points 1, 2 et
-- 4, options A), qui complète la liste de QN-C5 A. Les entrées liées à une intervention (cibles INTERVENTION,
-- INTERVENTION_RAPPORT, INTERVENTION_SIGNATURE ; envois d'un compte rendu ou d'un rapport de chantier) ne sont jamais supprimées
-- ici : leur règle (pièces émises rattachées, RB-1 de l'avis de classement) vient avec le lot C (choix par défaut, à confirmer).
-- Une cible ou une action inconnue n'est jamais supprimée (prudence). Aucune reprise de données (règle 4). Aucune variable
-- d'environnement.

-- Durée des données sans lien comptable, en années entières (QN-C4 A : cinq ans par défaut ; options licites de l'avis : un
-- ou trois ans). Bornes 1 à 5 (plafond de cinq ans : réserve RB-955-1 de l'avis de l'expert-comptable du 18-12-2026 sur #955, aucune source lue ne justifiant plus de cinq ans pour ces entrées) : choix par défaut, à confirmer. Réglée par un super administrateur, et journalisée.
ALTER TABLE "Parametres" ADD COLUMN "conservationSansLienComptableAns" INTEGER NOT NULL DEFAULT 5;
ALTER TABLE "Parametres" ADD CONSTRAINT "Parametres_conservationSansLienComptableAns_check"
  CHECK ("conservationSansLienComptableAns" BETWEEN 1 AND 5);

-- Vrai si la durée des données sans lien comptable est échue pour une donnée du jour civil `jour` (au fuseau de la société) :
-- le jour civil de `maintenant` est postérieur au 31-12 de l'année de `jour`, plus la durée réglée (point de départ de
-- docs/CONSERVATION-DONNEES.md). Sans ligne de paramètres, la durée par défaut (cinq ans). Un fuseau invalide en base rend
-- faux (aucune suppression). `maintenant` n'est passé que par les tests.
CREATE FUNCTION "conservation_sans_lien_echue_jour"(jour date, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE
  fuseau text;
  ans integer;
BEGIN
  IF jour IS NULL THEN
    RETURN false;
  END IF;
  SELECT NULLIF(btrim("fuseauHoraire"), '') INTO fuseau FROM "CompanySettings" WHERE "id" = 'singleton';
  fuseau := COALESCE(fuseau, 'Europe/Paris');
  SELECT "conservationSansLienComptableAns" INTO ans FROM "Parametres" WHERE "id" = 'singleton';
  ans := COALESCE(ans, 5);
  BEGIN
    RETURN (maintenant AT TIME ZONE fuseau)::date
      > (make_date(extract(year FROM jour)::integer, 12, 31) + make_interval(years => ans))::date;
  EXCEPTION WHEN invalid_parameter_value THEN
    RETURN false;
  END;
END;
$$;

-- Même règle pour une entrée créée à `cree` (timestamp sans fuseau, en UTC, comme createdAt) : son jour civil est pris au
-- fuseau de la société.
CREATE FUNCTION "conservation_sans_lien_echue"(cree timestamp, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE
  fuseau text;
BEGIN
  SELECT NULLIF(btrim("fuseauHoraire"), '') INTO fuseau FROM "CompanySettings" WHERE "id" = 'singleton';
  fuseau := COALESCE(fuseau, 'Europe/Paris');
  BEGIN
    RETURN "conservation_sans_lien_echue_jour"(((cree AT TIME ZONE 'UTC') AT TIME ZONE fuseau)::date, maintenant);
  EXCEPTION WHEN invalid_parameter_value THEN
    RETURN false;
  END;
END;
$$;

-- Classement d'une entrée du journal des chantiers, interventions et contrats (règle légale, gardée dans le code : QN-C5 A et
-- avis de classement, points 1 et 2) :
--  - dix ans (règle (d), conservation_dix_ans_echue) : heures, achats, coûts d'une intervention, contrats de maintenance,
--    contrats récurrents, affaires, devis ; fiche client pour un changement d'identité fiscale ou de pays de facturation ;
--  - durée des données sans lien comptable : désactivation et réactivation d'une fiche client ;
--  - jamais : entrées liées à une intervention (lot C), toute autre cible ou action.
CREATE FUNCTION "journal_saisie_echue"(cible text, action text, cree timestamp, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN cible IN ('HEURE', 'ACHAT', 'COUT_INTERVENTION_HEURE', 'COUT_INTERVENTION_ACHAT', 'CONTRAT', 'CONTRAT_RECURRENT', 'CHANTIER', 'DEVIS')
      OR (cible = 'CLIENT' AND action IN ('MODIFICATION_IDENTITE_FISCALE', 'CHANGEMENT_PAYS_FACTURATION'))
      THEN "conservation_dix_ans_echue"(cree, maintenant)
    WHEN cible = 'CLIENT' AND action IN ('DESACTIVATION', 'REACTIVATION')
      THEN "conservation_sans_lien_echue"(cree, maintenant)
    ELSE false
  END;
$$;

-- Journal des factures : dix ans (règle (d)), sauf l'entrée ANNULATION d'une facture ANNULEE sans avoir, jamais supprimée :
-- l'export comptable y lit la date de la contre-passation d'une annulation historique (RB-2, option A de l'avis de
-- classement ; ensemble vide depuis la migration 20261019120000).
CREATE FUNCTION "journal_facture_echue"(facture text, action text, cree timestamp, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT "conservation_dix_ans_echue"(cree, maintenant)
    AND NOT (action = 'ANNULATION' AND EXISTS (
      SELECT 1 FROM "Facture" f WHERE f."id" = facture AND f."statut" = 'ANNULEE'
        AND NOT EXISTS (SELECT 1 FROM "Facture" a WHERE a."factureOrigineId" = f."id")));
$$;

-- Journal des envois : dix ans (règle (d), depuis l'envoi) pour une facture, un avoir, un devis ou un contrat de maintenance ;
-- jamais pour un compte rendu d'intervention ou un rapport de chantier (lot C). `envoye` est l'instant de l'envoi (createdAt,
-- timestamptz).
CREATE FUNCTION "envoi_document_echu"(facture text, devis text, contrat text, envoye timestamptz, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(facture, devis, contrat) IS NOT NULL
    AND "conservation_dix_ans_echue"(envoye AT TIME ZONE 'UTC', maintenant);
$$;

-- Déclencheurs d'ajout seul (noms et tables inchangés) : la modification reste refusée ; la suppression n'est admise que pour
-- une entrée échue ; les messages ne disent plus qu'une entrée ne se supprime jamais.
CREATE OR REPLACE FUNCTION refuser_mutation_journal_saisie() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Le journal des chantiers, interventions et contrats est en ajout seul : une écriture ne se modifie pas.';
  END IF;
  IF NOT "journal_saisie_echue"(OLD."cible", OLD."action", OLD."createdAt") THEN
    RAISE EXCEPTION 'Le journal des chantiers, interventions et contrats est en ajout seul : une écriture ne se supprime qu''une fois sa durée de conservation échue.';
  END IF;
  RETURN OLD;
END $$;

CREATE OR REPLACE FUNCTION refuser_modification_envoi_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Journal des envois : ajout seul, un envoi enregistré ne se modifie pas.';
  END IF;
  IF NOT "envoi_document_echu"(OLD."factureId", OLD."devisId", OLD."contratMaintenanceId", OLD."createdAt") THEN
    RAISE EXCEPTION 'Journal des envois : ajout seul, un envoi enregistré ne se supprime qu''une fois sa durée de conservation échue.';
  END IF;
  RETURN OLD;
END $$;

CREATE OR REPLACE FUNCTION proteger_journal_facture() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Journal des factures immuable : modification interdite.';
  END IF;
  IF NOT "journal_facture_echue"(OLD."factureId", OLD."action", OLD."createdAt") THEN
    RAISE EXCEPTION 'Journal des factures immuable : une entrée ne se supprime qu''une fois sa durée de conservation échue.';
  END IF;
  RETURN OLD;
END $$;

CREATE OR REPLACE FUNCTION "refuser_mutation_journal_compte"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Journal comptable immuable : modification interdite';
  END IF;
  IF NOT "conservation_dix_ans_echue"(OLD."createdAt") THEN
    RAISE EXCEPTION 'Journal comptable immuable : une entrée ne se supprime qu''une fois sa durée de conservation échue';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "interdire_changement_journal_regle"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Journal des règles immuable';
  END IF;
  IF NOT "conservation_dix_ans_echue"(OLD."createdAt") THEN
    RAISE EXCEPTION 'Journal des règles immuable : une entrée ne se supprime qu''une fois sa durée de conservation échue';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

-- Vidage (TRUNCATE) toujours refusé pour ces quatre journaux, avec un message exact : leurs entrées se suppriment une à une,
-- une fois échues. La fonction commune refuser_vidage_sans_suppression reste celle des règlements, des comptes rendus et des
-- autres tables qui ne se suppriment jamais ; le journal des factures garde refuser_vidage_facture, dont le message reste exact.
CREATE FUNCTION refuser_vidage_journal_conserve() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Vidage de « % » interdit (TRUNCATE) : une entrée ne se supprime qu''une fois sa durée de conservation échue.', TG_TABLE_NAME;
END $$;
DROP TRIGGER journal_saisie_chantier_sans_vidage ON "JournalSaisieChantier";
CREATE TRIGGER journal_saisie_chantier_sans_vidage BEFORE TRUNCATE ON "JournalSaisieChantier"
  FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_journal_conserve();
DROP TRIGGER envoi_document_sans_vidage ON "EnvoiDocument";
CREATE TRIGGER envoi_document_sans_vidage BEFORE TRUNCATE ON "EnvoiDocument"
  FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_journal_conserve();
DROP TRIGGER journal_compte_sans_vidage ON "JournalCompteComptable";
CREATE TRIGGER journal_compte_sans_vidage BEFORE TRUNCATE ON "JournalCompteComptable"
  FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_journal_conserve();
DROP TRIGGER journal_regle_sans_vidage ON "JournalRegleComptable";
CREATE TRIGGER journal_regle_sans_vidage BEFORE TRUNCATE ON "JournalRegleComptable"
  FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_journal_conserve();
