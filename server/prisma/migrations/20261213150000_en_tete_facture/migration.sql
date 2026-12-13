-- Lot FE-2c-1 : en-tête de la facture (cadrage FE-2c v2 du 13-12-2026 ; réponses Q9 A, Q10 A, Q11 A, Q12 A, Q1 A et QC2 A
-- de Nelson du 06-12-2026, lecture retenue, à confirmer). Aucun montant ne change : aucun calcul ne lit les colonnes
-- nouvelles.
--
-- Règle 4 de la méthode : aucune donnée réelle, aucune reprise. Les colonnes nouvelles sont nulles sur les pièces d'avant
-- le lot, et le restent. Aucune variable d'environnement.

-- 1. Colonnes nouvelles de la facture :
--   - `categorieOperation` (BT-23) : B, livraison de biens ; S, prestation de services ; M, les deux. Sur un brouillon, le
--     seul choix d'une facture aux natures de lignes mêlées ; à l'émission, la valeur déduite des lignes ou ce choix (Q9 A) ;
--   - `referenceAchat` (BT-13) : saisie facultative sur le brouillon ; 1 à 100 caractères, borne technique et non valeur
--     de la norme (choix MC-3, à confirmer) ;
--   - lieu d'exécution (BG-15, Q11 A ; lieu des travaux chez un particulier, QC2 A) : copie structurée du site de
--     l'affaire (`lieuExecutionAdresse` … `lieuExecutionCodePays`) ou texte de l'adresse d'un chantier
--     (`lieuExecutionTexte`), posée à l'émission, jamais les deux.
ALTER TABLE "Facture" ADD COLUMN "categorieOperation" TEXT,
ADD COLUMN "referenceAchat" TEXT,
ADD COLUMN "lieuExecutionAdresse" TEXT,
ADD COLUMN "lieuExecutionComplementAdresse" TEXT,
ADD COLUMN "lieuExecutionCodePostal" TEXT,
ADD COLUMN "lieuExecutionVille" TEXT,
ADD COLUMN "lieuExecutionCodePays" TEXT,
ADD COLUMN "lieuExecutionTexte" TEXT;

ALTER TABLE "Facture" ADD CONSTRAINT "Facture_categorieOperation_check" CHECK (
  "categorieOperation" IS NULL OR "categorieOperation" IN ('B', 'S', 'M')
);
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_referenceAchat_check" CHECK (
  "referenceAchat" IS NULL OR char_length("referenceAchat") BETWEEN 1 AND 100
);
-- Forme du code pays copié, comme Facture_clientSiteCodePays_check et ClientSite_codePays_check.
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_lieuExecutionCodePays_check" CHECK (
  "lieuExecutionCodePays" IS NULL OR "lieuExecutionCodePays" ~ '^[A-Z]{2}$'
);
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_lieuExecution_exclusif_check" CHECK (
  "lieuExecutionTexte" IS NULL OR "lieuExecutionAdresse" IS NULL
);

-- 2. Copies posées à l'émission (contrainte de FE-2a-2, migration 20261212130000_copies_identite_emission, réécrite) : les
-- six colonnes du lieu d'exécution rejoignent les copies nulles sur un brouillon ; le reste est inchangé. La catégorie, la
-- référence d'achat et la période restent modifiables sur un brouillon.
ALTER TABLE "Facture" DROP CONSTRAINT "Facture_copies_emission_check";
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_copies_emission_check" CHECK (
  CASE
    WHEN "statut" = 'BROUILLON' THEN "optionDebitsEmission" IS NULL AND "mentionRegularisation" IS NULL
      AND "clientTypeClient" IS NULL AND "clientSiren" IS NULL AND "clientSiret" IS NULL AND "clientTvaIntra" IS NULL
      AND "clientAdresseFacturationElectronique" IS NULL AND "clientSiteAdresse" IS NULL AND "clientSiteComplementAdresse" IS NULL
      AND "clientSiteCodePostal" IS NULL AND "clientSiteVille" IS NULL AND "clientSiteCodePays" IS NULL
      AND "paiementMoyenAttendu" IS NULL AND "paiementIban" IS NULL AND "paiementBic" IS NULL
      AND "lieuExecutionAdresse" IS NULL AND "lieuExecutionComplementAdresse" IS NULL AND "lieuExecutionCodePostal" IS NULL
      AND "lieuExecutionVille" IS NULL AND "lieuExecutionCodePays" IS NULL AND "lieuExecutionTexte" IS NULL
    WHEN "origine" = 'CONTRAT_RECURRENT' AND "type" = 'FACTURE' THEN "optionDebitsEmission" IS NOT NULL
    ELSE "mentionRegularisation" IS NULL
  END
);

-- 3. Période couverte et date de la prestation sur toute pièce (Q12 A, point tranché ; AVO-2 pour l'avoir). Contrainte de
-- K-1b-1 (migration 20261211120000_facture_echeance_contrat_recurrent) réécrite :
--   - facture d'échéance : inchangée, les trois colonnes obligatoires, début au plus tard à la fin ;
--   - toute autre pièce, avoir compris : les deux bornes vont par paire (toutes deux nulles ou toutes deux remplies, début
--     au plus tard à la fin) ; la date de la prestation peut être seule.
-- Facture_date_prestation_periode_check (la date tombe dans la période quand les trois sont remplies) reste tel quel.
ALTER TABLE "Facture" DROP CONSTRAINT "Facture_periode_check";
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_periode_check" CHECK (
  CASE WHEN "origine" = 'CONTRAT_RECURRENT' AND "type" = 'FACTURE'
    THEN "periodeDebut" IS NOT NULL AND "periodeFin" IS NOT NULL AND "datePrestation" IS NOT NULL AND "periodeDebut" <= "periodeFin"
    ELSE ("periodeDebut" IS NULL AND "periodeFin" IS NULL)
      OR ("periodeDebut" IS NOT NULL AND "periodeFin" IS NOT NULL AND "periodeDebut" <= "periodeFin")
  END
);

-- 4. Les huit colonnes nouvelles rejoignent les mentions et liens immuables hors brouillon (corps repris de la migration
-- 20261212130000_copies_identite_emission, avec les seules colonnes ajoutées).
CREATE OR REPLACE FUNCTION "interdire_modification_origine_facture_emise"() RETURNS trigger AS $$
BEGIN
  IF OLD."statut" <> 'BROUILLON' AND NEW."statut" = 'BROUILLON' THEN
    RAISE EXCEPTION 'Une facture émise ne redevient jamais brouillon.';
  END IF;
  IF OLD."statut" <> 'BROUILLON' AND (
    NEW."origine" IS DISTINCT FROM OLD."origine" OR
    NEW."chantierId" IS DISTINCT FROM OLD."chantierId" OR
    NEW."interventionId" IS DISTINCT FROM OLD."interventionId" OR
    NEW."contratMaintenanceId" IS DISTINCT FROM OLD."contratMaintenanceId" OR
    NEW."motifHorsAffaire" IS DISTINCT FROM OLD."motifHorsAffaire" OR
    NEW."clientRaisonSociale" IS DISTINCT FROM OLD."clientRaisonSociale" OR
    NEW."clientAdresse" IS DISTINCT FROM OLD."clientAdresse" OR
    NEW."type" IS DISTINCT FROM OLD."type" OR
    NEW."factureOrigineId" IS DISTINCT FROM OLD."factureOrigineId" OR
    NEW."estAvoirAnnulation" IS DISTINCT FROM OLD."estAvoirAnnulation" OR
    NEW."mentionsLegalesVersionId" IS DISTINCT FROM OLD."mentionsLegalesVersionId" OR
    NEW."emisLe" IS DISTINCT FROM OLD."emisLe" OR
    NEW."identiteEmetteurId" IS DISTINCT FROM OLD."identiteEmetteurId" OR
    NEW."contratRecurrentId" IS DISTINCT FROM OLD."contratRecurrentId" OR
    NEW."echeanceDebut" IS DISTINCT FROM OLD."echeanceDebut" OR
    NEW."periodeDebut" IS DISTINCT FROM OLD."periodeDebut" OR
    NEW."periodeFin" IS DISTINCT FROM OLD."periodeFin" OR
    NEW."datePrestation" IS DISTINCT FROM OLD."datePrestation" OR
    NEW."mentionRegularisation" IS DISTINCT FROM OLD."mentionRegularisation" OR
    NEW."optionDebitsEmission" IS DISTINCT FROM OLD."optionDebitsEmission" OR
    NEW."clientTypeClient" IS DISTINCT FROM OLD."clientTypeClient" OR
    NEW."clientSiren" IS DISTINCT FROM OLD."clientSiren" OR
    NEW."clientSiret" IS DISTINCT FROM OLD."clientSiret" OR
    NEW."clientTvaIntra" IS DISTINCT FROM OLD."clientTvaIntra" OR
    NEW."clientAdresseFacturationElectronique" IS DISTINCT FROM OLD."clientAdresseFacturationElectronique" OR
    NEW."clientSiteAdresse" IS DISTINCT FROM OLD."clientSiteAdresse" OR
    NEW."clientSiteComplementAdresse" IS DISTINCT FROM OLD."clientSiteComplementAdresse" OR
    NEW."clientSiteCodePostal" IS DISTINCT FROM OLD."clientSiteCodePostal" OR
    NEW."clientSiteVille" IS DISTINCT FROM OLD."clientSiteVille" OR
    NEW."clientSiteCodePays" IS DISTINCT FROM OLD."clientSiteCodePays" OR
    NEW."paiementMoyenAttendu" IS DISTINCT FROM OLD."paiementMoyenAttendu" OR
    NEW."paiementIban" IS DISTINCT FROM OLD."paiementIban" OR
    NEW."paiementBic" IS DISTINCT FROM OLD."paiementBic" OR
    NEW."categorieOperation" IS DISTINCT FROM OLD."categorieOperation" OR
    NEW."referenceAchat" IS DISTINCT FROM OLD."referenceAchat" OR
    NEW."lieuExecutionAdresse" IS DISTINCT FROM OLD."lieuExecutionAdresse" OR
    NEW."lieuExecutionComplementAdresse" IS DISTINCT FROM OLD."lieuExecutionComplementAdresse" OR
    NEW."lieuExecutionCodePostal" IS DISTINCT FROM OLD."lieuExecutionCodePostal" OR
    NEW."lieuExecutionVille" IS DISTINCT FROM OLD."lieuExecutionVille" OR
    NEW."lieuExecutionCodePays" IS DISTINCT FROM OLD."lieuExecutionCodePays" OR
    NEW."lieuExecutionTexte" IS DISTINCT FROM OLD."lieuExecutionTexte"
  ) THEN
    RAISE EXCEPTION 'Les mentions et liens figés d’une facture émise sont immuables.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 5. Mentions légales : texte de l'indemnité forfaitaire pour frais de recouvrement (Q10 A), nul sur les versions
-- existantes ; exigé par l'API pour toute version nouvelle. Une version publiée ne change pas : la colonne rejoint le
-- déclencheur MentionsLegalesVersion_immutabilite_publiee (corps repris de la migration
-- 20261010120000_freeze_mentions_premiere_publication, avec la seule colonne ajoutée).
ALTER TABLE "MentionsLegalesVersion" ADD COLUMN "indemniteForfaitaire" TEXT;

CREATE OR REPLACE FUNCTION "interdire_modification_mentions_publiees"() RETURNS trigger AS $$
BEGIN
  IF OLD."publieeLe" IS NOT NULL AND (
    NEW."id" IS DISTINCT FROM OLD."id" OR
    NEW."version" IS DISTINCT FROM OLD."version" OR
    NEW."mentions" IS DISTINCT FROM OLD."mentions" OR
    NEW."cgv" IS DISTINCT FROM OLD."cgv" OR
    NEW."penalites" IS DISTINCT FROM OLD."penalites" OR
    NEW."escompte" IS DISTINCT FROM OLD."escompte" OR
    NEW."indemniteForfaitaire" IS DISTINCT FROM OLD."indemniteForfaitaire" OR
    NEW."publieeLe" IS DISTINCT FROM OLD."publieeLe"
  ) THEN
    RAISE EXCEPTION 'Une version légale publiée est immuable.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
