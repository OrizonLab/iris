-- Lot FE-2a-2 : copies figées des identités à l'émission (cadrage v3 du 12-12-2026 ; réponses Q1 A, Q2 A, Q4 A, Q12 A et Q13 A
-- de Nelson du 06-12-2026, lecture retenue, à confirmer ; avis de l'expert-comptable du 12-12-2026 sur P2, P3, les avoirs et le
-- bloc paiement). Une pièce émise garde, en colonnes, ce qu'elle a copié de la société, du client et de son site de
-- facturation : une modification ultérieure de la fiche ne la change pas. Le PDF ne change pas (Q12 A).
--
-- Règle 4 de la méthode : aucune donnée réelle, aucune reprise. Les colonnes nouvelles sont nulles pour les lignes existantes :
-- les pièces émises avant le lot gardent leurs copies d'avant (copies nulles), restent annulables par leur avoir total et
-- réglables. Aucune variable d'environnement.

-- 1. Identité de l'émetteur : SIREN (BT-30), code pays (BT-40) et adresse de réception des statuts (BT-34), copiés de la
-- société par copieIdentite (src/domaines/documents/identite.ts) et compris dans l'empreinte. Nuls pour les lignes d'avant
-- le lot, qui restent immuables (garde identite_emetteur_immuable) et gardent leurs pièces. IdentiteEmetteur_obligatoires_check
-- ne change pas : la table sert aussi aux signatures de devis, qui n'exigent pas ces données.
ALTER TABLE "IdentiteEmetteur" ADD COLUMN "siren" TEXT,
ADD COLUMN "codePays" TEXT,
ADD COLUMN "adresseReceptionStatuts" TEXT;

-- Code tel qu'il est saisi sur la société (DOM et Monaco compris, sans conversion : avis du 12-12-2026, P3) ; la base garde la
-- forme, comme CompanySettings_codePays_check.
ALTER TABLE "IdentiteEmetteur" ADD CONSTRAINT "IdentiteEmetteur_codePays_check" CHECK ("codePays" IS NULL OR "codePays" ~ '^[A-Z]{2}$');

-- 2. Copies du client et de son site de facturation, et bloc paiement, posés sur la pièce à son émission
-- (src/domaines/factures/copiesEmission.ts) :
--   - client* : fiche Client (type, SIREN, SIRET, TVA intracommunautaire, adresse électronique de facturation BT-49) ;
--   - clientSite* : site de facturation retenu (SITE_FACTURATION_ORDRE), le même que celui de l'adresse imprimée
--     (clientAdresse) : adresse structurée de BG-8, code pays BT-55 tel qu'il est saisi (avis du 12-12-2026, P2 et P3) ;
--   - paiement* : moyen de paiement attendu de la société (valeur d'Iris, sans code UNTDID 4461), et, pour un virement
--     seulement, son IBAN et son BIC ; sur une facture seulement (Q4 A ; aucun bloc paiement sur un avoir, question
--     FE-2a-2 Q4, option A sans réponse).
-- Un avoir recopie les copies du client de sa facture d'origine (question FE-2a-2 Q3, option A sans réponse).
ALTER TABLE "Facture" ADD COLUMN "clientTypeClient" TEXT,
ADD COLUMN "clientSiren" TEXT,
ADD COLUMN "clientSiret" TEXT,
ADD COLUMN "clientTvaIntra" TEXT,
ADD COLUMN "clientAdresseFacturationElectronique" TEXT,
ADD COLUMN "clientSiteAdresse" TEXT,
ADD COLUMN "clientSiteComplementAdresse" TEXT,
ADD COLUMN "clientSiteCodePostal" TEXT,
ADD COLUMN "clientSiteVille" TEXT,
ADD COLUMN "clientSiteCodePays" TEXT,
ADD COLUMN "paiementMoyenAttendu" TEXT,
ADD COLUMN "paiementIban" TEXT,
ADD COLUMN "paiementBic" TEXT;

-- Forme du code pays copié, comme ClientSite_codePays_check.
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_clientSiteCodePays_check" CHECK ("clientSiteCodePays" IS NULL OR "clientSiteCodePays" ~ '^[A-Z]{2}$');

-- 3. Copies posées à l'émission (contrainte de K-1b-1, migration 20261211120000_facture_echeance_contrat_recurrent, réécrite) :
--   - aucune copie sur un brouillon (inchangé, étendu aux copies du client et au bloc paiement) ;
--   - l'option pour les débits sur toute facture d'échéance émise (inchangé) ;
--   - le texte de la mention de régularisation nul hors facture d'échéance (inchangé) ;
--   - l'option pour les débits admise ou nulle sur toute autre pièce émise, facture ou avoir (Facture_option_debits_check,
--     inchangée, garde ses valeurs).
-- Une contrainte ne peut pas exiger les copies sur toute pièce émise : les pièces émises avant le lot les portent nulles
-- (règle 4), la contrainte échouerait sur une base qui en contient et refuserait leur annulation ou leur règlement. La copie
-- sur toute pièce émise après le lot est garantie par l'API (émission, annulation, avoir partiel ; choix par défaut 8 du
-- cadrage, à confirmer).
ALTER TABLE "Facture" DROP CONSTRAINT "Facture_copies_emission_check";
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_copies_emission_check" CHECK (
  CASE
    WHEN "statut" = 'BROUILLON' THEN "optionDebitsEmission" IS NULL AND "mentionRegularisation" IS NULL
      AND "clientTypeClient" IS NULL AND "clientSiren" IS NULL AND "clientSiret" IS NULL AND "clientTvaIntra" IS NULL
      AND "clientAdresseFacturationElectronique" IS NULL AND "clientSiteAdresse" IS NULL AND "clientSiteComplementAdresse" IS NULL
      AND "clientSiteCodePostal" IS NULL AND "clientSiteVille" IS NULL AND "clientSiteCodePays" IS NULL
      AND "paiementMoyenAttendu" IS NULL AND "paiementIban" IS NULL AND "paiementBic" IS NULL
    WHEN "origine" = 'CONTRAT_RECURRENT' AND "type" = 'FACTURE' THEN "optionDebitsEmission" IS NOT NULL
    ELSE "mentionRegularisation" IS NULL
  END
);

-- 4. Les colonnes nouvelles rejoignent les mentions et liens immuables hors brouillon (corps repris de la migration
-- 20261211120000_facture_echeance_contrat_recurrent, avec les seules colonnes ajoutées).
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
    NEW."paiementBic" IS DISTINCT FROM OLD."paiementBic"
  ) THEN
    RAISE EXCEPTION 'Les mentions et liens figés d’une facture émise sont immuables.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
