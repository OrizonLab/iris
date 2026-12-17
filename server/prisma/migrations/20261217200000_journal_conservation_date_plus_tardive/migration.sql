-- Petit lot « Conservation : la date la plus tardive » (option (d) de l'erratum E-1 de l'avis de l'expert-comptable du
-- 17-12-2026 sur #942). Réponse de Nelson du 17-12-2026 à 14:08:27 UTC à la carte « Allonger la conservation du journal pour
-- couvrir aussi la lecture « année civile » ? » : « Oui, la date la plus tardive ». Remplace l'option (c) de E6 (2) (migration
-- 20261217140000_journal_conservation_exercice : dix ans depuis la clôture de l'exercice qui contient l'entrée), qui ne couvrait
-- pas la lecture « registre par année civile » pour un exercice clos à une autre date que le 31-12 : une entrée se garde
-- désormais dix ans depuis la plus tardive de deux dates, le 31-12 de son année civile et la clôture de l'exercice qui la
-- contient (dates civiles au fuseau de la société), soit une suppression au plus tôt le lendemain. Repli inchangé : exercice
-- inconnu (aucun exercice saisi, ou entrée antérieure au premier) ou fuseau invalide, aucune suppression. Lecture prudente d'une
-- règle légale (LPF art. L102 B, I, al. 1, rédaction issue de l'art. 36 de la loi n° 2026-534 du 25-06-2026), choisie par
-- Nelson : gardée dans le code et non paramétrée (règle permanente 1 ; choix par défaut, à confirmer, comme pour (c)).
-- La règle vaut pour les trois appelants de conservation_dix_ans_echue : le déclencheur du journal des paramètres et des
-- droits, la purge (src/commun/journal-administration.ts, préfiltre inchangé : ce qui est échu sous (d) l'est aussi sous (c))
-- et le déclencheur de l'archive du catalogue (migration 20261217160000_archive_catalogue, compté depuis le jour de la prise).
-- Les deux déclencheurs sont redéfinis à l'identique, seul leur message change pour dire la nouvelle règle. Aucune reprise de
-- données (règle 4). Aucune variable d'environnement.

-- Vrai si la conservation de dix ans d'une entrée créée à `cree` (timestamp sans fuseau, en UTC, comme createdAt) est échue au
-- jour civil de `maintenant` : l'exercice qui contient la date civile de l'entrée est connu, et le jour civil de `maintenant`
-- est postérieur à la plus tardive du 31-12 de l'année civile de l'entrée et de la clôture de cet exercice, plus dix ans (une
-- clôture au 29-02 donne le 28-02). Dates civiles au fuseau de la société (CompanySettings.fuseauHoraire ; Europe/Paris s'il
-- est vide). Un fuseau invalide en base rend faux (aucune suppression). `maintenant` n'est passé que par les tests.
CREATE OR REPLACE FUNCTION "conservation_dix_ans_echue"(cree timestamp, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE
  fuseau text;
  jour date;
  cloture date;
BEGIN
  SELECT NULLIF(btrim("fuseauHoraire"), '') INTO fuseau FROM "CompanySettings" WHERE "id" = 'singleton';
  fuseau := COALESCE(fuseau, 'Europe/Paris');
  BEGIN
    jour := ((cree AT TIME ZONE 'UTC') AT TIME ZONE fuseau)::date;
    cloture := "cloture_exercice_du_jour"(jour);
    RETURN cloture IS NOT NULL
      AND (maintenant AT TIME ZONE fuseau)::date
        > (GREATEST(make_date(extract(year FROM jour)::integer, 12, 31), cloture) + make_interval(years => 10))::date;
  EXCEPTION WHEN invalid_parameter_value THEN
    RETURN false;
  END;
END;
$$;

-- Fonction du déclencheur journal_administration_ajout_seul (inchangé) : contrôles identiques au mot près ; seul le message du
-- troisième dit la nouvelle règle.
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
    RAISE EXCEPTION 'Journal des paramètres et des droits : une entrée d''un référentiel de facturation ne se supprime qu''au-delà de dix ans après la plus tardive de deux dates, le 31-12 de son année ou la clôture de l''exercice qui la contient, une fois cet exercice connu';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

-- Fonction du déclencheur archive_catalogue_immuable (inchangé) : contrôles identiques ; seul le message de la suppression dit
-- la nouvelle règle.
CREATE OR REPLACE FUNCTION "proteger_archive_catalogue"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Archive du catalogue immuable : modification interdite';
  END IF;
  IF NOT "conservation_dix_ans_echue"(OLD."priseLe") THEN
    RAISE EXCEPTION 'Archive du catalogue : une archive ne se supprime qu''au-delà de dix ans après la plus tardive de deux dates, le 31-12 de l''année de sa prise ou la clôture de l''exercice qui contient le jour de sa prise, une fois cet exercice connu';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
