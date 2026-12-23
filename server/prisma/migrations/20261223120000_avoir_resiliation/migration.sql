-- Lot K-3a-2b : part d'une période facturée au-delà de la date d'effet d'une résiliation, créditée (réserve R-1010-1 de
-- l'avis de l'expert-comptable sur #1010 ; avis de cadrage du 23-12-2026, RC-1 à RC-6 ; « La lister jusqu'à son avoir »,
-- réponse de Nelson du 22-12-2026 à 20:58:40 UTC). Une échéance facturée reste figée et non annulée : la trace du crédit est
-- une ligne à part, en ajout seul, par l'avoir de résiliation de sa facture (avoirId, avoirLigneId) ou sans avoir quand il
-- ne reste rien à créditer (avoirId nul, montant crédité nul ; Iris n'émet pas d'avoir à 0,00 €, réponse de Nelson du
-- 10-11-2026).

-- 1. Table.
CREATE TABLE "EcheanceCreditee" (
    "id" TEXT NOT NULL,
    "echeanceFactureeId" TEXT NOT NULL,
    "avoirId" TEXT,
    "avoirLigneId" TEXT,
    "effetLe" DATE NOT NULL,
    "montantDuHt" DECIMAL(12,2) NOT NULL,
    "montantCrediteHt" DECIMAL(12,2) NOT NULL,
    "cleEnvoi" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,

    CONSTRAINT "EcheanceCreditee_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EcheanceCreditee_echeanceFactureeId_key" ON "EcheanceCreditee"("echeanceFactureeId");
CREATE UNIQUE INDEX "EcheanceCreditee_avoirLigneId_key" ON "EcheanceCreditee"("avoirLigneId");
CREATE INDEX "EcheanceCreditee_avoirId_idx" ON "EcheanceCreditee"("avoirId");
CREATE INDEX "EcheanceCreditee_cleEnvoi_idx" ON "EcheanceCreditee"("cleEnvoi");
ALTER TABLE "EcheanceCreditee" ADD CONSTRAINT "EcheanceCreditee_echeanceFactureeId_fkey" FOREIGN KEY ("echeanceFactureeId") REFERENCES "EcheanceFacturee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EcheanceCreditee" ADD CONSTRAINT "EcheanceCreditee_avoirId_fkey" FOREIGN KEY ("avoirId") REFERENCES "Facture"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EcheanceCreditee" ADD CONSTRAINT "EcheanceCreditee_avoirLigneId_fkey" FOREIGN KEY ("avoirLigneId") REFERENCES "FactureLigne"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2. Montants : au centime, jamais négatifs ; avec un avoir, une ligne et un montant crédité positif ; sans avoir, ni ligne ni
--    montant crédité.
ALTER TABLE "EcheanceCreditee" ADD CONSTRAINT "EcheanceCreditee_montants"
  CHECK ("montantDuHt" >= 0 AND "montantCrediteHt" >= 0);
ALTER TABLE "EcheanceCreditee" ADD CONSTRAINT "EcheanceCreditee_avoir_ou_rien"
  CHECK (("avoirId" IS NOT NULL AND "avoirLigneId" IS NOT NULL AND "montantCrediteHt" > 0)
      OR ("avoirId" IS NULL AND "avoirLigneId" IS NULL AND "montantCrediteHt" = 0));

-- 3. En ajout seul : ni modification, ni suppression, ni vidage.
CREATE FUNCTION figer_echeance_creditee() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Une échéance créditée ne se supprime pas.' USING ERRCODE = 'check_violation';
  END IF;
  RAISE EXCEPTION 'Une échéance créditée ne se modifie pas.' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER echeance_creditee_figee BEFORE UPDATE OR DELETE ON "EcheanceCreditee"
FOR EACH ROW EXECUTE FUNCTION figer_echeance_creditee();
CREATE TRIGGER echeance_creditee_sans_vidage BEFORE TRUNCATE ON "EcheanceCreditee"
FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_sans_suppression();

-- 4. Cohérence, à la validation de la transaction : l'échéance n'est pas annulée et finit après la date d'effet notée, égale à
--    celle de son contrat ; le crédit et le dû ne dépassent pas son montant figé ; l'avoir est un avoir partiel émis de sa
--    facture, et la ligne d'avoir est à lui, au montant crédité.
CREATE FUNCTION verifier_echeance_creditee() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  e RECORD;
  effet DATE;
BEGIN
  SELECT ef."factureId", ef."contratRecurrentId", ef."fin", ef."montantHt", ef."annulee" INTO e
    FROM "EcheanceFacturee" ef WHERE ef."id" = NEW."echeanceFactureeId";
  SELECT c."resiliationEffetLe"::date INTO effet FROM "ContratRecurrent" c WHERE c."id" = e."contratRecurrentId";
  IF e."annulee" OR effet IS NULL OR effet IS DISTINCT FROM NEW."effetLe" OR e."fin" <= NEW."effetLe"
     OR NEW."montantDuHt" + NEW."montantCrediteHt" > e."montantHt" THEN
    RAISE EXCEPTION 'Une échéance créditée ne concorde pas avec son échéance facturée (non annulée, finie après la date d''effet de la résiliation du contrat, crédit et dû dans son montant).' USING ERRCODE = 'check_violation';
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
CREATE CONSTRAINT TRIGGER echeance_creditee_coherente AFTER INSERT ON "EcheanceCreditee"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION verifier_echeance_creditee();

-- 5. Une ligne finit au plus tôt à la fin de sa dernière échéance facturée non annulée ; pour une échéance créditée, à la date
--    d'effet notée avec le crédit (clôture admise après l'avoir de résiliation). Reprend la version de la migration
--    20261215210000_facture_complementaire_echeance, seule la fin d'une échéance créditée change.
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
    SELECT max(CASE WHEN c."id" IS NULL THEN e."fin" ELSE c."effetLe" END) INTO derniere
      FROM "EcheanceFacturee" e LEFT JOIN "EcheanceCreditee" c ON c."echeanceFactureeId" = e."id"
     WHERE e."contratRecurrentLigneId" = NEW."id" AND NOT e."annulee";
    IF derniere IS NOT NULL AND NEW."dateFin"::date < derniere THEN
      RAISE EXCEPTION 'Ligne de contrat récurrent : elle est facturée jusqu''au % ; sa date de fin ne peut pas être antérieure.', to_char(derniere, 'DD-MM-YYYY') USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- 6. Une fois une part créditée, la date d'effet de la résiliation ne change plus, ni ne s'efface (annulation de la résiliation
--    refusée) : la période raccourcie resterait sous-facturée.
CREATE FUNCTION garder_resiliation_creditee() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."resiliationEffetLe" IS NOT NULL AND NEW."resiliationEffetLe" IS DISTINCT FROM OLD."resiliationEffetLe"
     AND EXISTS (SELECT 1 FROM "EcheanceCreditee" c JOIN "EcheanceFacturee" e ON e."id" = c."echeanceFactureeId"
                  WHERE e."contratRecurrentId" = OLD."id") THEN
    RAISE EXCEPTION 'Contrat récurrent : une part facturée au-delà de la date d''effet de sa résiliation est créditée ; la résiliation ne s''annule plus et sa date d''effet ne change plus.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contrat_recurrent_resiliation_creditee BEFORE UPDATE ON "ContratRecurrent"
FOR EACH ROW EXECUTE FUNCTION garder_resiliation_creditee();
