// Lot « Conservation du journal des référentiels de facturation depuis la clôture de l'exercice » (E6 (2) ; réserve R4 de
// l'avis de l'expert-comptable sur #811, issue #815), puis petit lot « Conservation : la date la plus tardive » (option (d) de
// l'erratum E-1), sur une base PostgreSQL jetable propre au fichier.
//
// Règle en vigueur depuis le petit lot (d) (migration 20261217200000_journal_conservation_date_plus_tardive) :
// - avis de l'expert-comptable du 17-12-2026 sur #942, section 4, erratum E-1, option (d) : « la suppression n'est possible que
//   le lendemain de la plus tardive de deux dates, le 31-12 de l'année civile de l'entrée plus dix ans, ou la clôture de son
//   exercice plus dix ans. Le repli sans exercice connu reste le même. » ;
// - réponse de Nelson du 17-12-2026 à 14:08:27 UTC à la carte « Allonger la conservation du journal pour couvrir aussi la lecture
//   « année civile » ? » : « Oui, la date la plus tardive » ;
// - cadrage du petit lot, périmètre 1 (même signature, GREATEST(31-12 de l'année civile de l'entrée, clôture de son exercice) plus
//   dix ans, repli inchangé) et choix par défaut, à confirmer, C2 : « année civile de l'entrée » lue au fuseau de la société, comme
//   la date civile de l'entrée sous (c). Les lectures (b), 31-12 de l'année plus dix ans, et (c), clôture de l'exercice plus dix
//   ans, sont donc retenues ensemble : chacune, seule, est écartée par un attendu ci-dessous, comme la plus précoce des deux.
//
// Sources du lot E6 (2), dont le repli, l'exercice de l'entrée, la règle de février et le fuseau restent en vigueur :
// - avis de l'expert-comptable du 12-12-2026 sur #846, point 3 (RC-6), option (c) : « dix ans depuis la clôture de l'exercice
//   qui contient l'entrée, comptés en jours civils au fuseau de la société, soit une suppression au plus tôt le lendemain du
//   jour anniversaire de cette clôture » ; repli : « quand l'exercice de l'entrée n'est pas connu (paramètre vide, ou entrée
//   antérieure au premier exercice connu) : aucune purge des types protégés » ; exemples de sa section 5.3 (exercice clos le
//   30-06 : « la suppression n'est possible qu'à partir du lendemain de la date indiquée ») ;
// - réponse de Nelson du 13-12-2026 à E6 : « E6: ok » (recommandation E6.2 de Claude Code, option (c) de l'avis) ;
// - cadrage du lot, choix par défaut, à confirmer : C1 (exercice saisi ou déduit qui contient la date civile de l'entrée ;
//   inconnu sans ligne ou avant la première), C2 (lendemain de la clôture plus dix ans, `date + interval '10 years'` : une
//   clôture au 29-02 donne le 28-02), C3 (une seule fonction de base pour la purge et le déclencheur, recopie d'exerciceDe,
//   comparée par un test sur des jeux de dates), C4 (fuseau de la société, Europe/Paris s'il est vide) ; critères observables ;
// - contrôle du cadrage : B2 (le sens dangereux du fuseau : une entrée de 00 h 30, heure de Paris, le premier jour de
//   l'exercice suivant tombe à 23 h 30 UTC le jour de la clôture, et la formule naïve la rattacherait à l'exercice clos, d'où une
//   suppression un an trop tôt ; « maintenant » passé en argument, l'horloge de la base ne se simulant pas), N2 (règle de février
//   et contiguïté de listeExercices), N3 (jeux de exercice-comptable-calcul.test.mjs), N4 (fuseau invalide : aucune suppression),
//   N6 (littéraux `'…'::timestamp`, et non des `Date` JavaScript que `pg` convertirait selon le fuseau de la session).
//
// Ce qui est éprouvé ici, et non dans api.test.mjs (base partagée, où une ligne ExerciceComptable rendrait l'exercice connu pour
// tous les fichiers) : (a) cloture_exercice_du_jour comparée, jour par jour, à exerciceDe compilé (dist), et
// cloture_exercice_suivante à clotureSuivante ; (b) conservation_dix_ans_echue avec « maintenant » explicite (exemples de
// l'erratum E-1 et de la section 5.3 de l'avis du 12-12-2026, jour de fin et lendemain, clôture au 31-12, 29-02, fuseau, B2,
// année civile lue au fuseau de la société) ; (c) purge réelle par ses quatre chemins (démarrage, lecture, export, réduction de
// la durée) et suppression directe, à l'horloge réelle, d'entrées protégées vieillies dont l'exercice, écrit en SQL, est connu.
// Les timestamps sont écrits en SQL depuis des chaînes (jour, heure, fuseau), jamais depuis des `Date`.
//
// Fichier à base propre (aides/base-modele.mjs) : il écrit des exercices de 2015 et suivants, change le fuseau de la société et
// laisse des entrées protégées insupprimables, ce que les fichiers qui tournent en parallèle ne doivent pas voir. Il ne suppose
// l'ordre d'aucun autre fichier. Sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Journal des paramètres et des droits : une entrée d’un référentiel de facturation se garde dix ans depuis la plus tardive de deux dates, le 31-12 de son année civile ou la clôture de l’exercice qui la contient, au fuseau de la société, et jamais tant que cet exercice n’est pas connu';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const MIGRATION = '20261217140000_journal_conservation_exercice';
const MIGRATION_DATE_PLUS_TARDIVE = '20261217200000_journal_conservation_date_plus_tardive';
const PARIS = 'Europe/Paris';

// Messages de la fonction du déclencheur, au mot près (cadrage d'E6 (2), périmètre 1 ; message de la migration du petit lot (d),
// qui nomme les deux dates). Lecture écartée : l'ancien message, qui ne nommait que la clôture de l'exercice.
const MESSAGE_EXERCICE = 'Journal des paramètres et des droits : une entrée d\'un référentiel de facturation ne se supprime qu\'au-delà de dix ans après la plus tardive de deux dates, le 31-12 de son année ou la clôture de l\'exercice qui la contient, une fois cet exercice connu';
const MESSAGE_DUREE = 'Journal des paramètres et des droits : une entrée ne se supprime qu\'au-delà de la durée de conservation';
// Types protégés (TYPES_JOURNAL_REFERENTIELS_FACTURATION) et un type de chaque domaine parmi les autres.
const PROTEGES = ['SOCIETE', 'PARAMETRES', 'MAIN_OEUVRE', 'CONSERVATION_JOURNAL'];
const AUTRES = ['COMPTE', 'INTERVENANT'];

// --- Jours civils (AAAA-MM-JJ), témoins écrits ici, sans le code du lot ---
const JOUR_MS = 86_400_000;
const ajouterJours = (jour, n) => new Date(Date.parse(`${jour}T00:00:00.000Z`) + n * JOUR_MS).toISOString().slice(0, 10);
const bissextile = (a) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
// Comme `date + interval 'n years'` de PostgreSQL : même jour et même mois ; un 29-02 tombe au 28-02 d'une année non bissextile
// (C2 ; exemple (a) de la section 5.3 de l'avis : 29-02-2028 donne le 28-02-2038). Comparé à PostgreSQL dans le test (c).
const plusAns = (jour, n) => {
  const a = Number(jour.slice(0, 4)) + n;
  const moisJour = jour.slice(5);
  return moisJour === '02-29' && !bissextile(a) ? `${a}-02-28` : `${String(a).padStart(4, '0')}-${moisJour}`;
};
// Règle de février admise par ExerciceComptable_finFevrier_check : 29-02 → vrai ; 28-02 d'une année bissextile → faux ; 28-02
// d'une autre année → au choix (vrai ici) ; autre date → nulle.
const regleAdmise = (cloture) => {
  const moisJour = cloture.slice(5);
  if (moisJour === '02-29') return true;
  if (moisJour === '02-28') return !bissextile(Number(cloture.slice(0, 4)));
  return null;
};

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_conservation_${randomBytes(6).toString('hex')}`;
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenance.toString() });
    const sql = new pg.Client({ connectionString: cible.toString() });
    let baseCreee = false;
    let sqlConnecte = false;
    const environnementAvant = {};
    const NOMS_ENVIRONNEMENT = ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID'];

    let request; let app; let serveur; let appPrisma; let exerciceDe; let clotureSuivante; let constantesJournal;
    let session = '';
    const sa = () => ({ Authorization: `Bearer ${session}` });
    const suffixe = `${Date.now()}-${randomBytes(3).toString('hex')}`;

    // --- Base : exercices, fuseau, appels des fonctions ---
    // Exercices écrits en SQL direct (l'API refuse un exercice qui ne contient pas aujourd'hui) : table vidée puis remplie.
    const poserExercices = async (lignes) => {
      await sql.query('DELETE FROM "ExerciceComptable"');
      for (const [debut, cloture, finFevrier = null] of lignes) {
        await sql.query('INSERT INTO "ExerciceComptable" ("id", "debut", "cloture", "finFevrier", "updatedAt") VALUES ($1, $2::date, $3::date, $4, CURRENT_TIMESTAMP)', [randomUUID(), debut, cloture, finFevrier]);
      }
    };
    const poserFuseau = (fuseau) => sql.query('UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = \'singleton\'', [fuseau]);
    // conservation_dix_ans_echue(cree, maintenant), littéraux texte convertis par PostgreSQL (N6) : `cree` en UTC sans fuseau,
    // comme createdAt ; `maintenant` avec son fuseau écrit (« 2037-06-30 23:59:59 Europe/Paris » ou « …+00 »).
    const echue = async (cree, maintenant) => (await sql.query('SELECT "conservation_dix_ans_echue"($1::timestamp, $2::timestamptz) AS r', [cree, maintenant])).rows[0].r;
    const cloturesSur = async (du, au) => Object.fromEntries((await sql.query(
      'SELECT to_char(j, \'YYYY-MM-DD\') AS jour, to_char("cloture_exercice_du_jour"(j::date), \'YYYY-MM-DD\') AS cloture FROM generate_series($1::date, $2::date, interval \'1 day\') AS j',
      [du, au],
    )).rows.map((r) => [r.jour, r.cloture]));
    // Attendus d'un jeu de cas : [cree, maintenant, attendu, quoi].
    const verifierCas = async (cas, contexte) => {
      const ecarts = [];
      for (const [cree, maintenant, attendu, quoi] of cas) {
        const obtenu = await echue(cree, maintenant);
        if (obtenu !== attendu) ecarts.push(`${quoi} (entrée ${cree} UTC, maintenant ${maintenant}) : ${obtenu}, ${attendu} attendu`);
      }
      assert.deepEqual(ecarts, [], contexte);
    };

    // --- Entrées vieillies, écrites en SQL depuis un jour civil, une heure et un fuseau ---
    const domaineDe = (type) => (type === 'COMPTE' ? 'DROITS' : 'REGLAGES');
    const entree = (type, jour, heure, etiquette) => ({ id: randomUUID(), type, jour, heure, auteurNom: `TEST conservation ${suffixe} ${etiquette} ${type}` });
    // Horodatage forcé (journal_administration_horodatage) désactivé le temps de l'insertion, dans une seule transaction.
    // createdAt = (jour + heure) au fuseau de Paris, ramené en UTC sans fuseau, comme l'écrit la base.
    const vieillir = async (entrees) => {
      await sql.query('BEGIN');
      try {
        await sql.query('ALTER TABLE "JournalAdministration" DISABLE TRIGGER "journal_administration_horodatage"');
        for (const e of entrees) {
          await sql.query(
            `INSERT INTO "JournalAdministration" ("id", "domaine", "type", "action", "auteurNom", "reserveSuperAdmin", "createdAt")
             VALUES ($1, $2, $3, 'MODIFICATION', $4, true, (($5::date + $6::time) AT TIME ZONE '${PARIS}') AT TIME ZONE 'UTC')`,
            [e.id, domaineDe(e.type), e.type, e.auteurNom, e.jour, e.heure],
          );
        }
        await sql.query('ALTER TABLE "JournalAdministration" ENABLE TRIGGER "journal_administration_horodatage"');
        await sql.query('COMMIT');
      } catch (erreur) {
        await sql.query('ROLLBACK');
        throw erreur;
      }
      // Témoins : chaque entrée porte, à Paris, le jour et l'heure demandés ; l'horodatage forcé est de nouveau actif.
      const { rows } = await sql.query('SELECT "id", to_char(("createdAt" AT TIME ZONE \'UTC\') AT TIME ZONE \'Europe/Paris\', \'YYYY-MM-DD HH24:MI:SS\') AS local FROM "JournalAdministration" WHERE "id" = ANY($1::text[])', [entrees.map((e) => e.id)]);
      assert.deepEqual(Object.fromEntries(rows.map((r) => [r.id, r.local])), Object.fromEntries(entrees.map((e) => [e.id, `${e.jour} ${e.heure}`])), 'entrées écrites au jour et à l’heure de Paris demandés');
      const { rows: [{ etat }] } = await sql.query('SELECT tgenabled::text AS etat FROM pg_trigger WHERE tgrelid = \'"JournalAdministration"\'::regclass AND tgname = \'journal_administration_horodatage\'');
      assert.equal(etat, 'O', 'horodatage forcé réactivé');
      return entrees;
    };
    const presentes = async (entrees) => new Set((await sql.query('SELECT "id" FROM "JournalAdministration" WHERE "id" = ANY($1::text[])', [entrees.map((e) => e.id)])).rows.map((r) => r.id));
    const nom = (e) => e.auteurNom.replace(`TEST conservation ${suffixe} `, '');
    const verifierPurge = async (quoi, gardees, purgees) => {
      const restent = await presentes([...gardees, ...purgees]);
      assert.deepEqual(gardees.filter((e) => !restent.has(e.id)).map(nom), [], `${quoi} : entrées qui devaient rester`);
      assert.deepEqual(purgees.filter((e) => restent.has(e.id)).map(nom), [], `${quoi} : entrées qui devaient être supprimées`);
    };
    // Suppression directe refusée par le déclencheur au message exact, rien de supprimé.
    const suppressionRefusee = async (e, message, quoi) => {
      await assert.rejects(sql.query('DELETE FROM "JournalAdministration" WHERE "id" = $1', [e.id]), (erreur) => {
        assert.equal(erreur.message, message, `${quoi} : message du refus`);
        return true;
      }, quoi);
      assert.equal((await presentes([e])).size, 1, `${quoi} : entrée toujours là`);
    };
    const suppressionAdmise = async (e, quoi) => {
      const res = await sql.query('DELETE FROM "JournalAdministration" WHERE "id" = $1', [e.id]).catch((erreur) => assert.fail(`${quoi} : suppression refusée : ${erreur.message}`));
      assert.equal(res.rowCount, 1, `${quoi} : une ligne supprimée`);
      assert.equal((await presentes([e])).size, 0, `${quoi} : supprimée`);
    };

    // --- Horloge réelle : jour civil de Paris et bornes des dix ans ---
    // Jour civil de Paris à l'horloge de la base, hors des 120 dernières secondes de la journée : un test ne chevauche pas minuit.
    const jourParis = async () => {
      for (;;) {
        const { rows: [r] } = await sql.query(`SELECT to_char(CURRENT_TIMESTAMP AT TIME ZONE '${PARIS}', 'YYYY-MM-DD') AS jour,
          extract(epoch FROM (date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE '${PARIS}') + interval '1 day') - (CURRENT_TIMESTAMP AT TIME ZONE '${PARIS}'))::float8 AS reste`);
        if (r.reste > 120) return r.jour;
        await new Promise((fin) => setTimeout(fin, (r.reste + 2) * 1000));
      }
    };
    // Clôtures qui bordent aujourd'hui (D) : `anniversaire`, la plus ancienne clôture C telle que C + 10 ans ≥ D (non échue :
    // D en est le jour anniversaire, ou le précède) ; `veille`, la veille de celle-ci (C + 10 ans < D : échue). Témoin écrit ici
    // (plusAns), comparé à `date + interval '10 years'` de PostgreSQL.
    const bornesDuJour = async (jour) => {
      let anniversaire = plusAns(jour, -10);
      if (plusAns(anniversaire, 10) < jour) anniversaire = ajouterJours(anniversaire, 1);
      const veille = ajouterJours(anniversaire, -1);
      assert.ok(plusAns(anniversaire, 10) >= jour && plusAns(veille, 10) < jour, `bornes du ${jour} : ${veille} échue, ${anniversaire} non échue`);
      const { rows: [r] } = await sql.query('SELECT to_char(($1::date + interval \'10 years\')::date, \'YYYY-MM-DD\') AS a, to_char(($2::date + interval \'10 years\')::date, \'YYYY-MM-DD\') AS v', [anniversaire, veille]);
      assert.deepEqual([r.a, r.v], [plusAns(anniversaire, 10), plusAns(veille, 10)], 'témoin plusAns conforme à PostgreSQL');
      return { anniversaire, veille };
    };
    // Règle (d) à l'horloge réelle : seul le terme de la clôture borne exactement le jour courant D (le 31-12 d'une année plus dix
    // ans ne vaut D − 1 que le 01-01). Les entrées dont l'échéance se joue à la clôture sont donc écrites dans l'année civile qui
    // précède celle de la clôture (31-12 de cette année plus dix ans < D) : l'exercice saisi commence 99 jours avant le 31-12 de
    // l'année d'avant et se clôt à `cloture` (465 jours au plus, sous la borne de 24 mois de ExerciceComptable_dates_check).
    const finAnneePrecedente = (cloture) => `${Number(cloture.slice(0, 4)) - 1}-12-31`;
    const exerciceAcheval = (cloture) => [ajouterJours(finAnneePrecedente(cloture), -99), cloture, regleAdmise(cloture)];

    // --- Chemins de la purge (purgerJournalAdministration) ---
    const CHEMINS = {
      démarrage: async () => { await serveur.initDb(); },
      lecture: async () => {
        const res = await request(app).get('/api/journal-administration').set(sa());
        assert.equal(res.status, 200, JSON.stringify(res.body));
      },
      export: async () => {
        const res = await request(app).get('/api/journal-administration/export.csv').set(sa());
        assert.equal(res.status, 200, res.text);
      },
      réduction: async () => {
        const res = await request(app).put('/api/journal-administration/conservation').set(sa()).send({ jours: 1 });
        assert.deepEqual([res.status, res.body], [200, { conservationJours: 1 }]);
        const retour = await request(app).put('/api/journal-administration/conservation').set(sa()).send({ jours: 90 });
        assert.deepEqual([retour.status, retour.body], [200, { conservationJours: 90 }]);
      },
    };

    before(async () => {
      assert.ok(['127.0.0.1', 'localhost'].includes(source.hostname), 'seul un PostgreSQL local est autorisé');
      assert.notEqual(source.pathname.slice(1), nomBase);
      await administrationPg.connect();
      // Copie de la base modèle migrée une fois, sous verrou (mesure 3 du 12-12-2026, aides/base-modele.mjs).
      await creerBaseMigree(administrationPg, nomBase);
      baseCreee = true;
      await sql.connect();
      sqlConnecte = true;
      for (const nomVariable of NOMS_ENVIRONNEMENT) environnementAvant[nomVariable] = process.env[nomVariable];
      delete process.env.AZURE_TENANT_ID;
      delete process.env.AZURE_CLIENT_ID;
      process.env.DATABASE_URL = cible.toString();
      process.env.NODE_ENV = 'test';
      process.env.JWT_SECRET = 'secret-de-test-uniquement';
      process.env.BREAK_GLASS_EMAIL = 'secours@iris.test';
      process.env.BREAK_GLASS_TOKEN = 'jeton-de-secours-de-test-au-moins-32-caracteres';
      process.env.SUPERADMIN_EMAILS = 'secours@iris.test';
      request = (await import('supertest')).default;
      serveur = await import('../dist/index.js');
      app = serveur.app;
      appPrisma = serveur.prisma;
      const exercicesJs = await import('../dist/src/domaines/administration/exercices.js');
      ({ exerciceDe, clotureSuivante } = exercicesJs.default ?? exercicesJs);
      constantesJournal = await import('../dist/src/commun/journal-administration.js');
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      session = connexion.body.token;
      // Ligne de réglages de la société, fuseau de Paris.
      await sql.query('INSERT INTO "CompanySettings" ("id", "fuseauHoraire", "updatedAt") VALUES (\'singleton\', $1, CURRENT_TIMESTAMP) ON CONFLICT ("id") DO UPDATE SET "fuseauHoraire" = EXCLUDED."fuseauHoraire"', [PARIS]);
    });

    after(async () => {
      if (sqlConnecte) await sql.end().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      for (const nomVariable of NOMS_ENVIRONNEMENT) { if (environnementAvant[nomVariable] === undefined) delete process.env[nomVariable]; else process.env[nomVariable] = environnementAvant[nomVariable]; }
      if (baseCreee) await administrationPg.query(`DROP DATABASE IF EXISTS "${nomBase}" WITH (FORCE)`);
      await administrationPg.end().catch(() => {});
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Contrat des fonctions de la base et de la purge
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, périmètre 1 et 2 ; contrôle du cadrage, B2 (« maintenant » en argument, par défaut l'horloge de la base), N5 (STABLE,
    // sans SECURITY DEFINER ni SET), N7 (préfiltre « < maintenant − 10 ans + 1 jour »). Lectures écartées : une fonction IMMUTABLE
    // (elle lit des tables et l'heure) ; exécutée avec les droits de son propriétaire ou un search_path propre ; « maintenant »
    // sans valeur par défaut (le déclencheur et la purge l'appellent sans lui) ; une durée autre que dix ans, ou écrite ailleurs
    // qu'en années ; une purge qui ne lirait pas la fonction de la base (elle divergerait du déclencheur, qui annulerait toute la
    // purge, C3) ; un préfiltre sans le jour de marge (une entrée échue d'une clôture au 29-02 serait laissée par la purge : seule
    // l'horloge réelle d'un 01-03 le montrerait, d'où ce contrat écrit) ou à onze ans.
    // Petit lot (d), cadrage, périmètre 1 et 2 : même signature, une seule durée de dix ans, et le préfiltre de la purge inchangé
    // (ce qui est échu sous (d) l'est sous (c), dont l'échéance n'est jamais plus tardive).
    test('les fonctions de la base sont en plpgsql, STABLE, sans SECURITY DEFINER ni réglage propre ; « maintenant » vaut par défaut l’horloge de la base ; la purge lit la même fonction, après un préfiltre de dix ans moins un jour', async () => {
      for (const nomMigration of [MIGRATION, MIGRATION_DATE_PLUS_TARDIVE]) {
        const { rows: [migration] } = await sql.query('SELECT "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL AS ok FROM "_prisma_migrations" WHERE "migration_name" = $1', [nomMigration]);
        assert.equal(migration?.ok, true, `migration ${nomMigration} appliquée`);
      }
      const { rows } = await sql.query(`SELECT p.proname::text AS nom, pg_get_function_identity_arguments(p.oid) AS arguments, pg_get_function_result(p.oid) AS resultat,
          l.lanname::text AS langage, p.provolatile::text AS volatilite, p.prosecdef AS "securityDefiner", p.proconfig AS reglages, p.pronargdefaults::int AS defauts,
          pg_get_expr(p.proargdefaults, 0) AS "valeursParDefaut", p.prosrc AS corps
        FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN ('cloture_exercice_du_jour', 'conservation_dix_ans_echue') ORDER BY p.proname`);
      assert.deepEqual(rows.map(({ corps, ...r }) => r), [
        { nom: 'cloture_exercice_du_jour', arguments: 'jour date', resultat: 'date', langage: 'plpgsql', volatilite: 's', securityDefiner: false, reglages: null, defauts: 0, valeursParDefaut: null },
        { nom: 'conservation_dix_ans_echue', arguments: 'cree timestamp without time zone, maintenant timestamp with time zone', resultat: 'boolean', langage: 'plpgsql', volatilite: 's', securityDefiner: false, reglages: null, defauts: 1, valeursParDefaut: 'CURRENT_TIMESTAMP' },
      ]);
      const corps = rows.find((r) => r.nom === 'conservation_dix_ans_echue').corps;
      assert.deepEqual([...corps.matchAll(/make_interval\(\s*years\s*=>\s*(\d+)\s*\)/g)].map((m) => Number(m[1])), [constantesJournal.CONSERVATION_REFERENTIELS_ANS], 'une seule durée, en années, celle du code');
      assert.equal(constantesJournal.CONSERVATION_REFERENTIELS_ANS, 10);
      assert.ok(!/CURRENT_DATE|now\(\)|CURRENT_TIMESTAMP/i.test(corps), `le jour courant se lit dans « maintenant », jamais dans l’horloge de la session :\n${corps}`);

      const purge = constantesJournal.purgerJournalAdministration.toString();
      assert.match(purge, /"createdAt"\s*<\s*\(CURRENT_TIMESTAMP AT TIME ZONE 'UTC'\)\s*-\s*make_interval\(years => \$\{[^}]*CONSERVATION_REFERENTIELS_ANS\}::integer\)\s*\+\s*interval '1 day'/, `préfiltre de la purge : dix ans moins un jour :\n${purge}`);
      assert.match(purge, /AND\s+"conservation_dix_ans_echue"\("createdAt"\)/, `la purge lit la fonction de la base, sans « maintenant » :\n${purge}`);
      assert.ok(!/years => \$\{[^}]*\}::integer\)\s*\)/.test(purge), 'plus de purge des types protégés à dix ans depuis createdAt seul');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // (a) Recopie d'exerciceDe : comparaison jour par jour
    // ------------------------------------------------------------------------------------------------------------------

    // C3 et N2 : cloture_exercice_suivante recopie clotureSuivante. Lectures écartées : `cloture + interval '1 year'` (un 28-02 avec
    // « dernier jour » donnerait le 28-02-2028 au lieu du 29-02-2028 ; un 29-02 donnerait le 28-02 même avec « dernier jour »
    // l'année suivante bissextile, cas 2031 → 2032 non concerné) ; « dernier jour » sans regarder l'année suivante ; une année
    // bissextile lue « divisible par 4 » (2100) ; finFevrier nul lu comme vrai.
    test('la clôture suivante de la base est celle du code pour chaque clôture de 2026 à 2033 et chaque règle de février, siècles compris', async () => {
      const ecarts = [];
      for (const regle of [true, false, null]) {
        const { rows } = await sql.query('SELECT to_char(c, \'YYYY-MM-DD\') AS cloture, to_char("cloture_exercice_suivante"(c::date, $3), \'YYYY-MM-DD\') AS suivante FROM generate_series($1::date, $2::date, interval \'1 day\') AS c', ['2026-01-01', '2033-12-31', regle]);
        assert.equal(rows.length, 2922);
        for (const r of rows) if (r.suivante !== clotureSuivante(r.cloture, regle)) ecarts.push(`${r.cloture} (${regle}) : base ${r.suivante}, code ${clotureSuivante(r.cloture, regle)}`);
      }
      assert.deepEqual(ecarts.slice(0, 10), [], `${ecarts.length} écart(s)`);
      // Attendus écrits en dur (exercice-comptable-calcul.test.mjs).
      const attendus = [
        ['2027-06-30', null, '2028-06-30'], ['2027-02-28', true, '2028-02-29'], ['2027-02-28', false, '2028-02-28'], ['2028-02-29', true, '2029-02-28'],
        ['2031-02-28', true, '2032-02-29'], ['2031-02-28', null, '2032-02-28'], ['2099-02-28', true, '2100-02-28'], ['2399-02-28', true, '2400-02-29'],
      ];
      for (const [cloture, regle, suivante] of attendus) {
        const { rows: [r] } = await sql.query('SELECT to_char("cloture_exercice_suivante"($1::date, $2), \'YYYY-MM-DD\') AS s', [cloture, regle]);
        assert.equal(r.s, suivante, `${cloture} (${regle})`);
        assert.equal(clotureSuivante(cloture, regle), suivante, `code : ${cloture} (${regle})`);
      }
    });

    // C1, C3, N2 et N3 : jeux de exercice-comptable-calcul.test.mjs. Pour chaque jeu de lignes saisies, chaque jour de la plage
    // (qui commence avant la première ligne) donne en base la clôture que rend exerciceDe compilé, ou NULL quand il rend null ; des
    // attendus écrits en dur bornent chaque jeu, indépendamment du code. Lectures écartées : un exercice supposé avant la première
    // ligne ou sans ligne (31-12, douze mois en arrière) ; des bornes exclusives (le jour de clôture rattaché à l'exercice suivant) ;
    // une clôture déduite par `+ n * interval '1 year'` ou à jour fixe en fin février (règle de février perdue d'un exercice déduit
    // au suivant) ; la contiguïté ignorée (ligne non contiguë reprise) ; un exercice saisi de dix-huit, six ou vingt-quatre mois lu
    // comme de douze mois ; une seconde ligne contiguë ignorée.
    test('la clôture de l’exercice d’un jour, en base, est celle d’exerciceDe pour chaque jour : sans ligne, avant la première, lignes de douze, six, dix-huit et vingt-quatre mois, exercices déduits, fin février vraie ou fausse, lignes contiguës ou non', async () => {
      const jeux = [
        { nom: 'sans ligne', lignes: [], du: '2015-01-01', au: '2032-12-31', ancres: { '2015-01-01': null, '2026-12-17': null, '2032-12-31': null } },
        {
          nom: 'une ligne de douze mois clos le 30-06, puis exercices déduits', lignes: [['2026-07-01', '2027-06-30']], du: '2026-06-01', au: '2040-07-31',
          ancres: { '2026-06-30': null, '2026-07-01': '2027-06-30', '2027-06-30': '2027-06-30', '2027-07-01': '2028-06-30', '2028-02-29': '2028-06-30', '2031-03-15': '2031-06-30' },
        },
        {
          nom: 'clôture au 28-02, dernier jour de février', lignes: [['2026-03-01', '2027-02-28', true]], du: '2026-02-01', au: '2041-03-31',
          ancres: { '2026-02-28': null, '2027-02-28': '2027-02-28', '2028-02-28': '2028-02-29', '2028-02-29': '2028-02-29', '2028-03-01': '2029-02-28', '2032-02-29': '2032-02-29', '2040-02-29': '2040-02-29' },
        },
        {
          nom: 'clôture au 28-02, 28 février', lignes: [['2026-03-01', '2027-02-28', false]], du: '2026-02-01', au: '2041-03-31',
          ancres: { '2028-02-28': '2028-02-28', '2028-02-29': '2029-02-28', '2036-02-29': '2037-02-28' },
        },
        { nom: 'clôture au 29-02', lignes: [['2027-03-01', '2028-02-29', true]], du: '2027-02-01', au: '2041-03-31', ancres: { '2028-02-29': '2028-02-29', '2029-02-28': '2029-02-28', '2032-02-29': '2032-02-29', '2033-02-28': '2033-02-28' } },
        { nom: 'clôture au 28-02 d’une année bissextile', lignes: [['2027-03-01', '2028-02-28', false]], du: '2027-02-01', au: '2034-03-31', ancres: { '2028-02-28': '2028-02-28', '2028-02-29': '2029-02-28', '2032-02-29': '2033-02-28' } },
        { nom: 'exercice saisi de dix-huit mois', lignes: [['2026-07-01', '2027-12-31']], du: '2026-06-01', au: '2035-01-31', ancres: { '2027-06-30': '2027-12-31', '2027-07-01': '2027-12-31', '2028-01-01': '2028-12-31' } },
        { nom: 'exercice saisi de six mois', lignes: [['2026-01-01', '2026-06-30']], du: '2025-12-01', au: '2034-01-31', ancres: { '2026-06-30': '2026-06-30', '2026-07-01': '2027-06-30', '2026-12-31': '2027-06-30' } },
        { nom: 'exercice saisi de vingt-quatre mois', lignes: [['2026-01-01', '2027-12-31']], du: '2025-12-01', au: '2034-01-31', ancres: { '2026-12-31': '2027-12-31', '2028-01-01': '2028-12-31' } },
        {
          nom: 'deux lignes contiguës (clôture changée)', lignes: [['2025-01-01', '2025-12-31'], ['2026-01-01', '2026-06-30']], du: '2024-12-01', au: '2034-01-31',
          ancres: { '2024-12-31': null, '2025-12-31': '2025-12-31', '2026-03-15': '2026-06-30', '2026-12-12': '2027-06-30' },
        },
        {
          nom: 'ligne saisie après un exercice déduit', lignes: [['2025-01-01', '2025-12-31'], ['2027-01-01', '2027-09-30']], du: '2024-12-01', au: '2034-01-31',
          ancres: { '2026-06-15': '2026-12-31', '2027-05-01': '2027-09-30', '2027-10-01': '2028-09-30' },
        },
        // État que l'API ne produit pas (elle tient la contiguïté) : la ligne non contiguë est ignorée, comme par listeExercices.
        { nom: 'ligne non contiguë, ignorée', lignes: [['2025-01-01', '2025-12-31'], ['2026-03-01', '2027-02-28', true]], du: '2024-12-01', au: '2034-01-31', ancres: { '2026-02-15': '2026-12-31', '2026-06-15': '2026-12-31', '2027-02-28': '2027-12-31' } },
        { nom: 'ligne non contiguë, puis ligne contiguë à un exercice déduit', lignes: [['2025-01-01', '2025-12-31'], ['2026-03-01', '2026-09-30'], ['2027-01-01', '2027-06-30']], du: '2024-12-01', au: '2034-01-31', ancres: {} },
        { nom: 'fin février au passage de 2100', lignes: [['2098-03-01', '2099-02-28', true]], du: '2098-02-01', au: '2105-03-31', ancres: { '2100-02-28': '2100-02-28', '2100-03-01': '2101-02-28', '2104-02-29': '2104-02-29' } },
        { nom: 'fin février au passage de 2400', lignes: [['2398-03-01', '2399-02-28', true]], du: '2398-02-01', au: '2401-03-31', ancres: { '2400-02-28': '2400-02-29', '2400-02-29': '2400-02-29', '2400-03-01': '2401-02-28' } },
      ];
      for (const { nom: jeu, lignes, du, au, ancres } of jeux) {
        await poserExercices(lignes);
        const enBase = await cloturesSur(du, au);
        const lignesCode = lignes.map(([debut, cloture, finFevrier = null], rang) => ({ id: `L${rang}`, debut, cloture, finFevrier }));
        const ecarts = [];
        let jours = 0;
        for (let jour = du; jour <= au; jour = ajouterJours(jour, 1)) {
          jours += 1;
          const attendu = exerciceDe(lignesCode, jour)?.cloture ?? null;
          if (enBase[jour] !== attendu) ecarts.push(`${jour} : base ${enBase[jour]}, exerciceDe ${attendu}`);
        }
        assert.equal(Object.keys(enBase).length, jours, `${jeu} : un résultat par jour`);
        assert.deepEqual(ecarts.slice(0, 10), [], `${jeu} : ${ecarts.length} jour(s) où la base diffère d’exerciceDe`);
        for (const [jour, attendu] of Object.entries(ancres)) assert.equal(enBase[jour], attendu, `${jeu} : clôture de l’exercice du ${jour}`);
        if (!lignes.length) assert.ok(Object.values(enBase).every((cloture) => cloture === null), `${jeu} : aucun exercice supposé`);
      }
      const { rows: [nul] } = await sql.query('SELECT "cloture_exercice_du_jour"(NULL) AS c');
      assert.equal(nul.c, null, 'jour nul : exercice inconnu');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // (b) Dix ans échus : « maintenant » explicite
    // ------------------------------------------------------------------------------------------------------------------

    // Erratum E-1 de l'avis du 17-12-2026, option (d), et réponse de Nelson du 17-12-2026 (« Oui, la date la plus tardive ») ;
    // exemples de l'avis pour un exercice clos le 30-06 (cadrage du petit lot, périmètre 4) : entrées du 01-01, du 15-03 et du
    // 30-06-2027, fin du délai le 31-12-2037 ; entrées du 01-07 et du 15-12-2027, fin du délai le 30-06-2038 ; « la suppression
    // n'est possible que le lendemain ». Entrées à midi, heure de Paris ; « maintenant » à 23 h 59 min 59 s le jour de fin (faux) et
    // à minuit le lendemain (vrai), heure de Paris. Lectures écartées, chacune par au moins une ligne :
    //  - (c) seule, clôture de l'exercice plus dix ans, la règle d'avant ce lot : 01-01, 15-03 et 30-06-2027 supprimables dès le
    //    01-07-2037, 29-02-2028 dès le 01-07-2038 (faux attendu ces jours-là) ;
    //  - (b) seule, 31-12 de l'année plus dix ans : 01-07 et 15-12-2027 supprimables dès le 01-01-2038 (faux attendu) ;
    //  - (a), date de l'entrée plus dix ans : 01-01-2027 le 02-01-2037, 15-03-2027 le 16-03-2037, 01-07-2027 le 02-07-2037,
    //    15-12-2027 le 16-12-2037, 29-02-2028 le 01-03-2038 (faux attendu) ;
    //  - la plus précoce des deux dates (LEAST au lieu de GREATEST) : 15-03-2027 le 01-07-2037, 01-07-2027 le 01-01-2038 (faux) ;
    //  - le 31-12 de l'année de la clôture au lieu de celle de l'entrée : 01-07-2027 gardé jusqu'au 31-12-2038 (vrai attendu le
    //    01-07-2038) ; le 01-01 de l'année suivante au lieu du 31-12 : 15-03-2027 gardé le 01-01-2038 (vrai attendu) ;
    //  - le jour de fin tenu pour échu (`>=`) ; onze ans ; un jour courant lu en UTC (minuit à Paris est 23 h UTC la veille en
    //    hiver et 22 h UTC en été : le lendemain serait encore faux) ; CURRENT_DATE au lieu de « maintenant ».
    test('exemples de l’avis (erratum E-1, option (d)), exercice clos le 30-06 : les entrées du 01-01, du 15-03 et du 30-06-2027 se suppriment à partir du 01-01-2038 et non le 31-12-2037, celles du 01-07 et du 15-12-2027 à partir du 01-07-2038, heure de Paris', async () => {
      await poserFuseau(PARIS);
      await poserExercices([['2026-07-01', '2027-06-30']]);
      const p = (jourHeure) => `${jourHeure} ${PARIS}`;
      await verifierCas([
        // 01-01-2027 (12 h, heure d'hiver) : exercice clos le 30-06-2027 ; fin max(31-12-2027, 30-06-2027) + dix ans = 31-12-2037.
        ['2027-01-01 11:00:00', p('2037-01-02 00:00:00'), false, '01-01-2027, lendemain de la lecture (a)'],
        ['2027-01-01 11:00:00', p('2037-07-01 00:00:00'), false, '01-01-2027, lendemain de la lecture (c)'],
        ['2027-01-01 11:00:00', p('2037-12-31 23:59:59'), false, '01-01-2027, 31-12-2037, jour de fin'],
        ['2027-01-01 11:00:00', p('2038-01-01 00:00:00'), true, '01-01-2027, 01-01-2038, lendemain'],
        // 15-03-2027 : fin 31-12-2037.
        ['2027-03-15 11:00:00', p('2037-03-16 00:00:00'), false, '15-03-2027, lendemain de la lecture (a)'],
        ['2027-03-15 11:00:00', p('2037-07-01 00:00:00'), false, '15-03-2027, lendemain de la lecture (c) ou de la plus précoce des deux dates'],
        ['2027-03-15 11:00:00', p('2037-12-31 23:59:59'), false, '15-03-2027, 31-12-2037, jour de fin'],
        ['2027-03-15 11:00:00', p('2038-01-01 00:00:00'), true, '15-03-2027, 01-01-2038, lendemain'],
        // 30-06-2027 (12 h, heure d'été), dernier jour de l'exercice : fin 31-12-2037.
        ['2027-06-30 10:00:00', p('2037-07-01 00:00:00'), false, '30-06-2027, lendemain de la lecture (c)'],
        ['2027-06-30 10:00:00', p('2037-12-31 23:59:59'), false, '30-06-2027, 31-12-2037, jour de fin'],
        ['2027-06-30 10:00:00', p('2038-01-01 00:00:00'), true, '30-06-2027, 01-01-2038, lendemain'],
        // 01-07-2027 : exercice déduit, clos le 30-06-2028 ; fin max(31-12-2027, 30-06-2028) + dix ans = 30-06-2038.
        ['2027-07-01 10:00:00', p('2037-07-02 00:00:00'), false, '01-07-2027, lendemain de la lecture (a)'],
        ['2027-07-01 10:00:00', p('2038-01-01 00:00:00'), false, '01-07-2027, lendemain de la lecture (b) ou de la plus précoce des deux dates'],
        ['2027-07-01 10:00:00', p('2038-06-30 23:59:59'), false, '01-07-2027, 30-06-2038, jour de fin'],
        ['2027-07-01 10:00:00', p('2038-07-01 00:00:00'), true, '01-07-2027, 01-07-2038, lendemain (le 31-12 de l’année de la clôture garderait jusqu’au 31-12-2038)'],
        // 15-12-2027 : fin 30-06-2038.
        ['2027-12-15 11:00:00', p('2037-12-16 00:00:00'), false, '15-12-2027, lendemain de la lecture (a)'],
        ['2027-12-15 11:00:00', p('2038-01-01 00:00:00'), false, '15-12-2027, lendemain de la lecture (b)'],
        ['2027-12-15 11:00:00', p('2038-06-30 23:59:59'), false, '15-12-2027, 30-06-2038, jour de fin'],
        ['2027-12-15 11:00:00', p('2038-07-01 00:00:00'), true, '15-12-2027, 01-07-2038, lendemain'],
        // 29-02-2028 : exercice clos le 30-06-2028 ; fin max(31-12-2028, 30-06-2028) + dix ans = 31-12-2038.
        ['2028-02-29 11:00:00', p('2038-03-01 00:00:00'), false, '29-02-2028, lendemain de la lecture (a)'],
        ['2028-02-29 11:00:00', p('2038-07-01 00:00:00'), false, '29-02-2028, lendemain de la lecture (c)'],
        ['2028-02-29 11:00:00', p('2038-12-31 23:59:59'), false, '29-02-2028, 31-12-2038, jour de fin'],
        ['2028-02-29 11:00:00', p('2039-01-01 00:00:00'), true, '29-02-2028, 01-01-2039, lendemain'],
        // Bien avant, bien après.
        ['2027-03-15 11:00:00', p('2030-01-01 12:00:00'), false, '15-03-2027, trois ans après'],
        ['2027-03-15 11:00:00', p('2050-01-01 12:00:00'), true, '15-03-2027, vingt-trois ans après'],
        // Lendemain à Paris, pas encore en UTC, et l'inverse : en hiver (23 h UTC le 31-12 = minuit à Paris le 01-01) et en été
        // (22 h UTC le 30-06 = minuit à Paris le 01-07).
        ['2027-03-15 11:00:00', '2037-12-31 23:30:00+00', true, '15-03-2027, 00 h 30 à Paris le 01-01-2038, 23 h 30 UTC le jour de fin'],
        ['2027-03-15 11:00:00', '2037-12-31 22:59:59+00', false, '15-03-2027, 23 h 59 min 59 s à Paris le 31-12-2037'],
        ['2027-07-01 10:00:00', '2038-06-30 22:30:00+00', true, '01-07-2027, 00 h 30 à Paris le 01-07-2038, 22 h 30 UTC le jour de fin'],
        ['2027-07-01 10:00:00', '2038-06-30 21:59:59+00', false, '01-07-2027, 23 h 59 min 59 s à Paris le 30-06-2038'],
      ], 'exemples de l’erratum E-1 de l’avis');
    });

    // Cadrage du petit lot, périmètre 4 : « clôture au 31-12 inchangée » : les deux dates coïncident, et la règle (d) rend ce que
    // rendait (c). Et un premier exercice saisi de dix-huit mois (01-07-2026 au 31-12-2027) : pour une entrée de 2026, la clôture
    // est la plus tardive. Lectures écartées : (b) seule (l'entrée du 15-09-2026 serait supprimable le 01-01-2037) ; un jour de
    // fin tenu pour échu ; onze ans ; le 01-01 de l'année suivante au lieu du 31-12 (le lendemain serait encore faux).
    test('clôture au 31-12 : une entrée se supprime le lendemain du 31-12 de son année plus dix ans, comme avant ; pour un premier exercice de dix-huit mois, le lendemain de sa clôture plus dix ans, même pour une entrée de l’année précédente', async () => {
      await poserFuseau(PARIS);
      const p = (jourHeure) => `${jourHeure} ${PARIS}`;
      await poserExercices([['2026-01-01', '2026-12-31']]);
      await verifierCas([
        ['2026-01-01 11:00:00', p('2036-12-31 23:59:59'), false, '01-01-2026, 31-12-2036, jour de fin'],
        ['2026-01-01 11:00:00', p('2037-01-01 00:00:00'), true, '01-01-2026, 01-01-2037, lendemain'],
        ['2026-03-15 11:00:00', p('2036-12-31 23:59:59'), false, '15-03-2026, 31-12-2036, jour de fin'],
        ['2026-03-15 11:00:00', p('2037-01-01 00:00:00'), true, '15-03-2026, 01-01-2037, lendemain'],
        ['2026-12-31 11:00:00', p('2036-12-31 23:59:59'), false, '31-12-2026, jour de la clôture, 31-12-2036'],
        ['2026-12-31 11:00:00', p('2037-01-01 00:00:00'), true, '31-12-2026, jour de la clôture, 01-01-2037'],
        ['2027-03-15 11:00:00', p('2037-12-31 23:59:59'), false, '15-03-2027, exercice déduit clos le 31-12-2027, 31-12-2037'],
        ['2027-03-15 11:00:00', p('2038-01-01 00:00:00'), true, '15-03-2027, exercice déduit clos le 31-12-2027, 01-01-2038'],
      ], 'clôture au 31-12');
      await poserExercices([['2026-07-01', '2027-12-31']]);
      await verifierCas([
        ['2026-09-15 10:00:00', p('2037-01-01 00:00:00'), false, '15-09-2026, lendemain de la lecture (b)'],
        ['2026-09-15 10:00:00', p('2037-12-31 23:59:59'), false, '15-09-2026, 31-12-2037, jour de fin'],
        ['2026-09-15 10:00:00', p('2038-01-01 00:00:00'), true, '15-09-2026, 01-01-2038, lendemain'],
        ['2027-03-15 11:00:00', p('2037-12-31 23:59:59'), false, '15-03-2027, 31-12-2037, jour de fin'],
        ['2027-03-15 11:00:00', p('2038-01-01 00:00:00'), true, '15-03-2027, 01-01-2038, lendemain'],
      ], 'premier exercice de dix-huit mois');
    });

    // Choix C2 du cadrage du petit lot (« année civile de l'entrée » lue au fuseau de la société), le sens dangereux : une entrée
    // faite à 00 h 30, heure de Paris, le 01-01-2028 (23 h 30 UTC le 31-12-2027), dans un exercice clos le 30-06-2028, est de 2028 :
    // fin max(31-12-2028, 30-06-2028) + dix ans = 31-12-2038, supprimable à partir du 01-01-2039 seulement. Lue en UTC, son année
    // serait 2027 : fin max(31-12-2027, 30-06-2028) + dix ans = 30-06-2038, supprimable dès le 01-07-2038, six mois trop tôt.
    // Bornes exactes de minuit à Paris le 01-01-2028 (22 h 59 min 59 s et 23 h UTC). Le résultat ne dépend pas du fuseau de la
    // session PostgreSQL (UTC, Kiritimati à UTC+14, Los Angeles). Lectures écartées : l'année lue sur le timestamp UTC
    // (`extract(year FROM cree)`), la date entière lue en UTC (même effet), (c) seule (01-07-2038 vrai), un jour courant lu en UTC.
    test('année civile au fuseau de la société (C2) : l’entrée faite à 00 h 30, heure de Paris, le 01-01-2028 (31-12-2027 en UTC), d’un exercice clos le 30-06-2028, ne se supprime pas avant le 01-01-2039, et celle de 23 h 59 min 59 s le 31-12-2027 à partir du 01-07-2038, quel que soit le fuseau de la session', async () => {
      await poserFuseau(PARIS);
      const p = (jourHeure) => `${jourHeure} ${PARIS}`;
      const cas = [
        ['2027-12-31 23:30:00', p('2038-07-01 00:00:00'), false, '00 h 30 le 01-01-2028 à Paris, 01-07-2038 (l’année UTC, 2027, la rendrait supprimable)'],
        ['2027-12-31 23:30:00', p('2038-12-31 23:59:59'), false, '00 h 30 le 01-01-2028 à Paris, 31-12-2038, jour de fin'],
        ['2027-12-31 23:30:00', p('2039-01-01 00:00:00'), true, '00 h 30 le 01-01-2028 à Paris, 01-01-2039, lendemain'],
        ['2027-12-31 23:00:00', p('2038-07-01 00:00:00'), false, 'minuit le 01-01-2028 à Paris, 01-07-2038'],
        ['2027-12-31 23:00:00', p('2039-01-01 00:00:00'), true, 'minuit le 01-01-2028 à Paris, 01-01-2039'],
        ['2027-12-31 22:59:59', p('2038-06-30 23:59:59'), false, '23 h 59 min 59 s le 31-12-2027 à Paris, 30-06-2038, jour de fin'],
        ['2027-12-31 22:59:59', p('2038-07-01 00:00:00'), true, '23 h 59 min 59 s le 31-12-2027 à Paris, 01-07-2038, lendemain'],
        ['2027-12-31 22:30:00', p('2038-06-30 23:59:59'), false, '23 h 30 le 31-12-2027 à Paris, jour de fin'],
        ['2027-12-31 22:30:00', p('2038-07-01 00:00:00'), true, '23 h 30 le 31-12-2027 à Paris, lendemain'],
      ];
      await poserExercices([['2027-07-01', '2028-06-30']]);
      const { rows: [temoin] } = await sql.query('SELECT to_char(\'2027-12-31 23:30:00\'::timestamp, \'YYYY\') AS utc, to_char((\'2027-12-31 23:30:00\'::timestamp AT TIME ZONE \'UTC\') AT TIME ZONE $1, \'YYYY-MM-DD HH24:MI\') AS paris', [PARIS]);
      assert.deepEqual([temoin.utc, temoin.paris], ['2027', '2028-01-01 00:30'], 'l’entrée est de 2027 en UTC et du 01-01-2028 à Paris');
      try {
        for (const fuseauSession of ['UTC', 'Pacific/Kiritimati', 'America/Los_Angeles']) {
          await sql.query(`SET TIME ZONE '${fuseauSession}'`);
          await verifierCas(cas, `année civile au fuseau de la société, session ${fuseauSession}`);
        }
      } finally {
        await sql.query('SET TIME ZONE \'UTC\'');
      }
    });

    // C2 : `date + interval '10 years'` ; une clôture au 29-02 donne le 28-02 (exemple (a) de l'avis : 29-02-2028 → 28-02-2038).
    // Sous la règle (d), la clôture au 29-02-2028 ne borne le délai que pour les entrées de 2027 (31-12-2027 < 29-02-2028) ; pour
    // celles de 2028, le 31-12-2028 est le plus tardif. Lectures écartées : dix fois 365 jours ou 3 653 jours (le 01-03-2038 serait
    // encore faux : 29-02-2028 + 3 653 jours = 01-03-2038) ; un « 29-02-2038 » inexistant (make_date lèverait une erreur) ; une
    // clôture déduite au 29-02 tenue pour le 28-02 ; (c) seule (les entrées de 2028, et celle du 28-02-2027, seraient supprimables
    // dès le lendemain de leur clôture plus dix ans : faux attendu) ; (b) seule (l'entrée du 15-06-2027 le serait dès le 01-01-2038,
    // celle du 15-06-2026 dès le 01-01-2037 : faux attendu le 28-02 qui suit).
    test('une clôture au 29-02 plus dix ans tombe le 28-02 : l’entrée de l’année précédente se garde jusqu’au 28-02 et se supprime à partir du 01-03, que la clôture soit saisie ou déduite ; l’entrée de l’année de la clôture se garde jusqu’au 31-12 de son année plus dix ans', async () => {
      await poserFuseau(PARIS);
      const p = (jourHeure) => `${jourHeure} ${PARIS}`;
      await poserExercices([['2027-03-01', '2028-02-29', true]]);
      await verifierCas([
        // 15-06-2027 : fin max(31-12-2027, 29-02-2028) + dix ans = 28-02-2038.
        ['2027-06-15 10:00:00', p('2038-02-28 23:59:59'), false, 'clôture saisie au 29-02-2028, entrée de 2027, 28-02-2038'],
        ['2027-06-15 10:00:00', p('2038-03-01 00:00:00'), true, 'clôture saisie au 29-02-2028, entrée de 2027, 01-03-2038'],
        // Dernière seconde du 29-02-2028 à Paris : fin max(31-12-2028, 29-02-2028) + dix ans = 31-12-2038.
        ['2028-02-29 22:59:59', p('2038-03-01 00:00:00'), false, 'dernière seconde du 29-02-2028 à Paris, 01-03-2038 (lecture (c))'],
        ['2028-02-29 22:59:59', p('2038-12-31 23:59:59'), false, 'dernière seconde du 29-02-2028 à Paris, 31-12-2038, jour de fin'],
        ['2028-02-29 22:59:59', p('2039-01-01 00:00:00'), true, 'dernière seconde du 29-02-2028 à Paris, 01-01-2039, lendemain'],
        // Minuit à Paris le 01-03-2028 : exercice suivant, clos le 28-02-2029 ; fin max(31-12-2028, 28-02-2029) + dix ans = 28-02-2039.
        ['2028-02-29 23:00:00', p('2039-02-28 23:59:59'), false, 'minuit à Paris le 01-03-2028 : exercice suivant, clos le 28-02-2029'],
        ['2028-02-29 23:00:00', p('2039-03-01 00:00:00'), true, 'exercice suivant, clos le 28-02-2029, lendemain de son anniversaire'],
      ], 'clôture saisie au 29-02');
      await poserExercices([['2026-03-01', '2027-02-28', true]]);
      await verifierCas([
        // Exercice déduit du 01-03-2027 au 29-02-2028 : 15-06-2027, fin 28-02-2038.
        ['2027-06-15 10:00:00', p('2038-02-28 23:59:59'), false, 'clôture déduite au 29-02-2028, entrée de 2027, 28-02-2038'],
        ['2027-06-15 10:00:00', p('2038-03-01 00:00:00'), true, 'clôture déduite au 29-02-2028, entrée de 2027, 01-03-2038'],
        // 10-01-2028, même exercice : fin max(31-12-2028, 29-02-2028) + dix ans = 31-12-2038.
        ['2028-01-10 11:00:00', p('2038-03-01 00:00:00'), false, 'clôture déduite au 29-02-2028, entrée de 2028, 01-03-2038 (lecture (c))'],
        ['2028-01-10 11:00:00', p('2038-12-31 23:59:59'), false, 'clôture déduite au 29-02-2028, entrée de 2028, 31-12-2038'],
        ['2028-01-10 11:00:00', p('2039-01-01 00:00:00'), true, 'clôture déduite au 29-02-2028, entrée de 2028, 01-01-2039'],
        // Exercice saisi clos le 28-02-2027 : 15-06-2026, fin max(31-12-2026, 28-02-2027) + dix ans = 28-02-2037.
        ['2026-06-15 10:00:00', p('2037-02-28 23:59:59'), false, 'clôture saisie au 28-02-2027, entrée de 2026, 28-02-2037'],
        ['2026-06-15 10:00:00', p('2037-03-01 00:00:00'), true, 'clôture saisie au 28-02-2027, entrée de 2026, 01-03-2037'],
        // 28-02-2027, jour de cette clôture : fin max(31-12-2027, 28-02-2027) + dix ans = 31-12-2037.
        ['2027-02-28 11:00:00', p('2037-03-01 00:00:00'), false, 'clôture saisie au 28-02-2027, entrée du jour de clôture, 01-03-2037 (lecture (c))'],
        ['2027-02-28 11:00:00', p('2037-12-31 23:59:59'), false, 'clôture saisie au 28-02-2027, entrée du jour de clôture, 31-12-2037'],
        ['2027-02-28 11:00:00', p('2038-01-01 00:00:00'), true, 'clôture saisie au 28-02-2027, entrée du jour de clôture, 01-01-2038'],
      ], 'clôture déduite au 29-02');
    });

    // B2 du contrôle du cadrage, le sens dangereux : l'entrée de 00 h 30, heure de Paris, le premier jour de l'exercice suivant
    // (23 h 30 UTC le jour de la clôture, heure d'hiver pour une clôture au 31-12 ; 22 h 30 et 23 h 30 UTC, soit 00 h 30 et 01 h 30
    // à Paris, heure d'été, pour une clôture au 30-06) relève de l'exercice suivant : supprimable un an plus tard que l'exercice
    // clos. Et le critère du cadrage : l'entrée de 23 h 30 à Paris le jour de la clôture relève de l'exercice clos. Bornes exactes
    // de minuit à Paris (22 h 59 min 59 s et 23 h UTC en hiver ; 21 h 59 min 59 s et 22 h UTC en été). Le résultat ne dépend pas du
    // fuseau de la session PostgreSQL (UTC, Kiritimati à UTC+14, Los Angeles). Règle (d) : pour la clôture au 30-06-2027, l'entrée
    // de l'exercice clos se garde jusqu'au 31-12-2027 plus dix ans (31-12 plus tardif), celle de l'exercice suivant jusqu'au
    // 30-06-2038 ; la date UTC rattacherait l'entrée de 00 h 30 le 01-07-2027 à l'exercice clos, supprimable dès le 01-01-2038, six
    // mois trop tôt (faux attendu le 15-01-2038). Lectures écartées : `"createdAt"::date`, la date UTC (l'entrée de 00 h 30 serait
    // supprimable un an trop tôt pour la clôture au 31-12, six mois pour celle au 30-06) ; un seul `AT TIME ZONE fuseau` sur le timestamp sans fuseau,
    // qui le lit comme une heure de Paris et décale à l'envers ; `(cree AT TIME ZONE 'UTC')::date`, qui dépend du fuseau de la
    // session ; un jour courant lu au fuseau de la session ou en UTC.
    test('fuseau (B2) : l’entrée faite à 00 h 30 ou 01 h 30, heure de Paris, le premier jour de l’exercice suivant relève de cet exercice, et celle de 23 h 30 le jour de la clôture de l’exercice clos, quel que soit le fuseau de la session', async () => {
      await poserFuseau(PARIS);
      const p = (jourHeure) => `${jourHeure} ${PARIS}`;
      const hiver = [
        // Clôture au 31-12-2026 ; exercice suivant déduit, clos le 31-12-2027.
        ['2026-12-31 23:30:00', '2037-06-15 12:00:00+00', false, '00 h 30 le 01-01-2027 à Paris, mi-2037 (la date UTC la rattacherait à 2026)'],
        ['2026-12-31 23:30:00', p('2037-01-01 00:00:00'), false, '00 h 30 le 01-01-2027 à Paris, lendemain de la clôture de 2026 plus dix ans'],
        ['2026-12-31 23:30:00', p('2037-12-31 23:59:59'), false, '00 h 30 le 01-01-2027 à Paris, jour anniversaire de la clôture de 2027'],
        ['2026-12-31 23:30:00', p('2038-01-01 00:00:00'), true, '00 h 30 le 01-01-2027 à Paris, lendemain'],
        ['2026-12-31 23:00:00', p('2037-12-31 23:59:59'), false, 'minuit le 01-01-2027 à Paris'],
        ['2026-12-31 22:59:59', p('2037-01-01 00:00:00'), true, '23 h 59 min 59 s le 31-12-2026 à Paris'],
        ['2026-12-31 22:30:00', p('2036-12-31 23:59:59'), false, '23 h 30 le 31-12-2026 à Paris, jour anniversaire'],
        ['2026-12-31 22:30:00', p('2037-01-01 00:00:00'), true, '23 h 30 le 31-12-2026 à Paris, lendemain'],
        ['2026-12-31 22:30:00', '2036-12-31 23:00:00+00', true, '23 h 30 le 31-12-2026 à Paris, minuit à Paris le lendemain (23 h UTC le jour anniversaire)'],
      ];
      const ete = [
        // Clôture au 30-06-2027 ; exercice suivant déduit, clos le 30-06-2028. Fin du délai : 31-12-2037 pour l'exercice clos
        // (31-12-2027 plus tardif que sa clôture), 30-06-2038 pour l'exercice suivant.
        ['2027-06-30 22:30:00', '2038-01-15 12:00:00+00', false, '00 h 30 le 01-07-2027 à Paris, mi-janvier 2038 (la date UTC la rattacherait à l’exercice clos)'],
        ['2027-06-30 23:30:00', '2038-01-15 12:00:00+00', false, '01 h 30 le 01-07-2027 à Paris, mi-janvier 2038'],
        ['2027-06-30 23:30:00', p('2038-06-30 23:59:59'), false, '01 h 30 le 01-07-2027 à Paris, jour de fin de l’exercice suivant'],
        ['2027-06-30 23:30:00', p('2038-07-01 00:00:00'), true, '01 h 30 le 01-07-2027 à Paris, lendemain'],
        ['2027-06-30 22:00:00', p('2038-01-01 00:00:00'), false, 'minuit le 01-07-2027 à Paris, 01-01-2038'],
        ['2027-06-30 22:00:00', p('2038-06-30 23:59:59'), false, 'minuit le 01-07-2027 à Paris, 30-06-2038'],
        ['2027-06-30 21:59:59', p('2037-12-31 23:59:59'), false, '23 h 59 min 59 s le 30-06-2027 à Paris, 31-12-2037, jour de fin'],
        ['2027-06-30 21:59:59', p('2038-01-01 00:00:00'), true, '23 h 59 min 59 s le 30-06-2027 à Paris, 01-01-2038, lendemain'],
        ['2027-06-30 21:30:00', p('2037-12-31 23:59:59'), false, '23 h 30 le 30-06-2027 à Paris, jour de fin'],
        ['2027-06-30 21:30:00', p('2038-01-01 00:00:00'), true, '23 h 30 le 30-06-2027 à Paris, lendemain'],
      ];
      try {
        for (const fuseauSession of ['UTC', 'Pacific/Kiritimati', 'America/Los_Angeles']) {
          await sql.query(`SET TIME ZONE '${fuseauSession}'`);
          await poserExercices([['2026-01-01', '2026-12-31']]);
          await verifierCas(hiver, `clôture au 31-12, heure d’hiver, session ${fuseauSession}`);
          await poserExercices([['2026-07-01', '2027-06-30']]);
          await verifierCas(ete, `clôture au 30-06, heure d’été, session ${fuseauSession}`);
        }
      } finally {
        await sql.query('SET TIME ZONE \'UTC\'');
      }
    });

    // C4 et contrôle du cadrage, C4 et N4 : fuseau de CompanySettings ; Europe/Paris s'il est vide, nul, fait d'espaces ou si la
    // ligne manque (FUSEAU_HORAIRE_PAR_DEFAUT) ; un fuseau invalide rend faux (aucune suppression), sans erreur. Les bornes de
    // minuit à Paris (UTC+1 en hiver, UTC+2 en été) fixent le décalage lu. Lectures écartées : un fuseau vide lu comme UTC ou comme
    // le fuseau de la session (l'entrée de 23 h UTC le 31-12 relèverait de 2026) ; le fuseau de la société ignoré (UTC et Tahiti
    // donneraient les résultats de Paris) ; un jour courant lu en UTC (à Tahiti, UTC−10, 09 h 59 UTC le 01-07 ou le 01-01 est encore
    // la veille : l'entrée serait supprimable un jour trop tôt) ; l'année civile de l'entrée lue en UTC et non au fuseau de la
    // société (C2 du petit lot (d) : à Tahiti, 09 h 59 min 59 s UTC le 01-01-2027 est encore le 31-12-2026, entrée de 2026 gardée
    // jusqu'au 30-06-2037 seulement ; lue en UTC, elle serait de 2027, gardée jusqu'au 31-12-2037) ; un fuseau invalide qui ferait
    // échouer la fonction, donc la purge et la lecture du journal, ou qui vaudrait UTC ou Paris (inchangé par le petit lot (d)).
    test('fuseau de la société : vide, nul, fait d’espaces ou sans ligne de réglages, il vaut Europe/Paris ; UTC et Tahiti déplacent les jours ; un fuseau invalide ne rend jamais une entrée supprimable', async () => {
      const p = (jourHeure) => `${jourHeure} ${PARIS}`;
      await poserExercices([['2026-01-01', '2026-12-31']]);
      // Bornes de Paris, heure d'hiver.
      const commeParis = [
        ['2026-12-31 22:59:59', p('2037-01-01 00:00:00'), true, '23 h 59 min 59 s le 31-12-2026 à Paris : exercice 2026'],
        ['2026-12-31 23:00:00', p('2037-06-15 12:00:00'), false, 'minuit le 01-01-2027 à Paris : exercice 2027'],
        ['2026-12-31 23:00:00', p('2038-01-01 00:00:00'), true, 'minuit le 01-01-2027 à Paris, lendemain de la clôture de 2027 plus dix ans'],
        ['2026-12-31 22:30:00', '2036-12-31 22:59:59+00', false, 'exercice 2026, 23 h 59 min 59 s le 31-12-2036 à Paris'],
        ['2026-12-31 22:30:00', '2036-12-31 23:00:00+00', true, 'exercice 2026, minuit le 01-01-2037 à Paris'],
      ];
      for (const fuseau of [PARIS, '', '   ', null]) {
        await poserFuseau(fuseau);
        await verifierCas(commeParis, `fuseau ${JSON.stringify(fuseau)}`);
      }
      // Sans ligne de réglages : supprimée le temps d'une transaction, puis rétablie.
      await sql.query('BEGIN');
      try {
        await sql.query('DELETE FROM "CompanySettings"');
        assert.equal((await sql.query('SELECT count(*)::int AS n FROM "CompanySettings"')).rows[0].n, 0, 'aucune ligne de réglages');
        await verifierCas(commeParis, 'sans ligne de réglages');
      } finally {
        await sql.query('ROLLBACK');
      }
      // UTC : l'entrée de 23 h UTC le 31-12-2026 relève de 2026, et le jour courant est celui d'UTC.
      await poserFuseau('UTC');
      await verifierCas([
        ['2026-12-31 23:30:00', '2037-01-01 00:00:00+00', true, 'fuseau UTC : 23 h 30 UTC le 31-12-2026, exercice 2026'],
        ['2026-12-31 23:30:00', '2036-12-31 23:59:59+00', false, 'fuseau UTC : jour anniversaire'],
        ['2026-12-31 22:30:00', '2036-12-31 23:30:00+00', false, 'fuseau UTC : 00 h 30 à Paris le 01-01-2037, encore le 31-12 en UTC'],
      ], 'fuseau UTC');
      // Tahiti (UTC−10, sans heure d'été) : le jour courant y retarde sur UTC. Exercice clos le 30-06-2027 : entrée de 2026, fin
      // 30-06-2037 (clôture plus tardive) ; entrée de 2027 du même exercice, fin 31-12-2037 ; exercice suivant, fin 30-06-2038.
      await poserFuseau('Pacific/Tahiti');
      await poserExercices([['2026-07-01', '2027-06-30']]);
      await verifierCas([
        ['2026-12-15 22:00:00', '2037-07-01 09:59:59+00', false, 'Tahiti : entrée du 15-12-2026, 23 h 59 min 59 s le 30-06-2037, jour de fin (déjà le 01-07 en UTC)'],
        ['2026-12-15 22:00:00', '2037-07-01 10:00:00+00', true, 'Tahiti : entrée du 15-12-2026, minuit le 01-07-2037'],
        ['2027-03-15 22:00:00', '2037-07-01 10:00:00+00', false, 'Tahiti : entrée du 15-03-2027, minuit le 01-07-2037 (lecture (c))'],
        ['2027-03-15 22:00:00', '2038-01-01 09:59:59+00', false, 'Tahiti : entrée du 15-03-2027, 23 h 59 min 59 s le 31-12-2037, jour de fin (déjà le 01-01 en UTC)'],
        ['2027-03-15 22:00:00', '2038-01-01 10:00:00+00', true, 'Tahiti : entrée du 15-03-2027, minuit le 01-01-2038'],
        ['2027-07-01 09:59:59', '2038-01-01 10:00:00+00', true, 'Tahiti : 23 h 59 min 59 s le 30-06-2027, exercice clos le 30-06-2027, minuit le 01-01-2038'],
        ['2027-07-01 10:00:00', '2038-01-01 10:00:00+00', false, 'Tahiti : minuit le 01-07-2027, exercice suivant, minuit le 01-01-2038'],
        ['2027-07-01 10:00:00', '2038-07-01 09:59:59+00', false, 'Tahiti : minuit le 01-07-2027, exercice suivant, 23 h 59 min 59 s le 30-06-2038'],
        ['2027-07-01 10:00:00', '2038-07-01 10:00:00+00', true, 'Tahiti : minuit le 01-07-2027, exercice suivant, minuit le 01-07-2038'],
        // Année civile lue à Tahiti (C2) : 09 h 59 min 59 s UTC le 01-01-2027 est le 31-12-2026 à Tahiti, 10 h UTC le 01-01-2027.
        ['2027-01-01 09:59:59', '2037-07-01 10:00:00+00', true, 'Tahiti : 23 h 59 min 59 s le 31-12-2026, entrée de 2026, minuit le 01-07-2037 (l’année UTC, 2027, la garderait)'],
        ['2027-01-01 10:00:00', '2037-07-01 10:00:00+00', false, 'Tahiti : minuit le 01-01-2027, entrée de 2027, minuit le 01-07-2037'],
        ['2027-01-01 10:00:00', '2038-01-01 10:00:00+00', true, 'Tahiti : minuit le 01-01-2027, entrée de 2027, minuit le 01-01-2038'],
      ], 'fuseau Pacific/Tahiti');
      // Fuseau invalide : jamais supprimable, sans erreur.
      await poserExercices([['2026-01-01', '2026-12-31']]);
      for (const fuseau of ['Mars/Olympus', 'Europe/Pariss']) {
        await poserFuseau(fuseau);
        await verifierCas([
          ['2026-06-15 10:00:00', '2100-01-01 12:00:00+00', false, `fuseau ${fuseau}, entrée de 2026 en 2100`],
          ['2026-12-31 22:30:00', '2037-01-01 12:00:00+00', false, `fuseau ${fuseau}, lendemain à Paris comme en UTC`],
        ], `fuseau invalide ${fuseau}`);
      }
      await poserFuseau(PARIS);
    });

    // C4 : chacun des douze fuseaux que l'application admet pour la société (FUSEAUX_HORAIRES_FRANCAIS de commun/dates.ts,
    // fuseauHoraireEntrepriseValide), d'UTC−4 à UTC+11, Marquises à UTC−9 h 30 comprises. Minuit au fuseau, le lendemain de la
    // clôture (01-07-2027) et le premier jour de l'année civile suivante (01-01-2028), calculé par PostgreSQL depuis un littéral, et
    // contrôlé par jourCivilEntreprise (le jour civil que montre l'application, calculé par Intl) : la dernière seconde du jour de
    // clôture relève de l'exercice clos, minuit de l'exercice suivant ; la dernière seconde du 31-12-2027 relève de l'année 2027,
    // minuit de 2028 (C2 du petit lot (d)) ; le jour courant se lit au même fuseau. Règle (d), exercice clos le 30-06-2027 : fin
    // 31-12-2037 pour la dernière seconde du 30-06-2027 ; 30-06-2038 pour minuit le 01-07-2027 et pour la dernière seconde du
    // 31-12-2027 ; 31-12-2038 pour minuit le 01-01-2028. Lectures écartées : la date UTC de l'entrée (pour un fuseau à l'est
    // d'UTC, minuit le lendemain de la clôture est encore le jour de la clôture en UTC : l'entrée serait supprimable six mois trop
    // tôt ; à l'ouest, la dernière seconde du jour de clôture est déjà le lendemain en UTC) ; l'année lue en UTC (à l'est, minuit le
    // 01-01-2028 est encore 2027 en UTC : supprimable dès le 01-07-2038 ; à l'ouest, la dernière seconde du 31-12-2027 est déjà 2028
    // en UTC) ; le jour courant en UTC (à l'ouest, 23 h 59 min 59 s le jour de fin est déjà le lendemain en UTC : supprimable un jour
    // trop tôt) ; un fuseau de la société lu autrement par la base que par l'application ; (c) seule et (b) seule.
    test('chacun des douze fuseaux admis pour la société : la dernière seconde du jour de clôture relève de l’exercice clos et minuit le lendemain de l’exercice suivant, la dernière seconde du 31-12 de son année et minuit le 01-01 de l’année suivante, au jour civil que montre l’application, et le jour courant se lit au même fuseau', async () => {
      const FUSEAUX = [
        'Europe/Paris', 'America/Guadeloupe', 'America/Martinique', 'America/Cayenne', 'America/Miquelon', 'Indian/Mayotte', 'Indian/Reunion',
        'Pacific/Noumea', 'Pacific/Wallis', 'Pacific/Tahiti', 'Pacific/Marquesas', 'Pacific/Gambier',
      ];
      for (const fuseau of FUSEAUX) assert.equal(serveur.fuseauHoraireEntrepriseValide(fuseau), true, `${fuseau} admis par l’application`);
      await poserExercices([['2026-07-01', '2027-06-30']]);
      // Minuit au fuseau un jour donné, et la seconde qui précède, en UTC (texte).
      const bornesMinuit = async (jour, fuseau) => (await sql.query(`SELECT to_char(($1::timestamp AT TIME ZONE $2) AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') AS minuit,
          to_char((($1::timestamp AT TIME ZONE $2) - interval '1 second') AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') AS veille`, [`${jour} 00:00:00`, fuseau])).rows[0];
      try {
        for (const fuseau of FUSEAUX) {
          await poserFuseau(fuseau);
          const b = await bornesMinuit('2027-07-01', fuseau);
          const an = await bornesMinuit('2028-01-01', fuseau);
          // Témoin de l'application (Intl), sur les instants UTC lus en texte.
          const jourAppli = (instant) => serveur.jourCivilEntreprise(new Date(`${instant.replace(' ', 'T')}Z`), fuseau);
          assert.equal(jourAppli(b.minuit), '2027-07-01', `${fuseau} : minuit (${b.minuit} UTC) est le 01-07-2027 pour l’application`);
          assert.equal(jourAppli(b.veille), '2027-06-30', `${fuseau} : ${b.veille} UTC est le 30-06-2027 pour l’application`);
          assert.equal(jourAppli(an.minuit), '2028-01-01', `${fuseau} : minuit (${an.minuit} UTC) est le 01-01-2028 pour l’application`);
          assert.equal(jourAppli(an.veille), '2027-12-31', `${fuseau} : ${an.veille} UTC est le 31-12-2027 pour l’application`);
          assert.notEqual(b.minuit.slice(11), '00:00:00', `${fuseau} : minuit local diffère de minuit UTC, sans quoi le cas ne prouverait rien`);
          assert.ok(an.minuit.slice(0, 4) === '2027' || an.veille.slice(0, 4) === '2028', `${fuseau} : minuit le 01-01-2028 est de 2027 en UTC (à l’est), ou la seconde qui le précède de 2028 (à l’ouest), sans quoi le cas de l’année ne prouverait rien`);
          const f = (jourHeure) => `${jourHeure} ${fuseau}`;
          await verifierCas([
            [b.veille, f('2037-12-31 23:59:59'), false, 'dernière seconde du jour de clôture, 31-12-2037, jour de fin'],
            [b.veille, f('2038-01-01 00:00:00'), true, 'dernière seconde du jour de clôture, 01-01-2038, lendemain'],
            [b.minuit, f('2038-01-01 00:00:00'), false, 'minuit le lendemain de la clôture, exercice suivant, 01-01-2038'],
            [b.minuit, f('2038-06-30 23:59:59'), false, 'minuit le lendemain de la clôture, jour de fin de l’exercice suivant'],
            [b.minuit, f('2038-07-01 00:00:00'), true, 'minuit le lendemain de la clôture, lendemain du jour de fin de l’exercice suivant'],
            [an.veille, f('2038-06-30 23:59:59'), false, 'dernière seconde du 31-12-2027, jour de fin'],
            [an.veille, f('2038-07-01 00:00:00'), true, 'dernière seconde du 31-12-2027, 01-07-2038, lendemain'],
            [an.minuit, f('2038-07-01 00:00:00'), false, 'minuit le 01-01-2028, entrée de 2028, 01-07-2038'],
            [an.minuit, f('2038-12-31 23:59:59'), false, 'minuit le 01-01-2028, 31-12-2038, jour de fin'],
            [an.minuit, f('2039-01-01 00:00:00'), true, 'minuit le 01-01-2028, 01-01-2039, lendemain'],
          ], `fuseau ${fuseau}`);
        }
      } finally {
        await poserFuseau(PARIS);
      }
    });

    // C1 et repli de l'avis : « quand l'exercice de l'entrée n'est pas connu (paramètre vide, ou entrée antérieure au premier
    // exercice connu) : aucune purge des types protégés » ; variante « veille du début du premier exercice » non retenue (C1).
    // Repli inchangé par le petit lot (d) (erratum E-1 : « Le repli sans exercice connu reste le même ») : le 31-12 de l'année de
    // l'entrée ne la rend jamais supprimable sans exercice (l'entrée de 2015 ou de 2026, en 2100). Le premier jour du premier
    // exercice, compté à Paris, le rend connu (00 h 30 à Paris le 01-07-2026 = 22 h 30 UTC le 30-06) : fin max(31-12-2026,
    // 30-06-2027) + dix ans = 30-06-2037. Lecture écartée de plus : (b) seule sans exercice (l'entrée de 2026 supprimable en 2100).
    // Lectures écartées : une entrée sans exercice tenue pour échue (dix ans depuis createdAt, l'ancienne règle) ; la variante
    // (l'entrée du 30-06-2026 deviendrait supprimable le 01-07-2036) ; la date UTC (l'entrée de 00 h 30 à Paris le 01-07-2026
    // serait tenue pour antérieure au premier exercice, et jamais supprimée) ; une entrée nulle tenue pour échue.
    test('exercice inconnu : sans exercice saisi, ou pour une entrée antérieure au premier exercice, une entrée n’est jamais supprimable, même en 2100 ; le premier jour du premier exercice, à Paris, la rend connue', async () => {
      await poserFuseau(PARIS);
      const p = (jourHeure) => `${jourHeure} ${PARIS}`;
      await poserExercices([]);
      await verifierCas([
        ['2000-01-01 12:00:00', '2100-01-01 12:00:00+00', false, 'sans exercice, entrée de 2000 en 2100'],
        ['2026-06-15 10:00:00', '2100-01-01 12:00:00+00', false, 'sans exercice, entrée de 2026 en 2100'],
      ], 'sans exercice saisi');
      await poserExercices([['2026-07-01', '2027-06-30']]);
      await verifierCas([
        ['2026-06-30 10:00:00', '2100-01-01 12:00:00+00', false, 'veille du premier exercice, en 2100'],
        ['2026-06-30 10:00:00', p('2036-07-01 00:00:00'), false, 'veille du premier exercice, lendemain de la variante écartée'],
        ['2026-06-30 21:59:59', '2100-01-01 12:00:00+00', false, '23 h 59 min 59 s le 30-06-2026 à Paris, en 2100'],
        ['2015-01-01 12:00:00', '2100-01-01 12:00:00+00', false, 'entrée de 2015, en 2100'],
        ['2026-06-30 22:30:00', p('2037-06-30 23:59:59'), false, '00 h 30 le 01-07-2026 à Paris, premier jour du premier exercice, jour anniversaire'],
        ['2026-06-30 22:30:00', p('2037-07-01 00:00:00'), true, '00 h 30 le 01-07-2026 à Paris, premier jour du premier exercice, lendemain'],
      ], 'entrée antérieure au premier exercice');
      const { rows: [nul] } = await sql.query('SELECT "conservation_dix_ans_echue"(NULL::timestamp, \'2100-01-01 00:00:00+00\'::timestamptz) AS r');
      assert.equal(nul.r, false, 'entrée nulle : jamais supprimable');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // (c) Horloge réelle : purge et suppression directe
    // ------------------------------------------------------------------------------------------------------------------

    // Critères observables 1, 2, 4 et 5 du cadrage d'E6 (2), B2, et règle (d) du petit lot (erratum E-1 ; réponse de Nelson du
    // 17-12-2026), à l'horloge réelle de la base, par chacun des quatre chemins de la purge (démarrage, lecture, export, réduction de
    // la durée à 1 jour). Aujourd'hui D (Paris) : une clôture à la « veille » (clôture + dix ans = D − 1, ou avant pour un 29-02)
    // est échue ; une clôture à l'« anniversaire » (clôture + dix ans = D, ou après) ne l'est pas. Sous (d), seule la clôture borne
    // exactement D (le 31-12 d'une année plus dix ans ne vaut D − 1 que le 01-01) : les entrées dont l'échéance se joue à la clôture
    // sont écrites dans l'année civile qui précède celle de la clôture (exerciceAcheval), dont le 31-12 plus dix ans est passé.
    //
    // Deux entrées dépendent du jour (simulation hors dépôt de chaque jour de 2027 à 2030, sans écart) : l'entrée du jour de la
    // clôture échue, et celle de 00 h 30, heure de Paris, le 01-01 de l'année de cette clôture (23 h 30 UTC le 31-12 de l'année
    // d'avant). Toutes deux sont de l'année de la clôture échue : gardées tant que le 31-12 de cette année plus dix ans n'est pas
    // passé, soit tous les jours sauf le 01-01 (la clôture échue est alors un 31-12, et elles le sont aussi). Le 01-01, (c) et (d)
    // coïncident à l'horloge réelle pour toute entrée dont l'exercice est connu : aucun cas ne peut les départager ce jour-là ; les
    // cas à « maintenant » explicite, plus haut, les départagent tous les jours.
    //
    // Lectures écartées : (c) seule, la règle d'avant ce lot (l'entrée du jour de la clôture échue, et celle de 00 h 30 le 01-01,
    // seraient supprimées, sauf le 01-01) ; (b) seule, 31-12 de l'année plus dix ans (les entrées de l'année précédente d'un
    // exercice clos à l'anniversaire seraient supprimées) ; l'année civile lue en UTC (l'entrée de 00 h 30 le 01-01, de l'année
    // précédente en UTC, serait supprimée, sauf le 01-01) ; le jour anniversaire tenu pour échu (`>=`) ; la purge à dix ans depuis
    // createdAt (les entrées du lendemain de la clôture échue, de l'anniversaire, et celle d'avant le premier exercice, plus vieilles
    // que dix ans, seraient supprimées) ; la date UTC de l'entrée (l'entrée de 00 h 30 à Paris le lendemain de la clôture, 23 h 30 ou
    // 22 h 30 UTC le jour de la clôture, serait supprimée un an trop tôt) ; un exercice inconnu tenu pour échu (l'entrée antérieure
    // au premier exercice serait supprimée) ; un préfiltre qui écarterait la dernière seconde de l'année précédente ; la purge des
    // types protégés qui échouerait et annulerait toute la purge (les entrées des autres types resteraient) ; les autres types gardés.
    for (const chemin of Object.keys(CHEMINS)) {
      test(`purge au ${chemin === 'démarrage' ? 'démarrage' : chemin === 'lecture' ? 'moment de la lecture' : chemin === 'export' ? 'moment de l’export' : 'moment de la réduction de la durée à 1 jour'} : une entrée protégée dont le 31-12 de l’année et la clôture de l’exercice sont passés de plus de dix ans est supprimée ; celle dont le 31-12 de l’année plus dix ans n’est pas passé, le jour anniversaire de la clôture, avant le premier exercice ou à 00 h 30 le lendemain de la clôture reste, et sa suppression directe est refusée`, async () => {
        await poserFuseau(PARIS);
        const jour = await jourParis();
        const { anniversaire, veille } = await bornesDuJour(jour);
        const precedente = finAnneePrecedente(veille);
        const annee = veille.slice(0, 4);
        // Le 31-12 de l'année de la clôture échue plus dix ans est-il encore à venir ? Oui sauf le 01-01 (clôture échue au 31-12).
        const anneeEnCours = veille.slice(5) !== '12-31';
        assert.equal(plusAns(`${annee}-12-31`, 10) >= jour, anneeEnCours, `31-12-${annee} plus dix ans, au ${jour}`);

        // Exercice échu : clos la veille, au sens des dix ans, commencé dans l'année civile précédente.
        await poserExercices([exerciceAcheval(veille)]);
        const echues = PROTEGES.flatMap((type) => [
          entree(type, ajouterJours(precedente, -50), '12:00:00', `${chemin} exercice échu, année précédente, milieu`),
          entree(type, precedente, '23:59:59', `${chemin} exercice échu, dernière seconde de l’année précédente`),
        ]);
        const gardees = PROTEGES.flatMap((type) => [
          entree(type, ajouterJours(veille, 1), '00:30:00', `${chemin} lendemain de la clôture échue, 00 h 30`),
          entree(type, ajouterJours(precedente, -100), '12:00:00', `${chemin} veille du premier exercice`),
        ]);
        const deLAnnee = PROTEGES.flatMap((type) => [
          entree(type, veille, '12:00:00', `${chemin} exercice échu, jour de la clôture`),
          entree(type, `${annee}-01-01`, '00:30:00', `${chemin} exercice échu, 00 h 30 le 01-01 de l’année de la clôture`),
        ]);
        const autres = AUTRES.map((type) => entree(type, ajouterJours(precedente, -50), '12:00:00', `${chemin} autre type`));
        await vieillir([...echues, ...gardees, ...deLAnnee, ...autres]);
        // Témoin B2 : l'entrée de 00 h 30 à Paris le lendemain de la clôture porte en UTC la date du jour de la clôture échue.
        const datesUtc = async (entrees) => (await sql.query('SELECT DISTINCT to_char("createdAt", \'YYYY-MM-DD\') AS d FROM "JournalAdministration" WHERE "id" = ANY($1::text[])', [entrees.map((e) => e.id)])).rows.map((r) => r.d);
        assert.deepEqual(await datesUtc(gardees.filter((e) => e.heure === '00:30:00')), [veille], 'l’entrée de 00 h 30 à Paris est datée en UTC du jour de la clôture');
        // Témoin C2 : l'entrée de 00 h 30 à Paris le 01-01 porte en UTC le 31-12 de l'année précédente.
        assert.deepEqual(await datesUtc(deLAnnee.filter((e) => e.heure === '00:30:00')), [precedente], 'l’entrée de 00 h 30 le 01-01 à Paris est de l’année précédente en UTC');
        await CHEMINS[chemin]();
        const restent = anneeEnCours ? [...gardees, ...deLAnnee] : gardees;
        await verifierPurge(`${chemin}, exercice échu`, restent, [...echues, ...autres, ...(anneeEnCours ? [] : deLAnnee)]);
        for (const e of restent) await suppressionRefusee(e, MESSAGE_EXERCICE, `${chemin} : suppression directe de « ${nom(e)} »`);

        // Exercice non échu : clos le jour anniversaire, au sens des dix ans, commencé dans l'année civile précédente.
        await poserExercices([exerciceAcheval(anniversaire)]);
        const precedenteAnniversaire = finAnneePrecedente(anniversaire);
        const anniversaires = PROTEGES.flatMap((type) => [
          entree(type, ajouterJours(precedenteAnniversaire, -50), '12:00:00', `${chemin} jour anniversaire, année précédente, milieu`),
          entree(type, precedenteAnniversaire, '23:59:59', `${chemin} jour anniversaire, dernière seconde de l’année précédente`),
          entree(type, anniversaire, '23:59:59', `${chemin} jour anniversaire, dernière seconde`),
        ]);
        await vieillir(anniversaires);
        await CHEMINS[chemin]();
        await verifierPurge(`${chemin}, jour anniversaire`, [...anniversaires, ...restent], []);
        for (const e of anniversaires) await suppressionRefusee(e, MESSAGE_EXERCICE, `${chemin} : suppression directe de « ${nom(e)} »`);
      });
    }

    // Critère 4 du cadrage d'E6 (2) et C3, et règle (d) : la base elle-même, sans passer par la purge. Lectures écartées : un
    // déclencheur qui compterait encore dix ans depuis createdAt (l'entrée sans exercice, de plus de dix ans, se supprimerait ;
    // celle de l'exercice échu aussi, mais pas pour la bonne raison) ; un déclencheur plus strict que la purge (l'entrée échue
    // refusée : la purge échouerait, C3) ; un déclencheur resté à (c) (l'entrée du jour de la clôture échue se supprimerait, sauf le
    // 01-01, où (c) et (d) coïncident) ; le contrôle de la durée réglée perdu ou placé après (l'entrée récente recevrait le message
    // de l'exercice) ; un fuseau invalide qui rendrait l'entrée supprimable ou ferait échouer la purge (les autres types resteraient).
    test('suppression directe : la base supprime une entrée protégée dont le 31-12 de l’année et la clôture de l’exercice sont passés de plus de dix ans, et refuse, avec le message des deux dates, celle de l’année de la clôture tant que son 31-12 plus dix ans n’est pas passé, celle dont l’exercice n’est pas connu ou dont le fuseau est invalide ; une entrée récente garde le message de la durée réglée', async () => {
      await poserFuseau(PARIS);
      const jour = await jourParis();
      const { veille } = await bornesDuJour(jour);
      const precedente = finAnneePrecedente(veille);
      const anneeEnCours = veille.slice(5) !== '12-31';
      const anciennes = PROTEGES.map((type) => entree(type, ajouterJours(precedente, -50), '12:00:00', 'directe exercice échu'));
      const deLAnnee = PROTEGES.map((type) => entree(type, veille, '12:00:00', 'directe jour de la clôture échue'));
      await vieillir([...anciennes, ...deLAnnee]);

      // Sans exercice : refusée, même à plus de dix ans.
      await poserExercices([]);
      for (const e of anciennes) await suppressionRefusee(e, MESSAGE_EXERCICE, `sans exercice : « ${nom(e)} »`);
      // Fuseau invalide, exercice échu : refusée ; la purge passe, sans supprimer ces entrées, et supprime les autres types.
      await poserExercices([exerciceAcheval(veille)]);
      await poserFuseau('Mars/Olympus');
      const autres = AUTRES.map((type) => entree(type, ajouterJours(precedente, -50), '12:00:00', 'directe fuseau invalide autre type'));
      await vieillir(autres);
      for (const e of anciennes) await suppressionRefusee(e, MESSAGE_EXERCICE, `fuseau invalide : « ${nom(e)} »`);
      await serveur.initDb();
      await verifierPurge('fuseau invalide, purge au démarrage', [...anciennes, ...deLAnnee], autres);
      // Fuseau rétabli : chaque entrée de l'année précédente se supprime ; celle du jour de la clôture échue, de l'année de cette
      // clôture, reste refusée tant que le 31-12 de cette année plus dix ans n'est pas passé (tous les jours sauf le 01-01).
      await poserFuseau(PARIS);
      for (const e of anciennes) await suppressionAdmise(e, `exercice échu : « ${nom(e)} »`);
      for (const e of deLAnnee) {
        if (anneeEnCours) await suppressionRefusee(e, MESSAGE_EXERCICE, `jour de la clôture échue, 31-12 de son année plus dix ans à venir : « ${nom(e)} »`);
        else await suppressionAdmise(e, `jour de la clôture échue au 31-12, le 01-01 : « ${nom(e)} »`);
      }

      // Entrée récente, écrite horodatage forcé actif : la durée réglée passe la première, message inchangé.
      const recente = { id: randomUUID(), type: 'SOCIETE', auteurNom: `TEST conservation ${suffixe} récente SOCIETE` };
      await sql.query('INSERT INTO "JournalAdministration" ("id", "domaine", "type", "action", "auteurNom", "reserveSuperAdmin") VALUES ($1, \'REGLAGES\', \'SOCIETE\', \'MODIFICATION\', $2, true)', [recente.id, recente.auteurNom]);
      await suppressionRefusee(recente, MESSAGE_DUREE, 'entrée récente');
    });
  });
}
