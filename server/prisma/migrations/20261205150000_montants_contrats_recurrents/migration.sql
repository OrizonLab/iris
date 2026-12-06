-- Correctif des montants du registre et de l'échéancier des contrats récurrents (lot (k) ; message de Nelson du
-- 05-12-2026 : « L'année ne se compte plus au jour. »). Un abonnement a un prix de base mensuel et, à échoir et
-- facturé par trimestre, semestre ou année, une remise pour paiement d'avance ; le prix d'une période se saisit aussi
-- à la main, pour tomber sur un prix rond. Le calcul des montants reste dans l'échéancier (aucun montant dérivé
-- stocké). Aucune reprise de données (règle 4) : une ligne « par an » d'abonnement déjà en base (données de test)
-- reste telle quelle, et suit la règle de la maintenance à prix annuel.

-- Taux de remise pour paiement d'avance de la société, par périodicité de facturation (« Les trois taux de remise sont
-- des réglages de la société, vides par défaut (pas de valeur inventée). Ils préremplissent le contrat à sa
-- création. »). Pourcentages à deux décimales, d'au moins 0 et de moins de 100 ; vides, aucune remise n'est proposée.
ALTER TABLE "Parametres" ADD COLUMN     "tauxRemiseAnnuelle" DECIMAL(5,2),
ADD COLUMN     "tauxRemiseSemestrielle" DECIMAL(5,2),
ADD COLUMN     "tauxRemiseTrimestrielle" DECIMAL(5,2);
ALTER TABLE "Parametres" ADD CONSTRAINT "Parametres_tauxRemise_check"
  CHECK (("tauxRemiseTrimestrielle" IS NULL OR ("tauxRemiseTrimestrielle" >= 0 AND "tauxRemiseTrimestrielle" < 100))
    AND ("tauxRemiseSemestrielle" IS NULL OR ("tauxRemiseSemestrielle" >= 0 AND "tauxRemiseSemestrielle" < 100))
    AND ("tauxRemiseAnnuelle" IS NULL OR ("tauxRemiseAnnuelle" >= 0 AND "tauxRemiseAnnuelle" < 100)));

-- Remise pour paiement d'avance du contrat, appliquée à toutes ses lignes : seulement sur un abonnement à échoir
-- facturé par trimestre, semestre ou année (« Aucune remise en mensuel. » ; « La remise ne s'applique qu'au terme « à
-- échoir » (paiement d'avance), jamais à terme échu. » ; « La remise vaut pour les abonnements seulement, pas pour les
-- contrats de maintenance. »). Vide : sans remise.
ALTER TABLE "ContratRecurrent" ADD COLUMN     "tauxRemise" DECIMAL(5,2);
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_tauxRemise_check"
  CHECK ("tauxRemise" IS NULL OR ("tauxRemise" >= 0 AND "tauxRemise" < 100));
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_tauxRemise_remisable_check"
  CHECK ("tauxRemise" IS NULL OR ("type" = 'ABONNEMENT' AND "terme" = 'A_ECHOIR' AND "periodiciteFacturationMois" IN (3, 6, 12)));

-- Prix d'une période entière saisi à la main pour une unité (« Sur le contrat, le prix de la période reste modifiable à
-- la main pour tomber sur un prix rond. »), positif ou nul, au centime ; vide, la ligne suit la remise du contrat. Il
-- n'existe que sur une ligne d'un contrat remisable, borné par le prix mensuel × le nombre de mois de la période
-- (vérifié à l'insertion par le déclencheur ci-dessous).
ALTER TABLE "ContratRecurrentLigne" ADD COLUMN     "prixPeriodeHt" DECIMAL(12,2);
ALTER TABLE "ContratRecurrentLigne" ADD CONSTRAINT "ContratRecurrentLigne_prixPeriode_check"
  CHECK ("prixPeriodeHt" IS NULL OR "prixPeriodeHt" >= 0);

-- Lignes : en plus des gardes de K-1a-2, à l'insertion, une ligne d'abonnement n'a qu'un prix par mois (« Le choix
-- « par an » disparaît pour les abonnements. » ; le type du contrat est figé), et un prix de période saisi n'existe que
-- sur un contrat remisable, entre 0 et le prix mensuel × le nombre de mois de la période. Ce prix est figé comme le
-- reste de la ligne. Une ligne « par an » d'abonnement déjà en base n'est pas touchée (aucune reprise, règle 4).
CREATE OR REPLACE FUNCTION figer_ligne_contrat_recurrent() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  contrat RECORD;
BEGIN
  SELECT "statut", "dateDebut", "type", "terme", "periodiciteFacturationMois" INTO contrat
    FROM "ContratRecurrent" WHERE "id" = NEW."contratRecurrentId";
  IF contrat."statut" IS DISTINCT FROM 'ACTIF' THEN
    RAISE EXCEPTION 'Ligne de contrat récurrent : le contrat n''est pas actif.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."dateDebut" < contrat."dateDebut" THEN
      RAISE EXCEPTION 'Ligne de contrat récurrent : elle ne commence pas avant le contrat.';
    END IF;
    -- « AN » seulement : une valeur hors de MOIS et AN reste refusée par ContratRecurrentLigne_periodePrix_check, sous son nom.
    IF contrat."type" = 'ABONNEMENT' AND NEW."periodePrix" = 'AN' THEN
      RAISE EXCEPTION 'Ligne de contrat récurrent : le prix d''une ligne d''abonnement est mensuel.';
    END IF;
    IF NEW."prixPeriodeHt" IS NOT NULL THEN
      IF NOT (contrat."type" = 'ABONNEMENT' AND contrat."terme" = 'A_ECHOIR' AND contrat."periodiciteFacturationMois" IN (3, 6, 12)) THEN
        RAISE EXCEPTION 'Ligne de contrat récurrent : le prix de la période ne se saisit que sur un abonnement à échoir facturé par trimestre, semestre ou année.';
      END IF;
      IF NEW."prixPeriodeHt" > NEW."prixUnitaireHt" * contrat."periodiciteFacturationMois" THEN
        RAISE EXCEPTION 'Ligne de contrat récurrent : le prix de la période dépasse le prix mensuel multiplié par le nombre de mois de la période.';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."dateFin" IS NOT NULL THEN
    RAISE EXCEPTION 'Ligne de contrat récurrent déjà clôturée : elle ne se modifie plus.';
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."contratRecurrentId" IS DISTINCT FROM OLD."contratRecurrentId"
     OR NEW."ordre" IS DISTINCT FROM OLD."ordre"
     OR NEW."designation" IS DISTINCT FROM OLD."designation"
     OR NEW."nature" IS DISTINCT FROM OLD."nature"
     OR NEW."quantite" IS DISTINCT FROM OLD."quantite"
     OR NEW."prixUnitaireHt" IS DISTINCT FROM OLD."prixUnitaireHt"
     OR NEW."periodePrix" IS DISTINCT FROM OLD."periodePrix"
     OR NEW."prixPeriodeHt" IS DISTINCT FROM OLD."prixPeriodeHt"
     OR NEW."tauxTva" IS DISTINCT FROM OLD."tauxTva"
     OR NEW."unite" IS DISTINCT FROM OLD."unite"
     OR NEW."reference" IS DISTINCT FROM OLD."reference"
     OR NEW."catalogueFamille" IS DISTINCT FROM OLD."catalogueFamille"
     OR NEW."catalogueId" IS DISTINCT FROM OLD."catalogueId"
     OR NEW."dateDebut" IS DISTINCT FROM OLD."dateDebut"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Ligne de contrat récurrent : elle ne se réécrit pas ; seule sa date de fin se pose, une fois.';
  END IF;
  RETURN NEW;
END $$;

-- Contrat : en plus des gardes de K-1a-1 et K-1a-2, la périodicité et le terme ne changent plus tant qu'une ligne du
-- contrat, close ou non, porte un prix de période saisi à la main, sauf une ligne retirée sans aucun jour couvert
-- (date de fin la veille de sa date de début) : l'échéancier recalcule toutes les périodes depuis le début du contrat,
-- et un prix saisi pour une périodicité serait appliqué à une autre (R1 du contrôle de cohérence ; choix par défaut,
-- confirmé par Nelson le 06-12-2026 : pour changer, on annule le contrat et on en crée un autre).
CREATE OR REPLACE FUNCTION figer_contrat_recurrent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."statut" IN ('TERMINE', 'ANNULE') THEN
    RAISE EXCEPTION 'Contrat récurrent terminé ou annulé : il ne se modifie plus.';
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."clientId" IS DISTINCT FROM OLD."clientId"
     OR NEW."type" IS DISTINCT FROM OLD."type"
     OR NEW."dateDebut" IS DISTINCT FROM OLD."dateDebut"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Contrat récurrent : le client, le type et la date de début sont figés.';
  END IF;
  IF NEW."statut" = 'TERMINE' AND EXISTS (
    SELECT 1 FROM "ContratRecurrentLigne" WHERE "contratRecurrentId" = NEW."id" AND "dateFin" IS NULL
  ) THEN
    RAISE EXCEPTION 'Contrat récurrent : clôturez d''abord ses lignes.';
  END IF;
  IF (NEW."periodiciteFacturationMois" IS DISTINCT FROM OLD."periodiciteFacturationMois" OR NEW."terme" IS DISTINCT FROM OLD."terme")
     AND EXISTS (
       SELECT 1 FROM "ContratRecurrentLigne"
       WHERE "contratRecurrentId" = NEW."id" AND "prixPeriodeHt" IS NOT NULL
         AND ("dateFin" IS NULL OR "dateFin" >= "dateDebut")
     ) THEN
    RAISE EXCEPTION 'Contrat récurrent : une ligne porte un prix de période saisi à la main ; la périodicité et le terme ne changent plus.';
  END IF;
  RETURN NEW;
END $$;
