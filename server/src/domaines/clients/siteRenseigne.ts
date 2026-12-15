import { Prisma } from '@prisma/client';

// --- Site renseigné après coup (lot QL-2) ---
// Réponse de Nelson du 14-12-2026 (13:03:02 UTC) à la carte QL-2 : option « Lot pour renseigner le site après », dont le
// texte, rédigé par Claude Code, dit : « Un lot ajoute une modification du site d'une intervention ou d'un contrat de
// maintenance, journalisée, avant la mise en service. » Lecture retenue par QL-2 : le site se renseigne quand il manque.
// Routes : POST /api/interventions/:id/site (interventions/siteRenseigne.ts) et POST /api/contrats-maintenance/:id/site
// (contrats/siteRenseigne.ts).
//
// --- Correction d'un site renseigné par erreur (lot V-2) ---
// Point V-2 de l'avis de l'expert-comptable sur #902 (option (a) : « permettre de corriger un site déjà renseigné,
// journalisé avec un motif, au moins tant qu'aucune facture émise ne l'a copié ») ; carte du 14-12-2026, rédigée par
// Claude Code, « Permettre de corriger un site déjà renseigné par erreur, avec un motif ? », réponse de Nelson du
// 15-12-2026 : « Oui, avant toute facture émise ». Les mêmes routes corrigent un site déjà renseigné : motif saisi
// obligatoire (règle du motif d'un contrat ou d'une intervention), journal `SITE_CORRIGE`, refus dès qu'une pièce émise a
// copié le site (siteCopieParPieceEmise). Une pièce émise garde ses copies (pièces figées).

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

// Une pièce non brouillon (émise, réglée ou annulée ; avoir compris, qui recopie le lieu de sa facture) a-t-elle copié le
// site ? Lecture retenue de « tant qu'aucune facture émise ne l'a copié » (choix par défaut C3, à confirmer) : une pièce de
// l'origine qui porte un lieu copié (lieuExecutionAdresse ; pour ces origines, decisionLieu ne copie que le site de l'objet,
// enTete.ts), et non toute pièce émise : une facture émise sans lieu (client professionnel à son site de facturation, ou
// émise avant que le site soit renseigné) ne bloque pas. Contrat de maintenance : ses factures (origine CONTRAT) et les
// échéances (origine CONTRAT_RECURRENT) de tout contrat récurrent auquel il a été rattaché un jour (entrées
// RATTACHEMENT_CONTRAT_RECURRENT de son journal, en ajout seul, plus le rattachement actuel) : variante restrictive, qui
// bloque aussi un contrat rattaché après des échéances qui ont copié le site d'un autre contrat (choix par défaut C6, à
// confirmer). Lue sous les verrous de la correction, qui sérialisent l'émission (interventions/siteRenseigne.ts,
// contrats/siteRenseigne.ts).
export async function siteCopieParPieceEmise(
  tx: Prisma.TransactionClient,
  cible: { interventionId: string } | { contratMaintenanceId: string; contratRecurrentId: string | null },
): Promise<boolean> {
  if ('interventionId' in cible) {
    const lignes = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id" FROM "Facture" WHERE "statut" <> 'BROUILLON' AND "lieuExecutionAdresse" IS NOT NULL
        AND "origine" = 'INTERVENTION' AND "interventionId" = ${cible.interventionId} LIMIT 1`);
    return lignes.length > 0;
  }
  const lignes = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT "id" FROM "Facture" WHERE "statut" <> 'BROUILLON' AND "lieuExecutionAdresse" IS NOT NULL AND (
      ("origine" = 'CONTRAT' AND "contratMaintenanceId" = ${cible.contratMaintenanceId})
      OR ("origine" = 'CONTRAT_RECURRENT' AND ("contratRecurrentId" = ${cible.contratRecurrentId} OR "contratRecurrentId" IN (
        SELECT "apres"->>'contratRecurrentId' FROM "JournalSaisieChantier"
        WHERE "contratMaintenanceId" = ${cible.contratMaintenanceId} AND "action" = 'RATTACHEMENT_CONTRAT_RECURRENT')))
    ) LIMIT 1`);
  return lignes.length > 0;
}

export const REFUS_SITE_COPIE = 'Une facture émise a déjà copié ce site comme lieu : il ne se corrige plus (une facture émise ne change pas).';
export const REFUS_MEME_SITE = 'Choisissez un autre site que le site actuel.';
export const REFUS_MOTIF_CORRECTION = 'Indiquez le motif de la correction du site (3 à 500 caractères, sans caractère de contrôle).';
