// Migration 20261205120000_journal_clients sur une base existante (lot « Journal des clients », réponse 3 de Nelson du
// 05-12-2026 ; T3 de l'audit des droits de #780 ; règle 4 de la méthode : aucune reprise). Base jetable distincte, créée et
// supprimée par le test (TEST_DATABASE_URL ne sert que de connexion administrative), migrée par étapes :
//  - jusqu'à la migration du lot exclue : une entrée du journal sur chacun des quatre parents existants (chantier,
//    intervention, contrat de maintenance, contrat récurrent) et deux fiches client, l'une déjà désactivée ;
//  - la migration du lot : aucune ligne de la base n'est modifiée (empreinte de chaque table ; seule la clé `clientId`
//    des entrées du journal, nouvelle et nulle, est mise à part), aucune entrée n'est écrite pour la fiche déjà
//    désactivée, et `_prisma_migrations` ne gagne que la ligne du lot ;
//  - les contraintes du lot sont validées sur les lignes existantes ; aucune clé étrangère ne lie le journal à la fiche ;
//    les gardes d'ajout seul et l'horodatage par la base restent en place.
// Mutants écartés : une migration qui reprendrait les fiches déjà désactivées (entrée écrite) ou réécrirait une ligne ;
// des contraintes posées NOT VALID ; une clé étrangère vers la fiche ; un déclencheur du journal retiré.
// Sans TEST_DATABASE_URL, le test s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import pg from 'pg';

const adminUrl = process.env.TEST_DATABASE_URL;
const prismaDir = resolve(dirname(fileURLToPath(import.meta.url)), '../prisma');
const migration = '20261205120000_journal_clients';

// Empreinte de toute la base : pour chaque table du schéma public (hors `_prisma_migrations`, relue à part), le nombre de
// lignes et l'empreinte md5 de leurs to_jsonb triés ; pour le journal, sans la clé `clientId`, que la migration ajoute.
async function empreinte(db) {
  const tables = (await db.query(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname <> '_prisma_migrations' ORDER BY c.relname`)).rows.map((r) => r.relname);
  const resultat = {};
  for (const table of tables) {
    const ligne = table === 'JournalSaisieChantier' ? `(to_jsonb(t) - 'clientId')` : 'to_jsonb(t)';
    const { rows: [r] } = await db.query(`SELECT count(*)::int AS lignes, md5(coalesce(string_agg(${ligne}::text, E'\\n' ORDER BY ${ligne}::text), '')) AS md5 FROM ${db.escapeIdentifier(table)} t`);
    resultat[table] = r;
  }
  return resultat;
}
const migrationsAppliquees = async (db) => (await db.query('SELECT to_jsonb(m) AS ligne FROM "_prisma_migrations" m ORDER BY m."migration_name"')).rows.map((r) => r.ligne);

test('migration du journal des clients sur une base existante : aucune ligne modifiée ni reprise (aucune entrée pour une fiche déjà désactivée), contraintes du lot validées, aucune clé étrangère vers la fiche, gardes du journal en place', { skip: !adminUrl && 'TEST_DATABASE_URL requis' }, async () => {
  const url = new URL(adminUrl);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname), 'seul PostgreSQL local est autorisé');
  // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
  const base = `iris_test_journal_clients_migration_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  assert.notEqual(url.pathname.slice(1), base);
  const maintenance = new URL(url);
  maintenance.pathname = '/postgres';
  url.pathname = `/${base}`;
  const admin = new pg.Client({ connectionString: maintenance.toString() });
  const dir = mkdtempSync(join(tmpdir(), 'iris-journal-clients-migration-'));
  const schema = join(dir, 'schema.prisma');
  const migrations = join(dir, 'migrations');
  let creee = false;
  let db;
  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${base}"`);
    creee = true;
    copyFileSync(join(prismaDir, 'schema.prisma'), schema);
    mkdirSync(migrations);
    copyFileSync(join(prismaDir, 'migrations/migration_lock.toml'), join(migrations, 'migration_lock.toml'));
    const toutes = readdirSync(join(prismaDir, 'migrations')).filter((nom) => nom !== 'migration_lock.toml').sort();
    assert.ok(toutes.includes(migration), `${migration} : migration absente`);
    const deploy = () => execFileSync(resolve(prismaDir, '../node_modules/.bin/prisma'), ['migrate', 'deploy', '--schema', schema], {
      env: { ...process.env, DATABASE_URL: url.toString() }, encoding: 'utf8', stdio: 'pipe', timeout: 180_000,
    });
    for (const nom of toutes.filter((n) => n < migration)) cpSync(join(prismaDir, 'migrations', nom), join(migrations, nom), { recursive: true });
    deploy();

    // 1. Base de la veille : un auteur, deux fiches client (l'une déjà désactivée, sans trace), une entrée sur chacun des
    //    quatre parents existants.
    db = new pg.Client({ connectionString: url.toString() });
    await db.connect();
    const auteurId = randomUUID();
    const auteurNom = 'TEST Auteur migration du journal des clients';
    await db.query('INSERT INTO "User" ("id", "email", "name", "role", "updatedAt") VALUES ($1, $2, $3, $4, now())', [auteurId, `${auteurId}@iris.test`, auteurNom, 'ADMIN']);
    const desactivee = randomUUID();
    const active = randomUUID();
    await db.query('INSERT INTO "Client" ("id", "raisonSociale", "actif", "updatedAt") VALUES ($1, $2, false, now()), ($3, $4, true, now())',
      [desactivee, 'TEST Fiche désactivée avant la migration', active, 'TEST Fiche active avant la migration']);
    const entrees = [
      ['chantierId', 'CHANTIER', 'CHANGEMENT_STATUT', null],
      ['interventionId', 'INTERVENTION', 'CHANGEMENT_STATUT', null],
      ['contratMaintenanceId', 'CONTRAT', 'SUSPENSION', 'Client en travaux'],
      ['contratRecurrentId', 'CONTRAT_RECURRENT', 'CLOTURE', 'Fin du contrat'],
    ];
    for (const [parent, cible, action, motif] of entrees) {
      const parentId = randomUUID();
      await db.query(`INSERT INTO "JournalSaisieChantier" ("id", "${parent}", "cible", "cibleId", "action", "auteurId", "auteurNom", "avant", "apres", "motif")
        VALUES ($1, $2, $3, $2, $4, $5, $6, $7, $8, $9)`, [randomUUID(), parentId, cible, action, auteurId, auteurNom, JSON.stringify({ statut: 'A' }), JSON.stringify({ statut: 'B' }), motif]);
    }
    const empreinteAvant = await empreinte(db);
    assert.ok(Object.keys(empreinteAvant).length > 40 && empreinteAvant.Client.lignes >= 2, 'l’empreinte couvre toutes les tables');
    assert.equal(empreinteAvant.JournalSaisieChantier.lignes, entrees.length);
    const migrationsAvant = await migrationsAppliquees(db);
    assert.ok(!migrationsAvant.some((m) => m.migration_name === migration), 'migration du lot pas encore appliquée');

    // 2. La migration du lot : aucune ligne modifiée, aucune reprise.
    cpSync(join(prismaDir, 'migrations', migration), join(migrations, migration), { recursive: true });
    deploy();
    assert.deepEqual(await empreinte(db), empreinteAvant, 'empreinte de toute la base identique après la migration (hors clé clientId du journal)');
    assert.deepEqual((await db.query('SELECT count(*)::int AS n FROM "JournalSaisieChantier" WHERE "clientId" IS NOT NULL OR "cible" = \'CLIENT\'')).rows[0].n, 0,
      'aucune entrée de client écrite par la migration (fiche déjà désactivée comprise : aucune reprise)');
    const migrationsApres = await migrationsAppliquees(db);
    assert.deepEqual(migrationsApres.filter((m) => m.migration_name !== migration), migrationsAvant, '_prisma_migrations : les lignes précédentes sont intactes');
    const ligneDuLot = migrationsApres.find((m) => m.migration_name === migration);
    assert.ok(ligneDuLot?.finished_at && !ligneDuLot.rolled_back_at, '_prisma_migrations : la migration du lot est appliquée');

    // 3. Contraintes du lot validées sur les lignes existantes, aucune clé étrangère vers la fiche, gardes en place.
    const contraintes = Object.fromEntries((await db.query(`SELECT conname, convalidated, pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conrelid = '"JournalSaisieChantier"'::regclass AND conname IN ('JournalSaisieChantier_client_check', 'JournalSaisieChantier_parent_unique_check')`)).rows.map((r) => [r.conname, r]));
    assert.equal(contraintes.JournalSaisieChantier_client_check?.convalidated, true, 'JournalSaisieChantier_client_check validée');
    assert.match(contraintes.JournalSaisieChantier_client_check.def, /action = ANY \(ARRAY\['DESACTIVATION'::text, 'REACTIVATION'::text\]\)/);
    assert.equal(contraintes.JournalSaisieChantier_parent_unique_check?.convalidated, true, 'JournalSaisieChantier_parent_unique_check validée');
    assert.match(contraintes.JournalSaisieChantier_parent_unique_check.def, /\("clientId" IS NOT NULL\)\)::integer\) = 1/);
    assert.deepEqual((await db.query(`SELECT conname FROM pg_constraint WHERE conrelid = '"JournalSaisieChantier"'::regclass AND contype = 'f' ORDER BY conname`)).rows.map((r) => r.conname),
      ['JournalSaisieChantier_auteurId_fkey'], 'aucune clé étrangère vers la fiche');
    assert.deepEqual((await db.query(`SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = '"JournalSaisieChantier"'::regclass AND NOT tgisinternal ORDER BY tgname`)).rows.map((r) => [r.tgname, r.tgenabled]),
      [['journal_saisie_chantier_ajout_seul', 'O'], ['journal_saisie_chantier_horodatage', 'O'], ['journal_saisie_chantier_sans_vidage', 'O']], 'gardes d’ajout seul et horodatage en place');
  } finally {
    await db?.end().catch(() => {});
    if (creee) await admin.query(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`);
    await admin.end().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  }
});
