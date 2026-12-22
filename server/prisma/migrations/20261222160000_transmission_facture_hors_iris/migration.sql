-- Lot K-2d : transmission d'une facture ou d'un avoir émis faite hors d'Iris, notée avec sa date et son canal (réponse de
-- Nelson du 22-12-2026 à 10:34:07 UTC à Q-981-5, « Oui, date et canal » ; huit choix du commentaire 7953976007 de #980 ;
-- section 7 de l'avis de l'expert-comptable sur #986 ; B3 du contrôle avant le code de K-2c). Table propre, et non le journal
-- des envois (EnvoiDocument), dont chaque ligne dit un courriel préparé ou envoyé par Iris, avec son destinataire et son objet.
--
-- - Canaux, liste fermée (choix 1) : plateforme agréée, Chorus Pro, courrier, remise en main propre, courriel envoyé hors d'Iris.
-- - Date déclarée (choix 2) : au plus tôt la date d'émission de la pièce, au plus tard le jour civil de la société ; l'auteur et
--   l'horodatage de la saisie, imposé par la base, sont gardés à part.
-- - Avertissement confirmé (choix 6) : le texte montré à l'auteur et confirmé par lui est gardé avec la transmission.
-- - Annulation motivée (choix 5 ; B3) : la seule modification admise renseigne une fois le motif, l'instant (imposé par la base)
--   et l'auteur de l'annulation ; rien d'autre ne change, rien ne s'efface, comme la contre-passation d'un règlement.
-- - Conservation (choix 8) : dix ans, règle (d), depuis la saisie ou, pour une transmission annulée, depuis son annulation ;
--   jamais pendant un gel en cas de litige du client de la pièce ; vidage refusé.
CREATE TABLE "TransmissionFacture" (
    "id" TEXT NOT NULL,
    "factureId" TEXT NOT NULL,
    "canal" TEXT NOT NULL,
    "dateTransmission" DATE NOT NULL,
    "avertissement" TEXT,
    "auteurId" TEXT NOT NULL,
    "auteurNom" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "motifAnnulation" TEXT,
    "annuleeLe" TIMESTAMPTZ(3),
    "annuleeParId" TEXT,
    "annuleeParNom" TEXT,

    CONSTRAINT "TransmissionFacture_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TransmissionFacture_canal_check"
      CHECK ("canal" IN ('PLATEFORME_AGREEE', 'CHORUS_PRO', 'COURRIER', 'REMISE_EN_MAIN_PROPRE', 'COURRIEL_HORS_IRIS')),
    CONSTRAINT "TransmissionFacture_auteur_nomme" CHECK (btrim("auteurNom") <> ''),
    CONSTRAINT "TransmissionFacture_avertissement_renseigne" CHECK ("avertissement" IS NULL OR btrim("avertissement") <> ''),
    CONSTRAINT "TransmissionFacture_annulation_check" CHECK (
      ("motifAnnulation" IS NULL AND "annuleeLe" IS NULL AND "annuleeParId" IS NULL AND "annuleeParNom" IS NULL) OR
      (char_length(btrim("motifAnnulation")) BETWEEN 3 AND 500 AND "annuleeLe" IS NOT NULL AND "annuleeParId" IS NOT NULL
        AND btrim("annuleeParNom") <> ''))
);

CREATE INDEX "TransmissionFacture_factureId_createdAt_idx" ON "TransmissionFacture"("factureId", "createdAt");

-- Une pièce qui porte une transmission ne se supprime pas ; changer son identifiant est refusé par le déclencheur ci-dessous.
ALTER TABLE "TransmissionFacture" ADD CONSTRAINT "TransmissionFacture_factureId_fkey" FOREIGN KEY ("factureId") REFERENCES "Facture"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Échéance : règle (d) depuis la saisie, ou depuis l'annulation si elle est plus tardive (les deux entrées sont gardées dix
-- ans, section 7, point 4, de l'avis sur #986) ; jamais pendant un gel du client de la pièce (lot C-b).
CREATE FUNCTION "transmission_facture_echue"(facture text, notee timestamptz, annulee timestamptz, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT "conservation_dix_ans_echue"(GREATEST(notee, COALESCE(annulee, notee)) AT TIME ZONE 'UTC', maintenant)
    AND NOT "client_conservation_gele"((SELECT f."clientId" FROM "Facture" f WHERE f."id" = facture));
$$;

-- Ajout : horodatage imposé ; aucune annulation à la création ; pièce émise (numérotée, émise, réglée ou annulée) ; date
-- déclarée entre la date d'émission de la pièce et le jour civil de la société (fuseau de la société, Europe/Paris à défaut).
-- Modification : la seule annulation d'une transmission qui ne l'est pas, instant imposé, autres colonnes inchangées.
-- Suppression : une fois la conservation échue.
CREATE FUNCTION proteger_transmission_facture() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  fuseau text;
  emission date;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."createdAt" := clock_timestamp();
    IF NEW."motifAnnulation" IS NOT NULL OR NEW."annuleeLe" IS NOT NULL OR NEW."annuleeParId" IS NOT NULL OR NEW."annuleeParNom" IS NOT NULL THEN
      RAISE EXCEPTION 'Transmission d''une facture : une transmission est notée sans annulation ; l''annulation est une modification à part.';
    END IF;
    SELECT f."dateEmission"::date INTO emission FROM "Facture" f
      WHERE f."id" = NEW."factureId" AND f."numero" IS NOT NULL AND f."statut" IN ('EMISE', 'REGLEE', 'ANNULEE');
    IF emission IS NULL THEN
      RAISE EXCEPTION 'Transmission d''une facture : seule une facture ou un avoir émis se transmet.';
    END IF;
    SELECT NULLIF(btrim("fuseauHoraire"), '') INTO fuseau FROM "CompanySettings" WHERE "id" = 'singleton';
    IF NEW."dateTransmission" < emission
      OR NEW."dateTransmission" > (clock_timestamp() AT TIME ZONE COALESCE(fuseau, 'Europe/Paris'))::date THEN
      RAISE EXCEPTION 'Transmission d''une facture : la date est comprise entre la date d''émission de la pièce et aujourd''hui.';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."motifAnnulation" IS NOT NULL OR NEW."motifAnnulation" IS NULL OR
      NEW."id" IS DISTINCT FROM OLD."id" OR
      NEW."factureId" IS DISTINCT FROM OLD."factureId" OR
      NEW."canal" IS DISTINCT FROM OLD."canal" OR
      NEW."dateTransmission" IS DISTINCT FROM OLD."dateTransmission" OR
      NEW."avertissement" IS DISTINCT FROM OLD."avertissement" OR
      NEW."auteurId" IS DISTINCT FROM OLD."auteurId" OR
      NEW."auteurNom" IS DISTINCT FROM OLD."auteurNom" OR
      NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'Transmission d''une facture : seule l''annulation motivée d''une transmission non annulée est permise.';
    END IF;
    NEW."annuleeLe" := clock_timestamp();
    RETURN NEW;
  END IF;
  IF NOT "transmission_facture_echue"(OLD."factureId", OLD."createdAt", OLD."annuleeLe") THEN
    RAISE EXCEPTION 'Transmission d''une facture : une transmission ne se supprime qu''une fois sa durée de conservation échue.';
  END IF;
  RETURN OLD;
END $$;

CREATE TRIGGER transmission_facture_protegee BEFORE INSERT OR UPDATE OR DELETE ON "TransmissionFacture"
  FOR EACH ROW EXECUTE FUNCTION proteger_transmission_facture();
CREATE TRIGGER transmission_facture_sans_vidage BEFORE TRUNCATE ON "TransmissionFacture"
  FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_journal_conserve();
