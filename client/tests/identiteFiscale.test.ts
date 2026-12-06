import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORIES_ENTREPRISE, MOYENS_PAIEMENT_ATTENDUS, NON_RENSEIGNE, OPTIONS_DEBITS, avecCoordonneesBancaires, corpsIdentiteFiscale,
  libelleCategorieEntreprise, libelleMoyenPaiementAttendu, libelleOptionDebits, saisieIdentiteFiscale,
} from '../src/lib/identiteFiscale.ts';

// Lot FE-1a, identité fiscale de la société, écran Société (cadrage FE-1, version 2 du 05-12-2026, « FE-1a », « Écrans » :
// « Listes avec « Non renseigné » pour la catégorie (« Grande entreprise », « Entreprise de taille intermédiaire (ETI) », « PME »,
// « Micro-entreprise »), le régime, l'option pour les débits et le moyen de paiement. Date en JJ-MM-AAAA, libellée « Date
// d'obligation d'émission électronique » » ; choix par défaut 2, 3 et 9, à confirmer). Le régime de TVA attend Q2 : absent.
// test:unit tourne sous TZ=Pacific/Gambier (UTC−9) : une date seule relue par un fuseau y reculerait d'un jour.

test('catégories, option pour les débits et moyens de paiement : codes du serveur, libellés français du cadrage', () => {
  assert.deepEqual(CATEGORIES_ENTREPRISE.map((c) => [c.valeur, c.libelle]), [
    ['GE', 'Grande entreprise'], ['ETI', 'Entreprise de taille intermédiaire (ETI)'], ['PME', 'PME'], ['MICRO', 'Micro-entreprise'],
  ]);
  assert.deepEqual(OPTIONS_DEBITS.map((o) => o.libelle), ['Oui', 'Non']);
  // Liste des moyens de règlement (verrouillée jusqu'au lot P3), dans l'ordre et sous les codes du serveur.
  assert.deepEqual(MOYENS_PAIEMENT_ATTENDUS.map((m) => m.valeur), ['VIREMENT', 'CHEQUE', 'CARTE', 'PRELEVEMENT', 'ESPECES']);
  assert.equal(NON_RENSEIGNE, 'Non renseigné');
});

test('les libellés de lecture : « Non renseigné » pour une valeur vide, et l’option à non distincte de l’option non renseignée', () => {
  assert.equal(libelleCategorieEntreprise('MICRO'), 'Micro-entreprise');
  assert.equal(libelleCategorieEntreprise('GE'), 'Grande entreprise');
  for (const vide of [null, undefined, '']) assert.equal(libelleCategorieEntreprise(vide), 'Non renseigné');
  assert.equal(libelleCategorieEntreprise('INCONNUE'), 'INCONNUE');
  // Lecture écartée : false lu comme vide (« Non renseigné »).
  assert.deepEqual([libelleOptionDebits(true), libelleOptionDebits(false), libelleOptionDebits(null), libelleOptionDebits(undefined)], ['Oui', 'Non', 'Non renseigné', 'Non renseigné']);
  assert.equal(libelleMoyenPaiementAttendu('PRELEVEMENT'), 'Prélèvement');
  assert.equal(libelleMoyenPaiementAttendu(null), 'Non renseigné');
});

test('la réponse de GET /api/company devient la saisie : date seule en JJ-MM-AAAA sans fuseau, option à trois états, vides en chaînes vides', () => {
  const saisie = saisieIdentiteFiscale({
    siren: '845845845', categorieEntreprise: 'PME', dateObligation: '2027-09-05T00:00:00.000Z', optionDebits: false,
    adresseReceptionStatuts: '845845845_STATUTS', adresseReceptionFactures: null, iban: 'FR7630006000011234567890189', bic: null, moyenPaiementAttendu: 'VIREMENT',
  });
  // Lectures écartées : 04-09-2027 (date relue au fuseau UTC−9) ; 09-05-2027 (mois et jour inversés) ; option à non lue vide.
  assert.deepEqual(saisie, {
    siren: '845845845', categorieEntreprise: 'PME', dateObligation: '05-09-2027', optionDebits: 'non',
    adresseReceptionStatuts: '845845845_STATUTS', adresseReceptionFactures: '', iban: 'FR7630006000011234567890189', bic: '', moyenPaiementAttendu: 'VIREMENT',
  });
  assert.equal(saisieIdentiteFiscale({ optionDebits: true }).optionDebits, 'oui');
  assert.deepEqual(saisieIdentiteFiscale({}), {
    siren: '', categorieEntreprise: '', dateObligation: '', optionDebits: '', adresseReceptionStatuts: '', adresseReceptionFactures: '', iban: '', bic: '', moyenPaiementAttendu: '',
  });
});

test('la saisie devient le corps de PUT /api/company : listes et date vides à null, option en booléen, IBAN et BIC envoyés seulement s’ils ont été lus', () => {
  const saisie = {
    siren: '845 845 845', categorieEntreprise: '', dateObligation: ' 05-09-2027 ', optionDebits: 'non' as const,
    adresseReceptionStatuts: '845845845_STATUTS', adresseReceptionFactures: '', iban: 'fr76 3000', bic: 'agri', moyenPaiementAttendu: '',
  };
  // Les textes partent tels que saisis : le serveur les normalise et seul il juge les formats.
  assert.deepEqual(corpsIdentiteFiscale(saisie, true), {
    siren: '845 845 845', categorieEntreprise: null, dateObligation: '05-09-2027', optionDebits: false,
    adresseReceptionStatuts: '845845845_STATUTS', adresseReceptionFactures: '', moyenPaiementAttendu: null, iban: 'fr76 3000', bic: 'agri',
  });
  // Sans l'IBAN et le BIC lus (hors administration), ils ne partent pas : l'enregistrement ne les efface pas.
  const sansCoordonnees = corpsIdentiteFiscale(saisie, false);
  assert.equal(Object.hasOwn(sansCoordonnees, 'iban'), false);
  assert.equal(Object.hasOwn(sansCoordonnees, 'bic'), false);
  assert.deepEqual(
    [corpsIdentiteFiscale({ ...saisie, optionDebits: 'oui' }, false).optionDebits, corpsIdentiteFiscale({ ...saisie, optionDebits: '' }, false).optionDebits, corpsIdentiteFiscale({ ...saisie, dateObligation: '  ' }, false).dateObligation],
    [true, null, null],
  );
  // Aucun régime de TVA n'est envoyé (Q2 sans réponse).
  assert.equal(Object.keys(corpsIdentiteFiscale(saisie, true)).some((cle) => /regime/i.test(cle)), false);
});

test('l’IBAN et le BIC sont tenus pour lus dès que leur clé est dans la réponse, même vide', () => {
  assert.equal(avecCoordonneesBancaires({ iban: null, bic: null }), true);
  assert.equal(avecCoordonneesBancaires({ siren: '845845845' }), false);
});
