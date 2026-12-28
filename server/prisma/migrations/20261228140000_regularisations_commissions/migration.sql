-- Régularisations motivées des commissions (lot (i), sous-lot I-2b-2a ; cadrage d'I-2b, version 3, § 3.11, #1080, commentaire
-- 8145394636, et version 4, commentaire 8149529018). Réponse de Nelson du 27-12-2026 à Q-I-4 (« Arrêté, puis complément ou
-- correction ») : le super administrateur saisit, pour un commercial, un montant positif ou négatif avec un motif ; la
-- régularisation va au mois ouvert et l'arrêté de ce mois la fige sur le relevé. Tant que son mois est ouvert, elle s'annule une
-- fois, avec un motif ; elle ne se supprime jamais. Aucune reprise de données (règle 4 de la méthode).
-- 1. Régularisation : commercial et auteur (noms copiés), montant non nul au centime, motif, jour saisi, chantier et mois
-- d'origine facultatifs (chantier copié, sans clé étrangère : la trace ne dépend pas de la fiche), annulation, relevé qui la fige.
CREATE TABLE "RegularisationCommission" (
  "id" TEXT NOT NULL,
  "commercialId" TEXT NOT NULL,
  "commercialNom" TEXT NOT NULL,
  "montant" DECIMAL(12,2) NOT NULL,
  "motif" TEXT NOT NULL,
  "jour" DATE NOT NULL,
  "chantierId" TEXT,
  "chantierNom" TEXT,
  "moisOrigine" TEXT,
  "auteurId" TEXT NOT NULL,
  "auteurNom" TEXT NOT NULL,
  "creeLe" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "annuleeLe" TIMESTAMP(3),
  "annuleeParId" TEXT,
  "annuleeParNom" TEXT,
  "motifAnnulation" TEXT,
  "releveId" TEXT,
  CONSTRAINT "RegularisationCommission_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RegularisationCommission_montant_check" CHECK ("montant" <> 0),
  CONSTRAINT "RegularisationCommission_motif_check" CHECK (char_length(btrim("motif")) BETWEEN 1 AND 500),
  CONSTRAINT "RegularisationCommission_chantier_check" CHECK (("chantierId" IS NULL) = ("chantierNom" IS NULL)),
  CONSTRAINT "RegularisationCommission_mois_origine_check" CHECK ("moisOrigine" IS NULL OR "moisOrigine" ~ '^2[0-9]{3}-(0[1-9]|1[0-2])$'),
  CONSTRAINT "RegularisationCommission_annulation_check" CHECK (
    ("annuleeLe" IS NULL AND "annuleeParId" IS NULL AND "annuleeParNom" IS NULL AND "motifAnnulation" IS NULL)
    OR ("annuleeLe" IS NOT NULL AND "annuleeParId" IS NOT NULL AND "annuleeParNom" IS NOT NULL AND char_length(btrim("motifAnnulation")) BETWEEN 1 AND 500)
  )
);
CREATE INDEX "RegularisationCommission_commercialId_idx" ON "RegularisationCommission"("commercialId");
CREATE INDEX "RegularisationCommission_releveId_idx" ON "RegularisationCommission"("releveId");
ALTER TABLE "RegularisationCommission" ADD CONSTRAINT "RegularisationCommission_commercialId_fkey" FOREIGN KEY ("commercialId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RegularisationCommission" ADD CONSTRAINT "RegularisationCommission_auteurId_fkey" FOREIGN KEY ("auteurId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RegularisationCommission" ADD CONSTRAINT "RegularisationCommission_annuleeParId_fkey" FOREIGN KEY ("annuleeParId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RegularisationCommission" ADD CONSTRAINT "RegularisationCommission_releveId_fkey" FOREIGN KEY ("releveId") REFERENCES "ReleveCommission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2. Total des régularisations figé sur le relevé (montant dû = montant calculé au centime + régularisations non annulées ;
-- toujours positif ou nul, Q-I-21 « Refuser l'arrêté du mois »). Ajout de colonne : aucun déclencheur de ligne ne joue.
ALTER TABLE "ReleveCommission" ADD COLUMN "totalRegularisations" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- 3. Figé en base (règle 5) : jamais supprimée ni vidée ; une seule modification avant le figement pour l'annuler, une seule
-- pour la figer (relevé posé), le reste inchangé ; plus rien ensuite. Saisie toujours ouverte (aucun relevé à l'insertion) ;
-- figement sur le relevé de son commercial, au dernier arrêté (celui qui la fige) : un relevé figé ne gagne jamais une
-- régularisation d'un autre commercial ni d'un autre mois.
CREATE FUNCTION figer_regularisation_commission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."releveId" IS NOT NULL THEN
      RAISE EXCEPTION 'Une régularisation se saisit ouverte : son relevé est posé par l''arrêté de son mois.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Une régularisation des commissions ne se supprime pas.' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."releveId" IS NOT NULL THEN
    RAISE EXCEPTION 'Une régularisation figée par un arrêté ne se modifie pas.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id" OR NEW."commercialId" IS DISTINCT FROM OLD."commercialId" OR NEW."commercialNom" IS DISTINCT FROM OLD."commercialNom"
     OR NEW."montant" IS DISTINCT FROM OLD."montant" OR NEW."motif" IS DISTINCT FROM OLD."motif" OR NEW."jour" IS DISTINCT FROM OLD."jour"
     OR NEW."chantierId" IS DISTINCT FROM OLD."chantierId" OR NEW."chantierNom" IS DISTINCT FROM OLD."chantierNom" OR NEW."moisOrigine" IS DISTINCT FROM OLD."moisOrigine"
     OR NEW."auteurId" IS DISTINCT FROM OLD."auteurId" OR NEW."auteurNom" IS DISTINCT FROM OLD."auteurNom" OR NEW."creeLe" IS DISTINCT FROM OLD."creeLe" THEN
    RAISE EXCEPTION 'Une régularisation des commissions ne se modifie pas : seule son annulation motivée est permise.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."releveId" IS NULL THEN
    -- Annulation : une seule fois.
    IF OLD."annuleeLe" IS NOT NULL OR NEW."annuleeLe" IS NULL THEN
      RAISE EXCEPTION 'Une régularisation ne s''annule qu''une fois.' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW."annuleeLe" IS DISTINCT FROM OLD."annuleeLe" OR NEW."annuleeParId" IS DISTINCT FROM OLD."annuleeParId"
     OR NEW."annuleeParNom" IS DISTINCT FROM OLD."annuleeParNom" OR NEW."motifAnnulation" IS DISTINCT FROM OLD."motifAnnulation" THEN
    -- Figement : le relevé seul change.
    RAISE EXCEPTION 'Une régularisation se fige telle quelle.' USING ERRCODE = 'check_violation';
  ELSIF NOT EXISTS (
    SELECT 1 FROM "ReleveCommission" r JOIN "ArreteCommission" a ON a."id" = r."arreteId"
    WHERE r."id" = NEW."releveId" AND r."commercialId" = OLD."commercialId" AND a."mois" = (SELECT max("mois") FROM "ArreteCommission")
  ) THEN
    RAISE EXCEPTION 'Une régularisation se fige sur le relevé de son commercial, à l''arrêté de son mois.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER regularisation_commission_figee BEFORE INSERT OR UPDATE OR DELETE ON "RegularisationCommission" FOR EACH ROW EXECUTE FUNCTION figer_regularisation_commission();
CREATE TRIGGER regularisation_commission_sans_vidage BEFORE TRUNCATE ON "RegularisationCommission" FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_sans_suppression();
