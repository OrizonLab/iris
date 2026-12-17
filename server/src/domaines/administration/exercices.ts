// Exercices comptables de la société (lot « Date de clôture de l'exercice »).
//
// Décision de Nelson du 12-12-2026, en réponse à K-1b Q9 : la date de clôture de l'exercice est un paramètre de la société,
// modifiable dans ses paramètres, et non une valeur écrite en dur ; tant qu'elle n'est pas renseignée, Iris ne suppose aucune
// date. Avis de l'expert-comptable du 12-12-2026 (RC-2) : le jour et le mois ne suffisent pas ; des dates complètes, une règle
// pour la fin février, des exercices contigus et une clôture passée figée (« La réouverture d’un exercice clôturé à des fins de
// modification ou de suppression des écritures comptables est interdite », BOI-BIC-DECLA-30-10-20-40 § 140).
//
// Modèle (forme A du cadrage, recommandée à Nelson, question E2 du 12-12-2026 ; sans réponse, A s'applique) : une ligne
// ExerciceComptable par exercice saisi ; au-delà de la dernière ligne, les exercices se déduisent, de douze mois, clos le même jour
// et le même mois (en fin février, selon finFevrier) ; avant la première ligne, l'exercice est inconnu. Les règles d'intégrité
// (contiguïté, clôture passée figée) restent dans le code (règle permanente 1 : règles d'intégrité).
//
// Les jours sont des chaînes AAAA-MM-JJ (jour civil, sans heure) ; la base garde des dates seules, à minuit UTC.
//
// Consommateurs : l'état des périodes à cheval sur la clôture (./etatPeriodesACheval.ts, lot 6, E5 A) ; la conservation du
// journal des référentiels de facturation (E6 (2)), par la recopie SQL de clotureSuivante et d'exerciceDe dans les fonctions
// cloture_exercice_suivante() et cloture_exercice_du_jour() de la base (migration 20261217140000_journal_conservation_exercice),
// à tenir à jour avec ce fichier ; un test compare les deux.

export type Jour = string;

export type LigneExercice = { id: string; debut: Jour; cloture: Jour; finFevrier: boolean | null };

export type Exercice = { debut: Jour; cloture: Jour; finFevrier: boolean | null; saisi: boolean; id: string | null };

export type StatutExercice = 'CLOS' | 'EN_COURS' | 'A_VENIR';

// Durée maximale : 24 mois et un jour. Borne technique de sûreté contre une faute de frappe, et non règle légale (aucune durée
// maximale légale relue : avis du 12-12-2026, E-P1). La même borne est écrite dans ExerciceComptable_dates_check.
export const DUREE_MAXIMALE_MOIS = 24;

export class SaisieExerciceInvalide extends Error {}
export class ConflitExercice extends Error {}
export class ConfirmationDureeRequise extends Error {
  constructor(message: string, readonly dureeMois: number) {
    super(message);
  }
}

function composantes(jour: Jour): [number, number, number] {
  return [Number(jour.slice(0, 4)), Number(jour.slice(5, 7)), Number(jour.slice(8, 10))];
}

function jourDe(annee: number, mois: number, jourDuMois: number): Jour {
  return new Date(Date.UTC(annee, mois - 1, jourDuMois)).toISOString().slice(0, 10);
}

export function estBissextile(annee: number): boolean {
  return (annee % 4 === 0 && annee % 100 !== 0) || annee % 400 === 0;
}

export function ajouterJours(jour: Jour, nombre: number): Jour {
  const [a, m, j] = composantes(jour);
  return jourDe(a, m, j + nombre);
}

// Ajoute des mois en restant dans le mois visé (le 31-01 + 1 mois donne le 28-02 ou le 29-02), comme `date + interval` de
// PostgreSQL : la borne de 24 mois se calcule ainsi des deux côtés.
export function ajouterMois(jour: Jour, nombre: number): Jour {
  const [a, m, j] = composantes(jour);
  const premier = new Date(Date.UTC(a, m - 1 + nombre, 1));
  const dernier = new Date(Date.UTC(premier.getUTCFullYear(), premier.getUTCMonth() + 1, 0)).getUTCDate();
  return jourDe(premier.getUTCFullYear(), premier.getUTCMonth() + 1, Math.min(j, dernier));
}

export function estClotureDeFevrier(jour: Jour): boolean {
  const [, m, j] = composantes(jour);
  return m === 2 && (j === 28 || j === 29);
}

// Même jour et même mois l'année suivante ; une clôture de fin février suit sa règle : dernier jour de février (finFevrier vrai)
// ou 28 février (faux).
export function clotureSuivante(cloture: Jour, finFevrier: boolean | null): Jour {
  const [a, m, j] = composantes(cloture);
  if (m === 2 && (j === 28 || j === 29)) return jourDe(a + 1, 2, finFevrier && estBissextile(a + 1) ? 29 : 28);
  return jourDe(a + 1, m, j);
}

// Un exercice dure douze mois quand sa clôture est l'anniversaire, un an plus tard, de la veille de son début, règle de février
// appliquée (du 29-02-2036 au 28-02-2037 ; du 01-03-2027 au 29-02-2028 avec « dernier jour de février »).
export function estDouzeMois(debut: Jour, cloture: Jour, finFevrier: boolean | null): boolean {
  return clotureSuivante(ajouterJours(debut, -1), finFevrier) === cloture;
}

// Mois entiers entre le début et le lendemain de la clôture (rendus dans le 409 qui demande la confirmation, champ dureeMois).
export function dureeEnMois(debut: Jour, cloture: Jour): number {
  const fin = ajouterJours(cloture, 1);
  let mois = 0;
  while (ajouterMois(debut, mois + 1) <= fin) mois += 1;
  return mois;
}

function versExercice(ligne: LigneExercice): Exercice {
  return { debut: ligne.debut, cloture: ligne.cloture, finFevrier: ligne.finFevrier, saisi: true, id: ligne.id };
}

function exerciceSuivant(precedent: Exercice): Exercice {
  return { debut: ajouterJours(precedent.cloture, 1), cloture: clotureSuivante(precedent.cloture, precedent.finFevrier), finFevrier: precedent.finFevrier, saisi: false, id: null };
}

function trier(lignes: readonly LigneExercice[]): LigneExercice[] {
  return [...lignes].sort((a, b) => (a.debut < b.debut ? -1 : a.debut > b.debut ? 1 : 0));
}

// Exercices saisis puis déduits, de la première ligne jusqu'à l'exercice qui contient `jusqua`, puis le suivant. Sans ligne, ou si
// `jusqua` précède la première ligne, la liste s'arrête à la première ligne et à son suivant.
export function listeExercices(lignes: readonly LigneExercice[], jusqua: Jour): Exercice[] {
  const triees = trier(lignes);
  if (!triees.length) return [];
  const liste: Exercice[] = [];
  let courant: Exercice = versExercice(triees[0]);
  let indice = 1;
  for (;;) {
    liste.push(courant);
    if (courant.cloture >= jusqua) break;
    const suivante = triees[indice];
    if (suivante && suivante.debut === ajouterJours(courant.cloture, 1)) {
      courant = versExercice(suivante);
      indice += 1;
    } else {
      courant = exerciceSuivant(courant);
    }
  }
  const suivante = triees[indice];
  liste.push(suivante && suivante.debut === ajouterJours(courant.cloture, 1) ? versExercice(suivante) : exerciceSuivant(courant));
  return liste;
}

// Exercice qui contient le jour, saisi ou déduit ; null si aucun exercice n'est saisi ou si le jour précède le premier.
export function exerciceDe(lignes: readonly LigneExercice[], jour: Jour): Exercice | null {
  const triees = trier(lignes);
  if (!triees.length || jour < triees[0].debut) return null;
  return listeExercices(triees, jour).find((exercice) => exercice.debut <= jour && jour <= exercice.cloture) ?? null;
}

export function statutExercice(exercice: Exercice, aujourdhui: Jour): StatutExercice {
  if (exercice.cloture < aujourdhui) return 'CLOS';
  return exercice.debut <= aujourdhui ? 'EN_COURS' : 'A_VENIR';
}

// Une clôture est passée dès que la clôture du premier exercice saisi précède aujourd'hui : les exercices suivants lui sont
// contigus, et leurs clôtures viennent après.
export function cloturePassee(lignes: readonly LigneExercice[], aujourdhui: Jour): boolean {
  const triees = trier(lignes);
  return triees.length > 0 && triees[0].cloture < aujourdhui;
}

export function jourFrancais(jour: Jour): string {
  return `${jour.slice(8, 10)}-${jour.slice(5, 7)}-${jour.slice(0, 4)}`;
}

export function libelleExercice(exercice: { debut: Jour; cloture: Jour }): string {
  return `Exercice du ${jourFrancais(exercice.debut)} au ${jourFrancais(exercice.cloture)}`;
}

const REFUS = {
  debut: 'La date de début de l’exercice doit être valide au format JJ-MM-AAAA.',
  cloture: 'La date de clôture de l’exercice doit être valide au format JJ-MM-AAAA.',
  debutRequis: 'La date de début de l’exercice en cours est requise.',
  ordre: 'La clôture de l’exercice doit être postérieure à son début.',
  cloturePassee: 'La clôture de l’exercice en cours ne peut pas être antérieure à aujourd’hui.',
  debutFutur: 'L’exercice saisi doit être l’exercice en cours : son début ne peut pas être postérieur à aujourd’hui.',
  duree: `Un exercice ne peut pas durer plus de ${DUREE_MAXIMALE_MOIS} mois.`,
  fevrierChoix: 'Pour une clôture au 28-02, précisez la règle de fin février : dernier jour de février ou 28 février.',
  fevrier29: 'Une clôture au 29-02 suit la règle du dernier jour de février.',
  fevrier28Bissextile: 'Une clôture au 28-02 d’une année bissextile suit la règle du 28 février.',
  fevrierHors: 'La règle de fin février ne s’applique qu’à une clôture au 28-02 ou au 29-02.',
  confirmation: 'La confirmation de durée doit être vraie ou fausse.',
  debutFige: 'Une clôture d’exercice est déjà passée : le début de l’exercice en cours ne se change plus.',
  effacementFige: 'Une clôture d’exercice est déjà passée : les dates de l’exercice ne s’effacent plus.',
} as const;
export const REFUS_EXERCICE = REFUS;

// Règle de février d'une clôture : contrôlée ici comme dans ExerciceComptable_finFevrier_check.
export function regleFevrierControlee(cloture: Jour, finFevrier: unknown): boolean | null {
  const [a, m, j] = composantes(cloture);
  if (m === 2 && j === 29) {
    if (finFevrier !== true) throw new SaisieExerciceInvalide(REFUS.fevrier29);
    return true;
  }
  if (m === 2 && j === 28) {
    if (estBissextile(a)) {
      if (finFevrier !== false) throw new SaisieExerciceInvalide(REFUS.fevrier28Bissextile);
      return false;
    }
    if (typeof finFevrier !== 'boolean') throw new SaisieExerciceInvalide(REFUS.fevrierChoix);
    return finFevrier;
  }
  if (finFevrier !== undefined && finFevrier !== null) throw new SaisieExerciceInvalide(REFUS.fevrierHors);
  return null;
}

export type CorpsSaisieExercice = { debut?: unknown; cloture?: unknown; finFevrier?: unknown; confirmerDuree?: unknown };

export type DecisionSaisieExercice =
  | { action: 'CREER'; exercice: Omit<Exercice, 'saisi' | 'id'> }
  | { action: 'CORRIGER' | 'CHANGER'; avant: Exercice; exercice: Omit<Exercice, 'saisi' | 'id'> }
  | { action: 'INCHANGE'; exercice: Exercice };

// Lecture d'une date saisie (JJ-MM-AAAA ou AAAA-MM-JJ, par dateIsoStricte) en jour AAAA-MM-JJ.
export type LecteurDate = (valeur: unknown) => string | null;

// Contrôle d'une saisie de l'exercice en cours, sans base ni horloge : « aujourd'hui » (jour civil de la société) est donné.
export function controlerSaisieExercice(
  { lignes, aujourdhui, corps, lireDate }: { lignes: readonly LigneExercice[]; aujourdhui: Jour; corps: CorpsSaisieExercice; lireDate: LecteurDate },
): DecisionSaisieExercice {
  const debutSaisi = corps.debut === undefined || corps.debut === null || corps.debut === '' ? null : lireDate(corps.debut);
  if (debutSaisi === null && !(corps.debut === undefined || corps.debut === null || corps.debut === '')) throw new SaisieExerciceInvalide(REFUS.debut);
  const cloture = lireDate(corps.cloture);
  if (!cloture) throw new SaisieExerciceInvalide(REFUS.cloture);
  if (corps.confirmerDuree !== undefined && typeof corps.confirmerDuree !== 'boolean') throw new SaisieExerciceInvalide(REFUS.confirmation);

  const triees = trier(lignes);
  const passee = cloturePassee(triees, aujourdhui);
  let debut: Jour;
  let avant: Exercice | null = null;
  if (passee) {
    // Une clôture est passée : seule la clôture de l'exercice en cours change ; son début reste le lendemain de la clôture
    // précédente (contiguïté).
    avant = exerciceDe(triees, aujourdhui);
    if (!avant) throw new ConflitExercice(REFUS.debutFige);
    if (debutSaisi !== null && debutSaisi !== avant.debut) throw new ConflitExercice(REFUS.debutFige);
    debut = avant.debut;
  } else if (triees.length) {
    // Aucune clôture n'est passée : le premier exercice saisi se corrige entièrement.
    avant = versExercice(triees[0]);
    debut = debutSaisi ?? avant.debut;
  } else {
    if (debutSaisi === null) throw new SaisieExerciceInvalide(REFUS.debutRequis);
    debut = debutSaisi;
  }

  if (cloture <= debut) throw new SaisieExerciceInvalide(REFUS.ordre);
  if (cloture < aujourdhui) throw new SaisieExerciceInvalide(REFUS.cloturePassee);
  if (debut > aujourdhui) throw new SaisieExerciceInvalide(REFUS.debutFutur);
  if (cloture > ajouterMois(debut, DUREE_MAXIMALE_MOIS)) throw new SaisieExerciceInvalide(REFUS.duree);
  const finFevrier = regleFevrierControlee(cloture, corps.finFevrier);

  if (avant && avant.debut === debut && avant.cloture === cloture && avant.finFevrier === finFevrier) return { action: 'INCHANGE', exercice: avant };
  if (!estDouzeMois(debut, cloture, finFevrier) && corps.confirmerDuree !== true) {
    throw new ConfirmationDureeRequise(
      `L’exercice du ${jourFrancais(debut)} au ${jourFrancais(cloture)} ne dure pas douze mois : confirmez cette durée.`,
      dureeEnMois(debut, cloture),
    );
  }
  const exercice = { debut, cloture, finFevrier };
  if (!avant) return { action: 'CREER', exercice };
  return { action: passee ? 'CHANGER' : 'CORRIGER', avant, exercice };
}
