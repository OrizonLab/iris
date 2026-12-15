-- Lot « contrats récurrents, suites », sous-lot CR-S3 : facture complémentaire d'une ligne ajoutée dans une période déjà
-- facturée (K-1b Q3, réponse A de Nelson du 13-12-2026, « Q3: A »). La règle devient « une ligne et une période, une
-- seule facture », au lieu de « une période, une facture ».
--
-- 1. L'index d'une seule facture non annulée ni abandonnée par période est retiré. L'intégrité repose sur l'index du
--    registre (EcheanceFacturee_ligne_periode_unique : une ligne et une période, une seule échéance facturée non annulée)
--    et sur la vérification différée de chaque facture d'échéance (verifier_echeances_de_la_facture : au moins une ligne,
--    chacune avec son échéance, de la période de la facture).
DROP INDEX "Facture_echeance_contrat_recurrent_unique";

-- 2. Ajout d'une ligne (remplace l'option C) : elle commence au plus tôt le premier jour de la dernière période qui porte
--    une échéance facturée non annulée du contrat ; sa part de cette période se facture par une facture complémentaire
--    (lecture restrictive de A, choix C4, à confirmer). Clôture d'une ligne : inchangée (pas avant la fin de sa dernière
--    échéance facturée, aucun montant négatif). Même règle que l'API (refusAjoutLigneFacturee, facturation.ts).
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
    SELECT max(e."fin") INTO derniere
      FROM "EcheanceFacturee" e WHERE e."contratRecurrentLigneId" = NEW."id" AND NOT e."annulee";
    IF derniere IS NOT NULL AND NEW."dateFin"::date < derniere THEN
      RAISE EXCEPTION 'Ligne de contrat récurrent : elle est facturée jusqu''au % ; sa date de fin ne peut pas être antérieure.', to_char(derniere, 'DD-MM-YYYY') USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- 3. La fin du bloc civil ne sert plus à la borne : la fonction, sans autre appelant, est retirée.
DROP FUNCTION fin_bloc_civil(DATE, INT);
