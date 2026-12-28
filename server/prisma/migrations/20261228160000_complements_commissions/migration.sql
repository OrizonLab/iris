-- Compléments des affaires tardives (lot (i), sous-lot I-2b-2b ; cadrage d'I-2b, version 3, § 3.10, #1080, commentaire
-- 8145394636, et version 4, § 1, commentaire 8149529018). Réponse de Nelson du 27-12-2026 à Q-I-4 (« Arrêté, puis complément ou
-- correction ») : une affaire tardive (fait générateur, inchangé, dans un mois arrêté ou réputé arrêté) est payée au premier
-- mois ouvert par un complément cumulatif de son mois d'origine, jamais négatif, figé à l'arrêté qui le paie avec l'affaire.
-- Aucune reprise de données (règle 4 de la méthode).

-- 1. Ligne figée : source (affaire du mois, ou affaire tardive payée par un complément) et mois d'origine de l'affaire tardive
-- (#1103, montants N4 et N5 ; choix 9 de #1102). Ajout de colonnes : aucun déclencheur de ligne ne joue ; les lignes déjà
-- figées sont des affaires de leur mois.
ALTER TABLE "LigneArreteCommission" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'MOIS';
ALTER TABLE "LigneArreteCommission" ADD COLUMN "moisOrigine" TEXT;
ALTER TABLE "LigneArreteCommission" ADD CONSTRAINT "LigneArreteCommission_source_check" CHECK ("source" IN ('MOIS', 'COMPLEMENT'));
ALTER TABLE "LigneArreteCommission" ADD CONSTRAINT "LigneArreteCommission_mois_origine_check" CHECK (
  ("source" = 'MOIS' AND "moisOrigine" IS NULL)
  OR ("source" = 'COMPLEMENT' AND "moisOrigine" IS NOT NULL AND "moisOrigine" ~ '^2[0-9]{3}-(0[1-9]|1[0-2])$')
);
CREATE INDEX "LigneArreteCommission_moisOrigine_idx" ON "LigneArreteCommission"("moisOrigine");

-- 2. Complément d'un mois d'origine, figé sur le relevé de l'arrêté qui le paie : recalcul exact du mois d'origine avec ses
-- affaires tardives, montant calculé arrêté de ce mois (0 pour un mois réputé arrêté), compléments déjà figés pour lui, et
-- montant, jamais négatif : arrondi au centime du recalcul, moins les deux autres, au moins 0 (une affaire tardive en perte reste
-- dans le recalcul de son mois et réduit les compléments suivants de ce mois). Un mois d'origine, un complément par relevé.
CREATE TABLE "ComplementCommission" (
  "id" TEXT NOT NULL,
  "releveId" TEXT NOT NULL,
  "moisOrigine" TEXT NOT NULL,
  "statutOrigine" TEXT NOT NULL,
  "recalculExact" DECIMAL(65,30) NOT NULL,
  "montantArreteOrigine" DECIMAL(12,2) NOT NULL,
  "complementsAnterieurs" DECIMAL(12,2) NOT NULL,
  "montant" DECIMAL(12,2) NOT NULL,
  CONSTRAINT "ComplementCommission_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ComplementCommission_mois_origine_check" CHECK ("moisOrigine" ~ '^2[0-9]{3}-(0[1-9]|1[0-2])$'),
  CONSTRAINT "ComplementCommission_statut_origine_check" CHECK ("statutOrigine" IN ('ARRETE', 'REPUTE_ARRETE')),
  CONSTRAINT "ComplementCommission_montants_check" CHECK ("montant" >= 0 AND "montantArreteOrigine" >= 0 AND "complementsAnterieurs" >= 0 AND "recalculExact" >= 0)
);
CREATE UNIQUE INDEX "ComplementCommission_releveId_moisOrigine_key" ON "ComplementCommission"("releveId", "moisOrigine");
CREATE INDEX "ComplementCommission_moisOrigine_idx" ON "ComplementCommission"("moisOrigine");
ALTER TABLE "ComplementCommission" ADD CONSTRAINT "ComplementCommission_releveId_fkey" FOREIGN KEY ("releveId") REFERENCES "ReleveCommission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 3. Total des compléments figé sur le relevé (montant dû = montant calculé du mois au centime + compléments + régularisations
-- non annulées). Ajout de colonne : aucun déclencheur de ligne ne joue.
ALTER TABLE "ReleveCommission" ADD COLUMN "totalComplements" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "ReleveCommission" ADD CONSTRAINT "ReleveCommission_total_complements_check" CHECK ("totalComplements" >= 0);

-- 4. Figé en base (règle 5) : ni modification, ni suppression, ni vidage. Insertion sur un relevé du dernier arrêté (celui qui le
-- paie), pour un mois d'origine antérieur à ce mois ; une ligne de complément de même, et son mois d'origine a son complément sur
-- le même relevé (contrôle à la fin de la transaction, la ligne et le complément s'écrivant l'un après l'autre).
CREATE FUNCTION inserer_complement_commission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "ReleveCommission" r JOIN "ArreteCommission" a ON a."id" = r."arreteId"
    WHERE r."id" = NEW."releveId" AND a."mois" = (SELECT max("mois") FROM "ArreteCommission") AND NEW."moisOrigine" < a."mois"
  ) THEN
    RAISE EXCEPTION 'Un complément se fige sur un relevé de l''arrêté qui le paie, pour un mois d''origine antérieur.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER complement_commission_insertion BEFORE INSERT ON "ComplementCommission" FOR EACH ROW EXECUTE FUNCTION inserer_complement_commission();
CREATE TRIGGER complement_commission_fige BEFORE UPDATE OR DELETE ON "ComplementCommission" FOR EACH ROW EXECUTE FUNCTION figer_arrete_commission();
CREATE TRIGGER complement_commission_sans_vidage BEFORE TRUNCATE ON "ComplementCommission" FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_sans_suppression();

CREATE FUNCTION inserer_ligne_complement_commission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."source" = 'COMPLEMENT' AND NOT EXISTS (
    SELECT 1 FROM "ReleveCommission" r JOIN "ArreteCommission" a ON a."id" = r."arreteId"
    WHERE r."id" = NEW."releveId" AND a."mois" = (SELECT max("mois") FROM "ArreteCommission") AND NEW."moisOrigine" < a."mois"
  ) THEN
    RAISE EXCEPTION 'Une affaire tardive se fige sur un relevé de l''arrêté qui la paie, avec un mois d''origine antérieur.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ligne_arrete_commission_complement BEFORE INSERT ON "LigneArreteCommission" FOR EACH ROW EXECUTE FUNCTION inserer_ligne_complement_commission();

CREATE FUNCTION controler_ligne_complement_commission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "ComplementCommission" c WHERE c."releveId" = NEW."releveId" AND c."moisOrigine" = NEW."moisOrigine") THEN
    RAISE EXCEPTION 'Une affaire tardive figée a le complément de son mois d''origine sur le même relevé.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER ligne_arrete_commission_complement_present AFTER INSERT ON "LigneArreteCommission" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW."source" = 'COMPLEMENT') EXECUTE FUNCTION controler_ligne_complement_commission();
