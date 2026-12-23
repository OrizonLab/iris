-- Lot K-3b-2 : information avant reconduction d'un contrat récurrent (code de la consommation, art. L215-1). Réponse de Nelson
-- du 22-12-2026 à 21:00:33 UTC à la carte du choix 8, « Oui, liste et envoi noté » (#995) ; R-K3-2 de l'avis de
-- l'expert-comptable du 22-12-2026 et son avis du 23-12-2026 sur K-3b-2 (R-K3b2-1 à R-K3b2-4, N-K3b2-2). Iris ne produit pas
-- le courrier : il note l'envoi fait par la société (date, canal, référence, auteur), en ajout seul, avec la reconduction
-- visée et la date limite et la fenêtre affichées au moment de la saisie (N-K3b2-2).
--
-- - Canaux, liste fermée (A3 de l'avis) : lettre nominative dédiée (remise en main propre ou recommandé compris, mode de
--   remise en référence) et courrier électronique dédié.
-- - Avertissement confirmé (envoi hors de la fenêtre légale) : le texte montré à l'auteur et confirmé par lui est gardé.
-- - Annulation motivée : la seule modification admise renseigne une fois le motif, l'instant (imposé par la base) et l'auteur.
-- - Conservation : durée non décidée (question posée à Nelson le 23-12-2026) ; d'ici là, aucune suppression ni aucun vidage
--   (choix par défaut, à confirmer).
CREATE TABLE "InformationReconduction" (
    "id" TEXT NOT NULL,
    "contratRecurrentId" TEXT NOT NULL,
    "dateReconduction" DATE NOT NULL,
    "dateLimite" DATE NOT NULL,
    "fenetreDebut" DATE NOT NULL,
    "fenetreFin" DATE NOT NULL,
    "dateEnvoi" DATE NOT NULL,
    "canal" TEXT NOT NULL,
    "reference" TEXT,
    "avertissement" TEXT,
    "auteurId" TEXT NOT NULL,
    "auteurNom" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "motifAnnulation" TEXT,
    "annuleeLe" TIMESTAMPTZ(3),
    "annuleeParId" TEXT,
    "annuleeParNom" TEXT,

    CONSTRAINT "InformationReconduction_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "InformationReconduction_canal_check" CHECK ("canal" IN ('LETTRE_NOMINATIVE', 'COURRIEL_DEDIE')),
    CONSTRAINT "InformationReconduction_dates_check"
      CHECK ("fenetreDebut" <= "fenetreFin" AND "fenetreFin" < "dateLimite" AND "dateLimite" < "dateReconduction"),
    CONSTRAINT "InformationReconduction_reference_check"
      CHECK ("reference" IS NULL OR char_length(btrim("reference")) BETWEEN 3 AND 100),
    CONSTRAINT "InformationReconduction_auteur_nomme" CHECK (btrim("auteurNom") <> ''),
    CONSTRAINT "InformationReconduction_avertissement_renseigne" CHECK ("avertissement" IS NULL OR btrim("avertissement") <> ''),
    CONSTRAINT "InformationReconduction_annulation_check" CHECK (
      ("motifAnnulation" IS NULL AND "annuleeLe" IS NULL AND "annuleeParId" IS NULL AND "annuleeParNom" IS NULL) OR
      (char_length(btrim("motifAnnulation")) BETWEEN 3 AND 500 AND "annuleeLe" IS NOT NULL AND "annuleeParId" IS NOT NULL
        AND btrim("annuleeParNom") <> ''))
);

CREATE INDEX "InformationReconduction_contratRecurrentId_dateReconduction_idx" ON "InformationReconduction"("contratRecurrentId", "dateReconduction");

-- Un contrat qui porte un envoi noté ne se supprime pas ; changer son identifiant est refusé par le déclencheur ci-dessous.
ALTER TABLE "InformationReconduction" ADD CONSTRAINT "InformationReconduction_contratRecurrentId_fkey" FOREIGN KEY ("contratRecurrentId") REFERENCES "ContratRecurrent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ajout : horodatage imposé ; aucune annulation à la création ; date d'envoi au plus tard le jour civil de la société (fuseau
-- de la société, Europe/Paris à défaut). Modification : la seule annulation d'un envoi qui ne l'est pas, instant imposé,
-- autres colonnes inchangées. Suppression : refusée tant que la durée de conservation n'est pas décidée.
CREATE FUNCTION proteger_information_reconduction() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  fuseau text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."createdAt" := clock_timestamp();
    IF NEW."motifAnnulation" IS NOT NULL OR NEW."annuleeLe" IS NOT NULL OR NEW."annuleeParId" IS NOT NULL OR NEW."annuleeParNom" IS NOT NULL THEN
      RAISE EXCEPTION 'Information avant reconduction : un envoi est noté sans annulation ; l''annulation est une modification à part.';
    END IF;
    SELECT NULLIF(btrim("fuseauHoraire"), '') INTO fuseau FROM "CompanySettings" WHERE "id" = 'singleton';
    IF NEW."dateEnvoi" > (clock_timestamp() AT TIME ZONE COALESCE(fuseau, 'Europe/Paris'))::date THEN
      RAISE EXCEPTION 'Information avant reconduction : la date d''envoi est au plus tard aujourd''hui.';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."motifAnnulation" IS NOT NULL OR NEW."motifAnnulation" IS NULL OR
      NEW."id" IS DISTINCT FROM OLD."id" OR
      NEW."contratRecurrentId" IS DISTINCT FROM OLD."contratRecurrentId" OR
      NEW."dateReconduction" IS DISTINCT FROM OLD."dateReconduction" OR
      NEW."dateLimite" IS DISTINCT FROM OLD."dateLimite" OR
      NEW."fenetreDebut" IS DISTINCT FROM OLD."fenetreDebut" OR
      NEW."fenetreFin" IS DISTINCT FROM OLD."fenetreFin" OR
      NEW."dateEnvoi" IS DISTINCT FROM OLD."dateEnvoi" OR
      NEW."canal" IS DISTINCT FROM OLD."canal" OR
      NEW."reference" IS DISTINCT FROM OLD."reference" OR
      NEW."avertissement" IS DISTINCT FROM OLD."avertissement" OR
      NEW."auteurId" IS DISTINCT FROM OLD."auteurId" OR
      NEW."auteurNom" IS DISTINCT FROM OLD."auteurNom" OR
      NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'Information avant reconduction : seule l''annulation motivée d''un envoi non annulé est permise.';
    END IF;
    NEW."annuleeLe" := clock_timestamp();
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Information avant reconduction : un envoi noté ne se supprime pas (durée de conservation non décidée).';
END $$;

CREATE TRIGGER information_reconduction_protegee BEFORE INSERT OR UPDATE OR DELETE ON "InformationReconduction"
  FOR EACH ROW EXECUTE FUNCTION proteger_information_reconduction();
CREATE TRIGGER information_reconduction_sans_vidage BEFORE TRUNCATE ON "InformationReconduction"
  FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_journal_conserve();
