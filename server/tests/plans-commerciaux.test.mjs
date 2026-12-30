// Lot (i), sous-lot I-1a : plans commerciaux versionnés, attributions et réglages, côté serveur (cadrage : issue #1080, version 2,
// et commentaire 8116943887, réponses de Nelson du 27-12-2026 ; consigne de Claude Code du 27-12-2026 au rédacteur des tests,
// commit de code ff17325d sur main 53e41fd).
//
// Décisions appliquées (réponses de Nelson du 27-12-2026 aux cartes du cadrage, citées dans le commentaire 8116943887 de #1080) :
//  - Q-I-1 « Comment construire un plan de commission ? » : « Règles actuelles, versions datées » (« Même contenu que la première
//    option, mais un plan se modifie à partir d'une date, par versions successives. ») ; lecture retenue de Claude Code : une
//    version prend effet le jour même ou plus tard, jamais à une date passée (non-rétroactivité, décision A5 du 16-10-2026) ; une
//    version future s'annule avant sa date ; les versions passées ne changent plus ;
//  - Q-I-3 « Le jour de coupure est-il commun à la société ou propre à chaque plan ? » : « Un seul jour pour la société » (jour de
//    1 à 28, ou vide ; réglé avec le fait générateur, rangés avec la rémunération, super administrateur) ;
//  - Q-I-11 « Valider les règles détaillées du cadrage » : « Oui, telles quelles », dont la règle 7 (« Commercial désactivé ou
//    retiré : […] ses attributions à venir sont annulées ») et la règle 10 (« plans, attributions, paramètres […] : super
//    administrateur ; lecture des plans […] : super administrateur, administrateur, directeur ; le commercial lit […] son plan en
//    vigueur ») ;
//  - décision A5 du 16-10-2026 : fait générateur dans les paramètres généraux (commande, fin des travaux, paiement complet),
//    changement de plan non rétroactif, à la date d'affectation ; section 3 du cadrage, I-1 : « attribution datée (le jour même ou
//    plus tard ; une attribution future s'annule avant sa date ; refusée à soi-même) » ; règle permanente 1 : aucune valeur par
//    défaut (plans, fait générateur et jour de coupure vides à l'installation).
// Hors de ce sous-lot (consigne de Claude Code) : le commercial sur le devis (Q-I-2), le calcul des commissions (I-2), les écrans.
//
// Sous-lot I-2a-1 (cadrage d'I-2a sur #1080, commentaires 8133709552 et 8133946390 ; consigne de Claude Code du 28-12-2026, commit
// de code 19a7d5f9) : réponse de Nelson du 27-12-2026 à Q-I-15, « Non, au plus tôt le lendemain » : une version, une attribution ou
// un retrait prend effet au plus tôt le lendemain du jour de la société (API et déclencheurs, textes de refus nouveaux), ce qui
// remplace la lecture « le jour même ou plus tard » de Q-I-1 ci-dessus. Les éléments « du jour » de ce fichier figurent des
// éléments enregistrés avant ce lot, qui restent (règle 4 de la méthode) : un plan du jour est créé au lendemain par l'API, puis sa
// première version est ramenée au jour même en mode réplica (creerPlanDuJour) ; une attribution du jour est posée en mode réplica
// (attribuerDuJour). Réponse à Q-I-16, « Fin du contrat, préavis compris » : la désactivation ou la sortie des commerciaux d'un
// compte qui a eu un plan (attribution avec plan, en vigueur ou passée) fournit la date de fin de son contrat ; un compte qui a eu
// un plan ne se retire pas lui-même des commerciaux (403, avant le refus « à soi-même » des attributions à venir). Ces règles sont
// prouvées par dates-calcul-commissions.test.mjs ; ce fichier les suit seulement.
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, chaque refus avec son
// texte exact et sans aucune écriture (empreinte de toute la base) :
//  - installation : tables vides, réglages vides, déclencheurs, index et contraintes en place ;
//  - droits : super administrateur seul en écriture ; administrateur, administrateur « aussi commercial » et directeur en lecture
//    de la liste (403 en écriture) ; commercial et autres types refusés en lecture de la liste ; « mon plan » réservé aux
//    commerciaux (et à l'administrateur ou au super administrateur « aussi commercial ») ; 401 sans session ou par clé
//    d'intégration ; aucune route /api/v1 ;
//  - plans (création, nom unique à la casse et aux espaces près, renommage, désactivation refusée tant que le plan est attribué
//    aujourd'hui ou à une date à venir, réactivation), versions (création datée, suppression d'une version à venir seulement, jamais
//    la première), attributions (nominal, retrait, chaque refus), suppression d'une attribution à venir, réglages du fait générateur
//    et du jour de coupure ; journal REMUNERATION exact, fermé au simple administrateur quand la cible est un super administrateur ;
//  - jour de la société : la date d'effet se compare au jour civil dans le fuseau de la société (horloge du processus figée,
//    mock.timers sur Date seulement, à des instants de 2027 postérieurs à l'heure réelle, que la base ne tient pas pour passés) ;
//  - gardes en base en SQL direct (déclencheurs garder_version_plan_commercial et garder_attribution_plan_commercial, contraintes,
//    index), jour de la base au fuseau de la société, repli sur Europe/Paris ;
//  - règle 7 : désactivation, retrait de « aussi commercial » et changement de type qui fait quitter les commerciaux annulent les
//    attributions à venir (journal REMUNERATION SUPPRESSION), l'attribution en vigueur reste ;
//  - suppression d'un compte refusée (409) s'il a une attribution ou est l'auteur d'un plan, d'une version ou d'une attribution ;
//  - écritures simultanées sous le verrou des réglages de rémunération.
// Montants : un plan ne calcule rien (I-2) ; ses montants sont relus exactement en base (DECIMAL(12,2), ::text), chaque attendu
// écartant une lecture (arrondi, virgule refusée, valeur par défaut nulle au lieu de zéro).
//
// Les dates « aujourd'hui », « hier », « demain » se calculent au fuseau de la société (Europe/Paris, réglé dans before) ; un cas
// daté attend minuit s'il en est trop près (horsDuPassageDeMinuit). Les éléments passés ou du jour (version ou attribution d'hier
// ou du jour) sont posés en SQL direct en mode réplica, les déclencheurs refusant toute date passée ou du jour (I-2a-1).
//
// Fichier propre au lot, avec sa base jetable copiée du modèle migré (aides/base-modele.mjs), comme astreintes.test.mjs dont il
// reprend les aides. Sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test, { after, before, describe, mock } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Lot I-1a : plans commerciaux versionnés, attributions et réglages des commissions (droits, refus, journal, gardes en base, annulation des attributions à venir)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts : textes du code du lot (src/domaines/plansCommerciaux/metier.ts et routes.ts), des réglages de rémunération
// (src/domaines/parametres/metier.ts) et des gardes existantes (http/gardes.ts, http/auth.ts, utilisateurs/comptes.ts).
const REFUS = {
  nom: 'Le nom du plan est obligatoire (80 caractères au plus).',
  nomPris: 'Un plan porte déjà ce nom.',
  dateEffet: 'La date d’effet est attendue au format JJ-MM-AAAA.',
  // Sous-lot I-2a-1 (Q-I-15) : textes nouveaux, au plus tôt le lendemain.
  versionPassee: 'Une version prend effet au plus tôt demain : un plan ne change ni rétroactivement ni le jour même.',
  versionMemeJour: 'Ce plan a déjà une version qui prend effet ce jour-là.',
  versionSuppression: 'Une version déjà en vigueur ou passée ne se supprime pas : créez une nouvelle version à partir d’une date à venir.',
  premiereVersion: 'La première version d’un plan ne se supprime pas.',
  planDesactive: 'Ce plan est désactivé : réactivez-le d’abord.',
  planAttribue: 'Ce plan est attribué à un commercial, aujourd’hui ou à une date à venir : attribuez-lui un autre plan avant de le désactiver.',
  planIntrouvable: 'Plan introuvable.',
  versionIntrouvable: 'Version introuvable.',
  attributionIntrouvable: 'Attribution introuvable.',
  commercialIntrouvable: 'Commercial introuvable.',
  soi: 'Un plan ne s’attribue pas à soi-même : un autre super administrateur doit le faire.',
  attributionPassee: 'Une attribution prend effet au plus tôt demain : un changement de plan n’est ni rétroactif ni du jour même.',
  avantVersion: 'Ce plan n’a encore aucune version en vigueur à cette date.',
  attributionMemeJour: 'Ce commercial a déjà une attribution qui prend effet ce jour-là.',
  inchangee: 'Ce commercial a déjà ce plan à cette date.',
  attributionSuppression: 'Une attribution déjà en vigueur ou passée ne se supprime pas : attribuez un autre plan à partir d’une date à venir.',
  faitGenerateur: 'Le fait générateur est la commande, la fin des travaux ou le paiement complet, ou vide.',
  jourCoupure: 'Le jour de coupure est un jour du mois de 1 à 28, ou vide.',
  pasCommercial: 'Accès réservé aux commerciaux.',
  activation: 'L’activation du plan est oui ou non.',
  superAdmin: 'Accès réservé au super administrateur',
  administration: 'Accès réservé aux administrateurs',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  desactive: 'Ce compte est désactivé.',
  suppressionTracee: 'Ce compte est l’auteur de données tracées : le supprimer effacerait une preuve de traçabilité. Désactivez-le plutôt pour lui retirer l’accès.',
  soiAnnulation: 'Une attribution qui vous concerne ne s’annule pas par vous-même : un autre super administrateur doit le faire.',
  versionSoi: 'Ce plan vous est attribué, aujourd’hui ou à une date à venir : un autre super administrateur doit en changer les versions.',
  quitterSoi:'Vous avez une attribution de plan commercial à venir : un super administrateur autre que vous doit l’annuler avant que vous quittiez les commerciaux.',
  // Sous-lot I-2a-1 (Q-I-16) : compte qui a eu un plan et se retire lui-même des commerciaux (utilisateurs/finContrat.ts).
  finSoi: 'Vous avez eu un plan commercial : un autre compte saisit la date de fin de votre contrat.',
  finRequise: 'Ce compte a eu un plan commercial : saisissez la date de fin de son contrat, préavis compris.',
};
// Messages des déclencheurs de la migration 20261227100000_plans_commerciaux, au mot près (SQLSTATE P0001 de RAISE EXCEPTION) ;
// ceux de la date d'effet sont redéfinis par la migration 20261228090000_dates_calcul_commissions (sous-lot I-2a-1, Q-I-15).
const BASE = {
  versionModif: 'Une version de plan commercial ne se modifie pas : créez une nouvelle version à partir d\'une date à venir.',
  versionPassee: 'Une version de plan commercial prend effet au plus tôt le lendemain.',
  versionSuppression: 'Une version de plan commercial déjà en vigueur ou passée ne se supprime pas.',
  premiereVersion: 'La première version d\'un plan commercial ne se supprime pas.',
  attributionModif: 'Une attribution de plan commercial ne se modifie pas : attribuez un autre plan à partir d\'une date à venir.',
  attributionPassee: 'Une attribution de plan commercial prend effet au plus tôt le lendemain.',
  attributionAvantVersion: 'Une attribution de plan commercial suit une version du plan déjà en vigueur à sa date.',
  attributionSuppression: 'Une attribution de plan commercial déjà en vigueur ou passée ne se supprime pas.',
};
const FUSEAUX_FRANCAIS = [
  'Europe/Paris', 'America/Guadeloupe', 'America/Martinique', 'America/Cayenne', 'America/Miquelon', 'Indian/Mayotte', 'Indian/Reunion',
  'Pacific/Noumea', 'Pacific/Wallis', 'Pacific/Tahiti', 'Pacific/Marquesas', 'Pacific/Gambier',
];
// Contenu d'une version (structure des règles actuelles, Q-I-1). Valeurs choisies pour écarter une lecture : virgule décimale
// (lue 1234 ou refusée), arrondi à l'euro, plafond de la colonne DECIMAL(12,2) (dix chiffres avant la virgule), montant absent
// (zéro, et non null ni un refus).
const BAREME_STANDARD = [{ plafond: '1500,50', taux: '2,75' }, { plafond: 9000, taux: 6 }, { plafond: null, taux: 100 }];
const BAREME_STANDARD_LU = [{ plafond: 1500.5, taux: 2.75 }, { plafond: 9000, taux: 6 }, { plafond: null, taux: 100 }];
const contenu = (extra = {}) => ({
  baremeStandard: BAREME_STANDARD, baremeReduit: [{ plafond: null, taux: '0,5' }],
  objectifCaMensuel: '9999999999,99', primeObjectifCa: '1234,56', objectifMargeMensuel: 0.07, primeObjectifMarge: '0',
  ...extra,
});
// Sous-lot I-4b-1 : case de la rétractation (réponse de Nelson du 30-12-2026 à la carte C-5), décochée par défaut, rendue avec les
// réglages des contrats.
const SANS_RECURRENTES = { recurrentAbonnementMode: 'AUCUNE', recurrentAbonnementValeur: null, recurrentLocationMode: 'AUCUNE', recurrentLocationValeur: null, retractationAnnuleCommission: false };
const CONTENU_LU = {
  baremeStandard: BAREME_STANDARD_LU, baremeReduit: [{ plafond: null, taux: 0.5 }],
  objectifCaMensuel: 9999999999.99, primeObjectifCa: 1234.56, objectifMargeMensuel: 0.07, primeObjectifMarge: 0, primeSuiviAdministratif: 0,
  // Sous-lot I-4a (cadrage d'I-4, version 2, règle 1 ; Q-I-7, désactivées par défaut) : sans commission sur contrat quand le corps
  // n'en dit rien ; réglages prouvés par commissions-contrats-donnees.test.mjs.
  ...SANS_RECURRENTES,
};
// Même contenu relu en base, au centime (DECIMAL(12,2) en texte).
const CONTENU_EN_BASE = { ca: '9999999999.99', primeCa: '1234.56', marge: '0.07', primeMarge: '0.00', suivi: '0.00' };
const trie = (liste) => [...liste].sort();
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_i1a_plans_${randomBytes(6).toString('hex')}`;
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
    let cleIntegration = '';
    let fuseauSociete = 'Europe/Paris';
    const auth = (cle) => comptes[cle].auth;
    const sa = () => auth('SA');

    const creerCompte = async (role, libelle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `i1a.${libelle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${s}@iris.test`, name: `TEST ${libelle} ${s}`, role, ...extra } });
      // Jeton sans expiration (le rôle est relu en base ; valable sous l'horloge figée en 2027).
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    const nouveauCommercial = (libelle = 'Commercial', extra = {}) => creerCompte('COMMERCIAL', libelle, extra);
    // Lecteurs de la liste (requireAdmin) et comptes refusés en lecture de la liste, avec leur message.
    const LECTEURS = ['SA', 'SA2', 'AD', 'AD-COM', 'DIR'];
    const NON_ADMINISTRATION = ['COM', 'DC', 'AC', 'AT', 'CT', 'RESP', 'TECH', 'CPT', 'CPT-FINANCE'];
    const NON_SUPER_ADMIN = ['AD', 'AD-COM', 'DIR', ...NON_ADMINISTRATION];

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
        assert.ok(['PlanCommercial', 'VersionPlanCommercial', 'AttributionPlanCommercial', 'ParametresRemuneration', 'JournalAdministration', 'User'].every((t) => tables.includes(t)) && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await sql.query(requeteEmpreinte)).rows.map(({ t, n, h }) => [t, `${n}:${h}`]));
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
    // Journal des paramètres et des droits : identifiants présents, puis entrées nouvelles dans leur ordre d'écriture.
    const idsJournal = async () => new Set((await sql.query('SELECT "id" FROM "JournalAdministration"')).rows.map((r) => r.id));
    const nouvellesEntrees = async (avant) => (await sql.query(`SELECT "id", "domaine", "type", "action", "cibleId", "cibleLibelle", "avant", "apres", "detail", "auteurId", "concerneSuperAdmin" FROM "JournalAdministration" ORDER BY "createdAt", "id"`)).rows
      .filter((e) => !avant.has(e.id)).map(({ id, ...reste }) => reste);
    // Requête SQL dans une transaction annulée : rend l'erreur (code, contrainte, message) ou null si admise.
    const essai = async (texte, params = []) => {
      await sql.query('BEGIN');
      try {
        await sql.query(texte, params);
        return null;
      } catch (erreur) {
        return { code: erreur.code, contrainte: erreur.constraint ?? null, message: erreur.message };
      } finally {
        await sql.query('ROLLBACK');
      }
    };
    // Écrit en mode réplica (déclencheurs muets) : pose d'une version ou d'une attribution passée, remise à vide.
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
    const poserVersionPassee = (planId, jour) => enReplica([
      `INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "createdById") VALUES ($1, $2, $3::date, '[]', '[]', $4)`,
      [randomUUID(), planId, jour, secours.id],
    ]);
    const poserAttributionPassee = async (commercialId, planId, jour) => {
      const id = randomUUID();
      await enReplica([
        `INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, $4::date, $5)`,
        [id, commercialId, planId, jour, secours.id],
      ]);
      return id;
    };
    const attributionsEnBase = async (commercialId) => (await sql.query(`SELECT to_char("dateEffet", 'YYYY-MM-DD') AS d, "planId" AS p FROM "AttributionPlanCommercial" WHERE "commercialId" = $1 ORDER BY "dateEffet"`, [commercialId])).rows
      .map((r) => [r.d, r.p]);
    const versionsEnBase = async (planId) => (await sql.query(`SELECT "id", to_char("dateEffet", 'YYYY-MM-DD') AS d FROM "VersionPlanCommercial" WHERE "planId" = $1 ORDER BY "dateEffet"`, [planId])).rows
      .map((r) => [r.d, r.id]);
    const ligneVersion = async (id) => (await sql.query(`SELECT "planId", to_char("dateEffet", 'YYYY-MM-DD') AS "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel"::text AS ca, "primeObjectifCa"::text AS "primeCa",
      "objectifMargeMensuel"::text AS marge, "primeObjectifMarge"::text AS "primeMarge", "primeSuiviAdministratif"::text AS suivi, "createdById", "createdAt" FROM "VersionPlanCommercial" WHERE "id" = $1`, [id])).rows[0];
    const reglagesEnBase = async () => (await sql.query(`SELECT "commissionFaitGenerateur" AS f, "commissionJourCoupure" AS j FROM "ParametresRemuneration" WHERE "id" = 'singleton'`)).rows[0];

    // --- Écritures du lot, par le super administrateur ---
    const nomPlan = (quoi = 'Plan') => `TEST ${quoi} ${suffixe()}`;
    // Sous-lot I-2a-1 (Q-I-15) : la première version prend effet au plus tôt le lendemain.
    const creerPlan = async ({ nom = nomPlan(), dateEffet = F(1), corps = contenu(), en = sa() } = {}) => ok(appeler('post', '/plans-commerciaux', { nom, version: { dateEffet, ...corps } }, en), 201);
    // Plan dont la première version prend effet aujourd'hui, enregistré avant le sous-lot I-2a-1 (règle 4 : il reste) : créé au
    // lendemain par l'API, sa première version est ramenée au jour même en mode réplica (son contenu reste celui écrit par l'API).
    const creerPlanDuJour = async (options = {}) => {
      const plan = await creerPlan({ ...options, dateEffet: F(1) });
      await enReplica([`UPDATE "VersionPlanCommercial" SET "dateEffet" = $2::date WHERE "id" = $1`, [plan.versions[0].id, J(0)]]);
      return { ...plan, versions: [{ ...plan.versions[0], dateEffet: J(0) }] };
    };
    // Attribution du jour, enregistrée avant le sous-lot I-2a-1 (mode réplica).
    const attribuerDuJour = async (commercialId, planId) => ({ id: await poserAttributionPassee(commercialId, planId, J(0)), dateEffet: J(0) });
    // Date de fin du contrat, fournie à la désactivation ou à la sortie des commerciaux d'un compte qui a eu un plan (Q-I-16).
    const FIN = { dateFinContrat: F(30) };
    const nouvelleVersion = async (planId, dateEffet, corps = contenu()) => ok(appeler('post', `/plans-commerciaux/${planId}/versions`, { dateEffet, ...corps }), 201);
    const attribuer = (commercialId, planId, dateEffet, en = sa()) => appeler('post', '/plans-commerciaux/attributions', { commercialId, planId, dateEffet }, en);
    const attribuerOk = async (commercialId, planId, dateEffet, en = sa()) => ok(attribuer(commercialId, planId, dateEffet, en), 201);
    const versionDe = (plan, iso) => plan.versions.find((v) => v.dateEffet === iso);
    const cleTousScopes = async () => {
      if (cleIntegration) return cleIntegration;
      const { scopes } = await ok(appeler('get', '/admin/api-scopes'));
      const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST Clé I1a ${suffixe()}`, scopes }), 201);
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
      comptes.SA2 = await creerCompte('SUPERADMIN', 'SA2');
      // Super administrateur « aussi commercial » : il reçoit un plan d'un autre super administrateur, jamais de lui-même.
      comptes['SA-COM'] = await creerCompte('SUPERADMIN', 'SA-COM', { estCommercial: true });
      comptes.AD = await creerCompte('ADMIN', 'AD');
      comptes['AD-COM'] = await creerCompte('ADMIN', 'AD-COM', { estCommercial: true });
      comptes['CPT-FINANCE'] = await creerCompte('COMPTABLE', 'CPT-FINANCE', { accesFinance: true });
      comptes['COM-INACTIF'] = await nouveauCommercial('COM-INACTIF', { actif: false });
      for (const [cle, role] of [['DIR', 'DIRECTEUR'], ['RESP', 'RESPONSABLE'], ['CT', 'CONDUCTEUR_TRAVAUX'], ['TECH', 'TECHNICIEN'], ['AT', 'ASSISTANTE_TECHNIQUE'], ['COM', 'COMMERCIAL'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE']]) {
        comptes[cle] = await creerCompte(role, cle);
      }
      // Société au fuseau d'installation, réglé explicitement (ligne de la société créée par l'API).
      await ok(appeler('put', '/company', { fuseauHoraire: 'Europe/Paris' }));
      fuseauSociete = 'Europe/Paris';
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
    // Installation (règle permanente 1 : aucune valeur par défaut ; fait générateur et jour de coupure vides)
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une migration absente ; un plan, un fait générateur ou un jour de coupure inventés à l'installation ; des
    // déclencheurs ou un index absents ; une liste des commerciaux qui omettrait l'administrateur ou le super administrateur
    // « aussi commercial » ou un commercial inactif, ou qui y mettrait le directeur commercial ; un jour lu en UTC.
    test('installation : migration 20261227100000_plans_commerciaux appliquée, tables vides, fait générateur et jour de coupure vides ; GET /api/plans-commerciaux rend le jour de la société, aucun plan ni attribution, et tous les commerciaux, actifs ou non', async () => {
      await horsDuPassageDeMinuit();
      const { rows } = await sql.query(`SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '20261227100000_plans_commerciaux'`);
      assert.equal(rows.length, 1, 'migration du lot enregistrée');
      assert.ok(rows[0].finished_at && !rows[0].rolled_back_at, 'migration terminée, sans retour arrière');
      const colonnes = (await sql.query(`SELECT column_name AS c, data_type AS d, is_nullable AS n, column_default AS v FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'ParametresRemuneration' AND column_name IN ('commissionFaitGenerateur', 'commissionJourCoupure') ORDER BY column_name`)).rows;
      assert.deepEqual(colonnes.map((c) => [c.c, c.d, c.n, c.v]), [['commissionFaitGenerateur', 'text', 'YES', null], ['commissionJourCoupure', 'integer', 'YES', null]]);
      const declencheurs = (await sql.query(`SELECT tgrelid::regclass::text AS t, tgname AS n FROM pg_trigger WHERE tgrelid IN ('"VersionPlanCommercial"'::regclass, '"AttributionPlanCommercial"'::regclass) AND NOT tgisinternal ORDER BY 1, 2`)).rows;
      // Sous-lot I-2b-1 (cadrage d'I-2b v3 § 2.6, M9 du contrôle d'I-2 ; migration 20261228120000_arretes_commissions) : les versions et
      // les attributions, que les relevés arrêtés citent, ne se vident plus (BEFORE TRUNCATE ; commissions-arrete.test.mjs).
      assert.deepEqual(declencheurs.map((d) => [d.t, d.n]), [
        ['"AttributionPlanCommercial"', 'AttributionPlanCommercial_garde'], ['"AttributionPlanCommercial"', 'attribution_plan_commercial_sans_vidage'],
        ['"VersionPlanCommercial"', 'VersionPlanCommercial_garde'], ['"VersionPlanCommercial"', 'version_plan_commercial_sans_vidage'],
      ]);
      const contraintes = (await sql.query(`SELECT conname FROM pg_constraint WHERE conname IN ('ParametresRemuneration_commission_reglages_check', 'PlanCommercial_nom_check', 'VersionPlanCommercial_montants_check', 'VersionPlanCommercial_baremes_check')`)).rows.map((r) => r.conname);
      assert.deepEqual(trie(contraintes), trie(['ParametresRemuneration_commission_reglages_check', 'PlanCommercial_nom_check', 'VersionPlanCommercial_montants_check', 'VersionPlanCommercial_baremes_check']));
      const index = (await sql.query(`SELECT indexname FROM pg_indexes WHERE indexname IN ('PlanCommercial_nom_casse_key', 'VersionPlanCommercial_planId_dateEffet_key', 'AttributionPlanCommercial_commercialId_dateEffet_key')`)).rows.map((r) => r.indexname);
      assert.equal(index.length, 3, `index : ${index.join(', ')}`);
      for (const table of ['PlanCommercial', 'VersionPlanCommercial', 'AttributionPlanCommercial']) {
        assert.equal((await sql.query(`SELECT count(*)::int AS n FROM "${table}"`)).rows[0].n, 0, `${table} vide`);
      }
      // Ligne des réglages de rémunération posée par la migration 20260904210000_parametres_remuneration : ni fait générateur ni
      // jour de coupure.
      assert.deepEqual(await reglagesEnBase(), { f: null, j: null }, 'fait générateur et jour de coupure vides à l’installation');
      const liste = await ok(appeler('get', '/plans-commerciaux'));
      // Sous-lot I-3d (commit de code 32be7488) : la réponse rend aussi le dernier mois arrêté, nul sans arrêté.
      assert.deepEqual(Object.keys(liste).sort(), ['attributions', 'commerciaux', 'dernierArrete', 'jour', 'plans', 'reglages']);
      assert.equal(liste.dernierArrete, null, 'aucun mois arrêté à l’installation');
      assert.equal(liste.jour, J(0), 'jour civil de la société (Europe/Paris)');
      // Sous-lot I-1c (#1080) : les réglages rendent aussi « commercial obligatoire pour signer un devis », activé à l'installation
      // (commercial-devis.test.mjs).
      assert.deepEqual(liste.reglages, { faitGenerateur: null, jourCoupure: null, commercialObligatoireDevis: true });
      assert.deepEqual([liste.plans, liste.attributions], [[], []]);
      const attendus = ['COM', 'COM-INACTIF', 'AD-COM', 'SA-COM'].map((cle) => ({ id: comptes[cle].id, name: comptes[cle].name, actif: cle !== 'COM-INACTIF' }));
      assert.deepEqual(liste.commerciaux.filter((c) => c.name.startsWith('TEST ')), [...attendus].sort((a, b) => (a.name < b.name ? -1 : 1)), 'commerciaux : rôle commercial, administrateur et super administrateur « aussi commercial », actifs ou non ; ni DC, ni AC, ni AD, ni SA');
    });

    // Règle commune des refus (CLAUDE.md : « refus métier testés » ; consigne : « pour chaque refus, […] la preuve que rien n'a été
    // écrit »). Joué sur l'installation, avant toute écriture admise. Écarte : un 500 ou un 200 sur un identifiant absent ; une
    // écriture faite avant le refus.
    test('refus sur une installation sans plan : plan, version ou attribution introuvables (404), commercial introuvable (400), sans aucune écriture', async () => {
      await horsDuPassageDeMinuit();
      const absent = randomUUID();
      await sansEcriture(() => appeler('patch', `/plans-commerciaux/${absent}`, { nom: 'TEST Plan absent' }), 404, REFUS.planIntrouvable, 'renommage d’un plan absent');
      await sansEcriture(() => appeler('post', `/plans-commerciaux/${absent}/versions`, { dateEffet: F(1), ...contenu() }), 404, REFUS.planIntrouvable, 'version d’un plan absent');
      await sansEcriture(() => appeler('delete', `/plans-commerciaux/${absent}/versions/${randomUUID()}`), 404, REFUS.planIntrouvable, 'suppression d’une version d’un plan absent');
      await sansEcriture(() => attribuer(absent, null, F(1)), 400, REFUS.commercialIntrouvable, 'attribution à un compte absent');
      await sansEcriture(() => appeler('delete', `/plans-commerciaux/attributions/${absent}`), 404, REFUS.attributionIntrouvable, 'suppression d’une attribution absente');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Droits (règle 10 du cadrage, validée le 27-12-2026 ; matrice cible : remuneration.consulter et remuneration.modifier)
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une lecture ouverte au commercial, à l'assistante technique ou au comptable (même avec l'accès financier) ; une
    // lecture refusée au directeur ou à l'administrateur ; une réponse qui changerait selon le lecteur ; une clé d'intégration
    // admise ; une route /api/v1.
    test('lecture des plans, attributions et réglages (GET /api/plans-commerciaux) : super administrateurs, administrateur, administrateur « aussi commercial » et directeur reçoivent la même réponse ; 403 aux autres types ; 401 sans session, avec un jeton invalide, par clé d’intégration ou pour un compte désactivé ; 404 sur /api/v1 ; sans écriture', async () => {
      await horsDuPassageDeMinuit();
      const plan = await creerPlan();
      await attribuerOk(comptes.COM.id, plan.id, F(1));
      const reference = (await sansEcriture(() => appeler('get', '/plans-commerciaux', undefined, sa()), 200, undefined, 'SA')).body;
      assert.ok(reference.plans.some((p) => p.id === plan.id) && reference.attributions.some((a) => a.plan?.id === plan.id), 'le plan et son attribution sont lus');
      for (const cle of LECTEURS) {
        const res = await sansEcriture(() => appeler('get', '/plans-commerciaux', undefined, auth(cle)), 200, undefined, cle);
        assert.deepEqual(res.body, reference, `${cle} : même réponse que le super administrateur`);
      }
      for (const cle of NON_ADMINISTRATION) {
        await sansEcriture(() => appeler('get', '/plans-commerciaux', undefined, auth(cle)), 403, REFUS.administration, cle);
      }
      await sansEcriture(() => appeler('get', '/plans-commerciaux', undefined, null), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => appeler('get', '/plans-commerciaux', undefined, entete(jwt.sign({ id: secours.id }, 'autre-secret'))), 401, REFUS.session, 'jeton signé d’un autre secret');
      const desactive = await creerCompte('ADMIN', 'AD-DESACTIVE', { actif: false });
      await sansEcriture(() => appeler('get', '/plans-commerciaux', undefined, desactive.auth), 401, REFUS.desactive, 'compte désactivé', 'COMPTE_DESACTIVE');
      const cle = await cleTousScopes();
      await sansEcriture(() => appeler('get', '/plans-commerciaux', undefined, entete(cle)), 401, REFUS.session, 'clé d’intégration');
      await sansEcriture(() => appeler('get', '/v1/plans-commerciaux', undefined, entete(cle)), 404, undefined, 'clé d’intégration sur /api/v1');
    });

    // Écarte : une écriture ouverte à l'administrateur, à l'administrateur « aussi commercial » ou au directeur, qui lisent
    // pourtant ; un commercial qui s'attribuerait un plan ; un refus qui laisserait une trace ; une clé d'intégration admise.
    // Chaque écriture vise des éléments réels, valides pour le super administrateur.
    test('écritures (création, renommage, version, suppression d’une version, attribution, suppression d’une attribution, réglages) : 403 « Accès réservé au super administrateur » à tous les autres types, lecteurs compris ; 401 sans session ou par clé ; 404 sur /api/v1 ; rien n’est écrit', async () => {
      await horsDuPassageDeMinuit();
      const plan = await creerPlanDuJour();
      const aVenir = versionDe(await nouvelleVersion(plan.id, F(6)), J(6));
      const cibleAttribution = await nouveauCommercial('COM écritures');
      const attribution = await attribuerOk(cibleAttribution.id, plan.id, F(3));
      const ecritures = [
        ['post', '/plans-commerciaux', { nom: nomPlan('Refusé'), version: { dateEffet: F(1), ...contenu() } }],
        ['patch', `/plans-commerciaux/${plan.id}`, { nom: nomPlan('Renommé'), actif: false }],
        ['post', `/plans-commerciaux/${plan.id}/versions`, { dateEffet: F(8), ...contenu() }],
        ['delete', `/plans-commerciaux/${plan.id}/versions/${aVenir.id}`, undefined],
        ['post', '/plans-commerciaux/attributions', { commercialId: cibleAttribution.id, planId: null, dateEffet: F(5) }],
        ['delete', `/plans-commerciaux/attributions/${attribution.id}`, undefined],
        ['put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: 20 }],
      ];
      for (const cle of NON_SUPER_ADMIN) {
        for (const [methode, chemin, corps] of ecritures) {
          await sansEcriture(() => appeler(methode, chemin, corps, auth(cle)), 403, REFUS.superAdmin, `${cle} : ${methode.toUpperCase()} ${chemin}`);
        }
      }
      // Le commercial ne s'attribue pas lui-même un plan.
      await sansEcriture(() => attribuer(comptes.COM.id, plan.id, F(4), auth('COM')), 403, REFUS.superAdmin, 'COM s’attribue un plan');
      const cle = await cleTousScopes();
      for (const [methode, chemin, corps] of ecritures) {
        await sansEcriture(() => appeler(methode, chemin, corps, null), 401, REFUS.authentification, `sans session : ${methode.toUpperCase()} ${chemin}`);
        await sansEcriture(() => appeler(methode, chemin, corps, entete(cle)), 401, REFUS.session, `clé : ${methode.toUpperCase()} ${chemin}`);
        await sansEcriture(() => appeler(methode, `/v1${chemin}`, corps, entete(cle)), 404, undefined, `clé sur /api/v1 : ${methode.toUpperCase()} ${chemin}`);
      }
      // Tout reste en place : plan actif, deux versions, attribution à venir.
      assert.deepEqual((await versionsEnBase(plan.id)).map(([d]) => d), [J(0), J(6)]);
      assert.deepEqual(await attributionsEnBase(cibleAttribution.id), [[J(3), plan.id]]);
      assert.equal((await sql.query(`SELECT "actif" FROM "PlanCommercial" WHERE "id" = $1`, [plan.id])).rows[0].actif, true);
      assert.deepEqual(await reglagesEnBase(), { f: null, j: null }, 'réglages inchangés');
    });

    // Règle 10 (« le commercial lit […] son plan en vigueur », écart déclaré à MODELE-DROITS-CIBLE l. 246). Écarte : « mon plan »
    // ouvert à un compte qui n'est pas commercial (administration comprise, qui lit pourtant tous les plans) ou au directeur
    // commercial ; refusé à l'administrateur ou au super administrateur « aussi commercial ».
    test('« mon plan » (GET /api/plans-commerciaux/mon-plan) : commercial, administrateur et super administrateur « aussi commercial » admis ; 403 « Accès réservé aux commerciaux. » aux autres types, super administrateur et directeur compris ; 401 sans session ou par clé ; sans écriture', async () => {
      for (const cle of ['COM', 'AD-COM', 'SA-COM']) {
        const res = await sansEcriture(() => appeler('get', '/plans-commerciaux/mon-plan', undefined, auth(cle)), 200, undefined, cle);
        // Sous-lot I-3d : la réponse rend aussi les réglages de la société (fait générateur et jour de coupure).
        assert.deepEqual(Object.keys(res.body).sort(), ['attribution', 'attributionsAVenir', 'jour', 'reglages', 'version', 'versionsAVenir'], `${cle} : clés de la réponse`);
      }
      for (const cle of ['SA', 'SA2', 'AD', 'DIR', 'DC', 'AC', 'AT', 'CT', 'RESP', 'TECH', 'CPT', 'CPT-FINANCE']) {
        await sansEcriture(() => appeler('get', '/plans-commerciaux/mon-plan', undefined, auth(cle)), 403, REFUS.pasCommercial, cle);
      }
      await sansEcriture(() => appeler('get', '/plans-commerciaux/mon-plan', undefined, null), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => appeler('get', '/plans-commerciaux/mon-plan', undefined, comptes['COM-INACTIF'].auth), 401, REFUS.desactive, 'commercial désactivé', 'COMPTE_DESACTIVE');
      const cle = await cleTousScopes();
      await sansEcriture(() => appeler('get', '/plans-commerciaux/mon-plan', undefined, entete(cle)), 401, REFUS.session, 'clé d’intégration');
      await sansEcriture(() => appeler('get', '/v1/plans-commerciaux/mon-plan', undefined, entete(cle)), 404, undefined, 'clé d’intégration sur /api/v1');
    });

    // Règle 10 et Q-I-1 C : le commercial lit son plan en vigueur et ses changements à venir, rien de ceux des autres. Écarte : la
    // version la plus ancienne ou la plus récente au lieu de celle en vigueur ; une attribution à venir prise pour l'attribution en
    // vigueur ; les versions d'un plan qui ne le concerne pas ; les attributions d'un autre commercial.
    test('« mon plan » : attribution et version en vigueur au jour de la société, attributions et versions à venir du commercial seul ; retrait en vigueur : aucun plan ; sans attribution : tout vide', async () => {
      await horsDuPassageDeMinuit();
      const com = await nouveauCommercial('COM mon plan');
      const autre = await nouveauCommercial('COM autre');
      const P = await creerPlanDuJour({ nom: nomPlan('P'), corps: contenu({ primeObjectifCa: '11' }) });
      await nouvelleVersion(P.id, F(10), contenu({ primeObjectifCa: '12' }));
      const Q = await creerPlan({ nom: nomPlan('Q'), dateEffet: F(3), corps: contenu({ primeObjectifCa: '21' }) });
      await nouvelleVersion(Q.id, F(20), contenu({ primeObjectifCa: '22' }));
      const R = await creerPlanDuJour({ nom: nomPlan('R') });
      await nouvelleVersion(R.id, F(4));
      await attribuerDuJour(com.id, P.id);
      await attribuerOk(com.id, Q.id, F(5));
      await attribuerDuJour(autre.id, R.id);
      await attribuerOk(autre.id, null, F(7));
      const moi = await ok(appeler('get', '/plans-commerciaux/mon-plan', undefined, com.auth));
      assert.equal(moi.jour, J(0));
      assert.deepEqual(moi.attribution, { dateEffet: J(0), plan: { id: P.id, nom: P.nom } });
      assert.equal(moi.version?.planId, P.id);
      assert.deepEqual([moi.version.dateEffet, moi.version.primeObjectifCa], [J(0), 11], 'version de P en vigueur aujourd’hui, et non celle du J+10');
      assert.deepEqual({ ...moi.version, id: undefined, createdAt: undefined, planId: undefined, dateEffet: undefined }, { ...CONTENU_LU, primeObjectifCa: 11, id: undefined, createdAt: undefined, planId: undefined, dateEffet: undefined }, 'contenu complet de la version en vigueur');
      assert.deepEqual(moi.attributionsAVenir, [{ dateEffet: J(5), plan: { id: Q.id, nom: Q.nom } }]);
      assert.deepEqual(moi.versionsAVenir.map((v) => [v.planId, v.dateEffet, v.primeObjectifCa]), [[Q.id, J(3), 21], [P.id, J(10), 12], [Q.id, J(20), 22]], 'versions à venir de P et de Q, dans l’ordre des dates ; aucune de R');
      // Retrait en vigueur : attribution sans plan du jour, posée sur une attribution de la veille (mode réplica, les deux).
      const retire = await nouveauCommercial('COM retiré');
      await poserAttributionPassee(retire.id, P.id, J(-1));
      await poserAttributionPassee(retire.id, null, J(0));
      // Sous-lot I-3d : réglages de la société rendus tels qu'enregistrés, vides à ce point du fichier (installation).
      assert.deepEqual(await ok(appeler('get', '/plans-commerciaux/mon-plan', undefined, retire.auth)), { jour: J(0), reglages: { faitGenerateur: null, jourCoupure: null }, attribution: { dateEffet: J(0), plan: null }, version: null, attributionsAVenir: [], versionsAVenir: [] });
      // Attribution de la veille, version de l'avant-veille remplacée aujourd'hui : la version d'aujourd'hui est en vigueur.
      const veille = await nouveauCommercial('COM veille');
      const S = await creerPlanDuJour({ nom: nomPlan('S'), corps: contenu({ primeObjectifCa: '31' }) });
      await poserVersionPassee(S.id, J(-3));
      await poserAttributionPassee(veille.id, S.id, J(-1));
      const lu = await ok(appeler('get', '/plans-commerciaux/mon-plan', undefined, veille.auth));
      assert.deepEqual([lu.attribution, lu.version?.dateEffet, lu.version?.primeObjectifCa], [{ dateEffet: J(-1), plan: { id: S.id, nom: S.nom } }, J(0), 31]);
      // Sans attribution.
      assert.deepEqual(await ok(appeler('get', '/plans-commerciaux/mon-plan', undefined, (await nouveauCommercial('COM sans plan')).auth)), { jour: J(0), reglages: { faitGenerateur: null, jourCoupure: null }, attribution: null, version: null, attributionsAVenir: [], versionsAVenir: [] });
    });

    // Montants lus par le commercial (audit des montants de #1081) : la version en vigueur rendue est celle de son plan en vigueur,
    // et non la plus récente des versions déjà en vigueur de tous les plans lus avec lui. Ici, le plan attribué à une date à venir
    // (Q) a une version du jour, plus récente que celle, de l'avant-veille, du plan en vigueur (P). Écarte : le filtre par plan
    // oublié (la version du jour de Q, prime 51, rendue pour celle de P, sans montant), qui ferait lire au commercial les
    // objectifs et les primes d'un plan qu'il n'a pas encore.
    test('« mon plan » : la version en vigueur est celle du plan en vigueur, même quand le plan attribué à une date à venir a une version plus récente déjà en vigueur', async () => {
      await horsDuPassageDeMinuit();
      const com = await nouveauCommercial('COM deux plans');
      const P = await creerPlan({ nom: nomPlan('P ancien'), dateEffet: F(2), corps: contenu({ primeObjectifCa: '41' }) });
      await poserVersionPassee(P.id, J(-2));
      const Q = await creerPlanDuJour({ nom: nomPlan('Q récent'), corps: contenu({ primeObjectifCa: '51' }) });
      await attribuerDuJour(com.id, P.id);
      await attribuerOk(com.id, Q.id, F(5));
      const moi = await ok(appeler('get', '/plans-commerciaux/mon-plan', undefined, com.auth));
      assert.deepEqual(moi.attribution, { dateEffet: J(0), plan: { id: P.id, nom: P.nom } });
      assert.deepEqual(
        [moi.version?.planId, moi.version?.dateEffet, moi.version?.baremeStandard, moi.version?.objectifCaMensuel, moi.version?.primeObjectifCa],
        [P.id, J(-2), [], 0, 0],
        'version de P de l’avant-veille, et non celle du jour de Q',
      );
      assert.deepEqual(moi.versionsAVenir.map((v) => [v.planId, v.dateEffet, v.primeObjectifCa]), [[P.id, J(2), 41]]);
      assert.deepEqual(moi.attributionsAVenir, [{ dateEffet: J(5), plan: { id: Q.id, nom: Q.nom } }]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Plans : création (Q-I-1 C : structure des règles actuelles, première version datée)
    // ------------------------------------------------------------------------------------------------------------------

    // Montants : écarte une virgule décimale refusée ou lue comme un entier (1500,50 → 1500 ou 150050), un arrondi à l'euro ou au
    // dixième (1234,56 → 1235 ou 1234,6 ; 0,07 → 0 ou 0,1), un dépassement de la colonne arrondi à 10 000 000 000 (9 999 999 999,99),
    // un montant absent lu null ou refusé (prime de suivi : 0,00), un barème trié autrement que par plafond croissant.
    test('création d’un plan : 201, nom sans les espaces de bord, actif, première version au jour dit avec ses barèmes et ses montants relus exactement en base ; journal REMUNERATION CREATION exact ; date d’effet à venir admise au format AAAA-MM-JJ', async () => {
      await horsDuPassageDeMinuit();
      const nom = nomPlan('Création');
      const avantJournal = await idsJournal();
      const { res, tables } = await ecritureAdmise(() => appeler('post', '/plans-commerciaux', { nom: `   ${nom}  `, version: { dateEffet: F(1), ...contenu() } }), 201, 'création');
      const plan = res.body;
      assert.deepEqual(Object.keys(plan).sort(), ['actif', 'createdAt', 'id', 'nom', 'versions']);
      assert.deepEqual([plan.nom, plan.actif, plan.versions.length], [nom, true, 1]);
      const [version] = plan.versions;
      assert.deepEqual({ ...version, id: undefined, createdAt: undefined }, { ...CONTENU_LU, dateEffet: J(1), id: undefined, createdAt: undefined });
      assert.deepEqual(tables, ['JournalAdministration', 'PlanCommercial', 'VersionPlanCommercial']);
      const ligne = (await sql.query(`SELECT "nom", "actif", "createdById" FROM "PlanCommercial" WHERE "id" = $1`, [plan.id])).rows[0];
      assert.deepEqual(ligne, { nom, actif: true, createdById: secours.id });
      const enBase = await ligneVersion(version.id);
      assert.deepEqual({ planId: enBase.planId, dateEffet: enBase.dateEffet, ca: enBase.ca, primeCa: enBase.primeCa, marge: enBase.marge, primeMarge: enBase.primeMarge, suivi: enBase.suivi, auteur: enBase.createdById },
        { planId: plan.id, dateEffet: J(1), ...CONTENU_EN_BASE, auteur: secours.id });
      assert.deepEqual([enBase.baremeStandard, enBase.baremeReduit], [BAREME_STANDARD_LU, [{ plafond: null, taux: 0.5 }]], 'barèmes en base au format d’écriture (plafond null pour la dernière tranche)');
      const { dateEffet: _d, ...contenuJournal } = { dateEffet: J(1), ...CONTENU_LU };
      assert.deepEqual(await nouvellesEntrees(avantJournal), [{
        domaine: 'REGLAGES', type: 'REMUNERATION', action: 'CREATION', cibleId: plan.id, cibleLibelle: nom, avant: null,
        apres: { plan: nom, dateEffet: J(1), ...contenuJournal },
        detail: `Plan commercial « ${nom} » créé, première version en vigueur à partir du ${F(1)}.`, auteurId: secours.id, concerneSuperAdmin: false,
      }]);
      // Date à venir au format des champs natifs (AAAA-MM-JJ) ; barème réduit vide (aucune commission réduite) et montants absents à 0.
      const avenir = await ok(appeler('post', '/plans-commerciaux', { nom: nomPlan('À venir'), version: { dateEffet: J(9), baremeStandard: [], baremeReduit: [] } }), 201);
      assert.deepEqual({ ...avenir.versions[0], id: undefined, createdAt: undefined }, {
        dateEffet: J(9), baremeStandard: [], baremeReduit: [], objectifCaMensuel: 0, primeObjectifCa: 0, objectifMargeMensuel: 0, primeObjectifMarge: 0, primeSuiviAdministratif: 0, ...SANS_RECURRENTES, id: undefined, createdAt: undefined,
      });
      // Nom de 80 caractères exactement : admis.
      const long = `TEST ${'é'.repeat(75)}`;
      assert.equal(long.length, 80);
      assert.equal((await creerPlan({ nom: long })).nom, long);
    });

    // Écarte : un nom vide, blanc ou trop long admis ; une date d'effet lue malgré un format invalide (date-heure, barres, jour
    // inexistant, nombre) ; une date d'hier admise (rétroactivité, A5), ou du jour (Q-I-15) ; un barème incohérent admis (règles des
    // réglages actuels) ;
    // un montant négatif, à trois décimales, de onze chiffres ou en notation scientifique admis ; un homonyme à la casse ou aux
    // espaces près (majuscule accentuée comprise) admis.
    test('création refusée sans écriture : nom absent, blanc ou de 81 caractères (400) ; date d’effet absente ou mal formée (400) ; date du jour ou passée (400) ; barème ou montant invalide (400, message des réglages de rémunération) ; homonyme à la casse et aux espaces près (409)', async () => {
      await horsDuPassageDeMinuit();
      const creer = (corps) => appeler('post', '/plans-commerciaux', corps);
      const valide = (extra = {}) => ({ nom: nomPlan('Refus'), version: { dateEffet: F(1), ...contenu() }, ...extra });
      for (const nom of [undefined, '', '    ', 12, `TEST ${'x'.repeat(76)}`]) {
        await sansEcriture(() => creer(valide({ nom })), 400, REFUS.nom, `nom ${JSON.stringify(nom)}`);
      }
      await sansEcriture(() => creer({ nom: nomPlan('Sans version') }), 400, REFUS.dateEffet, 'version absente');
      for (const dateEffet of [undefined, '', '2027-02-30', '31-02-2027', `${J(1)}T00:00:00Z`, `${J(1)}T10:00`, fr(J(1)).replaceAll('-', '/'), 20270101, ' ']) {
        await sansEcriture(() => creer(valide({ version: { ...contenu(), dateEffet } })), 400, REFUS.dateEffet, `date ${JSON.stringify(dateEffet)}`);
      }
      await sansEcriture(() => creer(valide({ version: { ...contenu(), dateEffet: F(0) } })), 400, REFUS.versionPassee, 'date du jour');
      await sansEcriture(() => creer(valide({ version: { ...contenu(), dateEffet: F(-1) } })), 400, REFUS.versionPassee, 'date d’hier');
      await sansEcriture(() => creer(valide({ version: { ...contenu(), dateEffet: J(-1) } })), 400, REFUS.versionPassee, 'date d’hier en AAAA-MM-JJ');
      const contenus = [
        [{ baremeStandard: undefined }, 'Barème standard : un tableau de tranches est attendu.'],
        [{ baremeReduit: undefined }, 'Barème réduit : un tableau de tranches est attendu.'],
        [{ baremeStandard: [{ plafond: null, taux: '100,01' }] }, 'Barème standard, tranche 1 : le taux doit être compris entre 0 et 100, deux décimales au plus.'],
        [{ baremeStandard: [{ plafond: 1000, taux: '' }] }, 'Barème standard, tranche 1 : le taux doit être compris entre 0 et 100, deux décimales au plus.'],
        [{ baremeReduit: [{ plafond: null, taux: 1 }, { plafond: null, taux: 2 }] }, 'Barème réduit : une seule tranche peut être sans plafond, et ce doit être la dernière.'],
        [{ baremeStandard: [{ plafond: 5000, taux: 1 }, { plafond: 5000, taux: 2 }] }, 'Barème standard : les plafonds doivent être strictement croissants.'],
        // Audit des montants de #739, repris du test T1 d'api.test.mjs : depuis le retrait des anciennes règles générales (lot (i),
        // migration 20261229080000), le refus « 20 tranches au maximum » (validerBareme) n'est plus éprouvé que sur les versions des
        // plans. 21 tranches aux plafonds croissants, la dernière sans plafond, taux valides : seule la limite du nombre refuse ;
        // 20 tranches de même forme sont admises (témoin, plus bas). Lectures écartées : aucune limite ; une limite à 21 ; le refus
        // resté une erreur ordinaire (500 « Création du plan commercial impossible. »).
        [{ baremeReduit: Array.from({ length: 21 }, (_, i) => ({ plafond: i === 20 ? null : (i + 1) * 1000, taux: 10 })) }, 'Barème réduit : 20 tranches au maximum.'],
        [{ objectifCaMensuel: '-1' }, 'Objectif de CA mensuel : montant invalide.'],
        [{ primeObjectifCa: '1,005' }, 'Prime d’objectif de CA : montant invalide.'],
        [{ objectifMargeMensuel: '12345678901' }, 'Objectif de marge mensuel : montant invalide.'],
        [{ primeObjectifMarge: '1e3' }, 'Prime d’objectif de marge : montant invalide.'],
        [{ primeSuiviAdministratif: 'cent' }, 'Prime de suivi administratif : montant invalide.'],
      ];
      for (const [extra, message] of contenus) {
        await sansEcriture(() => creer(valide({ version: { dateEffet: F(1), ...contenu(), ...extra } })), 400, message, `contenu ${JSON.stringify(extra)}`);
      }
      // Témoin de la limite : 20 tranches de même forme admises, relues telles quelles.
      const vingt = Array.from({ length: 20 }, (_, i) => ({ plafond: i === 19 ? null : (i + 1) * 1000, taux: 10 }));
      const admis = await creerPlan({ corps: contenu({ baremeReduit: vingt }) });
      assert.deepEqual(admis.versions.map((v) => v.baremeReduit), [vingt], '20 tranches admises');
      const existant = await creerPlan({ nom: `TEST Plan Été ${suffixe()}` });
      for (const homonyme of [existant.nom, `  ${existant.nom.toLowerCase()} `, existant.nom.toUpperCase()]) {
        await sansEcriture(() => creer(valide({ nom: homonyme })), 409, REFUS.nomPris, `homonyme « ${homonyme} »`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Plans : renommage, désactivation et réactivation
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : un journal muet ou écrit sans changement ; une action DESACTIVATION écrite pour un renommage ; un homonyme admis au
    // renommage ; un plan renommé vers son propre nom en autre casse refusé ; un drapeau d'activation lu sur « false » ou 0.
    test('renommage et activation d’un plan : journal MODIFICATION, DESACTIVATION ou REACTIVATION des seuls champs changés, rien sans changement ; refus sans écriture : nom invalide (400), drapeau non booléen (400), homonyme (409), plan absent (404)', async () => {
      await horsDuPassageDeMinuit();
      const plan = await creerPlan();
      const autre = await creerPlan();
      const changer = (corps, id = plan.id) => appeler('patch', `/plans-commerciaux/${id}`, corps);
      let avant = await idsJournal();
      const nouveauNom = nomPlan('Renommé');
      const renomme = await ok(changer({ nom: ` ${nouveauNom} ` }));
      assert.deepEqual([renomme.id, renomme.nom, renomme.actif, renomme.versions.length], [plan.id, nouveauNom, true, 1]);
      assert.deepEqual(await nouvellesEntrees(avant), [{ domaine: 'REGLAGES', type: 'REMUNERATION', action: 'MODIFICATION', cibleId: plan.id, cibleLibelle: nouveauNom, avant: { nom: plan.nom }, apres: { nom: nouveauNom }, detail: null, auteurId: secours.id, concerneSuperAdmin: false }]);
      // Même nom, autre casse : son propre nom n'est pas un homonyme.
      avant = await idsJournal();
      await ok(changer({ nom: nouveauNom.toUpperCase() }));
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.action, e.avant, e.apres]), [['MODIFICATION', { nom: nouveauNom }, { nom: nouveauNom.toUpperCase() }]]);
      // Sans changement : 200, aucune entrée.
      avant = await idsJournal();
      await ok(changer({ nom: nouveauNom.toUpperCase(), actif: true }));
      await ok(changer({}));
      assert.deepEqual(await nouvellesEntrees(avant), [], 'aucune entrée sans changement');
      // Désactivation, réactivation, puis les deux champs ensemble.
      avant = await idsJournal();
      assert.equal((await ok(changer({ actif: false }))).actif, false);
      assert.equal((await ok(changer({ actif: true }))).actif, true);
      const dernierNom = nomPlan('Désactivé et renommé');
      await ok(changer({ nom: dernierNom, actif: false }));
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.action, e.cibleLibelle, e.avant, e.apres]), [
        ['DESACTIVATION', nouveauNom.toUpperCase(), { actif: true }, { actif: false }],
        ['REACTIVATION', nouveauNom.toUpperCase(), { actif: false }, { actif: true }],
        ['MODIFICATION', dernierNom, { nom: nouveauNom.toUpperCase(), actif: true }, { nom: dernierNom, actif: false }],
      ]);
      assert.equal((await sql.query(`SELECT "actif" FROM "PlanCommercial" WHERE "id" = $1`, [plan.id])).rows[0].actif, false);
      // Refus.
      for (const nom of ['', '   ', `TEST ${'y'.repeat(76)}`, null]) await sansEcriture(() => changer({ nom }), 400, REFUS.nom, `nom ${JSON.stringify(nom)}`);
      for (const actif of ['false', 'true', 0, 1, null]) await sansEcriture(() => changer({ actif }), 400, REFUS.activation, `actif ${JSON.stringify(actif)}`);
      await sansEcriture(() => changer({ nom: ` ${autre.nom.toLowerCase()}` }), 409, REFUS.nomPris, 'homonyme d’un autre plan');
      await sansEcriture(() => changer({ nom: nomPlan('Absent') }, randomUUID()), 404, REFUS.planIntrouvable, 'plan absent');
    });

    // Lecture retenue de la consigne : « refus de désactiver un plan attribué aujourd'hui ou à venir ». Écarte : un contrôle qui ne
    // verrait que les attributions à venir, ou que celles d'aujourd'hui ; un plan tenu pour attribué alors que son attribution
    // passée est remplacée ; un plan désactivé encore attribuable ou versionnable.
    test('désactivation d’un plan refusée (409, sans écriture) tant qu’un commercial l’a aujourd’hui (attribution du jour ou de la veille encore en vigueur) ou l’aura à une date à venir ; admise quand son attribution passée est remplacée ; un plan désactivé ne reçoit ni version (409) ni attribution (400)', async () => {
      await horsDuPassageDeMinuit();
      const desactiver = (id) => appeler('patch', `/plans-commerciaux/${id}`, { actif: false });
      // Attribué aujourd'hui (attribution du jour enregistrée avant le sous-lot I-2a-1).
      const duJour = await creerPlanDuJour();
      await attribuerDuJour((await nouveauCommercial()).id, duJour.id);
      await sansEcriture(() => desactiver(duJour.id), 409, REFUS.planAttribue, 'attribué aujourd’hui');
      // Attribué hier, toujours en vigueur (et retiré à une date à venir : il l'a encore aujourd'hui).
      const veille = await creerPlanDuJour();
      const comVeille = await nouveauCommercial();
      await poserAttributionPassee(comVeille.id, veille.id, J(-1));
      await attribuerOk(comVeille.id, null, F(4));
      await sansEcriture(() => desactiver(veille.id), 409, REFUS.planAttribue, 'attribué hier, en vigueur');
      // Attribué à une date à venir seulement.
      const futur = await creerPlan();
      await attribuerOk((await nouveauCommercial()).id, futur.id, F(2));
      await sansEcriture(() => desactiver(futur.id), 409, REFUS.planAttribue, 'attribué à venir');
      // Attribué hier, remplacé aujourd'hui par un autre plan : plus attribué.
      const remplace = await creerPlanDuJour();
      const comRemplace = await nouveauCommercial();
      await poserAttributionPassee(comRemplace.id, remplace.id, J(-1));
      await attribuerDuJour(comRemplace.id, duJour.id);
      assert.equal((await ok(desactiver(remplace.id))).actif, false, 'attribution passée remplacée : désactivation admise');
      // Plan désactivé : ni version ni attribution.
      await sansEcriture(() => appeler('post', `/plans-commerciaux/${remplace.id}/versions`, { dateEffet: F(3), ...contenu() }), 409, REFUS.planDesactive, 'version d’un plan désactivé');
      const comPlanDesactive = await nouveauCommercial();
      await sansEcriture(() => attribuer(comPlanDesactive.id, remplace.id, F(1)), 400, REFUS.planDesactive, 'attribution d’un plan désactivé');
      // Réactivé : de nouveau attribuable.
      await ok(appeler('patch', `/plans-commerciaux/${remplace.id}`, { actif: true }));
      await attribuerOk((await nouveauCommercial()).id, remplace.id, F(1));
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Versions (Q-I-1 C, lecture retenue : le jour même ou plus tard, au plus tôt le lendemain depuis le sous-lot I-2a-1 (Q-I-15) ;
    // une version future s'annule avant sa date ; les versions passées ne changent plus)
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une version d'hier ou du jour admise ; deux versions le même jour ; une version qui modifierait la précédente au lieu
    // de s'ajouter ; un plan absent ou désactivé admis ; un journal muet.
    test('nouvelle version d’un plan : 201, versions dans l’ordre des dates, la précédente inchangée en base ; journal VERSION_PLAN exact ; refus sans écriture : date du jour ou passée (400), même jour (409), plan absent (404), plan désactivé (409), contenu ou date invalide (400)', async () => {
      await horsDuPassageDeMinuit();
      const plan = await creerPlan({ dateEffet: F(2) });
      const premiere = await ligneVersion(plan.versions[0].id);
      const avant = await idsJournal();
      const corps = contenu({ primeSuiviAdministratif: '45,10', objectifCaMensuel: 30000 });
      const { res, tables } = await ecritureAdmise(() => appeler('post', `/plans-commerciaux/${plan.id}/versions`, { dateEffet: F(7), ...corps }), 201, 'version à J+7');
      assert.deepEqual(tables, ['JournalAdministration', 'VersionPlanCommercial']);
      assert.deepEqual(res.body.versions.map((v) => [v.dateEffet, v.objectifCaMensuel, v.primeSuiviAdministratif]), [[J(2), 9999999999.99, 0], [J(7), 30000, 45.1]]);
      const seconde = versionDe(res.body, J(7));
      assert.deepEqual([(await ligneVersion(seconde.id)).suivi, (await ligneVersion(seconde.id)).ca], ['45.10', '30000.00'], 'montants de la nouvelle version au centime');
      assert.deepEqual(await ligneVersion(plan.versions[0].id), premiere, 'la première version n’a pas changé');
      assert.deepEqual(await nouvellesEntrees(avant), [{
        domaine: 'REGLAGES', type: 'REMUNERATION', action: 'VERSION_PLAN', cibleId: plan.id, cibleLibelle: plan.nom, avant: null,
        apres: { dateEffet: J(7), ...CONTENU_LU, objectifCaMensuel: 30000, primeSuiviAdministratif: 45.1 },
        detail: `Nouvelle version du plan commercial « ${plan.nom} », en vigueur à partir du ${F(7)}.`, auteurId: secours.id, concerneSuperAdmin: false,
      }]);
      // Le lendemain : admis (avant la première version du plan, qui prend effet après-demain) ; le jour même : refusé (Q-I-15).
      const lendemain = await nouvelleVersion(plan.id, F(1));
      assert.deepEqual(lendemain.versions.map((v) => v.dateEffet), [J(1), J(2), J(7)]);
      const versionner = (extra, id = plan.id) => appeler('post', `/plans-commerciaux/${id}/versions`, { dateEffet: F(12), ...contenu(), ...extra });
      await sansEcriture(() => versionner({ dateEffet: F(0) }), 400, REFUS.versionPassee, 'le jour même');
      await sansEcriture(() => versionner({ dateEffet: F(-1) }), 400, REFUS.versionPassee, 'date d’hier');
      await sansEcriture(() => versionner({ dateEffet: F(7) }), 409, REFUS.versionMemeJour, 'même jour qu’une version existante');
      await sansEcriture(() => versionner({ dateEffet: J(2) }), 409, REFUS.versionMemeJour, 'même jour, au format AAAA-MM-JJ');
      await sansEcriture(() => versionner({}, randomUUID()), 404, REFUS.planIntrouvable, 'plan absent');
      await sansEcriture(() => versionner({ dateEffet: '32-01-2027' }), 400, REFUS.dateEffet, 'date invalide');
      await sansEcriture(() => versionner({ baremeStandard: 'tranches' }), 400, 'Barème standard : un tableau de tranches est attendu.', 'barème invalide');
      await sansEcriture(() => versionner({ primeObjectifMarge: -5 }), 400, 'Prime d’objectif de marge : montant invalide.', 'montant négatif');
      const desactive = await creerPlan();
      await ok(appeler('patch', `/plans-commerciaux/${desactive.id}`, { actif: false }));
      await sansEcriture(() => versionner({}, desactive.id), 409, REFUS.planDesactive, 'plan désactivé');
    });

    // Copie figée : une version déjà créée ne bouge plus quand le plan change de nom ou d'état, qu'une autre version s'y ajoute
    // ou que le libellé du barème réduit change (seul réglage restant de PUT /api/parametres/remuneration depuis le retrait des
    // anciennes règles générales, lot (i), migration 20261229080000), d'anciens barèmes, objectifs et primes envoyés avec lui
    // étant ignorés. Écarte : une version qui relirait les réglages généraux ou serait réécrite par une écriture du plan ou des
    // réglages ; un ancien champ envoyé aux réglages qui atteindrait une version.
    test('une version déjà créée reste telle quelle : renommage, nouvelle version, désactivation puis réactivation du plan, libellé du barème réduit changé avec d’anciens barèmes et montants envoyés (ignorés) ne modifient aucun de ses champs', async () => {
      await horsDuPassageDeMinuit();
      const plan = await creerPlanDuJour();
      const id = plan.versions[0].id;
      const figee = await ligneVersion(id);
      await ok(appeler('patch', `/plans-commerciaux/${plan.id}`, { nom: nomPlan('Figé') }));
      await nouvelleVersion(plan.id, F(2), contenu({ objectifCaMensuel: 1, primeObjectifCa: 2 }));
      await ok(appeler('patch', `/plans-commerciaux/${plan.id}`, { actif: false }));
      await ok(appeler('patch', `/plans-commerciaux/${plan.id}`, { actif: true }));
      const libelle = `TEST Réduit ${suffixe()}`;
      assert.deepEqual(await ok(appeler('put', '/parametres/remuneration', { libelleBaremeReduit: libelle, baremeStandard: [{ plafond: null, taux: 50 }], baremeReduit: [], objectifCaMensuel: 1, primeObjectifCa: 1, objectifMargeMensuel: 1, primeObjectifMarge: 1, primeSuiviAdministratif: 1 })), { libelleBaremeReduit: libelle });
      assert.deepEqual(await ligneVersion(id), figee);
      const lu = (await ok(appeler('get', '/plans-commerciaux'))).plans.find((p) => p.id === plan.id);
      assert.deepEqual({ ...versionDe(lu, J(0)), id: undefined, createdAt: undefined }, { ...CONTENU_LU, dateEffet: J(0), id: undefined, createdAt: undefined });
    });

    // Écarte : une version en vigueur supprimée ; la première version d'un plan supprimée (le plan n'aurait plus de version à sa
    // date) ; une version d'un autre plan atteinte par l'identifiant de chemin ; un journal muet.
    test('suppression d’une version à venir : 200, plan relu sans elle ; journal SUPPRESSION exact ; refus sans écriture : version en vigueur (409), première version à venir (409), version d’un autre plan ou absente (404), plan absent (404)', async () => {
      await horsDuPassageDeMinuit();
      const plan = await creerPlanDuJour();
      const aVenir = versionDe(await nouvelleVersion(plan.id, F(5), contenu({ primeObjectifCa: '7,77' })), J(5));
      const supprimer = (versionId, planId = plan.id) => appeler('delete', `/plans-commerciaux/${planId}/versions/${versionId}`);
      const avant = await idsJournal();
      const { res, tables } = await ecritureAdmise(() => supprimer(aVenir.id), 200, 'version à venir');
      assert.deepEqual(tables, ['JournalAdministration', 'VersionPlanCommercial']);
      assert.deepEqual(res.body.versions.map((v) => v.dateEffet), [J(0)]);
      assert.deepEqual(await versionsEnBase(plan.id), [[J(0), plan.versions[0].id]]);
      const { dateEffet: _d, ...reste } = { dateEffet: J(5), ...CONTENU_LU, primeObjectifCa: 7.77 };
      assert.deepEqual(await nouvellesEntrees(avant), [{
        domaine: 'REGLAGES', type: 'REMUNERATION', action: 'SUPPRESSION', cibleId: plan.id, cibleLibelle: plan.nom,
        avant: { dateEffet: J(5), ...reste }, apres: null,
        detail: `Version à venir du plan commercial « ${plan.nom} » supprimée (elle devait prendre effet le ${F(5)}).`, auteurId: secours.id, concerneSuperAdmin: false,
      }]);
      // Version en vigueur (la première, du jour) : refus avant celui de la première version.
      await sansEcriture(() => supprimer(plan.versions[0].id), 409, REFUS.versionSuppression, 'version en vigueur');
      // Version en vigueur qui n'est pas la première (première posée l'avant-veille).
      const ancien = await creerPlanDuJour();
      await poserVersionPassee(ancien.id, J(-2));
      await sansEcriture(() => supprimer(ancien.versions[0].id, ancien.id), 409, REFUS.versionSuppression, 'version du jour, non première');
      // Première version, à venir.
      const futur = await creerPlan({ dateEffet: F(4) });
      await sansEcriture(() => supprimer(futur.versions[0].id, futur.id), 409, REFUS.premiereVersion, 'première version à venir');
      // Version d'un autre plan, version absente, plan absent.
      await sansEcriture(() => supprimer(futur.versions[0].id), 404, REFUS.versionIntrouvable, 'version d’un autre plan');
      await sansEcriture(() => supprimer(randomUUID()), 404, REFUS.versionIntrouvable, 'version absente');
      await sansEcriture(() => supprimer(futur.versions[0].id, randomUUID()), 404, REFUS.planIntrouvable, 'plan absent');
      // La seconde version à venir d'un plan qui commence à venir se supprime.
      const deux = await nouvelleVersion(futur.id, F(9));
      await ok(supprimer(versionDe(deux, J(9)).id, futur.id));
      assert.deepEqual((await versionsEnBase(futur.id)).map(([d]) => d), [J(4)]);
    });

    // Audit de cohérence de #1081, R1 (planDuCompte de routes.ts ; choix par défaut, le plus restrictif, à confirmer : règle 5 de la
    // méthode) : une nouvelle version, ou la suppression d'une version à venir, change la rémunération de qui a le plan ; elle est
    // refusée à celui qui l'a, aujourd'hui ou à une date à venir, comme l'attribution à soi-même (cadrage I-1 : « refusée à
    // soi-même »). Le super administrateur « aussi commercial » saCom a eu R (avant-veille), a P en vigueur (attribution du jour) et
    // aura Q (J+5) ; il n'a jamais eu Z. Un second, saCom2, a R en vigueur par une attribution de la veille. Écarte : la garde
    // absente de la création ou de la suppression ; une garde qui ne regarderait que le plan en vigueur (Q admis) ou que les
    // attributions à venir (P admis) ; une garde qui retiendrait toute attribution, passée comprise, ou le plan en vigueur la veille
    // au lieu du jour (R refusé à saCom) ; une garde qui ne retiendrait que l'attribution du jour même (R admis à saCom2) ; une garde
    // sur les attributions de tous les comptes (R refusé à saCom, P et Q refusés à SA2) ; une garde qui refuserait tout plan au
    // super administrateur « aussi commercial » (Z refusé) ; un refus qui écrirait ou journaliserait quoi que ce soit.
    test('versions d’un plan refusées (403, sans écriture ni journal) au super administrateur « aussi commercial » qui a ce plan, en vigueur aujourd’hui ou par une attribution à venir : ni nouvelle version, ni suppression d’une version à venir ; admises par un autre super administrateur, et au même compte pour un plan qu’il n’a plus ou n’a jamais eu', async () => {
      await horsDuPassageDeMinuit();
      const saCom = await creerCompte('SUPERADMIN', 'SA-COM versions', { estCommercial: true });
      const saCom2 = await creerCompte('SUPERADMIN', 'SA-COM versions veille', { estCommercial: true });
      const P = await creerPlanDuJour({ nom: nomPlan('P versions soi') });
      const Q = await creerPlanDuJour({ nom: nomPlan('Q versions soi') });
      const R = await creerPlanDuJour({ nom: nomPlan('R versions soi') });
      const Z = await creerPlanDuJour({ nom: nomPlan('Z versions soi') });
      await poserVersionPassee(R.id, J(-3));
      const vP = versionDe(await nouvelleVersion(P.id, F(6)), J(6));
      const vQ = versionDe(await nouvelleVersion(Q.id, F(7)), J(7));
      // saCom : R l'avant-veille et P aujourd'hui (mode réplica), Q à J+5, attribué par le compte de secours.
      await poserAttributionPassee(saCom.id, R.id, J(-2));
      await attribuerDuJour(saCom.id, P.id);
      await attribuerOk(saCom.id, Q.id, F(5));
      // saCom2 : R en vigueur depuis la veille (mode réplica).
      await poserAttributionPassee(saCom2.id, R.id, J(-1));
      assert.deepEqual([await attributionsEnBase(saCom.id), await attributionsEnBase(saCom2.id)], [[[J(-2), R.id], [J(0), P.id], [J(5), Q.id]], [[J(-1), R.id]]]);
      const versionner = (planId, dateEffet, en) => appeler('post', `/plans-commerciaux/${planId}/versions`, { dateEffet, ...contenu() }, en);
      const supprimer = (planId, versionId, en) => appeler('delete', `/plans-commerciaux/${planId}/versions/${versionId}`, undefined, en);

      // Refus à saCom : P (en vigueur aujourd'hui) et Q (attribué à J+5), en création comme en suppression d'une version à venir.
      await sansEcriture(() => versionner(P.id, F(8), saCom.auth), 403, REFUS.versionSoi, 'saCom : nouvelle version de P, son plan en vigueur');
      await sansEcriture(() => supprimer(P.id, vP.id, saCom.auth), 403, REFUS.versionSoi, 'saCom : suppression d’une version à venir de P');
      await sansEcriture(() => versionner(Q.id, F(8), saCom.auth), 403, REFUS.versionSoi, 'saCom : nouvelle version de Q, son plan à venir');
      await sansEcriture(() => supprimer(Q.id, vQ.id, saCom.auth), 403, REFUS.versionSoi, 'saCom : suppression d’une version à venir de Q');
      // Refus à saCom2 : R, en vigueur par l'attribution de la veille.
      await sansEcriture(() => versionner(R.id, F(8), saCom2.auth), 403, REFUS.versionSoi, 'saCom2 : nouvelle version de R, en vigueur depuis la veille');

      // Admis à saCom : R, qu'il n'a plus depuis aujourd'hui (une version, puis sa suppression), et Z, qu'il n'a jamais eu.
      let avant = await idsJournal();
      const { res: creeR, tables: tablesR } = await ecritureAdmise(() => versionner(R.id, F(8), saCom.auth), 201, 'saCom : nouvelle version de R, qu’il n’a plus');
      assert.deepEqual(tablesR, ['JournalAdministration', 'VersionPlanCommercial']);
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.action, e.cibleId, e.auteurId]), [['VERSION_PLAN', R.id, saCom.id]]);
      const vR = versionDe(creeR.body, J(8));
      // La version à venir de R se supprime par saCom, mais pas par saCom2, qui a R.
      await sansEcriture(() => supprimer(R.id, vR.id, saCom2.auth), 403, REFUS.versionSoi, 'saCom2 : suppression d’une version à venir de R');
      avant = await idsJournal();
      await ok(supprimer(R.id, vR.id, saCom.auth));
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.action, e.cibleId, e.auteurId]), [['SUPPRESSION', R.id, saCom.id]]);
      const vZ = versionDe(await ok(versionner(Z.id, F(8), saCom.auth), 201), J(8));
      await ok(supprimer(Z.id, vZ.id, saCom.auth));

      // Admis à un autre super administrateur, qui n'a aucun de ces plans : nouvelle version et suppression d'une version à venir
      // de P et de Q.
      await ok(versionner(P.id, F(9), auth('SA2')), 201);
      await ok(supprimer(P.id, vP.id, auth('SA2')));
      await ok(versionner(Q.id, F(9), auth('SA2')), 201);
      await ok(supprimer(Q.id, vQ.id, auth('SA2')));
      assert.deepEqual((await versionsEnBase(P.id)).map(([d]) => d), [J(0), J(9)]);
      assert.deepEqual((await versionsEnBase(Q.id)).map(([d]) => d), [J(0), J(9)]);
      assert.deepEqual((await versionsEnBase(R.id)).map(([d]) => d), [J(-3), J(0)]);
      assert.deepEqual((await versionsEnBase(Z.id)).map(([d]) => d), [J(0)]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Attributions (A5 : à la date d'affectation, non rétroactive ; cadrage I-1 : le jour même ou plus tard, au plus tôt le lendemain
    // depuis le sous-lot I-2a-1 (Q-I-15) ; refusée à soi-même ; planId vide : retrait du plan à partir de cette date)
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une attribution sans journal ou au mauvais nom ; un retrait refusé ou journalisé comme une attribution ; « planId »
    // vide lu comme un identifiant ; une entrée qui touche un super administrateur ouverte au simple administrateur.
    test('attribution d’un plan : 201 au jour dit, journal ATTRIBUTION_PLAN exact ; retrait (planId null ou vide) : journal RETRAIT_PLAN ; attribution à l’administrateur « aussi commercial » ; au super administrateur « aussi commercial » par un autre : entrée fermée au simple administrateur et au directeur', async () => {
      await horsDuPassageDeMinuit();
      const plan = await creerPlan();
      const com = await nouveauCommercial('COM attribué');
      let avant = await idsJournal();
      const { res, tables } = await ecritureAdmise(() => attribuer(com.id, plan.id, F(1)), 201, 'attribution du lendemain');
      assert.deepEqual(tables, ['AttributionPlanCommercial', 'JournalAdministration']);
      assert.deepEqual({ ...res.body, id: undefined, createdAt: undefined }, { id: undefined, createdAt: undefined, dateEffet: J(1), commercial: { id: com.id, name: com.name, actif: true }, plan: { id: plan.id, nom: plan.nom } });
      assert.deepEqual((await sql.query(`SELECT "commercialId", "planId", to_char("dateEffet", 'YYYY-MM-DD') AS d, "createdById" FROM "AttributionPlanCommercial" WHERE "id" = $1`, [res.body.id])).rows[0], { commercialId: com.id, planId: plan.id, d: J(1), createdById: secours.id });
      assert.deepEqual(await nouvellesEntrees(avant), [{
        domaine: 'REGLAGES', type: 'REMUNERATION', action: 'ATTRIBUTION_PLAN', cibleId: com.id, cibleLibelle: com.name, avant: null, apres: { dateEffet: J(1), plan: plan.nom },
        detail: `Plan commercial « ${plan.nom} » attribué à ${com.name} à partir du ${F(1)}.`, auteurId: secours.id, concerneSuperAdmin: false,
      }]);
      // Retrait à une date à venir (planId null), puis nouvelle attribution, puis retrait par planId vide.
      avant = await idsJournal();
      const retrait = await attribuerOk(com.id, null, F(3));
      assert.deepEqual([retrait.dateEffet, retrait.plan], [J(3), null]);
      await attribuerOk(com.id, plan.id, F(6));
      const vide = await attribuerOk(com.id, '', J(8));
      assert.deepEqual([vide.dateEffet, vide.plan], [J(8), null]);
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.action, e.apres, e.detail]), [
        ['RETRAIT_PLAN', { dateEffet: J(3), plan: null }, `Plus de plan commercial pour ${com.name} à partir du ${F(3)}.`],
        ['ATTRIBUTION_PLAN', { dateEffet: J(6), plan: plan.nom }, `Plan commercial « ${plan.nom} » attribué à ${com.name} à partir du ${F(6)}.`],
        ['RETRAIT_PLAN', { dateEffet: J(8), plan: null }, `Plus de plan commercial pour ${com.name} à partir du ${F(8)}.`],
      ]);
      assert.deepEqual(await attributionsEnBase(com.id), [[J(1), plan.id], [J(3), null], [J(6), plan.id], [J(8), null]]);
      // Administrateur « aussi commercial ».
      await attribuerOk(comptes['AD-COM'].id, plan.id, F(1));
      // Super administrateur « aussi commercial », par un autre super administrateur : entrée fermée au simple administrateur.
      avant = await idsJournal();
      await attribuerOk(comptes['SA-COM'].id, plan.id, F(2), auth('SA2'));
      const [entree] = await nouvellesEntrees(avant);
      assert.deepEqual([entree.action, entree.cibleId, entree.auteurId, entree.concerneSuperAdmin], ['ATTRIBUTION_PLAN', comptes['SA-COM'].id, comptes.SA2.id, true]);
      const cibleSaCom = `/journal-administration?type=REMUNERATION&cible=${comptes['SA-COM'].id}`;
      assert.equal((await ok(appeler('get', cibleSaCom))).total, 1, 'le super administrateur lit l’entrée');
      for (const cle of ['AD', 'DIR']) assert.equal((await ok(appeler('get', cibleSaCom, undefined, auth(cle)))).total, 0, `${cle} ne lit pas l’entrée`);
      assert.equal((await ok(appeler('get', `/journal-administration?type=REMUNERATION&cible=${com.id}`, undefined, auth('AD')))).total, 4, 'l’administrateur lit celles d’un commercial');
    });

    // Écarte : une attribution à soi-même (même pour un super administrateur « aussi commercial ») ; à un compte inactif, non
    // commercial ou absent ; d'un plan absent ou désactivé ; avant la première version du plan ; deux attributions le même jour ;
    // une attribution qui ne change rien (même plan qu'en vigueur à cette date, retrait sans plan) ; une date passée ou du jour.
    test('attribution refusée sans écriture : à soi-même (403) ; compte inactif, non commercial ou absent (400) ; plan absent ou désactivé (400) ; avant la première version du plan (400) ; même jour (409) ; plan inchangé à cette date, retrait sans plan (409) ; date du jour, passée ou mal formée (400)', async () => {
      await horsDuPassageDeMinuit();
      const plan = await creerPlan();
      const com = await nouveauCommercial('COM refus');
      await attribuerOk(com.id, plan.id, F(2));
      // À soi-même : le super administrateur « aussi commercial », et le compte de secours (refus avant le contrôle du commercial).
      await sansEcriture(() => attribuer(comptes['SA-COM'].id, plan.id, F(1), auth('SA-COM')), 403, REFUS.soi, 'SA-COM à lui-même');
      await sansEcriture(() => attribuer(secours.id, plan.id, F(1)), 403, REFUS.soi, 'SA à lui-même');
      // Comptes qui ne sont pas des commerciaux actifs.
      for (const [quoi, id] of [['commercial inactif', comptes['COM-INACTIF'].id], ['administrateur', comptes.AD.id], ['directeur commercial', comptes.DC.id], ['technicien', comptes.TECH.id], ['super administrateur non commercial', comptes.SA2.id], ['compte absent', randomUUID()], ['identifiant vide', ''], ['identifiant absent', undefined]]) {
        await sansEcriture(() => attribuer(id, plan.id, F(1)), 400, REFUS.commercialIntrouvable, quoi);
      }
      await sansEcriture(() => attribuer(com.id, randomUUID(), F(1)), 400, REFUS.planIntrouvable, 'plan absent');
      const desactive = await creerPlan();
      await ok(appeler('patch', `/plans-commerciaux/${desactive.id}`, { actif: false }));
      await sansEcriture(() => attribuer(com.id, desactive.id, F(1)), 400, REFUS.planDesactive, 'plan désactivé');
      // Avant la première version : refusée la veille de la version, admise le jour même.
      const tardif = await creerPlan({ dateEffet: F(5) });
      await sansEcriture(() => attribuer(com.id, tardif.id, F(4)), 400, REFUS.avantVersion, 'veille de la première version');
      await attribuerOk(com.id, tardif.id, F(5));
      // Même jour qu'une attribution existante, quel que soit le plan.
      const autrePlan = await creerPlan();
      await sansEcriture(() => attribuer(com.id, autrePlan.id, F(2)), 409, REFUS.attributionMemeJour, 'même jour, autre plan');
      await sansEcriture(() => attribuer(com.id, null, J(5)), 409, REFUS.attributionMemeJour, 'même jour, retrait, au format AAAA-MM-JJ');
      // Inchangée : même plan qu'en vigueur à cette date ; retrait d'un commercial sans plan.
      await sansEcriture(() => attribuer(com.id, plan.id, F(3)), 409, REFUS.inchangee, 'même plan que celui en vigueur à J+3');
      await sansEcriture(() => attribuer(com.id, tardif.id, F(9)), 409, REFUS.inchangee, 'même plan que celui en vigueur à J+9');
      const sansPlan = await nouveauCommercial('COM sans plan');
      await sansEcriture(() => attribuer(sansPlan.id, null, F(1)), 409, REFUS.inchangee, 'retrait d’un commercial sans plan');
      await attribuerOk(sansPlan.id, plan.id, F(1));
      await attribuerOk(sansPlan.id, null, F(3));
      await sansEcriture(() => attribuer(sansPlan.id, '', F(6)), 409, REFUS.inchangee, 'retrait après un retrait');
      // Date du jour, passée ou mal formée.
      await sansEcriture(() => attribuer(com.id, plan.id, F(0)), 400, REFUS.attributionPassee, 'date du jour');
      await sansEcriture(() => attribuer(com.id, plan.id, F(-1)), 400, REFUS.attributionPassee, 'date d’hier');
      for (const dateEffet of [undefined, '2027-13-01', `${J(1)}T08:00:00+01:00`, 1]) {
        await sansEcriture(() => attribuer(com.id, plan.id, dateEffet), 400, REFUS.dateEffet, `date ${JSON.stringify(dateEffet)}`);
      }
      assert.deepEqual(await attributionsEnBase(com.id), [[J(2), plan.id], [J(5), tardif.id]]);
    });

    // Cadrage I-1 : « une attribution future s'annule avant sa date ». Écarte : une attribution en vigueur ou passée annulée ; une
    // annulation muette ; une entrée qui touche un super administrateur ouverte au simple administrateur.
    test('suppression d’une attribution à venir : 204 sans corps, journal SUPPRESSION exact (fermé au simple administrateur pour un super administrateur) ; refus sans écriture : attribution du jour ou de la veille (409), absente (404)', async () => {
      await horsDuPassageDeMinuit();
      const plan = await creerPlanDuJour();
      const com = await nouveauCommercial('COM annulation');
      const duJour = await attribuerDuJour(com.id, plan.id);
      const aVenir = await attribuerOk(com.id, null, F(4));
      const supprimer = (id) => appeler('delete', `/plans-commerciaux/attributions/${id}`);
      let avant = await idsJournal();
      const { res, tables } = await ecritureAdmise(() => supprimer(aVenir.id), 204, 'attribution à venir');
      assert.deepEqual([res.text, tables], ['', ['AttributionPlanCommercial', 'JournalAdministration']]);
      assert.deepEqual(await attributionsEnBase(com.id), [[J(0), plan.id]]);
      assert.deepEqual(await nouvellesEntrees(avant), [{
        domaine: 'REGLAGES', type: 'REMUNERATION', action: 'SUPPRESSION', cibleId: com.id, cibleLibelle: com.name, avant: { dateEffet: J(4), plan: null }, apres: null,
        detail: `Attribution à venir annulée pour ${com.name} (elle devait prendre effet le ${F(4)}).`, auteurId: secours.id, concerneSuperAdmin: false,
      }]);
      await sansEcriture(() => supprimer(duJour.id), 409, REFUS.attributionSuppression, 'attribution du jour');
      const veille = await nouveauCommercial('COM veille');
      await poserAttributionPassee(veille.id, plan.id, J(-1));
      const idVeille = (await sql.query(`SELECT "id" FROM "AttributionPlanCommercial" WHERE "commercialId" = $1`, [veille.id])).rows[0].id;
      await sansEcriture(() => supprimer(idVeille), 409, REFUS.attributionSuppression, 'attribution de la veille');
      await sansEcriture(() => supprimer(randomUUID()), 404, REFUS.attributionIntrouvable, 'attribution absente');
      // Super administrateur « aussi commercial » : l'annulation lui est fermée au simple administrateur.
      const saCom = await creerCompte('SUPERADMIN', 'SA-COM annulation', { estCommercial: true });
      const sienne = await attribuerOk(saCom.id, plan.id, F(3));
      avant = await idsJournal();
      await ok(supprimer(sienne.id), 204);
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.action, e.cibleId, e.concerneSuperAdmin]), [['SUPPRESSION', saCom.id, true]]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Réglages : fait générateur (A5, réglage général confirmé le 13-12-2026) et jour de coupure (Q-I-3 : un seul jour pour la
    // société, 1 à 28, ou vide)
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une valeur hors liste ou en minuscules admise ; un jour 0, 29, 31, négatif, décimal, en notation scientifique ou
    // booléen admis ; à l'inverse, les bornes 1 et 28 ou un texte à chiffres refusés ; un journal muet ou écrit sans changement ;
    // des réglages vides impossibles à rétablir.
    test('réglages des commissions (PUT /api/plans-commerciaux/reglages) : fait générateur parmi commande, fin des travaux, paiement complet, jour de coupure de 1 à 28, l’un et l’autre effaçables ; journal MODIFICATION des seuls champs changés ; refus 400 sans écriture ; GET les rend', async () => {
      const regler = (corps) => appeler('put', '/plans-commerciaux/reglages', corps);
      let avant = await idsJournal();
      // Sous-lot I-1c (#1080) : la réponse rend aussi « commercial obligatoire pour signer un devis », que ces corps, sans lui,
      // laissent inchangé (activé, valeur d'installation ; journal : aucun changement de ce champ).
      assert.deepEqual(await ok(regler({ faitGenerateur: 'COMMANDE', jourCoupure: 20 })), { faitGenerateur: 'COMMANDE', jourCoupure: 20, commercialObligatoireDevis: true });
      assert.deepEqual(await reglagesEnBase(), { f: 'COMMANDE', j: 20 });
      assert.deepEqual(await ok(regler({ faitGenerateur: 'FIN_TRAVAUX', jourCoupure: '20' })), { faitGenerateur: 'FIN_TRAVAUX', jourCoupure: 20, commercialObligatoireDevis: true });
      await ok(regler({ faitGenerateur: 'FIN_TRAVAUX', jourCoupure: 20 }));
      assert.deepEqual(await ok(regler({ faitGenerateur: 'PAIEMENT_COMPLET', jourCoupure: '07' })), { faitGenerateur: 'PAIEMENT_COMPLET', jourCoupure: 7, commercialObligatoireDevis: true });
      assert.deepEqual(await ok(regler({ faitGenerateur: 'PAIEMENT_COMPLET', jourCoupure: 1 })), { faitGenerateur: 'PAIEMENT_COMPLET', jourCoupure: 1, commercialObligatoireDevis: true });
      assert.deepEqual(await ok(regler({ faitGenerateur: 'PAIEMENT_COMPLET', jourCoupure: 28 })), { faitGenerateur: 'PAIEMENT_COMPLET', jourCoupure: 28, commercialObligatoireDevis: true });
      const base = { domaine: 'REGLAGES', type: 'REMUNERATION', action: 'MODIFICATION', cibleId: null, cibleLibelle: null, detail: null, auteurId: secours.id, concerneSuperAdmin: false };
      assert.deepEqual(await nouvellesEntrees(avant), [
        { ...base, avant: { commissionFaitGenerateur: null, commissionJourCoupure: null }, apres: { commissionFaitGenerateur: 'COMMANDE', commissionJourCoupure: 20 } },
        { ...base, avant: { commissionFaitGenerateur: 'COMMANDE' }, apres: { commissionFaitGenerateur: 'FIN_TRAVAUX' } },
        { ...base, avant: { commissionFaitGenerateur: 'FIN_TRAVAUX', commissionJourCoupure: 20 }, apres: { commissionFaitGenerateur: 'PAIEMENT_COMPLET', commissionJourCoupure: 7 } },
        { ...base, avant: { commissionJourCoupure: 7 }, apres: { commissionJourCoupure: 1 } },
        { ...base, avant: { commissionJourCoupure: 1 }, apres: { commissionJourCoupure: 28 } },
      ], 'une entrée par changement effectif, aucune pour l’enregistrement inchangé');
      assert.deepEqual((await ok(appeler('get', '/plans-commerciaux', undefined, auth('DIR')))).reglages, { faitGenerateur: 'PAIEMENT_COMPLET', jourCoupure: 28, commercialObligatoireDevis: true });
      for (const faitGenerateur of ['commande', 'AUTRE', 'COMMANDE ', 1, true, ['COMMANDE'], {}]) {
        await sansEcriture(() => regler({ faitGenerateur, jourCoupure: 10 }), 400, REFUS.faitGenerateur, `fait générateur ${JSON.stringify(faitGenerateur)}`);
      }
      for (const jourCoupure of [0, 29, 31, -1, 1.5, '1,5', '1e1', '100', true, ' ', 'vingt', [20], '29']) {
        await sansEcriture(() => regler({ faitGenerateur: 'COMMANDE', jourCoupure }), 400, REFUS.jourCoupure, `jour ${JSON.stringify(jourCoupure)}`);
      }
      // Corps incomplet (audit des montants de #1081) : refusé sans écriture, et non lu comme l'effacement du réglage absent. Le jour
      // de coupure et le fait générateur fixent le mois et la base des commissions (Q-I-3, A5). Écarte : un contrôle qui ne
      // refuserait que le corps vide (&& au lieu de ||) et effacerait alors en silence le réglage omis.
      for (const corps of [{ faitGenerateur: 'COMMANDE' }, { jourCoupure: 10 }, { faitGenerateur: null }, { jourCoupure: null }, {}]) {
        await sansEcriture(() => regler(corps), 400, 'Le fait générateur et le jour de coupure sont attendus tous les deux (vides pour les retirer).', `corps incomplet ${JSON.stringify(corps)}`);
      }
      assert.deepEqual(await reglagesEnBase(), { f: 'PAIEMENT_COMPLET', j: 28 }, 'réglages inchangés après les corps incomplets');
      // Vidés : mois civil, aucun fait générateur.
      avant = await idsJournal();
      assert.deepEqual(await ok(regler({ faitGenerateur: null, jourCoupure: '' })), { faitGenerateur: null, jourCoupure: null, commercialObligatoireDevis: true });
      assert.deepEqual(await reglagesEnBase(), { f: null, j: null });
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.avant, e.apres]), [[{ commissionFaitGenerateur: 'PAIEMENT_COMPLET', commissionJourCoupure: 28 }, { commissionFaitGenerateur: null, commissionJourCoupure: null }]]);
    });

    // Lot (i), retrait des anciennes règles générales de rémunération (M8 du cadrage d'I-2, version 2 ; migration
    // 20261229080000) : la ligne des réglages de rémunération absente (base vidée à la main, ou créée avant la migration
    // 20260904210000) se lit avec le seul libellé par défaut (remunerationNeutre) et se recrée avec ses valeurs par défaut à la
    // première écriture des plans (assurerReglagesRemuneration), sans ancienne colonne. Ligne enregistrée rétablie à la fin.
    // Lectures écartées : un repli qui rendrait encore barèmes vides et montants nuls ; une recréation qui écrirait les anciens
    // barèmes (colonnes absentes : 500 « Modification des réglages des commissions impossible. ») ; une valeur par défaut changée
    // (libellé, commercial obligatoire activé) ; une lecture qui recréerait la ligne.
    test('ligne des réglages de rémunération absente : GET /api/parametres/remuneration rend le seul libellé par défaut « Barème réduit », sans recréer la ligne ; la première écriture des plans (PUT /api/plans-commerciaux/reglages) la recrée avec ses valeurs par défaut et journalise le seul réglage changé', async () => {
      const lireLigne = async () => (await sql.query(`SELECT * FROM "ParametresRemuneration" WHERE "id" = 'singleton'`)).rows;
      const [ligneAvant] = await lireLigne();
      assert.ok(ligneAvant, 'ligne posée par la migration');
      await sql.query(`DELETE FROM "ParametresRemuneration" WHERE "id" = 'singleton'`);
      try {
        for (const cle of ['SA', 'AD', 'DIR']) {
          assert.deepEqual(await ok(appeler('get', '/parametres/remuneration', undefined, auth(cle))), { libelleBaremeReduit: 'Barème réduit' }, `${cle} : libellé par défaut seul`);
        }
        assert.deepEqual(await lireLigne(), [], 'la lecture ne recrée pas la ligne');
        const avant = await idsJournal();
        assert.deepEqual(await ok(appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: 5 })), { faitGenerateur: 'COMMANDE', jourCoupure: 5, commercialObligatoireDevis: true });
        const [recreee] = await lireLigne();
        const { createdAt: _c, updatedAt: _u, ...valeurs } = recreee;
        assert.deepEqual(valeurs, { id: 'singleton', libelleBaremeReduit: 'Barème réduit', commissionFaitGenerateur: 'COMMANDE', commissionJourCoupure: 5, commercialObligatoireDevis: true }, 'ligne recréée avec ses valeurs par défaut, sans ancienne colonne');
        assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.type, e.action, e.avant, e.apres]), [['REMUNERATION', 'MODIFICATION', { commissionFaitGenerateur: null, commissionJourCoupure: null }, { commissionFaitGenerateur: 'COMMANDE', commissionJourCoupure: 5 }]]);
        assert.deepEqual(await ok(appeler('get', '/parametres/remuneration', undefined, auth('AD'))), { libelleBaremeReduit: 'Barème réduit' }, 'libellé par défaut relu sur la ligne recréée');
      } finally {
        const colonnes = Object.keys(ligneAvant);
        await sql.query(`DELETE FROM "ParametresRemuneration" WHERE "id" = 'singleton'`);
        await sql.query(`INSERT INTO "ParametresRemuneration" (${colonnes.map((c) => `"${c}"`).join(', ')}) VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')})`, colonnes.map((c) => ligneAvant[c]));
      }
      assert.deepEqual(await lireLigne(), [ligneAvant], 'ligne enregistrée rétablie');
    });

    // Sous-lot I-3d (cadrage d'I-3, version 2, #1080 commentaire 8157037985, § 2 : « recommandations M12 du contrôle d'I-1 (fait
    // générateur et coupure dans « Mon plan », […]) » ; consigne de Claude Code du 28-12-2026, commit de code 8fd901ff) : « mon plan »
    // rend les réglages de la société qui valent pour tous les commerciaux, fait générateur et jour de coupure, et non le réglage du
    // commercial obligatoire pour signer un devis. Les mêmes valeurs pour le commercial, l'administrateur et le super administrateur
    // « aussi commercial », avec ou sans plan. Écarte : des réglages figés à la lecture précédente ou lus ailleurs que dans les
    // réglages enregistrés ; le jour de coupure rendu en texte (« 07 ») ; le réglage du commercial obligatoire rendu (clé de plus,
    // même après son changement) ; des réglages propres au plan ou au compte ; une écriture à la lecture.
    test('« mon plan » rend les réglages enregistrés de la société (fait générateur et jour de coupure), avant et après un changement des réglages, sans le réglage du commercial obligatoire ; mêmes valeurs pour chaque compte commercial, avec ou sans plan ; sans écriture', async () => {
      await horsDuPassageDeMinuit();
      const regler = async (corps) => ok(appeler('put', '/plans-commerciaux/reglages', corps));
      const sansPlan = await nouveauCommercial('COM réglages sans plan');
      const avecPlan = await nouveauCommercial('COM réglages avec plan');
      const P = await creerPlanDuJour({ nom: nomPlan('Réglages') });
      await attribuerDuJour(avecPlan.id, P.id);
      const lecteurs = [['COM sans plan', sansPlan.auth], ['COM avec plan', avecPlan.auth], ['AD-COM', auth('AD-COM')], ['SA-COM', auth('SA-COM')]];
      const reglagesLus = async (attendus, quoi) => {
        for (const [qui, en] of lecteurs) {
          const { body } = await sansEcriture(() => appeler('get', '/plans-commerciaux/mon-plan', undefined, en), 200, undefined, `${qui}, ${quoi}`);
          assert.deepEqual(body.reglages, attendus, `${qui}, ${quoi} : réglages`);
          assert.ok(!('commercialObligatoireDevis' in body) && !('commercialObligatoireDevis' in body.reglages), `${qui}, ${quoi} : pas de réglage du commercial obligatoire`);
        }
      };
      try {
        // Avant : réglages vides (installation, ou vidés par le test précédent).
        await regler({ faitGenerateur: null, jourCoupure: null });
        assert.deepEqual(await reglagesEnBase(), { f: null, j: null });
        await reglagesLus({ faitGenerateur: null, jourCoupure: null }, 'réglages vides');
        // Après un PUT : les valeurs enregistrées, le jour de coupure en nombre (« 07 » saisi, 7 rendu).
        await regler({ faitGenerateur: 'COMMANDE', jourCoupure: '07' });
        assert.deepEqual(await reglagesEnBase(), { f: 'COMMANDE', j: 7 });
        await reglagesLus({ faitGenerateur: 'COMMANDE', jourCoupure: 7 }, 'commande, coupure au 7');
        // Nouveau changement, réglage du commercial obligatoire désactivé dans le même enregistrement : il n'est toujours pas rendu.
        await regler({ faitGenerateur: 'PAIEMENT_COMPLET', jourCoupure: 28, commercialObligatoireDevis: false });
        assert.equal((await ok(appeler('get', '/plans-commerciaux', undefined, auth('SA')))).reglages.commercialObligatoireDevis, false, 'réglage du commercial obligatoire désactivé');
        await reglagesLus({ faitGenerateur: 'PAIEMENT_COMPLET', jourCoupure: 28 }, 'paiement complet, coupure au 28');
        // Fait générateur retiré, jour de coupure gardé : chacun est rendu pour lui-même.
        await regler({ faitGenerateur: null, jourCoupure: 28 });
        await reglagesLus({ faitGenerateur: null, jourCoupure: 28 }, 'fait générateur retiré');
      } finally {
        await regler({ faitGenerateur: null, jourCoupure: null, commercialObligatoireDevis: true });
      }
      assert.deepEqual((await ok(appeler('get', '/plans-commerciaux', undefined, auth('SA')))).reglages, { faitGenerateur: null, jourCoupure: null, commercialObligatoireDevis: true }, 'réglages rétablis');
    });

    // Écarte : une contrainte absente ou trop lâche (valeur hors liste, jour 0 ou 29) ; à l'inverse, trop stricte (bornes, vide).
    test('contrainte ParametresRemuneration_commission_reglages_check en SQL direct : refuse un fait générateur hors liste et un jour hors de 1 à 28 ; admet les trois valeurs, les bornes et le vide', async () => {
      await ok(appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: null, jourCoupure: null }));
      const ecrire = (f, j) => essai(`UPDATE "ParametresRemuneration" SET "commissionFaitGenerateur" = $1, "commissionJourCoupure" = $2 WHERE "id" = 'singleton'`, [f, j]);
      for (const [f, j] of [['AUTRE', null], ['commande', null], ['', null], [null, 0], [null, 29], [null, -1], ['COMMANDE', 31]]) {
        const erreur = await ecrire(f, j);
        assert.deepEqual([erreur?.code, erreur?.contrainte], ['23514', 'ParametresRemuneration_commission_reglages_check'], `${f} ${j} : ${erreur?.message}`);
      }
      for (const [f, j] of [['COMMANDE', 1], ['FIN_TRAVAUX', 28], ['PAIEMENT_COMPLET', null], [null, 15], [null, null]]) {
        assert.equal(await ecrire(f, j), null, `${f} ${j} admis`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Jour de la société (CLAUDE.md : « fuseau d'entreprise pour la date civile ») : horloge du processus figée en 2027
    // ------------------------------------------------------------------------------------------------------------------

    // Instants choisis pour que le jour de la société diffère de celui d'UTC et de Paris (vérifiés hors du code par Intl) :
    //  - 15-01-2027 09:30 UTC = 14-01-2027 23:30 à Tahiti (UTC−10), 15-01-2027 10:30 à Paris ;
    //  - 15-01-2027 12:30 UTC = 16-01-2027 00:30 à Wallis (UTC+12), 15-01-2027 13:30 à Paris.
    // Écarte : une date d'effet comparée au jour UTC, au jour de Paris ou au jour de la machine ; le jour même de la société admis
    // (sous-lot I-2a-1, Q-I-15 : au plus tôt le lendemain). À Tahiti, le 15-01-2027 (lendemain du jour de Tahiti) n'est admis
    // que lu au fuseau de Tahiti (au jour UTC ou de Paris, c'est le jour même) ; à Wallis, le 16-01-2027 (jour de Wallis) n'est
    // refusé que lu au fuseau de Wallis (au jour UTC ou de Paris, c'est le lendemain). La base, dont le déclencheur lit l'heure
    // réelle, tient ces dates de 2027 pour à venir : seule la règle de l'API est en jeu.
    test('jour de la société : la date d’effet se compare au jour civil dans le fuseau de la société (Tahiti : le jour UTC, lendemain du jour de Tahiti, admis, le jour de Tahiti refusé ; Wallis : le lendemain du jour UTC, jour de Wallis, refusé) ; GET et « mon plan » rendent ce jour', async () => {
      const com = await nouveauCommercial('COM fuseau');
      try {
        await ok(appeler('put', '/company', { fuseauHoraire: 'Pacific/Tahiti' }));
        await sousHorloge('2027-01-15T09:30:00.000Z', async () => {
          assert.equal((await ok(appeler('get', '/plans-commerciaux'))).jour, '2027-01-14');
          assert.equal((await ok(appeler('get', '/plans-commerciaux/mon-plan', undefined, com.auth))).jour, '2027-01-14');
          const plan = await creerPlan({ dateEffet: '15-01-2027' });
          assert.equal(plan.versions[0].dateEffet, '2027-01-15', 'le lendemain du jour de Tahiti, jour UTC et jour de Paris, est admis');
          assert.equal((await attribuerOk(com.id, plan.id, '15-01-2027')).dateEffet, '2027-01-15');
          await sansEcriture(() => appeler('post', '/plans-commerciaux', { nom: nomPlan('Tahiti jour'), version: { dateEffet: '14-01-2027', ...contenu() } }), 400, REFUS.versionPassee, 'jour de Tahiti, veille du jour UTC');
          await sansEcriture(() => appeler('post', `/plans-commerciaux/${plan.id}/versions`, { dateEffet: '14-01-2027', ...contenu() }), 400, REFUS.versionPassee, 'version le jour de Tahiti');
          await sansEcriture(() => attribuer(com.id, plan.id, '14-01-2027'), 400, REFUS.attributionPassee, 'attribution le jour de Tahiti');
          await sansEcriture(() => appeler('post', '/plans-commerciaux', { nom: nomPlan('Tahiti veille'), version: { dateEffet: '13-01-2027', ...contenu() } }), 400, REFUS.versionPassee, 'veille du jour de Tahiti');
        });
        await ok(appeler('put', '/company', { fuseauHoraire: 'Pacific/Wallis' }));
        await sousHorloge('2027-01-15T12:30:00.000Z', async () => {
          assert.equal((await ok(appeler('get', '/plans-commerciaux'))).jour, '2027-01-16');
          assert.equal((await ok(appeler('get', '/plans-commerciaux/mon-plan', undefined, com.auth))).jour, '2027-01-16');
          await sansEcriture(() => appeler('post', '/plans-commerciaux', { nom: nomPlan('Wallis'), version: { dateEffet: '16-01-2027', ...contenu() } }), 400, REFUS.versionPassee, 'jour de Wallis, lendemain du jour UTC et de Paris');
          await sansEcriture(() => appeler('post', '/plans-commerciaux', { nom: nomPlan('Wallis veille'), version: { dateEffet: '15-01-2027', ...contenu() } }), 400, REFUS.versionPassee, 'jour UTC et de Paris, veille du jour de Wallis');
          const plan = await creerPlan({ dateEffet: '17-01-2027' });
          assert.equal(plan.versions[0].dateEffet, '2027-01-17', 'le lendemain du jour de Wallis est admis');
          await sansEcriture(() => appeler('post', `/plans-commerciaux/${plan.id}/versions`, { dateEffet: '16-01-2027', ...contenu() }), 400, REFUS.versionPassee, 'version le jour de Wallis');
          await sansEcriture(() => attribuer(com.id, plan.id, '16-01-2027'), 400, REFUS.attributionPassee, 'attribution le jour de Wallis');
        });
      } finally {
        await ok(appeler('put', '/company', { fuseauHoraire: 'Europe/Paris' }));
        fuseauSociete = 'Europe/Paris';
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Gardes en base (déclencheurs de la migration du lot), en SQL direct
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : un jour de la base lu en UTC ou au fuseau du serveur PostgreSQL ; une garde éteinte par un fuseau invalide.
    test('jour de la base (jour_plans_commerciaux) : jour civil au fuseau de la société, pour chacun des douze fuseaux français ; repli sur Europe/Paris si le fuseau enregistré est invalide', async () => {
      await horsDuPassageDeMinuit();
      try {
        for (const fuseau of FUSEAUX_FRANCAIS) {
          await sql.query(`UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = 'singleton'`, [fuseau]);
          const avantLecture = jourIso(0, fuseau);
          const { rows } = await sql.query(`SELECT "jour_plans_commerciaux"()::text AS j`);
          assert.ok([avantLecture, jourIso(0, fuseau)].includes(rows[0].j), `${fuseau} : ${rows[0].j}, attendu ${avantLecture}`);
        }
        await sql.query(`UPDATE "CompanySettings" SET "fuseauHoraire" = 'Mars/Olympus' WHERE "id" = 'singleton'`);
        assert.equal((await sql.query(`SELECT "jour_plans_commerciaux"()::text AS j`)).rows[0].j, jourIso(0, 'Europe/Paris'), 'fuseau invalide : jour de Paris');
      } finally {
        await sql.query(`UPDATE "CompanySettings" SET "fuseauHoraire" = 'Europe/Paris' WHERE "id" = 'singleton'`);
      }
    });

    // Audit des droits de #1081, T2 : entre 10 h et 12 h UTC, les douze fuseaux français ont le jour civil UTC (Tahiti UTC-10,
    // Wallis UTC+12) : le test précédent ne distingue alors pas un jour de la base lu en UTC (mutant S3 de l'audit). Deux fuseaux
    // posés en base, UTC+14 et UTC-11, dont l'un au moins n'a jamais le jour UTC, rendent la preuve indépendante de l'heure.
    test('jour de la base (jour_plans_commerciaux) : au fuseau de la société à toute heure, un fuseau au moins ayant un autre jour que le jour UTC', async () => {
      await horsDuPassageDeMinuit();
      try {
        const jourUtc = new Date().toISOString().slice(0, 10);
        const fuseaux = ['Pacific/Kiritimati', 'Pacific/Pago_Pago'];
        assert.ok(fuseaux.some((fuseau) => jourIso(0, fuseau) !== jourUtc), 'témoin : un fuseau au moins a un autre jour que le jour UTC');
        for (const fuseau of fuseaux) {
          await sql.query(`UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = 'singleton'`, [fuseau]);
          const avantLecture = jourIso(0, fuseau);
          const { rows } = await sql.query(`SELECT "jour_plans_commerciaux"()::text AS j`);
          assert.ok([avantLecture, jourIso(0, fuseau)].includes(rows[0].j), `${fuseau} : ${rows[0].j}, attendu ${avantLecture}`);
        }
      } finally {
        await sql.query(`UPDATE "CompanySettings" SET "fuseauHoraire" = 'Europe/Paris' WHERE "id" = 'singleton'`);
      }
    });

    // Écarte : une version modifiable en base (montant, date, barème) ; une version d'hier ou du jour insérable (sous-lot I-2a-1,
    // Q-I-15) ; une version en vigueur ou la première d'un plan supprimable ; une garde qui refuserait aussi la suppression
    // légitime d'une seconde version à venir.
    test('garde garder_version_plan_commercial en SQL direct : toute modification refusée ; insertion du jour ou d’hier refusée, du lendemain admise ; suppression d’une version en vigueur ou de la première refusée, d’une seconde version à venir admise', async () => {
      await horsDuPassageDeMinuit();
      const plan = await creerPlanDuJour();
      const aVenir = versionDe(await nouvelleVersion(plan.id, F(3)), J(3));
      const futur = await creerPlan({ dateEffet: F(5) });
      const attendu = (erreur, message, quoi) => assert.deepEqual([erreur?.code, erreur?.message], ['P0001', message], quoi);
      for (const [quoi, ensemble] of [['montant', `"primeObjectifCa" = 1`], ['date d’effet', `"dateEffet" = "dateEffet" + 1`], ['barème', `"baremeStandard" = '[]'`], ['aucun changement', `"planId" = "planId"`]]) {
        attendu(await essai(`UPDATE "VersionPlanCommercial" SET ${ensemble} WHERE "id" = $1`, [aVenir.id]), BASE.versionModif, `UPDATE ${quoi}`);
      }
      attendu(await essai(`UPDATE "VersionPlanCommercial" SET "primeObjectifCa" = 1 WHERE "id" = $1`, [plan.versions[0].id]), BASE.versionModif, 'UPDATE de la version en vigueur');
      const inserer = (jour) => essai(`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "createdById") VALUES ($1, $2, ${jour}, '[]', '[]', $3)`, [randomUUID(), plan.id, secours.id]);
      attendu(await inserer(`"jour_plans_commerciaux"() - 1`), BASE.versionPassee, 'INSERT daté d’hier');
      attendu(await inserer(`'${J(-1)}'::date`), BASE.versionPassee, 'INSERT daté d’hier (jour calculé au fuseau de la société)');
      const insererFutur = (jour) => essai(`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "createdById") VALUES ($1, $2, $3::date, '[]', '[]', $4)`, [randomUUID(), futur.id, jour, secours.id]);
      attendu(await essai(`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "createdById") VALUES ($1, $2, "jour_plans_commerciaux"(), '[]', '[]', $3)`, [randomUUID(), futur.id, secours.id]), BASE.versionPassee, 'INSERT daté du jour');
      attendu(await insererFutur(J(0)), BASE.versionPassee, 'INSERT daté du jour (jour calculé au fuseau de la société)');
      assert.equal(await insererFutur(J(1)), null, 'INSERT du lendemain admis');
      attendu(await essai(`DELETE FROM "VersionPlanCommercial" WHERE "id" = $1`, [plan.versions[0].id]), BASE.versionSuppression, 'DELETE de la version en vigueur');
      attendu(await essai(`DELETE FROM "VersionPlanCommercial" WHERE "id" = $1`, [futur.versions[0].id]), BASE.premiereVersion, 'DELETE de la première version, à venir');
      assert.equal(await essai(`DELETE FROM "VersionPlanCommercial" WHERE "id" = $1`, [aVenir.id]), null, 'DELETE d’une seconde version à venir admis');
      // Version passée (posée l'avant-veille) : non supprimable, même si elle n'est pas la première.
      await poserVersionPassee(futur.id, J(-2));
      const passee = (await versionsEnBase(futur.id))[0][1];
      attendu(await essai(`DELETE FROM "VersionPlanCommercial" WHERE "id" = $1`, [passee]), BASE.versionSuppression, 'DELETE d’une version passée');
      // Rien n'a changé.
      assert.deepEqual((await versionsEnBase(plan.id)).map(([d]) => d), [J(0), J(3)]);
    });

    // Écarte : une attribution modifiable en base ; une attribution du jour (sous-lot I-2a-1, Q-I-15), d'hier ou antérieure à la
    // première version de son plan insérable ; une attribution en vigueur supprimable ; à l'inverse, un retrait (plan vide) à venir
    // refusé.
    test('garde garder_attribution_plan_commercial en SQL direct : toute modification refusée ; insertion du jour, d’hier ou avant la première version du plan refusée, retrait (plan vide) du lendemain admis ; suppression d’une attribution du jour ou passée refusée, à venir admise', async () => {
      await horsDuPassageDeMinuit();
      const plan = await creerPlanDuJour();
      const tardif = await creerPlan({ dateEffet: F(4) });
      const com = await nouveauCommercial('COM garde');
      const duJour = await attribuerDuJour(com.id, plan.id);
      const aVenir = await attribuerOk(com.id, null, F(2));
      const attendu = (erreur, message, quoi) => assert.deepEqual([erreur?.code, erreur?.message], ['P0001', message], quoi);
      for (const [quoi, id, ensemble] of [['plan', aVenir.id, `"planId" = '${plan.id}'`], ['date', aVenir.id, `"dateEffet" = "dateEffet" + 1`], ['commercial', duJour.id, `"commercialId" = '${comptes.COM.id}'`], ['aucun changement', duJour.id, `"planId" = "planId"`]]) {
        attendu(await essai(`UPDATE "AttributionPlanCommercial" SET ${ensemble} WHERE "id" = $1`, [id]), BASE.attributionModif, `UPDATE ${quoi}`);
      }
      const inserer = (planId, jour) => essai(`INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, ${jour}, $4)`, [randomUUID(), com.id, planId, secours.id]);
      attendu(await inserer(plan.id, `"jour_plans_commerciaux"() - 1`), BASE.attributionPassee, 'INSERT daté d’hier');
      attendu(await inserer(null, `'${J(-1)}'::date`), BASE.attributionPassee, 'retrait daté d’hier');
      // Le jour même (la garde, déclencheur BEFORE, refuse avant l'index d'une attribution par jour, que duJour occupe).
      attendu(await inserer(tardif.id, `"jour_plans_commerciaux"()`), BASE.attributionPassee, 'INSERT daté du jour');
      attendu(await inserer(null, `'${J(0)}'::date`), BASE.attributionPassee, 'retrait daté du jour (jour calculé au fuseau de la société)');
      attendu(await inserer(tardif.id, `'${J(3)}'::date`), BASE.attributionAvantVersion, 'INSERT la veille de la première version');
      assert.equal(await inserer(tardif.id, `'${J(4)}'::date`), null, 'INSERT le jour de la première version admis');
      assert.equal(await inserer(null, `'${J(1)}'::date`), null, 'retrait à venir admis');
      attendu(await essai(`DELETE FROM "AttributionPlanCommercial" WHERE "id" = $1`, [duJour.id]), BASE.attributionSuppression, 'DELETE de l’attribution du jour');
      const veille = await nouveauCommercial('COM garde veille');
      await poserAttributionPassee(veille.id, plan.id, J(-1));
      attendu(await essai(`DELETE FROM "AttributionPlanCommercial" WHERE "commercialId" = $1`, [veille.id]), BASE.attributionSuppression, 'DELETE d’une attribution passée');
      assert.equal(await essai(`DELETE FROM "AttributionPlanCommercial" WHERE "id" = $1`, [aVenir.id]), null, 'DELETE d’une attribution à venir admis');
      assert.deepEqual(await attributionsEnBase(com.id), [[J(0), plan.id], [J(2), null]]);
    });

    // Écarte : un nom unique à la casse seulement côté API (une écriture directe passerait) ; un nom vide ou trop long en base ; un
    // montant négatif ou un barème qui ne serait pas un tableau ; deux versions le même jour ; deux attributions le même jour.
    test('contraintes et index en SQL direct : nom unique à la casse et aux espaces de bord près, nom non vide de 80 caractères au plus, montants positifs, barèmes en tableau, une version et une attribution par jour', async () => {
      await horsDuPassageDeMinuit();
      const plan = await creerPlan({ nom: `TEST Plan Contraintes Été ${suffixe()}`, dateEffet: F(1) });
      const insererPlan = (nom) => essai(`INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())`, [randomUUID(), nom, secours.id]);
      for (const nom of [plan.nom, ` ${plan.nom.toLowerCase()}  `, plan.nom.toUpperCase()]) {
        const erreur = await insererPlan(nom);
        assert.deepEqual([erreur?.code, erreur?.contrainte], ['23505', 'PlanCommercial_nom_casse_key'], `« ${nom} » : ${erreur?.message}`);
      }
      for (const nom of ['', '   ', 'x'.repeat(81)]) {
        const erreur = await insererPlan(nom);
        assert.deepEqual([erreur?.code, erreur?.contrainte], ['23514', 'PlanCommercial_nom_check'], `« ${nom} » : ${erreur?.message}`);
      }
      assert.equal(await insererPlan('x'.repeat(80)), null, 'nom de 80 caractères admis');
      const insererVersion = (colonnes, valeurs, jour = J(2)) => essai(`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "createdById", ${colonnes}) VALUES ($1, $2, $3::date, $4, ${valeurs})`, [randomUUID(), plan.id, jour, secours.id]);
      for (const montant of ['objectifCaMensuel', 'primeObjectifCa', 'objectifMargeMensuel', 'primeObjectifMarge', 'primeSuiviAdministratif']) {
        const erreur = await insererVersion(`"baremeStandard", "baremeReduit", "${montant}"`, `'[]', '[]', -0.01`);
        assert.deepEqual([erreur?.code, erreur?.contrainte], ['23514', 'VersionPlanCommercial_montants_check'], `${montant} négatif : ${erreur?.message}`);
      }
      for (const [standard, reduit] of [[`'{}'`, `'[]'`], [`'[]'`, `'"x"'`], [`'null'`, `'[]'`]]) {
        const erreur = await insererVersion('"baremeStandard", "baremeReduit"', `${standard}, ${reduit}`);
        assert.deepEqual([erreur?.code, erreur?.contrainte], ['23514', 'VersionPlanCommercial_baremes_check'], `${standard} ${reduit} : ${erreur?.message}`);
      }
      const doublon = await insererVersion('"baremeStandard", "baremeReduit"', `'[]', '[]'`, J(1));
      assert.deepEqual([doublon?.code, doublon?.contrainte], ['23505', 'VersionPlanCommercial_planId_dateEffet_key'], doublon?.message);
      const com = await nouveauCommercial('COM index');
      await attribuerOk(com.id, plan.id, F(1));
      const double = await essai(`INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, NULL, $3::date, $4)`, [randomUUID(), com.id, J(1), secours.id]);
      assert.deepEqual([double?.code, double?.contrainte], ['23505', 'AttributionPlanCommercial_commercialId_dateEffet_key'], double?.message);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Règle 7 (validée le 27-12-2026) : commercial désactivé ou retiré, ses attributions à venir sont annulées ; un fait générateur
    // antérieur à son départ reste dû (son attribution en vigueur reste)
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une attribution en vigueur annulée ; une attribution à venir laissée ; une annulation muette, ou écrite au nom d'un
    // autre que l'auteur de la désactivation ; une entrée qui touche un super administrateur ouverte au simple administrateur ;
    // une annulation écrite quand rien n'est à venir ; des attributions rétablies à la réactivation. Un compte qui a eu un plan
    // (attribution du jour) est désactivé avec la date de fin de son contrat (sous-lot I-2a-1, Q-I-16).
    test('désactivation d’un compte commercial : ses attributions à venir sont annulées dans la même écriture (journal REMUNERATION SUPPRESSION à la suite de la désactivation, au nom de l’auteur), celle du jour reste ; rien à la réactivation ; super administrateur « aussi commercial » : entrée fermée au simple administrateur', async () => {
      await horsDuPassageDeMinuit();
      const P = await creerPlanDuJour({ nom: nomPlan('P départ') });
      const Q = await creerPlan({ nom: nomPlan('Q départ') });
      const com = await nouveauCommercial('COM départ');
      await attribuerDuJour(com.id, P.id);
      await attribuerOk(com.id, Q.id, F(2));
      await attribuerOk(com.id, null, F(5));
      let avant = await idsJournal();
      const { tables } = await ecritureAdmise(() => appeler('patch', `/users/${com.id}/actif`, { actif: false, ...FIN }, auth('AD')), 200, 'désactivation par l’administrateur');
      assert.deepEqual(tables, ['AttributionPlanCommercial', 'JournalAdministration', 'User']);
      assert.deepEqual(await attributionsEnBase(com.id), [[J(0), P.id]], 'seule l’attribution du jour reste');
      const entrees = await nouvellesEntrees(avant);
      assert.deepEqual(entrees.map((e) => [e.type, e.action]), [['COMPTE', 'DESACTIVATION'], ['REMUNERATION', 'SUPPRESSION']]);
      assert.deepEqual(entrees[1], {
        domaine: 'REGLAGES', type: 'REMUNERATION', action: 'SUPPRESSION', cibleId: com.id, cibleLibelle: com.name,
        avant: { attributionsAVenir: [{ dateEffet: J(2), plan: Q.nom }, { dateEffet: J(5), plan: null }] }, apres: null,
        detail: 'Attributions de plan commercial à venir annulées : compte désactivé.', auteurId: comptes.AD.id, concerneSuperAdmin: false,
      });
      // Réactivation : rien n'est rétabli, aucune entrée REMUNERATION.
      avant = await idsJournal();
      await ok(appeler('patch', `/users/${com.id}/actif`, { actif: true }, auth('AD')));
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.type, e.action]), [['COMPTE', 'ACTIVATION']]);
      assert.deepEqual(await attributionsEnBase(com.id), [[J(0), P.id]]);
      // Désactivation sans attribution à venir : aucune entrée REMUNERATION.
      const sansAVenir = await nouveauCommercial('COM sans à venir');
      await attribuerDuJour(sansAVenir.id, P.id);
      avant = await idsJournal();
      await ok(appeler('patch', `/users/${sansAVenir.id}/actif`, { actif: false, ...FIN }, auth('AD')));
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.type, e.action]), [['COMPTE', 'DESACTIVATION']]);
      // Super administrateur « aussi commercial », désactivé par un autre super administrateur (attribution à venir seulement :
      // aucun plan eu, la date de fin du contrat est facultative).
      const saCom = await creerCompte('SUPERADMIN', 'SA-COM départ', { estCommercial: true });
      await attribuerOk(saCom.id, P.id, F(3));
      avant = await idsJournal();
      await ok(appeler('patch', `/users/${saCom.id}/actif`, { actif: false }));
      const [, annulation] = await nouvellesEntrees(avant);
      assert.deepEqual([annulation.type, annulation.action, annulation.cibleId, annulation.concerneSuperAdmin, annulation.avant], ['REMUNERATION', 'SUPPRESSION', saCom.id, true, { attributionsAVenir: [{ dateEffet: J(3), plan: P.nom }] }]);
      assert.deepEqual(await attributionsEnBase(saCom.id), []);
      assert.equal((await ok(appeler('get', `/journal-administration?type=REMUNERATION&cible=${saCom.id}`, undefined, auth('AD')))).total, 0, 'fermée au simple administrateur');
    });

    // Écarte : un compte qui quitte les commerciaux en gardant ses attributions à venir ; une annulation pour un compte qui reste
    // commercial (administrateur « aussi commercial » promu super administrateur, qui garde la marque).
    test('retrait de « aussi commercial » et changement de type qui fait quitter les commerciaux : attributions à venir annulées (journal au motif exact) ; changement de type qui garde la marque « aussi commercial » : rien n’est annulé', async () => {
      await horsDuPassageDeMinuit();
      const P = await creerPlanDuJour();
      // Administrateur « aussi commercial » qui perd la marque (il a eu un plan : date de fin du contrat, Q-I-16).
      const adCom = await creerCompte('ADMIN', 'AD-COM retiré', { estCommercial: true });
      await attribuerDuJour(adCom.id, P.id);
      await attribuerOk(adCom.id, null, F(4));
      let avant = await idsJournal();
      await ok(appeler('patch', `/users/${adCom.id}/est-commercial`, { estCommercial: false, ...FIN }, auth('AD')));
      let entrees = await nouvellesEntrees(avant);
      assert.deepEqual(entrees.map((e) => [e.type, e.action]), [['COMPTE', 'AUSSI_COMMERCIAL'], ['REMUNERATION', 'SUPPRESSION']]);
      assert.deepEqual([entrees[1].avant, entrees[1].detail, entrees[1].auteurId], [{ attributionsAVenir: [{ dateEffet: J(4), plan: null }] }, 'Attributions de plan commercial à venir annulées : le compte n’est plus « aussi commercial ».', comptes.AD.id]);
      assert.deepEqual(await attributionsEnBase(adCom.id), [[J(0), P.id]]);
      // Commercial qui devient conducteur de travaux (attribution à venir seulement : aucun plan eu, pas de date exigée).
      const com = await nouveauCommercial('COM devenu conducteur');
      await attribuerOk(com.id, P.id, F(1));
      avant = await idsJournal();
      await ok(appeler('patch', `/users/${com.id}/role`, { role: 'CONDUCTEUR_TRAVAUX' }, auth('AD')));
      entrees = await nouvellesEntrees(avant);
      assert.deepEqual(entrees.map((e) => [e.type, e.action]), [['COMPTE', 'TYPE_COMPTE'], ['REMUNERATION', 'SUPPRESSION']]);
      assert.deepEqual([entrees[1].avant, entrees[1].detail], [{ attributionsAVenir: [{ dateEffet: J(1), plan: P.nom }] }, 'Attributions de plan commercial à venir annulées : le compte a quitté les commerciaux (changement de type).']);
      assert.deepEqual(await attributionsEnBase(com.id), []);
      // Commercial qui devient administrateur (sans la marque) : il quitte aussi les commerciaux.
      const comAdmin = await nouveauCommercial('COM devenu administrateur');
      await attribuerOk(comAdmin.id, P.id, F(2));
      await ok(appeler('patch', `/users/${comAdmin.id}/role`, { role: 'ADMIN' }));
      assert.deepEqual(await attributionsEnBase(comAdmin.id), []);
      // Administrateur « aussi commercial » promu super administrateur : il garde la marque, rien n'est annulé.
      const promu = await creerCompte('ADMIN', 'AD-COM promu', { estCommercial: true });
      await attribuerOk(promu.id, P.id, F(2));
      avant = await idsJournal();
      await ok(appeler('patch', `/users/${promu.id}/role`, { role: 'SUPERADMIN' }));
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.type, e.action]), [['COMPTE', 'TYPE_COMPTE']]);
      assert.deepEqual(await attributionsEnBase(promu.id), [[J(2), P.id]]);
    });

    // Audit des droits de #1081, R1 : le refus « à soi-même » de l'attribution vaut pour son annulation. Écarte : un super
    // administrateur « aussi commercial » qui supprime sa propre attribution à venir (un retrait fixé par un autre) ; un
    // administrateur ou un super administrateur « aussi commercial » qui, en décochant puis recochant sa propre marque, efface ses
    // attributions à venir sans avoir le droit d'écrire les plans ; à l'inverse, un retrait de marque refusé sans attribution à
    // venir, ou quand un autre compte le fait.
    // Sous-lot I-2a-1 (Q-I-16 ; cadrage d'I-2a v2) : un compte qui a eu un plan (attribution du jour) ne se retire pas lui-même des
    // commerciaux, avec ou sans date (403, refus de la fin du contrat, rendu avant celui des attributions à venir) ; un autre compte
    // le fait, avec la date. Les cas du refus des attributions à venir portent donc sur des comptes sans plan eu (attributions à
    // venir seulement).
    test('annulation à soi-même refusée (403, sans écriture) : suppression de sa propre attribution à venir ; retrait de sa propre marque « aussi commercial » tant qu’une attribution est à venir, ou après avoir eu un plan ; admis par un autre compte (avec la date de fin du contrat si le compte a eu un plan), ou sans attribution à venir ni plan eu', async () => {
      await horsDuPassageDeMinuit();
      const P = await creerPlanDuJour({ nom: nomPlan('P soi-même') });
      // Super administrateur « aussi commercial » : son retrait à venir, posé par un autre, ne se supprime que par un autre.
      const saCom = await creerCompte('SUPERADMIN', 'SA-COM soi-même', { estCommercial: true });
      await attribuerOk(saCom.id, P.id, F(1));
      const retrait = await attribuerOk(saCom.id, null, F(5));
      await sansEcriture(() => appeler('delete', `/plans-commerciaux/attributions/${retrait.id}`, undefined, saCom.auth), 403, REFUS.soiAnnulation, 'suppression de sa propre attribution à venir');
      await sansEcriture(() => appeler('patch', `/users/${saCom.id}/est-commercial`, { estCommercial: false }, saCom.auth), 403, REFUS.quitterSoi, 'super administrateur qui retire sa propre marque');
      assert.deepEqual(await attributionsEnBase(saCom.id), [[J(1), P.id], [J(5), null]]);
      await ok(appeler('delete', `/plans-commerciaux/attributions/${retrait.id}`), 204);
      assert.deepEqual(await attributionsEnBase(saCom.id), [[J(1), P.id]]);
      // Administrateur « aussi commercial » (sans droit d'écriture sur les plans) : sa marque ne se retire pas par lui-même tant
      // qu'une attribution est à venir.
      const adCom = await creerCompte('ADMIN', 'AD-COM soi-même', { estCommercial: true });
      await attribuerOk(adCom.id, P.id, F(1));
      await attribuerOk(adCom.id, null, F(4));
      await sansEcriture(() => appeler('patch', `/users/${adCom.id}/est-commercial`, { estCommercial: false }, adCom.auth), 403, REFUS.quitterSoi, 'administrateur qui retire sa propre marque');
      assert.deepEqual(await attributionsEnBase(adCom.id), [[J(1), P.id], [J(4), null]]);
      // Par un autre administrateur : admis, attributions à venir annulées (règle 7) ; aucun plan eu, pas de date exigée.
      await ok(appeler('patch', `/users/${adCom.id}/est-commercial`, { estCommercial: false }, auth('AD')));
      assert.deepEqual(await attributionsEnBase(adCom.id), []);
      // Sans attribution à venir ni plan eu : il retire et remet lui-même sa marque.
      await ok(appeler('patch', `/users/${adCom.id}/est-commercial`, { estCommercial: true }, adCom.auth));
      await ok(appeler('patch', `/users/${adCom.id}/est-commercial`, { estCommercial: false }, adCom.auth));
      // Administrateur « aussi commercial » qui a eu un plan (attribution du jour), et un retrait à venir : il ne se retire pas lui-
      // même, avec ou sans date (refus de la fin du contrat, avant celui des attributions à venir) ; un autre administrateur le fait,
      // la date exigée.
      const adComPlan = await creerCompte('ADMIN', 'AD-COM soi-même plan eu', { estCommercial: true });
      await attribuerDuJour(adComPlan.id, P.id);
      await attribuerOk(adComPlan.id, null, F(4));
      await sansEcriture(() => appeler('patch', `/users/${adComPlan.id}/est-commercial`, { estCommercial: false }, adComPlan.auth), 403, REFUS.finSoi, 'administrateur qui a eu un plan et retire sa propre marque');
      await sansEcriture(() => appeler('patch', `/users/${adComPlan.id}/est-commercial`, { estCommercial: false, ...FIN }, adComPlan.auth), 403, REFUS.finSoi, 'même retrait, avec sa propre date');
      await sansEcriture(() => appeler('patch', `/users/${adComPlan.id}/est-commercial`, { estCommercial: false }, auth('AD')), 400, REFUS.finRequise, 'retrait par un autre, sans la date');
      await ok(appeler('patch', `/users/${adComPlan.id}/est-commercial`, { estCommercial: false, ...FIN }, auth('AD')));
      assert.deepEqual(await attributionsEnBase(adComPlan.id), [[J(0), P.id]]);
      // Le même refus pour le super administrateur « aussi commercial » qui a eu un plan, sans attribution à venir.
      const saComPlan = await creerCompte('SUPERADMIN', 'SA-COM soi-même plan eu', { estCommercial: true });
      await attribuerDuJour(saComPlan.id, P.id);
      await sansEcriture(() => appeler('patch', `/users/${saComPlan.id}/est-commercial`, { estCommercial: false, ...FIN }, saComPlan.auth), 403, REFUS.finSoi, 'super administrateur qui a eu un plan et retire sa propre marque');
    });

    // Audit des droits de #1081, N6 (paramètre etaitSuperAdmin de annulerAttributionsSiPlusCommercial) : un super administrateur
    // « aussi commercial » rétrogradé par un autre super administrateur vers un type hors administration quitte les commerciaux, et
    // ses attributions à venir sont annulées (règle 7). L'entrée de cette annulation suit la visibilité de celle du changement de
    // type (journaliserDroitsCompte : concernée dès que le type d'avant est super administrateur) : fermée au simple administrateur
    // et au directeur. Écarte : une entrée qui relirait le type d'après (conducteur de travaux) et s'ouvrirait au simple
    // administrateur, qui lirait alors le plan d'un super administrateur ; à l'inverse (témoin), une entrée fermée pour un
    // administrateur « aussi commercial » rétrogradé, qui n'a jamais été super administrateur. Le même compte qui se rétrograde
    // lui-même tant qu'une attribution est à venir est refusé (audit des droits de #1081, R1 : 403, sans écriture, et non 500).
    // Sous-lot I-2a-1 (Q-I-16) : ayant eu un plan (attribution du jour, posée en mode réplica, sans entrée au journal), il est
    // refusé par la règle de la fin du contrat, rendue avant celle des attributions à venir, et l'autre super administrateur
    // fournit la date ; le refus des attributions à venir est gardé par un second super administrateur sans plan eu.
    test('super administrateur « aussi commercial » rétrogradé par un autre super administrateur vers un type hors administration : l’annulation de ses attributions à venir est journalisée comme concernant un super administrateur, fermée au simple administrateur et au directeur comme l’entrée du changement de type ; refusée (403) s’il se rétrograde lui-même', async () => {
      await horsDuPassageDeMinuit();
      const P = await creerPlanDuJour({ nom: nomPlan('P rétrogradé') });
      const saCom = await creerCompte('SUPERADMIN', 'SA-COM rétrogradé', { estCommercial: true });
      await attribuerDuJour(saCom.id, P.id);
      await attribuerOk(saCom.id, null, F(4));
      const retrograder = (id, en, extra = {}) => appeler('patch', `/users/${id}/role`, { role: 'CONDUCTEUR_TRAVAUX', ...extra }, en);
      // Par lui-même : refusé, type, marque, date et attributions inchangés, avec ou sans sa propre date.
      await sansEcriture(() => retrograder(saCom.id, saCom.auth), 403, REFUS.finSoi, 'super administrateur « aussi commercial » qui a eu un plan et se rétrograde lui-même');
      await sansEcriture(() => retrograder(saCom.id, saCom.auth, FIN), 403, REFUS.finSoi, 'même rétrogradation, avec sa propre date');
      // Sans plan eu, avec une attribution à venir : refus des attributions à venir (audit des droits de #1081, R1).
      const saComAVenir = await creerCompte('SUPERADMIN', 'SA-COM rétrogradé à venir', { estCommercial: true });
      await attribuerOk(saComAVenir.id, P.id, F(2));
      await sansEcriture(() => retrograder(saComAVenir.id, saComAVenir.auth), 403, REFUS.quitterSoi, 'super administrateur « aussi commercial » sans plan eu qui se rétrograde lui-même');
      // Par un autre super administrateur : la date exigée ; puis admis, attribution à venir annulée, celle du jour reste.
      await sansEcriture(() => retrograder(saCom.id, auth('SA2')), 400, REFUS.finRequise, 'rétrogradation par SA2 sans la date');
      let avant = await idsJournal();
      const { res, tables } = await ecritureAdmise(() => retrograder(saCom.id, auth('SA2'), FIN), 200, 'rétrogradation par SA2');
      assert.deepEqual([res.body.role, res.body.estCommercial, tables], ['CONDUCTEUR_TRAVAUX', false, ['AttributionPlanCommercial', 'JournalAdministration', 'User']]);
      assert.deepEqual(await attributionsEnBase(saCom.id), [[J(0), P.id]]);
      const entrees = await nouvellesEntrees(avant);
      assert.deepEqual(entrees.map((e) => [e.type, e.action, e.concerneSuperAdmin]), [['COMPTE', 'TYPE_COMPTE', true], ['REMUNERATION', 'SUPPRESSION', true]]);
      assert.deepEqual(entrees[1], {
        domaine: 'REGLAGES', type: 'REMUNERATION', action: 'SUPPRESSION', cibleId: saCom.id, cibleLibelle: saCom.name,
        avant: { attributionsAVenir: [{ dateEffet: J(4), plan: null }] }, apres: null,
        detail: 'Attributions de plan commercial à venir annulées : le compte a quitté les commerciaux (changement de type).', auteurId: comptes.SA2.id, concerneSuperAdmin: true,
      });
      // Le super administrateur lit l'attribution, le retrait et l'annulation, et le changement de type ; le simple administrateur et
      // le directeur ne lisent ni l'une ni l'autre de ces deux dernières entrées.
      const journalDe = (type, id, en) => ok(appeler('get', `/journal-administration?type=${type}&cible=${id}`, undefined, en));
      // REMUNERATION : le retrait à venir et son annulation (l'attribution du jour, posée en mode réplica, n'a pas d'entrée).
      assert.deepEqual([(await journalDe('REMUNERATION', saCom.id, sa())).total, (await journalDe('COMPTE', saCom.id, sa())).total], [2, 1], 'le super administrateur lit les entrées');
      for (const cle of ['AD', 'DIR']) {
        assert.deepEqual([(await journalDe('REMUNERATION', saCom.id, auth(cle))).total, (await journalDe('COMPTE', saCom.id, auth(cle))).total], [0, 0], `${cle} ne lit ni l’annulation ni le changement de type`);
      }
      // Témoin : administrateur « aussi commercial » rétrogradé par le même auteur ; l'annulation reste ouverte au simple
      // administrateur, comme le changement de type.
      const adCom = await creerCompte('ADMIN', 'AD-COM rétrogradé', { estCommercial: true });
      await attribuerOk(adCom.id, P.id, F(2));
      avant = await idsJournal();
      await ok(retrograder(adCom.id, auth('SA2')));
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.type, e.action, e.concerneSuperAdmin]), [['COMPTE', 'TYPE_COMPTE', false], ['REMUNERATION', 'SUPPRESSION', false]]);
      assert.deepEqual([(await journalDe('REMUNERATION', adCom.id, auth('AD'))).total, (await journalDe('COMPTE', adCom.id, auth('AD'))).total], [2, 1], 'l’administrateur lit l’attribution, l’annulation et le changement de type');
    });

    // Audit des droits de #1081, T1 : choix par défaut 3 (« un compte désactivé ou sorti des commerciaux ne la bloque pas »).
    // Écarte : un compte désactivé, ou un administrateur dont la marque « aussi commercial » est retirée, dont l'attribution du jour
    // resterait en vigueur et bloquerait à tort la désactivation du plan (mutants M14 et M15 de l'audit).
    test('désactivation d’un plan admise quand ses seuls titulaires du jour sont un compte désactivé et un administrateur sorti des commerciaux (choix par défaut 3)', async () => {
      await horsDuPassageDeMinuit();
      const P = await creerPlanDuJour({ nom: nomPlan('P choix 3') });
      const parti = await nouveauCommercial('COM choix 3 parti');
      await attribuerDuJour(parti.id, P.id);
      await ok(appeler('patch', `/users/${parti.id}/actif`, { actif: false, ...FIN }, auth('AD')));
      const sorti = await creerCompte('ADMIN', 'AD-COM choix 3 sorti', { estCommercial: true });
      await attribuerDuJour(sorti.id, P.id);
      await ok(appeler('patch', `/users/${sorti.id}/est-commercial`, { estCommercial: false, ...FIN }, auth('AD')));
      assert.deepEqual([await attributionsEnBase(parti.id), await attributionsEnBase(sorti.id)], [[[J(0), P.id]], [[J(0), P.id]]], 'attributions du jour en vigueur');
      const plan = await ok(appeler('patch', `/plans-commerciaux/${P.id}`, { actif: false }));
      assert.equal(plan.actif, false);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Suppression d'un compte (traçabilité : clés RESTRICT, refus lisible avant la base)
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : un commercial qui a une attribution supprimable (sa rémunération en dépend) ; l'auteur d'un plan, d'une version ou
    // d'une attribution supprimable (preuve de traçabilité) ; à l'inverse, un compte dont les seules attributions, à venir, ont été
    // annulées, gardé à tort.
    test('suppression d’un compte refusée (409, sans écriture) s’il a une attribution, ou s’il est l’auteur d’un plan, d’une version ou d’une attribution ; admise une fois ses attributions à venir annulées par sa désactivation', async () => {
      await horsDuPassageDeMinuit();
      const supprimer = (id) => appeler('delete', `/users/${id}`);
      const plan = await creerPlanDuJour();
      // Commercial qui a une attribution (du jour).
      const com = await nouveauCommercial('COM tracé');
      await attribuerDuJour(com.id, plan.id);
      await sansEcriture(() => supprimer(com.id), 409, REFUS.suppressionTracee, 'commercial attribué');
      // Auteur d'un plan seulement.
      const auteurPlan = await creerCompte('SUPERADMIN', 'SA auteur plan');
      await creerPlan({ en: auteurPlan.auth });
      await sansEcriture(() => supprimer(auteurPlan.id), 409, REFUS.suppressionTracee, 'auteur d’un plan');
      // Auteur d'une version seulement (sur un plan créé par le compte de secours).
      const auteurVersion = await creerCompte('SUPERADMIN', 'SA auteur version');
      await ok(appeler('post', `/plans-commerciaux/${plan.id}/versions`, { dateEffet: F(6), ...contenu() }, auteurVersion.auth), 201);
      await sansEcriture(() => supprimer(auteurVersion.id), 409, REFUS.suppressionTracee, 'auteur d’une version');
      // Auteur d'une attribution seulement.
      const auteurAttribution = await creerCompte('SUPERADMIN', 'SA auteur attribution');
      await attribuerOk((await nouveauCommercial()).id, plan.id, F(1), auteurAttribution.auth);
      await sansEcriture(() => supprimer(auteurAttribution.id), 409, REFUS.suppressionTracee, 'auteur d’une attribution');
      // Commercial dont la seule attribution, à venir, est annulée par sa désactivation (aucun plan eu : pas de date exigée) :
      // supprimable.
      const parti = await nouveauCommercial('COM parti');
      await attribuerOk(parti.id, plan.id, F(3));
      await sansEcriture(() => supprimer(parti.id), 409, REFUS.suppressionTracee, 'commercial attribué à venir');
      await ok(appeler('patch', `/users/${parti.id}/actif`, { actif: false }));
      await ok(supprimer(parti.id));
      assert.equal((await sql.query(`SELECT count(*)::int AS n FROM "User" WHERE "id" = $1`, [parti.id])).rows[0].n, 0, 'compte supprimé');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Écritures simultanées (verrou des réglages de rémunération)
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : deux plans homonymes créés ensemble ; deux attributions le même jour pour un commercial ; une erreur 500 au lieu du
    // refus nommé.
    test('écritures simultanées : deux créations d’un plan au même nom donnent 201 et 409 ; deux attributions le même jour au même commercial donnent 201 et 409 ; une seule entrée de journal pour chacune', async () => {
      await horsDuPassageDeMinuit();
      const nom = nomPlan('Simultané');
      let avant = await idsJournal();
      const creations = await Promise.all([0, 1].map(() => appeler('post', '/plans-commerciaux', { nom, version: { dateEffet: F(1), ...contenu() } })));
      assert.deepEqual(creations.map((r) => r.status).sort(), [201, 409], JSON.stringify(creations.map((r) => r.body)));
      assert.equal(creations.find((r) => r.status === 409).body.error, REFUS.nomPris);
      assert.equal((await sql.query(`SELECT count(*)::int AS n FROM "PlanCommercial" WHERE lower("nom") = lower($1)`, [nom])).rows[0].n, 1);
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => e.action), ['CREATION']);
      const plan = creations.find((r) => r.status === 201).body;
      const autre = await creerPlan();
      const com = await nouveauCommercial('COM simultané');
      avant = await idsJournal();
      const attributions = await Promise.all([plan.id, autre.id].map((planId) => attribuer(com.id, planId, F(2))));
      assert.deepEqual(attributions.map((r) => r.status).sort(), [201, 409], JSON.stringify(attributions.map((r) => r.body)));
      assert.equal(attributions.find((r) => r.status === 409).body.error, REFUS.attributionMemeJour);
      assert.equal((await attributionsEnBase(com.id)).length, 1);
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => e.action), ['ATTRIBUTION_PLAN']);
    });

    // Audit des droits de #1081, T3 : une attribution et une désactivation simultanées. La désactivation tient le verrou de la
    // ligne du compte (FOR UPDATE de lireCompteVerrouille), puis le désactive ; l'attribution attend ce verrou (FOR SHARE) et, le
    // compte relu inactif, est refusée. Écarte : une attribution à venir écrite pour un compte que la désactivation vient de
    // quitter sans l'annuler (lecture du compte sans verrou, mutant de l'audit).
    test('attribution pendant la désactivation du compte : elle attend le verrou du compte, puis est refusée (400) sans écriture', async () => {
      await horsDuPassageDeMinuit();
      const P = await creerPlan({ nom: nomPlan('P course') });
      const com = await nouveauCommercial('COM course');
      const verrou = new pg.Client({ connectionString: cible.toString() });
      await verrou.connect();
      try {
        await verrou.query('BEGIN');
        await verrou.query('SELECT 1 FROM "User" WHERE "id" = $1 FOR UPDATE', [com.id]);
        const enCours = Promise.resolve(attribuer(com.id, P.id, F(2)));
        let attente = false;
        for (let essaiAttente = 0; essaiAttente < 50 && !attente; essaiAttente += 1) {
          await pause(100);
          attente = (await sql.query(`SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype IN ('tuple', 'transactionid')`)).rows[0].n > 0;
        }
        await verrou.query('UPDATE "User" SET "actif" = false WHERE "id" = $1', [com.id]);
        await verrou.query('COMMIT');
        const res = await enCours;
        assert.ok(attente, 'l’attribution attend le verrou du compte');
        assert.deepEqual([res.status, res.body.error], [400, REFUS.commercialIntrouvable]);
        assert.deepEqual(await attributionsEnBase(com.id), []);
      } finally {
        await verrou.query('ROLLBACK').catch(() => {});
        await verrou.end().catch(() => {});
      }
    });

    // Sous-lot I-3d (commit de code 32be7488 ; consigne de Claude Code du 29-12-2026) : GET /api/plans-commerciaux rend le dernier
    // mois arrêté, clé et dernier jour, sans montant, pour que l'alerte au changement du jour de coupure donne les dates et la durée
    // du premier mois ouvert (réponse de Nelson du 27-12-2026 à Q-I-19 ; R-1102-4 (d) de l'avis de l'expert-comptable sur #1102 :
    // « L'alerte au changement doit donner la durée »). Arrêtés posés par l'API (POST /api/commissions/arretes, super administrateur)
    // sur des mois sans affaire, avant tout le reste de la base : avril 2025 en mois civil, puis mai 2025 avec une coupure au 20.
    // Dernier test du fichier : un arrêté ne s'annule pas, et les tests qui précèdent supposent qu'aucun mois n'est arrêté.
    // Écarte : le premier arrêté rendu au lieu du plus récent ; un dernier jour recalculé avec la coupure actuelle (le 10, et non le
    // 20 figé) ou rendu en instant ISO ; un montant, un relevé ou d'autres champs de l'arrêté rendus ; une valeur propre au lecteur ;
    // la clé ajoutée à « mon plan ».
    test('GET /api/plans-commerciaux rend le dernier mois arrêté (clé et dernier jour figé, sans montant) : null sans arrêté ; le plus récent après deux arrêtés, inchangé par un nouveau jour de coupure ; mêmes valeurs pour chaque lecteur ; « mon plan » ne le rend pas', async () => {
      await horsDuPassageDeMinuit();
      const regler = async (faitGenerateur, jourCoupure) => ok(appeler('put', '/plans-commerciaux/reglages', { faitGenerateur, jourCoupure }));
      const enBase = async () => (await sql.query(`SELECT "mois", "dernierJour"::text AS "dernierJour" FROM "ArreteCommission" ORDER BY "mois"`)).rows;
      const dernierLu = async (attendu, quoi) => {
        for (const qui of LECTEURS) {
          const corps = await ok(appeler('get', '/plans-commerciaux', undefined, auth(qui)));
          assert.deepEqual(corps.dernierArrete, attendu, `${qui}, ${quoi}`);
          if (attendu) assert.ok(Object.values(corps.dernierArrete).every((v) => typeof v === 'string'), `${qui}, ${quoi} : aucun montant`);
        }
      };
      try {
        assert.deepEqual(await enBase(), [], 'aucun arrêté avant ce test');
        await dernierLu(null, 'sans arrêté');
        // Avril 2025, mois civil : du 01-04-2025 au 30-04-2025.
        await regler('COMMANDE', null);
        assert.equal((await ok(appeler('post', '/commissions/arretes', { mois: '2025-04' }), 201)).mois, '2025-04');
        await dernierLu({ mois: '2025-04', dernierJour: '2025-04-30' }, 'après l’arrêté d’avril 2025');
        // Mai 2025, coupure au 20 : du 01-05-2025 au 20-05-2025 (premier mois ouvert après avril).
        await regler('COMMANDE', 20);
        assert.equal((await ok(appeler('post', '/commissions/arretes', { mois: '2025-05' }), 201)).mois, '2025-05');
        assert.deepEqual(await enBase(), [{ mois: '2025-04', dernierJour: '2025-04-30' }, { mois: '2025-05', dernierJour: '2025-05-20' }]);
        await dernierLu({ mois: '2025-05', dernierJour: '2025-05-20' }, 'après l’arrêté de mai 2025');
        // Nouveau jour de coupure : le dernier jour arrêté reste celui figé par l'arrêté.
        await regler('COMMANDE', 10);
        await dernierLu({ mois: '2025-05', dernierJour: '2025-05-20' }, 'coupure changée après l’arrêté');
        // « Mon plan » ne rend pas le dernier arrêté (clés inchangées).
        const monPlan = await ok(appeler('get', '/plans-commerciaux/mon-plan', undefined, auth('AD-COM')));
        assert.deepEqual(Object.keys(monPlan).sort(), ['attribution', 'attributionsAVenir', 'jour', 'reglages', 'version', 'versionsAVenir']);
      } finally {
        await regler(null, null);
      }
    });
  });
}
