import { test } from 'node:test';
import assert from 'node:assert/strict';
// Ce module se charge sous tsx --test (TZ=Pacific/Gambier, UTC−9) : lib/archivesCatalogue.ts n'importe ni api.ts ni import.meta.env.
import {
  AIDE_ARCHIVES_CATALOGUE, AVERTISSEMENT_ARCHIVE_SANS_DATE, AVERTISSEMENT_CATALOGUE_SANS_EXERCICE, MESSAGE_ARCHIVE_IMPOSSIBLE,
  MESSAGE_ARCHIVES_IMPOSSIBLES, TITRE_ARCHIVES_CATALOGUE, libelleArchiveCatalogue, messageAucuneArchive, nomFichierArchiveCatalogue,
} from '../src/lib/archivesCatalogue.ts';

// Lot « Archive datée du catalogue » (QC5 A, réponse de Nelson du 06-12-2026 ; E6 (1), réponse « E6: ok » du 13-12-2026 :
// archive à la clôture de l'exercice, instantané pris à la fin du jour de clôture, aucune archive tant que la date n'est pas
// renseignée, avec un avertissement). Cadrage, point 8 : page Société, bloc « Exercice comptable » : « Tant que cette date n'est
// pas renseignée, Iris n'archive pas le catalogue à la clôture. » ; sous-bloc « Archives du catalogue à la clôture » (aide, choix de
// la clôture, bouton « Télécharger l'archive (CSV) », ou « Aucune archive à ce jour : le catalogue sera archivé à la fin du jour de
// la clôture du JJ-MM-AAAA. ») ; page Catalogue : bandeau d'avertissement quand la date n'est pas renseignée. Cadrage, point 7 :
// fichier archive-catalogue-JJ-MM-AAAA.csv.

// Textes du cadrage, au mot près (apostrophe typographique).
test('textes de l’écran : titre du sous-bloc et avertissement du bloc « Exercice comptable » tels que le cadrage les écrit', () => {
  assert.equal(TITRE_ARCHIVES_CATALOGUE, 'Archives du catalogue à la clôture');
  assert.equal(AVERTISSEMENT_ARCHIVE_SANS_DATE, 'Tant que cette date n’est pas renseignée, Iris n’archive pas le catalogue à la clôture.');
  assert.equal(MESSAGE_ARCHIVES_IMPOSSIBLES, 'Chargement des archives du catalogue impossible.');
  assert.equal(MESSAGE_ARCHIVE_IMPOSSIBLE, 'Téléchargement de l’archive impossible.');
});

// Écarte : une aide qui omettrait une famille, les fiches inactives, un des champs archivés, l'immuabilité ou la durée de
// conservation (QC5 A : « conservé dix ans » ; cadrage, point 1), ou l'instant de la prise (fin du jour de clôture, E6 (1)) ;
// une aide qui annoncerait le prix d'achat, hors périmètre.
test('aide du sous-bloc : familles, fiches actives ou non, champs archivés, fin du jour de clôture, archive non modifiable et conservée au moins dix ans, sans prix d’achat', () => {
  for (const fragment of [
    'à la fin du jour de clôture', 'prestations, mains d’œuvre, articles et équipements', 'actifs ou non',
    'référence, désignation, unité, taux de TVA, prix de vente HT et état actif', 'ne se modifie pas', 'conservée au moins dix ans',
    'à partir du lendemain de la clôture',
  ]) assert.ok(AIDE_ARCHIVES_CATALOGUE.includes(fragment), `aide : « ${fragment} »`);
  assert.ok(!/achat/i.test(AIDE_ARCHIVES_CATALOGUE), 'aide sans prix d’achat');
});

// Cadrage, point 8 (C5) : bandeau de la page Catalogue quand la date n'est pas renseignée. Son texte exact n'est pas fixé par le
// cadrage : le test vérifie qu'il dit l'absence d'archive, la cause et où la lever.
test('bandeau de la page Catalogue : il dit que le catalogue n’est pas archivé, pourquoi, et où saisir la date', () => {
  for (const fragment of ['n’est pas archivé à la clôture de l’exercice', 'la date de clôture de l’exercice n’est pas renseignée', 'page Société', 'bloc « Exercice comptable »']) {
    assert.ok(AVERTISSEMENT_CATALOGUE_SANS_EXERCICE.includes(fragment), `bandeau : « ${fragment} »`);
  }
});

// Écarte : la date en AAAA-MM-JJ, une date lue dans le fuseau du poste (sous UTC−9, minuit UTC du 01-01-2027 deviendrait le
// 31-12-2026), un message sans la date de la prochaine clôture.
test('message sans archive : prochaine clôture en JJ-MM-AAAA, telle que le serveur la rend (AAAA-MM-JJ ou minuit UTC), sans décalage de fuseau ; sans clôture connue, phrase courte', () => {
  assert.equal(messageAucuneArchive('2026-12-31'), 'Aucune archive à ce jour : le catalogue sera archivé à la fin du jour de la clôture du 31-12-2026.');
  assert.equal(messageAucuneArchive('2027-01-01T00:00:00.000Z'), 'Aucune archive à ce jour : le catalogue sera archivé à la fin du jour de la clôture du 01-01-2027.');
  assert.equal(messageAucuneArchive('2028-02-29'), 'Aucune archive à ce jour : le catalogue sera archivé à la fin du jour de la clôture du 29-02-2028.');
  assert.equal(messageAucuneArchive(null), 'Aucune archive à ce jour.');
});

// Cadrage, point 7 : « Fichier archive-catalogue-JJ-MM-AAAA.csv », même nom que celui que donne le serveur.
test('nom du fichier : archive-catalogue-JJ-MM-AAAA.csv, sans décalage de fuseau', () => {
  assert.equal(nomFichierArchiveCatalogue('2026-12-31'), 'archive-catalogue-31-12-2026.csv');
  assert.equal(nomFichierArchiveCatalogue('2025-06-30'), 'archive-catalogue-30-06-2025.csv');
  assert.equal(nomFichierArchiveCatalogue('2027-01-01T00:00:00.000Z'), 'archive-catalogue-01-01-2027.csv');
});

// Libellé d'une archive dans le choix de la clôture : date en JJ-MM-AAAA et nombre de fiches, au singulier pour une seule.
test('libellé d’une archive dans la liste : « Clôture du JJ-MM-AAAA (n fiches) », au singulier pour une fiche', () => {
  const archive = (cloture: string, nombreLignes: number) => ({ cloture, priseLe: '2027-01-01T08:15:00.000Z', nombreLignes });
  assert.equal(libelleArchiveCatalogue(archive('2026-12-31', 6)), 'Clôture du 31-12-2026 (6 fiches)');
  assert.equal(libelleArchiveCatalogue(archive('2026-12-31', 1)), 'Clôture du 31-12-2026 (1 fiche)');
  assert.equal(libelleArchiveCatalogue(archive('2027-01-01T00:00:00.000Z', 2)), 'Clôture du 01-01-2027 (2 fiches)');
});
