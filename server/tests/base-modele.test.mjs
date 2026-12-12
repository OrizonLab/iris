// Tests de l'aide de la base modèle, aides/base-modele.mjs : mesure 3 de la décision de Nelson du 12-12-2026
// (« 1-2-3 Technique (Recommandé) », consignée par #830 : « créer les bases de test depuis une base modèle migrée une
// fois »), cadrage v2 de la mesure 3, point 3, qui intègre le contrôle de cohérence en mode 1 (C3 : équivalence par
// l'empreinte complète ; T1 : empreinte, échec de construction, reprise ; T2 : mutants).
//
// Cas :
//  - équivalence (C3) : une copie du modèle et une base migrée par `prisma migrate deploy` ont la même empreinte complète
//    (aides/empreinte-base.mjs, huit parties), aux seules normalisations admises par le cadrage : `id`, `started_at` et
//    `finished_at` de `_prisma_migrations`, `createdAt` et `updatedAt` des deux lignes posées par les migrations (compte
//    système, `ParametresRemuneration`) ; égalité stricte, horodatages compris, entre deux copies ;
//  - isolement : une écriture dans une copie ne touche ni le modèle ni une autre copie ;
//  - copie sous le verrou (C1) : pendant une copie retenue, le verrou du modèle est tenu par la session qui copie ;
//  - modèle fermé : une connexion au modèle est refusée ; la copie est connectable ;
//  - empreinte (T1, N2) : elle change quand un `migration.sql` change, quand un dossier est ajouté, retiré ou renommé,
//    quand l'aide elle-même, la version du CLI Prisma ou celle du serveur changent ; elle est stable sinon ;
//  - concurrence : trois copies demandées en même temps, par trois connexions, ne construisent qu'un modèle, et toutes
//    réussissent ;
//  - échec de construction (T1) : une migration invalide ne laisse ni modèle ni base de construction, relâche le verrou,
//    et fait échouer l'appel par une erreur (jamais un SKIP) ;
//  - reprise (T1) : une base de construction laissée par un arrêt brutal, encore ouverte, ne bloque pas la construction
//    suivante et elle est supprimée, elle seule (motif exact) ;
//  - noms : un préfixe de modèle (nom de la base de TEST_DATABASE_URL ou option `prefixe`) de plus de 21 octets est
//    refusé par un message qui cite le nom refusé et la limite (le nom de construction, 42 octets de plus, doit tenir en
//    63) ; un nom de plus de 63 octets ou hors de `[a-z0-9_]` est refusé ; rien n'est créé, comme pour les autres gardes
//    (hôte local, base de TEST_DATABASE_URL, base de maintenance) ;
//  - suppression : `supprimerModeles` ne supprime que les modèles du motif exact `<base>_modele_<12 hex>` et leurs bases
//    de construction, chacune sous son verrou ;
//  - constructions orphelines : `supprimerModeles` supprime aussi les bases `<base>_modele_<12 hex>_construction_<8 hex>`
//    laissées par un arrêt brutal, d'une ancienne empreinte comprise, et elles seules ; une construction en cours (verrou
//    tenu par une autre connexion) n'est pas supprimée tant que le verrou est tenu ; celle qui aboutit pendant l'attente
//    donne un modèle, supprimé à son tour ; la liste rendue est celle des bases réellement supprimées.
//
// Mutants de l'aide demandés par le cadrage (T2), joués sur une copie de l'aide hors du dépôt (compte rendu du lot) :
// verrou retiré, `ALLOW_CONNECTIONS false` retiré, renommage avant la fin de `migrate deploy`, empreinte calculée sur les
// seuls noms, copie depuis template1 au lieu du modèle ; et des mutants complémentaires (copie hors du verrou, gardes,
// motifs, relâche du verrou après un échec, parties de l'empreinte, limite du préfixe, motif des constructions élargi,
// constructions supprimées hors du verrou ou sans relecture sous le verrou).
//
// Bases : préfixe propre au fichier, `iris_test_bm_<6 hex>` (« test » comme mot, règle de client/scripts/base-jetable.mjs ;
// suffixe tiré au hasard), d'où ses propres modèles `iris_test_bm_<6 hex>_<cas>_modele_<12 hex>`, jamais ceux de la
// suite ; toutes supprimées à la fin, même en cas d'échec (suppression retentée, #552), et le fichier vérifie qu'il n'en
// reste aucune. Sans TEST_DATABASE_URL, le fichier s'annonce ignoré, comme les autres fichiers à base propre.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { after, before, describe, test } from 'node:test';
import pg from 'pg';
import { CLASSE_VERROU, DOSSIER_MIGRATIONS, DOSSIER_SERVEUR, creerBaseMigree, empreinteMigrations, nomDuModele, supprimerModeles } from './aides/base-modele.mjs';
import { empreinte, memeEmpreinte } from './aides/empreinte-base.mjs';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const TITRE = 'Base modèle des tests serveur : copie équivalente à une base migrée, isolée, construite une fois (mesure 3 du 12-12-2026)';

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const executer = promisify(execFile);
    const PRISMA = resolve(DOSSIER_SERVEUR, 'node_modules/.bin/prisma');
    const SCHEMA = resolve(DOSSIER_SERVEUR, 'prisma/schema.prisma');
    const AIDE = resolve(DOSSIER_SERVEUR, 'tests/aides/base-modele.mjs');
    const source = new URL(TEST_DATABASE_URL);
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const MAINTENANCE = maintenance.toString();
    const BASE_TEST = decodeURIComponent(source.pathname.slice(1));

    // Préfixe propre au fichier ; un préfixe de modèle par cas, pour que chaque cas parte sans modèle quand il le faut.
    const P = `iris_test_bm_${randomBytes(3).toString('hex')}`;
    const PREFIXES = { principal: `${P}_m`, concurrence: `${P}_c`, reprise: `${P}_r`, echec: `${P}_e`, suppression: `${P}_s`, orphelines: `${P}_o` };
    const nomCopie = (cas) => `${P}_${cas}`;
    const DU_FICHIER = new RegExp(`^${P}_`);
    // Bases créées par le fichier hors de son préfixe (leurres), supprimées à la fin avec les autres.
    const horsPrefixe = new Set();
    const temporaires = [];
    const NOMBRE_MIGRATIONS = readdirSync(DOSSIER_MIGRATIONS, { withFileTypes: true }).filter((e) => e.isDirectory()).length;
    // Lignes posées par les migrations (constat du cadrage) : seules normalisées, avec `_prisma_migrations`.
    const COMPTE_SYSTEME = '00000000-0000-4000-8000-000000000001';
    const LIGNES_POSEES = { User: COMPTE_SYSTEME, ParametresRemuneration: 'singleton' };
    const COLONNES_LIGNES_POSEES = ['createdAt', 'updatedAt'];
    const COLONNES_MIGRATIONS = ['id', 'started_at', 'finished_at'];

    let admin;
    let versionServeur;
    const noms = async () => (await admin.query('SELECT datname FROM pg_database ORDER BY datname')).rows.map((r) => r.datname);
    const lister = async (motif) => (await noms()).filter((nom) => motif.test(nom));
    const existe = async (nom) => (await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [nom])).rowCount === 1;
    const urlDe = (nom) => { const url = new URL(source); url.pathname = `/${nom}`; return url.toString(); };
    async function avec(nom, corps) {
      const db = new pg.Client({ connectionString: urlDe(nom) });
      await db.connect();
      try { return await corps(db); } finally { await db.end().catch(() => {}); }
    }
    const empreinteDe = (nom) => avec(nom, empreinte);
    const migrationsDe = (nom) => avec(nom, async (db) => Number((await db.query('SELECT count(*) AS n FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL')).rows[0].n));
    const empreinteCourante = (dossierMigrations = DOSSIER_MIGRATIONS) => empreinteMigrations({ dossierMigrations, versionServeur });
    const modeleDe = (prefixe, dossierMigrations) => nomDuModele(prefixe, empreinteCourante(dossierMigrations));
    const dossierTemporaire = () => { const d = mkdtempSync(join(tmpdir(), 'iris-base-modele-')); temporaires.push(d); return d; };
    const ordre = (cle) => (a, b) => (a[cle] < b[cle] ? -1 : a[cle] > b[cle] ? 1 : 0);
    const sans = (ligne, colonnes) => Object.fromEntries(Object.entries(ligne).filter(([colonne]) => !colonnes.includes(colonne)));

    // Empreinte complète, puis les seules normalisations admises : la partie `migrations` et les données des trois tables
    // concernées sont remplacées par leurs lignes entières, privées des seules colonnes normalisées ; tout le reste est
    // comparé tel quel.
    const empreinteNormalisee = (nom) => avec(nom, async (db) => {
      const e = await empreinte(db);
      const lignes = async (table) => (await db.query(`SELECT to_jsonb(t) AS ligne FROM public.${db.escapeIdentifier(table)} t`)).rows.map((r) => r.ligne);
      const migrations = (await lignes('_prisma_migrations')).map((l) => sans(l, COLONNES_MIGRATIONS)).sort(ordre('migration_name'));
      assert.equal(migrations.length, NOMBRE_MIGRATIONS, `${nom} : une ligne de _prisma_migrations par migration du dépôt`);
      e.migrations = migrations;
      e.donnees._prisma_migrations = { lignes: e.donnees._prisma_migrations.lignes, normalisees: migrations };
      for (const [table, id] of Object.entries(LIGNES_POSEES)) {
        const toutes = await lignes(table);
        assert.ok(toutes.some((l) => l.id === id), `${nom} : ligne ${id} de ${table} posée par les migrations`);
        e.donnees[table] = { lignes: e.donnees[table].lignes, normalisees: toutes.map((l) => (l.id === id ? sans(l, COLONNES_LIGNES_POSEES) : l)).sort(ordre('id')) };
      }
      return e;
    });

    async function supprimer(nom) {
      for (let essai = 1; ; essai += 1) {
        try { await admin.query(`DROP DATABASE IF EXISTS "${nom}" WITH (FORCE)`); return; } catch (erreur) {
          if (essai >= 5) throw erreur;
          await new Promise((r) => setTimeout(r, 500 * essai));
        }
      }
    }
    async function creerVide(nom, { horsDuPrefixe = false } = {}) {
      if (horsDuPrefixe) horsPrefixe.add(nom);
      await admin.query(`CREATE DATABASE "${nom}"`);
    }
    // Verrou du modèle tenu par une autre session ? Une connexion distincte tente de le prendre, puis le rend.
    async function verrouLibre(modele) {
      const autre = new pg.Client({ connectionString: MAINTENANCE });
      await autre.connect();
      try {
        const [{ pris }] = (await autre.query('SELECT pg_try_advisory_lock($1, hashtext($2)) AS pris', [CLASSE_VERROU, modele])).rows;
        if (pris) await autre.query('SELECT pg_advisory_unlock($1, hashtext($2))', [CLASSE_VERROU, modele]);
        return pris;
      } finally { await autre.end().catch(() => {}); }
    }

    before(async () => {
      assert.ok(['127.0.0.1', 'localhost'].includes(source.hostname), 'seul un PostgreSQL local est autorisé');
      assert.ok(!DU_FICHIER.test(BASE_TEST), 'la base de TEST_DATABASE_URL n’est pas du préfixe du fichier');
      admin = new pg.Client({ connectionString: MAINTENANCE });
      await admin.connect();
      versionServeur = (await admin.query('SELECT current_setting(\'server_version_num\') AS v')).rows[0].v;
      assert.deepEqual(await lister(DU_FICHIER), [], 'préfixe du fichier libre');
    });

    after(async () => {
      try {
        for (const prefixe of Object.values(PREFIXES)) await supprimerModeles(admin, prefixe).catch(() => {});
        for (const nom of [...new Set([...(await lister(DU_FICHIER)), ...horsPrefixe])]) await supprimer(nom);
        const restantes = [...(await lister(DU_FICHIER)), ...(await noms()).filter((nom) => horsPrefixe.has(nom))];
        assert.deepEqual(restantes, [], 'aucune base du fichier ne reste');
      } finally {
        await admin.end().catch(() => {});
        for (const dossier of temporaires) rmSync(dossier, { recursive: true, force: true });
      }
    });

    test('équivalence : une copie du modèle a l’empreinte complète d’une base migrée par prisma migrate deploy, aux seuls horodatages posés par la migration près ; deux copies sont identiques, horodatages compris', async () => {
      // Référence : base créée sans option puis migrée, comme chaque fichier le faisait avant la mesure 3.
      const reference = nomCopie('ref');
      await creerVide(reference);
      await executer(PRISMA, ['migrate', 'deploy', '--schema', SCHEMA], { env: { ...process.env, DATABASE_URL: urlDe(reference) }, encoding: 'utf8', timeout: 180_000, maxBuffer: 64 * 1024 * 1024 });
      const modele = modeleDe(PREFIXES.principal);
      assert.equal(await existe(modele), false, 'aucun modèle avant la première copie');
      // Les deux formes de l'administration (N4) : URL de maintenance, puis client connecté.
      const a = await creerBaseMigree(MAINTENANCE, nomCopie('a'), { prefixe: PREFIXES.principal });
      assert.deepEqual(a, { nom: nomCopie('a'), modele, construit: true }, 'première copie : modèle de l’empreinte courante construit');
      const b = await creerBaseMigree(admin, nomCopie('b'), { prefixe: PREFIXES.principal });
      assert.deepEqual(b, { nom: nomCopie('b'), modele, construit: false }, 'seconde copie : modèle réutilisé');
      assert.equal(await migrationsDe(nomCopie('a')), NOMBRE_MIGRATIONS, 'copie : toutes les migrations du dépôt, appliquées');

      const brutes = { reference: await empreinteDe(reference), a: await empreinteDe(nomCopie('a')) };
      // Témoin : sans normalisation, les deux bases diffèrent, et seulement par les parties normalisées.
      assert.notDeepEqual(brutes.a.migrations, brutes.reference.migrations, 'témoin : `_prisma_migrations` diffère avant normalisation');
      for (const partie of ['declencheurs', 'fonctions', 'contraintes', 'index', 'sequences', 'droits']) assert.deepEqual(brutes.a[partie], brutes.reference[partie], `copie contre base migrée, sans normalisation : ${partie}`);
      const tablesNormalisees = ['_prisma_migrations', ...Object.keys(LIGNES_POSEES)];
      assert.deepEqual(Object.keys(brutes.a.donnees).sort(), Object.keys(brutes.reference.donnees).sort(), 'mêmes tables');
      for (const table of Object.keys(brutes.reference.donnees).filter((t) => !tablesNormalisees.includes(t))) {
        assert.deepEqual(brutes.a.donnees[table], brutes.reference.donnees[table], `copie contre base migrée, sans normalisation : données de ${table}`);
      }

      memeEmpreinte(await empreinteNormalisee(nomCopie('a')), await empreinteNormalisee(reference), 'copie du modèle contre base migrée par prisma migrate deploy');
      // Deux copies : égalité stricte, horodatages de la migration compris (figés à la construction du modèle).
      memeEmpreinte(await empreinteDe(nomCopie('b')), brutes.a, 'deux copies du modèle');
    });

    test('isolement : une écriture dans une copie ne touche ni le modèle ni une autre copie', async () => {
      const autreAvant = await empreinteDe(nomCopie('b'));
      const libelle = `TEST isolement mesure 3 ${P}`;
      await avec(nomCopie('a'), async (db) => {
        await db.query('UPDATE "ParametresRemuneration" SET "libelleBaremeReduit" = $1 WHERE "id" = \'singleton\'', [libelle]);
        await db.query('CREATE TABLE "TemoinIsolement" ("x" int)');
        await db.query('INSERT INTO "TemoinIsolement" VALUES (1)');
      });
      // L'écriture a bien eu lieu dans la copie écrite.
      const ecrite = await empreinteDe(nomCopie('a'));
      assert.equal(ecrite.donnees.TemoinIsolement?.lignes, 1, 'la table écrite est dans la copie écrite');
      assert.equal(await avec(nomCopie('a'), async (db) => (await db.query('SELECT "libelleBaremeReduit" AS l FROM "ParametresRemuneration"')).rows[0].l), libelle);
      // L'autre copie est inchangée.
      memeEmpreinte(await empreinteDe(nomCopie('b')), autreAvant, 'autre copie après l’écriture');
      // Le modèle est inchangé : une copie faite après l'écriture a l'empreinte de l'autre copie, sans la table ni la valeur.
      const c = await creerBaseMigree(MAINTENANCE, nomCopie('c'), { prefixe: PREFIXES.principal });
      assert.equal(c.construit, false, 'modèle réutilisé');
      const nouvelle = await empreinteDe(nomCopie('c'));
      assert.equal(nouvelle.donnees.TemoinIsolement, undefined, 'la table écrite dans une copie n’est pas dans le modèle');
      memeEmpreinte(nouvelle, autreAvant, 'copie faite après l’écriture');
    });

    // C1 : la copie se fait sous le même verrou que la construction. Une transaction ouverte qui commente le modèle
    // (COMMENT ON DATABASE prend sur lui un verrou que CREATE DATABASE … TEMPLATE attend) retient la copie en cours : le
    // verrou du modèle doit alors être tenu par la session qui copie.
    test('copie sous le verrou de la construction : pendant la copie, le verrou du modèle reste tenu, puis il est relâché', async () => {
      const modele = modeleDe(PREFIXES.principal);
      const bloqueur = new pg.Client({ connectionString: MAINTENANCE });
      const copieur = new pg.Client({ connectionString: MAINTENANCE });
      await bloqueur.connect();
      await copieur.connect();
      let copie = null;
      // Les deux connexions sont fermées même si une assertion échoue : sinon le fichier ne se terminerait pas.
      try {
        try {
          const [{ pid }] = (await copieur.query('SELECT pg_backend_pid() AS pid')).rows;
          await bloqueur.query('BEGIN');
          await bloqueur.query(`COMMENT ON DATABASE "${modele}" IS 'TEST mesure 3 : copie retenue'`);
          copie = creerBaseMigree(copieur, nomCopie('v1'), { prefixe: PREFIXES.principal });
          copie.catch(() => {});
          let enAttente = false;
          for (const fin = Date.now() + 30_000; !enAttente && Date.now() < fin;) {
            const [etat] = (await admin.query('SELECT wait_event_type AS attente, query FROM pg_stat_activity WHERE pid = $1', [pid])).rows;
            enAttente = etat?.attente === 'Lock' && /^CREATE DATABASE /.test(etat.query);
            if (!enAttente) await new Promise((r) => setTimeout(r, 50));
          }
          assert.ok(enAttente, 'la copie attend le modèle retenu');
          assert.equal(await verrouLibre(modele), false, 'pendant la copie, le verrou du modèle est tenu par la session qui copie');
        } finally {
          await bloqueur.query('ROLLBACK').catch(() => {});
          await bloqueur.end().catch(() => {});
        }
        assert.deepEqual(await copie, { nom: nomCopie('v1'), modele, construit: false });
      } finally {
        await copie?.catch(() => {});
        await copieur.end().catch(() => {});
      }
      assert.equal(await migrationsDe(nomCopie('v1')), NOMBRE_MIGRATIONS, 'copie complète');
      assert.equal(await verrouLibre(modele), true, 'verrou relâché après la copie');
    });

    test('modèle fermé : une connexion au modèle est refusée ; la copie, elle, accepte les connexions', async () => {
      const modele = modeleDe(PREFIXES.principal);
      const { rows } = await admin.query('SELECT datname, datallowconn FROM pg_database WHERE datname = ANY($1) ORDER BY datname', [[modele, nomCopie('a')]]);
      assert.deepEqual(rows, [{ datname: nomCopie('a'), datallowconn: true }, { datname: modele, datallowconn: false }]);
      // 55000 : « database … is not currently accepting connections ».
      await assert.rejects(avec(modele, (db) => db.query('SELECT 1')), (erreur) => {
        assert.equal(erreur.code, '55000', String(erreur));
        return true;
      });
      assert.equal(await avec(nomCopie('a'), async (db) => (await db.query('SELECT current_database() AS base')).rows[0].base), nomCopie('a'));
    });

    test('empreinte : elle change quand un migration.sql change, quand un dossier de migration est ajouté, retiré ou renommé, et avec l’aide, Prisma ou le serveur ; stable sinon', async () => {
      const reelle = empreinteCourante();
      assert.match(reelle, /^[0-9a-f]{12}$/, 'douze caractères hexadécimaux');
      assert.equal(empreinteCourante(), reelle, 'stable d’un calcul à l’autre');
      const racine = dossierTemporaire();
      const migrations = join(racine, 'migrations');
      cpSync(DOSSIER_MIGRATIONS, migrations, { recursive: true });
      assert.equal(empreinteCourante(migrations), reelle, 'copie identique du dossier : même empreinte');
      const dossiers = readdirSync(migrations, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
      assert.equal(dossiers.length, NOMBRE_MIGRATIONS);
      const vues = new Map([[reelle, 'dossier du dépôt']]);
      const nouvelle = (etiquette) => {
        const e = empreinteCourante(migrations);
        assert.match(e, /^[0-9a-f]{12}$/);
        assert.ok(!vues.has(e), `${etiquette} : même empreinte que « ${vues.get(e)} » (${e})`);
        vues.set(e, etiquette);
      };
      const retablie = (etiquette) => assert.equal(empreinteCourante(migrations), reelle, `${etiquette} rétabli : empreinte d’origine`);

      // Contenu d'un migration.sql : ajout, puis un octet changé à longueur égale.
      const sql = join(migrations, dossiers[Math.floor(dossiers.length / 2)], 'migration.sql');
      const original = readFileSync(sql);
      appendFileSync(sql, '\n-- TEST mesure 3\n');
      nouvelle('migration.sql allongé');
      writeFileSync(sql, original);
      retablie('migration.sql');
      const meme = Buffer.from(original);
      meme[meme.length - 1] = meme[meme.length - 1] === 0x20 ? 0x09 : 0x20;
      writeFileSync(sql, meme);
      nouvelle('migration.sql changé à longueur égale');
      writeFileSync(sql, original);
      retablie('migration.sql');

      // Dossier ajouté, retiré, renommé.
      const ajoute = join(migrations, '29991231000000_test_ajout');
      mkdirSync(ajoute);
      writeFileSync(join(ajoute, 'migration.sql'), 'SELECT 1;\n');
      nouvelle('dossier ajouté');
      rmSync(ajoute, { recursive: true });
      retablie('dossier ajouté puis retiré');
      const retire = dossiers[10];
      renameSync(join(migrations, retire), join(racine, retire));
      nouvelle('dossier retiré');
      renameSync(join(racine, retire), join(migrations, retire));
      retablie('dossier retiré puis remis');
      renameSync(join(migrations, retire), join(migrations, `${retire}_renomme`));
      nouvelle('dossier renommé');
      renameSync(join(migrations, `${retire}_renomme`), join(migrations, retire));
      retablie('dossier renommé puis rétabli');

      // Version du serveur.
      assert.notEqual(empreinteMigrations({ dossierMigrations: migrations, versionServeur: String(Number(versionServeur) + 1) }), reelle, 'autre server_version_num');

      // L'aide elle-même et la version du CLI Prisma : copies de l'aide hors du dépôt, avec les modules du serveur.
      const copieAide = async (contenu, versionPrisma) => {
        const serveur = dossierTemporaire();
        mkdirSync(join(serveur, 'tests', 'aides'), { recursive: true });
        writeFileSync(join(serveur, 'tests', 'aides', 'base-modele.mjs'), contenu);
        if (versionPrisma) {
          mkdirSync(join(serveur, 'node_modules', 'prisma'), { recursive: true });
          writeFileSync(join(serveur, 'node_modules', 'prisma', 'package.json'), JSON.stringify({ name: 'prisma', version: versionPrisma }));
          symlinkSync(resolve(DOSSIER_SERVEUR, 'node_modules', 'pg'), join(serveur, 'node_modules', 'pg'), 'dir');
        } else {
          symlinkSync(resolve(DOSSIER_SERVEUR, 'node_modules'), join(serveur, 'node_modules'), 'dir');
        }
        const module = await import(pathToFileURL(join(serveur, 'tests', 'aides', 'base-modele.mjs')).href);
        return module.empreinteMigrations({ dossierMigrations: DOSSIER_MIGRATIONS, versionServeur });
      };
      const texteAide = readFileSync(AIDE, 'utf8');
      const versionPrisma = JSON.parse(readFileSync(resolve(DOSSIER_SERVEUR, 'node_modules/prisma/package.json'), 'utf8')).version;
      assert.equal(await copieAide(texteAide), reelle, 'aide identique, ailleurs : même empreinte');
      assert.notEqual(await copieAide(`${texteAide}// TEST mesure 3\n`), reelle, 'aide changée');
      assert.equal(await copieAide(texteAide, versionPrisma), reelle, 'même version du CLI Prisma : même empreinte');
      assert.notEqual(await copieAide(texteAide, `${versionPrisma}-test`), reelle, 'autre version du CLI Prisma');
    });

    test('concurrence : trois copies demandées en même temps, par trois connexions, ne construisent qu’un modèle, et toutes réussissent', async () => {
      const prefixe = PREFIXES.concurrence;
      const modele = modeleDe(prefixe);
      assert.equal(await existe(modele), false, 'aucun modèle avant les copies');
      const copies = ['k1', 'k2', 'k3'].map(nomCopie);
      const resultats = await Promise.all(copies.map((nom) => creerBaseMigree(MAINTENANCE, nom, { prefixe })));
      assert.deepEqual(resultats.map((r) => r.modele), [modele, modele, modele]);
      assert.equal(resultats.filter((r) => r.construit).length, 1, 'un seul modèle construit');
      assert.deepEqual(await lister(new RegExp(`^${prefixe}_`)), [modele], 'un seul modèle, aucune base de construction restante');
      for (const nom of copies) assert.equal(await migrationsDe(nom), NOMBRE_MIGRATIONS, `${nom} : copie complète`);
      assert.equal(await verrouLibre(modele), true, 'verrou relâché');
    });

    test('échec de construction : une migration invalide ne laisse ni modèle ni base de construction, relâche le verrou, et l’appel échoue par une erreur', async () => {
      const racine = dossierTemporaire();
      const migrations = join(racine, 'prisma', 'migrations');
      cpSync(DOSSIER_MIGRATIONS, migrations, { recursive: true });
      copyFileSync(SCHEMA, join(racine, 'prisma', 'schema.prisma'));
      const invalide = '29991231000000_test_invalide';
      mkdirSync(join(migrations, invalide));
      writeFileSync(join(migrations, invalide, 'migration.sql'), 'CREATE TABLE "TemoinInvalide" (;\n');
      const prefixe = PREFIXES.echec;
      const modele = modeleDe(prefixe, migrations);
      assert.notEqual(modele, modeleDe(prefixe), 'migration ajoutée : autre empreinte, autre modèle');
      // Client connecté : c'est sa session qui tient le verrou ; elle reste ouverte après l'échec.
      await assert.rejects(creerBaseMigree(admin, nomCopie('e1'), { prefixe, dossierMigrations: migrations }), (erreur) => {
        assert.match(`${erreur.message}\n${erreur.stdout ?? ''}\n${erreur.stderr ?? ''}`, new RegExp(invalide), 'l’erreur nomme la migration en échec');
        return true;
      });
      assert.equal(await existe(modele), false, 'aucun modèle');
      assert.deepEqual(await lister(new RegExp(`^${prefixe}_`)), [], 'aucune base de construction');
      assert.equal(await existe(nomCopie('e1')), false, 'aucune copie');
      const { rows } = await admin.query('SELECT count(*)::int AS n FROM pg_locks WHERE locktype = \'advisory\' AND pid = pg_backend_pid()');
      assert.equal(rows[0].n, 0, 'la session de l’appelant ne tient plus aucun verrou consultatif');
      assert.equal(await verrouLibre(modele), true, 'verrou du modèle libre pour une autre session');
    });

    test('reprise : une base de construction laissée par un arrêt brutal, encore ouverte, ne bloque pas la construction suivante ; elle seule est supprimée', async () => {
      const prefixe = PREFIXES.reprise;
      const modele = modeleDe(prefixe);
      const orpheline = `${modele}_construction_${randomBytes(4).toString('hex')}`;
      // Hors du motif exact `<modèle>_construction_<8 hex>` : gardées.
      const leurres = [
        `${modele}_construction_${randomBytes(4).toString('hex').slice(0, 7)}`,
        `${modele}_construction_ABCDEF01`,
        `${prefixe}_modele_${'0'.repeat(12)}_construction_${randomBytes(4).toString('hex')}`,
      ];
      for (const nom of [orpheline, ...leurres]) await creerVide(nom);
      // Arrêt brutal : la construction restée ouverte (une session y est encore connectée).
      const tenante = new pg.Client({ connectionString: urlDe(orpheline) });
      tenante.on('error', () => {});
      await tenante.connect();
      try {
        const r = await creerBaseMigree(MAINTENANCE, nomCopie('r1'), { prefixe });
        assert.deepEqual(r, { nom: nomCopie('r1'), modele, construit: true });
      } finally { await tenante.end().catch(() => {}); }
      assert.equal(await existe(orpheline), false, 'base de construction orpheline supprimée');
      for (const nom of leurres) assert.equal(await existe(nom), true, `${nom} : hors du motif exact, gardée`);
      assert.equal(await migrationsDe(nomCopie('r1')), NOMBRE_MIGRATIONS, 'copie complète');
      assert.deepEqual((await lister(new RegExp(`^${prefixe}_`))).filter((nom) => !leurres.includes(nom)), [modele], 'le modèle seul, sans autre base de construction');
      for (const nom of leurres) await supprimer(nom);
    });

    test('noms : un préfixe de modèle de plus de 21 octets, cité avec la limite, un nom de plus de 63 octets ou hors de [a-z0-9_] sont refusés sans rien créer, comme une base hors des gardes', async () => {
      const empreinteFixe = 'abcdef012345';
      // Limite de 21 octets retenue pour le préfixe (TEST_DATABASE_URL ou option) : `<préfixe>_modele_<12 hex>` en a 20 de
      // plus, le nom de construction `<modèle>_construction_<8 hex>` 42, et ce dernier doit tenir en 63.
      assert.equal(nomDuModele('a'.repeat(21), empreinteFixe), `${'a'.repeat(21)}_modele_${empreinteFixe}`, 'préfixe de 21 octets : admis');
      assert.throws(() => nomDuModele('a'.repeat(22), empreinteFixe), new RegExp(`préfixe du modèle « ${'a'.repeat(22)} » : 22 octets, au plus 21 `));
      // Au-delà de 63 octets aussi, c'est la limite de 21 qui est citée.
      assert.throws(() => nomDuModele('a'.repeat(70), empreinteFixe), /« a{70} » : 70 octets, au plus 21 /);
      // Majuscule, tiret, lettre accentuée, espace, guillemet, préfixe vide.
      for (const prefixe of ['Iris_test', 'iris-test', 'iris_tést', 'iris test', 'iris_test"; DROP DATABASE "x', '']) {
        assert.throws(() => nomDuModele(prefixe, empreinteFixe), /lettres minuscules, chiffres et « _ » seulement/, `préfixe ${JSON.stringify(prefixe)}`);
      }
      const avant = await lister(DU_FICHIER);
      // Appelés l'un après l'autre : chaque refus est attendu avant l'appel suivant.
      const refus = [
        [() => creerBaseMigree(admin, nomCopie('n1'), { prefixe: `${P}_aa` }), new RegExp(`préfixe du modèle \\(option prefixe\\) « ${P}_aa » : 22 octets, au plus 21 `)],
        [() => creerBaseMigree(admin, nomCopie('n9'), { prefixe: `${P}_${'a'.repeat(50)}` }), /70 octets, au plus 21 /],
        // Nom de la base de TEST_DATABASE_URL, préfixe par défaut : 22 octets, refusé par un message qui le cite.
        [() => creerBaseMigree(admin, nomCopie('n10'), { urlTest: urlDe(`${P}_aa`) }), (erreur) => {
          assert.equal(erreur.message, `nom de la base de TEST_DATABASE_URL « ${P}_aa » : 22 octets, au plus 21 (le nom de construction, `
            + `« ${P}_aa_modele_<12 hex>_construction_<8 hex> », doit tenir dans les 63 octets d'un nom PostgreSQL)`);
          return true;
        }],
        [() => creerBaseMigree(admin, nomCopie('n11'), { urlTest: urlDe(`${P}_Ma`) }), /nom de la base de TEST_DATABASE_URL « [^»]+ » : lettres minuscules/],
        [() => creerBaseMigree(admin, nomCopie('n2'), { prefixe: `${P}_Majuscule` }), /lettres minuscules/],
        [() => creerBaseMigree(admin, `${P}_Copie`, { prefixe: PREFIXES.principal }), /lettres minuscules/],
        [() => creerBaseMigree(admin, nomCopie('n3') + 'x'.repeat(50), { prefixe: PREFIXES.principal }), /octets, au plus 63/],
        // Gardes inchangées : base de TEST_DATABASE_URL, modèle, hôte local, base de maintenance.
        [() => creerBaseMigree(admin, BASE_TEST, { prefixe: PREFIXES.principal }), /celle de TEST_DATABASE_URL/],
        [() => creerBaseMigree(admin, modeleDe(PREFIXES.principal), { prefixe: PREFIXES.principal }), /le modèle/],
        [() => creerBaseMigree(MAINTENANCE.replace(source.hostname, 'exemple.invalid'), nomCopie('n4'), { prefixe: PREFIXES.principal }), /PostgreSQL local/],
        [() => creerBaseMigree(new pg.Client({ connectionString: MAINTENANCE.replace(source.hostname, 'exemple.invalid') }), nomCopie('n5'), { prefixe: PREFIXES.principal }), /PostgreSQL local/],
        [() => creerBaseMigree(admin, nomCopie('n6'), { prefixe: PREFIXES.principal, urlTest: TEST_DATABASE_URL.replace(source.hostname, 'exemple.invalid') }), /PostgreSQL local/],
        [() => creerBaseMigree(urlDe(nomCopie('a')), nomCopie('n7'), { prefixe: PREFIXES.principal }), /base « postgres » attendue/],
      ];
      for (const [appel, motif] of refus) await assert.rejects(appel, motif);
      const copieOuverte = new pg.Client({ connectionString: urlDe(nomCopie('a')) });
      await copieOuverte.connect();
      try {
        await assert.rejects(creerBaseMigree(copieOuverte, nomCopie('n8'), { prefixe: PREFIXES.principal }), /base de maintenance « postgres » attendue/);
      } finally { await copieOuverte.end().catch(() => {}); }
      assert.deepEqual(await lister(DU_FICHIER), avant, 'aucune base créée par un appel refusé');
      assert.equal(await existe(modeleDe(PREFIXES.principal)), true, 'le modèle est resté');
      // Base de TEST_DATABASE_URL de 21 octets exactement : admise, son modèle est celui de ce préfixe.
      assert.equal(Buffer.byteLength(PREFIXES.principal), 21);
      const admise = await creerBaseMigree(admin, nomCopie('n21'), { urlTest: urlDe(PREFIXES.principal) });
      assert.deepEqual(admise, { nom: nomCopie('n21'), modele: modeleDe(PREFIXES.principal), construit: false });
      assert.equal(await migrationsDe(nomCopie('n21')), NOMBRE_MIGRATIONS, 'copie complète');
      await supprimer(nomCopie('n21'));
    });

    test('suppression : supprimerModeles ne supprime que les modèles <base>_modele_<12 hex> et leurs bases de construction, chacune sous son verrou', async () => {
      const base = PREFIXES.suppression;
      const hex = (octets) => randomBytes(octets).toString('hex');
      const vrais = [`${base}_modele_${hex(6)}`, `${base}_modele_${hex(6)}`].sort();
      // Base de construction orpheline, sans modèle : supprimée aussi (motif `<modèle>_construction_<8 hex>`).
      const construction = `${base}_modele_${hex(6)}_construction_${hex(4)}`;
      const leurres = [
        `${base}_modele_${hex(6).slice(0, 11)}`,
        `${base}_modele_${hex(6)}0`,
        `${base}_modele_ABCDEF012345`,
        `${base}_modeles_${hex(6)}`,
        `${base}x_modele_${hex(6)}`,
      ];
      const avantBase = `z${base}_modele_${hex(6)}`;
      for (const nom of [...vrais, construction, ...leurres]) await creerVide(nom);
      await creerVide(avantBase, { horsDuPrefixe: true });
      // Le verrou du premier modèle est tenu par une autre session : la suppression l'attend.
      const tenante = new pg.Client({ connectionString: MAINTENANCE });
      await tenante.connect();
      let rendu = null;
      try {
        await tenante.query('SELECT pg_advisory_lock($1, hashtext($2))', [CLASSE_VERROU, vrais[0]]);
        const suppression = supprimerModeles(MAINTENANCE, base).then((r) => { rendu = r; return r; });
        await new Promise((r) => setTimeout(r, 750));
        assert.equal(rendu, null, 'la suppression attend le verrou du modèle');
        assert.equal(await existe(vrais[0]), true, 'modèle verrouillé : pas encore supprimé');
        await tenante.query('SELECT pg_advisory_unlock($1, hashtext($2))', [CLASSE_VERROU, vrais[0]]);
        assert.deepEqual(await suppression, [...vrais, construction].sort(), 'rend les bases supprimées');
      } finally { await tenante.end().catch(() => {}); }
      for (const nom of [...vrais, construction]) assert.equal(await existe(nom), false, `${nom} supprimé`);
      for (const nom of [...leurres, avantBase]) assert.equal(await existe(nom), true, `${nom} : hors du motif exact, gardé`);
      // Un motif invalide est refusé sans rien supprimer.
      for (const motif of [`${base}.*`, '', `${base}_modele_%`, 'Iris_Test']) await assert.rejects(supprimerModeles(admin, motif), /lettres minuscules/);
      await assert.rejects(supprimerModeles(admin, `${base}a`), new RegExp(`base des modèles « ${base}a » : 22 octets, au plus 21 `));
      assert.deepEqual(await supprimerModeles(admin, base), [], 'plus aucun modèle de cette base');
      for (const nom of [...leurres, avantBase]) assert.equal(await existe(nom), true, `${nom} gardé`);
      for (const nom of [...leurres, avantBase]) await supprimer(nom);
    });

    // Retouche de la mesure 3 demandée par Claude Code : supprimerModeles supprime aussi les bases de construction
    // orphelines, au motif exact `<base>_modele_<12 hex>_construction_<8 hex>`, sous le verrou du modèle dont elles portent
    // le nom, pour qu'aucune construction en cours ne puisse être supprimée.
    test('constructions orphelines : supprimerModeles les supprime, d’une ancienne empreinte comprise, et elles seules ; une construction en cours n’est pas supprimée tant que son verrou est tenu', async () => {
      const base = PREFIXES.orphelines;
      const hex = (octets) => randomBytes(octets).toString('hex');
      const modeleCommencantPar = (chiffre) => `${base}_modele_${chiffre}${hex(6).slice(1)}`;
      const constructionDe = (modele) => `${modele}_construction_${hex(4)}`;
      // Modèle de l'empreinte courante et une construction orpheline du même modèle.
      const courant = modeleDe(base);
      const orphelineCourante = constructionDe(courant);
      // Orpheline d'une ancienne empreinte (son modèle n'existe plus), encore ouverte : arrêt brutal.
      const ancien = modeleCommencantPar('0');
      assert.notEqual(ancien, courant);
      const orphelineAncienne = constructionDe(ancien);
      // Deux constructions en cours, verrou de leur modèle tenu par une autre connexion : l'une aboutit pendant l'attente
      // (renommée en modèle, comme le fait l'aide), l'autre reste en cours tant que son verrou est tenu.
      const aboutie = modeleCommencantPar('e');
      const constructionAboutie = constructionDe(aboutie);
      const enCours = modeleCommencantPar('f');
      const constructionEnCours = constructionDe(enCours);
      // Hors du motif exact : gardées. Toutes tiennent en 63 octets (préfixe de 21 octets, aucune troncature).
      const voisines = [
        `${courant}_construction_${hex(4).slice(0, 7)}`,
        `${courant}_construction_ABCDEF01`,
        `${courant}_construction_${hex(4).slice(0, 7)}g`,
        `${base}_modele_${hex(6).slice(0, 11)}_construction_${hex(4)}`,
        `${courant}_constructio_${hex(4)}`,
      ];
      for (const nom of [courant, orphelineCourante, orphelineAncienne, constructionAboutie, constructionEnCours, ...voisines]) {
        assert.ok(Buffer.byteLength(nom) <= 63, `${nom} : 63 octets au plus`);
        await creerVide(nom);
      }
      const ouverte = new pg.Client({ connectionString: urlDe(orphelineAncienne) });
      ouverte.on('error', () => {});
      await ouverte.connect();
      const tenante = new pg.Client({ connectionString: MAINTENANCE });
      await tenante.connect();
      const verrou = (fonction, modele) => tenante.query(`SELECT ${fonction}($1, hashtext($2)) AS ok`, [CLASSE_VERROU, modele]);
      const attendre = async (condition, quoi) => {
        for (let essai = 0; essai < 100; essai += 1) { if (await condition()) return; await new Promise((r) => setTimeout(r, 100)); }
        assert.fail(`${quoi} : toujours pas après 10 s`);
      };
      let rendu = null;
      let suppression = null;
      try {
        await verrou('pg_advisory_lock', aboutie);
        await verrou('pg_advisory_lock', enCours);
        suppression = supprimerModeles(MAINTENANCE, base).then((r) => { rendu = r; return r; });
        await new Promise((r) => setTimeout(r, 750));
        assert.equal(rendu, null, 'la suppression attend le verrou des constructions en cours');
        assert.equal(await existe(constructionAboutie), true, 'construction en cours : pas supprimée tant que son verrou est tenu');
        assert.equal(await existe(constructionEnCours), true, 'construction en cours : pas supprimée tant que son verrou est tenu');
        // La première aboutit : renommée en modèle sous son verrou, puis le verrou est relâché.
        await tenante.query(`ALTER DATABASE "${constructionAboutie}" ALLOW_CONNECTIONS false`);
        await tenante.query(`ALTER DATABASE "${constructionAboutie}" RENAME TO "${aboutie}"`);
        assert.equal((await verrou('pg_advisory_unlock', aboutie)).rows[0].ok, true);
        await attendre(async () => !(await existe(aboutie)), `modèle ${aboutie} issu de la construction aboutie supprimé`);
        // L'autre est toujours en cours : son verrou est tenu, elle reste.
        await new Promise((r) => setTimeout(r, 750));
        assert.equal(rendu, null, 'la suppression attend toujours le verrou de la construction en cours');
        assert.equal(await existe(constructionEnCours), true, 'construction en cours : toujours pas supprimée');
        assert.equal((await verrou('pg_advisory_unlock', enCours)).rows[0].ok, true);
        assert.deepEqual(await suppression, [courant, orphelineCourante, orphelineAncienne, aboutie, constructionEnCours].sort(),
          'rend les bases réellement supprimées : le modèle issu de la construction aboutie, et non son ancien nom');
      } finally {
        // Verrous relâchés par la fin de la session, puis l'appel attendu, même après un échec : aucune connexion ne reste.
        await tenante.end().catch(() => {});
        await suppression?.catch(() => {});
        await ouverte.end().catch(() => {});
      }
      for (const nom of [courant, orphelineCourante, orphelineAncienne, aboutie, constructionAboutie, constructionEnCours]) {
        assert.equal(await existe(nom), false, `${nom} supprimée`);
      }
      for (const nom of voisines) assert.equal(await existe(nom), true, `${nom} : hors du motif exact, gardée`);
      assert.deepEqual(await supprimerModeles(admin, base), [], 'plus rien à supprimer pour cette base');
      for (const nom of voisines) assert.equal(await existe(nom), true, `${nom} gardée`);
      for (const nom of voisines) await supprimer(nom);
    });
  });
}
