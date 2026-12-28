-- Arrêté des commissions (lot (i), sous-lot I-2b-1 ; cadrage d'I-2b, version 3, #1080, commentaire 8145394636). Réponse de
-- Nelson du 27-12-2026 à Q-I-4 (« Arrêté, puis complément ou correction ») et règles 2, 5, 9 et 10 du corps de #1080 (Q-I-11,
-- « Oui, telles quelles ») : le super administrateur arrête un mois de commission pour tous les commerciaux ; le relevé est figé
-- (ajout seul, ni modification, ni suppression, ni vidage) ; une affaire figée ne compte plus ailleurs (règle 2). Aucune reprise
-- de données (règle 4 de la méthode).

-- 1. Arrêté d'un mois : clé, bornes figées (transitions, R-I2-6), fait générateur et jour de coupure appliqués, méthode de
-- répartition (R-I2b-4, R-1100-1), auteur (nom copié) et instant.
CREATE TABLE "ArreteCommission" (
  "id" TEXT NOT NULL,
  "mois" TEXT NOT NULL,
  "premierJour" DATE NOT NULL,
  "dernierJour" DATE NOT NULL,
  "faitGenerateur" TEXT NOT NULL,
  "jourCoupure" INTEGER,
  "methode" TEXT NOT NULL,
  "auteurId" TEXT NOT NULL,
  "auteurNom" TEXT NOT NULL,
  "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ArreteCommission_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ArreteCommission_mois_check" CHECK ("mois" ~ '^2[0-9]{3}-(0[1-9]|1[0-2])$'),
  CONSTRAINT "ArreteCommission_bornes_check" CHECK ("premierJour" <= "dernierJour"),
  CONSTRAINT "ArreteCommission_fait_generateur_check" CHECK ("faitGenerateur" IN ('COMMANDE', 'FIN_TRAVAUX', 'PAIEMENT_COMPLET')),
  CONSTRAINT "ArreteCommission_jour_coupure_check" CHECK ("jourCoupure" IS NULL OR "jourCoupure" BETWEEN 1 AND 28)
);
CREATE UNIQUE INDEX "ArreteCommission_mois_key" ON "ArreteCommission"("mois");
ALTER TABLE "ArreteCommission" ADD CONSTRAINT "ArreteCommission_auteurId_fkey" FOREIGN KEY ("auteurId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2. Relevé d'un commercial dans un arrêté : nom copié, date de fin du contrat appliquée, totaux, poids de la répartition,
-- versions (tranches copiées), objectifs et primes, commission exacte, montant dû (jamais négatif : Q-I-21, « Refuser l'arrêté
-- du mois », les régularisations d'I-2b-2 étant seules à pouvoir le rendre négatif).
CREATE TABLE "ReleveCommission" (
  "id" TEXT NOT NULL,
  "arreteId" TEXT NOT NULL,
  "commercialId" TEXT NOT NULL,
  "commercialNom" TEXT NOT NULL,
  "superAdmin" BOOLEAN NOT NULL,
  "dateFinContrat" DATE,
  "baseStandard" DECIMAL(65,30) NOT NULL,
  "baseReduite" DECIMAL(65,30) NOT NULL,
  "poidsStandard" DECIMAL(65,30) NOT NULL,
  "poidsReduit" DECIMAL(65,30) NOT NULL,
  "chiffreAffaires" DECIMAL(65,30) NOT NULL,
  "versions" JSONB NOT NULL,
  "objectifs" JSONB NOT NULL,
  "commissionExacte" DECIMAL(65,30) NOT NULL,
  "totalExact" DECIMAL(65,30) NOT NULL,
  "montantDu" DECIMAL(12,2) NOT NULL,
  CONSTRAINT "ReleveCommission_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReleveCommission_montant_du_check" CHECK ("montantDu" >= 0)
);
CREATE UNIQUE INDEX "ReleveCommission_arreteId_commercialId_key" ON "ReleveCommission"("arreteId", "commercialId");
CREATE INDEX "ReleveCommission_commercialId_idx" ON "ReleveCommission"("commercialId");
ALTER TABLE "ReleveCommission" ADD CONSTRAINT "ReleveCommission_arreteId_fkey" FOREIGN KEY ("arreteId") REFERENCES "ArreteCommission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReleveCommission" ADD CONSTRAINT "ReleveCommission_commercialId_fkey" FOREIGN KEY ("commercialId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 3. Ligne d'affaire figée : comptée (part exacte) ou listée sans montant (motif ; montant calculé par différence après la date
-- de fin du contrat, R-1096-3). Une affaire n'est figée qu'une fois (règle 2) : un chantier, une ligne.
CREATE TABLE "LigneArreteCommission" (
  "id" TEXT NOT NULL,
  "releveId" TEXT NOT NULL,
  "chantierId" TEXT NOT NULL,
  "chantierNom" TEXT NOT NULL,
  "devis" JSONB,
  "jourPlan" DATE NOT NULL,
  "faitGenerateur" TEXT NOT NULL,
  "jourFaitGenerateur" DATE NOT NULL,
  "versionId" TEXT,
  "planNom" TEXT,
  "bareme" TEXT NOT NULL,
  "nature" TEXT NOT NULL,
  "base" DECIMAL(65,30) NOT NULL,
  "chiffreAffaires" DECIMAL(65,30) NOT NULL,
  "detailBase" JSONB NOT NULL,
  "part" DECIMAL(65,30),
  "motifSansMontant" TEXT,
  "montantParDifference" DECIMAL(65,30),
  CONSTRAINT "LigneArreteCommission_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LigneArreteCommission_bareme_check" CHECK ("bareme" IN ('STANDARD', 'REDUIT')),
  CONSTRAINT "LigneArreteCommission_nature_check" CHECK ("nature" IN ('CA', 'MARGE')),
  CONSTRAINT "LigneArreteCommission_fait_generateur_check" CHECK ("faitGenerateur" IN ('COMMANDE', 'FIN_TRAVAUX', 'PAIEMENT_COMPLET')),
  CONSTRAINT "LigneArreteCommission_motif_check" CHECK ("motifSansMontant" IS NULL OR "motifSansMontant" IN ('SANS_PLAN', 'APRES_FIN_CONTRAT')),
  CONSTRAINT "LigneArreteCommission_part_ou_motif_check" CHECK (("part" IS NULL) = ("motifSansMontant" IS NOT NULL)),
  CONSTRAINT "LigneArreteCommission_version_check" CHECK (("part" IS NULL) OR ("versionId" IS NOT NULL)),
  CONSTRAINT "LigneArreteCommission_difference_check" CHECK ("montantParDifference" IS NULL OR "motifSansMontant" = 'APRES_FIN_CONTRAT')
);
CREATE UNIQUE INDEX "LigneArreteCommission_chantierId_key" ON "LigneArreteCommission"("chantierId");
CREATE INDEX "LigneArreteCommission_releveId_idx" ON "LigneArreteCommission"("releveId");
ALTER TABLE "LigneArreteCommission" ADD CONSTRAINT "LigneArreteCommission_releveId_fkey" FOREIGN KEY ("releveId") REFERENCES "ReleveCommission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LigneArreteCommission" ADD CONSTRAINT "LigneArreteCommission_chantierId_fkey" FOREIGN KEY ("chantierId") REFERENCES "Chantier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LigneArreteCommission" ADD CONSTRAINT "LigneArreteCommission_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "VersionPlanCommercial"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 4. Figé en base (règle 5 ; schéma des échéances créditées) : ni modification, ni suppression, ni vidage ; les versions et les
-- attributions de plans, que les relevés citent, ne se vident pas non plus (M9 du contrôle de cohérence d'I-2).
CREATE FUNCTION figer_arrete_commission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Un arrêté des commissions ne se supprime pas.' USING ERRCODE = 'check_violation';
  END IF;
  RAISE EXCEPTION 'Un arrêté des commissions ne se modifie pas.' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER arrete_commission_fige BEFORE UPDATE OR DELETE ON "ArreteCommission" FOR EACH ROW EXECUTE FUNCTION figer_arrete_commission();
CREATE TRIGGER releve_commission_fige BEFORE UPDATE OR DELETE ON "ReleveCommission" FOR EACH ROW EXECUTE FUNCTION figer_arrete_commission();
CREATE TRIGGER ligne_arrete_commission_figee BEFORE UPDATE OR DELETE ON "LigneArreteCommission" FOR EACH ROW EXECUTE FUNCTION figer_arrete_commission();
CREATE TRIGGER arrete_commission_sans_vidage BEFORE TRUNCATE ON "ArreteCommission" FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_sans_suppression();
CREATE TRIGGER releve_commission_sans_vidage BEFORE TRUNCATE ON "ReleveCommission" FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_sans_suppression();
CREATE TRIGGER ligne_arrete_commission_sans_vidage BEFORE TRUNCATE ON "LigneArreteCommission" FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_sans_suppression();
CREATE TRIGGER version_plan_commercial_sans_vidage BEFORE TRUNCATE ON "VersionPlanCommercial" FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_sans_suppression();
CREATE TRIGGER attribution_plan_commercial_sans_vidage BEFORE TRUNCATE ON "AttributionPlanCommercial" FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_sans_suppression();

-- 5. Conservation du journal des paramètres et des droits (cadrage d'I-2b v3, § 4 ; R-C6, QN-C6 A du 18-12-2026, « reclassement
-- au plus tard au cadrage du lot (i) ») : les entrées REMUNERATION et PRIME_COMMERCIAL sont gardées dix ans, règle (d), comme
-- celles des référentiels de facturation ; même liste que TYPES_JOURNAL_DIX_ANS (commun/journal-administration.ts).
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
  IF OLD."type" IN ('REMUNERATION', 'PRIME_COMMERCIAL') AND NOT "conservation_dix_ans_echue"(OLD."createdAt") THEN
    RAISE EXCEPTION 'Journal des paramètres et des droits : une entrée de la rémunération des commerciaux ne se supprime qu''au-delà de dix ans après la plus tardive de deux dates, le 31-12 de son année ou la clôture de l''exercice qui la contient, une fois cet exercice connu';
  END IF;
  IF OLD."type" = 'GEL_CONSERVATION' AND NOT "trace_gel_echue"(OLD."cibleId", OLD."createdAt") THEN
    RAISE EXCEPTION 'Journal des paramètres et des droits : une entrée d''un gel en cas de litige ne se supprime qu''au-delà de la durée des données sans lien comptable, comptée depuis le 31-12 de son année, et jamais tant que le client est gelé';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
