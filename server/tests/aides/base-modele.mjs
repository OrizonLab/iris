// Base modèle des tests serveur (mesure 3 de la décision de Nelson du 12-12-2026, « 1-2-3 Technique (Recommandé) »,
// consignée par #830 : « créer les bases de test depuis une base modèle migrée une fois » ; cadrage v2 de la mesure 3,
// point 1, qui intègre le contrôle de cohérence en mode 1 : C1 option A, N2 à N5).
//
// Les fichiers à base propre créaient chacun une base vide puis la migraient (`prisma migrate deploy` : 134 migrations et
// 1,5 s environ par base le 12-12-2026). Ils la créent désormais par copie (`CREATE DATABASE … TEMPLATE`, quelques
// centièmes de seconde) d'une base modèle migrée une fois. Une copie reproduit tout ce que produit `migrate deploy`
// (aucune migration ne porte sur la base elle-même, un rôle ou une extension) : données de chaque table,
// `_prisma_migrations`, fonctions, déclencheurs, contraintes, index, séquences, droits sur les objets ; seuls les
// horodatages posés par la migration sont ceux de la construction du modèle. `base-modele.test.mjs` le prouve par
// l'empreinte complète d'`empreinte-base.mjs`.
//
// Ce fichier n'est pas un fichier de tests (pas de suffixe « .test.mjs ») : `tests/run.mjs` ne le lance pas seul.
//
// - Empreinte (N2) : sha256 des noms des dossiers de migrations et du contenu de leur `migration.sql`, dans l'ordre où
//   Prisma les applique, de ce fichier lui-même, de la version du CLI Prisma (`node_modules/prisma/package.json`) et de
//   `server_version_num` ; tronquée à 12 caractères hexadécimaux. Toute migration ajoutée, retirée, renommée ou changée
//   donne donc un autre modèle : un modèle d'une ancienne empreinte n'est jamais réutilisé.
// - Nom du modèle, un par agent (C1, option A) : `<nom de la base de TEST_DATABASE_URL>_modele_<empreinte>`, en CI
//   `iris_test_modele_<empreinte>`. Tout nom créé ou supprimé est refusé hors de `[a-z0-9_]` ou au-delà de 63 octets
//   (PostgreSQL tronquerait sans erreur). Le plus long, celui de construction (`<modèle>_construction_<8 hex>`), a
//   42 octets de plus que le préfixe du modèle : ce préfixe, nom de la base de TEST_DATABASE_URL ou option `prefixe`,
//   est donc refusé au-delà de 21 octets, par un message qui cite le nom refusé et la limite.
// - Verrou (N3) : `pg_advisory_lock(CLASSE_VERROU, hashtext(<nom du modèle>))`, pris sur la base de maintenance
//   `postgres` (un verrou consultatif ne vaut que dans la base où il est pris : chaque appelant s'y connecte). Clé à deux
//   entiers : elle ne peut rencontrer celle de Prisma (`pg_advisory_lock(72707369)`, clé à un entier, prise dans la base
//   migrée).
// - Construction, sous le verrou : suppression des seules bases `<modèle>_construction_<8 hex>` laissées par un arrêt
//   brutal ; `CREATE DATABASE` sans option (depuis template1, comme les bases d'avant la mesure 3 : même encodage, même
//   collation, que vérifie la CI, N5) ; `prisma migrate deploy` ; `ALLOW_CONNECTIONS false` ; puis seulement le
//   renommage au nom définitif, jamais connectable (N3). En cas d'échec, la base de construction est supprimée, le
//   verrou relâché et l'erreur remonte : le fichier appelant échoue, il ne s'annonce pas ignoré.
// - Copie : `CREATE DATABASE "<base>" TEMPLATE "<modèle>"`, sous le même verrou que la construction (C1). La copie est
//   connectable (ALLOW_CONNECTIONS n'est pas hérité du modèle). Sa suppression reste celle du fichier appelant.
// - Suppression : `supprimerModeles(<base>)` supprime les modèles `<base>_modele_<12 hex>` et les bases de construction
//   `<base>_modele_<12 hex>_construction_<8 hex>` (orphelines d'un arrêt brutal, de l'empreinte courante ou d'une
//   ancienne), et elles seules, chacune sous le verrou du modèle dont elle porte le nom : une construction en cours, dont
//   le verrou est tenu, n'est jamais supprimée. Elle rend les noms supprimés. Un agent l'appelle à la fin de son passage,
//   avec ses bases (le modèle est à son nom) ; sur un poste de développeur, le modèle reste entre deux séries, ce qui
//   fait le gain.
// - Gardes inchangées : PostgreSQL local seulement (`127.0.0.1` ou `localhost`) ; base copiée différente de celle de
//   TEST_DATABASE_URL ; identifiants entre guillemets.
//
// API : chaque fonction reçoit l'administration sous l'une de deux formes (N4) : une URL de maintenance (chemin
// `/postgres`), dont l'aide ouvre et ferme elle-même la connexion ; ou un client `pg` déjà connecté à la base `postgres`,
// qu'elle laisse ouvert. Options : `urlTest` (défaut : TEST_DATABASE_URL), d'où sont tirés le préfixe du modèle et
// l'adresse de la base de construction ; `prefixe` (défaut : nom de la base de `urlTest`) ; `dossierMigrations` (défaut :
// `server/prisma/migrations`, dont le dossier parent porte `schema.prisma`, comme Prisma l'exige).
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';

const FICHIER_AIDE = fileURLToPath(import.meta.url);
export const DOSSIER_SERVEUR = resolve(dirname(FICHIER_AIDE), '..', '..');
export const DOSSIER_MIGRATIONS = resolve(DOSSIER_SERVEUR, 'prisma', 'migrations');
const BINAIRE_PRISMA = resolve(DOSSIER_SERVEUR, 'node_modules', '.bin', 'prisma');
const PAQUET_PRISMA = resolve(DOSSIER_SERVEUR, 'node_modules', 'prisma', 'package.json');

// Classe fixe du verrou consultatif : « IRIS » en ASCII (0x49524953). Premier des deux entiers de la clé.
export const CLASSE_VERROU = 1_230_129_491;
export const HOTES_LOCAUX = ['127.0.0.1', 'localhost'];
// Limite des identifiants de PostgreSQL (NAMEDATALEN - 1), au-delà de laquelle il tronque sans erreur.
export const OCTETS_MAX = 63;
// Préfixe du modèle : le nom de construction, `<préfixe>_modele_<12 hex>_construction_<8 hex>`, doit tenir en 63 octets.
export const OCTETS_MAX_PREFIXE = OCTETS_MAX - '_modele_'.length - 12 - '_construction_'.length - 8;
const executer = promisify(execFile);

// Nom d'une base créée ou supprimée par l'aide : lettres minuscules, chiffres et `_`, 63 octets au plus.
export function verifierNom(nom, quoi = 'nom de base') {
  assert.equal(typeof nom, 'string', `${quoi} : chaîne attendue`);
  assert.match(nom, /^[a-z0-9_]+$/, `${quoi} « ${nom} » : lettres minuscules, chiffres et « _ » seulement`);
  assert.ok(Buffer.byteLength(nom) <= OCTETS_MAX, `${quoi} « ${nom} » : ${Buffer.byteLength(nom)} octets, au plus ${OCTETS_MAX}`);
  return nom;
}

// Préfixe du modèle (nom de la base de TEST_DATABASE_URL, option `prefixe`, base des modèles à supprimer) : mêmes
// caractères, 21 octets au plus, et un message qui cite le nom refusé et la limite.
export function verifierPrefixe(prefixe, quoi = 'préfixe du modèle') {
  assert.equal(typeof prefixe, 'string', `${quoi} : chaîne attendue`);
  assert.match(prefixe, /^[a-z0-9_]+$/, `${quoi} « ${prefixe} » : lettres minuscules, chiffres et « _ » seulement`);
  const octets = Buffer.byteLength(prefixe);
  assert.ok(octets <= OCTETS_MAX_PREFIXE, `${quoi} « ${prefixe} » : ${octets} octets, au plus ${OCTETS_MAX_PREFIXE} (le nom de construction, `
    + `« ${prefixe}_modele_<12 hex>_construction_<8 hex> », doit tenir dans les ${OCTETS_MAX} octets d'un nom PostgreSQL)`);
  return prefixe;
}

// Dossiers de migrations, dans l'ordre où Prisma les applique (ordre des noms).
function dossiersDeMigration(dossierMigrations) {
  return readdirSync(dossierMigrations, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
}

// Empreinte (N2) : chaque élément est précédé de sa longueur, pour qu'aucun découpage différent ne donne la même suite.
export function empreinteMigrations({ dossierMigrations = DOSSIER_MIGRATIONS, versionServeur }) {
  assert.ok(versionServeur !== undefined && versionServeur !== null && String(versionServeur) !== '', 'empreinte : server_version_num requis');
  const hachage = createHash('sha256');
  const ajouter = (etiquette, contenu) => {
    const octets = Buffer.isBuffer(contenu) ? contenu : Buffer.from(String(contenu), 'utf8');
    hachage.update(`${etiquette}:${octets.length}:`);
    hachage.update(octets);
  };
  for (const dossier of dossiersDeMigration(dossierMigrations)) {
    ajouter('dossier', dossier);
    ajouter('migration.sql', readFileSync(join(dossierMigrations, dossier, 'migration.sql')));
  }
  ajouter('aide', readFileSync(FICHIER_AIDE));
  ajouter('prisma', JSON.parse(readFileSync(PAQUET_PRISMA, 'utf8')).version);
  ajouter('server_version_num', versionServeur);
  return hachage.digest('hex').slice(0, 12);
}

export const nomDuModele = (prefixe, empreinte) => verifierNom(`${verifierPrefixe(prefixe)}_modele_${empreinte}`, 'nom du modèle');
const motifConstruction = (modele) => new RegExp(`^${verifierNom(modele, 'nom du modèle')}_construction_[0-9a-f]{8}$`);
// Modèles et bases de construction d'une base ; le groupe 1 est le modèle dont la base porte le nom.
const motifSuppression = (base) => new RegExp(`^(${verifierPrefixe(base, 'base des modèles')}_modele_[0-9a-f]{12})(?:_construction_[0-9a-f]{8})?$`);

// Connexion d'administration : URL de maintenance (ouverte et fermée ici) ou client connecté (laissé ouvert).
async function avecAdministration(administration, travail) {
  if (typeof administration === 'string' || administration instanceof URL) {
    const url = new URL(administration);
    assert.ok(HOTES_LOCAUX.includes(url.hostname), 'seul un PostgreSQL local est autorisé');
    assert.equal(url.pathname, '/postgres', 'URL de maintenance : base « postgres » attendue');
    const client = new pg.Client({ connectionString: url.toString() });
    await client.connect();
    try { return await travail(client); } finally { await client.end().catch(() => {}); }
  }
  assert.ok(administration && typeof administration.query === 'function', 'administration : URL de maintenance ou client pg connecté');
  assert.ok(HOTES_LOCAUX.includes(administration.host), 'seul un PostgreSQL local est autorisé');
  return travail(administration);
}

async function contexte(client, { urlTest = process.env.TEST_DATABASE_URL, prefixe, dossierMigrations = DOSSIER_MIGRATIONS } = {}) {
  assert.ok(urlTest, 'TEST_DATABASE_URL absent : la base modèle se construit à côté de la base de test');
  const source = new URL(urlTest);
  assert.ok(HOTES_LOCAUX.includes(source.hostname), 'seul un PostgreSQL local est autorisé');
  assert.equal(basename(dossierMigrations), 'migrations', 'dossier de migrations : Prisma le lit à côté de schema.prisma, sous le nom « migrations »');
  const baseTest = decodeURIComponent(source.pathname.slice(1));
  const prefixeModele = (prefixe ?? null) === null
    ? verifierPrefixe(baseTest, 'nom de la base de TEST_DATABASE_URL')
    : verifierPrefixe(prefixe, 'préfixe du modèle (option prefixe)');
  const [{ base }] = (await client.query('SELECT current_database() AS base')).rows;
  // Un verrou consultatif ne vaut que dans sa base : tous les appelants le prennent dans « postgres ».
  assert.equal(base, 'postgres', 'administration : connexion à la base de maintenance « postgres » attendue');
  const [{ version }] = (await client.query('SELECT current_setting(\'server_version_num\') AS version')).rows;
  const modele = nomDuModele(prefixeModele, empreinteMigrations({ dossierMigrations, versionServeur: version }));
  return { source, baseTest, modele, dossierMigrations };
}

async function sousVerrou(client, modele, travail) {
  await client.query('SELECT pg_advisory_lock($1, hashtext($2))', [CLASSE_VERROU, modele]);
  let echec = null;
  try {
    return await travail();
  } catch (erreur) {
    echec = erreur;
    throw erreur;
  } finally {
    let relache = false;
    try {
      relache = (await client.query('SELECT pg_advisory_unlock($1, hashtext($2)) AS relache', [CLASSE_VERROU, modele])).rows[0].relache;
    } catch (erreur) {
      if (!echec) throw erreur;
    }
    if (!echec && relache !== true) throw new Error(`verrou du modèle « ${modele} » : il n'était plus tenu à sa relâche`);
  }
}

const nomsDesBases = async (client) => (await client.query('SELECT datname FROM pg_database')).rows.map((r) => r.datname);

// Sous le verrou : bases de construction orphelines supprimées, puis modèle construit s'il manque.
async function assurerSousVerrou(client, ctx) {
  const motif = motifConstruction(ctx.modele);
  const noms = await nomsDesBases(client);
  for (const orpheline of noms.filter((nom) => motif.test(nom))) await client.query(`DROP DATABASE IF EXISTS "${orpheline}" WITH (FORCE)`);
  if (noms.includes(ctx.modele)) return false;
  const construction = verifierNom(`${ctx.modele}_construction_${randomBytes(4).toString('hex')}`, 'nom de construction');
  const cible = new URL(ctx.source);
  cible.pathname = `/${construction}`;
  // Sans option : depuis template1, comme les bases d'avant la mesure 3 (N5).
  await client.query(`CREATE DATABASE "${construction}"`);
  try {
    await executer(BINAIRE_PRISMA, ['migrate', 'deploy', '--schema', resolve(ctx.dossierMigrations, '..', 'schema.prisma')], {
      env: { ...process.env, DATABASE_URL: cible.toString() }, encoding: 'utf8', timeout: 180_000, maxBuffer: 64 * 1024 * 1024,
    });
    await client.query(`ALTER DATABASE "${construction}" ALLOW_CONNECTIONS false`);
    await client.query(`ALTER DATABASE "${construction}" RENAME TO "${ctx.modele}"`);
  } catch (erreur) {
    await client.query(`DROP DATABASE IF EXISTS "${construction}" WITH (FORCE)`).catch(() => {});
    throw erreur;
  }
  return true;
}

// Construit le modèle de l'empreinte courante s'il n'existe pas. Rend son nom et s'il vient d'être construit.
export async function assurerModele(administration, options = {}) {
  return avecAdministration(administration, async (client) => {
    const ctx = await contexte(client, options);
    const construit = await sousVerrou(client, ctx.modele, () => assurerSousVerrou(client, ctx));
    return { modele: ctx.modele, construit };
  });
}

// Crée la base `nomBase` par copie du modèle (construit au besoin), sous le même verrou que la construction.
export async function creerBaseMigree(administration, nomBase, options = {}) {
  verifierNom(nomBase, 'base copiée');
  return avecAdministration(administration, async (client) => {
    const ctx = await contexte(client, options);
    assert.notEqual(nomBase, ctx.baseTest, 'la base copiée ne peut être celle de TEST_DATABASE_URL');
    assert.notEqual(nomBase, ctx.modele, 'la base copiée ne peut être le modèle');
    const construit = await sousVerrou(client, ctx.modele, async () => {
      const resultat = await assurerSousVerrou(client, ctx);
      await client.query(`CREATE DATABASE "${nomBase}" TEMPLATE "${ctx.modele}"`);
      return resultat;
    });
    return { nom: nomBase, modele: ctx.modele, construit };
  });
}

// Supprime les modèles `<base>_modele_<12 hex>` et les bases de construction `<modèle>_construction_<8 hex>`, et elles
// seules, chacune sous le verrou du modèle dont elle porte le nom. Rend les noms supprimés, triés.
export async function supprimerModeles(administration, base) {
  const motif = motifSuppression(base);
  const modeleDe = (nom) => motif.exec(nom)?.[1];
  return avecAdministration(administration, async (client) => {
    const [{ courante }] = (await client.query('SELECT current_database() AS courante')).rows;
    assert.equal(courante, 'postgres', 'administration : connexion à la base de maintenance « postgres » attendue');
    const supprimes = [];
    const modeles = [...new Set((await nomsDesBases(client)).map(modeleDe).filter(Boolean))].sort();
    for (const modele of modeles) {
      await sousVerrou(client, modele, async () => {
        // Relues sous le verrou : une construction qui était en cours a pu devenir le modèle, ou être supprimée par son échec.
        for (const nom of (await nomsDesBases(client)).filter((n) => modeleDe(n) === modele).sort()) {
          await client.query(nom === modele ? `DROP DATABASE IF EXISTS "${nom}"` : `DROP DATABASE IF EXISTS "${nom}" WITH (FORCE)`);
          supprimes.push(nom);
        }
      });
    }
    return supprimes.sort();
  });
}
