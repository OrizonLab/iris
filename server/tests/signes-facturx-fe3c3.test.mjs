// Lot FE-3c-3 : refus avant le numéro d'une pièce du circuit « B2B France » qui porte un signe que le Factur-X imprimerait « ? »
// (issue #1146 ; précisions du cadrage de FE-3c-3, commentaire 8265591217 ; cadrage de FE-3c v2, c. 8257512119, N2 : le refus
// suit le réglage, comme la validation ; point P-1152-5, c. 8259818927).
//
// Décisions appliquées :
//  - réponse de Nelson du 31-12-2026 (18:18:46 UTC) à la carte R-1149-1 (rappelée par le commentaire 8262060373), « Refus à
//    l'émission avec remplacement » : « FE-3c refuse avant le numéro une pièce B2B portant ⌀, ℃, ㎡ ou un émoji et propose Ø,
//    °C, m² ; le fichier et le PDF restent identiques » ;
//  - avis de l'expert-comptable sur FE-3b, § 2.5 (#1149, c. 8256852123) : remplacements ⌀ et ∅ en Ø, ℃ en °C, ㎡ en m², ㎥ en m³ ;
//    les équivalents de même sens (≤ en <=, μ en µ, espaces typographiques) sont acceptables ;
//  - FE-2 Q1 A : le refus n'agit que réglage activé ; un avoir n'est refusé que pour ce qui lui est propre (ici : un signe absent
//    des textes de sa facture d'origine).
//
// Critères observables du cadrage, chacun éprouvé ici :
//  1. contrôle activé, une facture B2B dont une ligne porte « tube ⌀ 22 » est refusée (409) en proposant Ø, sans numéro ;
//     corrigée en « Ø », elle est émise et son Factur-X imprime la ligne telle que dans le fichier ;
//  2. un émoji est refusé, à retirer (simple et composé, nommés entiers) ;
//  3. « ≤ » et « μ » ne sont pas refusés (ni Ω, ł, č, les espaces typographiques, U+00AD, U+200B, un « ? » saisi) ;
//  4. contrôle désactivé, ou client hors du circuit : aucun refus ;
//  5. l'avoir d'une facture émise avec « ⌀ » avant l'activation reste possible ; un avoir partiel qui ajoute « ℃ » dans sa
//     propre ligne est refusé (pour ℃ seul).
// Et, du périmètre : signe invisible nommé par son point de code ; lieux (ligne N, client, société, référence d'achat,
// mentions) ; dix signes au plus nommés ; avant l'appel au validateur (aucun appel, aucun 503 pour un service muet) ; un
// caractère hors XML 1.0 garde le refus « ne peut être écrit » de FE-3c-2 ; avoir total, partiel et de résiliation ;
// facturation automatique.
//
// Textes des refus : ceux du code (signesFacturX.ts, refusSignes), apostrophe typographique, écrits ici en clair. Le cadrage
// fixe le contenu (signe, lieu, remplacement, dix signes au plus) ; la forme exacte (ordre du modèle, « trois lieux au plus
// puis « , … » », « ; … », singulier) est un choix du code, à confirmer, que ces tests figent.
//
// Ce sont des tests de documents figés et de numérotation (règle 2 de la méthode) : chaque refus est prouvé sans aucune
// écriture (empreinte de toute la base : séquences, pièce, lignes, copies, écritures, journaux) et sans numéro pris ; chaque
// émission admise prend le numéro suivant. Fichier propre au lot, sur sa base jetable copiée du modèle migré (banc de
// aides/facture-echeance.mjs, qui branche un faux validateur « valide », compté par `b.validateur` :
// aides/validateur-factice.mjs) ; sans TEST_DATABASE_URL, la partie HTTP s'annonce ignorée : un SKIP n'est pas une réussite.
// Les fonctions de src/domaines/factures/signesFacturX.ts sont aussi appelées depuis le serveur compilé, sans base.
import assert from 'node:assert/strict';
import test, { afterEach, before, describe } from 'node:test';
import { PDFParse } from 'pdf-parse';
import { banc, fr } from './aides/facture-echeance.mjs';
import { outilsFe2b } from './aides/lignes-tva-zero.mjs';

const TITRE_PUR = 'Lot FE-3c-3 : signes que le Factur-X n’imprime pas, fonctions du serveur compilé (détection, lieux, texte du refus, avoirs)';
const TITRE = 'Lot FE-3c-3 : refus avant le numéro d’une pièce « B2B France » portant un signe que le Factur-X imprimerait « ? » (émission, avoirs, facturation automatique)';
const MODULE = '../dist/src/domaines/factures/signesFacturX.js';

// ---------------------------------------------------------------------------------------------------------------------------
// Textes attendus, écrits en clair (cadrage de FE-3c-3 : signe, lieu, remplacement ; texte du code, apostrophe typographique)
// ---------------------------------------------------------------------------------------------------------------------------
const DEBUT = 'Contrôle de la facture électronique : émission refusée, le Factur-X n’imprimerait pas';
const FIN = 'Corrigez le texte là où il se saisit, puis émettez de nouveau ; sur un brouillon, la désignation d’une ligne et la raison sociale du client, copiées à sa création, ne se corrigent pas.';
// Lot V1 de #352 (cadrage v2, « Textes » ; C1 du contrôle, R-352-2 de l'avis de l'expert-comptable) : l'émission manuelle d'un
// brouillon, qui reste brouillon après le refus, renvoie à son abandon, sans promettre qu'une désignation reprise d'un devis signé
// se corrige ; ni un avoir (créé émis) ni la facturation automatique (création annulée) ne reçoivent ce renvoi.
const FIN_BROUILLON = 'Corrigez le texte là où il se saisit, puis émettez de nouveau ; sur un brouillon, la désignation d’une ligne et la raison sociale du client, copiées à sa création, ne se corrigent pas : abandonnez le brouillon, puis recréez la facture ; une désignation reprise d’un devis signé (facture au temps passé) reviendrait telle quelle.';
const TEXTES = {
  // Un seul signe (« ce signe »), une entrée.
  un: (entree) => `${DEBUT} ce signe : ${entree}. ${FIN}`,
  // Plusieurs signes (« ces signes »), entrées séparées par « ; », suivies de « ; … » au-delà de dix.
  plusieurs: (entrees, suite = false) => `${DEBUT} ces signes : ${entrees.join(' ; ')}${suite ? ' ; …' : ''}. ${FIN}`,
  // Mêmes refus à l'émission manuelle d'un brouillon (lot V1 de #352).
  unBrouillon: (entree) => `${DEBUT} ce signe : ${entree}. ${FIN_BROUILLON}`,
  plusieursBrouillon: (entrees, suite = false) => `${DEBUT} ces signes : ${entrees.join(' ; ')}${suite ? ' ; …' : ''}. ${FIN_BROUILLON}`,
  impossible: (cause) => `Contrôle de la facture électronique : émission refusée, le fichier de facture électronique ne peut être écrit : ${cause}`,
  regle: (code) => `Contrôle de la facture électronique : émission refusée, le fichier de facture électronique enfreint la règle ${code} du validateur officiel ; transmettez ce code à l’administrateur.`,
};
// Consignes (avis, § 2.5 ; cadrage : « Autre signe : « à retirer ou à écrire en toutes lettres » »).
const VERS = (remplacement) => `à remplacer par « ${remplacement} »`;
const RETIRER = 'à retirer ou à écrire en toutes lettres';
const entree = (signe, lieux, consigne) => `« ${signe} » (${lieux}), ${consigne}`;

// Texte d'un PDF en lignes (blancs regroupés, séparateurs de page retirés), comme fichier-cii-facturx-fe3b.test.mjs.
async function lirePdf(octets) {
  const lecteur = new PDFParse({ data: new Uint8Array(octets) });
  try {
    const { text } = await lecteur.getText();
    const lignes = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && !/^-- \d+ of \d+ --$/.test(l));
    return { lignes, texte: lignes.join('\n') };
  } finally { await lecteur.destroy(); }
}

// ===========================================================================================================================
// Sans base : fonctions de signesFacturX.js (serveur compilé)
// ===========================================================================================================================
describe(TITRE_PUR, () => {
  let s;
  before(async () => { s = await import(MODULE); });

  // Avis, § 2.5 : les cinq remplacements, et eux seuls (Iris ne remplace rien lui-même ; il les propose).
  test('remplacements proposés : ceux de l’avis, § 2.5 (⌀ et ∅ en Ø, ℃ en °C, ㎡ en m², ㎥ en m³), et eux seuls', () => {
    assert.deepEqual([...s.REMPLACEMENTS_SIGNES], [['⌀', 'Ø'], ['∅', 'Ø'], ['℃', '°C'], ['㎡', 'm²'], ['㎥', 'm³']]);
  });

  // Cadrage, « Textes contrôlés : toutes les chaînes du modèle canonique, hors son contexte interne ». Modèle écrit à la main,
  // dans l'ordre des clés du modèle canonique (modeleCanonique.ts) : chaque lieu nommé comme à l'écran, un lieu une fois par
  // signe, signes dans l'ordre de leur première rencontre, contexte ignoré. Lectures écartées : contexte contrôlé (« 🔥 »
  // nommé) ; lieu répété (« société, société » pour la raison sociale et l'adresse) ; ligne comptée depuis 0 ; ligne propre
  // nommée ; un « ? » saisi ou un équivalent de même sens (≤, μ, espace fine insécable, U+00AD, U+200B) pris pour un signe.
  test('signesNonImprimes : chaque texte du modèle hors contexte, lieux nommés comme à l’écran, une fois chacun, dans l’ordre du modèle ; « ? » et équivalents ignorés', () => {
    const modele = {
      numero: 'F⌀',
      dateEmission: '2026-12-31',
      referenceAchat: 'BC ㎡ ≤ 3',
      cadre: '℃',
      notes: [{ code: 'AAB', texte: 'Escompte ㎥ ? μ' }],
      factureAnterieure: { numero: '🔧', date: null },
      vendeur: { raisonSociale: 'Vendeur ⌀', adresse: { ligne1: 'rue ⌀', ligne2: null } },
      acheteur: { raisonSociale: 'Client ⌀', adresse: { ligne1: 'rue\u202Fdu\u00ADClient\u200B' } },
      livraison: { datePrestation: null, lieu: { ligne1: 'Site ⌀' }, lieuTexte: null },
      paiement: { moyen: 'VIREMENT ⌀', iban: null, bic: null },
      totaux: { totalHt: 1, totalTtc: 1.2 },
      ventilation: [{ categorie: 'E', motif: 'Motif ⌀' }],
      lignes: [{ rang: 1, designation: 'propre 10 Ω, Łódź č' }, { rang: 2, designation: 'tube ⌀ 22, ⌀ 28' }],
      contexte: { typeClient: 'B2B_FRANCE 🔥', origine: '⌀ 🔥' },
    };
    assert.deepEqual([...s.signesNonImprimes(modele)], [
      ['⌀', ['pièce', 'société', 'client', 'lieu de livraison', 'paiement', 'ventilation de la TVA', 'ligne 2']],
      ['㎡', ['référence du bon de commande']],
      ['℃', ['catégorie d’opération']],
      ['㎥', ['conditions d’escompte']],
      ['🔧', ['facture d’origine']],
    ]);
  });

  // Cadrage : « un groupe de caractères (émoji composé, drapeau) est nommé entier ». Lectures écartées : découpe par point de
  // code (« 👨 », « 🔧 », « 🇫 », « 🇷 ») ; ZWJ (U+200D) nommé comme invisible ; deux graphèmes distincts confondus (🔧 seul et
  // 👨‍🔧) ; « e » suivi d'un accent combinant (recomposé « é ») refusé.
  test('signesNonImprimes : un émoji composé (👨‍🔧) et un drapeau (🇫🇷) jugés entiers, distincts de 🔧 seul ; lettre et accent combinant admis', () => {
    const modele = { lignes: [{ designation: 'de\u0301pannage 🔧 par 👨‍🔧 🇫🇷' }], contexte: {} };
    assert.deepEqual([...s.signesNonImprimes(modele)], [['🔧', ['ligne 1']], ['👨‍🔧', ['ligne 1']], ['🇫🇷', ['ligne 1']]]);
  });

  // Forme du refus (choix du code, à confirmer) : singulier ; pluriel ; trois lieux puis « , … » ; dix signes puis « ; … » ;
  // signe invisible nommé par son point de code, « à retirer ». Lectures écartées : pluriel figé ; quatre lieux nommés, ou
  // trois sans « , … » quand il y en a quatre ; onze signes nommés, ou dix sans « ; … » quand il y en a onze ; « , … » ou
  // « ; … » ajoutés à la limite exacte (trois lieux, dix signes) ; invisible écrit entre guillemets (illisible).
  test('refusSignes : singulier, pluriel, trois lieux au plus puis « , … », dix signes au plus puis « ; … », invisible nommé par son point de code', () => {
    assert.equal(s.refusSignes(new Map([['⌀', ['ligne 1', 'ligne 2']]])), TEXTES.un(entree('⌀', 'ligne 1, ligne 2', VERS('Ø'))));
    // Lot V1 de #352 : brouillon émis à la main (`brouillonReste`), renvoi à l'abandon ; sans lui (avoir, facturation automatique), aucun.
    assert.equal(s.refusSignes(new Map([['⌀', ['ligne 1']]]), true), TEXTES.unBrouillon(entree('⌀', 'ligne 1', VERS('Ø'))));
    assert.equal(s.refusSignes(new Map([['⌀', ['ligne 1']]]), false), TEXTES.un(entree('⌀', 'ligne 1', VERS('Ø'))));
    assert.equal(s.refusSignes(new Map([['⌀', ['ligne 1', 'ligne 2', 'ligne 3']]])), TEXTES.un(entree('⌀', 'ligne 1, ligne 2, ligne 3', VERS('Ø'))));
    assert.equal(s.refusSignes(new Map([['⌀', ['ligne 1', 'ligne 2', 'ligne 3', 'ligne 4']]])), TEXTES.un(entree('⌀', 'ligne 1, ligne 2, ligne 3, …', VERS('Ø'))));
    assert.equal(s.refusSignes(new Map([['\u200E', ['client']]])), TEXTES.un('U+200E (caractère invisible, client), à retirer'));
    assert.equal(s.refusSignes(new Map([['\u0305\u0305', ['ligne 1']]])), TEXTES.un('U+0305 U+0305 (caractère invisible, ligne 1), à retirer'));
    const dix = ['⌀', '∅', '℃', '㎡', '㎥', '🔧', '🔨', '🚿', '💧', '🔥'];
    const consignes = [VERS('Ø'), VERS('Ø'), VERS('°C'), VERS('m²'), VERS('m³'), RETIRER, RETIRER, RETIRER, RETIRER, RETIRER];
    const entrees = dix.map((signe, i) => entree(signe, 'ligne 1', consignes[i]));
    assert.equal(s.refusSignes(new Map(dix.map((signe) => [signe, ['ligne 1']]))), TEXTES.plusieurs(entrees));
    assert.equal(s.refusSignes(new Map([...dix, '⚡'].map((signe) => [signe, ['ligne 1']]))), TEXTES.plusieurs(entrees, true));
    assert.equal(s.refusSignes(new Map([['🔧', ['ligne 1']], ['\u200E', ['ligne 2']]])), TEXTES.plusieurs([entree('🔧', 'ligne 1', RETIRER), 'U+200E (caractère invisible, ligne 2), à retirer']));
  });

  // Règle de Q1 A pour un avoir : seuls ses signes absents des textes de sa facture d'origine, quel qu'y soit leur lieu.
  // Lectures écartées : tous les signes de l'avoir dès qu'un lui est propre ; comparaison par lieu (⌀ de la ligne 1 de l'avoir,
  // connu de l'origine au client, serait retenu) ; origine ignorée.
  test('signesPropres : sans origine, tous les signes ; avec origine, seuls ceux absents de ses textes, quel que soit leur lieu', () => {
    const avoir = { lignes: [{ designation: 'reprise ⌀ 22 à 60 ℃' }], contexte: {} };
    const origine = { acheteur: { raisonSociale: 'Client ⌀' }, lignes: [{ designation: 'tube 22' }], contexte: {} };
    assert.deepEqual([...s.signesPropres(avoir, null)], [['⌀', ['ligne 1']], ['℃', ['ligne 1']]]);
    assert.deepEqual([...s.signesPropres(avoir, origine)], [['℃', ['ligne 1']]]);
    assert.deepEqual([...s.signesPropres({ lignes: [{ designation: 'reprise ⌀' }], contexte: {} }, origine)], []);
    assert.deepEqual([...s.signesPropres({ lignes: [{ designation: 'reprise' }], contexte: {} }, origine)], []);
  });

  // Point 4 du rapport des tests, tranché par Claude Code pour le contrôle : le libellé d'unité d'une ligne, que le Factur-X imprime
  // pour BT-130 (le modèle n'en porte que le code), est contrôlé comme un texte imprimé en plus (`autres`, lieu « ligne N »), après
  // les textes du modèle ; un même signe au même lieu, dans la désignation et dans l'unité, n'y est nommé qu'une fois. Pour un
  // avoir, les unités de l'origine comptent parmi ses textes connus (`autresOrigine`). Lectures écartées : textes en plus ignorés ;
  // lieu répété (« ligne 1, ligne 1 ») ; unité propre de l'avoir tolérée parce que l'origine porte un autre signe ; unités de
  // l'origine ignorées (㎡ de l'avoir retenu alors que l'origine l'imprimait déjà).
  test('signesNonImprimes et signesPropres avec des textes imprimés en plus (libellés d’unité) : lieux fusionnés avec ceux du modèle, unités de l’origine connues', () => {
    const modele = { lignes: [{ designation: 'dalle ⌀ 12' }, { designation: 'pose' }], contexte: {} };
    const unites = [{ texte: '㎡', lieu: 'ligne 1' }, { texte: 'm²', lieu: 'ligne 2' }, { texte: '⌀ 40', lieu: 'ligne 3' }, { texte: '㎡', lieu: 'ligne 1' }];
    assert.deepEqual([...s.signesNonImprimes(modele, unites)], [['⌀', ['ligne 1', 'ligne 3']], ['㎡', ['ligne 1']]]);
    assert.deepEqual([...s.signesNonImprimes(modele)], [['⌀', ['ligne 1']]], 'sans textes en plus : le modèle seul');
    const avoir = { lignes: [{ designation: 'reprise' }], contexte: {} };
    const origine = { lignes: [{ designation: 'dalle ⌀' }], contexte: {} };
    assert.deepEqual([...s.signesPropres(avoir, origine, [{ texte: '㎡', lieu: 'ligne 1' }], [{ texte: '㎡', lieu: 'ligne 2' }])], [], '㎡ imprimé par une unité de l’origine : connu');
    assert.deepEqual([...s.signesPropres(avoir, origine, [{ texte: '㎡', lieu: 'ligne 1' }])], [['㎡', ['ligne 1']]], 'origine sans ㎡ : propre');
    assert.deepEqual([...s.signesPropres(avoir, origine, [{ texte: '㎡', lieu: 'ligne 1' }], [{ texte: '℃', lieu: 'ligne 1' }])], [['㎡', ['ligne 1']]], 'un autre signe de l’origine ne rend pas ㎡ connu');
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
    const b = banc('fe3c3');
    const o = outilsFe2b(b);
    const v = b.validateur;
    let cii; let lire; let annee; let uniteHeure; let client;
    // SIRET du banc : 73282932000074, d'où le SIREN 732829320 (identité de la société complète pour le circuit).
    const SIREN_SOCIETE = '732829320';
    const RAISON_SOCIALE_BANC = 'TEST Émetteur K-1b-1';
    const regler = (champs) => b.ok(b.appeler('put', '/company', champs));
    const controle = (valeur) => regler({ controleFactureElectronique: valeur });
    const NOMS_ENV = ['EFACTURE_VALIDATEUR_URL', 'EFACTURE_VALIDATEUR_DELAI_MS'];
    async function avecEnv(valeurs, parcours) {
      const avant = Object.fromEntries(NOMS_ENV.map((n) => [n, process.env[n]]));
      for (const [nom, valeur] of Object.entries(valeurs)) { if (valeur === undefined) delete process.env[nom]; else process.env[nom] = valeur; }
      try { return await parcours(); } finally {
        for (const nom of NOMS_ENV) { if (avant[nom] === undefined) delete process.env[nom]; else process.env[nom] = avant[nom]; }
      }
    }

    before(async () => {
      cii = await import('../dist/src/domaines/factures/fichierCii.js');
      lire = await import('../scripts/efacture/lire-facturx.mjs');
      annee = Number(b.jour.slice(0, 4));
      await regler({ siren: SIREN_SOCIETE, tvaIntra: `FR44${SIREN_SOCIETE}`, adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS` });
      uniteHeure = o.unite('h FE-3c-3');
      await o.creerCorrespondance(uniteHeure, 'HUR');
      await o.creerCorrespondance('période', 'C62');
      // Libellés d'unité du point 4 (mètre carré, MTK) : « ㎡ », que le Factur-X imprimerait « ? », et « m² », son remplacement.
      await o.creerCorrespondance('㎡', 'MTK');
      await o.creerCorrespondance('m²', 'MTK');
      client = await clientDe('B2B_FRANCE');
      await controle(true);
      assert.equal(process.env.EFACTURE_VALIDATEUR_URL, v.url, 'banc : adresse posée sur le faux validateur');
    });
    // Entre deux tests : faux validateur « valide », adresse posée sur lui, délai par défaut, réglage activé, raison sociale du
    // banc.
    afterEach(async () => {
      v.reinitialiser();
      process.env.EFACTURE_VALIDATEUR_URL = v.url;
      delete process.env.EFACTURE_VALIDATEUR_DELAI_MS;
      await regler({ controleFactureElectronique: true, raisonSociale: RAISON_SOCIALE_BANC });
    });

    // --- Clients ---
    // « B2B France » complet (SIREN, adresse électronique de facturation BT-49, site en France) ; autres types : site seul.
    async function clientDe(typeClient, { codePays = 'FR', tvaIntra, nom, adresse = '5 rue des Signes' } = {}) {
      let fiche;
      for (let essai = 1; ; essai += 1) {
        const s = typeClient === 'B2B_FRANCE' ? b.sirenLibre() : null;
        const res = await b.appeler('post', '/clients', {
          raisonSociale: nom ?? `TEST FE-3c-3 ${typeClient} ${b.suffixe()}`, typeClient, ...(s ? { siren: s, adresseFacturationElectronique: s } : {}), ...(tvaIntra ? { tvaIntra } : {}),
        });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        fiche = res.body;
        break;
      }
      const site = await b.ok(b.appeler('post', `/clients/${fiche.id}/sites`, { nom: `TEST Facturation FE-3c-3 ${b.suffixe()}`, adresse, codePostal: codePays === 'FR' ? '14000' : '10115', ville: codePays === 'FR' ? 'Caen' : 'Berlin', codePays, estSiteFacturation: true }), 201);
      return { ...fiche, site };
    }

    // --- Pièces ---
    const L = (extra = {}) => ({ designation: `TEST FE-3c-3 ligne ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20, unite: uniteHeure, ...extra });
    const brouillon = (pour = client, lignes = [L()], auth = b.par('SA')) => o.brouillon(lignes, auth, pour);
    const etatPiece = async (id) => (await b.sql.query(`SELECT "statut", "type", "numero", "annee", "emisLe", "identiteEmetteurId", "clientTypeClient", "totalHt"::text, "totalTtc"::text
      FROM "Facture" WHERE "id" = $1`, [id])).rows[0];
    const numero = (rang, prefixe = 'F') => `${prefixe}${annee}-${String(rang).padStart(4, '0')}`;
    const sequenceAvoir = async () => (await b.sql.query('SELECT "dernierNumero" FROM "SequenceAvoir" WHERE "annee" = $1', [annee])).rows[0]?.dernierNumero ?? 0;
    const avoirsDe = async (id) => (await b.sql.query('SELECT "id", "numero", "estAvoirAnnulation" FROM "Facture" WHERE "factureOrigineId" = $1 AND "type" = \'AVOIR\' ORDER BY "createdAt", "id"', [id])).rows;
    // Rangs des factures numérotées de l'année : de 1 à n sans trou.
    const sansTrou = async () => {
      const rangs = (await b.sql.query('SELECT "numero" FROM "Facture" WHERE "type" = \'FACTURE\' AND "annee" = $1 AND "numero" IS NOT NULL', [annee])).rows.map((r) => Number(r.numero.split('-').pop())).sort((x, y) => x - y);
      assert.deepEqual(rangs, Array.from({ length: rangs.length }, (_, i) => i + 1), 'numéros des factures de l’année : de 1 à n, sans trou');
      assert.equal(await b.sequence(annee), rangs.length, 'séquence au dernier numéro attribué');
    };
    // Refus de l'émission : statut et message exacts, empreinte de toute la base inchangée, séquence au même rang, brouillon
    // intact, validateur jamais appelé (le refus précède l'appel).
    const emissionRefusee = async (id, message, quoi, { auth = b.par('SA'), appels = 0 } = {}) => {
      const sequence = await b.sequence(annee);
      const avant = await etatPiece(id);
      v.reinitialiser();
      await b.refuse(() => b.emettre(id, auth), 409, message, quoi);
      assert.equal(v.nombreAppels, appels, `${quoi} : ${appels} appel(s) au validateur`);
      assert.equal(await b.sequence(annee), sequence, `${quoi} : aucun numéro pris`);
      const apres = await etatPiece(id);
      assert.deepEqual(apres, avant, `${quoi} : brouillon inchangé`);
      assert.deepEqual([apres.statut, apres.numero, apres.identiteEmetteurId], ['BROUILLON', null, null], `${quoi} : brouillon sans numéro ni copie`);
    };
    // Émission admise : numéro suivant de la séquence.
    const emissionAdmise = async (id, quoi, auth = b.par('SA')) => {
      const sequence = await b.sequence(annee);
      const res = await b.emettre(id, auth);
      assert.equal(res.status, 200, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      assert.deepEqual([res.body.statut, res.body.numero], ['EMISE', numero(sequence + 1)], `${quoi} : émise au numéro suivant`);
      return res.body;
    };
    const facture = async (lignes, pour = client) => emissionAdmise((await brouillon(pour, lignes)).id, 'facture d’origine');
    const fichierDe = (id) => cii.fichierCiiDeLaPiece(b.prisma, id);
    const facturX = (id) => b.appeler('get', `/factures/${id}/factur-x.pdf`);
    const lignesEnBase = async (id) => (await b.sql.query('SELECT "designation" FROM "FactureLigne" WHERE "factureId" = $1 ORDER BY "ordre"', [id])).rows.map((r) => r.designation);

    // =======================================================================================================================
    // Critère 1 : ⌀ refusé en proposant Ø, sans numéro ni appel ; corrigé, émis, Factur-X fidèle au fichier
    // =======================================================================================================================

    // Critère 1. Le refus nomme ⌀, son lieu (ligne 1) et Ø ; aucun numéro pris, rien d'écrit, validateur jamais appelé. La
    // désignation d'une ligne ne se modifie pas sur un brouillon (seules l'unité et le cas de TVA à 0 % le peuvent) : la pièce
    // corrigée est le brouillon ressaisi en « Ø », qui prend le numéro que le refus n'a pas pris ; son Factur-X porte le fichier
    // CII de FE-3a et imprime la ligne telle qu'au fichier, sans « ? ». Lectures écartées : refus après la prise du numéro (rang
    // perdu, trou) ; refus après l'appel au validateur (un appel) ; ⌀ seulement signalé (émise) ; Ø refusé à son tour ; Factur-X
    // dont la ligne différerait du fichier.
    test('critère 1 : « tube ⌀ 22 » refusé (409) en proposant « Ø », sans numéro ni appel au validateur ; ressaisi en « Ø », émis au numéro suivant, et son Factur-X imprime la ligne telle qu’au fichier CII', async () => {
      const rang = (await b.sequence(annee)) + 1;
      const p = await brouillon(client, [L({ designation: 'TEST FE-3c-3 tube ⌀ 22', prixUnitaireHt: 8 })]);
      await emissionRefusee(p.id, TEXTES.unBrouillon(entree('⌀', 'ligne 1', VERS('Ø'))), '⌀ dans la ligne 1');
      const corrigee = await brouillon(client, [L({ designation: 'TEST FE-3c-3 tube Ø 22', prixUnitaireHt: 8 })]);
      v.reinitialiser();
      const emise = await emissionAdmise(corrigee.id, 'ligne corrigée en Ø');
      assert.equal(emise.numero, numero(rang), 'le numéro que le refus n’a pas pris');
      assert.equal(v.nombreAppels, 1, 'pièce corrigée : soumise au validateur');
      const xml = await fichierDe(corrigee.id);
      assert.ok(xml.includes('<ram:Name>TEST FE-3c-3 tube Ø 22</ram:Name>'), 'le fichier CII porte la ligne en Ø');
      assert.equal(v.corpsRecus[0], xml, 'fichier validé = fichier de la pièce émise');
      const res = await facturX(corrigee.id);
      assert.equal(res.status, 200);
      const lu = lire.lireFacturX(res.body);
      assert.deepEqual(lu.erreurs, [], 'structure du Factur-X');
      assert.equal(lu.xml, xml, 'XML joint identique au fichier CII');
      const pdf = await lirePdf(res.body);
      const rangee = pdf.lignes.find((l) => l.startsWith('TEST FE-3c-3 tube '));
      assert.ok(rangee?.startsWith('TEST FE-3c-3 tube Ø 22 '), `ligne imprimée telle qu’au fichier : ${rangee}\n${pdf.texte}`);
      assert.ok(!pdf.texte.includes('?'), `aucun « ? » imprimé dans le Factur-X\n${pdf.texte}`);
      // Le brouillon refusé reste un brouillon sans numéro.
      assert.deepEqual([(await etatPiece(p.id)).statut, (await etatPiece(p.id)).numero], ['BROUILLON', null]);
      await sansTrou();
    });

    // Point 4 du rapport des tests, tranché par Claude Code pour le contrôle : le libellé d'unité d'une ligne (« ㎡ », code MTK au
    // fichier CII) s'imprime au Factur-X dans la colonne des quantités, où il représente BT-130 ; avant le lot, la pièce était émise
    // et la ligne imprimée « TEST peinture murale 12 ? 10,00 € 20 % 120,00 € ». Refusé (« ligne 1 », ㎡ → m²), sans numéro ni appel ;
    // l'unité corrigée en « m² » (même code MTK) sur le même brouillon, émis au numéro que le refus n'a pas pris, ligne imprimée
    // « 12 m² », sans « ? ». Une désignation et une unité portant ㎡ à la même ligne : un seul lieu ; ⌀ en désignation de la ligne 1
    // et ㎡ en unité de la ligne 2 : les deux, dans l'ordre du modèle puis des unités. Lectures écartées : unité non contrôlée (le
    // code MTK du fichier est sans signe) ; lieu de l'unité compté depuis 0 ou nommé « pièce » ; lieu répété ; unité corrigée
    // refusée à son tour.
    test('unité d’une ligne : « ㎡ » refusée (ligne 1) en proposant « m² », sans numéro ni appel ; corrigée en « m² » sur le même brouillon, émise au numéro suivant et imprimée « 12 m² » sans « ? »', async () => {
      const rang = (await b.sequence(annee)) + 1;
      const p = await brouillon(client, [L({ designation: 'TEST FE-3c-3 peinture murale', quantite: 12, prixUnitaireHt: 10, unite: '㎡' })]);
      await emissionRefusee(p.id, TEXTES.unBrouillon(entree('㎡', 'ligne 1', VERS('m²'))), 'unité ㎡ à la ligne 1');
      const meme = await brouillon(client, [L({ designation: 'TEST FE-3c-3 dalle 12 ㎡', unite: '㎡' })]);
      await emissionRefusee(meme.id, TEXTES.unBrouillon(entree('㎡', 'ligne 1', VERS('m²'))), '㎡ en désignation et en unité de la ligne 1');
      const deux = await brouillon(client, [L({ designation: 'TEST FE-3c-3 tube ⌀ 22' }), L({ unite: '㎡' })]);
      await emissionRefusee(deux.id, TEXTES.plusieursBrouillon([entree('⌀', 'ligne 1', VERS('Ø')), entree('㎡', 'ligne 2', VERS('m²'))]), '⌀ en désignation de la ligne 1, ㎡ en unité de la ligne 2');
      await b.ok(o.patch(p.id, p.lignes[0].id, { unite: 'm²' }));
      v.reinitialiser();
      const emise = await emissionAdmise(p.id, 'unité corrigée en m² : même brouillon émis');
      assert.equal(emise.numero, numero(rang), 'le numéro que les refus n’ont pas pris');
      assert.equal(v.nombreAppels, 1, 'soumise au validateur');
      const xml = await fichierDe(p.id);
      assert.ok(xml.includes('unitCode="MTK"'), 'le fichier CII porte le code MTK');
      const res = await facturX(p.id);
      assert.equal(res.status, 200);
      const pdf = await lirePdf(res.body);
      const rangee = pdf.lignes.find((l) => l.startsWith('TEST FE-3c-3 peinture murale '));
      assert.ok(rangee?.startsWith('TEST FE-3c-3 peinture murale 12 m² '), `unité imprimée « m² » : ${rangee}\n${pdf.texte}`);
      assert.ok(!pdf.texte.includes('?'), `aucun « ? » imprimé dans le Factur-X\n${pdf.texte}`);
      await sansTrou();
    });

    // =======================================================================================================================
    // Critères 2 et 3 : émojis, signe invisible, équivalents admis
    // =======================================================================================================================

    // Critère 2 : un émoji est refusé, à retirer ; un groupe de caractères (émoji composé, drapeau) est nommé entier (cadrage).
    // Lectures écartées : découpe par point de code (« 👨 » ; « 🇫 » ; « 🇷 », ou 👨‍🔧 confondu avec 🔧 seul) ; ZWJ nommé
    // invisible ; un remplacement inventé pour un émoji ; pluriel figé ou singulier compté sur les occurrences.
    test('critère 2 : émoji simple, émoji composé (👨‍🔧) et drapeau (🇫🇷) refusés et nommés entiers, « à retirer ou à écrire en toutes lettres », sans numéro ni appel', async () => {
      const p = await brouillon(client, [L({ designation: 'TEST FE-3c-3 dépannage 🔧 par 👨‍🔧 🇫🇷 🔧' })]);
      await emissionRefusee(p.id, TEXTES.plusieursBrouillon([entree('🔧', 'ligne 1', RETIRER), entree('👨‍🔧', 'ligne 1', RETIRER), entree('🇫🇷', 'ligne 1', RETIRER)]), 'émojis');
      const seul = await brouillon(client, [L({ designation: 'TEST FE-3c-3 dépannage 👨‍🔧' })]);
      await emissionRefusee(seul.id, TEXTES.unBrouillon(entree('👨‍🔧', 'ligne 1', RETIRER)), 'émoji composé seul');
      await sansTrou();
    });

    // Périmètre : un signe invisible que le Factur-X imprimerait « ? » (marque de gauche à droite U+200E, collée d'un texte) est
    // nommé par son point de code, « à retirer ». Lectures écartées : invisible cité entre guillemets (illisible à l'écran) ;
    // consigne « à écrire en toutes lettres » ; invisible ignoré (émis, imprimé « ? »).
    test('signe invisible (U+200E) : refusé, nommé par son point de code, « caractère invisible », à retirer', async () => {
      const p = await brouillon(client, [L({ designation: `TEST FE-3c-3 texte\u200Ecollé ${b.suffixe()}` })]);
      await emissionRefusee(p.id, TEXTES.unBrouillon('U+200E (caractère invisible, ligne 1), à retirer'), 'U+200E');
    });

    // Critère 3 et avis, § 2.5 : les équivalents de même sens ne sont pas refusés (≤ en <=, ≥ en >=, μ en µ, espaces
    // typographiques U+202F et U+2009) ; les caractères que les polices incorporées dessinent (Ω, ł, Ł, č, ő) ; les invisibles que
    // le Factur-X retire sans « ? » (U+00AD, U+200B) ; une lettre suivie d'un accent combinant (recomposée) ; un « ? » saisi.
    // Lectures écartées : tout caractère hors WinAnsi refusé (Ω, ł, č imprimés tels quels depuis FE-3b) ; un « ? » saisi pris pour
    // un « ? » imprimé ; refus d'un invisible que le Factur-X retire.
    test('critère 3 : ≤, ≥, μ, espaces typographiques, Ω, ł, Ł, č, ő, U+00AD, U+200B, accent combinant et « ? » saisi ne sont pas refusés : émise au numéro suivant, validateur appelé', async () => {
      const designation = 'TEST FE-3c-3 ≤ 10 μF ≥ 2\u202F€\u2009x, 10 Ω, Łódź č ő, ca\u00ADble\u200B, re\u0301sistance ?';
      const p = await brouillon(client, [L({ designation })]);
      v.reinitialiser();
      await emissionAdmise(p.id, 'équivalents et lettres dessinées');
      assert.equal(v.nombreAppels, 1, 'soumise au validateur');
      await sansTrou();
    });

    // =======================================================================================================================
    // Lieux : ligne N, client, société, référence d'achat, mentions ; copie prise à l'émission
    // =======================================================================================================================

    // Cadrage : « Le refus nomme chaque signe, son lieu (« ligne 2 », « client »…) ». Client : la raison sociale, copiée à la
    // création du brouillon (choix 11 du cadrage FE-2 v2, schema.prisma), et l'adresse du site de facturation, copiée à
    // l'émission (FE-2a-2). Raison sociale corrigée sur la fiche : le brouillon déjà créé garde sa copie (toujours refusé), un
    // brouillon créé ensuite s'émet ; adresse du site corrigée : le même brouillon s'émet. Ligne 2 seule fautive : « ligne 2 ».
    // Deux lieux d'un même signe : nommés une fois chacun, client avant les lignes (ordre du modèle). Lectures écartées : lieu
    // absent ou générique (« pièce ») ; ligne comptée depuis 0 ; contrôle sur la fiche du jour plutôt que sur les copies de la
    // pièce (le brouillon à la raison sociale copiée serait émis) ; adresse du client non contrôlée.
    test('lieux : « client » (raison sociale copiée au brouillon, adresse du site copiée à l’émission, corrigées sur la fiche), « ligne 2 », et deux lieux d’un même signe', async () => {
      const fautif = await clientDe('B2B_FRANCE', { nom: `TEST FE-3c-3 client ⌀ ${b.suffixe()}` });
      const p = await brouillon(fautif, [L()]);
      await emissionRefusee(p.id, TEXTES.unBrouillon(entree('⌀', 'client', VERS('Ø'))), '⌀ dans la raison sociale du client');
      const deux = await brouillon(fautif, [L(), L({ designation: 'TEST FE-3c-3 tube ⌀ 28' })]);
      await emissionRefusee(deux.id, TEXTES.unBrouillon(entree('⌀', 'client, ligne 2', VERS('Ø'))), '⌀ au client et à la ligne 2');
      const ligne2 = await brouillon(client, [L(), L({ designation: 'TEST FE-3c-3 cuve 60 ℃' })]);
      await emissionRefusee(ligne2.id, TEXTES.unBrouillon(entree('℃', 'ligne 2', VERS('°C'))), '℃ à la ligne 2');
      await b.ok(b.appeler('put', `/clients/${fautif.id}`, { raisonSociale: `TEST FE-3c-3 client Ø ${b.suffixe()}` }));
      await emissionRefusee(p.id, TEXTES.unBrouillon(entree('⌀', 'client', VERS('Ø'))), 'raison sociale copiée au brouillon : toujours refusé');
      await emissionAdmise((await brouillon(fautif, [L()])).id, 'brouillon créé après la correction de la fiche');
      const adresse = await clientDe('B2B_FRANCE', { adresse: '4 allée ∅ des Signes' });
      const q = await brouillon(adresse, [L()]);
      await emissionRefusee(q.id, TEXTES.unBrouillon(entree('∅', 'client', VERS('Ø'))), '∅ dans l’adresse du site de facturation');
      await b.ok(b.appeler('put', `/clients/${adresse.id}/sites/${adresse.site.id}`, { adresse: '4 allée Ø des Signes' }));
      await emissionAdmise(q.id, 'adresse du site corrigée : même brouillon émis');
      await sansTrou();
    });

    // Société : raison sociale de l'émetteur, copiée à l'émission (« société ») ; référence d'achat du brouillon (« référence
    // d’achat »), corrigée par PATCH /brouillon : même brouillon émis. Lectures écartées : identité de la société ou référence
    // d'achat non contrôlées (émises avec « ? » imprimé) ; remplacement de ℃ ou de ㎡ autre que celui de l'avis.
    test('lieux : « société » (raison sociale de l’émetteur, ℃ → °C) et « référence du bon de commande » (㎡ → m², corrigée sur le brouillon : même brouillon émis)', async () => {
      const p = await brouillon(client, [L()]);
      await regler({ raisonSociale: 'TEST Émetteur ℃ FE-3c-3' });
      await emissionRefusee(p.id, TEXTES.unBrouillon(entree('℃', 'société', VERS('°C'))), '℃ dans la raison sociale de la société');
      await regler({ raisonSociale: RAISON_SOCIALE_BANC });
      await b.ok(b.modifierBrouillon(p.id, { referenceAchat: `BC ㎡ ${b.suffixe()}` }));
      await emissionRefusee(p.id, TEXTES.unBrouillon(entree('㎡', 'référence du bon de commande', VERS('m²'))), '㎡ dans la référence du bon de commande');
      await b.ok(b.modifierBrouillon(p.id, { referenceAchat: `BC m² ${b.suffixe()}` }));
      await emissionAdmise(p.id, 'référence d’achat corrigée : même brouillon émis');
      await sansTrou();
    });

    // Mentions : un texte des mentions légales publiées (escompte), copié en note du fichier (BG-1) : « mentions », ㎥ → m³.
    // Lecture écartée : notes du fichier non contrôlées. Les mentions du banc sont republiées ensuite, même en cas d'échec.
    test('lieux : « conditions d’escompte » (texte d’escompte des mentions publiées, ㎥ → m³) ; mentions republiées : émise', async () => {
      const p = await brouillon(client, [L()]);
      try {
        await b.publierMentions({ escompte: 'TEST Escompte de 2 % par ㎥ réglé comptant.', nom: 'mentions FE-3c-3' });
        await emissionRefusee(p.id, TEXTES.unBrouillon(entree('㎥', 'conditions d’escompte', VERS('m³'))), '㎥ dans les mentions');
      } finally {
        await b.republier(b.mentions);
      }
      await emissionAdmise(p.id, 'mentions du banc republiées');
    });

    // =======================================================================================================================
    // Plafonds : trois lieux, dix signes ; singulier
    // =======================================================================================================================

    // Choix du code, à confirmer (cadrage : « dix signes au plus ») : trois lieux par signe, puis « , … » ; dix signes, puis
    // « ; … » ; un signe répété dans une ligne compte une fois. Lectures écartées : quatre lieux nommés ; trois sans « , … » quand
    // il y en a quatre ; « , … » à la limite exacte ; lieu répété (« ligne 1, ligne 1 ») ; onze signes nommés ; dix sans « ; … »
    // quand il y en a onze ; « ; … » à la limite exacte ; pluriel sur deux occurrences d'un même signe.
    test('plafonds : trois lieux puis « , … » (quatre lignes), trois lieux exacts sans « … », signe répété nommé une fois au singulier ; dix signes, puis onze avec « ; … »', async () => {
      const tube = (n) => L({ designation: `TEST FE-3c-3 tube ⌀ ${n}` });
      const quatre = await brouillon(client, [tube(12), tube(14), tube(16), tube(18)]);
      await emissionRefusee(quatre.id, TEXTES.unBrouillon(entree('⌀', 'ligne 1, ligne 2, ligne 3, …', VERS('Ø'))), '⌀ sur quatre lignes');
      const trois = await brouillon(client, [tube(12), L(), tube(16), L({ designation: 'TEST FE-3c-3 tube ⌀ 18 et ⌀ 20' })]);
      await emissionRefusee(trois.id, TEXTES.unBrouillon(entree('⌀', 'ligne 1, ligne 3, ligne 4', VERS('Ø'))), '⌀ sur trois lignes, deux fois sur la dernière');
      const signes = ['⌀', '∅', '℃', '㎡', '㎥', '🔧', '🔨', '🚿', '💧', '🔥'];
      const consignes = [VERS('Ø'), VERS('Ø'), VERS('°C'), VERS('m²'), VERS('m³'), RETIRER, RETIRER, RETIRER, RETIRER, RETIRER];
      const entrees = signes.map((signe, i) => entree(signe, 'ligne 1', consignes[i]));
      const dix = await brouillon(client, [L({ designation: `TEST FE-3c-3 ${signes.join(' ')}` })]);
      await emissionRefusee(dix.id, TEXTES.plusieursBrouillon(entrees), 'dix signes');
      const onze = await brouillon(client, [L({ designation: `TEST FE-3c-3 ${signes.join(' ')} ⚡` })]);
      await emissionRefusee(onze.id, TEXTES.plusieursBrouillon(entrees, true), 'onze signes');
      await sansTrou();
    });

    // =======================================================================================================================
    // Critère 4 : réglage désactivé, clients hors du circuit
    // =======================================================================================================================

    // N2 du cadrage v2 et critère 4 : réglage désactivé, aucun refus ni appel (la pièce s'émet, son Factur-X imprime « ? » comme
    // depuis FE-3b, hors du lot) ; réglage activé, client particulier, B2B UE ou B2B hors UE : aucun refus. Lectures écartées :
    // refus pour tout client ; refus réglage désactivé ; refus à la saisie (le brouillon se crée dans tous les cas).
    test('critère 4 : réglage désactivé, ⌀ et 🔧 émis sans refus ni appel ; réglage activé, clients particulier, B2B UE et B2B hors UE émis sans refus', async () => {
      const designation = 'TEST FE-3c-3 tube ⌀ 22 🔧';
      await controle(false);
      v.reinitialiser();
      await emissionAdmise((await brouillon(client, [L({ designation })])).id, 'réglage désactivé');
      await controle(true);
      const autres = [await clientDe('PARTICULIER'), await clientDe('B2B_UE', { codePays: 'DE', tvaIntra: 'DE123456789' }), await clientDe('B2B_HORS_UE', { codePays: 'DE' })];
      for (const autre of autres) {
        const p = await brouillon(autre, [L({ designation })]);
        // La facture d'un particulier porte la date de la prestation (règle existante, hors du lot).
        if (autre.typeClient === 'PARTICULIER') await b.ok(b.modifierBrouillon(p.id, { datePrestation: fr(b.jour) }));
        await emissionAdmise(p.id, `client ${autre.typeClient}, réglage activé`);
      }
      assert.equal(v.nombreAppels, 0, 'aucun appel au validateur');
      await sansTrou();
    });

    // =======================================================================================================================
    // Ordre : après l'écriture du fichier, avant l'appel au validateur
    // =======================================================================================================================

    // FE-3c-2 (v2, C1) : un caractère que XML 1.0 n'admet pas garde son refus « ne peut être écrit » ; cadrage de FE-3c-3 : le
    // refus des signes vient « avant l'appel au validateur » : un service qui refuserait (BR-CO-15) ou muet (adresse absente) n'est
    // ni appelé ni attendu. Lectures écartées : refus des signes rendu à la place du refus du générateur ; contrôle placé après
    // l'appel (un appel, 409 de la règle ou 503 du service muet).
    test('ordre : U+000B et ⌀ ensemble, refus « ne peut être écrit » de FE-3c-2 ; ⌀ face à un validateur qui refuserait ou muet : refus des signes (409), aucun appel', async () => {
      const p = await brouillon(client, [L({ designation: 'TEST FE-3c-3 tube ⌀ 22\u000Bcollé' })]);
      await emissionRefusee(p.id, TEXTES.impossible('ram:Name porte un caractère que XML 1.0 n’admet pas (U+000B).'), 'U+000B et ⌀');
      const q = await brouillon(client, [L({ designation: 'TEST FE-3c-3 tube ⌀ 22' })]);
      const message = TEXTES.unBrouillon(entree('⌀', 'ligne 1', VERS('Ø')));
      v.regler({ erreurs: ['BR-CO-15'] });
      const sequence = await b.sequence(annee);
      await b.refuse(() => b.emettre(q.id), 409, message, '⌀, validateur qui refuserait');
      assert.equal(v.nombreAppels, 0, 'validateur non appelé');
      await avecEnv({ EFACTURE_VALIDATEUR_URL: undefined }, () => b.refuse(() => b.emettre(q.id), 409, message, '⌀, validateur muet'));
      assert.equal(await b.sequence(annee), sequence, 'aucun numéro pris');
      // Contre-épreuve : le même validateur, sur une pièce sans signe, est bien appelé et refuse.
      const r = await brouillon(client, [L()]);
      v.reinitialiser().regler({ erreurs: ['BR-CO-15'] });
      await b.refuse(() => b.emettre(r.id), 409, TEXTES.regle('BR-CO-15'), 'pièce sans signe, validateur qui refuse');
      assert.equal(v.nombreAppels, 1, 'pièce sans signe : validateur appelé');
    });

    // =======================================================================================================================
    // Comptes : mêmes refus pour chaque compte qui émet ; gardes avant tout contrôle
    // =======================================================================================================================

    // Les comptes de la gestion des factures (administration, direction, assistante technique) reçoivent le même 409 ; un
    // technicien (403), une clé d'intégration et l'absence de session (401) sont refusés par la garde, sans appel. Lectures
    // écartées : refus réservé à un seul type de compte ; contrôle avant la garde.
    test('comptes : direction et assistante technique reçoivent le même refus que l’administration ; technicien 403, clé d’intégration et sans session 401, rien d’écrit', async () => {
      const message = TEXTES.unBrouillon(entree('⌀', 'ligne 1', VERS('Ø')));
      const p = await brouillon(client, [L({ designation: 'TEST FE-3c-3 tube ⌀ 22' })], b.par('AT'));
      for (const code of ['SA', 'AD', 'DIR', 'AT']) await emissionRefusee(p.id, message, `compte ${code}`, { auth: b.par(code) });
      const cle = await o.cleIntegration();
      await b.refuse(() => b.emettre(p.id, b.par('TECH')), 403, undefined, 'technicien');
      await b.refuse(() => b.emettre(p.id, b.entete(cle.apiKey)), 401, undefined, 'clé d’intégration');
      await b.refuse(() => b.emettre(p.id, null), 401, undefined, 'sans session');
    });

    // =======================================================================================================================
    // Critère 5 : avoirs (règle de Q1 A : seuls les signes absents des textes de la facture d'origine)
    // =======================================================================================================================

    // Avoir total (POST /annuler) d'une facture émise avec ⌀ réglage désactivé, puis réglage activé : admis (⌀ connu de
    // l'origine), au numéro suivant des avoirs, un seul appel (l'avoir). Société renommée avec ℃ après l'émission de l'origine :
    // l'avoir, qui fige l'identité du jour, porte ℃ propre : refusé pour ℃ seul (et non pour ⌀), rien d'écrit. Lectures
    // écartées : avoir refusé pour tous ses signes ; règle de Q1 A ignorée (⌀ refusé) ; comparaison par lieu.
    test('critère 5, avoir total : origine émise avec ⌀ réglage désactivé, avoir admis réglage activé ; société renommée avec ℃ : avoir refusé pour ℃ seul, rien d’écrit, aucun rang pris', async () => {
      await controle(false);
      const f = await facture([L({ designation: 'TEST FE-3c-3 tube ⌀ 22' })]);
      const g = await facture([L({ designation: 'TEST FE-3c-3 tube ⌀ 28' })]);
      await controle(true);
      assert.ok((await fichierDe(f.id)).includes('⌀'), 'le fichier CII de l’origine porte ⌀');
      const sequence = await sequenceAvoir();
      await regler({ raisonSociale: 'TEST Émetteur ℃ FE-3c-3' });
      v.reinitialiser();
      await b.refuse(() => b.avoirTotal(g.id), 409, TEXTES.un(entree('℃', 'société', VERS('°C'))), 'avoir total, ℃ propre à la société de l’avoir');
      assert.equal(v.nombreAppels, 0, 'aucun appel');
      assert.equal(await sequenceAvoir(), sequence, 'aucun rang d’avoir pris');
      assert.equal((await etatPiece(g.id)).statut, 'EMISE', 'origine non annulée');
      await regler({ raisonSociale: RAISON_SOCIALE_BANC });
      v.reinitialiser();
      const annulee = await b.ok(b.avoirTotal(f.id));
      assert.equal(annulee.avoir?.numero, numero(sequence + 1, 'A'), 'avoir total au numéro suivant');
      assert.ok((await lignesEnBase(annulee.avoir.id)).some((d) => d.includes('⌀')), 'l’avoir total porte ⌀');
      assert.equal(v.nombreAppels, 1, 'avoir admis : un appel, l’avoir');
    });

    // Critère 5, avoir partiel (POST /avoirs) d'une facture émise avec ⌀ réglage désactivé : une ligne qui ajoute ℃ est refusée
    // pour ℃ seul, même si elle porte aussi ⌀ ; ⌀ seul ou °C : émis. Avoir partiel d'une facture sans signe : 🔧 refusé. Lectures
    // écartées : avoir refusé pour ⌀ (connu) ; ℃ toléré parce que l'origine porte un autre signe ; origine ignorée (refus de ⌀).
    test('critère 5, avoir partiel : ligne ajoutant ℃ refusée pour ℃ seul (même avec ⌀ connu), rien d’écrit ; ⌀ seul et °C émis ; origine sans signe : 🔧 refusé', async () => {
      await controle(false);
      const f = await facture([L({ designation: 'TEST FE-3c-3 tube ⌀ 22', prixUnitaireHt: 300 })]);
      await controle(true);
      const ligne = (designation) => [{ designation, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 20, tauxTva: 20, unite: uniteHeure }];
      const sequence = await sequenceAvoir();
      v.reinitialiser();
      await b.refuse(() => o.avoirPartiel(f.id, ligne('TEST FE-3c-3 reprise ⌀ 22 à 60 ℃')), 409, TEXTES.un(entree('℃', 'ligne 1', VERS('°C'))), 'avoir partiel, ℃ propre');
      assert.equal(v.nombreAppels, 0, 'aucun appel');
      assert.equal(await sequenceAvoir(), sequence, 'aucun rang pris');
      assert.deepEqual(await avoirsDe(f.id), [], 'aucun avoir');
      const a1 = await b.ok(o.avoirPartiel(f.id, ligne('TEST FE-3c-3 reprise ⌀ 22')), 201);
      assert.equal(a1.numero, numero(sequence + 1, 'A'), '⌀ connu de l’origine : émis au rang suivant');
      assert.equal(v.nombreAppels, 1);
      await b.ok(o.avoirPartiel(f.id, ligne('TEST FE-3c-3 reprise à 60 °C')), 201);
      const g = await facture([L({ prixUnitaireHt: 300 })]);
      const avant = await sequenceAvoir();
      await b.refuse(() => o.avoirPartiel(g.id, ligne('TEST FE-3c-3 reprise 🔧')), 409, TEXTES.un(entree('🔧', 'ligne 1', RETIRER)), 'avoir partiel, origine sans signe');
      assert.equal(await sequenceAvoir(), avant);
    });

    // Point 4, règle de Q1 A : deux factures émises réglage désactivé avec une ligne en « ㎡ » ; réglage activé, l'avoir total de
    // l'une (lignes et unités recopiées) est admis, ㎡ étant imprimé par une unité de l'origine ; un avoir partiel en « ㎡ » de
    // l'autre aussi (une facture qui porte un avoir partiel ne s'annule plus en totalité, règle existante). D'une origine sans ㎡, l'avoir partiel en « ㎡ » est refusé (« ligne 1 », m²), rien d'écrit. Lectures
    // écartées : unités de l'origine ignorées (avoirs de F refusés) ; unités de l'avoir ignorées (avoir de G émis).
    test('critère 5 et unité : origine émise en « ㎡ » réglage désactivé, avoir partiel en « ㎡ » et avoir total admis réglage activé ; origine sans ㎡ : avoir partiel en « ㎡ » refusé, rien d’écrit', async () => {
      await controle(false);
      const f = await facture([L({ designation: 'TEST FE-3c-3 chape', quantite: 12, prixUnitaireHt: 25, unite: '㎡' })]);
      const h = await facture([L({ designation: 'TEST FE-3c-3 carrelage', quantite: 12, prixUnitaireHt: 30, unite: '㎡' })]);
      await controle(true);
      const g = await facture([L({ prixUnitaireHt: 300 })]);
      const ligne = (designation) => [{ designation, nature: 'PRESTATION', quantite: 2, prixUnitaireHt: 10, tauxTva: 20, unite: '㎡' }];
      const sequence = await sequenceAvoir();
      v.reinitialiser();
      await b.refuse(() => o.avoirPartiel(g.id, ligne('TEST FE-3c-3 reprise chape')), 409, TEXTES.un(entree('㎡', 'ligne 1', VERS('m²'))), 'avoir partiel en ㎡, origine sans ㎡');
      assert.equal(v.nombreAppels, 0, 'aucun appel');
      assert.equal(await sequenceAvoir(), sequence, 'aucun rang pris');
      const partiel = await b.ok(o.avoirPartiel(f.id, ligne('TEST FE-3c-3 reprise chape')), 201);
      assert.equal(partiel.numero, numero(sequence + 1, 'A'), 'avoir partiel en ㎡ admis : ㎡ imprimé par l’origine');
      v.reinitialiser();
      const annulee = await b.ok(b.avoirTotal(h.id));
      assert.equal(annulee.avoir?.numero, numero(sequence + 2, 'A'), 'avoir total au numéro suivant');
      const unites = (await b.sql.query('SELECT "unite" FROM "FactureLigne" WHERE "factureId" = $1 ORDER BY "ordre"', [annulee.avoir.id])).rows.map((r) => r.unite);
      assert.ok(unites.includes('㎡'), `l’avoir total porte l’unité ㎡ : ${unites.join(', ')}`);
      assert.equal(v.nombreAppels, 1, 'avoir total admis : un appel, l’avoir');
    });

    // Avoir de résiliation (POST /factures/:id/avoir-resiliation). Exemple de contrats-recurrents-avoir-resiliation.test.mjs :
    // annuel 2026 à 100 € HT par mois, réglé, résilié au 30-06-2026 : avoir de 600 € HT, 720 € TTC. Ligne du contrat portant ⌀,
    // facture de l'échéance émise réglage désactivé ; réglage activé : société renommée avec ℃, avoir refusé pour ℃ seul (409),
    // rien d'écrit ; société rétablie, avoir émis (201), ⌀ connu de l'origine. Lectures écartées : route de l'avoir de résiliation
    // hors du contrôle ; ⌀ refusé.
    test('critère 5, avoir de résiliation : origine d’échéance portant ⌀ émise réglage désactivé ; ℃ propre (société renommée) refusé seul, rien d’écrit ; rétablie, avoir émis à 600 € HT et 720 € TTC', async () => {
      await controle(false);
      const ct = await b.creerContrat({ client, dateDebut: '01-01-2026', periodiciteFacturationMois: 12, lignes: [b.ligne({ designation: `TEST FE-3c-3 maintenance ⌀ 22 ${b.suffixe()}`, prixUnitaireHt: '100', dateDebut: '01-01-2026' })] });
      const brouillonEcheance = await b.facturer(ct.id, '2026-01-01');
      await emissionAdmise(brouillonEcheance.id, 'facture de l’échéance 2026, réglage désactivé');
      const f = await b.facture(brouillonEcheance.id);
      assert.ok((await fichierDe(f.id)).includes('⌀'), 'le fichier CII de l’origine porte ⌀');
      await b.ok(b.appeler('post', '/reglements', {
        clientId: client.id, dateReglement: fr(b.jour), montant: Number(f.totalTtc), moyen: 'VIREMENT', reference: `TEST-FE3C3-${b.suffixe()}`, affectations: [{ factureId: f.id, montant: Number(f.totalTtc) }],
      }), 201);
      await b.ok(b.appeler('post', `/contrats-recurrents/${ct.id}/resiliation`, { initiative: 'CLIENT', nature: 'ORDINAIRE', motif: 'TEST résiliation FE-3c-3', canal: 'LETTRE_RECOMMANDEE', dateDemande: '30-05-2026', dateEffet: '30-06-2026' }));
      await controle(true);
      const crediter = () => b.appeler('post', `/factures/${f.id}/avoir-resiliation`, { totalTtcAttendu: 720 });
      const sequence = await sequenceAvoir();
      await regler({ raisonSociale: 'TEST Émetteur ℃ FE-3c-3' });
      v.reinitialiser();
      await b.refuse(crediter, 409, TEXTES.un(entree('℃', 'société', VERS('°C'))), 'avoir de résiliation, ℃ propre à la société de l’avoir');
      assert.equal(v.nombreAppels, 0);
      await regler({ raisonSociale: RAISON_SOCIALE_BANC });
      v.reinitialiser();
      const r = await b.ok(crediter(), 201);
      assert.deepEqual([r.avoir.totalHt, r.avoir.totalTtc, r.avoir.numero], [600, 720, numero(sequence + 1, 'A')], 'avoir de résiliation émis au numéro suivant');
      assert.ok((await fichierDe(r.avoir.id)).includes('⌀'), 'l’avoir de résiliation porte ⌀ (connu de l’origine)');
      assert.equal(v.nombreAppels, 1);
    });

    // =======================================================================================================================
    // Facturation automatique : la période d'un contrat dont la ligne porte ⌀ est refusée au texte du refus, sans facture ni
    // numéro ; réglage désactivé, reprise et facturée
    // =======================================================================================================================
    test('facturation automatique : ligne de contrat portant ⌀, réglage activé : période refusée au texte du refus des signes, ni facture ni numéro ; réglage désactivé : reprise et facturée au numéro suivant', async () => {
      const M0 = `${b.jour.slice(0, 7)}-01`;
      const { rows: [avant] } = await b.sql.query(`SELECT "joursOuvres", "joursFeries", to_char("facturationAutomatiqueDepuis", 'YYYY-MM-DD') AS depuis FROM "Parametres" WHERE "id" = 'singleton'`);
      const remettre = (joursOuvres, joursFeries, depuis) => b.sql.query('UPDATE "Parametres" SET "joursOuvres" = $1::int[], "joursFeries" = $2::text[], "facturationAutomatiqueDepuis" = $3::date WHERE "id" = \'singleton\'', [joursOuvres, joursFeries, depuis]);
      await remettre([1, 2, 3, 4, 5, 6, 7], [], M0);
      const ct = await b.creerContrat({ client, dateDebut: fr(M0), libelle: `TEST FE-3c-3 automatique ${b.suffixe()}`, lignes: [b.ligne({ designation: `TEST FE-3c-3 automatique ⌀ 22 ${b.suffixe()}`, prixUnitaireHt: '100', dateDebut: fr(M0) })] });
      const facturesDuContrat = async () => (await b.sql.query('SELECT "id", "statut", "numero" FROM "Facture" WHERE "contratRecurrentId" = $1', [ct.id])).rows;
      const passage = async () => { const corps = await b.ok(b.appeler('post', '/contrats-recurrents/facturation-automatique/passages', {}), 201); return corps?.execution ?? corps; };
      try {
        const sequence = await b.sequence(annee);
        v.reinitialiser();
        const refuse = await passage();
        assert.deepEqual([refuse.statut, refuse.facturesEmises], ['REUSSIE', 0], JSON.stringify(refuse));
        assert.deepEqual(refuse.periodesRefusees.filter((r) => r.contratId === ct.id).map((r) => [r.periodeDebut, r.motif]), [[M0, TEXTES.un(entree('⌀', 'ligne 1', VERS('Ø')))]], 'période refusée au texte du refus des signes');
        assert.deepEqual(await facturesDuContrat(), [], 'ni facture ni brouillon');
        assert.equal(await b.sequence(annee), sequence, 'aucun numéro pris');
        assert.equal(v.nombreAppels, 0, 'aucun appel');
        await controle(false);
        const repris = await passage();
        assert.deepEqual([repris.statut, repris.facturesEmises, repris.periodesRefusees.filter((r) => r.contratId === ct.id)], ['REUSSIE', 1, []], JSON.stringify(repris));
        assert.deepEqual((await facturesDuContrat()).map((x) => [x.statut, x.numero]), [['EMISE', numero(sequence + 1)]], 'facturée au numéro suivant');
        await sansTrou();
      } finally {
        await b.changerStatut(ct.id, 'ANNULE');
        await remettre(avant.joursOuvres.map(Number), avant.joursFeries, avant.depuis);
      }
    });
  });
}
