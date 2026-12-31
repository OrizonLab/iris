// Lot FE-3c-2 : appel du validateur officiel de la facture électronique à l'émission d'une pièce du circuit « B2B France »
// (issue #1146 ; précisions du cadrage de FE-3c, v1, c. 8257231683, points 7 à 13 et « Critères observables » ; v2,
// c. 8257512119, R1, C1, N3, N8, N10 ; points de l'avis sur FE-3c-1, c. 8259818927, P-1152-1 à P-1152-4).
//
// Décisions de Nelson appliquées :
//  - N-15, réponse du 31-12-2026 (10:45:17 UTC), « Service dédié, refus si absent » : « Un service de validation officiel tourne à
//    côté d'Iris. Contrôle activé et service muet : la facture n'est pas émise et aucun numéro n'est pris. » ;
//  - FE-2 Q1 A : le refus avant le numéro n'agit que si le réglage de la société est activé ; point lié : l'avoir d'une facture
//    émise avant l'activation n'est refusé que pour un manque qui lui est propre (v1, point 12 : « refusé seulement pour une
//    règle en échec absente de la validation du fichier de sa facture d'origine ») ;
//  - « Suspendre l'émission B2B » (carte de la procédure de repli, réponse du 31-12-2026, c. 8262064143 ; note N10 du contrôle
//    de cohérence) : aucun interrupteur de secours ; seul le réglage, désactivé, lève l'appel.
//
// Règles éprouvées (choix par défaut, à confirmer, sauf mention ; textes du code, apostrophe typographique) :
//  - quand (v1, point 8) : réglage activé et pièce du circuit seulement ; réglage désactivé ou client hors circuit : aucun appel,
//    même sans adresse ; le signal du brouillon, « Prêt à facturer », la liste des factures, le PDF et le Factur-X n'appellent
//    jamais le service (M11) ;
//  - ce qui est validé (v1, point 9) : le fichier CII de la pièce figée, numéro compris (après la prise du numéro, sous le verrou
//    de la numérotation : les appels de deux émissions concurrentes ne se chevauchent jamais), envoyé en POST,
//    `Content-Type: application/xml` ;
//  - pièce invalide (v1, point 10 ; v2, N3) : 409 nommant les règles, dédoublonnées dans l'ordre du service, au singulier pour
//    une seule ; identifiant hors de [A-Za-z0-9_.@:-]{1,80} remplacé par « ? » ; 20 au plus, puis « , … » ; rien d'écrit et
//    numéro suivant sans trou ;
//  - service muet (v1, point 11 ; P-1152-3, P-1152-4) : adresse absente ou vide, connexion refusée ou coupée, délai dépassé,
//    statut autre que 200 et 413, redirection, corps illisible, vide ou incomplet, référentiels différents, réponse incohérente
//    (valide avec des erreurs, refus sans erreur) : 503, rien d'écrit, aucun numéro pris ;
//  - 413 du service (v2, N8) : 409 « trop volumineux » ; fichier impossible à écrire (v2, C1, #1150 N1) : 409 ;
//  - délai (v2, R1) : EFACTURE_VALIDATEUR_DELAI_MS lue à chaque appel ; les cinq transactions qui émettent une pièce (émission,
//    avoir total, avoir partiel, avoir de résiliation, facturation automatique) durent jusqu'à 2 × délai + 10 000 ms, et non
//    les 5 000 ms par défaut de Prisma ; transaction expirée : 503 « réessayez », jamais 500 ;
//  - avoirs (v1, point 12 ; v2, R1 et C1) : refusés pour leurs seules règles absentes de la validation de la facture d'origine,
//    demandée seulement si l'avoir est en échec (un appel sinon, deux en échec) ; fichier de l'avoir impossible : toléré si
//    celui de l'origine l'est aussi ; origine sans fichier possible : aucune règle connue (lecture du code, la plus
//    restrictive) ; origine validée sur son fichier figé (copies, et non la fiche du client du jour) ;
//  - facturation automatique (v2, C1) : un service muet donne une période refusée avec le texte du 503, sans facture ni numéro,
//    reprise au passage suivant ;
//  - démarrage (v2, N10, comme MICROSOFT_GRAPH_URL) : adresse ni http ni https, ou porteuse d'identifiants, délai hors bornes
//    ou illisible : démarrage refusé, sans recopier la valeur ; adresse absente : le démarrage passe.
//
// Ce sont des tests de documents figés, de numérotation et de droits (règle 2 de la méthode) : chaque refus est prouvé sans
// aucune écriture (empreinte de toute la base : séquences, pièce, lignes, copies, écritures, journaux), et chaque émission admise
// prend le numéro suivant. Fichier propre au lot, sur sa base jetable copiée du modèle migré (banc de aides/facture-echeance.mjs,
// qui branche un faux validateur « valide », réglé ici par `b.validateur` : aides/validateur-factice.mjs) ; sans
// TEST_DATABASE_URL, la partie HTTP s'annonce ignorée : un SKIP n'est pas une réussite. Les fonctions de
// src/domaines/factures/validateurOfficiel.ts sont appelées depuis le serveur compilé, sans base ; le démarrage est éprouvé par
// `node dist/index.js`, sans base joignable.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after, afterEach, before, describe } from 'node:test';
import { banc, fr } from './aides/facture-echeance.mjs';
import { outilsFe2b } from './aides/lignes-tva-zero.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';
import { demarrerValidateurFactice, REFERENTIELS_FACTICES } from './aides/validateur-factice.mjs';
import { REFERENTIELS_SERVICE } from '../scripts/efacture/valider-factures.mjs';

const TITRE_PUR = 'Lot FE-3c-2 : validateur officiel, fonctions du serveur compilé (délai, adresse, réponse du service, textes des refus) et refus au démarrage';
const TITRE = 'Lot FE-3c-2 : validateur officiel appelé à l’émission d’une pièce du circuit « B2B France » (refus 409 et 503, avoirs, facturation automatique, concurrence)';
const INDEX = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const MODULE = '../dist/src/domaines/factures/validateurOfficiel.js';

// ---------------------------------------------------------------------------------------------------------------------------
// Textes attendus, écrits en clair (v1, points 10 et 11 ; v2, N3 et N8 ; R1 : « réessayez »)
// ---------------------------------------------------------------------------------------------------------------------------
const TEXTES = {
  muet: 'Contrôle de la facture électronique : le validateur officiel ne répond pas ; la pièce n’est pas émise et aucun numéro n’est pris.',
  delai: 'Contrôle de la facture électronique : le délai de l’émission est dépassé ; la pièce n’est pas émise et aucun numéro n’est pris : réessayez.',
  tropVolumineux: 'Contrôle de la facture électronique : émission refusée, le fichier de facture électronique est trop volumineux pour le validateur officiel (10 Mio au plus).',
  regle: (code) => `Contrôle de la facture électronique : émission refusée, le fichier de facture électronique enfreint la règle ${code} du validateur officiel ; transmettez ce code à l’administrateur.`,
  regles: (liste) => `Contrôle de la facture électronique : émission refusée, le fichier de facture électronique enfreint les règles ${liste} du validateur officiel ; transmettez ces codes à l’administrateur.`,
  impossible: (cause) => `Contrôle de la facture électronique : émission refusée, le fichier de facture électronique ne peut être écrit : ${cause}`,
};
// Référentiels de FE-3c-1, sans le schéma XSD : ceux d'une image non reconstruite après FE-3c-2 (P-1152-3).
const REFERENTIELS_FE3C1 = 'EN16931-1.3.17,EN16931-1.3.16,Factur-X-1.09.2,BR-FR-1.4.0.04';
const codes = (n) => Array.from({ length: n }, (_, i) => `R${String(i + 1).padStart(2, '0')}`);

const portLibre = () => new Promise((resolve, reject) => {
  const serveur = createServer();
  serveur.once('error', reject);
  serveur.listen(0, '127.0.0.1', () => {
    const { port } = serveur.address();
    serveur.close(() => resolve(port));
  });
});
const NOMS_ENV = ['EFACTURE_VALIDATEUR_URL', 'EFACTURE_VALIDATEUR_DELAI_MS'];
// Variables du lot posées le temps d'un appel (undefined : absente), puis remises dans leur état d'avant.
async function avecEnv(valeurs, parcours) {
  const avant = Object.fromEntries(NOMS_ENV.map((n) => [n, process.env[n]]));
  for (const [nom, valeur] of Object.entries(valeurs)) { if (valeur === undefined) delete process.env[nom]; else process.env[nom] = valeur; }
  try { return await parcours(); } finally {
    for (const nom of NOMS_ENV) { if (avant[nom] === undefined) delete process.env[nom]; else process.env[nom] = avant[nom]; }
  }
}

// ===========================================================================================================================
// Sans base : fonctions de validateurOfficiel.js (module sans dépendance) et démarrage du serveur compilé
// ===========================================================================================================================
describe(TITRE_PUR, () => {
  let vo; let v;
  const dossierVide = mkdtempSync(join(tmpdir(), 'iris-fe3c2-demarrage-'));
  before(async () => {
    vo = await import(MODULE);
    v = await demarrerValidateurFactice();
  });
  after(async () => {
    await v?.fermer();
    rmSync(dossierVide, { recursive: true, force: true });
  });

  // P-1152-3 : le serveur exige les référentiels du service, schéma XSD compris ; le faux validateur annonce les mêmes (sans
  // quoi les fichiers qui activent le réglage seraient refusés en 503).
  test('référentiels exigés par le serveur : ceux du service (XSD-Factur-X-1.09.2 en tête), annoncés aussi par le faux validateur', () => {
    assert.equal(vo.REFERENTIELS_VALIDATEUR, REFERENTIELS_SERVICE);
    assert.equal(REFERENTIELS_FACTICES, vo.REFERENTIELS_VALIDATEUR);
    assert.ok(vo.REFERENTIELS_VALIDATEUR.startsWith('XSD-Factur-X-1.09.2,'), vo.REFERENTIELS_VALIDATEUR);
  });

  // R1 : délai de 500 à 10 000 ms, 5 000 par défaut ; lu à chaque appel. Bornes comprises (500 et 10 000) ; 499 et 10 001
  // écartent des bornes décalées ; « 05000 », « 5e3 », « 5000.0 » et « 1 000 » une lecture par Number() ou parseInt() ; « 0 »
  // et « -1 » une borne basse absente.
  test('délai du validateur : entier de 500 à 10 000 ms (bornes comprises), 5 000 si absent ou vide, null sinon ; transaction d’émission de 2 × délai + 10 000 ms', async () => {
    const cas = [
      [undefined, 5000], ['', 5000], ['   ', 5000], ['500', 500], ['10000', 10000], [' 7500 ', 7500], ['5000', 5000],
      ['499', null], ['10001', null], ['0', null], ['-1', null], ['05000', null], ['5e3', null], ['5000.0', null], ['1 000', null], ['abc', null], ['600ms', null],
    ];
    for (const [valeur, attendu] of cas) {
      await avecEnv({ EFACTURE_VALIDATEUR_DELAI_MS: valeur }, () => assert.equal(vo.delaiValidateur(), attendu, `EFACTURE_VALIDATEUR_DELAI_MS=${JSON.stringify(valeur)}`));
    }
    for (const [valeur, attendu] of [[undefined, 20000], ['500', 11000], ['10000', 30000], ['2500', 15000]]) {
      await avecEnv({ EFACTURE_VALIDATEUR_DELAI_MS: valeur }, () => assert.equal(vo.timeoutTransactionEmission(), attendu, `timeout pour ${JSON.stringify(valeur)}`));
    }
  });

  // N10 : adresse http ou https sans identifiants ; absente : undefined (refus à l'émission, pas au démarrage).
  test('adresse du validateur : http ou https sans identifiants ; absente ou vide : non renseignée ; toute autre forme : refusée', async () => {
    for (const valeur of ['http://efacture-validateur:8080/valider', 'https://validateur.example/valider', 'http://127.0.0.1:4998/valider']) {
      await avecEnv({ EFACTURE_VALIDATEUR_URL: valeur }, () => assert.equal(typeof vo.adresseValidateur(), 'string', valeur));
    }
    for (const valeur of [undefined, '', '  ']) {
      await avecEnv({ EFACTURE_VALIDATEUR_URL: valeur }, () => assert.equal(vo.adresseValidateur(), undefined, JSON.stringify(valeur)));
    }
    for (const valeur of ['ftp://validateur.example/valider', 'file:///etc/passwd', 'http://utilisateur:motdepasse@127.0.0.1:8080/valider', 'https://jeton@validateur.example/valider', 'pas une adresse', 'efacture-validateur:8080']) {
      await avecEnv({ EFACTURE_VALIDATEUR_URL: valeur }, () => assert.equal(vo.adresseValidateur(), null, valeur));
    }
  });

  // N3 : texte exact, singulier pour une règle (« transmettez ce code », correction d'audit de #1155), 20 codes au plus puis
  // « , … ». Lectures écartées : pluriel figé (« les règles XSD », ou « transmettez ces codes » pour une seule), troncature à un
  // autre nombre, points de suspension sans virgule, codes au-delà du vingtième recopiés.
  test('texte du refus 409 : « la règle » pour une seule, « les règles » au-delà, 20 codes puis « , … »', () => {
    assert.equal(vo.refusValidateur(['XSD']), TEXTES.regle('XSD'));
    assert.equal(vo.refusValidateur(['BR-CO-15', 'BR-CO-16']), TEXTES.regles('BR-CO-15, BR-CO-16'));
    assert.equal(vo.refusValidateur(codes(20)), TEXTES.regles(codes(20).join(', ')));
    assert.equal(vo.refusValidateur(codes(21)), TEXTES.regles(`${codes(20).join(', ')}, …`));
    assert.equal(vo.refusValidateur(codes(35)), TEXTES.regles(`${codes(20).join(', ')}, …`));
    assert.equal(vo.refusFichierImpossible('Fichier CII impossible : ram:Name porte un caractère que XML 1.0 n’admet pas (U+000B).'),
      TEXTES.impossible('ram:Name porte un caractère que XML 1.0 n’admet pas (U+000B).'));
    assert.equal(vo.refusFichierImpossible('Moyen de paiement sans code UNTDID 4461 : TEST'), TEXTES.impossible('Moyen de paiement sans code UNTDID 4461 : TEST.'));
  });

  // P-1152-3 et P-1152-4 : la réponse du service, lue telle quelle. Appel : POST, XML, corps reçu à l'identique.
  test('réponse du service : codes en échec dédoublonnés dans l’ordre, assainis (« ? »), valide sans code ; 413 rendu « trop volumineux » ; requête POST en application/xml', async () => {
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<rsm:CrossIndustryInvoice>TEST é & ✓</rsm:CrossIndustryInvoice>';
    await avecEnv({ EFACTURE_VALIDATEUR_URL: v.url, EFACTURE_VALIDATEUR_DELAI_MS: undefined }, async () => {
      v.reinitialiser();
      assert.deepEqual(await vo.validerAupresDuValidateur(xml), { codes: [] });
      assert.deepEqual(v.appels.map((a) => [a.methode, a.chemin, a.type, a.corps]), [['POST', '/valider', 'application/xml', xml]]);
      v.regler({ erreurs: ['BR-CO-15', 'BR-CO-16', 'BR-CO-15', 'XSD'] });
      assert.deepEqual(await vo.validerAupresDuValidateur(xml), { codes: ['BR-CO-15', 'BR-CO-16', 'XSD'] });
      // Assainissement : un caractère hors liste, 81 caractères, une règle non textuelle, absente, vide ou nulle : « ? », une
      // seule fois ; 80 caractères et chaque caractère admis (« _ . @ : - ») : recopiés.
      const quatreVingts = `R${'A'.repeat(79)}`;
      v.regler({ erreurs: ['BR-FR-11_BT-47', { regle: '<b>BR</b>' }, { regle: 'A'.repeat(81) }, { regle: 42 }, { message: 'sans règle' }, { regle: '' }, null, { regle: 'x y' }, 'PEPPOL-EN16931-R008', { regle: quatreVingts }, { regle: 'a.b@c:d_e-f' }] });
      assert.deepEqual(await vo.validerAupresDuValidateur(xml), { codes: ['BR-FR-11_BT-47', '?', 'PEPPOL-EN16931-R008', quatreVingts, 'a.b@c:d_e-f'] });
      v.regler({ statut: 413 });
      assert.equal(await vo.validerAupresDuValidateur(xml), 'TROP_VOLUMINEUX');
    });
  });

  // N10 (même traitement que MICROSOFT_GRAPH_URL) : refus au démarrage, code 1, avant toute écoute et toute base, nommant la
  // variable sans recopier la valeur ; adresse absente, délai aux bornes : le contrôle passe (le serveur s'arrête ensuite sur
  // la base injoignable, preuve qu'il a dépassé le contrôle).
  const BASE_INJOIGNABLE = 'postgresql://iris:iris@127.0.0.1:1/iris_injoignable?schema=public&connect_timeout=5';
  function demarrer(valeurs) {
    const env = { ...process.env };
    for (const nom of ['TRUST_PROXY', 'MICROSOFT_GRAPH_URL', 'AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'BREAK_GLASS_EMAIL', 'BREAK_GLASS_TOKEN', ...NOMS_ENV]) delete env[nom];
    Object.assign(env, { PORT: '0', SUPERADMIN_EMAILS: '', DATABASE_URL: BASE_INJOIGNABLE, NODE_ENV: 'test', JWT_SECRET: 'secret-de-test-fe3c2', GENERATION_VISITES_AUTOMATIQUE: '0', FACTURATION_AUTOMATIQUE: '0' });
    for (const [nom, valeur] of Object.entries(valeurs)) if (valeur !== undefined) env[nom] = valeur;
    const sortie = spawnSync(process.execPath, [INDEX], { env, cwd: dossierVide, encoding: 'utf8', timeout: 60_000 });
    assert.equal(sortie.error, undefined, `processus non lancé ou hors délai : ${sortie.error}`);
    return sortie;
  }
  const sansDotenv = (texte) => texte.split('\n').filter((ligne) => !/inject(ed|ing) env/.test(ligne)).join('\n');

  test('démarrage refusé (code 1, avant toute écoute et toute base) pour une adresse ni http ni https ou porteuse d’identifiants, et un délai hors bornes ou illisible, sans recopier la valeur', () => {
    const refusees = [
      ['EFACTURE_VALIDATEUR_URL', 'ftp://validateur-ftp.example/valider', ['validateur-ftp']],
      ['EFACTURE_VALIDATEUR_URL', 'http://compteur:secret-du-validateur@127.0.0.1:8080/valider', ['compteur', 'secret-du-validateur']],
      ['EFACTURE_VALIDATEUR_URL', 'https://jeton-du-validateur@validateur.example/valider', ['jeton-du-validateur']],
      ['EFACTURE_VALIDATEUR_URL', 'adresse-illisible-du-validateur', ['adresse-illisible']],
      ['EFACTURE_VALIDATEUR_DELAI_MS', '499', ['499']],
      ['EFACTURE_VALIDATEUR_DELAI_MS', '10001', ['10001']],
      ['EFACTURE_VALIDATEUR_DELAI_MS', '5e3', ['5e3']],
      ['EFACTURE_VALIDATEUR_DELAI_MS', 'delai-illisible', ['delai-illisible']],
    ];
    for (const [nom, valeur, secrets] of refusees) {
      const sortie = demarrer({ [nom]: valeur });
      const quoi = `${nom}=${valeur}`;
      assert.equal(sortie.status, 1, `${quoi} : sortie ${sortie.status} ${sortie.signal}\n${sortie.stderr}`);
      assert.match(sortie.stderr, /\[DÉMARRAGE\] Configuration refusée/, `${quoi} : ${sortie.stderr}`);
      assert.match(sortie.stderr, new RegExp(`${nom} refusée`), `${quoi} : le message nomme la variable`);
      assert.doesNotMatch(sortie.stderr, /Initialisation impossible/, `${quoi} : avant toute base`);
      for (const secret of secrets) {
        assert.ok(!sansDotenv(sortie.stderr).includes(secret) && !sansDotenv(sortie.stdout).includes(secret), `${quoi} : valeur non recopiée (${secret})`);
      }
    }
  });

  test('démarrage admis : adresse absente (refus reporté à l’émission), adresse http, délai aux bornes 500 et 10 000 ; le serveur dépasse le contrôle (arrêt sur la base injoignable)', () => {
    for (const valeurs of [{}, { EFACTURE_VALIDATEUR_URL: 'http://efacture-validateur:8080/valider' }, { EFACTURE_VALIDATEUR_DELAI_MS: '500' }, { EFACTURE_VALIDATEUR_DELAI_MS: '10000' }, { EFACTURE_VALIDATEUR_URL: '', EFACTURE_VALIDATEUR_DELAI_MS: '' }]) {
      const sortie = demarrer(valeurs);
      const quoi = JSON.stringify(valeurs);
      assert.doesNotMatch(sortie.stderr, /Configuration refusée/, `${quoi} : ${sortie.stderr}`);
      assert.match(sortie.stderr, /Initialisation impossible/, `${quoi} : contrôle dépassé, arrêt sur la base injoignable : ${sortie.stderr}`);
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
    const b = banc('fe3c2');
    const o = outilsFe2b(b);
    const v = b.validateur;
    let cii; let mc; let annee; let uniteHeure; let client;
    // SIRET du banc : 73282932000074, d'où le SIREN 732829320 (identité de la société complète pour le circuit).
    const SIREN_SOCIETE = '732829320';
    const regler = (champs) => b.ok(b.appeler('put', '/company', champs));
    const controle = (valeur) => regler({ controleFactureElectronique: valeur });

    before(async () => {
      cii = await import('../dist/src/domaines/factures/fichierCii.js');
      mc = await import('../dist/src/domaines/factures/modeleCanonique.js');
      annee = Number(b.jour.slice(0, 4));
      await regler({ siren: SIREN_SOCIETE, tvaIntra: `FR44${SIREN_SOCIETE}`, adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS` });
      uniteHeure = o.unite('heure FE-3c-2');
      await o.creerCorrespondance(uniteHeure, 'HUR');
      await o.creerCorrespondance('période', 'C62');
      client = await clientDe('B2B_FRANCE');
      await controle(true);
      assert.equal(process.env.EFACTURE_VALIDATEUR_URL, v.url, 'banc : adresse posée sur le faux validateur');
    });
    // Entre deux tests : faux validateur « valide », adresse posée sur lui, délai par défaut, réglage activé.
    afterEach(async () => {
      v.reinitialiser();
      process.env.EFACTURE_VALIDATEUR_URL = v.url;
      delete process.env.EFACTURE_VALIDATEUR_DELAI_MS;
      await controle(true);
    });

    // --- Clients ---
    // « B2B France » complet (SIREN, adresse électronique de facturation BT-49, site en France) ; autres types : site seul.
    async function clientDe(typeClient, { codePays = 'FR', tvaIntra } = {}) {
      let fiche;
      for (let essai = 1; ; essai += 1) {
        const s = typeClient === 'B2B_FRANCE' ? b.sirenLibre() : null;
        const res = await b.appeler('post', '/clients', {
          raisonSociale: `TEST FE-3c-2 ${typeClient} ${b.suffixe()}`, typeClient, ...(s ? { siren: s, adresseFacturationElectronique: s } : {}), ...(tvaIntra ? { tvaIntra } : {}),
        });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        fiche = res.body;
        break;
      }
      await b.ok(b.appeler('post', `/clients/${fiche.id}/sites`, { nom: `TEST Facturation FE-3c-2 ${b.suffixe()}`, adresse: '5 rue du Validateur', codePostal: codePays === 'FR' ? '14000' : '10115', ville: codePays === 'FR' ? 'Caen' : 'Berlin', codePays, estSiteFacturation: true }), 201);
      return fiche;
    }

    // --- Pièces ---
    const L = (extra = {}) => ({ designation: `TEST FE-3c-2 ligne ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20, unite: uniteHeure, ...extra });
    const brouillon = (pour = client, lignes = [L()], auth = b.par('SA')) => o.brouillon(lignes, auth, pour);
    const etatPiece = async (id) => (await b.sql.query(`SELECT "statut", "type", "numero", "annee", "emisLe", "identiteEmetteurId", "clientTypeClient", "totalHt"::text, "totalTtc"::text
      FROM "Facture" WHERE "id" = $1`, [id])).rows[0];
    const numero = (rang, prefixe = 'F') => `${prefixe}${annee}-${String(rang).padStart(4, '0')}`;
    const sequenceAvoir = async () => (await b.sql.query('SELECT "dernierNumero" FROM "SequenceAvoir" WHERE "annee" = $1', [annee])).rows[0]?.dernierNumero ?? 0;
    // Rangs des factures numérotées de l'année : de 1 à n sans trou, n étant le dernier numéro de la séquence.
    const sansTrou = async () => {
      const rangs = (await b.sql.query('SELECT "numero" FROM "Facture" WHERE "type" = \'FACTURE\' AND "annee" = $1 AND "numero" IS NOT NULL', [annee])).rows.map((r) => Number(r.numero.split('-').pop())).sort((x, y) => x - y);
      assert.deepEqual(rangs, Array.from({ length: rangs.length }, (_, i) => i + 1), 'numéros des factures de l’année : de 1 à n, sans trou');
      assert.equal(await b.sequence(annee), rangs.length, 'séquence au dernier numéro attribué');
    };
    // Refus de l'émission : statut et message exacts, empreinte de toute la base inchangée, séquence au même rang, brouillon intact.
    const emissionRefusee = async (id, statut, message, quoi, auth = b.par('SA')) => {
      const sequence = await b.sequence(annee);
      const avant = await etatPiece(id);
      await b.refuse(() => b.emettre(id, auth), statut, message, quoi);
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
    const facture = async (pour = client, lignes = [L()]) => {
      const p = await brouillon(pour, lignes);
      return emissionAdmise(p.id, 'facture d’origine');
    };
    const fichierDe = (id) => cii.fichierCiiDeLaPiece(b.prisma, id);
    const avoirsDe = async (id) => (await b.sql.query('SELECT "id", "numero", "estAvoirAnnulation" FROM "Facture" WHERE "factureOrigineId" = $1 AND "type" = \'AVOIR\' ORDER BY "createdAt", "id"', [id])).rows;
    const estAvoir = (corps) => corps.includes('<ram:TypeCode>381</ram:TypeCode>');

    // =======================================================================================================================
    // Émission valide (critère « Réglage activé, pièce valide : émission inchangée »)
    // =======================================================================================================================

    // v1, points 7 et 9 : le fichier validé est celui de la pièce figée, numéro compris (pris avant l'appel, dans la même
    // transaction), soit le fichier que FE-3a écrit ensuite pour la pièce émise ; un seul appel, POST en application/xml.
    // Émission par l'administration, la direction et l'assistante technique (gestion des factures). Écarte : un appel avant la
    // prise du numéro (fichier sans numéro, ou ecrireCii refusé), un fichier du brouillon ou de la fiche du jour, un appel par
    // pièce et par variante côté Iris (la variante à note BAR est faite par le service).
    test('émission valide : un appel POST /valider en application/xml portant le fichier CII de la pièce figée, numéro compris ; émise au numéro suivant (administration, direction, assistante technique)', async () => {
      for (const code of ['SA', 'DIR', 'AT']) {
        v.reinitialiser();
        const p = await brouillon(client, [L()], b.par(code));
        const emise = await emissionAdmise(p.id, `émission par ${code}`, b.par(code));
        assert.equal(v.nombreAppels, 1, `${code} : un seul appel`);
        const [appel] = v.appels;
        assert.deepEqual([appel.methode, appel.chemin, appel.type], ['POST', '/valider', 'application/xml'], code);
        const fichier = await fichierDe(p.id);
        assert.equal(typeof fichier, 'string', `${code} : pièce du circuit, fichier écrit`);
        assert.equal(appel.corps, fichier, `${code} : fichier validé = fichier de la pièce émise`);
        assert.equal(appel.corps, cii.ecrireCii(await mc.lireModeleCanonique(b.prisma, p.id)), `${code} : ecrireCii du modèle canonique`);
        assert.ok(appel.corps.includes(`<ram:ID>${emise.numero}</ram:ID>`), `${code} : numéro de la pièce dans le fichier validé`);
        const journal = (await b.journalEnBase(p.id)).map((j) => j.action);
        assert.deepEqual([journal.at(-1), journal.filter((a) => a === 'EMISSION').length], ['EMISSION', 1], `${code} : émission journalisée une fois : ${journal.join(', ')}`);
      }
      await sansTrou();
    });

    // =======================================================================================================================
    // Pièce invalide : 409 nommant les règles (v1, point 10 ; v2, N3 ; P-1152-2)
    // =======================================================================================================================

    // Chaque refus : 409 au texte exact, empreinte de toute la base inchangée (séquence, pièce, copies, journal, écritures),
    // un appel au service ; puis l'émission suivante prend le numéro suivant, sans trou. Lectures écartées :
    //  - doublons recopiés (« BR-CO-15, BR-CO-16, BR-CO-15 ») ou pluriel compté avant dédoublonnage (« les règles BR-CO-15 ») ;
    //  - pluriel figé (« les règles XSD », ou « transmettez ces codes » pour une seule) ;
    //  - identifiant recopié tel quel (« <b>BR</b> ») ou une fois par identifiant refusé (« ?, ? ») ;
    //  - troncature à un autre nombre que 20, ou sans « , … ».
    test('pièce invalide : 409 nommant les règles (dédoublonnées, singulier, assainies, 20 au plus), rien d’écrit, aucun numéro pris ; numéro suivant sans trou ensuite', async () => {
      const p = await brouillon();
      const rang = (await b.sequence(annee)) + 1;
      const cas = [
        [{ erreurs: ['BR-CO-15', 'BR-CO-16', 'BR-CO-15'] }, TEXTES.regles('BR-CO-15, BR-CO-16'), 'deux règles, une en double'],
        [{ erreurs: ['XSD'] }, TEXTES.regle('XSD'), 'erreur du schéma seule'],
        [{ erreurs: ['BR-FR-11_BT-47', 'BR-FR-11_BT-47'] }, TEXTES.regle('BR-FR-11_BT-47'), 'une règle deux fois (variante et fichier)'],
        [{ erreurs: [{ regle: '<b>BR</b>' }, 'PEPPOL-EN16931-R008', { regle: 'A'.repeat(81) }, { message: 'sans règle' }] }, TEXTES.regles('?, PEPPOL-EN16931-R008'), 'identifiants assainis'],
        [{ erreurs: codes(20) }, TEXTES.regles(codes(20).join(', ')), 'vingt règles'],
        [{ erreurs: codes(21) }, TEXTES.regles(`${codes(20).join(', ')}, …`), 'vingt et une règles'],
      ];
      for (const [comportement, message, quoi] of cas) {
        v.reinitialiser().regler(comportement);
        await emissionRefusee(p.id, 409, message, quoi);
        assert.equal(v.nombreAppels, 1, `${quoi} : un appel`);
        // v1, point 7 : le fichier refusé portait déjà le numéro suivant (pris avant l'appel), que l'annulation a rendu.
        assert.ok(v.corpsRecus[0].includes(`<ram:ID>${numero(rang)}</ram:ID>`), `${quoi} : fichier validé au numéro ${numero(rang)}`);
      }
      v.reinitialiser();
      const emise = await emissionAdmise(p.id, 'service de nouveau valide : même brouillon émis');
      assert.equal(emise.numero, numero(rang), 'le rang rendu par chaque refus est celui de l’émission admise');
      await sansTrou();
    });

    // v2, N8 : 413 du service → 409 « trop volumineux », et non 503 ; rien d'écrit.
    test('413 du service : 409 « trop volumineux pour le validateur officiel », rien d’écrit, aucun numéro pris', async () => {
      const p = await brouillon();
      v.regler({ statut: 413 });
      await emissionRefusee(p.id, 409, TEXTES.tropVolumineux, '413');
      assert.equal(v.nombreAppels, 1);
    });

    // v2, C1 (#1150, droits N1) : fichier impossible à écrire (U+000B d'un texte collé, admis à la saisie) : 409 avant tout
    // appel ; le même brouillon s'émet réglage désactivé (le générateur n'est pas appelé).
    test('fichier impossible à écrire (U+000B dans une désignation) : 409 « ne peut être écrit », sans appel au service, rien d’écrit ; réglage désactivé, il s’émet', async () => {
      const p = await brouillon(client, [L({ designation: 'TEST FE-3c-2 texte\u000Bcollé' })]);
      await emissionRefusee(p.id, 409, TEXTES.impossible('ram:Name porte un caractère que XML 1.0 n’admet pas (U+000B).'), 'U+000B');
      assert.equal(v.nombreAppels, 0, 'aucun appel');
      await controle(false);
      await emissionAdmise(p.id, 'réglage désactivé');
      assert.equal(v.nombreAppels, 0);
    });

    // =======================================================================================================================
    // Service muet : 503, aucun numéro pris (v1, point 11 ; N-15 ; P-1152-3, P-1152-4)
    // =======================================================================================================================

    // Chaque cas : 503 au texte exact, empreinte inchangée, séquence au même rang. Un appel quand le service est joint, aucun
    // quand l'adresse manque ou que la connexion est refusée. Lectures écartées :
    //  - réponse « valide » par défaut d'un corps illisible ou incomplet (émission) ;
    //  - `valide` lu comme vérité (« "true" » admis) ;
    //  - référentiels non vérifiés (image non reconstruite admise, P-1152-3) ;
    //  - redirection suivie (le second appel répondrait « valide ») ;
    //  - réponse incohérente lue par un seul de ses champs ;
    //  - erreur de connexion rendue en 500.
    test('service muet : adresse absente ou vide, connexion refusée ou coupée, statut autre que 200 et 413, redirection, corps illisible ou incomplet, référentiels différents, réponse incohérente : 503, rien d’écrit, aucun numéro pris', async () => {
      const p = await brouillon();
      const fermee = `http://127.0.0.1:${await portLibre()}/valider`;
      const ok = { referentiels: REFERENTIELS_FACTICES };
      const cas = [
        ['adresse absente', { EFACTURE_VALIDATEUR_URL: undefined }, {}, 0],
        ['adresse vide', { EFACTURE_VALIDATEUR_URL: '  ' }, {}, 0],
        ['connexion refusée', { EFACTURE_VALIDATEUR_URL: fermee }, {}, 0],
        ['connexion coupée sans réponse', {}, { coupure: true }, 1],
        ['statut 500', {}, { statut: 500 }, 1],
        ['statut 404', {}, { statut: 404 }, 1],
        ['statut 201', {}, { statut: 201, json: { valide: true, erreurs: [], ...ok } }, 1],
        ['redirection 307 vers une réponse valide', {}, { statut: 307, location: null }, 1],
        ['corps illisible', {}, { corps: 'pas du JSON' }, 1],
        ['corps vide', {}, { corps: '' }, 1],
        ['JSON null', {}, { json: null }, 1],
        ['sans « valide »', {}, { json: { erreurs: [], ...ok } }, 1],
        ['« valide » textuel', {}, { json: { valide: 'true', erreurs: [], ...ok } }, 1],
        ['« valide » textuel, avec une erreur', {}, { json: { valide: 'false', erreurs: [{ regle: 'BR-CO-15' }], ...ok } }, 1],
        ['« valide » numérique', {}, { json: { valide: 0, erreurs: [{ regle: 'BR-CO-15' }], ...ok } }, 1],
        ['« erreurs » absent', {}, { json: { valide: true, ...ok } }, 1],
        ['« erreurs » non tableau', {}, { json: { valide: false, erreurs: 'BR-CO-15', ...ok } }, 1],
        ['sans référentiels', {}, { json: { valide: true, erreurs: [] } }, 1],
        ['référentiels de FE-3c-1 (sans XSD : image non reconstruite)', {}, { referentiels: REFERENTIELS_FE3C1 }, 1],
        ['référentiels dans un autre ordre', {}, { referentiels: REFERENTIELS_FACTICES.split(',').reverse().join(',') }, 1],
        ['référentiels d’un refus différents', {}, { erreurs: ['BR-CO-15'], referentiels: `${REFERENTIELS_FACTICES},AUTRE` }, 1],
        ['valide avec des erreurs', {}, { valide: true, erreurs: ['BR-CO-15'] }, 1],
        ['refus sans erreur', {}, { valide: false, erreurs: [] }, 1],
      ];
      for (const [quoi, env, comportement, appels] of cas) {
        v.reinitialiser();
        if (comportement.statut === 307) v.enchainer({ statut: 307, location: v.url }, {});
        else v.regler(comportement);
        await avecEnv(env, () => emissionRefusee(p.id, 503, TEXTES.muet, quoi));
        assert.equal(v.nombreAppels, appels, `${quoi} : ${appels} appel(s)`);
      }
      v.reinitialiser();
      await emissionAdmise(p.id, 'service de nouveau joignable');
      await sansTrou();
    });

    // R1 : délai lu à chaque appel. Service plus lent que le délai d'une seconde (500 ms, réponse à 1 500 ms) : 503, aucun
    // numéro pris. Le même service sous le délai par défaut (5 000 ms) : émis. Écarte un délai figé au chargement, un délai
    // ignoré (attente de la réponse, émission), un délai par défaut plus court que 1 500 ms.
    test('délai dépassé : EFACTURE_VALIDATEUR_DELAI_MS=500 et réponse à 1 500 ms : 503, aucun numéro pris ; délai par défaut : émise', async () => {
      const p = await brouillon();
      v.regler({ lenteurMs: 1500 });
      await avecEnv({ EFACTURE_VALIDATEUR_DELAI_MS: '500' }, () => emissionRefusee(p.id, 503, TEXTES.muet, 'délai de 500 ms dépassé'));
      assert.equal(v.nombreAppels, 1);
      await emissionAdmise(p.id, 'délai par défaut (5 000 ms), réponse à 1 500 ms');
      await sansTrou();
    });

    // R1 : la transaction de l'émission dure jusqu'à 2 × délai + 10 000 ms, et non les 5 000 ms par défaut de Prisma : un
    // service qui répond en 5 500 ms, sous un délai de 10 000 ms, laisse émettre. Écarte une transaction au délai par défaut
    // (expirée : 503 « réessayez », ou 500 avant le lot).
    test('transaction de l’émission au-delà des 5 000 ms par défaut : réponse à 5 500 ms sous un délai de 10 000 ms, émise au numéro suivant', async () => {
      const p = await brouillon();
      v.regler({ lenteurMs: 5500 });
      await avecEnv({ EFACTURE_VALIDATEUR_DELAI_MS: '10000' }, () => emissionAdmise(p.id, 'réponse à 5 500 ms'));
      assert.equal(v.nombreAppels, 1);
    });

    // R1 : transaction expirée (P2028) : 503 « réessayez », jamais 500. Le verrou de la numérotation (paramétrage comptable,
    // pris en tête de l'émission) est tenu par le test au-delà de 2 × 500 + 10 000 ms : la transaction de l'émission expire en
    // l'attendant ; le service n'est jamais appelé, rien n'est écrit.
    test('transaction expirée en attendant le verrou de la numérotation (délai de 500 ms, transaction de 11 000 ms) : 503 « réessayez », jamais 500, rien d’écrit, aucun numéro pris', { timeout: 60_000 }, async () => {
      const p = await brouillon();
      const sequence = await b.sequence(annee);
      const avant = await b.empreinte();
      await avecEnv({ EFACTURE_VALIDATEUR_DELAI_MS: '500' }, async () => {
        const tenue = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT pg_advisory_xact_lock(814086)::text`, { contexte: 'verrou de la numérotation tenu par le test' });
        let res;
        try {
          const demande = b.emettre(p.id).then((r) => r);
          assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), 'l’émission attend le verrou');
          // La transaction de l'émission a commencé avant d'être vue bloquée : 12 500 ms après, ses 11 000 ms sont écoulés.
          await new Promise((r) => setTimeout(r, 12_500));
          tenue.liberer();
          await tenue.fin;
          res = await demande;
        } finally {
          tenue.liberer();
          await tenue.fin.catch(() => {});
        }
        assert.deepEqual([res.status, res.body?.error], [503, TEXTES.delai], JSON.stringify(res.body));
      });
      assert.equal(v.nombreAppels, 0, 'service jamais appelé');
      assert.equal(await b.sequence(annee), sequence, 'aucun numéro pris');
      const { tablesChangees } = await import('./matrice-droits/outils.mjs');
      assert.deepEqual(tablesChangees(avant, await b.empreinte()), [], 'rien d’écrit');
      assert.equal((await etatPiece(p.id)).statut, 'BROUILLON');
    });

    // =======================================================================================================================
    // Quand : réglage, circuit, lectures (v1, point 8 ; critère « Réglage désactivé, service arrêté : l'émission réussit »)
    // =======================================================================================================================

    // Q1 A : réglage désactivé, ni appel ni refus, même sans adresse. Pièce hors circuit (particulier, B2B UE, B2B hors UE),
    // réglage activé : aucun appel, même sans adresse. Écarte un appel fait dès que l'adresse existe, ou pour tout client.
    test('réglage désactivé, ou client hors circuit (particulier, B2B UE, B2B hors UE) réglage activé : émise sans aucun appel, même sans adresse du service', async () => {
      await avecEnv({ EFACTURE_VALIDATEUR_URL: undefined }, async () => {
        await controle(false);
        await emissionAdmise((await brouillon()).id, 'réglage désactivé, adresse absente');
        await controle(true);
        const autres = [await clientDe('PARTICULIER'), await clientDe('B2B_UE', { codePays: 'DE', tvaIntra: 'DE123456789' }), await clientDe('B2B_HORS_UE', { codePays: 'DE' })];
        for (const autre of autres) {
          const p = await brouillon(autre);
          // La facture d'un particulier porte la date de la prestation (règle existante, hors du lot).
          if (autre.typeClient === 'PARTICULIER') await b.ok(b.modifierBrouillon(p.id, { datePrestation: fr(b.jour) }));
          await emissionAdmise(p.id, `client ${autre.typeClient}, réglage activé, adresse absente`);
        }
      });
      await controle(false);
      await emissionAdmise((await brouillon()).id, 'réglage désactivé, adresse présente');
      assert.equal(v.nombreAppels, 0, 'aucun appel');
      await sansTrou();
    });

    // M11 : le signal du brouillon (liste des factures), « Prêt à facturer », la modification du brouillon, le PDF et le Factur-X
    // d'une pièce émise n'appellent jamais le service (réglage activé, adresse posée sur le faux validateur,
    // qui compterait l'appel).
    test('signal du brouillon, « Prêt à facturer », modification du brouillon, PDF et Factur-X : aucun appel au service, réglage activé', async () => {
      const p = await brouillon();
      const emise = await facture();
      v.reinitialiser();
      const liste = await b.ok(b.appeler('get', '/factures'));
      assert.ok(liste.some((f) => f.id === p.id && 'signalFactureElectronique' in f), 'brouillon listé avec son signal');
      await b.ok(b.appeler('get', '/facturation/prete-a-facturer'));
      await b.ok(b.modifierBrouillon(p.id, { referenceAchat: `TEST-FE3C2-${b.suffixe()}` }));
      await b.ok(b.appeler('get', `/factures/${emise.id}/document.pdf`));
      await b.ok(b.appeler('get', `/factures/${emise.id}/factur-x.pdf`));
      assert.equal(v.nombreAppels, 0, 'aucun appel');
    });

    // Droits : le refus de la garde (compte sans gestion des factures, clé d'intégration, sans session) précède tout appel ;
    // l'assistante technique reçoit les mêmes refus 409 et 503 que l'administration.
    test('droits : technicien (403), clé d’intégration et sans session (401) refusés sans appel au service ; l’assistante technique reçoit le même 409 et le même 503', async () => {
      const p = await brouillon(client, [L()], b.par('AT'));
      const cle = await o.cleIntegration();
      v.regler({ erreurs: ['BR-CO-15'] });
      await b.refuse(() => b.emettre(p.id, b.par('TECH')), 403, undefined, 'technicien');
      await b.refuse(() => b.emettre(p.id, b.entete(cle.apiKey)), 401, undefined, 'clé d’intégration');
      await b.refuse(() => b.emettre(p.id, null), 401, undefined, 'sans session');
      assert.equal(v.nombreAppels, 0, 'aucun appel avant la garde');
      await emissionRefusee(p.id, 409, TEXTES.regle('BR-CO-15'), 'assistante technique, règle en échec', b.par('AT'));
      await avecEnv({ EFACTURE_VALIDATEUR_URL: undefined }, () => emissionRefusee(p.id, 503, TEXTES.muet, 'assistante technique, service muet', b.par('AT')));
      v.reinitialiser();
      await emissionAdmise(p.id, 'assistante technique, valide', b.par('AT'));
    });

    // =======================================================================================================================
    // Avoirs (v1, point 12 ; v2, R1 et C1 ; P-1152-1 et P-1152-2 : ensembles d'identifiants comparés)
    // =======================================================================================================================

    // Avoir total (POST /annuler). Lectures écartées :
    //  - origine validée à chaque avoir (deux appels pour un avoir valide) ;
    //  - avoir refusé pour toutes ses règles (le refus nommerait BR-CO-15, connue de l'origine) ;
    //  - origine non consultée (refus de l'avoir B, dont toutes les règles sont connues) ;
    //  - comparaison faite sur la fiche du client du jour (le fichier de l'origine changerait avec elle) ;
    //  - service muet au second appel toléré.
    test('avoir total : un appel s’il est valide ; en échec, l’origine est validée (second appel, son fichier figé) et l’avoir n’est refusé que pour ses règles propres ; origine muette : 503', async () => {
      const f1 = await facture();
      const fichierF1 = v.corpsRecus.at(-1);
      // Copie figée : la fiche du client change après l'émission ; l'origine est validée sur son fichier d'émission.
      await b.ok(b.appeler('put', `/clients/${client.id}`, { raisonSociale: `TEST FE-3c-2 client renommé ${b.suffixe()}` }));
      const sequence = await sequenceAvoir();
      v.reinitialiser().enchainer({ erreurs: ['BR-CO-15', 'BR-FR-11_BT-47', 'BR-FR-12', 'BR-FR-11_BT-47'] }, { erreurs: ['BR-CO-16', 'BR-CO-15'] });
      await b.refuse(() => b.avoirTotal(f1.id), 409, TEXTES.regles('BR-FR-11_BT-47, BR-FR-12'), 'avoir total, deux règles propres');
      assert.equal(v.nombreAppels, 2, 'avoir puis origine');
      assert.ok(estAvoir(v.corpsRecus[0]) && v.corpsRecus[0].includes(`<ram:IssuerAssignedID>${f1.numero}</ram:IssuerAssignedID>`), 'premier appel : le fichier de l’avoir (381, BG-3 vers l’origine)');
      assert.equal(v.corpsRecus[1], fichierF1, 'second appel : le fichier figé de l’origine, celui validé à son émission');
      assert.equal(v.corpsRecus[1], await fichierDe(f1.id));
      v.reinitialiser().enchainer({ erreurs: ['BR-CO-15'] }, { statut: 500 });
      await b.refuse(() => b.avoirTotal(f1.id), 503, TEXTES.muet, 'origine muette au second appel');
      assert.equal(v.nombreAppels, 2);
      v.reinitialiser().enchainer({ erreurs: ['BR-CO-15', 'BR-FR-11_BT-47'] }, { erreurs: ['BR-FR-11_BT-47', 'BR-CO-15', 'BR-CO-16'] });
      const annulee = await b.ok(b.avoirTotal(f1.id));
      assert.equal(v.nombreAppels, 2, 'règles toutes connues de l’origine : admis après deux appels');
      assert.equal(annulee.avoir?.numero, numero(sequence + 1, 'A'), 'avoir au numéro suivant de sa séquence');
      const f2 = await facture();
      v.reinitialiser();
      const r2 = await b.ok(b.avoirTotal(f2.id));
      assert.deepEqual([v.nombreAppels, estAvoir(v.corpsRecus[0])], [1, true], 'avoir valide : un seul appel, l’avoir');
      assert.equal(r2.avoir?.numero, numero(sequence + 2, 'A'));
      assert.equal(await sequenceAvoir(), sequence + 2, 'séquence des avoirs sans trou');
    });

    // Avoir partiel (POST /avoirs), mêmes règles. Écarte les mêmes lectures que l'avoir total, sur l'autre route.
    test('avoir partiel : un appel s’il est valide ; en échec, refusé pour ses seules règles absentes de la validation de l’origine (409, rien d’écrit) ; règles connues : émis (201)', async () => {
      const f = await facture(client, [L({ prixUnitaireHt: 300 })]);
      const fichierF = v.corpsRecus.at(-1);
      const ligne = (prix) => [{ designation: `TEST FE-3c-2 avoir partiel ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: prix, tauxTva: 20, unite: uniteHeure }];
      const sequence = await sequenceAvoir();
      v.reinitialiser().enchainer({ erreurs: ['BR-CO-15', 'BR-FR-12'] }, { erreurs: ['BR-CO-15'] });
      await b.refuse(() => o.avoirPartiel(f.id, ligne(50)), 409, TEXTES.regle('BR-FR-12'), 'avoir partiel, une règle propre');
      assert.deepEqual([v.nombreAppels, estAvoir(v.corpsRecus[0]), v.corpsRecus[1] === fichierF], [2, true, true], 'avoir, puis fichier figé de l’origine');
      v.reinitialiser().enchainer({ erreurs: ['BR-CO-15', 'BR-FR-12'] }, { erreurs: ['BR-FR-12', 'BR-CO-15'] });
      const a1 = await b.ok(o.avoirPartiel(f.id, ligne(50)), 201);
      assert.equal(v.nombreAppels, 2);
      v.reinitialiser();
      await b.ok(o.avoirPartiel(f.id, ligne(40)), 201);
      assert.equal(v.nombreAppels, 1, 'avoir valide : un seul appel');
      assert.equal(await sequenceAvoir(), sequence + 2, 'deux avoirs, séquence sans trou');
      assert.ok(a1.numero === numero(sequence + 1, 'A') || a1.avoir?.numero === numero(sequence + 1, 'A'), JSON.stringify(a1));
      v.reinitialiser().regler({ statut: 413 });
      await b.refuse(() => o.avoirPartiel(f.id, ligne(10)), 409, TEXTES.tropVolumineux, 'avoir partiel, 413');
      assert.equal(v.nombreAppels, 1, '413 de l’avoir : origine non consultée');
      v.reinitialiser();
      await avecEnv({ EFACTURE_VALIDATEUR_URL: undefined }, () => b.refuse(() => o.avoirPartiel(f.id, ligne(10)), 503, TEXTES.muet, 'avoir partiel, service muet'));
    });

    // Choix par défaut, à confirmer (controleFactureElectronique.ts, commit 83e401f1) : une facture d'origine que le service refuse
    // pour sa taille (413) n'apporte aucune règle connue ; l'avoir est refusé pour chacune de ses règles en échec, sur l'avoir
    // total comme sur l'avoir partiel, rien n'est écrit et le rang de la séquence des avoirs est rendu. Lectures écartées :
    //  - origine trop volumineuse tolérée comme une erreur du générateur commune (avoir émis, 200 ou 201) ;
    //  - 413 de l'origine rendu en refus « trop volumineux » de l'avoir (409 au texte de N8, et non aux règles de l'avoir).
    test('avoir dont l’origine est refusée pour sa taille (413) : aucune règle connue, refusé pour chacune de ses règles (409), rien d’écrit ; rang rendu', async () => {
      const f = await facture(client, [L({ prixUnitaireHt: 300 })]);
      const fichierF = v.corpsRecus.at(-1);
      const sequence = await sequenceAvoir();
      v.reinitialiser().enchainer({ erreurs: ['BR-CO-15', 'BR-FR-12'] }, { statut: 413 });
      await b.refuse(() => b.avoirTotal(f.id), 409, TEXTES.regles('BR-CO-15, BR-FR-12'), 'avoir total, origine 413');
      assert.deepEqual([v.nombreAppels, estAvoir(v.corpsRecus[0]), v.corpsRecus[1] === fichierF], [2, true, true], 'avoir, puis fichier figé de l’origine');
      v.reinitialiser().enchainer({ erreurs: ['BR-FR-12'] }, { statut: 413 });
      await b.refuse(() => o.avoirPartiel(f.id, [{ designation: `TEST FE-3c-2 avoir origine 413 ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 30, tauxTva: 20, unite: uniteHeure }]), 409, TEXTES.regle('BR-FR-12'), 'avoir partiel, origine 413');
      assert.equal(v.nombreAppels, 2);
      assert.equal(await sequenceAvoir(), sequence, 'aucun rang pris');
      assert.equal((await etatPiece(f.id)).statut, 'EMISE', 'origine non annulée');
      v.reinitialiser();
      const annulee = await b.ok(b.avoirTotal(f.id));
      assert.equal(annulee.avoir?.numero, numero(sequence + 1, 'A'), 'rang rendu, repris par l’avoir admis');
    });

    // v2, C1 : « une erreur du générateur qui frappe aussi sa facture d'origine ne lui est pas propre ». Facture émise réglage
    // désactivé avec U+000B : son avoir total (même désignation) s'émet sans appel ; un avoir partiel propre s'écrit, l'origine
    // n'apporte aucune règle connue (lecture du code, la plus restrictive) : refusé pour sa règle, un seul appel ; valide : émis.
    // Un avoir partiel portant lui-même U+000B, d'une origine qui s'écrit : 409 « ne peut être écrit », sans appel.
    test('fichier impossible à écrire et avoirs : toléré si l’origine est frappée aussi (avoir total, aucun appel) ; origine sans fichier : aucune règle connue (409, un appel) ; avoir seul frappé : 409 sans appel', async () => {
      await controle(false);
      const p = await brouillon(client, [L({ designation: 'TEST FE-3c-2 origine\u000Bcollée', prixUnitaireHt: 300 })]);
      const f = await emissionAdmise(p.id, 'origine avec U+000B, réglage désactivé');
      const p2 = await brouillon(client, [L({ designation: 'TEST FE-3c-2 origine\u000Bcollée', prixUnitaireHt: 300 })]);
      const f2 = await emissionAdmise(p2.id, 'seconde origine avec U+000B (avoir total), réglage désactivé');
      const g = await facture(client, [L({ prixUnitaireHt: 300 })]);
      await controle(true);
      v.reinitialiser();
      const ligne = (designation) => [{ designation, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 20, tauxTva: 20, unite: uniteHeure }];
      v.regler({ erreurs: ['BR-CO-15'] });
      await b.refuse(() => o.avoirPartiel(f.id, ligne(`TEST FE-3c-2 avoir propre ${b.suffixe()}`)), 409, TEXTES.regle('BR-CO-15'), 'origine sans fichier possible');
      assert.equal(v.nombreAppels, 1, 'origine non soumise (fichier impossible)');
      v.reinitialiser();
      await b.ok(o.avoirPartiel(f.id, ligne(`TEST FE-3c-2 avoir propre ${b.suffixe()}`)), 201);
      assert.equal(v.nombreAppels, 1);
      v.reinitialiser();
      await b.refuse(() => o.avoirPartiel(g.id, ligne('TEST FE-3c-2 avoir\u000Bcollé')), 409, TEXTES.impossible('ram:Name porte un caractère que XML 1.0 n’admet pas (U+000B).'), 'avoir seul frappé');
      assert.equal(v.nombreAppels, 0);
      const annulee = await b.ok(b.avoirTotal(f2.id));
      assert.ok(annulee.avoir?.numero, 'avoir total émis');
      assert.equal(v.nombreAppels, 0, 'avoir et origine frappés : toléré, aucun appel');
    });

    // Correction d'audit de #1155 (controleFactureElectronique.ts : « Le refus du générateur sur l'avoir n'est toléré que s'il
    // frappe aussi sa facture d'origine, au même message » ; v2, C1 : « une erreur […] qui frappe aussi sa facture
    // d'origine »). Origine émise réglage désactivé avec U+000B dans la désignation de sa ligne (ram:Name). Lectures écartées :
    //  - tolérance dès que l'origine est frappée, quel que soit son refus (l'avoir à U+0001 serait émis, 201) ;
    //  - refus de tout avoir frappé, même au message de l'origine (l'avoir à U+000B serait refusé, 409) ;
    //  - refus rendu au message de l'origine (U+000B) et non à celui de l'avoir (U+0001) ;
    //  - avoir soumis au service malgré le refus du générateur (un appel).
    test('refus du générateur sur l’avoir : 409 au message de l’avoir s’il diffère de celui de l’origine (U+0001 contre U+000B), sans appel, rien d’écrit ; toléré au même message (U+000B des deux côtés), émis sans appel', async () => {
      await controle(false);
      const p = await brouillon(client, [L({ designation: 'TEST FE-3c-2 origine\u000Bcollée', prixUnitaireHt: 300 })]);
      const f = await emissionAdmise(p.id, 'origine avec U+000B, réglage désactivé');
      await controle(true);
      const sequence = await sequenceAvoir();
      const ligne = (designation) => [{ designation, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 20, tauxTva: 20, unite: uniteHeure }];
      v.reinitialiser();
      await b.refuse(() => o.avoirPartiel(f.id, ligne(`TEST FE-3c-2 avoir\u0001collé ${b.suffixe()}`)), 409,
        TEXTES.impossible('ram:Name porte un caractère que XML 1.0 n’admet pas (U+0001).'), 'avoir à U+0001, origine à U+000B');
      assert.equal(v.nombreAppels, 0, 'refus du générateur : aucun appel au service');
      assert.equal(await sequenceAvoir(), sequence, 'aucun rang d’avoir pris');
      assert.deepEqual(await avoirsDe(f.id), [], 'aucun avoir');
      const a = await b.ok(o.avoirPartiel(f.id, ligne(`TEST FE-3c-2 avoir\u000Bcollé ${b.suffixe()}`)), 201);
      assert.equal(a.numero, numero(sequence + 1, 'A'), 'même message que l’origine : toléré, émis au rang suivant (rang rendu)');
      assert.equal(v.nombreAppels, 0, 'toléré : aucun appel au service');
      assert.deepEqual((await avoirsDe(f.id)).map((x) => x.numero), [numero(sequence + 1, 'A')], 'un seul avoir');
    });

    // Correction d'audit de #1155 (controleFactureElectronique.ts : « un identifiant de règle assaini en « ? » n'est jamais tenu
    // pour connu de l'origine »). Le service rend le même identifiant hors de [A-Za-z0-9_.@:-] (« BR FR 12 », espace) pour l'avoir
    // et pour son origine, avec une règle ordinaire connue des deux (BR-CO-15). Avoir partiel puis avoir total. Lectures écartées :
    //  - « ? » comparé comme un code ordinaire, donc connu de l'origine (avoir émis, 201 ou 200) ;
    //  - « ? » retiré des règles propres (avoir émis) ;
    //  - règles connues non retirées (409 « les règles BR-CO-15, ? ») ;
    //  - origine non consultée (un seul appel).
    test('avoir : un identifiant de règle assaini en « ? » n’est jamais connu de l’origine, même rendu à l’identique pour elle : 409 nommant « ? » seul (règle connue retirée), rien d’écrit ; avoirs partiel et total', async () => {
      const f = await facture(client, [L({ prixUnitaireHt: 300 })]);
      const fichierF = v.corpsRecus.at(-1);
      const sequence = await sequenceAvoir();
      const avoirEtOrigine = () => v.reinitialiser().enchainer({ erreurs: ['BR-CO-15', 'BR FR 12'] }, { erreurs: ['BR FR 12', 'BR-CO-15'] });
      avoirEtOrigine();
      await b.refuse(() => o.avoirPartiel(f.id, [{ designation: `TEST FE-3c-2 avoir « ? » ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 30, tauxTva: 20, unite: uniteHeure }]),
        409, TEXTES.regle('?'), 'avoir partiel, « ? » des deux côtés');
      assert.deepEqual([v.nombreAppels, estAvoir(v.corpsRecus[0]), v.corpsRecus[1] === fichierF], [2, true, true], 'avoir partiel, puis fichier figé de l’origine');
      avoirEtOrigine();
      await b.refuse(() => b.avoirTotal(f.id), 409, TEXTES.regle('?'), 'avoir total, « ? » des deux côtés');
      assert.deepEqual([v.nombreAppels, estAvoir(v.corpsRecus[0]), v.corpsRecus[1] === fichierF], [2, true, true], 'avoir total, puis fichier figé de l’origine');
      assert.equal(await sequenceAvoir(), sequence, 'aucun rang d’avoir pris');
      assert.equal((await etatPiece(f.id)).statut, 'EMISE', 'origine non annulée');
      v.reinitialiser();
      const annulee = await b.ok(b.avoirTotal(f.id));
      assert.equal(annulee.avoir?.numero, numero(sequence + 1, 'A'), 'rang rendu, repris par l’avoir admis');
    });

    // Correction d'audit de #1155 (controleFactureElectronique.ts, fichierOuErreur : seul FichierCiiImpossible devient un refus
    // « ne peut être écrit » ; toute autre exception remonte). Le générateur est remplacé le temps du test par une fonction qui
    // lève une erreur ordinaire, comme `gereLesContratsRecurrents` dans contrats-recurrents-facture-echeance-tracabilite.test.mjs
    // (même module du serveur compilé, relu par `require`) : sur la pièce émise, puis sur la seule facture d'origine d'un avoir
    // partiel en échec. Lectures écartées :
    //  - toute exception du générateur rendue en 409 « ne peut être écrit » (son texte recopié dans la réponse) ;
    //  - exception de l'origine avalée : origine sans règle connue, avoir refusé 409 pour sa règle (BR-FR-12) ;
    //  - numéro pris ou pièce écrite malgré l'erreur ; texte de l'exception renvoyé au navigateur.
    test('exception du générateur autre qu’un refus « ne peut être écrit » : 500 au texte de la route, sans appel ni numéro, rien d’écrit ; sur la facture d’origine d’un avoir en échec aussi ; générateur rétabli : émise au numéro suivant', async (t) => {
      const generateur = createRequire(import.meta.url)('../dist/src/domaines/factures/fichierCii.js');
      const ecrireCii = generateur.ecrireCii;
      const f = await facture(client, [L({ prixUnitaireHt: 300 })]);
      const p = await brouillon();
      const sequenceAvoirs = await sequenceAvoir();
      let rangAppel = 0;
      let panneAu = 1;
      const panne = t.mock.method(generateur, 'ecrireCii', (modele) => {
        rangAppel += 1;
        if (rangAppel === panneAu) throw new Error('TEST FE-3c-2 panne du générateur');
        return ecrireCii(modele);
      });
      v.reinitialiser();
      await emissionRefusee(p.id, 500, 'Émission de facture impossible.', 'générateur en panne sur la pièce');
      assert.deepEqual([rangAppel, v.nombreAppels], [1, 0], 'générateur appelé une fois, service jamais');
      rangAppel = 0;
      panneAu = 2;
      v.reinitialiser().regler({ erreurs: ['BR-FR-12'] });
      await b.refuse(() => o.avoirPartiel(f.id, [{ designation: `TEST FE-3c-2 avoir panne ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 30, tauxTva: 20, unite: uniteHeure }]),
        500, 'Création de l’avoir partiel impossible.', 'générateur en panne sur l’origine d’un avoir en échec');
      assert.deepEqual([rangAppel, v.nombreAppels, estAvoir(v.corpsRecus[0])], [2, 1, true], 'avoir écrit et soumis, origine en panne avant tout second appel');
      assert.equal(await sequenceAvoir(), sequenceAvoirs, 'aucun rang d’avoir pris');
      panne.mock.restore();
      v.reinitialiser();
      await emissionAdmise(p.id, 'générateur rétabli');
      await sansTrou();
    });

    // Avoir de résiliation (POST /factures/:id/avoir-resiliation, avoirResiliation.ts), mêmes règles, et sa transaction au-delà
    // des 5 000 ms par défaut (R1). Exemple de contrats-recurrents-avoir-resiliation.test.mjs : annuel 2026 à 100 € HT par mois,
    // réglé, résilié au 30-06-2026 : avoir de 600 € HT, 720 € TTC.
    test('avoir de résiliation : service muet 503 ; règle propre 409 (avoir puis origine), rien d’écrit ; règles connues : émis (201) ; transaction au-delà de 5 000 ms', async () => {
      const ct = await b.creerContrat({ client, dateDebut: '01-01-2026', periodiciteFacturationMois: 12, lignes: [b.ligne({ designation: `TEST FE-3c-2 résiliation ${b.suffixe()}`, prixUnitaireHt: '100', dateDebut: '01-01-2026' })] });
      const brouillonEcheance = await b.facturer(ct.id, '2026-01-01');
      await emissionAdmise(brouillonEcheance.id, 'facture de l’échéance 2026');
      const fichierF = v.corpsRecus.at(-1);
      const f = await b.facture(brouillonEcheance.id);
      await b.ok(b.appeler('post', '/reglements', {
        clientId: client.id, dateReglement: fr(b.jour), montant: Number(f.totalTtc), moyen: 'VIREMENT', reference: `TEST-FE3C2-${b.suffixe()}`, affectations: [{ factureId: f.id, montant: Number(f.totalTtc) }],
      }), 201);
      await b.ok(b.appeler('post', `/contrats-recurrents/${ct.id}/resiliation`, { initiative: 'CLIENT', nature: 'ORDINAIRE', motif: 'TEST résiliation FE-3c-2', canal: 'LETTRE_RECOMMANDEE', dateDemande: '30-05-2026', dateEffet: '30-06-2026' }));
      const crediter = () => b.appeler('post', `/factures/${f.id}/avoir-resiliation`, { totalTtcAttendu: 720 });
      const sequence = await sequenceAvoir();
      v.reinitialiser();
      await avecEnv({ EFACTURE_VALIDATEUR_URL: undefined }, () => b.refuse(crediter, 503, TEXTES.muet, 'avoir de résiliation, adresse absente'));
      v.reinitialiser().selon(({ corps }) => (estAvoir(corps) ? { erreurs: ['BR-CO-15', 'BR-FR-12'] } : { erreurs: ['BR-CO-15'] }));
      await b.refuse(crediter, 409, TEXTES.regle('BR-FR-12'), 'avoir de résiliation, règle propre');
      assert.deepEqual([v.nombreAppels, estAvoir(v.corpsRecus[0]), v.corpsRecus[1] === fichierF], [2, true, true], 'avoir, puis fichier figé de l’origine');
      v.reinitialiser().selon(({ corps }) => (estAvoir(corps) ? { erreurs: ['BR-FR-12'], lenteurMs: 5500 } : { erreurs: ['BR-FR-12'] }));
      const r = await avecEnv({ EFACTURE_VALIDATEUR_DELAI_MS: '10000' }, () => b.ok(crediter(), 201));
      assert.equal(v.nombreAppels, 2);
      assert.deepEqual([r.avoir.totalHt, r.avoir.totalTtc, r.avoir.numero], [600, 720, numero(sequence + 1, 'A')], 'avoir de résiliation émis au numéro suivant');
    });

    // R1 sur les deux autres routes d'avoir : une réponse à 5 500 ms, sous un délai de 10 000 ms, laisse émettre l'avoir total
    // et l'avoir partiel. Écarte une transaction d'avoir au délai par défaut de Prisma (5 000 ms).
    test('avoirs total et partiel : transaction au-delà des 5 000 ms par défaut (réponse à 5 500 ms, délai de 10 000 ms), émis', async () => {
      const f = await facture(client, [L({ prixUnitaireHt: 300 })]);
      const g = await facture();
      v.reinitialiser().regler({ lenteurMs: 5500 });
      await avecEnv({ EFACTURE_VALIDATEUR_DELAI_MS: '10000' }, async () => {
        await b.ok(o.avoirPartiel(f.id, [{ designation: `TEST FE-3c-2 avoir lent ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20, unite: uniteHeure }]), 201);
        await b.ok(b.avoirTotal(g.id));
      });
      assert.equal(v.nombreAppels, 2);
      assert.equal((await avoirsDe(g.id)).length, 1);
    });

    // =======================================================================================================================
    // Facturation automatique (v2, C1 : « un validateur muet donne une période refusée avec le texte du 503, reprise au
    // passage suivant ») ; sa transaction au-delà des 5 000 ms par défaut (R1)
    // =======================================================================================================================
    test('facturation automatique : service muet, période refusée au texte du 503, ni facture ni numéro ; service revenu (réponse à 5 500 ms, délai de 10 000 ms), période reprise et facturée au numéro suivant', async () => {
      const M0 = `${b.jour.slice(0, 7)}-01`;
      const { rows: [avant] } = await b.sql.query(`SELECT "joursOuvres", "joursFeries", to_char("facturationAutomatiqueDepuis", 'YYYY-MM-DD') AS depuis FROM "Parametres" WHERE "id" = 'singleton'`);
      const remettre = (joursOuvres, joursFeries, depuis) => b.sql.query('UPDATE "Parametres" SET "joursOuvres" = $1::int[], "joursFeries" = $2::text[], "facturationAutomatiqueDepuis" = $3::date WHERE "id" = \'singleton\'', [joursOuvres, joursFeries, depuis]);
      await remettre([1, 2, 3, 4, 5, 6, 7], [], M0);
      const ct = await b.creerContrat({ client, dateDebut: fr(M0), libelle: `TEST FE-3c-2 automatique ${b.suffixe()}`, lignes: [b.ligne({ designation: `TEST FE-3c-2 automatique ${b.suffixe()}`, prixUnitaireHt: '100', dateDebut: fr(M0) })] });
      const facturesDuContrat = async () => (await b.sql.query('SELECT "id", "statut", "numero" FROM "Facture" WHERE "contratRecurrentId" = $1', [ct.id])).rows;
      const passage = async () => { const corps = await b.ok(b.appeler('post', '/contrats-recurrents/facturation-automatique/passages', {}), 201); return corps?.execution ?? corps; };
      try {
        const sequence = await b.sequence(annee);
        v.reinitialiser();
        const muet = await avecEnv({ EFACTURE_VALIDATEUR_URL: undefined }, passage);
        assert.deepEqual([muet.statut, muet.facturesEmises, muet.erreurs], ['REUSSIE', 0, []], JSON.stringify(muet));
        assert.deepEqual(muet.periodesRefusees.filter((r) => r.contratId === ct.id).map((r) => [r.periodeDebut, r.motif]), [[M0, TEXTES.muet]], 'période refusée au texte du 503');
        assert.deepEqual(await facturesDuContrat(), [], 'ni facture ni brouillon');
        assert.equal(await b.sequence(annee), sequence, 'aucun numéro pris');
        v.reinitialiser().regler({ lenteurMs: 5500 });
        const repris = await avecEnv({ EFACTURE_VALIDATEUR_DELAI_MS: '10000' }, passage);
        assert.deepEqual([repris.statut, repris.facturesEmises, repris.periodesRefusees.filter((r) => r.contratId === ct.id)], ['REUSSIE', 1, []], JSON.stringify(repris));
        assert.equal(v.nombreAppels, 1);
        assert.deepEqual((await facturesDuContrat()).map((x) => [x.statut, x.numero]), [['EMISE', numero(sequence + 1)]], 'facturée au numéro suivant');
        await sansTrou();
      } finally {
        await b.changerStatut(ct.id, 'ANNULE');
        await remettre(avant.joursOuvres.map(Number), avant.joursFeries, avant.depuis);
      }
    });

    // =======================================================================================================================
    // Concurrence (v1, point 7 : sous le verrou de la numérotation ; v2, R1 : « 200 ou 503, jamais 500, sans trou »)
    // =======================================================================================================================

    // Deux émissions lancées ensemble, retenues par le verrou de la numérotation tenu par le test, puis libérées : les appels au
    // service ne se chevauchent jamais (au plus un à la fois), les numéros sont consécutifs. Un premier appel en échec rend son
    // rang : l'autre émission prend le numéro suivant. Un service plus lent que le délai : deux 503, aucun numéro, jamais 500.
    // Écarte un appel hors du verrou (deux appels simultanés), un rang perdu par le refus, une erreur 500 sous concurrence.
    async function deuxEmissions(ids) {
      const tenue = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT pg_advisory_xact_lock(814086)::text`, { contexte: 'verrou de la numérotation tenu par le test' });
      try {
        const demandes = ids.map((id) => b.emettre(id).then((r) => r));
        assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 2 }), 'les deux émissions attendent le verrou');
        tenue.liberer();
        await tenue.fin;
        return await Promise.all(demandes);
      } finally {
        tenue.liberer();
        await tenue.fin.catch(() => {});
      }
    }
    test('concurrence : deux émissions face à un service lent (300 ms) : appels jamais simultanés, numéros consécutifs ; premier appel en échec : 409 et 200 au numéro suivant (rang rendu) ; service plus lent que le délai : deux 503, aucun numéro', { timeout: 60_000 }, async () => {
      let sequence = await b.sequence(annee);
      const [p1, p2] = [await brouillon(), await brouillon()];
      v.reinitialiser().regler({ lenteurMs: 300 });
      const deux = await deuxEmissions([p1.id, p2.id]);
      assert.deepEqual(deux.map((r) => r.status), [200, 200], JSON.stringify(deux.map((r) => r.body)));
      assert.deepEqual(deux.map((r) => r.body.numero).sort(), [numero(sequence + 1), numero(sequence + 2)], 'numéros consécutifs');
      assert.deepEqual([v.nombreAppels, v.maxSimultanes], [2, 1], 'deux appels, jamais simultanés');

      sequence = await b.sequence(annee);
      const [p3, p4] = [await brouillon(), await brouillon()];
      v.reinitialiser().enchainer({ lenteurMs: 300, erreurs: ['BR-CO-15'] }, { lenteurMs: 300 });
      const avecRefus = await deuxEmissions([p3.id, p4.id]);
      assert.deepEqual(avecRefus.map((r) => r.status).sort(), [200, 409], JSON.stringify(avecRefus.map((r) => r.body)));
      assert.equal(avecRefus.find((r) => r.status === 409).body.error, TEXTES.regle('BR-CO-15'));
      assert.equal(avecRefus.find((r) => r.status === 200).body.numero, numero(sequence + 1), 'rang rendu par le refus, repris par l’autre émission');
      assert.deepEqual([v.nombreAppels, v.maxSimultanes], [2, 1]);

      sequence = await b.sequence(annee);
      const [p5, p6] = [await brouillon(), await brouillon()];
      v.reinitialiser().regler({ lenteurMs: 1500 });
      const lentes = await avecEnv({ EFACTURE_VALIDATEUR_DELAI_MS: '500' }, () => deuxEmissions([p5.id, p6.id]));
      assert.deepEqual(lentes.map((r) => [r.status, r.body.error]), [[503, TEXTES.muet], [503, TEXTES.muet]], 'deux 503, jamais 500');
      assert.equal(await b.sequence(annee), sequence, 'aucun numéro pris');
      assert.deepEqual([(await etatPiece(p5.id)).statut, (await etatPiece(p6.id)).statut], ['BROUILLON', 'BROUILLON']);
      await sansTrou();
    });

    // Audit droits et sécurité de #1155 (T1) : aucune donnée de la pièce n'est écrite dans les journaux du serveur (console), que
    // la pièce soit refusée pour une règle, que le service soit muet ou que la pièce soit émise. Mutant écarté : le fichier CII
    // (ou la réponse du service) recopié au journal par validerAupresDuValidateur.
    test('journal du serveur : ni la pièce ni son fichier CII écrits sur la console (refus 409, service muet, émission admise)', async () => {
      const designation = `TEST FE-3c-2 désignation témoin du journal ${b.suffixe()}`;
      const ecrits = [];
      const noms = ['log', 'info', 'warn', 'error', 'debug', 'trace'];
      const avant = Object.fromEntries(noms.map((nom) => [nom, console[nom]]));
      for (const nom of noms) console[nom] = (...args) => { ecrits.push(args.map((a) => (typeof a === 'string' ? a : String(a?.stack ?? a))).join(' ')); };
      try {
        const p = await brouillon(client, [L({ designation })]);
        v.reinitialiser().regler({ erreurs: ['BR-CO-15'] });
        await emissionRefusee(p.id, 409, TEXTES.regle('BR-CO-15'), 'journal : règle en échec');
        v.reinitialiser().regler({ coupure: true });
        await emissionRefusee(p.id, 503, TEXTES.muet, 'journal : service muet');
        v.reinitialiser();
        await emissionAdmise(p.id, 'journal : émission admise');
        assert.equal(v.nombreAppels, 1, 'le service a bien reçu le fichier');
      } finally {
        for (const nom of noms) console[nom] = avant[nom];
      }
      const texte = ecrits.join('\n');
      for (const temoin of [designation, '<rsm:', 'CrossIndustryInvoice']) assert.ok(!texte.includes(temoin), `journal du serveur sans « ${temoin} »`);
    });
  });
}
