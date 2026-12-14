// Lot FE-2d-3c : contrôle « Données de la facture électronique » de « Prêt à facturer », signal du brouillon aligné sur le
// contrôle avant le numéro, SIRET de la société, `select` limité de la société, variante stricte de M-10 (cadrage FE-2d-3c du
// 14-12-2026, section 3, points 1, 2, 5 et 6 ; critères 1, 2, 4 et 5 de la section 5 ; corrections B3, B4, B5 option (a), N1,
// N2, N4, N5, N8 du contrôle de cohérence du cadrage). RI-1/K (critère 3 ; réponse de Nelson du 14-12-2026, « Oui, toute ligne
// K ») est éprouvé à part, dans fe2d3c-ri1k.test.mjs : aucun test de ce fichier n'en dépend, hors le texte de l'incohérence d'une
// ligne AE d'un particulier (réserve R-T de l'avis sur #899) (B1 du contrôle du cadrage ; aucune ligne K d'un client autre que
// « B2B UE », aucune ligne K d'un client sans numéro de TVA hors « B2B UE », aucun particulier avec une ligne K).
//
// Décisions appliquées :
//  - FE-2 Q1 A (réponse de Nelson du 06-12-2026), texte de l'option : « Les manques sont signalés sur le brouillon et dans
//    « Prêt à facturer ». Le refus avant le numéro n'agit que si un réglage de la société est activé (désactivé par défaut,
//    journalisé) ; le connecteur (FE-4) l'activera. » ;
//  - RI-1 : carte du 14-12-2026, réponse « Refus toujours actif » (15:00:36 UTC), appliquée par #896 : le signal RI-1 dit que
//    l'émission sera refusée ;
//  - M-10 (migration 20261213120000_lignes_unite_cas_tva_zero) et choix 8 de #837 ; note N3 de l'audit des droits de #837 : « la
//    variante stricte, un déclencheur à la sortie du brouillon, est à reprendre avec FE-2d, quand les copies deviendront
//    exigibles » ; B5 option (a) du contrôle du cadrage : copies égales à leur source du jour (les quatre colonnes du cas, ou
//    toutes nulles sans cas ; code d'unité « IS NOT DISTINCT FROM » celui de la correspondance) ; B3 : BROUILLON vers EMISE,
//    facture seulement, déclencheur placé après facture_identite_emetteur_emission.
// Choix par défaut, à confirmer, éprouvés tels quels (textes du code) : libellé et détail du contrôle de « Prêt à facturer »
// (un décompte des brouillons que le signal nomme, dont ceux dont l'émission sera refusée, sans numéro ni valeur ; B4), une
// seule phrase finale réglage activé (N5), texte « SIRET de la société » sans identifiant de l'EN16931 (N1), bouton « Voir les
// factures » (N4, éprouvé par le parcours E2E), messages techniques du déclencheur.
//
// Ce sont des tests de documents figés et de droits (règle 2 de la méthode) : chaque lecture est faite sans aucune écriture
// (empreinte de toute la base), chaque refus de la base est essayé dans une transaction annulée et laisse le brouillon intact,
// chaque émission admise garde ses montants au centime. Fichier propre au lot, sur sa base jetable copiée du modèle migré (banc
// de aides/facture-echeance.mjs) : il change le réglage de la société et compte tous les brouillons de la base (N9 du contrôle
// du cadrage). Sans TEST_DATABASE_URL, la partie HTTP s'annonce ignorée : un SKIP n'est pas une réussite. Les fonctions pures
// (etatSignalFactureElectronique, signalFactureElectronique, controleFactureElectroniqueDepuisEtats) sont appelées depuis le
// serveur compilé, sans base.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc, exact } from './aides/facture-echeance.mjs';
import { outilsFe2b } from './aides/lignes-tva-zero.mjs';

const TITRE_PUR = 'Lot FE-2d-3c : signal du brouillon aligné sur le contrôle avant le numéro, SIRET de la société et décompte de « Prêt à facturer » (fonctions pures du serveur compilé)';
const TITRE = 'Lot FE-2d-3c : contrôle « Données de la facture électronique » de « Prêt à facturer », signal réglage activé, SIRET et société lue, variante stricte de M-10 (déclencheur à la sortie du brouillon)';

// ---------------------------------------------------------------------------------------------------------------------------
// Textes (code du lot : signalFactureElectronique.ts et migration 20261214200000_copies_sortie_brouillon ; choix par défaut, à
// confirmer ; apostrophe typographique)
// ---------------------------------------------------------------------------------------------------------------------------
const PREFIXE = 'Données manquantes pour la facture électronique : ';
const PREFIXE_ECARTS = 'Incohérences pour la facture électronique : ';
const REFUSEE = ' (l’émission sera refusée)';
// N5 du contrôle du cadrage : une phrase finale au lieu d'une mention par donnée, réglage activé.
const PHRASE = 'L’émission sera refusée tant qu’elles demeurent (contrôle de la facture électronique avant le numéro activé).';
// N1 du contrôle du cadrage et N8 des montants de #894 (#895) : le SIRET, hors de la liste de l'EN16931, sans identifiant.
const SIRET = 'SIRET de la société';
// RI-1 : refus toujours actif (#896), le signal le dit (cadrage, section 3, point 2).
const RI1 = 'Mention obligatoire manquante : numéro de TVA intracommunautaire du client (BT-48), exigé pour une livraison intracommunautaire ou une prestation autoliquidée par un client d’un autre État membre ; l’émission sera refusée tant qu’il manque. À compléter : fiche du client.';
const INCOHERENCE = 'Catégorie de TVA incohérente : une ligne porte une autoliquidation, impossible pour un client particulier ; vérifiez le cas de TVA à 0 % de cette ligne.';
const QUI = {
  CLIENT: 'fiche du client',
  SOCIETE: 'réglages de la société (super administrateur)',
  UNITES: 'unités des lignes du brouillon et leur correspondance (« TVA à 0 % et unités », administration)',
};
const BT = {
  'BT-30': 'SIREN de la société (BT-30)',
  'BT-31': 'numéro de TVA intracommunautaire de la société (BT-31)',
  'BT-34': 'adresse de réception des statuts de la société (BT-34)',
  'BT-47': 'SIREN du client (BT-47)',
  'BT-49': 'adresse électronique de facturation du client (BT-49)',
  'BT-84': 'IBAN de la société (BT-84)',
};
const unite = (lignes) => `code d’unité ${lignes} (BT-130)`;
const BR_CO_17 = (taux) => `TVA du taux de ${taux} (BT-117) différente de plus de 0,01 € de la base multipliée par le taux (BR-CO-17)`;
const BR_O_11 = 'catégorie hors champ (O) mêlée à une autre catégorie de TVA dans la ventilation (BR-O-11)';
const BR_O_12 = 'catégorie hors champ (O) mêlée à des lignes d’une autre catégorie de TVA (BR-O-12)';
// Signal de FE-2d-3a, inchangé réglage désactivé (critère 2, second tiret) : « Données manquantes … : {données}. À compléter :
// {qui}. », la marque du refus après chaque donnée que l'émission refuse déjà.
const signalFe = (donnees, qui) => `${PREFIXE}${donnees.join(' ; ')}. À compléter : ${qui.join(' ; ')}.`;
// Signal réglage activé (critère 2, premier tiret, avec N5) : données sans marque, puis écarts, puis la phrase finale, puis qui
// complète (aucun « À compléter » pour un écart seul).
const signalActif = ({ donnees = [], ecarts = [], qui = [] }) => [
  ...(donnees.length ? [`${PREFIXE}${donnees.join(' ; ')}.`] : []),
  ...(ecarts.length ? [`${PREFIXE_ECARTS}${ecarts.join(' ; ')}.`] : []),
  PHRASE,
  ...(qui.length ? [`À compléter : ${qui.join(' ; ')}.`] : []),
].join(' ');

// Contrôle de « Prêt à facturer » (cadrage, section 3, point 1 ; N3 : clés de tout contrôle inchangées, `pret` défini ; N4 :
// lien vers /factures).
const CONTROLE = { cle: 'FACTURE_ELECTRONIQUE', libelle: 'Données de la facture électronique (brouillons)', route: '/factures' };
const CLES_CONTROLE = ['bloquant', 'cle', 'detail', 'libelle', 'pret', 'route'];
const reglage = (actif) => (actif ? 'Contrôle avant le numéro activé.' : 'Contrôle avant le numéro désactivé (écran Société).');
const detail = (actif, signales, refuses) => (signales === 0
  ? `${reglage(actif)} Aucun brouillon ne porte de signal de la facture électronique.`
  : `${reglage(actif)} ${signales} brouillon(s) portent un signal de la facture électronique, dont ${refuses} seront refusé(s) à l’émission tant que leur signal demeure ; le détail figure sur chaque brouillon.`);

// Messages du déclencheur (migration 20261214200000_copies_sortie_brouillon) et des gardes existantes qui le précèdent.
const DECL = {
  type: 'Une facture ne s’émet qu’avec la copie du type de client.',
  cas: 'Une facture ne s’émet qu’avec les copies du cas de TVA à 0 % de chaque ligne.',
  unite: 'Une facture ne s’émet qu’avec le code d’unité de la correspondance de chaque ligne.',
  identite: 'Une pièce ne s’émet qu’avec l’identité de l’émetteur figée.',
  transition: 'Transition de statut hors du cycle des pièces : BROUILLON → ANNULEE.',
};

// ---------------------------------------------------------------------------------------------------------------------------
// Sources de pièce pour les fonctions pures (forme SourcePiece de modeleCanonique.ts ; modèle : controle-fe2d3b.test.mjs)
// ---------------------------------------------------------------------------------------------------------------------------
const VENDEUR = {
  raisonSociale: 'TEST Vendeur FE-2d-3c', nomCommercial: null, siret: '73282932000074', siren: '732829320', tvaIntra: 'FR44732829320',
  adresseReceptionStatuts: '732829320_STATUTS', adresse: '1 place des Contrats', complementAdresse: null, codePostal: '14000', ville: 'Caen', codePays: 'FR',
};
const ACHETEUR = {
  raisonSociale: 'TEST Acheteur FE-2d-3c', typeClient: 'B2B_FRANCE', siren: '845845845', siret: '84584584500017', tvaIntra: 'FR12845845845',
  adresseFacturationElectronique: '845845845_FACTURES', adresse: '3 rue des Contrôles', complementAdresse: null, codePostal: '75011', ville: 'Paris', codePays: 'FR',
};
const LIEU_VIDE = { adresse: null, complementAdresse: null, codePostal: null, ville: null, codePays: null, texte: null };
const MENTIONS = { penalites: 'TEST pénalités FE-2d-3c', escompte: 'TEST pas d’escompte FE-2d-3c', indemniteForfaitaire: 'TEST indemnité FE-2d-3c' };
const ligneSource = (extra = {}) => ({
  ordre: 0, designation: 'TEST Maintenance FE-2d-3c', quantite: 1, prixUnitaireHt: 12.25, totalHt: 12.25, tauxTva: 10, uniteCode: 'HUR',
  tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null, echeance: null, ...extra,
});
// Brouillon d'un client « B2B France » complet : une ligne de 12,25 € à 10 %, TVA 1,23 € (arrondi de 1,225 « moitié vers le
// haut »). `ecart` : TVA posée à 1,25 € (écart de 0,02 €, BR-CO-17).
const source = ({ ecart = false, ...extra } = {}) => ({
  type: 'FACTURE', numero: null, origine: 'HORS_AFFAIRE',
  dateEmission: '2026-12-14', dateEcheance: '2027-01-13', referenceAchat: null, categorieOperation: 'S', optionDebits: 'NON',
  datePrestation: '2026-12-10', periodeDebut: null, periodeFin: null,
  totalHt: 12.25, totalTva: ecart ? 1.25 : 1.23, totalTtc: ecart ? 13.5 : 13.48,
  vendeur: { ...VENDEUR }, acheteur: { ...ACHETEUR }, lieu: { ...LIEU_VIDE },
  paiement: { moyen: null, iban: null, bic: null }, mentions: { ...MENTIONS }, factureOrigine: null,
  ventilation: [{ tauxTva: 10, totalHt: 12.25, totalTva: ecart ? 1.25 : 1.23 }],
  lignes: [ligneSource()],
  ...extra,
});
// Une ligne AE (autoliquidation), 50,00 € à 0 %, et sa ventilation : jointe à la ligne de 12,25 € à 10 %.
const avecAe = (extra = {}) => ({
  totalHt: 62.25, totalTva: 1.23, totalTtc: 63.48,
  ventilation: [{ tauxTva: 10, totalHt: 12.25, totalTva: 1.23 }, { tauxTva: 0, totalHt: 50, totalTva: 0 }],
  lignes: [ligneSource(), ligneSource({ ordre: 1, prixUnitaireHt: 50, totalHt: 50, tauxTva: 0, tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE' })],
  ...extra,
});

describe(TITRE_PUR, () => {
  let mc; let sig;
  before(async () => {
    mc = await import('../dist/src/domaines/factures/modeleCanonique.js');
    sig = await import('../dist/src/domaines/factures/signalFactureElectronique.js');
  });
  const brouillon = (s) => mc.modeleCanonique(s, { brouillon: true });
  const etat = (s, actif) => sig.etatSignalFactureElectronique(brouillon(s), actif);

  // Cadrage, section 3, point 2 et N5, N1 du contrôle du cadrage : textes du code, mot pour mot, apostrophe typographique ; aucun
  // ne porte de valeur ni de date d'obligation. Le signal RI-1 dit le refus (toujours actif depuis #896). Écarte le texte de
  // FE-2d-3a pour RI-1 (« … d’un autre État membre. À compléter : fiche du client. », muet sur le refus), une mention par donnée
  // réglage activé, un identifiant de l'EN16931 inventé pour le SIRET.
  test('textes : RI-1 dit que l’émission sera refusée ; préfixe des écarts, phrase finale du réglage activé, « SIRET de la société » ; apostrophe typographique', () => {
    assert.equal(sig.SIGNAL_RI1, RI1);
    assert.equal(sig.SIGNAL_INCOHERENCE_PARTICULIER, INCOHERENCE, 'incohérence d’un particulier : ligne AE seule depuis RI-1/K');
    assert.equal(sig.PREFIXE_SIGNAL_FE, PREFIXE);
    assert.equal(sig.PREFIXE_ECARTS_FE, PREFIXE_ECARTS);
    assert.equal(sig.SUFFIXE_REFUS, REFUSEE);
    assert.equal(sig.PHRASE_CONTROLE_ACTIVE, PHRASE);
    assert.equal(sig.SIRET_SOCIETE, SIRET);
    for (const texte of [RI1, PREFIXE_ECARTS, PHRASE, SIRET]) {
      assert.ok(!texte.includes('\''), `apostrophe droite : ${texte}`);
      assert.ok(!/\d{4}/.test(texte), `ni date ni valeur : ${texte}`);
    }
  });

  // Critère 2, second tiret : « désactivé, signal identique à #894/#896 ». Brouillon « B2B France » sans BT-34 ni BT-49, ligne sans
  // code d'unité : le texte de FE-2d-3a, mot pour mot ; la même pièce avec une TVA écartée de 0,02 € (BR-CO-17) : le même texte,
  // l'écart n'est pas nommé ; complète avec l'écart seul : aucun signal. SIREN du client absent (BT-47, que l'émission refuse
  // déjà) : marque « (l’émission sera refusée) » après lui seul, état « refus ». Lectures écartées : écarts signalés sans le
  // réglage ; phrase finale sans le réglage ; marque retirée sans le réglage ; état « refus » pour une donnée que l'émission
  // ne refuse pas.
  test('critère 2, réglage désactivé : le signal d’un brouillon « B2B France » est celui de FE-2d-3a, mot pour mot, sans écart du format ni phrase finale', () => {
    const incomplet = (extra = {}) => source({ vendeur: { ...VENDEUR, adresseReceptionStatuts: null }, acheteur: { ...ACHETEUR, adresseFacturationElectronique: null }, lignes: [ligneSource({ uniteCode: null })], ...extra });
    const attendu = signalFe([BT['BT-34'], BT['BT-49'], unite('de la ligne 1')], [QUI.SOCIETE, QUI.CLIENT, QUI.UNITES]);
    assert.deepEqual(etat(incomplet(), false), { texte: attendu, refus: false });
    assert.equal(sig.signalFactureElectronique(brouillon(incomplet())), attendu, 'réglage désactivé par défaut');
    assert.equal(sig.signalFactureElectronique(brouillon(incomplet({ ecart: true })), false), attendu, 'écart BR-CO-17 non nommé');
    assert.deepEqual(etat(source({ ecart: true }), false), { texte: null, refus: false }, 'pièce complète, écart seul : aucun signal');
    const sansSiren = source({ acheteur: { ...ACHETEUR, siren: null, siret: null, tvaIntra: null, adresseFacturationElectronique: null } });
    assert.deepEqual(etat(sansSiren, false), { texte: signalFe([`${BT['BT-47']}${REFUSEE}`, BT['BT-49']], [QUI.CLIENT]), refus: true });
  });

  // Critère 2, premier tiret, avec N5 du contrôle du cadrage (« une phrase finale au lieu d'une mention par donnée ») : réglage
  // activé, les données manquantes, sans marque, puis les écarts du format (BR-CO-17, BR-O-11, BR-O-12), puis la phrase finale,
  // puis qui complète ; un écart seul n'a pas de « À compléter » ; état « refus » dès qu'un signal existe. Lectures écartées : la
  // marque gardée sur une donnée (doublon de la phrase), la phrase absente, un écart omis, l'ordre inversé (écarts avant les
  // données, phrase après « À compléter »), un « refus » limité aux données que l'émission refusait déjà.
  test('critère 2, réglage activé : données manquantes sans marque, écarts BR-CO-17 et BR-O nommés, une phrase finale qui dit le refus, puis qui complète', () => {
    const incomplet = (extra = {}) => source({ vendeur: { ...VENDEUR, adresseReceptionStatuts: null }, acheteur: { ...ACHETEUR, adresseFacturationElectronique: null }, lignes: [ligneSource({ uniteCode: null })], ...extra });
    assert.deepEqual(etat(incomplet(), true), { texte: signalActif({ donnees: [BT['BT-34'], BT['BT-49'], unite('de la ligne 1')], qui: [QUI.SOCIETE, QUI.CLIENT, QUI.UNITES] }), refus: true });
    assert.equal(sig.signalFactureElectronique(brouillon(incomplet({ ecart: true })), true), signalActif({ donnees: [BT['BT-34'], BT['BT-49'], unite('de la ligne 1')], ecarts: [BR_CO_17('10 %')], qui: [QUI.SOCIETE, QUI.CLIENT, QUI.UNITES] }));
    assert.deepEqual(etat(source({ ecart: true }), true), { texte: `${PREFIXE_ECARTS}${BR_CO_17('10 %')}. ${PHRASE}`, refus: true }, 'écart seul');
    // BR-O-11 et BR-O-12 : une ligne à 10 % et une ligne hors champ (O), ventilation des deux.
    const melee = source({
      totalHt: 62.25, totalTva: 1.23, totalTtc: 63.48, ventilation: [{ tauxTva: 10, totalHt: 12.25, totalTva: 1.23 }, { tauxTva: 0, totalHt: 50, totalTva: 0 }],
      lignes: [ligneSource(), ligneSource({ ordre: 1, prixUnitaireHt: 50, totalHt: 50, tauxTva: 0, tvaCategorie: 'O', tvaMotifCode: 'VATEX-EU-O' })],
    });
    assert.equal(sig.signalFactureElectronique(brouillon(melee), true), `${PREFIXE_ECARTS}${BR_O_11} ; ${BR_O_12}. ${PHRASE}`);
    assert.equal(sig.signalFactureElectronique(brouillon(melee), false), null, 'réglage désactivé : aucun écart nommé');
    // Le SIREN du client (BT-47), que l'émission refuse déjà : sans marque, réglage activé (une seule phrase).
    const sansSiren = source({ acheteur: { ...ACHETEUR, siren: null, siret: null, tvaIntra: null, adresseFacturationElectronique: null } });
    const texte = sig.signalFactureElectronique(brouillon(sansSiren), true);
    assert.equal(texte, signalActif({ donnees: [BT['BT-47'], BT['BT-49']], qui: [QUI.CLIENT] }));
    assert.ok(!texte.includes(REFUSEE), 'aucune marque par donnée');
    assert.deepEqual(etat(source(), true), { texte: null, refus: false }, 'brouillon complet sans écart : aucun signal');
  });

  // Cadrage, section 3, point 6 (N-4 de l'avis et N8 des montants de #894, #895) : « le signal B2B France ajoute « SIRET de la
  // société (l'émission sera refusée) » quand il manque » ; N1 du contrôle du cadrage : hors de la liste de l'EN16931, sans
  // identifiant. Société sans SIRET (nul ou vide), tout le reste complet : réglage désactivé, la donnée marquée, qui complète
  // (super administrateur), état « refus » ; activé, sans marque, la phrase finale. Avec BT-34 aussi absent, le SIRET suit la
  // liste de l'EN16931 et « réglages de la société » n'est dit qu'une fois. Autres types de client (sans ligne K ni AE) : aucun
  // signal. Lectures écartées : SIRET non nommé (N8), un identifiant inventé (« (BT-29) »), SIRET nommé pour tout type, qui
  // complète répété.
  test('SIRET de la société : nommé sur le brouillon « B2B France » quand il manque, marqué « (l’émission sera refusée) » réglage désactivé, sous la phrase finale réglage activé ; jamais pour un autre type', () => {
    for (const siret of [null, '', '   ']) {
      const sansSiret = source({ vendeur: { ...VENDEUR, siret } });
      assert.deepEqual(etat(sansSiret, false), { texte: signalFe([`${SIRET}${REFUSEE}`], [QUI.SOCIETE]), refus: true }, `SIRET ${JSON.stringify(siret)}, réglage désactivé`);
      assert.deepEqual(etat(sansSiret, true), { texte: signalActif({ donnees: [SIRET], qui: [QUI.SOCIETE] }), refus: true }, `SIRET ${JSON.stringify(siret)}, réglage activé`);
    }
    const sansSiretNiBt34 = source({ vendeur: { ...VENDEUR, siret: null, adresseReceptionStatuts: null }, acheteur: { ...ACHETEUR, adresseFacturationElectronique: null } });
    assert.equal(sig.signalFactureElectronique(brouillon(sansSiretNiBt34)), signalFe([BT['BT-34'], BT['BT-49'], `${SIRET}${REFUSEE}`], [QUI.SOCIETE, QUI.CLIENT]));
    for (const typeClient of ['B2B_UE', 'B2B_HORS_UE', 'ENTITE_PUBLIQUE', 'ASSOCIATION', 'PARTICULIER', null]) {
      const autre = source({ vendeur: { ...VENDEUR, siret: null }, acheteur: { ...ACHETEUR, typeClient, siren: typeClient === 'PARTICULIER' ? null : ACHETEUR.siren, tvaIntra: null } });
      for (const actif of [false, true]) assert.deepEqual(etat(autre, actif), { texte: null, refus: false }, `${typeClient}, réglage ${actif}`);
    }
    assert.ok(!sig.signalFactureElectronique(brouillon(source({ vendeur: { ...VENDEUR, siret: null } }))).includes('BT-'), 'aucun identifiant pour le SIRET');
  });

  // Cadrage, section 3, point 2 : « le signal RI-1 dit que l'émission sera refusée (refus toujours actif) » ; il ne dépend pas du
  // réglage, et un client « B2B UE » n'est pas soumis aux écarts (B2 de FE-2d-3b). Client « B2B UE » avec une ligne AE sans numéro
  // de TVA, TVA de la ligne à 10 % écartée de 0,02 € : RI-1 seul, état « refus », réglage désactivé et activé. Particulier avec une
  // ligne AE : l'incohérence, sans refus, dans les deux états. Pièce émise : rien. Lectures écartées : RI-1 muet sur le refus, des
  // écarts ou la phrase finale ajoutés à un « B2B UE », un refus annoncé pour un particulier en AE, un signal sur une pièce émise.
  test('RI-1 et particulier : « B2B UE » en AE sans numéro de TVA, RI-1 seul qui dit le refus, réglage désactivé ou activé ; particulier en AE, l’incohérence sans refus ; pièce émise sans signal', () => {
    const ue = source(avecAe({ acheteur: { ...ACHETEUR, typeClient: 'B2B_UE', siren: null, siret: null, tvaIntra: null, adresseFacturationElectronique: null, codePays: 'DE' }, totalTva: 1.25, totalTtc: 63.5, ventilation: [{ tauxTva: 10, totalHt: 12.25, totalTva: 1.25 }, { tauxTva: 0, totalHt: 50, totalTva: 0 }] }));
    const particulier = source(avecAe({ acheteur: { ...ACHETEUR, typeClient: 'PARTICULIER', siren: null, siret: null, tvaIntra: null, adresseFacturationElectronique: null } }));
    for (const actif of [false, true]) {
      assert.deepEqual(etat(ue, actif), { texte: RI1, refus: true }, `« B2B UE », réglage ${actif}`);
      assert.deepEqual(etat(particulier, actif), { texte: INCOHERENCE, refus: false }, `particulier en AE, réglage ${actif}`);
      for (const s of [ue, particulier, source({ vendeur: { ...VENDEUR, siret: null }, acheteur: { ...ACHETEUR, adresseFacturationElectronique: null } })]) {
        assert.deepEqual(sig.etatSignalFactureElectronique(mc.modeleCanonique({ ...s, numero: 'F2026-0042' }, { brouillon: false }), actif), { texte: null, refus: false }, `pièce émise, réglage ${actif}`);
      }
    }
    assert.deepEqual(etat({ ...ue, acheteur: { ...ue.acheteur, tvaIntra: 'DE123456789' } }, true), { texte: null, refus: false }, 'numéro de TVA saisi');
  });

  // B4 du contrôle du cadrage et cadrage, section 3, point 1 : « Prêt à facturer » compte exactement les brouillons que le signal
  // nomme (texte non nul), dont ceux dont l'émission sera refusée (état « refus » d'un signal) ; non bloquant, `pret` vrai sans
  // brouillon signalé ; libellé, route vers /factures, clés de tout contrôle (N3) ; le réglage est dit dans le détail ; aucune
  // valeur ni aucun texte de signal n'est recopié. États : un brouillon sans signal, un signalé sans refus, un signalé avec refus,
  // et un état « refus » sans texte (jamais produit par le signal), qui ne compte pas. Lectures écartées : un décompte des refus
  // sans texte, un contrôle bloquant, un `pret` faux sans brouillon signalé, un détail qui citerait un signal.
  test('décompte de « Prêt à facturer » : brouillons signalés, dont ceux qui seront refusés à l’émission ; non bloquant, sans valeur ; réglage dit dans le détail', () => {
    for (const actif of [false, true]) {
      const vide = sig.controleFactureElectroniqueDepuisEtats([], actif);
      assert.deepEqual(Object.keys(vide).sort(), CLES_CONTROLE);
      assert.deepEqual(vide, { ...CONTROLE, bloquant: false, pret: true, detail: detail(actif, 0, 0) }, `aucun brouillon, réglage ${actif}`);
      const etats = [
        { texte: null, refus: false },
        { texte: `${PREFIXE}${BT['BT-49']}. À compléter : 845845845 (valeur fictive).`, refus: false },
        { texte: RI1, refus: true },
        { texte: null, refus: true },
      ];
      const controle = sig.controleFactureElectroniqueDepuisEtats(etats, actif);
      assert.deepEqual(controle, { ...CONTROLE, bloquant: false, pret: false, detail: detail(actif, 2, 1) }, `réglage ${actif}`);
      assert.ok(!JSON.stringify(controle).includes('845845845') && !controle.detail.includes('BT-'), 'aucun texte de signal recopié');
      assert.equal(sig.controleFactureElectroniqueDepuisEtats([{ texte: INCOHERENCE, refus: false }], actif).detail, detail(actif, 1, 0), 'signalé sans refus');
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// HTTP sur PostgreSQL jetable
// ---------------------------------------------------------------------------------------------------------------------------
if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe2d3c');
    const o = outilsFe2b(b);
    let annee;
    let identiteFigee;
    // SIRET du banc : 73282932000074, d'où le SIREN 732829320.
    const SIRET_BANC = '73282932000074';
    const SIREN_SOCIETE = '732829320';
    const SOCIETE_COMPLETE = {
      raisonSociale: 'TEST Émetteur K-1b-1', siret: SIRET_BANC, adresse: '1 place des Contrats', codePostal: '14000', ville: 'Caen', codePays: 'FR',
      siren: SIREN_SOCIETE, tvaIntra: `FR44${SIREN_SOCIETE}`, adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS`, optionDebits: false, moyenPaiementAttendu: null, iban: '', bic: '',
    };
    const regler = (champs) => b.ok(b.appeler('put', '/company', champs));
    const controle = (valeur) => regler({ controleFactureElectronique: valeur });
    // Réglage activé le temps d'un parcours, puis désactivé, même en cas d'échec : un test ne lit jamais l'état laissé par un autre.
    const avecControle = async (parcours) => {
      await controle(true);
      try { await parcours(); } finally { await controle(false); }
    };
    let uniteHeure; let uniteForfait;

    before(async () => {
      annee = Number(b.jour.slice(0, 4));
      uniteHeure = o.unite('heure FE-2d-3c');
      uniteForfait = o.unite('forfait FE-2d-3c');
      await o.creerCorrespondance(uniteHeure, 'HUR');
      await o.creerCorrespondance(uniteForfait, 'C62');
      await regler(SOCIETE_COMPLETE);
      // Une première facture émise par l'API fige l'identité de l'émetteur, que les essais SQL du déclencheur reprennent ; elle ne
      // laisse aucun brouillon.
      const premiere = await o.brouillon([{ designation: 'TEST FE-2d-3c première', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20, unite: uniteHeure }]);
      await b.emise(premiere.id);
      identiteFigee = (await b.sql.query('SELECT "identiteEmetteurId" FROM "Facture" WHERE "id" = $1', [premiere.id])).rows[0].identiteEmetteurId;
      assert.ok(identiteFigee);
    });

    // --- Clients (modèle : controle-fe2d3b.test.mjs) ---
    const clientDe = async (typeClient, { siren = false, tva = null, bt49 = false, codePays = 'FR', libelle = typeClient } = {}) => {
      let client;
      for (let essai = 1; ; essai += 1) {
        const s = siren ? b.sirenLibre() : null;
        const corps = {
          raisonSociale: `TEST FE-2d-3c ${libelle} ${b.suffixe()}`, typeClient,
          ...(s ? { siren: s } : {}), ...(tva ? { tvaIntra: tva(s) } : {}), ...(bt49 ? { adresseFacturationElectronique: s } : {}),
        };
        const res = await b.appeler('post', '/clients', corps);
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        client = res.body;
        break;
      }
      await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: `TEST Facturation ${libelle}`, adresse: '5 rue du Contrôle', codePostal: '14000', ville: 'Caen', codePays, estSiteFacturation: true }), 201);
      return client;
    };
    const complet = (libelle) => clientDe('B2B_FRANCE', { siren: true, bt49: true, libelle });
    const modifierClient = (client, corps) => b.ok(b.appeler('put', `/clients/${client.id}`, corps));

    // --- Brouillons hors affaire ---
    const L = (extra = {}) => ({ designation: `TEST FE-2d-3c ligne ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20, ...extra });
    const brouillon = (client, lignes = [L({ unite: uniteHeure })], auth = b.par('SA')) => o.brouillon(lignes, auth, client);
    const lignesDe = async (id) => (await b.sql.query('SELECT "id", "ordre" FROM "FactureLigne" WHERE "factureId" = $1 ORDER BY "ordre"', [id])).rows;
    const piece = async (id) => (await b.sql.query(`SELECT "statut", "type", "numero", "identiteEmetteurId", "clientTypeClient", "totalHt"::text, "totalTva"::text, "totalTtc"::text
      FROM "Facture" WHERE "id" = $1`, [id])).rows[0];
    const ventilation = async (id) => (await b.sql.query('SELECT "tauxTva"::text, "totalHt"::text, "totalTva"::text, "totalTtc"::text FROM "FactureVentilationTva" WHERE "factureId" = $1 ORDER BY "tauxTva" DESC', [id])).rows;
    // BR-CO-17 : ventilation et totaux du brouillon posés en SQL, cohérents entre eux, lignes inchangées (modèle : controle-fe2d3b).
    const poserTva = async (id, tva) => {
      for (const [taux, montant] of Object.entries(tva)) {
        const maj = await b.sql.query('UPDATE "FactureVentilationTva" SET "totalTva" = $3::numeric, "totalTtc" = "totalHt" + $3::numeric WHERE "factureId" = $1 AND "tauxTva" = $2::numeric', [id, taux, montant]);
        assert.equal(maj.rowCount, 1, `ventilation à ${taux} % du brouillon ${id}`);
      }
      await b.sql.query(`UPDATE "Facture" SET "totalTva" = (SELECT sum("totalTva") FROM "FactureVentilationTva" WHERE "factureId" = $1),
        "totalTtc" = "totalHt" + (SELECT sum("totalTva") FROM "FactureVentilationTva" WHERE "factureId" = $1) WHERE "id" = $1 AND "statut" = 'BROUILLON'`, [id]);
    };
    // Brouillon d'une ligne de 12,25 € à 10 % (base × taux = 1,225 €, attendu 1,23 €), TVA posée à 1,25 € (écart de 0,02 €).
    const brouillonEcart = async (client, auth = b.par('SA')) => {
      const p = await brouillon(client, [L({ prixUnitaireHt: 12.25, tauxTva: 10, unite: uniteHeure })], auth);
      assert.deepEqual(await ventilation(p.id), [{ tauxTva: '10.00', totalHt: '12.25', totalTva: '1.23', totalTtc: '13.48' }], 'ventilation calculée par la route');
      await poserTva(p.id, { 10: '1.25' });
      return p;
    };

    // --- Lectures sans écriture ---
    // Liste complète des factures lue par `code`, sans écriture : le signal de chaque pièce.
    const liste = (code = 'SA') => b.sansEcriture(() => b.appeler('get', '/factures', undefined, b.par(code)), 200, `liste des factures, ${code}`);
    const signaux = async (ids, code = 'SA') => {
      const pieces = await liste(code);
      return Object.fromEntries(ids.map((id) => {
        const p = pieces.find((f) => f.id === id);
        assert.ok(p, `${id} absente de la liste lue par ${code}`);
        return [id, p.signalFactureElectronique];
      }));
    };
    const signal = async (id, code = 'SA') => (await signaux([id], code))[id];
    // Diagnostic de « Prêt à facturer » lu par `code`, sans écriture ; son contrôle FACTURE_ELECTRONIQUE, présent une fois.
    const diagnostic = async (code = 'SA') => {
      const d = await b.sansEcriture(() => b.appeler('get', '/facturation/prete-a-facturer', undefined, b.par(code)), 200, `Prêt à facturer, ${code}`);
      const trouves = d.controles.filter((c) => c.cle === CONTROLE.cle);
      assert.equal(trouves.length, 1, `un contrôle ${CONTROLE.cle} : ${JSON.stringify(d.controles.map((c) => c.cle))}`);
      for (const c of d.controles) assert.deepEqual(Object.keys(c).sort(), CLES_CONTROLE, `clés du contrôle ${c.cle} (N3)`);
      return { pret: d.pret, controles: d.controles, fe: trouves[0] };
    };
    // B4 : décompte tiré du signal de la liste (même fonction) : brouillons au signal non nul, dont ceux qui disent le refus.
    const decompteDuSignal = async () => {
      const brouillons = (await liste()).filter((f) => f.statut === 'BROUILLON');
      const signales = brouillons.filter((f) => f.signalFactureElectronique !== null);
      return { signales: signales.length, refuses: signales.filter((f) => /émission sera refusée/i.test(f.signalFactureElectronique)).length };
    };
    // Le contrôle lu, exact, pour le réglage `actif` et le décompte `{ signales, refuses }`.
    const controleAttendu = (actif, { signales, refuses }) => ({ ...CONTROLE, bloquant: false, pret: signales === 0, detail: detail(actif, signales, refuses) });

    // Essai SQL de la sortie du brouillon, dans une transaction toujours annulée (b.essaiSql) : `avant` (lignes modifiées sur le
    // brouillon), puis la mise à jour de la facture, avec l'identité figée de la base et la copie du type `typeClient` (nulle si
    // `null`). Rend le message de PostgreSQL, ou null si l'instruction passe (les contrôles différés, au COMMIT, ne sont pas joués :
    // la transaction est annulée). Le brouillon est relu intact ensuite.
    const sortieSql = async (id, { typeClient = 'B2B_FRANCE', statut = 'EMISE', identite = true, avant = [] } = {}) => {
      const etatAvant = await piece(id);
      const erreur = await b.essaiSql([
        ...avant,
        [`UPDATE "Facture" SET "statut" = $2, "numero" = $3, "annee" = $4, "emisLe" = now(), "identiteEmetteurId" = $5, "clientTypeClient" = $6 WHERE "id" = $1`,
          [id, statut, `TEST-FE2D3C-${randomUUID()}`, annee, identite ? identiteFigee : null, typeClient]],
      ], { immediat: false });
      assert.deepEqual(await piece(id), etatAvant, 'transaction annulée : brouillon intact');
      return erreur?.message ?? null;
    };
    const copiesLigne = (ligneId, { tvaCategorie = null, tvaMotifCode = null, tvaMotifTexte = null, tvaMention = null, uniteCode = null } = {}) => [
      'UPDATE "FactureLigne" SET "tvaCategorie" = $2, "tvaMotifCode" = $3, "tvaMotifTexte" = $4, "tvaMention" = $5, "uniteCode" = $6 WHERE "id" = $1',
      [ligneId, tvaCategorie, tvaMotifCode, tvaMotifTexte, tvaMention, uniteCode],
    ];
    const copiesDuCas = (cas) => ({ tvaCategorie: cas.tvaCategorie, tvaMotifCode: cas.tvaMotifCode, tvaMotifTexte: cas.tvaMotifTexte, tvaMention: cas.tvaMention });

    // -------------------------------------------------------------------------------------------------------------------------
    // Critère 1 : contrôle « Données de la facture électronique » de « Prêt à facturer »
    // -------------------------------------------------------------------------------------------------------------------------

    // Cadrage, section 3, point 1 et critère 1 : la route (administration, inchangée) porte le contrôle FACTURE_ELECTRONIQUE, non
    // bloquant, qui dit le réglage ; base propre, sans brouillon (la facture du `before` est émise) : aucun brouillon signalé, `pret`
    // du contrôle vrai. Chaque compte de l'administration lit le même contrôle, sans écriture. Écarte un contrôle absent, bloquant,
    // réservé à un compte, ou qui compterait une pièce émise.
    test('critère 1 : « Prêt à facturer » porte le contrôle FACTURE_ELECTRONIQUE, non bloquant, réglage désactivé, sans brouillon signalé ; lu de même par chaque compte de l’administration', async () => {
      for (const code of ADMINISTRATION) {
        const { fe } = await diagnostic(code);
        assert.deepEqual(fe, controleAttendu(false, { signales: 0, refuses: 0 }), `lu par ${code}`);
      }
      assert.deepEqual(await decompteDuSignal(), { signales: 0, refuses: 0 });
    });

    // Critère 1 et B4 : « réglage désactivé, n brouillon(s) B2B France signalé(s) ; activé, refusé(s) à l'émission ; brouillons
    // RI-1 comptés ; aucun effet sur pret ». Brouillons créés, chacun par la route :
    //  a. « B2B France » complet : aucun signal ;
    //  b. « B2B France » sans BT-49, créé par l'assistante technique (tous les brouillons sont comptés, cadrage, point 1) ;
    //  c. « B2B France » complet, TVA écartée de 0,02 € posée en SQL (BR-CO-17) ;
    //  d. « B2B UE » avec une ligne AE sans numéro de TVA (RI-1) ;
    //  e. particulier avec une ligne AE (incohérence, sans refus) ;
    //  f. « B2B hors UE » sans unité ni BT-49 : aucun signal ;
    //  g. « B2B France » sans SIREN du client (BT-47, que l'émission refuse déjà).
    // Attendus : réglage désactivé, 4 signalés (b, d, e, g) dont 2 refusés (d, g) ; activé, 5 signalés (b, c, d, e, g) dont 4
    // refusés (b, c, d, g). Lectures écartées, chacune donnant un autre nombre : « B2B France » seuls comptés (2 dont 1, puis 3
    // dont 3) ; RI-1 seul compté comme refusé (1, puis 1) ; écarts comptés sans le réglage (5 signalés) ; brouillons de
    // l'assistante exclus (3, puis 4) ; incohérence du particulier non comptée (3, puis 4). Le même décompte se lit du signal de
    // la liste (B4) ; `pret` du diagnostic ne change pas, alors que le contrôle n'est pas prêt.
    test('critère 1 : réglage désactivé, 4 brouillons signalés dont 2 refusés ; activé, 5 dont 4 refusés (écart BR-CO-17 posé en SQL, brouillon de l’assistante, RI-1, particulier) ; même décompte que le signal ; `pret` inchangé', async () => {
      const depart = await diagnostic();
      const base = await decompteDuSignal();
      assert.deepEqual(depart.fe, controleAttendu(false, base), 'départ');
      const casAE = await o.creerCas('AE');
      await brouillon(await complet('critère 1 a'));
      const b49 = await clientDe('B2B_FRANCE', { siren: true, libelle: 'critère 1 b' });
      const pb = await brouillon(b49, [L({ unite: uniteHeure })], b.par('AT'));
      const pc = await brouillonEcart(await complet('critère 1 c'));
      const ue = await clientDe('B2B_UE', { codePays: 'DE', libelle: 'critère 1 d' });
      const pd = await brouillon(ue, [L({ tauxTva: 0, casTvaZeroId: casAE.id, unite: uniteHeure })]);
      const particulier = await clientDe('PARTICULIER', { libelle: 'critère 1 e' });
      const pe = await brouillon(particulier, [L({ unite: uniteHeure }), L({ tauxTva: 0, casTvaZeroId: casAE.id, unite: uniteHeure })]);
      await brouillon(await clientDe('B2B_HORS_UE', { codePays: 'CH', libelle: 'critère 1 f' }), [L()]);
      const pg = await brouillon(await clientDe('B2B_FRANCE', { libelle: 'critère 1 g' }));
      const lus = await signaux([pb.id, pc.id, pd.id, pe.id, pg.id]);
      assert.deepEqual([lus[pb.id] !== null, lus[pc.id], lus[pd.id], lus[pe.id]], [true, null, RI1, INCOHERENCE], 'signaux, réglage désactivé');
      assert.match(lus[pg.id], /SIREN du client \(BT-47\) \(l’émission sera refusée\)/);
      const attenduDesactive = { signales: base.signales + 4, refuses: base.refuses + 2 };
      assert.deepEqual(await decompteDuSignal(), attenduDesactive, 'B4 : décompte du signal, réglage désactivé');
      const autres = (lu) => lu.controles.filter((c) => c.cle !== CONTROLE.cle);
      const desactive = await diagnostic();
      for (const code of ADMINISTRATION) {
        const lu = await diagnostic(code);
        assert.deepEqual(lu.fe, controleAttendu(false, attenduDesactive), `réglage désactivé, lu par ${code}`);
        assert.equal(lu.pret, depart.pret, `pret inchangé, lu par ${code}`);
      }
      await avecControle(async () => {
        const attenduActive = { signales: base.signales + 5, refuses: base.refuses + 4 };
        assert.deepEqual(await decompteDuSignal(), attenduActive, 'B4 : décompte du signal, réglage activé');
        assert.match(await signal(pc.id), /BR-CO-17/, 'écart nommé, réglage activé');
        for (const code of ADMINISTRATION) {
          const lu = await diagnostic(code);
          assert.deepEqual(lu.fe, controleAttendu(true, attenduActive), `réglage activé, lu par ${code}`);
          assert.equal(lu.pret, depart.pret, `pret inchangé, réglage activé, lu par ${code}`);
          // Les autres contrôles ne changent pas avec le réglage.
          assert.deepEqual(autres(lu), autres(desactive), `autres contrôles, ${code}`);
        }
      });
      // Complété (BT-49 saisi), le brouillon b sort du décompte.
      await modifierClient(b49, { adresseFacturationElectronique: b49.siren });
      assert.deepEqual((await diagnostic()).fe, controleAttendu(false, { signales: attenduDesactive.signales - 1, refuses: attenduDesactive.refuses }), 'brouillon b complété');
    });

    // Cadrage, section 3, point 1 : « sans valeur ni numéro de pièce ». Brouillons signalés de clients nommés, au SIREN connu, avec
    // des montants : ni identifiant de pièce, ni raison sociale, ni SIREN, ni montant, ni numéro de facture, ni texte de signal
    // dans le contrôle ; le détail n'a d'autres chiffres que les deux décomptes. Écarte un détail qui listerait les brouillons.
    test('critère 1 : le contrôle ne porte ni numéro, ni identifiant, ni nom de client, ni SIREN, ni montant : seulement les décomptes', async () => {
      const client = await clientDe('B2B_FRANCE', { siren: true, libelle: 'sans valeur' });
      const p = await brouillon(client, [L({ prixUnitaireHt: 1234.56 })]);
      const emise = await b.emise((await brouillon(await complet('sans valeur émise'))).id);
      for (const actif of [false, true]) {
        await controle(actif);
        try {
          const { fe } = await diagnostic();
          const texte = JSON.stringify(fe);
          for (const valeur of [p.id, client.id, client.raisonSociale, client.siren, emise.numero, `F${annee}-`, '1234', '1 234', 'BT-', 'À compléter', SIREN_SOCIETE]) assert.ok(!texte.includes(valeur), `${valeur} absent du contrôle, réglage ${actif}`);
          const { signales, refuses } = await decompteDuSignal();
          assert.equal(fe.detail, detail(actif, signales, refuses));
          assert.deepEqual(fe.detail.match(/\d+/g), [String(signales), String(refuses)], 'seuls chiffres : les décomptes');
        } finally {
          await controle(false);
        }
      }
    });

    // Critère 1 : « autres comptes : 403 comme avant » (route réservée à l'administration, requireAdmin). Assistantes techniques et
    // autres types de compte : 403 au message exact ; clé d'intégration (tous les scopes) et appel sans session : 401 ; rien
    // d'écrit, réglage désactivé et activé (un brouillon signalé dans la base). Écarte une route ouverte à l'assistante technique
    // (qui émet pourtant des brouillons) ou à une clé.
    test('critère 1 : les assistantes techniques et les autres comptes reçoivent 403, une clé d’intégration et un appel sans session 401, sans rien écrire', async () => {
      await brouillon(await clientDe('B2B_FRANCE', { siren: true, libelle: 'droits' }), [L()], b.par('AT'));
      const cle = await o.cleIntegration();
      for (const actif of [false, true]) {
        await controle(actif);
        try {
          for (const code of [...ASSISTANTES, ...AUTRES_TYPES]) {
            await b.refuse(() => b.appeler('get', '/facturation/prete-a-facturer', undefined, b.par(code)), 403, 'Accès réservé aux administrateurs', `${code}, réglage ${actif}`);
          }
          await b.refuse(() => b.appeler('get', '/facturation/prete-a-facturer', undefined, b.entete(cle.apiKey)), 401, REFUS.session, `clé d’intégration, réglage ${actif}`);
          await b.refuse(() => b.appeler('get', '/facturation/prete-a-facturer', undefined, null), 401, REFUS.authentification, `sans session, réglage ${actif}`);
        } finally {
          await controle(false);
        }
      }
    });

    // -------------------------------------------------------------------------------------------------------------------------
    // Critère 2 : signal du brouillon aligné sur le contrôle
    // -------------------------------------------------------------------------------------------------------------------------

    // Critère 2 : « Réglage activé : le signal d'un brouillon « B2B France » incomplet marque chaque donnée « (l'émission sera
    // refusée) » et nomme un écart BR-CO-17 posé en SQL ; désactivé, signal identique à #894/#896 » (N5 : une phrase finale).
    // Brouillons : p1 sans BT-49 ni unité, de l'assistante technique ; p2 complet, TVA écartée de 0,02 € posée en SQL ; p3 complet,
    // une ligne à 20 % et une ligne hors champ (BR-O-11, BR-O-12, par la route). Désactivé : p1 au texte de FE-2d-3a, p2 et p3 sans
    // signal ; activé : la phrase finale, les écarts nommés, lus de même par chaque compte de l'administration et par l'assistante
    // (son brouillon) ; désactivé de nouveau : les textes du départ. Le signal annonce ce que fait l'émission : réglage activé, p2
    // est refusé (409) sans rien écrire. Lectures écartées : un signal figé au premier calcul, un écart nommé sans le réglage, une
    // marque par donnée en plus de la phrase, un signal différent selon le compte.
    test('critère 2 : réglage activé, le signal d’un brouillon « B2B France » incomplet finit par la phrase du refus et nomme l’écart BR-CO-17 posé en SQL et les écarts BR-O ; désactivé, il est celui de FE-2d-3a', async () => {
      const casO = await o.creerCas('O');
      const client = await clientDe('B2B_FRANCE', { siren: true, libelle: 'critère 2' });
      const p1 = await brouillon(client, [L()], b.par('AT'));
      const pro = await complet('critère 2 complet');
      const p2 = await brouillonEcart(pro);
      const p3 = await brouillon(pro, [L({ unite: uniteHeure }), L({ tauxTva: 0, casTvaZeroId: casO.id, unite: uniteHeure })]);
      const desactive = { [p1.id]: signalFe([BT['BT-49'], unite('de la ligne 1')], [QUI.CLIENT, QUI.UNITES]), [p2.id]: null, [p3.id]: null };
      const active = {
        [p1.id]: signalActif({ donnees: [BT['BT-49'], unite('de la ligne 1')], qui: [QUI.CLIENT, QUI.UNITES] }),
        [p2.id]: signalActif({ ecarts: [BR_CO_17('10 %')] }),
        [p3.id]: signalActif({ ecarts: [BR_O_11, BR_O_12] }),
      };
      const ids = [p1.id, p2.id, p3.id];
      for (const code of ADMINISTRATION) assert.deepEqual(await signaux(ids, code), desactive, `réglage désactivé, lu par ${code}`);
      await avecControle(async () => {
        for (const code of ADMINISTRATION) assert.deepEqual(await signaux(ids, code), active, `réglage activé, lu par ${code}`);
        for (const code of ASSISTANTES) assert.equal(await signal(p1.id, code), active[p1.id], `réglage activé, lu par ${code}`);
        await b.refuse(() => b.emettre(p2.id), 409, `Contrôle de la facture électronique : émission refusée, incohérences : ${BR_CO_17('10 %')}.`, 'émission de p2, réglage activé');
      });
      assert.deepEqual(await signaux(ids), desactive, 'réglage désactivé de nouveau');
      for (const code of ASSISTANTES) assert.equal(await signal(p1.id, code), desactive[p1.id], `réglage désactivé, lu par ${code}`);
    });

    // Cadrage, section 3, point 6 (N-4 de l'avis et N8 des montants de #894, #895 ; N1 du contrôle du cadrage) : la société sans
    // SIRET, le brouillon d'un client « B2B France » complet porte « SIRET de la société (l’émission sera refusée) », qui complète
    // (super administrateur), réglage désactivé ; activé, sous la phrase finale. Le SIRET rétabli, le signal disparaît. Un
    // brouillon d'un client « B2B hors UE » n'a aucun signal. Le brouillon compte parmi les refusés de « Prêt à facturer », réglage
    // désactivé. Écarte un SIRET non nommé (l'émission le refuse pourtant), un signal figé, un SIRET nommé pour tout type.
    test('SIRET : la société sans SIRET, le brouillon d’un client « B2B France » complet nomme « SIRET de la société (l’émission sera refusée) » et compte parmi les refusés de « Prêt à facturer » ; rétabli, le signal disparaît', async () => {
      const pro = await brouillon(await complet('SIRET'));
      const horsUe = await brouillon(await clientDe('B2B_HORS_UE', { codePays: 'CH', libelle: 'SIRET hors UE' }));
      assert.deepEqual(await signaux([pro.id, horsUe.id]), { [pro.id]: null, [horsUe.id]: null }, 'SIRET présent');
      const avant = await decompteDuSignal();
      await regler({ siret: '' });
      try {
        assert.equal((await b.ok(b.appeler('get', '/company'))).siret ?? '', '', 'SIRET retiré des réglages');
        assert.deepEqual(await signaux([pro.id, horsUe.id]), { [pro.id]: signalFe([`${SIRET}${REFUSEE}`], [QUI.SOCIETE]), [horsUe.id]: null });
        const sansSiret = await decompteDuSignal();
        assert.ok(sansSiret.signales >= avant.signales + 1 && sansSiret.refuses >= avant.refuses + 1, 'au moins ce brouillon compté signalé et refusé');
        assert.deepEqual((await diagnostic()).fe, controleAttendu(false, sansSiret));
        await avecControle(async () => {
          assert.equal(await signal(pro.id), signalActif({ donnees: [SIRET], qui: [QUI.SOCIETE] }));
        });
      } finally {
        await regler({ siret: SIRET_BANC });
      }
      assert.deepEqual(await signaux([pro.id, horsUe.id]), { [pro.id]: null, [horsUe.id]: null }, 'SIRET rétabli');
      assert.deepEqual(await decompteDuSignal(), avant);
    });

    // N2 du contrôle du cadrage (N3 de l'audit des droits de #894, #895 : la société est lue avec un `select` limité aux champs
    // utiles) : « société complète, aucun manque côté société ». Société complète, virement attendu avec IBAN et BIC, client
    // « B2B France » complet, unité codée : aucun signal, réglage désactivé et activé. Puis chaque champ de la société retiré seul
    // fait nommer sa donnée, et elle seule : SIREN (BT-30), TVA (BT-31), adresse de réception des statuts (BT-34), IBAN d'un
    // virement (BT-84), SIRET. Lectures écartées : un `select` qui omettrait un champ lu (le signal nommerait à tort une donnée de
    // la société complète), un champ retiré que le signal ne relirait pas.
    test('N2 : société complète, aucun manque côté société ; chaque champ de la société retiré seul fait nommer sa seule donnée', async () => {
      const IBAN = 'FR7630006000011234567890189';
      const BIC = 'AGRIFRPP';
      await regler({ ...SOCIETE_COMPLETE, moyenPaiementAttendu: 'VIREMENT', iban: IBAN, bic: BIC });
      try {
        const p = await brouillon(await complet('N2'));
        assert.equal(await signal(p.id), null, 'société complète, réglage désactivé');
        await avecControle(async () => assert.equal(await signal(p.id), null, 'société complète, réglage activé'));
        for (const [champ, donnee] of [['siren', BT['BT-30']], ['tvaIntra', BT['BT-31']], ['adresseReceptionStatuts', BT['BT-34']], ['iban', BT['BT-84']], ['siret', `${SIRET}${REFUSEE}`]]) {
          // Le SIREN porte la TVA française et l'adresse de réception des statuts (refus de cohérence) : retirés ensemble, seule
          // la donnée du SIREN est attendue en plus de leurs propres données.
          const retrait = champ === 'siren' ? { siren: '', tvaIntra: '', adresseReceptionStatuts: '' } : { [champ]: '' };
          await regler(retrait);
          try {
            const attendu = champ === 'siren' ? signalFe([BT['BT-30'], BT['BT-31'], BT['BT-34']], [QUI.SOCIETE]) : signalFe([donnee], [QUI.SOCIETE]);
            assert.equal(await signal(p.id), attendu, `${champ} retiré`);
          } finally {
            await regler({ ...SOCIETE_COMPLETE, moyenPaiementAttendu: 'VIREMENT', iban: IBAN, bic: BIC });
          }
        }
        assert.equal(await signal(p.id), null, 'société rétablie');
        // Le signal ne porte aucune valeur de la société (ni IBAN, ni BIC, ni SIRET).
        await regler({ adresseReceptionStatuts: '' });
        try {
          for (const valeur of [IBAN, BIC, SIRET_BANC, SIREN_SOCIETE]) assert.ok(!(await signal(p.id)).includes(valeur), valeur);
        } finally {
          await regler({ adresseReceptionStatuts: SOCIETE_COMPLETE.adresseReceptionStatuts });
        }
      } finally {
        await regler(SOCIETE_COMPLETE);
      }
    });

    // Cadrage, section 3, point 2 : « le signal RI-1 dit que l'émission sera refusée (refus toujours actif) ». Client « B2B UE »
    // sans numéro de TVA, une ligne AE : le nouveau texte, réglage désactivé et activé, et l'émission refusée (409) dans les deux
    // cas ; le numéro saisi, plus de signal. Particulier avec une ligne AE : l'incohérence, sans refus annoncé. Écarte RI-1 muet
    // sur le refus, un texte qui changerait avec le réglage.
    test('RI-1 : le signal d’un brouillon « B2B UE » en AE sans numéro de TVA dit que l’émission sera refusée, réglage désactivé ou activé, comme l’émission le fait ; le numéro saisi, il disparaît', async () => {
      const casAE = await o.creerCas('AE');
      const ue = await clientDe('B2B_UE', { codePays: 'DE', libelle: 'RI-1' });
      const p = await brouillon(ue, [L({ tauxTva: 0, casTvaZeroId: casAE.id, unite: uniteHeure })]);
      const particulier = await brouillon(await clientDe('PARTICULIER', { libelle: 'RI-1 particulier' }), [L({ tauxTva: 0, casTvaZeroId: casAE.id, unite: uniteHeure })]);
      for (const actif of [false, true]) {
        await controle(actif);
        try {
          assert.deepEqual(await signaux([p.id, particulier.id]), { [p.id]: RI1, [particulier.id]: INCOHERENCE }, `réglage ${actif}`);
          await b.refuse(() => b.emettre(p.id), 409, 'Mention obligatoire manquante : numéro de TVA intracommunautaire du client (BT-48), exigé pour une livraison intracommunautaire ou une prestation autoliquidée par un client d’un autre État membre : renseignez-le sur la fiche client avant d’émettre.', `émission, réglage ${actif}`);
        } finally {
          await controle(false);
        }
      }
      await modifierClient(ue, { tvaIntra: 'DE123456789' });
      assert.equal(await signal(p.id), null, 'numéro de TVA saisi');
    });

    // -------------------------------------------------------------------------------------------------------------------------
    // Critère 4 : variante stricte de M-10 (déclencheur facture_verifie_copies_emission)
    // -------------------------------------------------------------------------------------------------------------------------

    // Cadrage, section 3, point 5, et B3, B5 option (a) du contrôle du cadrage : la migration du lot est appliquée ; le
    // déclencheur est BEFORE UPDATE sur « Facture », ligne par ligne, non différé, placé après les gardes existantes (ordre
    // alphabétique de PostgreSQL), dont facture_identite_emetteur_emission et facture_temps_passe_figee ; sa fonction n'est pas
    // SECURITY DEFINER (N10). Écarte un déclencheur différé (au COMMIT, après les contrôles de cohérence) ou placé avant la garde de
    // l'identité.
    test('critère 4 : le déclencheur à la sortie du brouillon est installé, BEFORE UPDATE, ligne par ligne, non différé, après les gardes existantes ; fonction sans SECURITY DEFINER', async () => {
      const [migration] = (await b.sql.query('SELECT "finished_at", "rolled_back_at" FROM "_prisma_migrations" WHERE "migration_name" = $1', ['20261214200000_copies_sortie_brouillon'])).rows;
      assert.ok(migration?.finished_at && !migration.rolled_back_at, 'migration du lot appliquée');
      const declencheurs = (await b.sql.query(`SELECT t.tgname, t.tgtype, t.tgdeferrable, p.proname, p.prosecdef FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
        WHERE t.tgrelid = '"Facture"'::regclass AND NOT t.tgisinternal ORDER BY t.tgname COLLATE "C"`)).rows;
      const nouveau = declencheurs.find((t) => t.tgname === 'facture_verifie_copies_emission');
      assert.ok(nouveau, 'déclencheur facture_verifie_copies_emission');
      // tgtype : 1 (ROW) + 2 (BEFORE) + 16 (UPDATE) = 19.
      assert.deepEqual([nouveau.tgtype, nouveau.tgdeferrable, nouveau.proname, nouveau.prosecdef], [19, false, 'exiger_copies_sortie_brouillon', false]);
      // Parmi les déclencheurs BEFORE UPDATE (bits 2 et 16), il passe le dernier : après l'identité, les transitions et le temps passé.
      const avantMiseAJour = declencheurs.filter((t) => (t.tgtype & 2) && (t.tgtype & 16)).map((t) => t.tgname);
      assert.equal(avantMiseAJour.at(-1), 'facture_verifie_copies_emission', `ordre : ${avantMiseAJour.join(', ')}`);
      for (const garde of ['facture_identite_emetteur_emission', 'facture_statut_transitions', 'facture_temps_passe_figee']) assert.ok(avantMiseAJour.indexOf(garde) >= 0 && avantMiseAJour.indexOf(garde) < avantMiseAJour.length - 1, garde);
    });

    // Critère 4 et section 3, point 5, premier tiret : « NEW.clientTypeClient est nul » : refus. Brouillon sans unité ni cas
    // (aucune autre copie en jeu), sortie à EMISE en SQL avec l'identité figée et sans la copie du type : refusée au message
    // exact ; la même sortie avec la copie passe (l'instruction ; le COMMIT n'est pas joué). Ordre (B3) : sans identité ni copie
    // du type, le refus de l'identité passe d'abord ; sans copie du type et avec des copies de ligne fausses, la copie du type
    // d'abord. Écarte une copie du type non exigée, un déclencheur qui masquerait la garde de l'identité.
    test('critère 4 : en SQL, un brouillon qui passe à EMISE sans la copie du type de client est refusé par la base ; avec elle, l’instruction passe ; sans identité figée, la garde de l’identité répond d’abord', async () => {
      const client = await complet('déclencheur type');
      const p = await brouillon(client, [L()]);
      assert.equal(await sortieSql(p.id, { typeClient: null }), DECL.type, 'sans copie du type');
      assert.equal(await sortieSql(p.id), null, 'avec la copie du type');
      assert.equal(await sortieSql(p.id, { typeClient: null, identite: false }), DECL.identite, 'sans identité ni copie : l’identité d’abord');
      const [ligne] = await lignesDe(p.id);
      assert.equal(await sortieSql(p.id, { typeClient: null, avant: [copiesLigne(ligne.id, { uniteCode: 'HUR' })] }), DECL.type, 'sans copie du type, code d’unité faux : la copie du type d’abord');
    });

    // Section 3, point 5, deuxième tiret, et B5 option (a) : « les quatre copies du cas de TVA à 0 % égales aux valeurs du cas, ou
    // toutes nulles sans cas ». Brouillon d'un client « B2B France » (SIREN) avec une ligne AE (cas créé par la route) et une ligne
    // à 20 % : sortie refusée au message exact si les copies de la ligne AE sont toutes nulles, ou si une seule des quatre diffère
    // du cas (catégorie, code, texte du motif, mention ; chacune à son tour, ou nulle) ; une ligne sans cas qui porte une copie
    // (catégorie ou mention) est refusée ; les quatre copies égales au cas, l'instruction passe. Cas Z (motif nul par nature) : ses
    // copies, motif nul compris, passent. Lectures écartées (une par colonne retirée de la comparaison, mutants) : une copie
    // fausse admise ; la seule présence d'une copie exigée (valeur non comparée) ; une ligne sans cas non contrôlée ; une
    // comparaison limitée à la première ligne.
    test('critère 4 : en SQL, une ligne avec cas dont une copie manque ou diffère du cas (chacune des quatre), ou une ligne sans cas qui porte une copie, est refusée par la base ; les copies égales au cas passent, cas Z au motif nul compris', async () => {
      const casAE = await o.creerCas('AE');
      const casZ = await o.creerCas('Z');
      const client = await complet('déclencheur cas');
      const p = await brouillon(client, [L(), L({ tauxTva: 0, casTvaZeroId: casAE.id })]);
      const [l1, l2] = await lignesDe(p.id);
      const justes = copiesDuCas(casAE);
      assert.equal(await sortieSql(p.id, { avant: [copiesLigne(l2.id)] }), DECL.cas, 'copies du cas toutes nulles');
      assert.equal(await sortieSql(p.id, { avant: [copiesLigne(l2.id, justes)] }), null, 'copies égales au cas');
      for (const [colonne, autre] of [['tvaCategorie', 'E'], ['tvaMotifCode', 'VATEX-EU-D'], ['tvaMotifTexte', 'TEST autre motif FE-2d-3c'], ['tvaMention', 'TEST autre mention FE-2d-3c']]) {
        assert.equal(await sortieSql(p.id, { avant: [copiesLigne(l2.id, { ...justes, [colonne]: autre })] }), DECL.cas, `${colonne} différent du cas`);
        assert.equal(await sortieSql(p.id, { avant: [copiesLigne(l2.id, { ...justes, [colonne]: null })] }), DECL.cas, `${colonne} nul`);
      }
      // Ligne sans cas (la ligne 1, à 20 %, ne peut porter de catégorie : une mention seule ; une ligne à 0 % sans cas : une catégorie).
      assert.equal(await sortieSql(p.id, { avant: [copiesLigne(l2.id, justes), copiesLigne(l1.id, { tvaMention: casAE.tvaMention })] }), DECL.cas, 'ligne sans cas avec une mention');
      const sansCas = await brouillon(client, [L(), L({ tauxTva: 0 })]);
      const [, s2] = await lignesDe(sansCas.id);
      assert.equal(await sortieSql(sansCas.id, { avant: [copiesLigne(s2.id, { tvaCategorie: 'E' })] }), DECL.cas, 'ligne à 0 % sans cas avec une catégorie');
      // Seconde ligne fautive seulement : la comparaison porte sur chaque ligne.
      const deux = await brouillon(client, [L({ tauxTva: 0, casTvaZeroId: casAE.id }), L({ tauxTva: 0, casTvaZeroId: casAE.id })]);
      const [d1, d2] = await lignesDe(deux.id);
      assert.equal(await sortieSql(deux.id, { avant: [copiesLigne(d1.id, justes), copiesLigne(d2.id, { ...justes, tvaMention: 'TEST mention fausse' })] }), DECL.cas, 'seconde ligne fautive');
      assert.equal(await sortieSql(deux.id, { avant: [copiesLigne(d1.id, justes), copiesLigne(d2.id, justes)] }), null, 'deux lignes justes');
      // Cas Z : motif nul par nature, copies égales (motif nul compris).
      assert.deepEqual([casZ.tvaMotifCode, casZ.tvaMotifTexte], [null, null]);
      const z = await brouillon(client, [L({ tauxTva: 0, casTvaZeroId: casZ.id })]);
      const [z1] = await lignesDe(z.id);
      assert.equal(await sortieSql(z.id, { avant: [copiesLigne(z1.id, copiesDuCas(casZ))] }), null, 'cas Z, motif nul');
      assert.equal(await sortieSql(z.id, { avant: [copiesLigne(z1.id, { ...copiesDuCas(casZ), tvaMotifCode: 'VATEX-EU-D' })] }), DECL.cas, 'cas Z, motif posé');
    });

    // Section 3, point 5, troisième tiret, et B5 option (a) : « le code d'unité égal à celui de la correspondance de son unité
    // (texte exact), nul sans unité ou sans correspondance ». Refusés au message exact : unité avec correspondance sans code, avec
    // un autre code (C62 au lieu de HUR) ; unité sans correspondance avec un code ; ligne sans unité avec un code. Passent : code
    // égal à la correspondance ; unité sans correspondance sans code ; ligne sans unité sans code ; les trois réunies. Copie du cas
    // fausse et code d'unité faux : le cas d'abord (ordre du déclencheur). Lectures écartées : présence seule du code exigée
    // (valeur non comparée), code exigé pour une unité sans correspondance, code toléré sans unité.
    test('critère 4 : en SQL, une ligne dont le code d’unité diffère de la correspondance de son unité (absent, autre, ou posé sans correspondance ni unité) est refusée par la base ; égal, ou nul sans correspondance, il passe', async () => {
      const sansCorrespondance = o.unite('sans code FE-2d-3c');
      const client = await complet('déclencheur unité');
      const p = await brouillon(client, [L({ unite: uniteHeure }), L({ unite: sansCorrespondance }), L()]);
      const [l1, l2, l3] = await lignesDe(p.id);
      const justes = [copiesLigne(l1.id, { uniteCode: 'HUR' }), copiesLigne(l2.id), copiesLigne(l3.id)];
      assert.equal(await sortieSql(p.id, { avant: justes }), null, 'codes égaux à la correspondance, nuls sans elle');
      assert.equal(await sortieSql(p.id, { avant: [copiesLigne(l1.id)] }), DECL.unite, 'unité avec correspondance, sans code');
      assert.equal(await sortieSql(p.id, { avant: [copiesLigne(l1.id, { uniteCode: 'C62' })] }), DECL.unite, 'autre code que la correspondance');
      assert.equal(await sortieSql(p.id, { avant: [...justes, copiesLigne(l2.id, { uniteCode: 'HUR' })] }), DECL.unite, 'unité sans correspondance, avec un code');
      assert.equal(await sortieSql(p.id, { avant: [...justes, copiesLigne(l3.id, { uniteCode: 'HUR' })] }), DECL.unite, 'ligne sans unité, avec un code');
      // Ordre : cas avant unité.
      const casAE = await o.creerCas('AE');
      const q = await brouillon(client, [L({ tauxTva: 0, casTvaZeroId: casAE.id, unite: uniteHeure })]);
      const [q1] = await lignesDe(q.id);
      assert.equal(await sortieSql(q.id, { avant: [copiesLigne(q1.id)] }), DECL.cas, 'cas et unité faux : le cas d’abord');
      assert.equal(await sortieSql(q.id, { avant: [copiesLigne(q1.id, { ...copiesDuCas(casAE), uniteCode: 'HUR' })] }), null);
    });

    // B3 du contrôle du cadrage : « OLD BROUILLON, NEW EMISE, type FACTURE » ; section 3, point 5 : « Les avoirs, créés émis et qui
    // recopient leur origine, ne sont pas concernés ; les pièces existantes non plus (aucune transition) ». En SQL :
    //  - brouillon → ANNULEE : le refus de facture_statut_transitions, inchangé (il passe avant) ;
    //  - avoir brouillon (écrit en base) → EMISE sans copie du type et avec une ligne au code d'unité faux : le déclencheur ne
    //    répond pas (type AVOIR) ;
    //  - facture émise dont la copie du type est nulle et le code d'unité faux (pièce d'avant le lot, écrite en mode réplica) :
    //    une mise à jour qui la laisse émise passe (OLD n'est pas un brouillon).
    // Écarte un déclencheur étendu aux avoirs, à toute pièce non brouillon (il bloquerait l'annulation et le règlement des pièces
    // d'avant le lot), ou qui remplacerait le refus des transitions.
    test('critère 4 : le déclencheur ne vise que la sortie d’une facture du brouillon vers EMISE : brouillon vers annulée garde le refus des transitions ; avoir brouillon émis en SQL et facture déjà émise non concernés', async () => {
      const client = await complet('déclencheur périmètre');
      const p = await brouillon(client, [L({ unite: uniteHeure })]);
      assert.equal(await sortieSql(p.id, { statut: 'ANNULEE', typeClient: null }), DECL.transition, 'brouillon → annulée');
      // Facture émise par la route, puis rendue « d'avant le lot » (copie du type nulle, code d'unité faux), déclencheurs suspendus.
      const f = await brouillon(client, [L({ unite: uniteHeure })]);
      await b.emise(f.id);
      const [lf] = await lignesDe(f.id);
      await avantLeLot(f.id, [lf.id]);
      assert.deepEqual([(await piece(f.id)).clientTypeClient], [null]);
      assert.equal((await b.essaiSql([['UPDATE "Facture" SET "updatedAt" = now() WHERE "id" = $1', [f.id]]], { immediat: false }))?.message ?? null, null, 'facture émise mise à jour');
      // Avoir brouillon écrit en base sur cette facture (sa ligne au code d'unité faux), puis émis en SQL sans copie du type.
      const avoirId = randomUUID();
      const message = (await b.essaiSql([
        [`INSERT INTO "Facture" ("id", "clientId", "clientRaisonSociale", "statut", "type", "factureOrigineId", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc", "origine", "motifHorsAffaire", "updatedAt")
          SELECT $1, "clientId", "clientRaisonSociale", 'BROUILLON', 'AVOIR', "id", "dateEmission", "dateEcheance", 10, 2, 12, 'HORS_AFFAIRE', 'TEST avoir FE-2d-3c', now() FROM "Facture" WHERE "id" = $2`, [avoirId, f.id]],
        [`INSERT INTO "FactureLigne" ("id", "factureId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt", "tauxTva", "totalHt", "totalTtc", "unite", "uniteCode")
          VALUES ($1, $2, 0, 'TEST avoir FE-2d-3c', 'PRESTATION', 1, 10, 20, 10, 12, $3, 'C62')`, [randomUUID(), avoirId, uniteHeure]],
        ['UPDATE "Facture" SET "statut" = \'EMISE\', "identiteEmetteurId" = $2, "numero" = $3, "annee" = $4, "emisLe" = now() WHERE "id" = $1', [avoirId, identiteFigee, `TEST-A-FE2D3C-${randomUUID()}`, annee]],
      ], { immediat: false }))?.message ?? null;
      assert.ok(![DECL.type, DECL.cas, DECL.unite].includes(message), `avoir non concerné : ${message}`);
      assert.equal(message, null, 'avoir brouillon émis en SQL : l’instruction passe');
    });

    // Rend une facture émise « d'avant le lot » (#837, FE-2b-1 : copies nulles), en mode réplica (déclencheurs suspendus, comme
    // controle-fe2d3b.test.mjs) : copie du type nulle ; pour chaque ligne `lignes`, copies du cas nulles et code d'unité nul.
    const avantLeLot = async (factureId, lignes) => {
      const connexion = await b.pool.connect();
      try {
        await connexion.query('BEGIN');
        await connexion.query('SET LOCAL session_replication_role = replica');
        await connexion.query('UPDATE "Facture" SET "clientTypeClient" = NULL WHERE "id" = $1', [factureId]);
        for (const id of lignes) await connexion.query('UPDATE "FactureLigne" SET "uniteCode" = NULL, "tvaCategorie" = NULL, "tvaMotifCode" = NULL, "tvaMotifTexte" = NULL, "tvaMention" = NULL WHERE "id" = $1', [id]);
        await connexion.query('COMMIT');
      } catch (erreur) {
        await connexion.query('ROLLBACK').catch(() => {});
        throw erreur;
      } finally {
        connexion.release();
      }
    };

    // Critères 4 et 5 : « l'émission par l'API passe comme avant ; un avoir s'émet comme avant » ; « Aucun montant ne change ; aucune
    // copie de l'émission ne change ». Brouillon d'un client « B2B France » (SIREN), émis par la route après que le cas et la
    // correspondance ont changé (source du jour, sous le verrou du paramétrage) :
    //  - trois lignes de 33,33 € à 20 %, une ligne de 0,333 × 45,00 € à 10 %, une ligne AE de 50,00 € (cas, unité codée) ;
    //  - montants de la pièce gardés à l'émission, au centime : HT 164,98 € (0,333 × 45 = 14,985, arrondi 14,99 € « moitié vers le
    //    haut », et non 14,98 € au pair), TVA 21,50 € (par taux : 99,99 × 20 % = 19,998, soit 20,00 €, et non 20,01 € d'un arrondi
    //    par ligne 3 × 6,67 ; 14,99 × 10 % = 1,499, soit 1,50 €), TTC 186,48 € ;
    //  - copies de la ligne AE égales au cas modifié, code d'unité égal à la correspondance modifiée, copie du type ;
    // puis, le cas et la correspondance changés de nouveau, l'avoir partiel de la ligne AE et l'avoir total de la facture sont
    // admis et recopient la facture (copies différentes de la source du jour). Une facture « d'avant le lot » (copies nulles,
    // écrites en mode réplica) s'annule aussi par son avoir total. Écarte un déclencheur qui refuserait une émission par l'API ou un
    // avoir, des copies prises au cas d'avant, un montant recalculé.
    test('critères 4 et 5 : l’émission par l’API passe, montants au centime et copies de la source du jour ; l’avoir partiel et l’avoir total passent après un changement du cas et de la correspondance ; une facture d’avant le lot s’annule', async () => {
      assert.deepEqual([exact.tva(9999n, '20'), 3n * exact.tva(3333n, '20'), exact.arrondi(333n * 4500n, 1000n), exact.auPair(333n * 4500n, 1000n), exact.tva(1499n, '10')], [2000n, 2001n, 1499n, 1498n, 150n], 'témoin exact');
      const casAE = await o.creerCas('AE');
      const forfait = o.unite('forfait émission FE-2d-3c');
      const correspondance = await o.creerCorrespondance(forfait, 'C62');
      const client = await complet('émission par l’API');
      const lignesSaisies = [
        L({ prixUnitaireHt: 33.33, unite: uniteHeure }), L({ prixUnitaireHt: 33.33, unite: uniteHeure }), L({ prixUnitaireHt: 33.33, unite: uniteHeure }),
        L({ quantite: 0.333, prixUnitaireHt: 45, tauxTva: 10, unite: uniteHeure }),
        L({ prixUnitaireHt: 50, tauxTva: 0, casTvaZeroId: casAE.id, unite: forfait }),
      ];
      const p = await brouillon(client, lignesSaisies);
      const p2 = await brouillon(client, lignesSaisies);
      for (const id of [p.id, p2.id]) {
        const totaux = await piece(id);
        assert.deepEqual([totaux.totalHt, totaux.totalTva, totaux.totalTtc], ['164.98', '21.50', '186.48'], 'montants du brouillon');
      }
      // Source changée entre la création des brouillons et leur émission.
      const casModifie = await o.modifierCas(casAE, { tvaMention: `TEST Autoliquidation : mention modifiée ${b.suffixe()}` });
      await b.ok(o.modifierCorrespondance(correspondance.id, forfait, 'DAY'));
      for (const id of [p.id, p2.id]) {
        const emise = await b.emise(id);
        assert.equal(emise.statut, 'EMISE');
        const apres = await piece(id);
        assert.deepEqual([apres.totalHt, apres.totalTva, apres.totalTtc, apres.clientTypeClient], ['164.98', '21.50', '186.48', 'B2B_FRANCE'], 'montants gardés, copie du type');
        assert.deepEqual(await ventilation(id), [
          { tauxTva: '20.00', totalHt: '99.99', totalTva: '20.00', totalTtc: '119.99' },
          { tauxTva: '10.00', totalHt: '14.99', totalTva: '1.50', totalTtc: '16.49' },
          { tauxTva: '0.00', totalHt: '50.00', totalTva: '0.00', totalTtc: '50.00' },
        ]);
        const lignes = await o.lignes(id);
        assert.deepEqual(lignes.map((l) => l.uniteCode), ['HUR', 'HUR', 'HUR', 'HUR', 'DAY'], 'codes d’unité de la correspondance du jour');
        assert.deepEqual(o.copies(lignes[4]), o.copiesDuCas(casModifie, 'DAY'), 'copies du cas du jour');
        assert.deepEqual(lignes.slice(0, 4).map((l) => [l.tvaCategorie, l.tvaMotifCode, l.tvaMotifTexte, l.tvaMention]), Array(4).fill([null, null, null, null]));
      }
      // Source changée de nouveau : l'avoir partiel reprend les copies figées de la facture (M-6) et le code d'unité du jour ;
      // l'avoir total recopie la facture. Ni l'un ni l'autre n'est la source du jour pour le cas.
      await o.modifierCas(casModifie, { tvaMention: `TEST Autoliquidation : mention après émission ${b.suffixe()}` });
      await b.ok(o.modifierCorrespondance(correspondance.id, forfait, 'C62'));
      const partiel = await b.ok(o.avoirPartiel(p.id, [{ designation: 'TEST FE-2d-3c avoir AE', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 50, tauxTva: 0, unite: forfait }]), 201);
      assert.deepEqual([partiel.statut, partiel.totalHt, partiel.totalTva, partiel.totalTtc], ['EMISE', 50, 0, 50]);
      assert.deepEqual(o.copies((await o.lignes(partiel.id))[0]), o.copiesDuCas(casModifie, 'C62'), 'avoir partiel : copies figées de la facture, code d’unité du jour');
      const total = await b.ok(b.avoirTotal(p2.id));
      assert.equal(total.statut, 'ANNULEE');
      assert.deepEqual(o.copies((await o.lignes(total.avoir.id))[4]), o.copiesDuCas(casModifie, 'DAY'), 'avoir total : copies de la facture');
      // Facture d'avant le lot : copies nulles, s'annule par son avoir total.
      const ancienne = await brouillon(client, [L({ tauxTva: 0, casTvaZeroId: casAE.id, unite: uniteHeure })]);
      await b.emise(ancienne.id);
      await avantLeLot(ancienne.id, (await lignesDe(ancienne.id)).map((l) => l.id));
      const annulee = await b.ok(b.avoirTotal(ancienne.id));
      assert.equal(annulee.statut, 'ANNULEE');
      assert.equal((await piece(annulee.avoir.id)).clientTypeClient, null, 'avoir : copie du type de l’origine, nulle');
    });

    // Audit des montants de la PR #899 (T1) : la correspondance compare le texte exact de l'unité, majuscules comprises (M-4 ;
    // schema.prisma, CorrespondanceUnite ; codesUnite). Une unité qui ne diffère d'une correspondance que par la casse n'a pas
    // de code : l'API copie un code nul, et le déclencheur doit l'admettre. Écarte un déclencheur qui joindrait la
    // correspondance sans tenir compte de la casse (lower, ILIKE) : il refuserait cette émission par l'API (500).
    test('T1 (audit des montants) : unité qui ne diffère d’une correspondance que par la casse : l’émission par l’API passe, code d’unité nul', async () => {
      const unite = o.unite('casse FE-2d-3c');
      assert.notEqual(unite.toUpperCase(), unite, 'unité en minuscules');
      await o.creerCorrespondance(unite, 'C62');
      const client = await complet('unité en majuscules');
      const p = await brouillon(client, [L({ unite: unite.toUpperCase() })]);
      const emise = await b.emise(p.id);
      assert.equal(emise.statut, 'EMISE');
      assert.deepEqual((await o.lignes(p.id)).map((l) => [l.unite, l.uniteCode]), [[unite.toUpperCase(), null]]);
    });
  });
}
