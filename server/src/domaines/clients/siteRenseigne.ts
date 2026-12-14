import { Prisma } from '@prisma/client';

// --- Site renseigné après coup (lot QL-2) ---
// Réponse de Nelson du 14-12-2026 (13:03:02 UTC) à la carte QL-2 : option « Lot pour renseigner le site après », dont le
// texte, rédigé par Claude Code, dit : « Un lot ajoute une modification du site d'une intervention ou d'un contrat de
// maintenance, journalisée, avant la mise en service. » Lecture retenue, à corriger par Nelson si besoin : le site se renseigne quand il manque, il ne se change
// pas (une correction d'un site existant reste hors du lot). Routes : POST /api/interventions/:id/site
// (interventions/siteRenseigne.ts) et POST /api/contrats-maintenance/:id/site (contrats/siteRenseigne.ts).

// Refus d'une saisie du site : message et statut HTTP, levé dans la transaction pour l'annuler.
export class RefusSiteRenseigne extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409) { super(message); this.name = 'RefusSiteRenseigne'; }
}

// Motif écrit au journal (B2 du contrôle de cohérence du cadrage, option (b) : motif automatique, comme l'avancement
// de l'échéance d'un contrat ; le journal d'un contrat exige un motif, garde de la migration
// 20261007120000_contrat_journal_motif_obligatoire) ; même texte pour l'intervention et le contrat.
export function motifSiteRenseigne(site: { nom: string; ville: string }): string {
  return `Site renseigné : ${site.nom} (${site.ville})`.slice(0, 500);
}

// Identifiant du site saisi dans le corps de la requête, ou chaîne vide.
export function siteIdSaisi(corps: unknown): string {
  const valeur = (corps as { siteId?: unknown } | null | undefined)?.siteId;
  return typeof valeur === 'string' ? valeur.trim() : '';
}

// Site du client, lu sous verrou FOR KEY SHARE : il ne peut plus être supprimé avant la mise à jour qui le référence.
export async function siteDuClient(tx: Prisma.TransactionClient, siteId: string, clientId: string): Promise<{ id: string; nom: string; ville: string } | null> {
  const lignes = await tx.$queryRaw<Array<{ id: string; nom: string; ville: string }>>(
    Prisma.sql`SELECT "id", "nom", "ville" FROM "ClientSite" WHERE "id" = ${siteId} AND "clientId" = ${clientId} FOR KEY SHARE`,
  );
  return lignes[0] ?? null;
}
