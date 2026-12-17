-- Lot « Archive datée du catalogue » (QC5 A : réponse de Nelson du 06-12-2026, « QC-5: A », sur l'option « Iris produit à chaque
-- clôture annuelle un export daté du catalogue (référence, désignation, unité, prix, taux de TVA, état actif), conservé dix ans » ;
-- E6 (1) : réponse « E6: ok » du 13-12-2026, archive à la clôture de l'exercice, instantané pris à la fin du jour de clôture, aucune
-- archive tant que la date n'est pas renseignée). Réserves R2 et R3 du premier avis de l'expert-comptable sur #811
-- (BOI-BIC-DECLA-30-10-20-40 § 490 : présentation des tarifs de chaque année archivée). Aucune reprise de données (règle 4).
-- Aucune variable d'environnement.

-- CreateTable
CREATE TABLE "ArchiveCatalogue" (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "cloture" DATE NOT NULL,
    "priseLe" TIMESTAMP(3) NOT NULL,
    "format" INTEGER NOT NULL,
    "lignes" JSONB NOT NULL,

    CONSTRAINT "ArchiveCatalogue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ArchiveCatalogue_cloture_key" ON "ArchiveCatalogue"("cloture");

-- Prise des archives échues : chaque clôture d'exercice connue (saisie, ou déduite après la dernière saisie, par
-- cloture_exercice_du_jour de la migration 20261217140000_journal_conservation_exercice, énumérée de proche en proche) et passée
-- au jour civil de `maintenant` au fuseau de la société (Europe/Paris s'il est vide ou invalide) reçoit, si elle n'en a pas, une
-- archive de l'état présent du catalogue : toutes les fiches des trois familles, actives ou non, au format 1 (décimales en texte
-- exact ; ordre : prestations et mains d'œuvre, articles, équipements, puis référence). Comme la base appelle cette fonction avant
-- toute écriture du catalogue (déclencheurs ci-dessous), l'état présent est celui de la fin du jour de chaque clôture passée sans
-- archive. Aucune clôture tant qu'aucun exercice n'est saisi. Chemin rapide sans verrou quand la dernière clôture passée a déjà
-- son archive ; sinon verrou consultatif de transaction (clé propre à ce lot) et ON CONFLICT contre deux prises simultanées.
-- Une clôture passée qui ne suit pas la dernière clôture passée archivée n'est jamais archivée : une archive supprimée une fois
-- ses dix ans échus ne se recrée pas avec l'état présent du catalogue, qui n'est pas celui de la fin de son jour.
-- Rend le nombre d'archives créées. `maintenant` n'est passé que par les tests.
CREATE FUNCTION "archiver_catalogue_echu"(maintenant timestamptz DEFAULT statement_timestamp()) RETURNS integer
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  fuseau text;
  aujourdhui date;
  premier_debut date;
  courante date;
  passees date[] := '{}';
  parcourus integer := 0;
  etat jsonb;
  derniere date;
  ajoutees integer;
  creees integer := 0;
BEGIN
  SELECT min("debut") INTO premier_debut FROM "ExerciceComptable";
  IF premier_debut IS NULL THEN
    RETURN 0;
  END IF;
  SELECT NULLIF(btrim("fuseauHoraire"), '') INTO fuseau FROM "CompanySettings" WHERE "id" = 'singleton';
  BEGIN
    aujourdhui := (maintenant AT TIME ZONE COALESCE(fuseau, 'Europe/Paris'))::date;
  EXCEPTION WHEN invalid_parameter_value THEN
    aujourdhui := (maintenant AT TIME ZONE 'Europe/Paris')::date;
  END;
  courante := "cloture_exercice_du_jour"(premier_debut);
  WHILE courante IS NOT NULL AND courante < aujourdhui AND parcourus < 2000 LOOP
    passees := passees || courante;
    parcourus := parcourus + 1;
    courante := "cloture_exercice_du_jour"(courante + 1);
  END LOOP;
  IF cardinality(passees) = 0
     OR EXISTS (SELECT 1 FROM "ArchiveCatalogue" WHERE "cloture" = passees[cardinality(passees)]) THEN
    RETURN 0;
  END IF;
  PERFORM pg_advisory_xact_lock(814095);
  IF EXISTS (SELECT 1 FROM "ArchiveCatalogue" WHERE "cloture" = passees[cardinality(passees)]) THEN
    RETURN 0;
  END IF;
  SELECT max("cloture") INTO derniere FROM "ArchiveCatalogue" WHERE "cloture" = ANY (passees);
  SELECT COALESCE(jsonb_agg(f.ligne ORDER BY f.rang, f.reference COLLATE "C"), '[]'::jsonb) INTO etat FROM (
    SELECT 1 AS rang, p."reference", jsonb_build_object(
      'famille', CASE WHEN p."estMainOeuvre" THEN 'MAIN_OEUVRE' ELSE 'PRESTATION' END,
      'reference', p."reference", 'designation', p."nom", 'unite', p."unite",
      'tauxTva', p."tauxTva"::text, 'prixVenteHt', p."prixVenteHt"::text,
      'prixHeureSousContratHt', p."prixHeureSousContratHt"::text,
      'prixJourHorsContratHt', p."prixJourHorsContratHt"::text,
      'prixJourSousContratHt', p."prixJourSousContratHt"::text,
      'prixDemiJourneeHorsContratHt', p."prixDemiJourneeHorsContratHt"::text,
      'prixDemiJourneeSousContratHt', p."prixDemiJourneeSousContratHt"::text,
      'heuresParJour', p."heuresParJour"::text,
      'actif', p."actif") AS ligne
    FROM "CataloguePrestation" p
    UNION ALL
    SELECT 2, a."reference", jsonb_build_object(
      'famille', 'ARTICLE', 'reference', a."reference", 'designation', a."nom", 'unite', a."unite",
      'tauxTva', a."tauxTva"::text, 'prixVenteHt', a."prixVenteHt"::text,
      'prixHeureSousContratHt', NULL, 'prixJourHorsContratHt', NULL, 'prixJourSousContratHt', NULL,
      'prixDemiJourneeHorsContratHt', NULL, 'prixDemiJourneeSousContratHt', NULL, 'heuresParJour', NULL,
      'actif', a."actif")
    FROM "CatalogueArticle" a
    UNION ALL
    SELECT 3, e."reference", jsonb_build_object(
      'famille', 'EQUIPEMENT', 'reference', e."reference", 'designation', e."nom", 'unite', NULL,
      'tauxTva', e."tauxTva"::text, 'prixVenteHt', e."prixVenteHt"::text,
      'prixHeureSousContratHt', NULL, 'prixJourHorsContratHt', NULL, 'prixJourSousContratHt', NULL,
      'prixDemiJourneeHorsContratHt', NULL, 'prixDemiJourneeSousContratHt', NULL, 'heuresParJour', NULL,
      'actif', e."actif")
    FROM "CatalogueEquipement" e
  ) f;
  FOREACH courante IN ARRAY passees LOOP
    CONTINUE WHEN courante <= derniere;
    INSERT INTO "ArchiveCatalogue" ("cloture", "priseLe", "format", "lignes")
      VALUES (courante, maintenant AT TIME ZONE 'UTC', 1, etat)
      ON CONFLICT ("cloture") DO NOTHING;
    GET DIAGNOSTICS ajoutees = ROW_COUNT;
    creees := creees + ajoutees;
  END LOOP;
  RETURN creees;
END;
$$;

-- Avant toute instruction d'écriture du catalogue (vidage compris), les archives échues sont prises : l'état archivé est celui
-- d'avant l'instruction. Une erreur de la prise fait échouer l'écriture (choix par défaut, à confirmer : l'archive d'abord).
CREATE FUNCTION "archiver_catalogue_avant_ecriture"() RETURNS trigger AS $$
BEGIN
  PERFORM "archiver_catalogue_echu"();
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "catalogue_prestation_archive_avant_ecriture" BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON "CataloguePrestation"
FOR EACH STATEMENT EXECUTE FUNCTION "archiver_catalogue_avant_ecriture"();
CREATE TRIGGER "catalogue_article_archive_avant_ecriture" BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON "CatalogueArticle"
FOR EACH STATEMENT EXECUTE FUNCTION "archiver_catalogue_avant_ecriture"();
CREATE TRIGGER "catalogue_equipement_archive_avant_ecriture" BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON "CatalogueEquipement"
FOR EACH STATEMENT EXECUTE FUNCTION "archiver_catalogue_avant_ecriture"();

-- Archive figée : aucune modification ; une suppression seulement une fois échue la conservation de dix ans comptée comme celle
-- du journal des référentiels (E6 (2), option (c) : dix ans après la clôture de l'exercice qui contient le jour de la prise, une
-- fois cet exercice connu ; jamais avec un fuseau invalide), par conservation_dix_ans_echue de la migration
-- 20261217140000_journal_conservation_exercice. Aucune purge automatique.
CREATE FUNCTION "proteger_archive_catalogue"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Archive du catalogue immuable : modification interdite';
  END IF;
  IF NOT "conservation_dix_ans_echue"(OLD."priseLe") THEN
    RAISE EXCEPTION 'Archive du catalogue : une archive ne se supprime qu''au-delà de dix ans après la clôture de l''exercice qui contient le jour de sa prise, une fois cet exercice connu';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "archive_catalogue_immuable" BEFORE UPDATE OR DELETE ON "ArchiveCatalogue"
FOR EACH ROW EXECUTE FUNCTION "proteger_archive_catalogue"();

CREATE FUNCTION "refuser_vidage_archive_catalogue"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Archive du catalogue : vidage interdit';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "archive_catalogue_sans_vidage" BEFORE TRUNCATE ON "ArchiveCatalogue"
FOR EACH STATEMENT EXECUTE FUNCTION "refuser_vidage_archive_catalogue"();
