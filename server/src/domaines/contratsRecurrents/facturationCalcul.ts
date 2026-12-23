import { entierDecimal, centimesProrataLigne } from '../../commun/montants';
import { ajouterJoursCivils } from '../../commun/dates';
import { formatMontantFacture } from '../factures/metier';
import type { LigneEcheance, PeriodeEcheancier } from './echeancier';
import { texteDecimal } from './remise';

// Facture d'une échéance d'un contrat récurrent (lot (k), sous-lot K-1b-1) : fonctions pures, sans base, que
// facturation.ts applique aux données lues sous verrou. Montants comparés en centimes entiers (BigInt), jamais en
// nombres à virgule (N7 du contrôle de cohérence de la v4) ; dates seules au format AAAA-MM-JJ, écrites JJ-MM-AAAA dans
// les messages et sur la facture.

// Statut de facturation d'une échéance de l'échéancier (choix d'affichage 9, à confirmer) : « À venir », « À facturer »,
// « Brouillon », « Facturée », « Annulée, à refacturer » (après l'avoir total de sa facture) ; depuis le lot CR-S3 (K-1b
// Q3 A), « Complément à facturer » et « Complément à venir » pour une période en partie facturée (choix C5, à confirmer).
export type StatutFacturation = 'A_VENIR' | 'A_FACTURER' | 'BROUILLON' | 'FACTUREE' | 'ANNULEE_A_REFACTURER' | 'COMPLEMENT_A_FACTURER' | 'COMPLEMENT_A_VENIR';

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
// Résiliation notée (lot K-3a-2a, B2 du contrôle du cadrage) : une échéance qui couvre un jour après la date d'effet
// (`finResiliation`) n'est pas un écart ; elle est listée à part (facturée au-delà de la date d'effet) jusqu'à l'avoir total de
// sa facture ou l'abandon de son brouillon. Les autres échéances restent comparées.
export function ecartConcordance(periodes: PeriodeEcheancier[], figees: EcheanceFigee[], finResiliation: string | null = null): EcartConcordance | null {
  const parPeriode = new Map(periodes.map((p) => [p.debut, new Map(p.lignes.map((l) => [l.ligneId, l]))]));
  const triees = [...figees].sort((a, b) => (a.periodeDebut === b.periodeDebut ? a.designation.localeCompare(b.designation, 'fr') : a.periodeDebut < b.periodeDebut ? -1 : 1));
  for (const figee of triees) {
    if (finResiliation !== null && figee.fin > finResiliation) continue;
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

// Échéance facturée au-delà de la date d'effet d'une résiliation notée (lot K-3a-2a) : texte de l'échéancier et du refus de
// l'émission de son brouillon (choix par défaut, à confirmer). Depuis K-3a-2b, la part après la date d'effet d'une facture
// émise ou réglée se crédite par l'avoir de résiliation, à partir de la date d'effet ; un brouillon s'abandonne.
export const factureeAuDelaResiliation = (finResiliation: string) => `facturée au-delà de la date d’effet de la résiliation (${jourFr(finResiliation)}). À partir de cette date, créditez la part qui la suit (« Créditer la part après la date d’effet ») ; un brouillon s’abandonne, puis la période raccourcie se facture.`;
// Facturation jusqu'au terme (lot K-3a-3a) : la période facturée au-delà du terme de l'engagement, seule part à créditer.
export const factureeAuDelaTerme = (terme: string) => `facturée au-delà du terme de l’engagement (${jourFr(terme)}), facturé jusqu’au terme. À partir de la date d’effet, créditez la part qui le suit (« Créditer la part après la date d’effet »).`;
export const refusEmissionAuDelaResiliation = (finResiliation: string) => `Ce brouillon couvre des jours après la date d’effet de la résiliation (${jourFr(finResiliation)}) : la facture n’est pas émise. Abandonnez ce brouillon, puis créez la facture de la période raccourcie.`;

// Message du refus de concordance (409), sans numéro de facture : à la création, aucune facture n'est créée ; à
// l'émission, le brouillon reste brouillon.
export function messageEcartConcordance(ecart: EcartConcordance, moment: 'creation' | 'emission' | 'lecture'): string {
  const suite = moment === 'creation' ? 'aucune facture n’est créée' : moment === 'emission' ? 'la facture n’est pas émise' : 'aucune facture ne peut être créée ni émise';
  return `Les montants déjà facturés de ce contrat ne concordent plus avec son échéancier (ligne « ${ecart.designation} », période commençant le ${jourFr(ecart.periodeDebut)}) : ${suite}. Signalez-le à l’administration.`;
}

// Borne de l'ajout d'une ligne (K-1b Q3, réponse A de Nelson du 13-12-2026, « Q3: A » ; lot CR-S3, choix C4, lecture
// restrictive à confirmer) : le premier jour de la dernière période qui porte une échéance facturée non annulée ; null
// sans échéance facturée. Une ligne nouvelle commence au plus tôt ce jour-là ; sa part de cette période se facture par une
// facture complémentaire. Remplace l'option C (lendemain de la fin du bloc civil de cette période).
export function premierJourDernierePeriodeFacturee(periodesFacturees: string[]): string | null {
  return maxJour(periodesFacturees);
}

// Date au plus tôt d'une facture complémentaire (K-1b Q3 A : « datée au plus tôt du 10-04 » ; choix C2, à confirmer) : le
// plus tardif de la date de facturation prévue de la période et du premier jour facturé de ses lignes.
export function dateAuPlusTotComplement(dateFacturationPrevue: string, debutsDesLignes: string[]): string {
  const premier = debutsDesLignes.reduce<string | null>((min, j) => (min === null || j < min ? j : min), null);
  return premier !== null && premier > dateFacturationPrevue ? premier : dateFacturationPrevue;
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
  return `${ligne.designation}${texteQuantiteLigne(ligne)} du ${jourFr(debut)} au ${jourFr(fin)}`;
}
// « (quantité unité) » si la quantité diffère de 1, sinon rien (désignation de la facture d'échéance et de la facture de
// l'engagement restant, lot K-3a-3a).
export function texteQuantiteLigne(ligne: { quantite: unknown; unite: string | null }): string {
  return estUnite(ligne.quantite) ? '' : ` (${[quantiteFr(ligne.quantite), ligne.unite].filter(Boolean).join(' ')})`;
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

// Statut d'une période de l'échéancier sans facture vivante, ou dont toutes les lignes sont figées : celui de ses factures
// vivantes (« Brouillon » si l'une est un brouillon, sinon « Facturée »), s'il y en a ; sinon « Annulée, à refacturer » si
// une facture de la période a été annulée par son avoir total ; sinon « À facturer » dès sa date de facturation prévue,
// « À venir » avant.
export function statutFacturationPeriode(
  periode: { dateFacturationPrevue: string }, factureNonAnnulee: { statut: string } | null, annuleeExiste: boolean, aujourdhui: string,
): StatutFacturation {
  if (factureNonAnnulee) return factureNonAnnulee.statut === 'BROUILLON' ? 'BROUILLON' : 'FACTUREE';
  if (annuleeExiste) return 'ANNULEE_A_REFACTURER';
  return periode.dateFacturationPrevue <= aujourdhui ? 'A_FACTURER' : 'A_VENIR';
}

// Facturation d'une période selon la règle « une ligne et une période, une seule facture » (K-1b Q3 A, lot CR-S3 ; B4 du
// contrôle du cadrage). Factures vivantes : non annulées ni abandonnées, avec les lignes du contrat qu'elles portent ;
// lignes annulées : celles qu'une facture annulée de la période portait. Rend le statut de la période, celui de chaque
// ligne de l'échéancier calculé, les lignes encore sans facture et, pour une période en partie facturée, la date au plus
// tôt de sa facture complémentaire.
// - Ligne figée (portée par une facture vivante) : « Brouillon » ou « Facturée » selon cette facture.
// - Ligne non figée : « Annulée, à refacturer » si une facture annulée la portait ; sinon « À facturer » ou « À venir »
//   selon sa date au plus tôt (date prévue de la période sans facture vivante, sinon le plus tardif de cette date et de son
//   premier jour facturé).
// - Période sans facture vivante : statutFacturationPeriode ; toutes lignes figées : « Brouillon » si une facture vivante
//   est un brouillon, sinon « Facturée » ; en partie facturée : « Complément à facturer » dès la date au plus tôt de sa
//   facture complémentaire, « Complément à venir » avant.
export type FactureVivantePeriode = { statut: string; lignes: readonly string[] };
export function facturationDePeriode(
  periode: { dateFacturationPrevue: string; lignes: readonly { ligneId: string; debut: string }[] },
  vivantes: readonly FactureVivantePeriode[], lignesAnnulees: ReadonlySet<string>, annuleeExiste: boolean, aujourdhui: string,
): { statut: StatutFacturation; parLigne: Map<string, StatutFacturation>; nonFigees: string[]; dateAuPlusTot: string | null } {
  const statutDeFacture = (statut: string): StatutFacturation => (statut === 'BROUILLON' ? 'BROUILLON' : 'FACTUREE');
  const figees = new Map<string, StatutFacturation>();
  for (const facture of vivantes) for (const ligne of facture.lignes) figees.set(ligne, statutDeFacture(facture.statut));
  const prevue = periode.dateFacturationPrevue;
  const parLigne = new Map<string, StatutFacturation>(figees);
  const nonFigees = periode.lignes.filter((l) => !figees.has(l.ligneId));
  for (const ligne of nonFigees) {
    const auPlusTot = vivantes.length ? dateAuPlusTotComplement(prevue, [ligne.debut]) : prevue;
    parLigne.set(ligne.ligneId, lignesAnnulees.has(ligne.ligneId) ? 'ANNULEE_A_REFACTURER' : auPlusTot <= aujourdhui ? 'A_FACTURER' : 'A_VENIR');
  }
  if (!vivantes.length) return { statut: statutFacturationPeriode(periode, null, annuleeExiste, aujourdhui), parLigne, nonFigees: nonFigees.map((l) => l.ligneId), dateAuPlusTot: null };
  if (!nonFigees.length) {
    return { statut: vivantes.some((f) => f.statut === 'BROUILLON') ? 'BROUILLON' : 'FACTUREE', parLigne, nonFigees: [], dateAuPlusTot: null };
  }
  const dateAuPlusTot = dateAuPlusTotComplement(prevue, nonFigees.map((l) => l.debut));
  return { statut: dateAuPlusTot <= aujourdhui ? 'COMPLEMENT_A_FACTURER' : 'COMPLEMENT_A_VENIR', parLigne, nonFigees: nonFigees.map((l) => l.ligneId), dateAuPlusTot };
}
