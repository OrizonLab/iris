// Lot (i), sous-lot I-2b-2a : régularisations motivées des commissions, côté serveur (cadrage d'I-2b, version 3, § 3.11, § 4 et
// § 5, #1080, commentaire 8145394636 ; version 4, § 2, choix 1 à 7, commentaire 8149529018 ; consigne de Claude Code du 28-12-2026
// au rédacteur des tests, commit de code e07d3b2a).
//
// Décisions appliquées :
//  - réponse de Nelson du 27-12-2026 à Q-I-4, « Arrêté, puis complément ou correction » : le super administrateur saisit, pour un
//    commercial (actif, inactif ou parti), un montant positif ou négatif, un motif obligatoire et sa date ; elle va au premier
//    mois ouvert et l'arrêté de ce mois la fige (règles 2, 5 et 9 du corps de #1080, Q-I-11) ; refusée sur soi-même (M13) ;
//  - réponse de Nelson du 28-12-2026 à Q-I-21, « Refuser l'arrêté du mois » : l'arrêté est refusé (409) tant qu'une régularisation
//    négative rend négatif le montant dû d'un commercial, avec son nom et l'excédent ; la saisie qui le rend négatif est acceptée
//    avec une alerte (choix par défaut, à confirmer) ;
//  - réserve 1 du lot et R-I2b-1, R-1100-2 b de l'avis de l'expert-comptable : quatre aides, textes exacts (la troisième, sur le
//    mois d'origine : R-1104-2, option B, de l'avis sur #1104) ;
//  - R-1104-1 de l'avis sur #1104 (option (a)) : la date de fin portée s'écrit aussi au journal de la rémunération, gardé dix ans ;
//  - R-1104-3 b de l'avis sur #1104 : le refus de l'arrêté pour un montant dû négatif ajoute une phrase quand un commercial nommé
//    est parti (compte désactivé) ;
//  - R-1102-3 de l'avis de l'expert-comptable sur #1102 (version 4, choix 7) : la date de fin du contrat saisie reste au journal
//    quand elle est portée au premier jour ouvert ;
//  - choix par défaut de la version 4, à confirmer : 409 avant le premier arrêté (choix 1) ; montant au centime, motif de 500
//    caractères au plus, date au plus tard le jour de la société, chantier et mois d'origine facultatifs, mois d'origine arrêté ou
//    réputé arrêté (choix 2) ; montant dû = montant calculé au centime + régularisations non annulées (choix 3) ; annulation une
//    seule fois, motivée, avant l'arrêté, jamais sur soi-même (choix 4) ; lecture par les deux routes du calcul et liste de
//    l'administration (choix 5) ; ni suppression ni vidage, une seule annulation et un seul figement en base (choix 6).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles (GET et POST /api/commissions/regularisations, POST …/:id/annulation,
// POST /api/commissions/arretes, GET /api/commissions, GET /api/commissions/mes-commissions, PATCH /api/users/:id/actif,
// /est-commercial et /role, DELETE /api/users/:id) et du SQL direct sur une base PostgreSQL jetable propre au fichier : chaque refus
// avec son statut, son texte exact et sans aucune écriture (empreinte de toute la base) ; chaque montant calculé à la main, avec en
// commentaire la lecture qu'il écarte ; la base qui refuse modification, seconde annulation, suppression et vidage.
//
// Ordre : les arrêtés se suivent et ne s'annulent jamais ; les tests forment un scénario joué dans l'ordre : avant tout arrêté
// (droits, 409) ; avril 2025 arrêté (premier arrêté, à la commande, mois civil) ; mai 2025 mois ouvert (saisies, lecture, alerte,
// arrêté refusé puis passé) ; juin 2025 mois ouvert (après le figement, suppression d'un compte, R-1102-3, arrêté simultané d'une
// saisie). Mois de 2025 : toujours terminés, quel que soit le jour de l'exécution.
//
// Données : comme commissions-arrete.test.mjs, les pièces datées (signature d'un devis, version et attribution d'un plan) sont
// posées en SQL direct, en mode réplica (SET LOCAL session_replication_role), à des jours passés que l'API n'écrit pas.
//
// Fichier propre au lot, avec sa base jetable copiée du modèle migré (aides/base-modele.mjs). Sans TEST_DATABASE_URL, il
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Sous-lot I-2b-2a : régularisations motivées des commissions (droits, refus sur soi-même, validation, mois ouvert, lecture, alerte, arrêté refusé pour un montant dû négatif, figement, annulation, figé en base, journal, suppression d’un compte, date de fin portée gardée au journal)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts : textes du code du lot (commissions/regularisations.ts, regularisationRoutes.ts, arreteRoutes.ts,
// utilisateurs/finContrat.ts) et des gardes existantes (http/gardes.ts, http/auth.ts, utilisateurs/comptes.ts).
const REFUS = {
  superAdmin: 'Accès réservé au super administrateur',
  administration: 'Accès réservé aux administrateurs',
  authentification: 'Authentification requise',
  soi: 'Vous ne pouvez pas régulariser vos propres commissions : un autre super administrateur le fait.',
  annulationSoi: 'Vous ne pouvez pas annuler une régularisation de vos propres commissions : un autre super administrateur le fait.',
  avantArrete: 'Aucun mois n\'est encore arrêté : une régularisation se saisit après le premier arrêté et va au mois ouvert.',
  commercial: 'Ce compte n\'est pas un commercial et n\'a jamais eu de plan commercial ni de relevé.',
  montant: 'Montant invalide : un montant non nul, positif ou négatif, au centime.',
  motif: 'Le motif est obligatoire (500 caractères au plus).',
  jour: 'La date de la régularisation est attendue au format JJ-MM-AAAA, au plus tard aujourd\'hui.',
  chantier: 'Chantier introuvable.',
  // Sans format écrit depuis I-3b (cadrage d'I-3, version 2, § 2 : refus du serveur au format MM-AAAA ; l'écran contrôle sa saisie).
  moisOrigine: 'Le mois d\'origine doit être un mois arrêté ou réputé arrêté.',
  figee: 'Cette régularisation est figée par l\'arrêté de son mois : elle ne s\'annule plus.',
  dejaAnnulee: 'Cette régularisation est déjà annulée.',
  introuvable: 'Régularisation introuvable.',
  // Arrêté refusé pour un montant dû négatif (arreteRoutes.ts, Q-I-21) : chaque commercial, nom et excédent au format français.
  arreteNegatif: (liste) => `L'arrêté est refusé : le montant dû serait négatif pour ${liste}. Annulez la régularisation négative et saisissez-la en plusieurs fois, sur ce mois et les suivants.`,
  // Phrase ajoutée quand un des commerciaux nommés est parti (compte désactivé) : texte de R-1104-3 b de l'avis de l'expert-comptable
  // sur #1104 (REFUS_ARRETE_COMMERCIAL_PARTI, arreteRoutes.ts), écrite ici en toutes lettres.
  commercialParti: 'Commercial parti, sans commission à venir : annulez la régularisation négative ; la société la poursuit hors d\'Iris, dans les limites des retenues et dans le délai de trois ans (C. trav. L. 3245-1).',
  donneesTracees: 'Ce compte est l’auteur de données tracées : le supprimer effacerait une preuve de traçabilité. Désactivez-le plutôt pour lui retirer l’accès.',
};
// Aides (cadrage, version 3, § 3.11 : texte de R-I2b-1 ; seconde phrase de R-1100-2 b, texte de l'avis ; troisième aide, sur le
// mois d'origine facultatif : texte de R-1104-2, option B, de l'avis de l'expert-comptable sur #1104, consigne de Claude Code du
// 28-12-2026). Écarte : l'aide du mois d'origine absente, ou placée avant les deux premières.
const AIDES = [
  'Régularisation négative : à réserver à la correction d\'une erreur ou à l\'application d\'une clause du contrat de travail ; jamais une sanction (C. trav. L. 1331-2). Iris ne vérifie pas les limites des retenues sur salaire, que la paie applique.',
  'Les avoirs partiels émis avant l\'arrêté sur les factures du chantier et de l\'intervention issue de son devis sont déjà déduits de la base. Une régularisation ne sert que pour un autre cas, par exemple un avoir émis après l\'arrêté.',
  'Indiquez le mois d\'origine quand la régularisation corrige un mois arrêté : la paie et la clôture des comptes la rattachent à cette période.',
  // Quatrième aide (I-2b-2b) : texte de l'option (A) de R-1106-1 de l'avis de l'expert-comptable sur #1106 (mise à jour mécanique).
  'Une affaire tardive en perte ne se régularise pas : elle reste dans le recalcul de son mois d\'origine et réduit les compléments suivants de ce mois. Une régularisation qui reprendrait le trop-versé serait déduite une seconde fois par ces compléments.',
];
const alerteNegatif = (nom, mmaaaa, montant) => `Le montant dû de ${nom} pour le mois ${mmaaaa} est négatif à ce jour (${montant}) : l'arrêté de ce mois sera refusé s'il le reste.`;
const detailPortee = (saisie, portee) => `Date de fin du contrat saisie : ${saisie} ; portée au ${portee}, premier jour du mois de commission ouvert.`;
const MESSAGE_BASE = {
  suppression: 'Une régularisation des commissions ne se supprime pas.',
  figee: 'Une régularisation figée par un arrêté ne se modifie pas.',
  modification: 'Une régularisation des commissions ne se modifie pas : seule son annulation motivée est permise.',
  uneFois: 'Une régularisation ne s\'annule qu\'une fois.',
  telleQuelle: 'Une régularisation se fige telle quelle.',
  // Garde proposée par l'audit des droits de #1104 (N1) : figement sur le relevé de son commercial, au dernier arrêté ; saisie ouverte.
  autreReleve: 'Une régularisation se fige sur le relevé de son commercial, à l\'arrêté de son mois.',
  neeFigee: 'Une régularisation se saisit ouverte : son relevé est posé par l\'arrêté de son mois.',
};
const PLAT = (taux) => [{ plafond: null, taux }];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// Espace fine insécable (U+202F) : séparateur des milliers de toLocaleString('fr-FR') (formatMontantFacture). Signe moins U+2212.
const FINE = '\u202f';
const MOINS = '\u2212';

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_i2b2a_regul_${randomBytes(6).toString('hex')}`;
    const maintenancePg = new URL(source);
    maintenancePg.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenancePg.toString() });
    let baseCreee = false;
    let sql = null;

    let request; let app; let prisma; let appPrisma; let jwt; let serveur;
    let secours = { id: '', name: '', email: '' };
    let clientId = ''; let clientNom = '';
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    let rang = 0;
    const suffixe = () => `${Date.now()}${String((rang += 1)).padStart(4, '0')}`;
    const comptes = {};
    const fuseauSociete = 'Europe/Paris';
    const auth = (cle) => comptes[cle].auth;
    const sa = () => auth('SA');

    const creerCompte = async (role, libelle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `i2b2a.${libelle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${s}@iris.test`, name: `TEST ${libelle} ${s}`, role, ...extra } });
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    const nouveauCommercial = (libelle, extra = {}) => creerCompte('COMMERCIAL', libelle, extra);

    // --- Appels ---
    const appeler = (methode, chemin, corps, en = sa()) => {
      const requete = request(app)[methode](`/api${chemin}`);
      if (en) requete.set(en);
      return methode === 'get' || methode === 'delete' ? requete : requete.send(corps ?? {});
    };
    const ok = async (reponse, statut = 200) => {
      const res = await reponse;
      assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${res.status} ${JSON.stringify(res.body)}`);
      return res.body;
    };
    const saisir = (corps, en = sa()) => appeler('post', '/commissions/regularisations', corps, en);
    const annuler = (id, corps, en = sa()) => appeler('post', `/commissions/regularisations/${id}/annulation`, corps, en);
    const lister = (requete = '', en = sa()) => appeler('get', `/commissions/regularisations${requete}`, undefined, en);
    const arreter = (mois, en = sa()) => appeler('post', '/commissions/arretes', { mois }, en);
    const calcul = (mois, en = sa()) => ok(appeler('get', `/commissions?mois=${encodeURIComponent(mois)}`, undefined, en));
    const lireMes = (mois, en) => ok(appeler('get', `/commissions/mes-commissions?mois=${encodeURIComponent(mois)}`, undefined, en));
    const duCommercial = (corps, compte) => corps.commerciaux.find((c) => c.commercial.id === compte.id);
    const pour = async (mois, compte, en = sa()) => {
      const ligne = duCommercial(await calcul(mois, en), compte);
      assert.ok(ligne, `${compte.name} : compte calculé en ${mois}`);
      return ligne;
    };
    const regler = (faitGenerateur, jourCoupure = null) => ok(appeler('put', '/plans-commerciaux/reglages', { faitGenerateur, jourCoupure }));
    // Corps valide d'une saisie : mois d'origine et chantier absents, date passée.
    const corpsValide = (compte, autres = {}) => ({ commercialId: compte.id, montant: '1,00', motif: 'TEST motif valide', jour: '15-05-2025', ...autres });
    const saisie = async (corps, en = sa()) => ok(saisir(corps, en), 201);

    // --- Jours de la société (AAAA-MM-JJ) ---
    const jourIso = (decalage = 0, instant = new Date()) => {
      const parties = new Intl.DateTimeFormat('en-CA', { timeZone: fuseauSociete, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
      const v = (type) => Number(parties.find((p) => p.type === type).value);
      return new Date(Date.UTC(v('year'), v('month') - 1, v('day') + decalage)).toISOString().slice(0, 10);
    };
    const fr = (iso) => iso.split('-').reverse().join('-');
    const horsDuPassageDeMinuit = async () => {
      const parties = new Intl.DateTimeFormat('en-GB', { timeZone: fuseauSociete, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date());
      const v = (type) => Number(parties.find((p) => p.type === type).value);
      const reste = 86_400_000 - ((v('hour') * 60 + v('minute')) * 60 + v('second')) * 1000;
      if (reste < 180_000) await pause(reste + 2_000);
    };

    // --- État de la base ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await sql.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`)).rows.map((t) => t.tablename);
        assert.ok(['RegularisationCommission', 'ArreteCommission', 'ReleveCommission', 'JournalAdministration', 'User'].every((t) => tables.includes(t)) && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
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
    const idsJournal = async () => new Set((await sql.query('SELECT "id" FROM "JournalAdministration"')).rows.map((r) => r.id));
    const nouvellesEntrees = async (avant) => (await sql.query(`SELECT "id", "domaine", "type", "action", "cibleId", "cibleLibelle", "avant", "apres", "detail", "auteurId", "auteurNom", "concerneSuperAdmin" FROM "JournalAdministration" ORDER BY "createdAt", "id"`)).rows
      .filter((e) => !avant.has(e.id)).map(({ id, ...reste }) => reste);
    const ligneBase = async (id) => (await sql.query(`SELECT "commercialId", "commercialNom", "montant"::text AS "montant", "motif", to_char("jour", 'YYYY-MM-DD') AS "jour", "chantierId", "chantierNom", "moisOrigine",
      "auteurId", "auteurNom", "annuleeLe" IS NOT NULL AS "annulee", "annuleeParId", "annuleeParNom", "motifAnnulation", "releveId" FROM "RegularisationCommission" WHERE "id" = $1`, [id])).rows[0];
    const nombreRegularisations = async () => (await sql.query('SELECT count(*)::int AS n FROM "RegularisationCommission"')).rows[0].n;

    // --- Écritures en mode réplica (déclencheurs muets : pièces enregistrées à des jours passés) ---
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
    // Requête SQL tentée dans une transaction toujours annulée : rend l'erreur (code, message, contrainte), ou null si la base l'admet.
    const essai = async (texte, params = []) => {
      await sql.query('BEGIN');
      try {
        await sql.query(texte, params);
        return null;
      } catch (erreur) {
        return { code: erreur.code, message: erreur.message, contrainte: erreur.constraint };
      } finally {
        await sql.query('ROLLBACK');
      }
    };
    const poserPlan = async (nom = `TEST Plan I2b2a ${suffixe()}`) => {
      const id = randomUUID();
      await enReplica([`INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())`, [id, nom, secours.id]]);
      return { id, nom };
    };
    const poserVersion = async (planId, jour, contenu = {}) => {
      const c = { baremeStandard: [], baremeReduit: [], objectifCaMensuel: 0, primeObjectifCa: 0, objectifMargeMensuel: 0, primeObjectifMarge: 0, primeSuiviAdministratif: 0, ...contenu };
      const id = randomUUID();
      await enReplica([
        `INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa", "objectifMargeMensuel", "primeObjectifMarge", "primeSuiviAdministratif", "createdById")
         VALUES ($1, $2, $3::date, $4::jsonb, $5::jsonb, $6::numeric, $7::numeric, $8::numeric, $9::numeric, $10::numeric, $11)`,
        [id, planId, jour, JSON.stringify(c.baremeStandard), JSON.stringify(c.baremeReduit), String(c.objectifCaMensuel), String(c.primeObjectifCa), String(c.objectifMargeMensuel), String(c.primeObjectifMarge), String(c.primeSuiviAdministratif), secours.id],
      ]);
      return id;
    };
    const poserAttribution = async (commercialId, planId, jour) => {
      await enReplica([`INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, $4::date, $5)`, [randomUUID(), commercialId, planId, jour, secours.id]]);
    };
    const planDe = async (compte, versions, { depuis = '2025-01-01' } = {}) => {
      const plan = await poserPlan();
      for (const [jour, contenu] of versions) await poserVersion(plan.id, jour, contenu);
      if (compte) await poserAttribution(compte.id, plan.id, depuis);
      return plan;
    };
    // Affaire signée (fait générateur « commande ») : chantier du commercial, devis signé au total HT donné, converti en ce chantier.
    // `commercialDevis` : commercial nommé sur le devis (null : aucun, pour un compte dont le relevé est la seule donnée tracée).
    const poserAffaire = async ({ commercial, nom = 'Affaire', signeLe, totalHt, commercialDevis = commercial }) => {
      const s = suffixe();
      const chantier = { id: randomUUID(), nom: `TEST I2b2a ${nom} ${s}` };
      const devis = { id: randomUUID(), dossierId: randomUUID(), numero: `TEST-D-I2B2A-${s}` };
      await enReplica(
        [`INSERT INTO "Chantier" ("id", "nom", "client", "clientId", "dateDebut", "statut", "budgetGlobalVendu", "baremeReduit", "commercialId", "createdAt", "updatedAt")
          VALUES ($1, $2, $3, $4, '2025-01-02T00:00:00.000Z'::timestamp, 'EN_COURS', $5::numeric, false, $6, '2025-01-15T09:00:00.000Z'::timestamp, now())`,
        [chantier.id, chantier.nom, clientNom, clientId, String(totalHt), commercial.id]],
        [`INSERT INTO "Devis" ("id", "dossierId", "numero", "version", "clientId", "objet", "statut", "totalHt", "totalTva", "totalTtc", "commercialId", "updatedAt")
          VALUES ($1, $2, $3, 1, $4, $5, 'ACCEPTE', $6::numeric, round($6::numeric * 0.2, 2), round($6::numeric * 1.2, 2), $7, now())`,
        [devis.id, devis.dossierId, devis.numero, clientId, `TEST Devis I2b2a ${s}`, String(totalHt), commercialDevis?.id ?? null]],
        [`INSERT INTO "DevisSignature" ("id", "devisId", "enregistreParId", "signataire", "empreinte", "signeLe", "fuseauHoraire") VALUES ($1, $2, $3, 'TEST Signataire I2b2a', $4, $5::timestamp, 'Europe/Paris')`,
          [randomUUID(), devis.id, secours.id, `empreinte-i2b2a-${s}`, signeLe]],
        [`INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang") VALUES ($1, $2, $3, 'CHANTIER', $4, 1)`,
          [randomUUID(), devis.id, devis.dossierId, chantier.id]],
      );
      return chantier;
    };
    const renommer = (table, id, nom) => enReplica([`UPDATE "${table}" SET "${table === 'Chantier' ? 'nom' : 'name'}" = $2 WHERE "id" = $1`, [id, nom]]);

    // Scénario partagé entre les tests (ordre du fichier).
    const s = {};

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
      serveur = await import('../dist/index.js');
      app = serveur.app;
      appPrisma = serveur.prisma;
      delete process.env.AZURE_TENANT_ID;
      delete process.env.AZURE_CLIENT_ID;
      const { PrismaClient } = await import('@prisma/client');
      prisma = new PrismaClient({ datasources: { db: { url: cible.toString() } } });
      jwt = (await import('jsonwebtoken')).default;
      sql = new pg.Client({ connectionString: cible.toString(), application_name: 'iris-test-commissions-regularisations' });
      await sql.connect();
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, email: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      comptes.SA = { ...secours, auth: entete(jwt.sign({ id: secours.id }, process.env.JWT_SECRET)) };
      comptes.SA2 = await creerCompte('SUPERADMIN', 'SA2');
      comptes['SA-COM'] = await creerCompte('SUPERADMIN', 'SA-COM', { estCommercial: true });
      comptes.AD = await creerCompte('ADMIN', 'AD');
      comptes['AD-COM'] = await creerCompte('ADMIN', 'AD-COM', { estCommercial: true });
      for (const [cle, role] of [['DIR', 'DIRECTEUR'], ['COM', 'COMMERCIAL'], ['CT', 'CONDUCTEUR_TRAVAUX']]) comptes[cle] = await creerCompte(role, cle);
      clientId = randomUUID(); clientNom = `TEST Client régularisations ${suffixe()}`;
      await enReplica([`INSERT INTO "Client" ("id", "raisonSociale", "updatedAt") VALUES ($1, $2, now())`, [clientId, clientNom]]);
      // Réglages de la société et paramètres lus une première fois (getCompanySettings et getParametres créent leur ligne) :
      // l'empreinte des refus ne compte ensuite que les écritures du lot.
      await calcul('2025-04');
      await ok(appeler('get', '/parametres'));
      await empreinte();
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
              await pause(500 * essaiDrop);
            }
          }
        }
      } finally {
        await administrationPg.end().catch(() => {});
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Avant tout arrêté : droits et 409 (cadrage v3 § 3.11 et § 5 ; v4 choix 1)
    // ------------------------------------------------------------------------------------------------------------------

    // § 5 (v3) : « Arrêté, régularisations et leurs annulations : super administrateur (remuneration.modifier) » ; « Lecture des
    // relevés : super administrateur, administrateur, directeur » ; v4 choix 5 : « GET /api/commissions/regularisations : liste pour
    // l'administration » ; préalable de la v3 : « routes en session seulement, sans clé ni /api/v1 ». Corps valides : le refus vient
    // de la garde. Écarte : la saisie ou l'annulation ouvertes à l'administration (requireAdmin), à l'administrateur « aussi
    // commercial » ou au commercial ; la liste ouverte au commercial ; une écriture malgré le refus ; une route /api/v1.
    test('droits : la saisie et l’annulation sont réservées au super administrateur (403 pour l’administrateur, l’administrateur « aussi commercial », le directeur, le commercial et le conducteur, 401 sans session), sans écriture ; la liste (vide, avec les quatre aides) est lue par le super administrateur, l’administrateur et le directeur, refusée au commercial et au conducteur ; aucune route /api/v1', async () => {
      const corps = corpsValide(comptes.COM);
      for (const qui of ['AD', 'AD-COM', 'DIR', 'COM', 'CT']) {
        await sansEcriture(() => saisir(corps, auth(qui)), 403, REFUS.superAdmin, `saisie par ${qui}`);
        await sansEcriture(() => annuler(randomUUID(), { motif: 'TEST motif' }, auth(qui)), 403, REFUS.superAdmin, `annulation par ${qui}`);
      }
      await sansEcriture(() => saisir(corps, null), 401, REFUS.authentification, 'saisie sans session');
      await sansEcriture(() => annuler(randomUUID(), { motif: 'TEST motif' }, null), 401, REFUS.authentification, 'annulation sans session');
      for (const qui of ['SA', 'AD', 'AD-COM', 'DIR']) {
        assert.deepEqual(await ok(lister('', auth(qui))), { aides: AIDES, regularisations: [] }, `${qui} : liste vide à l’installation, avec les quatre aides`);
      }
      for (const qui of ['COM', 'CT']) await sansEcriture(() => lister('', auth(qui)), 403, REFUS.administration, `liste par ${qui}`);
      await sansEcriture(() => lister('', null), 401, REFUS.authentification, 'liste sans session');
      for (const [methode, chemin] of [['get', '/v1/commissions/regularisations'], ['post', '/v1/commissions/regularisations']]) {
        const res = await appeler(methode, chemin, corps);
        assert.ok([401, 404].includes(res.status), `${methode} ${chemin} : ${res.status}`);
      }
      assert.equal(await nombreRegularisations(), 0);
    });

    // v4 choix 1 : « Avant le premier arrêté, la saisie est refusée (409) : rien n'est encore figé, et le mois ouvert n'est pas
    // défini. » Fait générateur réglé, corps valide, commercial valide. Écarte : une régularisation rangée au mois civil du jour ou
    // au mois de sa date avant tout arrêté ; un 400 ; une écriture (ligne ou journal). Le refus sur soi-même passe avant (403).
    test('avant le premier arrêté : la saisie d’un corps valide est refusée (409, message exact), sans écriture ; le refus sur soi-même (403) passe avant', async () => {
      await regler('COMMANDE', null);
      s.K1 = await nouveauCommercial('K1');
      await sansEcriture(() => saisir(corpsValide(s.K1)), 409, REFUS.avantArrete, 'avant tout arrêté');
      await sansEcriture(() => saisir(corpsValide(s.K1, { montant: '-5,00' })), 409, REFUS.avantArrete, 'négative, avant tout arrêté');
      await sansEcriture(() => saisir(corpsValide(comptes['SA-COM']), auth('SA-COM')), 403, REFUS.soi, 'soi-même, avant tout arrêté');
      assert.equal(await nombreRegularisations(), 0);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Premier arrêté : avril 2025 (à la commande, mois civil)
    // ------------------------------------------------------------------------------------------------------------------

    // Jeu d'avril 2025 : K1, plan P1 (10 %, objectif de CA 1 000,00 €, prime 30,00 €) : A1, devis de 500,00 € signé le 10-04 →
    // 50,00 €, CA 500 < 1 000, sans prime. KR, sans plan : D1, devis de 800,00 € signé le 15-04, sans commercial nommé sur le devis :
    // listée sans plan, relevé de 0 (après l'arrêté, KR devient conducteur de travaux : le relevé est sa seule trace commerciale).
    // KX, conducteur de travaux qui a eu le plan P1 (attribution du 01-01-2025). KP, commercial parti (désactivé, fin du contrat le
    // 15-04-2025), plan P3 (10 %). Écarte : la régularisation possible tant qu'aucun mois n'est arrêté.
    test('premier arrêté (avril 2025) : jeu posé, arrêté par le super administrateur (201), relevés sans régularisation (total 0, montant dû égal au montant calculé)', async () => {
      s.P1 = await planDe(s.K1, [['2025-01-01', { baremeStandard: PLAT(10), objectifCaMensuel: 1000, primeObjectifCa: 30 }]]);
      s.A1 = await poserAffaire({ commercial: s.K1, nom: 'A1', signeLe: '2025-04-10T08:00:00.000Z', totalHt: 500 });
      s.KR = await nouveauCommercial('KR relevé seul');
      s.D1 = await poserAffaire({ commercial: s.KR, nom: 'D1', signeLe: '2025-04-15T08:00:00.000Z', totalHt: 800, commercialDevis: null });
      s.KX = await creerCompte('CONDUCTEUR_TRAVAUX', 'KX ancien commercial');
      await poserAttribution(s.KX.id, s.P1.id, '2025-01-01');
      s.KP = await nouveauCommercial('KP parti', { actif: false, dateFinContrat: new Date('2025-04-15T00:00:00.000Z') });
      s.P3 = await planDe(s.KP, [['2025-01-01', { baremeStandard: PLAT(10) }]]);
      const cree = await ok(arreter('2025-04'), 201);
      s.arreteAvril = cree.id;
      const avril = await calcul('2025-04');
      assert.equal(avril.statut, 'ARRETE');
      const k1 = duCommercial(avril, s.K1);
      assert.deepEqual([k1.commission, k1.montantCalcule, k1.regularisations, k1.totalRegularisations, k1.montantDu], [50, 50, [], 0, 50]);
      const kr = duCommercial(avril, s.KR);
      assert.deepEqual([kr.lignes.length, kr.sansMontant.map((l) => [l.chantierId, l.motif]), kr.montantDu], [0, [[s.D1.id, 'SANS_PLAN']], 0]);
      assert.deepEqual((await sql.query(`SELECT "totalRegularisations"::text AS t, "montantDu"::text AS d FROM "ReleveCommission" WHERE "arreteId" = $1 AND "commercialId" = $2`, [s.arreteAvril, s.K1.id])).rows[0], { t: '0.00', d: '50.00' });
      // KR quitte les commerciaux (son relevé d'avril reste sa seule trace commerciale).
      await enReplica([`UPDATE "User" SET "role" = 'CONDUCTEUR_TRAVAUX' WHERE "id" = $1`, [s.KR.id]]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Mai 2025, mois ouvert : refus de la saisie
    // ------------------------------------------------------------------------------------------------------------------

    // § 3.11 (v3) et v4 choix 2 : « refusée sur soi-même (M13) » ; § 5 : « un super administrateur « aussi commercial » seul ne peut
    // être régularisé par personne ». Corps valide pour soi : le refus vient de la garde, avant toute validation (un corps invalide
    // pour soi reçoit aussi 403). Écarte : un super administrateur « aussi commercial » qui se régularise ; le refus sur soi limité
    // aux comptes commerciaux (le super administrateur non commercial reçoit aussi 403, et non 400) ; une écriture.
    test('refus sur soi-même (403, message exact, sans écriture) : le super administrateur « aussi commercial » pour lui-même, corps valide ou non ; le super administrateur non commercial pour lui-même', async () => {
      const SACOM = comptes['SA-COM'];
      await sansEcriture(() => saisir(corpsValide(SACOM), auth('SA-COM')), 403, REFUS.soi, 'SA-COM pour lui-même');
      await sansEcriture(() => saisir(corpsValide(SACOM, { montant: '-12,00', moisOrigine: '2025-04' }), auth('SA-COM')), 403, REFUS.soi, 'SA-COM, négative, pour lui-même');
      await sansEcriture(() => saisir({ commercialId: SACOM.id }, auth('SA-COM')), 403, REFUS.soi, 'SA-COM, corps incomplet, pour lui-même');
      await sansEcriture(() => saisir(corpsValide(comptes.SA)), 403, REFUS.soi, 'SA pour lui-même');
    });

    // v4 choix 2 : « montant non nul au centime » ; colonne DECIMAL(12,2) (dix chiffres avant la virgule) ; « motif obligatoire (500
    // caractères au plus) » ; « date saisie JJ-MM-AAAA au plus tard le jour de la société » ; « mois d'origine facultatif, mais alors
    // mois arrêté ou réputé arrêté » ; chantier facultatif, existant. Chaque refus : 400, message exact, aucune écriture. Mois
    // ouvert : mai 2025 (dernier arrêté : avril). Écarte : un montant nul ou arrondi en silence (trois décimales), la notation
    // scientifique, un onzième chiffre ; un motif blanc ou de 501 caractères ; une date future, mal formée, inexistante ou une
    // date-heure ; le mois ouvert ou un mois à venir comme mois d'origine ; une clé de mois mal formée ; un chantier inconnu.
    test('validation de la saisie (400, message exact, sans écriture) : montant nul, non numérique, à trois décimales, en notation scientifique, à onze chiffres ; motif absent, blanc ou de 501 caractères ; date absente, future, mal formée ou inexistante ; mois d’origine ouvert, à venir ou mal formé ; chantier introuvable', async () => {
      await horsDuPassageDeMinuit();
      const K1 = s.K1;
      const refuse = (autres, message, quoi) => sansEcriture(() => saisir(corpsValide(K1, autres)), 400, message, quoi);
      for (const montant of [0, '0', '0,00', '-0', '-0,00', 'abc', '', '  ', null, undefined, true, [5], { m: 5 }, '12,345', '-0,001', 12.345, '1e3', '1E3', 1e21, '-1e2', '10000000000', '-10000000000', '99999999999,99', '12.5.3', '+5', '−5', '5,', ',5', '1 000,00']) {
        await refuse({ montant }, REFUS.montant, `montant ${JSON.stringify(montant)}`);
      }
      for (const motif of [undefined, null, '', '   ', 12, ['TEST'], 'x'.repeat(501), '😀'.repeat(501)]) {
        await refuse({ motif }, REFUS.motif, `motif ${JSON.stringify(motif)?.slice(0, 30)}`);
      }
      const demain = jourIso(1);
      for (const jour of [undefined, null, '', fr(demain), demain, '31-04-2025', '2025-02-30', '15/05/2025', '15-5-2025', '2025-05-15T10:00:00Z', '2025-05-15T00:00:00.000Z', 20250515, ' 15-05-2025 x']) {
        await refuse({ jour }, REFUS.jour, `jour ${JSON.stringify(jour)}`);
      }
      for (const moisOrigine of ['2025-05', '2025-06', '2026-01', '2025-13', '2025-5', '1999-12', 202504, ['2025-04'], '04-2025', true]) {
        await refuse({ moisOrigine }, REFUS.moisOrigine, `mois d’origine ${JSON.stringify(moisOrigine)}`);
      }
      for (const chantierId of [randomUUID(), 'inconnu', 42, { id: s.A1.id }]) {
        await refuse({ chantierId }, REFUS.chantier, `chantier ${JSON.stringify(chantierId)}`);
      }
      assert.equal(await nombreRegularisations(), 0);
    });

    // Défaut constaté (à corriger dans le code, regularisations.ts, lireMontantRegularisation) : le montant « - 5 » (espace après
    // le signe) passe le contrôle, nombreDecimalNonNegatif retirant l'espace de la valeur absolue, puis Prisma.Decimal("- 5") lève
    // une erreur : 500 « Saisie de la régularisation impossible. » au lieu du refus 400 de la règle (v4 choix 2, « montant […] au
    // centime »). Écarte : une saisie mal formée qui fait tomber la route en erreur serveur.
    test('montant mal formé avec une espace après le signe (« - 5 », « -\\t5 ») : refusé comme les autres (400, message exact), sans écriture, et non une erreur serveur', async () => {
      for (const montant of ['- 5', '-\t5', '- 5,00']) {
        await sansEcriture(() => saisir(corpsValide(s.K1, { montant })), 400, REFUS.montant, `montant ${JSON.stringify(montant)}`);
      }
    });

    // § 3.11 (v3) : « pour un commercial (actif, inactif ou parti) » ; v4 choix 2 : « commercial (compte commercial, ou qui a eu une
    // attribution ou un relevé, actif, inactif ou parti) ». Refus : compte absent, inconnu, ou sans aucun lien commercial
    // (administrateur, directeur, conducteur de travaux sans plan ni relevé) : 400, message exact, sans écriture. Acceptés : un
    // conducteur de travaux qui a eu un plan (KX), un conducteur dont le relevé d'avril est la seule trace (KR), un commercial parti
    // (KP, désactivé, avec une attribution passée), l'administrateur « aussi commercial », et KX2, conducteur de travaux dont
    // l'attribution passée est posée après l'arrêté d'avril (aucun relevé : seule l'attribution le rattache ; KX, rattaché aussi par
    // son relevé d'avril, ne prouve pas cette branche). Écarte : la régularisation d'un compte sans lien commercial ; le refus d'un
    // commercial parti ou d'un ancien commercial (une erreur sur son dernier mois ne se corrigerait plus) ; la lecture de « a eu un
    // plan » comme « a créé un plan » (SA2 en crée un : toujours refusé) ; l'une des deux branches (attribution, relevé) oubliée.
    test('commercial de la régularisation : refusé (400) pour un compte absent, inconnu, ou sans plan ni relevé (administrateur, directeur, conducteur, super administrateur qui a créé un plan) ; accepté pour un ancien commercial qui a eu un plan (avec ou sans relevé), un compte dont un relevé est la seule trace, un commercial parti et l’administrateur « aussi commercial »', async () => {
      await enReplica([`INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())`, [randomUUID(), `TEST Plan créé par SA2 ${suffixe()}`, comptes.SA2.id]]);
      for (const [quoi, commercialId] of [['absent', undefined], ['vide', ''], ['nombre', 12], ['inconnu', randomUUID()], ['AD', comptes.AD.id], ['DIR', comptes.DIR.id], ['CT', comptes.CT.id], ['SA2 auteur d’un plan', comptes.SA2.id]]) {
        await sansEcriture(() => saisir({ ...corpsValide(s.K1), commercialId }), 400, REFUS.commercial, `commercial ${quoi}`);
      }
      s.KX2 = await creerCompte('CONDUCTEUR_TRAVAUX', 'KX2 attribution seule');
      await poserAttribution(s.KX2.id, s.P1.id, '2025-02-01');
      assert.equal((await sql.query('SELECT count(*)::int AS n FROM "ReleveCommission" WHERE "commercialId" = $1', [s.KX2.id])).rows[0].n, 0, 'témoin : KX2 sans relevé');
      s.acceptes = {};
      for (const [cle, compte, montant] of [['KX', s.KX, '3,00'], ['KX2', s.KX2, '3,50'], ['KR', s.KR, '2,00'], ['KP', s.KP, '4,00'], ['AD-COM', comptes['AD-COM'], '1,00']]) {
        const rendu = await saisie(corpsValide(compte, { montant, motif: `TEST commercial accepté ${cle}` }));
        assert.deepEqual([rendu.regularisation.commercial, rendu.regularisation.montant, rendu.regularisation.mois, rendu.alerte], [{ id: compte.id, name: compte.name }, Number(montant.replace(',', '.')), '2025-05', null], cle);
        s.acceptes[cle] = rendu.regularisation.id;
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Mai 2025 : saisie, lecture, annulation
    // ------------------------------------------------------------------------------------------------------------------

    // § 3.11 (v3) ; v4 choix 1, 2 et 6. Jeu de mai : K1, B1, devis de 1 234,45 € signé le 12-05 → 123,445 € ; CA 1 234,45 ≥ 1 000 →
    // prime 30,00 € ; total exact 153,445 € → montant calculé 153,45 €. Saisies pour K1 : R1, + 50,00 € datée du 15-05-2025, mois
    // d'origine 04-2025, chantier A1, par SA ; R2, « -20,25 » (virgule) datée « 2025-05-20 » (champ natif), sans chantier ni mois
    // d'origine, motif entouré d'espaces, par SA-COM (super administrateur « aussi commercial », pour un autre) ; R3, 10 (nombre)
    // datée du jour de la société (borne), « à annuler ». Réponse 201 : la régularisation lue (mois 05-2025, non figée, sans
    // annulation), alerte nulle, les quatre aides ; en base : noms copiés, montant au centime, jour, motif sans espaces autour ; journal
    // REMUNERATION, action REGULARISATION, domaine REGLAGES, cible le commercial, détail au format français (signe, montant, mois,
    // date, mois d'origine). Écarte : la régularisation rangée au mois de sa date ou au mois d'origine (avril) ; une alerte pour une
    // régularisation négative qui laisse le montant dû positif ; un montant arrondi ou mal signé ; le jour du serveur en UTC ; un
    // journal sans montant signé ni mois.
    test('saisie nominale (K1, mai 2025 ouvert) : 201 avec la régularisation lue, mois 05-2025, alerte nulle et les quatre aides ; en base, noms copiés et montant au centime ; journal REMUNERATION, action REGULARISATION, détail au format français', async () => {
      await horsDuPassageDeMinuit();
      s.B1 = await poserAffaire({ commercial: s.K1, nom: 'B1', signeLe: '2025-05-12T08:00:00.000Z', totalHt: '1234.45' });
      const avant = await idsJournal();
      const r1 = await saisie({ commercialId: s.K1.id, montant: '50.00', motif: 'TEST oubli de l’affaire A1', jour: '15-05-2025', moisOrigine: '2025-04', chantierId: s.A1.id });
      assert.deepEqual(Object.keys(r1).sort(), ['aides', 'alerte', 'regularisation']);
      assert.deepEqual([r1.aides, r1.alerte], [AIDES, null]);
      const { creeLe: creeR1, ...lueR1 } = r1.regularisation;
      assert.deepEqual(lueR1, {
        id: lueR1.id, commercial: { id: s.K1.id, name: s.K1.name }, montant: 50, motif: 'TEST oubli de l’affaire A1', jour: '2025-05-15', chantier: { id: s.A1.id, nom: s.A1.nom },
        moisOrigine: '2025-04', auteur: comptes.SA.name, annulation: null, figee: false, mois: '2025-05',
      });
      assert.ok(Math.abs(Date.parse(creeR1) - Date.now()) < 120_000, `instant de la saisie : ${creeR1}`);
      s.R1 = lueR1.id;
      const r2 = await saisie({ commercialId: s.K1.id, montant: '-20,25', motif: '  TEST trop-perçu  ', jour: '2025-05-20', moisOrigine: null, chantierId: '' }, auth('SA-COM'));
      assert.deepEqual([r2.regularisation.montant, r2.regularisation.motif, r2.regularisation.jour, r2.regularisation.chantier, r2.regularisation.moisOrigine, r2.regularisation.auteur, r2.alerte], [-20.25, 'TEST trop-perçu', '2025-05-20', null, null, comptes['SA-COM'].name, null]);
      s.R2 = r2.regularisation.id;
      const aujourdhui = jourIso(0);
      const r3 = await saisie({ commercialId: s.K1.id, montant: 10, motif: 'TEST à annuler', jour: fr(aujourdhui) });
      assert.deepEqual([r3.regularisation.montant, r3.regularisation.jour, r3.regularisation.mois], [10, aujourdhui, '2025-05']);
      s.R3 = r3.regularisation.id;
      s.jourR3 = aujourdhui;
      assert.deepEqual(await ligneBase(s.R1), {
        commercialId: s.K1.id, commercialNom: s.K1.name, montant: '50.00', motif: 'TEST oubli de l’affaire A1', jour: '2025-05-15', chantierId: s.A1.id, chantierNom: s.A1.nom, moisOrigine: '2025-04',
        auteurId: comptes.SA.id, auteurNom: comptes.SA.name, annulee: false, annuleeParId: null, annuleeParNom: null, motifAnnulation: null, releveId: null,
      });
      assert.deepEqual(await ligneBase(s.R2), {
        commercialId: s.K1.id, commercialNom: s.K1.name, montant: '-20.25', motif: 'TEST trop-perçu', jour: '2025-05-20', chantierId: null, chantierNom: null, moisOrigine: null,
        auteurId: comptes['SA-COM'].id, auteurNom: comptes['SA-COM'].name, annulee: false, annuleeParId: null, annuleeParNom: null, motifAnnulation: null, releveId: null,
      });
      assert.equal((await ligneBase(s.R3)).montant, '10.00');
      const journal = (await nouvellesEntrees(avant)).filter((e) => e.type === 'REMUNERATION');
      const commun = { domaine: 'REGLAGES', type: 'REMUNERATION', action: 'REGULARISATION', cibleId: s.K1.id, cibleLibelle: s.K1.name, avant: null, apres: null, concerneSuperAdmin: false };
      assert.deepEqual(journal, [
        { ...commun, detail: 'Régularisation de +50,00 € au mois 05-2025, datée du 15-05-2025, mois d\'origine 04-2025', auteurId: comptes.SA.id, auteurNom: comptes.SA.name },
        { ...commun, detail: `Régularisation de ${MOINS}20,25 € au mois 05-2025, datée du 20-05-2025`, auteurId: comptes['SA-COM'].id, auteurNom: comptes['SA-COM'].name },
        { ...commun, detail: `Régularisation de +10,00 € au mois 05-2025, datée du ${fr(aujourdhui)}`, auteurId: comptes.SA.id, auteurNom: comptes.SA.name },
      ]);
    });

    // Bornes acceptées (v4 choix 2) pour KV, commercial sans plan : montant à dix chiffres « 9999999999,99 » (borne de la colonne,
    // annulé ensuite) ; motif de 500 caractères en émojis (500 points de code, 1 000 unités UTF-16 : char_length de la base, et non
    // la longueur JavaScript) ; « 12,5 » (une décimale, virgule) ; 7 (nombre) au mois d'origine 03-2025, réputé arrêté (antérieur au
    // premier arrêté). Écarte : la longueur du motif comptée en unités UTF-16 ; le dixième chiffre refusé ; un mois réputé arrêté
    // refusé comme mois d'origine.
    test('bornes acceptées : montant à dix chiffres avant la virgule, motif de 500 caractères (émojis comptés en caractères), une décimale, mois d’origine réputé arrêté (03-2025)', async () => {
      s.KV = await nouveauCommercial('KV bornes');
      const grand = await saisie(corpsValide(s.KV, { montant: '9999999999,99', motif: 'TEST borne de la colonne' }));
      assert.equal(grand.regularisation.montant, 9999999999.99);
      assert.equal((await ligneBase(grand.regularisation.id)).montant, '9999999999.99');
      s.grandKV = grand.regularisation.id;
      const emojis = '😀'.repeat(500);
      const long = await saisie(corpsValide(s.KV, { montant: '0,01', motif: emojis }));
      assert.equal(long.regularisation.motif, emojis);
      assert.equal((await sql.query('SELECT char_length("motif")::int AS n FROM "RegularisationCommission" WHERE "id" = $1', [long.regularisation.id])).rows[0].n, 500);
      const virgule = await saisie(corpsValide(s.KV, { montant: '12,5', motif: 'TEST une décimale' }));
      assert.equal((await ligneBase(virgule.regularisation.id)).montant, '12.50');
      const repute = await saisie(corpsValide(s.KV, { montant: 7, motif: 'TEST mois réputé arrêté', moisOrigine: '2025-03', jour: '02-05-2025' }));
      assert.equal(repute.regularisation.moisOrigine, '2025-03');
      await ok(annuler(s.grandKV, { motif: 'TEST borne annulée' }));
    });

    // v4 choix 5 : « GET /api/commissions et /mes-commissions rendent les régularisations du mois (ouvert : non figées) » ; choix 3 :
    // « Montant dû : montant calculé du mois (au centime) plus les régularisations non annulées ». K1 en mai, avant l'annulation de
    // R3 : montant calculé 153,45 € (153,445 € arrondi au centime supérieur) ; total des régularisations 50 − 20,25 + 10 = 39,75 € ;
    // montant dû 193,20 €. Lectures écartées : arrondi bancaire ou troncature du montant calculé (153,44 €, montant dû 193,19 €) ;
    // montant calculé sans la prime (123,45 €, montant dû 163,20 €) ; valeur absolue des régularisations (80,25 €, montant dû
    // 233,70 €) ; négatives ignorées (60,00 €, montant dû 213,45 €) ; régularisations absentes du montant dû (153,45 €). Ordre : celui
    // de la saisie. Juin (mois à venir) et avril (arrêté) ne les rendent pas.
    test('lecture du mois ouvert (mai) : K1, montant calculé 153,45 €, régularisations dans l’ordre de saisie, total 39,75 €, montant dû 193,20 €, pour le super administrateur, l’administrateur et le directeur ; absentes de juin (à venir) et d’avril (arrêté)', async () => {
      for (const qui of ['SA', 'AD', 'DIR']) {
        const k1 = await pour('2025-05', s.K1, auth(qui));
        assert.deepEqual([k1.commission, k1.objectifs.primeObjectifCa, k1.montantCalcule, k1.totalRegularisations, k1.montantDu], [123.445, 30, 153.45, 39.75, 193.2], qui);
        assert.deepEqual(k1.regularisations.map((r) => [r.id, r.montant, r.annulation, r.figee]), [[s.R1, 50, null, false], [s.R2, -20.25, null, false], [s.R3, 10, null, false]], qui);
      }
      const juin = await pour('2025-06', s.K1);
      assert.deepEqual([juin.regularisations, juin.totalRegularisations, juin.montantDu, juin.montantCalcule], [[], 0, 0, 0], 'juin, mois à venir : aucune régularisation');
      const avril = await pour('2025-04', s.K1);
      assert.deepEqual([avril.regularisations, avril.totalRegularisations, avril.montantDu], [[], 0, 50], 'avril, arrêté : relevé sans régularisation');
    });

    // v4 choix 4 : « Annulation : tant que le mois est ouvert, une seule fois, motif obligatoire, par un super administrateur,
    // refusée si la régularisation le concerne ; gardée avec son motif sur le relevé ». R3 annulée par SA2 : 200, annulation lue (par,
    // motif, instant) ; en base, l'annulation et son auteur copiés ; journal ANNULATION_REGULARISATION (détail au format français).
    // Seconde annulation : 409 ; motif absent ou blanc : 400 (avant tout autre contrôle) ; régularisation inconnue : 404 ;
    // SA-COM qui annule une régularisation qui le concerne : 403. Montant dû de K1 : 183,20 € (39,75 − 10 = 29,75 €). Lectures
    // écartées : l'annulée comptée (193,20 €) ; l'annulée retirée de la liste (le relevé doit la garder) ; deux annulations ; une
    // annulation sans motif ; un super administrateur « aussi commercial » qui annule la sienne.
    test('annulation (mai ouvert) : par un autre super administrateur, avec motif (200, journal ANNULATION_REGULARISATION) ; une seule fois (409), motif obligatoire (400), inconnue (404), refusée sur soi-même (403), sans écriture ; l’annulée reste listée mais ne compte plus (montant dû de K1 : 183,20 €)', async () => {
      // SA-COM régularisé par SA : deux saisies, + 5,00 € gardée et + 2,00 € à annuler (concerneSuperAdmin).
      const avantSaCom = await idsJournal();
      s.SACOM1 = (await saisie(corpsValide(comptes['SA-COM'], { montant: '5,00', motif: 'TEST prime oubliée' }))).regularisation.id;
      s.SACOM2 = (await saisie(corpsValide(comptes['SA-COM'], { montant: '2,00', motif: 'TEST à annuler' }))).regularisation.id;
      assert.deepEqual((await nouvellesEntrees(avantSaCom)).filter((e) => e.type === 'REMUNERATION').map((e) => [e.action, e.cibleId, e.concerneSuperAdmin, e.detail]), [
        ['REGULARISATION', comptes['SA-COM'].id, true, 'Régularisation de +5,00 € au mois 05-2025, datée du 15-05-2025'],
        ['REGULARISATION', comptes['SA-COM'].id, true, 'Régularisation de +2,00 € au mois 05-2025, datée du 15-05-2025'],
      ]);
      await sansEcriture(() => annuler(s.SACOM2, { motif: 'TEST pour moi' }, auth('SA-COM')), 403, REFUS.annulationSoi, 'SA-COM annule la sienne');
      for (const motif of [undefined, '', '   ', 5, 'x'.repeat(501)]) await sansEcriture(() => annuler(s.R3, { motif }), 400, REFUS.motif, `motif d’annulation ${JSON.stringify(motif)?.slice(0, 20)}`);
      await sansEcriture(() => annuler(s.R3, {}), 400, REFUS.motif, 'corps vide');
      for (const id of [randomUUID(), 'inconnue']) await sansEcriture(() => annuler(id, { motif: 'TEST inconnue' }), 404, REFUS.introuvable, `régularisation ${id}`);

      const avant = await idsJournal();
      const rendu = await ok(annuler(s.R3, { motif: '  TEST saisie en double  ' }, auth('SA2')));
      const { annulation, creeLe: _c, ...reste } = rendu.regularisation;
      assert.deepEqual(reste, { id: s.R3, commercial: { id: s.K1.id, name: s.K1.name }, montant: 10, motif: 'TEST à annuler', jour: s.jourR3, chantier: null, moisOrigine: null, auteur: comptes.SA.name, figee: false, mois: '2025-05' });
      assert.deepEqual({ ...annulation, le: undefined }, { le: undefined, par: comptes.SA2.name, motif: 'TEST saisie en double' });
      assert.ok(Math.abs(Date.parse(annulation.le) - Date.now()) < 120_000, `instant de l’annulation : ${annulation.le}`);
      const base = await ligneBase(s.R3);
      assert.deepEqual([base.annulee, base.annuleeParId, base.annuleeParNom, base.motifAnnulation, base.releveId, base.montant], [true, comptes.SA2.id, comptes.SA2.name, 'TEST saisie en double', null, '10.00']);
      assert.deepEqual((await nouvellesEntrees(avant)).filter((e) => e.type === 'REMUNERATION'), [{
        domaine: 'REGLAGES', type: 'REMUNERATION', action: 'ANNULATION_REGULARISATION', cibleId: s.K1.id, cibleLibelle: s.K1.name, avant: null, apres: null,
        detail: `Annulation de la régularisation de +10,00 € du ${fr(s.jourR3)} (mois 05-2025)`, auteurId: comptes.SA2.id, auteurNom: comptes.SA2.name, concerneSuperAdmin: false,
      }]);
      await sansEcriture(() => annuler(s.R3, { motif: 'TEST seconde' }), 409, REFUS.dejaAnnulee, 'seconde annulation');
      await sansEcriture(() => annuler(s.R3, { motif: 'TEST seconde' }, auth('SA2')), 409, REFUS.dejaAnnulee, 'seconde annulation, même auteur');
      // Annulation d'une régularisation de SA-COM par SA2 : elle concerne un super administrateur.
      const avantSaCom2 = await idsJournal();
      await ok(annuler(s.SACOM2, { motif: 'TEST annulée' }, auth('SA2')));
      assert.deepEqual((await nouvellesEntrees(avantSaCom2)).filter((e) => e.type === 'REMUNERATION').map((e) => [e.action, e.concerneSuperAdmin, e.detail]), [
        ['ANNULATION_REGULARISATION', true, 'Annulation de la régularisation de +2,00 € du 15-05-2025 (mois 05-2025)'],
      ]);

      const k1 = await pour('2025-05', s.K1);
      assert.deepEqual([k1.montantCalcule, k1.totalRegularisations, k1.montantDu], [153.45, 29.75, 183.2]);
      assert.deepEqual(k1.regularisations.map((r) => [r.id, r.annulation?.motif ?? null]), [[s.R1, null], [s.R2, null], [s.R3, 'TEST saisie en double']]);
      const saCom = await pour('2025-05', comptes['SA-COM']);
      assert.deepEqual([saCom.superAdmin, saCom.montantCalcule, saCom.totalRegularisations, saCom.montantDu], [true, 0, 5, 5]);
    });

    // v4 choix 5 : « avec leur motif (le commercial lit les siennes) » ; § 3.11 (v3) : « Le commercial lit le motif de ses
    // régularisations. » K1 lit ses trois régularisations de mai (motifs, annulation et son motif) par /mes-commissions, montant dû
    // 183,20 € ; un autre commercial (COM, sans plan ni régularisation) n'en lit aucune. Écarte : les régularisations réservées à
    // l'administration ; le motif masqué au commercial ; les régularisations d'un autre commercial lues.
    test('lecture par le commercial (/mes-commissions, mai) : K1 lit ses régularisations avec leur motif et l’annulation, montant dû 183,20 € ; un autre commercial n’en lit aucune', async () => {
      const mes = await lireMes('2025-05', s.K1.auth);
      const k1 = mes.commercial;
      assert.equal(k1.commercial.id, s.K1.id);
      assert.deepEqual([k1.montantCalcule, k1.totalRegularisations, k1.montantDu], [153.45, 29.75, 183.2]);
      assert.deepEqual(k1.regularisations.map((r) => [r.id, r.motif, r.montant, r.annulation ? r.annulation.motif : null]), [
        [s.R1, 'TEST oubli de l’affaire A1', 50, null], [s.R2, 'TEST trop-perçu', -20.25, null], [s.R3, 'TEST à annuler', 10, 'TEST saisie en double'],
      ]);
      const com = await lireMes('2025-05', auth('COM'));
      assert.ok(com.commercial === null || com.commercial.regularisations.length === 0, `COM : ${JSON.stringify(com.commercial)}`);
    });

    // v4 choix 5 et calcul.ts (comptes listés : ceux des affaires, des attributions et des régularisations). K2, commercial sans
    // plan ni affaire : témoin absent de mai ; après une régularisation de 15,00 €, listé avec un montant calculé nul, un total de
    // 15,00 € et un montant dû de 15,00 €. Écarte : une régularisation d'un commercial sans affaire ni plan invisible à la lecture (et
    // absente de l'arrêté).
    test('un commercial qui n’a qu’une régularisation (K2, sans plan ni affaire) est listé au mois ouvert : montant calculé 0, total 15,00 €, montant dû 15,00 €', async () => {
      s.K2 = await nouveauCommercial('K2 régularisation seule');
      assert.equal(duCommercial(await calcul('2025-05'), s.K2), undefined, 'témoin : K2 absent sans régularisation');
      await saisie(corpsValide(s.K2, { montant: '15', motif: 'TEST régularisation seule' }));
      const k2 = await pour('2025-05', s.K2);
      assert.deepEqual([k2.lignes, k2.sansMontant, k2.montantCalcule, k2.totalRegularisations, k2.montantDu, k2.regularisations.length], [[], [], 0, 15, 15, 1]);
    });

    // v4 choix 3 : « saisie d'une régularisation négative qui dépasse le montant dû calculé à ce jour : acceptée, avec une alerte dans
    // la réponse ». K3, plan P3b (10 %) : C1, devis de 300,00 € signé le 05-05 → 30,00 €. Régularisation − 45,50 € : montant dû
    // − 15,50 € → 201 et alerte (nom, mois 05-2025, montant signé au format français). K4, sans plan ni affaire : − 1 234,56 € →
    // alerte « (−1 234,56 €) » (espace fine des milliers). K3 encore : − 0,01 € de plus, alerte à − 15,51 €. Sans alerte : une
    // positive, une négative qui laisse le montant dû positif (R2 de K1, plus haut). Écarte : l'alerte qui ignore le montant calculé
    // (− 45,50 €) ; l'alerte qui ignore les régularisations déjà saisies (− 0,01 € seul ne rendrait pas K3 négatif après la
    // première) ; une saisie refusée (400 ou 409) au lieu de l'alerte ; une alerte sans signe ou en format anglais.
    test('alerte : une régularisation négative qui rend négatif le montant dû du mois ouvert est acceptée (201) avec une alerte exacte (nom, mois, montant dû signé au format français) ; sans alerte sinon', async () => {
      s.K3 = await nouveauCommercial('K3');
      await planDe(s.K3, [['2025-01-01', { baremeStandard: PLAT(10) }]]);
      s.C1 = await poserAffaire({ commercial: s.K3, nom: 'C1', signeLe: '2025-05-05T08:00:00.000Z', totalHt: 300 });
      assert.deepEqual([(await pour('2025-05', s.K3)).montantCalcule, (await pour('2025-05', s.K3)).montantDu], [30, 30], 'témoin : K3, 30,00 € en mai');
      const r = await saisie(corpsValide(s.K3, { montant: '-45,50', motif: 'TEST trop-perçu à reprendre' }));
      assert.equal(r.alerte, alerteNegatif(s.K3.name, '05-2025', `${MOINS}15,50 €`));
      assert.deepEqual([r.regularisation.montant, r.aides], [-45.5, AIDES]);
      s.K3neg = r.regularisation.id;
      const r2 = await saisie(corpsValide(s.K3, { montant: '-0,01', motif: 'TEST centime' }));
      assert.equal(r2.alerte, alerteNegatif(s.K3.name, '05-2025', `${MOINS}15,51 €`));
      s.K3centime = r2.regularisation.id;
      s.K4 = await nouveauCommercial('K4');
      const r4 = await saisie(corpsValide(s.K4, { montant: '-1234,56', motif: 'TEST avoir émis après l’arrêté' }));
      assert.equal(r4.alerte, alerteNegatif(s.K4.name, '05-2025', `${MOINS}1${FINE}234,56 €`));
      s.K4neg = r4.regularisation.id;
      const positive = await saisie(corpsValide(s.K3, { montant: '0,50', motif: 'TEST positive' }));
      assert.equal(positive.alerte, null);
      s.K3positive = positive.regularisation.id;
      const k3 = await pour('2025-05', s.K3);
      assert.deepEqual([k3.montantCalcule, k3.totalRegularisations, k3.montantDu], [30, -45.01, -15.01]);
      const k4 = await pour('2025-05', s.K4);
      assert.deepEqual([k4.montantCalcule, k4.totalRegularisations, k4.montantDu], [0, -1234.56, -1234.56]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Arrêté de mai : refusé pour un montant dû négatif (Q-I-21), puis passé ; figement
    // ------------------------------------------------------------------------------------------------------------------

    // § 2.3 (v3), réponse de Nelson du 28-12-2026 à Q-I-21, « Refuser l'arrêté du mois » ; v4 choix 3 : « Arrêté refusé (409) si
    // celui d'un commercial serait négatif, avec son nom et l'excédent ». K3 : − 15,01 € ; K4 : − 1 234,56 €. Message : chaque
    // commercial (ordre des noms), son excédent au format français (espace fine des milliers, virgule, « € »). Aucune écriture (ni
    // arrêté, ni relevé, ni journal, ni figement). Écarte : un arrêté qui fige un montant dû négatif ou le ramène à zéro ; un refus
    // qui ne nomme que le premier ; l'excédent en valeur signée ou au format anglais.
    test('arrêté de mai refusé (409) tant qu’un montant dû serait négatif : message avec chaque commercial et son excédent au format français (15,01 € ; 1 234,56 €), sans écriture', async () => {
      const liste = `${s.K3.name} (excédent de 15,01 €), ${s.K4.name} (excédent de 1${FINE}234,56 €)`;
      await sansEcriture(() => arreter('2025-05'), 409, REFUS.arreteNegatif(liste), 'arrêté de mai');
      assert.equal((await sql.query(`SELECT count(*)::int AS n FROM "ArreteCommission" WHERE "mois" = '2025-05'`)).rows[0].n, 0);
    });

    // v4 choix 3 et 4 : les régularisations fautives annulées (K3 : − 45,50 € ; K4 : − 1 234,56 €, annulée par SA-COM, super
    // administrateur « aussi commercial », pour un autre), puis la première part du trop-perçu de K3 : − 30,49 €. Montant dû de K3 :
    // 30,00 (calculé) − 0,01 + 0,50 − 30,49 = 0,00 € exactement, sans alerte (borne : « négatif », et non « négatif ou nul »). L'arrêté
    // passe alors (201), avec une seule entrée au journal. Écarte : l'alerte et le refus à zéro ; un refus maintenu après
    // l'annulation (annulée comptée : − 45,50 € de plus).
    test('après l’annulation des régularisations fautives et une saisie qui ramène K3 à un montant dû nul (sans alerte), l’arrêté de mai passe (201)', async () => {
      await ok(annuler(s.K3neg, { motif: 'TEST à répartir sur plusieurs mois' }));
      await ok(annuler(s.K4neg, { motif: 'TEST à répartir sur plusieurs mois' }, auth('SA-COM')));
      const juste = await saisie(corpsValide(s.K3, { montant: '-30,49', motif: 'TEST première part du trop-perçu' }));
      assert.equal(juste.alerte, null, 'montant dû nul : pas d’alerte');
      s.K3part = juste.regularisation.id;
      const k3 = await pour('2025-05', s.K3);
      assert.deepEqual([k3.montantCalcule, k3.totalRegularisations, k3.montantDu], [30, -30, 0]);
      const k4 = await pour('2025-05', s.K4);
      assert.deepEqual([k4.totalRegularisations, k4.montantDu, k4.regularisations.length], [0, 0, 1]);
      s.indicatifMai = await calcul('2025-05');
      const avant = await idsJournal();
      const cree = await ok(arreter('2025-05'), 201);
      s.arreteMai = cree.id;
      const entrees = (await nouvellesEntrees(avant)).filter((e) => e.type === 'REMUNERATION');
      assert.deepEqual(entrees.map((e) => e.action), ['ARRETE'], 'une seule entrée : l’arrêté (le figement des régularisations n’en écrit pas)');
    });

    // v4 choix 1 : « l'arrêté de ce mois la fige sur le relevé de son commercial, annulée ou non » ; v3 § 2.5 : « par commercial :
    // […] compléments et régularisations figés avec ce mois, montant dû » ; § 3.11 : annulation « gardée avec son motif sur le
    // relevé ». Relevé de mai : K1, montant calculé 153,45 €, total 29,75 €, montant dû 183,20 € (même lectures écartées que plus
    // haut ; annulée comptée : 193,20 €) ; K3, montant calculé 30,00 €, total − 30,00 €, montant dû 0 ; K4, total 0, montant dû 0,
    // l'annulée figée ; K2, 15,00 € ; KV, 0,01 + 12,50 + 7 = 19,51 € (la borne de 9 999 999 999,99 € annulée ne compte pas). Le
    // relevé est la lecture indicative juste avant, régularisations figées. En base : releveId posé sur chaque régularisation de mai
    // (annulées comprises), relevé du bon commercial ; totalRegularisations et montantDu au centime. Écarte : les annulées laissées
    // hors du relevé (elles passeraient au mois suivant) ; une régularisation figée sur le relevé d'un autre ; le montant dû figé
    // sans les régularisations (153,45 €) ; le total figé avec les annulées.
    test('figement à l’arrêté de mai : chaque régularisation de mai (annulées comprises) figée sur le relevé de son commercial ; relevés K1 (153,45 € + 29,75 € = 183,20 €), K3 (0), K4 (0, annulée figée), K2 (15,00 €), KV (19,51 €) ; lecture figée égale à la lecture indicative juste avant', async () => {
      const mai = await calcul('2025-05');
      assert.deepEqual([mai.statut, mai.indicatif], ['ARRETE', false]);
      for (const indicatif of s.indicatifMai.commerciaux) {
        const fige = duCommercial(mai, indicatif.commercial);
        assert.ok(fige, `${indicatif.commercial.name} : relevé figé`);
        assert.deepEqual(fige.regularisations, indicatif.regularisations.map((r) => ({ ...r, figee: true })), `${indicatif.commercial.name} : régularisations figées telles quelles`);
        assert.deepEqual([fige.montantCalcule, fige.totalRegularisations, fige.montantDu], [indicatif.montantCalcule, indicatif.totalRegularisations, indicatif.montantDu], `${indicatif.commercial.name} : montants figés`);
      }
      const attendus = [
        [s.K1, 153.45, 29.75, 183.2, [s.R1, s.R2, s.R3]],
        [s.K3, 30, -30, 0, [s.K3neg, s.K3centime, s.K3positive, s.K3part]],
        [s.K4, 0, 0, 0, [s.K4neg]],
        [s.K2, 0, 15, 15, null],
        [s.KV, 0, 19.51, 19.51, null],
        [comptes['SA-COM'], 0, 5, 5, [s.SACOM1, s.SACOM2]],
      ];
      for (const [compte, calcule, total, du, ids] of attendus) {
        const c = duCommercial(mai, compte);
        assert.deepEqual([c.montantCalcule, c.totalRegularisations, c.montantDu], [calcule, total, du], compte.name);
        assert.ok(c.regularisations.every((r) => r.figee), `${compte.name} : toutes figées`);
        if (ids) assert.deepEqual(c.regularisations.map((r) => r.id), ids, `${compte.name} : ordre de saisie`);
        const { rows: [releve] } = await sql.query(`SELECT "id", "totalRegularisations"::text AS t, "montantDu"::text AS d FROM "ReleveCommission" WHERE "arreteId" = $1 AND "commercialId" = $2`, [s.arreteMai, compte.id]);
        assert.deepEqual([releve.t, releve.d], [total.toFixed(2), du.toFixed(2)], `${compte.name} : relevé en base`);
        const { rows } = await sql.query(`SELECT "id", "releveId" FROM "RegularisationCommission" WHERE "commercialId" = $1`, [compte.id]);
        assert.ok(rows.length > 0 && rows.every((r) => r.releveId === releve.id), `${compte.name} : figées sur son relevé`);
      }
      const r3 = duCommercial(mai, s.K1).regularisations.find((r) => r.id === s.R3);
      assert.deepEqual([r3.annulation.par, r3.annulation.motif, r3.motif], [comptes.SA2.name, 'TEST saisie en double', 'TEST à annuler'], 'annulation gardée avec son motif');
      assert.equal((await sql.query('SELECT count(*)::int AS n FROM "RegularisationCommission" WHERE "releveId" IS NULL')).rows[0].n, 0, 'aucune régularisation de mai laissée ouverte');
      // Les comptes acceptés plus haut (KX, KR, KP, AD-COM) ont aussi leur relevé, avec leur régularisation.
      for (const [cle, id] of Object.entries(s.acceptes)) {
        const { rows: [r] } = await sql.query(`SELECT rc."commercialId" = rg."commercialId" AS "sienne", rc."totalRegularisations"::text AS t FROM "RegularisationCommission" rg JOIN "ReleveCommission" rc ON rc."id" = rg."releveId" WHERE rg."id" = $1`, [id]);
        assert.equal(r?.sienne, true, `${cle} : figée sur son relevé`);
      }
      // Lecture par le commercial, mois arrêté : ses régularisations figées, avec leur motif.
      const mes = (await lireMes('2025-05', s.K1.auth)).commercial;
      assert.deepEqual([mes.montantCalcule, mes.totalRegularisations, mes.montantDu, mes.regularisations.map((r) => [r.motif, r.figee])], [153.45, 29.75, 183.2, [['TEST oubli de l’affaire A1', true], ['TEST trop-perçu', true], ['TEST à annuler', true]]]);
    });

    // Montant dû total de l'arrêté de mai (v3 § 2.5 : « Montant dû = arrondi au centime du total exact du mois (commission et
    // primes), plus les compléments (en centimes) et les régularisations » ; v4 choix 3) : le détail du journal de l'arrêté
    // (« montant dû total », arreteRoutes.ts) et la liste des arrêtés (GET /api/commissions/arretes, montantDu, releve.ts) somment
    // les montants dus des relevés, régularisations non annulées comprises : K1 183,20 + K3 0 + K4 0 + K2 15,00 + KV 19,51 + SA-COM
    // 5,00 + KX 3,00 + KX2 3,50 + KR 2,00 + KP 4,00 + AD-COM 1,00 = 236,21 €, onze relevés. Lectures écartées : la somme des montants
    // calculés, sans les régularisations (153,45 + 30,00 = 183,45 € : total du journal tel que #1102 l'écrivait, c.exact.montantDu) ;
    // un total de la liste lu hors des relevés figés (montant dû moins régularisations, ou régularisations comptées deux fois).
    test('montant dû total de l’arrêté de mai, régularisations comprises : journal de l’arrêté et liste des arrêtés (236,21 € pour onze relevés, et non 183,45 €)', async () => {
      const { rows: [somme] } = await sql.query(`SELECT count(*)::int AS n, sum("montantDu")::text AS du, sum("montantDu" - "totalRegularisations")::text AS calcule FROM "ReleveCommission" WHERE "arreteId" = $1`, [s.arreteMai]);
      assert.deepEqual(somme, { n: 11, du: '236.21', calcule: '183.45' }, 'relevés de mai en base');
      const { rows: entrees } = await sql.query(`SELECT "detail" FROM "JournalAdministration" WHERE "type" = 'REMUNERATION' AND "action" = 'ARRETE' AND "cibleId" = $1`, [s.arreteMai]);
      assert.deepEqual(entrees.map((e) => e.detail), ['Mois du 01-05-2025 au 31-05-2025 : 11 relevé(s), montant dû total 236,21 €'], 'journal de l’arrêté de mai');
      for (const qui of ['SA', 'AD', 'DIR']) {
        const mai = (await ok(appeler('get', '/commissions/arretes', undefined, auth(qui)))).find((a) => a.id === s.arreteMai);
        assert.deepEqual([mai?.mois, mai?.commerciaux, mai?.montantDu], ['2025-05', 11, 236.21], `${qui} : liste des arrêtés`);
      }
    });

    // Copie figée (v3 § 2.5 : noms copiés ; v4 choix 6) : le commercial, le chantier et l'auteur de l'annulation renommés après coup
    // ne changent ni la liste ni le relevé. La liste de l'administration rend le mois de chaque régularisation : celui de son arrêté
    // pour une figée (05-2025), le mois ouvert sinon (06-2025, après une nouvelle saisie) ; filtre par commercial ; ordre du plus
    // récent au plus ancien ; les quatre aides. Écarte : un nom lu en direct ; une figée rendue au mois ouvert ; un filtre ignoré.
    test('liste de l’administration après l’arrêté de mai : mois de l’arrêté pour une figée (05-2025), mois ouvert pour une nouvelle (06-2025), filtre par commercial, du plus récent au plus ancien ; noms copiés (commercial, chantier, auteur de l’annulation renommés après coup)', async () => {
      await renommer('User', s.K1.id, 'TEST K1 renommé');
      await renommer('Chantier', s.A1.id, 'TEST A1 renommé');
      await renommer('User', comptes.SA2.id, 'TEST SA2 renommé');
      const nouvelle = await saisie(corpsValide(s.K1, { montant: '1,23', motif: 'TEST juin', moisOrigine: '2025-05' }));
      assert.equal(nouvelle.regularisation.mois, '2025-06');
      assert.equal(nouvelle.regularisation.commercial.name, 'TEST K1 renommé', 'une nouvelle saisie copie le nom du jour');
      s.R4 = nouvelle.regularisation.id;
      for (const qui of ['AD', 'DIR']) {
        const liste = await ok(lister(`?commercialId=${s.K1.id}`, auth(qui)));
        assert.deepEqual(liste.aides, AIDES);
        assert.deepEqual(liste.regularisations.map((r) => [r.id, r.mois, r.figee]), [[s.R4, '2025-06', false], [s.R3, '2025-05', true], [s.R2, '2025-05', true], [s.R1, '2025-05', true]], qui);
        const r1 = liste.regularisations.find((r) => r.id === s.R1);
        assert.deepEqual([r1.commercial.name, r1.chantier.nom], [s.K1.name, s.A1.nom], 'noms copiés à la saisie');
        assert.equal(liste.regularisations.find((r) => r.id === s.R3).annulation.par, comptes.SA2.name, 'auteur de l’annulation copié');
      }
      const tout = await ok(lister());
      assert.ok(tout.regularisations.length > 4 && tout.regularisations.some((r) => r.commercial.id === s.K3.id), 'sans filtre : toutes');
      const creations = tout.regularisations.map((r) => r.creeLe);
      assert.deepEqual(creations, [...creations].sort().reverse(), 'du plus récent au plus ancien');
      const k1Mai = await pour('2025-05', s.K1);
      assert.deepEqual([k1Mai.regularisations[0].commercial.name, k1Mai.regularisations[0].chantier.nom], [s.K1.name, s.A1.nom], 'relevé : noms copiés');
      const k1Juin = await pour('2025-06', s.K1);
      assert.deepEqual([k1Juin.regularisations.map((r) => r.id), k1Juin.totalRegularisations, k1Juin.montantDu], [[s.R4], 1.23, 1.23], 'juin, mois ouvert : la seule nouvelle');
    });

    // v4 choix 4 : « Après l'arrêté : refusée (base et API) ». Toute régularisation figée (non annulée, annulée) : 409, message
    // exact, sans écriture ; le refus sur soi-même passe avant (SA-COM, la sienne figée : 403). Écarte : une régularisation figée
    // annulée après coup (le relevé arrêté changerait).
    test('annulation après l’arrêté : refusée (409, message exact) pour une régularisation figée, annulée ou non, sans écriture', async () => {
      for (const id of [s.R1, s.R2, s.K3part]) await sansEcriture(() => annuler(id, { motif: 'TEST trop tard' }), 409, REFUS.figee, `figée ${id}`);
      await sansEcriture(() => annuler(s.R3, { motif: 'TEST trop tard' }), 409, REFUS.figee, 'figée et déjà annulée');
      await sansEcriture(() => annuler(s.SACOM1, { motif: 'TEST trop tard' }, auth('SA-COM')), 403, REFUS.annulationSoi, 'SA-COM, la sienne figée');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Figé en base, suppression d'un compte (v4 choix 6 ; T2 de api.test.mjs)
    // ------------------------------------------------------------------------------------------------------------------

    // v4 choix 6 : « table RegularisationCommission, ni suppression ni vidage, modification refusée sauf l'annulation et le figement,
    // une fois chacun ». Chaque essai dans une transaction annulée. Figée (R1) : toute modification refusée, annulation comprise.
    // Ouverte (R4) : modification d'une colonne (montant, motif, jour, commercial, auteur, chantier, mois d'origine, instant) refusée ;
    // annulation admise une fois (témoin), seconde annulation refusée ; figement qui change aussi l'annulation refusé ; figement seul
    // admis (témoin). Suppression et vidage refusés. Contraintes : montant nul, motif blanc ou de 501 caractères, chantier sans nom,
    // mois d'origine mal formé, annulation sans motif. Clés RESTRICT : le commercial, l'auteur et l'auteur d'une annulation d'une
    // régularisation ne se suppriment pas en SQL direct. Écarte : une régularisation réécrite ou supprimée en SQL direct ; un vidage
    // admis (TRUNCATE ne passe pas par les déclencheurs de ligne) ; deux annulations ; un figement qui l'annulerait au passage.
    test('figé en base : modification d’une colonne, seconde annulation, modification d’une figée, figement qui change l’annulation, suppression et vidage refusés par les déclencheurs ; montant nul et autres contraintes refusés ; annulation puis figement seuls admis (témoins) ; comptes liés non supprimables', async () => {
      const refuse = async (texte, params, message, quoi) => {
        const erreur = await essai(texte, params);
        assert.ok(erreur?.message.includes(message), `${quoi} : ${JSON.stringify(erreur)}`);
      };
      for (const [colonne, valeur] of [['"montant"', '1.24'], ['"motif"', `'TEST réécrit'`], ['"jour"', `'2025-05-01'`], ['"commercialId"', `'${s.K2.id}'`], ['"commercialNom"', `'TEST'`], ['"auteurId"', `'${comptes.SA2.id}'`], ['"auteurNom"', `'TEST'`], ['"moisOrigine"', `'2025-04'`], ['"creeLe"', 'now() - interval \'1 day\''], ['"chantierId", "chantierNom"', `('${s.A1.id}', 'TEST')`]]) {
        const affectation = colonne.includes(',') ? `(${colonne}) = ${valeur}` : `${colonne} = ${valeur}`;
        await refuse(`UPDATE "RegularisationCommission" SET ${affectation} WHERE "id" = $1`, [s.R4], MESSAGE_BASE.modification, `ouverte, ${colonne}`);
        await refuse(`UPDATE "RegularisationCommission" SET ${affectation} WHERE "id" = $1`, [s.R1], MESSAGE_BASE.figee, `figée, ${colonne}`);
      }
      const annulation = `"annuleeLe" = now(), "annuleeParId" = $2, "annuleeParNom" = 'TEST', "motifAnnulation" = 'TEST motif'`;
      await refuse(`UPDATE "RegularisationCommission" SET ${annulation} WHERE "id" = $1`, [s.R1, comptes.SA2.id], MESSAGE_BASE.figee, 'annulation d’une figée');
      await refuse(`UPDATE "RegularisationCommission" SET "releveId" = NULL WHERE "id" = $1`, [s.R1], MESSAGE_BASE.figee, 'défigement');
      assert.equal(await essai(`UPDATE "RegularisationCommission" SET ${annulation} WHERE "id" = $1`, [s.R4, comptes.SA2.id]), null, 'témoin : une annulation admise');
      await refuse(`UPDATE "RegularisationCommission" SET "motifAnnulation" = 'TEST autre' WHERE "id" = $1`, [s.R3], MESSAGE_BASE.figee, 'figée annulée, motif réécrit');
      // Seconde annulation d'une ouverte : annulée par l'API, puis réécrite.
      const ouverte = (await saisie(corpsValide(s.K2, { montant: '0,02', motif: 'TEST annulée en base' }))).regularisation.id;
      await ok(annuler(ouverte, { motif: 'TEST première' }));
      await refuse(`UPDATE "RegularisationCommission" SET "motifAnnulation" = 'TEST seconde', "annuleeLe" = now() WHERE "id" = $1`, [ouverte], MESSAGE_BASE.uneFois, 'seconde annulation');
      await refuse(`UPDATE "RegularisationCommission" SET "annuleeLe" = NULL, "annuleeParId" = NULL, "annuleeParNom" = NULL, "motifAnnulation" = NULL WHERE "id" = $1`, [ouverte], MESSAGE_BASE.uneFois, 'annulation retirée');
      await refuse(`UPDATE "RegularisationCommission" SET "motif" = "motif" WHERE "id" = $1`, [s.R4], MESSAGE_BASE.uneFois, 'mise à jour sans annulation ni figement');
      const { rows: [releveK2] } = await sql.query(`SELECT "id" FROM "ReleveCommission" WHERE "arreteId" = $1 AND "commercialId" = $2`, [s.arreteMai, s.K2.id]);
      await refuse(`UPDATE "RegularisationCommission" SET "releveId" = $2, ${annulation.replace('$2', '$3')} WHERE "id" = $1`, [s.R4, releveK2.id, comptes.SA2.id], MESSAGE_BASE.telleQuelle, 'figement qui annule');
      await refuse(`UPDATE "RegularisationCommission" SET "releveId" = $2, "motifAnnulation" = 'TEST autre' WHERE "id" = $1`, [ouverte, releveK2.id], MESSAGE_BASE.telleQuelle, 'figement qui réécrit l’annulation');
      // Audit des droits de #1104 (N1) : un relevé figé ne gagne jamais la régularisation d'un autre commercial (K1 sur le relevé de
      // K2 : K2 lirait son motif par /mes-commissions) ni celle d'un autre mois (relevé d'avril de K1, arrêté passé) ; une
      // régularisation ne naît pas figée. Écarte : un rattachement après coup qui change un relevé figé sans en changer les totaux.
      await refuse(`UPDATE "RegularisationCommission" SET "releveId" = $2 WHERE "id" = $1`, [s.R4, releveK2.id], MESSAGE_BASE.autreReleve, 'figement sur le relevé d’un autre commercial');
      const { rows: [releveK1Avril] } = await sql.query(`SELECT "id" FROM "ReleveCommission" WHERE "arreteId" = $1 AND "commercialId" = $2`, [s.arreteAvril, s.K1.id]);
      await refuse(`UPDATE "RegularisationCommission" SET "releveId" = $2 WHERE "id" = $1`, [s.R4, releveK1Avril.id], MESSAGE_BASE.autreReleve, 'figement sur un relevé d’un arrêté passé');
      await refuse(`INSERT INTO "RegularisationCommission" ("id", "commercialId", "commercialNom", "montant", "motif", "jour", "auteurId", "auteurNom", "releveId") VALUES ($1, $2, 'TEST', 1, 'TEST née figée', '2025-05-15', $3, 'TEST', $4)`, [randomUUID(), s.K1.id, comptes.SA.id, releveK1Avril.id], MESSAGE_BASE.neeFigee, 'régularisation née figée');
      const { rows: [releveK1] } = await sql.query(`SELECT "id" FROM "ReleveCommission" WHERE "arreteId" = $1 AND "commercialId" = $2`, [s.arreteMai, s.K1.id]);
      assert.equal(await essai(`UPDATE "RegularisationCommission" SET "releveId" = $2 WHERE "id" = $1`, [s.R4, releveK1.id]), null, 'témoin : le figement seul admis, sur le relevé de son commercial au dernier arrêté');
      for (const id of [s.R1, s.R4, ouverte]) await refuse('DELETE FROM "RegularisationCommission" WHERE "id" = $1', [id], MESSAGE_BASE.suppression, `suppression ${id}`);
      await refuse('TRUNCATE "RegularisationCommission"', [], 'Vidage de « RegularisationCommission » interdit', 'vidage');
      await refuse('TRUNCATE "RegularisationCommission" CASCADE', [], 'Vidage de « RegularisationCommission » interdit', 'vidage en cascade');
      // Contraintes (CHECK) à l'insertion, même en mode réplica (les CHECK jouent toujours).
      const inserer = (champs) => {
        const c = { montant: '1.00', motif: 'TEST', chantierId: null, chantierNom: null, moisOrigine: null, annuleeLe: null, annuleeParId: null, annuleeParNom: null, motifAnnulation: null, ...champs };
        return essai(`INSERT INTO "RegularisationCommission" ("id", "commercialId", "commercialNom", "montant", "motif", "jour", "chantierId", "chantierNom", "moisOrigine", "auteurId", "auteurNom", "annuleeLe", "annuleeParId", "annuleeParNom", "motifAnnulation")
          VALUES ($1, $2, 'TEST', $3::numeric, $4, '2025-05-15', $5, $6, $7, $8, 'TEST', $9::timestamp, $10, $11, $12)`, [randomUUID(), s.K2.id, c.montant, c.motif, c.chantierId, c.chantierNom, c.moisOrigine, comptes.SA.id, c.annuleeLe, c.annuleeParId, c.annuleeParNom, c.motifAnnulation]);
      };
      for (const [champs, contrainte] of [
        [{ montant: '0' }, 'RegularisationCommission_montant_check'], [{ montant: '-0.00' }, 'RegularisationCommission_montant_check'],
        [{ motif: '   ' }, 'RegularisationCommission_motif_check'], [{ motif: 'x'.repeat(501) }, 'RegularisationCommission_motif_check'],
        [{ chantierId: s.A1.id }, 'RegularisationCommission_chantier_check'], [{ moisOrigine: '2025-13' }, 'RegularisationCommission_mois_origine_check'],
        [{ annuleeLe: '2025-05-20T00:00:00', annuleeParId: comptes.SA2.id, annuleeParNom: 'TEST', motifAnnulation: ' ' }, 'RegularisationCommission_annulation_check'],
        [{ annuleeLe: '2025-05-20T00:00:00' }, 'RegularisationCommission_annulation_check'],
      ]) {
        const erreur = await inserer(champs);
        assert.deepEqual([erreur?.code, erreur?.contrainte], ['23514', contrainte], `${JSON.stringify(champs).slice(0, 60)} : ${JSON.stringify(erreur)}`);
      }
      assert.equal(await inserer({ montant: '-0.01' }), null, 'témoin : − 0,01 € admis');
      // Clés vers les comptes et le relevé : RESTRICT à la suppression (prouvées par une suppression directe au test suivant).
      for (const [cle, texte] of [
        ['RegularisationCommission_commercialId_fkey', 'FOREIGN KEY ("commercialId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE RESTRICT'],
        ['RegularisationCommission_auteurId_fkey', 'FOREIGN KEY ("auteurId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE RESTRICT'],
        ['RegularisationCommission_annuleeParId_fkey', 'FOREIGN KEY ("annuleeParId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE RESTRICT'],
        ['RegularisationCommission_releveId_fkey', 'FOREIGN KEY ("releveId") REFERENCES "ReleveCommission"(id) ON UPDATE CASCADE ON DELETE RESTRICT'],
      ]) {
        const { rows: [def] } = await sql.query(`SELECT pg_get_constraintdef(c.oid) AS texte FROM pg_constraint c WHERE c.conname = $1 AND c.conrelid = '"RegularisationCommission"'::regclass`, [cle]);
        assert.equal(def?.texte, texte, cle);
      }
    });

    // T2 de api.test.mjs (« une clé nouvelle doit être comptée par le décompte des données tracées (comptes.ts, DELETE
    // /api/users/:id) ») et v4 choix 6 (clés RESTRICT vers les comptes). Comptes dont la seule donnée tracée est une régularisation
    // de juin (mois ouvert) : KS, son commercial ; SA3, son auteur ; SA4, l'auteur de son annulation. La suppression est refusée par
    // le décompte, avec son message (409), et non par la seule clé. Témoin : un commercial sans aucune donnée se supprime (200).
    // Écarte : un compte lié à une régularisation supprimé ; l'une des trois clés oubliée par le décompte.
    test('suppression d’un compte commercial, auteur ou auteur d’une annulation d’une régularisation : refusée par le décompte des données tracées (409, son message), sans écriture ; témoin, un commercial sans donnée se supprime', async () => {
      const KS = await nouveauCommercial('KS régularisé');
      comptes.SA3 = await creerCompte('SUPERADMIN', 'SA3 auteur');
      comptes.SA4 = await creerCompte('SUPERADMIN', 'SA4 annulation');
      await saisie(corpsValide(KS, { montant: '3,00', motif: 'TEST seule trace de KS' }));
      await saisie(corpsValide(s.K2, { montant: '4,00', motif: 'TEST seule trace de SA3' }), auth('SA3'));
      const aAnnuler = (await saisie(corpsValide(s.K2, { montant: '6,00', motif: 'TEST annulée par SA4' }))).regularisation.id;
      await ok(annuler(aAnnuler, { motif: 'TEST seule trace de SA4' }, auth('SA4')));
      await sansEcriture(() => appeler('delete', `/users/${KS.id}`, undefined, auth('AD')), 409, REFUS.donneesTracees, 'commercial d’une régularisation');
      await sansEcriture(() => appeler('delete', `/users/${comptes.SA3.id}`), 409, REFUS.donneesTracees, 'auteur d’une régularisation');
      await sansEcriture(() => appeler('delete', `/users/${comptes.SA4.id}`), 409, REFUS.donneesTracees, 'auteur d’une annulation');
      // En SQL direct (transaction annulée), la clé RESTRICT de la régularisation refuse la suppression de chacun des trois comptes.
      for (const [quoi, compte, contrainte] of [['commercial', KS, 'RegularisationCommission_commercialId_fkey'], ['auteur', comptes.SA3, 'RegularisationCommission_auteurId_fkey'], ['auteur d’une annulation', comptes.SA4, 'RegularisationCommission_annuleeParId_fkey']]) {
        const refus = await essai('DELETE FROM "User" WHERE "id" = $1', [compte.id]);
        assert.deepEqual([refus?.code, refus?.contrainte], ['23503', contrainte], `${quoi} : ${JSON.stringify(refus)}`);
      }
      const temoin = await nouveauCommercial('KT sans donnée');
      const res = await appeler('delete', `/users/${temoin.id}`, undefined, auth('AD'));
      assert.ok([200, 204].includes(res.status), `témoin supprimé : ${res.status} ${JSON.stringify(res.body)}`);
      assert.equal(await prisma.user.count({ where: { id: temoin.id } }), 0);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // R-1102-3 : date de fin du contrat saisie gardée au journal quand elle est portée (v4 choix 7)
    // ------------------------------------------------------------------------------------------------------------------

    // v4 choix 7 et § 2.9 (v3) : « quand la date de fin du contrat est portée au premier jour ouvert, le journal garde aussi la date
    // saisie ». Dernier jour arrêté : 31-05-2025 ; premier jour ouvert : 01-06-2025. Désactivation (DESACTIVATION) avec le 10-05-2025
    // et avec le 31-05-2025 (borne : au plus tard le dernier jour arrêté) → portée, detail exact (detailFinContratPortee) ; sortie des
    // commerciaux d'un administrateur « aussi commercial » (AUSSI_COMMERCIAL) et changement de type (TYPE_COMPTE) → même detail ;
    // date du 01-06-2025 (premier jour ouvert) → gardée, sans detail. Écarte : la date saisie perdue au journal (seule la date portée
    // dans « après ») ; un detail écrit quand rien n'est porté ; la borne du dernier jour arrêté lue « strictement avant ».
    // R-1104-1 de l'avis de l'expert-comptable sur #1104, option (a) (consigne de Claude Code du 28-12-2026) : quand la date est
    // portée, une seconde entrée, au journal de la rémunération (gardé dix ans) : domaine REGLAGES, type REMUNERATION, action
    // FIN_CONTRAT_PORTEE, cible le compte et son nom, même texte que le detail, sans avant ni après, auteur celui de la requête,
    // concerneSuperAdmin pour un super administrateur (SAF, super administrateur « aussi commercial » sorti des commerciaux par un
    // autre super administrateur), faux sinon ; par chacune des trois routes ; aucune quand la date n'est pas portée (KF3). Écarte :
    // la seule entrée des comptes (purgée à 90 jours au plus, test suivant) ; une entrée écrite sans portée ; une entrée sous un autre
    // type (COMPTE, purgé) ou sans la date saisie ; une entrée d'un super administrateur visible de l'administration.
    test('R-1102-3 et R-1104-1 : désactivation, sortie des commerciaux ou changement de type avec une date de fin au plus tard le dernier jour arrêté (31-05-2025) : date portée au 01-06-2025, journal des comptes qui garde la date saisie (detail exact) et entrée FIN_CONTRAT_PORTEE au journal de la rémunération ; une date non portée n’écrit ni detail ni entrée de la rémunération', async () => {
      const cas = [
        ['KF1', 'actif', { actif: false, dateFinContrat: '10-05-2025' }, 'DESACTIVATION', '10-05-2025', '2025-06-01', 'AD'],
        ['KF2', 'actif', { actif: false, dateFinContrat: '2025-05-31' }, 'DESACTIVATION', '31-05-2025', '2025-06-01', 'AD'],
        ['KF3', 'actif', { actif: false, dateFinContrat: '01-06-2025' }, 'DESACTIVATION', null, '2025-06-01', 'AD'],
        ['KF4', 'role', { role: 'CONDUCTEUR_TRAVAUX', dateFinContrat: '15-05-2025' }, 'TYPE_COMPTE', '15-05-2025', '2025-06-01', 'AD'],
        ['ADF', 'est-commercial', { estCommercial: false, dateFinContrat: '01-05-2025' }, 'AUSSI_COMMERCIAL', '01-05-2025', '2025-06-01', 'AD'],
        ['SAF', 'est-commercial', { estCommercial: false, dateFinContrat: '20-05-2025' }, 'AUSSI_COMMERCIAL', '20-05-2025', '2025-06-01', 'SA2'],
      ];
      for (const [cle, route, corps, action, saisieFr, portee, auteur] of cas) {
        const compte = cle === 'ADF' ? await creerCompte('ADMIN', 'ADF aussi commercial', { estCommercial: true })
          : cle === 'SAF' ? await creerCompte('SUPERADMIN', 'SAF aussi commercial', { estCommercial: true }) : await nouveauCommercial(cle);
        s[cle] = compte;
        await poserAttribution(compte.id, s.P1.id, '2025-01-01');
        const avant = await idsJournal();
        const rendu = await ok(appeler('patch', `/users/${compte.id}/${route}`, corps, auth(auteur)));
        assert.equal(rendu.dateFinContrat, portee, `${cle} : date rendue`);
        const nouvelles = await nouvellesEntrees(avant);
        const entrees = nouvelles.filter((e) => e.domaine === 'DROITS' && e.action === action);
        assert.equal(entrees.length, 1, `${cle} : une entrée ${action}`);
        assert.equal(entrees[0].apres.dateFinContrat, portee, `${cle} : date portée dans « après »`);
        assert.equal(entrees[0].detail, saisieFr ? detailPortee(saisieFr, fr(portee)) : null, `${cle} : detail`);
        assert.equal(entrees[0].concerneSuperAdmin, cle === 'SAF', `${cle} : entrée des comptes, concerneSuperAdmin`);
        const remuneration = nouvelles.filter((e) => e.action === 'FIN_CONTRAT_PORTEE');
        // Nom actuel de l'auteur (SA2 a été renommé par le test de la copie figée, plus haut).
        const { name: auteurNom } = await prisma.user.findUniqueOrThrow({ where: { id: comptes[auteur].id }, select: { name: true } });
        assert.deepEqual(remuneration, saisieFr ? [{
          domaine: 'REGLAGES', type: 'REMUNERATION', action: 'FIN_CONTRAT_PORTEE', cibleId: compte.id, cibleLibelle: compte.name,
          avant: null, apres: null, detail: detailPortee(saisieFr, fr(portee)), auteurId: comptes[auteur].id, auteurNom,
          concerneSuperAdmin: cle === 'SAF',
        }] : [], `${cle} : entrée de la rémunération`);
      }
    });

    // R-1104-1 de l'avis sur #1104, option (a) : la date saisie « survive à la purge du journal des comptes » (commentaire de
    // finContrat.ts) parce que l'entrée FIN_CONTRAT_PORTEE est du type REMUNERATION, gardé dix ans (TYPES_JOURNAL_DIX_ANS, cadrage
    // d'I-2b, version 3, § 4). Les deux entrées de la désactivation de KF1 sont vieillies de 100 jours (en mode réplica, le journal
    // étant en ajout seul), au-delà de la durée réglée du journal des comptes (90 jours, valeur à l'installation et plafond du
    // réglage) ; la purge à la lecture du journal (purgerJournalAdministration) supprime l'entrée DESACTIVATION et garde
    // FIN_CONTRAT_PORTEE, avec la date saisie (10-05-2025), que la base refuse aussi de supprimer directement. Écarte : une entrée
    // FIN_CONTRAT_PORTEE d'un type purgé à la durée réglée (la date saisie disparaîtrait avec l'entrée des comptes) ; une purge qui
    // n'aurait pas tourné (témoin : l'entrée DESACTIVATION vieillie est supprimée).
    test('R-1104-1 : vieillie de 100 jours, l’entrée FIN_CONTRAT_PORTEE survit à la purge du journal, qui supprime l’entrée de la désactivation du même compte', async () => {
      const { rows: [reglage] } = await sql.query(`SELECT "journalConservationJours" AS jours FROM "Parametres" WHERE "id" = 'singleton'`);
      assert.equal(reglage.jours, 90, 'durée réglée du journal des comptes : 90 jours');
      const { rows } = await sql.query(`SELECT "id", "type", "action", "detail" FROM "JournalAdministration" WHERE "cibleId" = $1 AND "action" IN ('DESACTIVATION', 'FIN_CONTRAT_PORTEE') ORDER BY "action"`, [s.KF1.id]);
      assert.deepEqual(rows.map((e) => [e.type, e.action]), [['COMPTE', 'DESACTIVATION'], ['REMUNERATION', 'FIN_CONTRAT_PORTEE']], 'entrées de la désactivation de KF1');
      const [droits, remuneration] = rows;
      await enReplica([`UPDATE "JournalAdministration" SET "createdAt" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - interval '100 days' WHERE "id" = ANY($1::text[])`, [[droits.id, remuneration.id]]]);
      const refus = await essai('DELETE FROM "JournalAdministration" WHERE "id" = $1', [remuneration.id]);
      assert.ok(refus, 'suppression directe de l’entrée de la rémunération vieillie refusée par la base');
      await ok(appeler('get', '/journal-administration'));
      const { rows: restent } = await sql.query(`SELECT "id", "detail" FROM "JournalAdministration" WHERE "id" = ANY($1::text[])`, [[droits.id, remuneration.id]]);
      assert.deepEqual(restent, [{ id: remuneration.id, detail: detailPortee('10-05-2025', '01-06-2025') }], 'seule l’entrée de la rémunération reste, avec la date saisie');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Verrou partagé des arrêtés (v4 choix 6)
    // ------------------------------------------------------------------------------------------------------------------

    // v4 choix 6 : « verrou partagé des arrêtés à la saisie et à l'annulation ». Une connexion distincte prend le verrou exclusif
    // d'un arrêté (pg_advisory_xact_lock(hashtext('commissions-arretes')), celui d'arreteRoutes.ts) : la saisie, puis l'annulation,
    // attendent qu'il soit rendu (toujours en cours après 800 ms), puis aboutissent (201, 200). Écarte : une saisie ou une annulation
    // qui lit le mois ouvert sans le verrou, pendant qu'un arrêté le fige (régularisation laissée hors du relevé qu'elle annonce).
    test('la saisie et l’annulation attendent le verrou exclusif d’un arrêté en cours, puis aboutissent', async () => {
      const verrou = new pg.Client({ connectionString: cible.toString(), application_name: 'iris-test-regularisations-verrou' });
      await verrou.connect();
      try {
        const attendre = async (appel, statut, quoi) => {
          await verrou.query('BEGIN');
          await verrou.query(`SELECT pg_advisory_xact_lock(hashtext('commissions-arretes'))`);
          let fini = false;
          const enCours = appel().then((res) => { fini = true; return res; });
          await pause(800);
          const pendant = fini;
          await verrou.query('ROLLBACK');
          const res = await enCours;
          assert.equal(pendant, false, `${quoi} : elle attend le verrou des arrêtés`);
          assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
          return res.body;
        };
        const cree = await attendre(() => saisir(corpsValide(s.K2, { montant: '0,03', motif: 'TEST pendant un arrêté' })), 201, 'saisie');
        await attendre(() => annuler(cree.regularisation.id, { motif: 'TEST pendant un arrêté' }), 200, 'annulation');
      } finally {
        await verrou.query('ROLLBACK').catch(() => {});
        await verrou.end();
      }
    });

    // R-1104-3 b de l'avis de l'expert-comptable sur #1104 (consigne de Claude Code du 28-12-2026) : quand un des commerciaux nommés
    // par le refus de l'arrêté (Q-I-21) est parti (compte désactivé), le message se termine par la phrase du commercial parti, une
    // seule fois. Juin ouvert : KN1, actif, sans plan, − 2,22 € ; KN2 et KN3, désactivés par l'administrateur (sans plan : sans date
    // de fin), − 7,77 € et − 3,33 € (saisies acceptées pour un compte parti, avec l'alerte). Refus de l'arrêté de juin : KN1, KN2, KN3
    // (ordre des noms), puis la phrase, une fois ; KN1 annulée, refus pour KN2 et KN3 seuls, avec la phrase, une fois ; KN2 et KN3
    // annulées, les montants dus reviennent à 0 (l'arrêté de juin passe au test suivant). Le refus de mai (K3 et K4, actifs) reste
    // sans la phrase (test plus haut, message exact). Écarte : la phrase lue sur le seul premier nommé (KN1, actif) ; la phrase
    // exigée de tous les nommés ; la phrase ajoutée pour des commerciaux actifs ; la phrase répétée par commercial parti ; une
    // écriture malgré le refus.
    test('arrêté refusé pour un montant dû négatif de commerciaux partis (comptes désactivés) : le message se termine par la phrase du commercial parti, une seule fois, qu’ils soient nommés après un commercial actif ou sans lui ; sans écriture', async () => {
      s.KN1 = await nouveauCommercial('KN1');
      s.KN2 = await nouveauCommercial('KN2');
      s.KN3 = await nouveauCommercial('KN3');
      for (const cle of ['KN2', 'KN3']) {
        const desactive = await ok(appeler('patch', `/users/${s[cle].id}/actif`, { actif: false }, auth('AD')));
        assert.deepEqual([desactive.actif, desactive.dateFinContrat], [false, null], `${cle} désactivé, sans date de fin (aucun plan)`);
      }
      const saisies = {};
      for (const [cle, montant, affiche] of [['KN1', '-2,22', '2,22'], ['KN2', '-7,77', '7,77'], ['KN3', '-3,33', '3,33']]) {
        const r = await saisie(corpsValide(s[cle], { montant, motif: `TEST trop-perçu de ${cle}`, jour: '05-06-2025' }));
        assert.equal(r.alerte, alerteNegatif(s[cle].name, '06-2025', `${MOINS}${affiche} €`), `${cle} : alerte`);
        saisies[cle] = r.regularisation.id;
      }
      const kn2 = await pour('2025-06', s.KN2);
      assert.deepEqual([kn2.commercial.actif, kn2.montantDu], [false, -7.77], 'KN2, parti, calculé en juin');
      const trois = `${REFUS.arreteNegatif(`${s.KN1.name} (excédent de 2,22 €), ${s.KN2.name} (excédent de 7,77 €), ${s.KN3.name} (excédent de 3,33 €)`)} ${REFUS.commercialParti}`;
      await sansEcriture(() => arreter('2025-06'), 409, trois, 'arrêté de juin : KN1 actif, puis KN2 et KN3 partis');
      await ok(annuler(saisies.KN1, { motif: 'TEST à répartir' }));
      const partis = `${REFUS.arreteNegatif(`${s.KN2.name} (excédent de 7,77 €), ${s.KN3.name} (excédent de 3,33 €)`)} ${REFUS.commercialParti}`;
      await sansEcriture(() => arreter('2025-06'), 409, partis, 'arrêté de juin : KN2 et KN3 partis, sans commercial actif');
      for (const cle of ['KN2', 'KN3']) await ok(annuler(saisies[cle], { motif: 'TEST poursuivie hors d’Iris' }));
      for (const cle of ['KN1', 'KN2', 'KN3']) assert.equal((await pour('2025-06', s[cle])).montantDu, 0, `${cle} : montant dû revenu à 0`);
      assert.equal((await sql.query(`SELECT count(*)::int AS n FROM "ArreteCommission" WHERE "mois" = '2025-06'`)).rows[0].n, 0, 'juin non arrêté');
    });

    // Sous-lot I-3b (cadrage d'I-3, version 2, #1080, commentaire 8157037985, § 2 : « l'alerte à la saisie, et aussi à l'annulation
    // d'une régularisation positive qui rend le montant dû négatif (R-1104-3 c, ajout serveur) »). L'annulation rend
    // { regularisation, alerte } : l'alerte de la saisie (même texte) quand l'annulation d'une régularisation positive laisse négatif
    // le montant dû du mois ouvert calculé à ce jour, après l'annulation ; null sinon, et null pour l'annulation d'une négative.
    // Juin ouvert : K6, plan à 10 %, C6, devis de 200,00 € signé le 05-06 → 20,00 €.
    //  - A, + 30,00 € ; B, − 50,00 € : montant dû 0,00 €, sans alerte à la saisie (borne : négatif, et non nul) ; C, + 5,00 € : 5,00 €.
    //  - Annulation de C (positive) : 0,00 €, alerte nulle. Écarte : une alerte à zéro ; une alerte à toute annulation d'une positive.
    //  - Annulation de A (positive) : 20,00 − 50,00 = − 30,00 €, alerte « (−30,00 €) ». Écarte : l'alerte calculée avant
    //    l'annulation (0,00 €, aucune alerte) ; l'annulée encore comptée ; un montant sans signe.
    //  - Choix 3 de la PR (alerte « même s'il l'était déjà avant ») : E, + 10,00 €, saisie quand le montant dû est déjà négatif
    //    (− 20,00 €, sans alerte : positive), puis annulée : − 30,00 €, alerte « (−30,00 €) ». Écarte : l'alerte seulement quand
    //    l'annulation fait passer le montant dû de positif ou nul à négatif (lecture littérale de « rend négatif », R-1104-3 c).
    //  - D, − 0,01 € : alerte à la saisie (− 30,01 €). Annulation de D (négative) : montant dû − 30,00 €, encore négatif, alerte
    //    nulle (règle : jamais d'alerte à l'annulation d'une négative). Annulation de B (négative) : 20,00 €, alerte nulle.
    // Chaque annulation : 200, annulation lue et écrite en base. K6 finit à 20,00 € : l'arrêté de juin (test suivant) passe.
    test('I-3b : l’annulation d’une régularisation positive qui rend négatif le montant dû du mois ouvert rend l’alerte de la saisie (− 30,00 €) ; nulle si le montant dû reste positif ou nul, et pour l’annulation d’une négative, même si le montant dû reste négatif', async () => {
      s.K6 = await nouveauCommercial('K6 annulations');
      await planDe(s.K6, [['2025-01-01', { baremeStandard: PLAT(10) }]]);
      s.C6 = await poserAffaire({ commercial: s.K6, nom: 'C6', signeLe: '2025-06-05T08:00:00.000Z', totalHt: 200 });
      assert.equal((await pour('2025-06', s.K6)).montantDu, 20, 'témoin : K6, 20,00 € en juin');
      const corps = (montant, motif) => corpsValide(s.K6, { montant, motif, jour: '06-06-2025' });
      const A = await saisie(corps('30,00', 'TEST prime oubliée'));
      const B = await saisie(corps('-50,00', 'TEST trop-perçu'));
      const C = await saisie(corps('5,00', 'TEST prime en double'));
      assert.deepEqual([A.alerte, B.alerte, C.alerte], [null, null, null], 'saisies : montants dus 50,00, 0,00 et 5,00');
      assert.equal((await pour('2025-06', s.K6)).montantDu, 5);
      const annulerLire = async (r, motif) => {
        const rendu = await ok(annuler(r.regularisation.id, { motif }));
        assert.deepEqual(Object.keys(rendu).sort(), ['alerte', 'regularisation']);
        assert.deepEqual([rendu.regularisation.id, rendu.regularisation.annulation?.motif, rendu.regularisation.mois], [r.regularisation.id, motif, '2025-06']);
        const base = await ligneBase(r.regularisation.id);
        assert.deepEqual([base.annulee, base.motifAnnulation, base.releveId], [true, motif, null], 'annulation écrite en base');
        return rendu;
      };
      assert.equal((await annulerLire(C, 'TEST saisie en double')).alerte, null, 'positive annulée, montant dû 0,00 : pas d’alerte');
      assert.equal((await pour('2025-06', s.K6)).montantDu, 0);
      assert.equal((await annulerLire(A, 'TEST prime déjà versée')).alerte, alerteNegatif(s.K6.name, '06-2025', `${MOINS}30,00 €`), 'positive annulée, montant dû −30,00 €');
      assert.equal((await pour('2025-06', s.K6)).montantDu, -30);
      const E = await saisie(corps('10,00', 'TEST prime à reprendre'));
      assert.equal(E.alerte, null, 'positive saisie, montant dû −20,00 € : pas d’alerte à la saisie d’une positive');
      assert.equal((await pour('2025-06', s.K6)).montantDu, -20);
      assert.equal((await annulerLire(E, 'TEST prime reprise')).alerte, alerteNegatif(s.K6.name, '06-2025', `${MOINS}30,00 €`), 'positive annulée, montant dû déjà négatif avant (−20,00 €) et −30,00 € après : alerte (choix 3)');
      assert.equal((await pour('2025-06', s.K6)).montantDu, -30);
      const D = await saisie(corps('-0,01', 'TEST centime'));
      assert.equal(D.alerte, alerteNegatif(s.K6.name, '06-2025', `${MOINS}30,01 €`));
      assert.equal((await annulerLire(D, 'TEST centime en trop')).alerte, null, 'négative annulée, montant dû encore −30,00 € : pas d’alerte');
      assert.equal((await pour('2025-06', s.K6)).montantDu, -30);
      assert.equal((await annulerLire(B, 'TEST à répartir')).alerte, null, 'négative annulée, montant dû 20,00 €');
      const k6 = await pour('2025-06', s.K6);
      assert.deepEqual([k6.montantCalcule, k6.totalRegularisations, k6.montantDu, k6.regularisations.length], [20, 0, 20, 5]);
    });

    // v4 choix 6 : « verrou partagé des arrêtés à la saisie et à l'annulation ». L'arrêté de juin et une saisie lancés ensemble :
    // quel que soit l'ordre, la régularisation est soit figée sur le relevé de juin (saisie d'abord : son journal dit 06-2025), soit
    // laissée au mois ouvert suivant, juillet (arrêté d'abord : son journal dit 07-2025) ; jamais laissée ouverte avec un journal qui
    // la range dans un mois déjà arrêté. Écarte : une saisie lue avant l'arrêté et écrite après (mois du journal et mois réel
    // différents, régularisation absente du relevé qu'elle annonce).
    test('saisie simultanée de l’arrêté de juin : la régularisation est figée sur le relevé de juin ou rangée en juillet, et son journal annonce le même mois', async () => {
      const avant = await idsJournal();
      const [arrete, saisieSimultanee] = await Promise.all([arreter('2025-06'), saisir(corpsValide(s.K2, { montant: '8,00', motif: 'TEST simultanée' }))]);
      assert.equal(arrete.status, 201, JSON.stringify(arrete.body));
      assert.equal(saisieSimultanee.status, 201, JSON.stringify(saisieSimultanee.body));
      const id = saisieSimultanee.body.regularisation.id;
      const liste = await ok(lister(`?commercialId=${s.K2.id}`));
      const lue = liste.regularisations.find((r) => r.id === id);
      const journal = (await nouvellesEntrees(avant)).find((e) => e.action === 'REGULARISATION');
      const moisJournal = /au mois (\d{2})-(\d{4})/.exec(journal.detail);
      assert.equal(`${moisJournal[2]}-${moisJournal[1]}`, lue.mois, `journal « ${journal.detail} », mois lu ${lue.mois}`);
      assert.equal(saisieSimultanee.body.regularisation.mois, lue.mois, 'mois rendu à la saisie');
      if (lue.figee) {
        assert.equal(lue.mois, '2025-06');
        const k2 = await pour('2025-06', s.K2);
        assert.ok(k2.regularisations.some((r) => r.id === id), 'figée sur le relevé de juin');
      } else {
        assert.equal(lue.mois, '2025-07');
      }
    });
  });
}
