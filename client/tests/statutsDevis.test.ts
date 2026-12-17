import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changementStatutDevis, libelleStatutDevis, LIBELLES_STATUT_DEVIS } from '../src/lib/statutsDevis.ts';
import { horodatageEntree } from '../src/lib/contratsRecurrents.ts';

// Lot « Journal du cycle de vie d'un devis » (réponse de Nelson du 13-12-2026, « on journalise le cycle de vie d'un
// devis ») ; B2 du contrôle de cohérence avant le code : les libellés des statuts n'existaient pas, l'écran Devis affichait
// le code brut (« v1 · ENVOYE ») ; ils sont communs à la liste des devis et à son « Historique des statuts ». Libellés,
// rendu d'un code inconnu tel quel et « — » pour un statut absent : choix par défaut du lot, à confirmer.

test('chaque statut d’un devis a son libellé français, et seulement les six statuts du cycle de vie', () => {
  assert.deepEqual(LIBELLES_STATUT_DEVIS, {
    BROUILLON: 'Brouillon',
    ENVOYE: 'Envoyé',
    ACCEPTE: 'Accepté',
    EN_ATTENTE_ACOMPTE: 'En attente d’acompte',
    REFUSE: 'Refusé',
    ANNULE: 'Annulé',
  });
  for (const [code, libelle] of Object.entries(LIBELLES_STATUT_DEVIS)) assert.equal(libelleStatutDevis(code), libelle, code);
});

// Écarte : un code inconnu masqué (chaîne vide) ou remplacé par un autre libellé ; une clé héritée d'Object.prototype
// (« toString », « constructor ») prise pour un libellé, qui rendrait une fonction ; une casse différente admise.
test('un code inconnu, une clé héritée d’Object.prototype ou une autre casse sont rendus tels quels', () => {
  for (const code of ['A_VALIDER', '', 'toString', 'constructor', '__proto__', 'hasOwnProperty', 'envoye', 'Envoyé']) {
    assert.equal(libelleStatutDevis(code), code, JSON.stringify(code));
  }
});

// Ligne de l'historique : « Brouillon → Envoyé » (cadrage, « Écran »). Écarte : les codes bruts ; l'ordre inversé ;
// une valeur absente rendue « undefined », « null », vide ou « [object Object] ».
test('changement de statut d’une entrée du journal : « Brouillon → Envoyé », libellés des deux statuts, dans l’ordre avant → après', () => {
  assert.equal(changementStatutDevis({ avant: { statut: 'BROUILLON' }, apres: { statut: 'ENVOYE' } }), 'Brouillon → Envoyé');
  assert.equal(changementStatutDevis({ avant: { statut: 'ENVOYE' }, apres: { statut: 'BROUILLON' } }), 'Envoyé → Brouillon');
  assert.equal(changementStatutDevis({ avant: { statut: 'ACCEPTE' }, apres: { statut: 'EN_ATTENTE_ACOMPTE' } }), 'Accepté → En attente d’acompte');
  assert.equal(changementStatutDevis({ avant: { statut: 'EN_ATTENTE_ACOMPTE' }, apres: { statut: 'ANNULE' } }), 'En attente d’acompte → Annulé');
  assert.equal(changementStatutDevis({ avant: { statut: 'ENVOYE' }, apres: { statut: 'REFUSE' } }), 'Envoyé → Refusé');
  assert.equal(changementStatutDevis({ avant: { statut: 'A_VALIDER' }, apres: { statut: 'ACCEPTE' } }), 'A_VALIDER → Accepté', 'code inconnu tel quel');
});

test('changement de statut avec une valeur absente ou illisible : « — » à sa place, jamais « undefined » ni l’objet brut', () => {
  const cas: [unknown, unknown, string][] = [
    [undefined, { statut: 'ENVOYE' }, '— → Envoyé'],
    [null, { statut: 'ENVOYE' }, '— → Envoyé'],
    [{}, { statut: 'ENVOYE' }, '— → Envoyé'],
    [{ statut: null }, { statut: 'ENVOYE' }, '— → Envoyé'],
    [{ statut: 3 }, { statut: 'ENVOYE' }, '— → Envoyé'],
    [{ statut: '' }, { statut: 'ENVOYE' }, '— → Envoyé'],
    ['BROUILLON', { statut: 'ENVOYE' }, '— → Envoyé'],
    [{ statut: 'BROUILLON' }, undefined, 'Brouillon → —'],
    [{ statut: 'BROUILLON' }, { statut: { code: 'ENVOYE' } }, 'Brouillon → —'],
    [undefined, undefined, '— → —'],
  ];
  for (const [avant, apres, attendu] of cas) assert.equal(changementStatutDevis({ avant, apres }), attendu, JSON.stringify({ avant, apres }));
  assert.equal(changementStatutDevis({}), '— → —', 'entrée sans avant ni après');
});

// Horodatage d'une entrée : « JJ-MM-AAAA HH:MM » au fuseau de la société (cadrage, « 16-12-2026 05:12 »), et non au fuseau
// du navigateur (test:unit tourne sous TZ=Pacific/Gambier, UTC−9) ni en UTC. Écarte : la date de l'instant en UTC
// (16-12-2026 04:12) ; la date civile du navigateur (15-12-2026 19:12) ; un format ISO.
test('horodatage d’une entrée du journal des devis : date JJ-MM-AAAA et heure au fuseau de la société', () => {
  assert.equal(horodatageEntree({ createdAt: '2026-12-16T04:12:00.000Z' }, 'Europe/Paris'), '16-12-2026 05:12');
  assert.equal(horodatageEntree({ createdAt: '2026-12-31T23:30:00.000Z' }, 'Europe/Paris'), '01-01-2027 00:30');
  assert.equal(horodatageEntree({ createdAt: 'pas une date' }, 'Europe/Paris'), '');
});
