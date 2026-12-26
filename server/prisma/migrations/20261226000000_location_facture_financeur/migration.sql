-- Lot K-6d-1 : adresse de livraison du locataire sur la facture au financeur (réserve R-K6-3 de l'avis de l'expert-comptable
-- sur le cadrage de K-6, issue #1049 : « lien entre le contrat de location et la facture au financeur, avec copie figée du
-- site du locataire »). Aucune donnée réelle : aucune reprise (règle 4).

-- 1. Site de livraison d'une location financée : site du client locataire, facultatif, réservé au type LOCATION.
ALTER TABLE "ContratRecurrent" ADD COLUMN "siteLivraisonId" TEXT;
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_siteLivraisonId_fkey"
  FOREIGN KEY ("siteLivraisonId") REFERENCES "ClientSite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "ContratRecurrent_siteLivraisonId_idx" ON "ContratRecurrent"("siteLivraisonId");
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_siteLivraison_location_check"
  CHECK ("siteLivraisonId" IS NULL OR "type" = 'LOCATION');

CREATE FUNCTION garder_site_livraison_location() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."siteLivraisonId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "ClientSite" WHERE "id" = NEW."siteLivraisonId" AND "clientId" = NEW."clientId"
  ) THEN
    RAISE EXCEPTION 'Location financée : le site de livraison doit être un site du client locataire.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contrat_recurrent_site_livraison BEFORE INSERT OR UPDATE OF "siteLivraisonId", "clientId" ON "ContratRecurrent"
FOR EACH ROW EXECUTE FUNCTION garder_site_livraison_location();

-- 2. Lien d'une facture hors affaire à la location dont elle vend le matériel au financeur. Origine HORS_AFFAIRE seulement ;
--    location (type LOCATION) dont le financeur a pour fiche client le client de la facture ; un brouillon ne se lie pas à
--    une location annulée (un avoir, émis, recopie le lien de sa facture).
ALTER TABLE "Facture" ADD COLUMN "locationFinanceeId" TEXT;
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_locationFinanceeId_fkey"
  FOREIGN KEY ("locationFinanceeId") REFERENCES "ContratRecurrent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Facture_locationFinanceeId_idx" ON "Facture"("locationFinanceeId");
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_locationFinancee_origine_check"
  CHECK ("locationFinanceeId" IS NULL OR "origine" = 'HORS_AFFAIRE');

CREATE FUNCTION garder_facture_location_financee() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  location RECORD;
BEGIN
  IF NEW."locationFinanceeId" IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT c."type", c."statut", f."clientId" AS "financeurClientId" INTO location
    FROM "ContratRecurrent" c LEFT JOIN "Financeur" f ON f."id" = c."financeurId"
    WHERE c."id" = NEW."locationFinanceeId";
  IF location IS NULL OR location."type" <> 'LOCATION' THEN
    RAISE EXCEPTION 'Facture : le lien vise une location financée.' USING ERRCODE = 'check_violation';
  END IF;
  IF location."financeurClientId" IS DISTINCT FROM NEW."clientId" THEN
    RAISE EXCEPTION 'Facture : la location financée liée doit avoir pour financeur le client de la facture.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."statut" = 'BROUILLON' AND location."statut" = 'ANNULE' THEN
    RAISE EXCEPTION 'Facture : un brouillon ne se lie pas à une location financée annulée.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER facture_location_financee BEFORE INSERT OR UPDATE OF "locationFinanceeId", "clientId" ON "Facture"
FOR EACH ROW EXECUTE FUNCTION garder_facture_location_financee();

-- 3. Une location ne s'annule pas tant qu'une facture liée vit (brouillon, émise ou réglée ; ni annulée ni abandonnée), comme
--    un contrat dont la facture de l'engagement restant vit (garder_engagement_restant_contrat). La clôture reste admise.
CREATE FUNCTION garder_annulation_location_facturee() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."statut" = 'ANNULE' AND OLD."statut" IS DISTINCT FROM 'ANNULE' AND EXISTS (
    SELECT 1 FROM "Facture" WHERE "locationFinanceeId" = NEW."id" AND "type" = 'FACTURE' AND "statut" NOT IN ('ANNULEE', 'ABANDONNEE')
  ) THEN
    RAISE EXCEPTION 'Location financée : elle a une facture au financeur non annulée.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contrat_recurrent_annulation_location_facturee BEFORE UPDATE OF "statut" ON "ContratRecurrent"
FOR EACH ROW EXECUTE FUNCTION garder_annulation_location_facturee();

-- 4. Le lien est figé à l'émission, avec les autres mentions et liens (dernière définition : 20261213150000_en_tete_facture).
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
    NEW."lieuExecutionTexte" IS DISTINCT FROM OLD."lieuExecutionTexte" OR
    NEW."locationFinanceeId" IS DISTINCT FROM OLD."locationFinanceeId"
  ) THEN
    RAISE EXCEPTION 'Les mentions et liens figés d’une facture émise sont immuables.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
