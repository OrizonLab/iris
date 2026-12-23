-- Lot K-3a-4 : correction motivée de la date d'effet d'une résiliation notée (réponse de Nelson du 23-12-2026 à 06:48:42 UTC,
-- « Oui, correction motivée », à la carte « Permettre de corriger une date d'effet de résiliation passée, saisie par erreur ? »).
-- Deux colonnes, réservées à la garde en base : l'horodatage et l'auteur de la dernière correction (le journal du contrat garde
-- chaque correction, avec son motif). Une résiliation notée ne se modifie toujours pas, sauf sa date d'effet et son terme quand
-- une correction les accompagne ; une annulation vide tout. Les gardes existantes restent : part créditée
-- (garder_resiliation_creditee) et facture de l'engagement restant (garder_engagement_restant_contrat).

ALTER TABLE "ContratRecurrent"
  ADD COLUMN "resiliationCorrigeeLe" TIMESTAMP(3),
  ADD COLUMN "resiliationCorrigeeParId" TEXT;

ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_resiliation_correction_check"
  CHECK (num_nonnulls("resiliationCorrigeeLe", "resiliationCorrigeeParId") IN (0, 2)
    AND ("resiliationCorrigeeLe" IS NULL OR ("resiliationEffetLe" IS NOT NULL AND "resiliationCorrigeeLe" > "resiliationNoteeLe")));

-- Corps repris de 20261223160000_facture_engagement_restant, avec la correction : la date d'effet et le terme ne changent que si
-- l'horodatage de la correction change en même temps, pour une valeur plus tardive ; les deux colonnes de la correction ne changent
-- qu'avec lui ; une résiliation nouvellement notée n'a pas de correction.
CREATE OR REPLACE FUNCTION garder_resiliation_contrat_recurrent() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  correction BOOLEAN := NEW."resiliationCorrigeeLe" IS NOT NULL
    AND (OLD."resiliationCorrigeeLe" IS NULL OR NEW."resiliationCorrigeeLe" > OLD."resiliationCorrigeeLe");
BEGIN
  IF OLD."resiliationEffetLe" IS NULL AND NEW."resiliationEffetLe" IS NOT NULL
     AND (NEW."resiliationCorrigeeLe" IS NOT NULL OR NEW."resiliationCorrigeeParId" IS NOT NULL) THEN
    RAISE EXCEPTION 'Contrat récurrent : une résiliation nouvellement notée n''a pas de correction.' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."resiliationEffetLe" IS NOT NULL AND NEW."resiliationEffetLe" IS NOT NULL
     AND (NEW."resiliationDemandeLe" IS DISTINCT FROM OLD."resiliationDemandeLe"
       OR NEW."resiliationInitiative" IS DISTINCT FROM OLD."resiliationInitiative"
       OR NEW."resiliationNature" IS DISTINCT FROM OLD."resiliationNature"
       OR NEW."resiliationMotif" IS DISTINCT FROM OLD."resiliationMotif"
       OR NEW."resiliationNoteeParId" IS DISTINCT FROM OLD."resiliationNoteeParId"
       OR NEW."resiliationNoteeLe" IS DISTINCT FROM OLD."resiliationNoteeLe"
       OR NEW."resiliationJusquAuTerme" IS DISTINCT FROM OLD."resiliationJusquAuTerme"
       OR ((NEW."resiliationEffetLe" IS DISTINCT FROM OLD."resiliationEffetLe"
         OR NEW."resiliationTermeLe" IS DISTINCT FROM OLD."resiliationTermeLe"
         OR NEW."resiliationCorrigeeLe" IS DISTINCT FROM OLD."resiliationCorrigeeLe"
         OR NEW."resiliationCorrigeeParId" IS DISTINCT FROM OLD."resiliationCorrigeeParId") AND NOT correction)) THEN
    RAISE EXCEPTION 'Contrat récurrent : une résiliation notée ne se modifie pas ; seule sa date d''effet se corrige, avec un motif.' USING ERRCODE = 'check_violation';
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
