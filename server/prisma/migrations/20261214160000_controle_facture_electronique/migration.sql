-- Lot FE-2d-3b : réglage de la société « contrôle de la facture électronique avant le numéro » (réponse Q1 A de Nelson du
-- 06-12-2026 à FE-2 : « Le refus avant le numéro n'agit que si un réglage de la société est activé (désactivé par défaut,
-- journalisé) ; le connecteur (FE-4) l'activera. »). Désactivé par défaut : aucune émission ne change tant que le super
-- administrateur ne l'active pas (PUT /api/company, journal des réglages de la société).
--
-- Règle 4 de la méthode : aucune donnée réelle, aucune reprise. Aucune variable d'environnement.
ALTER TABLE "CompanySettings" ADD COLUMN "controleFactureElectronique" BOOLEAN NOT NULL DEFAULT false;
