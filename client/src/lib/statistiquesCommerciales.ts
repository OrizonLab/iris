import { jourFrancais } from './dateFormatting';

// Statistiques des commerciaux (lot (i), sous-lot I-3c-2 ; GET /api/stats/commerciaux et /api/stats/global, côté serveur
// statistiques/commerciaux.ts) : CA et marge des affaires dont le fait générateur tombe dans les mois de commission de la
// période (réponse de Nelson du 29-12-2026, « Ceux des affaires du mois »), lus à la date de lecture ; commission = somme des
// montants dus de ces mois. Textes soumis à l'avis de l'expert-comptable.

export type PeriodeStatistiques = 'month' | 'quarter' | 'year';
export type MoisStatistiques = { mois: string; premierJour: string; dernierJour: string; statut: 'ARRETE' | 'REPUTE_ARRETE' | 'OUVERT' };
export type AffairePeriode = {
  chantierId: string; chantier: string; client: string; baremeReduit: boolean; faitGenerateur: string; jourFaitGenerateur: string;
  chiffreAffaires: number; marge: number | null;
};
export type LigneStatistiques = {
  id: string; name: string; email: string | null; actif: boolean;
  nbAffaires: number; caTotal: number; margeTotal: number | null; commissionTotal: number; affaires: AffairePeriode[];
};
export type StatistiquesCommerciaux = {
  period: PeriodeStatistiques; mois: string; periodStart: string; periodEnd: string; moisDeCommission: MoisStatistiques[];
  indicatif: boolean; mention: string | null; avertissements: string[]; margeVisible: boolean; libelleBaremeReduit?: string;
  commerciaux: LigneStatistiques[];
};
export type PeriodeCommerciale = Pick<StatistiquesCommerciaux, 'period' | 'mois' | 'periodStart' | 'periodEnd' | 'moisDeCommission' | 'indicatif' | 'avertissements'>;

export const TEXTE_CA_MARGE_LECTURE = 'CA et marge des affaires dont le fait générateur tombe dans la période, à la date de lecture.';
export const TEXTE_COMMISSION_PERIODE = 'Somme des montants dus (bruts) des mois de commission de la période, commissions sur affaires et sur contrats, primes, compléments des affaires tardives et régularisations compris ; un complément compte au mois où il est dû, et non au mois de son affaire.';
export const TEXTE_PERIODE_INDICATIVE = 'Indicatif : la période compte un mois qui n’est pas encore arrêté.';
export const TEXTE_MOIS_REPUTE_ARRETE = 'Un mois antérieur au premier arrêté n’a pas de relevé : il compte pour 0,00 € dans la commission ; ses affaires restent dans le CA et la marge, et la commission d’une affaire tardive figure dans un complément du premier mois ouvert.';
export const TEXTE_AUCUNE_AFFAIRE = 'Aucune affaire sur la période.';
export const TEXTE_PARTS_ADMINISTRATION = 'Les parts de chaque affaire sont dans le relevé de l’écran « Commissions ».';
export const TEXTE_PARTS_COMMERCIAL = 'Les parts de chaque affaire sont dans « Mes commissions », plus haut.';

// Libellé de la période (choix par défaut 1 du cadrage d'I-3c-2, version 1) : MM-AAAA, T1 AAAA ou AAAA, d'après la clé du mois
// de commission de référence, puis les bornes du premier et du dernier mois de commission.
export function libellePeriode(period: PeriodeStatistiques, cle: string): string {
  const annee = cle.slice(0, 4);
  if (period === 'year') return annee;
  if (period === 'quarter') return `T${Math.ceil(Number(cle.slice(5, 7)) / 3)} ${annee}`;
  return `${cle.slice(5, 7)}-${annee}`;
}
export function bornesPeriode(periodStart: string, periodEnd: string): string {
  return `du ${jourFrancais(periodStart)} au ${jourFrancais(periodEnd)}`;
}
export const comptePeriodeReputee = (mois: MoisStatistiques[]): boolean => mois.some((m) => m.statut === 'REPUTE_ARRETE');
