// Lot (i), sous-lot I-3c-1 : « Mes commissions » du commercial, côté serveur (cadrage d'I-3, version 2, #1080, commentaire
// 8157037985, § 2, I-3c : « "Mes commissions" dans Résultat commercial, pour le commercial et l'administrateur "aussi commercial"
// (même composant de relevé, masquage du serveur) » ; consigne de Claude Code du 28-12-2026 au rédacteur des tests, commit de code
// da87a367, qui décrit le comportement attendu de la route).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles (GET /api/commissions/mes-commissions, GET /api/commissions,
// POST /api/commissions/arretes, PUT /api/parametres, PUT /api/plans-commerciaux/reglages) et du SQL direct sur une base PostgreSQL
// jetable propre au fichier :
//  - sans `mois`, la route lit le mois de commission du jour, au fuseau et au jour de coupure de la société (règle 12 du lot : un
//    jour après J compte dans le mois suivant) ; la réponse est celle de `?mois=<ce mois>`, affaires comprises ; elle porte toujours
//    `moisDuJour`, avec ou sans `mois`, au mois ouvert, arrêté ou réputé arrêté ; un `mois` présent mais invalide reste refusé
//    (400, REFUS_MOIS_COMMISSION), sans écriture ; les droits de la route ne changent pas sans `mois` (403 hors des commerciaux, 401
//    sans session ou par clé, aucune route /api/v1) ;
//  - marge commerciale masquée par la société (margeCommercialeActive décochée ; M7 du cadrage d'I-2a, réponse de Nelson du
//    27-12-2026 à Q-I-9, « Oui, comme aujourd'hui ») : une ligne de nature MARGE, base et détail à null, porte `enPerte` (true si
//    sa base est négative, false sinon, base nulle comprise), dans les lignes comptées du mois et des compléments (aucun sur les
//    affaires sans montant, audit des droits de #1116), au mois ouvert comme au relevé figé ; une ligne CA n'a pas ce champ ; la marge visible ne le rend jamais, ni la
//    route de l'administration ; les montants ne changent pas (N-3 de l'avis de l'expert-comptable sur #1110 ; N7 de #1111 :
//    écrire la perte « sans part » au lieu d'une part de 0,00 €) ;
//  - un autre commercial ne lit pas ces lignes.
// Chaque réponse est vérifiée champ par champ ; chaque lecture et chaque refus, sans écriture (empreinte de toute la base) ; chaque
// montant est calculé à la main dans le commentaire du test, avec la lecture qu'il écarte.
//
// Ordre : les arrêtés se suivent et ne s'annulent jamais ; les tests forment un scénario joué dans l'ordre : mois du jour sans
// arrêté (mois civil, coupure, fuseau, mois invalide, droits, isolement), puis 05-2025 au mois ouvert (marge masquée et visible),
// son arrêté (relevé figé), et les compléments de ses affaires tardives au premier mois ouvert (06-2025).
//
// Données : comme commissions-ecran.test.mjs, les pièces datées (signature d'un devis, première clôture, achat, version et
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

const TITRE = 'Sous-lot I-3c-1 : « Mes commissions » du commercial (mois de commission du jour sans mois, moisDuJour, indicateur de perte d’une ligne de marge masquée)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts : textes du code (commissions/moisCommission.ts, plansCommerciaux/metier.ts) et des gardes (http/auth.ts).
const REFUS = {
  mois: 'Mois de commission invalide (attendu « AAAA-MM »).',
  pasCommercial: 'Accès réservé aux commerciaux.',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  desactive: 'Ce compte est désactivé.',
};
const MENTION_REPUTE = 'Mois antérieur au premier arrêté des commissions : réputé arrêté, sans relevé. Les affaires dont le fait générateur y tombe sont reprises au premier mois ouvert, dans un complément calculé pour ce mois.';
const INTITULE = 'Relevé de commissions : état préparatoire à la paie, ne vaut pas bulletin de paie';
const PLAT = (taux) => [{ plafond: null, taux }];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const FUSEAU_PAR_DEFAUT = 'Europe/Paris';

// Calendrier des mois de commission, réécrit ici à part (et non importé du code), comme commissions-ecran.test.mjs : clé AAAA-MM
// d'un jour selon le jour de coupure (le jour J compte dans le mois de sa date, le lendemain dans le mois suivant ; sans coupure,
// le mois civil), et bornes d'une clé.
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
// Un test qui lit le jour de la société ne chevauche pas minuit, dans aucun des fuseaux qu'il emploie. Il ne commence pas non plus
// dans la première minute et demie du jour : une pièce signée « il y a une minute » (Date.now() − 60 s) serait de la veille
// (audit des montants de #1116, passage de vérification : échecs constatés juste après minuit).
const horsDuPassageDeMinuit = async (fuseaux = [FUSEAU_PAR_DEFAUT]) => {
  for (const fuseau of fuseaux) {
    const parties = new Intl.DateTimeFormat('en-GB', { timeZone: fuseau, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date());
    const v = (type) => Number(parties.find((p) => p.type === type).value);
    const ecoule = ((v('hour') * 60 + v('minute')) * 60 + v('second')) * 1000;
    const reste = 86_400_000 - ecoule;
    if (reste < 180_000) await pause(reste + 92_000);
    else if (ecoule < 90_000) await pause(92_000 - ecoule);
  }
};
// Une ligne de nature marge masquée, ramenée à ce que le commercial lit : [affaire, nature, base, détail, indicateur].
const vueMasquee = (l) => [l.chantierId, l.nature, l.base, l.detailBase, Object.hasOwn(l, 'enPerte') ? l.enPerte : 'absent'];
const parAffaire = (lignes) => Object.fromEntries(lignes.map((l) => [l.chantierId, l]));
const sansIndicateur = (lignes) => lignes.map(({ enPerte: _e, base: _b, detailBase: _d, ...reste }) => reste);
// Toutes les lignes d'un relevé (mois, sans montant, compléments), pour chercher un champ partout.
const toutesLesLignes = (c) => [...c.lignes, ...c.sansMontant, ...c.complements.flatMap((k) => [...k.lignes, ...k.sansMontant])];

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_i3c1_mes_${randomBytes(6).toString('hex')}`;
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
      const compte = await prisma.user.create({ data: { email: `i3c1.${libelle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${s}@iris.test`, name: `TEST ${libelle} ${s}`, role, ...extra } });
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };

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
    const lireSansMois = (en) => appeler('get', '/commissions/mes-commissions', undefined, en);
    const lireMes = (mois, en) => ok(appeler('get', `/commissions/mes-commissions?mois=${encodeURIComponent(mois)}`, undefined, en));
    const calcul = (mois, en = sa()) => ok(appeler('get', `/commissions?mois=${encodeURIComponent(mois)}`, undefined, en));
    const de = (corps, compte) => {
      const ligne = corps.commerciaux.find((c) => c.commercial.id === compte.id);
      assert.ok(ligne, `${compte.name} : compte calculé en ${corps.mois}`);
      return ligne;
    };
    const regler = (faitGenerateur, jourCoupure = null) => ok(appeler('put', '/plans-commerciaux/reglages', { faitGenerateur, jourCoupure }));
    const margeActive = (active) => ok(appeler('put', '/parametres', { margeCommercialeActive: active }));
    const poserFuseau = (fuseau) => sql.query(`UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = 'singleton'`, [fuseau]);

    // --- État de la base ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await sql.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`)).rows.map((t) => t.tablename);
        assert.ok(['ArreteCommission', 'ReleveCommission', 'LigneArreteCommission', 'ComplementCommission', 'CompanySettings', 'ParametresRemuneration', 'JournalAdministration', 'User'].every((t) => tables.includes(t)) && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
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
    // Plan à une version, datée du 01-01-2024, attribué au commercial à cette date (structure d'I-1a).
    const planDe = async (compte, contenu) => {
      const plan = { id: randomUUID(), nom: `TEST Plan I3c1 ${suffixe()}` };
      const c = { baremeStandard: [], baremeReduit: [], objectifCaMensuel: 0, primeObjectifCa: 0, objectifMargeMensuel: 0, primeObjectifMarge: 0, primeSuiviAdministratif: 0, ...contenu };
      await enReplica(
        [`INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())`, [plan.id, plan.nom, secours.id]],
        [`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa", "objectifMargeMensuel", "primeObjectifMarge", "primeSuiviAdministratif", "createdById")
          VALUES ($1, $2, '2024-01-01'::date, $3::jsonb, $4::jsonb, $5::numeric, $6::numeric, $7::numeric, $8::numeric, $9::numeric, $10)`,
        [randomUUID(), plan.id, JSON.stringify(c.baremeStandard), JSON.stringify(c.baremeReduit), String(c.objectifCaMensuel), String(c.primeObjectifCa), String(c.objectifMargeMensuel), String(c.primeObjectifMarge), String(c.primeSuiviAdministratif), secours.id]],
        [`INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, '2024-01-01'::date, $4)`, [randomUUID(), compte.id, plan.id, secours.id]],
      );
      return plan;
    };
    // Affaire : chantier du commercial, créé le 15-01-2024 ; avec `signeLe` (instant ISO), le devis signé à cet instant (total HT,
    // texte décimal exact) converti en ce chantier : nature CA ; sans devis, chantier terminé, clos le jour `cloture`, vendu et achat
    // de ce jour : repli de la commande sur la fin des travaux, base marge = vendu − achat (Q-I-5, « CA à la commande, marge sinon »).
    const poserAffaire = async ({ commercial, nom, signeLe = null, totalHt = '0', cloture = null, vendu = totalHt, achat = null }) => {
      const s = suffixe();
      const chantier = { id: randomUUID(), nom: `TEST I3c1 ${nom} ${s}`, devis: null };
      const requetes = [[
        `INSERT INTO "Chantier" ("id", "nom", "client", "clientId", "dateDebut", "dateFin", "premiereClotureLe", "statut", "budgetGlobalVendu", "baremeReduit", "commercialId", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, '2024-01-02T00:00:00.000Z'::timestamp, $5::timestamp, $5::date, $6, $7::numeric, false, $8, '2024-01-15T09:00:00.000Z'::timestamp, now())`,
        [chantier.id, chantier.nom, clientNom, clientId, cloture, cloture ? 'TERMINE' : 'EN_COURS', String(vendu), commercial.id],
      ]];
      if (signeLe) {
        chantier.devis = { id: randomUUID(), dossierId: randomUUID(), numero: `TEST-D-I3C1-${s}` };
        requetes.push(
          [`INSERT INTO "Devis" ("id", "dossierId", "numero", "version", "clientId", "objet", "statut", "totalHt", "totalTva", "totalTtc", "commercialId", "updatedAt")
            VALUES ($1, $2, $3, 1, $4, $5, 'ACCEPTE', $6::numeric, round($6::numeric * 0.2, 2), round($6::numeric * 1.2, 2), $7, now())`,
          [chantier.devis.id, chantier.devis.dossierId, chantier.devis.numero, clientId, `TEST Devis I3c1 ${s}`, String(totalHt), commercial.id]],
          [`INSERT INTO "DevisSignature" ("id", "devisId", "enregistreParId", "signataire", "empreinte", "signeLe", "fuseauHoraire") VALUES ($1, $2, $3, 'TEST Signataire I3c1', $4, $5::timestamp, 'Europe/Paris')`,
            [randomUUID(), chantier.devis.id, secours.id, `empreinte-i3c1-${s}`, signeLe]],
          [`INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang") VALUES ($1, $2, $3, 'CHANTIER', $4, 1)`,
            [randomUUID(), chantier.devis.id, chantier.devis.dossierId, chantier.id]],
        );
      }
      if (achat !== null) {
        requetes.push([`INSERT INTO "AchatReel" ("id", "chantierId", "categorieId", "fournisseurId", "createdById", "date", "description", "montantHT", "updatedAt", "updatedById")
          VALUES ($1, $2, $3, $4, $5, $6::timestamp, 'TEST achat I3c1', $7::numeric, now(), $5)`, [randomUUID(), chantier.id, categorieId, fournisseurId, secours.id, `${cloture}T00:00:00.000Z`, String(achat)]]);
      }
      await enReplica(...requetes);
      return chantier;
    };
    const signee = (commercial, nom, signeLe, totalHt) => poserAffaire({ commercial, nom, signeLe, totalHt });
    const close = (commercial, nom, cloture, vendu, achat) => poserAffaire({ commercial, nom, cloture, vendu, achat });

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
      sql = new pg.Client({ connectionString: cible.toString(), application_name: 'iris-test-mes-commissions' });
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
      comptes['COM-DESACTIVE'] = await creerCompte('COMMERCIAL', 'COM-DESACTIVE', { actif: false });
      for (const [cle, role] of [['DIR', 'DIRECTEUR'], ['RESP', 'RESPONSABLE'], ['CT', 'CONDUCTEUR_TRAVAUX'], ['TECH', 'TECHNICIEN'], ['AT', 'ASSISTANTE_TECHNIQUE'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE']]) {
        comptes[cle] = await creerCompte(role, cle);
      }
      // K : commercial au plan de 10 % (barème standard plat) ; K2 : autre commercial, même barème ; KS : commercial sans plan.
      comptes.K = await creerCompte('COMMERCIAL', 'K');
      comptes.K2 = await creerCompte('COMMERCIAL', 'K2');
      comptes.KS = await creerCompte('COMMERCIAL', 'KS sans plan');
      clientId = randomUUID(); clientNom = `TEST Client mes commissions ${suffixe()}`;
      categorieId = randomUUID(); fournisseurId = randomUUID();
      await enReplica(
        [`INSERT INTO "Client" ("id", "raisonSociale", "updatedAt") VALUES ($1, $2, now())`, [clientId, clientNom]],
        [`INSERT INTO "Categorie" ("id", "nom") VALUES ($1, $2)`, [categorieId, `TEST Catégorie I3c1 ${suffixe()}`]],
        [`INSERT INTO "Fournisseur" ("id", "nom", "updatedAt") VALUES ($1, $2, now())`, [fournisseurId, `TEST Fournisseur I3c1 ${suffixe()}`]],
      );
      await planDe(comptes.K, { baremeStandard: PLAT(10) });
      await planDe(comptes.K2, { baremeStandard: PLAT(10) });
      // Réglages : fait générateur « Commande », sans jour de coupure ; réglages de la société et paramètres lus une première fois
      // (getCompanySettings crée leur ligne), au fuseau par défaut : l'empreinte des lectures ne compte ensuite que leurs écritures.
      await regler('COMMANDE', null);
      await calcul('2024-01');
      await ok(lireSansMois(auth('K')));
      await margeActive(true);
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
    // Mois de commission du jour, sans `mois` (consigne du 28-12-2026 : « sans mois lit le mois de commission du jour (fuseau et
    // jour de coupure de la société, moisDuJour de moisCommission.ts) ; la réponse porte toujours moisDuJour »)
    // ------------------------------------------------------------------------------------------------------------------

    // Montants (barème plat de 10 %) : D1, devis de 1 000,00 € HT signé le 1er du mois du jour ; D2, devis de 234,56 € HT signé à
    // l'instant. Sans coupure, les deux comptent dans le mois du jour : 10 % × 1 234,56 = 123,456 €, montant dû 123,46 €. Écarte :
    // le mois précédent ou suivant lu sans mois ; une réponse étiquetée du mois du jour mais calculée sur un autre mois (les
    // affaires lues le prouvent) ; une réponse sans moisDuJour ; une lecture qui écrit (getCompanySettings, réglages).
    test('sans mois, fait générateur « Commande », sans jour de coupure : le mois civil du jour de la société, ses bornes, moisDuJour égal ; même réponse que ?mois=<ce mois>, affaires du 1er et du jour même comptées (123,46 €) ; sans écriture', async () => {
      await horsDuPassageDeMinuit();
      const aujourdhui = jourDans(FUSEAU_PAR_DEFAUT);
      const mois = aujourdhui.slice(0, 7);
      s.D1 = await signee(comptes.K, 'D1 du 1er', `${mois}-01T09:00:00.000Z`, '1000.00');
      s.D2 = await signee(comptes.K, 'D2 du jour', new Date(Date.now() - 60_000).toISOString(), '234.56');
      s.jourD1 = `${mois}-01`;
      s.jourD2 = aujourdhui;
      const lu = (await sansEcriture(() => lireSansMois(auth('K')), 200, undefined, 'K sans mois')).body;
      assert.deepEqual([lu.mois, lu.moisDuJour, lu.premierJour, lu.dernierJour, lu.statut, lu.indicatif], [mois, mois, `${mois}-01`, `${mois}-${deux(joursDuMois(mois))}`, 'OUVERT', true]);
      assert.equal(lu.commercial.commercial.id, comptes.K.id);
      assert.deepEqual(lu.commercial.lignes.map((l) => l.chantierId).sort(), [s.D1.id, s.D2.id].sort(), 'affaires du mois du jour');
      assert.deepEqual([lu.commercial.commission, lu.commercial.montantDu], [123.456, 123.46]);
      assert.deepEqual(lu, await lireMes(mois, auth('K')), 'même réponse que le mois demandé');
    });

    // Règle 12 du lot (mois de commission, coupure comprise ; réponse de Nelson du 27-12-2026 à Q-I-3, « Un seul jour pour la
    // société ») : avec un jour de coupure J, le jour de la société après J appartient au mois suivant. J = veille du jour (ou 28 à
    // partir du 29) : le mois du jour devient le mois suivant, du lendemain de J au J suivant ; D1 (le 1er) reste dans le mois civil
    // et n'est pas lu, D2 (le jour même) l'est seul : 10 % × 234,56 = 23,456 €, montant dû 23,46 €. J = jour même (jusqu'au 28) : le
    // mois civil, D1 et D2, 123,46 €. Exemple au 28-12-2026 : J = 27 → 01-2027, du 28-12-2026 au 27-01-2027 ; J = 28 → 12-2026, du
    // 29-11-2026 au 28-12-2026. Écarte : le mois civil malgré la coupure (123,46 € au lieu de 23,46 €) ; des bornes civiles ;
    // moisDuJour lu sans la coupure. Limite déclarée : le 1er du mois, aucun J (1 à 28) ne place le jour après J ; du 29 au 31, aucun
    // ne le place à J ou avant : le cas manquant est alors couvert par l'autre passage du fichier un autre jour.
    test('sans mois, avec un jour de coupure : un jour après J compte dans le mois suivant (J = veille du jour), un jour J ou avant dans son mois (J = jour même) ; bornes de coupure, moisDuJour égal, affaires et montant (23,46 € ou 123,46 €) de ce mois ; même réponse que ?mois=<ce mois>', async () => {
      await horsDuPassageDeMinuit();
      const jour = Number(jourDans(FUSEAU_PAR_DEFAUT).slice(8, 10));
      const coupures = [];
      if (jour >= 2) coupures.push(Math.min(jour - 1, 28));
      if (jour <= 28) coupures.push(jour);
      assert.ok(coupures.length >= 1);
      const montants = { '': 0, D1: 100, D2: 23.46, 'D1,D2': 123.46 };
      try {
        for (const coupure of coupures) {
          await regler('COMMANDE', coupure);
          await horsDuPassageDeMinuit();
          const aujourdhui = jourDans(FUSEAU_PAR_DEFAUT);
          const attendu = moisDuJour(aujourdhui, coupure);
          if (coupure < Number(aujourdhui.slice(8, 10))) assert.equal(attendu, moisDecale(aujourdhui.slice(0, 7), 1), 'témoin : le jour après J est dans le mois suivant');
          const lu = (await sansEcriture(() => lireSansMois(auth('K')), 200, undefined, `K sans mois, coupure ${coupure}`)).body;
          const b = bornes(attendu, coupure);
          assert.deepEqual([lu.mois, lu.moisDuJour, lu.premierJour, lu.dernierJour, lu.reglages], [attendu, attendu, b.premierJour, b.dernierJour, { faitGenerateur: 'COMMANDE', jourCoupure: coupure }], `coupure ${coupure}`);
          const lues = [['D1', s.D1, s.jourD1], ['D2', s.D2, s.jourD2]].filter(([, , j]) => moisDuJour(j, coupure) === attendu);
          assert.deepEqual(lu.commercial.lignes.map((l) => l.chantierId).sort(), lues.map(([, a]) => a.id).sort(), `coupure ${coupure} : affaires de ${attendu}`);
          assert.equal(lu.commercial.montantDu, montants[lues.map(([n]) => n).join(',')], `coupure ${coupure} : montant dû`);
          assert.deepEqual(lu, await lireMes(attendu, auth('K')), `coupure ${coupure} : même réponse que le mois demandé`);
        }
      } finally {
        await regler('COMMANDE', null);
      }
    });

    // Consigne : « fuseau […] de la société ». Comme pour le prochain mois à arrêter (commissions-ecran.test.mjs) : un fuseau dont le
    // jour diffère de celui de Paris à l'instant du test (Kiritimati, UTC+14, après 11 h à Paris ; Pago Pago, UTC−11, avant 12 h),
    // et un jour de coupure qui sépare les deux jours (le plus petit des deux, s'il ne dépasse pas 28 ; aucune coupure si les deux
    // jours sont dans deux mois civils). moisDuJour suit le même fuseau, avec ou sans mois. Écarte : le jour de Paris (fuseau par
    // défaut) ou d'UTC. Limite déclarée : quand les deux jours sont le 29, le 30 ou le 31 d'un même mois, aucun jour de coupure ne
    // les sépare, et le test ne vérifie alors que le mois rendu au fuseau de la société, sans écarter celui de Paris.
    test('sans mois : le mois du jour est celui du fuseau de la société (Kiritimati ou Pago Pago), et non celui de Paris ; moisDuJour aussi, avec un mois demandé', async () => {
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
      const attendu = moisDuJour(jour, coupure);
      if (choix) assert.notEqual(attendu, moisDuJour(paris, coupure), 'témoin : les deux fuseaux donnent deux mois');
      await regler('COMMANDE', coupure);
      await poserFuseau(fuseau);
      try {
        const lu = await ok(lireSansMois(auth('K')));
        assert.deepEqual([lu.mois, lu.moisDuJour, lu.premierJour, lu.dernierJour], [attendu, attendu, bornes(attendu, coupure).premierJour, bornes(attendu, coupure).dernierJour], `fuseau ${fuseau}, coupure ${coupure}`);
        const demande = await lireMes('2024-03', auth('K'));
        assert.deepEqual([demande.mois, demande.moisDuJour], ['2024-03', attendu], `fuseau ${fuseau} : moisDuJour avec un mois demandé`);
      } finally {
        await poserFuseau(FUSEAU_PAR_DEFAUT);
        await regler('COMMANDE', null);
      }
    });

    // Consigne : « la réponse porte toujours moisDuJour ». Mois demandé passé (03-2024) et à venir (12-2099) : le mois demandé est lu
    // (mois, bornes), moisDuJour reste le mois de commission du jour (mois civil, sans coupure). Écarte : moisDuJour absent avec un
    // mois ; moisDuJour égal au mois demandé ; le mois du jour lu à la place du mois demandé.
    test('avec un mois demandé (passé ou à venir) : ce mois est lu, et moisDuJour reste le mois de commission du jour ; sans écriture', async () => {
      await horsDuPassageDeMinuit();
      const duJour = jourDans(FUSEAU_PAR_DEFAUT).slice(0, 7);
      for (const mois of ['2024-03', '2099-12']) {
        const lu = (await sansEcriture(() => appeler('get', `/commissions/mes-commissions?mois=${mois}`, undefined, auth('K')), 200, undefined, `K, ${mois}`)).body;
        assert.deepEqual([lu.mois, lu.moisDuJour, lu.premierJour, lu.dernierJour, lu.statut], [mois, duJour, bornes(mois, null).premierJour, bornes(mois, null).dernierJour, 'OUVERT'], mois);
        assert.deepEqual(lu.commercial.lignes, [], `${mois} : aucune affaire de K`);
      }
    });

    // Consigne : « un mois invalide reste refusé (REFUS_MOIS_COMMISSION) ». Seul un mois absent lit le mois du jour : un mois vide,
    // au format affiché à l'écran (MM-AAAA), hors bornes, jour complet, précédé d'une espace ou en double est refusé (Express 5 lit
    // la requête par node:querystring : « mois » répété donne un tableau). Écarte : un mois vide ou illisible remplacé en silence par
    // le mois du jour (l'écran afficherait un autre mois que celui demandé) ; une clé lue au format de l'écran.
    test('mois présent mais invalide (vide, MM-AAAA, 13, jour complet, espace, en double) : 400 au message exact, pour le commercial et l’administrateur « aussi commercial », sans écriture ; seul un mois absent lit le mois du jour', async () => {
      const invalides = ['?mois=', '?mois=12-2026', '?mois=2026-13', '?mois=2026-12-01', '?mois=%202026-12', '?mois=2026-12&mois=2027-01'];
      for (const qui of ['K', 'AD-COM']) {
        for (const requete of invalides) {
          await sansEcriture(() => appeler('get', `/commissions/mes-commissions${requete}`, undefined, auth(qui)), 400, REFUS.mois, `${qui} ${requete}`);
        }
      }
    });

    // Droits de la route (cadrage d'I-3, § 1 : « GET /api/commissions/mes-commissions?mois= (le commercial et l'administrateur
    // "aussi commercial", ses lignes […]) », « en session seulement ») : inchangés sans mois. Écarte : le mois du jour lu (ou une
    // écriture) avant le refus ; l'administration non commerciale admise sans mois ; une clé d'intégration admise ; une route
    // /api/v1 ; un compte commercial désactivé admis.
    test('droits sans mois : 401 sans session, jeton invalide, commercial désactivé ou clé d’intégration ; aucune route /api/v1 ; 403 « Accès réservé aux commerciaux. » à tout compte non commercial, administration comprise ; 200 au commercial et à l’administrateur « aussi commercial » ; sans écriture', async () => {
      const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST Clé I3c1 ${suffixe()}`, scopes: ['clients:read', 'chantiers:read'] }), 201);
      await sansEcriture(() => request(app).get('/api/commissions/mes-commissions'), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => request(app).get('/api/commissions/mes-commissions').set('Authorization', 'Bearer jeton-invalide'), 401, REFUS.session, 'jeton invalide');
      await sansEcriture(() => lireSansMois(auth('COM-DESACTIVE')), 401, REFUS.desactive, 'commercial désactivé');
      await sansEcriture(() => request(app).get('/api/commissions/mes-commissions').set('Authorization', `Bearer ${cle.apiKey}`), 401, REFUS.session, 'clé d’intégration');
      for (const chemin of ['/api/v1/commissions/mes-commissions', '/api/v1/commissions/mes-commissions?mois=2025-05']) {
        assert.equal((await request(app).get(chemin).set('Authorization', `Bearer ${cle.apiKey}`)).status, 404, `${chemin} : aucune route par clé`);
      }
      for (const qui of ['SA', 'AD', 'DIR', 'DC', 'AC', 'AT', 'CT', 'RESP', 'TECH', 'CPT']) {
        await sansEcriture(() => lireSansMois(auth(qui)), 403, REFUS.pasCommercial, `${qui} sans mois`);
      }
      await horsDuPassageDeMinuit();
      const duJour = jourDans(FUSEAU_PAR_DEFAUT).slice(0, 7);
      for (const qui of ['K', 'AD-COM']) {
        const lu = (await sansEcriture(() => lireSansMois(auth(qui)), 200, undefined, `${qui} sans mois`)).body;
        assert.deepEqual([lu.mois, lu.moisDuJour], [duJour, duJour], qui);
        assert.ok(!Object.hasOwn(lu, 'commerciaux'), `${qui} : aucune liste des comptes`);
      }
    });

    // Q-I-9 (« Oui, comme aujourd'hui ») : ses seules lignes. Sans mois, K2 (autre commercial, même plan) lit son relevé du mois du
    // jour, sans aucune affaire de K ; KS (sans plan ni affaire) et l'administrateur « aussi commercial » (sans plan) lisent
    // commercial null, avec moisDuJour. Écarte : la ligne de K rendue à un autre compte ; un relevé inventé pour un compte sans plan.
    test('isolement sans mois : un autre commercial ne lit aucune affaire de K ; un commercial ou un administrateur « aussi commercial » sans plan ni affaire lit commercial null, avec moisDuJour', async () => {
      await horsDuPassageDeMinuit();
      const duJour = jourDans(FUSEAU_PAR_DEFAUT).slice(0, 7);
      const k2 = await ok(lireSansMois(auth('K2')));
      assert.deepEqual([k2.mois, k2.commercial.commercial.id, k2.commercial.lignes, k2.commercial.montantDu], [duJour, comptes.K2.id, [], 0]);
      for (const id of [s.D1.id, s.D2.id, comptes.K.id]) assert.ok(!JSON.stringify(k2).includes(id), `K2 : rien de K (${id})`);
      for (const qui of ['KS', 'AD-COM']) {
        const lu = await ok(lireSansMois(auth(qui)));
        assert.deepEqual([lu.mois, lu.moisDuJour, lu.commercial], [duJour, duJour, null], qui);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Indicateur de perte d'une ligne de marge masquée (consigne : « quand la société masque la marge, une ligne de nature MARGE
    // masquée (base et detailBase à null) porte enPerte: true si sa base est négative, false sinon, dans les lignes, les
    // sans-montant et les compléments ; les lignes CA n'ont pas ce champ ; la marge visible ne change rien » ; N-3 de l'avis de
    // l'expert-comptable sur #1110 ; N7 de #1111)
    // ------------------------------------------------------------------------------------------------------------------

    // 05-2025, mois ouvert (aucun arrêté). Barème plat de 10 % (Q-I-14 : barème du total du mois, réparti au prorata des affaires
    // positives, réponse de Nelson du 28-12-2026 à R-1096-1). K : A1, devis de 1 234,50 € HT signé le 06-05 (CA) ; A2, clos le 12-05,
    // vendu 1 000,00 €, achat 1 370,35 € (marge −370,35 €, perte) ; A3, clos le 14-05, vendu 2 000,00 €, achat 1 382,75 € (marge
    // 617,25 €) ; Z0, clos le 16-05, vendu et achat 500,00 € (marge nulle). S = 1 234,50 − 370,35 + 617,25 + 0 = 1 481,40 € ;
    // commission 148,14 € ; poids des positives P = 1 851,75 € ; parts A1 = 148,14 × 1 234,50 / 1 851,75 = 98,76 €, A3 = 49,38 €,
    // A2 et Z0 = 0. Écarte : la perte ignorée (10 % × 1 851,75 = 185,175 €, montant dû 185,18 €) ; une part négative pour la perte
    // (A2 −37,035 €) ; une base nulle lue comme une perte (Z0 enPerte true, lecture « ≤ 0 ») ; une perte non signalée (enPerte
    // false ou absent, l'écran afficherait une part de 0,00 €) ; l'indicateur posé sur une ligne CA ; la base de marge rendue.
    // KS, sans plan : S1, clos le 13-05, vendu 500,00 €, achat 812,40 € (−312,40 €) ; S2, clos le 15-05, vendu 900,00 €, achat
    // 456,78 € (443,22 €) : affaires listées sans montant (SANS_PLAN), base masquée, sans indicateur (audit des droits de #1116 :
    // ni part ni montant par différence, l'indicateur y serait la seule donnée de marge rendue ; l'écran ne le lit pas).
    test('marge masquée, mois ouvert (05-2025) : ligne de marge en perte enPerte true, base et détail null, sans part ; lignes de marge positive et nulle enPerte false ; ligne de CA sans enPerte, base lue ; sans montant (sans plan) : base masquée, sans indicateur ; montant dû 148,14 € ; sans écriture', async () => {
      s.A1 = await signee(comptes.K, 'A1 CA', '2025-05-06T09:00:00.000Z', '1234.50');
      s.A2 = await close(comptes.K, 'A2 perte', '2025-05-12', '1000.00', '1370.35');
      s.A3 = await close(comptes.K, 'A3 positive', '2025-05-14', '2000.00', '1382.75');
      s.Z0 = await close(comptes.K, 'Z0 nulle', '2025-05-16', '500.00', '500.00');
      s.S1 = await close(comptes.KS, 'S1 perte sans plan', '2025-05-13', '500.00', '812.40');
      s.S2 = await close(comptes.KS, 'S2 positive sans plan', '2025-05-15', '900.00', '456.78');
      s.B = await signee(comptes.K2, 'B de K2', '2025-05-07T09:00:00.000Z', '1000.00');
      await margeActive(false);
      try {
        const k = (await sansEcriture(() => appeler('get', '/commissions/mes-commissions?mois=2025-05', undefined, auth('K')), 200, undefined, 'K, 05-2025, marge masquée')).body.commercial;
        const lignes = parAffaire(k.lignes);
        assert.deepEqual(Object.keys(lignes).sort(), [s.A1.id, s.A2.id, s.A3.id, s.Z0.id].sort());
        assert.deepEqual(vueMasquee(lignes[s.A2.id]), [s.A2.id, 'MARGE', null, null, true], 'A2 : perte signalée');
        assert.deepEqual(vueMasquee(lignes[s.A3.id]), [s.A3.id, 'MARGE', null, null, false], 'A3 : marge positive');
        assert.deepEqual(vueMasquee(lignes[s.Z0.id]), [s.Z0.id, 'MARGE', null, null, false], 'Z0 : marge nulle, pas une perte');
        assert.deepEqual([lignes[s.A1.id].nature, lignes[s.A1.id].base, Object.hasOwn(lignes[s.A1.id], 'enPerte')], ['CA', 1234.5, false], 'A1 : ligne de CA, base lue, sans indicateur');
        assert.deepEqual([s.A1, s.A2, s.A3, s.Z0].map((a) => lignes[a.id].montantIndicatif), [98.76, 0, 49.38, 0], 'parts indicatives');
        assert.deepEqual([k.commission, k.montantCalcule, k.montantDu], [148.14, 148.14, 148.14]);
        const ks = (await lireMes('2025-05', auth('KS'))).commercial;
        assert.deepEqual(ks.lignes, []);
        assert.deepEqual(ks.sansMontant.map((l) => [...vueMasquee(l), l.motif]).sort(), [[s.S1.id, 'MARGE', null, null, 'absent', 'SANS_PLAN'], [s.S2.id, 'MARGE', null, null, 'absent', 'SANS_PLAN']].sort());
        assert.equal(ks.montantDu, 0);
        s.masqueMai = { k, ks };
      } finally {
        await margeActive(true);
      }
    });

    // Consigne : « la marge visible ne change rien ». Marge visible : aucune ligne ne porte enPerte (lignes du mois, sans montant),
    // les bases sont lues (−370,35 €, 617,25 €, 0, −312,40 €, 443,22 €) ; à part la base, le détail et l'indicateur, chaque ligne est
    // celle de la lecture masquée ; montants identiques. L'administration (GET /api/commissions) ne reçoit jamais l'indicateur, quel
    // que soit le réglage. Écarte : un indicateur rendu sans masquage (champ ajouté à toute ligne de marge) ; un montant qui suivrait
    // le réglage ; la route de l'administration touchée par le masquage du commercial.
    test('marge visible (05-2025) : aucune ligne ne porte enPerte, bases lues ; hors base, détail et indicateur, lignes et montants identiques à la lecture masquée ; l’administration ne reçoit jamais enPerte, marge masquée comme visible', async () => {
      const k = (await lireMes('2025-05', auth('K'))).commercial;
      const ks = (await lireMes('2025-05', auth('KS'))).commercial;
      assert.deepEqual(toutesLesLignes(k).concat(toutesLesLignes(ks)).filter((l) => Object.hasOwn(l, 'enPerte')), [], 'aucun indicateur, marge visible');
      assert.deepEqual(Object.fromEntries(k.lignes.map((l) => [l.chantierId, l.base])), { [s.A1.id]: 1234.5, [s.A2.id]: -370.35, [s.A3.id]: 617.25, [s.Z0.id]: 0 });
      assert.deepEqual(Object.fromEntries(ks.sansMontant.map((l) => [l.chantierId, l.base])), { [s.S1.id]: -312.4, [s.S2.id]: 443.22 });
      assert.deepEqual(sansIndicateur(k.lignes), sansIndicateur(s.masqueMai.k.lignes), 'K : mêmes lignes hors base, détail et indicateur');
      assert.deepEqual(sansIndicateur(ks.sansMontant), sansIndicateur(s.masqueMai.ks.sansMontant), 'KS : mêmes lignes hors base, détail et indicateur');
      assert.deepEqual([k.commission, k.montantDu, ks.montantDu], [s.masqueMai.k.commission, s.masqueMai.k.montantDu, s.masqueMai.ks.montantDu]);
      for (const active of [true, false]) {
        await margeActive(active);
        try {
          const admin = await calcul('2025-05', auth('AD'));
          for (const compte of [comptes.K, comptes.KS, comptes.K2]) {
            assert.deepEqual(toutesLesLignes(de(admin, compte)).filter((l) => Object.hasOwn(l, 'enPerte')), [], `administration, marge ${active ? 'visible' : 'masquée'} : ${compte.name}`);
          }
          assert.equal(de(admin, comptes.K).lignes.find((l) => l.chantierId === s.A2.id).base, -370.35, 'l’administration lit la base');
        } finally {
          await margeActive(true);
        }
      }
    });

    // Relevé figé (I-2b-1 : « un mois arrêté se lit figé par les deux routes du calcul, avec le même masquage pour le commercial ») :
    // arrêté de 05-2025 (premier arrêté, mois le plus ancien qui a une affaire ; R-1102-2). Le relevé figé de K garde le montant dû
    // de 148,14 € (décimal exact en base : '148.14'). Lecture masquée du commercial : l'indicateur suit la base figée (A2 −370,35 €
    // → true ; A3 et Z0 → false ; S1 → true ; S2 → false), la ligne CA n'en a pas ; marge visible : aucun. moisDuJour est rendu au
    // mois arrêté et au mois réputé arrêté (04-2025). Écarte : l'indicateur calculé au seul mois ouvert (le relevé figé afficherait
    // une part de 0,00 € pour la perte) ; un montant figé changé par le masquage ; moisDuJour omis hors du mois ouvert.
    test('relevé figé (05-2025 arrêté) : marge masquée, enPerte selon la base figée (perte true, positive et nulle false ; aucun sur les affaires sans montant), aucun sur la ligne de CA ni en marge visible ; montant dû figé 148,14 € ; moisDuJour rendu au mois arrêté et au mois réputé arrêté (04-2025)', async () => {
      await ok(appeler('post', '/commissions/arretes', { mois: '2025-05' }), 201);
      const figes = (await sql.query(`SELECT r."commercialId" AS id, r."montantDu"::text AS du FROM "ReleveCommission" r JOIN "ArreteCommission" a ON a."id" = r."arreteId" WHERE a."mois" = '2025-05' ORDER BY r."commercialId"`)).rows;
      assert.deepEqual(Object.fromEntries(figes.map((r) => [r.id, r.du])), { [comptes.K.id]: '148.14', [comptes.K2.id]: '100.00', [comptes.KS.id]: '0.00' }, 'relevés figés : K 148,14 €, K2 10 % × 1 000,00 = 100,00 €, KS 0');
      await horsDuPassageDeMinuit();
      const duJour = jourDans(FUSEAU_PAR_DEFAUT).slice(0, 7);
      await margeActive(false);
      try {
        const lu = (await sansEcriture(() => appeler('get', '/commissions/mes-commissions?mois=2025-05', undefined, auth('K')), 200, undefined, 'K, 05-2025 arrêté, marge masquée')).body;
        assert.deepEqual([lu.mois, lu.statut, lu.intitule, lu.moisDuJour], ['2025-05', 'ARRETE', INTITULE, duJour]);
        const lignes = parAffaire(lu.commercial.lignes);
        assert.deepEqual(Object.keys(lignes).sort(), [s.A1.id, s.A2.id, s.A3.id, s.Z0.id].sort());
        assert.deepEqual([s.A2, s.A3, s.Z0].map((a) => vueMasquee(lignes[a.id])), [[s.A2.id, 'MARGE', null, null, true], [s.A3.id, 'MARGE', null, null, false], [s.Z0.id, 'MARGE', null, null, false]]);
        assert.deepEqual([lignes[s.A1.id].base, Object.hasOwn(lignes[s.A1.id], 'enPerte')], [1234.5, false]);
        assert.deepEqual([s.A1, s.A2, s.A3, s.Z0].map((a) => lignes[a.id].montantIndicatif), [98.76, 0, 49.38, 0]);
        assert.equal(lu.commercial.montantDu, 148.14);
        const ks = (await lireMes('2025-05', auth('KS'))).commercial;
        assert.deepEqual(ks.sansMontant.map((l) => vueMasquee(l)).sort(), [[s.S1.id, 'MARGE', null, null, 'absent'], [s.S2.id, 'MARGE', null, null, 'absent']].sort());
      } finally {
        await margeActive(true);
      }
      const visible = (await lireMes('2025-05', auth('K'))).commercial;
      const ksVisible = (await lireMes('2025-05', auth('KS'))).commercial;
      assert.deepEqual(toutesLesLignes(visible).concat(toutesLesLignes(ksVisible)).filter((l) => Object.hasOwn(l, 'enPerte')), [], 'marge visible : aucun indicateur au relevé figé');
      assert.equal(visible.lignes.find((l) => l.chantierId === s.A2.id).base, -370.35);
      const repute = (await sansEcriture(() => appeler('get', '/commissions/mes-commissions?mois=2025-04', undefined, auth('K')), 200, undefined, 'K, 04-2025 réputé arrêté')).body;
      assert.deepEqual(repute, { mois: '2025-04', statut: 'REPUTE_ARRETE', indicatif: false, mention: MENTION_REPUTE, avertissements: [], moisDuJour: duJour, commercial: null });
    });

    // Compléments (I-2b-2b) : affaires de 05-2025 connues après son arrêté, payées au premier mois ouvert (06-2025) par le complément
    // de 05-2025. K : T1, close le 20-05, vendu 300,00 €, achat 450,50 € (−150,50 €, perte) ; T2, close le 21-05, vendu 1 000,00 €,
    // achat 382,75 € (617,25 €) ; T5, devis de 500,00 € HT signé le 23-05 (CA). Recalcul de 05-2025 : S = 1 481,40 − 150,50 + 617,25
    // + 500,00 = 2 448,15 € ; 10 % = 244,815 €, arrondi 244,82 € ; complément = 244,82 − 148,14 (montant arrêté) − 0 = 96,68 €,
    // montant dû de juin 96,68 €. Écarte : la perte T1 ignorée dans le recalcul (S = 2 598,65 €, 259,87 − 148,14 = 111,73 €) ; un
    // complément changé par le masquage. KS, sans plan : T3, close le 22-05, vendu 100,00 €, achat 234,56 € (−134,56 €) ; T4, close
    // le 24-05, vendu 700,00 €, achat 345,67 € (354,33 €) : sans montant dans son complément. Marge masquée : lignes de marge du
    // complément à base et détail null, T1 et T3 enPerte true, T2 et T4 false ; T5, ligne CA, sans indicateur, base lue ; marge
    // visible et administration : aucun indicateur. Écarte : l'indicateur limité aux lignes du mois (l'écran écrirait une part de
    // 0,00 € pour T1 au lieu de « réduit la base du mois d'origine, sans part »).
    test('compléments (06-2025, premier mois ouvert) : marge masquée, lignes de marge du complément enPerte (perte true, positive false), ligne de CA sans indicateur, sans montant du complément sans indicateur ; marge visible et administration : aucun indicateur ; complément de 96,68 €, identique masqué ou non', async () => {
      s.T1 = await close(comptes.K, 'T1 perte tardive', '2025-05-20', '300.00', '450.50');
      s.T2 = await close(comptes.K, 'T2 positive tardive', '2025-05-21', '1000.00', '382.75');
      s.T5 = await signee(comptes.K, 'T5 CA tardive', '2025-05-23T09:00:00.000Z', '500.00');
      s.T3 = await close(comptes.KS, 'T3 perte tardive sans plan', '2025-05-22', '100.00', '234.56');
      s.T4 = await close(comptes.KS, 'T4 positive tardive sans plan', '2025-05-24', '700.00', '345.67');
      let masque; let ksMasque;
      await margeActive(false);
      try {
        const lu = (await sansEcriture(() => appeler('get', '/commissions/mes-commissions?mois=2025-06', undefined, auth('K')), 200, undefined, 'K, 06-2025, marge masquée')).body;
        assert.deepEqual([lu.mois, lu.statut], ['2025-06', 'OUVERT']);
        masque = lu.commercial;
        assert.deepEqual(masque.complements.map((k) => [k.moisOrigine, k.statutOrigine, k.montantRecalcule, k.montantArreteOrigine, k.complementsAnterieurs, k.montant]), [['2025-05', 'ARRETE', 244.82, 148.14, 0, 96.68]]);
        const lignes = parAffaire(masque.complements[0].lignes);
        assert.deepEqual(Object.keys(lignes).sort(), [s.T1.id, s.T2.id, s.T5.id].sort());
        assert.deepEqual([s.T1, s.T2].map((a) => vueMasquee(lignes[a.id])), [[s.T1.id, 'MARGE', null, null, true], [s.T2.id, 'MARGE', null, null, false]]);
        assert.deepEqual([lignes[s.T5.id].nature, lignes[s.T5.id].base, Object.hasOwn(lignes[s.T5.id], 'enPerte')], ['CA', 500, false], 'T5 : ligne de CA du complément, sans indicateur');
        assert.deepEqual([masque.lignes, masque.totalComplements, masque.montantDu], [[], 96.68, 96.68]);
        ksMasque = (await lireMes('2025-06', auth('KS'))).commercial;
        assert.equal(ksMasque.complements.length, 1);
        assert.deepEqual(ksMasque.complements[0].lignes, []);
        assert.deepEqual(ksMasque.complements[0].sansMontant.map((l) => [...vueMasquee(l), l.motif]).sort(), [[s.T3.id, 'MARGE', null, null, 'absent', 'SANS_PLAN'], [s.T4.id, 'MARGE', null, null, 'absent', 'SANS_PLAN']].sort());
      } finally {
        await margeActive(true);
      }
      const visible = (await lireMes('2025-06', auth('K'))).commercial;
      const ksVisible = (await lireMes('2025-06', auth('KS'))).commercial;
      assert.deepEqual(toutesLesLignes(visible).concat(toutesLesLignes(ksVisible)).filter((l) => Object.hasOwn(l, 'enPerte')), [], 'marge visible : aucun indicateur dans les compléments');
      assert.deepEqual(Object.fromEntries(visible.complements[0].lignes.map((l) => [l.chantierId, l.base])), { [s.T1.id]: -150.5, [s.T2.id]: 617.25, [s.T5.id]: 500 });
      assert.deepEqual(sansIndicateur(visible.complements[0].lignes), sansIndicateur(masque.complements[0].lignes), 'mêmes lignes de complément hors base, détail et indicateur');
      assert.deepEqual(sansIndicateur(ksVisible.complements[0].sansMontant), sansIndicateur(ksMasque.complements[0].sansMontant));
      assert.deepEqual([visible.complements[0].montant, visible.montantDu], [96.68, 96.68], 'montants identiques, marge visible');
      await margeActive(false);
      try {
        const admin = await calcul('2025-06', auth('DIR'));
        for (const compte of [comptes.K, comptes.KS]) assert.deepEqual(toutesLesLignes(de(admin, compte)).filter((l) => Object.hasOwn(l, 'enPerte')), [], `administration, marge masquée : ${compte.name}`);
      } finally {
        await margeActive(true);
      }
    });

    // Consigne : « un autre commercial ne lit pas ces lignes » (Q-I-9 : ses seules lignes). K2 ne lit aucune affaire de K ni de KS, au
    // mois ouvert, au mois arrêté, au mois des compléments ni sans mois, marge masquée ; KS ne lit aucune affaire de K, ni K celles
    // de KS ou de K2. Écarte : les lignes masquées (avec leur indicateur) rendues à un autre compte.
    test('isolement des lignes masquées : un autre commercial ne lit aucune affaire de K (ni de KS), au mois arrêté, au mois des compléments ni sans mois ; K ne lit ni celles de KS ni celles de K2', async () => {
      const deK = [s.D1, s.D2, s.A1, s.A2, s.A3, s.Z0, s.T1, s.T2, s.T5].map((a) => a.id);
      const deKS = [s.S1, s.S2, s.T3, s.T4].map((a) => a.id);
      await margeActive(false);
      try {
        for (const [qui, interdits] of [['K2', [...deK, ...deKS]], ['KS', deK], ['K', [...deKS, s.B.id]]]) {
          for (const lecture of [() => lireMes('2025-05', auth(qui)), () => lireMes('2025-06', auth(qui)), () => ok(lireSansMois(auth(qui)))]) {
            const texte = JSON.stringify(await lecture());
            for (const id of interdits) assert.ok(!texte.includes(id), `${qui} ne lit pas l’affaire ${id}`);
          }
        }
        const k2 = (await lireMes('2025-05', auth('K2'))).commercial;
        assert.deepEqual([k2.commercial.id, k2.lignes.map((l) => l.chantierId), k2.montantDu], [comptes.K2.id, [s.B.id], 100]);
      } finally {
        await margeActive(true);
      }
    });

    // Consigne : sans mois, « le mois de commission du jour », et non le premier mois ouvert ni le prochain mois à arrêter (06-2025
    // après l'arrêté de 05-2025). Écarte : la lecture « mois par défaut = premier mois ouvert », qui ouvrirait l'écran du commercial
    // sur un mois ancien ; des bornes de mois de transition hors du premier mois ouvert.
    test('sans mois après un arrêté : toujours le mois de commission du jour, et non le premier mois ouvert (06-2025) ; bornes normales, moisDuJour égal ; ses affaires du jour lues', async () => {
      await horsDuPassageDeMinuit();
      const aujourdhui = jourDans(FUSEAU_PAR_DEFAUT);
      const duJour = aujourdhui.slice(0, 7);
      const lu = (await sansEcriture(() => lireSansMois(auth('K')), 200, undefined, 'K sans mois après l’arrêté')).body;
      assert.notEqual(duJour, '2025-06');
      assert.deepEqual([lu.mois, lu.moisDuJour, lu.statut, lu.premierJour, lu.dernierJour, lu.transition], [duJour, duJour, 'OUVERT', bornes(duJour, null).premierJour, bornes(duJour, null).dernierJour, false]);
      const attendues = [[s.D1, s.jourD1], [s.D2, s.jourD2]].filter(([, j]) => j.slice(0, 7) === duJour).map(([a]) => a.id);
      assert.deepEqual(lu.commercial.lignes.map((l) => l.chantierId).sort(), attendues.sort());
    });

    // Audit des montants de #1116 : mois de transition (jour de coupure changé après le dernier arrêté ; réponse de Nelson à Q-I-19,
    // « Mois ajusté, objectifs entiers » ; R-1102-4 d de l'avis sur #1102). Un jour que la nouvelle coupure placerait dans un mois
    // déjà arrêté appartient au mois ouvert (arretes.ts, moisDeLAffaire) : l'affaire signée ce jour y compte. Sans mois, le
    // commercial lit ce mois ouvert, et moisDuJour (borne de sa navigation) le désigne, comme la borne de l'administration
    // (dernierMoisNavigable : le plus tardif du prochain mois à arrêter et du mois du jour). Scénario : les mois de 06-2025 à la
    // veille du mois civil du jour sont arrêtés sans coupure (mois civils) ; le mois civil l'est avec la coupure J = veille du jour
    // (il finit hier) ; la coupure est retirée : le jour est, par le mois civil, dans un mois arrêté, mais il appartient au mois
    // suivant, ouvert depuis ce matin. Exemple au 28-12-2026 : 12-2026 arrêté du 01-12 au 27-12 ; sans coupure, le 28-12 est dans
    // 01-2027 (du 28-12-2026 au 31-01-2027). Montant : D3, devis de 1 000,00 € HT signé à l'instant, barème plat de 10 % : 100,00 €,
    // plus D2 (234,56 € HT, signé au premier test) s'il est du jour : 123,46 €. Écarte : le mois civil arrêté lu comme mois du jour
    // (relevé figé sans l'affaire du jour ; mois ouvert hors de la navigation du commercial). Limite : le 1er du mois et du 30 au 31,
    // aucune coupure (1 à 28) ne crée ce cas ; le test s'annonce alors ignoré. Dernier test du scénario : il arrête tous les mois.
    test('mois de transition (coupure retirée après l’arrêté du mois civil) : sans mois, le commercial lit le mois ouvert qui contient le jour, et non le mois civil arrêté ; moisDuJour égal ; l’affaire du jour y compte', async (t) => {
      await horsDuPassageDeMinuit();
      const aujourdhui = jourDans(FUSEAU_PAR_DEFAUT);
      const jour = Number(aujourdhui.slice(8, 10));
      if (jour < 2 || jour > 29) { t.skip(`jour ${jour} : aucune coupure de 1 à 28 ne crée de mois de transition`); return; }
      const civil = aujourdhui.slice(0, 7);
      for (let mois = '2025-06'; mois < civil; mois = moisDecale(mois, 1)) await ok(appeler('post', '/commissions/arretes', { mois }), 201);
      await regler('COMMANDE', jour - 1);
      await ok(appeler('post', '/commissions/arretes', { mois: civil }), 201);
      await regler('COMMANDE', null);
      const ouvert = moisDecale(civil, 1);
      assert.equal(moisDuJour(aujourdhui, null), civil, 'témoin : par le mois civil, le jour est dans le mois arrêté');
      s.D3 = await signee(comptes.K, 'D3 de transition', new Date(Date.now() - 60_000).toISOString(), '1000.00');
      const attendues = [s.D3.id, ...(s.jourD2 === aujourdhui ? [s.D2.id] : [])].sort();
      const montant = s.jourD2 === aujourdhui ? 123.46 : 100;
      const admin = de(await calcul(ouvert), comptes.K);
      assert.deepEqual([admin.lignes.map((l) => l.chantierId).sort(), admin.montantDu], [attendues, montant], 'témoin : l’affaire du jour compte au mois ouvert');
      const lu = (await sansEcriture(() => lireSansMois(auth('K')), 200, undefined, 'K sans mois, mois de transition')).body;
      assert.deepEqual([lu.mois, lu.moisDuJour, lu.statut, lu.premierJour], [ouvert, ouvert, 'OUVERT', aujourdhui], 'mois du jour du commercial : le mois ouvert qui contient le jour');
      assert.deepEqual([lu.commercial.lignes.map((l) => l.chantierId).sort(), lu.commercial.montantDu], [attendues, montant]);
      const civilLu = await lireMes(civil, auth('K'));
      assert.deepEqual([civilLu.statut, civilLu.moisDuJour], ['ARRETE', ouvert], 'le mois civil est arrêté ; moisDuJour désigne le mois ouvert');
    });
  });
}
