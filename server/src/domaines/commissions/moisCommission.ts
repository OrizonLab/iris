// ---------------------------------------------------------------------------
// Mois de commission (lot (i), sous-lot I-2a-2 ; cadrage d'I-2a sur #1080, versions 1 et 2). Réponse de Nelson du 27-12-2026 à
// Q-I-3 (« Un seul jour pour la société ») : un jour de coupure J (1 à 28) pour toute la société. Un jour civil J ou avant
// compte dans son mois, un jour après J dans le mois suivant ; sans jour de coupure, le mois civil. Clé « AAAA-MM » : le mois
// civil du dernier jour du mois de commission (M9 du contrôle de cohérence ; même clé que PrimeMensuelleCommercial.periode).
// Fonctions pures, sur des jours AAAA-MM-JJ de la société.
// ---------------------------------------------------------------------------

export const REFUS_MOIS_COMMISSION = 'Mois de commission invalide (attendu « AAAA-MM »).';

const deuxChiffres = (n: number) => String(n).padStart(2, '0');

// Mois « AAAA-MM » valide (année 2000 à 2999, mois 01 à 12), ou null.
export function lireMoisCommission(valeur: unknown): string | null {
  if (typeof valeur !== 'string' || !/^2\d{3}-(0[1-9]|1[0-2])$/.test(valeur)) return null;
  return valeur;
}

// Mois civil suivant ou précédent d'une clé « AAAA-MM ».
export function moisDecale(cle: string, decalage: number): string {
  const [annee, mois] = cle.split('-').map(Number);
  const index = annee * 12 + (mois - 1) + decalage;
  return `${Math.floor(index / 12)}-${deuxChiffres((index % 12) + 1)}`;
}

function dernierJourDuMois(cle: string): number {
  const [annee, mois] = cle.split('-').map(Number);
  return new Date(Date.UTC(annee, mois, 0)).getUTCDate();
}

// Clé du mois de commission d'un jour AAAA-MM-JJ.
export function moisDuJour(jour: string, jourCoupure: number | null): string {
  const cle = jour.slice(0, 7);
  if (jourCoupure === null) return cle;
  return Number(jour.slice(8, 10)) <= jourCoupure ? cle : moisDecale(cle, 1);
}

// Premier et dernier jour (AAAA-MM-JJ) du mois de commission d'une clé. Le premier jour est le lendemain du jour J du mois
// précédent : coupure au 28 et février de 28 jours, c'est le 1er du mois (le « 29 février » n'existe pas).
export function bornesMois(cle: string, jourCoupure: number | null): { premierJour: string; dernierJour: string } {
  if (jourCoupure === null) return { premierJour: `${cle}-01`, dernierJour: `${cle}-${deuxChiffres(dernierJourDuMois(cle))}` };
  const precedent = moisDecale(cle, -1);
  const premierJour = jourCoupure < dernierJourDuMois(precedent) ? `${precedent}-${deuxChiffres(jourCoupure + 1)}` : `${cle}-01`;
  return { premierJour, dernierJour: `${cle}-${deuxChiffres(jourCoupure)}` };
}
