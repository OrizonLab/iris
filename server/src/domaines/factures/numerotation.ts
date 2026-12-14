import { Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;
export type TypePieceNumerotee = 'FACTURE' | 'AVOIR';

// --- Numéro d'une facture ou d'un avoir (lot FE-2d-2) ---
// Seul endroit qui attribue un numéro : émission d'une facture, annulation par avoir total et avoir partiel
// (./routes.ts). Format inchangé : préfixe, année, tiret, rang dans la séquence de l'année sur 4 chiffres au moins (EX-09).
//
// Un seul préfixe par année (réponse « A » de Nelson du 13-12-2026 à la question Q3 de FE-1, dont l'option A, texte de Claude
// Code du 05-12-2026, est « garde-fou à la lettre, plus un refus à l'émission quand le préfixe diffère de celui des pièces déjà
// numérotées dans l'année de la facture » ; étendue aux avoirs par la réponse « A » au complément du 06-12-2026). Avant d'entamer la séquence, la numérotation est refusée (409) quand une pièce
// du même type, de la même année (Facture.annee), déjà numérotée (annulée comprise), porte un autre préfixe que celui en
// vigueur. Une séquence entamée sans pièce ne compte pas (choix par défaut 1 du cadrage, à confirmer). Le garde-fou de
// PUT /api/company (administration/prefixesNumerotation.ts) reste appliqué à la lettre. Règle en code, sans réglage :
// continuité et unicité de la numérotation (règle permanente 1 ; docs/PARAMETRAGE-INVENTAIRE.md).
//
// Le préfixe se lit après le verrou partagé de la société (verrouillerSocietePartage ou figerIdentiteEmetteur, pris par
// chaque appelant) : un changement de préfixe (FOR UPDATE de PUT /api/company) et une numérotation sont sérialisés.

const PREFIXE_PAR_DEFAUT: Record<TypePieceNumerotee, string> = { FACTURE: 'F', AVOIR: 'A' };

// Textes des refus (choix par défaut 2 du cadrage, à confirmer). Facture : le brouillon refusé ne se redate que s'il est une
// facture d'échéance ; un autre reste brouillon, faute de route qui l'abandonne (question ouverte, section 3 de la passation).
// Une facture au temps passé est unique (./tempsPasse.ts) : pas de nouveau brouillon ; le garde-fou admet de rétablir l'ancien
// préfixe tant qu'aucune facture de l'année en cours n'est numérotée (le contrôle de chronologie, qui passe avant, refuse sinon
// ce brouillon).
// Avoir : son année est celle du jour, et le garde-fou refuse de rétablir le préfixe d'une année qui a déjà des avoirs.
export const refusNumerotation = (type: TypePieceNumerotee, annee: number, ancien: string, nouveau: string): string => (type === 'FACTURE'
  ? `Numérotation refusée : les factures de ${annee} portent le préfixe « ${ancien} », différent du préfixe de facture en vigueur, « ${nouveau} » (un seul préfixe par année). Datez la facture dans l’année en cours : la date d’un brouillon ne se modifie que sur une facture d’échéance ; pour une autre facture, créez un nouveau brouillon daté de l’année en cours. Une facture au temps passé, unique, n’admet pas de second brouillon : tant qu’aucune facture de l’année en cours n’est numérotée, le super administrateur peut rétablir le préfixe « ${ancien} » le temps d’émettre ce brouillon, puis remettre « ${nouveau} ».`
  : `Numérotation refusée : les avoirs de ${annee} portent le préfixe « ${ancien} », différent du préfixe d’avoir en vigueur, « ${nouveau} » (un seul préfixe par année). Le préfixe d’avoir ne pouvant plus changer en ${annee}, aucun avoir ne sera numéroté avant le 01-01-${annee + 1} : prévenez le super administrateur.`);

export class NumerotationRefusee extends Error {
  readonly statut = 409;
}

// Préfixe en vigueur, normalisé comme avant le lot (les contraintes de la base n'admettent déjà que A-Z, 0-9 et tiret).
async function prefixeEnVigueur(tx: Tx, type: TypePieceNumerotee): Promise<string> {
  const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { prefixeFacture: true, prefixeAvoir: true } });
  const brut = type === 'FACTURE' ? societe?.prefixeFacture : societe?.prefixeAvoir;
  return (brut || PREFIXE_PAR_DEFAUT[type]).trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') || PREFIXE_PAR_DEFAUT[type];
}

// Préfixe d'une pièce de l'année qui diffère du préfixe en vigueur, ou null. Le préfixe d'un numéro est tout ce qui précède
// les 4 chiffres de l'année et le dernier tiret : le rang n'a pas de tiret, l'expression gourmande s'arrête donc au dernier,
// même quand le préfixe contient des chiffres ou des tirets (« F2026-1 » donne « F2026-12026-0001 »). Un numéro hors de ce
// format, qu'Iris n'attribue pas, ne porte pas de préfixe lisible et ne compte pas (`<>` écarte le résultat nul ; choix par
// défaut 1 du cadrage, à confirmer).
async function autrePrefixeDeLAnnee(tx: Tx, type: TypePieceNumerotee, annee: number, prefixe: string): Promise<string | null> {
  const [piece] = await tx.$queryRaw<Array<{ prefixe: string | null }>>(Prisma.sql`
    SELECT substring("numero" from '^(.*)[0-9]{4}-[0-9]+$') AS "prefixe" FROM "Facture"
    WHERE "type" = ${type} AND "annee" = ${annee} AND "numero" IS NOT NULL
      AND substring("numero" from '^(.*)[0-9]{4}-[0-9]+$') <> ${prefixe}
    ORDER BY "numero" LIMIT 1`);
  return piece?.prefixe ?? null;
}

// Numéro de la pièce : refus d'un second préfixe dans l'année, puis rang suivant de la séquence de l'année. À appeler après
// les autres refus, juste avant d'écrire le numéro : un refus annule la transaction sans consommer de rang. Seul le contrôle
// de la facture électronique (lot FE-2d-3b, ./controleFactureElectronique.ts) vient après, sur la pièce figée : la séquence
// étant une table, son refus annule aussi le rang pris.
export async function numeroterPiece(tx: Tx, type: TypePieceNumerotee, annee: number): Promise<string> {
  const prefixe = await prefixeEnVigueur(tx, type);
  const ancien = await autrePrefixeDeLAnnee(tx, type, annee, prefixe);
  if (ancien !== null) throw new NumerotationRefusee(refusNumerotation(type, annee, ancien, prefixe));
  const upsert = { where: { annee }, create: { annee, dernierNumero: 1 }, update: { dernierNumero: { increment: 1 } } };
  const sequence = type === 'FACTURE' ? await tx.sequenceFacture.upsert(upsert) : await tx.sequenceAvoir.upsert(upsert);
  return `${prefixe}${annee}-${String(sequence.dernierNumero).padStart(4, '0')}`;
}
