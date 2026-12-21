// Lot (k), K-4a : migration 20261221120000_taux_augmentation_abonnements sur une base qui porte déjà des contrats récurrents
// (audit des droits et de la sécurité de #974, remarque T1). Rejoue les migrations de main, écrit des abonnements actif,
// terminé et annulé, des maintenances active et terminée et la ligne des paramètres, puis applique la migration du lot.
// Prouve : chaque abonnement reçoit 0 % (choix C6 : aucune augmentation, règle 4), terminé et annulé compris, malgré le
// déclencheur contrat_recurrent_fige, suspendu le temps de cette seule mise à jour ; une maintenance reste sans taux ; aucune
// autre colonne n'est réécrite ; le déclencheur est de nouveau actif ; le paramètre de la société vaut 0. Sur une base vide
// (fichier contrats-recurrents-augmentation.test.mjs), une mise à jour réduite aux contrats actifs, absente, ou faite sans
// suspendre le déclencheur passerait ; ici, la migration échouerait sur la contrainte ou sur le déclencheur.
// Ne jamais migrer directement TEST_DATABASE_URL : elle ne sert que de connexion administrative.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import pg from 'pg';

const prismaDir = resolve(dirname(fileURLToPath(import.meta.url)), '../prisma');
const mainDerniereMigration = '20261221090000_conservation_trace_gel';
const migrationPR = '20261221120000_taux_augmentation_abonnements';
const adminUrl = process.env.TEST_DATABASE_URL;

test('migration K-4a : abonnements existants à 0 % (actif, terminé, annulé), maintenances sans taux, déclencheur réactivé, paramètre à 0', { skip: !adminUrl && 'TEST_DATABASE_URL requis' }, async () => {
  const base = `iris_k4a_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(adminUrl);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname), 'seul PostgreSQL local est autorisé');
  assert.notEqual(url.pathname.slice(1), base);
  const maintenanceUrl = new URL(url);
  maintenanceUrl.pathname = '/postgres';
  url.pathname = `/${base}`;
  const admin = new pg.Client({ connectionString: maintenanceUrl.toString() });
  const dossier = mkdtempSync(join(tmpdir(), 'iris-k4a-migration-'));
  const schema = join(dossier, 'schema.prisma');
  const migrations = join(dossier, 'migrations');
  let baseCreee = false;
  let db;
  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${base}"`);
    baseCreee = true;
    copyFileSync(join(prismaDir, 'schema.prisma'), schema);
    mkdirSync(migrations);
    copyFileSync(join(prismaDir, 'migrations/migration_lock.toml'), join(migrations, 'migration_lock.toml'));
    const repertoiresMain = readdirSync(join(prismaDir, 'migrations')).filter((nom) => nom <= mainDerniereMigration && nom !== 'migration_lock.toml');
    assert.ok(repertoiresMain.includes(mainDerniereMigration), 'migration finale de main absente');
    for (const nom of repertoiresMain) cpSync(join(prismaDir, 'migrations', nom), join(migrations, nom), { recursive: true });
    const prisma = resolve(prismaDir, '../node_modules/.bin/prisma');
    const deployer = () => execFileSync(prisma, ['migrate', 'deploy', '--schema', schema], {
      env: { ...process.env, DATABASE_URL: url.toString() }, encoding: 'utf8', stdio: 'pipe', timeout: 120_000,
    });
    deployer();
    db = new pg.Client({ connectionString: url.toString() });
    await db.connect();
    const auteur = randomUUID();
    const client = randomUUID();
    await db.query('INSERT INTO "User" (id, email, name, "updatedAt") VALUES ($1, $2, $3, now())', [auteur, `${auteur}@iris.test`, 'TEST migration K-4a']);
    await db.query('INSERT INTO "Client" (id, "raisonSociale", "updatedAt") VALUES ($1, $2, now())', [client, 'TEST migration K-4a']);
    await db.query(`INSERT INTO "Parametres" (id, "updatedAt") VALUES ('singleton', now()) ON CONFLICT (id) DO NOTHING`);
    const contrats = {};
    for (const [cle, type, statut] of [
      ['abonnementActif', 'ABONNEMENT', 'ACTIF'], ['abonnementTermine', 'ABONNEMENT', 'TERMINE'], ['abonnementAnnule', 'ABONNEMENT', 'ANNULE'],
      ['maintenanceActive', 'MAINTENANCE', 'ACTIF'], ['maintenanceTerminee', 'MAINTENANCE', 'TERMINE'],
    ]) {
      contrats[cle] = randomUUID();
      await db.query(`INSERT INTO "ContratRecurrent" (id, "clientId", type, statut, libelle, "dateDebut", "periodiciteFacturationMois", terme, "createdById", "updatedAt")
        VALUES ($1, $2, $3, $4, $5, '2026-01-01', 1, 'A_ECHOIR', $6, '2026-06-01T10:00:00.000')`, [contrats[cle], client, type, statut, `TEST ${cle}`, auteur]);
    }
    const lignes = async () => (await db.query('SELECT row_to_json(c)::jsonb - \'tauxAugmentation\' AS l FROM "ContratRecurrent" c ORDER BY id')).rows;
    const avant = await lignes();
    cpSync(join(prismaDir, 'migrations', migrationPR), join(migrations, migrationPR), { recursive: true });
    deployer();
    const taux = async (id) => (await db.query('SELECT "tauxAugmentation"::text AS t FROM "ContratRecurrent" WHERE id = $1', [id])).rows[0].t;
    assert.deepEqual(
      [await taux(contrats.abonnementActif), await taux(contrats.abonnementTermine), await taux(contrats.abonnementAnnule), await taux(contrats.maintenanceActive), await taux(contrats.maintenanceTerminee)],
      ['0.00', '0.00', '0.00', null, null],
      'abonnements à 0 %, terminés et annulés compris ; maintenances sans taux',
    );
    assert.deepEqual(await lignes(), avant, 'aucune autre colonne réécrite (version comprise)');
    assert.deepEqual((await db.query(`SELECT tgenabled FROM pg_trigger WHERE tgname = 'contrat_recurrent_fige' AND tgrelid = '"ContratRecurrent"'::regclass`)).rows, [{ tgenabled: 'O' }], 'déclencheur réactivé');
    await assert.rejects(db.query('UPDATE "ContratRecurrent" SET "tauxAugmentation" = 3 WHERE id = $1', [contrats.abonnementTermine]), /terminé ou annulé/, 'contrat terminé toujours figé');
    assert.deepEqual((await db.query(`SELECT "tauxAugmentationAbonnements"::text AS t FROM "Parametres" WHERE id = 'singleton'`)).rows, [{ t: '0.00' }], 'paramètre de la société à 0');
  } finally {
    if (db) await db.end();
    if (baseCreee) await admin.query(`DROP DATABASE "${base}" WITH (FORCE)`);
    await admin.end().catch(() => {});
    rmSync(dossier, { recursive: true, force: true });
  }
});
