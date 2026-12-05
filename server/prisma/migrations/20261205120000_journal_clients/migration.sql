-- Journal des clients (réponse 3 de Nelson du 05-12-2026 : « Journal des clients : la désactivation et la
-- réactivation ne sont tracées nulle part. Je dit oui à un journal. »). Le journal des chantiers, interventions et
-- contrats (ajout seul, horodaté par la base, compte auteur obligatoire, sans purge) couvre aussi la désactivation et
-- la réactivation d'une fiche client : cinquième parent, toujours exactement un parent renseigné. Comme les autres
-- parents, `clientId` n'a pas de clé étrangère (aucune cascade ; un client n'est d'ailleurs jamais supprimé).
ALTER TABLE "JournalSaisieChantier" ADD COLUMN     "clientId" TEXT;
CREATE INDEX "JournalSaisieChantier_clientId_createdAt_idx" ON "JournalSaisieChantier"("clientId", "createdAt");

ALTER TABLE "JournalSaisieChantier" DROP CONSTRAINT "JournalSaisieChantier_parent_unique_check";
ALTER TABLE "JournalSaisieChantier" ADD CONSTRAINT "JournalSaisieChantier_parent_unique_check"
  CHECK ((("chantierId" IS NOT NULL)::int + ("interventionId" IS NOT NULL)::int + ("contratMaintenanceId" IS NOT NULL)::int + ("contratRecurrentId" IS NOT NULL)::int + ("clientId" IS NOT NULL)::int) = 1);

-- Une entrée d'un client porte sa cible propre et son identifiant, et seulement la désactivation ou la réactivation
-- de la fiche (lecture retenue de la réponse 3 : les autres modifications de la fiche n'y entrent pas).
ALTER TABLE "JournalSaisieChantier" ADD CONSTRAINT "JournalSaisieChantier_client_check"
  CHECK (("clientId" IS NULL AND "cible" <> 'CLIENT')
    OR ("clientId" IS NOT NULL AND "cible" = 'CLIENT' AND "cibleId" = "clientId" AND "action" IN ('DESACTIVATION', 'REACTIVATION')));
