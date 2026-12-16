// Exercice comptable de la société (lot « Date de clôture de l'exercice », demande de Nelson du 12-12-2026) : partie
// pure de l'écran, sans appel au serveur, pour que les tests unitaires l'éprouvent.
//
// Le serveur rend les dates à minuit UTC (« 2027-06-30T00:00:00.000Z ») ; l'écran les affiche en JJ-MM-AAAA et ne
// montre jamais un statut en code. La saisie part en JJ-MM-AAAA, telle que tapée : le serveur la lit et la contrôle.
// Règle de fin février (§ 4 du cadrage) : le choix « Dernier jour de février » ou « 28 février » n'est proposé que pour
// une clôture au 28-02 d'une année non bissextile ; au 29-02, la règle est « dernier jour » ; au 28-02 d'une année
// bissextile, « 28 février ».
import { jourFrancais } from './dateFormatting';

export type StatutExercice = 'CLOS' | 'EN_COURS' | 'A_VENIR';

export type ExerciceLu = {
  debut: string;
  cloture: string;
  finFevrier: boolean | null;
  saisi: boolean;
  statut: StatutExercice;
};

export type EtatExercices = {
  renseigne: boolean;
  exerciceEnCours: ExerciceLu | null;
  exercices: ExerciceLu[];
};

export type RegleFevrier = 'CHOIX' | 'DERNIER_JOUR' | 'VINGT_HUIT';

// Choix fait à l'écran pour une clôture au 28-02 d'une année non bissextile ; vide tant que rien n'est coché.
export type ChoixFevrier = '' | 'DERNIER_JOUR' | 'VINGT_HUIT';

export const LIBELLE_DERNIER_JOUR_FEVRIER = 'Dernier jour de février';
export const LIBELLE_VINGT_HUIT_FEVRIER = '28 février';

const LIBELLES_STATUT: Record<StatutExercice, string> = {
  CLOS: 'Exercice clos',
  EN_COURS: 'Exercice en cours',
  A_VENIR: 'Exercice suivant',
};

/** Libellé français d'un statut d'exercice, jamais son code. */
export function libelleStatutExercice(statut: StatutExercice): string {
  return LIBELLES_STATUT[statut];
}

function estBissextile(annee: number): boolean {
  return (annee % 4 === 0 && annee % 100 !== 0) || annee % 400 === 0;
}

/**
 * Règle de fin février d'une clôture saisie en JJ-MM-AAAA : « CHOIX » au 28-02 d'une année non bissextile,
 * « DERNIER_JOUR » au 29-02 d'une année bissextile, « VINGT_HUIT » au 28-02 d'une année bissextile, null pour toute
 * autre date ou une saisie mal formée (le serveur la refusera alors avec son propre message).
 */
export function regleFevrier(clotureJJMMAAAA: string): RegleFevrier | null {
  const morceaux = /^(\d{2})-(\d{2})-(\d{4})$/.exec(clotureJJMMAAAA.trim());
  if (!morceaux) return null;
  const [, jour, mois, texteAnnee] = morceaux;
  if (mois !== '02') return null;
  const annee = Number(texteAnnee);
  if (jour === '29') return estBissextile(annee) ? 'DERNIER_JOUR' : null;
  if (jour === '28') return estBissextile(annee) ? 'VINGT_HUIT' : 'CHOIX';
  return null;
}

/**
 * Valeur de `finFevrier` à envoyer : vrai au 29-02, faux au 28-02 d'une année bissextile, le choix de l'écran au 28-02
 * d'une année non bissextile (absente tant qu'il n'est pas fait : le serveur demande alors de préciser la règle), et
 * absente pour toute autre date.
 */
export function finFevrierAEnvoyer(regle: RegleFevrier | null, choix: ChoixFevrier): boolean | undefined {
  if (regle === 'DERNIER_JOUR') return true;
  if (regle === 'VINGT_HUIT') return false;
  if (regle === 'CHOIX' && choix !== '') return choix === 'DERNIER_JOUR';
  return undefined;
}

/** Choix de l'écran qui correspond à une règle déjà enregistrée (pour préremplir un changement). */
export function choixDepuisFinFevrier(finFevrier: boolean | null): ChoixFevrier {
  if (finFevrier === true) return 'DERNIER_JOUR';
  if (finFevrier === false) return 'VINGT_HUIT';
  return '';
}

/** Règle de fin février enregistrée, en toutes lettres ; vide quand la clôture n'est pas en fin février. */
export function libelleFinFevrier(finFevrier: boolean | null): string {
  if (finFevrier === true) return LIBELLE_DERNIER_JOUR_FEVRIER;
  if (finFevrier === false) return LIBELLE_VINGT_HUIT_FEVRIER;
  return '';
}

/** Période d'un exercice : « du JJ-MM-AAAA au JJ-MM-AAAA ». */
export function periodeExercice(exercice: Pick<ExerciceLu, 'debut' | 'cloture'>): string {
  return `du ${jourFrancais(exercice.debut)} au ${jourFrancais(exercice.cloture)}`;
}

/**
 * Une clôture est passée quand le premier exercice de la liste est clos : la liste part du premier exercice saisi. Le
 * début de l'exercice en cours ne se change plus, et les dates ne s'effacent plus (refus du serveur, 409).
 */
export function clotureDejaPassee(etat: EtatExercices): boolean {
  return etat.exercices.some((exercice) => exercice.statut === 'CLOS');
}

/** Exercice suivant l'exercice en cours, s'il figure dans la liste. */
export function exerciceSuivant(etat: EtatExercices): ExerciceLu | null {
  return etat.exercices.find((exercice) => exercice.statut === 'A_VENIR') ?? null;
}

/** Exercices clos, du plus récent au plus ancien. */
export function exercicesClos(etat: EtatExercices): ExerciceLu[] {
  return etat.exercices.filter((exercice) => exercice.statut === 'CLOS').reverse();
}

/**
 * Clôtures proposées pour l'état des périodes à cheval sur la clôture (lot 6, E5 A) : celles des exercices clos et de
 * l'exercice en cours, la plus récente d'abord, en AAAA-MM-JJ (le serveur refuse toute autre date).
 */
export function cloturesPourEtat(etat: EtatExercices): string[] {
  return etat.exercices
    .filter((exercice) => exercice.statut === 'CLOS' || exercice.statut === 'EN_COURS')
    .map((exercice) => exercice.cloture.slice(0, 10))
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
}

/** Nom du fichier de l'état, comme celui que donne le serveur : etat-periodes-a-cheval-JJ-MM-AAAA.csv. */
export function nomFichierEtatPeriodes(cloture: string): string {
  return `etat-periodes-a-cheval-${jourFrancais(cloture)}.csv`;
}
