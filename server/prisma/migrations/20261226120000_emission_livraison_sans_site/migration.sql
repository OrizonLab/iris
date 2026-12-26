-- Refus de l'émission d'une facture de matériel au financeur liée à une location sans site de livraison.
-- Réponse de Nelson du 26-12-2026 (11:14:42 UTC) à la carte CE-1055-1, « Bloquer l'émission d'une facture de matériel au
-- financeur si la location n'a pas d'adresse de livraison ? » : « Oui, bloquer dans ce seul cas » ; réserve R-1059-2 de l'avis
-- de l'expert-comptable sur #1059 (« refuser avant le numéro un brouillon B ou M lié à une location sans site »).
-- L'API refuse l'émission avant le numéro (src/domaines/factures/emission.ts, refusLivraisonLocation) ; cette contrainte en est
-- la garde en base : une facture émise (émise, réglée ou annulée) liée à une location financée, en catégorie « Livraison de
-- biens » (B) ou « Livraison de biens et prestation de services » (M), porte un lieu copié à l'émission, le site de livraison
-- de la location (src/domaines/factures/enTete.ts, copiesLieuExecution). Un brouillon, une pièce abandonnée, un avoir (qui
-- recopie le lieu de sa facture) et une facture en « Prestation de services » (S) ne sont pas visés. Aucune donnée réelle
-- n'existe (règle 4) : la contrainte est validée sur les lignes présentes.
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_livraison_location_site_check" CHECK (
  "type" <> 'FACTURE'
  OR "statut" NOT IN ('EMISE', 'REGLEE', 'ANNULEE')
  OR "locationFinanceeId" IS NULL
  OR "categorieOperation" IS NULL
  OR "categorieOperation" NOT IN ('B', 'M')
  OR "lieuExecutionAdresse" IS NOT NULL
);
