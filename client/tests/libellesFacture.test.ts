import { test } from 'node:test';
import assert from 'node:assert/strict';
import { libelleOrigineFacture, libelleStatutPiece } from '../src/lib/libellesFacture.ts';

// Correctif R1 du passage hebdomadaire du 14-11-2026 (#540), cadrage « libellés du statut et de l'origine des factures »,
// § 1 et section « Tests » : l'écran n'affiche plus le code stocké d'une pièce. Libellés (choix d'affichage par défaut, à
// confirmer, règle 5) : facture « Brouillon », « Émise », « Réglée », « Annulée » ; avoir « Brouillon », « Émis » ; origine
// « Affaire », « Intervention SAV », « Contrat de maintenance », « Hors affaire », comme le panneau « Origine de la facture ».
// Un code inconnu, ou un statut d'avoir non prévu, reste affiché tel quel, pour ne rien masquer.

// Clés que tout objet JavaScript hérite : un code de ce nom n'est pas un code connu. Lecture écartée : une table lue par
// `libelles[code] ?? code`, qui rendrait une fonction (`toString`, `constructor`…) ou `Object.prototype` (`__proto__`) au lieu
// du code.
const CLES_HERITEES = ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf'];

test('statut d’une facture : « Brouillon », « Émise », « Réglée », « Annulée », au féminin', () => {
  assert.equal(libelleStatutPiece('FACTURE', 'BROUILLON'), 'Brouillon');
  assert.equal(libelleStatutPiece('FACTURE', 'EMISE'), 'Émise');
  assert.equal(libelleStatutPiece('FACTURE', 'REGLEE'), 'Réglée');
  assert.equal(libelleStatutPiece('FACTURE', 'ANNULEE'), 'Annulée');
});

test('statut d’un avoir : « Brouillon » et « Émis », au masculin (et non « Émise », le libellé d’une facture)', () => {
  assert.equal(libelleStatutPiece('AVOIR', 'BROUILLON'), 'Brouillon');
  // Lecture écartée : une seule table pour les deux types, l'avoir « Émise » comme la facture (l'écart relevé par #540 entre
  // la liste et le panneau « Règlements », qui écrit « Émis »).
  assert.equal(libelleStatutPiece('AVOIR', 'EMISE'), 'Émis');
  assert.notEqual(libelleStatutPiece('AVOIR', 'EMISE'), libelleStatutPiece('FACTURE', 'EMISE'));
});

test('statut d’avoir non prévu (« REGLEE », « ANNULEE ») affiché tel quel, sans emprunter le libellé d’une facture', () => {
  // Côté serveur, seule une pièce de type FACTURE devient réglée ou annulée (cadrage, § 1). Lecture écartée : un repli sur la
  // table des factures, qui afficherait « Réglée » ou « Annulée » sous un avoir et masquerait une donnée anormale.
  assert.equal(libelleStatutPiece('AVOIR', 'REGLEE'), 'REGLEE');
  assert.equal(libelleStatutPiece('AVOIR', 'ANNULEE'), 'ANNULEE');
});

test('statut inconnu affiché tel quel, pour une facture comme pour un avoir, y compris une clé héritée de l’objet', () => {
  for (const type of ['FACTURE', 'AVOIR']) {
    // Lectures écartées : un code inconnu masqué (chaîne vide, tiret) ou remplacé par un libellé voisin.
    assert.equal(libelleStatutPiece(type, 'PAYEE'), 'PAYEE', type);
    assert.equal(libelleStatutPiece(type, 'EN_ATTENTE'), 'EN_ATTENTE', type);
    for (const cle of CLES_HERITEES) {
      const libelle = libelleStatutPiece(type, cle);
      assert.equal(typeof libelle, 'string', `${type} ${cle}`);
      assert.equal(libelle, cle, `${type} ${cle}`);
    }
  }
});

test('origine : « Affaire », « Intervention SAV », « Contrat de maintenance », « Hors affaire », comme le panneau « Origine de la facture »', () => {
  // Lecture écartée : le code affiché (« CHANTIER », « INTERVENTION », « CONTRAT »), constat R1 de #540.
  assert.equal(libelleOrigineFacture('CHANTIER'), 'Affaire');
  assert.equal(libelleOrigineFacture('INTERVENTION'), 'Intervention SAV');
  assert.equal(libelleOrigineFacture('CONTRAT'), 'Contrat de maintenance');
  assert.equal(libelleOrigineFacture('HORS_AFFAIRE'), 'Hors affaire');
});

test('origine inconnue affichée telle quelle, y compris une clé héritée de l’objet', () => {
  // N9 du cadrage : pour une origine inconnue, le panneau « Origine » affiche désormais le code au lieu de rien.
  assert.equal(libelleOrigineFacture('FORFAIT'), 'FORFAIT');
  for (const cle of CLES_HERITEES) {
    const libelle = libelleOrigineFacture(cle);
    assert.equal(typeof libelle, 'string', cle);
    assert.equal(libelle, cle, cle);
  }
});

// Lot K-1b-3 (cadrage K-1b-3 v2, § 3.7 et § 8.1 ; N9 de #822 : « l'origine `CONTRAT_RECURRENT` n'a pas encore de libellé côté
// client. K-1b-3 le prévoit. » ; choix 6 de la v3, choix par défaut, à confirmer) : la facture d'une échéance d'un contrat
// récurrent, et ses avoirs, se lisent « Contrat récurrent ». Lectures écartées : le code affiché (« CONTRAT_RECURRENT »), et une
// confusion avec le contrat de maintenance (« Contrat de maintenance »), autre origine.
test('origine d’une facture d’échéance : « Contrat récurrent », distincte du contrat de maintenance', () => {
  assert.equal(libelleOrigineFacture('CONTRAT_RECURRENT'), 'Contrat récurrent');
  assert.notEqual(libelleOrigineFacture('CONTRAT_RECURRENT'), libelleOrigineFacture('CONTRAT'));
  assert.equal(libelleOrigineFacture('CONTRAT'), 'Contrat de maintenance');
});

// Lot CR-S2 (cadrage CR-S2 ; réponse de Nelson du 13-12-2026, « QN-5: abandonn avec trace au journal » ; libellé : choix par
// défaut C1, à confirmer) : un brouillon de facture d'échéance abandonné se lit « Abandonnée », au féminin comme les autres
// statuts d'une facture. Lectures écartées : le code affiché (« ABANDONNEE »), un repli sur « Annulée » (statut voisin, mais
// d'une facture émise annulée par un avoir) ou sur « Brouillon » (la pièce ne se modifie plus).
test('statut d’une facture abandonnée : « Abandonnée », distinct de « Annulée » et de « Brouillon »', () => {
  assert.equal(libelleStatutPiece('FACTURE', 'ABANDONNEE'), 'Abandonnée');
  assert.notEqual(libelleStatutPiece('FACTURE', 'ABANDONNEE'), libelleStatutPiece('FACTURE', 'ANNULEE'));
  assert.notEqual(libelleStatutPiece('FACTURE', 'ABANDONNEE'), libelleStatutPiece('FACTURE', 'BROUILLON'));
  // Les statuts d'avant CR-S2 gardent leur libellé.
  assert.deepEqual(['BROUILLON', 'EMISE', 'REGLEE', 'ANNULEE'].map((statut) => libelleStatutPiece('FACTURE', statut)), ['Brouillon', 'Émise', 'Réglée', 'Annulée']);
});

// CR-S2 : seule une facture d'échéance s'abandonne (garde de nature du serveur) ; un avoir n'est jamais abandonné. Un avoir
// « ABANDONNEE » serait une donnée anormale : affiché tel quel, sans emprunter le libellé d'une facture (même règle que
// « REGLEE » et « ANNULEE » ci-dessus).
test('statut « ABANDONNEE » sous un avoir : affiché tel quel, sans emprunter « Abandonnée »', () => {
  assert.equal(libelleStatutPiece('AVOIR', 'ABANDONNEE'), 'ABANDONNEE');
});
