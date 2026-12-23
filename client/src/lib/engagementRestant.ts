import { jourDe } from './contratsRecurrents';
import type { AlerteApercu } from './factureEcheance';
import type { EngagementRestantEcheancier } from './contratsRecurrents';
import { libelleStatutPiece } from './libellesFacture';

// ---------------------------------------------------------------------------
// Facture de l'engagement restant à courir jusqu'au terme (lot K-3a-3b, écran de #1016 ; réponses de Nelson du 23-12-2026,
// « Une facture unique à la date d'effet », « Aussi pendant une reconduction » et « Oui, au même taux »). Le serveur calcule tout
// (server/src/domaines/contratsRecurrents/engagementRestantCalcul.ts) et juge tout refus ; l'écran met en forme et n'additionne
// rien. Textes : choix par défaut, à confirmer.
// ---------------------------------------------------------------------------
export type LigneApercuEngagementRestant = {
  ligneId: string; designationContrat: string; designation: string | null; debut: string; fin: string;
  montantBaseHt: number; remiseHt: number; montantBrutHt: number; montantHt: number; tauxTva: number; totalTtc: number;
  aFacturer: boolean; sousLigne: string | null;
};
export type ApercuEngagementRestant = {
  aujourdhui: string; effet: string; terme: string; dateAuPlusTot: string;
  facture: EngagementRestantEcheancier['facture'];
  lignes: LigneApercuEngagementRestant[];
  totalHt: number; totalTva: number; totalTtc: number;
  ventilationTva: { tauxTva: number; totalHt: number; totalTva: number; totalTtc: number }[];
  mentions: { periodeDebut: string | null; periodeFin: string | null; datePrestation: string };
  mentionResiliation: string;
  alertes: AlerteApercu[];
};

// Alertes qui refusent la création (N7 du contrôle du cadrage) ; les autres refusent l'émission, sauf les rappels.
export const CODES_CREATION_ENGAGEMENT_RESTANT: readonly string[] = ['DEJA_FACTUREE', 'DATE_EFFET_FUTURE', 'RIEN_A_FACTURER'];
export const LIBELLE_BOUTON_ENGAGEMENT_RESTANT = 'Préparer la facture de l’engagement restant';

// Lignes à facturer seulement (N3) : une ligne sans rien à facturer n'a pas de désignation de facture.
export const lignesAFacturer = (lignes: readonly LigneApercuEngagementRestant[]) =>
  lignes.filter((l): l is LigneApercuEngagementRestant & { designation: string } => l.aFacturer && typeof l.designation === 'string');

// Phrase de l'échéancier : terme et état de la facture (statut seul, sans numéro, hors du périmètre du lecteur ; N6).
export function etatEngagementRestant(e: EngagementRestantEcheancier): string {
  const debut = `Engagement restant facturé jusqu’au terme, le ${jourDe(e.terme)}, par une facture unique`;
  if (!e.facture) return `${debut} : pas encore facturé.`;
  const statut = libelleStatutPiece('FACTURE', e.facture.statut).toLocaleLowerCase('fr-FR');
  return `${debut} : facture ${e.facture.numero ? `n° ${e.facture.numero}, ` : ''}${statut}.`;
}

// Préparation proposée : compte qui facture, contrat actif (le plus restrictif, N11 du contrôle du cadrage), aucune facture vivante.
export const preparationEngagementRestantProposee = (e: EngagementRestantEcheancier | null | undefined, peutFacturer: boolean, contratActif: boolean) =>
  Boolean(e && !e.facture && peutFacturer && contratActif);

// Avertissement avant la création (N9) : le brouillon fige la résiliation jusqu'à son abandon ; une fois émise, la facture la fige
// durablement.
export const AVERTISSEMENT_CREATION_ENGAGEMENT_RESTANT = 'Une fois créé, le brouillon fige la résiliation : elle ne s’annule plus, le contrat ne s’annule plus et aucune ligne ne s’ajoute. Un brouillon créé par erreur s’abandonne depuis l’écran Factures, avec un motif ; une facture émise fige la résiliation durablement.';
