-- Lot FE-2b-1 : unité et cas de TVA à 0 % des lignes de facture (cadrage FE-2b v3 du 13-12-2026, § 4 ; réponses Q1 A, Q5 A,
-- Q6 A, Q7 B et Q8 A de Nelson du 06-12-2026, lecture retenue, à confirmer ; avis de l'expert-comptable du 13-12-2026,
-- « favorable sous réserves », sur le cadrage). Aucun montant ne change : aucun calcul ne lit les colonnes nouvelles.
--
-- Règle 4 de la méthode : aucune donnée réelle, aucune reprise. Les deux tables sont vides à l'installation et le restent
-- (aucun amorçage) ; les colonnes nouvelles des lignes sont nulles pour les lignes existantes. Aucune variable d'environnement.

-- 1. Cas de TVA à 0 % (Q6 A). Règles de la norme, lues par l'expert-comptable le 13-12-2026 (avis, § 2), gardées dans le code
-- (règle permanente 1) et ici :
--   - catégories de BR-FR-15 moins S, qui exige un taux non nul (BR-S-5) ;
--   - Z ne porte aucun motif, ni code ni texte (BR-Z-10, profil EN16931 : la plus stricte des deux règles, [A] la disant
--     « Ne s'applique plus en EXTENDED ») ;
--   - E, AE, K, G et O exigent un motif, code ou texte (BR-E-10, BR-AE-10, BR-IC-10, BR-G-10, BR-O-10).
-- Les choix plus stricts de l'avis (code et texte hors Z, paires catégorie ↔ code, mention « Autoliquidation » d'un cas AE,
-- VATEX-FR-CNWVAT refusé) et l'appartenance du code aux listes officielles sont tenus par l'API
-- (src/domaines/tvaZeroUnites/metier.ts), pour changer sans migration.
CREATE TABLE "CasTvaZero" (
    "id" TEXT NOT NULL,
    "libelle" TEXT NOT NULL,
    "tvaCategorie" TEXT NOT NULL,
    "tvaMotifCode" TEXT,
    "tvaMotifTexte" TEXT,
    "tvaMention" TEXT NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CasTvaZero_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CasTvaZero_libelle_key" ON "CasTvaZero"("libelle");
ALTER TABLE "CasTvaZero" ADD CONSTRAINT "CasTvaZero_tvaCategorie_check" CHECK ("tvaCategorie" IN ('E', 'AE', 'K', 'G', 'O', 'Z'));
ALTER TABLE "CasTvaZero" ADD CONSTRAINT "CasTvaZero_motif_check" CHECK (
  CASE WHEN "tvaCategorie" = 'Z' THEN "tvaMotifCode" IS NULL AND "tvaMotifTexte" IS NULL
       ELSE "tvaMotifCode" IS NOT NULL OR "tvaMotifTexte" IS NOT NULL END
);
ALTER TABLE "CasTvaZero" ADD CONSTRAINT "CasTvaZero_textes_check" CHECK (
  char_length("libelle") BETWEEN 1 AND 100
  AND char_length("tvaMention") BETWEEN 1 AND 500
  AND ("tvaMotifTexte" IS NULL OR char_length("tvaMotifTexte") BETWEEN 1 AND 500)
);

-- 2. Correspondance « unité de la société → code officiel » (Q5 A). Le texte de l'unité est comparé exactement, majuscules
-- comprises (choix M-4, à confirmer) ; le code a la forme des codes de la liste officielle (BR-CL-23, 2 162 codes de deux ou
-- trois caractères), son appartenance est contrôlée par l'API.
CREATE TABLE "CorrespondanceUnite" (
    "id" TEXT NOT NULL,
    "unite" TEXT NOT NULL,
    "uniteCode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CorrespondanceUnite_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CorrespondanceUnite_unite_key" ON "CorrespondanceUnite"("unite");
ALTER TABLE "CorrespondanceUnite" ADD CONSTRAINT "CorrespondanceUnite_unite_check" CHECK (char_length("unite") BETWEEN 1 AND 40 AND "unite" = btrim("unite"));
ALTER TABLE "CorrespondanceUnite" ADD CONSTRAINT "CorrespondanceUnite_uniteCode_check" CHECK ("uniteCode" ~ '^[A-Z0-9]{2,3}$');

-- 3. Lignes de facture : unité et cas choisis sur le brouillon ; code d'unité et copies du cas posés à l'émission, avant le
-- passage à EMISE (src/domaines/factures/lignesTva.ts), puis figés par facture_ligne_figee (migration
-- 20261018120000_factures_emises_figees), comme toute colonne d'une ligne. L'absence de copie sur un brouillon est garantie
-- par l'API : un CHECK ne lit pas le statut de la facture (choix M-10, à confirmer, comme le choix 8 de #837).
ALTER TABLE "FactureLigne" ADD COLUMN     "casTvaZeroId" TEXT,
ADD COLUMN     "tvaCategorie" TEXT,
ADD COLUMN     "tvaMention" TEXT,
ADD COLUMN     "tvaMotifCode" TEXT,
ADD COLUMN     "tvaMotifTexte" TEXT,
ADD COLUMN     "unite" TEXT,
ADD COLUMN     "uniteCode" TEXT;
CREATE INDEX "FactureLigne_casTvaZeroId_idx" ON "FactureLigne"("casTvaZeroId");
ALTER TABLE "FactureLigne" ADD CONSTRAINT "FactureLigne_casTvaZeroId_fkey" FOREIGN KEY ("casTvaZeroId") REFERENCES "CasTvaZero"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Unité nettoyée des espaces de bord, comme celle d'une ligne de contrat récurrent (migration 20261128200000).
ALTER TABLE "FactureLigne" ADD CONSTRAINT "FactureLigne_unite_check" CHECK ("unite" IS NULL OR (char_length("unite") BETWEEN 1 AND 40 AND "unite" = btrim("unite")));
ALTER TABLE "FactureLigne" ADD CONSTRAINT "FactureLigne_uniteCode_check" CHECK ("uniteCode" IS NULL OR "uniteCode" ~ '^[A-Z0-9]{2,3}$');
-- Un cas ne se pose que sur une ligne à 0 %.
ALTER TABLE "FactureLigne" ADD CONSTRAINT "FactureLigne_casTvaZero_check" CHECK ("casTvaZeroId" IS NULL OR "tauxTva" = 0);
-- Catégorie copiée : de la liste, et seulement sur une ligne à 0 % ; pour un taux non nul, aucune catégorie n'est
-- enregistrée (choix M-9, à confirmer : S sera dérivée par FE-2d). Textes copiés : 1 à 500 caractères. La cohérence des
-- copies avec le cas (toutes ou aucune, motif selon la catégorie) est tenue par l'API, qui les réécrit toutes à l'émission
-- (M-10 ; variante stricte en base reportée à FE-2d).
ALTER TABLE "FactureLigne" ADD CONSTRAINT "FactureLigne_tvaCategorie_check" CHECK (
  "tvaCategorie" IS NULL OR ("tauxTva" = 0 AND "tvaCategorie" IN ('E', 'AE', 'K', 'G', 'O', 'Z'))
);
ALTER TABLE "FactureLigne" ADD CONSTRAINT "FactureLigne_textes_tva_check" CHECK (
  ("tvaMotifTexte" IS NULL OR char_length("tvaMotifTexte") BETWEEN 1 AND 500)
  AND ("tvaMention" IS NULL OR char_length("tvaMention") BETWEEN 1 AND 500)
);

-- 4. Garde des lignes d'une facture d'échéance (K-1b-1, migration 20261211120000_facture_echeance_contrat_recurrent) : il
-- refusait toute modification d'une ligne d'échéance, brouillon compris. Il admet désormais la modification des seules sept
-- colonnes du lot (unité et cas choisis sur le brouillon, code d'unité et copies posés à l'émission) ; tout autre changement
-- (montant, quantité, taux, désignation, nature, ordre, facture, identifiant) reste refusé dès l'écriture (23514), comme
-- l'ajout d'une ligne et le déplacement d'une ligne vers une facture d'échéance. La comparaison porte sur la ligne entière
-- moins ces sept colonnes : une colonne ajoutée plus tard est gardée d'office. La condition « brouillon non scellé » reste
-- portée par facture_ligne_figee ; la vérification différée des échéances (verifier_echeances_de_la_facture) ne lit que la
-- quantité, le prix, le total et le taux, qu'elle garde inchangés. Message du refus inchangé (esquisse de l'annexe du cadrage).
CREATE OR REPLACE FUNCTION garder_ligne_facture_echeance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  colonnes_fe2b CONSTANT text[] := ARRAY['unite', 'casTvaZeroId', 'uniteCode', 'tvaCategorie', 'tvaMotifCode', 'tvaMotifTexte', 'tvaMention'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM "EcheanceFacturee" WHERE "factureId" = NEW."factureId") THEN
      RAISE EXCEPTION 'Une facture d''échéance ne reçoit pas de nouvelle ligne.' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF (EXISTS (SELECT 1 FROM "EcheanceFacturee" WHERE "factureLigneId" = OLD."id")
         AND (to_jsonb(NEW) - colonnes_fe2b) IS DISTINCT FROM (to_jsonb(OLD) - colonnes_fe2b))
     OR (NEW."factureId" IS DISTINCT FROM OLD."factureId" AND EXISTS (SELECT 1 FROM "EcheanceFacturee" WHERE "factureId" = NEW."factureId")) THEN
    RAISE EXCEPTION 'La ligne d''une facture d''échéance ne se modifie pas.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
