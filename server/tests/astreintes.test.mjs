// Lot J-2a : astreintes côté serveur (cadrage : issue #1065 et son commentaire de réponses ; consigne de Claude Code du
// 26-12-2026 au rédacteur des tests, commit de code 64420586 sur la base 02afaae7).
//
// Décisions appliquées (réponses de Nelson du 26-12-2026 aux cartes du cadrage, options citées mot pour mot dans le
// commentaire de #1065) :
//  - Q-J-1 « Que doit faire Iris pour les astreintes de vos techniciens ? » : « Tableau et roulement » (« Iris montre qui est
//    d'astreinte et quand, et propose le roulement. Ni relevé ni montant. ») ;
//  - Q-J-6 « Combien de techniciens sont d'astreinte en même temps chez vous ? » : « Un seul » (« Une seule liste de roulement ;
//    Iris refuse un second technicien sur la même période. ») ;
//  - Q-J-2 « Sur quelle période tourne une astreinte chez vous ? » : « Une semaine » (« Soirs, nuits et week-end ; la relève se
//    fait au jour et à l'heure que vous réglez. ») ;
//  - Q-J-3 « Comment Iris choisit-il le technicien d'astreinte ? » : « Iris propose, vous validez » (« Iris suit l'ordre de la
//    liste pour les semaines à venir ; vous ajustez et échangez avant de publier. ») ;
//  - Q-J-5 « Une intervention ou une affectation peut-elle passer minuit ? » : « Non, coupée à minuit » (« Comme aujourd'hui. Les
//    astreintes, elles, couvrent la nuit dans tous les cas. »).
// Droits envisagés au cadrage (règle 5, choix par défaut, à confirmer ; docs/MODELE-DROITS-COMPTES.md, puce « Astreintes ») :
// écriture du tableau et du roulement sous la garde d'écriture du planning (l'assistante technique, qui « gère le planning »,
// comprise) ; activation du module par le super administrateur ; relève par l'administration (journal des paramètres) ;
// technicien : lecture de ses astreintes ; partage public : astreintes visibles.
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, chaque refus sans
// aucune écriture (empreinte de toute la base) :
//  - module : désactivé à l'installation, activé par le super administrateur seul (booléen strict, journal MODULES), lu par
//    GET /api/modules ; désactivé, 403 ASTREINTES_DESACTIVEES sur chaque route sauf pour le super administrateur, sans rien
//    supprimer ; planning désactivé, 403 PLANNING_DESACTIVE ;
//  - relève : réglée par l'administration (PUT /api/parametres, `releveAstreinte`), refus au message exact, journal PARAMETRES,
//    contrainte Parametres_releve_astreinte_check en SQL direct ;
//  - droits : lecteurs du planning, technicien limité à ses astreintes publiées, commercial et assimilés refusés, 401 sans
//    session ou par clé d'intégration, aucune route /api/v1 ; écritures refusées au technicien, admises à l'assistante technique,
//    au responsable, au conducteur de travaux et à l'administration ;
//  - roulement, proposition (horloge figée, `mock.timers` sur Date seulement : relève en cours, suite de la dernière astreinte,
//    technicien suivant en boucle, heure locale de la société, passages à l'heure d'été et d'hiver, relève changée, propositions
//    simultanées, chevauchement concurrent), changement de technicien, échange, publication, suppression, journaux ASTREINTE ;
//  - gardes en base (exclusion, CHECK, déclencheur garder_astreinte) en SQL direct ; partage public du planning ; suppression
//    d'une fiche intervenant.
// Aucun montant (Q-J-1 : « Ni relevé ni montant. »).
//
// Horloge : la proposition lit `new Date()` (domaines/astreintes/routes.ts). Les cas de calcul figent `Date` dans le processus
// (mock.timers, ni les minuteries ni la base) sur des instants de 2027, postérieurs à l'heure réelle : la base, dont le
// déclencheur lit now(), ne tient aucune de ces astreintes pour finie. Les jetons de session sont signés sans expiration (le rôle
// est relu en base), y compris celui du super administrateur, pour rester valables sous l'horloge figée (modèle :
// contrats-recurrents-echeancier.test.mjs). Les astreintes finies sont posées en SQL direct à des dates réelles passées
// (l'insertion n'a pas de déclencheur), et la base est remise à vide entre deux cas en mode réplica (le déclencheur refuserait
// la suppression d'une astreinte finie ou publiée).
//
// Instants attendus écrits à la main, en UTC, avec leur heure locale en commentaire (vérifiés hors du code par Intl : Europe/Paris
// passe à l'heure d'été le 28-03-2027 et à l'heure d'hiver le 31-10-2027 ; America/Miquelon le 14-03-2027 et le 07-11-2027 ;
// Pacific/Noumea n'a pas d'heure d'été, UTC+11).
//
// Lot J-2b (écrans des astreintes et remplacement en cours de période ; cadrage de Claude Code du 26-12-2026, commit de code
// 70bbd92b sur main a4a2fd2) : réponse de Nelson du 26-12-2026 (20:44:12 UTC) à la carte « Remplacer un technicien d'astreinte en
// cours de semaine : que garde le tableau ? » : « Couper la période au remplacement » (conséquence affichée, texte de Claude
// Code : « Vous choisissez le jour et l'heure du remplacement : le premier technicien garde sa part, le remplaçant prend la
// suite. Le tableau dit qui a vraiment été d'astreinte. », commentaire 8102867605 de #1065). Choix par défaut du cadrage (à
// confirmer, règle 5) : un instant déjà passé est admis tant que l'astreinte n'est pas finie (1) ; seule la dernière astreinte du
// tableau se supprime (2, N2 du suivi #1073). Choix du contrôle de cohérence avant code : changer le technicien de toute une
// astreinte commencée reste une correction d'erreur de saisie (journal MODIFICATION, détail dédié) ; la proposition reprend après
// le technicien de la dernière astreinte qui n'est pas née d'un remplacement. Ce que la section J-2b prouve (fin du fichier) :
// remplacement (S1 : cas nominaux publié en cours et proposé à venir, instant passé, bornes de la période, forme, même technicien,
// fiche inconnue, astreinte finie ou inconnue, ordre des refus, droits de chaque type de compte, module ou planning désactivé,
// journal REMPLACEMENT, changements d'heure), garde en base redéfinie (fin avancée suivie de sa suite exigée à la validation,
// fin rallongée, début, marque, suppression de la seule dernière), suppression par l'API (S2), proposition après un remplacement,
// texte du refus de la relève (S3), relève à 02:30 aux changements d'heure (T1 du suivi #1073). Les tests de J-2a que le lot
// change (relève absente, clés des réponses, déclencheurs, suppression, garde de la période) sont adaptés là où ils sont, sur
// instruction de Claude Code.
//
// Fichier propre au lot, avec sa base jetable copiée du modèle migré (aides/base-modele.mjs), comme
// planning-calendrier-horaires.test.mjs dont il reprend les aides. Sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est
// pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test, { after, before, describe, mock } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';
import { attendreArbre } from './aides/verrous.mjs';

const TITRE = 'Lots J-2a et J-2b : astreintes côté serveur (module, relève, roulement, proposition, publication, remplacement en cours de période, gardes en base, partage public)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts : textes du code du lot (src/domaines/astreintes/metier.ts et routes.ts, administration/routes.ts,
// utilisateurs/equipes.ts) et des gardes existantes (http/gardes.ts, planning/metier.ts, http/auth.ts).
const REFUS = {
  desactive: 'Le module Astreintes est désactivé : le super administrateur l’active dans Administration.',
  // Lot J-2b (N5 du suivi #1073) : à la troisième personne, l'assistante technique qui propose le roulement ne réglant pas la
  // relève. Lecture écartée : l'ancien texte à la deuxième personne (« Réglez d’abord… »).
  releveAbsente: 'La relève des astreintes n’est pas réglée : l’administration règle son jour et son heure (Administration → Calendrier) ; Iris ne propose aucun roulement sans elle.',
  roulementVide: 'La liste du roulement est vide : ajoutez-y les techniciens d’astreinte, dans l’ordre du roulement.',
  roulementForme: 'La liste du roulement se saisit comme une liste de fiches intervenants, chacune une seule fois.',
  roulementInconnu: 'Une fiche intervenant de la liste du roulement est introuvable.',
  semaines: 'Le nombre de semaines à proposer est un entier de 1 à 13.',
  finie: 'Une astreinte finie ne se modifie ni ne se supprime : elle reste au tableau comme trace de ce qui a été assuré.',
  publieeSuppression: 'Une astreinte publiée ne se supprime pas : changez son technicien si besoin.',
  // Lot J-2b (src/domaines/astreintes/metier.ts).
  suppressionDerniere: 'Seule la dernière astreinte du tableau se supprime : au milieu, changez son technicien, pour ne laisser aucune période sans astreinte.',
  remplacementForme: 'Le remplacement se saisit par un jour (JJ-MM-AAAA), une heure (HH:MM) et la fiche intervenant du remplaçant.',
  remplacementInstant: 'Le jour et l’heure du remplacement tombent pendant l’astreinte, après son début et avant sa fin. Avant son début, changez simplement son technicien.',
  remplacementMeme: 'Le remplaçant est un autre technicien que celui de l’astreinte.',
  intervenant: 'Choisissez une fiche intervenant existante pour cette astreinte.',
  echange: 'Un échange porte sur deux astreintes différentes, ni l’une ni l’autre finie.',
  chevauchement: 'Cette période chevauche une autre astreinte : un seul technicien est d’astreinte à la fois.',
  releveForme: 'La relève des astreintes se règle par un jour de la semaine (1 = lundi … 7 = dimanche) et une heure au format HH:MM, ou reste vide.',
  plage: 'Plage de dates invalide (start et end requis, au format JJ-MM-AAAA ou AAAA-MM-JJ, la fin après le début).',
  trop: 'Le tableau des astreintes se lit sur 92 jours au plus.',
  introuvable: 'Astreinte introuvable.',
  modules: 'L’activation des astreintes se règle par oui ou non.',
  superAdmin: 'Accès réservé au super administrateur',
  administration: 'Accès réservé aux administrateurs',
  technicien: 'Un technicien ne modifie ni le planning ni les référentiels.',
  planningCoupe: 'Le module Planning est désactivé par l\'administration.',
  commercial: 'Accès non autorisé pour un compte commercial.',
  directeurCommercial: 'Accès non autorisé pour un compte directeur commercial.',
  assistanteCommerciale: 'Accès non autorisé pour un compte assistante commerciale.',
  comptable: 'Accès non autorisé pour un compte comptable.',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
};
// Messages du déclencheur garder_astreinte (migration 20261226180000_astreintes, redéfinie par 20261226210000_astreintes_remplacement
// au lot J-2b) et de verifier_suite_astreinte (lot J-2b), au mot près.
const BASE = {
  finie: 'Une astreinte finie ne se modifie ni ne se supprime.',
  publiee: 'Une astreinte publiée ne se supprime pas.',
  depublication: 'Une astreinte publiée ne redevient pas proposée.',
  periode: 'La période d\'une astreinte ne se modifie pas : corrigez son technicien, ou remplacez-le à partir d\'un jour et d\'une heure.',
  marque: 'La marque de remplacement d\'une astreinte ne se modifie pas.',
  derniere: 'Seule la dernière astreinte du tableau se supprime.',
  suite: 'Une astreinte raccourcie est suivie de l\'astreinte du remplaçant jusqu\'à son ancienne fin.',
};
const H = 3_600_000;
const heures = (debut, fin) => (Date.parse(fin) - Date.parse(debut)) / H;
const trie = (liste) => [...liste].sort();

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_j2a_astreintes_${randomBytes(6).toString('hex')}`;
    const maintenancePg = new URL(source);
    maintenancePg.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenancePg.toString() });
    let baseCreee = false;
    let sql = null;

    let request; let app; let prisma; let appPrisma; let jwt;
    let secours = { id: '', name: '' };
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}`;
    const comptes = {};
    const fiches = {};
    let cleIntegration = '';
    const auth = (cle) => comptes[cle].auth;
    const admin = () => auth('SA');

    const creerCompte = async (role, cle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `j2a.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST ${cle} ${s}`, role, ...extra } });
      // Jeton sans expiration (valable sous l'horloge figée en 2027).
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    // Écriture admise (garde d'écriture du planning : session, ni commercial ni assimilés, ni technicien).
    const ECRIVAINS = ['SA', 'AD', 'AD-COM', 'DIR', 'RESP', 'CT', 'AT'];
    // Administration (requireAdmin) : seule à régler la relève.
    const ADMINISTRATION = ['SA', 'AD', 'AD-COM', 'DIR'];
    // Types sans planning (blockCommercialEtAssimiles) et leur message.
    const SANS_PLANNING = () => [
      ['COM', REFUS.commercial], ['DC', REFUS.directeurCommercial], ['AC', REFUS.assistanteCommerciale], ['CPT', REFUS.comptable], ['CPT-FINANCE', REFUS.comptable],
    ];

    // --- Appels ---
    const appeler = (methode, chemin, corps, en = admin()) => {
      const requete = request(app)[methode](`/api${chemin}`);
      if (en) requete.set(en);
      return methode === 'get' || methode === 'delete' ? requete : requete.send(corps ?? {});
    };
    const ok = async (reponse, statut = 200) => {
      const res = await reponse;
      assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${JSON.stringify(res.body)}`);
      return res.body;
    };
    const lire = (start, end, en = admin()) => appeler('get', `/astreintes?start=${start}&end=${end}`, undefined, en);
    const proposer = (semaines, en = admin()) => appeler('post', '/astreintes/propositions', { semaines }, en);
    const reglerRoulement = (intervenantIds, en = admin()) => appeler('put', '/astreintes/roulement', { intervenantIds }, en);
    const reglerReleve = (releveAstreinte, en = admin()) => appeler('put', '/parametres', { releveAstreinte }, en);
    const ids = (...cles) => cles.map((cle) => fiches[cle].id);
    const nom = (cle) => fiches[cle].nom;
    // Les huit routes du lot, chacune avec un corps qui passerait sa validation (identifiants réels quand il en faut).
    const routesDuLot = (une, autre) => [
      ['get', `/astreintes?start=2027-03-01&end=2027-03-31`, undefined],
      ['get', '/astreintes/roulement', undefined],
      ['put', '/astreintes/roulement', { intervenantIds: ids('A') }],
      ['post', '/astreintes/propositions', { semaines: 1 }],
      ['patch', `/astreintes/${une}`, { intervenantId: fiches.B.id }],
      ['post', '/astreintes/echanges', { premiereId: une, secondeId: autre }],
      ['post', '/astreintes/publication', {}],
      ['delete', `/astreintes/${une}`, undefined],
    ];
    const ecrituresDuLot = (une, autre) => routesDuLot(une, autre).filter(([methode, chemin]) => !(methode === 'get' && !chemin.startsWith('/astreintes/roulement')));

    // --- Horloge (mock.timers sur Date seulement) ---
    const sousHorloge = async (instant, corps) => {
      mock.timers.enable({ apis: ['Date'], now: Date.parse(instant) });
      try { return await corps(); } finally { mock.timers.reset(); }
    };

    // --- État de la base ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(['Astreinte', 'AstreinteRoulement', 'Parametres', 'JournalAdministration'].every((t) => tables.includes(t)) && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await prisma.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]).sort();
    const sansEcriture = async (appel, statut, message, quoi, code) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      if (message !== undefined) assert.equal(res.body.error, message, quoi);
      if (code !== undefined) assert.equal(res.body.code, code, `${quoi} : code`);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };
    const ecritureAdmise = async (appel, statut, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      return { res, tables: tablesChangees(avant, await empreinte()) };
    };
    const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;
    // Astreintes en base, dans l'ordre du début : [début ISO, fin ISO, clé de la fiche, publiée].
    const cleDeFiche = (id) => Object.keys(fiches).find((cle) => fiches[cle].id === id) ?? id;
    const enBase = async () => (await sql.query(`SELECT to_char("debut", ${ISO}) AS d, to_char("fin", ${ISO}) AS f, "intervenantId" AS i, "publiee" AS p FROM "Astreinte" ORDER BY "debut"`)).rows
      .map((r) => [r.d, r.f, cleDeFiche(r.i), r.p]);
    const idsEnBase = async () => (await sql.query(`SELECT "id" FROM "Astreinte" ORDER BY "debut"`)).rows.map((r) => r.id);
    const roulementEnBase = async () => (await sql.query(`SELECT "intervenantId" AS i, "rang" AS r FROM "AstreinteRoulement" ORDER BY "rang"`)).rows.map((l) => [l.r, cleDeFiche(l.i)]);
    const releveEnBase = async () => (await sql.query(`SELECT "releveAstreinteJour" AS jour, "releveAstreinteHeure" AS heure FROM "Parametres" WHERE "id" = 'singleton'`)).rows[0];
    const depuisReponse = (astreintes) => astreintes.map((a) => [a.debut, a.fin, cleDeFiche(a.intervenant.id), a.publiee]);
    // Lot J-2b : les mêmes avec la marque `remplacement` (base et réponses).
    const enBaseR = async () => (await sql.query(`SELECT to_char("debut", ${ISO}) AS d, to_char("fin", ${ISO}) AS f, "intervenantId" AS i, "publiee" AS p, "remplacement" AS r FROM "Astreinte" ORDER BY "debut"`)).rows
      .map((r) => [r.d, r.f, cleDeFiche(r.i), r.p, r.r]);
    const depuisReponseR = (astreintes) => astreintes.map((a) => [a.debut, a.fin, cleDeFiche(a.intervenant.id), a.publiee, a.remplacement]);
    // Pose une astreinte en SQL direct. `debut` et `fin` : instant ISO, ou décalage en heures depuis l'heure réelle de la base
    // ({ h: -24 }), pour une astreinte finie ou en cours (l'insertion n'a pas de déclencheur).
    const instantSql = (v, rangParam) => (typeof v === 'string' ? `($${rangParam}::timestamptz AT TIME ZONE 'UTC')` : `((now() AT TIME ZONE 'UTC') + make_interval(mins => $${rangParam}::int))`);
    const valeurSql = (v) => (typeof v === 'string' ? v : Math.round(v.h * 60));
    const poser = async (debut, fin, fiche, publiee = false, client = sql) => {
      const { rows } = await client.query(
        `INSERT INTO "Astreinte" ("id", "debut", "fin", "intervenantId", "publiee", "updatedAt") VALUES ($1, ${instantSql(debut, 2)}, ${instantSql(fin, 3)}, $4, $5, now()) RETURNING "id"`,
        [randomUUID(), valeurSql(debut), valeurSql(fin), fiches[fiche].id, publiee],
      );
      return rows[0].id;
    };
    // Remet l'état de départ d'un cas : tableau et roulement vides (mode réplica : le déclencheur refuserait de supprimer une
    // astreinte finie ou publiée), module et planning réglés, relève donnée, roulement donné (rangs 1, 2, 3…).
    const etat = async ({ module = true, planning = true, releve = null, roulement = [] } = {}) => {
      await sql.query('BEGIN');
      try {
        await sql.query('SET LOCAL session_replication_role = replica');
        await sql.query('DELETE FROM "Astreinte"');
        await sql.query('DELETE FROM "AstreinteRoulement"');
        await sql.query(`UPDATE "Parametres" SET "astreintesActives" = $1, "planningActif" = $2, "releveAstreinteJour" = $3, "releveAstreinteHeure" = $4 WHERE "id" = 'singleton'`,
          [module, planning, releve?.jour ?? null, releve?.heure ?? null]);
        for (const [i, cle] of roulement.entries()) await sql.query(`INSERT INTO "AstreinteRoulement" ("intervenantId", "rang") VALUES ($1, $2)`, [fiches[cle].id, i + 1]);
        await sql.query('COMMIT');
      } catch (erreur) {
        await sql.query('ROLLBACK');
        throw erreur;
      }
    };
    const viderTableau = async () => {
      await sql.query('BEGIN');
      await sql.query('SET LOCAL session_replication_role = replica');
      await sql.query('DELETE FROM "Astreinte"');
      await sql.query('COMMIT');
    };
    // Journal des paramètres et des droits : identifiants présents, puis entrées nouvelles dans leur ordre d'écriture.
    const idsJournal = async () => new Set((await sql.query('SELECT "id" FROM "JournalAdministration"')).rows.map((r) => r.id));
    const nouvellesEntrees = async (avant) => (await sql.query(`SELECT "id", "domaine", "type", "action", "cibleId", "cibleLibelle", "avant", "apres", "detail", "auteurId" FROM "JournalAdministration" ORDER BY "createdAt", "id"`)).rows
      .filter((e) => !avant.has(e.id)).map(({ id, ...reste }) => reste);
    // Requête SQL dans une transaction annulée : rend l'erreur (code, contrainte, message) ou null si admise. `preparer` écrit
    // dans la même transaction (astreintes posées pour l'essai).
    const essai = async (texte, preparer = async () => {}) => {
      await sql.query('BEGIN');
      try {
        await preparer();
        await sql.query(texte);
        return null;
      } catch (erreur) {
        return { code: erreur.code, contrainte: erreur.constraint ?? null, message: erreur.message };
      } finally {
        await sql.query('ROLLBACK');
      }
    };
    // Lot J-2b : comme `essai`, mais les contraintes différées (verifier_suite_astreinte) sont vérifiées avant l'annulation,
    // comme à la validation de la transaction : `SET CONSTRAINTS ALL IMMEDIATE` les joue sur les écritures déjà faites. Sans lui,
    // l'annulation de `essai` ne les jouerait jamais.
    const essaiImmediat = (texte, preparer) => essai(`${texte}; SET CONSTRAINTS ALL IMMEDIATE`, preparer);
    const cleTousScopes = async () => {
      if (cleIntegration) return cleIntegration;
      const { scopes } = await ok(appeler('get', '/admin/api-scopes'));
      const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST Clé J2a ${suffixe()}`, scopes }), 201);
      assert.match(cle.apiKey, /^iris_/);
      cleIntegration = cle.apiKey;
      return cleIntegration;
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
      sql = new pg.Client({ connectionString: cible.toString() });
      await sql.connect();
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      comptes.SA = { ...secours, auth: entete(jwt.sign({ id: secours.id }, process.env.JWT_SECRET)) };
      comptes.AD = await creerCompte('ADMIN', 'AD');
      comptes['AD-COM'] = await creerCompte('ADMIN', 'AD-COM', { estCommercial: true });
      comptes['CPT-FINANCE'] = await creerCompte('COMPTABLE', 'CPT-FINANCE', { accesFinance: true });
      comptes['TECH-SANS-FICHE'] = await creerCompte('TECHNICIEN', 'TECH-SANS-FICHE');
      for (const [cle, role] of [['DIR', 'DIRECTEUR'], ['RESP', 'RESPONSABLE'], ['CT', 'CONDUCTEUR_TRAVAUX'], ['TECH', 'TECHNICIEN'], ['AT', 'ASSISTANTE_TECHNIQUE'], ['COM', 'COMMERCIAL'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE']]) {
        comptes[cle] = await creerCompte(role, cle);
      }
      // Fiches intervenants (prénoms distincts, accent compris, pour lire le journal ; deux homonymes ; la fiche du technicien
      // reliée à son compte).
      const s = suffixe();
      for (const [cle, libelle, extra] of [['A', 'Alice'], ['B', 'Bruno'], ['C', 'Chloé'], ['D', 'David'], ['E', 'Émile'], ['M1', 'Martin'], ['M2', 'Martin'], ['TECH', 'Technicien', { userId: comptes.TECH.id }]]) {
        fiches[cle] = await prisma.intervenant.create({ data: { nom: `TEST Astreinte ${libelle} ${s}`, role: 'Technicien', tauxHoraireCharge: 40, ...(extra ?? {}) }, select: { id: true, nom: true } });
      }
      assert.equal(nom('M1'), nom('M2'), 'deux fiches homonymes');
      // Société au fuseau d'installation, réglé explicitement (ligne de la société créée par l'API).
      await ok(appeler('put', '/company', { fuseauHoraire: 'Europe/Paris' }));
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
              await new Promise((r) => setTimeout(r, 500 * essaiDrop));
            }
          }
        }
      } finally {
        await administrationPg.end().catch(() => {});
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Installation et module (cadrage : « module activable (désactivé à l'installation) » ; activation : super administrateur).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une migration absente ; un module activé à l'installation ; une relève inventée à l'installation (règle
    // permanente 1 : vide, Iris ne propose rien sans elle) ; des colonnes obligatoires ; une contrainte absente ; un module
    // annoncé actif à un compte autre que le super administrateur (qui y garde accès, comme au planning).
    test('installation : migration 20261226180000_astreintes appliquée, module désactivé et relève vide ; GET /api/modules rend astreintesActives (vrai pour le seul super administrateur) et astreintesActivesGlobal faux ; GET /api/parametres rend les trois champs', async () => {
      const { rows } = await sql.query(`SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '20261226180000_astreintes'`);
      assert.equal(rows.length, 1, 'migration du lot enregistrée');
      assert.ok(rows[0].finished_at && !rows[0].rolled_back_at, 'migration terminée, sans retour arrière');
      const colonnes = (await sql.query(`SELECT column_name AS c, data_type AS d, is_nullable AS n, column_default AS v FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'Parametres' AND column_name IN ('astreintesActives', 'releveAstreinteJour', 'releveAstreinteHeure') ORDER BY column_name`)).rows;
      assert.deepEqual(colonnes.map((c) => [c.c, c.d, c.n, c.v]), [
        ['astreintesActives', 'boolean', 'NO', 'false'], ['releveAstreinteHeure', 'text', 'YES', null], ['releveAstreinteJour', 'integer', 'YES', null],
      ]);
      const contraintes = (await sql.query(`SELECT conname FROM pg_constraint WHERE conname IN ('Parametres_releve_astreinte_check', 'Astreinte_sans_chevauchement', 'Astreinte_periode_check', 'AstreinteRoulement_rang_check')`)).rows.map((r) => r.conname);
      assert.deepEqual(trie(contraintes), trie(['AstreinteRoulement_rang_check', 'Astreinte_periode_check', 'Astreinte_sans_chevauchement', 'Parametres_releve_astreinte_check']));
      // Depuis le lot J-2b, le déclencheur de contrainte verifier_suite_astreinte s'ajoute (sa forme : section J-2b).
      const declencheur = (await sql.query(`SELECT tgname FROM pg_trigger WHERE tgrelid = '"Astreinte"'::regclass AND NOT tgisinternal`)).rows.map((r) => r.tgname);
      assert.deepEqual(trie(declencheur), ['garder_astreinte', 'verifier_suite_astreinte']);
      assert.deepEqual((await sql.query(`SELECT "astreintesActives" AS a, "releveAstreinteJour" AS j, "releveAstreinteHeure" AS h FROM "Parametres"`)).rows, [{ a: false, j: null, h: null }], 'une ligne de réglages, module désactivé, relève vide');
      assert.equal((await sql.query('SELECT count(*)::int AS n FROM "Astreinte"')).rows[0].n, 0, 'tableau vide');
      assert.equal((await sql.query('SELECT count(*)::int AS n FROM "AstreinteRoulement"')).rows[0].n, 0, 'roulement vide');
      for (const cle of ['AD', 'AD-COM', 'DIR', 'RESP', 'CT', 'AT', 'TECH', 'TECH-SANS-FICHE', 'COM', 'DC', 'AC', 'CPT', 'CPT-FINANCE']) {
        const modules = await ok(appeler('get', '/modules', undefined, auth(cle)));
        assert.deepEqual([modules.astreintesActives, modules.astreintesActivesGlobal], [false, false], `${cle} : module désactivé`);
      }
      const modulesSa = await ok(appeler('get', '/modules'));
      assert.deepEqual([modulesSa.astreintesActives, modulesSa.astreintesActivesGlobal], [true, false], 'super administrateur : accès gardé, module désactivé pour la société');
      const parametres = await ok(appeler('get', '/parametres'));
      assert.deepEqual([parametres.astreintesActives, parametres.releveAstreinteJour, parametres.releveAstreinteHeure], [false, null, null]);
    });

    // Écarte : une activation ouverte à l'administration ou au directeur (choix du cadrage : super administrateur) ; une chaîne
    // « true », 1 ou null lue comme oui ; un journal muet, ou écrit quand la valeur ne change pas ; un module coupé qui
    // supprimerait le tableau.
    test('activation du module par le super administrateur seul : booléen strict (400 au message exact, sans écriture), 403 aux autres comptes, 401 sans session ou par clé ; journal MODULES « Astreintes » à chaque changement effectif, rien quand la valeur ne change pas ; GET /api/modules suit', async () => {
      await etat({ module: false });
      for (const valeur of ['true', 1, null, 'oui', [], {}]) {
        await sansEcriture(() => appeler('put', '/modules', { astreintesActives: valeur }), 400, REFUS.modules, `astreintesActives = ${JSON.stringify(valeur)}`);
      }
      for (const cle of ['AD', 'AD-COM', 'DIR', 'RESP', 'CT', 'AT', 'TECH', 'COM', 'DC', 'AC', 'CPT', 'CPT-FINANCE']) {
        await sansEcriture(() => appeler('put', '/modules', { astreintesActives: true }, auth(cle)), 403, REFUS.superAdmin, `${cle} : activation`);
      }
      await sansEcriture(() => appeler('put', '/modules', { astreintesActives: true }, null), 401, REFUS.authentification, 'sans session');
      const cle = await cleTousScopes();
      await sansEcriture(() => appeler('put', '/modules', { astreintesActives: true }, entete(cle)), 401, REFUS.session, 'clé d’intégration');
      // Activation : réponse, base, journal.
      let avant = await idsJournal();
      const reponse = await ok(appeler('put', '/modules', { astreintesActives: true }));
      assert.deepEqual([reponse.astreintesActives, reponse.astreintesActivesGlobal], [true, true]);
      assert.equal((await sql.query(`SELECT "astreintesActives" AS a FROM "Parametres"`)).rows[0].a, true);
      assert.deepEqual(await nouvellesEntrees(avant), [{
        domaine: 'REGLAGES', type: 'MODULES', action: 'ACTIVATION', cibleId: null, cibleLibelle: 'Astreintes', avant: { astreintesActives: false }, apres: { astreintesActives: true }, detail: null, auteurId: secours.id,
      }]);
      for (const cle of ['AD', 'TECH', 'COM']) {
        const modules = await ok(appeler('get', '/modules', undefined, auth(cle)));
        assert.deepEqual([modules.astreintesActives, modules.astreintesActivesGlobal], [true, true], `${cle} : module actif`);
      }
      // Même valeur : rien au journal.
      avant = await idsJournal();
      await ok(appeler('put', '/modules', { astreintesActives: true }));
      assert.deepEqual(await nouvellesEntrees(avant), [], 'valeur inchangée : aucune entrée');
      // Désactivation avec le planning dans le même corps : une entrée par réglage changé ; le tableau n'est pas touché.
      await reglerRoulement(ids('A'));
      const astreinte = await poser('2027-03-01T07:00:00.000Z', '2027-03-08T07:00:00.000Z', 'A');
      avant = await idsJournal();
      const coupe = await ok(appeler('put', '/modules', { astreintesActives: false, planningActif: false }));
      assert.deepEqual([coupe.astreintesActivesGlobal, coupe.planningActifGlobal], [false, false]);
      const entrees = await nouvellesEntrees(avant);
      assert.deepEqual(trie(entrees.map((e) => `${e.action} ${e.cibleLibelle}`)), ['DESACTIVATION Astreintes', 'DESACTIVATION Planning']);
      assert.deepEqual(entrees.find((e) => e.cibleLibelle === 'Astreintes').apres, { astreintesActives: false });
      assert.deepEqual(await idsEnBase(), [astreinte], 'désactivé, le tableau reste');
      assert.deepEqual(await roulementEnBase(), [[1, 'A']], 'désactivé, le roulement reste');
      await ok(appeler('put', '/modules', { planningActif: true }));
    });

    // Écarte : une route du lot qui ne porterait pas la garde du module ; le super administrateur refusé (il prépare le module
    // pendant sa désactivation, comme le planning) ; un refus sans code ; la garde du module avant celles du commercial ou du
    // technicien ; des données supprimées par la désactivation (relues à la réactivation).
    test('module désactivé : chaque route /api/astreintes refuse 403 ASTREINTES_DESACTIVEES (code et message) aux comptes admis, sans écriture, après les refus du commercial et du technicien ; le super administrateur y accède ; réactivé, tableau et roulement sont intacts', async () => {
      await etat({ module: false, releve: { jour: 1, heure: '08:00' }, roulement: ['A', 'B'] });
      const une = await poser('2027-03-01T07:00:00.000Z', '2027-03-08T07:00:00.000Z', 'A');
      const autre = await poser('2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'B');
      for (const cle of ['AD', 'AD-COM', 'DIR', 'RESP', 'CT', 'AT']) {
        for (const [methode, chemin, corps] of routesDuLot(une, autre)) {
          await sansEcriture(() => appeler(methode, chemin, corps, auth(cle)), 403, REFUS.desactive, `${cle} : ${methode.toUpperCase()} ${chemin}`, 'ASTREINTES_DESACTIVEES');
        }
      }
      await sansEcriture(() => lire('2027-03-01', '2027-03-31', auth('TECH')), 403, REFUS.desactive, 'TECH : lecture', 'ASTREINTES_DESACTIVEES');
      for (const [methode, chemin, corps] of ecrituresDuLot(une, autre)) {
        await sansEcriture(() => appeler(methode, chemin, corps, auth('TECH')), 403, REFUS.technicien, `TECH : ${methode.toUpperCase()} ${chemin} (garde du technicien d'abord)`);
      }
      for (const [cle, message] of SANS_PLANNING()) {
        for (const [methode, chemin, corps] of routesDuLot(une, autre)) await sansEcriture(() => appeler(methode, chemin, corps, auth(cle)), 403, message, `${cle} : ${methode.toUpperCase()} ${chemin}`);
      }
      // Super administrateur : il lit et prépare.
      assert.equal((await ok(lire('2027-03-01', '2027-03-31'))).length, 2, 'super administrateur : tableau lu');
      assert.equal((await ok(appeler('get', '/astreintes/roulement'))).intervenants.length, 2, 'super administrateur : roulement lu');
      await ok(reglerRoulement(ids('A', 'B', 'C')));
      // Réactivé : tout est là pour l'administration.
      await sql.query(`UPDATE "Parametres" SET "astreintesActives" = true`);
      assert.deepEqual(depuisReponse(await ok(lire('2027-03-01', '2027-03-31', auth('AD')))), [
        ['2027-03-01T07:00:00.000Z', '2027-03-08T07:00:00.000Z', 'A', false], ['2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'B', false],
      ]);
      assert.deepEqual((await ok(appeler('get', '/astreintes/roulement', undefined, auth('AD')))).intervenants.map((l) => [l.rang, cleDeFiche(l.id)]), [[1, 'A'], [2, 'B'], [3, 'C']]);
    });

    // Écarte : une route du lot sans la garde du planning (une astreinte se lit au planning) ; la garde du module avant celle du
    // planning (son message serait trompeur) ; le super administrateur refusé.
    test('module Planning désactivé : chaque route /api/astreintes refuse 403 PLANNING_DESACTIVE aux comptes admis, avant la garde du module Astreintes ; le super administrateur y accède', async () => {
      for (const moduleAstreintes of [true, false]) {
        await etat({ module: moduleAstreintes, planning: false, roulement: ['A', 'B'] });
        const une = await poser('2027-03-01T07:00:00.000Z', '2027-03-08T07:00:00.000Z', 'A');
        const autre = await poser('2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'B');
        for (const cle of ['AD', 'DIR', 'RESP', 'CT', 'AT']) {
          for (const [methode, chemin, corps] of routesDuLot(une, autre)) {
            await sansEcriture(() => appeler(methode, chemin, corps, auth(cle)), 403, REFUS.planningCoupe, `${cle} : ${methode.toUpperCase()} ${chemin} (astreintes ${moduleAstreintes ? 'actives' : 'désactivées'})`, 'PLANNING_DESACTIVE');
          }
        }
        await sansEcriture(() => lire('2027-03-01', '2027-03-31', auth('TECH')), 403, REFUS.planningCoupe, 'TECH : lecture', 'PLANNING_DESACTIVE');
        assert.equal((await ok(lire('2027-03-01', '2027-03-31'))).length, 2, 'super administrateur : tableau lu');
      }
      await etat();
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Relève (PUT /api/parametres, `releveAstreinte` ; Q-J-2 : « la relève se fait au jour et à l'heure que vous réglez »).
    // ------------------------------------------------------------------------------------------------------------------

    // Valeurs hors de toute relève « habituelle » (lundi 08:00) : un réglage ignoré se voit. Écarte : un réglage réservé au seul
    // super administrateur ; une relève non relue par GET /api/parametres ou par GET /api/astreintes/roulement (lu par
    // l'encadrement du planning, qui ne lit pas les paramètres) ; un journal muet, qui reprend un champ inchangé, ou sans auteur ;
    // un champ absent qui effacerait la relève ; null qui ne l'effacerait pas.
    test('relève réglée par l’administration (super administrateur, administrateur, administrateur aussi commercial, directeur) : enregistrée, relue par GET /api/parametres et GET /api/astreintes/roulement, journalisée PARAMETRES avec les seuls champs changés et leur auteur ; absente, inchangée ; null l’efface', async () => {
      await etat();
      let avant = await idsJournal();
      const { res, tables } = await ecritureAdmise(() => reglerReleve({ jour: 5, heure: '17:45' }), 200, 'premier réglage');
      assert.deepEqual(tables, ['JournalAdministration', 'Parametres']);
      assert.deepEqual([res.body.releveAstreinteJour, res.body.releveAstreinteHeure], [5, '17:45']);
      assert.deepEqual(await releveEnBase(), { jour: 5, heure: '17:45' });
      const parametres = await ok(appeler('get', '/parametres'));
      assert.deepEqual([parametres.releveAstreinteJour, parametres.releveAstreinteHeure], [5, '17:45']);
      for (const cle of ['AT', 'RESP', 'CT']) assert.deepEqual((await ok(appeler('get', '/astreintes/roulement', undefined, auth(cle)))).releve, { jour: 5, heure: '17:45' }, `${cle} : relève lue avec le roulement`);
      assert.deepEqual(await nouvellesEntrees(avant), [{
        domaine: 'REGLAGES', type: 'PARAMETRES', action: 'MODIFICATION', cibleId: null, cibleLibelle: null,
        avant: { releveAstreinteJour: null, releveAstreinteHeure: null }, apres: { releveAstreinteJour: 5, releveAstreinteHeure: '17:45' }, detail: null, auteurId: secours.id,
      }]);
      // Chaque compte de l'administration change la relève à son tour (le jour seul, l'heure seule, puis les deux) : le journal ne
      // reprend que les champs changés.
      let precedent = { jour: 5, heure: '17:45' };
      for (const [cle, releve] of [['AD', { jour: 3, heure: '17:45' }], ['AD-COM', { jour: 3, heure: '06:30' }], ['DIR', { jour: 7, heure: '23:59' }], ['SA', { jour: 1, heure: '00:00' }]]) {
        avant = await idsJournal();
        await ok(reglerReleve(releve, auth(cle)));
        assert.deepEqual(await releveEnBase(), releve, `${cle} : relève en base`);
        const changesAvant = {}; const changesApres = {};
        if (precedent.jour !== releve.jour) { changesAvant.releveAstreinteJour = precedent.jour; changesApres.releveAstreinteJour = releve.jour; }
        if (precedent.heure !== releve.heure) { changesAvant.releveAstreinteHeure = precedent.heure; changesApres.releveAstreinteHeure = releve.heure; }
        const entrees = await nouvellesEntrees(avant);
        assert.deepEqual(entrees.map((e) => [e.type, e.avant, e.apres, e.auteurId]), [['PARAMETRES', changesAvant, changesApres, comptes[cle].id]], `${cle} : journal des seuls champs changés`);
        precedent = releve;
      }
      // Même relève : rien au journal. Champ absent : relève inchangée.
      avant = await idsJournal();
      await ok(reglerReleve({ jour: 1, heure: '00:00' }));
      await ok(appeler('put', '/parametres', { anticipationVisitesJours: null }));
      assert.deepEqual(await releveEnBase(), { jour: 1, heure: '00:00' }, 'champ absent : relève inchangée');
      assert.deepEqual((await nouvellesEntrees(avant)).filter((e) => JSON.stringify(e.apres ?? {}).includes('releve')), [], 'aucune entrée de relève');
      // null : effacée, journalisée.
      avant = await idsJournal();
      await ok(reglerReleve(null));
      assert.deepEqual(await releveEnBase(), { jour: null, heure: null });
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.avant, e.apres]), [[{ releveAstreinteJour: 1, releveAstreinteHeure: '00:00' }, { releveAstreinteJour: null, releveAstreinteHeure: null }]]);
      assert.equal((await ok(appeler('get', '/astreintes/roulement'))).releve, null, 'relève vide relue par le roulement');
    });

    // Écarte : un jour hors de 1 à 7 ou non entier, une heure hors du format HH:MM (« 8:00 », « 24:00 », « 12:60 », secondes),
    // un jour sans heure ou l'inverse, une chaîne, un nombre ou une liste lus comme une relève ; un refus au message générique ;
    // un réglage ouvert à l'encadrement du planning (assistante technique comprise) ou au technicien ; une clé d'intégration.
    test('relève refusée 400 au message exact pour une forme invalide, 403 hors de l’administration, 401 sans session ou par clé, sans écriture', async () => {
      await etat({ releve: { jour: 2, heure: '09:15' } });
      const invalides = [
        { jour: 0, heure: '08:00' }, { jour: 8, heure: '08:00' }, { jour: 1.5, heure: '08:00' }, { jour: '1', heure: '08:00' }, { jour: -1, heure: '08:00' },
        { jour: 1, heure: '8:00' }, { jour: 1, heure: '24:00' }, { jour: 1, heure: '12:60' }, { jour: 1, heure: '08:00:00' }, { jour: 1, heure: '08h00' }, { jour: 1, heure: 800 },
        { jour: 1 }, { heure: '08:00' }, { jour: null, heure: '08:00' }, { jour: 1, heure: null }, {}, [], [1, '08:00'], 'lundi 08:00', 1, true, false, '',
      ];
      for (const valeur of invalides) await sansEcriture(() => reglerReleve(valeur), 400, REFUS.releveForme, `relève ${JSON.stringify(valeur)}`);
      for (const cle of ['RESP', 'CT', 'AT', 'TECH', 'COM', 'DC', 'AC', 'CPT', 'CPT-FINANCE']) {
        await sansEcriture(() => reglerReleve({ jour: 4, heure: '10:00' }, auth(cle)), 403, REFUS.administration, `${cle} : réglage de la relève`);
      }
      await sansEcriture(() => reglerReleve({ jour: 4, heure: '10:00' }, null), 401, REFUS.authentification, 'sans session');
      const cle = await cleTousScopes();
      await sansEcriture(() => reglerReleve({ jour: 4, heure: '10:00' }, entete(cle)), 401, REFUS.session, 'clé d’intégration');
      assert.deepEqual(await releveEnBase(), { jour: 2, heure: '09:15' });
    });

    // Écarte : une contrainte absente ou trop lâche (jour sans heure, heure sans jour, jour 0 ou 8, heure « 8:00 », « 24:00 »,
    // « 12:60 », espace, secondes) ; à l'inverse, trop stricte (bornes 1 et 7, 00:00 et 23:59, relève vide).
    test('contrainte Parametres_releve_astreinte_check en SQL direct : refuse un jour sans heure ou l’inverse, un jour hors de 1 à 7, une heure hors du format HH:MM ; admet les bornes et la relève vide', async () => {
      await etat();
      const ecrire = (jour, heure) => essai(`UPDATE "Parametres" SET "releveAstreinteJour" = ${jour === null ? 'NULL' : jour}, "releveAstreinteHeure" = ${heure === null ? 'NULL' : `'${heure}'`} WHERE "id" = 'singleton'`);
      for (const [jour, heure] of [[1, null], [null, '08:00'], [0, '08:00'], [8, '08:00'], [-1, '08:00'], [1, '8:00'], [1, '24:00'], [1, '12:60'], [1, '08:00:00'], [1, ' 08:00'], [1, '08:00 '], [1, '0800'], [1, '']]) {
        const erreur = await ecrire(jour, heure);
        assert.deepEqual([erreur?.code, erreur?.contrainte], ['23514', 'Parametres_releve_astreinte_check'], `${jour} ${JSON.stringify(heure)} : ${erreur?.message}`);
      }
      for (const [jour, heure] of [[1, '00:00'], [7, '23:59'], [5, '17:45'], [null, null]]) assert.equal(await ecrire(jour, heure), null, `${jour} ${heure} admis`);
      assert.deepEqual(await releveEnBase(), { jour: null, heure: null }, 'essais annulés');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Droits (choix par défaut du cadrage, à confirmer, règle 5).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : un technicien qui lirait les astreintes proposées (non validées) ou celles des autres (cadrage : « technicien : ses
    // astreintes ») ; un technicien sans fiche qui lirait tout ; un encadrement du planning qui ne verrait que les publiées (il
    // valide les propositions) ; une réponse qui porterait d'autres champs.
    test('lecture du tableau : les lecteurs du planning (super administrateur, administration, directeur, responsable, conducteur de travaux, assistante technique) lisent publiées et proposées ; le technicien relié à sa fiche ne lit que ses astreintes publiées, celui sans fiche aucune ; sans écriture', async () => {
      await etat({ roulement: ['TECH', 'A'] });
      await poser('2027-03-01T07:00:00.000Z', '2027-03-08T07:00:00.000Z', 'TECH', true);
      await poser('2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'TECH', false);
      await poser('2027-03-15T07:00:00.000Z', '2027-03-22T07:00:00.000Z', 'A', true);
      await poser('2027-03-22T07:00:00.000Z', '2027-03-29T06:00:00.000Z', 'A', false);
      const toutes = [
        ['2027-03-01T07:00:00.000Z', '2027-03-08T07:00:00.000Z', 'TECH', true], ['2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'TECH', false],
        ['2027-03-15T07:00:00.000Z', '2027-03-22T07:00:00.000Z', 'A', true], ['2027-03-22T07:00:00.000Z', '2027-03-29T06:00:00.000Z', 'A', false],
      ];
      for (const cle of ECRIVAINS) {
        const res = await sansEcriture(() => lire('2027-03-01', '2027-03-31', auth(cle)), 200, undefined, `${cle} : lecture`);
        assert.deepEqual(depuisReponse(res.body), toutes, `${cle} : tout le tableau`);
        for (const a of res.body) {
          // Lot J-2b : la marque `remplacement` s'ajoute aux champs.
          assert.deepEqual(trie(Object.keys(a)), ['debut', 'fin', 'id', 'intervenant', 'publiee', 'remplacement'], `${cle} : champs d'une astreinte`);
          assert.equal(a.remplacement, false, `${cle} : aucune astreinte née d'un remplacement`);
          assert.deepEqual(trie(Object.keys(a.intervenant)), ['id', 'nom'], `${cle} : champs du technicien`);
        }
      }
      const tech = await sansEcriture(() => lire('2027-03-01', '2027-03-31', auth('TECH')), 200, undefined, 'TECH : lecture');
      assert.deepEqual(depuisReponse(tech.body), [toutes[0]], 'technicien : sa seule astreinte publiée');
      assert.equal(tech.body[0].intervenant.nom, nom('TECH'));
      assert.deepEqual((await sansEcriture(() => lire('2027-03-01', '2027-03-31', auth('TECH-SANS-FICHE')), 200, undefined, 'TECH-SANS-FICHE : lecture')).body, [], 'technicien sans fiche : rien');
    });

    // Écarte : une route ouverte aux types sans planning (commercial, directeur commercial, assistante commerciale, comptable,
    // même avec l'accès financier) ; une route ouverte sans session, avec un jeton d'un autre secret ou par une clé d'intégration
    // portant tous les scopes ; une route /api/v1.
    test('chaque route /api/astreintes : 403 au commercial, au directeur commercial, à l’assistante commerciale et au comptable (avec ou sans accès financier) ; 401 sans session, avec un jeton invalide ou une clé d’intégration ; aucune route /api/v1 ; sans écriture', async () => {
      await etat({ releve: { jour: 1, heure: '08:00' }, roulement: ['A', 'B'] });
      const une = await poser('2027-03-01T07:00:00.000Z', '2027-03-08T07:00:00.000Z', 'A');
      const autre = await poser('2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'B');
      const cle = await cleTousScopes();
      for (const [methode, chemin, corps] of routesDuLot(une, autre)) {
        const quoi = `${methode.toUpperCase()} ${chemin}`;
        for (const [compte, message] of SANS_PLANNING()) await sansEcriture(() => appeler(methode, chemin, corps, auth(compte)), 403, message, `${compte} : ${quoi}`);
        await sansEcriture(() => appeler(methode, chemin, corps, null), 401, REFUS.authentification, `sans session : ${quoi}`);
        await sansEcriture(() => appeler(methode, chemin, corps, entete(jwt.sign({ id: comptes.AD.id }, 'autre-secret'))), 401, REFUS.session, `jeton d’un autre secret : ${quoi}`);
        await sansEcriture(() => appeler(methode, chemin, corps, entete(cle)), 401, REFUS.session, `clé d’intégration : ${quoi}`);
        await sansEcriture(() => appeler(methode, `/v1${chemin}`, corps, entete(cle)), 404, undefined, `clé d’intégration sur /api/v1 : ${quoi}`);
      }
    });

    // Écarte : une écriture ouverte au technicien (cadrage : il lit ses astreintes) ; une écriture refusée à l'assistante
    // technique (« gère le planning »), au responsable ou au conducteur de travaux (garde d'écriture du planning) ; un journal au
    // nom d'un autre compte.
    test('écritures : 403 au technicien (avec ou sans fiche) sur les sept écritures sans écriture ; admises au super administrateur, à l’administration, au directeur, au responsable, au conducteur de travaux et à l’assistante technique, chaque entrée du journal à leur nom', async () => {
      await etat({ releve: { jour: 1, heure: '08:00' }, roulement: ['A', 'B'] });
      const une = await poser('2027-03-01T07:00:00.000Z', '2027-03-08T07:00:00.000Z', 'A');
      const autre = await poser('2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'B');
      for (const tech of ['TECH', 'TECH-SANS-FICHE']) {
        for (const [methode, chemin, corps] of ecrituresDuLot(une, autre)) {
          await sansEcriture(() => appeler(methode, chemin, corps, auth(tech)), 403, REFUS.technicien, `${tech} : ${methode.toUpperCase()} ${chemin}`);
        }
      }
      for (const cle of ECRIVAINS) {
        await etat({ releve: { jour: 1, heure: '08:00' } });
        const avant = await idsJournal();
        await sousHorloge('2027-03-10T11:00:00.000Z', async () => {
          await ok(reglerRoulement(ids('A', 'B', 'C'), auth(cle)));
          assert.equal((await ok(appeler('get', '/astreintes/roulement', undefined, auth(cle)))).intervenants.length, 3, `${cle} : roulement lu`);
          const [p1, p2, p3] = await ok(proposer(3, auth(cle)), 201);
          await ok(appeler('patch', `/astreintes/${p1.id}`, { intervenantId: fiches.D.id }, auth(cle)));
          await ok(appeler('post', '/astreintes/echanges', { premiereId: p2.id, secondeId: p3.id }, auth(cle)));
          await ok(appeler('delete', `/astreintes/${p3.id}`, undefined, auth(cle)));
          assert.deepEqual(await ok(appeler('post', '/astreintes/publication', {}, auth(cle))), { publiees: 2 });
        });
        assert.deepEqual(await enBase(), [
          ['2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'D', true], ['2027-03-15T07:00:00.000Z', '2027-03-22T07:00:00.000Z', 'C', true],
        ], `${cle} : tableau après ses écritures`);
        const entrees = await nouvellesEntrees(avant);
        assert.deepEqual(entrees.map((e) => [e.type, e.action, e.auteurId]), ['ROULEMENT', 'PROPOSITION', 'MODIFICATION', 'ECHANGE', 'SUPPRESSION', 'PUBLICATION'].map((action) => ['ASTREINTE', action, comptes[cle].id]), `${cle} : journal à son nom`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Lecture du tableau : plage en jours civils de la société, 92 jours au plus.
    // ------------------------------------------------------------------------------------------------------------------

    // Astreintes accolées : E1 finit le lundi 01-03-2027 à 08:00 (Paris) ; E2 finit le 09-03-2027 à 00:30 (Paris, 08-03 23:30 UTC) ;
    // E3 finit à minuit pile (16-03-2027 00:00 Paris, 15-03 23:00 UTC), où E4 commence.
    // Écarte : des bornes en jours UTC (E2 manquerait le 09-03, puisqu'elle finit le 08-03 en UTC) ; une fin incluse (E3 serait
    // lue le 16-03, alors qu'elle finit à minuit) ; un début inclus à la borne de fin (E4 serait lue le 15-03) ; une plage sans
    // borne ou au-delà de 92 jours ; une date JJ-MM-AAAA refusée.
    test('lecture : astreintes qui chevauchent les jours demandés, bornes au fuseau de la société, fin exclue ; JJ-MM-AAAA et AAAA-MM-JJ admis ; 92 jours au plus ; plage invalide refusée 400 au message exact', async () => {
      await etat();
      await poser('2027-02-22T07:00:00.000Z', '2027-03-01T07:00:00.000Z', 'A');
      await poser('2027-03-01T07:00:00.000Z', '2027-03-08T23:30:00.000Z', 'B');
      await poser('2027-03-08T23:30:00.000Z', '2027-03-15T23:00:00.000Z', 'C');
      await poser('2027-03-15T23:00:00.000Z', '2027-03-22T07:00:00.000Z', 'D');
      const lues = async (start, end) => (await ok(lire(start, end))).map((a) => cleDeFiche(a.intervenant.id));
      assert.deepEqual(await lues('09-03-2027', '09-03-2027'), ['B', 'C'], '09-03 : E2 (finit à 00:30) et E3');
      assert.deepEqual(await lues('2027-03-16', '2027-03-16'), ['D'], '16-03 : E3 finit à minuit, exclue');
      assert.deepEqual(await lues('2027-03-15', '2027-03-15'), ['C'], '15-03 : E4 commence à minuit du 16, exclue');
      assert.deepEqual(await lues('2027-02-01', '2027-02-28'), ['A'], 'février : E1 seule');
      assert.deepEqual(await lues('01-03-2027', '01-03-2027'), ['A', 'B'], '01-03 : relève à 08:00');
      assert.deepEqual(await lues('2027-01-01', '2027-04-02'), ['A', 'B', 'C', 'D'], '92 jours admis');
      await sansEcriture(() => lire('2027-01-01', '2027-04-03'), 400, REFUS.trop, '93 jours');
      for (const requete of ['start=2027-03-10&end=2027-03-09', 'start=2027-03-10', 'end=2027-03-10', '', 'start=2027-02-30&end=2027-03-01', 'start=31%2F03%2F2027&end=2027-04-01', 'start=demain&end=2027-04-01']) {
        await sansEcriture(() => appeler('get', `/astreintes${requete ? `?${requete}` : ''}`), 400, REFUS.plage, `plage « ${requete} »`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Liste du roulement (Q-J-3 : « Iris suit l'ordre de la liste » ; Q-J-6 : « Une seule liste de roulement »).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une liste ajoutée à l'ancienne au lieu de la remplacer ; un ordre perdu ; une liste vide refusée ; un journal en
    // identifiants (illisible) ou écrit quand la liste ne change pas ; un journal sans auteur ou sous un autre type.
    test('roulement : la liste se remplace d’un bloc, dans l’ordre donné ; relue par GET avec rangs, noms et relève ; journal ASTREINTE « ROULEMENT » avec la liste avant et après en noms, seulement quand elle change ; liste vide admise', async () => {
      await etat({ releve: { jour: 5, heure: '17:45' } });
      assert.deepEqual(await ok(appeler('get', '/astreintes/roulement')), { releve: { jour: 5, heure: '17:45' }, intervenants: [] });
      let avant = await idsJournal();
      const { res, tables } = await ecritureAdmise(() => reglerRoulement(ids('B', 'C', 'A')), 200, 'première liste');
      assert.deepEqual(tables, ['AstreinteRoulement', 'JournalAdministration']);
      assert.deepEqual(res.body, { intervenants: [nom('B'), nom('C'), nom('A')] });
      assert.deepEqual(await roulementEnBase(), [[1, 'B'], [2, 'C'], [3, 'A']]);
      assert.deepEqual(await ok(appeler('get', '/astreintes/roulement')), {
        releve: { jour: 5, heure: '17:45' },
        intervenants: [{ rang: 1, id: fiches.B.id, nom: nom('B') }, { rang: 2, id: fiches.C.id, nom: nom('C') }, { rang: 3, id: fiches.A.id, nom: nom('A') }],
      });
      assert.deepEqual(await nouvellesEntrees(avant), [{
        domaine: 'REGLAGES', type: 'ASTREINTE', action: 'ROULEMENT', cibleId: null, cibleLibelle: 'Liste du roulement',
        avant: { roulement: [] }, apres: { roulement: [nom('B'), nom('C'), nom('A')] }, detail: null, auteurId: secours.id,
      }]);
      // Même liste : aucune entrée, même contenu.
      avant = await idsJournal();
      await ok(reglerRoulement(ids('B', 'C', 'A')));
      assert.deepEqual(await nouvellesEntrees(avant), [], 'liste inchangée : aucune entrée');
      assert.deepEqual(await roulementEnBase(), [[1, 'B'], [2, 'C'], [3, 'A']]);
      // Remplacement (retrait, ajout, nouvel ordre), par l'assistante technique.
      avant = await idsJournal();
      await ok(reglerRoulement(ids('D', 'A'), auth('AT')));
      assert.deepEqual(await roulementEnBase(), [[1, 'D'], [2, 'A']], 'liste remplacée, non complétée');
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.avant, e.apres, e.auteurId]), [[{ roulement: [nom('B'), nom('C'), nom('A')] }, { roulement: [nom('D'), nom('A')] }, comptes.AT.id]]);
      // Liste vide admise.
      avant = await idsJournal();
      assert.deepEqual(await ok(reglerRoulement([])), { intervenants: [] });
      assert.deepEqual(await roulementEnBase(), []);
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.action, e.avant, e.apres]), [['ROULEMENT', { roulement: [nom('D'), nom('A')] }, { roulement: [] }]]);
    });

    // Écarte : un doublon admis (une fiche deux fois dans l'ordre) ; une fiche inconnue écartée en silence ; un corps qui n'est
    // pas une liste lu comme une liste vide (il effacerait le roulement).
    test('roulement refusé 400 au message exact : corps qui n’est pas une liste de fiches, identifiant vide ou non textuel, doublon, fiche introuvable ; sans écriture', async () => {
      await etat({ roulement: ['A', 'B'] });
      for (const corps of [{}, { intervenantIds: null }, { intervenantIds: fiches.A.id }, { intervenantIds: { 0: fiches.A.id } }, { intervenantIds: [1] }, { intervenantIds: [''] }, { intervenantIds: [fiches.A.id, null] }, { intervenantIds: [fiches.A.id, fiches.B.id, fiches.A.id] }]) {
        await sansEcriture(() => appeler('put', '/astreintes/roulement', corps), 400, REFUS.roulementForme, `corps ${JSON.stringify(corps)}`);
      }
      for (const inconnu of [randomUUID(), 'pas-un-identifiant']) {
        await sansEcriture(() => reglerRoulement([fiches.A.id, inconnu]), 400, REFUS.roulementInconnu, `fiche ${inconnu}`);
      }
      assert.deepEqual(await roulementEnBase(), [[1, 'A'], [2, 'B']]);
    });

    // Deux fiches homonymes (« Martin ») échangées : la liste change (l'ordre des fiches), ses noms non. Écarte : un changement de
    // la liste qui ne laisserait aucune trace au journal (cadrage : écritures journalisées ; consigne : « journal ASTREINTE … seulement
    // si la liste change »).
    test('roulement : échanger deux fiches homonymes change la liste et laisse une entrée au journal', async () => {
      await etat({ roulement: ['M1', 'A', 'M2'] });
      const avant = await idsJournal();
      await ok(reglerRoulement(ids('M2', 'A', 'M1')));
      assert.deepEqual(await roulementEnBase(), [[1, 'M2'], [2, 'A'], [3, 'M1']], 'ordre des fiches changé');
      assert.equal((await nouvellesEntrees(avant)).filter((e) => e.type === 'ASTREINTE' && e.action === 'ROULEMENT').length, 1, 'liste changée : une entrée au journal');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Proposition du roulement (Q-J-3 : « Iris suit l'ordre de la liste pour les semaines à venir » ; Q-J-2 : « Une semaine »,
    // relève au jour et à l'heure réglés).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : un nombre de semaines non entier, nul, négatif, au-delà de 13 ou textuel admis ; une proposition sans relève (Iris
    // n'invente pas de jour ni d'heure) ou sans liste ; un refus écrit en partie ; un ordre des refus où la relève masquerait la
    // forme. À l'inverse, 13 semaines (la borne) refusées.
    test('proposition refusée : semaines hors de 1 à 13 (400) avant relève absente (409) avant liste vide (409), aux messages exacts, sans écriture ; 13 semaines admises', async () => {
      await etat();
      for (const semaines of [0, 14, -1, 1.5, '3', null, undefined, true, [2]]) {
        await sansEcriture(() => appeler('post', '/astreintes/propositions', semaines === undefined ? {} : { semaines }), 400, REFUS.semaines, `semaines ${JSON.stringify(semaines)}`);
      }
      await sansEcriture(() => proposer(2), 409, REFUS.releveAbsente, 'sans relève ni liste');
      await etat({ roulement: ['A'] });
      await sansEcriture(() => proposer(2), 409, REFUS.releveAbsente, 'sans relève');
      await etat({ releve: { jour: 1, heure: '08:00' } });
      await sansEcriture(() => proposer(2), 409, REFUS.roulementVide, 'liste vide');
      await sansEcriture(() => proposer(14), 400, REFUS.semaines, '14 semaines, liste vide : 400 d’abord');
      await etat({ releve: { jour: 1, heure: '08:00' }, roulement: ['A', 'B'] });
      const creees = await sousHorloge('2027-03-10T11:00:00.000Z', async () => ok(proposer(13), 201));
      assert.equal(creees.length, 13, '13 astreintes');
      const lignes = await enBase();
      assert.equal(lignes.length, 13);
      assert.deepEqual(lignes[0].slice(0, 2), ['2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z'], 'première : relève en cours (lundi 08-03 08:00)');
      assert.deepEqual(lignes[12].slice(0, 2), ['2027-05-31T06:00:00.000Z', '2027-06-07T06:00:00.000Z'], 'treizième : lundi 31-05 08:00 (heure d’été)');
      lignes.forEach((l, i) => {
        if (i) assert.equal(l[0], lignes[i - 1][1], `période ${i + 1} accolée à la précédente`);
        assert.equal(l[2], i % 2 ? 'B' : 'A', `période ${i + 1} : technicien en boucle`);
        assert.equal(l[3], false, 'proposée, non publiée');
      });
    });

    // Relève le vendredi à 17:45 (Paris), horloge figée le mercredi 10-03-2027 à 12:00 (Paris, 11:00 UTC) : la relève en cours est
    // celle du vendredi 05-03-2027 17:45 (16:45 UTC), passée. Écarte : une première période qui commencerait maintenant
    // (10-03 11:00 UTC) ou à la relève suivante (12-03, en laissant la semaine en cours sans astreinte) ; une relève lue en UTC
    // (17:45 UTC) ou à minuit ; des techniciens pris ailleurs qu'en tête de liste ; un journal sans dates lisibles. Puis la minute
    // d'avant la relève (relève de la semaine précédente) et la relève exacte (elle commence).
    test('première proposition : depuis la relève en cours, qui peut être passée, chaque période d’une relève à la suivante, techniciens dans l’ordre de la liste ; réponse, base et journal ASTREINTE « PROPOSITION » aux dates JJ-MM-AAAA HH:MM de la société', async () => {
      await etat({ releve: { jour: 5, heure: '17:45' }, roulement: ['A', 'B', 'C'] });
      const avant = await idsJournal();
      const { res, tables } = await sousHorloge('2027-03-10T11:00:00.000Z', () => ecritureAdmise(() => proposer(3), 201, 'proposition'));
      assert.deepEqual(tables, ['Astreinte', 'JournalAdministration']);
      const attendu = [
        ['2027-03-05T16:45:00.000Z', '2027-03-12T16:45:00.000Z', 'A', false], // ven. 05-03 17:45 → ven. 12-03 17:45
        ['2027-03-12T16:45:00.000Z', '2027-03-19T16:45:00.000Z', 'B', false],
        ['2027-03-19T16:45:00.000Z', '2027-03-26T16:45:00.000Z', 'C', false],
      ];
      assert.deepEqual(depuisReponse(res.body), attendu, 'réponse');
      for (const a of res.body) {
        // Lot J-2b : la marque `remplacement`, fausse pour une astreinte proposée par le roulement.
        assert.deepEqual(trie(Object.keys(a)), ['debut', 'fin', 'id', 'intervenant', 'publiee', 'remplacement']);
        assert.equal(a.remplacement, false);
        assert.equal(a.intervenant.nom, nom(cleDeFiche(a.intervenant.id)));
      }
      assert.deepEqual(await enBase(), attendu, 'base');
      assert.deepEqual(await nouvellesEntrees(avant), [{
        domaine: 'REGLAGES', type: 'ASTREINTE', action: 'PROPOSITION', cibleId: null, cibleLibelle: 'Tableau des astreintes', avant: null, apres: null,
        detail: `3 astreinte(s) proposée(s) : du 05-03-2027 17:45 au 12-03-2027 17:45, ${nom('A')} ; du 12-03-2027 17:45 au 19-03-2027 17:45, ${nom('B')} ; du 19-03-2027 17:45 au 26-03-2027 17:45, ${nom('C')}.`,
        auteurId: secours.id,
      }]);
      // Une minute avant la relève : la relève en cours est celle de la semaine précédente (ven. 26-02 17:45).
      await etat({ releve: { jour: 5, heure: '17:45' }, roulement: ['A', 'B', 'C'] });
      await sousHorloge('2027-03-05T16:44:00.000Z', async () => ok(proposer(1), 201));
      assert.deepEqual(await enBase(), [['2027-02-26T16:45:00.000Z', '2027-03-05T16:45:00.000Z', 'A', false]], 'minute d’avant la relève');
      // À la relève exacte : elle commence.
      await etat({ releve: { jour: 5, heure: '17:45' }, roulement: ['A', 'B', 'C'] });
      await sousHorloge('2027-03-05T16:45:00.000Z', async () => ok(proposer(1), 201));
      assert.deepEqual(await enBase(), [['2027-03-05T16:45:00.000Z', '2027-03-12T16:45:00.000Z', 'A', false]], 'relève exacte');
    });

    // Suite de la proposition précédente (relève ven. 17:45) : la liste gagne D en fin. Attendu C, D, A : la suite du technicien
    // de la dernière astreinte (B), en boucle ; la deuxième période traverse le passage à l'heure d'été (28-03-2027) : 167 heures.
    // Puis la dernière astreinte change de technicien (A → C) : la proposition suivante part de C (D), et non du rang suivant
    // dans la rotation (B). Écarte : une proposition qui repartirait de la tête de liste (A, B, C) ou de la relève en cours (elle
    // chevaucherait le tableau) ; une suite comptée par un compteur de rotation qui ignorerait le changement de technicien ; une
    // semaine de 168 heures fixes (02-04 16:45 UTC).
    test('propositions suivantes : à la suite de la dernière astreinte, technicien suivant celui de la dernière astreinte (après un changement de technicien compris), en boucle', async () => {
      await etat({ releve: { jour: 5, heure: '17:45' }, roulement: ['A', 'B', 'C'] });
      await sousHorloge('2027-03-10T11:00:00.000Z', async () => {
        await ok(proposer(2), 201);
        await ok(reglerRoulement(ids('A', 'B', 'C', 'D')));
        const suite = await ok(proposer(3), 201);
        assert.deepEqual(depuisReponse(suite), [
          ['2027-03-19T16:45:00.000Z', '2027-03-26T16:45:00.000Z', 'C', false],
          ['2027-03-26T16:45:00.000Z', '2027-04-02T15:45:00.000Z', 'D', false], // ven. 26-03 17:45 CET → ven. 02-04 17:45 CEST
          ['2027-04-02T15:45:00.000Z', '2027-04-09T15:45:00.000Z', 'A', false],
        ]);
        assert.equal(heures('2027-03-26T16:45:00.000Z', '2027-04-02T15:45:00.000Z'), 167);
        await ok(appeler('patch', `/astreintes/${suite[2].id}`, { intervenantId: fiches.C.id }));
        assert.deepEqual(depuisReponse(await ok(proposer(1), 201)), [['2027-04-09T15:45:00.000Z', '2027-04-16T15:45:00.000Z', 'D', false]], 'après C vient D');
      });
      assert.deepEqual((await enBase()).map((l) => l[2]), ['A', 'B', 'C', 'D', 'C', 'D']);
    });

    // Relève le lundi à 08:00 (Paris). Heure d'été (dimanche 28-03-2027) : du lundi 22-03 08:00 CET (07:00 UTC) au lundi 29-03 08:00
    // CEST (06:00 UTC), 167 heures ; heure d'hiver (dimanche 31-10-2027) : du lundi 25-10 08:00 CEST (06:00 UTC) au lundi 01-11
    // 08:00 CET (07:00 UTC), 169 heures. Écarte : une semaine de 7 × 24 heures (fin le 29-03 à 09:00 ou le 01-11 à 07:00, heure de
    // Paris) ; une relève lue en UTC (08:00 UTC) ; le fuseau de la machine.
    test('passages à l’heure d’été et d’hiver : chaque période va d’une relève à la suivante en heure locale de la société, 7 jours civils, soit 167 ou 169 heures ; journal en heure locale', async () => {
      await etat({ releve: { jour: 1, heure: '08:00' }, roulement: ['A', 'B'] });
      let avant = await idsJournal();
      await sousHorloge('2027-03-24T08:00:00.000Z', async () => ok(proposer(2), 201));
      assert.deepEqual(await enBase(), [
        ['2027-03-22T07:00:00.000Z', '2027-03-29T06:00:00.000Z', 'A', false],
        ['2027-03-29T06:00:00.000Z', '2027-04-05T06:00:00.000Z', 'B', false],
      ]);
      assert.deepEqual([heures('2027-03-22T07:00:00.000Z', '2027-03-29T06:00:00.000Z'), heures('2027-03-29T06:00:00.000Z', '2027-04-05T06:00:00.000Z')], [167, 168]);
      assert.equal((await nouvellesEntrees(avant))[0].detail, `2 astreinte(s) proposée(s) : du 22-03-2027 08:00 au 29-03-2027 08:00, ${nom('A')} ; du 29-03-2027 08:00 au 05-04-2027 08:00, ${nom('B')}.`);
      await etat({ releve: { jour: 1, heure: '08:00' }, roulement: ['A', 'B'] });
      avant = await idsJournal();
      await sousHorloge('2027-10-27T08:00:00.000Z', async () => ok(proposer(2), 201));
      assert.deepEqual(await enBase(), [
        ['2027-10-25T06:00:00.000Z', '2027-11-01T07:00:00.000Z', 'A', false],
        ['2027-11-01T07:00:00.000Z', '2027-11-08T07:00:00.000Z', 'B', false],
      ]);
      assert.equal(heures('2027-10-25T06:00:00.000Z', '2027-11-01T07:00:00.000Z'), 169);
      assert.equal((await nouvellesEntrees(avant))[0].detail, `2 astreinte(s) proposée(s) : du 25-10-2027 08:00 au 01-11-2027 08:00, ${nom('A')} ; du 01-11-2027 08:00 au 08-11-2027 08:00, ${nom('B')}.`);
    });

    // Fuseau réglé par la société. America/Miquelon passe à l'heure d'été le 14-03-2027 (UTC−3 → UTC−2), deux semaines avant
    // Paris : du lundi 08-03 08:00 (11:00 UTC) au lundi 15-03 08:00 (10:00 UTC), 167 heures. Pacific/Noumea (UTC+11) : le lundi
    // 08-03 08:00 est le dimanche 07-03 21:00 UTC ; horloge figée le 07-03 à 22:00 UTC (lundi 09:00 à Nouméa). Écarte : le fuseau
    // de Paris codé en dur (relève à 07:00 UTC, 168 heures cette semaine-là) ; le jour civil UTC (le dimanche 07-03 donnerait la
    // relève du lundi 01-03).
    test('fuseau de la société : relève et passage à l’heure d’été lus dans le fuseau réglé (Miquelon, Nouméa), et non dans celui de Paris ni en UTC ; journal en heure de la société', async () => {
      try {
        await ok(appeler('put', '/company', { fuseauHoraire: 'America/Miquelon' }));
        await etat({ releve: { jour: 1, heure: '08:00' }, roulement: ['A', 'B'] });
        let avant = await idsJournal();
        await sousHorloge('2027-03-10T15:00:00.000Z', async () => ok(proposer(2), 201));
        assert.deepEqual(await enBase(), [
          ['2027-03-08T11:00:00.000Z', '2027-03-15T10:00:00.000Z', 'A', false],
          ['2027-03-15T10:00:00.000Z', '2027-03-22T10:00:00.000Z', 'B', false],
        ]);
        assert.equal((await nouvellesEntrees(avant)).find((e) => e.action === 'PROPOSITION').detail, `2 astreinte(s) proposée(s) : du 08-03-2027 08:00 au 15-03-2027 08:00, ${nom('A')} ; du 15-03-2027 08:00 au 22-03-2027 08:00, ${nom('B')}.`);
        await ok(appeler('put', '/company', { fuseauHoraire: 'Pacific/Noumea' }));
        await etat({ releve: { jour: 1, heure: '08:00' }, roulement: ['A', 'B'] });
        avant = await idsJournal();
        await sousHorloge('2027-03-07T22:00:00.000Z', async () => ok(proposer(1), 201));
        assert.deepEqual(await enBase(), [['2027-03-07T21:00:00.000Z', '2027-03-14T21:00:00.000Z', 'A', false]]);
        assert.equal((await nouvellesEntrees(avant)).find((e) => e.action === 'PROPOSITION').detail, `1 astreinte(s) proposée(s) : du 08-03-2027 08:00 au 15-03-2027 08:00, ${nom('A')}.`);
        // Plage de lecture au fuseau de Nouméa : le 15-03 (local) commence le 14-03 à 13:00 UTC, avant la fin de l'astreinte.
        assert.equal((await ok(lire('2027-03-15', '2027-03-15'))).length, 1, 'lue le 15-03, heure de Nouméa');
      } finally {
        await ok(appeler('put', '/company', { fuseauHoraire: 'Europe/Paris' }));
      }
    });

    // Relève lundi 08:00 ; une semaine proposée (08-03 → 15-03). La relève passe au vendredi 18:00 : l'astreinte déjà au tableau ne
    // change pas ; la proposition suivante commence à la fin de la dernière (lundi 15-03 08:00, 07:00 UTC) et va jusqu'à la nouvelle
    // relève (vendredi 19-03 18:00, 17:00 UTC), 106 heures, puis une semaine pleine. Écarte : une première période d'une semaine
    // pleine jusqu'au lundi 22-03 ; une période qui partirait de la nouvelle relève (trou du 15 au 19-03) ou de la relève en cours
    // (vendredi 05-03 : chevauchement) ; un changement de relève qui réécrirait le tableau.
    test('relève changée entre deux propositions : l’astreinte au tableau est inchangée, la première période suivante est raccourcie jusqu’à la nouvelle relève, puis des semaines pleines', async () => {
      await etat({ releve: { jour: 1, heure: '08:00' }, roulement: ['A', 'B', 'C'] });
      await sousHorloge('2027-03-10T11:00:00.000Z', async () => {
        await ok(proposer(1), 201);
        const { tables } = await ecritureAdmise(() => reglerReleve({ jour: 5, heure: '18:00' }), 200, 'relève changée');
        assert.deepEqual(tables, ['JournalAdministration', 'Parametres'], 'le tableau n’est pas réécrit');
        const avant = await idsJournal();
        await ok(proposer(2), 201);
        assert.equal((await nouvellesEntrees(avant))[0].detail, `2 astreinte(s) proposée(s) : du 15-03-2027 08:00 au 19-03-2027 18:00, ${nom('B')} ; du 19-03-2027 18:00 au 26-03-2027 18:00, ${nom('C')}.`);
      });
      assert.deepEqual(await enBase(), [
        ['2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'A', false],
        ['2027-03-15T07:00:00.000Z', '2027-03-19T17:00:00.000Z', 'B', false],
        ['2027-03-19T17:00:00.000Z', '2027-03-26T17:00:00.000Z', 'C', false],
      ]);
      assert.equal(heures('2027-03-15T07:00:00.000Z', '2027-03-19T17:00:00.000Z'), 106);
    });

    // Une semaine proposée le 10-03-2027 (08-03 → 15-03, A) ; horloge avancée au mercredi 07-04-2027 : la dernière astreinte est
    // finie avant la relève en cours (lundi 05-04 08:00 CEST, 06:00 UTC). Lecture retenue (commentaire de la route : « à la suite
    // de la dernière astreinte, ou depuis la relève en cours s'il n'en reste aucune à venir ») : la proposition part de la relève
    // en cours, avec le technicien suivant (B). Écarte : des semaines passées proposées depuis la fin de la dernière (15-03) ; un
    // retour en tête de liste.
    test('dernière astreinte finie avant la relève en cours : la proposition part de la relève en cours, avec le technicien qui suit celui de la dernière astreinte', async () => {
      await etat({ releve: { jour: 1, heure: '08:00' }, roulement: ['A', 'B', 'C'] });
      await sousHorloge('2027-03-10T11:00:00.000Z', async () => ok(proposer(1), 201));
      await sousHorloge('2027-04-07T11:00:00.000Z', async () => ok(proposer(1), 201));
      assert.deepEqual(await enBase(), [
        ['2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'A', false],
        ['2027-04-05T06:00:00.000Z', '2027-04-12T06:00:00.000Z', 'B', false],
      ]);
    });

    // Deux propositions d'une semaine envoyées ensemble : sous le verrou des paramètres, la seconde voit la première et la suit.
    // Écarte : deux propositions calculées sur le même état (même période : l'une échouerait sur le chevauchement, ou deux
    // techniciens la même semaine).
    test('deux propositions simultanées : admises l’une après l’autre, la seconde à la suite de la première, sans chevauchement ni refus', async () => {
      await etat({ releve: { jour: 1, heure: '08:00' }, roulement: ['A', 'B', 'C'] });
      const avant = await idsJournal();
      const reponses = await sousHorloge('2027-03-10T11:00:00.000Z', () => Promise.all([proposer(1), proposer(1, auth('AT'))]));
      assert.deepEqual(reponses.map((r) => r.status), [201, 201], JSON.stringify(reponses.map((r) => r.body)));
      assert.deepEqual(await enBase(), [
        ['2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'A', false],
        ['2027-03-15T07:00:00.000Z', '2027-03-22T07:00:00.000Z', 'B', false],
      ]);
      assert.deepEqual(trie(reponses.map((r) => cleDeFiche(r.body[0].intervenant.id))), ['A', 'B']);
      assert.equal((await nouvellesEntrees(avant)).filter((e) => e.action === 'PROPOSITION').length, 2);
    });

    // Une écriture concurrente tient en base, non validée, une astreinte qui tombe dans la semaine que la proposition va créer
    // (invisible pour elle) ; la proposition attend la contrainte d'exclusion, puis échoue quand l'autre écriture est validée.
    // Heure réelle (l'attente du verrou se borne par l'horloge) ; relève posée trois jours après le jour de la société, à midi,
    // pour que l'instant présent soit loin de toute relève. Écarte : un chevauchement admis ; une erreur 500 au message générique ;
    // une proposition écrite en partie (journal compris).
    test('chevauchement par l’API : une écriture concurrente validée pendant la proposition la fait refuser 409 au message exact, sans rien écrire', async () => {
      const jourParis = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', weekday: 'short' }).format(new Date());
      const jourIso = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(jourParis) + 1;
      assert.ok(jourIso >= 1, `jour lu : ${jourParis}`);
      await etat({ releve: { jour: ((jourIso + 2) % 7) + 1, heure: '12:00' }, roulement: ['A'] });
      const avant = await idsJournal();
      const tenue = new pg.Client({ connectionString: cible.toString() });
      await tenue.connect();
      let repondu = false;
      try {
        await tenue.query('BEGIN');
        const concurrente = await poser({ h: 1 / 60 }, { h: 2 / 60 }, 'B', false, tenue);
        const { rows: [{ pid }] } = await tenue.query('SELECT pg_backend_pid() AS pid');
        const reponse = proposer(1).then((r) => { repondu = true; return r; });
        assert.ok(await attendreArbre(sql, pid, { fini: () => repondu }), 'la proposition attend l’écriture concurrente');
        await tenue.query('COMMIT');
        const res = await reponse;
        assert.equal(res.status, 409, JSON.stringify(res.body));
        assert.equal(res.body.error, REFUS.chevauchement);
        assert.deepEqual(await idsEnBase(), [concurrente], 'seule l’astreinte concurrente est au tableau');
        assert.deepEqual(await nouvellesEntrees(avant), [], 'aucune entrée au journal');
      } finally {
        await tenue.query('ROLLBACK').catch(() => {});
        await tenue.end().catch(() => {});
      }
    });

    // T-1 de l'audit des droits de #1072 : la proposition se met à la file sous le verrou de la ligne des paramètres
    // (verrouillerReglage), et lit la dernière astreinte une fois ce verrou obtenu. Une transaction qui tient ce verrou pose une
    // astreinte sans chevauchement avec la semaine en cours (dans trente jours) : la proposition l'attend, puis part de sa fin.
    // Sans le verrou, elle ne verrait pas cette astreinte non validée et partirait de la relève en cours sans attendre ; deux
    // propositions simultanées (cas précédent) ne le prouvent pas toujours, l'une pouvant finir avant que l'autre ne lise.
    // Heure réelle (l'attente se borne par l'horloge) ; super administrateur, que les gardes des modules ne font pas lire les
    // paramètres avant la transaction.
    test('proposition à la file sous le verrou des paramètres : elle attend la transaction qui le tient, puis part de la fin de l’astreinte que celle-ci a validée', async () => {
      const jourParis = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', weekday: 'short' }).format(new Date());
      const jourIso = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(jourParis) + 1;
      assert.ok(jourIso >= 1, `jour lu : ${jourParis}`);
      await etat({ releve: { jour: ((jourIso + 2) % 7) + 1, heure: '12:00' }, roulement: ['A', 'B'] });
      const tenue = new pg.Client({ connectionString: cible.toString() });
      await tenue.connect();
      let repondu = false;
      try {
        await tenue.query('BEGIN');
        await tenue.query(`SELECT 1 FROM "Parametres" WHERE "id" = 'singleton' FOR UPDATE`);
        const concurrente = await poser({ h: 24 * 30 }, { h: 24 * 30 + 1 }, 'B', false, tenue);
        const { rows: [{ pid, fin }] } = await tenue.query(`SELECT pg_backend_pid() AS pid, to_char("fin", ${ISO}) AS fin FROM "Astreinte" WHERE "id" = $1`, [concurrente]);
        const reponse = proposer(1).then((r) => { repondu = true; return r; });
        assert.ok(await attendreArbre(sql, pid, { fini: () => repondu }), 'la proposition attend le verrou des paramètres');
        await tenue.query('COMMIT');
        const res = await reponse;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        assert.equal(res.body.length, 1);
        assert.equal(res.body[0].debut, fin, 'la proposition part de la fin de l’astreinte validée sous le verrou');
        assert.equal(cleDeFiche(res.body[0].intervenant.id), 'A', 'technicien suivant B dans la liste');
        assert.equal((await idsEnBase()).length, 2);
      } finally {
        await tenue.query('ROLLBACK').catch(() => {});
        await tenue.end().catch(() => {});
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Changement de technicien et échange (Q-J-3 : « vous ajustez et échangez avant de publier »).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une astreinte publiée qui ne pourrait plus changer de technicien (absence) ou qui redeviendrait proposée ; une
    // astreinte finie modifiée (trace de ce qui a été assuré) ; une fiche inconnue admise ; un journal écrit sans changement, ou
    // muet sur les noms, ou sans la période ; un refus qui écrirait.
    test('changement de technicien : astreinte proposée ou publiée non finie, journal ASTREINTE « MODIFICATION » avec la période et les noms ; même technicien sans journal ; refus 400 (corps, fiche inconnue), 404 et 409 (finie) aux messages exacts, sans écriture', async () => {
      await etat({ roulement: ['A', 'B'] });
      const proposee = await poser('2027-03-01T07:00:00.000Z', '2027-03-08T07:00:00.000Z', 'A', false);
      const publiee = await poser('2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'B', true);
      const enCours = await poser({ h: -24 }, { h: 24 * 6 }, 'A', true);
      // Écarts d'un jour entre astreintes posées à l'heure réelle : chaque insertion lit son propre now().
      const finie = await poser({ h: -24 * 14 }, { h: -24 * 7 }, 'B', true);
      const finieProposee = await poser({ h: -24 * 21 }, { h: -24 * 15 }, 'A', false);
      let avant = await idsJournal();
      const { res, tables } = await ecritureAdmise(() => appeler('patch', `/astreintes/${proposee}`, { intervenantId: fiches.C.id }), 200, 'proposée');
      assert.deepEqual(tables, ['Astreinte', 'JournalAdministration']);
      assert.deepEqual([res.body.id, res.body.intervenant, res.body.publiee], [proposee, { id: fiches.C.id, nom: nom('C') }, false]);
      assert.deepEqual(await nouvellesEntrees(avant), [{
        domaine: 'REGLAGES', type: 'ASTREINTE', action: 'MODIFICATION', cibleId: proposee, cibleLibelle: 'Astreinte du 01-03-2027 08:00 au 08-03-2027 08:00',
        avant: { technicien: nom('A') }, apres: { technicien: nom('C') }, detail: null, auteurId: secours.id,
      }]);
      avant = await idsJournal();
      const pub = await ok(appeler('patch', `/astreintes/${publiee}`, { intervenantId: fiches.D.id }, auth('AT')));
      assert.deepEqual([pub.intervenant.id, pub.publiee], [fiches.D.id, true], 'publiée : technicien changé, reste publiée');
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.cibleLibelle, e.avant, e.apres, e.auteurId]), [['Astreinte du 08-03-2027 08:00 au 15-03-2027 08:00', { technicien: nom('B') }, { technicien: nom('D') }, comptes.AT.id]]);
      assert.equal((await ok(appeler('patch', `/astreintes/${enCours}`, { intervenantId: fiches.E.id }))).intervenant.id, fiches.E.id, 'en cours : technicien changé');
      // Même technicien : 200, sans écriture.
      const meme = await sansEcriture(() => appeler('patch', `/astreintes/${proposee}`, { intervenantId: fiches.C.id }), 200, undefined, 'même technicien');
      assert.equal(meme.body.intervenant.id, fiches.C.id);
      // Refus, dans l'ordre du code : corps (400), astreinte (404), finie (409), fiche (400).
      for (const corps of [{}, { intervenantId: '' }, { intervenantId: 3 }, { intervenantId: null }]) {
        await sansEcriture(() => appeler('patch', `/astreintes/${proposee}`, corps), 400, REFUS.intervenant, `corps ${JSON.stringify(corps)}`);
      }
      await sansEcriture(() => appeler('patch', `/astreintes/${randomUUID()}`, { intervenantId: fiches.C.id }), 404, REFUS.introuvable, 'astreinte inconnue');
      for (const [id, quoi] of [[finie, 'finie publiée'], [finieProposee, 'finie proposée']]) {
        await sansEcriture(() => appeler('patch', `/astreintes/${id}`, { intervenantId: fiches.C.id }), 409, REFUS.finie, quoi);
        await sansEcriture(() => appeler('patch', `/astreintes/${id}`, { intervenantId: randomUUID() }), 409, REFUS.finie, `${quoi}, fiche inconnue : finie d’abord`);
      }
      await sansEcriture(() => appeler('patch', `/astreintes/${proposee}`, { intervenantId: randomUUID() }), 400, REFUS.intervenant, 'fiche inconnue');
    });

    // Écarte : un échange qui ne croiserait pas les deux techniciens, ou toucherait la période ou la publication ; une astreinte
    // finie échangée ; un échange d'une astreinte avec elle-même ; un journal muet sur les périodes et les noms, ou écrit quand
    // les deux techniciens sont les mêmes.
    test('échange : les techniciens de deux astreintes non finies se croisent (périodes et publication inchangées), journal ASTREINTE « ECHANGE » avec les deux périodes et les noms ; même technicien sans journal ; refus 400 (identiques, incomplet), 404 et 409 (l’une finie) aux messages exacts, sans écriture', async () => {
      await etat({ roulement: ['A', 'B'] });
      const une = await poser('2027-03-01T07:00:00.000Z', '2027-03-08T07:00:00.000Z', 'A', false);
      const autre = await poser('2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'B', true);
      const troisieme = await poser('2027-03-15T07:00:00.000Z', '2027-03-22T07:00:00.000Z', 'B', false);
      const finie = await poser({ h: -24 * 14 }, { h: -24 * 7 }, 'C', true);
      const avant = await idsJournal();
      const { tables } = await ecritureAdmise(() => appeler('post', '/astreintes/echanges', { premiereId: autre, secondeId: une }, auth('CT')), 200, 'échange');
      assert.deepEqual(tables, ['Astreinte', 'JournalAdministration']);
      const lignes = await enBase();
      assert.deepEqual(lignes[0].slice(2), ['C', true], 'l’astreinte finie est intacte');
      assert.deepEqual(lignes.slice(1), [
        ['2027-03-01T07:00:00.000Z', '2027-03-08T07:00:00.000Z', 'B', false],
        ['2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'A', true],
        ['2027-03-15T07:00:00.000Z', '2027-03-22T07:00:00.000Z', 'B', false],
      ]);
      const [entree] = await nouvellesEntrees(avant);
      assert.deepEqual([entree.type, entree.action, entree.cibleLibelle, entree.auteurId, entree.avant, entree.apres], ['ASTREINTE', 'ECHANGE', 'Tableau des astreintes', comptes.CT.id, null, null]);
      for (const morceau of [`astreinte du 01-03-2027 08:00 au 08-03-2027 08:00, ${nom('A')} remplacé(e) par ${nom('B')}`, `astreinte du 08-03-2027 08:00 au 15-03-2027 08:00, ${nom('B')} remplacé(e) par ${nom('A')}`]) {
        assert.ok(entree.detail.includes(morceau), `détail : ${entree.detail}`);
      }
      assert.ok(entree.detail.startsWith('Échange : '), entree.detail);
      // Même technicien des deux côtés : 200, sans écriture.
      await sansEcriture(() => appeler('post', '/astreintes/echanges', { premiereId: une, secondeId: troisieme }), 200, undefined, 'même technicien');
      for (const corps of [{}, { premiereId: une }, { secondeId: une }, { premiereId: une, secondeId: une }, { premiereId: '', secondeId: '' }, { premiereId: 1, secondeId: 2 }]) {
        await sansEcriture(() => appeler('post', '/astreintes/echanges', corps), 400, REFUS.echange, `corps ${JSON.stringify(corps)}`);
      }
      await sansEcriture(() => appeler('post', '/astreintes/echanges', { premiereId: une, secondeId: randomUUID() }), 404, REFUS.introuvable, 'astreinte inconnue');
      await sansEcriture(() => appeler('post', '/astreintes/echanges', { premiereId: une, secondeId: finie }), 409, REFUS.echange, 'l’une finie');
      await sansEcriture(() => appeler('post', '/astreintes/echanges', { premiereId: finie, secondeId: autre }), 409, REFUS.echange, 'l’une finie (première)');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Publication et suppression.
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une astreinte finie publiée après coup ; une astreinte en cours laissée proposée ; un nombre faux ; un journal écrit
    // sans rien publier, ou muet sur les périodes ; un technicien qui ne lirait pas ses astreintes une fois publiées.
    test('publication : publie les astreintes proposées non finies (en cours comprises), rend leur nombre, journal ASTREINTE « PUBLICATION » ; une proposée finie reste proposée ; rien à publier : 0 sans écriture ; le technicien lit ensuite ses astreintes publiées', async () => {
      await etat({ roulement: ['TECH', 'A'] });
      const finie = await poser({ h: -24 * 14 }, { h: -24 * 7 }, 'TECH', false);
      await poser({ h: -24 }, { h: 24 * 6 }, 'A', false);
      await poser('2027-03-01T07:00:00.000Z', '2027-03-08T07:00:00.000Z', 'TECH', false);
      await poser('2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'A', true);
      assert.deepEqual(await ok(lire('2027-03-01', '2027-03-31', auth('TECH'))), [], 'avant publication : rien pour le technicien');
      const avant = await idsJournal();
      const { res, tables } = await ecritureAdmise(() => appeler('post', '/astreintes/publication', {}, auth('RESP')), 200, 'publication');
      assert.deepEqual(tables, ['Astreinte', 'JournalAdministration']);
      assert.deepEqual(res.body, { publiees: 2 });
      const lignes = await enBase();
      assert.deepEqual(lignes.map((l) => [l[2], l[3]]), [['TECH', false], ['A', true], ['TECH', true], ['A', true]], 'la proposée finie reste proposée');
      const [entree] = await nouvellesEntrees(avant);
      assert.deepEqual([entree.type, entree.action, entree.cibleLibelle, entree.auteurId], ['ASTREINTE', 'PUBLICATION', 'Tableau des astreintes', comptes.RESP.id]);
      assert.match(entree.detail, new RegExp(`^2 astreinte\\(s\\) publiée\\(s\\) : du \\d{2}-\\d{2}-\\d{4} \\d{2}:\\d{2} au \\d{2}-\\d{2}-\\d{4} \\d{2}:\\d{2}, ${nom('A')} ; du 01-03-2027 08:00 au 08-03-2027 08:00, ${nom('TECH')}\\.$`));
      assert.ok(await idsEnBase().then((liste) => liste.includes(finie)));
      await sansEcriture(() => appeler('post', '/astreintes/publication', {}), 200, undefined, 'rien à publier').then((r) => assert.deepEqual(r.body, { publiees: 0 }));
      assert.deepEqual(depuisReponse(await ok(lire('2027-03-01', '2027-03-31', auth('TECH')))), [['2027-03-01T07:00:00.000Z', '2027-03-08T07:00:00.000Z', 'TECH', true]], 'le technicien lit son astreinte publiée');
    });

    // Écarte : une astreinte publiée supprimée (communiquée au technicien : on change son technicien) ; une astreinte finie
    // supprimée ; une suppression sans trace ; un refus qui écrirait. Adapté au lot J-2b (seule la dernière astreinte du tableau
    // se supprime, N2 du suivi #1073, sur instruction de Claude Code) : la proposée supprimée et l'astreinte en cours supprimée
    // sont chacune la dernière du tableau ; le refus au milieu est éprouvé par la section J-2b.
    test('suppression : la dernière astreinte du tableau, proposée non finie (en cours comprise), se supprime, journal ASTREINTE « SUPPRESSION » avec la période et le technicien ; publiée ou finie refusée 409, inconnue 404, aux messages exacts, sans écriture', async () => {
      await etat({ roulement: ['A', 'B'] });
      const finieProposee = await poser({ h: -24 * 14 }, { h: -24 * 7 }, 'A', false);
      const finiePubliee = await poser({ h: -24 * 21 }, { h: -24 * 15 }, 'B', true);
      const publiee = await poser('2027-03-01T07:00:00.000Z', '2027-03-08T07:00:00.000Z', 'B', true);
      const proposee = await poser('2027-03-08T07:00:00.000Z', '2027-03-15T07:00:00.000Z', 'A', false);
      const avant = await idsJournal();
      const { res, tables } = await ecritureAdmise(() => appeler('delete', `/astreintes/${proposee}`, undefined, auth('DIR')), 200, 'proposée, dernière du tableau');
      assert.deepEqual(tables, ['Astreinte', 'JournalAdministration']);
      assert.deepEqual(res.body, { success: true });
      assert.deepEqual(await nouvellesEntrees(avant), [{
        domaine: 'REGLAGES', type: 'ASTREINTE', action: 'SUPPRESSION', cibleId: proposee, cibleLibelle: 'Astreinte du 08-03-2027 08:00 au 15-03-2027 08:00',
        avant: { technicien: nom('A') }, apres: null, detail: null, auteurId: comptes.DIR.id,
      }]);
      assert.deepEqual(trie(await idsEnBase()), trie([finieProposee, finiePubliee, publiee]), 'seule la proposée a quitté le tableau');
      await sansEcriture(() => appeler('delete', `/astreintes/${publiee}`), 409, REFUS.publieeSuppression, 'publiée, désormais dernière');
      await sansEcriture(() => appeler('delete', `/astreintes/${finieProposee}`), 409, REFUS.finie, 'finie proposée');
      await sansEcriture(() => appeler('delete', `/astreintes/${finiePubliee}`), 409, REFUS.finie, 'finie publiée : finie d’abord');
      await sansEcriture(() => appeler('delete', `/astreintes/${randomUUID()}`), 404, REFUS.introuvable, 'inconnue');
      // En cours, proposée, dernière du tableau (après une astreinte finie) : supprimée.
      await etat({ roulement: ['A', 'B'] });
      const finieAvant = await poser({ h: -24 * 14 }, { h: -24 * 7 }, 'A', true);
      const enCours = await poser({ h: -24 }, { h: 24 * 6 }, 'B', false);
      await ok(appeler('delete', `/astreintes/${enCours}`));
      assert.deepEqual(await idsEnBase(), [finieAvant], 'en cours proposée : supprimée');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Gardes en base (migration 20261226180000_astreintes), par écritures SQL directes dans des transactions annulées.
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : deux techniciens sur une même période (Q-J-6 « Un seul ») admis par une écriture directe ; à l'inverse, deux périodes
    // accolées refusées (fin exclue) ; une période vide ou à l'envers ; une astreinte finie modifiée (technicien, publication) ou
    // supprimée ; une astreinte publiée supprimée ou remise en proposition ; une période modifiée après coup, même proposée ; à
    // l'inverse, un changement de technicien ou une publication refusés sur une astreinte non finie.
    test('gardes en base : aucun chevauchement (fin exclue, périodes accolées admises), fin après le début ; déclencheur garder_astreinte : finie ni modifiée ni supprimée, publiée ni supprimée ni dépubliée, début et fin rallongée jamais modifiés', async () => {
      await etat();
      const inserer = (debut, fin, fiche = 'A') => `INSERT INTO "Astreinte" ("id", "debut", "fin", "intervenantId", "publiee", "updatedAt") VALUES ('${randomUUID()}', ${debut}, ${fin}, '${fiches[fiche].id}', false, now())`;
      const t = (iso) => `'${iso}'::timestamptz AT TIME ZONE 'UTC'`;
      const base = async () => { await sql.query(inserer(t('2027-03-08T07:00:00Z'), t('2027-03-15T07:00:00Z'))); };
      for (const [debut, fin, quoi] of [
        ['2027-03-08T07:00:00Z', '2027-03-15T07:00:00Z', 'même période'], ['2027-03-15T06:59:00Z', '2027-03-22T07:00:00Z', 'une minute de recouvrement'],
        ['2027-03-10T00:00:00Z', '2027-03-11T00:00:00Z', 'contenue'], ['2027-03-01T07:00:00Z', '2027-03-22T07:00:00Z', 'englobante'],
      ]) {
        const erreur = await essai(inserer(t(debut), t(fin), 'B'), base);
        assert.deepEqual([erreur?.code, erreur?.contrainte], ['23P01', 'Astreinte_sans_chevauchement'], `${quoi} : ${erreur?.message}`);
      }
      assert.equal(await essai(inserer(t('2027-03-15T07:00:00Z'), t('2027-03-22T07:00:00Z'), 'B'), base), null, 'accolée après');
      assert.equal(await essai(inserer(t('2027-03-01T07:00:00Z'), t('2027-03-08T07:00:00Z'), 'B'), base), null, 'accolée avant');
      for (const [debut, fin] of [['2027-03-08T07:00:00Z', '2027-03-08T07:00:00Z'], ['2027-03-08T07:00:00Z', '2027-03-01T07:00:00Z']]) {
        const erreur = await essai(inserer(t(debut), t(fin)));
        assert.deepEqual([erreur?.code, erreur?.contrainte], ['23514', 'Astreinte_periode_check'], `${debut} → ${fin} : ${erreur?.message}`);
      }
      // Déclencheur : chaque essai pose son astreinte dans la même transaction (insertion sans déclencheur), puis l'écrit.
      const id = randomUUID();
      const poserCas = (debut, fin, publiee) => async () => {
        await sql.query(`INSERT INTO "Astreinte" ("id", "debut", "fin", "intervenantId", "publiee", "updatedAt") VALUES ($1, ${debut}, ${fin}, $2, $3, now())`, [id, fiches.A.id, publiee]);
      };
      const passe = (h) => `(now() AT TIME ZONE 'UTC') + make_interval(hours => ${h})`;
      const cas = {
        finieProposee: poserCas(passe(-24 * 14), passe(-24 * 7), false), finiePubliee: poserCas(passe(-24 * 14), passe(-24 * 7), true),
        publiee: poserCas(t('2027-03-08T07:00:00Z'), t('2027-03-15T07:00:00Z'), true), proposee: poserCas(t('2027-03-08T07:00:00Z'), t('2027-03-15T07:00:00Z'), false),
        enCoursPubliee: poserCas(passe(-24), passe(24 * 6), true),
      };
      const refuse = async (texte, preparer, message, quoi) => {
        const erreur = await essai(texte, preparer);
        assert.equal(erreur?.code, '23514', `${quoi} : ${erreur?.message ?? 'admis'}`);
        assert.equal(erreur.message, message, quoi);
      };
      const maj = (ensemble) => `UPDATE "Astreinte" SET ${ensemble} WHERE "id" = '${id}'`;
      const suppression = `DELETE FROM "Astreinte" WHERE "id" = '${id}'`;
      for (const nomCas of ['finieProposee', 'finiePubliee']) {
        await refuse(maj(`"intervenantId" = '${fiches.B.id}'`), cas[nomCas], BASE.finie, `${nomCas} : technicien`);
        await refuse(maj('"publiee" = NOT "publiee"'), cas[nomCas], BASE.finie, `${nomCas} : publication`);
        await refuse(maj('"updatedAt" = now()'), cas[nomCas], BASE.finie, `${nomCas} : horodatage`);
        await refuse(suppression, cas[nomCas], BASE.finie, `${nomCas} : suppression`);
      }
      for (const nomCas of ['publiee', 'enCoursPubliee']) {
        await refuse(suppression, cas[nomCas], BASE.publiee, `${nomCas} : suppression`);
        await refuse(maj('"publiee" = false'), cas[nomCas], BASE.depublication, `${nomCas} : dépublication`);
        assert.equal(await essai(maj(`"intervenantId" = '${fiches.B.id}'`), cas[nomCas]), null, `${nomCas} : technicien changé`);
      }
      // Adapté au lot J-2b (sur instruction de Claude Code) : la fin peut avancer (remplacement en cours de période), sous la
      // condition vérifiée à la validation par verifier_suite_astreinte (section J-2b) ; le début et une fin rallongée restent
      // refusés aussitôt, au nouveau message.
      for (const nomCas of ['proposee', 'publiee']) {
        await refuse(maj(`"debut" = "debut" + interval '1 hour'`), cas[nomCas], BASE.periode, `${nomCas} : début`);
        await refuse(maj(`"fin" = "fin" + interval '1 hour'`), cas[nomCas], BASE.periode, `${nomCas} : fin rallongée`);
      }
      assert.equal(await essai(suppression, cas.proposee), null, 'proposée : supprimée');
      assert.equal(await essai(maj('"publiee" = true'), cas.proposee), null, 'proposée : publiée');
      assert.equal(await essai(maj(`"intervenantId" = '${fiches.B.id}'`), cas.proposee), null, 'proposée : technicien changé');
      assert.equal((await sql.query('SELECT count(*)::int AS n FROM "Astreinte"')).rows[0].n, 0, 'essais annulés');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Partage public du planning (cadrage : « partage public : visibles ») et fiche intervenant.
    // ------------------------------------------------------------------------------------------------------------------

    // Mêmes astreintes que la lecture (E2 et E4 publiées, E3 proposée). Écarte : une proposition (non validée) montrée au public ;
    // un identifiant ou un champ de gestion exposé (publication, identifiant de la fiche) ; une plage lue en jours UTC (E2, qui
    // finit le 09-03 à 00:30 à Paris, manquerait) ; des astreintes montrées module désactivé.
    test('partage public du planning : astreintes publiées seulement, période et nom du technicien seulement, sur la plage en jours de la société ; liste vide module désactivé', async () => {
      await etat({ roulement: ['A'] });
      await poser('2027-03-01T07:00:00.000Z', '2027-03-08T23:30:00.000Z', 'B', true);
      await poser('2027-03-08T23:30:00.000Z', '2027-03-15T23:00:00.000Z', 'C', false);
      await poser('2027-03-15T23:00:00.000Z', '2027-03-22T07:00:00.000Z', 'D', true);
      await poser('2027-04-05T06:00:00.000Z', '2027-04-12T06:00:00.000Z', 'A', true);
      const { token } = await ok(appeler('post', '/planning/share', {}));
      assert.ok(token);
      const lirePublic = async (requete) => ok(request(app).get(`/api/planning/public/${encodeURIComponent(token)}?${requete}`));
      const reponse = await lirePublic('start=09-03-2027&end=16-03-2027');
      assert.deepEqual(reponse.astreintes, [
        { debut: '2027-03-01T07:00:00.000Z', fin: '2027-03-08T23:30:00.000Z', intervenant: { nom: nom('B') } },
        { debut: '2027-03-15T23:00:00.000Z', fin: '2027-03-22T07:00:00.000Z', intervenant: { nom: nom('D') } },
      ]);
      assert.deepEqual((await lirePublic('start=2027-03-16&end=2027-03-16')).astreintes.map((a) => a.intervenant.nom), [nom('D')], '16-03 : E3 (proposée, finit à minuit) absente');
      assert.deepEqual((await lirePublic('start=2027-04-01&end=2027-04-04')).astreintes, [], 'plage sans astreinte');
      await sql.query(`UPDATE "Parametres" SET "astreintesActives" = false`);
      assert.deepEqual((await lirePublic('start=09-03-2027&end=16-03-2027')).astreintes, [], 'module désactivé : aucune astreinte');
      await ok(appeler('patch', '/planning/share', { active: false }));
    });

    // Écarte : une fiche inscrite au tableau supprimée (le tableau garde qui a été ou sera d'astreinte, finie comprise) ; une
    // fiche du seul roulement retenue, ou supprimée en laissant sa place dans la liste (la proposition suivante la prendrait).
    test('suppression d’une fiche intervenant : refusée 409 tant qu’elle a une astreinte au tableau (finie comprise), sans écriture ; une fiche du seul roulement se supprime et quitte la liste, que la proposition suivante ne reprend pas', async () => {
      await etat({ releve: { jour: 1, heure: '08:00' } });
      const s = suffixe();
      const [tableau, finie, roulement] = await Promise.all(['Tableau', 'Finie', 'Roulement'].map((libelle) => prisma.intervenant.create({ data: { nom: `TEST Astreinte fiche ${libelle} ${s}`, role: 'Technicien', tauxHoraireCharge: 40 }, select: { id: true, nom: true } })));
      Object.assign(fiches, { FT: tableau, FF: finie, FR: roulement });
      await etat({ releve: { jour: 1, heure: '08:00' }, roulement: ['A', 'FR', 'B'] });
      await poser('2027-03-01T07:00:00.000Z', '2027-03-08T07:00:00.000Z', 'FT', false);
      await poser({ h: -24 * 14 }, { h: -24 * 7 }, 'FF', true);
      await sansEcriture(() => appeler('delete', `/intervenants/${tableau.id}`), 409, 'Suppression impossible : cet intervenant a 1 astreinte(s) au tableau.', 'fiche au tableau');
      await sansEcriture(() => appeler('delete', `/intervenants/${finie.id}`), 409, 'Suppression impossible : cet intervenant a 1 astreinte(s) au tableau.', 'fiche d’une astreinte finie');
      await ok(appeler('delete', `/intervenants/${roulement.id}`));
      await viderTableau();
      assert.equal(await prisma.intervenant.count({ where: { id: roulement.id } }), 0, 'fiche supprimée');
      assert.deepEqual(await roulementEnBase(), [[1, 'A'], [3, 'B']], 'sa place quitte la liste');
      assert.deepEqual((await ok(appeler('get', '/astreintes/roulement'))).intervenants.map((l) => cleDeFiche(l.id)), ['A', 'B']);
      const creees = await sousHorloge('2027-03-10T11:00:00.000Z', async () => ok(proposer(2), 201));
      assert.deepEqual(creees.map((a) => [a.debut, cleDeFiche(a.intervenant.id)]), [['2027-03-08T07:00:00.000Z', 'A'], ['2027-03-15T07:00:00.000Z', 'B']]);
    });

    // ==================================================================================================================
    // Lot J-2b : remplacement en cours de période (S1), suppression de la seule dernière astreinte (S2), texte du refus de la
    // relève (S3). Réponse de Nelson du 26-12-2026 (20:44:12 UTC) : « Couper la période au remplacement » (« le premier technicien
    // garde sa part, le remplaçant prend la suite. Le tableau dit qui a vraiment été d'astreinte. »).
    // ==================================================================================================================

    const remplacer = (id, corps, en = admin()) => appeler('post', `/astreintes/${id}/remplacement`, corps, en);
    const CHAMPS_ASTREINTE = ['debut', 'fin', 'id', 'intervenant', 'publiee', 'remplacement'];
    // Astreinte de référence de la section : du lundi 08-03-2027 08:00 au lundi 15-03-2027 08:00 (Paris, heure d'hiver, UTC+1),
    // horloge figée le mercredi 10-03-2027 à 12:00 (Paris) : elle est en cours pour le serveur ; la base, qui lit l'heure réelle,
    // ne la tient pas pour finie.
    const DEBUT = '2027-03-08T07:00:00.000Z';
    const FIN = '2027-03-15T07:00:00.000Z';
    const MAINTENANT = '2027-03-10T11:00:00.000Z';

    // Écarte : une migration absente ; une marque nulle ou vraie par défaut (une astreinte proposée par le roulement serait tenue
    // pour un remplacement) ; une vérification de la suite immédiate (la route, qui raccourcit d'abord puis crée la suite, serait
    // refusée) ou portée par toute mise à jour (un changement de technicien exigerait une suite).
    test('migration 20261226210000_astreintes_remplacement (J-2b) : colonne `remplacement` booléenne, non nulle, fausse par défaut ; déclencheur de contrainte verifier_suite_astreinte, différé jusqu’à la validation, sur la seule fin avancée', async () => {
      await etat();
      const { rows } = await sql.query(`SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '20261226210000_astreintes_remplacement'`);
      assert.equal(rows.length, 1, 'migration du lot enregistrée');
      assert.ok(rows[0].finished_at && !rows[0].rolled_back_at, 'migration terminée, sans retour arrière');
      const colonne = (await sql.query(`SELECT data_type AS d, is_nullable AS n, column_default AS v FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Astreinte' AND column_name = 'remplacement'`)).rows;
      assert.deepEqual(colonne, [{ d: 'boolean', n: 'NO', v: 'false' }]);
      const [declencheur] = (await sql.query(`SELECT tgconstraint <> 0 AS contrainte, tgdeferrable AS differable, tginitdeferred AS differe, pg_get_triggerdef(oid) AS definition FROM pg_trigger WHERE tgrelid = '"Astreinte"'::regclass AND tgname = 'verifier_suite_astreinte'`)).rows;
      assert.deepEqual([declencheur?.contrainte, declencheur?.differable, declencheur?.differe], [true, true, true], 'déclencheur de contrainte DEFERRABLE INITIALLY DEFERRED');
      assert.match(declencheur.definition, /AFTER UPDATE OF fin ON public\."Astreinte"/);
      assert.match(declencheur.definition, /WHEN \(\(new\.fin < old\.fin\)\)/);
      // Une astreinte écrite sans la colonne (comme la proposition du roulement) n'est pas un remplacement.
      await poser(DEBUT, FIN, 'A');
      assert.deepEqual(await enBaseR(), [[DEBUT, FIN, 'A', false, false]]);
      // Un changement de technicien (sans fin avancée) n'exige aucune suite, même vérifié aussitôt.
      assert.equal(await essaiImmediat(`UPDATE "Astreinte" SET "intervenantId" = '${fiches.B.id}'`), null, 'technicien changé sans suite');
    });

    // Remplacement de A par le technicien relié à son compte (TECH), le vendredi 12-03-2027 à 19:30 (Paris, 18:30 UTC), sur une
    // astreinte publiée en cours, entre une astreinte publiée qui la précède et une proposée qui la suit. Écarte : une heure lue en
    // UTC (19:30 UTC) ; une période réécrite en entier au nom du remplaçant (Q de la carte : « Remplacer toute la semaine », non
    // retenue) ; une suite proposée alors que l'astreinte était publiée, ou non marquée ; une suite qui irait jusqu'à la relève
    // suivante ou à la fin de la semaine affichée au lieu de l'ancienne fin ; la première partie qui changerait d'identifiant ou de
    // technicien ; les astreintes voisines touchées ; un journal muet sur l'instant ou les deux parts ; un technicien qui ne lirait
    // pas sa part publiée, ou qui lirait celle de A ; un partage public qui ne montrerait qu'une ligne ou exposerait la marque.
    test('remplacement d’une astreinte publiée en cours (J-2b) : 201 avec les deux astreintes, la première garde son début et finit au jour et à l’heure choisis (fuseau de la société), le remplaçant prend la suite jusqu’à l’ancienne fin, publiée et marquée `remplacement` ; journal ASTREINTE « REMPLACEMENT » ; le technicien lit sa part, le partage public les deux lignes', async () => {
      await etat({ roulement: ['A', 'B'] });
      const precedente = await poser('2027-03-01T07:00:00.000Z', DEBUT, 'B', true);
      const id = await poser(DEBUT, FIN, 'A', true);
      const suivante = await poser(FIN, '2027-03-22T07:00:00.000Z', 'B', false);
      const avant = await idsJournal();
      const { res, tables } = await sousHorloge(MAINTENANT, () => ecritureAdmise(() => remplacer(id, { jour: '12-03-2027', heure: '19:30', intervenantId: fiches.TECH.id }), 201, 'remplacement'));
      assert.deepEqual(tables, ['Astreinte', 'JournalAdministration']);
      assert.equal(res.body.length, 2, 'les deux astreintes');
      for (const a of res.body) assert.deepEqual(trie(Object.keys(a)), CHAMPS_ASTREINTE);
      const [premiere, suite] = res.body;
      assert.deepEqual(premiere, { id, debut: DEBUT, fin: '2027-03-12T18:30:00.000Z', publiee: true, remplacement: false, intervenant: { id: fiches.A.id, nom: nom('A') } });
      assert.ok(suite.id && ![id, precedente, suivante].includes(suite.id), 'la suite est une nouvelle astreinte');
      assert.deepEqual({ ...suite, id: undefined }, { id: undefined, debut: '2027-03-12T18:30:00.000Z', fin: FIN, publiee: true, remplacement: true, intervenant: { id: fiches.TECH.id, nom: nom('TECH') } });
      assert.deepEqual(await enBaseR(), [
        ['2027-03-01T07:00:00.000Z', DEBUT, 'B', true, false],
        [DEBUT, '2027-03-12T18:30:00.000Z', 'A', true, false], // lun. 08-03 08:00 → ven. 12-03 19:30
        ['2027-03-12T18:30:00.000Z', FIN, 'TECH', true, true], // ven. 12-03 19:30 → lun. 15-03 08:00
        [FIN, '2027-03-22T07:00:00.000Z', 'B', false, false],
      ]);
      assert.deepEqual(await idsEnBase(), [precedente, id, suite.id, suivante], 'la première partie garde son identifiant');
      assert.deepEqual(await nouvellesEntrees(avant), [{
        domaine: 'REGLAGES', type: 'ASTREINTE', action: 'REMPLACEMENT', cibleId: id, cibleLibelle: 'Astreinte du 08-03-2027 08:00 au 15-03-2027 08:00',
        avant: { technicien: nom('A') }, apres: { technicien: nom('TECH') },
        detail: `Remplacement à partir du 12-03-2027 19:30 : ${nom('A')} d’astreinte du 08-03-2027 08:00 au 12-03-2027 19:30, ${nom('TECH')} du 12-03-2027 19:30 au 15-03-2027 08:00.`,
        auteurId: secours.id,
      }]);
      // Lecture : l'encadrement voit les deux lignes, la seconde marquée ; le technicien ne lit que sa part.
      assert.deepEqual(depuisReponseR(await ok(lire('2027-03-09', '2027-03-14', auth('AT')))), [
        [DEBUT, '2027-03-12T18:30:00.000Z', 'A', true, false], ['2027-03-12T18:30:00.000Z', FIN, 'TECH', true, true],
      ]);
      assert.deepEqual(depuisReponseR(await ok(lire('2027-03-01', '2027-03-31', auth('TECH')))), [['2027-03-12T18:30:00.000Z', FIN, 'TECH', true, true]], 'technicien : sa seule part');
      // Partage public : les deux parts publiées, période et nom seulement.
      const { token } = await ok(appeler('post', '/planning/share', {}));
      try {
        const publiques = await ok(request(app).get(`/api/planning/public/${encodeURIComponent(token)}?start=09-03-2027&end=14-03-2027`));
        assert.deepEqual(publiques.astreintes, [
          { debut: DEBUT, fin: '2027-03-12T18:30:00.000Z', intervenant: { nom: nom('A') } },
          { debut: '2027-03-12T18:30:00.000Z', fin: FIN, intervenant: { nom: nom('TECH') } },
        ]);
      } finally {
        await ok(appeler('patch', '/planning/share', { active: false }));
      }
    });

    // Remplacement d'une astreinte proposée à venir (du lundi 15-03 08:00 au lundi 22-03 08:00), jour saisi AAAA-MM-JJ (forme
    // qu'envoie l'écran, planningDayToIso) le mercredi 17-03-2027 à 06:00 (Paris, 05:00 UTC). Écarte : une suite publiée d'office ;
    // un remplacement refusé sur une astreinte qui n'a pas commencé (l'instant tombe pendant elle) ; une première partie qui
    // resterait supprimable alors qu'une astreinte la suit (trou au milieu, S2) ; une publication qui laisserait la suite proposée
    // ou effacerait la marque.
    test('remplacement d’une astreinte proposée à venir (J-2b) : deux astreintes proposées, la suite marquée ; jour AAAA-MM-JJ admis ; la première partie, désormais au milieu, ne se supprime plus ; la publication publie les deux', async () => {
      await etat({ roulement: ['B', 'C'] });
      const id = await poser(FIN, '2027-03-22T07:00:00.000Z', 'B', false);
      const avant = await idsJournal();
      const [premiere, suite] = await sousHorloge(MAINTENANT, async () => ok(remplacer(id, { jour: '2027-03-17', heure: '06:00', intervenantId: fiches.C.id }), 201));
      assert.deepEqual(depuisReponseR([premiere, suite]), [
        [FIN, '2027-03-17T05:00:00.000Z', 'B', false, false], ['2027-03-17T05:00:00.000Z', '2027-03-22T07:00:00.000Z', 'C', false, true],
      ]);
      assert.equal(premiere.id, id);
      assert.deepEqual(await enBaseR(), [[FIN, '2027-03-17T05:00:00.000Z', 'B', false, false], ['2027-03-17T05:00:00.000Z', '2027-03-22T07:00:00.000Z', 'C', false, true]]);
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.action, e.cibleId, e.cibleLibelle, e.avant, e.apres, e.detail]), [[
        'REMPLACEMENT', id, 'Astreinte du 15-03-2027 08:00 au 22-03-2027 08:00', { technicien: nom('B') }, { technicien: nom('C') },
        `Remplacement à partir du 17-03-2027 06:00 : ${nom('B')} d’astreinte du 15-03-2027 08:00 au 17-03-2027 06:00, ${nom('C')} du 17-03-2027 06:00 au 22-03-2027 08:00.`,
      ]]);
      await sansEcriture(() => appeler('delete', `/astreintes/${id}`), 409, REFUS.suppressionDerniere, 'première partie, suivie de la suite');
      assert.deepEqual(await ok(appeler('post', '/astreintes/publication', {})), { publiees: 2 });
      assert.deepEqual((await enBaseR()).map((l) => l.slice(2)), [['B', true, false], ['C', true, true]]);
    });

    // Choix par défaut 1 du cadrage (à confirmer) : « Un remplacement à un instant déjà passé est admis tant que l'astreinte n'est
    // pas finie » (« Le tableau dit qui a vraiment été d'astreinte »). Horloge figée le 10-03 à 12:00 : remplacement saisi la veille
    // à 22:15. Puis en temps réel (sans horloge figée, la base lisant aussi l'heure réelle) : une astreinte en cours depuis deux jours,
    // remplacée il y a vingt-quatre heures. Écarte : un instant passé refusé ; un instant ramené à maintenant ; une base qui
    // refuserait une fin avancée dans le passé ; une première partie, finie une fois coupée, encore modifiable (elle devient trace).
    test('remplacement à un instant déjà passé (J-2b, choix par défaut 1) : admis tant que l’astreinte n’est pas finie, à l’instant saisi ; la part écoulée du premier technicien devient une astreinte finie, non modifiable', async () => {
      await etat();
      const id = await poser(DEBUT, FIN, 'A', true);
      await sousHorloge(MAINTENANT, async () => {
        const [premiere, suite] = await ok(remplacer(id, { jour: '09-03-2027', heure: '22:15', intervenantId: fiches.B.id }), 201);
        assert.deepEqual([premiere.fin, suite.debut, suite.fin], ['2027-03-09T21:15:00.000Z', '2027-03-09T21:15:00.000Z', FIN]);
        await sansEcriture(() => appeler('patch', `/astreintes/${id}`, { intervenantId: fiches.C.id }), 409, REFUS.finie, 'part écoulée : finie');
        await sansEcriture(() => remplacer(id, { jour: '09-03-2027', heure: '12:00', intervenantId: fiches.C.id }), 409, REFUS.finie, 'part écoulée : plus de remplacement');
      });
      // Temps réel.
      await etat();
      const enCours = await poser({ h: -48 }, { h: 24 * 5 }, 'A', true);
      const parisLocal = (instant) => {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(instant).map((x) => [x.type, x.value]));
        return { jour: `${p.day}-${p.month}-${p.year}`, heure: `${p.hour}:${p.minute}` };
      };
      let cible = new Date(Math.floor((Date.now() - 24 * H) / 60_000) * 60_000);
      // Hors des heures de la nuit où l'heure change (une heure absente ou double déplacerait l'instant).
      if (['02', '03'].includes(parisLocal(cible).heure.slice(0, 2))) cible = new Date(cible.getTime() - 3 * H);
      const [premiere, suite] = await ok(remplacer(enCours, { ...parisLocal(cible), intervenantId: fiches.B.id }), 201);
      assert.deepEqual([premiere.fin, suite.debut, premiere.publiee, suite.publiee, suite.remplacement], [cible.toISOString(), cible.toISOString(), true, true, true]);
      assert.equal((await enBaseR()).length, 2);
    });

    // Bornes de la période (lundi 08-03 08:00 → lundi 15-03 08:00, Paris) : au début exact, à la fin exacte, une minute avant le
    // début, une minute après la fin, la veille et le lendemain : refusés ; une minute après le début, puis, sur la suite ainsi
    // créée, une minute avant la fin : admis. Écarte : des bornes incluses (une suite vide, ou une première partie vide) ; une heure
    // lue en UTC (08:00 UTC, soit 09:00 à Paris, tomberait pendant l'astreinte et serait admise ; 07:59 UTC, avant 08:00 à Paris, de
    // même) ; un remplacement d'un remplacement refusé. Puis, sur une astreinte à venir, un instant avant son début : le message
    // renvoie au changement de technicien.
    test('remplacement hors de la période (J-2b) : refusé 400 au message exact, sans écriture, au début exact, à la fin exacte, avant et après ; une minute après le début et une minute avant la fin, admis (remplacement d’un remplacement compris)', async () => {
      await etat();
      const id = await poser(DEBUT, FIN, 'A', true);
      await sousHorloge(MAINTENANT, async () => {
        for (const [jour, heure, quoi] of [
          ['08-03-2027', '08:00', 'début exact'], ['15-03-2027', '08:00', 'fin exacte'], ['08-03-2027', '07:59', 'une minute avant le début'],
          ['15-03-2027', '08:01', 'une minute après la fin'], ['07-03-2027', '20:00', 'la veille'], ['16-03-2027', '08:00', 'le lendemain'], ['08-03-2026', '12:00', 'un an plus tôt'],
        ]) {
          await sansEcriture(() => remplacer(id, { jour, heure, intervenantId: fiches.B.id }), 400, REFUS.remplacementInstant, quoi);
        }
        const [, suite] = await ok(remplacer(id, { jour: '08-03-2027', heure: '08:01', intervenantId: fiches.B.id }), 201);
        assert.deepEqual([suite.debut, suite.fin], ['2027-03-08T07:01:00.000Z', FIN]);
        const [premiereDeLaSuite, derniere] = await ok(remplacer(suite.id, { jour: '15-03-2027', heure: '07:59', intervenantId: fiches.C.id }), 201);
        assert.deepEqual([premiereDeLaSuite.id, premiereDeLaSuite.fin, derniere.debut, derniere.fin], [suite.id, '2027-03-15T06:59:00.000Z', '2027-03-15T06:59:00.000Z', FIN]);
      });
      assert.deepEqual(await enBaseR(), [
        [DEBUT, '2027-03-08T07:01:00.000Z', 'A', true, false],
        ['2027-03-08T07:01:00.000Z', '2027-03-15T06:59:00.000Z', 'B', true, true],
        ['2027-03-15T06:59:00.000Z', FIN, 'C', true, true],
      ]);
      // Astreinte à venir : un instant avant son début est refusé (on change simplement son technicien).
      await etat();
      const aVenir = await poser(FIN, '2027-03-22T07:00:00.000Z', 'A', false);
      await sousHorloge(MAINTENANT, () => sansEcriture(() => remplacer(aVenir, { jour: '12-03-2027', heure: '10:00', intervenantId: fiches.B.id }), 400, REFUS.remplacementInstant, 'avant le début d’une astreinte à venir'));
    });

    // Écarte : un corps lu en partie (un remplaçant sans jour, un jour sans heure) ; un jour impossible (30-02), à l'année courte, à
    // barres obliques, numérique ; une date-heure (le jour et l'heure se saisissent à part, l'heure dans le fuseau de la société, et
    // non un instant UTC) ; une heure hors du format HH:MM ; une fiche vide ou non textuelle. Le refus de forme vient avant la lecture
    // de l'astreinte (inconnue : 400, et non 404).
    test('remplacement refusé 400 pour une forme invalide (J-2b) : jour, heure ou fiche absents ou mal formés, date-heure refusée, au message exact, sans écriture, avant la lecture de l’astreinte', async () => {
      await etat();
      const id = await poser(DEBUT, FIN, 'A', true);
      const B = fiches.B.id;
      const corps = [
        {}, [], { heure: '19:30', intervenantId: B }, { jour: '12-03-2027', intervenantId: B }, { jour: '12-03-2027', heure: '19:30' },
        { jour: null, heure: '19:30', intervenantId: B }, { jour: '30-02-2027', heure: '19:30', intervenantId: B }, { jour: '12-03-27', heure: '19:30', intervenantId: B },
        { jour: '12/03/2027', heure: '19:30', intervenantId: B }, { jour: 20270312, heure: '19:30', intervenantId: B }, { jour: ' 12-03-2027', heure: '19:30', intervenantId: B },
        { jour: '2027-03-12T19:30:00.000Z', heure: '19:30', intervenantId: B }, { jour: '2027-03-12T19:30', heure: '19:30', intervenantId: B },
        { jour: '12-03-2027 19:30', heure: '19:30', intervenantId: B },
        { jour: '12-03-2027', heure: '7:30', intervenantId: B }, { jour: '12-03-2027', heure: '24:00', intervenantId: B }, { jour: '12-03-2027', heure: '19:60', intervenantId: B },
        { jour: '12-03-2027', heure: '19:30:00', intervenantId: B }, { jour: '12-03-2027', heure: '19h30', intervenantId: B }, { jour: '12-03-2027', heure: 1930, intervenantId: B },
        { jour: '12-03-2027', heure: null, intervenantId: B }, { jour: '12-03-2027', heure: '19:30', intervenantId: '' }, { jour: '12-03-2027', heure: '19:30', intervenantId: 3 },
        { jour: '12-03-2027', heure: '19:30', intervenantId: null }, { jour: '12-03-2027', heure: '19:30', intervenantId: [B] },
      ];
      await sousHorloge(MAINTENANT, async () => {
        for (const c of corps) await sansEcriture(() => remplacer(id, c), 400, REFUS.remplacementForme, `corps ${JSON.stringify(c)}`);
        await sansEcriture(() => remplacer(randomUUID(), { jour: '12-03-2027', heure: '7:30', intervenantId: B }), 400, REFUS.remplacementForme, 'astreinte inconnue, forme invalide : la forme d’abord');
      });
    });

    // Écarte : un remplaçant identique au technicien (rien ne changerait, mais une ligne de plus) ; une fiche inconnue admise ; une
    // astreinte finie coupée après coup (trace de ce qui a été assuré), selon l'horloge du serveur (figée après la fin) comme en temps
    // réel ; une astreinte inconnue sans 404. Ordre des refus (code de la route) : forme (400), astreinte inconnue (404), finie (409),
    // instant (400), fiche inconnue (400), même technicien (400).
    test('remplacement refusé (J-2b) : même technicien et fiche inconnue (400), astreinte inconnue (404), astreinte finie (409, horloge figée après sa fin comme en temps réel), aux messages exacts, sans écriture, dans l’ordre du code', async () => {
      await etat();
      const id = await poser(DEBUT, FIN, 'A', true);
      const finieReelle = await poser({ h: -24 * 14 }, { h: -24 * 7 }, 'B', true);
      const corpsValide = { jour: '12-03-2027', heure: '19:30', intervenantId: fiches.B.id };
      await sousHorloge(MAINTENANT, async () => {
        await sansEcriture(() => remplacer(id, { ...corpsValide, intervenantId: fiches.A.id }), 400, REFUS.remplacementMeme, 'même technicien');
        for (const inconnu of [randomUUID(), 'pas-un-identifiant']) await sansEcriture(() => remplacer(id, { ...corpsValide, intervenantId: inconnu }), 400, REFUS.intervenant, `fiche ${inconnu}`);
        await sansEcriture(() => remplacer(randomUUID(), corpsValide), 404, REFUS.introuvable, 'astreinte inconnue');
        // Instant hors période et fiche inconnue : l'instant d'abord.
        await sansEcriture(() => remplacer(id, { jour: '16-03-2027', heure: '08:00', intervenantId: randomUUID() }), 400, REFUS.remplacementInstant, 'instant avant fiche');
      });
      // Temps réel (horloge du serveur non figée) : une astreinte finie il y a une semaine, instant hors période : finie d'abord.
      await sansEcriture(() => remplacer(finieReelle, corpsValide), 409, REFUS.finie, 'finie en temps réel, instant hors période : finie d’abord');
      // Horloge figée après la fin (lundi 15-03 08:00) : finie pour le serveur, d'abord, même avec un instant pendant elle.
      await sousHorloge('2027-03-15T07:00:00.000Z', () => sansEcriture(() => remplacer(id, corpsValide), 409, REFUS.finie, 'finie à sa fin exacte'));
      await sousHorloge('2027-03-20T11:00:00.000Z', () => sansEcriture(() => remplacer(id, { ...corpsValide, intervenantId: randomUUID() }), 409, REFUS.finie, 'finie, fiche inconnue : finie d’abord'));
      // Une minute avant la fin : encore en cours, admis.
      await sousHorloge('2027-03-15T06:59:00.000Z', async () => ok(remplacer(id, corpsValide), 201));
      assert.equal((await enBaseR()).length, 3);
    });

    // Droits (choix par défaut du cadrage, règle 5 : garde d'écriture du planning, comme les autres écritures du tableau). Écarte :
    // un remplacement ouvert au technicien, même à celui dont c'est l'astreinte ; refusé à l'assistante technique, au responsable ou au
    // conducteur de travaux ; ouvert aux types sans planning, sans session, par clé d'intégration ou sur /api/v1 ; une route qui
    // ignorerait le module Astreintes ou le Planning ; un journal au nom d'un autre compte.
    test('remplacement : admis au super administrateur, à l’administration, au directeur, au responsable, au conducteur de travaux et à l’assistante technique (journal à leur nom) ; 403 au technicien (le sien compris) et aux types sans planning, 401 sans session ou par clé, 404 sur /api/v1 ; module ou planning désactivé : 403, sauf le super administrateur ; sans écriture', async () => {
      const corps = { jour: '12-03-2027', heure: '19:30', intervenantId: fiches.B.id };
      for (const cle of ECRIVAINS) {
        await etat();
        const id = await poser(DEBUT, FIN, 'A', true);
        const avant = await idsJournal();
        await sousHorloge(MAINTENANT, async () => ok(remplacer(id, corps, auth(cle)), 201));
        assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.type, e.action, e.cibleId, e.auteurId]), [['ASTREINTE', 'REMPLACEMENT', id, comptes[cle].id]], `${cle} : journal à son nom`);
        assert.equal((await enBaseR()).length, 2, `${cle} : deux astreintes`);
      }
      await etat();
      const id = await poser(DEBUT, FIN, 'TECH', true);
      const cle = await cleTousScopes();
      const corpsTech = { ...corps, intervenantId: fiches.A.id };
      await sousHorloge(MAINTENANT, async () => {
        for (const tech of ['TECH', 'TECH-SANS-FICHE']) await sansEcriture(() => remplacer(id, corpsTech, auth(tech)), 403, REFUS.technicien, `${tech}`);
        for (const [compte, message] of SANS_PLANNING()) await sansEcriture(() => remplacer(id, corpsTech, auth(compte)), 403, message, compte);
        await sansEcriture(() => remplacer(id, corpsTech, null), 401, REFUS.authentification, 'sans session');
        await sansEcriture(() => remplacer(id, corpsTech, entete(jwt.sign({ id: comptes.AD.id }, 'autre-secret'))), 401, REFUS.session, 'jeton d’un autre secret');
        await sansEcriture(() => remplacer(id, corpsTech, entete(cle)), 401, REFUS.session, 'clé d’intégration');
        await sansEcriture(() => appeler('post', `/v1/astreintes/${id}/remplacement`, corpsTech, entete(cle)), 404, undefined, 'clé d’intégration sur /api/v1');
      });
      // Module Astreintes désactivé : 403 ASTREINTES_DESACTIVEES (après la garde du technicien) ; le super administrateur prépare.
      await etat({ module: false });
      const coupe = await poser(DEBUT, FIN, 'A', true);
      await sousHorloge(MAINTENANT, async () => {
        for (const compte of ['AD', 'DIR', 'RESP', 'CT', 'AT']) await sansEcriture(() => remplacer(coupe, corps, auth(compte)), 403, REFUS.desactive, `${compte} : module désactivé`, 'ASTREINTES_DESACTIVEES');
        await sansEcriture(() => remplacer(coupe, corps, auth('TECH')), 403, REFUS.technicien, 'TECH : garde du technicien d’abord');
        await ok(remplacer(coupe, corps), 201);
      });
      // Planning désactivé : 403 PLANNING_DESACTIVE, avant la garde du module.
      await etat({ planning: false, module: false });
      const sansPlanning = await poser(DEBUT, FIN, 'A', true);
      await sousHorloge(MAINTENANT, async () => {
        for (const compte of ['AD', 'AT']) await sansEcriture(() => remplacer(sansPlanning, corps, auth(compte)), 403, REFUS.planningCoupe, `${compte} : planning désactivé`, 'PLANNING_DESACTIVE');
      });
      await etat();
    });

    // Garde en base (S1) : « Une fin raccourcie seule ouvrirait un trou. » La fin d'une astreinte ne peut qu'avancer, et le
    // déclencheur de contrainte différé exige à la validation une astreinte qui prend exactement la suite : de la nouvelle fin à
    // l'ancienne, dans le même état, marquée remplacement. Témoin : la même fin avancée, annulée sans validation, n'est pas refusée
    // (vérification différée, sur laquelle la route compte : elle raccourcit d'abord, puis crée la suite). Écarte : une fin avancée
    // sans suite ; une suite non marquée, d'un autre état, qui laisse un trou avant ou après, ou qui déborde l'ancienne fin ; une
    // vérification qui ne jouerait qu'à SET CONSTRAINTS et non au COMMIT réel.
    test('garde en base (J-2b) : une fin avancée sans l’astreinte du remplaçant qui prend exactement la suite (même état, marquée, jusqu’à l’ancienne fin) est refusée à la validation (SET CONSTRAINTS ALL IMMEDIATE, puis COMMIT réel), au message exact ; avec elle, admise ; vérification différée', async () => {
      await etat();
      const t = (iso) => `'${iso}'::timestamptz AT TIME ZONE 'UTC'`;
      const inserer = ({ id = randomUUID(), debut, fin, fiche = 'B', publiee = false, remplacement = true }) => `INSERT INTO "Astreinte" ("id", "debut", "fin", "intervenantId", "publiee", "remplacement", "updatedAt") VALUES ('${id}', ${t(debut)}, ${t(fin)}, '${fiches[fiche].id}', ${publiee}, ${remplacement}, now())`;
      const X = randomUUID();
      const COUPURE = '2027-03-12T18:30:00.000Z';
      const poserX = (publiee) => async () => { await sql.query(inserer({ id: X, debut: DEBUT, fin: FIN, fiche: 'A', publiee, remplacement: false })); };
      const raccourcir = `UPDATE "Astreinte" SET "fin" = ${t(COUPURE)} WHERE "id" = '${X}'`;
      const refuseALaValidation = async (texte, preparer, quoi) => {
        const erreur = await essaiImmediat(texte, preparer);
        assert.equal(erreur?.code, '23514', `${quoi} : ${erreur?.message ?? 'admis'}`);
        assert.equal(erreur.message, BASE.suite, quoi);
      };
      for (const publiee of [false, true]) {
        const etatX = publiee ? 'publiée' : 'proposée';
        assert.equal(await essai(raccourcir, poserX(publiee)), null, `${etatX} : fin avancée, annulée sans validation (vérification différée)`);
        await refuseALaValidation(raccourcir, poserX(publiee), `${etatX} : fin avancée sans suite`);
        assert.equal(await essaiImmediat(`${raccourcir}; ${inserer({ debut: COUPURE, fin: FIN, publiee })}`, poserX(publiee)), null, `${etatX} : suite exacte admise`);
        for (const [suite, quoi] of [
          [{ debut: COUPURE, fin: FIN, publiee, remplacement: false }, 'suite non marquée'],
          [{ debut: COUPURE, fin: FIN, publiee: !publiee }, 'suite d’un autre état'],
          [{ debut: COUPURE, fin: '2027-03-14T07:00:00.000Z', publiee }, 'suite qui finit avant l’ancienne fin'],
          [{ debut: '2027-03-12T19:30:00.000Z', fin: FIN, publiee }, 'suite qui commence après la nouvelle fin'],
          [{ debut: COUPURE, fin: '2027-03-16T07:00:00.000Z', publiee }, 'suite qui déborde l’ancienne fin'],
        ]) {
          await refuseALaValidation(`${raccourcir}; ${inserer(suite)}`, poserX(publiee), `${etatX} : ${quoi}`);
        }
      }
      // COMMIT réel : refusé sans suite (l'astreinte garde sa fin), admis avec elle.
      await sql.query(inserer({ id: X, debut: DEBUT, fin: FIN, fiche: 'A', publiee: true, remplacement: false }));
      await sql.query('BEGIN');
      let erreur = null;
      try {
        await sql.query(raccourcir);
        await sql.query('COMMIT');
      } catch (e) {
        erreur = e;
      } finally {
        await sql.query('ROLLBACK').catch(() => {});
      }
      assert.equal(erreur?.code, '23514', `COMMIT sans suite : ${erreur?.message ?? 'admis'}`);
      assert.equal(erreur.message, BASE.suite);
      assert.deepEqual(await enBaseR(), [[DEBUT, FIN, 'A', true, false]], 'COMMIT refusé : fin inchangée');
      await sql.query('BEGIN');
      await sql.query(raccourcir);
      await sql.query(inserer({ debut: COUPURE, fin: FIN, publiee: true }));
      await sql.query('COMMIT');
      assert.deepEqual(await enBaseR(), [[DEBUT, COUPURE, 'A', true, false], [COUPURE, FIN, 'B', true, true]], 'COMMIT avec la suite');
      await etat();
    });

    // Garde en base redéfinie (S1, S2) : début et fin rallongée refusés aussitôt (adaptation du test J-2a plus haut, pour la fin) ;
    // marque `remplacement` figée dans les deux sens ; suppression d'une astreinte suivie d'une autre (accolée ou après un trou)
    // refusée, publiée et finie d'abord par leurs propres refus ; la dernière se supprime, une astreinte antérieure ne la retenant
    // pas. Écarte : une suite de remplacement retirée de sa marque (la proposition repartirait d'elle) ou une astreinte du roulement
    // marquée après coup ; un trou ouvert au milieu par une écriture directe.
    test('garde en base (J-2b) : marque de remplacement non modifiable ; seule la dernière astreinte du tableau se supprime (suivie, même après un trou : refusée au message exact) ; publiée ou finie : leur refus d’abord', async () => {
      await etat();
      const t = (iso) => `'${iso}'::timestamptz AT TIME ZONE 'UTC'`;
      const inserer = (id, debut, fin, { publiee = false, remplacement = false, finie = false } = {}) => (finie
        ? `INSERT INTO "Astreinte" ("id", "debut", "fin", "intervenantId", "publiee", "remplacement", "updatedAt") VALUES ('${id}', (now() AT TIME ZONE 'UTC') - interval '14 days', (now() AT TIME ZONE 'UTC') - interval '7 days', '${fiches.A.id}', ${publiee}, ${remplacement}, now())`
        : `INSERT INTO "Astreinte" ("id", "debut", "fin", "intervenantId", "publiee", "remplacement", "updatedAt") VALUES ('${id}', ${t(debut)}, ${t(fin)}, '${fiches.A.id}', ${publiee}, ${remplacement}, now())`);
      const refuse = async (texte, preparer, message, quoi) => {
        const erreur = await essai(texte, preparer);
        assert.equal(erreur?.code, '23514', `${quoi} : ${erreur?.message ?? 'admis'}`);
        assert.equal(erreur.message, message, quoi);
      };
      const [X1, X2, X3] = [randomUUID(), randomUUID(), randomUUID()];
      const poserTout = (...requetes) => async () => { for (const r of requetes) await sql.query(r); };
      // Marque.
      await refuse(`UPDATE "Astreinte" SET "remplacement" = true WHERE "id" = '${X1}'`, poserTout(inserer(X1, DEBUT, FIN)), BASE.marque, 'astreinte du roulement marquée');
      await refuse(`UPDATE "Astreinte" SET "remplacement" = false WHERE "id" = '${X1}'`, poserTout(inserer(X1, DEBUT, FIN, { remplacement: true })), BASE.marque, 'marque retirée');
      await refuse(`UPDATE "Astreinte" SET "remplacement" = false WHERE "id" = '${X1}'`, poserTout(inserer(X1, DEBUT, FIN, { remplacement: true, publiee: true })), BASE.marque, 'marque retirée, publiée');
      assert.equal(await essai(`UPDATE "Astreinte" SET "intervenantId" = '${fiches.B.id}' WHERE "id" = '${X1}'`, poserTout(inserer(X1, DEBUT, FIN, { remplacement: true }))), null, 'suite : technicien changé');
      await refuse(`UPDATE "Astreinte" SET "debut" = "debut" - interval '1 minute' WHERE "id" = '${X1}'`, poserTout(inserer(X1, DEBUT, FIN, { remplacement: true })), BASE.periode, 'suite : début avancé');
      await refuse(`UPDATE "Astreinte" SET "fin" = "fin" + interval '1 minute' WHERE "id" = '${X1}'`, poserTout(inserer(X1, DEBUT, FIN, { remplacement: true })), BASE.periode, 'suite : fin rallongée');
      // Suppression : seule la dernière.
      const accolees = poserTout(inserer(X1, '2027-03-01T07:00:00.000Z', DEBUT), inserer(X2, DEBUT, FIN));
      await refuse(`DELETE FROM "Astreinte" WHERE "id" = '${X1}'`, accolees, BASE.derniere, 'suivie d’une astreinte accolée');
      assert.equal(await essai(`DELETE FROM "Astreinte" WHERE "id" = '${X2}'`, accolees), null, 'la dernière, précédée d’une autre');
      const apresUnTrou = poserTout(inserer(X1, '2027-03-01T07:00:00.000Z', DEBUT), inserer(X3, '2027-03-22T07:00:00.000Z', '2027-03-29T06:00:00.000Z'));
      await refuse(`DELETE FROM "Astreinte" WHERE "id" = '${X1}'`, apresUnTrou, BASE.derniere, 'suivie d’une astreinte après un trou');
      await refuse(`DELETE FROM "Astreinte" WHERE "id" = '${X1}'`, poserTout(inserer(X1, '2027-03-01T07:00:00.000Z', DEBUT, { publiee: true }), inserer(X2, DEBUT, FIN)), BASE.publiee, 'publiée au milieu : publiée d’abord');
      await refuse(`DELETE FROM "Astreinte" WHERE "id" = '${X1}'`, poserTout(inserer(X1, null, null, { finie: true }), inserer(X2, DEBUT, FIN)), BASE.finie, 'finie au milieu : finie d’abord');
      assert.equal((await sql.query('SELECT count(*)::int AS n FROM "Astreinte"')).rows[0].n, 0, 'essais annulés');
    });

    // Suppression par l'API (S2, N2 du suivi #1073, choix par défaut 2 du cadrage) : « seule la dernière astreinte du tableau (la
    // plus tardive) se supprime, et seulement proposée ; au milieu, on change son technicien ». Écarte : une proposée au milieu
    // supprimée (trou qu'aucune proposition ne comblerait) ; une astreinte suivie après un trou tenue pour la dernière ; un refus qui
    // masquerait celui de la publication ; une astreinte antérieure qui empêcherait de supprimer la dernière ; l'assistante
    // technique refusée.
    test('suppression (J-2b) : une astreinte proposée suivie d’une autre (accolée, après un trou, ou en cours) est refusée 409 au message exact, sans écriture ; publiée au milieu : refus de la publication ; la dernière se supprime, puis l’avant-dernière devenue dernière', async () => {
      await etat();
      const p1 = await poser('2027-03-01T07:00:00.000Z', DEBUT, 'A', false);
      const p2 = await poser(DEBUT, FIN, 'B', false);
      const p3 = await poser('2027-03-22T07:00:00.000Z', '2027-03-29T06:00:00.000Z', 'C', false); // après un trou d'une semaine
      for (const [id, quoi] of [[p1, 'première, suivie d’une astreinte accolée'], [p2, 'deuxième, suivie après un trou']]) {
        for (const cle of ['SA', 'AT']) await sansEcriture(() => appeler('delete', `/astreintes/${id}`, undefined, auth(cle)), 409, REFUS.suppressionDerniere, `${cle} : ${quoi}`);
      }
      await ok(appeler('delete', `/astreintes/${p3}`, undefined, auth('AT')));
      assert.deepEqual(await idsEnBase(), [p1, p2], 'la dernière supprimée');
      await ok(appeler('delete', `/astreintes/${p2}`));
      assert.deepEqual(await idsEnBase(), [p1], 'l’avant-dernière, devenue dernière, supprimée');
      await etat();
      const publiee = await poser('2027-03-01T07:00:00.000Z', DEBUT, 'A', true);
      await poser(DEBUT, FIN, 'B', false);
      await sansEcriture(() => appeler('delete', `/astreintes/${publiee}`), 409, REFUS.publieeSuppression, 'publiée au milieu : publiée d’abord');
      await etat();
      const enCours = await poser({ h: -24 }, { h: 24 * 6 }, 'A', false);
      await poser(DEBUT, FIN, 'B', false);
      await sansEcriture(() => appeler('delete', `/astreintes/${enCours}`), 409, REFUS.suppressionDerniere, 'en cours, suivie d’une astreinte à venir');
    });

    // Choix du contrôle de cohérence avant code : « la proposition du roulement reprend après le technicien de la dernière astreinte
    // qui n'est pas née d'un remplacement (colonne Astreinte.remplacement) : avec la liste A, B, C, si C remplace B en cours de la
    // dernière semaine, la semaine suivante va à C (après B), pas à A ». Puis un remplaçant hors de la liste (D), lui-même remplacé
    // (E) : la suite reprend après B (C). Écarte : la suite du technicien de la dernière astreinte (A après C ; tête de liste pour D
    // ou E, absents de la liste) ; un compteur de rotation (trois astreintes au tableau : A) ; une proposition qui repartirait de la
    // fin de la première partie (chevauchement) au lieu de l'ancienne fin.
    test('proposition après un remplacement (J-2b) : elle part de la fin de la dernière astreinte et reprend après le technicien de la dernière astreinte qui n’est pas née d’un remplacement (liste A, B, C : C remplace B, la semaine suivante va à C) ; remplaçant hors liste, remplacé à son tour : même reprise', async () => {
      await etat({ releve: { jour: 1, heure: '08:00' }, roulement: ['A', 'B', 'C'] });
      await sousHorloge(MAINTENANT, async () => {
        const [, b] = await ok(proposer(2), 201);
        await ok(remplacer(b.id, { jour: '18-03-2027', heure: '12:00', intervenantId: fiches.C.id }), 201);
        const suite = await ok(proposer(1), 201);
        // lun. 22-03 08:00 CET → lun. 29-03 08:00 CEST (passage à l'heure d'été le 28-03).
        assert.deepEqual(depuisReponseR(suite), [['2027-03-22T07:00:00.000Z', '2027-03-29T06:00:00.000Z', 'C', false, false]], 'après B vient C');
      });
      assert.deepEqual(await enBaseR(), [
        [DEBUT, FIN, 'A', false, false],
        [FIN, '2027-03-18T11:00:00.000Z', 'B', false, false],
        ['2027-03-18T11:00:00.000Z', '2027-03-22T07:00:00.000Z', 'C', false, true],
        ['2027-03-22T07:00:00.000Z', '2027-03-29T06:00:00.000Z', 'C', false, false],
      ]);
      await etat({ releve: { jour: 1, heure: '08:00' }, roulement: ['A', 'B', 'C'] });
      await sousHorloge(MAINTENANT, async () => {
        const [, b] = await ok(proposer(2), 201);
        const [, d] = await ok(remplacer(b.id, { jour: '18-03-2027', heure: '12:00', intervenantId: fiches.D.id }), 201);
        await ok(remplacer(d.id, { jour: '20-03-2027', heure: '09:00', intervenantId: fiches.E.id }), 201);
        assert.deepEqual(depuisReponseR(await ok(proposer(1), 201)), [['2027-03-22T07:00:00.000Z', '2027-03-29T06:00:00.000Z', 'C', false, false]], 'après B vient C, malgré D puis E');
      });
      assert.deepEqual((await enBaseR()).map((l) => [l[2], l[4]]), [['A', false], ['B', false], ['D', true], ['E', true], ['C', false]]);
    });

    // S3 (N5 du suivi #1073) : le refus « relève absente » s'adresse aussi à l'assistante technique, qui propose le roulement sans
    // régler la relève : il dit qui la règle, à la troisième personne. Écarte : l'ancien texte (« Réglez d’abord… »).
    test('relève absente (J-2b) : la proposition refusée 409 au texte à la troisième personne, pour l’assistante technique comme pour l’administration, sans écriture', async () => {
      await etat({ roulement: ['A', 'B'] });
      for (const cle of ['AT', 'RESP', 'AD', 'SA']) await sansEcriture(() => proposer(1, auth(cle)), 409, REFUS.releveAbsente, `${cle} : relève absente`);
      assert.ok(!REFUS.releveAbsente.includes('Réglez'), 'texte à la troisième personne');
    });

    // Choix du contrôle de cohérence avant code : changer le technicien de toute une astreinte commencée reste possible, comme
    // correction d'une erreur de saisie (journal MODIFICATION, détail « Correction du technicien de toute la période, astreinte
    // déjà commencée. ») ; le remplacement en est une action distincte. Bornes : l'astreinte qui commence à l'instant même est
    // commencée, celle qui commence dans une minute ne l'est pas. Écarte : une correction qui couperait la période (deux lignes) ou
    // la marquerait remplacement ; un détail sur une astreinte à venir ; une comparaison stricte au début (`<` au lieu de `<=`).
    test('changement du technicien de toute la période (J-2b) : sur une astreinte commencée, correction journalisée MODIFICATION avec le détail dédié, période entière et non marquée ; à venir, sans détail ; commencée à l’instant même', async () => {
      await etat();
      const commencee = await poser(DEBUT, FIN, 'A', true);
      const aVenir = await poser(FIN, '2027-03-22T07:00:00.000Z', 'B', false);
      const detail = 'Correction du technicien de toute la période, astreinte déjà commencée.';
      let avant = await idsJournal();
      await sousHorloge(MAINTENANT, async () => {
        await ok(appeler('patch', `/astreintes/${commencee}`, { intervenantId: fiches.C.id }));
        await ok(appeler('patch', `/astreintes/${aVenir}`, { intervenantId: fiches.D.id }));
      });
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.action, e.cibleId, e.avant, e.apres, e.detail]), [
        ['MODIFICATION', commencee, { technicien: nom('A') }, { technicien: nom('C') }, detail],
        ['MODIFICATION', aVenir, { technicien: nom('B') }, { technicien: nom('D') }, null],
      ]);
      assert.deepEqual(await enBaseR(), [[DEBUT, FIN, 'C', true, false], [FIN, '2027-03-22T07:00:00.000Z', 'D', false, false]], 'périodes entières, aucune marque');
      avant = await idsJournal();
      await sousHorloge('2027-03-15T06:59:00.000Z', async () => ok(appeler('patch', `/astreintes/${aVenir}`, { intervenantId: fiches.E.id })));
      await sousHorloge(FIN, async () => ok(appeler('patch', `/astreintes/${aVenir}`, { intervenantId: fiches.B.id })));
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => e.detail), [null, detail], 'une minute avant le début : à venir ; au début exact : commencée');
    });

    // T1 du suivi #1073 (contrôle de cohérence de #1072) et consigne de Claude Code (« un remplacement à 02:30 un dimanche de
    // changement d'heure »). Le remplacement suit le calcul de la relève (cadrage S1 : « même calcul que la relève » ; commentaire
    // d'instantEntreprise : « Une heure qui n'existe pas (passage à l'heure d'été) tombe une heure plus tard ; une heure qui existe
    // deux fois (retour à l'heure d'hiver) prend l'une des deux »). Dimanche 28-03-2027 : 02:30 n'existe pas à Paris, il tombe à
    // 03:30 (heure d'été, 01:30 UTC). Dimanche 31-10-2027 : 02:30 existe deux fois (00:30 et 01:30 UTC) : l'une des deux, la période
    // restant continue. Relève le dimanche à 02:30 (test proposé par T1) : en mars, du 21-03 02:30 (01:30 UTC) au 28-03 03:30 (01:30
    // UTC), 168 heures, puis jusqu'au 04-04 02:30 (00:30 UTC), 167 heures ; en octobre, du 24-10 02:30 (00:30 UTC) à la relève du 31-10
    // (l'une des deux), puis au 07-11 02:30 (01:30 UTC), 337 heures en tout. Écarte : un refus ou une erreur 500 sur une heure absente
    // ou double ; une heure lue en UTC (02:30 UTC) ; des périodes discontinues ; des semaines de 168 heures fixes.
    test('changements d’heure (J-2b, T1 du suivi #1073) : remplacement saisi à 02:30 le dimanche du passage à l’heure d’été (03:30) et du retour à l’heure d’hiver (l’une des deux), période continue ; relève le dimanche à 02:30 : périodes continues autour des deux changements', async () => {
      await etat();
      const ete = await poser('2027-03-22T07:00:00.000Z', '2027-03-29T06:00:00.000Z', 'A', true);
      let avant = await idsJournal();
      const [p1, s1] = await sousHorloge('2027-03-24T12:00:00.000Z', async () => ok(remplacer(ete, { jour: '28-03-2027', heure: '02:30', intervenantId: fiches.B.id }), 201));
      assert.deepEqual([p1.fin, s1.debut, s1.fin], ['2027-03-28T01:30:00.000Z', '2027-03-28T01:30:00.000Z', '2027-03-29T06:00:00.000Z']);
      assert.ok((await nouvellesEntrees(avant))[0].detail.startsWith(`Remplacement à partir du 28-03-2027 03:30 : ${nom('A')} d’astreinte du 22-03-2027 08:00 au 28-03-2027 03:30, `));
      await etat();
      const hiver = await poser('2027-10-25T06:00:00.000Z', '2027-11-01T07:00:00.000Z', 'A', true);
      avant = await idsJournal();
      const [p2, s2] = await sousHorloge('2027-10-27T12:00:00.000Z', async () => ok(remplacer(hiver, { jour: '31-10-2027', heure: '02:30', intervenantId: fiches.B.id }), 201));
      assert.ok(['2027-10-31T00:30:00.000Z', '2027-10-31T01:30:00.000Z'].includes(p2.fin), `02:30 du 31-10, l’une des deux : ${p2.fin}`);
      assert.deepEqual([s2.debut, s2.fin], [p2.fin, '2027-11-01T07:00:00.000Z'], 'période continue');
      assert.ok((await nouvellesEntrees(avant))[0].detail.startsWith('Remplacement à partir du 31-10-2027 02:30 : '));
      // Relève le dimanche à 02:30.
      await etat({ releve: { jour: 7, heure: '02:30' }, roulement: ['A', 'B'] });
      avant = await idsJournal();
      await sousHorloge('2027-03-24T12:00:00.000Z', async () => ok(proposer(2), 201));
      assert.deepEqual(await enBase(), [
        ['2027-03-21T01:30:00.000Z', '2027-03-28T01:30:00.000Z', 'A', false],
        ['2027-03-28T01:30:00.000Z', '2027-04-04T00:30:00.000Z', 'B', false],
      ]);
      assert.deepEqual([heures('2027-03-21T01:30:00.000Z', '2027-03-28T01:30:00.000Z'), heures('2027-03-28T01:30:00.000Z', '2027-04-04T00:30:00.000Z')], [168, 167]);
      assert.equal((await nouvellesEntrees(avant))[0].detail, `2 astreinte(s) proposée(s) : du 21-03-2027 02:30 au 28-03-2027 03:30, ${nom('A')} ; du 28-03-2027 03:30 au 04-04-2027 02:30, ${nom('B')}.`);
      await etat({ releve: { jour: 7, heure: '02:30' }, roulement: ['A', 'B'] });
      await sousHorloge('2027-10-27T12:00:00.000Z', async () => ok(proposer(2), 201));
      const octobre = await enBase();
      assert.equal(octobre.length, 2);
      assert.equal(octobre[0][0], '2027-10-24T00:30:00.000Z', 'dim. 24-10 02:30 (heure d’été)');
      assert.ok(['2027-10-31T00:30:00.000Z', '2027-10-31T01:30:00.000Z'].includes(octobre[0][1]), `relève du 31-10, l’une des deux : ${octobre[0][1]}`);
      assert.equal(octobre[1][0], octobre[0][1], 'périodes accolées');
      assert.equal(octobre[1][1], '2027-11-07T01:30:00.000Z', 'dim. 07-11 02:30 (heure d’hiver)');
      assert.equal(heures(octobre[0][0], octobre[1][1]), 337);
    });

    // T-1 de l'audit des droits de #1076 (mutant « verrou des paramètres retiré du remplacement », survivant) : le remplacement se
    // met à la file sous le verrou de la ligne des paramètres, comme la publication. Une transaction tient ce verrou et lit les
    // astreintes proposées, comme POST /api/astreintes/publication ; le remplacement de l'une d'elles attend ; la transaction
    // publie ce qu'elle a lu et valide ; le remplacement lit alors l'astreinte publiée et crée une suite publiée. Sans le verrou,
    // le remplacement passerait avant (la ligne n'est pas encore verrouillée par la publication), et la publication ne publierait
    // que la première partie : la suite resterait proposée, invisible du remplaçant et du partage public. Heure réelle (l'attente
    // se borne par l'horloge), fuseau de Paris (celui de la société du fichier).
    test('remplacement à la file sous le verrou des paramètres : il attend la publication qui le tient, puis crée une suite publiée comme la première partie', async () => {
      await etat({ roulement: ['A', 'B'] });
      const id = await poser({ h: -24 }, { h: 24 * 6 }, 'A', false);
      const parties = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .formatToParts(new Date(Date.now() + 3_600_000)).map((p) => [p.type, p.value]));
      const corps = { jour: `${parties.day}-${parties.month}-${parties.year}`, heure: `${parties.hour}:${parties.minute}`, intervenantId: fiches.B.id };
      const tenue = new pg.Client({ connectionString: cible.toString() });
      await tenue.connect();
      let repondu = false;
      try {
        await tenue.query('BEGIN');
        await tenue.query(`SELECT 1 FROM "Parametres" WHERE "id" = 'singleton' FOR UPDATE`);
        const proposees = (await tenue.query(`SELECT "id" FROM "Astreinte" WHERE NOT "publiee" AND "fin" > (now() AT TIME ZONE 'UTC')`)).rows.map((r) => r.id);
        assert.deepEqual(proposees, [id]);
        const { rows: [{ pid }] } = await tenue.query('SELECT pg_backend_pid() AS pid');
        const reponse = remplacer(id, corps).then((r) => { repondu = true; return r; });
        assert.ok(await attendreArbre(sql, pid, { fini: () => repondu }), 'le remplacement attend le verrou des paramètres');
        await tenue.query(`UPDATE "Astreinte" SET "publiee" = true WHERE "id" = ANY($1::text[])`, [proposees]);
        await tenue.query('COMMIT');
        const res = await reponse;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        assert.deepEqual(res.body.map((a) => [cleDeFiche(a.intervenant.id), a.publiee, a.remplacement]), [['A', true, false], ['B', true, true]]);
        assert.deepEqual((await enBaseR()).map(([, , fiche, publiee, marque]) => [fiche, publiee, marque]), [['A', true, false], ['B', true, true]], 'suite publiée comme la première partie');
      } finally {
        await tenue.query('ROLLBACK').catch(() => {});
        await tenue.end().catch(() => {});
      }
    });
  });
}
