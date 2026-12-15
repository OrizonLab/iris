import { entierDecimal, centimesProrataLigne } from '../../commun/montants';
import { ajouterJoursCivils } from '../../commun/dates';
import { formatMontantFacture } from '../factures/metier';
import { blocCivil, type LigneEcheance, type PeriodeEcheancier } from './echeancier';
import { texteDecimal } from './remise';

// Facture d'une échéance d'un contrat récurrent (lot (k), sous-lot K-1b-1) : fonctions pures, sans base, que
// facturation.ts applique aux données lues sous verrou. Montants comparés en centimes entiers (BigInt), jamais en
// nombres à virgule (N7 du contrôle de cohérence de la v4) ; dates seules au format AAAA-MM-JJ, écrites JJ-MM-AAAA dans
// les messages et sur la facture.

// Statut de facturation d'une échéance de l'échéancier (choix d'affichage 9, à confirmer) : « À venir », « À facturer »,
// « Brouillon », « Facturée », « Annulée, à refacturer » (après l'avoir total de sa facture).
export type StatutFacturation = 'A_VENIR' | 'A_FACTURER' | 'BROUILLON' | 'FACTUREE' | 'ANNULEE_A_REFACTURER';

export const centimesDe = (valeur: unknown): bigint => entierDecimal(texteDecimal(valeur, 2), 2);
export const eurosDe = (centimes: bigint): number => Number(centimes) / 100;
export const jourFr = (jour: string): string => jour.slice(0, 10).split('-').reverse().join('-');
export const lendemain = (jour: string): string => ajouterJoursCivils(jour, 1);
const maxJour = (jours: string[]): string | null => jours.reduce<string | null>((max, j) => (max === null || j > max ? j : max), null);

// Échéance déjà facturée, telle que figée à la création de sa facture (EcheanceFacturee non annulée), avec la
// désignation de sa ligne de contrat pour le message de refus.
export type EcheanceFigee = {
  contratRecurrentLigneId: string;
  designation: string;
  periodeDebut: string;
  debut: string;
  fin: string;
  montantHt: unknown;
  montantBaseHt: unknown;
  remiseHt: unknown;
  regularisation: boolean;
};

export type EcartConcordance = { ligneId: string; designation: string; periodeDebut: string };

// Concordance V-1 : chaque échéance facturée non annulée doit se retrouver dans l'échéancier recalculé, même ligne et
// période de même début, avec les mêmes montant net, base, remise, drapeau de régularisation, et jours couverts. La fin
// de la période et la date prévue ne sont pas comparées : un horizon allongé par une ligne ajoutée peut les déplacer
// sans toucher aux montants. Rend le premier écart (période la plus ancienne, puis désignation), ou null.
export function ecartConcordance(periodes: PeriodeEcheancier[], figees: EcheanceFigee[]): EcartConcordance | null {
  const parPeriode = new Map(periodes.map((p) => [p.debut, new Map(p.lignes.map((l) => [l.ligneId, l]))]));
  const triees = [...figees].sort((a, b) => (a.periodeDebut === b.periodeDebut ? a.designation.localeCompare(b.designation, 'fr') : a.periodeDebut < b.periodeDebut ? -1 : 1));
  for (const figee of triees) {
    const calculee: LigneEcheance | undefined = parPeriode.get(figee.periodeDebut)?.get(figee.contratRecurrentLigneId);
    const concorde = calculee !== undefined
      && centimesDe(calculee.montantHt) === centimesDe(figee.montantHt)
      && centimesDe(calculee.montantBaseHt) === centimesDe(figee.montantBaseHt)
      && centimesDe(calculee.remiseHt) === centimesDe(figee.remiseHt)
      && calculee.regularisation === figee.regularisation
      && calculee.debut === figee.debut
      && calculee.fin === figee.fin;
    if (!concorde) return { ligneId: figee.contratRecurrentLigneId, designation: figee.designation, periodeDebut: figee.periodeDebut };
  }
  return null;
}

// Message du refus de concordance (409), sans numéro de facture : à la création, aucune facture n'est créée ; à
// l'émission, le brouillon reste brouillon.
export function messageEcartConcordance(ecart: EcartConcordance, moment: 'creation' | 'emission' | 'lecture'): string {
  const suite = moment === 'creation' ? 'aucune facture n’est créée' : moment === 'emission' ? 'la facture n’est pas émise' : 'aucune facture ne peut être créée ni émise';
  return `Les montants déjà facturés de ce contrat ne concordent plus avec son échéancier (ligne « ${ecart.designation} », période commençant le ${jourFr(ecart.periodeDebut)}) : ${suite}. Signalez-le à l’administration.`;
}

// Borne de l'ajout d'une ligne (option C de K-1b Q3, borne corrigée, lecture retenue à confirmer) : dernier jour du bloc
// civil (mois, trimestre, semestre ou année, selon la périodicité) de la dernière période qui porte une échéance
// facturée non annulée ; null sans échéance facturée. Une ligne nouvelle commence au plus tôt le lendemain.
export function dernierJourFactureDuContrat(periodesFacturees: string[], periodiciteFacturationMois: number): string | null {
  const derniere = maxJour(periodesFacturees);
  return derniere === null ? null : blocCivil(derniere, periodiciteFacturationMois).fin;
}

// Borne de la clôture d'une ligne : la fin de sa dernière échéance facturée non annulée ; null sans échéance facturée.
// La date de fin de la ligne ne peut pas être antérieure (aucun montant négatif ; K-1b Q6 b).
export function dernierJourFactureDeLaLigne(finsFacturees: string[]): string | null {
  return maxJour(finsFacturees);
}

// Date de la prestation préremplie (lecture retenue de K-1b Q4 A et de QK-R1, à corriger) : le dernier jour couvert par
// les lignes de la facture, soit le plus tardif des jours de fin.
export function dernierJourCouvert(lignes: { fin: string }[]): string {
  return maxJour(lignes.map((l) => l.fin)) ?? '';
}

// Quantité au format français, sans zéro inutile (3 ; 2,5 ; 1,125).
export function quantiteFr(quantite: unknown): string {
  return Number(texteDecimal(quantite, 3)).toLocaleString('fr-FR', { maximumFractionDigits: 3 });
}
const estUnite = (quantite: unknown) => entierDecimal(texteDecimal(quantite, 3), 3) === 1000n;

// Désignation de la ligne de facture (choix par défaut 3, à confirmer) : celle de la ligne du contrat ; « (quantité
// unité) » si la quantité diffère de 1 ; puis toujours la sous-période de la ligne (QK-R1 : « La période figure sur chaque
// ligne »). 500 caractères au plus (colonne de la ligne de facture) : l'appelant refuse au-delà.
export function designationLigneFacture(ligne: { designation: string; quantite: unknown; unite: string | null }, debut: string, fin: string): string {
  const quantite = estUnite(ligne.quantite) ? '' : ` (${[quantiteFr(ligne.quantite), ligne.unite].filter(Boolean).join(' ')})`;
  return `${ligne.designation}${quantite} du ${jourFr(debut)} au ${jourFr(fin)}`;
}
export const DESIGNATION_MAX = 500;

// Sous-ligne d'une ligne de facture d'échéance (choix par défaut 4, complété, à confirmer) : « quantité × prix unitaire
// HT par mois ou par an » si la quantité diffère de 1 ; « Prix de base … HT · Remise pour paiement d’avance … HT · Prix
// net … HT » si la remise est positive ; montants seulement, au format français, sans pourcentage ni signe moins. null
// sans l'un ni l'autre.
export type CopieLigne = {
  quantite: unknown; prixUnitaireHt: unknown; periodePrix: string; montantBaseHt: unknown; remiseHt: unknown; montantHt: unknown;
};
export function sousLigneEcheance(copie: CopieLigne): string | null {
  const parts: string[] = [];
  if (!estUnite(copie.quantite)) {
    parts.push(`${quantiteFr(copie.quantite)} × ${formatMontantFacture(copie.prixUnitaireHt)} HT par ${copie.periodePrix === 'AN' ? 'an' : 'mois'}`);
  }
  if (centimesDe(copie.remiseHt) > 0n) {
    parts.push(`Prix de base ${formatMontantFacture(copie.montantBaseHt)} HT`, `Remise pour paiement d’avance ${formatMontantFacture(copie.remiseHt)} HT`, `Prix net ${formatMontantFacture(copie.montantHt)} HT`);
  }
  return parts.length ? parts.join(' · ') : null;
}

// Prix annuel d'une ligne à prix annuel : arrondi(quantité × prix unitaire), en centimes (règle de l'échéancier, qui lit de
// même les décimaux de la base en texte).
export const prixAnnuelCentimes = (quantite: unknown, prixUnitaireHt: unknown): bigint =>
  centimesProrataLigne(texteDecimal(quantite, 3), texteDecimal(prixUnitaireHt, 2), 1n, 1n);

// Texte de la mention de régularisation (paramètre Parametres.mentionRegularisation). Valeur par défaut : texte (a') de
// l'avis de l'expert-comptable sur #821, retenu par Nelson le 13-12-2026 (K-1b Q2, « Q2: a' » ; lot « contrats récurrents,
// suites », CR-S1), à la place de (c), livré sans réponse. Seul repère admis : {prix annuel}, une fois au plus, remplacé par le prix annuel
// figé de la ligne ; un texte sans repère s'imprime tel quel.
export const REPERE_PRIX_ANNUEL = '{prix annuel}';
export const MENTION_REGULARISATION_PAR_DEFAUT = 'Régularisation de fin d’année : cette échéance porte l’écart d’arrondi entre le prix annuel de {prix annuel} HT et les autres échéances de l’année.';
export const REFUS_MENTION_REGULARISATION_LONGUEUR = 'Le texte de la mention de régularisation doit contenir de 1 à 300 caractères, sans caractère de contrôle.';
export const REFUS_MENTION_REGULARISATION_REPERE = 'Le texte de la mention de régularisation n’admet que le repère {prix annuel}, une fois au plus.';
// Même règle que les textes libres du registre (`texteSansControle`, metier.ts, non importé ici pour garder ce module sans
// base) : espaces de bord retirés, longueur en caractères, ni caractère de contrôle ni de mise en forme invisible.
export function lireMentionRegularisation(valeur: unknown): { texte: string } | { refus: string } {
  const texte = typeof valeur === 'string' ? valeur.trim() : '';
  const longueur = [...texte].length;
  if (longueur < 1 || longueur > 300 || /[\p{Cc}\p{Cf}]/u.test(texte)) return { refus: REFUS_MENTION_REGULARISATION_LONGUEUR };
  if (/[{}]/.test(texte.replace(REPERE_PRIX_ANNUEL, ''))) return { refus: REFUS_MENTION_REGULARISATION_REPERE };
  return { texte };
}
export function mentionRegularisationImprimee(texte: string, prixAnnuelHt: unknown): string {
  return texte.replace(REPERE_PRIX_ANNUEL, () => formatMontantFacture(prixAnnuelHt));
}

// Statut d'une période de l'échéancier : celui de sa facture non annulée, s'il y en a une ; sinon « Annulée, à
// refacturer » si une facture de la période a été annulée par son avoir total ; sinon « À facturer » dès sa date de
// facturation prévue, « À venir » avant.
export function statutFacturationPeriode(
  periode: { dateFacturationPrevue: string }, factureNonAnnulee: { statut: string } | null, annuleeExiste: boolean, aujourdhui: string,
): StatutFacturation {
  if (factureNonAnnulee) return factureNonAnnulee.statut === 'BROUILLON' ? 'BROUILLON' : 'FACTUREE';
  if (annuleeExiste) return 'ANNULEE_A_REFACTURER';
  return periode.dateFacturationPrevue <= aujourdhui ? 'A_FACTURER' : 'A_VENIR';
}
