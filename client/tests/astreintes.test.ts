import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  JOURS_RELEVE, MAX_SEMAINES_PROPOSITION, astreinteCommencee, astreinteFinie, chevaucheJours, dateHeureAstreinte, etatAstreinte, libelleReleve,
  mentionAstreinte, periodeAstreinte, type Astreinte,
} from '../src/lib/astreintes.ts';
// Ce module se charge sous tsx --test : journalAdministration.ts n'importe pas api.ts (voir journalAdministration.test.ts).
import { ACTIONS_JOURNAL } from '../src/lib/journalAdministration.ts';

// Lot J-2b : écrans des astreintes (cadrage de Claude Code du 26-12-2026, issue #1065). Décisions de Nelson du 26-12-2026 : un seul
// technicien d'astreinte à la fois (Q-J-6), une semaine d'une relève à la suivante (Q-J-2), Iris propose et l'encadrement valide
// (Q-J-3), et, à la carte « Remplacer un technicien d'astreinte en cours de semaine : que garde le tableau ? », « Couper la période
// au remplacement ». Critère 8 du cadrage : « Dates affichées et saisies en JJ-MM-AAAA, heures HH:MM, fuseau de la société. » E5 et
// choix par défaut 4 du cadrage : la mention « d'astreinte » porte sur les jours de l'affectation (une astreinte qui chevauche au
// moins un de ces jours), et non sur ses heures. E7 : libellé de l'action REMPLACEMENT au journal.
//
// Fonctions pures de client/src/lib/astreintes.ts, appelées directement. `npm run test:unit` impose au processus le fuseau
// Pacific/Gambier (UTC−9) : une date lue dans le fuseau du processus, et non dans celui de la société, change de jour ou d'heure.
// Instants attendus écrits à la main (Europe/Paris passe à l'heure d'été le 28-03-2027 ; America/Miquelon, UTC−3 puis UTC−2 le
// 14-03-2027 ; Pacific/Noumea, UTC+11 sans heure d'été).

const PARIS = 'Europe/Paris';
const astreinte = (debut: string, fin: string, intervenantId: string, publiee: boolean, remplacement = false): Astreinte => ({
  id: `${intervenantId}-${debut}`, debut, fin, publiee, remplacement, intervenant: { id: intervenantId, nom: `TEST ${intervenantId}` },
});

test('le fuseau du processus diffère de celui de la société (témoin des tests de fuseau)', () => {
  assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, 'Pacific/Gambier');
});

// Écarte : le format JJ/MM/AAAA de fr-FR ; une virgule ou « à » entre le jour et l'heure ; le fuseau du processus (Gambier : 12-03 à
// 09:30) ou UTC (18:30) ; « 24:00 » à minuit ; une heure absente du passage à l'heure d'été rendue telle quelle.
test('dateHeureAstreinte : JJ-MM-AAAA HH:MM dans le fuseau de la société, minuit à 00:00 du jour suivant, heure d’été comprise', () => {
  assert.equal(dateHeureAstreinte('2027-03-12T18:30:00.000Z', PARIS), '12-03-2027 19:30');
  assert.equal(dateHeureAstreinte(new Date('2027-03-12T18:30:00.000Z'), PARIS), '12-03-2027 19:30', 'instant donné en Date');
  assert.equal(dateHeureAstreinte('2027-03-12T18:30:00.000Z', 'America/Miquelon'), '12-03-2027 15:30');
  assert.equal(dateHeureAstreinte('2027-03-12T18:30:00.000Z', 'Pacific/Noumea'), '13-03-2027 05:30', 'Nouméa : le lendemain');
  assert.equal(dateHeureAstreinte('2027-03-15T23:00:00.000Z', PARIS), '16-03-2027 00:00', 'minuit');
  assert.equal(dateHeureAstreinte('2027-03-28T01:30:00.000Z', PARIS), '28-03-2027 03:30', 'heure d’été');
  assert.equal(dateHeureAstreinte('2027-10-31T00:30:00.000Z', PARIS), '31-10-2027 02:30', 'retour à l’heure d’hiver, première 02:30');
  assert.equal(dateHeureAstreinte('2027-10-31T01:30:00.000Z', PARIS), '31-10-2027 02:30', 'retour à l’heure d’hiver, seconde 02:30');
  for (const instant of ['2027-01-01T00:00:00.000Z', '2027-07-14T09:05:00.000Z', '2027-12-31T22:59:00.000Z']) {
    assert.match(dateHeureAstreinte(instant, PARIS), /^\d{2}-\d{2}-\d{4} \d{2}:\d{2}$/, instant);
  }
});

test('periodeAstreinte : « du JJ-MM-AAAA HH:MM au JJ-MM-AAAA HH:MM » dans le fuseau de la société', () => {
  assert.equal(periodeAstreinte({ debut: '2027-03-08T07:00:00.000Z', fin: '2027-03-15T07:00:00.000Z' }, PARIS), 'du 08-03-2027 08:00 au 15-03-2027 08:00');
  assert.equal(periodeAstreinte({ debut: '2027-03-22T07:00:00.000Z', fin: '2027-03-29T06:00:00.000Z' }, PARIS), 'du 22-03-2027 08:00 au 29-03-2027 08:00', 'semaine de 167 heures');
});

// Six états affichés (cadrage E2 : « proposée, publiée, en cours, finie »). Bornes : la fin est exclue (à l'instant de la fin,
// l'astreinte est finie), le début inclus (à l'instant du début, elle est en cours). Écarte : une fin incluse ; un début exclu ; une
// astreinte finie sans publication montrée « Finie » comme une astreinte assurée et publiée ; un état lu sur l'heure de la machine
// au lieu de l'instant donné.
test('etatAstreinte : proposée ou publiée, à venir, en cours ou finie (finie jamais publiée signalée) ; début inclus, fin exclue', () => {
  const debut = '2027-03-08T07:00:00.000Z';
  const fin = '2027-03-15T07:00:00.000Z';
  const a = (publiee: boolean) => ({ debut, fin, publiee });
  const a12 = new Date('2027-03-10T11:00:00.000Z');
  const avant = new Date('2027-03-01T00:00:00.000Z');
  const apres = new Date('2027-03-20T00:00:00.000Z');
  assert.deepEqual(
    [etatAstreinte(a(false), avant), etatAstreinte(a(true), avant), etatAstreinte(a(false), a12), etatAstreinte(a(true), a12), etatAstreinte(a(false), apres), etatAstreinte(a(true), apres)],
    ['Proposée', 'Publiée', 'Proposée, en cours', 'Publiée, en cours', 'Finie, jamais publiée', 'Finie'],
  );
  assert.equal(new Set(['Proposée', 'Publiée', 'Proposée, en cours', 'Publiée, en cours', 'Finie, jamais publiée', 'Finie']).size, 6, 'six libellés distincts');
  assert.equal(etatAstreinte(a(true), new Date(debut)), 'Publiée, en cours', 'à l’instant du début : en cours');
  assert.equal(etatAstreinte(a(true), new Date(Date.parse(debut) - 1)), 'Publiée', 'une milliseconde avant : à venir');
  assert.equal(etatAstreinte(a(true), new Date(fin)), 'Finie', 'à l’instant de la fin : finie');
  assert.equal(etatAstreinte(a(true), new Date(Date.parse(fin) - 1)), 'Publiée, en cours', 'une milliseconde avant la fin : en cours');
  assert.deepEqual([astreinteFinie({ fin }, new Date(fin)), astreinteFinie({ fin }, new Date(Date.parse(fin) - 1))], [true, false]);
  assert.deepEqual([astreinteCommencee({ debut }, new Date(debut)), astreinteCommencee({ debut }, new Date(Date.parse(debut) - 1))], [true, false]);
});

// Jours civils de la société, fin exclue. Astreinte 1 : du lundi 08-03 08:00 au lundi 15-03 08:00 (Paris). Astreinte 2 : du mardi
// 09-03 00:00 au mardi 16-03 00:00 (Paris), soit du 08-03 à 23:00 UTC au 15-03 à 23:00 UTC. Écarte : une fin incluse (l'astreinte 2
// serait comptée le 16-03, où elle n'a duré aucune minute) ; des jours lus en UTC (l'astreinte 2 serait comptée le 08-03) ou dans le
// fuseau du processus (Gambier : le 08-03 à 14:00) ; un chevauchement qui exigerait que l'astreinte couvre tous les jours de la plage.
test('chevaucheJours : une astreinte chevauche des jours civils de la société dès une minute de l’un d’eux, fin exclue, quel que soit le fuseau du processus', () => {
  const a1 = { debut: '2027-03-08T07:00:00.000Z', fin: '2027-03-15T07:00:00.000Z' };
  assert.equal(chevaucheJours(a1, '2027-03-08', '2027-03-08', PARIS), true, 'premier jour');
  assert.equal(chevaucheJours(a1, '2027-03-15', '2027-03-15', PARIS), true, 'dernier jour, jusqu’à 08:00');
  assert.equal(chevaucheJours(a1, '2027-03-16', '2027-03-20', PARIS), false, 'après');
  assert.equal(chevaucheJours(a1, '2027-03-01', '2027-03-07', PARIS), false, 'avant');
  assert.equal(chevaucheJours(a1, '2027-03-01', '2027-03-31', PARIS), true, 'plage qui la contient');
  assert.equal(chevaucheJours(a1, '2027-03-07', '2027-03-08', PARIS), true, 'plage qui en couvre une partie');
  const a2 = { debut: '2027-03-08T23:00:00.000Z', fin: '2027-03-15T23:00:00.000Z' };
  assert.equal(chevaucheJours(a2, '2027-03-16', '2027-03-16', PARIS), false, 'finit à minuit du 16-03 : exclue');
  assert.equal(chevaucheJours(a2, '2027-03-15', '2027-03-15', PARIS), true, '15-03 jusqu’à minuit');
  assert.equal(chevaucheJours(a2, '2027-03-08', '2027-03-08', PARIS), false, 'commence à minuit du 09-03 (le 08-03 en UTC)');
  assert.equal(chevaucheJours(a2, '2027-03-09', '2027-03-09', PARIS), true, '09-03');
  // Même astreinte, autre fuseau de société : Nouméa (UTC+11) la lit du 09-03 10:00 au 16-03 10:00.
  assert.equal(chevaucheJours(a2, '2027-03-16', '2027-03-16', 'Pacific/Noumea'), true, 'Nouméa : jusqu’au 16-03 à 10:00');
  assert.equal(chevaucheJours(a2, '2027-03-08', '2027-03-08', 'Pacific/Noumea'), false, 'Nouméa : commence le 09-03');
});

// Choix par défaut 4 du cadrage : la mention porte sur les jours (une astreinte qui chevauche au moins un des jours de l'affectation).
// Le code distingue une astreinte publiée (« d’astreinte ») d'une astreinte seulement proposée (« d’astreinte, proposée »), que seul
// l'encadrement lit. Écarte : une mention pour un autre technicien que celui de l'astreinte ; une astreinte proposée signalée comme
// publiée ; une astreinte qui finit à minuit, à la veille des jours de l'affectation, signalée ; l'apostrophe droite.
test('mentionAstreinte : « d’astreinte » pour un technicien qui tient une astreinte publiée chevauchant les jours, « d’astreinte, proposée » s’il n’en tient qu’une proposée, rien sinon', () => {
  const liste = [
    astreinte('2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'A', true), // lun. 08-03 08:00 → lun. 15-03 08:00
    astreinte('2027-03-15T07:00:00.000Z', '2027-03-18T11:00:00.000Z', 'B', false), // lun. 15-03 08:00 → jeu. 18-03 12:00
    astreinte('2027-03-18T11:00:00.000Z', '2027-03-22T07:00:00.000Z', 'C', false, true), // remplacement, proposé
    astreinte('2027-03-22T07:00:00.000Z', '2027-03-29T06:00:00.000Z', 'B', true),
  ];
  assert.equal(mentionAstreinte('A', liste, '2027-03-10', '2027-03-10', PARIS), 'd’astreinte');
  assert.equal(mentionAstreinte('A', liste, '2027-03-15', '2027-03-15', PARIS), 'd’astreinte', 'jusqu’à 08:00 le 15-03');
  assert.equal(mentionAstreinte('A', liste, '2027-03-16', '2027-03-17', PARIS), '');
  assert.equal(mentionAstreinte('B', liste, '2027-03-16', '2027-03-16', PARIS), 'd’astreinte, proposée');
  assert.equal(mentionAstreinte('B', liste, '2027-03-16', '2027-03-23', PARIS), 'd’astreinte', 'une publiée parmi les siennes');
  assert.equal(mentionAstreinte('C', liste, '2027-03-18', '2027-03-18', PARIS), 'd’astreinte, proposée', 'remplaçant d’une astreinte proposée');
  assert.equal(mentionAstreinte('D', liste, '2027-03-01', '2027-03-31', PARIS), '', 'technicien sans astreinte');
  assert.equal(mentionAstreinte('A', [], '2027-03-10', '2027-03-10', PARIS), '', 'aucune astreinte lue');
  const minuit = [astreinte('2027-03-08T23:00:00.000Z', '2027-03-15T23:00:00.000Z', 'A', true)];
  assert.equal(mentionAstreinte('A', minuit, '2027-03-16', '2027-03-16', PARIS), '', 'finie à minuit la veille');
  for (const texte of ['d’astreinte', 'd’astreinte, proposée']) assert.ok(!texte.includes('\''));
});

// Écarte : le numéro du jour (« 5 ») au lieu de son nom ; un jour en anglais ; un message d'absence qui renverrait ailleurs qu'à
// Administration → Calendrier (E3) ou à la deuxième personne (S3 : l'assistante technique ne règle pas la relève).
test('libelleReleve : « Relève chaque <jour> à HH:MM. », ou l’absence de relève avec le renvoi à Administration → Calendrier, à la troisième personne ; sept jours, 13 semaines au plus', () => {
  assert.equal(libelleReleve({ jour: 5, heure: '17:45' }), 'Relève chaque vendredi à 17:45.');
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((jour) => libelleReleve({ jour, heure: '08:00' })), [
    'Relève chaque lundi à 08:00.', 'Relève chaque mardi à 08:00.', 'Relève chaque mercredi à 08:00.', 'Relève chaque jeudi à 08:00.',
    'Relève chaque vendredi à 08:00.', 'Relève chaque samedi à 08:00.', 'Relève chaque dimanche à 08:00.',
  ]);
  assert.equal(libelleReleve(null), 'Relève non réglée : l’administration règle son jour et son heure dans Administration → Calendrier. Iris ne propose aucun roulement sans elle.');
  assert.deepEqual(JOURS_RELEVE.map((j) => j.jour), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(MAX_SEMAINES_PROPOSITION, 13, 'borne du serveur (1 à 13 semaines)');
});

// E7 du cadrage : l'action REMPLACEMENT du journal (type ASTREINTE) se lit en clair. Écarte : le code technique affiché ; un libellé
// confondu avec celui du changement de technicien (MODIFICATION) ou de l'échange (ECHANGE) ; l'apostrophe droite.
test('journal : l’action REMPLACEMENT se lit « Remplacement en cours de période », libellé propre, à côté des autres actions des astreintes', () => {
  assert.equal(ACTIONS_JOURNAL.REMPLACEMENT, 'Remplacement en cours de période');
  assert.deepEqual(Object.keys(ACTIONS_JOURNAL).filter((action) => ACTIONS_JOURNAL[action] === ACTIONS_JOURNAL.REMPLACEMENT), ['REMPLACEMENT']);
  assert.deepEqual(['ROULEMENT', 'PROPOSITION', 'ECHANGE'].map((action) => ACTIONS_JOURNAL[action]), ['Liste du roulement', 'Proposition du roulement', 'Échange de techniciens']);
  assert.ok(!ACTIONS_JOURNAL.REMPLACEMENT.includes('\''));
});
