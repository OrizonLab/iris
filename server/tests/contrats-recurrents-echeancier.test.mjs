// Lot (k), sous-lot K-1a-4 : échéancier de facturation prévisionnel d'un contrat récurrent et règle de clôture, côté serveur, sur
// PostgreSQL (cadrage K-1a-4 ; consigne des tests du 29-11-2026).
//
// Décisions appliquées (réponses de Nelson du 29-11-2026, 20:06:54 UTC, mot pour mot : « 1. B / 2. B / 3a. Oui / 3b. Oui / 4. C
// / 5. A / 6. A ») et lectures retenues par Claude Code, à corriger par Nelson si besoin (détail dans
// contrats-recurrents-echeancier-calcul.test.mjs, qui éprouve le calcul sans base) :
//  - 4 « C » : « On ne peut clore le contrat qu'une fois la dernière date de fin atteinte » ; « Clos » veut dire qu'il ne reste
//    rien à facturer. Lecture retenue : la clôture attend le dernier jour facturé (date de fin la plus tardive des lignes, bornée
//    par la fin de l'engagement sans reconduction, réponse 3a), comparé au jour civil de l'entreprise (fuseau de la société) ;
//    ce jour atteint, elle est admise ; refus 409 « Une ligne se facture encore jusqu’au JJ-MM-AAAA : le contrat se clôt à partir de
//    cette date. » ;
//  - réponse « 10.A » du 28-11-2026 : l'administration (super administrateur, administrateur, administrateur aussi commercial,
//    directeur) et l'assistante technique consultent le registre ; les sept autres types reçoivent 403 ; en session seulement.
// Choix du cadrage (choix par défaut, à confirmer) : échéancier calculé à chaque lecture, rien n'est stocké (aucune table, aucune
// écriture par la lecture) ; contrat annulé sans échéancier ; horizon d'un échéancier sans fin connue compté depuis le jour civil
// de l'entreprise ; refus 422 au-delà de `PLAFOND_MONTANT`.
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base jetable propre au fichier :
//  - droits de `GET /api/contrats-recurrents/:id/echeancier` : 200 identique pour chaque compte admis, 403 au message de la garde
//    pour les sept autres types, 401 sans session, avec un jeton invalide ou une clé d'intégration aux 13 scopes, aucune route
//    /api/v1, 404 « Contrat récurrent introuvable. » ; aucune lecture n'écrit (empreinte de toute la base) ;
//  - réponse : clés exactes, montants HT relus sur des lignes réelles (décimaux de la base), jour civil de l'entreprise et horizon
//    (fuseau de la société, et non UTC), contrat qui commence plus tard, 3a, contrat annulé, plafond (422), échéancier recalculé
//    après une modification des options ou la clôture d'une ligne, et inchangé quand la fiche du catalogue change ;
//  - clôture (4 « C ») : 409 tant que le dernier jour facturé est futur, par chaque compte admis, sans écriture ; 200 le jour même ;
//    ligne la plus tardive ; engagement sans reconduction passé avec une ligne close plus tard, ligne retirée, ligne commencée après
//    l'engagement, contrat sans ligne : admis ; refus existants inchangés et leur ordre (lignes ouvertes d'abord ; contrat de
//    maintenance rattaché après la date) ; annulation toujours admise ; échéancier d'un contrat terminé égal à celui d'avant sa
//    clôture.
// Horloge : `mock.timers` sur `Date` seulement (Node 20.11 au moins), figée sur un instant où le jour de la société (Europe/Paris)
// diffère du jour UTC, remise dans un `finally`. Les jetons de session sont signés sans expiration (le rôle est relu en base), pour
// rester valables sous l'horloge figée.
//
// Correctif des montants (ordre de Nelson du 05-12-2026, « RÈGLE DES MONTANTS » : « L'année ne se compte plus au jour. » ; « Le
// choix « par an » disparaît pour les abonnements. » ; « Sur une année entièrement couverte, le total fait pile le prix annuel et
// la dernière facture de l'année porte l'écart, avec une mention de régularisation. »), repris à la demande de Claude Code (N5 du
// contrôle de cohérence) : clé `rattrapage` devenue `regularisation`, clés `montantBaseHt` et `remiseHt` ajoutées à chaque ligne
// d'échéance ; les lignes « par an » des tests 1 et 3 passent sur un contrat de maintenance (refusées sur un abonnement), et les
// montants du test 3 suivent la règle nouvelle (année incomplète au prorata des jours de chaque mois, sans régularisation). Les
// routes du correctif (remise, prix saisi, R1, Q6) sont éprouvées par contrats-recurrents-remises.test.mjs.
//
// Fichier propre au lot, avec sa base jetable, comme contrats-recurrents-lignes.test.mjs (K-1a-2), dont il reprend les aides.
// Sans TEST_DATABASE_URL, le fichier s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after, before, describe, mock } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';
import { avecOptionsCycleDeVie } from './aides/options-cycle-de-vie.mjs';

const TITRE = 'Lot K-1a-4 : échéancier de facturation prévisionnel et clôture d’un contrat récurrent (réponses de Nelson du 29-11-2026)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts (apostrophe typographique), relevés dans le code du lot (routes.ts, echeancier.ts) et dans la consigne.
const REFUS = {
  garde: 'Accès réservé à l’administration et à l’assistante technique.',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  introuvable: 'Contrat récurrent introuvable.',
  plafond: 'Montant d’échéance hors des limites acceptées.',
  statutTerminal: 'Un contrat récurrent terminé ou annulé ne change plus de statut.',
  statutInvalide: 'Statut de contrat récurrent invalide : terminé ou annulé.',
  motif: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.',
  lignesOuvertes: 'Clôturez d’abord les lignes du contrat.',
  maintenanceVivante: 'Un contrat de maintenance actif ou suspendu est rattaché : détachez-le ou clôturez-le d’abord.',
  // Audit des montants de #718, R1 : borne de sûreté du calcul (1 200 périodes).
  tropLong: 'Échéancier trop long : plus de 1 200 périodes à calculer.',
};
// Réponse 4 « C » : texte du refus, la date au format JJ-MM-AAAA.
const encoreFacturee = (jour) => `Une ligne se facture encore jusqu’au ${jour} : le contrat se clôt à partir de cette date.`;
const FUSEAU = 'Europe/Paris';
// Instants figés : 22 h 30 UTC un jour d'été, déjà le lendemain à Paris (UTC+2).
const INSTANT_1ER_JUIN_2027 = Date.UTC(2027, 4, 31, 22, 30); // UTC 31-05-2027, Paris 01-06-2027
const INSTANT_1ER_JUILLET_2027 = Date.UTC(2027, 5, 30, 22, 30); // UTC 30-06-2027, Paris 01-07-2027
const INSTANT_31_DECEMBRE_2027 = Date.UTC(2027, 11, 30, 23, 30); // UTC 30-12-2027, Paris 31-12-2027 (UTC+1)
// Sous-lot K-1b-1 (cadrage v4.1, § 3.2, table des routes, ligne de l'échéancier : « Gagne, par période et par ligne, le statut
// de facturation et, dans le périmètre du lecteur, l'identifiant et le numéro de la facture ») : `ecartConcordance` (V-1) au
// niveau de l'échéancier ; `statutFacturation`, `facture` et `montantsFiges` par période ; `statutFacturation` par ligne.
// Leur contenu est éprouvé par contrats-recurrents-facture-echeance*.test.mjs ; ici, les clés exactes seulement.
// Lot K-4b (réponses de Nelson du 21-12-2026, dont « Oui, les huit choix prudents ») : `augmentation` (taux, prochaine date
// d'effet, augmentations dues et alertes d'un abonnement actif à taux non nul ; null sinon, comme ici, où chaque contrat est à
// 0 %) ; son contenu est éprouvé par contrats-recurrents-augmentation-pose.test.mjs.
// Lot K-3a-2a (réponse de Nelson du 22-12-2026, « Oui, la date d'effet arrête tout ») : `finResiliation` (date d'effet d'une
// résiliation notée, null sans elle, comme ici) et `periodesFactureesAuDelaResiliation` (vide sans résiliation) ; leur contenu
// est éprouvé par contrats-recurrents-resiliation.test.mjs.
// Lot K-3a-3a : `engagementRestant` (terme et facture de l'engagement restant d'une résiliation notée jusqu'au terme ; null sans
// elle, comme ici) ; son contenu est éprouvé par contrats-recurrents-engagement-restant.test.mjs.
const CLES_ECHEANCIER = ['augmentation', 'aujourdhui', 'calculeJusquAu', 'ecartConcordance', 'engagementRestant', 'finEngagement', 'finFacturation', 'finResiliation', 'periodes', 'periodesFactureesAuDelaResiliation', 'sansFinConnue'];
// Lot CR-S3 (K-1b Q3, réponse A de Nelson du 13-12-2026 ; B1 et B4 du contrôle de son cadrage) : `factures` (factures vivantes
// de la période) et `montantsFigesEnPartie` par période, `montantFige` par ligne ; leur contenu est éprouvé par
// contrats-recurrents-facture-complementaire.test.mjs.
const CLES_PERIODE = ['dateFacturationPrevue', 'debut', 'facture', 'factures', 'fin', 'lignes', 'montantsFiges', 'montantsFigesEnPartie', 'statutFacturation', 'totalHt'];
// Correctif du 05-12-2026 : `rattrapage` renommé `regularisation`, sans alias ; base et remise de chaque ligne (en vue de K-1b).
const CLES_LIGNE_ECHEANCE = ['debut', 'designation', 'fin', 'ligneId', 'montantBaseHt', 'montantFige', 'montantHt', 'ordre', 'regularisation', 'remiseHt', 'statutFacturation', 'tauxTva'];
const trie = (liste) => [...liste].sort();

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_k1a4_${randomBytes(6).toString('hex')}`;
    const maintenancePg = new URL(source);
    maintenancePg.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenancePg.toString() });
    let baseCreee = false;

    let request; let app; let prisma; let appPrisma; let jwt;
    let secours = { id: '', name: '' };
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    // Jetons sans expiration : la session de secours (une heure à compter de sa vraie ouverture) serait expirée sous une horloge
    // figée plus tard ; requireAuth relit le compte et son rôle en base à chaque requête.
    const jetonDe = (id) => entete(jwt.sign({ id }, process.env.JWT_SECRET));
    const admin = () => jetonDe(secours.id);
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}${randomBytes(2).toString('hex')}`;
    const comptes = {};
    const creerCompte = async (role, cle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `k1a4.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST ${cle} ${s}`, role, ...extra } });
      return { ...compte, auth: jetonDe(compte.id) };
    };
    const ADMIS = () => [['SA', admin(), secours], ['AD', comptes.AD.auth, comptes.AD], ['AD-COM', comptes['AD-COM'].auth, comptes['AD-COM']], ['DIR', comptes.DIR.auth, comptes.DIR], ['AT', comptes.AT.auth, comptes.AT]];
    const REFUSES = () => ['CT', 'RESP', 'DC', 'AC', 'CPT', 'TECH', 'COM'].map((cle) => [cle, comptes[cle].auth]);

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
    const lireEcheancier = (id, auth = admin()) => appeler('get', `/contrats-recurrents/${id}/echeancier`, undefined, auth);
    const echeancier = async (id, auth = admin()) => ok(lireEcheancier(id, auth));

    // --- État de la base (aides de K-1a-1 et K-1a-2) ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(tables.includes('ContratRecurrentLigne') && tables.includes('ContratRecurrent') && tables.includes('JournalSaisieChantier') && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        // Aucune table d'échéances : l'échéancier n'est pas stocké (choix du cadrage, « Calculé, non stocké »).
        assert.ok(!tables.some((table) => /ech[eé]an/i.test(table) && /recurrent/i.test(table)), `aucune table d'échéances de contrat récurrent : ${tables.join(', ')}`);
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

    // --- Horloge ---
    const sousHorloge = async (instant, corps) => {
      mock.timers.enable({ apis: ['Date'], now: instant });
      try { return await corps(); } finally { mock.timers.reset(); }
    };

    // --- Données ---
    const creerClient = async (libelle) => ok(appeler('post', '/clients', { raisonSociale: `TEST Client K-1a-4 ${libelle} ${suffixe()}` }), 201);
    // Ligne valide, chaque champ écrit (aucune valeur par défaut) ; chaque test donne ses prix et ses dates (JJ-MM-AAAA).
    const corpsLigne = (extra = {}) => ({ designation: `TEST Ligne K-1a-4 ${suffixe()}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '30', periodePrix: 'MOIS', tauxTva: '20', ...extra });
    // Contrat mensuel à échoir sans engagement, début le 15-03-2027, avec ses lignes (créées dans la même transaction).
    // Lot K-3a-1 : options du cycle de vie complétées (aides/options-cycle-de-vie.mjs).
    const creerRecurrent = async (clientId, extra = {}, lignes = []) => ok(appeler('post', '/contrats-recurrents', avecOptionsCycleDeVie({
      clientId, type: 'ABONNEMENT', libelle: `TEST Abonnement K-1a-4 ${suffixe()}`, dateDebut: '15-03-2027',
      periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, ...extra, lignes,
    })), 201);
    const cloturerLigne = (id, ligneId, dateFin, auth = admin()) => appeler('post', `/contrats-recurrents/${id}/lignes/${ligneId}/cloture`, { dateFin, motif: 'TEST clôture de la ligne' }, auth);
    const fermerLigne = async (id, ligneId, dateFin) => ok(cloturerLigne(id, ligneId, dateFin));
    const ajouterLigne = async (id, ligne) => ok(appeler('post', `/contrats-recurrents/${id}/lignes`, { ...ligne, motif: 'TEST ajout de la ligne' }), 201);
    const changerStatut = (id, corps, auth = admin()) => appeler('patch', `/contrats-recurrents/${id}/statut`, corps, auth);
    const cloturer = (id, auth = admin()) => changerStatut(id, { statut: 'TERMINE', motif: 'TEST clôture du contrat' }, auth);
    // Contrat dont chaque ligne est close à la date donnée (JJ-MM-AAAA), créé et clos sous l'horloge réelle.
    const contratAvecLignesCloses = async (libelle, finLignes, extra = {}, lignes = null) => {
      const client = await creerClient(libelle);
      const contrat = await creerRecurrent(client.id, extra, lignes ?? finLignes.map(() => corpsLigne({ dateDebut: '15-03-2027' })));
      for (let i = 0; i < finLignes.length; i += 1) await fermerLigne(contrat.id, contrat.lignes[i].id, finLignes[i]);
      return contrat;
    };
    const sansCle = (objet, cle) => Object.fromEntries(Object.entries(objet).filter(([c]) => c !== cle));
    const statutEnBase = async (id) => (await prisma.contratRecurrent.findUniqueOrThrow({ where: { id } })).statut;
    // Échéancier réduit à ce qui se compare : [début, fin, date prévue, total HT, [[désignation, début, fin, montant, taux, régularisation]]].
    const resume = (e) => e.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue, p.totalHt, p.lignes.map((l) => [l.designation, l.debut, l.fin, l.montantHt, l.tauxTva, l.regularisation])]);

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
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      await ok(appeler('put', '/company', { raisonSociale: 'TEST Émetteur lot K-1a-4', siret: '45245245200052', adresse: '4 rue de l’Échéancier', codePostal: '14000', ville: 'Caen', fuseauHoraire: FUSEAU }));
      await ok(appeler('get', '/parametres'));
      comptes.AD = await creerCompte('ADMIN', 'AD');
      comptes['AD-COM'] = await creerCompte('ADMIN', 'AD-COM', { estCommercial: true });
      for (const [cle, role] of [['CT', 'CONDUCTEUR_TRAVAUX'], ['RESP', 'RESPONSABLE'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE'], ['TECH', 'TECHNICIEN'], ['COM', 'COMMERCIAL'], ['AT', 'ASSISTANTE_TECHNIQUE'], ['DIR', 'DIRECTEUR']]) {
        comptes[cle] = await creerCompte(role, cle);
      }
    });

    after(async () => {
      mock.timers.reset();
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
    // Droits de la lecture (réponse « 10.A » ; même garde que la fiche, qui rend déjà les prix).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une garde requireAdmin (assistante technique refusée) ; une route ouverte au technicien ou à un autre type ; une
    // réponse qui dépendrait du compte (montants masqués pour l'assistante technique) ; une lecture qui écrirait (échéances
    // stockées, journal) ; un 404 servi avant la garde (existence d'un contrat dite à un compte refusé).
    test('échéancier lu par le super administrateur, l’administrateur, l’administrateur aussi commercial, le directeur et l’assistante technique : 200, même réponse pour tous, rien d’écrit ; refusé 403 aux sept autres types, contrat existant ou non', async () => {
      const client = await creerClient('droits');
      // Correctif du 05-12-2026 : une ligne « par an » n'existe plus que sur un contrat de maintenance.
      const contrat = await creerRecurrent(client.id, { type: 'MAINTENANCE' }, [corpsLigne({ prixUnitaireHt: '1000', periodePrix: 'AN', dateDebut: '15-03-2027' })]);
      await fermerLigne(contrat.id, contrat.lignes[0].id, '31-12-2027');
      const reponses = [];
      for (const [compte, auth] of ADMIS()) {
        const res = await sansEcriture(() => lireEcheancier(contrat.id, auth), 200, undefined, `${compte} : lecture`);
        reponses.push([compte, res.body]);
      }
      for (const [compte, corps] of reponses) assert.deepEqual(corps, reponses[0][1], `${compte} : même échéancier que le super administrateur`);
      assert.equal(reponses[0][1].periodes.length, 10);
      const inconnu = randomUUID();
      for (const [compte, auth] of REFUSES()) {
        await sansEcriture(() => lireEcheancier(contrat.id, auth), 403, REFUS.garde, `${compte} : contrat existant`);
        await sansEcriture(() => lireEcheancier(inconnu, auth), 403, REFUS.garde, `${compte} : contrat inexistant`);
      }
      for (const [compte, auth] of ADMIS()) await sansEcriture(() => lireEcheancier(inconnu, auth), 404, REFUS.introuvable, `${compte} : contrat inexistant`);
    });

    // Écarte : une lecture sans session ; un jeton d'un autre secret ; une clé d'intégration admise (même aux 13 scopes) ; une
    // route /api/v1 de l'échéancier.
    test('échéancier sans session, avec un jeton invalide ou une clé d’intégration aux 13 scopes : 401, rien d’écrit ; aucune route /api/v1', async () => {
      const client = await creerClient('sans session');
      const contrat = await creerRecurrent(client.id, {}, [corpsLigne({ dateDebut: '15-03-2027' })]);
      const { scopes } = await ok(appeler('get', '/admin/api-scopes'));
      assert.equal(scopes.length, 13);
      const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST Clé K-1a-4 ${suffixe()}`, scopes }), 201);
      const chemin = `/contrats-recurrents/${contrat.id}/echeancier`;
      await sansEcriture(() => appeler('get', chemin, undefined, null), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => appeler('get', chemin, undefined, entete(jwt.sign({ id: comptes.AD.id }, 'autre-secret'))), 401, REFUS.session, 'jeton d’un autre secret');
      await sansEcriture(() => appeler('get', chemin, undefined, entete(cle.apiKey)), 401, REFUS.session, 'clé d’intégration');
      await sansEcriture(() => appeler('get', `/v1${chemin}`, undefined, entete(cle.apiKey)), 404, undefined, 'clé d’intégration sous /api/v1 : route absente');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Réponse et montants sur des lignes réelles (questions 1, 2 et 5 ; décimaux de la base).
    // ------------------------------------------------------------------------------------------------------------------

    // Trois lignes du même contrat de maintenance (mensuel, à échoir, du 15-03-2027), relues en décimal depuis la base. Correctif
    // du 05-12-2026 (« L'année ne se compte plus au jour. » ; « Une période incomplète (début ou fin en cours de période) est au
    // prorata des jours de cette période, jamais des jours de l'année. ») ; le contrat passe en maintenance, seul type où une
    // ligne « par an » reste admise :
    //  - Entretien, 1 000 € par an à 20 %, close le 31-12-2027 : mars 45,70 € (1 000 / 12 × 17/31), avril à décembre 83,33 € ;
    //    2027 n'est pas entièrement couverte, donc aucune régularisation (Q8, option A) : écarte la règle d'avant (mars 46,58 €,
    //    17/365, et décembre 86,78 €, rattrapage) ; une régularisation appliquée à une année incomplète (décembre autre que
    //    83,33 €, drapeau levé) ; un prorata sur 30 jours (47,22 €) ;
    //  - Licences, 7 × 10 € par mois à 10 % : mars 38,39 € ; écarte B (7 × 5,48 € = 38,36 €) et le prorata sur 30 jours (39,67 €) ;
    //  - Option, 3 × 22,75 € par mois à 5,5 %, du 16-04-2027 au 30-04-2027 : 34,13 € (68,25 × 15/30 = 34,125 €, moitié vers le
    //    haut) ; écarte l'arrondi au pair et la troncature (34,12 €), la quantité ignorée (11,38 €), le mois entier sans prorata
    //    (68,25 €), une ligne gardée hors d'avril. Lot CR-S1 (RC-6 A, réponse de Nelson du 13-12-2026 : quantité entière seulement
    //    sur une ligne de maintenance à prix mensuel) : la ligne valait 1,5 × 45,50 €, désormais refusée sur ce contrat de
    //    maintenance ; la donnée change, le montant attendu (34,13 €) et le demi-centime qu'il éprouve restent.
    // Totaux : somme des lignes de la période (mars 84,09 € ; avril 187,46 € ; mai à décembre 153,33 €).
    // Écarte aussi : des clés de TVA ou de TTC (HT seulement, K-1b) ; des dates en ISO avec l'heure ; des montants en texte ; une
    // remise sur un contrat de maintenance (base et montant égaux, remise nulle, sur chaque ligne).
    test('échéancier d’un contrat à trois lignes (prix annuel, 7 licences, 3 options au demi-centime) : montants HT exacts de chaque ligne et total de chaque période, clés exactes, dates seules, aucun montant de TVA ni TTC', async () => {
      await sousHorloge(INSTANT_1ER_JUIN_2027, async () => {
        const client = await creerClient('montants');
        const contrat = await creerRecurrent(client.id, { type: 'MAINTENANCE' }, [
          corpsLigne({ designation: 'Entretien', prixUnitaireHt: '1000', periodePrix: 'AN', tauxTva: '20', dateDebut: '15-03-2027' }),
          corpsLigne({ designation: 'Licences', quantite: '7', prixUnitaireHt: '10', periodePrix: 'MOIS', tauxTva: '10', dateDebut: '15-03-2027' }),
          corpsLigne({ designation: 'Option', quantite: '3', prixUnitaireHt: '22,75', periodePrix: 'MOIS', tauxTva: '5,5', dateDebut: '16-04-2027' }),
        ]);
        await fermerLigne(contrat.id, contrat.lignes[0].id, '31-12-2027');
        await fermerLigne(contrat.id, contrat.lignes[1].id, '31-12-2027');
        await fermerLigne(contrat.id, contrat.lignes[2].id, '30-04-2027');
        const e = await echeancier(contrat.id);
        assert.deepEqual(trie(Object.keys(e)), CLES_ECHEANCIER);
        assert.deepEqual([e.aujourdhui, e.finEngagement, e.finFacturation, e.calculeJusquAu, e.sansFinConnue], ['2027-06-01', null, null, '2027-12-31', false]);
        for (const p of e.periodes) {
          assert.deepEqual(trie(Object.keys(p)), CLES_PERIODE);
          for (const l of p.lignes) {
            assert.deepEqual(trie(Object.keys(l)), CLES_LIGNE_ECHEANCE);
            assert.deepEqual([l.montantBaseHt, l.remiseHt], [l.montantHt, 0], `${l.designation} ${l.debut} : maintenance, sans remise`);
          }
        }
        const mois = (m, fin) => [`2027-${m}-01`, `2027-${m}-${fin}`];
        const ab = (d, f, montant, r = false) => ['Entretien', d, f, montant, 20, r];
        const li = (d, f, montant) => ['Licences', d, f, montant, 10, false];
        assert.deepEqual(resume(e), [
          ['2027-03-15', '2027-03-31', '2027-03-15', 84.09, [ab('2027-03-15', '2027-03-31', 45.7), li('2027-03-15', '2027-03-31', 38.39)]],
          ['2027-04-01', '2027-04-30', '2027-04-01', 187.46, [ab('2027-04-01', '2027-04-30', 83.33), li('2027-04-01', '2027-04-30', 70), ['Option', '2027-04-16', '2027-04-30', 34.13, 5.5, false]]],
          ...[['05', '31'], ['06', '30'], ['07', '31'], ['08', '31'], ['09', '30'], ['10', '31'], ['11', '30'], ['12', '31']].map(([m, fin]) => [...mois(m, fin), `2027-${m}-01`, 153.33, [ab(...mois(m, fin), 83.33), li(...mois(m, fin), 70)]]),
        ]);
        // Identifiants et ordre des lignes : ceux de la fiche.
        assert.deepEqual(e.periodes[1].lignes.map((l) => [l.ligneId, l.ordre]), contrat.lignes.map((l) => [l.id, l.ordre]));
      });
    });

    // Choix du cadrage : horizon compté depuis le jour civil de l'entreprise. Instant figé au 31-05-2027 22 h 30 UTC : 01-06-2027 à
    // Paris, encore 31-05-2027 à Cayenne (UTC−3). Écarte : le jour UTC (aujourd'hui 31-05-2027 et calcul jusqu'au 31-05-2028 sous
    // Paris) ; un fuseau écrit en dur (même horizon sous les deux fuseaux) ; un horizon compté depuis le jour pour un contrat qui
    // commence plus tard (aucune période pour celui du 15-09-2028).
    test('ligne sans date de fin : « aujourdhui » est le jour civil de l’entreprise (fuseau de la société, et non UTC), et l’échéancier va jusqu’à la fin de la période qui contient la fin du douzième mois civil suivant (ou suivant le début d’un contrat qui commence plus tard)', async () => {
      await sousHorloge(INSTANT_1ER_JUIN_2027, async () => {
        const client = await creerClient('horizon');
        const ouvert = await creerRecurrent(client.id, {}, [corpsLigne({ dateDebut: '15-03-2027' })]);
        const paris = await echeancier(ouvert.id);
        assert.deepEqual([paris.aujourdhui, paris.calculeJusquAu, paris.sansFinConnue, paris.periodes.length], ['2027-06-01', '2028-06-30', true, 16]);
        assert.deepEqual(paris.periodes.at(-1).lignes.map((l) => [l.debut, l.fin, l.montantHt]), [['2028-06-01', '2028-06-30', 30]]);
        const trimestriel = await creerRecurrent(client.id, { periodiciteFacturationMois: 3 }, [corpsLigne({ dateDebut: '15-03-2027' })]);
        assert.equal((await echeancier(trimestriel.id)).calculeJusquAu, '2028-06-30');
        const futur = await creerRecurrent(client.id, { dateDebut: '15-09-2028' }, [corpsLigne({ dateDebut: '15-09-2028' })]);
        const ef = await echeancier(futur.id);
        assert.deepEqual([ef.calculeJusquAu, ef.periodes.length, ef.periodes[0].debut, ef.periodes[0].totalHt], ['2029-09-30', 13, '2028-09-15', 16]);
        try {
          await ok(appeler('put', '/company', { fuseauHoraire: 'America/Cayenne' }));
          const cayenne = await echeancier(ouvert.id);
          assert.deepEqual([cayenne.aujourdhui, cayenne.calculeJusquAu, cayenne.periodes.length], ['2027-05-31', '2028-05-31', 15]);
        } finally {
          await ok(appeler('put', '/company', { fuseauHoraire: FUSEAU }));
        }
      });
    });

    // Réponse 3a. Écarte : une ligne ouverte facturée au-delà de l'engagement ; une fin le jour anniversaire (14,52 €) ou en fin de
    // mois (30,00 €) ; une échéance échue datée du 31-03-2028.
    test('3a par l’API : engagement de 12 mois sans reconduction depuis le 15-03-2027, ligne à 30 € par mois jamais close : dernière période du 01-03-2028 au 14-03-2028, 13,55 €, facture échue prévue le 14-03-2028, rien après', async () => {
      await sousHorloge(INSTANT_1ER_JUIN_2027, async () => {
        const client = await creerClient('3a');
        const contrat = await creerRecurrent(client.id, { terme: 'ECHU', dureeEngagementMois: 12, reconductionTacite: false }, [corpsLigne({ designation: 'Télésurveillance', dateDebut: '15-03-2027' })]);
        const e = await echeancier(contrat.id);
        assert.deepEqual([e.finEngagement, e.finFacturation, e.calculeJusquAu, e.sansFinConnue, e.periodes.length], ['2028-03-14', '2028-03-14', '2028-03-14', false, 13]);
        assert.deepEqual(resume(e).at(-1), ['2028-03-01', '2028-03-14', '2028-03-14', 13.55, [['Télésurveillance', '2028-03-01', '2028-03-14', 13.55, 20, false]]]);
        // Reconduction tacite (3b) : la même ligne continue jusqu'à l'horizon.
        // Lot K-3a-1 : la reconduction qui devient tacite exige la durée de chaque reconduction.
        await ok(appeler('patch', `/contrats-recurrents/${contrat.id}`, { reconductionTacite: true, dureeReconductionMois: 12, motif: 'TEST reconduction tacite' }));
        const reconduit = await echeancier(contrat.id);
        assert.deepEqual([reconduit.finEngagement, reconduit.finFacturation, reconduit.calculeJusquAu, reconduit.sansFinConnue], ['2028-03-14', null, '2028-06-30', true]);
      });
    });

    // Choix du cadrage (« un contrat ANNULE garde ses lignes ouvertes, que l'échéancier devra ignorer »). Écarte : un contrat annulé
    // facturé ; un 404 ou un 409 au lieu d'un échéancier vide ; une lecture qui écrirait.
    test('contrat annulé, lignes ouvertes : 200, aucune période, aucun horizon, fin d’engagement rappelée ; rien d’écrit', async () => {
      const client = await creerClient('annulé');
      const contrat = await creerRecurrent(client.id, { dureeEngagementMois: 24, reconductionTacite: true }, [corpsLigne({ dateDebut: '15-03-2027' }), corpsLigne({ dateDebut: '01-06-2027' })]);
      assert.ok((await echeancier(contrat.id)).periodes.length > 0, 'actif : des périodes');
      await ok(changerStatut(contrat.id, { statut: 'ANNULE', motif: 'TEST annulation du contrat' }));
      for (const [compte, auth] of ADMIS()) {
        const res = await sansEcriture(() => lireEcheancier(contrat.id, auth), 200, undefined, `${compte} : contrat annulé`);
        // Lot K-4b : un contrat annulé n'a pas d'augmentation annuelle (`augmentation` null).
        assert.deepEqual(sansCle(res.body, 'aujourdhui'), { finEngagement: '2029-03-14', finFacturation: null, finResiliation: null, calculeJusquAu: null, sansFinConnue: false, periodes: [], ecartConcordance: null, augmentation: null, periodesFactureesAuDelaResiliation: [], engagementRestant: null }, compte);
      }
    });

    // Plafond (#713 N1 ; audit des montants de #712). Écarte : un montant au-delà du plafond rendu (10 009 999 999,98 €) ; un 500 ;
    // un plafond exclusif (9 999 999 999,99 € refusé) ; une fiche rendue illisible par l'échéancier.
    test('plafond : un montant d’échéance au-delà de 9 999 999 999,99 € répond 422 « Montant d’échéance hors des limites acceptées. », sans rien écrire, la fiche restant lisible ; le plafond lui-même est admis', async () => {
      const client = await creerClient('plafond');
      const auPlafond = await creerRecurrent(client.id, { dateDebut: '01-01-2027' }, [corpsLigne({ prixUnitaireHt: '9999999999,99', dateDebut: '01-01-2027' })]);
      await fermerLigne(auPlafond.id, auPlafond.lignes[0].id, '31-01-2027');
      assert.deepEqual(resume(await echeancier(auPlafond.id)), [['2027-01-01', '2027-01-31', '2027-01-01', 9999999999.99, [[auPlafond.lignes[0].designation, '2027-01-01', '2027-01-31', 9999999999.99, 20, false]]]]);
      const auDela = await creerRecurrent(client.id, { dateDebut: '01-01-2027' }, [corpsLigne({ quantite: '1,001', prixUnitaireHt: '9999999999,99', dateDebut: '01-01-2027' })]);
      for (const [compte, auth] of ADMIS()) await sansEcriture(() => lireEcheancier(auDela.id, auth), 422, REFUS.plafond, `${compte} : au-delà du plafond`);
      assert.equal((await ok(appeler('get', `/contrats-recurrents/${auDela.id}`))).lignes.length, 1, 'la fiche reste lisible');
      // Deux lignes chacune au plafond : le total de la période le dépasse.
      const deux = await creerRecurrent(client.id, { dateDebut: '01-01-2027' }, [corpsLigne({ prixUnitaireHt: '9999999999,99', dateDebut: '01-01-2027' }), corpsLigne({ prixUnitaireHt: '0,01', dateDebut: '01-01-2027' })]);
      await sansEcriture(() => lireEcheancier(deux.id), 422, REFUS.plafond, 'total de la période au-delà du plafond');
    });

    // Choix du cadrage (« Calculé, non stocké »), et copie de la ligne. Écarte : un échéancier figé à sa première lecture (périodicité,
    // terme ou date de fin d'une ligne changés sans effet) ; un prix relu dans la fiche du catalogue après coup (la ligne garde le
    // sien : 30,00 € et non 80,00 € ni 95,00 €).
    test('échéancier recalculé à chaque lecture : périodicité, terme et clôture d’une ligne changés le changent ; un prix de la fiche du catalogue changé après coup ne le change pas', async () => {
      await sousHorloge(INSTANT_1ER_JUIN_2027, async () => {
        const client = await creerClient('recalcul');
        const fiche = await ok(appeler('post', '/catalogue/prestations', { reference: `TEST-K1A4-${suffixe()}`, nom: `TEST Fiche K-1a-4 ${suffixe()}`, prixVenteHt: '80', tauxTva: '20' }), 201);
        const contrat = await creerRecurrent(client.id, {}, [corpsLigne({ designation: 'Supervision', catalogueFamille: 'prestations', catalogueId: fiche.id, dateDebut: '15-03-2027' })]);
        await fermerLigne(contrat.id, contrat.lignes[0].id, '31-12-2027');
        const mensuel = await echeancier(contrat.id);
        assert.deepEqual(mensuel.periodes.map((p) => p.totalHt), [16.45, ...Array(9).fill(30)]);
        await ok(appeler('put', `/catalogue/prestations/${fiche.id}`, { reference: fiche.reference, nom: fiche.nom, prixVenteHt: '95', tauxTva: '10' }));
        assert.deepEqual(await echeancier(contrat.id), mensuel, 'fiche du catalogue changée : échéancier inchangé');
        await ok(appeler('patch', `/contrats-recurrents/${contrat.id}`, { periodiciteFacturationMois: 3, terme: 'ECHU', motif: 'TEST facturation trimestrielle échue' }));
        const trimestriel = await echeancier(contrat.id);
        assert.deepEqual(trimestriel.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue, p.totalHt]), [
          ['2027-03-15', '2027-03-31', '2027-03-31', 16.45], ['2027-04-01', '2027-06-30', '2027-06-30', 90], ['2027-07-01', '2027-09-30', '2027-09-30', 90], ['2027-10-01', '2027-12-31', '2027-12-31', 90],
        ]);
        // Une ligne ajoutée puis retirée (fin la veille de son début) ne change rien.
        const retiree = await ajouterLigne(contrat.id, corpsLigne({ prixUnitaireHt: '500', dateDebut: '01-09-2027' }));
        await fermerLigne(contrat.id, retiree.id, '31-08-2027');
        assert.deepEqual(await echeancier(contrat.id), trimestriel, 'ligne retirée : aucun montant');
      });
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Clôture (réponse 4 « C »).
    // ------------------------------------------------------------------------------------------------------------------

    // Horloge figée au 30-06-2027 22 h 30 UTC : 01-07-2027 à Paris. Écarte : la règle d'avant (toutes les lignes closes suffisent :
    // 200 avec une ligne close au 02-07-2027) ; le jour UTC (30-06-2027 : la ligne close au 01-07-2027 refusée) ; une comparaison
    // large (refus le jour même) ; une date au format ISO dans le message ; un refus qui écrirait (statut, journal).
    test('4 « C » : clôture refusée 409 « Une ligne se facture encore jusqu’au 02-07-2027 : le contrat se clôt à partir de cette date. » par chaque compte admis tant que le dernier jour facturé est futur, sans rien écrire ; admise le jour même (01-07-2027 à Paris, encore 30-06-2027 en UTC)', async () => {
      const demain = await contratAvecLignesCloses('clôture demain', ['02-07-2027']);
      const ceJour = await contratAvecLignesCloses('clôture ce jour', ['01-07-2027']);
      await sousHorloge(INSTANT_1ER_JUILLET_2027, async () => {
        for (const [compte, auth] of ADMIS()) await sansEcriture(() => cloturer(demain.id, auth), 409, encoreFacturee('02-07-2027'), `${compte} : ligne close au 02-07-2027`);
        const avant = await echeancier(ceJour.id);
        const res = await cloturer(ceJour.id, comptes.AT.auth);
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.equal(res.body.statut, 'TERMINE');
        const entree = await prisma.journalSaisieChantier.findFirstOrThrow({ where: { contratRecurrentId: ceJour.id, action: 'CLOTURE' } });
        assert.deepEqual([entree.auteurId, entree.motif, entree.avant.statut, entree.apres.statut], [comptes.AT.id, 'TEST clôture du contrat', 'ACTIF', 'TERMINE']);
        // Contrat terminé : son échéancier est celui d'avant la clôture (rien n'est retiré ni ajouté).
        assert.deepEqual(await echeancier(ceJour.id), avant);
      });
      assert.equal(await statutEnBase(demain.id), 'ACTIF');
    });

    // Écarte : la première date de fin retenue au lieu de la plus tardive (« 15-06-2027 », clôture admise) ; une clôture qui ne se
    // ferait jamais (refus encore le 31-12-2027).
    test('4 « C » : la date du refus est celle de la ligne qui finit le plus tard (31-12-2027) ; le 31-12-2027 à Paris (encore 30-12-2027 en UTC), la clôture est admise', async () => {
      const contrat = await contratAvecLignesCloses('ligne la plus tardive', ['15-06-2027', '31-12-2027', '30-09-2027']);
      await sousHorloge(INSTANT_1ER_JUILLET_2027, async () => {
        await sansEcriture(() => cloturer(contrat.id), 409, encoreFacturee('31-12-2027'), 'au 01-07-2027');
      });
      await sousHorloge(INSTANT_31_DECEMBRE_2027, async () => {
        await ok(cloturer(contrat.id));
      });
      assert.equal(await statutEnBase(contrat.id), 'TERMINE');
    });

    // Réponses 3a et 4 « C » combinées (cadrage, « Si la question 4 reçoit C ») : le dernier jour facturé est borné par la fin de
    // l'engagement sans reconduction. Écarte : la date de fin de la ligne retenue malgré l'engagement (refus « 31-12-2027 » d'un
    // contrat qui n'est plus facturé depuis le 14-03-2027) ; une borne appliquée avec reconduction tacite (témoin refusé).
    test('4 « C » et 3a : engagement sans reconduction terminé le 14-03-2027, ligne close au 31-12-2027 : clôture admise au 01-07-2027 ; avec reconduction tacite, refusée jusqu’au 31-12-2027 ; ligne restée ouverte : « Clôturez d’abord les lignes du contrat. », puis admise une fois close, même au 31-12-2099', async () => {
      const lignes = [corpsLigne({ dateDebut: '15-03-2026' })];
      const sans = await contratAvecLignesCloses('3a sans reconduction', ['31-12-2027'], { dateDebut: '15-03-2026', dureeEngagementMois: 12, reconductionTacite: false }, lignes);
      const avec = await contratAvecLignesCloses('3a avec reconduction', ['31-12-2027'], { dateDebut: '15-03-2026', dureeEngagementMois: 12, reconductionTacite: true }, lignes);
      // Ligne restée ouverte sur un engagement sans reconduction terminé : plus rien n'est facturé (3a), mais la clôture attend
      // toujours que chaque ligne ait une date de fin (règle de K-1a-2, confirmée le 29-11-2026, « Contrat clos : oui » ; cadrage,
      // « Si la question 4 reçoit C ») ; close à n'importe quelle date, même future, elle ne retarde plus la clôture.
      const ouverte = await creerRecurrent((await creerClient('3a ligne ouverte')).id, { dateDebut: '15-03-2026', dureeEngagementMois: 12, reconductionTacite: false }, [corpsLigne({ dateDebut: '15-03-2026' })]);
      await sousHorloge(INSTANT_1ER_JUILLET_2027, async () => {
        assert.equal((await echeancier(sans.id)).calculeJusquAu, '2027-03-14');
        await ok(cloturer(sans.id));
        await sansEcriture(() => cloturer(avec.id), 409, encoreFacturee('31-12-2027'), 'avec reconduction tacite');
        assert.deepEqual([(await echeancier(ouverte.id)).calculeJusquAu, (await echeancier(ouverte.id)).sansFinConnue], ['2027-03-14', false]);
        await sansEcriture(() => cloturer(ouverte.id), 409, REFUS.lignesOuvertes, 'ligne ouverte, engagement sans reconduction terminé');
        await fermerLigne(ouverte.id, ouverte.lignes[0].id, '31-12-2099');
        await ok(cloturer(ouverte.id));
      });
      assert.deepEqual([await statutEnBase(sans.id), await statutEnBase(avec.id), await statutEnBase(ouverte.id)], ['TERMINE', 'ACTIF', 'TERMINE']);
    });

    // Écarte : une ligne retirée (fin la veille du début, 31-08-2027) ou une ligne commencée après la fin de l'engagement sans
    // reconduction (jamais facturée, close au 31-12-2027) prises pour la dernière ligne facturée ; un contrat sans ligne refusé.
    test('4 « C » : une ligne retirée, une ligne commencée après la fin d’un engagement sans reconduction et un contrat sans ligne ne retardent pas la clôture', async () => {
      const client = await creerClient('lignes sans jour facturé');
      const retiree = await creerRecurrent(client.id, {}, [corpsLigne({ dateDebut: '15-03-2027' }), corpsLigne({ dateDebut: '01-09-2027' })]);
      await fermerLigne(retiree.id, retiree.lignes[0].id, '30-06-2027');
      await fermerLigne(retiree.id, retiree.lignes[1].id, '31-08-2027');
      const apresEngagement = await creerRecurrent(client.id, { dateDebut: '15-03-2026', dureeEngagementMois: 12, reconductionTacite: false }, [corpsLigne({ dateDebut: '15-03-2026' }), corpsLigne({ dateDebut: '01-04-2027' })]);
      await fermerLigne(apresEngagement.id, apresEngagement.lignes[0].id, '31-05-2026');
      await fermerLigne(apresEngagement.id, apresEngagement.lignes[1].id, '31-12-2027');
      const sansLigne = await creerRecurrent(client.id);
      await sousHorloge(INSTANT_1ER_JUILLET_2027, async () => {
        assert.equal((await echeancier(apresEngagement.id)).calculeJusquAu, '2026-05-31', 'la ligne commencée après l’engagement n’est jamais facturée');
        for (const contrat of [retiree, apresEngagement, sansLigne]) await ok(cloturer(contrat.id));
      });
      for (const contrat of [retiree, apresEngagement, sansLigne]) assert.equal(await statutEnBase(contrat.id), 'TERMINE');
    });

    // Refus existants et leur ordre. Écarte : le refus de date servi avant celui des lignes ouvertes (une ligne ouverte qui commence
    // plus tard) ; le refus du contrat de maintenance servi avant celui de la date ; une annulation soumise à la règle de clôture ;
    // un message ou un statut changé pour le statut invalide, le motif, le contrat inconnu et le contrat déjà terminé.
    test('refus existants inchangés : statut invalide (400), motif (400), contrat inconnu (404), lignes ouvertes (409, avant la date), contrat de maintenance rattaché (409, après la date), contrat déjà terminé (409) ; l’annulation reste admise avec une ligne future ou ouverte', async () => {
      const client = await creerClient('refus');
      await sousHorloge(INSTANT_1ER_JUILLET_2027, async () => {
        const ouvert = await creerRecurrent(client.id, {}, [corpsLigne({ dateDebut: '15-03-2027' }), corpsLigne({ dateDebut: '01-09-2027' })]);
        await fermerLigne(ouvert.id, ouvert.lignes[0].id, '31-12-2027');
        await sansEcriture(() => changerStatut(ouvert.id, { statut: 'SUSPENDU', motif: 'TEST statut invalide' }), 400, REFUS.statutInvalide, 'statut invalide');
        await sansEcriture(() => changerStatut(ouvert.id, { statut: 'TERMINE' }), 400, REFUS.motif, 'motif absent');
        await sansEcriture(() => cloturer(randomUUID()), 404, REFUS.introuvable, 'contrat inconnu');
        await sansEcriture(() => cloturer(ouvert.id), 409, REFUS.lignesOuvertes, 'ligne ouverte qui commence plus tard, l’autre close au 31-12-2027');
        // Contrat de maintenance actif rattaché : la date d'abord, puis, la date atteinte, le contrat de maintenance.
        const rattache = await creerRecurrent(client.id, {}, [corpsLigne({ dateDebut: '15-03-2027' })]);
        await fermerLigne(rattache.id, rattache.lignes[0].id, '02-07-2027');
        const maintenance = await ok(appeler('post', '/contrats-maintenance', { clientId: client.id, titre: `TEST Maintenance K-1a-4 ${suffixe()}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-03-2099' }), 201);
        await ok(appeler('post', `/contrats-recurrents/${rattache.id}/rattachement`, { contratMaintenanceId: maintenance.id, motif: 'TEST rattachement' }));
        await sansEcriture(() => cloturer(rattache.id), 409, encoreFacturee('02-07-2027'), 'date avant le contrat de maintenance');
        // Annulation : admise avec une ligne ouverte et une ligne close plus tard.
        await ok(changerStatut(ouvert.id, { statut: 'ANNULE', motif: 'TEST annulation du contrat' }));
        await sansEcriture(() => cloturer(ouvert.id), 409, REFUS.statutTerminal, 'contrat annulé');
        // Contrat déjà terminé.
        const termine = await contratAvecLignesCloses('déjà terminé', ['30-06-2027']);
        await ok(cloturer(termine.id));
        await sansEcriture(() => cloturer(termine.id), 409, REFUS.statutTerminal, 'contrat déjà terminé');
        mock.timers.setTime(Date.UTC(2027, 6, 2, 12));
        await sansEcriture(() => cloturer(rattache.id), 409, REFUS.maintenanceVivante, 'date atteinte : contrat de maintenance rattaché');
        await ok(appeler('post', `/contrats-recurrents/${rattache.id}/detachement`, { motif: 'TEST détachement' }));
        await ok(cloturer(rattache.id));
      });
    });

    // Droits de la clôture inchangés : la règle de date ne s'applique qu'après la garde. Écarte : un refus de date (409) servi à un
    // compte refusé, qui dirait la date de fin d'une ligne.
    test('clôture d’un contrat dont une ligne se facture encore : 403 au message de la garde pour les sept autres types, sans rien écrire', async () => {
      const contrat = await contratAvecLignesCloses('droits de la clôture', ['31-12-2099']);
      for (const [compte, auth] of REFUSES()) await sansEcriture(() => cloturer(contrat.id, auth), 403, REFUS.garde, compte);
      await sansEcriture(() => cloturer(contrat.id), 409, encoreFacturee('31-12-2099'), 'super administrateur, horloge réelle');
    });

    // Audit des droits et de la sécurité de #718 (T1, T2 des tests proposés) : l'ordre « lignes ouvertes, puis date » et
    // l'annulation hors de la règle de date n'étaient éprouvés que sur un contrat sans engagement à ligne ouverte, dont le dernier
    // jour facturé est inconnu (la règle de date n'y refuse rien) : inverser l'ordre des deux refus, ou appliquer la règle de date à
    // l'annulation, n'y changeait rien. Ici, la ligne ouverte d'un engagement sans reconduction a un dernier jour facturé (la fin de
    // l'engagement, 14-03-2028, future au 01-07-2027), et l'annulation porte sur un contrat dont la seule ligne est close au
    // 31-12-2099. Écarte : le refus de date servi avant celui des lignes ouvertes ; une annulation refusée tant qu'une ligne se
    // facture encore.
    test('ordre des refus avec un dernier jour facturé connu : ligne ouverte d’un engagement sans reconduction encore en cours, « Clôturez d’abord les lignes du contrat. » ; annulation admise avec une ligne close au 31-12-2099', async () => {
      const client = await creerClient('ordre et annulation');
      const engage = await creerRecurrent(client.id, { dureeEngagementMois: 12, reconductionTacite: false }, [corpsLigne({ dateDebut: '15-03-2027' })]);
      const future = await contratAvecLignesCloses('annulation ligne future', ['31-12-2099']);
      await sousHorloge(INSTANT_1ER_JUILLET_2027, async () => {
        assert.equal((await echeancier(engage.id)).calculeJusquAu, '2028-03-14');
        await sansEcriture(() => cloturer(engage.id), 409, REFUS.lignesOuvertes, 'ligne ouverte, engagement sans reconduction en cours');
        await sansEcriture(() => cloturer(future.id), 409, encoreFacturee('31-12-2099'), 'clôture d’un contrat facturé jusqu’au 31-12-2099');
        await ok(changerStatut(future.id, { statut: 'ANNULE', motif: 'TEST annulation du contrat' }));
      });
      assert.deepEqual([await statutEnBase(engage.id), await statutEnBase(future.id)], ['ACTIF', 'ANNULE']);
    });

    // --- Calendrier borné (audit des droits de #718, R1 ; audit des montants de #718, R1 : borne de 1 200 périodes) ---
    // Le calcul de chaque contrat, relu en base, est d'abord joué dans un processus à part borné à 20 s : une régression qui ferait
    // boucler le calcul (le lendemain du 31-12-9999 s'écrit « +010000-01-01 » et se classe avant toute date) fait échouer le test au
    // lieu de figer son processus, puis la route est appelée.
    const MODULE_ECHEANCIER = resolve(dirname(fileURLToPath(import.meta.url)), '../dist/src/domaines/contratsRecurrents/echeancier.js');
    const calculBorne = async (id) => {
      const relu = await prisma.contratRecurrent.findUniqueOrThrow({ where: { id }, include: { lignes: { orderBy: { ordre: 'asc' } } } });
      const script = `const { calculerEcheancier } = require(${JSON.stringify(MODULE_ECHEANCIER)}); const [c, a] = JSON.parse(process.argv[1]);
        let r; try { const e = calculerEcheancier(c, c.lignes, a); r = { periodes: e.periodes.length, calculeJusquAu: e.calculeJusquAu }; } catch (x) { r = { erreur: x.message }; }
        process.stdout.write(JSON.stringify(r));`;
      const enfant = spawnSync(process.execPath, ['-e', script, JSON.stringify([relu, new Date().toISOString().slice(0, 10)])], { encoding: 'utf8', timeout: 20_000 });
      assert.equal(enfant.signal, null, `calcul arrêté au bout de 20 s (boucle sans fin) : ${enfant.signal}`);
      assert.equal(enfant.status, 0, enfant.stderr);
      return JSON.parse(enfant.stdout);
    };

    // Ligne close au 31-12-9999 (fin indéterminée, admise par la clôture d'une ligne et qui ne se corrige plus) sur un contrat annuel
    // de 2027 : 7 973 périodes, au-delà de la borne de sûreté. Écarte : une route qui ne répond pas (boucle) ; un échéancier
    // démesuré rendu (200) ; un 500 ; un refus qui écrirait ; une fiche rendue illisible ; une clôture admise (le dernier jour facturé,
    // 31-12-9999, n'est pas atteint).
    test('ligne close au 31-12-9999 sur un contrat de 2027 : échéancier refusé 422 « Échéancier trop long : plus de 1 200 périodes à calculer. », sans rien écrire, la fiche restant lisible ; clôture refusée jusqu’au 31-12-9999', async () => {
      const client = await creerClient('31-12-9999');
      const contrat = await creerRecurrent(client.id, { dateDebut: '01-01-2027', periodiciteFacturationMois: 12 }, [corpsLigne({ dateDebut: '01-01-2027' })]);
      await fermerLigne(contrat.id, contrat.lignes[0].id, '31-12-9999');
      assert.deepEqual(await calculBorne(contrat.id), { erreur: REFUS.tropLong });
      for (const [compte, auth] of ADMIS()) await sansEcriture(() => lireEcheancier(contrat.id, auth), 422, REFUS.tropLong, `${compte} : échéancier d’une ligne close au 31-12-9999`);
      assert.equal((await ok(appeler('get', `/contrats-recurrents/${contrat.id}`))).lignes[0].dateFin, '9999-12-31T00:00:00.000Z', 'la fiche reste lisible');
      await sansEcriture(() => cloturer(contrat.id), 409, encoreFacturee('31-12-9999'), 'clôture d’un contrat facturé jusqu’au 31-12-9999');
    });

    // Contrats de l'an 9999, et fin d'engagement au-delà de l'an 9999. Écarte : un horizon « sans fin connue » au-delà de l'an 9999
    // (douzième mois suivant juin 9999 en l'an 10000 : « +010000-… », boucle ou échéancier vide) ; une dernière période qui
    // repartirait après le 31-12-9999 ; une fin d'engagement écrite « +010002-12 » (ligne jamais facturée, échéancier vide) ou
    // bornée un jour trop tôt ; décembre 9999 au prorata d'un mois de 30 jours ; une clôture admise avant le dernier jour facturé ;
    // l'ordre « lignes ouvertes, puis date » inversé.
    test('contrat de l’an 9999 : ligne ouverte calculée jusqu’au 31-12-9999 (7 périodes), ligne close au 31-12-9999 (200) ; engagement de 60 mois sans reconduction depuis le 01-01-9998 : fin d’engagement et de facturation au 31-12-9999 (24 périodes) ; clôtures refusées', async () => {
      const client = await creerClient('an 9999');
      const ouvert = await creerRecurrent(client.id, { dateDebut: '01-06-9999' }, [corpsLigne({ designation: 'TEST Ligne ouverte 9999', dateDebut: '01-06-9999' })]);
      const clos = await creerRecurrent(client.id, { dateDebut: '01-06-9999', terme: 'ECHU' }, [corpsLigne({ designation: 'TEST Ligne close 9999', dateDebut: '01-06-9999' })]);
      await fermerLigne(clos.id, clos.lignes[0].id, '31-12-9999');
      const engage = await creerRecurrent(client.id, { dateDebut: '01-01-9998', dureeEngagementMois: 60, reconductionTacite: false }, [corpsLigne({ designation: 'TEST Ligne engagée 9998', dateDebut: '01-01-9998' })]);
      assert.deepEqual(await calculBorne(ouvert.id), { periodes: 7, calculeJusquAu: '9999-12-31' });
      assert.deepEqual(await calculBorne(clos.id), { periodes: 7, calculeJusquAu: '9999-12-31' });
      assert.deepEqual(await calculBorne(engage.id), { periodes: 24, calculeJusquAu: '9999-12-31' });
      const eo = (await sansEcriture(() => lireEcheancier(ouvert.id), 200, undefined, 'contrat de 9999, ligne ouverte')).body;
      assert.deepEqual([eo.finEngagement, eo.finFacturation, eo.calculeJusquAu, eo.sansFinConnue, eo.periodes.length], [null, null, '9999-12-31', true, 7]);
      assert.deepEqual(resume(eo).at(-1), ['9999-12-01', '9999-12-31', '9999-12-01', 30, [['TEST Ligne ouverte 9999', '9999-12-01', '9999-12-31', 30, 20, false]]]);
      const ec = (await sansEcriture(() => lireEcheancier(clos.id), 200, undefined, 'contrat de 9999, ligne close au 31-12-9999')).body;
      assert.deepEqual([ec.calculeJusquAu, ec.sansFinConnue, ec.periodes.length], ['9999-12-31', false, 7]);
      assert.deepEqual(resume(ec).at(-1), ['9999-12-01', '9999-12-31', '9999-12-31', 30, [['TEST Ligne close 9999', '9999-12-01', '9999-12-31', 30, 20, false]]]);
      const ee = (await sansEcriture(() => lireEcheancier(engage.id), 200, undefined, 'engagement jusqu’en l’an 10003')).body;
      assert.deepEqual([ee.finEngagement, ee.finFacturation, ee.calculeJusquAu, ee.sansFinConnue, ee.periodes.length], ['9999-12-31', '9999-12-31', '9999-12-31', false, 24]);
      assert.deepEqual(resume(ee).at(-1), ['9999-12-01', '9999-12-31', '9999-12-01', 30, [['TEST Ligne engagée 9998', '9999-12-01', '9999-12-31', 30, 20, false]]]);
      // Clôtures : lignes ouvertes d'abord, puis le dernier jour facturé (31-12-9999), jamais atteint.
      await sansEcriture(() => cloturer(ouvert.id), 409, REFUS.lignesOuvertes, 'contrat de 9999, ligne ouverte');
      await sansEcriture(() => cloturer(engage.id), 409, REFUS.lignesOuvertes, 'engagement jusqu’au 31-12-9999, ligne ouverte');
      await sansEcriture(() => cloturer(clos.id), 409, encoreFacturee('31-12-9999'), 'contrat de 9999, ligne close au 31-12-9999');
      await fermerLigne(engage.id, engage.lignes[0].id, '31-12-9999');
      assert.deepEqual(await calculBorne(engage.id), { periodes: 24, calculeJusquAu: '9999-12-31' });
      await sansEcriture(() => cloturer(engage.id), 409, encoreFacturee('31-12-9999'), 'engagement jusqu’au 31-12-9999, ligne close');
    });
  });
}
