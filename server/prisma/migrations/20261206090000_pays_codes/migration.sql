-- Lot FE-2a-1 : pays codés de la société et des sites (réponses Q2 A et Q13 A de Nelson du 06-12-2026 : « retrait de
-- `ClientSite.pays` et de `CompanySettings.pays` ; le code pays est la seule source ; les documents impriment le nom du pays
-- tiré de la liste de FE-1c »), et journal du pays du site de facturation d'un client (#801).
--
-- Règle 4 de la méthode : aucune donnée réelle, aucune reprise. La ligne existante de la société prend `FR` par le défaut,
-- traduction du comportement actuel (`pays` valait « France » par défaut) ; le pays en texte libre de la société n'est pas
-- repris. Le libellé d'un site, déjà dérivé de son code depuis FE-1c, est retiré sans perte.

-- Société : code pays ISO 3166-1 alpha-2 (BT-40). La base garde la forme (deux majuscules), comme pour un site ; l'API
-- contrôle l'appartenance à la liste (server/src/domaines/clients/pays.ts).
ALTER TABLE "CompanySettings" ADD COLUMN "codePays" TEXT NOT NULL DEFAULT 'FR';
ALTER TABLE "CompanySettings" ADD CONSTRAINT "CompanySettings_codePays_check" CHECK ("codePays" ~ '^[A-Z]{2}$');

-- Retrait des libellés en texte : le code pays est la seule source. `IdentiteEmetteur.pays`, copie figée, reste.
ALTER TABLE "CompanySettings" DROP COLUMN "pays";
ALTER TABLE "ClientSite" DROP COLUMN "pays";

-- Journal des clients : une entrée d'un client porte aussi le changement du pays de son site de facturation retenu (#801).
ALTER TABLE "JournalSaisieChantier" DROP CONSTRAINT "JournalSaisieChantier_client_check";
ALTER TABLE "JournalSaisieChantier" ADD CONSTRAINT "JournalSaisieChantier_client_check"
  CHECK (("clientId" IS NULL AND "cible" <> 'CLIENT')
    OR ("clientId" IS NOT NULL AND "cible" = 'CLIENT' AND "cibleId" = "clientId" AND "action" IN ('DESACTIVATION', 'REACTIVATION', 'MODIFICATION_IDENTITE_FISCALE', 'CHANGEMENT_PAYS_FACTURATION')));
