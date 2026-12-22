-- Lot K-3a-1 : options du cycle de vie d'un contrat récurrent (réponses de Nelson du 22-12-2026 aux cartes de K-3, issue
-- #995). Trois colonnes, vides sur les contrats créés avant le lot (« non renseigné » ; aucune donnée reprise, règle 4) ;
-- l'API les exige à la création.

-- 1. Préavis de résiliation, en mois entiers, un seul pour les deux parties (« Saisi sur chaque contrat ») ; 0 : aucun
--    préavis. Borne haute : celle de l'API (paramètre engagementMaxMois).
ALTER TABLE "ContratRecurrent" ADD COLUMN "preavisMois" INTEGER;
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_preavis_check"
  CHECK ("preavisMois" IS NULL OR "preavisMois" >= 0);

-- 2. Durée de chaque reconduction tacite, en mois (« De 12 à 60 mois » : mêmes bornes que l'engagement, vérifiées par
--    l'API depuis les paramètres) ; seulement sur un contrat à reconduction tacite.
ALTER TABLE "ContratRecurrent" ADD COLUMN "dureeReconductionMois" INTEGER;
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_duree_reconduction_check"
  CHECK ("dureeReconductionMois" IS NULL OR ("reconductionTacite" IS TRUE AND "dureeReconductionMois" > 0));

-- 3. Client consommateur ou non-professionnel (droit de la consommation) : imposé pour un particulier, proposé pour une
--    association, au choix sinon (« Oui, association proposée » ; règle de l'API).
ALTER TABLE "ContratRecurrent" ADD COLUMN "regimeConsommateur" BOOLEAN;

-- 4. Les trois options se figent, comme les autres, dès qu'une facture d'échéance non abandonnée existe (réponse de Nelson
--    du 28-11-2026 à la question 12, « A »). Fonction reprise de 20261215180000_abandon_brouillon_echeance, à l'identique
--    hors les trois colonnes ajoutées à la liste.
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
      OR NEW."regimeConsommateur" IS DISTINCT FROM OLD."regimeConsommateur")
     AND EXISTS (SELECT 1 FROM "Facture" WHERE "contratRecurrentId" = NEW."id" AND "type" = 'FACTURE' AND "statut" <> 'ABANDONNEE') THEN
    RAISE EXCEPTION 'Contrat récurrent : il a une facture d''échéance ; il ne se modifie plus.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."statut" = 'ANNULE' AND OLD."statut" IS DISTINCT FROM 'ANNULE'
     AND EXISTS (SELECT 1 FROM "EcheanceFacturee" WHERE "contratRecurrentId" = NEW."id" AND NOT "annulee") THEN
    RAISE EXCEPTION 'Contrat récurrent : il a une facture d''échéance non annulée ; abandonnez son brouillon, ou annulez par un avoir la facture émise.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
