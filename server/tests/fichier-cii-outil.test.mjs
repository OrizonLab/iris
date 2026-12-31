// Lot FE-3a : outil de la validation officielle des fichiers de facture électronique (cadrage v2 de FE-3, issue #1146, § 1
// « Versions de référence » et § 3, « Job de CI dédié » ; cadrage de Nelson du 19-11-2026 : « Job CI dédié, lancé seulement
// quand la facturation change » ; « validateurs officiels dans un conteneur de CI plutôt que saxon-js »).
//
// Règles éprouvées, sans base ni réseau, par appel des modules de server/scripts/efacture/ :
//  - référentiels (§ 1 : « Chaque artefact est figé à son étiquette, avec son empreinte sha256 ») : chaque URL en https, figée
//    par une SHA de commit de 40 caractères (dépôts GitHub) ou une version Maven publiée, chaque empreinte sha256 de 64
//    caractères hexadécimaux ; image Java figée par son empreinte, miroir à la même empreinte ; chaque fichier qu'emploie le
//    validateur (schéma, schematrons, jars) est téléchargé et vérifié ;
//  - validation (§ 1 et § 3) : schéma XSD de Factur-X 1.09.2 profil EN 16931 ; schematrons bloquants EN 16931 1.3.17 et
//    1.3.16, Factur-X 1.09.2 et BR-FR v1.4.0.04 ; avertissements BR-FR à part ; témoin invalide passé au validateur ;
//  - variante à note BAR « B2B » (N-FE3-1 de l'avis sur le cadrage : sans elle, BR-FR-11 et BR-FR-21 ne se déclenchent pas) ;
//  - témoin invalide : un fichier d'ecrireCii dont le seul défaut est le total TTC (BT-112) porté à 1332.61 (BR-CO-15).
// Le validateur Java lui-même (ValiderFactures.java : zéro fichier, témoin accepté) et le téléchargement ne sont joués que par
// le travail de CI « Facturation électronique — validation » ou en local (`npm run efacture:valider`), qui exigent Java et les
// référentiels : ils ne le sont pas ici.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, posix } from 'node:path';
import { createRequire } from 'node:module';
import { createConnection } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test, { before, describe } from 'node:test';

const TITRE = 'Lot FE-3a : outil de la validation officielle (référentiels figés, options du validateur, note BAR, témoin invalide)';
const ICI = dirname(fileURLToPath(import.meta.url));
const SERVEUR = join(ICI, '..');
const TEMOIN = join(SERVEUR, 'scripts', 'efacture', 'temoin-invalide.xml');

describe(TITRE, () => {
  let ref; let outil; let cii; let mc;
  before(async () => {
    ref = await import('../scripts/efacture/referentiels.mjs');
    outil = await import('../scripts/efacture/valider-factures.mjs');
    cii = await import('../dist/src/domaines/factures/fichierCii.js');
    mc = await import('../dist/src/domaines/factures/modeleCanonique.js');
  });

  // § 1 : chaque artefact figé, avec son empreinte. Lectures écartées : une URL en http, une branche (« main ») ou une étiquette
  // mobile au lieu d'une SHA de commit, une version Maven « SNAPSHOT » ou « LATEST », une empreinte tronquée ou en majuscules,
  // un fichier du cache hors de son dossier (« .. ») ou dont le nom diffère de celui de l'URL.
  test('référentiels : chaque URL en https, figée par une SHA de commit de 40 caractères ou une version Maven, chaque empreinte sha256 de 64 caractères hexadécimaux', () => {
    assert.ok(ref.FICHIERS.length >= 12, `${ref.FICHIERS.length} référentiels`);
    const chemins = new Set();
    for (const entree of ref.FICHIERS) {
      assert.deepEqual(Object.keys(entree).sort(), ['fichier', 'sha256', 'url'], JSON.stringify(entree));
      const { fichier, url, sha256 } = entree;
      assert.match(sha256, /^[0-9a-f]{64}$/, `${fichier} : empreinte sha256`);
      assert.ok(!chemins.has(fichier), `${fichier} en double`);
      chemins.add(fichier);
      assert.equal(posix.normalize(fichier), fichier, `${fichier} : chemin normalisé`);
      assert.ok(!fichier.startsWith('/') && !fichier.split('/').includes('..'), `${fichier} : chemin relatif au cache`);
      const adresse = new URL(url);
      assert.equal(adresse.protocol, 'https:', `${url} : https`);
      assert.ok(!adresse.search && !adresse.hash, `${url} : sans paramètre`);
      assert.equal(basename(fichier), decodeURIComponent(basename(adresse.pathname)), `${fichier} : même nom que l’URL`);
      const segments = adresse.pathname.split('/').filter(Boolean);
      if (adresse.hostname === 'raw.githubusercontent.com') {
        assert.match(segments[2], /^[0-9a-f]{40}$/, `${url} : figée par une SHA de commit de 40 caractères`);
      } else if (adresse.hostname === 'repo1.maven.org') {
        assert.equal(segments[0], 'maven2');
        const [version, nom] = segments.slice(-2);
        const artefact = segments[segments.length - 3];
        assert.match(version, /^\d+(\.\d+)+$/, `${url} : version Maven publiée`);
        assert.equal(nom, `${artefact}-${version}.jar`, `${url} : jar de la version`);
      } else {
        assert.fail(`${url} : hôte inattendu (${adresse.hostname})`);
      }
    }
  });

  // Référentiels réellement employés : chaque fichier que le validateur reçoit (schéma, schematrons, jars du classpath) est
  // téléchargé et vérifié par son empreinte ; les fichiers d'un schéma ou d'un schematron partagent son dossier (inclusions
  // relatives). Lecture écartée : un schematron ajouté aux options sans référentiel figé (lu d'un cache non vérifié).
  test('chaque fichier employé par le validateur (schéma, schematrons, classpath) est un référentiel figé, dans le dossier de ses inclusions', () => {
    const figes = new Set(ref.FICHIERS.map((f) => f.fichier));
    for (const fichier of [ref.XSD, ...Object.values(ref.BLOQUANTS), ...Object.values(ref.AVERTISSEMENTS), ...ref.CLASSPATH]) {
      assert.ok(figes.has(fichier), `${fichier} : absent des référentiels figés`);
    }
    for (const xsd of ref.FICHIERS.filter((f) => f.fichier.endsWith('.xsd'))) assert.equal(dirname(xsd.fichier), dirname(ref.XSD), `${xsd.fichier} : dossier du schéma`);
    const codes = ref.FICHIERS.find((f) => f.fichier.endsWith('FACTUR-X_EN16931_codedb.xml'));
    assert.ok(codes, 'table des codes du schematron Factur-X figée');
    assert.equal(dirname(codes.fichier), dirname(ref.BLOQUANTS['Factur-X-1.09.2']), 'table des codes dans le dossier du schematron Factur-X');
    assert.deepEqual(ref.CLASSPATH.map((jar) => basename(jar)), ['Saxon-HE-13.1.jar', 'xmlresolver-6.1.0.jar'], 'Saxon-HE (XSLT 2, et non saxon-js) et sa dépendance');
  });

  // § 3 : « moteurs dans une image figée par empreinte ». Lectures écartées : image adressée par une étiquette (« :21-jdk »),
  // miroir à une autre empreinte ou d'une autre image, empreinte tronquée.
  test('image Java figée par son empreinte, et miroir de la même image à la même empreinte', () => {
    const empreinte = /^([a-z0-9./-]+)@sha256:([0-9a-f]{64})$/;
    const image = empreinte.exec(ref.IMAGE);
    const miroir = empreinte.exec(ref.IMAGE_MIROIR);
    assert.ok(image, `IMAGE figée par empreinte : ${ref.IMAGE}`);
    assert.ok(miroir, `IMAGE_MIROIR figée par empreinte : ${ref.IMAGE_MIROIR}`);
    assert.equal(miroir[2], image[2], 'même empreinte');
    assert.ok(!image[1].includes(':') && !miroir[1].includes(':'), 'aucune étiquette');
    assert.equal(ref.IMAGE_MIROIR, `mirror.gcr.io/library/${ref.IMAGE}`, 'miroir de la même image officielle');
  });

  // § 1 et § 3 : schéma XSD de Factur-X 1.09.2 profil EN 16931 ; quatre schematrons bloquants (EN 16931 1.3.17 et 1.3.16, tant
  // que France_RFE joint la 1.3.16 ; Factur-X 1.09.2 ; BR-FR v1.4.0.04), les avertissements BR-FR à part ; dossier des fichiers
  // et témoin invalide. Options écrites ici en dur : un schematron retiré, passé en avertissement ou pointé vers un autre fichier
  // fait échouer le test.
  test('options du validateur : schéma XSD, quatre schematrons bloquants, avertissements BR-FR, dossier des fichiers et témoin invalide', () => {
    assert.deepEqual(outil.optionsValidateur('/r', '/f', '/t/temoin.xml'), [
      '--xsd', '/r/facturx-1.09.2-xsd/Factur-X_EN16931.xsd',
      '--bloquant', 'EN16931-1.3.17=/r/en16931-1.3.17/EN16931-CII-validation.xslt',
      '--bloquant', 'EN16931-1.3.16=/r/en16931-1.3.16/EN16931-CII-validation.xslt',
      '--bloquant', 'Factur-X-1.09.2=/r/facturx-1.09.2-xslt/FACTUR-X_EN16931.xslt',
      '--bloquant', 'BR-FR-1.4.0.04=/r/br-fr-1.4.0.04/BR-FR-Flux2-Schematron-CII.xslt',
      '--avertissement', 'BR-FR-1.4.0.04-avertissements=/r/br-fr-1.4.0.04/BR-FR-Flux2-Schematron-CII_WARNING.xslt',
      '--fichiers', '/f', '--temoin-invalide', '/t/temoin.xml',
    ]);
    // Le dossier lu par défaut est celui où les tests écrivent (tests/sortie-efacture), le cache est hors de tests/.
    assert.equal(outil.SORTIE_PAR_DEFAUT, join(ICI, 'sortie-efacture'));
    assert.equal(outil.CACHE, join(SERVEUR, '.cache-efacture'));
  });

  // N-FE3-1 de l'avis sur le cadrage : variante du fichier avec la note BAR « B2B », dernière note de l'en-tête (BG-1), avant la
  // fermeture de rsm:ExchangedDocument ; null sans en-tête. Lectures écartées : note ajoutée en tête de document, hors de
  // l'en-tête, en double, ou fichier rendu tel quel sans en-tête.
  test('note BAR « B2B » : insérée une fois, en dernière note de l’en-tête ; aucune variante pour un fichier sans en-tête', () => {
    assert.equal(outil.NOTE_BAR_B2B, '<ram:IncludedNote><ram:Content>B2B</ram:Content><ram:SubjectCode>BAR</ram:SubjectCode></ram:IncludedNote>');
    const source = {
      type: 'FACTURE', numero: 'F2026-0042', origine: 'HORS_AFFAIRE', dateEmission: '2026-12-31', dateEcheance: '2027-01-30', referenceAchat: null, categorieOperation: 'S', optionDebits: 'NON',
      datePrestation: '2026-12-15', periodeDebut: null, periodeFin: null, totalHt: 10, totalTva: 2, totalTtc: 12,
      vendeur: { raisonSociale: 'TEST Vendeur', nomCommercial: null, siret: '10000000900017', siren: '100000009', tvaIntra: 'FR88100000009', adresseReceptionStatuts: '100000009_STATUTS', adresse: '1 place des Contrats', complementAdresse: null, codePostal: '14000', ville: 'Caen', codePays: 'FR' },
      acheteur: { raisonSociale: 'TEST Acheteur', typeClient: 'B2B_FRANCE', siren: '200000008', siret: '20000000800017', tvaIntra: 'FR37200000008', adresseFacturationElectronique: '200000008', adresse: '2 rue du Client', complementAdresse: null, codePostal: '75008', ville: 'Paris', codePays: 'FR' },
      lieu: { adresse: null, complementAdresse: null, codePostal: null, ville: null, codePays: null, texte: null },
      paiement: { moyen: null, iban: null, bic: null },
      mentions: { penalites: 'TEST pénalités', escompte: 'TEST escompte', indemniteForfaitaire: 'TEST indemnité' },
      factureOrigine: null, ventilation: [{ tauxTva: 20, totalHt: 10, totalTva: 2 }],
      lignes: [{ ordre: 0, designation: 'TEST ligne', quantite: 1, prixUnitaireHt: 10, totalHt: 10, tauxTva: 20, uniteCode: 'C62', tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null, echeance: null }],
    };
    for (const mentions of [source.mentions, null]) {
      const xml = cii.ecrireCii(mc.modeleCanonique({ ...source, mentions }, { brouillon: false }));
      const variante = outil.avecNoteBar(xml);
      const fin = '</rsm:ExchangedDocument>';
      assert.equal(variante.split(outil.NOTE_BAR_B2B).length, 2, 'une seule note BAR');
      assert.equal(variante, xml.replace(fin, `${outil.NOTE_BAR_B2B}${fin}`), 'note juste avant la fermeture de l’en-tête');
      const entete = variante.slice(variante.indexOf('<rsm:ExchangedDocument>'), variante.indexOf(fin) + fin.length);
      const notes = [...entete.matchAll(/<ram:SubjectCode>([A-Z]+)<\/ram:SubjectCode>/g)].map((m) => m[1]);
      assert.deepEqual(notes, mentions ? ['PMT', 'PMD', 'AAB', 'BAR'] : ['BAR'], 'BAR en dernière note de l’en-tête');
      assert.equal(variante.replace(outil.NOTE_BAR_B2B, ''), xml, 'rien d’autre ne change');
    }
    for (const sansEntete of ['', '<?xml version="1.0" encoding="UTF-8"?>\n<rsm:CrossIndustryInvoice/>', '<rsm:ExchangedDocument/>']) assert.equal(outil.avecNoteBar(sansEntete), null, JSON.stringify(sansEntete));
  });

  // § 3 : « un fichier invalide de contrôle doit échouer ». Le témoin est un fichier d'ecrireCii dont le seul défaut est le total
  // TTC (BT-112) porté à 1332.61 au lieu de 1332.60 (BR-CO-15) : BT-115 = BT-109 + BT-110 et chaque autre somme reste juste, si
  // bien que son refus prouve que la règle BR-CO-15 est appliquée, et non qu'un autre défaut est relevé. Identifiants fictifs
  // des exemples de la FNFE-MPE. Lectures écartées : témoin mal formé (refusé par le seul schéma), témoin à plusieurs défauts,
  // témoin qui ne suit plus la forme du générateur.
  test('témoin invalide : fichier d’ecrireCii dont le seul défaut est un BT-112 faux (1332.61 au lieu de BT-109 + BT-110 = 1332.60)', () => {
    const temoin = readFileSync(TEMOIN, 'utf8');
    const valeur = (nom) => {
      const valeurs = [...temoin.matchAll(new RegExp(`<ram:${nom}(?: [^>]*)?>([^<]*)</ram:${nom}>`, 'g'))].map((m) => m[1]);
      return valeurs;
    };
    const cents = (texte) => Math.round(Number(texte) * 100);
    const [ht] = valeur('TaxBasisTotalAmount');
    const [tva] = valeur('TaxTotalAmount');
    assert.deepEqual(valeur('GrandTotalAmount'), ['1332.61'], 'BT-112 faux');
    assert.deepEqual(valeur('DuePayableAmount'), ['1332.60'], 'BT-115 juste');
    assert.equal(cents(ht) + cents(tva), 133260, 'BT-109 + BT-110 = 1332.60');
    assert.notEqual(cents(ht) + cents(tva), cents('1332.61'), 'BR-CO-15 en échec');
    // Le témoin est le fichier qu'ecrireCii écrit pour sa source, au seul BT-112 près (commentaire d'en-tête retiré).
    const source = {
      type: 'FACTURE', numero: 'F-2026-0001', origine: 'HORS_AFFAIRE', dateEmission: '2026-12-31', dateEcheance: '2027-01-30', referenceAchat: 'BC-12', categorieOperation: 'S', optionDebits: 'OUI',
      datePrestation: '2026-12-15', periodeDebut: null, periodeFin: null, totalHt: 1110.5, totalTva: 222.1, totalTtc: 1332.6,
      vendeur: { raisonSociale: 'Vendeur SAS', nomCommercial: 'Vendeur', siret: '10000000900017', siren: '100000009', tvaIntra: 'FR88100000009', adresseReceptionStatuts: '100000009_STATUTS', adresse: '1 place des Contrats', complementAdresse: null, codePostal: '14000', ville: 'Caen', codePays: 'FR' },
      acheteur: { raisonSociale: 'Client SARL', typeClient: 'B2B_FRANCE', siren: '200000008', siret: '20000000800014', tvaIntra: 'FR66200000008', adresseFacturationElectronique: '200000008_FACTURES', adresse: '2 rue du Client', complementAdresse: 'Bât. B', codePostal: '75008', ville: 'Paris', codePays: 'FR' },
      lieu: { adresse: '3 chemin du Site', complementAdresse: null, codePostal: '69001', ville: 'Lyon', codePays: 'FR', texte: null },
      paiement: { moyen: 'VIREMENT', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP' },
      mentions: { penalites: 'Pénalités : 3 fois le taux légal', escompte: 'Pas d’escompte', indemniteForfaitaire: 'Indemnité forfaitaire 40 €' },
      factureOrigine: null, ventilation: [{ tauxTva: 20, totalHt: 1110.5, totalTva: 222.1 }],
      lignes: [
        { ordre: 0, designation: 'Main d’œuvre <technicien> & "dépannage"', quantite: 2.5, prixUnitaireHt: 64.2, totalHt: 160.5, tauxTva: 20, uniteCode: 'HUR', tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null, echeance: null },
        { ordre: 1, designation: 'Maintenance annuelle', quantite: 1, prixUnitaireHt: 950, totalHt: 950, tauxTva: 20, uniteCode: 'C62', tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null, echeance: { montantBaseHt: 1000, remiseHt: 50, montantHt: 950, debut: '2027-01-01', fin: '2027-12-31' } },
      ],
    };
    const valide = cii.ecrireCii(mc.modeleCanonique(source, { brouillon: false }));
    assert.ok(valide.includes('<ram:GrandTotalAmount>1332.60</ram:GrandTotalAmount>'));
    const attendu = valide.replace('<ram:GrandTotalAmount>1332.60</ram:GrandTotalAmount>', '<ram:GrandTotalAmount>1332.61</ram:GrandTotalAmount>');
    const sansCommentaire = temoin.replace(/^(<\?xml version="1\.0" encoding="UTF-8"\?>\n)<!--[^]*?-->\n/, '$1');
    assert.notEqual(sansCommentaire, temoin, 'commentaire d’en-tête du témoin');
    assert.equal(sansCommentaire, attendu, 'témoin = fichier d’ecrireCii au seul BT-112 près (à régénérer si le générateur change)');
  });
});

// Audit droits et sécurité de #1147 (T1) : chaîne d'approvisionnement du travail de CI, jouée sans réseau, sans Java ni Docker.
// L'outil réel (valider-factures.mjs et le témoin) est copié dans un dossier temporaire, avec des référentiels de même chemin
// et de même URL mais au contenu de test (empreintes calculées ici), et lancé avec de faux `curl` et `docker` en tête du PATH,
// qui écrivent ce qu'ils reçoivent. Règles éprouvées : une empreinte qui diffère arrête tout, au téléchargement comme dans le
// cache ; l'image est tirée par son empreinte, puis le miroir à la même empreinte ; le conteneur tourne sans réseau, montages
// en lecture seule ; chaque fichier est validé avec sa variante à note BAR ; zéro fichier vaut échec ; sans Docker, la
// validation est dite non jouée (code 2). Lectures écartées : empreinte non vérifiée, fichier du cache admis sans empreinte,
// image adressée par une étiquette, conteneur avec réseau ou montage en écriture, zéro fichier ou Docker absent tenus pour une
// réussite.
describe('Lot FE-3a : outil de la validation officielle joué avec de faux curl et docker (empreintes, image, conteneur sans réseau)', () => {
  let ref;
  before(async () => { ref = await import('../scripts/efacture/referentiels.mjs'); });
  const OUTIL = join(SERVEUR, 'scripts', 'efacture');
  const FAUX_CURL = [
    '#!/bin/sh',
    'ici=$(dirname "$0")',
    'echo "$@" >> "$ici/appels-curl"',
    'sortie=""; url=""',
    'while [ $# -gt 0 ]; do case "$1" in -o) sortie="$2"; shift 2;; --retry|--retry-delay) shift 2;; -*) shift;; *) url="$1"; shift;; esac; done',
    'if [ -e "$ici/altere" ]; then printf "altere" > "$sortie"; else printf "faux:%s" "$url" > "$sortie"; fi',
    '',
  ].join('\n');
  const FAUX_DOCKER = [
    '#!/bin/sh',
    'ici=$(dirname "$0")',
    'case "$1" in',
    '  info) if [ -e "$ici/docker-absent" ]; then exit 1; fi; exit 0;;',
    '  pull) echo "$@" >> "$ici/appels-docker"; if [ -e "$ici/hub-refuse" ]; then case "$3" in mirror.gcr.io/*) ;; *) exit 1;; esac; fi; exit 0;;',
    '  run) echo "$@" >> "$ici/appels-docker"; for a in "$@"; do case "$a" in *:/fichiers*) ls "${a%%:/fichiers*}" > "$ici/fichiers-vus";; esac; done; exit 0;;',
    'esac',
    'exit 0',
    '',
  ].join('\n');
  const empreinte = (texte) => createHash('sha256').update(texte).digest('hex');

  // Dossier temporaire : outil copié, référentiels de test, faux binaires et un dossier de fichiers (`xml` : noms des fichiers).
  function banc({ xml = ['F2026-0001.xml'], drapeaux = [] } = {}) {
    const racine = mkdtempSync(join(tmpdir(), 'iris-audit-efacture-'));
    const outil = join(racine, 'server', 'scripts', 'efacture');
    mkdirSync(outil, { recursive: true });
    for (const nom of ['valider-factures.mjs', 'lire-facturx.mjs', 'temoin-invalide.xml']) copyFileSync(join(OUTIL, nom), join(outil, nom));
    writeFileSync(join(outil, 'referentiels.mjs'), [
      "import { createHash } from 'node:crypto';",
      `import * as vrai from ${JSON.stringify(join(OUTIL, 'referentiels.mjs'))};`,
      'export const { IMAGE, IMAGE_MIROIR, CLASSPATH, XSD, BLOQUANTS, AVERTISSEMENTS } = vrai;',
      "export const FICHIERS = vrai.FICHIERS.map(({ fichier, url }) => ({ fichier, url, sha256: createHash('sha256').update(`faux:${url}`).digest('hex') }));",
      '',
    ].join('\n'));
    const bin = join(racine, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'curl'), FAUX_CURL);
    writeFileSync(join(bin, 'docker'), FAUX_DOCKER);
    chmodSync(join(bin, 'curl'), 0o755);
    chmodSync(join(bin, 'docker'), 0o755);
    for (const drapeau of drapeaux) writeFileSync(join(bin, drapeau), '');
    const fichiers = join(racine, 'fichiers');
    mkdirSync(fichiers);
    for (const nom of xml) writeFileSync(join(fichiers, nom), '<rsm:CrossIndustryInvoice><rsm:ExchangedDocument></rsm:ExchangedDocument></rsm:CrossIndustryInvoice>');
    const lancer = () => spawnSync(process.execPath, [join(outil, 'valider-factures.mjs'), '--fichiers', fichiers], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    const appels = (nom) => (existsSync(join(bin, nom)) ? readFileSync(join(bin, nom), 'utf8').trim().split('\n') : []);
    return { racine, outil, bin, cache: join(racine, 'server', '.cache-efacture'), lancer, appels, nettoyer: () => rmSync(racine, { recursive: true, force: true }) };
  }

  test('empreinte d’un téléchargement qui diffère : arrêt (code 1), fichier partiel retiré, rien dans le cache, aucun conteneur', () => {
    const b = banc({ drapeaux: ['altere'] });
    try {
      const r = b.lancer();
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stderr, /Empreinte inattendue pour outils\/Saxon-HE-13\.1\.jar/);
      assert.deepEqual(existsSync(join(b.cache, 'outils')) ? readdirSync(join(b.cache, 'outils')) : [], [], 'ni fichier ni fichier partiel dans le cache');
      assert.deepEqual(b.appels('appels-docker'), [], 'aucun tirage ni conteneur');
    } finally { b.nettoyer(); }
  });

  test('fichier du cache altéré : retéléchargé et vérifié, jamais employé tel quel', () => {
    const b = banc();
    try {
      for (const { fichier } of ref.FICHIERS) {
        mkdirSync(dirname(join(b.cache, fichier)), { recursive: true });
        writeFileSync(join(b.cache, fichier), 'altéré dans le cache');
      }
      const r = b.lancer();
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.equal(b.appels('appels-curl').length, ref.FICHIERS.length, 'chaque fichier altéré est retéléchargé');
      for (const { fichier, url } of ref.FICHIERS) assert.equal(readFileSync(join(b.cache, fichier), 'utf8'), `faux:${url}`, `${fichier} remplacé`);
      // Second passage : le cache vérifié sert tel quel, sans téléchargement.
      assert.equal(b.lancer().status, 0);
      assert.equal(b.appels('appels-curl').length, ref.FICHIERS.length, 'aucun nouveau téléchargement');
    } finally { b.nettoyer(); }
  });

  test('conteneur : image tirée par son empreinte, sans réseau, montages en lecture seule, fichiers et variantes à note BAR, témoin', () => {
    const b = banc({ xml: ['F2026-0001.xml', 'A2026-0001.xml'] });
    try {
      const r = b.lancer();
      assert.equal(r.status, 0, r.stdout + r.stderr);
      const docker = b.appels('appels-docker');
      assert.deepEqual(docker[0].split(' '), ['pull', '--quiet', ref.IMAGE], 'tirage par empreinte');
      const run = docker.find((ligne) => ligne.startsWith('run ')).split(' ');
      assert.deepEqual(run.slice(0, 4), ['run', '--rm', '--network', 'none'], 'conteneur sans réseau');
      const montages = run.flatMap((arg, i) => (run[i - 1] === '-v' ? [arg] : []));
      assert.deepEqual(montages.map((m) => m.slice(m.indexOf(':'))), [':/referentiels:ro', ':/fichiers:ro', ':/outil:ro'], 'montages en lecture seule');
      assert.equal(montages[0], `${b.cache}:/referentiels:ro`);
      assert.equal(run[run.indexOf(montages[2]) + 1], ref.IMAGE, 'image lancée par son empreinte');
      assert.ok(run.includes('/outil/ValiderFactures.java') && run.includes('/outil/temoin-invalide.xml'), 'validateur et témoin de l’outil');
      assert.deepEqual(readFileSync(join(b.bin, 'fichiers-vus'), 'utf8').trim().split('\n').sort(),
        ['A2026-0001.note-bar-b2b.xml', 'A2026-0001.xml', 'F2026-0001.note-bar-b2b.xml', 'F2026-0001.xml'], 'chaque fichier et sa variante à note BAR');
    } finally { b.nettoyer(); }
  });

  test('Docker Hub refuse le tirage : miroir à la même empreinte, et jamais une étiquette', () => {
    const b = banc({ drapeaux: ['hub-refuse'] });
    try {
      assert.equal(b.lancer().status, 0);
      const tirages = b.appels('appels-docker').filter((l) => l.startsWith('pull ')).map((l) => l.split(' ')[2]);
      assert.deepEqual(tirages, [ref.IMAGE, ref.IMAGE, ref.IMAGE_MIROIR]);
      const run = b.appels('appels-docker').find((l) => l.startsWith('run ')).split(' ');
      assert.ok(run.includes(ref.IMAGE_MIROIR) && !run.includes(ref.IMAGE), 'conteneur lancé depuis le miroir');
    } finally { b.nettoyer(); }
  });

  test('zéro fichier : échec (code 1) sans conteneur ; Docker absent : validation non jouée (code 2), jamais réussie', () => {
    const vide = banc({ xml: [] });
    try {
      const r = vide.lancer();
      assert.equal(r.status, 1, r.stdout);
      assert.match(r.stdout, /ÉCHEC : aucun fichier à valider/);
      assert.ok(!vide.appels('appels-docker').some((l) => l.startsWith('run ')), 'aucun conteneur');
    } finally { vide.nettoyer(); }
    const sansDocker = banc({ drapeaux: ['docker-absent'] });
    try {
      const r = sansDocker.lancer();
      assert.equal(r.status, 2, r.stdout);
      assert.match(r.stdout, /Validation NON JOUÉE/);
      assert.deepEqual(sansDocker.appels('appels-docker'), []);
    } finally { sansDocker.nettoyer(); }
  });
});

// Lot FE-3b (cadrage v2 de #1146, § « FE-3b » ; précisions, commentaire 8253494251, points 2 et 5) : le travail de CI lit chaque
// Factur-X (.pdf) du dossier par lire-facturx.mjs (un seul fichier joint « factur-x.xml », relation Alternative, tableau AF du
// catalogue, XMP Factur-X et PDF/A-3), valide son XML joint comme un fichier CII avec sa variante à note BAR, et valide le PDF
// en PDF/A-3b par veraPDF 1.30.4 dans son image officielle figée par empreinte, sans réseau, en lecture seule, avec le témoin
// temoin-invalide.pdf, qui doit être refusé. En local : `--java-local` et `--verapdf <lanceur>` ; sans eux, la partie PDF/A
// est dite non jouée, jamais réussie. Joué sans base ni réseau, sans Java, Docker ni veraPDF : les Factur-X sont produits par le
// serveur compilé (ouvrirDocumentPdf et joindreFacturX, ceux de la route), leurs variantes altérées par PDFKit, et l'outil
// réel est lancé avec de faux `curl`, `docker`, `java` et lanceur veraPDF, qui écrivent ce qu'ils reçoivent et rendent des
// verdicts au format texte de veraPDF (« PASS|FAIL <fichier> 3b », relevé sur veraPDF 1.30.4 réel le 31-12-2026).
describe('Lot FE-3b : lecture du Factur-X et validation PDF/A-3b par veraPDF (outil du travail de CI, faux docker, java et veraPDF)', () => {
  let ref; let lire; let outil; let gabarit; let joindre; let polices; let PDFDocument;
  before(async () => {
    ref = await import('../scripts/efacture/referentiels.mjs');
    lire = await import('../scripts/efacture/lire-facturx.mjs');
    outil = await import('../scripts/efacture/valider-factures.mjs');
    gabarit = await import('../dist/src/domaines/documents/gabarit.js');
    joindre = await import('../dist/src/domaines/factures/joindreFacturX.js');
    polices = await import('../dist/src/domaines/documents/polices.js');
    PDFDocument = createRequire(join(SERVEUR, 'package.json'))('pdfkit');
  });
  const OUTIL = join(SERVEUR, 'scripts', 'efacture');
  const DATE = new Date('2026-12-31T10:11:12.000Z');
  // XML joint : caractères hors ASCII (UTF-8 du fichier joint) et forme d'un fichier CII (en-tête pour la note BAR).
  const XML = '<?xml version="1.0" encoding="UTF-8"?>\n<rsm:CrossIndustryInvoice><rsm:ExchangedDocument><ram:ID>F2026-0001</ram:ID></rsm:ExchangedDocument><ram:Name>main d’œuvre é 1 234,56 €</ram:Name></rsm:CrossIndustryInvoice>\n';

  // Factur-X d'essai : document PDF/A-3b du serveur, une ligne de texte, puis `joindre(pdf)` (par défaut, joindreFacturX).
  async function facturX(joindrePdf = (pdf) => joindre.joindreFacturX(pdf, XML, DATE), pdfA = { date: DATE }) {
    const doc = gabarit.ouvrirDocumentPdf({ titre: 'Facture F2026-0001', identite: null, pdfA });
    doc.ligne('FACTURE F2026-0001', { taille: 18 });
    joindrePdf(doc.pdf);
    return doc.terminer();
  }
  const fichierJoint = (pdf, extra = {}) => pdf.file(Buffer.from(XML, 'utf8'), {
    name: 'factur-x.xml', type: 'text/xml', description: 'Factur-X', relationship: 'Alternative', creationDate: DATE, modifiedDate: DATE, ...extra,
  });
  const XMP_ERREURS_FX = [
    'XMP : fx:DocumentType différent de « INVOICE »', 'XMP : fx:DocumentFileName différent de « factur-x.xml »',
    'XMP : fx:Version différent de « 1.0 »', 'XMP : fx:ConformanceLevel différent de « EN 16931 »',
  ];
  // Variantes altérées, chacune d'un seul écart à la spécification, et les erreurs exactes que l'outil doit relever.
  const ALTERES = {
    'sans fichier joint': {
      joindre: (pdf) => pdf.appendXML(joindre.XMP_FACTURX),
      erreurs: ['un seul fichier joint attendu (0 déclaré(s), 0 flux)', 'fichier joint « null » au lieu de « factur-x.xml »', 'relation « null » au lieu de « Alternative »', 'catalogue sans tableau AF'],
      xml: null,
    },
    'fichier joint sous un autre nom (facture.xml)': {
      joindre: (pdf) => { fichierJoint(pdf, { name: 'facture.xml' }); pdf.appendXML(joindre.XMP_FACTURX); },
      erreurs: ['fichier joint « facture.xml » au lieu de « factur-x.xml »'],
      xml: XML,
    },
    'relation Data au lieu d’Alternative': {
      joindre: (pdf) => { fichierJoint(pdf, { relationship: 'Data' }); pdf.appendXML(joindre.XMP_FACTURX); },
      erreurs: ['relation « Data » au lieu de « Alternative »'],
      xml: XML,
    },
    'relation absente (Unspecified de PDFKit)': {
      joindre: (pdf) => { fichierJoint(pdf, { relationship: undefined }); pdf.appendXML(joindre.XMP_FACTURX); },
      erreurs: ['relation « Unspecified » au lieu de « Alternative »'],
      xml: XML,
    },
    'XMP sans les propriétés fx ni leur schéma d’extension': {
      joindre: (pdf) => fichierJoint(pdf),
      erreurs: [...XMP_ERREURS_FX, 'XMP : schéma d’extension Factur-X absent'],
      xml: XML,
    },
    'XMP au niveau BASIC au lieu d’EN 16931': {
      joindre: (pdf) => { fichierJoint(pdf); pdf.appendXML(joindre.XMP_FACTURX.replace('<fx:ConformanceLevel>EN 16931<', '<fx:ConformanceLevel>BASIC<')); },
      erreurs: ['XMP : fx:ConformanceLevel différent de « EN 16931 »'],
      xml: XML,
    },
    'deux fichiers joints (factur-x.xml et une annexe)': {
      joindre: (pdf) => { joindre.joindreFacturX(pdf, XML, DATE); pdf.file(Buffer.from('<annexe/>'), { name: 'annexe.xml', type: 'text/xml', relationship: 'Supplement', creationDate: DATE, modifiedDate: DATE }); },
      erreurs: ['un seul fichier joint attendu (2 déclaré(s), 2 flux)'],
      xml: XML,
    },
  };

  // Lectures écartées : un Factur-X dont le XML joint serait relu en latin-1 (caractères hors ASCII altérés) ou tronqué ; une
  // relation, un nom ou un XMP lus d'un autre objet que le fichier joint.
  test('lireFacturX sur le Factur-X du serveur : aucune erreur, factur-x.xml, relation Alternative, XML joint identique octet pour octet', async () => {
    const octets = await facturX();
    assert.deepEqual(lire.lireFacturX(octets), { xml: XML, nom: 'factur-x.xml', relation: 'Alternative', erreurs: [] });
  });

  // Chaque variante ne diffère du Factur-X conforme que par un écart ; l'outil relève exactement cet écart, et pas un autre.
  // Lectures écartées : un fichier joint quelconque accepté, le nom lu de /UF ou du XMP seulement, toute relation acceptée,
  // XMP Factur-X ou niveau non vérifiés, un second fichier joint ignoré.
  test('lireFacturX sur des Factur-X altérés : sans fichier joint, autre nom, autre relation, XMP sans fx, niveau BASIC, deux fichiers joints', async () => {
    for (const [cas, { joindre: joindrePdf, erreurs, xml }] of Object.entries(ALTERES)) {
      const lu = lire.lireFacturX(await facturX(joindrePdf));
      assert.deepEqual(lu.erreurs, erreurs, cas);
      assert.equal(lu.xml, xml, `${cas} : XML joint`);
    }
  });

  // PDF/A-3 seul admet un fichier joint quelconque : un PDF ordinaire ou un PDF/A-2b qui porterait factur-x.xml n'est pas un
  // Factur-X. Lectures écartées : pdfaid:part non vérifié ; XMP Factur-X tenu pour présent sans métadonnées PDF/A.
  test('lireFacturX : PDF ordinaire portant factur-x.xml (aucune métadonnée XMP) et PDF/A-2b (pdfaid:part 2) refusés', async () => {
    const ordinaire = lire.lireFacturX(await facturX(undefined, null));
    assert.deepEqual(ordinaire.erreurs, [...XMP_ERREURS_FX, 'XMP : pdfaid:part différent de 3', 'XMP : schéma d’extension Factur-X absent']);
    const a2 = new PDFDocument({ subset: 'PDF/A-2b', pdfVersion: '1.7', font: polices.cheminPolice('Helvetica'), info: { CreationDate: DATE, ModDate: DATE } });
    const morceaux = [];
    a2.on('data', (m) => morceaux.push(m));
    const fini = new Promise((resolve) => a2.on('end', resolve));
    a2.text('FACTURE F2026-0001');
    joindre.joindreFacturX(a2, XML, DATE);
    a2.end();
    await fini;
    const lu = lire.lireFacturX(Buffer.concat(morceaux));
    assert.deepEqual(lu.erreurs, ['XMP : pdfaid:part différent de 3']);
    assert.equal(lu.xml, XML);
  });

  // Les valeurs que l'outil attend sont celles que le serveur écrit (joindreFacturX.ts) : l'outil ne compile pas le serveur et
  // les recopie. Lecture écartée : une valeur du serveur changée sans l'outil, ou l'inverse.
  test('valeurs attendues par l’outil : celles du serveur (nom, relation, niveau ; XMP du serveur)', () => {
    assert.equal(lire.ATTENDU.nomFichier, joindre.NOM_FICHIER_FACTURX);
    assert.equal(lire.ATTENDU.relation, joindre.RELATION_FACTURX);
    assert.equal(lire.ATTENDU.xmp.ConformanceLevel, joindre.NIVEAU_FACTURX);
    for (const [cle, valeur] of Object.entries(lire.ATTENDU.xmp)) assert.ok(joindre.XMP_FACTURX.includes(`<fx:${cle}>${valeur}</fx:${cle}>`), `fx:${cle}`);
  });

  // verdictsVeraPdf lit la sortie `--format text` de veraPDF : chaque Factur-X doit passer en 3b, le témoin échouer. Sortie réelle
  // de veraPDF 1.30.4 relevée le 31-12-2026 sur un Factur-X d'essai et sur temoin-invalide.pdf. Lectures écartées : un fichier
  // sans verdict tenu pour conforme ; un verdict d'un autre profil (2b, 3a) compté pour 3b ; le témoin non vérifié, ou accepté
  // sans erreur ; un verdict attribué au fichier d'un autre nom (préfixe commun).
  test('verdictsVeraPdf : PASS de chaque Factur-X et FAIL du témoin requis ; FAIL, absence de verdict, autre profil et témoin accepté relevés', () => {
    // Forme exacte de la sortie réelle (chemins de l'essai remplacés).
    const reel = 'PASS /tmp/essai/F2026-0001.pdf 3b\nFAIL /srv/iris/server/scripts/efacture/temoin-invalide.pdf 3b\n';
    assert.deepEqual(outil.verdictsVeraPdf(reel, ['/tmp/essai/F2026-0001.pdf'], '/srv/iris/server/scripts/efacture/temoin-invalide.pdf'), []);
    const f = ['/data/F 1.pdf', '/data/F 10.pdf'];
    const t = '/outil/temoin-invalide.pdf';
    const sortie = (...lignes) => `${lignes.join('\n')}\n`;
    assert.deepEqual(outil.verdictsVeraPdf(sortie('PASS /data/F 1.pdf 3b', '  PASS /data/F 10.pdf 3b  ', `FAIL ${t} 3b`), f, t), [], 'blancs de bord admis, nom avec espace');
    assert.deepEqual(outil.verdictsVeraPdf(sortie('PASS /data/F 1.pdf 3b', 'FAIL /data/F 10.pdf 3b', `FAIL ${t} 3b`), f, t), ['/data/F 10.pdf : PDF/A-3b refusé par veraPDF']);
    assert.deepEqual(outil.verdictsVeraPdf(sortie('PASS /data/F 10.pdf 3b', `FAIL ${t} 3b`), f, t), ['/data/F 1.pdf : PDF/A-3b sans verdict par veraPDF'], 'préfixe commun');
    assert.deepEqual(outil.verdictsVeraPdf(sortie('PASS /data/F 1.pdf 2b', 'PASS /data/F 10.pdf 3a', `FAIL ${t} 3b`), f, t),
      ['/data/F 1.pdf : PDF/A-3b sans verdict par veraPDF', '/data/F 10.pdf : PDF/A-3b sans verdict par veraPDF'], 'autre profil');
    assert.deepEqual(outil.verdictsVeraPdf(sortie('PASS /data/F 1.pdf 3b', 'PASS /data/F 10.pdf 3b', `PASS ${t} 3b`), f, t), [`témoin ${t} : accepté par veraPDF`]);
    assert.deepEqual(outil.verdictsVeraPdf(sortie('PASS /data/F 1.pdf 3b', 'PASS /data/F 10.pdf 3b'), f, t), [`témoin ${t} : sans verdict par veraPDF`]);
    assert.deepEqual(outil.verdictsVeraPdf('', f, t), [...f.map((x) => `${x} : PDF/A-3b sans verdict par veraPDF`), `témoin ${t} : sans verdict par veraPDF`], 'veraPDF muet');
  });

  // Précisions, point 5 : « image officielle verapdf/cli figée par son empreinte ». Lectures écartées : image adressée par une
  // étiquette (« :latest », « :1.30.4 »), miroir d'une autre image ou à une autre empreinte.
  test('image de veraPDF figée par son empreinte (verapdf/cli), miroir de la même image à la même empreinte', () => {
    const empreinte = /^([a-z0-9./-]+)@sha256:([0-9a-f]{64})$/;
    const image = empreinte.exec(ref.VERAPDF_IMAGE);
    const miroir = empreinte.exec(ref.VERAPDF_IMAGE_MIROIR);
    assert.ok(image, `VERAPDF_IMAGE figée par empreinte : ${ref.VERAPDF_IMAGE}`);
    assert.ok(miroir, `VERAPDF_IMAGE_MIROIR figée par empreinte : ${ref.VERAPDF_IMAGE_MIROIR}`);
    assert.equal(image[1], 'verapdf/cli', 'image officielle du projet veraPDF');
    assert.equal(miroir[2], image[2], 'même empreinte');
    assert.equal(ref.VERAPDF_IMAGE_MIROIR, `mirror.gcr.io/${ref.VERAPDF_IMAGE}`, 'miroir de la même image');
  });

  // --- Outil lancé avec de faux binaires ---
  const FAUX_CURL = [
    '#!/bin/sh',
    'sortie=""; url=""',
    'while [ $# -gt 0 ]; do case "$1" in -o) sortie="$2"; shift 2;; --retry|--retry-delay) shift 2;; -*) shift;; *) url="$1"; shift;; esac; done',
    'printf "faux:%s" "$url" > "$sortie"',
    '',
  ].join('\n');
  // docker : `info` (absent si drapeau), `pull` (Docker Hub refusé si drapeau), `run` : le conteneur Java copie le dossier monté
  // sur /fichiers et rend 0 ; le conteneur veraPDF (image verapdf/cli@sha256:…) rend un verdict pour chaque fichier de /data et
  // pour /outil/temoin-invalide.pdf qui existe bien sur l'hôte monté (aucun verdict sinon).
  const FAUX_DOCKER = [
    '#!/bin/sh',
    'ici=$(dirname "$0")',
    'case "$1" in',
    '  info) if [ -e "$ici/docker-absent" ]; then exit 1; fi; exit 0;;',
    '  pull) echo "$@" >> "$ici/appels-docker"; if [ -e "$ici/hub-refuse" ]; then case "$3" in mirror.gcr.io/*) ;; *) exit 1;; esac; fi; exit 0;;',
    '  run) printf "%s\\n" "$*" >> "$ici/appels-docker"',
    '    data=""; hote=""',
    '    for a in "$@"; do case "$a" in *:/data:ro) data="${a%:/data:ro}";; *:/outil:ro) hote="${a%:/outil:ro}";; *:/fichiers:ro) rm -rf "$ici/fichiers-vus"; cp -r "${a%:/fichiers:ro}" "$ici/fichiers-vus";; esac; done',
    '    case "$*" in *verapdf/cli@sha256:*)',
    '      if [ -e "$ici/verapdf-muet" ]; then exit 0; fi',
    '      for a in "$@"; do case "$a" in',
    '        /data/*) if [ -f "$data/${a#/data/}" ]; then v=PASS; if [ -e "$ici/verapdf-refuse" ]; then v=FAIL; fi; echo "$v $a 3b"; fi;;',
    '        /outil/temoin-invalide.pdf) if [ -f "$hote/temoin-invalide.pdf" ]; then v=FAIL; if [ -e "$ici/temoin-accepte" ]; then v=PASS; fi; echo "$v $a 3b"; fi;;',
    '      esac; done; exit 1;;',
    '    esac',
    '    exit 0;;',
    'esac',
    'exit 0',
    '',
  ].join('\n');
  // java (--java-local) : copie le dossier passé par --fichiers et rend 0.
  const FAUX_JAVA = [
    '#!/bin/sh',
    'ici=$(dirname "$0")',
    'printf "%s\\n" "$*" >> "$ici/appels-java"',
    'while [ $# -gt 0 ]; do if [ "$1" = "--fichiers" ]; then rm -rf "$ici/fichiers-vus"; cp -r "$2" "$ici/fichiers-vus"; fi; shift; done',
    'exit 0',
    '',
  ].join('\n');
  // Lanceur veraPDF local (--verapdf) : un verdict par fichier .pdf existant, le témoin refusé.
  const FAUX_VERAPDF = [
    '#!/bin/sh',
    'ici=$(dirname "$0")',
    'printf "%s\\n" "$*" >> "$ici/appels-verapdf"',
    'if [ -e "$ici/verapdf-muet" ]; then exit 0; fi',
    'for a in "$@"; do case "$a" in *.pdf) if [ -f "$a" ]; then',
    '  case "$a" in */temoin-invalide.pdf) v=FAIL; if [ -e "$ici/temoin-accepte" ]; then v=PASS; fi;; *) v=PASS; if [ -e "$ici/verapdf-refuse" ]; then v=FAIL; fi;; esac',
    '  echo "$v $a 3b"; fi;; esac; done',
    'exit 1',
    '',
  ].join('\n');

  // Dossier temporaire : outil réel copié (validateur, lecteur, témoins), référentiels de test, faux binaires, et un dossier de
  // fichiers (`pdf` : nom → octets d'un Factur-X ; `xml` : noms de fichiers CII).
  function banc({ pdf = {}, xml = [], drapeaux = [] } = {}) {
    const racine = mkdtempSync(join(tmpdir(), 'iris-fe3b-efacture-'));
    const dossierOutil = join(racine, 'server', 'scripts', 'efacture');
    mkdirSync(dossierOutil, { recursive: true });
    for (const nom of ['valider-factures.mjs', 'lire-facturx.mjs', 'temoin-invalide.xml', 'temoin-invalide.pdf']) copyFileSync(join(OUTIL, nom), join(dossierOutil, nom));
    writeFileSync(join(dossierOutil, 'referentiels.mjs'), [
      "import { createHash } from 'node:crypto';",
      `import * as vrai from ${JSON.stringify(join(OUTIL, 'referentiels.mjs'))};`,
      'export const { IMAGE, IMAGE_MIROIR, VERAPDF_IMAGE, VERAPDF_IMAGE_MIROIR, CLASSPATH, XSD, BLOQUANTS, AVERTISSEMENTS } = vrai;',
      "export const FICHIERS = vrai.FICHIERS.map(({ fichier, url }) => ({ fichier, url, sha256: createHash('sha256').update(`faux:${url}`).digest('hex') }));",
      '',
    ].join('\n'));
    const bin = join(racine, 'bin');
    mkdirSync(bin);
    for (const [nom, contenu] of [['curl', FAUX_CURL], ['docker', FAUX_DOCKER], ['java', FAUX_JAVA], ['verapdf', FAUX_VERAPDF]]) {
      writeFileSync(join(bin, nom), contenu);
      chmodSync(join(bin, nom), 0o755);
    }
    for (const drapeau of drapeaux) writeFileSync(join(bin, drapeau), '');
    const fichiers = join(racine, 'fichiers');
    mkdirSync(fichiers);
    for (const [nom, octets] of Object.entries(pdf)) writeFileSync(join(fichiers, nom), octets);
    for (const nom of xml) writeFileSync(join(fichiers, nom), XML);
    const lancer = (...options) => spawnSync(process.execPath, [join(dossierOutil, 'valider-factures.mjs'), '--fichiers', fichiers, ...options], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    const appels = (nom) => (existsSync(join(bin, nom)) ? readFileSync(join(bin, nom), 'utf8').trim().split('\n').filter(Boolean) : []);
    const vus = () => (existsSync(join(bin, 'fichiers-vus')) ? readdirSync(join(bin, 'fichiers-vus')).sort() : null);
    const lu = (nom) => readFileSync(join(bin, 'fichiers-vus', nom), 'utf8');
    return { racine, outil: dossierOutil, bin, fichiers, lancer, appels, vus, lu, nettoyer: () => rmSync(racine, { recursive: true, force: true }) };
  }
  const veraPdfLance = (b) => b.appels('appels-docker').filter((l) => l.startsWith('run ') && l.includes('verapdf/cli@'));

  // Précisions, point 5. Lectures écartées : Factur-X ignoré par le travail de CI (seuls les .xml validés) ; XML joint validé
  // sans sa variante à note BAR ; veraPDF adressé par une étiquette, avec réseau, montage en écriture, sans le témoin ou sur un
  // autre profil que 3b ; veraPDF lancé sans Factur-X.
  test('dossier avec un Factur-X : XML joint validé avec sa variante à note BAR ; veraPDF dans son image figée, sans réseau, en lecture seule, profil 3b, avec le témoin', async () => {
    const b = banc({ pdf: { 'F2026-0001.pdf': await facturX() }, xml: ['F2026-0002.xml'] });
    try {
      const r = b.lancer();
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /2 fichier\(s\) de facture électronique dans .* \(dont 1 Factur-X\)/);
      assert.deepEqual(b.vus(), ['F2026-0001.factur-x.note-bar-b2b.xml', 'F2026-0001.factur-x.xml', 'F2026-0002.note-bar-b2b.xml', 'F2026-0002.xml'], 'XML joint extrait et sa variante, à côté des fichiers CII');
      assert.equal(b.lu('F2026-0001.factur-x.xml'), XML, 'XML joint extrait tel quel');
      assert.equal(b.lu('F2026-0001.factur-x.note-bar-b2b.xml'), outil.avecNoteBar(XML), 'variante à note BAR du XML joint');
      const tirages = b.appels('appels-docker').filter((l) => l.startsWith('pull ')).map((l) => l.split(' ')[2]);
      assert.deepEqual(tirages, [ref.IMAGE, ref.VERAPDF_IMAGE], 'images tirées par leur empreinte');
      const lances = veraPdfLance(b);
      assert.equal(lances.length, 1, 'un seul conteneur veraPDF');
      assert.deepEqual(lances[0].split(' '), ['run', '--rm', '--network', 'none', '-v', `${b.fichiers}:/data:ro`, '-v', `${b.outil}:/outil:ro`, ref.VERAPDF_IMAGE,
        '--flavour', '3b', '--format', 'text', '/data/F2026-0001.pdf', '/outil/temoin-invalide.pdf']);
      assert.match(r.stdout, /PDF\/A : 1 Factur-X conforme\(s\) PDF\/A-3b, témoin refusé\./);
    } finally { b.nettoyer(); }
  });

  test('dossier sans Factur-X : aucun conteneur veraPDF', () => {
    const b = banc({ xml: ['F2026-0002.xml'] });
    try {
      assert.equal(b.lancer().status, 0);
      assert.deepEqual(veraPdfLance(b), []);
      assert.ok(!b.appels('appels-docker').some((l) => l.includes('verapdf/cli@')), 'image veraPDF non tirée');
    } finally { b.nettoyer(); }
  });

  // Lectures écartées : verdicts de veraPDF ignorés (code de sortie seul, ou aucun contrôle) ; témoin accepté tenu pour une
  // réussite ; veraPDF muet tenu pour conforme.
  test('veraPDF refuse un Factur-X, accepte le témoin ou ne rend rien : échec (code 1), chaque fois dit', async () => {
    const octets = await facturX();
    for (const [drapeau, attendu] of [
      ['verapdf-refuse', 'erreur : /data/F2026-0001.pdf : PDF/A-3b refusé par veraPDF'],
      ['temoin-accepte', 'erreur : témoin /outil/temoin-invalide.pdf : accepté par veraPDF'],
      ['verapdf-muet', 'erreur : /data/F2026-0001.pdf : PDF/A-3b sans verdict par veraPDF'],
    ]) {
      const b = banc({ pdf: { 'F2026-0001.pdf': octets }, drapeaux: [drapeau] });
      try {
        const r = b.lancer();
        assert.equal(r.status, 1, `${drapeau} : ${r.stdout}`);
        assert.ok(r.stdout.includes(attendu), `${drapeau} : ${r.stdout}`);
        assert.match(r.stdout, /PDF\/A : \d+ erreur\(s\)\./, drapeau);
      } finally { b.nettoyer(); }
    }
  });

  test('Docker Hub refuse le tirage : veraPDF tiré du miroir à la même empreinte, jamais par une étiquette', async () => {
    const b = banc({ pdf: { 'F2026-0001.pdf': await facturX() }, drapeaux: ['hub-refuse'] });
    try {
      assert.equal(b.lancer().status, 0);
      const tirages = b.appels('appels-docker').filter((l) => l.startsWith('pull ')).map((l) => l.split(' ')[2]);
      assert.deepEqual(tirages, [ref.IMAGE, ref.IMAGE, ref.IMAGE_MIROIR, ref.VERAPDF_IMAGE, ref.VERAPDF_IMAGE, ref.VERAPDF_IMAGE_MIROIR]);
      const lance = veraPdfLance(b)[0].split(' ');
      assert.ok(lance.includes(ref.VERAPDF_IMAGE_MIROIR) && !lance.includes(ref.VERAPDF_IMAGE), 'veraPDF lancé depuis le miroir');
    } finally { b.nettoyer(); }
  });

  // Un Factur-X dont la structure s'écarte de la spécification fait échouer le travail, même si le XML joint et le PDF/A passent
  // leurs validateurs, et même sans Docker (l'erreur l'emporte sur la partie non jouée). Lecture écartée : écarts de structure
  // affichés sans effet sur le code de sortie.
  test('Factur-X de relation Data : erreur de structure dite, échec (code 1), avec ou sans Docker', async () => {
    const octets = await facturX(ALTERES['relation Data au lieu d’Alternative'].joindre);
    for (const drapeaux of [[], ['docker-absent']]) {
      const b = banc({ pdf: { 'F2026-0003.pdf': octets }, drapeaux });
      try {
        const r = b.lancer();
        assert.equal(r.status, 1, `${drapeaux} : ${r.stdout}`);
        assert.ok(r.stdout.includes('erreur : F2026-0003.pdf : relation « Data » au lieu de « Alternative »'), r.stdout);
      } finally { b.nettoyer(); }
    }
  });

  // Précisions, point 5 : « sans eux, la partie PDF/A est dite non jouée, jamais réussie ». Lectures écartées : Docker absent
  // tenu pour une réussite ; PDF/A annoncé conforme sans veraPDF.
  test('sans Docker ni option locale : validation non jouée (code 2), aucun conteneur, aucun PDF/A annoncé conforme', async () => {
    const b = banc({ pdf: { 'F2026-0001.pdf': await facturX() }, drapeaux: ['docker-absent'] });
    try {
      const r = b.lancer();
      assert.equal(r.status, 2, r.stdout);
      assert.match(r.stdout, /Validation NON JOUÉE/);
      assert.match(r.stdout, /PDF\/A NON JOUÉ : ni Docker ni --verapdf/);
      assert.ok(!/PDF\/A : .*conforme/.test(r.stdout), r.stdout);
      assert.deepEqual(b.appels('appels-docker'), []);
      assert.deepEqual(b.appels('appels-verapdf'), []);
    } finally { b.nettoyer(); }
  });

  // En local, `--java-local` et `--verapdf <lanceur>` : veraPDF de la machine sur chaque Factur-X (chemin réel) et sur le témoin
  // de l'outil, profil 3b ; ses verdicts sont lus comme ceux du conteneur. Lectures écartées : lanceur appelé sans le témoin ou
  // sur un autre profil ; verdict FAIL ignoré ; conteneur lancé malgré l'option.
  test('--java-local et --verapdf <lanceur> : veraPDF local sur le Factur-X et le témoin, verdicts lus (PASS : code 0 ; FAIL : code 1), sans Docker', async () => {
    const octets = await facturX();
    for (const [drapeaux, code] of [[['docker-absent'], 0], [['docker-absent', 'verapdf-refuse'], 1]]) {
      const b = banc({ pdf: { 'F2026-0001.pdf': octets }, drapeaux });
      try {
        const r = b.lancer('--java-local', '--verapdf', join(b.bin, 'verapdf'));
        assert.equal(r.status, code, `${drapeaux} : ${r.stdout}${r.stderr}`);
        assert.match(r.stdout, /PDF\/A joué avec le veraPDF local, hors de l'image figée\./);
        assert.deepEqual(b.appels('appels-verapdf'), [['--flavour', '3b', '--format', 'text', join(b.fichiers, 'F2026-0001.pdf'), join(b.outil, 'temoin-invalide.pdf')].join(' ')]);
        assert.deepEqual(b.vus(), ['F2026-0001.factur-x.note-bar-b2b.xml', 'F2026-0001.factur-x.xml'], 'XML joint validé par le Java local');
        assert.equal(b.appels('appels-java').length, 1);
        assert.deepEqual(b.appels('appels-docker'), [], 'aucun conteneur');
        if (code) assert.ok(r.stdout.includes(`erreur : ${join(b.fichiers, 'F2026-0001.pdf')} : PDF/A-3b refusé par veraPDF`), r.stdout);
        else assert.match(r.stdout, /PDF\/A : 1 Factur-X conforme\(s\) PDF\/A-3b, témoin refusé\./);
      } finally { b.nettoyer(); }
    }
  });

  // Sans Docker ni `--java-local`, `--verapdf <lanceur>` joue quand même veraPDF (en-tête de valider-factures.mjs : « Sans
  // Docker, `--verapdf <lanceur>` joue veraPDF installé sur la machine » ; point C du rapport des tests, corrigé par Claude Code
  // le 31-12-2026) : le XML est dit non joué (2), et un refus de veraPDF l'emporte (1). Lectures écartées : veraPDF sauté dès
  // que le XML n'est pas joué (un refus caché derrière « non jouée ») ; « non jouée » tenue pour une réussite (0).
  test('--verapdf sans Docker ni --java-local : XML non joué, veraPDF local joué ; sortie 2 si le Factur-X passe, 1 s’il est refusé ou si le témoin passe', async () => {
    const octets = await facturX();
    for (const [drapeaux, code, attendu] of [
      [['docker-absent'], 2, /PDF\/A : 1 Factur-X conforme\(s\) PDF\/A-3b, témoin refusé\./],
      [['docker-absent', 'verapdf-refuse'], 1, /erreur : .*F2026-0001\.pdf : PDF\/A-3b refusé par veraPDF/],
      [['docker-absent', 'temoin-accepte'], 1, /erreur : témoin .*temoin-invalide\.pdf : accepté par veraPDF/],
    ]) {
      const b = banc({ pdf: { 'F2026-0001.pdf': octets }, drapeaux });
      try {
        const r = b.lancer('--verapdf', join(b.bin, 'verapdf'));
        assert.equal(r.status, code, `${drapeaux} : ${r.stdout}${r.stderr}`);
        assert.match(r.stdout, /Validation NON JOUÉE/, drapeaux.join());
        assert.match(r.stdout, /PDF\/A joué avec le veraPDF local, hors de l'image figée\./, drapeaux.join());
        assert.match(r.stdout, attendu, drapeaux.join());
        assert.deepEqual(b.appels('appels-verapdf'), [['--flavour', '3b', '--format', 'text', join(b.fichiers, 'F2026-0001.pdf'), join(b.outil, 'temoin-invalide.pdf')].join(' ')]);
        assert.deepEqual(b.appels('appels-java'), [], 'aucun Java');
        assert.deepEqual(b.appels('appels-docker'), [], 'aucun conteneur');
      } finally { b.nettoyer(); }
    }
  });

  // `--java-local` seul : le XML est validé par le Java local, la partie PDF/A par le conteneur veraPDF si Docker répond, et
  // dite non jouée sinon (code 2). Lecture écartée : `--java-local` tenu pour une validation complète.
  test('--java-local sans --verapdf : veraPDF dans son conteneur si Docker répond, sinon PDF/A non joué (code 2)', async () => {
    const octets = await facturX();
    const avecDocker = banc({ pdf: { 'F2026-0001.pdf': octets } });
    try {
      assert.equal(avecDocker.lancer('--java-local').status, 0);
      assert.equal(veraPdfLance(avecDocker).length, 1, 'conteneur veraPDF');
      assert.ok(!avecDocker.appels('appels-docker').some((l) => l.includes(ref.IMAGE)), 'pas de conteneur Java');
    } finally { avecDocker.nettoyer(); }
    const sansDocker = banc({ pdf: { 'F2026-0001.pdf': octets }, drapeaux: ['docker-absent'] });
    try {
      const r = sansDocker.lancer('--java-local');
      assert.equal(r.status, 2, r.stdout);
      assert.match(r.stdout, /PDF\/A NON JOUÉ : ni Docker ni --verapdf/);
      assert.deepEqual(sansDocker.appels('appels-docker'), []);
    } finally { sansDocker.nettoyer(); }
  });
});

// Lot FE-3c-1 : service de validation `efacture-validateur` dans l'outil de la validation officielle. Cadrage : précisions de
// FE-3c, version 1 (c. 8257231683 de #1146), points 1 à 5 (classe commune, interface, image non root en lecture seule, compose
// sans port publié, CI qui exige du service le verdict de l'outil), et version 2 (c. 8257512119), point 9 (C4 : le fichier et
// sa variante à note BAR, comparés sur le même ensemble), N5 (réseau interne `efacture-net`) et T1 (second témoin, #1148 T2 :
// un témoin invalide au seul schéma XSD, et un échec exigé quand un témoin passe).
//
// Joué sans base, sans réseau, sans Java ni Docker : l'outil réel est copié dans un dossier temporaire avec ses deux témoins et
// son Dockerfile, des référentiels de test, et de faux `curl`, `docker` et `java` en tête du PATH. Le faux `docker run -d` et
// le faux `java … --service <port>` démarrent un faux service HTTP sur le port publié ; la ligne de commande et le faux service
// jugent par des marques écrites dans les fichiers (MARQUE_INVALIDE : fichier refusé ; MARQUE_BAR : variante à note BAR
// refusée), et refusent les deux témoins réels (BR-CO-15 pour le premier, erreur « XSD » pour le second). Des drapeaux font
// dévier le faux service (accepte tout, contredit, ignore la variante, refuse le témoin XSD par une autre règle, rend 500,
// reste en démarrage, ne démarre pas). Lectures écartées, chacune par un test : un témoin seul passé au validateur ; un
// service qui ne voit que les variantes, ou que les fichiers sans leur variante ; un écart du service toléré (code 0) ; un
// témoin XSD admis s'il est refusé par une autre règle ; un service sans réponse tenu pour d'accord ; une image validée sans
// les restrictions du service de docker-compose.yml, ou publiée hors de la boucle locale ; un fichier d'arguments Java dont une
// ligne porterait une espace (Java la couperait) ; une image construite sans repli sur le miroir, ou tenue pour construite
// après trois échecs.
describe('Lot FE-3c-1 : outil du service de validation (deux témoins, service.args, image, compose, comparaison avec un faux service)', () => {
  let ref; let outil;
  before(async () => {
    ref = await import('../scripts/efacture/referentiels.mjs');
    outil = await import('../scripts/efacture/valider-factures.mjs');
  });
  const OUTIL = join(SERVEUR, 'scripts', 'efacture');
  const RACINE_DEPOT = join(SERVEUR, '..');
  const IMAGE_SERVICE = 'iris-efacture-validateur:test';
  // Écrits en dur : un schematron bloquant retiré, renommé ou réordonné change ce que le service annonce et ce qu'il juge.
  // Schéma XSD en tête depuis le lot FE-3c-2 (P-1152-3 : « ce champ nomme aussi le schéma XSD »), puis les schematrons bloquants.
  const REFERENTIELS_ATTENDUS = 'XSD-Factur-X-1.09.2,EN16931-1.3.17,EN16931-1.3.16,Factur-X-1.09.2,BR-FR-1.4.0.04';
  const MARQUE_INVALIDE = 'TEST-INVALIDE-POUR-LE-FAUX-VALIDATEUR';
  const MARQUE_BAR = 'TEST-REFUSE-SOUS-NOTE-BAR';
  const cii = (id, marque = '') => `<?xml version="1.0" encoding="UTF-8"?>\n<rsm:CrossIndustryInvoice><rsm:ExchangedDocument><ram:ID>${id}</ram:ID>${marque ? `<ram:Note>${marque}</ram:Note>` : ''}</rsm:ExchangedDocument></rsm:CrossIndustryInvoice>\n`;
  const VALIDES = { 'F2026-0001.xml': cii('F2026-0001'), 'A2026-0001.xml': cii('A2026-0001') };
  const sha = (octets) => createHash('sha256').update(octets).digest('hex');

  // Modules des faux binaires, écrits dans le dossier bin du banc (aucune interpolation : chaînes brutes).
  const FAUX_COMMUN = String.raw`import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ICI = dirname(fileURLToPath(import.meta.url));
const { MARQUE_INVALIDE, MARQUE_BAR } = JSON.parse(readFileSync(join(ICI, 'marques.json'), 'utf8'));
const FIN = '</rsm:ExchangedDocument>';
const NOTE = '<ram:IncludedNote><ram:Content>B2B</ram:Content><ram:SubjectCode>BAR</ram:SubjectCode></ram:IncludedNote>';
export const drapeau = (nom) => existsSync(join(ICI, nom));
export const noter = (fichier, valeur) => appendFileSync(join(ICI, fichier), JSON.stringify(valeur) + '\n');

// Verdict de la ligne de commande sur un fichier du dossier de travail (original, ou variante qui porte la note BAR).
const valide = (xml) => !xml.includes(MARQUE_INVALIDE) && !(xml.includes(MARQUE_BAR) && xml.includes(NOTE));

// Faux ValiderFactures.java en ligne de commande : « VALIDE   nom » ou « INVALIDE nom » par fichier, code 1 si un fichier est refusé.
export function validerDossier(dossier) {
  let enErreur = 0;
  for (const nom of readdirSync(dossier).filter((n) => n.endsWith('.xml')).sort()) {
    const ok = valide(readFileSync(join(dossier, nom), 'utf8'));
    if (!ok) enErreur += 1;
    console.log((ok ? 'VALIDE   ' : 'INVALIDE ') + nom);
  }
  return enErreur ? 1 : 0;
}

// Faux POST /valider : le fichier, puis sa variante à note BAR s'il est valide ; les deux témoins réels refusés.
function juger(xml) {
  const erreur = (regle, variante) => ({ regle, source: regle === 'XSD' ? '' : 'TEST', message: 'règle ' + regle, variante });
  let erreurs = [];
  if (xml.includes('ElementInconnuDuSchema')) erreurs.push(erreur(drapeau('service-xsd-par-schematron') ? 'BR-TEST' : 'XSD', 'fichier'));
  if (xml.includes('<ram:GrandTotalAmount>1332.61</ram:GrandTotalAmount>')) erreurs.push(erreur('BR-CO-15', 'fichier'));
  if (!valide(xml)) erreurs.push(erreur('BR-TEST', 'fichier'));
  if (!erreurs.length && xml.includes(FIN) && !drapeau('service-sans-variante') && !valide(xml.replace(FIN, NOTE + FIN))) erreurs.push(erreur('BR-FR-11_BT-47', 'note-bar-b2b'));
  if (drapeau('service-accepte-tout')) erreurs = [];
  const temoin = xml.includes('ElementInconnuDuSchema') || xml.includes('<ram:GrandTotalAmount>1332.61</ram:GrandTotalAmount>');
  if (drapeau('service-contredit') && !temoin) erreurs = erreurs.length ? [] : [erreur('BR-TEST', 'fichier')];
  return { valide: erreurs.length === 0, erreurs, avertissements: [], referentiels: 'TEST' };
}

export function servir(port) {
  noter('services', process.pid);
  const serveur = createServer((requete, reponse) => {
    const morceaux = [];
    requete.on('data', (m) => morceaux.push(m));
    requete.on('end', () => {
      const corps = Buffer.concat(morceaux);
      const json = (statut, objet) => { reponse.writeHead(statut, { 'Content-Type': 'application/json' }); reponse.end(JSON.stringify(objet)); };
      if (requete.url === '/sante') {
        noter('sante', requete.method);
        return drapeau('service-muet') ? json(503, { etat: 'demarrage' }) : json(200, { etat: 'pret', referentiels: 'TEST' });
      }
      if (requete.url === '/valider' && requete.method === 'POST') {
        noter('requetes', { sha256: createHash('sha256').update(corps).digest('hex'), type: requete.headers['content-type'] ?? null });
        return drapeau('service-en-erreur') ? json(500, { erreur: 'validation impossible' }) : json(200, juger(corps.toString('utf8')));
      }
      return json(404, { erreur: 'inconnu' });
    });
  });
  serveur.listen(Number(port), '127.0.0.1');
  setTimeout(() => process.exit(0), 60000); // filet : jamais plus d'une minute
}
`;
  // docker : info, pull, build (Docker Hub refusé ou construction impossible selon les drapeaux), run --rm (validation en ligne
  // de commande du dossier monté sur /fichiers), run -d (faux service sur le port publié, identifiant « conteneur-<pid> »),
  // logs, rm -f (arrêt du faux service).
  const FAUX_DOCKER = String.raw`import { spawn } from 'node:child_process';
import { join } from 'node:path';
const { ICI, drapeau, noter, validerDossier } = await import('./faux-commun.mjs');

const args = process.argv.slice(2);
noter('appels-docker', args);
if (args[0] === 'info') process.exit(drapeau('docker-absent') ? 1 : 0);
if (args[0] === 'build') process.exit(drapeau('construction-impossible') || (drapeau('hub-refuse') && !args.some((a) => a.startsWith('IMAGE_NODE=mirror.gcr.io/'))) ? 1 : 0);
if (args[0] === 'run' && args[1] === '-d') {
  if (drapeau('service-ne-demarre-pas')) process.exit(125);
  const port = args[args.indexOf('-p') + 1].split(':')[1];
  const service = spawn(process.execPath, [join(ICI, 'faux-service.mjs'), port], { detached: true, stdio: 'ignore' });
  service.unref();
  console.log('conteneur-' + service.pid);
  process.exit(0);
}
if (args[0] === 'run') {
  const montage = args.find((a) => a.endsWith(':/fichiers:ro'));
  process.exit(validerDossier(montage.slice(0, -':/fichiers:ro'.length)));
}
if (args[0] === 'logs') { console.log('journal du faux service'); process.exit(0); }
if (args[0] === 'rm') {
  try { process.kill(Number(args[args.length - 1].replace('conteneur-', '')), 'SIGTERM'); } catch { /* déjà arrêté */ }
}
process.exit(0);
`;
  const FAUX_SERVICE = String.raw`const { servir } = await import('./faux-commun.mjs');
servir(process.argv[2]);
`;
  // java : --service <port> sert le faux service (au premier plan : l'outil l'arrête par kill) ; sinon, validation du dossier
  // passé par --fichiers.
  const FAUX_JAVA = String.raw`const { noter, servir, validerDossier } = await import('./faux-commun.mjs');
const args = process.argv.slice(2);
noter('appels-java', args);
if (args.includes('--service')) servir(args[args.indexOf('--service') + 1]);
else process.exit(validerDossier(args[args.indexOf('--fichiers') + 1]));
`;
  const FAUX_CURL = [
    '#!/bin/sh',
    'ici=$(dirname "$0")',
    'echo "$@" >> "$ici/appels-curl"',
    'sortie=""; url=""',
    'while [ $# -gt 0 ]; do case "$1" in -o) sortie="$2"; shift 2;; --retry|--retry-delay) shift 2;; -*) shift;; *) url="$1"; shift;; esac; done',
    'if [ -e "$ici/altere" ]; then printf "altere" > "$sortie"; else printf "faux:%s" "$url" > "$sortie"; fi',
    '',
  ].join('\n');
  // Préchargé (--import) pour le seul cas du service muet : l'attente de 500 ms entre deux essais sur /sante est ramenée à
  // 2 ms, pour ne pas attendre les 120 s de l'outil (240 essais) ; le nombre d'essais et le reste de l'outil sont inchangés.
  const ACCELERER = String.raw`const attendre = globalThis.setTimeout;
globalThis.setTimeout = (fonction, delai, ...args) => attendre(fonction, delai === 500 ? 2 : delai, ...args);
`;

  function banc({ xml = {}, drapeaux = [] } = {}) {
    const racine = mkdtempSync(join(tmpdir(), 'iris-fe3c1-efacture-'));
    const dossierOutil = join(racine, 'server', 'scripts', 'efacture');
    mkdirSync(dossierOutil, { recursive: true });
    for (const nom of ['valider-factures.mjs', 'lire-facturx.mjs', 'temoin-invalide.xml', 'temoin-invalide-xsd.xml', 'Dockerfile.validateur']) copyFileSync(join(OUTIL, nom), join(dossierOutil, nom));
    writeFileSync(join(dossierOutil, 'referentiels.mjs'), [
      "import { createHash } from 'node:crypto';",
      `import * as vrai from ${JSON.stringify(join(OUTIL, 'referentiels.mjs'))};`,
      'export const { IMAGE, IMAGE_MIROIR, VERAPDF_IMAGE, VERAPDF_IMAGE_MIROIR, CLASSPATH, XSD, BLOQUANTS, AVERTISSEMENTS } = vrai;',
      "export const FICHIERS = vrai.FICHIERS.map(({ fichier, url }) => ({ fichier, url, sha256: createHash('sha256').update(`faux:${url}`).digest('hex') }));",
      '',
    ].join('\n'));
    const bin = join(racine, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'marques.json'), JSON.stringify({ MARQUE_INVALIDE, MARQUE_BAR }));
    for (const [nom, contenu] of [['faux-commun.mjs', FAUX_COMMUN], ['faux-docker.mjs', FAUX_DOCKER], ['faux-service.mjs', FAUX_SERVICE], ['faux-java.mjs', FAUX_JAVA]]) writeFileSync(join(bin, nom), contenu);
    for (const [nom, module] of [['docker', 'faux-docker.mjs'], ['java', 'faux-java.mjs']]) {
      writeFileSync(join(bin, nom), `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} "$(dirname "$0")/${module}" "$@"\n`);
      chmodSync(join(bin, nom), 0o755);
    }
    writeFileSync(join(bin, 'curl'), FAUX_CURL);
    chmodSync(join(bin, 'curl'), 0o755);
    for (const drapeau of drapeaux) writeFileSync(join(bin, drapeau), '');
    const fichiers = join(racine, 'fichiers');
    mkdirSync(fichiers);
    for (const [nom, contenu] of Object.entries(xml)) writeFileSync(join(fichiers, nom), contenu);
    writeFileSync(join(racine, 'accelerer.mjs'), ACCELERER);
    // Dossier temporaire de l'outil (dossier de travail iris-efacture-*) dans le banc, supprimé avec lui.
    const temporaire = join(racine, 'tmp');
    mkdirSync(temporaire);
    const lancer = (options = [], { accelerer = false } = {}) => spawnSync(process.execPath, [
      ...(accelerer ? ['--import', pathToFileURL(join(racine, 'accelerer.mjs')).href] : []),
      join(dossierOutil, 'valider-factures.mjs'), '--fichiers', fichiers, ...options,
    ], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: temporaire }, timeout: 100000 });
    const json = (nom) => (existsSync(join(bin, nom)) ? readFileSync(join(bin, nom), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
    const brut = (nom) => (existsSync(join(bin, nom)) ? readFileSync(join(bin, nom), 'utf8').split('\n').filter(Boolean) : []);
    const docker = (sousCommande) => json('appels-docker').filter((a) => a[0] === sousCommande);
    // Filet : un faux service resté en vie (test interrompu) est arrêté, s'il s'agit bien de lui (Linux : /proc).
    const nettoyer = () => {
      for (const pid of json('services')) {
        try {
          if (readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(bin)) process.kill(pid, 'SIGKILL');
        } catch { /* arrêté, ou /proc absent */ }
      }
      rmSync(racine, { recursive: true, force: true });
    };
    return { racine, outil: dossierOutil, bin, fichiers, cache: join(racine, 'server', '.cache-efacture'), lancer, json, brut, docker, nettoyer };
  }

  // Port du faux service fermé après l'outil (un processus zombie ne garde aucune socket : la fermeture du port prouve l'arrêt).
  const portFerme = (port) => new Promise((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.on('connect', () => { socket.destroy(); resolve(false); });
    socket.on('error', () => resolve(true));
  });
  async function attendrePortFerme(port) {
    for (let essai = 0; essai < 60; essai += 1) {
      if (await portFerme(port)) return true;
      await new Promise((r) => setTimeout(r, 50));
    }
    return false;
  }

  // --- docker-compose.yml, lu en texte (sans analyseur YAML), et Dockerfile.validateur ---
  // Clés d'un bloc YAML à `retrait` espaces : nom → { valeur, lignes du bloc } ; commentaires et lignes vides ignorés.
  function blocs(lignes, retrait) {
    const resultat = new Map();
    let courant = null;
    for (const ligne of lignes) {
      if (/^\s*(#|$)/.test(ligne)) continue;
      const cle = new RegExp(`^ {${retrait}}([A-Za-z0-9_.-]+):\\s*(.*)$`).exec(ligne);
      if (cle) {
        courant = cle[1];
        resultat.set(courant, { valeur: cle[2].trim(), lignes: [] });
      } else if (courant && new RegExp(`^ {${retrait + 1},}\\S`).test(ligne)) {
        resultat.get(courant).lignes.push(ligne);
      } else {
        courant = null;
      }
    }
    return resultat;
  }
  const elements = (bloc) => (bloc ? bloc.lignes.map((l) => /^\s*- (.*)$/.exec(l)?.[1].trim()).filter((v) => v !== undefined) : []);
  function compose() {
    const racine = blocs(readFileSync(join(RACINE_DEPOT, 'docker-compose.yml'), 'utf8').split('\n'), 0);
    const services = new Map([...blocs(racine.get('services').lignes, 2)].map(([nom, b]) => [nom, blocs(b.lignes, 4)]));
    const reseaux = new Map([...blocs(racine.get('networks').lignes, 2)].map(([nom, b]) => [nom, blocs(b.lignes, 4)]));
    return { services, reseaux };
  }
  function dockerfile() {
    const texte = readFileSync(join(OUTIL, 'Dockerfile.validateur'), 'utf8');
    const lignes = texte.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    assert.ok(!lignes.some((l) => l.endsWith('\\')), 'Dockerfile sans ligne continuée (lecture ligne à ligne)');
    const instructions = lignes.map((l) => {
      const m = /^(\S+)\s+(.*)$/.exec(l);
      return [m[1].toUpperCase(), m[2].trim()];
    });
    const premierFrom = instructions.findIndex(([mot]) => mot === 'FROM');
    const etapes = [];
    for (const instruction of instructions.slice(premierFrom)) {
      if (instruction[0] === 'FROM') etapes.push([]);
      etapes[etapes.length - 1].push(instruction);
    }
    return { arguments: instructions.slice(0, premierFrom), etapes };
  }

  test('options du validateur : chaque témoin passé par son --temoin-invalide, dans l’ordre (un seul témoin reste admis)', () => {
    const deux = outil.optionsValidateur('/r', '/f', ['/t/temoin-invalide.xml', '/t/temoin-invalide-xsd.xml']);
    assert.deepEqual(deux.slice(-6), ['--fichiers', '/f', '--temoin-invalide', '/t/temoin-invalide.xml', '--temoin-invalide', '/t/temoin-invalide-xsd.xml']);
    const un = outil.optionsValidateur('/r', '/f', '/t/temoin-invalide.xml');
    assert.deepEqual(un.slice(-4), ['--fichiers', '/f', '--temoin-invalide', '/t/temoin-invalide.xml']);
    assert.deepEqual(deux.slice(0, -6), un.slice(0, -4), 'mêmes règles avec un ou deux témoins');
  });

  // #1148, T2 : les deux témoins sont joués, dans l'image comme avec le Java local ; sans --service, la comparaison est dite non
  // faite, sans effet sur le code de sortie. Lecture écartée : le second témoin oublié par l'un des deux chemins.
  test('validation en ligne de commande : les deux témoins de l’outil passés au validateur, dans le conteneur comme avec --java-local ; sans --service, comparaison dite non faite', () => {
    const b = banc({ xml: VALIDES });
    try {
      const r = b.lancer();
      assert.equal(r.status, 0, r.stdout + r.stderr);
      const [run] = b.docker('run');
      assert.deepEqual(run.slice(-6), ['--fichiers', '/fichiers', '--temoin-invalide', '/outil/temoin-invalide.xml', '--temoin-invalide', '/outil/temoin-invalide-xsd.xml']);
      assert.ok(run.includes(`${b.outil}:/outil:ro`), 'les témoins de l’outil montés sur /outil');
      assert.ok(existsSync(join(OUTIL, 'temoin-invalide-xsd.xml')), 'second témoin livré avec l’outil');
      assert.match(r.stdout, /Service de validation : non comparé \(option --service absente ; le travail de CI le compare\)\./);
      assert.deepEqual(b.docker('build'), []);
      assert.ok(!b.docker('run').some((a) => a[1] === '-d'), 'aucun service démarré');
    } finally { b.nettoyer(); }
    const local = banc({ xml: VALIDES, drapeaux: ['docker-absent'] });
    try {
      const r = local.lancer(['--java-local']);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      const appels = local.json('appels-java');
      assert.equal(appels.length, 1, 'une seule validation, aucun service');
      assert.deepEqual(appels[0].slice(-4), ['--temoin-invalide', join(local.outil, 'temoin-invalide.xml'), '--temoin-invalide', join(local.outil, 'temoin-invalide-xsd.xml')]);
    } finally { local.nettoyer(); }
  });

  // Arguments du service : mêmes règles que la ligne de commande, port et référentiels annoncés. Écrits en dur.
  test('argumentsService : classpath, source, schéma, quatre schematrons bloquants, avertissements BR-FR, --service et --referentiels sans espace', () => {
    assert.equal(outil.REFERENTIELS_SERVICE, REFERENTIELS_ATTENDUS);
    // Lot FE-3c-2 (P-1152-3) : le schéma XSD, nommé d'après la version du dossier de referentiels.mjs (un schéma changé sans
    // changer son nom annoncé ferait passer une image non reconstruite), puis les schematrons bloquants.
    const versionXsd = /^facturx-([0-9.]+)-xsd\//.exec(ref.XSD)?.[1];
    assert.ok(versionXsd, `version du schéma lue dans ${ref.XSD}`);
    assert.equal(outil.REFERENTIELS_SERVICE, [`XSD-Factur-X-${versionXsd}`, ...Object.keys(ref.BLOQUANTS)].join(','));
    assert.equal(outil.PORT_SERVICE, 8080);
    assert.equal(outil.RACINE_IMAGE, '/referentiels');
    assert.deepEqual(outil.argumentsService('/referentiels', 8080, '/service/ValiderFactures.java'), [
      '-Dstdout.encoding=UTF-8',
      '-cp', '/referentiels/outils/Saxon-HE-13.1.jar:/referentiels/outils/xmlresolver-6.1.0.jar',
      '/service/ValiderFactures.java',
      '--xsd', '/referentiels/facturx-1.09.2-xsd/Factur-X_EN16931.xsd',
      '--bloquant', 'EN16931-1.3.17=/referentiels/en16931-1.3.17/EN16931-CII-validation.xslt',
      '--bloquant', 'EN16931-1.3.16=/referentiels/en16931-1.3.16/EN16931-CII-validation.xslt',
      '--bloquant', 'Factur-X-1.09.2=/referentiels/facturx-1.09.2-xslt/FACTUR-X_EN16931.xslt',
      '--bloquant', 'BR-FR-1.4.0.04=/referentiels/br-fr-1.4.0.04/BR-FR-Flux2-Schematron-CII.xslt',
      '--avertissement', 'BR-FR-1.4.0.04-avertissements=/referentiels/br-fr-1.4.0.04/BR-FR-Flux2-Schematron-CII_WARNING.xslt',
      '--service', '8080',
      '--referentiels', REFERENTIELS_ATTENDUS,
    ]);
    // Par défaut : port 8080 et la source de l'outil.
    const defaut = outil.argumentsService('/r');
    assert.equal(defaut[3], join(OUTIL, 'ValiderFactures.java'));
    assert.deepEqual(defaut.slice(-4, -2), ['--service', '8080']);
  });

  // Étape de construction de l'image : référentiels vérifiés, puis service.args, un argument par ligne. Un fichier d'arguments
  // Java (@fichier) coupe aux espaces : une ligne qui en porterait une deviendrait deux arguments. Lectures écartées : chemins
  // de la machine de construction au lieu de /referentiels, source ailleurs que /service, fichier écrit malgré un référentiel
  // altéré (l'image se construirait sans ses règles vérifiées).
  test('--referentiels-seulement : référentiels vérifiés, service.args écrit un argument par ligne, chemins absolus sous /referentiels/, aucune espace ; arrêt sans fichier si un référentiel est altéré', () => {
    const b = banc();
    try {
      const r = b.lancer(['--referentiels-seulement']);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      const texte = readFileSync(join(b.cache, 'service.args'), 'utf8');
      assert.ok(texte.endsWith('\n') && !texte.endsWith('\n\n'), 'fichier terminé par une seule fin de ligne');
      const lignes = texte.slice(0, -1).split('\n');
      assert.deepEqual(lignes, outil.argumentsService('/referentiels', 8080, '/service/ValiderFactures.java'));
      for (const ligne of lignes) assert.match(ligne, /^\S+$/, `ligne sans espace ni vide : ${JSON.stringify(ligne)}`);
      assert.equal(lignes[3], '/service/ValiderFactures.java');
      assert.deepEqual(lignes.slice(-4), ['--service', '8080', '--referentiels', REFERENTIELS_ATTENDUS]);
      // Chaque fichier nommé (classpath, schéma, schematrons) est un référentiel figé, sous /referentiels/ dans l'image.
      const figes = new Set(ref.FICHIERS.map((f) => posix.join('/referentiels', f.fichier)));
      const nommes = [...lignes[2].split(':'), ...lignes.filter((l, i) => ['--xsd', '--bloquant', '--avertissement'].includes(lignes[i - 1])).map((l) => l.slice(l.indexOf('=') + 1))];
      assert.equal(nommes.length, 2 + 1 + 4 + 1);
      for (const chemin of nommes) assert.ok(figes.has(chemin), `${chemin} : référentiel figé sous /referentiels/`);
      assert.equal(b.brut('appels-curl').length, ref.FICHIERS.length, 'chaque référentiel téléchargé');
      for (const { fichier, url } of ref.FICHIERS) assert.equal(readFileSync(join(b.cache, fichier), 'utf8'), `faux:${url}`, `${fichier} vérifié`);
      assert.deepEqual(b.json('appels-docker'), [], 'ni Docker');
      assert.deepEqual(b.json('appels-java'), [], 'ni Java');
    } finally { b.nettoyer(); }
    const altere = banc({ drapeaux: ['altere'] });
    try {
      const r = altere.lancer(['--referentiels-seulement']);
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stderr, /Empreinte inattendue/);
      assert.equal(existsSync(join(altere.cache, 'service.args')), false, 'aucun service.args');
    } finally { altere.nettoyer(); }
  });

  // Le Dockerfile copie la source et les référentiels là où service.args les nomme, et l'ENTRYPOINT lit ce fichier. Image Java
  // de la validation en ligne de commande (IMAGE de referentiels.mjs), utilisateur non root, aucun outil ajouté à l'image finale.
  test('Dockerfile.validateur : image Java de referentiels.mjs, référentiels et source copiés là où service.args les nomme, utilisateur non root, ENTRYPOINT java @/referentiels/service.args', () => {
    const { arguments: args, etapes } = dockerfile();
    const valeurs = new Map(args.filter(([mot]) => mot === 'ARG').map(([, v]) => [v.slice(0, v.indexOf('=')), v.slice(v.indexOf('=') + 1)]));
    assert.equal(valeurs.get('IMAGE_JAVA'), ref.IMAGE, 'IMAGE_JAVA par défaut : l’image figée de la ligne de commande');
    assert.equal(outil.IMAGE_NODE_MIROIR, `mirror.gcr.io/library/${valeurs.get('IMAGE_NODE')}`, 'miroir de l’image Node par défaut');
    assert.equal(etapes.length, 2, 'deux étapes : référentiels, puis service');
    const [construction, service] = etapes;
    const nomEtape = /^\$\{IMAGE_NODE\} AS (\S+)$/i.exec(construction[0][1]);
    assert.ok(nomEtape, `première étape depuis IMAGE_NODE : ${construction[0][1]}`);
    const dossier = construction.find(([mot]) => mot === 'WORKDIR')?.[1];
    assert.ok(dossier?.startsWith('/'), 'dossier de construction absolu');
    assert.ok(construction.some(([mot, v]) => mot === 'COPY' && v === 'scripts/efacture/ ./scripts/efacture/'), 'outil copié sous <dossier>/scripts/efacture (son cache est alors <dossier>/.cache-efacture)');
    assert.ok(construction.some(([mot, v]) => mot === 'RUN' && v === 'node scripts/efacture/valider-factures.mjs --referentiels-seulement'), 'référentiels vérifiés et service.args écrit à la construction');
    assert.deepEqual(service[0], ['FROM', '${IMAGE_JAVA}']);
    assert.deepEqual(service.filter(([mot]) => mot === 'RUN'), [], 'image finale : aucune commande, aucun outil de téléchargement ajouté');
    const copies = service.filter(([mot]) => mot === 'COPY').map(([, v]) => v.split(/\s+/));
    assert.deepEqual(copies, [
      [`--from=${nomEtape[1]}`, `${posix.join(dossier, '.cache-efacture')}/`, `${outil.RACINE_IMAGE}/`],
      ['scripts/efacture/ValiderFactures.java', outil.argumentsService(outil.RACINE_IMAGE, outil.PORT_SERVICE, '/service/ValiderFactures.java')[3]],
    ]);
    const utilisateurs = service.filter(([mot]) => mot === 'USER').map(([, v]) => v);
    assert.equal(utilisateurs.length, 1, 'un utilisateur pour l’image finale');
    for (const partie of utilisateurs[0].split(':')) assert.ok(!['0', 'root'].includes(partie), `utilisateur non root : ${utilisateurs[0]}`);
    assert.deepEqual(service.filter(([mot]) => mot === 'EXPOSE').map(([, v]) => v), [String(outil.PORT_SERVICE)]);
    const entree = service.filter(([mot]) => mot === 'ENTRYPOINT');
    assert.equal(entree.length, 1);
    assert.deepEqual(JSON.parse(entree[0][1]), ['java', `@${outil.RACINE_IMAGE}/service.args`], 'forme exec, arguments lus du fichier écrit à la construction');
    assert.equal(service[service.length - 1][0], 'ENTRYPOINT');
  });

  // Précisions, version 1, point 4, et version 2, N5 : service sans port publié, système de fichiers en lecture seule, sur le
  // seul réseau interne `efacture-net`, où il n'a pour voisin que le backend (raccordé par le lot FE-3c-2, test suivant).
  // Lectures écartées : port publié, réseau avec passerelle (iris-network, nginx-proxy), secrets de server/.env reçus,
  // capacité ajoutée, mode privilégié, volume monté, autre service (frontend, base) joignable sur efacture-net.
  test('docker-compose.yml : efacture-validateur construit depuis server/ et Dockerfile.validateur, lecture seule, /tmp en mémoire, sans capacité ni privilège, sans port, sur le seul réseau interne efacture-net, avec le backend pour seul voisin', () => {
    const { services, reseaux } = compose();
    const service = services.get('efacture-validateur');
    assert.ok(service, 'service efacture-validateur');
    const build = blocs(service.get('build').lignes, 6);
    assert.equal(build.get('context').valeur, './server');
    assert.equal(build.get('dockerfile').valeur, 'scripts/efacture/Dockerfile.validateur');
    assert.ok(existsSync(join(RACINE_DEPOT, 'server', build.get('dockerfile').valeur)), 'Dockerfile présent dans le contexte');
    assert.equal(service.get('read_only')?.valeur, 'true');
    assert.deepEqual(elements(service.get('tmpfs')), ['/tmp']);
    assert.deepEqual(elements(service.get('cap_drop')), ['ALL']);
    assert.deepEqual(elements(service.get('security_opt')), ['no-new-privileges:true']);
    assert.deepEqual(elements(service.get('networks')), ['efacture-net']);
    for (const interdit of ['ports', 'volumes', 'env_file', 'privileged', 'cap_add', 'network_mode', 'devices', 'user']) assert.equal(service.has(interdit), false, `efacture-validateur sans ${interdit}`);
    assert.equal(reseaux.get('efacture-net')?.get('internal')?.valeur, 'true', 'efacture-net interne, sans passerelle');
    const surLeReseau = [...services].filter(([, autre]) => elements(autre.get('networks')).includes('efacture-net')).map(([nom]) => nom).sort();
    assert.deepEqual(surLeReseau, ['backend', 'efacture-validateur'], 'efacture-net : le service de validation et le backend, et eux seuls');
  });

  // Lot FE-3c-2 (précisions v2, N5, N6 et N7 ; v1, point 4) : le backend joint le service sur efacture-net et reçoit son adresse
  // de docker-compose.yml, écrite en clair (le service, le port de l'image, POST /valider), qui l'emporte sur server/.env ; il
  // garde iris-network (base, frontend). Pas de dépendance au validateur (commentaire du lot : en panne, seules les pièces du
  // circuit sont refusées, « Suspendre l'émission B2B », réponse de Nelson du 31-12-2026). Lectures écartées : backend absent
  // de efacture-net (adresse injoignable : chaque pièce du circuit refusée en 503) ou retiré d'iris-network ; adresse
  // interpolée (`${…}`, que server/.env ou l'hôte pourraient changer ou vider) ; autre port que celui du service ; délai imposé ;
  // démarrage d'Iris suspendu à celui du validateur.
  test('docker-compose.yml : backend sur iris-network et efacture-net, EFACTURE_VALIDATEUR_URL imposée en clair (http://efacture-validateur:8080/valider, sans interpolation), sans dépendance au validateur', () => {
    const { services } = compose();
    const backend = services.get('backend');
    assert.ok(backend, 'service backend');
    assert.deepEqual(elements(backend.get('networks')).sort(), ['efacture-net', 'iris-network']);
    const environnement = elements(backend.get('environment'));
    const adresses = environnement.filter((e) => e.startsWith('EFACTURE_VALIDATEUR_URL'));
    assert.deepEqual(adresses, [`EFACTURE_VALIDATEUR_URL=http://efacture-validateur:${outil.PORT_SERVICE}/valider`], 'une seule adresse, écrite en clair');
    assert.ok(!adresses[0].includes('$'), 'sans interpolation');
    assert.deepEqual(environnement.filter((e) => e.startsWith('EFACTURE_VALIDATEUR_DELAI_MS')), [], 'délai non imposé (5 000 ms par défaut, ou server/.env)');
    assert.ok(services.has('efacture-validateur'), 'le nom d’hôte de l’adresse est celui du service');
    assert.ok(!(backend.get('depends_on')?.lignes ?? []).some((l) => l.includes('efacture-validateur')), 'aucune dépendance du backend au validateur');
  });

  test('--construire-service : image construite depuis server/ avec Dockerfile.validateur, sans téléchargement ni validation ; étiquette par défaut', () => {
    const b = banc();
    try {
      const r = b.lancer(['--construire-service', 'iris-efacture-validateur:ci']);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.deepEqual(b.json('appels-docker'), [['build', '-f', join(b.outil, 'Dockerfile.validateur'), '-t', 'iris-efacture-validateur:ci', join(b.racine, 'server')]]);
      assert.deepEqual(b.brut('appels-curl'), [], 'les référentiels sont téléchargés dans l’image, pas ici');
      assert.equal(b.lancer(['--construire-service']).status, 0);
      assert.deepEqual(b.docker('build')[1].slice(-3), ['-t', 'iris-efacture-validateur:local', join(b.racine, 'server')]);
    } finally { b.nettoyer(); }
  });

  // Comme le tirage des images de la ligne de commande : Docker Hub deux fois, puis le miroir (Node et Java), Java à la même
  // empreinte. Lectures écartées : pas de repli ; repli sur une image Java d'une autre empreinte ; succès annoncé après trois
  // échecs.
  test('--construire-service : Docker Hub refusé, troisième essai avec les miroirs (Java à la même empreinte) ; trois échecs, code 1', () => {
    const attendus = (options) => ['build', ...options, '-f', join('<outil>', 'Dockerfile.validateur'), '-t', 'iris-efacture-validateur:ci', '<serveur>'];
    const miroirs = ['--build-arg', 'IMAGE_NODE=mirror.gcr.io/library/node:20-slim@sha256:2cf067cfed83d5ea958367df9f966191a942351a2df77d6f0193e162b5febfc0', '--build-arg', `IMAGE_JAVA=${ref.IMAGE_MIROIR}`];
    for (const [drapeau, code] of [['hub-refuse', 0], ['construction-impossible', 1]]) {
      const b = banc({ drapeaux: [drapeau] });
      try {
        const r = b.lancer(['--construire-service', 'iris-efacture-validateur:ci']);
        assert.equal(r.status, code, `${drapeau} : ${r.stdout}${r.stderr}`);
        const builds = b.docker('build').map((a) => a.map((x) => x.replace(b.outil, '<outil>').replace(join(b.racine, 'server'), '<serveur>')));
        assert.deepEqual(builds, [attendus([]), attendus([]), attendus(miroirs)], drapeau);
        if (code) assert.ok(r.stdout.includes('ÉCHEC : l\'image du service de validation (iris-efacture-validateur:ci) ne se construit pas, miroir compris.'), r.stdout);
      } finally { b.nettoyer(); }
    }
  });

  // Point 5 et C4 : le service, démarré de l'image avec les restrictions du service de docker-compose.yml et publié sur la seule
  // boucle locale, reçoit chaque fichier original (octets identiques, la variante étant faite par le service) puis les deux
  // témoins ; d'accord avec la ligne de commande et témoins refusés : code 0 ; conteneur arrêté.
  test('--service <image> d’accord avec la ligne de commande : code 0 ; restrictions de compose, boucle locale, fichiers originaux puis les deux témoins soumis, conteneur arrêté', async () => {
    const b = banc({ xml: VALIDES });
    try {
      const r = b.lancer(['--service', IMAGE_SERVICE]);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.ok(r.stdout.includes('Service de validation : 2 fichier(s) jugés comme la ligne de commande, deux témoins refusés.'), r.stdout);
      const demarrages = b.docker('run').filter((a) => a[1] === '-d');
      assert.equal(demarrages.length, 1);
      const publie = demarrages[0][demarrages[0].indexOf('-p') + 1];
      const port = Number(/^127\.0\.0\.1:(\d+):8080$/.exec(publie)?.[1]);
      assert.ok(port > 0, `port publié sur la seule boucle locale : ${publie}`);
      // Restrictions reprises de docker-compose.yml (même jeu, et rien d'autre : ni réseau de l'hôte, ni montage, ni variable).
      const service = compose().services.get('efacture-validateur');
      const restrictions = [
        ...(service.get('read_only')?.valeur === 'true' ? ['--read-only'] : []),
        ...elements(service.get('tmpfs')).flatMap((v) => ['--tmpfs', v]),
        ...elements(service.get('cap_drop')).flatMap((v) => ['--cap-drop', v]),
        ...elements(service.get('security_opt')).flatMap((v) => ['--security-opt', v]),
      ];
      assert.deepEqual(demarrages[0], ['run', '-d', ...restrictions, '-p', publie, IMAGE_SERVICE]);
      const lire = (chemin) => readFileSync(chemin);
      assert.deepEqual(b.json('requetes'), [
        lire(join(b.fichiers, 'A2026-0001.xml')), lire(join(b.fichiers, 'F2026-0001.xml')),
        lire(join(b.outil, 'temoin-invalide.xml')), lire(join(b.outil, 'temoin-invalide-xsd.xml')),
      ].map((octets) => ({ sha256: sha(octets), type: 'application/xml' })), 'originaux (et non leurs variantes), puis le témoin et le témoin XSD');
      const [pid] = b.json('services');
      assert.deepEqual(b.docker('rm'), [['rm', '-f', `conteneur-${pid}`]], 'conteneur arrêté');
      assert.deepEqual(b.docker('logs'), [], 'journal du conteneur montré seulement en cas d’échec');
      assert.equal(await attendrePortFerme(port), true, 'faux service arrêté');
      // La ligne de commande a bien été jouée dans le conteneur Java, avec les deux témoins.
      assert.equal(b.docker('run').filter((a) => a[1] === '--rm').length, 1);
    } finally { b.nettoyer(); }
  });

  // Le service doit rendre le verdict de la ligne de commande sur le fichier ET sa variante : un fichier dont seule la variante
  // à note BAR est refusée, et un fichier refusé, sont jugés de même (aucun écart ; le code 1 vient alors de la ligne de
  // commande) ; un service qui ne juge pas la variante est en écart sur le premier.
  test('--service <image> : variante à note BAR refusée et fichier refusé jugés de même, aucun écart ; service qui ignore la variante : écart sur ce fichier, code 1', () => {
    const xml = { ...VALIDES, 'F2026-0002.xml': cii('F2026-0002', MARQUE_BAR), 'F2026-0003.xml': cii('F2026-0003', MARQUE_INVALIDE) };
    const identique = banc({ xml });
    try {
      const r = identique.lancer(['--service', IMAGE_SERVICE]);
      assert.equal(r.status, 1, 'fichier et variante refusés par la ligne de commande');
      assert.match(r.stdout, /^INVALIDE F2026-0002\.note-bar-b2b\.xml$/m);
      assert.match(r.stdout, /^VALIDE {3}F2026-0002\.xml$/m);
      assert.ok(r.stdout.includes('Service de validation : 4 fichier(s) jugés comme la ligne de commande, deux témoins refusés.'), r.stdout);
      assert.doesNotMatch(r.stdout, /écart/);
    } finally { identique.nettoyer(); }
    const sansVariante = banc({ xml, drapeaux: ['service-sans-variante'] });
    try {
      const r = sansVariante.lancer(['--service', IMAGE_SERVICE]);
      assert.equal(r.status, 1);
      const ecarts = r.stdout.split('\n').filter((l) => l.startsWith('  erreur : '));
      assert.deepEqual(ecarts, ['  erreur : F2026-0002.xml : service valide, ligne de commande invalide']);
      assert.ok(r.stdout.includes('Service de validation : 1 écart(s) avec la ligne de commande.'), r.stdout);
    } finally { sansVariante.nettoyer(); }
  });

  // Fichiers tous valides en ligne de commande : le code 1 ne peut venir que du service. Chaque déviation est dite.
  test('--service <image> en désaccord, fichiers tous valides en ligne de commande : service qui accepte tout, qui contredit, qui refuse le témoin XSD par une autre règle, qui rend 500 : code 1, chaque écart dit', () => {
    for (const [drapeau, ecartsAttendus] of [
      ['service-accepte-tout', ['témoin invalide : le service ne le refuse pas', 'témoin invalide au schéma : le service ne le refuse pas par une erreur XSD']],
      ['service-contredit', ['A2026-0001.xml : service invalide, ligne de commande valide', 'F2026-0001.xml : service invalide, ligne de commande valide']],
      ['service-xsd-par-schematron', ['témoin invalide au schéma : le service ne le refuse pas par une erreur XSD']],
      ['service-en-erreur', ['A2026-0001.xml : service sans réponse, ligne de commande valide', 'F2026-0001.xml : service sans réponse, ligne de commande valide',
        'témoin invalide : le service ne le refuse pas', 'témoin invalide au schéma : le service ne le refuse pas par une erreur XSD']],
    ]) {
      const b = banc({ xml: VALIDES, drapeaux: [drapeau] });
      try {
        const r = b.lancer(['--service', IMAGE_SERVICE]);
        assert.equal(r.status, 1, `${drapeau} : ${r.stdout}${r.stderr}`);
        assert.match(r.stdout, /^VALIDE {3}A2026-0001\.xml$/m, drapeau);
        assert.match(r.stdout, /^VALIDE {3}F2026-0001\.xml$/m, drapeau);
        assert.doesNotMatch(r.stdout, /^INVALIDE /m, `${drapeau} : ligne de commande d'accord sur tout`);
        const ecarts = r.stdout.split('\n').filter((l) => l.startsWith('  erreur : ')).map((l) => l.slice('  erreur : '.length));
        assert.deepEqual(ecarts, ecartsAttendus, drapeau);
        assert.ok(r.stdout.includes(`Service de validation : ${ecartsAttendus.length} écart(s) avec la ligne de commande.`), `${drapeau} : ${r.stdout}`);
        assert.equal(b.docker('rm').length, 1, `${drapeau} : conteneur arrêté`);
      } finally { b.nettoyer(); }
    }
  });

  // Service qui reste en démarrage (/sante en 503) : échec, journal du conteneur montré, conteneur arrêté, aucun fichier soumis.
  // L'attente de l'outil (240 essais espacés de 500 ms, soit 120 s) est ramenée à 240 essais espacés de 2 ms par un module
  // préchargé, sans toucher à l'outil ; le délai de 120 s lui-même n'est donc pas éprouvé ici.
  test('--service <image> sans réponse sur /sante : échec (code 1), journal du conteneur montré, conteneur arrêté, aucun fichier soumis', async () => {
    const b = banc({ xml: VALIDES, drapeaux: ['service-muet'] });
    try {
      const debut = Date.now();
      const r = b.lancer(['--service', IMAGE_SERVICE], { accelerer: true });
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.ok(Date.now() - debut < 60000, 'attente accélérée');
      assert.ok(r.stdout.includes('ÉCHEC : le service de validation ne répond pas sur /sante.'), r.stdout);
      const [pid] = b.json('services');
      assert.deepEqual(b.docker('logs'), [['logs', '--tail', '50', `conteneur-${pid}`]]);
      assert.ok(r.stdout.includes('journal du faux service'), 'journal du conteneur recopié');
      assert.deepEqual(b.docker('rm'), [['rm', '-f', `conteneur-${pid}`]]);
      assert.deepEqual(b.json('requetes'), [], 'aucun fichier soumis');
      const essais = b.json('sante').length;
      assert.ok(essais > 1 && essais <= 240, `/sante interrogé plusieurs fois, 240 au plus : ${essais}`);
      const publie = b.docker('run').find((a) => a[1] === '-d');
      assert.equal(await attendrePortFerme(Number(publie[publie.indexOf('-p') + 1].split(':')[1])), true, 'faux service arrêté');
    } finally { b.nettoyer(); }
  });

  test('--service <image> qui ne démarre pas : échec (code 1), dit, sans conteneur à arrêter', () => {
    const b = banc({ xml: VALIDES, drapeaux: ['service-ne-demarre-pas'] });
    try {
      const r = b.lancer(['--service', IMAGE_SERVICE]);
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stdout.includes(`ÉCHEC : le service de validation (${IMAGE_SERVICE}) ne démarre pas.`), r.stdout);
      assert.deepEqual(b.docker('rm'), []);
      assert.deepEqual(b.json('requetes'), []);
    } finally { b.nettoyer(); }
  });

  // Audit droits et sécurité de #1152, T3 : une ligne de commande qui réussit sans aucun verdict lisible (« VALIDE nom ») ne
  // laisse rien à comparer : échec, et non une comparaison vide réussie. Lecture écartée : garde « aucun fichier comparé »
  // retirée (code 0).
  test('--service <image> : ligne de commande sans verdict lisible (code 0, aucune ligne VALIDE) : rien de comparé, échec (code 1), conteneur arrêté', () => {
    const b = banc({ xml: VALIDES });
    try {
      // docker run --rm (la ligne de commande) réussit sans rien écrire ; les autres appels restent ceux du faux docker.
      writeFileSync(join(b.bin, 'docker'), `#!/bin/sh\nif [ "$1" = run ] && [ "$2" = --rm ]; then exit 0; fi\nexec ${JSON.stringify(process.execPath)} "$(dirname "$0")/faux-docker.mjs" "$@"\n`);
      const r = b.lancer(['--service', IMAGE_SERVICE]);
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stdout.includes('Service de validation : 0 fichier(s) jugés comme la ligne de commande'), r.stdout);
      assert.equal(b.docker('rm').length, 1, 'conteneur arrêté');
    } finally { b.nettoyer(); }
  });

  // Validation XML non jouée (ni Docker ni --java-local) : la comparaison n'est pas faite et l'outil rend 2, jamais 0 ; aucun
  // service démarré. `--service` sans valeur est refusé avant toute action.
  test('--service sans Docker ni --java-local : comparaison non faite (code 2), aucun service ; --service sans valeur : refus (code 1) avant toute action', () => {
    const b = banc({ xml: VALIDES, drapeaux: ['docker-absent'] });
    try {
      const r = b.lancer(['--service', IMAGE_SERVICE]);
      assert.equal(r.status, 2, r.stdout + r.stderr);
      assert.match(r.stdout, /Validation NON JOUÉE/);
      assert.ok(r.stdout.includes('Service de validation NON COMPARÉ : la validation XML n\'a pas été jouée.'), r.stdout);
      assert.deepEqual(b.json('appels-docker').map((a) => a[0]), ['info'], 'aucun conteneur');
      assert.deepEqual(b.json('appels-java'), []);
    } finally { b.nettoyer(); }
    const vide = banc({ xml: VALIDES });
    try {
      const r = vide.lancer(['--service']);
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('--service attend une image ou « local ».'), r.stderr);
      assert.deepEqual(vide.json('appels-docker'), []);
      assert.deepEqual(vide.brut('appels-curl'), []);
    } finally { vide.nettoyer(); }
  });

  // En local (précisions, version 1, point 5) : `--java-local --service local` démarre le service avec le Java de la machine,
  // mêmes arguments que dans l'image (référentiels du cache local), puis l'arrête. Aucun conteneur.
  test('--java-local --service local : service lancé par le Java local avec argumentsService (cache local, source de l’outil), d’accord avec la ligne de commande (code 0), puis arrêté', async () => {
    const b = banc({ xml: VALIDES, drapeaux: ['docker-absent'] });
    try {
      const r = b.lancer(['--java-local', '--service', 'local']);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.ok(r.stdout.includes('Service de validation joué avec le Java local, hors de son image.'), r.stdout);
      assert.ok(r.stdout.includes('Service de validation : 2 fichier(s) jugés comme la ligne de commande, deux témoins refusés.'), r.stdout);
      const services = b.json('appels-java').filter((a) => a.includes('--service'));
      assert.equal(services.length, 1);
      const port = Number(services[0][services[0].indexOf('--service') + 1]);
      assert.deepEqual(services[0], outil.argumentsService(b.cache, port, join(b.outil, 'ValiderFactures.java')));
      assert.equal(b.json('requetes').length, 4, 'deux fichiers et deux témoins');
      assert.deepEqual(b.json('appels-docker'), [], 'aucun conteneur');
      assert.equal(await attendrePortFerme(port), true, 'service local arrêté');
    } finally { b.nettoyer(); }
  });
});
