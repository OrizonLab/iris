-- Lot K-6c : location de matériel en propre, saisie comme un abonnement (réponse de Nelson du 25-12-2026 à Q-K6-4, « Oui,
-- comme un abonnement » ; conséquence affichée : « Les loyers se saisissent comme un abonnement, facturés en prestation de
-- services ; la location simple seulement, sans option d'achat. »). Réserve R-K6-1 de l'avis de l'expert-comptable sur le
-- cadrage de K-6 (#1049) : toute facture d'échéance d'une location en propre est en catégorie S, quelle que soit la nature
-- des lignes. Aucune donnée reprise (règle 4) : les abonnements existants restent sans la case.

-- 1. Case « Location de matériel en propre », réservée à l'abonnement.
ALTER TABLE "ContratRecurrent" ADD COLUMN "locationMateriel" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_location_materiel_check"
  CHECK ("locationMateriel" IS FALSE OR "type" = 'ABONNEMENT');

-- 2. La case se fige, comme les autres options, dès qu'une facture d'échéance non abandonnée existe (réponse de Nelson du
--    28-11-2026 à la question 12, « A »). Fonction reprise de 20261222210000_options_cycle_de_vie_contrat, à l'identique hors
--    la colonne ajoutée à la liste.
CREATE OR REPLACE FUNCTION garder_contrat_recurrent_facture() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."libelle" IS DISTINCT FROM OLD."libelle"
      OR NEW."dateSignature" IS DISTINCT FROM OLD."dateSignature"
      OR NEW."periodiciteFacturationMois" IS DISTINCT FROM OLD."periodiciteFacturationMois"
      OR NEW."terme" IS DISTINCT FROM OLD."terme"
      OR NEW."dureeEngagementMois" IS DISTINCT FROM OLD."dureeEngagementMois"
      OR NEW."reconductionTacite" IS DISTINCT FROM OLD."reconductionTacite"
      OR NEW."tauxRemise" IS DISTINCT FROM OLD."tauxRemise"
      OR NEW."preavisMois" IS DISTINCT FROM OLD."preavisMois"
      OR NEW."dureeReconductionMois" IS DISTINCT FROM OLD."dureeReconductionMois"
      OR NEW."regimeConsommateur" IS DISTINCT FROM OLD."regimeConsommateur"
      OR NEW."locationMateriel" IS DISTINCT FROM OLD."locationMateriel")
     AND EXISTS (SELECT 1 FROM "Facture" WHERE "contratRecurrentId" = NEW."id" AND "type" = 'FACTURE' AND "statut" <> 'ABANDONNEE') THEN
    RAISE EXCEPTION 'Contrat récurrent : il a une facture d''échéance ; il ne se modifie plus.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."statut" = 'ANNULE' AND OLD."statut" IS DISTINCT FROM 'ANNULE'
     AND EXISTS (SELECT 1 FROM "EcheanceFacturee" WHERE "contratRecurrentId" = NEW."id" AND NOT "annulee") THEN
    RAISE EXCEPTION 'Contrat récurrent : il a une facture d''échéance non annulée ; abandonnez son brouillon, ou annulez par un avoir la facture émise.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- 3. Catégorie d'une facture d'une location de matériel (R-K6-1) : ni « Livraison de biens » ni « Livraison de biens et
--    prestation de services », choisie sur le brouillon ou copiée à l'émission. Ses lignes naissent en nature PRESTATION, d'où
--    la proposition S (API) ; cette garde refuse aussi une émission qui retiendrait B ou M. Les avoirs, qui recopient la
--    catégorie de leur facture, n'y sont pas soumis. Règle fiscale gardée dans le code (règle permanente 1).
CREATE OR REPLACE FUNCTION garder_categorie_location_materiel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."type" = 'FACTURE' AND NEW."contratRecurrentId" IS NOT NULL AND NEW."categorieOperation" IN ('B', 'M')
     AND EXISTS (SELECT 1 FROM "ContratRecurrent" WHERE "id" = NEW."contratRecurrentId" AND "locationMateriel") THEN
    RAISE EXCEPTION 'Facture d''une location de matériel en propre : la catégorie d''opération est « Prestation de services ».' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "facture_categorie_location_materiel"
  BEFORE INSERT OR UPDATE OF "categorieOperation", "contratRecurrentId", "type" ON "Facture"
  FOR EACH ROW EXECUTE FUNCTION garder_categorie_location_materiel();
