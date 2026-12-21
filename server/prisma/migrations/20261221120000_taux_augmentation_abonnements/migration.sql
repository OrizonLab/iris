-- K-4a, taux d'augmentation annuelle des abonnements (lot (k)). NK-16, réponse de Nelson du 13-12-2026 : « pour les
-- abonnement et non les financement , un pourcentage a parametrer sera dans les parametre. Si 0 pas d'augmentation
-- automatique » ; réponse de Nelson du 21-12-2026 à 10:09:51 UTC, « Copié sur chaque contrat » : le taux des paramètres est
-- copié à la création d'un abonnement, modifiable avec un motif, et changer le paramètre ne touche aucun contrat déjà signé
-- (réserve R-K4-1 de l'avis de l'expert-comptable du 21-12-2026, issue #971). Ce lot ne calcule ni ne pose aucune
-- augmentation (K-4b).

-- Taux de la société : 0 % à l'installation (aucune augmentation), un pourcentage à deux décimales d'au moins 0 et de moins
-- de 100, comme les remises pour paiement d'avance (bornes : choix par défaut, à confirmer).
ALTER TABLE "Parametres" ADD COLUMN "tauxAugmentationAbonnements" DECIMAL(5,2) NOT NULL DEFAULT 0;
ALTER TABLE "Parametres" ADD CONSTRAINT "Parametres_tauxAugmentationAbonnements_check"
  CHECK ("tauxAugmentationAbonnements" >= 0 AND "tauxAugmentationAbonnements" < 100);

-- Taux du contrat : renseigné sur un abonnement, vide sur un contrat de maintenance (les financements et la location ne
-- sont pas des abonnements : NK-16). Mêmes bornes.
ALTER TABLE "ContratRecurrent" ADD COLUMN "tauxAugmentation" DECIMAL(5,2);

-- Abonnements existants : 0 % (aucune augmentation ; règle 4, aucune reprise de données). Le déclencheur
-- contrat_recurrent_fige refuse toute mise à jour d'un contrat terminé ou annulé : il est suspendu le temps de cette seule
-- mise à jour, dans la transaction de la migration.
ALTER TABLE "ContratRecurrent" DISABLE TRIGGER contrat_recurrent_fige;
UPDATE "ContratRecurrent" SET "tauxAugmentation" = 0 WHERE "type" = 'ABONNEMENT';
ALTER TABLE "ContratRecurrent" ENABLE TRIGGER contrat_recurrent_fige;

ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_tauxAugmentation_check"
  CHECK ((("type" = 'ABONNEMENT') = ("tauxAugmentation" IS NOT NULL))
    AND ("tauxAugmentation" IS NULL OR ("tauxAugmentation" >= 0 AND "tauxAugmentation" < 100)));
