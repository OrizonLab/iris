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
// 3. Lance ./ValiderFactures.java dans l'image (docker run, sans réseau), avec le témoin invalide ./temoin-invalide.xml, qui
//    doit être refusé. Sans Docker joignable, la validation est dite non jouée (code 2), jamais réussie. `--java-local`
//    la joue avec le Java de la machine (17 ou plus), hors de l'image, et le dit.
// 4. Lot FE-3b : chaque Factur-X (.pdf) du dossier est lu par ./lire-facturx.mjs (un seul fichier joint « factur-x.xml »,
//    relation, tableau AF, XMP Factur-X et PDF/A-3) ; son XML joint est validé comme un fichier CII, avec sa variante à note
//    BAR ; le PDF est validé PDF/A-3b par veraPDF dans son image officielle figée (sans réseau, en lecture seule), avec le
//    témoin ./temoin-invalide.pdf, qui doit être refusé. Sans Docker, `--verapdf <lanceur>` joue veraPDF installé sur la
//    machine ; sans l'un ni l'autre, la partie PDF/A est dite non jouée (code 2), jamais réussie.
// Code de sortie : 0 valide, 1 fichier invalide, aucun fichier, témoin accepté ou référentiel altéré, 2 non jouée.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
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
export function optionsValidateur(racine, fichiers, temoin) {
  const options = ['--xsd', join(racine, XSD)];
  for (const [nom, xslt] of Object.entries(BLOQUANTS)) options.push('--bloquant', `${nom}=${join(racine, xslt)}`);
  for (const [nom, xslt] of Object.entries(AVERTISSEMENTS)) options.push('--avertissement', `${nom}=${join(racine, xslt)}`);
  options.push('--fichiers', fichiers, '--temoin-invalide', temoin);
  return options;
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

function lancer({ fichiers, javaLocal, verapdf }) {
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
  const docker = !javaLocal && dockerJoignable();
  let xml;
  if (javaLocal) {
    console.log('Validation jouée avec le Java local, hors de l\'image figée.');
    const classpath = CLASSPATH.map((jar) => join(CACHE, jar)).join(':');
    const options = optionsValidateur(CACHE, travail, join(ICI, temoin));
    xml = spawnSync('java', ['-Dstdout.encoding=UTF-8', '-cp', classpath, join(ICI, 'ValiderFactures.java'), ...options], { stdio: 'inherit' }).status ?? 1;
  } else if (!docker) {
    // La partie PDF/A reste jouée avec `--verapdf` (étape 4) : seul le XML est dit non joué.
    console.log('Validation NON JOUÉE : Docker est absent ou arrêté. Elle n\'est pas réussie ; le travail de CI la joue, ou relancez avec --java-local.');
    xml = 2;
  } else {
    const image = tirerImage();
    const classpath = CLASSPATH.map((jar) => `/referentiels/${jar}`).join(':');
    const options = optionsValidateur('/referentiels', '/fichiers', `/outil/${temoin}`);
    const montages = ['-v', `${CACHE}:/referentiels:ro`, '-v', `${travail}:/fichiers:ro`, '-v', `${ICI}:/outil:ro`];
    xml = spawnSync('docker', ['run', '--rm', '--network', 'none', ...montages, image, 'java', '-Dstdout.encoding=UTF-8', '-cp', classpath, '/outil/ValiderFactures.java', ...options], { stdio: 'inherit' }).status ?? 1;
  }
  const pdfa = validerPdfA({ dossier: fichiers, pdf, docker: () => docker || (javaLocal && dockerJoignable()), verapdf });
  return combiner(structure, xml, pdfa);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const indice = args.indexOf('--fichiers');
  const fichiers = indice >= 0 ? resolve(args[indice + 1] ?? '') : SORTIE_PAR_DEFAUT;
  try {
    const indiceVeraPdf = args.indexOf('--verapdf');
    const verapdf = indiceVeraPdf >= 0 ? resolve(args[indiceVeraPdf + 1] ?? '') : null;
    process.exitCode = lancer({ fichiers, javaLocal: args.includes('--java-local'), verapdf });
  } catch (erreur) {
    console.error(erreur.message);
    process.exitCode = 1;
  }
}
