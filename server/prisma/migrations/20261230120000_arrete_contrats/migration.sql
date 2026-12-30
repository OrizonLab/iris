-- Lot (i), sous-lot I-4b-2a : arrêté des commissions sur contrats récurrents (cadrage d'I-4, version 2, règles 11 et 12, #1080,
-- commentaire 8185095911 ; R-I4-3 de l'avis de l'expert-comptable sur ce cadrage, commentaire 8185077143). L'arrêté d'un mois
-- fige, sur le relevé de chaque commercial, ses contrats comptés, et y inscrit pour mémoire ceux listés sans montant (la ligne est
-- figée, le contrat ne l'est pas) ; un contrat signé dans un mois
-- arrêté ou réputé arrêté, jamais compté, l'est au premier mois ouvert (source TARDIF, avec son mois d'origine). Un contrat n'est
-- figé que s'il est compté avec un montant : contratCompteId, unique, ne se renseigne que sur une ligne comptée, et une ligne
-- sans montant n'empêche pas un compte plus tard. Aucune donnée reprise (règle 4 de la méthode) : aucun mois arrêté n'a de contrat
-- compté (l'arrêté refusait jusqu'ici un mois qui en comptait).

-- 1. Total des contrats du relevé, compris dans le montant dû.
ALTER TABLE "ReleveCommission" ADD COLUMN "totalContrats" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- 2. Lignes de contrats des relevés.
CREATE TABLE "LigneContratCommission" (
    "id" TEXT NOT NULL,
    "releveId" TEXT NOT NULL,
    "contratRecurrentId" TEXT NOT NULL,
    "contratCompteId" TEXT,
    "libelle" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientNom" TEXT NOT NULL,
    "jourSignature" DATE,
    "jourDebut" DATE NOT NULL,
    "versionId" TEXT,
    "planNom" TEXT,
    "mode" TEXT,
    "valeur" DECIMAL(7,2),
    "detailBase" JSONB,
    "commission" DECIMAL(12,2),
    "motifSansMontant" TEXT,
    "source" TEXT NOT NULL DEFAULT 'MOIS',
    "moisOrigine" TEXT,

    CONSTRAINT "LigneContratCommission_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LigneContratCommission_type_check" CHECK ("type" IN ('ABONNEMENT', 'LOCATION')),
    CONSTRAINT "LigneContratCommission_source_check" CHECK ("source" IN ('MOIS', 'TARDIF')),
    CONSTRAINT "LigneContratCommission_origine_check" CHECK (("source" = 'TARDIF') = ("moisOrigine" IS NOT NULL)),
    CONSTRAINT "LigneContratCommission_montant_ou_motif_check" CHECK (("commission" IS NULL) = ("motifSansMontant" IS NOT NULL)),
    -- Chaque terme est écrit IS NOT NULL : une comparaison avec NULL laisserait passer le CHECK.
    CONSTRAINT "LigneContratCommission_compte_check" CHECK (
      ("commission" IS NULL AND "contratCompteId" IS NULL)
      OR ("commission" IS NOT NULL AND "commission" >= 0 AND "contratCompteId" IS NOT NULL AND "contratCompteId" = "contratRecurrentId"
          AND "jourSignature" IS NOT NULL AND "versionId" IS NOT NULL AND "mode" IS NOT NULL AND "mode" IN ('DEVELOPPE', 'PRISE_COMMANDE')
          AND "valeur" IS NOT NULL AND "valeur" > 0 AND "detailBase" IS NOT NULL)
    ),
    CONSTRAINT "LigneContratCommission_motif_check" CHECK ("motifSansMontant" IS NULL OR "motifSansMontant" IN
      ('SIGNATURE_A_SAISIR', 'LOYER_A_SAISIR', 'SANS_PLAN', 'APRES_FIN_CONTRAT', 'SANS_ENGAGEMENT', 'RETRACTATION'))
);
CREATE UNIQUE INDEX "LigneContratCommission_contratCompteId_key" ON "LigneContratCommission"("contratCompteId");
CREATE INDEX "LigneContratCommission_releveId_idx" ON "LigneContratCommission"("releveId");
CREATE INDEX "LigneContratCommission_contratRecurrentId_idx" ON "LigneContratCommission"("contratRecurrentId");
ALTER TABLE "LigneContratCommission" ADD CONSTRAINT "LigneContratCommission_releveId_fkey" FOREIGN KEY ("releveId") REFERENCES "ReleveCommission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LigneContratCommission" ADD CONSTRAINT "LigneContratCommission_contratRecurrentId_fkey" FOREIGN KEY ("contratRecurrentId") REFERENCES "ContratRecurrent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LigneContratCommission" ADD CONSTRAINT "LigneContratCommission_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "VersionPlanCommercial"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 3. Figée en base, comme les lignes d'affaires (migration 20261228120000_arretes_commissions) : ni modification, ni suppression,
-- ni vidage.
CREATE TRIGGER ligne_contrat_commission_figee BEFORE UPDATE OR DELETE ON "LigneContratCommission" FOR EACH ROW EXECUTE FUNCTION figer_arrete_commission();
CREATE TRIGGER ligne_contrat_commission_sans_vidage BEFORE TRUNCATE ON "LigneContratCommission" FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_sans_suppression();
