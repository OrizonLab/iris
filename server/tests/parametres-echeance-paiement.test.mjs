// Lot « paramètres de facturation » (RC-17, QN-4) : délai de paiement par défaut et seuil d'avertissement de l'échéance de
// paiement, côté serveur et base (cadrage du lot, « Tests prévus », liste « API », et corrections du contrôle de cohérence de
// mode 1 : B1, N2, N3). Les calculs de l'écran (échéance préremplie, avertissement) sont éprouvés par
// client/tests/echeancePaiement.test.ts, les parcours par client/tests/e2e/parametres-facturation.spec.ts.
//
// Décisions appliquées (réponses de Nelson du 13-12-2026, questions groupées, mot pour mot) :
//  - RC-17 : « 30jours par defaut mais reste parametrable » (lecture consignée : réglage « délai de paiement par défaut », 30 jours
//    à l'installation, modifiable par la société, journalisé ; l'échéance d'une nouvelle facture est préremplie à la date de la
//    facture plus ce délai) ;
//  - QN-4 : « avertissement parametrable », précision « A » (seuil vide à l'installation, aucun avertissement tant que la société
//    ne l'a pas réglé, aucune valeur inventée).
// Choix par défaut du cadrage, à confirmer : C1 (bornes 0 à 365 jours pour les deux réglages), C2 (le délai n'est jamais vide, le
// seuil peut l'être), C3 (lecture des deux valeurs par l'assistante technique, par une route dédiée, session seulement ; écriture
// par l'administration seule), et, du contrôle de mode 1, N2 (messages des refus) et N3 (noms : route
// GET /api/factures/reglages-paiement, champs delaiPaiementJours et seuilEcheancePaiementJours).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, chaque refus sans
// aucune écriture (empreinte de toute la base) :
//  - modèle : délai entier obligatoire à 30 par défaut, seuil entier facultatif sans défaut, CHECK 0 à 365 en base ;
//    installation : 30 et vide, lus par GET /api/parametres et par la route de lecture ;
//  - réglage : administration seule (super administrateur, administrateur, administrateur aussi commercial, directeur), en
//    nombre ou en chiffres, bornes 0 et 365, seuil vidé par null ou chaîne vide, champ absent gardé, journal d'administration
//    des seuls champs changés (avant, après, auteur), sous le verrou du réglage ; refus 400 aux messages exacts, 403 hors
//    administration, 401 par clé d'intégration ;
//  - lecture : GET /api/factures/reglages-paiement rend ces deux clés et rien d'autre à l'administration et à l'assistante
//    technique, 403 aux sept autres types, 401 sans session, avec un jeton invalide ou une clé d'intégration ; aucune route
//    /api/v1 ;
//  - création d'une facture inchangée : le serveur exige toujours les deux dates et n'en déduit aucune du délai (facture
//    ordinaire et facture d'une échéance de contrat récurrent) ; une échéance au-delà du seuil n'est pas refusée ; un réglage
//    changé après coup ne touche aucune facture existante.
// Aucun montant n'est calculé ici : les deux réglages sont des nombres de jours.
//
// Fichier propre au lot, avec sa base jetable, comme contrats-recurrents-remises.test.mjs, dont il reprend les aides :
// `node --test` exécute les fichiers en parallèle, et api.test.mjs purge les données « TEST » de TEST_DATABASE_URL, qui ne sert
// ici que de connexion administrative. Une base neuve est créée par copie du modèle migré depuis le vide
// (aides/base-modele.mjs), servie à l'application montée en mémoire, puis supprimée. Sans TEST_DATABASE_URL, le fichier
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';
import { avecOptionsCycleDeVie } from './aides/options-cycle-de-vie.mjs';

const TITRE = 'Paramètres de facturation : délai de paiement par défaut et seuil d’avertissement de l’échéance de paiement (RC-17, QN-4)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts (apostrophe typographique) : N2 du contrôle de cohérence de mode 1, confrontés au code du lot
// (parametres/routes.ts), et refus existants des gardes et de la création d'une facture.
const REFUS = {
  delai: 'Le délai de paiement par défaut doit être un nombre entier de jours entre 0 et 365.',
  seuil: 'Le seuil d’avertissement de l’échéance de paiement doit être un nombre entier de jours entre 0 et 365, ou vide pour ne pas avertir.',
  garde: 'Accès réservé à l’administration et à l’assistante technique.',
  administration: 'Accès réservé aux administrateurs',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  dates: 'Les dates doivent être valides au format JJ-MM-AAAA.',
  echeanceAvantEmission: 'L’échéance ne peut pas précéder la date d’émission.',
  echeanceAvantFacture: 'L’échéance de paiement ne peut pas précéder la date de la facture.',
};
const FUSEAU = 'Europe/Paris';
const CLES = ['delaiPaiementJours', 'seuilEcheancePaiementJours'];
const INSTALLATION = { delaiPaiementJours: 30, seuilEcheancePaiementJours: null };
const trie = (liste) => [...liste].sort();
const choisir = (objet, cles) => Object.fromEntries(cles.map((cle) => [cle, objet[cle]]));

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_echeance_paiement_${randomBytes(6).toString('hex')}`;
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

    const creerCompte = async (role, cle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `echeance.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST ${cle} ${s}`, role, ...extra } });
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    // Administration (TYPES_ADMINISTRATION : super administrateur, administrateur, directeur), qui règle les paramètres.
    const ADMINISTRATION = () => [['SA', admin(), secours], ['AD', comptes.AD.auth, comptes.AD], ['AD-COM', comptes['AD-COM'].auth, comptes['AD-COM']], ['DIR', comptes.DIR.auth, comptes.DIR]];
    // Les sept autres types de compte, hors administration et assistante technique.
    const AUTRES = () => ['CT', 'RESP', 'DC', 'AC', 'CPT', 'TECH', 'COM'].map((cle) => [cle, comptes[cle].auth]);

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
    const lireReglages = (auth = admin()) => appeler('get', '/factures/reglages-paiement', undefined, auth);
    const reglagesEnBase = async () => (await sql.query(`SELECT "delaiPaiementJours" AS d, "seuilEcheancePaiementJours" AS s FROM "Parametres" WHERE "id" = 'singleton'`)).rows[0];
    const journalAdministration = () => prisma.journalAdministration.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const derniereEntree = async () => (await prisma.journalAdministration.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 }))[0];
    const resumeEntree = (e) => ({ domaine: e.domaine, type: e.type, action: e.action, avant: e.avant, apres: e.apres, auteurId: e.auteurId });

    // --- État de la base (aides de contrats-recurrents-remises.test.mjs) ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(tables.includes('Parametres') && tables.includes('JournalAdministration') && tables.includes('Facture') && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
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
    const refusParContrainte = (erreur, contrainte, quoi) => assert.deepEqual([erreur?.code, erreur?.contrainte], ['23514', contrainte], `${quoi} : ${erreur?.message}`);

    // --- Données des factures ---
    const creerClient = async (libelle) => ok(appeler('post', '/clients', { raisonSociale: `TEST Client échéance ${libelle} ${suffixe()}` }), 201);
    const corpsFacture = (clientId, dates) => ({
      clientId, origine: 'HORS_AFFAIRE', motifHorsAffaire: `TEST facture échéance ${suffixe()}`, ...dates,
      lignes: [{ designation: 'TEST Prestation', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }],
    });
    const creerFacture = (clientId, dates, auth = admin()) => appeler('post', '/factures', corpsFacture(clientId, dates), auth);
    const datesEnBase = async (id) => (await sql.query(`SELECT to_char("dateEmission", 'DD-MM-YYYY') AS e, to_char("dateEcheance", 'DD-MM-YYYY') AS d FROM "Facture" WHERE "id" = $1`, [id])).rows[0];
    // Abonnement mensuel à échoir, sans remise, une ligne de 100 € par mois du 01-01-2025 au 31-12-2025.
    const creerContratRecurrent = async (clientId) => {
      // Lot K-3a-1 : options du cycle de vie complétées (aides/options-cycle-de-vie.mjs).
      const contrat = await ok(appeler('post', '/contrats-recurrents', avecOptionsCycleDeVie({
        clientId, type: 'ABONNEMENT', libelle: `TEST Abonnement échéance ${suffixe()}`, dateDebut: '01-01-2025', periodiciteFacturationMois: 1,
        terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null,
        lignes: [{ designation: `TEST Ligne échéance ${suffixe()}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025' }],
      })), 201);
      await ok(appeler('post', `/contrats-recurrents/${contrat.id}/lignes/${contrat.lignes[0].id}/cloture`, { dateFin: '31-12-2025', motif: 'TEST fin de la ligne' }));
      return contrat;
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
      sql = new pg.Client({ connectionString: cible.toString() });
      await sql.connect();
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      session = connexion.body.token;
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      await ok(appeler('put', '/company', { raisonSociale: 'TEST Émetteur échéance de paiement', siret: '45245245200052', adresse: '5 rue des Échéances', codePostal: '14000', ville: 'Caen', fuseauHoraire: FUSEAU }));
      // Aucun réglage écrit ici : le premier test lit la ligne des réglages telle que l'installation la crée.
      comptes.AD = await creerCompte('ADMIN', 'AD');
      comptes['AD-COM'] = await creerCompte('ADMIN', 'AD-COM', { estCommercial: true });
      for (const [cle, role] of [['CT', 'CONDUCTEUR_TRAVAUX'], ['RESP', 'RESPONSABLE'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE'], ['TECH', 'TECHNICIEN'], ['COM', 'COMMERCIAL'], ['AT', 'ASSISTANTE_TECHNIQUE'], ['DIR', 'DIRECTEUR']]) {
        comptes[cle] = await creerCompte(role, cle);
      }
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
    // Modèle et installation (RC-17 : « 30jours par defaut » ; QN-4 « A » : seuil vide à l'installation ; C1, C2).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une migration absente ou annulée ; un délai facultatif (C2 : il garde toujours une valeur) ou sans défaut, ou à
    // un autre défaut (0, paiement à réception, comportement d'avant le lot ; 45 ou 60, délais courants mais non décidés) ; un
    // seuil obligatoire ou à une valeur inventée (QN-4 « A ») ; des colonnes décimales ou textuelles ; une contrainte absente
    // ou trop stricte (0 et 365 admis, C1) ; un singleton créé à la première lecture sans ces défauts.
    test('installation : délai de paiement par défaut de 30 jours, seuil d’avertissement vide ; colonnes entières, délai obligatoire, CHECK de 0 à 365 jours en base', async () => {
      const { rows } = await sql.query(`SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '20261215230000_parametres_echeance_paiement'`);
      assert.equal(rows.length, 1, `migration du lot enregistrée : ${JSON.stringify(rows)}`);
      assert.ok(rows[0].finished_at && !rows[0].rolled_back_at, 'migration terminée, sans retour arrière');
      const colonnes = (await sql.query(`SELECT column_name AS c, data_type AS d, is_nullable AS n, column_default AS v FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'Parametres' AND column_name IN ('delaiPaiementJours', 'seuilEcheancePaiementJours') ORDER BY column_name`)).rows;
      assert.deepEqual(colonnes.map((c) => [c.c, c.d, c.n, c.v]), [
        ['delaiPaiementJours', 'integer', 'NO', '30'],
        ['seuilEcheancePaiementJours', 'integer', 'YES', null],
      ]);
      const contraintes = (await sql.query(`SELECT conname AS nom, pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid = '"Parametres"'::regclass AND conname IN ('Parametres_delaiPaiementJours_check', 'Parametres_seuilEcheancePaiementJours_check') ORDER BY conname`)).rows;
      assert.deepEqual(contraintes.map((c) => c.nom), ['Parametres_delaiPaiementJours_check', 'Parametres_seuilEcheancePaiementJours_check'], 'deux contraintes CHECK');
      // Ligne de réglages créée au démarrage de l'application, avant toute écriture : les défauts du schéma, lus d'abord en base,
      // puis par l'assistante technique sur la route des réglages de paiement.
      assert.equal((await sql.query(`SELECT count(*)::int AS n FROM "Parametres"`)).rows[0].n, 1, 'une seule ligne de réglages');
      assert.equal((await sql.query(`SELECT count(*)::int AS n FROM "JournalAdministration" WHERE "type" = 'PARAMETRES'`)).rows[0].n, 0, 'aucun réglage écrit avant ce test');
      assert.deepEqual(await reglagesEnBase(), { d: 30, s: null }, 'ligne d’installation : 30 jours, seuil vide');
      const premiere = await ok(lireReglages(comptes.AT.auth));
      assert.deepEqual(premiere, INSTALLATION, 'route des réglages de paiement : 30 jours, seuil vide');
      assert.deepEqual(choisir(await ok(appeler('get', '/parametres')), CLES), INSTALLATION, 'GET /api/parametres : 30 jours, seuil vide');
      // CHECK : bornes 0 et 365 admises, au-delà refusées ; délai NULL refusé (NOT NULL), seuil NULL admis.
      for (const valeur of ['366', '-1', '1000']) {
        refusParContrainte(await essai(`UPDATE "Parametres" SET "delaiPaiementJours" = ${valeur} WHERE "id" = 'singleton'`), 'Parametres_delaiPaiementJours_check', `délai = ${valeur}`);
        refusParContrainte(await essai(`UPDATE "Parametres" SET "seuilEcheancePaiementJours" = ${valeur} WHERE "id" = 'singleton'`), 'Parametres_seuilEcheancePaiementJours_check', `seuil = ${valeur}`);
      }
      assert.equal((await essai(`UPDATE "Parametres" SET "delaiPaiementJours" = NULL WHERE "id" = 'singleton'`))?.code, '23502', 'délai NULL refusé (NOT NULL)');
      for (const valeur of ['0', '365']) {
        assert.equal(await essai(`UPDATE "Parametres" SET "delaiPaiementJours" = ${valeur} WHERE "id" = 'singleton'`), null, `délai = ${valeur} admis`);
        assert.equal(await essai(`UPDATE "Parametres" SET "seuilEcheancePaiementJours" = ${valeur} WHERE "id" = 'singleton'`), null, `seuil = ${valeur} admis`);
      }
      assert.equal(await essai(`UPDATE "Parametres" SET "seuilEcheancePaiementJours" = NULL WHERE "id" = 'singleton'`), null, 'seuil NULL admis');
      assert.deepEqual(await reglagesEnBase(), { d: 30, s: null }, 'essais annulés : réglages d’installation intacts');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Lecture pour les comptes qui créent une facture (C3 ; N3 : GET /api/factures/reglages-paiement), sur le modèle de
    // GET /api/contrats-recurrents/remises : requireAuth puis requireGestionFactures, session seulement, deux clés.
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une route réservée à l'administration (requireAdmin : l'assistante technique, qui crée des factures, ne lirait
    // pas le délai et ses dates resteraient désactivées) ; une route qui rendrait tous les paramètres (marges, acompte,
    // rentabilité, mode d'envoi, remises) ; une route masquée par /api/factures/:id (404 « Facture introuvable. ») ; des jours
    // lus en texte (« 45 ») ; un seuil à zéro rendu vide (0 et null ont deux sens : avertir dès le premier jour, ne pas
    // avertir) ; une lecture qui écrirait.
    test('route des réglages de paiement : le super administrateur, l’administrateur, l’administrateur aussi commercial, le directeur et l’assistante technique lisent les deux réglages, et eux seuls, en nombres, sans rien écrire', async () => {
      try {
        for (const [reglage, attendu] of [
          [{ delaiPaiementJours: 45, seuilEcheancePaiementJours: 60 }, { delaiPaiementJours: 45, seuilEcheancePaiementJours: 60 }],
          [{ delaiPaiementJours: 0, seuilEcheancePaiementJours: 0 }, { delaiPaiementJours: 0, seuilEcheancePaiementJours: 0 }],
          [{ delaiPaiementJours: 365, seuilEcheancePaiementJours: null }, { delaiPaiementJours: 365, seuilEcheancePaiementJours: null }],
        ]) {
          await ok(regler(reglage));
          for (const [compte, auth] of [...ADMINISTRATION(), ['AT', comptes.AT.auth]]) {
            const res = await sansEcriture(() => lireReglages(auth), 200, undefined, `${compte} : lecture des réglages ${JSON.stringify(reglage)}`);
            assert.deepEqual(trie(Object.keys(res.body)), CLES, `${compte} : deux clés seulement`);
            assert.deepEqual(res.body, attendu, `${compte} : réglages en nombres`);
          }
        }
      } finally {
        await ok(regler(INSTALLATION));
      }
      assert.deepEqual(await ok(lireReglages(comptes.AT.auth)), INSTALLATION, 'réglages d’installation relus par l’assistante technique');
    });

    // Écarte : une route ouverte à tout compte connecté (technicien, commercial, comptable…) ; un 404 au lieu du 403 ; une route
    // ouverte sans session, avec un jeton d'un autre secret ou avec une clé d'intégration portant tous les scopes ; une route
    // /api/v1 des réglages de paiement.
    test('route des réglages de paiement refusée 403 « Accès réservé à l’administration et à l’assistante technique. » aux sept autres types de compte ; 401 sans session, avec un jeton invalide ou une clé d’intégration ; aucune route /api/v1', async () => {
      for (const [compte, auth] of AUTRES()) await sansEcriture(() => lireReglages(auth), 403, REFUS.garde, `${compte} : lecture des réglages de paiement`);
      const { scopes } = await ok(appeler('get', '/admin/api-scopes'));
      const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST Clé échéance ${suffixe()}`, scopes }), 201);
      assert.match(cle.apiKey, /^iris_/);
      await sansEcriture(() => lireReglages(null), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => lireReglages(entete(jwt.sign({ id: comptes.AT.id }, 'autre-secret'))), 401, REFUS.session, 'jeton d’un autre secret');
      await sansEcriture(() => lireReglages(entete(cle.apiKey)), 401, REFUS.session, 'clé d’intégration');
      await sansEcriture(() => appeler('get', '/v1/factures/reglages-paiement', undefined, entete(cle.apiKey)), 404, undefined, 'clé d’intégration sur /api/v1 : route absente');
      // Écriture des réglages par une clé d'intégration : refusée de même (requireAuth, session seulement).
      await sansEcriture(() => regler({ delaiPaiementJours: 45 }, entete(cle.apiKey)), 401, REFUS.session, 'clé d’intégration : réglage');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Réglage par l'administration (PUT /api/parametres, garde requireAdmin existante), journalisé (périmètre 1 du cadrage).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : un réglage non journalisé, ou journalisé avec des champs non changés ou sans avant ; une entrée écrite pour un
    // enregistrement sans changement (même valeur écrite en chiffres ou en nombre) ; un champ absent qui effacerait l'autre
    // réglage ou le remettrait à son défaut ; un seuil vidé refusé ou lu 0 ; un zéro lu comme vide (seuil à 0 : avertir au
    // premier jour ; délai à 0 : paiement à réception) ; les bornes 0 et 365 refusées (C1) ; une chaîne en chiffres refusée
    // (l'écran envoie le texte du champ) ; des espaces autour des chiffres refusés ; un réglage qui toucherait d'autres tables
    // (factures existantes comprises).
    test('réglage par l’administration : nombre ou chiffres, bornes 0 et 365, seuil vidé par null ou chaîne vide, champ absent gardé ; journal d’administration (REGLAGES, PARAMETRES, MODIFICATION) des seuls champs changés, avant et après, au nom de l’auteur', async () => {
      try {
        const journalAvant = (await journalAdministration()).length;
        // Délai seul, en nombre, par l'administrateur.
        let { res, tables } = await ecritureAdmise(() => regler({ delaiPaiementJours: 45 }, comptes.AD.auth), 200, 'délai 45 par AD');
        assert.deepEqual(tables, ['JournalAdministration', 'Parametres'], 'seuls les paramètres et leur journal sont écrits');
        assert.deepEqual(choisir(res.body, CLES), { delaiPaiementJours: 45, seuilEcheancePaiementJours: null }, 'réponse : délai réglé, seuil gardé vide');
        assert.deepEqual(await reglagesEnBase(), { d: 45, s: null });
        assert.equal((await journalAdministration()).length, journalAvant + 1, 'une entrée au journal d’administration');
        assert.deepEqual(resumeEntree(await derniereEntree()), {
          domaine: 'REGLAGES', type: 'PARAMETRES', action: 'MODIFICATION', avant: { delaiPaiementJours: 30 }, apres: { delaiPaiementJours: 45 }, auteurId: comptes.AD.id,
        });
        // Les deux, en chiffres (texte du champ de l'écran, espaces autour), par le directeur.
        ({ res, tables } = await ecritureAdmise(() => regler({ delaiPaiementJours: '60', seuilEcheancePaiementJours: ' 90 ' }, comptes.DIR.auth), 200, 'délai « 60 » et seuil « 90 » par DIR'));
        assert.deepEqual(tables, ['JournalAdministration', 'Parametres']);
        assert.deepEqual(choisir(res.body, CLES), { delaiPaiementJours: 60, seuilEcheancePaiementJours: 90 }, 'réponse en nombres');
        assert.deepEqual(await reglagesEnBase(), { d: 60, s: 90 });
        assert.deepEqual(resumeEntree(await derniereEntree()), {
          domaine: 'REGLAGES', type: 'PARAMETRES', action: 'MODIFICATION', avant: { delaiPaiementJours: 45, seuilEcheancePaiementJours: null }, apres: { delaiPaiementJours: 60, seuilEcheancePaiementJours: 90 }, auteurId: comptes.DIR.id,
        });
        // Mêmes valeurs écrites autrement, par l'administrateur aussi commercial : aucune entrée, rien d'écrit au journal.
        await ok(regler({ delaiPaiementJours: 60, seuilEcheancePaiementJours: '90' }, comptes['AD-COM'].auth));
        assert.equal((await journalAdministration()).length, journalAvant + 2, 'enregistrement sans changement : aucune entrée');
        // Un autre réglage seul : les deux réglages de paiement sont gardés.
        await ok(regler({ joursSansSaisie: 12 }));
        assert.deepEqual(await reglagesEnBase(), { d: 60, s: 90 }, 'autre réglage seul : délai et seuil gardés');
        assert.deepEqual((await derniereEntree()).apres, { joursSansSaisie: 12 }, 'l’entrée de l’autre réglage ne nomme pas les réglages de paiement');
        // Seuil seul vidé par null, par le super administrateur : le délai est gardé.
        await ok(regler({ seuilEcheancePaiementJours: null }));
        assert.deepEqual(await reglagesEnBase(), { d: 60, s: null }, 'seuil vidé par null, délai gardé');
        assert.deepEqual(resumeEntree(await derniereEntree()), {
          domaine: 'REGLAGES', type: 'PARAMETRES', action: 'MODIFICATION', avant: { seuilEcheancePaiementJours: 90 }, apres: { seuilEcheancePaiementJours: null }, auteurId: secours.id,
        });
        // Bornes : 0 et 365, en nombre et en chiffres ; zéro distinct du vide.
        await ok(regler({ delaiPaiementJours: 0, seuilEcheancePaiementJours: '0' }, comptes.AD.auth));
        assert.deepEqual(await reglagesEnBase(), { d: 0, s: 0 }, 'bornes basses : délai 0 (paiement à réception), seuil 0, et non vide');
        assert.deepEqual([(await derniereEntree()).avant, (await derniereEntree()).apres], [{ delaiPaiementJours: 60, seuilEcheancePaiementJours: null }, { delaiPaiementJours: 0, seuilEcheancePaiementJours: 0 }]);
        assert.deepEqual(await ok(lireReglages(comptes.AT.auth)), { delaiPaiementJours: 0, seuilEcheancePaiementJours: 0 }, 'zéro relu zéro par la route');
        await ok(regler({ delaiPaiementJours: '365', seuilEcheancePaiementJours: 365 }, comptes.DIR.auth));
        assert.deepEqual(await reglagesEnBase(), { d: 365, s: 365 }, 'bornes hautes admises');
        // Seuil vidé par la chaîne vide (envoi de l'écran, champ vide).
        await ok(regler({ delaiPaiementJours: '30', seuilEcheancePaiementJours: '' }, comptes.AD.auth));
        assert.deepEqual(await reglagesEnBase(), { d: 30, s: null }, 'seuil vidé par la chaîne vide');
        assert.deepEqual([(await derniereEntree()).avant, (await derniereEntree()).apres], [{ delaiPaiementJours: 365, seuilEcheancePaiementJours: 365 }, { delaiPaiementJours: 30, seuilEcheancePaiementJours: null }]);
        // Journal lu par l'administration (GET /api/journal-administration) : l'entrée la plus récente est celle-ci.
        const lu = await ok(appeler('get', '/journal-administration', undefined, comptes.AD.auth));
        assert.deepEqual([lu.entrees[0].type, lu.entrees[0].action, lu.entrees[0].avant, lu.entrees[0].apres], ['PARAMETRES', 'MODIFICATION', { delaiPaiementJours: 365, seuilEcheancePaiementJours: 365 }, { delaiPaiementJours: 30, seuilEcheancePaiementJours: null }]);
      } finally {
        await ok(regler({ ...INSTALLATION, joursSansSaisie: null }));
      }
      assert.deepEqual(await reglagesEnBase(), { d: 30, s: null });
    });

    // Sous le verrou du réglage (verrouillerReglage) : cinq réglages simultanés du délai donnent cinq entrées enchaînées, l'avant
    // de chacune étant l'après de la précédente, et la valeur finale celle de la dernière entrée. Écarte : un avant lu hors du
    // verrou (deux entrées « avant 30 »), une entrée perdue, une valeur finale qui ne serait pas la dernière journalisée.
    test('réglages simultanés du délai : sous le verrou du réglage, entrées du journal enchaînées (avant = après de la précédente) et valeur finale égale à la dernière entrée', async () => {
      try {
        const avant = new Set((await journalAdministration()).map((e) => e.id));
        const valeurs = [31, 32, 33, 34, 35];
        const reponses = await Promise.all(valeurs.map((jours, i) => regler({ delaiPaiementJours: jours }, [admin(), comptes.AD.auth, comptes['AD-COM'].auth, comptes.DIR.auth, admin()][i])));
        for (const r of reponses) assert.equal(r.status, 200, JSON.stringify(r.body));
        const nouvelles = (await journalAdministration()).filter((e) => !avant.has(e.id));
        assert.equal(nouvelles.length, 5, 'cinq entrées');
        let precedent = 30;
        for (const e of nouvelles) {
          assert.deepEqual(e.avant, { delaiPaiementJours: precedent }, `entrée ${JSON.stringify(e.apres)} : avant = après de la précédente`);
          precedent = e.apres.delaiPaiementJours;
        }
        assert.deepEqual(trie(nouvelles.map((e) => e.apres.delaiPaiementJours)), valeurs, 'chaque valeur journalisée une fois');
        assert.equal((await reglagesEnBase()).d, precedent, 'valeur finale = après de la dernière entrée');
      } finally {
        await ok(regler(INSTALLATION));
      }
    });

    // Écarte (C1, C2, N2) : un délai vide accepté (null, chaîne vide, espaces : C2, il garde toujours une valeur) ou lu 0 ; une
    // borne à 366 ou plus, ou négative, acceptée ; un nombre décimal arrondi ou tronqué (30,5 → 30 ou 31) ; une virgule lue comme
    // séparateur ; un texte, un booléen, un tableau, une notation scientifique (« 1e1 » → 10) ou un signe (« +30 ») lus comme un
    // nombre ; un refus partiel qui écrirait le champ valide envoyé avec le champ invalide, ou un autre réglage du même envoi ;
    // le message de l'autre réglage ; un refus ouvert à l'assistante technique ou à un autre type (requireAdmin).
    test('réglage refusé sans écriture : délai vide, hors bornes, décimal ou mal écrit (400, message du délai) ; seuil hors bornes, décimal ou mal écrit (400, message du seuil) ; envoi mixte refusé en entier ; assistante technique et sept autres types (403)', async () => {
      for (const valeur of [null, '', '   ', -1, '-1', 366, '366', 1000, '1000', 30.5, '30.5', '30,5', 'trente', '1e1', '+30', true, false, [30], {}]) {
        await sansEcriture(() => regler({ delaiPaiementJours: valeur }), 400, REFUS.delai, `délai = ${JSON.stringify(valeur)}`);
      }
      for (const valeur of [-1, '-1', 366, '366', 1000, '1000', 30.5, '30.5', '30,5', 'trente', '1e1', '+30', true, false, [30], {}]) {
        await sansEcriture(() => regler({ seuilEcheancePaiementJours: valeur }), 400, REFUS.seuil, `seuil = ${JSON.stringify(valeur)}`);
      }
      await sansEcriture(() => regler({ delaiPaiementJours: 45, seuilEcheancePaiementJours: 366 }), 400, REFUS.seuil, 'délai valide, seuil invalide : rien d’écrit');
      await sansEcriture(() => regler({ delaiPaiementJours: 366, seuilEcheancePaiementJours: 10 }), 400, REFUS.delai, 'délai invalide, seuil valide : rien d’écrit');
      await sansEcriture(() => regler({ joursSansSaisie: 10, delaiPaiementJours: '' }), 400, REFUS.delai, 'autre réglage valide, délai vide : rien d’écrit');
      for (const [compte, auth] of [['AT', comptes.AT.auth], ...AUTRES()]) {
        await sansEcriture(() => regler({ delaiPaiementJours: 45, seuilEcheancePaiementJours: 60 }, auth), 403, REFUS.administration, `${compte} : réglage de l’échéance de paiement`);
      }
      assert.deepEqual(await reglagesEnBase(), { d: 30, s: null }, 'réglages d’installation intacts');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Création d'une facture inchangée (périmètre 3 : « Le serveur ne change pas : il exige toujours les deux dates et échéance
    // ≥ émission (aucun calcul côté serveur, aucune valeur par défaut côté API) » ; C5 : avertissement à l'écran seulement,
    // non bloquant ; hors périmètre : avertissement côté serveur, factures existantes).
    // ------------------------------------------------------------------------------------------------------------------

    // Délai réglé à 45 jours, seuil à 10 jours. Dates choisies pour que chaque autre lecture donne un autre résultat : échéance
    // absente ou vide refusée (et non 01-12-2026 + 45 = 15-01-2027 calculé par le serveur) ; échéance le jour même admise
    // telle quelle (et non relevée au délai, 15-01-2027) ; échéance au 19-06-2027 (200 jours, au-delà du seuil de 10 jours)
    // admise telle quelle (et non refusée, ni ramenée au seuil, 11-12-2026, ni au délai) ; par l'administrateur et par
    // l'assistante technique.
    test('facture ordinaire, délai réglé à 45 jours et seuil à 10 : échéance absente ou vide refusée (400) sans écriture, aucune échéance déduite du délai ; échéance le jour même ou au-delà du seuil enregistrée telle quelle', async () => {
      const client = await creerClient('ordinaire');
      try {
        await ok(regler({ delaiPaiementJours: 45, seuilEcheancePaiementJours: 10 }));
        for (const [quoi, dates] of [
          ['échéance absente', { dateEmission: '01-12-2026' }], ['échéance vide', { dateEmission: '01-12-2026', dateEcheance: '' }],
          ['échéance nulle', { dateEmission: '01-12-2026', dateEcheance: null }], ['date d’émission absente', { dateEcheance: '15-01-2027' }],
          ['aucune date', {}],
        ]) {
          await sansEcriture(() => creerFacture(client.id, dates), 400, REFUS.dates, quoi);
          await sansEcriture(() => creerFacture(client.id, dates, comptes.AT.auth), 400, REFUS.dates, `${quoi}, par AT`);
        }
        await sansEcriture(() => creerFacture(client.id, { dateEmission: '01-12-2026', dateEcheance: '30-11-2026' }), 400, REFUS.echeanceAvantEmission, 'échéance la veille de l’émission');
        for (const [quoi, auth, echeance] of [['AD, jour même', comptes.AD.auth, '01-12-2026'], ['AT, jour même', comptes.AT.auth, '01-12-2026'], ['AD, 200 jours', comptes.AD.auth, '19-06-2027'], ['AT, 200 jours', comptes.AT.auth, '19-06-2027']]) {
          const facture = await ok(creerFacture(client.id, { dateEmission: '01-12-2026', dateEcheance: echeance }, auth), 201);
          assert.deepEqual(await datesEnBase(facture.id), { e: '01-12-2026', d: echeance }, `${quoi} : dates enregistrées telles qu’envoyées`);
        }
      } finally {
        await ok(regler(INSTALLATION));
      }
    });

    // Facture d'une échéance de contrat récurrent (route propre, mêmes règles de dates), délai réglé à 45 jours et seuil à 10 :
    // échéance absente refusée (et non déduite du délai, 15-01-2027) ; échéance au 19-06-2027, au-delà du seuil, admise telle
    // quelle par l'assistante technique.
    test('facture d’une échéance de contrat récurrent, délai réglé à 45 jours et seuil à 10 : échéance absente refusée (400) sans écriture ; échéance au-delà du seuil enregistrée telle quelle', async () => {
      const client = await creerClient('contrat récurrent');
      const contrat = await creerContratRecurrent(client.id);
      const chemin = `/contrats-recurrents/${contrat.id}/echeances/2025-01-01`;
      try {
        await ok(regler({ delaiPaiementJours: 45, seuilEcheancePaiementJours: 10 }));
        const apercu = await ok(appeler('get', `${chemin}/apercu-facture`, undefined, comptes.AT.auth));
        await sansEcriture(() => appeler('post', `${chemin}/facture`, { dateEmission: '01-12-2026', totalHtAttendu: apercu.totalHt }, comptes.AT.auth), 400, REFUS.dates, 'échéance absente');
        await sansEcriture(() => appeler('post', `${chemin}/facture`, { dateEmission: '01-12-2026', dateEcheance: '', totalHtAttendu: apercu.totalHt }, comptes.AT.auth), 400, REFUS.dates, 'échéance vide');
        await sansEcriture(() => appeler('post', `${chemin}/facture`, { dateEmission: '01-12-2026', dateEcheance: '30-11-2026', totalHtAttendu: apercu.totalHt }, comptes.AT.auth), 400, REFUS.echeanceAvantFacture, 'échéance la veille');
        const facture = await ok(appeler('post', `${chemin}/facture`, { dateEmission: '01-12-2026', dateEcheance: '19-06-2027', totalHtAttendu: apercu.totalHt }, comptes.AT.auth), 201);
        assert.deepEqual(await datesEnBase(facture.id), { e: '01-12-2026', d: '19-06-2027' }, 'dates enregistrées telles qu’envoyées');
      } finally {
        await ok(regler(INSTALLATION));
      }
    });

    // Copie figée (hors périmètre : « factures et brouillons existants (aucune reprise) ») : un délai ou un seuil changé après
    // coup n'écrit que les paramètres et leur journal ; aucune facture n'est relue ni réécrite. Écarte : un réglage qui
    // recalculerait l'échéance des brouillons existants (01-12-2026 + 90 = 01-03-2027).
    test('un délai ou un seuil changé après coup ne touche aucune facture existante : seuls les paramètres et leur journal sont écrits, échéances des brouillons inchangées', async () => {
      const client = await creerClient('copie figée');
      const facture = await ok(creerFacture(client.id, { dateEmission: '01-12-2026', dateEcheance: '31-12-2026' }), 201);
      const enBase = JSON.stringify(await prisma.facture.findUniqueOrThrow({ where: { id: facture.id } }));
      try {
        for (const reglage of [{ delaiPaiementJours: 90 }, { seuilEcheancePaiementJours: 5 }, { delaiPaiementJours: 0, seuilEcheancePaiementJours: null }]) {
          const { tables } = await ecritureAdmise(() => regler(reglage), 200, `réglage ${JSON.stringify(reglage)}`);
          assert.deepEqual(tables, ['JournalAdministration', 'Parametres'], `réglage ${JSON.stringify(reglage)} : seuls les paramètres et leur journal`);
          assert.equal(JSON.stringify(await prisma.facture.findUniqueOrThrow({ where: { id: facture.id } })), enBase, `réglage ${JSON.stringify(reglage)} : brouillon non réécrit`);
        }
        assert.deepEqual(await datesEnBase(facture.id), { e: '01-12-2026', d: '31-12-2026' });
      } finally {
        await ok(regler(INSTALLATION));
      }
    });
  });
}
