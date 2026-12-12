// Lot « Date de clôture de l'exercice » : routes, droits, journal et contraintes de la base, sur PostgreSQL jetable.
//
// Décision appliquée : message de Nelson du 12-12-2026 (vers 16:50 UTC), en réponse à K-1b Q9, mot pour mot : « la date de
// clôture de l'exercice n'est pas forcément le 31-12. Elle varie selon la société. Elle doit donc être un paramètre de la
// société, modifiable dans les paramètres de la société, et non une valeur écrite en dur. » ; « tant qu'il n'est pas renseigné,
// Iris ne suppose aucune date. » Avis de l'expert-comptable du 12-12-2026 : RC-1 (valeur à l'installation vide) et RC-2 (dates
// complètes, règle de février, exercices contigus, clôture passée figée : BOI-BIC-DECLA-30-10-20-40 § 140).
// Cadrage v3 du lot (forme A ; § 3, API et journal ; § 9, règles 1 à 7 et micro-arbitrages, choix par défaut, à confirmer ;
// § 10, critères observables ; § 11, « API sur PostgreSQL jetable : tout le § 10, droits compris, journal (avant, après, type
// SOCIETE gardé dix ans) et contraintes en base »), contrat d'implémentation (routes, messages exacts, codes, journal) et ses
// précisions du 12-12-2026 (apostrophe typographique). Contrôle de cohérence, T1 : 403 du directeur, de l'assistante technique
// et des autres types ; PUT identique sans entrée au journal ; deux premières saisies concurrentes sans 500 (le contrat les
// sérialise : la seconde vaut correction) ; 28-02 d'une année bissextile avec « dernier jour » refusé.
//
// Dates (cadrage § 10) : une première saisie contient aujourd'hui et dure 24 mois au plus ; des dates fixes cesseraient de
// passer. Les tests calculent donc leurs dates à partir du jour civil de la société (fuseau de CompanySettings), et le premier
// test, sans base, vérifie ces choix pour chaque jour de 2026 à 2045. L'état « clôture passée » est créé par écriture SQL
// directe, sans horloge ni variable d'environnement (N9). Deux tests figent en plus l'horloge du processus (`mock.timers`,
// `Date` seulement, jamais dans le futur, comme api.test.mjs) : l'un prouve que « aujourd'hui » est le jour du fuseau de la
// société, l'autre rejoue par l'API les exemples du § 10 au 12-12-2026, février compris.
//
// Chaque refus vérifie son statut, son message exact (un 400 dû à la borne de 24 mois ne passe pas pour un refus de février),
// et l'empreinte de toute la base : rien n'est écrit, ni l'exercice ni le journal.
//
// Fichier à base propre (aides/base-modele.mjs) : il vide la table ExerciceComptable et change le fuseau de la société, ce que
// les fichiers qui tournent en parallèle ne doivent pas voir. Il ne suppose l'ordre d'aucun autre fichier. Sans
// TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test, { after, before, describe, mock } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Exercice comptable : saisie de l’exercice en cours par le super administrateur, lecture par tout compte connecté, journal et contraintes de la base';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const MIGRATION = '20261212180000_exercice_comptable';

// Messages exacts du contrat, apostrophe typographique (précision du 12-12-2026).
const REFUS = {
  debut: 'La date de début de l’exercice doit être valide au format JJ-MM-AAAA.',
  cloture: 'La date de clôture de l’exercice doit être valide au format JJ-MM-AAAA.',
  debutRequis: 'La date de début de l’exercice en cours est requise.',
  ordre: 'La clôture de l’exercice doit être postérieure à son début.',
  cloturePassee: 'La clôture de l’exercice en cours ne peut pas être antérieure à aujourd’hui.',
  debutFutur: 'L’exercice saisi doit être l’exercice en cours : son début ne peut pas être postérieur à aujourd’hui.',
  duree: 'Un exercice ne peut pas durer plus de 24 mois.',
  fevrierChoix: 'Pour une clôture au 28-02, précisez la règle de fin février : dernier jour de février ou 28 février.',
  fevrier29: 'Une clôture au 29-02 suit la règle du dernier jour de février.',
  fevrier28Bissextile: 'Une clôture au 28-02 d’une année bissextile suit la règle du 28 février.',
  fevrierHors: 'La règle de fin février ne s’applique qu’à une clôture au 28-02 ou au 29-02.',
  confirmation: 'La confirmation de durée doit être vraie ou fausse.',
  debutFige: 'Une clôture d’exercice est déjà passée : le début de l’exercice en cours ne se change plus.',
  effacementFige: 'Une clôture d’exercice est déjà passée : les dates de l’exercice ne s’effacent plus.',
  concurrence: 'Les dates de l’exercice viennent d’être modifiées par ailleurs : rechargez la page et recommencez.',
  superAdmin: 'Accès réservé au super administrateur',
};
const confirmez = (debut, cloture) => `L’exercice du ${fr(debut)} au ${fr(cloture)} ne dure pas douze mois : confirmez cette durée.`;

// --- Jours civils (AAAA-MM-JJ), calculés ici sans le code du lot ---
const JOUR_MS = 86_400_000;
const ajouterJours = (jour, n) => new Date(Date.parse(`${jour}T00:00:00.000Z`) + n * JOUR_MS).toISOString().slice(0, 10);
// Comme `date + interval 'n months'` de PostgreSQL : même jour, ramené au dernier jour du mois visé (témoin comparé à PostgreSQL
// dans le test des contraintes).
const ajouterMois = (jour, n) => {
  const [a, m, j] = jour.split('-').map(Number);
  const premier = new Date(Date.UTC(a, m - 1 + n, 1));
  const dernier = new Date(Date.UTC(premier.getUTCFullYear(), premier.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(premier.getUTCFullYear(), premier.getUTCMonth(), Math.min(j, dernier))).toISOString().slice(0, 10);
};
const annee = (jour) => Number(jour.slice(0, 4));
const mois = (jour) => Number(jour.slice(5, 7));
const quantieme = (jour) => Number(jour.slice(8, 10));
const bissextile = (a) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
const fr = (jour) => `${jour.slice(8, 10)}-${jour.slice(5, 7)}-${jour.slice(0, 4)}`;
const enIso = (jour) => `${jour}T00:00:00.000Z`;
const finFevrier = (jour) => mois(jour) === 2 && quantieme(jour) >= 28;
// Règle de février admise pour une clôture (cadrage § 2.5) : 29-02 → vrai ; 28-02 d'une année bissextile → faux ; 28-02 d'une
// autre année → au choix (vrai ici) ; autre date → nulle.
const regleAdmise = (cloture) => (!finFevrier(cloture) ? null : quantieme(cloture) === 29 ? true : !bissextile(annee(cloture)));
// Clôture suivante (cadrage § 2.2 et contrat) : même jour et même mois l'année suivante ; fin février selon la règle.
const suivante = (cloture, regle) => (finFevrier(cloture)
  ? `${annee(cloture) + 1}-02-${regle && bissextile(annee(cloture) + 1) ? '29' : '28'}`
  : `${annee(cloture) + 1}${cloture.slice(4)}`);
const estDouzeMois = (debut, cloture, regle) => suivante(ajouterJours(debut, -1), regle) === cloture;
// Corps d'une saisie : dates en JJ-MM-AAAA, règle de février admise quand elle s'applique (pour isoler les autres refus).
const saisie = (debut, cloture, extra = {}) => {
  const regle = regleAdmise(cloture);
  return { ...(debut ? { debut: fr(debut) } : {}), cloture: fr(cloture), ...(regle === null ? {} : { finFevrier: regle }), ...extra };
};
// Exercice de `dureeMois` mois qui contient `jour` : début au plus 90 jours avant, de quantième 13 à 28 (ni lisible comme un
// mois, ni ramené à une fin de mois), clôture hors de février (aucune règle de février à donner).
const exerciceDe = (jour, dureeMois) => {
  for (let recul = 0; recul <= 90; recul += 1) {
    const debut = ajouterJours(jour, -recul);
    const cloture = ajouterJours(ajouterMois(debut, dureeMois), -1);
    if (quantieme(debut) >= 13 && quantieme(debut) <= 28 && mois(cloture) !== 2) return { debut, cloture };
  }
  throw new Error(`aucun exercice de ${dureeMois} mois autour du ${jour}`);
};
// Premier 28-02 d'une année non bissextile après `jour` (atteignable : 24 mois au plus après `jour`, vérifié par le témoin).
const prochain28FevrierNonBissextile = (jour) => {
  for (let a = annee(jour); ; a += 1) if (!bissextile(a) && `${a}-02-28` > jour) return `${a}-02-28`;
};
// État « clôture passée » écrit en base : un exercice de douze mois clos dix jours avant `jour` ; l'exercice en cours, déduit,
// commence le lendemain.
const exerciceClos = (jour, recul = 10) => {
  const cloture = ajouterJours(jour, -recul);
  return { debut: ajouterJours(ajouterMois(cloture, -12), 1), cloture, finFevrier: regleAdmise(cloture) };
};
const dureeEnMoisTemoin = (debut, cloture) => {
  let n = 0;
  while (ajouterMois(debut, n + 1) <= ajouterJours(cloture, 1)) n += 1;
  return n;
};

// Témoin des dates choisies, sans base : chaque choix vaut pour chaque jour de 2026 à 2045 ; aucun test ne cessera de passer à
// une date donnée (cadrage § 10), ni ne passera pour une autre raison que la sienne.
test('exercice comptable, témoin des dates calculées par les tests HTTP : chaque choix tient pour chaque jour de 2026 à 2045', () => {
  assert.equal(ajouterMois('2026-01-31', 1), '2026-02-28');
  assert.equal(ajouterMois('2028-02-29', 24), '2030-02-28');
  assert.equal(suivante('2027-02-28', true), '2028-02-29');
  assert.equal(suivante('2027-02-28', false), '2028-02-28');
  for (let jour = '2026-01-01'; jour <= '2045-12-31'; jour = ajouterJours(jour, 1)) {
    const douze = exerciceDe(jour, 12);
    assert.ok(douze.debut <= jour && jour <= douze.cloture && estDouzeMois(douze.debut, douze.cloture, null) && !finFevrier(douze.cloture), `douze mois au ${jour}`);
    const dixHuit = exerciceDe(jour, 18);
    assert.ok(dixHuit.debut <= jour && jour <= dixHuit.cloture && dureeEnMoisTemoin(dixHuit.debut, dixHuit.cloture) === 18 && !estDouzeMois(dixHuit.debut, dixHuit.cloture, null), `dix-huit mois au ${jour}`);
    const vingtCinq = exerciceDe(jour, 25);
    assert.ok(vingtCinq.cloture > ajouterMois(vingtCinq.debut, 24), `vingt-cinq mois au ${jour}`);
    const fevrier = prochain28FevrierNonBissextile(jour);
    assert.ok(fevrier > jour && fevrier <= ajouterMois(jour, 24) && regleAdmise(fevrier) === true, `28-02 non bissextile atteignable au ${jour} : ${fevrier}`);
    const clos = exerciceClos(jour);
    const enCours = { debut: ajouterJours(clos.cloture, 1), cloture: suivante(clos.cloture, clos.finFevrier) };
    assert.ok(clos.cloture < jour && clos.debut < clos.cloture && clos.cloture <= ajouterMois(clos.debut, 24), `exercice clos au ${jour}`);
    assert.ok(enCours.debut <= jour && jour <= enCours.cloture, `exercice en cours déduit au ${jour}`);
    const ancien = exerciceClos(jour, 400);
    assert.ok(suivante(ancien.cloture, ancien.finFevrier) < jour, `exercice déduit clos au ${jour}`);
  }
});

const ADMINISTRATION = [['AD', 'ADMIN'], ['AD-COM', 'ADMIN', { estCommercial: true }], ['DIR', 'DIRECTEUR']];
const AUTRES_TYPES = [
  ['RESP', 'RESPONSABLE'], ['CT', 'CONDUCTEUR_TRAVAUX'], ['TECH', 'TECHNICIEN'], ['COM', 'COMMERCIAL'], ['DC', 'DIRECTEUR_COMMERCIAL'],
  ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE'], ['CPT-FINANCE', 'COMPTABLE', { accesFinance: true }], ['AT', 'ASSISTANTE_TECHNIQUE'],
];
const NON_SUPER_ADMIN = [...ADMINISTRATION, ...AUTRES_TYPES].map(([cle]) => cle);
const ETAT_VIDE = { renseigne: false, exerciceEnCours: null, exercices: [] };
// Élément de la liste (contrat, GET : { debut, cloture, finFevrier, saisi, statut }, dates à minuit UTC).
const element = (debut, cloture, regle, saisi, statut) => ({ debut: enIso(debut), cloture: enIso(cloture), finFevrier: regle, saisi, statut });
const etat = (...exercices) => ({ renseigne: true, exerciceEnCours: exercices.find((e) => e.statut === 'EN_COURS') ?? null, exercices });
const libelle = (debut, cloture) => `Exercice du ${fr(debut)} au ${fr(cloture)}`;
const auJournal = (debut, cloture, regle) => ({ exerciceDebut: enIso(debut), exerciceCloture: enIso(cloture), exerciceFinFevrier: regle });

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_exercice_${randomBytes(6).toString('hex')}`;
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenance.toString() });
    let baseCreee = false;
    const environnementAvant = {};
    const NOMS_ENVIRONNEMENT = ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID'];

    let request; let app; let prisma; let appPrisma; let jwt; let constantesJournal;
    let session = '';
    let secours = null;
    const comptes = {};
    let cleLecture = null;
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}`;

    // --- Appels ---
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    const sa = () => entete(session);
    const par = (cle) => (cle === 'SA' ? sa() : entete(jwt.sign({ id: comptes[cle].id }, process.env.JWT_SECRET)));
    const lire = (auth = sa()) => { const r = request(app).get('/api/company/exercices'); return auth ? r.set(auth) : r; };
    const enregistrer = (corps, auth = sa()) => { const r = request(app).put('/api/company/exercice-en-cours'); return (auth ? r.set(auth) : r).send(corps ?? {}); };
    const effacer = (auth = sa()) => { const r = request(app).delete('/api/company/exercices'); return auth ? r.set(auth) : r; };
    const ok = async (reponse, statut = 200) => {
      const res = await reponse;
      assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${res.status} ${JSON.stringify(res.body)}`);
      return res.body;
    };

    // --- Jour civil de la société ---
    const fuseauSociete = async () => (await prisma.$queryRaw`SELECT "fuseauHoraire" FROM "CompanySettings" WHERE "id" = 'singleton'`)[0].fuseauHoraire;
    const parties = (fuseau, instant, options) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, ...options }).formatToParts(instant).map((p) => [p.type, p.value]));
    const jourDans = (fuseau, instant = new Date()) => { const p = parties(fuseau, instant, { year: 'numeric', month: '2-digit', day: '2-digit' }); return `${p.year}-${p.month}-${p.day}`; };
    // Aujourd'hui au fuseau de la société, hors des dix dernières secondes de la journée : un test ne chevauche pas minuit (#366).
    const aujourdhui = async () => {
      const fuseau = await fuseauSociete();
      const p = parties(fuseau, new Date(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
      const reste = JOUR_MS - ((Number(p.hour) * 60 + Number(p.minute)) * 60 + Number(p.second)) * 1000;
      if (reste < 10_000) await new Promise((r) => setTimeout(r, reste + 1_000));
      return jourDans(fuseau);
    };

    // --- État de la base ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(['ExerciceComptable', 'JournalAdministration', 'CompanySettings'].every((t) => tables.includes(t)), `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await prisma.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]);
    const lignes = () => prisma.$queryRaw`SELECT "id", to_char("debut", 'YYYY-MM-DD') AS "debut", to_char("cloture", 'YYYY-MM-DD') AS "cloture", "finFevrier", "updatedAt" FROM "ExerciceComptable" ORDER BY "debut"`;
    const datesEnBase = async () => (await lignes()).map(({ debut, cloture, finFevrier: regle }) => ({ debut, cloture, finFevrier: regle }));
    const inserer = async (debut, cloture, regle = regleAdmise(cloture)) => {
      const id = randomUUID();
      assert.equal(await prisma.$executeRawUnsafe('INSERT INTO "ExerciceComptable" ("id", "debut", "cloture", "finFevrier", "updatedAt") VALUES ($1, $2::date, $3::date, $4, CURRENT_TIMESTAMP)', id, debut, cloture, regle), 1);
      return id;
    };
    // Remise à zéro en tête de chaque test : table des exercices vide (écriture directe, sans journal), fuseau de Paris.
    const remettre = async () => {
      await prisma.$executeRawUnsafe('DELETE FROM "ExerciceComptable"');
      await prisma.$executeRawUnsafe('UPDATE "CompanySettings" SET "fuseauHoraire" = \'Europe/Paris\' WHERE "id" = \'singleton\'');
    };
    const journalSociete = () => prisma.journalAdministration.findMany({ where: { type: 'SOCIETE' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const entreesDe = async (appel) => {
      const avant = new Set((await journalSociete()).map((e) => e.id));
      const res = await appel();
      return { res, entrees: (await journalSociete()).filter((e) => !avant.has(e.id)) };
    };
    // Un refus : statut, corps exact ({ error } par défaut), empreinte de toute la base inchangée.
    const refuse = async (appel, statut, attendu, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      assert.deepEqual(res.body, typeof attendu === 'string' ? { error: attendu } : attendu, quoi);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };
    const saisieRefusee = (corps, message, quoi) => refuse(() => enregistrer(corps), 400, message, quoi);
    // Contrainte de la base, par écriture directe : code SQL et nom de la contrainte, rien n'est écrit.
    const refuseeParLaBase = async (debut, cloture, regle, code, contrainte, quoi) => {
      const avant = await empreinte();
      await assert.rejects(inserer(debut, cloture, regle), (erreur) => {
        assert.ok(String(erreur.message).includes(code), `${quoi} : code ${code} attendu, obtenu ${erreur.message}`);
        assert.ok(String(erreur.message).includes(contrainte), `${quoi} : contrainte ${contrainte} attendue, obtenu ${erreur.message}`);
        return true;
      }, quoi);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
    };
    // Écriture directe admise par la base (témoin), aussitôt retirée.
    const admiseParLaBase = async (debut, cloture, regle, quoi) => {
      const id = await inserer(debut, cloture, regle).catch((erreur) => assert.fail(`${quoi} : refusée par la base : ${erreur.message}`));
      await prisma.$executeRawUnsafe('DELETE FROM "ExerciceComptable" WHERE "id" = $1', id);
    };
    // Attend que `n` requêtes de la base soient bloquées, dont une au moins par la session `pid` (pg_blocking_pids), au plus six
    // secondes. La seconde de deux requêtes qui attendent la même ligne attend la première, et non la session qui la tient.
    const attendreBloquees = async (pid, n, quoi) => {
      let etat = { bloquees: 0, directes: 0 };
      for (let tour = 0; tour < 300 && (etat.bloquees < n || etat.directes < 1); tour += 1) {
        [etat] = await prisma.$queryRaw`SELECT count(*) FILTER (WHERE cardinality(pg_blocking_pids(pid)) > 0)::int AS bloquees,
          count(*) FILTER (WHERE ${pid}::int = ANY(pg_blocking_pids(pid)))::int AS directes
          FROM pg_stat_activity WHERE datname = current_database() AND pid <> ${pid}::int`;
        if (etat.bloquees < n || etat.directes < 1) await new Promise((r) => setTimeout(r, 20));
      }
      assert.ok(etat.bloquees >= n && etat.directes >= 1, `${quoi} : ${etat.bloquees} requête(s) bloquée(s) (${etat.directes} par la session de test), ${n} attendue(s)`);
    };

    before(async () => {
      assert.ok(['127.0.0.1', 'localhost'].includes(source.hostname), 'seul un PostgreSQL local est autorisé');
      assert.notEqual(source.pathname.slice(1), nomBase);
      await administrationPg.connect();
      // Copie de la base modèle migrée une fois, sous verrou (mesure 3 du 12-12-2026, aides/base-modele.mjs).
      await creerBaseMigree(administrationPg, nomBase);
      baseCreee = true;
      for (const nom of NOMS_ENVIRONNEMENT) environnementAvant[nom] = process.env[nom];
      delete process.env.AZURE_TENANT_ID;
      delete process.env.AZURE_CLIENT_ID;
      process.env.DATABASE_URL = cible.toString();
      process.env.NODE_ENV = 'test';
      process.env.JWT_SECRET = 'secret-de-test-uniquement';
      process.env.BREAK_GLASS_EMAIL = 'secours@iris.test';
      process.env.BREAK_GLASS_TOKEN = 'jeton-de-secours-de-test-au-moins-32-caracteres';
      process.env.SUPERADMIN_EMAILS = 'secours@iris.test';
      request = (await import('supertest')).default;
      const serveur = await import('../dist/index.js');
      app = serveur.app;
      appPrisma = serveur.prisma;
      const { PrismaClient } = await import('@prisma/client');
      prisma = new PrismaClient({ datasources: { db: { url: cible.toString() } } });
      jwt = (await import('jsonwebtoken')).default;
      constantesJournal = await import('../dist/src/commun/journal-administration.js');
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      session = connexion.body.token;
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      // Ligne de la société et fuseau de Paris (journalisé ici, avant tout test).
      await ok(request(app).put('/api/company').set(sa()).send({ fuseauHoraire: 'Europe/Paris' }));
      for (const [cle, role, extra = {}] of [['SA2', 'SUPERADMIN'], ...ADMINISTRATION, ...AUTRES_TYPES]) {
        const s = suffixe();
        comptes[cle] = await prisma.user.create({ data: { email: `exercice.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST Exercice ${cle} ${s}`, role, ...extra } });
      }
      const cle = await ok(request(app).post('/api/admin/api-keys').set(sa()).send({ nom: `TEST Exercice clé ${suffixe()}`, scopes: ['company:read'] }), 201);
      cleLecture = entete(cle.apiKey);
    });

    after(async () => {
      mock.timers.reset();
      await prisma?.$disconnect().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      for (const nom of NOMS_ENVIRONNEMENT) { if (environnementAvant[nom] === undefined) delete process.env[nom]; else process.env[nom] = environnementAvant[nom]; }
      if (baseCreee) await administrationPg.query(`DROP DATABASE IF EXISTS "${nomBase}" WITH (FORCE)`);
      await administrationPg.end().catch(() => {});
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Base : table, contraintes, installation
    // ------------------------------------------------------------------------------------------------------------------

    // Contrat, « Base » : colonnes et types, trois contraintes nommées. Cadrage § 14 : « la table naît vide » ; RC-1 et § 10, « À
    // l'installation. Aucun exercice n'existe » : la lecture le dit (« non renseignée »), sans date supposée (31-12 ou autre).
    test('la migration crée la table des exercices, vide, avec ses colonnes et ses trois contraintes nommées ; la lecture rend « non renseigné »', async () => {
      await remettre();
      const [migration] = await prisma.$queryRaw`SELECT "finished_at", "rolled_back_at" FROM "_prisma_migrations" WHERE "migration_name" = ${MIGRATION}`;
      assert.ok(migration?.finished_at && !migration.rolled_back_at, `migration ${MIGRATION} appliquée`);
      const colonnes = await prisma.$queryRaw`SELECT column_name, data_type, is_nullable, (column_default IS NOT NULL) AS defaut FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ExerciceComptable' ORDER BY column_name`;
      assert.deepEqual(colonnes.map((c) => [c.column_name, c.data_type, c.is_nullable, c.defaut]), [
        ['cloture', 'date', 'NO', false], ['createdAt', 'timestamp without time zone', 'NO', true], ['debut', 'date', 'NO', false],
        ['finFevrier', 'boolean', 'YES', false], ['id', 'text', 'NO', false], ['updatedAt', 'timestamp without time zone', 'NO', false],
      ]);
      const contraintes = (await prisma.$queryRaw`SELECT conname, contype::text AS type FROM pg_constraint WHERE conrelid = '"ExerciceComptable"'::regclass ORDER BY conname`).map((c) => [c.conname, c.type]);
      assert.deepEqual(contraintes, [
        ['ExerciceComptable_dates_check', 'c'], ['ExerciceComptable_finFevrier_check', 'c'], ['ExerciceComptable_pkey', 'p'], ['ExerciceComptable_sans_chevauchement', 'x'],
      ]);
      assert.deepEqual(await lignes(), []);
      for (const cle of ['SA', 'DIR', 'TECH']) assert.deepEqual(await ok(lire(par(cle))), ETAT_VIDE, `lecture à l’installation par ${cle}`);
    });

    // Contrat : « ExerciceComptable_sans_chevauchement : EXCLUDE USING gist (daterange("debut", "cloture", '[]') WITH &&). Une
    // violation lève le code 23P01. » Cadrage § 10, « Garde de la base. Elle refuse, même par une écriture directe : un
    // chevauchement ». Écarte des bornes « [) » (deux exercices partageant le jour de clôture admis) et une contrainte limitée
    // à des débuts identiques.
    test('la base refuse, même par une écriture directe, deux exercices qui se chevauchent, fût-ce d’un jour (23P01) ; deux exercices contigus sont admis', async () => {
      await remettre();
      await inserer('2026-01-01', '2026-12-31', null);
      for (const [debut, cloture, quoi] of [
        ['2026-12-31', '2027-12-30', 'début le jour de la clôture précédente'], ['2025-06-01', '2026-01-01', 'clôture le jour du début suivant'],
        ['2026-03-01', '2026-09-30', 'exercice inclus'], ['2025-12-01', '2027-01-31', 'exercice englobant'], ['2026-01-01', '2026-12-31', 'mêmes dates'],
      ]) {
        await refuseeParLaBase(debut, cloture, null, '23P01', 'ExerciceComptable_sans_chevauchement', quoi);
      }
      await admiseParLaBase('2027-01-01', '2027-12-31', null, 'exercice suivant, contigu');
      await admiseParLaBase('2025-01-01', '2025-12-31', null, 'exercice précédent, contigu');
    });

    // Contrat : « ExerciceComptable_dates_check : "cloture" > "debut" AND "cloture" <= ("debut" + interval '24 months')::date ».
    // Cadrage § 2.4 : « au plus 24 mois et un jour » ; § 10 : la base refuse « une clôture avant le début ; plus de 24 mois ».
    // Écarte une clôture égale au début admise, une borne à 24 mois moins un jour, à 730 jours, et une borne qui ne ramène pas le
    // 29-02 au 28-02 (début au 29-02-2028). Le témoin ajouterMois des tests est d'abord comparé à PostgreSQL.
    test('la base refuse, même par une écriture directe, une clôture antérieure ou égale au début et un exercice de plus de 24 mois et un jour (23514)', async () => {
      await remettre();
      for (const jour of ['2026-07-01', '2026-01-31', '2028-02-29', '2026-08-31', '2027-12-31']) {
        const [{ borne }] = await prisma.$queryRawUnsafe(`SELECT to_char(($1::date + interval '24 months')::date, 'YYYY-MM-DD') AS borne`, jour);
        assert.equal(ajouterMois(jour, 24), borne, `témoin de la borne de 24 mois au ${jour}`);
      }
      await refuseeParLaBase('2026-07-01', '2026-07-01', null, '23514', 'ExerciceComptable_dates_check', 'clôture égale au début');
      await refuseeParLaBase('2026-07-01', '2026-06-30', null, '23514', 'ExerciceComptable_dates_check', 'clôture la veille du début');
      await refuseeParLaBase('2026-07-01', '2028-07-02', null, '23514', 'ExerciceComptable_dates_check', '24 mois et deux jours');
      await refuseeParLaBase('2028-02-29', '2030-03-01', null, '23514', 'ExerciceComptable_dates_check', 'début au 29-02, 24 mois et deux jours');
      await admiseParLaBase('2026-07-01', '2026-07-02', null, 'deux jours');
      await admiseParLaBase('2026-07-01', '2028-07-01', null, '24 mois et un jour');
      await admiseParLaBase('2028-02-29', '2030-02-28', true, 'début au 29-02, 24 mois');
    });

    // Contrat : ExerciceComptable_finFevrier_check garantit « finFevrier n'est non nul que si la clôture tombe le 28-02 ou le
    // 29-02 ; une clôture au 29-02 exige finFevrier vrai ; une clôture au 28-02 d'une année bissextile exige finFevrier faux ».
    // Cadrage § 2.5 : « finFevrier non nul si et seulement si la clôture tombe le 28-02 ou le 29-02 ». Écarte une règle manquante
    // en fin février, une règle gardée pour une autre date, « dernier jour » admis au 28-02 d'une année bissextile, et une année
    // bissextile lue « divisible par 4 » (2100 ne l'est pas : son 28-02 admet les deux règles).
    test('la base refuse, même par une écriture directe, une règle de fin février absente, en trop ou incohérente (23514)', async () => {
      await remettre();
      const refusees = [
        ['2026-04-01', '2027-03-31', true, 'règle vraie pour un 31-03'], ['2026-04-01', '2027-03-31', false, 'règle fausse pour un 31-03'],
        ['2026-02-28', '2027-02-27', true, 'règle pour un 27-02'], ['2026-03-01', '2027-02-28', null, '28-02 non bissextile sans règle'],
        ['2027-03-01', '2028-02-29', false, '29-02 en « 28 février »'], ['2027-03-01', '2028-02-29', null, '29-02 sans règle'],
        ['2027-03-01', '2028-02-28', true, '28-02 bissextile en « dernier jour »'], ['2027-03-01', '2028-02-28', null, '28-02 bissextile sans règle'],
        ['2099-03-01', '2100-02-28', null, '28-02-2100 sans règle'],
      ];
      for (const [debut, cloture, regle, quoi] of refusees) await refuseeParLaBase(debut, cloture, regle, '23514', 'ExerciceComptable_finFevrier_check', quoi);
      const admises = [
        ['2026-04-01', '2027-03-31', null], ['2026-03-01', '2027-02-28', true], ['2026-03-01', '2027-02-28', false], ['2027-03-01', '2028-02-29', true],
        ['2027-03-01', '2028-02-28', false], ['2099-03-01', '2100-02-28', true], ['2099-03-01', '2100-02-28', false],
      ];
      for (const [debut, cloture, regle] of admises) await admiseParLaBase(debut, cloture, regle, `${cloture} en ${regle}`);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Première saisie, relecture, journal
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage § 10, « Première saisie » : « Iris affiche l'exercice en cours, puis l'exercice suivant » ; contrat : réponse du PUT =
    // l'état complet, comme GET ; dates rendues à minuit UTC ; journal CREATION, cible « Exercice du JJ-MM-AAAA au JJ-MM-AAAA »,
    // cibleId = id de la ligne, champs exerciceDebut, exerciceCloture, exerciceFinFevrier (dates à minuit UTC, règle nulle hors
    // février). Écarte une date décalée d'un jour (fuseau), une lecture MM-JJ (quantième de 13 à 28), un exercice suivant supposé
    // au 31-12, une entrée au journal d'un autre type ou sans la règle de février.
    test('première saisie par le super administrateur : l’exercice en cours est créé, relu avec l’exercice suivant, et journalisé (CREATION)', async () => {
      await remettre();
      const T = await aujourdhui();
      const { debut, cloture } = exerciceDe(T, 12);
      const { res, entrees } = await entreesDe(() => enregistrer(saisie(debut, cloture)));
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const attendu = etat(element(debut, cloture, null, true, 'EN_COURS'), element(ajouterJours(cloture, 1), suivante(cloture, null), null, false, 'A_VENIR'));
      assert.deepEqual(res.body, attendu);
      assert.deepEqual(await ok(lire()), attendu, 'relecture');
      const enBase = await lignes();
      assert.deepEqual(enBase.map(({ debut: d, cloture: c, finFevrier: f }) => ({ debut: d, cloture: c, finFevrier: f })), [{ debut, cloture, finFevrier: null }]);
      assert.equal(entrees.length, 1, 'une seule entrée au journal');
      const [entree] = entrees;
      assert.deepEqual(
        [entree.domaine, entree.type, entree.action, entree.cibleId, entree.cibleLibelle, entree.auteurId, entree.auteurSuperAdmin],
        ['REGLAGES', 'SOCIETE', 'CREATION', enBase[0].id, libelle(debut, cloture), secours.id, true],
      );
      assert.equal(entree.avant, null);
      assert.deepEqual(entree.apres, auJournal(debut, cloture, null));
    });

    // Contrat : « Les dates se donnent en JJ-MM-AAAA ou en AAAA-MM-JJ ; elles sont lues par dateIsoStricte. » Un autre super
    // administrateur que le compte de secours écrit aussi (requireSuperAdmin : le type de compte, et non l'accès de secours).
    test('première saisie en AAAA-MM-JJ par un autre super administrateur : même exercice, même journal, au nom de son auteur', async () => {
      await remettre();
      const T = await aujourdhui();
      const { debut, cloture } = exerciceDe(T, 12);
      const { res, entrees } = await entreesDe(() => enregistrer({ debut, cloture }, par('SA2')));
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(res.body.exercices[0], element(debut, cloture, null, true, 'EN_COURS'));
      assert.deepEqual(await datesEnBase(), [{ debut, cloture, finFevrier: null }]);
      assert.deepEqual(entrees.map((e) => [e.action, e.auteurId, e.auteurSuperAdmin, e.apres]), [['CREATION', comptes.SA2.id, true, auJournal(debut, cloture, null)]]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Droits
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage § 3, « Droits » : « Les routes sont en session seulement : aucune route /api/v1, et la clé company:read ne couvre que
    // l'identité » ; GET « ouverte à tout compte connecté (requireAuth), comme l'identité de la société » (§ 9, micro-arbitrage,
    // choix par défaut, à confirmer). § 10 : « La lecture leur est permise. » Écarte une lecture réservée à l'administration, une
    // lecture qui varierait selon le compte, et une lecture par clé d'intégration.
    test('tout compte connecté lit les exercices, à l’identique ; sans session ou par une clé d’intégration, rien n’est lu', async () => {
      await remettre();
      const T = await aujourdhui();
      const { debut, cloture } = exerciceDe(T, 12);
      const attendu = await ok(enregistrer(saisie(debut, cloture)));
      for (const cle of ['SA', 'SA2', ...NON_SUPER_ADMIN]) assert.deepEqual(await ok(lire(par(cle))), attendu, `lecture par ${cle}`);
      const sansSession = await lire(null);
      assert.deepEqual([sansSession.status, sansSession.body], [401, { error: 'Authentification requise' }]);
      const parCle = await lire(cleLecture);
      assert.deepEqual([parCle.status, parCle.body], [401, { error: 'Session expirée ou invalide' }]);
      const v1 = await request(app).get('/api/v1/company/exercices').set(cleLecture);
      assert.equal(v1.status, 404, 'aucune route /api/v1 des exercices');
      assert.ok(!v1.text.includes(fr(debut)) && !v1.text.includes(debut), 'la clé ne lit aucune date de l’exercice');
    });

    // Cadrage § 3 : « L'écriture est réservée au super administrateur (requireSuperAdmin) [...] Le directeur et l'assistante
    // technique sont refusés. » § 10 : « L'administrateur, le directeur, l'assistante technique, le commercial et le technicien
    // reçoivent 403 en écriture » ; T1 du contrôle et son option : chacun des autres types. Contrat : « Les autres comptes
    // reçoivent 403, avec le message existant de la garde. » Écarte une écriture ouverte à l'administration (isAdminRole), un
    // effacement moins gardé que la saisie, et une écriture par clé.
    test('l’administrateur, le directeur, l’assistante technique et chacun des autres types reçoivent 403 en saisie et en effacement, sans rien écrire', async () => {
      await remettre();
      const T = await aujourdhui();
      const { debut, cloture } = exerciceDe(T, 12);
      const corps = saisie(debut, cloture);
      // Sans exercice : la saisie serait une création, l'effacement sans effet.
      for (const cle of NON_SUPER_ADMIN) {
        await refuse(() => enregistrer(corps, par(cle)), 403, REFUS.superAdmin, `PUT par ${cle}, sans exercice`);
        await refuse(() => effacer(par(cle)), 403, REFUS.superAdmin, `DELETE par ${cle}, sans exercice`);
      }
      // Avec un exercice : la saisie serait une correction, l'effacement une suppression.
      await ok(enregistrer(corps));
      const autre = exerciceDe(T, 18);
      for (const cle of NON_SUPER_ADMIN) {
        await refuse(() => enregistrer(saisie(autre.debut, autre.cloture, { confirmerDuree: true }), par(cle)), 403, REFUS.superAdmin, `PUT par ${cle}, avec un exercice`);
        await refuse(() => effacer(par(cle)), 403, REFUS.superAdmin, `DELETE par ${cle}, avec un exercice`);
      }
      await refuse(() => enregistrer(corps, null), 401, 'Authentification requise', 'PUT sans session');
      await refuse(() => effacer(null), 401, 'Authentification requise', 'DELETE sans session');
      await refuse(() => enregistrer(corps, cleLecture), 401, 'Session expirée ou invalide', 'PUT par une clé');
      await refuse(() => effacer(cleLecture), 401, 'Session expirée ou invalide', 'DELETE par une clé');
      for (const [methode, chemin] of [['put', '/api/v1/company/exercice-en-cours'], ['delete', '/api/v1/company/exercices']]) {
        const avant = await empreinte();
        assert.equal((await request(app)[methode](chemin).set(cleLecture).send(corps)).status, 404, `${methode} ${chemin}`);
        assert.deepEqual(tablesChangees(avant, await empreinte()), []);
      }
      assert.deepEqual(await datesEnBase(), [{ debut, cloture, finFevrier: null }]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Refus de la saisie
    // ------------------------------------------------------------------------------------------------------------------

    // Contrat, « Refus 400 avec { error }, rien n'est écrit » ; cadrage § 10, « Refus 400, sans rien écrire » : 31/12/2027,
    // 31-06-2027, 2027-13-01 (ici l'année qui suit), clôture avant le début, clôture avant aujourd'hui, début après aujourd'hui,
    // 25 mois, finFevrier absent pour un 28-02 non bissextile, finFevrier présent pour un 31-03. Chaque corps n'enfreint qu'une
    // règle : règle de février admise et confirmation donnée quand elles ne sont pas en cause.
    test('première saisie : chaque saisie invalide est refusée en 400 par son message, sans rien écrire', async () => {
      await remettre();
      const T = await aujourdhui();
      const { debut, cloture } = exerciceDe(T, 12);
      const an = annee(cloture);
      const confirmee = { confirmerDuree: true };
      // Formats et dates inexistantes.
      for (const valeur of [`${fr(cloture).replaceAll('-', '/')}`, `31-06-${an}`, `${an}-13-01`, `30-02-${an}`, '', 'demain']) {
        await saisieRefusee({ debut: fr(debut), cloture: valeur }, REFUS.cloture, `clôture ${JSON.stringify(valeur)}`);
      }
      await saisieRefusee({ debut: fr(debut) }, REFUS.cloture, 'clôture absente');
      for (const valeur of [`${fr(debut).replaceAll('-', '/')}`, `31-06-${annee(debut)}`, `${annee(debut)}-13-01`]) {
        await saisieRefusee({ debut: valeur, cloture: fr(cloture) }, REFUS.debut, `début ${JSON.stringify(valeur)}`);
      }
      await saisieRefusee({ cloture: fr(cloture) }, REFUS.debutRequis, 'première saisie sans début');
      // Ordre des dates : clôture égale au début, le jour même (aucune autre règle enfreinte).
      await saisieRefusee(saisie(T, T, confirmee), REFUS.ordre, 'clôture égale au début');
      // Clôture antérieure au début : elle est aussi antérieure à aujourd'hui ; le contrat ne dit pas lequel des deux messages
      // l'emporte (point signalé), chacun est exact.
      {
        const avant = await empreinte();
        const res = await enregistrer(saisie(T, ajouterJours(T, -1), confirmee));
        assert.equal(res.status, 400, JSON.stringify(res.body));
        assert.ok([REFUS.ordre, REFUS.cloturePassee].includes(res.body.error), res.body.error);
        assert.deepEqual(tablesChangees(avant, await empreinte()), []);
      }
      await saisieRefusee(saisie(ajouterJours(T, -40), ajouterJours(T, -1), confirmee), REFUS.cloturePassee, 'clôture d’hier');
      const demain = ajouterJours(T, 1);
      await saisieRefusee(saisie(demain, ajouterJours(ajouterMois(demain, 12), -1), confirmee), REFUS.debutFutur, 'début de demain');
      const vingtCinq = exerciceDe(T, 25);
      await saisieRefusee(saisie(vingtCinq.debut, vingtCinq.cloture, confirmee), REFUS.duree, '25 mois');
      await saisieRefusee(saisie(debut, ajouterJours(ajouterMois(debut, 24), 1), confirmee), REFUS.duree, '24 mois et deux jours');
      // Fin février : un 28-02 non bissextile sans règle, ou avec une règle qui n'est pas un booléen.
      const fevrier = prochain28FevrierNonBissextile(T);
      await saisieRefusee({ debut: fr(T), cloture: fr(fevrier), ...confirmee }, REFUS.fevrierChoix, `${fr(fevrier)} sans règle`);
      await saisieRefusee({ debut: fr(T), cloture: fr(fevrier), finFevrier: 'oui', ...confirmee }, REFUS.fevrierChoix, `${fr(fevrier)}, règle « oui »`);
      for (const regle of [true, false]) await saisieRefusee({ debut: fr(debut), cloture: fr(cloture), finFevrier: regle }, REFUS.fevrierHors, `${fr(cloture)}, règle ${regle}`);
      // Confirmation qui n'est pas un booléen.
      const dixHuit = exerciceDe(T, 18);
      for (const valeur of ['true', 'oui', 1]) await saisieRefusee(saisie(dixHuit.debut, dixHuit.cloture, { confirmerDuree: valeur }), REFUS.confirmation, `confirmerDuree ${JSON.stringify(valeur)}`);
      assert.deepEqual(await lignes(), []);
    });

    // Cadrage § 2.4 : « au plus 24 mois et un jour », borne de la contrainte : l'API l'admet comme la base (sans 500), et une
    // règle de février nulle pour une autre date est admise (contrat : refusée seulement « présente et non nulle »).
    test('la borne de 24 mois et un jour est admise par l’API comme par la base ; une règle de février nulle hors février est admise', async () => {
      await remettre();
      const T = await aujourdhui();
      const { debut } = exerciceDe(T, 12);
      const borne = ajouterMois(debut, 24);
      const corps = saisie(debut, borne, { confirmerDuree: true });
      const res = await ok(enregistrer(corps));
      assert.deepEqual(res.exercices[0], element(debut, borne, regleAdmise(borne), true, 'EN_COURS'));
      assert.deepEqual(await datesEnBase(), [{ debut, cloture: borne, finFevrier: regleAdmise(borne) }]);
      await remettre();
      const douze = exerciceDe(T, 12);
      await ok(enregistrer({ debut: fr(douze.debut), cloture: fr(douze.cloture), finFevrier: null }));
      assert.deepEqual(await datesEnBase(), [{ debut: douze.debut, cloture: douze.cloture, finFevrier: null }]);
    });

    // Cadrage § 10 : « 18 mois sans confirmation répond 409 confirmationDuree. La même saisie avec confirmation est acceptée. » ;
    // contrat : { error, confirmationDuree: true, dureeMois }, dureeMois en mois entiers entre le début et le lendemain de la
    // clôture. Écarte une confirmation rendue comme un conflit (sans champ distinct), une durée arrondie au mois supérieur (douze
    // mois et un jour → 13), une confirmation à faux qui vaudrait accord, et une écriture avant confirmation.
    test('une durée autre que douze mois répond 409 avec la durée en mois, sans rien écrire ; confirmée, elle est enregistrée', async () => {
      await remettre();
      const T = await aujourdhui();
      const { debut, cloture } = exerciceDe(T, 18);
      const demande = (d, c, n) => ({ error: confirmez(d, c), confirmationDuree: true, dureeMois: n });
      await refuse(() => enregistrer(saisie(debut, cloture)), 409, demande(debut, cloture, 18), '18 mois sans confirmation');
      await refuse(() => enregistrer(saisie(debut, cloture, { confirmerDuree: false })), 409, demande(debut, cloture, 18), '18 mois, confirmation refusée');
      const douze = exerciceDe(T, 12);
      const unJourDePlus = ajouterMois(douze.debut, 12);
      await refuse(() => enregistrer(saisie(douze.debut, unJourDePlus)), 409, demande(douze.debut, unJourDePlus, 12), 'douze mois et un jour');
      const { res, entrees } = await entreesDe(() => enregistrer(saisie(debut, cloture, { confirmerDuree: true })));
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(res.body.exercices, [element(debut, cloture, null, true, 'EN_COURS'), element(ajouterJours(cloture, 1), suivante(cloture, null), null, false, 'A_VENIR')]);
      assert.deepEqual(await datesEnBase(), [{ debut, cloture, finFevrier: null }]);
      assert.deepEqual(entrees.map((e) => [e.action, e.apres]), [['CREATION', auJournal(debut, cloture, null)]]);
    });

    // Cadrage § 9, règle 6 ; § 10, « Fin février » (« Clôture au 28-02-2027 avec « dernier jour » : l'exercice suivant se clôt le
    // 29-02-2028 ») ; contrat : journal des seuls champs changés. Avec les dates du jour : le prochain 28-02 d'une année non
    // bissextile. Écarte une règle de février ignorée par l'exercice suivant, et un changement de la seule règle non journalisé
    // (comparaison des dates seules).
    test('clôture au 28-02 d’une année non bissextile : la règle choisie est enregistrée et suivie par l’exercice suivant ; la changer seule est une correction journalisée', async () => {
      await remettre();
      const T = await aujourdhui();
      const fevrier = prochain28FevrierNonBissextile(T);
      const avec = (regle) => ({ debut: fr(T), cloture: fr(fevrier), finFevrier: regle, confirmerDuree: true });
      const dernierJour = await ok(enregistrer(avec(true)));
      assert.deepEqual(dernierJour.exercices, [element(T, fevrier, true, true, 'EN_COURS'), element(ajouterJours(fevrier, 1), suivante(fevrier, true), true, false, 'A_VENIR')]);
      const { res, entrees } = await entreesDe(() => enregistrer(avec(false)));
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(res.body.exercices, [element(T, fevrier, false, true, 'EN_COURS'), element(ajouterJours(fevrier, 1), `${annee(fevrier) + 1}-02-28`, false, false, 'A_VENIR')]);
      assert.deepEqual(await datesEnBase(), [{ debut: T, cloture: fevrier, finFevrier: false }]);
      assert.deepEqual(entrees.map((e) => [e.action, e.cibleLibelle, e.avant, e.apres]), [['MODIFICATION', libelle(T, fevrier), { exerciceFinFevrier: true }, { exerciceFinFevrier: false }]]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Correction, saisie identique, effacement
    // ------------------------------------------------------------------------------------------------------------------

    // Contrat : « Une ligne, sans clôture passée (correction) : un debut absent vaut le début de la ligne [...] action CORRIGER, qui
    // modifie la ligne » ; journal MODIFICATION, « avant et apres, champs changés seulement », cible avec les nouvelles dates,
    // cibleId de la ligne. Écarte une seconde ligne créée, un journal qui recopierait les champs inchangés, et une cible qui
    // garderait les anciennes dates.
    test('correction tant qu’aucune clôture n’est passée : la ligne est modifiée, et le journal ne garde que les champs changés', async () => {
      await remettre();
      const T = await aujourdhui();
      const douze = exerciceDe(T, 12);
      await ok(enregistrer(saisie(douze.debut, douze.cloture)));
      const [{ id }] = await lignes();
      // Quantième du début de 13 à 28 : la clôture de dix-huit mois tombe un 12 à un 27, jamais en fin février.
      const nouvelleCloture = ajouterJours(ajouterMois(douze.debut, 18), -1);
      assert.equal(regleAdmise(nouvelleCloture), null);
      const clotureSeule = await entreesDe(() => enregistrer(saisie(null, nouvelleCloture, { confirmerDuree: true })));
      assert.equal(clotureSeule.res.status, 200, JSON.stringify(clotureSeule.res.body));
      assert.deepEqual(clotureSeule.res.body.exercices[0], element(douze.debut, nouvelleCloture, null, true, 'EN_COURS'));
      assert.deepEqual((await lignes()).map((l) => [l.id, l.debut, l.cloture]), [[id, douze.debut, nouvelleCloture]], 'la même ligne, modifiée');
      assert.deepEqual(clotureSeule.entrees.map((e) => [e.domaine, e.type, e.action, e.cibleId, e.cibleLibelle, e.avant, e.apres]), [[
        'REGLAGES', 'SOCIETE', 'MODIFICATION', id, libelle(douze.debut, nouvelleCloture), { exerciceCloture: enIso(douze.cloture) }, { exerciceCloture: enIso(nouvelleCloture) },
      ]]);
      const nouveauDebut = ajouterJours(douze.debut, -3);
      const debutSeul = await entreesDe(() => enregistrer(saisie(nouveauDebut, nouvelleCloture, { confirmerDuree: true })));
      assert.equal(debutSeul.res.status, 200, JSON.stringify(debutSeul.res.body));
      assert.deepEqual((await lignes()).map((l) => [l.id, l.debut, l.cloture]), [[id, nouveauDebut, nouvelleCloture]]);
      assert.deepEqual(debutSeul.entrees.map((e) => [e.action, e.cibleId, e.cibleLibelle, e.avant, e.apres]), [[
        'MODIFICATION', id, libelle(nouveauDebut, nouvelleCloture), { exerciceDebut: enIso(douze.debut) }, { exerciceDebut: enIso(nouveauDebut) },
      ]]);
      // Mêmes refus qu'à la première saisie, sur la ligne existante.
      await saisieRefusee(saisie(ajouterJours(T, 1), nouvelleCloture, { confirmerDuree: true }), REFUS.debutFutur, 'correction : début de demain');
      await saisieRefusee(saisie(null, ajouterJours(T, -1), { confirmerDuree: true }), REFUS.cloturePassee, 'correction : clôture d’hier');
      await saisieRefusee(saisie(null, ajouterJours(ajouterMois(nouveauDebut, 24), 1), { confirmerDuree: true }), REFUS.duree, 'correction : 24 mois et deux jours');
    });

    // T1 du contrôle : « Un PUT identique n'écrit rien au journal, comme PUT /api/company ». Contrat : « Valeurs identiques à E [...] :
    // action INCHANGE, rien n'est écrit, ni la ligne ni le journal. » Écarte une comparaison sur la saisie brute (JJ-MM-AAAA contre
    // AAAA-MM-JJ), une ligne réécrite (updatedAt changé) et une entrée sans changement.
    test('une saisie identique à l’exercice en cours, en JJ-MM-AAAA ou en AAAA-MM-JJ, début omis ou non, répond l’état sans rien écrire', async () => {
      await remettre();
      const T = await aujourdhui();
      const { debut, cloture } = exerciceDe(T, 18);
      const attendu = await ok(enregistrer(saisie(debut, cloture, { confirmerDuree: true })));
      for (const corps of [saisie(debut, cloture, { confirmerDuree: true }), { debut, cloture, confirmerDuree: true }, saisie(null, cloture, { confirmerDuree: true }), saisie(debut, cloture, { finFevrier: null, confirmerDuree: true })]) {
        const avant = await empreinte();
        const res = await enregistrer(corps);
        assert.equal(res.status, 200, `${JSON.stringify(corps)} : ${JSON.stringify(res.body)}`);
        assert.deepEqual(res.body, attendu, JSON.stringify(corps));
        assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${JSON.stringify(corps)} : rien ne doit être écrit`);
      }
    });

    // Contrat, DELETE : « Réponse : 200, l'état vide. Sans ligne : 200, sans entrée au journal » ; journal SUPPRESSION, « avant »,
    // cible avec les dates effacées. Cadrage § 9, règle 5 : « Tout s'efface tant qu'aucune clôture n'est passée. » Écarte un
    // effacement qui laisserait la ligne, une entrée sans l'état effacé, et une entrée écrite sans rien effacer.
    test('l’effacement retire l’exercice, rend l’état vide et journalise la suppression ; sans exercice, il ne journalise rien', async () => {
      await remettre();
      const T = await aujourdhui();
      const fevrier = prochain28FevrierNonBissextile(T);
      await ok(enregistrer({ debut: fr(T), cloture: fr(fevrier), finFevrier: true, confirmerDuree: true }));
      const [{ id }] = await lignes();
      const { res, entrees } = await entreesDe(() => effacer());
      assert.deepEqual([res.status, res.body], [200, ETAT_VIDE]);
      assert.deepEqual(await lignes(), []);
      assert.deepEqual(await ok(lire()), ETAT_VIDE);
      assert.deepEqual(entrees.map((e) => [e.domaine, e.type, e.action, e.cibleId, e.cibleLibelle, e.avant, e.apres]), [[
        'REGLAGES', 'SOCIETE', 'SUPPRESSION', id, libelle(T, fevrier), auJournal(T, fevrier, true), null,
      ]]);
      const avant = await empreinte();
      const vide = await effacer();
      assert.deepEqual([vide.status, vide.body], [200, ETAT_VIDE]);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], 'effacement sans exercice : rien n’est écrit');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Après une clôture passée (état créé par écriture SQL directe)
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage § 10, « Après une clôture passée (état créé par une écriture directe dans la base de test, sans horloge ni variable
    // d'environnement) : changer le début répond 409 ; « Effacer » répond 409 [...] l'exercice clos ne change pas » ; § 3 : CLOS
    // = date de clôture passée ; contrat : la liste va du premier exercice saisi jusqu'à l'exercice suivant l'exercice en cours.
    // Écarte un effacement ou un début changé après une clôture passée (BOI-BIC-DECLA-30-10-20-40 § 140), un refus en 400 (refus
    // d'état : 409, N4), et une liste qui omettrait un exercice déduit déjà clos.
    test('après une clôture passée, la lecture distingue les exercices clos ; changer le début et effacer répondent 409, et une clôture d’hier 400, sans rien écrire', async () => {
      await remettre();
      const T = await aujourdhui();
      const ancien = exerciceClos(T, 400);
      await inserer(ancien.debut, ancien.cloture, ancien.finFevrier);
      const deduitClos = { debut: ajouterJours(ancien.cloture, 1), cloture: suivante(ancien.cloture, ancien.finFevrier) };
      const enCours = { debut: ajouterJours(deduitClos.cloture, 1), cloture: suivante(deduitClos.cloture, ancien.finFevrier) };
      assert.ok(enCours.debut <= T && T <= enCours.cloture, 'témoin : l’exercice en cours contient aujourd’hui');
      const attendu = etat(
        element(ancien.debut, ancien.cloture, ancien.finFevrier, true, 'CLOS'), element(deduitClos.debut, deduitClos.cloture, ancien.finFevrier, false, 'CLOS'),
        element(enCours.debut, enCours.cloture, ancien.finFevrier, false, 'EN_COURS'), element(ajouterJours(enCours.cloture, 1), suivante(enCours.cloture, ancien.finFevrier), ancien.finFevrier, false, 'A_VENIR'),
      );
      assert.deepEqual(await ok(lire()), attendu);
      assert.deepEqual(await ok(lire(par('TECH'))), attendu, 'lecture par un technicien');
      const regle = (cloture) => (regleAdmise(cloture) === null ? {} : { finFevrier: regleAdmise(cloture) });
      for (const debut of [ajouterJours(enCours.debut, 1), ajouterJours(enCours.debut, -1), ancien.debut, T]) {
        if (debut === enCours.debut) continue;
        await refuse(() => enregistrer({ debut: fr(debut), cloture: fr(enCours.cloture), ...regle(enCours.cloture), confirmerDuree: true }), 409, REFUS.debutFige, `début ${fr(debut)} après une clôture passée`);
      }
      await refuse(() => effacer(), 409, REFUS.effacementFige, 'effacement après une clôture passée');
      await saisieRefusee({ cloture: fr(ajouterJours(T, -1)), ...regle(ajouterJours(T, -1)), confirmerDuree: true }, REFUS.cloturePassee, 'clôture d’hier après une clôture passée');
      assert.deepEqual(await ok(lire()), attendu, 'rien n’a changé');
    });

    // Contrat : « Une clôture passée : [...] si E est une ligne, elle est modifiée ; sinon, une ligne est créée pour E. L'action est
    // CHANGER » ; « Valeurs identiques à E (saisi ou déduit) : action INCHANGE, rien n'est écrit » ; journal MODIFICATION des seuls
    // champs changés. Cadrage § 10 : « changer la clôture de l'exercice en cours est accepté si elle n'est pas passée ; l'exercice
    // clos ne change pas. » Écarte une modification de la première ligne (exercice clos rouvert), une seconde ligne créée pour un
    // exercice déjà saisi, une ligne créée par une saisie identique à l'exercice déduit, et une clôture du jour refusée.
    test('après une clôture passée, changer la clôture de l’exercice en cours crée sa ligne puis la modifie ; l’exercice clos ne change pas', async () => {
      await remettre();
      const T = await aujourdhui();
      const clos = exerciceClos(T);
      const idClos = await inserer(clos.debut, clos.cloture, clos.finFevrier);
      const [ligneClose] = await lignes();
      const E = { debut: ajouterJours(clos.cloture, 1), cloture: suivante(clos.cloture, clos.finFevrier) };
      const regle = (cloture) => (regleAdmise(cloture) === null ? {} : { finFevrier: regleAdmise(cloture) });
      // Saisie identique à l'exercice en cours déduit (règle de février comprise) : aucune ligne, aucun journal.
      const identique = { cloture: fr(E.cloture), ...(finFevrier(E.cloture) ? { finFevrier: clos.finFevrier } : {}) };
      {
        const avant = await empreinte();
        const res = await enregistrer(identique);
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.deepEqual(tablesChangees(avant, await empreinte()), [], 'saisie identique à l’exercice déduit : rien n’est écrit');
      }
      // Nouvelle clôture, dix-huit mois après le début de l'exercice en cours : une ligne est créée pour lui.
      const C2 = ajouterJours(ajouterMois(E.debut, 18), -1);
      const change = await entreesDe(() => enregistrer({ cloture: fr(C2), ...regle(C2), confirmerDuree: true }));
      assert.equal(change.res.status, 200, JSON.stringify(change.res.body));
      const apres = await lignes();
      assert.equal(apres.length, 2, 'une ligne créée pour l’exercice en cours');
      assert.deepEqual(apres[0], ligneClose, 'l’exercice clos ne change pas (ni ses dates ni updatedAt)');
      assert.equal(apres[0].id, idClos);
      assert.deepEqual([apres[1].debut, apres[1].cloture, apres[1].finFevrier], [E.debut, C2, regleAdmise(C2)]);
      assert.deepEqual(change.res.body, etat(
        element(clos.debut, clos.cloture, clos.finFevrier, true, 'CLOS'), element(E.debut, C2, regleAdmise(C2), true, 'EN_COURS'),
        element(ajouterJours(C2, 1), suivante(C2, regleAdmise(C2)), regleAdmise(C2), false, 'A_VENIR'),
      ));
      const avantRegle = clos.finFevrier === regleAdmise(C2) ? {} : { exerciceFinFevrier: clos.finFevrier };
      const apresRegle = clos.finFevrier === regleAdmise(C2) ? {} : { exerciceFinFevrier: regleAdmise(C2) };
      assert.deepEqual(change.entrees.map((e) => [e.domaine, e.type, e.action, e.cibleId, e.cibleLibelle, e.avant, e.apres]), [[
        'REGLAGES', 'SOCIETE', 'MODIFICATION', apres[1].id, libelle(E.debut, C2),
        { exerciceCloture: enIso(E.cloture), ...avantRegle }, { exerciceCloture: enIso(C2), ...apresRegle },
      ]]);
      // Seconde modification : la ligne de l'exercice en cours est modifiée, aucune autre n'est créée ; clôture le jour même.
      const second = await entreesDe(() => enregistrer({ debut: fr(E.debut), cloture: fr(T), ...regle(T), confirmerDuree: true }));
      assert.equal(second.res.status, 200, JSON.stringify(second.res.body));
      const fin = await lignes();
      assert.deepEqual(fin.map((l) => [l.id, l.debut, l.cloture]), [[idClos, clos.debut, clos.cloture], [apres[1].id, E.debut, T]]);
      assert.deepEqual(fin[0], ligneClose, 'l’exercice clos ne change toujours pas');
      assert.deepEqual(second.entrees.map((e) => [e.action, e.cibleId, e.cibleLibelle, e.avant.exerciceCloture, e.apres.exerciceCloture]), [['MODIFICATION', apres[1].id, libelle(E.debut, T), enIso(C2), enIso(T)]]);
      await refuse(() => effacer(), 409, REFUS.effacementFige, 'effacement après une clôture passée et un changement');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Concurrence
    // ------------------------------------------------------------------------------------------------------------------

    // Contrat : « Le verrou suit cet ordre : getCompanySettings() avant la transaction, puis verrouillerReglage(tx,
    // 'CompanySettings') dans la transaction. Conséquence : deux premières saisies simultanées sont sérialisées. La seconde vaut
    // une correction, sans erreur 500 et sans chevauchement. » (écart au § 10 du cadrage, « l'autre est refusée », signalé dans la
    // PR) ; T1 du contrôle. Une transaction de test tient la ligne de la société (FOR UPDATE) ; les deux saisies partent et
    // l'attendent (pg_blocking_pids), puis la transaction se termine. Écarte deux lignes (chevauchement), une erreur 500, et une
    // seconde saisie journalisée en création.
    test('deux premières saisies simultanées sont sérialisées : la seconde vaut correction, sans 500 ni chevauchement', async () => {
      await remettre();
      const T = await aujourdhui();
      const A = exerciceDe(T, 12);
      const B = exerciceDe(T, 18);
      assert.notDeepEqual(A, B);
      const corpsA = saisie(A.debut, A.cloture);
      const corpsB = saisie(B.debut, B.cloture, { confirmerDuree: true });
      const avant = new Set((await journalSociete()).map((e) => e.id));
      let reponses;
      await prisma.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        await tx.$queryRaw`SELECT "id" FROM "CompanySettings" WHERE "id" = 'singleton' FOR UPDATE`;
        reponses = Promise.all([enregistrer(corpsA).then((r) => r), enregistrer(corpsB).then((r) => r)]);
        await attendreBloquees(pid, 2, 'deux saisies en attente de la ligne de la société');
      }, { timeout: 30_000, maxWait: 10_000 });
      const [resA, resB] = await reponses;
      assert.deepEqual([resA.status, resB.status], [200, 200], `${JSON.stringify(resA.body)} ${JSON.stringify(resB.body)}`);
      const enBase = await lignes();
      assert.equal(enBase.length, 1, 'une seule ligne');
      const entrees = (await journalSociete()).filter((e) => !avant.has(e.id));
      assert.deepEqual(entrees.map((e) => [e.action, e.cibleId]), [['CREATION', enBase[0].id], ['MODIFICATION', enBase[0].id]]);
      const premiere = entrees[0].apres.exerciceCloture === enIso(A.cloture) ? A : B;
      const seconde = premiere === A ? B : A;
      assert.deepEqual(entrees[0].apres, auJournal(premiere.debut, premiere.cloture, null));
      // Correction : seuls les champs changés, de la première saisie à la seconde.
      const avantCorrection = { exerciceCloture: enIso(premiere.cloture) };
      const apresCorrection = { exerciceCloture: enIso(seconde.cloture) };
      if (premiere.debut !== seconde.debut) {
        avantCorrection.exerciceDebut = enIso(premiere.debut);
        apresCorrection.exerciceDebut = enIso(seconde.debut);
      }
      assert.deepEqual([entrees[1].avant, entrees[1].apres], [avantCorrection, apresCorrection]);
      assert.deepEqual([enBase[0].debut, enBase[0].cloture], [seconde.debut, seconde.cloture], 'la seconde saisie l’emporte');
      assert.deepEqual((premiere === A ? resB : resA).body.exercices[0], element(seconde.debut, seconde.cloture, null, true, 'EN_COURS'));
    });

    // Cadrage § 2.5, « Concurrence. Une violation de la contrainte d'exclusion (code 23P01) répond 409, avec un message en
    // français, et non 500 » ; contrat : message exact. Une transaction de test insère, sans la valider, un exercice qui chevauche
    // celui de la saisie : la saisie, qui ne le voit pas encore, l'attend à son insertion (pg_blocking_pids), puis échoue quand la
    // transaction de test est validée. Écarte un 500 générique, le texte de l'erreur de la base rendu tel quel, et une entrée au
    // journal laissée par la saisie refusée.
    test('un chevauchement concurrent (23P01) répond 409 avec un message en français, sans rien écrire de la saisie', async () => {
      await remettre();
      const T = await aujourdhui();
      const { debut, cloture } = exerciceDe(T, 12);
      const journalAvant = await journalSociete();
      let reponse;
      let idConcurrent;
      await prisma.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        idConcurrent = randomUUID();
        await tx.$executeRawUnsafe('INSERT INTO "ExerciceComptable" ("id", "debut", "cloture", "finFevrier", "updatedAt") VALUES ($1, $2::date, $3::date, NULL, CURRENT_TIMESTAMP)', idConcurrent, debut, cloture);
        reponse = enregistrer(saisie(debut, cloture)).then((r) => r);
        await attendreBloquees(pid, 1, 'la saisie attend l’exercice concurrent');
      }, { timeout: 30_000, maxWait: 10_000 });
      const res = await reponse;
      assert.deepEqual([res.status, res.body], [409, { error: REFUS.concurrence }]);
      assert.deepEqual((await lignes()).map((l) => l.id), [idConcurrent], 'seul l’exercice concurrent est en base');
      assert.deepEqual((await journalSociete()).map((e) => e.id), journalAvant.map((e) => e.id), 'aucune entrée au journal');
    });

    // Audit droits et sécurité de #846, T1 : le journal s'écrit dans la même transaction que l'exercice, et un 500 ne rend jamais le
    // texte de l'exception (#414). Un déclencheur de contrainte différé, posé le temps du test, fait échouer la transaction à sa fin
    // (SET CONSTRAINTS ALL IMMEDIATE de transactionVerifiee), donc après l'écriture de l'entrée : ni l'exercice ni l'entrée ne
    // doivent rester, pour la création, la correction, le changement de clôture après une clôture passée et l'effacement. Écarte
    // un journal écrit hors de la transaction (client prisma au lieu de tx) et un 500 qui reprendrait le message de la base.
    test('si la transaction échoue après l’écriture du journal, rien ne reste, ni l’exercice ni l’entrée, et le 500 ne reprend pas le texte de l’erreur', async () => {
      const ENREGISTREMENT = 'Enregistrement de l’exercice impossible.';
      const EFFACEMENT = 'Effacement des dates de l’exercice impossible.';
      const poserEchec = () => prisma.$executeRawUnsafe('CREATE CONSTRAINT TRIGGER "exercice_echec_simule" AFTER INSERT OR UPDATE OR DELETE ON "ExerciceComptable" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "exercice_echec_simule"()');
      const retirerEchec = () => prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS "exercice_echec_simule" ON "ExerciceComptable"');
      await remettre();
      await prisma.$executeRawUnsafe("CREATE OR REPLACE FUNCTION \"exercice_echec_simule\"() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'échec simulé à la fin de la transaction (texte interne)'; END $f$");
      try {
        const T = await aujourdhui();
        const douze = exerciceDe(T, 12);
        const dixHuit = exerciceDe(T, 18);
        // Création.
        await poserEchec();
        await refuse(() => enregistrer(saisie(douze.debut, douze.cloture)), 500, ENREGISTREMENT, 'création, échec à la fin de la transaction');
        // Correction et effacement d'un exercice enregistré avant le déclencheur.
        await retirerEchec();
        await ok(enregistrer(saisie(douze.debut, douze.cloture)));
        await poserEchec();
        await refuse(() => enregistrer(saisie(dixHuit.debut, dixHuit.cloture, { confirmerDuree: true })), 500, ENREGISTREMENT, 'correction, échec à la fin de la transaction');
        await refuse(() => effacer(), 500, EFFACEMENT, 'effacement, échec à la fin de la transaction');
        // Changement de clôture après une clôture passée : la ligne de l'exercice en cours, déduit, serait créée.
        await retirerEchec();
        await remettre();
        const clos = exerciceClos(T);
        await inserer(clos.debut, clos.cloture, clos.finFevrier);
        const debutEnCours = ajouterJours(clos.cloture, 1);
        const nouvelle = ajouterJours(ajouterMois(debutEnCours, 18), -1);
        await poserEchec();
        await refuse(() => enregistrer({ cloture: fr(nouvelle), ...(regleAdmise(nouvelle) === null ? {} : { finFevrier: regleAdmise(nouvelle) }), confirmerDuree: true }), 500, ENREGISTREMENT, 'changement de clôture, échec à la fin de la transaction');
      } finally {
        await retirerEchec();
        await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS "exercice_echec_simule"()');
        await remettre();
      }
    });

    // Audit droits et sécurité de #846, T2 : « aujourd'hui » se calcule au fuseau lu sous le verrou de la société (contrat, « Règles » :
    // « le fuseau de CompanySettings, lu sous le verrou »). Horloge du processus figée au dernier 21 h UTC passé (`mock.timers`, `Date`
    // seulement, jamais dans le futur, comme le test du fuseau ci-dessous) : à Paris, c'est le jour D ; à Wallis (UTC+12), déjà D + 1.
    // Une transaction de test prend la ligne de la société et y passe le fuseau à Wallis sans le valider ; la saisie d'un exercice
    // qui commence le D + 1 l'attend (pg_blocking_pids), puis doit lire le fuseau validé. Écarte un fuseau lu avant le verrou, ou hors
    // de la transaction, qui lirait encore Paris et refuserait la saisie (début après aujourd'hui).
    test('le fuseau qui fixe « aujourd’hui » est lu sous le verrou de la société : un changement de fuseau concurrent, validé avant la saisie, s’applique', async () => {
      await remettre();
      const maintenant = new Date();
      const vingtEtUneHeures = Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate(), 21);
      const instant = vingtEtUneHeures <= maintenant.getTime() ? vingtEtUneHeures : vingtEtUneHeures - JOUR_MS;
      const D = new Date(instant).toISOString().slice(0, 10);
      const lendemain = ajouterJours(D, 1);
      assert.deepEqual([jourDans('Europe/Paris', new Date(instant)), jourDans('Pacific/Wallis', new Date(instant))], [D, lendemain], 'témoin des fuseaux');
      const corps = saisie(lendemain, ajouterMois(lendemain, 6), { confirmerDuree: true });
      mock.timers.enable({ apis: ['Date'], now: instant });
      try {
        let reponse;
        await prisma.$transaction(async (tx) => {
          const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
          await tx.$executeRawUnsafe('UPDATE "CompanySettings" SET "fuseauHoraire" = \'Pacific/Wallis\' WHERE "id" = \'singleton\'');
          reponse = enregistrer(corps).then((r) => r);
          await attendreBloquees(pid, 1, 'la saisie attend la ligne de la société');
        }, { timeout: 30_000, maxWait: 10_000 });
        const res = await reponse;
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.deepEqual((await datesEnBase()).map((l) => l.debut), [lendemain], 'exercice commencé le jour même à Wallis');
      } finally {
        mock.timers.reset();
        await remettre();
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Horloge figée : fuseau de la société, exemples du cadrage
    // ------------------------------------------------------------------------------------------------------------------

    // Contrat : « Aujourd'hui » est aujourdHuiEntreprise(fuseau), avec le fuseau de CompanySettings ; cadrage § 9, micro-arbitrage
    // (choix par défaut, à confirmer). L'horloge du processus est figée au dernier 21 h UTC passé (`mock.timers`, `Date` seulement,
    // jamais dans le futur) : à Paris, c'est encore le jour D ; à Wallis (UTC+12), déjà D + 1. Écarte un « aujourd'hui » en UTC ou
    // au fuseau de la machine, un fuseau lu une fois pour toutes, et une lecture (statuts, exercice en cours) au fuseau par défaut
    // alors que la saisie suit celui de la société.
    test('« aujourd’hui » est le jour civil au fuseau de la société, à la saisie comme à la lecture : à Wallis, un exercice qui commence demain à Paris est déjà en cours', async () => {
      await remettre();
      const maintenant = new Date();
      const vingtEtUneHeures = Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate(), 21);
      const instant = vingtEtUneHeures <= maintenant.getTime() ? vingtEtUneHeures : vingtEtUneHeures - JOUR_MS;
      const D = new Date(instant).toISOString().slice(0, 10);
      const lendemain = ajouterJours(D, 1);
      assert.deepEqual([jourDans('Europe/Paris', new Date(instant)), jourDans('Pacific/Wallis', new Date(instant))], [D, lendemain], 'témoin des fuseaux');
      const fuseau = (nom) => ok(request(app).put('/api/company').set(sa()).send({ fuseauHoraire: nom }));
      mock.timers.enable({ apis: ['Date'], now: instant });
      try {
        const finDemain = ajouterMois(lendemain, 6);
        const debutDemain = saisie(lendemain, finDemain, { confirmerDuree: true });
        const clotureDuJour = saisie(ajouterJours(D, -20), D, { confirmerDuree: true });
        // Exercice suivant d'une clôture, déduit avec la règle de février de la ligne (cadrage § 2.2).
        const deduitApres = (cloture, regle, statut) => element(ajouterJours(cloture, 1), suivante(cloture, regle), regle, false, statut);
        await saisieRefusee(debutDemain, REFUS.debutFutur, 'Paris : début au lendemain');
        await fuseau('Pacific/Wallis');
        await ok(enregistrer(debutDemain));
        assert.deepEqual((await datesEnBase()).map((l) => l.debut), [lendemain], 'Wallis : exercice commencé le jour même');
        // La lecture suit le même fuseau que la saisie : l'exercice est en cours à Wallis, à venir à Paris (aucun exercice en cours).
        const commenceAWallis = element(lendemain, finDemain, regleAdmise(finDemain), true, 'EN_COURS');
        assert.deepEqual(await ok(lire()), etat(commenceAWallis, deduitApres(finDemain, regleAdmise(finDemain), 'A_VENIR')), 'Wallis : lecture');
        await fuseau('Europe/Paris');
        assert.deepEqual(await ok(lire()), etat({ ...commenceAWallis, statut: 'A_VENIR' }, deduitApres(finDemain, regleAdmise(finDemain), 'A_VENIR')), 'Paris : lecture');
        await fuseau('Pacific/Wallis');
        await ok(effacer());
        await saisieRefusee(clotureDuJour, REFUS.cloturePassee, 'Wallis : clôture la veille');
        await fuseau('Europe/Paris');
        await ok(enregistrer(clotureDuJour));
        assert.deepEqual((await datesEnBase()).map((l) => l.cloture), [D], 'Paris : clôture le jour même');
        // Le jour de sa clôture, l'exercice est encore en cours à Paris ; à Wallis, il est clos et son suivant, déduit, est en cours.
        const seClotAujourdhui = element(ajouterJours(D, -20), D, regleAdmise(D), true, 'EN_COURS');
        assert.deepEqual(await ok(lire()), etat(seClotAujourdhui, deduitApres(D, regleAdmise(D), 'A_VENIR')), 'Paris : lecture le jour de la clôture');
        await fuseau('Pacific/Wallis');
        const suivantDeD = suivante(D, regleAdmise(D));
        assert.deepEqual(await ok(lire()), etat({ ...seClotAujourdhui, statut: 'CLOS' }, deduitApres(D, regleAdmise(D), 'EN_COURS'), deduitApres(suivantDeD, regleAdmise(D), 'A_VENIR')), 'Wallis : lecture le lendemain de la clôture');
      } finally {
        mock.timers.reset();
        await remettre();
      }
    });

    // Cadrage § 10, exemples au 12-12-2026, rejoués par l'API : horloge du processus figée au 12-12-2026 à 6 h UTC (7 h à Paris ;
    // jamais dans le futur). Première saisie du 01-07-2026 au 30-06-2027, exercice suivant du 01-07-2027 au 30-06-2028 ; « 31/12/2027,
    // 31-06-2027, 2027-13-01 » ; « 25 mois » ; « 18 mois sans confirmation » ; « Clôture au 28-02-2027 avec « dernier jour » :
    // l'exercice suivant se clôt le 29-02-2028. Même clôture avec « 28 février » : il se clôt le 28-02-2028. » ; « finFevrier faux
    // pour une clôture au 29-02 » ; « finFevrier vrai pour une clôture au 28-02 d'une année bissextile » (T1, C3 : ici le 28-02-2028,
    // seul atteignable au 12-12-2026) ; « finFevrier présent pour une clôture au 31-03 ».
    test('exemples du cadrage au 12-12-2026, par l’API : exercice suivant, refus de format, 25 et 18 mois, règles de fin février', async () => {
      await remettre();
      mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 12, 6) });
      try {
        const premiere = await ok(enregistrer({ debut: '01-07-2026', cloture: '30-06-2027' }));
        assert.deepEqual(premiere, etat(element('2026-07-01', '2027-06-30', null, true, 'EN_COURS'), element('2027-07-01', '2028-06-30', null, false, 'A_VENIR')));
        await ok(effacer());
        for (const cloture of ['31/12/2027', '31-06-2027', '2027-13-01']) await saisieRefusee({ debut: '01-07-2026', cloture }, REFUS.cloture, cloture);
        await saisieRefusee({ debut: '01-07-2026', cloture: '31-07-2028', confirmerDuree: true }, REFUS.duree, '25 mois');
        await refuse(() => enregistrer({ debut: '01-07-2026', cloture: '31-12-2027' }), 409, { error: 'L’exercice du 01-07-2026 au 31-12-2027 ne dure pas douze mois : confirmez cette durée.', confirmationDuree: true, dureeMois: 18 }, '18 mois');
        await saisieRefusee({ debut: '01-03-2026', cloture: '28-02-2027' }, REFUS.fevrierChoix, '28-02-2027 sans règle');
        const dernierJour = await ok(enregistrer({ debut: '01-03-2026', cloture: '28-02-2027', finFevrier: true }));
        assert.deepEqual(dernierJour.exercices[1], element('2027-03-01', '2028-02-29', true, false, 'A_VENIR'));
        await ok(effacer());
        const vingtHuit = await ok(enregistrer({ debut: '01-03-2026', cloture: '28-02-2027', finFevrier: false }));
        assert.deepEqual(vingtHuit.exercices[1], element('2027-03-01', '2028-02-28', false, false, 'A_VENIR'));
        await ok(effacer());
        await saisieRefusee({ debut: '01-03-2026', cloture: '29-02-2028', finFevrier: false, confirmerDuree: true }, REFUS.fevrier29, '29-02-2028 en « 28 février »');
        await saisieRefusee({ debut: '01-03-2026', cloture: '28-02-2028', finFevrier: true, confirmerDuree: true }, REFUS.fevrier28Bissextile, '28-02-2028 en « dernier jour »');
        await saisieRefusee({ debut: '01-04-2026', cloture: '31-03-2027', finFevrier: true }, REFUS.fevrierHors, '31-03-2027 avec une règle');
        const vingtNeuf = await ok(enregistrer({ debut: '01-03-2026', cloture: '29-02-2028', finFevrier: true, confirmerDuree: true }));
        assert.deepEqual(vingtNeuf.exercices, [element('2026-03-01', '2028-02-29', true, true, 'EN_COURS'), element('2028-03-01', '2029-02-28', true, false, 'A_VENIR')]);
      } finally {
        mock.timers.reset();
        await remettre();
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Conservation du journal
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage § 3, « Journal » : type SOCIETE, « gardé dix ans (NC-2, #811) » ; § 11 : « type SOCIETE gardé dix ans ». La purge
    // garde dix ans les types de TYPES_JOURNAL_REFERENTIELS_FACTURATION, quelle que soit la durée réglée (90 jours au plus). Une
    // entrée de l'exercice, recopiée à 91 jours (horodatage forcé suspendu le temps de l'insertion, comme le bloc NC-2 d'api.test.mjs),
    // survit à la purge de la lecture du journal ; la même à un type non protégé est purgée (témoin). Écarte un journal de
    // l'exercice sous un type non protégé (COMPTE, PARAMETRES n'étant pas en cause : il l'est aussi).
    test('le journal de l’exercice est du type SOCIETE, gardé dix ans au-delà de la durée réglée', async () => {
      await remettre();
      const T = await aujourdhui();
      const { debut, cloture } = exerciceDe(T, 12);
      const { entrees } = await entreesDe(() => enregistrer(saisie(debut, cloture)));
      assert.equal(entrees.length, 1);
      assert.ok(constantesJournal.TYPES_JOURNAL_REFERENTIELS_FACTURATION.includes(entrees[0].type), 'type protégé dix ans');
      assert.equal(constantesJournal.CONSERVATION_REFERENTIELS_ANS, 10);
      const ancienne = new Date(Date.now() - 91 * JOUR_MS);
      const copie = (type) => ({
        id: randomUUID(), domaine: 'REGLAGES', type, action: entrees[0].action, cibleId: entrees[0].cibleId, cibleLibelle: entrees[0].cibleLibelle,
        apres: entrees[0].apres, auteurNom: `TEST Exercice conservation ${type} ${suffixe()}`, createdAt: ancienne,
      });
      const gardee = copie(entrees[0].type);
      const purgee = copie('MODULES');
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('ALTER TABLE "JournalAdministration" DISABLE TRIGGER "journal_administration_horodatage"');
        await tx.journalAdministration.createMany({ data: [gardee, purgee] });
        await tx.$executeRawUnsafe('ALTER TABLE "JournalAdministration" ENABLE TRIGGER "journal_administration_horodatage"');
      });
      const vieillies = await prisma.journalAdministration.findMany({ where: { id: { in: [gardee.id, purgee.id] } }, select: { id: true, createdAt: true } });
      assert.deepEqual(vieillies.map((e) => e.createdAt.getTime()), [ancienne.getTime(), ancienne.getTime()], 'entrées insérées à 91 jours');
      const conservation = (await prisma.$queryRaw`SELECT COALESCE((SELECT "journalConservationJours" FROM "Parametres" WHERE "id" = 'singleton'), 90) AS jours`)[0].jours;
      assert.ok(conservation <= 90, `durée réglée : ${conservation} jours`);
      await ok(request(app).get('/api/journal-administration').set(sa()));
      const restent = new Set((await prisma.journalAdministration.findMany({ where: { id: { in: [gardee.id, purgee.id] } }, select: { id: true } })).map((e) => e.id));
      assert.deepEqual([restent.has(gardee.id), restent.has(purgee.id)], [true, false], 'l’entrée de l’exercice reste, le témoin d’un autre type est purgé');
    });
  });
}
