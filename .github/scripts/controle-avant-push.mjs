#!/usr/bin/env node
// Contrôle avant push (décision de Nelson du 13-12-2026 sur le coût du circuit, piste 5 ; CLAUDE.md, puce « Coût du
// circuit »). Vérifie en quelques secondes, avant chaque push, ce que les audits relevaient à la main et qui bloquait
// une fusion : espaces, migration fusionnée modifiée, liens et ancres internes, taille des fichiers de code, jeton de
// saut de la CI, issues fermées par la PR, variables d'environnement listées dans son corps. Sans dépendance.
//
//   node .github/scripts/controle-avant-push.mjs [--base <ref>] [--tete <ref>] [--pr <numéro>]
//
// --base : la branche cible (par défaut origin/main, sinon github/main, sinon main) ; le diff part de la base commune.
// --tete : le commit contrôlé (par défaut HEAD). Donné, le script ne lit pas la copie de travail et n'emploie que des
//          commandes git en lecture (rev-parse, merge-base, diff, ls-tree, show, log) : un auditeur peut ainsi
//          contrôler la SHA qu'il audite, depuis le dépôt, sans rien y modifier.
// --pr   : lit aussi le titre et le corps de la PR par `gh api` (dépôt du remote courant).
// Code de sortie 1 s'il reste une erreur ; les avertissements ne bloquent pas. Les fonctions pures sont exportées et
// testées par controle-avant-push.test.mjs, lancé par le travail « Périmètre des changements » de la CI, après les
// tests de perimetre-ci.mjs.
import { execFileSync, spawnSync } from 'node:child_process';
import { posix } from 'node:path';
import { pathToFileURL } from 'node:url';

export const LIMITE_LIGNES_CODE = 800;
const DOSSIERS_CODE = ['server/src/', 'client/src/'];
const FICHIERS_CODE = ['server/index.ts'];
const EXTENSIONS_CODE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const MIGRATIONS = 'server/prisma/migrations/';

// Jetons par lesquels GitHub saute une série (écrits en morceaux, pour que ce fichier ne puisse jamais servir de
// message de commit qui saute la CI par copier-coller).
const JETONS_SAUT = ['skip ci', 'ci skip', 'no ci', 'skip actions', 'actions skip'].map((j) => `[${j}]`);

export function jetonSautCi(texte) {
  const bas = String(texte ?? '').toLowerCase();
  return JETONS_SAUT.find((jeton) => bas.includes(jeton)) ?? null;
}

// Ancre d'un titre selon la règle de GitHub (github-slugger) : minuscules ; seuls restent les lettres, les marques,
// les chiffres, le trait de soulignement, le trait d'union ASCII et l'espace, qui devient un trait d'union. Le texte du
// titre est d'abord rendu : un lien garde son texte, une balise HTML disparaît.
export function ancreGithub(titre) {
  const texte = String(titre)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim()
    .toLowerCase();
  return texte.replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-');
}

// Lignes hors des blocs de code délimités (``` ou ~~~), avec leur numéro (à partir de 1).
export function lignesHorsCode(texte) {
  const resultat = [];
  let cloture = null;
  String(texte)
    .split('\n')
    .forEach((ligne, index) => {
      const ouverture = ligne.match(/^ {0,3}(`{3,}|~{3,})/);
      if (cloture) {
        if (ouverture && ouverture[1][0] === cloture[0] && ouverture[1].length >= cloture.length) cloture = null;
        return;
      }
      if (ouverture) {
        cloture = ouverture[1];
        return;
      }
      resultat.push({ numero: index + 1, ligne });
    });
  return resultat;
}

// Ancres d'un fichier Markdown : titres ATX (doublons suffixés -1, -2… comme GitHub) et ancres HTML explicites.
export function ancresDuMarkdown(texte) {
  const ancres = new Set();
  const occurrences = new Map();
  for (const { ligne } of lignesHorsCode(texte)) {
    for (const m of ligne.matchAll(/<a\s+[^>]*(?:id|name)="([^"]+)"/gi)) ancres.add(m[1].toLowerCase());
    const titre = ligne.match(/^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/);
    if (!titre) continue;
    const origine = ancreGithub(titre[1]);
    let ancre = origine;
    while (occurrences.has(ancre)) {
      const n = occurrences.get(origine) + 1;
      occurrences.set(origine, n);
      ancre = `${origine}-${n}`;
    }
    occurrences.set(ancre, 0);
    ancres.add(ancre);
  }
  return ancres;
}

// Liens Markdown internes d'une ligne : ni URL absolue, ni adresse, ni lien écrit dans un passage de code.
export function liensDeLaLigne(ligne) {
  const sansCode = String(ligne).replace(/(`+)[^`]*?\1/g, '');
  const liens = [];
  for (const m of sansCode.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
    const cible = m[1];
    if (/^[a-z][a-z0-9+.-]*:/i.test(cible) || cible.startsWith('//')) continue;
    const diese = cible.indexOf('#');
    const chemin = diese === -1 ? cible : cible.slice(0, diese);
    let ancre = diese === -1 ? null : cible.slice(diese + 1);
    if (ancre !== null) {
      try {
        ancre = decodeURIComponent(ancre);
      } catch {
        // ancre laissée telle quelle : une séquence invalide ne correspondra à aucun titre
      }
      ancre = ancre.toLowerCase();
    }
    let decode = chemin;
    try {
      decode = decodeURIComponent(chemin);
    } catch {
      decode = chemin;
    }
    liens.push({ cible, chemin: decode, ancre });
  }
  return liens;
}

// Chemin cible d'un lien, relatif au fichier qui le porte, normalisé depuis la racine du dépôt (null s'il en sort).
export function resoudreChemin(fichierSource, chemin) {
  if (!chemin) return fichierSource;
  const base = chemin.startsWith('/') ? chemin.slice(1) : posix.join(posix.dirname(fichierSource), chemin);
  const normal = posix.normalize(base).replace(/\/$/, '');
  return normal === '..' || normal.startsWith('../') ? null : normal;
}

// Une migration déjà présente sur la base ne se modifie, ne se renomme ni ne se supprime plus (passation, section 5).
export function migrationsTouchees(lignesNameStatus) {
  return lignesNameStatus
    .filter((l) => l.trim())
    .map((l) => l.split('\t'))
    .filter(([statut, chemin]) => chemin?.startsWith(MIGRATIONS) && !statut.startsWith('A'))
    .map(([statut, chemin]) => ({ statut: statut[0], chemin }));
}

// Issues que GitHub fermera à la fusion, d'après les mots-clés qu'il reconnaît, quelle que soit la phrase qui les porte.
export function referencesFermeture(corps) {
  const numeros = new Set();
  const motif = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)/gi;
  for (const m of String(corps ?? '').matchAll(motif)) numeros.add(Number(m[1]));
  return [...numeros].sort((a, b) => a - b);
}

export function estCodeApplicatif(chemin) {
  return (
    FICHIERS_CODE.includes(chemin) ||
    (DOSSIERS_CODE.some((d) => chemin.startsWith(d)) && EXTENSIONS_CODE.test(chemin))
  );
}

// Numéros des lignes ajoutées par fichier, d'après un diff unifié sans contexte (`git diff -U0`).
export function lignesAjoutees(diffU0) {
  const parFichier = new Map();
  let fichier = null;
  for (const ligne of String(diffU0).split('\n')) {
    const entete = ligne.match(/^\+\+\+ (?:b\/(.*?)\t?|\/dev\/null)$/);
    if (entete) {
      fichier = entete[1] ?? null;
      if (fichier && !parFichier.has(fichier)) parFichier.set(fichier, new Set());
      continue;
    }
    const bloc = ligne.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (bloc && fichier) {
      const debut = Number(bloc[1]);
      const nombre = bloc[2] === undefined ? 1 : Number(bloc[2]);
      for (let i = 0; i < nombre; i += 1) parFichier.get(fichier).add(debut + i);
    }
  }
  return parFichier;
}

// ---------------------------------------------------------------------------------------------------------------
// Entrées et sorties : git et gh.

function git(args, options = {}) {
  // core.quotePath=false : un nom accentué s'écrit tel quel, et non en octets échappés entre guillemets.
  return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    ...options,
  });
}

function gitOuNull(args) {
  const r = spawnSync('git', ['-c', 'core.quotePath=false', ...args], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  return r.status === 0 ? r.stdout : null;
}

function resoudre(ref) {
  return gitOuNull(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])?.trim() ?? null;
}

// Base demandée, ou première des bases habituelles qui existe ; sans --base, signale des bases habituelles qui
// divergent (un remote non relu peut dater et fausser le diff).
export function choisirBase(demandee) {
  if (demandee) {
    if (resoudre(demandee) === null) throw new Error(`base introuvable : ${demandee}`);
    return { base: demandee, avertissement: null };
  }
  const candidates = ['origin/main', 'github/main', 'main'];
  const trouvees = candidates.map((ref) => ({ ref, sha: resoudre(ref) })).filter((c) => c.sha !== null);
  if (!trouvees.length) throw new Error(`base introuvable : ${candidates.join(', ')}`);
  const differentes = new Set(trouvees.map((c) => c.sha)).size > 1;
  const avertissement = differentes
    ? `bases habituelles divergentes (${trouvees.map((c) => `${c.ref} ${c.sha.slice(0, 7)}`).join(', ')}) : ${trouvees[0].ref} retenue ; passer --base pour choisir`
    : null;
  return { base: trouvees[0].ref, avertissement };
}

function lireArguments(argv) {
  const options = { base: null, tete: null, pr: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--base') options.base = argv[++i] ?? '';
    else if (argv[i] === '--tete') options.tete = argv[++i] ?? '';
    else if (argv[i] === '--pr') options.pr = argv[++i] ?? '';
    else throw new Error(`argument inconnu : ${argv[i]}`);
  }
  if (options.base === '') throw new Error('--base attend une référence git');
  if (options.tete === '') throw new Error('--tete attend une référence git');
  if (options.pr !== null && !/^\d+$/.test(options.pr)) throw new Error('--pr attend un numéro de PR');
  return options;
}

export function controler({ base: baseDemandee = null, tete: teteDemandee = null, pr = null, gh = null } = {}) {
  const erreurs = [];
  const avertissements = [];
  const infos = [];
  const { base, avertissement: avertissementBase } = choisirBase(baseDemandee);
  if (avertissementBase) avertissements.push(avertissementBase);
  const tete = resoudre(teteDemandee ?? 'HEAD');
  if (tete === null) throw new Error(`tête introuvable : ${teteDemandee ?? 'HEAD'}`);
  const fusion = git(['merge-base', base, tete]).trim();
  infos.push(`base ${base}, base commune ${fusion.slice(0, 7)}, tête ${tete.slice(0, 7)}`);

  // Sans --tete seulement ; --no-optional-locks : la lecture de l'état ne réécrit pas l'index.
  if (teteDemandee === null && git(['--no-optional-locks', 'status', '--porcelain']).trim()) {
    avertissements.push('la copie de travail a des changements non commités : seul ce qui est commité est contrôlé');
  }

  // 1. Espaces.
  const espaces = spawnSync('git', ['diff', '--check', fusion, tete], { encoding: 'utf8' });
  if (espaces.status !== 0) erreurs.push(`git diff --check :\n${(espaces.stdout || espaces.stderr).trim()}`);

  // 2. Migrations fusionnées.
  const nameStatus = git(['diff', '--name-status', '-M', fusion, tete]).split('\n');
  for (const { statut, chemin } of migrationsTouchees(nameStatus)) {
    erreurs.push(`migration déjà présente sur ${base} ${statut === 'D' ? 'supprimée' : 'modifiée'} (${statut}) : ${chemin}`);
  }

  // 3. Liens et ancres internes.
  const arbre = new Set(git(['ls-tree', '-r', '--name-only', tete]).split('\n').filter(Boolean));
  const dossiers = new Set();
  for (const f of arbre) {
    for (let d = posix.dirname(f); d !== '.'; d = posix.dirname(d)) dossiers.add(d);
  }
  dossiers.add('.');
  const contenus = new Map();
  const contenu = (chemin, ref = tete) => {
    const cle = `${ref}:${chemin}`;
    if (!contenus.has(cle)) contenus.set(cle, gitOuNull(['show', cle]));
    return contenus.get(cle);
  };
  const ancres = new Map();
  const ancresDe = (chemin) => {
    if (!ancres.has(chemin)) ancres.set(chemin, ancresDuMarkdown(contenu(chemin) ?? ''));
    return ancres.get(chemin);
  };
  const verifierLien = (source, numero, lien, motif) => {
    const cible = resoudreChemin(source, lien.chemin);
    if (cible === null) return `${source}:${numero} : lien hors du dépôt (${lien.cible})`;
    if (!arbre.has(cible) && !dossiers.has(cible)) return `${source}:${numero} : fichier absent (${lien.cible})`;
    if (lien.ancre && cible.endsWith('.md') && !ancresDe(cible).has(lien.ancre)) {
      return `${source}:${numero} : ancre ${motif}(${lien.cible})`;
    }
    return null;
  };

  // Sans renommage, un fichier déplacé est relu en entier (ses liens relatifs ont pu casser) ; préfixes et outil de
  // diff imposés, pour qu'une configuration locale (diff.noprefix, diff.external) ne fausse pas la lecture.
  const ajoutees = lignesAjoutees(
    git(['diff', '-U0', '--no-color', '--no-ext-diff', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/', fusion, tete, '--', '*.md']),
  );
  let liensVus = 0;
  for (const [fichier, numeros] of ajoutees) {
    const texte = contenu(fichier);
    if (texte === null) continue;
    for (const { numero, ligne } of lignesHorsCode(texte)) {
      if (!numeros.has(numero)) continue;
      for (const lien of liensDeLaLigne(ligne)) {
        liensVus += 1;
        const probleme = verifierLien(fichier, numero, lien, 'absente ');
        if (probleme) erreurs.push(probleme);
      }
    }
  }

  // Ancres retirées ou fichiers retirés : les liens qui y menaient, partout dans le dépôt, sont cassés.
  const retires = new Set();
  const ancresRetirees = new Map();
  for (const ligne of nameStatus.filter((l) => l.trim())) {
    const [statut, avant, apres] = ligne.split('\t');
    if (statut.startsWith('D') || statut.startsWith('R')) retires.add(avant);
    const chemin = statut.startsWith('R') ? apres : avant;
    if (!statut.startsWith('M') || !chemin.endsWith('.md')) continue;
    const avantAncres = ancresDuMarkdown(contenu(chemin, fusion) ?? '');
    const apresAncres = ancresDe(chemin);
    const perdues = [...avantAncres].filter((a) => !apresAncres.has(a));
    if (perdues.length) ancresRetirees.set(chemin, new Set(perdues));
  }
  if (retires.size || ancresRetirees.size) {
    for (const source of [...arbre].filter((f) => f.endsWith('.md'))) {
      const texte = contenu(source);
      if (!texte) continue;
      for (const { numero, ligne } of lignesHorsCode(texte)) {
        if (!ligne.includes('](')) continue;
        for (const lien of liensDeLaLigne(ligne)) {
          const cible = resoudreChemin(source, lien.chemin);
          if (cible !== null && retires.has(cible) && !arbre.has(cible)) {
            erreurs.push(`${source}:${numero} : lien vers un fichier retiré par la PR (${lien.cible})`);
          } else if (cible !== null && lien.ancre && ancresRetirees.get(cible)?.has(lien.ancre)) {
            erreurs.push(`${source}:${numero} : lien vers une ancre retirée par la PR (${lien.cible})`);
          }
        }
      }
    }
  }
  infos.push(`${liensVus} lien(s) interne(s) ajouté(s) contrôlé(s)`);

  // 4. Taille des fichiers de code applicatif (règle permanente 2 : environ 800 lignes au plus).
  for (const ligne of nameStatus.filter((l) => l.trim())) {
    const parts = ligne.split('\t');
    if (parts[0].startsWith('D')) continue;
    const chemin = parts[parts.length - 1];
    if (!estCodeApplicatif(chemin)) continue;
    const lignes = (contenu(chemin) ?? '').split('\n').length - 1;
    if (lignes > LIMITE_LIGNES_CODE) avertissements.push(`${chemin} : ${lignes} lignes (règle permanente 2 : environ ${LIMITE_LIGNES_CODE})`);
  }

  // 5. Jeton de saut de la CI dans le commit de tête.
  const jetonTete = jetonSautCi(git(['log', '-1', '--format=%B', tete]));
  if (jetonTete) avertissements.push(`le commit de tête porte ${jetonTete} : ce push ne lancera aucune série, et une tête sans série n'est pas verte`);

  // 6. La PR elle-même.
  if (pr !== null) {
    const lirePr = gh ?? ((chemin) => JSON.parse(execFileSync('gh', ['api', chemin], { encoding: 'utf8' })));
    const donnees = lirePr(`repos/{owner}/{repo}/pulls/${pr}`);
    const jetonTitre = jetonSautCi(donnees.title);
    if (jetonTitre) erreurs.push(`le titre de la PR #${pr} porte ${jetonTitre}`);
    const fermees = referencesFermeture(donnees.body);
    if (fermees.length) infos.push(`GitHub fermera à la fusion : ${fermees.map((n) => `#${n}`).join(', ')} (relire la phrase qui porte chaque mot-clé)`);
    for (const numero of fermees) {
      let issue;
      try {
        issue = lirePr(`repos/{owner}/{repo}/issues/${numero}`);
      } catch (erreur) {
        // La sortie d'erreur de gh porte la cause (« HTTP 404 », « HTTP 403 ») ; le message d'execFileSync ne donne
        // en première ligne que la commande lancée.
        const detail = String(erreur?.stderr ?? '').trim() || String(erreur?.message ?? erreur);
        const absente = /HTTP 404|not found/i.test(detail);
        erreurs.push(
          absente
            ? `#${numero}, fermée par « Closes » dans le corps de la PR, est introuvable`
            : `#${numero}, fermée par « Closes » dans le corps de la PR : lecture impossible (${detail.split('\n')[0]})`,
        );
        continue;
      }
      if (issue.pull_request) erreurs.push(`#${numero}, fermée par « Closes » dans le corps de la PR, est une PR et non une issue`);
      else if (issue.state !== 'open') avertissements.push(`#${numero}, citée par « Closes », est déjà fermée`);
    }
    if (!/variables?\s+d.environnement/i.test(donnees.body ?? '')) {
      avertissements.push(`le corps de la PR #${pr} ne dit rien des variables d'environnement (règle permanente 3 : les lister, ou écrire qu'aucune ne change)`);
    }
  }

  return { erreurs, avertissements, infos };
}

function principal() {
  let resultat;
  try {
    const options = lireArguments(process.argv.slice(2));
    // Depuis la racine du dépôt : la sélection des fichiers Markdown et l'arbre ne dépendent pas du dossier courant.
    process.chdir(git(['rev-parse', '--show-toplevel']).trim());
    resultat = controler(options);
  } catch (erreur) {
    console.error(`Contrôle avant push impossible : ${erreur.message}`);
    process.exit(2);
  }
  const { erreurs, avertissements, infos } = resultat;
  console.log('Contrôle avant push');
  for (const info of infos) console.log(`  ${info}`);
  for (const a of avertissements) console.log(`AVERTISSEMENT ${a}`);
  for (const e of erreurs) console.log(`ERREUR ${e}`);
  console.log(`Résultat : ${erreurs.length} erreur(s), ${avertissements.length} avertissement(s).`);
  process.exit(erreurs.length ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) principal();
