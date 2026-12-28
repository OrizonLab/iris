// Lot « périmètre des devis d'un commercial » (lot (i), avant l'arrêté des commissions I-2b ; issue #1080, cadrage :
// commentaires 8136310110, version 1, et 8136515198, version 2 après le contrôle de cohérence ; consigne de Claude Code du
// 28-12-2026 au rédacteur des tests, code non commité sur la branche feat/perimetre-devis-commercial).
//
// Décision appliquée : réponse de Nelson du 28-12-2026 (00:42:10 UTC) à « Un commercial peut-il modifier ou signer le devis d'un
// collègue ? » : « Non, ses devis et ceux sans commercial » (commentaire 8135156750 de #1080, avec la lecture retenue) ; N6 de
// #1088. Lecture retenue et choix par défaut, à confirmer, tels que le cadrage les écrit :
//  - seul le type de compte COMMERCIAL, en session, est limité ; un administrateur ou un super administrateur « aussi commercial »,
//    les autres porteurs de devis:write et les clés d'intégration devis:write gardent tout le périmètre (cadrage, point 1 ; M1) ;
//  - lecture inchangée : le commercial lit tous les devis (liste, PDF, journal, envois préparés) (point 2) ;
//  - écritures limitées à ses devis et à ceux sans commercial (commercialId nul), refus 403 au message du lot : modification,
//    révision, signature, envoi (choix par défaut, le plus restrictif), changement de statut (même choix), conversion (point 3) ;
//  - duplication admise : le duplicata nomme son auteur (commercialDuplicata) (point 4, M2, choix par défaut à signaler à Nelson) ;
//  - contrôle sous le verrou du devis, sur son commercial relu dans la transaction ; une fois nommé, le commercial est le seul à
//    agir (point 5) ;
//  - ordre des refus (B1 de la version 2) : après le 404, après les 400 du corps contrôlés avant le verrou et après les 403 de
//    rôle de la conversion ; avant tout refus lu sous le verrou (400 ou 409) ;
//  - envoi (B2) : contrôlé à la préparation, sur les deux canaux, avant tout courriel ;
//  - note de la version 2 : un devis dont le commercial est désactivé n'est plus modifiable par aucun commercial tant qu'il n'est
//    pas réattribué (assistantes, direction, administration).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, copiée du modèle
// migré (aides/base-modele.mjs), réglage « commercial obligatoire pour signer un devis » activé (valeur par défaut de I-1c, que
// ce fichier ne désactive que le temps de deux tests, sur sa propre base) ; chaque refus avec son statut, son message exact et
// sans aucune écriture (empreinte de toute la base : devis, lignes, journal du devis, envois, signatures, chantiers) :
//  - les six écritures d'un commercial A sur le devis du commercial B, d'un administrateur « aussi commercial » ou d'un commercial
//    désactivé ;
//  - l'ordre des refus, route par route, avec un témoin (la même requête par l'assistante commerciale rend le refus suivant) ;
//  - A agit sur ses devis et sur ceux sans commercial ; une fois nommé, B ne peut plus agir ;
//  - chaque autre compte qui écrit les devis et une clé devis:write (/api/v1) agissent sur le devis de B ;
//  - A lit et duplique le devis de B ; le duplicata le nomme commercial ;
//  - relecture sous le verrou : un commercial changé pendant que la requête attend le verrou décide de l'issue.
// Aucun montant n'est calculé par ce lot : il ne change aucun total.
// Sans TEST_DATABASE_URL, le fichier s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';
import { empreinteBase, tablesChangees, tablesDeLaBase } from './matrice-droits/outils.mjs';

const TITRE = 'Périmètre des devis d’un commercial : ses devis et ceux sans commercial (réponse de Nelson du 28-12-2026, issue #1080)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts (apostrophe typographique). Celui du lot est recopié de src/domaines/devis/commercial.ts
// (REFUS_DEVIS_D_UN_AUTRE_COMMERCIAL) ; les autres sont des refus existants, recopiés de leurs routes.
const REFUS = {
  perimetre: 'Ce devis porte un autre commercial : un commercial ne modifie, ne révise, n’envoie, ne signe, ne change le statut et ne convertit que ses devis et ceux sans commercial.',
  introuvable: 'Devis introuvable.',
  corps: 'Client, objet et au moins une ligne sont requis.',
  clientIntrouvable: 'Client introuvable.',
  devisSigne: 'Ce devis est signé : créez une nouvelle révision brouillon pour le modifier.',
  etatModification: 'Seuls les devis brouillon ou envoyés, non signés, peuvent être modifiés.',
  revisionNonSigne: 'Seul un devis signé peut ouvrir une nouvelle révision.',
  revisionDerniere: 'Seule la dernière version du dossier peut être révisée.',
  revisionConverti: 'Ce devis est déjà converti : il ne peut plus être révisé.',
  signataire: 'Le signataire et sa confirmation explicite sont obligatoires.',
  dejaSigne: 'Ce devis est déjà signé.',
  signatureEtat: 'Ce devis ne peut plus être signé dans son état actuel.',
  signatureSans: 'Choisissez le commercial du devis avant de le faire signer : la société l’exige (réglage des commissions).',
  signatureInactif: 'Le commercial de ce devis est désactivé ou n’est plus commercial : choisissez un commercial actif avant de le faire signer.',
  destinataire: 'Adresse du destinataire invalide : indiquez une seule adresse électronique, de la forme nom@domaine.fr.',
  canal: 'Canal d’envoi inconnu.',
  envoiRefuse: 'Un devis annulé ou refusé ne s’envoie pas.',
  m365NonConfigure: 'L’envoi par Microsoft 365 n’est pas configuré : préparez l’envoi par la messagerie.',
  transition: (de, vers) => `Transition ${de} → ${vers} interdite.`,
  statutChantier: 'Le chantier de ce devis est déjà ouvert : seule une annulation peut revenir dessus.',
  statutAnnule: 'Ce devis est annulé : son statut ne peut plus changer.',
  sansAcompte: 'Ce devis n’exige pas d’acompte.',
  cleStatut: 'Une clé d’intégration ne change pas le statut d’un devis : le journal des devis exige un compte auteur. Réservé aux porteurs du droit d’écrire les devis, en session.',
  cible: 'Cible de conversion non disponible.',
  ouverture: 'Seules l’administration et l’assistante technique choisissent le titulaire, le commercial, les types et la date de début à l’ouverture du chantier ; ils se modifient ensuite depuis sa fiche.',
  intervention: 'Création réservée à l’encadrement SAV.',
  contrat: 'La création d’un contrat de maintenance est réservée à l’administration et à l’assistante technique.',
  abonnement: 'La création d’un abonnement est réservée à l’administration et à l’assistante technique.',
  conversionAccepte: 'Seul un devis accepté peut être converti.',
  conversionDejaChantier: 'Ce devis a déjà été converti : chaque affaire n’ouvre qu’un seul chantier.',
  conversionAnnule: 'Ce devis est annulé : il ne peut plus ouvrir de chantier.',
  conversionDerniere: 'Seule la dernière version non annulée du dossier peut être convertie.',
  conversionAcompte: 'L’acompte exigé par ce devis n’a pas été constaté : le chantier ne peut pas être ouvert.',
  clientDesactive: (consequence) => `Le client de ce devis est désactivé : ${consequence}. Réactivez d’abord sa fiche.`,
  // Sous-lot I-1c (src/domaines/devis/commercial.ts), toujours en vigueur.
  luiMeme: 'Un commercial ne choisit que lui-même comme commercial d’un devis ; l’administration, la direction, le comptable et les assistantes choisissent tout commercial actif.',
};
// Identité de la société : la signature, le PDF et l'envoi d'un devis l'exigent (lots 6a-2, 6a-3).
const SOCIETE = {
  raisonSociale: 'TEST Société périmètre des devis', nomCommercial: '', siret: '73282932000074', tvaIntra: '',
  adresse: '1 rue du Périmètre', codePostal: '14000', ville: 'Caen', codePays: 'FR', telephone: '02 31 00 00 14',
  email: 'societe-perimetre-devis@iris.test', siteWeb: '', piedFacture: 'TEST Pied périmètre des devis', couleurPrimaire: '#0f766e', fuseauHoraire: 'Europe/Paris',
};
// Types de compte. A et B : deux comptes de type COMMERCIAL, seuls limités. Écrivent les devis sans limite (cadrage, point 1) :
// le super administrateur de secours (SA), l'administrateur (AD), l'administrateur et le super administrateur « aussi
// commercial » (AD-COM, SA-COM), le directeur (DIR), l'assistante technique (AT), le directeur commercial (DC), l'assistante
// commerciale (AC), le comptable (CPT), un conducteur et un responsable qui ont reçu devis:write à titre individuel (CT-DW,
// RESP-DW).
const TYPES = [
  ['A', 'COMMERCIAL'], ['B', 'COMMERCIAL'],
  ['AD', 'ADMIN'], ['AD-COM', 'ADMIN', { estCommercial: true }], ['SA-COM', 'SUPERADMIN', { estCommercial: true }], ['DIR', 'DIRECTEUR'],
  ['AT', 'ASSISTANTE_TECHNIQUE'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE'],
  ['CT-DW', 'CONDUCTEUR_TRAVAUX', { permissions: ['devis:write'] }], ['RESP-DW', 'RESPONSABLE', { permissions: ['devis:write'] }],
];
const NON_LIMITES = ['SA', 'AD', 'AD-COM', 'SA-COM', 'DIR', 'AT', 'DC', 'AC', 'CPT', 'CT-DW', 'RESP-DW'];

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_perimetre_devis_${randomBytes(6).toString('hex')}`;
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
    let cleEcriture = null;
    let client = null;

    const creerCompte = async (role, cle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `perimetre.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST ${cle} ${s}`, role, ...extra } });
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    const auth = (cle) => comptes[cle].auth;
    const qui = (liste) => liste.map((cle) => [cle, comptes[cle].auth, comptes[cle]]);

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
    const ligne = () => ({ designation: 'TEST Pose du périmètre des devis', nature: 'MAIN_OEUVRE', quantite: 2, prixUnitaireHt: 100, tauxTva: 20 });
    // Sans acompte exigé par défaut : la conversion en chantier n'attend alors aucun acompte.
    const corpsDevis = (extra = {}) => ({ clientId: client.id, objet: `TEST Devis périmètre ${suffixe()}`, acompteExige: false, lignes: [ligne()], ...extra });
    const creerDevis = (extra = {}, enTete = auth('AD'), porte = '/api') => ok(appeler('post', `${porte}/devis`, corpsDevis(extra), enTete), 201);
    // Les six écritures, et la duplication.
    const modifier = (id, extra = {}, enTete = auth('AD'), porte = '/api') => appeler('patch', `${porte}/devis/${id}`, corpsDevis(extra), enTete);
    const reviser = (id, enTete = auth('AD'), porte = '/api') => appeler('post', `${porte}/devis/${id}/revisions`, {}, enTete);
    const signer = (id, enTete = auth('AD'), corps = { signataire: 'TEST Signataire du périmètre', confirme: true }) => appeler('post', `/api/devis/${id}/signature`, corps, enTete);
    const envoyer = (id, enTete = auth('AD'), corps = { destinataire: 'client.perimetre@iris.test' }) => appeler('post', `/api/devis/${id}/envois`, corps, enTete);
    const statutVers = (id, statut, enTete = auth('AD'), porte = '/api') => appeler('put', `${porte}/devis/${id}/statut`, { statut }, enTete);
    const convertir = (id, enTete = auth('AD'), corps = {}, porte = '/api') => appeler('post', `${porte}/devis/${id}/convertir`, { cible: 'CHANTIER', ...corps }, enTete);
    const dupliquer = (id, enTete = auth('AD')) => appeler('post', `/api/devis/${id}/duplication`, {}, enTete);
    const annuler = (id) => ok(appeler('post', `/api/devis/${id}/annulation`, { motif: 'TEST annulation du périmètre' }, auth('AD')));
    const regler = (valeur) => ok(appeler('put', '/api/plans-commerciaux/reglages', { faitGenerateur: null, jourCoupure: null, commercialObligatoireDevis: valeur }, comptes.SA.auth));
    const binaire = (reponse, fin) => { const morceaux = []; reponse.on('data', (m) => morceaux.push(m)); reponse.on('end', () => fin(null, Buffer.concat(morceaux))); };

    // --- Devis dans un état donné, préparés par l'administrateur (AD), qui n'est pas limité ---
    // commercial : le compte nommé commercial du devis à sa création (choix de l'administration), ou null (aucun).
    const relire = (id) => prisma.devis.findUniqueOrThrow({ where: { id } });
    const nouveau = (commercial, extra = {}) => creerDevis({ ...(commercial ? { commercialId: commercial.id } : {}), ...extra });
    const envoye = async (commercial, extra) => { const d = await nouveau(commercial, extra); await ok(statutVers(d.id, 'ENVOYE')); return relire(d.id); };
    const signe = async (commercial, extra) => { const d = await nouveau(commercial, extra); await ok(signer(d.id), 201); return relire(d.id); };
    const converti = async (commercial) => { const d = await signe(commercial); await ok(convertir(d.id), 201); return relire(d.id); };
    const refuse = async (commercial) => { const d = await envoye(commercial); await ok(statutVers(d.id, 'REFUSE')); return relire(d.id); };
    const annule = async (commercial) => { const d = await nouveau(commercial); await annuler(d.id); return relire(d.id); };
    // Version 1 d'un devis signé, puis révisé : elle n'est plus la dernière version de son dossier.
    const depasse = async (commercial) => { const d = await signe(commercial); await ok(reviser(d.id), 201); return relire(d.id); };
    const creerClient = async () => {
      const fiche = await ok(appeler('post', '/api/clients', { raisonSociale: `TEST Client du périmètre des devis ${suffixe()}`, siren: String(randomInt(100_000_000, 1_000_000_000)) }, comptes.SA.auth), 201);
      await ok(appeler('post', `/api/clients/${fiche.id}/sites`, { nom: 'TEST Facturation périmètre', adresse: '4 rue du Périmètre', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }, comptes.SA.auth), 201);
      return fiche;
    };
    // Devis brouillon du commercial donné, pour un client désactivé ensuite (client propre au devis).
    const clientDesactive = async (commercial) => {
      const propre = await creerClient();
      const d = await creerDevis({ clientId: propre.id, ...(commercial ? { commercialId: commercial.id } : {}) });
      await ok(appeler('delete', `/api/clients/${propre.id}`, undefined, comptes.SA.auth));
      assert.equal((await prisma.client.findUniqueOrThrow({ where: { id: propre.id } })).actif, false, 'client désactivé');
      return relire(d.id);
    };

    // --- État de la base ---
    const empreinte = () => empreinteBase(prisma, tables, { colonnesIgnorees: { ApiAccessKey: ['dernierUsageLe'] } });
    const journal = (devisId) => prisma.journalSaisieChantier.findMany({ where: { devisId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const envois = (devisId) => prisma.envoiDocument.findMany({ where: { devisId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const conversions = (devisId) => prisma.devisConversion.findMany({ where: { devisId }, orderBy: { rang: 'asc' } });
    const versions = async (devisId) => prisma.devis.count({ where: { dossierId: (await relire(devisId)).dossierId } });
    // Ce que le cadrage nomme : le devis (ligne entière), son journal, ses envois, sa signature, ses conversions et les versions de
    // son dossier ; l'empreinte de toute la base le complète.
    const etatDuDevis = async (devisId) => ({
      devis: await relire(devisId), journal: (await journal(devisId)).map((e) => e.id), envois: (await envois(devisId)).map((e) => e.id),
      signature: (await prisma.devisSignature.findUnique({ where: { devisId } }))?.id ?? null, conversions: (await conversions(devisId)).map((c) => c.id),
      versions: await versions(devisId),
    });
    // Un refus : statut, message exact, aucune table écrite (empreinte de toute la base), et le devis visé inchangé.
    const sansEcriture = async (appel, statut, message, quoi, devisId = null) => {
      const avant = await empreinte();
      const etatAvant = devisId ? await etatDuDevis(devisId) : null;
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      if (message !== undefined) assert.equal(res.body?.error, message, `${quoi} : message exact`);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      if (devisId) assert.deepEqual(await etatDuDevis(devisId), etatAvant, `${quoi} : devis, journal, envois, signature et conversions inchangés`);
      return res;
    };
    const refuseA = (appel, quoi, devisId) => sansEcriture(appel, 403, REFUS.perimetre, quoi, devisId);
    const derniereEntree = async (devisId) => (await journal(devisId)).at(-1);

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
      // Connexion Microsoft non configurée, lue à chaque envoi (microsoftGraph.ts) : le témoin du canal Microsoft 365 rend alors
      // « non configuré » (409), après la préparation qui porte le refus du lot. Retirées après l'import, qui charge .env.
      delete process.env.AZURE_TENANT_ID;
      delete process.env.AZURE_CLIENT_ID;
      const { PrismaClient } = await import('@prisma/client');
      prisma = new PrismaClient({ datasources: { db: { url: cible.toString() } } });
      sql = new pg.Client({ connectionString: cible.toString(), application_name: 'iris-test-perimetre-devis' });
      await sql.connect();
      jwt = (await import('jsonwebtoken')).default;
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      const secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      comptes.SA = { ...secours, auth: entete(connexion.body.token) };
      for (const [cle, role, extra] of TYPES) comptes[cle] = await creerCompte(role, cle, extra);
      const cle = await ok(appeler('post', '/api/admin/api-keys', { nom: 'TEST Clé périmètre des devis', scopes: ['devis:read', 'devis:write'] }, comptes.SA.auth), 201);
      cleEcriture = entete(cle.apiKey);
      await ok(appeler('put', '/api/company', SOCIETE, comptes.SA.auth));
      client = await creerClient();
      // Première signature : la copie de l'identité de la société (IdentiteEmetteur) naît ici, hors des empreintes des tests.
      await signe(comptes.B);
      tables = await tablesDeLaBase(prisma);
      assert.ok(['Devis', 'DevisLigne', 'JournalSaisieChantier', 'EnvoiDocument', 'DevisSignature', 'DevisConversion', 'Chantier'].every((t) => tables.includes(t)), `tables relevées : ${tables.join(', ')}`);
      assert.deepEqual((await sql.query(`SELECT "commercialObligatoireDevis" AS v FROM "ParametresRemuneration" WHERE "id" = 'singleton'`)).rows, [{ v: true }], 'réglage de I-1c activé (valeur par défaut)');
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
    // Les six écritures d'un commercial A sur le devis d'un autre commercial (cadrage, point 3 ; critère observable 1).
    // ------------------------------------------------------------------------------------------------------------------

    // Point 3 : modification refusée. Écarte : un contrôle limité au changement du commercial (règle d'I-1c seule : renvoyer le
    // commercial à l'identique ou omettre la clé passait jusqu'ici) ; l'ancien message d'I-1c (REFUS_COMMERCIAL_D_UN_AUTRE) au
    // lieu de celui du lot ; un refus qui ne viserait que le type COMMERCIAL parmi les commerciaux du devis (le devis d'un
    // administrateur ou d'un super administrateur « aussi commercial » est aussi celui d'un autre commercial) ; un brouillon seul.
    test('modification (PATCH /api/devis/:id) par le commercial A du devis du commercial B, ou d’un administrateur ou d’un super administrateur « aussi commercial » : 403 au message du lot, sans écriture, que le corps omette le commercial, le renvoie à l’identique, le remplace par A ou le retire ; brouillon comme envoyé', async () => {
      for (const proprietaire of ['B', 'AD-COM', 'SA-COM']) {
        for (const [etat, preparer] of [['brouillon', nouveau], ['envoyé', envoye]]) {
          const d = await preparer(comptes[proprietaire]);
          for (const [quoi, corps] of [['sans la clé', {}], ['à l’identique', { commercialId: comptes[proprietaire].id }], ['A à sa place', { commercialId: comptes.A.id }],
            ['retiré (null)', { commercialId: null }], ['retiré (vide)', { commercialId: '' }]]) {
            await refuseA(() => modifier(d.id, corps, auth('A')), `A modifie le devis ${etat} de ${proprietaire}, commercial ${quoi}`, d.id);
          }
          assert.equal((await relire(d.id)).commercialId, comptes[proprietaire].id, `devis de ${proprietaire} : commercial inchangé`);
        }
      }
    });

    // Point 3 : révision refusée. Écarte : une révision créée (version 2) avant le refus ; un refus qui ne porterait que sur la
    // révision du devis d'un collègue non signé (le refus d'état d'avant le lot).
    test('révision (POST /api/devis/:id/revisions) par A du devis signé de B : 403 au message du lot, aucune version créée', async () => {
      const d = await signe(comptes.B);
      await refuseA(() => reviser(d.id, auth('A')), 'A révise le devis signé de B', d.id);
      assert.equal(await versions(d.id), 1, 'une seule version dans le dossier');
    });

    // Point 3 : signature refusée. Écarte : une signature enregistrée, une copie de l'identité figée ou un statut « accepté »
    // avant le refus ; un refus limité au brouillon.
    test('signature (POST /api/devis/:id/signature) par A du devis de B, brouillon ou envoyé : 403 au message du lot, ni signature, ni statut « accepté », ni entrée au journal', async () => {
      for (const [etat, preparer] of [['brouillon', nouveau], ['envoyé', envoye]]) {
        const d = await preparer(comptes.B);
        await refuseA(() => signer(d.id, auth('A')), `A fait signer le devis ${etat} de B`, d.id);
        assert.equal((await relire(d.id)).statut, etat === 'brouillon' ? 'BROUILLON' : 'ENVOYE');
      }
    });

    // Point 3 et B2 : envoi refusé à la préparation, sur les deux canaux, avant tout courriel. Écarte : un envoi noté au journal des
    // envois, ou un brouillon passé « envoyé », avant le refus ; un contrôle à la seule messagerie (Microsoft 365 rendrait alors
    // « non configuré », 409, au lieu du refus du lot) ; un contrôle limité au brouillon (le devis signé s'envoie aussi).
    test('envoi (POST /api/devis/:id/envois) par A du devis de B : 403 au message du lot, par la messagerie comme par Microsoft 365, pour un brouillon (qui resterait brouillon), un envoyé et un signé ; aucun envoi noté', async () => {
      for (const [etat, preparer] of [['brouillon', nouveau], ['envoyé', envoye], ['signé', signe]]) {
        const d = await preparer(comptes.B);
        await refuseA(() => envoyer(d.id, auth('A')), `A envoie le devis ${etat} de B par la messagerie`, d.id);
        await refuseA(() => envoyer(d.id, auth('A'), { destinataire: 'client.perimetre@iris.test', canal: 'MICROSOFT_365' }), `A envoie le devis ${etat} de B par Microsoft 365`, d.id);
        assert.deepEqual(await envois(d.id), [], `devis ${etat} : aucun envoi`);
      }
    });

    // Point 3 (même choix que l'envoi) : changement de statut refusé, pour chacune des quatre transitions de l'écran. Écarte : un
    // refus limité à « Marquer envoyé » ; une entrée CHANGEMENT_STATUT écrite avant le refus.
    test('changement de statut (PUT /api/devis/:id/statut) par A du devis de B : « Marquer envoyé », « Repasser en brouillon », « Refuser » et « Attendre l’acompte » refusés en 403 au message du lot, sans entrée au journal', async () => {
      const brouillon = await nouveau(comptes.B);
      await refuseA(() => statutVers(brouillon.id, 'ENVOYE', auth('A')), 'A marque envoyé le brouillon de B', brouillon.id);
      const envoi = await envoye(comptes.B);
      await refuseA(() => statutVers(envoi.id, 'BROUILLON', auth('A')), 'A repasse en brouillon le devis envoyé de B', envoi.id);
      await refuseA(() => statutVers(envoi.id, 'REFUSE', auth('A')), 'A refuse le devis envoyé de B', envoi.id);
      const acompte = await signe(comptes.B, { acompteExige: true, tauxAcompte: 30 });
      await refuseA(() => statutVers(acompte.id, 'EN_ATTENTE_ACOMPTE', auth('A')), 'A met en attente d’acompte le devis signé de B', acompte.id);
    });

    // Point 3 : conversion refusée ; pour un commercial, la seule cible ouverte est le chantier. Écarte : un chantier ou une
    // conversion créés avant le refus ; un refus d'état (« Seul un devis accepté… ») à la place du droit.
    test('conversion en chantier (POST /api/devis/:id/convertir) par A du devis signé de B : 403 au message du lot, ni chantier ni conversion', async () => {
      const d = await signe(comptes.B);
      const chantiers = await prisma.chantier.count();
      await refuseA(() => convertir(d.id, auth('A')), 'A ouvre le chantier du devis de B', d.id);
      assert.equal(await prisma.chantier.count(), chantiers, 'aucun chantier');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Ordre des refus (B1 de la version 2 du cadrage) : 404, puis 400 du corps et 403 de rôle avant le verrou, puis le refus du
    // lot, avant tout refus lu sous le verrou. Témoin : la même requête par l'assistante commerciale (AC), qui n'est pas limitée,
    // rend le refus suivant, ce qui prouve que l'état visé existe bien.
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : un refus du lot placé avant la lecture du corps (400 masqué), ou après les refus d'état (409 « signé », 409 « état »)
    // et le contrôle du client lu sous le verrou (400 « Client introuvable. ») ; un 403 pour un devis inexistant.
    test('ordre des refus de la modification : 404 pour un devis inexistant ; 400 du corps (objet vide) avant le refus du lot ; puis le refus du lot avant « devis signé » (409), « état » (409) et « client introuvable » (400), que l’assistante commerciale reçoit', async () => {
      await sansEcriture(() => modifier(randomUUID(), {}, auth('A')), 404, REFUS.introuvable, 'A, devis inexistant');
      const brouillon = await nouveau(comptes.B);
      await sansEcriture(() => modifier(brouillon.id, { objet: '' }, auth('A')), 400, REFUS.corps, 'A, objet vide sur le devis de B', brouillon.id);
      const taux = await sansEcriture(() => modifier(brouillon.id, { acompteExige: true, tauxAcompte: 'abc' }, auth('AC')), 400, undefined, 'AC, taux d’acompte invalide (témoin)', brouillon.id);
      await sansEcriture(() => modifier(brouillon.id, { acompteExige: true, tauxAcompte: 'abc' }, auth('A')), 400, taux.body.error, 'A, taux d’acompte invalide sur le devis de B', brouillon.id);
      const signeB = await signe(comptes.B);
      await refuseA(() => modifier(signeB.id, {}, auth('A')), 'A, devis signé de B', signeB.id);
      await sansEcriture(() => modifier(signeB.id, {}, auth('AC')), 409, REFUS.devisSigne, 'AC, devis signé de B (témoin)', signeB.id);
      const refuseB = await refuse(comptes.B);
      await refuseA(() => modifier(refuseB.id, {}, auth('A')), 'A, devis refusé de B', refuseB.id);
      await sansEcriture(() => modifier(refuseB.id, {}, auth('AC')), 409, REFUS.etatModification, 'AC, devis refusé de B (témoin)', refuseB.id);
      await refuseA(() => modifier(brouillon.id, { clientId: randomUUID() }, auth('A')), 'A, client inconnu sur le devis de B', brouillon.id);
      await sansEcriture(() => modifier(brouillon.id, { clientId: randomUUID() }, auth('AC')), 400, REFUS.clientIntrouvable, 'AC, client inconnu (témoin)', brouillon.id);
    });

    // Écarte : un refus du lot après « seul un devis signé… », « dernière version » ou « déjà converti » (409).
    test('ordre des refus de la révision : 404 ; puis le refus du lot avant « non signé », « pas la dernière version » et « déjà converti » (409), que l’assistante commerciale reçoit', async () => {
      await sansEcriture(() => reviser(randomUUID(), auth('A')), 404, REFUS.introuvable, 'A, devis inexistant');
      for (const [quoi, preparer, message] of [['brouillon', nouveau, REFUS.revisionNonSigne], ['version dépassée', depasse, REFUS.revisionDerniere], ['converti', converti, REFUS.revisionConverti]]) {
        const d = await preparer(comptes.B);
        await refuseA(() => reviser(d.id, auth('A')), `A révise le devis ${quoi} de B`, d.id);
        await sansEcriture(() => reviser(d.id, auth('AC')), 409, message, `AC révise le devis ${quoi} de B (témoin)`, d.id);
      }
    });

    // Écarte : un refus du lot avant le contrôle du signataire (400 masqué) ou après « déjà signé », « état » et « client
    // désactivé » (409).
    test('ordre des refus de la signature : 400 du signataire (sans confirmation) avant le refus du lot ; 404 ; puis le refus du lot avant « déjà signé », « état actuel » et « client désactivé » (409), que l’assistante commerciale reçoit', async () => {
      const brouillon = await nouveau(comptes.B);
      for (const corps of [{ signataire: 'TEST Signataire', confirme: false }, { signataire: 'X', confirme: true }, {}]) {
        await sansEcriture(() => signer(brouillon.id, auth('A'), corps), 400, REFUS.signataire, `A, signataire ${JSON.stringify(corps)} sur le devis de B`, brouillon.id);
      }
      await sansEcriture(() => signer(randomUUID(), auth('A')), 404, REFUS.introuvable, 'A, devis inexistant');
      for (const [quoi, preparer, message] of [['signé', signe, REFUS.dejaSigne], ['refusé', refuse, REFUS.signatureEtat],
        ['au client désactivé', clientDesactive, REFUS.clientDesactive('il ne peut pas être signé')]]) {
        const d = await preparer(comptes.B);
        await refuseA(() => signer(d.id, auth('A')), `A fait signer le devis ${quoi} de B`, d.id);
        await sansEcriture(() => signer(d.id, auth('AC')), 409, message, `AC fait signer le devis ${quoi} de B (témoin)`, d.id);
      }
    });

    // Écarte : un refus du lot avant la lecture du destinataire et du canal (400 masqué) ; après « annulé ou refusé », « client
    // désactivé » (409) ou le contrôle de la configuration de Microsoft 365 (409), qui suit la préparation.
    test('ordre des refus de l’envoi : 400 du destinataire et du canal avant le refus du lot ; 404 ; puis le refus du lot avant « annulé ou refusé », « client désactivé » et « Microsoft 365 non configuré » (409), que l’assistante commerciale reçoit', async () => {
      const brouillon = await nouveau(comptes.B);
      await sansEcriture(() => envoyer(brouillon.id, auth('A'), { destinataire: 'pas-une-adresse' }), 400, REFUS.destinataire, 'A, destinataire invalide sur le devis de B', brouillon.id);
      await sansEcriture(() => envoyer(brouillon.id, auth('A'), { destinataire: 'client.perimetre@iris.test', canal: 'PIGEON' }), 400, REFUS.canal, 'A, canal inconnu sur le devis de B', brouillon.id);
      await sansEcriture(() => envoyer(randomUUID(), auth('A')), 404, REFUS.introuvable, 'A, devis inexistant');
      for (const [quoi, preparer, message] of [['refusé', refuse, REFUS.envoiRefuse], ['annulé', annule, REFUS.envoiRefuse],
        ['au client désactivé', clientDesactive, REFUS.clientDesactive('il ne peut pas être envoyé')]]) {
        const d = await preparer(comptes.B);
        await refuseA(() => envoyer(d.id, auth('A')), `A envoie le devis ${quoi} de B`, d.id);
        await sansEcriture(() => envoyer(d.id, auth('AC')), 409, message, `AC envoie le devis ${quoi} de B (témoin)`, d.id);
      }
      const microsoft = { destinataire: 'client.perimetre@iris.test', canal: 'MICROSOFT_365' };
      await refuseA(() => envoyer(brouillon.id, auth('A'), microsoft), 'A envoie le devis de B par Microsoft 365', brouillon.id);
      await sansEcriture(() => envoyer(brouillon.id, auth('AC'), microsoft), 409, REFUS.m365NonConfigure, 'AC envoie le devis de B par Microsoft 365 (témoin)', brouillon.id);
    });

    // Écarte : un refus du lot après les refus d'état lus sous le verrou (400 « transition interdite », « chantier ouvert »,
    // « annulé », « n'exige pas d'acompte » ; 409 « client désactivé »). La route de statut ne lit pas le corps avant le verrou :
    // un statut inconnu y est un refus de transition, lu sous le verrou.
    test('ordre des refus du changement de statut : 404 ; puis le refus du lot avant « transition interdite », « chantier ouvert », « annulé », « n’exige pas d’acompte » (400) et « client désactivé » (409), que l’assistante commerciale reçoit', async () => {
      await sansEcriture(() => statutVers(randomUUID(), 'ENVOYE', auth('A')), 404, REFUS.introuvable, 'A, devis inexistant');
      for (const [quoi, preparer, statut, attendu] of [
        ['brouillon refusé directement', nouveau, 'REFUSE', [400, REFUS.transition('BROUILLON', 'REFUSE')]],
        ['brouillon vers un statut inconnu', nouveau, 'XYZ', [400, REFUS.transition('BROUILLON', 'XYZ')]],
        ['converti en chantier', converti, 'EN_ATTENTE_ACOMPTE', [400, REFUS.statutChantier]],
        ['annulé', annule, 'ENVOYE', [400, REFUS.statutAnnule]],
        ['signé sans acompte exigé', signe, 'EN_ATTENTE_ACOMPTE', [400, REFUS.sansAcompte]],
        ['au client désactivé', clientDesactive, 'ENVOYE', [409, REFUS.clientDesactive('son statut ne peut pas changer')]],
      ]) {
        const d = await preparer(comptes.B);
        await refuseA(() => statutVers(d.id, statut, auth('A')), `A, devis ${quoi} de B`, d.id);
        await sansEcriture(() => statutVers(d.id, statut, auth('AC')), attendu[0], attendu[1], `AC, devis ${quoi} de B (témoin)`, d.id);
      }
    });

    // Écarte : un refus du lot avant la lecture de la cible (400 masqué) ou avant les 403 de rôle (un commercial ne choisit pas à
    // l'ouverture et ne crée ni intervention, ni contrat, ni abonnement) ; un refus du lot après les refus d'état lus sous le verrou.
    test('ordre des refus de la conversion : 400 de la cible et 403 de rôle (choix à l’ouverture, intervention, contrat, abonnement) avant le refus du lot ; 404 ; puis le refus du lot avant « non accepté », « annulé », « acompte non constaté » (400), « déjà converti » et « dernière version » (409), que l’assistante commerciale reçoit', async () => {
      const signeB = await signe(comptes.B);
      await sansEcriture(() => convertir(signeB.id, auth('A'), { cible: 'PIGEON' }), 400, REFUS.cible, 'A, cible inconnue sur le devis de B', signeB.id);
      for (const [champ, valeur] of [['commercialId', comptes.A.id], ['responsableId', comptes['CT-DW'].id], ['types', ['ALARME']], ['dateDebut', '28-12-2026']]) {
        await sansEcriture(() => convertir(signeB.id, auth('A'), { [champ]: valeur }), 403, REFUS.ouverture, `A choisit ${champ} à l’ouverture du chantier de B`, signeB.id);
      }
      for (const [cibleConversion, message] of [['INTERVENTION', REFUS.intervention], ['CONTRAT', REFUS.contrat], ['ABONNEMENT', REFUS.abonnement]]) {
        await sansEcriture(() => convertir(signeB.id, auth('A'), { cible: cibleConversion }), 403, message, `A convertit le devis de B en ${cibleConversion}`, signeB.id);
      }
      await sansEcriture(() => convertir(randomUUID(), auth('A')), 404, REFUS.introuvable, 'A, devis inexistant');
      for (const [quoi, preparer, attendu] of [
        ['brouillon', nouveau, [400, REFUS.conversionAccepte]],
        ['annulé', annule, [400, REFUS.conversionAnnule]],
        ['signé, acompte exigé non constaté', (c) => signe(c, { acompteExige: true, tauxAcompte: 30 }), [400, REFUS.conversionAcompte]],
        ['déjà converti', converti, [409, REFUS.conversionDejaChantier]],
        ['en version dépassée', depasse, [409, REFUS.conversionDerniere]],
      ]) {
        const d = await preparer(comptes.B);
        await refuseA(() => convertir(d.id, auth('A')), `A ouvre le chantier du devis ${quoi} de B`, d.id);
        await sansEcriture(() => convertir(d.id, auth('AC')), attendu[0], attendu[1], `AC ouvre le chantier du devis ${quoi} de B (témoin)`, d.id);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // A agit sur ses devis et sur ceux sans commercial (critère observable 2).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : un refus étendu à ses propres devis (contrôle inversé, ou comparaison au créateur plutôt qu'au commercial : ici le
    // devis est créé par l'administrateur, qui nomme A) ; une écriture admise sans son effet (statut, journal, envoi, signature,
    // révision, chantier) ; le canal Microsoft 365 refusé par le lot pour son propre devis (le témoin y rend « non configuré »).
    test('A sur son devis (nommé par l’administration) : modification, « Marquer envoyé », « Repasser en brouillon », envoi, signature, révision, « Refuser », « Attendre l’acompte » et ouverture du chantier admis, avec leurs effets en base et au journal, à son nom', async () => {
      const A = comptes.A;
      const d = await nouveau(A);
      const objet = `TEST Objet modifié par A ${suffixe()}`;
      const modifie = await ok(modifier(d.id, { objet }, A.auth));
      assert.deepEqual([modifie.objet, modifie.commercialId], [objet, A.id], 'modification : réponse');
      assert.equal((await relire(d.id)).objet, objet, 'modification : en base');
      await ok(statutVers(d.id, 'ENVOYE', A.auth));
      assert.deepEqual([(await derniereEntree(d.id))?.action, (await derniereEntree(d.id))?.apres, (await derniereEntree(d.id))?.auteurId], ['CHANGEMENT_STATUT', { statut: 'ENVOYE' }, A.id], 'marqué envoyé, à son nom');
      await ok(statutVers(d.id, 'BROUILLON', A.auth));
      assert.equal((await relire(d.id)).statut, 'BROUILLON', 'repassé en brouillon');
      const envoi = await ok(envoyer(d.id, A.auth), 201);
      assert.equal(envoi.statutDevis, 'ENVOYE', 'l’envoi fait passer le brouillon « envoyé »');
      assert.deepEqual((await envois(d.id)).map((e) => [e.auteurId, e.canal, e.destinataire]), [[A.id, 'MESSAGERIE', 'client.perimetre@iris.test']], 'envoi noté à son nom');
      await sansEcriture(() => envoyer(d.id, A.auth, { destinataire: 'client.perimetre@iris.test', canal: 'MICROSOFT_365' }), 409, REFUS.m365NonConfigure, 'A par Microsoft 365 : le refus suivant (non configuré), et non celui du lot', d.id);
      const signature = await ok(signer(d.id, A.auth), 201);
      assert.equal(signature.enregistreParId, A.id, 'signature enregistrée par A');
      assert.equal((await relire(d.id)).statut, 'ACCEPTE');
      const revision = await ok(reviser(d.id, A.auth), 201);
      assert.deepEqual([revision.version, revision.commercialId], [2, A.id], 'révision : version 2, commercial A');

      const aConvertir = await signe(A);
      await ok(convertir(aConvertir.id, A.auth), 201);
      const [conversion] = await conversions(aConvertir.id);
      assert.equal((await prisma.chantier.findUniqueOrThrow({ where: { id: conversion.cibleId } })).commercialId, A.id, 'chantier ouvert, commercial A');
      const aRefuser = await envoye(A);
      await ok(statutVers(aRefuser.id, 'REFUSE', A.auth));
      assert.equal((await relire(aRefuser.id)).statut, 'REFUSE');
      const acompte = await signe(A, { acompteExige: true, tauxAcompte: 30 });
      await ok(statutVers(acompte.id, 'EN_ATTENTE_ACOMPTE', A.auth));
      assert.equal((await relire(acompte.id)).statut, 'EN_ATTENTE_ACOMPTE');
    });

    // Point 3 : « et ceux sans commercial (commercialId nul) ». Écarte : un contrôle qui refuserait un devis sans commercial
    // (commercialId nul comparé à A) ; un refus du lot qui masquerait la règle de signature d'I-1c (409 « choisissez le
    // commercial ») sur un devis sans commercial ; une modification qui nommerait A d'office (le devis garde « aucun »).
    test('A sur un devis sans commercial : modification (le devis reste sans commercial), statut, envoi et refus admis ; la signature rend le refus d’I-1c (409, choisissez le commercial), et non celui du lot ; réglage d’I-1c désactivé le temps du test, signature, révision, ouverture du chantier et attente d’acompte admises', async () => {
      const A = comptes.A;
      const d = await nouveau(null);
      await ok(modifier(d.id, { objet: `TEST Sans commercial modifié ${suffixe()}` }, A.auth));
      assert.equal((await relire(d.id)).commercialId, null, 'toujours sans commercial');
      await ok(statutVers(d.id, 'ENVOYE', A.auth));
      await ok(statutVers(d.id, 'BROUILLON', A.auth));
      assert.equal((await ok(envoyer(d.id, A.auth), 201)).statutDevis, 'ENVOYE');
      await sansEcriture(() => signer(d.id, A.auth), 409, REFUS.signatureSans, 'A fait signer un devis sans commercial, réglage activé', d.id);
      await ok(statutVers(d.id, 'REFUSE', A.auth));

      await regler(false);
      try {
        const aSigner = await nouveau(null);
        await ok(signer(aSigner.id, A.auth), 201);
        assert.deepEqual([(await relire(aSigner.id)).statut, (await relire(aSigner.id)).commercialId], ['ACCEPTE', null], 'signé sans commercial');
        const revision = await ok(reviser(aSigner.id, A.auth), 201);
        assert.deepEqual([revision.version, revision.commercialId], [2, null], 'révision : copie « aucun », et non A');
        const aConvertir = await signe(null);
        await ok(convertir(aConvertir.id, A.auth), 201);
        assert.equal((await conversions(aConvertir.id)).length, 1, 'chantier ouvert');
        const acompte = await signe(null, { acompteExige: true, tauxAcompte: 30 });
        await ok(statutVers(acompte.id, 'EN_ATTENTE_ACOMPTE', A.auth));
      } finally {
        await regler(true);
      }
    });

    // Point 5 : « Un devis sans commercial reste ouvert à tout commercial, qui peut s'y nommer ; une fois nommé, il est le seul
    // commercial à agir dessus. » Écarte : un devis qui resterait ouvert aux autres commerciaux après qu'A s'y est nommé ; un
    // contrôle sur le commercial lu avant la modification qui le nomme (ici, deux requêtes successives).
    test('une fois nommé : A se nomme sur un devis sans commercial (entrée CHANGEMENT_COMMERCIAL) ; B ne le modifie, ne l’envoie, ne le marque envoyé ni ne le fait signer plus (403, sans écriture) ; A, oui', async () => {
      const d = await nouveau(null);
      await ok(modifier(d.id, { commercialId: comptes.A.id }, auth('A')));
      assert.equal((await relire(d.id)).commercialId, comptes.A.id);
      assert.deepEqual([(await derniereEntree(d.id))?.action, (await derniereEntree(d.id))?.auteurId], ['CHANGEMENT_COMMERCIAL', comptes.A.id]);
      await refuseA(() => modifier(d.id, {}, auth('B')), 'B modifie le devis où A s’est nommé', d.id);
      await refuseA(() => envoyer(d.id, auth('B')), 'B envoie le devis où A s’est nommé', d.id);
      await refuseA(() => statutVers(d.id, 'ENVOYE', auth('B')), 'B marque envoyé le devis où A s’est nommé', d.id);
      await refuseA(() => signer(d.id, auth('B')), 'B fait signer le devis où A s’est nommé', d.id);
      await ok(signer(d.id, auth('A')), 201);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Comptes non limités (critère observable 3 ; cadrage, point 1, et M1).
    // ------------------------------------------------------------------------------------------------------------------

    // Point 1 : « un administrateur ou un super administrateur « aussi commercial » garde tout le périmètre ; les autres porteurs
    // de devis:write […] gardent tout le périmètre ». Écarte : une limite étendue aux « aussi commercial » (COMMERCIAL_OR_FILTER au
    // lieu du seul type COMMERCIAL), au directeur commercial, à l'assistante commerciale ou à un porteur individuel de devis:write.
    test('chaque autre compte qui écrit les devis (SA, AD, AD-COM, SA-COM, DIR, AT, DC, AC, CPT, CT et RESP avec devis:write) agit sur le devis de B : modification (commercial B gardé), statuts, envoi, signature, révision (B copié), ouverture du chantier (B repris) et attente d’acompte', async () => {
      for (const [quoi, enTete, auteur] of qui(NON_LIMITES)) {
        const d = await nouveau(comptes.B);
        const modifie = await ok(modifier(d.id, { objet: `TEST Modifié par ${quoi} ${suffixe()}` }, enTete));
        assert.equal(modifie.commercialId, comptes.B.id, `${quoi} : commercial B gardé`);
        await ok(statutVers(d.id, 'ENVOYE', enTete));
        await ok(statutVers(d.id, 'BROUILLON', enTete));
        assert.equal((await ok(envoyer(d.id, enTete), 201)).statutDevis, 'ENVOYE', `${quoi} : envoi`);
        assert.equal((await envois(d.id)).at(-1)?.auteurId, auteur.id, `${quoi} : envoi à son nom`);
        await ok(statutVers(d.id, 'REFUSE', enTete));
        const aSigner = await nouveau(comptes.B);
        assert.equal((await ok(signer(aSigner.id, enTete), 201)).enregistreParId, auteur.id, `${quoi} : signature`);
        const revision = await ok(reviser(aSigner.id, enTete), 201);
        assert.deepEqual([revision.version, revision.commercialId], [2, comptes.B.id], `${quoi} : révision`);
        const aConvertir = await signe(comptes.B);
        await ok(convertir(aConvertir.id, enTete), 201);
        const [conversion] = await conversions(aConvertir.id);
        assert.equal((await prisma.chantier.findUniqueOrThrow({ where: { id: conversion.cibleId } })).commercialId, comptes.B.id, `${quoi} : chantier de B`);
        const acompte = await signe(comptes.B, { acompteExige: true, tauxAcompte: 30 });
        await ok(statutVers(acompte.id, 'EN_ATTENTE_ACOMPTE', enTete));
      }
    });

    // Point 3 (« sans effet pour une clé ») et M1 : une clé devis:write garde son périmètre sur les routes mixtes. Écarte : un
    // contrôle qui lirait une clé comme un commercial (req.user absent) ; une révision ou un chantier qui perdrait B. La route de
    // statut garde son refus propre aux clés (journal du devis), inchangé par le lot ; signature et envoi n'ont pas de route
    // /api/v1.
    test('clé d’intégration devis:write (/api/v1) sur le devis de B : modification (commercial B gardé), révision (B copié) et ouverture du chantier (B repris) admises ; le changement de statut garde son refus propre aux clés (403)', async () => {
      const d = await nouveau(comptes.B);
      assert.equal((await ok(modifier(d.id, { objet: `TEST Modifié par clé ${suffixe()}` }, cleEcriture, '/api/v1'))).commercialId, comptes.B.id);
      await sansEcriture(() => statutVers(d.id, 'ENVOYE', cleEcriture, '/api/v1'), 403, REFUS.cleStatut, 'clé : changement de statut', d.id);
      const aReviser = await signe(comptes.B);
      const revision = await ok(reviser(aReviser.id, cleEcriture, '/api/v1'), 201);
      assert.deepEqual([revision.version, revision.commercialId], [2, comptes.B.id]);
      const aConvertir = await signe(comptes.B);
      await ok(convertir(aConvertir.id, cleEcriture, {}, '/api/v1'), 201);
      const [conversion] = await conversions(aConvertir.id);
      assert.equal((await prisma.chantier.findUniqueOrThrow({ where: { id: conversion.cibleId } })).commercialId, comptes.B.id);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Lecture et duplication (point 2, point 4 ; critère observable 4).
    // ------------------------------------------------------------------------------------------------------------------

    // Point 2 : « Lecture : inchangée. » Écarte : un devis de B masqué à A dans la liste, ou ses commercial, PDF, journal et envois
    // refusés ; une lecture qui écrirait.
    test('A lit le devis de B : liste (avec le commercial B), PDF, journal du devis et envois préparés, sans rien écrire', async () => {
      const d = await nouveau(comptes.B);
      await ok(statutVers(d.id, 'ENVOYE', auth('AC')));
      await ok(envoyer(d.id, auth('AC')), 201);
      const avant = await empreinte();
      const liste = await ok(appeler('get', '/api/devis', undefined, auth('A')));
      const lu = liste.find((x) => x.id === d.id);
      assert.ok(lu, 'devis de B dans la liste de A');
      assert.deepEqual([lu.commercialId, lu.commercial, lu.statut], [comptes.B.id, { id: comptes.B.id, name: comptes.B.name }, 'ENVOYE']);
      const pdf = await request(app).get(`/api/devis/${d.id}/document.pdf`).set(auth('A')).buffer(true).parse(binaire);
      assert.equal(pdf.status, 200, `PDF : ${pdf.status}`);
      assert.match(pdf.headers['content-type'], /^application\/pdf/);
      assert.equal(pdf.body.subarray(0, 5).toString('latin1'), '%PDF-');
      const entrees = await ok(appeler('get', `/api/devis/${d.id}/journal-saisies`, undefined, auth('A')));
      assert.deepEqual(entrees.map((e) => [e.action, e.apres]), [['CHANGEMENT_STATUT', { statut: 'ENVOYE' }]], 'journal du devis lu');
      const lus = await ok(appeler('get', `/api/devis/${d.id}/envois`, undefined, auth('A')));
      assert.deepEqual(lus.envois.map((e) => e.destinataire), ['client.perimetre@iris.test'], 'envois préparés lus');
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], 'aucune écriture');
    });

    // Point 4 et M2 (choix par défaut, à confirmer) : duplication admise, le duplicata nomme son auteur (commercialDuplicata). Écarte :
    // une duplication refusée par le lot ; un duplicata qui garderait B (A ne pourrait plus agir dessus) ; une duplication qui
    // toucherait le devis copié ; une entrée au journal du devis copié.
    test('A duplique le devis de B, brouillon ou signé : 201, le duplicata (brouillon, nouvelle affaire) le nomme commercial et lui reste ouvert ; le devis de B est inchangé', async () => {
      for (const [etat, preparer] of [['brouillon', nouveau], ['signé', signe]]) {
        const d = await preparer(comptes.B);
        const etatAvant = await etatDuDevis(d.id);
        const avant = await empreinte();
        const duplicata = await ok(dupliquer(d.id, auth('A')), 201);
        assert.deepEqual(tablesChangees(avant, await empreinte()), ['Devis', 'DevisLigne', 'SequenceAffaire'], `${etat} : tables écrites`);
        assert.deepEqual([duplicata.commercialId, duplicata.commercial, duplicata.statut, duplicata.version, duplicata.origineDevisId],
          [comptes.A.id, { id: comptes.A.id, name: comptes.A.name }, 'BROUILLON', 1, d.id], `${etat} : duplicata de A`);
        assert.notEqual(duplicata.numero, d.numero, `${etat} : nouvelle affaire`);
        assert.deepEqual(await etatDuDevis(d.id), etatAvant, `${etat} : devis de B inchangé`);
        assert.deepEqual(await journal(duplicata.id), [], `${etat} : aucune entrée au journal du duplicata`);
        await ok(modifier(duplicata.id, { objet: `TEST Duplicata modifié par A ${suffixe()}` }, auth('A')));
        await refuseA(() => modifier(duplicata.id, {}, auth('B')), `${etat} : B ne modifie pas le duplicata de A`, duplicata.id);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Commercial désactivé (note de la version 2 du cadrage).
    // ------------------------------------------------------------------------------------------------------------------

    // Note de la version 2 : « un devis dont le commercial est désactivé n'est plus modifiable par aucun commercial tant qu'il n'est
    // pas réattribué (assistantes, direction, administration) ». Écarte : un commercial désactivé lu comme « aucun commercial »
    // (devis ouvert à tout commercial) ; un commercial qui se nommerait lui-même à sa place ; une assistante bloquée par le lot.
    test('devis dont le commercial est désactivé : refusé à A (403) pour les six écritures et pour se nommer à sa place ; l’assistante commerciale le modifie, le révise, ouvre son chantier, reçoit à la signature le refus d’I-1c (commercial désactivé), puis le réattribue à A, qui agit alors dessus', async () => {
      const partant = await creerCompte('COMMERCIAL', 'COM-PARTANT');
      const brouillon = await nouveau(partant);
      const aReviser = await signe(partant);
      const aConvertir = await signe(partant);
      await ok(appeler('patch', `/api/users/${partant.id}/actif`, { actif: false }, auth('AD')));
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: partant.id } })).actif, false);

      await refuseA(() => modifier(brouillon.id, {}, auth('A')), 'A modifie', brouillon.id);
      await refuseA(() => modifier(brouillon.id, { commercialId: comptes.A.id }, auth('A')), 'A se nomme à la place du commercial désactivé', brouillon.id);
      await refuseA(() => statutVers(brouillon.id, 'ENVOYE', auth('A')), 'A marque envoyé', brouillon.id);
      await refuseA(() => envoyer(brouillon.id, auth('A')), 'A envoie', brouillon.id);
      await refuseA(() => signer(brouillon.id, auth('A')), 'A fait signer', brouillon.id);
      await refuseA(() => reviser(aReviser.id, auth('A')), 'A révise', aReviser.id);
      await refuseA(() => convertir(aConvertir.id, auth('A')), 'A ouvre le chantier', aConvertir.id);

      await ok(modifier(brouillon.id, { objet: `TEST Modifié par AC ${suffixe()}` }, auth('AC')));
      assert.equal((await relire(brouillon.id)).commercialId, partant.id, 'AC : commercial désactivé gardé sans la clé');
      await sansEcriture(() => signer(brouillon.id, auth('AC')), 409, REFUS.signatureInactif, 'AC fait signer : refus d’I-1c', brouillon.id);
      assert.equal((await ok(reviser(aReviser.id, auth('AC')), 201)).commercialId, partant.id, 'AC révise : commercial désactivé copié');
      await ok(convertir(aConvertir.id, auth('AC')), 201);
      await ok(modifier(brouillon.id, { commercialId: comptes.A.id }, auth('AC')));
      assert.deepEqual([(await derniereEntree(brouillon.id))?.action, (await derniereEntree(brouillon.id))?.apres?.commercialId], ['CHANGEMENT_COMMERCIAL', comptes.A.id], 'réattribué à A, au journal');
      await ok(modifier(brouillon.id, { objet: `TEST Modifié par A après réattribution ${suffixe()}` }, auth('A')));
      await ok(signer(brouillon.id, auth('A')), 201);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Moment du contrôle : sous le verrou, sur le commercial relu dans la transaction (point 5).
    // ------------------------------------------------------------------------------------------------------------------

    // Attend que la requête de l'application soit bloquée sur un verrou de la base du fichier (pg_stat_activity, par la connexion
    // d'administration, hors de la transaction qui tient le verrou).
    const attendreVerrou = async (quoi) => {
      for (let essai = 0; essai < 200; essai += 1) {
        const { rows: [{ n }] } = await administrationPg.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'`, [nomBase]);
        if (n > 0) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.fail(`${quoi} : la requête n’attend pas le verrou du devis`);
    };
    // Tient le verrou du devis (SELECT … FOR UPDATE, comme verrouillerDevis), y change son commercial en SQL, lance l'appel, attend
    // qu'il soit bloqué, puis valide : l'appel lit alors le commercial changé.
    const sousVerrou = async (devisId, commercialId, appel, quoi) => {
      await sql.query('BEGIN');
      let enAttente = null;
      try {
        await sql.query('SELECT "id" FROM "Devis" WHERE "id" = $1 FOR UPDATE', [devisId]);
        await sql.query('UPDATE "Devis" SET "commercialId" = $1 WHERE "id" = $2', [commercialId, devisId]);
        enAttente = appel().then((r) => r);
        await attendreVerrou(quoi);
        await sql.query('COMMIT');
      } catch (erreur) {
        await sql.query('ROLLBACK').catch(() => {});
        if (enAttente) await enAttente.catch(() => {});
        throw erreur;
      }
      return enAttente;
    };

    // Point 5 : « sous le verrou du devis, sur son commercial relu dans la transaction ». Écarte : un commercial lu avant le verrou
    // (hors transaction, ou dans une lecture préalable) : A serait admis sur un devis devenu celui de B pendant son attente, ou refusé
    // sur un devis devenu le sien.
    test('relecture sous le verrou : B nommé pendant que la modification et l’envoi de A attendent le verrou d’un devis sans commercial : 403, rien écrit par A ; A nommé pendant que sa modification attend le verrou du devis de B : admise', async () => {
      const d = await nouveau(null);
      const objetInitial = d.objet;
      const res = await sousVerrou(d.id, comptes.B.id, () => modifier(d.id, { objet: `TEST Pendant le verrou ${suffixe()}` }, auth('A')), 'modification');
      assert.deepEqual([res.status, res.body?.error], [403, REFUS.perimetre], 'modification de A refusée après relecture');
      assert.deepEqual([(await relire(d.id)).objet, (await relire(d.id)).commercialId], [objetInitial, comptes.B.id], 'rien écrit par A');

      const e = await nouveau(null);
      const resEnvoi = await sousVerrou(e.id, comptes.B.id, () => envoyer(e.id, auth('A')), 'envoi');
      assert.deepEqual([resEnvoi.status, resEnvoi.body?.error], [403, REFUS.perimetre], 'envoi de A refusé après relecture');
      assert.deepEqual([await envois(e.id), (await relire(e.id)).statut], [[], 'BROUILLON'], 'aucun envoi, toujours brouillon');

      const f = await nouveau(comptes.B);
      const objet = `TEST Devenu celui de A ${suffixe()}`;
      const resAdmis = await sousVerrou(f.id, comptes.A.id, () => modifier(f.id, { objet }, auth('A')), 'modification admise');
      assert.equal(resAdmis.status, 200, JSON.stringify(resAdmis.body));
      assert.deepEqual([(await relire(f.id)).objet, (await relire(f.id)).commercialId], [objet, comptes.A.id], 'modification de A écrite');
    });

    // Point 5, pour la signature et le changement de statut (audit des droits de #1091, T1 : la relecture n'était prouvée que pour la
    // modification et l'envoi). La révision et la conversion portent sur un devis signé, dont la base fige le commercial
    // (figer_contenu_devis_signe) : il ne peut pas changer pendant leur attente. Écarte : un commercial lu avant le verrou (hors
    // transaction, ou dans une lecture préalable) pour la signature ou le changement de statut ; A serait alors admis sur un devis
    // devenu celui de B pendant son attente.
    test('relecture sous le verrou, signature et statut : B nommé pendant que la signature, puis « Marquer envoyé », de A attendent le verrou d’un devis sans commercial : 403, rien écrit par A', async () => {
      const aSigner = await nouveau(null);
      const resSignature = await sousVerrou(aSigner.id, comptes.B.id, () => signer(aSigner.id, auth('A')), 'signature');
      assert.deepEqual([resSignature.status, resSignature.body?.error], [403, REFUS.perimetre], 'signature de A refusée après relecture');
      assert.deepEqual([(await relire(aSigner.id)).statut, await prisma.devisSignature.count({ where: { devisId: aSigner.id } }), await journal(aSigner.id)], ['BROUILLON', 0, []], 'ni signature, ni statut, ni journal');

      const aMarquer = await nouveau(null);
      const resStatut = await sousVerrou(aMarquer.id, comptes.B.id, () => statutVers(aMarquer.id, 'ENVOYE', auth('A')), 'changement de statut');
      assert.deepEqual([resStatut.status, resStatut.body?.error], [403, REFUS.perimetre], 'changement de statut de A refusé après relecture');
      assert.deepEqual([(await relire(aMarquer.id)).statut, await journal(aMarquer.id)], ['BROUILLON', []], 'toujours brouillon, aucune entrée');
    });

    // I-1c, inchangé : sur son propre devis, A ne nomme toujours que lui-même (le lot ne l'ouvre pas aux autres commerciaux).
    // Écarte : un lot qui, en avançant son contrôle, aurait levé le refus d'I-1c sur ses propres devis et sur ceux sans commercial.
    test('sur son devis ou un devis sans commercial, A ne nomme toujours que lui-même : nommer B y reste refusé par la règle d’I-1c (403, son message)', async () => {
      for (const [quoi, d] of [['son devis', await nouveau(comptes.A)], ['un devis sans commercial', await nouveau(null)]]) {
        await sansEcriture(() => modifier(d.id, { commercialId: comptes.B.id }, auth('A')), 403, REFUS.luiMeme, `A nomme B sur ${quoi}`, d.id);
      }
    });
  });
}
