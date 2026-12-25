-- Location financée et référentiel des financeurs (lot K-6a ; réponses de Nelson du 25-12-2026 aux questions Q-K6-1 à
-- Q-K6-5, issue #1049). Le financeur achète le matériel à l'entreprise, le loue au client et lui facture les loyers
-- (Q-K6-1, « Le financeur ») ; Iris n'en garde que l'essentiel du contrat (Q-K6-2, « L'essentiel du contrat ») : client,
-- financeur, numéro de dossier, début, durée, loyer et périodicité indicatifs. Le matériel se facture au financeur par une
-- facture hors affaire ordinaire (Q-K6-3), sans lien avec ce contrat.

-- 1. Référentiel des financeurs : vide à l'installation, chaque financeur lié à une fiche client (au plus un par client).
CREATE TABLE "Financeur" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Financeur_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Financeur_clientId_key" ON "Financeur"("clientId");
ALTER TABLE "Financeur" ADD CONSTRAINT "Financeur_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Le client d'un financeur est figé (choix par défaut 4 de l'issue #1049, à confirmer) : seule son activation change.
CREATE FUNCTION figer_financeur() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id" OR NEW."clientId" IS DISTINCT FROM OLD."clientId" OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Financeur : sa fiche client est figée.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER financeur_fige BEFORE UPDATE ON "Financeur" FOR EACH ROW EXECUTE FUNCTION figer_financeur();

-- 2. Type LOCATION du contrat récurrent (option A de NK-01 : le contrat commun), avec son financeur, son numéro de dossier
--    et son loyer HT indicatif (par période de la périodicité du contrat ; strictement positif, au centime, facultatif).
ALTER TABLE "ContratRecurrent" ADD COLUMN "financeurId" TEXT,
ADD COLUMN "loyerHt" DECIMAL(12,2),
ADD COLUMN "numeroDossier" TEXT;
CREATE INDEX "ContratRecurrent_financeurId_idx" ON "ContratRecurrent"("financeurId");
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_financeurId_fkey" FOREIGN KEY ("financeurId") REFERENCES "Financeur"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ContratRecurrent" DROP CONSTRAINT "ContratRecurrent_type_check";
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_type_check" CHECK ("type" IN ('ABONNEMENT', 'MAINTENANCE', 'LOCATION'));

-- Une location a un financeur, un numéro de dossier et une durée (choix par défaut 4 et 5) ; ni reconduction tacite, ni
-- préavis, ni durée de reconduction, ni régime du client, ni remise, ni augmentation (choix 6 ; le contrat de location est
-- celui du financeur), ni résiliation notée (la résiliation notée prépare l'avoir et la fin de la facturation d'Iris, qui ne
-- facture pas les loyers). Les autres types n'ont ni financeur, ni numéro de dossier, ni loyer.
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_location_check" CHECK (
  CASE WHEN "type" = 'LOCATION' THEN
    "financeurId" IS NOT NULL AND "numeroDossier" IS NOT NULL AND "dureeEngagementMois" IS NOT NULL AND "reconductionTacite" IS FALSE
    AND num_nonnulls("preavisMois", "dureeReconductionMois", "regimeConsommateur", "tauxRemise", "tauxAugmentation", "resiliationEffetLe") = 0
  ELSE num_nonnulls("financeurId", "numeroDossier", "loyerHt") = 0 END);
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_numeroDossier_check"
  CHECK ("numeroDossier" IS NULL OR (char_length("numeroDossier") BETWEEN 1 AND 50 AND "numeroDossier" = btrim("numeroDossier")));
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_loyerHt_check" CHECK ("loyerHt" IS NULL OR "loyerHt" > 0);

-- Numéro de dossier unique par financeur, hors contrat annulé (une location saisie par erreur s'annule et se ressaisit).
CREATE UNIQUE INDEX "ContratRecurrent_financeurId_numeroDossier_vivant_key" ON "ContratRecurrent"("financeurId", "numeroDossier")
  WHERE "statut" <> 'ANNULE' AND "financeurId" IS NOT NULL;

-- Le financeur d'une location est figé, comme son client, son type et sa date de début (déclencheur contrat_recurrent_fige,
-- que ce déclencheur complète sans le remplacer).
CREATE FUNCTION figer_financeur_contrat_recurrent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."financeurId" IS DISTINCT FROM OLD."financeurId" THEN
    RAISE EXCEPTION 'Contrat récurrent : le financeur d''une location est figé.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contrat_recurrent_financeur_fige BEFORE UPDATE OF "financeurId" ON "ContratRecurrent"
FOR EACH ROW EXECUTE FUNCTION figer_financeur_contrat_recurrent();

-- 3. Ce qu'une location n'a pas : lignes de prix, facture (d'échéance ou avoir), contrat de maintenance rattaché, information
--    avant reconduction (choix par défaut 6 et 7 de l'issue #1049, à confirmer ; l'API refuse aussi, en clair).
CREATE FUNCTION refuser_si_location(contrat_id TEXT, objet TEXT) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF contrat_id IS NOT NULL AND EXISTS (SELECT 1 FROM "ContratRecurrent" WHERE "id" = contrat_id AND "type" = 'LOCATION') THEN
    RAISE EXCEPTION 'Location financée : elle n''a pas %.', objet USING ERRCODE = 'check_violation';
  END IF;
END $$;

CREATE FUNCTION garder_ligne_location() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM refuser_si_location(NEW."contratRecurrentId", 'de ligne de prix');
  RETURN NEW;
END $$;
CREATE TRIGGER ligne_contrat_recurrent_location BEFORE INSERT OR UPDATE OF "contratRecurrentId" ON "ContratRecurrentLigne"
FOR EACH ROW EXECUTE FUNCTION garder_ligne_location();

CREATE FUNCTION garder_facture_location() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM refuser_si_location(NEW."contratRecurrentId", 'de facture : les loyers sont facturés par le financeur');
  RETURN NEW;
END $$;
CREATE TRIGGER facture_contrat_recurrent_location BEFORE INSERT OR UPDATE OF "contratRecurrentId" ON "Facture"
FOR EACH ROW EXECUTE FUNCTION garder_facture_location();

CREATE FUNCTION garder_maintenance_location() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM refuser_si_location(NEW."contratRecurrentId", 'de contrat de maintenance rattaché');
  RETURN NEW;
END $$;
CREATE TRIGGER contrat_maintenance_location BEFORE INSERT OR UPDATE OF "contratRecurrentId" ON "ContratMaintenance"
FOR EACH ROW EXECUTE FUNCTION garder_maintenance_location();

CREATE FUNCTION garder_information_reconduction_location() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM refuser_si_location(NEW."contratRecurrentId", 'd''information avant reconduction');
  RETURN NEW;
END $$;
CREATE TRIGGER information_reconduction_location BEFORE INSERT ON "InformationReconduction"
FOR EACH ROW EXECUTE FUNCTION garder_information_reconduction_location();
