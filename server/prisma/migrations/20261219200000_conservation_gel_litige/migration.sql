-- Durées de conservation, lot C-b : gel en cas de litige (RGPD art. 17, 3, e ; avis de l'expert-comptable du 18-12-2026 sur
-- #953 : « un gel en cas de litige […], levé à la main », réglé par le super administrateur) et durée du compte rendu non
-- signé. Lot choisi par Nelson le 19-12-2026 (carte « Quel lot dois-je commencer après le lot C-a de la conservation ? »,
-- réponse « Lot C-b : gel en cas de litige ») ; compte rendu non signé : réponse de Nelson du 19-12-2026 à la carte « Combien
-- de temps garder un compte rendu d'intervention non signé ? », « Comme un compte rendu signé » (QN-962-1 A de l'avis sur
-- #962 : « dix ans depuis la plus tardive de sa création et des pièces rattachées à la chaîne, plus la durée supplémentaire »).
-- Unité du gel : le client (réponse de Nelson du 19-12-2026 à la carte « Que doit geler un litige : un client entier, une
-- affaire ou un document ? », « Toutes les données d'un client »). Le test du gel est fait dans les fonctions *_echue,
-- communes aux déclencheurs et à la purge : une donnée gelée n'est ni purgée ni supprimable.

-- Un gel n'existe que tant qu'il est actif : le lever supprime sa ligne, dans la même transaction que son entrée du journal
-- des paramètres et des droits (type GEL_CONSERVATION). Un seul gel par client.
CREATE TABLE "GelConservation" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "motif" TEXT NOT NULL,
    "poseLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "poseParId" TEXT NOT NULL,
    "poseParNom" TEXT NOT NULL,

    CONSTRAINT "GelConservation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GelConservation_motif_check" CHECK (char_length(btrim("motif")) BETWEEN 1 AND 500)
);

CREATE UNIQUE INDEX "GelConservation_clientId_key" ON "GelConservation"("clientId");

ALTER TABLE "GelConservation" ADD CONSTRAINT "GelConservation_clientId_fkey"
  FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GelConservation" ADD CONSTRAINT "GelConservation_poseParId_fkey"
  FOREIGN KEY ("poseParId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Un gel ne se modifie pas (le motif ne se réécrit pas : le lever, puis en poser un nouveau) ; la table ne se vide pas.
CREATE FUNCTION refuser_modification_gel_conservation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Gel en cas de litige : un gel ne se modifie pas ; le lever, puis en poser un nouveau.';
END $$;

CREATE FUNCTION refuser_vidage_gel_conservation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Gel en cas de litige : la table ne se vide pas ; chaque gel se lève un par un.';
END $$;

CREATE TRIGGER gel_conservation_sans_modification BEFORE UPDATE ON "GelConservation"
  FOR EACH ROW EXECUTE FUNCTION refuser_modification_gel_conservation();
CREATE TRIGGER gel_conservation_sans_vidage BEFORE TRUNCATE ON "GelConservation"
  FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_gel_conservation();

-- Client gelé.
CREATE FUNCTION "client_conservation_gele"(client text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT client IS NOT NULL AND EXISTS (SELECT 1 FROM "GelConservation" g WHERE g."clientId" = client);
$$;

-- Chaîne d'interventions gelée : un gel porte sur le client de l'une de ses interventions, de l'un de ses rattachements
-- (affaires, contrats de maintenance, contrats récurrents : rattachements_chaine_intervention) ou de l'une de ses factures
-- rattachées. Sans aucun gel en base, la chaîne n'est pas parcourue.
CREATE FUNCTION "chaine_intervention_gelee"(intervention text) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF intervention IS NULL OR NOT EXISTS (SELECT 1 FROM "GelConservation") THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    WITH r AS (SELECT * FROM "rattachements_chaine_intervention"(intervention)),
    clients AS (
      SELECT i."clientId" AS id FROM "Intervention" i JOIN r ON r."nature" = 'INTERVENTION' AND r."id" = i."id"
      UNION SELECT ch."clientId" FROM "Chantier" ch JOIN r ON r."nature" = 'CHANTIER' AND r."id" = ch."id"
      UNION SELECT cm."clientId" FROM "ContratMaintenance" cm JOIN r ON r."nature" = 'CONTRAT' AND r."id" = cm."id"
      UNION SELECT cr."clientId" FROM "ContratRecurrent" cr JOIN r ON r."nature" = 'CONTRAT_RECURRENT' AND r."id" = cr."id"
      UNION SELECT f."clientId" FROM "Facture" f JOIN "factures_rattachees_chaine_intervention"(intervention) fr ON fr."id" = f."id"
    )
    SELECT 1 FROM "GelConservation" g JOIN clients c ON c.id = g."clientId");
END $$;

-- Entrée du journal des chantiers gelée : la chaîne de son intervention est gelée, ou le client de l'une de ses autres
-- références (fiche client, affaire, contrat de maintenance, contrat récurrent, devis) l'est.
CREATE FUNCTION "journal_saisie_gelee"(intervention text, contrat text, contrat_recurrent text, chantier text, client text, devis text) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "GelConservation") THEN
    RETURN false;
  END IF;
  IF "chaine_intervention_gelee"(intervention) THEN
    RETURN true;
  END IF;
  RETURN EXISTS (SELECT 1 FROM "GelConservation" g WHERE g."clientId" IN (
    SELECT client
    UNION SELECT ch."clientId" FROM "Chantier" ch WHERE ch."id" = chantier
    UNION SELECT cm."clientId" FROM "ContratMaintenance" cm WHERE cm."id" = contrat
    UNION SELECT cr."clientId" FROM "ContratRecurrent" cr WHERE cr."id" = contrat_recurrent
    UNION SELECT d."clientId" FROM "Devis" d WHERE d."id" = devis));
END $$;

-- Envoi gelé : client du document envoyé ; pour un compte rendu, la chaîne de son intervention.
CREATE FUNCTION "envoi_document_gele"(facture text, devis text, contrat text, intervention text, chantier text) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "GelConservation") THEN
    RETURN false;
  END IF;
  IF "chaine_intervention_gelee"(intervention) THEN
    RETURN true;
  END IF;
  RETURN EXISTS (SELECT 1 FROM "GelConservation" g WHERE g."clientId" IN (
    SELECT f."clientId" FROM "Facture" f WHERE f."id" = facture
    UNION SELECT d."clientId" FROM "Devis" d WHERE d."id" = devis
    UNION SELECT cm."clientId" FROM "ContratMaintenance" cm WHERE cm."id" = contrat
    UNION SELECT ch."clientId" FROM "Chantier" ch WHERE ch."id" = chantier));
END $$;

-- Compte rendu échu, signé ou non (QN-962-1 A) : règle 1, comptée depuis la signature pour un compte rendu signé, depuis sa
-- création pour un compte rendu non signé (compte_rendu_signe_echu sert aux deux ; son nom est gardé) ; jamais pendant un gel
-- de sa chaîne.
CREATE OR REPLACE FUNCTION "compte_rendu_echu"(rapport text, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM "InterventionRapport" r LEFT JOIN "InterventionSignature" s ON s."rapportId" = r."id"
    WHERE r."id" = rapport
      AND "compte_rendu_signe_echu"(COALESCE(s."accepteLe", r."createdAt"), r."interventionId", maintenant)
      AND NOT "chaine_intervention_gelee"(r."interventionId"));
$$;

-- B3 du contrôle (lot C-a), étendu à tout compte rendu : le terme d'un compte rendu, signé ou non, lit le rattachement passé
-- d'un contrat récurrent dans les entrées de ce contrat de maintenance.
CREATE OR REPLACE FUNCTION "contrat_maintenance_retenu"(contrat text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT contrat IS NOT NULL AND EXISTS (
    SELECT 1 FROM "Intervention" m CROSS JOIN LATERAL "chaine_intervention"(m."id") c
    WHERE m."contratMaintenanceId" = contrat AND (
      EXISTS (SELECT 1 FROM "InterventionRapport" r WHERE r."interventionId" = c."id")
      OR EXISTS (SELECT 1 FROM "JournalSaisieChantier" j WHERE j."interventionId" = c."id" AND j."cible" IN ('INTERVENTION', 'INTERVENTION_SIGNATURE'))
      OR EXISTS (SELECT 1 FROM "EnvoiDocument" e WHERE e."interventionId" = c."id")));
$$;

-- Journal des chantiers : classement du lot C-a, inchangé, et jamais une entrée gelée. La fonction reçoit en plus les
-- références qui désignent un client (contrat récurrent, affaire, fiche client, devis).
DROP FUNCTION "journal_saisie_echue"(text, text, text, text, text, timestamp, timestamptz);
CREATE FUNCTION "journal_saisie_echue"(cible text, action text, cible_id text, intervention text, contrat text, contrat_recurrent text,
  chantier text, client text, devis text, cree timestamp, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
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
  END AND NOT "journal_saisie_gelee"(intervention, contrat, contrat_recurrent, chantier, client, devis);
$$;

-- Journal des factures : règle du lot B, et jamais pendant un gel du client de la facture.
CREATE OR REPLACE FUNCTION "journal_facture_echue"(facture text, action text, cree timestamp, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT "conservation_dix_ans_echue"(cree, maintenant)
    AND NOT (action = 'ANNULATION' AND EXISTS (
      SELECT 1 FROM "Facture" f WHERE f."id" = facture AND f."statut" = 'ANNULEE'
        AND NOT EXISTS (SELECT 1 FROM "Facture" a WHERE a."factureOrigineId" = f."id")))
    AND NOT "client_conservation_gele"((SELECT f."clientId" FROM "Facture" f WHERE f."id" = facture));
$$;

-- Journal des envois : un envoi de compte rendu suit désormais tout compte rendu de l'intervention, signé ou non ; un envoi
-- de rapport de chantier, tout compte rendu d'une intervention du chantier (QN-962-1 A) ; jamais un envoi gelé.
CREATE OR REPLACE FUNCTION "envoi_document_echu"(facture text, devis text, contrat text, intervention text, chantier text, envoye timestamptz, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT NOT "envoi_document_gele"(facture, devis, contrat, intervention, chantier) AND CASE
    WHEN COALESCE(facture, devis, contrat) IS NOT NULL
      THEN "conservation_dix_ans_echue"(envoye AT TIME ZONE 'UTC', maintenant)
    WHEN intervention IS NOT NULL
      THEN "chaine_intervention_echue"(intervention, maintenant)
        AND NOT EXISTS (SELECT 1 FROM "InterventionRapport" r WHERE r."interventionId" = intervention)
    WHEN chantier IS NOT NULL
      THEN "conservation_dix_ans_echue"(envoye AT TIME ZONE 'UTC', maintenant)
        AND NOT EXISTS (SELECT 1 FROM "Intervention" i JOIN "InterventionRapport" r ON r."interventionId" = i."id" WHERE i."chantierId" = chantier)
    ELSE false
  END;
$$;

-- Déclencheurs (noms et tables inchangés) : nouvel appel du journal des chantiers ; nouveau message du compte rendu.
CREATE OR REPLACE FUNCTION refuser_mutation_journal_saisie() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Le journal des chantiers, interventions et contrats est en ajout seul : une écriture ne se modifie pas.';
  END IF;
  IF NOT "journal_saisie_echue"(OLD."cible", OLD."action", OLD."cibleId", OLD."interventionId", OLD."contratMaintenanceId",
      OLD."contratRecurrentId", OLD."chantierId", OLD."clientId", OLD."devisId", OLD."createdAt") THEN
    RAISE EXCEPTION 'Le journal des chantiers, interventions et contrats est en ajout seul : une écriture ne se supprime qu''une fois sa durée de conservation échue.';
  END IF;
  RETURN OLD;
END $$;

CREATE OR REPLACE FUNCTION refuser_modification_compte_rendu_intervention() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Compte rendu d''intervention figé : ajout seul, aucune modification ; une correction passe par un nouveau compte rendu.';
  END IF;
  IF NOT "compte_rendu_echu"(OLD."id") THEN
    RAISE EXCEPTION 'Compte rendu d''intervention figé : ajout seul ; un compte rendu ne se supprime, avec sa signature, qu''une fois sa durée de conservation échue, et jamais pendant un gel en cas de litige.';
  END IF;
  RETURN OLD;
END $$;
