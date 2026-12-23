import type { Prisma } from '@prisma/client';
import { decimalToNumber } from '../../commun/montants';
import { type DonneesPdf, type PdfProduit, refusPdf } from '../documents/productionPdf';
import { factureInclude, refusDocumentFacture } from './metier';
import { rendreDocumentFacturePdf } from './pdf';
import { lireReglementsEtAvoirsDeLaFacture } from '../reglements/lectureFacture';
import { totauxApresReduction } from './apresReduction';

// PDF d'une facture ou d'un avoir émis, en deux étapes (lot 6b-1a ; cf. documents/productionPdf.ts),
// sans droit ni verrou : la route garde les siens. La pièce s'imprime depuis ses copies figées
// (./pdf.ts), sans identité actuelle à exiger. Pour une facture émise ou réglée, ses règlements, ses avoirs
// partiels et son solde sont lus en plus, dans la transaction de l'appelant (lot « Détail des avoirs comme
// règlements ») : en REPEATABLE READ pour la route « PDF », après le verrou partagé de la facture pour un
// envoi (./envois.ts).
// Refus de la lecture : 404 « Facture introuvable. », pour une pièce absente ou hors du périmètre du
// lecteur (visibles, cf. ./droits.ts ; AT-3) ; 409 avec le message de refusDocumentFacture (pièce non
// émise, mentions légales ou adresse de facturation figées absentes).
export async function lireFacturePdf(tx: Prisma.TransactionClient, id: string, visibles: Prisma.FactureWhereInput = {}) {
  // Pour l'avoir, la facture d'origine porte aussi sa date d'émission, imprimée à côté de son numéro (correctif NC-A) ;
  // elle est figée comme le reste de la pièce émise. Les réponses de l'API (factureInclude) ne changent pas.
  const facture = await tx.facture.findFirst({ where: { AND: [{ id }, visibles] }, include: { ...factureInclude, factureOrigine: { select: { id: true, numero: true, dateEmission: true } }, lignes: { orderBy: { ordre: 'asc' }, include: { echeanceFacturee: true, engagementRestant: true } }, identiteEmetteur: { include: { logo: { select: { contenu: true } } } } } });
  if (!facture) return refusPdf(404, 'Facture introuvable.');
  const refus = refusDocumentFacture(facture);
  if (refus) return refusPdf(409, refus);
  const reglements = facture.type === 'FACTURE' && (facture.statut === 'EMISE' || facture.statut === 'REGLEE')
    ? await lireReglementsEtAvoirsDeLaFacture(tx, facture)
    : null;
  const apresReduction = facture.type === 'AVOIR' && facture.factureOrigineId ? await lireApresReduction(tx, facture.id, facture.factureOrigineId, visibles) : null;
  return { facture, reglements, apresReduction };
}

// Totaux dus après la réduction d'un avoir (AVO-1, RC-11 ; ./apresReduction.ts) : montants figés de la facture d'origine et de
// ses avoirs, lus dans la même transaction que l'avoir. Le périmètre du lecteur s'applique aussi à ces pièces (en ET) : un avoir
// n'est visible d'une assistante technique que si sa facture d'origine l'est, et alors tous ses avoirs le sont (./droits.ts,
// facturesVisibles). Si une pièce lue échappait pourtant au périmètre, le bloc n'est pas imprimé, plutôt qu'avec un reste faux.
async function lireApresReduction(tx: Prisma.TransactionClient, avoirId: string, origineId: string, visibles: Prisma.FactureWhereInput) {
  const montants = { lignes: { select: { tauxTva: true, totalHt: true } }, ventilationTva: true } as const;
  const origine = await tx.facture.findFirst({
    where: { AND: [{ id: origineId }, visibles] },
    select: { ...montants, _count: { select: { avoirs: true } }, avoirs: { where: visibles, select: { id: true, dateEmission: true, emisLe: true, ...montants } } },
  });
  if (!origine || origine.avoirs.length !== origine._count.avoirs) return null;
  return totauxApresReduction(origine, origine.avoirs, avoirId);
}

export type FacturePdfLu = DonneesPdf<typeof lireFacturePdf>;

export async function rendreFichierFacturePdf({ facture, reglements, apresReduction }: FacturePdfLu): Promise<PdfProduit> {
  // L'identité figée garde son logo en octets : elle échappe à la conversion des montants. Les totaux après réduction sont déjà
  // en centimes entiers.
  const { identiteEmetteur, ...piece } = facture;
  const pdf = await rendreDocumentFacturePdf({ ...decimalToNumber(piece), identiteEmetteur }, decimalToNumber(reglements), apresReduction);
  return { pdf, nomFichier: `${facture.numero}.pdf` };
}
