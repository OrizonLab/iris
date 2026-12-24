-- Lot K-5a-1 : abonnement porté par un devis (réponses de Nelson du 24-12-2026, issue #1033 : « Tout sur le devis,
-- signé » ; « Non, total et acompte à part »). Les conditions et les lignes de l'abonnement sont rangées à part des lignes
-- à prix unique (DevisLigne) : le total, l'acompte, les budgets et les heures vendues du chantier, la facture au temps passé
-- et la marge, qui lisent ces lignes et ce total, ne changent pas. Conditions et lignes reprennent les colonnes et les
-- contrôles d'un contrat récurrent de type ABONNEMENT et de ses lignes (ContratRecurrent, ContratRecurrentLigne), sans les
-- dates propres au contrat : la conversion du devis (lot K-5a-2) les recopiera.

CREATE TABLE "DevisAbonnement" (
  "id" TEXT NOT NULL,
  "devisId" TEXT NOT NULL,
  "periodiciteFacturationMois" INTEGER NOT NULL,
  "terme" TEXT NOT NULL,
  "dureeEngagementMois" INTEGER,
  "reconductionTacite" BOOLEAN,
  "dureeReconductionMois" INTEGER,
  "preavisMois" INTEGER NOT NULL,
  "tauxRemise" DECIMAL(5,2),
  "tauxAugmentation" DECIMAL(5,2) NOT NULL,
  "dateDebutPrevue" TIMESTAMP(3),
  CONSTRAINT "DevisAbonnement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DevisAbonnement_devisId_key" ON "DevisAbonnement"("devisId");
ALTER TABLE "DevisAbonnement" ADD CONSTRAINT "DevisAbonnement_devisId_fkey" FOREIGN KEY ("devisId") REFERENCES "Devis"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DevisAbonnement" ADD CONSTRAINT "DevisAbonnement_conditions_check" CHECK (
  "periodiciteFacturationMois" IN (1, 3, 6, 12)
  AND "terme" IN ('ECHU', 'A_ECHOIR')
  AND ("dureeEngagementMois" IS NULL OR "dureeEngagementMois" > 0)
  AND (("dureeEngagementMois" IS NULL) = ("reconductionTacite" IS NULL))
  AND (("dureeReconductionMois" IS NOT NULL) = ("reconductionTacite" IS TRUE))
  AND ("dureeReconductionMois" IS NULL OR "dureeReconductionMois" > 0)
  AND "preavisMois" >= 0
  AND "tauxAugmentation" >= 0 AND "tauxAugmentation" < 100
  AND ("tauxRemise" IS NULL OR ("tauxRemise" >= 0 AND "tauxRemise" < 100 AND "terme" = 'A_ECHOIR' AND "periodiciteFacturationMois" IN (3, 6, 12)))
  AND ("dateDebutPrevue" IS NULL OR "dateDebutPrevue" = date_trunc('day', "dateDebutPrevue"))
);

CREATE TABLE "DevisLigneAbonnement" (
  "id" TEXT NOT NULL,
  "devisAbonnementId" TEXT NOT NULL,
  "ordre" INTEGER NOT NULL,
  "designation" TEXT NOT NULL,
  "nature" TEXT NOT NULL,
  "quantite" DECIMAL(12,3) NOT NULL,
  "prixUnitaireHt" DECIMAL(12,2) NOT NULL,
  "prixPeriodeHt" DECIMAL(12,2),
  "tauxTva" DECIMAL(5,2) NOT NULL,
  "unite" TEXT,
  "reference" TEXT,
  "catalogueFamille" TEXT,
  "catalogueId" TEXT,
  CONSTRAINT "DevisLigneAbonnement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DevisLigneAbonnement_devisAbonnementId_ordre_key" ON "DevisLigneAbonnement"("devisAbonnementId", "ordre");
ALTER TABLE "DevisLigneAbonnement" ADD CONSTRAINT "DevisLigneAbonnement_devisAbonnementId_fkey" FOREIGN KEY ("devisAbonnementId") REFERENCES "DevisAbonnement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Nature d'une ligne de contrat récurrent (une main d'œuvre n'en est pas une) ; prix par mois ; TVA française (commun/tva.ts) ;
-- désignation et unité bornées comme sur une ligne de contrat récurrent ; une référence ne vient que d'une fiche du catalogue.
ALTER TABLE "DevisLigneAbonnement" ADD CONSTRAINT "DevisLigneAbonnement_ligne_check" CHECK (
  "nature" IN ('PRESTATION', 'ARTICLE')
  AND "ordre" >= 0
  AND "quantite" > 0
  AND "prixUnitaireHt" >= 0
  AND ("prixPeriodeHt" IS NULL OR "prixPeriodeHt" >= 0)
  AND "tauxTva" IN (0, 5.5, 10, 20)
  AND char_length("designation") BETWEEN 1 AND 500 AND "designation" = btrim("designation")
  AND ("unite" IS NULL OR (char_length("unite") BETWEEN 1 AND 40 AND "unite" = btrim("unite")))
  AND (("catalogueFamille" IS NULL AND "catalogueId" IS NULL AND "reference" IS NULL)
    OR ("catalogueFamille" IS NOT NULL AND "catalogueFamille" IN ('prestations', 'articles', 'equipements') AND "catalogueId" IS NOT NULL AND "reference" IS NOT NULL))
);

-- Prix d'une période saisi à la main : seulement sur un abonnement à échoir facturé par trimestre, semestre ou année, et au
-- plus le prix mensuel × le nombre de mois de la période (mêmes règles que figer_ligne_contrat_recurrent). Les conditions
-- d'un devis ne se modifient pas en place : l'API les remplace avec ses lignes (suppression puis création).
CREATE FUNCTION verifier_ligne_abonnement_devis() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  conditions RECORD;
BEGIN
  SELECT "terme", "periodiciteFacturationMois" INTO conditions FROM "DevisAbonnement" WHERE "id" = NEW."devisAbonnementId";
  IF NEW."prixPeriodeHt" IS NOT NULL THEN
    IF NOT (conditions."terme" = 'A_ECHOIR' AND conditions."periodiciteFacturationMois" IN (3, 6, 12)) THEN
      RAISE EXCEPTION 'Ligne d''abonnement du devis : le prix de la période ne se saisit que sur un abonnement à échoir facturé par trimestre, semestre ou année.';
    END IF;
    IF NEW."prixPeriodeHt" > NEW."prixUnitaireHt" * conditions."periodiciteFacturationMois" THEN
      RAISE EXCEPTION 'Ligne d''abonnement du devis : le prix de la période dépasse le prix mensuel multiplié par le nombre de mois de la période.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER devis_ligne_abonnement_verifiee BEFORE INSERT OR UPDATE ON "DevisLigneAbonnement"
FOR EACH ROW EXECUTE FUNCTION verifier_ligne_abonnement_devis();

-- Côté conditions, la même règle (comme figer_contrat_recurrent pour un contrat) : la périodicité et le terme ne changent pas
-- en place tant qu’une ligne porte un prix de période saisi, qui ne vaut que pour la périodicité et le terme où il a été saisi
-- (un prix saisi pour un an et gardé sur un trimestre dépasserait le prix mensuel × 3). L’API remplace l’abonnement avec ses
-- lignes ; ce déclencheur, nommé après devis_abonnement_fige_si_signe, joue après lui.
CREATE FUNCTION verifier_conditions_abonnement_devis() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."periodiciteFacturationMois" IS DISTINCT FROM OLD."periodiciteFacturationMois" OR NEW."terme" IS DISTINCT FROM OLD."terme")
     AND EXISTS (SELECT 1 FROM "DevisLigneAbonnement" WHERE "devisAbonnementId" = OLD."id" AND "prixPeriodeHt" IS NOT NULL) THEN
    RAISE EXCEPTION 'Abonnement du devis : une ligne porte un prix de période saisi ; la périodicité et le terme ne changent pas en place.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER devis_abonnement_verifie BEFORE UPDATE ON "DevisAbonnement"
FOR EACH ROW EXECUTE FUNCTION verifier_conditions_abonnement_devis();

-- Un devis signé est un document figé (règle 2), abonnement compris : ses conditions et ses lignes ne s'ajoutent, ne se
-- modifient ni ne se suppriment plus (comme figer_lignes_devis_signe pour ses lignes à prix unique).
CREATE FUNCTION figer_abonnement_devis_signe() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND EXISTS (SELECT 1 FROM "DevisSignature" WHERE "devisId" = OLD."devisId") THEN
    RAISE EXCEPTION 'Devis signé : son abonnement est figé, créez une nouvelle révision.';
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND EXISTS (SELECT 1 FROM "DevisSignature" WHERE "devisId" = NEW."devisId") THEN
    RAISE EXCEPTION 'Devis signé : son abonnement est figé, créez une nouvelle révision.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER devis_abonnement_fige_si_signe BEFORE INSERT OR UPDATE OR DELETE ON "DevisAbonnement"
FOR EACH ROW EXECUTE FUNCTION figer_abonnement_devis_signe();

CREATE FUNCTION figer_ligne_abonnement_devis_signe() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND EXISTS (
    SELECT 1 FROM "DevisAbonnement" a JOIN "DevisSignature" s ON s."devisId" = a."devisId" WHERE a."id" = OLD."devisAbonnementId"
  ) THEN
    RAISE EXCEPTION 'Devis signé : son abonnement est figé, créez une nouvelle révision.';
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND EXISTS (
    SELECT 1 FROM "DevisAbonnement" a JOIN "DevisSignature" s ON s."devisId" = a."devisId" WHERE a."id" = NEW."devisAbonnementId"
  ) THEN
    RAISE EXCEPTION 'Devis signé : son abonnement est figé, créez une nouvelle révision.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER devis_ligne_abonnement_figee_si_signe BEFORE INSERT OR UPDATE OR DELETE ON "DevisLigneAbonnement"
FOR EACH ROW EXECUTE FUNCTION figer_ligne_abonnement_devis_signe();

CREATE TRIGGER devis_abonnement_sans_vidage BEFORE TRUNCATE ON "DevisAbonnement" FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_devis();
CREATE TRIGGER devis_ligne_abonnement_sans_vidage BEFORE TRUNCATE ON "DevisLigneAbonnement" FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_devis();
