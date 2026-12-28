// Lot (i), sous-lot I-3a : ajouts du serveur pour l'écran des commissions de l'administration (cadrage d'I-3, version 2, #1080,
// commentaire 8157037985, § 3, « Serveur (ajouts en décimal, sans réécrire un relevé figé) », et § 4, « Tests d'I-3a » ; consigne de
// Claude Code du 28-12-2026 au rédacteur des tests, commit de code cb77e88e).
//
// Décisions et réserves appliquées :
//  - prochain mois à arrêter (B1 du contrôle de cohérence avant le code) : « avec un arrêté, le mois qui suit le dernier ; sans
//    arrêté, le mois le plus ancien qui a une affaire ou une prime de suivi marquée (règle du refus du premier arrêté), à défaut le
//    mois de commission du jour (fuseau et coupure de la société) ; avec ses bornes et l'indication "terminé" » ; règle du refus du
//    premier arrêté : réponse de Nelson du 28-12-2026 à R-1102-2, « Refuser ce premier arrêté » ; règle 12 du lot (mois de
//    commission, coupure comprise) ; règle 10 (lecture par le super administrateur, l'administrateur et le directeur ; Q-I-11) ;
//  - montant par différence affiché (R-1102-4 b de l'avis de l'expert-comptable sur #1102) : « arrondi au centime du total avec
//    l'affaire, moins arrondi du total sans elle, plancher à zéro ; calculé à la lecture à partir du total exact et du montant par
//    différence exact, au mois ouvert, au mois arrêté et dans un complément » ; exemple 5 de l'avis (affaire en perte après la fin
//    du contrat : −50,00 € exact, affiché 0) et exemple 7 (5,01 €, et non l'arrondi de la différence exacte, 5,00 €) ;
//  - indicateur du mois de transition (R-1102-4 d ; Q-I-19, « Mois ajusté, objectifs entiers ») : « premier mois ouvert dont les
//    bornes diffèrent du mois normal », et son relevé figé ;
//  - montant recalculé d'un complément, au centime (texte de R-1106-2 a de l'avis sur #1106 : « mois recalculé X € »), lu tel quel
//    par l'écran (R-1102-4 c) ;
//  - note des régularisations négatives rendue avec chaque lecture (R-1104-3 a de l'avis sur #1104 ; texte de R-I2b-1).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles (GET /api/commissions/prochain-arrete, GET /api/commissions,
// GET /api/commissions/mes-commissions, POST /api/commissions/arretes, PUT /api/commerciaux/:id/prime-mensuelle,
// PUT /api/plans-commerciaux/reglages) et du SQL direct sur une base PostgreSQL jetable propre au fichier : chaque réponse en entier
// ou champ par champ, chaque refus avec son statut, son texte exact et sans aucune écriture (empreinte de toute la base) ; chaque
// montant calculé à la main dans le commentaire du test, avec la lecture qu'il écarte ; le relevé figé jamais réécrit (colonnes
// relues en base, en décimal exact).
//
// Ordre : les arrêtés se suivent et ne s'annulent jamais ; les tests forment un scénario joué dans l'ordre, à la commande :
// prochain mois sans arrêté (droits, mois du jour, fuseau, affaires et primes anciennes, coupure), puis arrêtés de 02-2024 à
// 04-2024 (mois civils), 05-2024 et 06-2024 (jour de coupure 20), 07-2024 (montants par différence, mois de transition) et 08-2024
// (compléments) ; enfin, les mois suivants jusqu'au mois du jour, non terminé. Mois de 2024 : toujours terminés.
//
// Données : comme commissions-complements.test.mjs, les pièces datées (signature d'un devis, première clôture, achat, version et
// attribution d'un plan) sont posées en SQL direct, en mode réplica (SET LOCAL session_replication_role), à des jours passés que
// l'API n'écrit pas.
//
// Fichier propre au lot, avec sa base jetable copiée du modèle migré (aides/base-modele.mjs). Sans TEST_DATABASE_URL, il
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Sous-lot I-3a : serveur de l’écran des commissions (prochain mois à arrêter, montant par différence affiché, mois de transition, montant recalculé d’un complément)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts : textes des gardes (http/auth.ts, http/gardes.ts) et du code des arrêtés (commissions/arreteRoutes.ts).
const REFUS = {
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  desactive: 'Ce compte est désactivé.',
  administration: 'Accès réservé aux administrateurs',
  // R-1102-2 (arreteRoutes.ts, refusPremierArrete) : mois nommé en MM-AAAA.
  premierArrete: (mmaaaa) => `Le premier arrêté part du mois le plus ancien qui a une affaire ou une prime de suivi marquée : arrêtez d'abord le mois ${mmaaaa}.`,
  // arreteRoutes.ts, refusNonTermine : lendemain du dernier jour, en JJ-MM-AAAA.
  nonTermine: (jjmmaaaa) => `Ce mois de commission n'est pas terminé : il s'arrête à partir du ${jjmmaaaa}.`,
};
// Texte de R-I2b-1 (regularisations.ts, AIDE_REGULARISATION_NEGATIVE), rendu avec chaque lecture (R-1104-3 a).
const NOTE_REGULARISATION_NEGATIVE = 'Régularisation négative : à réserver à la correction d\'une erreur ou à l\'application d\'une clause du contrat de travail ; jamais une sanction (C. trav. L. 1331-2). Iris ne vérifie pas les limites des retenues sur salaire, que la paie applique.';
const INTITULE = 'Relevé de commissions : état préparatoire à la paie, ne vaut pas bulletin de paie';
// Barèmes des versions (tranches d'I-1a : plafond en euros, null pour la dernière ; taux en %).
const PROGRESSIF = [{ plafond: 10000, taux: 5 }, { plafond: null, taux: 8 }];
const PLAT = (taux) => [{ plafond: null, taux }];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const FUSEAU_PAR_DEFAUT = 'Europe/Paris';

// Calendrier des mois de commission, réécrit ici à part (et non importé du code) : clé AAAA-MM d'un jour selon le jour de coupure
// (le jour J compte dans le mois de sa date, le lendemain dans le mois suivant ; sans coupure, le mois civil), et bornes d'une clé
// (lendemain du jour J du mois précédent, ou le 1er quand J atteint la fin du mois précédent ; jour J de la clé).
const deux = (n) => String(n).padStart(2, '0');
const moisDecale = (cle, n) => {
  const [a, m] = cle.split('-').map(Number);
  const rang = a * 12 + (m - 1) + n;
  return `${Math.floor(rang / 12)}-${deux((rang % 12) + 1)}`;
};
const joursDuMois = (cle) => new Date(Date.UTC(Number(cle.slice(0, 4)), Number(cle.slice(5, 7)), 0)).getUTCDate();
const moisDuJour = (jour, coupure) => (coupure === null || Number(jour.slice(8, 10)) <= coupure ? jour.slice(0, 7) : moisDecale(jour.slice(0, 7), 1));
const bornes = (cle, coupure) => {
  if (coupure === null) return { premierJour: `${cle}-01`, dernierJour: `${cle}-${deux(joursDuMois(cle))}` };
  const precedent = moisDecale(cle, -1);
  return { premierJour: coupure < joursDuMois(precedent) ? `${precedent}-${deux(coupure + 1)}` : `${cle}-01`, dernierJour: `${cle}-${deux(coupure)}` };
};
const jourDans = (fuseau, instant = new Date()) => {
  const parties = new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  const v = (type) => parties.find((p) => p.type === type).value;
  return `${v('year')}-${v('month')}-${v('day')}`;
};
const lendemain = (jour) => new Date(Date.parse(`${jour}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);
const fr = (iso) => iso.split('-').reverse().join('-');
// Un test qui lit le jour de la société ne chevauche pas minuit, dans aucun des fuseaux qu'il emploie.
const horsDuPassageDeMinuit = async (fuseaux = [FUSEAU_PAR_DEFAUT]) => {
  for (const fuseau of fuseaux) {
    const parties = new Intl.DateTimeFormat('en-GB', { timeZone: fuseau, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date());
    const v = (type) => Number(parties.find((p) => p.type === type).value);
    const reste = 86_400_000 - ((v('hour') * 60 + v('minute')) * 60 + v('second')) * 1000;
    if (reste < 180_000) await pause(reste + 2_000);
  }
};

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_i3a_ecran_${randomBytes(6).toString('hex')}`;
    const maintenancePg = new URL(source);
    maintenancePg.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenancePg.toString() });
    let baseCreee = false;
    let sql = null;

    let request; let app; let prisma; let appPrisma; let jwt; let serveur;
    let secours = { id: '', name: '', email: '' };
    let clientId = ''; let clientNom = ''; let categorieId = ''; let fournisseurId = '';
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    let rang = 0;
    const suffixe = () => `${Date.now()}${String((rang += 1)).padStart(4, '0')}`;
    const comptes = {};
    const auth = (cle) => comptes[cle].auth;
    const sa = () => auth('SA');

    const creerCompte = async (role, libelle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `i3a.${libelle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${s}@iris.test`, name: `TEST ${libelle} ${s}`, role, ...extra } });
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
    const lireProchain = (en = sa()) => appeler('get', '/commissions/prochain-arrete', undefined, en);
    const prochain = (en = sa()) => ok(lireProchain(en));
    const arreter = (mois, en = sa()) => appeler('post', '/commissions/arretes', { mois }, en);
    const calcul = (mois, en = sa()) => ok(appeler('get', `/commissions?mois=${encodeURIComponent(mois)}`, undefined, en));
    const lireMes = (mois, en) => ok(appeler('get', `/commissions/mes-commissions?mois=${encodeURIComponent(mois)}`, undefined, en));
    const de = (corps, compte) => {
      const ligne = corps.commerciaux.find((c) => c.commercial.id === compte.id);
      assert.ok(ligne, `${compte.name} : compte calculé en ${corps.mois}`);
      return ligne;
    };
    const regler = (faitGenerateur, jourCoupure = null) => ok(appeler('put', '/plans-commerciaux/reglages', { faitGenerateur, jourCoupure }));
    const marquer = (compte, periode, suiviAdministratif = true, en = auth('AD')) => appeler('put', `/commerciaux/${compte.id}/prime-mensuelle`, { periode, suiviAdministratif }, en);
    const poserFuseau = (fuseau) => sql.query(`UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = 'singleton'`, [fuseau]);

    // --- État de la base ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await sql.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`)).rows.map((t) => t.tablename);
        assert.ok(['ArreteCommission', 'ReleveCommission', 'LigneArreteCommission', 'ComplementCommission', 'PrimeMensuelleCommercial', 'JournalAdministration', 'User'].every((t) => tables.includes(t)) && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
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
    const nombreArretes = async () => (await sql.query('SELECT count(*)::int AS n FROM "ArreteCommission"')).rows[0].n;
    // Colonnes figées d'une affaire sans montant (décimal exact, sans zéros de droite) et du relevé qui la porte.
    const ligneFigee = async (chantier) => (await sql.query(`SELECT a."mois", l."source", l."moisOrigine", l."motifSansMontant" AS motif, trim_scale(l."montantParDifference")::text AS difference,
      trim_scale(r."totalExact")::text AS "totalExact", r."montantDu"::text AS du FROM "LigneArreteCommission" l JOIN "ReleveCommission" r ON r."id" = l."releveId" JOIN "ArreteCommission" a ON a."id" = r."arreteId"
      WHERE l."chantierId" = $1`, [chantier.id])).rows;
    const complementFige = async (mois, compte) => (await sql.query(`SELECT c."moisOrigine", trim_scale(c."recalculExact")::text AS recalcul, c."montantArreteOrigine"::text AS arrete,
      c."complementsAnterieurs"::text AS anterieurs, c."montant"::text AS montant FROM "ComplementCommission" c JOIN "ReleveCommission" r ON r."id" = c."releveId" JOIN "ArreteCommission" a ON a."id" = r."arreteId"
      WHERE a."mois" = $1 AND r."commercialId" = $2`, [mois, compte.id])).rows;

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
    // Plans (structure d'I-1a) : un plan, ses versions datées, l'attribution datée d'un commercial (depuis le 01-01-2024).
    const planDe = async (compte, contenu) => {
      const plan = { id: randomUUID(), nom: `TEST Plan I3a ${suffixe()}` };
      const c = { baremeStandard: [], baremeReduit: [], objectifCaMensuel: 0, primeObjectifCa: 0, objectifMargeMensuel: 0, primeObjectifMarge: 0, primeSuiviAdministratif: 0, ...contenu };
      const versionId = randomUUID();
      await enReplica(
        [`INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())`, [plan.id, plan.nom, secours.id]],
        [`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa", "objectifMargeMensuel", "primeObjectifMarge", "primeSuiviAdministratif", "createdById")
          VALUES ($1, $2, '2024-01-01'::date, $3::jsonb, $4::jsonb, $5::numeric, $6::numeric, $7::numeric, $8::numeric, $9::numeric, $10)`,
        [versionId, plan.id, JSON.stringify(c.baremeStandard), JSON.stringify(c.baremeReduit), String(c.objectifCaMensuel), String(c.primeObjectifCa), String(c.objectifMargeMensuel), String(c.primeObjectifMarge), String(c.primeSuiviAdministratif), secours.id]],
        [`INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, '2024-01-01'::date, $4)`, [randomUUID(), compte.id, plan.id, secours.id]],
      );
      return { ...plan, versionId };
    };
    // Affaire : chantier du commercial ; avec `signeLe` (jour), le devis signé ce jour-là (au total HT donné, texte décimal exact)
    // converti en ce chantier ; sans devis : repli de la commande sur la fin des travaux (première clôture), base marge (vendu −
    // achats) ; `achats` : [[jour, montant HT]].
    const poserAffaire = async ({ commercial, nom = 'Affaire', signeLe = null, totalHt = '0', vendu = totalHt, statut = 'EN_COURS', premiereCloture = null, achats = [] }) => {
      const s = suffixe();
      const chantier = { id: randomUUID(), nom: `TEST I3a ${nom} ${s}`, devis: null };
      const requetes = [[
        `INSERT INTO "Chantier" ("id", "nom", "client", "clientId", "dateDebut", "dateFin", "premiereClotureLe", "statut", "budgetGlobalVendu", "baremeReduit", "commercialId", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, '2024-01-02T00:00:00.000Z'::timestamp, $5::timestamp, $6::date, $7, $8::numeric, false, $9, '2024-01-15T09:00:00.000Z'::timestamp, now())`,
        [chantier.id, chantier.nom, clientNom, clientId, premiereCloture, premiereCloture, statut, String(vendu), commercial.id],
      ]];
      if (signeLe) {
        chantier.devis = { id: randomUUID(), dossierId: randomUUID(), numero: `TEST-D-I3A-${s}` };
        requetes.push(
          [`INSERT INTO "Devis" ("id", "dossierId", "numero", "version", "clientId", "objet", "statut", "totalHt", "totalTva", "totalTtc", "commercialId", "updatedAt")
            VALUES ($1, $2, $3, 1, $4, $5, 'ACCEPTE', $6::numeric, round($6::numeric * 0.2, 2), round($6::numeric * 1.2, 2), $7, now())`,
          [chantier.devis.id, chantier.devis.dossierId, chantier.devis.numero, clientId, `TEST Devis I3a ${s}`, String(totalHt), commercial.id]],
          [`INSERT INTO "DevisSignature" ("id", "devisId", "enregistreParId", "signataire", "empreinte", "signeLe", "fuseauHoraire") VALUES ($1, $2, $3, 'TEST Signataire I3a', $4, $5::timestamp, 'Europe/Paris')`,
            [randomUUID(), chantier.devis.id, secours.id, `empreinte-i3a-${s}`, `${signeLe}T09:00:00.000Z`]],
          [`INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang") VALUES ($1, $2, $3, 'CHANTIER', $4, 1)`,
            [randomUUID(), chantier.devis.id, chantier.devis.dossierId, chantier.id]],
        );
      }
      for (const [jour, montant] of achats) {
        requetes.push([`INSERT INTO "AchatReel" ("id", "chantierId", "categorieId", "fournisseurId", "createdById", "date", "description", "montantHT", "updatedAt", "updatedById")
          VALUES ($1, $2, $3, $4, $5, $6::timestamp, 'TEST achat I3a', $7::numeric, now(), $5)`, [randomUUID(), chantier.id, categorieId, fournisseurId, secours.id, `${jour}T00:00:00.000Z`, String(montant)]]);
      }
      await enReplica(...requetes);
      return chantier;
    };
    const signee = (commercial, nom, jour, totalHt) => poserAffaire({ commercial, nom, signeLe: jour, totalHt });
    // Affaire sans devis, close au jour donné : vendu et achats (base marge, éventuellement négative).
    const close = (commercial, nom, jour, vendu, achat) => poserAffaire({ commercial, nom, vendu, statut: 'TERMINE', premiereCloture: jour, achats: [[jour, achat]] });

    // Réponse attendue de GET /api/commissions/prochain-arrete.
    const attenduProchain = ({ mois, coupure, aujourdhui, premier, bornesDuMois = bornes(mois, coupure) }) => ({
      mois, premierJour: bornesDuMois.premierJour, dernierJour: bornesDuMois.dernierJour, termine: bornesDuMois.dernierJour < aujourdhui,
      moisDuJour: moisDuJour(aujourdhui, coupure), premier,
    });
    // Affaire sans montant lue, ramenée à ses valeurs : [affaire, motif, base, montant par différence exact, montant affiché].
    const sansMontant = (l) => [l.chantierId, l.motif, l.base, l.montantParDifference, l.montantParDifferenceAffiche];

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
      sql = new pg.Client({ connectionString: cible.toString(), application_name: 'iris-test-commissions-ecran' });
      await sql.connect();
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, email: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      comptes.SA = { ...secours, auth: entete(jwt.sign({ id: secours.id }, process.env.JWT_SECRET)) };
      comptes.AD = await creerCompte('ADMIN', 'AD');
      comptes['AD-COM'] = await creerCompte('ADMIN', 'AD-COM', { estCommercial: true });
      comptes['AD-DESACTIVE'] = await creerCompte('ADMIN', 'AD-DESACTIVE', { actif: false });
      for (const [cle, role] of [['DIR', 'DIRECTEUR'], ['RESP', 'RESPONSABLE'], ['CT', 'CONDUCTEUR_TRAVAUX'], ['TECH', 'TECHNICIEN'], ['AT', 'ASSISTANTE_TECHNIQUE'], ['COM', 'COMMERCIAL'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE']]) {
        comptes[cle] = await creerCompte(role, cle);
      }
      clientId = randomUUID(); clientNom = `TEST Client écran ${suffixe()}`;
      categorieId = randomUUID(); fournisseurId = randomUUID();
      await enReplica(
        [`INSERT INTO "Client" ("id", "raisonSociale", "updatedAt") VALUES ($1, $2, now())`, [clientId, clientNom]],
        [`INSERT INTO "Categorie" ("id", "nom") VALUES ($1, $2)`, [categorieId, `TEST Catégorie I3a ${suffixe()}`]],
        [`INSERT INTO "Fournisseur" ("id", "nom", "updatedAt") VALUES ($1, $2, now())`, [fournisseurId, `TEST Fournisseur I3a ${suffixe()}`]],
      );
      // Réglages de la société lus une première fois (getCompanySettings crée sa ligne), au fuseau par défaut : l'empreinte des
      // refus ne compte ensuite que les écritures des appels.
      await calcul('2024-01');
      await prochain();
      await poserFuseau(FUSEAU_PAR_DEFAUT);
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
    // Prochain mois à arrêter, sans arrêté (cadrage d'I-3, version 2, § 3, « Serveur » ; B1 du contrôle de cohérence)
    // ------------------------------------------------------------------------------------------------------------------

    // Règle 10 (Q-I-11, « Oui, telles quelles ») : lecture des relevés par le super administrateur, l'administrateur et le
    // directeur ; cadrage d'I-3, § 1 : routes « en session seulement ». La route rend le même corps aux trois types (et à
    // l'administrateur « aussi commercial »). Écarte : une lecture ouverte au commercial, au directeur commercial ou au comptable ;
    // une clé d'intégration admise ; une route /api/v1 ; une lecture qui écrit.
    test('GET /api/commissions/prochain-arrete : 401 sans session, jeton invalide, compte désactivé ou clé d’intégration ; aucune route /api/v1 ; 403 hors de l’administration ; 200 et même corps pour le super administrateur, l’administrateur (aussi commercial ou non) et le directeur, sans écriture', async () => {
      await sansEcriture(() => request(app).get('/api/commissions/prochain-arrete'), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => request(app).get('/api/commissions/prochain-arrete').set('Authorization', 'Bearer jeton-invalide'), 401, REFUS.session, 'jeton invalide');
      await sansEcriture(() => lireProchain(auth('AD-DESACTIVE')), 401, REFUS.desactive, 'administrateur désactivé');
      const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST Clé I3a ${suffixe()}`, scopes: ['clients:read', 'chantiers:read'] }), 201);
      await sansEcriture(() => request(app).get('/api/commissions/prochain-arrete').set('Authorization', `Bearer ${cle.apiKey}`), 401, REFUS.session, 'clé d’intégration');
      const v1 = await request(app).get('/api/v1/commissions/prochain-arrete').set('Authorization', `Bearer ${cle.apiKey}`);
      assert.equal(v1.status, 404, 'aucune route par clé');
      for (const qui of ['COM', 'DC', 'AC', 'AT', 'CT', 'RESP', 'TECH', 'CPT']) {
        await sansEcriture(() => lireProchain(auth(qui)), 403, REFUS.administration, qui);
      }
      await horsDuPassageDeMinuit();
      const corps = {};
      for (const qui of ['SA', 'AD', 'AD-COM', 'DIR']) corps[qui] = (await sansEcriture(() => lireProchain(auth(qui)), 200, undefined, qui)).body;
      assert.deepEqual(Object.keys(corps.SA).sort(), ['dernierJour', 'mois', 'moisDuJour', 'premier', 'premierJour', 'termine']);
      for (const qui of ['AD', 'AD-COM', 'DIR']) assert.deepEqual(corps[qui], corps.SA, `${qui} : même réponse que le super administrateur`);
    });

    // Cadrage, § 3 : « sans arrêté, […] à défaut le mois de commission du jour (fuseau et coupure de la société) ». Réglages de
    // l'installation (fait générateur vide, aucun jour de coupure), aucune affaire ni prime : le mois civil du jour de la société
    // (Europe/Paris), ses bornes (le 1er et le dernier jour du mois), non terminé (il contient le jour même), premier arrêté.
    // Exemple au 28-12-2026 : { mois 2026-12, du 2026-12-01 au 2026-12-31, termine false, moisDuJour 2026-12, premier true }.
    // Écarte : un mois terminé annoncé (le bouton d'arrêt proposerait un mois en cours) ; le mois précédent ; une clé MM-AAAA ;
    // premier faux sans arrêté.
    test('sans arrêté, réglages vides, aucune affaire ni prime : le mois de commission du jour (mois civil de la société), ses bornes, non terminé, premier arrêté', async () => {
      await regler(null, null);
      await horsDuPassageDeMinuit();
      const aujourdhui = jourDans(FUSEAU_PAR_DEFAUT);
      assert.deepEqual(await prochain(), attenduProchain({ mois: aujourdhui.slice(0, 7), coupure: null, aujourdhui, premier: true }));
      assert.equal((await prochain()).termine, false, 'le mois du jour n’est jamais terminé');
    });

    // Règle 12 du lot (mois de commission, coupure comprise) : avec un jour de coupure J, le jour du mois de la société après J
    // appartient au mois suivant. Fait générateur réglé, aucune donnée : toujours le mois du jour, selon la coupure. Exemple au
    // 28-12-2026, coupure 20 : { mois 2027-01, du 2026-12-21 au 2027-01-20, termine false, moisDuJour 2027-01 } ; coupure 28 :
    // { mois 2026-12, du 2026-11-29 au 2026-12-28 }. Écarte : le mois civil malgré la coupure ; des bornes civiles ; un mois
    // « le plus ancien » cherché sans aucune donnée.
    test('sans arrêté, fait générateur réglé, aucune donnée : le mois du jour selon le jour de coupure (20, puis 28), avec ses bornes de coupure', async () => {
      for (const coupure of [null, 20, 28]) {
        await regler('COMMANDE', coupure);
        await horsDuPassageDeMinuit();
        const aujourdhui = jourDans(FUSEAU_PAR_DEFAUT);
        const mois = moisDuJour(aujourdhui, coupure);
        assert.deepEqual(await prochain(), attenduProchain({ mois, coupure, aujourdhui, premier: true }), `coupure ${coupure}`);
      }
      await regler('COMMANDE', null);
    });

    // Cadrage, § 3 : « fuseau […] de la société ». Le jour de la société est lu dans son fuseau, et non dans celui de Paris (fuseau
    // par défaut) : le test choisit un fuseau dont le jour diffère de celui de Paris à l'instant du test (Kiritimati, UTC+14, après
    // 11 h à Paris ; Pago Pago, UTC−11, avant 12 h), et un jour de coupure qui sépare les deux jours (le plus petit des deux, s'il ne
    // dépasse pas 28 ; aucune coupure si les deux jours sont dans deux mois civils). Écarte : le jour de Paris ou d'UTC.
    // Limite déclarée : quand les deux jours sont le 29, le 30 ou le 31 d'un même mois, aucun jour de coupure (1 à 28) ne les sépare,
    // et le test ne vérifie alors que le mois rendu au fuseau de la société, sans écarter celui de Paris.
    test('sans arrêté ni donnée : le mois du jour est celui du fuseau de la société (Kiritimati ou Pago Pago), et non celui de Paris', async () => {
      await horsDuPassageDeMinuit([FUSEAU_PAR_DEFAUT, 'Pacific/Kiritimati', 'Pacific/Pago_Pago']);
      const instant = new Date();
      const paris = jourDans(FUSEAU_PAR_DEFAUT, instant);
      let choix = null;
      for (const fuseau of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
        const jour = jourDans(fuseau, instant);
        if (jour === paris) continue;
        const coupure = jour.slice(0, 7) !== paris.slice(0, 7) ? null : Math.min(Number(jour.slice(8, 10)), Number(paris.slice(8, 10)));
        if (coupure !== null && coupure > 28) continue;
        choix = { fuseau, jour, coupure };
        break;
      }
      const { fuseau, jour, coupure } = choix ?? { fuseau: 'Pacific/Kiritimati', jour: jourDans('Pacific/Kiritimati', instant), coupure: null };
      if (choix) assert.notEqual(moisDuJour(jour, coupure), moisDuJour(paris, coupure), 'témoin : les deux fuseaux donnent deux mois');
      await regler('COMMANDE', coupure);
      await poserFuseau(fuseau);
      try {
        assert.deepEqual(await prochain(), attenduProchain({ mois: moisDuJour(jour, coupure), coupure, aujourdhui: jour, premier: true }), `fuseau ${fuseau}, coupure ${coupure}`);
      } finally {
        await poserFuseau(FUSEAU_PAR_DEFAUT);
        await regler('COMMANDE', null);
      }
    });

    // Cadrage, § 3 : « sans arrêté, le mois le plus ancien qui a une affaire […] (règle du refus du premier arrêté) » ; choix 8 du
    // sous-lot I-2b-2b : une affaire « avec ou sans montant ». KA (plan à 10 %) : affaire signée le 15-05-2024 → 05-2024, du
    // 2024-05-01 au 2024-05-31, terminé. Puis KB, sans plan : affaire signée le 10-04-2024 → 04-2024. Écarte : le mois du jour malgré
    // une affaire ancienne ; une affaire sans plan ignorée (le premier arrêté serait refusé sur un mois que l'écran ne propose pas) ;
    // « terminé » faux pour un mois passé.
    test('sans arrêté, une affaire ancienne (comptée, puis sans plan, plus ancienne) : son mois, avec ses bornes, terminé, premier arrêté', async () => {
      await horsDuPassageDeMinuit();
      const aujourdhui = jourDans(FUSEAU_PAR_DEFAUT);
      s.KA = await nouveauCommercial('KA');
      s.PA = await planDe(s.KA, { baremeStandard: PLAT(10), primeSuiviAdministratif: 20 });
      s.A = await signee(s.KA, 'A', '2024-05-15', '1000');
      assert.deepEqual(await prochain(), { mois: '2024-05', premierJour: '2024-05-01', dernierJour: '2024-05-31', termine: true, moisDuJour: moisDuJour(aujourdhui, null), premier: true });
      s.KB = await nouveauCommercial('KB sans plan');
      s.B = await signee(s.KB, 'B', '2024-04-10', '2000');
      assert.deepEqual(de(await calcul('2024-04'), s.KB).sansMontant.map((l) => [l.chantierId, l.motif]), [[s.B.id, 'SANS_PLAN']], 'témoin : affaire sans montant');
      assert.deepEqual(await prochain(), { mois: '2024-04', premierJour: '2024-04-01', dernierJour: '2024-04-30', termine: true, moisDuJour: moisDuJour(aujourdhui, null), premier: true });
    });

    // Cadrage, § 3 : « ou une prime de suivi marquée ». KA : prime de suivi marquée puis retirée pour 02-2024 (ne compte pas), puis
    // marquée pour 03-2024 (plus ancienne que les affaires) → 03-2024. Écarte : une prime ignorée ; une prime retirée comptée
    // (02-2024).
    test('sans arrêté, une prime de suivi marquée pour un mois plus ancien que les affaires : ce mois (03-2024) ; une prime retirée (02-2024) ne compte pas', async () => {
      await ok(marquer(s.KA, '2024-02', true));
      await ok(marquer(s.KA, '2024-02', false));
      assert.equal((await prochain()).mois, '2024-04', 'prime retirée : sans effet');
      await ok(marquer(s.KA, '2024-03', true));
      const p = await prochain();
      assert.deepEqual([p.mois, p.premierJour, p.dernierJour, p.termine, p.premier], ['2024-03', '2024-03-01', '2024-03-31', true, true]);
    });

    // Cadrage, § 3 : le mois d'une affaire se lit « selon la coupure du jour » (règle du refus du premier arrêté, R-1102-2) ; règle 12.
    // KC (même plan que KA) : affaire signée le 25-02-2024. Sans coupure : 02-2024, du 2024-02-01 au 2024-02-29 (2024 bissextile).
    // Coupure 20 : le 25-02 tombe en 03-2024, du 2024-02-21 au 2024-03-20 (comme la prime de 03-2024). Le refus du premier arrêté
    // nomme le même mois que la route, sans écriture : sous la coupure 20, l'arrêté de 04-2024 est refusé en nommant 03-2024 ; sans
    // coupure, celui de 03-2024 l'est en nommant 02-2024. Écarte : le mois civil de l'affaire sous une coupure ; des bornes civiles ;
    // un écran qui proposerait un mois que l'arrêté refuse ; « 28 » pour le dernier jour de février 2024.
    test('sans arrêté, le mois d’une affaire suit le jour de coupure du jour (02-2024 sans coupure, 03-2024 avec la coupure 20, bornes du 21-02 au 20-03) ; le refus du premier arrêté nomme le même mois, sans écriture', async () => {
      s.KC = await nouveauCommercial('KC');
      s.PC = await planDe(s.KC, { baremeStandard: PLAT(10) });
      s.C = await signee(s.KC, 'C', '2024-02-25', '500');
      let p = await prochain();
      assert.deepEqual([p.mois, p.premierJour, p.dernierJour, p.termine, p.premier], ['2024-02', '2024-02-01', '2024-02-29', true, true]);
      await regler('COMMANDE', 20);
      try {
        p = await prochain();
        assert.deepEqual([p.mois, p.premierJour, p.dernierJour, p.termine, p.premier], ['2024-03', '2024-02-21', '2024-03-20', true, true]);
        await sansEcriture(() => arreter('2024-04'), 409, REFUS.premierArrete('03-2024'), 'premier arrêté de 04-2024, coupure 20');
      } finally {
        await regler('COMMANDE', null);
      }
      assert.equal((await prochain()).mois, '2024-02');
      await sansEcriture(() => arreter('2024-03'), 409, REFUS.premierArrete('02-2024'), 'premier arrêté de 03-2024, sans coupure');
      assert.equal(await nombreArretes(), 0);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Prochain mois à arrêter, avec arrêtés ; mois de transition (R-1102-4 d ; Q-I-19)
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, § 3 : « avec un arrêté, le mois qui suit le dernier ». Le premier arrêté de 02-2024 (le mois rendu) est accepté ; le
    // prochain mois est 03-2024, du 01-03 au 31-03, terminé, et ce n'est plus le premier arrêté ; même réponse à l'administrateur et
    // au directeur. Écarte : le mois de l'arrêté lui-même ; le mois le plus ancien encore cherché après un arrêté (04-2024, l'affaire
    // de KB) ; premier vrai après un arrêté.
    test('avec un arrêté : le mois qui suit le dernier (03-2024 après le premier arrêté de 02-2024), terminé, premier faux ; même réponse à l’administrateur et au directeur', async () => {
      await ok(arreter('2024-02'), 201);
      await horsDuPassageDeMinuit();
      const aujourdhui = jourDans(FUSEAU_PAR_DEFAUT);
      const p = await prochain();
      assert.deepEqual(p, { mois: '2024-03', premierJour: '2024-03-01', dernierJour: '2024-03-31', termine: true, moisDuJour: moisDuJour(aujourdhui, null), premier: false });
      for (const qui of ['AD', 'DIR']) assert.deepEqual(await prochain(auth(qui)), p, qui);
      await ok(arreter('2024-03'), 201);
      assert.deepEqual(await prochain(), { ...p, mois: '2024-04', premierJour: '2024-04-01', dernierJour: '2024-04-30' });
    });

    // Cadrage, § 3 : « Indicateur du mois de transition (premier mois ouvert dont les bornes diffèrent du mois normal) ». Sans
    // changement du jour de coupure, aucun mois n'est de transition : le relevé figé de 04-2024 (mois civil), le mois ouvert 05-2024
    // (du 01-05 au 31-05), pour l'administration comme pour le commercial (KA, /mes-commissions). Écarte : un indicateur vrai pour
    // tout mois ouvert ; l'indicateur absent d'une lecture.
    test('mois de transition, sans changement du jour de coupure : faux au relevé figé (04-2024) et au mois ouvert (05-2024), pour l’administration et pour le commercial', async () => {
      await ok(arreter('2024-04'), 201);
      const fige = await calcul('2024-04');
      assert.deepEqual([fige.statut, fige.premierJour, fige.dernierJour, fige.transition, fige.noteRegularisationNegative], ['ARRETE', '2024-04-01', '2024-04-30', false, NOTE_REGULARISATION_NEGATIVE]);
      const ouvert = await calcul('2024-05');
      assert.deepEqual([ouvert.statut, ouvert.premierJour, ouvert.dernierJour, ouvert.transition, ouvert.noteRegularisationNegative], ['OUVERT', '2024-05-01', '2024-05-31', false, NOTE_REGULARISATION_NEGATIVE]);
      const sien = await lireMes('2024-05', s.KA.auth);
      assert.deepEqual([sien.transition, sien.noteRegularisationNegative], [false, NOTE_REGULARISATION_NEGATIVE]);
      assert.equal((await lireMes('2024-04', s.KA.auth)).transition, false);
    });

    // Q-I-19, « Mois ajusté, objectifs entiers » ; arretes.ts : le premier mois ouvert va du lendemain du dernier jour arrêté au jour
    // de coupure actuel de sa clé. Coupure 20 après l'arrêté de 04-2024 (civil) : 05-2024 va du 01-05 au 20-05 ; le mois normal de
    // la coupure 20 irait du 21-04 au 20-05 : mois de transition (vrai), rendu aussi par /mes-commissions ; le prochain mois à arrêter
    // porte ces bornes ajustées. 06-2024, mois à venir, a ses bornes normales (du 21-05 au 20-06) : faux. Le relevé figé de 04-2024,
    // arrêté sans coupure, reste faux sous la coupure actuelle (le mois normal de 04-2024 selon la coupure 20 irait du 21-03 au
    // 20-04) : l'indicateur d'un relevé figé suit le jour de coupure figé par son arrêté. Écarte : les bornes normales de la coupure
    // pour le mois ouvert ; un indicateur calculé avec la coupure actuelle pour un relevé figé ; un mois à venir marqué de transition.
    test('mois de transition après un changement du jour de coupure (20) : vrai au mois ouvert 05-2024 (du 01-05 au 20-05), et dans /mes-commissions ; prochain mois à arrêter aux bornes ajustées ; faux au mois à venir (06-2024) et au relevé figé de 04-2024', async () => {
      await regler('COMMANDE', 20);
      const ouvert = await calcul('2024-05');
      assert.deepEqual([ouvert.statut, ouvert.premierJour, ouvert.dernierJour, ouvert.reglages.jourCoupure, ouvert.transition], ['OUVERT', '2024-05-01', '2024-05-20', 20, true]);
      assert.equal((await lireMes('2024-05', s.KA.auth)).transition, true, 'commercial : même indicateur');
      for (const qui of ['AD', 'DIR']) assert.equal((await calcul('2024-05', auth(qui))).transition, true, qui);
      const p = await prochain();
      assert.deepEqual([p.mois, p.premierJour, p.dernierJour, p.termine, p.premier], ['2024-05', '2024-05-01', '2024-05-20', true, false]);
      const aVenir = await calcul('2024-06');
      assert.deepEqual([aVenir.premierJour, aVenir.dernierJour, aVenir.transition], ['2024-05-21', '2024-06-20', false]);
      const fige = await calcul('2024-04');
      assert.deepEqual([fige.premierJour, fige.dernierJour, fige.reglages.jourCoupure, fige.transition], ['2024-04-01', '2024-04-30', null, false]);
    });

    // Cadrage, § 3 : l'indicateur vaut aussi pour le relevé figé du mois de transition (« et son relevé figé », arretes.ts). Arrêté de
    // 05-2024 sous la coupure 20 : relevé figé du 01-05 au 20-05, coupure figée 20, transition vraie ; 06-2024 devient le mois ouvert,
    // du 21-05 au 20-06, bornes normales : faux. Arrêté de 06-2024 : relevé figé normal, faux. Puis retour sans coupure : 07-2024 va
    // du 21-06 au 31-07 (mois civil normal : du 01-07 au 31-07) : vrai ; le relevé figé de 06-2024 reste faux (sous l'absence de
    // coupure actuelle, son mois normal irait du 01-06 au 30-06) ; celui de 05-2024 reste vrai. Écarte : l'indicateur d'un relevé figé
    // recalculé avec la coupure du jour ; un relevé figé de transition marqué faux.
    test('mois de transition au relevé figé : vrai pour 05-2024 (coupure figée 20, du 01-05 au 20-05), faux pour 06-2024 ; après le retour au mois civil, 07-2024 (du 21-06 au 31-07) est de transition, les relevés figés gardent leur indicateur', async () => {
      await ok(arreter('2024-05'), 201);
      const mai = await calcul('2024-05');
      assert.deepEqual([mai.statut, mai.premierJour, mai.dernierJour, mai.reglages.jourCoupure, mai.intitule, mai.transition, mai.noteRegularisationNegative], ['ARRETE', '2024-05-01', '2024-05-20', 20, INTITULE, true, NOTE_REGULARISATION_NEGATIVE]);
      assert.equal((await lireMes('2024-05', s.KA.auth)).transition, true, 'commercial : relevé figé de transition');
      const juinOuvert = await calcul('2024-06');
      assert.deepEqual([juinOuvert.statut, juinOuvert.premierJour, juinOuvert.dernierJour, juinOuvert.transition], ['OUVERT', '2024-05-21', '2024-06-20', false]);
      await ok(arreter('2024-06'), 201);
      await regler('COMMANDE', null);
      const juin = await calcul('2024-06');
      assert.deepEqual([juin.statut, juin.premierJour, juin.dernierJour, juin.reglages.jourCoupure, juin.transition], ['ARRETE', '2024-05-21', '2024-06-20', 20, false]);
      assert.equal((await calcul('2024-05')).transition, true, 'relevé figé de 05-2024 : toujours de transition');
      const juillet = await calcul('2024-07');
      assert.deepEqual([juillet.statut, juillet.premierJour, juillet.dernierJour, juillet.transition], ['OUVERT', '2024-06-21', '2024-07-31', true]);
      const p = await prochain();
      assert.deepEqual([p.mois, p.premierJour, p.dernierJour, p.termine, p.premier], ['2024-07', '2024-06-21', '2024-07-31', true, false]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Montant par différence affiché (R-1102-4 b de l'avis sur #1102 ; exemples 5 et 7)
    // ------------------------------------------------------------------------------------------------------------------

    // Jeu de 07-2024 (mois ouvert, du 21-06 au 31-07, à la commande ; plan de chacun depuis le 01-01-2024) :
    //  - K5, parti (désactivé, fin du contrat le 10-07-2024), plan 5 % jusqu'à 10 000,00 € puis 8 %, objectif de CA 10 000,00 €,
    //    prime 300,00 €, suivi 0 (exemple 5 de l'avis) : E5, devis de 6 000,00 € signé le 05-07, comptée → S = 6 000, barème 300,00 € ;
    //    CA 6 000 < 10 000 : pas de prime ; total exact sans F5 : 300. F5, sans devis, vendu 2 000,00 €, achats 3 000,00 €, close le
    //    20-07 (après la fin du contrat) : base marge −1 000. Avec F5 : S = 5 000 → 250,00 € ; CA 8 000 < 10 000 : 250. Montant par
    //    différence exact : 250 − 300 = −50 ; affiché : arrondi(250) − arrondi(300) = −50,00, plancher à zéro → 0. Écarte : −50 affiché
    //    (lu comme une somme due par le salarié parti) ; la valeur absolue, 50.
    //  - K7, actif, fin du contrat le 10-07-2024, plan à 0,5 %, sans objectif (exemple 7) : E7, devis de 1 000,80 € signé le 08-07,
    //    comptée → 5,004 € exact, montant dû 5,00 €. F7, devis de 1 000,40 € signé le 22-07, après la fin du contrat. Avec F7 :
    //    2 001,20 × 0,5 % = 10,006. Différence exacte 5,002 ; affichée : arrondi(10,006) − arrondi(5,004) = 10,01 − 5,00 = 5,01.
    //    Écarte : l'arrondi de la différence exacte (5,00) ; la différence exacte non arrondie (5,002) ; arrondi(avec) − total exact sans
    //    (5,006) ; le total avec seul (10,01).
    //  - K5c, K7c (mêmes plans et dates de fin) et Kr (plan à 10 %, sans fin du contrat) : affaires du mois pour les compléments de
    //    08-2024 (tests suivants) : E5c, 6 000,00 € le 05-07 (300,00 €) ; E7c, 1 000,80 € le 08-07 (5,004 €, montant dû 5,00 €) ;
    //    Ar, 1 000,00 € le 03-07 (100,00 €).
    // Les trois types de l'administration lisent le même corps ; le commercial K7 lit sa ligne par /mes-commissions, identique.
    test('mois ouvert (07-2024) : montant par différence affiché plancher à zéro (exemple 5 : −50,00 € exact, affiché 0) et arrondi comme différence des arrondis (exemple 7 : 5,002 € exact, affiché 5,01 €) ; même lecture pour l’administrateur, le directeur et le commercial', async () => {
      const fin = new Date('2024-07-10T00:00:00.000Z');
      s.K5 = await nouveauCommercial('K5 parti', { actif: false, dateFinContrat: fin });
      s.K7 = await nouveauCommercial('K7', { dateFinContrat: fin });
      s.K5c = await nouveauCommercial('K5c parti', { actif: false, dateFinContrat: fin });
      s.K7c = await nouveauCommercial('K7c', { dateFinContrat: fin });
      s.Kr = await nouveauCommercial('Kr');
      const plan5 = { baremeStandard: PROGRESSIF, objectifCaMensuel: 10000, primeObjectifCa: 300 };
      s.P5 = await planDe(s.K5, plan5);
      s.P7 = await planDe(s.K7, { baremeStandard: PLAT(0.5) });
      s.P5c = await planDe(s.K5c, plan5);
      s.P7c = await planDe(s.K7c, { baremeStandard: PLAT(0.5) });
      s.Pr = await planDe(s.Kr, { baremeStandard: PLAT(10) });
      s.E5 = await signee(s.K5, 'E5', '2024-07-05', '6000');
      s.F5 = await close(s.K5, 'F5', '2024-07-20', '2000', '3000');
      s.E7 = await signee(s.K7, 'E7', '2024-07-08', '1000.80');
      s.F7 = await signee(s.K7, 'F7', '2024-07-22', '1000.40');
      s.E5c = await signee(s.K5c, 'E5c', '2024-07-05', '6000');
      s.E7c = await signee(s.K7c, 'E7c', '2024-07-08', '1000.80');
      s.Ar = await signee(s.Kr, 'Ar', '2024-07-03', '1000');

      const juillet = s.juilletIndicatif = await calcul('2024-07');
      assert.deepEqual([juillet.statut, juillet.transition, juillet.noteRegularisationNegative], ['OUVERT', true, NOTE_REGULARISATION_NEGATIVE]);
      const k5 = de(juillet, s.K5);
      assert.deepEqual(k5.lignes.map((l) => [l.chantierId, l.montantIndicatif]), [[s.E5.id, 300]]);
      assert.deepEqual(k5.sansMontant.map(sansMontant), [[s.F5.id, 'APRES_FIN_CONTRAT', -1000, -50, 0]], 'exemple 5 : −50 exact, 0 affiché');
      assert.deepEqual([k5.objectifs.caAtteint, k5.commission, k5.montantCalcule, k5.montantDu], [false, 300, 300, 300]);
      const k7 = de(juillet, s.K7);
      assert.deepEqual(k7.lignes.map((l) => [l.chantierId, l.montantIndicatif]), [[s.E7.id, 5.004]]);
      assert.deepEqual(k7.sansMontant.map(sansMontant), [[s.F7.id, 'APRES_FIN_CONTRAT', 1000.4, 5.002, 5.01]], 'exemple 7 : 5,002 exact, 5,01 affiché');
      assert.deepEqual([k7.commission, k7.montantCalcule, k7.montantDu], [5.004, 5, 5]);
      for (const [compte, chantier, part, du] of [[s.K5c, s.E5c, 300, 300], [s.K7c, s.E7c, 5.004, 5], [s.Kr, s.Ar, 100, 100]]) {
        const c = de(juillet, compte);
        assert.deepEqual([c.lignes.map((l) => [l.chantierId, l.montantIndicatif]), c.sansMontant, c.montantDu], [[[chantier.id, part]], [], du], compte.name);
      }
      for (const qui of ['AD', 'DIR']) assert.deepEqual(await calcul('2024-07', auth(qui)), juillet, `${qui} : même lecture`);
      const sien = await lireMes('2024-07', s.K7.auth);
      assert.deepEqual(sien.commercial, k7, 'commercial : sa ligne, montant affiché compris');
    });

    // Cadrage, § 3 : « au mois arrêté » ; « sans réécrire un relevé figé » ; « calculé à la lecture à partir du total exact et du
    // montant par différence exact ». Arrêté de 07-2024 : lecture figée égale à la lecture indicative pour les affaires sans montant
    // (−50 → 0 ; 5,002 → 5,01) ; en base, les colonnes figées gardent le montant par différence exact (−50 ; 5,002) et le total exact
    // (300 ; 5,004), et aucune colonne ne porte le montant affiché. Puis le barème de la version de K7 passe de 0,5 % à 1 % (SQL,
    // après l'arrêté) : un recalcul à la lecture donnerait 10,008 sans F7, 20,012 avec, et 20,01 − 10,01 = 10,00 affiché ; la lecture
    // figée garde 5,002 et 5,01. Écarte : un montant affiché recalculé sur les données du jour ; un relevé figé réécrit ; un montant
    // affiché écrit en base.
    test('mois arrêté (07-2024) : montant affiché lu des colonnes figées, égal à la lecture indicative (0 ; 5,01 €) ; colonnes exactes inchangées (−50 ; 5,002) ; un barème changé après l’arrêté n’y change rien', async () => {
      await ok(arreter('2024-07'), 201);
      const fige = await calcul('2024-07');
      assert.deepEqual([fige.statut, fige.intitule, fige.transition, fige.noteRegularisationNegative], ['ARRETE', INTITULE, true, NOTE_REGULARISATION_NEGATIVE]);
      for (const compte of [s.K5, s.K7]) {
        assert.deepEqual(de(fige, compte).sansMontant.map(sansMontant), de(s.juilletIndicatif, compte).sansMontant.map(sansMontant), `${compte.name} : figé = indicatif`);
        assert.equal(de(fige, compte).montantDu, de(s.juilletIndicatif, compte).montantDu);
      }
      assert.deepEqual(await ligneFigee(s.F5), [{ mois: '2024-07', source: 'MOIS', moisOrigine: null, motif: 'APRES_FIN_CONTRAT', difference: '-50', totalExact: '300', du: '300.00' }]);
      assert.deepEqual(await ligneFigee(s.F7), [{ mois: '2024-07', source: 'MOIS', moisOrigine: null, motif: 'APRES_FIN_CONTRAT', difference: '5.002', totalExact: '5.004', du: '5.00' }]);
      const colonnes = (await sql.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('LigneArreteCommission', 'ReleveCommission', 'ComplementCommission') AND column_name ILIKE '%affiche%'`)).rows;
      assert.deepEqual(colonnes, [], 'aucune colonne du montant affiché : il se calcule à la lecture');
      await enReplica([`UPDATE "VersionPlanCommercial" SET "baremeStandard" = $2::jsonb WHERE "id" = $1`, [s.P7.versionId, JSON.stringify(PLAT(1))]]);
      const apres = await calcul('2024-07');
      assert.deepEqual(de(apres, s.K7).sansMontant.map(sansMontant), [[s.F7.id, 'APRES_FIN_CONTRAT', 1000.4, 5.002, 5.01]], 'barème changé : relevé figé inchangé');
      assert.deepEqual([de(apres, s.K7).commission, de(apres, s.K7).montantDu], [5.004, 5]);
      assert.deepEqual(await lireMes('2024-07', s.K7.auth).then((m) => m.commercial.sansMontant.map(sansMontant)), [[s.F7.id, 'APRES_FIN_CONTRAT', 1000.4, 5.002, 5.01]], 'commercial : relevé figé');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Compléments : montant affiché d'une affaire tardive après la fin du contrat, montant recalculé au centime
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, § 3 : « et dans un complément » (total sans l'affaire : « recalcul exact du mois d'origine ») ; texte de R-1106-2 (a) :
    // « mois recalculé X € », montantRecalcule = arrondi au centime du recalcul exact. Affaires tardives de 07-2024 (fait générateur
    // dans les bornes figées, du 21-06 au 31-07), posées après son arrêté, payées au mois ouvert 08-2024 (mois civil normal :
    // transition fausse) par le complément de 07-2024 :
    //  - K7c : F7c, devis de 1 000,40 € signé le 22-07, après la fin du contrat (figée le 10-07 sur le relevé de 07-2024) : listée sans
    //    montant. Recalcul de 07-2024 : 5,004 (E7c seule) ; montant recalculé 5,00 ; montant arrêté 5,00 ; complément
    //    max(0 ; 5,00 − 5,00 − 0) = 0. F7c : différence exacte 5,002 ; affichée 10,01 − 5,00 = 5,01 (exemple 7 dans un complément).
    //    Écarte : la différence exacte arrondie (5,00) ; le total sans pris au mois ouvert (0 : 5,01 − 0 = 10,01 − 0 = 10,01).
    //  - K5c : F5c, sans devis, vendu 2 000,00 €, achats 3 000,00 €, close le 20-07 : base −1 000, sans montant. Recalcul : 300 ;
    //    différence −50 ; affichée 0 (exemple 5 dans un complément). Montant recalculé 300,00 ; complément 0.
    //  - Kr : Br, devis de 500,05 € signé le 15-07, comptée dans le recalcul : 1 500,05 × 10 % = 150,005 exact ; montant recalculé
    //    150,01 (moitié vers le haut) ; montant arrêté 100,00 ; complément 50,01 ; montant dû de 08-2024 : 50,01. Écarte : l'arrondi au
    //    pair (150,00 ; complément 50,00) ; le recalcul exact non arrondi (150,005) ; la troncature (150,00).
    // L'administrateur, le directeur et le commercial (K7c, /mes-commissions) lisent les mêmes valeurs.
    test('mois ouvert (08-2024), compléments de 07-2024 : montant recalculé au centime (150,005 → 150,01 ; 5,004 → 5,00) ; affaire tardive après la fin du contrat : montant affiché sur le recalcul du mois d’origine (5,002 → 5,01 ; −50 → 0)', async () => {
      s.F7c = await signee(s.K7c, 'F7c', '2024-07-22', '1000.40');
      s.F5c = await close(s.K5c, 'F5c', '2024-07-20', '2000', '3000');
      s.Br = await signee(s.Kr, 'Br', '2024-07-15', '500.05');
      const aout = s.aoutIndicatif = await calcul('2024-08');
      assert.deepEqual([aout.statut, aout.premierJour, aout.dernierJour, aout.transition], ['OUVERT', '2024-08-01', '2024-08-31', false]);
      const valeurs = (k) => [k.moisOrigine, k.statutOrigine, k.recalculExact, k.montantRecalcule, k.montantArreteOrigine, k.complementsAnterieurs, k.montant];
      const k7c = de(aout, s.K7c);
      assert.deepEqual(k7c.complements.map(valeurs), [['2024-07', 'ARRETE', 5.004, 5, 5, 0, 0]]);
      assert.deepEqual(k7c.complements[0].sansMontant.map(sansMontant), [[s.F7c.id, 'APRES_FIN_CONTRAT', 1000.4, 5.002, 5.01]], 'exemple 7 dans un complément');
      assert.deepEqual(k7c.complements[0].lignes, []);
      const k5c = de(aout, s.K5c);
      assert.deepEqual(k5c.complements.map(valeurs), [['2024-07', 'ARRETE', 300, 300, 300, 0, 0]]);
      assert.deepEqual(k5c.complements[0].sansMontant.map(sansMontant), [[s.F5c.id, 'APRES_FIN_CONTRAT', -1000, -50, 0]], 'exemple 5 dans un complément');
      const kr = de(aout, s.Kr);
      assert.deepEqual(kr.complements.map(valeurs), [['2024-07', 'ARRETE', 150.005, 150.01, 100, 0, 50.01]]);
      assert.deepEqual(kr.complements[0].lignes.map((l) => [l.chantierId, l.montantIndicatif]), [[s.Br.id, 50.005]]);
      assert.deepEqual([kr.totalComplements, kr.montantDu], [50.01, 50.01]);
      for (const qui of ['AD', 'DIR']) assert.deepEqual(await calcul('2024-08', auth(qui)), aout, `${qui} : même lecture`);
      assert.deepEqual((await lireMes('2024-08', s.K7c.auth)).commercial, k7c, 'commercial : son complément, montants affichés compris');
    });

    // Cadrage, § 3 : « au mois arrêté et dans un complément », calculé à la lecture « depuis les colonnes figées » (recalcul exact figé
    // du complément, montant par différence figé de l'affaire). Arrêté de 08-2024 : compléments figés égaux à la lecture indicative
    // (montant recalculé 5,00, 300,00, 150,01 ; montant affiché 5,01 et 0) ; en base, le recalcul exact figé garde ses décimales
    // (5,004 ; 150,005) et le montant par différence exact de F7c (5,002), source COMPLEMENT, mois d'origine 07-2024. Écarte : un
    // montant recalculé arrondi à l'arrêté puis relu tel quel (le recalcul exact figé serait perdu) ; une affaire tardive sans montant
    // réécrite.
    test('mois arrêté (08-2024) : compléments figés égaux à la lecture indicative (montant recalculé 5,00 / 300,00 / 150,01 ; montant affiché 5,01 / 0) ; recalcul exact et montant par différence gardés en base (5,004 ; 150,005 ; 5,002)', async () => {
      await ok(arreter('2024-08'), 201);
      const fige = await calcul('2024-08');
      assert.deepEqual([fige.statut, fige.transition], ['ARRETE', false]);
      const valeurs = (k) => [k.moisOrigine, k.statutOrigine, k.recalculExact, k.montantRecalcule, k.montantArreteOrigine, k.complementsAnterieurs, k.montant, k.sansMontant.map(sansMontant)];
      for (const compte of [s.K7c, s.K5c, s.Kr]) {
        assert.deepEqual(de(fige, compte).complements.map(valeurs), de(s.aoutIndicatif, compte).complements.map(valeurs), `${compte.name} : figé = indicatif`);
      }
      assert.deepEqual(de(fige, s.K7c).complements.map(valeurs), [['2024-07', 'ARRETE', 5.004, 5, 5, 0, 0, [[s.F7c.id, 'APRES_FIN_CONTRAT', 1000.4, 5.002, 5.01]]]]);
      assert.deepEqual(de(fige, s.Kr).complements.map(valeurs), [['2024-07', 'ARRETE', 150.005, 150.01, 100, 0, 50.01, []]]);
      assert.deepEqual(de(fige, s.K5c).complements.map(valeurs), [['2024-07', 'ARRETE', 300, 300, 300, 0, 0, [[s.F5c.id, 'APRES_FIN_CONTRAT', -1000, -50, 0]]]]);
      assert.deepEqual(await complementFige('2024-08', s.K7c), [{ moisOrigine: '2024-07', recalcul: '5.004', arrete: '5.00', anterieurs: '0.00', montant: '0.00' }]);
      assert.deepEqual(await complementFige('2024-08', s.Kr), [{ moisOrigine: '2024-07', recalcul: '150.005', arrete: '100.00', anterieurs: '0.00', montant: '50.01' }]);
      assert.deepEqual((await ligneFigee(s.F7c)).map((l) => [l.mois, l.source, l.moisOrigine, l.motif, l.difference]), [['2024-08', 'COMPLEMENT', '2024-07', 'APRES_FIN_CONTRAT', '5.002']]);
      assert.deepEqual((await lireMes('2024-08', s.K7c.auth)).commercial.complements.map(valeurs), de(fige, s.K7c).complements.map(valeurs), 'commercial : relevé figé');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Jusqu'au mois du jour : « terminé » faux avec des arrêtés
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, § 3 : « avec ses bornes et l'indication "terminé" » ; écran, point 6 : le bouton « Arrêter le mois » ne s'offre que sur
    // le prochain mois à arrêter « quand il est terminé ». Les mois sont arrêtés un par un, tant que la route les dit terminés, depuis
    // 09-2024 : chaque fois, le mois rendu est celui qui suit le dernier arrêté, et l'arrêté est accepté. Le premier mois non terminé
    // est le mois de commission du jour (sans coupure : le mois civil de la société), et son arrêté est refusé (409, « n'est pas
    // terminé », lendemain de son dernier jour en JJ-MM-AAAA), sans écriture. Écarte : un mois annoncé terminé que l'arrêté refuse ;
    // un mois non terminé annoncé avant le mois du jour ; un mois sauté.
    test('avec des arrêtés jusqu’au mois du jour : chaque mois terminé rendu est celui qui suit le dernier arrêté ; le mois du jour est rendu non terminé, et son arrêté est refusé (409) sans écriture', async () => {
      await horsDuPassageDeMinuit();
      let attendu = '2024-09';
      let p = await prochain();
      for (let tour = 0; p.termine; tour += 1) {
        assert.ok(tour < 120, 'au plus 120 mois jusqu’au mois du jour');
        assert.deepEqual([p.mois, p.premierJour, p.dernierJour, p.premier], [attendu, ...Object.values(bornes(attendu, null)), false], `mois ${attendu}`);
        await ok(arreter(p.mois), 201);
        attendu = moisDecale(attendu, 1);
        p = await prochain();
      }
      const aujourdhui = jourDans(FUSEAU_PAR_DEFAUT);
      assert.deepEqual(p, attenduProchain({ mois: aujourdhui.slice(0, 7), coupure: null, aujourdhui, premier: false }));
      assert.equal(p.mois, attendu, 'aucun mois sauté');
      await sansEcriture(() => arreter(p.mois), 409, REFUS.nonTermine(fr(lendemain(p.dernierJour))), `arrêté de ${p.mois}, non terminé`);
    });
  });
}
