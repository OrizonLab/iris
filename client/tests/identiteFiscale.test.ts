import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORIES_ENTREPRISE, MOYENS_PAIEMENT_ATTENDUS, NON_RENSEIGNE, OPTIONS_DEBITS, REGIMES_TVA, avecCoordonneesBancaires, corpsIdentiteFiscale,
  libelleCategorieEntreprise, libelleMoyenPaiementAttendu, libelleOptionDebits, libelleRegimeTva, saisieIdentiteFiscale,
} from '../src/lib/identiteFiscale.ts';

// Lot FE-1a, identité fiscale de la société, écran Société (cadrage FE-1, version 2 du 05-12-2026, « FE-1a », « Écrans » :
// « Listes avec « Non renseigné » pour la catégorie (« Grande entreprise », « Entreprise de taille intermédiaire (ETI) », « PME »,
// « Micro-entreprise »), le régime, l'option pour les débits et le moyen de paiement. Date en JJ-MM-AAAA, libellée « Date
// d'obligation d'émission électronique » » ; choix par défaut 2, 3 et 9, à confirmer). Le régime de TVA, qui attendait Q2, vient
// de son lot (réponse de Nelson du 13-12-2026 à FE-1 Q2, « A » : liste fermée, sans valeur par défaut ; cadrage du lot, « Écran » :
// « liste « Régime de TVA » [...], choix « Non renseigné » et les quatre libellés », « Simplifié » retiré, réserve R-932-1).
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
    controleFactureElectronique: true, regimeTva: 'REEL_NORMAL_TRIMESTRIEL',
  });
  // Lectures écartées : 04-09-2027 (date relue au fuseau UTC−9) ; 09-05-2027 (mois et jour inversés) ; option à non lue vide.
  assert.deepEqual(saisie, {
    siren: '845845845', categorieEntreprise: 'PME', dateObligation: '05-09-2027', optionDebits: 'non',
    adresseReceptionStatuts: '845845845_STATUTS', adresseReceptionFactures: '', iban: 'FR7630006000011234567890189', bic: '', moyenPaiementAttendu: 'VIREMENT',
    controleFactureElectronique: true, regimeTva: 'REEL_NORMAL_TRIMESTRIEL',
  });
  assert.equal(saisieIdentiteFiscale({ optionDebits: true }).optionDebits, 'oui');
  assert.deepEqual(saisieIdentiteFiscale({}), {
    siren: '', categorieEntreprise: '', dateObligation: '', optionDebits: '', adresseReceptionStatuts: '', adresseReceptionFactures: '', iban: '', bic: '', moyenPaiementAttendu: '',
    controleFactureElectronique: false, regimeTva: '',
  });
});

// Lot FE-2d-3b (FE-2 Q1 A de Nelson du 06-12-2026 : « Le refus avant le numéro n'agit que si un réglage de la société est activé
// (désactivé par défaut, journalisé) ») : la case « Contrôler les données de la facture électronique avant le numéro » lit le
// réglage de GET /api/company. Deux états, sans « non renseigné » (colonne NOT NULL, faux par défaut) : seule la valeur true coche
// la case. Lectures écartées : un réglage absent de la réponse (compte, ou serveur d'avant le lot) lu coché ; une valeur vraie au
// sens de JavaScript (texte « true », 1) lue cochée, qui renverrait au serveur un réglage activé que la base ne porte pas.
test('le réglage du contrôle de la facture électronique devient une case : cochée pour true seulement, décochée sinon, réglage absent compris', () => {
  assert.equal(saisieIdentiteFiscale({ controleFactureElectronique: true }).controleFactureElectronique, true);
  assert.equal(saisieIdentiteFiscale({ controleFactureElectronique: false }).controleFactureElectronique, false);
  assert.equal(saisieIdentiteFiscale({}).controleFactureElectronique, false);
  for (const valeur of ['true', 1, 'oui', null]) {
    assert.equal(saisieIdentiteFiscale({ controleFactureElectronique: valeur as unknown as boolean }).controleFactureElectronique, false, `valeur ${JSON.stringify(valeur)}`);
  }
});

test('la saisie devient le corps de PUT /api/company : listes et date vides à null, option en booléen, IBAN et BIC envoyés seulement s’ils ont été lus', () => {
  const saisie = {
    siren: '845 845 845', categorieEntreprise: '', dateObligation: ' 05-09-2027 ', optionDebits: 'non' as const,
    adresseReceptionStatuts: '845845845_STATUTS', adresseReceptionFactures: '', iban: 'fr76 3000', bic: 'agri', moyenPaiementAttendu: '',
    controleFactureElectronique: false, regimeTva: '',
  };
  // Les textes partent tels que saisis : le serveur les normalise et seul il juge les formats. Le réglage du contrôle de la facture
  // électronique (lot FE-2d-3b) part toujours, en booléen, décoché compris : le serveur refuse toute autre valeur (400).
  assert.deepEqual(corpsIdentiteFiscale(saisie, true), {
    siren: '845 845 845', categorieEntreprise: null, dateObligation: '05-09-2027', optionDebits: false,
    adresseReceptionStatuts: '845845845_STATUTS', adresseReceptionFactures: '', moyenPaiementAttendu: null, controleFactureElectronique: false, regimeTva: null,
    iban: 'fr76 3000', bic: 'agri',
  });
  assert.equal(corpsIdentiteFiscale({ ...saisie, controleFactureElectronique: true }, false).controleFactureElectronique, true);
  assert.equal(corpsIdentiteFiscale(saisie, false).controleFactureElectronique, false, 'décoché : false envoyé, et non null ni absent');
  // Sans l'IBAN et le BIC lus (hors administration), ils ne partent pas : l'enregistrement ne les efface pas.
  const sansCoordonnees = corpsIdentiteFiscale(saisie, false);
  assert.equal(Object.hasOwn(sansCoordonnees, 'iban'), false);
  assert.equal(Object.hasOwn(sansCoordonnees, 'bic'), false);
  assert.deepEqual(
    [corpsIdentiteFiscale({ ...saisie, optionDebits: 'oui' }, false).optionDebits, corpsIdentiteFiscale({ ...saisie, optionDebits: '' }, false).optionDebits, corpsIdentiteFiscale({ ...saisie, dateObligation: '  ' }, false).dateObligation],
    [true, null, null],
  );
  // Régime de TVA (FE-1 Q2 A) : « Non renseigné » part null, un code part tel quel, avec ou sans l'IBAN et le BIC lus.
  assert.equal(Object.hasOwn(corpsIdentiteFiscale(saisie, false), 'regimeTva'), true);
  assert.equal(corpsIdentiteFiscale(saisie, false).regimeTva, null);
  assert.equal(corpsIdentiteFiscale({ ...saisie, regimeTva: 'FRANCHISE_EN_BASE' }, false).regimeTva, 'FRANCHISE_EN_BASE');
});

// Lot « Régime de TVA de la société » (question FE-1 Q2 du 05-12-2026 : « « Réel normal mensuel », « Réel normal trimestriel »,
// « Simplifié », « Franchise en base » [...] A (recommandée) : ces quatre valeurs en liste fermée, sans valeur par défaut » ;
// réponse de Nelson du 13-12-2026, « A » ; cadrage, « Migration » : codes REEL_NORMAL_MENSUEL, REEL_NORMAL_TRIMESTRIEL,
// FRANCHISE_EN_BASE ; « Écran » : choix « Non renseigné » et les libellés ; « Simplifié » retiré avant la fusion, réserve R-932-1 de
// l'avis de l'expert-comptable sur #932 : régime supprimé au 01-01-2027). Lectures écartées : un code ou un libellé
// différent de la question ; un ordre autre que celui de la question ; une valeur par défaut (un régime choisi sans saisie) ; un
// code affiché brut ; une valeur vide affichée autrement que « Non renseigné ».
test('régimes de TVA : les trois codes du serveur sous les libellés de la question FE-1 Q2, « Non renseigné » pour une valeur vide', () => {
  assert.deepEqual(REGIMES_TVA.map((r) => [r.valeur, r.libelle]), [
    ['REEL_NORMAL_MENSUEL', 'Réel normal mensuel'], ['REEL_NORMAL_TRIMESTRIEL', 'Réel normal trimestriel'], ['FRANCHISE_EN_BASE', 'Franchise en base'],
  ]);
  assert.deepEqual(REGIMES_TVA.map((r) => libelleRegimeTva(r.valeur)), ['Réel normal mensuel', 'Réel normal trimestriel', 'Franchise en base']);
  for (const vide of [null, undefined, '']) assert.equal(libelleRegimeTva(vide), 'Non renseigné', JSON.stringify(vide));
  // Un code inconnu (valeur retirée de la liste par une petite PR, option A) reste lisible tel quel.
  assert.equal(libelleRegimeTva('MINI_REEL'), 'MINI_REEL');
  assert.equal(libelleRegimeTva('SIMPLIFIE'), 'SIMPLIFIE');
});

// Saisie et corps du régime (cadrage, « Écran » : liste « Régime de TVA », choix « Non renseigné » et les quatre libellés ;
// « Serveur » : « Non renseigné » vaut NULL). Lectures écartées : un code transformé à l'aller ou au retour (libellé envoyé au
// serveur, qui le refuserait) ; « Non renseigné » envoyé en chaîne vide ou omis (le serveur garderait l'ancien régime) ; un
// régime absent de la réponse lu autrement que « Non renseigné ».
test('régime de TVA : chaque code fait l’aller-retour entre GET /api/company, la saisie et le corps de PUT /api/company ; « Non renseigné » part null', () => {
  for (const { valeur } of REGIMES_TVA) {
    const saisie = saisieIdentiteFiscale({ regimeTva: valeur });
    assert.equal(saisie.regimeTva, valeur, `saisie ${valeur}`);
    assert.equal(corpsIdentiteFiscale(saisie, true).regimeTva, valeur, `corps ${valeur}`);
  }
  for (const lu of [{ regimeTva: null }, {}]) {
    const saisie = saisieIdentiteFiscale(lu);
    assert.equal(saisie.regimeTva, '', JSON.stringify(lu));
    assert.equal(corpsIdentiteFiscale(saisie, true).regimeTva, null, JSON.stringify(lu));
  }
});

test('l’IBAN et le BIC sont tenus pour lus dès que leur clé est dans la réponse, même vide', () => {
  assert.equal(avecCoordonneesBancaires({ iban: null, bic: null }), true);
  assert.equal(avecCoordonneesBancaires({ siren: '845845845' }), false);
});
