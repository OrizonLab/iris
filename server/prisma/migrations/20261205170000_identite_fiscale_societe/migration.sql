-- Lot FE-1a : identité fiscale de la société (fiche FE-1 de docs/FACTURATION-ELECTRONIQUE-CIBLE.md). Colonnes nouvelles
-- du singleton CompanySettings, toutes facultatives et sans valeur par défaut (fiche, « aucune valeur par défaut, saisie
-- obligatoire avant l'activation du connecteur (FE-4) »). Aucune reprise de données (règle 4 de la méthode).
--   - siren : 9 chiffres (EX-13, BR-FR-32), contrôlé aussi par l'API ;
--   - categorieEntreprise : liste fermée GE, ETI, PME, MICRO (N-01 ; choix par défaut 3 du cadrage, à confirmer) ;
--   - dateObligation : date seule, saisie et affichée en JJ-MM-AAAA ;
--   - optionDebits : trois états, non renseigné (NULL), oui, non ;
--   - adresses de réception des statuts (BT-34) et des factures : identifiants d'adressage, texte sans contrôle ;
--   - iban, bic : texte normalisé par l'API (espaces retirés, majuscules), sans contrôle de format (question Q4) ;
--   - moyenPaiementAttendu : contrôlé par l'API contre la liste des moyens de règlement, sans CHECK qui la recopierait
--     (liste verrouillée jusqu'au lot P3 du paramétrage).
-- Le régime de TVA attend sa liste de valeurs (question Q2) : il n'est pas créé. Le SIRET reste sans CHECK : son
-- contrôle est celui de l'API (des tests écrivent directement le singleton).
ALTER TABLE "CompanySettings"
  ADD COLUMN "siren" TEXT,
  ADD COLUMN "categorieEntreprise" TEXT,
  ADD COLUMN "dateObligation" DATE,
  ADD COLUMN "optionDebits" BOOLEAN,
  ADD COLUMN "adresseReceptionStatuts" TEXT,
  ADD COLUMN "adresseReceptionFactures" TEXT,
  ADD COLUMN "iban" TEXT,
  ADD COLUMN "bic" TEXT,
  ADD COLUMN "moyenPaiementAttendu" TEXT;

ALTER TABLE "CompanySettings" ADD CONSTRAINT "CompanySettings_siren_check"
  CHECK ("siren" IS NULL OR "siren" ~ '^[0-9]{9}$');
ALTER TABLE "CompanySettings" ADD CONSTRAINT "CompanySettings_categorieEntreprise_check"
  CHECK ("categorieEntreprise" IS NULL OR "categorieEntreprise" IN ('GE', 'ETI', 'PME', 'MICRO'));
