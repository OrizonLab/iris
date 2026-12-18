// Lot « Journal des clients » : la désactivation et la réactivation d'une fiche client s'inscrivent au journal des
// chantiers, interventions et contrats (JournalSaisieChantier), sous un cinquième parent, `clientId`.
//
// Décision appliquée, mot pour mot. Question posée par Claude Code le 04-12-2026 à 11:40:16 UTC : « Journal des clients.
// La désactivation et la réactivation d'un client ne laissent aucune trace aujourd'hui, car il n'existe pas de journal des
// clients. Faut-il en créer un ? » Réponse de Nelson du 05-12-2026 à 08:31:24 UTC : « 3. Journal des clients : la
// désactivation et la réactivation ne sont tracées nulle part. Je dit oui à un journal. » Lecture retenue, à corriger par
// Nelson si besoin : seules la désactivation et la réactivation d'une fiche entrent au journal.
//
// Cadrage du lot (corps de la PR) et contrôle de cohérence avant le code (mode 1, 05-12-2026, `main` = 74367a4, lot 2) :
//  - modèle (N1 du contrôle) : parent `clientId` du journal existant, toujours un seul parent
//    (JournalSaisieChantier_parent_unique_check) ; JournalSaisieChantier_client_check : une entrée d'un client porte la
//    cible CLIENT, `cibleId` = `clientId`, et seulement les actions DESACTIVATION ou REACTIVATION ; ajout seul et
//    horodatage par la base (déclencheurs de #304 et #582), compte auteur obligatoire (décision de Nelson du 22-10-2026) ;
//  - écriture : DELETE /api/clients/:id, sous le verrou de la fiche (FOR UPDATE), dans une transaction ; une fiche active
//    passe désactivée et l'entrée DESACTIVATION s'écrit dans la même transaction ; une fiche déjà désactivée est rendue
//    telle quelle, sans écriture ; PUT /api/clients/:id : `actif` relu sous le verrou, une entrée seulement si `actif`
//    change ; auteur : le compte en session, nom figé ; `avant` et `apres` : { actif } ;
//  - clés d'intégration (C2 du contrôle, option (a), choix par défaut, à confirmer) : DELETE /api/v1/clients/:id, et
//    PUT /api/v1/clients/:id dont le corps porte `actif` (quelle qu'en soit la valeur), répondent 403 avant toute
//    validation, sans écriture ; la clé garde ses autres écritures de l'annuaire ;
//  - création (C3 du contrôle, choix par défaut, à confirmer) : POST /api/clients et POST /api/v1/clients avec
//    `actif: false` répondent 400, sans écriture ;
//  - lecture : GET /api/clients/:id/journal-saisies, la plus récente d'abord, sous requireGestionClients (administration,
//    directeur compris, et assistante technique ; choix par défaut, le plus restrictif, à confirmer) ; 404 « Client
//    introuvable. » ; pas de porte /api/v1.
//
// Preuve de chaque refus et de chaque appel sans changement : empreinte de toute la base (chaque table du schéma public,
// contenu compris, `updatedAt` compris), relue après l'appel ; la seule colonne ignorée est la dernière utilisation d'une
// clé (ApiAccessKey.dernierUsageLe), que la porte /api/v1 écrit sans attendre à chaque appel admis par le scope et qui
// n'est pas une écriture de la route (même règle que la matrice des clés, D1a-5d-3). Chaque écriture admise est prouvée
// par la liste exacte des tables changées et par le contenu exact de l'entrée.
//
// Fichier propre au lot, avec sa base jetable : `node --test` exécute les fichiers en parallèle, et api.test.mjs, qui
// tourne en même temps sur TEST_DATABASE_URL, purge les données « TEST » ; les déclencheurs posés par le test de la
// transaction ne doivent pas toucher les autres fichiers. TEST_DATABASE_URL ne sert ici que de connexion
// administrative : une base neuve est créée par copie du modèle migré (aides/base-modele.mjs), servie à l'application
// montée en mémoire, puis supprimée (retentée, comme #552). Sans TEST_DATABASE_URL, le fichier s'annonce ignoré : un
// SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Journal des clients : désactivation et réactivation d’une fiche tracées au journal des saisies (réponse 3 de Nelson du 05-12-2026)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts (apostrophe typographique). Ceux du lot sont recopiés du corps de la PR et de domaines/clients/journal.ts ;
// les autres sont les refus existants, que le lot ne change pas.
const REFUS = {
  cle: 'Une clé d’intégration ne désactive ni ne réactive une fiche client : le journal des clients exige un compte auteur. Réservé à la gestion des clients, en session.',
  creation: 'Un client se crée actif : désactivez sa fiche ensuite, depuis la fiche.',
  gestion: 'Accès réservé à l’administration et à l’assistante technique.',
  ecritureIntrouvable: 'Enregistrement introuvable.',
  lectureIntrouvable: 'Client introuvable.',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  champActif: 'Champ client invalide : actif',
  // Lot FE-1c : le type « Particulier » remplace la case « pas de SIRET » (contrat commun du lot, message exact).
  particulierSiren: 'Un client particulier n’a pas de SIREN : videz le SIREN ou choisissez un autre type de client.',
  sirenMalForme: 'Le SIREN doit contenir 9 chiffres.',
  scopeEcriture: 'Scope requis : clients:write',
  auteurTrace: 'Ce compte est l’auteur de données tracées : le supprimer effacerait une preuve de traçabilité. Désactivez-le plutôt pour lui retirer l’accès.',
  // Durées de conservation, lot B (cadrage v2, point 9) : le refus distingue la modification de la suppression, admise une fois
  // la durée de conservation échue (désactivation ou réactivation d'une fiche : durée réglée, cinq ans à l'installation).
  modificationJournal: 'Le journal des chantiers, interventions et contrats est en ajout seul : une écriture ne se modifie pas.',
  suppressionJournal: 'Le journal des chantiers, interventions et contrats est en ajout seul : une écriture ne se supprime qu\'une fois sa durée de conservation échue.',
};
// Comptes qui gèrent les clients (gereLesClients : administration, directeur compris, et assistante technique), et les
// sept autres types de compte, qui consultent l'annuaire ou non, mais ne le gèrent pas.
const GESTION = [['AD', 'ADMIN'], ['AD-COM', 'ADMIN', { estCommercial: true }], ['DIR', 'DIRECTEUR'], ['AT', 'ASSISTANTE_TECHNIQUE']];
const SANS_GESTION = [
  ['CT', 'CONDUCTEUR_TRAVAUX'], ['RESP', 'RESPONSABLE'], ['COM', 'COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'],
  ['DC', 'DIRECTEUR_COMMERCIAL'], ['CPT', 'COMPTABLE'], ['TECH', 'TECHNICIEN'],
];
const COMPTE_SYSTEME_ID = '00000000-0000-4000-8000-000000000001';

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_journal_clients_${randomBytes(6).toString('hex')}`;
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenance.toString() });
    let baseCreee = false;

    let request; let app; let prisma; let appPrisma; let jwt;
    let secours = { id: '', name: '' };
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}`;
    const comptes = {};
    const cles = {};

    const creerCompte = async (role, cle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `journal-clients.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST ${cle} ${s}`, role, ...extra } });
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    // Les comptes qui gèrent les clients, super administrateur (accès de secours) compris : [nom, en-tête, compte].
    const QUI_GERE = () => [['SA', secours.auth, secours], ...GESTION.map(([cle]) => [cle, comptes[cle].auth, comptes[cle]])];
    const QUI_NE_GERE_PAS = () => SANS_GESTION.map(([cle]) => [cle, comptes[cle].auth, comptes[cle]]);

    // --- Appels ---
    const appeler = (methode, chemin, corps, auth) => {
      const requete = request(app)[methode](chemin);
      if (auth) requete.set(auth);
      return methode === 'get' ? requete : requete.send(corps ?? {});
    };
    const desactiver = (id, auth, porte = '/api') => appeler('delete', `${porte}/clients/${id}`, undefined, auth);
    const modifier = (id, corps, auth, porte = '/api') => appeler('put', `${porte}/clients/${id}`, corps, auth);
    const creer = (corps, auth, porte = '/api') => appeler('post', `${porte}/clients`, corps, auth);
    const lireJournal = (id, auth, porte = '/api') => appeler('get', `${porte}/clients/${id}/journal-saisies`, undefined, auth);

    // --- État de la base ---
    // Empreinte de toute la base : chaque table du schéma public (hors historique des migrations), nombre de lignes et
    // empreinte de leur contenu, sans la dernière utilisation d'une clé (voir l'en-tête), en une seule requête.
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg((to_jsonb(x) - 'dernierUsageLe')::text, '|' ORDER BY (to_jsonb(x) - 'dernierUsageLe')::text), '')) AS h FROM "${table}" x`;
    const empreinteTable = async (client, table) => {
      const [{ n, h }] = await client.$queryRawUnsafe(sqlEmpreinte(table));
      return `${n}:${h}`;
    };
    let requeteEmpreinte = null;
    const empreinte = async (client = prisma) => {
      if (!requeteEmpreinte) {
        const tables = (await client.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(tables.includes('Client') && tables.includes('JournalSaisieChantier') && tables.includes('ApiAccessKey') && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await client.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]).sort();
    const journal = (clientId) => prisma.journalSaisieChantier.findMany({ where: { clientId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const fiche = (id) => prisma.client.findUniqueOrThrow({ where: { id } });
    // Instant de l'horloge de la base, en millisecondes, tronqué (horodatage par la base, #582). La colonne TIMESTAMP(3)
    // arrondit l'instant de l'insertion à la milliseconde (jusqu'à 0,5 ms plus tard), quand la borne relevée après l'appel
    // est tronquée : 1 ms de marge en haut de l'encadrement, comme journal-saisie-horodatage-migration.test.mjs (C3 de #582 ;
    // N1 de l'audit des droits de #780).
    const MARGE_MS = 1;
    const instantBase = async () => Number((await prisma.$queryRaw`SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS ms`)[0].ms);

    // Une entrée telle que le lot l'écrit : tous ses champs hors identifiant et horodatage (imposé par la base, #582).
    const contenu = (e) => ({
      chantierId: e.chantierId, interventionId: e.interventionId, contratMaintenanceId: e.contratMaintenanceId, contratRecurrentId: e.contratRecurrentId,
      clientId: e.clientId, cible: e.cible, cibleId: e.cibleId, action: e.action, auteurId: e.auteurId, auteurNom: e.auteurNom,
      avant: e.avant, apres: e.apres, motif: e.motif,
    });
    const attendue = (clientId, auteur, action) => ({
      chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: null,
      clientId, cible: 'CLIENT', cibleId: clientId, action, auteurId: auteur.id, auteurNom: auteur.name,
      avant: { actif: action === 'REACTIVATION' ? false : true }, apres: { actif: action === 'REACTIVATION' }, motif: null,
    });

    // Un refus, ou une demande admise qui ne doit rien écrire (`message` vaut alors `undefined`) : statut attendu, message
    // exact, empreinte de toute la base inchangée.
    const sansEcriture = async (appel, statut, message, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      if (message !== undefined) assert.equal(res.body?.error, message, `${quoi} : message exact`);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };
    // Un changement d'`actif` admis : 200, seules la fiche et le journal changent, une seule entrée nouvelle pour cette fiche,
    // horodatée par la base pendant l'appel. Rend la réponse, l'entrée et la fiche relue.
    const ecrit = async (appel, quoi, clientId) => {
      const avant = await empreinte();
      const journalAvant = await journal(clientId);
      const debut = await instantBase();
      const res = await appel();
      const fin = await instantBase();
      assert.equal(res.status, 200, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      assert.deepEqual(tablesChangees(avant, await empreinte()), ['Client', 'JournalSaisieChantier'], `${quoi} : seuls la fiche et le journal sont écrits`);
      const entrees = await journal(clientId);
      assert.equal(entrees.length, journalAvant.length + 1, `${quoi} : une seule entrée nouvelle`);
      const anciens = new Set(journalAvant.map((e) => e.id));
      const [entree] = entrees.filter((e) => !anciens.has(e.id));
      const horodatage = entree.createdAt.getTime();
      assert.ok(horodatage >= debut && horodatage <= fin + MARGE_MS, `${quoi} : horodatée par la base pendant l’appel (${horodatage} hors de [${debut}, ${fin} + ${MARGE_MS}])`);
      return { res, entree, relue: await fiche(clientId) };
    };
    // Une écriture admise qui ne touche pas `actif` (ou le laisse inchangé) : 200, aucune entrée de journal, et aucune autre
    // table que la fiche (`exactement` : la fiche doit changer).
    const sansJournal = async (appel, quoi, clientId, { exactement = true } = {}) => {
      const avant = await empreinte();
      const journalAvant = (await journal(clientId)).length;
      const res = await appel();
      assert.equal(res.status, 200, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      const changees = tablesChangees(avant, await empreinte());
      if (exactement) assert.deepEqual(changees, ['Client'], `${quoi} : seule la fiche est écrite`);
      else assert.ok(changees.every((t) => t === 'Client'), `${quoi} : rien d’autre que la fiche (${changees.join(', ')})`);
      assert.equal((await journal(clientId)).length, journalAvant, `${quoi} : aucune entrée au journal`);
      return res;
    };

    // --- Données ---
    const creerClient = (extra = {}) => prisma.client.create({ data: { raisonSociale: `TEST Journal client ${suffixe()}`, ...extra } });
    const creerCle = async (scopes) => {
      const res = await appeler('post', '/api/admin/api-keys', { nom: `TEST journal clients ${scopes.join(' ')} ${suffixe()}`, scopes }, secours.auth);
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return entete(res.body.apiKey);
    };

    // Une transaction de test tient la fiche (FOR UPDATE) : la requête part, attend ce verrou (constaté par
    // pg_blocking_pids), puis la transaction change la fiche directement en base et valide. L'état attendu après la
    // réponse est relevé dans la transaction : toute la base avant le départ de la requête, puis la table des clients une
    // fois changée. Modèle : `sousVerrou` de journal-cloture-chantier.test.mjs.
    const sousVerrou = async (clientId, lancer, changer) => {
      let reponse; let attendu;
      await prisma.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        await tx.$queryRaw`SELECT "id" FROM "Client" WHERE "id" = ${clientId} FOR UPDATE`;
        attendu = await empreinte(tx);
        reponse = lancer().then((r) => r);
        let attente = false;
        for (let tour = 0; tour < 150 && !attente; tour += 1) {
          attente = (await prisma.$queryRaw`SELECT count(*)::int AS n FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`)[0].n > 0;
          if (!attente) await new Promise((r) => setTimeout(r, 20));
        }
        assert.equal(attente, true, 'la requête attend la fiche verrouillée');
        await changer(tx);
        attendu.Client = await empreinteTable(tx, 'Client');
      }, { timeout: 20_000, maxWait: 10_000 });
      return { res: await reponse, attendu };
    };

    before(async () => {
      assert.ok(['127.0.0.1', 'localhost'].includes(source.hostname), 'seul un PostgreSQL local est autorisé');
      assert.notEqual(source.pathname.slice(1), nomBase);
      await administrationPg.connect();
      // Copie de la base modèle migrée une fois, sous verrou (mesure 3 du 12-12-2026, aides/base-modele.mjs).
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
      const compteSecours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, role: true } });
      assert.equal(compteSecours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      secours = { ...compteSecours, auth: entete(connexion.body.token) };
      for (const [cle, role, extra] of [...GESTION, ...SANS_GESTION]) comptes[cle] = await creerCompte(role, cle, extra);
      cles.ecriture = await creerCle(['clients:write']);
      cles.lecture = await creerCle(['clients:read']);
      cles.lectureEcriture = await creerCle(['clients:read', 'clients:write']);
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

    // ------------------------------------------------------------------------------------------------------------------
    // Désactivation par DELETE /api/clients/:id (cadrage, « Écriture », premier point).
    // ------------------------------------------------------------------------------------------------------------------

    // Contenu exact de l'entrée, pour chaque compte qui gère les clients. Écarte : une désactivation sans entrée
    // (comportement d'avant le lot) ; une entrée au nom d'un autre compte ; l'action REACTIVATION, ou une cible autre que
    // CLIENT ; un « avant » pris sur l'« après » ; un instantané qui emporterait d'autres champs de la fiche (égalité
    // stricte des clés) ; une autre table écrite (journal d'administration, par exemple) ; une écriture hors de l'appel.
    test('désactivation d’une fiche active par chaque compte qui gère les clients (SA, AD, AD-COM, DIR, AT) : 200, une entrée CLIENT DESACTIVATION à son nom, avant { actif: true }, après { actif: false }, horodatée par la base, et rien d’autre d’écrit', async () => {
      for (const [quoi, auth, auteur] of QUI_GERE()) {
        const client = await creerClient();
        const { res, entree, relue } = await ecrit(() => desactiver(client.id, auth), quoi, client.id);
        assert.equal(relue.actif, false, `${quoi} : fiche désactivée`);
        assert.deepEqual(contenu(entree), attendue(client.id, auteur, 'DESACTIVATION'), `${quoi} : contenu de l’entrée`);
        assert.deepEqual([res.body.id, res.body.actif, res.body.raisonSociale], [client.id, false, client.raisonSociale], `${quoi} : réponse`);
        assert.ok(await prisma.client.findUnique({ where: { id: client.id } }), `${quoi} : la fiche reste en base`);
      }
    });

    // Cadrage : « une fiche déjà désactivée est renvoyée telle quelle, sans écriture ». Fiches désactivées par l'API (une
    // entrée déjà au journal) et en base sans trace (aucune reprise, règle 4). Écarte : une seconde entrée DESACTIVATION
    // (avant { actif: true } faux) ; une fiche réécrite (`updatedAt` changé, état d'avant le lot) ; un refus (409, 404).
    test('désactivation d’une fiche déjà désactivée, par l’API ou en base : 200, fiche rendue telle quelle, rien n’est écrit, ni entrée ni `updatedAt`', async () => {
      const parLApi = await creerClient();
      await ecrit(() => desactiver(parLApi.id, comptes.AD.auth), 'première désactivation', parLApi.id);
      const enBase = await creerClient({ actif: false });
      for (const [quoi, client] of [['désactivée par l’API', parLApi], ['désactivée en base', enBase]]) {
        const avant = await fiche(client.id);
        for (const [qui, auth] of [['SA', secours.auth], ['AT', comptes.AT.auth], ['DIR', comptes.DIR.auth]]) {
          const res = await sansEcriture(() => desactiver(client.id, auth), 200, undefined, `${qui}, fiche ${quoi}`);
          assert.deepEqual([res.body.id, res.body.actif, res.body.updatedAt], [client.id, false, avant.updatedAt.toISOString()], `${qui}, fiche ${quoi} : rendue telle quelle`);
        }
      }
      assert.equal((await journal(parLApi.id)).length, 1, 'une seule entrée, celle de la première désactivation');
      assert.equal((await journal(enBase.id)).length, 0, 'aucune entrée pour la fiche désactivée en base');
    });

    // Cadrage : « 404 inchangé » ; tâche : « les comptes refusés (403) et la fiche inconnue (404) n'écrivent rien ».
    // Écarte : une entrée écrite avant la garde ou avant la lecture de la fiche ; un refus d'un autre code.
    test('désactivation refusée : 403 pour chaque type de compte qui ne gère pas les clients, 404 « Enregistrement introuvable. » pour une fiche inconnue, 401 sans session ou avec un jeton invalide ; rien n’est écrit', async () => {
      const client = await creerClient();
      for (const [quoi, auth] of QUI_NE_GERE_PAS()) {
        await sansEcriture(() => desactiver(client.id, auth), 403, REFUS.gestion, `${quoi}, fiche active`);
        await sansEcriture(() => desactiver(randomUUID(), auth), 403, REFUS.gestion, `${quoi}, fiche inconnue`);
      }
      for (const [quoi, auth] of QUI_GERE()) await sansEcriture(() => desactiver(randomUUID(), auth), 404, REFUS.ecritureIntrouvable, `${quoi}, fiche inconnue`);
      await sansEcriture(() => desactiver(client.id, undefined), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => desactiver(client.id, entete('jeton-invalide')), 401, REFUS.session, 'jeton invalide');
      assert.equal((await fiche(client.id)).actif, true);
      assert.equal((await journal(client.id)).length, 0);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Désactivation et réactivation par PUT /api/clients/:id (cadrage, « Écriture », deuxième point).
    // ------------------------------------------------------------------------------------------------------------------

    // Chaque compte qui gère désactive puis réactive par PUT. Écarte : une réactivation sans entrée (seul DELETE
    // journalisé) ; l'action DESACTIVATION écrite pour une réactivation ; un « avant » faux ; une entrée au nom d'un autre.
    test('PUT { actif: false } puis { actif: true } par chaque compte qui gère les clients : une entrée DESACTIVATION puis une REACTIVATION à son nom, avant et après { actif }', async () => {
      for (const [quoi, auth, auteur] of QUI_GERE()) {
        const client = await creerClient();
        const desactivation = await ecrit(() => modifier(client.id, { actif: false }, auth), `${quoi}, désactivation`, client.id);
        assert.deepEqual([desactivation.res.body.actif, desactivation.relue.actif], [false, false], `${quoi}, désactivation`);
        assert.deepEqual(contenu(desactivation.entree), attendue(client.id, auteur, 'DESACTIVATION'), `${quoi}, désactivation`);
        const reactivation = await ecrit(() => modifier(client.id, { actif: true }, auth), `${quoi}, réactivation`, client.id);
        assert.deepEqual([reactivation.res.body.actif, reactivation.relue.actif], [true, true], `${quoi}, réactivation`);
        assert.deepEqual(contenu(reactivation.entree), attendue(client.id, auteur, 'REACTIVATION'), `${quoi}, réactivation`);
        assert.ok(reactivation.entree.createdAt >= desactivation.entree.createdAt, `${quoi} : ordre des horodatages`);
      }
      // Réactivation après une désactivation par DELETE, par un autre compte : chacun est l'auteur de son acte.
      const client = await creerClient();
      await ecrit(() => desactiver(client.id, comptes.AT.auth), 'désactivation par AT', client.id);
      const { entree } = await ecrit(() => modifier(client.id, { actif: true }, comptes.DIR.auth), 'réactivation par DIR', client.id);
      assert.deepEqual((await journal(client.id)).map(contenu), [attendue(client.id, comptes.AT, 'DESACTIVATION'), attendue(client.id, comptes.DIR, 'REACTIVATION')]);
      assert.equal(entree.auteurId, comptes.DIR.id);
    });

    // Lecture retenue : seule l'activation entre au journal, et l'instantané ne porte que { actif }. Écarte : un instantané
    // de toute la fiche, ou du corps reçu (nom commercial) ; deux entrées (une par champ) ; le nom commercial non écrit.
    test('PUT qui change actif et le nom commercial ensemble : une seule entrée, dont l’avant et l’après ne portent que actif ; le nom commercial est écrit', async () => {
      const client = await creerClient({ nomCommercial: 'TEST Ancien nom commercial' });
      const { entree, relue } = await ecrit(() => modifier(client.id, { actif: false, nomCommercial: 'TEST Nouveau nom commercial' }, comptes.AT.auth), 'désactivation et nom commercial', client.id);
      assert.deepEqual(contenu(entree), attendue(client.id, comptes.AT, 'DESACTIVATION'));
      assert.deepEqual([relue.actif, relue.nomCommercial], [false, 'TEST Nouveau nom commercial']);
      const reactivation = await ecrit(() => modifier(client.id, { nomCommercial: 'TEST Troisième nom', actif: true }, comptes.AD.auth), 'réactivation et nom commercial', client.id);
      assert.deepEqual(contenu(reactivation.entree), attendue(client.id, comptes.AD, 'REACTIVATION'));
      assert.deepEqual([reactivation.relue.actif, reactivation.relue.nomCommercial], [true, 'TEST Troisième nom']);
    });

    // Cadrage : « une entrée DESACTIVATION ou REACTIVATION s'écrit seulement si actif change » ; « PUT sans actif, ou avec
    // actif inchangé : aucune entrée ». Écarte : une entrée écrite dès qu'`actif` figure au corps ; une entrée pour toute
    // modification de la fiche (journal de toutes les modifications, hors de la lecture retenue).
    test('PUT sans actif, ou avec actif inchangé (vrai sur une fiche active, faux sur une fiche désactivée), seul ou avec un autre champ : 200, aucune entrée au journal', async () => {
      const active = await creerClient();
      const desactivee = await creerClient({ actif: false });
      for (const [quoi, auth] of QUI_GERE()) {
        await sansJournal(() => modifier(active.id, { nomCommercial: `TEST Nom ${quoi} ${suffixe()}` }, auth), `${quoi}, sans actif, fiche active`, active.id);
        await sansJournal(() => modifier(desactivee.id, { nomCommercial: `TEST Nom ${quoi} ${suffixe()}` }, auth), `${quoi}, sans actif, fiche désactivée`, desactivee.id);
        await sansJournal(() => modifier(active.id, { actif: true }, auth), `${quoi}, actif vrai sur une fiche active`, active.id, { exactement: false });
        await sansJournal(() => modifier(desactivee.id, { actif: false }, auth), `${quoi}, actif faux sur une fiche désactivée`, desactivee.id, { exactement: false });
        await sansJournal(() => modifier(active.id, { actif: true, telephone: `01 23 ${String(rang).padStart(2, '0')} 45 67` }, auth), `${quoi}, actif vrai et téléphone, fiche active`, active.id);
        await sansJournal(() => modifier(desactivee.id, { actif: false, telephone: `02 23 ${String(rang).padStart(2, '0')} 45 67` }, auth), `${quoi}, actif faux et téléphone, fiche désactivée`, desactivee.id);
        await sansJournal(() => modifier(active.id, {}, auth), `${quoi}, corps vide`, active.id, { exactement: false });
      }
      assert.deepEqual([(await fiche(active.id)).actif, (await fiche(desactivee.id)).actif], [true, false]);
      assert.equal(await prisma.journalSaisieChantier.count({ where: { clientId: { in: [active.id, desactivee.id] } } }), 0);
    });

    // Refus qui portent un changement d'`actif` : aucune entrée et aucune écriture. Écarte : une entrée écrite avant la
    // garde, avant la lecture de la fiche, avant la validation du corps, ou avant le contrôle de l'identité fiscale sur l'état
    // final (même transaction ; lot FE-1c : un particulier n'a pas de SIREN).
    test('PUT qui changerait actif, refusé : 403 sans la gestion des clients, 404 pour une fiche inconnue, 400 pour un actif mal formé ou un SIREN sur un particulier ; rien n’est écrit, ni fiche ni entrée', async () => {
      const active = await creerClient();
      const desactivee = await creerClient({ actif: false });
      for (const [quoi, auth] of QUI_NE_GERE_PAS()) {
        await sansEcriture(() => modifier(active.id, { actif: false }, auth), 403, REFUS.gestion, `${quoi}, désactivation`);
        await sansEcriture(() => modifier(desactivee.id, { actif: true }, auth), 403, REFUS.gestion, `${quoi}, réactivation`);
      }
      for (const [quoi, auth] of QUI_GERE()) {
        await sansEcriture(() => modifier(randomUUID(), { actif: false }, auth), 404, REFUS.ecritureIntrouvable, `${quoi}, fiche inconnue`);
        for (const valeur of ['false', null, 0]) {
          await sansEcriture(() => modifier(active.id, { actif: valeur }, auth), 400, REFUS.champActif, `${quoi}, actif ${JSON.stringify(valeur)}`);
        }
      }
      const particulier = await creerClient({ typeClient: 'PARTICULIER' });
      await sansEcriture(() => modifier(particulier.id, { actif: false, siren: '123456789' }, comptes.AD.auth), 400, REFUS.particulierSiren, 'désactivation et SIREN sur un particulier');
      await sansEcriture(() => modifier(active.id, { actif: false, siren: '123' }, comptes.AT.auth), 400, REFUS.sirenMalForme, 'désactivation et SIREN mal formé');
      await sansEcriture(() => modifier(active.id, { actif: false }, undefined), 401, REFUS.authentification, 'sans session');
      assert.deepEqual([(await fiche(active.id)).actif, (await fiche(desactivee.id)).actif, (await fiche(particulier.id)).actif], [true, false, true]);
      assert.equal(await prisma.journalSaisieChantier.count({ where: { clientId: { in: [active.id, desactivee.id, particulier.id] } } }), 0);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Clés d'intégration (C2 du contrôle, option (a) ; choix par défaut, à confirmer).
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage : DELETE /api/v1/clients/:id répond 403 « avant toute validation, sans écriture ». Écarte : la désactivation
    // admise d'avant le lot (200 écrit, sans entrée) ; une désactivation écrite sans entrée ou avec une entrée sans compte ;
    // le 404 d'une fiche inconnue rendu avant le refus (la clé apprendrait l'existence d'une fiche par cette route) ; une
    // fiche déjà désactivée rendue telle quelle (200) au lieu du refus.
    test('clé clients:write : DELETE /api/v1/clients/:id répond 403 au message exact, sur une fiche active, une fiche désactivée et une fiche inconnue, sans rien écrire', async () => {
      const active = await creerClient();
      const desactivee = await creerClient({ actif: false });
      for (const [quoi, cle] of [['clé clients:write', cles.ecriture], ['clé clients:read et clients:write', cles.lectureEcriture]]) {
        await sansEcriture(() => desactiver(active.id, cle, '/api/v1'), 403, REFUS.cle, `${quoi}, fiche active`);
        await sansEcriture(() => desactiver(desactivee.id, cle, '/api/v1'), 403, REFUS.cle, `${quoi}, fiche désactivée`);
        await sansEcriture(() => desactiver(randomUUID(), cle, '/api/v1'), 403, REFUS.cle, `${quoi}, fiche inconnue`);
      }
      assert.deepEqual([(await fiche(active.id)).actif, (await fiche(desactivee.id)).actif], [true, false]);
    });

    // Cadrage : PUT /api/v1/clients/:id « dont le corps porte actif (quelle qu'en soit la valeur) » : 403 avant toute
    // validation. Écarte : un refus limité aux valeurs qui changeraient la fiche (actif inchangé admis) ; un refus après la
    // validation (400 sur un actif ou un SIREN mal formé, au lieu du 403) ; un refus après la lecture de la fiche (404) ; une
    // écriture partielle des autres champs du corps.
    test('clé clients:write : PUT /api/v1/clients/:id dont le corps porte actif (vrai, faux, inchangé, null, texte), seul ou avec un autre champ valide ou mal formé, et sur une fiche inconnue : 403 au message exact avant toute validation, rien d’écrit', async () => {
      const active = await creerClient();
      const desactivee = await creerClient({ actif: false });
      const corps = [
        ['actif faux', { actif: false }], ['actif vrai', { actif: true }], ['actif null', { actif: null }], ['actif en texte', { actif: 'non' }],
        ['actif faux et nom commercial', { actif: false, nomCommercial: 'TEST Nom par clé' }], ['actif vrai et SIREN mal formé', { actif: true, siren: '123' }],
        ['actif faux et raison sociale trop longue', { actif: false, raisonSociale: 'x'.repeat(501) }],
      ];
      for (const [quoi, corpsEnvoye] of corps) {
        for (const [etat, id] of [['fiche active', active.id], ['fiche désactivée', desactivee.id], ['fiche inconnue', randomUUID()]]) {
          await sansEcriture(() => modifier(id, corpsEnvoye, cles.ecriture, '/api/v1'), 403, REFUS.cle, `${quoi}, ${etat}`);
        }
      }
      assert.deepEqual([(await fiche(active.id)).actif, (await fiche(desactivee.id)).actif], [true, false]);
      assert.deepEqual([(await fiche(active.id)).nomCommercial, (await fiche(desactivee.id)).nomCommercial], [null, null]);
    });

    // Cadrage : « La clé garde ses autres écritures de l'annuaire » ; « un PUT /api/v1 sans actif reste permis ». Le refus de
    // scope reste celui de la porte /api/v1, avant le refus du lot. Écarte : un refus de tout PUT par clé ; une entrée écrite
    // pour une modification par clé ; le refus du lot rendu à une clé sans le scope.
    test('clé clients:write : PUT /api/v1/clients/:id sans actif reste permis (200, fiche écrite, aucune entrée), sur une fiche active comme désactivée ; une clé clients:read reçoit le refus de scope sur DELETE et PUT, sans rien écrire', async () => {
      const active = await creerClient();
      const desactivee = await creerClient({ actif: false });
      for (const [etat, client] of [['fiche active', active], ['fiche désactivée', desactivee]]) {
        const res = await sansJournal(() => modifier(client.id, { nomCommercial: `TEST Nom par clé ${suffixe()}` }, cles.ecriture, '/api/v1'), `clé, ${etat}`, client.id);
        assert.equal(res.body.actif, client.actif, `clé, ${etat} : activation inchangée`);
      }
      await sansEcriture(() => desactiver(active.id, cles.lecture, '/api/v1'), 403, REFUS.scopeEcriture, 'clé clients:read, DELETE');
      await sansEcriture(() => modifier(active.id, { actif: false }, cles.lecture, '/api/v1'), 403, REFUS.scopeEcriture, 'clé clients:read, PUT actif');
      await sansEcriture(() => desactiver(active.id, undefined, '/api/v1'), 401, 'Clé API Iris requise', 'sans clé, DELETE');
      // Un jeton de session n'ouvre pas la porte des clés.
      await sansEcriture(() => desactiver(active.id, secours.auth, '/api/v1'), 401, 'Clé API Iris requise', 'jeton de session sur /api/v1');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Création (C3 du contrôle ; choix par défaut, à confirmer : un client se crée actif).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une fiche créée désactivée sans trace (état d'avant le lot) ; une fiche créée active malgré `actif: false`
    // (corps ignoré en silence) ; une entrée « Désactivation » écrite à la création (autre option du contrôle, non retenue) ;
    // un refus réservé à la porte de session ou à celle des clés.
    test('création avec actif: false, en session (SA, AD, DIR, AT) et par une clé clients:write : 400 au message exact, aucune fiche créée ni entrée ; un compte sans la gestion reçoit d’abord le 403 de la garde', async () => {
      const raisonSociale = `TEST Journal client né désactivé ${suffixe()}`;
      for (const [quoi, auth] of [['SA', secours.auth], ['AD', comptes.AD.auth], ['DIR', comptes.DIR.auth], ['AT', comptes.AT.auth]]) {
        await sansEcriture(() => creer({ raisonSociale, actif: false }, auth), 400, REFUS.creation, `${quoi}, session`);
      }
      await sansEcriture(() => creer({ raisonSociale, actif: false }, cles.ecriture, '/api/v1'), 400, REFUS.creation, 'clé clients:write');
      await sansEcriture(() => creer({ raisonSociale, actif: false, typeClient: 'PARTICULIER' }, comptes.AT.auth), 400, REFUS.creation, 'particulier, AT');
      for (const [quoi, auth] of QUI_NE_GERE_PAS()) await sansEcriture(() => creer({ raisonSociale, actif: false }, auth), 403, REFUS.gestion, `${quoi}, session`);
      await sansEcriture(() => creer({ raisonSociale, actif: false }, cles.lecture, '/api/v1'), 403, REFUS.scopeEcriture, 'clé clients:read');
      assert.equal(await prisma.client.count({ where: { raisonSociale } }), 0);
    });

    // Écarte : un refus de toute création qui porte `actif` (actif: true doit rester admis) ; une entrée écrite à la
    // création d'une fiche active.
    test('création avec actif: true ou sans actif, en session et par clé : 201, fiche active, seule la table des clients écrite, aucune entrée au journal', async () => {
      for (const [quoi, corps, auth, porte] of [
        ['session SA, actif vrai', { actif: true }, secours.auth, '/api'], ['session AT, sans actif', {}, comptes.AT.auth, '/api'],
        ['clé, actif vrai', { actif: true }, cles.ecriture, '/api/v1'], ['clé, sans actif', {}, cles.ecriture, '/api/v1'],
      ]) {
        const raisonSociale = `TEST Journal client créé ${quoi} ${suffixe()}`;
        const avant = await empreinte();
        const res = await creer({ raisonSociale, ...corps }, auth, porte);
        assert.equal(res.status, 201, `${quoi} : ${JSON.stringify(res.body)}`);
        assert.deepEqual(tablesChangees(avant, await empreinte()), ['Client'], `${quoi} : seule la fiche est écrite`);
        assert.deepEqual([res.body.raisonSociale, res.body.actif, (await fiche(res.body.id)).actif], [raisonSociale, true, true], quoi);
        assert.equal((await journal(res.body.id)).length, 0, `${quoi} : aucune entrée`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Lecture : GET /api/clients/:id/journal-saisies (cadrage, « Lecture »).
    // ------------------------------------------------------------------------------------------------------------------

    // Trois entrées sur la fiche X (désactivation par AD, réactivation par AT, désactivation par DIR), une entrée sur la
    // fiche Y. Écarte : l'ordre chronologique (la plus ancienne d'abord) ou l'ordre d'insertion ; les entrées d'une autre
    // fiche (filtre absent ou sur la cible seule) ; un champ omis ou transformé à la lecture ; une réponse autre qu'un
    // tableau pour une fiche sans entrée.
    test('lecture du journal par chaque compte qui gère les clients (SA, AD, AD-COM, DIR, AT) : les seules entrées de la fiche, la plus récente d’abord, chaque champ relu ; tableau vide pour une fiche sans entrée, même désactivée en base', async () => {
      const x = await creerClient();
      const y = await creerClient();
      const sansEntree = await creerClient();
      const desactiveeEnBase = await creerClient({ actif: false });
      const premiere = (await ecrit(() => desactiver(x.id, comptes.AD.auth), 'X, désactivation par AD', x.id)).entree;
      const deuxieme = (await ecrit(() => modifier(x.id, { actif: true }, comptes.AT.auth), 'X, réactivation par AT', x.id)).entree;
      const autre = (await ecrit(() => desactiver(y.id, secours.auth), 'Y, désactivation par SA', y.id)).entree;
      const troisieme = (await ecrit(() => modifier(x.id, { actif: false }, comptes.DIR.auth), 'X, désactivation par DIR', x.id)).entree;
      assert.ok(premiere.createdAt < deuxieme.createdAt && deuxieme.createdAt < troisieme.createdAt, 'horodatages distincts et croissants');
      const enJson = (e) => ({ ...e, createdAt: e.createdAt.toISOString() });
      for (const [quoi, auth] of QUI_GERE()) {
        const res = await sansEcriture(() => lireJournal(x.id, auth), 200, undefined, `${quoi}, fiche X`);
        assert.deepEqual(res.body, [troisieme, deuxieme, premiere].map(enJson), `${quoi} : entrées de X, la plus récente d’abord`);
        assert.deepEqual(res.body.map((e) => [e.action, e.auteurNom]), [['DESACTIVATION', comptes.DIR.name], ['REACTIVATION', comptes.AT.name], ['DESACTIVATION', comptes.AD.name]], quoi);
        assert.equal(res.body.some((e) => e.id === autre.id), false, `${quoi} : l’entrée de Y n’est pas lue sur X`);
        assert.deepEqual((await sansEcriture(() => lireJournal(y.id, auth), 200, undefined, `${quoi}, fiche Y`)).body, [enJson(autre)], `${quoi}, fiche Y`);
        assert.deepEqual((await sansEcriture(() => lireJournal(sansEntree.id, auth), 200, undefined, `${quoi}, fiche sans entrée`)).body, [], `${quoi}, fiche sans entrée`);
        assert.deepEqual((await sansEcriture(() => lireJournal(desactiveeEnBase.id, auth), 200, undefined, `${quoi}, fiche désactivée en base`)).body, [], `${quoi}, fiche désactivée en base, sans reprise`);
      }
    });

    // Cadrage : « 404 « Client introuvable. » pour une fiche inconnue » ; choix par défaut, le plus restrictif : « le
    // technicien, le conducteur et le comptable, qui consultent l'annuaire, ne le lisent pas » (ni les autres types sans la
    // gestion des clients) ; « pas de porte /api/v1 ». Écarte : une lecture ouverte à `clients:read` (comme l'annuaire) ;
    // le 404 rendu avant la garde (il dirait à un compte refusé qu'une fiche existe) ; une lecture par clé.
    test('lecture refusée : 403 au message exact pour chaque type sans la gestion des clients (fiche connue ou inconnue), 404 « Client introuvable. » pour une fiche inconnue, 401 sans session ; une clé est refusée (401 sur /api, aucune route /api/v1) ; aucune lecture n’écrit', async () => {
      const client = await creerClient();
      await ecrit(() => desactiver(client.id, comptes.AD.auth), 'désactivation', client.id);
      for (const [quoi, auth] of QUI_NE_GERE_PAS()) {
        await sansEcriture(() => lireJournal(client.id, auth), 403, REFUS.gestion, `${quoi}, fiche connue`);
        await sansEcriture(() => lireJournal(randomUUID(), auth), 403, REFUS.gestion, `${quoi}, fiche inconnue`);
      }
      for (const [quoi, auth] of QUI_GERE()) await sansEcriture(() => lireJournal(randomUUID(), auth), 404, REFUS.lectureIntrouvable, `${quoi}, fiche inconnue`);
      await sansEcriture(() => lireJournal(client.id, undefined), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => lireJournal(client.id, entete('jeton-invalide')), 401, REFUS.session, 'jeton invalide');
      for (const [quoi, cle] of [['clé clients:read', cles.lecture], ['clé clients:write', cles.ecriture], ['clé clients:read et clients:write', cles.lectureEcriture]]) {
        await sansEcriture(() => lireJournal(client.id, cle), 401, REFUS.session, `${quoi}, porte de session`);
        const res = await sansEcriture(() => lireJournal(client.id, cle, '/api/v1'), 404, undefined, `${quoi}, porte /api/v1`);
        assert.equal(Array.isArray(res.body), false, `${quoi} : aucune entrée rendue par /api/v1`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Auteur figé et compte auteur (cadrage : « auteur : le compte en session, nom figé » ; décision du 22-10-2026).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : un nom relu sur le compte au moment de la lecture ; une entrée masquée quand son auteur est désactivé.
    test('auteur figé à l’acte : renommé puis désactivé, le compte reste l’auteur de l’entrée sous le nom de l’acte', async () => {
      const assistante = await creerCompte('ASSISTANTE_TECHNIQUE', 'AT-FIGE');
      const client = await creerClient();
      const { entree } = await ecrit(() => desactiver(client.id, assistante.auth), 'désactivation par l’assistante', client.id);
      const nomDeLActe = assistante.name;
      await prisma.user.update({ where: { id: assistante.id }, data: { name: `TEST AT renommée ${suffixe()}` } });
      const desactivation = await appeler('patch', `/api/users/${assistante.id}/actif`, { actif: false }, secours.auth);
      assert.equal(desactivation.status, 200, JSON.stringify(desactivation.body));
      const lu = (await sansEcriture(() => lireJournal(client.id, comptes.AD.auth), 200, undefined, 'lecture par AD')).body;
      assert.deepEqual(lu.map((e) => [e.id, e.action, e.auteurId, e.auteurNom]), [[entree.id, 'DESACTIVATION', assistante.id, nomDeLActe]]);
    });

    // Conséquence des règles existantes (clé auteurId en RESTRICT, refus lisible de domaines/utilisateurs/comptes.ts, comme
    // pour les autres entrées du journal des saisies) : un compte qui a désactivé ou réactivé une fiche ne se supprime plus,
    // il se désactive. Témoin : une assistante technique qui n'a rien écrit se supprime. Écarte : une désactivation ou une
    // réactivation sans entrée à son nom.
    test('un compte qui a désactivé ou réactivé une fiche devient auteur de données tracées : sa suppression répond 409, sans rien écrire ; témoin : un compte qui n’a rien écrit se supprime', async () => {
      const auteurDesactivation = await creerCompte('ASSISTANTE_TECHNIQUE', 'AT-AUTEUR-D');
      const auteurReactivation = await creerCompte('ADMIN', 'AD-AUTEUR-R');
      const temoin = await creerCompte('ASSISTANTE_TECHNIQUE', 'AT-TEMOIN');
      const client = await creerClient();
      await ecrit(() => desactiver(client.id, auteurDesactivation.auth), 'désactivation', client.id);
      await ecrit(() => modifier(client.id, { actif: true }, auteurReactivation.auth), 'réactivation', client.id);
      // Le témoin a seulement modifié la fiche sans changer `actif` : aucune trace.
      await sansJournal(() => modifier(client.id, { nomCommercial: 'TEST Nom par le témoin' }, temoin.auth), 'modification par le témoin', client.id);
      for (const [quoi, compte] of [['auteur de la désactivation', auteurDesactivation], ['auteur de la réactivation', auteurReactivation]]) {
        await sansEcriture(() => appeler('delete', `/api/users/${compte.id}`, undefined, secours.auth), 409, REFUS.auteurTrace, `suppression de l’${quoi}`);
      }
      const suppression = await appeler('delete', `/api/users/${temoin.id}`, undefined, secours.auth);
      assert.equal(suppression.status, 200, JSON.stringify(suppression.body));
      assert.equal(await prisma.user.findUnique({ where: { id: temoin.id } }), null, 'témoin supprimé');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Transaction et verrou de la fiche (cadrage : « sous le verrou de la fiche (FOR UPDATE), dans une transaction
    // vérifiée » ; « actif relu sous le verrou existant » ; « sans la trace, le changement n'a pas lieu », #181).
    // ------------------------------------------------------------------------------------------------------------------

    // L'écriture de l'entrée refusée par la base (déclencheur de test, sur ces seules fiches) : la désactivation et la
    // réactivation échouent (500) sans rien écrire. Dans l'autre sens, la mise à jour de la fiche refusée : l'entrée part
    // avec elle. Écarte : une entrée écrite hors de la transaction (avant ou après elle), ou une fiche validée avant l'entrée.
    test('sans la trace, la désactivation et la réactivation n’ont pas lieu ; sans la mise à jour de la fiche, la trace non plus (même transaction)', async () => {
      const active = await creerClient();
      const desactivee = await creerClient({ actif: false });
      const ids = [active.id, desactivee.id].map((id) => `'${id}'`).join(', ');
      const essayer = async (quoi) => {
        await sansEcriture(() => desactiver(active.id, comptes.AD.auth), 500, undefined, `${quoi}, DELETE`);
        await sansEcriture(() => modifier(active.id, { actif: false, nomCommercial: 'TEST Nom perdu' }, comptes.AT.auth), 500, undefined, `${quoi}, PUT désactivation`);
        await sansEcriture(() => modifier(desactivee.id, { actif: true }, comptes.DIR.auth), 500, undefined, `${quoi}, PUT réactivation`);
        assert.deepEqual([(await fiche(active.id)).actif, (await fiche(active.id)).nomCommercial, (await fiche(desactivee.id)).actif], [true, null, false], quoi);
      };
      const poser = async (table, evenement, fonction, colonne, message) => {
        await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "${fonction}"()
          RETURNS TRIGGER AS $$ BEGIN
            IF NEW."${colonne}" IN (${ids}) THEN RAISE EXCEPTION '${message}'; END IF;
            RETURN NEW;
          END; $$ LANGUAGE plpgsql;`);
        await prisma.$executeRawUnsafe(`CREATE TRIGGER "${fonction}" BEFORE ${evenement} ON "${table}" FOR EACH ROW EXECUTE FUNCTION "${fonction}"()`);
      };
      const retirer = async (table, fonction) => {
        await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${fonction}" ON "${table}"`);
        await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${fonction}"()`);
      };
      await poser('JournalSaisieChantier', 'INSERT', 'test_refuser_journal_clients', 'clientId', 'entrée refusée pour le test du journal des clients');
      try {
        await essayer('entrée du journal refusée par la base');
      } finally {
        await retirer('JournalSaisieChantier', 'test_refuser_journal_clients');
      }
      await poser('Client', 'UPDATE', 'test_refuser_fiche_journal_clients', 'id', 'fiche refusée pour le test du journal des clients');
      try {
        await essayer('mise à jour de la fiche refusée par la base');
      } finally {
        await retirer('Client', 'test_refuser_fiche_journal_clients');
      }
      // Témoins : sans déclencheur, les mêmes appels passent et s'écrivent au journal.
      await ecrit(() => desactiver(active.id, comptes.AD.auth), 'témoin, DELETE', active.id);
      await ecrit(() => modifier(desactivee.id, { actif: true }, comptes.DIR.auth), 'témoin, PUT réactivation', desactivee.id);
    });

    // T1 de l'audit des droits de #780 : l'entrée et le changement d'`actif` ne se valident qu'ensemble. Un déclencheur de
    // contrainte différé (DEFERRABLE INITIALLY DEFERRED) sur la fiche refuse la transaction au moment où transactionVerifiee
    // joue SET CONSTRAINTS ALL IMMEDIATE, donc après l'écriture de l'entrée. Écarte : une entrée écrite par une autre
    // connexion que celle de la transaction (validée seule, elle resterait sans le changement), que le test précédent ne
    // voit pas, l'entrée y étant écrite après la mise à jour de la fiche.
    test('l’entrée ne survit pas à une transaction refusée à sa validation (déclencheur différé sur la fiche, joué après l’écriture de l’entrée) : 500, rien d’écrit', async () => {
      const active = await creerClient();
      const desactivee = await creerClient({ actif: false });
      const ids = [active.id, desactivee.id].map((id) => `'${id}'`).join(', ');
      await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "test_refuser_validation_journal_clients"()
        RETURNS TRIGGER AS $$ BEGIN
          IF NEW."id" IN (${ids}) THEN RAISE EXCEPTION 'validation refusée pour le test du journal des clients'; END IF;
          RETURN NULL;
        END; $$ LANGUAGE plpgsql;`);
      await prisma.$executeRawUnsafe(`CREATE CONSTRAINT TRIGGER "test_refuser_validation_journal_clients" AFTER UPDATE ON "Client"
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "test_refuser_validation_journal_clients"()`);
      try {
        await sansEcriture(() => desactiver(active.id, comptes.AD.auth), 500, undefined, 'DELETE refusé à la validation');
        await sansEcriture(() => modifier(active.id, { actif: false }, comptes.AT.auth), 500, undefined, 'PUT désactivation refusé à la validation');
        await sansEcriture(() => modifier(desactivee.id, { actif: true }, comptes.DIR.auth), 500, undefined, 'PUT réactivation refusé à la validation');
      } finally {
        await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS "test_refuser_validation_journal_clients" ON "Client"');
        await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS "test_refuser_validation_journal_clients"()');
      }
      assert.deepEqual([(await fiche(active.id)).actif, (await fiche(desactivee.id)).actif], [true, false]);
      assert.equal(await prisma.journalSaisieChantier.count({ where: { clientId: { in: [active.id, desactivee.id] } } }), 0);
      // Témoins : sans le déclencheur, les mêmes appels passent et s'écrivent au journal.
      await ecrit(() => desactiver(active.id, comptes.AD.auth), 'témoin, DELETE', active.id);
      await ecrit(() => modifier(desactivee.id, { actif: true }, comptes.DIR.auth), 'témoin, PUT réactivation', desactivee.id);
    });

    // La requête attend la fiche pendant qu'une transaction la change. Écarte : `actif` lu hors du verrou, ou avant lui
    // (désactivée pendant l'attente, la fiche recevrait une seconde entrée DESACTIVATION, avant { actif: true } faux ;
    // réactivée pendant l'attente, la désactivation serait prise pour inutile et ne laisserait aucune trace).
    test('verrou de la fiche : DELETE et PUT attendent la fiche ; un changement d’activation fait pendant l’attente est relu sous le verrou (rien d’écrit s’il rend la demande inutile, une entrée exacte sinon)', async () => {
      // DELETE, fiche désactivée pendant l'attente : demande devenue inutile, rien n'est écrit.
      const a = await creerClient();
      const courseA = await sousVerrou(a.id, () => desactiver(a.id, comptes.AD.auth), (tx) => tx.client.update({ where: { id: a.id }, data: { actif: false } }));
      assert.equal(courseA.res.status, 200, JSON.stringify(courseA.res.body));
      assert.equal(courseA.res.body.actif, false);
      assert.deepEqual(tablesChangees(courseA.attendu, await empreinte()), [], 'DELETE devenu inutile : rien n’est écrit');
      assert.equal((await journal(a.id)).length, 0);

      // DELETE, fiche réactivée pendant l'attente : la désactivation a lieu, et l'entrée part de { actif: true }.
      const b = await creerClient({ actif: false });
      const courseB = await sousVerrou(b.id, () => desactiver(b.id, comptes.AT.auth), (tx) => tx.client.update({ where: { id: b.id }, data: { actif: true } }));
      assert.equal(courseB.res.status, 200, JSON.stringify(courseB.res.body));
      assert.deepEqual(tablesChangees(courseB.attendu, await empreinte()), ['Client', 'JournalSaisieChantier'], 'DELETE : la fiche et le journal');
      assert.equal((await fiche(b.id)).actif, false);
      assert.deepEqual((await journal(b.id)).map(contenu), [attendue(b.id, comptes.AT, 'DESACTIVATION')]);

      // PUT { actif: false }, fiche désactivée pendant l'attente : aucune entrée (la fiche peut être réécrite, `updatedAt`).
      const c = await creerClient();
      const courseC = await sousVerrou(c.id, () => modifier(c.id, { actif: false }, comptes.DIR.auth), (tx) => tx.client.update({ where: { id: c.id }, data: { actif: false } }));
      assert.equal(courseC.res.status, 200, JSON.stringify(courseC.res.body));
      assert.ok(tablesChangees(courseC.attendu, await empreinte()).every((t) => t === 'Client'), 'PUT devenu inutile : aucune entrée');
      assert.equal((await journal(c.id)).length, 0);

      // PUT { actif: true }, fiche réactivée pendant l'attente : aucune entrée.
      const d = await creerClient({ actif: false });
      const courseD = await sousVerrou(d.id, () => modifier(d.id, { actif: true }, comptes.AD.auth), (tx) => tx.client.update({ where: { id: d.id }, data: { actif: true } }));
      assert.equal(courseD.res.status, 200, JSON.stringify(courseD.res.body));
      assert.ok(tablesChangees(courseD.attendu, await empreinte()).every((t) => t === 'Client'), 'PUT devenu inutile : aucune entrée');
      assert.equal((await journal(d.id)).length, 0);

      // PUT { actif: true }, fiche désactivée pendant l'attente (elle était active à l'envoi) : la réactivation a lieu.
      const e = await creerClient();
      const courseE = await sousVerrou(e.id, () => modifier(e.id, { actif: true }, comptes['AD-COM'].auth), (tx) => tx.client.update({ where: { id: e.id }, data: { actif: false } }));
      assert.equal(courseE.res.status, 200, JSON.stringify(courseE.res.body));
      assert.deepEqual(tablesChangees(courseE.attendu, await empreinte()), ['Client', 'JournalSaisieChantier'], 'PUT : la fiche et le journal');
      assert.deepEqual((await journal(e.id)).map(contenu), [attendue(e.id, comptes['AD-COM'], 'REACTIVATION')]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Contraintes de la base (migration 20261205120000_journal_clients) et déclencheurs du journal.
    // ------------------------------------------------------------------------------------------------------------------

    // Insertion directe en base, hors de l'application. Chaque cas ne viole qu'une contrainte, nommée par le refus.
    // Écarte : une contrainte absente ou trop large (une entrée de client qui porterait une autre action, une autre cible,
    // l'identifiant d'une autre fiche, ou un second parent) ; une entrée de client au nom du compte système, ou sans auteur.
    test('la base refuse une entrée de client mal formée (autre cible avec clientId, cible CLIENT sans clientId, action hors de la liste, cibleId différent, second parent, sans auteur ou au nom du compte système) ; témoin admis, horodaté par la base', async () => {
      const client = await creerClient();
      const autre = await creerClient();
      const chantier = await prisma.chantier.create({ data: { nom: `TEST Chantier journal clients ${suffixe()}`, client: client.raisonSociale, dateDebut: new Date('2026-09-01T00:00:00.000Z'), budgetGlobalVendu: '1000.00' } });
      const inserer = (l) => prisma.$executeRaw`INSERT INTO "JournalSaisieChantier" ("id", "chantierId", "interventionId", "clientId", "cible", "cibleId", "action", "auteurId", "auteurNom", "createdAt")
        VALUES (${l.id ?? randomUUID()}, ${l.chantierId ?? null}, ${l.interventionId ?? null}, ${l.clientId ?? null}, ${l.cible}, ${l.cibleId}, ${l.action}, ${l.auteurId === undefined ? secours.id : l.auteurId}, ${'TEST insertion directe'}, ${l.createdAt ?? new Date()})`;
      const valide = { clientId: client.id, cible: 'CLIENT', cibleId: client.id, action: 'DESACTIVATION' };
      const cas = [
        ['cible CHANTIER avec clientId', { ...valide, cible: 'CHANTIER' }, 'JournalSaisieChantier_client_check'],
        ['cible CLIENT sans clientId (parent chantier)', { chantierId: chantier.id, cible: 'CLIENT', cibleId: chantier.id, action: 'DESACTIVATION' }, 'JournalSaisieChantier_client_check'],
        ['action MODIFICATION', { ...valide, action: 'MODIFICATION' }, 'JournalSaisieChantier_client_check'],
        ['action CREATION', { ...valide, action: 'CREATION' }, 'JournalSaisieChantier_client_check'],
        ['action SUSPENSION', { ...valide, action: 'SUSPENSION' }, 'JournalSaisieChantier_client_check'],
        ['cibleId d’une autre fiche', { ...valide, cibleId: autre.id }, 'JournalSaisieChantier_client_check'],
        ['deux parents, client et chantier', { ...valide, chantierId: chantier.id }, 'JournalSaisieChantier_parent_unique_check'],
        ['deux parents, client et intervention', { ...valide, interventionId: randomUUID() }, 'JournalSaisieChantier_parent_unique_check'],
        ['sans auteur', { ...valide, auteurId: null }, 'JournalSaisieChantier_auteur_check'],
        ['au nom du compte système', { ...valide, auteurId: COMPTE_SYSTEME_ID }, 'JournalSaisieChantier_auteur_check'],
      ];
      for (const [quoi, ligne, contrainte] of cas) {
        const avant = await empreinte();
        await assert.rejects(inserer(ligne), (erreur) => {
          assert.ok(erreur.message.includes(contrainte), `${quoi} : refus par ${contrainte} attendu, reçu ${erreur.message}`);
          return true;
        }, quoi);
        assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien d’écrit`);
      }
      // Témoins : désactivation et réactivation bien formées ; l'horodatage choisi (antidaté) est remplacé par la base.
      for (const action of ['DESACTIVATION', 'REACTIVATION']) {
        const id = randomUUID();
        const debut = await instantBase();
        assert.equal(await inserer({ ...valide, id, action, createdAt: new Date('2020-01-01T00:00:00.000Z') }), 1, `témoin ${action}`);
        const fin = await instantBase();
        const ecrite = await prisma.journalSaisieChantier.findUniqueOrThrow({ where: { id } });
        assert.ok(ecrite.createdAt.getTime() >= debut && ecrite.createdAt.getTime() <= fin + MARGE_MS, `témoin ${action} : horodaté par la base, et non au 01-01-2020`);
      }
    });

    // T2 de l'audit des droits de #780 ; cadrage : « `clientId` sans clé étrangère, comme les autres parents (aucune
    // cascade) ». Écarte : une clé étrangère vers la fiche, a fortiori en cascade, qui lierait la trace au sort de la fiche.
    test('le parent clientId n’a ni clé étrangère ni cascade : la seule clé étrangère du journal est celle de son auteur, en RESTRICT', async () => {
      const etrangeres = await prisma.$queryRaw`SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid = '"JournalSaisieChantier"'::regclass AND contype = 'f' ORDER BY conname`;
      assert.deepEqual(etrangeres.map((c) => c.conname), ['JournalSaisieChantier_auteurId_fkey']);
      assert.match(etrangeres[0].def, /^FOREIGN KEY \("auteurId"\) REFERENCES "User"\(id\) .*ON DELETE RESTRICT/);
      const versLaFiche = await prisma.$queryRaw`SELECT conname FROM pg_constraint WHERE confrelid = '"Client"'::regclass AND conrelid = '"JournalSaisieChantier"'::regclass`;
      assert.deepEqual(versLaFiche, []);
    });

    // Cadrage : journal « ajout seul par déclencheur ». Écarte : une entrée de client modifiable ou supprimable (déclencheur
    // limité aux autres parents, ou contourné). Depuis le lot B des durées de conservation, la suppression n'est refusée qu'avant
    // l'échéance : l'entrée du jour n'est pas échue (suppression d'une entrée échue : conservation-journaux.test.mjs).
    test('ajout seul : une entrée de client ne se modifie pas, ne se supprime pas avant sa durée de conservation, et la table ne se vide pas', async () => {
      const client = await creerClient();
      const { entree } = await ecrit(() => desactiver(client.id, comptes.AD.auth), 'désactivation', client.id);
      for (const [quoi, requete, message] of [
        ['modification de l’auteur', prisma.$executeRaw`UPDATE "JournalSaisieChantier" SET "auteurNom" = 'TEST falsifié' WHERE "id" = ${entree.id}`, REFUS.modificationJournal],
        ['modification de l’action', prisma.$executeRaw`UPDATE "JournalSaisieChantier" SET "action" = 'REACTIVATION' WHERE "id" = ${entree.id}`, REFUS.modificationJournal],
        ['suppression', prisma.$executeRaw`DELETE FROM "JournalSaisieChantier" WHERE "id" = ${entree.id}`, REFUS.suppressionJournal],
        ['suppression par fiche', prisma.$executeRaw`DELETE FROM "JournalSaisieChantier" WHERE "clientId" = ${client.id}`, REFUS.suppressionJournal],
      ]) {
        const avant = await empreinte();
        await assert.rejects(requete, (erreur) => {
          assert.ok(erreur.message.includes(message), `${quoi} : ${erreur.message}`);
          return true;
        }, quoi);
        assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien d’écrit`);
      }
      await assert.rejects(prisma.$executeRawUnsafe('TRUNCATE "JournalSaisieChantier"'), 'vidage refusé');
      assert.deepEqual((await journal(client.id)).map(contenu), [attendue(client.id, comptes.AD, 'DESACTIVATION')], 'entrée intacte');
    });
  });
}
