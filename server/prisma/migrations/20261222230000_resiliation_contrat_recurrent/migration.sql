-- Lot K-3a-2a : résiliation d'un contrat récurrent, notée sur le contrat et annulable avant son effet (réponses de Nelson du
-- 22-12-2026 aux cartes de K-3, issue #995 : « Oui, motifs légaux compris », « Au jour près », « Oui, la date d'effet arrête
-- tout », « Avant l'effet, accord noté », « À la main », « Non, prix gelé à la résiliation »). Sept colonnes, toutes vides sans
-- résiliation ; une résiliation annulée les vide (son historique est au journal du contrat). « Jusqu'au terme » viendra avec
-- son propre sous-lot (questions posées à Nelson le 22-12-2026).

-- 1. Colonnes. Dates seules à minuit UTC, comme la date de début (C-13).
ALTER TABLE "ContratRecurrent"
  ADD COLUMN "resiliationDemandeLe" TIMESTAMP(3),
  ADD COLUMN "resiliationInitiative" TEXT,
  ADD COLUMN "resiliationNature" TEXT,
  ADD COLUMN "resiliationEffetLe" TIMESTAMP(3),
  ADD COLUMN "resiliationMotif" TEXT,
  ADD COLUMN "resiliationNoteeParId" TEXT,
  ADD COLUMN "resiliationNoteeLe" TIMESTAMP(3);

-- 2. Cohérence, sur la ligne même : toutes ou aucune ; listes fermées ; un motif légal n'est jamais à l'initiative de la
--    société ; la date d'effet (dernier jour du service, inclus) ne précède pas la veille du début ; elle ne précède pas la
--    réception de la résiliation (colonne « demande »), sauf pour une rétractation, dont elle ne suit pas la réception, ou la
--    veille du début si la rétractation est reçue plus tôt (avis de l'expert-comptable du 23-12-2026, R-1000-2 : rien n'est dû
--    sans demande expresse d'exécution anticipée) ; le défaut
--    d'information (L215-1) suppose une reconduction tacite ; motif de 3 à 500 caractères.
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_resiliation_complete_check"
  CHECK (num_nonnulls("resiliationDemandeLe", "resiliationInitiative", "resiliationNature", "resiliationEffetLe", "resiliationMotif",
    "resiliationNoteeParId", "resiliationNoteeLe") IN (0, 7));
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_resiliation_initiative_check"
  CHECK ("resiliationInitiative" IS NULL OR "resiliationInitiative" IN ('CLIENT', 'SOCIETE'));
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_resiliation_nature_check"
  CHECK ("resiliationNature" IS NULL
    OR ("resiliationNature" IN ('ORDINAIRE', 'DEFAUT_INFORMATION', 'RETRACTATION', 'FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT')
      AND ("resiliationNature" = 'ORDINAIRE' OR "resiliationInitiative" = 'CLIENT')));
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_resiliation_dates_check"
  CHECK ("resiliationEffetLe" IS NULL
    OR ("resiliationEffetLe" >= "dateDebut" - INTERVAL '1 day'
      AND (("resiliationNature" = 'RETRACTATION' AND "resiliationEffetLe" <= GREATEST("resiliationDemandeLe", "dateDebut" - INTERVAL '1 day'))
        OR ("resiliationNature" <> 'RETRACTATION' AND "resiliationEffetLe" >= "resiliationDemandeLe"))));
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_resiliation_defaut_information_check"
  CHECK ("resiliationNature" IS DISTINCT FROM 'DEFAUT_INFORMATION' OR "reconductionTacite" IS TRUE);
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_resiliation_motif_check"
  CHECK ("resiliationMotif" IS NULL OR char_length(btrim("resiliationMotif")) BETWEEN 3 AND 500);

-- 3. Une résiliation notée ne se modifie pas en place : elle s'annule (colonnes vidées) puis se note de nouveau. Tant qu'elle
--    est notée, les options de facturation, le préavis, la durée de reconduction et le régime ne changent pas (l'API refuse
--    aussi toute modification du contrat).
CREATE FUNCTION garder_resiliation_contrat_recurrent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."resiliationEffetLe" IS NOT NULL AND NEW."resiliationEffetLe" IS NOT NULL
     AND (NEW."resiliationDemandeLe" IS DISTINCT FROM OLD."resiliationDemandeLe"
       OR NEW."resiliationInitiative" IS DISTINCT FROM OLD."resiliationInitiative"
       OR NEW."resiliationNature" IS DISTINCT FROM OLD."resiliationNature"
       OR NEW."resiliationEffetLe" IS DISTINCT FROM OLD."resiliationEffetLe"
       OR NEW."resiliationMotif" IS DISTINCT FROM OLD."resiliationMotif"
       OR NEW."resiliationNoteeParId" IS DISTINCT FROM OLD."resiliationNoteeParId"
       OR NEW."resiliationNoteeLe" IS DISTINCT FROM OLD."resiliationNoteeLe") THEN
    RAISE EXCEPTION 'Contrat récurrent : une résiliation notée ne se modifie pas ; annulez-la, puis notez-en une autre.' USING ERRCODE = 'check_violation';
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
CREATE TRIGGER contrat_recurrent_resiliation BEFORE UPDATE ON "ContratRecurrent"
FOR EACH ROW EXECUTE FUNCTION garder_resiliation_contrat_recurrent();

-- 4. « Oui, la date d'effet arrête tout » : aucune ligne nouvelle ne commence après la date d'effet d'une résiliation notée.
--    Même règle que l'API (ajout d'une ligne ; augmentation non posée, prix gelé).
CREATE FUNCTION garder_ligne_apres_resiliation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  effet TIMESTAMP(3);
BEGIN
  SELECT c."resiliationEffetLe" INTO effet FROM "ContratRecurrent" c WHERE c."id" = NEW."contratRecurrentId";
  IF effet IS NOT NULL AND NEW."dateDebut" > effet THEN
    RAISE EXCEPTION 'Ligne de contrat récurrent : une résiliation prend effet le % ; aucune ligne ne commence après cette date.', to_char(effet, 'DD-MM-YYYY') USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ligne_contrat_recurrent_apres_resiliation BEFORE INSERT ON "ContratRecurrentLigne"
FOR EACH ROW EXECUTE FUNCTION garder_ligne_apres_resiliation();
