-- Facture d'une échéance d'un contrat récurrent (lot (k), sous-lot K-1b-1, option pour les débits K-1b-2 fondue ;
-- ordre de Nelson du 05-12-2026, bloc K-1b). L'échéancier reste calculé (contratsRecurrents/echeancier.ts) : seule
-- l'échéance facturée est stockée, ligne par ligne (EcheanceFacturee), avec ses montants figés à la création du
-- brouillon. La base garde « une période, une seule facture » (deux clés uniques), le figement des copies, la cohérence
-- entre la facture, ses lignes et ses échéances, et les gardes du registre (modification, ajout et clôture de ligne,
-- annulation), comme l'API. Aucune reprise de données (règle 4) ; aucune variable d'environnement.

-- 1. Facture : origine CONTRAT_RECURRENT, échéance facturée, mentions de période et copies figées à l'émission.
ALTER TABLE "Facture" ADD COLUMN "contratRecurrentId" TEXT,
ADD COLUMN "echeanceDebut" DATE,
ADD COLUMN "periodeDebut" DATE,
ADD COLUMN "periodeFin" DATE,
ADD COLUMN "datePrestation" DATE,
ADD COLUMN "mentionRegularisation" TEXT,
ADD COLUMN "optionDebitsEmission" TEXT;

ALTER TABLE "Facture" ADD CONSTRAINT "Facture_contratRecurrentId_fkey" FOREIGN KEY ("contratRecurrentId") REFERENCES "ContratRecurrent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Facture_contratRecurrentId_idx" ON "Facture"("contratRecurrentId");

-- Un seul rattachement par facture, contrat récurrent compris (contrainte de 20260909130000_add_facture_origine,
-- étendue) ; l'origine CONTRAT_RECURRENT porte, et elle seule, un contrat récurrent.
ALTER TABLE "Facture" DROP CONSTRAINT "Facture_origine_unique_check";
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_origine_unique_check" CHECK (
  (("chantierId" IS NOT NULL)::int + ("interventionId" IS NOT NULL)::int + ("contratMaintenanceId" IS NOT NULL)::int + ("contratRecurrentId" IS NOT NULL)::int)
  = CASE WHEN "origine" = 'HORS_AFFAIRE' THEN 0 ELSE 1 END
);
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_contrat_recurrent_check" CHECK (
  ("origine" = 'CONTRAT_RECURRENT') = ("contratRecurrentId" IS NOT NULL)
);

-- Premier jour de la période de l'échéancier facturée : une facture (jamais un avoir) d'un contrat récurrent le porte.
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_echeance_debut_check" CHECK (
  ("echeanceDebut" IS NOT NULL) = ("origine" = 'CONTRAT_RECURRENT' AND "type" = 'FACTURE')
);

-- Période couverte et date de la prestation : une facture d'échéance les porte toutes les trois ; un avoir et les
-- autres origines n'en portent pas, jusqu'à FE-2 qui les étendra (Q12 A). Garde-fou QK-R1 pour toute facture : la date
-- de la prestation tombe dans la période couverte (choix 15, le plus restrictif, à confirmer).
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_periode_check" CHECK (
  CASE WHEN "origine" = 'CONTRAT_RECURRENT' AND "type" = 'FACTURE'
    THEN "periodeDebut" IS NOT NULL AND "periodeFin" IS NOT NULL AND "datePrestation" IS NOT NULL AND "periodeDebut" <= "periodeFin"
    ELSE "periodeDebut" IS NULL AND "periodeFin" IS NULL AND "datePrestation" IS NULL
  END
);
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_date_prestation_periode_check" CHECK (
  "periodeDebut" IS NULL OR "periodeFin" IS NULL OR "datePrestation" IS NULL
  OR "datePrestation" BETWEEN "periodeDebut" AND "periodeFin"
);

-- Copies posées à l'émission (dans la mise à jour qui passe la facture à EMISE), figées ensuite : le réglage « Option
-- pour les débits » de la société (K-1b-2 ; NON_RENSEIGNE distingue le réglage vide), et le texte de la mention de
-- régularisation, jeton compris, si une ligne est régularisée. Aucune sur un brouillon ; l'option sur toute facture
-- d'échéance émise ; aucune sur un avoir ni une autre origine, jusqu'à FE-2.
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_option_debits_check" CHECK (
  "optionDebitsEmission" IS NULL OR "optionDebitsEmission" IN ('OUI', 'NON', 'NON_RENSEIGNE')
);
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_copies_emission_check" CHECK (
  CASE
    WHEN "statut" = 'BROUILLON' THEN "optionDebitsEmission" IS NULL AND "mentionRegularisation" IS NULL
    WHEN "origine" = 'CONTRAT_RECURRENT' AND "type" = 'FACTURE' THEN "optionDebitsEmission" IS NOT NULL
    ELSE "optionDebitsEmission" IS NULL AND "mentionRegularisation" IS NULL
  END
);

-- Une période, une seule facture non annulée (principe 6) : brouillons et factures à 0,00 € compris (K-1b Q6 f, A).
-- Le filtre sur le type est celui de FACTURE_VIVANTE (factures/repere.ts) : un avoir n'a pas d'échéance.
CREATE UNIQUE INDEX "Facture_echeance_contrat_recurrent_unique" ON "Facture" ("contratRecurrentId", "echeanceDebut")
  WHERE "type" = 'FACTURE' AND "statut" <> 'ANNULEE' AND "echeanceDebut" IS NOT NULL;

-- Le contrat récurrent et l'échéance d'une facture sont figés dès sa création, brouillon compris (le figement à
-- l'émission couvre le reste), sur le modèle de facture_temps_passe_figee.
CREATE FUNCTION figer_echeance_facture() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Le contrat récurrent et l''échéance d''une facture sont figés dès sa création.' USING ERRCODE = 'check_violation';
END;
$$;
CREATE TRIGGER facture_echeance_figee BEFORE UPDATE ON "Facture"
FOR EACH ROW
WHEN (OLD."contratRecurrentId" IS DISTINCT FROM NEW."contratRecurrentId" OR OLD."echeanceDebut" IS DISTINCT FROM NEW."echeanceDebut")
EXECUTE FUNCTION figer_echeance_facture();

-- Les colonnes nouvelles rejoignent les mentions et liens immuables hors brouillon (corps repris de la migration
-- 20261022120000_identite_emetteur_figee, avec les seules colonnes ajoutées).
CREATE OR REPLACE FUNCTION "interdire_modification_origine_facture_emise"() RETURNS trigger AS $$
BEGIN
  IF OLD."statut" <> 'BROUILLON' AND NEW."statut" = 'BROUILLON' THEN
    RAISE EXCEPTION 'Une facture émise ne redevient jamais brouillon.';
  END IF;
  IF OLD."statut" <> 'BROUILLON' AND (
    NEW."origine" IS DISTINCT FROM OLD."origine" OR
    NEW."chantierId" IS DISTINCT FROM OLD."chantierId" OR
    NEW."interventionId" IS DISTINCT FROM OLD."interventionId" OR
    NEW."contratMaintenanceId" IS DISTINCT FROM OLD."contratMaintenanceId" OR
    NEW."motifHorsAffaire" IS DISTINCT FROM OLD."motifHorsAffaire" OR
    NEW."clientRaisonSociale" IS DISTINCT FROM OLD."clientRaisonSociale" OR
    NEW."clientAdresse" IS DISTINCT FROM OLD."clientAdresse" OR
    NEW."type" IS DISTINCT FROM OLD."type" OR
    NEW."factureOrigineId" IS DISTINCT FROM OLD."factureOrigineId" OR
    NEW."estAvoirAnnulation" IS DISTINCT FROM OLD."estAvoirAnnulation" OR
    NEW."mentionsLegalesVersionId" IS DISTINCT FROM OLD."mentionsLegalesVersionId" OR
    NEW."emisLe" IS DISTINCT FROM OLD."emisLe" OR
    NEW."identiteEmetteurId" IS DISTINCT FROM OLD."identiteEmetteurId" OR
    NEW."contratRecurrentId" IS DISTINCT FROM OLD."contratRecurrentId" OR
    NEW."echeanceDebut" IS DISTINCT FROM OLD."echeanceDebut" OR
    NEW."periodeDebut" IS DISTINCT FROM OLD."periodeDebut" OR
    NEW."periodeFin" IS DISTINCT FROM OLD."periodeFin" OR
    NEW."datePrestation" IS DISTINCT FROM OLD."datePrestation" OR
    NEW."mentionRegularisation" IS DISTINCT FROM OLD."mentionRegularisation" OR
    NEW."optionDebitsEmission" IS DISTINCT FROM OLD."optionDebitsEmission"
  ) THEN
    RAISE EXCEPTION 'Les mentions et liens figés d’une facture émise sont immuables.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 2. Échéances facturées : une ligne par ligne de contrat et par période facturées, copiées de l'échéancier
-- (LigneEcheance) et de la ligne du contrat (quantité, unité, prix unitaire, base du prix ; prix annuel d'une ligne
-- régularisée, pour le repère {prix annuel} de la mention).
CREATE TABLE "EcheanceFacturee" (
    "id" TEXT NOT NULL,
    "contratRecurrentId" TEXT NOT NULL,
    "contratRecurrentLigneId" TEXT NOT NULL,
    "factureId" TEXT NOT NULL,
    "factureLigneId" TEXT NOT NULL,
    "periodeDebut" DATE NOT NULL,
    "periodeFin" DATE NOT NULL,
    "dateFacturationPrevue" DATE NOT NULL,
    "debut" DATE NOT NULL,
    "fin" DATE NOT NULL,
    "montantBaseHt" DECIMAL(12,2) NOT NULL,
    "remiseHt" DECIMAL(12,2) NOT NULL,
    "montantHt" DECIMAL(12,2) NOT NULL,
    "regularisation" BOOLEAN NOT NULL,
    "quantite" DECIMAL(12,3) NOT NULL,
    "unite" TEXT,
    "prixUnitaireHt" DECIMAL(12,2) NOT NULL,
    "periodePrix" TEXT NOT NULL,
    "prixAnnuelHt" DECIMAL(12,2),
    "annulee" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,

    CONSTRAINT "EcheanceFacturee_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EcheanceFacturee_factureLigneId_key" ON "EcheanceFacturee"("factureLigneId");
CREATE UNIQUE INDEX "EcheanceFacturee_factureId_contratRecurrentLigneId_key" ON "EcheanceFacturee"("factureId", "contratRecurrentLigneId");
CREATE INDEX "EcheanceFacturee_contratRecurrentId_periodeDebut_idx" ON "EcheanceFacturee"("contratRecurrentId", "periodeDebut");
CREATE INDEX "EcheanceFacturee_contratRecurrentLigneId_idx" ON "EcheanceFacturee"("contratRecurrentLigneId");

ALTER TABLE "EcheanceFacturee" ADD CONSTRAINT "EcheanceFacturee_contratRecurrentId_fkey" FOREIGN KEY ("contratRecurrentId") REFERENCES "ContratRecurrent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EcheanceFacturee" ADD CONSTRAINT "EcheanceFacturee_contratRecurrentLigneId_fkey" FOREIGN KEY ("contratRecurrentLigneId") REFERENCES "ContratRecurrentLigne"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EcheanceFacturee" ADD CONSTRAINT "EcheanceFacturee_factureId_fkey" FOREIGN KEY ("factureId") REFERENCES "Facture"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EcheanceFacturee" ADD CONSTRAINT "EcheanceFacturee_factureLigneId_fkey" FOREIGN KEY ("factureLigneId") REFERENCES "FactureLigne"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Une ligne et une période, une seule échéance facturée non annulée (clé par ligne, qui prépare l'option A de K-1b Q3).
CREATE UNIQUE INDEX "EcheanceFacturee_ligne_periode_unique" ON "EcheanceFacturee" ("contratRecurrentLigneId", "periodeDebut")
  WHERE NOT "annulee";

-- Montants positifs, base = net + remise ; jours couverts dans la période, date prévue dans la période ; prix annuel
-- posé si et seulement si la ligne est régularisée, sur une ligne à prix annuel ; copies de la ligne du contrat valides.
ALTER TABLE "EcheanceFacturee" ADD CONSTRAINT "EcheanceFacturee_montants_check" CHECK (
  "montantHt" >= 0 AND "remiseHt" >= 0 AND "montantBaseHt" = "montantHt" + "remiseHt"
);
ALTER TABLE "EcheanceFacturee" ADD CONSTRAINT "EcheanceFacturee_dates_check" CHECK (
  "periodeDebut" <= "debut" AND "debut" <= "fin" AND "fin" <= "periodeFin"
  AND "dateFacturationPrevue" BETWEEN "periodeDebut" AND "periodeFin"
);
ALTER TABLE "EcheanceFacturee" ADD CONSTRAINT "EcheanceFacturee_regularisation_check" CHECK (
  "regularisation" = ("prixAnnuelHt" IS NOT NULL) AND (NOT "regularisation" OR "periodePrix" = 'AN')
);
ALTER TABLE "EcheanceFacturee" ADD CONSTRAINT "EcheanceFacturee_prix_check" CHECK (
  "quantite" > 0 AND "prixUnitaireHt" >= 0 AND "periodePrix" IN ('MOIS', 'AN') AND ("prixAnnuelHt" IS NULL OR "prixAnnuelHt" >= 0)
);

-- Immuabilité : ni suppression, ni modification, sauf le passage de « annulee » de faux à vrai par le déclencheur de
-- l'avoir total ci-dessous (profondeur de déclencheur > 1), sans autre colonne changée ; ni vidage.
CREATE FUNCTION figer_echeance_facturee() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Une échéance facturée ne se supprime pas.' USING ERRCODE = 'check_violation';
  END IF;
  IF pg_trigger_depth() > 1 AND NOT OLD."annulee" AND NEW."annulee"
     AND (to_jsonb(NEW) - 'annulee') = (to_jsonb(OLD) - 'annulee') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Une échéance facturée ne se modifie pas : seul l''avoir total de sa facture la libère.' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER echeance_facturee_figee BEFORE UPDATE OR DELETE ON "EcheanceFacturee"
FOR EACH ROW EXECUTE FUNCTION figer_echeance_facturee();
CREATE TRIGGER echeance_facturee_sans_vidage BEFORE TRUNCATE ON "EcheanceFacturee"
FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_sans_suppression();

-- Avoir total : la facture passe à ANNULEE dans la transaction qui crée son avoir ; ses échéances sont libérées
-- (annulee = vrai) dans la même transaction. Un avoir partiel ne libère rien.
CREATE FUNCTION liberer_echeances_facture_annulee() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "EcheanceFacturee" SET "annulee" = true WHERE "factureId" = NEW."id" AND NOT "annulee";
  RETURN NULL;
END $$;
CREATE TRIGGER facture_annulee_libere_echeances AFTER UPDATE ON "Facture"
FOR EACH ROW
WHEN (OLD."statut" IS DISTINCT FROM NEW."statut" AND NEW."statut" = 'ANNULEE')
EXECUTE FUNCTION liberer_echeances_facture_annulee();

-- Cohérence, à la validation de la transaction : une échéance facturée ne se rattache qu'à une facture (type FACTURE)
-- d'origine CONTRAT_RECURRENT, du même contrat, dont l'échéance est sa période ; chaque ligne de cette facture a
-- exactement une échéance, d'une ligne de ce contrat ; la ligne de facture porte la quantité 1, un prix unitaire et un
-- total HT égaux au montant de l'échéance, et le taux de TVA de la ligne du contrat.
CREATE FUNCTION verifier_echeances_de_la_facture(facture_id TEXT) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  f RECORD;
BEGIN
  SELECT "id", "type", "origine", "contratRecurrentId", "echeanceDebut" INTO f FROM "Facture" WHERE "id" = facture_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF f."type" <> 'FACTURE' OR f."origine" <> 'CONTRAT_RECURRENT' THEN
    IF EXISTS (SELECT 1 FROM "EcheanceFacturee" WHERE "factureId" = f."id") THEN
      RAISE EXCEPTION 'Une échéance facturée ne se rattache qu''à une facture d''échéance d''un contrat récurrent.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "FactureLigne" WHERE "factureId" = f."id") THEN
    RAISE EXCEPTION 'Une facture d''échéance porte au moins une ligne.' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "FactureLigne" l
    WHERE l."factureId" = f."id" AND NOT EXISTS (SELECT 1 FROM "EcheanceFacturee" e WHERE e."factureLigneId" = l."id")
  ) THEN
    RAISE EXCEPTION 'Chaque ligne d''une facture d''échéance porte son échéance facturée.' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "EcheanceFacturee" e
    LEFT JOIN "FactureLigne" l ON l."id" = e."factureLigneId"
    LEFT JOIN "ContratRecurrentLigne" c ON c."id" = e."contratRecurrentLigneId"
    WHERE e."factureId" = f."id" AND (
      l."factureId" IS DISTINCT FROM f."id"
      OR e."contratRecurrentId" IS DISTINCT FROM f."contratRecurrentId"
      OR c."contratRecurrentId" IS DISTINCT FROM f."contratRecurrentId"
      OR e."periodeDebut" IS DISTINCT FROM f."echeanceDebut"
      OR l."quantite" IS DISTINCT FROM 1
      OR l."prixUnitaireHt" IS DISTINCT FROM e."montantHt"
      OR l."totalHt" IS DISTINCT FROM e."montantHt"
      OR l."tauxTva" IS DISTINCT FROM c."tauxTva"
    )
  ) THEN
    RAISE EXCEPTION 'Une échéance facturée ne concorde pas avec sa facture (contrat, période, quantité 1, prix et total égaux au montant de l''échéance, taux de TVA de la ligne du contrat).' USING ERRCODE = 'check_violation';
  END IF;
END $$;

CREATE FUNCTION verifier_echeances_facture_declencheur() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'Facture' THEN
    PERFORM verifier_echeances_de_la_facture(NEW."id");
  ELSE
    PERFORM verifier_echeances_de_la_facture(NEW."factureId");
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER echeance_facturee_coherente AFTER INSERT ON "EcheanceFacturee"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
EXECUTE FUNCTION verifier_echeances_facture_declencheur();
CREATE CONSTRAINT TRIGGER facture_echeances_coherentes AFTER INSERT OR UPDATE ON "Facture"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
WHEN (NEW."origine" = 'CONTRAT_RECURRENT' AND NEW."type" = 'FACTURE')
EXECUTE FUNCTION verifier_echeances_facture_declencheur();

-- Ligne d'une facture d'échéance : aucune ligne ne s'y ajoute une fois ses échéances écrites, aucune ne se modifie ni ne
-- s'y déplace (aucune route ne le fait) ; sa suppression est refusée par la clé étrangère de son échéance. Garde immédiat,
-- et non différé : un événement différé en attente sur "FactureLigne" interdirait, dans la même transaction, de suspendre
-- un garde de la table (ALTER TABLE … DISABLE TRIGGER, nettoyage des bases jetables de test).
CREATE FUNCTION garder_ligne_facture_echeance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM "EcheanceFacturee" WHERE "factureId" = NEW."factureId") THEN
      RAISE EXCEPTION 'Une facture d''échéance ne reçoit pas de nouvelle ligne.' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF EXISTS (SELECT 1 FROM "EcheanceFacturee" WHERE "factureLigneId" = OLD."id")
     OR (NEW."factureId" IS DISTINCT FROM OLD."factureId" AND EXISTS (SELECT 1 FROM "EcheanceFacturee" WHERE "factureId" = NEW."factureId")) THEN
    RAISE EXCEPTION 'La ligne d''une facture d''échéance ne se modifie pas.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER facture_ligne_echeance_figee BEFORE INSERT OR UPDATE ON "FactureLigne"
FOR EACH ROW EXECUTE FUNCTION garder_ligne_facture_echeance();

-- 3. Gardes du registre, en base, comme l'API (contratsRecurrents/facturation.ts) : défense pour une écriture SQL
-- directe. Déclencheurs distincts de ligne_contrat_recurrent_figee et de contrat_recurrent_fige.

-- Dernier jour du bloc civil (mois, trimestre, semestre ou année, selon la périodicité en mois) qui contient le jour :
-- même règle que `blocCivil` (echeancier.ts), sans fuseau (arithmétique de dates seules).
CREATE FUNCTION fin_bloc_civil(jour DATE, periodicite INT) RETURNS DATE LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT CASE WHEN x.premier + periodicite > 12 THEN make_date(x.annee, 12, 31)
              ELSE make_date(x.annee, x.premier + periodicite, 1) - 1 END
  FROM (SELECT extract(year FROM jour)::int AS annee,
               ((extract(month FROM jour)::int - 1) / periodicite) * periodicite + 1 AS premier) x
$$;

-- Ajout d'une ligne (option C de K-1b Q3, borne corrigée) : elle commence au plus tôt le lendemain de la fin du bloc
-- civil de la dernière période qui porte une échéance facturée du contrat. Clôture d'une ligne : pas avant la fin
-- de sa dernière échéance facturée (aucun montant négatif).
CREATE FUNCTION garder_ligne_contrat_recurrent_facturee() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  periodicite INT;
  borne DATE;
  derniere DATE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT "periodiciteFacturationMois" INTO periodicite FROM "ContratRecurrent" WHERE "id" = NEW."contratRecurrentId";
    SELECT fin_bloc_civil(max(e."periodeDebut"), periodicite) INTO borne
      FROM "EcheanceFacturee" e WHERE e."contratRecurrentId" = NEW."contratRecurrentId" AND NOT e."annulee";
    IF borne IS NOT NULL AND NEW."dateDebut"::date <= borne THEN
      RAISE EXCEPTION 'Ligne de contrat récurrent : le contrat est facturé jusqu''au % ; une ligne commence au plus tôt le lendemain.', to_char(borne, 'DD-MM-YYYY') USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."dateFin" IS NOT NULL AND NEW."dateFin" IS DISTINCT FROM OLD."dateFin" THEN
    SELECT max(e."fin") INTO derniere
      FROM "EcheanceFacturee" e WHERE e."contratRecurrentLigneId" = NEW."id" AND NOT e."annulee";
    IF derniere IS NOT NULL AND NEW."dateFin"::date < derniere THEN
      RAISE EXCEPTION 'Ligne de contrat récurrent : elle est facturée jusqu''au % ; sa date de fin ne peut pas être antérieure.', to_char(derniere, 'DD-MM-YYYY') USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ligne_contrat_recurrent_facturee BEFORE INSERT OR UPDATE ON "ContratRecurrentLigne"
FOR EACH ROW EXECUTE FUNCTION garder_ligne_contrat_recurrent_facturee();

-- Modification du contrat (K-1b Q6 b, option A, sans réponse) : refusée dès qu'une facture d'échéance existe sur le
-- contrat, brouillon compris, même annulée depuis. Annulation (K-1b Q6 c) : refusée tant qu'une échéance facturée non
-- annulée existe. La clôture (TERMINE) reste admise.
CREATE FUNCTION garder_contrat_recurrent_facture() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."libelle" IS DISTINCT FROM OLD."libelle"
      OR NEW."dateSignature" IS DISTINCT FROM OLD."dateSignature"
      OR NEW."periodiciteFacturationMois" IS DISTINCT FROM OLD."periodiciteFacturationMois"
      OR NEW."terme" IS DISTINCT FROM OLD."terme"
      OR NEW."dureeEngagementMois" IS DISTINCT FROM OLD."dureeEngagementMois"
      OR NEW."reconductionTacite" IS DISTINCT FROM OLD."reconductionTacite"
      OR NEW."tauxRemise" IS DISTINCT FROM OLD."tauxRemise")
     AND EXISTS (SELECT 1 FROM "Facture" WHERE "contratRecurrentId" = NEW."id" AND "type" = 'FACTURE') THEN
    RAISE EXCEPTION 'Contrat récurrent : il a une facture d''échéance ; il ne se modifie plus.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."statut" = 'ANNULE' AND OLD."statut" IS DISTINCT FROM 'ANNULE'
     AND EXISTS (SELECT 1 FROM "EcheanceFacturee" WHERE "contratRecurrentId" = NEW."id" AND NOT "annulee") THEN
    RAISE EXCEPTION 'Contrat récurrent : il a une facture d''échéance non annulée ; annulez-la d''abord par un avoir.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contrat_recurrent_facture BEFORE UPDATE ON "ContratRecurrent"
FOR EACH ROW EXECUTE FUNCTION garder_contrat_recurrent_facture();

-- 4. Texte de la mention de régularisation (K-1b Q2 reposée, sans réponse : option (c) de l'avis, forme proposée par
-- Claude Code, à confirmer). Réglé par l'administration (PUT /api/parametres), journalisé sous PARAMETRES. Repère
-- {prix annuel}, une fois au plus, remplacé à l'impression par le prix annuel figé de la ligne ; aucune autre accolade.
ALTER TABLE "Parametres" ADD COLUMN "mentionRegularisation" TEXT NOT NULL DEFAULT 'Régularisation de fin d’année (prix annuel : {prix annuel} HT)';
ALTER TABLE "Parametres" ADD CONSTRAINT "Parametres_mentionRegularisation_check" CHECK (
  char_length("mentionRegularisation") BETWEEN 1 AND 300
  AND "mentionRegularisation" !~ '[[:cntrl:]]'
  AND char_length("mentionRegularisation") - char_length(replace("mentionRegularisation", '{prix annuel}', '')) <= char_length('{prix annuel}')
  AND replace("mentionRegularisation", '{prix annuel}', '') !~ '[{}]'
);
