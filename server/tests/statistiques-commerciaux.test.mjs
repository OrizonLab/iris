// Lot (i), sous-lot I-3c-2 : statistiques des commerciaux rebranchées sur le calcul des plans (GET /api/stats/commerciaux,
// « Mes commerciaux » et « Résultat commercial » ; GET /api/stats/global, cartes du tableau de bord).
//
// Cadrage d'I-3c-2 sur #1080 : version 1 (commentaire 8167961111) et version 2 (commentaire 8168089002), qui la complète ;
// réponse de Nelson du 29-12-2026 (00:53:28 UTC) à la carte « Quel CA et quelle marge montrer dans les statistiques des
// commerciaux ? » : option (A), « Ceux des affaires du mois » (commentaire 8169854466). Lecture retenue par Claude Code : les
// définitions de l'option (A) de la version 2 s'appliquent ; ce qu'elle ne cite pas reste un choix par défaut, à confirmer.
// Consigne de Claude Code du 29-12-2026 au rédacteur des tests (commit de code a02f8c5d).
//
// Règles prouvées (citées dans chaque test) :
//  - v2, « Affaires d'une période » : jour du fait générateur (réglage actuel) entre le premier jour du premier mois de
//    commission de la période et le dernier jour du dernier ; affaires annulées exclues ; affaires sans plan comptées ; sans
//    fait générateur réglé, aucune affaire, avec l'avertissement du serveur ;
//  - v2, « CA d'une affaire » : total HT du devis signé pour un fait « commande », sinon vendu, net des avoirs partiels ;
//  - v2, « Marge d'une affaire » : marge commerciale réelle à la lecture, nette des avoirs partiels, pour toutes les affaires ;
//    CA et marge lus à la date de lecture, mois arrêtés compris ;
//  - v2, « Commission d'une période » : somme des montants dus de ses mois de commission (relevé figé d'un mois arrêté, calcul
//    indicatif d'un mois ouvert, primes et compléments compris) ; un mois réputé arrêté compte 0,00 €, son CA et sa marge restent ;
//  - v2, « Commerciaux listés » : les comptes commerciaux actifs, et les inactifs qui ont une affaire sur la période ;
//  - v1 § 3, choix 1 : « Mois » = un mois de commission (jour de coupure compris) ; « Trimestre » et « Année » = les mois de
//    commission dont la clé tombe dans le trimestre ou l'année civils ; choix 2 : mention « indicatif » dès qu'un mois ouvert est
//    inclus ; choix 3 : le commercial ne lit que sa ligne ; choix 7 : la période des achats et des heures du tableau de bord
//    reste civile ;
//  - v2, M1 : la commission ne dépend pas du réglage de la marge ; la marge est masquée quand la société la masque (le code la
//    retire pour tous les comptes : consigne de Claude Code, choix par défaut, à confirmer) ;
//  - règle 11 du cadrage du lot et choix 6 : la case « Encaissé » n'ouvre ni ne retire rien ;
//  - v2, M8 : la vue « Année » fait douze calculs mensuels ; sa durée est mesurée et rapportée (diagnostic du test).
//
// Montants : chaque attendu est calculé à la main dans le test, avec en commentaire la lecture qu'il écarte. Refus : statut, texte
// exact, et aucune écriture (empreinte de toute la base).
//
// Données : les entrées datées (signature d'un devis, première clôture, facture, avoir, version et attribution d'un plan) sont
// posées en SQL direct, en mode réplica (session_replication_role, SET LOCAL), à des jours passés que l'API n'écrit pas, comme
// dans commissions-calcul.test.mjs. Chaque test lit une fenêtre de mois qui lui est réservée (2026-01 à 2026-12, 2027 ; 2025 pour
// les arrêtés, joués en dernier) et ne lit que les lignes de ses commerciaux, sauf le tableau de bord, dont la fenêtre ne porte
// que ses affaires.
//
// Fichier propre au lot, avec sa base jetable copiée du modèle migré (aides/base-modele.mjs). Sans TEST_DATABASE_URL, il
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Sous-lot I-3c-2 : statistiques des commerciaux selon le calcul des plans (affaires de la période, commission des mois de commission, droits, tableau de bord)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts (http/auth.ts, commissions/routes.ts, commissions/calcul.ts).
const REFUS = {
  reserve: 'Accès réservé',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  desactive: 'Ce compte est désactivé.',
};
const AVERTISSEMENT = 'Le fait générateur des commissions n’est pas réglé (Administration > Plans commerciaux) : aucune commission n’est calculée.';
const MENTION = 'Montants indicatifs, recalculés à chaque lecture avec les réglages et les données du jour : ils ne sont ni arrêtés ni versés en paie.';
// Barèmes des versions (plafond en euros, null pour la dernière tranche ; taux en %).
const PROGRESSIF = [{ plafond: 10000, taux: 5 }, { plafond: null, taux: 8 }];
const PLAT = (taux) => [{ plafond: null, taux }];
const SOCIETE = {
  raisonSociale: 'TEST Société statistiques des commerciaux', nomCommercial: '', siret: '73282932000074', tvaIntra: '',
  adresse: '3 rue des Statistiques', codePostal: '14000', ville: 'Caen', codePays: 'FR', telephone: '02 31 00 00 33',
  email: 'societe-statistiques@iris.test', siteWeb: '', piedFacture: 'TEST Pied statistiques', couleurPrimaire: '#0f766e', fuseauHoraire: 'Europe/Paris',
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// Lendemain d'un jour AAAA-MM-JJ (contiguïté des mois de commission).
const lendemain = (jour) => {
  const d = new Date(`${jour}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_i3c2_stats_${randomBytes(6).toString('hex')}`;
    const maintenancePg = new URL(source);
    maintenancePg.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenancePg.toString() });
    let baseCreee = false;
    let sql = null;

    let request; let app; let prisma; let appPrisma; let jwt;
    let secours = { id: '', name: '', email: '' };
    let client = null; let categorieId = ''; let fournisseurId = '';
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}`;
    const comptes = {};
    const auth = (cle) => comptes[cle].auth;
    const sa = () => auth('SA');

    const creerCompte = async (role, libelle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `i3c2.${libelle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${s}@iris.test`, name: `TEST ${libelle} ${s}`, role, ...extra } });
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
    const lireStats = (period, ref, en = sa(), extra = '') => appeler('get', `/stats/commerciaux?period=${period}&ref=${encodeURIComponent(ref)}${extra}`, undefined, en);
    const stats = (period, ref, en = sa(), extra = '') => ok(lireStats(period, ref, en, extra));
    const lireGlobal = (period, ref, en = sa()) => appeler('get', `/stats/global?period=${period}&ref=${encodeURIComponent(ref)}`, undefined, en);
    const ligneDe = (corps, compte) => corps.commerciaux.find((c) => c.id === compte.id);
    const doitAvoir = (corps, compte, quoi) => {
      const ligne = ligneDe(corps, compte);
      assert.ok(ligne, `${quoi} : ligne de ${compte.name} présente`);
      return ligne;
    };
    // [nombre d'affaires, CA, marge, commission] d'une ligne.
    const totaux = (ligne) => [ligne.nbAffaires, ligne.caTotal, ligne.margeTotal, ligne.commissionTotal];
    // Affaires d'une ligne : [chantier, CA, marge, nature et jour du fait générateur], dans l'ordre rendu.
    const affairesDe = (ligne) => ligne.affaires.map((a) => [a.chantierId, a.chiffreAffaires, a.marge, a.faitGenerateur, a.jourFaitGenerateur]);
    const regler = (faitGenerateur, jourCoupure = null) => ok(appeler('put', '/plans-commerciaux/reglages', { faitGenerateur, jourCoupure }));
    const marquer = (compte, periode) => ok(appeler('put', `/commerciaux/${compte.id}/prime-mensuelle`, { periode, suiviAdministratif: true }, auth('AD')));
    const margeAffichee = (margeCommercialeActive) => ok(appeler('put', '/parametres', { margeCommercialeActive }));
    const montantDuCalcul = async (mois, compte) => {
      const corps = await ok(appeler('get', `/commissions?mois=${mois}`));
      const ligne = corps.commerciaux.find((c) => c.commercial.id === compte.id);
      assert.ok(ligne, `${compte.name} : compte calculé en ${mois}`);
      return ligne.montantDu;
    };

    // --- État de la base ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await sql.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`)).rows.map((t) => t.tablename);
        assert.ok(['Chantier', 'Facture', 'PrimeMensuelleCommercial', 'JournalAdministration', 'VersionPlanCommercial', 'ReleveCommission'].every((t) => tables.includes(t)) && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await sql.query(requeteEmpreinte)).rows.map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]).sort();
    // Un appel (refus ou lecture) : statut et message attendus, et l'empreinte de toute la base inchangée.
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
    const poserPlan = async (nom = `TEST Plan I3c2 ${suffixe()}`) => {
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
    // Plan d'une seule version, attribué au commercial depuis `depuis`.
    const planDe = async (compte, contenu, depuis = '2026-01-01') => {
      const plan = await poserPlan();
      await poserVersion(plan.id, depuis, contenu);
      await poserAttribution(compte.id, plan.id, depuis);
      return plan;
    };
    // Affaire : chantier du commercial ; avec `signeLe` (instant), le devis signé (au total HT donné) converti en ce chantier.
    const poserAffaire = async ({
      commercial, signeLe = null, totalHt = 0, vendu = totalHt, statut = 'EN_COURS', premiereCloture = null, dateFin = null,
      creeLe = '2026-01-02T09:00:00.000Z', baremeReduit = false, achats = 0, annuleLe = null,
    }) => {
      const s = suffixe();
      const chantier = { id: randomUUID(), nom: `TEST Affaire I3c2 ${s}`, devis: null };
      const requetes = [[
        `INSERT INTO "Chantier" ("id", "nom", "client", "clientId", "dateDebut", "dateFin", "premiereClotureLe", "statut", "budgetGlobalVendu", "baremeReduit", "commercialId", "createdAt", "updatedAt", "annuleLe", "annuleParId", "motifAnnulation")
         VALUES ($1, $2, $3, $4, $11::timestamp, $5::timestamp, $6::date, $7, $8::numeric, $9, $10, $11::timestamp, now(), $12::timestamp, $13, $14)`,
        [chantier.id, chantier.nom, client.raisonSociale, client.id, dateFin, premiereCloture, statut, String(vendu), baremeReduit, commercial.id, creeLe, annuleLe, annuleLe ? secours.id : null, annuleLe ? 'TEST annulation I3c2' : null],
      ]];
      if (signeLe) {
        chantier.devis = { id: randomUUID(), dossierId: randomUUID(), numero: `TEST-D-${s}` };
        requetes.push(
          [`INSERT INTO "Devis" ("id", "dossierId", "numero", "version", "clientId", "objet", "statut", "totalHt", "totalTva", "totalTtc", "commercialId", "updatedAt")
            VALUES ($1, $2, $3, 1, $4, $5, 'ACCEPTE', $6::numeric, round($6::numeric * 0.2, 2), round($6::numeric * 1.2, 2), $7, now())`,
          [chantier.devis.id, chantier.devis.dossierId, chantier.devis.numero, client.id, `TEST Devis I3c2 ${s}`, String(totalHt), commercial.id]],
          [`INSERT INTO "DevisSignature" ("id", "devisId", "enregistreParId", "signataire", "empreinte", "signeLe", "fuseauHoraire") VALUES ($1, $2, $3, 'TEST Signataire I3c2', $4, $5::timestamp, 'Europe/Paris')`,
            [randomUUID(), chantier.devis.id, secours.id, `empreinte-${s}`, signeLe]],
          [`INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang") VALUES ($1, $2, $3, 'CHANTIER', $4, 1)`,
            [randomUUID(), chantier.devis.id, chantier.devis.dossierId, chantier.id]],
        );
      }
      if (achats) requetes.push(achatDe(chantier.id, achats));
      await enReplica(...requetes);
      return chantier;
    };
    const achatDe = (chantierId, montant) => [`INSERT INTO "AchatReel" ("id", "chantierId", "categorieId", "fournisseurId", "createdById", "date", "description", "montantHT", "updatedAt", "updatedById")
      VALUES ($1, $2, $3, $4, $5, '2026-01-20T00:00:00.000Z'::timestamp, 'TEST achat I3c2', $6::numeric, now(), $5)`, [randomUUID(), chantierId, categorieId, fournisseurId, secours.id, String(montant)]];
    const poserFacture = async ({ chantierId, jour, ht, ttc }) => {
      const id = randomUUID();
      await enReplica([
        `INSERT INTO "Facture" ("id", "numero", "annee", "clientId", "clientRaisonSociale", "statut", "type", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc", "origine", "chantierId", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, 'EMISE', 'FACTURE', $6::timestamp, $6::timestamp, $7::numeric, $8::numeric - $7::numeric, $8::numeric, 'CHANTIER', $9, now())`,
        [id, `TEST-F-${suffixe()}`, Number(jour.slice(0, 4)), client.id, client.raisonSociale, `${jour}T00:00:00.000Z`, String(ht), String(ttc), chantierId],
      ]);
      return { id, chantierId };
    };
    const poserAvoir = async (facture, { jour, ht, ttc, annulation = false, statut = 'EMISE' }) => {
      const id = randomUUID();
      const brouillon = statut === 'BROUILLON';
      await enReplica([
        `INSERT INTO "Facture" ("id", "numero", "annee", "clientId", "clientRaisonSociale", "statut", "type", "factureOrigineId", "estAvoirAnnulation", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc", "origine", "chantierId", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, 'AVOIR', $7, $8, $9::timestamp, $9::timestamp, $10::numeric, $11::numeric - $10::numeric, $11::numeric, 'CHANTIER', $12, now())`,
        [id, brouillon ? null : `TEST-A-${suffixe()}`, brouillon ? null : Number(jour.slice(0, 4)), client.id, client.raisonSociale, statut, facture.id, annulation, `${jour}T00:00:00.000Z`, String(ht), String(ttc), facture.chantierId],
      ]);
      return { id };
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
      delete process.env.AZURE_TENANT_ID;
      delete process.env.AZURE_CLIENT_ID;
      const { PrismaClient } = await import('@prisma/client');
      prisma = new PrismaClient({ datasources: { db: { url: cible.toString() } } });
      jwt = (await import('jsonwebtoken')).default;
      sql = new pg.Client({ connectionString: cible.toString(), application_name: 'iris-test-statistiques-commerciaux' });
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
      for (const [cle, role] of [['DIR', 'DIRECTEUR'], ['RESP', 'RESPONSABLE'], ['CT', 'CONDUCTEUR_TRAVAUX'], ['TECH', 'TECHNICIEN'], ['AT', 'ASSISTANTE_TECHNIQUE'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE'], ['COM', 'COMMERCIAL'], ['COM2', 'COMMERCIAL']]) {
        comptes[cle] = await creerCompte(role, cle);
      }
      comptes['COM-DESACTIVE'] = await creerCompte('COMMERCIAL', 'COM-DESACTIVE', { actif: false });
      await ok(appeler('put', '/company', SOCIETE));
      for (let essai = 1; ; essai += 1) {
        const res = await appeler('post', '/clients', { raisonSociale: `TEST Client statistiques ${suffixe()}`, siren: String(randomInt(100_000_000, 1_000_000_000)) });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        client = res.body;
        break;
      }
      categorieId = randomUUID();
      fournisseurId = randomUUID();
      await enReplica(
        [`INSERT INTO "Categorie" ("id", "nom") VALUES ($1, $2)`, [categorieId, `TEST Catégorie I3c2 ${suffixe()}`]],
        [`INSERT INTO "Fournisseur" ("id", "nom", "updatedAt") VALUES ($1, $2, now())`, [fournisseurId, `TEST Fournisseur I3c2 ${suffixe()}`]],
      );
      // Paramètres lus une première fois (getParametres crée sa ligne) ; marge commerciale affichée (valeur par défaut).
      await margeAffichee(true);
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
    // Droits (v1 § 3, choix 3 ; route : administration = SUPERADMIN, ADMIN, DIRECTEUR ; COMMERCIAL : sa ligne ; autres : 403)
    // ------------------------------------------------------------------------------------------------------------------

    // Fenêtre 2026-01. Trois commerciaux ont chacun une affaire signée en janvier (CA distincts : 111,11, 222,22 et 333,33 €).
    test('droits : chaque compte de l’administration (super administrateur, administrateur, administrateur commercial, directeur) lit toutes les lignes ; le commercial ne lit que la sienne, même avec ?commercialId d’un autre ; aucune lecture n’écrit', async () => {
      await regler('COMMANDE', null);
      const [aCom, aCom2, aAdCom] = [
        await poserAffaire({ commercial: comptes.COM, signeLe: '2026-01-12T10:00:00.000Z', totalHt: '111.11' }),
        await poserAffaire({ commercial: comptes.COM2, signeLe: '2026-01-13T10:00:00.000Z', totalHt: '222.22' }),
        await poserAffaire({ commercial: comptes['AD-COM'], signeLe: '2026-01-14T10:00:00.000Z', totalHt: '333.33' }),
      ];
      for (const cle of ['SA', 'AD', 'AD-COM', 'DIR']) {
        const corps = (await sansEcriture(() => lireStats('month', '2026-01-20', auth(cle)), 200, undefined, `${cle} : lecture`)).body;
        assert.deepEqual(affairesDe(doitAvoir(corps, comptes.COM, cle)).map((a) => a.slice(0, 2)), [[aCom.id, 111.11]], cle);
        assert.deepEqual(affairesDe(doitAvoir(corps, comptes.COM2, cle)).map((a) => a.slice(0, 2)), [[aCom2.id, 222.22]], cle);
        // L'administrateur « aussi commercial » est listé (COMMERCIAL_OR_FILTER) avec son affaire.
        assert.deepEqual(affairesDe(doitAvoir(corps, comptes['AD-COM'], cle)).map((a) => a.slice(0, 2)), [[aAdCom.id, 333.33]], cle);
        // Un compte hors commerciaux sans affaire n'est pas listé.
        assert.equal(ligneDe(corps, comptes.AD), undefined, `${cle} : administrateur non commercial absent`);
        // Paramètre ignoré pour l'administration : toutes les lignes restent.
        const filtre = await stats('month', '2026-01-20', auth(cle), `&commercialId=${comptes.COM.id}`);
        assert.ok(ligneDe(filtre, comptes.COM2) && ligneDe(filtre, comptes['AD-COM']), `${cle} : ?commercialId ne restreint pas l’administration`);
      }
      // Le commercial : sa seule ligne, avec ou sans ?commercialId d'un autre commercial.
      for (const extra of ['', `&commercialId=${comptes.COM2.id}`]) {
        const corps = (await sansEcriture(() => lireStats('month', '2026-01-20', auth('COM'), extra), 200, undefined, `COM ${extra}`)).body;
        assert.deepEqual(corps.commerciaux.map((c) => c.id), [comptes.COM.id], `commercial ${extra} : sa seule ligne`);
        assert.deepEqual(affairesDe(corps.commerciaux[0]).map((a) => a.slice(0, 2)), [[aCom.id, 111.11]]);
      }
    });

    test('droits : les autres types de compte reçoivent 403 « Accès réservé » ; sans jeton 401, jeton invalide, clé d’intégration (même avec finances:read) et compte désactivé 401 ; aucun refus n’écrit', async () => {
      for (const cle of ['RESP', 'CT', 'TECH', 'AT', 'DC', 'AC', 'CPT']) {
        await sansEcriture(() => lireStats('month', '2026-01-20', auth(cle)), 403, REFUS.reserve, cle);
      }
      await sansEcriture(() => request(app).get('/api/stats/commerciaux?period=month&ref=2026-01-20'), 401, REFUS.authentification, 'sans jeton');
      await sansEcriture(() => lireStats('month', '2026-01-20', entete('jeton-invalide')), 401, REFUS.session, 'jeton invalide');
      await sansEcriture(() => lireStats('month', '2026-01-20', auth('AD-DESACTIVE')), 401, REFUS.desactive, 'administrateur désactivé');
      await sansEcriture(() => lireStats('month', '2026-01-20', auth('COM-DESACTIVE')), 401, REFUS.desactive, 'commercial désactivé');
      const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST Clé I3c2 ${suffixe()}`, scopes: ['chantiers:read', 'finances:read'] }), 201);
      await sansEcriture(() => lireStats('month', '2026-01-20', entete(cle.apiKey)), 401, REFUS.session, 'clé d’intégration sur les statistiques des commerciaux');
      await sansEcriture(() => lireGlobal('month', '2026-01-20', entete(cle.apiKey)), 401, REFUS.session, 'clé d’intégration sur le tableau de bord');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Mois ouvert (v1 § 3, choix 1 et 2 ; v2, « Commission d'une période » ; Q-I-14 A : barème appliqué au total du mois)
    // ------------------------------------------------------------------------------------------------------------------

    // Fenêtre 2026-02. Barème progressif 5 % jusqu'à 10 000 €, 8 % au-delà ; prime de suivi 25 € marquée pour 02-2026.
    // CA 6 000,00 + 5 000,50 = 11 000,50 € ; commission = 10 000 × 5 % + 1 000,50 × 8 % = 500,00 + 80,04 = 580,04 € ; montant dû
    // = 580,04 + 25,00 = 605,04 €. Lectures écartées : barème appliqué affaire par affaire (300,00 + 250,025 → 550,03 € + 25) ;
    // commission sans la prime (580,04 €) ; CA lu sur le vendu (6 100,00 + 5 100,00) ; marge lue à la place du CA.
    test('mois ouvert : commission = montant dû indicatif du calcul (605,04 € : barème sur le total du mois 580,04 € + prime de suivi 25,00 €), CA du devis signé (11 000,50 €, et non le vendu), marge relue ; bornes du mois civil, réponse indicative avec sa mention', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Mois ouvert');
      await planDe(k, { baremeStandard: PROGRESSIF, primeSuiviAdministratif: 25 });
      const a1 = await poserAffaire({ commercial: k, signeLe: '2026-02-03T10:00:00.000Z', totalHt: '6000.00', vendu: '6100.00', achats: '1000.00' });
      const a2 = await poserAffaire({ commercial: k, signeLe: '2026-02-27T10:00:00.000Z', totalHt: '5000.50', vendu: '5100.00', achats: '100.00' });
      await marquer(k, '2026-02');
      const corps = await stats('month', '2026-02-10');
      assert.deepEqual(
        [corps.period, corps.mois, corps.periodStart, corps.periodEnd, corps.indicatif, corps.mention, corps.avertissements, corps.reglages, corps.margeVisible],
        ['month', '2026-02', '2026-02-01', '2026-02-28', true, MENTION, [], { faitGenerateur: 'COMMANDE', jourCoupure: null }, true],
      );
      assert.deepEqual(corps.moisDeCommission, [{ mois: '2026-02', premierJour: '2026-02-01', dernierJour: '2026-02-28', statut: 'OUVERT' }]);
      const ligne = doitAvoir(corps, k, 'mois ouvert');
      // Marges : 6 100,00 − 1 000,00 = 5 100,00 € ; 5 100,00 − 100,00 = 5 000,00 € ; total 10 100,00 €.
      assert.deepEqual(totaux(ligne), [2, 11000.5, 10100, 605.04]);
      // Tri par CA décroissant.
      assert.deepEqual(affairesDe(ligne), [
        [a1.id, 6000, 5100, 'COMMANDE', '2026-02-03'],
        [a2.id, 5000.5, 5000, 'COMMANDE', '2026-02-27'],
      ]);
      assert.equal(ligne.actif, true);
      // Recoupement : le montant dû de la ligne est celui de l'écran « Commissions » pour le même mois.
      assert.equal(await montantDuCalcul('2026-02', k), 605.04);
      // Le commercial lit la même ligne.
      assert.deepEqual(totaux(doitAvoir(await stats('month', '2026-02-10', k.auth), k, 'commercial')), [2, 11000.5, 10100, 605.04]);
      // Mois sans affaire (mars, coupure nulle) : la prime de février ne déborde pas.
      assert.deepEqual(totaux(doitAvoir(await stats('month', '2026-03-31'), k, 'mars')), [0, 0, 0, 0]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Jour de coupure (v1 § 3, choix 1 : « Mois » = un mois de commission, jour de coupure compris ; Q-I-3)
    // ------------------------------------------------------------------------------------------------------------------

    // Fenêtres 2026-03 et 2026-04, coupure 20 : 03 du 21-02 au 20-03 ; 04 du 21-03 au 20-04. Affaires de K : X signée le 20-03 à
    // 11 h à Paris (100 €), Y le 21-03 (200 €), Z le 20-03 à 23 h 30 UTC, soit le 21-03 à 00 h 30 à Paris (400 €).
    // Attendus : mars 100,00 €, avril 600,00 €. Lectures écartées : mois civil (mars 700,00 €, avril 0) ; jour lu en UTC (Z en
    // mars : 500,00 € et 200,00 €) ; borne de coupure exclusive (X en avril : 0 et 700,00 €).
    test('jour de coupure 20 : la signature du 20-03 compte en 03-2026 (du 21-02 au 20-03), celles du 21-03, à l’heure de Paris, en 04-2026 (du 21-03 au 20-04) ; une référence à l’instant suit le jour de la société', async () => {
      await regler('COMMANDE', 20);
      try {
        const k = await nouveauCommercial('Coupure');
        const x = await poserAffaire({ commercial: k, signeLe: '2026-03-20T10:00:00.000Z', totalHt: '100.00' });
        const y = await poserAffaire({ commercial: k, signeLe: '2026-03-21T10:00:00.000Z', totalHt: '200.00' });
        const z = await poserAffaire({ commercial: k, signeLe: '2026-03-20T23:30:00.000Z', totalHt: '400.00' });
        const mars = await stats('month', '2026-03-20');
        assert.deepEqual([mars.mois, mars.periodStart, mars.periodEnd, mars.reglages], ['2026-03', '2026-02-21', '2026-03-20', { faitGenerateur: 'COMMANDE', jourCoupure: 20 }]);
        assert.deepEqual(mars.moisDeCommission, [{ mois: '2026-03', premierJour: '2026-02-21', dernierJour: '2026-03-20', statut: 'OUVERT' }]);
        assert.deepEqual(affairesDe(doitAvoir(mars, k, 'mars')), [[x.id, 100, 100, 'COMMANDE', '2026-03-20']]);
        assert.equal(doitAvoir(mars, k, 'mars').caTotal, 100);
        const avril = await stats('month', '2026-03-21');
        assert.deepEqual([avril.mois, avril.periodStart, avril.periodEnd], ['2026-04', '2026-03-21', '2026-04-20']);
        assert.deepEqual(affairesDe(doitAvoir(avril, k, 'avril')), [[z.id, 400, 400, 'COMMANDE', '2026-03-21'], [y.id, 200, 200, 'COMMANDE', '2026-03-21']]);
        assert.equal(doitAvoir(avril, k, 'avril').caTotal, 600);
        // Référence donnée à l'instant : 23 h 30 UTC le 20-03 est le 21-03 à Paris, donc le mois 04-2026.
        assert.equal((await stats('month', '2026-03-20T23:30:00.000Z')).mois, '2026-04');
      } finally {
        await regler('COMMANDE', null);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Trimestre (v1 § 3, choix 1 et 2 ; B1 du cadrage d'I-2a : montant dû arrondi une fois par mois)
    // ------------------------------------------------------------------------------------------------------------------

    // Fenêtre 2026-04 à 2026-06, coupure nulle. Barème progressif (5 % jusqu'à 10 000 €, 8 % au-delà). CA d'avril 8 000,10 €,
    // de mai 8 000,10 €, de juin 4 000,00 € (vendu 1 € de plus que le devis, sans achats). Montants dus : 400,005 → 400,01 € ;
    // 400,01 € ; 200,00 € ; trimestre 1 000,02 €. Lectures écartées : barème appliqué au total du trimestre (20 000,20 € :
    // 500,00 + 800,016 → 1 300,02 €) ; somme exacte des trois mois arrondie une fois (1 000,01 €) ; CA lu sur le vendu
    // (20 003,20 €).
    test('trimestre : les trois mois de commission du deuxième trimestre, bornes contiguës du 01-04 au 30-06 ; commission = somme des montants dus arrondis par mois (1 000,02 €, et non 1 300,02 € ni 1 000,01 €), CA 20 000,20 €', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Trimestre');
      await planDe(k, { baremeStandard: PROGRESSIF });
      await poserAffaire({ commercial: k, signeLe: '2026-04-15T10:00:00.000Z', totalHt: '8000.10', vendu: '8001.10' });
      await poserAffaire({ commercial: k, signeLe: '2026-05-15T10:00:00.000Z', totalHt: '8000.10', vendu: '8001.10' });
      await poserAffaire({ commercial: k, signeLe: '2026-06-15T10:00:00.000Z', totalHt: '4000.00', vendu: '4001.00' });
      for (const ref of ['2026-04-01', '2026-05-20', '2026-06-30']) {
        const corps = await stats('quarter', ref);
        assert.deepEqual([corps.period, corps.mois, corps.periodStart, corps.periodEnd, corps.indicatif], ['quarter', ref.slice(0, 7), '2026-04-01', '2026-06-30', true], ref);
        assert.deepEqual(corps.moisDeCommission, [
          { mois: '2026-04', premierJour: '2026-04-01', dernierJour: '2026-04-30', statut: 'OUVERT' },
          { mois: '2026-05', premierJour: '2026-05-01', dernierJour: '2026-05-31', statut: 'OUVERT' },
          { mois: '2026-06', premierJour: '2026-06-01', dernierJour: '2026-06-30', statut: 'OUVERT' },
        ], ref);
        // Marge : 8 001,10 + 8 001,10 + 4 001,00 = 20 003,20 € (vendu sans achats).
        assert.deepEqual(totaux(doitAvoir(corps, k, ref)), [3, 20000.2, 20003.2, 1000.02], ref);
      }
      // Chaque mois seul : 400,01 €, 400,01 €, 200,00 €.
      const parMois = [];
      for (const ref of ['2026-04-15', '2026-05-15', '2026-06-15']) parMois.push(doitAvoir(await stats('month', ref), k, ref).commissionTotal);
      assert.deepEqual(parMois, [400.01, 400.01, 200]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Avoirs, affaire annulée, encaissement (v2, « CA d'une affaire », « Marge d'une affaire » ; Q-I-18 A ; règle 11)
    // ------------------------------------------------------------------------------------------------------------------

    // Fenêtre 2026-07. Affaire A : devis 2 000,00 € HT, vendu 2 000,00 €, achats 512,34 € ; facture de 2 000,00 € HT, avoir
    // partiel de 300,00 € HT (360,00 € TTC), avoir partiel en brouillon de 100,00 € HT ; seconde facture de 500,00 € HT annulée par
    // un avoir d'annulation. CA 2 000,00 − 300,00 = 1 700,00 € ; marge 2 000,00 − 512,34 − 300,00 = 1 187,66 €. Lectures écartées :
    // avoir non déduit (2 000,00 € ; 1 487,66 €) ; avoir déduit TTC (1 640,00 € ; 1 127,66 €) ; brouillon déduit (1 600,00 €) ;
    // avoir d'annulation déduit (1 200,00 €) ; marge non nette de l'avoir (1 487,66 €).
    test('avoir partiel : déduit en HT du CA (1 700,00 €) et de la marge (1 187,66 €) ; ni l’avoir d’annulation ni le brouillon ne le sont', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Avoir');
      const a = await poserAffaire({ commercial: k, signeLe: '2026-07-08T10:00:00.000Z', totalHt: '2000.00', achats: '512.34' });
      const facture = await poserFacture({ chantierId: a.id, jour: '2026-07-10', ht: '2000.00', ttc: '2400.00' });
      await poserAvoir(facture, { jour: '2026-07-20', ht: '300.00', ttc: '360.00' });
      await poserAvoir(facture, { jour: '2026-07-21', ht: '100.00', ttc: '120.00', statut: 'BROUILLON' });
      const annulee = await poserFacture({ chantierId: a.id, jour: '2026-07-11', ht: '500.00', ttc: '600.00' });
      await poserAvoir(annulee, { jour: '2026-07-12', ht: '500.00', ttc: '600.00', annulation: true });
      const ligne = doitAvoir(await stats('month', '2026-07-15'), k, 'avoir');
      assert.deepEqual(totaux(ligne), [1, 1700, 1187.66, 0]);
      assert.deepEqual(affairesDe(ligne), [[a.id, 1700, 1187.66, 'COMMANDE', '2026-07-08']]);
    });

    // Fenêtre 2026-07, autre commercial. Affaire annulée signée en juillet (900 €) : exclue. Lecture écartée : affaire annulée
    // comptée (nbAffaires 2, CA 1 150,00 €).
    test('affaire annulée : exclue des affaires, du CA et de la marge de son mois', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Annulée');
      const gardee = await poserAffaire({ commercial: k, signeLe: '2026-07-09T10:00:00.000Z', totalHt: '250.00' });
      await poserAffaire({ commercial: k, signeLe: '2026-07-10T10:00:00.000Z', totalHt: '900.00', statut: 'ANNULE', annuleLe: '2026-07-25T10:00:00.000Z' });
      const ligne = doitAvoir(await stats('month', '2026-07-15'), k, 'annulée');
      assert.deepEqual(totaux(ligne), [1, 250, 250, 0]);
      assert.deepEqual(affairesDe(ligne).map((x) => x[0]), [gardee.id]);
    });

    // Fenêtre 2026-07, autre commercial. Affaire T, signée en juillet, terminée le 25-07 et non encaissée (700 €) ; affaire U,
    // signée en juin, terminée le 10-07 (450 €). L'ancien calcul (Terminé et Encaissé, mois de la clôture) comptait U en juillet
    // une fois encaissée, et jamais T avant son encaissement. Lectures écartées : encaissement exigé (juillet 0, puis 1 150,00 €) ;
    // mois de la clôture (U en juillet).
    test('case « Encaissé » sans effet : l’affaire du mois compte sans encaissement, l’encaisser ne change rien ; une affaire signée le mois d’avant n’entre pas dans le mois de sa clôture (fait « commande »)', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Encaissement');
      const t = await poserAffaire({ commercial: k, signeLe: '2026-07-06T10:00:00.000Z', totalHt: '700.00', statut: 'TERMINE', premiereCloture: '2026-07-25', dateFin: '2026-07-25T00:00:00.000Z' });
      const u = await poserAffaire({ commercial: k, signeLe: '2026-06-10T10:00:00.000Z', totalHt: '450.00', statut: 'TERMINE', premiereCloture: '2026-07-10', dateFin: '2026-07-10T00:00:00.000Z' });
      const avant = doitAvoir(await stats('month', '2026-07-15'), k, 'avant encaissement');
      assert.deepEqual(totaux(avant), [1, 700, 700, 0]);
      assert.deepEqual(affairesDe(avant).map((x) => x[0]), [t.id]);
      for (const chantier of [t, u]) await ok(appeler('patch', `/chantiers/${chantier.id}/encaisse`, { encaisse: true }));
      assert.deepEqual(doitAvoir(await stats('month', '2026-07-15'), k, 'après encaissement'), avant, 'ligne identique après encaissement');
      assert.deepEqual(affairesDe(doitAvoir(await stats('month', '2026-06-15'), k, 'juin')).map((x) => x[0]), [u.id], 'U reste au mois de sa signature');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Tableau de bord et marge masquée (v2, M1 ; v1 § 3, choix 3 et 7)
    // ------------------------------------------------------------------------------------------------------------------

    // Fenêtre 2026-09, réservée à ce test. G1 (plan à 10 %) : devis 1 234,56 €, vendu 1 234,56 €, achats 234,56 € → marge
    // 1 000,00 €, commission 123,456 → 123,46 €. G2 (sans plan) : devis 765,44 €, vendu 800,00 €, achats 0,01 € → CA 765,44 €,
    // marge 799,99 €, commission 0. Administration : CA 2 000,00 €, marge 1 799,99 €, taux 89,9995 %, commission 123,46 €.
    // Lectures écartées : CA lu sur le vendu (2 034,56 €) ; taux en fraction (0,899995) ou sur le vendu (88,47…) ; taux
    // arrondi par le serveur, à l'unité ou au centième (90), ou tronqué (89,99) : sur `main`, le taux n'est pas arrondi
    // ((margeTotal / caTotal) * 100) ; commission du commercial sans plan au barème d'un autre ; commission arrondie vers le
    // bas (123,45 €).
    test('tableau de bord : périodeCommerciale du mois de commission ; administration : CA, marge, taux de marge et commission de toutes les lignes ; commercial : sa commission et sa marge, sans CA ; achats et heures en mois civil', async () => {
      await regler('COMMANDE', null);
      const g1 = await nouveauCommercial('Tableau G1');
      const g2 = await nouveauCommercial('Tableau G2');
      await planDe(g1, { baremeStandard: PLAT(10) });
      await poserAffaire({ commercial: g1, signeLe: '2026-09-10T10:00:00.000Z', totalHt: '1234.56', achats: '234.56' });
      await poserAffaire({ commercial: g2, signeLe: '2026-09-11T10:00:00.000Z', totalHt: '765.44', vendu: '800.00', achats: '0.01' });
      for (const cle of ['SA', 'AD', 'AD-COM', 'DIR']) {
        const corps = (await sansEcriture(() => lireGlobal('month', '2026-09-15', auth(cle)), 200, undefined, cle)).body;
        assert.deepEqual(
          [corps.caTotal, corps.margeTotal, corps.margePct, corps.commissionCommercialeTotal, 'commissionTotal' in corps],
          [2000, 1799.99, 89.9995, 123.46, false], cle,
        );
        assert.deepEqual(corps.periodeCommerciale, {
          period: 'month', mois: '2026-09', periodStart: '2026-09-01', periodEnd: '2026-09-30',
          moisDeCommission: [{ mois: '2026-09', premierJour: '2026-09-01', dernierJour: '2026-09-30', statut: 'OUVERT' }], indicatif: true, avertissements: [],
        }, cle);
        assert.equal('sansPlanCommercial' in corps, false, `${cle} : sansPlanCommercial retiré`);
      }
      const deG1 = await ok(lireGlobal('month', '2026-09-15', g1.auth));
      assert.deepEqual([deG1.commissionTotal, deG1.margeTotal, 'caTotal' in deG1, 'commissionCommercialeTotal' in deG1, 'margePct' in deG1, deG1.periodeCommerciale.mois], [123.46, 1000, false, false, false, '2026-09']);
      const deG2 = await ok(lireGlobal('month', '2026-09-15', g2.auth));
      assert.deepEqual([deG2.commissionTotal, deG2.margeTotal], [0, 799.99]);
      // Comptes hors administration et commerciaux : ni période commerciale ni montant commercial.
      for (const cle of ['RESP', 'CT', 'TECH', 'AT', 'DC', 'AC', 'CPT']) {
        const corps = (await sansEcriture(() => lireGlobal('month', '2026-09-15', auth(cle)), 200, undefined, cle)).body;
        for (const champ of ['periodeCommerciale', 'caTotal', 'margeTotal', 'margePct', 'commissionCommercialeTotal', 'commissionTotal']) assert.equal(champ in corps, false, `${cle} : ${champ} absent`);
      }
      // Coupure 20 (choix 7) : le 25-09 tombe dans le mois de commission 10-2026 (du 21-09 au 20-10), où G1 n'a pas d'affaire ;
      // la période des achats et des heures reste le mois civil de septembre.
      await regler('COMMANDE', 20);
      try {
        const decale = await ok(lireGlobal('month', '2026-09-25', g1.auth));
        assert.deepEqual([decale.period, decale.periodStart, decale.periodEnd], ['month', '2026-09-01', '2026-09-30'], 'période civile');
        assert.deepEqual([decale.periodeCommerciale.mois, decale.periodeCommerciale.periodStart, decale.periodeCommerciale.periodEnd], ['2026-10', '2026-09-21', '2026-10-20']);
        assert.deepEqual([decale.commissionTotal, decale.margeTotal], [0, 0]);
        const avant = await ok(lireGlobal('month', '2026-09-05', g1.auth));
        assert.deepEqual([avant.periodeCommerciale.mois, avant.periodeCommerciale.periodStart, avant.periodeCommerciale.periodEnd, avant.commissionTotal], ['2026-09', '2026-08-21', '2026-09-20', 123.46]);
      } finally {
        await regler('COMMANDE', null);
      }
    });

    // Même fenêtre 2026-09. Marge masquée par la société : la marge disparaît des lignes, des affaires et du tableau de bord ; le CA
    // et la commission restent (M1). Lecture écartée : commission ou CA retirés avec la marge (ancien comportement du tableau de
    // bord : caTotal et commissions absents sous le réglage) ; marge mise à 0 au lieu d'être retirée.
    test('marge masquée par la société : margeVisible false, marges des lignes et des affaires à null pour l’administration et le commercial ; CA et commission rendus ; tableau de bord sans marge ni taux de marge', async () => {
      await regler('COMMANDE', null);
      const g = await nouveauCommercial('Marge masquée');
      await planDe(g, { baremeStandard: PLAT(10) });
      const a = await poserAffaire({ commercial: g, signeLe: '2026-08-10T10:00:00.000Z', totalHt: '432.10', achats: '32.10' });
      await margeAffichee(false);
      try {
        for (const [qui, en] of [['SA', sa()], ['DIR', auth('DIR')], ['commercial', g.auth]]) {
          const corps = await stats('month', '2026-08-15', en);
          assert.equal(corps.margeVisible, false, qui);
          for (const l of corps.commerciaux) {
            assert.equal(l.margeTotal, null, `${qui} : marge de ${l.name}`);
            assert.ok(l.affaires.every((x) => x.marge === null), `${qui} : marges des affaires de ${l.name}`);
          }
          // CA 432,10 € ; commission 43,21 € (10 % de 432,10 €, et non de la marge 400,00 €).
          const ligne = doitAvoir(corps, g, qui);
          assert.deepEqual(totaux(ligne), [1, 432.1, null, 43.21], qui);
          assert.deepEqual(affairesDe(ligne), [[a.id, 432.1, null, 'COMMANDE', '2026-08-10']], qui);
        }
        const admin = await ok(lireGlobal('month', '2026-08-15'));
        assert.deepEqual(['caTotal' in admin, 'commissionCommercialeTotal' in admin, 'margeTotal' in admin, 'margePct' in admin], [true, true, false, false]);
        assert.ok(admin.caTotal >= 432.1 && admin.commissionCommercialeTotal >= 43.21, 'CA et commission de l’administration rendus');
        const commercial = await ok(lireGlobal('month', '2026-08-15', g.auth));
        assert.deepEqual([commercial.commissionTotal, 'margeTotal' in commercial, 'caTotal' in commercial], [43.21, false, false]);
      } finally {
        await margeAffichee(true);
      }
      // Marge de nouveau affichée : 432,10 − 32,10 = 400,00 €.
      assert.deepEqual(totaux(doitAvoir(await stats('month', '2026-08-15', g.auth), g, 'marge affichée')), [1, 432.1, 400, 43.21]);
    });

    // Fenêtres 2026-04 et 2026-05, autre commercial. Affaire F : devis signé le 02-04 (total HT 1 500,00 €), vendu 1 600,00 €,
    // achats 100,00 €, première clôture le 20-05. Fait « fin des travaux » : l'affaire compte au 20-05, CA = vendu 1 600,00 €, marge
    // 1 500,00 € ; fait « commande » : au 02-04, CA = total HT du devis 1 500,00 €. Lecture écartée : total HT du devis signé dès
    // qu'il existe, quel que soit le fait générateur (version 1 : « total HT du devis signé, ou vendu » ; 1 500,00 € en mai). Ajout
    // de l'audit des montants de #1120 (mutant S2).
    test('fait « fin des travaux » : le CA d’une affaire issue d’un devis signé est le vendu (1 600,00 €), et non le total HT du devis (1 500,00 €), qui reste celui du fait « commande »', async () => {
      const k = await nouveauCommercial('Fin des travaux et devis');
      const f = await poserAffaire({ commercial: k, signeLe: '2026-04-02T10:00:00.000Z', totalHt: '1500.00', vendu: '1600.00', achats: '100.00', statut: 'TERMINE', premiereCloture: '2026-05-20', dateFin: '2026-05-20T00:00:00.000Z' });
      await regler('FIN_TRAVAUX', null);
      try {
        const ligne = doitAvoir(await stats('month', '2026-05-20'), k, 'fin des travaux');
        assert.deepEqual(totaux(ligne), [1, 1600, 1500, 0]);
        assert.deepEqual(affairesDe(ligne), [[f.id, 1600, 1500, 'FIN_TRAVAUX', '2026-05-20']]);
        assert.deepEqual(totaux(doitAvoir(await stats('month', '2026-04-15'), k, 'avril, fin des travaux')), [0, 0, 0, 0]);
      } finally {
        await regler('COMMANDE', null);
      }
      assert.deepEqual(affairesDe(doitAvoir(await stats('month', '2026-04-15'), k, 'commande')), [[f.id, 1500, 1500, 'COMMANDE', '2026-04-02']]);
    });

    // Fenêtre 2027-03, réservée à ce test : aucune autre affaire n'y tombe (coupure nulle). H1 et H2, plan à 10 % : devis de
    // 1 100,10 € et de 2 200,20 € HT, sans achats ; montants dus 110,01 € et 220,02 €. Tableau de bord de l'administration : CA et
    // marge 3 300,30 €, taux 100 %, commission 330,03 €. Lecture écartée : lignes sommées en flottants (3 300,2999999999997 € et
    // 330,03000000000003 €) au lieu du décimal exact des sommes des statistiques (#208). Ajout de l'audit des montants de #1120
    // (mutants G1 et G2).
    test('tableau de bord : CA, marge et commission de l’administration sommés en décimal exact sur les lignes (3 300,30 € et 330,03 €, et non 3 300,2999999999997 € ni 330,03000000000003 €)', async () => {
      await regler('COMMANDE', null);
      const h1 = await nouveauCommercial('Somme H1');
      const h2 = await nouveauCommercial('Somme H2');
      for (const h of [h1, h2]) await planDe(h, { baremeStandard: PLAT(10) });
      await poserAffaire({ commercial: h1, signeLe: '2027-03-10T10:00:00.000Z', totalHt: '1100.10' });
      await poserAffaire({ commercial: h2, signeLe: '2027-03-11T10:00:00.000Z', totalHt: '2200.20' });
      const corps = await stats('month', '2027-03-15');
      assert.deepEqual([totaux(doitAvoir(corps, h1, 'H1')), totaux(doitAvoir(corps, h2, 'H2'))], [[1, 1100.1, 1100.1, 110.01], [1, 2200.2, 2200.2, 220.02]]);
      const tableau = await ok(lireGlobal('month', '2027-03-15'));
      assert.deepEqual([tableau.caTotal, tableau.margeTotal, tableau.margePct, tableau.commissionCommercialeTotal], [3300.3, 3300.3, 100, 330.03]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Commerciaux listés (v2) et absence de fait générateur (v2, « Affaires d'une période »)
    // ------------------------------------------------------------------------------------------------------------------

    // Fenêtre 2026-10. Un commercial désactivé avec une affaire (777,77 €) est listé, marqué inactif ; un autre désactivé sans
    // affaire ne l'est pas ; un commercial actif sans affaire l'est, à zéro.
    test('commerciaux listés : le commercial désactivé qui a une affaire sur la période est listé (actif false), celui sans affaire non ; un commercial actif sans affaire l’est, à zéro', async () => {
      await regler('COMMANDE', null);
      const parti = await nouveauCommercial('Parti avec affaire');
      const absent = await nouveauCommercial('Parti sans affaire', { actif: false });
      const actif = await nouveauCommercial('Actif sans affaire');
      const a = await poserAffaire({ commercial: parti, signeLe: '2026-10-05T10:00:00.000Z', totalHt: '777.77' });
      await prisma.user.update({ where: { id: parti.id }, data: { actif: false } });
      const corps = await stats('month', '2026-10-15');
      const ligne = doitAvoir(corps, parti, 'désactivé avec affaire');
      assert.deepEqual([ligne.actif, ...totaux(ligne)], [false, 1, 777.77, 777.77, 0]);
      assert.deepEqual(affairesDe(ligne).map((x) => x[0]), [a.id]);
      assert.equal(ligneDe(corps, absent), undefined, 'désactivé sans affaire absent');
      const vide = doitAvoir(corps, actif, 'actif sans affaire');
      assert.deepEqual([vide.actif, ...totaux(vide), vide.affaires], [true, 0, 0, 0, 0, []]);
      // Hors de sa période, le commercial désactivé n'est plus listé.
      assert.equal(ligneDe(await stats('month', '2026-11-15'), parti), undefined, 'désactivé absent hors de sa période');
    });

    // Fenêtre 2026-11. Sans fait générateur réglé : aucune affaire, aucune commission, l'avertissement du serveur ; l'affaire
    // signée le 05-11 et la prime de suivi marquée pour 11-2026 ne comptent pas. Lecture écartée : repli sur un fait générateur
    // par défaut (CA 300,00 €) ; prime comptée sans calcul (25,00 €).
    test('sans fait générateur réglé : aucune affaire ni commission, avertissement du serveur sur la page et sur le tableau de bord ; le réglage rétabli, l’affaire revient', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Sans fait générateur');
      await planDe(k, { baremeStandard: PLAT(10), primeSuiviAdministratif: 25 });
      const a = await poserAffaire({ commercial: k, signeLe: '2026-11-05T10:00:00.000Z', totalHt: '300.00' });
      await marquer(k, '2026-11');
      await regler(null, null);
      try {
        const corps = await stats('month', '2026-11-15');
        assert.deepEqual([corps.mois, corps.avertissements, corps.reglages], ['2026-11', [AVERTISSEMENT], { faitGenerateur: null, jourCoupure: null }]);
        const ligne = doitAvoir(corps, k, 'sans fait générateur');
        assert.deepEqual([...totaux(ligne), ligne.affaires], [0, 0, 0, 0, []]);
        assert.ok(corps.commerciaux.every((l) => l.nbAffaires === 0 && l.commissionTotal === 0), 'aucune ligne ne porte d’affaire ni de commission');
        const tableau = await ok(lireGlobal('month', '2026-11-15'));
        assert.deepEqual([tableau.periodeCommerciale.avertissements, tableau.caTotal, tableau.commissionCommercialeTotal], [[AVERTISSEMENT], 0, 0]);
        assert.deepEqual((await ok(lireGlobal('month', '2026-11-15', k.auth))).periodeCommerciale.avertissements, [AVERTISSEMENT]);
      } finally {
        await regler('COMMANDE', null);
      }
      // 10 % de 300,00 € + 25,00 € de prime = 55,00 €.
      const retour = doitAvoir(await stats('month', '2026-11-15'), k, 'réglage rétabli');
      assert.deepEqual(totaux(retour), [1, 300, 300, 55]);
      assert.deepEqual(affairesDe(retour).map((x) => x[0]), [a.id]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Année (v1 § 3, choix 1 ; M8 : douze calculs mensuels, durée mesurée)
    // ------------------------------------------------------------------------------------------------------------------

    // Année 2027 lue le 25-12-2026 avec la coupure 20 : le 25-12 tombe dans le mois 01-2027 (du 21-12-2026 au 20-01-2027) ;
    // l'année va du 21-12-2026 au 20-12-2027. Affaire signée le 22-12-2026 (510,00 €) : en 2027 ; signée le 20-12-2026 (90,00 €) :
    // en 2026. Lectures écartées : année civile de la référence (2026, avec les deux affaires) ; année civile 2027 sans coupure
    // (aucune des deux affaires).
    test('année avec coupure 20 : lue le 25-12-2026, l’année 2027 de commission va du 21-12-2026 au 20-12-2027, douze mois contigus ; l’affaire du 22-12-2026 y compte, celle du 20-12-2026 non', async () => {
      await regler('COMMANDE', 20);
      try {
        const k = await nouveauCommercial('Année coupure');
        const dans = await poserAffaire({ commercial: k, signeLe: '2026-12-22T10:00:00.000Z', totalHt: '510.00' });
        await poserAffaire({ commercial: k, signeLe: '2026-12-20T10:00:00.000Z', totalHt: '90.00' });
        const corps = await stats('year', '2026-12-25');
        assert.deepEqual([corps.period, corps.mois, corps.periodStart, corps.periodEnd], ['year', '2027-01', '2026-12-21', '2027-12-20']);
        assert.deepEqual(corps.moisDeCommission.map((m) => m.mois), Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`));
        assert.equal(corps.moisDeCommission[0].premierJour, '2026-12-21');
        for (let i = 1; i < 12; i += 1) assert.equal(corps.moisDeCommission[i].premierJour, lendemain(corps.moisDeCommission[i - 1].dernierJour), `mois ${i + 1} contigu`);
        assert.ok(corps.moisDeCommission.every((m) => m.statut === 'OUVERT'));
        const ligne = doitAvoir(corps, k, 'année 2027');
        assert.deepEqual(totaux(ligne), [1, 510, 510, 0]);
        assert.deepEqual(affairesDe(ligne).map((x) => [x[0], x[4]]), [[dans.id, '2026-12-22']]);
      } finally {
        await regler('COMMANDE', null);
      }
    });

    // Année 2026, coupure nulle, douze mois ouverts. Affaires de K (plan à 3 %) : 1 000,01 € le 12-01, 2 000,02 € le 10-12.
    // Montants dus : 30,0003 → 30,00 € ; 60,0006 → 60,00 € ; année 90,00 €. M8 : durée de la lecture par l'administration (toutes
    // les lignes de la base, douze calculs mensuels) rapportée en diagnostic.
    test('année 2026 : douze mois de commission du 01-01 au 31-12, contigus, tous ouverts (indicatif) ; CA et commission sommés sur l’année (3 000,03 €, 90,00 €) ; durée de la lecture mesurée (M8)', async (t) => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Année');
      await planDe(k, { baremeStandard: PLAT(3) });
      await poserAffaire({ commercial: k, signeLe: '2026-01-12T10:00:00.000Z', totalHt: '1000.01' });
      await poserAffaire({ commercial: k, signeLe: '2026-12-10T10:00:00.000Z', totalHt: '2000.02' });
      const debut = performance.now();
      const corps = await stats('year', '2026-06-15');
      const duree = performance.now() - debut;
      t.diagnostic(`M8 : vue « Année » (12 mois ouverts, ${corps.commerciaux.length} lignes) lue par l’administration en ${Math.round(duree)} ms`);
      const debutCommercial = performance.now();
      await stats('year', '2026-06-15', k.auth);
      t.diagnostic(`M8 : vue « Année » lue par le commercial (sa ligne) en ${Math.round(performance.now() - debutCommercial)} ms`);
      assert.deepEqual([corps.period, corps.mois, corps.periodStart, corps.periodEnd, corps.indicatif, corps.mention], ['year', '2026-06', '2026-01-01', '2026-12-31', true, MENTION]);
      assert.equal(corps.moisDeCommission.length, 12);
      assert.deepEqual([corps.moisDeCommission[0].premierJour, corps.moisDeCommission[11].dernierJour], ['2026-01-01', '2026-12-31']);
      for (let i = 1; i < 12; i += 1) assert.equal(corps.moisDeCommission[i].premierJour, lendemain(corps.moisDeCommission[i - 1].dernierJour), `mois ${i + 1} contigu`);
      assert.ok(corps.moisDeCommission.every((m) => m.statut === 'OUVERT'));
      assert.deepEqual(totaux(doitAvoir(corps, k, 'année 2026')), [2, 3000.03, 3000.03, 90]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Mois arrêté, mois réputé arrêté, complément (v2, « Commission d'une période » ; cadrage d'I-2b, § 2.2 et § 3). Joués en
    // dernier : le premier arrêté (02-2025) suppose qu'aucune affaire plus ancienne ne soit en attente.
    // ------------------------------------------------------------------------------------------------------------------

    const arretes = { k: null, a1: null, a0: null, a2: null };

    // P (plan à 10 % depuis le 01-01-2024), fait « commande », coupure nulle. A1 signée le 10-02-2025 (1 000,00 €), arrêtée avec
    // février : relevé 100,00 €. Puis, après l'arrêté, un avoir partiel de 200,00 € HT sur A1 et un achat de 123,45 €.
    // Attendus de février : CA 800,00 € et marge 676,55 € (relus : 1 000,00 − 200,00 ; 1 000,00 − 200,00 − 123,45), commission
    // 100,00 € (relevé figé). Lectures écartées : commission recalculée sur la base du jour (80,00 €) ; CA et marge figés
    // (1 000,00 €) ; affaire figée exclue (CA 0) ; mention indicative sur un mois arrêté.
    test('mois arrêté : commission = montant dû du relevé figé (100,00 €), même après un avoir et un achat ; CA (800,00 €) et marge (676,55 €) relus à la date de lecture ; bornes figées, réponse non indicative', async () => {
      await regler('COMMANDE', null);
      arretes.k = await nouveauCommercial('Arrêtés');
      await planDe(arretes.k, { baremeStandard: PLAT(10) }, '2024-01-01');
      arretes.a1 = await poserAffaire({ commercial: arretes.k, signeLe: '2025-02-10T10:00:00.000Z', totalHt: '1000.00', creeLe: '2025-02-01T09:00:00.000Z' });
      assert.equal(doitAvoir(await stats('month', '2025-02-15'), arretes.k, 'février ouvert').commissionTotal, 100);
      await ok(appeler('post', '/commissions/arretes', { mois: '2025-02' }), 201);
      const releves = await prisma.releveCommission.findMany({ where: { commercialId: arretes.k.id, arrete: { mois: '2025-02' } }, select: { montantDu: true } });
      assert.deepEqual(releves.map((r) => r.montantDu.toString()), ['100'], 'relevé figé de février');
      const facture = await poserFacture({ chantierId: arretes.a1.id, jour: '2025-03-03', ht: '1000.00', ttc: '1200.00' });
      await poserAvoir(facture, { jour: '2025-03-05', ht: '200.00', ttc: '240.00' });
      await enReplica(achatDe(arretes.a1.id, '123.45'));
      const corps = (await sansEcriture(() => lireStats('month', '2025-02-15'), 200, undefined, 'février arrêté')).body;
      assert.deepEqual([corps.mois, corps.periodStart, corps.periodEnd, corps.indicatif, corps.mention], ['2025-02', '2025-02-01', '2025-02-28', false, null]);
      assert.deepEqual(corps.moisDeCommission, [{ mois: '2025-02', premierJour: '2025-02-01', dernierJour: '2025-02-28', statut: 'ARRETE' }]);
      const ligne = doitAvoir(corps, arretes.k, 'février arrêté');
      assert.deepEqual(totaux(ligne), [1, 800, 676.55, 100]);
      assert.deepEqual(affairesDe(ligne), [[arretes.a1.id, 800, 676.55, 'COMMANDE', '2025-02-10']]);
      assert.deepEqual(totaux(doitAvoir(await stats('month', '2025-02-15', arretes.k.auth), arretes.k, 'commercial')), [1, 800, 676.55, 100]);
    });

    // A0, signée le 15-01-2025 (500,00 €) et posée après l'arrêté de février : son jour tombe dans le mois réputé arrêté 01-2025.
    // Attendus de janvier : commission 0,00 € (pas de relevé), A0 présente (CA et marge 500,00 €). Lectures écartées : complément
    // compté au mois d'origine (50,00 €) ; affaire tardive retirée de son mois (CA 0).
    test('mois réputé arrêté : commission 0,00 € (aucun relevé), l’affaire tardive y reste à son jour (CA et marge 500,00 €) ; réponse non indicative', async () => {
      assert.ok(arretes.k, 'test précédent joué');
      arretes.a0 = await poserAffaire({ commercial: arretes.k, signeLe: '2025-01-15T10:00:00.000Z', totalHt: '500.00', creeLe: '2025-01-02T09:00:00.000Z' });
      const corps = await stats('month', '2025-01-20');
      assert.deepEqual([corps.mois, corps.periodStart, corps.periodEnd, corps.indicatif, corps.mention], ['2025-01', '2025-01-01', '2025-01-31', false, null]);
      assert.deepEqual(corps.moisDeCommission, [{ mois: '2025-01', premierJour: '2025-01-01', dernierJour: '2025-01-31', statut: 'REPUTE_ARRETE' }]);
      const ligne = doitAvoir(corps, arretes.k, 'janvier réputé arrêté');
      assert.deepEqual(totaux(ligne), [1, 500, 500, 0]);
      assert.deepEqual(affairesDe(ligne), [[arretes.a0.id, 500, 500, 'COMMANDE', '2025-01-15']]);
    });

    // Premier mois ouvert 03-2025 (du 01-03, lendemain du dernier jour arrêté, au 31-03). A2 signée le 12-03-2025 (300,00 €) :
    // 30,00 € ; complément de 01-2025 pour A0 : 50,00 € ; montant dû 80,00 €. A0 n'entre pas dans le CA de mars. Lectures écartées :
    // complément absent (30,00 €) ; A0 comptée au mois de son complément (CA 800,00 €).
    test('premier mois ouvert : montant dû 80,00 € (30,00 € de mars + complément de 50,00 € de l’affaire tardive de 01-2025), CA de mars 300,00 € sans l’affaire tardive ; recoupé avec l’écran « Commissions »', async () => {
      assert.ok(arretes.a0, 'test précédent joué');
      arretes.a2 = await poserAffaire({ commercial: arretes.k, signeLe: '2025-03-12T10:00:00.000Z', totalHt: '300.00', creeLe: '2025-03-01T09:00:00.000Z' });
      const corps = await stats('month', '2025-03-20');
      assert.deepEqual([corps.mois, corps.periodStart, corps.periodEnd, corps.indicatif, corps.mention], ['2025-03', '2025-03-01', '2025-03-31', true, MENTION]);
      const ligne = doitAvoir(corps, arretes.k, 'mars');
      assert.deepEqual(totaux(ligne), [1, 300, 300, 80]);
      assert.deepEqual(affairesDe(ligne).map((x) => x[0]), [arretes.a2.id]);
      assert.equal(await montantDuCalcul('2025-03', arretes.k), 80);
    });

    // Premier trimestre 2025 : janvier réputé arrêté (0), février arrêté (100,00 €), mars ouvert (80,00 €) : commission 180,00 € ;
    // CA 500,00 + 800,00 + 300,00 = 1 600,00 € ; marge 500,00 + 676,55 + 300,00 = 1 476,55 €. Lectures écartées : complément
    // compté deux fois (au mois d'origine et au mois ouvert : 230,00 €) ; février recalculé (160,00 €) ; avoir non déduit du CA
    // (1 800,00 €).
    test('trimestre mêlant les trois statuts : 01-2025 réputé arrêté, 02-2025 arrêté, 03-2025 ouvert ; bornes contiguës, commission 180,00 €, CA 1 600,00 €, marge 1 476,55 €, réponse indicative ; année 2025 contiguë', async () => {
      assert.ok(arretes.a2, 'test précédent joué');
      const corps = await stats('quarter', '2025-02-15');
      assert.deepEqual([corps.mois, corps.periodStart, corps.periodEnd, corps.indicatif, corps.mention], ['2025-02', '2025-01-01', '2025-03-31', true, MENTION]);
      assert.deepEqual(corps.moisDeCommission, [
        { mois: '2025-01', premierJour: '2025-01-01', dernierJour: '2025-01-31', statut: 'REPUTE_ARRETE' },
        { mois: '2025-02', premierJour: '2025-02-01', dernierJour: '2025-02-28', statut: 'ARRETE' },
        { mois: '2025-03', premierJour: '2025-03-01', dernierJour: '2025-03-31', statut: 'OUVERT' },
      ]);
      const ligne = doitAvoir(corps, arretes.k, 'premier trimestre 2025');
      assert.deepEqual(totaux(ligne), [3, 1600, 1476.55, 180]);
      // Tri par CA décroissant : A1 (800,00 €), A0 (500,00 €), A2 (300,00 €).
      assert.deepEqual(affairesDe(ligne).map((x) => [x[0], x[1]]), [[arretes.a1.id, 800], [arretes.a0.id, 500], [arretes.a2.id, 300]]);
      const annee = await stats('year', '2025-07-01');
      assert.deepEqual([annee.periodStart, annee.periodEnd, annee.moisDeCommission.length], ['2025-01-01', '2025-12-31', 12]);
      assert.deepEqual(annee.moisDeCommission.slice(0, 3).map((m) => m.statut), ['REPUTE_ARRETE', 'ARRETE', 'OUVERT']);
      assert.ok(annee.moisDeCommission.slice(3).every((m) => m.statut === 'OUVERT'));
      for (let i = 1; i < 12; i += 1) assert.equal(annee.moisDeCommission[i].premierJour, lendemain(annee.moisDeCommission[i - 1].dernierJour), `mois ${i + 1} contigu`);
      assert.deepEqual(totaux(doitAvoir(annee, arretes.k, 'année 2025')), [3, 1600, 1476.55, 180]);
    });

    // Y (plan à 10 % depuis le 01-01-2024) : affaire signée le 20-01-2025 (400,00 €), posée après l'arrêté de février ; tardive, son
    // complément de 40,00 € entre dans le montant dû du premier mois ouvert (03-2025), où Y n'a aucune affaire. Y est ensuite
    // désactivé. Mars : Y listé (actif false, aucune affaire, CA 0, commission 40,00 €) ; le tableau de bord de l'administration
    // reprend la somme des lignes, Y compris. Lecture écartée : inactifs listés seulement s'ils ont une affaire sur la période (la
    // version 2 dit « les inactifs qui ont une affaire ou un montant dû sur la période ») : Y absent, ses 40,00 € perdus pour le
    // tableau de bord. Ajout de l'audit des montants de #1120 (mutant S12).
    test('commerciaux listés : un commercial désactivé sans affaire sur la période, mais avec un montant dû (complément de 40,00 €), est listé ; le tableau de bord compte sa commission', async () => {
      assert.ok(arretes.a2, 'tests précédents joués');
      const y = await nouveauCommercial('Parti avec complément');
      await planDe(y, { baremeStandard: PLAT(10) }, '2024-01-01');
      await poserAffaire({ commercial: y, signeLe: '2025-01-20T10:00:00.000Z', totalHt: '400.00', creeLe: '2025-01-05T09:00:00.000Z' });
      await prisma.user.update({ where: { id: y.id }, data: { actif: false } });
      const corps = await stats('month', '2025-03-20');
      const ligne = doitAvoir(corps, y, 'désactivé avec un montant dû');
      assert.deepEqual([ligne.actif, ...totaux(ligne), ligne.affaires], [false, 0, 0, 0, 40, []]);
      const tableau = await ok(lireGlobal('month', '2025-03-20'));
      const centimes = (cle) => corps.commerciaux.reduce((s, l) => s + Math.round(l[cle] * 100), 0) / 100;
      assert.deepEqual([tableau.caTotal, tableau.commissionCommercialeTotal], [centimes('caTotal'), centimes('commissionTotal')]);
    });

    // Coupure changée après l'arrêté de février (nulle, puis 20 ; R-1102-1). Z (sans plan) : affaires signées le 25-01-2025
    // (100,00 €) et le 25-02-2025 (200,00 €), posées après l'arrêté (tardives, comptées à leur jour). Attendus :
    //  - janvier, réputé arrêté : bornes de la coupure figée du premier arrêté (nulle), du 01-01 au 31-01 ; Z : 100,00 € ;
    //  - février, arrêté : bornes figées, du 01-02 au 28-02 ; une référence au 25-02 reste en 02-2025 ; Z : 200,00 € ; P : CA
    //    800,00 €, commission du relevé 100,00 € ;
    //  - mars, premier mois ouvert : du 01-03, lendemain du dernier jour arrêté, au 20-03 ; Z : 0 ; P : 300,00 € et 80,00 € ;
    //  - premier trimestre du 01-01 au 20-03 ; année 2025 contiguë (avril du 21-03 au 20-04).
    // Lectures écartées : mois réputé arrêté aux bornes de la coupure actuelle (lettre de la version 2, « bornes du mois ouvert
    // sinon » : du 21-12-2024 au 20-01-2025, Z 0 en janvier) ; mois arrêté aux bornes de la coupure actuelle (du 21-01 au 20-02 :
    // Z 100,00 € en février) ; jour de référence arrêté lu selon la coupure actuelle (25-02 en 03-2025) ; premier mois ouvert aux
    // bornes de sa clé (du 21-02 au 20-03 : Z 200,00 € en mars). Ajout de l'audit des montants de #1120 (mutants S17 à S20).
    test('coupure changée après l’arrêté : bornes figées du mois arrêté, coupure du premier arrêté pour le mois réputé arrêté, premier mois ouvert du lendemain du dernier jour arrêté ; affaires et montants de chaque mois en conséquence', async () => {
      assert.ok(arretes.a2, 'tests précédents joués');
      const z = await nouveauCommercial('Coupure après arrêté');
      await poserAffaire({ commercial: z, signeLe: '2025-01-25T10:00:00.000Z', totalHt: '100.00', creeLe: '2025-01-05T09:00:00.000Z' });
      await poserAffaire({ commercial: z, signeLe: '2025-02-25T10:00:00.000Z', totalHt: '200.00', creeLe: '2025-02-05T09:00:00.000Z' });
      await regler('COMMANDE', 20);
      try {
        const janvier = await stats('month', '2025-01-10');
        assert.deepEqual(janvier.moisDeCommission, [{ mois: '2025-01', premierJour: '2025-01-01', dernierJour: '2025-01-31', statut: 'REPUTE_ARRETE' }]);
        assert.deepEqual(totaux(doitAvoir(janvier, z, 'janvier')), [1, 100, 100, 0]);
        const fevrier = await stats('month', '2025-02-25');
        assert.deepEqual(fevrier.moisDeCommission, [{ mois: '2025-02', premierJour: '2025-02-01', dernierJour: '2025-02-28', statut: 'ARRETE' }]);
        assert.deepEqual(totaux(doitAvoir(fevrier, z, 'février')), [1, 200, 200, 0]);
        assert.deepEqual(totaux(doitAvoir(fevrier, arretes.k, 'février, P')), [1, 800, 676.55, 100]);
        const mars = await stats('month', '2025-03-05');
        assert.deepEqual(mars.moisDeCommission, [{ mois: '2025-03', premierJour: '2025-03-01', dernierJour: '2025-03-20', statut: 'OUVERT' }]);
        assert.deepEqual(totaux(doitAvoir(mars, z, 'mars')), [0, 0, 0, 0]);
        assert.deepEqual(totaux(doitAvoir(mars, arretes.k, 'mars, P')), [1, 300, 300, 80]);
        const trimestre = await stats('quarter', '2025-02-25');
        assert.deepEqual([trimestre.periodStart, trimestre.periodEnd], ['2025-01-01', '2025-03-20']);
        const annee = await stats('year', '2025-02-25');
        assert.equal(annee.moisDeCommission[3].premierJour, '2025-03-21');
        for (let i = 1; i < 12; i += 1) assert.equal(annee.moisDeCommission[i].premierJour, lendemain(annee.moisDeCommission[i - 1].dernierJour), `mois ${i + 1} contigu`);
      } finally {
        await regler('COMMANDE', null);
      }
    });
  });
}
