// En-tête de la facture, côté écrans (lot FE-2c-2 ; cadrage FE-2c-2 v2 du 13-12-2026) : catégorie d'opération (BT-23),
// référence du bon de commande (BT-13), période couverte et date de la prestation d'une pièce. Fonctions pures, sans appel
// au serveur ; le serveur (server/src/domaines/factures/enTete.ts et routesBrouillon.ts) reste juge de tout, et ses messages
// s'affichent tels quels.
// - Catégorie : réponse de Nelson du 13-12-2026, « Qf-3:A » ; option A du message de questions : « la déduction devient une
//   simple proposition, et l'on peut choisir B, S ou M sur tout brouillon ». La proposition est calculée ici par la règle du
//   serveur (categorieDeduite) ; elle n'est toujours ni stockée ni renvoyée par l'API (MC-13 ; MC-24, choix par défaut, à
//   confirmer). Avis de l'expert-comptable sur #876, RF-1a : « FE-2c-2 doit montrer, avant toute émission à l'écran, la
//   proposition, le choix et un choix devenu contraire aux lignes » (MC-25 et MC-29, choix d'affichage par défaut, à
//   confirmer). Lignes mêlées (ou aucune ligne) sans choix : « à choisir », et l'émission est refusée, pour tout client (lot
//   RI-2/C, réponse de Nelson du 15-12-2026, « Refus toujours actif » ; l'émission sans catégorie, admise jusque-là, prend fin).
// - Dates : mêmes contrôles et mêmes messages que le serveur, avant l'envoi (format et date inexistante, bornes par paire,
//   période inversée, date hors période) ; brouillon d'échéance : les dates restent dans « Mentions de l’échéance » (MC-26).
import { planningDayToIso } from './contractPlanningDate';
import { jourDe } from './contratsRecurrents';
import { REFUS_DATES_MENTIONS, REFUS_PERIODE_INVERSEE, refusPrestationHorsPeriode } from './factureEcheance';
import { ABSENTE } from './lignesEtTva';

// --- Catégorie d'opération ---
// Codes et libellés du serveur (enTete.ts, CATEGORIES_OPERATION et LIBELLES_CATEGORIE ; MC-1) : l'écran n'affiche jamais le code.
export const CATEGORIES_OPERATION = ['B', 'S', 'M'] as const;
export type CategorieOperation = typeof CATEGORIES_OPERATION[number];
export const LIBELLES_CATEGORIE: Readonly<Record<CategorieOperation, string>> = {
  B: 'Livraison de biens',
  S: 'Prestation de services',
  M: 'Livraison de biens et prestation de services',
};
export const estCategorie = (code: unknown): code is CategorieOperation => typeof code === 'string' && (CATEGORIES_OPERATION as readonly string[]).includes(code);
// Copie de categorieDeduite (enTete.ts) : toutes les lignes PRESTATION → S, toutes ARTICLE → B, sinon (lignes mêlées, aucune
// ligne) aucune proposition.
export function categorieDeduite(natures: readonly string[]): 'B' | 'S' | null {
  if (!natures.length) return null;
  if (natures.every((nature) => nature === 'PRESTATION')) return 'S';
  if (natures.every((nature) => nature === 'ARTICLE')) return 'B';
  return null;
}
// Libellé d'une catégorie enregistrée ; « Non renseignée » sans valeur ; un code inconnu reste affiché tel quel, pour ne rien
// masquer (comme libellesFacture.ts).
export function libelleCategorieOperation(code: string | null | undefined): string {
  if (!code) return ABSENTE;
  return estCategorie(code) ? LIBELLES_CATEGORIE[code] : code;
}

export type EtatCategorie = {
  proposition: 'B' | 'S' | null;
  choix: CategorieOperation | null;
  // Ce que l'émission retiendra : le choix, sinon la proposition (categorieALEmission, enTete.ts) ; sans l'un ni l'autre,
  // l'émission est refusée (lot RI-2/C).
  retenue: CategorieOperation | null;
  // Choix fait et différent d'une proposition (RF-1a : « un choix devenu contraire aux lignes »).
  ecart: boolean;
  // Lignes mêlées (ou aucune ligne) sans choix : l'émission sera refusée, pour tout client (lot RI-2/C, réponse de Nelson du
  // 15-12-2026, « Refus toujours actif » ; l'émission sans catégorie, admise jusque-là, prend fin).
  aChoisir: boolean;
};
export function etatCategorie(natures: readonly string[], choix: string | null | undefined): EtatCategorie {
  const proposition = categorieDeduite(natures);
  const choixValide = estCategorie(choix) ? choix : null;
  return {
    proposition,
    choix: choixValide,
    retenue: choixValide ?? proposition,
    ecart: choixValide !== null && proposition !== null && choixValide !== proposition,
    aChoisir: choixValide === null && proposition === null,
  };
}
export const naturesDesLignes = (lignes: readonly { nature?: string | null }[]) => lignes.map((ligne) => ligne.nature ?? '');

export const RAPPEL_ECART = 'La catégorie choisie s’écarte de la proposition d’après les lignes : elle sera retenue à l’émission.';
// Affiché d'après la catégorie enregistrée sur le brouillon, et non la saisie en cours (N6 du contrôle du cadrage de RI-2/C).
export const RAPPEL_A_CHOISIR = 'À choisir : l’émission sera refusée tant qu’aucune catégorie d’opération n’est enregistrée sur ce brouillon.';
// Aide de la catégorie : imprimée sur la facture et recopiée sur ses avoirs depuis le lot « PDF des factures et des avoirs »
// (exception à Q12 A décidée par Nelson le 15-12-2026, « Oui aux deux »). Texte : choix d'affichage par défaut, à confirmer.
export const AIDE_CATEGORIE = 'La catégorie d’opération ne change aucun montant ; elle est imprimée sur la facture et sur ses avoirs.';
export const OPTION_PROPOSITION = 'Proposition d’après les lignes';
// Catégories offertes par le panneau : toutes, ou la seule catégorie imposée (lot K-6c ; le serveur refuse les autres).
export const categoriesOffertes = (imposee: string | null | undefined): CategorieOperation[] =>
  CATEGORIES_OPERATION.filter((code) => !imposee || code === imposee);
export const SUFFIXE_ECART = ' — s’écarte de la proposition d’après les lignes';
// Libellé de la proposition dans le panneau.
export function libelleProposition(proposition: 'B' | 'S' | null): string {
  return proposition ? LIBELLES_CATEGORIE[proposition] : 'Aucune : les lignes mêlent prestations et articles';
}
// Ligne d'un brouillon de facture dans la liste (MC-29) : visible avant « Émettre », sans ouvrir le panneau. Catégorie imposée
// (lot K-6c, `categorieImposee` du serveur : facture d'une location de matériel en propre) : ni proposition ni choix.
export function ligneCategorieListe(natures: readonly string[], choix: string | null | undefined, imposee: string | null = null): string {
  if (imposee && estCategorie(imposee)) return `Catégorie d’opération : ${LIBELLES_CATEGORIE[imposee]} (imposée : location de matériel en propre)`;
  const etat = etatCategorie(natures, choix);
  if (etat.choix) return `Catégorie d’opération : ${LIBELLES_CATEGORIE[etat.choix]} (choix)${etat.ecart ? SUFFIXE_ECART : ''}`;
  if (etat.proposition) return `Catégorie d’opération : ${LIBELLES_CATEGORIE[etat.proposition]} (proposition)`;
  return 'Catégorie d’opération : à choisir';
}

// --- Saisie du brouillon (PATCH /api/factures/:id/brouillon) ---
// Message du serveur (routesBrouillon.ts, REFUS_PERIODE_PAIRE) ; les autres viennent de factureEcheance.ts.
export const REFUS_PERIODE_PAIRE = 'La période couverte se donne par ses deux bornes, début et fin, ou pas du tout.';
export const AIDE_DATE_PRESTATION = 'Pour des travaux sur plusieurs jours, la date de la dernière intervention. Obligatoire pour émettre la facture d’un client particulier.';
export const RENVOI_MENTIONS_ECHEANCE = 'La période couverte et la date de la prestation de cette facture d’échéance se modifient dans « Mentions de l’échéance ».';
// Facture de l'engagement restant (K-3a-3b) : ces deux mentions suivent la résiliation (le serveur refuse de les changer).
export const RENVOI_MENTIONS_ENGAGEMENT_RESTANT = 'La période couverte et la date de la prestation de cette facture suivent la résiliation et ne se modifient pas ; sa date et son échéance de paiement se modifient dans « Mentions de l’engagement restant ».';

export const CHAMPS_DATES_EN_TETE = ['periodeDebut', 'periodeFin', 'datePrestation'] as const;
export type ChampDateEnTete = typeof CHAMPS_DATES_EN_TETE[number];
export type SaisieEnTete = Record<ChampDateEnTete, string> & { referenceAchat: string; categorieOperation: '' | CategorieOperation };
export type PieceEnTete = {
  periodeDebut?: string | null; periodeFin?: string | null; datePrestation?: string | null;
  referenceAchat?: string | null; categorieOperation?: string | null;
};
// Valeurs de la pièce, dates en JJ-MM-AAAA (jourDe : sans passer par Date), chaîne vide pour une valeur absente.
export function saisieDeLaPiece(piece: PieceEnTete): SaisieEnTete {
  return {
    periodeDebut: jourDe(piece.periodeDebut), periodeFin: jourDe(piece.periodeFin), datePrestation: jourDe(piece.datePrestation),
    referenceAchat: piece.referenceAchat ?? '',
    categorieOperation: estCategorie(piece.categorieOperation) ? piece.categorieOperation : '',
  };
}

// Premier refus, ou null, dans l'ordre du serveur : format, bornes par paire, période inversée, date hors période. Un champ
// vide efface la date. Brouillon d'échéance : aucune date contrôlée (elles ne partent pas d'ici, MC-26).
export function controleEnTete(saisie: SaisieEnTete, echeance: boolean): string | null {
  if (echeance) return null;
  const texte = Object.fromEntries(CHAMPS_DATES_EN_TETE.map((champ) => [champ, saisie[champ].trim()])) as Record<ChampDateEnTete, string>;
  const iso = Object.fromEntries(CHAMPS_DATES_EN_TETE.map((champ) => [champ, texte[champ] ? planningDayToIso(texte[champ]) : null])) as Record<ChampDateEnTete, string | null>;
  if (CHAMPS_DATES_EN_TETE.some((champ) => texte[champ] && !iso[champ])) return REFUS_DATES_MENTIONS;
  if ((iso.periodeDebut === null) !== (iso.periodeFin === null)) return REFUS_PERIODE_PAIRE;
  if (iso.periodeDebut !== null && iso.periodeFin !== null) {
    if (iso.periodeDebut > iso.periodeFin) return REFUS_PERIODE_INVERSEE;
    if (iso.datePrestation !== null && (iso.datePrestation < iso.periodeDebut || iso.datePrestation > iso.periodeFin)) {
      return refusPrestationHorsPeriode(texte.periodeDebut, texte.periodeFin);
    }
  }
  return null;
}

// Seuls les champs changés : dates telles que saisies (JJ-MM-AAAA, admis par le serveur), référence rognée, vide → null ;
// catégorie « Proposition d’après les lignes » → null. Brouillon d'échéance : catégorie et référence seulement. Rien de
// changé : un objet vide.
export function champsEnTeteModifies(initiales: SaisieEnTete, saisie: SaisieEnTete, echeance: boolean): Record<string, string | null> {
  const corps: Record<string, string | null> = {};
  if (!echeance) {
    for (const champ of CHAMPS_DATES_EN_TETE) {
      const valeur = saisie[champ].trim();
      if (valeur !== initiales[champ]) corps[champ] = valeur || null;
    }
  }
  const reference = saisie.referenceAchat.trim();
  if (reference !== initiales.referenceAchat) corps.referenceAchat = reference || null;
  if (saisie.categorieOperation !== initiales.categorieOperation) corps.categorieOperation = saisie.categorieOperation || null;
  return corps;
}

// Lecture seule d'une pièce émise, réglée ou annulée, ou d'un avoir : catégorie retenue à l'émission, référence, période et date.
export function lectureEnTete(piece: PieceEnTete): { libelle: string; valeur: string }[] {
  const periode = piece.periodeDebut && piece.periodeFin ? `du ${jourDe(piece.periodeDebut)} au ${jourDe(piece.periodeFin)}` : ABSENTE;
  return [
    { libelle: 'Catégorie d’opération', valeur: libelleCategorieOperation(piece.categorieOperation) },
    { libelle: 'Référence du bon de commande', valeur: piece.referenceAchat || ABSENTE },
    { libelle: 'Période couverte', valeur: periode },
    { libelle: 'Date de la prestation', valeur: piece.datePrestation ? jourDe(piece.datePrestation) : ABSENTE },
  ];
}
