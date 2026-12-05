// Lot « Périmètre des curatives » (#167) : une curative sans chantier créée par un compte de la branche d'un responsable
// entre dans son périmètre SAV (cadrage du lot, sections « Périmètre », « Critères observables » et « Tests », amendé par le
// contrôle de cohérence de mode 1 du 04-12-2026 sur `25b2163` : C1 à C6, T1 et T2).
//
// Décision appliquée, mot pour mot. Question posée par Claude Code le 30-11-2026 à 10:07:58 UTC : un responsable voit-il,
// et peut-il placer au planning, une curative sans chantier créée par un conducteur de sa branche ? (A, il la voit et la
// place ; B, règle actuelle.) Réponse de Nelson du 04-12-2026 (05:33:43 UTC) : « #167 : oui ». Lecture retenue (passation,
// section 3, point 5) : option A, périmètre hiérarchique (droits, règle 2).
//
// Règle du code (getInterventionFilterForUser, branche de plus pour le RESPONSABLE) : une intervention sans chantier
// (`chantierId` nul) et hors contrat (`contratMaintenanceId` nul) dont le créateur (`createdById`) est dans sa branche
// hiérarchique (`equipeIds`, récursive, lui exclu). Choix par défaut, à confirmer (C1, option A) : le type actuel du
// créateur n'est pas relu ; une curative créée par une assistante technique ou un directeur rattachés à la branche y entre
// aussi. Lecture retenue « toutes les actions » (C2) : la curative entre dans le périmètre comme une intervention d'un
// chantier de la branche, avec les mêmes actions (liste, fiche, PDF, journal, file, placement, déplacement et suppression de
// la projection, remise « à planifier », transitions de statut dont l'annulation avec motif, compte rendu et signature,
// marque « à suivre », suite) ; restent refusés la saisie d'heures, les coûts et le matériel (403) et l'envoi sans
// `clients:read` (403). C3 (montant) : le montant HT du matériel au journal SAV devient lisible du responsable (règle D2,
// note 8 du modèle cible), taux et prix de vente horaire restant masqués. N3 : un sous-responsable ancien conducteur ne
// voit plus ses anciennes curatives, que son chef voit.
//
// Organisation des comptes (rattachements par l'API, PATCH /api/users/:id/responsable-hierarchique, session du secours) :
//   R ─┬─ SR (responsable) ─┬─ N1 (conducteur, N+1 de C, pas responsable) ─┬─ C (conducteur, créateur)
//      │                    │                                             └─ C2 (conducteur, même N+1)
//      │                    └─ DIR-B (directeur rattaché)
//      ├─ TECH (technicien, fiche reliée)
//      ├─ AT-B (assistante technique rattachée)
//      └─ CP (conducteur promu responsable en cours de fichier, N3)
//   R2 ── CV (conducteur de la branche voisine)
//   AD, AT-L (assistante non rattachée), CT-TIERS (titulaire du chantier hors branche) : hors de toute branche.
//
// Chaque refus est prouvé sans aucune écriture : empreinte de toute la base (chaque table du schéma public, contenu
// compris), relue après l'appel. Chaque action admise, par son effet relu en base.
//
// Fichier propre au lot, avec sa base jetable (N10 du contrôle : api.test.mjs est touché par une autre PR ouverte) :
// TEST_DATABASE_URL ne sert ici que de connexion administrative ; une base neuve est créée, migrée (`prisma migrate
// deploy`), servie à l'application montée en mémoire, puis supprimée. Sans TEST_DATABASE_URL, le fichier s'annonce ignoré :
// un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';

const TITRE = 'Lot « Périmètre des curatives » (#167) : la curative sans chantier créée dans la branche d’un responsable entre dans son périmètre SAV (réponse de Nelson du 04-12-2026, « #167 : oui »)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Refus existants, mot pour mot (apostrophe typographique) : le lot ne les change pas.
const REFUS = {
  intervention: 'Intervention introuvable.',
  affectation: 'Affectation introuvable.',
  compteRendu: 'Compte rendu introuvable.',
  technicienPlanning: 'Un technicien ne modifie ni le planning ni les référentiels.',
  projectionLiee: 'Suppression impossible : cette projection est liée à une intervention SAV. Modifiez ou annulez le dossier SAV.',
  heures: 'Saisie d’heures réservée au technicien affecté.',
  materiel: 'Saisie de matériel réservée à l’encadrement.',
  couts: 'Accès non autorisé.',
  clientsRead: 'Permission requise : clients:read',
  motifAnnulation: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire pour annuler l’intervention.',
};
const FUSEAU = 'Europe/Paris';
const TRACE = { ratio: 2, traits: [[[0.1, 0.6], [0.25, 0.3], [0.4, 0.7], [0.6, 0.35]]] };
// Montants du témoin C3, tous distincts et non entiers, pour qu'aucune autre lecture ne retombe sur la valeur attendue :
// matériel 87,65 € HT puis corrigé à 90,10 € HT ; taux horaire chargé 41,37 € ; prix de vente à l'heure 58,25 €.
// - 87,65 ≠ 90,10 : une correction journalisée d'après la ligne actuelle au lieu de sa copie (avant = 90,10), ou sans
//   le nouveau montant (après = 87,65), échoue ;
// - 41,37 ≠ 58,25 : un taux chargé et un prix de vente intervertis, ou le prix pris sur la fiche (41,37 deux fois),
//   échouent côté administration ; leurs chiffres, cherchés dans tout le journal lu par R, n'y sont jamais.
const MATERIEL_HT = 87.65;
const MATERIEL_CORRIGE_HT = 90.1;
const TAUX_CHARGE = 41.37;
const PRIX_VENTE_HEURE = 58.25;
const HEURES = 1.25;

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_curatives_${randomBytes(6).toString('hex')}`;
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenance.toString() });
    let baseCreee = false;

    let request; let app; let prisma; let appPrisma; let jwt; let jourCivilEntreprise;
    let session = '';
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    const admin = () => entete(session);
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}`;
    // Comptes : clé → { id, name, role, auth }.
    const c = {};
    let client = null; let fournisseur = null; let ficheTech = null; let chantierHors = null; let contrat = null;

    // --- Appels ---
    const appeler = (methode, chemin, corps, auth = admin()) => request(app)[methode](`/api${chemin}`).set(auth).send(corps ?? {});
    const ok = async (reponse, statut = 200) => {
      const res = await reponse;
      assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${JSON.stringify(res.body)}`);
      return res.body;
    };
    const creerCompte = async (cle, role, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `curatives.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST Curatives ${cle} ${s}`, role, ...extra } });
      c[cle] = { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
      return c[cle];
    };
    const rattacher = (cle, chef) => ok(appeler('patch', `/users/${c[cle].id}/responsable-hierarchique`, { responsableHierarchiqueId: c[chef].id }));
    // Jours de la société (Europe/Paris) au format JJ-MM-AAAA, à partir de son jour civil.
    const jourSociete = (decalage = 0) => {
      const [a, m, j] = jourCivilEntreprise(new Date(), FUSEAU).split('-').map(Number);
      const jour = new Date(Date.UTC(a, m - 1, j + decalage));
      const deux = (n) => String(n).padStart(2, '0');
      return `${deux(jour.getUTCDate())}-${deux(jour.getUTCMonth() + 1)}-${jour.getUTCFullYear()}`;
    };
    // Curative créée par l'API, par la session du compte donné (toujours sans contrat).
    const curative = (titre, cle, extra = {}) => ok(appeler('post', '/interventions', { clientId: client.id, titre: `TEST ${titre} ${suffixe()}`, ...extra }, c[cle].auth), 201);
    const fiche = (id, cle) => appeler('get', `/interventions/${id}`, null, c[cle].auth);
    const idsListe = async (cle) => (await ok(appeler('get', '/interventions', null, c[cle].auth))).map((i) => i.id);
    const idsFile = async (cle) => (await ok(appeler('get', '/planning/interventions-a-planifier', null, c[cle].auth))).map((i) => i.id);
    const projectionsDu = async (cle, jour) => (await ok(appeler('get', `/planning/events?start=${jour}&end=${jour}`, null, c[cle].auth)));
    const placer = (id, cle, jour = jourSociete(0)) => appeler('put', `/interventions/${id}/planning`, { dateDebut: jour, creneau: 'JOURNEE', intervenantIds: [ficheTech.id] }, c[cle].auth);
    const statut = (id, corps, cle) => appeler('patch', `/interventions/${id}/statut`, corps, c[cle].auth);
    const etat = (id) => prisma.intervention.findUniqueOrThrow({ where: { id }, select: {
      statut: true, aSuivre: true, chantierId: true, contratMaintenanceId: true, createdById: true,
      planningEvent: { select: { id: true, dateDebut: true, dateFin: true, intervenants: { select: { id: true } } } },
      affectations: { select: { intervenantId: true } },
    } });
    const journal = (interventionId) => prisma.journalSaisieChantier.findMany({ where: { interventionId }, orderBy: { createdAt: 'asc' } });

    // --- État de la base ---
    // Empreinte de toute la base : chaque table du schéma public (hors historique des migrations), nombre de lignes et
    // empreinte de leur contenu, en une seule requête (modèle : journal-annulation-chantier.test.mjs).
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(tables.includes('Intervention') && tables.includes('JournalSaisieChantier') && tables.includes('PlanningEvent') && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await prisma.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]).sort();
    // Un refus : statut et message attendus, empreinte de toute la base inchangée.
    const sansEcriture = async (appel, statutAttendu, message, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statutAttendu, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      if (message !== undefined) assert.equal(res.body.error, message, quoi);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };

    before(async () => {
      assert.ok(['127.0.0.1', 'localhost'].includes(source.hostname), 'seul un PostgreSQL local est autorisé');
      assert.notEqual(source.pathname.slice(1), nomBase);
      await administrationPg.connect();
      await administrationPg.query(`CREATE DATABASE "${nomBase}"`);
      baseCreee = true;
      const dossierServeur = resolve(dirname(fileURLToPath(import.meta.url)), '..');
      execFileSync(resolve(dossierServeur, 'node_modules/.bin/prisma'), ['migrate', 'deploy', '--schema', resolve(dossierServeur, 'prisma/schema.prisma')], {
        env: { ...process.env, DATABASE_URL: cible.toString() }, encoding: 'utf8', stdio: 'pipe', timeout: 180_000,
      });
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
      jourCivilEntreprise = serveur.jourCivilEntreprise;
      assert.equal(typeof jourCivilEntreprise, 'function', 'jourCivilEntreprise exportée par le serveur');
      const { PrismaClient } = await import('@prisma/client');
      prisma = new PrismaClient({ datasources: { db: { url: cible.toString() } } });
      jwt = (await import('jsonwebtoken')).default;
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      session = connexion.body.token;
      // Identité de la société, fuseau compris : un devis ne se signe et un compte rendu ne s'imprime qu'avec elle.
      await ok(appeler('put', '/company', { raisonSociale: 'TEST Émetteur lot #167', siret: '45245245200052', adresse: '67 rue du Périmètre', codePostal: '14000', ville: 'Caen', fuseauHoraire: FUSEAU }));

      // Comptes (en base, comme les autres fichiers à base propre), puis rattachements par l'API.
      await creerCompte('AD', 'ADMIN');
      await creerCompte('R', 'RESPONSABLE');
      await creerCompte('SR', 'RESPONSABLE');
      await creerCompte('R2', 'RESPONSABLE');
      for (const cle of ['N1', 'C', 'C2', 'CP', 'CV', 'CT-TIERS']) await creerCompte(cle, 'CONDUCTEUR_TRAVAUX');
      await creerCompte('TECH', 'TECHNICIEN');
      await creerCompte('AT-B', 'ASSISTANTE_TECHNIQUE');
      await creerCompte('AT-L', 'ASSISTANTE_TECHNIQUE');
      await creerCompte('DIR-B', 'DIRECTEUR');
      for (const [cle, chef] of [['SR', 'R'], ['N1', 'SR'], ['C', 'N1'], ['C2', 'N1'], ['DIR-B', 'SR'], ['TECH', 'R'], ['AT-B', 'R'], ['CP', 'R'], ['CV', 'R2']]) await rattacher(cle, chef);

      // Client identifié (un devis ne se signe que pour lui) et site de facturation.
      client = await ok(appeler('post', '/clients', { raisonSociale: `TEST Client périmètre des curatives ${suffixe()}`, siren: '552100554' }), 201);
      await ok(appeler('post', `/clients/${client.id}/sites`, { nom: 'TEST Facturation #167', adresse: '5 rue des Curatives', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
      fournisseur = await prisma.fournisseur.create({ data: { nom: `TEST Fournisseur #167 ${suffixe()}` } });
      // Fiche du technicien, reliée à son compte, rattachée à une main d'œuvre du catalogue : ses heures figent un taux
      // chargé et un prix de vente à l'heure non nuls (témoin C3 : un champ absent pour tous ne prouverait rien).
      ficheTech = await prisma.intervenant.create({ data: { nom: `TEST Technicien #167 ${suffixe()}`, role: 'Technicien', tauxHoraireCharge: String(TAUX_CHARGE), userId: c.TECH.id } });
      const reference = `TEST-MO-167-${suffixe()}`;
      const mainOeuvre = await ok(appeler('post', '/catalogue/prestations', {
        estMainOeuvre: true, reference, nom: `TEST Main d’œuvre ${reference}`, tauxTva: '20',
        prixVenteHt: String(PRIX_VENTE_HEURE), prixJourHorsContratHt: '300', prixHeureSousContratHt: '52', prixJourSousContratHt: '280', heuresParJour: '7',
      }), 201);
      await ok(appeler('put', `/intervenants/${ficheTech.id}/main-oeuvre`, { mainOeuvreId: mainOeuvre.id }));
      // Chantier hors de la branche de R : ouvert par la conversion d'un devis signé (seule porte d'ouverture), titulaire
      // CT-TIERS, conducteur hors de toute branche.
      const devis = await ok(appeler('post', '/devis', { clientId: client.id, objet: `TEST Affaire hors branche ${suffixe()}`, lignes: [{ designation: 'TEST Pose', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }), 201);
      await ok(appeler('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' }));
      await ok(appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST Signataire #167', confirme: true }), 201);
      chantierHors = await ok(appeler('post', `/devis/${devis.id}/convertir`, { cible: 'CHANTIER', responsableId: c['CT-TIERS'].id }), 201);
      // Contrat actif, pour la visite du témoin « contratMaintenanceId nul ».
      contrat = await ok(appeler('post', '/contrats-maintenance', { clientId: client.id, titre: `TEST Contrat #167 ${suffixe()}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2026' }), 201);
      // Les réglages (getParametres, lu par la garde du module Planning) créent leur ligne à la première lecture : lus ici,
      // avant toute empreinte d'un refus (N9 de la matrice des droits).
      await ok(appeler('get', '/planning/interventions-a-planifier', null, c.AD.auth));
    });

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
    // Faits du jeu : la table des comptes ne peut pas mentir (rattachements relus en base).
    // ------------------------------------------------------------------------------------------------------------------
    test('faits du jeu : la branche de R contient SR, N1, C, C2, DIR-B, TECH, AT-B et CP ; celle de R2, CV ; N1 est un conducteur, N+1 de C ; AD, AT-L et CT-TIERS ne sont rattachés à personne', async () => {
      const chef = async (cle) => (await prisma.user.findUniqueOrThrow({ where: { id: c[cle].id }, select: { responsableHierarchiqueId: true } })).responsableHierarchiqueId;
      for (const [cle, attendu] of [['SR', 'R'], ['N1', 'SR'], ['C', 'N1'], ['C2', 'N1'], ['DIR-B', 'SR'], ['TECH', 'R'], ['AT-B', 'R'], ['CP', 'R'], ['CV', 'R2']]) {
        assert.equal(await chef(cle), c[attendu].id, `${cle} rattaché à ${attendu}`);
      }
      for (const cle of ['R', 'R2', 'AD', 'AT-L', 'CT-TIERS']) assert.equal(await chef(cle), null, `${cle} sans responsable`);
      assert.equal(c.N1.role, 'CONDUCTEUR_TRAVAUX', 'le N+1 de C est un conducteur, pas un responsable');
      const titulaire = await prisma.chantier.findUniqueOrThrow({ where: { id: chantierHors.id }, select: { responsableId: true, annuleLe: true } });
      assert.deepEqual(titulaire, { responsableId: c['CT-TIERS'].id, annuleLe: null }, 'chantier hors branche : titulaire CT-TIERS, en cours');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère : « une curative sans chantier créée par C apparaît dans la liste des interventions de R, dans sa file « à
    // planifier » ; R2 ne la voit pas ». Hiérarchie (T2) : le chef et le sous-responsable la voient ; un responsable voisin
    // et un conducteur N+1 non responsable, non. Un conducteur C2 et un technicien : inchangés.
    // ------------------------------------------------------------------------------------------------------------------
    test('liste, fiche et file « à planifier » : la curative sans chantier de C est vue de R (chef de branche), de SR (sous-responsable), de C et de l’administration ; ni de R2 (voisin), ni de C2, ni du N+1 conducteur, ni du technicien non affecté', async () => {
      const cur = await curative('Curative du conducteur C', 'C');
      const enBase = await etat(cur.id);
      assert.deepEqual([enBase.statut, enBase.chantierId, enBase.contratMaintenanceId, enBase.createdById], ['A_PLANIFIER', null, null, c.C.id], 'curative sans chantier ni contrat, créée par C');
      // Lecture écartée : « règle actuelle » (option B), où R et SR ne la voient pas (404, absente de la liste et de la file).
      for (const cle of ['AD', 'R', 'SR', 'C']) {
        const res = await fiche(cur.id, cle);
        assert.equal(res.status, 200, `${cle} : fiche ${JSON.stringify(res.body)}`);
        assert.equal(res.body.id, cur.id);
        assert.equal((await idsListe(cle)).includes(cur.id), true, `${cle} : dans la liste`);
        assert.equal((await idsFile(cle)).includes(cur.id), true, `${cle} : dans la file à planifier`);
      }
      for (const cle of ['R2', 'C2', 'N1', 'TECH']) {
        const res = await fiche(cur.id, cle);
        assert.deepEqual([res.status, res.body.error], [404, REFUS.intervention], `${cle} : fiche`);
        assert.equal((await idsListe(cle)).includes(cur.id), false, `${cle} : hors de la liste`);
        assert.equal((await idsFile(cle)).includes(cur.id), false, `${cle} : hors de la file`);
      }
      // La règle vaut pour chaque branche : la curative de CV est vue de R2, son responsable, et non de R.
      const curVoisine = await curative('Curative du conducteur voisin CV', 'CV');
      assert.equal((await fiche(curVoisine.id, 'R2')).status, 200, 'R2 : fiche de la curative de sa branche');
      assert.equal((await idsFile('R2')).includes(curVoisine.id), true, 'R2 : dans sa file');
      assert.equal((await fiche(curVoisine.id, 'R')).status, 404, 'R : curative d’une autre branche introuvable');
      assert.equal((await idsListe('R')).includes(curVoisine.id), false, 'R : hors de sa liste');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Témoins (T2) : hors périmètre du lot, inchangés. Chacun tue un mutant de la règle (voir le rapport des mutants).
    // ------------------------------------------------------------------------------------------------------------------
    test('témoins : restent introuvables pour R l’intervention créée par C sur un chantier hors de sa branche, une visite de contrat dont C est le créateur, la curative de l’administration affectée à son technicien, celle d’une assistante non rattachée, et une intervention ordinaire dont R serait l’auteur ; placement refusé sans écriture', async () => {
      // Créée par C sur le chantier de CT-TIERS (la création ne contrôle pas le titulaire du chantier) : hors du lot, qui
      // porte sur les curatives sans chantier. Tue le mutant « chantierId: null retiré ».
      const surChantierHors = await curative('Intervention de C sur un chantier hors branche', 'C', { chantierId: chantierHors.id });
      // Visite de contrat, que C ne peut pas créer par l'API (génération réservée) : créateur écrit en base, seul champ
      // changé (modèle : api.test.mjs, « droits : l’encadrement du SAV… »). Hors du lot (choix par défaut, à confirmer, le
      // plus restrictif). Tue le mutant « contratMaintenanceId: null retiré ».
      const visite = await ok(appeler('post', `/contrats-maintenance/${contrat.id}/generer-intervention`, {}), 201);
      await prisma.intervention.update({ where: { id: visite.id }, data: { createdById: c.C.id } });
      // Curative de l'administration, non rattachée, affectée au technicien de la branche de R (cible
      // curative-sans-chantier-branche de la matrice) : l'affectation d'un membre ne l'ouvre pas au responsable.
      const deLAdministration = await curative('Curative de l’administration affectée au technicien de la branche', 'AD');
      await ok(placer(deLAdministration.id, 'AD', jourSociete(1)));
      // Curative d'une assistante technique non rattachée : hors de la branche (C1).
      const deLAssistanteLibre = await curative('Curative de l’assistante non rattachée', 'AT-L');
      // Intervention ordinaire dont R serait l'auteur (créée sous un autre type de compte, écrite ici en base) : le lot
      // ouvre les curatives de SA BRANCHE, lui exclu (`equipeIds`). Tue le mutant « lui-même ajouté à la branche ».
      const deR = await curative('Intervention ordinaire dont R est l’auteur', 'AD');
      await prisma.intervention.update({ where: { id: deR.id }, data: { createdById: c.R.id } });

      const faits = async (id) => { const e = await etat(id); return [e.chantierId, e.contratMaintenanceId, e.createdById]; };
      assert.deepEqual(await faits(surChantierHors.id), [chantierHors.id, null, c.C.id], 'faits : chantier hors branche, créée par C');
      assert.deepEqual(await faits(visite.id), [null, contrat.id, c.C.id], 'faits : visite sans chantier, créateur C');
      assert.deepEqual(await faits(deLAdministration.id), [null, null, c.AD.id], 'faits : curative de l’administration');
      assert.deepEqual((await etat(deLAdministration.id)).affectations.map((a) => a.intervenantId), [ficheTech.id], 'affectée au technicien de la branche');
      assert.deepEqual(await faits(deLAssistanteLibre.id), [null, null, c['AT-L'].id], 'faits : curative de l’assistante non rattachée');
      assert.deepEqual(await faits(deR.id), [null, null, c.R.id], 'faits : intervention ordinaire dont R est l’auteur');

      const temoins = [['sur chantier hors branche', surChantierHors], ['visite de contrat', visite], ['curative de l’administration', deLAdministration], ['curative de l’assistante non rattachée', deLAssistanteLibre], ['intervention dont R est l’auteur', deR]];
      const liste = await idsListe('R'); const file = await idsFile('R');
      for (const [quoi, item] of temoins) {
        const res = await fiche(item.id, 'R');
        assert.deepEqual([res.status, res.body.error], [404, REFUS.intervention], `R : fiche, ${quoi}`);
        assert.equal(liste.includes(item.id), false, `R : liste, ${quoi}`);
        assert.equal(file.includes(item.id), false, `R : file, ${quoi}`);
        assert.equal((await fiche(item.id, 'SR')).status, 404, `SR : fiche, ${quoi}`);
      }
      for (const [quoi, item] of temoins.slice(0, 2)) {
        await sansEcriture(() => placer(item.id, 'R'), 404, REFUS.intervention, `R : placement, ${quoi}`);
      }
      // Ceux qui les voient par une règle existante les voient toujours : C, l'intervention qu'il a créée (createdById) ;
      // le technicien, la curative à laquelle il est affecté ; l'administration, tout.
      assert.equal((await fiche(surChantierHors.id, 'C')).status, 200, 'C : son intervention sur un chantier hors branche');
      assert.equal((await fiche(deLAdministration.id, 'TECH')).status, 200, 'TECH : la curative à laquelle il est affecté');
      for (const [quoi, item] of temoins) assert.equal((await fiche(item.id, 'AD')).status, 200, `AD : ${quoi}`);
    });

    // C1 (option A, choix par défaut, à confirmer) : le type du créateur n'est pas relu. Témoin demandé : une assistante
    // rattachée au responsable crée une curative, il la voit. Le directeur rattaché au sous-responsable montre la branche
    // « à tout niveau » pour un créateur qui n'est pas conducteur.
    test('C1 : la curative créée par une assistante technique rattachée à R, ou par un directeur rattaché à SR, est vue de R ; celle de l’assistante est hors du périmètre de SR et de R2', async () => {
      const deLAssistante = await curative('Curative de l’assistante rattachée', 'AT-B');
      const duDirecteur = await curative('Curative du directeur rattaché', 'DIR-B');
      // Lecture écartée (option B de C1, type du créateur relu, conducteur seulement) : R ne verrait ni l'une ni l'autre.
      for (const [quoi, item] of [['assistante rattachée', deLAssistante], ['directeur rattaché à SR', duDirecteur]]) {
        assert.equal((await fiche(item.id, 'R')).status, 200, `R : fiche, ${quoi}`);
        assert.equal((await idsFile('R')).includes(item.id), true, `R : file, ${quoi}`);
      }
      assert.equal((await fiche(duDirecteur.id, 'SR')).status, 200, 'SR : le directeur est dans sa branche');
      assert.equal((await fiche(deLAssistante.id, 'SR')).status, 404, 'SR : l’assistante est rattachée à R, hors de sa branche');
      assert.equal((await fiche(deLAssistante.id, 'R2')).status, 404, 'R2 : hors de sa branche');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Critère : « R peut la placer au planning (200) » ; R2 : « placement refusé 404 ». Planning (T2) : la projection
    // apparaît dans GET /api/planning/events du responsable.
    // ------------------------------------------------------------------------------------------------------------------
    test('placement : R place la curative de C (200 : projection, affectation, statut « planifiée », journal à son nom) ; R2, C2 et le N+1 sont refusés en 404 et le technicien en 403, sans rien écrire ; la projection est lue par R, SR et C, et non par R2', async () => {
      const cur = await curative('Curative à placer par R', 'C');
      const jour = jourSociete(0);
      for (const cle of ['R2', 'C2', 'N1']) await sansEcriture(() => placer(cur.id, cle, jour), 404, REFUS.intervention, `${cle} : placement`);
      await sansEcriture(() => placer(cur.id, 'TECH', jour), 403, REFUS.technicienPlanning, 'TECH : placement');
      const avant = await empreinte();
      const res = await placer(cur.id, 'R', jour);
      // Lecture écartée : « il la voit sans la placer » (403 ou 404 au placement).
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(res.body.intervenants.map((i) => i.id), [ficheTech.id]);
      assert.deepEqual(tablesChangees(avant, await empreinte()), ['Intervention', 'InterventionAffectation', 'JournalSaisieChantier', 'PlanningEvent', '_PlanningEventIntervenants'], 'tables changées par le placement');
      const apres = await etat(cur.id);
      assert.equal(apres.statut, 'PLANIFIEE');
      assert.equal(apres.planningEvent.id, res.body.id);
      assert.deepEqual(apres.affectations.map((a) => a.intervenantId), [ficheTech.id]);
      const entrees = await journal(cur.id);
      const placement = entrees.at(-1);
      assert.deepEqual([placement.action, placement.auteurId, placement.avant.statut, placement.apres.statut], ['CHANGEMENT_STATUT', c.R.id, 'A_PLANIFIER', 'PLANIFIEE'], 'journal du placement, au nom de R');
      // Placée, elle quitte la file de R ; sa projection est au planning de R, de SR et de C, et non de R2.
      assert.equal((await idsFile('R')).includes(cur.id), false, 'R : placée, hors de la file');
      for (const cle of ['R', 'SR', 'C']) assert.equal((await projectionsDu(cle, jour)).some((ev) => ev.interventionId === cur.id), true, `${cle} : projection au planning`);
      assert.equal((await projectionsDu('R2', jour)).some((ev) => ev.interventionId === cur.id), false, 'R2 : projection absente');
    });

    // C2 : déplacement et suppression de la projection (PATCH et DELETE /api/planning/events/:id), puis remise « à planifier ».
    test('projection : R la déplace (200) et R2 non (404) ; à la suppression, R reçoit le refus des projections liées (409) et R2 l’introuvable (404), sans écriture ; R la remet « à planifier » (200, motif au journal, créneau libéré), R2 non (404)', async () => {
      const cur = await curative('Curative à déplacer par R', 'C');
      const placee = await ok(placer(cur.id, 'R', jourSociete(0)));
      const demain = jourSociete(1);
      await sansEcriture(() => appeler('patch', `/planning/events/${placee.id}`, { dateDebut: demain, dateFin: demain }, c.R2.auth), 404, REFUS.affectation, 'R2 : déplacement');
      const deplacee = await ok(appeler('patch', `/planning/events/${placee.id}`, { dateDebut: demain, dateFin: demain }, c.R.auth));
      assert.equal(deplacee.id, placee.id);
      const enBase = (await etat(cur.id)).planningEvent;
      const isoDemain = demain.split('-').reverse().join('-');
      assert.deepEqual([enBase.dateDebut.toISOString().slice(0, 10), enBase.dateFin.toISOString().slice(0, 10)], [isoDemain, isoDemain], 'projection déplacée au lendemain');
      // Suppression : une projection liée à une intervention ne se supprime pas (409, pour qui la voit) ; hors périmètre, 404.
      // Lecture écartée : « règle actuelle », où R recevait l'introuvable comme R2.
      await sansEcriture(() => appeler('delete', `/planning/events/${placee.id}`, null, c.R.auth), 409, REFUS.projectionLiee, 'R : suppression');
      await sansEcriture(() => appeler('delete', `/planning/events/${placee.id}`, null, c.R2.auth), 404, REFUS.affectation, 'R2 : suppression');
      // Remise « à planifier ».
      const motif = 'TEST client indisponible ce jour-là';
      await sansEcriture(() => appeler('post', `/interventions/${cur.id}/remise-a-planifier`, { motif }, c.R2.auth), 404, REFUS.intervention, 'R2 : remise à planifier');
      const remise = await ok(appeler('post', `/interventions/${cur.id}/remise-a-planifier`, { motif }, c.R.auth));
      assert.equal(remise.statut, 'A_PLANIFIER');
      const apres = await etat(cur.id);
      assert.deepEqual([apres.statut, apres.planningEvent, apres.affectations], ['A_PLANIFIER', null, []], 'créneau libéré');
      const derniere = (await journal(cur.id)).at(-1);
      assert.deepEqual([derniere.action, derniere.auteurId, derniere.motif], ['CHANGEMENT_STATUT', c.R.id, `Remise à planifier : ${motif}`]);
      assert.equal((await idsFile('R')).includes(cur.id), true, 'R : de retour dans sa file');
    });

    // C2 : transitions, heures, coûts et matériel. C3 (montant, classé C : ce test est obligatoire) : journal SAV.
    //
    // Lectures écartées par chaque attendu du journal lu par R :
    //  - « règle actuelle » (option B) : 404 au journal ;
    //  - « masquage du technicien » (sansMontantsSaisie) : montantHT absent — attendu présent, 87,65 puis 90,1 ;
    //  - « montant mis à nul » : null — attendu la valeur exacte ;
    //  - « montant d'une autre ligne ou arrondi » : 88, 90, 105,18 (TTC) — attendu 87,65 et 90,1 exactement ;
    //  - « taux montrés au responsable » (aucun masquage) : tauxHoraireApplique 41,37 et prixVenteHoraireApplique 58,25 —
    //    attendus absents pour R, et présents à ces valeurs pour l'administration (un champ absent pour tous ne prouverait
    //    rien) ; aucune des deux valeurs n'apparaît nulle part dans la réponse lue par R ;
    //  - « heures masquées » : nbrHeures absent — attendu 1,25.
    test('C3 (montant) : R démarre la curative (200) ; heures et matériel lui sont refusés (403) et ses coûts aussi (403) ; il lit au journal SAV le montant HT du matériel (87,65 € puis 90,10 €), sans taux chargé ni prix de vente à l’heure (41,37 € et 58,25 €), que l’administration voit ; R2 reçoit 404 partout, sans écriture', async () => {
      const cur = await curative('Curative à démarrer par R', 'C');
      await ok(placer(cur.id, 'R', jourSociete(0)));
      await sansEcriture(() => statut(cur.id, { statut: 'EN_COURS' }, 'R2'), 404, REFUS.intervention, 'R2 : démarrage');
      const demarree = await ok(statut(cur.id, { statut: 'EN_COURS' }, 'R'));
      assert.equal(demarree.statut, 'EN_COURS');
      assert.equal((await etat(cur.id)).statut, 'EN_COURS');
      // Heures : le technicien affecté les saisit ; R est refusé (403, le refus passe après le périmètre), R2 en 404.
      const heure = await ok(appeler('post', `/interventions/${cur.id}/couts/heures`, { date: jourSociete(0), nbrHeures: HEURES }, c.TECH.auth), 201);
      const heureEnBase = await prisma.coutInterventionHeure.findUniqueOrThrow({ where: { id: heure.id } });
      assert.deepEqual([Number(heureEnBase.tauxHoraireApplique), Number(heureEnBase.prixVenteHoraireApplique), Number(heureEnBase.nbrHeures)], [TAUX_CHARGE, PRIX_VENTE_HEURE, HEURES], 'heure : taux et prix figés non nuls');
      await sansEcriture(() => appeler('post', `/interventions/${cur.id}/couts/heures`, { date: jourSociete(0), nbrHeures: 1 }, c.R.auth), 403, REFUS.heures, 'R : saisie d’heures');
      await sansEcriture(() => appeler('post', `/interventions/${cur.id}/couts/heures`, { date: jourSociete(0), nbrHeures: 1 }, c.R2.auth), 404, REFUS.intervention, 'R2 : saisie d’heures');
      // Matériel : l'encadrement (ici le conducteur créateur) le saisit, puis l'administration le corrige ; R est refusé.
      const achat = await ok(appeler('post', `/interventions/${cur.id}/couts/achats`, { date: jourSociete(0), montantHT: MATERIEL_HT, description: 'TEST Matériel #167', fournisseurId: fournisseur.id }, c.C.auth), 201);
      await ok(appeler('patch', `/interventions/${cur.id}/couts/achats/${achat.id}`, { montantHT: MATERIEL_CORRIGE_HT, motifCorrection: 'TEST correction du matériel #167' }));
      await sansEcriture(() => appeler('post', `/interventions/${cur.id}/couts/achats`, { date: jourSociete(0), montantHT: 10, description: 'TEST Matériel refusé', fournisseurId: fournisseur.id }, c.R.auth), 403, REFUS.materiel, 'R : saisie de matériel');
      // Coûts : 403 pour R (le refus arrive après le périmètre : il passe de 404 à 403 sur ces curatives), 404 pour R2.
      await sansEcriture(() => appeler('get', `/interventions/${cur.id}/couts`, null, c.R.auth), 403, REFUS.couts, 'R : coûts');
      await sansEcriture(() => appeler('get', `/interventions/${cur.id}/couts`, null, c.R2.auth), 404, REFUS.intervention, 'R2 : coûts');
      // Journal SAV.
      await sansEcriture(() => appeler('get', `/interventions/${cur.id}/journal-saisies`, null, c.R2.auth), 404, REFUS.intervention, 'R2 : journal');
      const lireJournal = async (auth) => { const res = await appeler('get', `/interventions/${cur.id}/journal-saisies`, null, auth); assert.equal(res.status, 200, JSON.stringify(res.body)); return res.body; };
      const deR = await lireJournal(c.R.auth);
      const deLAdministration = await lireJournal(admin());
      const entree = (liste, cibleJournal, action) => {
        const trouvees = liste.filter((e) => e.cible === cibleJournal && e.action === action);
        assert.equal(trouvees.length, 1, `${cibleJournal} ${action} : une entrée`);
        return trouvees[0];
      };
      // Matériel : le montant HT est lisible de R, à la création comme à la correction (avant et après).
      // Lectures écartées : le responsable masqué comme le technicien (montant HT retiré), ou un masquage des taux qui
      // emporterait aussi le montant HT (champ absent ou nul, et non 87,65) ; correction relue d'après la ligne actuelle.
      const creationAchatR = entree(deR, 'COUT_INTERVENTION_ACHAT', 'CREATION');
      const correctionAchatR = entree(deR, 'COUT_INTERVENTION_ACHAT', 'CORRECTION');
      assert.equal(creationAchatR.apres.montantHT, MATERIEL_HT, 'R : montant HT du matériel à sa création');
      assert.deepEqual([correctionAchatR.avant.montantHT, correctionAchatR.apres.montantHT], [MATERIEL_HT, MATERIEL_CORRIGE_HT], 'R : montant HT avant et après correction');
      assert.deepEqual([entree(deLAdministration, 'COUT_INTERVENTION_ACHAT', 'CREATION').apres.montantHT, entree(deLAdministration, 'COUT_INTERVENTION_ACHAT', 'CORRECTION').apres.montantHT], [MATERIEL_HT, MATERIEL_CORRIGE_HT], 'administration : mêmes montants');
      // Heures : les heures restent, taux chargé et prix de vente à l'heure sont absents pour R, présents pour l'administration.
      // Lectures écartées : le responsable qui lirait les taux comme l'administration (champ présent, même nul : refusé
      // par `Object.hasOwn`) ; un taux recopié sous un autre nom (41.37 et 58.25 cherchés dans tout le journal lu par R).
      const heureR = entree(deR, 'COUT_INTERVENTION_HEURE', 'CREATION');
      const heureAdministration = entree(deLAdministration, 'COUT_INTERVENTION_HEURE', 'CREATION');
      assert.equal(heureR.apres.nbrHeures, HEURES, 'R : les heures restent lisibles');
      assert.equal(Object.hasOwn(heureR.apres, 'tauxHoraireApplique'), false, 'R : taux chargé absent');
      assert.equal(Object.hasOwn(heureR.apres, 'prixVenteHoraireApplique'), false, 'R : prix de vente à l’heure absent');
      assert.deepEqual([heureAdministration.apres.tauxHoraireApplique, heureAdministration.apres.prixVenteHoraireApplique, heureAdministration.apres.nbrHeures], [TAUX_CHARGE, PRIX_VENTE_HEURE, HEURES], 'administration : taux et prix lisibles');
      const texteR = JSON.stringify(deR);
      assert.doesNotMatch(texteR, /tauxHoraire|prixVenteHoraire|41\.37|58\.25/, 'aucun taux ni prix horaire dans le journal lu par R');
      // Même journal, mêmes entrées : seul le masquage diffère.
      assert.deepEqual(deR.map((e) => `${e.cible} ${e.action}`), deLAdministration.map((e) => `${e.cible} ${e.action}`), 'mêmes entrées pour R et l’administration');
    });

    // C2 : compte rendu, signature, PDF et envoi (sans clients:read : 403 ; le droit seul ne suffit pas hors périmètre).
    test('compte rendu : R l’ajoute (201), le fait signer (201) et imprime le PDF (200) ; l’envoi lui est refusé sans clients:read (403) ; avec clients:read, SR lit la proposition d’envoi (200) et R2 reçoit 404 ; R2 est refusé partout en 404, sans écriture', async () => {
      const cur = await curative('Curative au compte rendu par R', 'C');
      await ok(placer(cur.id, 'R', jourSociete(0)));
      await ok(statut(cur.id, { statut: 'EN_COURS' }, 'R'));
      await sansEcriture(() => appeler('post', `/interventions/${cur.id}/rapports`, { contenu: 'TEST compte rendu refusé', cleEnvoi: randomUUID() }, c.R2.auth), 404, REFUS.intervention, 'R2 : compte rendu');
      const rapport = await ok(appeler('post', `/interventions/${cur.id}/rapports`, { contenu: 'TEST Compte rendu de R sur la curative de C.', cleEnvoi: randomUUID() }, c.R.auth), 201);
      assert.equal((await prisma.interventionRapport.findUniqueOrThrow({ where: { id: rapport.id } })).auteurId, c.R.id);
      const signer = (cle) => appeler('post', `/interventions/rapports/${rapport.id}/signature`, { signataire: 'TEST Client signataire #167', confirme: true, trace: TRACE }, c[cle].auth);
      await sansEcriture(() => signer('R2'), 404, REFUS.compteRendu, 'R2 : signature');
      const signature = await ok(signer('R'), 201);
      assert.equal((await prisma.interventionSignature.findUniqueOrThrow({ where: { id: signature.id } })).enregistreParId, c.R.id);
      // PDF du compte rendu.
      const pdf = await request(app).get(`/api/interventions/${cur.id}/document.pdf`).set(c.R.auth).buffer(true).parse((res, fin) => { const morceaux = []; res.on('data', (m) => morceaux.push(m)); res.on('end', () => fin(null, Buffer.concat(morceaux))); });
      assert.equal(pdf.status, 200, String(pdf.body).slice(0, 200));
      assert.match(pdf.headers['content-type'], /^application\/pdf/);
      assert.equal(pdf.body.subarray(0, 5).toString('latin1'), '%PDF-');
      await sansEcriture(() => appeler('get', `/interventions/${cur.id}/document.pdf`, null, c.R2.auth), 404, REFUS.intervention, 'R2 : PDF');
      // Envoi : R n'a pas clients:read (droits par défaut du responsable) : 403 avant tout périmètre.
      await sansEcriture(() => appeler('get', `/interventions/${cur.id}/envois`, null, c.R.auth), 403, REFUS.clientsRead, 'R : proposition d’envoi');
      await sansEcriture(() => appeler('post', `/interventions/${cur.id}/envois`, { destinataire: 'client@exemple.test' }, c.R.auth), 403, REFUS.clientsRead, 'R : envoi');
      // Avec clients:read (droit individuel posé par le super administrateur), l'envoi suit le périmètre : SR (dont la
      // branche contient C) lit la proposition, R2 reçoit l'introuvable.
      for (const cle of ['SR', 'R2']) await ok(appeler('put', `/users/${c[cle].id}/permissions`, { permissions: ['clients:read'] }));
      try {
        const proposition = await ok(appeler('get', `/interventions/${cur.id}/envois`, null, c.SR.auth));
        assert.deepEqual(proposition.envois, []);
        await sansEcriture(() => appeler('get', `/interventions/${cur.id}/envois`, null, c.R2.auth), 404, REFUS.intervention, 'R2 avec clients:read : proposition d’envoi');
      } finally {
        for (const cle of ['SR', 'R2']) await ok(appeler('put', `/users/${c[cle].id}/permissions`, { permissions: [] }));
      }
    });

    // C2 : toutes les transitions, la marque « à suivre » et la création de la suite. Périmètre 1 du cadrage : « une suite
    // sans chantier créée par un responsable de sa branche y entre aussi ».
    test('clôture et suite : R termine la curative (200), la marque « à suivre » (200) et crée sa suite (201), qu’il voit ; la suite créée par SR lui est visible ; R2 est refusé en 404, sans écriture', async () => {
      const cur = await curative('Curative à suivre par R', 'C');
      await ok(placer(cur.id, 'R', jourSociete(0)));
      await ok(statut(cur.id, { statut: 'EN_COURS' }, 'R'));
      const rapport = await ok(appeler('post', `/interventions/${cur.id}/rapports`, { contenu: 'TEST Compte rendu avant clôture.', cleEnvoi: randomUUID() }, c.R.auth), 201);
      await ok(appeler('post', `/interventions/rapports/${rapport.id}/signature`, { signataire: 'TEST Client #167', confirme: true, trace: TRACE }, c.R.auth), 201);
      await sansEcriture(() => statut(cur.id, { statut: 'TERMINEE' }, 'R2'), 404, REFUS.intervention, 'R2 : clôture');
      assert.equal((await ok(statut(cur.id, { statut: 'TERMINEE' }, 'R'))).statut, 'TERMINEE');
      await sansEcriture(() => appeler('put', `/interventions/${cur.id}/a-suivre`, { aSuivre: true }, c.R2.auth), 404, REFUS.intervention, 'R2 : marque « à suivre »');
      assert.equal((await ok(appeler('put', `/interventions/${cur.id}/a-suivre`, { aSuivre: true }, c.R.auth))).aSuivre, true);
      assert.equal((await etat(cur.id)).aSuivre, true);
      assert.equal((await idsFile('R')).includes(cur.id), true, 'R : terminée « à suivre », dans sa file');
      await sansEcriture(() => appeler('post', `/interventions/${cur.id}/suites`, {}, c.R2.auth), 404, REFUS.intervention, 'R2 : suite');
      const suite = await ok(appeler('post', `/interventions/${cur.id}/suites`, {}, c.R.auth), 201);
      const suiteEnBase = await prisma.intervention.findUniqueOrThrow({ where: { id: suite.id }, select: { interventionInitialeId: true, createdById: true, chantierId: true, contratMaintenanceId: true } });
      assert.deepEqual(suiteEnBase, { interventionInitialeId: cur.id, createdById: c.R.id, chantierId: null, contratMaintenanceId: null });
      assert.equal((await fiche(suite.id, 'R')).status, 200, 'R : sa suite');
      assert.equal((await etat(cur.id)).aSuivre, false, 'la marque disparaît avec la suite');
      // Suite créée par SR (responsable de la branche de R) : sans chantier ni contrat, créée dans la branche de R.
      const suiteSR = await ok(appeler('post', `/interventions/${cur.id}/suites`, {}, c.SR.auth), 201);
      assert.equal((await fiche(suiteSR.id, 'R')).status, 200, 'R : la suite créée par SR');
      // Liens du suivi (liensSuivi, même filtre que la fiche ; audit des droits de #775, T1). Une suite créée par l'administration,
      // hors de la branche de R, lui reste introuvable (N4 du contrôle) et n'est pas citée sur la fiche de la curative ; ses deux
      // autres suites, la sienne et celle de SR, le sont, et la fiche de la suite de SR cite l'intervention initiale de C.
      // Lectures écartées : des liens lus par l'ancien filtre (suite de SR et curative de C absentes), ou sans filtre (suite de
      // l'administration citée).
      const suiteAD = await ok(appeler('post', `/interventions/${cur.id}/suites`, {}), 201);
      assert.equal((await fiche(suiteAD.id, 'R')).status, 404, 'R : la suite créée par l’administration');
      const ficheCurR = await ok(fiche(cur.id, 'R'));
      assert.deepEqual(ficheCurR.suites.map((s) => s.id).sort(), [suite.id, suiteSR.id].sort(), 'R : les suites citées sur la fiche de la curative de C');
      assert.equal((await ok(fiche(suiteSR.id, 'R'))).interventionInitiale?.id, cur.id, 'R : l’intervention initiale citée sur la fiche de la suite de SR');
      assert.equal((await fiche(suiteSR.id, 'R2')).status, 404, 'R2 : la suite créée par SR');
      assert.equal((await fiche(suite.id, 'R2')).status, 404, 'R2 : la suite créée par R');
    });

    // C2 : annulation avec motif.
    test('annulation : R annule la curative planifiée avec un motif (200 : créneau retiré, motif au journal) ; sans motif, 400 sans écriture ; R2 reçoit 404, sans écriture', async () => {
      const cur = await curative('Curative à annuler par R', 'C');
      await ok(placer(cur.id, 'R', jourSociete(0)));
      const motif = 'TEST demande retirée par le client';
      await sansEcriture(() => statut(cur.id, { statut: 'ANNULEE', motif }, 'R2'), 404, REFUS.intervention, 'R2 : annulation');
      await sansEcriture(() => statut(cur.id, { statut: 'ANNULEE' }, 'R'), 400, REFUS.motifAnnulation, 'R : annulation sans motif');
      assert.equal((await ok(statut(cur.id, { statut: 'ANNULEE', motif }, 'R'))).statut, 'ANNULEE');
      const apres = await etat(cur.id);
      assert.deepEqual([apres.statut, apres.planningEvent, apres.affectations], ['ANNULEE', null, []], 'créneau retiré');
      const derniere = (await journal(cur.id)).at(-1);
      assert.deepEqual([derniere.action, derniere.auteurId, derniere.motif], ['CHANGEMENT_STATUT', c.R.id, `Annulation : ${motif}`]);
      // Annulée, elle est introuvable de tous à la fiche, comme toute intervention annulée.
      assert.equal((await fiche(cur.id, 'R')).status, 404);
    });

    // N3 (à écrire dans la lecture retenue) : un sous-responsable ancien conducteur ne voit plus ses anciennes curatives
    // (le responsable ne garde que les suites qu'il a créées), mais son chef les voit, sans relire le type du créateur.
    test('N3 : un conducteur de la branche promu responsable ne voit plus la curative qu’il a créée ; R, son chef, la voit toujours', async () => {
      const cur = await curative('Curative du conducteur promu', 'CP');
      assert.equal((await fiche(cur.id, 'CP')).status, 200, 'conducteur : la curative qu’il a créée');
      assert.equal((await fiche(cur.id, 'R')).status, 200, 'R : avant la promotion');
      await ok(appeler('patch', `/users/${c.CP.id}/role`, { role: 'RESPONSABLE' }));
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: c.CP.id } })).role, 'RESPONSABLE');
      assert.deepEqual([(await fiche(cur.id, 'CP')).status, (await idsFile('CP')).includes(cur.id)], [404, false], 'promu responsable : la curative n’est plus à lui');
      assert.deepEqual([(await fiche(cur.id, 'R')).status, (await idsFile('R')).includes(cur.id)], [200, true], 'R : toujours dans son périmètre');
    });
  });
}
