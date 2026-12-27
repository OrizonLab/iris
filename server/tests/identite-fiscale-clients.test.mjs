// Lot FE-1c : identité fiscale des clients et des sites (cadrage FE-1, version 2 du 05-12-2026, section 2, « FE-1c » :
// périmètre, modèle de données, routes et droits, journalisation, « Prêt à facturer », critères observables 1 à 5 et
// « Tests », dont T1 et T3 ; section 3, « Contrôles de format » ; section 4, choix par défaut 11, 12, 13, 15, 16 et 17 ;
// section 5, « Tests à reprendre » et « SIRET vide »). Contrat commun au code et aux tests du 05-12-2026 : noms des colonnes
// et des contraintes, messages exacts, journal, « Prêt à facturer ».
//
// Périmètre, ordre de Nelson du 05-12-2026 (13:51:13 UTC), mot pour mot : « Périmètre : la fiche FE-1 de
// docs/FACTURATION-ELECTRONIQUE-CIBLE.md, sans ajout. » Fiche FE-1, ligne 446 : « Clients : type de client (N-09 [...] :
// B2B France, B2B UE, B2B hors UE, particulier, entité publique [...] sixième type « Association » [...] confirmé par
// Nelson, « 3. Oui »), SIRET facultatif, TVA contrôlée, code pays ISO 3166-1 des sites, adresse électronique de facturation
// (BT-49). » Lignes 452-453 : « code pays d'un site : FR par défaut, ce qui reprend la valeur actuelle « France » » ; « type de
// client : B2B France pour un client avec SIREN, particulier pour un client « Pas de SIRET », ce qui reprend le comportement
// actuel ». Ligne 455 : « chaque changement est journalisé ».
//
// Questions Q1 et Q4, sans réponse au lot FE-1c (qui livrait Q1 = C, « SIREN exigé pour tout type sauf « Particulier » », et Q4
// « la fiche à la lettre »), tranchées par Nelson le 13-12-2026 et livrées par le lot FE-2d-2 (cadrage FE-2d-2 v2, § 1, § 2.1,
// § 2.3, critères 1 et 4, § 8 N8 et N9) ; les tests qui figeaient l'ancienne règle sont adaptés :
//  - Q1 A : « SIREN exigé pour « B2B France » et « Entité publique », interdit pour « Particulier », facultatif pour les autres
//    types, à la signature d'un devis comme à l'émission d'une facture » (libellé du SIREN manquant : « SIREN (exigé pour un
//    client « B2B France » ou « Entité publique ») ») ; « Prêt à facturer » ne compte plus que ces deux types sans SIREN ;
//  - Q4 A (3) et (4) : une TVA française suppose le SIREN et ses 9 derniers chiffres sont le SIREN (REFUS_TVA_SANS_SIREN,
//    REFUS_TVA_AUTRE_SIREN, sur l'état final, la TVA entrant dans CHAMPS_ETAT_FINAL) ; pas de TVA pour un particulier
//    (REFUS_PARTICULIER_TVA), contrôle de l'API seule ; ni clé de TVA française, ni Q4 (5) et (6). Données d'avant le lot : ni
//    corrigées ni refusées à l'émission, revalidées à la prochaine modification qui les envoie (cadrage, § 3).
// Choix par défaut, à confirmer (cadrage, section 4) : 11 (`sansSiret` retiré, son envoi refusé en 400, les clients sans
// SIREN non particuliers transposés en « B2B France ») ; 12 (`pays` d'un site dérivé de `codePays`, pays libre ou incohérent
// refusé) ; 13 (changements journalisés, une clé ne les modifie pas) ; 15 (`B2B_FRANCE` pour un client créé sans type) ; 16
// (champs nouveaux lus par clients:read) ; 17 (« Prêt à facturer » limité au SIREN selon la règle en vigueur et à l'adresse
// BT-49 des clients « B2B France »). Sites existants : `codePays = 'FR'` et `pays = 'France'` (contrat, choix par défaut).
// Lot FE-2a-1 (réponse Q13 A de Nelson du 06-12-2026 ; option posée : « les retirer. Le code pays devient la seule source, et
// les documents impriment le nom du pays tiré de la liste. ») : la colonne `pays` d'un site est retirée et tout corps qui
// porte `pays` est refusé (REFUS_PAYS_SITE) ; les tests du choix 12 qui portaient sur le libellé dérivé et ses deux refus sont
// adaptés en conséquence (cadrage FE-2a v3, section « FE-2a-1 », « Tests à adapter ») ; le reste est prouvé par
// pays-codes.test.mjs.
//
// Chaque refus est prouvé sans aucune écriture : statut, message exact du contrat, empreinte de toute la base (chaque table
// du schéma public, contenu compris, hors la dernière utilisation d'une clé, ApiAccessKey.dernierUsageLe, que la porte
// /api/v1 écrit à chaque appel admis par le scope ; même règle que journal-clients.test.mjs). Chaque écriture admise est
// prouvée par la liste exacte des tables changées.
//
// Fichier propre au lot, avec ses bases jetables (modèle : identite-fiscale-societe.test.mjs de FE-1a, et
// journal-clients-migration.test.mjs pour la migration) : TEST_DATABASE_URL ne sert ici que de connexion administrative ;
// une base neuve est créée par copie du modèle migré (aides/base-modele.mjs), servie à l'application montée en mémoire,
// puis supprimée. Une seconde base, migrée par étapes, porte le test de la transposition. Sans TEST_DATABASE_URL, le
// fichier s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';
import { desactiverCommercialObligatoireDevis } from './aides/commercial-devis.mjs';

const TITRE = 'FE-1c : identité fiscale des clients et des sites (type de client, SIRET, TVA, adresse électronique de facturation, code pays)';
const TITRE_MIGRATION = 'FE-1c : transposition des clients « Pas de SIRET » et des sites existants par la migration du lot';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const dossierServeur = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dossierPrisma = join(dossierServeur, 'prisma');

// Migration du lot et la précédente (contrat, « Modèle de données » : une seule migration).
const MIGRATION = '20261205220000_identite_fiscale_clients';
const MIGRATION_PRECEDENTE = '20261205170000_identite_fiscale_societe';

// Les six types (fiche, ligne 446 ; N-09), dans l'ordre du contrat, et leurs libellés.
const TYPES = ['B2B_FRANCE', 'B2B_UE', 'B2B_HORS_UE', 'PARTICULIER', 'ENTITE_PUBLIQUE', 'ASSOCIATION'];
// Contraintes CHECK de Client et de ClientSite après le lot (contrat, noms exacts) ; avant le lot, seule
// Client_sansSiret_siren_check (migration 20261023200000_client_sans_siret), retirée par le lot.
const CONTRAINTES_CLIENT = ['Client_adresseFacturationElectronique_check', 'Client_siret_check', 'Client_typeClient_check', 'Client_typeClient_siren_check'];
const CONTRAINTES_SITE = ['ClientSite_codePays_check'];
// Champs d'identité fiscale d'un client (contrat, « Journal » et « Clé d'intégration »).
const CHAMPS_IDENTITE = ['typeClient', 'siren', 'siret', 'tvaIntra', 'adresseFacturationElectronique'];

// Messages exacts (contrat, « Messages de refus », apostrophe typographique).
const MESSAGES = {
  sansSiret: 'Le champ sansSiret n’existe plus : choisissez le type de client (typeClient).',
  type: 'Type de client inconnu : choisissez B2B France, B2B UE, B2B hors UE, Particulier, Entité publique ou Association.',
  particulierSiren: 'Un client particulier n’a pas de SIREN : videz le SIREN ou choisissez un autre type de client.',
  siretFormat: 'Le SIRET du client doit contenir 14 chiffres.',
  siretSansSiren: 'Un SIRET suppose le SIREN du client : renseignez d’abord le SIREN, ou videz le SIRET.',
  siretAutreSiren: 'Le SIRET du client doit commencer par son SIREN (ses 9 premiers chiffres) : corrigez le SIRET ou le SIREN.',
  tva: 'Le numéro de TVA intracommunautaire du client est mal formé : code d’un État membre de l’Union européenne (FR, BE, DE…) suivi de 2 à 12 chiffres ou lettres ; pour la France, FR, une clé de 2 caractères puis 9 chiffres.',
  adresseFormat: 'L’adresse électronique de facturation du client est mal formée : 125 caractères au plus, lettres sans accent, chiffres, points, tirets et tirets bas.',
  adresseSansSiren: 'Une adresse électronique de facturation suppose le SIREN du client : renseignez d’abord le SIREN, ou videz l’adresse.',
  adresseSiren: 'L’adresse électronique de facturation du client s’écrit avec son SIREN : le SIREN seul, ou le SIREN suivi d’un tiret bas et d’un complément (SIREN_…).',
  codePays: 'Code pays inconnu : choisissez un pays de la liste (code ISO 3166-1 à deux lettres).',
  // Lot FE-2a-1 : REFUS_PAYS_SEUL et REFUS_PAYS_INCOHERENT supprimés, remplacés par REFUS_PAYS_SITE (contrat de FE-2a-1).
  paysSite: 'Le champ pays n’existe plus : le pays d’un site se choisit par son code (codePays).',
  // Lot FE-2d-2 (Q4 A (3) et (4) ; cadrage v2, § 2.3 : REFUS_TVA_SANS_SIREN, REFUS_TVA_AUTRE_SIREN, REFUS_PARTICULIER_TVA),
  // textes du code (clients/metier.ts).
  tvaSansSiren: 'Une TVA française suppose le SIREN du client : renseignez d’abord le SIREN, ou videz la TVA.',
  tvaAutreSiren: 'La TVA française du client doit finir par son SIREN (FR, une clé de 2 caractères, puis les 9 chiffres du SIREN) : corrigez la TVA ou le SIREN.',
  particulierTva: 'Un client particulier n’a pas de numéro de TVA intracommunautaire : videz la TVA ou choisissez un autre type de client.',
  cle: 'Une clé d’intégration ne modifie pas l’identité fiscale d’un client (type, SIREN, SIRET, TVA, adresse électronique de facturation, code pays d’un site) : le journal des clients exige un compte auteur. Réservé à la gestion des clients, en session.',
  // Refus existants, que le lot ne change pas.
  gestion: 'Accès réservé à l’administration et à l’assistante technique.',
  scopeEcriture: 'Scope requis : clients:write',
};
// Identité minimale (Q1 A, lot FE-2d-2, cadrage v2, § 2.1 : LIBELLE_SIREN_CLIENT_MANQUANT) : libellé du SIREN manquant, et refus
// de l'émission et de la signature (message existant de documents/identiteClient.ts).
const LIBELLE_SIREN_MANQUANT = 'SIREN (exigé pour un client « B2B France » ou « Entité publique »)';
// Types dont le SIREN est exigé (Q1 A : TYPES_CLIENT_SIREN_EXIGE), et les trois types professionnels où il est facultatif.
const TYPES_SIREN_EXIGE = ['B2B_FRANCE', 'ENTITE_PUBLIQUE'];
const TYPES_SIREN_FACULTATIF = ['B2B_UE', 'B2B_HORS_UE', 'ASSOCIATION'];
const AVANT_EMISSION = 'd’émettre une facture';
const AVANT_SIGNATURE = 'd’enregistrer la signature d’un devis';
const refusIdentite = (champs, avant) => `Identité du client incomplète : renseignez ${champs} sur la fiche client avant ${avant}.`;
// « Prêt à facturer » (contrat) : clé et libellé du contrôle.
const CLE_PRET = 'IDENTITE_CLIENTS';
const LIBELLE_PRET = 'Identité des clients (facturation électronique)';
// Action du journal (contrat, « Journal »).
const ACTION = 'MODIFICATION_IDENTITE_FISCALE';

// Comptes qui gèrent les clients (requireGestionClients : administration, directeur compris, et assistante technique), et
// les autres types de compte, qui lisent l'annuaire (clients:read) sans le gérer.
const GESTION = [['AD', 'ADMIN'], ['AD-COM', 'ADMIN', { estCommercial: true }], ['DIR', 'DIRECTEUR'], ['AT', 'ASSISTANTE_TECHNIQUE']];
const SANS_GESTION = [
  ['CT', 'CONDUCTEUR_TRAVAUX'], ['RESP', 'RESPONSABLE'], ['COM', 'COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'],
  ['DC', 'DIRECTEUR_COMMERCIAL'], ['CPT', 'COMPTABLE'], ['TECH', 'TECHNICIEN'],
];
const ADMINISTRATION = ['AD', 'AD-COM', 'DIR'];

// SIRET d'un SIREN : les 9 premiers chiffres sont le SIREN (BR-FR-09). `neuviemeChange` ne diffère du SIREN qu'au 9e chiffre :
// une comparaison des 8 premiers chiffres seulement l'admettrait.
const siretDe = (siren, fin = '00017') => `${siren}${fin}`;
const neuviemeChange = (siren) => `${siren.slice(0, 8)}${(Number(siren[8]) + 1) % 10}`;
// Société émettrice (identité exigée pour émettre et signer : CHAMPS_IDENTITE_OBLIGATOIRES).
const SOCIETE = { raisonSociale: 'TEST Émetteur FE-1c', siret: '73282932000074', adresse: '22 rue de l’Identité des clients', codePostal: '14000', ville: 'Caen', fuseauHoraire: 'Europe/Paris' };
// Site de facturation français par défaut des clients facturés.
const SITE = { nom: 'TEST Facturation FE-1c', adresse: '8 rue du Client', complementAdresse: 'Bâtiment C', codePostal: '75008', ville: 'Paris', estSiteFacturation: true };

// Empreinte de toute la base, pour une base donnée : chaque table du schéma public (hors historique des migrations), nombre
// de lignes et empreinte du contenu, sans la dernière utilisation d'une clé.
const sqlEmpreinte = (table, sans = []) => {
  const ligne = `(to_jsonb(x) - 'dernierUsageLe'${sans.map((c) => ` - '${c}'`).join('')})`;
  return `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(${ligne}::text, '|' ORDER BY ${ligne}::text), '')) AS h FROM "${table}" x`;
};

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_fe1c_${randomBytes(6).toString('hex')}`;
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenance.toString() });
    let baseCreee = false;
    const environnementAvant = {};
    const NOMS_ENVIRONNEMENT = ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID'];

    let request; let app; let prisma; let appPrisma; let jwt;
    let secours = { id: '', name: '', auth: null };
    const comptes = {};
    const cles = {};
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}`;
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });

    // --- Appels ---
    const appeler = (methode, chemin, corps, auth) => {
      const requete = request(app)[methode](chemin);
      if (auth) requete.set(auth);
      return methode === 'get' ? requete : requete.send(corps ?? {});
    };
    const ok = async (reponse, statut = 200) => {
      const res = await reponse;
      assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${res.status} ${JSON.stringify(res.body)}`);
      return res.body;
    };
    const sa = () => secours.auth;
    const creer = (corps, auth = sa(), porte = '/api') => appeler('post', `${porte}/clients`, corps, auth);
    const modifier = (id, corps, auth = sa(), porte = '/api') => appeler('put', `${porte}/clients/${id}`, corps, auth);
    const creerSite = (clientId, corps, auth = sa(), porte = '/api') => appeler('post', `${porte}/clients/${clientId}/sites`, corps, auth);
    const modifierSite = (clientId, siteId, corps, auth = sa(), porte = '/api') => appeler('put', `${porte}/clients/${clientId}/sites/${siteId}`, corps, auth);
    const lireClient = (id, auth = sa(), porte = '/api') => appeler('get', `${porte}/clients/${id}`, undefined, auth);

    // --- État de la base ---
    let requeteEmpreinte = null;
    const empreinte = async (db = prisma) => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(['Client', 'ClientSite', 'JournalSaisieChantier', 'Facture', 'ApiAccessKey'].every((t) => tables.includes(t)) && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map((t) => sqlEmpreinte(t)).join(' UNION ALL ');
      }
      return Object.fromEntries((await db.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]).sort();
    // Fiche lue en SQL (indépendante du client Prisma) : colonnes d'identité, et quelques autres pour vérifier qu'un refus
    // n'écrit rien de la même requête.
    const ligneClient = async (id) => {
      const [ligne] = await prisma.$queryRaw`SELECT "id", "raisonSociale", "nomCommercial", "telephone", "typeClient", "siren", "siret", "tvaIntra",
        "adresseFacturationElectronique", "actif" FROM "Client" WHERE "id" = ${id}`;
      return ligne;
    };
    const identiteEnBase = async (id) => {
      const ligne = await ligneClient(id);
      return Object.fromEntries(CHAMPS_IDENTITE.map((champ) => [champ, ligne[champ]]));
    };
    const ligneSite = async (id) => {
      const [ligne] = await prisma.$queryRaw`SELECT "id", "clientId", "nom", "codePays" FROM "ClientSite" WHERE "id" = ${id}`;
      return ligne;
    };
    const journal = (clientId) => prisma.journalSaisieChantier.findMany({ where: { clientId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const contenu = (e) => ({
      chantierId: e.chantierId, interventionId: e.interventionId, contratMaintenanceId: e.contratMaintenanceId, contratRecurrentId: e.contratRecurrentId,
      clientId: e.clientId, cible: e.cible, cibleId: e.cibleId, action: e.action, auteurId: e.auteurId, auteurNom: e.auteurNom,
      avant: e.avant, apres: e.apres, motif: e.motif,
    });
    const attendue = (clientId, auteur, avant, apres, action = ACTION) => ({
      chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: null,
      clientId, cible: 'CLIENT', cibleId: clientId, action, auteurId: auteur.id, auteurNom: auteur.name, avant, apres, motif: null,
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
    // Une écriture admise : statut, tables changées exactement, entrées nouvelles du journal de la fiche.
    const ecrit = async (appel, quoi, clientId, tables, statut = 200) => {
      const avant = await empreinte();
      const anciens = new Set((await journal(clientId)).map((e) => e.id));
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [...tables].sort(), `${quoi} : tables écrites`);
      const entrees = (await journal(clientId)).filter((e) => !anciens.has(e.id));
      return { res, entrees };
    };

    // --- Données ---
    const sirensTires = new Set();
    const sirenLibre = async () => {
      for (;;) {
        const siren = String(randomInt(100_000_000, 1_000_000_000));
        // Le SIREN au 9e chiffre changé doit être libre lui aussi (tests du 9e chiffre).
        if (sirensTires.has(siren) || sirensTires.has(neuviemeChange(siren))) continue;
        sirensTires.add(siren);
        const [{ n }] = await prisma.$queryRaw`SELECT count(*)::int AS n FROM "Client" WHERE "siren" IN (${siren}, ${neuviemeChange(siren)})`;
        if (n === 0) return siren;
      }
    };
    // Fiche écrite directement en SQL (sans journal, comme une fiche d'avant le lot ou une fixture), dans un état que l'API
    // admet ; rend la ligne relue.
    const insererClient = async ({ typeClient = 'B2B_FRANCE', siren = null, siret = null, tvaIntra = null, adresseFacturationElectronique = null, actif = true, raisonSociale } = {}) => {
      const id = randomUUID();
      await prisma.$executeRaw`INSERT INTO "Client" ("id", "raisonSociale", "typeClient", "siren", "siret", "tvaIntra", "adresseFacturationElectronique", "actif", "updatedAt")
        VALUES (${id}, ${raisonSociale ?? `TEST Client FE-1c ${suffixe()}`}, ${typeClient}, ${siren}, ${siret}, ${tvaIntra}, ${adresseFacturationElectronique}, ${actif}, now())`;
      return ligneClient(id);
    };
    // Sans colonne `pays` depuis le lot FE-2a-1.
    const insererSite = async (clientId, { codePays = 'FR', ...autres } = {}) => {
      const id = randomUUID();
      const site = { ...SITE, ...autres };
      await prisma.$executeRaw`INSERT INTO "ClientSite" ("id", "clientId", "nom", "adresse", "complementAdresse", "codePostal", "ville", "codePays", "estSiteFacturation", "updatedAt")
        VALUES (${id}, ${clientId}, ${site.nom}, ${site.adresse}, ${site.complementAdresse ?? null}, ${site.codePostal}, ${site.ville}, ${codePays}, ${site.estSiteFacturation ?? false}, now())`;
      return ligneSite(id);
    };
    const creerCle = async (scopes) => {
      const cle = await ok(appeler('post', '/api/admin/api-keys', { nom: `TEST FE-1c clé ${scopes.join(' ')} ${suffixe()}`, scopes }, sa()), 201);
      return entete(cle.apiKey);
    };

    // Une transaction de test tient la fiche (FOR UPDATE) : la requête part, attend ce verrou (constaté par
    // pg_blocking_pids), puis la transaction change la fiche directement et valide. Modèle : `sousVerrou` de
    // journal-clients.test.mjs et d'identite-fiscale-societe.test.mjs.
    const sousVerrou = async (clientId, lancer, changer) => {
      let reponse;
      await prisma.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        await tx.$queryRaw`SELECT "id" FROM "Client" WHERE "id" = ${clientId} FOR UPDATE`;
        reponse = lancer().then((r) => r);
        let attente = false;
        for (let tour = 0; tour < 300 && !attente; tour += 1) {
          attente = (await prisma.$queryRaw`SELECT count(*)::int AS n FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`)[0].n > 0;
          if (!attente) await new Promise((r) => setTimeout(r, 20));
        }
        assert.equal(attente, true, 'la requête attend la fiche verrouillée');
        await changer(tx);
      }, { timeout: 30_000, maxWait: 10_000 });
      return reponse;
    };

    // --- Facturation et signature (Q1 = C ; critère 5) ---
    const jour = () => {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date());
      const v = (type) => parts.find((p) => p.type === type).value;
      return `${v('day')}-${v('month')}-${v('year')}`;
    };
    const brouillon = (clientId) => ok(appeler('post', '/api/factures', {
      clientId, dateEmission: jour(), dateEcheance: jour(), origine: 'HORS_AFFAIRE', motifHorsAffaire: `TEST FE-1c émission ${suffixe()}`,
      lignes: [{ designation: 'TEST FE-1c maintenance', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }],
    }, sa()), 201);
    const emettre = (id) => appeler('post', `/api/factures/${id}/emettre`, {}, sa());
    // Brouillon d'un particulier, sa date de la prestation posée par PATCH …/brouillon : depuis FE-2c-1b (« Qf-4: A », « QB-1: B »
    // de Nelson du 13-12-2026), la facture hors affaire d'un particulier ne s'émet qu'avec elle.
    const brouillonDate = async (clientId) => {
      const facture = await brouillon(clientId);
      await ok(appeler('patch', `/api/factures/${facture.id}/brouillon`, { datePrestation: '15-03-2025' }, sa()));
      return facture;
    };
    const devisEnvoye = async (clientId) => {
      const devis = await ok(appeler('post', '/api/devis', { clientId, objet: `TEST FE-1c devis ${suffixe()}`, lignes: [{ designation: 'TEST FE-1c pose', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }, sa()), 201);
      await ok(appeler('put', `/api/devis/${devis.id}/statut`, { statut: 'ENVOYE' }, sa()));
      return devis;
    };
    const signer = (id) => appeler('post', `/api/devis/${id}/signature`, { signataire: 'TEST Signataire FE-1c', confirme: true }, sa());
    const pretAFacturer = (auth = sa()) => ok(appeler('get', '/api/facturation/prete-a-facturer', undefined, auth));
    const controlePret = (reponse) => {
      const controles = reponse.controles.filter((c) => c.cle === CLE_PRET);
      assert.equal(controles.length, 1, `un seul contrôle ${CLE_PRET} : ${JSON.stringify(reponse.controles.map((c) => c.cle))}`);
      return controles[0];
    };

    before(async () => {
      assert.ok(['127.0.0.1', 'localhost'].includes(source.hostname), 'seul un PostgreSQL local est autorisé');
      assert.notEqual(source.pathname.slice(1), nomBase);
      await administrationPg.connect();
      // Copie de la base modèle migrée une fois, sous verrou (mesure 3 du 12-12-2026, aides/base-modele.mjs).
      await creerBaseMigree(administrationPg, nomBase);
      baseCreee = true;
      for (const nom of NOMS_ENVIRONNEMENT) environnementAvant[nom] = process.env[nom];
      delete process.env.AZURE_TENANT_ID;
      delete process.env.AZURE_CLIENT_ID;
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
      const compteSecours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, role: true } });
      assert.equal(compteSecours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      secours = { ...compteSecours, auth: entete(connexion.body.token) };
      for (const [cle, role, extra = {}] of [...GESTION, ...SANS_GESTION]) {
        const s = suffixe();
        const compte = await prisma.user.create({ data: { email: `fe1c.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST FE-1c ${cle} ${s}`, role, ...extra } });
        comptes[cle] = { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
      }
      cles.ecriture = await creerCle(['clients:write']);
      cles.lecture = await creerCle(['clients:read']);
      cles.lectureEcriture = await creerCle(['clients:read', 'clients:write']);
      // Émission et signature : identité de la société, plan comptable, règles, TVA à 20 %, mentions légales publiées (tous
      // les contrôles bloquants de « Prêt à facturer » prêts : `pret` ne doit pas changer).
      await ok(appeler('put', '/api/company', SOCIETE, sa()));
      const compte = (code, libelle, nature) => ok(appeler('post', '/api/comptabilite/comptes', { code, libelle, nature }, sa()), 201);
      const clients = await compte('411000', 'TEST Clients FE-1c', 'ACTIF');
      const prestations = await compte('706000', 'TEST Prestations FE-1c', 'PRODUIT');
      const articles = await compte('707000', 'TEST Articles FE-1c', 'PRODUIT');
      const tva20 = await compte('445710', 'TEST TVA 20 FE-1c', 'TVA');
      const motif = 'TEST paramétrage comptable du lot FE-1c';
      for (const [cle, donnees] of [['CLIENT', { compteId: clients.id }], ['VENTE_PRESTATION', { compteId: prestations.id }], ['VENTE_ARTICLE', { compteId: articles.id }], ['JOURNAL_VENTES', { journal: 'VE' }]]) {
        await ok(appeler('put', `/api/comptabilite/regles/${cle}`, { ...donnees, motif }, sa()));
      }
      await ok(appeler('put', '/api/comptabilite/tva/20', { compteId: tva20.id, motif }, sa()));
      const version = await ok(appeler('post', '/api/mentions-legales', { mentions: 'TEST mentions FE-1c', cgv: 'TEST CGV FE-1c', penalites: 'TEST pénalités FE-1c', escompte: 'TEST escompte FE-2c-1', indemniteForfaitaire: 'TEST indemnité FE-2c-1' }, sa()), 201);
      await ok(appeler('post', `/api/mentions-legales/${version.version}/publier`, {}, sa()));
    });

    after(async () => {
      await prisma?.$disconnect().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      for (const nom of NOMS_ENVIRONNEMENT) { if (environnementAvant[nom] === undefined) delete process.env[nom]; else process.env[nom] = environnementAvant[nom]; }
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
    // Modèle de données (contrat, « Modèle de données »)
    // ------------------------------------------------------------------------------------------------------------------

    // Contrat : `typeClient` « TEXT NOT NULL DEFAULT 'B2B_FRANCE' » ; `siret` et `adresseFacturationElectronique` « TEXT NULL » ;
    // « Retraits : la colonne sansSiret et la contrainte Client_sansSiret_siren_check » ; `codePays` « TEXT NOT NULL DEFAULT
    // 'FR' » ; « ClientSite.pays reste », jusqu'au lot FE-2a-1, qui la retire (sa migration est appliquée ici avec les autres :
    // pays-codes.test.mjs éprouve ce retrait sur une base d'avant le lot). Écarte une colonne `sansSiret` gardée (deux sources
    // pour la même notion), un type nullable ou sans valeur par défaut (choix 15), une valeur par défaut inventée pour le SIRET
    // ou l'adresse.
    test('la migration du lot donne au client un type à B2B_FRANCE par défaut, un SIRET et une adresse électronique de facturation facultatifs, au site un code pays à FR par défaut, et retire sansSiret', async () => {
      const [migration] = await prisma.$queryRaw`SELECT "finished_at", "rolled_back_at" FROM "_prisma_migrations" WHERE "migration_name" = ${MIGRATION}`;
      assert.ok(migration?.finished_at && !migration.rolled_back_at, `migration ${MIGRATION} appliquée`);
      const colonnes = async (table) => Object.fromEntries((await prisma.$queryRaw`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ${table}`).map((c) => [c.column_name, [c.data_type, c.is_nullable, c.column_default]]));
      const client = await colonnes('Client');
      assert.deepEqual(client.typeClient, ['text', 'NO', "'B2B_FRANCE'::text"], 'Client.typeClient');
      assert.deepEqual(client.siret, ['text', 'YES', null], 'Client.siret');
      assert.deepEqual(client.adresseFacturationElectronique, ['text', 'YES', null], 'Client.adresseFacturationElectronique');
      assert.equal(Object.hasOwn(client, 'sansSiret'), false, 'la colonne sansSiret est retirée');
      for (const colonne of ['siren', 'tvaIntra', 'raisonSociale', 'actif']) assert.ok(Object.hasOwn(client, colonne), `Client.${colonne} reste`);
      const site = await colonnes('ClientSite');
      assert.deepEqual(site.codePays, ['text', 'NO', "'FR'::text"], 'ClientSite.codePays');
      assert.equal(Object.hasOwn(site, 'pays'), false, 'ClientSite.pays retirée par le lot FE-2a-1');
      // Une fiche et un site écrits sans ces colonnes prennent leurs valeurs par défaut.
      const id = randomUUID();
      await prisma.$executeRaw`INSERT INTO "Client" ("id", "raisonSociale", "updatedAt") VALUES (${id}, ${`TEST FE-1c défaut ${suffixe()}`}, now())`;
      assert.deepEqual(await identiteEnBase(id), { typeClient: 'B2B_FRANCE', siren: null, siret: null, tvaIntra: null, adresseFacturationElectronique: null });
      const siteId = randomUUID();
      await prisma.$executeRaw`INSERT INTO "ClientSite" ("id", "clientId", "nom", "adresse", "codePostal", "ville", "updatedAt") VALUES (${siteId}, ${id}, 'TEST Site défaut', '1 rue A', '14000', 'Caen', now())`;
      assert.equal((await ligneSite(siteId)).codePays, 'FR');
    });

    // Contrat, noms exacts des contraintes : Client_typeClient_check (six valeurs), Client_typeClient_siren_check (un particulier
    // sans SIREN), Client_siret_check (14 chiffres, SIREN présent, SIREN en tête), Client_adresseFacturationElectronique_check
    // (125 caractères au plus, [A-Za-z0-9._-]), ClientSite_codePays_check (deux majuscules). Chaque cas ne viole qu'une
    // contrainte. Écarte une contrainte absente, trop large (minuscules, libellé pour le code, 8 chiffres comparés) ou mal nommée
    // (le filet de clients/routes.ts reconnaît la contrainte par son nom), et l'ancienne contrainte gardée.
    test('la base refuse sous leur nom un type hors liste, un particulier avec SIREN, un SIRET mal formé, sans SIREN ou d’un autre SIREN, une adresse électronique trop longue ou hors caractères, un code pays qui n’est pas deux majuscules', async () => {
      const contraintes = async (table) => (await prisma.$queryRawUnsafe(`SELECT conname FROM pg_constraint WHERE conrelid = '"${table}"'::regclass AND contype = 'c' ORDER BY conname`)).map((c) => c.conname);
      assert.deepEqual(await contraintes('Client'), CONTRAINTES_CLIENT, 'contraintes CHECK de Client');
      assert.deepEqual(await contraintes('ClientSite'), CONTRAINTES_SITE, 'contraintes CHECK de ClientSite');
      const validees = await prisma.$queryRaw`SELECT conname, convalidated FROM pg_constraint WHERE conname = ANY(${[...CONTRAINTES_CLIENT, ...CONTRAINTES_SITE]})`;
      assert.ok(validees.length === 5 && validees.every((c) => c.convalidated), 'contraintes validées');

      const siren = await sirenLibre();
      const refuseeParLaBase = async (ecriture, contrainte, quoi) => {
        const avant = await empreinte();
        await assert.rejects(ecriture(), (erreur) => {
          assert.match(String(erreur.message), /23514/, `${quoi} : ${erreur.message}`);
          assert.ok(String(erreur.message).includes(contrainte), `${quoi} : contrainte ${contrainte} attendue, obtenu ${erreur.message}`);
          return true;
        }, quoi);
        assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      };
      const inserer = (valeurs) => () => {
        const v = { typeClient: 'B2B_FRANCE', siren: null, siret: null, adresse: null, ...valeurs };
        return prisma.$executeRaw`INSERT INTO "Client" ("id", "raisonSociale", "typeClient", "siren", "siret", "adresseFacturationElectronique", "updatedAt")
          VALUES (${randomUUID()}, ${`TEST FE-1c contrainte ${suffixe()}`}, ${v.typeClient}, ${v.siren}, ${v.siret}, ${v.adresse}, now())`;
      };
      for (const typeClient of ['b2b_france', 'Particulier', 'B2B France', 'AUTRE', '']) {
        await refuseeParLaBase(inserer({ typeClient }), 'Client_typeClient_check', `type ${JSON.stringify(typeClient)}`);
      }
      await refuseeParLaBase(inserer({ typeClient: 'PARTICULIER', siren }), 'Client_typeClient_siren_check', 'particulier avec SIREN');
      for (const siret of [siretDe(siren).slice(0, 13), `${siretDe(siren)}0`, `${siren}0001A`, `${siren} 00017`]) {
        await refuseeParLaBase(inserer({ siren, siret }), 'Client_siret_check', `SIRET ${siret}`);
      }
      await refuseeParLaBase(inserer({ siret: siretDe(siren) }), 'Client_siret_check', 'SIRET sans SIREN');
      await refuseeParLaBase(inserer({ siren, siret: siretDe(neuviemeChange(siren)) }), 'Client_siret_check', 'SIRET d’un SIREN qui ne diffère qu’au 9e chiffre');
      for (const adresse of [`${siren}_${'A'.repeat(116)}`, `${siren}@exemple`, `${siren} ACHATS`, `${siren}_é`, '']) {
        await refuseeParLaBase(inserer({ siren, adresse }), 'Client_adresseFacturationElectronique_check', `adresse ${JSON.stringify(adresse.slice(0, 20))} (${adresse.length} caractères)`);
      }
      const client = await insererClient({ siren: await sirenLibre() });
      const majPays = (codePays) => () => prisma.$executeRaw`INSERT INTO "ClientSite" ("id", "clientId", "nom", "adresse", "codePostal", "ville", "codePays", "updatedAt")
        VALUES (${randomUUID()}, ${client.id}, 'TEST Site contrainte', '1 rue A', '14000', 'Caen', ${codePays}, now())`;
      for (const codePays of ['fr', 'FRA', 'F', '1A', '']) await refuseeParLaBase(majPays(codePays), 'ClientSite_codePays_check', `code pays ${JSON.stringify(codePays)}`);
      // Témoins admis par la base : chaque type ; un particulier sans SIREN ; un SIRET au SIREN en tête ; 125 caractères ; une
      // adresse qui ne commence pas par le SIREN (contrôle de l'API seule, contrat : « L'API vérifie en plus qu'elle commence
      // par le SIREN ») ; un code pays hors liste mais de deux majuscules (l'appartenance à ISO 3166-1 est contrôlée par l'API).
      for (const typeClient of TYPES) assert.equal(await inserer({ typeClient, siren: typeClient === 'PARTICULIER' ? null : await sirenLibre() })(), 1, typeClient);
      const s2 = await sirenLibre();
      assert.equal(await inserer({ siren: s2, siret: siretDe(s2), adresse: `${s2}_${'A'.repeat(115)}` })(), 1, 'SIRET et adresse de 125 caractères');
      assert.equal(await inserer({ siren: await sirenLibre(), adresse: 'ACHATS' })(), 1, 'adresse sans le SIREN : contrôle de l’API');
      assert.equal(await majPays('ZZ')(), 1, 'code ZZ : contrôle de l’API');
    });

    // Contrat, « Journal » : « la contrainte du journal qui borne les actions de la cible CLIENT [...] admet en plus
    // MODIFICATION_IDENTITE_FISCALE ». Écarte une contrainte non étendue (l'écriture du journal échouerait) ou étendue à toute
    // action (MODIFICATION reste refusée).
    test('le journal admet l’action MODIFICATION_IDENTITE_FISCALE pour un client, et refuse toujours une autre action', async () => {
      const client = await insererClient();
      const inserer = (action) => prisma.$executeRaw`INSERT INTO "JournalSaisieChantier" ("id", "clientId", "cible", "cibleId", "action", "auteurId", "auteurNom", "avant", "apres")
        VALUES (${randomUUID()}, ${client.id}, 'CLIENT', ${client.id}, ${action}, ${secours.id}, 'TEST insertion directe', '{"typeClient":"B2B_FRANCE"}'::jsonb, '{"typeClient":"B2B_UE"}'::jsonb)`;
      assert.equal(await inserer(ACTION), 1);
      for (const action of ['MODIFICATION', 'MODIFICATION_IDENTITE', 'CREATION']) {
        await assert.rejects(inserer(action), /JournalSaisieChantier_client_check/, action);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Création, lecture, normalisation (critère 1 ; contrat, « API » et « Normalisation »)
    // ------------------------------------------------------------------------------------------------------------------

    // Fiche, ligne 446, six types ; choix 15 : « typeClient à B2B_FRANCE pour un client créé sans type ». Contrat : « Les
    // réponses rendent typeClient, siret et adresseFacturationElectronique pour un client ». Écarte un type ignoré à la
    // création (client B2B_FRANCE quel que soit l'envoi), un type par défaut autre que B2B_FRANCE, un champ omis de la réponse.
    test('création en session avec chacun des six types, et sans type : B2B_FRANCE ; la réponse et la base portent le type, le SIRET et l’adresse électronique de facturation', async () => {
      for (const [quoi, auth] of [['SA', sa()], ['AT', comptes.AT.auth]]) {
        for (const typeClient of TYPES) {
          const siren = typeClient === 'PARTICULIER' ? null : await sirenLibre();
          const identite = siren
            ? { typeClient, siren, siret: siretDe(siren), tvaIntra: `FR27${siren}`, adresseFacturationElectronique: `${siren}_ACHATS` }
            : { typeClient, siren: null, siret: null, tvaIntra: null, adresseFacturationElectronique: null };
          const raisonSociale = `TEST FE-1c ${typeClient} ${quoi} ${suffixe()}`;
          const avant = await empreinte();
          const res = await creer({ raisonSociale, ...identite }, auth);
          assert.equal(res.status, 201, `${quoi}, ${typeClient} : ${JSON.stringify(res.body)}`);
          assert.deepEqual(tablesChangees(avant, await empreinte()), ['Client'], `${quoi}, ${typeClient} : seule la fiche est écrite (création non journalisée)`);
          for (const champ of CHAMPS_IDENTITE) assert.equal(res.body[champ], identite[champ], `${quoi}, ${typeClient} : réponse, ${champ}`);
          assert.deepEqual(await identiteEnBase(res.body.id), identite, `${quoi}, ${typeClient} : base`);
          assert.equal((await journal(res.body.id)).length, 0, `${quoi}, ${typeClient} : aucune entrée à la création`);
        }
      }
      const sansType = await ok(creer({ raisonSociale: `TEST FE-1c sans type ${suffixe()}`, siren: await sirenLibre() }), 201);
      assert.equal(sansType.typeClient, 'B2B_FRANCE');
      assert.equal((await identiteEnBase(sansType.id)).typeClient, 'B2B_FRANCE');
      // Une modification sans le type le garde.
      const particulier = await ok(creer({ raisonSociale: `TEST FE-1c particulier ${suffixe()}`, typeClient: 'PARTICULIER' }), 201);
      await ok(modifier(particulier.id, { telephone: '02 31 00 00 01' }));
      assert.equal((await identiteEnBase(particulier.id)).typeClient, 'PARTICULIER');
    });

    // Contrat, « Normalisation » : « SIRET et SIREN : espaces, points et tirets retirés » ; « TVA : majuscules, sans espaces » ;
    // « Adresse électronique de facturation : trim, sans changement de casse » ; « Une saisie vide vaut null ». Section 5 du
    // cadrage, « SIRET vide » : une chaîne vide, ou blanche, est admise et vaut null. Écarte une adresse mise en majuscules
    // (BT-49 distingue la casse), un SIRET stocké avec ses séparateurs, une saisie vide stockée '' (refusée par la contrainte).
    test('la saisie est normalisée : SIREN et SIRET sans séparateurs, TVA en majuscules sans espaces, adresse électronique sans espaces de bord et casse gardée, saisie vide à null', async () => {
      const siren = await sirenLibre();
      const groupe = `${siren.slice(0, 3)} ${siren.slice(3, 6)} ${siren.slice(6)}`;
      const creation = await ok(creer({
        raisonSociale: `TEST FE-1c normalisation ${suffixe()}`, siren: groupe, siret: `${groupe} 00017`,
        tvaIntra: ` fr27 ${groupe} `, adresseFacturationElectronique: `  ${siren}_Achats.Siege-1  `,
      }), 201);
      const attendu = { typeClient: 'B2B_FRANCE', siren, siret: siretDe(siren), tvaIntra: `FR27${siren}`, adresseFacturationElectronique: `${siren}_Achats.Siege-1` };
      assert.deepEqual(await identiteEnBase(creation.id), attendu);
      for (const champ of CHAMPS_IDENTITE) assert.equal(creation[champ], attendu[champ], `réponse, ${champ}`);
      for (const siret of [`${siren.slice(0, 3)}.${siren.slice(3, 6)}.${siren.slice(6)}.00017`, `${siren.slice(0, 3)}-${siren.slice(3, 6)}-${siren.slice(6)}-00017`, ` ${siretDe(siren, '00025')} `]) {
        await ok(modifier(creation.id, { siret }));
        assert.equal((await identiteEnBase(creation.id)).siret, siretDe(siren, siret.trim().endsWith('00025') ? '00025' : '00017'), `SIRET ${JSON.stringify(siret)}`);
      }
      // Saisie vide ou blanche : null, pour le SIRET, la TVA et l'adresse ; le SIREN, sans SIRET ni adresse, se vide aussi.
      await ok(modifier(creation.id, { siret: '', tvaIntra: '   ', adresseFacturationElectronique: '  ' }));
      assert.deepEqual(await identiteEnBase(creation.id), { typeClient: 'B2B_FRANCE', siren, siret: null, tvaIntra: null, adresseFacturationElectronique: null });
      await ok(modifier(creation.id, { siren: '' }));
      assert.equal((await identiteEnBase(creation.id)).siren, null);
      // Création avec des saisies vides : null partout.
      const vide = await ok(creer({ raisonSociale: `TEST FE-1c saisies vides ${suffixe()}`, siren: '', siret: '', tvaIntra: '', adresseFacturationElectronique: '' }), 201);
      assert.deepEqual(await identiteEnBase(vide.id), { typeClient: 'B2B_FRANCE', siren: null, siret: null, tvaIntra: null, adresseFacturationElectronique: null });
    });

    // Q4 A (3), « TVA française dont les 9 derniers chiffres sont le SIREN » (lot FE-2d-2, cadrage v2, § 2.3 et critère 4 : « TVA
    // FR d'un autre SIREN refusée (société, client) ; TVA étrangère sans rapprochement ; TVA FR sans SIREN : client refusé » ;
    // choix par défaut 4, à confirmer : comme le SIRET). Contrôle sur l'état final, la TVA entrant dans CHAMPS_ETAT_FINAL : à la
    // création, en session et par clé ; à la modification ; après coup, quand le SIREN change ou se vide sous une TVA française.
    // Lectures écartées : une TVA française admise d'un autre SIREN (règle C de FE-1c, la fiche à la lettre) ; une comparaison
    // des 8 derniers chiffres (le 9e seul diffère) ; un contrôle limité aux requêtes qui envoient la TVA (le SIREN changé seul
    // l'admettrait) ; une TVA française admise sans SIREN (lecture « sans SIREN, pas de rapprochement », retenue pour la seule
    // société) ; un rapprochement étendu aux TVA étrangères ; une clé de TVA recalculée (FRAB, FR00 admis : Q4 A ne la demande
    // pas, cadrage, § 2.3) ; SIREN et TVA changés ensemble refusés (contrôle contre la seule fiche).
    test('Q4 A (3) : une TVA française d’un autre SIREN, ou sans SIREN, est refusée en 400 sur l’état final, à la création, à la modification et après coup, sans rien écrire ; une TVA étrangère n’est pas rapprochée', async () => {
      const siren = await sirenLibre();
      const autre = await sirenLibre();
      for (const [quoi, auth, porte] of [['SA', sa(), '/api'], ['AT', comptes.AT.auth, '/api'], ['clé', cles.ecriture, '/api/v1']]) {
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-2d-2 TVA d’un autre SIREN ${suffixe()}`, siren, tvaIntra: `FR27${autre}` }, auth, porte), 400, MESSAGES.tvaAutreSiren, `création, TVA d’un autre SIREN, ${quoi}`);
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-2d-2 TVA 9e chiffre ${suffixe()}`, siren, tvaIntra: `FR27${neuviemeChange(siren)}` }, auth, porte), 400, MESSAGES.tvaAutreSiren, `création, TVA qui ne diffère qu’au 9e chiffre, ${quoi}`);
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-2d-2 TVA sans SIREN ${suffixe()}`, typeClient: 'B2B_UE', tvaIntra: `FR27${siren}` }, auth, porte), 400, MESSAGES.tvaSansSiren, `création, TVA française sans SIREN, ${quoi}`);
      }
      // Modification, puis après coup.
      const sansSiren = await insererClient({ typeClient: 'ASSOCIATION' });
      await sansEcriture(() => modifier(sansSiren.id, { tvaIntra: `FR27${siren}` }), 400, MESSAGES.tvaSansSiren, 'TVA française sur une fiche sans SIREN');
      const avecSiren = await insererClient({ siren });
      await sansEcriture(() => modifier(avecSiren.id, { tvaIntra: `fr27 ${autre}` }, comptes.DIR.auth), 400, MESSAGES.tvaAutreSiren, 'TVA d’un autre SIREN sur une fiche au SIREN');
      // Le SIREN est unique entre les fiches (Client_siren_key) : la fiche qui porte la TVA a son propre SIREN.
      const sirenTva = await sirenLibre();
      const avecTva = await insererClient({ siren: sirenTva, tvaIntra: `FR27${sirenTva}` });
      await sansEcriture(() => modifier(avecTva.id, { siren: autre }), 400, MESSAGES.tvaAutreSiren, 'SIREN changé sous une TVA française');
      await sansEcriture(() => modifier(avecTva.id, { siren: neuviemeChange(sirenTva) }, comptes.AT.auth), 400, MESSAGES.tvaAutreSiren, 'SIREN changé au 9e chiffre');
      await sansEcriture(() => modifier(avecTva.id, { siren: '' }), 400, MESSAGES.tvaSansSiren, 'SIREN vidé sous une TVA française');
      // État final cohérent : SIREN et TVA changés ensemble, puis vidés ensemble.
      await ok(modifier(avecTva.id, { siren: autre, tvaIntra: `FR27${autre}` }));
      assert.deepEqual([(await identiteEnBase(avecTva.id)).siren, (await identiteEnBase(avecTva.id)).tvaIntra], [autre, `FR27${autre}`]);
      await ok(modifier(avecTva.id, { siren: '', tvaIntra: '' }));
      assert.deepEqual([(await identiteEnBase(avecTva.id)).siren, (await identiteEnBase(avecTva.id)).tvaIntra], [null, null]);
      // Témoins : TVA étrangère, avec ou sans SIREN, quel que soit le SIREN ; TVA française à clé quelconque (FRAB, FR00).
      for (const tvaIntra of ['BE0123456789', 'DE123456789', 'EL123456789']) {
        const pro = await ok(creer({ raisonSociale: `TEST FE-2d-2 TVA étrangère ${suffixe()}`, typeClient: 'B2B_UE', tvaIntra }, cles.ecriture, '/api/v1'), 201);
        assert.deepEqual([(await identiteEnBase(pro.id)).siren, (await identiteEnBase(pro.id)).tvaIntra], [null, tvaIntra], `${tvaIntra} sans SIREN`);
        await ok(modifier(avecSiren.id, { tvaIntra }));
        assert.equal((await identiteEnBase(avecSiren.id)).tvaIntra, tvaIntra, `${tvaIntra} avec un SIREN`);
      }
      for (const tvaIntra of [`FR27${siren}`, `FRAB${siren}`, `FR00${siren}`]) {
        await ok(modifier(avecSiren.id, { tvaIntra }));
        assert.equal((await identiteEnBase(avecSiren.id)).tvaIntra, tvaIntra, `${tvaIntra} : clé non recalculée`);
      }
    });

    // Q4 A (4), « pas de TVA pour un particulier » (cadrage v2, § 2.3 et critère 4 : « particulier avec TVA refusé (création,
    // modification, passage au type « Particulier », par clé) ; renvoi des mêmes valeurs accepté » ; N9 : par clé, seule la
    // création donne le 400, une modification par clé étant refusée en 403 avant toute validation, prouvé par le test de la clé
    // plus bas). Données d'avant le lot (cadrage, § 3 ; choix 5 de FE-1a) : un particulier qui porte une TVA, écrit en SQL, n'est
    // pas revalidé par une modification qui n'envoie aucune donnée d'identité ; il l'est par celle qui en envoie (l'écran envoie
    // toute l'identité), jusqu'à ce que la TVA soit vidée. Lectures écartées : TVA admise pour un particulier (règle C de FE-1c) ;
    // contrôle limité à la création, ou à la requête (type changé seul sur une fiche qui garde sa TVA) ; contrôle laissé à la base
    // (aucune contrainte : 200 ou 500) ; revalidation de toute fiche à chaque modification.
    test('Q4 A (4) : un particulier avec une TVA est refusé en 400 sur l’état final, à la création en session et par clé, à la modification et au passage au type « Particulier », sans rien écrire ; vider la TVA dans la même requête est admis', async () => {
      for (const [quoi, auth, porte] of [['SA', sa(), '/api'], ['AT', comptes.AT.auth, '/api'], ['clé', cles.ecriture, '/api/v1'], ['clé lecture et écriture', cles.lectureEcriture, '/api/v1']]) {
        for (const tvaIntra of ['BE0123456789', `FR27${await sirenLibre()}`]) {
          await sansEcriture(() => creer({ raisonSociale: `TEST FE-2d-2 particulier avec TVA ${suffixe()}`, typeClient: 'PARTICULIER', tvaIntra }, auth, porte), 400, MESSAGES.particulierTva, `création, ${quoi}, ${tvaIntra}`);
        }
      }
      const particulier = await insererClient({ typeClient: 'PARTICULIER' });
      await sansEcriture(() => modifier(particulier.id, { tvaIntra: 'BE0123456789' }, comptes.AT.auth), 400, MESSAGES.particulierTva, 'TVA ajoutée à un particulier');
      await sansEcriture(() => modifier(particulier.id, { tvaIntra: 'BE0123456789', nomCommercial: 'TEST Nom refusé' }), 400, MESSAGES.particulierTva, 'TVA ajoutée à un particulier, avec un autre champ');
      const ue = await insererClient({ typeClient: 'B2B_UE', tvaIntra: 'BE0123456789' });
      await sansEcriture(() => modifier(ue.id, { typeClient: 'PARTICULIER' }), 400, MESSAGES.particulierTva, 'passage au type « Particulier » d’une fiche qui garde sa TVA');
      // Témoins : le type « Particulier » et la TVA vidée dans la même requête ; le renvoi des valeurs vides d'un particulier.
      await ok(modifier(ue.id, { typeClient: 'PARTICULIER', tvaIntra: '' }));
      assert.deepEqual([(await identiteEnBase(ue.id)).typeClient, (await identiteEnBase(ue.id)).tvaIntra], ['PARTICULIER', null]);
      await ok(modifier(particulier.id, { typeClient: 'PARTICULIER', siren: '', siret: '', tvaIntra: '', adresseFacturationElectronique: '' }));
      // Donnée d'avant le lot : particulier avec TVA, écrit en SQL.
      const ancien = await insererClient({ typeClient: 'PARTICULIER', tvaIntra: 'BE0123456789' });
      await ok(modifier(ancien.id, { telephone: '02 31 45 45 45' }));
      assert.equal((await identiteEnBase(ancien.id)).tvaIntra, 'BE0123456789', 'aucune donnée d’identité envoyée : pas de revalidation');
      await sansEcriture(() => modifier(ancien.id, { typeClient: 'PARTICULIER', siren: '', siret: '', tvaIntra: 'BE0123456789', adresseFacturationElectronique: '' }), 400, MESSAGES.particulierTva, 'identité renvoyée telle quelle par l’écran');
      const { entrees } = await ecrit(() => modifier(ancien.id, { tvaIntra: '' }), 'TVA vidée', ancien.id, ['Client', 'JournalSaisieChantier']);
      assert.deepEqual(entrees.map(contenu), [attendue(ancien.id, secours, { tvaIntra: 'BE0123456789' }, { tvaIntra: null })]);
    });

    // Cadrage v2, N8 : « ordre des refus de l'état final d'un client : type et SIREN (REFUS_PARTICULIER_SIREN), puis
    // REFUS_PARTICULIER_TVA, puis SIRET, puis TVA française (REFUS_TVA_SANS_SIREN, REFUS_TVA_AUTRE_SIREN), puis adresse BT-49 ».
    // Chaque corps enfreint deux règles voisines dans cet ordre ; le message attendu est celui de la première. Écarte chaque
    // inversion de deux contrôles voisins.
    test('ordre des refus de l’état final : SIREN d’un particulier, TVA d’un particulier, SIRET, TVA française, puis adresse électronique (N8)', async () => {
      const siren = await sirenLibre();
      const autre = await sirenLibre();
      for (const [quoi, corps, message] of [
        ['particulier avec SIREN et TVA', { typeClient: 'PARTICULIER', siren, tvaIntra: 'BE0123456789' }, MESSAGES.particulierSiren],
        ['particulier avec TVA et SIRET', { typeClient: 'PARTICULIER', tvaIntra: 'BE0123456789', siret: siretDe(siren) }, MESSAGES.particulierTva],
        ['SIRET sans SIREN et TVA française sans SIREN', { typeClient: 'B2B_UE', siret: siretDe(siren), tvaIntra: `FR27${siren}` }, MESSAGES.siretSansSiren],
        ['SIRET et TVA d’un autre SIREN', { siren, siret: siretDe(autre), tvaIntra: `FR27${autre}` }, MESSAGES.siretAutreSiren],
        ['TVA française et adresse sans SIREN', { typeClient: 'B2B_UE', tvaIntra: `FR27${siren}`, adresseFacturationElectronique: `${siren}_X` }, MESSAGES.tvaSansSiren],
        ['TVA et adresse d’un autre SIREN', { siren, tvaIntra: `FR27${autre}`, adresseFacturationElectronique: `${autre}_X` }, MESSAGES.tvaAutreSiren],
      ]) {
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-2d-2 ordre ${suffixe()}`, ...corps }), 400, message, quoi);
      }
    });

    // T1 de FE-1c appliqué à la TVA (cadrage v2, § 2.3 : « tvaIntra entre dans CHAMPS_ETAT_FINAL », contrôle sous le verrou de la
    // fiche). Une transaction tient la fiche ; la requête, cohérente avec la fiche lue avant le verrou, attend ; la transaction
    // change le SIREN et valide : la TVA envoyée, jugée sur la fiche relue sous le verrou, est refusée. Écarte une lecture de la
    // fiche avant le verrou (la base ne rapproche pas la TVA du SIREN : la fiche garderait une TVA d'un autre SIREN).
    test('T1 : le contrôle de la TVA porte sur la fiche verrouillée : un SIREN changé pendant l’attente fait refuser la TVA française envoyée', async () => {
      const siren = await sirenLibre();
      const autre = await sirenLibre();
      const client = await insererClient({ siren });
      const res = await sousVerrou(client.id, () => modifier(client.id, { tvaIntra: `FR27${siren}` }), (tx) => tx.$executeRaw`UPDATE "Client" SET "siren" = ${autre} WHERE "id" = ${client.id}`);
      assert.equal(res.status, 400, JSON.stringify(res.body));
      assert.equal(res.body.error, MESSAGES.tvaAutreSiren);
      assert.deepEqual(await identiteEnBase(client.id), { typeClient: 'B2B_FRANCE', siren: autre, siret: null, tvaIntra: null, adresseFacturationElectronique: null });
      assert.equal((await journal(client.id)).length, 0);
      // Témoin : sans changement concurrent, le même envoi est admis.
      const temoin = await insererClient({ siren: await sirenLibre() });
      await ok(modifier(temoin.id, { tvaIntra: `FR27${(await ligneClient(temoin.id)).siren}` }));
    });

    // Section 3 du cadrage : TVA « Format seul : préfixe d'un État membre (EL et XI compris), puis 2 à 12 caractères ; pour FR :
    // ^FR[0-9A-Z]{2}\d{9}$ » ; contrat : « Même fonction de format que la société (FE-1a), message propre au client ». Témoins admis.
    // Depuis le lot FE-2d-2 (Q4 A (3)), une TVA française finit par le SIREN de la fiche : les deux témoins FR portent le SIREN du
    // client (ils portaient 845845845, d'un autre SIREN, admis jusque-là).
    test('les formats de TVA intracommunautaire de la liste sont admis, minuscules mises en majuscules', async () => {
      const siren = await sirenLibre();
      const client = await insererClient({ siren });
      for (const tvaIntra of [`FR27${siren}`, `FRAB${siren}`, 'DE12', 'DE123456789012', 'EL123456789', 'XI123456789', 'ATU12345678', 'NL123456789B01', 'IE1234567*+']) {
        await ok(modifier(client.id, { tvaIntra }));
        assert.equal((await identiteEnBase(client.id)).tvaIntra, tvaIntra, `TVA ${tvaIntra}`);
      }
      await ok(modifier(client.id, { tvaIntra: 'de123456789' }));
      assert.equal((await identiteEnBase(client.id)).tvaIntra, 'DE123456789');
    });

    // Fiche, BT-49 ; cadrage, section 3 : « elle s'écrit SIREN ou SIREN_xxx (BR-FR-21) ; ses caractères sont A-Z a-z 0-9 - _ .
    // (BR-FR-23) ; elle compte 125 caractères au plus (BR-FR-25) ». Témoins admis aux bornes. Écarte une borne à 124 (125
    // refusé), un complément limité aux majuscules, le point ou le tiret refusés dans le complément.
    test('l’adresse électronique de facturation s’écrit SIREN ou SIREN_complément, jusqu’à 125 caractères, points, tirets et minuscules compris', async () => {
      const siren = await sirenLibre();
      const client = await insererClient({ siren });
      for (const adresse of [siren, `${siren}_A`, `${siren}_achats.siege-paris_2`, `${siren}_${'x'.repeat(115)}`]) {
        await ok(modifier(client.id, { adresseFacturationElectronique: adresse }));
        assert.equal((await identiteEnBase(client.id)).adresseFacturationElectronique, adresse, `${adresse.length} caractères : ${adresse.slice(0, 30)}`);
      }
      assert.equal(`${siren}_${'x'.repeat(115)}`.length, 125);
    });

    // Choix 16 : « Champs nouveaux du client lisibles par clients:read, comme les champs actuels » ; contrat : « Les réponses
    // rendent typeClient, siret et adresseFacturationElectronique pour un client, codePays et pays pour un site, en session comme
    // par clients:read » ; depuis le lot FE-2a-1, codePays seul (contrat de FE-2a-1, « Réponses qui perdent pays »). Écarte un
    // champ filtré pour la clé ou pour un compte qui lit sans gérer.
    test('la clé clients:read et chaque compte qui lit l’annuaire lisent le type, le SIRET, l’adresse électronique de facturation et le code pays des sites, en fiche et en liste', async () => {
      const siren = await sirenLibre();
      const raisonSociale = `TEST FE-1c lecture ${suffixe()}`;
      const client = await insererClient({ raisonSociale, typeClient: 'ASSOCIATION', siren, siret: siretDe(siren), tvaIntra: `FR27${siren}`, adresseFacturationElectronique: `${siren}_LECTURE` });
      const site = await insererSite(client.id, { codePays: 'BE' });
      const attendu = { typeClient: 'ASSOCIATION', siren, siret: siretDe(siren), tvaIntra: `FR27${siren}`, adresseFacturationElectronique: `${siren}_LECTURE` };
      const verifier = (corps, quoi) => {
        for (const champ of CHAMPS_IDENTITE) assert.equal(corps[champ], attendu[champ], `${quoi} : ${champ}`);
        assert.equal(Object.hasOwn(corps, 'sansSiret'), false, `${quoi} : plus de sansSiret`);
        const lu = corps.sites.find((s) => s.id === site.id);
        assert.equal(lu?.codePays, 'BE', `${quoi} : site`);
        assert.equal(Object.hasOwn(lu, 'pays'), false, `${quoi} : site sans pays (FE-2a-1)`);
      };
      // Le responsable n'a pas clients:read (droits/permissions.ts) : il reçoit 403, comme avant le lot.
      const lecteurs = [...GESTION, ...SANS_GESTION].map(([cle]) => cle).filter((cle) => cle !== 'RESP');
      for (const [quoi, auth, porte] of [['clé clients:read', cles.lecture, '/api/v1'], ['clé clients:read et clients:write', cles.lectureEcriture, '/api/v1'],
        ['SA', sa(), '/api'], ...lecteurs.map((cle) => [cle, comptes[cle].auth, '/api'])]) {
        verifier(await ok(lireClient(client.id, auth, porte)), `${quoi}, fiche`);
        const liste = await ok(appeler('get', `${porte}/clients?q=${encodeURIComponent(raisonSociale)}`, undefined, auth));
        assert.equal(liste.clients.length, 1, `${quoi}, liste`);
        verifier(liste.clients[0], `${quoi}, liste`);
      }
      assert.equal((await lireClient(client.id, comptes.RESP.auth)).status, 403, 'RESP sans clients:read');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 2 : refus en 400, message exact, rien d'écrit
    // ------------------------------------------------------------------------------------------------------------------

    // T3 ; choix 11 et contrat : « sansSiret envoyé (création ou modification, session ou clé, quelle que soit sa valeur) » est
    // refusé ; cadrage : « clientPayload ignorant les champs inconnus, un sansSiret: true créerait sinon, en silence, un client
    // B2B_FRANCE ». Écarte un champ ignoré (201 ou 200), un refus limité à `true`, à la création, ou à la porte de session.
    test('T3 : sansSiret envoyé, quelle que soit sa valeur, à la création et à la modification, en session et par clé : 400 au message exact, rien d’écrit', async () => {
      const client = await insererClient({ siren: await sirenLibre() });
      const particulier = await insererClient({ typeClient: 'PARTICULIER' });
      for (const valeur of [true, false, null, 'oui']) {
        for (const [quoi, auth, porte] of [['SA', sa(), '/api'], ['AT', comptes.AT.auth, '/api'], ['clé clients:write', cles.ecriture, '/api/v1']]) {
          await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c sansSiret ${suffixe()}`, sansSiret: valeur }, auth, porte), 400, MESSAGES.sansSiret, `création, ${quoi}, sansSiret ${JSON.stringify(valeur)}`);
          await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c sansSiret particulier ${suffixe()}`, typeClient: 'PARTICULIER', sansSiret: valeur }, auth, porte), 400, MESSAGES.sansSiret, `création avec type, ${quoi}, sansSiret ${JSON.stringify(valeur)}`);
          await sansEcriture(() => modifier(client.id, { sansSiret: valeur }, auth, porte), 400, MESSAGES.sansSiret, `modification, ${quoi}, sansSiret ${JSON.stringify(valeur)}`);
          await sansEcriture(() => modifier(particulier.id, { sansSiret: valeur, nomCommercial: 'TEST Nom refusé' }, auth, porte), 400, MESSAGES.sansSiret, `modification d’un particulier, ${quoi}, sansSiret ${JSON.stringify(valeur)}`);
        }
      }
    });

    // Contrat : « Type hors liste » ; libellés des types. Écarte une liste ouverte, un code en minuscules admis, un libellé pris
    // pour le code, un type non textuel admis.
    test('un type de client hors des six valeurs est refusé en 400 au message exact, à la création et à la modification, en session et par clé, sans rien écrire', async () => {
      const client = await insererClient();
      for (const typeClient of ['AUTRE', 'b2b_france', 'Particulier', 'B2B France', 'ENTREPRISE', 1, true]) {
        for (const [quoi, auth, porte] of [['SA', sa(), '/api'], ['clé', cles.ecriture, '/api/v1']]) {
          await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c type refusé ${suffixe()}`, typeClient }, auth, porte), 400, MESSAGES.type, `création, ${quoi}, type ${JSON.stringify(typeClient)}`);
        }
        await sansEcriture(() => modifier(client.id, { typeClient, nomCommercial: 'TEST Nom refusé' }), 400, MESSAGES.type, `modification, type ${JSON.stringify(typeClient)}`);
      }
    });

    // Critère 2 : « un particulier avec un SIREN » ; contrat : « Particulier avec SIREN, sur l'état final ». Écarte un contrôle
    // limité à la requête (type changé seul sur une fiche qui garde son SIREN, SIREN saisi seul sur un particulier), et un
    // contrôle laissé à la seule contrainte de la base (500).
    test('un particulier avec un SIREN est refusé sur l’état final : dans la même requête, type changé sur une fiche qui garde son SIREN, SIREN saisi sur un particulier', async () => {
      const siren = await sirenLibre();
      for (const [quoi, auth, porte] of [['SA', sa(), '/api'], ['clé', cles.ecriture, '/api/v1']]) {
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c particulier avec SIREN ${suffixe()}`, typeClient: 'PARTICULIER', siren }, auth, porte), 400, MESSAGES.particulierSiren, `création, ${quoi}`);
      }
      const pro = await insererClient({ siren });
      await sansEcriture(() => modifier(pro.id, { typeClient: 'PARTICULIER' }), 400, MESSAGES.particulierSiren, 'type particulier sur une fiche au SIREN');
      await sansEcriture(() => modifier(pro.id, { typeClient: 'PARTICULIER', siren: neuviemeChange(siren) }), 400, MESSAGES.particulierSiren, 'type particulier et SIREN');
      const particulier = await insererClient({ typeClient: 'PARTICULIER' });
      const sirenSaisi = await sirenLibre();
      await sansEcriture(() => modifier(particulier.id, { siren: sirenSaisi }, comptes.AT.auth), 400, MESSAGES.particulierSiren, 'SIREN saisi sur un particulier');
      // Témoins : passer en particulier en vidant le SIREN, et revenir en B2B France en saisissant un SIREN, dans une requête.
      await ok(modifier(pro.id, { typeClient: 'PARTICULIER', siren: '' }));
      assert.deepEqual([(await identiteEnBase(pro.id)).typeClient, (await identiteEnBase(pro.id)).siren], ['PARTICULIER', null]);
      await ok(modifier(pro.id, { typeClient: 'B2B_FRANCE', siren }));
      assert.deepEqual([(await identiteEnBase(pro.id)).typeClient, (await identiteEnBase(pro.id)).siren], ['B2B_FRANCE', siren]);
    });

    // Fiche : « SIRET contrôlé (14 chiffres, SIREN en tête, BR-FR-09) » ; contrat : « SIRET qui n'a pas 14 chiffres ». Écarte un
    // SIRET de 13 ou 15 chiffres admis, une lettre admise, un SIREN admis comme SIRET.
    test('un SIRET qui n’a pas quatorze chiffres est refusé en 400 au message exact, en session et par clé, sans rien écrire', async () => {
      const siren = await sirenLibre();
      const client = await insererClient({ siren });
      for (const siret of [siretDe(siren).slice(0, 13), `${siretDe(siren)}0`, `${siren}0001A`, siren, 'TEST-SIRET']) {
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c SIRET refusé ${suffixe()}`, siren: neuviemeChange(siren), siret }, sa()), 400, MESSAGES.siretFormat, `création, SIRET ${siret}`);
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c SIRET refusé ${suffixe()}`, siren: neuviemeChange(siren), siret }, cles.ecriture, '/api/v1'), 400, MESSAGES.siretFormat, `création par clé, SIRET ${siret}`);
        await sansEcriture(() => modifier(client.id, { siret, telephone: '02 31 99 99 99' }, comptes.DIR.auth), 400, MESSAGES.siretFormat, `modification, SIRET ${siret}`);
      }
    });

    // Critère 2 : « un SIRET sans SIREN ou d'un autre SIREN » ; T1 : « changer après coup le SIREN d'un client qui porte un
    // SIRET » ; contrat : « sur l'état final ». Écarte un contrôle limité aux requêtes qui envoient les deux champs, une
    // comparaison sur 8 chiffres, un contrôle contre la seule fiche (qui refuserait le changement cohérent des deux), un SIRET
    // admis pour un particulier.
    test('T1 : un SIRET sans SIREN ou d’un autre SIREN est refusé sur l’état final, dans la même requête ou après coup, sans rien écrire ; SIREN et SIRET changés ensemble sont admis', async () => {
      const siren = await sirenLibre();
      const autre = await sirenLibre();
      for (const [quoi, auth, porte] of [['SA', sa(), '/api'], ['clé', cles.ecriture, '/api/v1']]) {
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c SIRET sans SIREN ${suffixe()}`, siret: siretDe(siren) }, auth, porte), 400, MESSAGES.siretSansSiren, `création sans SIREN, ${quoi}`);
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c SIRET particulier ${suffixe()}`, typeClient: 'PARTICULIER', siret: siretDe(siren) }, auth, porte), 400, MESSAGES.siretSansSiren, `particulier avec SIRET, ${quoi}`);
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c SIRET autre SIREN ${suffixe()}`, siren, siret: siretDe(autre) }, auth, porte), 400, MESSAGES.siretAutreSiren, `création, SIRET d’un autre SIREN, ${quoi}`);
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c SIRET 9e chiffre ${suffixe()}`, siren, siret: siretDe(neuviemeChange(siren)) }, auth, porte), 400, MESSAGES.siretAutreSiren, `création, SIRET qui ne diffère qu’au 9e chiffre, ${quoi}`);
      }
      // Après coup, sur une fiche existante.
      const sansSiren = await insererClient();
      await sansEcriture(() => modifier(sansSiren.id, { siret: siretDe(siren) }), 400, MESSAGES.siretSansSiren, 'SIRET sur une fiche sans SIREN');
      const avecSiret = await insererClient({ siren, siret: siretDe(siren) });
      await sansEcriture(() => modifier(avecSiret.id, { siren: autre }), 400, MESSAGES.siretAutreSiren, 'SIREN changé sur une fiche au SIRET');
      await sansEcriture(() => modifier(avecSiret.id, { siren: neuviemeChange(siren) }), 400, MESSAGES.siretAutreSiren, 'SIREN changé au 9e chiffre');
      await sansEcriture(() => modifier(avecSiret.id, { siren: '' }, comptes.AT.auth), 400, MESSAGES.siretSansSiren, 'SIREN vidé sur une fiche au SIRET');
      await sansEcriture(() => modifier(avecSiret.id, { siret: siretDe(autre) }), 400, MESSAGES.siretAutreSiren, 'SIRET d’un autre SIREN sur une fiche au SIREN');
      // État final cohérent : SIREN et SIRET changés ensemble, puis vidés ensemble.
      await ok(modifier(avecSiret.id, { siren: autre, siret: siretDe(autre, '00031') }));
      assert.deepEqual([(await identiteEnBase(avecSiret.id)).siren, (await identiteEnBase(avecSiret.id)).siret], [autre, siretDe(autre, '00031')]);
      await ok(modifier(avecSiret.id, { siren: '', siret: '' }));
      assert.deepEqual([(await identiteEnBase(avecSiret.id)).siren, (await identiteEnBase(avecSiret.id)).siret], [null, null]);
    });

    // Critère 2 : « une TVA mal formée » ; section 3 : « préfixe d'un État membre [...] puis 2 à 12 caractères [0-9A-Z+*] ; pour
    // FR : ^FR[0-9A-Z]{2}\d{9}$ ». Chaque refus écarte une lecture : FR à 8 ou 10 chiffres après la clé, lettre dans le SIREN de
    // FR, préfixe d'un État non membre (GB, US) ou code ISO de la Grèce (GR, et non EL), bornes 2 et 12, caractère hors liste,
    // numéro sans préfixe. La TVA est libre aujourd'hui (clients/metier.ts:38-39) : chaque refus est nouveau.
    test('une TVA intracommunautaire mal formée est refusée en 400 au message exact, à la création et à la modification, en session et par clé, sans rien écrire', async () => {
      const client = await insererClient({ siren: await sirenLibre() });
      for (const tvaIntra of ['FR2784584584', 'FR278458458450', 'FR27A45845845', 'GB123456789', 'US123456789', 'GR123456789', 'DE1', 'DE1234567890123', 'DE12345678#', '845845845', 'F']) {
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c TVA refusée ${suffixe()}`, tvaIntra }, cles.ecriture, '/api/v1'), 400, MESSAGES.tva, `création par clé, TVA ${tvaIntra}`);
        await sansEcriture(() => modifier(client.id, { tvaIntra, nomCommercial: 'TEST Nom refusé' }, comptes['AD-COM'].auth), 400, MESSAGES.tva, `modification, TVA ${tvaIntra}`);
      }
      await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c TVA refusée ${suffixe()}`, typeClient: 'PARTICULIER', tvaIntra: 'GB123456789' }), 400, MESSAGES.tva, 'création d’un particulier, TVA GB');
    });

    // Critère 2 : « une adresse BT-49 qui ne commence pas par le SIREN » ; contrat : longueur ou caractères ; sans SIREN ; ni
    // SIREN ni SIREN_… ; sur l'état final ; T1 : « changer après coup le SIREN d'un client qui porte [...] une adresse BT-49 ».
    // Écarte : 126 caractères admis ; arobase, espace ou accent admis ; une adresse sans SIREN admise (particulier compris) ; le
    // SIREN cherché n'importe où dans l'adresse, ou comme simple préfixe sans tiret bas (`SIRENACHATS`), un tiret au lieu du
    // tiret bas, un complément vide (`SIREN_`) ; le SIREN d'un autre client, ou celui d'avant le changement.
    test('T1 : une adresse électronique de facturation mal formée, sans SIREN, ou qui ne s’écrit pas SIREN ou SIREN_complément, est refusée en 400 au message exact, dans la même requête ou après coup, sans rien écrire', async () => {
      const siren = await sirenLibre();
      const autre = await sirenLibre();
      const client = await insererClient({ siren });
      for (const adresse of [`${siren}_${'A'.repeat(116)}`, `${siren}@exemple.fr`, `${siren} ACHATS`, `${siren}_achats_é`, `${siren}_A/B`]) {
        await sansEcriture(() => modifier(client.id, { adresseFacturationElectronique: adresse }), 400, MESSAGES.adresseFormat, `adresse ${adresse.slice(0, 24)} (${adresse.length} caractères)`);
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c adresse refusée ${suffixe()}`, siren: autre, adresseFacturationElectronique: adresse.replace(siren, autre) }, cles.ecriture, '/api/v1'), 400, MESSAGES.adresseFormat, `création par clé, adresse de ${adresse.length} caractères`);
      }
      for (const adresse of ['ACHATS', autre, `${autre}_ACHATS`, `${siren}ACHATS`, `${siren}_`, `${siren}-ACHATS`, `_${siren}`, `X${siren}`, `${siren.slice(0, 8)}_ACHATS`, `ACHATS_${siren}`]) {
        await sansEcriture(() => modifier(client.id, { adresseFacturationElectronique: adresse }, comptes.AT.auth), 400, MESSAGES.adresseSiren, `adresse ${adresse}`);
      }
      await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c adresse d’un autre SIREN ${suffixe()}`, siren, adresseFacturationElectronique: `${autre}_X` }), 400, MESSAGES.adresseSiren, 'création, adresse d’un autre SIREN');
      // Sans SIREN : création, particulier, fiche sans SIREN, SIREN vidé.
      for (const [quoi, auth, porte] of [['SA', sa(), '/api'], ['clé', cles.ecriture, '/api/v1']]) {
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c adresse sans SIREN ${suffixe()}`, adresseFacturationElectronique: `${siren}_X` }, auth, porte), 400, MESSAGES.adresseSansSiren, `création sans SIREN, ${quoi}`);
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c adresse particulier ${suffixe()}`, typeClient: 'PARTICULIER', adresseFacturationElectronique: 'ACHATS' }, auth, porte), 400, MESSAGES.adresseSansSiren, `particulier avec adresse, ${quoi}`);
      }
      const sansSiren = await insererClient({ typeClient: 'B2B_UE' });
      await sansEcriture(() => modifier(sansSiren.id, { adresseFacturationElectronique: `${siren}_X` }), 400, MESSAGES.adresseSansSiren, 'adresse sur une fiche sans SIREN');
      const avecAdresse = await insererClient({ siren: autre, adresseFacturationElectronique: `${autre}_ACHATS` });
      await sansEcriture(() => modifier(avecAdresse.id, { siren: '' }), 400, MESSAGES.adresseSansSiren, 'SIREN vidé sur une fiche à l’adresse');
      // Après coup : SIREN changé sur une fiche dont l'adresse porte l'ancien.
      const nouveau = await sirenLibre();
      await sansEcriture(() => modifier(avecAdresse.id, { siren: nouveau }, comptes.DIR.auth), 400, MESSAGES.adresseSiren, 'SIREN changé sur une fiche à l’adresse');
      await sansEcriture(() => modifier(avecAdresse.id, { siren: neuviemeChange(autre) }), 400, MESSAGES.adresseSiren, 'SIREN changé au 9e chiffre');
      await sansEcriture(() => modifier(avecAdresse.id, { typeClient: 'PARTICULIER', siren: '', adresseFacturationElectronique: `${autre}_ACHATS` }), 400, MESSAGES.adresseSansSiren, 'particulier qui garde l’adresse');
      // Témoins : SIREN et adresse changés ensemble ; adresse vidée puis SIREN vidé.
      await ok(modifier(avecAdresse.id, { siren: nouveau, adresseFacturationElectronique: nouveau }));
      assert.deepEqual([(await identiteEnBase(avecAdresse.id)).siren, (await identiteEnBase(avecAdresse.id)).adresseFacturationElectronique], [nouveau, nouveau]);
      await ok(modifier(avecAdresse.id, { adresseFacturationElectronique: '', siren: '' }));
      assert.deepEqual([(await identiteEnBase(avecAdresse.id)).siren, (await identiteEnBase(avecAdresse.id)).adresseFacturationElectronique], [null, null]);
    });

    // T1 : « contrôle sur l'état final, sous verrou » ; contrat : « FOR UPDATE sur la ligne Client ». Une transaction tient la
    // fiche ; la requête, cohérente avec la fiche lue avant le verrou, attend ; la transaction change le SIREN et valide : la
    // requête, jugée sur la fiche relue sous le verrou, est refusée. Écarte une lecture de la fiche avant le verrou : l'adresse,
    // que la base ne rapproche pas du SIREN, serait écrite à côté d'un autre SIREN (c'est ce cas qui tue le mutant). Le SIRET et
    // le SIREN d'un particulier seraient, eux, refusés par les contraintes de la base, dont le filet de l'API
    // (messageContrainteClient) rend le même message : ces deux cas prouvent le refus et l'absence d'écriture, pas le verrou.
    test('T1 : le contrôle porte sur la fiche verrouillée : un SIREN changé pendant l’attente fait refuser le SIRET et l’adresse électronique envoyés', async () => {
      for (const [quoi, corps, message] of [
        ['SIRET', (s) => ({ siret: siretDe(s) }), MESSAGES.siretAutreSiren],
        ['adresse électronique', (s) => ({ adresseFacturationElectronique: `${s}_VERROU` }), MESSAGES.adresseSiren],
      ]) {
        const siren = await sirenLibre();
        const autre = await sirenLibre();
        const client = await insererClient({ siren });
        const res = await sousVerrou(client.id, () => modifier(client.id, corps(siren)), (tx) => tx.$executeRaw`UPDATE "Client" SET "siren" = ${autre} WHERE "id" = ${client.id}`);
        assert.equal(res.status, 400, `${quoi} : ${JSON.stringify(res.body)}`);
        assert.equal(res.body.error, message, quoi);
        assert.deepEqual(await identiteEnBase(client.id), { typeClient: 'B2B_FRANCE', siren: autre, siret: null, tvaIntra: null, adresseFacturationElectronique: null }, `${quoi} : rien d’écrit`);
        assert.equal((await journal(client.id)).length, 0, `${quoi} : aucune entrée`);
        // Témoin : sans changement concurrent, le même envoi est admis.
        const temoin = await insererClient({ siren: await sirenLibre() });
        await ok(modifier(temoin.id, corps((await ligneClient(temoin.id)).siren)));
      }
      // Le type changé en particulier pendant l'attente fait refuser un SIREN envoyé.
      const client = await insererClient({ typeClient: 'B2B_UE' });
      const sirenEnvoye = await sirenLibre();
      const res = await sousVerrou(client.id, () => modifier(client.id, { siren: sirenEnvoye }), (tx) => tx.$executeRaw`UPDATE "Client" SET "typeClient" = 'PARTICULIER' WHERE "id" = ${client.id}`);
      assert.equal(res.status, 400, JSON.stringify(res.body));
      assert.equal(res.body.error, MESSAGES.particulierSiren);
      assert.deepEqual([(await identiteEnBase(client.id)).typeClient, (await identiteEnBase(client.id)).siren], ['PARTICULIER', null]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Sites : code pays (critère 2 ; choix 12)
    // ------------------------------------------------------------------------------------------------------------------

    // Contrat de FE-1c : « code pays d'un site : FR par défaut » ; « Formulaire de site : liste des pays, « France »
    // présélectionnée ». Depuis le lot FE-2a-1 (réponse Q13 A de Nelson du 06-12-2026), le code est la seule source : le serveur
    // n'enregistre ni ne rend plus de libellé (contrat de FE-2a-1). Le client a d'abord un site français désigné site de
    // facturation, pour que les sites créés ici ne changent pas le pays du site de facturation retenu (#801, prouvé par
    // pays-codes.test.mjs). Écarte un code par défaut autre que FR, un code changé en un autre, un libellé encore rendu.
    test('un site se crée avec son code pays, sans libellé ; sans code, FR ; un changement de code est enregistré, une modification sans code le garde', async () => {
      const client = await insererClient({ siren: await sirenLibre() });
      await insererSite(client.id, { nom: 'TEST Site de facturation FE-1c', estSiteFacturation: true });
      for (const codePays of ['FR', 'BE', 'DE', 'CH', 'GB', 'CI', 'US', 'RE']) {
        for (const [quoi, auth, porte] of [['SA', sa(), '/api'], ['clé', cles.ecriture, '/api/v1']]) {
          const res = await ecrit(() => creerSite(client.id, { nom: `TEST Site ${codePays} ${quoi} ${suffixe()}`, adresse: '1 rue du Pays', codePostal: '1000', ville: 'Ville', codePays }, auth, porte), `${quoi}, ${codePays}`, client.id, ['ClientSite'], 201);
          assert.equal(res.res.body.codePays, codePays, `${quoi}, ${codePays} : réponse`);
          assert.equal(Object.hasOwn(res.res.body, 'pays'), false, `${quoi}, ${codePays} : réponse sans pays`);
          assert.equal((await ligneSite(res.res.body.id)).codePays, codePays, `${quoi}, ${codePays} : base`);
          assert.equal(res.entrees.length, 0, `${quoi}, ${codePays} : création d’un site non journalisée`);
        }
      }
      const parDefaut = await ok(creerSite(client.id, { nom: `TEST Site sans code ${suffixe()}`, adresse: '1 rue du Pays', codePostal: '14000', ville: 'Caen' }), 201);
      assert.equal(parDefaut.codePays, 'FR');
      assert.equal(Object.hasOwn(parDefaut, 'pays'), false);
      await ok(modifierSite(client.id, parDefaut.id, { codePays: 'LU' }));
      assert.equal((await ligneSite(parDefaut.id)).codePays, 'LU');
      await ok(modifierSite(client.id, parDefaut.id, { codePays: 'DE' }));
      assert.equal((await ligneSite(parDefaut.id)).codePays, 'DE');
      // Une modification sans code pays le garde.
      await ok(modifierSite(client.id, parDefaut.id, { ville: 'Berlin' }));
      assert.equal((await ligneSite(parDefaut.id)).codePays, 'DE');
    });

    // Critère 2 : « ZZ » ; contrat : « ZZ, EU, QO et XK sont refusés » ; « Un code de cette liste [EN16931] qui n'est pas attribué
    // par ISO 3166-1 (par exemple 1A ou XI) est écarté ». Écarte une liste prise d'Intl.DisplayNames (qui accepte XK, EU, ZZ, QO),
    // la liste EN16931 non filtrée (1A, XI), un code alpha-3, un code non textuel.
    test('un code pays hors de la liste ISO 3166-1 alpha-2 est refusé en 400 au message exact, à la création et à la modification d’un site, en session et par clé, sans rien écrire', async () => {
      const client = await insererClient({ siren: await sirenLibre() });
      const site = await insererSite(client.id);
      for (const codePays of ['ZZ', 'EU', 'QO', 'XK', 'XI', '1A', 'FRA', 'UK', 'EL', 33]) {
        for (const [quoi, auth, porte] of [['SA', sa(), '/api'], ['AT', comptes.AT.auth, '/api'], ['clé', cles.ecriture, '/api/v1']]) {
          await sansEcriture(() => creerSite(client.id, { nom: `TEST Site refusé ${suffixe()}`, adresse: '1 rue A', codePostal: '1000', ville: 'Ville', codePays }, auth, porte), 400, MESSAGES.codePays, `création, ${quoi}, code ${codePays}`);
        }
        await sansEcriture(() => modifierSite(client.id, site.id, { codePays, ville: 'Ailleurs' }), 400, MESSAGES.codePays, `modification, code ${codePays}`);
      }
    });

    // Choix 12 de FE-1c : « pays libre ou incohérent refusé ». Lot FE-2a-1 : REFUS_PAYS_SEUL et REFUS_PAYS_INCOHERENT supprimés ;
    // « pays envoyé → 400, sans écriture : pour un site en session et par clé (REFUS_PAYS_SITE ; seul, null ou concordant) »
    // (contrat de FE-2a-1, critère 4). Écarte un `pays` libre encore admis, un `pays` concordant admis (lecture de FE-1c), les
    // anciens messages.
    test('un pays envoyé, seul, concordant avec son code ou non, est refusé en 400 au message de FE-2a-1, à la création et à la modification d’un site, en session et par clé, sans rien écrire', async () => {
      const client = await insererClient({ siren: await sirenLibre() });
      const site = await insererSite(client.id);
      for (const pays of ['Belgique', 'France', 'Pays imaginaire']) {
        for (const [quoi, auth, porte] of [['SA', sa(), '/api'], ['clé', cles.ecriture, '/api/v1']]) {
          await sansEcriture(() => creerSite(client.id, { nom: `TEST Site pays seul ${suffixe()}`, adresse: '1 rue A', codePostal: '1000', ville: 'Ville', pays }, auth, porte), 400, MESSAGES.paysSite, `création, ${quoi}, pays seul ${pays}`);
        }
        await sansEcriture(() => modifierSite(client.id, site.id, { pays, ville: 'Ailleurs' }), 400, MESSAGES.paysSite, `modification, pays seul ${pays}`);
      }
      for (const [codePays, pays] of [['BE', 'France'], ['FR', 'Belgique'], ['BE', 'belgique'], ['DE', 'Germany'], ['FR', 'FR'], ['BE', 'Belgique'], ['FR', 'France'], ['BE', '  Belgique ']]) {
        for (const [quoi, auth, porte] of [['SA', sa(), '/api'], ['clé', cles.ecriture, '/api/v1']]) {
          await sansEcriture(() => creerSite(client.id, { nom: `TEST Site incohérent ${suffixe()}`, adresse: '1 rue A', codePostal: '1000', ville: 'Ville', codePays, pays }, auth, porte), 400, MESSAGES.paysSite, `création, ${quoi}, ${codePays} et ${pays}`);
        }
        await sansEcriture(() => modifierSite(client.id, site.id, { codePays, pays }), 400, MESSAGES.paysSite, `modification, ${codePays} et ${pays}`);
      }
      assert.equal((await ligneSite(site.id)).codePays, 'FR');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Clé d'intégration (choix 13 ; critère 4 : « Une clé reçoit 403 sur une modification »)
    // ------------------------------------------------------------------------------------------------------------------

    // T3 : « création par clé avec chacun des six types » ; choix 13 : « elle crée un client avec son identité fiscale, avec
    // chacun des six types ; la création n'est pas journalisée ». Écarte une création par clé refusée ou limitée à B2B_FRANCE,
    // une identité ignorée à la création par clé, une entrée de journal sans compte auteur. Depuis le lot FE-2d-2 (Q4 A (4)), le
    // particulier est créé sans TVA (il portait une TVA belge, refusée désormais : test « Q4 A (4) », plus haut).
    test('T3 : une clé clients:write crée un client avec chacun des six types et son identité fiscale, et un site avec son code pays, sans entrée au journal', async () => {
      for (const typeClient of TYPES) {
        for (const [quoi, cle] of [['clé clients:write', cles.ecriture], ['clé clients:read et clients:write', cles.lectureEcriture]]) {
          const siren = typeClient === 'PARTICULIER' ? null : await sirenLibre();
          const identite = siren
            ? { typeClient, siren, siret: siretDe(siren), tvaIntra: `FR27${siren}`, adresseFacturationElectronique: `${siren}_CLE` }
            : { typeClient };
          const corps = { raisonSociale: `TEST FE-1c ${typeClient} par ${quoi} ${suffixe()}`, ...identite };
          const avant = await empreinte();
          const res = await creer(corps, cle, '/api/v1');
          assert.equal(res.status, 201, `${quoi}, ${typeClient} : ${JSON.stringify(res.body)}`);
          assert.deepEqual(tablesChangees(avant, await empreinte()), ['Client'], `${quoi}, ${typeClient} : seule la fiche est écrite`);
          const attendu = Object.fromEntries(CHAMPS_IDENTITE.map((c) => [c, corps[c] ?? null]));
          assert.deepEqual(await identiteEnBase(res.body.id), attendu, `${quoi}, ${typeClient} : base`);
          for (const champ of CHAMPS_IDENTITE) assert.equal(res.body[champ], attendu[champ], `${quoi}, ${typeClient} : réponse, ${champ}`);
          const site = await ecrit(() => creerSite(res.body.id, { nom: 'TEST Site par clé', adresse: '1 rue de la Clé', codePostal: '1000', ville: 'Bruxelles', codePays: 'BE' }, cle, '/api/v1'), `${quoi}, site`, res.body.id, ['ClientSite'], 201);
          assert.equal(site.res.body.codePays, 'BE');
          assert.equal(Object.hasOwn(site.res.body, 'pays'), false, 'réponse sans pays (FE-2a-1)');
          assert.equal((await journal(res.body.id)).length, 0, `${quoi}, ${typeClient} : aucune entrée`);
        }
      }
    });

    // Choix 13 et contrat : « Elle reçoit 403 si une modification change le type, le SIREN, le SIRET, la TVA, l'adresse
    // électronique de facturation ou le code pays d'un site » ; « Un renvoi des mêmes valeurs (après normalisation) est
    // accepté ». C'est un changement de comportement (une clé modifiait le SIREN et la TVA). Écarte : un champ oublié par la
    // garde ; une garde qui compare la saisie brute (renvoi mis en forme refusé) ; une écriture partielle des autres champs du
    // corps refusé ; un vidage admis (null est un changement) ; la garde limitée au client (site oublié).
    test('une clé clients:write reçoit 403 au message exact dès qu’une modification change le type, le SIREN, le SIRET, la TVA, l’adresse électronique de facturation ou le code pays d’un site, sans rien écrire ; un renvoi des mêmes valeurs est accepté', async () => {
      const siren = await sirenLibre();
      const autre = await sirenLibre();
      const client = await insererClient({ siren, siret: siretDe(siren), tvaIntra: `FR27${siren}`, adresseFacturationElectronique: `${siren}_CLE` });
      const site = await insererSite(client.id);
      const changements = [
        ['type', { typeClient: 'B2B_UE' }], ['type en association', { typeClient: 'ASSOCIATION' }],
        ['SIREN et SIRET cohérents', { siren: autre, siret: siretDe(autre), adresseFacturationElectronique: autre }],
        ['SIRET', { siret: siretDe(siren, '00025') }], ['SIRET vidé', { siret: '' }], ['SIRET à null', { siret: null }],
        ['TVA', { tvaIntra: `FR28${siren}` }], ['TVA vidée', { tvaIntra: '' }],
        ['adresse', { adresseFacturationElectronique: `${siren}_AUTRE` }], ['adresse vidée', { adresseFacturationElectronique: '' }],
        ['adresse et nom commercial', { adresseFacturationElectronique: siren, nomCommercial: 'TEST Nom par clé refusé' }],
      ];
      for (const [quoi, corps] of changements) {
        for (const [nom, cle] of [['clé clients:write', cles.ecriture], ['clé clients:read et clients:write', cles.lectureEcriture]]) {
          await sansEcriture(() => modifier(client.id, corps, cle, '/api/v1'), 403, MESSAGES.cle, `${nom}, ${quoi}`);
        }
      }
      // SIREN vidé sur une fiche sans SIRET ni adresse, type changé sur un particulier.
      const sirenSimple = await sirenLibre();
      const simple = await insererClient({ siren: sirenSimple });
      await sansEcriture(() => modifier(simple.id, { siren: '' }, cles.ecriture, '/api/v1'), 403, MESSAGES.cle, 'SIREN vidé');
      await sansEcriture(() => modifier(simple.id, { siren: neuviemeChange(sirenSimple) }, cles.ecriture, '/api/v1'), 403, MESSAGES.cle, 'SIREN changé');
      const particulier = await insererClient({ typeClient: 'PARTICULIER' });
      await sansEcriture(() => modifier(particulier.id, { typeClient: 'B2B_HORS_UE' }, cles.ecriture, '/api/v1'), 403, MESSAGES.cle, 'particulier passé en B2B hors UE');
      await sansEcriture(() => modifier(particulier.id, { tvaIntra: 'BE0123456789' }, cles.ecriture, '/api/v1'), 403, MESSAGES.cle, 'TVA ajoutée à un particulier');
      // Code pays d'un site, seul ou avec un autre champ (un corps qui porte `pays` est refusé en 400 depuis FE-2a-1).
      for (const corps of [{ codePays: 'BE' }, { codePays: 'BE', ville: 'Bruxelles' }, { codePays: 'DE', nom: 'TEST Site renommé par clé' }]) {
        await sansEcriture(() => modifierSite(client.id, site.id, corps, cles.ecriture, '/api/v1'), 403, MESSAGES.cle, `site, ${JSON.stringify(corps)}`);
      }
      // Renvoi des mêmes valeurs, telles quelles ou mises en forme, avec un autre champ : 200, la fiche écrite, aucune entrée.
      const groupe = `${siren.slice(0, 3)} ${siren.slice(3, 6)} ${siren.slice(6)}`;
      for (const [quoi, corps] of [
        ['valeurs identiques', { typeClient: 'B2B_FRANCE', siren, siret: siretDe(siren), tvaIntra: `FR27${siren}`, adresseFacturationElectronique: `${siren}_CLE`, nomCommercial: `TEST Nom par clé ${suffixe()}` }],
        ['valeurs mises en forme', { siren: groupe, siret: `${groupe} 00017`, tvaIntra: `fr27 ${groupe}`, adresseFacturationElectronique: `  ${siren}_CLE `, telephone: `02 31 ${String(rang).padStart(2, '0')} 00 00` }],
      ]) {
        const { entrees } = await ecrit(() => modifier(client.id, corps, cles.ecriture, '/api/v1'), `clé, ${quoi}`, client.id, ['Client']);
        assert.equal(entrees.length, 0, `clé, ${quoi} : aucune entrée`);
      }
      assert.deepEqual(await identiteEnBase(client.id), { typeClient: 'B2B_FRANCE', siren, siret: siretDe(siren), tvaIntra: `FR27${siren}`, adresseFacturationElectronique: `${siren}_CLE` });
      const { entrees } = await ecrit(() => modifierSite(client.id, site.id, { codePays: 'FR', nom: `TEST Site renommé par clé ${suffixe()}` }, cles.ecriture, '/api/v1'), 'clé, site, même code', client.id, ['ClientSite']);
      assert.equal(entrees.length, 0);
      // Particulier : renvoi du type et des vides.
      await ok(modifier(particulier.id, { typeClient: 'PARTICULIER', siren: '', siret: null, tvaIntra: '', adresseFacturationElectronique: '', nomCommercial: 'TEST Nom par clé' }, cles.ecriture, '/api/v1'));
      // La clé clients:read reçoit le refus de scope, avant celui du lot.
      await sansEcriture(() => modifier(client.id, { typeClient: 'B2B_UE' }, cles.lecture, '/api/v1'), 403, MESSAGES.scopeEcriture, 'clé clients:read');
    });

    // Ordre des refus d'une clé (choix 13 ; ordre du code, clients/routes.ts, modifierClient et modifierSite) : une modification
    // qui change l'identité et dont l'état final serait refusé reçoit le 403 de la clé ; une saisie mal formée reçoit le 400 de
    // son format, lu avant la garde. Écarte une garde placée après le contrôle de l'état final (400 au lieu de 403, mutant M04 de
    // l'audit des droits) et une garde placée avant la lecture de la saisie (403 au lieu de 400).
    test('ordre des refus d’une clé : 403 avant le contrôle de l’état final, 400 au format pour une saisie mal formée, sans rien écrire', async () => {
      const siren = await sirenLibre();
      const autre = await sirenLibre();
      const client = await insererClient({ siren, siret: siretDe(siren), adresseFacturationElectronique: `${siren}_ORDRE` });
      const site = await insererSite(client.id);
      for (const [quoi, corps] of [
        ['particulier qui garde son SIREN', { typeClient: 'PARTICULIER' }],
        ['SIREN changé sous un SIRET', { siren: autre }],
        ['SIREN vidé sous un SIRET et une adresse', { siren: '' }],
        ['SIRET d’un autre SIREN', { siret: siretDe(autre) }],
        ['adresse d’un autre SIREN', { adresseFacturationElectronique: `${autre}_ORDRE` }],
      ]) {
        for (const [nom, cle] of [['clé clients:write', cles.ecriture], ['clé clients:read et clients:write', cles.lectureEcriture]]) {
          await sansEcriture(() => modifier(client.id, corps, cle, '/api/v1'), 403, MESSAGES.cle, `${nom}, ${quoi}`);
        }
      }
      for (const [quoi, corps, message] of [
        ['SIRET de 13 chiffres', { siret: siretDe(siren).slice(0, 13) }, MESSAGES.siretFormat],
        ['TVA mal formée', { tvaIntra: 'GB123456789' }, MESSAGES.tva],
        ['adresse avec arobase', { adresseFacturationElectronique: `${siren}@exemple.fr` }, MESSAGES.adresseFormat],
        ['type inconnu', { typeClient: 'AUTRE' }, MESSAGES.type],
      ]) {
        await sansEcriture(() => modifier(client.id, corps, cles.ecriture, '/api/v1'), 400, message, `clé, ${quoi}`);
      }
      await sansEcriture(() => modifierSite(client.id, site.id, { codePays: 'ZZ' }, cles.ecriture, '/api/v1'), 400, MESSAGES.codePays, 'clé, code pays hors liste');
      await sansEcriture(() => modifierSite(client.id, site.id, { pays: 'Belgique' }, cles.ecriture, '/api/v1'), 400, MESSAGES.paysSite, 'clé, pays seul');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Droits des sessions (existants, inchangés)
    // ------------------------------------------------------------------------------------------------------------------

    // Écritures des clients par requireGestionClients : un compte qui lit sans gérer reçoit 403 sur une modification d'identité
    // et sur un site, sans rien écrire. Écarte une garde affaiblie par le lot.
    test('les comptes qui ne gèrent pas les clients reçoivent 403 sur une modification d’identité fiscale et sur le code pays d’un site, sans rien écrire', async () => {
      const client = await insererClient({ siren: await sirenLibre() });
      const site = await insererSite(client.id);
      for (const [cle] of SANS_GESTION) {
        await sansEcriture(() => modifier(client.id, { typeClient: 'B2B_UE' }, comptes[cle].auth), 403, MESSAGES.gestion, `${cle}, type`);
        await sansEcriture(() => modifierSite(client.id, site.id, { codePays: 'BE' }, comptes[cle].auth), 403, MESSAGES.gestion, `${cle}, code pays`);
        await sansEcriture(() => creer({ raisonSociale: `TEST FE-1c refus ${suffixe()}`, typeClient: 'B2B_UE' }, comptes[cle].auth), 403, MESSAGES.gestion, `${cle}, création`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Journal (critère 4 ; contrat, « Journal »)
    // ------------------------------------------------------------------------------------------------------------------

    // Contrat : « Un changement du type, du SIREN, du SIRET, de la TVA ou de l'adresse électronique de facturation d'un client
    // [...] écrit une entrée dans la transaction de l'écriture, avec son auteur : table journalSaisieChantier, cible CLIENT,
    // cibleId = clientId, action MODIFICATION_IDENTITE_FISCALE ; avant et apres ne portent que les clés changées, avec leurs
    // valeurs stockées (après normalisation) ». Pour chaque compte qui gère les clients. Écarte : un changement non journalisé ;
    // une entrée au nom d'un autre compte ; un instantané de toute l'identité, ou du corps reçu (clés inchangées ou hors
    // identité) ; la saisie brute au lieu de la valeur stockée ; une entrée par champ.
    test('chaque changement d’identité fiscale, par chaque compte qui gère les clients, écrit une entrée MODIFICATION_IDENTITE_FISCALE à son nom, dont l’avant et l’après ne portent que les clés changées, valeurs stockées', async () => {
      for (const [quoi, auteur] of [['SA', secours], ...GESTION.map(([cle]) => [cle, comptes[cle]])]) {
        const siren = await sirenLibre();
        const client = await insererClient({ siren, tvaIntra: `FR27${siren}` });
        // Type seul.
        const type = await ecrit(() => modifier(client.id, { typeClient: 'ASSOCIATION' }, auteur.auth), `${quoi}, type`, client.id, ['Client', 'JournalSaisieChantier']);
        assert.deepEqual(type.entrees.map(contenu), [attendue(client.id, auteur, { typeClient: 'B2B_FRANCE' }, { typeClient: 'ASSOCIATION' })], `${quoi}, type`);
        // SIRET, adresse et TVA ensemble, saisis mis en forme, avec le SIREN renvoyé inchangé et un champ hors identité.
        const groupe = `${siren.slice(0, 3)} ${siren.slice(3, 6)} ${siren.slice(6)}`;
        const plusieurs = await ecrit(() => modifier(client.id, {
          siren: groupe, siret: `${groupe} 00017`, adresseFacturationElectronique: ` ${siren}_Achats `, tvaIntra: 'de 123456789', nomCommercial: `TEST Nom ${suffixe()}`,
        }, auteur.auth), `${quoi}, plusieurs champs`, client.id, ['Client', 'JournalSaisieChantier']);
        assert.deepEqual(plusieurs.entrees.map(contenu), [attendue(client.id, auteur,
          { siret: null, adresseFacturationElectronique: null, tvaIntra: `FR27${siren}` },
          { siret: siretDe(siren), adresseFacturationElectronique: `${siren}_Achats`, tvaIntra: 'DE123456789' })], `${quoi}, plusieurs champs`);
        // Vidage : valeurs à null.
        const vidage = await ecrit(() => modifier(client.id, { siret: '', adresseFacturationElectronique: '', siren: '' }, auteur.auth), `${quoi}, vidage`, client.id, ['Client', 'JournalSaisieChantier']);
        assert.deepEqual(vidage.entrees.map(contenu), [attendue(client.id, auteur,
          { siren, siret: siretDe(siren), adresseFacturationElectronique: `${siren}_Achats` },
          { siren: null, siret: null, adresseFacturationElectronique: null })], `${quoi}, vidage`);
        // Lecture par l'écran du journal de la fiche.
        const lu = await ok(appeler('get', `/api/clients/${client.id}/journal-saisies`, undefined, auteur.auth));
        assert.deepEqual(lu.map((e) => e.id), [vidage.entrees[0].id, plusieurs.entrees[0].id, type.entrees[0].id], `${quoi} : journal de la fiche, le plus récent d’abord`);
      }
    });

    // Contrat : « Un appel sans changement de ces données n'écrit rien » ; « La création d'un client ou d'un site n'est pas
    // journalisée (comme aujourd'hui) ». Écarte une entrée écrite dès qu'un champ d'identité figure au corps, une comparaison
    // sur la saisie brute, une entrée à la création.
    test('un appel qui renvoie l’identité fiscale inchangée, telle quelle ou mise en forme, ou qui n’en porte pas, n’écrit aucune entrée', async () => {
      const siren = await sirenLibre();
      const client = await insererClient({ typeClient: 'ENTITE_PUBLIQUE', siren, siret: siretDe(siren), tvaIntra: `FR27${siren}`, adresseFacturationElectronique: `${siren}_Achats` });
      const groupe = `${siren.slice(0, 3)}.${siren.slice(3, 6)}.${siren.slice(6)}`;
      for (const [quoi, corps] of [
        ['identité identique', { typeClient: 'ENTITE_PUBLIQUE', siren, siret: siretDe(siren), tvaIntra: `FR27${siren}`, adresseFacturationElectronique: `${siren}_Achats`, telephone: '02 31 01 01 01' }],
        ['identité mise en forme', { siren: groupe, siret: `${groupe}-00017`, tvaIntra: ` fr27${siren} `, adresseFacturationElectronique: ` ${siren}_Achats  `, telephone: '02 31 02 02 02' }],
        ['sans identité', { nomCommercial: `TEST Nom ${suffixe()}` }],
      ]) {
        const { entrees } = await ecrit(() => modifier(client.id, corps, comptes.AT.auth), quoi, client.id, ['Client']);
        assert.equal(entrees.length, 0, `${quoi} : aucune entrée`);
      }
      // Type identique seul : aucune entrée (la fiche peut être réécrite, `updatedAt`, comme tout PUT d'avant le lot).
      const avant = await empreinte();
      await ok(modifier(client.id, { typeClient: 'ENTITE_PUBLIQUE' }, comptes.AT.auth));
      assert.ok(tablesChangees(avant, await empreinte()).every((t) => t === 'Client'), 'type identique seul : rien d’autre que la fiche');
      assert.equal((await journal(client.id)).length, 0);
    });

    // Contrat : « Un changement [...] du code pays d'un site existant [...] écrit une entrée » ; « pour un site : { "siteId":
    // "…", "codePays": "FR" } » ; « cible CLIENT, cibleId = clientId ». Écarte : un changement de code pays non journalisé ; un
    // instantané du site entier ou du pays dérivé ; une entrée rangée sous le site (cibleId) ; une entrée pour un code inchangé
    // ou pour un autre champ du site ; une entrée à la création d'un site.
    test('un changement du code pays d’un site existant écrit une entrée sous la fiche, avant et après { siteId, codePays } ; un code inchangé, un autre champ ou une création de site n’en écrivent pas', async () => {
      const client = await insererClient({ siren: await sirenLibre() });
      const site = await insererSite(client.id);
      for (const [quoi, auteur] of [['SA', secours], ['AT', comptes.AT], ['DIR', comptes.DIR]]) {
        const avantCode = (await ligneSite(site.id)).codePays;
        const nouveau = avantCode === 'BE' ? 'ES' : 'BE';
        const { entrees } = await ecrit(() => modifierSite(client.id, site.id, { codePays: nouveau }, auteur.auth), `${quoi}, code pays`, client.id, ['ClientSite', 'JournalSaisieChantier']);
        assert.deepEqual(entrees.map(contenu), [attendue(client.id, auteur, { siteId: site.id, codePays: avantCode }, { siteId: site.id, codePays: nouveau })], `${quoi}, code pays`);
      }
      for (const [quoi, corps] of [['même code', { codePays: (await ligneSite(site.id)).codePays, nom: `TEST Site ${suffixe()}` }], ['autre champ', { ville: `Ville ${suffixe()}` }]]) {
        const { entrees } = await ecrit(() => modifierSite(client.id, site.id, corps), quoi, client.id, ['ClientSite']);
        assert.equal(entrees.length, 0, quoi);
      }
      const { entrees } = await ecrit(() => creerSite(client.id, { nom: `TEST Site créé ${suffixe()}`, adresse: '1 rue A', codePostal: '1000', ville: 'Ville', codePays: 'NL' }), 'création de site', client.id, ['ClientSite'], 201);
      assert.equal(entrees.length, 0, 'création de site');
    });

    // Contrat : « Une modification de client qui change aussi actif écrit les deux entrées ». Écarte une seule entrée (l'une
    // remplaçant l'autre), une identité ou une activation emportée dans l'instantané de l'autre.
    test('une modification qui change l’identité fiscale et l’activation écrit les deux entrées, chacune avec ses seules clés', async () => {
      const client = await insererClient({ typeClient: 'B2B_HORS_UE' });
      const { entrees } = await ecrit(() => modifier(client.id, { typeClient: 'B2B_UE', actif: false }, comptes.AD.auth), 'type et désactivation', client.id, ['Client', 'JournalSaisieChantier']);
      const parAction = Object.fromEntries(entrees.map((e) => [e.action, contenu(e)]));
      assert.deepEqual(Object.keys(parAction).sort(), ['DESACTIVATION', ACTION]);
      assert.deepEqual(parAction[ACTION], attendue(client.id, comptes.AD, { typeClient: 'B2B_HORS_UE' }, { typeClient: 'B2B_UE' }));
      assert.deepEqual(parAction.DESACTIVATION, attendue(client.id, comptes.AD, { actif: true }, { actif: false }, 'DESACTIVATION'));
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Émission et signature (critère 3 de FE-1c ; Q1 A, lot FE-2d-2, critère 1)
    // ------------------------------------------------------------------------------------------------------------------

    // Q1 A (lot FE-2d-2, cadrage v2, § 2.1 et critère 1 : « un client « B2B UE », « B2B hors UE » ou « Association » sans SIREN
    // signe et est facturé ; « B2B France » et « Entité publique » sans SIREN : 409, message avec le nouveau libellé, sans numéro
    // consommé »). Une seule fonction sert les deux parcours (champsIdentiteClientManquants). Remplace le test de Q1 = C, qui
    // refusait les cinq types professionnels sans SIREN. Lectures écartées : la règle C gardée (B2B UE, B2B hors UE ou Association
    // refusés) ; la réponse B (Association refusée sans SIREN) ; une Entité publique facturée sans SIREN ; l'ancien libellé (« SIREN (ou type « Particulier ») ») ; un
    // refus qui écrirait (numéro consommé, identité de la société figée, signature) ; un particulier refusé ; un SIREN inventé à la
    // copie (clientSiren de la facture émise sans SIREN : nul). Le particulier reçoit sa date de la prestation avant l'émission
    // (FE-2c-1b).
    test('Q1 A : sans SIREN, l’émission d’une facture et la signature d’un devis sont refusées pour « B2B France » et « Entité publique », sans rien écrire, et acceptées pour « B2B UE », « B2B hors UE », « Association » et un particulier', async () => {
      for (const typeClient of TYPES_SIREN_EXIGE) {
        const client = await insererClient({ typeClient, raisonSociale: `TEST FE-2d-2 ${typeClient} sans SIREN ${suffixe()}` });
        await insererSite(client.id);
        const facture = await brouillon(client.id);
        const devis = await devisEnvoye(client.id);
        await sansEcriture(() => emettre(facture.id), 409, refusIdentite(LIBELLE_SIREN_MANQUANT, AVANT_EMISSION), `${typeClient} : émission`);
        await sansEcriture(() => signer(devis.id), 409, refusIdentite(LIBELLE_SIREN_MANQUANT, AVANT_SIGNATURE), `${typeClient} : signature`);
        // Une fois le SIREN saisi, l'émission et la signature passent.
        await ok(modifier(client.id, { siren: await sirenLibre() }));
        const emise = await ok(emettre(facture.id));
        assert.equal(emise.statut, 'EMISE', `${typeClient} : émise`);
        assert.equal((await signer(devis.id)).status, 201, `${typeClient} : signée`);
      }
      for (const typeClient of TYPES_SIREN_FACULTATIF) {
        const client = await insererClient({ typeClient, raisonSociale: `TEST FE-2d-2 ${typeClient} sans SIREN ${suffixe()}` });
        await insererSite(client.id);
        const emise = await ok(emettre((await brouillon(client.id)).id));
        assert.deepEqual([emise.statut, emise.clientRaisonSociale, emise.clientSiren ?? null, emise.clientTypeClient], ['EMISE', client.raisonSociale, null, typeClient], `${typeClient} : émise sans SIREN`);
        assert.match(String(emise.numero), /^F\d{4}-\d{4,}$/, `${typeClient} : numérotée`);
        const devis = await devisEnvoye(client.id);
        assert.equal((await signer(devis.id)).status, 201, `${typeClient} : signée sans SIREN`);
        assert.equal((await prisma.devisSignature.findUniqueOrThrow({ where: { devisId: devis.id } })).clientRaisonSociale, client.raisonSociale);
      }
      const particulier = await insererClient({ typeClient: 'PARTICULIER', raisonSociale: `TEST FE-1c particulier facturé ${suffixe()}` });
      await insererSite(particulier.id);
      const emise = await ok(emettre((await brouillonDate(particulier.id)).id));
      assert.equal(emise.statut, 'EMISE');
      assert.equal(emise.clientRaisonSociale, particulier.raisonSociale);
      assert.equal((await signer((await devisEnvoye(particulier.id)).id)).status, 201);
    });

    // Règle 4 (cadrage FE-2d-2 v2, § 3 : « une TVA d'un particulier [...] enregistrée avant le lot [n'est] ni corrigée ni refusée
    // à l'émission ») ; règle du 23-10-2026 : un particulier n'a besoin que de son nom complet et de son adresse. Depuis Q4 A (4),
    // un particulier ne reçoit plus de TVA par l'API : la fiche est écrite en SQL, comme une fiche d'avant le lot. Écarte un
    // contrôle ajouté à l'émission ou à la signature (audit des montants de #799, mutant MA8 : un particulier qui porte une TVA
    // traité en professionnel, SIREN exigé, ou la règle Q4 (4) appliquée à l'émission plutôt qu'à la fiche). Date de la prestation
    // posée avant l'émission (FE-2c-1b).
    test('règle 4 : un particulier qui porte une TVA d’avant le lot émet sa facture et signe son devis comme tout particulier, sans SIREN, adresse copiée', async () => {
      const particulier = await insererClient({ typeClient: 'PARTICULIER', tvaIntra: 'BE0123456789', raisonSociale: `TEST FE-1c particulier avec TVA facturé ${suffixe()}` });
      await ok(creerSite(particulier.id, SITE), 201);
      const adresse = '8 rue du Client\nBâtiment C\n75008 Paris';
      const emise = await ok(emettre((await brouillonDate(particulier.id)).id));
      assert.deepEqual([emise.statut, emise.clientRaisonSociale, emise.clientAdresse], ['EMISE', particulier.raisonSociale, adresse]);
      const devis = await devisEnvoye(particulier.id);
      assert.equal((await signer(devis.id)).status, 201);
      const copie = await prisma.devisSignature.findUniqueOrThrow({ where: { devisId: devis.id } });
      assert.deepEqual([copie.clientRaisonSociale, copie.clientAdresse], [particulier.raisonSociale, adresse]);
      assert.deepEqual(await identiteEnBase(particulier.id), { typeClient: 'PARTICULIER', siren: null, siret: null, tvaIntra: 'BE0123456789', adresseFacturationElectronique: null });
    });

    // Contrat : « « nom complet » pour un particulier, « raison sociale » sinon ». Écarte un libellé tiré d'une autre donnée
    // que le type (ancienne case, SIREN absent).
    test('une fiche sans nom est refusée en nommant le nom complet pour un particulier, la raison sociale pour chaque autre type', async () => {
      for (const typeClient of TYPES) {
        const client = await insererClient({ typeClient, siren: typeClient === 'PARTICULIER' ? null : await sirenLibre() });
        await insererSite(client.id);
        const facture = await brouillon(client.id);
        await prisma.$executeRaw`UPDATE "Client" SET "raisonSociale" = '  ' WHERE "id" = ${client.id}`;
        try {
          const nom = typeClient === 'PARTICULIER' ? 'nom complet' : 'raison sociale';
          await sansEcriture(() => emettre(facture.id), 409, refusIdentite(nom, AVANT_EMISSION), `${typeClient} : émission sans nom`);
        } finally {
          await prisma.$executeRaw`UPDATE "Client" SET "raisonSociale" = ${client.raisonSociale} WHERE "id" = ${client.id}`;
        }
      }
      // Particulier sans nom ni site : nom complet, adresse ; entité publique sans nom, site ni SIREN : les trois (Q1 A, lot
      // FE-2d-2) ; B2B UE sans nom, site ni SIREN : nom et adresse seulement, son SIREN étant facultatif (Q1 A ; cette fiche
      // recevait les trois libellés sous Q1 = C).
      const particulier = await insererClient({ typeClient: 'PARTICULIER' });
      const pro = await insererClient({ typeClient: 'ENTITE_PUBLIQUE' });
      const ue = await insererClient({ typeClient: 'B2B_UE' });
      const factures = [await brouillon(particulier.id), await brouillon(pro.id), await brouillon(ue.id)];
      await prisma.$executeRaw`UPDATE "Client" SET "raisonSociale" = '' WHERE "id" IN (${particulier.id}, ${pro.id}, ${ue.id})`;
      try {
        await sansEcriture(() => emettre(factures[0].id), 409, refusIdentite('nom complet, adresse de facturation', AVANT_EMISSION), 'particulier incomplet');
        await sansEcriture(() => emettre(factures[1].id), 409, refusIdentite(`raison sociale, adresse de facturation, ${LIBELLE_SIREN_MANQUANT}`, AVANT_EMISSION), 'entité publique incomplète');
        await sansEcriture(() => emettre(factures[2].id), 409, refusIdentite('raison sociale, adresse de facturation', AVANT_EMISSION), 'B2B UE incomplet, SIREN facultatif');
      } finally {
        for (const client of [particulier, pro, ue]) await prisma.$executeRaw`UPDATE "Client" SET "raisonSociale" = ${client.raisonSociale} WHERE "id" = ${client.id}`;
      }
    });

    // Critère 5 : « L'adresse copiée sur une facture d'un site français est inchangée » (formaterAdresseFacturation omet
    // « France » ; depuis FE-2a-2, le code pays du site est copié à part, dans clientSiteCodePays, et l'adresse imprimée
    // clientAdresse ne change pas : copies-identite-emission.test.mjs, critère 4). Le pays d'un site étranger, dérivé de son code, est copié comme
    // le pays libre l'était. Écarte un « France » ajouté à l'adresse copiée, le code (FR, BE) copié au lieu du libellé, un pays
    // étranger perdu.
    test('critère 5 : l’adresse copiée sur la facture et sur le devis signé d’un site français reste sans pays ; celle d’un site belge porte « Belgique »', async () => {
      for (const [codePays, adresse] of [['FR', '8 rue du Client\nBâtiment C\n75008 Paris'], ['BE', '12 rue Principale\n1000 Bruxelles\nBelgique']]) {
        const client = await ok(creer({ raisonSociale: `TEST FE-1c adresse ${codePays} ${suffixe()}`, siren: await sirenLibre() }), 201);
        const site = codePays === 'FR'
          ? { ...SITE }
          : { nom: 'TEST Siège belge', adresse: '12 rue Principale', codePostal: '1000', ville: 'Bruxelles', estSiteFacturation: true, codePays };
        await ok(creerSite(client.id, site), 201);
        const emise = await ok(emettre((await brouillon(client.id)).id));
        assert.equal(emise.clientAdresse, adresse, `${codePays} : facture`);
        const devis = await devisEnvoye(client.id);
        assert.equal((await signer(devis.id)).status, 201);
        assert.equal((await prisma.devisSignature.findUniqueOrThrow({ where: { devisId: devis.id } })).clientAdresse, adresse, `${codePays} : devis signé`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // « Prêt à facturer » (choix 14 et 17 ; contrat)
    // ------------------------------------------------------------------------------------------------------------------

    // Contrat de FE-1c : « Contrôle IDENTITE_CLIENTS, non bloquant [...] Libellé : Identité des clients (facturation
    // électronique). Il compte les clients actifs [...] de type B2B_FRANCE sans adresse électronique de facturation. pret ne
    // change pas. » Cadrage FE-2d-2 v2, § 2.1 et critère 1 (Q1 A) : « « Prêt à facturer » ne compte plus que les clients actifs
    // « B2B France » ou « Entité publique » sans SIREN ». Jeu de clients actifs : six sans SIREN hors particulier (deux B2B France,
    // un de chacun des quatre autres types professionnels), trois B2B France sans adresse (les deux sans SIREN et un avec SIREN),
    // deux particuliers (dont un qui porte une TVA d'avant le lot, écrite en SQL), un B2B UE avec SIREN sans adresse, un B2B France
    // complet ; et quatre B2B France sans SIREN désactivés. Lectures écartées par les comptes 3 et 3 : la règle C gardée (6) ; la
    // réponse B de Q1, Association comptée (4) ; l'Entité publique oubliée, SIREN exigé du seul B2B France (2) ; particuliers
    // comptés (5) ; clients désactivés comptés (7 et 7) ; adresse exigée de tout type (B2B UE avec SIREN, autres types sans SIREN
    // et particuliers : 3 + 1 + 4 + 2 = 10) ; adresse comptée seulement pour un B2B France qui a un SIREN (1) ; contrôle bloquant
    // (`pret` à faux) ; contrôle ajouté de Q4 (5), non retenu (TVA d'un B2B UE, adresse d'une entité publique : les clients
    // concernés n'en ont pas, et le contrôle devient prêt sans elles). Le contrôle devient prêt alors que le B2B UE, le B2B hors
    // UE et l'association restent sans SIREN : écarte un compte qui les reprendrait sous une autre phrase.
    test('« Prêt à facturer » : un contrôle IDENTITE_CLIENTS non bloquant compte les clients actifs « B2B France » ou « Entité publique » sans SIREN, et les B2B France sans adresse électronique de facturation ; pret ne change pas', async () => {
      await prisma.$executeRaw`UPDATE "Client" SET "actif" = false WHERE "actif"`;
      const repere = await pretAFacturer();
      const vide = controlePret(repere);
      assert.deepEqual([vide.bloquant, vide.pret, vide.libelle], [false, true, LIBELLE_PRET], `aucun client actif : ${JSON.stringify(vide)}`);
      assert.equal(repere.pret, true);
      const crees = [];
      const nouveau = async (donnees) => { const c = await insererClient(donnees); crees.push(c); return c; };
      await nouveau({ typeClient: 'B2B_FRANCE' });
      await nouveau({ typeClient: 'B2B_FRANCE' });
      for (const typeClient of ['B2B_UE', 'B2B_HORS_UE', 'ENTITE_PUBLIQUE', 'ASSOCIATION']) await nouveau({ typeClient });
      const sansAdresse = await nouveau({ typeClient: 'B2B_FRANCE', siren: await sirenLibre() });
      await nouveau({ typeClient: 'PARTICULIER' });
      await nouveau({ typeClient: 'PARTICULIER', tvaIntra: 'BE0123456789' });
      const ueComplet = await nouveau({ typeClient: 'B2B_UE', siren: await sirenLibre() });
      const s = await sirenLibre();
      await nouveau({ typeClient: 'B2B_FRANCE', siren: s, adresseFacturationElectronique: s });
      for (let i = 0; i < 4; i += 1) await insererClient({ typeClient: 'B2B_FRANCE', actif: false });
      const reponse = await pretAFacturer();
      const controle = controlePret(reponse);
      assert.deepEqual([controle.bloquant, controle.pret, controle.libelle], [false, false, LIBELLE_PRET]);
      assert.deepEqual(comptesDuControle(controle), { sansSiren: 3, sansAdresse: 3 }, `détail : ${controle.detail}`);
      assert.ok(reponse.controles.filter((c) => c.bloquant).every((c) => c.pret), JSON.stringify(reponse.controles));
      assert.equal(reponse.pret, true, 'pret ne dépend pas du contrôle non bloquant');
      for (const cle of ADMINISTRATION) assert.deepEqual(controlePret(await pretAFacturer(comptes[cle].auth)), controle, cle);
      assert.equal((await appeler('get', '/api/facturation/prete-a-facturer', undefined, comptes.AT.auth)).status, 403);
      // Le SIREN des trois clients qui l'exigent (deux B2B France, une entité publique) et l'adresse des deux B2B France sans
      // SIREN : il ne reste qu'un B2B France sans adresse, alors que le B2B UE, le B2B hors UE et l'association restent sans
      // SIREN ; puis son adresse : le contrôle est prêt, sans TVA pour le B2B UE ni adresse pour l'entité publique (Q4 (5) non
      // retenu).
      for (const client of crees.filter((c) => TYPES_SIREN_EXIGE.includes(c.typeClient) && !c.siren)) {
        const siren = await sirenLibre();
        await ok(modifier(client.id, client.typeClient === 'B2B_FRANCE' ? { siren, adresseFacturationElectronique: siren } : { siren }));
      }
      const intermediaire = controlePret(await pretAFacturer());
      assert.deepEqual([intermediaire.pret, comptesDuControle(intermediaire)], [false, { sansSiren: 0, sansAdresse: 1 }], `détail : ${intermediaire.detail}`);
      await ok(modifier(sansAdresse.id, { adresseFacturationElectronique: `${sansAdresse.siren}_FACTURES` }));
      const pret = controlePret(await pretAFacturer());
      assert.deepEqual([pret.bloquant, pret.pret, pret.libelle], [false, true, LIBELLE_PRET], `détail : ${pret.detail}`);
      assert.equal((await identiteEnBase(ueComplet.id)).tvaIntra, null);
      for (const client of crees.filter((c) => TYPES_SIREN_FACULTATIF.includes(c.typeClient) && !c.siren)) {
        assert.equal((await identiteEnBase(client.id)).siren, null, `${client.typeClient} reste sans SIREN`);
      }
    });
  });

  // ----------------------------------------------------------------------------------------------------------------------
  // Transposition (critère 1 ; contrat, « Transposition » et « Sites existants »)
  // ----------------------------------------------------------------------------------------------------------------------
  describe(TITRE_MIGRATION, () => {
    // Critère 1 : « Un client « Pas de SIRET » d'avant le lot devient « Particulier », les autres « B2B France ». Les sites
    // existants ont FR et affichent « France ». » Contrat : « UPDATE "Client" SET "typeClient" = 'PARTICULIER' WHERE
    // "sansSiret" » ; « Les autres clients restent B2B_FRANCE » (y compris ceux sans SIREN : cadrage) ; « Sites existants :
    // codePays = 'FR' et pays = 'France' » ; règle 4 : aucune autre reprise. Base migrée jusqu'à la migration précédente, puis
    // la migration du lot. Écarte : une transposition inversée ou oubliée ; un client sans SIREN non particulier transposé en
    // particulier ; un site étranger d'avant le lot laissé à « Belgique » avec le code FR (deux colonnes discordantes) ; un
    // code déduit du pays libre (choix non retenu) ; une autre ligne réécrite ; une entrée de journal écrite par la migration.
    test('la migration transpose les clients « Pas de SIRET » en particuliers et les autres en B2B France, met chaque site existant à FR et France, et ne réécrit rien d’autre', async () => {
      const url = new URL(TEST_DATABASE_URL);
      assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname), 'seul PostgreSQL local est autorisé');
      const base = `iris_test_fe1c_migration_${randomBytes(6).toString('hex')}`;
      assert.notEqual(url.pathname.slice(1), base);
      const maintenance = new URL(url);
      maintenance.pathname = '/postgres';
      url.pathname = `/${base}`;
      const admin = new pg.Client({ connectionString: maintenance.toString() });
      const dossier = mkdtempSync(join(tmpdir(), 'iris-fe1c-migration-'));
      const schema = join(dossier, 'schema.prisma');
      const migrations = join(dossier, 'migrations');
      let creee = false;
      let db;
      try {
        await admin.connect();
        await admin.query(`CREATE DATABASE "${base}"`);
        creee = true;
        copyFileSync(join(dossierPrisma, 'schema.prisma'), schema);
        mkdirSync(migrations);
        copyFileSync(join(dossierPrisma, 'migrations/migration_lock.toml'), join(migrations, 'migration_lock.toml'));
        const toutes = readdirSync(join(dossierPrisma, 'migrations')).filter((nom) => nom !== 'migration_lock.toml').sort();
        assert.ok(toutes.includes(MIGRATION), `${MIGRATION} : migration absente`);
        // La migration du lot vient après celle de FE-1a ; une autre peut s'intercaler : FE-1b (20261205210000_prefixes_numerotation),
        // fusionnée sur main après le départ de la branche, la précède désormais (audit des montants de #799, C2).
        assert.ok(toutes.indexOf(MIGRATION_PRECEDENTE) !== -1 && toutes.indexOf(MIGRATION_PRECEDENTE) < toutes.indexOf(MIGRATION), 'la migration du lot suit celle de FE-1a');
        const deploy = () => execFileSync(resolve(dossierServeur, 'node_modules/.bin/prisma'), ['migrate', 'deploy', '--schema', schema], {
          env: { ...process.env, DATABASE_URL: url.toString() }, encoding: 'utf8', stdio: 'pipe', timeout: 180_000,
        });
        for (const nom of toutes.filter((n) => n < MIGRATION)) cpSync(join(dossierPrisma, 'migrations', nom), join(migrations, nom), { recursive: true });
        deploy();

        // 1. Base de la veille : trois fiches (« Pas de SIRET », professionnelle avec SIREN, professionnelle sans SIREN), chacune
        //    une fois active et une fois désactivée, et des sites au pays libre (France, Belgique, texte quelconque, vide).
        db = new pg.Client({ connectionString: url.toString() });
        await db.connect();
        const fiches = [];
        for (const actif of [true, false]) {
          for (const [nom, sansSiret, siren] of [['particulier', true, null], ['professionnel', false, String(randomInt(100_000_000, 1_000_000_000))], ['sans SIREN', false, null]]) {
            const id = randomUUID();
            await db.query('INSERT INTO "Client" ("id", "raisonSociale", "siren", "sansSiret", "tvaIntra", "actif", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $7)',
              [id, `TEST FE-1c migration ${nom} ${actif ? 'actif' : 'désactivé'}`, siren, sansSiret, siren ? `FR27${siren}` : null, actif, new Date('2026-11-01T10:00:00.000Z')]);
            fiches.push({ id, sansSiret });
          }
        }
        const sites = [];
        for (const [i, pays] of ['France', 'Belgique', 'n’importe quel texte', ''].entries()) {
          const id = randomUUID();
          await db.query('INSERT INTO "ClientSite" ("id", "clientId", "nom", "adresse", "codePostal", "ville", "pays", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
            [id, fiches[i % fiches.length].id, `TEST Site ${i}`, `${i} rue de la Migration`, '14000', 'Caen', pays, new Date('2026-11-01T10:00:00.000Z')]);
          sites.push(id);
        }
        // Site au pays par défaut d'avant le lot.
        const siteDefaut = randomUUID();
        await db.query('INSERT INTO "ClientSite" ("id", "clientId", "nom", "adresse", "codePostal", "ville", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $7)',
          [siteDefaut, fiches[1].id, 'TEST Site par défaut', '9 rue de la Migration', '14000', 'Caen', new Date('2026-11-01T10:00:00.000Z')]);
        sites.push(siteDefaut);
        const tables = (await db.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`)).rows.map((r) => r.tablename);
        const empreinteAvant = async () => {
          const r = {};
          for (const t of tables) {
            const sans = t === 'Client' ? ['sansSiret'] : t === 'ClientSite' ? ['pays'] : [];
            r[t] = (await db.query(sqlEmpreinte(t, sans))).rows[0];
          }
          return r;
        };
        const avant = await empreinteAvant();
        const migrationsAvant = (await db.query('SELECT "migration_name" FROM "_prisma_migrations" ORDER BY 1')).rows.map((r) => r.migration_name);

        // 2. La migration du lot.
        cpSync(join(dossierPrisma, 'migrations', MIGRATION), join(migrations, MIGRATION), { recursive: true });
        deploy();
        const clients = Object.fromEntries((await db.query('SELECT "id", "typeClient", "siret", "adresseFacturationElectronique" FROM "Client"')).rows.map((r) => [r.id, r]));
        for (const { id, sansSiret } of fiches) {
          assert.deepEqual([clients[id].typeClient, clients[id].siret, clients[id].adresseFacturationElectronique], [sansSiret ? 'PARTICULIER' : 'B2B_FRANCE', null, null], `fiche ${id} (sansSiret ${sansSiret})`);
        }
        const lignesSites = (await db.query('SELECT "id", "codePays", "pays" FROM "ClientSite" ORDER BY "id"')).rows;
        assert.equal(lignesSites.length, sites.length);
        for (const site of lignesSites) assert.deepEqual([site.codePays, site.pays], ['FR', 'France'], `site ${site.id}`);
        // Rien d'autre n'a changé : chaque table, hors colonnes ajoutées par le lot, sansSiret retirée et pays mis à « France ».
        const apres = {};
        for (const t of tables) {
          const sans = t === 'Client' ? ['typeClient', 'siret', 'adresseFacturationElectronique'] : t === 'ClientSite' ? ['codePays', 'pays'] : [];
          apres[t] = (await db.query(sqlEmpreinte(t, sans))).rows[0];
        }
        assert.deepEqual(apres, avant, 'aucune autre donnée réécrite par la migration');
        assert.equal((await db.query(`SELECT count(*)::int AS n FROM "JournalSaisieChantier" WHERE "clientId" IS NOT NULL`)).rows[0].n, 0, 'aucune entrée de journal écrite');
        const migrationsApres = (await db.query('SELECT "migration_name" FROM "_prisma_migrations" ORDER BY 1')).rows.map((r) => r.migration_name);
        assert.deepEqual(migrationsApres, [...migrationsAvant, MIGRATION].sort(), '_prisma_migrations : la seule ligne du lot ajoutée');
        const contraintes = (await db.query(`SELECT conname, convalidated FROM pg_constraint WHERE conname = ANY($1)`, [[...CONTRAINTES_CLIENT, ...CONTRAINTES_SITE, 'Client_sansSiret_siren_check']])).rows;
        assert.deepEqual(contraintes.map((c) => c.conname).sort(), [...CONTRAINTES_CLIENT, ...CONTRAINTES_SITE].sort(), 'contraintes du lot présentes, ancienne retirée');
        assert.ok(contraintes.every((c) => c.convalidated), 'contraintes validées sur les lignes existantes');
      } finally {
        await db?.end().catch(() => {});
        if (creee) await admin.query(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`);
        await admin.end().catch(() => {});
        rmSync(dossier, { recursive: true, force: true });
      }
    });
  });
}

// Comptes du contrôle « Prêt à facturer » des clients, lus dans son détail. Le contrat fixe les deux comptes, et non la phrase :
// cette lecture suit celle du code (factures/controlesIdentiteFiscale.ts, textes du lot FE-2d-2), qui omet un compte nul :
// « N client(s) actif(s) « B2B France » ou « Entité publique » sans SIREN (l’émission de leurs factures est refusée tant que le
// SIREN manque) ; M client(s) actif(s) « B2B France » sans adresse électronique de facturation ».
function comptesDuControle(controle) {
  const lire = (motif) => {
    const trouves = [...String(controle.detail).matchAll(motif)];
    assert.ok(trouves.length <= 1, `un seul compte par motif : ${controle.detail}`);
    return trouves.length ? Number(trouves[0][1]) : 0;
  };
  return {
    sansSiren: lire(/(\d+) client\(s\) actif\(s\) « B2B France » ou « Entité publique » sans SIREN \(l’émission de leurs factures est refusée tant que le SIREN manque\)/g),
    sansAdresse: lire(/(\d+) client\(s\) actif\(s\) « B2B France » sans adresse électronique de facturation/g),
  };
}
