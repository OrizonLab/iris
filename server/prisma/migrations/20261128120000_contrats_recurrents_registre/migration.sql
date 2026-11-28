-- Lot (k), sous-lot K-1a-1 : registre des contrats récurrents (option A, réponses de Nelson du
-- 28-11-2026). Le contrat commun qui portera le prix et l'échéancier d'un abonnement ou d'un contrat de
-- maintenance facturé au forfait ; ce sous-lot n'en tient que le registre (ni ligne de prix, ni
-- échéance, ni facture). Aucune reprise de données (règle 4).

-- Bornes de la durée d'engagement, en mois entiers : 12 et 60 à l'installation (décision A4 ; réponse
-- du 28-11-2026, « entre 12 et 60 mois »), réglables et journalisées.
ALTER TABLE "Parametres" ADD COLUMN     "engagementMaxMois" INTEGER NOT NULL DEFAULT 60,
ADD COLUMN     "engagementMinMois" INTEGER NOT NULL DEFAULT 12;
ALTER TABLE "Parametres" ADD CONSTRAINT "Parametres_engagement_check"
  CHECK ("engagementMinMois" >= 1 AND "engagementMinMois" <= "engagementMaxMois");

CREATE TABLE "ContratRecurrent" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "statut" TEXT NOT NULL DEFAULT 'ACTIF',
    "libelle" TEXT NOT NULL,
    "dateSignature" TIMESTAMP(3),
    "dateDebut" TIMESTAMP(3) NOT NULL,
    "periodiciteFacturationMois" INTEGER NOT NULL,
    "terme" TEXT NOT NULL,
    "dureeEngagementMois" INTEGER,
    "reconductionTacite" BOOLEAN,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContratRecurrent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ContratRecurrent_clientId_statut_idx" ON "ContratRecurrent"("clientId", "statut");
CREATE INDEX "ContratRecurrent_statut_createdAt_idx" ON "ContratRecurrent"("statut", "createdAt");
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Listes de valeurs et cohérence des options. La location viendra avec son sous-lot. Périodicité :
-- mensuelle, trimestrielle, semestrielle ou annuelle (réponse du 28-11-2026). Sans engagement, pas de
-- reconduction tacite ; avec un engagement, la reconduction est choisie (oui ou non), sans valeur par
-- défaut. Dates seules, à minuit UTC. Libellé de 3 à 200 caractères, comme le titre d'un contrat de
-- maintenance.
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_type_check" CHECK ("type" IN ('ABONNEMENT', 'MAINTENANCE'));
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_statut_check" CHECK ("statut" IN ('ACTIF', 'TERMINE', 'ANNULE'));
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_periodicite_check" CHECK ("periodiciteFacturationMois" IN (1, 3, 6, 12));
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_terme_check" CHECK ("terme" IN ('ECHU', 'A_ECHOIR'));
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_engagement_check"
  CHECK ("dureeEngagementMois" IS NULL OR "dureeEngagementMois" >= 1);
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_reconduction_check"
  CHECK (("dureeEngagementMois" IS NULL) = ("reconductionTacite" IS NULL));
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_dates_check"
  CHECK ("dateDebut" = date_trunc('day', "dateDebut") AND ("dateSignature" IS NULL OR "dateSignature" = date_trunc('day', "dateSignature")));
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_libelle_check"
  CHECK (char_length("libelle") BETWEEN 3 AND 200 AND "libelle" = btrim("libelle"));

-- Le contrat naît actif ; terminé et annulé sont terminaux : il ne se modifie plus. Son client, son
-- type, sa date de début et ses options de facturation sont figés dès la création (choix par défaut, le
-- plus restrictif, à confirmer) ; seuls le libellé, la date de signature et le statut changent. Seule
-- une suppression reste possible, que l'application n'offre pas ; le nettoyage d'une base jetable de
-- test en a besoin.
CREATE FUNCTION figer_contrat_recurrent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."statut" IN ('TERMINE', 'ANNULE') THEN
    RAISE EXCEPTION 'Contrat récurrent terminé ou annulé : il ne se modifie plus.';
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."clientId" IS DISTINCT FROM OLD."clientId"
     OR NEW."type" IS DISTINCT FROM OLD."type"
     OR NEW."dateDebut" IS DISTINCT FROM OLD."dateDebut"
     OR NEW."periodiciteFacturationMois" IS DISTINCT FROM OLD."periodiciteFacturationMois"
     OR NEW."terme" IS DISTINCT FROM OLD."terme"
     OR NEW."dureeEngagementMois" IS DISTINCT FROM OLD."dureeEngagementMois"
     OR NEW."reconductionTacite" IS DISTINCT FROM OLD."reconductionTacite"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Contrat récurrent : le client, le type, la date de début et les options de facturation sont figés.';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER contrat_recurrent_fige BEFORE UPDATE ON "ContratRecurrent"
FOR EACH ROW EXECUTE FUNCTION figer_contrat_recurrent();

-- Rattachement d'un contrat de maintenance (ses visites) au contrat récurrent qui porte son prix et son
-- échéancier : facultatif, au plus un contrat de maintenance par contrat récurrent.
ALTER TABLE "ContratMaintenance" ADD COLUMN     "contratRecurrentId" TEXT;
CREATE UNIQUE INDEX "ContratMaintenance_contratRecurrentId_key" ON "ContratMaintenance"("contratRecurrentId");
ALTER TABLE "ContratMaintenance" ADD CONSTRAINT "ContratMaintenance_contratRecurrentId_fkey" FOREIGN KEY ("contratRecurrentId") REFERENCES "ContratRecurrent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Le journal des chantiers, interventions et contrats (ajout seul, horodaté par la base) couvre aussi
-- les contrats récurrents : quatrième parent, toujours exactement un parent renseigné.
ALTER TABLE "JournalSaisieChantier" ADD COLUMN     "contratRecurrentId" TEXT;
CREATE INDEX "JournalSaisieChantier_contratRecurrentId_createdAt_idx" ON "JournalSaisieChantier"("contratRecurrentId", "createdAt");

ALTER TABLE "JournalSaisieChantier" DROP CONSTRAINT "JournalSaisieChantier_parent_unique_check";
ALTER TABLE "JournalSaisieChantier" ADD CONSTRAINT "JournalSaisieChantier_parent_unique_check"
  CHECK ((("chantierId" IS NOT NULL)::int + ("interventionId" IS NOT NULL)::int + ("contratMaintenanceId" IS NOT NULL)::int + ("contratRecurrentId" IS NOT NULL)::int) = 1);

-- Une entrée d'un contrat récurrent porte sa cible propre et son identifiant ; hors de sa création, elle
-- a un motif (comme celles d'un contrat de maintenance).
ALTER TABLE "JournalSaisieChantier" ADD CONSTRAINT "JournalSaisieChantier_contrat_recurrent_check"
  CHECK (("contratRecurrentId" IS NULL AND "cible" <> 'CONTRAT_RECURRENT')
    OR ("contratRecurrentId" IS NOT NULL AND "cible" = 'CONTRAT_RECURRENT' AND "cibleId" = "contratRecurrentId"));
ALTER TABLE "JournalSaisieChantier" ADD CONSTRAINT "JournalSaisieChantier_contrat_recurrent_motif_check"
  CHECK ("cible" <> 'CONTRAT_RECURRENT' OR "action" = 'CREATION' OR ("motif" IS NOT NULL AND btrim("motif") <> ''));
