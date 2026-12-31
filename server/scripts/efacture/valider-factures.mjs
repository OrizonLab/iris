#!/usr/bin/env node
// Validation officielle des fichiers de facture électronique écrits par les tests (lot FE-3a ; cadrage v2 de #1146, § 3,
// « Job de CI dédié »). Lancé par le travail « Facturation électronique — validation » de la CI, et en local par
// `npm run efacture:valider` (depuis server/), avec la même image Java figée.
//
//   node scripts/efacture/valider-factures.mjs [--fichiers <dossier>] [--java-local] [--verapdf <lanceur>]
//
// 1. Télécharge les référentiels de ./referentiels.mjs dans server/.cache-efacture/ (curl) et vérifie chaque empreinte
//    sha256 ; une empreinte qui diffère arrête tout.
// 2. Copie chaque fichier .xml du dossier (par défaut server/tests/sortie-efacture/, où les tests les écrivent) dans un
//    dossier de travail, avec une variante qui porte la note BAR « B2B » (N-FE3-1 de l'avis sur le cadrage : sans elle,
//    BR-FR-11 et BR-FR-21 ne se déclenchent pas ; Iris ne l'écrit pas avant FE-5, EX-03).
// 3. Lance ./ValiderFactures.java dans l'image (docker run, sans réseau), avec le témoin invalide ./temoin-invalide.xml et,
//    depuis FE-3c-1, ./temoin-invalide-xsd.xml (refusé par le seul schéma XSD), qui doivent être refusés. Sans Docker joignable, la validation est dite non jouée (code 2), jamais réussie. `--java-local`
//    la joue avec le Java de la machine (17 ou plus), hors de l'image, et le dit.
// 4. Lot FE-3b : chaque Factur-X (.pdf) du dossier est lu par ./lire-facturx.mjs (un seul fichier joint « factur-x.xml »,
//    relation, tableau AF, XMP Factur-X et PDF/A-3) ; son XML joint est validé comme un fichier CII, avec sa variante à note
//    BAR ; le PDF est validé PDF/A-3b par veraPDF dans son image officielle figée (sans réseau, en lecture seule), avec le
//    témoin ./temoin-invalide.pdf, qui doit être refusé. Sans Docker, `--verapdf <lanceur>` joue veraPDF installé sur la
//    machine ; sans l'un ni l'autre, la partie PDF/A est dite non jouée (code 2), jamais réussie.
// 5. Lot FE-3c-1 : avec `--service <image>` (CI : l'image de ./Dockerfile.validateur, construite avant) ou `--service local`
//    (Java de la machine), le service de validation `efacture-validateur` est démarré et chaque fichier lui est soumis : son
//    verdict doit être celui de l'étape 3 pour le fichier et sa variante à note BAR ; il doit refuser le premier témoin,
//    et le second par une erreur XSD. Sans l'option, la comparaison n'est pas faite (le travail de CI la passe toujours).
//    `--construire-service <étiquette>` construit cette image (miroir mirror.gcr.io si Docker Hub refuse le tirage).
//    `--referentiels-seulement` télécharge et vérifie les référentiels, écrit les arguments du service (service.args, pour
//    l'image) et s'arrête : étape de construction de ./Dockerfile.validateur.
// Code de sortie : 0 valide, 1 fichier invalide, aucun fichier, témoin accepté, verdict du service différent ou référentiel
// altéré, 2 non jouée.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as REFERENTIELS from './referentiels.mjs';
import { lireFacturX } from './lire-facturx.mjs';

// Import par espace de noms : un référentiel de test qui ne déclare pas l'image de veraPDF reste chargeable.
const { AVERTISSEMENTS, BLOQUANTS, CLASSPATH, FICHIERS, IMAGE, IMAGE_MIROIR, XSD } = REFERENTIELS;

const ICI = dirname(fileURLToPath(import.meta.url));
const SERVEUR = resolve(ICI, '..', '..');
export const CACHE = join(SERVEUR, '.cache-efacture');
export const SORTIE_PAR_DEFAUT = join(SERVEUR, 'tests', 'sortie-efacture');
export const NOTE_BAR_B2B = '<ram:IncludedNote><ram:Content>B2B</ram:Content><ram:SubjectCode>BAR</ram:SubjectCode></ram:IncludedNote>';

const empreinte = (chemin) => createHash('sha256').update(readFileSync(chemin)).digest('hex');

// Variante d'un fichier avec la note BAR « B2B », en dernière note de l'en-tête ; null si le fichier n'a pas d'en-tête.
export function avecNoteBar(xml) {
  const fin = '</rsm:ExchangedDocument>';
  return xml.includes(fin) ? xml.replace(fin, `${NOTE_BAR_B2B}${fin}`) : null;
}

// Options de ValiderFactures.java, chemins relatifs au dossier des référentiels `racine`.
function optionsRegles(racine) {
  const options = ['--xsd', join(racine, XSD)];
  for (const [nom, xslt] of Object.entries(BLOQUANTS)) options.push('--bloquant', `${nom}=${join(racine, xslt)}`);
  for (const [nom, xslt] of Object.entries(AVERTISSEMENTS)) options.push('--avertissement', `${nom}=${join(racine, xslt)}`);
  return options;
}
// `temoins` : un ou plusieurs témoins invalides, chacun devant être refusé.
export function optionsValidateur(racine, fichiers, temoins) {
  return [...optionsRegles(racine), '--fichiers', fichiers, ...[temoins].flat().flatMap((temoin) => ['--temoin-invalide', temoin])];
}
// Service de validation (lot FE-3c-1) : mêmes règles, référentiels nommés dans les réponses (/sante, /valider), schéma XSD
// compris (lot FE-3c-2, P-1152-3). Le serveur d'Iris exige cette même liste (REFERENTIELS_VALIDATEUR de
// src/domaines/factures/validateurOfficiel.ts) : une image non reconstruite après un changement de référentiel est muette.
export const REFERENTIELS_SERVICE = ['XSD-Factur-X-1.09.2', ...Object.keys(BLOQUANTS)].join(','); // sans espace : un argument par ligne dans service.args
export const PORT_SERVICE = 8080;
export const RACINE_IMAGE = '/referentiels';
export function argumentsService(racine, port = PORT_SERVICE, source = join(ICI, 'ValiderFactures.java')) {
  return ['-Dstdout.encoding=UTF-8', '-cp', CLASSPATH.map((jar) => join(racine, jar)).join(':'), source, ...optionsRegles(racine), '--service', String(port), '--referentiels', REFERENTIELS_SERVICE];
}

function referentiels() {
  for (const { fichier, url, sha256 } of FICHIERS) {
    const chemin = join(CACHE, fichier);
    if (existsSync(chemin) && empreinte(chemin) === sha256) continue;
    mkdirSync(dirname(chemin), { recursive: true });
    const partiel = `${chemin}.partiel`;
    execFileSync('curl', ['-fsSL', '--retry', '3', '--retry-delay', '5', '-o', partiel, url], { stdio: 'inherit' });
    const obtenue = empreinte(partiel);
    if (obtenue !== sha256) {
      rmSync(partiel, { force: true });
      throw new Error(`Empreinte inattendue pour ${fichier} : ${obtenue} au lieu de ${sha256} (${url}).`);
    }
    renameSync(partiel, chemin);
  }
}

function preparer(dossier) {
  const noms = existsSync(dossier) ? readdirSync(dossier).sort() : [];
  const xml = noms.filter((nom) => nom.endsWith('.xml'));
  const pdf = noms.filter((nom) => nom.endsWith('.pdf'));
  const travail = mkdtempSync(join(tmpdir(), 'iris-efacture-'));
  const ecrire = (nom, contenu) => {
    writeFileSync(join(travail, nom), contenu);
    const variante = avecNoteBar(contenu);
    if (variante) writeFileSync(join(travail, nom.replace(/\.xml$/, '.note-bar-b2b.xml')), variante);
  };
  for (const nom of xml) ecrire(nom, readFileSync(join(dossier, nom), 'utf8'));
  // Factur-X : XML joint extrait, validé comme un fichier CII ; écarts de structure comptés en erreurs.
  const ecarts = [];
  for (const nom of pdf) {
    const lu = lireFacturX(readFileSync(join(dossier, nom)));
    for (const erreur of lu.erreurs) ecarts.push(`${nom} : ${erreur}`);
    if (lu.xml) ecrire(nom.replace(/\.pdf$/, '.factur-x.xml'), lu.xml);
  }
  return { travail, nombre: xml.length + pdf.length, pdf, ecarts };
}

// Verdicts de veraPDF (`--format text` : « PASS|FAIL <fichier> 3b » par fichier) : chaque Factur-X doit passer, le témoin
// échouer ; un fichier sans verdict compte en erreur.
export function verdictsVeraPdf(sortie, fichiers, temoin) {
  const verdicts = new Map();
  for (const ligne of sortie.split('\n')) {
    const m = /^(PASS|FAIL) (.+) 3b$/.exec(ligne.trim());
    if (m) verdicts.set(m[2], m[1]);
  }
  const erreurs = fichiers.filter((f) => verdicts.get(f) !== 'PASS').map((f) => `${f} : PDF/A-3b ${verdicts.get(f) === 'FAIL' ? 'refusé' : 'sans verdict'} par veraPDF`);
  if (verdicts.get(temoin) !== 'FAIL') erreurs.push(`témoin ${temoin} : ${verdicts.get(temoin) === 'PASS' ? 'accepté' : 'sans verdict'} par veraPDF`);
  return erreurs;
}

const ARGUMENTS_VERAPDF = ['--flavour', '3b', '--format', 'text'];

// veraPDF sur les Factur-X : 0 valide, 1 erreur, 2 non jouée.
function validerPdfA({ dossier, pdf, docker, verapdf }) {
  if (!pdf.length) return 0;
  let sortie;
  let fichiers;
  let temoin;
  if (verapdf) {
    console.log('PDF/A joué avec le veraPDF local, hors de l\'image figée.');
    fichiers = pdf.map((nom) => join(dossier, nom));
    temoin = join(ICI, 'temoin-invalide.pdf');
    sortie = spawnSync(verapdf, [...ARGUMENTS_VERAPDF, ...fichiers, temoin], { encoding: 'utf8' }).stdout ?? '';
  } else if (docker()) {
    const image = tirerImage([REFERENTIELS.VERAPDF_IMAGE, REFERENTIELS.VERAPDF_IMAGE, REFERENTIELS.VERAPDF_IMAGE_MIROIR]);
    fichiers = pdf.map((nom) => `/data/${nom}`);
    temoin = '/outil/temoin-invalide.pdf';
    const montages = ['-v', `${dossier}:/data:ro`, '-v', `${ICI}:/outil:ro`];
    sortie = spawnSync('docker', ['run', '--rm', '--network', 'none', ...montages, image, ...ARGUMENTS_VERAPDF, ...fichiers, temoin], { encoding: 'utf8' }).stdout ?? '';
  } else {
    console.log('PDF/A NON JOUÉ : ni Docker ni --verapdf. Il n\'est pas réussi ; le travail de CI le joue.');
    return 2;
  }
  const erreurs = verdictsVeraPdf(sortie, fichiers, temoin);
  for (const erreur of erreurs) console.log(`  erreur : ${erreur}`);
  console.log(erreurs.length ? `PDF/A : ${erreurs.length} erreur(s).` : `PDF/A : ${fichiers.length} Factur-X conforme(s) PDF/A-3b, témoin refusé.`);
  return erreurs.length ? 1 : 0;
}

const dockerJoignable = () => spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;

function tirerImage(images = [IMAGE, IMAGE, IMAGE_MIROIR]) {
  for (const image of images) {
    if (spawnSync('docker', ['pull', '--quiet', image], { stdio: 'inherit' }).status === 0) return image;
  }
  throw new Error(`Image ${images[0]} introuvable, miroir compris.`);
}

// Résultat de la validation des XML (Java) et de celle des PDF/A (veraPDF) : une erreur l'emporte, puis une partie non jouée.
const combiner = (...codes) => (codes.some((code) => code !== 0 && code !== 2) ? 1 : codes.includes(2) ? 2 : 0);

async function lancer({ fichiers, javaLocal, verapdf, service }) {
  referentiels();
  const { travail, nombre, pdf, ecarts } = preparer(fichiers);
  console.log(`${nombre} fichier(s) de facture électronique dans ${fichiers} (dont ${pdf.length} Factur-X), avec leur variante à note BAR.`);
  if (nombre === 0) {
    console.log('ÉCHEC : aucun fichier à valider (aucune pièce validée ne vaut pas réussite).');
    return 1;
  }
  for (const ecart of ecarts) console.log(`  erreur : ${ecart}`);
  const structure = ecarts.length ? 1 : 0;
  const temoin = 'temoin-invalide.xml';
  // Second témoin (FE-3c-1 ; #1148, T2) : refusé par le seul schéma XSD, il prouve qu'une erreur XSD reste bloquante.
  const temoinXsd = 'temoin-invalide-xsd.xml';
  const docker = !javaLocal && dockerJoignable();
  const verdicts = new Map();
  let xml;
  if (javaLocal) {
    console.log('Validation jouée avec le Java local, hors de l\'image figée.');
    const classpath = CLASSPATH.map((jar) => join(CACHE, jar)).join(':');
    const options = optionsValidateur(CACHE, travail, [join(ICI, temoin), join(ICI, temoinXsd)]);
    xml = jouer('java', ['-Dstdout.encoding=UTF-8', '-cp', classpath, join(ICI, 'ValiderFactures.java'), ...options], verdicts);
  } else if (!docker) {
    // La partie PDF/A reste jouée avec `--verapdf` (étape 4) : seul le XML est dit non joué.
    console.log('Validation NON JOUÉE : Docker est absent ou arrêté. Elle n\'est pas réussie ; le travail de CI la joue, ou relancez avec --java-local.');
    xml = 2;
  } else {
    const image = tirerImage();
    const classpath = CLASSPATH.map((jar) => `/referentiels/${jar}`).join(':');
    const options = optionsValidateur('/referentiels', '/fichiers', [`/outil/${temoin}`, `/outil/${temoinXsd}`]);
    const montages = ['-v', `${CACHE}:/referentiels:ro`, '-v', `${travail}:/fichiers:ro`, '-v', `${ICI}:/outil:ro`];
    xml = jouer('docker', ['run', '--rm', '--network', 'none', ...montages, image, 'java', '-Dstdout.encoding=UTF-8', '-cp', classpath, '/outil/ValiderFactures.java', ...options], verdicts);
  }
  const pdfa = validerPdfA({ dossier: fichiers, pdf, docker: () => docker || (javaLocal && dockerJoignable()), verapdf });
  const comparaison = service ? await comparerService({ service, travail, verdicts, temoin: join(ICI, temoin), temoinXsd: join(ICI, temoinXsd), xml }) : 0;
  if (!service) console.log('Service de validation : non comparé (option --service absente ; le travail de CI le compare).');
  return combiner(structure, xml, pdfa, comparaison);
}

// Lance le validateur en ligne de commande, recopie sa sortie et relève le verdict de chaque fichier (« VALIDE nom »).
function jouer(commande, args, verdicts) {
  const r = spawnSync(commande, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024 });
  process.stdout.write(r.stdout ?? '');
  for (const [, verdict, nom] of (r.stdout ?? '').matchAll(/^(VALIDE|INVALIDE) +(\S+)$/gm)) verdicts.set(nom, verdict === 'VALIDE');
  return r.status ?? 1;
}

// Port libre de la boucle locale, choisi par le système.
function portLibre() {
  return new Promise((resoudre, rejeter) => {
    const serveur = createServer();
    serveur.once('error', rejeter);
    serveur.listen(0, '127.0.0.1', () => {
      const { port } = serveur.address();
      serveur.close(() => resoudre(port));
    });
  });
}

// Étape 5 (lot FE-3c-1) : le service juge chaque fichier comme l'étape 3 (le fichier et sa variante à note BAR) et refuse
// le témoin. 0 identique, 1 écart, 2 non jouée (validation XML non jouée, service injoignable au démarrage).
async function comparerService({ service, travail, verdicts, temoin, temoinXsd, xml }) {
  if (xml === 2) { console.log('Service de validation NON COMPARÉ : la validation XML n\'a pas été jouée.'); return 2; }
  const port = await portLibre();
  let arreter;
  let journal = () => {};
  if (service === 'local') {
    console.log('Service de validation joué avec le Java local, hors de son image.');
    const enfant = spawn('java', argumentsService(CACHE, port), { stdio: ['ignore', 'ignore', 'inherit'] });
    enfant.on('error', (erreur) => console.log(`  erreur : Java ne démarre pas (${erreur.code ?? erreur.message}).`));
    arreter = () => enfant.kill();
  } else {
    // Restrictions du service de docker-compose.yml (lecture seule, /tmp en mémoire, sans capacité ni privilège), hors réseau :
    // le conteneur est sur le réseau par défaut du runner (accès sortant possible), son port publié sur la seule boucle locale.
    const id = spawnSync('docker', ['run', '-d', '--read-only', '--tmpfs', '/tmp', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true', '-p', `127.0.0.1:${port}:${PORT_SERVICE}`, service], { encoding: 'utf8' });
    if (id.status !== 0) { console.log(`ÉCHEC : le service de validation (${service}) ne démarre pas.`); return 1; }
    const conteneur = id.stdout.trim();
    journal = () => spawnSync('docker', ['logs', '--tail', '50', conteneur], { stdio: 'inherit' });
    arreter = () => spawnSync('docker', ['rm', '-f', conteneur], { stdio: 'ignore' });
  }
  try {
    const base = `http://127.0.0.1:${port}`;
    let pret = false;
    for (let essai = 0; essai < 240 && !pret; essai += 1) {
      try { pret = (await fetch(`${base}/sante`, { signal: AbortSignal.timeout(2000) })).ok; } catch { /* pas encore prêt */ }
      if (!pret) await new Promise((r) => setTimeout(r, 500));
    }
    if (!pret) { console.log('ÉCHEC : le service de validation ne répond pas sur /sante.'); journal(); return 1; }
    const ecarts = [];
    const repondre = async (chemin) => {
      const reponse = await fetch(`${base}/valider`, { method: 'POST', headers: { 'Content-Type': 'application/xml' }, body: readFileSync(chemin), signal: AbortSignal.timeout(60000) });
      return reponse.status === 200 ? reponse.json() : null;
    };
    const juger = async (chemin) => {
      const corps = await repondre(chemin);
      return corps === null ? null : corps.valide === true;
    };
    const originaux = [...verdicts.keys()].filter((nom) => !nom.endsWith('.note-bar-b2b.xml')).sort();
    for (const nom of originaux) {
      const variante = nom.replace(/\.xml$/, '.note-bar-b2b.xml');
      const attendu = verdicts.get(nom) && (verdicts.has(variante) ? verdicts.get(variante) : true);
      const obtenu = await juger(join(travail, nom));
      if (obtenu !== attendu) ecarts.push(`${nom} : service ${obtenu === null ? 'sans réponse' : obtenu ? 'valide' : 'invalide'}, ligne de commande ${attendu ? 'valide' : 'invalide'}`);
    }
    if ((await juger(temoin)) !== false) ecarts.push('témoin invalide : le service ne le refuse pas');
    const xsd = await repondre(temoinXsd);
    if (!(xsd?.valide === false && xsd.erreurs?.some((erreur) => erreur.regle === 'XSD'))) ecarts.push('témoin invalide au schéma : le service ne le refuse pas par une erreur XSD');
    for (const ecart of ecarts) console.log(`  erreur : ${ecart}`);
    console.log(ecarts.length ? `Service de validation : ${ecarts.length} écart(s) avec la ligne de commande.` : `Service de validation : ${originaux.length} fichier(s) jugés comme la ligne de commande, deux témoins refusés.`);
    return ecarts.length || !originaux.length ? 1 : 0;
  } finally {
    arreter();
  }
}

// Construction de l'image du service (CI) : Docker Hub deux fois, puis le miroir, comme tirerImage.
export const IMAGE_NODE_MIROIR = 'mirror.gcr.io/library/node:20-slim@sha256:2cf067cfed83d5ea958367df9f966191a942351a2df77d6f0193e162b5febfc0';
export function construireService(etiquette) {
  const essais = [[], [], ['--build-arg', `IMAGE_NODE=${IMAGE_NODE_MIROIR}`, '--build-arg', `IMAGE_JAVA=${IMAGE_MIROIR}`]];
  for (const options of essais) {
    const r = spawnSync('docker', ['build', ...options, '-f', join(ICI, 'Dockerfile.validateur'), '-t', etiquette, SERVEUR], { stdio: 'inherit' });
    if (r.status === 0) return 0;
  }
  console.log(`ÉCHEC : l'image du service de validation (${etiquette}) ne se construit pas, miroir compris.`);
  return 1;
}

// Étape de construction de ./Dockerfile.validateur : référentiels vérifiés, puis arguments du service dans l'image.
export function preparerImage() {
  referentiels();
  writeFileSync(join(CACHE, 'service.args'), `${argumentsService(RACINE_IMAGE, PORT_SERVICE, '/service/ValiderFactures.java').join('\n')}\n`);
  console.log(`Référentiels vérifiés et arguments du service écrits dans ${join(CACHE, 'service.args')}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const indice = args.indexOf('--fichiers');
  const fichiers = indice >= 0 ? resolve(args[indice + 1] ?? '') : SORTIE_PAR_DEFAUT;
  try {
    const indiceVeraPdf = args.indexOf('--verapdf');
    const verapdf = indiceVeraPdf >= 0 ? resolve(args[indiceVeraPdf + 1] ?? '') : null;
    const indiceService = args.indexOf('--service');
    const service = indiceService >= 0 ? args[indiceService + 1] ?? '' : null;
    if (service === '' || service?.startsWith('--')) throw new Error('--service attend une image ou « local ».');
    const indiceConstruire = args.indexOf('--construire-service');
    if (indiceConstruire >= 0) process.exitCode = construireService(args[indiceConstruire + 1] || 'iris-efacture-validateur:local');
    else if (args.includes('--referentiels-seulement')) preparerImage();
    else process.exitCode = await lancer({ fichiers, javaLocal: args.includes('--java-local'), verapdf, service });
  } catch (erreur) {
    console.error(erreur.message);
    process.exitCode = 1;
  }
}
