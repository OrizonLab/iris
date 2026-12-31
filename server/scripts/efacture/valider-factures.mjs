#!/usr/bin/env node
// Validation officielle des fichiers de facture électronique écrits par les tests (lot FE-3a ; cadrage v2 de #1146, § 3,
// « Job de CI dédié »). Lancé par le travail « Facturation électronique — validation » de la CI, et en local par
// `npm run efacture:valider` (depuis server/), avec la même image Java figée.
//
//   node scripts/efacture/valider-factures.mjs [--fichiers <dossier>] [--java-local]
//
// 1. Télécharge les référentiels de ./referentiels.mjs dans server/.cache-efacture/ (curl) et vérifie chaque empreinte
//    sha256 ; une empreinte qui diffère arrête tout.
// 2. Copie chaque fichier .xml du dossier (par défaut server/tests/sortie-efacture/, où les tests les écrivent) dans un
//    dossier de travail, avec une variante qui porte la note BAR « B2B » (N-FE3-1 de l'avis sur le cadrage : sans elle,
//    BR-FR-11 et BR-FR-21 ne se déclenchent pas ; Iris ne l'écrit pas avant FE-5, EX-03).
// 3. Lance ./ValiderFactures.java dans l'image (docker run, sans réseau), avec le témoin invalide ./temoin-invalide.xml, qui
//    doit être refusé. Sans Docker joignable, la validation est dite non jouée (code 2), jamais réussie. `--java-local`
//    la joue avec le Java de la machine (17 ou plus), hors de l'image, et le dit.
// Code de sortie : 0 valide, 1 fichier invalide, aucun fichier, témoin accepté ou référentiel altéré, 2 non jouée.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AVERTISSEMENTS, BLOQUANTS, CLASSPATH, FICHIERS, IMAGE, IMAGE_MIROIR, XSD } from './referentiels.mjs';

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
  const xml = existsSync(dossier) ? readdirSync(dossier).filter((nom) => nom.endsWith('.xml')).sort() : [];
  const travail = mkdtempSync(join(tmpdir(), 'iris-efacture-'));
  for (const nom of xml) {
    copyFileSync(join(dossier, nom), join(travail, nom));
    const variante = avecNoteBar(readFileSync(join(dossier, nom), 'utf8'));
    if (variante) writeFileSync(join(travail, nom.replace(/\.xml$/, '.note-bar-b2b.xml')), variante);
  }
  return { travail, nombre: xml.length };
}

const dockerJoignable = () => spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;

function tirerImage() {
  for (const image of [IMAGE, IMAGE, IMAGE_MIROIR]) {
    if (spawnSync('docker', ['pull', '--quiet', image], { stdio: 'inherit' }).status === 0) return image;
  }
  throw new Error(`Image ${IMAGE} introuvable, miroir compris.`);
}

function lancer({ fichiers, javaLocal }) {
  referentiels();
  const { travail, nombre } = preparer(fichiers);
  console.log(`${nombre} fichier(s) de facture électronique dans ${fichiers}, avec leur variante à note BAR.`);
  if (nombre === 0) {
    console.log('ÉCHEC : aucun fichier à valider (aucune pièce validée ne vaut pas réussite).');
    return 1;
  }
  const temoin = 'temoin-invalide.xml';
  if (javaLocal) {
    console.log('Validation jouée avec le Java local, hors de l\'image figée.');
    const classpath = CLASSPATH.map((jar) => join(CACHE, jar)).join(':');
    const options = optionsValidateur(CACHE, travail, join(ICI, temoin));
    return spawnSync('java', ['-Dstdout.encoding=UTF-8', '-cp', classpath, join(ICI, 'ValiderFactures.java'), ...options], { stdio: 'inherit' }).status ?? 1;
  }
  if (!dockerJoignable()) {
    console.log('Validation NON JOUÉE : Docker est absent ou arrêté. Elle n\'est pas réussie ; le travail de CI la joue, ou relancez avec --java-local.');
    return 2;
  }
  const image = tirerImage();
  const classpath = CLASSPATH.map((jar) => `/referentiels/${jar}`).join(':');
  const options = optionsValidateur('/referentiels', '/fichiers', `/outil/${temoin}`);
  const montages = ['-v', `${CACHE}:/referentiels:ro`, '-v', `${travail}:/fichiers:ro`, '-v', `${ICI}:/outil:ro`];
  return spawnSync('docker', ['run', '--rm', '--network', 'none', ...montages, image, 'java', '-Dstdout.encoding=UTF-8', '-cp', classpath, '/outil/ValiderFactures.java', ...options], { stdio: 'inherit' }).status ?? 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const indice = args.indexOf('--fichiers');
  const fichiers = indice >= 0 ? resolve(args[indice + 1] ?? '') : SORTIE_PAR_DEFAUT;
  try {
    process.exitCode = lancer({ fichiers, javaLocal: args.includes('--java-local') });
  } catch (erreur) {
    console.error(erreur.message);
    process.exitCode = 1;
  }
}
