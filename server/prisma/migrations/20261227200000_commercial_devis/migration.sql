-- Sous-lot I-1c du lot (i) : commercial du devis (réponses de Nelson du 27-12-2026 à I-1c, « Oui, obligatoire pour signer »,
-- et à Q-I-13, « Le commercial, lui-même seulement » ; issue #1080).

-- Commercial de l'affaire, porté par le devis ; RESTRICT : un commercial nommé sur un devis ne se supprime plus (#729).
ALTER TABLE "Devis" ADD COLUMN "commercialId" TEXT;
CREATE INDEX "Devis_commercialId_idx" ON "Devis"("commercialId");
ALTER TABLE "Devis" ADD CONSTRAINT "Devis_commercialId_fkey" FOREIGN KEY ("commercialId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Réglage de la société : commercial obligatoire pour signer un devis, activé par défaut (valeur choisie par Nelson).
ALTER TABLE "ParametresRemuneration" ADD COLUMN "commercialObligatoireDevis" BOOLEAN NOT NULL DEFAULT true;

-- Le commercial d'un devis signé rejoint son contenu figé. Corps repris de la migration 20261028120000_temps_passe_minimum,
-- avec la seule colonne "commercialId" ajoutée, et nommée dans le message de refus.
CREATE OR REPLACE FUNCTION figer_contenu_devis_signe() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "DevisSignature" WHERE "devisId" = OLD."id") THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Devis signé : il ne se supprime pas.';
  END IF;
  IF (NEW."dossierId", NEW."numero", NEW."version", NEW."clientId", NEW."objet", NEW."totalHt", NEW."totalTva", NEW."totalTtc", NEW."acompteExige", NEW."tauxAcompte", NEW."createdAt", NEW."auTempsPasse", NEW."pasTempsPasseMinutes", NEW."tempsMinimumMinutes", NEW."commercialId")
     IS DISTINCT FROM
     (OLD."dossierId", OLD."numero", OLD."version", OLD."clientId", OLD."objet", OLD."totalHt", OLD."totalTva", OLD."totalTtc", OLD."acompteExige", OLD."tauxAcompte", OLD."createdAt", OLD."auTempsPasse", OLD."pasTempsPasseMinutes", OLD."tempsMinimumMinutes", OLD."commercialId") THEN
    RAISE EXCEPTION 'Devis signé : client, objet, date, montants, acompte exigé, temps passé (marqueur, pas et minimum) et commercial sont figés, créez une nouvelle révision.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Pas de signature sans commercial tant que le réglage est activé (ligne absente : activé, comme la valeur par défaut), dès
-- qu'un commercial actif existe dans la société : sans aucun commercial à choisir, l'exigence ne bloque pas toutes les
-- signatures (comme « un chantier doit toujours avoir un commercial rattaché », chantiers/metier.ts ; choix par défaut, à
-- confirmer). Le serveur refuse d'abord avec un message clair ; cette garde vaut pour toute écriture.
CREATE OR REPLACE FUNCTION exiger_commercial_devis_signe() RETURNS trigger AS $$
BEGIN
  IF COALESCE((SELECT "commercialObligatoireDevis" FROM "ParametresRemuneration" WHERE "id" = 'singleton'), true)
     AND (SELECT "commercialId" FROM "Devis" WHERE "id" = NEW."devisId") IS NULL
     AND EXISTS (SELECT 1 FROM "User" WHERE "actif" AND ("role" = 'COMMERCIAL' OR ("role" IN ('ADMIN', 'SUPERADMIN') AND "estCommercial"))) THEN
    RAISE EXCEPTION 'Devis sans commercial : la société exige un commercial pour signer un devis.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "DevisSignature_commercial" BEFORE INSERT ON "DevisSignature"
FOR EACH ROW EXECUTE FUNCTION exiger_commercial_devis_signe();

-- Le journal d'un devis reçoit aussi le changement de son commercial (CHANGEMENT_COMMERCIAL) : commercial avant et après
-- présents (identifiant ou vide), différents, sans motif. Contrainte reprise de la migration 20261216060000_journal_devis
-- pour le changement de statut, inchangé.
ALTER TABLE "JournalSaisieChantier" DROP CONSTRAINT "JournalSaisieChantier_devis_check";
ALTER TABLE "JournalSaisieChantier" ADD CONSTRAINT "JournalSaisieChantier_devis_check"
  CHECK (("devisId" IS NULL AND "cible" <> 'DEVIS')
    OR ("devisId" IS NOT NULL AND "cible" = 'DEVIS' AND "cibleId" = "devisId" AND (
      ("action" = 'CHANGEMENT_STATUT'
        AND COALESCE(jsonb_typeof("avant" -> 'statut') = 'string', false) AND COALESCE(jsonb_typeof("apres" -> 'statut') = 'string', false)
        AND ("avant" ->> 'statut') <> ("apres" ->> 'statut')
        AND ("motif" IS NULL OR btrim("motif") <> ''))
      OR ("action" = 'CHANGEMENT_COMMERCIAL' AND "motif" IS NULL
        AND COALESCE(jsonb_typeof("avant" -> 'commercialId') IN ('string', 'null'), false)
        AND COALESCE(jsonb_typeof("apres" -> 'commercialId') IN ('string', 'null'), false)
        AND ("avant" -> 'commercialId') IS DISTINCT FROM ("apres" -> 'commercialId')))));
