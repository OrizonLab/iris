-- Lot (k), K-4b : augmentations annuelles des abonnements posées par la tâche des augmentations
-- (réponse de Nelson du 21-12-2026, « Oui, les huit choix prudents », choix 5 et 8). L'entrée
-- AUGMENTATION_LIGNE du journal d'un contrat récurrent est écrite au nom du compte système
-- « Iris (automatique) » quand la tâche pose l'augmentation. La contrainte qui borne ce que le
-- compte système écrit (migration 20261022210000_compte_systeme_generation) admet ce seul cas de
-- plus ; les deux cas de la génération des visites restent inchangés, et toute autre écriture au
-- nom du compte système reste refusée. Comme la contrainte qu'elle remplace, elle ne vérifie que
-- les lignes nouvelles ou modifiées (NOT VALID) : les écritures déjà faites, sans compte, au nom
-- « Génération automatique », restent telles quelles.
ALTER TABLE "JournalSaisieChantier" DROP CONSTRAINT "JournalSaisieChantier_auteur_check";
ALTER TABLE "JournalSaisieChantier" ADD CONSTRAINT "JournalSaisieChantier_auteur_check"
  CHECK (
    "auteurId" IS NOT NULL
    AND (
      "auteurId" <> '00000000-0000-4000-8000-000000000001'
      OR ("cible" = 'INTERVENTION' AND "action" = 'CREATION_CONTRAT')
      OR ("cible" = 'CONTRAT' AND "action" = 'AVANCEMENT_ECHEANCE')
      OR ("cible" = 'CONTRAT_RECURRENT' AND "action" = 'AUGMENTATION_LIGNE')
    )
  ) NOT VALID;
