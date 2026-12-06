-- Lot FE-1b : préfixes de numérotation des factures et des avoirs (fiche FE-1 de docs/FACTURATION-ELECTRONIQUE-CIBLE.md).
-- Aucune colonne nouvelle, aucune reprise de données (règle 4 de la méthode : aucune donnée réelle n'existe). Deux filets en
-- base des règles de PUT /api/company (server/src/domaines/administration/prefixesNumerotation.ts ; choix par défaut 10 du
-- cadrage de FE-1, à confirmer) :
--   - un préfixe renseigné s'écrit en A-Z 0-9 - (les caractères que garde déjà l'émission, un sous-ensemble de BR-FR-02),
--     sur 1 à 20 caractères, pour un numéro de 35 caractères au plus (BR-FR-01) : préfixe (20) + année (4) + tiret (1) +
--     séquence (10 chiffres au plus) ; NULL vaut la valeur par défaut, « F » pour les factures, « A » pour les avoirs ;
--   - les préfixes effectifs des factures et des avoirs diffèrent : deux préfixes effectifs différents donnent toujours des
--     numéros différents.
-- Le garde-fou de l'année (décision 1 du paramétrage cible, C-01) dépend des pièces numérotées : il est contrôlé par l'API,
-- sous le verrou de la société, et non par une contrainte.
ALTER TABLE "CompanySettings" ADD CONSTRAINT "CompanySettings_prefixeFacture_check"
  CHECK ("prefixeFacture" IS NULL OR "prefixeFacture" ~ '^[A-Z0-9-]{1,20}$');
ALTER TABLE "CompanySettings" ADD CONSTRAINT "CompanySettings_prefixeAvoir_check"
  CHECK ("prefixeAvoir" IS NULL OR "prefixeAvoir" ~ '^[A-Z0-9-]{1,20}$');
ALTER TABLE "CompanySettings" ADD CONSTRAINT "CompanySettings_prefixes_differents_check"
  CHECK (COALESCE("prefixeFacture", 'F') <> COALESCE("prefixeAvoir", 'A'));
