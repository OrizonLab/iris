-- Lot CR-S2 : abandon d'un brouillon de facture d'échéance d'un contrat récurrent (K-1b QN-5, réponse de Nelson du
-- 13-12-2026, « QN-5: abandonn avec trace au journal » ; Q6 e B : « abandon d'un brouillon d'échéance, jamais numéroté,
-- avec un motif journalisé. — L'échéance est libérée. — Il faut un état nouveau dans le cycle des pièces, fixé par votre
-- décision du 19-10-2026 (#221) »). Lecture retenue, à corriger par Nelson : un statut ABANDONNEE, final, sans numéro.
-- Le brouillon abandonné reste en base avec son journal et son registre (journal en ajout seul, registre figé : aucune
-- suppression). Il est un non-brouillon pour le figement (en-tête, lignes, ventilation, montants, état final) et un
-- brouillon pour les exigences de l'émission (ni copies, ni identité de l'émetteur, ni écritures, ni contrôle de
-- cohérence) : B2 du contrôle de cohérence du cadrage. Règle d'intégrité, gardée dans le code (règle permanente 1).
-- Aucune ligne existante n'est réécrite (règle 4).

-- 1. Valeur du statut, et sa portée : un brouillon de facture d'échéance, jamais numéroté ni scellé.
ALTER TABLE "Facture" DROP CONSTRAINT "Facture_statut_check";
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_statut_check" CHECK ("statut" IN ('BROUILLON', 'EMISE', 'REGLEE', 'ANNULEE', 'ABANDONNEE'));
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_abandon_check" CHECK (
  "statut" <> 'ABANDONNEE'
  OR ("origine" = 'CONTRAT_RECURRENT' AND "type" = 'FACTURE' AND "numero" IS NULL AND NOT "ecrituresScellees")
);

-- 2. Cycle des pièces (#221, étendu) : une pièce ne naît pas abandonnée ; seul un brouillon s'abandonne ; l'abandon est
-- final. Le reste du cycle est inchangé.
CREATE OR REPLACE FUNCTION verifier_transition_statut_facture() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."statut" IN ('REGLEE', 'ANNULEE', 'ABANDONNEE') THEN
      RAISE EXCEPTION 'Création hors du cycle des pièces : une pièce naît brouillon ou émise, pas « % ».', NEW."statut";
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."statut" IS NOT DISTINCT FROM OLD."statut" THEN
    RETURN NEW;
  END IF;
  IF (OLD."statut" = 'BROUILLON' AND NEW."statut" IN ('EMISE', 'ABANDONNEE'))
     OR (NEW."type" = 'FACTURE' AND (
       (OLD."statut" = 'EMISE' AND NEW."statut" IN ('REGLEE', 'ANNULEE')) OR
       (OLD."statut" = 'REGLEE' AND NEW."statut" = 'EMISE'))) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Transition de statut hors du cycle des pièces : % → %.', OLD."statut", NEW."statut";
END $$;

-- 3. Exigences de l'émission : un brouillon abandonné n'a ni copies, ni identité de l'émetteur, ni écritures.
ALTER TABLE "Facture" DROP CONSTRAINT "Facture_copies_emission_check";
ALTER TABLE "Facture" ADD CONSTRAINT "Facture_copies_emission_check" CHECK (
  CASE
    WHEN "statut" IN ('BROUILLON', 'ABANDONNEE') THEN "optionDebitsEmission" IS NULL AND "mentionRegularisation" IS NULL
      AND "clientTypeClient" IS NULL AND "clientSiren" IS NULL AND "clientSiret" IS NULL AND "clientTvaIntra" IS NULL
      AND "clientAdresseFacturationElectronique" IS NULL AND "clientSiteAdresse" IS NULL AND "clientSiteComplementAdresse" IS NULL
      AND "clientSiteCodePostal" IS NULL AND "clientSiteVille" IS NULL AND "clientSiteCodePays" IS NULL
      AND "paiementMoyenAttendu" IS NULL AND "paiementIban" IS NULL AND "paiementBic" IS NULL
      AND "lieuExecutionAdresse" IS NULL AND "lieuExecutionComplementAdresse" IS NULL AND "lieuExecutionCodePostal" IS NULL
      AND "lieuExecutionVille" IS NULL AND "lieuExecutionCodePays" IS NULL AND "lieuExecutionTexte" IS NULL
    WHEN "origine" = 'CONTRAT_RECURRENT' AND "type" = 'FACTURE' THEN "optionDebitsEmission" IS NOT NULL
    ELSE "mentionRegularisation" IS NULL
  END
);

CREATE OR REPLACE FUNCTION exiger_identite_emetteur_emission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."statut" NOT IN ('BROUILLON', 'ABANDONNEE') AND NEW."identiteEmetteurId" IS NULL
     AND (TG_OP = 'INSERT' OR OLD."statut" = 'BROUILLON') THEN
    RAISE EXCEPTION 'Une pièce ne s’émet qu’avec l’identité de l’émetteur figée.';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION verifier_equilibre_ecritures_facture() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE piece_id TEXT; piece RECORD;
BEGIN
  IF TG_TABLE_NAME = 'Facture' THEN
    piece_id := NEW."id";
  ELSIF TG_OP = 'DELETE' THEN
    piece_id := OLD."factureId";
  ELSE
    piece_id := NEW."factureId";
  END IF;
  SELECT "statut", "ecrituresScellees", "totalTtc", "type" INTO piece FROM "Facture" WHERE "id" = piece_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF piece."statut" NOT IN ('BROUILLON', 'ABANDONNEE') THEN
    IF NOT piece."ecrituresScellees" OR
      (SELECT COUNT(*) = 0 OR SUM("debit" - "credit") <> 0 OR
        SUM("debit") <> CASE WHEN piece."type" = 'AVOIR' THEN 0 ELSE piece."totalTtc" END AND piece."type" <> 'AVOIR' OR
        SUM("credit") <> piece."totalTtc" AND piece."type" = 'AVOIR'
       FROM "EcritureFacture" WHERE "factureId" = piece_id) THEN
      RAISE EXCEPTION 'Écritures comptables non scellées, absentes ou déséquilibrées pour la pièce %', piece_id;
    END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION verifier_coherence_piece(piece_id TEXT) RETURNS void LANGUAGE plpgsql AS $$
DECLARE piece RECORD; sens INTEGER; ventile RECORD; ecart RECORD;
BEGIN
  SELECT "type", "statut", "totalHt", "totalTva", "totalTtc" INTO piece FROM "Facture" WHERE "id" = piece_id;
  IF NOT FOUND OR piece."statut" IN ('BROUILLON', 'ABANDONNEE') THEN
    RETURN;
  END IF;
  -- 1. Signes.
  IF piece."totalHt" < 0 OR piece."totalTva" < 0 OR piece."totalTtc" < 0
     OR EXISTS (SELECT 1 FROM ventilation_tva_piece(piece_id) v WHERE v.ht < 0 OR v.tva < 0 OR v.ttc < 0)
     OR EXISTS (SELECT 1 FROM "FactureLigne" l WHERE l."factureId" = piece_id AND (l."totalHt" < 0 OR l."totalTtc" < 0)) THEN
    RAISE EXCEPTION 'La pièce % porte un montant négatif (totaux, ventilation de TVA ou lignes).', piece_id;
  END IF;
  -- 2. Totaux : TTC = HT + TVA ; ventilation égale aux totaux.
  SELECT COALESCE(SUM(v.ht), 0) AS ht, COALESCE(SUM(v.tva), 0) AS tva, COALESCE(bool_and(v.ttc = v.ht + v.tva), TRUE) AS ttc_juste
  INTO ventile FROM ventilation_tva_piece(piece_id) v;
  IF piece."totalTtc" <> piece."totalHt" + piece."totalTva" OR ventile.ht <> piece."totalHt" OR ventile.tva <> piece."totalTva" OR NOT ventile.ttc_juste THEN
    RAISE EXCEPTION 'La pièce % n''a pas des totaux égaux à sa ventilation de TVA (HT, TVA, TTC = HT + TVA).', piece_id;
  END IF;
  -- 3. Lignes : à chaque taux, somme des HT de ligne = HT de la ventilation.
  SELECT COALESCE(v.taux, l.taux) AS taux INTO ecart
  FROM (SELECT taux, ht FROM ventilation_tva_piece(piece_id)) v
  FULL JOIN (SELECT "tauxTva" AS taux, SUM("totalHt") AS ht FROM "FactureLigne" WHERE "factureId" = piece_id GROUP BY "tauxTva") l ON l.taux = v.taux
  WHERE v.taux IS NULL OR COALESCE(v.ht, 0) <> COALESCE(l.ht, 0)
  ORDER BY 1
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Les lignes de la pièce % ne suivent pas sa ventilation à la TVA de % %%.', piece_id, ecart.taux;
  END IF;
  -- 4. Écritures : clés connues ; client = TTC ; vente par nature = lignes ; TVA par taux = ventilation.
  sens := CASE WHEN piece."type" = 'AVOIR' THEN -1 ELSE 1 END;
  SELECT e."cle" AS cle INTO ecart FROM "EcritureFacture" e WHERE e."factureId" = piece_id AND NOT (
       (e."cle" IN ('CLIENT', 'VENTE_PRESTATION', 'VENTE_ARTICLE') AND e."tauxTva" IS NULL)
       OR (e."cle" LIKE 'TVA:%' AND e."tauxTva" IS NOT NULL))
  ORDER BY e."cle"
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'La pièce % porte une écriture comptable de clé inconnue (%).', piece_id, ecart.cle;
  END IF;
  IF (SELECT COALESCE(SUM(e."debit" - e."credit"), 0) * sens FROM "EcritureFacture" e WHERE e."factureId" = piece_id AND e."cle" = 'CLIENT') <> piece."totalTtc" THEN
    RAISE EXCEPTION 'L''écriture client de la pièce % ne vaut pas son TTC.', piece_id;
  END IF;
  SELECT COALESCE(e.cle, l.cle) AS cle INTO ecart
  FROM (SELECT "cle" AS cle, SUM("credit" - "debit") * sens AS montant FROM "EcritureFacture" WHERE "factureId" = piece_id AND "cle" LIKE 'VENTE\_%' GROUP BY "cle") e
  FULL JOIN (SELECT 'VENTE_' || "nature" AS cle, SUM("totalHt") AS montant FROM "FactureLigne" WHERE "factureId" = piece_id GROUP BY "nature") l ON l.cle = e.cle
  WHERE COALESCE(e.montant, 0) <> COALESCE(l.montant, 0)
  ORDER BY 1
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Les écritures de vente de la pièce % ne suivent pas ses lignes (%).', piece_id, ecart.cle;
  END IF;
  SELECT COALESCE(e.taux, v.taux) AS taux INTO ecart
  FROM (SELECT "tauxTva" AS taux, SUM("credit" - "debit") * sens AS montant FROM "EcritureFacture" WHERE "factureId" = piece_id AND "tauxTva" IS NOT NULL GROUP BY "tauxTva") e
  FULL JOIN (SELECT taux, tva FROM ventilation_tva_piece(piece_id)) v ON v.taux = e.taux
  WHERE v.taux IS NULL OR COALESCE(e.montant, 0) <> v.tva
  ORDER BY 1
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Les écritures de TVA de la pièce % ne suivent pas sa ventilation à la TVA de % %%.', piece_id, ecart.taux;
  END IF;
END $$;

-- 4. Figement : aucune écriture comptable, ligne ni ventilation ne s'ajoute à un brouillon abandonné (la modification et
-- la suppression étaient déjà refusées hors brouillon).
CREATE OR REPLACE FUNCTION verifier_insertion_ecriture_facture() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE piece RECORD;
BEGIN
  SELECT "ecrituresScellees", "statut" INTO piece FROM "Facture" WHERE "id" = NEW."factureId" FOR NO KEY UPDATE;
  IF piece."ecrituresScellees" THEN
    RAISE EXCEPTION 'Écriture comptable scellée : insertion interdite';
  END IF;
  IF piece."statut" = 'ABANDONNEE' THEN
    RAISE EXCEPTION 'Brouillon abandonné : insertion d’écriture comptable interdite';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION figer_contenu_facture_emise() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE piece RECORD;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT "statut", "ecrituresScellees" INTO piece FROM "Facture" WHERE "id" = OLD."factureId" FOR NO KEY UPDATE;
    IF piece."statut" <> 'BROUILLON' OR piece."ecrituresScellees" THEN
      RAISE EXCEPTION '%', TG_ARGV[0];
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  SELECT "statut", "ecrituresScellees" INTO piece FROM "Facture" WHERE "id" = NEW."factureId" FOR NO KEY UPDATE;
  IF piece."ecrituresScellees" OR piece."statut" = 'ABANDONNEE' OR (TG_OP = 'UPDATE' AND piece."statut" <> 'BROUILLON') THEN
    RAISE EXCEPTION '%', TG_ARGV[0];
  END IF;
  RETURN NEW;
END $$;

-- 5. L'abandon libère les échéances facturées du brouillon, comme l'avoir total d'une facture émise (Q6 e B : « L'échéance
-- est libérée. »), dans la même transaction.
DROP TRIGGER facture_annulee_libere_echeances ON "Facture";
CREATE TRIGGER facture_annulee_libere_echeances AFTER UPDATE ON "Facture"
FOR EACH ROW
WHEN (OLD."statut" IS DISTINCT FROM NEW."statut" AND NEW."statut" IN ('ANNULEE', 'ABANDONNEE'))
EXECUTE FUNCTION liberer_echeances_facture_annulee();

CREATE OR REPLACE FUNCTION figer_echeance_facturee() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Une échéance facturée ne se supprime pas.' USING ERRCODE = 'check_violation';
  END IF;
  IF pg_trigger_depth() > 1 AND NOT OLD."annulee" AND NEW."annulee"
     AND (to_jsonb(NEW) - 'annulee') = (to_jsonb(OLD) - 'annulee') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Une échéance facturée ne se modifie pas : seuls l''avoir total de sa facture ou l''abandon de son brouillon la libèrent.' USING ERRCODE = 'check_violation';
END $$;

-- 6. Une période, une seule facture non annulée ni abandonnée : un brouillon abandonné ne bloque plus une nouvelle facture
-- de sa période.
DROP INDEX "Facture_echeance_contrat_recurrent_unique";
CREATE UNIQUE INDEX "Facture_echeance_contrat_recurrent_unique" ON "Facture" ("contratRecurrentId", "echeanceDebut")
  WHERE "type" = 'FACTURE' AND "statut" NOT IN ('ANNULEE', 'ABANDONNEE') AND "echeanceDebut" IS NOT NULL;

-- 7. Contrat : un brouillon abandonné ne le fige plus (K-1b Q6 b A et Q6 e B : « un brouillon ne bloque plus rien
-- durablement » ; B1 du contrôle du cadrage) ; une facture émise, même annulée depuis, le fige toujours. Message de
-- l'annulation : le brouillon s'abandonne, la facture émise s'annule par un avoir.
CREATE OR REPLACE FUNCTION garder_contrat_recurrent_facture() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."libelle" IS DISTINCT FROM OLD."libelle"
      OR NEW."dateSignature" IS DISTINCT FROM OLD."dateSignature"
      OR NEW."periodiciteFacturationMois" IS DISTINCT FROM OLD."periodiciteFacturationMois"
      OR NEW."terme" IS DISTINCT FROM OLD."terme"
      OR NEW."dureeEngagementMois" IS DISTINCT FROM OLD."dureeEngagementMois"
      OR NEW."reconductionTacite" IS DISTINCT FROM OLD."reconductionTacite"
      OR NEW."tauxRemise" IS DISTINCT FROM OLD."tauxRemise")
     AND EXISTS (SELECT 1 FROM "Facture" WHERE "contratRecurrentId" = NEW."id" AND "type" = 'FACTURE' AND "statut" <> 'ABANDONNEE') THEN
    RAISE EXCEPTION 'Contrat récurrent : il a une facture d''échéance ; il ne se modifie plus.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."statut" = 'ANNULE' AND OLD."statut" IS DISTINCT FROM 'ANNULE'
     AND EXISTS (SELECT 1 FROM "EcheanceFacturee" WHERE "contratRecurrentId" = NEW."id" AND NOT "annulee") THEN
    RAISE EXCEPTION 'Contrat récurrent : il a une facture d''échéance non annulée ; abandonnez son brouillon, ou annulez par un avoir la facture émise.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
