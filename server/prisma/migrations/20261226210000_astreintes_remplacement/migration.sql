-- Astreintes, lot J-2b : remplacement en cours de période et suppression de la seule dernière astreinte.
-- Réponse de Nelson du 26-12-2026 (20:44:12 UTC) à la carte « Remplacer un technicien d'astreinte en cours de semaine : que garde
-- le tableau ? » : « Couper la période au remplacement » (commentaire 8102867605 de #1065). Le remplacement raccourcit l'astreinte
-- à l'instant choisi et crée, de cet instant à l'ancienne fin, une astreinte du remplaçant marquée « remplacement ».

ALTER TABLE "Astreinte" ADD COLUMN "remplacement" BOOLEAN NOT NULL DEFAULT false;

-- Garde redéfinie (celle de 20261226180000_astreintes reste inchangée dans sa migration). Restent : une astreinte finie ne se
-- modifie ni ne se supprime ; une astreinte publiée ne se supprime pas et ne redevient pas proposée ; son début ne change pas.
-- Nouveau : sa fin ne peut qu'avancer (remplacement en cours de période, vérifié à la validation par verifier_suite_astreinte) ;
-- la marque « remplacement » ne change pas ; seule la dernière astreinte du tableau se supprime (aucun trou au milieu : N2 du
-- suivi #1073).
CREATE OR REPLACE FUNCTION garder_astreinte() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."fin" <= (now() AT TIME ZONE 'UTC') THEN
    RAISE EXCEPTION 'Une astreinte finie ne se modifie ni ne se supprime.' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD."publiee" THEN
      RAISE EXCEPTION 'Une astreinte publiée ne se supprime pas.' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM "Astreinte" a WHERE a."id" <> OLD."id" AND a."debut" >= OLD."fin") THEN
      RAISE EXCEPTION 'Seule la dernière astreinte du tableau se supprime.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."publiee" AND NOT NEW."publiee" THEN
    RAISE EXCEPTION 'Une astreinte publiée ne redevient pas proposée.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."debut" <> OLD."debut" OR NEW."fin" > OLD."fin" THEN
    RAISE EXCEPTION 'La période d''une astreinte ne se modifie pas : corrigez son technicien, ou remplacez-le à partir d''un jour et d''une heure.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."remplacement" <> OLD."remplacement" THEN
    RAISE EXCEPTION 'La marque de remplacement d''une astreinte ne se modifie pas.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- Une fin avancée exige, à la validation de la transaction, l'astreinte de remplacement qui prend exactement la suite : de la
-- nouvelle fin à l'ancienne, dans le même état (proposée ou publiée). Sans elle, le tableau aurait un trou. Différée : la route
-- raccourcit d'abord l'astreinte, puis crée la suite (la contrainte d'exclusion, elle, n'est pas différable).
CREATE FUNCTION verifier_suite_astreinte() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "Astreinte" a
    WHERE a."debut" = NEW."fin" AND a."fin" = OLD."fin" AND a."publiee" = NEW."publiee" AND a."remplacement"
  ) THEN
    RAISE EXCEPTION 'Une astreinte raccourcie est suivie de l''astreinte du remplaçant jusqu''à son ancienne fin.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER verifier_suite_astreinte AFTER UPDATE OF "fin" ON "Astreinte"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW."fin" < OLD."fin") EXECUTE FUNCTION verifier_suite_astreinte();
