-- Lot « paramètres de facturation » (réponses de Nelson du 13-12-2026 : RC-17 « 30jours par defaut mais reste
-- parametrable » ; QN-4 « avertissement parametrable », précision « A », seuil vide à l'installation).

-- Délai de paiement par défaut, en jours civils après la date de la facture : préremplit l'échéance de paiement d'une
-- nouvelle facture (30 jours, valeur décidée par Nelson ; de 0, paiement le jour de la facture (comptant), à 365, borne technique, choix par
-- défaut, à confirmer). Toujours renseigné.
ALTER TABLE "Parametres" ADD COLUMN "delaiPaiementJours" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "Parametres" ADD CONSTRAINT "Parametres_delaiPaiementJours_check"
  CHECK ("delaiPaiementJours" BETWEEN 0 AND 365);

-- Seuil d'avertissement de l'échéance de paiement, en jours civils entre la date de la facture et l'échéance : au-delà,
-- l'écran avertit sans rien refuser. Vide à l'installation : aucun avertissement tant que la société ne l'a pas réglé.
ALTER TABLE "Parametres" ADD COLUMN "seuilEcheancePaiementJours" INTEGER;
ALTER TABLE "Parametres" ADD CONSTRAINT "Parametres_seuilEcheancePaiementJours_check"
  CHECK ("seuilEcheancePaiementJours" IS NULL OR "seuilEcheancePaiementJours" BETWEEN 0 AND 365);
