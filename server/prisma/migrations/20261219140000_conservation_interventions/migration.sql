-- Lot C-a des durées de conservation (C-1 et C-3 de l'avis de l'expert-comptable du 18-12-2026, #953 ; page
-- docs/CONSERVATION-DONNEES.md). Lot choisi par Nelson le 19-12-2026 à 12:55:29 UTC (« Lot C de la conservation »). Réponse du
-- 18-12-2026 à 15:47:46 UTC, « Oui, toutes les recommandations » : QN-C1 A (dix ans depuis la plus tardive de la signature et
-- des pièces émises rattachées), QN-C2 A (suppression d'un bloc du compte rendu signé, de sa signature et de leurs entrées,
-- l'intervention gardant son statut), QN-C3 A (durée supplémentaire, 0 à l'installation). Rattachements : RB-1 de l'avis de
-- classement du 18-12-2026 (chaîne des suites dans les deux sens, chantier, chantier ouvert par le même devis, contrat de
-- maintenance, échéances d'un contrat récurrent rattaché aujourd'hui ou autrefois). Chaîne sans pièce : purge d'un bloc depuis
-- sa dernière activité, une fois close (N-B2, option A recommandée par l'avis de classement ; décision de Nelson du 19-12-2026,
-- « Oui, d'un bloc par chaîne close »). Un compte rendu non signé n'est jamais supprimé (B1 du contrôle de cohérence du cadrage) ; le gel en cas de
-- litige vient avec le lot C-b. Choix par défaut, à confirmer : corps de la PR. Aucune reprise de données (règle 4) : la
-- migration ne supprime rien. Aucune variable d'environnement.

-- Durée supplémentaire de conservation des comptes rendus signés, en années entières, ajoutée aux dix ans (QN-C3 A : 0 à
-- l'installation, jamais négative). Borne haute de 10 ans (durée de la garantie décennale, point 5 de l'avis) : choix par
-- défaut, à confirmer. Réglée par un super administrateur, et journalisée.
ALTER TABLE "Parametres" ADD COLUMN "conservationComptesRendusSupplementAns" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Parametres" ADD CONSTRAINT "Parametres_conservationComptesRendusSupplementAns_check"
  CHECK ("conservationComptesRendusSupplementAns" BETWEEN 0 AND 10);

-- Jour civil d'un instant au fuseau de la société ; NULL si le fuseau en base est invalide (rien n'est alors échu).
CREATE FUNCTION "jour_civil_societe"(instant timestamptz) RETURNS date
LANGUAGE plpgsql STABLE AS $$
DECLARE
  fuseau text;
BEGIN
  IF instant IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT NULLIF(btrim("fuseauHoraire"), '') INTO fuseau FROM "CompanySettings" WHERE "id" = 'singleton';
  RETURN (instant AT TIME ZONE COALESCE(fuseau, 'Europe/Paris'))::date;
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN NULL;
END;
$$;

-- Fin de la conservation de dix ans, plus `supplement` années, d'une donnée du jour civil `jour` (règle (d), migration
-- 20261217200000) : la plus tardive du 31-12 de son année et de la clôture de l'exercice qui la contient, plus 10 + supplement
-- ans, ajoutés en une fois (pour une clôture au 29-02, la plus tardive des deux écritures possibles : N6 du contrôle). NULL si
-- cet exercice est inconnu : rien n'est alors échu (prudence comptable).
CREATE FUNCTION "fin_conservation_dix_ans_jour"(jour date, supplement integer DEFAULT 0) RETURNS date
LANGUAGE plpgsql STABLE AS $$
DECLARE
  cloture date;
BEGIN
  IF jour IS NULL THEN
    RETURN NULL;
  END IF;
  cloture := "cloture_exercice_du_jour"(jour);
  IF cloture IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN (GREATEST(make_date(extract(year FROM jour)::integer, 12, 31), cloture)
    + make_interval(years => 10 + GREATEST(COALESCE(supplement, 0), 0)))::date;
END;
$$;

-- Chaîne d'une intervention : ses ascendants (interventionInitialeId), puis tous leurs descendants, soit la racine et toutes
-- ses suites, dans les deux sens (mêmes liens que factures/tempsPasse.ts). UNION arrête un cycle.
CREATE FUNCTION "chaine_intervention"(intervention text) RETURNS TABLE("id" text)
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE ascendance AS (
    SELECT i."id", i."interventionInitialeId" FROM "Intervention" i WHERE i."id" = intervention
    UNION
    SELECT i."id", i."interventionInitialeId" FROM "Intervention" i JOIN ascendance a ON i."id" = a."interventionInitialeId"
  ), chaine AS (
    SELECT a."id" FROM ascendance a
    UNION
    SELECT i."id" FROM "Intervention" i JOIN chaine c ON i."interventionInitialeId" = c."id"
  )
  SELECT c."id" FROM chaine c;
$$;

-- Objets rattachés à la chaîne d'une intervention (RB-1 de l'avis de classement) : ses interventions ('INTERVENTION') ; le
-- chantier d'une intervention de la chaîne et le chantier ouvert par le même devis qu'elle (DevisConversion) ('CHANTIER') ; le
-- contrat de maintenance d'une intervention de la chaîne ('CONTRAT') ; le contrat récurrent rattaché à ce contrat aujourd'hui
-- (ContratMaintenance.contratRecurrentId) ou autrefois (entrées RATTACHEMENT_CONTRAT_RECURRENT et
-- DETACHEMENT_CONTRAT_RECURRENT de son journal, comme clients/siteRenseigne.ts) ('CONTRAT_RECURRENT').
CREATE FUNCTION "rattachements_chaine_intervention"(intervention text) RETURNS TABLE("nature" text, "id" text)
LANGUAGE sql STABLE AS $$
  WITH chaine AS (SELECT c."id" FROM "chaine_intervention"(intervention) c),
  contrats AS (
    SELECT i."contratMaintenanceId" AS id FROM "Intervention" i JOIN chaine c ON c."id" = i."id" WHERE i."contratMaintenanceId" IS NOT NULL
  )
  SELECT 'INTERVENTION', c."id" FROM chaine c
  UNION
  SELECT 'CHANTIER', i."chantierId" FROM "Intervention" i JOIN chaine c ON c."id" = i."id" WHERE i."chantierId" IS NOT NULL
  UNION
  SELECT 'CHANTIER', dc2."cibleId" FROM "DevisConversion" dc1 JOIN chaine c ON c."id" = dc1."cibleId"
    JOIN "DevisConversion" dc2 ON dc2."devisId" = dc1."devisId" AND dc2."cibleType" = 'CHANTIER'
    WHERE dc1."cibleType" = 'INTERVENTION'
  UNION
  SELECT 'CONTRAT', k.id FROM contrats k
  UNION
  SELECT 'CONTRAT_RECURRENT', cm."contratRecurrentId" FROM "ContratMaintenance" cm JOIN contrats k ON k.id = cm."id"
    WHERE cm."contratRecurrentId" IS NOT NULL
  UNION
  SELECT 'CONTRAT_RECURRENT', j."apres"->>'contratRecurrentId' FROM "JournalSaisieChantier" j JOIN contrats k ON k.id = j."contratMaintenanceId"
    WHERE j."action" = 'RATTACHEMENT_CONTRAT_RECURRENT' AND j."apres"->>'contratRecurrentId' IS NOT NULL
  UNION
  SELECT 'CONTRAT_RECURRENT', j."avant"->>'contratRecurrentId' FROM "JournalSaisieChantier" j JOIN contrats k ON k.id = j."contratMaintenanceId"
    WHERE j."action" = 'DETACHEMENT_CONTRAT_RECURRENT' AND j."avant"->>'contratRecurrentId' IS NOT NULL;
$$;

-- Factures et avoirs rattachés à la chaîne d'une intervention, quel que soit leur statut, avec leur jour (dateEmission, date
-- seule, celle de l'export comptable : aucun fuseau ne s'y applique). Un avoir recopie les rattachements de sa facture. Toutes
-- les pièces d'un contrat comptent, quelle que soit la période (choix par défaut, à confirmer).
CREATE FUNCTION "factures_rattachees_chaine_intervention"(intervention text) RETURNS TABLE("id" text, "statut" text, "jour" date)
LANGUAGE sql STABLE AS $$
  WITH r AS (SELECT x."nature", x."id" FROM "rattachements_chaine_intervention"(intervention) x)
  SELECT f."id", f."statut", f."dateEmission"::date FROM "Facture" f
  WHERE f."interventionId" IN (SELECT r."id" FROM r WHERE r."nature" = 'INTERVENTION')
     OR f."chantierId" IN (SELECT r."id" FROM r WHERE r."nature" = 'CHANTIER')
     OR f."contratMaintenanceId" IN (SELECT r."id" FROM r WHERE r."nature" = 'CONTRAT')
     OR f."contratRecurrentId" IN (SELECT r."id" FROM r WHERE r."nature" = 'CONTRAT_RECURRENT');
$$;

-- Jour de la plus tardive des pièces émises rattachées à la chaîne (EMISE, REGLEE, ANNULEE, y compris à 0,00 € ; ni brouillon
-- ni brouillon abandonné, jamais numérotés : RB-1, point 5) ; NULL sans pièce émise.
CREATE FUNCTION "pieces_emises_chaine_dernier_jour"(intervention text) RETURNS date
LANGUAGE sql STABLE AS $$
  SELECT max(f."jour") FROM "factures_rattachees_chaine_intervention"(intervention) f WHERE f."statut" IN ('EMISE', 'REGLEE', 'ANNULEE');
$$;

-- Chaîne close (B2 du contrôle de cohérence du cadrage ; choix par défaut, à confirmer) : toutes ses interventions sont
-- terminées ou annulées, aucune n'est « à suivre », aucune facture rattachée n'est en brouillon, et tout chantier, contrat de
-- maintenance ou contrat récurrent rattaché est terminé ou annulé. Tant qu'une facture peut encore venir, rien n'est supprimé.
CREATE FUNCTION "chaine_intervention_close"(intervention text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  WITH r AS (SELECT x."nature", x."id" FROM "rattachements_chaine_intervention"(intervention) x)
  SELECT EXISTS (SELECT 1 FROM r WHERE r."nature" = 'INTERVENTION')
    AND NOT EXISTS (SELECT 1 FROM "Intervention" i JOIN r ON r."nature" = 'INTERVENTION' AND r."id" = i."id"
      WHERE i."statut" NOT IN ('TERMINEE', 'ANNULEE') OR i."aSuivre")
    AND NOT EXISTS (SELECT 1 FROM "factures_rattachees_chaine_intervention"(intervention) f WHERE f."statut" = 'BROUILLON')
    AND NOT EXISTS (SELECT 1 FROM "Chantier" c JOIN r ON r."nature" = 'CHANTIER' AND r."id" = c."id"
      WHERE c."statut" NOT IN ('TERMINE', 'ANNULE'))
    AND NOT EXISTS (SELECT 1 FROM "ContratMaintenance" c JOIN r ON r."nature" = 'CONTRAT' AND r."id" = c."id"
      WHERE c."statut" NOT IN ('TERMINE', 'ANNULE'))
    AND NOT EXISTS (SELECT 1 FROM "ContratRecurrent" c JOIN r ON r."nature" = 'CONTRAT_RECURRENT' AND r."id" = c."id"
      WHERE c."statut" NOT IN ('TERMINE', 'ANNULE'));
$$;

-- Dernière activité de la chaîne : la plus tardive des créations et mises à jour de ses interventions, des entrées du journal
-- des chantiers qui portent l'une d'elles (toutes cibles), de leurs comptes rendus, signatures et envois de compte rendu.
CREATE FUNCTION "chaine_intervention_derniere_activite"(intervention text) RETURNS timestamptz
LANGUAGE sql STABLE AS $$
  WITH chaine AS (SELECT c."id" FROM "chaine_intervention"(intervention) c)
  SELECT max(t) FROM (
    SELECT i."createdAt" AT TIME ZONE 'UTC' AS t FROM "Intervention" i JOIN chaine c ON c."id" = i."id"
    UNION ALL SELECT i."updatedAt" AT TIME ZONE 'UTC' FROM "Intervention" i JOIN chaine c ON c."id" = i."id"
    UNION ALL SELECT j."createdAt" AT TIME ZONE 'UTC' FROM "JournalSaisieChantier" j JOIN chaine c ON c."id" = j."interventionId"
    UNION ALL SELECT r."createdAt" AT TIME ZONE 'UTC' FROM "InterventionRapport" r JOIN chaine c ON c."id" = r."interventionId"
    UNION ALL SELECT s."accepteLe" AT TIME ZONE 'UTC' FROM "InterventionSignature" s
      JOIN "InterventionRapport" r ON r."id" = s."rapportId" JOIN chaine c ON c."id" = r."interventionId"
    UNION ALL SELECT e."createdAt" FROM "EnvoiDocument" e JOIN chaine c ON c."id" = e."interventionId"
  ) activite;
$$;

-- Règle 1, compte rendu signé (QN-C1 A, QN-C3 A) : échu quand le jour civil de `maintenant` dépasse la fin de la conservation
-- de dix ans, plus la durée supplémentaire réglée, de la plus tardive de la signature (`signe`, timestamp en UTC) et des pièces
-- émises rattachées à la chaîne de l'intervention. Dix ans au moins, même sans pièce (ligne 1 de la page).
CREATE FUNCTION "compte_rendu_signe_echu"(signe timestamp, intervention text, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE
  supplement integer;
BEGIN
  IF signe IS NULL OR intervention IS NULL THEN
    RETURN false;
  END IF;
  SELECT "conservationComptesRendusSupplementAns" INTO supplement FROM "Parametres" WHERE "id" = 'singleton';
  RETURN COALESCE("jour_civil_societe"(maintenant) > "fin_conservation_dix_ans_jour"(
    GREATEST("jour_civil_societe"(signe AT TIME ZONE 'UTC'), "pieces_emises_chaine_dernier_jour"(intervention)),
    COALESCE(supplement, 0)), false);
END;
$$;

-- Compte rendu échu : signé, et la règle 1 échue. Un compte rendu non signé n'est jamais échu (B1).
CREATE FUNCTION "compte_rendu_echu"(rapport text, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM "InterventionRapport" r JOIN "InterventionSignature" s ON s."rapportId" = r."id"
    WHERE r."id" = rapport AND "compte_rendu_signe_echu"(s."accepteLe", r."interventionId", maintenant));
$$;

-- Règle 2, chaîne (N-B2 A, RB-1) : échue quand elle est close et que le jour civil de `maintenant` dépasse, avec une pièce
-- émise rattachée, la fin de la conservation de dix ans de la plus tardive de sa dernière activité et de ses pièces ; sans
-- pièce, le 31-12 de l'année de sa dernière activité plus la durée des données sans lien comptable.
CREATE FUNCTION "chaine_intervention_echue"(intervention text, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE
  derniere date;
  pieces date;
BEGIN
  IF intervention IS NULL OR NOT "chaine_intervention_close"(intervention) THEN
    RETURN false;
  END IF;
  derniere := "jour_civil_societe"("chaine_intervention_derniere_activite"(intervention));
  IF derniere IS NULL THEN
    RETURN false;
  END IF;
  pieces := "pieces_emises_chaine_dernier_jour"(intervention);
  IF pieces IS NOT NULL THEN
    RETURN COALESCE("jour_civil_societe"(maintenant) > "fin_conservation_dix_ans_jour"(GREATEST(derniere, pieces)), false);
  END IF;
  RETURN "conservation_sans_lien_echue_jour"(derniere, maintenant);
END;
$$;

-- Vrai tant qu'une chaîne qui contient une intervention de ce contrat de maintenance garde un compte rendu signé, une entrée
-- INTERVENTION ou INTERVENTION_SIGNATURE, ou un envoi de compte rendu : leurs termes lisent le rattachement passé d'un contrat
-- récurrent dans les entrées de ce contrat (B3 du contrôle de cohérence du cadrage).
CREATE FUNCTION "contrat_maintenance_retenu"(contrat text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT contrat IS NOT NULL AND EXISTS (
    SELECT 1 FROM "Intervention" m CROSS JOIN LATERAL "chaine_intervention"(m."id") c
    WHERE m."contratMaintenanceId" = contrat AND (
      EXISTS (SELECT 1 FROM "InterventionRapport" r JOIN "InterventionSignature" s ON s."rapportId" = r."id" WHERE r."interventionId" = c."id")
      OR EXISTS (SELECT 1 FROM "JournalSaisieChantier" j WHERE j."interventionId" = c."id" AND j."cible" IN ('INTERVENTION', 'INTERVENTION_SIGNATURE'))
      OR EXISTS (SELECT 1 FROM "EnvoiDocument" e WHERE e."interventionId" = c."id")));
$$;

-- Classement d'une entrée du journal des chantiers (lot B, complété) :
--  - dix ans (règle (d)) : heures, achats, coûts d'une intervention, contrats de maintenance, contrats récurrents, affaires,
--    devis ; fiche client pour un changement d'identité fiscale ou de pays de facturation ; le rattachement ou le détachement
--    d'un contrat récurrent, en plus, une fois son contrat de maintenance libre (B3) ;
--  - durée des données sans lien comptable : désactivation et réactivation d'une fiche client ;
--  - INTERVENTION, toutes actions (avis de classement, point 3) : règle 2 ;
--  - INTERVENTION_RAPPORT et INTERVENTION_SIGNATURE : après leur compte rendu ou leur signature, supprimés une fois la règle 1
--    échue (depuis la date de l'entrée, celle de la signature pour INTERVENTION_SIGNATURE) ; jamais tant qu'ils existent ;
--  - jamais : toute autre cible ou action.
DROP FUNCTION "journal_saisie_echue"(text, text, timestamp, timestamptz);
CREATE FUNCTION "journal_saisie_echue"(cible text, action text, cible_id text, intervention text, contrat text, cree timestamp, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN cible = 'CONTRAT' AND action IN ('RATTACHEMENT_CONTRAT_RECURRENT', 'DETACHEMENT_CONTRAT_RECURRENT')
      THEN "conservation_dix_ans_echue"(cree, maintenant) AND NOT "contrat_maintenance_retenu"(contrat)
    WHEN cible IN ('HEURE', 'ACHAT', 'COUT_INTERVENTION_HEURE', 'COUT_INTERVENTION_ACHAT', 'CONTRAT', 'CONTRAT_RECURRENT', 'CHANTIER', 'DEVIS')
      OR (cible = 'CLIENT' AND action IN ('MODIFICATION_IDENTITE_FISCALE', 'CHANGEMENT_PAYS_FACTURATION'))
      THEN "conservation_dix_ans_echue"(cree, maintenant)
    WHEN cible = 'CLIENT' AND action IN ('DESACTIVATION', 'REACTIVATION')
      THEN "conservation_sans_lien_echue"(cree, maintenant)
    WHEN cible = 'INTERVENTION'
      THEN "chaine_intervention_echue"(intervention, maintenant)
    WHEN cible = 'INTERVENTION_RAPPORT'
      THEN NOT EXISTS (SELECT 1 FROM "InterventionRapport" r WHERE r."id" = cible_id)
        AND "compte_rendu_signe_echu"(cree, intervention, maintenant)
    WHEN cible = 'INTERVENTION_SIGNATURE'
      THEN NOT EXISTS (SELECT 1 FROM "InterventionSignature" s WHERE s."id" = cible_id)
        AND "compte_rendu_signe_echu"(cree, intervention, maintenant)
    ELSE false
  END;
$$;

-- Journal des envois : dix ans (règle (d), depuis l'envoi) pour une facture, un avoir, un devis ou un contrat de maintenance ;
-- envoi du compte rendu d'une intervention : avec sa chaîne (règle 2), une fois qu'il ne reste aucun compte rendu signé de
-- l'intervention ; envoi d'un rapport de chantier : dix ans depuis l'envoi, et qu'il ne reste aucun compte rendu signé d'une
-- intervention du chantier (N-V3 b de #959 ; choix par défaut, à confirmer). `envoye` est l'instant de l'envoi (timestamptz).
DROP FUNCTION "envoi_document_echu"(text, text, text, timestamptz, timestamptz);
CREATE FUNCTION "envoi_document_echu"(facture text, devis text, contrat text, intervention text, chantier text, envoye timestamptz, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN COALESCE(facture, devis, contrat) IS NOT NULL
      THEN "conservation_dix_ans_echue"(envoye AT TIME ZONE 'UTC', maintenant)
    WHEN intervention IS NOT NULL
      THEN "chaine_intervention_echue"(intervention, maintenant)
        AND NOT EXISTS (SELECT 1 FROM "InterventionRapport" r JOIN "InterventionSignature" s ON s."rapportId" = r."id"
          WHERE r."interventionId" = intervention)
    WHEN chantier IS NOT NULL
      THEN "conservation_dix_ans_echue"(envoye AT TIME ZONE 'UTC', maintenant)
        AND NOT EXISTS (SELECT 1 FROM "Intervention" i JOIN "InterventionRapport" r ON r."interventionId" = i."id"
          JOIN "InterventionSignature" s ON s."rapportId" = r."id" WHERE i."chantierId" = chantier)
    ELSE false
  END;
$$;

-- Déclencheurs d'ajout seul (noms et tables inchangés) : la modification reste refusée ; la suppression n'est admise que
-- pour une entrée échue.
CREATE OR REPLACE FUNCTION refuser_mutation_journal_saisie() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Le journal des chantiers, interventions et contrats est en ajout seul : une écriture ne se modifie pas.';
  END IF;
  IF NOT "journal_saisie_echue"(OLD."cible", OLD."action", OLD."cibleId", OLD."interventionId", OLD."contratMaintenanceId", OLD."createdAt") THEN
    RAISE EXCEPTION 'Le journal des chantiers, interventions et contrats est en ajout seul : une écriture ne se supprime qu''une fois sa durée de conservation échue.';
  END IF;
  RETURN OLD;
END $$;

CREATE OR REPLACE FUNCTION refuser_modification_envoi_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Journal des envois : ajout seul, un envoi enregistré ne se modifie pas.';
  END IF;
  IF NOT "envoi_document_echu"(OLD."factureId", OLD."devisId", OLD."contratMaintenanceId", OLD."interventionId", OLD."chantierId", OLD."createdAt") THEN
    RAISE EXCEPTION 'Journal des envois : ajout seul, un envoi enregistré ne se supprime qu''une fois sa durée de conservation échue.';
  END IF;
  RETURN OLD;
END $$;

-- Compte rendu (#223) : toujours sans modification ; supprimé seulement s'il est signé et que la règle 1 est échue, sa
-- signature partant avec lui (clé en cascade ci-dessous).
CREATE OR REPLACE FUNCTION refuser_modification_compte_rendu_intervention() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Compte rendu d''intervention figé : ajout seul, aucune modification ; une correction passe par un nouveau compte rendu.';
  END IF;
  IF NOT "compte_rendu_echu"(OLD."id") THEN
    RAISE EXCEPTION 'Compte rendu d''intervention figé : ajout seul ; seul un compte rendu signé se supprime, avec sa signature, une fois sa durée de conservation échue.';
  END IF;
  RETURN OLD;
END $$;

-- Signature : toujours sans modification ; jamais supprimée seule. Elle ne part qu'avec son compte rendu, par la clé en
-- cascade : son compte rendu n'existe plus alors, sa suppression venant d'être admise par son propre garde.
CREATE OR REPLACE FUNCTION figer_signature_intervention() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Signature d''intervention figée : aucune modification.';
  END IF;
  IF EXISTS (SELECT 1 FROM "InterventionRapport" r WHERE r."id" = OLD."rapportId") THEN
    RAISE EXCEPTION 'Signature d''intervention figée : elle ne se supprime qu''avec son compte rendu, une fois sa durée de conservation échue.';
  END IF;
  RETURN OLD;
END $$;

-- QN-C2 A, « d'un bloc » : la signature part avec son compte rendu, dans la même instruction.
ALTER TABLE "InterventionSignature" DROP CONSTRAINT "InterventionSignature_rapportId_fkey";
ALTER TABLE "InterventionSignature" ADD CONSTRAINT "InterventionSignature_rapportId_fkey"
  FOREIGN KEY ("rapportId") REFERENCES "InterventionRapport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Vidage (TRUNCATE) toujours refusé, avec le message du lot B : un compte rendu signé se supprime seul, une fois échu.
DROP TRIGGER intervention_rapport_sans_vidage ON "InterventionRapport";
CREATE TRIGGER intervention_rapport_sans_vidage BEFORE TRUNCATE ON "InterventionRapport"
  FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_journal_conserve();
DROP TRIGGER intervention_signature_sans_vidage ON "InterventionSignature";
CREATE TRIGGER intervention_signature_sans_vidage BEFORE TRUNCATE ON "InterventionSignature"
  FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_journal_conserve();
