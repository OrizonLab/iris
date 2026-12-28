// Lot (i), sous-lot I-2a-1 : dates du calcul des commissions, côté serveur (cadrage d'I-2a : issue #1080, commentaire 8133709552
// (version 1) et commentaire 8133946390 (version 2, qui corrige la 1) ; consigne de Claude Code du 28-12-2026 au rédacteur des
// tests, commit de code 19a7d5f9).
//
// Décisions appliquées (réponses de Nelson du 27-12-2026, commentaire 8129985425 de #1080) :
//  - Q-I-15 « Une version ou une attribution peut-elle prendre effet le jour même ? » : « Non, au plus tôt le lendemain » ; lecture
//    retenue : date d'effet au plus tôt le lendemain (jour de la société) pour une version, une attribution ou un retrait ; les
//    gardes d'I-1a (API et déclencheurs) et les formulaires d'I-1b changent ; les éléments datés du jour même enregistrés avant le
//    lot restent (règle 4 de la méthode) ; la suppression d'un élément à venir est inchangée ;
//  - Q-I-16 « À quelle date un commercial cesse-t-il d'acquérir des commissions ? » : « Fin du contrat, préavis compris » ; lecture
//    retenue : une date de fin du contrat exigée à la désactivation ou à la sortie des commerciaux d'un compte qui a eu une
//    attribution ; une réactivation retire la date.
// Cadrage d'I-2a-1 (version 1, § 2 ; version 2, B1, M2 à M4, M12, M15 ; choix par défaut de Claude Code, à confirmer) :
//  - première clôture : `Chantier.premiereClotureLe` (date seule), posée en base au premier passage à « Terminé » (jour de la
//    société à l'heure de la clôture, et non la date de fin saisie), jamais modifiée ni effacée, même à la réouverture ; lue avec
//    les autres champs du chantier (comme la date de fin), sans restriction ;
//  - fin du contrat : la désactivation n'est jamais refusée à l'administrateur ni au directeur ; celui qui désactive un compte, ou
//    lui fait quitter les commerciaux, saisit la date (préavis compris), exigée (400) quand le compte a eu une attribution avec
//    plan, en vigueur ou passée (date d'effet au plus tard ce jour), lue avant l'annulation des attributions à venir ; journalisée
//    avec le changement du compte (DROITS) ; ensuite, seul le super administrateur la modifie ; effacée quand le compte redevient
//    actif et commercial (et non au seul retour d'un des deux) ; lue par l'administration (liste des comptes), jamais par une clé.
//  Précisions de la consigne de Claude Code (comportement du code 19a7d5f9) : JJ-MM-AAAA ou AAAA-MM-JJ, tout autre format refusé
//  (400) ; un compte qui se retire lui-même des commerciaux après avoir eu un plan : 403 ; sans plan, date facultative (posée si
//  fournie) ; date envoyée hors d'une sortie : ignorée ; PATCH /api/users/:id/fin-contrat : super administrateur seul, jamais pour
//  soi (403), compte désactivé ou hors des commerciaux (sinon 400), vide refusé si le compte a eu un plan (400), journal FIN_CONTRAT.
//
// Ce que le fichier prouve, par des requêtes HTTP réelles et du SQL direct sur une base PostgreSQL jetable propre au fichier,
// chaque refus avec son texte exact et sans aucune écriture (empreinte de toute la base) :
//  - lendemain : création d'un plan, nouvelle version, attribution et retrait refusés le jour même (400, textes nouveaux),
//    admis le lendemain ; déclencheurs garder_version_plan_commercial et garder_attribution_plan_commercial (insertion du jour
//    refusée, du lendemain admise ; élément du jour enregistré avant le lot non supprimable) ; jour civil du fuseau de la société ;
//  - première clôture : posée au jour de la société par la clôture de chaque compte qui clôture, gardée à la réouverture et à la
//    reclôture, indépendante de la date de fin saisie ou corrigée ; déclencheur Chantier_premiere_cloture en SQL direct (fuseaux,
//    modification et effacement refusés, insertion) ; lue par la fiche, la liste et la clé chantiers:read ; jamais écrite par
//    PATCH /api/chantiers/:id ;
//  - fin du contrat : chaque chemin de sortie des commerciaux (désactivation, type de compte, « aussi commercial ») par chaque
//    compte qui l'emprunte, date exigée ou facultative selon le plan eu, formats, retrait par soi-même, date ignorée hors sortie,
//    effacement au retour, modification par le super administrateur seul, journal DROITS exact, lecture par GET /api/users.
// Montants : aucun dans ce sous-lot (cadrage v1, § 1 : « aucun montant calculé »).
//
// Dates : « aujourd'hui », « hier », « demain » au fuseau de la société (Europe/Paris, réglé dans before) ; un cas daté attend
// minuit s'il en est trop près (horsDuPassageDeMinuit). Les éléments du jour ou passés (version, attribution, première clôture
// d'un autre jour) sont posés en SQL direct en mode réplica (session_replication_role, SET LOCAL), les déclencheurs les refusant,
// comme le fait plans-commerciaux.test.mjs : ils figurent un élément enregistré avant le lot (règle 4) ou un jour passé.
//
// Fichier propre au lot, avec sa base jetable copiée du modèle migré (aides/base-modele.mjs). Sans TEST_DATABASE_URL, il
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test, { after, before, describe, mock } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Sous-lot I-2a-1 : dates du calcul des commissions (lendemain, première clôture d’un chantier, fin du contrat d’un commercial)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const MIGRATION = '20261228090000_dates_calcul_commissions';

// Messages exacts : textes du code du lot (src/domaines/plansCommerciaux/metier.ts, src/domaines/utilisateurs/finContrat.ts et
// comptes.ts) et des gardes existantes (http/gardes.ts, http/auth.ts).
const REFUS = {
  versionPassee: 'Une version prend effet au plus tôt demain : un plan ne change ni rétroactivement ni le jour même.',
  attributionPassee: 'Une attribution prend effet au plus tôt demain : un changement de plan n’est ni rétroactif ni du jour même.',
  versionMemeJour: 'Ce plan a déjà une version qui prend effet ce jour-là.',
  versionSuppression: 'Une version déjà en vigueur ou passée ne se supprime pas : créez une nouvelle version à partir d’une date à venir.',
  attributionSuppression: 'Une attribution déjà en vigueur ou passée ne se supprime pas : attribuez un autre plan à partir d’une date à venir.',
  finFormat: 'La date de fin du contrat est attendue au format JJ-MM-AAAA.',
  finRequise: 'Ce compte a eu un plan commercial : saisissez la date de fin de son contrat, préavis compris.',
  finSoi: 'Vous avez eu un plan commercial : un autre compte saisit la date de fin de votre contrat.',
  finCompteCommercial: 'La date de fin du contrat se saisit pour un compte désactivé ou sorti des commerciaux.',
  finSoiModification: 'La date de fin de votre propre contrat se modifie par un autre super administrateur.',
  finSoiRetour: 'Vous avez eu un plan commercial et la date de fin de votre contrat est posée : un autre compte vous rend aux commerciaux.',
  finAbsente: 'La date de fin du contrat (dateFinContrat) est attendue, ou vide pour la retirer.',
  introuvable: 'Utilisateur introuvable.',
  superAdmin: 'Accès réservé au super administrateur',
  administration: 'Accès réservé aux administrateurs',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  propreCompte: 'Vous ne pouvez pas désactiver votre propre compte.',
};
// Messages des déclencheurs de la migration du lot, au mot près (SQLSTATE P0001 de RAISE EXCEPTION).
const BASE = {
  versionLendemain: 'Une version de plan commercial prend effet au plus tôt le lendemain.',
  attributionLendemain: 'Une attribution de plan commercial prend effet au plus tôt le lendemain.',
  versionSuppression: 'Une version de plan commercial déjà en vigueur ou passée ne se supprime pas.',
  attributionSuppression: 'Une attribution de plan commercial déjà en vigueur ou passée ne se supprime pas.',
  premiereCloture: 'La date de première clôture d\'un chantier est posée par la base à sa première clôture, puis ne change plus.',
};
// Contenu minimal d'une version (structure d'I-1a ; aucun montant n'est en jeu dans ce sous-lot).
const CONTENU = { baremeStandard: [{ plafond: null, taux: 5 }], baremeReduit: [], objectifCaMensuel: 0, primeObjectifCa: 0, objectifMargeMensuel: 0, primeObjectifMarge: 0, primeSuiviAdministratif: 0 };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_i2a_dates_${randomBytes(6).toString('hex')}`;
    const maintenancePg = new URL(source);
    maintenancePg.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenancePg.toString() });
    let baseCreee = false;
    let sql = null;

    let request; let app; let prisma; let appPrisma; let jwt;
    let secours = { id: '', name: '', email: '' };
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}`;
    const comptes = {};
    let cleIntegration = '';
    const fuseauSociete = 'Europe/Paris';
    const auth = (cle) => comptes[cle].auth;
    const sa = () => auth('SA');

    const creerCompte = async (role, libelle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `i2a.${libelle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${s}@iris.test`, name: `TEST ${libelle} ${s}`, role, ...extra } });
      // Jeton sans expiration (le rôle est relu en base ; valable sous l'horloge figée en 2027).
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    const nouveauCommercial = (libelle = 'Commercial', extra = {}) => creerCompte('COMMERCIAL', libelle, extra);
    const NON_SUPER_ADMIN = ['AD', 'DIR', 'COM', 'DC', 'AC', 'AT', 'CT', 'RESP', 'TECH', 'CPT'];
    const NON_ADMINISTRATION = ['COM', 'DC', 'AC', 'AT', 'CT', 'RESP', 'TECH', 'CPT'];

    // --- Appels ---
    const appeler = (methode, chemin, corps, en = sa()) => {
      const requete = request(app)[methode](`/api${chemin}`);
      if (en) requete.set(en);
      return methode === 'get' || methode === 'delete' ? requete : requete.send(corps ?? {});
    };
    const ok = async (reponse, statut = 200) => {
      const res = await reponse;
      assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${JSON.stringify(res.body)}`);
      return res.body;
    };

    // --- Jours de la société (AAAA-MM-JJ et JJ-MM-AAAA), comptés en jours du calendrier depuis le jour civil du fuseau ---
    const jourIso = (decalage = 0, fuseau = fuseauSociete, instant = new Date()) => {
      const parties = new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
      const v = (type) => Number(parties.find((p) => p.type === type).value);
      return new Date(Date.UTC(v('year'), v('month') - 1, v('day') + decalage)).toISOString().slice(0, 10);
    };
    const fr = (iso) => iso.split('-').reverse().join('-');
    const J = (decalage = 0) => jourIso(decalage);
    const F = (decalage = 0) => fr(jourIso(decalage));
    // Une colonne DATE rendue par l'API (Prisma, minuit UTC).
    const minuit = (iso) => `${iso}T00:00:00.000Z`;
    // Un cas daté se déroule dans un même jour de la société : à moins de 90 s de minuit, il attend le jour suivant.
    const horsDuPassageDeMinuit = async () => {
      const parties = new Intl.DateTimeFormat('en-GB', { timeZone: fuseauSociete, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date());
      const v = (type) => Number(parties.find((p) => p.type === type).value);
      const reste = 86_400_000 - ((v('hour') * 60 + v('minute')) * 60 + v('second')) * 1000;
      if (reste < 90_000) await pause(reste + 2_000);
    };
    const sousHorloge = async (instant, corps) => {
      mock.timers.enable({ apis: ['Date'], now: Date.parse(instant) });
      try { return await corps(); } finally { mock.timers.reset(); }
    };

    // --- État de la base ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await sql.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`)).rows.map((t) => t.tablename);
        assert.ok(['Chantier', 'User', 'AttributionPlanCommercial', 'VersionPlanCommercial', 'JournalAdministration'].every((t) => tables.includes(t)) && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await sql.query(requeteEmpreinte)).rows.map(({ t, n, h }) => [t, `${n}:${h}`]));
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
    // Journal des droits et des paramètres : identifiants présents, puis entrées nouvelles dans leur ordre d'écriture.
    const idsJournal = async () => new Set((await sql.query('SELECT "id" FROM "JournalAdministration"')).rows.map((r) => r.id));
    const nouvellesEntrees = async (avant) => (await sql.query(`SELECT "id", "domaine", "type", "action", "cibleId", "cibleLibelle", "avant", "apres", "detail", "auteurId", "concerneSuperAdmin" FROM "JournalAdministration" ORDER BY "createdAt", "id"`)).rows
      .filter((e) => !avant.has(e.id)).map(({ id, ...reste }) => reste);
    const entreesDroits = async (avant) => (await nouvellesEntrees(avant)).filter((e) => e.domaine === 'DROITS');
    // Entrée du journal d'un changement de droits d'un compte (comptes.ts, journaliserDroitsCompte).
    const entreeDroits = (action, cibleCompte, auteur, avant, apres, concerneSuperAdmin = false) => ({
      domaine: 'DROITS', type: 'COMPTE', action, cibleId: cibleCompte.id, cibleLibelle: `${cibleCompte.name} (${cibleCompte.email})`, avant, apres,
      detail: null, auteurId: auteur.id, concerneSuperAdmin,
    });
    // Requête SQL dans une transaction annulée : rend l'erreur (code, message) ou null si admise.
    const essai = async (texte, params = []) => {
      await sql.query('BEGIN');
      try {
        await sql.query(texte, params);
        return null;
      } catch (erreur) {
        return { code: erreur.code, message: erreur.message };
      } finally {
        await sql.query('ROLLBACK');
      }
    };
    // Écrit en mode réplica (déclencheurs muets) : élément du jour enregistré avant le lot, ou jour passé.
    const enReplica = async (...requetes) => {
      await sql.query('BEGIN');
      try {
        await sql.query('SET LOCAL session_replication_role = replica');
        for (const [texte, params] of requetes) await sql.query(texte, params ?? []);
        await sql.query('COMMIT');
      } catch (erreur) {
        await sql.query('ROLLBACK');
        throw erreur;
      }
    };
    const poserVersion = async (planId, jour) => {
      const id = randomUUID();
      await enReplica([`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "createdById") VALUES ($1, $2, $3::date, '[]', '[]', $4)`, [id, planId, jour, secours.id]]);
      return id;
    };
    const poserAttribution = async (commercialId, planId, jour) => {
      const id = randomUUID();
      await enReplica([`INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, $4::date, $5)`, [id, commercialId, planId, jour, secours.id]]);
      return id;
    };
    const attributionsEnBase = async (commercialId) => (await sql.query(`SELECT to_char("dateEffet", 'YYYY-MM-DD') AS d, "planId" AS p FROM "AttributionPlanCommercial" WHERE "commercialId" = $1 ORDER BY "dateEffet"`, [commercialId])).rows
      .map((r) => [r.d, r.p]);
    const compteEnBase = async (id) => (await sql.query(`SELECT "role", "estCommercial", "actif", to_char("dateFinContrat", 'YYYY-MM-DD') AS "fin" FROM "User" WHERE "id" = $1`, [id])).rows[0];
    const clotureEnBase = async (id) => (await sql.query(`SELECT "statut", to_char("premiereClotureLe", 'YYYY-MM-DD') AS "cloture", to_char("dateFin", 'YYYY-MM-DD') AS "fin" FROM "Chantier" WHERE "id" = $1`, [id])).rows[0];

    // --- Écritures, par le super administrateur ---
    const nomPlan = (quoi = 'Plan') => `TEST ${quoi} ${suffixe()}`;
    const creerPlan = async ({ nom = nomPlan(), dateEffet = F(1) } = {}) => ok(appeler('post', '/plans-commerciaux', { nom, version: { dateEffet, ...CONTENU } }), 201);
    const attribuer = (commercialId, planId, dateEffet, en = sa()) => appeler('post', '/plans-commerciaux/attributions', { commercialId, planId, dateEffet }, en);
    // Commercial qui a eu un plan : attribution avec plan, posée au jour dit (aujourd'hui : enregistrée avant le lot ; passée).
    let planCommun = null;
    const plan = async () => (planCommun ??= await creerPlan({ nom: nomPlan('Plan commun') }));
    const avecPlanEu = async (compte, jour = J(0)) => { await poserAttribution(compte.id, (await plan()).id, jour); return compte; };
    const desactiver = (compte, corps = {}, en = sa()) => appeler('patch', `/users/${compte.id}/actif`, { actif: false, ...corps }, en);
    const reactiver = (compte, corps = {}, en = sa()) => appeler('patch', `/users/${compte.id}/actif`, { actif: true, ...corps }, en);
    const changerType = (compte, role, corps = {}, en = sa()) => appeler('patch', `/users/${compte.id}/role`, { role, ...corps }, en);
    const marque = (compte, estCommercial, corps = {}, en = sa()) => appeler('patch', `/users/${compte.id}/est-commercial`, { estCommercial, ...corps }, en);
    const modifierFin = (compte, corps, en = sa()) => appeler('patch', `/users/${compte.id}/fin-contrat`, corps, en);
    const reponseCompte = (compte, champs) => ({ id: compte.id, name: compte.name, email: compte.email, role: compte.role, estCommercial: compte.estCommercial, accesFinance: false, permissions: [], actif: compte.actif, dateFinContrat: null, ...champs });
    const cleTousScopes = async () => {
      if (cleIntegration) return cleIntegration;
      const { scopes } = await ok(appeler('get', '/admin/api-scopes'));
      const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST Clé I2a ${suffixe()}`, scopes }), 201);
      assert.match(cle.apiKey, /^iris_/);
      cleIntegration = cle.apiKey;
      return cleIntegration;
    };
    const nouveauChantier = async (extra = {}) => prisma.chantier.create({ data: {
      nom: `TEST Chantier I2a ${suffixe()}`, client: 'TEST Client I2a', dateDebut: new Date('2026-09-01T00:00:00.000Z'), budgetGlobalVendu: 1000,
      responsableId: comptes.CT.id, ...extra,
    } });
    const statut = (chantier, valeur, en = sa()) => appeler('patch', `/chantiers/${chantier.id}/statut`, { statut: valeur }, en);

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
      sql = new pg.Client({ connectionString: cible.toString() });
      await sql.connect();
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, email: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      comptes.SA = { ...secours, auth: entete(jwt.sign({ id: secours.id }, process.env.JWT_SECRET)) };
      comptes.SA2 = await creerCompte('SUPERADMIN', 'SA2');
      comptes.AD = await creerCompte('ADMIN', 'AD');
      for (const [cle, role] of [['DIR', 'DIRECTEUR'], ['RESP', 'RESPONSABLE'], ['CT', 'CONDUCTEUR_TRAVAUX'], ['TECH', 'TECHNICIEN'], ['AT', 'ASSISTANTE_TECHNIQUE'], ['COM', 'COMMERCIAL'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE']]) {
        comptes[cle] = await creerCompte(role, cle);
      }
      // Société au fuseau d'installation, réglé explicitement (ligne de la société créée par l'API).
      await ok(appeler('put', '/company', { fuseauHoraire: fuseauSociete }));
    });

    after(async () => {
      mock.timers.reset();
      await sql?.end().catch(() => {});
      await prisma?.$disconnect().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      try {
        if (baseCreee) {
          for (let essaiDrop = 1; ; essaiDrop += 1) {
            try { await administrationPg.query(`DROP DATABASE IF EXISTS "${nomBase}" WITH (FORCE)`); break; } catch (erreur) {
              if (essaiDrop >= 5) throw erreur;
              await pause(500 * essaiDrop);
            }
          }
        }
      } finally {
        await administrationPg.end().catch(() => {});
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Migration
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage v2, M12 : « nouvelle migration (CREATE OR REPLACE FUNCTION, la migration d'I-1a inchangée) ». Écarte : une colonne
    // DATETIME (un instant, et non un jour) ; une colonne NOT NULL ou avec une valeur par défaut (une reprise des comptes ou des
    // chantiers existants, règle 4) ; un déclencheur de première clôture absent ou posé après l'écriture (AFTER) ; une colonne
    // remplie sur une installation neuve.
    test('migration 20261228090000_dates_calcul_commissions : colonnes Chantier.premiereClotureLe et User.dateFinContrat en date seule, facultatives, sans valeur par défaut ni reprise ; déclencheur Chantier_premiere_cloture avant l’insertion et la mise à jour', async () => {
      const { rows } = await sql.query(`SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = $1`, [MIGRATION]);
      assert.equal(rows.length, 1, 'migration du lot enregistrée');
      assert.ok(rows[0].finished_at && !rows[0].rolled_back_at, 'migration terminée, sans retour arrière');
      const colonnes = (await sql.query(`SELECT table_name AS t, column_name AS c, data_type AS d, is_nullable AS n, column_default AS v FROM information_schema.columns
        WHERE table_schema = 'public' AND ((table_name = 'Chantier' AND column_name = 'premiereClotureLe') OR (table_name = 'User' AND column_name = 'dateFinContrat')) ORDER BY 1`)).rows;
      assert.deepEqual(colonnes.map((c) => [c.t, c.c, c.d, c.n, c.v]), [['Chantier', 'premiereClotureLe', 'date', 'YES', null], ['User', 'dateFinContrat', 'date', 'YES', null]]);
      const declencheur = (await sql.query(`SELECT tgname AS n, tgtype AS t FROM pg_trigger WHERE tgrelid = '"Chantier"'::regclass AND tgname = 'Chantier_premiere_cloture' AND NOT tgisinternal`)).rows;
      assert.equal(declencheur.length, 1, 'déclencheur Chantier_premiere_cloture posé');
      // tgtype : bit 0 ligne, bit 1 BEFORE, bit 2 INSERT, bit 4 UPDATE (pg_trigger) ; 1 + 2 + 4 + 16 = 23.
      assert.equal(declencheur[0].t & 23, 23, 'BEFORE INSERT OR UPDATE, pour chaque ligne');
      assert.equal((await sql.query(`SELECT count(*)::int AS n FROM "User" WHERE "dateFinContrat" IS NOT NULL`)).rows[0].n, 0, 'aucune date de fin du contrat posée');
      assert.equal((await sql.query(`SELECT count(*)::int AS n FROM "Chantier" WHERE "premiereClotureLe" IS NOT NULL`)).rows[0].n, 0, 'aucune première clôture posée');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // 1. Date d'effet au plus tôt le lendemain (Q-I-15, « Non, au plus tôt le lendemain »)
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage v1, § 2.1 : « une version, une attribution ou un retrait prend effet au plus tôt le lendemain du jour de la société ;
    // API (400, message nouveau) ». Écarte : le jour même encore admis (garde « < jour » d'I-1a) ; le lendemain refusé (garde
    // « <= lendemain ») ; l'ancien texte (« ne prend pas effet à une date passée ») ; une règle propre au format JJ-MM-AAAA (le
    // jour écrit AAAA-MM-JJ passerait) ; une écriture faite avant le refus.
    test('création d’un plan : première version datée du jour refusée (400, « au plus tôt demain ») sans écriture, au format JJ-MM-AAAA comme AAAA-MM-JJ, comme la veille ; datée du lendemain, admise', async () => {
      await horsDuPassageDeMinuit();
      const creer = (dateEffet) => appeler('post', '/plans-commerciaux', { nom: nomPlan('Lendemain'), version: { dateEffet, ...CONTENU } });
      for (const dateEffet of [F(0), J(0), F(-1)]) {
        await sansEcriture(() => creer(dateEffet), 400, REFUS.versionPassee, `première version du ${dateEffet}`);
      }
      const cree = await ok(creer(F(1)), 201);
      assert.deepEqual(cree.versions.map((v) => v.dateEffet), [J(1)], 'première version au lendemain');
      assert.deepEqual((await sql.query(`SELECT to_char("dateEffet", 'YYYY-MM-DD') AS d FROM "VersionPlanCommercial" WHERE "planId" = $1`, [cree.id])).rows, [{ d: J(1) }]);
    });

    // Écarte : une nouvelle version du jour admise ; le lendemain refusé par la règle de date (il ne l'est que parce que la
    // première version y est déjà : 409, et non 400).
    test('nouvelle version : datée du jour refusée (400) sans écriture ; datée du lendemain, refusée seulement parce qu’une version y prend déjà effet (409) ; au surlendemain, admise', async () => {
      await horsDuPassageDeMinuit();
      const cree = await creerPlan();
      const versionAu = (dateEffet) => appeler('post', `/plans-commerciaux/${cree.id}/versions`, { dateEffet, ...CONTENU });
      await sansEcriture(() => versionAu(F(0)), 400, REFUS.versionPassee, 'nouvelle version du jour');
      await sansEcriture(() => versionAu(J(0)), 400, REFUS.versionPassee, 'nouvelle version du jour (AAAA-MM-JJ)');
      await sansEcriture(() => versionAu(F(1)), 409, REFUS.versionMemeJour, 'nouvelle version le jour de la première');
      const relu = await ok(versionAu(F(2)), 201);
      assert.deepEqual(relu.versions.map((v) => v.dateEffet).sort(), [J(1), J(2)]);
    });

    // Cadrage v1, § 2.1 : « une version, une attribution ou un retrait ». Écarte : un retrait (sans plan) du jour admis, la règle
    // ne visant que les attributions avec plan ; une attribution du jour admise ; le lendemain refusé.
    test('attribution et retrait : datés du jour refusés (400, « au plus tôt demain ») sans écriture ; datés du lendemain et du surlendemain, admis', async () => {
      await horsDuPassageDeMinuit();
      const com = await nouveauCommercial('COM lendemain');
      const p = await creerPlan();
      await sansEcriture(() => attribuer(com.id, p.id, F(0)), 400, REFUS.attributionPassee, 'attribution du jour');
      await sansEcriture(() => attribuer(com.id, p.id, J(0)), 400, REFUS.attributionPassee, 'attribution du jour (AAAA-MM-JJ)');
      await sansEcriture(() => attribuer(com.id, null, F(0)), 400, REFUS.attributionPassee, 'retrait du jour');
      await sansEcriture(() => attribuer(com.id, '', F(0)), 400, REFUS.attributionPassee, 'retrait du jour (plan vide)');
      await sansEcriture(() => attribuer(com.id, p.id, F(-1)), 400, REFUS.attributionPassee, 'attribution de la veille');
      assert.equal((await ok(attribuer(com.id, p.id, F(1)), 201)).dateEffet, J(1));
      assert.equal((await ok(attribuer(com.id, null, F(2)), 201)).dateEffet, J(2));
      assert.deepEqual(await attributionsEnBase(com.id), [[J(1), p.id], [J(2), null]]);
    });

    // Cadrage v1, § 2.1 : « déclencheurs d'I-1a (dateEffet > jour_plans_commerciaux()) » ; v2, M12 : la migration redéfinit les
    // fonctions. Écarte : une garde en base restée à « < jour » (la base admettrait ce que l'API refuse) ; un message de la base
    // resté à l'ancien texte ; une garde qui refuserait aussi le lendemain ; une suppression d'un élément du jour devenue possible.
    test('garde garder_version_plan_commercial en SQL direct : insertion d’une version du jour ou de la veille refusée (« … au plus tôt le lendemain »), du lendemain admise ; une version du jour enregistrée avant le lot reste, et ne se supprime ni en base ni par l’API (409)', async () => {
      await horsDuPassageDeMinuit();
      const p = await creerPlan({ dateEffet: F(3) });
      const inserer = (jour) => essai(`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "createdById") VALUES ($1, $2, $3::date, '[]', '[]', $4)`, [randomUUID(), p.id, jour, secours.id]);
      for (const jour of [J(0), J(-1)]) {
        assert.deepEqual(await inserer(jour), { code: 'P0001', message: BASE.versionLendemain }, `insertion du ${jour}`);
      }
      assert.equal(await inserer(J(1)), null, 'insertion du lendemain admise');
      // Version du jour enregistrée avant le lot (règle 4) : elle reste, en vigueur, et ne se supprime pas.
      const duJour = await poserVersion(p.id, J(0));
      assert.deepEqual(await essai(`DELETE FROM "VersionPlanCommercial" WHERE "id" = $1`, [duJour]), { code: 'P0001', message: BASE.versionSuppression }, 'suppression en base de la version du jour');
      await sansEcriture(() => appeler('delete', `/plans-commerciaux/${p.id}/versions/${duJour}`), 409, REFUS.versionSuppression, 'suppression par l’API de la version du jour');
      const lu = (await ok(appeler('get', '/plans-commerciaux'))).plans.find((x) => x.id === p.id);
      assert.deepEqual(lu.versions.map((v) => v.dateEffet).sort(), [J(0), J(3)], 'la version du jour reste');
      // La suppression d'une version à venir (non première) est inchangée.
      const aVenir = (await ok(appeler('post', `/plans-commerciaux/${p.id}/versions`, { dateEffet: F(5), ...CONTENU }), 201)).versions.find((v) => v.dateEffet === J(5));
      await ok(appeler('delete', `/plans-commerciaux/${p.id}/versions/${aVenir.id}`));
    });

    test('garde garder_attribution_plan_commercial en SQL direct : insertion d’une attribution ou d’un retrait du jour ou de la veille refusée (« … au plus tôt le lendemain »), du lendemain admise ; une attribution du jour enregistrée avant le lot reste, et ne se supprime ni en base ni par l’API (409)', async () => {
      await horsDuPassageDeMinuit();
      const com = await nouveauCommercial('COM garde');
      const p = await creerPlan();
      await poserVersion(p.id, J(-5));
      const inserer = (planId, jour) => essai(`INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, $4::date, $5)`, [randomUUID(), com.id, planId, jour, secours.id]);
      for (const [planId, jour, quoi] of [[p.id, J(0), 'attribution du jour'], [null, J(0), 'retrait du jour'], [p.id, J(-1), 'attribution de la veille'], [null, J(-1), 'retrait de la veille']]) {
        assert.deepEqual(await inserer(planId, jour), { code: 'P0001', message: BASE.attributionLendemain }, quoi);
      }
      assert.equal(await inserer(p.id, J(1)), null, 'attribution du lendemain admise');
      assert.equal(await inserer(null, J(1)), null, 'retrait du lendemain admis');
      const duJour = await poserAttribution(com.id, p.id, J(0));
      assert.deepEqual(await essai(`DELETE FROM "AttributionPlanCommercial" WHERE "id" = $1`, [duJour]), { code: 'P0001', message: BASE.attributionSuppression }, 'suppression en base de l’attribution du jour');
      await sansEcriture(() => appeler('delete', `/plans-commerciaux/attributions/${duJour}`), 409, REFUS.attributionSuppression, 'suppression par l’API de l’attribution du jour');
      // « Mon plan » la lit en vigueur.
      const moi = await ok(appeler('get', '/plans-commerciaux/mon-plan', undefined, com.auth));
      assert.deepEqual(moi.attribution, { dateEffet: J(0), plan: { id: p.id, nom: p.nom } }, 'l’attribution du jour enregistrée avant le lot reste en vigueur');
      // La suppression d'une attribution à venir est inchangée.
      const aVenir = await ok(attribuer(com.id, null, F(4)), 201);
      await ok(appeler('delete', `/plans-commerciaux/attributions/${aVenir.id}`), 204);
      assert.deepEqual(await attributionsEnBase(com.id), [[J(0), p.id]]);
    });

    // Horloge du processus figée (mock.timers sur Date seulement), à des instants de 2027 que la base, qui lit l'heure réelle,
    // tient pour à venir : seule la règle de l'API est en jeu.
    //  - 15-01-2027 09:30 UTC = 14-01-2027 23:30 à Tahiti (UTC−10), 15-01-2027 10:30 à Paris ;
    //  - 15-01-2027 12:30 UTC = 16-01-2027 00:30 à Wallis (UTC+12), 15-01-2027 13:30 à Paris.
    // Écarte : le lendemain compté depuis le jour UTC (à Tahiti, le 15-01 serait refusé ; à Wallis, le 16-01 serait admis) ou
    // depuis le jour de Paris (à Tahiti, le 15-01 serait refusé ; à Wallis, le 16-01 serait admis).
    test('jour de la société : le lendemain se compte depuis le jour civil du fuseau de la société (Tahiti : le jour UTC, lendemain du jour de Tahiti, admis ; Wallis : son lendemain UTC, jour de Wallis, refusé)', async () => {
      const com = await nouveauCommercial('COM fuseau');
      try {
        await ok(appeler('put', '/company', { fuseauHoraire: 'Pacific/Tahiti' }));
        await sousHorloge('2027-01-15T09:30:00.000Z', async () => {
          assert.equal((await ok(appeler('get', '/plans-commerciaux'))).jour, '2027-01-14');
          await sansEcriture(() => appeler('post', '/plans-commerciaux', { nom: nomPlan('Tahiti'), version: { dateEffet: '14-01-2027', ...CONTENU } }), 400, REFUS.versionPassee, 'jour de Tahiti');
          const p = await creerPlan({ dateEffet: '15-01-2027' });
          assert.equal(p.versions[0].dateEffet, '2027-01-15', 'lendemain du jour de Tahiti, jour UTC et jour de Paris');
          await sansEcriture(() => attribuer(com.id, p.id, '14-01-2027'), 400, REFUS.attributionPassee, 'attribution le jour de Tahiti');
          assert.equal((await ok(attribuer(com.id, p.id, '15-01-2027'), 201)).dateEffet, '2027-01-15');
        });
        await ok(appeler('put', '/company', { fuseauHoraire: 'Pacific/Wallis' }));
        await sousHorloge('2027-01-15T12:30:00.000Z', async () => {
          assert.equal((await ok(appeler('get', '/plans-commerciaux'))).jour, '2027-01-16');
          await sansEcriture(() => appeler('post', '/plans-commerciaux', { nom: nomPlan('Wallis'), version: { dateEffet: '16-01-2027', ...CONTENU } }), 400, REFUS.versionPassee, 'jour de Wallis, lendemain UTC et de Paris');
          const p = await creerPlan({ dateEffet: '17-01-2027' });
          await sansEcriture(() => appeler('post', `/plans-commerciaux/${p.id}/versions`, { dateEffet: '16-01-2027', ...CONTENU }), 400, REFUS.versionPassee, 'version le jour de Wallis');
          await sansEcriture(() => attribuer(com.id, null, '16-01-2027'), 400, REFUS.attributionPassee, 'retrait le jour de Wallis');
        });
      } finally {
        await ok(appeler('put', '/company', { fuseauHoraire: fuseauSociete }));
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // 2. Date de première clôture d'un chantier (règle 3 du cadrage ; cadrage d'I-2a-1, v1 § 2.2, v2 M15)
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage v1, § 2.2 : « posée en base au premier passage à « Terminé » (jour de la société à l'heure de la clôture, et non
    // la date de fin saisie) » ; v2, M15 : « lue avec les autres champs du chantier (comme la date de fin), sans restriction ».
    // Écarte : la date de fin saisie (15-11-2026) prise pour la première clôture ; une date posée en UTC ou en instant ; une
    // réponse, une fiche ou une liste qui ne la rendraient pas ; une date de fin réécrite par la clôture.
    test('première clôture par l’API : PATCH …/statut « Terminé » pose premiereClotureLe au jour de la société, et non la date de fin saisie ; la réponse, la fiche et la liste la rendent ; un chantier sans date de fin reçoit les deux au même jour', async () => {
      await horsDuPassageDeMinuit();
      const date = await nouveauChantier({ dateFin: new Date('2026-11-15T00:00:00.000Z') });
      assert.deepEqual(await clotureEnBase(date.id), { statut: 'EN_COURS', cloture: null, fin: '2026-11-15' }, 'chantier en cours : aucune première clôture');
      const reponse = await ok(statut(date, 'TERMINE'));
      assert.equal(reponse.premiereClotureLe, minuit(J(0)), 'réponse de la clôture');
      assert.deepEqual(await clotureEnBase(date.id), { statut: 'TERMINE', cloture: J(0), fin: '2026-11-15' }, 'jour de la clôture, la date de fin saisie gardée');
      assert.equal((await ok(appeler('get', `/chantiers/${date.id}`))).premiereClotureLe, minuit(J(0)), 'fiche');
      assert.equal((await ok(appeler('get', '/chantiers'))).find((c) => c.id === date.id)?.premiereClotureLe, minuit(J(0)), 'liste');
      const sansDate = await nouveauChantier();
      await ok(statut(sansDate, 'TERMINE'));
      assert.deepEqual(await clotureEnBase(sansDate.id), { statut: 'TERMINE', cloture: J(0), fin: J(0) });
    });

    // Règle 3 du cadrage, adoptée le 27-12-2026 : « comptée une fois, à la première clôture (réouverture, date corrigée : sans
    // effet) ». Le chantier est d'abord figuré clos un autre jour (première clôture posée il y a 40 jours, en mode réplica, puis
    // rouvert), pour que la reclôture du jour soit distinguable. Écarte : une date reposée à chaque clôture (elle deviendrait le
    // jour même) ; une date effacée à la réouverture ; une date qui suit la date de fin corrigée.
    test('réouverture et reclôture : la première clôture reste celle posée, même reclos un autre jour ; la date de fin corrigée ensuite ne la change pas', async () => {
      await horsDuPassageDeMinuit();
      const chantier = await nouveauChantier();
      await ok(statut(chantier, 'TERMINE'));
      await ok(statut(chantier, 'EN_COURS'));
      assert.deepEqual(await clotureEnBase(chantier.id), { statut: 'EN_COURS', cloture: J(0), fin: J(0) }, 'gardée à la réouverture');
      await enReplica([`UPDATE "Chantier" SET "premiereClotureLe" = $2::date WHERE "id" = $1`, [chantier.id, J(-40)]]);
      const reponse = await ok(statut(chantier, 'TERMINE'));
      assert.equal(reponse.premiereClotureLe, minuit(J(-40)), 'reclôture : la première clôture reste');
      assert.equal((await clotureEnBase(chantier.id)).cloture, J(-40));
      await ok(appeler('patch', `/chantiers/${chantier.id}`, { dateFin: '15-11-2026' }));
      assert.deepEqual(await clotureEnBase(chantier.id), { statut: 'TERMINE', cloture: J(-40), fin: '2026-11-15' }, 'date de fin corrigée : sans effet');
      await ok(statut(chantier, 'EN_COURS'));
      await ok(statut(chantier, 'TERMINE'));
      assert.equal((await clotureEnBase(chantier.id)).cloture, J(-40), 'seconde réouverture et reclôture : sans effet');
    });

    // La règle ne dépend pas de qui clôture (déclencheur en base). Écarte : une date posée par la seule route de l'administration.
    test('première clôture posée au même jour quel que soit le compte qui clôture : super administrateur, administrateur, directeur, conducteur titulaire', async () => {
      await horsDuPassageDeMinuit();
      for (const cle of ['SA', 'AD', 'DIR', 'CT']) {
        const chantier = await nouveauChantier();
        await ok(statut(chantier, 'TERMINE', auth(cle)));
        assert.equal((await clotureEnBase(chantier.id)).cloture, J(0), cle);
      }
    });

    // Cadrage v1, § 2.2 (déclencheur, « jamais modifiée ni effacée, même à la réouverture ») ; migration : « À l'insertion, une
    // valeur fournie est gardée (restauration d'une sauvegarde) ». Fuseaux UTC+14 et UTC−11 : à toute heure, l'un au moins n'a pas
    // le jour UTC (audit des droits de #1081, T2). Écarte : un jour lu en UTC ou au fuseau du serveur PostgreSQL ; une date
    // modifiable ou effaçable en SQL direct ; une date reposée à la reclôture ; une date posée à un chantier inséré en cours ;
    // une valeur fournie à l'insertion écrasée ; un chantier clos avant le lot (sans date) qui en recevrait une sans être rouvert.
    test('garde Chantier_premiere_cloture en SQL direct : premier passage à « Terminé » au jour de la société (UTC+14, UTC−11) ; modification et effacement refusés ; gardée à la réouverture ; insertion : valeur fournie gardée, chantier inséré « Terminé » sans valeur posé, en cours laissé vide ; chantier clos avant le lot laissé vide', async () => {
      await horsDuPassageDeMinuit();
      const inserer = async (statutInitial, valeur = null) => {
        const id = randomUUID();
        await sql.query(`INSERT INTO "Chantier" ("id", "nom", "client", "dateDebut", "budgetGlobalVendu", "statut", "premiereClotureLe", "updatedAt") VALUES ($1, $2, 'TEST Client I2a', '2026-09-01', 1000, $3, $4::date, now())`,
          [id, `TEST Chantier SQL ${suffixe()}`, statutInitial, valeur]);
        return id;
      };
      const lire = async (id) => (await sql.query(`SELECT to_char("premiereClotureLe", 'YYYY-MM-DD') AS d FROM "Chantier" WHERE "id" = $1`, [id])).rows[0].d;
      try {
        const jourUtc = new Date().toISOString().slice(0, 10);
        const fuseaux = ['Pacific/Kiritimati', 'Pacific/Pago_Pago'];
        assert.ok(fuseaux.some((fuseau) => jourIso(0, fuseau) !== jourUtc), 'témoin : un fuseau au moins a un autre jour que le jour UTC');
        for (const fuseau of fuseaux) {
          await sql.query(`UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = 'singleton'`, [fuseau]);
          const id = await inserer('EN_COURS');
          const avantLecture = jourIso(0, fuseau);
          await sql.query(`UPDATE "Chantier" SET "statut" = 'TERMINE' WHERE "id" = $1`, [id]);
          assert.ok([avantLecture, jourIso(0, fuseau)].includes(await lire(id)), `${fuseau} : jour de la société`);
          const inseree = await inserer('TERMINE');
          assert.ok([avantLecture, jourIso(0, fuseau)].includes(await lire(inseree)), `${fuseau} : chantier inséré « Terminé »`);
        }
      } finally {
        await sql.query(`UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = 'singleton'`, [fuseauSociete]);
      }
      const id = await inserer('EN_COURS');
      assert.equal(await lire(id), null, 'chantier inséré en cours : vide');
      await sql.query(`UPDATE "Chantier" SET "nom" = "nom" || ' (renommé)' WHERE "id" = $1`, [id]);
      assert.equal(await lire(id), null, 'autre écriture d’un chantier en cours : vide');
      assert.deepEqual(await essai(`UPDATE "Chantier" SET "premiereClotureLe" = $2::date WHERE "id" = $1`, [id, J(-3)]), { code: 'P0001', message: BASE.premiereCloture }, 'date posée à la main sur un chantier en cours');
      assert.deepEqual(await essai(`UPDATE "Chantier" SET "statut" = 'TERMINE', "premiereClotureLe" = $2::date WHERE "id" = $1`, [id, J(-3)]), { code: 'P0001', message: BASE.premiereCloture }, 'date fournie avec la clôture');
      await sql.query(`UPDATE "Chantier" SET "statut" = 'TERMINE' WHERE "id" = $1`, [id]);
      assert.equal(await lire(id), J(0));
      for (const [valeur, quoi] of [[J(-3), 'modifiée'], [J(5), 'reportée'], [null, 'effacée']]) {
        assert.deepEqual(await essai(`UPDATE "Chantier" SET "premiereClotureLe" = $2::date WHERE "id" = $1`, [id, valeur]), { code: 'P0001', message: BASE.premiereCloture }, quoi);
      }
      await sql.query(`UPDATE "Chantier" SET "statut" = 'EN_COURS' WHERE "id" = $1`, [id]);
      assert.equal(await lire(id), J(0), 'gardée à la réouverture');
      await enReplica([`UPDATE "Chantier" SET "premiereClotureLe" = $2::date WHERE "id" = $1`, [id, J(-12)]]);
      await sql.query(`UPDATE "Chantier" SET "statut" = 'TERMINE' WHERE "id" = $1`, [id]);
      assert.equal(await lire(id), J(-12), 'reclôture : la première clôture reste');
      // Insertion : une valeur fournie est gardée, quel que soit le statut.
      assert.equal(await lire(await inserer('TERMINE', '2026-03-03')), '2026-03-03', 'chantier inséré « Terminé » avec sa date');
      assert.equal(await lire(await inserer('EN_COURS', '2026-04-04')), '2026-04-04', 'chantier inséré en cours avec une date');
      // Chantier clos avant le lot : « Terminé » sans date (posé en mode réplica) ; une écriture qui le laisse « Terminé » ne
      // lui en donne pas (le calcul retiendra sa date de fin, sans reprise : règle 4).
      const avantLot = randomUUID();
      await enReplica([`INSERT INTO "Chantier" ("id", "nom", "client", "dateDebut", "dateFin", "budgetGlobalVendu", "statut", "updatedAt") VALUES ($1, 'TEST Chantier clos avant le lot', 'TEST Client I2a', '2026-01-05', '2026-02-10', 1000, 'TERMINE', now())`, [avantLot]]);
      await sql.query(`UPDATE "Chantier" SET "nom" = "nom" || ' (renommé)' WHERE "id" = $1`, [avantLot]);
      await sql.query(`UPDATE "Chantier" SET "statut" = 'TERMINE' WHERE "id" = $1`, [avantLot]);
      assert.equal(await lire(avantLot), null, 'clos avant le lot : reste vide');
    });

    // Cadrage v2, M15 : « lue avec les autres champs du chantier (comme la date de fin), sans restriction ». Écarte : un champ
    // réservé à l'administration ; un champ absent de la lecture par clé chantiers:read ; un champ écrit par la modification de
    // la fiche (le corps qui le porte est ignoré, comme tout champ non prévu).
    test('premiereClotureLe lue avec la date de fin : fiche et liste du conducteur titulaire, lecture par clé chantiers:read (GET /api/v1/chantiers) ; PATCH /api/chantiers/:id ne l’écrit pas (champ ignoré)', async () => {
      await horsDuPassageDeMinuit();
      const chantier = await nouveauChantier();
      await ok(statut(chantier, 'TERMINE'));
      const fiche = await ok(appeler('get', `/chantiers/${chantier.id}`, undefined, auth('CT')));
      assert.deepEqual([fiche.premiereClotureLe, fiche.dateFin], [minuit(J(0)), minuit(J(0))], 'fiche du conducteur titulaire');
      const ligne = (await ok(appeler('get', '/chantiers', undefined, auth('CT')))).find((c) => c.id === chantier.id);
      assert.equal(ligne?.premiereClotureLe, minuit(J(0)), 'liste du conducteur titulaire');
      const cle = await cleTousScopes();
      const parCle = (await ok(appeler('get', '/v1/chantiers', undefined, entete(cle)))).find((c) => c.id === chantier.id);
      assert.deepEqual([parCle?.premiereClotureLe, parCle?.dateFin], [minuit(J(0)), minuit(J(0))], 'lecture par clé');
      const enCours = await nouveauChantier();
      assert.equal((await ok(appeler('get', `/chantiers/${enCours.id}`))).premiereClotureLe, null, 'chantier en cours : clé présente, vide');
      await ok(appeler('patch', `/chantiers/${enCours.id}`, { premiereClotureLe: '01-01-2026', nom: `TEST Chantier renommé ${suffixe()}` }));
      assert.equal((await clotureEnBase(enCours.id)).cloture, null, 'PATCH de la fiche : champ ignoré');
      await ok(appeler('patch', `/chantiers/${chantier.id}`, { premiereClotureLe: '01-01-2026' }));
      assert.equal((await clotureEnBase(chantier.id)).cloture, J(0), 'PATCH de la fiche d’un chantier clos : champ ignoré');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // 3. Date de fin du contrat d'un commercial (Q-I-16, « Fin du contrat, préavis compris »)
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage v2, B1 : « Lue par l'administration (liste des comptes), jamais par une clé ». Écarte : une clé absente pour un
    // compte sans date (au lieu de null) ; une date rendue en instant (…T00:00:00.000Z) ou en JJ-MM-AAAA ; une lecture ouverte
    // hors de l'administration ou par une clé d'intégration ; une route /api/v1 des comptes.
    test('GET /api/users rend dateFinContrat (AAAA-MM-JJ, ou null) pour chaque compte, au super administrateur, à l’administrateur et au directeur ; 403 aux autres types ; 401 par clé d’intégration ; aucune route /api/v1/users', async () => {
      await horsDuPassageDeMinuit();
      const com = await nouveauCommercial('COM liste');
      await ok(desactiver(com, { dateFinContrat: '31-01-2027' }));
      for (const cle of ['SA', 'AD', 'DIR']) {
        const liste = await ok(appeler('get', '/users', undefined, auth(cle)));
        assert.ok(liste.every((u) => Object.hasOwn(u, 'dateFinContrat')), `${cle} : clé présente pour chaque compte`);
        assert.equal(liste.find((u) => u.id === com.id)?.dateFinContrat, '2027-01-31', `${cle} : date du compte désactivé`);
        assert.equal(liste.find((u) => u.id === comptes.CT.id)?.dateFinContrat, null, `${cle} : compte sans date`);
      }
      for (const cle of NON_ADMINISTRATION) await sansEcriture(() => appeler('get', '/users', undefined, auth(cle)), 403, REFUS.administration, cle);
      const cle = await cleTousScopes();
      await sansEcriture(() => appeler('get', '/users', undefined, entete(cle)), 401, REFUS.session, 'clé d’intégration');
      await sansEcriture(() => appeler('get', '/v1/users', undefined, entete(cle)), 404, undefined, 'clé sur /api/v1/users');
    });

    // Cadrage v2, B1 et M2 : « la désactivation n'est jamais refusée à l'administrateur ni au directeur » ; date « exigée (400)
    // quand le compte a eu une attribution avec plan, en vigueur ou passée (date d'effet au plus tard ce jour) » ; « journalisée
    // avec le changement du compte (DROITS) » ; v1 : « elle peut être passée ou à venir ». Trois comptes : attribution du jour
    // enregistrée avant le lot (borne « au plus tard ce jour »), attribution passée remplacée par un retrait en vigueur (le
    // compte « a eu » un plan sans en avoir aujourd'hui), attribution passée avec une attribution à venir. Écarte : une
    // désactivation refusée (403) à l'administrateur ou au directeur (version 1 du cadrage, corrigée) ; une date facultative ;
    // un refus qui laisserait la désactivation ou l'annulation des attributions à venir écrites ; une date non posée, posée à
    // la mauvaise valeur (format inversé, décalage d'un jour) ou absente du journal ; une date à venir ou passée refusée.
    test('désactivation d’un commercial qui a eu un plan (attribution du jour, passée remplacée par un retrait, ou passée avec une attribution à venir) : sans date 400 sans écriture ; avec la date, passée ou à venir, au format JJ-MM-AAAA ou AAAA-MM-JJ, 200 par le super administrateur, l’administrateur et le directeur, date posée, rendue et journalisée dans l’entrée DESACTIVATION', async () => {
      await horsDuPassageDeMinuit();
      const p = await plan();
      const cas = [
        { auteur: 'SA', saisie: F(45), lu: J(45), preparer: async (c) => { await poserAttribution(c.id, p.id, J(0)); } },
        { auteur: 'AD', saisie: J(-3), lu: J(-3), preparer: async (c) => { await poserAttribution(c.id, p.id, J(-30)); await poserAttribution(c.id, null, J(-10)); } },
        { auteur: 'DIR', saisie: '28-02-2027', lu: '2027-02-28', preparer: async (c) => { await poserAttribution(c.id, p.id, J(-20)); await ok(attribuer(c.id, null, F(6)), 201); } },
      ];
      for (const { auteur, saisie, lu, preparer } of cas) {
        const com = await nouveauCommercial(`COM sortie ${auteur}`);
        await preparer(com);
        const attributionsAvant = await attributionsEnBase(com.id);
        for (const corps of [{}, { dateFinContrat: null }, { dateFinContrat: '' }]) {
          await sansEcriture(() => desactiver(com, corps, auth(auteur)), 400, REFUS.finRequise, `${auteur} sans date ${JSON.stringify(corps)}`);
        }
        const avant = await idsJournal();
        const reponse = await ok(desactiver(com, { dateFinContrat: saisie }, auth(auteur)));
        assert.deepEqual(reponse, reponseCompte(com, { actif: false, dateFinContrat: lu }), `${auteur} : réponse`);
        assert.deepEqual(await compteEnBase(com.id), { role: 'COMMERCIAL', estCommercial: false, actif: false, fin: lu }, `${auteur} : en base`);
        assert.deepEqual(await entreesDroits(avant), [entreeDroits('DESACTIVATION', com, comptes[auteur], { actif: true, dateFinContrat: null }, { actif: false, dateFinContrat: lu })], `${auteur} : journal`);
        // Règle 7, inchangée : seules les attributions à venir sont annulées.
        assert.deepEqual(await attributionsEnBase(com.id), attributionsAvant.filter(([d]) => d <= J(0)), `${auteur} : attributions à venir annulées`);
      }
    });

    // Cadrage v2, B1 : la date se lit « quand le compte a eu une attribution avec plan, en vigueur ou passée » (v1 : « retraits
    // exclus »). Écarte : un compte sans plan auquel la date serait exigée (attribution à venir seulement, retraits seulement,
    // aucune attribution) ; la borne « en vigueur » lue « strictement avant ce jour » ou « au plus tard demain » (l'attribution
    // de demain compterait) ; une date fournie non posée ; l'attribution à venir non annulée (règle 7).
    test('compte qui n’a pas eu de plan (aucune attribution, attribution à venir seulement, retraits seulement) : date facultative à la désactivation, posée si fournie ; l’attribution à venir est annulée et ne compte pas comme un plan eu', async () => {
      await horsDuPassageDeMinuit();
      const p = await plan();
      const sans = await nouveauCommercial('COM jamais');
      await ok(desactiver(sans));
      assert.deepEqual(await compteEnBase(sans.id), { role: 'COMMERCIAL', estCommercial: false, actif: false, fin: null }, 'sans date : admis, rien de posé');
      const demain = await nouveauCommercial('COM demain');
      await ok(attribuer(demain.id, p.id, F(1)), 201);
      const avant = await idsJournal();
      await ok(desactiver(demain, {}, auth('AD')));
      assert.deepEqual(await compteEnBase(demain.id), { role: 'COMMERCIAL', estCommercial: false, actif: false, fin: null }, 'attribution de demain : pas un plan eu');
      assert.deepEqual(await attributionsEnBase(demain.id), [], 'attribution à venir annulée');
      assert.deepEqual(await entreesDroits(avant), [entreeDroits('DESACTIVATION', demain, comptes.AD, { actif: true }, { actif: false })], 'journal : la désactivation seule');
      const retraits = await nouveauCommercial('COM retraits');
      await poserAttribution(retraits.id, null, J(-4));
      await poserAttribution(retraits.id, null, J(0));
      await ok(desactiver(retraits, {}, auth('DIR')));
      assert.equal((await compteEnBase(retraits.id)).fin, null, 'retraits seulement : pas un plan eu');
      const fourni = await nouveauCommercial('COM fourni');
      const avantFourni = await idsJournal();
      assert.equal((await ok(desactiver(fourni, { dateFinContrat: J(10) }))).dateFinContrat, J(10));
      assert.equal((await compteEnBase(fourni.id)).fin, J(10), 'date fournie posée');
      assert.deepEqual(await entreesDroits(avantFourni), [entreeDroits('DESACTIVATION', fourni, comptes.SA, { actif: true, dateFinContrat: null }, { actif: false, dateFinContrat: J(10) })]);
    });

    // Consigne de Claude Code : « JJ-MM-AAAA ou AAAA-MM-JJ ; autre format : 400 » (une date-heure refusée, comme une date d'effet).
    // Joué sur chaque route de sortie, avec un compte qui a eu un plan (la date y est exigée). Écarte : une date impossible
    // admise (30-02, 31-04), un format à barres obliques ou à l'américaine admis, une date-heure lue comme sa date, un nombre ou un
    // booléen admis, une date mal formée lue comme absente (400 « exigée » au lieu du format) ; une écriture avant le refus.
    test('format de la date de fin du contrat : date impossible, autre séparateur, date-heure, texte, nombre ou booléen refusés (400 « au format JJ-MM-AAAA ») sans écriture, à la désactivation, au changement de type et au retrait de « aussi commercial »', async () => {
      await horsDuPassageDeMinuit();
      const com = await avecPlanEu(await nouveauCommercial('COM format'));
      const adCom = await avecPlanEu(await creerCompte('ADMIN', 'AD-COM format', { estCommercial: true }));
      const mauvais = ['30-02-2027', '2027-02-30', '31-04-2027', '31/01/2027', '01-31-2027', '2027/01/31', '31-01-27', '2027-01-31T10:00', '2027-01-31T00:00:00.000Z', 'demain', 20270131, true, ['31-01-2027'], { jour: '31-01-2027' }];
      for (const dateFinContrat of mauvais) {
        const quoi = JSON.stringify(dateFinContrat);
        await sansEcriture(() => desactiver(com, { dateFinContrat }), 400, REFUS.finFormat, `désactivation ${quoi}`);
        await sansEcriture(() => changerType(com, 'CONDUCTEUR_TRAVAUX', { dateFinContrat }), 400, REFUS.finFormat, `changement de type ${quoi}`);
        await sansEcriture(() => marque(adCom, false, { dateFinContrat }), 400, REFUS.finFormat, `retrait de la marque ${quoi}`);
      }
      // Une année bissextile admet le 29-02.
      assert.equal((await ok(desactiver(com, { dateFinContrat: '29-02-2028' }))).dateFinContrat, '2028-02-29');
    });

    // Cadrage v2, B1 : « Celui qui désactive un compte, ou lui fait quitter les commerciaux, saisit la date ». Écarte : une date
    // exigée à la seule désactivation ; un commercial devenu administrateur sans la marque « aussi commercial » (sortie des
    // commerciaux) traité comme resté commercial ; un administrateur « aussi commercial » promu super administrateur (il garde la
    // marque, donc reste commercial) traité comme sorti ; une entrée TYPE_COMPTE sans la date.
    test('sortie des commerciaux par le changement de type (commercial vers conducteur ou vers administrateur sans la marque, administrateur « aussi commercial » vers technicien) : date exigée (400 sans écriture) si le compte a eu un plan, posée et journalisée dans l’entrée TYPE_COMPTE ; promotion qui garde la marque : pas de sortie, date ignorée', async () => {
      await horsDuPassageDeMinuit();
      const cas = [
        { compte: await avecPlanEu(await nouveauCommercial('COM vers CT')), role: 'CONDUCTEUR_TRAVAUX', auteur: 'AD', avant: { role: 'COMMERCIAL' }, apres: { role: 'CONDUCTEUR_TRAVAUX' }, estCommercial: false },
        { compte: await avecPlanEu(await nouveauCommercial('COM vers AD'), J(-15)), role: 'ADMIN', auteur: 'SA', avant: { role: 'COMMERCIAL' }, apres: { role: 'ADMIN' }, estCommercial: false },
        { compte: await avecPlanEu(await creerCompte('ADMIN', 'AD-COM vers TECH', { estCommercial: true })), role: 'TECHNICIEN', auteur: 'SA', avant: { role: 'ADMIN', estCommercial: true }, apres: { role: 'TECHNICIEN', estCommercial: false }, estCommercial: false },
      ];
      for (const [i, { compte, role, auteur, avant: champsAvant, apres: champsApres, estCommercial }] of cas.entries()) {
        await sansEcriture(() => changerType(compte, role, {}, auth(auteur)), 400, REFUS.finRequise, `${compte.name} sans date`);
        const avant = await idsJournal();
        const fin = J(20 + i);
        const reponse = await ok(changerType(compte, role, { dateFinContrat: fr(fin) }, auth(auteur)));
        assert.deepEqual([reponse.role, reponse.estCommercial, reponse.actif, reponse.dateFinContrat], [role, estCommercial, true, fin], `${compte.name} : réponse`);
        assert.deepEqual(await compteEnBase(compte.id), { role, estCommercial, actif: true, fin }, `${compte.name} : en base`);
        assert.deepEqual(await entreesDroits(avant), [entreeDroits('TYPE_COMPTE', compte, comptes[auteur], { ...champsAvant, dateFinContrat: null }, { ...champsApres, dateFinContrat: fin })], `${compte.name} : journal`);
      }
      const promu = await avecPlanEu(await creerCompte('ADMIN', 'AD-COM promu', { estCommercial: true }));
      await ok(changerType(promu, 'SUPERADMIN', { dateFinContrat: F(9) }));
      assert.deepEqual(await compteEnBase(promu.id), { role: 'SUPERADMIN', estCommercial: true, actif: true, fin: null }, 'promu, toujours commercial : date ignorée');
    });

    // Cadrage v2, B1 (« lui fait quitter les commerciaux ») ; journal de la marque « aussi commercial ». Écarte : une marque
    // retirée sans date quand le compte a eu un plan ; une date exigée quand il n'en a pas eu ; une entrée AUSSI_COMMERCIAL sans
    // la date.
    test('retrait de « aussi commercial » : date exigée (400 sans écriture) si l’administrateur a eu un plan, posée et journalisée dans l’entrée AUSSI_COMMERCIAL ; sans plan eu, facultative', async () => {
      await horsDuPassageDeMinuit();
      const adCom = await avecPlanEu(await creerCompte('ADMIN', 'AD-COM retrait', { estCommercial: true }), J(-2));
      await sansEcriture(() => marque(adCom, false, {}, auth('DIR')), 400, REFUS.finRequise, 'retrait sans date');
      const avant = await idsJournal();
      const reponse = await ok(marque(adCom, false, { dateFinContrat: F(31) }, auth('DIR')));
      assert.deepEqual(reponse, reponseCompte(adCom, { estCommercial: false, dateFinContrat: J(31) }));
      assert.deepEqual(await compteEnBase(adCom.id), { role: 'ADMIN', estCommercial: false, actif: true, fin: J(31) });
      assert.deepEqual(await entreesDroits(avant), [entreeDroits('AUSSI_COMMERCIAL', adCom, comptes.DIR, { estCommercial: true, dateFinContrat: null }, { estCommercial: false, dateFinContrat: J(31) })]);
      const sansPlan = await creerCompte('ADMIN', 'AD-COM sans plan', { estCommercial: true });
      await ok(marque(sansPlan, false, {}, auth('AD')));
      assert.deepEqual(await compteEnBase(sansPlan.id), { role: 'ADMIN', estCommercial: false, actif: true, fin: null });
    });

    // Consigne de Claude Code : « compte qui se retire lui-même après avoir eu un plan : 403 » (comme le refus « à soi-même » des
    // plans, choix 8 de #1081). Écarte : une date saisie par le commercial lui-même ; un refus qui ne viserait que l'absence de
    // date ; un refus étendu à un compte qui n'a pas eu de plan ; une écriture avant le refus.
    test('compte qui se retire lui-même des commerciaux après avoir eu un plan (« aussi commercial » décoché, son propre type changé) : 403 sans écriture, avec ou sans date ; sans plan eu, admis', async () => {
      await horsDuPassageDeMinuit();
      const adCom = await avecPlanEu(await creerCompte('ADMIN', 'AD-COM soi', { estCommercial: true }));
      for (const corps of [{}, { dateFinContrat: F(30) }]) {
        await sansEcriture(() => marque(adCom, false, corps, adCom.auth), 403, REFUS.finSoi, `retrait de sa propre marque ${JSON.stringify(corps)}`);
        await sansEcriture(() => changerType(adCom, 'CONDUCTEUR_TRAVAUX', corps, adCom.auth), 403, REFUS.finSoi, `changement de son propre type ${JSON.stringify(corps)}`);
      }
      assert.deepEqual(await compteEnBase(adCom.id), { role: 'ADMIN', estCommercial: true, actif: true, fin: null });
      // Un autre compte le fait.
      await ok(marque(adCom, false, { dateFinContrat: F(30) }, auth('AD')));
      assert.equal((await compteEnBase(adCom.id)).fin, J(30));
      const sansPlan = await creerCompte('ADMIN', 'AD-COM soi sans plan', { estCommercial: true });
      await ok(marque(sansPlan, false, {}, sansPlan.auth));
      assert.deepEqual(await compteEnBase(sansPlan.id), { role: 'ADMIN', estCommercial: false, actif: true, fin: null });
      await sansEcriture(() => desactiver(comptes.AD, { dateFinContrat: F(30) }, auth('AD')), 400, REFUS.propreCompte, 'désactivation de soi-même : refus existant');
    });

    // Audit des droits de #1089, R1 (même raison que R1 de l'audit de #1081 : le refus « à soi-même » ne se contourne pas en
    // décochant puis recochant sa marque) : un compte qui a eu un plan, sorti des commerciaux avec une date par un autre, ne s'y
    // rend pas lui-même (marque recochée, type commercial pris), ce qui effacerait sa propre date. Écarte : une date effacée par
    // son titulaire ; un refus étendu à un compte sans plan eu, ou au retour fait par un autre compte ; une écriture avant le refus.
    test('retour de soi-même parmi les commerciaux après avoir eu un plan, date posée : 403 sans écriture (marque recochée par l’administrateur ou le super administrateur, type commercial pris) ; admis par un autre compte, date effacée ; sans plan eu, admis', async () => {
      await horsDuPassageDeMinuit();
      const adCom = await avecPlanEu(await creerCompte('ADMIN', 'AD-COM retour soi', { estCommercial: true }));
      await ok(marque(adCom, false, { dateFinContrat: F(30) }, auth('SA2')));
      await sansEcriture(() => marque(adCom, true, {}, adCom.auth), 403, REFUS.finSoiRetour, 'administrateur qui recoche sa propre marque');
      await sansEcriture(() => changerType(adCom, 'COMMERCIAL', {}, adCom.auth), 403, REFUS.finSoiRetour, 'administrateur qui prend le type commercial');
      assert.deepEqual(await compteEnBase(adCom.id), { role: 'ADMIN', estCommercial: false, actif: true, fin: J(30) });
      const saCom = await avecPlanEu(await creerCompte('SUPERADMIN', 'SA-COM retour soi', { estCommercial: true }));
      await ok(marque(saCom, false, { dateFinContrat: F(31) }, auth('SA2')));
      await sansEcriture(() => marque(saCom, true, {}, saCom.auth), 403, REFUS.finSoiRetour, 'super administrateur qui recoche sa propre marque');
      assert.equal((await compteEnBase(saCom.id)).fin, J(31));
      // Par un autre compte : admis, date effacée.
      await ok(marque(adCom, true, {}, auth('AD')));
      assert.deepEqual(await compteEnBase(adCom.id), { role: 'ADMIN', estCommercial: true, actif: true, fin: null });
      // Sans plan eu, date fournie par lui-même à sa sortie : il revient lui-même, la date s'efface.
      const sansPlan = await creerCompte('ADMIN', 'AD-COM retour soi sans plan', { estCommercial: true });
      await ok(marque(sansPlan, false, { dateFinContrat: F(9) }, sansPlan.auth));
      assert.equal((await compteEnBase(sansPlan.id)).fin, J(9));
      await ok(marque(sansPlan, true, {}, sansPlan.auth));
      assert.deepEqual(await compteEnBase(sansPlan.id), { role: 'ADMIN', estCommercial: true, actif: true, fin: null });
    });

    // Audit des droits de #1089, T1 : un super administrateur n'existe pas pour l'administrateur ni pour le directeur (#239) ; la
    // règle de la date de fin ne doit pas le révéler. Écarte : un 400 « date exigée » (qui dirait que ce super administrateur a eu
    // un plan) ou un 403 rendu avant le 404 du compte masqué, sur l'un des trois chemins de sortie ; une écriture.
    test('administrateur et directeur face à un super administrateur « aussi commercial » qui a eu un plan : 404 « Utilisateur introuvable. » sur la désactivation, la marque et le type, avec ou sans date, comme un compte absent, sans écriture ; absent de la liste', async () => {
      await horsDuPassageDeMinuit();
      const saCom = await avecPlanEu(await creerCompte('SUPERADMIN', 'SA-COM masqué', { estCommercial: true }));
      for (const cle of ['AD', 'DIR']) {
        for (const corps of [{}, { dateFinContrat: F(3) }]) {
          await sansEcriture(() => desactiver(saCom, corps, auth(cle)), 404, REFUS.introuvable, `${cle} désactivation ${JSON.stringify(corps)}`);
          await sansEcriture(() => marque(saCom, false, corps, auth(cle)), 404, REFUS.introuvable, `${cle} marque ${JSON.stringify(corps)}`);
          await sansEcriture(() => changerType(saCom, 'CONDUCTEUR_TRAVAUX', corps, auth(cle)), 404, REFUS.introuvable, `${cle} type ${JSON.stringify(corps)}`);
        }
        await sansEcriture(() => desactiver({ id: randomUUID() }, {}, auth(cle)), 404, REFUS.introuvable, `${cle} compte absent`);
        assert.ok(!(await ok(appeler('get', '/users', undefined, auth(cle)))).some((u) => u.id === saCom.id), `${cle} : absent de la liste`);
      }
      assert.deepEqual(await compteEnBase(saCom.id), { role: 'SUPERADMIN', estCommercial: true, actif: true, fin: null });
    });

    // Consigne de Claude Code : « date envoyée hors sortie : ignorée ». Écarte : une date posée sur un compte qui n'est pas un
    // commercial actif (non commercial désactivé, commercial déjà désactivé), à l'entrée parmi les commerciaux, ou par un
    // changement de type qui garde un commercial ; une date posée remplacée hors de la route du super administrateur.
    test('date envoyée hors d’une sortie des commerciaux : ignorée (désactivation d’un compte non commercial, commercial déjà désactivé, marque « aussi commercial » posée, changement de type qui garde un commercial, réactivation d’un compte non commercial)', async () => {
      await horsDuPassageDeMinuit();
      const ct = await creerCompte('CONDUCTEUR_TRAVAUX', 'CT ignoré');
      const avant = await idsJournal();
      await ok(desactiver(ct, { dateFinContrat: F(10) }));
      assert.equal((await compteEnBase(ct.id)).fin, null, 'compte non commercial désactivé');
      assert.deepEqual(await entreesDroits(avant), [entreeDroits('DESACTIVATION', ct, comptes.SA, { actif: true }, { actif: false })], 'journal sans la date');
      await ok(reactiver(ct, { dateFinContrat: F(10) }));
      assert.equal((await compteEnBase(ct.id)).fin, null, 'réactivation d’un compte non commercial');
      const parti = await avecPlanEu(await nouveauCommercial('COM déjà parti'));
      await ok(desactiver(parti, { dateFinContrat: F(10) }));
      await ok(desactiver(parti, { dateFinContrat: F(99) }));
      assert.equal((await compteEnBase(parti.id)).fin, J(10), 'commercial déjà désactivé : date inchangée');
      const ad = await creerCompte('ADMIN', 'AD entre');
      await ok(marque(ad, true, { dateFinContrat: F(10) }));
      assert.deepEqual(await compteEnBase(ad.id), { role: 'ADMIN', estCommercial: true, actif: true, fin: null }, 'entrée parmi les commerciaux');
      const com = await avecPlanEu(await nouveauCommercial('COM reste'));
      await ok(changerType(com, 'COMMERCIAL', { dateFinContrat: F(10) }));
      assert.deepEqual(await compteEnBase(com.id), { role: 'COMMERCIAL', estCommercial: false, actif: true, fin: null }, 'type inchangé : reste commercial');
    });

    // Cadrage v2, B1 : « effacée quand le compte redevient actif et commercial (et non au seul retour d'un des deux) » ; Q-I-16,
    // lecture retenue : « une réactivation retire la date ». Écarte : une date effacée à la seule réactivation d'un compte qui
    // n'est plus commercial, ou au seul retour de la marque sur un compte désactivé ; une date gardée quand le compte redevient
    // commercial actif ; un effacement non journalisé.
    test('retour parmi les commerciaux actifs : la date est effacée quand le compte redevient actif et commercial (réactivation d’un commercial, marque rendue à un administrateur actif, type commercial rendu à un compte actif), journalisé ; elle reste au retour d’un seul des deux', async () => {
      await horsDuPassageDeMinuit();
      // Commercial désactivé puis réactivé.
      const com = await avecPlanEu(await nouveauCommercial('COM retour'));
      await ok(desactiver(com, { dateFinContrat: F(15) }));
      let avant = await idsJournal();
      const reponse = await ok(reactiver(com, {}, auth('AD')));
      assert.deepEqual([reponse.actif, reponse.dateFinContrat], [true, null]);
      assert.equal((await compteEnBase(com.id)).fin, null, 'réactivé : date effacée');
      assert.deepEqual(await entreesDroits(avant), [entreeDroits('ACTIVATION', com, comptes.AD, { actif: false, dateFinContrat: J(15) }, { actif: true, dateFinContrat: null })]);
      // Administrateur « aussi commercial » désactivé, marque retirée pendant sa désactivation, réactivé, puis marque rendue.
      const adCom = await avecPlanEu(await creerCompte('ADMIN', 'AD-COM retour', { estCommercial: true }));
      await ok(desactiver(adCom, { dateFinContrat: F(16) }));
      await ok(marque(adCom, false));
      assert.deepEqual(await compteEnBase(adCom.id), { role: 'ADMIN', estCommercial: false, actif: false, fin: J(16) }, 'marque retirée d’un compte désactivé : date gardée');
      await ok(reactiver(adCom));
      assert.deepEqual(await compteEnBase(adCom.id), { role: 'ADMIN', estCommercial: false, actif: true, fin: J(16) }, 'réactivé sans la marque : date gardée');
      avant = await idsJournal();
      await ok(marque(adCom, true, {}, auth('DIR')));
      assert.deepEqual(await compteEnBase(adCom.id), { role: 'ADMIN', estCommercial: true, actif: true, fin: null }, 'marque rendue à un compte actif : date effacée');
      assert.deepEqual(await entreesDroits(avant), [entreeDroits('AUSSI_COMMERCIAL', adCom, comptes.DIR, { estCommercial: false, dateFinContrat: J(16) }, { estCommercial: true, dateFinContrat: null })]);
      // Commercial sorti par le type, désactivé, de nouveau commercial pendant sa désactivation, puis réactivé.
      const sorti = await avecPlanEu(await nouveauCommercial('COM sorti'));
      await ok(changerType(sorti, 'CONDUCTEUR_TRAVAUX', { dateFinContrat: F(17) }));
      await ok(desactiver(sorti));
      await ok(changerType(sorti, 'COMMERCIAL'));
      assert.deepEqual(await compteEnBase(sorti.id), { role: 'COMMERCIAL', estCommercial: false, actif: false, fin: J(17) }, 'type commercial rendu à un compte désactivé : date gardée');
      avant = await idsJournal();
      await ok(reactiver(sorti));
      assert.equal((await compteEnBase(sorti.id)).fin, null, 'réactivé et commercial : date effacée');
      assert.deepEqual(await entreesDroits(avant), [entreeDroits('ACTIVATION', sorti, comptes.SA, { actif: false, dateFinContrat: J(17) }, { actif: true, dateFinContrat: null })]);
      // Type commercial rendu à un compte actif.
      const conducteur = await avecPlanEu(await nouveauCommercial('COM conducteur'));
      await ok(changerType(conducteur, 'CONDUCTEUR_TRAVAUX', { dateFinContrat: F(18) }));
      avant = await idsJournal();
      await ok(changerType(conducteur, 'COMMERCIAL', {}, auth('AD')));
      assert.equal((await compteEnBase(conducteur.id)).fin, null, 'type commercial rendu à un compte actif : date effacée');
      assert.deepEqual(await entreesDroits(avant), [entreeDroits('TYPE_COMPTE', conducteur, comptes.AD, { role: 'CONDUCTEUR_TRAVAUX', dateFinContrat: J(18) }, { role: 'COMMERCIAL', dateFinContrat: null })]);
    });

    // Cadrage v2, B1 : « Ensuite, seul le super administrateur la modifie » ; consigne : « jamais pour soi (403), compte désactivé ou
    // hors des commerciaux (sinon 400), vide refusé si le compte a eu un plan (400), journal action FIN_CONTRAT ». Écarte : une
    // date modifiée sans journal, ou journalisée sans changement ; un effacement admis pour un compte qui a eu un plan, ou refusé
    // pour un compte qui n'en a pas eu ; une date saisie sur un commercial actif ; un super administrateur qui modifierait sa
    // propre date ; un corps sans le champ lu comme un effacement ; une cible absente ou le compte système traités en 200 ou 500.
    test('modification par le super administrateur (PATCH /api/users/:id/fin-contrat) : compte désactivé ou sorti des commerciaux, date remplacée et journalisée (FIN_CONTRAT), même date sans entrée ; vide admis sans plan eu, refusé (400) s’il en a eu un ; corps sans le champ ou mal formé (400) ; commercial actif (400) ; soi-même (403) ; compte absent ou système (404) ; super administrateur cible : entrée qui le concerne', async () => {
      await horsDuPassageDeMinuit();
      const parti = await avecPlanEu(await nouveauCommercial('COM modifié'));
      await ok(desactiver(parti, { dateFinContrat: F(20) }));
      let avant = await idsJournal();
      const reponse = await ok(modifierFin(parti, { dateFinContrat: F(-2) }));
      assert.deepEqual(reponse, reponseCompte(parti, { actif: false, dateFinContrat: J(-2) }));
      assert.equal((await compteEnBase(parti.id)).fin, J(-2));
      assert.deepEqual(await entreesDroits(avant), [entreeDroits('FIN_CONTRAT', parti, comptes.SA, { dateFinContrat: J(20) }, { dateFinContrat: J(-2) })]);
      avant = await idsJournal();
      await ok(modifierFin(parti, { dateFinContrat: J(-2) }, auth('SA2')));
      assert.deepEqual(await entreesDroits(avant), [], 'même date : aucune entrée');
      for (const corps of [{ dateFinContrat: null }, { dateFinContrat: '' }]) {
        await sansEcriture(() => modifierFin(parti, corps), 400, REFUS.finRequise, `effacement d’une date exigée ${JSON.stringify(corps)}`);
      }
      await sansEcriture(() => modifierFin(parti, {}), 400, REFUS.finAbsente, 'corps sans le champ');
      await sansEcriture(() => modifierFin(parti, { dateFinContrat: '2027-02-30' }), 400, REFUS.finFormat, 'date impossible');
      // Compte sorti des commerciaux par son type, resté actif : modifiable.
      const sorti = await avecPlanEu(await nouveauCommercial('COM sorti modifié'));
      await ok(changerType(sorti, 'CONDUCTEUR_TRAVAUX', { dateFinContrat: F(5) }));
      await ok(modifierFin(sorti, { dateFinContrat: '2027-06-30' }, auth('SA2')));
      assert.equal((await compteEnBase(sorti.id)).fin, '2027-06-30');
      // Compte sans plan eu : la date s'efface.
      const sansPlan = await nouveauCommercial('COM sans plan modifié');
      await ok(desactiver(sansPlan, { dateFinContrat: F(8) }));
      avant = await idsJournal();
      assert.equal((await ok(modifierFin(sansPlan, { dateFinContrat: null }))).dateFinContrat, null);
      assert.equal((await compteEnBase(sansPlan.id)).fin, null);
      assert.deepEqual(await entreesDroits(avant), [entreeDroits('FIN_CONTRAT', sansPlan, comptes.SA, { dateFinContrat: J(8) }, { dateFinContrat: null })]);
      // Refus de la cible.
      const actif = await avecPlanEu(await nouveauCommercial('COM actif'));
      await sansEcriture(() => modifierFin(actif, { dateFinContrat: F(3) }), 400, REFUS.finCompteCommercial, 'commercial actif');
      const adCom = await creerCompte('ADMIN', 'AD-COM actif', { estCommercial: true });
      await sansEcriture(() => modifierFin(adCom, { dateFinContrat: F(3) }), 400, REFUS.finCompteCommercial, 'administrateur « aussi commercial » actif');
      await sansEcriture(() => modifierFin(comptes.SA, { dateFinContrat: F(3) }), 403, REFUS.finSoiModification, 'sa propre date');
      const saCom = await avecPlanEu(await creerCompte('SUPERADMIN', 'SA-COM parti', { estCommercial: true }));
      await ok(desactiver(saCom, { dateFinContrat: F(12) }, auth('SA2')));
      await sansEcriture(() => modifierFin(saCom, { dateFinContrat: F(13) }, saCom.auth), 401, undefined, 'compte désactivé : session refusée');
      avant = await idsJournal();
      await ok(modifierFin(saCom, { dateFinContrat: F(13) }));
      assert.deepEqual(await entreesDroits(avant), [entreeDroits('FIN_CONTRAT', saCom, comptes.SA, { dateFinContrat: J(12) }, { dateFinContrat: J(13) }, true)], 'cible super administrateur');
      await sansEcriture(() => appeler('patch', `/users/${randomUUID()}/fin-contrat`, { dateFinContrat: F(3) }), 404, REFUS.introuvable, 'compte absent');
      await sansEcriture(() => appeler('patch', '/users/00000000-0000-4000-8000-000000000001/fin-contrat', { dateFinContrat: F(3) }), 404, REFUS.introuvable, 'compte système');
    });

    // Cadrage v2, B1 : « seul le super administrateur la modifie » (matrice cible : remuneration.modifier). Écarte : une
    // modification ouverte à l'administrateur ou au directeur, qui peuvent pourtant la saisir à la désactivation ; une clé
    // d'intégration admise ; une route /api/v1.
    test('PATCH /api/users/:id/fin-contrat : 403 « Accès réservé au super administrateur » à l’administrateur, au directeur et à tous les autres types ; 401 sans session ou par clé d’intégration ; 404 sur /api/v1 ; rien n’est écrit', async () => {
      await horsDuPassageDeMinuit();
      const parti = await avecPlanEu(await nouveauCommercial('COM droits'));
      await ok(desactiver(parti, { dateFinContrat: F(20) }));
      for (const cle of NON_SUPER_ADMIN) {
        await sansEcriture(() => modifierFin(parti, { dateFinContrat: F(21) }, auth(cle)), 403, REFUS.superAdmin, cle);
      }
      await sansEcriture(() => modifierFin(parti, { dateFinContrat: F(21) }, null), 401, REFUS.authentification, 'sans session');
      const cle = await cleTousScopes();
      await sansEcriture(() => modifierFin(parti, { dateFinContrat: F(21) }, entete(cle)), 401, REFUS.session, 'clé d’intégration');
      await sansEcriture(() => appeler('patch', `/v1/users/${parti.id}/fin-contrat`, { dateFinContrat: F(21) }, entete(cle)), 404, undefined, 'clé sur /api/v1');
      assert.equal((await compteEnBase(parti.id)).fin, J(20));
    });
  });
}
