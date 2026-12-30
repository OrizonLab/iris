-- Lot (i), sous-lot I-4b-1 : case « la rétractation du client annule la commission » d'une version de plan commercial (cadrage
-- d'I-4, version 2, règle 10, #1080, commentaire 8185095911). Réponse de Nelson du 30-12-2026 à la carte C-5, « Selon une case du
-- plan » (#1080, commentaire 8213041674) : décochée par défaut ; décochée, une rétractation vaut résiliation et la commission du
-- contrat reste due ; cochée, un contrat dont la résiliation notée est de nature RETRACTATION n'a aucune commission : il se liste
-- sans montant (motif RETRACTATION). Aucune donnée reprise (règle 4 de la méthode) : les versions existantes restent décochées.
-- La version reste figée (garder_version_plan_commercial refuse toute modification).
ALTER TABLE "VersionPlanCommercial" ADD COLUMN "retractationAnnuleCommission" BOOLEAN NOT NULL DEFAULT false;
