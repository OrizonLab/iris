import { Prisma } from '@prisma/client';
import { FUSEAU_HORAIRE_PAR_DEFAUT, jourCivilEntreprise } from '../../commun/dates';
import { ecrituresPourPiece } from '../comptabilite/metier';
import { figerIdentiteEmetteur } from '../documents/identite';
import { synchroniserStatutReglement } from '../reglements/metier';
import { controlerPieceFigee } from './controleFactureElectronique';
import { copiesAvoir } from './copiesEmission';
import { factureInclude } from './metier';
import { numeroterPiece } from './numerotation';
import { lignesAvoirAvecCopies } from './lignesTva';

// Émission d'un avoir partiel déjà chiffré, sous le verrou de sa facture source pris par l'appelant, qui a fait ses propres
// contrôles (statut, taux, plafonds) : `POST /api/factures/:id/avoirs` (lignes saisies, TVA par différence des cumuls) et,
// depuis le lot K-3a-2b, `POST /api/factures/:id/avoir-resiliation` (part après la date d'effet d'une résiliation, TVA par
// différence du reste de la facture ; avoirResiliation.ts). Mise en commun sans changement de comportement de la première :
// l'avoir naît émis au jour civil de la société, numéroté dans la série des avoirs, copie l'identité de l'émetteur du jour,
// les copies et liens de sa facture, porte ses écritures comptables scellées et son contrôle de pièce figée (FE-2d-3b), et
// baisse le reste dû de sa facture (synchroniserStatutReglement : une facture qu'il solde passe « réglée » ; une facture déjà
// réglée garde un trop-perçu).
export type FactureSourceAvoir = Prisma.FactureGetPayload<{ include: { lignes: true } }>;
export type LigneAvoirChiffree = {
  ordre: number; designation: string; nature: string; quantite: number; prixUnitaireHt: number; tauxTva: number; totalHt: number; totalTtc: number; unite: string | null;
};
export type VentilationAvoir = { tauxTva: number; totalHt: number; totalTva: number; totalTtc: number };

export async function emettreAvoirPartielChiffre(tx: Prisma.TransactionClient, entree: {
  facture: FactureSourceAvoir; lignes: LigneAvoirChiffree[]; ventilationTva: VentilationAvoir[];
  totalHt: number; totalTva: number; totalTtc: number; auteur: { id: string; role: string }; cleEnvoi: string | null; detailJournal: string;
}) {
  const { facture, lignes, ventilationTva, totalHt, totalTva, totalTtc, auteur, cleEnvoi } = entree;
  const identiteEmetteurId = await figerIdentiteEmetteur(tx);
  const ecritures = await ecrituresPourPiece(tx, { lignes, ventilationTva, totalTtc }, facture.id);
  const now = new Date();
  const societe = await tx.companySettings.findUnique({ where: { id: 'singleton' }, select: { fuseauHoraire: true } });
  const jour = jourCivilEntreprise(now, societe?.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT);
  const dateAvoir = new Date(`${jour}T00:00:00.000Z`);
  const annee = dateAvoir.getUTCFullYear();
  const numero = await numeroterPiece(tx, 'AVOIR', annee);
  const avoir = await tx.facture.create({ data: {
    type: 'AVOIR', estAvoirAnnulation: false, factureOrigineId: facture.id, numero, annee, statut: 'EMISE', dateEmission: dateAvoir, dateEcheance: dateAvoir,
    clientId: facture.clientId, clientRaisonSociale: facture.clientRaisonSociale, clientAdresse: facture.clientAdresse, ...copiesAvoir(facture),
    origine: facture.origine, chantierId: facture.chantierId, interventionId: facture.interventionId, contratMaintenanceId: facture.contratMaintenanceId, contratRecurrentId: facture.contratRecurrentId,
    locationFinanceeId: facture.locationFinanceeId,
    motifHorsAffaire: facture.motifHorsAffaire, mentionsLegalesVersionId: facture.mentionsLegalesVersionId, identiteEmetteurId,
    totalHt, totalTva, totalTtc, createdById: auteur.id, creeParType: auteur.role, emisLe: now, lignes: { create: await lignesAvoirAvecCopies(tx, lignes, facture.lignes) }, ventilationTva: { create: ventilationTva },
    ecrituresComptables: { create: ecritures }, cleEnvoi,
  }, include: factureInclude });
  // FE-2d-3b : contrôle de l'avoir figé ; refusé seulement pour un manque propre, absent de sa facture d'origine.
  await controlerPieceFigee(tx, avoir.id, facture.id);
  // L'avoir rendu est celui relu après le scellement des écritures : un rejeu, qui relit la base, rend alors
  // exactement le même corps (`updatedAt` compris).
  const avoirScelle = await tx.facture.update({ where: { id: avoir.id }, data: { ecrituresScellees: true }, include: factureInclude });
  await tx.journalFacture.create({ data: { factureId: avoir.id, acteurId: auteur.id, action: 'CREATION_AVOIR_PARTIEL', detail: entree.detailJournal } });
  // L'avoir baisse le reste dû : une facture qu'il solde passe « réglée », réglée en partie ou non (lecture
  // retenue de la réponse de Nelson du 09-11-2026, reglements/metier.ts).
  await synchroniserStatutReglement(tx, facture.id, auteur.id, `avoir partiel ${numero}`);
  return avoirScelle;
}
