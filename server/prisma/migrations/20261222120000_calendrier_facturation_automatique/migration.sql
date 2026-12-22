-- Lot K-2c : règles du passage de la facturation automatique (réponses de Nelson du 22-12-2026 aux questions Q-981-1 et
-- Q-981-4 : « Le jour ouvré suivant », « Dix ans, comme les factures » ; issue #980, commentaire 7948021876).

-- Calendrier de la société (server/src/commun/calendrier.ts) : jours ouvrés, numérotés comme la norme ISO (1 = lundi …
-- 7 = dimanche), du lundi au vendredi à l'installation ; jours fériés retenus, parmi une liste fermée de treize codes, les
-- onze jours fériés légaux à l'installation (choix par défaut, à confirmer).
ALTER TABLE "Parametres"
  ADD COLUMN "joursOuvres" INTEGER[] NOT NULL DEFAULT ARRAY[1, 2, 3, 4, 5],
  ADD COLUMN "joursFeries" TEXT[] NOT NULL DEFAULT ARRAY['JOUR_DE_L_AN', 'LUNDI_DE_PAQUES', 'FETE_DU_TRAVAIL', 'VICTOIRE_1945',
    'ASCENSION', 'LUNDI_DE_PENTECOTE', 'FETE_NATIONALE', 'ASSOMPTION', 'TOUSSAINT', 'ARMISTICE', 'NOEL'];
ALTER TABLE "Parametres" ADD CONSTRAINT "Parametres_calendrier_check"
  CHECK (
    cardinality("joursOuvres") BETWEEN 1 AND 7
    AND "joursOuvres" <@ ARRAY[1, 2, 3, 4, 5, 6, 7]
    AND array_position("joursOuvres", NULL) IS NULL
    AND "joursFeries" <@ ARRAY['JOUR_DE_L_AN', 'VENDREDI_SAINT', 'LUNDI_DE_PAQUES', 'FETE_DU_TRAVAIL', 'VICTOIRE_1945', 'ASCENSION',
      'LUNDI_DE_PENTECOTE', 'FETE_NATIONALE', 'ASSOMPTION', 'TOUSSAINT', 'ARMISTICE', 'NOEL', 'SAINT_ETIENNE']::text[]
    AND array_position("joursFeries", NULL) IS NULL
  );

-- Passage d'un jour non ouvré : consigné sans facture (statut JOUR_NON_OUVRE), pour que l'alerte « passage manquant » ne
-- sonne pas ; il n'est jamais le « dernier passage » affiché (B2 du contrôle avant le code de K-2c).
ALTER TABLE "ExecutionFacturationAutomatique" DROP CONSTRAINT "ExecutionFacturationAutomatique_coherence_check";
ALTER TABLE "ExecutionFacturationAutomatique" ADD CONSTRAINT "ExecutionFacturationAutomatique_coherence_check"
  CHECK (
    "statut" IN ('EN_COURS', 'REUSSIE', 'ECHEC', 'JOUR_NON_OUVRE')
    AND "facturesEmises" >= 0
    AND jsonb_typeof("periodesRefusees") = 'array' AND jsonb_typeof("erreurs") = 'array'
    AND ("statut" <> 'JOUR_NON_OUVRE' OR ("facturesEmises" = 0 AND "periodesRefusees" = '[]'::jsonb AND "erreurs" = '[]'::jsonb))
    AND (
      ("declenchement" = 'AUTOMATIQUE' AND "cleJourAutomatique" IS NOT DISTINCT FROM to_char("jour", 'YYYY-MM-DD')
        AND "auteurId" = '00000000-0000-4000-8000-000000000001')
      OR ("declenchement" = 'MANUEL' AND "cleJourAutomatique" IS NULL AND "auteurId" <> '00000000-0000-4000-8000-000000000001'
        AND "statut" <> 'JOUR_NON_OUVRE')
    )
  );

-- Conservation des passages : dix ans, comme le journal des factures (réponse de Nelson à Q-981-4 ; R-981-3 de l'avis de
-- l'expert-comptable sur #981), comptés depuis le jour civil du début du passage au fuseau de la société
-- (conservation_dix_ans_echue, qui convertit l'horodatage UTC ; et non depuis "jour", date déjà civile : B1 du contrôle
-- avant le code). Le passage ne se modifie que tant qu'il est en cours (sa fin, son statut et son bilan), sans changer ce
-- qui l'identifie ; il ne se supprime qu'une fois sa conservation échue ; la table ne se vide pas.
CREATE FUNCTION proteger_passage_facturation_automatique() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD."statut" <> 'EN_COURS' THEN
      RAISE EXCEPTION 'Passage de la facturation automatique terminé : il ne se modifie plus.';
    END IF;
    IF NEW."id" IS DISTINCT FROM OLD."id" OR NEW."jour" IS DISTINCT FROM OLD."jour"
      OR NEW."declenchement" IS DISTINCT FROM OLD."declenchement" OR NEW."cleJourAutomatique" IS DISTINCT FROM OLD."cleJourAutomatique"
      OR NEW."auteurId" IS DISTINCT FROM OLD."auteurId" OR NEW."auteurNom" IS DISTINCT FROM OLD."auteurNom"
      OR NEW."debut" IS DISTINCT FROM OLD."debut" THEN
      RAISE EXCEPTION 'Passage de la facturation automatique : seuls sa fin, son statut et son bilan se renseignent.';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT "conservation_dix_ans_echue"(OLD."debut") THEN
    RAISE EXCEPTION 'Passage de la facturation automatique : il ne se supprime qu''une fois sa durée de conservation échue.';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER passage_facturation_automatique_protege BEFORE UPDATE OR DELETE ON "ExecutionFacturationAutomatique"
  FOR EACH ROW EXECUTE FUNCTION proteger_passage_facturation_automatique();
CREATE TRIGGER passage_facturation_automatique_sans_vidage BEFORE TRUNCATE ON "ExecutionFacturationAutomatique"
  FOR EACH STATEMENT EXECUTE FUNCTION refuser_vidage_sans_suppression();
