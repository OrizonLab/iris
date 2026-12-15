// Lot RI-2/C : refus d'émettre une facture sans catégorie d'opération (BT-23), quel que soit le client (cadrage RI-2/C du
// 15-12-2026 : périmètre 1 à 5, critères observables, corrections N1 à N6 après le contrôle de cohérence du cadrage).
//
// Décision appliquée : carte posée à Nelson le 15-12-2026, « Refuser d'émettre une facture sans catégorie d'opération, quel que
// soit le client ? » ; réponse du 15-12-2026 (10:10:53 UTC) : « Refus toujours actif » (option (a), exception à FE-2 Q1 A,
// comme FE-2d-1, QF-4, RI-1 et RI-1/K). Source : réserve RI-2/C de l'avis de l'expert-comptable sur #906 (mention obligatoire ;
// une catégorie M attribuée d'office, déconseillée, n'est pas attribuée : hors périmètre).
// Règles éprouvées, telles que le cadrage les écrit :
//  - périmètre 1 : refus sans réglage, pour tout type de client, d'une pièce dont la catégorie retenue à l'émission est absente
//    (natures mêlées sans choix, ou aucune ligne) ; 409, transaction annulée, aucun numéro consommé, aucune copie, écriture ni
//    entrée de journal ; factures d'échéance comprises ;
//  - périmètre 2 : avoirs total et partiel refusés seulement pour un manque propre (absent de l'origine) : l'avoir d'une facture
//    émise sans catégorie avant le lot reste possible ;
//  - périmètre 3 : RI-1 (ou son texte particulier K) d'abord, puis la catégorie, joints par une espace ; l'un ou l'autre présent,
//    le réglage n'est pas évalué ;
//  - périmètre 4 : BT-23 marqué « (l’émission sera refusée) » sur un brouillon « B2B France » (ou sous la phrase du réglage
//    activé) ; SIGNAL_CATEGORIE pour tout autre type, après son texte éventuel ; « Prêt à facturer » compte ces brouillons parmi
//    les refusés ;
//  - N2 et périmètre 4 : textes du code (choix par défaut, à confirmer), mot pour mot.
//
// Ce sont des tests de documents figés (règle 2 de la méthode) : chaque refus est prouvé sans aucune écriture (empreinte de toute
// la base : séquence, pièce, lignes, copies, identité figée, écritures, journaux, registre des échéances) ; chaque émission admise
// prend le numéro suivant, sans trou. Fichier propre au lot, sur sa base jetable copiée du modèle migré (banc de
// aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, la partie HTTP s'annonce ignorée : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, banc, fr } from './aides/facture-echeance.mjs';
import { MESSAGES, outilsFe2b } from './aides/lignes-tva-zero.mjs';

const TITRE_PUR = 'Lot RI-2/C : catégorie d’opération manquante, refus et signal (fonctions pures du serveur compilé)';
const TITRE = 'Lot RI-2/C : une facture sans catégorie d’opération est refusée avant le numéro, quel que soit le client, réglage désactivé ou activé';

// ---------------------------------------------------------------------------------------------------------------------------
// Textes (code du lot, choix par défaut, à confirmer ; apostrophe typographique)
// ---------------------------------------------------------------------------------------------------------------------------
// N2 du contrôle du cadrage.
const REFUS_CATEGORIE = 'Mention obligatoire manquante : catégorie d’opération (BT-23), que les lignes ne permettent pas de proposer : choisissez-la sur le brouillon (livraison de biens, prestation de services, ou livraison de biens et prestation de services) avant d’émettre.';
// Périmètre 4 du cadrage.
const SIGNAL_CATEGORIE = 'Mention obligatoire manquante : catégorie d’opération (BT-23), que les lignes ne permettent pas de proposer ; l’émission sera refusée tant qu’elle n’est pas choisie. À compléter : brouillon de la facture.';
// Textes de RI-1 et RI-1/K, inchangés (fe2d3c-ri1k.test.mjs).
const REFUS_RI1 = 'Mention obligatoire manquante : numéro de TVA intracommunautaire du client (BT-48), exigé pour une livraison intracommunautaire ou une prestation autoliquidée par un client d’un autre État membre : renseignez-le sur la fiche client avant d’émettre.';
const REFUS_PARTICULIER_K = 'Catégorie de TVA incohérente : une ligne porte la catégorie « Livraison intracommunautaire (K) », dont l’exonération exige le numéro de TVA intracommunautaire du client ; un client particulier n’en a pas : vérifiez le cas de TVA à 0 % de cette ligne avant d’émettre.';
const SIGNAL_RI1 = 'Mention obligatoire manquante : numéro de TVA intracommunautaire du client (BT-48), exigé pour une livraison intracommunautaire ou une prestation autoliquidée par un client d’un autre État membre ; l’émission sera refusée tant qu’il manque. À compléter : fiche du client.';
const SIGNAL_PARTICULIER = 'Catégorie de TVA incohérente : une ligne porte une autoliquidation, impossible pour un client particulier ; vérifiez le cas de TVA à 0 % de cette ligne.';
const SIGNAL_PARTICULIER_K = 'Catégorie de TVA incohérente : une ligne porte la catégorie « Livraison intracommunautaire (K) », dont l’exonération exige le numéro de TVA intracommunautaire du client ; un client particulier n’en a pas : l’émission sera refusée tant que le cas de TVA à 0 % de cette ligne n’est pas corrigé.';
const PREFIXE = 'Données manquantes pour la facture électronique : ';
const REFUSEE = ' (l’émission sera refusée)';
const PHRASE = 'L’émission sera refusée tant qu’elles demeurent (contrôle de la facture électronique avant le numéro activé).';
const PREFIXE_CONTROLE = 'Contrôle de la facture électronique : émission refusée';
const QUI = { CLIENT: 'fiche du client', BROUILLON: 'brouillon de la facture' };
const BT23 = 'catégorie d’opération (BT-23)';
const BT48 = 'numéro de TVA intracommunautaire du client (BT-48)';
const BT49 = 'adresse électronique de facturation du client (BT-49)';
const signalFe = (donnees, qui) => `${PREFIXE}${donnees.join(' ; ')}. À compléter : ${qui.join(' ; ')}.`;
// Signal d'un brouillon « B2B France » auquel ne manque que la catégorie : marquée réglage désactivé ; sous la phrase finale,
// réglage activé (N5 du contrôle du cadrage de FE-2d-3c).
const signalFranceCategorie = (actif) => (actif ? `${PREFIXE}${BT23}. ${PHRASE} À compléter : ${QUI.BROUILLON}.` : signalFe([`${BT23}${REFUSEE}`], [QUI.BROUILLON]));
const reglage = (actif) => (actif ? 'Contrôle avant le numéro activé.' : 'Contrôle avant le numéro désactivé (écran Société).');
const detail = (actif, signales, refuses) => (signales === 0
  ? `${reglage(actif)} Aucun brouillon ne porte de signal de la facture électronique.`
  : `${reglage(actif)} ${signales} brouillon(s) portent un signal de la facture électronique, dont ${refuses} seront refusé(s) à l’émission tant que leur signal demeure ; le détail figure sur chaque brouillon.`);
// Tous les types de client, et une fiche sans type.
const TYPES = ['B2B_FRANCE', 'B2B_UE', 'B2B_HORS_UE', 'ENTITE_PUBLIQUE', 'ASSOCIATION', 'PARTICULIER', null];

// ---------------------------------------------------------------------------------------------------------------------------
// Sources de pièce pour les fonctions pures (forme SourcePiece de modeleCanonique.ts ; modèle : controle-fe2d3b.test.mjs)
// ---------------------------------------------------------------------------------------------------------------------------
const VENDEUR = {
  raisonSociale: 'TEST Vendeur RI-2/C', nomCommercial: null, siret: '73282932000074', siren: '732829320', tvaIntra: 'FR44732829320',
  adresseReceptionStatuts: '732829320_STATUTS', adresse: '1 place des Contrats', complementAdresse: null, codePostal: '14000', ville: 'Caen', codePays: 'FR',
};
const ACHETEUR = {
  raisonSociale: 'TEST Acheteur RI-2/C', typeClient: 'B2B_FRANCE', siren: '845845845', siret: '84584584500017', tvaIntra: 'FR12845845845',
  adresseFacturationElectronique: '845845845_FACTURES', adresse: '3 rue des Contrôles', complementAdresse: null, codePostal: '75011', ville: 'Paris', codePays: 'FR',
};
const LIEU_VIDE = { adresse: null, complementAdresse: null, codePostal: null, ville: null, codePays: null, texte: null };
const MENTIONS = { penalites: 'TEST pénalités RI-2/C', escompte: 'TEST pas d’escompte RI-2/C', indemniteForfaitaire: 'TEST indemnité RI-2/C' };
const ligneSource = (extra = {}) => ({
  ordre: 0, designation: 'TEST Maintenance RI-2/C', quantite: 1, prixUnitaireHt: 12.25, totalHt: 12.25, tauxTva: 10, uniteCode: 'HUR',
  tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null, echeance: null, ...extra,
});
// Pièce d'un client « B2B France » complète, à la catégorie `categorie` (null : manquante) : une ligne de 12,25 € à 10 %.
const sourceComplete = (categorie, extra = {}) => ({
  type: 'FACTURE', numero: null, origine: 'HORS_AFFAIRE',
  dateEmission: '2026-12-15', dateEcheance: '2027-01-14', referenceAchat: null, categorieOperation: categorie, optionDebits: 'NON',
  datePrestation: '2026-12-10', periodeDebut: null, periodeFin: null,
  totalHt: 12.25, totalTva: 1.23, totalTtc: 13.48,
  vendeur: { ...VENDEUR }, acheteur: { ...ACHETEUR }, lieu: { ...LIEU_VIDE },
  paiement: { moyen: null, iban: null, bic: null }, mentions: { ...MENTIONS }, factureOrigine: null,
  ventilation: [{ tauxTva: 10, totalHt: 12.25, totalTva: 1.23 }],
  lignes: [ligneSource()],
  ...extra,
});
// Même pièce d'un autre type de client (sans SIREN ni BT-49 hors « B2B France » et « Entité publique »).
const sansSiren = { siren: null, siret: null, adresseFacturationElectronique: null, tvaIntra: null };
const acheteurDe = (typeClient, extra = {}) => ({ ...ACHETEUR, typeClient, ...(['B2B_FRANCE', 'ENTITE_PUBLIQUE'].includes(typeClient) ? {} : sansSiren), ...extra });
const sourceDe = (typeClient, categorie, extra = {}) => sourceComplete(categorie, { acheteur: acheteurDe(typeClient), ...extra });
// Pièce d'une ligne de 50,00 € à 0 % de catégorie de TVA `tva` (K ou AE), livrée en Allemagne (modèle : fe2d3c-ri1k.test.mjs).
const sourceZero = (tva, typeClient, categorie, acheteur = {}) => sourceComplete(categorie, {
  acheteur: acheteurDe(typeClient, acheteur), totalHt: 50, totalTva: 0, totalTtc: 50,
  lieu: { adresse: '1 Hauptstraße', complementAdresse: null, codePostal: '10115', ville: 'Berlin', codePays: 'DE', texte: null },
  ventilation: [{ tauxTva: 0, totalHt: 50, totalTva: 0 }],
  lignes: [ligneSource({ designation: 'TEST Livraison RI-2/C', prixUnitaireHt: 50, totalHt: 50, tauxTva: 0, uniteCode: 'C62', tvaCategorie: tva, tvaMotifCode: tva === 'K' ? 'VATEX-EU-IC' : 'VATEX-EU-AE' })],
});

describe(TITRE_PUR, () => {
  let mc; let cfe; let sig;
  before(async () => {
    mc = await import('../dist/src/domaines/factures/modeleCanonique.js');
    cfe = await import('../dist/src/domaines/factures/controleFactureElectronique.js');
    sig = await import('../dist/src/domaines/factures/signalFactureElectronique.js');
  });
  // Le refus lit la pièce figée (controlerPieceFigee, après la prise du numéro) ; le signal lit le brouillon.
  const emise = (s) => mc.modeleCanonique({ ...s, numero: 'F2026-0042' }, { brouillon: false });
  const brouillon = (s) => mc.modeleCanonique(s, { brouillon: true });

  // N2 et périmètre 4 du cadrage : textes du refus et du signal mot pour mot, apostrophe typographique ; le refus dit le remède
  // (choisir sur le brouillon) et les trois catégories en toutes lettres, sans code. Écarte le premier texte du cadrage
  // (« BT-23 : livraison de biens, prestation de services, ou les deux »), une apostrophe droite.
  test('textes : refus et signal de la catégorie d’opération manquante, mot pour mot', () => {
    assert.equal(cfe.REFUS_CATEGORIE, REFUS_CATEGORIE);
    assert.equal(sig.SIGNAL_CATEGORIE, SIGNAL_CATEGORIE);
    for (const texte of [REFUS_CATEGORIE, SIGNAL_CATEGORIE]) assert.ok(!texte.includes('\''), `apostrophe droite : ${texte}`);
    assert.ok(!REFUS_CATEGORIE.includes('ou les deux'), 'texte du cadrage remplacé par N2');
  });

  // Périmètre 1 : « refus toujours actif (sans réglage, tout type de client) de l'émission d'une facture dont la catégorie
  // retenue à l'émission est absente ». Chaque type, réglage désactivé et activé : catégorie absente → REFUS_CATEGORIE ;
  // B, S ou M → aucun refus (la pièce est complète). Lectures écartées : refus sous le réglage seul ; borné au « B2B France » ;
  // une catégorie M attribuée d'office (aucun refus sans catégorie) ; une catégorie présente refusée.
  test('refusControle : catégorie absente refusée pour tout type de client, réglage désactivé et activé ; B, S ou M admis', () => {
    for (const actif of [false, true]) {
      for (const typeClient of TYPES) {
        assert.equal(cfe.refusControle(emise(sourceDe(typeClient, null)), null, actif), REFUS_CATEGORIE, `${typeClient}, sans catégorie, réglage ${actif}`);
        for (const categorie of ['B', 'S', 'M']) assert.equal(cfe.refusControle(emise(sourceDe(typeClient, categorie)), null, actif), null, `${typeClient}, ${categorie}, réglage ${actif}`);
      }
    }
  });

  // Périmètre 3 : « s'il y en a un, le réglage n'est pas évalué ». Pièce « B2B France » à laquelle manquent aussi BT-49 (que le
  // contrôle du réglage refuse) : réglage activé, le seul refus de la catégorie, sans le message du contrôle ; la catégorie
  // posée, le message du contrôle (témoin). Lectures écartées : catégorie listée dans le message du contrôle ; les deux
  // messages joints ; le contrôle évalué d'abord.
  test('refusControle : catégorie absente, le réglage n’est pas évalué (BT-49 manquant aussi : seul le refus de la catégorie) ; catégorie posée, le refus du contrôle', () => {
    const sansBt49 = (categorie) => emise(sourceComplete(categorie, { acheteur: { ...ACHETEUR, adresseFacturationElectronique: null } }));
    assert.equal(cfe.refusControle(sansBt49(null), null, true), REFUS_CATEGORIE);
    assert.equal(cfe.refusControle(sansBt49('S'), null, true), `${PREFIXE_CONTROLE}, données manquantes : ${BT49}. À compléter : ${QUI.CLIENT}.`, 'témoin : le contrôle refuse BT-49');
    assert.equal(cfe.refusControle(sansBt49('S'), null, false), null, 'témoin : réglage désactivé, BT-49 admis');
  });

  // Périmètre 3 : « RI-1 (ou son texte particulier K), puis la catégorie ; les deux textes joints par une espace quand les deux
  // manquent ». « B2B UE » et « B2B hors UE » en K sans numéro de TVA, particulier en K, réglage désactivé et activé ; la
  // catégorie posée, RI-1 seul ; le numéro posé, la catégorie seule. Lectures écartées : la catégorie d'abord ; un seul des deux
  // textes ; un autre séparateur (« ; », retour à la ligne, deux espaces).
  test('refusControle : RI-1 et catégorie manquants ensemble, les deux textes, RI-1 d’abord, joints par une espace ; chacun seul quand l’autre est corrigé', () => {
    for (const actif of [false, true]) {
      for (const typeClient of ['B2B_UE', 'B2B_HORS_UE']) {
        assert.equal(cfe.refusControle(emise(sourceZero('K', typeClient, null)), null, actif), `${REFUS_RI1} ${REFUS_CATEGORIE}`, `${typeClient}, réglage ${actif}`);
        assert.equal(cfe.refusControle(emise(sourceZero('K', typeClient, 'B')), null, actif), REFUS_RI1, `${typeClient}, catégorie posée, réglage ${actif}`);
        assert.equal(cfe.refusControle(emise(sourceZero('K', typeClient, null, { tvaIntra: 'DE123456789' })), null, actif), REFUS_CATEGORIE, `${typeClient}, numéro posé, réglage ${actif}`);
      }
      assert.equal(cfe.refusControle(emise(sourceZero('K', 'PARTICULIER', null)), null, actif), `${REFUS_PARTICULIER_K} ${REFUS_CATEGORIE}`, `particulier en K, réglage ${actif}`);
      assert.equal(cfe.refusControle(emise(sourceZero('K', 'PARTICULIER', 'B')), null, actif), REFUS_PARTICULIER_K, `particulier en K, catégorie posée, réglage ${actif}`);
    }
  });

  // Périmètre 2 : « refus seulement si le manque est propre (absent de l'origine) ». Avoir sans catégorie d'une facture émise
  // sans catégorie (avant le lot) : admis ; d'une facture qui en porte une : refusé (manque propre). Avoir dont RI-1 est propre
  // et la catégorie héritée : RI-1 seul. Lectures écartées : avoir d'une facture d'avant le lot refusé (elle ne serait plus
  // corrigeable) ; manque propre toléré ; la catégorie tolérée qui emporterait RI-1.
  test('refusControle, avoir : catégorie absente tolérée si l’origine n’en portait pas, refusée sinon ; RI-1 propre refusé seul', () => {
    const avoirDe = (s) => ({ ...s, type: 'AVOIR', factureOrigine: { numero: 'F2026-0042', dateEmission: '2026-12-15' } });
    for (const actif of [false, true]) {
      for (const typeClient of TYPES) {
        const avoir = emise(avoirDe(sourceDe(typeClient, null)));
        assert.equal(cfe.refusControle(avoir, emise(sourceDe(typeClient, null)), actif), null, `${typeClient}, origine sans catégorie, réglage ${actif}`);
        assert.equal(cfe.refusControle(avoir, emise(sourceDe(typeClient, 'S')), actif), REFUS_CATEGORIE, `${typeClient}, manque propre, réglage ${actif}`);
      }
      const avoirK = emise(avoirDe(sourceZero('K', 'B2B_HORS_UE', null)));
      assert.equal(cfe.refusControle(avoirK, emise(sourceZero('K', 'B2B_HORS_UE', null, { tvaIntra: 'DE123456789' })), actif), REFUS_RI1, `RI-1 propre, catégorie héritée, réglage ${actif}`);
    }
  });

  // Périmètre 4 : signal du brouillon. « B2B France » : BT-23 marqué réglage désactivé, sous la phrase finale activé, état
  // « refus » ; autres types (et fiche sans type) : SIGNAL_CATEGORIE, état « refus » ; après le texte existant, joint par une
  // espace (RI-1, incohérence d'un particulier en K, incohérence sans refus d'un particulier en AE, qui devient un refus) ;
  // « B2B France » en K sans numéro et sans catégorie : BT-23 puis BT-48, tous deux marqués. Catégorie posée : aucun signal (ou
  // le texte existant seul). Pièce émise : aucun signal. Lectures écartées : BT-23 sans marque (avant le lot) ; aucun signal pour
  // les autres types (avant le lot) ; SIGNAL_CATEGORIE avant RI-1 ; l'AE d'un particulier sans catégorie laissée hors refus.
  test('signal : « B2B France », BT-23 marqué ou sous la phrase du réglage ; autres types, le texte de la catégorie après le texte existant, état « refus » ; catégorie posée, plus rien', () => {
    for (const actif of [false, true]) {
      assert.deepEqual(sig.etatSignalFactureElectronique(brouillon(sourceComplete(null)), actif), { texte: signalFranceCategorie(actif), refus: true }, `« B2B France », réglage ${actif}`);
      assert.deepEqual(sig.etatSignalFactureElectronique(brouillon(sourceComplete('M')), actif), { texte: null, refus: false }, `« B2B France » en M, réglage ${actif}`);
      for (const typeClient of ['B2B_UE', 'B2B_HORS_UE', 'ENTITE_PUBLIQUE', 'ASSOCIATION', 'PARTICULIER', null]) {
        assert.deepEqual(sig.etatSignalFactureElectronique(brouillon(sourceDe(typeClient, null)), actif), { texte: SIGNAL_CATEGORIE, refus: true }, `${typeClient}, réglage ${actif}`);
        assert.deepEqual(sig.etatSignalFactureElectronique(brouillon(sourceDe(typeClient, 'S')), actif), { texte: null, refus: false }, `${typeClient} en S, réglage ${actif}`);
      }
      assert.deepEqual(sig.etatSignalFactureElectronique(brouillon(sourceZero('K', 'B2B_HORS_UE', null)), actif), { texte: `${SIGNAL_RI1} ${SIGNAL_CATEGORIE}`, refus: true }, `RI-1 et catégorie, réglage ${actif}`);
      assert.deepEqual(sig.etatSignalFactureElectronique(brouillon(sourceZero('K', 'PARTICULIER', null)), actif), { texte: `${SIGNAL_PARTICULIER_K} ${SIGNAL_CATEGORIE}`, refus: true }, `particulier en K, réglage ${actif}`);
      assert.deepEqual(sig.etatSignalFactureElectronique(brouillon(sourceZero('AE', 'PARTICULIER', null)), actif), { texte: `${SIGNAL_PARTICULIER} ${SIGNAL_CATEGORIE}`, refus: true }, `particulier en AE sans catégorie, réglage ${actif}`);
      assert.deepEqual(sig.etatSignalFactureElectronique(brouillon(sourceZero('AE', 'PARTICULIER', 'S')), actif), { texte: SIGNAL_PARTICULIER, refus: false }, `particulier en AE, catégorie posée, réglage ${actif}`);
      assert.deepEqual(sig.etatSignalFactureElectronique(emise(sourceDe('ASSOCIATION', null)), actif), { texte: null, refus: false }, `pièce émise, réglage ${actif}`);
    }
    const franceK = brouillon(sourceZero('K', 'B2B_FRANCE', null, { tvaIntra: null }));
    assert.deepEqual(sig.etatSignalFactureElectronique(franceK, false), { texte: signalFe([`${BT23}${REFUSEE}`, `${BT48}${REFUSEE}`], [QUI.BROUILLON, QUI.CLIENT]), refus: true });
  });

  // Périmètre 4 : « le décompte de « Prêt à facturer » suit ». États : « B2B France » sans catégorie, « Association » sans
  // catégorie, particulier en AE sans catégorie, particulier en AE avec catégorie, « B2B hors UE » complet : 4 signalés, dont 3
  // refusés, réglage désactivé et activé. Lectures écartées : l'« Association » non comptée (avant le lot : 3 dont 1) ; le
  // particulier en AE sans catégorie compté sans refus (4 dont 2) ; le complet compté (5).
  test('décompte de « Prêt à facturer » : chaque brouillon sans catégorie compté parmi les refusés, quel que soit son type', () => {
    for (const actif of [false, true]) {
      const etats = [sourceComplete(null), sourceDe('ASSOCIATION', null), sourceZero('AE', 'PARTICULIER', null), sourceZero('AE', 'PARTICULIER', 'S'), sourceDe('B2B_HORS_UE', 'S')]
        .map((s) => sig.etatSignalFactureElectronique(brouillon(s), actif));
      assert.equal(sig.controleFactureElectroniqueDepuisEtats(etats, actif).detail, detail(actif, 4, 3), `réglage ${actif}`);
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
    const b = banc('ri2c_cat');
    const o = outilsFe2b(b);
    let annee;
    let casK;
    let uniteForfait;
    const SIREN_SOCIETE = '732829320';
    const SOCIETE_COMPLETE = {
      raisonSociale: 'TEST Émetteur K-1b-1', siret: '73282932000074', adresse: '1 place des Contrats', codePostal: '14000', ville: 'Caen', codePays: 'FR',
      siren: SIREN_SOCIETE, tvaIntra: `FR44${SIREN_SOCIETE}`, adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS`, optionDebits: false, moyenPaiementAttendu: null, iban: '', bic: '',
    };
    const regler = (champs) => b.ok(b.appeler('put', '/company', champs));
    const controle = (valeur) => regler({ controleFactureElectronique: valeur });
    // Parcours joué réglage désactivé puis activé ; réglage remis à « désactivé » même en cas d'échec.
    const deuxReglages = async (parcours) => {
      for (const actif of [false, true]) {
        await controle(actif);
        try { await parcours(actif); } finally { await controle(false); }
      }
    };

    before(async () => {
      annee = Number(b.jour.slice(0, 4));
      uniteForfait = o.unite('forfait RI-2/C');
      await o.creerCorrespondance(uniteForfait, 'C62');
      await regler(SOCIETE_COMPLETE);
      casK = await o.creerCas('K');
      await o.preparerTempsPasse();
    });

    // Client d'un type, son site de facturation (pays `codePays`) ; « B2B France », « Entité publique » et « Association » avec
    // SIREN et BT-49 (sauf `bt49: false`) ; numéro de TVA `tva` s'il est donné.
    const clientDe = async (typeClient, { codePays = 'FR', libelle = typeClient, tva = null, bt49 = true } = {}) => {
      const avecSiren = ['B2B_FRANCE', 'ENTITE_PUBLIQUE', 'ASSOCIATION'].includes(typeClient);
      let client;
      for (let essai = 1; ; essai += 1) {
        const s = avecSiren ? b.sirenLibre() : null;
        const corps = { raisonSociale: `TEST RI-2/C ${libelle} ${b.suffixe()}`, typeClient, ...(s ? { siren: s, ...(bt49 ? { adresseFacturationElectronique: s } : {}) } : {}), ...(tva ? { tvaIntra: tva } : {}) };
        const res = await b.appeler('post', '/clients', corps);
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        client = res.body;
        break;
      }
      await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: `TEST Facturation ${libelle}`, adresse: '5 rue du Contrôle', codePostal: '14000', ville: 'Caen', codePays, estSiteFacturation: true }), 201);
      return client;
    };
    const PAYS = { B2B_UE: 'DE', B2B_HORS_UE: 'CH' };
    const TYPES_HTTP = ['PARTICULIER', 'B2B_FRANCE', 'B2B_UE', 'ENTITE_PUBLIQUE', 'ASSOCIATION', 'B2B_HORS_UE'];
    // Ligne de 50,00 € à 20 %, de la nature donnée, unité codée (C62).
    const L = (nature, extra = {}) => ({ designation: `TEST RI-2/C ${nature.toLowerCase()} ${b.suffixe()}`, nature, quantite: 1, prixUnitaireHt: 50, tauxTva: 20, unite: uniteForfait, ...extra });
    const MELEES = () => [L('PRESTATION'), L('ARTICLE')];
    const ligneK = () => L('ARTICLE', { tauxTva: 0, casTvaZeroId: casK.id });
    // Brouillon hors affaire ; pour un particulier, la date de la prestation posée d'abord (FE-2c-1b, « Qf-4: A » : sans elle,
    // l'émission est refusée avant ce lot).
    const brouillon = async (client, lignes, auth = b.par('SA')) => {
      const f = await o.brouillon(lignes, auth, client);
      if (client.typeClient === 'PARTICULIER') await b.ok(b.modifierBrouillon(f.id, { datePrestation: fr(b.jour) }, auth));
      return f;
    };
    const choisir = (id, categorieOperation, auth = b.par('SA')) => b.ok(b.modifierBrouillon(id, { categorieOperation }, auth));
    const piece = async (id) => (await b.sql.query(`SELECT "statut", "numero", "categorieOperation", "identiteEmetteurId", "clientTypeClient", "clientSiren", "emisLe"
      FROM "Facture" WHERE "id" = $1`, [id])).rows[0];
    const ecritures = async (id) => (await b.sql.query('SELECT count(*)::int AS n FROM "EcritureFacture" WHERE "factureId" = $1', [id])).rows[0].n;
    const actions = async (id) => (await b.journalEnBase(id)).map((e) => e.action);
    const numero = (rang) => `F${annee}-${String(rang).padStart(4, '0')}`;
    // Refus de l'émission : 409 au message exact, empreinte de toute la base inchangée (b.refuse), séquence au même rang, brouillon
    // sans numéro, sans catégorie copiée, sans copie d'identité, sans écriture ni entrée d'émission au journal.
    const emissionRefusee = async (id, message, quoi, auth = b.par('SA')) => {
      const sequence = await b.sequence(annee);
      const avant = await piece(id);
      await b.refuse(() => b.emettre(id, auth), 409, message, quoi);
      assert.equal(await b.sequence(annee), sequence, `${quoi} : aucun numéro consommé`);
      const apres = await piece(id);
      assert.deepEqual(apres, avant, `${quoi} : brouillon inchangé`);
      assert.deepEqual([apres.statut, apres.numero, apres.identiteEmetteurId, apres.clientTypeClient, apres.clientSiren, apres.emisLe], ['BROUILLON', null, null, null, null, null], `${quoi} : brouillon sans numéro ni copie`);
      assert.equal(await ecritures(id), 0, `${quoi} : aucune écriture`);
      assert.ok(!(await actions(id)).includes('EMISSION'), `${quoi} : aucune émission au journal`);
    };
    const emissionAdmise = async (id, quoi, auth = b.par('SA')) => {
      const sequence = await b.sequence(annee);
      const res = await b.emettre(id, auth);
      assert.equal(res.status, 200, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      assert.deepEqual([res.body.statut, res.body.numero], ['EMISE', numero(sequence + 1)], `${quoi} : numéro suivant`);
      assert.equal(await b.sequence(annee), sequence + 1, `${quoi} : séquence avancée d’un seul rang`);
      assert.equal((await actions(id)).at(-1), 'EMISSION', `${quoi} : émission au journal`);
      return res.body;
    };
    const liste = () => b.sansEcriture(() => b.appeler('get', '/factures'), 200, 'liste des factures');
    const signaux = async (ids) => {
      const pieces = await liste();
      return Object.fromEntries(ids.map((id) => [id, pieces.find((f) => f.id === id)?.signalFactureElectronique]));
    };
    const decompteDuSignal = async () => {
      const signales = (await liste()).filter((f) => f.statut === 'BROUILLON' && f.signalFactureElectronique !== null);
      return { signales: signales.length, refuses: signales.filter((f) => /émission sera refusée/i.test(f.signalFactureElectronique)).length };
    };
    const controlePret = async () => (await b.sansEcriture(() => b.appeler('get', '/facturation/prete-a-facturer'), 200, 'Prêt à facturer')).controles.find((c) => c.cle === 'FACTURE_ELECTRONIQUE');
    // Effacement de la catégorie copiée d'une pièce émise, comme avant le lot : déclencheurs suspendus le temps de la transaction
    // (session_replication_role, comme fe2d3c-ri1k.test.mjs) ; la garde de la migration 20261213150000_en_tete_facture refuse
    // d'abord l'effacement par une requête ordinaire.
    const effacerCategorieCopiee = async (ids) => {
      const garde = await b.essaiSql([['UPDATE "Facture" SET "categorieOperation" = NULL WHERE "id" = ANY($1::text[])', [ids]]]);
      assert.equal(garde?.message, 'Les mentions et liens figés d’une facture émise sont immuables.', 'garde : la catégorie copiée ne s’efface pas par une requête ordinaire');
      const connexion = await b.pool.connect();
      try {
        await connexion.query('BEGIN');
        await connexion.query('SET LOCAL session_replication_role = replica');
        await connexion.query('UPDATE "Facture" SET "categorieOperation" = NULL WHERE "id" = ANY($1::text[])', [ids]);
        await connexion.query('COMMIT');
      } catch (erreur) {
        await connexion.query('ROLLBACK').catch(() => {});
        throw erreur;
      } finally {
        connexion.release();
      }
    };

    // Critère 1 : « Brouillon de natures mêlées sans choix : 409 REFUS_CATEGORIE, pour un client particulier, « B2B France »
    // (réglage désactivé et activé), « B2B UE », « Entité publique » et « Association » ; le brouillon reste brouillon, sans
    // numéro, sans copie ni écriture ni journal ; l'émission suivante prend le numéro attendu. » « B2B hors UE » ajouté (tout
    // type de client). Pour chaque type : refusé réglage désactivé puis activé (par chaque compte de l'administration pour le
    // « B2B France ») ; une facture de prestations du même client s'émet alors au numéro suivant (aucun numéro consommé par les
    // refus) ; la catégorie M choisie, le brouillon s'émet au numéro d'après, catégorie copiée. Lectures écartées : refus borné
    // au « B2B France » ou au réglage ; numéro consommé par le refus ; catégorie M attribuée d'office.
    test('critère 1 : natures mêlées sans choix refusées (409, texte exact) pour chaque type de client, réglage désactivé et activé, sans rien écrire ; numéro non consommé ; émises après le choix', async () => {
      for (const typeClient of TYPES_HTTP) {
        const client = await clientDe(typeClient, { codePays: PAYS[typeClient] ?? 'FR', libelle: `critère 1 ${typeClient}` });
        const melee = await brouillon(client, MELEES());
        const prestations = await brouillon(client, [L('PRESTATION')]);
        await deuxReglages(async (actif) => {
          const codes = typeClient === 'B2B_FRANCE' ? ADMINISTRATION : ['SA'];
          for (const code of codes) await emissionRefusee(melee.id, REFUS_CATEGORIE, `${typeClient}, réglage ${actif}, par ${code}`, b.par(code));
        });
        const sequence = await b.sequence(annee);
        assert.equal((await emissionAdmise(prestations.id, `${typeClient}, facture suivante`)).numero, numero(sequence + 1), `${typeClient} : la facture suivante prend le rang attendu`);
        await choisir(melee.id, 'M');
        await emissionAdmise(melee.id, `${typeClient}, M choisie`);
        assert.equal((await piece(melee.id)).categorieOperation, 'M', `${typeClient} : catégorie copiée`);
        assert.equal((await piece(prestations.id)).categorieOperation, 'S', `${typeClient} : prestations, S proposée`);
      }
    });

    // Périmètre 1 : « natures mêlées sans choix, ou aucune ligne ». Brouillon sans ligne (lignes, ventilation et totaux retirés
    // en SQL, ce que le déclencheur de figement admet sur un brouillon ; aucune route ne crée un brouillon sans ligne) : refusé
    // au même texte, sans rien écrire. Écarte un refus limité aux natures mêlées.
    test('périmètre 1 : un brouillon sans ligne (lignes retirées en SQL) est refusé au même texte, sans rien écrire', async () => {
      const client = await clientDe('ASSOCIATION', { libelle: 'sans ligne' });
      const f = await brouillon(client, [L('PRESTATION')]);
      await b.sql.query('DELETE FROM "FactureLigne" WHERE "factureId" = $1', [f.id]);
      await b.sql.query('DELETE FROM "FactureVentilationTva" WHERE "factureId" = $1', [f.id]);
      await b.sql.query('UPDATE "Facture" SET "totalHt" = 0, "totalTva" = 0, "totalTtc" = 0 WHERE "id" = $1', [f.id]);
      assert.equal((await b.lignesFacture(f.id)).length, 0, 'témoin : brouillon sans ligne');
      await emissionRefusee(f.id, REFUS_CATEGORIE, 'brouillon sans ligne');
    });

    // Critère 2 : « Après PATCH …/brouillon categorieOperation: 'M' (ou B, S) : émise, catégorie copiée. » Natures mêlées, client
    // « B2B France », réglage activé (aucune autre donnée ne manque) : B, S et M choisies s'émettent, chacune copiée, journal
    // « modification du brouillon » puis « émission » ; une fois émise, la catégorie ne change plus (PATCH 409, garde de la base).
    // Lectures écartées : un choix écrasé par la déduction ; une copie absente ; une catégorie modifiable après l'émission.
    test('critère 2 : B, S ou M choisie sur des natures mêlées, émise (réglage activé), catégorie copiée et figée', async () => {
      const client = await clientDe('B2B_FRANCE', { libelle: 'critère 2' });
      await controle(true);
      try {
        for (const categorie of ['B', 'S', 'M']) {
          const f = await brouillon(client, MELEES());
          assert.equal((await signaux([f.id]))[f.id], signalFranceCategorie(true), `${categorie} : signal avant le choix`);
          await choisir(f.id, categorie);
          assert.equal((await signaux([f.id]))[f.id], null, `${categorie} : plus de signal après le choix`);
          await emissionAdmise(f.id, `choix ${categorie}`);
          assert.equal((await piece(f.id)).categorieOperation, categorie, `${categorie} : copiée`);
          assert.deepEqual(await actions(f.id), ['CREATION_BROUILLON', 'MODIFICATION_BROUILLON', 'EMISSION'], `${categorie} : journal`);
          await b.refuse(() => b.modifierBrouillon(f.id, { categorieOperation: null }), 409, 'Seul un brouillon se modifie.', `${categorie} : catégorie figée après l’émission`);
          const garde = await b.essaiSql([['UPDATE "Facture" SET "categorieOperation" = NULL WHERE "id" = $1', [f.id]]]);
          assert.equal(garde?.message, 'Les mentions et liens figés d’une facture émise sont immuables.', `${categorie} : garde de la base`);
        }
      } finally {
        await controle(false);
      }
    });

    // Critère 3 (non-régression) : « Toutes PRESTATION sans choix → émise S ; toutes ARTICLE → B. » Pour un « B2B France » et un
    // particulier, réglage désactivé et activé (le « B2B France » est complet). Écarte un refus étendu aux natures homogènes.
    test('critère 3 : toutes prestations sans choix, émise en S ; tous articles, émise en B ; aucun refus', async () => {
      for (const typeClient of ['B2B_FRANCE', 'PARTICULIER']) {
        const client = await clientDe(typeClient, { libelle: `critère 3 ${typeClient}` });
        await deuxReglages(async (actif) => {
          for (const [nature, attendue] of [['PRESTATION', 'S'], ['ARTICLE', 'B']]) {
            const f = await brouillon(client, [L(nature), L(nature)]);
            await emissionAdmise(f.id, `${typeClient}, ${nature}, réglage ${actif}`);
            assert.equal((await piece(f.id)).categorieOperation, attendue, `${typeClient}, ${nature}, réglage ${actif}`);
          }
        });
      }
    });

    // Périmètre 3, sur la route : catégorie absente, le réglage n'est pas évalué. Client « B2B France » sans BT-49, réglage
    // activé : natures mêlées sans choix, refus de la catégorie seul ; M choisie, le refus du contrôle (BT-49) ; réglage
    // désactivé, émise. Écarte la catégorie listée dans le message du contrôle, les deux messages joints.
    test('périmètre 3 : « B2B France » sans BT-49, réglage activé : sans catégorie, le seul refus de la catégorie ; M choisie, le refus du contrôle ; réglage désactivé, émise', async () => {
      const client = await clientDe('B2B_FRANCE', { libelle: 'sans BT-49', bt49: false });
      const f = await brouillon(client, MELEES());
      await controle(true);
      try {
        await emissionRefusee(f.id, REFUS_CATEGORIE, 'sans catégorie, réglage activé');
        await choisir(f.id, 'M');
        await emissionRefusee(f.id, `${PREFIXE_CONTROLE}, données manquantes : ${BT49}. À compléter : ${QUI.CLIENT}.`, 'M choisie, réglage activé : contrôle');
      } finally {
        await controle(false);
      }
      await emissionAdmise(f.id, 'M choisie, réglage désactivé');
    });

    // Critère 4 : « Facture d'échéance de natures mêlées sans choix : refusée ; avec choix : émise. » Contrat récurrent du client
    // du banc, une ligne de prestation et une d'article ; facture de janvier 2025 : refusée réglage désactivé et activé (aucune
    // écriture au registre des échéances : empreinte) ; M choisie par PATCH (ouvert à l'échéance), émise, catégorie copiée.
    // Même règle pour une facture au temps passé (main d'œuvre, PRESTATION, et fourniture, devenue ARTICLE). Écarte un refus
    // limité aux factures saisies.
    test('critère 4 : facture d’échéance et facture au temps passé de natures mêlées, refusées sans choix (409, rien d’écrit), émises après le choix', async () => {
      const contrat = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST RI-2/C échéance prestation ${b.suffixe()}` }), b.ligne({ designation: `TEST RI-2/C échéance article ${b.suffixe()}`, nature: 'ARTICLE' })] });
      const echeance = await b.facturer(contrat.id, '2025-01-01');
      assert.deepEqual((await b.lignesFacture(echeance.id)).map((l) => l.nature), ['PRESTATION', 'ARTICLE'], 'témoin : échéance mêlée');
      const { intervention } = await o.interventionTempsPasse('RI-2/C', '1', [{ designation: 'TEST RI-2/C fourniture', nature: 'FOURNITURE', quantite: 1, prixUnitaireHt: 25, tauxTva: 20 }]);
      const tempsPasse = await o.factureTempsPasse(intervention.id);
      assert.deepEqual((await b.lignesFacture(tempsPasse.id)).map((l) => l.nature), ['PRESTATION', 'ARTICLE'], 'témoin : temps passé mêlé');
      for (const [quoi, f] of [['échéance', echeance], ['temps passé', tempsPasse]]) {
        await deuxReglages((actif) => emissionRefusee(f.id, REFUS_CATEGORIE, `${quoi}, réglage ${actif}`));
        await choisir(f.id, 'M');
        await emissionAdmise(f.id, `${quoi}, M choisie`);
        assert.equal((await piece(f.id)).categorieOperation, 'M', `${quoi} : catégorie copiée`);
      }
    });

    // Critère 5 : « RI-1 et catégorie manquants ensemble : les deux textes. » « B2B UE » sans numéro de TVA, une ligne K (article)
    // et une prestation à 20 % : RI-1 puis la catégorie, joints par une espace, réglage désactivé et activé ; M choisie, RI-1
    // seul ; le numéro saisi, émise. Particulier, mêmes lignes : l'incohérence K puis la catégorie ; M choisie, l'incohérence
    // seule. Lectures écartées : la catégorie d'abord ; un seul texte ; un autre séparateur.
    test('critère 5 : RI-1 et catégorie manquants ensemble, les deux textes, RI-1 d’abord (particulier : l’incohérence K) ; M choisie, RI-1 seul ; numéro saisi, émise', async () => {
      const ue = await clientDe('B2B_UE', { codePays: 'DE', libelle: 'critère 5 UE' });
      const f = await brouillon(ue, [L('PRESTATION'), ligneK()]);
      await deuxReglages((actif) => emissionRefusee(f.id, `${REFUS_RI1} ${REFUS_CATEGORIE}`, `« B2B UE », réglage ${actif}`));
      await choisir(f.id, 'M');
      await deuxReglages((actif) => emissionRefusee(f.id, REFUS_RI1, `« B2B UE », M choisie, réglage ${actif}`));
      await b.ok(b.appeler('put', `/clients/${ue.id}`, { tvaIntra: 'DE123456789' }));
      await emissionAdmise(f.id, '« B2B UE », M choisie, numéro saisi');
      const particulier = await clientDe('PARTICULIER', { libelle: 'critère 5 particulier' });
      const p = await brouillon(particulier, [L('PRESTATION'), ligneK()]);
      await deuxReglages((actif) => emissionRefusee(p.id, `${REFUS_PARTICULIER_K} ${REFUS_CATEGORIE}`, `particulier en K, réglage ${actif}`));
      await choisir(p.id, 'M');
      await emissionRefusee(p.id, REFUS_PARTICULIER_K, 'particulier en K, M choisie');
    });

    // Critère 6 : « Avoir total et avoir partiel d'une facture émise sans catégorie (insérée en SQL, comme avant le lot) :
    // acceptés. » Quatre factures « B2B France » de natures mêlées, émises avec M, puis la catégorie copiée effacée (déclencheurs
    // suspendus). Réglage désactivé puis activé : l'avoir total de l'une, l'avoir partiel (natures mêlées, unités codées) d'une
    // autre, admis, sans catégorie (recopiée de l'origine). Témoin : l'avoir partiel (une prestation) d'une facture de
    // prestations émise en B (choix contraire à la proposition) recopie B. Lectures écartées : avoir d'une facture d'avant le lot
    // refusé (elle ne serait plus corrigeable) ; catégorie de l'avoir recalculée de ses lignes (M, S ou refus).
    test('critère 6 : avoirs total et partiel d’une facture émise sans catégorie (avant le lot) admis, réglage désactivé et activé, sans catégorie ; un avoir recopie la catégorie de sa facture', async () => {
      const client = await clientDe('B2B_FRANCE', { libelle: 'avoirs' });
      const factures = [];
      for (let rang = 0; rang < 4; rang += 1) {
        const f = await brouillon(client, MELEES());
        await choisir(f.id, 'M');
        await emissionAdmise(f.id, `facture ${rang + 1}`);
        factures.push(f);
      }
      await effacerCategorieCopiee(factures.map((f) => f.id));
      for (const f of factures) assert.equal((await piece(f.id)).categorieOperation, null, 'facture d’avant le lot : sans catégorie');
      await deuxReglages(async (actif) => {
        const [f1, f2] = actif ? factures.slice(2) : factures.slice(0, 2);
        const total = await b.ok(b.avoirTotal(f1.id));
        assert.equal(total.statut, 'ANNULEE', `avoir total, réglage ${actif}`);
        assert.equal((await piece(total.avoir.id)).categorieOperation, null, `avoir total sans catégorie, réglage ${actif}`);
        const partiel = await b.ok(o.avoirPartiel(f2.id, [{ designation: 'TEST RI-2/C avoir prestation', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20, unite: uniteForfait }, { designation: 'TEST RI-2/C avoir article', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 10, tauxTva: 20, unite: uniteForfait }]), 201);
        assert.equal(partiel.statut, 'EMISE', `avoir partiel, réglage ${actif}`);
        assert.equal((await piece(partiel.id)).categorieOperation, null, `avoir partiel sans catégorie, réglage ${actif}`);
      });
      const prestations = await brouillon(client, [L('PRESTATION'), L('PRESTATION')]);
      await choisir(prestations.id, 'B');
      await emissionAdmise(prestations.id, 'facture de prestations, B choisie');
      const recopie = await b.ok(o.avoirPartiel(prestations.id, [{ designation: 'TEST RI-2/C avoir prestation', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20, unite: uniteForfait }]), 201);
      assert.equal((await piece(recopie.id)).categorieOperation, 'B', 'avoir partiel : catégorie recopiée de la facture (et non S, déduite de ses lignes)');
    });

    // Droits et périmètres (refus côté API) : l'assistante technique reçoit le même refus sur le brouillon de son poste (par
    // chacune), choisit la catégorie (PATCH par l'autre assistante) et l'émet ; le brouillon de l'administration lui reste
    // introuvable (404) avant tout refus de catégorie ; les sept autres types de compte sont refusés par la garde (403) à
    // l'émission comme au choix ; sans session ou par une clé d'intégration, 401 ; aucune route /api/v1. Chaque refus sans
    // écriture. Écarte un refus propre à l'administration ; le refus de la catégorie servi hors périmètre ; une garde contournée.
    test('droits : l’assistante technique, même refus puis choix et émission sur son poste ; brouillon de l’administration introuvable pour elle ; autres comptes 403, sans session ou clé d’intégration 401', async () => {
      const client = await clientDe('ASSOCIATION', { libelle: 'droits' });
      const sien = await brouillon(client, MELEES(), b.par('AT'));
      for (const code of ASSISTANTES) await emissionRefusee(sien.id, REFUS_CATEGORIE, `brouillon de son poste, par ${code}`, b.par(code));
      const administration = await brouillon(client, MELEES());
      for (const code of ASSISTANTES) await b.refuse(() => b.emettre(administration.id, b.par(code)), 404, MESSAGES.introuvable, `brouillon de l’administration, par ${code}`);
      for (const code of AUTRES_TYPES) {
        await b.refuse(() => b.emettre(sien.id, b.par(code)), 403, MESSAGES.gestion, `émission par ${code}`);
        await b.refuse(() => b.modifierBrouillon(sien.id, { categorieOperation: 'M' }, b.par(code)), 403, MESSAGES.gestion, `choix par ${code}`);
      }
      const cle = await o.cleIntegration();
      await b.refuse(() => b.emettre(sien.id, null), 401, MESSAGES.authentification, 'sans session');
      await b.refuse(() => b.emettre(sien.id, b.entete(cle.apiKey)), 401, MESSAGES.session, 'clé d’intégration');
      await b.refuse(() => b.modifierBrouillon(sien.id, { categorieOperation: 'M' }, b.entete(cle.apiKey)), 401, MESSAGES.session, 'choix par une clé d’intégration');
      const v1 = await b.request(b.app).post(`/api/v1/factures/${sien.id}/emettre`).set(b.entete(cle.apiKey)).send({});
      assert.equal(v1.status, 404, 'aucune route /api/v1');
      assert.equal((await piece(sien.id)).categorieOperation, null, 'aucun choix écrit par un refus');
      await choisir(sien.id, 'M', b.par('AT2'));
      await emissionAdmise(sien.id, 'assistante, M choisie par l’autre assistante', b.par('AT'));
      assert.equal((await piece(sien.id)).categorieOperation, 'M');
    });

    // Critère 7 et périmètre 4 : « Signal : texte et marque de refus pour chaque type de client ; « Prêt à facturer » compte ces
    // brouillons parmi les refusés. » Bases de chaque réglage lues avant les créations (les brouillons laissés par les tests
    // précédents changent d'état avec le réglage). Brouillons de natures mêlées sans choix, un par type (six), un « B2B UE » en K
    // sans numéro (RI-1 puis la catégorie) et un brouillon de prestations (sans signal). Réglage désactivé puis activé : signaux
    // exacts ; 7 signalés de plus, tous refusés ; détail de « Prêt à facturer » égal. M choisie sur chacun : plus de signal de
    // catégorie, décompte revenu à la base (le « B2B UE » en K garde RI-1 : 1 de plus). Lectures écartées : le « B2B France »
    // compté sans refus (avant le lot : 1 signalé, 0 refusé) ; les autres types non comptés (avant le lot) ; le « B2B UE » compté
    // deux fois (RI-1 et catégorie).
    test('critère 7 : signal de chaque type de client (texte et refus), « Prêt à facturer » les compte parmi les refusés ; la catégorie choisie, plus rien', async () => {
      const bases = {};
      await deuxReglages(async (actif) => { bases[actif] = await decompteDuSignal(); });
      const melees = {};
      for (const typeClient of TYPES_HTTP) melees[typeClient] = await brouillon(await clientDe(typeClient, { codePays: PAYS[typeClient] ?? 'FR', libelle: `critère 7 ${typeClient}` }), MELEES());
      const ueK = await brouillon(await clientDe('B2B_UE', { codePays: 'DE', libelle: 'critère 7 UE en K' }), [L('PRESTATION'), ligneK()]);
      const prestations = await brouillon(await clientDe('B2B_FRANCE', { libelle: 'critère 7 prestations' }), [L('PRESTATION')]);
      const ids = [...TYPES_HTTP.map((t) => melees[t].id), ueK.id, prestations.id];
      await deuxReglages(async (actif) => {
        const attendus = Object.fromEntries([...TYPES_HTTP.map((t) => [melees[t].id, t === 'B2B_FRANCE' ? signalFranceCategorie(actif) : SIGNAL_CATEGORIE]), [ueK.id, `${SIGNAL_RI1} ${SIGNAL_CATEGORIE}`], [prestations.id, null]]);
        assert.deepEqual(await signaux(ids), attendus, `signaux, réglage ${actif}`);
        const attendu = { signales: bases[actif].signales + 7, refuses: bases[actif].refuses + 7 };
        assert.deepEqual(await decompteDuSignal(), attendu, `décompte du signal, réglage ${actif}`);
        assert.equal((await controlePret()).detail, detail(actif, attendu.signales, attendu.refuses), `Prêt à facturer, réglage ${actif}`);
      });
      for (const id of [...TYPES_HTTP.map((t) => melees[t].id), ueK.id]) await choisir(id, 'M');
      await deuxReglages(async (actif) => {
        const attendus = Object.fromEntries([...TYPES_HTTP.map((t) => [melees[t].id, null]), [ueK.id, SIGNAL_RI1], [prestations.id, null]]);
        assert.deepEqual(await signaux(ids), attendus, `signaux après le choix, réglage ${actif}`);
        const attendu = { signales: bases[actif].signales + 1, refuses: bases[actif].refuses + 1 };
        assert.deepEqual(await decompteDuSignal(), attendu, `décompte après le choix, réglage ${actif}`);
        assert.equal((await controlePret()).detail, detail(actif, attendu.signales, attendu.refuses), `Prêt à facturer après le choix, réglage ${actif}`);
      });
    });
  });
}
