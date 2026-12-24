-- Lot K-3b-3 : canal de la résiliation et confirmation notée (report de N5 de l'audit de #1000 vers K-3b, issue #995 ; avis de
-- l'expert-comptable du 24-12-2026 sur le cadrage, R-K3b3-1 à R-K3b3-4). Questions posées à Nelson le 24-12-2026, sans réponse à
-- l'écriture de ce lot : les options recommandées sont appliquées (choix par défaut, à confirmer) : liste fixe et obligatoire
-- des canaux, alerte pour un client consommateur ou non-professionnel seulement, conservation « fin du contrat plus 5 ans ».
--
-- 1. Canal de la résiliation (reçue par la société quand le client résilie, envoyée par elle quand elle résilie) : liste fermée,
--    précision obligatoire pour « autre » ; date d'envoi facultative, sans effet sur aucun calcul (R-K3b3-4), au plus tard la
--    réception. Obligatoire pour une résiliation nouvellement notée (déclencheur ci-dessous) ; les résiliations notées avant ce
--    lot gardent un canal vide (règle 4 de la méthode : aucune donnée réelle). Figés avec la résiliation, vidés par son annulation.
ALTER TABLE "ContratRecurrent"
  ADD COLUMN "resiliationCanal" TEXT,
  ADD COLUMN "resiliationCanalPrecision" TEXT,
  ADD COLUMN "resiliationEnvoyeeLe" TIMESTAMP(3);

ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_resiliation_canal_check"
  CHECK ((("resiliationEffetLe" IS NOT NULL) OR num_nonnulls("resiliationCanal", "resiliationCanalPrecision", "resiliationEnvoyeeLe") = 0)
    AND ("resiliationCanal" IS NULL OR "resiliationCanal" IN ('LETTRE_RECOMMANDEE', 'LETTRE_SIMPLE', 'COURRIEL', 'REMISE_EN_MAIN_PROPRE',
      'ACTE_COMMISSAIRE_JUSTICE', 'RESILIATION_EN_LIGNE', 'AUTRE'))
    AND (("resiliationCanal" IS NULL AND "resiliationCanalPrecision" IS NULL)
      OR ("resiliationCanal" IS NOT NULL AND ("resiliationCanal" = 'AUTRE') = ("resiliationCanalPrecision" IS NOT NULL)))
    AND ("resiliationCanalPrecision" IS NULL OR char_length(btrim("resiliationCanalPrecision")) BETWEEN 3 AND 100)
    AND ("resiliationEnvoyeeLe" IS NULL OR "resiliationEnvoyeeLe" <= "resiliationDemandeLe"));

-- Corps repris de 20261223200000_correction_resiliation, avec le canal : obligatoire pour une résiliation nouvellement notée ;
-- le canal, sa précision et la date d'envoi ne se modifient pas tant que la résiliation est notée (une correction de la date
-- d'effet les garde, N6 du contrôle du cadrage).
CREATE OR REPLACE FUNCTION garder_resiliation_contrat_recurrent() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  correction BOOLEAN := NEW."resiliationCorrigeeLe" IS NOT NULL
    AND (OLD."resiliationCorrigeeLe" IS NULL OR NEW."resiliationCorrigeeLe" > OLD."resiliationCorrigeeLe");
BEGIN
  IF OLD."resiliationEffetLe" IS NULL AND NEW."resiliationEffetLe" IS NOT NULL
     AND (NEW."resiliationCorrigeeLe" IS NOT NULL OR NEW."resiliationCorrigeeParId" IS NOT NULL) THEN
    RAISE EXCEPTION 'Contrat récurrent : une résiliation nouvellement notée n''a pas de correction.' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."resiliationEffetLe" IS NULL AND NEW."resiliationEffetLe" IS NOT NULL AND NEW."resiliationCanal" IS NULL THEN
    RAISE EXCEPTION 'Contrat récurrent : une résiliation se note avec son canal de réception ou d''envoi.' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."resiliationEffetLe" IS NOT NULL AND NEW."resiliationEffetLe" IS NOT NULL
     AND (NEW."resiliationDemandeLe" IS DISTINCT FROM OLD."resiliationDemandeLe"
       OR NEW."resiliationInitiative" IS DISTINCT FROM OLD."resiliationInitiative"
       OR NEW."resiliationNature" IS DISTINCT FROM OLD."resiliationNature"
       OR NEW."resiliationMotif" IS DISTINCT FROM OLD."resiliationMotif"
       OR NEW."resiliationNoteeParId" IS DISTINCT FROM OLD."resiliationNoteeParId"
       OR NEW."resiliationNoteeLe" IS DISTINCT FROM OLD."resiliationNoteeLe"
       OR NEW."resiliationJusquAuTerme" IS DISTINCT FROM OLD."resiliationJusquAuTerme"
       OR NEW."resiliationCanal" IS DISTINCT FROM OLD."resiliationCanal"
       OR NEW."resiliationCanalPrecision" IS DISTINCT FROM OLD."resiliationCanalPrecision"
       OR NEW."resiliationEnvoyeeLe" IS DISTINCT FROM OLD."resiliationEnvoyeeLe"
       OR ((NEW."resiliationEffetLe" IS DISTINCT FROM OLD."resiliationEffetLe"
         OR NEW."resiliationTermeLe" IS DISTINCT FROM OLD."resiliationTermeLe"
         OR NEW."resiliationCorrigeeLe" IS DISTINCT FROM OLD."resiliationCorrigeeLe"
         OR NEW."resiliationCorrigeeParId" IS DISTINCT FROM OLD."resiliationCorrigeeParId") AND NOT correction)) THEN
    RAISE EXCEPTION 'Contrat récurrent : une résiliation notée ne se modifie pas ; seule sa date d''effet se corrige, avec un motif.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."resiliationEffetLe" IS NOT NULL
     AND (NEW."periodiciteFacturationMois" IS DISTINCT FROM OLD."periodiciteFacturationMois"
       OR NEW."terme" IS DISTINCT FROM OLD."terme"
       OR NEW."dureeEngagementMois" IS DISTINCT FROM OLD."dureeEngagementMois"
       OR NEW."reconductionTacite" IS DISTINCT FROM OLD."reconductionTacite"
       OR NEW."tauxRemise" IS DISTINCT FROM OLD."tauxRemise"
       OR NEW."preavisMois" IS DISTINCT FROM OLD."preavisMois"
       OR NEW."dureeReconductionMois" IS DISTINCT FROM OLD."dureeReconductionMois"
       OR NEW."regimeConsommateur" IS DISTINCT FROM OLD."regimeConsommateur") THEN
    RAISE EXCEPTION 'Contrat récurrent : une résiliation est notée ; ses options ne changent plus (annulez d''abord la résiliation).' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- 2. Confirmation de la résiliation au client, notée (Iris n'envoie rien et ne rédige aucun courrier, R-K3-7) : date d'envoi,
--    canal (lettre ou courriel : supports durables, N-K3b3-2 de l'avis), référence facultative, auteur ; en ajout seul, avec
--    annulation motivée, comme l'information avant reconduction (K-3b-2). Liée à sa résiliation par l'instant de sa saisie
--    (B2 du contrôle du cadrage) ; elle garde le dernier jour du service qu'elle annonçait (R-K3b3-2) : après une correction de
--    la date d'effet, elle n'est plus en vigueur et une nouvelle confirmation se note. Seule la dernière confirmation non annulée
--    de la résiliation (par date d'envoi, puis par saisie) fait foi, même quand la date d'effet revient à une date déjà
--    annoncée (R-1029-1 de l'avis sur la PR #1029) : une nouvelle confirmation est refusée seulement si la dernière annonce déjà
--    le dernier jour noté. Seulement pour une résiliation à l'initiative du client, envoyée au plus tôt le jour de sa réception
--    et au plus tard aujourd'hui (fuseau de la société).
CREATE TABLE "ConfirmationResiliation" (
    "id" TEXT NOT NULL,
    "contratRecurrentId" TEXT NOT NULL,
    "resiliationNoteeLe" TIMESTAMP(3) NOT NULL,
    "dateFinAnnoncee" DATE NOT NULL,
    "dateEnvoi" DATE NOT NULL,
    "canal" TEXT NOT NULL,
    "reference" TEXT,
    "auteurId" TEXT NOT NULL,
    "auteurNom" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "motifAnnulation" TEXT,
    "annuleeLe" TIMESTAMPTZ(3),
    "annuleeParId" TEXT,
    "annuleeParNom" TEXT,

    CONSTRAINT "ConfirmationResiliation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ConfirmationResiliation_canal_check" CHECK ("canal" IN ('LETTRE', 'COURRIEL')),
    CONSTRAINT "ConfirmationResiliation_reference_check"
      CHECK ("reference" IS NULL OR char_length(btrim("reference")) BETWEEN 3 AND 100),
    CONSTRAINT "ConfirmationResiliation_auteur_nomme" CHECK (btrim("auteurNom") <> ''),
    CONSTRAINT "ConfirmationResiliation_annulation_check" CHECK (
      ("motifAnnulation" IS NULL AND "annuleeLe" IS NULL AND "annuleeParId" IS NULL AND "annuleeParNom" IS NULL) OR
      (char_length(btrim("motifAnnulation")) BETWEEN 3 AND 500 AND "annuleeLe" IS NOT NULL AND "annuleeParId" IS NOT NULL
        AND btrim("annuleeParNom") <> ''))
);

CREATE INDEX "ConfirmationResiliation_contratRecurrentId_idx" ON "ConfirmationResiliation"("contratRecurrentId");

ALTER TABLE "ConfirmationResiliation" ADD CONSTRAINT "ConfirmationResiliation_contratRecurrentId_fkey" FOREIGN KEY ("contratRecurrentId") REFERENCES "ContratRecurrent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ajout : horodatage imposé ; aucune annulation à la création ; la résiliation notée du contrat est celle que la confirmation
-- copie (même instant de saisie, même dernier jour du service), à l'initiative du client ; la dernière confirmation non annulée
-- de cette résiliation n'annonce pas déjà ce dernier jour (la ligne du contrat est verrouillée : deux ajouts simultanés ne
-- passent pas tous deux) ; date d'envoi entre la réception de la résiliation et le jour civil de la société. Modification : la seule annulation d'une confirmation qui ne l'est pas, instant
-- imposé. Suppression : refusée tant qu'aucune purge n'est écrite.
CREATE FUNCTION proteger_confirmation_resiliation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  fuseau text;
  contrat RECORD;
  derniere date;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."createdAt" := clock_timestamp();
    IF NEW."motifAnnulation" IS NOT NULL OR NEW."annuleeLe" IS NOT NULL OR NEW."annuleeParId" IS NOT NULL OR NEW."annuleeParNom" IS NOT NULL THEN
      RAISE EXCEPTION 'Confirmation de résiliation : une confirmation est notée sans annulation ; l''annulation est une modification à part.';
    END IF;
    SELECT "resiliationNoteeLe", "resiliationEffetLe", "resiliationDemandeLe", "resiliationInitiative" INTO contrat
      FROM "ContratRecurrent" WHERE "id" = NEW."contratRecurrentId" FOR UPDATE;
    IF contrat."resiliationNoteeLe" IS DISTINCT FROM NEW."resiliationNoteeLe"
       OR contrat."resiliationEffetLe"::date IS DISTINCT FROM NEW."dateFinAnnoncee"
       OR contrat."resiliationInitiative" IS DISTINCT FROM 'CLIENT' THEN
      RAISE EXCEPTION 'Confirmation de résiliation : elle porte sur la résiliation notée du contrat, à l''initiative du client, et en copie le dernier jour du service.';
    END IF;
    SELECT "dateFinAnnoncee" INTO derniere FROM "ConfirmationResiliation"
      WHERE "contratRecurrentId" = NEW."contratRecurrentId" AND "resiliationNoteeLe" = NEW."resiliationNoteeLe" AND "motifAnnulation" IS NULL
      ORDER BY "dateEnvoi" DESC, "createdAt" DESC, "id" COLLATE "C" DESC LIMIT 1;
    IF FOUND AND derniere = NEW."dateFinAnnoncee" THEN
      RAISE EXCEPTION 'Confirmation de résiliation : la dernière confirmation notée annonce déjà ce dernier jour du service.';
    END IF;
    SELECT NULLIF(btrim("fuseauHoraire"), '') INTO fuseau FROM "CompanySettings" WHERE "id" = 'singleton';
    IF NEW."dateEnvoi" < contrat."resiliationDemandeLe"::date
       OR NEW."dateEnvoi" > (clock_timestamp() AT TIME ZONE COALESCE(fuseau, 'Europe/Paris'))::date THEN
      RAISE EXCEPTION 'Confirmation de résiliation : la date d''envoi est entre la réception de la résiliation et aujourd''hui.';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."motifAnnulation" IS NOT NULL OR NEW."motifAnnulation" IS NULL OR
      NEW."id" IS DISTINCT FROM OLD."id" OR
      NEW."contratRecurrentId" IS DISTINCT FROM OLD."contratRecurrentId" OR
      NEW."resiliationNoteeLe" IS DISTINCT FROM OLD."resiliationNoteeLe" OR
      NEW."dateFinAnnoncee" IS DISTINCT FROM OLD."dateFinAnnoncee" OR
      NEW."dateEnvoi" IS DISTINCT FROM OLD."dateEnvoi" OR
      NEW."canal" IS DISTINCT FROM OLD."canal" OR
      NEW."reference" IS DISTINCT FROM OLD."reference" OR
      NEW."auteurId" IS DISTINCT FROM OLD."auteurId" OR
      NEW."auteurNom" IS DISTINCT FROM OLD."auteurNom" OR
      NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'Confirmation de résiliation : seule l''annulation motivée d''une confirmation non annulée est permise.';
    END IF;
    NEW."annuleeLe" := clock_timestamp();
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Confirmation de résiliation : une confirmation notée ne se supprime pas (aucune purge écrite).';
END $$;

CREATE TRIGGER confirmation_resiliation_protegee BEFORE INSERT OR UPDATE OR DELETE ON "ConfirmationResiliation"
  FOR EACH ROW EXECUTE FUNCTION proteger_confirmation_resiliation();
CREATE TRIGGER confirmation_resiliation_sans_vidage BEFORE TRUNCATE ON "ConfirmationResiliation"
  FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_journal_conserve();
