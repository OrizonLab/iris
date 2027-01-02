-- Correction du seul texte d'une ligne de contrat récurrent (réserve R-1168-1 de l'avis de l'expert-comptable sur #1168 ;
-- réponse de Nelson du 02-01-2027 à 00:55:20 UTC, « Corriger le seul texte de la ligne » : « Un petit lot permet de
-- corriger la désignation et l'unité d'une ligne, journalisé, sans toucher ni prix ni dates ; les factures émises gardent
-- leur copie. »). Exception, pour la seule désignation et la seule unité, à la règle « une ligne ne se réécrit pas » du
-- 28-11-2026 : une mise à jour qui ne change que ces deux colonnes est admise sur une ligne d'un contrat actif ou terminé
-- (un contrat terminé se facture encore), ligne close comprise ; jamais sur un contrat annulé. Une mise à jour mixte (texte
-- avec une autre colonne) suit les règles d'avant. Les contraintes de longueur (ContratRecurrentLigne_designation_check,
-- ContratRecurrentLigne_unite_check) s'appliquent. Le reste du déclencheur (insertion, date de fin posée une fois, colonnes
-- figées) est inchangé ; seuls ses messages nomment l'exception.
CREATE OR REPLACE FUNCTION figer_ligne_contrat_recurrent() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  contrat RECORD;
BEGIN
  SELECT "statut", "dateDebut", "type", "terme", "periodiciteFacturationMois" INTO contrat
    FROM "ContratRecurrent" WHERE "id" = NEW."contratRecurrentId";
  IF TG_OP = 'UPDATE'
     AND (NEW."designation" IS DISTINCT FROM OLD."designation" OR NEW."unite" IS DISTINCT FROM OLD."unite")
     AND NEW."id" IS NOT DISTINCT FROM OLD."id"
     AND NEW."contratRecurrentId" IS NOT DISTINCT FROM OLD."contratRecurrentId"
     AND NEW."ordre" IS NOT DISTINCT FROM OLD."ordre"
     AND NEW."nature" IS NOT DISTINCT FROM OLD."nature"
     AND NEW."quantite" IS NOT DISTINCT FROM OLD."quantite"
     AND NEW."prixUnitaireHt" IS NOT DISTINCT FROM OLD."prixUnitaireHt"
     AND NEW."periodePrix" IS NOT DISTINCT FROM OLD."periodePrix"
     AND NEW."prixPeriodeHt" IS NOT DISTINCT FROM OLD."prixPeriodeHt"
     AND NEW."tauxTva" IS NOT DISTINCT FROM OLD."tauxTva"
     AND NEW."reference" IS NOT DISTINCT FROM OLD."reference"
     AND NEW."catalogueFamille" IS NOT DISTINCT FROM OLD."catalogueFamille"
     AND NEW."catalogueId" IS NOT DISTINCT FROM OLD."catalogueId"
     AND NEW."dateDebut" IS NOT DISTINCT FROM OLD."dateDebut"
     AND NEW."dateFin" IS NOT DISTINCT FROM OLD."dateFin"
     AND NEW."createdById" IS NOT DISTINCT FROM OLD."createdById"
     AND NEW."createdAt" IS NOT DISTINCT FROM OLD."createdAt" THEN
    IF contrat."statut" IS DISTINCT FROM 'ACTIF' AND contrat."statut" IS DISTINCT FROM 'TERMINE' THEN
      RAISE EXCEPTION 'Ligne de contrat récurrent : le contrat est annulé ; ses lignes ne se modifient plus.';
    END IF;
    RETURN NEW;
  END IF;
  IF contrat."statut" IS DISTINCT FROM 'ACTIF' THEN
    IF TG_OP = 'UPDATE' THEN
      RAISE EXCEPTION 'Ligne de contrat récurrent : le contrat n''est pas actif ; seules la désignation et l''unité d''une ligne se corrigent.';
    END IF;
    RAISE EXCEPTION 'Ligne de contrat récurrent : le contrat n''est pas actif.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."dateDebut" < contrat."dateDebut" THEN
      RAISE EXCEPTION 'Ligne de contrat récurrent : elle ne commence pas avant le contrat.';
    END IF;
    -- « AN » seulement : une valeur hors de MOIS et AN reste refusée par ContratRecurrentLigne_periodePrix_check, sous son nom.
    IF contrat."type" = 'ABONNEMENT' AND NEW."periodePrix" = 'AN' THEN
      RAISE EXCEPTION 'Ligne de contrat récurrent : le prix d''une ligne d''abonnement est mensuel.';
    END IF;
    IF NEW."prixPeriodeHt" IS NOT NULL THEN
      IF NOT (contrat."type" = 'ABONNEMENT' AND contrat."terme" = 'A_ECHOIR' AND contrat."periodiciteFacturationMois" IN (3, 6, 12)) THEN
        RAISE EXCEPTION 'Ligne de contrat récurrent : le prix de la période ne se saisit que sur un abonnement à échoir facturé par trimestre, semestre ou année.';
      END IF;
      IF NEW."prixPeriodeHt" > NEW."prixUnitaireHt" * contrat."periodiciteFacturationMois" THEN
        RAISE EXCEPTION 'Ligne de contrat récurrent : le prix de la période dépasse le prix mensuel multiplié par le nombre de mois de la période.';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."dateFin" IS NOT NULL THEN
    RAISE EXCEPTION 'Ligne de contrat récurrent déjà clôturée : seules sa désignation et son unité se corrigent.';
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."contratRecurrentId" IS DISTINCT FROM OLD."contratRecurrentId"
     OR NEW."ordre" IS DISTINCT FROM OLD."ordre"
     OR NEW."designation" IS DISTINCT FROM OLD."designation"
     OR NEW."nature" IS DISTINCT FROM OLD."nature"
     OR NEW."quantite" IS DISTINCT FROM OLD."quantite"
     OR NEW."prixUnitaireHt" IS DISTINCT FROM OLD."prixUnitaireHt"
     OR NEW."periodePrix" IS DISTINCT FROM OLD."periodePrix"
     OR NEW."prixPeriodeHt" IS DISTINCT FROM OLD."prixPeriodeHt"
     OR NEW."tauxTva" IS DISTINCT FROM OLD."tauxTva"
     OR NEW."unite" IS DISTINCT FROM OLD."unite"
     OR NEW."reference" IS DISTINCT FROM OLD."reference"
     OR NEW."catalogueFamille" IS DISTINCT FROM OLD."catalogueFamille"
     OR NEW."catalogueId" IS DISTINCT FROM OLD."catalogueId"
     OR NEW."dateDebut" IS DISTINCT FROM OLD."dateDebut"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Ligne de contrat récurrent : elle ne se réécrit pas ; seule sa date de fin se pose, une fois, et seules sa désignation et son unité se corrigent.';
  END IF;
  RETURN NEW;
END $$;
