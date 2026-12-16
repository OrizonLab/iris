-- Régime de TVA de la société (fiche FE-1 de docs/FACTURATION-ELECTRONIQUE-CIBLE.md ; réponse de Nelson du 13-12-2026 à FE-1
-- Q2, « A » : liste fermée de quatre valeurs, sans valeur par défaut, à confirmer par le cabinet, Q-10). Réglage de
-- l'installation, facultatif, NULL à l'installation ; aucun traitement métier ne le lit encore (périodicité de l'e-reporting :
-- FE-8). Le régime simplifié, quatrième valeur de la question, n'est pas admis : il est supprimé au 01-01-2027 (réserve R-932-1 de
-- l'avis de l'expert-comptable sur #932, loi n° 2025-127 du 14-02-2025, art. 38, citée par BOI-RES-TVA-000253).
-- Une valeur ajoutée ou retirée passe par une petite PR (option A), qui change cette contrainte et la liste REGIMES_TVA
-- (src/domaines/administration/identiteFiscale.ts).
ALTER TABLE "CompanySettings" ADD COLUMN "regimeTva" TEXT;

ALTER TABLE "CompanySettings" ADD CONSTRAINT "CompanySettings_regimeTva_check"
  CHECK ("regimeTva" IS NULL OR "regimeTva" IN ('REEL_NORMAL_MENSUEL', 'REEL_NORMAL_TRIMESTRIEL', 'FRANCHISE_EN_BASE'));
