// Archive datée du catalogue (QC5 A, réponse de Nelson du 06-12-2026 ; E6 (1), réponse « E6: ok » du 13-12-2026) : partie pure
// de l'écran, sans appel au serveur, pour que les tests unitaires l'éprouvent. Le serveur prend chaque archive à la fin du jour
// de la clôture d'un exercice (à la première écriture du catalogue ou consultation qui suit) ; aucune archive tant que la date
// de clôture de l'exercice n'est pas renseignée, d'où l'avertissement des pages Société et Catalogue.
import { jourFrancais } from './dateFormatting';

export type ArchiveCatalogueLue = { cloture: string; priseLe: string; nombreLignes: number };

export const TITRE_ARCHIVES_CATALOGUE = 'Archives du catalogue à la clôture';

export const AIDE_ARCHIVES_CATALOGUE =
  'À chaque clôture d’exercice, Iris archive l’état du catalogue à la fin du jour de clôture : prestations, mains d’œuvre, articles et équipements, actifs ou non, avec référence, désignation, unité, taux de TVA, prix de vente HT et état actif. '
  + 'Une archive ne se modifie pas ; elle est conservée au moins dix ans. '
  + 'Une fiche modifiée le jour de la clôture est archivée avec ses nouvelles valeurs : saisissez les tarifs de l’exercice suivant à partir du lendemain de la clôture.';

/** Phrase du bloc « Exercice comptable » quand la date n'est pas renseignée. */
export const AVERTISSEMENT_ARCHIVE_SANS_DATE = 'Tant que cette date n’est pas renseignée, Iris n’archive pas le catalogue à la clôture.';

/** Bandeau de la page Catalogue quand la date de clôture de l'exercice n'est pas renseignée. */
export const AVERTISSEMENT_CATALOGUE_SANS_EXERCICE =
  'Le catalogue n’est pas archivé à la clôture de l’exercice : la date de clôture de l’exercice n’est pas renseignée. Le super administrateur la saisit dans la page Société, bloc « Exercice comptable ».';

export const MESSAGE_ARCHIVES_IMPOSSIBLES = 'Chargement des archives du catalogue impossible.';
export const MESSAGE_ARCHIVE_IMPOSSIBLE = 'Téléchargement de l’archive impossible.';

/** Message sans archive : la prochaine clôture (AAAA-MM-JJ), si elle est connue. */
export function messageAucuneArchive(prochaineCloture: string | null): string {
  return prochaineCloture
    ? `Aucune archive à ce jour : le catalogue sera archivé à la fin du jour de la clôture du ${jourFrancais(prochaineCloture)}.`
    : 'Aucune archive à ce jour.';
}

/** Nom du fichier, comme celui que donne le serveur : archive-catalogue-JJ-MM-AAAA.csv. */
export function nomFichierArchiveCatalogue(cloture: string): string {
  return `archive-catalogue-${jourFrancais(cloture)}.csv`;
}

/** Libellé d'une archive dans la liste : clôture et nombre de fiches (la date de prise figure dans le fichier). */
export function libelleArchiveCatalogue(archive: ArchiveCatalogueLue): string {
  const fiches = archive.nombreLignes <= 1 ? `${archive.nombreLignes} fiche` : `${archive.nombreLignes} fiches`;
  return `Clôture du ${jourFrancais(archive.cloture)} (${fiches})`;
}
