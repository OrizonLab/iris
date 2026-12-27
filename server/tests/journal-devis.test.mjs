// Lot « Journal du cycle de vie d'un devis » : chaque changement effectif du statut d'un devis s'inscrit au journal des
// chantiers, interventions et contrats (JournalSaisieChantier), sous un sixième parent, `devisId`.
//
// Décision appliquée. Question de la passation relevée par le lot 6a-3 bis (#315) : « Faut-il journaliser ces changements
// (auteur, date, statut avant et après), ou garder le comportement actuel ? ». Réponse de Nelson du 13-12-2026 : « ok pour
// toutes tes recommandations » ; recommandation retenue (« Précisions du 13-12-2026 ») : « on journalise le cycle de vie
// d'un devis ». Lecture retenue, à corriger par Nelson si besoin : « on journalise les changements de statut (auteur, date,
// statut avant et après), y compris « Marquer envoyé », « Repasser en brouillon » et le passage à « envoyé » par la
// messagerie ».
//
// Cadrage du lot (critères observables 1 à 7) et contrôle de cohérence avant le code (B1 à B3, N1 à N16) :
//  - modèle : parent `devisId` sans clé étrangère, cible DEVIS, action CHANGEMENT_STATUT seule, `avant` et `apres` =
//    { statut }, `motif` = celui de l'annulation, sinon null ; toujours un seul parent ; JournalSaisieChantier_devis_check :
//    devisId ⇔ cible DEVIS, cibleId = devisId, action CHANGEMENT_STATUT, statuts avant et après renseignés et différents,
//    motif non vide s'il est donné (N7, commentaire de la migration) ; ajout seul, horodatage par la base, compte auteur
//    obligatoire (décision de Nelson du 22-10-2026) ;
//  - écriture dans la transaction du changement, sous le verrou du devis, une entrée par changement effectif et aucune
//    quand le statut ne change pas : route de statut (« Marquer envoyé », « Repasser en brouillon », « Refuser »,
//    « Attendre l'acompte », retour à « accepté ») ; signature (statut avant → ACCEPTE) ; envoi d'un brouillon par la
//    messagerie (BROUILLON → ENVOYE seulement ; Microsoft 365 : envoi-microsoft-365.test.mjs, N6) ; constat de l'acompte
//    (EN_ATTENTE_ACOMPTE → ACCEPTE seulement) ; annulation (statut avant → ANNULE, motif) ; sans la trace, pas de
//    changement (#181, N11) ;
//  - clé d'intégration : PUT /api/v1/devis/:id/statut refusé en 403 avant toute validation (choix par défaut, le plus
//    restrictif, à confirmer) ; les autres routes mixtes du devis (création, modification, révision, conversion) restent
//    ouvertes aux clés et n'écrivent rien au journal ;
//  - lecture : GET /api/devis/:id/journal-saisies (B3 : même nom que les lectures des autres parents), en session, droit
//    devis:read ; 404 « Devis introuvable. » ; la plus récente d'abord ; champs choisis, sans `auteurId` ni parents (N3) ;
//    aucune route /api/v1 ;
//  - hors périmètre : création, modification, révision, duplication et conversion ne sont pas journalisées ; aucune
//    reprise des devis existants (règle 4).
//
// Preuve de chaque refus et de chaque appel sans entrée : empreinte de toute la base (chaque table du schéma public,
// contenu compris), relue après l'appel ; la seule colonne ignorée est la dernière utilisation d'une clé
// (ApiAccessKey.dernierUsageLe), que la porte /api/v1 écrit à chaque appel admis par le scope (même règle que la matrice
// des clés, D1a-5d-3). Chaque écriture admise est prouvée par la liste exacte des tables changées et par le contenu exact
// de l'entrée.
//
// Fichier propre au lot, avec sa base jetable copiée du modèle migré (aides/base-modele.mjs), servie à l'application montée
// en mémoire, puis supprimée : les déclencheurs posés par les tests de la transaction ne touchent pas les autres fichiers.
// Sans TEST_DATABASE_URL, le fichier s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';
import { empreinteBase, tablesChangees, tablesDeLaBase } from './matrice-droits/outils.mjs';
import { desactiverCommercialObligatoireDevis } from './aides/commercial-devis.mjs';

const TITRE = 'Journal du cycle de vie d’un devis : chaque changement de statut tracé au journal des saisies (réponse de Nelson du 13-12-2026)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts (apostrophe typographique). Celui de la clé est recopié de domaines/devis/journal.ts
// (REFUS_CLE_STATUT_DEVIS) ; les autres sont les refus existants, que le lot ne change pas.
const REFUS = {
  cle: 'Une clé d’intégration ne change pas le statut d’un devis : le journal des devis exige un compte auteur. Réservé aux porteurs du droit d’écrire les devis, en session.',
  introuvable: 'Devis introuvable.',
  ecriture: 'Permission requise : devis:write',
  lecture: 'Permission requise : devis:read',
  administrateurs: 'Accès réservé aux administrateurs',
  scopeEcriture: 'Scope requis : devis:write',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  transition: (de, vers) => `Transition ${de} → ${vers} interdite.`,
  sansAcompte: 'Ce devis n’exige pas d’acompte.',
  acompteDejaConstate: 'L’acompte de ce devis a déjà été constaté.',
  acompteNonConstate: 'L’acompte de ce devis n’a pas encore été constaté.',
  statutAnnule: 'Ce devis est annulé : son statut ne peut plus changer.',
  converti: 'Ce devis est déjà converti : son statut ne change plus.',
  clientStatut: 'Le client de ce devis est désactivé : son statut ne peut pas changer. Réactivez d’abord sa fiche.',
  clientSignature: 'Le client de ce devis est désactivé : il ne peut pas être signé. Réactivez d’abord sa fiche.',
  clientEnvoi: 'Le client de ce devis est désactivé : il ne peut pas être envoyé. Réactivez d’abord sa fiche.',
  dejaSigne: 'Ce devis est déjà signé.',
  signatureEtat: 'Ce devis ne peut plus être signé dans son état actuel.',
  signataire: 'Le signataire et sa confirmation explicite sont obligatoires.',
  envoiAnnuleRefuse: 'Un devis annulé ou refusé ne s’envoie pas.',
  destinataire: 'Adresse du destinataire invalide : indiquez une seule adresse électronique, de la forme nom@domaine.fr.',
  acompteAnnule: 'Ce devis est annulé.',
  acompteDate: 'La date de réception doit être valide au format JJ-MM-AAAA.',
  acompteReference: 'La référence du règlement est requise.',
  motif: 'Un motif d’annulation est obligatoire.',
  dejaAnnule: 'Ce devis est déjà annulé.',
  operation: 'Opération devis impossible.',
  auteurTrace: 'Ce compte est l’auteur de données tracées : le supprimer effacerait une preuve de traçabilité. Désactivez-le plutôt pour lui retirer l’accès.',
  // Durées de conservation, lot B (cadrage v2, point 9) : le refus distingue la modification de la suppression, admise une fois
  // la durée de conservation échue (entrée DEVIS : dix ans, règle (d), comptés depuis la clôture de l'exercice).
  modificationJournal: 'Le journal des chantiers, interventions et contrats est en ajout seul : une écriture ne se modifie pas.',
  suppressionJournal: 'Le journal des chantiers, interventions et contrats est en ajout seul : une écriture ne se supprime qu\'une fois sa durée de conservation échue.',
};
const COMPTE_SYSTEME_ID = '00000000-0000-4000-8000-000000000001';
// Identité de la société : la signature d'un devis et l'objet de son envoi l'exigent (lots 6a-2 et 6a-3).
const SOCIETE = {
  raisonSociale: 'TEST Société journal des devis', nomCommercial: '', siret: '73282932000074', tvaIntra: '',
  adresse: '1 rue du Journal', codePostal: '14000', ville: 'Caen', codePays: 'FR', telephone: '02 31 00 00 03',
  email: 'societe-journal-devis@iris.test', siteWeb: '', piedFacture: 'TEST Pied journal des devis', couleurPrimaire: '#0f766e', fuseauHoraire: 'Europe/Paris',
};
const DESTINATAIRE = 'client.journal-devis@iris.test';
// Types de compte (matrice entrees.txt) : ceux qui portent devis:write (et devis:read), un conducteur de travaux à qui le
// droit individuel devis:write est donné (il écrit sans lire), un conducteur à qui seul devis:read est donné (il lit sans
// écrire), et ceux qui n'ont ni l'un ni l'autre ; un technicien à qui devis:read serait donné ne l'a pas
// (DROITS_INTERDITS_TECHNICIEN).
const TYPES = [
  ['AD', 'ADMIN'], ['AD-COM', 'ADMIN', { estCommercial: true }], ['DIR', 'DIRECTEUR'], ['AT', 'ASSISTANTE_TECHNIQUE'],
  ['COM', 'COMMERCIAL'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE'],
  ['CT', 'CONDUCTEUR_TRAVAUX'], ['RESP', 'RESPONSABLE'], ['TECH', 'TECHNICIEN'],
  ['CT-DW', 'CONDUCTEUR_TRAVAUX', { permissions: ['devis:write'] }], ['CT-DR', 'CONDUCTEUR_TRAVAUX', { permissions: ['devis:read'] }],
  ['TECH-DR', 'TECHNICIEN', { permissions: ['devis:read'] }],
];
const ECRIVENT = ['SA', 'AD', 'AD-COM', 'DIR', 'AT', 'COM', 'DC', 'AC', 'CPT', 'CT-DW'];
const N_ECRIVENT_PAS = ['CT', 'RESP', 'TECH', 'CT-DR', 'TECH-DR'];
const LISENT = ['SA', 'AD', 'AD-COM', 'DIR', 'AT', 'COM', 'DC', 'AC', 'CPT', 'CT-DR'];
const NE_LISENT_PAS = ['CT', 'RESP', 'TECH', 'CT-DW', 'TECH-DR'];
const ADMINISTRATEURS = ['SA', 'AD', 'AD-COM', 'DIR'];
const NON_ADMINISTRATEURS = ['AT', 'COM', 'DC', 'AC', 'CPT', 'CT-DW', 'CT', 'RESP', 'TECH'];

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_journal_devis_${randomBytes(6).toString('hex')}`;
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenance.toString() });
    let baseCreee = false;

    let request; let app; let prisma; let appPrisma; let jwt;
    let tables = [];
    let rang = 0;
    const suffixe = () => `${Date.now()}-${(rang += 1)}`;
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    const comptes = {};
    const cles = {};
    let client = null;

    const creerCompte = async (role, cle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `journal-devis.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST ${cle} ${s}`, role, ...extra } });
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    // [nom, en-tête, compte] pour une liste de types.
    const qui = (liste) => liste.map((cle) => [cle, comptes[cle].auth, comptes[cle]]);
    const SA = () => comptes.SA.auth;

    // --- Appels ---
    const appeler = (methode, chemin, corps, auth) => {
      const requete = request(app)[methode](chemin);
      if (auth) requete.set(auth);
      return methode === 'get' ? requete : requete.send(corps ?? {});
    };
    const changerStatut = (id, statut, auth, porte = '/api') => appeler('put', `${porte}/devis/${id}/statut`, statut === undefined ? {} : { statut }, auth);
    const signer = (id, auth, corps = { signataire: 'TEST Signataire du journal des devis', confirme: true }) => appeler('post', `/api/devis/${id}/signature`, corps, auth);
    const envoyer = (id, auth, destinataire = DESTINATAIRE) => appeler('post', `/api/devis/${id}/envois`, { destinataire, canal: 'MESSAGERIE' }, auth);
    const corpsAcompte = (extra = {}) => ({ recuLe: '01-12-2026', montant: '96,00', reference: `TEST-ACOMPTE-JOURNAL-${suffixe()}`, ...extra });
    const constater = (id, auth, corps = corpsAcompte()) => appeler('post', `/api/devis/${id}/acompte`, corps, auth);
    const annuler = (id, auth, motif) => appeler('post', `/api/devis/${id}/annulation`, motif === undefined ? {} : { motif }, auth);
    // Conversion en intervention (session seulement) ; en chantier, la seule cible ouverte aux clés (sans titulaire ni
    // commercial, que seules l'administration et l'assistante technique choisissent).
    const convertir = (id, auth, porte = '/api') => appeler('post', `${porte}/devis/${id}/convertir`, { cible: 'INTERVENTION' }, auth);
    const convertirEnChantier = (id, auth, porte = '/api') => appeler('post', `${porte}/devis/${id}/convertir`, { cible: 'CHANTIER' }, auth);
    const lireJournal = (id, auth, porte = '/api') => appeler('get', `${porte}/devis/${id}/journal-saisies`, undefined, auth);
    const ok = async (reponse, statut = 200) => {
      const res = await reponse;
      assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${res.status} ${JSON.stringify(res.body)}`);
      return res.body;
    };

    // --- Données ---
    const ligne = () => ({ designation: 'TEST Pose du journal des devis', nature: 'MAIN_OEUVRE', quantite: 2, prixUnitaireHt: 100, tauxTva: 20 });
    const corpsDevis = (extra = {}) => ({ clientId: client.id, objet: `TEST Devis journal ${suffixe()}`, lignes: [ligne()], ...extra });
    const creerDevis = (extra = {}, auth = SA(), porte = '/api') => ok(appeler('post', `${porte}/devis`, corpsDevis(extra), auth), 201);
    const relire = (id) => prisma.devis.findUniqueOrThrow({ where: { id } });
    // Un devis amené à un statut par l'API, au nom du super administrateur (ses entrées précèdent le test).
    const devisAu = async (statut, { acompte = false, clientId = client.id } = {}) => {
      const d = await creerDevis({ clientId, ...(acompte || statut === 'EN_ATTENTE_ACOMPTE' ? { acompteExige: true, tauxAcompte: '30' } : {}) });
      if (statut === 'ENVOYE' || statut === 'REFUSE') await ok(changerStatut(d.id, 'ENVOYE', SA()));
      if (statut === 'REFUSE') await ok(changerStatut(d.id, 'REFUSE', SA()));
      if (['ACCEPTE', 'EN_ATTENTE_ACOMPTE', 'CONVERTI'].includes(statut)) await ok(signer(d.id, SA()), 201);
      if (statut === 'EN_ATTENTE_ACOMPTE') await ok(changerStatut(d.id, 'EN_ATTENTE_ACOMPTE', SA()));
      if (statut === 'CONVERTI') await ok(convertir(d.id, SA()), 201);
      if (statut === 'ANNULE') await ok(annuler(d.id, SA(), 'TEST Annulé pour le test'));
      return relire(d.id);
    };
    const creerClient = async () => {
      const fiche = await ok(appeler('post', '/api/clients', { raisonSociale: `TEST Client journal des devis ${suffixe()}`, siren: String(randomInt(100_000_000, 1_000_000_000)) }, SA()), 201);
      await ok(appeler('post', `/api/clients/${fiche.id}/sites`, { nom: 'TEST Facturation journal des devis', adresse: '3 rue du Statut', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }, SA()), 201);
      return fiche;
    };

    // --- État de la base ---
    const empreinte = (db = prisma) => empreinteBase(db, tables, { colonnesIgnorees: { ApiAccessKey: ['dernierUsageLe'] } });
    const journal = (devisId) => prisma.journalSaisieChantier.findMany({ where: { devisId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const entreesDevis = () => prisma.journalSaisieChantier.count({ where: { OR: [{ devisId: { not: null } }, { cible: 'DEVIS' }] } });
    // Instant de l'horloge de la base, en millisecondes, tronqué ; 1 ms de marge en haut (TIMESTAMP(3) arrondi), comme
    // journal-clients.test.mjs (C3 de #582).
    const MARGE_MS = 1;
    const instantBase = async () => Number((await prisma.$queryRaw`SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS ms`)[0].ms);

    // Une entrée telle que le lot l'écrit : tous ses champs hors identifiant et horodatage (imposé par la base, #582).
    const contenu = (e) => ({
      chantierId: e.chantierId, interventionId: e.interventionId, contratMaintenanceId: e.contratMaintenanceId, contratRecurrentId: e.contratRecurrentId,
      clientId: e.clientId, devisId: e.devisId, cible: e.cible, cibleId: e.cibleId, action: e.action, auteurId: e.auteurId, auteurNom: e.auteurNom,
      avant: e.avant, apres: e.apres, motif: e.motif,
    });
    const attendue = (devisId, auteur, avant, apres, motif = null) => ({
      chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: null, clientId: null,
      devisId, cible: 'DEVIS', cibleId: devisId, action: 'CHANGEMENT_STATUT', auteurId: auteur.id, auteurNom: auteur.name,
      avant: { statut: avant }, apres: { statut: apres }, motif,
    });

    // Un refus, ou une demande admise qui ne doit rien écrire (`message` vaut alors `undefined`) : statut, message exact,
    // empreinte de toute la base inchangée.
    const sansEcriture = async (appel, statut, message, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      if (message !== undefined) assert.equal(res.body?.error, message, `${quoi} : message exact`);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };
    // Un changement de statut admis : statut HTTP attendu, tables changées exactement celles données, une seule entrée
    // nouvelle pour ce devis, horodatée par la base pendant l'appel. Rend la réponse et l'entrée.
    const ecrit = async (appel, quoi, devisId, tablesAttendues, statut = 200) => {
      const avant = await empreinte();
      const journalAvant = await journal(devisId);
      const debut = await instantBase();
      const res = await appel();
      const fin = await instantBase();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      assert.deepEqual(tablesChangees(avant, await empreinte()), tablesAttendues, `${quoi} : tables écrites`);
      const entrees = await journal(devisId);
      assert.equal(entrees.length, journalAvant.length + 1, `${quoi} : une seule entrée nouvelle`);
      const anciennes = new Set(journalAvant.map((e) => e.id));
      const [entree] = entrees.filter((e) => !anciennes.has(e.id));
      const horodatage = entree.createdAt.getTime();
      assert.ok(horodatage >= debut && horodatage <= fin + MARGE_MS, `${quoi} : horodatée par la base pendant l’appel (${horodatage} hors de [${debut}, ${fin} + ${MARGE_MS}])`);
      return { res, entree };
    };
    // Une écriture admise qui ne change pas le statut : statut HTTP attendu, tables changées exactement celles données
    // (le journal n'y figure pas), aucune entrée nouvelle pour ce devis.
    const sansEntree = async (appel, quoi, devisId, tablesAttendues, statut = 200) => {
      const avant = await empreinte();
      const journalAvant = (await journal(devisId)).length;
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      assert.deepEqual(tablesChangees(avant, await empreinte()), tablesAttendues, `${quoi} : tables écrites`);
      assert.equal((await journal(devisId)).length, journalAvant, `${quoi} : aucune entrée au journal`);
      return res;
    };

    // Une transaction de test tient le devis (FOR UPDATE) : la requête part, attend ce verrou (constaté par
    // pg_blocking_pids), puis la transaction change le devis directement en base et valide. L'état attendu après la réponse
    // est relevé dans la transaction : toute la base avant le départ de la requête, puis la table des devis une fois
    // changée. Modèle : `sousVerrou` de journal-clients.test.mjs.
    const sousVerrou = async (devisId, lancer, changer) => {
      let reponse; let attendu;
      await prisma.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        await tx.$queryRaw`SELECT "id" FROM "Devis" WHERE "id" = ${devisId} FOR UPDATE`;
        attendu = await empreinte(tx);
        reponse = lancer().then((r) => r);
        let attente = false;
        for (let tour = 0; tour < 150 && !attente; tour += 1) {
          attente = (await prisma.$queryRaw`SELECT count(*)::int AS n FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`)[0].n > 0;
          if (!attente) await new Promise((r) => setTimeout(r, 20));
        }
        assert.equal(attente, true, 'la requête attend le devis verrouillé');
        await changer(tx);
        attendu = { ...attendu, Devis: (await empreinteBase(tx, ['Devis'])).Devis };
      }, { timeout: 20_000, maxWait: 10_000 });
      return { res: await reponse, attendu };
    };
    // Déclencheur de test qui refuse l'écriture d'une ligne dont `colonne` vaut l'un des identifiants donnés.
    const poserRefus = async (table, evenement, fonction, colonne, ids, message) => {
      const liste = ids.map((id) => `'${id}'`).join(', ');
      await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION "${fonction}"()
        RETURNS TRIGGER AS $$ BEGIN
          IF NEW."${colonne}" IN (${liste}) THEN RAISE EXCEPTION '${message}'; END IF;
          RETURN NEW;
        END; $$ LANGUAGE plpgsql;`);
      await prisma.$executeRawUnsafe(`CREATE TRIGGER "${fonction}" BEFORE ${evenement} ON "${table}" FOR EACH ROW EXECUTE FUNCTION "${fonction}"()`);
    };
    const retirerRefus = async (table, fonction) => {
      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${fonction}" ON "${table}"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${fonction}"()`);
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
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      // Sous-lot I-1c (#1080) : ce fichier signe des devis sans commercial alors que ses comptes comptent un commercial ; le
      // réglage « commercial obligatoire pour signer un devis », activé par défaut, est désactivé sur sa base (comportement
      // d'avant le lot ; aides/commercial-devis.mjs). Les règles du lot sont prouvées par commercial-devis.test.mjs.
      await desactiverCommercialObligatoireDevis(prisma);
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      const secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      comptes.SA = { ...secours, auth: entete(connexion.body.token) };
      for (const [cle, role, extra] of TYPES) comptes[cle] = await creerCompte(role, cle, extra);
      for (const [nom, scopes] of [['ecriture', ['devis:write']], ['lecture', ['devis:read']], ['lectureEcriture', ['devis:read', 'devis:write']]]) {
        const cle = await ok(appeler('post', '/api/admin/api-keys', { nom: `TEST Clé journal des devis ${nom}`, scopes }, SA()), 201);
        cles[nom] = entete(cle.apiKey);
      }
      await ok(appeler('put', '/api/company', SOCIETE, SA()));
      client = await creerClient();
      // Première signature : la copie de l'identité de la société (IdentiteEmetteur) naît ici ; les signatures suivantes la
      // reprennent sans l'écrire, ce qui rend exacte la liste des tables changées par une signature.
      await devisAu('ACCEPTE');
      tables = await tablesDeLaBase(prisma);
      assert.ok(tables.includes('Devis') && tables.includes('JournalSaisieChantier') && tables.includes('IdentiteEmetteur') && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
    });

    // #552 : la connexion administrative est fermée même si la suppression de la base échoue ; la suppression est retentée.
    after(async () => {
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
    // Route de statut (cadrage, « Écriture », point 1 ; critère 1).
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 1 : « Un commercial marque envoyé un brouillon : une entrée « Brouillon → Envoyé », à son nom, horodatée par la
    // base ; « Repasser en brouillon » en écrit une seconde. » Pour chaque type de compte qui écrit les devis. Écarte : un
    // changement sans entrée (comportement d'avant le lot) ; une entrée au nom d'un autre compte ; l'avant pris sur l'après ;
    // une autre cible, une autre action, un motif rempli ; un instantané qui emporterait d'autres champs du devis (égalité
    // stricte des clés) ; une autre table écrite ; une écriture hors de l'appel.
    test('« Marquer envoyé » puis « Repasser en brouillon », par chaque compte qui écrit les devis (SA, AD, AD-COM, DIR, AT, COM, DC, AC, CPT, CT avec devis:write) : deux entrées à son nom, BROUILLON → ENVOYE puis ENVOYE → BROUILLON, horodatées par la base ; seuls le devis et le journal sont écrits', async () => {
      for (const [quoi, auth, auteur] of qui(ECRIVENT)) {
        const d = await creerDevis();
        const envoi = await ecrit(() => changerStatut(d.id, 'ENVOYE', auth), `${quoi}, Marquer envoyé`, d.id, ['Devis', 'JournalSaisieChantier']);
        assert.equal(envoi.res.body.statut, 'ENVOYE', `${quoi} : réponse`);
        assert.deepEqual(contenu(envoi.entree), attendue(d.id, auteur, 'BROUILLON', 'ENVOYE'), `${quoi}, Marquer envoyé : contenu de l’entrée`);
        const retour = await ecrit(() => changerStatut(d.id, 'BROUILLON', auth), `${quoi}, Repasser en brouillon`, d.id, ['Devis', 'JournalSaisieChantier']);
        assert.equal(retour.res.body.statut, 'BROUILLON', `${quoi} : réponse`);
        assert.deepEqual(contenu(retour.entree), attendue(d.id, auteur, 'ENVOYE', 'BROUILLON'), `${quoi}, Repasser en brouillon : contenu de l’entrée`);
        assert.ok(envoi.entree.createdAt < retour.entree.createdAt, `${quoi} : la seconde entrée est postérieure`);
        assert.equal((await relire(d.id)).statut, 'BROUILLON', `${quoi} : statut relu`);
      }
    });

    // Cadrage, point 1 : « Refuser, Attendre l'acompte, retour à « accepté » ». Le retour à « accepté » par la route suppose
    // un acompte constaté pendant l'attente sans que le devis soit repassé « accepté » : depuis #578, le constat le fait
    // lui-même ; l'état est donc préparé en base (devis antérieur à #578), et la route garde la transition. Écarte : un
    // chemin de la route sans entrée ; un statut avant pris sur la demande plutôt que sur le devis.
    test('« Refuser », « Attendre l’acompte » et retour à « accepté » par la route de statut, pour plusieurs comptes (SA, COM, AT, CPT, CT avec devis:write) : une entrée chacun, ENVOYE → REFUSE, ACCEPTE → EN_ATTENTE_ACOMPTE, EN_ATTENTE_ACOMPTE → ACCEPTE', async () => {
      for (const [quoi, auth, auteur] of qui(['SA', 'COM', 'AT', 'CPT', 'CT-DW'])) {
        const envoye = await devisAu('ENVOYE');
        const refus = await ecrit(() => changerStatut(envoye.id, 'REFUSE', auth), `${quoi}, Refuser`, envoye.id, ['Devis', 'JournalSaisieChantier']);
        assert.equal(refus.res.body.statut, 'REFUSE');
        assert.deepEqual(contenu(refus.entree), attendue(envoye.id, auteur, 'ENVOYE', 'REFUSE'), `${quoi}, Refuser`);

        const signe = await devisAu('ACCEPTE', { acompte: true });
        const attente = await ecrit(() => changerStatut(signe.id, 'EN_ATTENTE_ACOMPTE', auth), `${quoi}, Attendre l’acompte`, signe.id, ['Devis', 'JournalSaisieChantier']);
        assert.equal(attente.res.body.statut, 'EN_ATTENTE_ACOMPTE');
        assert.deepEqual(contenu(attente.entree), attendue(signe.id, auteur, 'ACCEPTE', 'EN_ATTENTE_ACOMPTE'), `${quoi}, Attendre l’acompte`);

        await prisma.devis.update({ where: { id: signe.id }, data: { acompteRecuLe: new Date('2026-12-01T00:00:00.000Z'), acompteMontant: '96.00', acompteReference: `TEST-ACOMPTE-AVANT-578-${suffixe()}` } });
        const retour = await ecrit(() => changerStatut(signe.id, 'ACCEPTE', auth), `${quoi}, retour à accepté`, signe.id, ['Devis', 'JournalSaisieChantier']);
        assert.equal(retour.res.body.statut, 'ACCEPTE');
        assert.deepEqual(contenu(retour.entree), attendue(signe.id, auteur, 'EN_ATTENTE_ACOMPTE', 'ACCEPTE'), `${quoi}, retour à accepté`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Signature, envoi par la messagerie, constat de l'acompte, annulation (cadrage, points 2 à 5 ; critères 2 et 3).
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, point 2 : « signature (statut avant → ACCEPTE) ». Depuis un brouillon et depuis un devis envoyé. Écarte : une
    // signature sans entrée ; un avant figé à ENVOYE (ou BROUILLON) quel que soit le devis ; une entrée au nom de la
    // personne qui signe (le signataire) plutôt que du compte qui enregistre la signature.
    test('signature depuis un brouillon et depuis un devis envoyé, par plusieurs comptes qui écrivent les devis (SA, AD-COM, AT, DC, AC, CPT, CT avec devis:write) : 201, une entrée BROUILLON → ACCEPTE ou ENVOYE → ACCEPTE au nom du compte, la signature et le devis écrits', async () => {
      for (const [quoi, auth, auteur] of qui(['SA', 'AD-COM', 'AT', 'DC', 'AC', 'CPT', 'CT-DW'])) {
        for (const depart of ['BROUILLON', 'ENVOYE']) {
          const d = await devisAu(depart);
          const { res, entree } = await ecrit(() => signer(d.id, auth), `${quoi}, signature depuis ${depart}`, d.id, ['Devis', 'DevisSignature', 'JournalSaisieChantier'], 201);
          assert.equal(res.body.enregistreParId, auteur.id, `${quoi} : signature enregistrée par le compte`);
          assert.deepEqual(contenu(entree), attendue(d.id, auteur, depart, 'ACCEPTE'), `${quoi}, signature depuis ${depart}`);
          assert.equal((await relire(d.id)).statut, 'ACCEPTE');
        }
      }
    });

    // Critère 2 : « La préparation d'un envoi par la messagerie fait passer un brouillon « envoyé » et écrit l'entrée ; un
    // devis déjà envoyé, renvoyé, n'en écrit pas. » Un devis signé ou en attente d'acompte, envoyé, garde son statut et
    // n'écrit pas non plus d'entrée. Écarte : une entrée écrite à chaque envoi (garde du brouillon retirée) ; une entrée
    // d'un devis signé (ACCEPTE → ENVOYE) ; une entrée au nom d'un autre compte.
    test('envoi par la messagerie : un brouillon passe ENVOYE avec une entrée au nom du compte qui envoie (SA, DIR, COM, AC, CT avec devis:write) ; un devis envoyé, signé ou en attente d’acompte, envoyé, garde son statut, sans entrée (seul l’envoi est noté)', async () => {
      for (const [quoi, auth, auteur] of qui(['SA', 'DIR', 'COM', 'AC', 'CT-DW'])) {
        const d = await creerDevis();
        const premier = await ecrit(() => envoyer(d.id, auth), `${quoi}, envoi du brouillon`, d.id, ['Devis', 'EnvoiDocument', 'JournalSaisieChantier'], 201);
        assert.equal(premier.res.body.statutDevis, 'ENVOYE', `${quoi} : statut après l’envoi`);
        assert.deepEqual(contenu(premier.entree), attendue(d.id, auteur, 'BROUILLON', 'ENVOYE'), `${quoi}, envoi du brouillon`);
        const renvoi = await sansEntree(() => envoyer(d.id, auth), `${quoi}, renvoi du devis envoyé`, d.id, ['EnvoiDocument'], 201);
        assert.equal(renvoi.body.statutDevis, 'ENVOYE');
      }
      for (const statut of ['ACCEPTE', 'EN_ATTENTE_ACOMPTE']) {
        const d = await devisAu(statut);
        const res = await sansEntree(() => envoyer(d.id, comptes.COM.auth), `envoi d’un devis ${statut}`, d.id, ['EnvoiDocument'], 201);
        assert.equal(res.body.statutDevis, statut, `${statut} : statut gardé`);
      }
    });

    // Critère 3 : « un constat d'acompte qui laisse le statut inchangé n'en écrit pas ». Écarte : un constat qui écrit une
    // entrée à chaque fois (ACCEPTE → ACCEPTE, refusé par la base, ou garde retirée) ; un constat d'attente sans entrée.
    test('constat de l’acompte : depuis l’attente d’acompte, une entrée EN_ATTENTE_ACOMPTE → ACCEPTE au nom de chaque administrateur (SA, AD, AD-COM, DIR) ; sur un devis accepté, envoyé ou brouillon qui exige un acompte, le constat est noté sans entrée', async () => {
      for (const [quoi, auth, auteur] of qui(ADMINISTRATEURS)) {
        const d = await devisAu('EN_ATTENTE_ACOMPTE');
        const { res, entree } = await ecrit(() => constater(d.id, auth), `${quoi}, constat en attente`, d.id, ['Devis', 'JournalSaisieChantier']);
        assert.equal(res.body.statut, 'ACCEPTE', `${quoi} : réponse`);
        assert.deepEqual(contenu(entree), attendue(d.id, auteur, 'EN_ATTENTE_ACOMPTE', 'ACCEPTE'), `${quoi}, constat en attente`);
      }
      for (const statut of ['ACCEPTE', 'ENVOYE', 'BROUILLON']) {
        const d = await devisAu(statut, { acompte: true });
        const res = await sansEntree(() => constater(d.id, comptes.AD.auth), `constat sur un devis ${statut}`, d.id, ['Devis']);
        assert.equal(res.body.statut, statut, `${statut} : statut gardé`);
        assert.notEqual((await relire(d.id)).acompteRecuLe, null, `${statut} : acompte constaté`);
      }
    });

    // Cadrage, point 5 : « annulation (statut avant → ANNULE, motif de l'annulation) ». Le motif est celui que la route
    // enregistre sur le devis (sans les blancs autour), et non le motif décoré des cibles (« Annulation du devis … : … »).
    // Écarte : une annulation sans entrée ; un motif absent de l'entrée, non nettoyé, ou celui des cibles ; un avant figé.
    test('annulation avec motif, depuis chaque statut non annulé (BROUILLON, ENVOYE, ACCEPTE, EN_ATTENTE_ACOMPTE, REFUSE), par chaque administrateur : une entrée statut avant → ANNULE, avec le motif enregistré sur le devis, sans les blancs autour', async () => {
      const cas = [['BROUILLON', 'AD'], ['ENVOYE', 'AD-COM'], ['ACCEPTE', 'DIR'], ['EN_ATTENTE_ACOMPTE', 'SA'], ['REFUSE', 'AD']];
      for (const [depart, cle] of cas) {
        const d = await devisAu(depart);
        const motif = `TEST Le client renonce (${depart})`;
        const { res, entree } = await ecrit(() => annuler(d.id, comptes[cle].auth, `   ${motif}  `), `${cle}, annulation depuis ${depart}`, d.id, ['Devis', 'JournalSaisieChantier']);
        assert.equal(res.body.devis.statut, 'ANNULE');
        assert.equal((await relire(d.id)).motifAnnulation, motif, 'motif enregistré sur le devis');
        assert.deepEqual(contenu(entree), attendue(d.id, comptes[cle], depart, 'ANNULE', motif), `${cle}, annulation depuis ${depart}`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Refus (critère 4 : « Un changement refusé (transition interdite, client désactivé, 403, 404) n'écrit rien »).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une entrée écrite avant les contrôles (garde, verrou, statut figé, transition, acompte, client) ; une
    // transition vers le même statut admise ; un refus d'un autre code.
    test('route de statut refusée sans rien écrire : transitions interdites (400, message exact), statut vide ou inconnu, ANNULE, attente sans acompte exigé ou acompte déjà constaté, retour à accepté sans constat, devis annulé ou converti', async () => {
      const devis = {};
      for (const statut of ['BROUILLON', 'ENVOYE', 'ACCEPTE', 'REFUSE', 'ANNULE']) devis[statut] = await devisAu(statut);
      devis.EN_ATTENTE_ACOMPTE = await devisAu('EN_ATTENTE_ACOMPTE');
      const interdites = [
        ['BROUILLON', 'BROUILLON'], ['BROUILLON', 'ACCEPTE'], ['BROUILLON', 'REFUSE'], ['BROUILLON', 'EN_ATTENTE_ACOMPTE'], ['BROUILLON', 'ANNULE'], ['BROUILLON', ''], ['BROUILLON', 'INCONNU'],
        ['ENVOYE', 'ENVOYE'], ['ENVOYE', 'ACCEPTE'], ['ENVOYE', 'EN_ATTENTE_ACOMPTE'], ['ENVOYE', 'ANNULE'],
        ['ACCEPTE', 'ACCEPTE'], ['ACCEPTE', 'BROUILLON'], ['ACCEPTE', 'ENVOYE'], ['ACCEPTE', 'REFUSE'], ['ACCEPTE', 'ANNULE'],
        ['EN_ATTENTE_ACOMPTE', 'EN_ATTENTE_ACOMPTE'], ['EN_ATTENTE_ACOMPTE', 'BROUILLON'], ['EN_ATTENTE_ACOMPTE', 'ENVOYE'],
        ['REFUSE', 'REFUSE'], ['REFUSE', 'ENVOYE'], ['REFUSE', 'BROUILLON'], ['REFUSE', 'ACCEPTE'],
      ];
      for (const [de, vers] of interdites) {
        await sansEcriture(() => changerStatut(devis[de].id, vers, comptes.COM.auth), 400, REFUS.transition(de, vers), `COM, ${de} → ${vers || '(vide)'}`);
      }
      await sansEcriture(() => changerStatut(devis.BROUILLON.id, undefined, comptes.AD.auth), 400, REFUS.transition('BROUILLON', ''), 'AD, corps sans statut');
      for (const vers of ['ENVOYE', 'BROUILLON', 'ANNULE']) await sansEcriture(() => changerStatut(devis.ANNULE.id, vers, comptes.AD.auth), 400, REFUS.statutAnnule, `AD, devis annulé → ${vers}`);
      const sansAcompte = await devisAu('ACCEPTE');
      await sansEcriture(() => changerStatut(sansAcompte.id, 'EN_ATTENTE_ACOMPTE', comptes.AT.auth), 400, REFUS.sansAcompte, 'AT, attente sans acompte exigé');
      const constate = await devisAu('ACCEPTE', { acompte: true });
      await ok(constater(constate.id, SA()));
      await sansEcriture(() => changerStatut(constate.id, 'EN_ATTENTE_ACOMPTE', comptes.AT.auth), 400, REFUS.acompteDejaConstate, 'AT, attente d’un acompte déjà constaté');
      await sansEcriture(() => changerStatut(devis.EN_ATTENTE_ACOMPTE.id, 'ACCEPTE', comptes.DC.auth), 400, REFUS.acompteNonConstate, 'DC, retour à accepté sans constat');
      const converti = await devisAu('CONVERTI');
      for (const vers of ['EN_ATTENTE_ACOMPTE', 'BROUILLON']) await sansEcriture(() => changerStatut(converti.id, vers, comptes.AD.auth), 400, REFUS.converti, `AD, devis converti → ${vers}`);
    });

    // Critère 4 : « client désactivé ». Toutes les transitions de la route, et la signature et l'envoi (refus existants de
    // #438), sont refusées sans entrée. Écarte : une entrée écrite avant le contrôle du client.
    test('client désactivé : la route de statut (brouillon → envoyé, envoyé → refusé ou brouillon, accepté → attente), la signature et l’envoi répondent 409, sans entrée ni écriture', async () => {
      const autre = await creerClient();
      const brouillon = await devisAu('BROUILLON', { clientId: autre.id });
      const envoye = await devisAu('ENVOYE', { clientId: autre.id });
      const accepte = await devisAu('ACCEPTE', { clientId: autre.id, acompte: true });
      await ok(appeler('delete', `/api/clients/${autre.id}`, undefined, SA()));
      for (const [d, vers] of [[brouillon, 'ENVOYE'], [envoye, 'REFUSE'], [envoye, 'BROUILLON'], [accepte, 'EN_ATTENTE_ACOMPTE']]) {
        for (const [quoi, auth] of qui(['SA', 'COM'])) await sansEcriture(() => changerStatut(d.id, vers, auth), 409, REFUS.clientStatut, `${quoi}, ${d.statut} → ${vers}`);
      }
      await sansEcriture(() => signer(brouillon.id, comptes.AD.auth), 409, REFUS.clientSignature, 'signature d’un brouillon');
      await sansEcriture(() => signer(envoye.id, comptes.AD.auth), 409, REFUS.clientSignature, 'signature d’un devis envoyé');
      await sansEcriture(() => envoyer(brouillon.id, comptes.AD.auth), 409, REFUS.clientEnvoi, 'envoi d’un brouillon');
      // Seules les entrées de la préparation : aucune pour le brouillon, « Marquer envoyé » et la signature pour les autres.
      assert.deepEqual(await Promise.all([brouillon, envoye, accepte].map(async (d) => (await journal(d.id)).length)), [0, 1, 1], 'entrées d’avant la désactivation seulement');
    });

    // Critère 4 : « 403, 404 ». Chaque type de compte sans devis:write (le conducteur qui ne fait que lire compris, et le
    // technicien à qui devis:read est donné en vain), sur un devis connu et inconnu ; 404 pour chaque compte qui écrit ;
    // 401 sans session. Écarte : une garde de droit placée après l'écriture ; le 404 rendu avant la garde.
    test('route de statut refusée sans rien écrire : 403 « Permission requise : devis:write » pour chaque compte sans ce droit (CT, RESP, TECH, CT lecteur, TECH avec devis:read), 404 « Devis introuvable. » pour chaque compte qui écrit, 401 sans session ou avec un jeton invalide', async () => {
      const d = await creerDevis();
      for (const [quoi, auth] of qui(N_ECRIVENT_PAS)) {
        await sansEcriture(() => changerStatut(d.id, 'ENVOYE', auth), 403, REFUS.ecriture, `${quoi}, devis connu`);
        await sansEcriture(() => changerStatut(randomUUID(), 'ENVOYE', auth), 403, REFUS.ecriture, `${quoi}, devis inconnu`);
      }
      for (const [quoi, auth] of qui(ECRIVENT)) await sansEcriture(() => changerStatut(randomUUID(), 'ENVOYE', auth), 404, REFUS.introuvable, `${quoi}, devis inconnu`);
      await sansEcriture(() => changerStatut(d.id, 'ENVOYE', undefined), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => changerStatut(d.id, 'ENVOYE', entete('jeton-invalide')), 401, REFUS.session, 'jeton invalide');
      assert.equal((await relire(d.id)).statut, 'BROUILLON');
    });

    // Refus existants des quatre autres chemins, joués après le lot : aucun n'écrit d'entrée. Écarte : une entrée écrite
    // avant les contrôles de la signature, de l'envoi, du constat ou de l'annulation.
    test('signature, envoi, constat et annulation refusés sans rien écrire : états qui l’interdisent, saisie invalide, comptes sans le droit (403), devis inconnu (404)', async () => {
      const brouillon = await devisAu('BROUILLON', { acompte: true });
      const signe = await devisAu('ACCEPTE');
      const refuse = await devisAu('REFUSE');
      const annule = await devisAu('ANNULE', { acompte: true });
      const converti = await devisAu('CONVERTI');
      const attente = await devisAu('EN_ATTENTE_ACOMPTE');
      // Signature.
      await sansEcriture(() => signer(signe.id, comptes.AD.auth), 409, REFUS.dejaSigne, 'signature d’un devis signé');
      await sansEcriture(() => signer(converti.id, comptes.AD.auth), 409, REFUS.dejaSigne, 'signature d’un devis converti');
      await sansEcriture(() => signer(refuse.id, comptes.AD.auth), 409, REFUS.signatureEtat, 'signature d’un devis refusé');
      await sansEcriture(() => signer(annule.id, comptes.AD.auth), 409, REFUS.signatureEtat, 'signature d’un devis annulé');
      await sansEcriture(() => signer(brouillon.id, comptes.AD.auth, { signataire: 'TEST Signataire' }), 400, REFUS.signataire, 'signature sans confirmation');
      for (const [quoi, auth] of qui(N_ECRIVENT_PAS)) await sansEcriture(() => signer(brouillon.id, auth), 403, REFUS.ecriture, `${quoi}, signature`);
      await sansEcriture(() => signer(randomUUID(), comptes.AD.auth), 404, REFUS.introuvable, 'signature d’un devis inconnu');
      // Envoi par la messagerie.
      await sansEcriture(() => envoyer(refuse.id, comptes.COM.auth), 409, REFUS.envoiAnnuleRefuse, 'envoi d’un devis refusé');
      await sansEcriture(() => envoyer(annule.id, comptes.COM.auth), 409, REFUS.envoiAnnuleRefuse, 'envoi d’un devis annulé');
      await sansEcriture(() => envoyer(brouillon.id, comptes.COM.auth, 'pas-une-adresse'), 400, REFUS.destinataire, 'envoi à une adresse invalide');
      for (const [quoi, auth] of qui(N_ECRIVENT_PAS)) await sansEcriture(() => envoyer(brouillon.id, auth), 403, REFUS.ecriture, `${quoi}, envoi`);
      await sansEcriture(() => envoyer(randomUUID(), comptes.COM.auth), 404, REFUS.introuvable, 'envoi d’un devis inconnu');
      // Constat de l'acompte.
      for (const [quoi, auth] of qui(NON_ADMINISTRATEURS)) await sansEcriture(() => constater(attente.id, auth), 403, REFUS.administrateurs, `${quoi}, constat`);
      await sansEcriture(() => constater(annule.id, comptes.AD.auth), 400, REFUS.acompteAnnule, 'constat sur un devis annulé');
      await sansEcriture(() => constater(signe.id, comptes.AD.auth), 400, REFUS.sansAcompte, 'constat sur un devis sans acompte exigé');
      await sansEcriture(() => constater(attente.id, comptes.AD.auth, corpsAcompte({ recuLe: '31-02-2026' })), 400, REFUS.acompteDate, 'constat à une date inexistante');
      await sansEcriture(() => constater(attente.id, comptes.AD.auth, corpsAcompte({ reference: '  ' })), 400, REFUS.acompteReference, 'constat sans référence');
      await sansEcriture(() => constater(randomUUID(), comptes.AD.auth), 404, REFUS.introuvable, 'constat sur un devis inconnu');
      const constate = await devisAu('ACCEPTE', { acompte: true });
      await ok(constater(constate.id, SA()));
      await sansEcriture(() => constater(constate.id, comptes.AD.auth), 400, REFUS.acompteDejaConstate, 'second constat');
      // Annulation.
      for (const motif of [undefined, '', '   ']) await sansEcriture(() => annuler(attente.id, comptes.AD.auth, motif), 400, REFUS.motif, `annulation, motif ${JSON.stringify(motif)}`);
      await sansEcriture(() => annuler(annule.id, comptes.AD.auth, 'TEST Encore'), 400, REFUS.dejaAnnule, 'annulation d’un devis annulé');
      for (const [quoi, auth] of qui(NON_ADMINISTRATEURS)) await sansEcriture(() => annuler(attente.id, auth, 'TEST Motif'), 403, REFUS.administrateurs, `${quoi}, annulation`);
      await sansEcriture(() => annuler(randomUUID(), comptes.AD.auth, 'TEST Motif'), 404, REFUS.introuvable, 'annulation d’un devis inconnu');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Clés d'intégration (cadrage, « Clé d'intégration » ; critère 5).
    // ------------------------------------------------------------------------------------------------------------------

    // Choix par défaut, le plus restrictif, à confirmer : « refusé en 403 à une clé, avant toute validation ». Sur chaque
    // statut, une transition admise en session comme une interdite, un corps vide ou mal formé, et un devis inconnu : le
    // même 403, au message exact. Une clé sans la portée devis:write reçoit d'abord le refus de portée ; une clé présentée
    // à la porte de session est refusée comme une session invalide. Écarte : un refus placé après la lecture du devis
    // (404 ou 400 rendu à la clé) ; une clé admise pour une transition particulière ; une entrée au nom du compte système.
    test('clé devis:write (et devis:read + devis:write) : PUT /api/v1/devis/:id/statut répond 403 au message exact sur chaque statut, quelle que soit la demande, et pour un devis inconnu, sans rien écrire ; une clé devis:read reçoit le refus de portée ; la porte de session refuse la clé (401)', async () => {
      const devis = {};
      for (const statut of ['BROUILLON', 'ENVOYE', 'ACCEPTE', 'REFUSE', 'ANNULE', 'CONVERTI']) devis[statut] = await devisAu(statut);
      devis.EN_ATTENTE_ACOMPTE = await devisAu('EN_ATTENTE_ACOMPTE');
      const demandes = {
        BROUILLON: ['ENVOYE', 'ACCEPTE'], ENVOYE: ['BROUILLON', 'REFUSE', 'ENVOYE'], ACCEPTE: ['EN_ATTENTE_ACOMPTE'],
        EN_ATTENTE_ACOMPTE: ['ACCEPTE'], REFUSE: ['ENVOYE'], ANNULE: ['ENVOYE'], CONVERTI: ['EN_ATTENTE_ACOMPTE'],
      };
      for (const [nomCle, cle] of [['clé devis:write', cles.ecriture], ['clé devis:read + devis:write', cles.lectureEcriture]]) {
        for (const [statut, d] of Object.entries(devis)) {
          for (const vers of [...demandes[statut], undefined, '', 'INCONNU']) {
            await sansEcriture(() => changerStatut(d.id, vers, cle, '/api/v1'), 403, REFUS.cle, `${nomCle}, ${statut} → ${vers ?? '(sans statut)'}`);
          }
        }
        await sansEcriture(() => changerStatut(randomUUID(), 'ENVOYE', cle, '/api/v1'), 403, REFUS.cle, `${nomCle}, devis inconnu`);
        await sansEcriture(() => changerStatut(devis.BROUILLON.id, 'ENVOYE', cle), 401, REFUS.session, `${nomCle}, porte de session`);
      }
      await sansEcriture(() => changerStatut(devis.BROUILLON.id, 'ENVOYE', cles.lecture, '/api/v1'), 403, REFUS.scopeEcriture, 'clé devis:read');
      for (const d of Object.values(devis)) assert.equal((await relire(d.id)).statut, d.statut, `${d.statut} : statut inchangé`);
    });

    // Cadrage : « Les autres routes mixtes du devis (création, modification, révision, conversion) ne changent pas de statut
    // et restent ouvertes aux clés. » Écarte : un refus de la clé étendu à ces routes ; une entrée écrite par elles.
    test('clé devis:write : création (201), modification (200), révision (201) et conversion (201) restent permises par /api/v1 et n’écrivent aucune entrée au journal des devis', async () => {
      const avant = await entreesDevis();
      const cree = await creerDevis({}, cles.ecriture, '/api/v1');
      assert.equal(cree.statut, 'BROUILLON');
      const modifie = await ok(appeler('patch', `/api/v1/devis/${cree.id}`, corpsDevis({ objet: `TEST Objet modifié par la clé ${suffixe()}` }), cles.ecriture));
      assert.equal(modifie.statut, 'BROUILLON');
      assert.equal(await entreesDevis(), avant, 'création et modification par la clé : aucune entrée');
      assert.deepEqual(await journal(cree.id), [], 'aucune entrée pour le devis créé et modifié par la clé');
      // Préparation en session : deux devis signés (une entrée chacun, BROUILLON → ACCEPTE).
      const signe = await devisAu('ACCEPTE');
      const aConvertir = await devisAu('ACCEPTE');
      const apresPreparation = await entreesDevis();
      assert.equal(apresPreparation, avant + 2, 'préparation : une entrée par signature');
      const revision = await ok(appeler('post', `/api/v1/devis/${signe.id}/revisions`, {}, cles.ecriture), 201);
      assert.deepEqual([revision.statut, revision.version], ['BROUILLON', 2]);
      await ok(convertirEnChantier(aConvertir.id, cles.ecriture, '/api/v1'), 201);
      assert.equal((await relire(aConvertir.id)).statut, 'ACCEPTE', 'la conversion ne change pas le statut');
      assert.equal(await entreesDevis(), apresPreparation, 'révision et conversion par la clé : aucune entrée');
      assert.deepEqual(await journal(revision.id), [], 'aucune entrée pour la révision');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Hors périmètre : création, modification, révision, duplication, conversion (copies et naissances non journalisées).
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, « Hors périmètre » : la création, la révision et la duplication font naître un brouillon ; la modification et
    // la conversion ne changent pas le statut. Une révision ou une duplication d'un devis qui a des entrées ne les copie pas,
    // et le journal du devis source reste intact. Écarte : une entrée de création ; des entrées copiées sur la révision ou
    // le duplicata ; une entrée de conversion.
    test('en session : création, modification, révision, duplication et conversion n’écrivent aucune entrée ; la révision et le duplicata d’un devis qui a des entrées naissent sans journal, celui du devis source restant intact', async () => {
      const avantCreation = await empreinte();
      const { id } = await creerDevis({}, comptes.COM.auth);
      await ok(appeler('patch', `/api/devis/${id}`, corpsDevis({ objet: `TEST Objet modifié ${suffixe()}` }), comptes.COM.auth));
      const changeesCreation = tablesChangees(avantCreation, await empreinte());
      assert.ok(changeesCreation.includes('Devis') && !changeesCreation.includes('JournalSaisieChantier'), `création et modification : devis écrit, journal intact (${changeesCreation.join(', ')})`);
      assert.deepEqual(await journal(id), [], 'création et modification : aucune entrée');
      await ok(changerStatut(id, 'ENVOYE', comptes.COM.auth));
      await ok(signer(id, comptes.AT.auth), 201);
      const source = await journal(id);
      assert.equal(source.length, 2, 'le devis source a deux entrées');
      const avant = await empreinte();
      const revision = await ok(appeler('post', `/api/devis/${id}/revisions`, {}, comptes.COM.auth), 201);
      const duplicata = await ok(appeler('post', `/api/devis/${id}/duplication`, {}, comptes.COM.auth), 201);
      assert.equal(tablesChangees(avant, await empreinte()).includes('JournalSaisieChantier'), false, 'révision et duplication n’écrivent pas au journal');
      for (const [quoi, copie] of [['révision', revision], ['duplicata', duplicata]]) {
        assert.equal(copie.statut, 'BROUILLON', `${quoi} : brouillon`);
        assert.deepEqual(await journal(copie.id), [], `${quoi} : aucune entrée en base`);
        assert.deepEqual((await ok(lireJournal(copie.id, comptes.COM.auth))), [], `${quoi} : journal lu vide`);
      }
      const aConvertir = await devisAu('ACCEPTE');
      const avantConversion = await entreesDevis();
      await ok(convertir(aConvertir.id, comptes.AD.auth), 201);
      assert.equal(await entreesDevis(), avantConversion, 'conversion : aucune entrée de devis');
      assert.deepEqual((await journal(id)).map(contenu), source.map(contenu), 'journal du devis source intact');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Lecture (cadrage, « Lecture » ; critère 6 ; B3 et N3 du contrôle).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une lecture qui mêlerait les entrées d'un autre devis ; l'ordre chronologique ; la ligne entière (auteurId,
    // devisId et les autres parents exposés) ; une lecture fermée à un compte qui ne fait que lire (conducteur à qui seul
    // devis:read est donné).
    test('lecture du journal par chaque compte qui lit les devis (SA, AD, AD-COM, DIR, AT, COM, DC, AC, CPT, CT avec devis:read) : les seules entrées du devis, la plus récente d’abord, avec id, action, auteurNom, avant, apres, motif et createdAt seulement, sans auteurId ; tableau vide pour un devis sans entrée', async () => {
      const x = await creerDevis();
      const y = await creerDevis();
      const sansEntreeDevis = await creerDevis();
      const e1 = (await ecrit(() => changerStatut(x.id, 'ENVOYE', comptes.COM.auth), 'X, Marquer envoyé par COM', x.id, ['Devis', 'JournalSaisieChantier'])).entree;
      const e2 = (await ecrit(() => changerStatut(x.id, 'BROUILLON', comptes.AC.auth), 'X, Repasser en brouillon par AC', x.id, ['Devis', 'JournalSaisieChantier'])).entree;
      const autre = (await ecrit(() => changerStatut(y.id, 'ENVOYE', comptes.DC.auth), 'Y, Marquer envoyé par DC', y.id, ['Devis', 'JournalSaisieChantier'])).entree;
      const e3 = (await ecrit(() => envoyer(x.id, comptes.DIR.auth), 'X, envoi par DIR', x.id, ['Devis', 'EnvoiDocument', 'JournalSaisieChantier'], 201)).entree;
      const e4 = (await ecrit(() => annuler(x.id, comptes.AD.auth, 'TEST Le client a choisi un autre prestataire'), 'X, annulation par AD', x.id, ['Devis', 'JournalSaisieChantier'])).entree;
      assert.ok(e1.createdAt < e2.createdAt && e2.createdAt < e3.createdAt && e3.createdAt < e4.createdAt, 'horodatages distincts et croissants');
      const expose = (e) => ({ id: e.id, action: e.action, auteurNom: e.auteurNom, avant: e.avant, apres: e.apres, motif: e.motif, createdAt: e.createdAt.toISOString() });
      for (const [quoi, auth] of qui(LISENT)) {
        const res = await sansEcriture(() => lireJournal(x.id, auth), 200, undefined, `${quoi}, devis X`);
        assert.deepEqual(res.body, [e4, e3, e2, e1].map(expose), `${quoi} : entrées de X, la plus récente d’abord`);
        for (const entree of res.body) assert.deepEqual(Object.keys(entree).sort(), ['action', 'apres', 'auteurNom', 'avant', 'createdAt', 'id', 'motif'], `${quoi} : champs exposés`);
        assert.deepEqual(res.body.map((e) => [e.avant.statut, e.apres.statut, e.auteurNom, e.motif]), [
          ['ENVOYE', 'ANNULE', comptes.AD.name, 'TEST Le client a choisi un autre prestataire'],
          ['BROUILLON', 'ENVOYE', comptes.DIR.name, null],
          ['ENVOYE', 'BROUILLON', comptes.AC.name, null],
          ['BROUILLON', 'ENVOYE', comptes.COM.name, null],
        ], quoi);
        assert.deepEqual((await sansEcriture(() => lireJournal(y.id, auth), 200, undefined, `${quoi}, devis Y`)).body, [expose(autre)], `${quoi}, devis Y`);
        assert.deepEqual((await sansEcriture(() => lireJournal(sansEntreeDevis.id, auth), 200, undefined, `${quoi}, devis sans entrée`)).body, [], `${quoi}, devis sans entrée`);
      }
    });

    // Critère 6 : « 403 sans le droit, 401 sans session, pas de route par clé » ; 404 « Devis introuvable. ». Écarte : une
    // lecture ouverte à devis:write seul (le conducteur qui écrit sans lire) ou au technicien ; le 404 rendu avant la garde
    // (il dirait à un compte refusé qu'un devis existe) ; une lecture par clé.
    test('lecture refusée sans rien écrire : 403 « Permission requise : devis:read » (CT, RESP, TECH, CT avec devis:write seul, TECH avec devis:read), devis connu ou inconnu ; 404 « Devis introuvable. » pour chaque lecteur ; 401 sans session ; une clé est refusée (401 sur /api, aucune route /api/v1)', async () => {
      const d = await devisAu('ENVOYE');
      for (const [quoi, auth] of qui(NE_LISENT_PAS)) {
        await sansEcriture(() => lireJournal(d.id, auth), 403, REFUS.lecture, `${quoi}, devis connu`);
        await sansEcriture(() => lireJournal(randomUUID(), auth), 403, REFUS.lecture, `${quoi}, devis inconnu`);
      }
      for (const [quoi, auth] of qui(LISENT)) await sansEcriture(() => lireJournal(randomUUID(), auth), 404, REFUS.introuvable, `${quoi}, devis inconnu`);
      await sansEcriture(() => lireJournal(d.id, undefined), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => lireJournal(d.id, entete('jeton-invalide')), 401, REFUS.session, 'jeton invalide');
      for (const [quoi, cle] of [['clé devis:read', cles.lecture], ['clé devis:write', cles.ecriture], ['clé devis:read + devis:write', cles.lectureEcriture]]) {
        await sansEcriture(() => lireJournal(d.id, cle), 401, REFUS.session, `${quoi}, porte de session`);
        const res = await sansEcriture(() => lireJournal(d.id, cle, '/api/v1'), 404, undefined, `${quoi}, porte /api/v1`);
        assert.equal(Array.isArray(res.body), false, `${quoi} : aucune entrée rendue par /api/v1`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Auteur figé et compte auteur (cadrage : auteur = le compte en session, nom figé ; N12 du contrôle).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : un nom relu sur le compte au moment de la lecture ; une entrée masquée quand son auteur est désactivé.
    test('auteur figé à l’acte : renommé puis désactivé, le compte reste l’auteur de l’entrée sous le nom de l’acte', async () => {
      const commercial = await creerCompte('COMMERCIAL', 'COM-FIGE');
      const d = await creerDevis();
      const { entree } = await ecrit(() => changerStatut(d.id, 'ENVOYE', commercial.auth), 'Marquer envoyé par le commercial', d.id, ['Devis', 'JournalSaisieChantier']);
      const nomDeLActe = commercial.name;
      await prisma.user.update({ where: { id: commercial.id }, data: { name: `TEST Commercial renommé ${suffixe()}` } });
      await ok(appeler('patch', `/api/users/${commercial.id}/actif`, { actif: false }, SA()));
      const lu = (await sansEcriture(() => lireJournal(d.id, comptes.AD.auth), 200, undefined, 'lecture par AD')).body;
      assert.deepEqual(lu.map((e) => [e.id, e.auteurNom]), [[entree.id, nomDeLActe]]);
      assert.deepEqual((await journal(d.id)).map((e) => [e.auteurId, e.auteurNom]), [[commercial.id, nomDeLActe]], 'en base : le compte et le nom de l’acte');
    });

    // N12 : « tout compte qui a changé un statut devient « auteur de données tracées » (409 puis désactivation) ». Témoin :
    // un compte qui a seulement créé et modifié un devis se supprime. Écarte : un chemin qui n'écrirait pas d'entrée au nom
    // du compte.
    test('un compte qui a changé le statut d’un devis (route, signature, envoi, constat, annulation) devient auteur de données tracées : sa suppression répond 409, sans rien écrire ; témoin : un compte qui n’a fait que créer et modifier un devis se supprime', async () => {
      const auteurs = {
        statut: await creerCompte('COMMERCIAL', 'COM-STATUT'),
        signature: await creerCompte('ASSISTANTE_COMMERCIALE', 'AC-SIGNATURE'),
        envoi: await creerCompte('DIRECTEUR_COMMERCIAL', 'DC-ENVOI'),
        constat: await creerCompte('ADMIN', 'AD-CONSTAT'),
        annulation: await creerCompte('ADMIN', 'AD-ANNULATION'),
      };
      const temoin = await creerCompte('COMMERCIAL', 'COM-TEMOIN');
      await ok(changerStatut((await creerDevis()).id, 'ENVOYE', auteurs.statut.auth));
      await ok(signer((await creerDevis()).id, auteurs.signature.auth), 201);
      await ok(envoyer((await creerDevis()).id, auteurs.envoi.auth), 201);
      await ok(constater((await devisAu('EN_ATTENTE_ACOMPTE')).id, auteurs.constat.auth));
      await ok(annuler((await creerDevis()).id, auteurs.annulation.auth, 'TEST Motif de l’auteur'));
      // Depuis le sous-lot I-1c (#1080), un commercial qui crée un devis en devient le commercial, proposé d'office, et ne se
      // supprime plus (clé RESTRICT, commercial-devis.test.mjs) : le témoin n'en choisit aucun, pour rester un compte qui n'a fait
      // que créer et modifier un devis.
      const cree = await creerDevis({ commercialId: null }, temoin.auth);
      await ok(appeler('patch', `/api/devis/${cree.id}`, corpsDevis({ objet: `TEST Objet du témoin ${suffixe()}` }), temoin.auth));
      for (const [quoi, compte] of Object.entries(auteurs)) {
        assert.equal(await prisma.journalSaisieChantier.count({ where: { auteurId: compte.id, cible: 'DEVIS' } }), 1, `${quoi} : une entrée à son nom`);
        await sansEcriture(() => appeler('delete', `/api/users/${compte.id}`, undefined, SA()), 409, REFUS.auteurTrace, `suppression de l’auteur (${quoi})`);
      }
      await ok(appeler('delete', `/api/users/${temoin.id}`, undefined, SA()));
      assert.equal(await prisma.user.findUnique({ where: { id: temoin.id } }), null, 'témoin supprimé');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Transaction et verrou du devis (cadrage : « dans la transaction du changement, sous le verrou du devis, avant ou avec
    // la mise à jour (sans la trace, pas de changement, #181) » ; N11 du contrôle).
    // ------------------------------------------------------------------------------------------------------------------

    // L'écriture de l'entrée refusée par la base (déclencheur de test, sur ces seuls devis) : chaque chemin échoue (500) sans
    // rien écrire, statut, signature, envoi et acompte compris. Dans l'autre sens, la mise à jour du devis refusée : l'entrée
    // part avec elle. Écarte : une entrée écrite hors de la transaction (avant ou après elle, par une autre connexion) ; un
    // changement validé sans sa trace.
    test('sans la trace, aucun chemin ne change le statut (route, signature, envoi, constat, annulation : 500, rien d’écrit) ; sans la mise à jour du devis, la trace non plus', async () => {
      const brouillonStatut = await creerDevis();
      const brouillonSignature = await creerDevis();
      const brouillonEnvoi = await creerDevis();
      const attente = await devisAu('EN_ATTENTE_ACOMPTE');
      const envoye = await devisAu('ENVOYE');
      const ids = [brouillonStatut.id, brouillonSignature.id, brouillonEnvoi.id, attente.id, envoye.id];
      const essayer = async (quoi) => {
        await sansEcriture(() => changerStatut(brouillonStatut.id, 'ENVOYE', comptes.COM.auth), 500, REFUS.operation, `${quoi}, Marquer envoyé`);
        await sansEcriture(() => signer(brouillonSignature.id, comptes.COM.auth), 500, REFUS.operation, `${quoi}, signature`);
        await sansEcriture(() => envoyer(brouillonEnvoi.id, comptes.COM.auth), 500, REFUS.operation, `${quoi}, envoi`);
        await sansEcriture(() => constater(attente.id, comptes.AD.auth), 500, REFUS.operation, `${quoi}, constat`);
        await sansEcriture(() => annuler(envoye.id, comptes.AD.auth, 'TEST Motif perdu'), 500, REFUS.operation, `${quoi}, annulation`);
        assert.deepEqual(await Promise.all(ids.map(async (id) => (await relire(id)).statut)), ['BROUILLON', 'BROUILLON', 'BROUILLON', 'EN_ATTENTE_ACOMPTE', 'ENVOYE'], `${quoi} : statuts inchangés`);
      };
      await poserRefus('JournalSaisieChantier', 'INSERT', 'test_refuser_journal_devis', 'devisId', ids, 'entrée refusée pour le test du journal des devis');
      try {
        await essayer('entrée du journal refusée par la base');
      } finally {
        await retirerRefus('JournalSaisieChantier', 'test_refuser_journal_devis');
      }
      await poserRefus('Devis', 'UPDATE', 'test_refuser_devis_journal_devis', 'id', ids, 'devis refusé pour le test du journal des devis');
      try {
        await essayer('mise à jour du devis refusée par la base');
      } finally {
        await retirerRefus('Devis', 'test_refuser_devis_journal_devis');
      }
      // Témoins : sans déclencheur, les mêmes appels passent et s'écrivent au journal.
      await ecrit(() => changerStatut(brouillonStatut.id, 'ENVOYE', comptes.COM.auth), 'témoin, Marquer envoyé', brouillonStatut.id, ['Devis', 'JournalSaisieChantier']);
      await ecrit(() => signer(brouillonSignature.id, comptes.COM.auth), 'témoin, signature', brouillonSignature.id, ['Devis', 'DevisSignature', 'JournalSaisieChantier'], 201);
      await ecrit(() => envoyer(brouillonEnvoi.id, comptes.COM.auth), 'témoin, envoi', brouillonEnvoi.id, ['Devis', 'EnvoiDocument', 'JournalSaisieChantier'], 201);
      await ecrit(() => constater(attente.id, comptes.AD.auth), 'témoin, constat', attente.id, ['Devis', 'JournalSaisieChantier']);
      await ecrit(() => annuler(envoye.id, comptes.AD.auth, 'TEST Motif du témoin'), 'témoin, annulation', envoye.id, ['Devis', 'JournalSaisieChantier']);
    });

    // Le statut avant est relu sous le verrou du devis. Écarte : un statut lu hors du verrou, ou avant lui (le changement
    // fait pendant l'attente serait ignoré : entrée à l'avant faux, ou transition admise à tort, ou envoi qui journalise un
    // devis déjà envoyé).
    test('verrou du devis : chaque chemin attend le devis ; un changement de statut fait pendant l’attente est relu sous le verrou (transition refusée, entrée à l’avant exact, ou aucune entrée)', async () => {
      // Route de statut : devenu envoyé pendant l'attente, « Marquer envoyé » est une transition ENVOYE → ENVOYE, refusée.
      const a = await creerDevis();
      const courseA = await sousVerrou(a.id, () => changerStatut(a.id, 'ENVOYE', comptes.COM.auth), (tx) => tx.devis.update({ where: { id: a.id }, data: { statut: 'ENVOYE' } }));
      assert.equal(courseA.res.status, 400, JSON.stringify(courseA.res.body));
      assert.equal(courseA.res.body.error, REFUS.transition('ENVOYE', 'ENVOYE'));
      assert.deepEqual(tablesChangees(courseA.attendu, await empreinte()), [], 'route de statut : rien n’est écrit');
      assert.deepEqual(await journal(a.id), []);

      // Signature : devenu envoyé pendant l'attente, l'entrée part d'ENVOYE.
      const b = await creerDevis();
      const courseB = await sousVerrou(b.id, () => signer(b.id, comptes.AT.auth), (tx) => tx.devis.update({ where: { id: b.id }, data: { statut: 'ENVOYE' } }));
      assert.equal(courseB.res.status, 201, JSON.stringify(courseB.res.body));
      assert.deepEqual(tablesChangees(courseB.attendu, await empreinte()), ['Devis', 'DevisSignature', 'JournalSaisieChantier'], 'signature : devis, signature et journal');
      assert.deepEqual((await journal(b.id)).map(contenu), [attendue(b.id, comptes.AT, 'ENVOYE', 'ACCEPTE')]);

      // Envoi : devenu envoyé pendant l'attente, l'envoi est noté sans entrée.
      const c = await creerDevis();
      const courseC = await sousVerrou(c.id, () => envoyer(c.id, comptes.AC.auth), (tx) => tx.devis.update({ where: { id: c.id }, data: { statut: 'ENVOYE' } }));
      assert.equal(courseC.res.status, 201, JSON.stringify(courseC.res.body));
      assert.equal(courseC.res.body.statutDevis, 'ENVOYE');
      assert.deepEqual(tablesChangees(courseC.attendu, await empreinte()), ['EnvoiDocument'], 'envoi : seul l’envoi est noté');
      assert.deepEqual(await journal(c.id), []);

      // Constat : repassé accepté pendant l'attente, le constat est noté sans entrée.
      const d = await devisAu('EN_ATTENTE_ACOMPTE');
      const entreesD = (await journal(d.id)).length;
      const courseD = await sousVerrou(d.id, () => constater(d.id, comptes.AD.auth), (tx) => tx.devis.update({ where: { id: d.id }, data: { statut: 'ACCEPTE' } }));
      assert.equal(courseD.res.status, 200, JSON.stringify(courseD.res.body));
      assert.deepEqual(tablesChangees(courseD.attendu, await empreinte()), ['Devis'], 'constat : seul le devis est écrit');
      assert.equal((await journal(d.id)).length, entreesD, 'constat : aucune entrée nouvelle');

      // Annulation : refusé pendant l'attente, l'entrée part de REFUSE.
      const e = await devisAu('ENVOYE');
      const entreesE = await journal(e.id);
      const courseE = await sousVerrou(e.id, () => annuler(e.id, comptes.DIR.auth, 'TEST Motif sous verrou'), (tx) => tx.devis.update({ where: { id: e.id }, data: { statut: 'REFUSE' } }));
      assert.equal(courseE.res.status, 200, JSON.stringify(courseE.res.body));
      assert.deepEqual(tablesChangees(courseE.attendu, await empreinte()), ['Devis', 'JournalSaisieChantier'], 'annulation : devis et journal');
      assert.deepEqual((await journal(e.id)).slice(entreesE.length).map(contenu), [attendue(e.id, comptes.DIR, 'REFUSE', 'ANNULE', 'TEST Motif sous verrou')]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Contraintes de la base (migration 20261216060000_journal_devis) et déclencheurs du journal (critère 7).
    // ------------------------------------------------------------------------------------------------------------------

    // Insertion directe en base, hors de l'application.
    const inserer = (l) => prisma.$executeRaw`INSERT INTO "JournalSaisieChantier" ("id", "chantierId", "interventionId", "clientId", "devisId", "cible", "cibleId", "action", "auteurId", "auteurNom", "avant", "apres", "motif", "createdAt")
      VALUES (${l.id ?? randomUUID()}, ${l.chantierId ?? null}, ${l.interventionId ?? null}, ${l.clientId ?? null}, ${l.devisId ?? null}, ${l.cible}, ${l.cibleId}, ${l.action},
        ${l.auteurId === undefined ? comptes.SA.id : l.auteurId}, ${'TEST insertion directe'}, ${l.avant === undefined ? JSON.stringify({ statut: 'BROUILLON' }) : l.avant}::jsonb,
        ${l.apres === undefined ? JSON.stringify({ statut: 'ENVOYE' }) : l.apres}::jsonb, ${l.motif ?? null}, ${l.createdAt ?? new Date()})`;
    const refuseeParLaBase = async (quoi, ligneInseree, contrainte) => {
      const avant = await empreinte();
      await assert.rejects(inserer(ligneInseree), (erreur) => {
        assert.ok(erreur.message.includes(contrainte), `${quoi} : refus par ${contrainte} attendu, reçu ${erreur.message}`);
        return true;
      }, `${quoi} : la base doit refuser l’entrée`);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien d’écrit`);
    };

    // Chaque cas ne viole qu'une contrainte, nommée par le refus. Écarte : une contrainte absente ou trop large (une entrée
    // de devis qui porterait une autre action, une autre cible, l'identifiant d'un autre devis, un second parent, deux
    // statuts égaux, un motif vide) ; une entrée de devis au nom du compte système, ou sans auteur.
    test('la base refuse une entrée de devis mal formée (autre cible avec devisId, cible DEVIS sans devisId, autre action, cibleId d’un autre devis, statuts égaux, motif vide, second parent, sans auteur ou au nom du compte système) ; témoins admis, horodatés par la base', async () => {
      const d = (await creerDevis()).id;
      const autre = (await creerDevis()).id;
      const valide = { devisId: d, cible: 'DEVIS', cibleId: d, action: 'CHANGEMENT_STATUT' };
      const parentChantier = randomUUID();
      const cas = [
        ['cible CHANTIER avec devisId', { ...valide, cible: 'CHANTIER' }, 'JournalSaisieChantier_devis_check'],
        ['cible DEVIS sans devisId (parent chantier)', { chantierId: parentChantier, cible: 'DEVIS', cibleId: parentChantier, action: 'CHANGEMENT_STATUT' }, 'JournalSaisieChantier_devis_check'],
        ['action MODIFICATION', { ...valide, action: 'MODIFICATION' }, 'JournalSaisieChantier_devis_check'],
        ['action ANNULATION', { ...valide, action: 'ANNULATION' }, 'JournalSaisieChantier_devis_check'],
        ['action CREATION', { ...valide, action: 'CREATION' }, 'JournalSaisieChantier_devis_check'],
        ['cibleId d’un autre devis', { ...valide, cibleId: autre }, 'JournalSaisieChantier_devis_check'],
        ['statuts égaux', { ...valide, avant: JSON.stringify({ statut: 'ENVOYE' }), apres: JSON.stringify({ statut: 'ENVOYE' }) }, 'JournalSaisieChantier_devis_check'],
        ['statut avant nul (JSON null)', { ...valide, avant: JSON.stringify({ statut: null }) }, 'JournalSaisieChantier_devis_check'],
        ['statut après numérique', { ...valide, apres: JSON.stringify({ statut: 3 }) }, 'JournalSaisieChantier_devis_check'],
        ['motif vide', { ...valide, motif: '' }, 'JournalSaisieChantier_devis_check'],
        ['motif de blancs', { ...valide, motif: '   ' }, 'JournalSaisieChantier_devis_check'],
        ['deux parents, devis et chantier', { ...valide, chantierId: randomUUID() }, 'JournalSaisieChantier_parent_unique_check'],
        ['deux parents, devis et intervention', { ...valide, interventionId: randomUUID() }, 'JournalSaisieChantier_parent_unique_check'],
        ['sans auteur', { ...valide, auteurId: null }, 'JournalSaisieChantier_auteur_check'],
        ['au nom du compte système', { ...valide, auteurId: COMPTE_SYSTEME_ID }, 'JournalSaisieChantier_auteur_check'],
      ];
      for (const [quoi, ligneInseree, contrainte] of cas) await refuseeParLaBase(quoi, ligneInseree, contrainte);
      // Témoins : un changement de statut sans motif, et une annulation avec motif ; l'horodatage choisi (antidaté) est
      // remplacé par la base.
      for (const [quoi, extra] of [['sans motif', {}], ['annulation motivée', { apres: JSON.stringify({ statut: 'ANNULE' }), motif: 'TEST Motif' }]]) {
        const id = randomUUID();
        const debut = await instantBase();
        assert.equal(await inserer({ ...valide, ...extra, id, createdAt: new Date('2020-01-01T00:00:00.000Z') }), 1, `témoin ${quoi}`);
        const fin = await instantBase();
        const ecrite = await prisma.journalSaisieChantier.findUniqueOrThrow({ where: { id } });
        assert.ok(ecrite.createdAt.getTime() >= debut && ecrite.createdAt.getTime() <= fin + MARGE_MS, `témoin ${quoi} : horodaté par la base, et non au 01-01-2020`);
      }
    });

    // N7 du contrôle, repris par le commentaire de la migration : « statut avant et après renseignés et différents ». Une
    // entrée de devis sans statut avant ou après (colonne vide, ou objet sans la clé `statut`) ne trace aucun changement.
    // Écarte : une contrainte écrite sans tenir compte du NULL (en SQL, un CHECK dont la condition vaut NULL est satisfait).
    test('la base refuse une entrée de devis sans statut avant ou après : colonne vide (NULL) ou objet sans la clé statut', async () => {
      const d = (await creerDevis()).id;
      const valide = { devisId: d, cible: 'DEVIS', cibleId: d, action: 'CHANGEMENT_STATUT' };
      for (const [quoi, extra] of [
        ['avant vide (NULL)', { avant: null }], ['après vide (NULL)', { apres: null }], ['avant et après vides', { avant: null, apres: null }],
        ['avant sans la clé statut', { avant: JSON.stringify({}) }], ['après sans la clé statut', { apres: JSON.stringify({ etat: 'ENVOYE' }) }],
      ]) await refuseeParLaBase(quoi, { ...valide, ...extra }, 'JournalSaisieChantier_devis_check');
    });

    // Cadrage : « `devisId` (sans clé étrangère, comme les autres parents) » ; index (`devisId`, `createdAt`). Écarte : une
    // clé étrangère vers le devis, a fortiori en cascade ; un index absent ou sur d'autres colonnes.
    test('le parent devisId n’a ni clé étrangère ni cascade (la seule clé étrangère du journal est celle de son auteur, en RESTRICT) et il est indexé avec l’horodatage', async () => {
      const etrangeres = await prisma.$queryRaw`SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid = '"JournalSaisieChantier"'::regclass AND contype = 'f' ORDER BY conname`;
      assert.deepEqual(etrangeres.map((c) => c.conname), ['JournalSaisieChantier_auteurId_fkey']);
      assert.match(etrangeres[0].def, /^FOREIGN KEY \("auteurId"\) REFERENCES "User"\(id\) .*ON DELETE RESTRICT/);
      assert.deepEqual(await prisma.$queryRaw`SELECT conname FROM pg_constraint WHERE confrelid = '"Devis"'::regclass AND conrelid = '"JournalSaisieChantier"'::regclass`, []);
      const index = await prisma.$queryRaw`SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'JournalSaisieChantier' AND indexname = 'JournalSaisieChantier_devisId_createdAt_idx'`;
      assert.equal(index.length, 1, 'index du parent devisId');
      assert.match(index[0].indexdef, /\("devisId", "createdAt"\)$/);
    });

    // Critère 7 : « toute modification ou suppression d'une entrée (déclencheurs existants) ». Écarte : un déclencheur
    // limité aux autres parents, ou contourné. Depuis le lot B des durées de conservation, la suppression n'est refusée qu'avant
    // l'échéance : l'entrée du jour n'est pas échue (suppression d'une entrée échue : conservation-journaux.test.mjs).
    test('ajout seul : une entrée de devis ne se modifie pas, ne se supprime pas avant sa durée de conservation, et la table ne se vide pas', async () => {
      const d = await creerDevis();
      const { entree } = await ecrit(() => changerStatut(d.id, 'ENVOYE', comptes.COM.auth), 'Marquer envoyé', d.id, ['Devis', 'JournalSaisieChantier']);
      for (const [quoi, requete, message] of [
        ['modification de l’auteur', () => prisma.$executeRaw`UPDATE "JournalSaisieChantier" SET "auteurNom" = 'TEST falsifié' WHERE "id" = ${entree.id}`, REFUS.modificationJournal],
        ['modification du statut après', () => prisma.$executeRaw`UPDATE "JournalSaisieChantier" SET "apres" = '{"statut":"REFUSE"}'::jsonb WHERE "id" = ${entree.id}`, REFUS.modificationJournal],
        ['suppression', () => prisma.$executeRaw`DELETE FROM "JournalSaisieChantier" WHERE "id" = ${entree.id}`, REFUS.suppressionJournal],
        ['suppression par devis', () => prisma.$executeRaw`DELETE FROM "JournalSaisieChantier" WHERE "devisId" = ${d.id}`, REFUS.suppressionJournal],
      ]) {
        const avant = await empreinte();
        await assert.rejects(requete(), (erreur) => {
          assert.ok(erreur.message.includes(message), `${quoi} : ${erreur.message}`);
          return true;
        }, quoi);
        assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien d’écrit`);
      }
      await assert.rejects(prisma.$executeRawUnsafe('TRUNCATE "JournalSaisieChantier"'), 'vidage refusé');
      assert.deepEqual((await journal(d.id)).map(contenu), [attendue(d.id, comptes.COM, 'BROUILLON', 'ENVOYE')], 'entrée intacte');
    });
  });
}
