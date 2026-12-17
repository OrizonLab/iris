-- Journal du cycle de vie d'un devis (question de la passation relevée par le lot 6a-3 bis, #315 ; réponse de Nelson du
-- 13-12-2026, « ok pour toutes tes recommandations », recommandation « on journalise le cycle de vie d'un devis » ; lecture
-- retenue, à corriger par Nelson si besoin : « on journalise les changements de statut (auteur, date, statut avant et
-- après) »). Le journal des chantiers, interventions et contrats (ajout seul, horodaté par la base, compte auteur
-- obligatoire, sans purge) couvre aussi chaque changement de statut d'un devis : sixième parent, toujours exactement un
-- parent renseigné. Comme les autres parents, `devisId` n'a pas de clé étrangère (aucune cascade ; un devis n'est
-- d'ailleurs jamais supprimé). Aucune donnée historique reconstituée (règle 4).
ALTER TABLE "JournalSaisieChantier" ADD COLUMN     "devisId" TEXT;
CREATE INDEX "JournalSaisieChantier_devisId_createdAt_idx" ON "JournalSaisieChantier"("devisId", "createdAt");

ALTER TABLE "JournalSaisieChantier" DROP CONSTRAINT "JournalSaisieChantier_parent_unique_check";
ALTER TABLE "JournalSaisieChantier" ADD CONSTRAINT "JournalSaisieChantier_parent_unique_check"
  CHECK ((("chantierId" IS NOT NULL)::int + ("interventionId" IS NOT NULL)::int + ("contratMaintenanceId" IS NOT NULL)::int + ("contratRecurrentId" IS NOT NULL)::int + ("clientId" IS NOT NULL)::int + ("devisId" IS NOT NULL)::int) = 1);

-- Une entrée d'un devis porte sa cible propre et son identifiant, et seulement un changement de statut effectif : statut
-- avant et après renseignés et différents (COALESCE : une colonne vide ou sans la clé `statut` ne passe pas pour une
-- condition inconnue, que PostgreSQL tiendrait pour respectée) ; un motif, quand il y en a un, n'est pas vide (annulation).
ALTER TABLE "JournalSaisieChantier" ADD CONSTRAINT "JournalSaisieChantier_devis_check"
  CHECK (("devisId" IS NULL AND "cible" <> 'DEVIS')
    OR ("devisId" IS NOT NULL AND "cible" = 'DEVIS' AND "cibleId" = "devisId" AND "action" = 'CHANGEMENT_STATUT'
      AND COALESCE(jsonb_typeof("avant" -> 'statut') = 'string', false) AND COALESCE(jsonb_typeof("apres" -> 'statut') = 'string', false)
      AND ("avant" ->> 'statut') <> ("apres" ->> 'statut')
      AND ("motif" IS NULL OR btrim("motif") <> '')));
