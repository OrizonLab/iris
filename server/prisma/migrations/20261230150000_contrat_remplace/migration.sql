-- Lot (i), sous-lot I-4b-2b : contrat annulé puis recréé (réponse de Nelson du 30-12-2026 à R-I4-4, « Le nouveau désigne
-- l'ancien », #1080, commentaire 8213041674 ; réserve R-I4-4 de l'avis de l'expert-comptable sur le cadrage d'I-4). Le nouveau
-- contrat désigne celui qu'il remplace, annulé et déjà compté à un arrêté ; seule la différence positive de commission est versée.
-- Un contrat n'est remplacé qu'une fois et jamais par lui-même. Aucune donnée reprise (règle 4 de la méthode).
ALTER TABLE "ContratRecurrent" ADD COLUMN "remplaceContratId" TEXT;
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_remplace_soi_check" CHECK ("remplaceContratId" IS NULL OR "remplaceContratId" <> "id");
CREATE UNIQUE INDEX "ContratRecurrent_remplaceContratId_key" ON "ContratRecurrent"("remplaceContratId");
ALTER TABLE "ContratRecurrent" ADD CONSTRAINT "ContratRecurrent_remplaceContratId_fkey" FOREIGN KEY ("remplaceContratId") REFERENCES "ContratRecurrent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
