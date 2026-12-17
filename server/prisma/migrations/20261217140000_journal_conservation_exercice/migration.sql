-- Lot « Conservation du journal depuis la clôture de l'exercice » (E6 (2) ; réserve R4 de l'avis de l'expert-comptable sur
-- #811, issue #815). Réponse de Nelson du 13-12-2026 à la question E6 : « E6: ok », sur la recommandation E6.2 de Claude Code
-- (option (c) de l'avis de l'expert-comptable du 12-12-2026 sur #846, point 3, RC-6) : une entrée qui trace un référentiel de
-- facturation se garde dix ans depuis la clôture de l'exercice qui la contient, comptés en jours civils au fuseau de la
-- société, soit une suppression au plus tôt le lendemain du jour anniversaire de cette clôture ; tant que l'exercice de
-- l'entrée n'est pas connu (aucun exercice saisi, ou entrée antérieure au premier), aucune suppression. Durée : LPF art. L102 B,
-- I, al. 1, rédaction issue de l'art. 36 de la loi n° 2026-534 du 25-06-2026 (dix ans). Règle légale, gardée dans le code
-- (règle permanente 1). Remplace la règle de NC-2 (migration 20261206100000_journal_conservation_referentiels : dix ans depuis
-- createdAt, en UTC), qui laissait supprimer jusqu'à un an trop tôt au regard de cette lecture. La liste des types protégés est
-- toujours identique à TYPES_JOURNAL_REFERENTIELS_FACTURATION (server/src/commun/journal-administration.ts) ; un test compare
-- les deux. Aucune reprise de données (règle 4). Aucune variable d'environnement.

-- Clôture de l'exercice suivant : même jour et même mois l'année suivante ; une clôture de fin février suit sa règle (dernier
-- jour de février si finFevrier est vrai, 28 février sinon). Recopie de clotureSuivante (src/domaines/administration/exercices.ts).
CREATE OR REPLACE FUNCTION "cloture_exercice_suivante"(cloture date, fin_fevrier boolean) RETURNS date
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN extract(month FROM cloture) = 2 AND extract(day FROM cloture) IN (28, 29) THEN
      make_date(extract(year FROM cloture)::integer + 1, 2,
        CASE WHEN COALESCE(fin_fevrier, false)
               AND (extract(year FROM cloture)::integer + 1) % 4 = 0
               AND ((extract(year FROM cloture)::integer + 1) % 100 <> 0 OR (extract(year FROM cloture)::integer + 1) % 400 = 0)
             THEN 29 ELSE 28 END)
    ELSE make_date(extract(year FROM cloture)::integer + 1, extract(month FROM cloture)::integer, extract(day FROM cloture)::integer)
  END
$$;

-- Clôture de l'exercice qui contient le jour, saisi ou déduit ; NULL si aucun exercice n'est saisi ou si le jour précède le
-- début du premier. Recopie d'exerciceDe et de listeExercices (src/domaines/administration/exercices.ts) : à partir de la
-- première ligne, une ligne saisie n'est reprise que si elle commence le lendemain de la clôture précédente (contiguïté, que
-- seule l'API fait respecter) ; sinon l'exercice suivant se déduit (douze mois, clotureSuivante). Borne de sûreté : au-delà de
-- 2 000 exercices parcourus, NULL (exercice tenu pour inconnu, donc aucune suppression).
CREATE OR REPLACE FUNCTION "cloture_exercice_du_jour"(jour date) RETURNS date
LANGUAGE plpgsql STABLE AS $$
DECLARE
  debuts date[];
  clotures date[];
  fins_fevrier boolean[];
  courant_cloture date;
  courant_fin_fevrier boolean;
  indice integer := 2;
  parcourus integer := 0;
BEGIN
  IF jour IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT array_agg("debut" ORDER BY "debut"), array_agg("cloture" ORDER BY "debut"), array_agg("finFevrier" ORDER BY "debut")
    INTO debuts, clotures, fins_fevrier
    FROM "ExerciceComptable";
  IF debuts IS NULL OR jour < debuts[1] THEN
    RETURN NULL;
  END IF;
  courant_cloture := clotures[1];
  courant_fin_fevrier := fins_fevrier[1];
  LOOP
    IF courant_cloture >= jour THEN
      RETURN courant_cloture;
    END IF;
    parcourus := parcourus + 1;
    IF parcourus > 2000 THEN
      RETURN NULL;
    END IF;
    IF indice <= array_length(debuts, 1) AND debuts[indice] = courant_cloture + 1 THEN
      courant_cloture := clotures[indice];
      courant_fin_fevrier := fins_fevrier[indice];
      indice := indice + 1;
    ELSE
      courant_cloture := "cloture_exercice_suivante"(courant_cloture, courant_fin_fevrier);
    END IF;
  END LOOP;
END;
$$;

-- Vrai si la conservation de dix ans d'une entrée créée à `cree` (timestamp sans fuseau, en UTC, comme createdAt) est échue au
-- jour civil de `maintenant` : l'exercice qui contient la date civile de l'entrée est connu, et le jour civil de `maintenant`
-- est postérieur à sa clôture plus dix ans (une clôture au 29-02 donne le 28-02, comme les exemples de l'avis). Dates civiles au
-- fuseau de la société (CompanySettings.fuseauHoraire ; Europe/Paris s'il est vide, défaut de l'application). Un fuseau
-- invalide en base rend faux (aucune suppression). `maintenant` n'est passé que par les tests ; nom générique, pour l'archive
-- du catalogue (E6 (1)) qui comptera ses dix ans de la même façon.
CREATE OR REPLACE FUNCTION "conservation_dix_ans_echue"(cree timestamp, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE
  fuseau text;
  cloture date;
BEGIN
  SELECT NULLIF(btrim("fuseauHoraire"), '') INTO fuseau FROM "CompanySettings" WHERE "id" = 'singleton';
  fuseau := COALESCE(fuseau, 'Europe/Paris');
  BEGIN
    cloture := "cloture_exercice_du_jour"(((cree AT TIME ZONE 'UTC') AT TIME ZONE fuseau)::date);
    RETURN cloture IS NOT NULL AND (maintenant AT TIME ZONE fuseau)::date > (cloture + make_interval(years => 10))::date;
  EXCEPTION WHEN invalid_parameter_value THEN
    RETURN false;
  END;
END;
$$;

-- Fonction du déclencheur journal_administration_ajout_seul (inchangé) : ses deux premiers contrôles gardés au mot près ; le
-- troisième compte désormais depuis la clôture de l'exercice de l'entrée.
CREATE OR REPLACE FUNCTION "proteger_journal_administration"() RETURNS trigger AS $$
DECLARE
  conservation INTEGER;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Journal des paramètres et des droits immuable : modification interdite';
  END IF;
  SELECT "journalConservationJours" INTO conservation FROM "Parametres" WHERE "id" = 'singleton';
  IF OLD."createdAt" >= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - make_interval(days => COALESCE(conservation, 90)) THEN
    RAISE EXCEPTION 'Journal des paramètres et des droits : une entrée ne se supprime qu''au-delà de la durée de conservation';
  END IF;
  IF OLD."type" IN ('SOCIETE', 'PARAMETRES', 'MAIN_OEUVRE', 'CONSERVATION_JOURNAL') AND NOT "conservation_dix_ans_echue"(OLD."createdAt") THEN
    RAISE EXCEPTION 'Journal des paramètres et des droits : une entrée d''un référentiel de facturation ne se supprime qu''au-delà de dix ans après la clôture de l''exercice qui la contient, une fois cet exercice connu';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
