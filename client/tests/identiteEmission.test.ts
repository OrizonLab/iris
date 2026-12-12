import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUCUN_BLOC_PAIEMENT_AVOIR, CHAMPS_COPIES_CLIENT, NON_RENSEIGNE, NON_RENSEIGNEE, libelleOptionDebitsEmission, porteDesCopies,
  sectionsIdentiteEmission, titreIdentiteEmission, type PieceAvecCopies,
} from '../src/lib/identiteEmission.ts';

// Lot FE-2a-2, copies figées à l'émission : panneau « Identité à l'émission » de l'écran Factures (cadrage v3 du 12-12-2026,
// § 3.7, « Écran » : « sur la ligne d'une pièce émise qui porte des copies, un bouton « Identité à l'émission » ouvre un panneau
// [...]. Il montre les copies du client, le bloc paiement et l'option pour les débits, avec des libellés en français (type de
// client, moyen de paiement [...], option « Oui », « Non », « Non renseignée »), le pays par son nom tiré de la liste. Une pièce
// d'avant le lot n'affiche pas le bouton » ; section 6, « Unitaires : [...] libellés du panneau » ; choix par défaut 3, à
// confirmer ; avoir sans bloc paiement, question Q4, option A). Le parcours dans le navigateur est
// e2e/identite-emission-375.spec.ts.

const IBAN = 'FR7630006000011234567890189';
const BIC = 'AGRIFRPP882';

// Facture émise après le lot, pour un client « B2B France », payable par virement (critères 1 et 6).
const FACTURE: PieceAvecCopies = {
  id: 'f1', numero: 'FA-2026-0007', type: 'FACTURE', statut: 'EMISE',
  clientTypeClient: 'B2B_FRANCE', clientSiren: '732829320', clientSiret: '73282932000074', clientTvaIntra: 'FR44732829320',
  clientAdresseFacturationElectronique: '732829320_FACTURES', clientSiteAdresse: '8 rue du Client', clientSiteComplementAdresse: 'Bâtiment C',
  clientSiteCodePostal: '75008', clientSiteVille: 'Paris', clientSiteCodePays: 'FR',
  optionDebitsEmission: 'OUI', paiementMoyenAttendu: 'VIREMENT', paiementIban: IBAN, paiementBic: BIC,
};
const SANS_COPIE = Object.fromEntries([...CHAMPS_COPIES_CLIENT, 'optionDebitsEmission', 'paiementMoyenAttendu', 'paiementIban', 'paiementBic'].map((champ) => [champ, null]));

// Choix par défaut 3 : le bouton ne s'affiche que pour une pièce émise qui porte les copies du client. Écarte : un bouton sur un
// brouillon (qui ne porte aucune copie, contrainte de la base) ; un bouton pour une pièce d'avant le lot, y compris une facture
// d'échéance de K-1b qui porte l'option pour les débits sans les copies du client, ou l'avoir d'une telle pièce.
test('le bouton « Identité à l’émission » : pour une facture ou un avoir émis qui portent les copies du client, jamais pour un brouillon ni pour une pièce d’avant le lot', () => {
  for (const statut of ['EMISE', 'REGLEE', 'ANNULEE']) assert.equal(porteDesCopies({ ...FACTURE, statut }), true, statut);
  assert.equal(porteDesCopies({ ...FACTURE, type: 'AVOIR', numero: 'AV-2026-0002', paiementMoyenAttendu: null, paiementIban: null, paiementBic: null }), true, 'avoir d’une facture émise après le lot');
  assert.equal(porteDesCopies({ ...FACTURE, statut: 'BROUILLON', numero: null }), false, 'brouillon');
  assert.equal(porteDesCopies({ ...FACTURE, ...SANS_COPIE }), false, 'facture émise avant le lot');
  assert.equal(porteDesCopies({ ...FACTURE, ...SANS_COPIE, optionDebitsEmission: 'NON' }), false, 'facture d’échéance émise avant le lot : option sans copie du client');
  assert.equal(porteDesCopies({ ...FACTURE, ...SANS_COPIE, type: 'AVOIR' }), false, 'avoir d’une pièce d’avant le lot');
  // Copies absentes de la réponse (champ omis) : comme nulles.
  assert.equal(porteDesCopies({ id: 'f2', numero: 'FA-2026-0001', type: 'FACTURE', statut: 'EMISE' }), false, 'copies absentes');
});

// Critère 5, en lecture : OUI, NON et NON_RENSEIGNE se lisent « Oui », « Non », « Non renseignée ». Une option absente (pièce
// sans copie) ne se lit comme aucun des trois réglages. Écarte : « Non » et « Non renseignée » confondus ; le code brut affiché.
test('l’option pour les débits copiée se lit « Oui », « Non » ou « Non renseignée », et une option absente ne se lit comme aucun réglage', () => {
  assert.deepEqual(['OUI', 'NON', 'NON_RENSEIGNE'].map(libelleOptionDebitsEmission), ['Oui', 'Non', 'Non renseignée']);
  assert.equal(NON_RENSEIGNEE, 'Non renseignée');
  for (const absente of [null, undefined, '', 'AUTRE']) {
    const libelle = libelleOptionDebitsEmission(absente);
    assert.ok(!['Oui', 'Non', 'Non renseignée', 'OUI', 'NON', 'NON_RENSEIGNE', 'AUTRE', ''].includes(libelle), `${JSON.stringify(absente)} : ${libelle}`);
  }
});

// Critères 1 et 6 : copies du client dans l'ordre de la fiche, puis de l'adresse ; type de client et pays par leur libellé ;
// virement : moyen, IBAN et BIC. Écarte : un code brut affiché (B2B_FRANCE, FR, VIREMENT, OUI) ; l'IBAN ou le BIC absents d'un
// virement ; le pays omis pour la France.
test('facture par virement : copies du client en libellés français, pays par son nom, moyen « Virement » avec IBAN et BIC, option « Oui »', () => {
  const { client, paiement, optionDebits } = sectionsIdentiteEmission(FACTURE);
  assert.deepEqual(client.map((ligne) => [ligne.libelle, ligne.valeur]), [
    ['Type de client', 'B2B France'],
    ['SIREN', '732829320'],
    ['SIRET', '73282932000074'],
    ['TVA intracommunautaire', 'FR44732829320'],
    ['Adresse électronique de facturation', '732829320_FACTURES'],
    ['Adresse', '8 rue du Client'],
    ['Complément d’adresse', 'Bâtiment C'],
    ['Code postal et ville', '75008 Paris'],
    ['Pays', 'France'],
  ]);
  assert.deepEqual(paiement?.map((ligne) => [ligne.libelle, ligne.valeur]), [['Moyen de paiement attendu', 'Virement'], ['IBAN', IBAN], ['BIC', BIC]]);
  assert.equal(optionDebits, 'Oui');
  const valeurs = [...client, ...(paiement ?? [])].map((ligne) => ligne.valeur);
  for (const code of ['B2B_FRANCE', 'FR', 'VIREMENT', 'OUI']) assert.ok(!valeurs.includes(code), `code brut ${code} affiché`);
});

// Critère 4 (site étranger) et critère 6 (autre moyen) : le pays par son nom ; un chèque n'affiche que le moyen, même si la pièce
// portait un IBAN ; un moyen vide se lit « Non renseigné » ; un complément absent n'ajoute aucune ligne ; une donnée vide de la
// fiche se lit « Non renseigné(e) ». Écarte : « BE » affiché ; une ligne IBAN pour un chèque ; une ligne vide de complément.
test('site belge, client B2B UE sans SIRET ni TVA, chèque puis moyen vide : « Belgique », « Non renseigné(e) », moyen seul', () => {
  const piece: PieceAvecCopies = {
    ...FACTURE, clientTypeClient: 'B2B_UE', clientSiret: null, clientTvaIntra: '', clientAdresseFacturationElectronique: null,
    clientSiteAdresse: '12 rue Principale', clientSiteComplementAdresse: null, clientSiteCodePostal: '1000', clientSiteVille: 'Bruxelles', clientSiteCodePays: 'BE',
    optionDebitsEmission: 'NON_RENSEIGNE', paiementMoyenAttendu: 'CHEQUE', paiementIban: IBAN, paiementBic: BIC,
  };
  const { client, paiement, optionDebits } = sectionsIdentiteEmission(piece);
  assert.deepEqual(client.map((ligne) => [ligne.libelle, ligne.valeur]), [
    ['Type de client', 'B2B UE'],
    ['SIREN', '732829320'],
    ['SIRET', NON_RENSEIGNE],
    ['TVA intracommunautaire', NON_RENSEIGNEE],
    ['Adresse électronique de facturation', NON_RENSEIGNEE],
    ['Adresse', '12 rue Principale'],
    ['Code postal et ville', '1000 Bruxelles'],
    ['Pays', 'Belgique'],
  ]);
  assert.deepEqual(paiement?.map((ligne) => [ligne.libelle, ligne.valeur]), [['Moyen de paiement attendu', 'Chèque']]);
  assert.equal(optionDebits, 'Non renseignée');
  const sansMoyen = sectionsIdentiteEmission({ ...piece, paiementMoyenAttendu: null, paiementIban: null, paiementBic: null, optionDebitsEmission: 'NON' });
  assert.deepEqual(sansMoyen.paiement?.map((ligne) => [ligne.libelle, ligne.valeur]), [['Moyen de paiement attendu', 'Non renseigné']]);
  assert.equal(sansMoyen.optionDebits, 'Non');
  // Virement copié sans IBAN ni BIC (critère 6, sans refus) : les deux lignes se lisent « Non renseigné ».
  const virementSansIban = sectionsIdentiteEmission({ ...piece, paiementMoyenAttendu: 'VIREMENT', paiementIban: null, paiementBic: null });
  assert.deepEqual(virementSansIban.paiement?.map((ligne) => [ligne.libelle, ligne.valeur]), [['Moyen de paiement attendu', 'Virement'], ['IBAN', 'Non renseigné'], ['BIC', 'Non renseigné']]);
  // Les DOM se lisent par leur nom (avis du 12-12-2026, P3 : code copié tel quel).
  assert.equal(sectionsIdentiteEmission({ ...piece, clientSiteCodePays: 'GP' }).client.find((ligne) => ligne.libelle === 'Pays')?.valeur, 'Guadeloupe');
  // Particulier : le type par son libellé.
  assert.equal(sectionsIdentiteEmission({ ...piece, clientTypeClient: 'PARTICULIER', clientSiren: null }).client[0].valeur, 'Particulier');
});

// Critère 7 et question Q4, option A : un avoir n'affiche aucun bloc paiement, même si sa pièce portait des colonnes de paiement ;
// il affiche les copies du client et l'option de son origine. Le titre nomme la pièce. Écarte : le bloc paiement de l'origine
// affiché sur l'avoir.
test('avoir : copies du client et option de l’origine, aucun bloc paiement ; titre « Identité à l’émission — Avoir … »', () => {
  const avoir: PieceAvecCopies = { ...FACTURE, id: 'a1', numero: 'AV-2026-0003', type: 'AVOIR', optionDebitsEmission: 'NON' };
  const { client, paiement, optionDebits } = sectionsIdentiteEmission(avoir);
  assert.equal(paiement, null);
  assert.equal(optionDebits, 'Non');
  assert.equal(client[0].valeur, 'B2B France');
  assert.equal(AUCUN_BLOC_PAIEMENT_AVOIR, 'Aucun bloc paiement sur un avoir.');
  assert.equal(titreIdentiteEmission(avoir), 'Identité à l’émission — Avoir AV-2026-0003');
  assert.equal(titreIdentiteEmission(FACTURE), 'Identité à l’émission — Facture FA-2026-0007');
});
