import { test } from 'node:test';
import assert from 'node:assert/strict';
// Ce module se charge sous tsx --test (TZ=Pacific/Gambier, UTC−9) : lib/exercices.ts n'importe ni api.ts ni import.meta.env.
import { cloturesPourEtat, nomFichierEtatPeriodes, type EtatExercices, type ExerciceLu } from '../src/lib/exercices.ts';

// Lot 6 de la passation, « État des périodes à cheval sur la clôture » (réponse de Nelson du 13-12-2026, « E5: A » ; RC-3 de
// l'avis de l'expert-comptable sur #846). Cadrage, point 8 : « un choix de la clôture (exercices clos et en cours, la plus
// récente d'abord, dates JJ-MM-AAAA) » ; « Nom du fichier : etat-periodes-a-cheval-JJ-MM-AAAA.csv (même forme que l'export du
// journal, N1) ». Le serveur refuse toute autre date que la clôture d'un exercice clos ou en cours (400) : l'écran ne propose
// que celles-là.

// Le serveur rend les dates à minuit UTC (« 2025-06-30T00:00:00.000Z »).
const exercice = (debut: string, cloture: string, statut: ExerciceLu['statut'], saisi = false): ExerciceLu => ({
  debut: `${debut}T00:00:00.000Z`, cloture: `${cloture}T00:00:00.000Z`, finFevrier: null, saisi, statut,
});
const etat = (exercices: ExerciceLu[]): EtatExercices => ({
  renseigne: exercices.length > 0, exerciceEnCours: exercices.find((e) => e.statut === 'EN_COURS') ?? null, exercices,
});

// Écarte : l'exercice à venir proposé (le serveur le refuserait), l'ordre de la liste du serveur (du plus ancien au plus récent)
// gardé, une clôture lue dans le fuseau du poste (sous UTC−9, le 01-07-2025 à minuit UTC deviendrait le 30-06-2025, et le
// 30-06-2025 le 29-06-2025), un exercice déduit écarté parce qu'il n'est pas saisi.
test('clôtures proposées pour l’état : exercices clos et en cours seulement, la plus récente d’abord, en AAAA-MM-JJ sans décalage de fuseau, saisis ou déduits', () => {
  const premier = exercice('2024-01-01', '2024-06-30', 'CLOS', true);
  const deduit = exercice('2024-07-01', '2025-06-30', 'CLOS');
  const deduit2 = exercice('2025-07-01', '2026-06-30', 'CLOS');
  const enCours = exercice('2026-07-01', '2027-06-30', 'EN_COURS');
  const aVenir = exercice('2027-07-01', '2028-06-30', 'A_VENIR');
  assert.deepEqual(cloturesPourEtat(etat([premier, deduit, deduit2, enCours, aVenir])), ['2027-06-30', '2026-06-30', '2025-06-30', '2024-06-30']);
  // Ordre de la liste reçue indifférent.
  assert.deepEqual(cloturesPourEtat(etat([aVenir, deduit, enCours, premier, deduit2])), ['2027-06-30', '2026-06-30', '2025-06-30', '2024-06-30']);
  // Premier exercice en cours, sans clôture passée : sa seule clôture.
  assert.deepEqual(cloturesPourEtat(etat([exercice('2026-01-01', '2026-12-31', 'EN_COURS', true), exercice('2027-01-01', '2027-12-31', 'A_VENIR')])), ['2026-12-31']);
  // Exercice clos au 01-01 et au 28-02 : pas de décalage d'un jour (ni d'une année).
  assert.deepEqual(cloturesPourEtat(etat([exercice('2024-01-02', '2025-01-01', 'CLOS', true), exercice('2025-01-02', '2025-02-28', 'CLOS', true), exercice('2025-03-01', '2026-02-28', 'EN_COURS')])), ['2026-02-28', '2025-02-28', '2025-01-01']);
  // Aucun exercice, ou un exercice à venir seul : rien à proposer (l'écran n'affiche pas le sous-bloc).
  assert.deepEqual(cloturesPourEtat(etat([])), []);
  assert.deepEqual(cloturesPourEtat(etat([aVenir])), []);
});

// Écarte : la date en AAAA-MM-JJ (« etat-periodes-a-cheval-2024-06-30.csv »), une date lue dans le fuseau du poste, un autre nom.
test('nom du fichier de l’état : etat-periodes-a-cheval-JJ-MM-AAAA.csv, comme celui que donne le serveur', () => {
  assert.equal(nomFichierEtatPeriodes('2024-06-30'), 'etat-periodes-a-cheval-30-06-2024.csv');
  assert.equal(nomFichierEtatPeriodes('2025-11-30'), 'etat-periodes-a-cheval-30-11-2025.csv');
  assert.equal(nomFichierEtatPeriodes('2025-01-01'), 'etat-periodes-a-cheval-01-01-2025.csv');
  assert.equal(nomFichierEtatPeriodes('2028-02-29'), 'etat-periodes-a-cheval-29-02-2028.csv');
  // Une clôture lue telle que le serveur la rend (minuit UTC) donne le même nom.
  assert.equal(nomFichierEtatPeriodes('2025-01-01T00:00:00.000Z'), 'etat-periodes-a-cheval-01-01-2025.csv');
});
