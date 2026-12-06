-- Lot FE-1c : identité fiscale des clients et des sites (fiche FE-1 de docs/FACTURATION-ELECTRONIQUE-CIBLE.md : « type de
-- client, SIRET facultatif, TVA contrôlée, code pays ISO 3166-1 des sites, adresse électronique de facturation (BT-49) »).
--
-- Règle 4 de la méthode : aucune donnée réelle, aucune reprise. Seules exceptions, prescrites par la fiche (« Paramètres ») :
--   - la case « pas de SIRET » du lot 6a-2 bis est transposée en type PARTICULIER ; les autres clients, avec ou sans SIREN,
--     prennent le type B2B_FRANCE (choix par défaut 11 et 15 du cadrage, à confirmer) ;
--   - les sites existants prennent le code pays FR et le pays « France », pour que les deux colonnes concordent (choix par
--     défaut, à confirmer). `pays` reste, dérivé du code par le serveur, jusqu'à FE-2, qui le retirera.

-- Client : type, SIRET et adresse électronique de facturation.
ALTER TABLE "Client"
  ADD COLUMN "typeClient" TEXT NOT NULL DEFAULT 'B2B_FRANCE',
  ADD COLUMN "siret" TEXT,
  ADD COLUMN "adresseFacturationElectronique" TEXT;

-- Transposition de la case « pas de SIRET », puis retrait de la case et de sa contrainte.
UPDATE "Client" SET "typeClient" = 'PARTICULIER' WHERE "sansSiret";
ALTER TABLE "Client" DROP CONSTRAINT "Client_sansSiret_siren_check";
ALTER TABLE "Client" DROP COLUMN "sansSiret";

-- Six types de client (N-09, confirmée par Nelson le 28-11-2026).
ALTER TABLE "Client" ADD CONSTRAINT "Client_typeClient_check"
  CHECK ("typeClient" IN ('B2B_FRANCE', 'B2B_UE', 'B2B_HORS_UE', 'PARTICULIER', 'ENTITE_PUBLIQUE', 'ASSOCIATION'));
-- Un particulier n'a pas de SIREN : la règle de la case « pas de SIRET », portée par le type.
ALTER TABLE "Client" ADD CONSTRAINT "Client_typeClient_siren_check"
  CHECK ("typeClient" <> 'PARTICULIER' OR "siren" IS NULL);
-- SIRET facultatif : 14 chiffres, qui commencent par le SIREN du client (BR-FR-09) ; un SIRET suppose donc un SIREN.
ALTER TABLE "Client" ADD CONSTRAINT "Client_siret_check"
  CHECK ("siret" IS NULL OR ("siret" ~ '^[0-9]{14}$' AND "siren" IS NOT NULL AND left("siret", 9) = "siren"));
-- Adresse électronique de facturation (BT-49, EX-14) : 125 caractères au plus (BR-FR-25), `A-Z a-z 0-9 . _ -` (BR-FR-23).
-- Qu'elle s'écrive `SIREN` ou `SIREN_…` (BR-FR-21) est contrôlé par l'API, sur l'état final de la fiche.
ALTER TABLE "Client" ADD CONSTRAINT "Client_adresseFacturationElectronique_check"
  CHECK ("adresseFacturationElectronique" IS NULL OR (length("adresseFacturationElectronique") <= 125 AND "adresseFacturationElectronique" ~ '^[A-Za-z0-9._-]+$'));

-- Site : code pays ISO 3166-1 alpha-2. La base garde la forme (deux majuscules) ; l'API contrôle l'appartenance à la liste
-- (server/src/domaines/clients/pays.ts), que `Intl.DisplayNames` ne suffit pas à vérifier.
ALTER TABLE "ClientSite" ADD COLUMN "codePays" TEXT NOT NULL DEFAULT 'FR';
UPDATE "ClientSite" SET "pays" = 'France';
ALTER TABLE "ClientSite" ADD CONSTRAINT "ClientSite_codePays_check" CHECK ("codePays" ~ '^[A-Z]{2}$');

-- Journal des clients : une entrée d'un client porte aussi le changement de son identité fiscale (fiche FE-1, « chaque
-- changement est journalisé »).
ALTER TABLE "JournalSaisieChantier" DROP CONSTRAINT "JournalSaisieChantier_client_check";
ALTER TABLE "JournalSaisieChantier" ADD CONSTRAINT "JournalSaisieChantier_client_check"
  CHECK (("clientId" IS NULL AND "cible" <> 'CLIENT')
    OR ("clientId" IS NOT NULL AND "cible" = 'CLIENT' AND "cibleId" = "clientId" AND "action" IN ('DESACTIVATION', 'REACTIVATION', 'MODIFICATION_IDENTITE_FISCALE')));
