// Lot (i), sous-lot I-1c : commercial du devis, choisi avant la signature et obligatoire pour signer (cadrage : issue #1080,
// commentaires 8129985425 et 8130011644 ; consigne de Claude Code du 27-12-2026 au rédacteur des tests, commit de code 6abad3a0
// sur la branche feat/i1c-commercial-devis).
//
// Décisions appliquées (réponses de Nelson du 27-12-2026, par un choix sur chaque carte) :
//  - I-1c « Faut-il choisir le commercial dès le devis, pour les commissions ? » : « Oui, obligatoire pour signer » (conséquence
//    affichée : « Réglage de la société : pas de signature sans commercial ; une assistante devra parfois le choisir avant la
//    signature. ») ; lecture retenue (commentaire 8129985425) : un réglage de la société « commercial obligatoire pour signer un
//    devis », activé par défaut (règle permanente 1) ; désactivé, le commercial du devis est facultatif ; il est repris au
//    chantier à la conversion ;
//  - Q-I-13 « Qui peut choisir le commercial d'un devis avant sa signature ? » : « Le commercial, lui-même seulement » (« Proposé
//    d'office à sa création ; assistantes, direction, comptable et administration choisissent tout commercial actif, jusqu'à la
//    signature. ») ; lecture retenue (commentaire 8130011644) : un compte de type COMMERCIAL ne choisit que lui-même, proposé
//    d'office quand il crée un devis ; l'assistante commerciale, l'assistante technique, le directeur commercial, le directeur,
//    le comptable et l'administration (« aussi commercial » compris) choisissent tout commercial actif ; figé avec le devis signé.
// Choix par défaut du code, à confirmer (consigne de Claude Code, règles du lot) : un commercial ne retire ni ne remplace le
// commercial qu'un autre compte a choisi (403) ; une clé d'intégration qui envoie `commercialId` reçoit 403 ; la signature n'est
// exigée avec un commercial que si un commercial actif existe ; révision : copie du commercial ; duplication : le commercial
// auteur, sinon celui du devis copié s'il est encore commercial actif, sinon aucun ; conversion : le choix de l'administration
// ou de l'assistante technique à l'ouverture, sinon celui du devis, même désactivé depuis.
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, le réglage activé
// (valeur par défaut, que ce fichier ne désactive que le temps des tests du réglage), chaque refus avec son texte exact et sans
// aucune écriture (empreinte de toute la base) :
//  - droits du choix, pour chaque type de compte qui écrit les devis ; clé d'intégration ; commercial inconnu, désactivé ou qui
//    n'est pas commercial ;
//  - journal du devis (CHANGEMENT_COMMERCIAL), entrée exacte, aucune entrée à l'identique ni à la création ; garde en base ;
//  - révision, duplication (trois cas), conversion en chantier ;
//  - signature : refus sans commercial, exemption sans commercial actif, réglage désactivé, commercial désactivé ou qui n'est plus
//    commercial ; garde en base par insertion SQL directe ; commercial figé avec le devis signé (SQL direct refusé) ;
//  - réglage (super administrateur seul, journal REMUNERATION, 400) ; lecture par une clé devis:read ; suppression d'un compte
//    nommé sur un devis refusée.
// Aucun montant n'est calculé par ce lot : le commercial du devis n'entre dans aucun total.
// Depuis le périmètre des devis d'un commercial (réponse de Nelson du 28-12-2026, « Non, ses devis et ceux sans commercial » ;
// #1080, prouvé par perimetre-devis-commercial.test.mjs), un commercial ne modifie, ne révise ni ne convertit plus le devis d'un
// autre commercial (403, REFUS.perimetre) : les tests de la modification, de la révision et de la conversion par un commercial
// suivent cette règle.
//
// Fichier propre au lot, avec sa base jetable copiée du modèle migré (aides/base-modele.mjs), puis supprimée : les fichiers qui ne
// portent pas sur I-1c désactivent ce réglage dans leur préparation (aides/commercial-devis.mjs) ; aucun ne l'active sur la base
// partagée. Sans TEST_DATABASE_URL, le fichier s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';
import { empreinteBase, tablesChangees, tablesDeLaBase } from './matrice-droits/outils.mjs';

const TITRE = 'Sous-lot I-1c : commercial du devis, choisi par le commercial pour lui-même ou par les autres comptes qui écrivent les devis, obligatoire pour signer (réponses de Nelson du 27-12-2026 à I-1c et Q-I-13)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts (apostrophe typographique) : ceux du lot sont recopiés de src/domaines/devis/commercial.ts, de
// src/domaines/plansCommerciaux/routes.ts et de la migration 20261227200000_commercial_devis ; les autres sont des refus existants.
const REFUS = {
  cle: 'Une clé d’intégration ne choisit pas le commercial d’un devis : il se choisit en session, par un compte qui écrit les devis.',
  luiMeme: 'Un commercial ne choisit que lui-même comme commercial d’un devis ; l’administration, la direction, le comptable et les assistantes choisissent tout commercial actif.',
  dUnAutre: 'Ce devis porte un autre commercial : seuls l’administration, la direction, le comptable et les assistantes le changent.',
  // Périmètre des devis d'un commercial (#1080, REFUS_DEVIS_D_UN_AUTRE_COMMERCIAL), contrôlé avant la règle du choix.
  perimetre: 'Ce devis porte un autre commercial : un commercial ne modifie, ne révise, n’envoie, ne signe, ne change le statut et ne convertit que ses devis et ceux sans commercial.',
  inconnu: 'Commercial introuvable ou désactivé : choisissez un commercial actif.',
  invalide: 'Commercial du devis invalide.',
  signatureSans: 'Choisissez le commercial du devis avant de le faire signer : la société l’exige (réglage des commissions).',
  signatureInactif: 'Le commercial de ce devis est désactivé ou n’est plus commercial : choisissez un commercial actif avant de le faire signer.',
  reglage: 'Le réglage « commercial obligatoire pour signer un devis » est oui ou non.',
  reglagesIncomplets: 'Le fait générateur et le jour de coupure sont attendus tous les deux (vides pour les retirer).',
  devisSigne: 'Ce devis est signé : créez une nouvelle révision brouillon pour le modifier.',
  ouverture: 'Seules l’administration et l’assistante technique choisissent le titulaire, le commercial, les types et la date de début à l’ouverture du chantier ; ils se modifient ensuite depuis sa fiche.',
  superAdmin: 'Accès réservé au super administrateur',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  tracees: 'Ce compte est l’auteur de données tracées : le supprimer effacerait une preuve de traçabilité. Désactivez-le plutôt pour lui retirer l’accès.',
};
// Messages des fonctions de la base (RAISE EXCEPTION, SQLSTATE P0001), migration 20261227200000_commercial_devis.
const BASE = {
  garde: 'Devis sans commercial : la société exige un commercial pour signer un devis.',
  fige: 'Devis signé : client, objet, date, montants, acompte exigé, temps passé (marqueur, pas et minimum) et commercial sont figés, créez une nouvelle révision.',
};
// Identité de la société : la signature d'un devis l'exige (lots 6a-2 et 6a-2 bis).
const SOCIETE = {
  raisonSociale: 'TEST Société commercial du devis', nomCommercial: '', siret: '73282932000074', tvaIntra: '',
  adresse: '1 rue des Affaires', codePostal: '14000', ville: 'Caen', codePays: 'FR', telephone: '02 31 00 00 13',
  email: 'societe-commercial-devis@iris.test', siteWeb: '', piedFacture: 'TEST Pied commercial du devis', couleurPrimaire: '#0f766e', fuseauHoraire: 'Europe/Paris',
};
// Types de compte (matrice entrees.txt). Écrivent les devis (devis:write) : SA, AD, AD-COM, DIR, AT, COM, DC, AC, CPT et un
// conducteur à qui le droit individuel devis:write est donné (CT-DW). Commerciaux qu'on peut choisir (COMMERCIAL_OR_FILTER) :
// COM, COM2, l'administrateur et le super administrateur « aussi commercial » (AD-COM, SA-COM). Ne sont pas commerciaux : le
// directeur commercial (DC), l'administrateur non marqué (AD), le technicien (TECH). CT-DR lit les devis sans les écrire.
const TYPES = [
  ['AD', 'ADMIN'], ['AD-COM', 'ADMIN', { estCommercial: true }], ['SA-COM', 'SUPERADMIN', { estCommercial: true }], ['DIR', 'DIRECTEUR'],
  ['AT', 'ASSISTANTE_TECHNIQUE'], ['COM', 'COMMERCIAL'], ['COM2', 'COMMERCIAL'], ['DC', 'DIRECTEUR_COMMERCIAL'],
  ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE'], ['CT-DW', 'CONDUCTEUR_TRAVAUX', { permissions: ['devis:write'] }],
  ['CT-DR', 'CONDUCTEUR_TRAVAUX', { permissions: ['devis:read'] }], ['TECH', 'TECHNICIEN'], ['COM-INACTIF', 'COMMERCIAL', { actif: false }],
];
// Écrivent les devis sans être limités à eux-mêmes (tout compte qui écrit les devis, hors le type COMMERCIAL).
const AUTRES_ECRIVAINS = ['SA', 'AD', 'AD-COM', 'DIR', 'AT', 'DC', 'AC', 'CPT', 'CT-DW'];
const ECRIVENT = [...AUTRES_ECRIVAINS, 'COM'];
// Commercial actif au sens de COMMERCIAL_OR_FILTER (src/droits/roles.ts), en SQL.
const SQL_COMMERCIAL_ACTIF = `"actif" AND ("role" = 'COMMERCIAL' OR ("role" IN ('ADMIN', 'SUPERADMIN') AND "estCommercial"))`;

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_i1c_commercial_${randomBytes(6).toString('hex')}`;
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenance.toString() });
    let baseCreee = false;

    let request; let app; let prisma; let appPrisma; let jwt; let sql;
    let tables = [];
    let rang = 0;
    const suffixe = () => `${Date.now()}-${(rang += 1)}`;
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    const comptes = {};
    const cles = {};
    let client = null;

    const creerCompte = async (role, cle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `i1c.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST ${cle} ${s}`, role, ...extra } });
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    // Un commercial propre au test (désactivé, retiré des commerciaux ou supprimé par lui, sans toucher aux comptes communs).
    const nouveauCommercial = (cle, role = 'COMMERCIAL', extra = {}) => creerCompte(role, cle, role === 'COMMERCIAL' ? extra : { estCommercial: true, ...extra });
    const qui = (liste) => liste.map((cle) => [cle, comptes[cle].auth, comptes[cle]]);
    const auth = (cle) => comptes[cle].auth;
    const SA = () => comptes.SA.auth;
    const resume = (compte) => (compte ? { id: compte.id, name: compte.name } : null);

    // --- Appels ---
    const appeler = (methode, chemin, corps, enTete) => {
      const requete = request(app)[methode](chemin);
      if (enTete) requete.set(enTete);
      return methode === 'get' || methode === 'delete' ? requete : requete.send(corps ?? {});
    };
    const ok = async (reponse, statut = 200) => {
      const res = await reponse;
      assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${res.status} ${JSON.stringify(res.body)}`);
      return res.body;
    };
    const ligne = () => ({ designation: 'TEST Pose du commercial du devis', nature: 'MAIN_OEUVRE', quantite: 2, prixUnitaireHt: 100, tauxTva: 20 });
    // Sans acompte exigé : la conversion en chantier n'attend alors aucun acompte.
    const corpsDevis = (extra = {}) => ({ clientId: client.id, objet: `TEST Devis I-1c ${suffixe()}`, acompteExige: false, lignes: [ligne()], ...extra });
    const poster = (extra = {}, enTete = SA(), porte = '/api') => appeler('post', `${porte}/devis`, corpsDevis(extra), enTete);
    const creerDevis = (extra = {}, enTete = SA(), porte = '/api') => ok(poster(extra, enTete, porte), 201);
    const modifier = (id, extra = {}, enTete = SA(), porte = '/api') => appeler('patch', `${porte}/devis/${id}`, corpsDevis(extra), enTete);
    const signer = (id, enTete = SA()) => appeler('post', `/api/devis/${id}/signature`, { signataire: 'TEST Signataire du commercial du devis', confirme: true }, enTete);
    const reviser = (id, enTete = SA()) => appeler('post', `/api/devis/${id}/revisions`, {}, enTete);
    const dupliquer = (id, enTete = SA()) => appeler('post', `/api/devis/${id}/duplication`, {}, enTete);
    const convertir = (id, corps = {}, enTete = SA(), porte = '/api') => appeler('post', `${porte}/devis/${id}/convertir`, { cible: 'CHANTIER', ...corps }, enTete);
    const lireJournal = (id, enTete) => appeler('get', `/api/devis/${id}/journal-saisies`, undefined, enTete);
    const regler = (corps, enTete = SA()) => appeler('put', '/api/plans-commerciaux/reglages', corps, enTete);
    const relire = (id) => prisma.devis.findUniqueOrThrow({ where: { id } });
    const commercialEnBase = async (id) => (await relire(id)).commercialId;
    // Devis sans commercial (créé par le super administrateur, qui n'en a aucun proposé d'office), puis, s'il est donné, le
    // commercial choisi par l'administrateur.
    const devisAvec = async (commercial = null) => {
      const d = await creerDevis();
      if (!commercial) return d;
      return ok(modifier(d.id, { commercialId: commercial.id }, auth('AD')));
    };
    const devisSigne = async (commercial) => {
      const d = await devisAvec(commercial);
      await ok(signer(d.id), 201);
      return relire(d.id);
    };
    const desactiver = (compte) => ok(appeler('patch', `/api/users/${compte.id}/actif`, { actif: false }, auth('AD')));
    const reactiver = (compte) => ok(appeler('patch', `/api/users/${compte.id}/actif`, { actif: true }, auth('AD')));
    const reglageEnBase = async () => (await sql.query(`SELECT "commercialObligatoireDevis" AS v FROM "ParametresRemuneration" WHERE "id" = 'singleton'`)).rows.map((r) => r.v);
    // Réglage posé par la route du super administrateur, fait générateur et jour de coupure laissés vides (installation).
    const reglerObligatoire = (valeur) => ok(regler({ faitGenerateur: null, jourCoupure: null, commercialObligatoireDevis: valeur }));

    // --- État de la base ---
    const empreinte = () => empreinteBase(prisma, tables, { colonnesIgnorees: { ApiAccessKey: ['dernierUsageLe'] } });
    const journal = (devisId) => prisma.journalSaisieChantier.findMany({ where: { devisId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const contenu = (e) => ({
      chantierId: e.chantierId, interventionId: e.interventionId, contratMaintenanceId: e.contratMaintenanceId, contratRecurrentId: e.contratRecurrentId,
      clientId: e.clientId, devisId: e.devisId, cible: e.cible, cibleId: e.cibleId, action: e.action, auteurId: e.auteurId, auteurNom: e.auteurNom,
      avant: e.avant, apres: e.apres, motif: e.motif,
    });
    // Entrée telle que le lot l'écrit : commercial avant et après, identifiant et nom figés à l'acte (aucun : null et null).
    const attendue = (devisId, auteur, avant, apres) => ({
      chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: null, clientId: null,
      devisId, cible: 'DEVIS', cibleId: devisId, action: 'CHANGEMENT_COMMERCIAL', auteurId: auteur.id, auteurNom: auteur.name,
      avant: { commercialId: avant?.id ?? null, commercialNom: avant?.name ?? null },
      apres: { commercialId: apres?.id ?? null, commercialNom: apres?.name ?? null }, motif: null,
    });
    // Un refus : statut, message exact, empreinte de toute la base inchangée.
    const sansEcriture = async (appel, statut, message, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      if (message !== undefined) assert.equal(res.body?.error, message, `${quoi} : message exact`);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };
    // Une modification admise : statut 200, tables changées exactement celles attendues (le journal seulement si le commercial
    // change), entrées nouvelles du journal de ce devis rendues.
    const modifie = async (appel, quoi, devisId, { journalise }) => {
      const avant = await empreinte();
      const journalAvant = new Set((await journal(devisId)).map((e) => e.id));
      const res = await appel();
      assert.equal(res.status, 200, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      assert.deepEqual(tablesChangees(avant, await empreinte()), journalise ? ['Devis', 'DevisLigne', 'JournalSaisieChantier'] : ['Devis', 'DevisLigne'], `${quoi} : tables écrites`);
      const nouvelles = (await journal(devisId)).filter((e) => !journalAvant.has(e.id));
      assert.equal(nouvelles.length, journalise ? 1 : 0, `${quoi} : ${journalise ? 'une entrée' : 'aucune entrée'} au journal du devis`);
      return { res, entree: nouvelles[0] };
    };
    // Transaction SQL annulée, par une connexion pg distincte de l'application : rend l'erreur (code, message) ou null si admise.
    const essai = async (requetes) => {
      await sql.query('BEGIN');
      try {
        for (const [texte, params = []] of requetes) await sql.query(texte, params);
        return null;
      } catch (erreur) {
        return { code: erreur.code, message: erreur.message, contrainte: erreur.constraint };
      } finally {
        await sql.query('ROLLBACK');
      }
    };
    const identiteEmetteur = async () => (await sql.query('SELECT "id" FROM "IdentiteEmetteur" ORDER BY "id" LIMIT 1')).rows[0].id;
    // Insertion directe d'une signature, avec les copies exigées par la garde existante (exiger_copies_signature_devis).
    const insertionSignature = async (devisId) => [`INSERT INTO "DevisSignature" ("id", "devisId", "enregistreParId", "signataire", "empreinte", "identiteEmetteurId", "clientRaisonSociale", "clientAdresse", "fuseauHoraire")
      VALUES ($1, $2, $3, 'TEST Signataire SQL', 'TEST-EMPREINTE-SQL', $4, 'TEST Client SQL', '3 rue du Commercial, 14000 Caen', 'Europe/Paris')`, [randomUUID(), devisId, comptes.SA.id, await identiteEmetteur()]];
    const creerClient = async () => {
      const fiche = await ok(appeler('post', '/api/clients', { raisonSociale: `TEST Client du commercial du devis ${suffixe()}`, siren: String(randomInt(100_000_000, 1_000_000_000)) }, SA()), 201);
      await ok(appeler('post', `/api/clients/${fiche.id}/sites`, { nom: 'TEST Facturation commercial du devis', adresse: '3 rue du Commercial', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }, SA()), 201);
      return fiche;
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
      sql = new pg.Client({ connectionString: cible.toString(), application_name: 'iris-test-i1c-commercial-devis' });
      await sql.connect();
      jwt = (await import('jsonwebtoken')).default;
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      const secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      assert.equal(secours.estCommercial, false, 'le compte de secours n’est pas commercial');
      comptes.SA = { ...secours, auth: entete(connexion.body.token) };
      for (const [cle, role, extra] of TYPES) comptes[cle] = await creerCompte(role, cle, extra);
      for (const [nom, scopes] of [['ecriture', ['devis:write']], ['lecture', ['devis:read']], ['lectureEcriture', ['devis:read', 'devis:write']]]) {
        const cle = await ok(appeler('post', '/api/admin/api-keys', { nom: `TEST Clé commercial du devis ${nom}`, scopes }, SA()), 201);
        cles[nom] = entete(cle.apiKey);
      }
      await ok(appeler('put', '/api/company', SOCIETE, SA()));
      client = await creerClient();
      // Première signature : la copie de l'identité de la société (IdentiteEmetteur) naît ici, et sert aux insertions directes.
      await devisSigne(comptes.COM);
      tables = await tablesDeLaBase(prisma);
      assert.ok(tables.includes('Devis') && tables.includes('JournalSaisieChantier') && tables.includes('ParametresRemuneration') && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
    });

    // #552 : la connexion administrative est fermée même si la suppression de la base échoue ; la suppression est retentée.
    after(async () => {
      await sql?.end().catch(() => {});
      await prisma?.$disconnect().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      try {
        if (baseCreee) {
          for (let essaiSuppression = 1; ; essaiSuppression += 1) {
            try { await administrationPg.query(`DROP DATABASE IF EXISTS "${nomBase}" WITH (FORCE)`); break; } catch (erreur) {
              if (essaiSuppression >= 5) throw erreur;
              await new Promise((r) => setTimeout(r, 500 * essaiSuppression));
            }
          }
        }
      } finally {
        await administrationPg.end().catch(() => {});
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Installation.
    // ------------------------------------------------------------------------------------------------------------------

    // Réponse de Nelson à I-1c, lecture retenue : « un réglage de la société […] dont la valeur par défaut est celle que Nelson a
    // choisie, activé (règle permanente 1) ». Écarte : un réglage désactivé à l'installation (ou une colonne sans valeur par
    // défaut) ; une clé CASCADE ou SET NULL qui effacerait le commercial d'un devis avec son compte (#729) ; un déclencheur absent.
    test('installation : colonne Devis.commercialId facultative avec sa clé RESTRICT vers le compte et son index ; réglage « commercial obligatoire pour signer un devis » activé par défaut, rendu par GET /api/plans-commerciaux ; garde posée sur DevisSignature', async () => {
      const colonnes = (await sql.query(`SELECT table_name AS t, column_name AS c, data_type AS type, is_nullable AS nul, column_default AS defaut FROM information_schema.columns
        WHERE table_schema = 'public' AND ((table_name = 'Devis' AND column_name = 'commercialId') OR (table_name = 'ParametresRemuneration' AND column_name = 'commercialObligatoireDevis')) ORDER BY 1`)).rows;
      assert.deepEqual(colonnes, [
        { t: 'Devis', c: 'commercialId', type: 'text', nul: 'YES', defaut: null },
        { t: 'ParametresRemuneration', c: 'commercialObligatoireDevis', type: 'boolean', nul: 'NO', defaut: 'true' },
      ]);
      const [cle] = (await sql.query(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'Devis_commercialId_fkey' AND conrelid = '"Devis"'::regclass`)).rows;
      assert.equal(cle?.def, 'FOREIGN KEY ("commercialId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE RESTRICT');
      assert.equal((await sql.query(`SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'Devis' AND indexname = 'Devis_commercialId_idx'`)).rows[0].n, 1, 'index du commercial');
      const declencheurs = (await sql.query(`SELECT tgname, pg_get_triggerdef(oid) AS def FROM pg_trigger WHERE tgrelid = '"DevisSignature"'::regclass AND tgname = 'DevisSignature_commercial'`)).rows;
      assert.equal(declencheurs.length, 1);
      assert.match(declencheurs[0].def, /BEFORE INSERT ON public\."DevisSignature" FOR EACH ROW EXECUTE FUNCTION exiger_commercial_devis_signe\(\)/);
      assert.deepEqual(await reglageEnBase(), [true], 'réglage activé sur la ligne de la société');
      for (const [quoi, enTete] of qui(['SA', 'AD', 'DIR'])) {
        assert.equal((await ok(appeler('get', '/api/plans-commerciaux', undefined, enTete))).reglages.commercialObligatoireDevis, true, `${quoi} : réglage lu activé`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Droits du choix (Q-I-13).
    // ------------------------------------------------------------------------------------------------------------------

    // Q-I-13 : « Proposé d'office à sa création ». Écarte : aucun commercial proposé (clé absente lue comme « aucun ») ; le
    // commercial proposé à un autre type de compte ; une entrée de journal à la création (« La création ne s'y écrit pas ») ; un
    // refus de « aucun » (le commercial ne choisit personne d'autre que lui, il peut ne choisir personne).
    test('création par un commercial : sans clé dans le corps, il est proposé d’office (commercialId et commercial { id, name } dans la réponse et en base) ; il peut aussi se choisir lui-même ou n’en choisir aucun ; aucune entrée au journal du devis à la création', async () => {
      const com = comptes.COM;
      const propose = await creerDevis({}, com.auth);
      assert.equal(propose.commercialId, com.id, 'proposé d’office');
      assert.deepEqual(propose.commercial, resume(com), 'commercial de la réponse');
      assert.equal(await commercialEnBase(propose.id), com.id, 'en base');
      assert.deepEqual(await journal(propose.id), [], 'aucune entrée à la création');
      const luiMeme = await creerDevis({ commercialId: com.id }, com.auth);
      assert.equal(await commercialEnBase(luiMeme.id), com.id, 'se choisit lui-même');
      for (const vide of [null, '', '   ']) {
        const sansCommercial = await creerDevis({ commercialId: vide }, com.auth);
        assert.equal(sansCommercial.commercialId, null, `aucun commercial (${JSON.stringify(vide)})`);
        assert.equal(sansCommercial.commercial, null);
        assert.equal(await commercialEnBase(sansCommercial.id), null);
      }
    });

    // Q-I-13 : « Un commercial ne peut pas attribuer une affaire, ni ses commissions, à un autre » (raison affichée sur la carte).
    // Écarte : un contrôle limité au type COMMERCIAL parmi les candidats (un « aussi commercial » nommé par un commercial) ; un
    // refus après la numérotation (numéro consommé : empreinte) ; un 400 au lieu du 403 d'un droit.
    test('création par un commercial : un autre commercial (commercial, administrateur ou super administrateur « aussi commercial ») est refusé en 403, au message exact, sans rien écrire ni consommer de numéro', async () => {
      for (const autre of ['COM2', 'AD-COM', 'SA-COM']) {
        await sansEcriture(() => poster({ commercialId: comptes[autre].id }, auth('COM')), 403, REFUS.luiMeme, `COM choisit ${autre}`);
      }
      // Un compte désactivé ou non commercial est d'abord celui d'un autre : le droit est contrôlé avant l'existence.
      await sansEcriture(() => poster({ commercialId: comptes['COM-INACTIF'].id }, auth('COM')), 403, REFUS.luiMeme, 'COM choisit un commercial désactivé');
      await sansEcriture(() => poster({ commercialId: randomUUID() }, auth('COM')), 403, REFUS.luiMeme, 'COM choisit un identifiant inconnu');
    });

    // Q-I-13 : « assistantes, direction, comptable et administration choisissent tout commercial actif » ; lecture retenue : tout
    // autre compte qui écrit les devis, en session, « aussi commercial » compris. Écarte : un commercial proposé d'office à
    // l'administrateur « aussi commercial » (seul le type COMMERCIAL l'est) ; un choix limité aux comptes de type COMMERCIAL
    // (AD-COM et SA-COM refusés) ; un refus pour l'un de ces types.
    test('création par chaque autre compte qui écrit les devis, en session (SA, AD, AD-COM, DIR, AT, DC, AC, CPT, CT avec devis:write) : aucun commercial proposé d’office ; chacun choisit tout commercial actif, dont un administrateur ou un super administrateur « aussi commercial »', async () => {
      for (const [quoi, enTete] of qui(AUTRES_ECRIVAINS)) {
        const sans = await creerDevis({}, enTete);
        assert.equal(sans.commercialId, null, `${quoi} : aucun commercial proposé d’office`);
        assert.equal(await commercialEnBase(sans.id), null, `${quoi} : en base`);
        for (const choisi of ['COM2', 'AD-COM', 'SA-COM']) {
          const d = await creerDevis({ commercialId: comptes[choisi].id }, enTete);
          assert.deepEqual([d.commercialId, d.commercial], [comptes[choisi].id, resume(comptes[choisi])], `${quoi} choisit ${choisi} : réponse`);
          assert.equal(await commercialEnBase(d.id), comptes[choisi].id, `${quoi} choisit ${choisi} : en base`);
          assert.deepEqual(await journal(d.id), [], `${quoi} choisit ${choisi} : aucune entrée à la création`);
        }
      }
    });

    // Règle du lot : « un compte inactif ou non commercial : 400 » (COMMERCIAL_OR_FILTER, actif). Écarte : un contrôle d'existence
    // seul (compte désactivé ou directeur commercial admis) ; un administrateur non marqué « aussi commercial » admis ; un
    // contrôle à la seule création (la modification aussi) ; une valeur non textuelle lue comme « aucun ».
    test('compte désactivé, compte qui n’est pas commercial (directeur commercial, administrateur non marqué, technicien, super administrateur de secours), identifiant inconnu : 400 au message exact, sans écriture, à la création comme à la modification ; valeur qui n’est pas un texte : 400', async () => {
      const brouillon = await devisAvec(comptes.COM2);
      for (const [quoi, enTete] of qui(['AD', 'AT', 'CPT'])) {
        for (const [refuse, id] of [['commercial désactivé', comptes['COM-INACTIF'].id], ['directeur commercial', comptes.DC.id], ['administrateur non marqué', comptes.AD.id],
          ['technicien', comptes.TECH.id], ['super administrateur non marqué', comptes.SA.id], ['identifiant inconnu', randomUUID()]]) {
          await sansEcriture(() => poster({ commercialId: id }, enTete), 400, REFUS.inconnu, `${quoi}, création : ${refuse}`);
          await sansEcriture(() => modifier(brouillon.id, { commercialId: id }, enTete), 400, REFUS.inconnu, `${quoi}, modification : ${refuse}`);
        }
        for (const valeur of [42, true, { id: comptes.COM2.id }, [comptes.COM2.id]]) {
          await sansEcriture(() => poster({ commercialId: valeur }, enTete), 400, REFUS.invalide, `${quoi}, création : ${JSON.stringify(valeur)}`);
          await sansEcriture(() => modifier(brouillon.id, { commercialId: valeur }, enTete), 400, REFUS.invalide, `${quoi}, modification : ${JSON.stringify(valeur)}`);
        }
      }
      assert.equal(await commercialEnBase(brouillon.id), comptes.COM2.id, 'commercial du brouillon inchangé');
    });

    // Règle du lot (choix par défaut, à confirmer) : « une clé d'intégration qui envoie commercialId : 403 (création comme
    // modification) ». Écarte : une clé qui choisirait le commercial ; un refus limité à une valeur non vide ; une modification par
    // clé sans la clé `commercialId` qui retirerait le commercial (lu comme « aucun ») ou écrirait une entrée sans auteur.
    test('clé d’intégration devis:write : un commercialId dans le corps, même vide, est refusé en 403 à la création comme à la modification, sans écriture ; sans lui, la création ne porte aucun commercial et la modification garde le sien, sans entrée au journal', async () => {
      const brouillon = await devisAvec(comptes.COM2);
      for (const [nom, cle] of [['devis:write', cles.ecriture], ['devis:read + devis:write', cles.lectureEcriture]]) {
        for (const valeur of [comptes.COM.id, comptes.COM2.id, null, '']) {
          await sansEcriture(() => poster({ commercialId: valeur }, cle, '/api/v1'), 403, REFUS.cle, `clé ${nom}, création ${JSON.stringify(valeur)}`);
          await sansEcriture(() => modifier(brouillon.id, { commercialId: valeur }, cle, '/api/v1'), 403, REFUS.cle, `clé ${nom}, modification ${JSON.stringify(valeur)}`);
        }
      }
      const parCle = await creerDevis({}, cles.ecriture, '/api/v1');
      assert.equal(parCle.commercialId, null, 'création par clé : aucun commercial');
      assert.equal(await commercialEnBase(parCle.id), null);
      await modifie(() => modifier(brouillon.id, {}, cles.ecriture, '/api/v1'), 'modification par clé sans commercialId', brouillon.id, { journalise: false });
      assert.equal(await commercialEnBase(brouillon.id), comptes.COM2.id, 'commercial gardé');
    });

    // Q-I-13, choix par défaut du lot. Écarte : une modification par un commercial qui ne s'écrirait pas au journal ; une entrée à
    // son nom pour un changement fait par un autre ; avant et après inversés ; un nom relu au jour plutôt que figé à l'acte ; une
    // entrée qui emporterait d'autres champs du devis (égalité stricte des clés) ; un commercial qui ne pourrait pas se retirer.
    test('modification par un commercial : il se choisit sur un devis sans commercial puis se retire du sien ; chaque changement écrit une entrée CHANGEMENT_COMMERCIAL exacte, à son nom, lue par GET /api/devis/:id/journal-saisies ; seuls le devis, ses lignes et le journal sont écrits', async () => {
      const com = comptes.COM;
      const d = await devisAvec();
      const choix = await modifie(() => modifier(d.id, { commercialId: com.id }, com.auth), 'COM se choisit', d.id, { journalise: true });
      assert.deepEqual([choix.res.body.commercialId, choix.res.body.commercial], [com.id, resume(com)], 'réponse');
      assert.deepEqual(contenu(choix.entree), attendue(d.id, com, null, com), 'entrée : aucun → COM');
      const retrait = await modifie(() => modifier(d.id, { commercialId: null }, com.auth), 'COM se retire', d.id, { journalise: true });
      assert.equal(retrait.res.body.commercialId, null);
      assert.deepEqual(contenu(retrait.entree), attendue(d.id, com, com, null), 'entrée : COM → aucun');
      assert.equal(await commercialEnBase(d.id), null);
      // Lu par la route du journal, la plus récente d'abord, champs choisis seulement (journal.ts, ENTREE_JOURNAL_DEVIS).
      for (const [quoi, enTete] of qui(['COM', 'CT-DR', 'AD'])) {
        const lu = await ok(lireJournal(d.id, enTete));
        assert.deepEqual(lu.map(({ id: _id, createdAt: _date, ...reste }) => reste), [
          { action: 'CHANGEMENT_COMMERCIAL', auteurNom: com.name, avant: { commercialId: com.id, commercialNom: com.name }, apres: { commercialId: null, commercialNom: null }, motif: null },
          { action: 'CHANGEMENT_COMMERCIAL', auteurNom: com.name, avant: { commercialId: null, commercialNom: null }, apres: { commercialId: com.id, commercialNom: com.name }, motif: null },
        ], `${quoi} : journal lu`);
        assert.deepEqual(lu.map((e) => e.id), [retrait.entree.id, choix.entree.id], `${quoi} : ordre`);
      }
    });

    // Règle du lot (choix par défaut, à confirmer, « le plus restrictif ») : « il ne retire ni ne remplace le commercial qu'un
    // autre compte a choisi (403) ». Depuis le périmètre des devis d'un commercial (réponse de Nelson du 28-12-2026, « Non, ses
    // devis et ceux sans commercial » ; #1080, perimetre-devis-commercial.test.mjs), le devis d'un autre commercial n'est plus
    // modifiable du tout par un commercial : le renvoi à l'identique et l'omission de la clé, admis jusqu'ici, sont refusés au
    // message du périmètre, contrôlé avant la règle du choix (REFUS.dUnAutre, gardée en défense, n'est plus atteinte). Écarte : un
    // commercial qui se met à la place d'un autre, le retire ou modifie le reste de son devis ; un refus de tout envoi du formulaire
    // sur son propre devis (l'écran renvoie la valeur inchangée).
    test('modification par un commercial d’un devis qui porte le commercial choisi par un autre compte : refusée en 403 au message du périmètre des devis (#1080), sans écriture, qu’il retire, remplace, renvoie à l’identique ou omette le commercial ; sur son propre devis, le renvoyer à l’identique ou omettre la clé est admis, sans entrée au journal ; nommer un autre commercial sur un devis sans commercial ou sur le sien : 403 (règle d’I-1c)', async () => {
      const d = await devisAvec(comptes.COM2);
      for (const [quoi, corps] of [['se mettre à la place', { commercialId: comptes.COM.id }], ['retirer (null)', { commercialId: null }], ['retirer (vide)', { commercialId: '' }],
        ['un troisième', { commercialId: comptes['AD-COM'].id }], ['à l’identique', { commercialId: comptes.COM2.id }], ['sans la clé', {}]]) {
        await sansEcriture(() => modifier(d.id, corps, auth('COM')), 403, REFUS.perimetre, `COM, ${quoi}`);
      }
      assert.equal(await commercialEnBase(d.id), comptes.COM2.id, 'commercial inchangé');
      const sien = await devisAvec(comptes.COM);
      await modifie(() => modifier(sien.id, { commercialId: comptes.COM.id }, auth('COM')), 'COM renvoie son commercial à l’identique', sien.id, { journalise: false });
      await modifie(() => modifier(sien.id, {}, auth('COM')), 'COM modifie son devis sans la clé', sien.id, { journalise: false });
      const sans = await devisAvec();
      await sansEcriture(() => modifier(sans.id, { commercialId: comptes.COM2.id }, auth('COM')), 403, REFUS.luiMeme, 'COM choisit un autre sur un devis sans commercial');
      await sansEcriture(() => modifier(sien.id, { commercialId: comptes.COM2.id }, auth('COM')), 403, REFUS.luiMeme, 'COM se remplace par un autre');
    });

    // Q-I-13 : les autres comptes « choisissent tout commercial actif, jusqu'à la signature ». Écarte : un changement sans entrée ;
    // une entrée pour un envoi à l'identique ou sans la clé ; un nom relu au jour (renommage après coup).
    test('modification par chaque autre compte qui écrit les devis : remplacer, retirer, choisir ; une entrée exacte par changement effectif, aucune pour un envoi à l’identique ou sans la clé ; les noms sont figés à l’acte', async () => {
      for (const [quoi, enTete, auteur] of qui(AUTRES_ECRIVAINS)) {
        const d = await devisAvec(comptes.COM);
        const remplacement = await modifie(() => modifier(d.id, { commercialId: comptes['AD-COM'].id }, enTete), `${quoi} remplace`, d.id, { journalise: true });
        assert.deepEqual(contenu(remplacement.entree), attendue(d.id, auteur, comptes.COM, comptes['AD-COM']), `${quoi} : COM → AD-COM`);
        await modifie(() => modifier(d.id, { commercialId: comptes['AD-COM'].id }, enTete), `${quoi} à l’identique`, d.id, { journalise: false });
        await modifie(() => modifier(d.id, {}, enTete), `${quoi} sans la clé`, d.id, { journalise: false });
        const retrait = await modifie(() => modifier(d.id, { commercialId: '' }, enTete), `${quoi} retire`, d.id, { journalise: true });
        assert.deepEqual(contenu(retrait.entree), attendue(d.id, auteur, comptes['AD-COM'], null), `${quoi} : AD-COM → aucun`);
        const choix = await modifie(() => modifier(d.id, { commercialId: comptes.COM2.id }, enTete), `${quoi} choisit`, d.id, { journalise: true });
        assert.deepEqual(contenu(choix.entree), attendue(d.id, auteur, null, comptes.COM2), `${quoi} : aucun → COM2`);
      }
      // Noms figés à l'acte : un commercial renommé après coup garde, au journal, le nom qu'il portait.
      const renomme = await nouveauCommercial('COM-RENOMME');
      const d = await devisAvec(renomme);
      const [entree] = await journal(d.id);
      await prisma.user.update({ where: { id: renomme.id }, data: { name: `TEST Renommé ${suffixe()}` } });
      assert.deepEqual((await ok(lireJournal(d.id, SA())))[0].apres, { commercialId: renomme.id, commercialNom: renomme.name }, 'nom figé à l’acte');
      assert.deepEqual(contenu(entree), attendue(d.id, comptes.AD, null, renomme));
    });

    // Contrainte JournalSaisieChantier_devis_check étendue par la migration du lot : « commercial avant et après présents
    // (identifiant ou vide), différents, sans motif ». Écarte : une contrainte qui admettrait une entrée sans changement, avec
    // motif, ou sans commercialId ; une contrainte qui refuserait l'entrée conforme (avant vide) ; le changement de statut
    // altéré par l'extension.
    test('garde du journal en base (JournalSaisieChantier_devis_check) : une entrée CHANGEMENT_COMMERCIAL sans changement, avec motif, sans commercialId avant ou après, ou d’une valeur qui n’est ni un texte ni vide est refusée ; une entrée conforme est admise (transactions annulées) ; le changement de statut garde sa règle', async () => {
      const d = await devisAvec();
      const insertion = (action, avant, apres, motif = null) => [`INSERT INTO "JournalSaisieChantier" ("id", "devisId", "cible", "cibleId", "action", "auteurId", "auteurNom", "avant", "apres", "motif")
        VALUES ($1, $2, 'DEVIS', $2, $3, $4, 'TEST Auteur SQL', $5::jsonb, $6::jsonb, $7)`, [randomUUID(), d.id, action, comptes.SA.id, JSON.stringify(avant), JSON.stringify(apres), motif]];
      const a = comptes.COM.id; const b = comptes.COM2.id;
      for (const [quoi, avant, apres, motif] of [
        ['sans changement', { commercialId: a }, { commercialId: a }], ['vide des deux côtés', { commercialId: null }, { commercialId: null }],
        ['avec motif', { commercialId: null }, { commercialId: a }, 'TEST motif'], ['sans commercialId avant', {}, { commercialId: a }],
        ['sans commercialId après', { commercialId: a }, {}], ['identifiant numérique', { commercialId: 1 }, { commercialId: a }],
        ['statut à la place', { statut: 'BROUILLON' }, { statut: 'ENVOYE' }],
      ]) {
        const erreur = await essai([insertion('CHANGEMENT_COMMERCIAL', avant, apres, motif)]);
        assert.deepEqual([erreur?.code, erreur?.contrainte], ['23514', 'JournalSaisieChantier_devis_check'], `${quoi} : ${erreur?.message}`);
      }
      for (const [quoi, avant, apres] of [['aucun → commercial', { commercialId: null, commercialNom: null }, { commercialId: a, commercialNom: 'A' }],
        ['commercial → aucun', { commercialId: a }, { commercialId: null }], ['commercial → autre', { commercialId: a }, { commercialId: b }]]) {
        assert.equal(await essai([insertion('CHANGEMENT_COMMERCIAL', avant, apres)]), null, `${quoi} : admise`);
      }
      assert.equal(await essai([insertion('CHANGEMENT_STATUT', { statut: 'BROUILLON' }, { statut: 'ENVOYE' })]), null, 'changement de statut admis');
      const statutIdentique = await essai([insertion('CHANGEMENT_STATUT', { statut: 'ENVOYE' }, { statut: 'ENVOYE' })]);
      assert.equal(statutIdentique?.contrainte, 'JournalSaisieChantier_devis_check', 'changement de statut sans changement refusé');
      assert.deepEqual(await journal(d.id), [], 'rien de gardé');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Copie figée : révision, duplication, conversion.
    // ------------------------------------------------------------------------------------------------------------------

    // Règle du lot : « révision : copie le commercial » (« même désactivé depuis : il se change sur la révision brouillon »,
    // routes.ts). Depuis le périmètre des devis d'un commercial (#1080), un commercial ne révise plus le devis d'un autre (403) :
    // la copie (et non le commercial auteur) se prouve alors sur un devis signé sans commercial, réglage désactivé le temps de sa
    // signature. Écarte : une révision sans commercial, ou qui prendrait le commercial auteur ; une révision qui se signerait avec
    // un commercial désactivé ; une entrée de journal à la création de la révision.
    test('révision d’un devis signé : la révision brouillon reprend son commercial (aucun pour un devis signé sans commercial, et non le commercial qui révise), même désactivé depuis ; un commercial ne révise pas le devis d’un autre (403, #1080) ; elle ne se signe pas tant qu’il l’est (409, sans écriture) ; un commercial ne le change pas, l’administration le remplace (entrée au journal de la révision), puis la révision se signe', async () => {
      const partant = await nouveauCommercial('COM-REVISION');
      const signe = await devisSigne(partant);
      await sansEcriture(() => reviser(signe.id, auth('COM')), 403, REFUS.perimetre, 'un commercial ne révise pas le devis d’un autre');
      const actif = await ok(reviser(signe.id, partant.auth), 201);
      assert.deepEqual([actif.version, actif.commercialId, actif.commercial], [2, partant.id, resume(partant)], 'révision par son commercial : même commercial');
      assert.deepEqual(await journal(actif.id), [], 'aucune entrée à la création de la révision');
      const sansCommercial = await devisAvec();
      await reglerObligatoire(false);
      try { await ok(signer(sansCommercial.id), 201); } finally { await reglerObligatoire(true); }
      const copie = await ok(reviser(sansCommercial.id, auth('COM')), 201);
      assert.deepEqual([copie.version, copie.commercialId, copie.commercial], [2, null, null], 'révision par un commercial d’un devis signé sans commercial : aucun (et non le commercial auteur)');

      const signe2 = await devisSigne(partant);
      await desactiver(partant);
      const revision = await ok(reviser(signe2.id, auth('AT')), 201);
      assert.equal(revision.commercialId, partant.id, 'commercial désactivé copié');
      assert.equal(await commercialEnBase(revision.id), partant.id);
      await sansEcriture(() => signer(revision.id), 409, REFUS.signatureInactif, 'révision au commercial désactivé');
      await sansEcriture(() => modifier(revision.id, { commercialId: comptes.COM.id }, auth('COM')), 403, REFUS.perimetre, 'un commercial ne remplace pas le commercial copié');
      const remplacement = await modifie(() => modifier(revision.id, { commercialId: comptes.COM2.id }, auth('AC')), 'AC remplace le commercial désactivé', revision.id, { journalise: true });
      assert.deepEqual(contenu(remplacement.entree), attendue(revision.id, comptes.AC, partant, comptes.COM2));
      await ok(signer(revision.id), 201);
      assert.equal(await commercialEnBase(signe2.id), partant.id, 'la version signée garde le sien');
      await reactiver(partant);
    });

    // Règle du lot (choix par défaut, à confirmer) : « duplication : le compte commercial auteur, sinon celui du devis copié s'il est
    // encore commercial actif, sinon aucun ». Écarte : un duplicata qui garderait toujours le commercial copié (même désactivé, ou
    // celui d'un autre quand un commercial duplique) ; un duplicata sans commercial quand le copié est encore actif ; le commercial
    // auteur donné à un administrateur « aussi commercial » (seul le type COMMERCIAL l'est, comme à la création) ; une entrée au
    // journal.
    test('duplication (nouvelle affaire) : un commercial qui duplique devient le commercial du duplicata ; sinon le duplicata garde le commercial du devis copié s’il est encore commercial actif, et n’en porte aucun s’il est désactivé ou n’est plus commercial ; aucune entrée au journal', async () => {
      const source = await devisAvec(comptes.COM2);
      const parCommercial = await ok(dupliquer(source.id, auth('COM')), 201);
      assert.deepEqual([parCommercial.commercialId, parCommercial.commercial], [comptes.COM.id, resume(comptes.COM)], 'commercial auteur');
      const sansCommercial = await ok(dupliquer((await devisAvec()).id, auth('COM')), 201);
      assert.equal(sansCommercial.commercialId, comptes.COM.id, 'commercial auteur, même depuis un devis sans commercial');
      for (const quoi of ['AD', 'AD-COM', 'AT', 'CPT']) {
        const copie = await ok(dupliquer(source.id, auth(quoi)), 201);
        assert.deepEqual([copie.commercialId, copie.commercial], [comptes.COM2.id, resume(comptes.COM2)], `${quoi} : commercial du devis copié, encore actif`);
        assert.deepEqual(await journal(copie.id), [], `${quoi} : aucune entrée`);
      }
      assert.equal((await ok(dupliquer((await devisAvec()).id, auth('AD')), 201)).commercialId, null, 'devis copié sans commercial : aucun');

      const desactive = await nouveauCommercial('COM-DUPLICATA');
      const sourceDesactive = await devisAvec(desactive);
      await desactiver(desactive);
      const copieDesactive = await ok(dupliquer(sourceDesactive.id, auth('AD')), 201);
      assert.deepEqual([copieDesactive.commercialId, copieDesactive.commercial], [null, null], 'commercial du devis copié désactivé : aucun');
      assert.equal(await commercialEnBase(copieDesactive.id), null);
      assert.equal(await commercialEnBase(sourceDesactive.id), desactive.id, 'le devis copié garde le sien');

      const plusCommercial = await nouveauCommercial('ADCOM-DUPLICATA', 'ADMIN');
      const sourceAdmin = await devisAvec(plusCommercial);
      await ok(appeler('patch', `/api/users/${plusCommercial.id}/est-commercial`, { estCommercial: false }, SA()));
      assert.equal((await ok(dupliquer(sourceAdmin.id, auth('DIR')), 201)).commercialId, null, 'commercial du devis copié qui n’est plus commercial : aucun');
      await reactiver(desactive);
    });

    // Règle du lot : « conversion en chantier : commercial du chantier = choix de l'administration ou de l'assistante technique à
    // l'ouverture s'il est envoyé, sinon celui du devis (même désactivé depuis) ». Écarte : un chantier sans commercial (comportement
    // d'avant le lot pour une conversion sans choix) ; le devis qui l'emporterait sur le choix fait à l'ouverture ; un commercial
    // désactivé écarté à la conversion ; une clé ou un commercial qui convertit et perd le commercial du devis. Depuis le périmètre
    // des devis d'un commercial (#1080), un commercial ne convertit plus le devis d'un autre (403) : qu'il ne donne pas son nom au
    // chantier se prouve sur un devis signé sans commercial (réglage désactivé le temps de sa signature).
    test('conversion en chantier : le chantier reprend le commercial du devis (même désactivé depuis la signature), sans choix ; le choix de l’administration ou de l’assistante technique à l’ouverture l’emporte ; un commercial qui convertit son devis, ou une clé d’intégration sans choix, donne celui du devis ; un commercial qui convertit un devis signé sans commercial n’y met pas le sien ; il ne convertit pas le devis d’un autre (403, #1080)', async () => {
      const chantierDe = async (devisId) => {
        const [conversion] = await prisma.devisConversion.findMany({ where: { devisId, cibleType: 'CHANTIER' } });
        return prisma.chantier.findUniqueOrThrow({ where: { id: conversion.cibleId } });
      };
      for (const [quoi, enTete, porte] of [['AD', auth('AD'), '/api'], ['COM2, son devis', auth('COM2'), '/api'], ['clé devis:write', cles.ecriture, '/api/v1']]) {
        const signe = await devisSigne(comptes.COM2);
        await ok(convertir(signe.id, {}, enTete, porte), 201);
        assert.equal((await chantierDe(signe.id)).commercialId, comptes.COM2.id, `${quoi} sans choix : commercial du devis`);
      }
      const dUnAutre = await devisSigne(comptes.COM2);
      await sansEcriture(() => convertir(dUnAutre.id, {}, auth('COM')), 403, REFUS.perimetre, 'un commercial ne convertit pas le devis d’un autre');
      const sansCommercial = await devisAvec();
      await reglerObligatoire(false);
      try { await ok(signer(sansCommercial.id), 201); } finally { await reglerObligatoire(true); }
      await ok(convertir(sansCommercial.id, {}, auth('COM')), 201);
      assert.equal((await chantierDe(sansCommercial.id)).commercialId, null, 'devis signé sans commercial converti par un commercial : aucun (et non lui)');
      for (const [quoi, cle] of [['AD', 'AD'], ['AT', 'AT'], ['SA', 'SA']]) {
        const signe = await devisSigne(comptes.COM2);
        await ok(convertir(signe.id, { commercialId: comptes['AD-COM'].id }, auth(cle)), 201);
        assert.equal((await chantierDe(signe.id)).commercialId, comptes['AD-COM'].id, `${quoi} choisit à l’ouverture : son choix l’emporte`);
        assert.equal(await commercialEnBase(signe.id), comptes.COM2.id, `${quoi} : le devis signé garde le sien`);
      }
      const signe = await devisSigne(comptes.COM2);
      await sansEcriture(() => convertir(signe.id, { commercialId: comptes.COM.id }, auth('COM')), 403, REFUS.ouverture, 'un commercial ne choisit pas à l’ouverture');
      const partant = await nouveauCommercial('COM-CONVERSION');
      const signeDesactive = await devisSigne(partant);
      await desactiver(partant);
      await ok(convertir(signeDesactive.id, {}, auth('AD')), 201);
      assert.equal((await chantierDe(signeDesactive.id)).commercialId, partant.id, 'commercial désactivé depuis la signature : repris tel quel');
      await reactiver(partant);
    });

    // Proposé par le controleur-coherence (#1087, R1) : la liste des devis à convertir de l'Administration rend le commercial du
    // devis, pour le proposer d'office à l'ouverture du chantier.
    test('ouverture depuis l’Administration : GET /api/devis/a-convertir rend le commercial du devis { id, name }, null sans commercial', async () => {
      const avec = await devisSigne(comptes.COM2);
      const sans = await devisSigne(null).catch(() => null);
      const liste = await ok(appeler('get', '/api/devis/a-convertir', undefined, auth('AD')));
      const ligneAvec = liste.find((d) => d.id === avec.id);
      assert.ok(ligneAvec, 'devis signé avec commercial proposé à l’ouverture');
      assert.deepEqual(ligneAvec.commercial, resume(comptes.COM2));
      if (sans) assert.equal(liste.find((d) => d.id === sans.id)?.commercial ?? null, null);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Signature (I-1c, « Oui, obligatoire pour signer »).
    // ------------------------------------------------------------------------------------------------------------------

    // I-1c : « pas de signature sans commercial ; une assistante devra parfois le choisir avant la signature ». Écarte : une
    // signature admise sans commercial (comportement d'avant le lot) ; un refus qui écrirait la signature, le statut ou le journal
    // avant d'échouer ; un refus limité à certains comptes ; un refus qui persisterait une fois le commercial choisi.
    test('signature refusée sans commercial (409, message exact, sans écriture) tant que le réglage est activé et qu’un commercial actif existe, pour chaque compte qui signe ; admise une fois le commercial choisi par une assistante, avec le commercial figé dans le devis signé', async () => {
      const d = await devisAvec();
      for (const [quoi, enTete] of qui(ECRIVENT)) {
        await sansEcriture(() => signer(d.id, enTete), 409, REFUS.signatureSans, `${quoi} signe un devis sans commercial`);
      }
      await ok(appeler('put', `/api/devis/${d.id}/statut`, { statut: 'ENVOYE' }, SA()));
      await sansEcriture(() => signer(d.id, auth('AC')), 409, REFUS.signatureSans, 'devis envoyé sans commercial');
      await ok(modifier(d.id, { commercialId: comptes.COM.id }, auth('AC')));
      const signature = await ok(signer(d.id, auth('AC')), 201);
      assert.equal(signature.enregistreParId, comptes.AC.id, 'signature enregistrée par l’assistante commerciale');
      assert.equal((await prisma.devisSignature.findUniqueOrThrow({ where: { devisId: d.id } })).id, signature.id, 'signature du devis');
      const signe = await relire(d.id);
      assert.deepEqual([signe.statut, signe.commercialId], ['ACCEPTE', comptes.COM.id], 'devis signé, accepté, avec son commercial');
    });

    // Règle du lot (choix par défaut, à confirmer) : refus « quand le réglage […] est activé ET qu'un commercial actif existe » ;
    // commercial actif au sens de COMMERCIAL_OR_FILTER. Écarte : une exigence qui bloquerait toutes les signatures d'une société
    // sans commercial ; une exemption qui ignorerait l'administrateur « aussi commercial » actif ; un directeur commercial compté
    // comme commercial ; un commercial désactivé compté comme actif.
    test('signature sans commercial admise quand aucun commercial actif n’existe (commerciaux désactivés, administrateur qui n’est plus « aussi commercial ») ; un seul administrateur « aussi commercial » actif suffit à l’exiger ; un directeur commercial ou un commercial désactivé ne compte pas', async () => {
      const desactives = (await sql.query(`UPDATE "User" SET "actif" = false WHERE "actif" AND "role" = 'COMMERCIAL' RETURNING "id"`)).rows.map((r) => r.id);
      const ecartes = [];
      try {
        assert.ok(desactives.length >= 2, 'commerciaux du fichier désactivés');
        const actifs = (await sql.query(`SELECT "id" FROM "User" WHERE ${SQL_COMMERCIAL_ACTIF}`)).rows.map((r) => r.id).sort();
        assert.ok(actifs.includes(comptes['AD-COM'].id), 'l’administrateur « aussi commercial » reste actif');
        const d1 = await devisAvec();
        await sansEcriture(() => signer(d1.id), 409, REFUS.signatureSans, 'administrateurs « aussi commercial » actifs seulement : exigé');
        // Les « aussi commercial » ne le sont plus : il ne reste que des comptes désactivés ou qui ne sont pas commerciaux (DC).
        ecartes.push(...(await sql.query(`UPDATE "User" SET "estCommercial" = false WHERE "actif" AND "estCommercial" RETURNING "id"`)).rows.map((r) => r.id));
        assert.equal((await sql.query(`SELECT count(*)::int AS n FROM "User" WHERE ${SQL_COMMERCIAL_ACTIF}`)).rows[0].n, 0, 'aucun commercial actif');
        assert.ok((await prisma.user.count({ where: { role: 'DIRECTEUR_COMMERCIAL', actif: true } })) > 0, 'un directeur commercial actif existe');
        await ok(signer(d1.id), 201);
        assert.equal(await commercialEnBase(d1.id), null, 'signé sans commercial');
        // La garde en base fait la même exemption (insertion directe, annulée).
        assert.equal(await essai([await insertionSignature((await devisAvec()).id)]), null, 'garde en base : admise sans commercial actif');
      } finally {
        if (ecartes.length) await sql.query(`UPDATE "User" SET "estCommercial" = true WHERE "id" = ANY($1::text[])`, [ecartes]);
        await sql.query(`UPDATE "User" SET "actif" = true WHERE "id" = ANY($1::text[])`, [desactives]);
      }
      const apres = await devisAvec();
      await sansEcriture(() => signer(apres.id), 409, REFUS.signatureSans, 'commerciaux réactivés : de nouveau exigé');
    });

    // I-1c, lecture retenue : « désactivé, le commercial du devis est facultatif ». Écarte : un réglage sans effet sur la signature,
    // ou lu une seule fois au démarrage (le changement prend effet à l'appel suivant) ; une garde en base qui ignorerait le réglage.
    test('réglage désactivé par le super administrateur : signature sans commercial admise (et garde en base sans effet) ; réactivé : de nouveau refusée', async () => {
      await reglerObligatoire(false);
      try {
        assert.deepEqual(await reglageEnBase(), [false]);
        const d = await devisAvec();
        await ok(signer(d.id, auth('AT')), 201);
        assert.equal(await commercialEnBase(d.id), null, 'signé sans commercial');
        assert.equal(await essai([await insertionSignature((await devisAvec()).id)]), null, 'garde en base : admise, réglage désactivé');
      } finally {
        await reglerObligatoire(true);
      }
      assert.deepEqual(await reglageEnBase(), [true]);
      const apres = await devisAvec();
      await sansEcriture(() => signer(apres.id, auth('AT')), 409, REFUS.signatureSans, 'réglage réactivé');
    });

    // Règle du lot : « refusée si le commercial choisi est désactivé ou n'est plus commercial ». Écarte : un contrôle de présence
    // seule (commercialId non nul) ; un contrôle d'activité qui oublierait le changement de type ou la marque « aussi commercial ».
    test('commercial désactivé, ou qui n’est plus commercial, entre le choix et la signature : signature refusée (409, message exact, sans écriture) ; réactivé, la signature passe', async () => {
      const partant = await nouveauCommercial('COM-SIGNATURE');
      const d = await devisAvec(partant);
      await desactiver(partant);
      await sansEcriture(() => signer(d.id), 409, REFUS.signatureInactif, 'commercial désactivé');
      await reactiver(partant);
      await ok(signer(d.id), 201);

      const admin = await nouveauCommercial('ADCOM-SIGNATURE', 'ADMIN');
      const d2 = await devisAvec(admin);
      await ok(appeler('patch', `/api/users/${admin.id}/est-commercial`, { estCommercial: false }, SA()));
      await sansEcriture(() => signer(d2.id), 409, REFUS.signatureInactif, 'administrateur qui n’est plus « aussi commercial »');

      const change = await nouveauCommercial('COM-TYPE-CHANGE');
      const d3 = await devisAvec(change);
      await prisma.user.update({ where: { id: change.id }, data: { role: 'CONDUCTEUR_TRAVAUX' } });
      await sansEcriture(() => signer(d3.id), 409, REFUS.signatureInactif, 'commercial passé conducteur de travaux');
    });

    // Garde en base exiger_commercial_devis_signe (migration du lot) : « même condition, sans le cas « inactif » ». Écarte : une
    // garde absente (insertion directe admise sans commercial) ; une garde qui refuserait un commercial désactivé (le serveur seul le
    // refuse) ; une garde qui ne lirait pas le réglage. Les cas sans commercial actif et réglage désactivé sont dans leurs tests.
    test('garde en base exiger_commercial_devis_signe (insertion SQL directe dans DevisSignature) : refusée sans commercial, réglage activé, dès qu’un commercial actif existe ; admise avec un commercial, même désactivé (transactions annulées)', async () => {
      const sans = await devisAvec();
      const refus = await essai([await insertionSignature(sans.id)]);
      assert.deepEqual([refus?.code, refus?.message], ['P0001', BASE.garde], 'sans commercial : refusée');
      assert.equal(await essai([await insertionSignature((await devisAvec(comptes.COM2)).id)]), null, 'avec un commercial actif : admise');
      const desactive = await devisAvec(comptes.COM2);
      assert.equal(await essai([['UPDATE "User" SET "actif" = false WHERE "id" = $1', [comptes.COM2.id]], await insertionSignature(desactive.id)]), null, 'avec un commercial désactivé : admise par la base');
      assert.equal(await prisma.devisSignature.count({ where: { devisId: { in: [sans.id, desactive.id] } } }), 0, 'rien de gardé');
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: comptes.COM2.id } })).actif, true, 'commercial resté actif');
    });

    // Règle du lot : réglage « activé par défaut, ligne absente comprise » (lireReglages, exigerCommercialSignature, COALESCE de la
    // garde). Écarte : une ligne absente lue comme un réglage désactivé (`?? false`, COALESCE false).
    test('ligne des réglages de rémunération absente : le réglage est lu activé (GET /api/plans-commerciaux), la signature sans commercial refusée et la garde en base aussi', async () => {
      const [ligneAvant] = (await sql.query(`SELECT * FROM "ParametresRemuneration" WHERE "id" = 'singleton'`)).rows;
      assert.ok(ligneAvant, 'ligne posée par la migration');
      const d = await devisAvec();
      const garde = await essai([[`DELETE FROM "ParametresRemuneration" WHERE "id" = 'singleton'`], await insertionSignature(d.id)]);
      assert.deepEqual([garde?.code, garde?.message], ['P0001', BASE.garde], 'garde en base, ligne absente');
      await sql.query(`DELETE FROM "ParametresRemuneration" WHERE "id" = 'singleton'`);
      try {
        assert.equal((await ok(appeler('get', '/api/plans-commerciaux', undefined, SA()))).reglages.commercialObligatoireDevis, true, 'lu activé');
        const res = await signer(d.id);
        assert.deepEqual([res.status, res.body?.error], [409, REFUS.signatureSans], 'signature refusée');
        assert.equal(await prisma.devisSignature.count({ where: { devisId: d.id } }), 0);
      } finally {
        const colonnes = Object.keys(ligneAvant);
        await sql.query(`INSERT INTO "ParametresRemuneration" (${colonnes.map((c) => `"${c}"`).join(', ')}) VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')})
          ON CONFLICT ("id") DO NOTHING`, colonnes.map((c) => (ligneAvant[c] !== null && typeof ligneAvant[c] === 'object' && !(ligneAvant[c] instanceof Date) ? JSON.stringify(ligneAvant[c]) : ligneAvant[c])));
      }
      assert.deepEqual(await reglageEnBase(), [true], 'ligne rétablie');
    });

    // Règle du lot : « commercial figé avec le devis signé (figer_contenu_devis_signe, message nouveau) ». Écarte : un commercial qui
    // resterait modifiable après la signature (en base comme par l'API) ; une garde qui admettrait le retrait (vers NULL).
    test('commercial figé avec le devis signé : modification par l’API refusée (409, sans écriture), mise à jour SQL directe du commercial refusée par figer_contenu_devis_signe au message exact, y compris vers aucun ; la désactivation du commercial ne touche pas le devis', async () => {
      const signe = await devisSigne(comptes.COM);
      for (const [quoi, enTete] of qui(['AD', 'COM', 'AC'])) {
        await sansEcriture(() => modifier(signe.id, { commercialId: comptes.COM2.id }, enTete), 409, REFUS.devisSigne, `${quoi} change le commercial du devis signé`);
      }
      for (const [quoi, valeur] of [['vers un autre commercial', comptes.COM2.id], ['vers aucun', null]]) {
        const erreur = await essai([['UPDATE "Devis" SET "commercialId" = $1 WHERE "id" = $2', [valeur, signe.id]]]);
        assert.deepEqual([erreur?.code, erreur?.message], ['P0001', BASE.fige], `SQL direct ${quoi}`);
      }
      const sansCommercial = await devisAvec();
      await reglerObligatoire(false);
      try { await ok(signer(sansCommercial.id), 201); } finally { await reglerObligatoire(true); }
      const ajout = await essai([['UPDATE "Devis" SET "commercialId" = $1 WHERE "id" = $2', [comptes.COM.id, sansCommercial.id]]]);
      assert.deepEqual([ajout?.code, ajout?.message], ['P0001', BASE.fige], 'SQL direct : un commercial ajouté après la signature');
      assert.equal(await commercialEnBase(signe.id), comptes.COM.id, 'commercial inchangé');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Réglage, lecture, suppression d'un compte.
    // ------------------------------------------------------------------------------------------------------------------

    // Règle du lot : « PUT /api/plans-commerciaux/reglages accepte commercialObligatoireDevis (booléen, facultatif ; absent,
    // inchangé ; autre type : 400), super administrateur seul, journal REMUNERATION ». Écarte : un réglage effacé par un corps qui
    // l'omet ; une chaîne « false » lue comme vraie ou fausse ; un changement sans entrée, ou une entrée pour un enregistrement
    // inchangé ; un administrateur ou un directeur qui le changerait.
    test('réglage (PUT /api/plans-commerciaux/reglages) : super administrateur seul ; booléen facultatif (absent : inchangé ; autre type : 400 sans écriture) ; chaque changement journalisé REMUNERATION avec avant et après, aucun pour un enregistrement inchangé ; 403 aux autres comptes, 401 sans session ou par clé', async () => {
      const idsJournal = async () => new Set((await sql.query('SELECT "id" FROM "JournalAdministration"')).rows.map((r) => r.id));
      const nouvelles = async (avant) => (await sql.query(`SELECT "id", "domaine", "type", "action", "cibleId", "cibleLibelle", "avant", "apres", "detail", "auteurId", "concerneSuperAdmin" FROM "JournalAdministration" ORDER BY "createdAt", "id"`)).rows
        .filter((e) => !avant.has(e.id)).map(({ id: _id, ...reste }) => reste);
      const base = { domaine: 'REGLAGES', type: 'REMUNERATION', action: 'MODIFICATION', cibleId: null, cibleLibelle: null, detail: null, auteurId: comptes.SA.id, concerneSuperAdmin: false };
      const vide = { faitGenerateur: null, jourCoupure: null };
      let avant = await idsJournal();
      assert.deepEqual(await ok(regler({ ...vide, commercialObligatoireDevis: false })), { ...vide, commercialObligatoireDevis: false }, 'désactivé');
      assert.deepEqual(await reglageEnBase(), [false]);
      assert.deepEqual(await ok(regler(vide)), { ...vide, commercialObligatoireDevis: false }, 'absent : inchangé');
      assert.deepEqual(await ok(regler({ ...vide, commercialObligatoireDevis: false })), { ...vide, commercialObligatoireDevis: false }, 'à l’identique');
      assert.deepEqual(await ok(regler({ faitGenerateur: 'COMMANDE', jourCoupure: 20 })), { faitGenerateur: 'COMMANDE', jourCoupure: 20, commercialObligatoireDevis: false }, 'autres réglages seuls : inchangé');
      assert.deepEqual(await ok(regler({ faitGenerateur: 'COMMANDE', jourCoupure: 20, commercialObligatoireDevis: true })), { faitGenerateur: 'COMMANDE', jourCoupure: 20, commercialObligatoireDevis: true }, 'réactivé');
      assert.deepEqual(await nouvelles(avant), [
        { ...base, avant: { commercialObligatoireDevis: true }, apres: { commercialObligatoireDevis: false } },
        { ...base, avant: { commissionFaitGenerateur: null, commissionJourCoupure: null }, apres: { commissionFaitGenerateur: 'COMMANDE', commissionJourCoupure: 20 } },
        { ...base, avant: { commercialObligatoireDevis: false }, apres: { commercialObligatoireDevis: true } },
      ], 'une entrée par changement effectif, des seuls champs changés');
      for (const valeur of ['false', 'true', 'oui', 0, 1, null, [], {}]) {
        await sansEcriture(() => regler({ ...vide, commercialObligatoireDevis: valeur }), 400, REFUS.reglage, `valeur ${JSON.stringify(valeur)}`);
      }
      await sansEcriture(() => regler({ commercialObligatoireDevis: false }), 400, REFUS.reglagesIncomplets, 'seul, sans les deux autres réglages');
      for (const [quoi, enTete] of qui(['AD', 'AD-COM', 'DIR', 'AT', 'COM', 'DC', 'AC', 'CPT'])) {
        await sansEcriture(() => regler({ ...vide, commercialObligatoireDevis: false }, enTete), 403, REFUS.superAdmin, quoi);
      }
      await sansEcriture(() => regler({ ...vide, commercialObligatoireDevis: false }, null), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => regler({ ...vide, commercialObligatoireDevis: false }, cles.ecriture), 401, REFUS.session, 'clé d’intégration');
      avant = await idsJournal();
      await ok(regler(vide));
      assert.deepEqual((await nouvelles(avant)).map((e) => [e.avant, e.apres]), [[{ commissionFaitGenerateur: 'COMMANDE', commissionJourCoupure: 20 }, { commissionFaitGenerateur: null, commissionJourCoupure: null }]]);
      assert.deepEqual(await reglageEnBase(), [true], 'réglage laissé activé');
      for (const [quoi, enTete] of qui(['SA', 'AD', 'DIR'])) {
        assert.deepEqual((await ok(appeler('get', '/api/plans-commerciaux', undefined, enTete))).reglages, { ...vide, commercialObligatoireDevis: true }, `${quoi} : GET`);
      }
    });

    // Règle du lot : « GET /api/devis expose commercialId et commercial { id, name } à tout lecteur des devis (clés devis:read
    // comprises) ». Écarte : un commercial masqué à une clé ou à un lecteur qui n'écrit pas ; d'autres champs du compte exposés
    // (rôle, adresse, activité) ; un commercial désactivé effacé de la lecture.
    test('lecture : GET /api/devis (sessions qui lisent les devis) et GET /api/v1/devis (clés devis:read) exposent commercialId et commercial { id, name } seulement, null sans commercial, et le commercial désactivé depuis', async () => {
      const partant = await nouveauCommercial('COM-LECTURE');
      const avec = await devisAvec(comptes.COM2);
      const sans = await devisAvec();
      const desactive = await devisAvec(partant);
      await desactiver(partant);
      for (const [quoi, enTete, porte] of [['SA', SA(), '/api'], ['COM', auth('COM'), '/api'], ['CT-DR', auth('CT-DR'), '/api'], ['AC', auth('AC'), '/api'],
        ['clé devis:read', cles.lecture, '/api/v1'], ['clé devis:read + devis:write', cles.lectureEcriture, '/api/v1']]) {
        const liste = await ok(appeler('get', `${porte}/devis`, undefined, enTete));
        const trouve = (id) => liste.find((d) => d.id === id);
        assert.deepEqual([trouve(avec.id).commercialId, trouve(avec.id).commercial], [comptes.COM2.id, resume(comptes.COM2)], `${quoi} : devis avec commercial`);
        assert.deepEqual(Object.keys(trouve(avec.id).commercial).sort(), ['id', 'name'], `${quoi} : seuls l’identifiant et le nom`);
        assert.deepEqual([trouve(sans.id).commercialId, trouve(sans.id).commercial], [null, null], `${quoi} : devis sans commercial`);
        assert.deepEqual([trouve(desactive.id).commercialId, trouve(desactive.id).commercial], [partant.id, resume(partant)], `${quoi} : commercial désactivé depuis`);
      }
      await reactiver(partant);
    });

    // Migration du lot : « RESTRICT : un commercial nommé sur un devis ne se supprime plus (#729) », il se désactive. Écarte : une
    // suppression admise (clé CASCADE ou SET NULL, devis privé de son commercial) ; un refus brut de la base (500) au lieu du refus
    // nommé des données tracées, que DELETE /api/users/:id rend pour les autres clés RESTRICT (comptes.ts, décompte des données
    // tracées ; test T2 d'api.test.mjs) ; une écriture partielle (journal de suppression, chantiers retirés) avant le refus.
    test('suppression d’un compte nommé commercial d’un devis : DELETE /api/users/:id refusé (409, données tracées, sans écriture) ; DELETE FROM "User" direct refusé par la clé RESTRICT Devis_commercialId_fkey ; témoin : retiré du devis, le compte se supprime', async () => {
      const nomme = await nouveauCommercial('COM-SUPPRESSION');
      const d = await devisAvec(nomme);
      await sansEcriture(() => appeler('delete', `/api/users/${nomme.id}`, undefined, auth('AD')), 409, REFUS.tracees, 'suppression par l’administrateur');
      const erreur = await essai([['DELETE FROM "User" WHERE "id" = $1', [nomme.id]]]);
      assert.deepEqual([erreur?.code, erreur?.contrainte], ['23503', 'Devis_commercialId_fkey'], `SQL direct : ${erreur?.message}`);
      assert.equal(await commercialEnBase(d.id), nomme.id, 'devis intact');
      await ok(modifier(d.id, { commercialId: null }, auth('AD')));
      assert.deepEqual(await ok(appeler('delete', `/api/users/${nomme.id}`, undefined, auth('AD'))), { success: true }, 'témoin : retiré du devis, le compte se supprime');
      assert.equal(await prisma.user.count({ where: { id: nomme.id } }), 0);
    });
  });
}
