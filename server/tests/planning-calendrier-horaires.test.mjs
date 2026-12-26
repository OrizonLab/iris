// Lot J-1 : horaires et calendrier de la société au planning (cadrage : issue #1065 et son commentaire de réponses).
//
// Décisions appliquées (réponses de Nelson du 26-12-2026 aux cartes du cadrage, options citées mot pour mot dans le
// commentaire de #1065) :
//  - Q-J-4 « Faut-il distinguer les heures de nuit, de week-end et fériées ? » : « Non » (conséquence affichée : « Les horaires
//    servent au planning : heures proposées, jours non ouvrés et fériés grisés. ») ;
//  - Q-986-1 « Confirmez-vous les jours ouvrés livrés : lundi au vendredi, hors fériés légaux ? » : « Oui, tel quel » (« Lundi
//    au vendredi, hors les onze jours fériés légaux, réglable dans Iris. Le planning les grisera. »).
// Cadrage transmis par Claude Code (26-12-2026) :
//  - `Parametres` gagne `horaireMatinDebut`, `horaireMatinFin`, `horaireApresMidiDebut`, `horaireApresMidiFin` (texte HH:MM, vides à
//    l'installation), contrainte `Parametres_horaires_check` (format, plage entière ou vide, début avant fin, fin du matin au plus
//    tard au début de l'après-midi), migration 20261226160000_horaires_societe ;
//  - `PUT /api/parametres` (administration seule) accepte `horaires: { matin: { debut, fin } | null, apresMidi: { debut, fin } | null }`,
//    refus 400 REFUS_HORAIRES_FORME, REFUS_HORAIRES_PLAGE ou REFUS_HORAIRES_ORDRE, journal existant des paramètres ; objet absent :
//    horaires inchangés ; `GET /api/parametres` rend les quatre champs ;
//  - `GET /api/planning/calendrier?start&end` (gardes de `GET /api/planning/events` : session, planning actif, refus du commercial
//    et des rôles assimilés) rend `{ horaires: { matin, apresMidi }, jours: [{ jour, ouvre, ferie }] }` ; 400 si la plage est
//    invalide ou dépasse 62 jours. Les droits sont des choix par défaut, à confirmer (règle 5 ; docs/MODELE-DROITS-COMPTES.md).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, chaque refus sans
// aucune écriture (empreinte de toute la base) : la migration et la contrainte en base (écritures SQL directes) ; le réglage des
// horaires (comptes admis, journal des seuls champs changés, vidage, objet absent, refus aux messages exacts, comptes refusés,
// clé d'intégration) ; la lecture du calendrier (comptes admis et refusés, module coupé, plage et ses bornes, jours ouvrés et
// jours fériés, retenus ou non, calculés chaque année, horaires rendus) ; des horaires qui ne refusent aucune affectation.
// Aucun montant : les horaires ne touchent ni heure saisie ni coût (Q-J-4, « Non »).
//
// Fichier propre au lot, avec sa base jetable, comme parametres-echeance-paiement.test.mjs, dont il reprend les aides :
// `node --test` exécute les fichiers en parallèle, et api.test.mjs purge les données « TEST » de TEST_DATABASE_URL, qui ne sert
// ici que de connexion administrative. Une base neuve est créée par copie du modèle migré (aides/base-modele.mjs), servie à
// l'application montée en mémoire, puis supprimée. Sans TEST_DATABASE_URL, le fichier s'annonce ignoré : un SKIP n'est pas une
// réussite.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Lot J-1 : horaires et calendrier de la société au planning (GET /api/planning/calendrier, horaires de PUT /api/parametres)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts : textes du code du lot (src/commun/horaires.ts, src/domaines/planning/routes.ts) et des gardes existantes.
const REFUS = {
  forme: 'Les horaires se saisissent au format HH:MM, de 00:00 à 23:59, ou restent vides.',
  plage: 'Une plage se saisit avec son heure de début et son heure de fin, la fin après le début, ou reste vide.',
  ordre: 'Le matin finit au plus tard quand l’après-midi commence.',
  plageDates: 'Plage de dates invalide (start et end requis, au format JJ-MM-AAAA ou AAAA-MM-JJ, la fin après le début).',
  trop: 'Le calendrier se lit sur 62 jours au plus.',
  administration: 'Accès réservé aux administrateurs',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  planningCoupe: 'Le module Planning est désactivé par l\'administration.',
  commercial: 'Accès non autorisé pour un compte commercial.',
  directeurCommercial: 'Accès non autorisé pour un compte directeur commercial.',
  assistanteCommerciale: 'Accès non autorisé pour un compte assistante commerciale.',
  comptable: 'Accès non autorisé pour un compte comptable.',
};
const COLONNES = ['horaireApresMidiDebut', 'horaireApresMidiFin', 'horaireMatinDebut', 'horaireMatinFin'];
const VIDES = { horaireMatinDebut: null, horaireMatinFin: null, horaireApresMidiDebut: null, horaireApresMidiFin: null };
const SANS_HORAIRES = { matin: null, apresMidi: null };
// Calendrier de l'installation (K-2c ; Q-986-1, « Oui, tel quel ») : du lundi au vendredi, les onze jours fériés légaux.
const OUVRES_INSTALLATION = [1, 2, 3, 4, 5];
const FERIES_LEGAUX = ['JOUR_DE_L_AN', 'LUNDI_DE_PAQUES', 'FETE_DU_TRAVAIL', 'VICTOIRE_1945', 'ASCENSION', 'LUNDI_DE_PENTECOTE', 'FETE_NATIONALE', 'ASSOMPTION', 'TOUSSAINT', 'ARMISTICE', 'NOEL'];
const trie = (liste) => [...liste].sort();
const choisir = (objet, cles) => Object.fromEntries(cles.map((cle) => [cle, objet[cle]]));

// Jours civils AAAA-MM-JJ de `debut` à `fin` inclus, comptés en UTC (calcul du test, indépendant du code).
const joursEntre = (debut, fin) => {
  const jours = [];
  for (let t = Date.parse(`${debut}T00:00:00Z`); t <= Date.parse(`${fin}T00:00:00Z`); t += 86_400_000) jours.push(new Date(t).toISOString().slice(0, 10));
  return jours;
};
const jourIso = (jour) => new Date(`${jour}T00:00:00Z`).getUTCDay() || 7; // 1 = lundi … 7 = dimanche
// Calendrier attendu : chaque jour ouvré selon les jours de la semaine retenus, sauf les jours fériés nommés (écrits en clair par
// chaque test, dates vérifiées à part : Pâques 2027 le 28-03, 2008 le 23-03).
const attendus = (debut, fin, joursOuvres, feries = {}) => joursEntre(debut, fin).map((jour) => ({
  jour, ouvre: joursOuvres.includes(jourIso(jour)) && !feries[jour], ferie: feries[jour] ?? null,
}));

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_j1_calendrier_${randomBytes(6).toString('hex')}`;
    const maintenancePg = new URL(source);
    maintenancePg.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenancePg.toString() });
    let baseCreee = false;
    let sql = null;

    let request; let app; let prisma; let appPrisma; let jwt;
    let session = '';
    let secours = { id: '', name: '' };
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    const admin = () => entete(session);
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}`;
    const comptes = {};
    let cleIntegration = '';

    const creerCompte = async (role, cle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `j1.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST ${cle} ${s}`, role, ...extra } });
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    // Administration (requireAdmin : super administrateur, administrateur, administrateur aussi commercial, directeur).
    const ADMINISTRATION = () => [['SA', admin(), secours], ['AD', comptes.AD.auth, comptes.AD], ['AD-COM', comptes['AD-COM'].auth, comptes['AD-COM']], ['DIR', comptes.DIR.auth, comptes.DIR]];
    // Lecteurs du planning hors administration (gardes de GET /api/planning/events : tout compte hors commercial et assimilés).
    const AUTRES_LECTEURS = () => ['RESP', 'CT', 'TECH', 'TECH-SANS-FICHE', 'AT'].map((cle) => [cle, comptes[cle].auth]);
    // Types sans planning (blockCommercialEtAssimiles) et leur message.
    const SANS_PLANNING = () => [
      ['COM', comptes.COM.auth, REFUS.commercial], ['DC', comptes.DC.auth, REFUS.directeurCommercial], ['AC', comptes.AC.auth, REFUS.assistanteCommerciale],
      ['CPT', comptes.CPT.auth, REFUS.comptable], ['CPT-FINANCE', comptes['CPT-FINANCE'].auth, REFUS.comptable],
    ];
    // Hors administration : refusés au réglage (403 de requireAdmin), assistante technique et technicien compris.
    const NON_ADMINISTRATION = () => ['RESP', 'CT', 'TECH', 'AT', 'COM', 'DC', 'AC', 'CPT', 'CPT-FINANCE'].map((cle) => [cle, comptes[cle].auth]);

    // --- Appels ---
    const appeler = (methode, chemin, corps, auth = admin()) => {
      const requete = request(app)[methode](`/api${chemin}`);
      if (auth) requete.set(auth);
      return methode === 'get' ? requete : requete.send(corps ?? {});
    };
    const ok = async (reponse, statut = 200) => {
      const res = await reponse;
      assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${JSON.stringify(res.body)}`);
      return res.body;
    };
    const regler = (corps, auth = admin()) => appeler('put', '/parametres', corps, auth);
    const plage = (debut, fin) => ({ debut, fin });
    const reglerHoraires = (matin, apresMidi, auth = admin()) => regler({ horaires: { matin, apresMidi } }, auth);
    const calendrier = (requete, auth = admin()) => appeler('get', `/planning/calendrier${requete === null ? '' : `?${requete}`}`, undefined, auth);
    const lireCalendrier = async (debut, fin, auth = admin()) => ok(calendrier(`start=${debut}&end=${fin}`, auth));
    const horairesEnBase = async () => (await sql.query(`SELECT "horaireMatinDebut", "horaireMatinFin", "horaireApresMidiDebut", "horaireApresMidiFin" FROM "Parametres" WHERE "id" = 'singleton'`)).rows[0];
    const derniereEntree = async () => (await prisma.journalAdministration.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 }))[0];
    const nombreEntrees = () => prisma.journalAdministration.count();
    const resumeEntree = (e) => ({ domaine: e.domaine, type: e.type, action: e.action, avant: e.avant, apres: e.apres, auteurId: e.auteurId });
    // Clé d'intégration portant tous les scopes, créée une fois (refus 401 : les routes du lot sont de session seulement).
    const cleTousScopes = async () => {
      if (cleIntegration) return cleIntegration;
      const { scopes } = await ok(appeler('get', '/admin/api-scopes'));
      const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST Clé J1 ${suffixe()}`, scopes }), 201);
      assert.match(cle.apiKey, /^iris_/);
      cleIntegration = cle.apiKey;
      return cleIntegration;
    };
    // Remet les horaires à vide et le calendrier de l'installation (chaque test part de là).
    const remettre = async () => {
      await ok(regler({ horaires: { matin: null, apresMidi: null }, joursOuvres: OUVRES_INSTALLATION, joursFeries: FERIES_LEGAUX }));
      assert.deepEqual(await horairesEnBase(), VIDES, 'horaires remis à vide');
    };

    // --- État de la base (aides de parametres-echeance-paiement.test.mjs) ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(tables.includes('Parametres') && tables.includes('JournalAdministration') && tables.includes('PlanningEvent') && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await prisma.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]).sort();
    const sansEcriture = async (appel, statut, message, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      if (message !== undefined) assert.equal(res.body.error, message, quoi);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };
    const ecritureAdmise = async (appel, statut, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      return { res, tables: tablesChangees(avant, await empreinte()) };
    };
    // Requête SQL dans une transaction annulée : rend l'erreur (code, contrainte, message) ou null si admise.
    const essai = async (texte) => {
      await sql.query('BEGIN');
      try {
        await sql.query(texte);
        return null;
      } catch (erreur) {
        return { code: erreur.code, contrainte: erreur.constraint ?? null, message: erreur.message };
      } finally {
        await sql.query('ROLLBACK');
      }
    };
    const litteral = (v) => (v === null ? 'NULL' : `'${v}'`);
    const ecrireHoraires = ([md, mf, ad, af]) => essai(`UPDATE "Parametres" SET "horaireMatinDebut" = ${litteral(md)}, "horaireMatinFin" = ${litteral(mf)}, "horaireApresMidiDebut" = ${litteral(ad)}, "horaireApresMidiFin" = ${litteral(af)} WHERE "id" = 'singleton'`);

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
      sql = new pg.Client({ connectionString: cible.toString() });
      await sql.connect();
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      session = connexion.body.token;
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      // Aucun réglage écrit ici : le premier test lit la ligne des réglages telle que l'installation la crée.
      comptes.AD = await creerCompte('ADMIN', 'AD');
      comptes['AD-COM'] = await creerCompte('ADMIN', 'AD-COM', { estCommercial: true });
      comptes['CPT-FINANCE'] = await creerCompte('COMPTABLE', 'CPT-FINANCE', { accesFinance: true });
      comptes['TECH-SANS-FICHE'] = await creerCompte('TECHNICIEN', 'TECH-SANS-FICHE');
      for (const [cle, role] of [['DIR', 'DIRECTEUR'], ['RESP', 'RESPONSABLE'], ['CT', 'CONDUCTEUR_TRAVAUX'], ['TECH', 'TECHNICIEN'], ['AT', 'ASSISTANTE_TECHNIQUE'], ['COM', 'COMMERCIAL'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE']]) {
        comptes[cle] = await creerCompte(role, cle);
      }
      // Technicien relié à sa fiche intervenant (le planning lui montre sa ligne).
      await prisma.intervenant.create({ data: { nom: `TEST Fiche J1 ${suffixe()}`, role: 'Technicien', tauxHoraireCharge: 40, userId: comptes.TECH.id } });
    });

    after(async () => {
      await sql?.end().catch(() => {});
      await prisma?.$disconnect().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      try {
        if (baseCreee) {
          for (let essaiDrop = 1; ; essaiDrop += 1) {
            try { await administrationPg.query(`DROP DATABASE IF EXISTS "${nomBase}" WITH (FORCE)`); break; } catch (erreur) {
              if (essaiDrop >= 5) throw erreur;
              await new Promise((r) => setTimeout(r, 500 * essaiDrop));
            }
          }
        }
      } finally {
        await administrationPg.end().catch(() => {});
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Modèle et installation (règle permanente 1 : vides à l'installation, comportement d'avant le lot).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une migration absente ou annulée ; des horaires inventés à l'installation (08:00 à 12:00, 13:30 à 17:30…), que la
    // règle permanente 1 interdit ; des colonnes obligatoires ou typées en heure (le cadrage dit texte HH:MM) ; une contrainte
    // absente ; un planning qui rendrait des horaires sans réglage.
    test('installation : migration 20261226160000_horaires_societe appliquée, quatre colonnes texte facultatives sans défaut et contrainte Parametres_horaires_check ; horaires vides, lus par GET /api/parametres et par le planning', async () => {
      const { rows } = await sql.query(`SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '20261226160000_horaires_societe'`);
      assert.equal(rows.length, 1, `migration du lot enregistrée : ${JSON.stringify(rows)}`);
      assert.ok(rows[0].finished_at && !rows[0].rolled_back_at, 'migration terminée, sans retour arrière');
      const colonnes = (await sql.query(`SELECT column_name AS c, data_type AS d, is_nullable AS n, column_default AS v FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'Parametres' AND column_name LIKE 'horaire%' ORDER BY column_name`)).rows;
      assert.deepEqual(colonnes.map((c) => [c.c, c.d, c.n, c.v]), COLONNES.map((c) => [c, 'text', 'YES', null]));
      const contraintes = (await sql.query(`SELECT conname FROM pg_constraint WHERE conrelid = '"Parametres"'::regclass AND contype = 'c' AND conname = 'Parametres_horaires_check'`)).rows;
      assert.equal(contraintes.length, 1, 'contrainte Parametres_horaires_check posée');
      assert.equal((await sql.query(`SELECT count(*)::int AS n FROM "Parametres"`)).rows[0].n, 1, 'une seule ligne de réglages');
      assert.deepEqual(await horairesEnBase(), VIDES, 'horaires vides à l’installation');
      const parametres = await ok(appeler('get', '/parametres'));
      assert.deepEqual(choisir(parametres, COLONNES), choisir(VIDES, COLONNES), 'GET /api/parametres rend les quatre champs, vides');
      for (const colonne of COLONNES) assert.ok(Object.hasOwn(parametres, colonne), `GET /api/parametres rend ${colonne}`);
      assert.deepEqual((await lireCalendrier('2027-03-29', '2027-03-29', comptes.TECH.auth)).horaires, SANS_HORAIRES, 'planning : aucun horaire');
    });

    // Écarte : une contrainte qui n'éprouve pas le format (« 8:00 », « 24:00 », « 12:60 », secondes, espaces) ; une plage à moitié
    // remplie ; une fin égale au début ou avant lui ; un matin qui empiète sur l'après-midi ; à l'inverse, une contrainte trop
    // stricte qui refuserait une plage seule, deux plages qui se touchent (12:00 et 12:00) ou les bornes 00:00 et 23:59.
    test('contrainte en base : une écriture SQL directe est refusée pour une heure hors du format HH:MM, une plage incomplète, une fin qui ne suit pas le début ou un matin qui finit après le début de l’après-midi ; une plage seule, deux plages qui se touchent et les bornes 00:00 et 23:59 sont admises', async () => {
      const refusees = [
        ['8:00', '12:00', null, null], ['08:00', '24:00', null, null], ['08:60', '12:00', null, null], ['08:00:00', '12:00', null, null],
        [' 08:00', '12:00', null, null], ['0800', '1200', null, null], ['08h00', '12h00', null, null], [null, null, '13:00', '1800'], [null, null, '13:00', '18:00 '],
        ['08:00', null, null, null], [null, '12:00', null, null], [null, null, '13:00', null], [null, null, null, '18:00'],
        ['12:00', '12:00', null, null], ['12:00', '08:00', null, null], [null, null, '18:00', '13:00'], [null, null, '13:00', '13:00'],
        ['08:00', '12:30', '12:00', '18:00'], ['14:00', '18:00', '08:00', '12:00'],
      ];
      for (const valeurs of refusees) {
        const erreur = await ecrireHoraires(valeurs);
        assert.deepEqual([erreur?.code, erreur?.contrainte], ['23514', 'Parametres_horaires_check'], `${JSON.stringify(valeurs)} : ${erreur?.message}`);
      }
      const admises = [
        ['08:00', '12:00', null, null], [null, null, '13:00', '18:00'], ['08:00', '12:00', '12:00', '18:00'], ['00:00', '23:59', null, null],
        ['00:00', '11:59', '12:00', '23:59'], ['07:30', '12:15', '13:45', '17:20'], [null, null, null, null],
      ];
      for (const valeurs of admises) assert.equal(await ecrireHoraires(valeurs), null, `${JSON.stringify(valeurs)} admis`);
      assert.deepEqual(await horairesEnBase(), VIDES, 'essais annulés : horaires de l’installation intacts');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Réglage des horaires (PUT /api/parametres, champ `horaires`) : administration seule, journal existant des paramètres.
    // ------------------------------------------------------------------------------------------------------------------

    // Valeurs choisies hors des heures d'avant le lot (09:00, 08:00 à 12:00) : un réglage ignoré ou remplacé par elles se voit.
    // Écarte : un réglage réservé au seul super administrateur (le directeur et l'administrateur aussi commercial ont les droits
    // de l'administration) ; des horaires non relus par GET /api/parametres ou par le planning ; un journal muet, ou qui reprend
    // les quatre champs quand deux seulement changent, ou sans auteur ; une écriture d'autres tables (affectations réécrites).
    test('réglage des horaires par l’administration (super administrateur, administrateur, administrateur aussi commercial, directeur) : enregistrés, relus par GET /api/parametres et par le planning, journalisés avec les seuls champs changés et leur auteur, sans autre écriture', async () => {
      await remettre();
      try {
        // Premier réglage : les quatre champs passent de vide à leur valeur.
        const { res, tables } = await ecritureAdmise(() => reglerHoraires(plage('07:30', '12:15'), plage('13:45', '17:20')), 200, 'premier réglage');
        assert.deepEqual(tables, ['JournalAdministration', 'Parametres'], 'seuls les réglages et leur journal sont écrits');
        const attendu = { horaireMatinDebut: '07:30', horaireMatinFin: '12:15', horaireApresMidiDebut: '13:45', horaireApresMidiFin: '17:20' };
        assert.deepEqual(choisir(res.body, COLONNES), choisir(attendu, COLONNES), 'réponse du réglage');
        assert.deepEqual(await horairesEnBase(), attendu, 'horaires en base');
        assert.deepEqual(choisir(await ok(appeler('get', '/parametres')), COLONNES), choisir(attendu, COLONNES), 'GET /api/parametres');
        assert.deepEqual((await lireCalendrier('2027-03-29', '2027-03-29', comptes.TECH.auth)).horaires, { matin: plage('07:30', '12:15'), apresMidi: plage('13:45', '17:20') }, 'planning');
        assert.deepEqual(resumeEntree(await derniereEntree()), { domaine: 'REGLAGES', type: 'PARAMETRES', action: 'MODIFICATION', avant: VIDES, apres: attendu, auteurId: secours.id });

        // Chaque compte de l'administration règle à son tour l'après-midi seul : le journal ne reprend que ses deux champs.
        let precedent = plage('13:45', '17:20');
        for (const [cle, auth, compte] of ADMINISTRATION()) {
          const nouveau = { SA: plage('14:00', '18:00'), AD: plage('13:00', '17:00'), 'AD-COM': plage('12:15', '16:45'), DIR: plage('13:30', '19:00') }[cle];
          const reglage = await ecritureAdmise(() => reglerHoraires(plage('07:30', '12:15'), nouveau, auth), 200, `${cle} : réglage de l’après-midi`);
          assert.deepEqual(reglage.tables, ['JournalAdministration', 'Parametres'], `${cle} : tables écrites`);
          assert.deepEqual(await horairesEnBase(), { horaireMatinDebut: '07:30', horaireMatinFin: '12:15', horaireApresMidiDebut: nouveau.debut, horaireApresMidiFin: nouveau.fin }, `${cle} : horaires en base`);
          assert.deepEqual(resumeEntree(await derniereEntree()), {
            domaine: 'REGLAGES', type: 'PARAMETRES', action: 'MODIFICATION',
            avant: { horaireApresMidiDebut: precedent.debut, horaireApresMidiFin: precedent.fin },
            apres: { horaireApresMidiDebut: nouveau.debut, horaireApresMidiFin: nouveau.fin },
            auteurId: compte.id,
          }, `${cle} : journal des seuls champs changés, à son nom`);
          precedent = nouveau;
        }
      } finally {
        await remettre();
      }
    });

    // Écarte : null ou des heures vides lus comme une erreur ; un corps sans `horaires` qui les effacerait (« objet absent =
    // inchangé ») ; un journal écrit sans changement ; une heure entourée d'espaces écrite telle quelle (la base la refuserait :
    // 500) au lieu d'être relue sans eux.
    test('réglage : une plage se vide par null ou par deux heures vides ; un corps sans `horaires` les garde ; les mêmes horaires renvoyés ne journalisent rien ; une heure entourée d’espaces est enregistrée sans eux', async () => {
      await remettre();
      try {
        await ok(reglerHoraires(plage('07:30', '12:15'), plage('13:45', '17:20')));
        // Objet absent : un autre réglage du même écran (les jours ouvrés) laisse les horaires et ne les journalise pas.
        await ok(regler({ joursOuvres: [1, 2, 3, 4, 5, 6] }));
        assert.deepEqual(await horairesEnBase(), { horaireMatinDebut: '07:30', horaireMatinFin: '12:15', horaireApresMidiDebut: '13:45', horaireApresMidiFin: '17:20' }, 'corps sans horaires : inchangés');
        assert.deepEqual(Object.keys((await derniereEntree()).apres), ['joursOuvres'], 'le journal ne cite que les jours ouvrés');
        // Mêmes horaires renvoyés : 200, aucune entrée de journal.
        const entrees = await nombreEntrees();
        await ok(reglerHoraires(plage('07:30', '12:15'), plage('13:45', '17:20')));
        assert.equal(await nombreEntrees(), entrees, 'aucune entrée de journal sans changement');
        // Matin vidé par null : ses deux champs à vide, l'après-midi gardé ; journal du matin seul.
        await ok(reglerHoraires(null, plage('13:45', '17:20')));
        assert.deepEqual(await horairesEnBase(), { horaireMatinDebut: null, horaireMatinFin: null, horaireApresMidiDebut: '13:45', horaireApresMidiFin: '17:20' }, 'matin vidé par null');
        assert.deepEqual(resumeEntree(await derniereEntree()), {
          domaine: 'REGLAGES', type: 'PARAMETRES', action: 'MODIFICATION',
          avant: { horaireMatinDebut: '07:30', horaireMatinFin: '12:15' }, apres: { horaireMatinDebut: null, horaireMatinFin: null }, auteurId: secours.id,
        });
        assert.deepEqual((await lireCalendrier('2027-03-29', '2027-03-29', comptes.AT.auth)).horaires, { matin: null, apresMidi: plage('13:45', '17:20') }, 'planning : après-midi seul');
        // Après-midi vidé par deux heures vides (ce qu'envoie un champ effacé) ; matin réglé avec des espaces autour.
        await ok(reglerHoraires(plage(' 08:10 ', '11:50 '), plage('', '')));
        assert.deepEqual(await horairesEnBase(), { horaireMatinDebut: '08:10', horaireMatinFin: '11:50', horaireApresMidiDebut: null, horaireApresMidiFin: null }, 'après-midi vidé, matin sans espaces');
        assert.deepEqual((await lireCalendrier('2027-03-29', '2027-03-29', comptes.AT.auth)).horaires, { matin: plage('08:10', '11:50'), apresMidi: null }, 'planning : matin seul');
        // Les deux plages vidées : retour à l'installation.
        await ok(reglerHoraires(null, null));
        assert.deepEqual(await horairesEnBase(), VIDES, 'deux plages vidées');
        assert.deepEqual((await lireCalendrier('2027-03-29', '2027-03-29', comptes.AT.auth)).horaires, SANS_HORAIRES);
      } finally {
        await remettre();
      }
    });

    // Écarte : un refus qui écrirait quand même une partie du corps (les jours ouvrés envoyés avec des horaires refusés) ; un 500
    // de la contrainte au lieu du 400 ; un message générique ; une plage incomplète, une fin au plus tôt au début ou un matin qui
    // empiète sur l'après-midi acceptés ; une heure en nombre (8) ou en tableau acceptée.
    test('réglage refusé 400 au message exact, sans rien écrire : horaires ou plage qui ne sont pas un objet, heure hors du format HH:MM, plage incomplète, fin au plus tôt au début, matin qui finit après le début de l’après-midi ; un autre réglage du même corps n’est pas écrit non plus', async () => {
      await remettre();
      try {
        await ok(reglerHoraires(plage('07:30', '12:15'), plage('13:45', '17:20')));
        const cas = [
          // Forme : l'objet `horaires` ou une plage qui n'en est pas un ; une heure hors du format.
          [{ horaires: 'matin 08:00-12:00' }, REFUS.forme], [{ horaires: 12 }, REFUS.forme], [{ horaires: [] }, REFUS.forme], [{ horaires: true }, REFUS.forme],
          [{ horaires: { matin: '08:00-12:00', apresMidi: null } }, REFUS.forme], [{ horaires: { matin: ['08:00', '12:00'], apresMidi: null } }, REFUS.forme],
          [{ horaires: { matin: 8, apresMidi: null } }, REFUS.forme],
          [{ horaires: { matin: plage('8:00', '12:00'), apresMidi: null } }, REFUS.forme], [{ horaires: { matin: plage('08:00', '24:00'), apresMidi: null } }, REFUS.forme],
          [{ horaires: { matin: plage('08:60', '12:00'), apresMidi: null } }, REFUS.forme], [{ horaires: { matin: plage('08:00:00', '12:00'), apresMidi: null } }, REFUS.forme],
          [{ horaires: { matin: plage('08h00', '12h00'), apresMidi: null } }, REFUS.forme], [{ horaires: { matin: plage(8, 12), apresMidi: null } }, REFUS.forme],
          [{ horaires: { matin: null, apresMidi: plage('13:00', '1800') } }, REFUS.forme],
          // Plage incomplète, ou fin au plus tôt au début.
          [{ horaires: { matin: { debut: '08:00' }, apresMidi: null } }, REFUS.plage], [{ horaires: { matin: plage('08:00', ''), apresMidi: null } }, REFUS.plage],
          [{ horaires: { matin: plage(null, '12:00'), apresMidi: null } }, REFUS.plage], [{ horaires: { matin: null, apresMidi: { fin: '18:00' } } }, REFUS.plage],
          [{ horaires: { matin: plage('12:00', '12:00'), apresMidi: null } }, REFUS.plage], [{ horaires: { matin: plage('12:00', '08:00'), apresMidi: null } }, REFUS.plage],
          [{ horaires: { matin: null, apresMidi: plage('18:00', '13:00') } }, REFUS.plage],
          // Matin qui finit après le début de l'après-midi (d'une minute ; ou tout entier après lui).
          [{ horaires: { matin: plage('08:00', '12:01'), apresMidi: plage('12:00', '18:00') } }, REFUS.ordre],
          [{ horaires: { matin: plage('14:00', '18:00'), apresMidi: plage('08:00', '12:00') } }, REFUS.ordre],
          // Un autre réglage valide dans le même corps n'est pas écrit.
          [{ joursOuvres: [1, 2, 3], horaires: { matin: plage('8:00', '12:00'), apresMidi: null } }, REFUS.forme],
          [{ joursOuvres: [1, 2, 3], horaires: { matin: plage('08:00', '12:30'), apresMidi: plage('12:00', '17:00') } }, REFUS.ordre],
        ];
        for (const [corps, message] of cas) await sansEcriture(() => regler(corps), 400, message, `PUT ${JSON.stringify(corps)}`);
        // Plages qui se touchent (fin du matin = début de l'après-midi) : admises.
        await ok(reglerHoraires(plage('08:00', '12:00'), plage('12:00', '17:00')));
        assert.deepEqual(await horairesEnBase(), { horaireMatinDebut: '08:00', horaireMatinFin: '12:00', horaireApresMidiDebut: '12:00', horaireApresMidiFin: '17:00' }, 'plages qui se touchent admises');
      } finally {
        await remettre();
      }
    });

    // Écarte : un réglage ouvert à l'assistante technique ou au technicien (lecteurs du planning, ils lisent les horaires mais ne
    // les règlent pas : choix par défaut, à confirmer, docs/MODELE-DROITS-COMPTES.md) ; une clé d'intégration admise.
    test('réglage refusé 403 « Accès réservé aux administrateurs » aux autres types de compte, assistante technique et technicien compris ; 401 sans session ou par clé d’intégration', async () => {
      await remettre();
      const corps = { horaires: { matin: plage('07:30', '12:15'), apresMidi: null } };
      for (const [cle, auth] of NON_ADMINISTRATION()) await sansEcriture(() => regler(corps, auth), 403, REFUS.administration, `${cle} : réglage des horaires`);
      await sansEcriture(() => regler(corps, null), 401, REFUS.authentification, 'sans session');
      const cle = await cleTousScopes();
      await sansEcriture(() => regler(corps, entete(cle)), 401, REFUS.session, 'clé d’intégration');
      assert.deepEqual(await horairesEnBase(), VIDES);
    });
    // ------------------------------------------------------------------------------------------------------------------
    // Lecture du calendrier par le planning (GET /api/planning/calendrier) : droits.
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une route réservée à l'administration (le technicien et l'assistante technique, qui lisent le planning, ne verraient
    // ni jours grisés ni heures proposées) ; des réponses qui diffèrent selon le compte ; une lecture qui écrirait (la ligne des
    // réglages créée ou touchée) ; une réponse qui porterait autre chose que les horaires et les jours (aucune donnée de personne
    // ni de client, docs/MODELE-DROITS-COMPTES.md).
    test('calendrier du planning : lu par le super administrateur, l’administration, le directeur, le responsable, le conducteur de travaux, le technicien avec ou sans fiche et l’assistante technique, même réponse pour tous, sans rien écrire, et rien d’autre que les horaires et les jours', async () => {
      await remettre();
      try {
        await ok(reglerHoraires(plage('07:30', '12:15'), plage('13:45', '17:20')));
        const attendu = {
          horaires: { matin: plage('07:30', '12:15'), apresMidi: plage('13:45', '17:20') },
          jours: attendus('2027-03-29', '2027-04-04', OUVRES_INSTALLATION, { '2027-03-29': 'LUNDI_DE_PAQUES' }),
        };
        for (const [cle, auth] of [...ADMINISTRATION().map(([c, a]) => [c, a]), ...AUTRES_LECTEURS()]) {
          const res = await sansEcriture(() => calendrier('start=2027-03-29&end=2027-04-04', auth), 200, undefined, `${cle} : lecture du calendrier`);
          assert.deepEqual(trie(Object.keys(res.body)), ['horaires', 'jours'], `${cle} : deux clés`);
          assert.deepEqual(trie(Object.keys(res.body.horaires)), ['apresMidi', 'matin'], `${cle} : horaires du matin et de l’après-midi`);
          for (const jour of res.body.jours) assert.deepEqual(trie(Object.keys(jour)), ['ferie', 'jour', 'ouvre'], `${cle} : clés d’un jour`);
          assert.deepEqual(res.body, attendu, `${cle} : calendrier de la semaine`);
        }
      } finally {
        await remettre();
      }
    });

    // Écarte : une route ouverte aux types sans planning (commercial, directeur commercial, assistante commerciale, comptable, même
    // avec l'accès financier) ; un 404 ou un message autre que celui des affectations ; une route ouverte sans session, avec un
    // jeton d'un autre secret ou avec une clé d'intégration portant tous les scopes ; une route /api/v1.
    test('calendrier refusé 403 au commercial, au directeur commercial, à l’assistante commerciale et au comptable (avec ou sans accès financier), au message des affectations du planning ; 401 sans session, avec un jeton invalide ou une clé d’intégration ; aucune route /api/v1', async () => {
      for (const [cle, auth, message] of SANS_PLANNING()) {
        await sansEcriture(() => calendrier('start=2027-03-29&end=2027-04-04', auth), 403, message, `${cle} : lecture du calendrier`);
        // Même refus que la lecture des affectations, que la route reprend.
        const affectations = await appeler('get', '/planning/events?start=2027-03-29&end=2027-04-04', undefined, auth);
        assert.deepEqual([affectations.status, affectations.body.error], [403, message], `${cle} : même refus que GET /api/planning/events`);
      }
      const cle = await cleTousScopes();
      await sansEcriture(() => calendrier('start=2027-03-29&end=2027-04-04', null), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => calendrier('start=2027-03-29&end=2027-04-04', entete(jwt.sign({ id: comptes.TECH.id }, 'autre-secret'))), 401, REFUS.session, 'jeton d’un autre secret');
      await sansEcriture(() => calendrier('start=2027-03-29&end=2027-04-04', entete(cle)), 401, REFUS.session, 'clé d’intégration');
      await sansEcriture(() => appeler('get', '/v1/planning/calendrier?start=2027-03-29&end=2027-04-04', undefined, entete(cle)), 404, undefined, 'clé d’intégration sur /api/v1 : route absente');
    });

    // Écarte : une route qui ne porterait pas requirePlanningActif (le calendrier lu alors que le module est coupé) ; le super
    // administrateur refusé (il garde le planning, comme pour toutes ses routes).
    test('module Planning désactivé : calendrier refusé 403 PLANNING_DESACTIVE à tous les lecteurs du planning, sauf au super administrateur', async () => {
      await ok(appeler('put', '/modules', { planningActif: false }));
      try {
        for (const [cle, auth] of [...ADMINISTRATION().filter(([c]) => c !== 'SA'), ...AUTRES_LECTEURS()]) {
          const res = await sansEcriture(() => calendrier('start=2027-03-29&end=2027-04-04', auth), 403, REFUS.planningCoupe, `${cle} : module coupé`);
          assert.equal(res.body.code, 'PLANNING_DESACTIVE', `${cle} : code du refus`);
        }
        const res = await sansEcriture(() => calendrier('start=2027-03-29&end=2027-04-04'), 200, undefined, 'super administrateur : module coupé');
        assert.equal(res.body.jours.length, 7);
      } finally {
        await ok(appeler('put', '/modules', { planningActif: true }));
      }
      await ok(calendrier('start=2027-03-29&end=2027-04-04', comptes.TECH.auth));
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Plage de jours lue.
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : des bornes exclues (le dernier jour manquant) ; un jour seul refusé ; un format français refusé ou lu à l'envers ;
    // une limite à 61 ou à 63 jours ; un jour manquant ou doublé au changement d'heure (28-03-2027) ou au passage de l'année ;
    // une plage inversée, une date impossible, un format approché ou un paramètre doublé acceptés.
    test('plage : bornes incluses, un seul jour admis, JJ-MM-AAAA ou AAAA-MM-JJ, 62 jours acceptés et 63 refusés, jours consécutifs au changement d’heure et au passage de l’année ; fin avant le début et dates invalides refusées 400 au message exact', async () => {
      const seul = await lireCalendrier('2027-03-30', '2027-03-30');
      assert.deepEqual(seul.jours, [{ jour: '2027-03-30', ouvre: true, ferie: null }], 'un seul jour');
      const iso = await lireCalendrier('2027-03-29', '2027-04-04');
      assert.deepEqual(await lireCalendrier('29-03-2027', '04-04-2027'), iso, 'JJ-MM-AAAA : même calendrier qu’en AAAA-MM-JJ');
      assert.deepEqual(await lireCalendrier('29-03-2027', '2027-04-04'), iso, 'formats mêlés');
      assert.deepEqual(iso.jours.map((j) => j.jour), joursEntre('2027-03-29', '2027-04-04'), 'bornes incluses');
      // 62 jours : du 01-03-2027 au 01-05-2027 (31 + 30 + 1), changement d'heure du 28-03 compris.
      const soixanteDeux = await lireCalendrier('2027-03-01', '2027-05-01');
      assert.equal(soixanteDeux.jours.length, 62);
      assert.deepEqual(soixanteDeux.jours.map((j) => j.jour), joursEntre('2027-03-01', '2027-05-01'), '62 jours consécutifs, sans doublon ni trou');
      assert.deepEqual([soixanteDeux.jours[0].jour, soixanteDeux.jours[61].jour], ['2027-03-01', '2027-05-01']);
      // Passage de l'année.
      const annee = await lireCalendrier('2027-12-30', '2028-01-02');
      assert.deepEqual(annee.jours.map((j) => j.jour), ['2027-12-30', '2027-12-31', '2028-01-01', '2028-01-02']);
      // 63 jours : refusés, sans rien écrire.
      await sansEcriture(() => calendrier('start=2027-03-01&end=2027-05-02'), 400, REFUS.trop, '63 jours');
      await sansEcriture(() => calendrier('start=01-01-2028&end=03-03-2028'), 400, REFUS.trop, '63 jours en JJ-MM-AAAA (année bissextile)');
      for (const requete of [
        null, 'start=2027-03-01', 'end=2027-03-01', 'start=&end=', 'start=2027-03-10&end=2027-03-09', 'start=2027-02-30&end=2027-03-01',
        'start=2027-03-01&end=31-04-2027', 'start=2027-3-1&end=2027-03-02', 'start=01/03/2027&end=02/03/2027', 'start=demain&end=2027-03-02',
        'start=2027-03-01&start=2027-03-02&end=2027-03-03',
      ]) {
        await sansEcriture(() => calendrier(requete), 400, REFUS.plageDates, `plage ${requete}`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Jours ouvrés et jours fériés (calendrier de K-2c, gardé tel quel : Q-986-1, « Oui, tel quel »).
    // ------------------------------------------------------------------------------------------------------------------

    // Dates écrites en clair (Pâques 2027 : 28-03 ; lundi de Pâques 29-03, Ascension 06-05, lundi de Pentecôte 17-05 ; vendredi
    // saint 26-03). Écarte : le samedi et le dimanche seuls grisés sans les jours fériés (avant le lot) ; un jour férié non nommé
    // ou nommé par son libellé au lieu de son code ; le dimanche de Pâques compté comme férié ; le vendredi saint ou le 26 décembre
    // retenus à l'installation (ils sont propres à l'Alsace-Moselle) ; une date de Pâques décalée d'un jour ou d'une semaine.
    test('jours ouvrés et fériés à l’installation : du lundi au vendredi hors jours fériés légaux ; lundi de Pâques, Ascension et lundi de Pentecôte calculés ; un jour férié tombé un samedi nommé ; vendredi saint et 26 décembre non retenus', async () => {
      await remettre();
      assert.deepEqual((await lireCalendrier('2027-03-22', '2027-04-04')).jours, attendus('2027-03-22', '2027-04-04', OUVRES_INSTALLATION, { '2027-03-29': 'LUNDI_DE_PAQUES' }));
      const mai = await lireCalendrier('2027-05-01', '2027-05-31');
      assert.deepEqual(mai.jours, attendus('2027-05-01', '2027-05-31', OUVRES_INSTALLATION, {
        '2027-05-01': 'FETE_DU_TRAVAIL', '2027-05-06': 'ASCENSION', '2027-05-08': 'VICTOIRE_1945', '2027-05-17': 'LUNDI_DE_PENTECOTE',
      }));
      // Lecture écartée : le 1er et le 8 mai, tombés un samedi, rendus sans leur nom parce que le jour n'est pas ouvré.
      assert.deepEqual(mai.jours.filter((j) => j.ferie).map((j) => [j.jour, j.ouvre, j.ferie]), [
        ['2027-05-01', false, 'FETE_DU_TRAVAIL'], ['2027-05-06', false, 'ASCENSION'], ['2027-05-08', false, 'VICTOIRE_1945'], ['2027-05-17', false, 'LUNDI_DE_PENTECOTE'],
      ]);
      assert.deepEqual((await lireCalendrier('2027-12-20', '2028-01-02')).jours, attendus('2027-12-20', '2028-01-02', OUVRES_INSTALLATION, { '2027-12-25': 'NOEL', '2028-01-01': 'JOUR_DE_L_AN' }));
      // Une autre année : Pâques 2026 le 05-04 (lundi de Pâques 06-04, Ascension 14-05, lundi de Pentecôte 25-05).
      assert.deepEqual((await lireCalendrier('2026-04-01', '2026-05-31')).jours.filter((j) => j.ferie).map((j) => [j.jour, j.ferie]), [
        ['2026-04-06', 'LUNDI_DE_PAQUES'], ['2026-05-01', 'FETE_DU_TRAVAIL'], ['2026-05-08', 'VICTOIRE_1945'], ['2026-05-14', 'ASCENSION'], ['2026-05-25', 'LUNDI_DE_PENTECOTE'],
      ]);
    });

    // Réglage : jeudi non ouvré, samedi ouvré (lundi, mardi, mercredi, vendredi, samedi) ; jours fériés retenus : vendredi saint,
    // 8 mai, 25 et 26 décembre (lundi de Pâques et 1er mai retirés). Écarte : un planning qui garde le samedi et le dimanche
    // (calendrier non lu) ; un jour férié retiré encore chômé ou nommé ; un jour férié retenu qui tombe un jour ouvré laissé
    // ouvré ; un jour férié retenu tombé un jour non ouvré (le 26-12-2027 est un dimanche) rendu sans son nom ; un calendrier
    // relu d'un ancien réglage.
    test('jours ouvrés réglés et jours fériés retenus ou non : ouvré = jour de la semaine retenu et non férié retenu ; un jour férié retenu est nommé même un jour non ouvré ; un jour férié retiré n’est ni nommé ni chômé', async () => {
      await remettre();
      try {
        await ok(regler({ joursOuvres: [1, 2, 3, 5, 6], joursFeries: ['VENDREDI_SAINT', 'VICTOIRE_1945', 'NOEL', 'SAINT_ETIENNE'] }));
        const mars = await lireCalendrier('2027-03-22', '2027-04-04', comptes.TECH.auth);
        assert.deepEqual(mars.jours, attendus('2027-03-22', '2027-04-04', [1, 2, 3, 5, 6], { '2027-03-26': 'VENDREDI_SAINT' }));
        assert.deepEqual(mars.jours.filter((j) => ['2027-03-25', '2027-03-26', '2027-03-27', '2027-03-28', '2027-03-29'].includes(j.jour)).map((j) => [j.jour, j.ouvre, j.ferie]), [
          ['2027-03-25', false, null], // jeudi, non ouvré par le réglage
          ['2027-03-26', false, 'VENDREDI_SAINT'], // vendredi ouvré, mais férié retenu
          ['2027-03-27', true, null], // samedi ouvré par le réglage
          ['2027-03-28', false, null], // dimanche
          ['2027-03-29', true, null], // lundi de Pâques retiré : ouvré, sans nom
        ]);
        const mai = await lireCalendrier('2027-05-01', '2027-05-08', comptes.AT.auth);
        assert.deepEqual(mai.jours.map((j) => [j.jour, j.ouvre, j.ferie]), [
          ['2027-05-01', true, null], // samedi ouvré ; 1er mai retiré
          ['2027-05-02', false, null], ['2027-05-03', true, null], ['2027-05-04', true, null], ['2027-05-05', true, null],
          ['2027-05-06', false, null], // jeudi non ouvré ; Ascension retirée, non nommée
          ['2027-05-07', true, null],
          ['2027-05-08', false, 'VICTOIRE_1945'], // samedi ouvré, mais férié retenu
        ]);
        assert.deepEqual((await lireCalendrier('2027-12-24', '2027-12-27')).jours.map((j) => [j.jour, j.ouvre, j.ferie]), [
          ['2027-12-24', true, null], ['2027-12-25', false, 'NOEL'], ['2027-12-26', false, 'SAINT_ETIENNE'], ['2027-12-27', true, null],
        ]);
        // Aucun jour férié retenu : aucun jour nommé, chaque jour suit les jours de la semaine retenus.
        await ok(regler({ joursOuvres: [1, 2, 3, 4, 5, 6, 7], joursFeries: [] }));
        assert.deepEqual((await lireCalendrier('2027-12-20', '2028-01-02')).jours, attendus('2027-12-20', '2028-01-02', [1, 2, 3, 4, 5, 6, 7]));
      } finally {
        await remettre();
      }
    });

    // Le 01-05-2008 est à la fois le 1er mai et l'Ascension (Pâques 2008 le 23-03). Écarte : un code cherché par sa date seule puis
    // comparé aux jours retenus (le 1er mai, premier de l'année, non retenu, masquerait l'Ascension retenue) ; un jour nommé par un
    // jour férié non retenu. Quand les deux sont retenus, le cadrage ne dit pas lequel nommer : le test n'exige que l'un des deux.
    test('deux jours fériés le même jour (01-05-2008, 1er mai et Ascension) : le jour férié retenu est nommé, même s’il n’est pas le premier de l’année ; aucun nom si aucun des deux n’est retenu', async () => {
      await remettre();
      try {
        const jour = async () => (await lireCalendrier('2008-05-01', '2008-05-01')).jours[0];
        await ok(regler({ joursFeries: ['ASCENSION'] }));
        assert.deepEqual(await jour(), { jour: '2008-05-01', ouvre: false, ferie: 'ASCENSION' }, 'Ascension seule retenue');
        await ok(regler({ joursFeries: ['FETE_DU_TRAVAIL'] }));
        assert.deepEqual(await jour(), { jour: '2008-05-01', ouvre: false, ferie: 'FETE_DU_TRAVAIL' }, '1er mai seul retenu');
        await ok(regler({ joursFeries: [] }));
        assert.deepEqual(await jour(), { jour: '2008-05-01', ouvre: true, ferie: null }, 'aucun des deux retenu : jeudi ouvré');
        await ok(regler({ joursFeries: ['FETE_DU_TRAVAIL', 'ASCENSION'] }));
        const lu = await jour();
        assert.equal(lu.ouvre, false);
        assert.ok(['FETE_DU_TRAVAIL', 'ASCENSION'].includes(lu.ferie), `un des deux jours retenus : ${lu.ferie}`);
      } finally {
        await remettre();
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Les horaires ne servent qu'à proposer des heures (Q-J-4, « Non ») : ils ne refusent aucune affectation.
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une affectation refusée parce qu'elle sort des horaires (le soir, un samedi) ou tombe un jour férié ; une
    // affectation existante réécrite quand les horaires changent.
    test('les horaires ne refusent rien au planning : une affectation le soir d’un jour férié, hors des horaires, reste admise ; changer les horaires ne réécrit aucune affectation', async () => {
      await remettre();
      try {
        await ok(reglerHoraires(plage('07:30', '12:15'), plage('13:45', '17:20')));
        const intervenant = await prisma.intervenant.create({ data: { nom: `TEST Intervenant J1 ${suffixe()}`, role: 'Technicien', tauxHoraireCharge: 40 } });
        const affectation = await ok(appeler('post', '/planning/events', {
          categorie: 'HORS_CHANTIER', titre: `TEST Astreinte du soir ${suffixe()}`, dateDebut: '29-03-2027', creneau: 'HEURES', heureDebut: '19:00', heureFin: '22:30', intervenantIds: [intervenant.id],
        }), 201);
        assert.deepEqual([affectation.creneau, affectation.heureDebut, affectation.heureFin], ['HEURES', '19:00', '22:30']);
        const { tables } = await ecritureAdmise(() => reglerHoraires(plage('08:00', '12:00'), null), 200, 'horaires changés');
        assert.deepEqual(tables, ['JournalAdministration', 'Parametres'], 'aucune affectation réécrite');
        const relue = await prisma.planningEvent.findUniqueOrThrow({ where: { id: affectation.id } });
        assert.deepEqual([relue.creneau, relue.heureDebut, relue.heureFin], ['HEURES', '19:00', '22:30']);
      } finally {
        await remettre();
      }
    });
  });
}
