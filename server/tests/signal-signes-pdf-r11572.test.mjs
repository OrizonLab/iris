// Lot R-1157-2 : signal, sur le brouillon, des signes que le PDF ordinaire de la facture imprime « ? » (issue #1146 ; cadrage v1,
// commentaire 8277374293, et v2 en vigueur, commentaire 8277580210, après le contrôle de cohérence : C1 à C5, T1).
//
// Décisions appliquées :
//  - réponse de Nelson du 01-01-2027 (08:25:37 UTC) à la carte R-1157-2, « Signaler sur le brouillon », dont l'option dit : « Le
//    brouillon de toute facture signale ces signes et propose le remplacement (m², Ø), sans bloquer l'émission » ;
//  - avis de l'expert-comptable sur FE-3b (#1149, § 2.5) : remplacements ⌀ et ∅ en Ø, ℃ en °C, ㎡ en m², ㎥ en m³ (les seuls) ;
//  - alignement sur FE-3c-3 (C3 du cadrage v2, choix par défaut, à confirmer) : brouillon « B2B France », contrôle activé, seul le
//    signe que relèverait le refus de FE-3c-3 est marqué « (l’émission sera refusée) » ; lecture retenue par Claude Code
//    (01-01-2027) : le champ « mentions » et les CGV ne sont jamais marqués, les pénalités, l'escompte et l'indemnité (notes PMD,
//    AAB et PMT du modèle canonique) le sont ;
//  - complément de Claude Code du 01-01-2027, après le compte rendu des tests (remarque 1 : un refus de FE-3c-3 sans
//    avertissement) : pour ce même brouillon, un signe que relèverait le refus de FE-3c-3 mais que le PDF ordinaire n'imprime pas
//    (motif BT-120, lieu BG-15 d'une prestation de services) est nommé dans une seconde phrase, « Le Factur-X n’imprimerait pas ce
//    signe : … (l’émission sera refusée). », suivie de la même phrase finale ; hors de ce cas, rien ne change.
//
// Critères du cadrage (v1, « Critères observables », et v2, « Critères ajoutés »), chacun éprouvé ici :
//  1. « 12 ㎡ » en désignation ou en unité : signal qui propose « m² » ; « Ω » nommé « à retirer ou à écrire en toutes lettres » ;
//  2. pied de facture portant « ⌀ » : tous les brouillons signalés, lieu « société » ;
//  3. aucun signal pour é, €, œ, « », ’, µ, ni pour ≤ (équivalent de même sens) ;
//  4. émission d'un brouillon signalé admise, contrôle désactivé ; le PDF émis imprime « ? » exactement aux signes annoncés, et
//     nulle part ailleurs (T1) ;
//  5. « B2B France », contrôle activé : signe que refuse FE-3c-3 marqué ; « ⌀ » du pied non marqué, et le brouillon s'émet ;
//  6. pièce émise : jamais de `signalSignesPdf` ;
//  7. client renommé après la création du brouillon : signal inchangé (raison sociale de la copie, C1) ;
//  8. signe du motif d'exonération (BT-120), ou du site d'une opération de services (catégorie S) : aucun signal du PDF
//     ordinaire ; pour un brouillon « B2B France », contrôle activé, la seconde phrase du complément, et l'émission refusée comme
//     annoncé.
// Et, des textes examinés (C1, C2) : mention d'un cas de TVA à 0 %, mention de régularisation (paramètres), mention de
// l'engagement restant, adresse de livraison dans les seuls cas où elle s'imprime ; liste complète et liste paginée ; droits.
//
// Textes attendus : ceux du cadrage v2 (« Signal »), écrits ici en clair, apostrophe typographique. La forme des entrées (ordre
// d'impression, trois lieux puis « , … », dix signes puis « ; … », singulier) est celle du refus de FE-3c-3 (N5 du cadrage).
//
// Fichier propre au lot, sur sa base jetable copiée du modèle migré (banc d'aides/facture-echeance.mjs, faux validateur
// « valide » compté par `b.validateur`) ; sans TEST_DATABASE_URL, la partie HTTP s'annonce ignorée : un SKIP n'est pas une
// réussite. Les fonctions pures de src/domaines/factures/signalSignesPdf.ts sont appelées depuis le serveur compilé, sans base.
import assert from 'node:assert/strict';
import test, { afterEach, before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, MENTION_REGULARISATION_DEFAUT, REFUS, banc, fr, texteDuPdf } from './aides/facture-echeance.mjs';
import { outilsFe2b } from './aides/lignes-tva-zero.mjs';

const TITRE_PUR = 'Lot R-1157-2 : signes que le PDF ordinaire imprime « ? », fonctions du serveur compilé (textes examinés, lieux, texte du signal, marque du refus de FE-3c-3)';
const TITRE = 'Lot R-1157-2 : signal `signalSignesPdf` des brouillons de GET /api/factures (liste complète et paginée, émission non bloquée, PDF émis, droits)';

// ---------------------------------------------------------------------------------------------------------------------------
// Textes attendus (cadrage v2, « Signal »)
// ---------------------------------------------------------------------------------------------------------------------------
const PREFIXE = 'Le PDF de la facture imprimera « ? » à la place de ';
// Depuis le lot V1 de #352 (cadrage v2, « Textes »), la suite renvoie à l'abandon du brouillon, sans promettre qu'une désignation
// reprise d'un devis signé se corrige (état d'avant : « … copiées à sa création, ne se corrigent pas. »). Le refus de FE-3c-3, à
// l'émission manuelle d'un brouillon, reçoit la même suite.
const SUITE = 'Corrigez le texte là où il se saisit ; sur un brouillon, la désignation d’une ligne, la raison sociale du client et la mention de l’engagement restant, copiées à sa création, ne se corrigent pas : abandonnez le brouillon, puis recréez la facture ; une désignation reprise d’un devis signé (facture au temps passé) reviendrait telle quelle.';
// Seconde phrase (complément du 01-01-2027) : signes que relèverait le refus de FE-3c-3 sans que le PDF ordinaire les imprime.
const PREFIXE_FX = 'Le Factur-X n’imprimerait pas ';
const phrase = (prefixe, entrees, suite = false) => `${prefixe}${entrees.length > 1 ? 'ces signes' : 'ce signe'} : ${entrees.join(' ; ')}${suite ? ' ; …' : ''}.`;
const SIGNAL = {
  un: (entree) => `${PREFIXE}ce signe : ${entree}. ${SUITE}`,
  plusieurs: (entrees, suite = false) => `${PREFIXE}ces signes : ${entrees.join(' ; ')}${suite ? ' ; …' : ''}. ${SUITE}`,
  // Seconde phrase seule, ou après la première (`pdf` : entrées de la première phrase, ou null).
  factorX: (entrees, pdf = null) => `${pdf ? `${phrase(PREFIXE, pdf)} ` : ''}${phrase(PREFIXE_FX, entrees)} ${SUITE}`,
};
const VERS = (remplacement) => `à remplacer par « ${remplacement} »`;
const RETIRER = 'à retirer ou à écrire en toutes lettres';
const MARQUE = ' (l’émission sera refusée)';
const entree = (signe, lieux, consigne, marque = '') => `« ${signe} » (${lieux}), ${consigne}${marque}`;
const invisible = (points, lieux) => `${points} (caractère invisible, ${lieux}), à retirer`;
// Refus de FE-3c-3 (signesFacturX.ts, refusSignes), pour le contre-essai « signe marqué = signe refusé ».
const REFUS_FE3C3 = (entreeRefus) => `Contrôle de la facture électronique : émission refusée, le Factur-X n’imprimerait pas ce signe : ${entreeRefus}. Corrigez le texte là où il se saisit, puis émettez de nouveau ; sur un brouillon, la désignation d’une ligne et la raison sociale du client, copiées à sa création, ne se corrigent pas : abandonnez le brouillon, puis recréez la facture ; une désignation reprise d’un devis signé (facture au temps passé) reviendrait telle quelle.`;

// ===========================================================================================================================
// Sans base : fonctions de signalSignesPdf.js (serveur compilé)
// ===========================================================================================================================
const SOCIETE_LUE = {
  raisonSociale: 'TEST Société R-1157-2', nomCommercial: 'TEST Enseigne R-1157-2', siret: '73282932000074', tvaIntra: 'FR44732829320',
  adresse: '1 place des Signes', codePostal: '14000', ville: 'Caen', codePays: 'FR', telephone: '02 31 00 00 00', email: 'contact@iris.test',
  siteWeb: 'https://iris.test', piedFacture: 'TEST Pied de facture R-1157-2', couleurPrimaire: null, logoDocumentId: null, siren: '732829320',
  adresseReceptionStatuts: '732829320_STATUTS',
};
const ACHETEUR = {
  raisonSociale: 'TEST Client R-1157-2', typeClient: 'B2B_FRANCE', siren: '845845845', siret: null, tvaIntra: null, adresseFacturationElectronique: '845845845',
  adresse: '3 rue des Échéances', complementAdresse: 'Bâtiment B', codePostal: '75011', ville: 'Paris', codePays: 'FR',
};
const LIEU_VIDE = { adresse: null, complementAdresse: null, codePostal: null, ville: null, codePays: null, texte: null };
const LIEU_SITE = { adresse: '8 allée des Travaux', complementAdresse: 'Porte 2', codePostal: '50000', ville: 'Saint-Lô', codePays: 'FR', texte: null };
// Mentions de la version active : les cinq textes (le modèle canonique n'en porte que trois, en notes PMT, PMD, AAB).
const MENTIONS_PDF = { mentions: 'TEST Mentions R-1157-2', cgv: 'TEST CGV R-1157-2', penalites: 'TEST Pénalités R-1157-2', escompte: 'TEST Escompte R-1157-2', indemniteForfaitaire: 'TEST Indemnité R-1157-2' };
const mentionsModele = (m) => (m ? { penalites: m.penalites, escompte: m.escompte, indemniteForfaitaire: m.indemniteForfaitaire } : null);

describe(TITRE_PUR, () => {
  let s; let mc; let id;
  before(async () => {
    s = await import('../dist/src/domaines/factures/signalSignesPdf.js');
    mc = await import('../dist/src/domaines/factures/modeleCanonique.js');
    id = await import('../dist/src/domaines/documents/identite.js');
  });

  // Une ligne décrite une fois, lue par le modèle canonique (source) et par le PDF (LignePdf), comme en base.
  const ligne = (ordre, extra = {}) => ({
    ordre, designation: `TEST Maintenance R-1157-2 ${ordre + 1}`, unite: null, tauxTva: 20, tvaMention: null, tvaCategorie: null, tvaMotifCode: null,
    tvaMotifTexte: null, regularisee: false, uniteCode: 'HUR', ...extra,
  });
  // Entrée de signalSignesPdf / textesPdfOrdinaire : source (forme SourcePiece de modeleCanonique.ts), modèle préfiguré, société
  // normalisée (identiteNormalisee), lignes du PDF, mention de l'engagement restant, mentions, mention de régularisation, réglage.
  const piece = ({ societe = {}, acheteur = {}, lignes = [ligne(0)], mentions = MENTIONS_PDF, controleActive = false, mentionEngagementRestant = null,
    mentionRegularisation = null, ...extra } = {}) => {
    const lue = { ...SOCIETE_LUE, ...societe };
    const normalisee = id.identiteNormalisee(lue);
    const total = lignes.reduce((t, l) => t + (l.tauxTva === 0 ? 0 : 100), 0);
    const source = {
      type: 'FACTURE', numero: null, origine: 'HORS_AFFAIRE', dateEmission: '2027-01-01', dateEcheance: '2027-01-31', referenceAchat: null,
      categorieOperation: 'S', optionDebits: 'NON', datePrestation: null, periodeDebut: null, periodeFin: null,
      totalHt: lignes.length * 100, totalTva: total * 0.2, totalTtc: lignes.length * 100 + total * 0.2,
      vendeur: {
        raisonSociale: normalisee.raisonSociale, nomCommercial: normalisee.nomCommercial, siret: normalisee.siret, siren: normalisee.siren, tvaIntra: normalisee.tvaIntra,
        adresseReceptionStatuts: normalisee.adresseReceptionStatuts, adresse: normalisee.adresse, complementAdresse: null, codePostal: normalisee.codePostal,
        ville: normalisee.ville, codePays: normalisee.codePays,
      },
      acheteur: { ...ACHETEUR, ...acheteur }, lieu: { ...LIEU_VIDE }, paiement: { moyen: null, iban: null, bic: null }, mentions: mentionsModele(mentions),
      factureOrigine: null,
      ventilation: [...new Set(lignes.map((l) => l.tauxTva))].map((taux) => ({ tauxTva: taux, totalHt: 100 * lignes.filter((l) => l.tauxTva === taux).length, totalTva: taux === 0 ? 0 : 20 * lignes.filter((l) => l.tauxTva === taux).length })),
      lignes: lignes.map((l) => ({
        ordre: l.ordre, designation: l.designation, quantite: 1, prixUnitaireHt: 100, totalHt: 100, tauxTva: l.tauxTva, uniteCode: l.uniteCode,
        tvaCategorie: l.tvaCategorie, tvaMotifCode: l.tvaMotifCode, tvaMotifTexte: l.tvaMotifTexte, echeance: null,
      })),
      ...extra,
    };
    return {
      source, modele: mc.modeleCanonique(source, { brouillon: true }), societe: normalisee,
      lignes: lignes.map((l) => ({ ordre: l.ordre, designation: l.designation, unite: l.unite, tauxTva: l.tauxTva, tvaMention: l.tvaMention, regularisee: l.regularisee })),
      mentionEngagementRestant, mentions, mentionRegularisation, controleActive,
    };
  };
  const lieux = (textes, lieu) => textes.filter((t) => t.lieu === lieu).map((t) => t.texte);

  // Cadrage v2, « Textes examinés » (C1, C2) : ceux qu'impriment rendreDocumentFacturePdf et ouvrirDocumentPdf, avec leurs
  // conditions, dans l'ordre de l'impression, chacun avec son lieu dit comme à l'écran. Pièce « B2B France » de biens (B) livrés
  // ailleurs qu'au site de facturation. Lectures écartées : un champ imprimé non examiné (nom commercial, téléphone, e-mail, site
  // web, complément d'adresse du client, CGV, indemnité, pied…) ; un texte non imprimé examiné (SIRET, numéro de TVA, pays,
  // motif BT-120, adresse électronique BT-49, IBAN) ; la mention du cas d'une ligne qui n'est pas à 0 % ; la mention de
  // régularisation sans ligne régularisée ; une ligne comptée depuis 0 ; un lieu générique (« pièce »).
  test('textesPdfOrdinaire : chaque texte imprimé, dans l’ordre de l’impression, avec son lieu (société, client, ligne n, cas de TVA à 0 % (ligne n), mention de régularisation (paramètres), référence du bon de commande, mention de l’engagement restant, adresse de livraison, mentions légales et CGV, pied de la société)', () => {
    const e = piece({
      referenceAchat: 'BC-42', categorieOperation: 'B', lieu: { ...LIEU_SITE },
      lignes: [
        ligne(0, { unite: 'h' }),
        ligne(1, { tauxTva: 0, tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D', tvaMotifTexte: 'TEST Motif BT-120', tvaMention: 'TEST Mention du cas' }),
        ligne(2, { tvaMention: 'TEST Mention d’un cas à 20 %', regularisee: true }),
      ],
      mentionEngagementRestant: 'TEST Engagement restant du contrat', mentionRegularisation: 'TEST Régularisation de fin d’année {prix annuel}',
    });
    assert.deepEqual(s.textesPdfOrdinaire(e), [
      ...['TEST Société R-1157-2', 'TEST Enseigne R-1157-2', '1 place des Signes', '14000', 'Caen', '02 31 00 00 00', 'contact@iris.test', 'https://iris.test'].map((texte) => ({ texte, lieu: 'société' })),
      ...['TEST Client R-1157-2', '3 rue des Échéances', 'Bâtiment B', '75011', 'Paris'].map((texte) => ({ texte, lieu: 'client' })),
      { texte: 'TEST Maintenance R-1157-2 1', lieu: 'ligne 1' }, { texte: 'h', lieu: 'ligne 1' },
      { texte: 'TEST Maintenance R-1157-2 2', lieu: 'ligne 2' }, { texte: 'TEST Mention du cas', lieu: 'cas de TVA à 0 % (ligne 2)' },
      { texte: 'TEST Maintenance R-1157-2 3', lieu: 'ligne 3' }, { texte: 'TEST Régularisation de fin d’année {prix annuel}', lieu: 'mention de régularisation (paramètres)' },
      { texte: 'BC-42', lieu: 'référence du bon de commande' },
      { texte: 'TEST Engagement restant du contrat', lieu: 'mention de l’engagement restant' },
      { texte: 'Adresse de livraison : 8 allée des Travaux, Porte 2, 50000 Saint-Lô', lieu: 'adresse de livraison' },
      ...['TEST Mentions R-1157-2', 'TEST CGV R-1157-2', 'TEST Pénalités R-1157-2', 'TEST Escompte R-1157-2', 'Indemnité forfaitaire pour frais de recouvrement : TEST Indemnité R-1157-2'].map((texte) => ({ texte, lieu: 'mentions légales et CGV' })),
      { texte: 'TEST Pied de facture R-1157-2', lieu: 'société' },
    ]);
    // Nom commercial égal à la raison sociale (le PDF ne l'imprime pas deux fois) ; sans mentions publiées, rien de leur bloc.
    const sansEnseigne = s.textesPdfOrdinaire(piece({ societe: { nomCommercial: 'TEST Société R-1157-2' }, mentions: null }));
    assert.deepEqual(lieux(sansEnseigne, 'société').slice(0, 2), ['TEST Société R-1157-2', '1 place des Signes'], 'nom commercial égal à la raison sociale : non examiné');
    assert.deepEqual(lieux(sansEnseigne, 'mentions légales et CGV'), [], 'sans mentions publiées : rien');
  });

  // Cadrage v2 : « lieu des travaux et adresse de livraison dans les seuls cas où ils s'impriment, par les mêmes fonctions
  // (lieuDesTravauxImprime, adresseLivraisonImprimee) » ; « indemnité forfaitaire sauf pour un particulier ». Cas éprouvés :
  // particulier d'une intervention (lieu des travaux), de biens (les deux lignes), hors affaire (aucune) ; lieu en texte (chantier
  // d'un particulier) ; client professionnel de services (S) avec un site (aucune : critère « site d'une intervention B2B en
  // catégorie S ») ; de biens livrés au site de facturation (aucune) ou ailleurs (adresse de livraison). Lectures écartées : tout
  // lieu préfiguré examiné ; lieu des travaux pour un professionnel ; adresse de livraison en catégorie S ; indemnité examinée
  // pour un particulier.
  test('textesPdfOrdinaire : lieu des travaux et adresse de livraison dans les seuls cas où le PDF les imprime ; indemnité sauf pour un particulier', () => {
    const particulier = { typeClient: 'PARTICULIER', siren: null, adresseFacturationElectronique: null };
    const travaux = (extra) => s.textesPdfOrdinaire(piece({ acheteur: particulier, lieu: { ...LIEU_SITE }, ...extra }));
    const lieuImprime = 'Lieu des travaux : 8 allée des Travaux, Porte 2, 50000 Saint-Lô';
    const livraison = 'Adresse de livraison : 8 allée des Travaux, Porte 2, 50000 Saint-Lô';
    const intervention = travaux({ origine: 'INTERVENTION' });
    assert.deepEqual(lieux(intervention, 'lieu des travaux'), [lieuImprime], 'particulier, intervention, S : lieu des travaux');
    assert.deepEqual(lieux(intervention, 'adresse de livraison'), [], 'catégorie S : pas d’adresse de livraison');
    assert.ok(!lieux(intervention, 'mentions légales et CGV').some((t) => t.startsWith('Indemnité')), 'particulier : indemnité non imprimée, non examinée');
    const biens = travaux({ origine: 'INTERVENTION', categorieOperation: 'B' });
    assert.deepEqual([lieux(biens, 'lieu des travaux'), lieux(biens, 'adresse de livraison')], [[lieuImprime], [livraison]], 'particulier, biens : les deux lignes');
    assert.deepEqual(lieux(travaux({ origine: 'HORS_AFFAIRE' }), 'lieu des travaux'), [], 'particulier hors affaire : aucune ligne');
    const texte = travaux({ origine: 'CHANTIER', lieu: { ...LIEU_VIDE, texte: '12 rue du Chantier\nCaen' } });
    assert.deepEqual(lieux(texte, 'lieu des travaux'), ['Lieu des travaux : 12 rue du Chantier, Caen'], 'lieu en texte, sur une ligne');
    const pro = (extra) => s.textesPdfOrdinaire(piece({ origine: 'INTERVENTION', lieu: { ...LIEU_SITE }, ...extra }));
    assert.deepEqual([lieux(pro({}), 'lieu des travaux'), lieux(pro({}), 'adresse de livraison')], [[], []], 'professionnel, services (S) : ni lieu ni livraison');
    const memeSite = { adresse: ACHETEUR.adresse, complementAdresse: ACHETEUR.complementAdresse, codePostal: ACHETEUR.codePostal, ville: ACHETEUR.ville, codePays: 'FR', texte: null };
    assert.deepEqual(lieux(pro({ categorieOperation: 'B', lieu: memeSite }), 'adresse de livraison'), [], 'biens livrés au site de facturation : rien');
    assert.deepEqual(lieux(pro({ categorieOperation: 'B' }), 'adresse de livraison'), [livraison], 'biens livrés ailleurs : adresse de livraison');
    assert.deepEqual(lieux(pro({ categorieOperation: 'M' }), 'adresse de livraison'), [livraison], 'biens et services livrés ailleurs : adresse de livraison');
  });

  // Texte exact du cadrage v2 (« Signal ») pour « ㎡ » à la ligne 2. Lectures écartées : ligne comptée depuis 0 (« ligne 1 ») ;
  // pluriel figé ; consigne ou phrase finale d'un autre texte (celle du refus de FE-3c-3, sans l'engagement restant) ; signal
  // sur un brouillon sans signe.
  test('signalSignesPdf : texte exact du cadrage pour « ㎡ » (ligne 2), à remplacer par « m² » ; null sans signe', () => {
    assert.equal(s.signalSignesPdf(piece({ lignes: [ligne(0), ligne(1, { designation: 'TEST Dalle 12 ㎡' })] })),
      'Le PDF de la facture imprimera « ? » à la place de ce signe : « ㎡ » (ligne 2), à remplacer par « m² ». Corrigez le texte là où il se saisit ; sur un brouillon, la désignation d’une ligne, la raison sociale du client et la mention de l’engagement restant, copiées à sa création, ne se corrigent pas : abandonnez le brouillon, puis recréez la facture ; une désignation reprise d’un devis signé (facture au temps passé) reviendrait telle quelle.');
    assert.equal(s.signalSignesPdf(piece()), null, 'aucun signe : null');
  });

  // Critère 3 et avis, § 2.5 : aucun signal pour ce que WinAnsi imprime (é, €, œ, « », ’, µ, ½, ²) ni pour ce qu'il remplace par un
  // équivalent de même sens (≤, ≥, μ, espaces typographiques, trait d'union insécable) ou retire sans « ? » (U+00AD, U+200B), ni
  // pour une lettre imprimée sans son accent (č, ő : N3 du cadrage), un « ? » saisi ou une lettre suivie d'un accent combinant. À
  // l'inverse, Ω, Ł et ₂, que le Factur-X dessine, sont signalés : c'est le normaliseur du PDF ordinaire (texteWinAnsi) qui juge.
  // Lectures écartées : normaliseur du Factur-X (Ω, Ł, ₂ non signalés) ; tout caractère hors ASCII signalé ; « ? » saisi signalé ;
  // č signalé (N3).
  test('signalSignesPdf : aucun signal pour é € œ « » ’ µ ½ ² ≤ ≥ μ, espaces typographiques, U+00AD, U+200B, č, ő, accent combinant, « ? » saisi ; Ω, Ł et ₂ signalés (normaliseur du PDF ordinaire)', () => {
    const propre = 'TEST é € œ « » ’ µ ½ m² ≤ 10 ≥ 2 μF 2\u202F€\u2009x\u2011y ca\u00ADble\u200B č ő re\u0301sistance ?';
    assert.equal(s.signalSignesPdf(piece({ lignes: [ligne(0, { designation: propre })] })), null);
    assert.equal(s.signalSignesPdf(piece({ lignes: [ligne(0, { designation: 'TEST 10 Ω, Łódź, CO₂' })] })),
      SIGNAL.plusieurs([entree('Ω', 'ligne 1', RETIRER), entree('Ł', 'ligne 1', RETIRER), entree('₂', 'ligne 1', RETIRER)]));
  });

  // Consignes (cadrage v1, « Remplacements », et v2, « mêmes nomSigne et consignes » que FE-3c-3, N5) : les cinq remplacements de
  // l'avis, « à retirer ou à écrire en toutes lettres » pour un autre signe, « à retirer » pour un invisible nommé par son point
  // de code ; ordre de la première rencontre ; un lieu une fois par signe (désignation et unité de la même ligne). Lectures
  // écartées : remplacement inventé (Ω, émoji) ; invisible écrit entre guillemets ; lieu répété ; ordre alphabétique.
  test('signalSignesPdf : consignes (⌀ et ∅ → Ø, ℃ → °C, ㎡ → m², ㎥ → m³ ; Ω et émoji « à retirer ou à écrire en toutes lettres » ; invisible U+200E « à retirer »), ordre de rencontre, un lieu une fois', () => {
    const e = piece({ lignes: [ligne(0, { designation: 'TEST ⌀ 22 ∅ 60 ℃ 🔧', unite: '㎡' }), ligne(1, { designation: 'TEST ㎥ ⌀ 10 Ω', unite: '⌀' }), ligne(2, { designation: 'TEST texte\u200Ecollé' })] });
    assert.equal(s.signalSignesPdf(e), SIGNAL.plusieurs([
      entree('⌀', 'ligne 1, ligne 2', VERS('Ø')), entree('∅', 'ligne 1', VERS('Ø')), entree('℃', 'ligne 1', VERS('°C')), entree('🔧', 'ligne 1', RETIRER),
      entree('㎡', 'ligne 1', VERS('m²')), entree('㎥', 'ligne 2', VERS('m³')), entree('Ω', 'ligne 2', RETIRER), invisible('U+200E', 'ligne 3'),
    ]));
  });

  // Cadrage v2 : « dix signes et trois lieux au plus, comme le refus de FE-3c-3 ». Lectures écartées : quatre lieux nommés ; trois
  // sans « , … » quand il y en a quatre ; « , … » à trois lieux exacts ; onze signes nommés ; dix sans « ; … » quand il y en a
  // onze ; « ; … » à dix exacts.
  test('signalSignesPdf : trois lieux au plus puis « , … », dix signes au plus puis « ; … », limites exactes sans « … »', () => {
    const tubes = (n) => Array.from({ length: n }, (_, i) => ligne(i, { designation: `TEST tube ⌀ ${12 + 2 * i}` }));
    assert.equal(s.signalSignesPdf(piece({ lignes: tubes(3) })), SIGNAL.un(entree('⌀', 'ligne 1, ligne 2, ligne 3', VERS('Ø'))));
    assert.equal(s.signalSignesPdf(piece({ lignes: tubes(4) })), SIGNAL.un(entree('⌀', 'ligne 1, ligne 2, ligne 3, …', VERS('Ø'))));
    const dix = ['⌀', '∅', '℃', '㎡', '㎥', '🔧', '🔨', '🚿', '💧', '🔥'];
    const consignes = [VERS('Ø'), VERS('Ø'), VERS('°C'), VERS('m²'), VERS('m³'), RETIRER, RETIRER, RETIRER, RETIRER, RETIRER];
    const entrees = dix.map((signe, i) => entree(signe, 'ligne 1', consignes[i]));
    assert.equal(s.signalSignesPdf(piece({ lignes: [ligne(0, { designation: `TEST ${dix.join(' ')}` })] })), SIGNAL.plusieurs(entrees));
    assert.equal(s.signalSignesPdf(piece({ lignes: [ligne(0, { designation: `TEST ${dix.join(' ')} ⚡` })] })), SIGNAL.plusieurs(entrees, true));
  });

  // Lieux du signal, un signe par texte examiné (cadrage v2) : société (raison sociale, nom commercial, adresse, ville, téléphone,
  // e-mail, site web, pied), client (raison sociale de la copie, adresse, complément), référence du bon de commande, mention de
  // l'engagement restant, cas de TVA à 0 % (ligne n), mention de régularisation (paramètres), mentions légales et CGV. Le motif
  // BT-120 n'est jamais examiné. Lectures écartées : un de ces textes non examiné ; lieu mal nommé ; motif BT-120 examiné.
  test('signalSignesPdf : lieux « société », « client », « référence du bon de commande », « mention de l’engagement restant », « cas de TVA à 0 % (ligne n) », « mention de régularisation (paramètres) », « mentions légales et CGV » ; motif BT-120 jamais examiné', () => {
    const societe = s.signalSignesPdf(piece({ societe: { raisonSociale: 'TEST ⌀', nomCommercial: 'TEST ∅', adresse: '1 ℃', ville: 'Caen ㎡', telephone: '02 ㎥', email: 'a🔧@iris.test', siteWeb: 'https://🔨.test', piedFacture: 'Pied 🚿' } }));
    assert.equal(societe, SIGNAL.plusieurs([
      entree('⌀', 'société', VERS('Ø')), entree('∅', 'société', VERS('Ø')), entree('℃', 'société', VERS('°C')), entree('㎡', 'société', VERS('m²')),
      entree('㎥', 'société', VERS('m³')), entree('🔧', 'société', RETIRER), entree('🔨', 'société', RETIRER), entree('🚿', 'société', RETIRER),
    ]));
    const client = s.signalSignesPdf(piece({ acheteur: { raisonSociale: 'TEST Client ⌀', adresse: '3 rue ℃', complementAdresse: 'Bât. ㎡' } }));
    assert.equal(client, SIGNAL.plusieurs([entree('⌀', 'client', VERS('Ø')), entree('℃', 'client', VERS('°C')), entree('㎡', 'client', VERS('m²'))]));
    const autres = s.signalSignesPdf(piece({
      referenceAchat: 'BC ⌀', mentionEngagementRestant: 'TEST Engagement ∅', mentionRegularisation: 'TEST Régularisation ℃',
      lignes: [ligne(0, { regularisee: true }), ligne(1, { tauxTva: 0, tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D', tvaMotifTexte: 'TEST Motif 🔥', tvaMention: 'TEST Cas ㎡' })],
      mentions: { ...MENTIONS_PDF, cgv: 'TEST CGV ㎥' },
    }));
    assert.equal(autres, SIGNAL.plusieurs([
      entree('℃', 'mention de régularisation (paramètres)', VERS('°C')), entree('㎡', 'cas de TVA à 0 % (ligne 2)', VERS('m²')),
      entree('⌀', 'référence du bon de commande', VERS('Ø')), entree('∅', 'mention de l’engagement restant', VERS('Ø')),
      entree('㎥', 'mentions légales et CGV', VERS('m³')),
    ]));
    assert.ok(!autres.includes('🔥'), 'motif BT-120 : jamais examiné');
  });

  // C3 du cadrage v2 (choix par défaut, à confirmer) : brouillon « B2B France », contrôle activé, est marqué « (l’émission sera
  // refusée) » le seul signe que relèverait le refus de FE-3c-3 : ses textes (modèle canonique : désignations, raison sociale de la
  // copie, adresses, société, référence, notes PMT, PMD et AAB ; libellés d'unité) et son normaliseur (Ω, Ł : dessinés par le
  // Factur-X, admis par FE-3c-3, donc signalés sans marque). Un signe du pied, du téléphone, de l'e-mail, du site web, du texte des
  // mentions, des CGV ou de la mention d'un cas de TVA à 0 % n'est jamais marqué. La marque porte sur le signe, avec tous ses lieux.
  // Lectures écartées : tout signe marqué dès que le contrôle est activé (Ω, pied marqués) ; marque lue par lieu ; marque sans le
  // contrôle, ou pour un autre type de client ; unité non comptée (FE-3c-3 la refuse).
  test('signalSignesPdf : « (l’émission sera refusée) » pour le seul signe que refuserait FE-3c-3 (B2B France, contrôle activé) ; jamais pour le pied, le téléphone, l’e-mail, le site web, le texte des mentions, les CGV ou la mention d’un cas de TVA à 0 %', () => {
    const b2b = (extra) => s.signalSignesPdf(piece({ controleActive: true, ...extra }));
    const designation = { lignes: [ligne(0, { designation: 'TEST Dalle 12 ㎡' })], societe: { piedFacture: 'TEST Pied ⌀ 22' } };
    assert.equal(b2b(designation), SIGNAL.plusieurs([entree('㎡', 'ligne 1', VERS('m²'), MARQUE), entree('⌀', 'société', VERS('Ø'))]), 'désignation marquée, pied non marqué');
    assert.equal(s.signalSignesPdf(piece({ controleActive: false, ...designation })), SIGNAL.plusieurs([entree('㎡', 'ligne 1', VERS('m²')), entree('⌀', 'société', VERS('Ø'))]), 'contrôle désactivé : aucune marque');
    for (const typeClient of ['B2B_UE', 'B2B_HORS_UE', 'PARTICULIER', 'ENTITE_PUBLIQUE', 'ASSOCIATION']) {
      assert.equal(b2b({ ...designation, acheteur: { typeClient, siren: null, adresseFacturationElectronique: null } }), SIGNAL.plusieurs([entree('㎡', 'ligne 1', VERS('m²')), entree('⌀', 'société', VERS('Ø'))]), `${typeClient} : aucune marque`);
    }
    assert.equal(b2b({ lignes: [ligne(0, { unite: '㎡' })] }), SIGNAL.un(entree('㎡', 'ligne 1', VERS('m²'), MARQUE)), 'libellé d’unité : marqué');
    assert.equal(b2b({ lignes: [ligne(0, { designation: 'TEST 10 Ω, Łódź' })] }), SIGNAL.plusieurs([entree('Ω', 'ligne 1', RETIRER), entree('Ł', 'ligne 1', RETIRER)]), 'Ω et Ł : dessinés par le Factur-X, non marqués');
    assert.equal(b2b({ acheteur: { raisonSociale: 'TEST Client ⌀' } }), SIGNAL.un(entree('⌀', 'client', VERS('Ø'), MARQUE)), 'raison sociale de la copie : marquée');
    assert.equal(b2b({ referenceAchat: 'BC 🔧' }), SIGNAL.un(entree('🔧', 'référence du bon de commande', RETIRER, MARQUE)), 'référence du bon de commande : marquée');
    assert.equal(b2b({ societe: { raisonSociale: 'TEST ℃', nomCommercial: 'TEST ∅', adresse: '1 ㎥' } }), SIGNAL.plusieurs([entree('℃', 'société', VERS('°C'), MARQUE), entree('∅', 'société', VERS('Ø'), MARQUE), entree('㎥', 'société', VERS('m³'), MARQUE)]), 'raison sociale, nom commercial et adresse de la société : marqués');
    assert.equal(b2b({ origine: 'INTERVENTION', categorieOperation: 'B', lieu: { ...LIEU_SITE, adresse: '8 allée ⌀' } }), SIGNAL.un(entree('⌀', 'adresse de livraison', VERS('Ø'), MARQUE)), 'adresse de livraison (BG-15) : marquée');
    // Notes du fichier (FE-3c-3 refuse un signe des pénalités, de l'escompte, de l'indemnité : « conditions d’escompte »…).
    assert.equal(b2b({ mentions: { ...MENTIONS_PDF, escompte: 'TEST Escompte ㎥' } }), SIGNAL.un(entree('㎥', 'mentions légales et CGV', VERS('m³'), MARQUE)), 'escompte (note AAB) : marqué');
    assert.equal(b2b({ mentions: { ...MENTIONS_PDF, penalites: 'TEST Pénalités ℃' } }), SIGNAL.un(entree('℃', 'mentions légales et CGV', VERS('°C'), MARQUE)), 'pénalités (note PMD) : marquées');
    // Jamais marqués.
    const jamais = b2b({
      societe: { telephone: '02 ⌀', email: 'a∅@iris.test', siteWeb: 'https://℃.test', piedFacture: 'TEST Pied 🔧' },
      mentions: { ...MENTIONS_PDF, mentions: 'TEST Mentions 🔨', cgv: 'TEST CGV 🚿' },
      lignes: [ligne(0, { tauxTva: 0, tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D', tvaMotifTexte: 'TEST Motif', tvaMention: 'TEST Cas ㎡' })],
    });
    assert.equal(jamais, SIGNAL.plusieurs([
      entree('⌀', 'société', VERS('Ø')), entree('∅', 'société', VERS('Ø')), entree('℃', 'société', VERS('°C')), entree('㎡', 'cas de TVA à 0 % (ligne 1)', VERS('m²')),
      entree('🔨', 'mentions légales et CGV', RETIRER), entree('🚿', 'mentions légales et CGV', RETIRER), entree('🔧', 'société', RETIRER),
    ]), 'téléphone, e-mail, site web, mentions, CGV, cas de TVA à 0 %, pied : jamais marqués');
    // Un même signe au pied et dans une désignation : marqué, avec ses deux lieux.
    assert.equal(b2b({ lignes: [ligne(0, { designation: 'TEST tube ⌀ 22' })], societe: { piedFacture: 'TEST Pied ⌀' } }), SIGNAL.un(entree('⌀', 'ligne 1, société', VERS('Ø'), MARQUE)));
  });

  // Complément du 01-01-2027 : brouillon « B2B France », contrôle activé, un signe que relèverait le refus de FE-3c-3 sans que le
  // PDF ordinaire l'imprime (motif BT-120, lieu « ventilation de la TVA » ; lieu BG-15 d'une prestation de services, « lieu de
  // livraison », lieux dits comme le refus de FE-3c-3) est nommé dans une seconde phrase, chaque entrée marquée, suivie de la même
  // phrase finale ; seule quand il n'y a qu'elle, après la première sinon ; pluriel « ces signes ». Un signe que le PDF imprime
  // déjà (lieu ligne 1) n'est pas répété dans la seconde phrase : il est marqué dans la première. Hors du circuit ou contrôle
  // désactivé : rien (motif seul fautif : aucun signal). Lectures écartées : seconde phrase hors de ce cas ; entrée non marquée ;
  // phrase finale répétée ou absente ; signe nommé deux fois ; lieux du PDF ordinaire pour un texte qu'il n'imprime pas.
  test('signalSignesPdf : seconde phrase « Le Factur-X n’imprimerait pas … (l’émission sera refusée). » pour un signe que refuserait FE-3c-3 sans que le PDF l’imprime (motif BT-120, lieu d’une prestation S), B2B France et contrôle activé seulement', () => {
    const motif = (texte, extra = {}) => ({ lignes: [ligne(0, { tauxTva: 0, tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D', tvaMotifTexte: texte, tvaMention: 'TEST Cas', ...extra })] });
    const b2b = (extra) => s.signalSignesPdf(piece({ controleActive: true, ...extra }));
    assert.equal(b2b(motif('TEST Motif ⌀')), 'Le Factur-X n’imprimerait pas ce signe : « ⌀ » (ventilation de la TVA), à remplacer par « Ø » (l’émission sera refusée). Corrigez le texte là où il se saisit ; sur un brouillon, la désignation d’une ligne, la raison sociale du client et la mention de l’engagement restant, copiées à sa création, ne se corrigent pas : abandonnez le brouillon, puis recréez la facture ; une désignation reprise d’un devis signé (facture au temps passé) reviendrait telle quelle.', 'motif BT-120 seul : seconde phrase seule, texte exact');
    assert.equal(b2b(motif('TEST Motif ⌀ à 60 ℃')), SIGNAL.factorX([entree('⌀', 'ventilation de la TVA', VERS('Ø'), MARQUE), entree('℃', 'ventilation de la TVA', VERS('°C'), MARQUE)]), 'pluriel, chaque entrée marquée');
    assert.equal(b2b(motif('TEST Motif ⌀', { designation: 'TEST Dalle 12 ㎡' })), SIGNAL.factorX([entree('⌀', 'ventilation de la TVA', VERS('Ø'), MARQUE)], [entree('㎡', 'ligne 1', VERS('m²'), MARQUE)]), 'les deux phrases, une seule phrase finale');
    assert.equal(b2b(motif('TEST Motif ⌀', { designation: 'TEST tube ⌀ 22' })), SIGNAL.un(entree('⌀', 'ligne 1', VERS('Ø'), MARQUE)), 'signe déjà imprimé par le PDF : marqué dans la première phrase, non répété');
    const siteS = { origine: 'INTERVENTION', lieu: { ...LIEU_SITE, adresse: '8 allée ⌀ des Travaux' } };
    assert.equal(b2b(siteS), SIGNAL.factorX([entree('⌀', 'lieu de livraison', VERS('Ø'), MARQUE)]), 'lieu BG-15 d’une prestation S : seconde phrase');
    assert.equal(b2b({ ...siteS, categorieOperation: 'B' }), SIGNAL.un(entree('⌀', 'adresse de livraison', VERS('Ø'), MARQUE)), 'catégorie B : le PDF imprime l’adresse, première phrase');
    assert.equal(s.signalSignesPdf(piece({ controleActive: false, ...motif('TEST Motif ⌀') })), null, 'contrôle désactivé : aucun signal');
    assert.equal(s.signalSignesPdf(piece({ controleActive: false, ...siteS })), null, 'contrôle désactivé, site S : aucun signal');
    for (const typeClient of ['B2B_UE', 'B2B_HORS_UE', 'PARTICULIER', 'ENTITE_PUBLIQUE', 'ASSOCIATION']) {
      assert.equal(b2b({ ...motif('TEST Motif ⌀'), acheteur: { typeClient, siren: null, adresseFacturationElectronique: null } }), null, `${typeClient} : aucun signal`);
    }
  });
});

// ===========================================================================================================================
// HTTP sur PostgreSQL jetable
// ===========================================================================================================================
if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('r11572');
    const o = outilsFe2b(b);
    const v = b.validateur;
    let annee; let uniteHeure; let client;
    // SIRET du banc : 73282932000074, d'où le SIREN 732829320 (identité de la société complète pour le circuit « B2B France »).
    const SIREN_SOCIETE = '732829320';
    const RAISON_SOCIALE_BANC = 'TEST Émetteur K-1b-1';
    const regler = (champs) => b.ok(b.appeler('put', '/company', champs));
    const controle = (valeur) => regler({ controleFactureElectronique: valeur });
    const reglerParametres = (corps) => b.ok(b.appeler('put', '/parametres', corps));

    before(async () => {
      annee = Number(b.jour.slice(0, 4));
      await regler({ siren: SIREN_SOCIETE, tvaIntra: `FR44${SIREN_SOCIETE}`, adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS` });
      uniteHeure = o.unite('h R-1157-2');
      await o.creerCorrespondance(uniteHeure, 'HUR');
      await o.creerCorrespondance('période', 'C62');
      await o.creerCorrespondance('㎡', 'MTK');
      client = await clientDe('B2B_FRANCE');
    });
    // Entre deux tests : faux validateur « valide », réglage désactivé, raison sociale du banc, pied de facture vide.
    afterEach(async () => {
      v.reinitialiser();
      process.env.EFACTURE_VALIDATEUR_URL = v.url;
      await regler({ controleFactureElectronique: false, raisonSociale: RAISON_SOCIALE_BANC, piedFacture: '' });
    });

    // --- Clients : « B2B France » complet (SIREN, BT-49, site en France) ; autres types : site seul ---
    async function clientDe(typeClient, { nom, adresse = '5 rue des Signes' } = {}) {
      let fiche;
      for (let essai = 1; ; essai += 1) {
        const siren = typeClient === 'B2B_FRANCE' ? b.sirenLibre() : null;
        const res = await b.appeler('post', '/clients', { raisonSociale: nom ?? `TEST R-1157-2 ${typeClient} ${b.suffixe()}`, typeClient, ...(siren ? { siren, adresseFacturationElectronique: siren } : {}) });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        fiche = res.body;
        break;
      }
      const site = await b.ok(b.appeler('post', `/clients/${fiche.id}/sites`, { nom: `TEST Facturation R-1157-2 ${b.suffixe()}`, adresse, codePostal: '14000', ville: 'Caen', codePays: 'FR', estSiteFacturation: true }), 201);
      return { ...fiche, site };
    }

    // --- Pièces ---
    const L = (extra = {}) => ({ designation: `TEST R-1157-2 ligne ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20, unite: uniteHeure, ...extra });
    const brouillon = (pour = client, lignes = [L()], auth = b.par('SA')) => o.brouillon(lignes, auth, pour);
    const numero = (rang) => `F${annee}-${String(rang).padStart(4, '0')}`;
    const emissionAdmise = async (id, quoi, auth = b.par('SA')) => {
      const sequence = await b.sequence(annee);
      const res = await b.emettre(id, auth);
      assert.equal(res.status, 200, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      assert.deepEqual([res.body.statut, res.body.numero], ['EMISE', numero(sequence + 1)], `${quoi} : émise au numéro suivant`);
      return res.body;
    };
    const pdfDe = async (id) => texteDuPdf(await b.ok(b.appeler('get', `/factures/${id}/document.pdf`)));
    const occurrences = (texte, motif) => texte.split(motif).length - 1;

    // Signal de chaque pièce `ids`, lu par `code` dans la liste complète et dans la liste paginée (toutes les pages), chaque lecture
    // sans écriture (empreinte de toute la base) : le champ figure sur chaque pièce, texte ou nul, nul sur toute pièce émise (critère
    // 6), et vaut la même chose dans les deux listes (modèle : `signaux` de modele-canonique-fe2d3a.test.mjs).
    const lireListes = async (code = 'SA') => {
      const complete = await b.sansEcriture(() => b.appeler('get', '/factures', undefined, b.par(code)), 200, `liste complète, ${code}`);
      const paginee = [];
      for (let page = 1; ; page += 1) {
        const lue = await b.sansEcriture(() => b.appeler('get', `/factures?page=${page}&pageSize=100`, undefined, b.par(code)), 200, `liste paginée, page ${page}, ${code}`);
        paginee.push(...lue.items);
        if (page * 100 >= lue.total) break;
      }
      for (const p of [...complete, ...paginee]) {
        assert.ok(Object.hasOwn(p, 'signalSignesPdf'), `${p.id} : champ signalSignesPdf absent de la liste`);
        assert.ok(p.signalSignesPdf === null || typeof p.signalSignesPdf === 'string', `${p.id} : texte ou nul`);
        if (p.statut !== 'BROUILLON') assert.equal(p.signalSignesPdf, null, `${p.id} (${p.statut}) : aucun signal sur une pièce émise`);
      }
      return { complete, paginee };
    };
    const signaux = async (ids, code = 'SA') => {
      const { complete, paginee } = await lireListes(code);
      const lus = {};
      for (const id of ids) {
        const a = complete.find((f) => f.id === id);
        const p = paginee.find((f) => f.id === id);
        assert.ok(a && p, `${id} absente d’une liste lue par ${code}`);
        assert.equal(p.signalSignesPdf, a.signalSignesPdf, `${id} : même signal dans les deux listes`);
        lus[id] = a.signalSignesPdf;
      }
      return lus;
    };
    const signal = async (id, code = 'SA') => (await signaux([id], code))[id];

    // =======================================================================================================================
    // Critères 1 et 3 : client hors du circuit, désignation et unité ; signes que WinAnsi imprime ; droits
    // =======================================================================================================================

    // Critère 1 (cadrage v1) et texte exact du cadrage v2 : brouillon d'un client particulier (hors du circuit « B2B France ») :
    // « 12 ㎡ » en désignation (ligne 1) ; « ㎡ » en unité de la ligne 2 seule (exemple du cadrage) ; « Ω » nommé « à retirer ou à
    // écrire en toutes lettres » ; critère 3 : é, €, œ, « », ’, µ et ≤ sans signal. Brouillon d'un client « B2B UE » : même
    // signal (pour tout type de client). Lectures écartées : signal réservé au circuit « B2B France » ; unité non examinée ; ligne
    // comptée depuis 0 ; signe que WinAnsi imprime signalé ; liste paginée sans le champ.
    test('critères 1 et 3 : client particulier ou « B2B UE », « 12 ㎡ » en désignation (ligne 1) ou en unité (ligne 2) propose « m² », « Ω » à retirer ou à écrire en toutes lettres ; é € œ « » ’ µ ≤ sans signal ; liste complète et paginée', async () => {
      const particulier = await clientDe('PARTICULIER');
      const ue = await clientDe('B2B_UE');
      const designation = await brouillon(particulier, [L({ designation: 'TEST R-1157-2 dalle 12 ㎡' })]);
      const unite = await brouillon(particulier, [L(), L({ designation: 'TEST R-1157-2 chape', quantite: 12, unite: '㎡' })]);
      const ohm = await brouillon(particulier, [L({ designation: 'TEST R-1157-2 résistance 10 Ω' })]);
      const propre = await brouillon(particulier, [L({ designation: 'TEST R-1157-2 é € œ « » ’ µ ≤ 10' })]);
      const deLUe = await brouillon(ue, [L({ designation: 'TEST R-1157-2 dalle 12 ㎡' })]);
      const lus = await signaux([designation.id, unite.id, ohm.id, propre.id, deLUe.id]);
      assert.equal(lus[designation.id], SIGNAL.un(entree('㎡', 'ligne 1', VERS('m²'))), '« 12 ㎡ » en désignation');
      assert.equal(lus[unite.id], 'Le PDF de la facture imprimera « ? » à la place de ce signe : « ㎡ » (ligne 2), à remplacer par « m² ». Corrigez le texte là où il se saisit ; sur un brouillon, la désignation d’une ligne, la raison sociale du client et la mention de l’engagement restant, copiées à sa création, ne se corrigent pas : abandonnez le brouillon, puis recréez la facture ; une désignation reprise d’un devis signé (facture au temps passé) reviendrait telle quelle.', '« ㎡ » en unité de la ligne 2 : texte du cadrage');
      assert.equal(lus[ohm.id], SIGNAL.un(entree('Ω', 'ligne 1', RETIRER)), 'Ω');
      assert.equal(lus[propre.id], null, 'é € œ « » ’ µ ≤ : aucun signal');
      assert.equal(lus[deLUe.id], SIGNAL.un(entree('㎡', 'ligne 1', VERS('m²'))), 'client « B2B UE » : même signal');
    });

    // Droits (cadrage : champ de GET /api/factures, route de session de la gestion des factures ; AT-3 : périmètre du poste) : le
    // brouillon d'une assistante technique porte le même signal pour les deux assistantes et pour chaque compte de l'administration ;
    // celui de l'administration n'est pas dans la liste des assistantes ; les sept autres types 403, une clé d'intégration (liste
    // complète et paginée) et l'absence de session 401, sans écriture. Lectures écartées : signal réservé à l'administration ;
    // liste ouverte aux clés ou aux autres comptes.
    test('droits : l’assistante technique lit le même signal sur ses brouillons que l’administration ; autres types 403, clé d’intégration et sans session 401, sans écriture', async () => {
      const particulier = await clientDe('PARTICULIER');
      const deLAssistante = await brouillon(particulier, [L({ designation: 'TEST R-1157-2 cuve 60 ℃' })], b.par('AT'));
      const deLAdministration = await brouillon(particulier, [L({ designation: 'TEST R-1157-2 cuve 80 ℃' })]);
      const attendu = SIGNAL.un(entree('℃', 'ligne 1', VERS('°C')));
      for (const code of [...ASSISTANTES, ...ADMINISTRATION]) assert.equal(await signal(deLAssistante.id, code), attendu, `lu par ${code}`);
      assert.equal(await signal(deLAdministration.id), attendu);
      for (const code of ASSISTANTES) {
        const { complete, paginee } = await lireListes(code);
        assert.ok(![...complete, ...paginee].some((f) => f.id === deLAdministration.id), `${code} : brouillon de l’administration hors du périmètre du poste`);
      }
      for (const code of AUTRES_TYPES) await b.refuse(() => b.appeler('get', '/factures', undefined, b.par(code)), 403, REFUS.garde, `liste, ${code}`);
      const cle = await o.cleIntegration();
      await b.refuse(() => b.appeler('get', '/factures', undefined, b.entete(cle.apiKey)), 401, REFUS.session, 'liste, clé d’intégration');
      await b.refuse(() => b.appeler('get', '/factures?page=1&pageSize=10', undefined, b.entete(cle.apiKey)), 401, REFUS.session, 'liste paginée, clé d’intégration');
      await b.refuse(() => b.appeler('get', '/factures', undefined, null), 401, REFUS.authentification, 'liste, sans session');
    });

    // =======================================================================================================================
    // Critère 2 : pied de facture de la société
    // =======================================================================================================================

    // Critère 2 (cadrage v1) : « Un pied de facture contenant « ⌀ » fait signaler tous les brouillons, avec le lieu « société » ».
    // Un brouillon sans signe porte alors ce seul signe ; un brouillon qui porte déjà « ㎡ » (ligne 1) porte les deux, dans l'ordre
    // de l'impression (pied en dernier) ; chaque brouillon de la liste nomme « ⌀ » avec le lieu « société » ; une pièce émise reste
    // sans signal. Pied retiré : plus de signal. Lectures écartées : pied lu d'une copie (figé à la création) ; brouillons signalés
    // un par un ; pied placé avant les lignes ; signal posé sur une pièce émise.
    test('critère 2 : pied de facture portant « ⌀ » : tous les brouillons signalés, lieu « société » ; pièce émise sans signal ; pied retiré, plus de signal', async () => {
      const sansSigne = await brouillon(client, [L()]);
      const avecSigne = await brouillon(client, [L({ designation: 'TEST R-1157-2 dalle 12 ㎡' })]);
      const emise = await emissionAdmise((await brouillon(client, [L()])).id, 'pièce émise avant le pied');
      assert.equal(await signal(sansSigne.id), null, 'avant le pied : aucun signal');
      await regler({ piedFacture: 'TEST Pied de facture ⌀ R-1157-2' });
      const lus = await signaux([sansSigne.id, avecSigne.id, emise.id]);
      assert.equal(lus[sansSigne.id], SIGNAL.un(entree('⌀', 'société', VERS('Ø'))), 'brouillon sans signe : le pied seul');
      assert.equal(lus[avecSigne.id], SIGNAL.plusieurs([entree('㎡', 'ligne 1', VERS('m²')), entree('⌀', 'société', VERS('Ø'))]), 'brouillon avec ㎡ : les deux, pied en dernier');
      assert.equal(lus[emise.id], null, 'pièce émise : aucun signal');
      const { complete } = await lireListes();
      const brouillons = complete.filter((f) => f.statut === 'BROUILLON');
      assert.ok(brouillons.length >= 2);
      for (const p of brouillons) {
        const lieux = p.signalSignesPdf?.match(/« ⌀ » \(([^)]*)\)/)?.[1];
        assert.ok(lieux !== undefined && (lieux.split(', ').includes('société') || lieux.endsWith('…')), `${p.id} : « ⌀ » (société) attendu dans ${p.signalSignesPdf}`);
      }
      await regler({ piedFacture: '' });
      assert.equal(await signal(sansSigne.id), null, 'pied retiré : plus de signal');
    });

    // =======================================================================================================================
    // Cas de TVA à 0 % : mention examinée, motif BT-120 jamais
    // =======================================================================================================================

    // Cadrage v2, « Lignes » : la mention du cas de TVA à 0 % d'une ligne à 0 % (tvaMention, et non le motif BT-120, que le PDF
    // n'imprime pas ; lieu « cas de TVA à 0 % (ligne n) »), lue comme l'émission la copierait : le cas vivant du brouillon. Mention
    // corrigée dans le cas : plus de signal ; cas au motif seul fautif : aucun signal contrôle désactivé (critère ajouté). Contrôle
    // activé, client « B2B France » (complément du 01-01-2027) : la seconde phrase nomme « ⌀ » (ventilation de la TVA), marqué, et
    // l'émission est refusée par FE-3c-3 au même signe, sans numéro ; motif corrigé dans le cas : plus de signal, émise au numéro
    // suivant. Lectures écartées : motif BT-120 examiné comme un texte du PDF ; mention du cas non examinée ; mention lue d'une copie
    // figée à la création ; refus de FE-3c-3 sans avertissement ; avertissement sans refus.
    test('cas de TVA à 0 % : « ㎥ » de la mention signalé (cas de TVA à 0 % (ligne 1)), « ⌀ » du motif BT-120 non ; mention corrigée, plus de signal ; motif seul fautif : aucun signal contrôle désactivé, seconde phrase « Le Factur-X n’imprimerait pas » contrôle activé (B2B France) et émission refusée comme annoncé ; motif corrigé, émise', async () => {
      const s = b.suffixe();
      const cas = await o.creerCas('E', { tvaMention: `TEST Exonération ㎥ R-1157-2 ${s}`, tvaMotifTexte: `TEST Motif ⌀ R-1157-2 ${s}` });
      const p = await brouillon(client, [L({ tauxTva: 0, casTvaZeroId: cas.id })]);
      assert.equal(await signal(p.id), SIGNAL.un(entree('㎥', 'cas de TVA à 0 % (ligne 1)', VERS('m³'))), 'mention du cas : ㎥ signalé, ⌀ du motif non');
      await o.modifierCas(cas, { tvaMention: `TEST Exonération m³ R-1157-2 ${s}` });
      assert.equal(await signal(p.id), null, 'mention corrigée dans le cas : plus de signal');
      const motifSeul = await o.creerCas('E', { tvaMention: `TEST Exonération R-1157-2 motif ${s}`, tvaMotifTexte: `TEST Motif ⌀ R-1157-2 motif ${s}` });
      const q = await brouillon(client, [L({ tauxTva: 0, casTvaZeroId: motifSeul.id })]);
      assert.equal(await signal(q.id), null, 'motif BT-120 seul fautif : aucun signal');
      await controle(true);
      assert.equal(await signal(q.id), SIGNAL.factorX([entree('⌀', 'ventilation de la TVA', VERS('Ø'), MARQUE)]), 'motif BT-120 seul fautif, contrôle activé : seconde phrase');
      const sequence = await b.sequence(annee);
      v.reinitialiser();
      await b.refuse(() => b.emettre(q.id), 409, REFUS_FE3C3(entree('⌀', 'ventilation de la TVA', VERS('Ø'))), 'motif BT-120 seul fautif, contrôle activé : refus de FE-3c-3 annoncé');
      assert.equal(await b.sequence(annee), sequence, 'aucun numéro pris');
      assert.equal(v.nombreAppels, 0, 'refus avant le validateur');
      await o.modifierCas(motifSeul, { tvaMotifTexte: `TEST Motif Ø R-1157-2 motif ${s}` });
      assert.equal(await signal(q.id), null, 'motif corrigé dans le cas : plus de signal');
      await emissionAdmise(q.id, 'motif corrigé, contrôle activé');
      assert.equal(v.nombreAppels, 1, 'soumise au validateur');
    });

    // =======================================================================================================================
    // Critère 7 : raison sociale de la copie du brouillon ; adresse du site lue comme l'émission la copierait
    // =======================================================================================================================

    // C1 du cadrage v2 : la raison sociale est celle de la copie du brouillon (Facture.clientRaisonSociale, copiée à sa création),
    // celle qu'imprime le PDF ; l'adresse du site de facturation est copiée à l'émission. Client créé avec « ⌀ » : son brouillon
    // garde « ⌀ » (client) après le renommage en « Ø », un brouillon créé ensuite n'a rien ; client créé sans signe puis renommé
    // avec « ⌀ » : son brouillon reste sans signal, un brouillon créé ensuite porte « ⌀ ». Adresse du site corrigée : le même
    // brouillon suit. Lectures écartées : raison sociale lue sur la fiche du jour (dans un sens comme dans l'autre) ; adresse lue
    // d'une copie figée à la création.
    test('critère 7 : client renommé après la création du brouillon, signal inchangé (raison sociale de la copie) dans les deux sens ; adresse du site de facturation lue du jour', async () => {
      const fautif = await clientDe('B2B_FRANCE', { nom: `TEST R-1157-2 client ⌀ ${b.suffixe()}` });
      const p = await brouillon(fautif);
      assert.equal(await signal(p.id), SIGNAL.un(entree('⌀', 'client', VERS('Ø'))), 'raison sociale copiée avec ⌀');
      await b.ok(b.appeler('put', `/clients/${fautif.id}`, { raisonSociale: `TEST R-1157-2 client Ø ${b.suffixe()}` }));
      const apres = await brouillon(fautif);
      const lus = await signaux([p.id, apres.id]);
      assert.equal(lus[p.id], SIGNAL.un(entree('⌀', 'client', VERS('Ø'))), 'client renommé : signal inchangé');
      assert.equal(lus[apres.id], null, 'brouillon créé après le renommage : aucun signal');
      const sain = await clientDe('B2B_FRANCE');
      const q = await brouillon(sain);
      await b.ok(b.appeler('put', `/clients/${sain.id}`, { raisonSociale: `TEST R-1157-2 client ⌀ renommé ${b.suffixe()}` }));
      const r = await brouillon(sain);
      const lus2 = await signaux([q.id, r.id]);
      assert.equal(lus2[q.id], null, 'client renommé avec ⌀ après la création : le brouillon reste sans signal');
      assert.equal(lus2[r.id], SIGNAL.un(entree('⌀', 'client', VERS('Ø'))), 'brouillon créé après le renommage : ⌀ (client)');
      await b.ok(b.appeler('put', `/clients/${sain.id}/sites/${sain.site.id}`, { adresse: '4 allée ∅ des Signes' }));
      assert.equal(await signal(q.id), SIGNAL.un(entree('∅', 'client', VERS('Ø'))), 'adresse du site corrigée avec ∅ : le brouillon suit');
      await b.ok(b.appeler('put', `/clients/${sain.id}/sites/${sain.site.id}`, { adresse: '4 allée Ø des Signes' }));
      assert.equal(await signal(q.id), null, 'adresse corrigée en Ø : plus de signal');
    });

    // =======================================================================================================================
    // Critère 5 : « B2B France », contrôle activé ; critère 4 : émission non bloquée
    // =======================================================================================================================

    // C3 du cadrage v2 et critères ajoutés : contrôle activé, brouillon « B2B France » : « ㎡ » de la désignation marqué « (l’émission
    // sera refusée) », « ⌀ » du pied non marqué ; le brouillon au seul « ⌀ » du pied s'émet (validateur appelé une fois) et son PDF
    // imprime le pied avec « ? » ; « Ω » (dessiné par le Factur-X) signalé sans marque, et le brouillon s'émet ; le brouillon marqué
    // est refusé par FE-3c-3 au texte de ce seul signe (contre-essai : marqué = refusé). Contrôle désactivé : plus de marque ;
    // client particulier, contrôle activé : aucune marque. Lectures écartées : marque de tout signe ; pied marqué ; marque sans le
    // contrôle ou hors du circuit ; signal qui bloquerait l'émission.
    test('critère 5 : « B2B France », contrôle activé : signe de la désignation marqué « (l’émission sera refusée) » et refusé par FE-3c-3 ; « ⌀ » du pied non marqué, et le brouillon s’émet ; Ω signalé sans marque, émis ; contrôle désactivé ou client particulier : aucune marque', async () => {
      await controle(true);
      await regler({ piedFacture: 'TEST Pied ⌀ R-1157-2' });
      const marque = await brouillon(client, [L({ designation: 'TEST R-1157-2 dalle 12 ㎡' })]);
      const pied = await brouillon(client, [L()]);
      const ohm = await brouillon(client, [L({ designation: 'TEST R-1157-2 résistance 10 Ω' })]);
      const particulier = await brouillon(await clientDe('PARTICULIER'), [L({ designation: 'TEST R-1157-2 dalle 12 ㎡' })]);
      const lus = await signaux([marque.id, pied.id, ohm.id, particulier.id]);
      assert.equal(lus[marque.id], SIGNAL.plusieurs([entree('㎡', 'ligne 1', VERS('m²'), MARQUE), entree('⌀', 'société', VERS('Ø'))]), 'désignation marquée, pied non marqué');
      assert.equal(lus[pied.id], SIGNAL.un(entree('⌀', 'société', VERS('Ø'))), 'pied seul : non marqué');
      assert.equal(lus[ohm.id], SIGNAL.plusieurs([entree('Ω', 'ligne 1', RETIRER), entree('⌀', 'société', VERS('Ø'))]), 'Ω : non marqué');
      assert.equal(lus[particulier.id], SIGNAL.plusieurs([entree('㎡', 'ligne 1', VERS('m²')), entree('⌀', 'société', VERS('Ø'))]), 'client particulier : aucune marque');
      // Contre-essai : le signe marqué est celui que refuse FE-3c-3, et lui seul (pas le ⌀ du pied).
      const sequence = await b.sequence(annee);
      v.reinitialiser();
      await b.refuse(() => b.emettre(marque.id), 409, REFUS_FE3C3(entree('㎡', 'ligne 1', VERS('m²'))), 'brouillon marqué : refus de FE-3c-3');
      assert.equal(await b.sequence(annee), sequence, 'aucun numéro pris');
      v.reinitialiser();
      await emissionAdmise(pied.id, '« ⌀ » du pied, contrôle activé : émis');
      assert.equal(v.nombreAppels, 1, 'pied seul : soumis au validateur');
      const textePied = await pdfDe(pied.id);
      assert.ok(textePied.includes('TEST Pied ? R-1157-2') && !textePied.includes('⌀'), `PDF : pied imprimé avec « ? »\n${textePied}`);
      await emissionAdmise(ohm.id, 'Ω, contrôle activé : émis');
      assert.equal(await signal(pied.id), null, 'pièce émise : aucun signal');
      await controle(false);
      assert.equal(await signal(marque.id), SIGNAL.plusieurs([entree('㎡', 'ligne 1', VERS('m²')), entree('⌀', 'société', VERS('Ø'))]), 'contrôle désactivé : plus de marque');
    });

    // Critère 4 (cadrage v1) et option de Nelson (« sans bloquer l'émission ») : contrôle désactivé, le brouillon « B2B France »
    // signalé (« ㎡ » en désignation et en unité) s'émet au numéro suivant, sans appel au validateur ; sa pièce émise n'a plus de
    // signal, dans les deux listes ; son PDF imprime « dalle 12 ? » et « 12 ? » là où le signal l'annonçait. Lectures écartées :
    // signal bloquant ; signal resté sur la pièce émise.
    test('critère 4 : contrôle désactivé, le brouillon signalé s’émet au numéro suivant ; la pièce émise n’a plus de signal ; son PDF imprime « ? » à la désignation et à l’unité', async () => {
      const p = await brouillon(client, [L({ designation: 'TEST R-1157-2 dalle 12 ㎡' }), L({ designation: 'TEST R-1157-2 chape', quantite: 12, unite: '㎡' })]);
      assert.equal(await signal(p.id), SIGNAL.un(entree('㎡', 'ligne 1, ligne 2', VERS('m²'))));
      v.reinitialiser();
      await emissionAdmise(p.id, 'brouillon signalé, contrôle désactivé');
      assert.equal(v.nombreAppels, 0, 'contrôle désactivé : aucun appel au validateur');
      assert.equal(await signal(p.id), null, 'pièce émise : aucun signal');
      const texte = await pdfDe(p.id);
      assert.ok(texte.includes('TEST R-1157-2 dalle 12 ?') && texte.includes('TEST R-1157-2 chape 12 ?') && !texte.includes('㎡'), `PDF : « ? » à la désignation et à l’unité\n${texte}`);
    });

    // =======================================================================================================================
    // T1 : le PDF émis imprime « ? » exactement aux signes annoncés, et nulle part ailleurs
    // =======================================================================================================================

    // T1 du contrôle de cohérence (cadrage v2, « Critères ajoutés ») : un brouillon qui porte un signe dans chaque bloc du PDF
    // (raison sociale de la copie et adresse du site du client, désignation et unité de lignes, « Ω », référence du bon de commande,
    // escompte des mentions publiées, pied de la société) : le signal les nomme tous, dans l'ordre de l'impression, avec leurs lieux ;
    // émis (contrôle désactivé), son PDF (une page) porte « ? » à chacun de ces huit endroits, et aucun autre « ? » ; aucun des
    // signes n'y figure. Lectures écartées : un texte imprimé que le signal tairait (un « ? » de plus) ; un signe annoncé que le PDF
    // imprimerait (texte non examiné par WinAnsi) ; un lieu mal dit.
    test('T1 : le PDF émis imprime « ? » exactement aux huit endroits annoncés par le signal (client, lignes, référence, escompte, pied), et nulle part ailleurs', async () => {
      const s = b.suffixe();
      try {
        await b.publierMentions({ escompte: 'TEST Escompte ㎥ R-1157-2.', nom: 'mentions R-1157-2' });
        await regler({ piedFacture: 'TEST Pied ⌀ R-1157-2' });
        const fiche = await clientDe('B2B_FRANCE', { nom: `TEST T1 client ℃ ${s}`, adresse: '4 allée ∅ des Signes' });
        const p = await brouillon(fiche, [
          L({ designation: 'TEST T1 dalle 12 ㎡' }),
          L({ designation: 'TEST T1 chape', quantite: 12, unite: '㎡' }),
          L({ designation: 'TEST T1 résistance 10 Ω' }),
        ]);
        await b.ok(b.modifierBrouillon(p.id, { referenceAchat: 'BC 🔧 42' }));
        assert.equal(await signal(p.id), SIGNAL.plusieurs([
          entree('℃', 'client', VERS('°C')), entree('∅', 'client', VERS('Ø')), entree('㎡', 'ligne 1, ligne 2', VERS('m²')), entree('Ω', 'ligne 3', RETIRER),
          entree('🔧', 'référence du bon de commande', RETIRER), entree('㎥', 'mentions légales et CGV', VERS('m³')), entree('⌀', 'société', VERS('Ø')),
        ]), 'signal : sept signes, huit endroits');
        await emissionAdmise(p.id, 'T1 : brouillon signalé, contrôle désactivé');
        const texte = await pdfDe(p.id);
        assert.ok(texte.includes('Page 1 / 1'), `une seule page (le pied s’imprime sur chacune)\n${texte}`);
        const attendus = [
          `TEST T1 client ? ${s}`, '4 allée ? des Signes', 'TEST T1 dalle 12 ?', 'TEST T1 chape 12 ?', 'TEST T1 résistance 10 ?',
          'Référence du bon de commande : BC ? 42', 'Escompte : TEST Escompte ? R-1157-2.', 'TEST Pied ? R-1157-2',
        ];
        for (const morceau of attendus) assert.equal(occurrences(texte, morceau), 1, `« ${morceau} » imprimé une fois\n${texte}`);
        assert.equal(occurrences(texte, '?'), attendus.length, `« ? » exactement aux ${attendus.length} endroits annoncés, nulle part ailleurs\n${texte}`);
        for (const signe of ['℃', '∅', '㎡', 'Ω', '🔧', '㎥', '⌀']) assert.ok(!texte.includes(signe), `${signe} absent du PDF`);
      } finally {
        await b.republier(b.mentions);
      }
    });

    // =======================================================================================================================
    // Mention de régularisation (paramètres) et adresse de livraison
    // =======================================================================================================================

    // Cadrage v2, « Lignes » : le texte du paramètre de la mention de régularisation, quand une ligne porte une échéance régularisée
    // (lieu « mention de régularisation (paramètres) »). Maintenance à 1 000 € par an facturée au mois : l'échéance de décembre
    // porte la régularisation, celle de novembre non. Paramètre portant « ⌀ » : seul le brouillon de décembre est signalé ; émis
    // (contrôle désactivé), son PDF imprime la mention avec « ? ». Paramètre rétabli ensuite. Lectures écartées : paramètre examiné
    // pour toute pièce ; paramètre lu d'une copie (le brouillon ne la porte pas encore).
    test('mention de régularisation : paramètre portant « ⌀ », seul le brouillon de l’échéance régularisée est signalé (mention de régularisation (paramètres)) ; émis, son PDF imprime la mention avec « ? »', async () => {
      const contrat = await b.creerContrat({ client, type: 'MAINTENANCE', periodiciteFacturationMois: 1, terme: 'A_ECHOIR', tauxRemise: null, lignes: [b.ligne({ designation: `TEST R-1157-2 maintenance ${b.suffixe()}`, prixUnitaireHt: '1000', periodePrix: 'AN', dateDebut: '01-01-2025' })] });
      const novembre = await b.facturer(contrat.id, '2025-11-01');
      const decembre = await b.facturer(contrat.id, '2025-12-01');
      assert.deepEqual((await b.echeancesDeFacture(decembre.id)).map((e) => e.regularisation), [true], 'décembre : échéance régularisée');
      try {
        await reglerParametres({ mentionRegularisation: 'TEST Régularisation ⌀ : écart d’arrondi du prix annuel de {prix annuel} HT.' });
        const lus = await signaux([novembre.id, decembre.id]);
        assert.equal(lus[decembre.id], SIGNAL.un(entree('⌀', 'mention de régularisation (paramètres)', VERS('Ø'))), 'décembre : mention du paramètre signalée');
        assert.equal(lus[novembre.id], null, 'novembre (non régularisée) : aucun signal');
        await emissionAdmise(decembre.id, 'décembre, contrôle désactivé');
        const texte = await pdfDe(decembre.id);
        assert.ok(texte.includes('TEST Régularisation ? : écart d’arrondi du prix annuel de 1 000,00 € HT.') && !texte.includes('⌀'), `PDF : mention imprimée avec « ? »\n${texte}`);
      } finally {
        await reglerParametres({ mentionRegularisation: MENTION_REGULARISATION_DEFAUT });
      }
    });

    // Cadrage v2, « En-tête » : l'adresse de livraison, dans les seuls cas où elle s'imprime (adresseLivraisonImprimee : catégorie B
    // ou M, lieu copié différent du site de facturation). Facture hors affaire au financeur d'une location financée dont le site de
    // livraison porte « ⌀ » (lot K-6d-1) : lignes d'articles (catégorie B déduite), « ⌀ » (adresse de livraison) ; lignes de
    // prestations (catégorie S) : aucun signal (critère ajouté : le site d'une opération de services ne s'imprime pas). Contrôle
    // activé, financeur « B2B France » (type par défaut ; complément du 01-01-2027) : la facture S est signalée par la seconde phrase
    // (« ⌀ » (lieu de livraison), marqué : BG-15 écrit au fichier, refusé par FE-3c-3) ; la facture B garde la première phrase, son
    // adresse de livraison marquée. La facture B émise (contrôle désactivé) imprime « Adresse de livraison : 8 allée ? des Travaux ».
    // Lectures écartées : lieu préfiguré examiné dans tous les cas ; adresse de livraison non examinée ; lieu BG-15 d'une prestation S
    // tu alors que FE-3c-3 le refuse ; lieu compté deux fois (les deux phrases) pour les biens.
    test('adresse de livraison : site de livraison portant « ⌀ », facture de biens (B) signalée (adresse de livraison), facture de services (S) sans signal ; contrôle activé : S par la seconde phrase (lieu de livraison), B marquée ; émise, le PDF imprime l’adresse avec « ? »', async () => {
      const financeurClient = await b.nouveauClient(`R-1157-2 financeur ${b.suffixe()}`);
      const financeur = await b.ok(b.appeler('post', '/financeurs', { clientId: financeurClient.id }), 201);
      const locataire = await b.nouveauClient(`R-1157-2 locataire ${b.suffixe()}`);
      const site = await b.ok(b.appeler('post', `/clients/${locataire.id}/sites`, { nom: 'TEST Dépôt R-1157-2', adresse: '8 allée ⌀ des Travaux', codePostal: '50000', ville: 'Saint-Lô' }), 201);
      const location = await b.ok(b.appeler('post', '/contrats-recurrents', {
        clientId: locataire.id, type: 'LOCATION', libelle: `TEST Location R-1157-2 ${b.suffixe()}`, dateDebut: '15-01-2027', dateSignature: '20-12-2026',
        periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 36, financeurId: financeur.id, numeroDossier: `TEST-R11572-${b.suffixe()}`, siteLivraisonId: site.id,
      }), 201);
      const auFinanceur = (lignes) => b.ok(b.appeler('post', '/factures', {
        clientId: financeurClient.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST R-1157-2 vente du matériel au financeur',
        locationFinanceeId: location.id, lignes,
      }), 201);
      const biens = await auFinanceur([{ designation: 'TEST R-1157-2 matériel loué', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 1000, tauxTva: 20 }]);
      const services = await auFinanceur([{ designation: 'TEST R-1157-2 mise en service', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }]);
      const lus = await signaux([biens.id, services.id]);
      assert.equal(lus[biens.id], SIGNAL.un(entree('⌀', 'adresse de livraison', VERS('Ø'))), 'biens (B) : adresse de livraison signalée');
      assert.equal(lus[services.id], null, 'services (S) : le site ne s’imprime pas, aucun signal');
      await controle(true);
      const controles = await signaux([biens.id, services.id]);
      assert.equal(controles[services.id], SIGNAL.factorX([entree('⌀', 'lieu de livraison', VERS('Ø'), MARQUE)]), 'services (S), contrôle activé : seconde phrase, lieu BG-15');
      assert.equal(controles[biens.id], SIGNAL.un(entree('⌀', 'adresse de livraison', VERS('Ø'), MARQUE)), 'biens (B), contrôle activé : adresse de livraison marquée, une seule phrase');
      await controle(false);
      await emissionAdmise(biens.id, 'facture de biens au financeur');
      const texte = await pdfDe(biens.id);
      assert.ok(texte.includes('Adresse de livraison : 8 allée ? des Travaux, 50000 Saint-Lô') && !texte.includes('⌀'), `PDF : adresse de livraison avec « ? »\n${texte}`);
    });

    // Cadrage v2, « En-tête » : la mention de l'engagement restant (Facture.mentionEngagementRestant, lieu « mention de l’engagement
    // restant »), seul texte du brouillon qui reprend le libellé du contrat (lot K-3a-3 : « Résiliation anticipée du contrat
    // <libellé> … ») ; la désignation de la ligne reprend celle de la ligne du contrat, sans signe. Recette de l'exemple E4a de
    // contrats-recurrents-engagement-restant.test.mjs : abonnement à 49,90 € HT par mois, 36 mois à partir du 01-02-2024, résilié le
    // 15-05-2025 à effet du 15-06-2025, juin émis, puis facture de l'engagement restant créée au total de l'aperçu. Libellé portant
    // « ⌀ » : le brouillon est signalé au seul lieu de la mention ; émis (contrôle désactivé), son PDF imprime la mention avec « ? »,
    // une fois, et nulle part ailleurs le libellé. Lectures écartées : mention non lue (mutant « p.mentionEngagementRestant non lu ») ;
    // libellé lu sur la fiche du contrat sous un autre lieu ; signe rapporté à la ligne.
    test('mention de l’engagement restant : libellé du contrat portant « ⌀ », le brouillon de l’engagement restant est signalé (mention de l’engagement restant) ; émis, son PDF imprime la mention avec « ? »', async () => {
      const s = b.suffixe();
      const libelle = `TEST R-1157-2 contrat ⌀ ${s}`;
      const contrat = await b.creerContrat({
        client, libelle, dureeEngagementMois: 36, reconductionTacite: false, dateDebut: '01-02-2024',
        lignes: [b.ligne({ designation: `TEST R-1157-2 abonnement ${s}`, prixUnitaireHt: '49.90', dateDebut: '01-02-2024' })],
      });
      await b.ok(b.appeler('post', `/contrats-recurrents/${contrat.id}/resiliation`, {
        initiative: 'CLIENT', nature: 'ORDINAIRE', motif: 'TEST R-1157-2 résiliation', canal: 'LETTRE_RECOMMANDEE', jusquAuTerme: true, dateDemande: '15-05-2025', dateEffet: '15-06-2025',
      }));
      const juin = await b.facturer(contrat.id, '2025-06-01');
      await b.emise(juin.id);
      const apercu = await b.ok(b.appeler('get', `/contrats-recurrents/${contrat.id}/engagement-restant/apercu-facture`));
      assert.ok(apercu.mentionResiliation.includes(`du contrat ${libelle} par le client`), `aperçu : la mention reprend le libellé (${apercu.mentionResiliation})`);
      const f = await b.ok(b.appeler('post', `/contrats-recurrents/${contrat.id}/engagement-restant/facture`, { dateEmission: fr(b.jour), dateEcheance: fr(b.jour), totalHtAttendu: apercu.totalHt }), 201);
      assert.equal(f.statut, 'BROUILLON');
      assert.ok(!f.lignes.some((l) => l.designation.includes('⌀')), 'la désignation de la ligne ne porte pas le signe');
      assert.equal(await signal(f.id), SIGNAL.un(entree('⌀', 'mention de l’engagement restant', VERS('Ø'))), 'mention de l’engagement restant signalée');
      await emissionAdmise(f.id, 'engagement restant, contrôle désactivé');
      assert.equal(await signal(f.id), null, 'pièce émise : aucun signal');
      const texte = await pdfDe(f.id);
      assert.equal(occurrences(texte, `du contrat TEST R-1157-2 contrat ? ${s} par le client`), 1, `PDF : mention imprimée une fois avec « ? »\n${texte}`);
      assert.equal(occurrences(texte, `TEST R-1157-2 contrat ? ${s}`), 1, `PDF : libellé imprimé nulle part ailleurs\n${texte}`);
      assert.ok(!texte.includes('⌀'), `PDF : ⌀ absent\n${texte}`);
    });
  });
}
