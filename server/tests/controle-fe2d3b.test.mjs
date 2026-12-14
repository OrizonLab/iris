// Lot FE-2d-3b : contrôle de la facture électronique avant le numéro, refus de RI-1 (cadrage FE-2d-3b du 14-12-2026, sections 3
// et 5, B1 et B2 du contrôle de cohérence ; critères 1 à 7).
//
// Décisions appliquées :
//  - FE-2 Q1 A (réponse de Nelson du 06-12-2026), texte de l'option : « Le refus avant le numéro n'agit que si un réglage de la
//    société est activé (désactivé par défaut, journalisé) ; le connecteur (FE-4) l'activera. Point lié : une fois le réglage
//    activé, l'avoir d'une facture émise avant l'activation n'est refusé que pour un manque qui lui est propre, pour que cette
//    facture reste corrigeable. » ;
//  - BR-CO-17 : réponse de Nelson du 14-12-2026 (13:03:17 UTC), option « Comparer, tolérance 0,01 € » : « Une fois le contrôle
//    de la facture électronique activé, une TVA par taux qui s'écarte de plus de 0,01 € de base × taux est refusée avant le
//    numéro (tolérance de la norme). » ; écart de 0,01 € exactement admis, bornes comprises ;
//  - RI-1 (avis de l'expert-comptable sur #888, correctif 1) : « refuser une facture d'un client « B2B UE » qui porte une ligne de
//    cas K ou AE sans TVA intracommunautaire du client » ; réponse de Nelson du 14-12-2026 (15:00:36 UTC), carte « Refus toujours
//    actif » (sans réglage), par exception à Q1 A ;
//  - B1 du contrôle de cohérence : un manque d'un avoir n'est propre que si son identifiant (BT ou règle) est absent de la liste
//    de sa facture d'origine, sans comparer les libellés ; B2 : le refus des manques et des écarts ne vaut que pour une pièce
//    dont le type de client copié est « B2B France » ; un avoir prend le type copié de sa facture d'origine ; RI-1 n'est pas
//    borné ainsi.
// Choix par défaut, à confirmer, éprouvés tels quels : textes des refus (section 3, point 5), placement du contrôle après la
// prise du numéro (la séquence est une table, le refus l'annule), « Entité publique » et « Association » hors du contrôle.
//
// Ce sont des tests de montants et de documents figés (règle 2 de la méthode) : chaque refus est prouvé sans aucune écriture
// (empreinte de toute la base : séquence, pièce, lignes, ventilation, copies, identité figée, écritures, journaux), et chaque
// émission admise garde les montants de la pièce, au centime. Les pièces de BR-CO-17 sont posées en SQL sur le brouillon
// (ventilation et totaux, cohérents entre eux : aucune route ne produit cet écart sur une facture) ; BR-O-11 et BR-O-12 sont
// produits par la route (une ligne à 20 % et une ligne hors champ, cas O). Fichier propre au lot, sur sa base jetable copiée
// du modèle migré (banc de aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, la partie HTTP s'annonce ignorée : un SKIP
// n'est pas une réussite. Les fonctions pures (ecartsDuFormat, ri1Manquant, refusControle) sont appelées depuis le serveur
// compilé, sans base.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc, centimes, exact, fr } from './aides/facture-echeance.mjs';
import { outilsFe2b } from './aides/lignes-tva-zero.mjs';

const TITRE_PUR = 'Lot FE-2d-3b : écarts du format (BR-CO-17, BR-O-11, BR-O-12), RI-1 et décision du contrôle (fonctions pures du serveur compilé)';
const TITRE = 'Lot FE-2d-3b : réglage de la société, contrôle de la facture électronique avant le numéro (émission et avoirs) et refus de RI-1';

// ---------------------------------------------------------------------------------------------------------------------------
// Textes (cadrage, section 3, point 5 ; choix par défaut, à confirmer ; apostrophe typographique)
// ---------------------------------------------------------------------------------------------------------------------------
const PREFIXE = 'Contrôle de la facture électronique : émission refusée';
const RI1 = 'Mention obligatoire manquante : numéro de TVA intracommunautaire du client (BT-48), exigé pour une livraison intracommunautaire ou une prestation autoliquidée par un client d’un autre État membre : renseignez-le sur la fiche client avant d’émettre.';
const REFUS_REGLAGE = 'Le contrôle de la facture électronique avant le numéro se règle par oui ou non.';
const REFUS_SUPER_ADMIN = 'Accès réservé au super administrateur';
const QUI = {
  CLIENT: 'fiche du client',
  SOCIETE: 'réglages de la société (super administrateur)',
  UNITES: 'unités des lignes du brouillon et leur correspondance (« TVA à 0 % et unités », administration)',
  // Avoir, qui naît émis sans brouillon (C1 du contrôle de cohérence avant fusion) : ses propres lignes.
  UNITES_AVOIR: 'unités des lignes de l’avoir et leur correspondance (« TVA à 0 % et unités », administration)',
  BROUILLON: 'brouillon de la facture',
};
const BT49 = 'adresse électronique de facturation du client (BT-49)';
const BT34 = 'adresse de réception des statuts de la société (BT-34)';
const unite = (lignes) => `code d’unité ${lignes} (BT-130)`;
// Écart BR-CO-17 : texte du code. Le cadrage (section 3, point 5) en donne un fragment, « TVA du taux de 20 % (BT-117)
// différente de base × taux de plus de 0,01 € » ; le code dit « différente de plus de 0,01 € de la base multipliée par le
// taux », suivi de la règle : écart de formulation signalé dans le compte rendu, à confirmer (une seule constante à changer).
// Libellé de l'écart (ecartsDuFormat), puis sa forme dans le message du refus, suivie de la règle entre parenthèses.
const LIB_BR_CO_17 = (taux) => `TVA du taux de ${taux} (BT-117) différente de plus de 0,01 € de la base multipliée par le taux`;
const LIB_BR_O_11 = 'catégorie hors champ (O) mêlée à une autre catégorie de TVA dans la ventilation';
const LIB_BR_O_12 = 'catégorie hors champ (O) mêlée à des lignes d’une autre catégorie de TVA';
const BR_CO_17 = (taux) => `${LIB_BR_CO_17(taux)} (BR-CO-17)`;
const BR_O_11 = `${LIB_BR_O_11} (BR-O-11)`;
const BR_O_12 = `${LIB_BR_O_12} (BR-O-12)`;
// Message du refus : « Contrôle de la facture électronique : émission refusée, données manquantes : {libellé} ({BT}) ; …
// À compléter : {qui}. » (section 3, point 5), les écarts après les manques.
const refus = ({ donnees = [], incoherences = [], qui = [] }) => {
  const parties = [];
  if (donnees.length) parties.push(`données manquantes : ${donnees.join(' ; ')}`);
  if (incoherences.length) parties.push(`incohérences : ${incoherences.join(' ; ')}`);
  return `${PREFIXE}, ${parties.join(' ; ')}.${qui.length ? ` À compléter : ${qui.join(' ; ')}.` : ''}`;
};

// ---------------------------------------------------------------------------------------------------------------------------
// Sources de pièce pour les fonctions pures (forme SourcePiece de modeleCanonique.ts)
// ---------------------------------------------------------------------------------------------------------------------------
const VENDEUR = {
  raisonSociale: 'TEST Vendeur FE-2d-3b', nomCommercial: null, siret: '73282932000074', siren: '732829320', tvaIntra: 'FR44732829320',
  adresseReceptionStatuts: '732829320_STATUTS', adresse: '1 place des Contrats', complementAdresse: null, codePostal: '14000', ville: 'Caen', codePays: 'FR',
};
const ACHETEUR = {
  raisonSociale: 'TEST Acheteur FE-2d-3b', typeClient: 'B2B_FRANCE', siren: '845845845', siret: '84584584500017', tvaIntra: 'FR12845845845',
  adresseFacturationElectronique: '845845845_FACTURES', adresse: '3 rue des Contrôles', complementAdresse: null, codePostal: '75011', ville: 'Paris', codePays: 'FR',
};
const LIEU_VIDE = { adresse: null, complementAdresse: null, codePostal: null, ville: null, codePays: null, texte: null };
const MENTIONS = { penalites: 'TEST pénalités FE-2d-3b', escompte: 'TEST pas d’escompte FE-2d-3b', indemniteForfaitaire: 'TEST indemnité FE-2d-3b' };
const ligneSource = (extra = {}) => ({
  ordre: 0, designation: 'TEST Maintenance FE-2d-3b', quantite: 1, prixUnitaireHt: 12.25, totalHt: 12.25, tauxTva: 10, uniteCode: 'HUR',
  tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null, echeance: null, ...extra,
});
// Facture émise d'un client « B2B France » complète : une ligne de 12,25 € à 10 %, TVA 1,23 € (arrondi de 1,225 « moitié vers
// le haut »).
const sourceComplete = (extra = {}) => ({
  type: 'FACTURE', numero: 'F2026-0042', origine: 'HORS_AFFAIRE',
  dateEmission: '2026-12-14', dateEcheance: '2027-01-13', referenceAchat: null, categorieOperation: 'S', optionDebits: 'NON',
  datePrestation: '2026-12-10', periodeDebut: null, periodeFin: null,
  totalHt: 12.25, totalTva: 1.23, totalTtc: 13.48,
  vendeur: { ...VENDEUR }, acheteur: { ...ACHETEUR }, lieu: { ...LIEU_VIDE },
  paiement: { moyen: null, iban: null, bic: null }, mentions: { ...MENTIONS }, factureOrigine: null,
  ventilation: [{ tauxTva: 10, totalHt: 12.25, totalTva: 1.23 }],
  lignes: [ligneSource()],
  ...extra,
});
// Modèle réduit pour ecartsDuFormat, qui ne lit que la ventilation (BG-23) et les catégories des lignes.
const entree = (categorie, taux, base, montant) => ({ base, montant, categorie, taux, motifTexte: null, motifCode: null });
const ligneDe = (categorie, rang = 1) => ({ rang, categorie });
const reduit = (ventilation, lignes = ventilation ? ventilation.map((e, i) => ligneDe(e.categorie, i + 1)) : []) => ({ ventilation, lignes });

describe(TITRE_PUR, () => {
  let mc; let cfe;
  before(async () => {
    mc = await import('../dist/src/domaines/factures/modeleCanonique.js');
    cfe = await import('../dist/src/domaines/factures/controleFactureElectronique.js');
  });
  const ecarts = (m) => mc.ecartsDuFormat(m).map((x) => x.bt);
  const modele = (source) => mc.modeleCanonique(source, { brouillon: false });

  // Section 3, point 5 : textes mot pour mot ; « Le refus ne porte aucune valeur ». Écarte un texte retouché, une apostrophe
  // droite, le texte du signal de FE-2d-3a (« À compléter : fiche du client. ») repris pour le refus.
  test('les textes du refus sont ceux du cadrage : RI-1 mot pour mot, préfixe du contrôle, apostrophe typographique', () => {
    assert.equal(cfe.REFUS_RI1, RI1);
    assert.equal(cfe.PREFIXE_REFUS_CONTROLE, PREFIXE);
    for (const texte of [cfe.REFUS_RI1, cfe.PREFIXE_REFUS_CONTROLE]) assert.ok(!texte.includes('\''), `apostrophe droite : ${texte}`);
  });

  // BR-CO-17 (réponse de Nelson du 14-12-2026, « Comparer, tolérance 0,01 € » ; cadrage, section 3, point 4 : « |BT-117 −
  // arrondi(BT-116 × BT-119 / 100)| > 0,01 € : écart (arrondi au centime « moitié vers le haut », comme tvaDuTaux) »). Base
  // 12,25 € à 10 % : base × taux = 1,225 €, tombant sur le demi-centime ; attendu 1,23 € (moitié vers le haut). Montants posés :
  //  - 1,24 € (écart +0,01) admis : écarte la tolérance stricte (« < 0,01 », qui refuserait), la comparaison au produit non
  //    arrondi (|1,24 − 1,225| = 0,015 > 0,01 : refusé), la troncature et l'arrondi au pair (attendu 1,22 : écart 0,02, refusé) ;
  //  - 1,22 € (écart −0,01) admis : borne basse ;
  //  - 1,25 € (écart +0,02) refusé : écarte la tolérance d'une unité de devise de la norme (EXIGENCES l. 486), plus large ;
  //  - 1,21 € (écart −0,02) refusé : écarte une comparaison d'un seul côté (TVA trop forte seulement), la troncature et l'arrondi
  //    au pair (attendu 1,22 : écart 0,01, admis).
  // Témoin exact (BigInt, hors du code) : arrondi 123 c, troncature et arrondi au pair 122 c.
  test('BR-CO-17 : à 10 % sur 12,25 €, une TVA de 1,22 € à 1,24 € est admise (écart de 0,01 € au plus, bornes comprises) ; 1,21 € et 1,25 € sont refusées', () => {
    assert.deepEqual([exact.tva(1225n, '10'), exact.tva(1225n, '10', exact.tronque), exact.tva(1225n, '10', exact.auPair)], [123n, 122n, 122n], 'témoin');
    for (const montant of [1.22, 1.23, 1.24]) assert.deepEqual(ecarts(reduit([entree('S', 10, 12.25, montant)])), [], `${montant} admis`);
    for (const montant of [1.21, 1.25, 0, 2.45]) {
      assert.deepEqual(mc.ecartsDuFormat(reduit([entree('S', 10, 12.25, montant)])), [{ bt: 'BR-CO-17', libelle: LIB_BR_CO_17('10 %') }], `${montant} refusé`);
    }
  });

  // Taux réduit à décimale (5,5 %) : base 1,00 € → 0,055 €, attendu 0,06 € (moitié vers le haut ; troncature 0,05 €). 0,07 € admis
  // (écart +0,01 ; la troncature donnerait 0,02 et refuserait), 0,04 € refusé (écart −0,02 ; la troncature donnerait 0,01 et
  // admettrait). Libellé du taux au format français (« 5,5 % », et non « 5.5 % »). Taux 0 (catégorie E, BT-119 = 0) : la TVA
  // attendue est nulle, 0,01 € admis, 0,02 € refusé. Catégorie O sans taux (BT-119 absent, BR-O-05) : jamais comparée. Écarte un
  // contrôle qui sauterait le taux 0, ou qui comparerait l'entrée hors champ.
  test('BR-CO-17 : taux de 5,5 % au format français, taux 0 comparé, entrée hors champ sans taux jamais comparée', () => {
    assert.equal(exact.tva(100n, '5,5'), 6n, 'témoin : 0,055 € arrondi à 0,06 €');
    assert.deepEqual(ecarts(reduit([entree('S', 5.5, 1, 0.07)])), []);
    assert.deepEqual(ecarts(reduit([entree('S', 5.5, 1, 0.05)])), []);
    assert.deepEqual(mc.ecartsDuFormat(reduit([entree('S', 5.5, 1, 0.04)])), [{ bt: 'BR-CO-17', libelle: LIB_BR_CO_17('5,5 %') }]);
    assert.deepEqual(ecarts(reduit([entree('E', 0, 50, 0.01)])), []);
    assert.deepEqual(mc.ecartsDuFormat(reduit([entree('E', 0, 50, 0.02)])).map((x) => x.libelle), [LIB_BR_CO_17('0 %')]);
    assert.deepEqual(ecarts(reduit([entree('O', null, 50, 3)])), [], 'hors champ : aucun taux, aucune comparaison');
    assert.deepEqual(ecarts({ ventilation: null, lignes: [ligneDe(null)] }), [], 'ventilation non copiable (R-D) : rien à comparer');
  });

  // « Pour chaque entrée de BG-23 avec un taux » : la comparaison est faite taux par taux, sur la TVA de l'entrée, jamais sur le
  // total (BT-110). Deux entrées dont les écarts se compensent (20 % : 10,03 € → 2,006, attendu 2,01, posé 2,03 ; 10 % : 1,23
  // attendu, posé 1,21) : total 3,24 € = 2,01 + 1,23, que la lecture « total seul » admettrait ; chaque entrée est refusée, dans
  // l'ordre de la ventilation (taux décroissant). Une seule entrée fautive, la seconde : seule nommée. Écarte un contrôle du seul
  // premier taux, ou du total.
  test('BR-CO-17 : chaque taux est comparé à part, écarts compensés compris ; seul le taux fautif est nommé', () => {
    const compensee = reduit([entree('S', 20, 10.03, 2.03), entree('S', 10, 12.25, 1.21)]);
    assert.deepEqual(mc.ecartsDuFormat(compensee).map((x) => x.libelle), [LIB_BR_CO_17('20 %'), LIB_BR_CO_17('10 %')]);
    assert.deepEqual(mc.ecartsDuFormat(reduit([entree('S', 20, 10.03, 2.01), entree('S', 10, 12.25, 1.25)])).map((x) => x.libelle), [LIB_BR_CO_17('10 %')]);
    assert.deepEqual(ecarts(reduit([entree('S', 20, 10.03, 2.01), entree('S', 10, 12.25, 1.23)])), []);
  });

  // BR-O-11 : « une entrée BG-23 de catégorie O et une autre entrée » ; BR-O-12 : « une entrée O et une ligne d'une autre
  // catégorie » (cadrage, section 3, point 4). Les deux règles isolées sur un modèle construit (une pièce d'Iris qui en manque
  // une manque aussi l'autre) ; une pièce toute hors champ ou sans catégorie O n'a aucun écart. Écarte une règle confondue avec
  // l'autre, un écart levé pour une ligne O seule, une règle qui ne lirait que les lignes.
  test('BR-O-11 et BR-O-12 : catégorie hors champ mêlée à une autre entrée de la ventilation, ou à une ligne d’une autre catégorie', () => {
    const o = entree('O', null, 50, 0);
    const s = entree('S', 20, 10.03, 2.01);
    assert.deepEqual(mc.ecartsDuFormat(reduit([s, o], [ligneDe('S'), ligneDe('O', 2)])), [
      { bt: 'BR-O-11', libelle: LIB_BR_O_11 }, { bt: 'BR-O-12', libelle: LIB_BR_O_12 },
    ]);
    assert.deepEqual(ecarts(reduit([o, s], [ligneDe('O'), ligneDe('O', 2)])), ['BR-O-11'], 'BR-O-11 seul : lignes toutes hors champ');
    assert.deepEqual(ecarts(reduit([o], [ligneDe('O'), ligneDe('E', 2)])), ['BR-O-12'], 'BR-O-12 seul : une ligne d’une autre catégorie');
    assert.deepEqual(ecarts(reduit([o], [ligneDe('O'), ligneDe(null, 2)])), ['BR-O-12'], 'ligne sans catégorie : autre que O');
    assert.deepEqual(ecarts(reduit([o], [ligneDe('O'), ligneDe('O', 2)])), [], 'pièce toute hors champ');
    assert.deepEqual(ecarts(reduit([s, entree('E', 0, 50, 0)], [ligneDe('S'), ligneDe('E', 2)])), [], 'sans catégorie O');
    // Ordre : BR-CO-17, puis BR-O-11, puis BR-O-12.
    assert.deepEqual(ecarts(reduit([entree('S', 20, 10.03, 2.05), o], [ligneDe('S'), ligneDe('O', 2)])), ['BR-CO-17', 'BR-O-11', 'BR-O-12']);
  });

  // RI-1 (avis sur #888, correctif 1) : client « B2B UE », ligne K ou AE, sans BT-48. Depuis RI-1/K (lot FE-2d-3c, option
  // recommandée « Oui, toute ligne K » de la carte posée à Nelson le 14-12-2026, 16:27:34 UTC, sans réponse à l'écriture de ce
  // test ; source : avis de l'expert-comptable sur #896, BOI-TVA-DECLA-30-20-20-30 § 50) : une ligne K sans BT-48, quel que soit
  // le type de client ; la ligne AE reste réservée au « B2B UE ». Écarte RI-1 pour un autre type en AE (son SIREN couvre AE,
  // R-B), une ligne K d'un client sans numéro admise hors « B2B UE », RI-1 pour une ligne S ou E, ou malgré le numéro de TVA.
  test('ri1Manquant : une ligne K sans numéro de TVA du client, quel que soit le type (RI-1/K), ou une ligne AE d’un client « B2B UE » ; jamais pour une autre catégorie ou avec le numéro', () => {
    const zero = (categorie, acheteur) => modele(sourceComplete({
      totalHt: 50, totalTva: 0, totalTtc: 50, datePrestation: '2026-12-10', lieu: { ...LIEU_VIDE, adresse: '1 Hauptstraße', codePays: 'DE' },
      ventilation: [{ tauxTva: 0, totalHt: 50, totalTva: 0 }],
      lignes: [ligneSource({ prixUnitaireHt: 50, totalHt: 50, tauxTva: 0, tvaCategorie: categorie, tvaMotifCode: `VATEX-${categorie}` })],
      acheteur: { ...ACHETEUR, siren: null, siret: null, tvaIntra: null, ...acheteur },
    }));
    for (const categorie of ['K', 'AE']) {
      assert.equal(mc.ri1Manquant(zero(categorie, { typeClient: 'B2B_UE' })), true, `« B2B UE », ${categorie}`);
      assert.equal(mc.ri1Manquant(zero(categorie, { typeClient: 'B2B_UE', tvaIntra: 'DE123456789' })), false, `« B2B UE » avec TVA, ${categorie}`);
      for (const typeClient of ['B2B_FRANCE', 'B2B_HORS_UE', 'ENTITE_PUBLIQUE', 'ASSOCIATION', 'PARTICULIER', null]) {
        // RI-1/K : une ligne K sans numéro, quel que soit le type ; une ligne AE, jamais hors « B2B UE ».
        assert.equal(mc.ri1Manquant(zero(categorie, { typeClient, siren: '845845845' })), categorie === 'K', `${typeClient}, ${categorie}`);
        assert.equal(mc.ri1Manquant(zero(categorie, { typeClient, siren: '845845845', tvaIntra: 'FR12845845845' })), false, `${typeClient} avec TVA, ${categorie}`);
      }
    }
    assert.equal(mc.ri1Manquant(zero('E', { typeClient: 'B2B_UE' })), false, '« B2B UE », exonération E');
    assert.equal(mc.ri1Manquant(modele(sourceComplete({ acheteur: { ...ACHETEUR, typeClient: 'B2B_UE', tvaIntra: null } }))), false, '« B2B UE », ligne S');
  });

  // Décision du contrôle (refusControle), sans base, sur des modèles de pièces émises :
  //  - réglage désactivé : aucun refus des manques ni des écarts (critère 1) ; activé : refus d'une pièce « B2B France » à laquelle
  //    manque une donnée ou qui porte un écart, au message qui les nomme et dit qui complète, sans doublon (critère 3) ;
  //  - B2 : aucun refus des manques ni des écarts pour un autre type de client copié ;
  //  - RI-1, réglage désactivé ou non (critère 6), avant le reste.
  // Écarte un contrôle actif sans réglage, étendu aux autres types, RI-1 placé sous le réglage, un « À compléter » répété.
  test('refusControle : réglage désactivé, aucun refus sauf RI-1 ; activé, refus d’une pièce « B2B France » incomplète ou incohérente, au message qui nomme chaque donnée ; autres types admis (B2)', () => {
    const complete = modele(sourceComplete());
    assert.deepEqual([cfe.refusControle(complete, null, false), cfe.refusControle(complete, null, true)], [null, null]);
    const incomplete = modele(sourceComplete({ acheteur: { ...ACHETEUR, adresseFacturationElectronique: null }, lignes: [ligneSource({ uniteCode: null }), ligneSource({ ordre: 1, uniteCode: null }), ligneSource({ ordre: 2 })], ventilation: [{ tauxTva: 10, totalHt: 36.75, totalTva: 3.68 }] }));
    assert.equal(cfe.refusControle(incomplete, null, false), null, 'réglage désactivé');
    assert.equal(cfe.refusControle(incomplete, null, true), refus({ donnees: [BT49, unite('des lignes 1 et 2')], qui: [QUI.CLIENT, QUI.UNITES] }));
    // Deux données de la même source : « fiche du client » une fois.
    const deuxClient = modele(sourceComplete({ acheteur: { ...ACHETEUR, adresseFacturationElectronique: null, codePays: null } }));
    assert.equal(cfe.refusControle(deuxClient, null, true), refus({ donnees: [BT49, 'pays du site de facturation du client (BT-55)'], qui: [QUI.CLIENT] }));
    // Écart seul : aucune ligne « À compléter » ; manque et écart : les deux, l'écart après.
    const ecart = modele(sourceComplete({ totalTva: 1.25, totalTtc: 13.5, ventilation: [{ tauxTva: 10, totalHt: 12.25, totalTva: 1.25 }] }));
    assert.equal(cfe.refusControle(ecart, null, false), null);
    assert.equal(cfe.refusControle(ecart, null, true), refus({ incoherences: [BR_CO_17('10 %')] }));
    const lesDeux = modele(sourceComplete({ acheteur: { ...ACHETEUR, adresseFacturationElectronique: null }, totalTva: 1.25, totalTtc: 13.5, ventilation: [{ tauxTva: 10, totalHt: 12.25, totalTva: 1.25 }] }));
    assert.equal(cfe.refusControle(lesDeux, null, true), refus({ donnees: [BT49], incoherences: [BR_CO_17('10 %')], qui: [QUI.CLIENT] }));
    // Aucune valeur dans le refus : ni SIREN, ni SIRET, ni TVA, ni montant.
    for (const valeur of ['845845845', '732829320', 'FR44', '12,25', '1,25', '1,23', '12.25']) assert.ok(!cfe.refusControle(lesDeux, null, true).includes(valeur), valeur);
    // B2 : les autres types de client, mêmes manques et même écart, réglage activé.
    for (const typeClient of ['B2B_UE', 'B2B_HORS_UE', 'ENTITE_PUBLIQUE', 'ASSOCIATION', 'PARTICULIER', null]) {
      const autre = modele(sourceComplete({ acheteur: { ...ACHETEUR, typeClient, adresseFacturationElectronique: null, siren: null }, lignes: [ligneSource({ uniteCode: null })], totalTva: 1.25, totalTtc: 13.5, ventilation: [{ tauxTva: 10, totalHt: 12.25, totalTva: 1.25 }] }));
      assert.equal(cfe.refusControle(autre, null, true), null, `${typeClient}`);
    }
    // RI-1 : réglage désactivé ou activé, le même texte, même quand d'autres données manquent.
    const ri1 = modele(sourceComplete({
      totalHt: 50, totalTva: 0, totalTtc: 50, acheteur: { ...ACHETEUR, typeClient: 'B2B_UE', siren: null, tvaIntra: null, adresseFacturationElectronique: null },
      ventilation: [{ tauxTva: 0, totalHt: 50, totalTva: 0 }], lignes: [ligneSource({ prixUnitaireHt: 50, totalHt: 50, tauxTva: 0, uniteCode: null, tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE' })],
    }));
    assert.deepEqual([cfe.refusControle(ri1, null, false), cfe.refusControle(ri1, null, true)], [RI1, RI1]);
  });

  // Point lié de Q1 A et B1 : un avoir n'est refusé que pour un manque ou un écart dont l'identifiant est absent de la liste de
  // sa facture d'origine. Avoir partiel d'une ligne d'une facture de trois lignes sans code d'unité : BT-130 « de la ligne 1 »
  // face à « des lignes 1, 2 et 3 » de l'origine, admis (B1 : libellés non comparés) ; BT-34 absent de l'avoir seul (identité
  // du jour), refusé, nommé seul (BT-49 de l'origine toléré) ; écart BR-CO-17 recopié par un avoir total, admis ; écart propre
  // à l'avoir, refusé. RI-1 : toléré si l'origine le porte aussi, refusé sinon. Écarte une comparaison des libellés, une origine
  // ignorée, une tolérance qui couvrirait aussi les manques propres, RI-1 refusé sur l'avoir d'une facture émise avant le lot.
  test('refusControle d’un avoir : manques et écarts de la facture d’origine tolérés par leur identifiant (B1), manque propre refusé seul ; RI-1 toléré si l’origine le porte', () => {
    const sansUnite = (n) => Array.from({ length: n }, (_, i) => ligneSource({ ordre: i, uniteCode: null }));
    const origine = modele(sourceComplete({ acheteur: { ...ACHETEUR, adresseFacturationElectronique: null }, lignes: sansUnite(3), totalHt: 36.75, totalTva: 3.68, totalTtc: 40.43, ventilation: [{ tauxTva: 10, totalHt: 36.75, totalTva: 3.68 }] }));
    const avoirDe = (extra) => modele(sourceComplete({ type: 'AVOIR', numero: 'A2026-0007', factureOrigine: { numero: 'F2026-0042', dateEmission: '2026-12-14' }, acheteur: { ...ACHETEUR, adresseFacturationElectronique: null }, lignes: sansUnite(1), ...extra }));
    assert.equal(mc.donneesObligatoiresManquantes(origine).find((x) => x.bt === 'BT-130').libelle, 'code d’unité des lignes 1, 2 et 3');
    assert.equal(mc.donneesObligatoiresManquantes(avoirDe()).find((x) => x.bt === 'BT-130').libelle, 'code d’unité de la ligne 1');
    assert.equal(cfe.refusControle(avoirDe(), origine, true), null, 'B1 : même BT, autre libellé');
    assert.equal(cfe.refusControle(avoirDe(), null, true), refus({ donnees: [BT49, unite('de la ligne 1')], qui: [QUI.CLIENT, QUI.UNITES_AVOIR] }), 'sans origine : tout manque compte ; avoir : ses lignes, jamais un brouillon');
    const sansBt34 = avoirDe({ vendeur: { ...VENDEUR, adresseReceptionStatuts: null } });
    assert.equal(cfe.refusControle(sansBt34, origine, true), refus({ donnees: [BT34], qui: [QUI.SOCIETE] }));
    assert.equal(cfe.refusControle(sansBt34, origine, false), null, 'réglage désactivé');
    // Écarts : recopié de l'origine, toléré ; propre à l'avoir, refusé.
    const ventilationEcart = { totalTva: 1.25, totalTtc: 13.5, ventilation: [{ tauxTva: 10, totalHt: 12.25, totalTva: 1.25 }] };
    const origineEcart = modele(sourceComplete(ventilationEcart));
    const avoirEcart = modele(sourceComplete({ type: 'AVOIR', numero: 'A2026-0008', factureOrigine: { numero: 'F2026-0042', dateEmission: '2026-12-14' }, ...ventilationEcart }));
    assert.equal(cfe.refusControle(avoirEcart, origineEcart, true), null);
    assert.equal(cfe.refusControle(avoirEcart, modele(sourceComplete()), true), refus({ incoherences: [BR_CO_17('10 %')] }));
    // B2 sur un avoir : le type copié de l'origine (un avoir le recopie) ; un avoir d'un particulier n'est pas contrôlé.
    const particulier = { ...ACHETEUR, typeClient: 'PARTICULIER', siren: null, siret: null, tvaIntra: null, adresseFacturationElectronique: null };
    assert.equal(cfe.refusControle(avoirDe({ acheteur: particulier, vendeur: { ...VENDEUR, adresseReceptionStatuts: null } }), modele(sourceComplete({ acheteur: particulier })), true), null);
    // RI-1 sur un avoir.
    const ue = (extra) => sourceComplete({
      totalHt: 50, totalTva: 0, totalTtc: 50, acheteur: { ...ACHETEUR, typeClient: 'B2B_UE', siren: null, tvaIntra: null },
      ventilation: [{ tauxTva: 0, totalHt: 50, totalTva: 0 }], lignes: [ligneSource({ prixUnitaireHt: 50, totalHt: 50, tauxTva: 0, tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE' })], ...extra,
    });
    const avoirUe = modele(ue({ type: 'AVOIR', numero: 'A2026-0009', factureOrigine: { numero: 'F2026-0043', dateEmission: '2026-12-14' } }));
    assert.equal(cfe.refusControle(avoirUe, modele(ue()), false), null, 'RI-1 de l’origine : toléré');
    assert.equal(cfe.refusControle(avoirUe, modele(ue({ acheteur: { ...ACHETEUR, typeClient: 'B2B_UE', siren: null, tvaIntra: 'DE123456789' } })), false), RI1, 'RI-1 propre à l’avoir : refusé');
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
    const b = banc('fe2d3b');
    const o = outilsFe2b(b);
    let mc;
    let annee;
    // SIRET du banc : 73282932000074, d'où le SIREN 732829320.
    const SIREN_SOCIETE = '732829320';
    const SOCIETE_BANC = {
      raisonSociale: 'TEST Émetteur K-1b-1', adresse: '1 place des Contrats', codePostal: '14000', ville: 'Caen', codePays: 'FR',
      siren: '', tvaIntra: '', adresseReceptionStatuts: '', optionDebits: false, moyenPaiementAttendu: null, iban: '', bic: '',
    };
    const SOCIETE_COMPLETE = { ...SOCIETE_BANC, siren: SIREN_SOCIETE, tvaIntra: `FR44${SIREN_SOCIETE}`, adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS` };
    const regler = (champs) => b.ok(b.appeler('put', '/company', champs));
    const controle = (valeur) => regler({ controleFactureElectronique: valeur });
    // Réglage activé le temps d'un parcours, puis désactivé, même en cas d'échec : un test ne lit jamais l'état laissé par un autre.
    const avecControle = async (parcours) => {
      await controle(true);
      try { await parcours(); } finally { await controle(false); }
    };
    let uniteHeure;

    before(async () => {
      mc = await import('../dist/src/domaines/factures/modeleCanonique.js');
      annee = Number(b.jour.slice(0, 4));
      uniteHeure = o.unite('heure FE-2d-3b');
      await o.creerCorrespondance(uniteHeure, 'HUR');
    });

    // --- Clients (modèle : modele-canonique-fe2d3a.test.mjs) ---
    const clientDe = async (typeClient, { siren = false, tva = null, bt49 = false, codePays = 'FR', libelle = typeClient } = {}) => {
      let client;
      for (let essai = 1; ; essai += 1) {
        const s = siren ? b.sirenLibre() : null;
        const corps = {
          raisonSociale: `TEST FE-2d-3b ${libelle} ${b.suffixe()}`, typeClient,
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
    const L = (extra = {}) => ({ designation: `TEST FE-2d-3b ligne ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20, ...extra });
    const brouillon = (client, lignes = [L({ unite: uniteHeure })], auth = b.par('SA')) => o.brouillon(lignes, auth, client);
    const lignesDe = async (id) => (await b.sql.query('SELECT "id", "ordre" FROM "FactureLigne" WHERE "factureId" = $1 ORDER BY "ordre"', [id])).rows;
    // État de la pièce relu en SQL brut (montants en texte : aucun flottant).
    const piece = async (id) => (await b.sql.query(`SELECT "statut", "type", "numero", "annee", "emisLe", "identiteEmetteurId", "mentionsLegalesVersionId", "ecrituresScellees",
      "clientTypeClient", "clientTvaIntra", "totalHt"::text, "totalTva"::text, "totalTtc"::text FROM "Facture" WHERE "id" = $1`, [id])).rows[0];
    const ventilation = async (id) => (await b.sql.query('SELECT "tauxTva"::text, "totalHt"::text, "totalTva"::text, "totalTtc"::text FROM "FactureVentilationTva" WHERE "factureId" = $1 ORDER BY "tauxTva" DESC', [id])).rows;
    const sequenceAvoir = async () => (await b.sql.query('SELECT "dernierNumero" FROM "SequenceAvoir" WHERE "annee" = $1', [annee])).rows[0]?.dernierNumero ?? 0;
    const numero = (rang) => `F${annee}-${String(rang).padStart(4, '0')}`;
    // Rangs des factures numérotées de l'année : 1 à n sans trou, n étant le dernier numéro de la séquence.
    const sansTrou = async () => {
      const rangs = (await b.sql.query('SELECT "numero" FROM "Facture" WHERE "type" = \'FACTURE\' AND "annee" = $1 AND "numero" IS NOT NULL', [annee])).rows.map((r) => Number(r.numero.split('-').pop())).sort((x, y) => x - y);
      assert.deepEqual(rangs, Array.from({ length: rangs.length }, (_, i) => i + 1), 'numéros des factures de l’année : de 1 à n, sans trou');
      assert.equal(await b.sequence(annee), rangs.length, 'séquence au dernier numéro attribué');
    };

    // Refus de l'émission par le contrôle : 409 au message exact, empreinte de toute la base inchangée (b.refuse : séquence, pièce,
    // lignes, ventilation, copies, identité figée, écritures, journaux), puis, en clair, le brouillon intact et la séquence au
    // même rang.
    const emissionRefusee = async (id, message, quoi, auth = b.par('SA')) => {
      const sequence = await b.sequence(annee);
      const avant = await piece(id);
      await b.refuse(() => b.emettre(id, auth), 409, message, quoi);
      assert.equal(await b.sequence(annee), sequence, `${quoi} : aucun numéro consommé`);
      const apres = await piece(id);
      assert.deepEqual(apres, avant, `${quoi} : brouillon inchangé`);
      assert.deepEqual([apres.statut, apres.numero, apres.identiteEmetteurId, apres.clientTypeClient], ['BROUILLON', null, null, null], `${quoi} : brouillon sans numéro ni copie`);
    };
    // Émission admise : le numéro suivant de la séquence, sans trou.
    const emissionAdmise = async (id, quoi, auth = b.par('SA')) => {
      const sequence = await b.sequence(annee);
      const res = await b.emettre(id, auth);
      assert.equal(res.status, 200, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      assert.equal(res.body.statut, 'EMISE', quoi);
      assert.equal(res.body.numero, numero(sequence + 1), `${quoi} : numéro suivant de la séquence`);
      return res.body;
    };

    // BR-CO-17 : ventilation et totaux du brouillon posés en SQL, cohérents entre eux (TTC = HT + TVA par taux et au total ; la
    // garde de cohérence des pièces émises le vérifie à la validation), lignes inchangées ; `tva` : { taux: 'montant' }.
    const poserTva = async (id, tva) => {
      for (const [taux, montant] of Object.entries(tva)) {
        const maj = await b.sql.query('UPDATE "FactureVentilationTva" SET "totalTva" = $3::numeric, "totalTtc" = "totalHt" + $3::numeric WHERE "factureId" = $1 AND "tauxTva" = $2::numeric', [id, taux, montant]);
        assert.equal(maj.rowCount, 1, `ventilation à ${taux} % du brouillon ${id}`);
      }
      await b.sql.query(`UPDATE "Facture" SET "totalTva" = (SELECT sum("totalTva") FROM "FactureVentilationTva" WHERE "factureId" = $1),
        "totalTtc" = "totalHt" + (SELECT sum("totalTva") FROM "FactureVentilationTva" WHERE "factureId" = $1) WHERE "id" = $1 AND "statut" = 'BROUILLON'`, [id]);
    };
    // Brouillon d'une ligne de 12,25 € à 10 % (base × taux = 1,225 €, attendu 1,23 €), et en option une ligne de 10,03 € à 20 %
    // (2,006 €, attendu 2,01 €), unités codées : ventilation calculée par la route, relue avant la pose.
    const brouillonBrCo17 = async (client, { vingt = false } = {}) => {
      const p = await brouillon(client, [L({ prixUnitaireHt: 12.25, tauxTva: 10, unite: uniteHeure }), ...(vingt ? [L({ prixUnitaireHt: 10.03, tauxTva: 20, unite: uniteHeure })] : [])]);
      assert.deepEqual(await ventilation(p.id), [
        ...(vingt ? [{ tauxTva: '20.00', totalHt: '10.03', totalTva: '2.01', totalTtc: '12.04' }] : []),
        { tauxTva: '10.00', totalHt: '12.25', totalTva: '1.23', totalTtc: '13.48' },
      ], 'ventilation calculée par la route : TVA arrondie « moitié vers le haut » sur la base du taux');
      return p;
    };

    // -------------------------------------------------------------------------------------------------------------------------
    // Réglage de la société (critère 2 ; cadrage, section 3, point 1)
    // -------------------------------------------------------------------------------------------------------------------------

    // Cadrage, section 3, point 1 : « CompanySettings.controleFactureElectronique BOOLEAN NOT NULL DEFAULT false. Lu par GET
    // /api/company (tous les lecteurs actuels de la société ; ce n'est pas une donnée sensible) ». Base neuve : désactivé (Q1 A :
    // « désactivé par défaut »), lu par chaque compte connecté et par la clé company:read, jamais nul. Écarte une colonne
    // facultative (trois états), une valeur par défaut vraie, un champ réservé à l'administration ou absent de la clé.
    test('réglage : colonne booléenne obligatoire, désactivée par défaut, lue par chaque compte et par la clé company:read', async () => {
      const [colonne] = (await b.sql.query(`SELECT data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'CompanySettings' AND column_name = 'controleFactureElectronique'`)).rows;
      assert.deepEqual(colonne, { data_type: 'boolean', is_nullable: 'NO', column_default: 'false' });
      const [migration] = (await b.sql.query('SELECT "finished_at", "rolled_back_at" FROM "_prisma_migrations" WHERE "migration_name" = $1', ['20261214160000_controle_facture_electronique'])).rows;
      assert.ok(migration?.finished_at && !migration.rolled_back_at, 'migration du lot appliquée');
      for (const code of ['SA', ...ADMINISTRATION.slice(1), ...ASSISTANTES, ...AUTRES_TYPES]) {
        const societe = await b.sansEcriture(() => b.appeler('get', '/company', undefined, b.par(code)), 200, `GET /api/company par ${code}`);
        assert.equal(societe.controleFactureElectronique, false, `lu par ${code}`);
      }
      const cle = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé société FE-2d-3b ${b.suffixe()}`, scopes: ['company:read'] }), 201);
      const parCle = await b.ok(b.appeler('get', '/v1/company', undefined, b.entete(cle.apiKey)));
      assert.equal(parCle.controleFactureElectronique, false, 'lu par la clé company:read');
    });

    // Critère 2 : « Réglage activé par le super administrateur : journalisé (avant faux, après vrai) ». Une entrée
    // SOCIETE/MODIFICATION par changement, avec l'avant et l'après du seul réglage ; un renvoi identique n'écrit rien ; un corps
    // sans le champ le garde ; désactivé, l'entrée inverse. Le journal se lit par l'administration. Écarte un réglage non
    // journalisé, un journal qui omettrait l'avant, une écriture du réglage par un corps qui ne le porte pas.
    test('critère 2 : le super administrateur active puis désactive le réglage ; chaque changement est journalisé (avant faux, après vrai, puis l’inverse), un renvoi identique n’écrit rien', async () => {
      await controle(false);
      const entreesDe = async (appel) => {
        const depuis = await o.instant();
        const res = await appel();
        return { res, entrees: (await o.journalAdmin(depuis)).filter((e) => e.type === 'SOCIETE') };
      };
      try {
        const activation = await entreesDe(() => b.appeler('put', '/company', { controleFactureElectronique: true }));
        assert.equal(activation.res.status, 200, JSON.stringify(activation.res.body));
        assert.equal(activation.res.body.controleFactureElectronique, true);
        assert.equal(activation.entrees.length, 1, 'une entrée');
        const [entree] = activation.entrees;
        assert.deepEqual([entree.domaine, entree.type, entree.action, entree.auteurId, entree.avant, entree.apres],
          ['REGLAGES', 'SOCIETE', 'MODIFICATION', b.secours.id, { controleFactureElectronique: false }, { controleFactureElectronique: true }]);
        const [enBase] = (await b.sql.query('SELECT "controleFactureElectronique" FROM "CompanySettings" WHERE "id" = \'singleton\'')).rows;
        assert.equal(enBase.controleFactureElectronique, true);
        for (const code of ADMINISTRATION) {
          const journal = await b.ok(b.appeler('get', '/journal-administration?type=SOCIETE', undefined, b.par(code)));
          assert.deepEqual(journal.entrees.find((e) => e.id === entree.id)?.apres, { controleFactureElectronique: true }, `journal lu par ${code}`);
        }
        const identique = await entreesDe(() => b.appeler('put', '/company', { controleFactureElectronique: true }));
        assert.deepEqual([identique.res.status, identique.entrees.length], [200, 0], 'renvoi identique : aucune entrée');
        const sansLeChamp = await entreesDe(() => b.appeler('put', '/company', { ville: 'Caen' }));
        assert.deepEqual([sansLeChamp.res.status, sansLeChamp.res.body.controleFactureElectronique, sansLeChamp.entrees.length], [200, true, 0], 'corps sans le champ : réglage gardé');
        const desactivation = await entreesDe(() => b.appeler('put', '/company', { controleFactureElectronique: false }));
        assert.equal(desactivation.res.status, 200);
        assert.deepEqual(desactivation.entrees.map((e) => [e.action, e.avant, e.apres]), [['MODIFICATION', { controleFactureElectronique: true }, { controleFactureElectronique: false }]]);
      } finally {
        await controle(false);
      }
    });

    // Critère 2 : « refusé (403) aux autres comptes ; valeur non booléenne refusée (400) ». Écriture réservée au super
    // administrateur (requireSuperAdmin) : chaque autre compte reçoit 403, une clé d'intégration et un appel sans session 401,
    // sans rien écrire, que le réglage soit désactivé ou activé. Valeurs non booléennes (texte « true », 1, 0, null, « oui »,
    // objet, tableau, texte vide) : 400 au message exact, sans rien écrire (ni la société, ni le journal), y compris quand un
    // autre champ valide les accompagne. Écarte un réglage ouvert à l'administrateur ou au directeur, une coercition (« true »
    // lu vrai, null lu faux, 0 lu faux), une écriture partielle.
    test('critère 2 : les autres comptes reçoivent 403, une clé et un appel sans session 401 ; une valeur non booléenne est refusée en 400, sans rien écrire', async () => {
      const cle = await o.cleIntegration();
      for (const etat of [false, true]) {
        await controle(etat);
        try {
          for (const code of [...ADMINISTRATION.slice(1), ...ASSISTANTES, ...AUTRES_TYPES]) {
            await b.refuse(() => b.appeler('put', '/company', { controleFactureElectronique: !etat }, b.par(code)), 403, REFUS_SUPER_ADMIN, `PUT par ${code}, réglage ${etat}`);
          }
          await b.refuse(() => b.appeler('put', '/company', { controleFactureElectronique: !etat }, b.entete(cle.apiKey)), 401, REFUS.session, `PUT par une clé, réglage ${etat}`);
          await b.refuse(() => b.appeler('put', '/company', { controleFactureElectronique: !etat }, null), 401, REFUS.authentification, `PUT sans session, réglage ${etat}`);
          for (const valeur of ['true', 'false', 1, 0, null, 'oui', '', {}, []]) {
            await b.refuse(() => b.appeler('put', '/company', { controleFactureElectronique: valeur }), 400, REFUS_REGLAGE, `valeur ${JSON.stringify(valeur)}, réglage ${etat}`);
            await b.refuse(() => b.appeler('put', '/company', { ville: 'Bayeux', controleFactureElectronique: valeur }), 400, REFUS_REGLAGE, `valeur ${JSON.stringify(valeur)} avec un autre champ, réglage ${etat}`);
          }
          assert.equal((await b.ok(b.appeler('get', '/company'))).controleFactureElectronique, etat);
        } finally {
          await controle(false);
        }
      }
    });

    // -------------------------------------------------------------------------------------------------------------------------
    // Critère 1 : réglage désactivé, aucun refus de ce lot sauf RI-1
    // -------------------------------------------------------------------------------------------------------------------------

    // Critère 1 : « Réglage désactivé (défaut) : aucune émission n'est refusée par ce lot, sauf RI-1 ; un brouillon « B2B France »
    // incomplet s'émet comme avant. » Société du banc (sans SIREN, TVA ni BT-34), client sans BT-49, ligne sans unité ; une TVA
    // posée à 0,02 € de base × taux (BR-CO-17) ; une ligne à 20 % et une ligne hors champ (BR-O-11, BR-O-12) : chacune s'émet, au
    // numéro suivant, montants de la pièce gardés. Écarte un contrôle actif sans le réglage.
    test('critère 1 : réglage désactivé, un brouillon « B2B France » incomplet, une TVA écartée de 0,02 € et une catégorie hors champ mêlée s’émettent comme avant', async () => {
      await regler(SOCIETE_BANC);
      try {
        assert.equal((await b.ok(b.appeler('get', '/company'))).controleFactureElectronique, false);
        const incomplet = await clientDe('B2B_FRANCE', { siren: true, libelle: 'critère 1' });
        const p1 = await brouillon(incomplet, [L()]);
        await emissionAdmise(p1.id, 'brouillon « B2B France » incomplet');
        await regler(SOCIETE_COMPLETE);
        const client = await complet('critère 1 complet');
        const p2 = await brouillonBrCo17(client);
        await poserTva(p2.id, { 10: '1.25' });
        await emissionAdmise(p2.id, 'TVA écartée de 0,02 €');
        assert.deepEqual((await ventilation(p2.id)).map((v) => v.totalTva), ['1.25'], 'TVA figée telle que posée');
        const casO = await o.creerCas('O');
        const p3 = await brouillon(client, [L({ unite: uniteHeure }), L({ tauxTva: 0, casTvaZeroId: casO.id, unite: uniteHeure })]);
        await emissionAdmise(p3.id, 'catégorie hors champ mêlée');
        await sansTrou();
      } finally {
        await regler(SOCIETE_COMPLETE);
      }
    });

    // -------------------------------------------------------------------------------------------------------------------------
    // Critère 3 : refus avant le numéro d'un brouillon auquel manque une donnée
    // -------------------------------------------------------------------------------------------------------------------------

    // Critère 3 : « Réglage activé : un brouillon auquel manque une donnée de la liste est refusé (409) au message qui la nomme ;
    // la séquence, la pièce, ses lignes, les écritures et le journal sont inchangés ; complété, il s'émet avec le numéro attendu
    // (aucun trou). » Client « B2B France » sans BT-49, ligne sans unité : refus pour chaque compte de l'administration et pour
    // l'assistante technique sur le brouillon de son poste (les deux assistantes), empreinte de toute la base inchangée à chaque
    // fois ; l'unité posée seule, le refus ne nomme plus que BT-49 ; BT-49 saisi, il s'émet au rang suivant. Lectures écartées :
    // un refus après la séquence qui laisserait un trou, une copie ou une identité figée restées, un refus réservé à un compte,
    // un message figé à la première lecture.
    test('critère 3 : réglage activé, un brouillon « B2B France » sans BT-49 ni code d’unité est refusé (409) par chaque compte qui émet, sans rien écrire ; complété, il s’émet au numéro suivant, sans trou', async () => {
      await regler(SOCIETE_COMPLETE);
      await avecControle(async () => {
        const client = await clientDe('B2B_FRANCE', { siren: true, libelle: 'critère 3' });
        const p = await brouillon(client, [L()]);
        const message = refus({ donnees: [BT49, unite('de la ligne 1')], qui: [QUI.CLIENT, QUI.UNITES] });
        for (const code of ADMINISTRATION) await emissionRefusee(p.id, message, `émission par ${code}`, b.par(code));
        const deLAssistante = await brouillon(client, [L()], b.par('AT'));
        for (const code of ASSISTANTES) await emissionRefusee(deLAssistante.id, message, `émission par ${code}`, b.par(code));
        // Aucune valeur dans le refus.
        for (const valeur of [client.siren, SIREN_SOCIETE, '100,00', '120,00']) assert.ok(!message.includes(valeur), valeur);
        const [ligne] = await lignesDe(p.id);
        await b.ok(o.patch(p.id, ligne.id, { unite: uniteHeure }));
        await emissionRefusee(p.id, refus({ donnees: [BT49], qui: [QUI.CLIENT] }), 'unité posée, BT-49 manquant');
        await modifierClient(client, { adresseFacturationElectronique: client.siren });
        const emise = await emissionAdmise(p.id, 'brouillon complété');
        assert.equal((await piece(p.id)).clientTypeClient, 'B2B_FRANCE');
        assert.ok(emise.numero.startsWith(`F${annee}-`));
        await sansTrou();
        // L'assistante émet aussi le brouillon de son poste une fois complété (unité posée).
        const [ligneAt] = await lignesDe(deLAssistante.id);
        await b.ok(o.patch(deLAssistante.id, ligneAt.id, { unite: uniteHeure }, b.par('AT')));
        await emissionAdmise(deLAssistante.id, 'brouillon de l’assistante complété', b.par('AT'));
        await sansTrou();
      });
    });

    // B2 (cadrage, section 3, point 3 ; critère 5, second tiret) : « Réglage activé : une facture d'un particulier ou d'un client
    // « B2B hors UE » sans code d'unité s'émet » ; « Entité publique » et « Association », hors du périmètre du signal de
    // FE-2d-3a, de même (choix par défaut, à confirmer) ; « B2B UE » sans ligne K ni AE de même (seul RI-1 le concerne). Chaque
    // brouillon sans unité, avec ses autres manques (société sans BT-34), s'émet. Écarte un contrôle étendu à tout type de client.
    test('B2 : réglage activé, les factures d’un particulier, d’un client « B2B hors UE », « B2B UE » (sans ligne K ni AE), « Entité publique » ou « Association » sans code d’unité s’émettent', async () => {
      await regler({ ...SOCIETE_COMPLETE, adresseReceptionStatuts: '' });
      try {
        await avecControle(async () => {
          for (const [type, options] of [['PARTICULIER', {}], ['B2B_HORS_UE', { codePays: 'CH' }], ['B2B_UE', { codePays: 'DE' }], ['ENTITE_PUBLIQUE', { siren: true }], ['ASSOCIATION', {}]]) {
            const client = await clientDe(type, { ...options, libelle: `B2 ${type}` });
            const p = await brouillon(client, [L(), L()]);
            if (type === 'PARTICULIER') await b.ok(b.modifierBrouillon(p.id, { datePrestation: fr(b.jour) }));
            await emissionAdmise(p.id, `client ${type}`);
            assert.equal((await piece(p.id)).clientTypeClient, type);
          }
          // Témoin : le même brouillon d'un client « B2B France » est refusé.
          const pro = await complet('B2 témoin');
          const temoin = await brouillon(pro, [L(), L()]);
          await emissionRefusee(temoin.id, refus({ donnees: [BT34, unite('des lignes 1 et 2')], qui: [QUI.SOCIETE, QUI.UNITES] }), 'témoin « B2B France »');
        });
      } finally {
        await regler(SOCIETE_COMPLETE);
      }
    });

    // -------------------------------------------------------------------------------------------------------------------------
    // Critère 4 : écarts du format
    // -------------------------------------------------------------------------------------------------------------------------

    // Critère 4 : « une ventilation dont la TVA s'écarte de plus de 0,01 € de base × taux est refusée (pièce posée en SQL, aucune
    // route ne la produit) ; un écart de 0,01 € exactement est admis ». Ligne de 12,25 € à 10 % : base × taux = 1,225 €, attendu
    // 1,23 € (arrondi « moitié vers le haut », comme tvaDuTaux). TVA posée :
    //  - 1,24 € (écart +0,01), admise, figée à 1,24 € (aucun montant corrigé, critère 7) : écarte la tolérance stricte, la
    //    comparaison au produit non arrondi (écart 0,015), la troncature et l'arrondi au pair (attendu 1,22 € : écart 0,02) ;
    //  - 1,22 € (écart −0,01), admise : borne basse ;
    //  - 1,25 € (écart +0,02), refusée : écarte la tolérance d'une unité de devise (norme, EXIGENCES l. 486) ;
    //  - 1,21 € (écart −0,02), refusée : écarte une comparaison d'un seul côté, la troncature et l'arrondi au pair (écart 0,01) ;
    //  - deux taux, 20 % juste (2,01 €) et 10 % à 1,25 € : refusée, seul le 10 % nommé (écarte un contrôle du premier taux seul) ;
    //  - deux taux compensés, 20 % à 2,03 € (+0,02) et 10 % à 1,21 € (−0,02), total 3,24 € = 2,01 + 1,23 : refusée, les deux
    //    nommés (écarte un contrôle du total BT-110 seul).
    // Chaque refus : 409 au message exact, empreinte de toute la base inchangée (la ventilation posée reste celle du brouillon).
    // B2 : la même pièce d'un client « B2B hors UE » s'émet. Témoin exact des arrondis (BigInt, hors du code).
    test('critère 4 : réglage activé, BR-CO-17 : TVA écartée de 0,01 € de base × taux admise et figée telle quelle, de 0,02 € refusée (409), taux par taux, sans rien écrire', async () => {
      assert.deepEqual([exact.tva(1225n, '10'), exact.tva(1225n, '10', exact.tronque), exact.tva(1225n, '10', exact.auPair), exact.tva(1003n, '20')], [123n, 122n, 122n, 201n], 'témoin');
      await regler(SOCIETE_COMPLETE);
      await avecControle(async () => {
        const client = await complet('BR-CO-17');
        for (const montant of ['1.24', '1.22']) {
          const p = await brouillonBrCo17(client);
          await poserTva(p.id, { 10: montant });
          await emissionAdmise(p.id, `TVA à ${montant} € (écart de 0,01 €)`);
          const emise = await piece(p.id);
          assert.deepEqual([emise.totalHt, emise.totalTva, emise.totalTtc], ['12.25', montant, (12.25 + Number(montant)).toFixed(2)], `${montant} : totaux figés tels que posés`);
          assert.deepEqual(await ventilation(p.id), [{ tauxTva: '10.00', totalHt: '12.25', totalTva: montant, totalTtc: (12.25 + Number(montant)).toFixed(2) }]);
          const tvaEcrite = (await b.sql.query('SELECT "credit"::text FROM "EcritureFacture" WHERE "factureId" = $1 AND "tauxTva" = 10', [p.id])).rows;
          assert.deepEqual(tvaEcrite, [{ credit: montant }], `${montant} : écriture de TVA au montant figé`);
        }
        for (const montant of ['1.25', '1.21']) {
          const p = await brouillonBrCo17(client);
          await poserTva(p.id, { 10: montant });
          await emissionRefusee(p.id, refus({ incoherences: [BR_CO_17('10 %')] }), `TVA à ${montant} € (écart de 0,02 €)`);
          assert.deepEqual((await ventilation(p.id)).map((v) => v.totalTva), [montant], 'ventilation du brouillon inchangée');
        }
        const unSeul = await brouillonBrCo17(client, { vingt: true });
        await poserTva(unSeul.id, { 10: '1.25' });
        await emissionRefusee(unSeul.id, refus({ incoherences: [BR_CO_17('10 %')] }), 'second taux seul écarté');
        const compense = await brouillonBrCo17(client, { vingt: true });
        await poserTva(compense.id, { 20: '2.03', 10: '1.21' });
        assert.equal((await piece(compense.id)).totalTva, '3.24', 'total égal à celui de la ventilation juste (2,01 + 1,23)');
        await emissionRefusee(compense.id, refus({ incoherences: [BR_CO_17('20 %'), BR_CO_17('10 %')] }), 'écarts compensés');
        const juste = await brouillonBrCo17(client, { vingt: true });
        await emissionAdmise(juste.id, 'ventilation de la route, sans écart');
        // B2 : client « B2B hors UE », même écart de 0,02 €, admis.
        const horsUe = await clientDe('B2B_HORS_UE', { codePays: 'CH', libelle: 'BR-CO-17 hors UE' });
        const pHorsUe = await brouillonBrCo17(horsUe);
        await poserTva(pHorsUe.id, { 10: '1.25' });
        await emissionAdmise(pHorsUe.id, 'écart de 0,02 € d’un client « B2B hors UE »');
        await sansTrou();
      });
    });

    // Critère 4 : « BR-O-11 et BR-O-12 refusés » (cadrage, section 3, point 4 : « une entrée BG-23 de catégorie O et une autre
    // entrée ; [...] une entrée O et une ligne d'une autre catégorie »). Une ligne à 20 % et une ligne hors champ (cas O), client
    // « B2B France » complet : refusée (409) au message qui nomme les deux règles, sans « À compléter », sans rien écrire. Témoin :
    // une pièce toute hors champ s'émet. Écarte BR-O non contrôlé, ou une pièce hors champ seule refusée.
    test('critère 4 : réglage activé, une facture qui mêle la catégorie hors champ (O) à une autre est refusée (BR-O-11, BR-O-12) ; une facture toute hors champ s’émet', async () => {
      await regler(SOCIETE_COMPLETE);
      await avecControle(async () => {
        const casO = await o.creerCas('O');
        const client = await complet('BR-O');
        const melee = await brouillon(client, [L({ unite: uniteHeure }), L({ tauxTva: 0, casTvaZeroId: casO.id, unite: uniteHeure })]);
        await emissionRefusee(melee.id, refus({ incoherences: [BR_O_11, BR_O_12] }), 'catégorie O mêlée');
        const horsChamp = await brouillon(client, [L({ tauxTva: 0, casTvaZeroId: casO.id, unite: uniteHeure }), L({ tauxTva: 0, casTvaZeroId: casO.id, unite: uniteHeure })]);
        await emissionAdmise(horsChamp.id, 'pièce toute hors champ');
      });
    });

    // -------------------------------------------------------------------------------------------------------------------------
    // Critère 5 : avoirs (point lié de Q1 A, B1, B2)
    // -------------------------------------------------------------------------------------------------------------------------

    // Critère 5 : « Avoir (total et partiel) d'une facture émise avant l'activation et à laquelle manquent des données : admis si
    // l'avoir n'a pas d'autre manque » ; « Avoir partiel d'une ligne d'une facture de trois lignes sans code d'unité : admis
    // (B1). » Deux factures « B2B France » sans BT-49, trois lignes sans unité, émises réglage désactivé ; réglage activé : avoir
    // total de la première (copies, lignes et ventilation recopiées) ; avoirs partiels de la seconde, une ligne sans unité (BT-130
    // « de la ligne 1 » face à « des lignes 1, 2 et 3 »), puis une ligne d'unité codée. Montants de l'avoir partiel : 100,00 € à
    // 20 %, TVA 20,00 € (différence des arrondis des bases cumulées). Écarte un avoir refusé pour un manque de son origine (la
    // facture ne serait plus corrigeable), une comparaison des libellés.
    test('critère 5 : réglage activé, l’avoir total et l’avoir partiel (une ligne sans unité sur trois, B1) d’une facture émise avant l’activation, sans BT-49 ni codes d’unité, sont admis', async () => {
      await regler(SOCIETE_COMPLETE);
      const client = await clientDe('B2B_FRANCE', { siren: true, libelle: 'critère 5 admis' });
      const f1 = await brouillon(client, [L(), L(), L()]);
      const f2 = await brouillon(client, [L(), L(), L()]);
      await emissionAdmise(f1.id, 'facture 1, réglage désactivé');
      await emissionAdmise(f2.id, 'facture 2, réglage désactivé');
      const origine = await mc.lireModeleCanonique(b.prisma, f2.id);
      assert.deepEqual(mc.donneesObligatoiresManquantes(origine).map((x) => [x.bt, x.libelle]), [['BT-49', 'adresse électronique de facturation du client'], ['BT-130', 'code d’unité des lignes 1, 2 et 3']]);
      await avecControle(async () => {
        const sequence = await sequenceAvoir();
        const total = await b.ok(b.avoirTotal(f1.id));
        assert.equal(total.statut, 'ANNULEE');
        assert.equal(total.avoir.numero, `A${annee}-${String(sequence + 1).padStart(4, '0')}`);
        const partiel = await b.ok(o.avoirPartiel(f2.id, [{ designation: 'TEST FE-2d-3b avoir sans unité', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }]), 201);
        const modeleAvoir = await mc.lireModeleCanonique(b.prisma, partiel.id);
        assert.deepEqual(mc.donneesObligatoiresManquantes(modeleAvoir).map((x) => [x.bt, x.libelle]), [['BT-49', 'adresse électronique de facturation du client'], ['BT-130', 'code d’unité de la ligne 1']], 'B1 : même BT, autre libellé');
        assert.deepEqual([partiel.totalHt, partiel.totalTva, partiel.totalTtc], [100, 20, 120]);
        await b.ok(o.avoirPartiel(f2.id, [{ designation: 'TEST FE-2d-3b avoir codé', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 50, tauxTva: 20, unite: uniteHeure }]), 201);
        assert.equal(await sequenceAvoir(), sequence + 3, 'trois avoirs numérotés');
      });
    });

    // Critère 5 : « refusé pour un manque propre ». Facture « B2B France » sans BT-49, unités codées, émise réglage désactivé, la
    // société complète. Réglage activé, l'adresse de réception des statuts (BT-34) retirée des réglages : l'avoir copie l'identité
    // de la société du jour (BT-34 absent), que l'origine portait : l'avoir total et l'avoir partiel sont refusés (409) au message
    // qui nomme BT-34 seul (BT-49, de l'origine, toléré), pour chaque compte de l'administration, sans rien écrire (facture
    // restée émise, séquence des avoirs au même rang) ; BT-34 rétabli, un avoir partiel d'une ligne sans unité est refusé pour
    // BT-130, propre (l'origine n'en manquait pas), puis celui d'une ligne d'unité codée est admis. Écarte une tolérance qui
    // couvrirait tout manque d'un avoir, un contrôle oublié dans l'une des deux routes d'avoir.
    test('critère 5 : réglage activé, l’avoir total ou partiel auquel manque une donnée propre (BT-34 de l’identité du jour, code d’unité de sa ligne) est refusé (409), nommée seule, sans rien écrire', async () => {
      await regler(SOCIETE_COMPLETE);
      const client = await clientDe('B2B_FRANCE', { siren: true, libelle: 'critère 5 propre' });
      const f = await brouillon(client, [L({ unite: uniteHeure }), L({ unite: uniteHeure })]);
      await emissionAdmise(f.id, 'facture sans BT-49, réglage désactivé');
      const messageBt34 = refus({ donnees: [BT34], qui: [QUI.SOCIETE] });
      const ligneCodee = { designation: 'TEST FE-2d-3b avoir', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20, unite: uniteHeure };
      await avecControle(async () => {
        await regler({ adresseReceptionStatuts: '' });
        try {
          const sequence = await sequenceAvoir();
          for (const code of ADMINISTRATION) {
            await b.refuse(() => b.avoirTotal(f.id, b.par(code)), 409, messageBt34, `avoir total par ${code}`);
            await b.refuse(() => o.avoirPartiel(f.id, [ligneCodee], {}, b.par(code)), 409, messageBt34, `avoir partiel par ${code}`);
          }
          assert.equal(await sequenceAvoir(), sequence, 'aucun numéro d’avoir consommé');
          assert.equal((await piece(f.id)).statut, 'EMISE', 'facture restée émise');
          assert.deepEqual(await o.avoirsDe(f.id), [], 'aucun avoir');
        } finally {
          await regler({ adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS` });
        }
        await b.refuse(() => o.avoirPartiel(f.id, [{ ...ligneCodee, unite: undefined }]), 409, refus({ donnees: [unite('de la ligne 1')], qui: [QUI.UNITES_AVOIR] }), 'avoir partiel d’une ligne sans unité');
        const sansCorrespondance = o.unite('unité sans code FE-2d-3b');
        await b.refuse(() => o.avoirPartiel(f.id, [{ ...ligneCodee, unite: sansCorrespondance }]), 409, refus({ donnees: [unite('de la ligne 1')], qui: [QUI.UNITES_AVOIR] }), 'avoir partiel d’une unité sans correspondance');
        await b.ok(o.avoirPartiel(f.id, [ligneCodee]), 201);
      });
    });

    // Critère 5 pour l'assistante technique (AT-4 : avoirs des factures de son poste) : même refus du manque propre, même
    // tolérance des manques de l'origine. Écarte un contrôle propre à l'administration.
    test('critère 5 : l’assistante technique reçoit le même refus du manque propre sur l’avoir d’une facture de son poste, et l’avoir est admis une fois la donnée rétablie', async () => {
      await regler(SOCIETE_COMPLETE);
      const client = await clientDe('B2B_FRANCE', { siren: true, libelle: 'critère 5 assistante' });
      const f = await brouillon(client, [L()], b.par('AT'));
      await emissionAdmise(f.id, 'facture de l’assistante, réglage désactivé', b.par('AT'));
      await avecControle(async () => {
        await regler({ adresseReceptionStatuts: '' });
        try {
          for (const code of ASSISTANTES) await b.refuse(() => b.avoirTotal(f.id, b.par(code)), 409, refus({ donnees: [BT34], qui: [QUI.SOCIETE] }), `avoir total par ${code}`);
        } finally {
          await regler({ adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS` });
        }
        const total = await b.ok(b.avoirTotal(f.id, b.par('AT2')));
        assert.equal(total.statut, 'ANNULEE');
      });
    });

    // Périmètre (AT-3, AT-4 ; MODELE-DROITS-COMPTES.md, « Factures de l'assistante technique » : « une pièce hors de ce périmètre
    // lui répond 404, avant tout autre refus propre à la pièce ») : réglage activé, le brouillon incomplet d'un compte de
    // l'administration et l'avoir d'une facture de l'administration auquel manquerait une donnée propre répondent 404 « Facture
    // introuvable. » à chaque assistante technique, sans rien écrire et sans le message du contrôle, qui nommerait les données
    // manquantes de la pièce ; témoins : l'administration reçoit, sur les mêmes pièces, le refus du contrôle. Écarte un périmètre
    // ouvert, un contrôle qui répondrait avant le refus de périmètre (audit des droits de #896, T1).
    test('périmètre : réglage activé, l’assistante technique reçoit 404 sans le refus du contrôle pour l’émission et les avoirs d’une pièce de l’administration', async () => {
      await regler(SOCIETE_COMPLETE);
      const client = await clientDe('B2B_FRANCE', { siren: true, libelle: 'périmètre' });
      const brouillonAdmin = await brouillon(client, [L()]);
      const factureAdmin = await brouillon(client, [L({ unite: uniteHeure })]);
      await emissionAdmise(factureAdmin.id, 'facture de l’administration, réglage désactivé');
      const ligneCodee = { designation: 'TEST FE-2d-3b avoir périmètre', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20, unite: uniteHeure };
      await avecControle(async () => {
        await regler({ adresseReceptionStatuts: '' });
        try {
          for (const code of ASSISTANTES) {
            await b.refuse(() => b.emettre(brouillonAdmin.id, b.par(code)), 404, REFUS.factureIntrouvable, `émission d’un brouillon de l’administration par ${code}`);
            await b.refuse(() => b.avoirTotal(factureAdmin.id, b.par(code)), 404, REFUS.factureIntrouvable, `avoir total d’une facture de l’administration par ${code}`);
            await b.refuse(() => o.avoirPartiel(factureAdmin.id, [ligneCodee], {}, b.par(code)), 404, REFUS.factureIntrouvable, `avoir partiel d’une facture de l’administration par ${code}`);
          }
          await emissionRefusee(brouillonAdmin.id, refus({ donnees: [BT34, BT49, unite('de la ligne 1')], qui: [QUI.SOCIETE, QUI.CLIENT, QUI.UNITES] }), 'témoin : émission par l’administration');
          await b.refuse(() => b.avoirTotal(factureAdmin.id), 409, refus({ donnees: [BT34], qui: [QUI.SOCIETE] }), 'témoin : avoir total par l’administration');
          await b.refuse(() => o.avoirPartiel(factureAdmin.id, [ligneCodee]), 409, refus({ donnees: [BT34], qui: [QUI.SOCIETE] }), 'témoin : avoir partiel par l’administration');
        } finally {
          await regler({ adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS` });
        }
      });
    });

    // B2 (cadrage, section 3, point 3) : « un avoir prend le type copié de sa facture d'origine ». Facture d'un client « B2B hors
    // UE » sans unité, émise réglage activé (B2) ; la fiche du client passe ensuite à « B2B France » (SIREN posé) et la société
    // perd BT-34 : l'avoir total est admis, son type copié restant « B2B hors UE ». Écarte un avoir qui lirait le type de la fiche
    // du jour (il serait refusé pour BT-34, BT-49 et BT-130).
    test('B2 : l’avoir prend le type de client copié de sa facture d’origine, et non celui de la fiche du jour', async () => {
      await regler(SOCIETE_COMPLETE);
      await avecControle(async () => {
        const client = await clientDe('B2B_HORS_UE', { codePays: 'CH', libelle: 'B2 avoir' });
        const f = await brouillon(client, [L(), L()]);
        await emissionAdmise(f.id, 'facture d’un client « B2B hors UE » sans unité');
        await modifierClient(client, { typeClient: 'B2B_FRANCE', siren: b.sirenLibre() });
        await regler({ adresseReceptionStatuts: '' });
        try {
          const total = await b.ok(b.avoirTotal(f.id));
          assert.equal((await piece(total.avoir.id)).clientTypeClient, 'B2B_HORS_UE', 'type copié de l’origine');
        } finally {
          await regler({ adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS` });
        }
      });
    });

    // Avoir partiel différentiel (réglage activé) : la TVA d'un avoir partiel est la différence des arrondis des bases cumulées
    // (factures/routes.ts) ; elle peut s'écarter d'un centime de base × taux de l'avoir seul, et doit être admise (écart de 0,01 €
    // admis, borne comprise). Facture de deux lignes de 0,05 € à 10 % : base 0,10 €, TVA 0,01 €. Premier avoir de 0,05 € : TVA
    // arrondi(0,005) − 0 = 0,01 € (égale à base × taux arrondi). Second avoir de 0,05 € : TVA arrondi(0,010) − arrondi(0,005) =
    // 0,00 €, quand base × taux arrondi vaut 0,01 € : écart de 0,01 € exactement, produit par la route, admis. Écarte une
    // tolérance stricte, qui bloquerait le dernier avoir d'une facture (elle ne serait plus soldable).
    test('critère 4 par la route : le second avoir partiel d’une facture, dont la TVA différentielle s’écarte de 0,01 € exactement de base × taux, est admis', async () => {
      await regler(SOCIETE_COMPLETE);
      assert.deepEqual([exact.tva(10n, '10'), exact.tva(5n, '10')], [1n, 1n], 'témoin : 0,010 € et 0,005 € arrondis à 0,01 €');
      await avecControle(async () => {
        const client = await complet('avoir différentiel');
        const f = await brouillon(client, [L({ prixUnitaireHt: 0.05, tauxTva: 10, unite: uniteHeure }), L({ prixUnitaireHt: 0.05, tauxTva: 10, unite: uniteHeure })]);
        await emissionAdmise(f.id, 'facture de 0,10 € à 10 %');
        assert.deepEqual([(await piece(f.id)).totalTva], ['0.01']);
        const ligne = { designation: 'TEST FE-2d-3b avoir 0,05', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 0.05, tauxTva: 10, unite: uniteHeure };
        const premier = await b.ok(o.avoirPartiel(f.id, [ligne]), 201);
        assert.deepEqual([premier.totalHt, premier.totalTva], [0.05, 0.01]);
        const second = await b.ok(o.avoirPartiel(f.id, [ligne]), 201);
        assert.deepEqual([second.totalHt, second.totalTva, second.totalTtc], [0.05, 0, 0.05], 'TVA différentielle : 0,00 €');
        assert.deepEqual(mc.ecartsDuFormat(await mc.lireModeleCanonique(b.prisma, second.id)), [], 'écart de 0,01 € : admis');
      });
    });

    // -------------------------------------------------------------------------------------------------------------------------
    // Critère 6 : RI-1
    // -------------------------------------------------------------------------------------------------------------------------

    // Critère 6 : « facture d'un client « B2B UE » avec une ligne K ou AE sans TVA du client refusée, réglage désactivé ou non ;
    // avec la TVA, admise ; « B2B France » en AE avec SIREN, admise. » Brouillons K (avec une ligne S) et AE d'un client « B2B UE »
    // sans numéro de TVA : 409 au texte exact de RI-1, réglage désactivé puis activé, pour chaque compte de l'administration, sans
    // rien écrire ; un brouillon S seul du même client s'émet ; le numéro saisi sur la fiche, K et AE s'émettent (réglage activé :
    // le « B2B UE » n'est pas soumis aux manques, B2). « B2B France » avec SIREN, ligne AE sans TVA : admise, réglage activé
    // (client complet) et désactivé. « B2B France » avec une ligne K sans TVA, réglage désactivé : refusée depuis RI-1/K (lot
    // FE-2d-3c, option recommandée de la carte du 14-12-2026, sans réponse de Nelson ; fe2d3c-ri1k.test.mjs), au texte de RI-1.
    // Lectures écartées : RI-1 placé sous le réglage ; RI-1 étendu à une ligne S, ou à une ligne AE d'un autre type de client ; un
    // refus restant une fois le numéro saisi.
    test('critère 6 : RI-1, une facture « B2B UE » avec une ligne K ou AE sans numéro de TVA du client est refusée (409), réglage désactivé ou activé ; avec le numéro, admise ; « B2B France » en AE avec SIREN, admise', async () => {
      await regler(SOCIETE_COMPLETE);
      const casK = await o.creerCas('K');
      const casAE = await o.creerCas('AE');
      const ue = await clientDe('B2B_UE', { codePays: 'DE', libelle: 'RI-1' });
      const k = await brouillon(ue, [L({ unite: uniteHeure }), L({ tauxTva: 0, casTvaZeroId: casK.id, unite: uniteHeure })]);
      const ae = await brouillon(ue, [L({ tauxTva: 0, casTvaZeroId: casAE.id, unite: uniteHeure })]);
      for (const etat of [false, true]) {
        await controle(etat);
        try {
          for (const code of ADMINISTRATION) {
            await emissionRefusee(k.id, RI1, `ligne K, réglage ${etat}, par ${code}`, b.par(code));
            await emissionRefusee(ae.id, RI1, `ligne AE, réglage ${etat}, par ${code}`, b.par(code));
          }
        } finally {
          await controle(false);
        }
      }
      await avecControle(async () => {
        const s = await brouillon(ue, [L({ unite: uniteHeure })]);
        await emissionAdmise(s.id, '« B2B UE », ligne S seule');
        await modifierClient(ue, { tvaIntra: 'DE123456789' });
        await emissionAdmise(k.id, 'ligne K, numéro de TVA saisi');
        await emissionAdmise(ae.id, 'ligne AE, numéro de TVA saisi');
        assert.equal((await piece(ae.id)).clientTvaIntra, 'DE123456789');
        const pro = await complet('RI-1 B2B France AE');
        await emissionAdmise((await brouillon(pro, [L({ tauxTva: 0, casTvaZeroId: casAE.id, unite: uniteHeure })])).id, '« B2B France » en AE avec SIREN, réglage activé');
      });
      const pro = await clientDe('B2B_FRANCE', { siren: true, libelle: 'RI-1 B2B France' });
      await emissionAdmise((await brouillon(pro, [L({ tauxTva: 0, casTvaZeroId: casAE.id })])).id, '« B2B France » en AE avec SIREN, réglage désactivé');
      await emissionRefusee((await brouillon(pro, [L({ tauxTva: 0, casTvaZeroId: casK.id })])).id, RI1, '« B2B France » en K sans TVA, réglage désactivé (RI-1/K)');
      await sansTrou();
    });

    // RI-1 pour l'assistante technique (périmètre du poste) : même refus sur le brouillon de son poste. Écarte un RI-1 propre à
    // l'administration.
    test('critère 6 : l’assistante technique reçoit le refus de RI-1 sur le brouillon de son poste', async () => {
      await regler(SOCIETE_COMPLETE);
      const casK = await o.creerCas('K');
      const ue = await clientDe('B2B_UE', { codePays: 'DE', libelle: 'RI-1 assistante' });
      const p = await brouillon(ue, [L({ tauxTva: 0, casTvaZeroId: casK.id })], b.par('AT'));
      for (const code of ASSISTANTES) await emissionRefusee(p.id, RI1, `RI-1 par ${code}`, b.par(code));
    });

    // Cadrage, section 3, point 3 : « Même règle pour RI-1 (une facture émise avant ce lot reste corrigeable). » Une facture
    // d'avant le lot, « B2B UE » avec une ligne K sans numéro de TVA copié, ne se produit plus par la route : elle est émise avec
    // le numéro, puis sa copie du numéro est effacée en SQL, déclencheurs suspendus le temps de l'écriture (session_replication_role,
    // comme avoir-partiel-decimal.test.mjs), pour figurer une facture émise avant ce lot. Son avoir total et l'avoir partiel d'une
    // seconde facture ainsi faite recopient la copie vide (RI-1 aussi sur l'avoir) et sont admis, réglage désactivé puis activé.
    // Écarte un RI-1 refusé sur l'avoir d'une facture émise avant le lot (elle ne serait plus corrigeable).
    test('critère 6 et point lié : l’avoir total et l’avoir partiel d’une facture « B2B UE » émise avant le lot sans numéro de TVA du client (ligne K) sont admis', async () => {
      await regler(SOCIETE_COMPLETE);
      const casK = await o.creerCas('K');
      const ue = await clientDe('B2B_UE', { codePays: 'DE', tva: () => 'DE123456789', libelle: 'RI-1 avant le lot' });
      const avantLeLot = async () => {
        const p = await brouillon(ue, [L({ unite: uniteHeure }), L({ tauxTva: 0, casTvaZeroId: casK.id, unite: uniteHeure })]);
        await emissionAdmise(p.id, 'facture « B2B UE » avec son numéro');
        const connexion = await b.pool.connect();
        try {
          await connexion.query('BEGIN');
          await connexion.query('SET LOCAL session_replication_role = replica');
          await connexion.query('UPDATE "Facture" SET "clientTvaIntra" = NULL WHERE "id" = $1', [p.id]);
          await connexion.query('COMMIT');
        } catch (erreur) {
          await connexion.query('ROLLBACK').catch(() => {});
          throw erreur;
        } finally {
          connexion.release();
        }
        assert.equal(mc.ri1Manquant(await mc.lireModeleCanonique(b.prisma, p.id)), true, 'facture d’avant le lot : RI-1');
        return p;
      };
      for (const etat of [false, true]) {
        await controle(etat);
        try {
          const f1 = await avantLeLot();
          const total = await b.ok(b.avoirTotal(f1.id));
          assert.equal((await piece(total.avoir.id)).clientTvaIntra, null, 'copie vide recopiée');
          assert.equal(mc.ri1Manquant(await mc.lireModeleCanonique(b.prisma, total.avoir.id)), true);
          const f2 = await avantLeLot();
          await b.ok(o.avoirPartiel(f2.id, [{ designation: 'TEST FE-2d-3b avoir K', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 50, tauxTva: 0, unite: uniteHeure }]), 201);
        } finally {
          await controle(false);
        }
      }
    });

    // -------------------------------------------------------------------------------------------------------------------------
    // Critère 7 : aucun montant ne change, copies d'avant le lot
    // -------------------------------------------------------------------------------------------------------------------------

    // Critère 7 : « Aucun montant ne change ; les copies de l'émission sont celles d'avant le lot. » Deux brouillons identiques
    // (mêmes lignes de prestations : 3 × 33,33 € à 20 % et 0,333 × 45,00 € à 10 %, unités codées), client « B2B France » complet ; l'un émis
    // réglage désactivé, l'autre réglage activé : chaque colonne de la facture (hors identifiant, numéro et horodatages), de ses
    // lignes, de sa ventilation et de ses écritures est la même, identité figée comprise (même ligne IdentiteEmetteur). Écarte un
    // contrôle qui changerait un montant, une copie ou l'identité figée, ou qui figerait une seconde identité.
    test('critère 7 : une facture émise réglage activé a exactement les montants, les copies, la ventilation et les écritures de la même facture émise réglage désactivé', async () => {
      await regler(SOCIETE_COMPLETE);
      const client = await complet('critère 7');
      const lignes = [
        L({ designation: 'TEST FE-2d-3b critère 7 maintenance', quantite: 3, prixUnitaireHt: 33.33, unite: uniteHeure }),
        L({ designation: 'TEST FE-2d-3b critère 7 déplacement', quantite: 0.333, prixUnitaireHt: 45, tauxTva: 10, unite: uniteHeure }),
      ];
      const sans = await brouillon(client, lignes);
      const avec = await brouillon(client, lignes);
      await emissionAdmise(sans.id, 'réglage désactivé');
      await avecControle(() => emissionAdmise(avec.id, 'réglage activé'));
      const lire = async (id) => ({
        facture: (await b.sql.query(`SELECT to_jsonb(f) - ARRAY['id', 'numero', 'emisLe', 'createdAt', 'updatedAt'] AS v FROM "Facture" f WHERE "id" = $1`, [id])).rows[0].v,
        lignes: (await b.sql.query(`SELECT to_jsonb(l) - ARRAY['id', 'factureId', 'createdAt', 'updatedAt'] AS v FROM "FactureLigne" l WHERE "factureId" = $1 ORDER BY "ordre"`, [id])).rows.map((r) => r.v),
        ventilation: (await b.sql.query(`SELECT to_jsonb(v) - ARRAY['id', 'factureId'] AS v FROM "FactureVentilationTva" v WHERE "factureId" = $1 ORDER BY "tauxTva"`, [id])).rows.map((r) => r.v),
        ecritures: (await b.sql.query(`SELECT to_jsonb(e) - ARRAY['id', 'factureId', 'createdAt'] AS v FROM "EcritureFacture" e WHERE "factureId" = $1 ORDER BY "ordre"`, [id])).rows.map((r) => r.v),
      });
      const [a, c] = [await lire(sans.id), await lire(avec.id)];
      assert.deepEqual(c, a, 'mêmes colonnes, montants et copies');
      // Montants attendus (témoin exact) : 3 × 33,33 = 99,99 € ; 0,333 × 45,00 = 14,985, arrondi à 14,99 € ; TVA 20,00 € (99,99 × 20 %
      // = 19,998) et 1,50 € (14,99 × 10 % = 1,499) ; total 114,98 € HT, 21,50 € de TVA, 136,48 € TTC.
      const p = await piece(avec.id);
      assert.deepEqual([centimes(p.totalHt), centimes(p.totalTva), centimes(p.totalTtc)], [11498n, exact.tva(9999n, '20') + exact.tva(1499n, '10'), 13648n]);
      assert.equal(a.facture.identiteEmetteurId, c.facture.identiteEmetteurId, 'même identité figée');
    });
  });
}
