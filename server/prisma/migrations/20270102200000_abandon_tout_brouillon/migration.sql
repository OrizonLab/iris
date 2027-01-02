-- Lot V1 de #352 : abandon de tout brouillon de facture, de toute origine (réponse de Nelson du 02-01-2027 à la carte A,
-- « Oui, tout brouillon, motif au journal » ; cadrage v2 de #352, section 2). Le statut ABANDONNEE de CR-S2 (migration
-- 20261215180000_abandon_brouillon_echeance) s'ouvre à toute origine, avec les mêmes conditions : une facture (jamais un
-- avoir), sans numéro, aux écritures non scellées. Le cycle des pièces, le figement et les exigences de l'émission de
-- CR-S2 ne dépendent pas de l'origine et restent inchangés. Règle d'intégrité, gardée dans le code (règle permanente 1).
-- Aucune ligne existante n'est réécrite (règle 4).

-- 1. Portée du statut : toute origine.
ALTER TABLE "Facture" DROP CONSTRAINT "Facture_abandon_check";
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_abandon_check" CHECK (
  "statut" <> 'ABANDONNEE'
  OR ("type" = 'FACTURE' AND "numero" IS NULL AND NOT "ecrituresScellees")
);

-- 2. Unicité de la facture au temps passé : un brouillon abandonné ne compte plus, et l'intervention se facture de
-- nouveau. Filtre Prisma correspondant (server/src/domaines/factures/repere.ts, FACTURE_VIVANTE), à garder identique au
-- prédicat ci-dessous :
--   { type: 'FACTURE', statut: { notIn: ['ANNULEE', 'ABANDONNEE'] }, NOT: { statut: { in: ['EMISE', 'REGLEE'] }, totalTtc: 0 } }
DROP INDEX "Facture_temps_passe_unique";
CREATE UNIQUE INDEX "Facture_temps_passe_unique" ON "Facture" ("interventionId")
  WHERE "tempsPasse" AND "statut" NOT IN ('ANNULEE', 'ABANDONNEE') AND NOT ("statut" IN ('EMISE', 'REGLEE') AND "totalTtc" = 0);
