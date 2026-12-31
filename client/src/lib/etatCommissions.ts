// État des commissions acquises à une date (lot (i), sous-lot I-3c-3b ; cadrage d'I-3c-3, version 2, #1080, commentaire
// 8177113281) : forme de la réponse de GET /api/commissions/etat (I-3c-3a, #1125), libellés et textes. Aucun montant ne se
// calcule ici : chaque montant est lu tel que le serveur le rend, au centime. Depuis le sous-lot I-4b-3 (cadrage version 2, #1080,
// commentaire 8239484092) : commissions de contrats et contrats sans montant, textes T30 à T33 de l'avis sur le cadrage d'I-4.
import { formatCompanyDateTime, jourCivilEntrepriseIso, jourFrancais } from './dateFormatting';
import { libelleMois, type MotifSansMontant, type StatutMoisCommission } from './commissions';
import { type DetailBaseContrat, type LigneContrat, type ModeContrat, type MotifContratSansMontant, texteContratSansMontant } from './commissionsContrats';
import type { AlerteRemplacement } from './remplacementContrat';

export type GroupeEtat = 'ARRETE_AU_PLUS_TARD' | 'ARRETE_APRES' | 'NON_ARRETE';
export const GROUPES_ETAT: readonly GroupeEtat[] = ['ARRETE_AU_PLUS_TARD', 'ARRETE_APRES', 'NON_ARRETE'];
export type TotauxEtat = { groupes: Record<GroupeEtat, number>; total: number; dontExerciceAnterieur: number };
export type LigneEtat = {
  commercialId: string; commercial: string; chantierId: string; chantier: string; faitGenerateur: string; jourFaitGenerateur: string;
  mois: string; moisDu: string; statutMois: StatutMoisCommission; tardive: boolean; nature: 'CA' | 'MARGE'; base: number; baseFigeeLe: string | null;
  partMois: number | null; partDate: number | null; motifSansMontant: MotifSansMontant | null;
  exerciceAnterieur: boolean; avantDebutExercice: boolean; apresLaDate: boolean;
};
export type UniteEtat = {
  type: 'MOIS' | 'COMPLEMENT' | 'REGULARISATION' | 'CONTRAT'; commercialId: string; commercial: string; mois: string | null; jour: string | null;
  moisDu: string; groupe: GroupeEtat; arreteLe: string | null; exerciceAnterieur: boolean; aChevalSurLaDate: boolean; aChevalSurDebut: boolean;
  montantMois: number; montantDate: number; annulee: boolean; motif: string | null; regularisationId: string | null; contratId: string | null;
};
// Commissions sur contrats (I-4b-3) : contrat compté, figé à un arrêté ou chiffré au calcul indicatif, et contrat sans montant.
type VersionLue = { id: string; dateEffet: string; plan: { id: string; nom: string } };
type ContratDeLEtat = { contratId: string; libelle: string; type: 'ABONNEMENT' | 'LOCATION'; client: { id: string; nom: string }; jourDebut: string; exerciceAnterieur: boolean };
export type ContratEtat = ContratDeLEtat & {
  commercialId: string; commercial: string; jourSignature: string; jourSignatureFigee: string | null; signatureVidee: boolean;
  version: VersionLue | null; mode: ModeContrat; valeur: number; detail: DetailBaseContrat; commission: number;
  mois: string; moisDu: string; statutMois: StatutMoisCommission; tardif: boolean; fige: boolean; groupe: GroupeEtat; arreteLe: string | null;
  alerteRemplacement?: AlerteRemplacement;
};
export type MotifContratEtat = MotifContratSansMontant | 'COMMERCIAL_A_SAISIR';
export type ContratSansMontantEtat = ContratDeLEtat & {
  commercialId: string | null; commercial: string | null; jourSignature: string | null; version: VersionLue | null;
  motif: MotifContratEtat; levable: boolean; mois: string | null;
};
export type PrimesACheval = {
  commercialId: string; commercial: string; mois: string; figees: boolean; version: { id: string; dateEffet: string } | null;
  objectifCa: number | null; primeObjectifCa: number | null; objectifMarge: number | null; primeObjectifMarge: number | null; objectifMargeSansEffet: boolean;
  caALaDate: number; caDuMois: number; margeALaDate: number; margeDuMois: number; suiviMarque: boolean; primeSuivi: number | null;
};
export type MoisACheval = {
  mois: string; premierJour: string; dernierJour: string; joursDuMois: number; joursEcoules: number; statut: StatutMoisCommission; arreteLe: string | null;
};
export type EtatCommissions = {
  date: string; aujourdhui: string; lectureLe: string; dateParDefaut: string; exercice: { debut: string; cloture: string } | null;
  reglages: { faitGenerateur: string | null; jourCoupure: number | null }; avertissements: string[]; moisACheval: MoisACheval | null;
  lignes: LigneEtat[]; unites: UniteEtat[]; primes: PrimesACheval[]; contrats: ContratEtat[]; contratsSansMontant: ContratSansMontantEtat[];
  totaux: { partMois: TotauxEtat; partDate: TotauxEtat };
  commerciaux: Array<{ commercialId: string; commercial: string; partMois: TotauxEtat; partDate: TotauxEtat }>;
};
// GET /api/commissions/arretes : seuls les champs lus par l'avertissement T15.
export type ArreteLu = { mois: string; dernierJour: string; faitGenerateur: string };

// Textes de l'avis de l'expert-comptable sur le cadrage d'I-3c-3 (§ 5 : T1 à T11, publié en entier sur #1080, commentaire
// 8182735048 ; note de l'avis : commentaire 8177035121) et sur #1125 (T12, T13, T15, publiés en entier sur #1125, commentaire
// 8182740779), repris mot pour mot ; JJ-MM-AAAA et MM-AAAA y sont remplacés par les dates de l'état.
export const texteIntitule = (date: string): string =>
  `État des commissions acquises au ${jourFrancais(date)} : état préparatoire à la clôture des comptes ; il ne vaut ni écriture comptable ni bulletin de paie.`;
export const texteLecture = (lectureLe: string, fuseau: string): string =>
  `Lu le ${jourFrancais(jourCivilEntrepriseIso(fuseau, new Date(lectureLe)))} à ${formatCompanyDateTime(lectureLe, fuseau, { hour: '2-digit', minute: '2-digit' })}. Les montants figés viennent des relevés arrêtés ; les montants indicatifs changent avec les affaires, contrats, avoirs et coûts saisis ensuite.`;
// T3, phrase des charges à payer (BOI-BIC-CHG-40-40-40 § 10, BOI-BIC-PROV-30-20-10 § 1, BOI-BIC-PROV-30-20-10-10 § 1, lus par
// l'expert-comptable) ; elle remplace celle du cadrage d'I-2b, version 3, § 2.7.
export const TEXTE_CHARGES_A_PAYER = 'À la clôture d’un exercice, les commissions acquises et non versées, ainsi que les charges sociales qui s’y rapportent, s’inscrivent en charges à payer, que le mois soit arrêté ou non ; tant que leur montant n’est pas exactement déterminé, l’estimation peut relever d’une provision. Iris ne calcule ni ces charges sociales ni l’incidence éventuelle sur les congés payés : le cabinet de la société en arrête le montant.';
export const AIDE_PART_MOIS = 'Part de l’affaire dans la commission du mois entier : figée si le mois est arrêté, sinon indicative, calculée avec toutes les affaires connues du mois, même postérieures à la date.';
export const AIDE_PART_DATE = 'Part de l’affaire dans une commission calculée sur les seules affaires du mois dont le fait générateur tombe au plus tard à la date. Elle ne diffère de la part du mois que pour un mois à cheval sur la date ; le choix de l’une ou de l’autre pour l’estimation revient au cabinet de la société.';
export const TEXTE_PRIMES_A_CHEVAL = 'Primes d’un mois à cheval sur la date : objectif, chiffre d’affaires atteint à la date et sur le mois, jours du mois écoulés à la date. Leur rattachement à l’exercice relève du cabinet de la société.';
export const texteTardive = (moisOrigine: string, moisDu: string): string =>
  `Affaire tardive : payée par le complément de son mois d’origine (${libelleMois(moisOrigine)}), au mois ${libelleMois(moisDu)}. Sa part est indicative ; le montant dû est le complément, qui peut en différer.`;
export const libelleGroupe = (groupe: GroupeEtat, date: string): string => ({
  ARRETE_AU_PLUS_TARD: `Mois arrêtés au plus tard le ${jourFrancais(date)}`,
  ARRETE_APRES: `Mois arrêtés après le ${jourFrancais(date)} : montant figé`,
  NON_ARRETE: 'Mois non arrêtés : montant indicatif',
})[groupe];
export const texteExerciceAnterieur = (debut: string): string =>
  `Exercice antérieur : commission acquise avant le ${jourFrancais(debut)} et non arrêtée à la date.`;
export const TEXTE_PAIE = 'Iris ne connaît pas la paie : un mois arrêté avant la date peut n’avoir pas encore été versé, et une avance a pu être versée sur un mois non arrêté. Rapprochez cet état des bulletins de paie.';
export const TEXTE_ARRONDI = 'Chaque part est arrondie au centime ; le montant de chaque commercial pour chaque mois est arrondi une seule fois, comme au relevé : la somme des parts affichées peut en différer de quelques centimes.';
export const texteRegularisation = (moisDu: string): string =>
  `Régularisation rattachée à son mois d’origine, ou à défaut à sa date ; due au mois ${libelleMois(moisDu)}.`;
// Veille d'une date civile AAAA-MM-JJ (calcul en UTC, sans fuseau : la date reste civile).
export const veille = (jour: string): string => {
  const d = new Date(`${jour}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
// T12 corrigé par l'avis de l'expert-comptable sur #1127 (R-1127-1) : la première date est le début de l'exercice, la seconde sa
// veille, clôture de l'exercice précédent (les exercices d'Iris se suivent).
export const texteAChevalSurDebut = (debut: string): string =>
  `Mois à cheval sur le début de l’exercice : repris entier, son montant étant une seule créance. Ses affaires antérieures au ${jourFrancais(debut)} relevaient de la clôture précédente, au ${jourFrancais(veille(debut))} : l’état à cette date en donne l’estimation.`;
export const TEXTE_COMPLEMENT_A_CHEVAL = 'Complément dont des affaires suivent la date : son montant n’est pas scindé et compte entier dans les deux estimations ; le cabinet de la société apprécie la part qui revient à l’exercice.';
export const TEXTE_FAIT_GENERATEUR_CHANGE = 'Le fait générateur des commissions a changé depuis cette date : les affaires non figées sont lues selon le réglage actuel, et leur rattachement à la date peut différer de celui qui valait alors. Le cabinet de la société en apprécie l’effet.';
// Marques proposées par l'avis de l'expert-comptable sur #1127 (N2, N3), reprises mot pour mot.
// T31 (avis sur le cadrage d'I-4, § 5) remplace depuis I-4b-3 la marque N2 de l'avis sur #1127.
export const TEXTE_MOIS_A_CHEVAL_DATE = 'Mois à cheval sur la date : seuls ses affaires et ses contrats signés au plus tard à la date ; primes à part.';
export const TEXTE_ORIGINE_A_CHEVAL_DATE = 'Mois d’origine à cheval sur la date : comptée entière.';
export const TEXTE_PRIMES_LUES = 'mois non arrêté, données lues';
// Textes de l'avis de l'expert-comptable sur le cadrage d'I-4 (#1080, commentaire 8185077143, § 5), repris mot pour mot (I-4b-3,
// R-I4-6) : T30 (sous le titre du tableau des contrats), T31 (ci-dessus), T32 (seconde phrase de texteLecture), T33 (à la suite
// de T3).
export const TEXTE_CONTRAT_ETAT = 'Commission de contrat : retenue si le contrat est signé au plus tard à la date ; hors barème, son montant est le même dans les deux estimations.';
export const TEXTE_CONTRATS_CLOTURE = 'La commission d’un contrat signé au plus tard à la clôture est acquise à la signature pour son montant entier, même si les échéances ou les loyers courent sur les exercices suivants : elle relève de l’exercice de la signature. Un contrat listé sans montant (signature, loyer HT ou commercial à saisir) peut cacher une commission due : il est à examiner.';

// Textes de Claude Code (libellés de l'écran), soumis à l'avis de l'expert-comptable sur la PR.
export const TEXTE_ETAT = 'Pour une date, les commissions acquises à cette date, figées ou indicatives, pour aider à estimer les charges à payer à la clôture d’un exercice. Sans date saisie, la clôture du dernier exercice clos, sinon aujourd’hui.';
export const LIBELLES_UNITE: Record<UniteEtat['type'], string> = { MOIS: 'Commission du mois', COMPLEMENT: 'Complément', REGULARISATION: 'Régularisation', CONTRAT: 'Commission de contrat' };
export const TEXTE_ESTIMATIONS_EGALES = 'La part du mois et la part à la date donnent les mêmes totaux.';
export const TEXTE_ETAT_VIDE = 'Aucune commission retenue à cette date.';
export const TEXTE_AVANT_EXERCICE = 'antérieure au début de l’exercice';
export const TEXTE_APRES_LA_DATE = 'fait générateur après la date';
// Commissions sur contrats (I-4b-3), textes de Claude Code soumis à l'avis de l'expert-comptable sur la PR.
export const TITRE_CONTRATS_ETAT = 'Commissions de contrats, par date de signature';
export const TITRE_CONTRATS_SANS_MONTANT_ETAT = 'Contrats sans montant';
export const TEXTE_A_EXAMINER = 'à examiner';
export const TEXTE_COMMERCIAL_A_SAISIR = 'Commission non calculée : commercial à saisir. Tant que le mois de commission de la signature n’est pas arrêté (ou que la date de signature manque), un commercial peut encore être saisi sur le contrat ; sa commission est alors calculée selon le plan de ce commercial, si ce plan en prévoit une pour ce type de contrat.';
export const texteContratSansMontantEtat = (l: Pick<ContratSansMontantEtat, 'motif'>): string =>
  (l.motif === 'COMMERCIAL_A_SAISIR' ? TEXTE_COMMERCIAL_A_SAISIR : texteContratSansMontant({ motif: l.motif }));
// Date de signature corrigée ou vidée sur le contrat après l'arrêté qui a figé sa commission (N-1140-3) ; null sinon.
export function texteSignatureCorrigee(k: Pick<ContratEtat, 'jourSignatureFigee' | 'signatureVidee'>): string | null {
  if (!k.jourSignatureFigee) return null;
  if (k.signatureVidee) return `Date de signature vidée sur le contrat après l’arrêté : l’état retient celle du relevé, le ${jourFrancais(k.jourSignatureFigee)}.`;
  return `Date de signature corrigée après l’arrêté : le relevé porte le ${jourFrancais(k.jourSignatureFigee)} ; l’état retient la date actuelle du contrat.`;
}
export const statutContratEtat = (k: Pick<ContratEtat, 'fige' | 'arreteLe'>): string =>
  (k.fige && k.arreteLe ? `figée à l’arrêté du ${jourFrancais(k.arreteLe)}` : 'non arrêtée, indicative');
// Ligne d'un contrat de l'état dans la forme d'une ligne de relevé, pour en reprendre les textes (T19, T20, T23, T27 a).
export const ligneDeReleve = (k: ContratEtat): LigneContrat => ({
  contratId: k.contratId, libelle: k.libelle, type: k.type, client: k.client, jourSignature: k.jourSignature, jourDebut: k.jourDebut,
  moisOrigine: k.tardif ? k.mois : null, version: k.version ?? { id: '', dateEffet: '', plan: { id: '', nom: '' } }, mode: k.mode, valeur: k.valeur,
  detail: k.detail, commission: k.commission, alerteRemplacement: k.alerteRemplacement ?? null,
});

// Statut d'un montant dû selon l'arrêté de son mois dû.
export const statutUnite = (u: UniteEtat): string =>
  (u.arreteLe ? `arrêté le ${jourFrancais(u.arreteLe)}` : 'non arrêté, indicatif');
// Base figée par l'arrêté de son mois, ou lue le jour de la lecture (E2 de l'avis sur le cadrage).
export const texteBase = (l: LigneEtat, lectureLe: string, fuseau: string): string =>
  (l.baseFigeeLe ? `figée le ${jourFrancais(l.baseFigeeLe)}` : `lue le ${jourFrancais(jourCivilEntrepriseIso(fuseau, new Date(lectureLe)))}`);
// Rattachement d'un montant dû : son mois, ou la date d'une régularisation sans mois d'origine.
export const rattachementUnite = (u: UniteEtat): string => (u.mois ? libelleMois(u.mois) : u.jour ? jourFrancais(u.jour) : '');

// Les deux estimations ne diffèrent que par un mois à cheval sur la date.
export function estimationsEgales(e: Pick<EtatCommissions, 'totaux' | 'commerciaux'>): boolean {
  const egaux = (a: TotauxEtat, b: TotauxEtat) =>
    a.total === b.total && a.dontExerciceAnterieur === b.dontExerciceAnterieur && GROUPES_ETAT.every((g) => a.groupes[g] === b.groupes[g]);
  return egaux(e.totaux.partMois, e.totaux.partDate) && e.commerciaux.every((c) => egaux(c.partMois, c.partDate));
}

// Avertissement T15 (V-1125-1 de l'avis sur #1125) : la date tombe au plus tard au dernier jour d'un mois arrêté sous un autre
// fait générateur que le réglage actuel.
export function faitGenerateurChangeDepuis(date: string, faitGenerateur: string | null, arretes: readonly ArreteLu[]): boolean {
  return !!faitGenerateur && arretes.some((a) => a.faitGenerateur !== faitGenerateur && date <= a.dernierJour.slice(0, 10));
}

// Clôtures proposées : celles de cloturesPourEtat (exercices clos et en cours, la plus récente d'abord) déjà passées, dans le même ordre.
export function cloturesPassees(clotures: readonly string[], aujourdhui: string): string[] {
  return clotures.filter((c) => c <= aujourdhui);
}
