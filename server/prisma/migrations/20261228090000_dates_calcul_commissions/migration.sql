-- Lot (i), sous-lot I-2a-1 : dates du calcul des commissions (cadrage #1080, commentaires 8133709552 et 8133946390).

-- 1. Date d'effet au plus tôt le lendemain (réponse de Nelson du 27-12-2026 à Q-I-15, « Non, au plus tôt le lendemain ») : une
-- version, une attribution ou un retrait ne prend plus effet le jour même. Les fonctions de la migration 20261227100000 sont
-- redéfinies ; seule la comparaison de la date d'effet au jour de la société change (« < » devient « <= ») et le message le dit.
-- Les éléments datés du jour même enregistrés avant ce lot restent (règle 4 de la méthode).
CREATE OR REPLACE FUNCTION garder_version_plan_commercial() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Une version de plan commercial ne se modifie pas : créez une nouvelle version à partir d''une date à venir.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."dateEffet" <= "jour_plans_commerciaux"() THEN
      RAISE EXCEPTION 'Une version de plan commercial prend effet au plus tôt le lendemain.';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."dateEffet" <= "jour_plans_commerciaux"() THEN
    RAISE EXCEPTION 'Une version de plan commercial déjà en vigueur ou passée ne se supprime pas.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "VersionPlanCommercial" v WHERE v."planId" = OLD."planId" AND v."dateEffet" < OLD."dateEffet") THEN
    RAISE EXCEPTION 'La première version d''un plan commercial ne se supprime pas.';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION garder_attribution_plan_commercial() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Une attribution de plan commercial ne se modifie pas : attribuez un autre plan à partir d''une date à venir.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."dateEffet" <= "jour_plans_commerciaux"() THEN
      RAISE EXCEPTION 'Une attribution de plan commercial prend effet au plus tôt le lendemain.';
    END IF;
    IF NEW."planId" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "VersionPlanCommercial" v WHERE v."planId" = NEW."planId" AND v."dateEffet" <= NEW."dateEffet"
    ) THEN
      RAISE EXCEPTION 'Une attribution de plan commercial suit une version du plan déjà en vigueur à sa date.';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."dateEffet" <= "jour_plans_commerciaux"() THEN
    RAISE EXCEPTION 'Une attribution de plan commercial déjà en vigueur ou passée ne se supprime pas.';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

-- 2. Date de première clôture d'un chantier (règle 3 du cadrage, adoptée le 27-12-2026 : « comptée une fois, à la première
-- clôture (réouverture, date corrigée : sans effet) »). Posée par la base au premier passage à « Terminé », au jour de la
-- société à l'heure de la clôture (et non la date de fin saisie), puis jamais modifiée ni effacée, même à la réouverture. Un
-- chantier clos avant ce lot la garde vide : le calcul retient alors sa date de fin (aucune reprise, règle 4). À l'insertion,
-- une valeur fournie est gardée (restauration d'une sauvegarde) ; un chantier ne naît pas « Terminé » dans Iris.
ALTER TABLE "Chantier" ADD COLUMN "premiereClotureLe" DATE;

CREATE FUNCTION poser_premiere_cloture_chantier() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."premiereClotureLe" IS DISTINCT FROM OLD."premiereClotureLe" THEN
      RAISE EXCEPTION 'La date de première clôture d''un chantier est posée par la base à sa première clôture, puis ne change plus.';
    END IF;
    IF NEW."statut" = 'TERMINE' AND OLD."statut" IS DISTINCT FROM 'TERMINE' AND OLD."premiereClotureLe" IS NULL THEN
      NEW."premiereClotureLe" := "jour_plans_commerciaux"();
    END IF;
  ELSIF NEW."statut" = 'TERMINE' AND NEW."premiereClotureLe" IS NULL THEN
    NEW."premiereClotureLe" := "jour_plans_commerciaux"();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Chantier_premiere_cloture" BEFORE INSERT OR UPDATE ON "Chantier"
  FOR EACH ROW EXECUTE FUNCTION poser_premiere_cloture_chantier();

-- 3. Date de fin du contrat d'un commercial, préavis compris (réponse de Nelson du 27-12-2026 à Q-I-16, « Fin du contrat,
-- préavis compris ») : un fait générateur au plus tard ce jour-là ouvre une commission (sous-lot I-2a-2). Saisie à la
-- désactivation ou à la sortie des commerciaux, puis modifiée par le seul super administrateur ; effacée quand le compte
-- redevient actif et commercial (règles de l'API, server/src/domaines/utilisateurs/finContrat.ts).
ALTER TABLE "User" ADD COLUMN "dateFinContrat" DATE;
