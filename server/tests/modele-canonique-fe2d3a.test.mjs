// Lot FE-2d-3a : modèle canonique EN16931 et signal des données obligatoires manquantes sur le brouillon (cadrage FE-2d-3a v3
// du 14-12-2026, sections 3, 5 et 7 ; la section 7, R-A à R-D de l'avis de l'expert-comptable sur le cadrage, corrige les
// sections 3 et 5).
//
// Décisions appliquées :
//  - FE-2 Q1 A (réponse de Nelson du 06-12-2026), texte de l'option : « les données se saisissent et se copient dès FE-2. Les
//    manques sont signalés sur le brouillon et dans « Prêt à facturer ». Le refus avant le numéro n'agit que si un réglage de
//    la société est activé (désactivé par défaut, journalisé) » : ce lot livre le signal non bloquant du brouillon ; aucune
//    émission n'est refusée (critère 7) ;
//  - FE-2 Q7 B : un total par taux (BG-23 : une entrée par catégorie et taux, jamais répartie, R-D) ;
//  - fiche FE-2, § 4.3 « Composants » : « Un type TypeScript qui reprend les groupes et données de l'EN16931 (BT, BG), produit
//    par une fonction pure depuis la facture figée. Les sorties ne lisent que lui. »
//
// Choix par défaut, à confirmer, éprouvés tels quels : champ du signal (« B2B France » toutes données ; « B2B UE » la seule
// mention RI-1 ; particulier, l'incohérence d'une ligne K ou AE ; « Entité publique », « Association » et « B2B hors UE » sans
// signal), textes (section 7, « Textes »), libellés et « À compléter » du code, droits de l'assistante technique (mêmes textes,
// côté société compris, sans valeur), extension du modèle à la préfiguration d'un brouillon.
//
// Ce sont des tests de montants et de documents figés (règle 2 de la méthode) : les montants du modèle sont ceux de la pièce
// figée, au centime, sans calcul (critère 2) ; chaque lecture du signal est faite sans aucune écriture (empreinte de toute la
// base, critère 7). Fichier propre au lot, sur sa base jetable copiée du modèle migré (banc de aides/facture-echeance.mjs) ;
// sans TEST_DATABASE_URL, la partie HTTP s'annonce ignorée : un SKIP n'est pas une réussite. Les fonctions pures
// (modeleCanonique, donneesObligatoiresManquantes, desLignes, signalFactureElectronique) sont appelées depuis le serveur
// compilé, sans base. Factures émises datées du jour de la société (chronologie) ; périodes d'échéance de 2025.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc, centimes, exact, fr } from './aides/facture-echeance.mjs';
import { outilsFe2b } from './aides/lignes-tva-zero.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';

const TITRE_PUR = 'Lot FE-2d-3a : modèle canonique EN16931, données obligatoires manquantes et texte du signal (fonctions pures du serveur compilé)';
const TITRE = 'Lot FE-2d-3a : signal des données manquantes du brouillon dans GET /api/factures et modèle canonique d’une pièce émise (lireModeleCanonique)';

// ---------------------------------------------------------------------------------------------------------------------------
// Textes (cadrage v3, section 7, « Textes », choix par défaut, à confirmer ; apostrophe typographique)
// ---------------------------------------------------------------------------------------------------------------------------
const PREFIXE = 'Données manquantes pour la facture électronique : ';
const REFUSEE = ' (l’émission sera refusée)';
// RI-1 : depuis FE-2d-3c (cadrage du 14-12-2026, section 3, point 2), le texte dit que l'émission sera refusée (refus toujours
// actif, réponse de Nelson du 14-12-2026, appliquée par #896) ; « rejet » (par la plateforme) reste exclu.
const RI1 = 'Mention obligatoire manquante : numéro de TVA intracommunautaire du client (BT-48), exigé pour une livraison intracommunautaire ou une prestation autoliquidée par un client d’un autre État membre ; l’émission sera refusée tant qu’il manque. À compléter : fiche du client.';
const INCOHERENCE = 'Catégorie de TVA incohérente : une ligne porte une autoliquidation, impossible pour un client particulier ; vérifiez le cas de TVA à 0 % de cette ligne.';
// RI-1/K (lot FE-2d-3c, réponse de Nelson du 14-12-2026, 19:25:40 UTC, carte « Oui, toute ligne K » ; B2 du contrôle du
// cadrage) : une ligne K d'un particulier est refusée, son signal le dit ;
// une ligne K sans numéro de TVA d'un autre type de client porte RI-1 ; la marque du refus suit BT-48 d'un « B2B France ».
const INCOHERENCE_K = 'Catégorie de TVA incohérente : une ligne porte la catégorie « Livraison intracommunautaire (K) », dont l’exonération exige le numéro de TVA intracommunautaire du client ; un client particulier n’en a pas : l’émission sera refusée tant que le cas de TVA à 0 % de cette ligne n’est pas corrigé.';
// Qui complète (section 3, point 4 : « fiche client ; réglages de la société par le super administrateur ; mentions légales et
// correspondances par l'administration ; lignes du brouillon »), textes du code.
const QUI = {
  CLIENT: 'fiche du client',
  SOCIETE: 'réglages de la société (super administrateur)',
  MENTIONS: 'mentions légales (administration)',
  CAS_TVA: '« TVA à 0 % et unités » (administration)',
  UNITES: 'unités des lignes du brouillon et leur correspondance (« TVA à 0 % et unités », administration)',
  BROUILLON: 'brouillon de la facture',
  AFFAIRE: 'site de l’intervention ou du contrat de maintenance',
};
// Libellé français de chaque donnée (libellés de CHAMPS_IDENTITE_FISCALE et de « Prêt à facturer » repris quand ils existent).
const LIB = {
  'BT-1': 'numéro de la pièce',
  'BT-23': 'catégorie d’opération',
  'BT-8': 'option pour les débits',
  'note PMT': 'indemnité forfaitaire pour frais de recouvrement',
  'note PMD': 'pénalités de retard',
  'note AAB': 'conditions d’escompte',
  'BG-3': 'facture d’origine',
  'BG-4': 'identité de la société',
  'BT-27': 'raison sociale de la société',
  'BT-30': 'SIREN de la société',
  'BT-31': 'numéro de TVA intracommunautaire de la société',
  'BT-34': 'adresse de réception des statuts de la société',
  'BT-35': 'adresse de la société',
  'BT-37': 'ville de la société',
  'BT-38': 'code postal de la société',
  'BT-40': 'pays de la société',
  'BT-44': 'raison sociale du client',
  'BT-47': 'SIREN du client',
  'BT-48': 'numéro de TVA intracommunautaire du client',
  'BT-48 ou BT-47': 'numéro de TVA intracommunautaire ou SIREN du client',
  'BT-49': 'adresse électronique de facturation du client',
  'BG-8': 'adresse de facturation du client',
  'BT-55': 'pays du site de facturation du client',
  'BT-72 ou BG-14': 'date de la prestation ou période',
  'BT-80': 'pays du lieu de livraison',
  'BT-84': 'IBAN de la société',
  'BG-23': 'ventilation de la TVA par catégorie',
  'BT-120 ou BT-121': 'motif d’exonération de la TVA',
};
// Une donnée dans le texte du signal : « libellé (BT-…) », suivi de la marque du refus quand l'émission la refuse déjà.
const d = (bt, refus = false) => `${LIB[bt]} (${bt})${refus ? REFUSEE : ''}`;
const unite = (lignes) => `code d’unité ${lignes} (BT-130)`;
const categorieDe = (lignes, refus = true) => `catégorie de TVA ${lignes} (BT-151)${refus ? REFUSEE : ''}`;
const signalFe = (donnees, qui) => `${PREFIXE}${donnees.join(' ; ')}. À compléter : ${qui.join(' ; ')}.`;

// ---------------------------------------------------------------------------------------------------------------------------
// Sources de pièce pour les fonctions pures (forme SourcePiece de modeleCanonique.ts)
// ---------------------------------------------------------------------------------------------------------------------------
const VENDEUR = {
  raisonSociale: 'TEST Vendeur FE-2d-3a', nomCommercial: 'TEST Enseigne FE-2d-3a', siret: '73282932000074', siren: '732829320', tvaIntra: 'FR44732829320',
  adresseReceptionStatuts: '732829320_STATUTS', adresse: '1 place des Contrats', complementAdresse: null, codePostal: '14000', ville: 'Caen', codePays: 'FR',
};
const ACHETEUR = {
  raisonSociale: 'TEST Acheteur FE-2d-3a', typeClient: 'B2B_FRANCE', siren: '845845845', siret: '84584584500017', tvaIntra: 'FR12845845845',
  adresseFacturationElectronique: '845845845_FACTURES', adresse: '3 rue des Échéances', complementAdresse: 'Bâtiment B', codePostal: '75011', ville: 'Paris', codePays: 'FR',
};
const LIEU_VIDE = { adresse: null, complementAdresse: null, codePostal: null, ville: null, codePays: null, texte: null };
const MENTIONS = { penalites: 'TEST pénalités de retard FE-2d-3a', escompte: 'TEST pas d’escompte FE-2d-3a', indemniteForfaitaire: 'TEST indemnité de 40 € FE-2d-3a' };
const ligneSource = (extra = {}) => ({
  ordre: 0, designation: 'TEST Maintenance FE-2d-3a', quantite: 2, prixUnitaireHt: 30.5, totalHt: 61, tauxTva: 20, uniteCode: 'HUR',
  tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null, echeance: null, ...extra,
});
const LIGNE_E = ligneSource({ ordre: 1, designation: 'TEST Fourniture exonérée FE-2d-3a', quantite: 1, prixUnitaireHt: 62.45, totalHt: 62.45, tauxTva: 0, uniteCode: 'C62', tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D', tvaMotifTexte: 'TEST motif E FE-2d-3a' });
// Facture émise d'un client « B2B France » complète (critère 1).
const sourceComplete = (extra = {}) => ({
  type: 'FACTURE', numero: 'F2026-0007', origine: 'HORS_AFFAIRE',
  dateEmission: '2026-12-14', dateEcheance: '2027-01-13', referenceAchat: 'BC-42', categorieOperation: 'S', optionDebits: 'NON',
  datePrestation: '2026-12-10', periodeDebut: null, periodeFin: null,
  totalHt: 123.45, totalTva: 12.2, totalTtc: 135.65,
  vendeur: { ...VENDEUR }, acheteur: { ...ACHETEUR }, lieu: { ...LIEU_VIDE },
  paiement: { moyen: 'VIREMENT', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP' },
  mentions: { ...MENTIONS }, factureOrigine: null,
  ventilation: [{ tauxTva: 20, totalHt: 61, totalTva: 12.2 }, { tauxTva: 0, totalHt: 62.45, totalTva: 0 }],
  lignes: [ligneSource(), { ...LIGNE_E }],
  ...extra,
});
// Une pièce d'une seule catégorie à 0 % (ligne et ventilation) : `cat` et son motif.
const sourceZero = (cat, motif = { tvaMotifCode: `CODE-${cat}`, tvaMotifTexte: `TEST motif ${cat}` }, extra = {}) => sourceComplete({
  totalHt: 50, totalTva: 0, totalTtc: 50,
  ventilation: [{ tauxTva: 0, totalHt: 50, totalTva: 0 }],
  lignes: [ligneSource({ quantite: 1, prixUnitaireHt: 50, totalHt: 50, tauxTva: 0, tvaCategorie: cat, ...motif })],
  ...extra,
});

describe(TITRE_PUR, () => {
  let mc; let sig;
  before(async () => {
    mc = await import('../dist/src/domaines/factures/modeleCanonique.js');
    sig = await import('../dist/src/domaines/factures/signalFactureElectronique.js');
  });
  const modele = (source, brouillon = false) => mc.modeleCanonique(source, { brouillon });
  const manques = (source, brouillon = false) => mc.donneesObligatoiresManquantes(modele(source, brouillon));
  const bts = (source, brouillon = false) => manques(source, brouillon).map((x) => x.bt);

  // Section 7, « Textes » : constantes du serveur mot pour mot ; jamais de date d'obligation ni « la PA rejettera ». Écarte un
  // texte retouché, une apostrophe droite, une date ou une menace de rejet ajoutées.
  test('les textes du signal sont ceux du cadrage, mot pour mot, sans date d’obligation ni rejet annoncé', () => {
    assert.equal(sig.SIGNAL_RI1, RI1);
    assert.equal(sig.SIGNAL_INCOHERENCE_PARTICULIER, INCOHERENCE);
    assert.equal(sig.PREFIXE_SIGNAL_FE, PREFIXE);
    assert.equal(sig.SUFFIXE_REFUS, REFUSEE);
    assert.deepEqual({ ...mc.A_COMPLETER }, QUI);
    for (const texte of [RI1, INCOHERENCE, PREFIXE, REFUSEE, ...Object.values(QUI)]) {
      assert.ok(!texte.includes('\''), `apostrophe droite : ${texte}`);
      assert.ok(!/\d{2}-\d{2}-\d{4}|\d{4}|rejet|PA /.test(texte), `date ou rejet annoncé : ${texte}`);
    }
  });

  // Critère 1 : « Pour une facture émise d'un client « B2B France » complète, modeleCanonique rend toutes les données d'EX-19 sauf
  // BT-24 (FE-3) et donneesObligatoiresManquantes est vide ». Le modèle attendu est écrit ici donnée par donnée : chaque valeur
  // source est distincte, si bien qu'une donnée prise d'un autre champ (ville et code postal, SIRET et SIREN, TVA du vendeur et
  // de l'acheteur, BT-34 et BT-49, référence et numéro) ou laissée de côté se voit. Écarte aussi un BT-3 autre que 380, un cadre
  // BT-23 sans le chiffre « 1 » (dépôt simple), un BT-8 posé pour l'option « Non », une note PMT omise pour un professionnel.
  test('critère 1 : une facture émise complète d’un client « B2B France » rend chaque donnée d’EX-19 (sauf BT-24) de sa source, sans aucune donnée manquante', () => {
    const attendu = {
      numero: 'F2026-0007', dateEmission: '2026-12-14', codeType: '380', devise: 'EUR', exigibiliteDebits: false, dateEcheance: '2027-01-13',
      referenceAchat: 'BC-42', cadre: 'S1',
      notes: [{ code: 'PMT', texte: MENTIONS.indemniteForfaitaire }, { code: 'PMD', texte: MENTIONS.penalites }, { code: 'AAB', texte: MENTIONS.escompte }],
      factureAnterieure: null,
      vendeur: {
        raisonSociale: VENDEUR.raisonSociale, nomCommercial: VENDEUR.nomCommercial, siret: '73282932000074', siren: '732829320', tvaIntra: 'FR44732829320',
        adresseElectronique: '732829320_STATUTS', adresse: { ligne1: '1 place des Contrats', ligne2: null, ville: 'Caen', codePostal: '14000', codePays: 'FR' },
      },
      acheteur: {
        raisonSociale: ACHETEUR.raisonSociale, siret: '84584584500017', siren: '845845845', tvaIntra: 'FR12845845845', adresseElectronique: '845845845_FACTURES',
        adresse: { ligne1: '3 rue des Échéances', ligne2: 'Bâtiment B', ville: 'Paris', codePostal: '75011', codePays: 'FR' },
      },
      livraison: { datePrestation: '2026-12-10', periode: null, lieu: null, lieuTexte: null },
      paiement: { moyen: 'VIREMENT', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP' },
      totaux: { sommeLignes: 123.45, totalHt: 123.45, totalTva: 12.2, totalTtc: 135.65, netAPayer: 135.65 },
      ventilation: [
        { base: 61, montant: 12.2, categorie: 'S', taux: 20, motifTexte: null, motifCode: null },
        { base: 62.45, montant: 0, categorie: 'E', taux: 0, motifTexte: 'TEST motif E FE-2d-3a', motifCode: 'VATEX-EU-D' },
      ],
      lignes: [
        { rang: 1, quantite: 2, codeUnite: 'HUR', montantNet: 61, prixNet: 30.5, remisePrix: null, prixBrut: null, categorie: 'S', taux: 20, designation: 'TEST Maintenance FE-2d-3a', periode: null },
        { rang: 2, quantite: 1, codeUnite: 'C62', montantNet: 62.45, prixNet: 62.45, remisePrix: null, prixBrut: null, categorie: 'E', taux: 0, designation: 'TEST Fourniture exonérée FE-2d-3a', periode: null },
      ],
      contexte: { typeClient: 'B2B_FRANCE', origine: 'HORS_AFFAIRE', optionDebits: 'NON', mentionsPresentes: true, brouillon: false },
    };
    assert.deepEqual(modele(sourceComplete()), attendu);
    assert.deepEqual(manques(sourceComplete()), []);
    // Brouillon de la même pièce (préfiguration) : sans numéro, toujours complet (BT-1 n'est jamais un manque d'un brouillon).
    assert.deepEqual(manques(sourceComplete({ numero: null }), true), []);
    assert.equal(sig.signalFactureElectronique(modele(sourceComplete({ numero: null }), true)), null, 'brouillon complet : aucun signal');
    // Les lignes sont rangées par leur ordre, quel que soit l'ordre de la source (BT-126 = ordre + 1).
    assert.deepEqual(modele(sourceComplete({ lignes: [{ ...LIGNE_E }, ligneSource()] })).lignes.map((l) => [l.rang, l.categorie]), [[1, 'S'], [2, 'E']]);
    // Textes rognés : une valeur faite d'espaces est absente.
    const rognee = modele(sourceComplete({ referenceAchat: '  BC-42  ', vendeur: { ...VENDEUR, adresseReceptionStatuts: '   ' } }));
    assert.equal(rognee.referenceAchat, 'BC-42');
    assert.equal(rognee.vendeur.adresseElectronique, null);
  });

  // Critère 2 : « Les montants du modèle sont ceux de la facture figée, au centime ; aucun montant n'est calculé ni changé ».
  // Source volontairement incohérente : lignes 60,99 + 62,45 = 123,44 € ; ventilation 70,02 € (TVA 14,01 €) et 50,00 €, soit
  // 120,02 € ; total HT 120,01 € ; TVA 13,99 € ; TTC 135,67 €. Lectures écartées, chacune donnant une autre valeur :
  //  - BT-106 = somme des lignes (123,44 €, et non 120,01 €) ; BT-109 = somme de la ventilation (120,02 €) ;
  //  - BT-110 = somme des TVA de la ventilation (14,01 €, et non 13,99 €) ; BT-112 = HT + TVA (134,00 €, et non 135,67 €) ;
  //  - BT-115 = TTC diminué d'un acompte ou d'un payé (Iris n'enregistre aucun paiement avant l'émission : BT-115 = BT-112) ;
  //  - BT-116 et BT-117 recalculés par taux depuis les lignes (60,99 € et 12,20 €, repli de ventilationFacture) ;
  //  - BT-131 = quantité × prix (2 × 30,50 = 61,00 €, et non 60,99 € copié) ; un flottant (0,1 + 0,2) recomposé.
  test('critère 2 : totaux, ventilation et montants de ligne copiés de la pièce, au centime, jamais recalculés', () => {
    const source = sourceComplete({
      totalHt: 120.01, totalTva: 13.99, totalTtc: 135.67,
      ventilation: [{ tauxTva: 20, totalHt: 70.02, totalTva: 14.01 }, { tauxTva: 0, totalHt: 50, totalTva: 0 }],
      lignes: [ligneSource({ totalHt: 60.99 }), { ...LIGNE_E }],
    });
    const m = modele(source);
    assert.deepEqual(m.totaux, { sommeLignes: 120.01, totalHt: 120.01, totalTva: 13.99, totalTtc: 135.67, netAPayer: 135.67 });
    assert.deepEqual(m.ventilation.map((v) => [v.base, v.montant]), [[70.02, 14.01], [50, 0]]);
    assert.deepEqual(m.lignes.map((l) => [l.montantNet, l.prixNet, l.quantite]), [[60.99, 30.5, 2], [62.45, 62.45, 1]]);
    // Second jeu : valeurs non représentables exactement en binaire (0,1 et 0,2) ; troisième : totaux sans rapport avec la
    // ventilation ni les lignes.
    const flottants = modele(sourceComplete({
      totalHt: 0.3, totalTva: 0.06, totalTtc: 0.36,
      ventilation: [{ tauxTva: 20, totalHt: 0.1, totalTva: 0.02 }, { tauxTva: 0, totalHt: 0.2, totalTva: 0 }],
      lignes: [ligneSource({ quantite: 1, prixUnitaireHt: 0.1, totalHt: 0.1 }), { ...LIGNE_E, prixUnitaireHt: 0.2, totalHt: 0.2 }],
    }));
    assert.deepEqual(flottants.totaux, { sommeLignes: 0.3, totalHt: 0.3, totalTva: 0.06, totalTtc: 0.36, netAPayer: 0.36 }, '0,1 + 0,2 recomposé en 0,30000000000000004');
    const ecart = modele(sourceComplete({ totalHt: 999.99, totalTva: 1.11, totalTtc: 2.22 }));
    assert.deepEqual(ecart.totaux, { sommeLignes: 999.99, totalHt: 999.99, totalTva: 1.11, totalTtc: 2.22, netAPayer: 2.22 }, 'aucun total déduit de la ventilation (61,00 + 62,45) ni des lignes');
    assert.deepEqual(ecart.ventilation.map((v) => [v.base, v.montant]), [[61, 12.2], [62.45, 0]]);
    // Aucune remise ni charge de document dans Iris : BT-106 = BT-109.
    assert.equal(ecart.totaux.sommeLignes, ecart.totaux.totalHt);
    // BT-146 copié du prix unitaire de la ligne, et non déduit de son montant net : 0,333 × 45,00 € = 14,985, arrondi à 14,99 € ;
    // 14,99 / 0,333 = 45,015…, soit 45,02 € au centime (lecture écartée : BT-146 = arrondi(BT-131 / BT-129), « BT-146 = montantHt »
    // de R-A étendu aux lignes hors échéance, ou la règle PEPPOL-EN16931-R120 appliquée à rebours). Audit des montants de #894, C1.
    const millieme = modele(sourceComplete({ lignes: [ligneSource({ quantite: 0.333, prixUnitaireHt: 45, totalHt: 14.99 }), { ...LIGNE_E }] }));
    assert.deepEqual(millieme.lignes.map((l) => [l.quantite, l.prixNet, l.montantNet]), [[0.333, 45, 14.99], [1, 62.45, 62.45]]);
  });

  // Critère 1 (sur un brouillon, BT-1 n'est jamais un manque) et section 3, point 1, « En-tête ». Écarte un BT-1 exigé d'un
  // brouillon (le signal le nommerait toujours), et un BT-1 non exigé d'une pièce émise.
  test('BT-1 n’est jamais un manque sur un brouillon ; une pièce émise sans numéro le porte', () => {
    assert.ok(!bts(sourceComplete({ numero: null }), true).includes('BT-1'));
    assert.deepEqual(manques(sourceComplete({ numero: null })), [{ bt: 'BT-1', libelle: LIB['BT-1'], aCompleter: QUI.BROUILLON, refusEmission: false }]);
    assert.equal(modele(sourceComplete({ numero: null }), true).numero, null);
  });

  // EX-15 et section 7, « Statuts de manque » : « NON_RENSEIGNE (ou option nulle) est un manque si la catégorie vaut S, M ou est
  // inconnue ; jamais BT-8 pour B » ; BT-8 posé si l'option vaut OUI et la catégorie S ou M. Chaque option face à chaque
  // catégorie. Lectures écartées : BT-8 exigé pour une livraison de biens ; posé pour l'option « Non » ou pour B ; l'option nulle
  // tenue pour « Non » ; la marque du refus hors facture d'échéance (seule controlerEtFigerEcheance refuse l'option non
  // renseignée), ou sur une pièce émise.
  test('BT-8 : posé pour l’option « Oui » en S ou M ; manque si l’option n’est pas renseignée, sauf pour B ; marque du refus pour une facture d’échéance seulement', () => {
    for (const option of ['OUI', 'NON', 'NON_RENSEIGNE', null]) {
      for (const categorie of ['S', 'M', 'B', null]) {
        const source = sourceComplete({ optionDebits: option, categorieOperation: categorie, numero: null });
        const quoi = `option ${option}, catégorie ${categorie}`;
        assert.equal(modele(source, true).exigibiliteDebits, option === 'OUI' && ['S', 'M'].includes(categorie), quoi);
        const bt8 = manques(source, true).filter((x) => x.bt === 'BT-8');
        const attendu = !['OUI', 'NON'].includes(option) && categorie !== 'B';
        assert.deepEqual(bt8, attendu ? [{ bt: 'BT-8', libelle: LIB['BT-8'], aCompleter: QUI.SOCIETE, refusEmission: false }] : [], quoi);
        assert.equal(bts(source, true).includes('BT-23'), categorie === null, `${quoi} : BT-23`);
      }
    }
    const echeance = sourceComplete({ origine: 'CONTRAT_RECURRENT', optionDebits: 'NON_RENSEIGNE', numero: null });
    assert.deepEqual(manques(echeance, true), [{ bt: 'BT-8', libelle: LIB['BT-8'], aCompleter: QUI.SOCIETE, refusEmission: true }]);
    assert.deepEqual(manques({ ...echeance, numero: 'F2026-0008' }), [{ bt: 'BT-8', libelle: LIB['BT-8'], aCompleter: QUI.SOCIETE, refusEmission: false }], 'émise : aucune marque');
  });

  // BT-23 (EX-11, BR-FR-08) : catégorie d'opération suivie de « 1 » (dépôt simple) ; absente, un manque, marqué refusé sur un
  // brouillon depuis le lot RI-2/C (décision de Nelson du 15-12-2026, « Refus toujours actif » ; cadrage RI-2/C, périmètre 4).
  // Écarte un cadre sans chiffre, un chiffre « 2 » (déjà payée) ou « 4 » (définitive après acompte, FE-12), un manque sans marque.
  test('BT-23 : catégorie d’opération suivie de « 1 » ; sans catégorie, un manque que l’émission refuse (RI-2/C)', () => {
    for (const categorie of ['B', 'S', 'M']) assert.equal(modele(sourceComplete({ categorieOperation: categorie })).cadre, `${categorie}1`);
    const sans = sourceComplete({ categorieOperation: null, numero: null });
    assert.equal(modele(sans, true).cadre, null);
    assert.deepEqual(manques(sans, true).filter((x) => x.bt === 'BT-23'), [{ bt: 'BT-23', libelle: LIB['BT-23'], aCompleter: QUI.BROUILLON, refusEmission: true }]);
    assert.deepEqual(manques({ ...sans, numero: 'F2026-0010' }).filter((x) => x.bt === 'BT-23'), [{ bt: 'BT-23', libelle: LIB['BT-23'], aCompleter: QUI.BROUILLON, refusEmission: false }], 'émise : aucune marque');
  });

  // Section 7, « Pour O » : « ni BT-31, ni BT-48 (BR-O-02), ni BT-119 (BR-O-05), ni BT-152 » ; motif exigé (BR-O-10). Les
  // numéros de TVA présents à la source sont omis du modèle ; absents, ils ne manquent pas. Écarte un taux 0 porté en BT-119 ou
  // BT-152, un BT-31 ou un BT-48 copié ou exigé pour une pièce hors champ.
  test('catégorie O : ni BT-31, ni BT-48, ni BT-119, ni BT-152 ; motif exigé', () => {
    const m = modele(sourceZero('O'));
    assert.equal(m.vendeur.tvaIntra, null);
    assert.equal(m.acheteur.tvaIntra, null);
    assert.deepEqual(m.ventilation, [{ base: 50, montant: 0, categorie: 'O', taux: null, motifTexte: 'TEST motif O', motifCode: 'CODE-O' }]);
    assert.deepEqual(m.lignes.map((l) => [l.categorie, l.taux]), [['O', null]]);
    assert.deepEqual(manques(sourceZero('O')), []);
    const sansTva = sourceZero('O', undefined, { vendeur: { ...VENDEUR, tvaIntra: null }, acheteur: { ...ACHETEUR, tvaIntra: null, typeClient: 'B2B_UE' } });
    assert.deepEqual(manques(sansTva), [], 'ni BT-31 ni BT-48 exigés');
    assert.deepEqual(bts(sourceZero('O', { tvaMotifCode: null, tvaMotifTexte: null })), ['BT-120 ou BT-121']);
    // Témoin : une autre catégorie à 0 % garde ses numéros de TVA et son taux 0.
    const e = modele(sourceZero('E'));
    assert.deepEqual([e.vendeur.tvaIntra, e.acheteur.tvaIntra, e.ventilation[0].taux, e.lignes[0].taux], ['FR44732829320', 'FR12845845845', 0, 0]);
    assert.deepEqual(bts(sourceZero('E', undefined, { vendeur: { ...VENDEUR, tvaIntra: null } })), ['BT-31'], 'BT-31 exigé pour E (BR-E-02)');
  });

  // Section 3, point 2 : « BT-31 exigé (BR-S-02, BR-E-02, BR-Z-02, BR-G-02, BR-IC-02, BR-AE-02) ». Chaque catégorie autre que O.
  test('BT-31 est exigé pour toute catégorie autre que O', () => {
    assert.deepEqual(bts(sourceComplete({ vendeur: { ...VENDEUR, tvaIntra: null } })), ['BT-31'], 'S et E');
    for (const categorie of ['Z', 'E', 'G', 'K', 'AE']) {
      const source = sourceZero(categorie, undefined, { vendeur: { ...VENDEUR, tvaIntra: null }, datePrestation: '2026-12-10', lieu: { ...LIEU_VIDE, adresse: '1 rue', codePays: 'DE' } });
      assert.ok(bts(source).includes('BT-31'), categorie);
    }
  });

  // R-C : « ligne K : BT-72 ou BG-14 (BR-IC-11) et BT-80 (BR-IC-12) sont des manques » ; R-B : BT-48 pour une ligne K, tout
  // client. Section 7, « Statuts de manque » : BT-72, BG-14 et BG-15 ne sont jamais des manques sans ligne K. Lectures écartées :
  // BT-72 exigé de toute pièce ; une période à une seule borne tenue pour BG-14 ; un lieu en texte (sans BT-80, BR-57) tenu pour
  // un lieu de livraison ; BT-48 réservé au client « B2B UE ».
  test('ligne K : BT-48 pour tout client, BT-72 ou BG-14 et BT-80 exigés ; sans ligne K, ni date, ni période, ni lieu ne manquent', () => {
    const lieuDE = { ...LIEU_VIDE, adresse: 'Hauptstraße 1', codePostal: '10115', ville: 'Berlin', codePays: 'DE' };
    const k = (extra) => sourceZero('K', undefined, { datePrestation: null, ...extra });
    assert.deepEqual(manques(k({ acheteur: { ...ACHETEUR, tvaIntra: null } })), [
      { bt: 'BT-48', libelle: LIB['BT-48'], aCompleter: QUI.CLIENT, refusEmission: false },
      { bt: 'BT-72 ou BG-14', libelle: LIB['BT-72 ou BG-14'], aCompleter: QUI.BROUILLON, refusEmission: false },
      { bt: 'BT-80', libelle: LIB['BT-80'], aCompleter: QUI.AFFAIRE, refusEmission: false },
    ]);
    for (const typeClient of ['B2B_FRANCE', 'B2B_UE', 'B2B_HORS_UE', 'ENTITE_PUBLIQUE', 'ASSOCIATION']) {
      assert.ok(bts(k({ acheteur: { ...ACHETEUR, typeClient, tvaIntra: null } })).includes('BT-48'), `BT-48 pour une ligne K, ${typeClient}`);
    }
    assert.deepEqual(bts(k({ datePrestation: '2026-12-10', lieu: lieuDE })), [], 'date et lieu : rien ne manque');
    assert.deepEqual(bts(k({ periodeDebut: '2026-11-01', periodeFin: '2026-11-30', lieu: lieuDE })), [], 'période complète (BG-14)');
    assert.deepEqual(bts(k({ periodeDebut: '2026-11-01', periodeFin: null, lieu: lieuDE })), ['BT-72 ou BG-14'], 'période à une seule borne');
    assert.deepEqual(bts(k({ datePrestation: '2026-12-10', lieu: { ...lieuDE, codePays: null } })), ['BT-80'], 'lieu sans pays');
    assert.deepEqual(bts(k({ datePrestation: '2026-12-10', lieu: { ...LIEU_VIDE, texte: '12 rue du Chantier, 14000 Caen' } })), ['BT-80'], 'lieu en texte');
    const lu = modele(k({ periodeDebut: '2026-11-01', periodeFin: '2026-11-30', lieu: { ...lieuDE, complementAdresse: 'Hof 2', texte: null } }));
    assert.deepEqual(lu.livraison, { datePrestation: null, periode: { debut: '2026-11-01', fin: '2026-11-30' }, lieu: { ligne1: 'Hauptstraße 1', ligne2: 'Hof 2', ville: 'Berlin', codePostal: '10115', codePays: 'DE' }, lieuTexte: null });
    // Sans ligne K : rien de la livraison n'est exigé.
    assert.deepEqual(bts(sourceComplete({ datePrestation: null, lieu: { ...LIEU_VIDE } })), []);
    assert.deepEqual(bts(sourceZero('E', undefined, { datePrestation: null })), []);
    assert.deepEqual(modele(sourceComplete({ lieu: { ...LIEU_VIDE, texte: ' 12 rue du Chantier ' } })).livraison.lieuTexte, '12 rue du Chantier');
  });

  // R-B : « BR-AE-02 se lit « BT-48 ou BT-47 ». Manque BT-48 : ligne K (tout client), ligne AE d'un client « B2B UE ». Ligne AE
  // d'un autre client sans BT-48 ni BT-47 : manque « BT-48 ou BT-47 ». [...] Aucun signal BT-48 pour « B2B France » en AE ni pour
  // « B2B hors UE ». » Lectures écartées : BT-48 exigé de tout client en AE (cadrage v2) ; « BT-48 ou BT-47 » pour un « B2B UE »
  // qui aurait un SIREN ; un manque quand le client a le SIREN.
  test('ligne AE : BT-48 pour un client « B2B UE » ; pour un autre client, « BT-48 ou BT-47 » seulement sans TVA ni SIREN', () => {
    const ae = (acheteur) => sourceZero('AE', undefined, { acheteur: { ...ACHETEUR, tvaIntra: null, ...acheteur } });
    assert.deepEqual(bts(ae({ typeClient: 'B2B_UE', siren: null })), ['BT-48']);
    assert.deepEqual(bts(ae({ typeClient: 'B2B_UE', siren: '845845845' })), ['BT-48'], '« B2B UE » : le SIREN ne remplace pas BT-48');
    assert.deepEqual(bts(ae({ typeClient: 'B2B_FRANCE' })), [], '« B2B France » avec SIREN');
    // Depuis FE-2d-3b (N-1 de l'avis sur #894, #895) : le SIREN manquant déjà listé (BT-47, client « B2B France » ou « Entité
    // publique ») couvre « BT-48 ou BT-47 », qui n'est plus listé une seconde fois.
    assert.deepEqual(manques(ae({ typeClient: 'B2B_FRANCE', siren: null }), false).map((x) => [x.bt, x.libelle, x.aCompleter]), [
      ['BT-47', LIB['BT-47'], QUI.CLIENT],
    ]);
    for (const typeClient of ['B2B_HORS_UE', 'ENTITE_PUBLIQUE', 'ASSOCIATION']) {
      const attendu = typeClient === 'ENTITE_PUBLIQUE' ? ['BT-47'] : ['BT-48 ou BT-47'];
      assert.deepEqual(bts(ae({ typeClient, siren: null })), attendu, `${typeClient} sans SIREN`);
      assert.deepEqual(bts(ae({ typeClient, siren: '845845845' })), [], `${typeClient} avec SIREN`);
    }
    for (const typeClient of ['B2B_UE', 'B2B_FRANCE', 'B2B_HORS_UE']) assert.deepEqual(bts(ae({ typeClient, tvaIntra: 'DE123456789', siren: null })).filter((x) => x.startsWith('BT-48')), [], `${typeClient} avec TVA`);
  });

  // Section 7, « Statuts de manque » : « Motif BT-120 ou BT-121 exigé pour E, AE, K, G, O » (BR-E-10, BR-AE-10, BR-IC-10, BR-G-10,
  // BR-O-10) ; un code seul ou un texte seul suffit. Le motif de la ventilation est celui des lignes de la catégorie. Écarte un
  // motif exigé pour Z ou S, les deux exigés ensemble, un motif lu d'une autre ligne que celles du taux.
  test('motif BT-120 ou BT-121 : exigé pour E, AE, K, G et O, un code ou un texte suffit ; jamais pour Z ni S', () => {
    const complet = { datePrestation: '2026-12-10', lieu: { ...LIEU_VIDE, adresse: '1 rue', codePays: 'DE' } };
    for (const categorie of ['E', 'AE', 'K', 'G', 'O', 'Z']) {
      const exige = categorie !== 'Z';
      assert.equal(bts(sourceZero(categorie, { tvaMotifCode: null, tvaMotifTexte: null }, complet)).includes('BT-120 ou BT-121'), exige, `${categorie} sans motif`);
      assert.deepEqual(bts(sourceZero(categorie, { tvaMotifCode: 'VATEX-EU-X', tvaMotifTexte: null }, complet)), [], `${categorie}, code seul`);
      assert.deepEqual(bts(sourceZero(categorie, { tvaMotifCode: null, tvaMotifTexte: 'TEST texte seul' }, complet)), [], `${categorie}, texte seul`);
    }
    assert.deepEqual(manques(sourceZero('E', { tvaMotifCode: null, tvaMotifTexte: null })).find((x) => x.bt === 'BT-120 ou BT-121'),
      { bt: 'BT-120 ou BT-121', libelle: LIB['BT-120 ou BT-121'], aCompleter: QUI.CAS_TVA, refusEmission: false });
    const m = modele(sourceComplete());
    assert.deepEqual(m.ventilation.map((v) => [v.categorie, v.motifCode, v.motifTexte]), [['S', null, null], ['E', 'VATEX-EU-D', 'TEST motif E FE-2d-3a']]);
  });

  // R-D : « pièce sans ventilation, ou dont un taux réunit plusieurs catégories (ou une ligne sans catégorie) : BG-23 est un
  // manque, jamais dérivé ni réparti ». Une entrée par taux de la ventilation figée, rangée par taux décroissant. Écarte une
  // ventilation dérivée des lignes (repli de ventilationFacture), une répartition d'un taux entre deux catégories, une ligne
  // sans catégorie rangée d'office en S ou en Z.
  test('BG-23 (R-D) : une entrée par taux de la ventilation figée ; sans ventilation, taux à deux catégories, ligne sans catégorie (par BT-151) ou taux absent de la ventilation, un manque, jamais dérivé', () => {
    const sansVentilation = sourceComplete({ ventilation: [] });
    assert.equal(modele(sansVentilation).ventilation, null);
    assert.deepEqual(manques(sansVentilation), [{ bt: 'BG-23', libelle: LIB['BG-23'], aCompleter: QUI.BROUILLON, refusEmission: false }]);
    const deuxCategories = sourceComplete({
      ventilation: [{ tauxTva: 0, totalHt: 100, totalTva: 0 }],
      lignes: [ligneSource({ tauxTva: 0, totalHt: 50, tvaCategorie: 'K', tvaMotifCode: 'VATEX-EU-IC' }), ligneSource({ ordre: 1, tauxTva: 0, totalHt: 50, tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D' })],
      datePrestation: '2026-12-10', lieu: { ...LIEU_VIDE, adresse: '1 rue', codePays: 'DE' },
    });
    assert.equal(modele(deuxCategories).ventilation, null);
    assert.deepEqual(bts(deuxCategories), ['BG-23']);
    const sansCategorie = sourceComplete({ lignes: [ligneSource(), { ...LIGNE_E, tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null }] });
    assert.equal(modele(sansCategorie).ventilation, null);
    // Depuis FE-2d-3b (N2 du contrôle de cohérence de #894, #895) : la cause est listée une fois, par BT-151.
    assert.deepEqual(bts(sansCategorie), ['BT-151']);
    const tauxAbsent = sourceComplete({ ventilation: [{ tauxTva: 20, totalHt: 61, totalTva: 12.2 }] });
    assert.equal(modele(tauxAbsent).ventilation, null, 'la ligne à 0 % n’a pas d’entrée de ventilation');
    // Ordre : taux décroissant, quel que soit l'ordre de la ventilation source.
    const ordre = sourceComplete({ ventilation: [{ tauxTva: 0, totalHt: 62.45, totalTva: 0 }, { tauxTva: 20, totalHt: 61, totalTva: 12.2 }] });
    assert.deepEqual(modele(ordre).ventilation.map((v) => v.taux), [20, 0]);
  });

  // Report de FE-2b-1 : catégorie d'une ligne S pour un taux positif, celle de son cas à 0 % ; à 0 % sans cas, nulle, et un
  // manque marqué sur un brouillon (refus de FE-2d-1). Données de ligne groupées (section 7, « Liste » : « lignes 2 et 4 »).
  // Écarte un manque par ligne, une numérotation des lignes depuis 0, une catégorie S posée sur une ligne à 0 %.
  test('lignes : catégorie S pour un taux positif, celle du cas à 0 % ; données de ligne groupées « de la ligne 3 », « des lignes 2 et 4 », « des lignes 1, 2 et 4 »', () => {
    assert.equal(mc.desLignes([3]), 'de la ligne 3');
    assert.equal(mc.desLignes([2, 4]), 'des lignes 2 et 4');
    assert.equal(mc.desLignes([1, 2, 4]), 'des lignes 1, 2 et 4');
    const quatre = sourceComplete({
      numero: null,
      ventilation: [{ tauxTva: 20, totalHt: 183, totalTva: 36.6 }, { tauxTva: 0, totalHt: 62.45, totalTva: 0 }],
      lignes: [
        ligneSource({ ordre: 3, uniteCode: null, tvaCategorie: 'K' }), ligneSource({ ordre: 0 }),
        { ...LIGNE_E, ordre: 2, tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null }, ligneSource({ ordre: 1, uniteCode: null }),
      ],
    });
    const m = modele(quatre, true);
    assert.deepEqual(m.lignes.map((l) => [l.rang, l.categorie, l.codeUnite]), [[1, 'S', 'HUR'], [2, 'S', null], [3, null, 'C62'], [4, 'S', null]], 'catégorie S d’un taux positif, même si la source porte une catégorie de cas');
    assert.deepEqual(mc.donneesObligatoiresManquantes(m).filter((x) => ['BT-130', 'BT-151'].includes(x.bt)), [
      { bt: 'BT-130', libelle: 'code d’unité des lignes 2 et 4', aCompleter: QUI.UNITES, refusEmission: false },
      { bt: 'BT-151', libelle: 'catégorie de TVA de la ligne 3', aCompleter: QUI.BROUILLON, refusEmission: true },
    ]);
    const troisSansUnite = modele(sourceComplete({ numero: null, lignes: [ligneSource({ uniteCode: null }), ligneSource({ ordre: 1, uniteCode: null }), { ...LIGNE_E, ordre: 2 }, ligneSource({ ordre: 3, uniteCode: null })] }), true);
    assert.equal(mc.donneesObligatoiresManquantes(troisSansUnite).find((x) => x.bt === 'BT-130').libelle, 'code d’unité des lignes 1, 2 et 4');
  });

  // Section 7, « Liste » : « les manques que l'émission refuse déjà sont marqués « (l'émission sera refusée) » sur un brouillon ».
  // Refus existants : identité de la société (CHAMPS_IDENTITE_OBLIGATOIRES), identité du client (nom, adresse, SIREN « B2B
  // France »), version publiée des mentions, ligne à 0 % sans cas, catégorie d'opération (lot RI-2/C). Tout manque, sur un brouillon « B2B France » : liste
  // ordonnée (en-tête, notes, vendeur, acheteur, livraison, paiement, ventilation, lignes), marques, et la même pièce émise sans
  // aucune marque. Écarte une marque posée sur une donnée que l'émission admet (SIREN, TVA ou BT-34 de la société, BT-49, code
  // d'unité), une marque absente d'un refus existant, une marque sur une pièce émise.
  test('marque « (l’émission sera refusée) » sur les seuls manques que l’émission refuse déjà, et sur un brouillon seulement ; liste ordonnée', () => {
    const vide = {
      type: 'FACTURE', numero: null, origine: 'HORS_AFFAIRE', dateEmission: '2026-12-14', dateEcheance: null, referenceAchat: null, categorieOperation: null, optionDebits: 'NON_RENSEIGNE',
      datePrestation: null, periodeDebut: null, periodeFin: null, totalHt: 0, totalTva: 0, totalTtc: 0,
      vendeur: { raisonSociale: ' ', nomCommercial: null, siret: null, siren: null, tvaIntra: null, adresseReceptionStatuts: null, adresse: null, complementAdresse: null, codePostal: null, ville: null, codePays: null },
      acheteur: { raisonSociale: null, typeClient: 'B2B_FRANCE', siren: null, siret: null, tvaIntra: null, adresseFacturationElectronique: null, adresse: null, complementAdresse: null, codePostal: null, ville: null, codePays: null },
      lieu: { ...LIEU_VIDE }, paiement: { moyen: 'VIREMENT', iban: null, bic: null }, mentions: null, factureOrigine: null, ventilation: [],
      lignes: [ligneSource({ tauxTva: 0, uniteCode: null, tvaCategorie: 'K' }), ligneSource({ ordre: 1, tauxTva: 0, uniteCode: null })],
    };
    const attendu = [
      ['BT-23', QUI.BROUILLON, true], ['BT-8', QUI.SOCIETE, false],
      ['note PMT', QUI.MENTIONS, true], ['note PMD', QUI.MENTIONS, true], ['note AAB', QUI.MENTIONS, true],
      ['BT-27', QUI.SOCIETE, true], ['BT-30', QUI.SOCIETE, false], ['BT-31', QUI.SOCIETE, false], ['BT-34', QUI.SOCIETE, false],
      ['BT-35', QUI.SOCIETE, true], ['BT-37', QUI.SOCIETE, true], ['BT-38', QUI.SOCIETE, true], ['BT-40', QUI.SOCIETE, false],
      ['BT-44', QUI.CLIENT, true], ['BT-47', QUI.CLIENT, true], ['BT-48', QUI.CLIENT, false], ['BT-49', QUI.CLIENT, false], ['BG-8', QUI.CLIENT, true], ['BT-55', QUI.CLIENT, false],
      // BG-23 n'y est plus depuis FE-2d-3b : la ligne 2, à 0 % sans catégorie, le rend non copiable, et BT-151 le dit (N2 de #895).
      ['BT-72 ou BG-14', QUI.BROUILLON, false], ['BT-80', QUI.AFFAIRE, false], ['BT-84', QUI.SOCIETE, false],
    ].map(([bt, aCompleter, refusEmission]) => ({ bt, libelle: LIB[bt], aCompleter, refusEmission }));
    attendu.push({ bt: 'BT-130', libelle: 'code d’unité des lignes 1 et 2', aCompleter: QUI.UNITES, refusEmission: false });
    attendu.push({ bt: 'BT-151', libelle: 'catégorie de TVA de la ligne 2', aCompleter: QUI.BROUILLON, refusEmission: true });
    assert.deepEqual(manques(vide, true), attendu);
    assert.deepEqual(manques({ ...vide, numero: 'F2026-0009' }), attendu.map((x) => ({ ...x, refusEmission: false })), 'émise : aucune marque');
    // Texte du signal du brouillon : la marque suit chaque donnée refusée ; « À compléter » sans doublon, dans l'ordre d'apparition.
    // BT-48 de la ligne K, sans numéro de TVA du client, est marqué depuis RI-1/K (constante INCOHERENCE_K, plus haut).
    // Depuis FE-2d-3c (cadrage, section 3, point 6 ; N-4 de l'avis et N8 des montants de #894, #895) : le SIRET de la société,
    // absent de cette société et que l'émission exige, est nommé en dernier, marqué, sans identifiant de l'EN16931 (N1 du
    // contrôle du cadrage) ; la liste des manques (`manques`, plus haut) ne change pas.
    const texte = sig.signalFactureElectronique(modele(vide, true));
    assert.equal(texte, signalFe([
      d('BT-23', true), d('BT-8'), d('note PMT', true), d('note PMD', true), d('note AAB', true), d('BT-27', true), d('BT-30'), d('BT-31'), d('BT-34'),
      d('BT-35', true), d('BT-37', true), d('BT-38', true), d('BT-40'), d('BT-44', true), d('BT-47', true), d('BT-48', true), d('BT-49'), d('BG-8', true), d('BT-55'),
      d('BT-72 ou BG-14'), d('BT-80'), d('BT-84'), unite('des lignes 1 et 2'), categorieDe('de la ligne 2'), `SIRET de la société${REFUSEE}`,
    ], [QUI.BROUILLON, QUI.SOCIETE, QUI.MENTIONS, QUI.CLIENT, QUI.AFFAIRE, QUI.UNITES]));
    // Identité de la société absente (aucune ligne de société) : BG-4 seul pour le vendeur, marqué.
    assert.deepEqual(manques({ ...sourceComplete({ numero: null }), vendeur: null }, true), [{ bt: 'BG-4', libelle: LIB['BG-4'], aCompleter: QUI.SOCIETE, refusEmission: true }]);
    // Mentions publiées sans escompte (version d'avant FE-2c-1) : note AAB sans marque hors échéance, marquée pour une échéance.
    const sansEscompte = { ...MENTIONS, escompte: null };
    assert.deepEqual(manques(sourceComplete({ numero: null, mentions: sansEscompte }), true), [{ bt: 'note AAB', libelle: LIB['note AAB'], aCompleter: QUI.MENTIONS, refusEmission: false }]);
    assert.deepEqual(manques(sourceComplete({ numero: null, mentions: sansEscompte, origine: 'CONTRAT_RECURRENT' }), true), [{ bt: 'note AAB', libelle: LIB['note AAB'], aCompleter: QUI.MENTIONS, refusEmission: true }]);
    // SIREN du client : marqué pour « B2B France » et « Entité publique » (sirenExige), jamais exigé pour les autres types.
    for (const typeClient of ['B2B_FRANCE', 'ENTITE_PUBLIQUE', 'B2B_UE', 'B2B_HORS_UE', 'ASSOCIATION']) {
      const lu = manques(sourceComplete({ numero: null, acheteur: { ...ACHETEUR, typeClient, siren: null } }), true).filter((x) => x.bt === 'BT-47');
      assert.deepEqual(lu, ['B2B_FRANCE', 'ENTITE_PUBLIQUE'].includes(typeClient) ? [{ bt: 'BT-47', libelle: LIB['BT-47'], aCompleter: QUI.CLIENT, refusEmission: true }] : [], typeClient);
    }
    // BG-8 (section 3, point 1 : BT-50, BT-52, BT-53, BT-55) : l'adresse, la ville ou le code postal, absent seul, en fait un
    // manque marqué (champsIdentiteClientManquants refuse l'émission sur chacun) ; le pays, BT-55, un manque sans marque.
    // Écarte un BG-8 qui ne lirait que l'adresse et la ville, ou un BT-55 marqué.
    for (const champ of ['adresse', 'ville', 'codePostal']) {
      assert.deepEqual(manques(sourceComplete({ numero: null, acheteur: { ...ACHETEUR, [champ]: null } }), true), [{ bt: 'BG-8', libelle: LIB['BG-8'], aCompleter: QUI.CLIENT, refusEmission: true }], champ);
    }
    assert.deepEqual(manques(sourceComplete({ numero: null, acheteur: { ...ACHETEUR, codePays: null } }), true), [{ bt: 'BT-55', libelle: LIB['BT-55'], aCompleter: QUI.CLIENT, refusEmission: false }]);
  });

  // EX-17 et section 3, point 1 : notes PMT, PMD et AAB de la version des mentions de la pièce ; la note PMT n'est pas portée pour
  // un client particulier (comme le PDF, indemniteImprimee) et n'y est pas exigée ; BT-44 d'un particulier : « nom complet ».
  // Écarte une note PMT portée ou exigée pour un particulier, une note vide portée, un libellé « raison sociale » pour un
  // particulier.
  test('notes : PMT, PMD et AAB depuis les mentions ; aucune note PMT pour un particulier, ni portée ni exigée', () => {
    const particulier = { ...ACHETEUR, typeClient: 'PARTICULIER', siren: null, siret: null, tvaIntra: null, adresseFacturationElectronique: null };
    assert.deepEqual(modele(sourceComplete({ acheteur: particulier })).notes, [{ code: 'PMD', texte: MENTIONS.penalites }, { code: 'AAB', texte: MENTIONS.escompte }]);
    assert.deepEqual(manques(sourceComplete({ acheteur: particulier, mentions: { ...MENTIONS, indemniteForfaitaire: null } })), []);
    assert.deepEqual(bts(sourceComplete({ mentions: { ...MENTIONS, indemniteForfaitaire: '  ' } })), ['note PMT'], 'professionnel : PMT exigée, texte vide');
    assert.deepEqual(modele(sourceComplete({ mentions: { ...MENTIONS, penalites: '' } })).notes.map((n) => n.code), ['PMT', 'AAB']);
    assert.deepEqual(modele(sourceComplete({ mentions: null })).notes, []);
    assert.deepEqual(manques(sourceComplete({ acheteur: { ...particulier, raisonSociale: null } })).map((x) => x.libelle), ['nom complet du client']);
  });

  // Section 7, « Statuts de manque » : « BT-86 et le bloc BG-16 entier ne sont jamais des manques [...] ; BT-84 l'est pour un
  // virement (BR-61) ». BT-81 : valeur d'Iris, sans code UNTDID 4461 (FE-3). Écarte BT-84 exigé d'un chèque, BT-86 exigé, un bloc
  // paiement exigé, un code 4461 substitué à la valeur d'Iris.
  test('paiement : BT-84 exigé pour un virement seulement ; ni BT-86 ni le bloc BG-16 ne manquent ; BT-81 garde la valeur d’Iris', () => {
    assert.deepEqual(bts(sourceComplete({ paiement: { moyen: 'VIREMENT', iban: null, bic: null } })), ['BT-84']);
    assert.deepEqual(bts(sourceComplete({ paiement: { moyen: 'VIREMENT', iban: 'FR7630006000011234567890189', bic: null } })), []);
    for (const moyen of ['CHEQUE', 'CARTE', 'PRELEVEMENT', 'ESPECES']) {
      const m = modele(sourceComplete({ paiement: { moyen, iban: null, bic: null } }));
      assert.deepEqual(m.paiement, { moyen, iban: null, bic: null });
      assert.deepEqual(mc.donneesObligatoiresManquantes(m), [], moyen);
    }
    const sans = modele(sourceComplete({ paiement: { moyen: null, iban: null, bic: null } }));
    assert.equal(sans.paiement, null);
    assert.deepEqual(mc.donneesObligatoiresManquantes(sans), []);
  });

  // Section 3, point 1 : « BG-3 (avoir) : BT-25 numéro, BT-26 date de la facture d'origine » ; BT-3 = 381 ; critère 3. Écarte un
  // BT-3 de facture pour un avoir, un BG-3 posé sur une facture, un avoir sans origine non signalé.
  test('avoir : BT-3 = 381 et BG-3 (numéro et date de la facture d’origine) ; un avoir sans origine porte le manque BG-3', () => {
    const origine = { numero: 'F2026-0007', dateEmission: '2026-12-01' };
    const avoir = modele(sourceComplete({ type: 'AVOIR', numero: 'A2026-0003', factureOrigine: origine }));
    assert.equal(avoir.codeType, '381');
    assert.deepEqual(avoir.factureAnterieure, { numero: 'F2026-0007', date: '2026-12-01' });
    assert.deepEqual(mc.donneesObligatoiresManquantes(avoir), []);
    assert.equal(modele(sourceComplete({ factureOrigine: origine })).factureAnterieure, null, 'une facture ne porte pas BG-3');
    assert.deepEqual(manques(sourceComplete({ type: 'AVOIR', numero: 'A2026-0004', factureOrigine: null })), [{ bt: 'BG-3', libelle: LIB['BG-3'], aCompleter: QUI.BROUILLON, refusEmission: false }]);
  });

  // R-A : « une ligne d'échéance dont remiseHt > 0 porte BT-148 (prix brut) = montantBaseHt, BT-147 (remise sur le prix) =
  // remiseHt, BT-146 = montantHt (copies d'EcheanceFacturee, sans calcul) » ; critère 9 : « une ligne sans remise n'a ni BT-147
  // ni BT-148 ». BG-26 (période de la ligne) porté, recommandé sans être un manque. Montants : base 299,97 €, remise 9,00 €, net
  // 290,97 € ; écarte BT-146 = prix de base, BT-148 = prix unitaire du contrat (33,33 €), BT-147 = taux (3).
  test('R-A : ligne d’échéance remisée, BT-148 = prix de base, BT-147 = remise, BT-146 = net ; sans remise, ni BT-147 ni BT-148', () => {
    const echeance = (remiseHt) => ligneSource({ quantite: 1, prixUnitaireHt: 299.97 - remiseHt, totalHt: 299.97 - remiseHt, echeance: { montantBaseHt: 299.97, remiseHt, montantHt: 299.97 - remiseHt, debut: '2025-01-01', fin: '2025-03-31' } });
    const remisee = modele(sourceComplete({ origine: 'CONTRAT_RECURRENT', lignes: [ligneSource({ quantite: 1, prixUnitaireHt: 290.97, totalHt: 290.97, echeance: { montantBaseHt: 299.97, remiseHt: 9, montantHt: 290.97, debut: '2025-01-01', fin: '2025-03-31' } })] })).lignes[0];
    assert.deepEqual([remisee.prixNet, remisee.remisePrix, remisee.prixBrut, remisee.montantNet], [290.97, 9, 299.97, 290.97]);
    assert.deepEqual(remisee.periode, { debut: '2025-01-01', fin: '2025-03-31' });
    const sansRemise = modele(sourceComplete({ origine: 'CONTRAT_RECURRENT', lignes: [echeance(0)] })).lignes[0];
    assert.deepEqual([sansRemise.remisePrix, sansRemise.prixBrut, sansRemise.prixNet], [null, null, 299.97]);
    assert.deepEqual(sansRemise.periode, { debut: '2025-01-01', fin: '2025-03-31' });
    assert.deepEqual(modele(sourceComplete()).lignes.map((l) => [l.remisePrix, l.prixBrut, l.periode]), [[null, null, null], [null, null, null]], 'ligne hors échéance');
    // Copies, et non recalcul en nombres (audit des montants de #894, C1) : base 0,30 €, remise 0,20 €, net 0,10 € ; en flottant,
    // 0,30 − 0,10 = 0,19999999999999998 et 0,10 + 0,20 = 0,30000000000000004 (lectures écartées : BT-147 = base − net,
    // BT-148 = net + remise, « par construction »).
    const petite = modele(sourceComplete({ origine: 'CONTRAT_RECURRENT', lignes: [ligneSource({ quantite: 1, prixUnitaireHt: 0.1, totalHt: 0.1, echeance: { montantBaseHt: 0.3, remiseHt: 0.2, montantHt: 0.1, debut: '2025-01-01', fin: '2025-01-31' } })] })).lignes[0];
    assert.deepEqual([petite.prixNet, petite.remisePrix, petite.prixBrut, petite.montantNet], [0.1, 0.2, 0.3, 0.1]);
  });

  // Section 3, point 4 et section 7, « Champ du signal » et « Textes » : « B2B France » toutes données ; « B2B UE » la seule
  // mention RI-1 pour une ligne K ou AE sans BT-48 ; particulier, l'incohérence d'une ligne K ou AE ; « Entité publique »,
  // « Association » et « B2B hors UE » sans signal ; aucun signal sur une pièce émise. Écarte un signal pour un autre type de
  // client, le texte « B2B France » donné à un « B2B UE » (avec ses autres manques), RI-1 pour une ligne K dont le client a son
  // numéro, un signal sur une pièce émise, l'incohérence pour un particulier sans ligne K ni AE.
  test('signalFactureElectronique : « B2B France » toutes données ; « B2B UE » la mention RI-1 ; particulier l’incohérence d’une ligne K ou AE ; rien pour les autres types (sauf RI-1 d’une ligne K sans numéro de TVA, RI-1/K) ni sur une pièce émise', () => {
    // Ventilation de la pièce : une entrée par taux de ses lignes (comme la ventilation figée d'Iris).
    const ventilationDe = (lignes) => [{ tauxTva: 20, totalHt: 61, totalTva: 12.2 }, ...(lignes.some((l) => l.tauxTva === 0) ? [{ tauxTva: 0, totalHt: 50, totalTva: 0 }] : [])];
    const incomplet = (typeClient, lignes = [ligneSource({ uniteCode: null })], extra = {}) => modele(sourceComplete({
      numero: null, vendeur: { ...VENDEUR, adresseReceptionStatuts: null }, acheteur: { ...ACHETEUR, typeClient, tvaIntra: null, adresseFacturationElectronique: null, siren: typeClient === 'PARTICULIER' ? null : ACHETEUR.siren },
      ventilation: ventilationDe(lignes), lignes, ...extra,
    }), true);
    const ligneK = ligneSource({ ordre: 1, tauxTva: 0, totalHt: 50, tvaCategorie: 'K', tvaMotifCode: 'VATEX-EU-IC' });
    const ligneAE = ligneSource({ ordre: 1, tauxTva: 0, totalHt: 50, tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE' });
    assert.equal(sig.signalFactureElectronique(incomplet('B2B_FRANCE')), signalFe([d('BT-34'), d('BT-49'), unite('de la ligne 1')], [QUI.SOCIETE, QUI.CLIENT, QUI.UNITES]));
    for (const typeClient of ['B2B_UE', 'B2B_HORS_UE', 'ENTITE_PUBLIQUE', 'ASSOCIATION', 'PARTICULIER', 'INCONNU', null]) {
      assert.equal(sig.signalFactureElectronique(incomplet(typeClient)), null, `${typeClient}, sans ligne K ni AE`);
    }
    for (const ligne of [ligneK, ligneAE]) {
      const lignes = [ligneSource({ uniteCode: null }), ligne];
      assert.equal(sig.signalFactureElectronique(incomplet('B2B_UE', lignes)), RI1, `« B2B UE », ${ligne.tvaCategorie}`);
      // RI-1/K : une ligne K d'un particulier porte l'incohérence qui dit le refus ; une ligne K sans numéro de TVA d'un autre type,
      // RI-1 ; une ligne AE, comme avant.
      const k = ligne.tvaCategorie === 'K';
      assert.equal(sig.signalFactureElectronique(incomplet('PARTICULIER', lignes)), k ? INCOHERENCE_K : INCOHERENCE, `particulier, ${ligne.tvaCategorie}`);
      for (const typeClient of ['B2B_HORS_UE', 'ENTITE_PUBLIQUE', 'ASSOCIATION']) assert.equal(sig.signalFactureElectronique(incomplet(typeClient, lignes)), k ? RI1 : null, `${typeClient}, ${ligne.tvaCategorie}`);
      const avecTva = modele(sourceComplete({ numero: null, acheteur: { ...ACHETEUR, typeClient: 'B2B_UE', tvaIntra: 'DE123456789' }, ventilation: [{ tauxTva: 20, totalHt: 61, totalTva: 12.2 }, { tauxTva: 0, totalHt: 50, totalTva: 0 }], lignes, datePrestation: '2026-12-10', lieu: { ...LIEU_VIDE, adresse: '1 rue', codePays: 'DE' } }), true);
      assert.equal(sig.signalFactureElectronique(avecTva), null, `« B2B UE » avec son numéro, ${ligne.tvaCategorie}`);
      // Pièce émise : aucun signal, quelle que soit la pièce.
      for (const typeClient of ['B2B_FRANCE', 'B2B_UE', 'PARTICULIER']) {
        const emise = { ...incomplet(typeClient, lignes), numero: 'F2026-0010', contexte: { ...incomplet(typeClient, lignes).contexte, brouillon: false } };
        assert.equal(sig.signalFactureElectronique(emise), null, `pièce émise, ${typeClient}, ${ligne.tvaCategorie}`);
      }
    }
    // « B2B France » avec une ligne AE et son SIREN, sans TVA : aucun BT-48 dans le texte (R-B).
    const aeFrance = sig.signalFactureElectronique(incomplet('B2B_FRANCE', [ligneSource({ uniteCode: null }), ligneAE]));
    assert.equal(aeFrance, signalFe([d('BT-34'), d('BT-49'), unite('de la ligne 1')], [QUI.SOCIETE, QUI.CLIENT, QUI.UNITES]));
    // « B2B France » avec une ligne K, sans TVA : BT-48 (marqué, RI-1/K), BT-72 ou BG-14 et BT-80 dans le texte (R-B, R-C).
    const kFrance = sig.signalFactureElectronique(incomplet('B2B_FRANCE', [ligneSource({ uniteCode: null }), ligneK], { datePrestation: null }));
    assert.equal(kFrance, signalFe([d('BT-34'), d('BT-48', true), d('BT-49'), d('BT-72 ou BG-14'), d('BT-80'), unite('de la ligne 1')], [QUI.SOCIETE, QUI.CLIENT, QUI.BROUILLON, QUI.AFFAIRE, QUI.UNITES]));
  });

  // Lot FE-2d-3b, dédoublonnage 1 (N-1 de l'avis de l'expert-comptable sur #894, issue #895) : une ligne AE d'un client sans
  // numéro de TVA ni SIREN manquait deux fois du même fait quand le SIREN était exigé (BT-47, puis « BT-48 ou BT-47 ») ; le SIREN
  // déjà listé couvre la seconde cause. Chaque type face à la ligne AE sans TVA ni SIREN : « B2B France » et « Entité publique »
  // (SIREN exigé, sirenExige) n'ont que BT-47, marqué sur un brouillon ; « B2B hors UE » et « Association » gardent « BT-48 ou
  // BT-47 » ; « B2B UE » garde BT-48 (R-B). Lectures écartées : le doublon d'avant le lot ; un dédoublonnage qui retirerait BT-47
  // et garderait « BT-48 ou BT-47 » (le SIREN n'est plus nommé, ni la marque du refus) ; un dédoublonnage étendu aux types sans
  // SIREN exigé (plus rien ne nommerait la donnée manquante). Le signal du brouillon « B2B France » nomme BT-47 une fois.
  test('dédoublonnage de FE-2d-3b (N-1 de #895) : « BT-48 ou BT-47 » n’est pas listé quand le SIREN manquant (BT-47) l’est déjà ; il reste listé pour les types sans SIREN exigé', () => {
    const ae = (typeClient, brouillon = false) => manques(sourceZero('AE', undefined, { numero: brouillon ? null : 'F2026-0011', acheteur: { ...ACHETEUR, typeClient, tvaIntra: null, siren: null } }), brouillon);
    const attendus = {
      B2B_FRANCE: [['BT-47', true]], ENTITE_PUBLIQUE: [['BT-47', true]],
      B2B_HORS_UE: [['BT-48 ou BT-47', false]], ASSOCIATION: [['BT-48 ou BT-47', false]], B2B_UE: [['BT-48', false]],
    };
    for (const [typeClient, attendu] of Object.entries(attendus)) {
      assert.deepEqual(ae(typeClient, true).map((x) => [x.bt, x.refusEmission]), attendu, `${typeClient}, brouillon`);
      assert.deepEqual(ae(typeClient).map((x) => x.bt), attendu.map(([bt]) => bt), `${typeClient}, pièce émise`);
    }
    // Le SIREN présent : ni BT-47 ni « BT-48 ou BT-47 » pour « B2B France » (R-B : le SIREN suffit en AE).
    assert.deepEqual(manques(sourceZero('AE', undefined, { acheteur: { ...ACHETEUR, tvaIntra: null } })), []);
    const texte = sig.signalFactureElectronique(modele(sourceZero('AE', undefined, { numero: null, acheteur: { ...ACHETEUR, tvaIntra: null, siren: null } }), true));
    assert.equal(texte, signalFe([d('BT-47', true)], [QUI.CLIENT]));
    assert.ok(!texte.includes('BT-48'), 'le signal ne nomme pas « BT-48 ou BT-47 » en plus du SIREN');
  });

  // Lot FE-2d-3b, dédoublonnage 2 (N2 du contrôle de cohérence de #894, issue #895) : une ligne sans catégorie de TVA rend aussi la
  // ventilation non copiable ; la cause n'est listée qu'une fois, par BT-151 (marqué sur un brouillon : refus de FE-2d-1). BG-23
  // reste listé pour ses autres causes, toutes les lignes ayant leur catégorie : pièce sans ventilation, taux qui réunit deux
  // catégories, ligne à un taux absent de la ventilation. Lectures écartées : le doublon d'avant le lot (BG-23 et BT-151) ; un
  // dédoublonnage qui retirerait BT-151 et garderait BG-23 (la ligne en cause et la marque du refus disparaîtraient) ; BG-23
  // retiré pour toute cause (une pièce sans ventilation ne serait plus signalée).
  test('dédoublonnage de FE-2d-3b (N2 de #895) : BG-23 n’est pas listé quand une ligne sans catégorie (BT-151) l’est déjà ; il reste listé pour ses autres causes', () => {
    const sansCat = { ...LIGNE_E, tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null };
    const sansCategorie = sourceComplete({ numero: null, lignes: [ligneSource(), sansCat] });
    assert.deepEqual(manques(sansCategorie, true), [{ bt: 'BT-151', libelle: 'catégorie de TVA de la ligne 2', aCompleter: QUI.BROUILLON, refusEmission: true }]);
    assert.equal(sig.signalFactureElectronique(modele(sansCategorie, true)), signalFe([categorieDe('de la ligne 2')], [QUI.BROUILLON]));
    // Même ligne sans catégorie et, en plus, aucune ventilation : BT-151 seul (la ventilation n'est pas listée à part).
    assert.deepEqual(bts(sourceComplete({ ventilation: [], lignes: [ligneSource(), sansCat] })), ['BT-151']);
    // Autres causes, toutes les lignes ayant leur catégorie : BG-23 seul, sans BT-151.
    assert.deepEqual(bts(sourceComplete({ ventilation: [] })), ['BG-23'], 'sans ventilation');
    assert.deepEqual(bts(sourceComplete({ ventilation: [{ tauxTva: 20, totalHt: 61, totalTva: 12.2 }] })), ['BG-23'], 'taux absent de la ventilation');
    const deuxCategories = sourceComplete({
      ventilation: [{ tauxTva: 0, totalHt: 100, totalTva: 0 }],
      lignes: [ligneSource({ tauxTva: 0, totalHt: 50, tvaCategorie: 'K', tvaMotifCode: 'VATEX-EU-IC' }), ligneSource({ ordre: 1, tauxTva: 0, totalHt: 50, tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D' })],
      datePrestation: '2026-12-10', lieu: { ...LIEU_VIDE, adresse: '1 rue', codePays: 'DE' },
    });
    assert.deepEqual(bts(deuxCategories), ['BG-23'], 'taux à deux catégories');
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
    const b = banc('fe2d3a');
    const o = outilsFe2b(b);
    let mc;
    // SIRET du banc : 73282932000074, d'où le SIREN 732829320 ; TVA française finissant par le SIREN (clé non contrôlée).
    const SIREN_SOCIETE = '732829320';
    // État de la société posé par le banc (identité exigée, option pour les débits à « Non », rien d'autre), rétabli en tête de
    // chaque test qui en dépend : un test ne lit jamais l'état laissé par un autre.
    const SOCIETE_BANC = {
      raisonSociale: 'TEST Émetteur K-1b-1', adresse: '1 place des Contrats', codePostal: '14000', ville: 'Caen', codePays: 'FR',
      siren: '', tvaIntra: '', adresseReceptionStatuts: '', optionDebits: false, moyenPaiementAttendu: null, iban: '', bic: '',
    };
    const SOCIETE_COMPLETE = { ...SOCIETE_BANC, siren: SIREN_SOCIETE, tvaIntra: `FR44${SIREN_SOCIETE}`, adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS` };
    const IBAN = 'FR7630006000011234567890189';
    const BIC = 'AGRIFRPP';
    const regler = (champs) => b.ok(b.appeler('put', '/company', champs));
    let uniteHeure; let uniteForfait;

    before(async () => {
      mc = await import('../dist/src/domaines/factures/modeleCanonique.js');
      // Deux unités avec leur correspondance (codes de la liste officielle), propres au fichier.
      uniteHeure = o.unite('heure FE-2d-3a');
      uniteForfait = o.unite('forfait FE-2d-3a');
      await o.creerCorrespondance(uniteHeure, 'HUR');
      await o.creerCorrespondance(uniteForfait, 'C62');
    });

    // --- Clients ---
    // Client d'un type, avec son site de facturation (pays `codePays`) ; `siren`, `tva(siren)` et `bt49` au choix.
    const clientDe = async (typeClient, { siren = false, tva = null, bt49 = false, codePays = 'FR', libelle = typeClient } = {}) => {
      let client;
      for (let essai = 1; ; essai += 1) {
        const s = siren ? b.sirenLibre() : null;
        const corps = {
          raisonSociale: `TEST FE-2d-3a ${libelle} ${b.suffixe()}`, typeClient,
          ...(s ? { siren: s } : {}), ...(tva ? { tvaIntra: tva(s) } : {}), ...(bt49 ? { adresseFacturationElectronique: s } : {}),
        };
        const res = await b.appeler('post', '/clients', corps);
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        client = res.body;
        break;
      }
      await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: `TEST Facturation ${libelle}`, adresse: '5 rue du Modèle', codePostal: '14000', ville: 'Caen', codePays, estSiteFacturation: true }), 201);
      return client;
    };
    const modifierClient = (client, corps) => b.ok(b.appeler('put', `/clients/${client.id}`, corps));

    // --- Brouillons hors affaire (origine la plus simple) ---
    const L = (extra = {}) => ({ designation: `TEST FE-2d-3a ligne ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20, ...extra });
    const brouillon = (client, lignes = [L()], auth = b.par('SA')) => o.brouillon(lignes, auth, client);
    const lignesDe = async (factureId) => (await b.sql.query('SELECT "id", "ordre" FROM "FactureLigne" WHERE "factureId" = $1 ORDER BY "ordre"', [factureId])).rows;

    // Signal de chaque pièce `ids`, lu par `code` dans la liste complète et dans la liste paginée (toutes les pages), chaque
    // lecture sans écriture (empreinte de toute la base) : le champ figure sur chaque pièce, texte ou nul, nul sur toute pièce
    // émise, et vaut la même chose dans les deux listes (modèle : `signaux` d'identite-fe2d2.test.mjs).
    const signaux = async (ids, code = 'SA') => {
      const complete = await b.sansEcriture(() => b.appeler('get', '/factures', undefined, b.par(code)), 200, `liste complète, ${code}`);
      const paginee = [];
      for (let page = 1; ; page += 1) {
        const lue = await b.sansEcriture(() => b.appeler('get', `/factures?page=${page}&pageSize=100`, undefined, b.par(code)), 200, `liste paginée, page ${page}, ${code}`);
        paginee.push(...lue.items);
        if (page * 100 >= lue.total) break;
      }
      for (const piece of [...complete, ...paginee]) {
        assert.ok('signalFactureElectronique' in piece, `${piece.id} : champ signalFactureElectronique absent de la liste`);
        assert.ok(piece.signalFactureElectronique === null || typeof piece.signalFactureElectronique === 'string', `${piece.id} : texte ou nul`);
        if (piece.statut !== 'BROUILLON') assert.equal(piece.signalFactureElectronique, null, `${piece.id} (${piece.statut}) : aucun signal sur une pièce émise`);
      }
      const lus = {};
      for (const id of ids) {
        const a = complete.find((f) => f.id === id);
        const p = paginee.find((f) => f.id === id);
        assert.ok(a && p, `${id} absente d’une liste lue par ${code}`);
        assert.equal(p.signalFactureElectronique, a.signalFactureElectronique, `${id} : même signal dans les deux listes`);
        lus[id] = a.signalFactureElectronique;
      }
      return lus;
    };
    const signal = async (id, code = 'SA') => (await signaux([id], code))[id];

    // Critère 5 : « Un brouillon « B2B France » sans adresse électronique de facturation du client (BT-49), ou une société sans
    // adresse de réception des statuts (BT-34), porte le signal qui nomme la donnée et qui la complète ; complété, le signal
    // disparaît. » Parcours, chaque étape relue par chaque compte de l'administration, sans écriture :
    //  1. société du banc (sans SIREN, TVA ni BT-34), client sans BT-49, ligne sans unité : les cinq données, leurs auteurs ;
    //  2. société complétée : restent BT-49 et le code d'unité ;
    //  3. unité posée sans correspondance, puis sa correspondance : reste BT-49 ;
    //  4. BT-49 renseigné : aucun signal (brouillon complet, critère 1) ;
    //  5. BT-34 retiré de la société : le signal ne nomme qu'elle, et le super administrateur ; rétablie, il disparaît.
    // Lectures écartées : un signal figé à la création du brouillon, une donnée de la société lue d'une copie, un code d'unité
    // lu de l'unité seule (sans correspondance), un signal restant sur un brouillon complet, un texte qui omet qui complète.
    test('critère 5 : le signal d’un brouillon « B2B France » nomme chaque donnée absente (BT-34, BT-49…) et qui la complète ; relu d’après la fiche et les réglages, il disparaît une fois tout complété', async () => {
      await regler(SOCIETE_BANC);
      const client = await clientDe('B2B_FRANCE', { siren: true, libelle: 'critère 5' });
      const piece = await brouillon(client);
      const lire = async (attendu, quoi) => {
        for (const code of ADMINISTRATION) assert.equal(await signal(piece.id, code), attendu, `${quoi}, lu par ${code}`);
      };
      await lire(signalFe([d('BT-30'), d('BT-31'), d('BT-34'), d('BT-49'), unite('de la ligne 1')], [QUI.SOCIETE, QUI.CLIENT, QUI.UNITES]), 'société du banc');
      await regler(SOCIETE_COMPLETE);
      await lire(signalFe([d('BT-49'), unite('de la ligne 1')], [QUI.CLIENT, QUI.UNITES]), 'société complète');
      const [ligne] = await lignesDe(piece.id);
      const sansCorrespondance = o.unite('unité sans correspondance FE-2d-3a');
      await b.ok(o.patch(piece.id, ligne.id, { unite: sansCorrespondance }));
      await lire(signalFe([d('BT-49'), unite('de la ligne 1')], [QUI.CLIENT, QUI.UNITES]), 'unité sans correspondance');
      await o.creerCorrespondance(sansCorrespondance, 'DAY');
      await lire(signalFe([d('BT-49')], [QUI.CLIENT]), 'correspondance créée');
      await modifierClient(client, { adresseFacturationElectronique: client.siren });
      await lire(null, 'brouillon complet');
      await regler({ adresseReceptionStatuts: '' });
      await lire(signalFe([d('BT-34')], [QUI.SOCIETE]), 'BT-34 retiré');
      await regler({ adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS` });
      await lire(null, 'BT-34 rétabli');
      // La préfiguration n'a rien écrit sur le brouillon : ni copie, ni identité, ni numéro (Facture_copies_emission_check).
      const relu = (await b.sql.query('SELECT "statut", "numero", "identiteEmetteurId", "clientTypeClient", "optionDebitsEmission", "paiementMoyenAttendu" FROM "Facture" WHERE "id" = $1', [piece.id])).rows[0];
      assert.deepEqual(relu, { statut: 'BROUILLON', numero: null, identiteEmetteurId: null, clientTypeClient: null, optionDebitsEmission: null, paiementMoyenAttendu: null });
    });

    // Critère 6 (« aucun signal sur une pièce émise ») et critère 7 (« Aucune émission n'est refusée par ce lot ») : un brouillon
    // signalé s'émet ; la facture et son avoir n'ont aucun signal. Écarte un signal bloquant, un signal laissé sur la pièce émise
    // ou calculé pour l'avoir (préfiguration d'une pièce émise).
    test('critères 6 et 7 : un brouillon signalé s’émet (non bloquant) ; la facture émise et son avoir n’ont aucun signal', async () => {
      await regler(SOCIETE_BANC);
      const client = await clientDe('B2B_FRANCE', { siren: true, libelle: 'émise' });
      const piece = await brouillon(client);
      assert.equal(await signal(piece.id), signalFe([d('BT-30'), d('BT-31'), d('BT-34'), d('BT-49'), unite('de la ligne 1')], [QUI.SOCIETE, QUI.CLIENT, QUI.UNITES]));
      const emise = await b.emise(piece.id);
      assert.equal(emise.statut, 'EMISE');
      const avoir = (await b.ok(b.avoirTotal(piece.id))).avoir;
      assert.deepEqual(await signaux([piece.id, avoir.id]), { [piece.id]: null, [avoir.id]: null });
    });

    // Critère 6 : « Aucun signal pour un brouillon d'un autre type de client, sauf une ligne K ou AE sans BT-48 » (R-B : RI-1 pour
    // « B2B UE », incohérence pour un particulier). Chaque type, société incomplète et lignes sans unité (des manques partout) ;
    // « B2B hors UE », « Entité publique » et « Association » même avec une ligne AE sans numéro de TVA. Depuis RI-1/K (lot
    // FE-2d-3c, réponse de Nelson du 14-12-2026, « Oui, toute ligne K »), une ligne K sans numéro de TVA leur donne
    // RI-1, seul. Écarte un signal pour un type hors champ, le texte « B2B France » donné à un autre type, RI-1 étendu à une ligne AE
    // d'un client hors de l'Union.
    test('critère 6 : aucun signal pour les autres types de client (« B2B UE » sans ligne K ni AE, « B2B hors UE », « Entité publique », « Association », particulier), même avec des données manquantes ; une ligne K sans numéro de TVA porte RI-1 (RI-1/K)', async () => {
      await regler(SOCIETE_BANC);
      const casK = await o.creerCas('K');
      const casAE = await o.creerCas('AE');
      const attendus = {};
      for (const [type, options] of [['B2B_UE', { codePays: 'DE' }], ['B2B_HORS_UE', { codePays: 'CH' }], ['ENTITE_PUBLIQUE', { siren: true }], ['ASSOCIATION', {}], ['PARTICULIER', {}]]) {
        const client = await clientDe(type, { ...options, libelle: `${type} critère 6` });
        attendus[(await brouillon(client)).id] = null;
      }
      for (const [type, options] of [['B2B_HORS_UE', { codePays: 'CH' }], ['ENTITE_PUBLIQUE', { siren: true }], ['ASSOCIATION', {}]]) {
        for (const cas of [casK, casAE]) {
          const client = await clientDe(type, { ...options, libelle: `${type} ligne ${cas.tvaCategorie}` });
          attendus[(await brouillon(client, [L(), L({ tauxTva: 0, casTvaZeroId: cas.id })])).id] = cas.tvaCategorie === 'K' ? RI1 : null;
        }
      }
      for (const code of ADMINISTRATION) assert.deepEqual(await signaux(Object.keys(attendus), code), attendus, `lus par ${code}`);
    });

    // R-B et section 7, « Textes » : « RI-1 : « Mention obligatoire manquante : numéro de TVA intracommunautaire du client (BT-48)
    // [...] » », pour un client « B2B UE » avec une ligne K ou AE sans BT-48 ; le numéro renseigné sur la fiche, le signal
    // disparaît. Lectures écartées : RI-1 pour une ligne S ; le texte « B2B France » (qui nommerait aussi la société) ; un signal
    // figé ; RI-1 restant une fois le numéro saisi.
    test('RI-1 : un brouillon « B2B UE » avec une ligne K ou AE sans numéro de TVA du client porte la mention ; le numéro saisi sur la fiche, elle disparaît', async () => {
      await regler(SOCIETE_BANC);
      const casK = await o.creerCas('K');
      const casAE = await o.creerCas('AE');
      const client = await clientDe('B2B_UE', { codePays: 'DE', libelle: 'RI-1' });
      const k = await brouillon(client, [L(), L({ tauxTva: 0, casTvaZeroId: casK.id })]);
      const ae = await brouillon(client, [L({ tauxTva: 0, casTvaZeroId: casAE.id })]);
      const s = await brouillon(client);
      for (const code of ADMINISTRATION) assert.deepEqual(await signaux([k.id, ae.id, s.id], code), { [k.id]: RI1, [ae.id]: RI1, [s.id]: null }, `lus par ${code}`);
      await modifierClient(client, { tvaIntra: 'DE123456789' });
      assert.deepEqual(await signaux([k.id, ae.id, s.id]), { [k.id]: null, [ae.id]: null, [s.id]: null }, 'numéro de TVA saisi');
    });

    // R-B et section 7, « Textes » : « particulier : « Catégorie de TVA incohérente : [...] » » pour une ligne K ou AE (pour une ligne K,
    // depuis RI-1/K, le texte qui dit le refus, INCOHERENCE_K) ; aucun signal pour une ligne S, ni à 0 % d'une autre catégorie. Écarte RI-1 donné à un particulier (Iris lui refuse tout numéro de TVA),
    // une incohérence pour une exonération.
    test('particulier : une ligne K ou AE porte le signal d’incohérence ; aucun signal pour une ligne S ou exonérée', async () => {
      await regler(SOCIETE_BANC);
      const attendus = {};
      for (const [categorie, texte] of [['K', INCOHERENCE_K], ['AE', INCOHERENCE], ['E', null]]) {
        const cas = await o.creerCas(categorie);
        const client = await clientDe('PARTICULIER', { libelle: `particulier ${categorie}` });
        attendus[(await brouillon(client, [L(), L({ tauxTva: 0, casTvaZeroId: cas.id })])).id] = texte;
      }
      attendus[(await brouillon(await clientDe('PARTICULIER', { libelle: 'particulier S' }))).id] = null;
      for (const code of ADMINISTRATION) assert.deepEqual(await signaux(Object.keys(attendus), code), attendus, `lus par ${code}`);
    });

    // R-B et R-C : brouillon « B2B France » (SIREN, sans TVA) avec une ligne K : BT-48 (marqué « (l’émission sera refusée) » depuis
    // RI-1/K), BT-72 ou BG-14 et BT-80 ; une ligne AE
    // ne demande pas BT-48 au client qui a son SIREN. Date de la prestation posée : BT-72 sort ; TVA saisie : BT-48 sort ; BT-80
    // reste (brouillon hors affaire, sans lieu). Écarte BT-48 exigé pour une ligne AE d'un « B2B France », BT-72 ou BT-80 non
    // exigés d'une ligne K, une date de la prestation non relue.
    test('R-B et R-C : brouillon « B2B France » avec une ligne K, BT-48, BT-72 ou BG-14 et BT-80 nommés ; avec une ligne AE, pas de BT-48 ; date et numéro de TVA saisis, ils sortent', async () => {
      await regler(SOCIETE_COMPLETE);
      const casK = await o.creerCas('K');
      const casAE = await o.creerCas('AE');
      const client = await clientDe('B2B_FRANCE', { siren: true, bt49: true, libelle: 'K et AE' });
      const k = await brouillon(client, [L({ unite: uniteHeure }), L({ tauxTva: 0, casTvaZeroId: casK.id, unite: uniteForfait })]);
      const ae = await brouillon(client, [L({ unite: uniteHeure }), L({ tauxTva: 0, casTvaZeroId: casAE.id, unite: uniteForfait })]);
      assert.deepEqual(await signaux([k.id, ae.id]), {
        [k.id]: signalFe([d('BT-48', true), d('BT-72 ou BG-14'), d('BT-80')], [QUI.CLIENT, QUI.BROUILLON, QUI.AFFAIRE]),
        [ae.id]: null,
      });
      await b.ok(b.modifierBrouillon(k.id, { datePrestation: fr(b.jour) }));
      assert.equal(await signal(k.id), signalFe([d('BT-48', true), d('BT-80')], [QUI.CLIENT, QUI.AFFAIRE]), 'date de la prestation posée');
      await modifierClient(client, { tvaIntra: `FR12${client.siren}` });
      assert.equal(await signal(k.id), signalFe([d('BT-80')], [QUI.AFFAIRE]), 'numéro de TVA saisi');
      // BG-15 (section 3, point 1 : « lieu structuré (BT-75, BT-77, BT-78, BT-80) ») : le lieu que l'émission copierait
      // (decisionLieu, FE-2c-1) est celui du site de l'intervention, distinct du site de facturation ; la même ligne K sur une
      // intervention à Berlin n'a plus de manque, la date de la prestation posée. Écarte un BT-80 qui ne lirait pas le pays du
      // site de l'affaire.
      const siteDe = await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: 'TEST Travaux DE FE-2d-3a', adresse: '7 Lieferstraße', codePostal: '10115', ville: 'Berlin', codePays: 'DE' }), 201);
      const intervention = await b.ok(b.appeler('post', '/interventions', { clientId: client.id, titre: `TEST FE-2d-3a intervention ${b.suffixe()}`, siteId: siteDe.id }), 201);
      const surSite = await b.ok(b.appeler('post', '/factures', {
        clientId: client.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'INTERVENTION', interventionId: intervention.id,
        lignes: [L({ unite: uniteHeure }), L({ tauxTva: 0, casTvaZeroId: casK.id, unite: uniteForfait })],
      }), 201);
      await b.ok(b.modifierBrouillon(surSite.id, { datePrestation: fr(b.jour) }));
      assert.deepEqual(await signaux([k.id, surSite.id]), { [k.id]: signalFe([d('BT-80')], [QUI.AFFAIRE]), [surSite.id]: null }, 'lieu du site de l’intervention');
    });

    // Report de FE-2b-1 et R-D : sur un brouillon, une ligne à 0 % sans cas a une catégorie nulle (manque BT-151, marqué : refus
    // de FE-2d-1) et la ventilation n'est pas copiable ; depuis FE-2d-3b (N2 du contrôle de cohérence de #894, #895), cette cause
    // est listée une fois, par BT-151, sans BG-23. Les données de ligne sont groupées (« lignes 2 et 4 »). Le cas posé sur la
    // ligne (PATCH), BT-151 sort. Écarte une catégorie inventée pour la ligne sans cas, une ventilation dérivée, un manque par
    // ligne, un rang compté depuis 0, la même cause listée deux fois (BG-23 et BT-151).
    test('lignes : « code d’unité des lignes 2 et 4 », catégorie de la ligne 3 à 0 % sans cas marquée « (l’émission sera refusée) », sans BG-23 en double ; le cas posé, elle sort', async () => {
      await regler(SOCIETE_COMPLETE);
      const casE = await o.creerCas('E');
      const client = await clientDe('B2B_FRANCE', { siren: true, bt49: true, libelle: 'lignes groupées' });
      const piece = await brouillon(client, [L({ unite: uniteHeure }), L(), L({ tauxTva: 0, unite: uniteForfait }), L({ unite: 'unité inconnue FE-2d-3a' })]);
      assert.equal(await signal(piece.id), signalFe([unite('des lignes 2 et 4'), categorieDe('de la ligne 3')], [QUI.UNITES, QUI.BROUILLON]));
      const lignes = await lignesDe(piece.id);
      await b.ok(o.patch(piece.id, lignes[2].id, { casTvaZeroId: casE.id }));
      assert.equal(await signal(piece.id), signalFe([unite('des lignes 2 et 4')], [QUI.UNITES]), 'cas posé sur la ligne 3');
    });

    // EX-15 et section 7, « Statuts de manque » : « NON_RENSEIGNE (ou option nulle) est un manque si la catégorie vaut S, M ou est
    // inconnue ; jamais BT-8 pour B ». L'option est lue dans les réglages de la société à chaque lecture (préfiguration,
    // optionDebitsEmission) : non renseignée, BT-8 est nommé sur le brouillon de prestations (S) et sur celui de natures mêlées
    // sans choix (catégorie inconnue, BT-23 aussi, marqué refusé depuis RI-2/C), jamais sur celui d'articles (B) ; « Oui » ou « Non » posé, il sort, sans
    // marque hors échéance. Écarte une option non renseignée lue « Non », une option figée à la création du brouillon, BT-8
    // exigé pour B.
    test('BT-8 : option pour les débits non renseignée dans les réglages, un manque sur un brouillon de prestations ou de catégorie inconnue, jamais de livraison de biens ; « Oui » ou « Non » posé, il sort', async () => {
      await regler(SOCIETE_COMPLETE);
      const client = await clientDe('B2B_FRANCE', { siren: true, bt49: true, libelle: 'option débits' });
      const prestations = await brouillon(client, [L({ unite: uniteHeure })]);
      const articles = await brouillon(client, [L({ nature: 'ARTICLE', unite: uniteHeure })]);
      const melees = await brouillon(client, [L({ unite: uniteHeure }), L({ nature: 'ARTICLE', unite: uniteHeure })]);
      const ids = [prestations.id, articles.id, melees.id];
      try {
        await regler({ optionDebits: null });
        assert.deepEqual(await signaux(ids), {
          [prestations.id]: signalFe([d('BT-8')], [QUI.SOCIETE]),
          [articles.id]: null,
          [melees.id]: signalFe([d('BT-23', true), d('BT-8')], [QUI.BROUILLON, QUI.SOCIETE]),
        }, 'option non renseignée');
        for (const optionDebits of [true, false]) {
          await regler({ optionDebits });
          assert.deepEqual(await signaux(ids), { [prestations.id]: null, [articles.id]: null, [melees.id]: signalFe([d('BT-23', true)], [QUI.BROUILLON]) }, `option ${optionDebits}`);
        }
      } finally {
        await regler({ optionDebits: false });
      }
    });

    // Critère 7 : « une identité de la société incomplète laisse la liste en 200 et n'ajoute aucune ligne à IdentiteEmetteur ».
    // Raison sociale et adresse vidées : les deux listes répondent 200, sans écriture (empreinte de toute la base, IdentiteEmetteur
    // compris) ; le signal les nomme, marquées ; l'émission les refuse en effet (refus existant, 409, sans écriture). Écarte une
    // préfiguration qui figerait l'identité (figerIdentiteEmetteur), une erreur levée par la lecture (copieIdentite), une marque
    // fausse.
    test('critère 7 : une identité de la société incomplète laisse la liste en 200, sans aucune écriture (aucune ligne IdentiteEmetteur) ; le signal nomme les données que l’émission refuse', async () => {
      await regler(SOCIETE_COMPLETE);
      const client = await clientDe('B2B_FRANCE', { siren: true, bt49: true, libelle: 'identité incomplète' });
      const piece = await brouillon(client, [L({ unite: uniteHeure })]);
      assert.equal(await signal(piece.id), null, 'témoin : brouillon complet');
      const identites = async () => Number((await b.sql.query('SELECT count(*)::int AS n FROM "IdentiteEmetteur"')).rows[0].n);
      try {
        await regler({ raisonSociale: '', adresse: '' });
        const avant = await identites();
        for (const code of [...ADMINISTRATION, ...ASSISTANTES]) await signaux([], code);
        assert.equal(await signal(piece.id), signalFe([d('BT-27', true), d('BT-35', true)], [QUI.SOCIETE]));
        assert.equal(await identites(), avant, 'aucune ligne IdentiteEmetteur ajoutée par la lecture');
        const refus = await b.refuse(() => b.emettre(piece.id), 409, undefined, 'émission d’une société incomplète');
        assert.match(refus.body.error, /^Identité de la société incomplète : raison sociale, adresse /);
      } finally {
        await regler(SOCIETE_COMPLETE);
      }
    });

    // Section 3, point 4, « Droits » (règle 5, choix par défaut, à confirmer) : « l'assistante technique reçoit aussi les manques
    // côté société (IBAN, notes des mentions, codes d'unité), sans valeur ». Son brouillon (périmètre du poste, AT-3) porte le même
    // texte pour les deux assistantes et pour l'administration ; celui de l'administration n'est pas dans sa liste ; aucun texte ne
    // porte une valeur (SIREN et SIRET du client, SIRET, SIREN et TVA de la société) ; les sept autres types reçoivent 403, une clé
    // d'intégration et un appel sans session 401, sans écriture. Écarte un signal réservé à l'administration, un texte qui
    // divulguerait une donnée, une liste ouverte aux clés.
    test('droits : l’assistante technique lit le même signal sur ses brouillons, côté société compris (IBAN), sans aucune valeur ; autres types 403, clé d’intégration et sans session 401, sans écriture', async () => {
      await regler({ ...SOCIETE_BANC, siren: SIREN_SOCIETE, moyenPaiementAttendu: 'VIREMENT' });
      const client = await clientDe('B2B_FRANCE', { siren: true, tva: (s) => `FR12${s}`, libelle: 'droits' });
      const deLAssistante = await brouillon(client, [L({ unite: uniteHeure })], b.par('AT'));
      const deLAdministration = await brouillon(client, [L({ unite: uniteHeure })]);
      const attendu = signalFe([d('BT-31'), d('BT-34'), d('BT-49'), d('BT-84')], [QUI.SOCIETE, QUI.CLIENT]);
      for (const code of [...ASSISTANTES, ...ADMINISTRATION]) assert.equal(await signal(deLAssistante.id, code), attendu, `lu par ${code}`);
      for (const code of ASSISTANTES) {
        const liste = await b.sansEcriture(() => b.appeler('get', '/factures', undefined, b.par(code)), 200, `liste de ${code}`);
        assert.ok(!liste.some((f) => f.id === deLAdministration.id), `${code} : brouillon de l’administration hors du périmètre du poste`);
        for (const piece of liste) {
          for (const valeur of [client.siren, `FR12${client.siren}`, '73282932000074', SIREN_SOCIETE, IBAN]) {
            assert.ok(!String(piece.signalFactureElectronique ?? '').includes(valeur), `${code} : le signal ne porte aucune valeur (${valeur})`);
          }
        }
      }
      for (const code of AUTRES_TYPES) await b.refuse(() => b.appeler('get', '/factures', undefined, b.par(code)), 403, REFUS.garde, `liste, ${code}`);
      const cle = await o.cleIntegration();
      await b.refuse(() => b.appeler('get', '/factures', undefined, b.entete(cle.apiKey)), 401, REFUS.session, 'liste, clé d’intégration');
      await b.refuse(() => b.appeler('get', '/factures?page=1&pageSize=10', undefined, b.entete(cle.apiKey)), 401, REFUS.session, 'liste paginée, clé d’intégration');
      await b.refuse(() => b.appeler('get', '/factures', undefined, null), 401, REFUS.authentification, 'liste, sans session');
    });

    // Cadrage, § 3, point 3 : « aucune écriture, aucun verrou, aucune erreur levée ». La ligne de la société est tenue FOR UPDATE,
    // comme par PUT /api/company (verrouillerReglage) ; la liste complète et la liste paginée répondent sans attendre, signal
    // compris, et aucune de leurs requêtes n'entre dans l'arbre de blocage de la transaction qui tient la ligne. Écarte une
    // préfiguration qui verrouillerait la société (verrouillerSocietePartage, que l'émission seule prend), dont la lecture
    // attendrait la fin de tout changement des réglages.
    test('aucun verrou : la liste et son signal se lisent pendant qu’un changement des réglages de la société tient sa ligne', async () => {
      await regler(SOCIETE_COMPLETE);
      const client = await clientDe('B2B_FRANCE', { siren: true, libelle: 'verrou' });
      const piece = await brouillon(client, [L({ unite: uniteHeure })]);
      const attendu = signalFe([d('BT-49')], [QUI.CLIENT]);
      const verrou = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT 1 FROM "CompanySettings" WHERE "id" = 'singleton' FOR UPDATE`, { contexte: 'ligne de la société' });
      try {
        for (const chemin of ['/factures', '/factures?page=1&pageSize=100']) {
          let fini = false;
          const lecture = Promise.resolve(b.appeler('get', chemin, undefined, b.par('SA'))).finally(() => { fini = true; });
          const bloquee = await attendreArbre(b.sql, verrou.pid, { fini: () => fini, requete: 'CompanySettings' });
          if (bloquee) verrou.liberer();
          assert.equal(bloquee, false, `${chemin} : la lecture attend la ligne de la société`);
          const res = await lecture;
          assert.equal(res.status, 200, `${chemin} : ${res.status}`);
          const pieces = Array.isArray(res.body) ? res.body : res.body.items;
          assert.equal(pieces.find((f) => f.id === piece.id)?.signalFactureElectronique, attendu, `${chemin} : signal lu sous le verrou`);
        }
      } finally {
        verrou.liberer();
        await verrou.fin;
      }
    });

    // --- Modèle d'une pièce émise, lu de ses copies figées (lireModeleCanonique) ---
    // Pièce relue en SQL brut (montants et dates en texte : aucun flottant, aucun fuseau), indépendamment du client Prisma.
    const pieceEnBase = async (id) => (await b.sql.query(`SELECT "type", "numero", "dateEmission"::date::text AS "dateEmission", "dateEcheance"::date::text AS "dateEcheance",
      "referenceAchat", "categorieOperation", "optionDebitsEmission", "datePrestation"::text, "totalHt"::text, "totalTva"::text, "totalTtc"::text, "identiteEmetteurId", "mentionsLegalesVersionId",
      "clientRaisonSociale", "clientSiren", "clientSiret", "clientTvaIntra", "clientAdresseFacturationElectronique", "clientSiteAdresse", "clientSiteComplementAdresse", "clientSiteCodePostal",
      "clientSiteVille", "clientSiteCodePays", "paiementMoyenAttendu", "paiementIban", "paiementBic", "factureOrigineId" FROM "Facture" WHERE "id" = $1`, [id])).rows[0];
    const lignesEnBase = async (id) => (await b.sql.query(`SELECT "ordre", "designation", "quantite"::text, "prixUnitaireHt"::text, "totalHt"::text, "tauxTva"::text, "uniteCode",
      "tvaCategorie", "tvaMotifCode", "tvaMotifTexte" FROM "FactureLigne" WHERE "factureId" = $1 ORDER BY "ordre"`, [id])).rows;
    const ventilationEnBase = async (id) => (await b.sql.query('SELECT "tauxTva"::text, "totalHt"::text, "totalTva"::text FROM "FactureVentilationTva" WHERE "factureId" = $1 ORDER BY "tauxTva" DESC', [id])).rows;
    const identiteEnBase = async (id) => (await b.sql.query('SELECT "raisonSociale", "nomCommercial", "siret", "siren", "tvaIntra", "adresseReceptionStatuts", "adresse", "codePostal", "ville", "codePays" FROM "IdentiteEmetteur" WHERE "id" = $1', [id])).rows[0];
    const mentionsEnBase = async (id) => (await b.sql.query('SELECT "penalites", "escompte", "indemniteForfaitaire" FROM "MentionsLegalesVersion" WHERE "id" = $1', [id])).rows[0];
    // Montant du modèle (nombre) comparé au texte de la base, en centimes exacts (BigInt) : aucun écart d'un centime admis.
    const auCentime = (valeur, texte, quoi) => assert.equal(centimes(valeur), centimes(texte), `${quoi} : ${valeur} au lieu de ${texte}`);
    // Données du modèle tirées de la base, sans montant : chaque copie de la pièce à sa place.
    const verifierCopies = async (modele, id) => {
      const f = await pieceEnBase(id);
      const ident = await identiteEnBase(f.identiteEmetteurId);
      const mentions = await mentionsEnBase(f.mentionsLegalesVersionId);
      assert.equal(modele.numero, f.numero);
      assert.equal(modele.dateEmission, f.dateEmission);
      assert.equal(modele.dateEcheance, f.dateEcheance);
      assert.equal(modele.referenceAchat, f.referenceAchat);
      assert.equal(modele.cadre, `${f.categorieOperation}1`);
      assert.equal(modele.devise, 'EUR');
      assert.deepEqual(modele.notes, [{ code: 'PMT', texte: mentions.indemniteForfaitaire }, { code: 'PMD', texte: mentions.penalites }, { code: 'AAB', texte: mentions.escompte }]);
      assert.deepEqual(modele.vendeur, {
        raisonSociale: ident.raisonSociale, nomCommercial: ident.nomCommercial, siret: ident.siret, siren: ident.siren, tvaIntra: ident.tvaIntra, adresseElectronique: ident.adresseReceptionStatuts,
        adresse: { ligne1: ident.adresse, ligne2: null, ville: ident.ville, codePostal: ident.codePostal, codePays: ident.codePays },
      });
      assert.deepEqual(modele.acheteur, {
        raisonSociale: f.clientRaisonSociale, siret: f.clientSiret, siren: f.clientSiren, tvaIntra: f.clientTvaIntra, adresseElectronique: f.clientAdresseFacturationElectronique,
        adresse: { ligne1: f.clientSiteAdresse, ligne2: f.clientSiteComplementAdresse, ville: f.clientSiteVille, codePostal: f.clientSiteCodePostal, codePays: f.clientSiteCodePays },
      });
      assert.deepEqual(modele.paiement, f.paiementMoyenAttendu ? { moyen: f.paiementMoyenAttendu, iban: f.paiementIban, bic: f.paiementBic } : null);
      return f;
    };
    // Montants du modèle face à ceux de la pièce figée : totaux (BG-22), ventilation (BG-23), lignes (BG-25).
    const verifierMontants = async (modele, id) => {
      const f = await pieceEnBase(id);
      auCentime(modele.totaux.sommeLignes, f.totalHt, 'BT-106');
      auCentime(modele.totaux.totalHt, f.totalHt, 'BT-109');
      auCentime(modele.totaux.totalTva, f.totalTva, 'BT-110');
      auCentime(modele.totaux.totalTtc, f.totalTtc, 'BT-112');
      auCentime(modele.totaux.netAPayer, f.totalTtc, 'BT-115');
      const ventilation = await ventilationEnBase(id);
      assert.equal(modele.ventilation.length, ventilation.length, 'une entrée par taux');
      ventilation.forEach((v, i) => {
        auCentime(modele.ventilation[i].base, v.totalHt, `BT-116 du taux ${v.tauxTva}`);
        auCentime(modele.ventilation[i].montant, v.totalTva, `BT-117 du taux ${v.tauxTva}`);
      });
      const lignes = await lignesEnBase(id);
      assert.equal(modele.lignes.length, lignes.length);
      lignes.forEach((l, i) => {
        const m = modele.lignes[i];
        assert.equal(m.rang, l.ordre + 1);
        assert.equal(m.designation, l.designation);
        assert.equal(m.quantite, Number(l.quantite), `BT-129 de la ligne ${i + 1}`);
        auCentime(m.montantNet, l.totalHt, `BT-131 de la ligne ${i + 1}`);
        auCentime(m.prixNet, l.prixUnitaireHt, `BT-146 de la ligne ${i + 1}`);
        assert.equal(m.codeUnite, l.uniteCode, `BT-130 de la ligne ${i + 1}`);
        assert.equal(m.categorie, Number(l.tauxTva) > 0 ? 'S' : l.tvaCategorie, `BT-151 de la ligne ${i + 1}`);
        assert.equal(m.taux, Number(l.tauxTva), `BT-152 de la ligne ${i + 1}`);
      });
      return { f, ventilation, lignes };
    };

    // Critères 1 à 4 et 8 sur une facture réellement émise, puis son avoir, lus par lireModeleCanonique (PrismaClient) :
    //  - facture d'un client « B2B France » complète (société complète, virement avec IBAN et BIC, unités et leur correspondance,
    //    cas E avec motif, référence du bon de commande, date de la prestation) : brouillon sans signal, puis modèle complet et
    //    aucune donnée manquante (critère 1) ; chaque copie à sa place ;
    //  - montants copiés au centime (critère 2) : deux lignes de 10,03 € à 20 % (TVA du taux sur la base cumulée 20,06 € :
    //    4,01 € ; la TVA ligne à ligne, 2,01 + 2,01 = 4,02 €, est écartée) et une ligne de 2,5 × 40,01 € à 0 % (cas E, motif) ;
    //    BT-106 = BT-109 = total HT, BT-115 = BT-112 = TTC, BG-23 une entrée par taux avec sa catégorie (critère 4) ;
    //  - avoir total (critère 3) : BT-3 381, BG-3 = numéro et date de la facture, notes de la version de la facture même après
    //    la publication d'une nouvelle version, catégories et motif de la ligne à 0 % copiés, montants de l'avoir au centime ;
    //  - copie figée (critère 8, et « Les sorties ne lisent que lui ») : la société, la fiche du client, le cas, la correspondance
    //    de l'unité et les mentions modifiés après coup, les deux modèles sont inchangés.
    // Lectures écartées : un modèle lu de la fiche ou des réglages du jour, des notes de la version active, un avoir en 380 sans
    // BG-3, une ventilation dérivée des lignes, un montant recalculé (TVA ligne à ligne).
    test('modèle d’une facture émise complète et de son avoir : chaque donnée copiée de la pièce figée, montants au centime, aucune donnée manquante ; inchangé après modification de la société, du client, du cas, de la correspondance et des mentions', async () => {
      await regler({ ...SOCIETE_COMPLETE, nomCommercial: 'TEST Enseigne FE-2d-3a', moyenPaiementAttendu: 'VIREMENT', iban: IBAN, bic: BIC });
      const casE = await o.creerCas('E');
      const client = await clientDe('B2B_FRANCE', { siren: true, tva: (s) => `FR12${s}`, bt49: true, libelle: 'modèle émis' });
      const piece = await brouillon(client, [
        L({ designation: 'TEST FE-2d-3a maintenance', quantite: 1, prixUnitaireHt: 10.03, unite: uniteHeure }),
        L({ designation: 'TEST FE-2d-3a déplacement', quantite: 1, prixUnitaireHt: 10.03, unite: uniteForfait }),
        L({ designation: 'TEST FE-2d-3a fourniture exonérée', quantite: 2.5, prixUnitaireHt: 40.01, tauxTva: 0, casTvaZeroId: casE.id, unite: uniteForfait }),
        // Quantité au millième (audit des montants de #894, C1) : 0,333 × 45,00 € = 14,985, arrondi à 14,99 € ; BT-146 relu au prix
        // figé (45,00 €), et non au montant net divisé par la quantité (45,02 €).
        L({ designation: 'TEST FE-2d-3a fourniture au millième', quantite: 0.333, prixUnitaireHt: 45, tauxTva: 0, casTvaZeroId: casE.id, unite: uniteForfait }),
      ]);
      await b.ok(b.modifierBrouillon(piece.id, { referenceAchat: 'BC-FE2D3A-42', datePrestation: fr(b.jour) }));
      assert.equal(await signal(piece.id), null, 'brouillon complet : aucun signal');
      assert.equal(await mc.lireModeleCanonique(b.prisma, piece.id), null, 'un brouillon n’a pas de modèle lu (préfiguration seulement)');
      await b.emise(piece.id);

      const facture = await mc.lireModeleCanonique(b.prisma, piece.id);
      const f = await verifierCopies(facture, piece.id);
      assert.deepEqual([facture.codeType, facture.cadre, facture.exigibiliteDebits, facture.factureAnterieure], ['380', 'S1', false, null]);
      assert.deepEqual(facture.livraison, { datePrestation: b.jour, periode: null, lieu: null, lieuTexte: null });
      assert.deepEqual(facture.paiement, { moyen: 'VIREMENT', iban: IBAN, bic: BIC });
      assert.equal(facture.vendeur.siren, SIREN_SOCIETE);
      // Critère 8 : l'extraction d'identiteNormalisee ne change pas la copie figée de l'identité, empreinte comprise (formule du
      // lot 6a-1 : SHA-256 des paires dans l'ordre des clés de copieIdentite de main à 81f5143, dix-sept clés). Écarte un ordre
      // des clés changé par l'extraction, qui créerait une seconde ligne IdentiteEmetteur pour une identité inchangée.
      const [identite] = (await b.sql.query('SELECT i.* FROM "IdentiteEmetteur" i JOIN "Facture" f ON f."identiteEmetteurId" = i."id" WHERE f."id" = $1', [piece.id])).rows;
      const ORDRE_COPIE = ['raisonSociale', 'nomCommercial', 'siret', 'tvaIntra', 'adresse', 'codePostal', 'ville', 'pays', 'telephone', 'email', 'siteWeb',
        'piedDocument', 'couleurPrimaire', 'logoId', 'siren', 'codePays', 'adresseReceptionStatuts'];
      const paires = ORDRE_COPIE.map((cle) => [cle, identite[cle]]);
      assert.equal(identite.empreinte, createHash('sha256').update(JSON.stringify(paires)).digest('hex'), 'empreinte de la copie d’identité');
      assert.deepEqual([identite.raisonSociale, identite.nomCommercial, identite.siren, identite.tvaIntra, identite.adresseReceptionStatuts, identite.pays, identite.codePays],
        [SOCIETE_COMPLETE.raisonSociale, 'TEST Enseigne FE-2d-3a', SIREN_SOCIETE, SOCIETE_COMPLETE.tvaIntra, SOCIETE_COMPLETE.adresseReceptionStatuts, 'France', 'FR']);
      assert.equal(facture.acheteur.adresseElectronique, client.siren);
      const { ventilation, lignes } = await verifierMontants(facture, piece.id);
      assert.equal(f.totalTva, '4.01', 'TVA du taux sur la base cumulée (4,01 €), et non ligne à ligne (4,02 €)');
      assert.deepEqual(ventilation.map((v) => v.tauxTva), ['20.00', '0.00']);
      assert.deepEqual(facture.ventilation.map((v) => [v.categorie, v.taux, v.motifCode, v.motifTexte]), [['S', 20, null, null], ['E', 0, casE.tvaMotifCode, casE.tvaMotifTexte]]);
      assert.deepEqual(facture.lignes.map((l) => [l.categorie, l.codeUnite, l.remisePrix, l.prixBrut, l.periode]), [['S', 'HUR', null, null, null], ['S', 'C62', null, null, null], ['E', 'C62', null, null, null], ['E', 'C62', null, null, null]]);
      assert.deepEqual([lignes[3].quantite, lignes[3].prixUnitaireHt, lignes[3].totalHt], ['0.333', '45.00', '14.99'], 'ligne au millième figée');
      assert.deepEqual([facture.lignes[3].prixNet, facture.lignes[3].montantNet], [45, 14.99], 'BT-146 copié, et non 14,99 / 0,333');
      assert.equal(lignes[2].tvaMotifCode, casE.tvaMotifCode);
      assert.deepEqual(mc.donneesObligatoiresManquantes(facture), [], 'critère 1 : aucune donnée manquante');

      // Avoir total, après la publication d'une nouvelle version des mentions légales.
      const nouvelles = await b.publierMentions({ nom: 'FE-2d-3a après émission' });
      const { avoir } = await b.ok(b.avoirTotal(piece.id));
      const modeleAvoir = await mc.lireModeleCanonique(b.prisma, avoir.id);
      const a = await verifierCopies(modeleAvoir, avoir.id);
      assert.equal(a.mentionsLegalesVersionId, f.mentionsLegalesVersionId, 'l’avoir porte la version des mentions de sa facture');
      assert.notEqual(a.mentionsLegalesVersionId, nouvelles.id);
      assert.deepEqual(modeleAvoir.notes, facture.notes, 'notes de la version de la facture, et non de la version active');
      assert.equal(modeleAvoir.codeType, '381');
      assert.deepEqual(modeleAvoir.factureAnterieure, { numero: f.numero, date: f.dateEmission }, 'BG-3 : BT-25 et BT-26');
      await verifierMontants(modeleAvoir, avoir.id);
      assert.deepEqual(modeleAvoir.ventilation.map((v) => [v.categorie, v.taux, v.motifCode]), [['S', 20, null], ['E', 0, casE.tvaMotifCode]]);
      assert.deepEqual(mc.donneesObligatoiresManquantes(modeleAvoir), []);

      // Copie figée : société, client, cas, correspondance et mentions modifiés après coup ; les deux modèles sont inchangés.
      try {
        await regler({ raisonSociale: 'TEST Émetteur renommé FE-2d-3a', adresseReceptionStatuts: '', iban: '', moyenPaiementAttendu: 'CHEQUE', codePays: 'BE' });
        await modifierClient(client, { raisonSociale: `TEST FE-2d-3a client renommé ${b.suffixe()}`, adresseFacturationElectronique: '', tvaIntra: '' });
        await o.modifierCas(casE, { tvaMotifTexte: 'TEST motif changé après émission', tvaMotifCode: 'VATEX-EU-F' });
        const [heure] = (await o.correspondancesEnBase()).filter((c) => c.unite === uniteHeure);
        await b.ok(o.modifierCorrespondance(heure.id, uniteHeure, 'DAY'));
        await b.publierMentions({ nom: 'FE-2d-3a seconde version' });
        assert.deepEqual(await mc.lireModeleCanonique(b.prisma, piece.id), facture, 'facture : modèle inchangé');
        assert.deepEqual(await mc.lireModeleCanonique(b.prisma, avoir.id), modeleAvoir, 'avoir : modèle inchangé');
      } finally {
        await regler(SOCIETE_COMPLETE);
        const [heure] = (await o.correspondancesEnBase()).filter((c) => c.unite === uniteHeure);
        if (heure.uniteCode !== 'HUR') await b.ok(o.modifierCorrespondance(heure.id, uniteHeure, 'HUR'));
      }
      assert.equal(await mc.lireModeleCanonique(b.prisma, '00000000-0000-4000-8000-000000000000'), null, 'pièce inconnue');
    });

    // R-A et critère 9 sur une facture d'échéance réellement émise : abonnement trimestriel à échoir remisé à 3 %, ligne de
    // 3 × 33,33 € HT par mois ; échéance du 01-01-2025 au 31-03-2025 : prix de base 299,97 €, net 290,97 € (arrondi unique de
    // 3 × 33,33 × 3 × 0,97 = 290,9709), remise 9,00 € (témoin en décimal exact, exact.abonnement). Le modèle porte BT-148 =
    // montantBaseHt, BT-147 = remiseHt, BT-146 = montantHt, copiés d'EcheanceFacturee. Lectures écartées : BT-146 = prix de
    // base (299,97 €) ; BT-148 = prix unitaire du contrat (33,33 €) ou mensuel (99,99 €) ; BT-147 = taux (3) ou remise d'un mois
    // (3,00 €) ; une remise recalculée par arrondi de la base × taux (9,00 € ici aussi : la copie est prouvée par la base). Une
    // facture d'échéance mensuelle sans remise n'a ni BT-147 ni BT-148. L'avoir de la facture remisée n'en porte pas (V-6, à
    // vérifier) : ses lignes n'ont pas d'échéance facturée.
    test('R-A : ligne d’échéance remisée émise, BT-148 = prix de base, BT-147 = remise, BT-146 = net, copiés de l’échéance facturée ; sans remise, ni BT-147 ni BT-148 ; l’avoir n’en porte pas', async () => {
      await regler(SOCIETE_COMPLETE);
      const remise = await b.creerContrat({ periodiciteFacturationMois: 3, tauxRemise: '3', lignes: [b.ligne({ quantite: '3', prixUnitaireHt: '33.33' })] });
      const pieceRemisee = await b.facturer(remise.id, '2025-01-01');
      await b.emise(pieceRemisee.id);
      const sansRemise = await b.creerContrat({ lignes: [b.ligne()] });
      const pieceSansRemise = await b.facturer(sansRemise.id, '2025-01-01');
      await b.emise(pieceSansRemise.id);

      const temoin = exact.abonnement({ quantite: '3', prix: '33.33', taux: '3', debut: '2025-01-01', fin: '2025-03-31' });
      assert.deepEqual(temoin, { ht: 29097n, base: 29997n }, 'témoin du calcul');
      const [echeance] = await b.echeancesDeFacture(pieceRemisee.id);
      assert.deepEqual([centimes(echeance.montantBaseHt), centimes(echeance.remiseHt), centimes(echeance.montantHt)], [29997n, 900n, 29097n], 'échéance figée');
      const modele = await mc.lireModeleCanonique(b.prisma, pieceRemisee.id);
      const [ligne] = modele.lignes;
      auCentime(ligne.prixBrut, echeance.montantBaseHt, 'BT-148');
      auCentime(ligne.remisePrix, echeance.remiseHt, 'BT-147');
      auCentime(ligne.prixNet, echeance.montantHt, 'BT-146');
      auCentime(ligne.montantNet, echeance.montantHt, 'BT-131');
      assert.deepEqual([ligne.quantite, ligne.periode], [1, { debut: '2025-01-01', fin: '2025-03-31' }]);
      await verifierMontants(modele, pieceRemisee.id);

      const modeleSans = await mc.lireModeleCanonique(b.prisma, pieceSansRemise.id);
      const [echeanceSans] = await b.echeancesDeFacture(pieceSansRemise.id);
      assert.equal(centimes(echeanceSans.remiseHt), 0n);
      assert.deepEqual([modeleSans.lignes[0].remisePrix, modeleSans.lignes[0].prixBrut], [null, null], 'sans remise : ni BT-147 ni BT-148');
      auCentime(modeleSans.lignes[0].prixNet, echeanceSans.montantHt, 'BT-146 sans remise');
      assert.deepEqual(modeleSans.lignes[0].periode, { debut: '2025-01-01', fin: '2025-01-31' });

      const { avoir } = await b.ok(b.avoirTotal(pieceRemisee.id));
      const modeleAvoir = await mc.lireModeleCanonique(b.prisma, avoir.id);
      assert.deepEqual(modeleAvoir.lignes.map((l) => [l.remisePrix, l.prixBrut, l.periode]), [[null, null, null]], 'avoir : aucune échéance facturée sur ses lignes');
      auCentime(modeleAvoir.lignes[0].prixNet, echeance.montantHt, 'BT-146 de l’avoir');
      await verifierMontants(modeleAvoir, avoir.id);
    });
  });
}
