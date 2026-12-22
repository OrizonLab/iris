-- K-2e : raison obligatoire quand un avertissement de transmission est confirmé. Réponse de Nelson du 22-12-2026 à
-- 18:25:20 UTC à Q-989-1, « Oui, une raison obligatoire » ; bornes de l'option (c) de l'avis de l'expert-comptable sur #989
-- (lecture retenue) : 3 à 500 caractères, gardée avec la transmission et conservée de même (même ligne : même durée, même
-- purge, même gel). Les transmissions déjà notées ne sont pas reprises (règle 4 : aucune donnée réelle) : la contrainte et le
-- déclencheur ne visent que la raison renseignée et les ajouts.
ALTER TABLE "TransmissionFacture" ADD COLUMN "raisonAvertissement" TEXT;
ALTER TABLE "TransmissionFacture" ADD CONSTRAINT "TransmissionFacture_raison_avertissement_check" CHECK (
  "raisonAvertissement" IS NULL OR ("avertissement" IS NOT NULL AND char_length(btrim("raisonAvertissement")) BETWEEN 3 AND 500)
);

-- Déclencheur de 20261222160000_transmission_facture_hors_iris repris à l'identique, avec deux ajouts : à l'ajout, un
-- avertissement sans raison est refusé ; à l'annulation, la raison reste inchangée.
-- Ajout : horodatage imposé ; aucune annulation à la création ; un avertissement avec sa raison (K-2e) ; pièce émise
-- (numérotée, émise, réglée ou annulée) ; date déclarée entre la date d'émission de la pièce et le jour civil de la société
-- (fuseau de la société, Europe/Paris à défaut).
-- Modification : la seule annulation d'une transmission qui ne l'est pas, instant imposé, autres colonnes (raison comprise)
-- inchangées.
-- Suppression : une fois la conservation échue.
CREATE OR REPLACE FUNCTION proteger_transmission_facture() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  fuseau text;
  emission date;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."createdAt" := clock_timestamp();
    IF NEW."motifAnnulation" IS NOT NULL OR NEW."annuleeLe" IS NOT NULL OR NEW."annuleeParId" IS NOT NULL OR NEW."annuleeParNom" IS NOT NULL THEN
      RAISE EXCEPTION 'Transmission d''une facture : une transmission est notée sans annulation ; l''annulation est une modification à part.';
    END IF;
    IF NEW."avertissement" IS NOT NULL AND NEW."raisonAvertissement" IS NULL THEN
      RAISE EXCEPTION 'Transmission d''une facture : un avertissement confirmé exige la raison de la transmission.';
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
      NEW."raisonAvertissement" IS DISTINCT FROM OLD."raisonAvertissement" OR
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
