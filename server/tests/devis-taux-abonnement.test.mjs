// Lot K-5b : écrans de l'abonnement porté par un devis et de sa conversion (lot K-5 choisi par Nelson le 24-12-2026, « Devis
// converti en abonnement (K-5) », #1033). Ce lot n'ajoute qu'une route serveur, en lecture, éprouvée ici.
//
// Cadrage K-5b, section 1, « Serveur : taux préremplis pour la saisie d'un devis » :
//  - « `GET /api/devis/taux-abonnement` : `requireAuth`, `requirePermission('devis:write')`, session seulement (déclarée par
//    `app.get`, pas de route `/api/v1`). Rend exactement `{ tauxRemiseTrimestrielle, tauxRemiseSemestrielle, tauxRemiseAnnuelle,
//    tauxAugmentationAbonnements }` (nombres ou null), comme `GET /api/contrats-recurrents/remises` (réservée à la gestion des
//    contrats récurrents). 500 : « Lecture des taux de l’abonnement impossible. » » ;
//  - « Droits : les six rôles `devis:write` (administration, commercial, assistante commerciale, comptable, directeur commercial,
//    assistante technique) : 200 ; tout autre rôle : 403 ; sans session : 401 ; `/api/v1/devis/taux-abonnement` avec une clé :
//    404. » ;
//  - raison (choix par défaut, à confirmer) : la saisie d'un devis préremplit la remise et l'augmentation comme la création d'un
//    contrat ; le choix 4 de #1034 rend déjà ces taux lisibles par `devis:write` une fois le devis enregistré.
//
// Règles prouvées ici, par HTTP réel sur une base PostgreSQL propre au fichier et relecture de la base :
//  1. valeurs : exactement les quatre clés, en nombres ou null, égales aux paramètres de la société en base (texte décimal) et à
//     la réponse de GET /api/contrats-recurrents/remises, à l'installation puis après deux réglages qui changent chaque taux ;
//  2. droits : chaque compte qui écrit les devis (administration, dont le super administrateur et le directeur, commercial,
//     assistante commerciale, comptable, directeur commercial, assistante technique, et un conducteur de travaux à qui le droit
//     `devis:write` est donné) lit ; les autres types (conducteur de travaux, responsable, technicien, même avec le droit devis
//     individuel que le technicien ne reçoit jamais, responsable au seul droit de lecture des devis) 403 ; sans session et compte
//     désactivé 401 ; une clé d'intégration 401 sur la route de session et 404 sur /api/v1 ;
//  3. aucune écriture : l'empreinte de toute la base est la même avant et après chaque appel, admis ou refusé ;
//  4. panne de la lecture : 500 au message exact, sans détail technique.
//
// Fichier propre au lot, avec sa base jetable copiée du modèle migré (aides/base-modele.mjs), supprimée à la fin : il règle des
// paramètres de la société que d'autres fichiers lisent, et renomme une table le temps d'un test. Sans TEST_DATABASE_URL, il
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { empreinteBase, tablesChangees, tablesDeLaBase } from './matrice-droits/outils.mjs';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Lot K-5b : taux préremplis de la saisie d’un devis (GET /api/devis/taux-abonnement) — valeurs des paramètres de la société, droits par type de compte, clé d’intégration, aucune écriture, panne';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const ROUTE = '/api/devis/taux-abonnement';
const ROUTE_REMISES = '/api/contrats-recurrents/remises';
// Clés exactes de la réponse (cadrage : « Rend exactement … ») : aucun autre paramètre de la société.
const CLES = ['tauxAugmentationAbonnements', 'tauxRemiseAnnuelle', 'tauxRemiseSemestrielle', 'tauxRemiseTrimestrielle'];
// Refus, mot pour mot : garde de permission (droits/permissions.ts), authentification (http/auth.ts) et panne (cadrage).
const REFUS = {
  permission: 'Permission requise : devis:write',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  desactive: 'Ce compte est désactivé.',
  panne: 'Lecture des taux de l’abonnement impossible.',
};

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_devis_taux_abonnement_${randomBytes(6).toString('hex')}`;
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenance.toString() });
    const sql = new pg.Client({ connectionString: cible.toString() });
    let baseCreee = false;
    let sqlOuvert = false;

    let request; let app; let prisma; let appPrisma; let jwt;
    let tables = [];
    let rang = 0;
    const suffixe = () => `${Date.now()}-${(rang += 1)}`;
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    const comptes = {};
    const cles = {};

    // Comptes qui écrivent les devis (permission devis:write : droits/permissions.ts) : l'administration (super administrateur de
    // secours, administrateur, administrateur commercial, directeur), les quatre rôles commerciaux et comptables, l'assistante
    // technique, et un conducteur de travaux à qui le droit est donné individuellement.
    const ADMIS = ['SA', 'AD', 'AD-COM', 'DIR', 'COM', 'AC', 'CPT', 'DC', 'AT', 'CT+devis:write'];
    // Autres types de compte : sans devis:write. Le technicien ne reçoit jamais le droit devis, même accordé (DROITS_INTERDITS_TECHNICIEN) ;
    // le droit de lecture des devis ne suffit pas.
    const REFUSES = ['CT', 'RESP', 'TECH', 'TECH+devis:write', 'RESP+devis:read'];

    const creerCompte = async (role, cle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `devis-taux.${cle.toLowerCase().replace(/[^a-z0-9]/g, '-')}.${s}@iris.test`, name: `TEST ${cle} ${s}`, role, ...extra } });
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    const ok = async (reponse, statut = 200) => {
      const res = await reponse;
      assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${JSON.stringify(res.body)}`);
      return res.body;
    };
    const lire = (auth, chemin = ROUTE) => (auth ? request(app).get(chemin).set(auth) : request(app).get(chemin));
    const regler = (corps) => ok(request(app).put('/api/parametres').set(comptes.SA.auth).send(corps));
    // Paramètres de la société tels que la base les garde (texte décimal exact, aucun flottant).
    const tauxEnBase = async () => (await sql.query(`SELECT "tauxRemiseTrimestrielle"::text AS t, "tauxRemiseSemestrielle"::text AS s, "tauxRemiseAnnuelle"::text AS a,
      "tauxAugmentationAbonnements"::text AS h FROM "Parametres" WHERE "id" = 'singleton'`)).rows[0];

    // Toute la base, contenu compris ; la dernière utilisation d'une clé (écrite sans attente par /api/v1) n'en est pas.
    const empreinte = () => empreinteBase(prisma, tables, { colonnesIgnorees: { ApiAccessKey: ['dernierUsageLe'] } });
    // Lecture admise : statut 200, rien d'écrit, clés exactes.
    const lireSansEcriture = async (auth, quoi) => {
      const avant = await empreinte();
      const res = await lire(auth);
      assert.equal(res.status, 200, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      assert.deepEqual(Object.keys(res.body).sort(), CLES, `${quoi} : exactement les quatre taux`);
      return res.body;
    };
    // Refus : statut et message exacts, aucun taux dans la réponse, rien d'écrit.
    const refuse = async (appel, statut, message, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      if (message !== undefined) assert.equal(res.body.error, message, quoi);
      for (const cle of CLES) assert.equal(res.body?.[cle], undefined, `${quoi} : ${cle} absent du refus`);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };

    before(async () => {
      assert.ok(['127.0.0.1', 'localhost'].includes(source.hostname), 'seul un PostgreSQL local est autorisé');
      assert.notEqual(source.pathname.slice(1), nomBase);
      await administrationPg.connect();
      await creerBaseMigree(administrationPg, nomBase);
      baseCreee = true;
      await sql.connect();
      sqlOuvert = true;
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
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      const secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' } });
      comptes.SA = { ...secours, auth: entete(connexion.body.token) };
      comptes.AD = await creerCompte('ADMIN', 'AD');
      comptes['AD-COM'] = await creerCompte('ADMIN', 'AD-COM', { estCommercial: true });
      for (const [cle, role] of [
        ['DIR', 'DIRECTEUR'], ['AT', 'ASSISTANTE_TECHNIQUE'], ['COM', 'COMMERCIAL'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'],
        ['CPT', 'COMPTABLE'], ['CT', 'CONDUCTEUR_TRAVAUX'], ['RESP', 'RESPONSABLE'], ['TECH', 'TECHNICIEN'],
      ]) comptes[cle] = await creerCompte(role, cle);
      comptes['CT+devis:write'] = await creerCompte('CONDUCTEUR_TRAVAUX', 'CT-DEVIS-WRITE', { permissions: ['devis:write'] });
      comptes['TECH+devis:write'] = await creerCompte('TECHNICIEN', 'TECH-DEVIS-WRITE', { permissions: ['devis:write'] });
      comptes['RESP+devis:read'] = await creerCompte('RESPONSABLE', 'RESP-DEVIS-READ', { permissions: ['devis:read'] });
      comptes.DESACTIVE = await creerCompte('COMMERCIAL', 'COM-DESACTIVE', { actif: false });
      const { scopes } = await ok(request(app).get('/api/admin/api-scopes').set(comptes.SA.auth));
      for (const [nom, portee] of [['tous', scopes], ['ecriture', ['devis:write']], ['lecture', ['devis:read']]]) {
        const cle = await ok(request(app).post('/api/admin/api-keys').set(comptes.SA.auth).send({ nom: `TEST Clé K-5b ${nom}`, scopes: portee }), 201);
        assert.match(cle.apiKey, /^iris_/);
        cles[nom] = entete(cle.apiKey);
      }
      tables = await tablesDeLaBase(prisma);
      assert.ok(tables.includes('Parametres') && tables.includes('User'), `tables relevées : ${tables.join(', ')}`);
    });

    after(async () => {
      await prisma?.$disconnect().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      if (sqlOuvert) await sql.end().catch(() => {});
      try {
        for (let essai = 1; baseCreee; essai += 1) {
          try {
            await administrationPg.query(`DROP DATABASE IF EXISTS "${nomBase}" WITH (FORCE)`);
            baseCreee = false;
          } catch (erreur) {
            if (essai >= 3) throw erreur;
            await new Promise((r) => setTimeout(r, 500));
          }
        }
      } finally {
        await administrationPg.end().catch(() => {});
      }
    });

    // Règle 1 et 2 (comptes admis) et 3. Trois états des paramètres, chacun relu en base :
    //  - installation : remises vides (null) et augmentation 0 (valeurs du schéma) ; écarte un 0 rendu null (`|| null`) ;
    //  - premier réglage, quatre taux distincts (3 ; 5,5 ; 10,25 ; 2,75) : écarte deux taux intervertis, un taux rendu en texte
    //    (« 5.50 ») ou arrondi à l'entier, une valeur lue une fois au démarrage et gardée en mémoire ;
    //  - second réglage (trimestrielle vidée, semestrielle 0, annuelle 99,99, augmentation 0,01) : écarte un taux vidé gardé, un 0
    //    rendu null, une borne tronquée.
    // Chaque réponse est aussi celle de GET /api/contrats-recurrents/remises (« comme » cette route, cadrage), lue par le super
    // administrateur ; aucune clé de plus (pas d'autre paramètre de la société, comme le taux d'acompte ou les bornes de l'engagement).
    test('les comptes qui écrivent les devis (administration, commercial, assistante commerciale, comptable, directeur commercial, assistante technique, conducteur avec le droit devis) lisent exactement les quatre taux de la société, en nombres ou null, égaux aux paramètres en base et à GET /api/contrats-recurrents/remises, à l’installation puis après deux réglages, sans rien écrire', async () => {
      const depart = await tauxEnBase();
      // Base neuve : remises vides, aucune augmentation.
      assert.deepEqual(depart, { t: null, s: null, a: null, h: '0.00' }, 'paramètres de la base neuve');
      try {
        const etats = [
          { reglage: null, base: { t: null, s: null, a: null, h: '0.00' }, attendu: { tauxRemiseTrimestrielle: null, tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: null, tauxAugmentationAbonnements: 0 } },
          {
            reglage: { tauxRemiseTrimestrielle: '3', tauxRemiseSemestrielle: '5,5', tauxRemiseAnnuelle: '10,25', tauxAugmentationAbonnements: '2,75' },
            base: { t: '3.00', s: '5.50', a: '10.25', h: '2.75' },
            attendu: { tauxRemiseTrimestrielle: 3, tauxRemiseSemestrielle: 5.5, tauxRemiseAnnuelle: 10.25, tauxAugmentationAbonnements: 2.75 },
          },
          {
            reglage: { tauxRemiseTrimestrielle: '', tauxRemiseSemestrielle: '0', tauxRemiseAnnuelle: '99,99', tauxAugmentationAbonnements: '0,01' },
            base: { t: null, s: '0.00', a: '99.99', h: '0.01' },
            attendu: { tauxRemiseTrimestrielle: null, tauxRemiseSemestrielle: 0, tauxRemiseAnnuelle: 99.99, tauxAugmentationAbonnements: 0.01 },
          },
        ];
        for (const [rangEtat, { reglage, base, attendu }] of etats.entries()) {
          if (reglage) await regler(reglage);
          assert.deepEqual(await tauxEnBase(), base, `état ${rangEtat} : paramètres en base`);
          for (const cle of ADMIS) {
            const lu = await lireSansEcriture(comptes[cle].auth, `état ${rangEtat}, ${cle}`);
            assert.deepEqual(lu, attendu, `état ${rangEtat}, ${cle} : taux de la société`);
            for (const [nom, valeur] of Object.entries(lu)) assert.ok(valeur === null || typeof valeur === 'number', `état ${rangEtat}, ${cle} : ${nom} en nombre ou null`);
          }
          assert.deepEqual(await ok(lire(comptes.SA.auth, ROUTE_REMISES)), attendu, `état ${rangEtat} : même réponse que GET /api/contrats-recurrents/remises`);
        }
      } finally {
        await regler({ tauxRemiseTrimestrielle: null, tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: null, tauxAugmentationAbonnements: '0' });
        assert.deepEqual(await tauxEnBase(), depart, 'paramètres rendus à la base neuve');
      }
    });

    // Règle 2 (refus) et 3. Écarte : une garde `devis:read` (le responsable au seul droit de lecture lirait) ; la garde de la gestion
    // des contrats récurrents reprise de GET /api/contrats-recurrents/remises (le commercial, admis plus haut, et le conducteur
    // avec le droit devis seraient refusés, et le message serait « Accès réservé à l’administration et à l’assistante technique. ») ;
    // le droit devis d'un technicien pris en compte ; une route ouverte sans session, à un compte désactivé, ou par une clé
    // d'intégration (route de session : 401) ; une route /api/v1 déclarée (la clé lirait au lieu de 404, quel que soit son scope).
    test('refus : conducteur de travaux, responsable, technicien (même avec le droit devis), responsable au seul droit de lecture des devis 403 « Permission requise : devis:write » ; sans session et compte désactivé 401 ; clé d’intégration 401 sur la route de session et 404 sur /api/v1/devis/taux-abonnement, quel que soit son scope ; aucun taux rendu, rien d’écrit', async () => {
      await regler({ tauxRemiseTrimestrielle: '3', tauxAugmentationAbonnements: '2,75' });
      try {
        for (const cle of REFUSES) await refuse(() => lire(comptes[cle].auth), 403, REFUS.permission, `${cle} : lecture`);
        await refuse(() => lire(null), 401, REFUS.authentification, 'sans session');
        const desactive = await refuse(() => lire(comptes.DESACTIVE.auth), 401, REFUS.desactive, 'compte désactivé');
        assert.equal(desactive.body.code, 'COMPTE_DESACTIVE', 'compte désactivé : code du refus');
        for (const [nom, auth] of Object.entries(cles)) {
          await refuse(() => lire(auth), 401, REFUS.session, `clé ${nom}, route de session`);
          await refuse(() => lire(auth, '/api/v1/devis/taux-abonnement'), 404, undefined, `clé ${nom}, /api/v1 : route absente`);
        }
        // La route de liste par clé reste ouverte (témoin : la clé de lecture est valide, le 404 vient de l'absence de route).
        assert.equal((await lire(cles.lecture, '/api/v1/devis')).status, 200, 'témoin : GET /api/v1/devis par la clé de lecture');
      } finally {
        await regler({ tauxRemiseTrimestrielle: null, tauxAugmentationAbonnements: '0' });
      }
    });

    // Règle 4 : la lecture des paramètres échoue (table renommée le temps du test, sur la base propre au fichier). Écarte un
    // message générique d'Express, un détail technique (nom de table, message de Prisma) ou un autre message (celui de
    // GET /api/contrats-recurrents/remises, « Lecture des remises de la société impossible. »).
    test('panne de la lecture des paramètres : 500 « Lecture des taux de l’abonnement impossible. », sans détail technique, sans rien écrire', async (t) => {
      t.mock.method(console, 'error', () => {});
      await sql.query('ALTER TABLE "Parametres" RENAME TO "Parametres_panne_k5b"');
      let res;
      try {
        res = await lire(comptes.COM.auth);
      } finally {
        await sql.query('ALTER TABLE "Parametres_panne_k5b" RENAME TO "Parametres"');
      }
      assert.equal(res.status, 500, JSON.stringify(res.body));
      assert.deepEqual(res.body, { error: REFUS.panne }, 'message exact, sans détail technique');
      // La table rendue, la route répond de nouveau.
      assert.deepEqual(await lireSansEcriture(comptes.COM.auth, 'après la panne'), {
        tauxRemiseTrimestrielle: null, tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: null, tauxAugmentationAbonnements: 0,
      });
    });
  });
}
