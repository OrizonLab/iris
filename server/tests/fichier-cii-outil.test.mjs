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
import { fileURLToPath } from 'node:url';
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
