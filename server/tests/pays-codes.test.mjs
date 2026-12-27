// Lot FE-2a-1 : pays codés de la société et des sites, retrait des colonnes `pays`, pays du site de facturation d'un client
// (#801). Cadrage FE-2a v3 du 06-12-2026, section « FE-2a-1 » (périmètre, migration, critères observables 1 à 10, « Tests ») ;
// contrat commun au code et aux tests du lot (noms, messages exacts, réponses, critères numérotés).
//
// Réponses de Nelson du 06-12-2026 (07:31:16 UTC) : Q2 A (le code pays de la société vient avec FE-2) ; Q12 A (option posée :
// « FE-2 ne change pas le PDF, sauf la période et la date de prestation de K-1b, étendues à toute facture. ») ; Q13 A
// (option posée : « les retirer. Le code pays devient la seule source, et les documents impriment le nom du pays tiré de la
// liste. ») ; points tranchés confirmés (« Pour les points tranché: », puis, à la ligne, « Ok ») :
// l'adresse imprimée omet toujours « France » ; « une clé d'intégration ne peut plus changer le pays du site de facturation d'un
// client, et en session ce changement est journalisé » (#801). Portée retenue (choix par défaut, à confirmer) : un changement du
// site retenu sans changement de pays n'est ni refusé ni journalisé ; l'en-tête de la société garde le pays imprimé.
// Choix par défaut du cadrage, à confirmer : messages REFUS_PAYS_SOCIETE, REFUS_PAYS_SITE et REFUS_CLE_PAYS_FACTURATION.
//
// Chaque refus est prouvé sans aucune écriture : statut, message exact du contrat, empreinte de toute la base (chaque table du
// schéma public, contenu compris, hors la dernière utilisation d'une clé, ApiAccessKey.dernierUsageLe, que la porte /api/v1
// écrit à chaque appel admis par le scope ; même règle que identite-fiscale-clients.test.mjs). Chaque écriture admise est
// prouvée par la liste exacte des tables changées et des entrées nouvelles du journal.
//
// Fichier propre au lot, avec ses bases jetables (modèle : identite-fiscale-clients.test.mjs). TEST_DATABASE_URL ne sert ici que
// de connexion administrative. La base principale est migrée en deux temps : jusqu'à la migration qui précède le lot, puis, une
// fois posées la société et une identité figée telles que la base d'avant le lot les portait (pays « France » en texte), la
// migration du lot ; l'application montée en mémoire la sert ensuite. Une seconde base porte le test de la migration sur des
// données d'avant le lot (pays en texte libre). Sans TEST_DATABASE_URL, le fichier s'annonce ignoré : un SKIP n'est pas une
// réussite.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { PDFParse } from 'pdf-parse';
import { desactiverCommercialObligatoireDevis } from './aides/commercial-devis.mjs';

const TITRE = 'FE-2a-1 : pays codés de la société et des sites, retrait des colonnes pays, pays du site de facturation (#801)';
const TITRE_MIGRATION = 'FE-2a-1 : migration du lot sur une base d’avant le lot (pays en texte libre)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const dossierServeur = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dossierPrisma = join(dossierServeur, 'prisma');

// Migration du lot (contrat, « Modèle de données » : une seule migration) et la précédente sur main à 01325bc.
const MIGRATION = '20261206090000_pays_codes';
const MIGRATION_PRECEDENTE = '20261205220000_identite_fiscale_clients';

// Messages exacts (contrat, apostrophes typographiques).
const MESSAGES = {
  codePays: 'Code pays inconnu : choisissez un pays de la liste (code ISO 3166-1 à deux lettres).',
  paysSociete: 'Le champ pays n’existe plus : le pays de la société se choisit par son code (codePays).',
  paysSite: 'Le champ pays n’existe plus : le pays d’un site se choisit par son code (codePays).',
  clePaysFacturation: 'Une clé d’intégration ne change pas le pays du site de facturation d’un client : le journal des clients exige un compte auteur. Réservé à la gestion des clients, en session.',
  // Refus existants, que le lot ne change pas.
  cleIdentite: 'Une clé d’intégration ne modifie pas l’identité fiscale d’un client (type, SIREN, SIRET, TVA, adresse électronique de facturation, code pays d’un site) : le journal des clients exige un compte auteur. Réservé à la gestion des clients, en session.',
  superAdmin: 'Accès réservé au super administrateur',
  gestion: 'Accès réservé à l’administration et à l’assistante technique.',
};
// Actions du journal des clients (contrat, « #801 ») : celle du lot et celle de FE-1c.
const ACTION_PAYS = 'CHANGEMENT_PAYS_FACTURATION';
const ACTION_IDENTITE = 'MODIFICATION_IDENTITE_FISCALE';

// Comptes qui gèrent les clients (requireGestionClients : administration, directeur compris, et assistante technique), et les
// autres types de compte (lecture de l'annuaire sans gestion).
const GESTION = [['AD', 'ADMIN'], ['AD-COM', 'ADMIN', { estCommercial: true }], ['DIR', 'DIRECTEUR'], ['AT', 'ASSISTANTE_TECHNIQUE']];
const SANS_GESTION = [
  ['CT', 'CONDUCTEUR_TRAVAUX'], ['RESP', 'RESPONSABLE'], ['COM', 'COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'],
  ['DC', 'DIRECTEUR_COMMERCIAL'], ['CPT', 'COMPTABLE'], ['TECH', 'TECHNICIEN'],
];

// Société d'avant le lot, identité exigée pour émettre complète, pays « France » en texte (valeur par défaut d'avant le lot,
// schema.prisma:501 à 01325bc). La migration lui donne le code FR.
const SOCIETE = {
  raisonSociale: 'TEST Émetteur FE-2a-1', nomCommercial: 'TEST Enseigne FE-2a-1', siret: '73282932000074', tvaIntra: 'FR44732829320',
  adresse: '22 rue des Pays', codePostal: '14000', ville: 'Caen', telephone: '02 31 00 02 21', email: 'contact@fe2a1.test',
  siteWeb: 'https://fe2a1.test', piedFacture: 'TEST Pied FE-2a-1', couleurPrimaire: '#0f766e',
};
// Copie figée de cette société, dans l'ordre des clés de copieIdentite (lot 6a-1, #300), et son empreinte : celle que le code
// d'avant le lot calculait (formule de documents/identite.ts:89 à 01325bc, éprouvée par api.test.mjs, « empreinte de l'identité
// figée : formule du lot 6a-1 inchangée »). Relevée aussi en exécutant figerIdentiteEmetteur de 01325bc (validation.test.mjs).
const copieSociete = (pays) => ({
  raisonSociale: SOCIETE.raisonSociale, nomCommercial: SOCIETE.nomCommercial, siret: SOCIETE.siret, tvaIntra: SOCIETE.tvaIntra,
  adresse: SOCIETE.adresse, codePostal: SOCIETE.codePostal, ville: SOCIETE.ville, pays, telephone: SOCIETE.telephone,
  email: SOCIETE.email, siteWeb: SOCIETE.siteWeb, piedDocument: SOCIETE.piedFacture, couleurPrimaire: SOCIETE.couleurPrimaire, logoId: null,
});
const empreinteCopie = (copie) => createHash('sha256').update(JSON.stringify(Object.entries(copie))).digest('hex');
const EMPREINTE_AVANT = 'f4dc9dd4ff09af3ec859a83e24dcaf2b69cdbc756e6ecdad5ec63d7484633aab';

// Adresses imprimées attendues (contrat, « Impression » : texte inchangé ; critère 6). Ce sont celles que le code d'avant le lot
// copiait pour les mêmes données : critère 5 de FE-1c sur main à 01325bc (identite-fiscale-clients.test.mjs), « France » omis.
const SITE_FR = { nom: 'TEST Facturation Paris', adresse: '8 rue du Client', complementAdresse: 'Bâtiment C', codePostal: '75008', ville: 'Paris', codePays: 'FR', estSiteFacturation: true };
const SITE_BE = { nom: 'TEST Facturation Bruxelles', adresse: '12 rue Principale', codePostal: '1000', ville: 'Bruxelles', codePays: 'BE', estSiteFacturation: true };
const ADRESSE_FR = '8 rue du Client\nBâtiment C\n75008 Paris';
const ADRESSE_BE = '12 rue Principale\n1000 Bruxelles\nBelgique';

// Empreinte d'une table : nombre de lignes et contenu, sans la dernière utilisation d'une clé ni les colonnes écartées.
const sqlEmpreinte = (table, sans = []) => {
  const ligne = `(to_jsonb(x) - 'dernierUsageLe'${sans.map((c) => ` - '${c}'`).join('')})`;
  return `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(${ligne}::text, '|' ORDER BY ${ligne}::text), '')) AS h FROM "${table}" x`;
};

// Chemins des clés nommées `pays` dans une réponse JSON, à toute profondeur (critère 5).
function clesPays(valeur, chemin = '$') {
  if (Array.isArray(valeur)) return valeur.flatMap((v, i) => clesPays(v, `${chemin}[${i}]`));
  if (!valeur || typeof valeur !== 'object') return [];
  return Object.entries(valeur).flatMap(([cle, v]) => [...(cle === 'pays' ? [`${chemin}.pays`] : []), ...clesPays(v, `${chemin}.${cle}`)]);
}

// Migrations du dépôt jusqu'à `borne` exclue, copiées dans un dossier temporaire avec le schéma ; `deployer` les applique.
function migrationsJusqua(borne) {
  const dossier = mkdtempSync(join(tmpdir(), 'iris-fe2a1-'));
  const schema = join(dossier, 'schema.prisma');
  const migrations = join(dossier, 'migrations');
  copyFileSync(join(dossierPrisma, 'schema.prisma'), schema);
  mkdirSync(migrations);
  copyFileSync(join(dossierPrisma, 'migrations/migration_lock.toml'), join(migrations, 'migration_lock.toml'));
  const toutes = readdirSync(join(dossierPrisma, 'migrations')).filter((nom) => nom !== 'migration_lock.toml').sort();
  assert.ok(toutes.includes(MIGRATION), `${MIGRATION} : migration absente`);
  assert.ok(toutes.includes(MIGRATION_PRECEDENTE) && toutes.indexOf(MIGRATION_PRECEDENTE) < toutes.indexOf(MIGRATION), 'la migration du lot suit celle de FE-1c');
  for (const nom of toutes.filter((n) => n < borne)) cpSync(join(dossierPrisma, 'migrations', nom), join(migrations, nom), { recursive: true });
  return { dossier, schema, migrations };
}
function deployer(schema, url) {
  execFileSync(resolve(dossierServeur, 'node_modules/.bin/prisma'), ['migrate', 'deploy', '--schema', schema], {
    env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8', stdio: 'pipe', timeout: 180_000,
  });
}

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_fe2a1_${randomBytes(6).toString('hex')}`;
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenance.toString() });
    let baseCreee = false;
    let dossierMigrations = null;
    const environnementAvant = {};
    const NOMS_ENVIRONNEMENT = ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID'];
    // Identité figée d'avant le lot, posée en base avant la migration.
    const IDENTITE_AVANT_ID = randomUUID();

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
    const creerSite = (clientId, corps, auth = sa(), porte = '/api') => appeler('post', `${porte}/clients/${clientId}/sites`, corps, auth);
    const modifierSite = (clientId, siteId, corps, auth = sa(), porte = '/api') => appeler('put', `${porte}/clients/${clientId}/sites/${siteId}`, corps, auth);
    const ecrireSociete = (corps, auth = sa()) => appeler('put', '/api/company', corps, auth);
    // Remise de la société à son code d'avant chaque test (FR), sans passer par l'API ni écrire au journal.
    const remettreSociete = () => prisma.$executeRaw`UPDATE "CompanySettings" SET "codePays" = 'FR' WHERE "id" = 'singleton'`;

    // --- État de la base ---
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(['Client', 'ClientSite', 'CompanySettings', 'JournalSaisieChantier', 'JournalAdministration', 'Facture', 'IdentiteEmetteur', 'ApiAccessKey'].every((t) => tables.includes(t)) && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map((t) => sqlEmpreinte(t)).join(' UNION ALL ');
      }
      return Object.fromEntries((await prisma.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]).sort();
    const ligneSite = async (id) => {
      const [ligne] = await prisma.$queryRaw`SELECT "id", "clientId", "nom", "codePays", "estSiteFacturation", "principal", "estSiegeSocial" FROM "ClientSite" WHERE "id" = ${id}`;
      return ligne;
    };
    // Site de facturation retenu, lu en SQL dans l'ordre de SITE_FACTURATION_ORDRE (factures/metier.ts:11) : témoin indépendant
    // du code, qui vérifie aussi que chaque scénario retient bien le site attendu dans la collation de la base.
    const retenu = async (clientId) => {
      const [ligne] = await prisma.$queryRaw`SELECT "id", "codePays" FROM "ClientSite" WHERE "clientId" = ${clientId}
        ORDER BY "estSiteFacturation" DESC, "principal" DESC, "estSiegeSocial" DESC, "nom" ASC, "id" ASC LIMIT 1`;
      return ligne ? { siteId: ligne.id, codePays: ligne.codePays } : null;
    };
    const journal = (clientId) => prisma.journalSaisieChantier.findMany({ where: { clientId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const contenu = (e) => ({
      chantierId: e.chantierId, interventionId: e.interventionId, contratMaintenanceId: e.contratMaintenanceId, contratRecurrentId: e.contratRecurrentId,
      clientId: e.clientId, cible: e.cible, cibleId: e.cibleId, action: e.action, auteurId: e.auteurId, auteurNom: e.auteurNom,
      avant: e.avant, apres: e.apres, motif: e.motif,
    });
    const attendue = (clientId, auteur, action, avant, apres) => ({
      chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: null,
      clientId, cible: 'CLIENT', cibleId: clientId, action, auteurId: auteur.id, auteurNom: auteur.name, avant, apres, motif: null,
    });
    const journalSociete = () => prisma.journalAdministration.findMany({ where: { type: 'SOCIETE' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const codePaysSociete = async () => (await prisma.$queryRaw`SELECT "codePays" FROM "CompanySettings" WHERE "id" = 'singleton'`)[0].codePays;

    // Un refus : statut, message exact, empreinte de toute la base inchangée.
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
    const sirenLibre = async () => {
      for (;;) {
        const siren = String(randomInt(100_000_000, 1_000_000_000));
        const [{ n }] = await prisma.$queryRaw`SELECT count(*)::int AS n FROM "Client" WHERE "siren" = ${siren}`;
        if (n === 0) return siren;
      }
    };
    // Fiche écrite directement en SQL (sans journal, comme une fiche existante).
    const insererClient = async () => {
      const id = randomUUID();
      await prisma.$executeRaw`INSERT INTO "Client" ("id", "raisonSociale", "updatedAt") VALUES (${id}, ${`TEST Client FE-2a-1 ${suffixe()}`}, now())`;
      return { id };
    };
    // Site écrit directement en SQL, sans colonne `pays` (retirée par le lot).
    const insererSite = async (clientId, { nom, codePays = 'FR', estSiteFacturation = false, principal = false, estSiegeSocial = false }) => {
      const id = randomUUID();
      await prisma.$executeRaw`INSERT INTO "ClientSite" ("id", "clientId", "nom", "adresse", "codePostal", "ville", "codePays", "estSiteFacturation", "principal", "estSiegeSocial", "updatedAt")
        VALUES (${id}, ${clientId}, ${nom}, '1 rue du Site', '1000', 'Ville', ${codePays}, ${estSiteFacturation}, ${principal}, ${estSiegeSocial}, now())`;
      return ligneSite(id);
    };
    const preparer = async (sites) => {
      const client = await insererClient();
      const lignes = [];
      for (const site of sites) lignes.push(await insererSite(client.id, site));
      return { client, sites: lignes };
    };
    const creerCle = async (scopes) => {
      const cle = await ok(appeler('post', '/api/admin/api-keys', { nom: `TEST FE-2a-1 clé ${scopes.join(' ')} ${suffixe()}`, scopes }, sa()), 201);
      return entete(cle.apiKey);
    };

    // Une transaction de test tient la fiche (FOR UPDATE) : la requête part, attend ce verrou (constaté par pg_blocking_pids),
    // puis la transaction change la base directement et valide. Modèle : `sousVerrou` de identite-fiscale-clients.test.mjs.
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

    // --- Facturation, signature, documents ---
    const jour = () => {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date());
      const v = (type) => parts.find((p) => p.type === type).value;
      return `${v('day')}-${v('month')}-${v('year')}`;
    };
    // Client facturable créé par l'API en session (SIREN), avec son premier site, désigné site de facturation.
    const clientFacturable = async (site) => {
      const client = await ok(appeler('post', '/api/clients', { raisonSociale: `TEST Client FE-2a-1 ${site.codePays} ${suffixe()}`, siren: await sirenLibre() }, sa()), 201);
      const cree = await ok(creerSite(client.id, site), 201);
      return { client, site: cree };
    };
    const brouillon = (clientId) => ok(appeler('post', '/api/factures', {
      clientId, dateEmission: jour(), dateEcheance: jour(), origine: 'HORS_AFFAIRE', motifHorsAffaire: `TEST FE-2a-1 émission ${suffixe()}`,
      lignes: [{ designation: 'TEST FE-2a-1 maintenance', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }],
    }, sa()), 201);
    const emettre = async (clientId) => {
      const emise = await ok(appeler('post', `/api/factures/${(await brouillon(clientId)).id}/emettre`, {}, sa()));
      assert.equal(emise.statut, 'EMISE', JSON.stringify(emise));
      return emise;
    };
    const devisEnvoye = async (clientId) => {
      const devis = await ok(appeler('post', '/api/devis', { clientId, objet: `TEST FE-2a-1 devis ${suffixe()}`, lignes: [{ designation: 'TEST FE-2a-1 pose', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }, sa()), 201);
      await ok(appeler('put', `/api/devis/${devis.id}/statut`, { statut: 'ENVOYE' }, sa()));
      return devis;
    };
    const signer = async (devisId) => {
      assert.equal((await appeler('post', `/api/devis/${devisId}/signature`, { signataire: 'TEST Signataire FE-2a-1', confirme: true }, sa())).status, 201);
      return prisma.devisSignature.findUniqueOrThrow({ where: { devisId } });
    };
    // Texte d'un PDF (pdf-parse), lignes sans espaces de bord.
    const lignesPdf = async (chemin) => {
      const res = await request(app).get(chemin).set(sa()).buffer(true).parse((reponse, fin) => { const morceaux = []; reponse.on('data', (m) => morceaux.push(m)); reponse.on('end', () => fin(null, Buffer.concat(morceaux))); });
      assert.equal(res.status, 200, `${chemin} : ${res.status} ${String(res.body).slice(0, 300)}`);
      const lecteur = new PDFParse({ data: res.body });
      const { text } = await lecteur.getText();
      await lecteur.destroy();
      return text.split('\n').map((l) => l.trim()).filter(Boolean);
    };
    const compter = (lignes, texte) => lignes.filter((l) => l === texte).length;
    // Ce qu'une facture émise porte en base : la pièce (montants, numéro, copies), ses lignes, sa ventilation, son identité figée.
    const pieceEnBase = async (id) => {
      const facture = await prisma.facture.findUniqueOrThrow({ where: { id }, include: { lignes: { orderBy: { ordre: 'asc' } }, ventilationTva: { orderBy: { tauxTva: 'asc' } }, identiteEmetteur: true } });
      return JSON.parse(JSON.stringify(facture));
    };

    before(async () => {
      assert.ok(['127.0.0.1', 'localhost'].includes(source.hostname), 'seul un PostgreSQL local est autorisé');
      assert.notEqual(source.pathname.slice(1), nomBase);
      await administrationPg.connect();
      await administrationPg.query(`CREATE DATABASE "${nomBase}"`);
      baseCreee = true;
      // 1. Base d'avant le lot : les migrations jusqu'à celle qui précède le lot.
      const avantLot = migrationsJusqua(MIGRATION);
      dossierMigrations = avantLot.dossier;
      deployer(avantLot.schema, cible.toString());
      // 2. Société d'avant le lot (pays « France » en texte) et l'identité figée qu'une émission d'avant le lot y avait écrite.
      const db = new pg.Client({ connectionString: cible.toString() });
      await db.connect();
      try {
        await db.query(`INSERT INTO "CompanySettings" ("id", "raisonSociale", "nomCommercial", "siret", "tvaIntra", "adresse", "codePostal", "ville", "pays", "telephone", "email", "siteWeb", "piedFacture", "couleurPrimaire", "fuseauHoraire", "updatedAt")
          VALUES ('singleton', $1, $2, $3, $4, $5, $6, $7, 'France', $8, $9, $10, $11, $12, 'Europe/Paris', now())`,
        [SOCIETE.raisonSociale, SOCIETE.nomCommercial, SOCIETE.siret, SOCIETE.tvaIntra, SOCIETE.adresse, SOCIETE.codePostal, SOCIETE.ville, SOCIETE.telephone, SOCIETE.email, SOCIETE.siteWeb, SOCIETE.piedFacture, SOCIETE.couleurPrimaire]);
        const copie = copieSociete('France');
        await db.query(`INSERT INTO "IdentiteEmetteur" ("id", "empreinte", "raisonSociale", "nomCommercial", "siret", "tvaIntra", "adresse", "codePostal", "ville", "pays", "telephone", "email", "siteWeb", "piedDocument", "couleurPrimaire", "logoId")
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NULL)`,
        [IDENTITE_AVANT_ID, empreinteCopie(copie), copie.raisonSociale, copie.nomCommercial, copie.siret, copie.tvaIntra, copie.adresse, copie.codePostal, copie.ville, copie.pays, copie.telephone, copie.email, copie.siteWeb, copie.piedDocument, copie.couleurPrimaire]);
      } finally {
        await db.end().catch(() => {});
      }
      // 3. La migration du lot (et toute migration qui la suivrait), par le dossier du dépôt.
      deployer(join(dossierPrisma, 'schema.prisma'), cible.toString());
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
        const compte = await prisma.user.create({ data: { email: `fe2a1.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST FE-2a-1 ${cle} ${s}`, role, ...extra } });
        comptes[cle] = { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
      }
      cles.ecriture = await creerCle(['clients:write']);
      cles.lectureEcriture = await creerCle(['clients:read', 'clients:write']);
      cles.lecture = await creerCle(['clients:read']);
      cles.societe = await creerCle(['company:read']);
      cles.parc = await creerCle(['equipements:read', 'equipements:write']);
      // Émission et signature : plan comptable, règles, TVA à 20 %, mentions légales publiées. La société n'est pas réécrite :
      // elle reste celle d'avant le lot, pour la reprise de son identité figée (critère 7).
      const compte = (code, libelle, nature) => ok(appeler('post', '/api/comptabilite/comptes', { code, libelle, nature }, sa()), 201);
      const clients = await compte('411000', 'TEST Clients FE-2a-1', 'ACTIF');
      const prestations = await compte('706000', 'TEST Prestations FE-2a-1', 'PRODUIT');
      const articles = await compte('707000', 'TEST Articles FE-2a-1', 'PRODUIT');
      const tva20 = await compte('445710', 'TEST TVA 20 FE-2a-1', 'TVA');
      const motif = 'TEST paramétrage comptable du lot FE-2a-1';
      for (const [cle, donnees] of [['CLIENT', { compteId: clients.id }], ['VENTE_PRESTATION', { compteId: prestations.id }], ['VENTE_ARTICLE', { compteId: articles.id }], ['JOURNAL_VENTES', { journal: 'VE' }]]) {
        await ok(appeler('put', `/api/comptabilite/regles/${cle}`, { ...donnees, motif }, sa()));
      }
      await ok(appeler('put', '/api/comptabilite/tva/20', { compteId: tva20.id, motif }, sa()));
      const version = await ok(appeler('post', '/api/mentions-legales', { mentions: 'TEST mentions FE-2a-1', cgv: 'TEST CGV FE-2a-1', penalites: 'TEST pénalités FE-2a-1', escompte: 'TEST escompte FE-2c-1', indemniteForfaitaire: 'TEST indemnité FE-2c-1' }, sa()), 201);
      await ok(appeler('post', `/api/mentions-legales/${version.version}/publier`, {}, sa()));
    });

    after(async () => {
      await prisma?.$disconnect().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      for (const nom of NOMS_ENVIRONNEMENT) { if (environnementAvant[nom] === undefined) delete process.env[nom]; else process.env[nom] = environnementAvant[nom]; }
      if (dossierMigrations) rmSync(dossierMigrations, { recursive: true, force: true });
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
    // Critère 7 : la ligne IdentiteEmetteur d'avant le lot est reprise (premier test : la société n'a pas encore changé)
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 7 : « L'en-tête de la société imprime « France » pour FR, et une émission après la migration reprend la ligne
    // IdentiteEmetteur d'avant. » Contrat : « copieIdentite copie libellePays(codePays) dans IdentiteEmetteur.pays : « France »
    // pour FR, donc la même empreinte et la même ligne IdentiteEmetteur réutilisée pour une société inchangée ». La ligne posée
    // avant la migration porte l'empreinte d'avant le lot. Écarte : le code (FR) copié au lieu du libellé, ou le pays omis pour
    // FR (l'en-tête n'imprimerait plus « France ») ; une reprise du pays en texte par la migration (la société garde FR).
    // Lot FE-2a-2 (cadrage v3 du 12-12-2026, § 3.1 et choix par défaut 2, à confirmer) : la copie porte aussi le code pays, le
    // SIREN et l'adresse de réception des statuts, compris dans l'empreinte ; « codePays étant toujours renseigné, la première
    // émission après le lot crée une ligne nouvelle, même sans autre changement ; les lignes d'avant le lot restent, immuables ».
    // Cette base étant migrée jusqu'au bout, l'émission et la signature partagent donc une ligne nouvelle, qui porte les mêmes
    // données imprimées que celle d'avant FE-2a-1 (pays « France »), et le code FR.
    test('critère 7 : une émission et une signature après la migration partagent une même ligne IdentiteEmetteur, aux données de celle d’avant le lot (« France »), nouvelle depuis FE-2a-2, et l’en-tête imprime « France »', async () => {
      assert.equal(empreinteCopie(copieSociete('France')), EMPREINTE_AVANT, 'empreinte d’avant le lot (formule du lot 6a-1)');
      const avant = await prisma.identiteEmetteur.findUniqueOrThrow({ where: { id: IDENTITE_AVANT_ID } });
      assert.equal(avant.empreinte, EMPREINTE_AVANT);
      assert.equal(await codePaysSociete(), 'FR', 'la migration a donné FR à la société');
      const nombre = await prisma.identiteEmetteur.count();
      const { client } = await clientFacturable(SITE_FR);
      const emise = await emettre(client.id);
      assert.notEqual(emise.identiteEmetteurId, IDENTITE_AVANT_ID, 'facture : ligne nouvelle depuis FE-2a-2 (code pays dans l’empreinte)');
      const signature = await signer((await devisEnvoye(client.id)).id);
      assert.equal(signature.identiteEmetteurId, emise.identiteEmetteurId, 'devis signé : même ligne que la facture');
      assert.equal(await prisma.identiteEmetteur.count(), nombre + 1, 'une seule ligne IdentiteEmetteur nouvelle');
      const nouvelle = await prisma.identiteEmetteur.findUniqueOrThrow({ where: { id: emise.identiteEmetteurId } });
      const { id: _id, empreinte: _empreinte, createdAt: _cree, siren, codePays, adresseReceptionStatuts, ...imprimees } = nouvelle;
      const { id: _ida, empreinte: _empreintea, createdAt: _creea, siren: _sirena, codePays: _codea, adresseReceptionStatuts: _adressea, ...imprimeesAvant } = avant;
      assert.deepEqual(imprimees, imprimeesAvant, 'mêmes données imprimées que la ligne d’avant le lot, pays « France » compris');
      assert.deepEqual({ siren, codePays, adresseReceptionStatuts }, { siren: null, codePays: 'FR', adresseReceptionStatuts: null }, 'copies de FE-2a-2 (société sans SIREN ni adresse BT-34)');
      assert.deepEqual(await prisma.identiteEmetteur.findUniqueOrThrow({ where: { id: IDENTITE_AVANT_ID } }), avant, 'ligne d’avant le lot inchangée');
      // En-tête : « France » après la ville de la société ; l'adresse du client (site français) l'omet : une seule occurrence.
      const lignes = await lignesPdf(`/api/factures/${emise.id}/document.pdf`);
      const ville = lignes.indexOf(`${SOCIETE.codePostal} ${SOCIETE.ville}`);
      assert.ok(ville >= 0, `localité de la société absente :\n${lignes.join('\n')}`);
      assert.equal(lignes[ville + 1], 'France', `« France » après la localité de la société :\n${lignes.join('\n')}`);
      assert.equal(compter(lignes, 'France'), 1, `« France » imprimé une seule fois (en-tête) :\n${lignes.join('\n')}`);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 1 : modèle de données de la base migrée
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 1 : « Une base migrée a codePays = FR et n'a plus de colonne pays, ni sur CompanySettings ni sur ClientSite. »
    // Contrat : « CompanySettings.codePays TEXT NOT NULL DEFAULT 'FR' » ; « IdentiteEmetteur.pays reste (copie figée) ; FE-2a-1
    // n'ajoute aucune colonne à IdentiteEmetteur ». Écarte : une colonne nullable ou sans défaut ; un défaut autre que FR ; une
    // colonne `pays` gardée (deux sources) ; IdentiteEmetteur.pays retiré (copies émises perdues). Lot FE-2a-2 (cadrage v3 du
    // 12-12-2026, § 3.1) : l'identité figée reçoit en plus le code pays copié, facultatif (NULL pour les lignes d'avant le lot).
    test('critère 1 : la base migrée donne à la société un code pays FR, NOT NULL, FR par défaut, et n’a plus de colonne pays ni sur la société ni sur les sites ; l’identité figée garde son pays, et reçoit son code (FE-2a-2)', async () => {
      const [migration] = await prisma.$queryRaw`SELECT "finished_at", "rolled_back_at" FROM "_prisma_migrations" WHERE "migration_name" = ${MIGRATION}`;
      assert.ok(migration?.finished_at && !migration.rolled_back_at, `migration ${MIGRATION} appliquée`);
      const colonnes = async (table) => Object.fromEntries((await prisma.$queryRaw`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ${table}`).map((c) => [c.column_name, [c.data_type, c.is_nullable, c.column_default]]));
      const societe = await colonnes('CompanySettings');
      assert.deepEqual(societe.codePays, ['text', 'NO', "'FR'::text"], 'CompanySettings.codePays');
      assert.equal(Object.hasOwn(societe, 'pays'), false, 'CompanySettings.pays retirée');
      const site = await colonnes('ClientSite');
      assert.deepEqual(site.codePays, ['text', 'NO', "'FR'::text"], 'ClientSite.codePays inchangée');
      assert.equal(Object.hasOwn(site, 'pays'), false, 'ClientSite.pays retirée');
      const identite = await colonnes('IdentiteEmetteur');
      assert.deepEqual(identite.pays, ['text', 'YES', null], 'IdentiteEmetteur.pays reste');
      assert.deepEqual(identite.codePays, ['text', 'YES', null], 'code pays copié sur l’identité figée (FE-2a-2), facultatif, sans défaut');
      assert.equal(await codePaysSociete(), 'FR', 'ligne existante à FR');
    });

    // Contrat : « CompanySettings_codePays_check : CHECK ("codePays" ~ '^[A-Z]{2}$') (comme ClientSite_codePays_check) ». Écarte une
    // contrainte absente, mal nommée (le filet de l'API la reconnaît par son nom) ou trop large (minuscules, trois lettres, vide).
    // Témoin : un code de deux majuscules hors liste est admis par la base (l'appartenance à la liste est contrôlée par l'API).
    test('la base refuse sous le nom CompanySettings_codePays_check un code pays qui n’est pas deux majuscules', async () => {
      const [contrainte] = await prisma.$queryRaw`SELECT conname, convalidated, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'CompanySettings_codePays_check'`;
      assert.ok(contrainte?.convalidated, 'contrainte présente et validée');
      try {
        for (const codePays of ['fr', 'Fr', 'FRA', 'F', '', '1A', 'F1']) {
          const avant = await empreinte();
          await assert.rejects(prisma.$executeRaw`UPDATE "CompanySettings" SET "codePays" = ${codePays} WHERE "id" = 'singleton'`, (erreur) => {
            assert.match(String(erreur.message), /23514/, `${JSON.stringify(codePays)} : ${erreur.message}`);
            assert.ok(String(erreur.message).includes('CompanySettings_codePays_check'), `${JSON.stringify(codePays)} : ${erreur.message}`);
            return true;
          });
          assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${JSON.stringify(codePays)} : rien d’écrit`);
        }
        assert.equal(await prisma.$executeRaw`UPDATE "CompanySettings" SET "codePays" = 'ZZ' WHERE "id" = 'singleton'`, 1, 'ZZ : contrôle de l’API');
      } finally {
        await remettreSociete();
      }
    });

    // Contrat : « JournalSaisieChantier_client_check admet en plus CHANGEMENT_PAYS_FACTURATION (reprendre la définition de
    // 20261205220000_identite_fiscale_clients) ». Écarte une contrainte non étendue (l'écriture du journal échouerait), étendue
    // à toute action, ou qui perd ses autres conditions (cibleId = clientId, cible CLIENT).
    test('le journal admet l’action CHANGEMENT_PAYS_FACTURATION pour un client, garde les trois actions d’avant et refuse toute autre action', async () => {
      const client = await insererClient();
      const inserer = (action, cibleId = client.id) => prisma.$executeRaw`INSERT INTO "JournalSaisieChantier" ("id", "clientId", "cible", "cibleId", "action", "auteurId", "auteurNom", "avant", "apres")
        VALUES (${randomUUID()}, ${client.id}, 'CLIENT', ${cibleId}, ${action}, ${secours.id}, 'TEST insertion directe', '{"siteId":"a","codePays":"FR"}'::jsonb, '{"siteId":"b","codePays":"BE"}'::jsonb)`;
      for (const action of [ACTION_PAYS, ACTION_IDENTITE, 'DESACTIVATION', 'REACTIVATION']) assert.equal(await inserer(action), 1, action);
      for (const action of ['MODIFICATION', 'CHANGEMENT_PAYS', 'CHANGEMENT_SITE_FACTURATION', 'changement_pays_facturation']) {
        await assert.rejects(inserer(action), /JournalSaisieChantier_client_check/, action);
      }
      await assert.rejects(inserer(ACTION_PAYS, randomUUID()), /JournalSaisieChantier_client_check/, 'cibleId autre que la fiche');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Société : code pays (critères 2 à 4)
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 2 : « PUT /api/company avec codePays: "BE", puis lecture : BE ; l'entrée SOCIETE porte codePays FR → BE ». Contrat :
    // « le journal SOCIETE/MODIFICATION porte codePays dans avant/apres (changementsJournal, inchangé) » ; les réponses rendent
    // codePays et ne portent plus pays. Écarte : codePays ignoré (FR relu) ; un changement non journalisé, ou journalisé avec
    // d'autres clés ; une réponse qui garde `pays` ; une entrée écrite pour un renvoi du même code.
    test('critère 2 : le super administrateur passe la société en Belgique ; relue BE par chaque lecteur, sans pays ; l’entrée SOCIETE porte codePays FR → BE ; un renvoi du même code n’écrit rien', async () => {
      try {
        const avant = await empreinte();
        const journalAvant = new Set((await journalSociete()).map((e) => e.id));
        const reponse = await ok(ecrireSociete({ codePays: 'BE' }));
        assert.deepEqual(tablesChangees(avant, await empreinte()), ['CompanySettings', 'JournalAdministration'], 'tables écrites');
        assert.equal(reponse.codePays, 'BE', 'réponse de PUT');
        assert.deepEqual(clesPays(reponse), [], 'réponse de PUT sans pays');
        assert.equal(await codePaysSociete(), 'BE', 'base');
        const entrees = (await journalSociete()).filter((e) => !journalAvant.has(e.id));
        assert.equal(entrees.length, 1, 'une entrée SOCIETE');
        assert.deepEqual([entrees[0].domaine, entrees[0].action, entrees[0].auteurId, entrees[0].avant, entrees[0].apres],
          ['REGLAGES', 'MODIFICATION', secours.id, { codePays: 'FR' }, { codePays: 'BE' }]);
        // Lecture par chaque compte connecté (GET /api/company, ouverte à tous), et par la clé company:read.
        for (const [quoi, auth] of [['SA', sa()], ...[...GESTION, ...SANS_GESTION].map(([cle]) => [cle, comptes[cle].auth])]) {
          const lu = await ok(appeler('get', '/api/company', undefined, auth));
          assert.equal(lu.codePays, 'BE', `${quoi} : codePays`);
          assert.deepEqual(clesPays(lu), [], `${quoi} : sans pays`);
        }
        const parCle = await ok(appeler('get', '/api/v1/company', undefined, cles.societe));
        assert.equal(parCle.codePays, 'BE', 'clé company:read : codePays');
        assert.deepEqual(clesPays(parCle), [], 'clé company:read : sans pays');
        // Renvoi du même code, avec un autre champ inchangé : aucune entrée.
        const renvoi = new Set((await journalSociete()).map((e) => e.id));
        await ok(ecrireSociete({ codePays: 'BE', ville: SOCIETE.ville }));
        assert.equal((await journalSociete()).filter((e) => !renvoi.has(e.id)).length, 0, 'renvoi du même code : aucune entrée');
        // Retour en France : entrée BE → FR.
        const retour = new Set((await journalSociete()).map((e) => e.id));
        await ok(ecrireSociete({ codePays: 'FR' }));
        const entreesRetour = (await journalSociete()).filter((e) => !retour.has(e.id));
        assert.deepEqual(entreesRetour.map((e) => [e.avant, e.apres]), [[{ codePays: 'BE' }, { codePays: 'FR' }]]);
      } finally {
        await remettreSociete();
      }
    });

    // Critère 3 : « codePays hors liste (ZZ), fr, "" ou null → 400 REFUS_CODE_PAYS, sans écriture ». Contrat : « sans normalisation
    // (pas de passage en majuscules, pas de trim) » ; « d'un autre type → 400 ». Chaque refus : société, journal et toute la base
    // inchangés, même avec un autre champ valide dans le corps. Écarte : une normalisation (fr, ' FR' admis) ; null ou vide admis
    // (le code est obligatoire) ; une liste trop large (EU, XK, XI) ; une écriture partielle des autres champs.
    test('critère 3 : un code pays hors liste, en minuscules, vide, null, avec espaces ou d’un autre type est refusé en 400 au message exact, sans rien écrire', async () => {
      for (const codePays of ['ZZ', 'fr', 'be', '', null, ' FR', 'FR ', 'FRA', 'EU', 'XK', 'XI', 33, true]) {
        await sansEcriture(() => ecrireSociete({ codePays }), 400, MESSAGES.codePays, `codePays ${JSON.stringify(codePays)}`);
        await sansEcriture(() => ecrireSociete({ codePays, telephone: '02 31 99 99 99' }), 400, MESSAGES.codePays, `codePays ${JSON.stringify(codePays)} avec un autre champ`);
      }
      assert.equal(await codePaysSociete(), 'FR');
    });

    // Critère 4 (société) : « pays envoyé → 400, sans écriture : pour la société (REFUS_PAYS_SOCIETE) ». Contrat : « quelle que soit
    // sa valeur (null, "", "France" compris) » ; « avant toute écriture ». Écarte : la clé ignorée en silence (200, libellé perdu) ;
    // « France » admis (valeur par défaut d'avant le lot, que renverrait un ancien écran) ; un refus de `pays` après le contrôle du
    // code (REFUS_CODE_PAYS pour un code hors liste).
    test('critère 4 : un corps de la société qui porte pays, quelle que soit sa valeur, est refusé en 400 au message exact, sans rien écrire, avant le contrôle du code', async () => {
      for (const corps of [
        { pays: 'France' }, { pays: 'Belgique' }, { pays: null }, { pays: '' }, { pays: 'FR' },
        { codePays: 'BE', pays: 'Belgique' }, { codePays: 'FR', pays: 'France' }, { codePays: 'ZZ', pays: 'France' }, { codePays: 'fr', pays: null },
        { ...SOCIETE, pays: 'France' },
      ]) await sansEcriture(() => ecrireSociete(corps), 400, MESSAGES.paysSociete, JSON.stringify(corps));
      assert.equal(await codePaysSociete(), 'FR');
    });

    // Contrat : « la violation de CompanySettings_codePays_check en base est rendue avec REFUS_CODE_PAYS (400), comme les autres
    // contraintes de la société ». L'API contrôle la liste avant la base : pour éprouver ce filet, un déclencheur posé par le test
    // force un code de minuscules à l'écriture (modèle : le déclencheur posé par sso-identifiant.test.mjs). Écarte un 500, un
    // message qui recopierait l'erreur de la base, une écriture partielle (journal compris).
    test('une violation de la contrainte du code pays en base est rendue en 400 au message du code pays, sans rien écrire', async () => {
      await prisma.$executeRawUnsafe(`CREATE FUNCTION "test_fe2a1_code_pays_force"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW."codePays" := 'fr'; RETURN NEW; END $$`);
      try {
        await prisma.$executeRawUnsafe(`CREATE TRIGGER "test_fe2a1_code_pays_force" BEFORE UPDATE ON "CompanySettings" FOR EACH ROW EXECUTE FUNCTION "test_fe2a1_code_pays_force"()`);
        await sansEcriture(() => ecrireSociete({ codePays: 'BE' }), 400, MESSAGES.codePays, 'contrainte violée en base');
      } finally {
        await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS "test_fe2a1_code_pays_force" ON "CompanySettings"');
        await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS "test_fe2a1_code_pays_force"()');
      }
      assert.equal(await codePaysSociete(), 'FR');
    });

    // Droits inchangés : « PUT /api/company (super administrateur, inchangé) ». Écarte une garde affaiblie par le lot pour le code
    // pays (l'administration, le directeur ou un autre compte qui le changerait).
    test('seul le super administrateur change le code pays de la société : les autres comptes reçoivent 403, sans rien écrire', async () => {
      for (const [cle] of [...GESTION, ...SANS_GESTION]) {
        await sansEcriture(() => ecrireSociete({ codePays: 'BE' }, comptes[cle].auth), 403, MESSAGES.superAdmin, `${cle}, codePays`);
      }
      assert.equal(await codePaysSociete(), 'FR');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Sites : refus de `pays` (critère 4)
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 4 (sites) : « pays envoyé → 400, sans écriture : pour un site en session et par clé (REFUS_PAYS_SITE ; seul, null ou
    // concordant) ». Contrat : « avant le contrôle du code » ; REFUS_PAYS_SEUL et REFUS_PAYS_INCOHERENT supprimés. Le refus de
    // saisie passe aussi avant la garde de la clé (#801 et FE-1c), qui ne lit que la saisie admise. Écarte : un `pays` concordant
    // admis (lecture de FE-1c), un `pays` null ignoré, les anciens messages, un refus propre à la porte de session, une garde
    // de la clé passée avant la saisie (403 au lieu de 400).
    test('critère 4 : un corps de site qui porte pays, seul, null, vide ou concordant, est refusé en 400 au message exact, à la création et à la modification, en session et par clé, sans rien écrire', async () => {
      const { client, sites } = await preparer([{ nom: 'TEST A Paris', codePays: 'FR', estSiteFacturation: true }]);
      const nouveau = { nom: 'TEST B Bruxelles', adresse: '1 rue A', codePostal: '1000', ville: 'Bruxelles' };
      for (const corps of [
        { pays: 'Belgique' }, { pays: 'France' }, { pays: null }, { pays: '' },
        { codePays: 'BE', pays: 'Belgique' }, { codePays: 'FR', pays: 'France' }, { codePays: 'BE', pays: 'France' },
        { codePays: 'ZZ', pays: 'Pays imaginaire' }, { codePays: 'be', pays: 'Belgique' },
        { codePays: 'BE', pays: 'Belgique', estSiteFacturation: true },
      ]) {
        for (const [quoi, auth, porte] of [['SA', sa(), '/api'], ['AT', comptes.AT.auth, '/api'], ['clé clients:write', cles.ecriture, '/api/v1'], ['clé clients:read et clients:write', cles.lectureEcriture, '/api/v1']]) {
          await sansEcriture(() => creerSite(client.id, { ...nouveau, ...corps }, auth, porte), 400, MESSAGES.paysSite, `création, ${quoi}, ${JSON.stringify(corps)}`);
          await sansEcriture(() => modifierSite(client.id, sites[0].id, corps, auth, porte), 400, MESSAGES.paysSite, `modification, ${quoi}, ${JSON.stringify(corps)}`);
        }
      }
      assert.deepEqual(await retenu(client.id), { siteId: sites[0].id, codePays: 'FR' });
    });

    // Contrat : « un site créé sans codePays est en France (FR), comme aujourd'hui » ; « le serveur n'écrit plus de libellé ».
    // REFUS_CODE_PAYS reste, inchangé. Écarte un code par défaut autre que FR, un libellé rendu, un code hors liste admis.
    test('un site créé sans code pays est en France ; la réponse rend son code et pas de pays ; un code hors liste reste refusé au message du code pays', async () => {
      const client = await insererClient();
      const parDefaut = await ok(creerSite(client.id, { nom: 'TEST A Caen', adresse: '1 rue A', codePostal: '14000', ville: 'Caen' }), 201);
      assert.equal(parDefaut.codePays, 'FR');
      assert.deepEqual(clesPays(parDefaut), []);
      assert.equal((await ligneSite(parDefaut.id)).codePays, 'FR');
      for (const [quoi, auth, porte] of [['SA', sa(), '/api'], ['clé', cles.ecriture, '/api/v1']]) {
        for (const codePays of ['ZZ', 'fr', '', 33]) {
          await sansEcriture(() => creerSite(client.id, { nom: 'TEST Z', adresse: '1 rue A', codePostal: '1000', ville: 'Ville', codePays }, auth, porte), 400, MESSAGES.codePays, `${quoi}, ${JSON.stringify(codePays)}`);
        }
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // #801 : pays du site de facturation retenu (critères 8 et 9)
    // ------------------------------------------------------------------------------------------------------------------

    // Scénarios où le pays du site retenu change (contrat, « #801 », « Cas couverts » : « création d'un site désigné site de
    // facturation ; pose ou retrait du drapeau estSiteFacturation ; quand aucun site n'est désigné, changement du site principal,
    // du siège ou du nom qui fait l'ordre »). `avant` : rang du site retenu avant ; `apres` : rang du site retenu après, ou 'cree'.
    // Les deux sens (vers la France et hors de France) sont joués : un contrôle limité aux sites étrangers serait vu.
    const CHANGEMENTS = [
      { quoi: 'création d’un site belge désigné site de facturation, le site retenu (désigné) étant français',
        sites: [{ nom: 'TEST A Paris', codePays: 'FR', estSiteFacturation: true }], creer: { nom: 'TEST B Bruxelles', codePays: 'BE', estSiteFacturation: true }, apres: 'cree', de: 'FR', vers: 'BE' },
      { quoi: 'création d’un site belge désigné, le site retenu étant le site principal français',
        sites: [{ nom: 'TEST A Paris', codePays: 'FR', principal: true }], creer: { nom: 'TEST B Bruxelles', codePays: 'BE', estSiteFacturation: true }, apres: 'cree', de: 'FR', vers: 'BE' },
      { quoi: 'retrait du drapeau au profit d’un site belge',
        sites: [{ nom: 'TEST B Paris', codePays: 'FR', estSiteFacturation: true }, { nom: 'TEST A Bruxelles', codePays: 'BE' }], modifier: 0, corps: { estSiteFacturation: false }, apres: 1, de: 'FR', vers: 'BE' },
      { quoi: 'retrait du drapeau d’un site belge au profit du site principal français',
        sites: [{ nom: 'TEST A Bruxelles', codePays: 'BE', estSiteFacturation: true }, { nom: 'TEST B Paris', codePays: 'FR', principal: true }], modifier: 0, corps: { estSiteFacturation: false }, apres: 1, de: 'BE', vers: 'FR' },
      { quoi: 'drapeau posé sur un site allemand existant',
        sites: [{ nom: 'TEST A Paris', codePays: 'FR', estSiteFacturation: true }, { nom: 'TEST B Berlin', codePays: 'DE' }], modifier: 1, corps: { estSiteFacturation: true }, apres: 1, de: 'FR', vers: 'DE' },
      { quoi: 'aucun site désigné : site principal changé',
        sites: [{ nom: 'TEST A Paris', codePays: 'FR' }, { nom: 'TEST B Bruxelles', codePays: 'BE' }], modifier: 1, corps: { principal: true }, apres: 1, de: 'FR', vers: 'BE' },
      { quoi: 'aucun site désigné : principal retiré, le siège social belge passe devant',
        sites: [{ nom: 'TEST A Paris', codePays: 'FR', principal: true }, { nom: 'TEST B Bruxelles', codePays: 'BE', estSiegeSocial: true }], modifier: 0, corps: { principal: false }, apres: 1, de: 'FR', vers: 'BE' },
      { quoi: 'aucun site désigné : siège social changé',
        sites: [{ nom: 'TEST A Paris', codePays: 'FR' }, { nom: 'TEST B Bruxelles', codePays: 'BE' }], modifier: 1, corps: { estSiegeSocial: true }, apres: 1, de: 'FR', vers: 'BE' },
      { quoi: 'aucun site désigné : nom changé, qui fait passer le site belge devant',
        sites: [{ nom: 'TEST A Paris', codePays: 'FR' }, { nom: 'TEST B Bruxelles', codePays: 'BE' }], modifier: 1, corps: { nom: 'TEST 0 Bruxelles' }, apres: 1, de: 'FR', vers: 'BE' },
      { quoi: 'aucun site désigné : création d’un site belge dont le nom passe devant',
        sites: [{ nom: 'TEST B Paris', codePays: 'FR' }], creer: { nom: 'TEST A Bruxelles', codePays: 'BE' }, apres: 'cree', de: 'FR', vers: 'BE' },
      { quoi: 'aucun site désigné : création d’un site principal suisse',
        sites: [{ nom: 'TEST A Paris', codePays: 'FR' }], creer: { nom: 'TEST B Genève', codePays: 'CH', principal: true }, apres: 'cree', de: 'FR', vers: 'CH' },
    ];
    // Scénarios sans changement du pays retenu : premier site (contrat : « pas un changement ; permis à une clé, quel que soit son
    // pays ; aucune entrée ») ; site retenu changé sans changement de pays (« ni refusé ni journalisé ») ; site retenu inchangé.
    const SANS_CHANGEMENT = [
      { quoi: 'premier site, belge, d’un client sans site', sites: [], creer: { nom: 'TEST A Bruxelles', codePays: 'BE' } },
      { quoi: 'premier site, belge et désigné site de facturation', sites: [], creer: { nom: 'TEST A Bruxelles', codePays: 'BE', estSiteFacturation: true } },
      { quoi: 'création d’un site français désigné, le site retenu étant français (site retenu changé, pays inchangé)',
        sites: [{ nom: 'TEST A Paris', codePays: 'FR', estSiteFacturation: true }], creer: { nom: 'TEST B Lyon', codePays: 'FR', estSiteFacturation: true }, change: true },
      { quoi: 'création d’un site belge désigné, le site retenu étant belge (site retenu changé, pays inchangé)',
        sites: [{ nom: 'TEST A Liège', codePays: 'BE', estSiteFacturation: true }], creer: { nom: 'TEST B Bruxelles', codePays: 'BE', estSiteFacturation: true }, change: true },
      { quoi: 'retrait du drapeau au profit d’un site du même pays',
        sites: [{ nom: 'TEST B Paris', codePays: 'FR', estSiteFacturation: true }, { nom: 'TEST A Lyon', codePays: 'FR' }, { nom: 'TEST C Bruxelles', codePays: 'BE' }], modifier: 0, corps: { estSiteFacturation: false }, change: true },
      { quoi: 'aucun site désigné : principal posé sur un site du même pays',
        sites: [{ nom: 'TEST A Paris', codePays: 'FR' }, { nom: 'TEST B Lyon', codePays: 'FR' }, { nom: 'TEST C Bruxelles', codePays: 'BE' }], modifier: 1, corps: { principal: true }, change: true },
      { quoi: 'création d’un site belge non désigné, un site français étant désigné',
        sites: [{ nom: 'TEST B Paris', codePays: 'FR', estSiteFacturation: true }], creer: { nom: 'TEST A Bruxelles', codePays: 'BE' } },
      { quoi: 'aucun site désigné : nom changé sans changer l’ordre',
        sites: [{ nom: 'TEST A Paris', codePays: 'FR' }, { nom: 'TEST B Bruxelles', codePays: 'BE' }], modifier: 1, corps: { nom: 'TEST C Bruxelles' } },
      { quoi: 'ville d’un site belge non retenu',
        sites: [{ nom: 'TEST A Paris', codePays: 'FR', estSiteFacturation: true }, { nom: 'TEST B Bruxelles', codePays: 'BE' }], modifier: 1, corps: { ville: 'Liège' } },
    ];
    const ecritureDe = (scenario, depart, auth, porte) => (scenario.creer
      ? () => creerSite(depart.client.id, { adresse: '2 rue du Scénario', codePostal: '1000', ville: 'Ville', ...scenario.creer }, auth, porte)
      : () => modifierSite(depart.client.id, depart.sites[scenario.modifier].id, scenario.corps, auth, porte));

    // Critère 8 : « Une clé qui crée un site belge désigné site de facturation d'un client dont le site retenu est français, ou qui
    // retire le drapeau au profit d'un site belge, reçoit 403 REFUS_CLE_PAYS_FACTURATION, sans écriture. » Contrat : « Changement =
    // le client avait au moins un site avant l'écriture, et le codePays du site retenu après diffère du codePays du site retenu
    // avant » ; « transaction annulée ». Pour chaque scénario et chacune des deux clés d'écriture. Écarte : une garde limitée au
    // drapeau estSiteFacturation (site principal, siège ou nom oubliés) ; une garde limitée à la création ; un drapeau retiré à
    // l'ancien site (libererDrapeauxSite) sans annulation ; une garde qui compare le site et non son pays ; une écriture partielle.
    test('critère 8 : une clé clients:write reçoit 403 au message exact quand son écriture change le pays du site de facturation retenu, dans chaque cas couvert, sans rien écrire', async () => {
      for (const scenario of CHANGEMENTS) {
        for (const [nom, cle] of [['clé clients:write', cles.ecriture], ['clé clients:read et clients:write', cles.lectureEcriture]]) {
          const depart = await preparer(scenario.sites);
          assert.deepEqual(await retenu(depart.client.id), { siteId: depart.sites[0].id, codePays: scenario.de }, `${scenario.quoi} : site retenu de départ`);
          await sansEcriture(ecritureDe(scenario, depart, cle, '/api/v1'), 403, MESSAGES.clePaysFacturation, `${nom}, ${scenario.quoi}`);
          assert.deepEqual(await retenu(depart.client.id), { siteId: depart.sites[0].id, codePays: scenario.de }, `${nom}, ${scenario.quoi} : site retenu inchangé`);
        }
      }
    });

    // Critère 8 : « Une clé qui crée le premier site, belge, d'un client reçoit 201. » Contrat : « Changement du site retenu sans
    // changement de pays : ni refusé ni journalisé » ; premier site « permis à une clé, quel que soit son pays ; aucune entrée ».
    // Écarte : une garde qui refuserait tout site étranger, tout site désigné, ou tout changement du site retenu ; une entrée sans
    // auteur écrite pour une clé.
    test('critère 8 : une clé crée le premier site, belge, d’un client (201), et écrit sans refus ni entrée quand le pays du site retenu ne change pas', async () => {
      for (const scenario of SANS_CHANGEMENT) {
        const depart = await preparer(scenario.sites);
        const avant = await retenu(depart.client.id);
        const { res, entrees } = await ecrit(ecritureDe(scenario, depart, cles.ecriture, '/api/v1'), `clé, ${scenario.quoi}`, depart.client.id, ['ClientSite'], scenario.creer ? 201 : 200);
        assert.deepEqual(entrees, [], `clé, ${scenario.quoi} : aucune entrée`);
        assert.deepEqual(clesPays(res.body), [], `clé, ${scenario.quoi} : réponse sans pays`);
        const apres = await retenu(depart.client.id);
        if (scenario.change) assert.ok(apres.siteId !== avant.siteId && apres.codePays === avant.codePays, `${scenario.quoi} : site retenu changé, même pays`);
        if (!scenario.sites.length) assert.deepEqual(apres, { siteId: res.body.id, codePays: 'BE' }, `${scenario.quoi} : premier site retenu`);
      }
    });

    // Critère 9 : « En session, le changement est journalisé (CHANGEMENT_PAYS_FACTURATION) avec son auteur. » Contrat : « une entrée
    // au journal des clients, dans la transaction de l'écriture, avec son auteur : table journalSaisieChantier, cible CLIENT,
    // cibleId = clientId, action CHANGEMENT_PAYS_FACTURATION, avant = { siteId, codePays } du site retenu avant, apres = { siteId,
    // codePays } du site retenu après ». Chaque scénario par un compte qui gère les clients, à tour de rôle ; le premier et le
    // troisième par chacun d'eux. Écarte : un changement non journalisé ; une entrée au nom d'un autre compte ; l'avant ou l'après
    // d'un autre site (le site écrit au lieu du site retenu) ; un instantané du site entier ; une entrée rangée sous le site
    // (cibleId) ; une seconde entrée (MODIFICATION_IDENTITE_FISCALE) alors qu'aucun code n'a changé ; une écriture hors de la
    // transaction (tables écrites).
    test('critère 9 : en session, chaque changement du pays du site de facturation retenu écrit une entrée CHANGEMENT_PAYS_FACTURATION à son auteur, avant et après { siteId, codePays } des sites retenus', async () => {
      const auteurs = [['SA', secours], ...GESTION.map(([cle]) => [cle, comptes[cle]])];
      const jeux = CHANGEMENTS.flatMap((scenario, i) => (i === 0 || i === 2 ? auteurs.map((a) => [scenario, a]) : [[scenario, auteurs[i % auteurs.length]]]));
      for (const [scenario, [quoi, auteur]] of jeux) {
        const depart = await preparer(scenario.sites);
        const avant = await retenu(depart.client.id);
        assert.deepEqual(avant, { siteId: depart.sites[0].id, codePays: scenario.de }, `${scenario.quoi} : site retenu de départ`);
        const { res, entrees } = await ecrit(ecritureDe(scenario, depart, auteur.auth, '/api'), `${quoi}, ${scenario.quoi}`, depart.client.id, ['ClientSite', 'JournalSaisieChantier'], scenario.creer ? 201 : 200);
        const siteApres = scenario.apres === 'cree' ? res.body.id : depart.sites[scenario.apres].id;
        assert.deepEqual(await retenu(depart.client.id), { siteId: siteApres, codePays: scenario.vers }, `${quoi}, ${scenario.quoi} : site retenu après`);
        assert.deepEqual(entrees.map(contenu), [attendue(depart.client.id, auteur, ACTION_PAYS, avant, { siteId: siteApres, codePays: scenario.vers })], `${quoi}, ${scenario.quoi} : entrée`);
      }
      // Le journal de la fiche (écran) rend l'entrée.
      const depart = await preparer(CHANGEMENTS[0].sites);
      const { res, entrees } = await ecrit(ecritureDe(CHANGEMENTS[0], depart, comptes.AT.auth, '/api'), 'lecture du journal', depart.client.id, ['ClientSite', 'JournalSaisieChantier'], 201);
      const lu = await ok(appeler('get', `/api/clients/${depart.client.id}/journal-saisies`, undefined, comptes.AT.auth));
      assert.deepEqual(lu.map((e) => [e.id, e.action, e.avant, e.apres, e.auteurNom]),
        [[entrees[0].id, ACTION_PAYS, { siteId: depart.sites[0].id, codePays: 'FR' }, { siteId: res.body.id, codePays: 'BE' }, comptes.AT.name]]);
    });

    // Contrat : premier site « aucune entrée » ; « Changement du site retenu sans changement de pays : ni refusé ni journalisé ».
    // Écarte une entrée écrite à chaque changement du site retenu (choix 4.3 du v2, non retenu : cadrage, section 1), ou à la
    // création d'un premier site étranger.
    test('en session, le premier site d’un client, un changement du site retenu sans changement de pays et une écriture qui ne touche pas au site retenu n’écrivent aucune entrée', async () => {
      for (const [i, scenario] of SANS_CHANGEMENT.entries()) {
        const [quoi, auteur] = [['SA', secours], ...GESTION.map(([cle]) => [cle, comptes[cle]])][i % (GESTION.length + 1)];
        const depart = await preparer(scenario.sites);
        const { entrees } = await ecrit(ecritureDe(scenario, depart, auteur.auth, '/api'), `${quoi}, ${scenario.quoi}`, depart.client.id, ['ClientSite'], scenario.creer ? 201 : 200);
        assert.deepEqual(entrees, [], `${quoi}, ${scenario.quoi} : aucune entrée`);
      }
    });

    // Critère 9 : « une seule entrée (MODIFICATION_IDENTITE_FISCALE) quand seul le code du site retenu change ». Contrat : « Si le
    // siteId retenu est le même avant et après (seul son code a changé), aucune entrée CHANGEMENT_PAYS_FACTURATION » ; pour une
    // clé, « la règle de FE-1c s'applique d'abord : 403 REFUS_CLE_IDENTITE_FISCALE ». Écarte : deux entrées pour un seul changement ;
    // l'entrée du lot à la place de celle de FE-1c ; le message du lot rendu à la clé au lieu de celui de FE-1c.
    test('critère 9 : quand seul le code du site retenu change, une seule entrée MODIFICATION_IDENTITE_FISCALE en session, et 403 au message de FE-1c pour une clé, sans rien écrire', async () => {
      for (const sites of [
        [{ nom: 'TEST A Paris', codePays: 'FR', estSiteFacturation: true }],
        [{ nom: 'TEST B Paris', codePays: 'FR', estSiteFacturation: true }, { nom: 'TEST A Bruxelles', codePays: 'BE' }],
        [{ nom: 'TEST A Paris', codePays: 'FR' }, { nom: 'TEST B Bruxelles', codePays: 'BE' }],
      ]) {
        const depart = await preparer(sites);
        const site = depart.sites[0];
        for (const [nom, cle] of [['clé clients:write', cles.ecriture], ['clé clients:read et clients:write', cles.lectureEcriture]]) {
          await sansEcriture(() => modifierSite(depart.client.id, site.id, { codePays: 'DE' }, cle, '/api/v1'), 403, MESSAGES.cleIdentite, `${nom}, ${sites.length} site(s)`);
        }
        for (const [quoi, auteur, de, vers] of [['DIR', comptes.DIR, 'FR', 'DE'], ['SA', secours, 'DE', 'LU']]) {
          const { entrees } = await ecrit(() => modifierSite(depart.client.id, site.id, { codePays: vers }, auteur.auth), `${quoi}, ${sites.length} site(s)`, depart.client.id, ['ClientSite', 'JournalSaisieChantier']);
          assert.deepEqual(entrees.map(contenu), [attendue(depart.client.id, auteur, ACTION_IDENTITE, { siteId: site.id, codePays: de }, { siteId: site.id, codePays: vers })], `${quoi}, ${sites.length} site(s)`);
          assert.deepEqual(await retenu(depart.client.id), { siteId: site.id, codePays: vers });
        }
      }
    });

    // Conséquence du contrat pour un site non retenu dont le code change en même temps qu'il devient le site retenu : son code
    // change (entrée de FE-1c, MODIFICATION_IDENTITE_FISCALE, { siteId, codePays } du site écrit) et le pays du site retenu change
    // avec un autre site (entrée du lot, siteId différents). Un code changé sur un site qui reste non retenu ne relève que de
    // FE-1c. Écarte : l'entrée du lot omise parce qu'un code a changé dans la même requête ; l'entrée de FE-1c omise ; une entrée
    // du lot pour un site qui ne devient pas le site retenu.
    test('en session, un site qui devient le site retenu en changeant de code écrit les deux entrées ; un code changé sur un site non retenu n’écrit que celle de FE-1c', async () => {
      const depart = await preparer([{ nom: 'TEST A Paris', codePays: 'FR', estSiteFacturation: true }, { nom: 'TEST B Bruxelles', codePays: 'BE' }]);
      const [a, b] = depart.sites;
      const nonRetenu = await ecrit(() => modifierSite(depart.client.id, b.id, { codePays: 'NL' }, comptes.AD.auth), 'site non retenu', depart.client.id, ['ClientSite', 'JournalSaisieChantier']);
      assert.deepEqual(nonRetenu.entrees.map(contenu), [attendue(depart.client.id, comptes.AD, ACTION_IDENTITE, { siteId: b.id, codePays: 'BE' }, { siteId: b.id, codePays: 'NL' })]);
      const deux = await ecrit(() => modifierSite(depart.client.id, b.id, { codePays: 'DE', estSiteFacturation: true }, comptes.AD.auth), 'site devenu retenu', depart.client.id, ['ClientSite', 'JournalSaisieChantier']);
      const parAction = Object.fromEntries(deux.entrees.map((e) => [e.action, contenu(e)]));
      assert.deepEqual(Object.keys(parAction).sort(), [ACTION_PAYS, ACTION_IDENTITE].sort(), JSON.stringify(deux.entrees.map((e) => e.action)));
      assert.deepEqual(parAction[ACTION_IDENTITE], attendue(depart.client.id, comptes.AD, ACTION_IDENTITE, { siteId: b.id, codePays: 'NL' }, { siteId: b.id, codePays: 'DE' }));
      assert.deepEqual(parAction[ACTION_PAYS], attendue(depart.client.id, comptes.AD, ACTION_PAYS, { siteId: a.id, codePays: 'FR' }, { siteId: b.id, codePays: 'DE' }));
    });

    // Contrat : « sous le verrou du client qu'ils prennent déjà : lire { siteId, codePays } du site retenu avant l'écriture, puis
    // après l'écriture (dans la même transaction) ». Une transaction tient la fiche ; la clé crée un site français désigné, qui
    // ne change rien au regard de la fiche lue avant le verrou (site retenu français) ; pendant l'attente, le site retenu passe en
    // Belgique et la transaction valide : relu sous le verrou, le site retenu est belge, et le site français désigné en change le
    // pays. Écarte une lecture du site retenu avant le verrou (201, pays changé par une clé sans journal).
    test('le site retenu est relu sous le verrou du client : un pays changé pendant l’attente fait refuser à la clé un site désigné qui le change à nouveau', async () => {
      const depart = await preparer([{ nom: 'TEST A Paris', codePays: 'FR', estSiteFacturation: true }]);
      const nombre = async () => (await prisma.$queryRaw`SELECT count(*)::int AS n FROM "ClientSite" WHERE "clientId" = ${depart.client.id}`)[0].n;
      const res = await sousVerrou(depart.client.id,
        () => creerSite(depart.client.id, { nom: 'TEST B Lyon', adresse: '1 rue A', codePostal: '69000', ville: 'Lyon', codePays: 'FR', estSiteFacturation: true }, cles.ecriture, '/api/v1'),
        (tx) => tx.$executeRaw`UPDATE "ClientSite" SET "codePays" = 'BE' WHERE "id" = ${depart.sites[0].id}`);
      assert.equal(res.status, 403, JSON.stringify(res.body));
      assert.equal(res.body.error, MESSAGES.clePaysFacturation);
      assert.equal(await nombre(), 1, 'aucun site créé');
      assert.deepEqual(await retenu(depart.client.id), { siteId: depart.sites[0].id, codePays: 'BE' });
      assert.equal((await ligneSite(depart.sites[0].id)).estSiteFacturation, true, 'drapeau du site retenu gardé');
      assert.deepEqual(await journal(depart.client.id), []);
      // Témoin : sans changement concurrent, le même envoi est admis.
      const temoin = await preparer([{ nom: 'TEST A Paris', codePays: 'FR', estSiteFacturation: true }]);
      await ok(creerSite(temoin.client.id, { nom: 'TEST B Lyon', adresse: '1 rue A', codePostal: '69000', ville: 'Lyon', codePays: 'FR', estSiteFacturation: true }, cles.ecriture, '/api/v1'), 201);
    });

    // Même preuve pour la modification d'un site (contrat : « Dans creerSite et modifierSite […], sous le verrou du client […] :
    // lire { siteId, codePays } du site retenu avant l'écriture »). Une transaction tient la fiche ; la clé pose le drapeau sur un
    // site français non retenu, ce qui ne change rien au regard de la fiche lue avant le verrou (site retenu français) ; pendant
    // l'attente, le site retenu passe en Belgique et la transaction valide : relu sous le verrou, le site retenu est belge, et le
    // drapeau posé en change le pays. Seule l'écriture de la transaction de test reste en base (code du site A, colonne par
    // colonne) : la requête n'écrit ni drapeau, ni journal, ni autre table. Écarte une lecture du site retenu avant le verrou dans
    // modifierSite (200, drapeau retiré au site belge et pays de facturation changé par une clé, sans journal). Témoin : sans
    // changement concurrent, le même envoi est admis (site retenu changé, même pays).
    test('modification : le site retenu est relu sous le verrou du client ; un pays changé pendant l’attente fait refuser à la clé un drapeau qui le change à nouveau', async () => {
      const depart = await preparer([{ nom: 'TEST A Paris', codePays: 'FR', estSiteFacturation: true }, { nom: 'TEST B Lyon', codePays: 'FR' }]);
      const [a, b] = depart.sites;
      const lignes = (clientId) => prisma.$queryRaw`SELECT "id", "nom", "codePays", "estSiteFacturation", "principal", "estSiegeSocial", "updatedAt"
        FROM "ClientSite" WHERE "clientId" = ${clientId} ORDER BY "nom" ASC`;
      const avant = { base: await empreinte(), sites: await lignes(depart.client.id) };
      const res = await sousVerrou(depart.client.id,
        () => modifierSite(depart.client.id, b.id, { estSiteFacturation: true }, cles.ecriture, '/api/v1'),
        (tx) => tx.$executeRaw`UPDATE "ClientSite" SET "codePays" = 'BE' WHERE "id" = ${a.id}`);
      assert.equal(res.status, 403, JSON.stringify(res.body));
      assert.equal(res.body.error, MESSAGES.clePaysFacturation);
      assert.deepEqual(tablesChangees(avant.base, await empreinte()), ['ClientSite'], 'seule la table du changement concurrent change');
      assert.deepEqual(await lignes(depart.client.id), [{ ...avant.sites[0], codePays: 'BE' }, avant.sites[1]], 'drapeaux et sites inchangés par la requête');
      assert.deepEqual(await retenu(depart.client.id), { siteId: a.id, codePays: 'BE' });
      assert.deepEqual(await journal(depart.client.id), []);
      const temoin = await preparer([{ nom: 'TEST A Paris', codePays: 'FR', estSiteFacturation: true }, { nom: 'TEST B Lyon', codePays: 'FR' }]);
      const { entrees } = await ecrit(() => modifierSite(temoin.client.id, temoin.sites[1].id, { estSiteFacturation: true }, cles.ecriture, '/api/v1'), 'témoin', temoin.client.id, ['ClientSite']);
      assert.deepEqual(entrees, [], 'témoin : aucune entrée');
      assert.deepEqual(await retenu(temoin.client.id), { siteId: temoin.sites[1].id, codePays: 'FR' });
      assert.equal((await ligneSite(temoin.sites[0].id)).estSiteFacturation, false, 'témoin : drapeau retiré à l’ancien site retenu');
    });

    // Choix par défaut du lot (corps de la PR, « Choix par défaut, à confirmer ») : « Une clé qui change le code d'un site non
    // retenu et en fait le site retenu dans la même requête reçoit d'abord le refus de FE-1c. » Contrat de FE-1c : une clé ne
    // change pas le code pays d'un site (REFUS_CLE_IDENTITE_FISCALE). Pour chacune des deux clés d'écriture, statut, message
    // exact et empreinte de toute la base. Écarte : le refus du lot (REFUS_CLE_PAYS_FACTURATION) rendu à la place, parce que le
    // contrôle de FE-1c serait placé après celui du site retenu ; toute écriture partielle (drapeau posé, code changé, entrée).
    test('une clé qui change le code d’un site non retenu et en fait le site retenu dans la même requête reçoit d’abord le refus de FE-1c, sans rien écrire', async () => {
      const depart = await preparer([{ nom: 'TEST A Paris', codePays: 'FR', estSiteFacturation: true }, { nom: 'TEST B Bruxelles', codePays: 'BE' }]);
      for (const [nom, cle] of [['clé clients:write', cles.ecriture], ['clé clients:read et clients:write', cles.lectureEcriture]]) {
        await sansEcriture(() => modifierSite(depart.client.id, depart.sites[1].id, { codePays: 'DE', estSiteFacturation: true }, cle, '/api/v1'), 403, MESSAGES.cleIdentite, nom);
      }
      assert.deepEqual(await retenu(depart.client.id), { siteId: depart.sites[0].id, codePays: 'FR' });
      assert.deepEqual(await ligneSite(depart.sites[1].id), depart.sites[1], 'site B inchangé');
    });

    // Droits des sessions (existants, inchangés) : un compte qui ne gère pas les clients reçoit 403 avant toute lecture de la
    // saisie. La clé clients:read reçoit le refus de scope. Écarte une garde affaiblie par le lot.
    test('les comptes qui ne gèrent pas les clients et la clé clients:read ne créent pas de site désigné qui change le pays retenu : 403, sans rien écrire', async () => {
      const depart = await preparer(CHANGEMENTS[0].sites);
      for (const [cle] of SANS_GESTION) {
        await sansEcriture(ecritureDe(CHANGEMENTS[0], depart, comptes[cle].auth, '/api'), 403, MESSAGES.gestion, cle);
      }
      await sansEcriture(ecritureDe(CHANGEMENTS[0], depart, cles.lecture, '/api/v1'), 403, 'Scope requis : clients:write', 'clé clients:read');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère 5 : aucune des réponses listées ne porte `pays`
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 5 et contrat, « Réponses qui perdent pays » : la société (GET et PUT /api/company, GET /api/v1/company, prouvés au
    // critère 2) ; les sites de GET /api/clients, GET /api/clients/:id, POST et PUT des sites, et de leurs portes /api/v1 ;
    // clientSite de GET et POST /api/clients/:clientId/equipements et de leurs portes /api/v1 ; site des interventions et des
    // visites, en session. Chacune porte codePays là où elle portait pays. Écarte une réponse qui garderait un libellé calculé
    // (pays rendu sans colonne), ou qui perdrait le code.
    test('critère 5 : les sites des clients, des équipements, des interventions et des visites sont rendus avec leur code pays et sans pays, en session et par clé', async () => {
      const raisonSociale = `TEST Client réponses FE-2a-1 ${suffixe()}`;
      const client = await ok(appeler('post', '/api/clients', { raisonSociale, siren: await sirenLibre() }, sa()), 201);
      const site = await ok(creerSite(client.id, { ...SITE_BE, nom: 'TEST A Bruxelles' }), 201);
      const verifier = (corps, quoi, sites) => {
        assert.deepEqual(clesPays(corps), [], `${quoi} : sans pays`);
        for (const lu of sites(corps)) assert.equal(lu?.codePays, 'BE', `${quoi} : codePays`);
      };
      verifier(site, 'POST site', (c) => [c]);
      verifier(await ok(modifierSite(client.id, site.id, { ville: 'Bruxelles' })), 'PUT site', (c) => [c]);
      verifier(await ok(modifierSite(client.id, site.id, { ville: 'Bruxelles' }, cles.ecriture, '/api/v1')), 'PUT site par clé', (c) => [c]);
      verifier(await ok(creerSite(client.id, { nom: 'TEST B Liège', adresse: '3 rue A', codePostal: '4000', ville: 'Liège', codePays: 'BE' }, cles.ecriture, '/api/v1'), 201), 'POST site par clé', (c) => [c]);
      for (const [quoi, auth, porte] of [['session', sa(), '/api'], ['clé clients:read', cles.lecture, '/api/v1']]) {
        verifier(await ok(appeler('get', `${porte}/clients/${client.id}`, undefined, auth)), `GET client, ${quoi}`, (c) => c.sites);
        const liste = await ok(appeler('get', `${porte}/clients?q=${encodeURIComponent(raisonSociale)}`, undefined, auth));
        assert.equal(liste.clients.length, 1, `liste, ${quoi}`);
        verifier(liste, `GET clients, ${quoi}`, (c) => c.clients[0].sites);
      }
      // Parc d'équipements : création et lecture, en session et par clé.
      const modele = await ok(appeler('post', '/api/catalogue/equipements', { reference: `TEST-FE2A1-${suffixe()}`, nom: 'TEST Caméra FE-2a-1', prixVenteHt: '199', tauxTva: '20' }, sa()), 201);
      for (const [quoi, auth, porte] of [['session', sa(), '/api'], ['clé equipements', cles.parc, '/api/v1']]) {
        verifier(await ok(appeler('post', `${porte}/clients/${client.id}/equipements`, { catalogueEquipementId: modele.id, clientSiteId: site.id, numeroSerie: `TEST-SN-${suffixe()}` }, auth), 201), `POST équipement, ${quoi}`, (c) => [c.clientSite]);
        const parc = await ok(appeler('get', `${porte}/clients/${client.id}/equipements`, undefined, auth));
        assert.ok(parc.length >= 1, `parc, ${quoi}`);
        verifier(parc, `GET équipements, ${quoi}`, (c) => c.map((e) => e.clientSite));
      }
      // Intervention et visite d'un contrat, en session.
      const intervention = await ok(appeler('post', '/api/interventions', { clientId: client.id, siteId: site.id, titre: `TEST Intervention FE-2a-1 ${suffixe()}` }, sa()), 201);
      verifier(intervention, 'POST intervention', (c) => [c.site]);
      verifier(await ok(appeler('get', `/api/interventions/${intervention.id}`, undefined, sa())), 'GET intervention', (c) => [c.site]);
      const contrat = await ok(appeler('post', '/api/contrats-maintenance', { clientId: client.id, siteId: site.id, titre: `TEST Contrat FE-2a-1 ${suffixe()}`, periodiciteMois: 6, dureePrevisionnelleMinutes: 90, dateDebut: '01-11-2026' }, sa()), 201);
      const visite = await ok(appeler('post', `/api/contrats-maintenance/${contrat.id}/generer-intervention`, {}, sa()), 201);
      verifier(visite, 'visite générée', (c) => [c.site]);
      const liste = await ok(appeler('get', '/api/interventions', undefined, sa()));
      const lues = (Array.isArray(liste) ? liste : liste.interventions).filter((i) => [intervention.id, visite.id].includes(i.id));
      assert.equal(lues.length, 2, 'intervention et visite dans la liste');
      verifier(lues, 'GET interventions', (c) => c.map((i) => i.site));
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Impression et copies figées (critères 6, 7 et 10)
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 6 : « L'adresse imprimée d'un site belge porte « Belgique », celle d'un site français omet « France » ;
    // Facture.clientAdresse, DevisSignature.clientAdresse et IdentiteEmetteur.pays sont identiques à ceux d'avant le lot pour les
    // mêmes données. » Attendus : les copies du code d'avant le lot (critère 5 de FE-1c sur main) ; documents non figés (devis non
    // signé, compte rendu d'une intervention, contrat) : même texte (contrat, « Appelants à suivre »). Écarte : « France » imprimé
    // pour un site français (deux occurrences avec l'en-tête) ; le code BE au lieu du libellé ; un appelant resté sur l'ancien
    // champ (libellé perdu pour un site belge) ; un pays de l'identité figée autre que « France ».
    test('critère 6 : l’adresse copiée et imprimée d’un site belge porte « Belgique », celle d’un site français omet « France », sur la facture, le devis signé et non signé, le compte rendu et le contrat', async () => {
      for (const [site, adresse] of [[SITE_FR, ADRESSE_FR], [SITE_BE, ADRESSE_BE]]) {
        const { client, site: cree } = await clientFacturable(site);
        const emise = await emettre(client.id);
        assert.equal(emise.clientAdresse, adresse, `${site.codePays} : Facture.clientAdresse (réponse)`);
        assert.equal((await prisma.facture.findUniqueOrThrow({ where: { id: emise.id } })).clientAdresse, adresse, `${site.codePays} : Facture.clientAdresse (base)`);
        assert.equal((await prisma.identiteEmetteur.findUniqueOrThrow({ where: { id: emise.identiteEmetteurId } })).pays, 'France', `${site.codePays} : IdentiteEmetteur.pays`);
        const devisNonSigne = await devisEnvoye(client.id);
        const devisSigne = await devisEnvoye(client.id);
        assert.equal((await signer(devisSigne.id)).clientAdresse, adresse, `${site.codePays} : DevisSignature.clientAdresse`);
        // Compte rendu : intervention démarrée, un compte rendu écrit (modèle : compte-rendu-pdf.test.mjs).
        const intervention = await ok(appeler('post', '/api/interventions', { clientId: client.id, siteId: cree.id, titre: `TEST Compte rendu FE-2a-1 ${suffixe()}` }, sa()), 201);
        for (const statut of ['PLANIFIEE', 'EN_COURS']) await ok(appeler('patch', `/api/interventions/${intervention.id}/statut`, { statut }, sa()));
        await ok(appeler('post', `/api/interventions/${intervention.id}/rapports`, { contenu: 'TEST Compte rendu FE-2a-1.', cleEnvoi: randomUUID() }, sa()), 201);
        const contrat = await ok(appeler('post', '/api/contrats-maintenance', { clientId: client.id, siteId: cree.id, titre: `TEST Contrat imprimé FE-2a-1 ${suffixe()}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-11-2026' }, sa()), 201);
        for (const [quoi, chemin] of [
          ['facture', `/api/factures/${emise.id}/document.pdf`], ['devis signé', `/api/devis/${devisSigne.id}/document.pdf`],
          ['devis non signé', `/api/devis/${devisNonSigne.id}/document.pdf`], ['compte rendu', `/api/interventions/${intervention.id}/document.pdf`],
          ['contrat', `/api/contrats-maintenance/${contrat.id}/document.pdf`],
        ]) {
          const lignes = await lignesPdf(chemin);
          // « France » n'est imprimé que dans l'en-tête de la société ; « Belgique » l'est pour le site belge, jamais le code.
          assert.equal(compter(lignes, 'France'), 1, `${site.codePays}, ${quoi} : « France » dans l’en-tête seulement\n${lignes.join('\n')}`);
          assert.equal(compter(lignes, 'Belgique') > 0, site.codePays === 'BE', `${site.codePays}, ${quoi} : « Belgique »\n${lignes.join('\n')}`);
          assert.equal(lignes.some((l) => /(^|\s)(BE|FR)$/.test(l) && !l.startsWith('TVA')), false, `${site.codePays}, ${quoi} : aucun code brut\n${lignes.join('\n')}`);
        }
      }
    });

    // Copie figée (agent : « fiche du catalogue ou paramètre modifiés après coup ») et critère 10 : « Montants et pièces émises
    // inchangés ». Une facture et un devis signés pour un site français ; puis le site passe en Belgique (en session, entrée de
    // FE-1c) et la société aussi : la pièce émise (montants, numéro, lignes, ventilation, adresse copiée, identité figée) et son
    // document ne changent pas ; la pièce suivante copie le nouvel état (« Belgique » dans l'adresse, identité figée nouvelle au
    // pays « Belgique ») ; la société revenue en France, une nouvelle émission reprend la ligne IdentiteEmetteur française.
    // Lot FE-2a-2 (cadrage v3 du 12-12-2026, § 3.1 et choix par défaut 2, à confirmer ; instruction nominative complémentaire
    // de Claude Code au `redacteur-tests`) : la copie porte le SIREN, le code pays et l'adresse de réception des statuts, compris
    // dans l'empreinte ; la ligne française reprise est donc celle que crée la première émission après le lot (code FR), et
    // non plus la ligne d'avant le lot, qui reste inchangée. Écarte : une copie relue de la fiche ou de la société vivantes ; une
    // empreinte qui dépendrait d'autre chose que le contenu ; le code pays absent de la copie (FE-2a-2).
    test('copies figées et critère 10 : un pays changé après coup, sur le site ou sur la société, ne change ni la pièce émise ni son document ; la pièce suivante copie le nouvel état', async () => {
      try {
        const { client, site } = await clientFacturable(SITE_FR);
        const emise = await emettre(client.id);
        const signature = await signer((await devisEnvoye(client.id)).id);
        const pieceAvant = await pieceEnBase(emise.id);
        const documentAvant = await lignesPdf(`/api/factures/${emise.id}/document.pdf`);
        assert.deepEqual([Number(pieceAvant.totalHt), Number(pieceAvant.totalTva), Number(pieceAvant.totalTtc)], [100, 20, 120], 'montants émis');
        // FE-2a-2 : la copie de la société (sans SIREN ni adresse des statuts) porte en fin le code pays ; la ligne figée française
        // est celle de cette copie, et non la ligne d'avant le lot.
        const copieFe2a2 = (pays, codePays) => ({ ...copieSociete(pays), siren: null, codePays, adresseReceptionStatuts: null });
        const identiteFrance = pieceAvant.identiteEmetteur;
        assert.notEqual(identiteFrance.id, IDENTITE_AVANT_ID, 'ligne française nouvelle depuis FE-2a-2');
        assert.deepEqual([identiteFrance.pays, identiteFrance.codePays, identiteFrance.empreinte], ['France', 'FR', empreinteCopie(copieFe2a2('France', 'FR'))], 'identité figée française de FE-2a-2');
        const ligneAvantLot = await prisma.identiteEmetteur.findUniqueOrThrow({ where: { id: IDENTITE_AVANT_ID } });
        await ok(modifierSite(client.id, site.id, { codePays: 'BE' }));
        await ok(ecrireSociete({ codePays: 'BE' }));
        assert.deepEqual(await pieceEnBase(emise.id), pieceAvant, 'pièce émise inchangée');
        assert.deepEqual(await prisma.devisSignature.findUniqueOrThrow({ where: { devisId: signature.devisId } }), signature, 'devis signé inchangé');
        assert.deepEqual(await lignesPdf(`/api/factures/${emise.id}/document.pdf`), documentAvant, 'document de la pièce émise inchangé');
        const suivante = await emettre(client.id);
        assert.equal(suivante.clientAdresse, `${ADRESSE_FR}\nBelgique`, 'pièce suivante : adresse du site devenu belge');
        const identiteBelge = await prisma.identiteEmetteur.findUniqueOrThrow({ where: { id: suivante.identiteEmetteurId } });
        assert.notEqual(identiteBelge.id, IDENTITE_AVANT_ID, 'identité figée nouvelle');
        assert.equal(identiteBelge.pays, 'Belgique');
        assert.equal(identiteBelge.codePays, 'BE', 'code pays de la société belge copié (FE-2a-2)');
        assert.equal(identiteBelge.empreinte, empreinteCopie(copieFe2a2('Belgique', 'BE')), 'empreinte de la société belge');
        await ok(ecrireSociete({ codePays: 'FR' }));
        assert.equal((await emettre(client.id)).identiteEmetteurId, identiteFrance.id, 'société revenue en France : ligne française reprise');
        assert.deepEqual(await prisma.identiteEmetteur.findUniqueOrThrow({ where: { id: IDENTITE_AVANT_ID } }), ligneAvantLot, 'ligne d’avant le lot inchangée');
        assert.equal(ligneAvantLot.empreinte, EMPREINTE_AVANT, 'ligne d’avant le lot : empreinte d’avant');
      } finally {
        await remettreSociete();
      }
    });
  });

  // ----------------------------------------------------------------------------------------------------------------------
  // Migration sur une base d'avant le lot (critère 1 ; contrat, « Modèle de données »)
  // ----------------------------------------------------------------------------------------------------------------------
  describe(TITRE_MIGRATION, () => {
    // Contrat : « Aucune reprise de données : la ligne existante prend FR par le défaut (règle 4 : aucune donnée réelle ; le pays
    // en texte libre de la société n'est pas repris) » ; « IdentiteEmetteur.pays reste (copie figée) » ; « Les entrées déjà écrites
    // au journal d'administration restent telles quelles ». Base migrée jusqu'à la migration précédente, garnie comme avant le lot
    // (société au pays « Belgique » en texte, sites au libellé dérivé de leur code, identité figée, entrées des deux journaux), puis
    // la migration du lot. Écarte : un code déduit du pays en texte (BE) ; une ligne réécrite hors des colonnes du lot ; une copie
    // figée ou une entrée de journal modifiée ; une entrée écrite par la migration ; une contrainte non validée sur l'existant.
    test('la migration donne FR à la société quel que soit son pays en texte, retire les deux colonnes pays sans rien réécrire d’autre, garde les copies figées et les journaux', async () => {
      const url = new URL(TEST_DATABASE_URL);
      assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname), 'seul PostgreSQL local est autorisé');
      const base = `iris_test_fe2a1_migration_${randomBytes(6).toString('hex')}`;
      assert.notEqual(url.pathname.slice(1), base);
      const maintenance = new URL(url);
      maintenance.pathname = '/postgres';
      url.pathname = `/${base}`;
      const admin = new pg.Client({ connectionString: maintenance.toString() });
      const { dossier, schema, migrations } = migrationsJusqua(MIGRATION);
      let creee = false;
      let db;
      try {
        await admin.connect();
        await admin.query(`CREATE DATABASE "${base}"`);
        creee = true;
        deployer(schema, url.toString());
        db = new pg.Client({ connectionString: url.toString() });
        await db.connect();
        // 1. Base de la veille.
        const instant = new Date('2026-12-01T10:00:00.000Z');
        await db.query(`INSERT INTO "CompanySettings" ("id", "raisonSociale", "siret", "adresse", "codePostal", "ville", "pays", "updatedAt") VALUES ('singleton', 'TEST Société belge en texte', '73282932000074', '1 rue de la Migration', '1000', 'Bruxelles', 'Belgique', $1)`, [instant]);
        const client = randomUUID();
        await db.query('INSERT INTO "Client" ("id", "raisonSociale", "updatedAt") VALUES ($1, $2, $3)', [client, 'TEST Client migration FE-2a-1', instant]);
        const sites = [];
        for (const [i, [codePays, pays]] of [['FR', 'France'], ['BE', 'Belgique'], ['CI', 'Côte d’Ivoire']].entries()) {
          const id = randomUUID();
          await db.query('INSERT INTO "ClientSite" ("id", "clientId", "nom", "adresse", "codePostal", "ville", "codePays", "pays", "estSiteFacturation", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)',
            [id, client, `TEST Site ${i}`, `${i} rue de la Migration`, '1000', 'Ville', codePays, pays, i === 1, instant]);
          sites.push(id);
        }
        await db.query(`INSERT INTO "IdentiteEmetteur" ("id", "empreinte", "raisonSociale", "siret", "adresse", "codePostal", "ville", "pays", "couleurPrimaire") VALUES ($1, 'TEST-EMPREINTE-FE2A1', 'TEST Société belge en texte', '73282932000074', '1 rue de la Migration', '1000', 'Bruxelles', 'Belgique', '#1e3a8a')`, [randomUUID()]);
        const auteur = randomUUID();
        await db.query(`INSERT INTO "User" ("id", "email", "name", "role", "updatedAt") VALUES ($1, $2, 'TEST Auteur migration', 'ADMIN', $3)`, [auteur, `fe2a1.migration.${randomBytes(4).toString('hex')}@iris.test`, instant]);
        await db.query(`INSERT INTO "JournalAdministration" ("id", "domaine", "type", "action", "avant", "apres", "auteurId", "auteurNom") VALUES ($1, 'REGLAGES', 'SOCIETE', 'MODIFICATION', '{"pays":"France"}'::jsonb, '{"pays":"Belgique"}'::jsonb, $2, 'TEST Auteur migration')`, [randomUUID(), auteur]);
        await db.query(`INSERT INTO "JournalSaisieChantier" ("id", "clientId", "cible", "cibleId", "action", "auteurId", "auteurNom", "avant", "apres") VALUES ($1, $2, 'CLIENT', $2, 'MODIFICATION_IDENTITE_FISCALE', $3, 'TEST Auteur migration', $4::jsonb, $5::jsonb)`,
          [randomUUID(), client, auteur, JSON.stringify({ siteId: sites[1], codePays: 'FR' }), JSON.stringify({ siteId: sites[1], codePays: 'BE' })]);
        const tables = (await db.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`)).rows.map((r) => r.tablename);
        const empreinteBase = async (sansParTable) => {
          const r = {};
          for (const t of tables) r[t] = (await db.query(sqlEmpreinte(t, sansParTable[t] ?? []))).rows[0];
          return r;
        };
        const avant = await empreinteBase({ CompanySettings: ['pays'], ClientSite: ['pays'] });
        const migrationsAvant = (await db.query('SELECT "migration_name" FROM "_prisma_migrations" ORDER BY 1')).rows.map((r) => r.migration_name);
        const journalAvant = (await db.query('SELECT count(*)::int AS n FROM "JournalSaisieChantier"')).rows[0].n;

        // 2. La migration du lot.
        cpSync(join(dossierPrisma, 'migrations', MIGRATION), join(migrations, MIGRATION), { recursive: true });
        deployer(schema, url.toString());
        assert.equal((await db.query(`SELECT "codePays" FROM "CompanySettings" WHERE "id" = 'singleton'`)).rows[0].codePays, 'FR', 'pays en texte non repris : FR par le défaut');
        const colonnes = async (table) => (await db.query('SELECT column_name FROM information_schema.columns WHERE table_schema = \'public\' AND table_name = $1', [table])).rows.map((r) => r.column_name);
        assert.equal((await colonnes('CompanySettings')).includes('pays'), false, 'CompanySettings.pays retirée');
        assert.equal((await colonnes('ClientSite')).includes('pays'), false, 'ClientSite.pays retirée');
        assert.deepEqual((await db.query('SELECT "id", "codePays" FROM "ClientSite" ORDER BY "nom"')).rows.map((r) => [r.id, r.codePays]), [[sites[0], 'FR'], [sites[1], 'BE'], [sites[2], 'CI']], 'codes des sites inchangés');
        assert.equal((await db.query(`SELECT "pays" FROM "IdentiteEmetteur" WHERE "empreinte" = 'TEST-EMPREINTE-FE2A1'`)).rows[0].pays, 'Belgique', 'copie figée inchangée');
        // Rien d'autre n'a changé : chaque table, hors colonnes retirées et code pays ajouté à la société.
        assert.deepEqual(await empreinteBase({ CompanySettings: ['codePays'] }), avant, 'aucune autre donnée réécrite par la migration');
        assert.equal((await db.query('SELECT count(*)::int AS n FROM "JournalSaisieChantier"')).rows[0].n, journalAvant, 'aucune entrée de journal écrite');
        const migrationsApres = (await db.query('SELECT "migration_name" FROM "_prisma_migrations" ORDER BY 1')).rows.map((r) => r.migration_name);
        assert.deepEqual(migrationsApres, [...migrationsAvant, MIGRATION].sort(), '_prisma_migrations : la seule ligne du lot ajoutée');
        const contrainte = (await db.query(`SELECT convalidated FROM pg_constraint WHERE conname = 'CompanySettings_codePays_check'`)).rows;
        assert.deepEqual(contrainte, [{ convalidated: true }], 'contrainte posée et validée sur la ligne existante');
        const journalClients = (await db.query(`SELECT convalidated FROM pg_constraint WHERE conname = 'JournalSaisieChantier_client_check'`)).rows;
        assert.deepEqual(journalClients, [{ convalidated: true }], 'contrainte du journal des clients validée sur les entrées existantes');
      } finally {
        await db?.end().catch(() => {});
        if (creee) await admin.query(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`);
        await admin.end().catch(() => {});
        rmSync(dossier, { recursive: true, force: true });
      }
    });
  });
}
