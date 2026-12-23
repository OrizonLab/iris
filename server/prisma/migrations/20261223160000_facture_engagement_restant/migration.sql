-- Lot K-3a-3a (issue #995) : facture unique de l'engagement restant d'un professionnel qui résilie avant le terme. Réponses
-- de Nelson du 23-12-2026 : « Une facture unique à la date d'effet » (06:48:04 UTC) et « Aussi pendant une reconduction »
-- (06:48:12 UTC) ; avis de l'expert-comptable sur le cadrage (RC-1 à RC-4) et contrôle du cadrage (B1 à B8).

-- 1. Résiliation notée avec la facturation jusqu'au terme : le choix et le terme (fin de la période, d'engagement ou
--    reconduite, qui contient la date d'effet), posés avec la résiliation et figés avec elle. Seule une résiliation
--    ordinaire, à l'initiative du client, d'un contrat dont le régime est « Non » (professionnel, exprès) l'admet ; le terme
--    est postérieur à la date d'effet. L'API refuse aussi un client particulier ou une entité publique et calcule le terme.
ALTER TABLE "ContratRecurrent" ADD COLUMN "resiliationJusquAuTerme" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ContratRecurrent" ADD COLUMN "resiliationTermeLe" TIMESTAMP(3);
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_resiliation_jusqu_au_terme_check" CHECK (
  ("resiliationTermeLe" IS NOT NULL) = "resiliationJusquAuTerme"
  AND (NOT "resiliationJusquAuTerme" OR (
    "resiliationEffetLe" IS NOT NULL AND "resiliationInitiative" = 'CLIENT' AND "resiliationNature" = 'ORDINAIRE'
    AND "regimeConsommateur" IS FALSE AND "resiliationTermeLe" > "resiliationEffetLe"))
);

-- Corps repris de 20261222230000_resiliation_contrat_recurrent, avec les deux colonnes ajoutées à la résiliation figée.
CREATE OR REPLACE FUNCTION garder_resiliation_contrat_recurrent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."resiliationEffetLe" IS NOT NULL AND NEW."resiliationEffetLe" IS NOT NULL
     AND (NEW."resiliationDemandeLe" IS DISTINCT FROM OLD."resiliationDemandeLe"
       OR NEW."resiliationInitiative" IS DISTINCT FROM OLD."resiliationInitiative"
       OR NEW."resiliationNature" IS DISTINCT FROM OLD."resiliationNature"
       OR NEW."resiliationEffetLe" IS DISTINCT FROM OLD."resiliationEffetLe"
       OR NEW."resiliationMotif" IS DISTINCT FROM OLD."resiliationMotif"
       OR NEW."resiliationNoteeParId" IS DISTINCT FROM OLD."resiliationNoteeParId"
       OR NEW."resiliationNoteeLe" IS DISTINCT FROM OLD."resiliationNoteeLe"
       OR NEW."resiliationJusquAuTerme" IS DISTINCT FROM OLD."resiliationJusquAuTerme"
       OR NEW."resiliationTermeLe" IS DISTINCT FROM OLD."resiliationTermeLe") THEN
    RAISE EXCEPTION 'Contrat récurrent : une résiliation notée ne se modifie pas ; annulez-la, puis notez-en une autre.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."resiliationEffetLe" IS NOT NULL
     AND (NEW."periodiciteFacturationMois" IS DISTINCT FROM OLD."periodiciteFacturationMois"
       OR NEW."terme" IS DISTINCT FROM OLD."terme"
       OR NEW."dureeEngagementMois" IS DISTINCT FROM OLD."dureeEngagementMois"
       OR NEW."reconductionTacite" IS DISTINCT FROM OLD."reconductionTacite"
       OR NEW."tauxRemise" IS DISTINCT FROM OLD."tauxRemise"
       OR NEW."preavisMois" IS DISTINCT FROM OLD."preavisMois"
       OR NEW."dureeReconductionMois" IS DISTINCT FROM OLD."dureeReconductionMois"
       OR NEW."regimeConsommateur" IS DISTINCT FROM OLD."regimeConsommateur") THEN
    RAISE EXCEPTION 'Contrat récurrent : une résiliation est notée ; ses options ne changent plus (annulez d''abord la résiliation).' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- 2. Facture de l'engagement restant : une facture (origine CONTRAT_RECURRENT) sans échéance de l'échéancier, marquée
--    `engagementRestant`, avec le texte de sa mention de résiliation (section 7 de l'avis), posés à la création et figés.
--    Son avoir porte la marque (sans la mention), pour recopier sa période et sa date de la prestation (AVO-2).
ALTER TABLE "Facture" ADD COLUMN "engagementRestant" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Facture" ADD COLUMN "mentionEngagementRestant" TEXT;
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_engagement_restant_check" CHECK (
  (NOT "engagementRestant" OR "origine" = 'CONTRAT_RECURRENT')
  AND ("mentionEngagementRestant" IS NOT NULL) = ("engagementRestant" AND "type" = 'FACTURE')
  AND ("mentionEngagementRestant" IS NULL OR char_length("mentionEngagementRestant") BETWEEN 1 AND 2000)
);
ALTER TABLE "Facture" DROP CONSTRAINT "Facture_echeance_debut_check";
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_echeance_debut_check" CHECK (
  ("echeanceDebut" IS NOT NULL) = ("origine" = 'CONTRAT_RECURRENT' AND "type" = 'FACTURE' AND NOT "engagementRestant")
);
-- Date de la prestation (RC-4 de l'avis) : la date d'effet, veille du premier jour de la période couverte (ou antérieure)
-- pour la facture de l'engagement restant et son avoir ; dans la période pour toute autre pièce (QK-R1, inchangé).
ALTER TABLE "Facture" DROP CONSTRAINT "Facture_date_prestation_periode_check";
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_date_prestation_periode_check" CHECK (
  "periodeDebut" IS NULL OR "periodeFin" IS NULL OR "datePrestation" IS NULL
  OR CASE WHEN "engagementRestant" THEN "datePrestation" < "periodeDebut"
          ELSE "datePrestation" BETWEEN "periodeDebut" AND "periodeFin" END
);
-- Une seule facture de l'engagement restant vivante par contrat (brouillon compris) ; après son avoir total ou l'abandon de
-- son brouillon, une autre se crée.
CREATE UNIQUE INDEX "Facture_engagement_restant_unique" ON "Facture" ("contratRecurrentId")
  WHERE "engagementRestant" AND "type" = 'FACTURE' AND "statut" NOT IN ('ANNULEE', 'ABANDONNEE');

CREATE FUNCTION figer_engagement_restant_facture() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La marque et la mention de l''engagement restant d''une facture sont figées dès sa création.' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER facture_engagement_restant_figee BEFORE UPDATE ON "Facture"
FOR EACH ROW
WHEN (OLD."engagementRestant" IS DISTINCT FROM NEW."engagementRestant" OR OLD."mentionEngagementRestant" IS DISTINCT FROM NEW."mentionEngagementRestant")
EXECUTE FUNCTION figer_engagement_restant_facture();

-- 3. Registre de l'engagement restant (RC-2 e de l'avis) : une ligne par ligne du contrat dont une période coupe ]date
--    d'effet ; terme], sommes des périodes arrondies période par période : premier jour non facturé, fin, net, base, remise et
--    montant brut. Net = brut s'il est positif (la ligne de facture lui est égale, quantité 1) ; sinon net nul et aucune ligne
--    de facture (rien à facturer pour cette ligne, RC-2 d). Copies de la ligne du contrat pour la sous-ligne imprimée.
CREATE TABLE "EngagementRestantFacture" (
    "id" TEXT NOT NULL,
    "factureId" TEXT NOT NULL,
    "factureLigneId" TEXT,
    "contratRecurrentId" TEXT NOT NULL,
    "contratRecurrentLigneId" TEXT NOT NULL,
    "debut" DATE NOT NULL,
    "fin" DATE NOT NULL,
    "montantBaseHt" DECIMAL(12,2) NOT NULL,
    "remiseHt" DECIMAL(12,2) NOT NULL,
    "montantBrutHt" DECIMAL(12,2) NOT NULL,
    "montantHt" DECIMAL(12,2) NOT NULL,
    "quantite" DECIMAL(12,3) NOT NULL,
    "unite" TEXT,
    "prixUnitaireHt" DECIMAL(12,2) NOT NULL,
    "periodePrix" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    CONSTRAINT "EngagementRestantFacture_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EngagementRestantFacture_factureLigneId_key" ON "EngagementRestantFacture"("factureLigneId");
CREATE UNIQUE INDEX "EngagementRestantFacture_factureId_contratRecurrentLigneId_key" ON "EngagementRestantFacture"("factureId", "contratRecurrentLigneId");
CREATE INDEX "EngagementRestantFacture_contratRecurrentId_idx" ON "EngagementRestantFacture"("contratRecurrentId");
CREATE INDEX "EngagementRestantFacture_contratRecurrentLigneId_idx" ON "EngagementRestantFacture"("contratRecurrentLigneId");
ALTER TABLE "EngagementRestantFacture" ADD CONSTRAINT "EngagementRestantFacture_factureId_fkey" FOREIGN KEY ("factureId") REFERENCES "Facture"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementRestantFacture" ADD CONSTRAINT "EngagementRestantFacture_factureLigneId_fkey" FOREIGN KEY ("factureLigneId") REFERENCES "FactureLigne"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementRestantFacture" ADD CONSTRAINT "EngagementRestantFacture_contratRecurrentId_fkey" FOREIGN KEY ("contratRecurrentId") REFERENCES "ContratRecurrent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementRestantFacture" ADD CONSTRAINT "EngagementRestantFacture_contratRecurrentLigneId_fkey" FOREIGN KEY ("contratRecurrentLigneId") REFERENCES "ContratRecurrentLigne"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EngagementRestantFacture" ADD CONSTRAINT "EngagementRestantFacture_montants_check" CHECK (
  ("factureLigneId" IS NOT NULL) = ("montantBrutHt" > 0)
  AND "montantHt" = GREATEST("montantBrutHt", 0)
  AND "montantBrutHt" = "montantBaseHt" - "remiseHt"
);
ALTER TABLE "EngagementRestantFacture" ADD CONSTRAINT "EngagementRestantFacture_dates_check" CHECK ("debut" <= "fin");
ALTER TABLE "EngagementRestantFacture" ADD CONSTRAINT "EngagementRestantFacture_prix_check" CHECK ("periodePrix" IN ('MOIS', 'AN'));

CREATE FUNCTION figer_engagement_restant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Une ligne du registre de l''engagement restant ne se supprime pas.' USING ERRCODE = 'check_violation';
  END IF;
  RAISE EXCEPTION 'Une ligne du registre de l''engagement restant ne se modifie pas.' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER engagement_restant_figee BEFORE UPDATE OR DELETE ON "EngagementRestantFacture"
FOR EACH ROW EXECUTE FUNCTION figer_engagement_restant();
CREATE TRIGGER engagement_restant_sans_vidage BEFORE TRUNCATE ON "EngagementRestantFacture"
FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_sans_suppression();

-- Cohérence, à la validation de la transaction : le registre ne se rattache qu'à une facture de l'engagement restant du même
-- contrat ; chaque ligne de cette facture a exactement une ligne du registre, d'une ligne de ce contrat, au net égal au prix
-- unitaire et au total HT de la ligne de facture (quantité 1), au taux de TVA de la ligne du contrat ; la facture porte au
-- moins une ligne.
CREATE FUNCTION verifier_engagement_restant_de_la_facture(facture_id TEXT) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  f RECORD;
BEGIN
  SELECT "id", "type", "origine", "contratRecurrentId", "engagementRestant" INTO f FROM "Facture" WHERE "id" = facture_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF NOT (f."engagementRestant" AND f."type" = 'FACTURE') THEN
    IF EXISTS (SELECT 1 FROM "EngagementRestantFacture" WHERE "factureId" = f."id") THEN
      RAISE EXCEPTION 'Le registre de l''engagement restant ne se rattache qu''à une facture de l''engagement restant.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "FactureLigne" WHERE "factureId" = f."id") THEN
    RAISE EXCEPTION 'Une facture de l''engagement restant porte au moins une ligne.' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "FactureLigne" l
    WHERE l."factureId" = f."id" AND NOT EXISTS (SELECT 1 FROM "EngagementRestantFacture" r WHERE r."factureLigneId" = l."id")
  ) THEN
    RAISE EXCEPTION 'Chaque ligne d''une facture de l''engagement restant porte sa ligne du registre.' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "EngagementRestantFacture" r
    LEFT JOIN "FactureLigne" l ON l."id" = r."factureLigneId"
    LEFT JOIN "ContratRecurrentLigne" c ON c."id" = r."contratRecurrentLigneId"
    WHERE r."factureId" = f."id" AND (
      r."contratRecurrentId" IS DISTINCT FROM f."contratRecurrentId"
      OR c."contratRecurrentId" IS DISTINCT FROM f."contratRecurrentId"
      OR (r."factureLigneId" IS NOT NULL AND (
        l."factureId" IS DISTINCT FROM f."id"
        OR l."quantite" IS DISTINCT FROM 1
        OR l."prixUnitaireHt" IS DISTINCT FROM r."montantHt"
        OR l."totalHt" IS DISTINCT FROM r."montantHt"
        OR l."tauxTva" IS DISTINCT FROM c."tauxTva"))
    )
  ) THEN
    RAISE EXCEPTION 'Une ligne du registre de l''engagement restant ne concorde pas avec sa facture (contrat, quantité 1, prix et total égaux au net, taux de TVA de la ligne du contrat).' USING ERRCODE = 'check_violation';
  END IF;
END $$;

CREATE FUNCTION verifier_engagement_restant_declencheur() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'Facture' THEN
    PERFORM verifier_engagement_restant_de_la_facture(NEW."id");
  ELSE
    PERFORM verifier_engagement_restant_de_la_facture(NEW."factureId");
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER engagement_restant_coherent AFTER INSERT ON "EngagementRestantFacture"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
EXECUTE FUNCTION verifier_engagement_restant_declencheur();
CREATE CONSTRAINT TRIGGER facture_engagement_restant_coherente AFTER INSERT OR UPDATE ON "Facture"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
WHEN (NEW."engagementRestant" AND NEW."type" = 'FACTURE')
EXECUTE FUNCTION verifier_engagement_restant_declencheur();

-- Ligne d'une facture de l'engagement restant : aucune ligne ne s'y ajoute une fois le registre écrit, aucune ne se modifie
-- ni ne s'y déplace, hors des colonnes de l'unité et du cas de TVA posées sur le brouillon et à l'émission (FE-2b), comme la
-- ligne d'une facture d'échéance (garder_ligne_facture_echeance).
CREATE FUNCTION garder_ligne_facture_engagement_restant() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  colonnes_fe2b CONSTANT text[] := ARRAY['unite', 'casTvaZeroId', 'uniteCode', 'tvaCategorie', 'tvaMotifCode', 'tvaMotifTexte', 'tvaMention'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM "EngagementRestantFacture" WHERE "factureId" = NEW."factureId") THEN
      RAISE EXCEPTION 'Une facture de l''engagement restant ne reçoit pas de nouvelle ligne.' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF (EXISTS (SELECT 1 FROM "EngagementRestantFacture" WHERE "factureLigneId" = OLD."id")
         AND (to_jsonb(NEW) - colonnes_fe2b) IS DISTINCT FROM (to_jsonb(OLD) - colonnes_fe2b))
     OR (NEW."factureId" IS DISTINCT FROM OLD."factureId" AND EXISTS (SELECT 1 FROM "EngagementRestantFacture" WHERE "factureId" = NEW."factureId")) THEN
    RAISE EXCEPTION 'La ligne d''une facture de l''engagement restant ne se modifie pas.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER facture_ligne_engagement_restant_figee BEFORE INSERT OR UPDATE ON "FactureLigne"
FOR EACH ROW EXECUTE FUNCTION garder_ligne_facture_engagement_restant();

-- La cohérence des échéances facturées (corps repris de 20261211120000_facture_echeance_contrat_recurrent) épargne la facture
-- de l'engagement restant, qui n'en porte aucune.
CREATE OR REPLACE FUNCTION verifier_echeances_de_la_facture(facture_id TEXT) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  f RECORD;
BEGIN
  SELECT "id", "type", "origine", "contratRecurrentId", "echeanceDebut", "engagementRestant" INTO f FROM "Facture" WHERE "id" = facture_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF f."type" <> 'FACTURE' OR f."origine" <> 'CONTRAT_RECURRENT' OR f."engagementRestant" THEN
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

-- 4. Gardes du contrat, comme l'API (contratsRecurrents/engagementRestant.ts) : tant qu'une facture de l'engagement restant
--    existe (brouillon compris, annulée comprise, abandonnée non), la résiliation ne s'annule plus et ne change plus, et aucune
--    ligne ne s'ajoute ; tant qu'elle est vivante (ni annulée ni abandonnée), le contrat ne s'annule pas. Avec le choix, une
--    ligne ne se clôt pas avant le terme (la clôture du contrat clôt les lignes ouvertes au terme).
CREATE FUNCTION garder_engagement_restant_contrat() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."resiliationEffetLe" IS NOT NULL
     AND (NEW."resiliationEffetLe" IS DISTINCT FROM OLD."resiliationEffetLe"
       OR NEW."resiliationJusquAuTerme" IS DISTINCT FROM OLD."resiliationJusquAuTerme"
       OR NEW."resiliationTermeLe" IS DISTINCT FROM OLD."resiliationTermeLe")
     AND EXISTS (SELECT 1 FROM "Facture" WHERE "contratRecurrentId" = OLD."id" AND "engagementRestant" AND "type" = 'FACTURE' AND "statut" <> 'ABANDONNEE') THEN
    RAISE EXCEPTION 'Contrat récurrent : l''engagement restant de sa résiliation est facturé ; la résiliation ne s''annule plus et ne change plus.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."statut" = 'ANNULE' AND OLD."statut" IS DISTINCT FROM 'ANNULE'
     AND EXISTS (SELECT 1 FROM "Facture" WHERE "contratRecurrentId" = NEW."id" AND "engagementRestant" AND "type" = 'FACTURE' AND "statut" NOT IN ('ANNULEE', 'ABANDONNEE')) THEN
    RAISE EXCEPTION 'Contrat récurrent : il a une facture de l''engagement restant non annulée ; abandonnez son brouillon, ou annulez par un avoir la facture émise.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contrat_recurrent_engagement_restant BEFORE UPDATE ON "ContratRecurrent"
FOR EACH ROW EXECUTE FUNCTION garder_engagement_restant_contrat();

CREATE FUNCTION garder_ligne_engagement_restant() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  jusqu_au_terme BOOLEAN;
  terme TIMESTAMP(3);
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM "Facture" WHERE "contratRecurrentId" = NEW."contratRecurrentId" AND "engagementRestant" AND "type" = 'FACTURE' AND "statut" <> 'ABANDONNEE') THEN
      RAISE EXCEPTION 'Ligne de contrat récurrent : l''engagement restant du contrat est facturé ; aucune ligne ne s''ajoute.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."dateFin" IS NOT NULL AND NEW."dateFin" IS DISTINCT FROM OLD."dateFin" THEN
    SELECT c."resiliationJusquAuTerme", c."resiliationTermeLe" INTO jusqu_au_terme, terme FROM "ContratRecurrent" c WHERE c."id" = NEW."contratRecurrentId";
    IF jusqu_au_terme AND NEW."dateFin" < terme THEN
      RAISE EXCEPTION 'Ligne de contrat récurrent : la résiliation est notée avec la facturation jusqu''au terme, le % ; une ligne ne se clôt pas avant.', to_char(terme, 'DD-MM-YYYY') USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ligne_contrat_recurrent_engagement_restant BEFORE INSERT OR UPDATE ON "ContratRecurrentLigne"
FOR EACH ROW EXECUTE FUNCTION garder_ligne_engagement_restant();

-- 5. Avoir de résiliation (lot K-3a-2b) : borne des sommes dues `borneLe`, le terme avec le choix, sinon la date d'effet
--    (B5 du contrôle du cadrage ; colonne nouvelle plutôt qu'un renommage de `effetLe`, § 2.6 de l'avis). Les crédits déjà
--    écrits (bases de test, règle 4) reçoivent leur date d'effet, déclencheur d'immuabilité suspendu pour cette seule copie.
ALTER TABLE "EcheanceCreditee" ADD COLUMN "borneLe" DATE;
ALTER TABLE "EcheanceCreditee" DISABLE TRIGGER echeance_creditee_figee;
UPDATE "EcheanceCreditee" SET "borneLe" = "effetLe";
ALTER TABLE "EcheanceCreditee" ENABLE TRIGGER echeance_creditee_figee;
ALTER TABLE "EcheanceCreditee" ALTER COLUMN "borneLe" SET NOT NULL;
ALTER TABLE "EcheanceCreditee" ADD CONSTRAINT "EcheanceCreditee_borne_check" CHECK ("borneLe" >= "effetLe");

-- Corps repris de 20261223120000_avoir_resiliation : l'échéance finit après la borne (et non plus la date d'effet), et la
-- borne est celle du contrat.
CREATE OR REPLACE FUNCTION verifier_echeance_creditee() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  e RECORD;
  effet DATE;
  borne DATE;
BEGIN
  SELECT ef."factureId", ef."contratRecurrentId", ef."fin", ef."montantHt", ef."annulee" INTO e
    FROM "EcheanceFacturee" ef WHERE ef."id" = NEW."echeanceFactureeId";
  SELECT c."resiliationEffetLe"::date, CASE WHEN c."resiliationJusquAuTerme" THEN c."resiliationTermeLe"::date ELSE c."resiliationEffetLe"::date END
    INTO effet, borne FROM "ContratRecurrent" c WHERE c."id" = e."contratRecurrentId";
  IF e."annulee" OR effet IS NULL OR effet IS DISTINCT FROM NEW."effetLe" OR borne IS DISTINCT FROM NEW."borneLe" OR e."fin" <= NEW."borneLe"
     OR NEW."montantDuHt" + NEW."montantCrediteHt" > e."montantHt" THEN
    RAISE EXCEPTION 'Une échéance créditée ne concorde pas avec son échéance facturée (non annulée, finie après la borne des sommes dues de la résiliation du contrat, crédit et dû dans son montant).' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."avoirId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "Facture" a JOIN "FactureLigne" l ON l."factureId" = a."id"
     WHERE a."id" = NEW."avoirId" AND l."id" = NEW."avoirLigneId" AND a."type" = 'AVOIR' AND NOT a."estAvoirAnnulation"
       AND a."statut" = 'EMISE' AND a."factureOrigineId" = e."factureId" AND l."totalHt" = NEW."montantCrediteHt"
  ) THEN
    RAISE EXCEPTION 'Une échéance créditée se rattache à une ligne d''un avoir partiel émis de sa facture, au montant crédité.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

-- Corps repris de 20261223120000_avoir_resiliation : une échéance créditée compte pour la borne notée avec le crédit.
CREATE OR REPLACE FUNCTION garder_ligne_contrat_recurrent_facturee() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  borne DATE;
  derniere DATE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT max(e."periodeDebut")::date INTO borne
      FROM "EcheanceFacturee" e WHERE e."contratRecurrentId" = NEW."contratRecurrentId" AND NOT e."annulee";
    IF borne IS NOT NULL AND NEW."dateDebut"::date < borne THEN
      RAISE EXCEPTION 'Ligne de contrat récurrent : le contrat est facturé pour la période qui commence le % ; une ligne nouvelle commence au plus tôt ce jour-là.', to_char(borne, 'DD-MM-YYYY') USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."dateFin" IS NOT NULL AND NEW."dateFin" IS DISTINCT FROM OLD."dateFin" THEN
    SELECT max(CASE WHEN c."id" IS NULL THEN e."fin" ELSE c."borneLe" END) INTO derniere
      FROM "EcheanceFacturee" e LEFT JOIN "EcheanceCreditee" c ON c."echeanceFactureeId" = e."id"
     WHERE e."contratRecurrentLigneId" = NEW."id" AND NOT e."annulee";
    IF derniere IS NOT NULL AND NEW."dateFin"::date < derniere THEN
      RAISE EXCEPTION 'Ligne de contrat récurrent : elle est facturée jusqu''au % ; sa date de fin ne peut pas être antérieure.', to_char(derniere, 'DD-MM-YYYY') USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
