-- Lot (i), sous-lot I-4a : données des commissions sur contrats récurrents (cadrage d'I-4, version 2, #1080, commentaire
-- 8185095911). Réponse de Nelson du 27-12-2026 à Q-I-7, « Dans le plan, hors maintenance » : dans chaque plan, désactivées par
-- défaut, pour les abonnements et les locations ; règle 8 du cadrage du lot (Q-I-11, « Oui, telles quelles ») : commercial
-- facultatif sur le contrat. Aucun montant n'est calculé ici (I-4b). Aucune donnée reprise (règle 4 de la méthode) : les versions
-- existantes restent sans commission sur contrat, les contrats existants sans commercial.

-- 1. Réglages des commissions sur contrat d'une version de plan, pour l'abonnement (location de matériel en propre comprise) et
--    pour la location financée (règle 1 du cadrage v2) : mode AUCUNE (défaut), DEVELOPPE (taux en pourcentage des paiements
--    prévus sur l'engagement, plus de 0 et au plus 100) ou PRISE_COMMANDE (pourcentage du montant mensuel, plus de 0 ; 150 vaut
--    1,5 mois). Valeur vide pour AUCUNE seulement, exigée pour les deux autres modes (IS NOT NULL : une comparaison
--    à NULL rendrait la contrainte inconnue, donc admise). La version reste figée (garder_version_plan_commercial refuse toute
--    modification).
ALTER TABLE "VersionPlanCommercial"
  ADD COLUMN "recurrentAbonnementMode" TEXT NOT NULL DEFAULT 'AUCUNE',
  ADD COLUMN "recurrentAbonnementValeur" DECIMAL(7,2),
  ADD COLUMN "recurrentLocationMode" TEXT NOT NULL DEFAULT 'AUCUNE',
  ADD COLUMN "recurrentLocationValeur" DECIMAL(7,2);
ALTER TABLE "VersionPlanCommercial" ADD CONSTRAINT "VersionPlanCommercial_recurrent_abonnement_check"
  CHECK (("recurrentAbonnementMode" = 'AUCUNE' AND "recurrentAbonnementValeur" IS NULL)
    OR ("recurrentAbonnementMode" = 'DEVELOPPE' AND "recurrentAbonnementValeur" IS NOT NULL AND "recurrentAbonnementValeur" > 0 AND "recurrentAbonnementValeur" <= 100)
    OR ("recurrentAbonnementMode" = 'PRISE_COMMANDE' AND "recurrentAbonnementValeur" IS NOT NULL AND "recurrentAbonnementValeur" > 0));
ALTER TABLE "VersionPlanCommercial" ADD CONSTRAINT "VersionPlanCommercial_recurrent_location_check"
  CHECK (("recurrentLocationMode" = 'AUCUNE' AND "recurrentLocationValeur" IS NULL)
    OR ("recurrentLocationMode" = 'DEVELOPPE' AND "recurrentLocationValeur" IS NOT NULL AND "recurrentLocationValeur" > 0 AND "recurrentLocationValeur" <= 100)
    OR ("recurrentLocationMode" = 'PRISE_COMMANDE' AND "recurrentLocationValeur" IS NOT NULL AND "recurrentLocationValeur" > 0));

-- 2. Commercial d'un contrat récurrent (règle 3 du cadrage v2) : facultatif, jamais sur un contrat de maintenance (Q-I-7, « hors
--    maintenance » ; M8 du contrôle de cohérence). Il ne se fige pas avec les options à la première facture
--    (garder_contrat_recurrent_facture ne le liste pas) : l'API le refuse une fois le mois de commission de la signature arrêté.
ALTER TABLE "ContratRecurrent" ADD COLUMN "commercialId" TEXT;
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_commercialId_fkey"
  FOREIGN KEY ("commercialId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_commercial_type_check"
  CHECK ("commercialId" IS NULL OR "type" <> 'MAINTENANCE');
CREATE INDEX "ContratRecurrent_commercialId_idx" ON "ContratRecurrent"("commercialId");
