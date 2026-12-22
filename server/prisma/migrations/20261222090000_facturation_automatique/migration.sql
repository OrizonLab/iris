-- Lot (k), K-2a : facturation automatique des contrats récurrents (réponses de Nelson du 22-12-2026 aux cartes du
-- cadrage, issue #980 : « Préparer et émettre », « Le jour de la date prévue », « La date du jour de l'émission »,
-- « Tous les contrats récurrents », « Les lister, à facturer à la main »).

-- Réglage : jour civil de la société où l'administration a activé la facturation automatique ; vide, désactivée, ce qui
-- est le cas à l'installation (aucune valeur inventée).
ALTER TABLE "Parametres" ADD COLUMN "facturationAutomatiqueDepuis" DATE;

-- Passages, sur le modèle de ceux de la génération des visites (sans clé étrangère vers User).
CREATE TABLE "ExecutionFacturationAutomatique" (
    "id" TEXT NOT NULL,
    "jour" DATE NOT NULL,
    "declenchement" TEXT NOT NULL,
    "cleJourAutomatique" TEXT,
    "auteurId" TEXT NOT NULL,
    "auteurNom" TEXT NOT NULL,
    "debut" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fin" TIMESTAMP(3),
    "statut" TEXT NOT NULL DEFAULT 'EN_COURS',
    "facturesEmises" INTEGER NOT NULL DEFAULT 0,
    "periodesRefusees" JSONB NOT NULL DEFAULT '[]',
    "erreurs" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "ExecutionFacturationAutomatique_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExecutionFacturationAutomatique_cleJourAutomatique_key" ON "ExecutionFacturationAutomatique"("cleJourAutomatique");
CREATE INDEX "ExecutionFacturationAutomatique_debut_idx" ON "ExecutionFacturationAutomatique"("debut");

-- Un passage automatique porte la clé de son jour et le compte système ; un passage manuel, aucune clé et un autre compte.
ALTER TABLE "ExecutionFacturationAutomatique" ADD CONSTRAINT "ExecutionFacturationAutomatique_coherence_check"
  CHECK (
    "statut" IN ('EN_COURS', 'REUSSIE', 'ECHEC')
    AND "facturesEmises" >= 0
    AND jsonb_typeof("periodesRefusees") = 'array' AND jsonb_typeof("erreurs") = 'array'
    AND (
      ("declenchement" = 'AUTOMATIQUE' AND "cleJourAutomatique" IS NOT DISTINCT FROM to_char("jour", 'YYYY-MM-DD')
        AND "auteurId" = '00000000-0000-4000-8000-000000000001')
      OR ("declenchement" = 'MANUEL' AND "cleJourAutomatique" IS NULL AND "auteurId" <> '00000000-0000-4000-8000-000000000001')
    )
  );

-- Ce que le compte système écrit dans les factures (N5 du contrôle avant le code de K-2), comme la contrainte du journal SAV
-- (migrations 20261022210000 et 20261221150000) : une facture porte le type SYSTEME si et seulement si le compte système
-- l'a créée, et une facture du compte système est une facture d'échéance d'un contrat récurrent ; au journal des factures,
-- le compte système n'écrit que la création du brouillon et l'émission. Aucune facture ni entrée existante ne porte le
-- compte système : les contraintes sont validées.
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_compte_systeme_check"
  CHECK (
    ("creeParType" IS NOT DISTINCT FROM 'SYSTEME') = ("createdById" IS NOT DISTINCT FROM '00000000-0000-4000-8000-000000000001')
    AND ("creeParType" IS DISTINCT FROM 'SYSTEME' OR ("type" = 'FACTURE' AND "origine" = 'CONTRAT_RECURRENT'))
  );
ALTER TABLE "JournalFacture" ADD CONSTRAINT "JournalFacture_compte_systeme_check"
  CHECK ("acteurId" IS DISTINCT FROM '00000000-0000-4000-8000-000000000001' OR "action" IN ('CREATION_BROUILLON', 'EMISSION'));
