import { dateSeuleEnJourCivil } from '../../commun/dates';
import type { FaitGenerateur } from './affaires';
import { bornesMois, moisDecale, moisDuJour } from './moisCommission';

// ---------------------------------------------------------------------------
// Mois arrêtés (lot (i), sous-lot I-2b-1 ; cadrage d'I-2b, version 3, #1080, commentaire 8145394636). Fonctions pures sur la
// liste des arrêtés, lue en base par lireArretes (arreteRoutes.ts).
// - Ordre (§ 2.2) : les arrêtés se suivent, mois après mois, depuis le premier ; un mois antérieur au premier arrêté est réputé
//   arrêté, sans relevé (choix par défaut, à confirmer, le plus restrictif) ; un arrêté ne s'annule jamais (Q-I-4).
// - Transitions (§ 2.8 ; règle 2 ; Q-I-19, « Mois ajusté, objectifs entiers » ; R-I2-6) : une affaire est rattachée aux mois
//   arrêtés par leurs dates figées, et non par la coupure actuelle ; le premier mois ouvert, celui qui suit le dernier arrêté,
//   va du lendemain du dernier jour arrêté au jour de coupure actuel de sa clé (lecture retenue, à corriger par Nelson si
//   besoin : quand la clé du jour est déjà arrêtée, les jours restants vont à la clé suivante).
// - Affaire tardive (§ 3) : affaire jamais figée dont le fait générateur, inchangé, tombe au plus tard le dernier jour arrêté ;
//   elle est payée au premier mois ouvert par le complément de son mois d'origine (I-2b-2b, complements.ts). « Inchangé » :
//   le fait générateur figé par l'arrêté qui couvre son jour (le premier arrêté, pour un jour antérieur) est le réglage actuel ;
//   sinon l'affaire compte au premier mois ouvert, sans complément (règle 2).
// ---------------------------------------------------------------------------

export type ArreteResume = { mois: string; premierJour: string; dernierJour: string; faitGenerateur: FaitGenerateur; jourCoupure: number | null };
export type StatutMois = 'ARRETE' | 'REPUTE_ARRETE' | 'OUVERT';
export const TARDIVE = 'TARDIVE' as const;
// Verrou des arrêtés : exclusif pour un arrêté, partagé pour une prime de suivi ou une date de fin du contrat, qui lisent le
// dernier mois arrêté (§ 2.9) ; un arrêté et ces écritures ne se croisent pas.
export const VERROU_ARRETES = 'commissions-arretes';

// Méthode de répartition figée sur chaque arrêté (R-I2b-4, R-1100-1 de l'avis de l'expert-comptable sur #1100).
export const METHODE_REPARTITION = 'Prorata des affaires positives, réponse de Nelson du 28-12-2026 à R-1096-1';
// Intitulé d'un relevé arrêté (règle 9 du corps de #1080).
export const INTITULE_RELEVE = 'Relevé de commissions : état préparatoire à la paie, ne vaut pas bulletin de paie';
export const MENTION_REPUTE_ARRETE = 'Mois antérieur au premier arrêté des commissions : réputé arrêté, sans relevé. Les affaires dont le fait générateur y tombe sont reprises au premier mois ouvert, dans un complément calculé pour ce mois.';

export function resumeArrete(a: { mois: string; premierJour: Date; dernierJour: Date; faitGenerateur: string; jourCoupure: number | null }): ArreteResume {
  return {
    mois: a.mois, premierJour: dateSeuleEnJourCivil(a.premierJour), dernierJour: dateSeuleEnJourCivil(a.dernierJour), faitGenerateur: a.faitGenerateur as FaitGenerateur,
    jourCoupure: a.jourCoupure,
  };
}

// Lendemain d'un jour AAAA-MM-JJ.
export function lendemain(jour: string): string {
  const d = new Date(`${jour}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const dernier = (arretes: readonly ArreteResume[]) => arretes.length ? arretes[arretes.length - 1] : null;

// Clé du premier mois ouvert : celle qui suit le dernier arrêté, ou null sans arrêté.
export function moisOuvert(arretes: readonly ArreteResume[]): string | null {
  const d = dernier(arretes);
  return d ? moisDecale(d.mois, 1) : null;
}

export function statutMois(cle: string, arretes: readonly ArreteResume[]): StatutMois {
  if (!arretes.length) return 'OUVERT';
  if (cle < arretes[0].mois) return 'REPUTE_ARRETE';
  return cle <= dernier(arretes)!.mois ? 'ARRETE' : 'OUVERT';
}

// Bornes d'un mois non arrêté : celles de sa clé, sauf le premier mois ouvert, qui commence le lendemain du dernier jour arrêté.
export function bornesMoisOuvert(cle: string, jourCoupure: number | null, arretes: readonly ArreteResume[]): { premierJour: string; dernierJour: string } {
  const bornes = bornesMois(cle, jourCoupure);
  const d = dernier(arretes);
  return d && cle === moisDecale(d.mois, 1) ? { premierJour: lendemain(d.dernierJour), dernierJour: bornes.dernierJour } : bornes;
}

// Mois d'une affaire jamais figée, d'après le jour de son fait générateur : clé d'un mois non arrêté, ou TARDIVE.
export function moisDeLAffaire(jour: string, faitGenerateur: FaitGenerateur, jourCoupure: number | null, arretes: readonly ArreteResume[]): string | typeof TARDIVE {
  const d = dernier(arretes);
  if (!d) return moisDuJour(jour, jourCoupure);
  const ouvert = moisDecale(d.mois, 1);
  if (jour <= d.dernierJour) {
    const couvrant = arretes.find((a) => a.premierJour <= jour && jour <= a.dernierJour) ?? arretes[0];
    return couvrant.faitGenerateur === faitGenerateur ? TARDIVE : ouvert;
  }
  return jour <= bornesMois(ouvert, jourCoupure).dernierJour ? ouvert : moisDuJour(jour, jourCoupure);
}

// Mois d'origine d'une affaire tardive (I-2b-2b) : le mois arrêté dont les bornes figées couvrent son jour ; avant le premier
// arrêté, le mois réputé arrêté de ce jour selon la coupure figée du premier arrêté, et non la coupure actuelle, qu'un changement
// ultérieur déplacerait (R-1102-1 de l'avis de l'expert-comptable sur #1102).
export function moisOrigineTardive(jour: string, arretes: readonly ArreteResume[]): { mois: string; statut: 'ARRETE' | 'REPUTE_ARRETE' } {
  const couvrant = arretes.find((a) => a.premierJour <= jour && jour <= a.dernierJour);
  if (couvrant) return { mois: couvrant.mois, statut: 'ARRETE' };
  const premier = arretes[0];
  const mois = moisDuJour(jour, premier.jourCoupure);
  return { mois: mois < premier.mois ? mois : moisDecale(premier.mois, -1), statut: 'REPUTE_ARRETE' };
}

// Bornes d'un mois réputé arrêté, selon la coupure figée du premier arrêté (R-1102-1).
export function bornesMoisRepute(cle: string, arretes: readonly ArreteResume[]): { premierJour: string; dernierJour: string } {
  return bornesMois(cle, arretes[0].jourCoupure);
}

// Dernier jour arrêté, ou null : une date de fin du contrat ou une prime de suivi n'y touche plus (§ 2.9).
export function dernierJourArrete(arretes: readonly ArreteResume[]): string | null {
  return dernier(arretes)?.dernierJour ?? null;
}

export function dernierMoisArrete(arretes: readonly ArreteResume[]): string | null {
  return dernier(arretes)?.mois ?? null;
}

// Mois de transition (R-1102-4 (d) de l'avis de l'expert-comptable sur #1102 ; Q-I-19, « Mois ajusté, objectifs entiers ») :
// bornes, ouvertes ou figées, qui diffèrent de celles de la clé selon le jour de coupure du mois (actuel, ou figé par son
// arrêté) ; c'est le premier mois ouvert après un changement du jour de coupure, puis son relevé figé.
export function moisDeTransition(cle: string, bornes: { premierJour: string; dernierJour: string }, jourCoupure: number | null): boolean {
  const normales = bornesMois(cle, jourCoupure);
  return normales.premierJour !== bornes.premierJour || normales.dernierJour !== bornes.dernierJour;
}
