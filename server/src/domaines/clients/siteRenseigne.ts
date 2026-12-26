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
//
// --- Correction après annulation (lot V-2/R) ---
// Point V-2/R de l'avis de l'expert-comptable sur #908 (option R1 : « Permettre la correction, avec motif, quand toutes les
// pièces non brouillon qui portent ce lieu sont annulées : la facture au statut annulée et son avoir total ») ; carte du
// 15-12-2026, rédigée par Claude Code, « Permettre de corriger un site copié par une facture, une fois cette facture
// annulée ? », réponse de Nelson du 15-12-2026 (10:11:01 UTC) : « Oui, après annulation ». Une facture annulée et son avoir
// d'annulation ne bloquent plus la correction ; ils gardent l'ancien lieu, et la nouvelle facture de la même origine copie
// le site corrigé à son émission. Une facture réglée ou créditée en partie, qui ne s'annule pas, bloque toujours.
//
// --- Facture émise à 0,00 € (lot V-2/R0) ---
// Point V-2/R0 de l'avis de l'expert-comptable sur #914 (option Z1 : « Ne pas compter, dans le blocage, une facture émise à
// 0,00 € (TTC exactement nul), comme le repère « déjà facturée » depuis #529 ») ; carte du 15-12-2026, rédigée par Claude
// Code, « Ne plus compter une facture à 0,00 € pour bloquer la correction d'un site ? », réponse de Nelson du 15-12-2026
// (14:02:24 UTC) : « Oui, l'ignorer (petit lot) » (option : « Une facture émise à 0,00 € garde l'ancien lieu mais ne bloque
// plus : le site se corrige avec un motif qui la cite. »). Une telle facture ne s'annule pas et ne reçoit aucun avoir
// (décisions du 10-11-2026) : sans ce lot, elle bloquait la correction sans voie. Même définition que FACTURE_VIVANTE
// (factures/repere.ts) : TTC exactement nul en décimal ; un avoir n'est jamais à 0,00 € (Iris n'en émet pas).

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

// Une pièce non brouillon et non annulée (émise ou réglée ; avoir compris, qui recopie le lieu de sa facture) a-t-elle copié
// le site ? Depuis le lot V-2/R, ne comptent plus la facture annulée (statut ANNULEE) ni l'avoir d'annulation
// (estAvoirAnnulation), dont la facture d'origine est toujours annulée (garde différée facture_avoir_annulation_origine de
// la migration 20261019120000_cycle_statuts_factures) ; un avoir partiel compte toujours (sa facture ne s'annule plus). Une
// facture annulée sans avoir, d'avant les avoirs, ne porte jamais de lieu (copié depuis 20261213150000). Depuis le lot
// V-2/R0, une facture émise à 0,00 € ne compte plus non plus (TTC exactement nul) ; elle garde l'ancien lieu. Un brouillon
// abandonné (lot CR-S2), qui ne porte aucune copie, est exclu par prudence (N15 du contrôle du cadrage). Lecture retenue de « tant qu'aucune facture émise ne l'a copié » (choix par défaut C3, à confirmer) : une pièce de
// l'origine qui porte un lieu copié (lieuExecutionAdresse ; pour ces origines, decisionLieu ne copie que le site de l'objet,
// enTete.ts), et non toute pièce émise : une facture émise sans lieu (client professionnel à son site de facturation, ou
// émise avant que le site soit renseigné) ne bloque pas. Contrat de maintenance : ses factures (origine CONTRAT) et les
// échéances (origine CONTRAT_RECURRENT) de tout contrat récurrent auquel il a été rattaché un jour (entrées
// RATTACHEMENT_CONTRAT_RECURRENT de son journal, en ajout seul, et DETACHEMENT_CONTRAT_RECURRENT, dont l'avant porte le
// contrat récurrent quitté, plus le rattachement actuel ; les entrées de détachement, postérieures à toute échéance qui a
// copié le site, sont gardées au moins aussi longtemps qu'elle, et la garde survit à la purge des entrées de rattachement :
// option A du point 4 a de l'avis de classement de l'expert-comptable du 18-12-2026, lot B des durées de conservation) : variante restrictive, qui
// bloque aussi un contrat rattaché après des échéances qui ont copié le site d'un autre contrat (choix par défaut C6, à
// confirmer ; gardée par V-2/R, plus restrictive que le texte de son option : une échéance qui a copié le site d'un autre
// contrat de maintenance bloque tant qu'elle n'est pas annulée). Lue sous les verrous de la correction, qui sérialisent
// l'émission (interventions/siteRenseigne.ts, contrats/siteRenseigne.ts), en une seule requête (un seul instantané).
// L'annulation n'ajoute aucun verrou : elle passe la facture ANNULEE et crée son avoir dans une même transaction, et
// « annulée » est définitif (facture_statut_transitions) ; une annulation pas encore validée laisse la facture émise, et la
// correction est refusée.
export async function siteCopieParPieceEmise(
  tx: Prisma.TransactionClient,
  cible: { interventionId: string } | { contratMaintenanceId: string; contratRecurrentId: string | null } | { locationFinanceeId: string },
): Promise<boolean> {
  // Site de livraison d'une location financée (lot K-6d-1) : factures hors affaire liées à la location et leurs avoirs (qui
  // recopient le lien), mêmes exclusions (contratsRecurrents/locationFactures.ts).
  if ('locationFinanceeId' in cible) {
    const lignes = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id" FROM "Facture" WHERE "statut" NOT IN ('BROUILLON', 'ANNULEE', 'ABANDONNEE') AND NOT "estAvoirAnnulation" AND "totalTtc" <> 0
        AND "lieuExecutionAdresse" IS NOT NULL AND "origine" = 'HORS_AFFAIRE' AND "locationFinanceeId" = ${cible.locationFinanceeId} LIMIT 1`);
    return lignes.length > 0;
  }
  if ('interventionId' in cible) {
    const lignes = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id" FROM "Facture" WHERE "statut" NOT IN ('BROUILLON', 'ANNULEE', 'ABANDONNEE') AND NOT "estAvoirAnnulation" AND "totalTtc" <> 0
        AND "lieuExecutionAdresse" IS NOT NULL AND "origine" = 'INTERVENTION' AND "interventionId" = ${cible.interventionId} LIMIT 1`);
    return lignes.length > 0;
  }
  const lignes = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT "id" FROM "Facture" WHERE "statut" NOT IN ('BROUILLON', 'ANNULEE', 'ABANDONNEE') AND NOT "estAvoirAnnulation" AND "totalTtc" <> 0
      AND "lieuExecutionAdresse" IS NOT NULL AND (
      ("origine" = 'CONTRAT' AND "contratMaintenanceId" = ${cible.contratMaintenanceId})
      OR ("origine" = 'CONTRAT_RECURRENT' AND ("contratRecurrentId" = ${cible.contratRecurrentId} OR "contratRecurrentId" IN (
        SELECT "apres"->>'contratRecurrentId' FROM "JournalSaisieChantier"
        WHERE "contratMaintenanceId" = ${cible.contratMaintenanceId} AND "action" = 'RATTACHEMENT_CONTRAT_RECURRENT'
        UNION
        SELECT "avant"->>'contratRecurrentId' FROM "JournalSaisieChantier"
        WHERE "contratMaintenanceId" = ${cible.contratMaintenanceId} AND "action" = 'DETACHEMENT_CONTRAT_RECURRENT')))
    ) LIMIT 1`);
  return lignes.length > 0;
}

// Textes du refus (lot V-2/R ; B1 et N5 du contrôle de cohérence du cadrage ; choix par défaut, à confirmer). Le contrat nomme
// en plus le cas de la variante C6 : une échéance de tout contrat récurrent auquel il a été rattaché un jour, qui a pu copier
// le site d'un autre contrat de maintenance, rattaché avant ou après lui (texte de la note N-2 de l'avis de l'expert-comptable
// sur #914, qui remplace N-A de l'avis sur #908) ; il avertit qu'une échéance émise de nouveau copie le site du contrat alors
// rattaché (point 1 de la 7.1). Refus de l'intervention : texte de la note N-1 de l'avis sur #914 (#915), sans sa clause sur
// la facture à 0,00 €, devenue sans objet par le lot V-2/R0 (une telle facture ne bloque plus) ; « ne peut plus » gardé.
// Les deux refus portent l'incise de la note N-R0-1 de l'avis de l'expert-comptable sur #919 (« une facture émise à 0,00 € ne
// compte pas »), pour le cas d'une facture à 0,00 € à côté d'une facture qui bloque.
export const REFUS_SITE_COPIE = 'Une ou plusieurs factures émises et non annulées ont déjà copié ce site comme lieu : il ne se corrige qu’une fois chacune annulée par son avoir total (une facture émise à 0,00 € ne compte pas ; une facture émise ne change pas ; une facture qui a reçu un règlement ou un avoir partiel ne peut plus être annulée).';
export const REFUS_SITE_COPIE_CONTRAT = 'Une facture émise et non annulée a déjà copié ce site comme lieu, ou celui d’un autre contrat de maintenance rattaché au même contrat récurrent : il ne se corrige qu’une fois chacune de ces factures annulée par son avoir total (une facture émise à 0,00 € ne compte pas). Une échéance émise de nouveau copiera le site du contrat de maintenance alors rattaché : ne l’annulez que s’il porte le lieu des travaux de sa période (une facture émise ne change pas ; une facture qui a reçu un règlement ou un avoir partiel ne peut plus être annulée).';
export const REFUS_MEME_SITE = 'Choisissez un autre site que le site actuel.';
export const REFUS_MOTIF_CORRECTION = 'Indiquez le motif de la correction du site (3 à 500 caractères, sans caractère de contrôle).';
