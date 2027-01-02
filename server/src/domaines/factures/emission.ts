import { Prisma } from '@prisma/client';
import { transactionVerifiee } from '../../db';
import { dateFrancaise } from '../../commun/dates';
import { verrouillerParametrageComptable, ImputationIncompletError, ecrituresPourPiece } from '../comptabilite/metier';
import { figerIdentiteEmetteur, IdentiteEmetteurIncompleteError, verrouillerSocietePartage } from '../documents/identite';
import { exigerIdentiteClient, IdentiteClientIncompleteError } from '../documents/identiteClient';
import { controlerEtFigerEcheance } from '../contratsRecurrents/facturation';
import { factureInclude, formaterAdresseFacturation, FactureRattachementRefuse, derniereDateFactureNumerotee, refuserOrigineAnnulee } from './metier';
import { REFUS_PIECE_ABANDONNEE, STATUT_ABANDONNEE, SUITE_ORIGINE_ANNULEE_EMISSION } from './abandon';
import { DatePrestationManquanteError, categorieALEmission, exigerDatePrestation, estLivraisonDeBiens } from './enTete';
import { refusLivraisonLocation } from './locationFinancee';
import { ControleFactureElectroniqueRefuse, controlerPieceFigee } from './controleFactureElectronique';
import { REFUS_DELAI_EMISSION, ValidateurOfficielMuet, estTransactionExpiree, timeoutTransactionEmission } from './validateurOfficiel';
import { copiesEmissionFacture } from './copiesEmission';
import { NumerotationRefusee, numeroterPiece } from './numerotation';
import { copierLignesALEmission } from './lignesTva';
import { COMPTE_SYSTEME_ID } from '../../droits/roles';

// Émission d'un brouillon de facture, dans la transaction de l'appelant : POST /api/factures/:id/emettre (./routes.ts), au
// nom du compte de la session, et la facturation automatique des contrats récurrents (lot K-2a,
// ../contratsRecurrents/facturationAutomatique.ts), au nom du compte système, qui crée et émet la facture dans une même
// transaction. `perimetre` : la pièce telle que l'auteur peut la voir (./droits.ts, pieceVisible) ; hors de lui, NOT_FOUND.
// Le brouillon est relu sous son verrou, que sa modification (PATCH /api/factures/:id/brouillon) prend aussi (K-1b-1). Une
// facture d'échéance d'un contrat récurrent passe en plus les contrôles et copies de `controlerEtFigerEcheance`
// (contratsRecurrents/facturation.ts), sur la version des mentions légales que l'émission attache (N6). Toute facture porte
// les copies du client, l'option pour les débits et le bloc paiement (FE-2a-2, ./copiesEmission.ts). Un refus rendu ou levé
// avant le numéro laisse le brouillon en brouillon (l'appelant annule sa transaction) et ne consomme aucun numéro.
export type RefusEmission =
  | { erreur: 'NOT_FOUND' } | { erreur: 'ABANDONNEE' } | { erreur: 'NOT_DRAFT' } | { erreur: 'LEGAL_MENTIONS_MISSING' }
  | { erreur: 'CHRONOLOGY'; limite: Date };

export type FactureEmise = Prisma.FactureGetPayload<{ include: typeof factureInclude }>;

export async function emettreBrouillon(
  tx: Prisma.TransactionClient, id: string, perimetre: Prisma.FactureWhereInput, acteurId: string,
): Promise<RefusEmission | { facture: FactureEmise }> {
  await verrouillerParametrageComptable(tx);
  await tx.$queryRaw`SELECT 1 FROM "Facture" WHERE "id" = ${id} FOR UPDATE`;
  // FE-2a-2 : la société est lue sous ce verrou partagé, pris une fois, jusqu'aux copies (option, identité, paiement).
  await verrouillerSocietePartage(tx);
  const facture = await tx.facture.findFirst({ where: perimetre, include: { lignes: true, ventilationTva: true } });
  if (!facture) return { erreur: 'NOT_FOUND' as const };
  if (facture.statut === STATUT_ABANDONNEE) return { erreur: 'ABANDONNEE' as const };
  if (facture.statut !== 'BROUILLON') return { erreur: 'NOT_DRAFT' as const };
  // Un brouillon dont l'origine a été annulée depuis sa création ne s'émet pas (choix par défaut validé
  // par Nelson le 29-10-2026) ; il s'abandonne (./abandon.ts, lot V1 de #352), et le refus le dit.
  // Émission manuelle : le brouillon reste brouillon après un refus (la facturation automatique, au nom du compte système,
  // annule sa création), et les refus qui ne se lèvent pas renvoient à son abandon (lot V1 de #352).
  const brouillonReste = acteurId !== COMPTE_SYSTEME_ID;
  await refuserOrigineAnnulee(tx, facture, brouillonReste ? SUITE_ORIGINE_ANNULEE_EMISSION : '');
  // Facture de matériel au financeur liée à une location sans site de livraison (réponse de Nelson du 26-12-2026 à CE-1055-1,
  // « Oui, bloquer dans ce seul cas » ; ./locationFinancee.ts) : refusée en catégorie B ou M, choisie ou déduite des lignes.
  // La location est déjà lue sous verrou partagé par refuserOrigineAnnulee : la pose de son site attend la fin de l'émission.
  if (facture.origine === 'HORS_AFFAIRE' && facture.locationFinanceeId) {
    const locationFinancee = await tx.contratRecurrent.findUnique({ where: { id: facture.locationFinanceeId }, select: { siteLivraisonId: true, statut: true } });
    const livraisonDeBiens = estLivraisonDeBiens(categorieALEmission(facture.lignes.map((ligne) => ligne.nature), facture.categorieOperation));
    const refus = refusLivraisonLocation({ statut: facture.statut, origine: facture.origine, locationFinancee }, livraisonDeBiens);
    if (refus) throw new FactureRattachementRefuse(409, refus);
  }
  const annee = facture.dateEmission.getUTCFullYear();
  const derniereEmise = await derniereDateFactureNumerotee(tx);
  if (derniereEmise && facture.dateEmission < derniereEmise.dateEmission) return { erreur: 'CHRONOLOGY' as const, limite: derniereEmise.dateEmission };
  const mentions = await tx.mentionsLegalesVersion.findFirst({ where: { actif: true, publieeLe: { not: null } }, select: { id: true, escompte: true } });
  if (!mentions) return { erreur: 'LEGAL_MENTIONS_MISSING' as const };
  // Facture d'échéance (K-1b-1) : concordance, escompte, option pour les débits, puis copies figées. Un refus
  // laisse le brouillon en brouillon et ne consomme aucun numéro.
  const copiesEcheance = await controlerEtFigerEcheance(tx, facture, mentions);
  // FE-2b-1 : un cas de TVA à 0 % au plus (409), pas de mélange à 0 % avec et sans cas (409, FE-2b Q2 A), aucune ligne
  // à 0 % sans cas (409, FE-2d-1), puis code d'unité et copies du cas sur les lignes, avant EMISE.
  await copierLignesALEmission(tx, facture);
  // Avant le numéro : un refus ne consomme aucun numéro de la séquence, et annule la copie de
  // l'identité de la société. La société passe avant le client, comme à la signature d'un devis.
  const identiteEmetteurId = await figerIdentiteEmetteur(tx);
  // Lot 6a-2 bis : identité minimale du client (nom et adresse de facturation, plus le SIREN d'un client « B2B France »
  // ou « Entité publique » depuis FE-2d-2, réponse Q1 A), relue dans la transaction.
  // Le site retenu est celui dont l'adresse est copiée sur la facture.
  const identiteClient = await exigerIdentiteClient(tx, facture.clientId, 'd’émettre une facture');
  // FE-2c-1b (« Qf-4: A », « QF-4: ok », « QB-1: B ») : la facture d'un particulier porte la date de la prestation
  // (./enTete.ts) ; l'erreur annule la transaction avant le numéro.
  exigerDatePrestation(facture, identiteClient.identiteFiscale.typeClient);
  const ecritures = await ecrituresPourPiece(tx, facture);
  // FE-2d-2 (Q3 A) : un seul préfixe par année, refus avant le rang (./numerotation.ts).
  const numero = await numeroterPiece(tx, 'FACTURE', annee);
  const maj = await tx.facture.update({ where: { id: facture.id }, data: { statut: 'EMISE', annee, numero, emisLe: new Date(), mentionsLegalesVersionId: mentions.id, identiteEmetteurId, clientAdresse: formaterAdresseFacturation(identiteClient.siteFacturation), ...await copiesEmissionFacture(tx, facture, identiteClient), ...copiesEcheance }, include: factureInclude });
  // FE-2d-3b : contrôle de la facture électronique (réglage) et RI-1 (toujours), sur la pièce telle qu'elle serait figée ;
  // un refus annule toute la transaction, numéro compris (./controleFactureElectronique.ts).
  await controlerPieceFigee(tx, facture.id, null, brouillonReste);
  await tx.ecritureFacture.createMany({ data: ecritures.map(e => ({ ...e, factureId: facture.id })) });
  await tx.facture.update({ where: { id: facture.id }, data: { ecrituresScellees: true } });
  await tx.journalFacture.create({ data: { factureId: facture.id, acteurId, action: 'EMISSION', detail: `Numéro ${numero}, version légale ${mentions.id}, identité de l’émetteur ${identiteEmetteurId}` } });
  return { facture: { ...maj, ecrituresScellees: true } };
}

export const REFUS_EMISSION_MENTIONS_ABSENTES = 'Aucune version publiée des mentions légales et CGV n’est active : l’administration doit en publier une (écran Mentions & CGV) avant d’émettre une facture.';
export const REFUS_EMISSION_NUMERO_ATTRIBUE = 'Numérotation de facture déjà attribuée, veuillez réessayer.';

// Statut et texte d'un refus rendu par emettreBrouillon. `brouillonReste` : faux pour la facturation automatique, dont la
// transaction annule la création du brouillon (aucun renvoi à son abandon).
export function reponseRefusEmission(refus: RefusEmission, brouillonReste = true): { statut: number; message: string } {
  if (refus.erreur === 'NOT_FOUND') return { statut: 404, message: 'Facture introuvable.' };
  if (refus.erreur === 'ABANDONNEE') return { statut: 409, message: REFUS_PIECE_ABANDONNEE };
  if (refus.erreur === 'CHRONOLOGY') return { statut: 409, message: `La numérotation est chronologique : la dernière facture émise porte la date du ${dateFrancaise(refus.limite)}. Ce brouillon ne peut plus être numéroté${brouillonReste ? ' : abandonnez-le, puis recréez la facture' : ''}.` };
  if (refus.erreur === 'LEGAL_MENTIONS_MISSING') return { statut: 409, message: REFUS_EMISSION_MENTIONS_ABSENTES };
  return { statut: 409, message: 'Seul un brouillon peut être émis.' };
}

// Transaction d'une émission (facture, avoir total, avoir partiel, avoir de résiliation, facturation automatique) : son
// délai couvre les appels au validateur officiel (lot FE-3c-2, précisions v2 de FE-3c, R1 ; ./validateurOfficiel.ts).
export function transactionEmission<T>(rappel: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return transactionVerifiee(rappel, { timeout: timeoutTransactionEmission() });
}

// Statut et texte d'un refus levé par emettreBrouillon (erreur métier) ; null pour une erreur technique. Validateur
// officiel muet ou transaction expirée : 503, aucun numéro pris (lot FE-3c-2).
export function reponseErreurEmission(error: unknown): { statut: number; message: string } | null {
  if (error instanceof ValidateurOfficielMuet) return { statut: 503, message: error.message };
  if (estTransactionExpiree(error)) return { statut: 503, message: REFUS_DELAI_EMISSION };
  if (error instanceof ImputationIncompletError || error instanceof IdentiteEmetteurIncompleteError || error instanceof IdentiteClientIncompleteError
    || error instanceof DatePrestationManquanteError || error instanceof NumerotationRefusee || error instanceof ControleFactureElectroniqueRefuse) {
    return { statut: 409, message: error.message };
  }
  if (error instanceof FactureRattachementRefuse) return { statut: error.statut, message: error.message };
  if ((error as { code?: string }).code === 'P2002') return { statut: 409, message: REFUS_EMISSION_NUMERO_ATTRIBUE };
  return null;
}
