// Tests du contrôle avant push (.github/scripts/controle-avant-push.mjs).
//
// Lot « Coût du circuit, piste 5 : contrôle avant push » (décision de Nelson du 13-12-2026 ; CLAUDE.md, puce « Coût du
// circuit »). Le script relève avant chaque push ce que les audits relevaient à la main et qui bloquait une fusion :
// espaces (`git diff --check`), migration déjà fusionnée modifiée, liens et ancres internes, taille des fichiers de
// code (règle permanente 2), jeton de saut de la CI, issues fermées par la PR, variables d'environnement listées dans
// son corps (règle permanente 3). Les numéros de règle (1 à 11) renvoient au cadrage des tests donné par Claude Code.
//
// Lancé en tête du travail « Périmètre des changements » (`node --test .github/scripts/controle-avant-push.test.mjs`),
// sous Node 20, sans dépendance. Trois niveaux :
//   - les fonctions pures exportées par le script ;
//   - le script lancé de bout en bout dans des dépôts git temporaires (une branche `base`, puis un commit de tête) ;
//   - `controler` appelé dans le processus, avec une fausse fonction `gh` : aucun appel réseau.
// git est requis (il l'est déjà par actions/checkout) : son absence fait échouer ces tests, elle ne les saute pas.
// Les jetons de saut de la CI ne s'écrivent jamais en clair dans ce fichier : ils sont construits en morceaux, pour
// qu'un copier-coller d'une ligne de ce fichier ne puisse pas sauter une série.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LIMITE_LIGNES_CODE,
  ancreGithub,
  ancresDuMarkdown,
  choisirBase,
  controler,
  estCodeApplicatif,
  jetonSautCi,
  lignesAjoutees,
  lignesHorsCode,
  liensDeLaLigne,
  migrationsTouchees,
  referencesFermeture,
  resoudreChemin,
} from './controle-avant-push.mjs';

const SCRIPT = fileURLToPath(new URL('./controle-avant-push.mjs', import.meta.url));
const CE_FICHIER = fileURLToPath(import.meta.url);

// Les cinq jetons par lesquels GitHub saute une série, écrits en dur (et non repris du script : un jeton oublié par le
// script doit faire échouer ces tests), mais construits en morceaux.
const MOTS_JETONS = [['skip', 'ci'], ['ci', 'skip'], ['no', 'ci'], ['skip', 'actions'], ['actions', 'skip']];
const JETONS = MOTS_JETONS.map(([a, b]) => `${'['}${a} ${b}${']'}`);
const JETON = JETONS[0];

// --- Fonctions pures -------------------------------------------------------------------------------------------------

describe('Contrôle avant push — constantes', () => {
  // Règle permanente 2 (décision de Nelson du 17-10-2026) : aucun fichier de code applicatif ne dépasse environ
  // 800 lignes.
  it('la limite de taille d\'un fichier de code applicatif est de 800 lignes', () => {
    assert.equal(LIMITE_LIGNES_CODE, 800);
  });

  // Même garde que pour ci.yml (perimetre-ci.test.mjs) : le script ne doit jamais servir de message qui saute la CI.
  it('ni le script ni ce fichier de tests n\'écrivent un jeton de saut de la CI en clair', () => {
    const motif = new RegExp(`\\[\\s*(?:${MOTS_JETONS.map(([a, b]) => `${a}\\s+${b}`).join('|')})\\s*\\]`, 'i');
    assert.equal(motif.test(`message ${JETON}`), true, 'le motif reconnaît le jeton');
    for (const fichier of [SCRIPT, CE_FICHIER]) {
      const texte = readFileSync(fichier, 'utf8');
      assert.equal(motif.test(texte), false, `jeton trouvé en clair dans ${fichier} : ${texte.match(motif)?.[0]}`);
    }
  });
});

// Règle 1 : l'ancre d'un titre suit la règle de GitHub (github-slugger). Les trois premiers cas sont des titres réels
// du dépôt, cités par des liens de CLAUDE.md et de .agents/AGENTS.md que GitHub résout.
describe('Contrôle avant push — ancre d\'un titre selon GitHub (règle 1)', () => {
  const cas = [
    ['Décision du 12-12-2026 sur la vitesse des tests', 'décision-du-12-12-2026-sur-la-vitesse-des-tests'],
    ['Lot du 12-12-2026 (#840 et #841)', 'lot-du-12-12-2026-840-et-841'],
    ['Réponses de Nelson du 06-12-2026 (07:31:16 UTC)', 'réponses-de-nelson-du-06-12-2026-073116-utc'],
    [
      'Circuit d\'une PR et sous-agents de projet (décision de Nelson du 31-10-2026)',
      'circuit-dune-pr-et-sous-agents-de-projet-décision-de-nelson-du-31-10-2026',
    ],
    // « : » entouré d'espaces : le deux-points disparaît, les deux espaces deviennent deux traits d'union.
    ['Décision du 23-10-2026 (soir) : tests manquants', 'décision-du-23-10-2026-soir--tests-manquants'],
  ];
  for (const [titre, ancre] of cas) {
    it(`« ${titre} » donne l'ancre « ${ancre} »`, () => {
      assert.equal(ancreGithub(titre), ancre);
    });
  }

  it('les apostrophes droite et typographique sont supprimées, sans trait d\'union à leur place', () => {
    assert.equal(ancreGithub('la marge d\'un contrat'), 'la-marge-dun-contrat');
    assert.equal(ancreGithub('la marge d’un contrat'), 'la-marge-dun-contrat');
  });

  it('un tiret cadratin (ou demi-cadratin) entouré d\'espaces donne deux traits d\'union', () => {
    assert.equal(ancreGithub('Lot 3b — droits'), 'lot-3b--droits');
    assert.equal(ancreGithub('Pages – mobile'), 'pages--mobile');
  });

  it('les lettres accentuées sont gardées et mises en minuscules', () => {
    assert.equal(ancreGithub('Échéances et règlements à l’Île'), 'échéances-et-règlements-à-lîle');
    // Accent décomposé (lettre + marque combinante) : la marque est gardée telle quelle.
    assert.equal(ancreGithub('Résumé'), 'résumé');
  });

  it('un lien garde son texte et perd son URL', () => {
    const ancre = ancreGithub('Voir [la passation](docs/ROADMAP-PASSATION.md#section-5) et la suite');
    assert.equal(ancre, 'voir-la-passation-et-la-suite');
  });

  it('une balise HTML est retirée, et l\'espace laissé en fin de titre aussi', () => {
    assert.equal(ancreGithub('Titre <a id="ancre"></a>'), 'titre');
    assert.equal(ancreGithub('<code>npm test</code> en local'), 'npm-test-en-local');
  });

  it('le trait de soulignement est gardé', () => {
    assert.equal(ancreGithub('Variable TEST_DATABASE_URL'), 'variable-test_database_url');
  });

  it('une espace insécable est retirée et ne devient pas un trait d\'union', () => {
    assert.equal(ancreGithub('Article 12 du contrat'), 'article12-du-contrat');
    // Typographie française : espace insécable (ou fine insécable) avant le deux-points. Lecture écartée : « note--suite »,
    // qui serait l'ancre si l'espace insécable comptait comme une espace.
    assert.equal(ancreGithub('Note : suite'), 'note-suite');
    assert.equal(ancreGithub('Note : suite'), 'note-suite');
  });

  it('les autres ponctuations sont retirées, le trait d\'union ASCII est gardé', () => {
    assert.equal(ancreGithub('Coût du circuit, piste 5 : contrôle avant push'), 'coût-du-circuit-piste-5--contrôle-avant-push');
    assert.equal(ancreGithub('Titre « cité » ? ! . / * `code`'), 'titre--cité-------code');
  });
});

describe('Contrôle avant push — lignes hors des blocs de code', () => {
  it('les lignes d\'un bloc délimité et ses délimiteurs sont écartées, les numéros des autres conservés', () => {
    const texte = ['a', '```js', 'b', '```', 'c', '~~~', 'd', '~~~', 'e'].join('\n');
    assert.deepEqual(lignesHorsCode(texte), [
      { numero: 1, ligne: 'a' },
      { numero: 5, ligne: 'c' },
      { numero: 9, ligne: 'e' },
    ]);
  });
});

// Règle 2 : ancres d'un fichier Markdown.
describe('Contrôle avant push — ancres d\'un fichier Markdown (règle 2)', () => {
  it('des titres en double sont suffixés -1, -2, comme le fait GitHub', () => {
    assert.deepEqual([...ancresDuMarkdown('# x\n## x\n### x\n')].sort(), ['x', 'x-1', 'x-2']);
  });

  it('un titre écrit « x-1 » décale le suffixe du doublon suivant, comme le fait GitHub', () => {
    // Lecture écartée : un simple compteur par titre donnerait deux fois « x-1 ».
    assert.deepEqual([...ancresDuMarkdown('# x\n# x-1\n# x\n')].sort(), ['x', 'x-1', 'x-2']);
    assert.deepEqual([...ancresDuMarkdown('# x\n# x\n# x-1\n')].sort(), ['x', 'x-1', 'x-1-1']);
  });

  it('un titre écrit dans un bloc de code délimité par ``` ou ~~~ ne donne aucune ancre', () => {
    const texte = ['# Hors', '```', '# Dedans', '```', '~~~md', '# Aussi dedans', '~~~', '# Après'].join('\n');
    assert.deepEqual([...ancresDuMarkdown(texte)].sort(), ['après', 'hors']);
  });

  it('un bloc ne se ferme que par un délimiteur du même caractère, au moins aussi long', () => {
    const texte = ['````', '```', '# Dedans quatre', '```', '````', '```', '~~~', '# Dedans trois', '```', '# Fin'].join('\n');
    assert.deepEqual([...ancresDuMarkdown(texte)], ['fin']);
  });

  it('les ancres HTML <a id="…"> et <a name="…"> sont reconnues, hors bloc de code seulement', () => {
    const texte = ['<a id="point-fixe"></a>', 'Texte <a name="autre-point">ici</a>.', '```', '<a id="cachee"></a>', '```'].join('\n');
    assert.deepEqual([...ancresDuMarkdown(texte)].sort(), ['autre-point', 'point-fixe']);
  });

  it('un lien vers une ancre HTML écrite en majuscules la retrouve', () => {
    const [lien] = liensDeLaLigne('[ici](#Point-Fixe)');
    assert.equal(ancresDuMarkdown('<a id="Point-Fixe"></a>').has(lien.ancre), true);
  });

  it('les # de fermeture d\'un titre sont ignorés', () => {
    assert.deepEqual([...ancresDuMarkdown('## Titre ##\n')], ['titre']);
    assert.deepEqual([...ancresDuMarkdown('# Autre titre #   \n')], ['autre-titre']);
  });

  it('comme pour GitHub, « #Titre » sans espace, sept # ou un retrait de quatre espaces ne font pas un titre', () => {
    assert.deepEqual([...ancresDuMarkdown('#Titre\n####### Sept\n    # Retrait\n   # Trois espaces\n')], ['trois-espaces']);
  });
});

// Règle 3 : liens internes d'une ligne.
describe('Contrôle avant push — liens internes d\'une ligne (règle 3)', () => {
  it('les URL absolues, les adresses mailto: et les liens sans schéma (//) sont ignorés', () => {
    const ligne =
      'Voir [a](https://example.invalid/absent.md), [b](mailto:test@example.invalid), [c](//cdn.example.invalid/x.md) et [d](docs/x.md).';
    assert.deepEqual(liensDeLaLigne(ligne), [{ cible: 'docs/x.md', chemin: 'docs/x.md', ancre: null }]);
  });

  it('un lien écrit dans un passage de code (simple ou double accent grave) est ignoré', () => {
    const ligne = 'Écrire `[a](absent.md)` ou ``[b](absent-2.md)`` puis [c](present.md).';
    assert.deepEqual(liensDeLaLigne(ligne), [{ cible: 'present.md', chemin: 'present.md', ancre: null }]);
  });

  it('l\'ancre est décodée (%C3%A9) et mise en minuscules ; le chemin est décodé', () => {
    assert.deepEqual(liensDeLaLigne('[a](guide.md#D%C3%A9cision-Du-12)'), [
      { cible: 'guide.md#D%C3%A9cision-Du-12', chemin: 'guide.md', ancre: 'décision-du-12' },
    ]);
    assert.deepEqual(liensDeLaLigne('[a](mon%20fichier.md)'), [{ cible: 'mon%20fichier.md', chemin: 'mon fichier.md', ancre: null }]);
  });

  it('un lien sans ancre a une ancre nulle ; un lien d\'ancre seule a un chemin vide', () => {
    assert.deepEqual(liensDeLaLigne('[a](docs/guide.md)'), [{ cible: 'docs/guide.md', chemin: 'docs/guide.md', ancre: null }]);
    assert.deepEqual(liensDeLaLigne('[a](#x)'), [{ cible: '#x', chemin: '', ancre: 'x' }]);
  });

  it('un titre de lien et des chevrons autour de la cible sont retirés', () => {
    assert.deepEqual(liensDeLaLigne('[a](x.md "Titre du lien") et [b](<y.md>)'), [
      { cible: 'x.md', chemin: 'x.md', ancre: null },
      { cible: 'y.md', chemin: 'y.md', ancre: null },
    ]);
  });

  it('une ancre mal encodée ne fait pas échouer la lecture : elle est gardée telle quelle, en minuscules', () => {
    assert.deepEqual(liensDeLaLigne('[a](x.md#%E0%A4%A)'), [{ cible: 'x.md#%E0%A4%A', chemin: 'x.md', ancre: '%e0%a4%a' }]);
  });
});

// Règle 4 : chemin cible d'un lien, depuis la racine du dépôt.
describe('Contrôle avant push — chemin cible d\'un lien (règle 4)', () => {
  it('un chemin relatif part du dossier du fichier qui porte le lien', () => {
    assert.equal(resoudreChemin('docs/guide.md', 'annexe.md'), 'docs/annexe.md');
    assert.equal(resoudreChemin('docs/guide.md', './annexe.md'), 'docs/annexe.md');
    assert.equal(resoudreChemin('docs/guide.md', 'sous/../annexe.md'), 'docs/annexe.md');
    assert.equal(resoudreChemin('README.md', 'docs/guide.md'), 'docs/guide.md');
  });

  it('../ remonte d\'un dossier', () => {
    assert.equal(resoudreChemin('docs/sous/a.md', '../b.md'), 'docs/b.md');
    assert.equal(resoudreChemin('docs/a.md', '../README.md'), 'README.md');
  });

  it('un chemin qui commence par / part de la racine du dépôt', () => {
    assert.equal(resoudreChemin('docs/sous/a.md', '/server/tests/README.md'), 'server/tests/README.md');
  });

  it('un dossier écrit avec un / final est rendu sans lui', () => {
    assert.equal(resoudreChemin('docs/a.md', 'sous/'), 'docs/sous');
    assert.equal(resoudreChemin('docs/a.md', '../server/src/'), 'server/src');
  });

  it('un lien qui sort du dépôt donne null', () => {
    assert.equal(resoudreChemin('docs/a.md', '../../x.md'), null);
    assert.equal(resoudreChemin('README.md', '../x.md'), null);
    assert.equal(resoudreChemin('README.md', '..'), null);
  });

  it('un lien d\'ancre seule (chemin vide) vise le fichier qui le porte', () => {
    assert.equal(resoudreChemin('docs/a.md', ''), 'docs/a.md');
  });
});

// Règle 5 : une migration déjà présente sur la base ne se modifie, ne se renomme ni ne se supprime.
describe('Contrôle avant push — migrations déjà présentes touchées (règle 5)', () => {
  it('seules les lignes M, D et R… dont l\'ancien chemin est sous server/prisma/migrations/ sont retenues', () => {
    const lignes = [
      'M\tserver/prisma/migrations/20261201000000_a/migration.sql',
      'D\tserver/prisma/migrations/20261202000000_b/migration.sql',
      'R100\tserver/prisma/migrations/20261203000000_c/migration.sql\tserver/prisma/migrations/20261203000000_d/migration.sql',
      // Migration sortie du dossier : elle disparaît de l'historique, c'est une suppression.
      'R095\tserver/prisma/migrations/20261204000000_e/migration.sql\tdocs/ancienne.sql',
      // Ajouts : une nouvelle migration est permise.
      'A\tserver/prisma/migrations/20261213000000_f/migration.sql',
      'R090\tdocs/brouillon.sql\tserver/prisma/migrations/20261213000001_g/migration.sql',
      // Hors du dossier des migrations.
      'M\tserver/prisma/schema.prisma',
      'D\tdocs/x.md',
      'M\tserver/src/migrations/x.ts',
      'M\tserver/prisma/migrations_archive/x.sql',
      '',
    ];
    assert.deepEqual(migrationsTouchees(lignes), [
      { statut: 'M', chemin: 'server/prisma/migrations/20261201000000_a/migration.sql' },
      { statut: 'D', chemin: 'server/prisma/migrations/20261202000000_b/migration.sql' },
      { statut: 'R', chemin: 'server/prisma/migrations/20261203000000_c/migration.sql' },
      { statut: 'R', chemin: 'server/prisma/migrations/20261204000000_e/migration.sql' },
    ]);
  });

  it('une liste sans migration touchée est vide', () => {
    assert.deepEqual(migrationsTouchees(['A\tserver/prisma/migrations/x/migration.sql', 'M\tREADME.md', '']), []);
  });
});

// Règle 6 : issues que GitHub fermera à la fusion.
describe('Contrôle avant push — mots-clés de fermeture du corps de la PR (règle 6)', () => {
  it('« Closes #12 », « fixes #3 » et « Resolves: #7 » sont relevés, doublons fusionnés, triés par numéro', () => {
    assert.deepEqual(referencesFermeture('Closes #12\nfixes #3\nResolves: #7\nCloses #12\nFIXES #3'), [3, 7, 12]);
  });

  it('les neuf formes que GitHub reconnaît sont relevées', () => {
    const formes = ['close', 'closes', 'closed', 'fix', 'fixes', 'fixed', 'resolve', 'resolves', 'resolved'];
    formes.forEach((forme, index) => {
      assert.deepEqual(referencesFermeture(`${forme} #${index + 1}`), [index + 1], forme);
    });
  });

  it('la forme négative « ne ferme pas : Closes #9 » est quand même relevée, puisque GitHub fermera #9', () => {
    assert.deepEqual(referencesFermeture('Cette PR ne ferme pas : Closes #9'), [9]);
  });

  it('une simple mention, un mot qui contient le mot-clé ou une liste après un seul mot-clé ne ferment rien de plus', () => {
    assert.deepEqual(referencesFermeture('Voir #4, lié à #5, prefixes #6, closing #8, unfixed #10'), []);
    assert.deepEqual(referencesFermeture('Closes #12, #13'), [12]);
  });

  it('un corps vide ou absent ne ferme rien', () => {
    assert.deepEqual(referencesFermeture(''), []);
    assert.deepEqual(referencesFermeture(null), []);
    assert.deepEqual(referencesFermeture(undefined), []);
  });
});

// Règle 7 : jeton de saut de la CI.
describe('Contrôle avant push — jeton de saut de la CI (règle 7)', () => {
  for (const jeton of JETONS) {
    it(`le jeton ${jeton.replace(/[[\]]/g, '')} entre crochets est reconnu, quelle que soit la casse`, () => {
      assert.equal(jetonSautCi(`Correctif ${jeton}`), jeton);
      assert.equal(jetonSautCi(`Correctif\n\n${jeton.toUpperCase()}`), jeton);
    });
  }

  it('sans jeton entre crochets, la réponse est null', () => {
    for (const texte of ['skip ci', 'Correctif sans saut', `${'['}skip-ci${']'}`, '', null, undefined]) {
      assert.equal(jetonSautCi(texte), null, String(texte));
    }
  });
});

// Règle 8 : numéros des lignes ajoutées d'un diff -U0.
describe('Contrôle avant push — lignes ajoutées d\'un diff sans contexte (règle 8)', () => {
  const diff = [
    'diff --git a/docs/a.md b/docs/a.md',
    'index 1111111..2222222 100644',
    '--- a/docs/a.md',
    '+++ b/docs/a.md',
    '@@ -3,0 +4,2 @@ Titre',
    '+ligne 4',
    '+ligne 5',
    '@@ -9 +11 @@',
    '-avant',
    '+après',
    '@@ -20,2 +21,0 @@',
    '-retirée 1',
    '-retirée 2',
    'diff --git a/docs/b.md b/docs/b.md',
    'deleted file mode 100644',
    'index 3333333..0000000',
    '--- a/docs/b.md',
    '+++ /dev/null',
    '@@ -1,3 +0,0 @@',
    '-a',
    '-b',
    '-c',
    'diff --git a/docs/c.md b/docs/c.md',
    'new file mode 100644',
    'index 0000000..4444444',
    '--- /dev/null',
    '+++ b/docs/c.md',
    '@@ -0,0 +1 @@',
    '+seule ligne',
    '',
  ].join('\n');

  it('un bloc « +4,2 » ajoute les lignes 4 et 5, un bloc sans nombre « +11 » la seule ligne 11', () => {
    const resultat = lignesAjoutees(diff);
    assert.deepEqual([...resultat.get('docs/a.md')].sort((x, y) => x - y), [4, 5, 11]);
    assert.deepEqual([...resultat.get('docs/c.md')], [1]);
  });

  it('un bloc à 0 ligne n\'ajoute rien, et un fichier supprimé (+++ /dev/null) n\'apparaît pas', () => {
    const resultat = lignesAjoutees(diff);
    assert.deepEqual([...resultat.keys()], ['docs/a.md', 'docs/c.md']);
    assert.equal(resultat.get('docs/a.md').has(21), false);
  });

  it('un diff vide ne donne aucun fichier', () => {
    assert.equal(lignesAjoutees('').size, 0);
  });
});

// Règle 9 : code applicatif soumis à la limite de taille (règle permanente 2).
describe('Contrôle avant push — code applicatif (règle 9)', () => {
  const code = [
    'server/src/routes/factures.ts',
    'server/src/aides/x.mjs',
    'client/src/pages/Factures.tsx',
    'client/src/lib/format.js',
    'server/index.ts',
  ];
  // Fichiers de tests, migrations, Markdown et fichiers générés ne sont pas concernés (CLAUDE.md, règle permanente 2,
  // choix par défaut à confirmer).
  const pasCode = [
    'server/tests/api.test.mjs',
    'client/tests/format.test.ts',
    'client/tests/e2e/factures.spec.ts',
    'server/prisma/migrations/20261201000000_a/migration.sql',
    'server/prisma/schema.prisma',
    'server/src/README.md',
    'client/src/notes.md',
    'docs/x.md',
    'server/dist/index.js',
    '.github/scripts/controle-avant-push.mjs',
  ];
  for (const chemin of code) {
    it(`« ${chemin} » est du code applicatif`, () => assert.equal(estCodeApplicatif(chemin), true));
  }
  for (const chemin of pasCode) {
    it(`« ${chemin} » n'est pas du code applicatif`, () => assert.equal(estCodeApplicatif(chemin), false));
  }
});

// --- Dépôts git temporaires --------------------------------------------------------------------------------------------

function environnementGit(racine) {
  return {
    PATH: process.env.PATH,
    HOME: racine,
    LANG: 'C',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'TEST CONTROLE',
    GIT_AUTHOR_EMAIL: 'test-controle@example.invalid',
    GIT_COMMITTER_NAME: 'TEST CONTROLE',
    GIT_COMMITTER_EMAIL: 'test-controle@example.invalid',
  };
}

function lancerGit(racine, cwd, args) {
  try {
    return execFileSync('git', args, { cwd, env: environnementGit(racine), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (erreur) {
    throw new Error(`git ${args.join(' ')} : ${erreur.code === 'ENOENT' ? 'git introuvable (requis par ces tests)' : erreur.stderr || erreur.message}`);
  }
}

// Écrit des fichiers (chemin → contenu) ; un contenu null supprime le fichier.
function ecrire(depot, fichiers) {
  for (const [chemin, contenu] of Object.entries(fichiers)) {
    const complet = join(depot, chemin);
    if (contenu === null) {
      rmSync(complet, { force: true });
    } else {
      mkdirSync(dirname(complet), { recursive: true });
      writeFileSync(complet, contenu);
    }
  }
}

const lignesNumerotees = (nombre) => Array.from({ length: nombre }, (_, i) => `// ligne ${i + 1}\n`).join('');

const MIGRATION_INITIALE = 'server/prisma/migrations/20261201000000_init/migration.sql';

// État de la branche `base`. Numéros de ligne utiles : README.md:3 mène à une ancre de docs/guide.md, README.md:4 mène
// à docs/annexe.md ; docs/ancien.md:3 porte un lien déjà cassé ; docs/annexe.md a 4 lignes.
const BASE = {
  'README.md': [
    '# Dépôt de test',
    '',
    'Voir [la décision](docs/guide.md#décision-du-12-12-2026-sur-la-vitesse-des-tests).',
    'Et [l\'annexe](docs/annexe.md).',
    '',
  ].join('\n'),
  'docs/guide.md': [
    '# Guide',
    '',
    '## Décision du 12-12-2026 sur la vitesse des tests',
    '',
    'Texte.',
    '',
    '## Lot du 12-12-2026 (#840 et #841)',
    '',
    'Texte.',
    '',
  ].join('\n'),
  'docs/annexe.md': ['# Annexe', '', '<a id="point-fixe"></a>', 'Rien.', ''].join('\n'),
  'docs/ancien.md': ['# Ancien', '', '[cassé depuis longtemps](inexistant.md)', 'Fin.', ''].join('\n'),
  [MIGRATION_INITIALE]: 'CREATE TABLE t (id integer);\n',
  'server/src/petit.ts': 'export const valeur = 1;\n',
  // Déjà trop long sur la base et non touché : seuls les fichiers du diff sont mesurés.
  'server/src/ancien-gros.ts': lignesNumerotees(900),
};

let compteurDepots = 0;
// Dépôt dont la branche `base` porte BASE, et HEAD un second commit qui applique `tete`.
function creerDepot(racine, { tete = {}, message = 'Changement de la PR' } = {}) {
  compteurDepots += 1;
  const depot = join(racine, `depot-${compteurDepots}`);
  lancerGit(racine, racine, ['-c', 'init.defaultBranch=main', 'init', '-q', depot]);
  ecrire(depot, BASE);
  lancerGit(racine, depot, ['add', '-A']);
  lancerGit(racine, depot, ['commit', '-q', '-m', 'Base']);
  lancerGit(racine, depot, ['branch', 'base']);
  ecrire(depot, tete);
  lancerGit(racine, depot, ['add', '-A']);
  lancerGit(racine, depot, ['commit', '-q', '--allow-empty', '-m', message]);
  return depot;
}

function lancerScript(racine, depot, args = ['--base', 'base']) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: depot, env: environnementGit(racine), encoding: 'utf8' });
  if (r.error) throw r.error;
  const sortie = `${r.stdout}${r.stderr}`;
  const prefixees = (prefixe) => sortie.split('\n').filter((l) => l.startsWith(prefixe));
  return { code: r.status, sortie, erreurs: prefixees('ERREUR '), avertissements: prefixees('AVERTISSEMENT ') };
}

function verifierBilan(resultat, { code, erreurs, avertissements }) {
  assert.equal(resultat.code, code, resultat.sortie);
  assert.ok(
    resultat.sortie.includes(`Résultat : ${erreurs} erreur(s), ${avertissements} avertissement(s).`),
    `bilan attendu : ${erreurs} erreur(s), ${avertissements} avertissement(s)\n${resultat.sortie}`,
  );
}

// --- Le script lancé de bout en bout (règle 10) ------------------------------------------------------------------------

describe('Contrôle avant push — script lancé dans un dépôt temporaire (règle 10)', () => {
  let racine;
  before(() => {
    racine = mkdtempSync(join(tmpdir(), 'controle-avant-push-test-'));
  });
  after(() => {
    if (racine) rmSync(racine, { recursive: true, force: true });
  });

  it('un diff propre (Markdown aux liens et ancres justes) passe : code 0, liens internes bien contrôlés', () => {
    const depot = creerDepot(racine, {
      tete: {
        'docs/nouveau.md': [
          '# Nouveau',
          '',
          '## Décision du 23-10-2026 (soir) : tests manquants',
          '',
          'Voir [le lot](guide.md#lot-du-12-12-2026-840-et-841), [la décision](guide.md#d%C3%A9cision-du-12-12-2026-sur-la-vitesse-des-tests),',
          '[l\'annexe](./annexe.md), [l\'accueil](../README.md), [le code](/server/src/petit.ts), [les sources](../server/src/),',
          '[plus bas](#décision-du-23-10-2026-soir--tests-manquants), [un point](annexe.md#point-fixe) et [un site](https://example.invalid/absent.md).',
          '',
        ].join('\n'),
      },
    });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 0, erreurs: 0, avertissements: 0 });
    // Huit liens internes : le site externe n'est pas compté. Un « code 0 » sans lien contrôlé ne prouverait rien.
    assert.ok(resultat.sortie.includes('8 lien(s) interne(s) ajouté(s) contrôlé(s)'), resultat.sortie);
    assert.match(resultat.sortie, /base base, base commune [0-9a-f]{7}, tête [0-9a-f]{7}/);
  });

  it('une espace en fin de ligne est une erreur de « git diff --check » : code 1', () => {
    const depot = creerDepot(racine, { tete: { 'docs/annexe.md': `${BASE['docs/annexe.md']}Ligne avec espace \n` } });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 1, erreurs: 1, avertissements: 0 });
    assert.deepEqual(resultat.erreurs, ['ERREUR git diff --check :']);
    assert.ok(resultat.sortie.includes('docs/annexe.md:5:'), resultat.sortie);
  });

  it('une migration déjà présente sur la base et modifiée est une erreur : code 1', () => {
    const depot = creerDepot(racine, { tete: { [MIGRATION_INITIALE]: 'CREATE TABLE t (id integer, nom text);\n' } });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 1, erreurs: 1, avertissements: 0 });
    assert.deepEqual(resultat.erreurs, [`ERREUR migration déjà présente sur base modifiée (M) : ${MIGRATION_INITIALE}`]);
  });

  it('une migration déjà présente sur la base et supprimée est une erreur : code 1', () => {
    const depot = creerDepot(racine, { tete: { [MIGRATION_INITIALE]: null } });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 1, erreurs: 1, avertissements: 0 });
    assert.deepEqual(resultat.erreurs, [`ERREUR migration déjà présente sur base supprimée (D) : ${MIGRATION_INITIALE}`]);
  });

  it('une migration déjà présente sur la base et renommée est une erreur : code 1', () => {
    const depot = creerDepot(racine, {
      tete: {
        [MIGRATION_INITIALE]: null,
        'server/prisma/migrations/20261201000000_init_renommee/migration.sql': BASE[MIGRATION_INITIALE],
      },
    });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 1, erreurs: 1, avertissements: 0 });
    assert.deepEqual(resultat.erreurs, [`ERREUR migration déjà présente sur base modifiée (R) : ${MIGRATION_INITIALE}`]);
  });

  it('une nouvelle migration ajoutée est permise : code 0', () => {
    const depot = creerDepot(racine, {
      tete: { 'server/prisma/migrations/20261213000000_ajout/migration.sql': 'ALTER TABLE t ADD COLUMN nom text;\n' },
    });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 0, erreurs: 0, avertissements: 0 });
  });

  it('un lien ajouté vers un fichier absent est une erreur, le lien juste de la même ligne non : code 1', () => {
    const depot = creerDepot(racine, {
      tete: { 'docs/annexe.md': `${BASE['docs/annexe.md']}Voir [l'accueil](../README.md) et [l'absent](absent.md).\n` },
    });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 1, erreurs: 1, avertissements: 0 });
    assert.deepEqual(resultat.erreurs, ['ERREUR docs/annexe.md:5 : fichier absent (absent.md)']);
    assert.ok(resultat.sortie.includes('2 lien(s) interne(s) ajouté(s) contrôlé(s)'), resultat.sortie);
  });

  it('un lien ajouté vers une ancre absente d\'un fichier présent est une erreur : code 1', () => {
    const depot = creerDepot(racine, {
      tete: { 'docs/annexe.md': `${BASE['docs/annexe.md']}Voir [le guide](guide.md#titre-absent).\n` },
    });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 1, erreurs: 1, avertissements: 0 });
    assert.deepEqual(resultat.erreurs, ['ERREUR docs/annexe.md:5 : ancre absente (guide.md#titre-absent)']);
  });

  it('un titre renommé alors qu\'un autre fichier non modifié y menait est une erreur (« ancre retirée ») : code 1', () => {
    const depot = creerDepot(racine, {
      tete: {
        'docs/guide.md': BASE['docs/guide.md'].replace(
          '## Décision du 12-12-2026 sur la vitesse des tests',
          '## Décision sur la vitesse des tests',
        ),
      },
    });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 1, erreurs: 1, avertissements: 0 });
    assert.deepEqual(resultat.erreurs, [
      'ERREUR README.md:3 : lien vers une ancre retirée par la PR (docs/guide.md#décision-du-12-12-2026-sur-la-vitesse-des-tests)',
    ]);
  });

  it('un titre renommé auquel aucun lien ne menait, ou dont les liens suivent dans la même PR, passe : code 0', () => {
    const sansLien = creerDepot(racine, {
      tete: { 'docs/guide.md': BASE['docs/guide.md'].replace('## Lot du 12-12-2026 (#840 et #841)', '## Lot du 12-12-2026') },
    });
    verifierBilan(lancerScript(racine, sansLien), { code: 0, erreurs: 0, avertissements: 0 });

    const lienSuivi = creerDepot(racine, {
      tete: {
        'docs/guide.md': BASE['docs/guide.md'].replace(
          '## Décision du 12-12-2026 sur la vitesse des tests',
          '## Décision sur la vitesse des tests',
        ),
        'README.md': BASE['README.md'].replace(
          'docs/guide.md#décision-du-12-12-2026-sur-la-vitesse-des-tests',
          'docs/guide.md#décision-sur-la-vitesse-des-tests',
        ),
      },
    });
    const resultat = lancerScript(racine, lienSuivi);
    verifierBilan(resultat, { code: 0, erreurs: 0, avertissements: 0 });
    assert.ok(resultat.sortie.includes('1 lien(s) interne(s) ajouté(s) contrôlé(s)'), resultat.sortie);
  });

  it('un fichier Markdown supprimé alors qu\'un autre fichier y menait est une erreur : code 1', () => {
    const depot = creerDepot(racine, { tete: { 'docs/annexe.md': null } });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 1, erreurs: 1, avertissements: 0 });
    assert.deepEqual(resultat.erreurs, ['ERREUR README.md:4 : lien vers un fichier retiré par la PR (docs/annexe.md)']);
  });

  it('un fichier Markdown renommé alors qu\'un autre fichier menait à l\'ancien chemin est une erreur : code 1', () => {
    const depot = creerDepot(racine, { tete: { 'docs/annexe.md': null, 'docs/annexes.md': BASE['docs/annexe.md'] } });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 1, erreurs: 1, avertissements: 0 });
    assert.deepEqual(resultat.erreurs, ['ERREUR README.md:4 : lien vers un fichier retiré par la PR (docs/annexe.md)']);
  });

  it('un lien cassé déjà présent sur la base et non touché ne bloque pas, même dans un fichier modifié : code 0', () => {
    // docs/ancien.md:3 mène à inexistant.md depuis la base ; la PR ne change que la ligne 4.
    const depot = creerDepot(racine, {
      tete: { 'docs/ancien.md': BASE['docs/ancien.md'].replace('Fin.', 'Fin, et [l\'accueil](../README.md).') },
    });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 0, erreurs: 0, avertissements: 0 });
    assert.ok(resultat.sortie.includes('1 lien(s) interne(s) ajouté(s) contrôlé(s)'), resultat.sortie);
  });

  it('un lien cassé écrit dans un bloc de code délimité ou un passage de code ne bloque pas : code 0', () => {
    const ajout = [
      '',
      '```md',
      '[cassé](absent-1.md)',
      '# Titre dans le code',
      '```',
      '',
      '~~~',
      '[cassé](absent-2.md#x)',
      '~~~',
      '',
      'Écrire `[cassé](absent-3.md)` en passage de code.',
      '',
    ].join('\n');
    const depot = creerDepot(racine, { tete: { 'docs/annexe.md': `${BASE['docs/annexe.md']}${ajout}` } });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 0, erreurs: 0, avertissements: 0 });
    assert.ok(resultat.sortie.includes('0 lien(s) interne(s) ajouté(s) contrôlé(s)'), resultat.sortie);
  });

  it('un fichier server/src de plus de 800 lignes donne un avertissement, sans bloquer : code 0', () => {
    // 801 lignes : avertissement. 800 lignes (client/src) : rien, la règle dit « dépasse ». Un test de 900 lignes, et un
    // fichier de code trop long supprimé par la PR : rien non plus.
    const depot = creerDepot(racine, {
      tete: {
        'server/src/gros.ts': lignesNumerotees(801),
        'client/src/limite.tsx': lignesNumerotees(800),
        'server/tests/long.test.mjs': lignesNumerotees(900),
        'server/src/ancien-gros.ts': null,
      },
    });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 0, erreurs: 0, avertissements: 1 });
    assert.deepEqual(resultat.avertissements, ['AVERTISSEMENT server/src/gros.ts : 801 lignes (règle permanente 2 : environ 800)']);
  });

  it('un commit de tête qui porte un jeton de saut donne un avertissement, sans bloquer : code 0', () => {
    const depot = creerDepot(racine, {
      tete: { 'server/src/petit.ts': 'export const valeur = 2;\n' },
      message: `Sauvegarde intermédiaire\n\n${JETON}`,
    });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 0, erreurs: 0, avertissements: 1 });
    assert.deepEqual(resultat.avertissements, [
      `AVERTISSEMENT le commit de tête porte ${JETON} : ce push ne lancera aucune série, et une tête sans série n'est pas verte`,
    ]);
  });

  it('un changement non commité donne un avertissement, et seul ce qui est commité est contrôlé', () => {
    const depot = creerDepot(racine, { tete: { 'server/src/petit.ts': 'export const valeur = 2;\n' } });
    // Lien cassé et espace finale, laissés hors commit : ils ne sont pas contrôlés.
    ecrire(depot, { 'docs/annexe.md': `${BASE['docs/annexe.md']}[cassé](absent.md) \n` });
    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 0, erreurs: 0, avertissements: 1 });
    assert.deepEqual(resultat.avertissements, [
      'AVERTISSEMENT la copie de travail a des changements non commités : seul ce qui est commité est contrôlé',
    ]);
  });

  it('une base introuvable rend le contrôle impossible : code 2, sans verdict', () => {
    const depot = creerDepot(racine);
    const resultat = lancerScript(racine, depot, ['--base', 'branche-inexistante']);
    assert.equal(resultat.code, 2, resultat.sortie);
    assert.ok(resultat.sortie.includes('Contrôle avant push impossible : base introuvable : branche-inexistante'), resultat.sortie);
    assert.equal(resultat.sortie.includes('Résultat :'), false);
  });
});

// --- controler() avec une fausse fonction gh (règle 11) ----------------------------------------------------------------

const PR = '42';
const CORPS_CONFORME = 'Variables d\'environnement : aucune ajoutée, modifiée ni retirée.';

// Fausse lecture de l'API GitHub : la PR #42, et les issues données ; toute autre lecture lève, comme `gh api` sur une
// 404. Les chemins lus sont gardés pour vérifier qu'aucune lecture inattendue n'a lieu.
function fauxGh({ titre = 'Lot de test', corps = CORPS_CONFORME, issues = {} } = {}) {
  const appels = [];
  const gh = (chemin) => {
    appels.push(chemin);
    if (chemin === `repos/{owner}/{repo}/pulls/${PR}`) return { number: Number(PR), title: titre, body: corps };
    const issue = /^repos\/\{owner\}\/\{repo\}\/issues\/(\d+)$/.exec(chemin);
    if (issue && Object.hasOwn(issues, issue[1])) return issues[issue[1]];
    throw new Error(`gh: HTTP 404 (${chemin})`);
  };
  return { gh, appels };
}

const ISSUE_OUVERTE = (numero) => ({ number: numero, state: 'open' });
const ISSUE_FERMEE = (numero) => ({ number: numero, state: 'closed' });
const UNE_PR = (numero) => ({ number: numero, state: 'open', pull_request: { merged_at: null } });

describe('Contrôle avant push — contrôle de la PR par controler() (règle 11)', () => {
  let racine;
  let depot;
  const variablesGit = {};
  before(() => {
    racine = mkdtempSync(join(tmpdir(), 'controle-avant-push-test-'));
    depot = creerDepot(racine, { tete: { 'docs/nouveau.md': '# Nouveau\n\nVoir [le guide](guide.md).\n' } });
    // controler() lance git dans ce processus : même configuration neutre que pour les dépôts temporaires.
    for (const [cle, valeur] of Object.entries(environnementGit(racine))) {
      if (cle === 'PATH' || cle === 'HOME' || cle === 'LANG') continue;
      variablesGit[cle] = process.env[cle];
      process.env[cle] = valeur;
    }
  });
  after(() => {
    for (const [cle, valeur] of Object.entries(variablesGit)) {
      if (valeur === undefined) delete process.env[cle];
      else process.env[cle] = valeur;
    }
    if (racine) rmSync(racine, { recursive: true, force: true });
  });

  function controlerDansLeDepot(options) {
    const origine = process.cwd();
    process.chdir(depot);
    try {
      return controler({ base: 'base', ...options });
    } finally {
      process.chdir(origine);
    }
  }

  it('sans numéro de PR, la PR n\'est pas lue et le dépôt propre ne donne ni erreur ni avertissement', () => {
    const { gh, appels } = fauxGh();
    const resultat = controlerDansLeDepot({ gh });
    assert.deepEqual(appels, []);
    assert.deepEqual(resultat.erreurs, []);
    assert.deepEqual(resultat.avertissements, []);
    assert.ok(resultat.infos.includes('1 lien(s) interne(s) ajouté(s) contrôlé(s)'), resultat.infos.join('\n'));
  });

  it('une PR conforme (titre sans jeton, issue ouverte, variables d\'environnement citées) ne donne rien', () => {
    const { gh, appels } = fauxGh({ corps: `Closes #3\n\n${CORPS_CONFORME}`, issues: { 3: ISSUE_OUVERTE(3) } });
    const resultat = controlerDansLeDepot({ pr: PR, gh });
    assert.deepEqual(resultat.erreurs, []);
    assert.deepEqual(resultat.avertissements, []);
    assert.deepEqual(appels, [`repos/{owner}/{repo}/pulls/${PR}`, 'repos/{owner}/{repo}/issues/3']);
  });

  it('un titre de PR qui porte un jeton de saut est une erreur, quelle que soit la casse', () => {
    for (const jeton of JETONS) {
      const { gh } = fauxGh({ titre: `Lot de test ${jeton.toUpperCase()}` });
      const resultat = controlerDansLeDepot({ pr: PR, gh });
      assert.deepEqual(resultat.erreurs, [`le titre de la PR #${PR} porte ${jeton}`]);
    }
  });

  it('« Closes » vers une PR, et non une issue, est une erreur', () => {
    const { gh } = fauxGh({ corps: `Closes #7\n\n${CORPS_CONFORME}`, issues: { 7: UNE_PR(7) } });
    const resultat = controlerDansLeDepot({ pr: PR, gh });
    assert.deepEqual(resultat.erreurs, ['#7, fermée par « Closes » dans le corps de la PR, est une PR et non une issue']);
    assert.deepEqual(resultat.avertissements, []);
  });

  it('« Closes » vers une issue introuvable (la lecture lève) est une erreur', () => {
    const { gh } = fauxGh({ corps: `Fixes #404\n\n${CORPS_CONFORME}` });
    const resultat = controlerDansLeDepot({ pr: PR, gh });
    assert.deepEqual(resultat.erreurs, ['#404, fermée par « Closes » dans le corps de la PR, est introuvable']);
  });

  it('« Closes » vers une issue déjà fermée est un avertissement, et non une erreur', () => {
    const { gh } = fauxGh({ corps: `Resolves: #5\n\n${CORPS_CONFORME}`, issues: { 5: ISSUE_FERMEE(5) } });
    const resultat = controlerDansLeDepot({ pr: PR, gh });
    assert.deepEqual(resultat.erreurs, []);
    assert.deepEqual(resultat.avertissements, ['#5, citée par « Closes », est déjà fermée']);
  });

  it('un corps qui ne dit rien des variables d\'environnement donne un avertissement, un corps absent aussi', () => {
    const attendu = `le corps de la PR #${PR} ne dit rien des variables d'environnement (règle permanente 3 : les lister, ou écrire qu'aucune ne change)`;
    for (const corps of ['Rien à signaler.', null, '']) {
      const { gh } = fauxGh({ corps });
      const resultat = controlerDansLeDepot({ pr: PR, gh });
      assert.deepEqual(resultat.erreurs, [], String(corps));
      assert.deepEqual(resultat.avertissements, [attendu], String(corps));
    }
  });

  it('la mention des variables d\'environnement est reconnue au singulier comme au pluriel, apostrophe droite ou typographique', () => {
    for (const corps of ['Variables d\'environnement : aucune.', 'Variable d’environnement ajoutée : TEST_X.', 'aucune variable d\'environnement ne change']) {
      const { gh } = fauxGh({ corps });
      assert.deepEqual(controlerDansLeDepot({ pr: PR, gh }).avertissements, [], corps);
    }
  });

  it('les issues que GitHub fermera sont listées dans les infos, triées, forme négative comprise', () => {
    const corps = `Closes #12\nCette PR ne ferme pas : Closes #9\nfixes #3\nCloses #12\n\n${CORPS_CONFORME}`;
    const { gh, appels } = fauxGh({ corps, issues: { 3: ISSUE_OUVERTE(3), 9: ISSUE_OUVERTE(9), 12: ISSUE_OUVERTE(12) } });
    const resultat = controlerDansLeDepot({ pr: PR, gh });
    assert.ok(
      resultat.infos.includes('GitHub fermera à la fusion : #3, #9, #12 (relire la phrase qui porte chaque mot-clé)'),
      resultat.infos.join('\n'),
    );
    assert.deepEqual(appels, [
      `repos/{owner}/{repo}/pulls/${PR}`,
      'repos/{owner}/{repo}/issues/3',
      'repos/{owner}/{repo}/issues/9',
      'repos/{owner}/{repo}/issues/12',
    ]);
    assert.deepEqual(resultat.erreurs, []);
  });

  it('toutes les erreurs de la PR sont rendues en un seul passage', () => {
    const { gh } = fauxGh({
      titre: `Lot ${JETON}`,
      corps: 'Closes #7\nCloses #404\nCloses #5',
      issues: { 7: UNE_PR(7), 5: ISSUE_FERMEE(5) },
    });
    const resultat = controlerDansLeDepot({ pr: PR, gh });
    assert.deepEqual(resultat.erreurs, [
      `le titre de la PR #${PR} porte ${JETON}`,
      '#7, fermée par « Closes » dans le corps de la PR, est une PR et non une issue',
      '#404, fermée par « Closes » dans le corps de la PR, est introuvable',
    ]);
    assert.deepEqual(resultat.avertissements, [
      '#5, citée par « Closes », est déjà fermée',
      `le corps de la PR #${PR} ne dit rien des variables d'environnement (règle permanente 3 : les lister, ou écrire qu'aucune ne change)`,
    ]);
  });

  it('une base introuvable fait lever controler()', () => {
    assert.throws(() => controlerDansLeDepot({ base: 'branche-inexistante' }), /base introuvable : branche-inexistante/);
  });
});

// --- Second passage : --tete, index, sous-dossier, choix de la base, lecture des issues --------------------------------
//
// Second cadrage donné par Claude Code après les audits de la PR #873 : ses règles 1 à 5 sont citées « second passage,
// règle N » dans les titres, pour ne pas les confondre avec les règles 1 à 11 ci-dessus.

// Commit propre : un nouveau fichier dont l'unique lien (vers le titre « Guide ») est juste.
const TETE_PROPRE = { 'docs/nouveau.md': '# Nouveau\n\nVoir [le guide](guide.md#guide).\n' };
// Commit cassé : docs/annexe.md:5 ajoute un lien vers un fichier absent et finit par une espace.
const TETE_CASSEE = { 'docs/annexe.md': `${BASE['docs/annexe.md']}Voir [l'absent](absent.md). \n` };
const ERREURS_TETE_CASSEE = ['ERREUR git diff --check :', 'ERREUR docs/annexe.md:5 : fichier absent (absent.md)'];
const AVERTISSEMENT_NON_COMMITE = 'AVERTISSEMENT la copie de travail a des changements non commités : seul ce qui est commité est contrôlé';

// Ajoute à `depot` une branche `nom`, partie de `base`, dont le commit applique `fichiers`, puis revient sur main : HEAD
// et la copie de travail restent ceux de creerDepot. Rend la SHA du commit de la branche.
function ajouterBranche(racine, depot, nom, fichiers, message = `Commit de la branche ${nom}`) {
  lancerGit(racine, depot, ['switch', '-q', '-c', nom, 'base']);
  ecrire(depot, fichiers);
  lancerGit(racine, depot, ['add', '-A']);
  lancerGit(racine, depot, ['commit', '-q', '-m', message]);
  lancerGit(racine, depot, ['switch', '-q', 'main']);
  return lancerGit(racine, depot, ['rev-parse', nom]).trim();
}

const DATE_FICHIER = new Date('2019-01-01T00:00:00Z');
const DATE_INDEX = new Date('2020-01-01T00:00:00Z');

// Met la copie dans un état où un `git status` sans --no-optional-locks réécrirait l'index (vérifié par un témoin dans
// chaque test) : un fichier suivi dont seule la date change, que git rafraîchirait, et l'index daté du passé, pour qu'une
// réécriture se voie à sa date de modification comme à son contenu.
function rendreIndexRafraichissable(depot) {
  utimesSync(join(depot, 'server/src/ancien-gros.ts'), DATE_FICHIER, DATE_FICHIER);
  utimesSync(join(depot, '.git', 'index'), DATE_INDEX, DATE_INDEX);
}

function etatIndex(depot) {
  const chemin = join(depot, '.git', 'index');
  return { modification: statSync(chemin).mtimeMs, contenu: readFileSync(chemin) };
}

// Témoin : un `git status` ordinaire réécrit bien l'index dans cet état ; sans lui, « index inchangé » ne prouverait rien.
// Rend la sortie de ce git status.
function verifierTemoinIndex(racine, depot, avant) {
  const etat = lancerGit(racine, depot, ['status', '--porcelain']);
  assert.notEqual(etatIndex(depot).modification, avant.modification, 'témoin : git status aurait dû réécrire l\'index');
  return etat;
}

// controler() et choisirBase() lancent git dans ce processus : même configuration neutre que pour les dépôts
// temporaires, comme la suite de la règle 11. Rend la fonction qui rétablit l'environnement.
function neutraliserGitDuProcessus(racine) {
  const anciennes = {};
  for (const [cle, valeur] of Object.entries(environnementGit(racine))) {
    if (cle === 'PATH' || cle === 'HOME' || cle === 'LANG') continue;
    anciennes[cle] = process.env[cle];
    process.env[cle] = valeur;
  }
  return () => {
    for (const [cle, valeur] of Object.entries(anciennes)) {
      if (valeur === undefined) delete process.env[cle];
      else process.env[cle] = valeur;
    }
  };
}

function dansLeDepot(depot, fonction) {
  const origine = process.cwd();
  process.chdir(depot);
  try {
    return fonction();
  } finally {
    process.chdir(origine);
  }
}

describe('Contrôle avant push — --tete : le commit contrôlé, sans lire la copie de travail (second passage, règle 1)', () => {
  let racine;
  before(() => {
    racine = mkdtempSync(join(tmpdir(), 'controle-avant-push-test-'));
  });
  after(() => {
    if (racine) rmSync(racine, { recursive: true, force: true });
  });

  it('HEAD propre, --tete sur un commit au lien cassé et à l\'espace finale : c\'est --tete qui est contrôlé, code 1', () => {
    const depot = creerDepot(racine, { tete: TETE_PROPRE });
    const cassee = ajouterBranche(racine, depot, 'cassee', TETE_CASSEE);
    // Témoin : HEAD seul passe ; un code 1 avec --tete ne vient donc pas de HEAD.
    verifierBilan(lancerScript(racine, depot), { code: 0, erreurs: 0, avertissements: 0 });

    const resultat = lancerScript(racine, depot, ['--base', 'base', '--tete', cassee]);
    verifierBilan(resultat, { code: 1, erreurs: 2, avertissements: 0 });
    assert.deepEqual(resultat.erreurs, ERREURS_TETE_CASSEE);
    assert.ok(resultat.sortie.includes('docs/annexe.md:5: trailing whitespace.'), resultat.sortie);
    assert.ok(resultat.sortie.includes(`tête ${cassee.slice(0, 7)}`), resultat.sortie);
  });

  it('HEAD cassé, --tete sur un commit propre : c\'est --tete qui est contrôlé, code 0, ses liens bien relus', () => {
    const depot = creerDepot(racine, { tete: TETE_CASSEE });
    // docs/cible.md et son titre n'existent que dans le commit `propre` : l'arbre et les ancres sont lus dans --tete.
    const propre = ajouterBranche(racine, depot, 'propre', {
      ...TETE_PROPRE,
      'docs/nouveau.md': '# Nouveau\n\nVoir [le guide](guide.md#guide) et [la cible](cible.md#cible).\n',
      'docs/cible.md': '# Cible\n',
    });
    // Témoin : HEAD seul échoue ; un code 0 avec --tete ne vient donc pas de HEAD.
    verifierBilan(lancerScript(racine, depot), { code: 1, erreurs: 2, avertissements: 0 });

    const resultat = lancerScript(racine, depot, ['--base', 'base', '--tete', 'propre']);
    verifierBilan(resultat, { code: 0, erreurs: 0, avertissements: 0 });
    // Les liens de docs/nouveau.md, présent dans le seul commit `propre`, sont relus : ce n'est pas un diff vide qui passe.
    assert.ok(resultat.sortie.includes('2 lien(s) interne(s) ajouté(s) contrôlé(s)'), resultat.sortie);
    assert.ok(resultat.sortie.includes(`tête ${propre.slice(0, 7)}`), resultat.sortie);
  });

  it('avec --tete, un changement non commité ne donne aucun avertissement, et l\'index n\'est pas réécrit', () => {
    const depot = creerDepot(racine, { tete: TETE_PROPRE });
    const sha = lancerGit(racine, depot, ['rev-parse', 'HEAD']).trim();
    // Changement non commité (lien cassé et espace finale) : ni contrôlé ni signalé avec --tete.
    ecrire(depot, TETE_CASSEE);
    rendreIndexRafraichissable(depot);
    const avant = etatIndex(depot);

    const resultat = lancerScript(racine, depot, ['--base', 'base', '--tete', sha]);
    verifierBilan(resultat, { code: 0, erreurs: 0, avertissements: 0 });
    assert.deepEqual(resultat.avertissements, []);
    assert.deepEqual(etatIndex(depot), avant, '.git/index réécrit par le contrôle avec --tete');

    // Témoins : un git status ordinaire réécrirait l'index, et le changement non commité est bien là.
    assert.ok(verifierTemoinIndex(racine, depot, avant).includes(' M docs/annexe.md'));
  });

  it('avec --tete, la migration modifiée, le fichier trop long et le jeton de saut sont lus dans --tete, et non dans HEAD', () => {
    const lourd = { [MIGRATION_INITIALE]: 'CREATE TABLE t (id bigint);\n', 'server/src/gros.ts': lignesNumerotees(801) };
    const messageLourd = `Sauvegarde intermédiaire\n\n${JETON}`;
    const erreursLourd = [`ERREUR migration déjà présente sur base modifiée (M) : ${MIGRATION_INITIALE}`];
    const avertissementsLourd = [
      'AVERTISSEMENT server/src/gros.ts : 801 lignes (règle permanente 2 : environ 800)',
      `AVERTISSEMENT le commit de tête porte ${JETON} : ce push ne lancera aucune série, et une tête sans série n'est pas verte`,
    ];

    // HEAD propre, --tete lourd : tout est relevé.
    const depotA = creerDepot(racine, { tete: TETE_PROPRE });
    ajouterBranche(racine, depotA, 'lourde', lourd, messageLourd);
    const resultatA = lancerScript(racine, depotA, ['--base', 'base', '--tete', 'lourde']);
    verifierBilan(resultatA, { code: 1, erreurs: 1, avertissements: 2 });
    assert.deepEqual(resultatA.erreurs, erreursLourd);
    assert.deepEqual(resultatA.avertissements, avertissementsLourd);

    // HEAD lourd, --tete propre : rien n'est relevé.
    const depotB = creerDepot(racine, { tete: lourd, message: messageLourd });
    ajouterBranche(racine, depotB, 'propre', TETE_PROPRE);
    verifierBilan(lancerScript(racine, depotB), { code: 1, erreurs: 1, avertissements: 2 });
    verifierBilan(lancerScript(racine, depotB, ['--base', 'base', '--tete', 'propre']), { code: 0, erreurs: 0, avertissements: 0 });
  });

  it('avec --tete, la base commune se calcule avec --tete : un défaut ajouté sur la base après le départ de HEAD n\'est pas imputé', () => {
    const depot = creerDepot(racine, { tete: TETE_PROPRE });
    // La base avance (lien cassé et espace finale, sur la base et non dans la PR), puis la PR part de la base avancée.
    lancerGit(racine, depot, ['switch', '-q', 'base']);
    ecrire(depot, TETE_CASSEE);
    lancerGit(racine, depot, ['commit', '-q', '-am', 'La base avance']);
    const pr = ajouterBranche(racine, depot, 'pr', { 'server/src/petit.ts': 'export const valeur = 2;\n' });
    const baseAvancee = lancerGit(racine, depot, ['rev-parse', 'base']).trim();

    const resultat = lancerScript(racine, depot, ['--base', 'base', '--tete', pr]);
    verifierBilan(resultat, { code: 0, erreurs: 0, avertissements: 0 });
    assert.ok(resultat.sortie.includes(`base commune ${baseAvancee.slice(0, 7)}, tête ${pr.slice(0, 7)}`), resultat.sortie);
  });

  it('un --tete inconnu rend le contrôle impossible : code 2, « tête introuvable », sans verdict', () => {
    const depot = creerDepot(racine, { tete: TETE_PROPRE });
    const resultat = lancerScript(racine, depot, ['--base', 'base', '--tete', 'tete-inexistante']);
    assert.equal(resultat.code, 2, resultat.sortie);
    assert.ok(resultat.sortie.includes('Contrôle avant push impossible : tête introuvable : tete-inexistante'), resultat.sortie);
    assert.equal(resultat.sortie.includes('Résultat :'), false);
  });

  it('--tete ou --base sans valeur rendent le contrôle impossible : code 2, sans verdict', () => {
    const depot = creerDepot(racine, { tete: TETE_PROPRE });
    const cas = [
      [['--base', 'base', '--tete'], '--tete attend une référence git'],
      [['--base'], '--base attend une référence git'],
      [['--tete', 'HEAD', '--base'], '--base attend une référence git'],
    ];
    for (const [args, message] of cas) {
      const resultat = lancerScript(racine, depot, args);
      assert.equal(resultat.code, 2, `${args.join(' ')}\n${resultat.sortie}`);
      assert.ok(resultat.sortie.includes(`Contrôle avant push impossible : ${message}`), `${args.join(' ')}\n${resultat.sortie}`);
      assert.equal(resultat.sortie.includes('Résultat :'), false, args.join(' '));
    }
  });
});

describe('Contrôle avant push — l\'état de la copie se lit sans réécrire l\'index (second passage, règle 2)', () => {
  let racine;
  before(() => {
    racine = mkdtempSync(join(tmpdir(), 'controle-avant-push-test-'));
  });
  after(() => {
    if (racine) rmSync(racine, { recursive: true, force: true });
  });

  it('sans --tete, un changement non commité est signalé, et .git/index garde sa date de modification et son contenu', () => {
    const depot = creerDepot(racine, { tete: TETE_PROPRE });
    ecrire(depot, { 'server/src/petit.ts': 'export const valeur = 3;\n' });
    rendreIndexRafraichissable(depot);
    const avant = etatIndex(depot);

    const resultat = lancerScript(racine, depot);
    verifierBilan(resultat, { code: 0, erreurs: 0, avertissements: 1 });
    assert.deepEqual(resultat.avertissements, [AVERTISSEMENT_NON_COMMITE]);
    assert.deepEqual(etatIndex(depot), avant, '.git/index réécrit par la lecture de l\'état de la copie');

    verifierTemoinIndex(racine, depot, avant);
  });
});

describe('Contrôle avant push — lancé depuis un sous-dossier, le contrôle porte sur tout le dépôt (second passage, règle 3)', () => {
  let racine;
  before(() => {
    racine = mkdtempSync(join(tmpdir(), 'controle-avant-push-test-'));
  });
  after(() => {
    if (racine) rmSync(racine, { recursive: true, force: true });
  });

  // Le lien juste vers docs/guide.md prouve aussi que les chemins partent du fichier, et non du dossier courant.
  for (const sousDossier of ['sous/dossier', 'docs']) {
    it(`depuis « ${sousDossier} », un lien cassé ajouté à la racine est relevé : code 1, et non « 0 lien contrôlé »`, () => {
      const depot = creerDepot(racine, {
        tete: { 'README.md': `${BASE['README.md']}Voir [le guide](docs/guide.md) et [l'absent](absent.md).\n` },
      });
      const cwd = join(depot, ...sousDossier.split('/'));
      mkdirSync(cwd, { recursive: true });

      const resultat = lancerScript(racine, cwd);
      verifierBilan(resultat, { code: 1, erreurs: 1, avertissements: 0 });
      assert.deepEqual(resultat.erreurs, ['ERREUR README.md:5 : fichier absent (absent.md)']);
      assert.ok(resultat.sortie.includes('2 lien(s) interne(s) ajouté(s) contrôlé(s)'), resultat.sortie);
    });
  }
});

describe('Contrôle avant push — choix de la base par choisirBase() (second passage, règle 4)', () => {
  let racine;
  let depot;
  let shaBase;
  let shaMain;
  let retablir;
  const ORIGIN_MAIN = 'refs/remotes/origin/main';
  const GITHUB_MAIN = 'refs/remotes/github/main';
  before(() => {
    racine = mkdtempSync(join(tmpdir(), 'controle-avant-push-test-'));
    depot = creerDepot(racine, { tete: TETE_PROPRE });
    shaBase = lancerGit(racine, depot, ['rev-parse', 'base']).trim();
    shaMain = lancerGit(racine, depot, ['rev-parse', 'main']).trim();
    retablir = neutraliserGitDuProcessus(racine);
  });
  after(() => {
    if (retablir) retablir();
    if (racine) rmSync(racine, { recursive: true, force: true });
  });

  // Chaque test pose l'état des deux refs distantes (SHA, ou null pour l'absence) : l'échec d'un test ne fausse pas le
  // suivant.
  const fixerRefs = ({ origin, github }) => {
    for (const [ref, sha] of [[ORIGIN_MAIN, origin], [GITHUB_MAIN, github]]) {
      lancerGit(racine, depot, sha === null ? ['update-ref', '-d', ref] : ['update-ref', ref, sha]);
    }
  };
  const choisir = (demandee) => dansLeDepot(depot, () => choisirBase(demandee));
  const divergentes = (retenue, sha) =>
    `bases habituelles divergentes (${retenue} ${sha.slice(0, 7)}, main ${shaMain.slice(0, 7)}) : ${retenue} retenue ; passer --base pour choisir`;

  it('une base demandée qui existe est retenue sans avertissement, même quand origin/main et main divergent', () => {
    fixerRefs({ origin: shaBase, github: null });
    assert.deepEqual(choisir('base'), { base: 'base', avertissement: null });
    assert.deepEqual(choisir('main'), { base: 'main', avertissement: null });
  });

  it('une base demandée absente lève « base introuvable », sans se rabattre sur origin/main ni main', () => {
    fixerRefs({ origin: shaBase, github: null });
    assert.throws(() => choisir('base-inexistante'), { message: 'base introuvable : base-inexistante' });
  });

  it('sans base demandée, origin/main et main différentes : origin/main retenue, avec un avertissement qui nomme les deux', () => {
    fixerRefs({ origin: shaBase, github: null });
    assert.deepEqual(choisir(null), { base: 'origin/main', avertissement: divergentes('origin/main', shaBase) });
  });

  it('sans base demandée, origin/main et main égales : origin/main retenue, sans avertissement', () => {
    fixerRefs({ origin: shaMain, github: null });
    assert.deepEqual(choisir(null), { base: 'origin/main', avertissement: null });
  });

  it('sans origin/main, github/main est retenue avant main ; sans l\'une ni l\'autre, main', () => {
    fixerRefs({ origin: null, github: shaBase });
    assert.deepEqual(choisir(null), { base: 'github/main', avertissement: divergentes('github/main', shaBase) });
    fixerRefs({ origin: null, github: null });
    assert.deepEqual(choisir(null), { base: 'main', avertissement: null });
  });

  it('sans base demandée ni aucune base habituelle, choisirBase() lève « base introuvable » en les nommant', () => {
    fixerRefs({ origin: null, github: null });
    lancerGit(racine, depot, ['branch', '-m', 'main', 'travail']);
    try {
      assert.throws(() => choisir(null), { message: 'base introuvable : origin/main, github/main, main' });
    } finally {
      lancerGit(racine, depot, ['branch', '-m', 'travail', 'main']);
    }
  });

  it('lancé sans --base, le script rend l\'avertissement des bases divergentes, sans bloquer : code 0', () => {
    fixerRefs({ origin: shaBase, github: null });
    const resultat = lancerScript(racine, depot, []);
    verifierBilan(resultat, { code: 0, erreurs: 0, avertissements: 1 });
    assert.deepEqual(resultat.avertissements, [`AVERTISSEMENT ${divergentes('origin/main', shaBase)}`]);
    assert.ok(resultat.sortie.includes('base origin/main, base commune'), resultat.sortie);
  });
});

// Fausse lecture de l'API GitHub : la PR #42 au corps donné ; une issue de `erreursParIssue` lève l'erreur donnée, les
// autres sont ouvertes.
function ghQuiLeve(corps, erreursParIssue) {
  const appels = [];
  const gh = (chemin) => {
    appels.push(chemin);
    if (chemin === `repos/{owner}/{repo}/pulls/${PR}`) return { number: Number(PR), title: 'Lot de test', body: corps };
    const numero = /^repos\/\{owner\}\/\{repo\}\/issues\/(\d+)$/.exec(chemin)?.[1];
    if (numero === undefined) throw new Error(`lecture inattendue : ${chemin}`);
    if (Object.hasOwn(erreursParIssue, numero)) throw erreursParIssue[numero];
    return ISSUE_OUVERTE(Number(numero));
  };
  return { gh, appels };
}

// Erreur levée comme par execFileSync('gh', …) : message « Command failed: <commande> » suivi de la sortie d'erreur.
function erreurCommandeGh(chemin, sortieErreur) {
  return Object.assign(new Error(`Command failed: gh api ${chemin}\n${sortieErreur}`), { status: 1, stderr: sortieErreur });
}

describe('Contrôle avant push — erreur de lecture d\'une issue fermée par la PR (second passage, règle 5)', () => {
  let racine;
  let depot;
  let retablir;
  before(() => {
    racine = mkdtempSync(join(tmpdir(), 'controle-avant-push-test-'));
    depot = creerDepot(racine, { tete: TETE_PROPRE });
    retablir = neutraliserGitDuProcessus(racine);
  });
  after(() => {
    if (retablir) retablir();
    if (racine) rmSync(racine, { recursive: true, force: true });
  });

  const controlerAvec = (gh) => dansLeDepot(depot, () => controler({ base: 'base', pr: PR, gh }));
  const introuvable = (numero) => `#${numero}, fermée par « Closes » dans le corps de la PR, est introuvable`;
  const illisible = (numero, cause) => `#${numero}, fermée par « Closes » dans le corps de la PR : lecture impossible (${cause})`;

  it('une lecture qui lève « HTTP 404 » ou « Not Found » rend l\'issue introuvable : une erreur par issue', () => {
    const { gh, appels } = ghQuiLeve(`Closes #3\nCloses #4\nCloses #6\n\n${CORPS_CONFORME}`, {
      3: new Error('gh: HTTP 404 (repos/{owner}/{repo}/issues/3)'),
      4: new Error('gh: Not Found'),
      6: erreurCommandeGh('repos/{owner}/{repo}/issues/6', 'gh: Not Found (HTTP 404)\n'),
    });
    const resultat = controlerAvec(gh);
    assert.deepEqual(resultat.erreurs, [introuvable(3), introuvable(4), introuvable(6)]);
    assert.deepEqual(resultat.avertissements, []);
    assert.equal(appels.length, 4, appels.join('\n'));
  });

  it('une autre erreur (HTTP 403, limite de requêtes) donne « lecture impossible » avec la première ligne du message : une erreur', () => {
    const { gh, appels } = ghQuiLeve(`Closes #5\nCloses #8\n\n${CORPS_CONFORME}`, {
      5: new Error('gh: HTTP 403 rate limit exceeded\nRéessayer dans 60 minutes.'),
    });
    const resultat = controlerAvec(gh);
    assert.deepEqual(resultat.erreurs, [illisible(5, 'gh: HTTP 403 rate limit exceeded')]);
    assert.deepEqual(resultat.avertissements, []);
    // L'issue suivante est quand même lue : toutes les erreurs en un seul passage.
    assert.deepEqual(appels, [`repos/{owner}/{repo}/pulls/${PR}`, 'repos/{owner}/{repo}/issues/5', 'repos/{owner}/{repo}/issues/8']);
  });

  it('une erreur HTTP 403 sur l\'issue #404 donne « lecture impossible » : le seul nombre 404 ne vaut pas « HTTP 404 »', () => {
    const { gh } = ghQuiLeve(`Closes #404\n\n${CORPS_CONFORME}`, {
      404: new Error('gh: HTTP 403 rate limit exceeded (repos/{owner}/{repo}/issues/404)'),
    });
    const resultat = controlerAvec(gh);
    assert.deepEqual(resultat.erreurs, [illisible(404, 'gh: HTTP 403 rate limit exceeded (repos/{owner}/{repo}/issues/404)')]);
    assert.deepEqual(resultat.avertissements, []);
  });
});
