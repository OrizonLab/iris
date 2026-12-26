import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  HEURE_PLACEMENT_SANS_HORAIRES, HORAIRES_VIDES, PLAGE_HEURES_SANS_HORAIRES, heurePlacementProposee, libelleCreneauHoraires, libelleHoraires,
  libellePlage, plageHeuresProposee, type Horaires,
} from '../src/lib/horaires.ts';

// Lot J-1 : horaires de la société au planning (cadrage : #1065 et son commentaire de réponses). Réponse de Nelson du 26-12-2026
// à Q-J-4 « Faut-il distinguer les heures de nuit, de week-end et fériées ? » : « Non » (« Les horaires servent au planning : heures
// proposées, jours non ouvrés et fériés grisés. »). Cadrage de Claude Code : sans horaires (installation), le planning propose
// les heures d'avant le lot, 09:00 pour placer une intervention et 08:00 à 12:00 pour des heures précises (règle permanente 1) ;
// réglés, il propose le début du matin pour placer une intervention, la plage du matin pour des heures précises, et libelle
// « Matin (08:00 à 12:00) ». Fonctions pures de client/src/lib/horaires.ts, appelées directement.
//
// Valeurs réglées hors des heures d'avant le lot (07:30, 12:15, 13:45, 17:20) : une heure d'avant le lot rendue à leur place se
// voit, comme une plage de l'après-midi prise pour celle du matin.
const REGLES: Horaires = { matin: { debut: '07:30', fin: '12:15' }, apresMidi: { debut: '13:45', fin: '17:20' } };
const MATIN_SEUL: Horaires = { matin: { debut: '06:45', fin: '11:10' }, apresMidi: null };
const APRES_MIDI_SEUL: Horaires = { matin: null, apresMidi: { debut: '13:45', fin: '17:20' } };

// Écarte : d'autres heures d'avant le lot que 09:00 et 08:00 à 12:00 (règle permanente 1 : la valeur par défaut reprend le
// comportement actuel) ; des horaires vides qui ne seraient pas vides.
test('sans horaires réglés, le planning propose les heures d’avant le lot : 09:00 pour placer une intervention, 08:00 à 12:00 pour des heures précises', () => {
  assert.deepEqual(HORAIRES_VIDES, { matin: null, apresMidi: null });
  assert.equal(HEURE_PLACEMENT_SANS_HORAIRES, '09:00');
  assert.deepEqual(PLAGE_HEURES_SANS_HORAIRES, { debut: '08:00', fin: '12:00' });
  assert.equal(heurePlacementProposee(HORAIRES_VIDES), '09:00');
  assert.deepEqual(plageHeuresProposee(HORAIRES_VIDES), { debut: '08:00', fin: '12:00' });
});

// Écarte : le début de l'après-midi proposé au placement, ou la plage de l'après-midi pour des heures précises ; les heures
// d'avant le lot gardées malgré le réglage ; un après-midi seul pris pour un matin (sans matin, retour aux heures d'avant le lot).
test('horaires réglés : le placement d’une intervention propose le début du matin, les heures précises la plage du matin ; sans matin, les heures d’avant le lot', () => {
  assert.equal(heurePlacementProposee(REGLES), '07:30');
  assert.deepEqual(plageHeuresProposee(REGLES), { debut: '07:30', fin: '12:15' });
  assert.equal(heurePlacementProposee(MATIN_SEUL), '06:45');
  assert.deepEqual(plageHeuresProposee(MATIN_SEUL), { debut: '06:45', fin: '11:10' });
  assert.equal(heurePlacementProposee(APRES_MIDI_SEUL), '09:00');
  assert.deepEqual(plageHeuresProposee(APRES_MIDI_SEUL), { debut: '08:00', fin: '12:00' });
});

// Écarte : une plage écrite « 07:30-12:15 », « de 07:30 à 12:15 » ou « 7 h 30 » ; un créneau libellé avec la plage de l'autre
// demi-journée ; la journée ou les heures précises libellées d'une plage ; un créneau libellé d'une plage non réglée.
test('libellé d’un créneau : « Matin (07:30 à 12:15) » et « Après-midi (13:45 à 17:20) » quand la société a réglé la plage ; la journée et les heures précises gardent leur libellé ; une plage non réglée laisse le libellé seul', () => {
  assert.equal(libellePlage({ debut: '07:30', fin: '12:15' }), '07:30 à 12:15');
  assert.equal(libelleCreneauHoraires('MATIN', 'Matin', REGLES), 'Matin (07:30 à 12:15)');
  assert.equal(libelleCreneauHoraires('APRES_MIDI', 'Après-midi', REGLES), 'Après-midi (13:45 à 17:20)');
  assert.equal(libelleCreneauHoraires('JOURNEE', 'Journée', REGLES), 'Journée');
  assert.equal(libelleCreneauHoraires('HEURES', 'Heures précises', REGLES), 'Heures précises');
  assert.equal(libelleCreneauHoraires('MATIN', 'Matin', APRES_MIDI_SEUL), 'Matin');
  assert.equal(libelleCreneauHoraires('APRES_MIDI', 'Après-midi', APRES_MIDI_SEUL), 'Après-midi (13:45 à 17:20)');
  assert.equal(libelleCreneauHoraires('APRES_MIDI', 'Après-midi', MATIN_SEUL), 'Après-midi');
  for (const [creneau, libelle] of [['JOURNEE', 'Journée'], ['MATIN', 'Matin'], ['APRES_MIDI', 'Après-midi'], ['HEURES', 'Heures précises']]) {
    assert.equal(libelleCreneauHoraires(creneau, libelle, HORAIRES_VIDES), libelle, `${creneau} sans horaires`);
  }
});

// Résumé d'Administration → Calendrier. Écarte : un résumé muet sur les heures proposées sans horaires ; une plage non réglée
// écrite « matin de null à null » ; une liste sans séparateur.
test('résumé des horaires (Administration → Calendrier) : sans horaires, les heures proposées par défaut ; sinon les plages réglées, en français', () => {
  assert.equal(libelleHoraires(HORAIRES_VIDES), 'Aucun horaire réglé : le planning propose 09:00 pour placer une intervention et 08:00 à 12:00 pour des heures précises.');
  assert.equal(libelleHoraires(REGLES), 'Horaires de la société : matin de 07:30 à 12:15, après-midi de 13:45 à 17:20.');
  assert.equal(libelleHoraires(MATIN_SEUL), 'Horaires de la société : matin de 06:45 à 11:10.');
  assert.equal(libelleHoraires(APRES_MIDI_SEUL), 'Horaires de la société : après-midi de 13:45 à 17:20.');
});
