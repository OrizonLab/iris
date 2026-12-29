// Lot (i), retrait en base des anciennes règles générales de rémunération (M8 du cadrage d'I-2, version 2, sur #1080 ; annoncé à
// l'écran par le sous-lot I-3d, #1118). Migration 20261229080000_retrait_regles_generales_remuneration : DROP des colonnes
// baremeStandard, baremeReduit, objectifCaMensuel, primeObjectifCa, objectifMargeMensuel, primeObjectifMarge et
// primeSuiviAdministratif de ParametresRemuneration ; restent le libellé du barème réduit, le fait générateur, le jour de coupure
// et le commercial obligatoire pour signer. Règle 4 de la méthode : aucune donnée réelle, les valeurs retirées ne sont pas
// reprises ; les entrées du journal REMUNERATION qui les citent gardent leurs instantanés.
//
// Remplace les deux tests du bloc « Lot P0 : règles de rémunération sans valeurs de société » d'api.test.mjs, qui rejouaient la
// migration 20261021090000 (valeurs de société vidées) sur des colonnes désormais retirées.
//
// Jouée sur une base jetable distincte, créée et supprimée ici (TEST_DATABASE_URL ne sert que de connexion administrative) :
//  - avant elle : la ligne des réglages porte des barèmes, objectifs et primes non nuls, un libellé saisi, un fait générateur, un
//    jour de coupure et le commercial obligatoire désactivé ; une entrée REMUNERATION d'avant cite les barèmes et les primes ; un
//    plan commercial porte une version à venir, aux colonnes de mêmes noms (VersionPlanCommercial) ;
//  - après elle : les sept colonnes n'existent plus ; tout le reste de la base, ligne des réglages comprise (ces colonnes
//    écartées), est identique, octet pour octet (empreinte de chaque table) ; l'entrée d'avant et la version du plan sont relues
//    telles quelles.
// Lectures écartées : une colonne oubliée (DROP partiel) ; une colonne gardée retirée par erreur ; une valeur gardée réécrite (libellé
// remis au défaut, réglages des commissions vidés, commercial obligatoire réactivé) ; un journal réécrit ou purgé des anciens
// champs ; les colonnes de même nom des versions des plans touchées.
// Sans TEST_DATABASE_URL, le test s'annonce ignoré, comme les autres tests de migration : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';

const adminUrl = process.env.TEST_DATABASE_URL;
const prismaDir = resolve(dirname(fileURLToPath(import.meta.url)), '../prisma');
const MIGRATION = '20261229080000_retrait_regles_generales_remuneration';
const MIGRATION_PRECEDENTE = '20261228160000_complements_commissions';
const TITRE = 'Migration 20261229080000_retrait_regles_generales_remuneration : anciennes règles générales retirées de ParametresRemuneration, libellé et réglages des commissions conservés, rien d’autre réécrit';
const COLONNES_RETIREES = ['baremeStandard', 'baremeReduit', 'objectifCaMensuel', 'primeObjectifCa', 'objectifMargeMensuel', 'primeObjectifMarge', 'primeSuiviAdministratif'];
const COLONNES_GARDEES = ['commercialObligatoireDevis', 'commissionFaitGenerateur', 'commissionJourCoupure', 'createdAt', 'id', 'libelleBaremeReduit', 'updatedAt'];

if (!adminUrl) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const url = new URL(adminUrl);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs), suffixe tiré au hasard.
    const base = `iris_test_retrait_regles_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const maintenance = new URL(url);
    maintenance.pathname = '/postgres';
    const cible = new URL(url);
    cible.pathname = `/${base}`;
    const admin = new pg.Client({ connectionString: maintenance.toString() });
    const dossier = mkdtempSync(join(tmpdir(), 'iris-retrait-regles-'));
    const schema = join(dossier, 'schema.prisma');
    const migrations = join(dossier, 'migrations');
    let creee = false;
    let db = null;
    const ids = { auteur: randomUUID(), entree: randomUUID(), plan: randomUUID(), version: randomUUID() };
    let etatAvant = null;
    let colonnesAvant = null;
    let etatApres = null;
    let colonnesApres = null;
    let appliquee = null;
    const deploy = () => execFileSync(resolve(prismaDir, '../node_modules/.bin/prisma'), ['migrate', 'deploy', '--schema', schema], {
      env: { ...process.env, DATABASE_URL: cible.toString() }, encoding: 'utf8', stdio: 'pipe', timeout: 180_000,
    });
    // Empreinte de toute la base (hors historique des migrations) : nombre de lignes et contenu de chaque table ; les colonnes
    // retirées sont écartées de la ligne des réglages, avant comme après (to_jsonb(x) - colonne, sans effet sur une colonne absente).
    const empreinte = async () => {
      const tables = (await db.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`)).rows.map((r) => r.tablename);
      assert.ok(['ParametresRemuneration', 'JournalAdministration', 'PlanCommercial', 'VersionPlanCommercial'].every((t) => tables.includes(t)) && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
      const sql = tables.map((t) => {
        const ligne = `(to_jsonb(x)${t === 'ParametresRemuneration' ? COLONNES_RETIREES.map((c) => ` - '${c}'`).join('') : ''})`;
        return `SELECT '${t}' AS t, count(*)::int AS n, md5(coalesce(string_agg(${ligne}::text, '|' ORDER BY ${ligne}::text), '')) AS h FROM "${t}" x`;
      }).join(' UNION ALL ');
      return Object.fromEntries((await db.query(sql)).rows.map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const colonnes = async () => (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ParametresRemuneration' ORDER BY column_name`)).rows.map((r) => r.column_name);
    // Valeurs d'avant, toutes distinctes des valeurs par défaut des colonnes gardées (libellé « Barème réduit », réglages vides,
    // commercial obligatoire activé) et non nulles pour les colonnes retirées.
    const AVANT = {
      baremeStandard: [{ plafond: 20000, taux: 16 }, { plafond: null, taux: 25 }], baremeReduit: [{ plafond: null, taux: 12.5 }],
      objectifCaMensuel: '70000.00', primeObjectifCa: '450.00', objectifMargeMensuel: '17000.00', primeObjectifMarge: '0.01', primeSuiviAdministratif: '250.00',
      libelleBaremeReduit: 'TEST Libellé saisi avant le retrait', commissionFaitGenerateur: 'FIN_TRAVAUX', commissionJourCoupure: 20, commercialObligatoireDevis: false,
    };
    // Entrée REMUNERATION d'avant le lot, telle que l'ancienne route l'écrivait (barèmes en tranches, montants en nombres).
    const ENTREE_AVANT = {
      avant: { baremeStandard: [], objectifCaMensuel: 0, primeSuiviAdministratif: 0 },
      apres: { baremeStandard: AVANT.baremeStandard, objectifCaMensuel: 70000, primeSuiviAdministratif: 250 },
    };
    const VERSION = { baremeStandard: [{ plafond: null, taux: 5 }], baremeReduit: [{ plafond: 1000, taux: 2 }], objectifCaMensuel: '1111.11', primeSuiviAdministratif: '33.00' };

    before(async () => {
      assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname), 'seul un PostgreSQL local est autorisé');
      assert.notEqual(url.pathname.slice(1), base);
      await admin.connect();
      await admin.query(`CREATE DATABASE "${base}"`);
      creee = true;
      // 1. Base d'avant le lot : toutes les migrations du dépôt jusqu'à la précédente.
      copyFileSync(join(prismaDir, 'schema.prisma'), schema);
      mkdirSync(migrations);
      copyFileSync(join(prismaDir, 'migrations/migration_lock.toml'), join(migrations, 'migration_lock.toml'));
      const toutes = readdirSync(join(prismaDir, 'migrations')).filter((nom) => nom !== 'migration_lock.toml').sort();
      assert.ok(toutes.includes(MIGRATION) && toutes.indexOf(MIGRATION_PRECEDENTE) === toutes.indexOf(MIGRATION) - 1, 'la migration du lot suit immédiatement celle des compléments de commissions (I-3b)');
      for (const nom of toutes.filter((n) => n < MIGRATION)) cpSync(join(prismaDir, 'migrations', nom), join(migrations, nom), { recursive: true });
      deploy();
      db = new pg.Client({ connectionString: cible.toString() });
      await db.connect();
      // 2. Données d'avant : la ligne des réglages (posée par la migration 20260904210000), un auteur, une entrée REMUNERATION qui
      // cite les barèmes et les primes, un plan et sa version à venir (garde : au plus tôt le lendemain du jour de la société).
      await db.query(`UPDATE "ParametresRemuneration" SET "baremeStandard" = $1::jsonb, "baremeReduit" = $2::jsonb, "objectifCaMensuel" = $3, "primeObjectifCa" = $4,
        "objectifMargeMensuel" = $5, "primeObjectifMarge" = $6, "primeSuiviAdministratif" = $7, "libelleBaremeReduit" = $8, "commissionFaitGenerateur" = $9,
        "commissionJourCoupure" = $10, "commercialObligatoireDevis" = $11, "updatedAt" = now() WHERE "id" = 'singleton'`,
      [JSON.stringify(AVANT.baremeStandard), JSON.stringify(AVANT.baremeReduit), AVANT.objectifCaMensuel, AVANT.primeObjectifCa, AVANT.objectifMargeMensuel, AVANT.primeObjectifMarge,
        AVANT.primeSuiviAdministratif, AVANT.libelleBaremeReduit, AVANT.commissionFaitGenerateur, AVANT.commissionJourCoupure, AVANT.commercialObligatoireDevis]);
      const ligne = (await db.query(`SELECT "libelleBaremeReduit", "objectifCaMensuel"::text AS ca, "commissionJourCoupure" AS jour FROM "ParametresRemuneration" WHERE "id" = 'singleton'`)).rows;
      assert.deepEqual(ligne, [{ libelleBaremeReduit: AVANT.libelleBaremeReduit, ca: AVANT.objectifCaMensuel, jour: AVANT.commissionJourCoupure }], 'ligne des réglages d’avant posée');
      await db.query(`INSERT INTO "User" ("id", "email", "name", "role", "updatedAt") VALUES ($1, $2, 'TEST Auteur retrait des règles', 'SUPERADMIN', now())`, [ids.auteur, `retrait-regles.${ids.auteur}@iris.test`]);
      await db.query(`INSERT INTO "JournalAdministration" ("id", "domaine", "type", "action", "avant", "apres", "auteurId", "auteurNom") VALUES ($1, 'REGLAGES', 'REMUNERATION', 'MODIFICATION', $2::jsonb, $3::jsonb, $4, 'TEST Auteur retrait des règles')`,
        [ids.entree, JSON.stringify(ENTREE_AVANT.avant), JSON.stringify(ENTREE_AVANT.apres), ids.auteur]);
      await db.query(`INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, 'TEST Plan d’avant le retrait', $2, now())`, [ids.plan, ids.auteur]);
      await db.query(`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeSuiviAdministratif", "createdById")
        VALUES ($1, $2, "jour_plans_commerciaux"() + 1, $3::jsonb, $4::jsonb, $5, $6, $7)`, [ids.version, ids.plan, JSON.stringify(VERSION.baremeStandard), JSON.stringify(VERSION.baremeReduit), VERSION.objectifCaMensuel, VERSION.primeSuiviAdministratif, ids.auteur]);
      etatAvant = await empreinte();
      colonnesAvant = await colonnes();
      // 3. La migration du lot, seule.
      cpSync(join(prismaDir, 'migrations', MIGRATION), join(migrations, MIGRATION), { recursive: true });
      deploy();
      etatApres = await empreinte();
      colonnesApres = await colonnes();
      appliquee = (await db.query(`SELECT "migration_name", "finished_at" IS NOT NULL AS finie, "rolled_back_at" IS NULL AS gardee FROM "_prisma_migrations" WHERE "migration_name" = $1`, [MIGRATION])).rows;
    });

    after(async () => {
      if (db) await db.end().catch(() => {});
      try {
        if (creee) await admin.query(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`);
      } finally {
        await admin.end().catch(() => {});
        rmSync(dossier, { recursive: true, force: true });
      }
    });

    test('les sept colonnes des anciennes règles générales, présentes avant, n’existent plus après la migration ; restent le libellé du barème réduit, le fait générateur, le jour de coupure, le commercial obligatoire et les colonnes techniques', () => {
      assert.deepEqual(appliquee, [{ migration_name: MIGRATION, finie: true, gardee: true }], 'migration appliquée');
      assert.deepEqual(COLONNES_RETIREES.filter((c) => !colonnesAvant.includes(c)), [], 'colonnes présentes avant la migration (témoin)');
      assert.deepEqual(colonnesApres.filter((c) => COLONNES_RETIREES.includes(c)), [], 'colonnes retirées');
      assert.deepEqual(colonnesApres, COLONNES_GARDEES, 'colonnes restantes');
    });

    test('rien d’autre n’est réécrit : libellé saisi, fait générateur, jour de coupure et commercial obligatoire désactivé gardés, horodatages compris ; toute autre table identique, octet pour octet', async () => {
      assert.ok(etatAvant && etatApres, 'états relevés autour de la migration');
      const changees = Object.keys({ ...etatAvant, ...etatApres }).filter((t) => etatAvant[t] !== etatApres[t]).sort();
      assert.deepEqual(changees, [], 'aucune ligne réécrite par la migration');
      const ligne = (await db.query(`SELECT "libelleBaremeReduit", "commissionFaitGenerateur", "commissionJourCoupure", "commercialObligatoireDevis" FROM "ParametresRemuneration"`)).rows;
      assert.deepEqual(ligne, [{
        libelleBaremeReduit: AVANT.libelleBaremeReduit, commissionFaitGenerateur: AVANT.commissionFaitGenerateur,
        commissionJourCoupure: AVANT.commissionJourCoupure, commercialObligatoireDevis: AVANT.commercialObligatoireDevis,
      }], 'réglages gardés (et non remis à leurs valeurs par défaut)');
    });

    test('l’entrée REMUNERATION d’avant garde ses instantanés (barèmes et primes cités), et la version du plan commercial garde ses colonnes de mêmes noms', async () => {
      const entree = (await db.query('SELECT "type", "action", "avant", "apres", "auteurId" FROM "JournalAdministration" WHERE "id" = $1', [ids.entree])).rows;
      assert.deepEqual(entree, [{ type: 'REMUNERATION', action: 'MODIFICATION', avant: ENTREE_AVANT.avant, apres: ENTREE_AVANT.apres, auteurId: ids.auteur }]);
      const version = (await db.query('SELECT "baremeStandard", "baremeReduit", "objectifCaMensuel"::text AS ca, "primeSuiviAdministratif"::text AS suivi FROM "VersionPlanCommercial" WHERE "id" = $1', [ids.version])).rows;
      assert.deepEqual(version, [{ baremeStandard: VERSION.baremeStandard, baremeReduit: VERSION.baremeReduit, ca: VERSION.objectifCaMensuel, suivi: VERSION.primeSuiviAdministratif }]);
      const colonnesVersion = (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'VersionPlanCommercial' AND column_name = ANY($1::text[]) ORDER BY column_name`, [COLONNES_RETIREES])).rows.map((r) => r.column_name);
      assert.deepEqual(colonnesVersion, [...COLONNES_RETIREES].sort(), 'colonnes de mêmes noms des versions des plans gardées');
    });
  });
}
