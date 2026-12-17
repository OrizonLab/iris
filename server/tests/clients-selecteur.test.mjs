// Lot « Sélecteur de clients commun pour Devis et Factures » (#139) : réponse allégée de la liste des clients pour les
// sélecteurs, `GET /api/clients?vue=selecteur` (et `/api/v1/clients?vue=selecteur`, même gestionnaire).
//
// Origine : réponse de Nelson du 13-12-2026 aux questions groupées, « ok pour toutes tes recommandations » ; recommandation
// de Claude Code, mot pour mot : « les écrans Factures et Devis passent au sélecteur de clients commun. » (historique). La
// réponse allégée est un choix par défaut de Claude Code (règle 5, micro-arbitrage technique, à confirmer), et non une
// réponse de Nelson (N1 du contrôle de cohérence du cadrage).
//
// Cadrage du lot (`/tmp/sel/cadrage.md`, périmètre 1, choix C1 et C2, critères observables) et contrôle de cohérence
// (mode 1, `main` = 9a5a038 ; notes N3 et N8) :
//  - `GET /api/clients?vue=selecteur` rend `{ clients: [{ id, raisonSociale }] }` : l'identifiant et la raison sociale
//    seuls (C1), avec le même filtre (actifs, recherche `q`, règle `actif=false` inchangée), le même ordre et la même
//    limite (200) que la réponse complète ;
//  - `/api/v1/clients?vue=selecteur` l'accepte aussi, avec une clé `clients:read` (C2) ;
//  - aucun droit nouveau : refus 401 et 403 inchangés ;
//  - sans `vue`, ou avec une autre valeur, la réponse est inchangée (page Clients, intégrations) ;
//  - N8 : technicien avec `vue=selecteur&actif=false` : actifs seulement (`clientsActifsSeulement`) ; session non
//    technicienne avec `actif=false` : désactivés seulement ; ordre comparé sur des noms uniques filtrés par `q` (l'ordre
//    porte sur la seule raison sociale : celui de deux homonymes n'est pas garanti).
//
// Fichier propre au lot, avec sa base jetable : `node --test` exécute les fichiers en parallèle, et api.test.mjs, qui
// tourne en même temps sur TEST_DATABASE_URL, crée et purge des clients « TEST » ; la limite de 200 et l'ordre de la liste
// sans recherche ne se prouvent que sur une base dont on connaît chaque client. TEST_DATABASE_URL ne sert ici que de
// connexion administrative : une base neuve est créée par copie du modèle migré (aides/base-modele.mjs), servie à
// l'application montée en mémoire, puis supprimée. Sans TEST_DATABASE_URL, le fichier s'annonce ignoré : un SKIP n'est pas
// une réussite.
//
// Preuve qu'un appel n'écrit rien : empreinte de toute la base (chaque table du schéma public, contenu compris), relue
// après l'appel, sans la dernière utilisation d'une clé (ApiAccessKey.dernierUsageLe), que la porte /api/v1 écrit sans
// attendre à chaque appel admis par le scope et qui n'est pas une écriture de la route (même règle que journal-clients).
import assert from 'node:assert/strict';
import { randomBytes, randomInt } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Sélecteur de clients commun (#139) : GET /api/clients?vue=selecteur rend l’identifiant et la raison sociale seuls, mêmes clients, même ordre, même limite, sous le même droit';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Refus existants, que le lot ne change pas (messages exacts).
const REFUS = {
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  permission: 'Permission requise : clients:read',
  cleRequise: 'Clé API Iris requise',
  cleInvalide: 'Clé API invalide, expirée ou révoquée',
  scope: 'Scope requis : clients:read',
};
// Comptes de session qui lisent les clients (`clients:read`), hors technicien, traité à part (N8), et hors super
// administrateur (accès de secours), ajouté à la création des comptes. Le responsable n'a pas `clients:read`.
const LECTEURS = [
  ['AD', 'ADMIN'], ['AD-COM', 'ADMIN', { estCommercial: true }], ['DIR', 'DIRECTEUR'], ['CT', 'CONDUCTEUR_TRAVAUX'],
  ['COM', 'COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['CPT', 'COMPTABLE'],
  ['AT', 'ASSISTANTE_TECHNIQUE'],
];

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_selecteur_clients_${randomBytes(6).toString('hex')}`;
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenance.toString() });
    let baseCreee = false;

    let request; let app; let prisma; let appPrisma; let jwt;
    let secours = { auth: null };
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    // Suffixe unique des données du fichier (base propre, mais données « TEST » à suffixe unique, comme ailleurs).
    const s = `${Date.now()}${randomBytes(3).toString('hex')}`;
    const comptes = {};
    const cles = {};

    // --- Appels ---
    const lire = (chemin, auth) => {
      const requete = request(app).get(chemin);
      return auth ? requete.set(auth) : requete;
    };
    const requete = (porte, parametres) => `${porte}/clients${parametres ? `?${parametres}` : ''}`;
    const q = (texte) => `q=${encodeURIComponent(texte)}`;

    // --- État de la base ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg((to_jsonb(x) - 'dernierUsageLe')::text, '|' ORDER BY (to_jsonb(x) - 'dernierUsageLe')::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(tables.includes('Client') && tables.includes('ClientContact') && tables.includes('ApiAccessKey') && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await prisma.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]).sort();
    // Une lecture : statut attendu, et rien d'écrit dans la base.
    const sansEcriture = async (appel, statut, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };

    // --- Données ---
    // Trois groupes de clients, aux noms uniques et classés de la même façon sous toute collation (préfixe commun, puis
    // chiffres de même longueur ou une seule majuscule ; « 0 » avant « 2 », même si la collation ignore les espaces) :
    //  - LIMITE : 205 clients actifs « TEST SEL 0 <s> 000 » à « 204 », classés avant tous les autres de la base ;
    //  - ORDRE : cinq actifs A à E et deux désactivés BZ et F, créés dans un autre ordre que celui des noms (C, A, E, B, D,
    //    puis F, BZ), avec des identifiants classés à rebours des noms : ni l'ordre d'insertion ni celui des identifiants
    //    ne donne l'ordre attendu par raison sociale ;
    //  - C porte un nom commercial, D un SIREN, C des contacts et des sites dans un ordre que la réponse complète trie.
    const prefixeLimite = `TEST SEL 0 ${s}`;
    const prefixeOrdre = `TEST SEL 2 ${s}`;
    const nomCommercialC = `Enseigne ${s}`;
    const sirenD = String(randomInt(100_000_000, 1_000_000_000));
    const limite = [];
    const ordre = {};
    const idOrdre = (chiffre) => `${String(chiffre).repeat(8)}-0000-4000-8000-${s.slice(-12).padStart(12, '0')}`;
    const paire = (client) => ({ id: client.id, raisonSociale: client.raisonSociale });
    const ACTIFS = ['A', 'B', 'C', 'D', 'E'];
    const DESACTIVES = ['BZ', 'F'];
    const attendus = (lettres) => lettres.map((lettre) => paire(ordre[lettre]));
    const ids = (liste) => liste.map((c) => c.id);

    // Réponse complète attendue, telle qu'avant le lot : la fiche entière, contacts et sites dans l'ordre de
    // `clientDetailInclude` (principal d'abord, puis par nom), lue en base et passée par JSON comme la réponse.
    const completeAttendue = async (where) => JSON.parse(JSON.stringify(await prisma.client.findMany({
      where, orderBy: { raisonSociale: 'asc' },
      include: {
        contacts: { orderBy: [{ principal: 'desc' }, { nom: 'asc' }] },
        sites: { orderBy: [{ principal: 'desc' }, { nom: 'asc' }] },
      },
    })));

    // Contrôle commun d'une réponse allégée : un seul champ `clients`, et chaque client ne porte que `id` et
    // `raisonSociale`. Écarte : la fiche entière (contacts, sites, SIREN, adresse électronique…), un champ de plus
    // (`actif`, `nomCommercial`), une enveloppe changée.
    const verifierAllegee = (corps, quoi) => {
      assert.deepEqual(Object.keys(corps), ['clients'], `${quoi} : un seul champ, « clients »`);
      assert.ok(Array.isArray(corps.clients), `${quoi} : liste`);
      for (const client of corps.clients) assert.deepEqual(Object.keys(client).sort(), ['id', 'raisonSociale'], `${quoi} : identifiant et raison sociale seuls (${Object.keys(client).join(', ')})`);
    };

    before(async () => {
      assert.ok(['127.0.0.1', 'localhost'].includes(source.hostname), 'seul un PostgreSQL local est autorisé');
      assert.notEqual(source.pathname.slice(1), nomBase);
      await administrationPg.connect();
      await creerBaseMigree(administrationPg, nomBase);
      baseCreee = true;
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
      secours = { auth: entete(connexion.body.token) };
      let rang = 0;
      const creerCompte = async (role, cle, extra = {}) => {
        rang += 1;
        const compte = await prisma.user.create({ data: { email: `selecteur-clients.${cle.toLowerCase()}.${s}.${rang}@iris.test`, name: `TEST ${cle} ${s}`, role, ...extra } });
        return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
      };
      for (const [cle, role, extra] of LECTEURS) comptes[cle] = await creerCompte(role, cle, extra);
      comptes.TECH = await creerCompte('TECHNICIEN', 'TECH');
      comptes.RESP = await creerCompte('RESPONSABLE', 'RESP');
      comptes.DESACTIVE = await creerCompte('ADMIN', 'DESACTIVE', { actif: false });
      const creerCle = async (scopes) => {
        const res = await request(app).post('/api/admin/api-keys').set(secours.auth).send({ nom: `TEST selecteur clients ${scopes.join(' ')} ${s}`, scopes });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        return { id: res.body.key.id, auth: entete(res.body.apiKey) };
      };
      cles.lecture = await creerCle(['clients:read']);
      cles.lectureEcriture = await creerCle(['clients:read', 'clients:write']);
      cles.ecriture = await creerCle(['clients:write']);
      cles.devis = await creerCle(['devis:read']);
      cles.revoquee = await creerCle(['clients:read']);
      const revocation = await request(app).post(`/api/admin/api-keys/${cles.revoquee.id}/revoke`).set(secours.auth);
      assert.equal(revocation.status, 200, JSON.stringify(revocation.body));

      // Témoin : la base propre ne porte encore aucun client.
      assert.equal(await prisma.client.count(), 0, 'base propre sans client avant le jeu d’essai');
      await prisma.client.createMany({ data: Array.from({ length: 205 }, (_, i) => ({ raisonSociale: `${prefixeLimite} ${String(i).padStart(3, '0')}` })) });
      limite.push(...(await prisma.client.findMany({ where: { raisonSociale: { startsWith: prefixeLimite } }, select: { id: true, raisonSociale: true } }))
        .sort((a, b) => Number(a.raisonSociale.slice(-3)) - Number(b.raisonSociale.slice(-3))));
      assert.equal(limite.length, 205);
      // Ordre de création : C, A, E, B, D, puis F et BZ ; identifiants : A en « e… », B en « d… », … E en « a… », BZ en
      // « 9… », F en « 8… » (à rebours des noms).
      const jeu = [
        ['C', 'c', {
          nomCommercial: nomCommercialC,
          contacts: { create: [{ nom: 'Zoé', principal: false }, { nom: 'Albert', principal: false }, { nom: 'Martin', principal: true }] },
          sites: { create: [{ nom: 'Entrepôt', adresse: '3 rue Basse', codePostal: '14000', ville: 'Caen' }, { nom: 'Siège', adresse: '1 rue Haute', codePostal: '14000', ville: 'Caen', principal: true }, { nom: 'Atelier', adresse: '2 rue Neuve', codePostal: '14000', ville: 'Caen' }] },
        }],
        ['A', 'e', { email: `a.${s}@iris.test` }],
        ['E', 'a', { telephone: '0231000000' }],
        ['B', 'd', {}],
        ['D', 'b', { siren: sirenD }],
        ['F', '8', { actif: false }],
        ['BZ', '9', { actif: false }],
      ];
      for (const [lettre, chiffre, extra] of jeu) {
        ordre[lettre] = await prisma.client.create({ data: { id: idOrdre(chiffre), raisonSociale: `${prefixeOrdre} ${lettre}`, ...extra } });
      }
    });

    after(async () => {
      await prisma?.$disconnect().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      try {
        if (baseCreee) {
          for (let essai = 1; ; essai += 1) {
            try { await administrationPg.query(`DROP DATABASE IF EXISTS "${nomBase}" WITH (FORCE)`); break; } catch (erreur) {
              if (essai >= 5) throw erreur;
              await new Promise((r) => setTimeout(r, 500 * essai));
            }
          }
        }
      } finally {
        await administrationPg.end().catch(() => {});
      }
    });

    // Cadrage, périmètre 1 et C1 : « { clients: [{ id, raisonSociale }] } », « même filtre (actifs, recherche q) », « même
    // ordre » ; N8 : noms uniques filtrés par `q`. Pour chaque compte de session qui lit les clients, technicien compris.
    // Écarte : `vue` ignorée (fiche entière) ; un champ de plus ; `q` ignoré (rendrait les 200 premiers, groupe LIMITE) ;
    // l'ordre d'insertion ou des identifiants (C, A, E, B, D ou E, D, C, B, A) au lieu de la raison sociale ; les
    // désactivés BZ et F rendus avec les actifs ; une recherche réduite à la raison sociale (nom commercial, SIREN), ou
    // sensible à la casse, ou sans retrait des espaces de bord, alors que la réponse complète les applique.
    test('vue=selecteur rend { clients: [{ id, raisonSociale }] } seulement, pour chaque compte qui lit les clients (SA, AD, AD-COM, DIR, CT, COM, AC, DC, CPT, AT, TECH) : les mêmes clients actifs, dans le même ordre par raison sociale que la réponse complète, recherche sur la raison sociale, le nom commercial et le SIREN', async () => {
      const avant = await empreinte();
      const lecteurs = [['SA', secours.auth], ...LECTEURS.map(([cle]) => [cle, comptes[cle].auth]), ['TECH', comptes.TECH.auth]];
      const recherches = [
        [prefixeOrdre, ACTIFS, 'raison sociale'],
        [prefixeOrdre.toLowerCase(), ACTIFS, 'raison sociale en minuscules'],
        [`  ${prefixeOrdre}  `, ACTIFS, 'raison sociale entourée d’espaces'],
        [nomCommercialC.toUpperCase(), ['C'], 'nom commercial en majuscules'],
        [sirenD, ['D'], 'SIREN'],
      ];
      for (const [qui, auth] of lecteurs) {
        for (const [texte, lettres, quoi] of recherches) {
          const allegee = await lire(requete('/api', `${q(texte)}&vue=selecteur`), auth);
          assert.equal(allegee.status, 200, `${qui}, ${quoi} : ${JSON.stringify(allegee.body)}`);
          verifierAllegee(allegee.body, `${qui}, ${quoi}`);
          assert.deepEqual(allegee.body.clients, attendus(lettres), `${qui}, ${quoi} : clients actifs du filtre, par raison sociale`);
          const complete = await lire(requete('/api', q(texte)), auth);
          assert.equal(complete.status, 200, `${qui}, ${quoi}, sans vue`);
          assert.deepEqual(ids(allegee.body.clients), ids(complete.body.clients), `${qui}, ${quoi} : mêmes clients, même ordre que la réponse complète`);
          assert.ok(complete.body.clients.every((c) => Array.isArray(c.contacts) && Array.isArray(c.sites)), `${qui}, ${quoi} : la réponse sans vue reste la fiche entière`);
          // Aucune donnée nouvelle : la raison sociale est celle de la réponse complète, au même rang.
          assert.deepEqual(allegee.body.clients, complete.body.clients.map(paire), `${qui}, ${quoi} : sous-ensemble des champs de la réponse complète`);
        }
      }
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], 'aucune lecture n’écrit');
    });

    // Cadrage, périmètre 1 : « la même limite (200) » ; critère : « liste initiale de 200 clients ». 210 clients actifs en
    // base, dont les 205 du groupe LIMITE, classés avant les autres. Écarte : aucune limite (205 ou 210 rendus) ; une autre
    // limite (199, 201) ; une autre tranche que les 200 premiers par raison sociale (derniers, ordre d'insertion) ; une
    // recherche limitée elle aussi aux 200 premiers de la liste initiale (« <s> 20 » ne trouve que 200 à 204, au-delà).
    test('vue=selecteur garde la limite de 200 : sans recherche et avec une recherche qui en trouve 205, les 200 premiers par raison sociale, comme la réponse complète ; une recherche retrouve les clients au-delà ; de même par une clé clients:read', async () => {
      const avant = await empreinte();
      assert.equal(await prisma.client.count({ where: { actif: true } }), 210, 'témoin : 210 clients actifs en base');
      const deuxCentsPremiers = limite.slice(0, 200).map(paire);
      const auDela = limite.slice(200).map(paire);
      assert.equal(auDela.length, 5);
      const cas = [
        ['sans recherche', undefined, deuxCentsPremiers],
        ['recherche du groupe (205 trouvés)', q(prefixeLimite), deuxCentsPremiers],
        ['recherche des clients au-delà des 200 premiers', q(`${prefixeLimite} 20`), auDela],
      ];
      for (const [porte, auth, quiPorte] of [['/api', comptes.AD.auth, 'AD'], ['/api', comptes.AT.auth, 'AT'], ['/api/v1', cles.lecture.auth, 'clé clients:read']]) {
        for (const [quoi, parametres, attendu] of cas) {
          const allegee = await lire(requete(porte, parametres ? `${parametres}&vue=selecteur` : 'vue=selecteur'), auth);
          assert.equal(allegee.status, 200, `${quiPorte}, ${quoi}`);
          verifierAllegee(allegee.body, `${quiPorte}, ${quoi}`);
          assert.equal(allegee.body.clients.length, attendu.length, `${quiPorte}, ${quoi} : nombre de clients`);
          assert.deepEqual(allegee.body.clients, attendu, `${quiPorte}, ${quoi} : clients et ordre`);
          const complete = await lire(requete(porte, parametres), auth);
          assert.equal(complete.status, 200, `${quiPorte}, ${quoi}, sans vue`);
          assert.deepEqual(ids(allegee.body.clients), ids(complete.body.clients), `${quiPorte}, ${quoi} : mêmes clients, même ordre, même limite que la réponse complète`);
        }
      }
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], 'aucune lecture n’écrit');
    });

    // Cadrage, périmètre 1 : « règle actif=false inchangée » ; N8 : « technicien avec vue=selecteur&actif=false : actifs
    // seulement ; session non technicienne avec actif=false : désactivés seulement ». Décision de Nelson du 14-10-2026 : un
    // technicien ne consulte que les clients actifs (clientsActifsSeulement) ; une clé d'intégration lit les désactivés.
    // Écarte : `actif` ignoré par la réponse allégée (actifs rendus) ; les désactivés ouverts au technicien par la réponse
    // allégée ; actifs et désactivés mêlés ; une autre valeur que « false » lue comme « false » (« FALSE », « 0 »).
    test('vue=selecteur suit la règle actif=false : désactivés seulement (BZ, F) pour chaque session qui n’est pas technicienne et pour une clé clients:read, actifs seulement pour un technicien ; « FALSE » et « 0 » rendent les actifs ; comme la réponse complète', async () => {
      const avant = await empreinte();
      const desactives = [['SA', '/api', secours.auth], ...LECTEURS.map(([cle]) => [cle, '/api', comptes[cle].auth]), ['clé clients:read', '/api/v1', cles.lecture.auth], ['clé clients:read et clients:write', '/api/v1', cles.lectureEcriture.auth]];
      const cas = [
        ...desactives.map(([qui, porte, auth]) => [qui, porte, auth, 'actif=false', DESACTIVES]),
        ['TECH', '/api', comptes.TECH.auth, 'actif=false', ACTIFS],
        ['AD', '/api', comptes.AD.auth, 'actif=FALSE', ACTIFS],
        ['AD', '/api', comptes.AD.auth, 'actif=0', ACTIFS],
        ['AD', '/api', comptes.AD.auth, 'actif=true', ACTIFS],
      ];
      for (const [qui, porte, auth, actif, lettres] of cas) {
        const quoi = `${qui}, ${actif}`;
        const allegee = await lire(requete(porte, `${q(prefixeOrdre)}&${actif}&vue=selecteur`), auth);
        assert.equal(allegee.status, 200, quoi);
        verifierAllegee(allegee.body, quoi);
        assert.deepEqual(allegee.body.clients, attendus(lettres), `${quoi} : ${lettres.join(', ')}`);
        const complete = await lire(requete(porte, `${q(prefixeOrdre)}&${actif}`), auth);
        assert.equal(complete.status, 200, `${quoi}, sans vue`);
        assert.deepEqual(ids(allegee.body.clients), ids(complete.body.clients), `${quoi} : comme la réponse complète`);
      }
      // L'ordre des paramètres ne change rien (vue avant q et actif).
      const avantQ = await lire(requete('/api', `vue=selecteur&actif=false&${q(prefixeOrdre)}`), comptes.DIR.auth);
      assert.equal(avantQ.status, 200);
      assert.deepEqual(avantQ.body.clients, attendus(DESACTIVES), 'vue en tête : même réponse');
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], 'aucune lecture n’écrit');
    });

    // Cadrage, C2 : « accepté aussi par /api/v1/clients (même gestionnaire) » avec une clé `clients:read`, seule ou avec
    // d'autres scopes. Écarte : la réponse allégée réservée aux sessions (fiche entière par une clé) ; une autre liste
    // ou un autre ordre que la réponse complète de la clé.
    test('/api/v1/clients?vue=selecteur avec une clé clients:read, seule ou avec clients:write : réponse allégée, mêmes clients et même ordre que sans vue', async () => {
      const avant = await empreinte();
      for (const [quoi, cle] of [['clé clients:read', cles.lecture], ['clé clients:read et clients:write', cles.lectureEcriture]]) {
        const allegee = await lire(requete('/api/v1', `${q(prefixeOrdre)}&vue=selecteur`), cle.auth);
        assert.equal(allegee.status, 200, `${quoi} : ${JSON.stringify(allegee.body)}`);
        verifierAllegee(allegee.body, quoi);
        assert.deepEqual(allegee.body.clients, attendus(ACTIFS), `${quoi} : actifs du filtre, par raison sociale`);
        const complete = await lire(requete('/api/v1', q(prefixeOrdre)), cle.auth);
        assert.equal(complete.status, 200);
        assert.deepEqual(ids(allegee.body.clients), ids(complete.body.clients), `${quoi} : comme la réponse complète`);
        assert.ok(complete.body.clients.every((c) => Array.isArray(c.contacts)), `${quoi} : sans vue, fiche entière`);
      }
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], 'aucune lecture n’écrit (dernière utilisation de la clé mise à part)');
    });

    // Cadrage : « aucun droit nouveau », « refus 401/403 inchangés ». Chaque refus est le même, statut et corps, avec et sans
    // `vue=selecteur`, et n'écrit rien. Écarte : une réponse allégée servie sans session, à un compte désactivé, au
    // responsable (sans clients:read), à une clé sans ce scope, révoquée ou inconnue, ou par la mauvaise porte.
    test('refus inchangés avec vue=selecteur : 401 sans session, jeton invalide, compte désactivé ou clé sur la porte de session, 403 « Permission requise : clients:read » pour le responsable ; /api/v1 : 401 sans clé, jeton de session, clé inconnue ou révoquée, 403 « Scope requis : clients:read » pour une clé clients:write ou devis:read ; rien n’est écrit', async () => {
      const cas = [
        ['/api', undefined, 401, { error: REFUS.authentification }, 'sans session'],
        ['/api', entete('jeton-invalide'), 401, { error: REFUS.session }, 'jeton invalide'],
        ['/api', comptes.DESACTIVE.auth, 401, { code: 'COMPTE_DESACTIVE', error: 'Ce compte est désactivé.' }, 'compte désactivé'],
        ['/api', cles.lecture.auth, 401, { error: REFUS.session }, 'clé clients:read sur la porte de session'],
        ['/api', comptes.RESP.auth, 403, { error: REFUS.permission }, 'responsable, sans clients:read'],
        ['/api/v1', undefined, 401, { error: REFUS.cleRequise }, 'sans clé'],
        ['/api/v1', comptes.AD.auth, 401, { error: REFUS.cleRequise }, 'jeton de session de l’administrateur'],
        ['/api/v1', entete(`iris_${randomBytes(24).toString('hex')}`), 401, { error: REFUS.cleInvalide }, 'clé inconnue'],
        ['/api/v1', cles.revoquee.auth, 401, { error: REFUS.cleInvalide }, 'clé révoquée'],
        ['/api/v1', cles.ecriture.auth, 403, { error: REFUS.scope }, 'clé clients:write seule'],
        ['/api/v1', cles.devis.auth, 403, { error: REFUS.scope }, 'clé devis:read'],
      ];
      for (const [porte, auth, statut, corps, quoi] of cas) {
        for (const parametres of ['vue=selecteur', `${q(prefixeOrdre)}&vue=selecteur`, `${q(prefixeOrdre)}&actif=false&vue=selecteur`, undefined, q(prefixeOrdre)]) {
          const res = await sansEcriture(() => lire(requete(porte, parametres), auth), statut, `${porte}, ${quoi}, ${parametres ?? 'sans paramètre'}`);
          assert.deepEqual(res.body, corps, `${porte}, ${quoi}, ${parametres ?? 'sans paramètre'} : corps du refus inchangé, sans liste`);
        }
      }
    });

    // Cadrage : « Sans vue, ou avec une autre valeur, la réponse est inchangée (page Clients, intégrations) » ; critère :
    // « sans vue, réponse identique à avant ». Réponse attendue : la lecture d'avant le lot (fiche entière, contacts et
    // sites triés, principal d'abord), relue en base. Écarte : une valeur proche lue comme « selecteur » (casse, espace,
    // pluriel), une valeur vide lue comme la vue allégée, un champ retiré de la réponse complète, l'ordre des contacts ou
    // des sites changé.
    test('sans vue, ou avec une autre valeur (vide, « Selecteur », « SELECTEUR », « selecteur » suivi d’un espace, « selecteurs », « complete »), la réponse complète est inchangée : fiche entière, contacts et sites dans leur ordre, en session et par une clé', async () => {
      const avant = await empreinte();
      const attendue = await completeAttendue({ actif: true, raisonSociale: { startsWith: prefixeOrdre } });
      assert.deepEqual(attendue.map((c) => c.raisonSociale), ACTIFS.map((l) => `${prefixeOrdre} ${l}`), 'témoin : actifs par raison sociale');
      const c = attendue.find((client) => client.id === ordre.C.id);
      assert.deepEqual(c.contacts.map((contact) => contact.nom), ['Martin', 'Albert', 'Zoé'], 'témoin : contact principal, puis par nom');
      assert.deepEqual(c.sites.map((site) => site.nom), ['Siège', 'Atelier', 'Entrepôt'], 'témoin : site principal, puis par nom');
      for (const champ of ['id', 'raisonSociale', 'nomCommercial', 'siren', 'typeClient', 'email', 'telephone', 'actif', 'createdAt', 'updatedAt', 'contacts', 'sites']) {
        assert.ok(Object.hasOwn(c, champ), `témoin : la fiche entière porte ${champ}`);
      }
      const variantes = ['', 'vue=', 'vue=Selecteur', 'vue=SELECTEUR', 'vue=selecteur%20', 'vue=selecteurs', 'vue=complete'];
      for (const [porte, auth, qui] of [['/api', comptes.AD.auth, 'AD'], ['/api', comptes.TECH.auth, 'TECH'], ['/api/v1', cles.lecture.auth, 'clé clients:read']]) {
        for (const variante of variantes) {
          const res = await lire(requete(porte, `${q(prefixeOrdre)}${variante ? `&${variante}` : ''}`), auth);
          assert.equal(res.status, 200, `${qui}, ${variante || 'sans vue'}`);
          assert.deepEqual(res.body, { clients: attendue }, `${qui}, ${variante || 'sans vue'} : réponse complète inchangée`);
        }
      }
      // Désactivés (session non technicienne et clé) : réponse complète inchangée aussi.
      const desactivesAttendus = await completeAttendue({ actif: false, raisonSociale: { startsWith: prefixeOrdre } });
      assert.deepEqual(desactivesAttendus.map((client) => client.id), ids(attendus(DESACTIVES)), 'témoin : désactivés par raison sociale');
      for (const [porte, auth, qui] of [['/api', comptes.CPT.auth, 'CPT'], ['/api/v1', cles.lecture.auth, 'clé clients:read']]) {
        const res = await lire(requete(porte, `${q(prefixeOrdre)}&actif=false&vue=complete`), auth);
        assert.equal(res.status, 200, qui);
        assert.deepEqual(res.body, { clients: desactivesAttendus }, `${qui}, actif=false : réponse complète inchangée`);
      }
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], 'aucune lecture n’écrit');
    });
  });
}
