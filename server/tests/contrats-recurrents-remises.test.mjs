// Lot (k) : correctif des montants du registre et de l'échéancier des contrats récurrents, côté serveur et base (cadrage v2
// du 05-12-2026, section « Tests », liste « API »). Le calcul pur de l'échéancier est éprouvé par
// contrats-recurrents-echeancier-calcul.test.mjs ; ce fichier prouve les routes, les droits, les journaux et les gardes en base.
//
// Décision appliquée : ordre de travail de Nelson du 05-12-2026, « RÈGLE DES MONTANTS », mot pour mot :
//  - A (ABONNEMENT) : « Le prix de base d'une ligne est toujours mensuel. Le choix « par an » disparaît pour les abonnements. » ;
//    « Une remise dépend de la périodicité de facturation du contrat : trimestrielle, semestrielle, annuelle. Aucune remise en
//    mensuel. » ; « Les trois taux de remise sont des réglages de la société, vides par défaut (pas de valeur inventée). Ils
//    préremplissent le contrat à sa création. » ; « Prix d'une période = prix mensuel × nombre de mois × (1 − remise), arrondi
//    une seule fois. » ; « Sur le contrat, le prix de la période reste modifiable à la main pour tomber sur un prix rond. La
//    remise affichée est alors recalculée. Exemple : 1 000,00 € par an au lieu de 1 200,00 €, remise affichée 16,67 %. » ;
//    « L'écran montre toujours trois chiffres : le prix mensuel de base, le prix de la période, et l'équivalent par mois. » ;
//    « La remise ne s'applique qu'au terme « à échoir » (paiement d'avance), jamais à terme échu. » ; « La remise vaut pour les
//    abonnements seulement, pas pour les contrats de maintenance. » ;
//  - B (MAINTENANCE) : « Le prix reste saisi par mois ou par an » ; « Sur une année entièrement couverte, le total fait pile le
//    prix annuel et la dernière facture de l'année porte l'écart, avec une mention de régularisation. » ;
//  - C : « Il ne doit plus exister de montant négatif. »
// Règles cibles du cadrage v2 appliquées : 1 (abonnement : AN refusé, contrat remisable, prix d'une période, montantBaseHt et
// remiseHt), 2 (maintenance, Q6 option B : refus d'un prix annuel ou d'un changement de périodicité qui rendrait négative la
// régularisation d'une année entièrement couverte ; une dernière période à 0,00 € reste admise, Q6-N), 3 (taux de la société,
// réglages journalisés), 4 (route des remises : choix par défaut de droits, confirmé), 5 (préremplissage serveur ; vide envoyé =
// sans remise, N2), 6 (modification des options, R1 : choix par défaut, confirmé), 7 (prix de période saisi par unité [Q9],
// borné [Q3]), 8 (quatre chiffres de la fiche ; choix d'affichage, à confirmer, N12), 9 (ligne « par an » d'abonnement déjà en
// base, N10). Les points rattachés à une question (Qn) suivent son option recommandée, retenue par Nelson le 06-12-2026
// (« Q3: A », « Q6: B », « Q7: A », « Q9: A » ; Q6-N : « je suis ta recommandation pour l'admettre ») ; les choix par défaut de
// la règle 4 (lecture des taux) et de la règle 6 (R1) sont confirmés par lui le même jour (« 4. Confirme les deux »).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, chaque refus sans
// aucune écriture (empreinte de toute la base) :
//  - modèle : colonnes décimales facultatives sans valeur par défaut ; réglages vides au départ ;
//  - route des remises : administration et assistante technique (200, trois taux et, depuis K-4a, le taux d'augmentation annuelle,
//    seulement), sept autres types refusés (403),
//    401 sans session, jeton invalide ou clé d'intégration ; aucune route /api/v1 ;
//  - réglages : administration seulement, journal d'administration des seuls champs changés, bornes, CHECK en base ;
//  - contrat : préremplissage, refus hors contrat remisable, bornes, copie figée, modification journalisée et recalcul,
//    changement de périodicité ou de terme (remise exigée ou vidée), CHECK en base ;
//  - lignes : « par an » refusé sur un abonnement (API et base) ; prix de période saisi (bornes, contrat remisable, format,
//    gardes en base, figé) ; R1 (409 et garde en base, ligne retirée exceptée) ; Q6 à la saisie et au changement de périodicité ;
//  - lectures : quatre chiffres de la fiche ; échéancier remisé par l'API (base, remise, prix saisi, ligne ajoutée) ; ligne
//    « par an » d'abonnement déjà en base selon la règle de la maintenance.
// Montants (classés C) : chaque attendu est écrit en dur, recalculé à part en fractions exactes, et choisi pour qu'une autre
// lecture plausible donne un autre résultat ; le commentaire « Écarte » de chaque test nomme ces lectures et leur résultat.
//
// Fichier propre au lot, avec sa base jetable, comme contrats-recurrents-lignes.test.mjs, dont il reprend les aides :
// `node --test` exécute les fichiers en parallèle, et api.test.mjs purge les données « TEST » de TEST_DATABASE_URL, qui ne sert
// ici que de connexion administrative. Une base neuve est créée par copie du modèle migré depuis le vide
// (aides/base-modele.mjs), servie à l'application montée en mémoire, puis supprimée. Sans TEST_DATABASE_URL, le fichier
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';
import { avecOptionsCycleDeVie } from './aides/options-cycle-de-vie.mjs';

const TITRE = 'Correctif des montants des contrats récurrents : remise pour paiement d’avance, prix de période saisi, gardes (cadrage v2 du 05-12-2026)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts (apostrophe typographique), relevés dans le code du lot (metier.ts, lignes.ts, routes.ts, remise.ts,
// parametres/routes.ts) et confrontés au cadrage.
const REFUS = {
  garde: 'Accès réservé à l’administration et à l’assistante technique.',
  administration: 'Accès réservé aux administrateurs',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  inchange: 'Le contrat est inchangé.',
  tauxRemise: 'La remise pour paiement d’avance doit être un pourcentage d’au moins 0 et de moins de 100, deux décimales au plus, ou vide pour aucune remise.',
  nonRemisable: 'La remise pour paiement d’avance ne s’applique qu’à un abonnement à échoir facturé par trimestre, semestre ou année.',
  remiseExigee: 'La périodicité ou le terme change : indiquez la remise pour paiement d’avance du contrat (vide pour aucune remise).',
  reglage: (periodicite) => `La remise pour paiement d’avance ${periodicite} doit être un pourcentage d’au moins 0 et de moins de 100, deux décimales au plus, ou vide pour aucune remise.`,
  abonnementMensuel: 'Le prix d’une ligne d’abonnement est mensuel.',
  prixPeriodeNonRemisable: 'Le prix de la période ne se saisit que sur une ligne d’un abonnement à échoir facturé par trimestre, semestre ou année.',
  prixPeriodeFormat: 'Le prix de la période d’une ligne doit être un montant positif ou nul, deux décimales au plus, ou vide.',
  prixPeriodeBorne: (maximum, mois) => `Le prix de la période d’une unité doit être compris entre 0,00 € et ${maximum} € HT, soit le prix mensuel × ${mois} mois.`,
  prixSaisi: 'Une ligne du contrat porte un prix de période saisi à la main : la périodicité et le terme ne changent plus. Pour les changer, annulez le contrat et créez-en un autre.',
  regularisationNegative: (facturation, prix, minimum) => `Avec une facturation ${facturation}, un prix annuel de ${prix} € (quantité × prix unitaire) rendrait négative la régularisation de fin d’année : à partir de ${minimum} € par an, aucune régularisation n’est négative pour cette périodicité.`,
};
// Messages des déclencheurs (apostrophe droite, texte SQL).
// Lot R-1168-1 (cadrage v2, #1146 c. 8295463027, point 3, C2 du contrôle de cohérence ; réponse de Nelson du 02-01-2027,
// « Corriger le seul texte de la ligne ») : le message d'une autre colonne réécrite nomme l'exception de la désignation et de
// l'unité ; le prix de la période reste figé (inversion voulue du texte cité, la règle éprouvée ici ne change pas).
const BASE = {
  abonnementMensuel: 'Ligne de contrat récurrent : le prix d\'une ligne d\'abonnement est mensuel.',
  prixPeriodeNonRemisable: 'Ligne de contrat récurrent : le prix de la période ne se saisit que sur un abonnement à échoir facturé par trimestre, semestre ou année.',
  prixPeriodeBorne: 'Ligne de contrat récurrent : le prix de la période dépasse le prix mensuel multiplié par le nombre de mois de la période.',
  reecrite: 'Ligne de contrat récurrent : elle ne se réécrit pas ; seule sa date de fin se pose, une fois, et seules sa désignation et son unité se corrigent.',
  prixSaisi: 'Contrat récurrent : une ligne porte un prix de période saisi à la main ; la périodicité et le terme ne changent plus.',
};
const FUSEAU = 'Europe/Paris';
const CLES_REMISES = ['tauxRemiseAnnuelle', 'tauxRemiseSemestrielle', 'tauxRemiseTrimestrielle'];
const REMISES_VIDES = { tauxRemiseTrimestrielle: null, tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: null };
// Lot K-4a : la route des remises rend aussi le taux d'augmentation annuelle des abonnements de la société (0 à l'installation,
// et ici, que ce fichier ne règle pas), éprouvé par contrats-recurrents-augmentation.test.mjs.
const CLES_ROUTE_REMISES = [...CLES_REMISES, 'tauxAugmentationAbonnements'].sort();
const routeRemises = (taux) => ({ ...taux, tauxAugmentationAbonnements: 0 });
const trie = (liste) => [...liste].sort();
const choisir = (objet, cles) => Object.fromEntries(cles.map((cle) => [cle, objet[cle]]));

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_remises_${randomBytes(6).toString('hex')}`;
    const maintenancePg = new URL(source);
    maintenancePg.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenancePg.toString() });
    let baseCreee = false;
    let sql = null;

    let request; let app; let prisma; let appPrisma; let jwt;
    let session = '';
    let secours = { id: '', name: '' };
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    const admin = () => entete(session);
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}`;
    const comptes = {};

    const creerCompte = async (role, cle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `remises.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST ${cle} ${s}`, role, ...extra } });
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    // Comptes admis par la garde du registre (réponse 10 « A » du 28-11-2026) : l'administration et l'assistante technique.
    const ADMIS = () => [
      ['SA', admin(), secours], ['AD', comptes.AD.auth, comptes.AD], ['AD-COM', comptes['AD-COM'].auth, comptes['AD-COM']],
      ['DIR', comptes.DIR.auth, comptes.DIR], ['AT', comptes.AT.auth, comptes.AT],
    ];
    // Les sept autres types de compte.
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

    // --- État de la base (aides de K-1a-1 et K-1a-2) ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(tables.includes('ContratRecurrentLigne') && tables.includes('Parametres') && tables.includes('JournalAdministration') && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await prisma.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]).sort();
    const toutLeJournal = () => prisma.journalSaisieChantier.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const sansEcriture = async (appel, statut, message, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      if (message !== undefined) assert.equal(res.body.error, message, quoi);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };
    const ecritureAdmise = async (appel, statut, quoi) => {
      const avant = await empreinte();
      const anciens = new Set((await toutLeJournal()).map((e) => e.id));
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      const tables = tablesChangees(avant, await empreinte());
      const nouvelles = (await toutLeJournal()).filter((e) => !anciens.has(e.id));
      return { res, tables, nouvelles };
    };
    // Requête SQL dans une transaction annulée : rend l'erreur (code, contrainte, message) ou null si admise.
    const essai = async (texte, valeurs = []) => {
      await sql.query('BEGIN');
      try {
        await sql.query(texte, valeurs);
        return null;
      } catch (erreur) {
        return { code: erreur.code, contrainte: erreur.constraint ?? null, message: erreur.message };
      } finally {
        await sql.query('ROLLBACK');
      }
    };
    const refusParDeclencheur = (erreur, message, quoi) => assert.ok(erreur?.code === 'P0001' && erreur.message === message, `${quoi} : ${JSON.stringify(erreur)}`);
    const refusParContrainte = (erreur, contrainte, quoi) => assert.deepEqual([erreur?.code, erreur?.contrainte], ['23514', contrainte], `${quoi} : ${erreur?.message}`);

    // --- Données ---
    const creerClient = async (libelle) => ok(appeler('post', '/clients', { raisonSociale: `TEST Client remises ${libelle} ${suffixe()}` }), 201);
    // Contrat par défaut : abonnement annuel à échoir (remisable), du 01-01-2027, engagé 24 mois sans reconduction tacite :
    // l'échéancier s'arrête au 31-12-2028 (deux années civiles entières). Aucune clé tauxRemise : chaque test l'écrit. Lot
    // K-3a-1 : options du cycle de vie complétées (aides/options-cycle-de-vie.mjs).
    const corpsCreation = (clientId, extra = {}) => avecOptionsCycleDeVie({
      clientId, type: 'ABONNEMENT', libelle: `TEST Abonnement remises ${suffixe()}`, dateDebut: '01-01-2027',
      periodiciteFacturationMois: 12, terme: 'A_ECHOIR', dureeEngagementMois: 24, reconductionTacite: false, ...extra,
    });
    const creer = (clientId, extra = {}, auth = admin()) => appeler('post', '/contrats-recurrents', corpsCreation(clientId, extra), auth);
    const creerRecurrent = async (clientId, extra = {}, auth = admin()) => ok(creer(clientId, extra, auth), 201);
    // Contrat de maintenance pour Q6 : du 15-01-2027, engagé 24 mois avec reconduction tacite (l'année 2028 et les suivantes
    // sont entièrement couvertes par une ligne ouverte du 01-02-2027).
    const corpsMaintenance = (periodicite, extra = {}) => ({ type: 'MAINTENANCE', periodiciteFacturationMois: periodicite, dateDebut: '15-01-2027', reconductionTacite: true, ...extra });
    const modifier = (id, corps, auth = admin()) => appeler('patch', `/contrats-recurrents/${id}`, corps, auth);
    // Ligne valide « par mois » : une unité à 100 € par mois, du 01-01-2027.
    const corpsLigne = (extra = {}) => ({
      designation: `TEST Ligne remises ${suffixe()}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2027', ...extra,
    });
    const ajouterLigne = (id, ligne, auth = admin()) => appeler('post', `/contrats-recurrents/${id}/lignes`, { ...ligne, motif: 'TEST ajout de la ligne' }, auth);
    const nouvelleLigne = async (id, extra = {}, auth = admin()) => ok(ajouterLigne(id, corpsLigne(extra), auth), 201);
    const fermerLigne = async (id, ligneId, dateFin) => ok(appeler('post', `/contrats-recurrents/${id}/lignes/${ligneId}/cloture`, { dateFin, motif: 'TEST clôture de la ligne' }));
    const regler = (corps, auth = admin()) => appeler('put', '/parametres', corps, auth);
    const remises = (auth = admin()) => appeler('get', '/contrats-recurrents/remises', undefined, auth);
    const fiche = (id, auth = comptes.AT.auth) => ok(appeler('get', `/contrats-recurrents/${id}`, undefined, auth));
    const echeancier = (id, auth = comptes.AT.auth) => ok(appeler('get', `/contrats-recurrents/${id}/echeancier`, undefined, auth));
    const tauxEnBase = async (id) => (await sql.query('SELECT "tauxRemise"::text AS t FROM "ContratRecurrent" WHERE "id" = $1', [id])).rows[0].t;
    const prixPeriodeEnBase = async (id) => (await sql.query('SELECT "prixPeriodeHt"::text AS p FROM "ContratRecurrentLigne" WHERE "id" = $1', [id])).rows[0].p;
    const remisesEnBase = async () => (await sql.query(`SELECT "tauxRemiseTrimestrielle"::text AS t, "tauxRemiseSemestrielle"::text AS s, "tauxRemiseAnnuelle"::text AS a FROM "Parametres" WHERE "id" = 'singleton'`)).rows[0];
    const derniereEntreeAdministration = async () => (await prisma.journalAdministration.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 }))[0];
    // Les quatre chiffres d'une ligne de la fiche : prix mensuel de base, prix de la période, équivalent par mois, remise affichée.
    const chiffres = (l) => [l.prixMensuelBase, l.prixPeriode, l.equivalentMensuel, l.remiseAffichee];
    // Échéancier réduit à ce qui se compare : [début, fin, total HT, [[nom, base HT, remise HT, montant HT, régularisation]]].
    const resume = (e, noms) => e.periodes.map((p) => [p.debut, p.fin, p.totalHt, p.lignes.map((l) => [noms[l.ligneId] ?? l.designation, l.montantBaseHt, l.remiseHt, l.montantHt, l.regularisation])]);
    const insererLigne = (contratId, valeurs = {}) => {
      const ligne = {
        id: randomUUID(), contratRecurrentId: contratId, ordre: 50, designation: 'TEST Ligne SQL remises', nature: 'PRESTATION', quantite: '1.000', prixUnitaireHt: '100.00',
        periodePrix: 'MOIS', prixPeriodeHt: null, tauxTva: '20', dateDebut: '2027-01-01T00:00:00.000Z', dateFin: null, createdById: secours.id, ...valeurs,
      };
      const colonnes = Object.keys(ligne);
      return [`INSERT INTO "ContratRecurrentLigne" (${colonnes.map((c) => `"${c}"`).join(', ')}) VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')})`, colonnes.map((c) => ligne[c])];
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
      sql = new pg.Client({ connectionString: cible.toString() });
      await sql.connect();
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      session = connexion.body.token;
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      await ok(appeler('put', '/company', { raisonSociale: 'TEST Émetteur correctif des montants', siret: '45245245200052', adresse: '5 rue des Remises', codePostal: '14000', ville: 'Caen', fuseauHoraire: FUSEAU }));
      await ok(appeler('get', '/parametres'));
      comptes.AD = await creerCompte('ADMIN', 'AD');
      comptes['AD-COM'] = await creerCompte('ADMIN', 'AD-COM', { estCommercial: true });
      for (const [cle, role] of [['CT', 'CONDUCTEUR_TRAVAUX'], ['RESP', 'RESPONSABLE'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE'], ['TECH', 'TECHNICIEN'], ['COM', 'COMMERCIAL'], ['AT', 'ASSISTANTE_TECHNIQUE'], ['DIR', 'DIRECTEUR']]) {
        comptes[cle] = await creerCompte(role, cle);
      }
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
              await new Promise((r) => setTimeout(r, 500 * essaiDrop));
            }
          }
        }
      } finally {
        await administrationPg.end().catch(() => {});
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Modèle (règles 3, 1 et 7 du cadrage) : « vides par défaut (pas de valeur inventée) ».
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une migration absente ou annulée ; un taux par défaut inventé (3, 5 ou 10 %, ceux de l'exemple de Nelson) ; un
    // taux à une décimale (3,33 % deviendrait 3,3 %) ou entier ; un prix de période au millième ou à l'entier ; une colonne
    // obligatoire (le vide veut dire « sans remise » ou « suit la remise du contrat »).
    test('migration du correctif appliquée : trois taux de la société, taux du contrat et prix de période d’une ligne en décimal facultatif sans valeur par défaut ; réglages vides au départ', async () => {
      const { rows } = await sql.query(`SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name LIKE '20261205%\\_montants\\_contrats\\_recurrents'`);
      assert.equal(rows.length, 1, `migration du correctif enregistrée : ${JSON.stringify(rows)}`);
      assert.ok(rows[0].finished_at && !rows[0].rolled_back_at, 'migration terminée, sans retour arrière');
      const colonnes = (await sql.query(`SELECT table_name AS t, column_name AS c, data_type AS d, numeric_precision AS p, numeric_scale AS s, is_nullable AS n, column_default AS v
        FROM information_schema.columns WHERE table_schema = 'public' AND ((table_name = 'Parametres' AND column_name LIKE 'tauxRemise%')
          OR (table_name = 'ContratRecurrent' AND column_name = 'tauxRemise') OR (table_name = 'ContratRecurrentLigne' AND column_name = 'prixPeriodeHt'))
        ORDER BY table_name, column_name`)).rows;
      assert.deepEqual(colonnes.map((c) => [c.t, c.c, c.d, c.p, c.s, c.n, c.v]), [
        ['ContratRecurrent', 'tauxRemise', 'numeric', 5, 2, 'YES', null],
        ['ContratRecurrentLigne', 'prixPeriodeHt', 'numeric', 12, 2, 'YES', null],
        ['Parametres', 'tauxRemiseAnnuelle', 'numeric', 5, 2, 'YES', null],
        ['Parametres', 'tauxRemiseSemestrielle', 'numeric', 5, 2, 'YES', null],
        ['Parametres', 'tauxRemiseTrimestrielle', 'numeric', 5, 2, 'YES', null],
      ]);
      assert.deepEqual(await remisesEnBase(), { t: null, s: null, a: null }, 'réglages vides en base');
      const parametres = await ok(appeler('get', '/parametres'));
      assert.deepEqual(choisir(parametres, CLES_REMISES), REMISES_VIDES, 'réglages vides lus par l’API');
      assert.deepEqual(await ok(remises()), routeRemises(REMISES_VIDES), 'route des remises : trois taux vides');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Route des remises (règle 4 ; C5 du contrôle de cohérence ; choix par défaut de droits, confirmé par Nelson le 06-12-2026,
    // « 4. Confirme les deux ») : sous requireAuth et requireGestionContratsRecurrents, en session seulement, ne rend que les
    // trois taux.
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une route réservée à l'administration (requireAdmin : l'assistante technique, qui crée les contrats, ne lirait
    // pas les taux) ; une route qui rendrait tous les paramètres (marge, acompte, rentabilité, mode d'envoi) ; une route
    // masquée par /:id (404 « Contrat récurrent introuvable. ») ; des taux lus en texte (« 5.5 ») ; une lecture qui écrirait.
    test('route des remises : le super administrateur, l’administrateur, l’administrateur aussi commercial, le directeur et l’assistante technique lisent les trois taux de la société, et eux seuls, sans rien écrire', async () => {
      try {
        await ok(regler({ tauxRemiseTrimestrielle: '3', tauxRemiseSemestrielle: '5,5', tauxRemiseAnnuelle: 10 }));
        for (const [compte, auth] of ADMIS()) {
          const res = await sansEcriture(() => remises(auth), 200, undefined, `${compte} : lecture des remises`);
          assert.deepEqual(trie(Object.keys(res.body)), CLES_ROUTE_REMISES, `${compte} : trois taux de remise et le taux d’augmentation, seulement`);
          assert.deepEqual(res.body, routeRemises({ tauxRemiseTrimestrielle: 3, tauxRemiseSemestrielle: 5.5, tauxRemiseAnnuelle: 10 }), `${compte} : taux en nombres`);
        }
      } finally {
        await ok(regler(REMISES_VIDES));
      }
      assert.deepEqual(await ok(remises(comptes.AT.auth)), routeRemises(REMISES_VIDES), 'taux vidés relus par l’assistante technique');
    });

    // Écarte : une route ouverte à tout compte connecté (technicien, commercial, comptable…) ; un 404 au lieu du 403 ; une
    // route ouverte sans session, avec un jeton d'un autre secret ou avec une clé d'intégration portant tous les scopes ; une
    // route /api/v1 des remises.
    test('route des remises refusée 403 « Accès réservé à l’administration et à l’assistante technique. » aux sept autres types de compte ; 401 sans session, avec un jeton invalide ou une clé d’intégration ; aucune route /api/v1', async () => {
      for (const [compte, auth] of REFUSES()) await sansEcriture(() => remises(auth), 403, REFUS.garde, `${compte} : lecture des remises`);
      const { scopes } = await ok(appeler('get', '/admin/api-scopes'));
      const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST Clé remises ${suffixe()}`, scopes }), 201);
      assert.match(cle.apiKey, /^iris_/);
      await sansEcriture(() => remises(null), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => remises(entete(jwt.sign({ id: comptes.AD.id }, 'autre-secret'))), 401, REFUS.session, 'jeton d’un autre secret');
      await sansEcriture(() => remises(entete(cle.apiKey)), 401, REFUS.session, 'clé d’intégration');
      await sansEcriture(() => appeler('get', '/v1/contrats-recurrents/remises', undefined, entete(cle.apiKey)), 404, undefined, 'clé d’intégration sur /api/v1 : route absente');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Réglages de la société (règle 3) : PUT /api/parametres (administration), journalisés au journal d'administration.
    // ------------------------------------------------------------------------------------------------------------------

    // Montants (taux relus en texte décimal dans la base) : « 5,5 » → 5.50 (écarte une virgule refusée ou lue comme séparateur
    // de milliers, 55 ; un taux entier, 6 ou 5) ; « 99,99 » → 99.99, borne admise (écarte une borne à 99 ou un arrondi à 100) ;
    // 0 → 0.00 et non vide (écarte un zéro lu comme « aucune remise » effacée). Écarte aussi : un réglage non journalisé, ou
    // journalisé avec des champs non changés ; une entrée écrite pour un enregistrement sans changement ; un champ absent qui
    // effacerait les autres taux ; « vide » (null ou chaîne vide) refusé ou lu 0.
    test('réglage des trois remises par l’administration : valeurs exactes, journal d’administration (REGLAGES, PARAMETRES) des seuls champs changés, champ absent gardé, vidage par null ou chaîne vide, zéro distinct du vide', async () => {
      try {
        const journalAvant = await prisma.journalAdministration.count();
        const { res, tables } = await ecritureAdmise(() => regler({ tauxRemiseTrimestrielle: '3', tauxRemiseSemestrielle: '5,5', tauxRemiseAnnuelle: 10 }, comptes.AD.auth), 200, 'trois taux par AD');
        assert.deepEqual(tables, ['JournalAdministration', 'Parametres'], 'seuls les paramètres et leur journal sont écrits');
        assert.deepEqual(choisir(res.body, CLES_REMISES), { tauxRemiseTrimestrielle: 3, tauxRemiseSemestrielle: 5.5, tauxRemiseAnnuelle: 10 });
        assert.deepEqual(await remisesEnBase(), { t: '3.00', s: '5.50', a: '10.00' }, 'taux exacts en base');
        assert.equal(await prisma.journalAdministration.count(), journalAvant + 1, 'une entrée au journal d’administration');
        let entree = await derniereEntreeAdministration();
        assert.deepEqual(
          { domaine: entree.domaine, type: entree.type, action: entree.action, avant: entree.avant, apres: entree.apres, auteurId: entree.auteurId },
          { domaine: 'REGLAGES', type: 'PARAMETRES', action: 'MODIFICATION', avant: REMISES_VIDES, apres: { tauxRemiseTrimestrielle: 3, tauxRemiseSemestrielle: 5.5, tauxRemiseAnnuelle: 10 }, auteurId: comptes.AD.id },
        );
        // Mêmes valeurs, écrites autrement, par l'administrateur aussi commercial : aucune entrée.
        await ok(regler({ tauxRemiseTrimestrielle: 3, tauxRemiseSemestrielle: '5.50', tauxRemiseAnnuelle: '10,00' }, comptes['AD-COM'].auth));
        assert.equal(await prisma.journalAdministration.count(), journalAvant + 1, 'enregistrement sans changement : aucune entrée');
        // Un seul champ, par le directeur : les deux autres gardent leur valeur.
        const directeur = await ok(regler({ tauxRemiseAnnuelle: '99,99' }, comptes.DIR.auth));
        assert.deepEqual(choisir(directeur, CLES_REMISES), { tauxRemiseTrimestrielle: 3, tauxRemiseSemestrielle: 5.5, tauxRemiseAnnuelle: 99.99 });
        entree = await derniereEntreeAdministration();
        assert.deepEqual([entree.avant, entree.apres, entree.auteurId], [{ tauxRemiseAnnuelle: 10 }, { tauxRemiseAnnuelle: 99.99 }, comptes.DIR.id], 'seul le champ changé est journalisé');
        // Vidage (null et chaîne vide) et zéro, par le super administrateur.
        await ok(regler({ tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: '', tauxRemiseTrimestrielle: 0 }));
        assert.deepEqual(await remisesEnBase(), { t: '0.00', s: null, a: null }, 'zéro gardé, deux taux vidés');
        entree = await derniereEntreeAdministration();
        assert.deepEqual([entree.avant, entree.apres, entree.auteurId], [
          { tauxRemiseTrimestrielle: 3, tauxRemiseSemestrielle: 5.5, tauxRemiseAnnuelle: 99.99 }, { tauxRemiseTrimestrielle: 0, tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: null }, secours.id,
        ]);
        assert.deepEqual(await ok(remises(comptes.AT.auth)), routeRemises({ tauxRemiseTrimestrielle: 0, tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: null }), 'route des remises à jour');
      } finally {
        await ok(regler(REMISES_VIDES));
      }
    });

    // Écarte : un taux de 100 % (prix nul) ou plus accepté ; un taux négatif, à trois décimales (PostgreSQL arrondirait en
    // silence), textuel, booléen ou en notation scientifique accepté ; un refus partiel qui écrirait le champ valide envoyé avec
    // le champ invalide ; un réglage ouvert à l'assistante technique ou à un autre type (requireAdmin) ; une contrainte en base
    // absente ou trop stricte (99,99 et 0 admis).
    test('réglage des remises refusé sans écriture : 100 % ou plus, négatif, trois décimales, texte, booléen ou notation scientifique (400, message de la périodicité) ; assistante technique et sept autres types (403) ; contrainte Parametres_tauxRemise_check en base', async () => {
      const champs = [['tauxRemiseTrimestrielle', 'trimestrielle'], ['tauxRemiseSemestrielle', 'semestrielle'], ['tauxRemiseAnnuelle', 'annuelle']];
      for (const [champ, periodicite] of champs) {
        for (const valeur of [100, '100', '100,00', -1, '-0,01', '3,333', 'dix', true, '1e1']) {
          await sansEcriture(() => regler({ [champ]: valeur }), 400, REFUS.reglage(periodicite), `${champ} = ${JSON.stringify(valeur)}`);
        }
      }
      await sansEcriture(() => regler({ tauxRemiseTrimestrielle: 3, tauxRemiseAnnuelle: 100 }), 400, REFUS.reglage('annuelle'), 'un champ valide et un champ invalide : rien d’écrit');
      for (const [compte, auth] of [['AT', comptes.AT.auth], ...REFUSES()]) {
        await sansEcriture(() => regler({ tauxRemiseAnnuelle: 10 }, auth), 403, REFUS.administration, `${compte} : réglage des remises`);
      }
      for (const colonne of ['tauxRemiseTrimestrielle', 'tauxRemiseSemestrielle', 'tauxRemiseAnnuelle']) {
        for (const valeur of ['100', '-0.01', '999.99']) {
          refusParContrainte(await essai(`UPDATE "Parametres" SET "${colonne}" = ${valeur} WHERE "id" = 'singleton'`), 'Parametres_tauxRemise_check', `${colonne} = ${valeur}`);
        }
        for (const valeur of ['99.99', '0', 'NULL']) {
          assert.equal(await essai(`UPDATE "Parametres" SET "${colonne}" = ${valeur} WHERE "id" = 'singleton'`), null, `${colonne} = ${valeur} admis`);
        }
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Taux du contrat : préremplissage (règle 5), refus (règle 1), copie figée, modification (règle 6), CHECK en base.
    // ------------------------------------------------------------------------------------------------------------------

    // Taux de la société : 3 % au trimestre, 5,5 % au semestre, 10 % à l'année. Création par l'assistante technique (qui ne lit
    // pas les paramètres) sans la clé tauxRemise. Écarte : un préremplissage laissé à l'écran seul (le serveur garderait vide) ;
    // le taux d'une autre périodicité (le semestriel recevant 3 ou 10) ; un taux unique pour toutes ; une clé envoyée vide
    // (null ou chaîne vide) lue comme absente, donc remplacée par le taux de la société (N2 : « vide » veut dire « sans
    // remise ») ; zéro lu comme vide ; une valeur envoyée écrasée par celle de la société ; un taux posé sur un contrat non
    // remisable (mensuel, échu, maintenance) ; un taux de la société relu plus tard au lieu d'être copié (1 080,00 € attendu
    // pour la ligne à 100 € par mois du contrat annuel, 1 200,00 € sans remise).
    test('création : un abonnement remisable sans la clé tauxRemise reçoit le taux de la société pour sa périodicité ; vide envoyé = sans remise ; valeur envoyée gardée ; contrat non remisable sans taux ; taux de la société vidé = sans remise', async () => {
      const client = await creerClient('préremplissage');
      const at = comptes.AT.auth;
      try {
        await ok(regler({ tauxRemiseTrimestrielle: 3, tauxRemiseSemestrielle: '5,5', tauxRemiseAnnuelle: 10 }));
        const { res, nouvelles } = await ecritureAdmise(() => creer(client.id, { periodiciteFacturationMois: 3, lignes: [corpsLigne()] }, at), 201, 'trimestriel sans la clé');
        assert.equal(res.body.tauxRemise, 3, 'trimestriel : taux de la société');
        assert.equal(await tauxEnBase(res.body.id), '3.00');
        assert.equal(nouvelles.length, 1);
        assert.deepEqual([nouvelles[0].action, nouvelles[0].apres.tauxRemise], ['CREATION', 3], 'le taux prérempli est dans l’entrée de création');
        const semestriel = await creerRecurrent(client.id, { periodiciteFacturationMois: 6 }, at);
        assert.deepEqual([semestriel.tauxRemise, await tauxEnBase(semestriel.id)], [5.5, '5.50'], 'semestriel : taux de la société');
        const annuel = await creerRecurrent(client.id, { lignes: [corpsLigne()] }, at);
        assert.deepEqual([annuel.tauxRemise, await tauxEnBase(annuel.id)], [10, '10.00'], 'annuel : taux de la société');
        assert.deepEqual((await echeancier(annuel.id)).periodes.map((p) => p.totalHt), [1080, 1080], 'le taux prérempli s’applique à l’échéancier');
        for (const [quoi, extra, attendu] of [
          ['annuel, clé vide (null)', { tauxRemise: null }, null], ['annuel, clé vide (chaîne vide)', { tauxRemise: '' }, null], ['annuel, clé faite d’espaces', { tauxRemise: '   ' }, null],
          ['annuel, 7,25 envoyé', { tauxRemise: '7,25' }, 7.25], ['annuel, zéro envoyé', { tauxRemise: 0 }, 0], ['annuel, 99,99 envoyé', { tauxRemise: '99.99' }, 99.99],
          ['mensuel sans la clé', { periodiciteFacturationMois: 1 }, null], ['annuel échu sans la clé', { terme: 'ECHU' }, null], ['trimestriel échu sans la clé', { periodiciteFacturationMois: 3, terme: 'ECHU' }, null],
          ['maintenance annuelle à échoir sans la clé', { type: 'MAINTENANCE' }, null], ['maintenance trimestrielle à échoir sans la clé', { type: 'MAINTENANCE', periodiciteFacturationMois: 3 }, null],
          ['mensuel, clé vide', { periodiciteFacturationMois: 1, tauxRemise: null }, null], ['maintenance, clé vide', { type: 'MAINTENANCE', tauxRemise: '' }, null],
        ]) {
          const cree = await creerRecurrent(client.id, extra, at);
          assert.equal(cree.tauxRemise, attendu, quoi);
          assert.equal(await tauxEnBase(cree.id), attendu === null ? null : attendu.toFixed(2), `${quoi} : en base`);
        }
        await ok(regler({ tauxRemiseAnnuelle: null }));
        const sansReglage = await creerRecurrent(client.id, {}, at);
        assert.equal(sansReglage.tauxRemise, null, 'taux annuel de la société vidé : sans remise');
        assert.equal((await creerRecurrent(client.id, { periodiciteFacturationMois: 3 }, at)).tauxRemise, 3, 'le taux trimestriel reste');
      } finally {
        await ok(regler(REMISES_VIDES));
      }
      assert.equal((await creerRecurrent(client.id, { periodiciteFacturationMois: 3 }, at)).tauxRemise, null, 'réglages vides : sans remise');
    });

    // Écarte : une remise acceptée en mensuel, à terme échu ou sur un contrat de maintenance (« Aucune remise en mensuel. »,
    // « jamais à terme échu », « pas pour les contrats de maintenance ») ; zéro lu comme vide sur un contrat non remisable ; un
    // taux de 100 % ou plus, négatif, à trois décimales, textuel ou booléen accepté ; un refus qui créerait le contrat.
    test('création refusée (400, rien d’écrit) : remise envoyée sur un contrat non remisable (mensuel, échu, maintenance), zéro compris ; remise hors bornes ou mal écrite', async () => {
      const client = await creerClient('refus de remise');
      for (const [quoi, extra] of [
        ['mensuel', { periodiciteFacturationMois: 1, tauxRemise: '3' }], ['trimestriel échu', { periodiciteFacturationMois: 3, terme: 'ECHU', tauxRemise: '3' }],
        ['annuel échu', { terme: 'ECHU', tauxRemise: 10 }], ['maintenance annuelle', { type: 'MAINTENANCE', tauxRemise: '3' }],
        ['maintenance trimestrielle, zéro', { type: 'MAINTENANCE', periodiciteFacturationMois: 3, tauxRemise: 0 }], ['mensuel, zéro', { periodiciteFacturationMois: 1, tauxRemise: '0' }],
      ]) await sansEcriture(() => creer(client.id, extra, comptes.AT.auth), 400, REFUS.nonRemisable, quoi);
      for (const valeur of [100, '100', '100,5', -1, '-0,01', '3,333', 'trois', true, '1e1']) {
        await sansEcriture(() => creer(client.id, { tauxRemise: valeur }), 400, REFUS.tauxRemise, `annuel, remise ${JSON.stringify(valeur)}`);
      }
    });

    // Copie figée : le contrat garde le taux reçu à sa création. Ligne à 100 € par mois du 01-01-2027, deux années entières.
    // Écarte : un taux de la société relu à chaque calcul (20 % donnerait 960,00 €, un taux vidé 1 200,00 €) ; un contrat
    // réécrit par le réglage ; des prix affichés recalculés avec le nouveau réglage (equivalent 80,00 € ou 100,00 €).
    test('copie figée : un taux de la société changé ou vidé après la création ne change ni le taux du contrat, ni son échéancier, ni les prix affichés de sa fiche', async () => {
      const client = await creerClient('copie figée');
      try {
        await ok(regler({ tauxRemiseAnnuelle: 10 }));
        const contrat = await creerRecurrent(client.id, { lignes: [corpsLigne({ designation: 'TEST Abonnement 100' })] }, comptes.AT.auth);
        const noms = { [contrat.lignes[0].id]: 'L1' };
        const avant = await echeancier(contrat.id);
        assert.deepEqual(resume(avant, noms), [
          ['2027-01-01', '2027-12-31', 1080, [['L1', 1200, 120, 1080, false]]],
          ['2028-01-01', '2028-12-31', 1080, [['L1', 1200, 120, 1080, false]]],
        ]);
        assert.deepEqual(chiffres((await fiche(contrat.id)).lignes[0]), [100, 1080, 90, 10]);
        const enBase = JSON.stringify(await prisma.contratRecurrent.findUniqueOrThrow({ where: { id: contrat.id } }));
        for (const reglage of [20, null]) {
          await ok(regler({ tauxRemiseAnnuelle: reglage }));
          assert.equal(JSON.stringify(await prisma.contratRecurrent.findUniqueOrThrow({ where: { id: contrat.id } })), enBase, `réglage ${reglage} : contrat non réécrit`);
          assert.equal(await tauxEnBase(contrat.id), '10.00', `réglage ${reglage} : taux du contrat gardé`);
          assert.deepEqual(resume(await echeancier(contrat.id), noms), resume(avant, noms), `réglage ${reglage} : échéancier inchangé`);
          assert.deepEqual(chiffres((await fiche(contrat.id)).lignes[0]), [100, 1080, 90, 10], `réglage ${reglage} : prix affichés inchangés`);
        }
      } finally {
        await ok(regler(REMISES_VIDES));
      }
    });

    // Contrat annuel à 10 %, ligne L1 à 100 € par mois et ligne L2 au prix saisi de 1 000,00 € pour un prix mensuel de 100 €.
    // Montants : à 7,5 %, L1 vaut 1 110,00 € (écarte un taux figé à la création, 1 080,00 € ; un taux lu à l'entier, 8 % →
    // 1 104,00 €) et L2 garde 1 000,00 € (écarte un prix saisi recalculé par le taux, 1 110,00 €) ; vidé, L1 vaut 1 200,00 €.
    // Écarte aussi : une modification non journalisée ou sans son avant et son après ; une même valeur écrite autrement
    // (« 7.50 ») journalisée comme un changement ; un taux hors bornes accepté ; une remise posée sur un contrat non remisable.
    test('modification du taux du contrat par l’assistante technique : journalisée avec motif, échéancier et prix affichés recalculés, prix saisi inchangé ; même valeur 409 ; hors bornes ou contrat non remisable 400, rien d’écrit', async () => {
      const client = await creerClient('modification du taux');
      const at = comptes.AT.auth;
      const contrat = await creerRecurrent(client.id, {
        tauxRemise: '10', lignes: [corpsLigne({ designation: 'TEST L1' }), corpsLigne({ designation: 'TEST L2', prixPeriodeHt: '1000' })],
      });
      const [l1, l2] = contrat.lignes;
      const noms = { [l1.id]: 'L1', [l2.id]: 'L2' };
      assert.deepEqual(resume(await echeancier(contrat.id), noms)[0], ['2027-01-01', '2027-12-31', 2080, [['L1', 1200, 120, 1080, false], ['L2', 1200, 200, 1000, false]]]);
      const { res, tables, nouvelles } = await ecritureAdmise(() => modifier(contrat.id, { tauxRemise: '7,5', motif: 'TEST remise revue à 7,5 %' }, at), 200, 'taux à 7,5 %');
      assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], 'seuls le contrat et son journal sont écrits');
      assert.equal(res.body.tauxRemise, 7.5);
      assert.equal(await tauxEnBase(contrat.id), '7.50');
      assert.equal(nouvelles.length, 1);
      assert.deepEqual([nouvelles[0].action, nouvelles[0].avant.tauxRemise, nouvelles[0].apres.tauxRemise, nouvelles[0].motif, nouvelles[0].auteurId], ['MODIFICATION', 10, 7.5, 'TEST remise revue à 7,5 %', comptes.AT.id]);
      assert.deepEqual(resume(await echeancier(contrat.id), noms), [
        ['2027-01-01', '2027-12-31', 2110, [['L1', 1200, 90, 1110, false], ['L2', 1200, 200, 1000, false]]],
        ['2028-01-01', '2028-12-31', 2110, [['L1', 1200, 90, 1110, false], ['L2', 1200, 200, 1000, false]]],
      ]);
      const relue = await fiche(contrat.id);
      assert.deepEqual(relue.lignes.map(chiffres), [[100, 1110, 92.5, 7.5], [100, 1000, 83.33, 16.67]], 'prix affichés recalculés');
      await sansEcriture(() => modifier(contrat.id, { tauxRemise: '7.50', motif: 'TEST même taux écrit autrement' }, at), 409, REFUS.inchange, 'même taux');
      for (const valeur of ['100', -1, '7,555', 'sept']) await sansEcriture(() => modifier(contrat.id, { tauxRemise: valeur, motif: 'TEST taux invalide' }, at), 400, REFUS.tauxRemise, `taux ${JSON.stringify(valeur)}`);
      const vide = await ecritureAdmise(() => modifier(contrat.id, { tauxRemise: '', motif: 'TEST remise retirée' }, at), 200, 'taux vidé');
      assert.deepEqual([vide.res.body.tauxRemise, vide.nouvelles[0].avant.tauxRemise, vide.nouvelles[0].apres.tauxRemise], [null, 7.5, null]);
      assert.deepEqual(resume(await echeancier(contrat.id), noms)[1][3], [['L1', 1200, 0, 1200, false], ['L2', 1200, 200, 1000, false]], 'sans remise, L1 au prix de base');
      const mensuel = await creerRecurrent(client.id, { periodiciteFacturationMois: 1 });
      await sansEcriture(() => modifier(mensuel.id, { tauxRemise: '5', motif: 'TEST remise en mensuel' }, at), 400, REFUS.nonRemisable, 'remise sur un mensuel');
      await sansEcriture(() => modifier(mensuel.id, { tauxRemise: 0, motif: 'TEST remise nulle en mensuel' }, at), 400, REFUS.nonRemisable, 'zéro sur un mensuel');
      await sansEcriture(() => modifier(mensuel.id, { tauxRemise: null, motif: 'TEST remise vide en mensuel' }, at), 409, REFUS.inchange, 'vide sur un mensuel déjà sans remise');
    });

    // Lecture retenue du cadrage (règle 6, la plus restrictive) : le taux de la société ne préremplit que la création. Taux de la
    // société posés (3 %, 5,5 %, 10 %) pour prouver qu'ils ne remplissent pas une modification. Écarte : un changement de
    // périodicité qui garderait l'ancien taux en silence (10 % d'un annuel appliqué au semestre) ou prendrait celui de la
    // société sans le dire ; une remise gardée sur un contrat devenu mensuel ou échu (contrainte en base violée, 500) ; une
    // valeur non vide acceptée sur un contrat qui ne serait plus remisable ; une remise exigée d'un contrat de maintenance.
    // Montant : passé au semestre à 5 %, la ligne à 100 € par mois vaut 570,00 € (écarte l'ancien taux, 540,00 €, et celui de
    // la société, 567,00 €).
    test('changement de périodicité ou de terme d’un abonnement : remise exigée (400 sans la clé) s’il reste ou devient remisable, vidée s’il ne l’est plus (valeur refusée) ; contrat de maintenance sans remise', async () => {
      const client = await creerClient('changement de périodicité');
      const motif = 'TEST changement des options de facturation';
      try {
        await ok(regler({ tauxRemiseTrimestrielle: 3, tauxRemiseSemestrielle: '5,5', tauxRemiseAnnuelle: 10 }));
        const annuel = await creerRecurrent(client.id, { tauxRemise: '10', lignes: [corpsLigne({ designation: 'TEST L1' })] });
        await sansEcriture(() => modifier(annuel.id, { periodiciteFacturationMois: 6, motif }), 400, REFUS.remiseExigee, 'annuel → semestriel sans la clé');
        const semestre = await ok(modifier(annuel.id, { periodiciteFacturationMois: 6, tauxRemise: '5', motif }));
        assert.deepEqual([semestre.periodiciteFacturationMois, semestre.tauxRemise], [6, 5]);
        assert.deepEqual((await echeancier(annuel.id)).periodes.slice(0, 2).map((p) => p.lignes.map((l) => [l.montantBaseHt, l.remiseHt, l.montantHt])), [[[600, 30, 570]], [[600, 30, 570]]]);
        const trimestre = await ok(modifier(annuel.id, { periodiciteFacturationMois: 3, tauxRemise: null, motif }));
        assert.deepEqual([trimestre.periodiciteFacturationMois, trimestre.tauxRemise], [3, null], 'vide envoyé : sans remise, et non le taux de la société');
        await sansEcriture(() => modifier(annuel.id, { periodiciteFacturationMois: 1, tauxRemise: '3', motif }), 400, REFUS.nonRemisable, 'trimestriel → mensuel avec une remise');
        const avecTaux = await ok(modifier(annuel.id, { tauxRemise: '3', motif }));
        assert.equal(avecTaux.tauxRemise, 3);
        const { res: mensuel, nouvelles } = await ecritureAdmise(() => modifier(annuel.id, { periodiciteFacturationMois: 1, motif }), 200, 'trimestriel → mensuel sans la clé');
        assert.deepEqual([mensuel.body.periodiciteFacturationMois, mensuel.body.tauxRemise, await tauxEnBase(annuel.id)], [1, null, null], 'remise vidée en passant au mensuel');
        assert.deepEqual([nouvelles[0].avant.tauxRemise, nouvelles[0].apres.tauxRemise], [3, null], 'vidage journalisé');
        await sansEcriture(() => modifier(annuel.id, { periodiciteFacturationMois: 12, motif }), 400, REFUS.remiseExigee, 'mensuel → annuel sans la clé (devient remisable)');
        assert.equal((await ok(modifier(annuel.id, { periodiciteFacturationMois: 12, tauxRemise: '10', motif }))).tauxRemise, 10, 'mensuel → annuel avec la clé');
        // Terme : à échoir → échu vide la remise ; échu → à échoir l'exige.
        await sansEcriture(() => modifier(annuel.id, { terme: 'ECHU', tauxRemise: '10', motif }), 400, REFUS.nonRemisable, 'passage à échu avec une remise');
        const echu = await ok(modifier(annuel.id, { terme: 'ECHU', motif }));
        assert.deepEqual([echu.terme, echu.tauxRemise], ['ECHU', null], 'remise vidée à terme échu');
        await sansEcriture(() => modifier(annuel.id, { terme: 'A_ECHOIR', motif }), 400, REFUS.remiseExigee, 'échu → à échoir sans la clé');
        assert.equal((await ok(modifier(annuel.id, { terme: 'A_ECHOIR', tauxRemise: '', motif }))).tauxRemise, null, 'échu → à échoir, sans remise');
        // Maintenance : aucune remise, ni exigée ni admise.
        const maintenance = await creerRecurrent(client.id, { type: 'MAINTENANCE' });
        const maintenanceTrimestre = await ok(modifier(maintenance.id, { periodiciteFacturationMois: 3, motif }));
        assert.deepEqual([maintenanceTrimestre.periodiciteFacturationMois, maintenanceTrimestre.tauxRemise], [3, null], 'maintenance : périodicité changée sans remise');
        await sansEcriture(() => modifier(maintenance.id, { tauxRemise: '5', motif }), 400, REFUS.nonRemisable, 'remise sur une maintenance');
        await sansEcriture(() => modifier(maintenance.id, { periodiciteFacturationMois: 12, tauxRemise: '5', motif }), 400, REFUS.nonRemisable, 'maintenance annuelle avec une remise');
      } finally {
        await ok(regler(REMISES_VIDES));
      }
    });

    // Écarte : une contrainte absente ou mal bornée qui laisserait une écriture hors de l'API poser une remise de 100 % ou
    // négative, ou une remise sur un contrat mensuel, échu ou de maintenance, ou garder la remise d'un contrat passé au mensuel
    // ou à échu ; une contrainte trop stricte (0 et 99,99 refusés sur un contrat remisable).
    test('base : ContratRecurrent_tauxRemise_check (0 ≤ taux < 100) et ContratRecurrent_tauxRemise_remisable_check (abonnement à échoir trimestriel, semestriel ou annuel seulement), sous leur nom', async () => {
      const client = await creerClient('CHECK du taux');
      const remisable = await creerRecurrent(client.id, { tauxRemise: '10' });
      for (const valeur of ['100', '-0.01', '999.99']) {
        refusParContrainte(await essai('UPDATE "ContratRecurrent" SET "tauxRemise" = $2 WHERE "id" = $1', [remisable.id, valeur]), 'ContratRecurrent_tauxRemise_check', `taux ${valeur}`);
      }
      for (const valeur of ['99.99', '0', null]) {
        assert.equal(await essai('UPDATE "ContratRecurrent" SET "tauxRemise" = $2 WHERE "id" = $1', [remisable.id, valeur]), null, `taux ${valeur} admis`);
      }
      for (const periodicite of [3, 6]) {
        assert.equal(await essai('UPDATE "ContratRecurrent" SET "periodiciteFacturationMois" = $2 WHERE "id" = $1', [remisable.id, periodicite]), null, `passage à ${periodicite} mois avec la remise admis`);
      }
      refusParContrainte(await essai('UPDATE "ContratRecurrent" SET "periodiciteFacturationMois" = 1 WHERE "id" = $1', [remisable.id]), 'ContratRecurrent_tauxRemise_remisable_check', 'passage au mensuel avec la remise');
      refusParContrainte(await essai(`UPDATE "ContratRecurrent" SET "terme" = 'ECHU' WHERE "id" = $1`, [remisable.id]), 'ContratRecurrent_tauxRemise_remisable_check', 'passage à échu avec la remise');
      for (const [quoi, extra] of [['mensuel', { periodiciteFacturationMois: 1 }], ['échu', { terme: 'ECHU' }], ['maintenance', { type: 'MAINTENANCE' }]]) {
        const contrat = await creerRecurrent(client.id, extra);
        for (const valeur of ['5', '0']) {
          refusParContrainte(await essai('UPDATE "ContratRecurrent" SET "tauxRemise" = $2 WHERE "id" = $1', [contrat.id, valeur]), 'ContratRecurrent_tauxRemise_remisable_check', `${quoi}, taux ${valeur}`);
        }
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Lignes : « par an » refusé sur un abonnement (règle 1), prix de période saisi (règle 7), R1 (règle 6).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : un refus limité aux contrats remisables (abonnement mensuel ou échu acceptant « par an ») ; un refus à l'écran
    // seul ; un refus à l'ajout seul (la création avec lignes passerait) ; un refus qui écrirait le contrat ; un refus étendu à
    // la maintenance (« Le prix reste saisi par mois ou par an ») ; une garde en base absente ou trop large.
    test('prix « par an » refusé sur une ligne d’abonnement, à la création et à l’ajout, quelle que soit la périodicité ou le terme (400, rien d’écrit), et par la base à l’insertion ; admis en maintenance', async () => {
      const client = await creerClient('par an');
      const at = comptes.AT.auth;
      for (const [quoi, extra] of [
        ['mensuel', { periodiciteFacturationMois: 1 }], ['trimestriel', { periodiciteFacturationMois: 3 }], ['semestriel', { periodiciteFacturationMois: 6 }],
        ['annuel', {}], ['trimestriel échu', { periodiciteFacturationMois: 3, terme: 'ECHU' }], ['annuel échu', { terme: 'ECHU' }],
      ]) {
        await sansEcriture(() => creer(client.id, { ...extra, lignes: [corpsLigne({ periodePrix: 'AN', prixUnitaireHt: '1200' })] }, at), 400, REFUS.abonnementMensuel, `${quoi} : création avec une ligne par an`);
        const contrat = await creerRecurrent(client.id, extra, at);
        await sansEcriture(() => ajouterLigne(contrat.id, corpsLigne({ periodePrix: 'AN', prixUnitaireHt: '1200' }), at), 400, REFUS.abonnementMensuel, `${quoi} : ajout d’une ligne par an`);
        refusParDeclencheur(await essai(...insererLigne(contrat.id, { periodePrix: 'AN' })), BASE.abonnementMensuel, `${quoi} : insertion SQL par an`);
        assert.equal(await essai(...insererLigne(contrat.id)), null, `${quoi} : insertion SQL par mois admise`);
      }
      for (const periodicite of [1, 3, 12]) {
        const maintenance = await creerRecurrent(client.id, { type: 'MAINTENANCE', periodiciteFacturationMois: periodicite }, at);
        const ligne = await nouvelleLigne(maintenance.id, { periodePrix: 'AN', prixUnitaireHt: '1200' }, at);
        assert.equal(ligne.periodePrix, 'AN', `maintenance ${periodicite} mois : ligne par an admise`);
        assert.equal(await essai(...insererLigne(maintenance.id, { periodePrix: 'AN' })), null, `maintenance ${periodicite} mois : insertion SQL par an admise`);
      }
      const avecLignes = await creerRecurrent(client.id, { type: 'MAINTENANCE', periodiciteFacturationMois: 1, lignes: [corpsLigne({ periodePrix: 'AN', prixUnitaireHt: '1200' })] }, at);
      assert.equal(avecLignes.lignes[0].periodePrix, 'AN', 'maintenance : création avec une ligne par an');
    });

    // Contrat trimestriel à 10 %, prix mensuel 100 € : borne 300,00 € par unité (prix mensuel × 3 mois, Q3 option A).
    // Montants : 280 € admis (écarte une borne au prix remisé, 270,00 €) ; 300 € admis et 300,01 € refusé (écarte une borne
    // exclusive, ou arrondie à l'euro) ; avec 3 unités, 301 € refusé (écarte une borne sur quantité × prix mensuel × mois,
    // 900,00 € : le prix saisi est celui d'une unité, Q9) ; 0 admis (prix nul) ; au semestre à 20,01 € par mois, 120,06 € admis
    // et 120,07 € refusé (écarte une borne à 120,00 € ou à 120,10 €). Écarte aussi : un prix saisi accepté sur un contrat non
    // remisable (mensuel, échu, maintenance), zéro compris ; un prix négatif, au millième, textuel ou en notation scientifique ;
    // « vide » refusé ; un prix saisi non journalisé ; un refus qui écrirait.
    test('prix de la période saisi à la main : admis sur un contrat remisable entre 0 et le prix mensuel × le nombre de mois, pour une unité, et journalisé ; refusé au-delà, hors contrat remisable ou mal écrit (400, rien d’écrit)', async () => {
      const client = await creerClient('prix saisi');
      const at = comptes.AT.auth;
      const trimestriel = await creerRecurrent(client.id, { periodiciteFacturationMois: 3, tauxRemise: '10' }, at);
      const { res, tables, nouvelles } = await ecritureAdmise(() => ajouterLigne(trimestriel.id, corpsLigne({ prixPeriodeHt: '250' }), at), 201, 'prix saisi 250 €');
      assert.deepEqual(tables, ['ContratRecurrentLigne', 'JournalSaisieChantier']);
      assert.equal(res.body.prixPeriodeHt, 250);
      assert.equal(await prixPeriodeEnBase(res.body.id), '250.00');
      assert.deepEqual([nouvelles[0].action, nouvelles[0].apres.prixPeriodeHt, nouvelles[0].auteurId], ['AJOUT_LIGNE', 250, comptes.AT.id], 'prix saisi journalisé');
      for (const [quoi, extra, base] of [
        ['au-dessus du prix remisé', { prixPeriodeHt: '280' }, '280.00'], ['à la borne', { prixPeriodeHt: '300,00' }, '300.00'], ['nul', { prixPeriodeHt: 0 }, '0.00'],
        ['trois unités à la borne d’une unité', { quantite: '3', prixPeriodeHt: '300' }, '300.00'], ['au centime', { prixPeriodeHt: '291,01' }, '291.01'],
        ['vide (chaîne)', { prixPeriodeHt: '' }, null], ['vide (null)', { prixPeriodeHt: null }, null],
      ]) {
        const ligne = await nouvelleLigne(trimestriel.id, extra, at);
        assert.equal(await prixPeriodeEnBase(ligne.id), base, quoi);
      }
      await sansEcriture(() => ajouterLigne(trimestriel.id, corpsLigne({ prixPeriodeHt: '300,01' }), at), 400, REFUS.prixPeriodeBorne('300,00', 3), 'au-dessus de la borne');
      await sansEcriture(() => ajouterLigne(trimestriel.id, corpsLigne({ quantite: '3', prixPeriodeHt: '301' }), at), 400, REFUS.prixPeriodeBorne('300,00', 3), 'trois unités : borne d’une unité');
      for (const valeur of ['-1', -0.01, '12,345', 'deux cents', '1e2', true]) {
        await sansEcriture(() => ajouterLigne(trimestriel.id, corpsLigne({ prixPeriodeHt: valeur }), at), 400, REFUS.prixPeriodeFormat, `prix saisi ${JSON.stringify(valeur)}`);
      }
      const semestriel = await creerRecurrent(client.id, { periodiciteFacturationMois: 6 }, at);
      assert.equal(await prixPeriodeEnBase((await nouvelleLigne(semestriel.id, { prixUnitaireHt: '20,01', prixPeriodeHt: '120,06' }, at)).id), '120.06', 'semestriel : borne admise (sans remise du contrat)');
      await sansEcriture(() => ajouterLigne(semestriel.id, corpsLigne({ prixUnitaireHt: '20,01', prixPeriodeHt: '120,07' }), at), 400, REFUS.prixPeriodeBorne('120,06', 6), 'semestriel : au-dessus de la borne');
      for (const [quoi, extra] of [
        ['abonnement mensuel', { periodiciteFacturationMois: 1 }], ['abonnement trimestriel échu', { periodiciteFacturationMois: 3, terme: 'ECHU' }],
        ['abonnement annuel échu', { terme: 'ECHU' }], ['maintenance trimestrielle', { type: 'MAINTENANCE', periodiciteFacturationMois: 3 }],
      ]) {
        const contrat = await creerRecurrent(client.id, extra, at);
        for (const prix of ['10', '0']) {
          await sansEcriture(() => ajouterLigne(contrat.id, corpsLigne({ prixPeriodeHt: prix }), at), 400, REFUS.prixPeriodeNonRemisable, `${quoi} : ajout au prix saisi ${prix}`);
        }
        await sansEcriture(() => creer(client.id, { ...extra, lignes: [corpsLigne({ prixPeriodeHt: '10' })] }, at), 400, REFUS.prixPeriodeNonRemisable, `${quoi} : création au prix saisi`);
      }
      const cree = await creerRecurrent(client.id, { tauxRemise: '10', lignes: [corpsLigne({ prixPeriodeHt: '1000' })] }, at);
      assert.deepEqual([cree.lignes[0].prixPeriodeHt, await prixPeriodeEnBase(cree.lignes[0].id)], [1000, '1000.00'], 'création d’un annuel avec un prix saisi');
      await sansEcriture(() => creer(client.id, { lignes: [corpsLigne({ prixPeriodeHt: '1200,01' })] }, at), 400, REFUS.prixPeriodeBorne('1 200,00', 12), 'création : au-dessus de la borne annuelle');
    });

    // Écarte : une garde en base absente, qui laisserait une écriture hors de l'API poser un prix saisi sur un contrat non
    // remisable ou au-dessus de la borne (prix mensuel × mois, par unité : trois unités à 300,00 € admises), ou un prix négatif ;
    // un prix saisi réécrit après coup (posé, changé ou retiré) ; une garde trop stricte (borne et zéro refusés).
    test('base : prix de période saisi refusé à l’insertion hors contrat remisable ou au-dessus de la borne, négatif (ContratRecurrentLigne_prixPeriode_check) ; figé comme le reste de la ligne', async () => {
      const client = await creerClient('prix saisi SQL');
      const trimestriel = await creerRecurrent(client.id, { periodiciteFacturationMois: 3, tauxRemise: '10' });
      for (const valeurs of [{ prixPeriodeHt: '300.00' }, { prixPeriodeHt: '0' }, { quantite: '3.000', prixPeriodeHt: '300.00' }, { prixPeriodeHt: '270.00' }]) {
        assert.equal(await essai(...insererLigne(trimestriel.id, valeurs)), null, `admis ${JSON.stringify(valeurs)}`);
      }
      refusParDeclencheur(await essai(...insererLigne(trimestriel.id, { prixPeriodeHt: '300.01' })), BASE.prixPeriodeBorne, 'au-dessus de la borne');
      refusParDeclencheur(await essai(...insererLigne(trimestriel.id, { quantite: '3.000', prixPeriodeHt: '300.01' })), BASE.prixPeriodeBorne, 'trois unités au-dessus de la borne d’une unité');
      refusParContrainte(await essai(...insererLigne(trimestriel.id, { prixPeriodeHt: '-0.01' })), 'ContratRecurrentLigne_prixPeriode_check', 'prix saisi négatif');
      for (const [quoi, extra] of [['mensuel', { periodiciteFacturationMois: 1 }], ['échu', { periodiciteFacturationMois: 3, terme: 'ECHU' }], ['maintenance', { type: 'MAINTENANCE', periodiciteFacturationMois: 3 }]]) {
        const contrat = await creerRecurrent(client.id, extra);
        refusParDeclencheur(await essai(...insererLigne(contrat.id, { prixPeriodeHt: '10.00' })), BASE.prixPeriodeNonRemisable, `${quoi} : prix saisi en SQL`);
      }
      const sansPrix = await nouvelleLigne(trimestriel.id);
      const avecPrix = await nouvelleLigne(trimestriel.id, { prixPeriodeHt: '250' });
      refusParDeclencheur(await essai('UPDATE "ContratRecurrentLigne" SET "prixPeriodeHt" = 250 WHERE "id" = $1', [sansPrix.id]), BASE.reecrite, 'prix saisi posé après coup');
      refusParDeclencheur(await essai('UPDATE "ContratRecurrentLigne" SET "prixPeriodeHt" = 260 WHERE "id" = $1', [avecPrix.id]), BASE.reecrite, 'prix saisi changé');
      refusParDeclencheur(await essai('UPDATE "ContratRecurrentLigne" SET "prixPeriodeHt" = NULL WHERE "id" = $1', [avecPrix.id]), BASE.reecrite, 'prix saisi retiré');
    });

    // R1 (règle 6 ; choix par défaut, confirmé par Nelson le 06-12-2026, « 4. Confirme les deux ») : l'échéancier recalcule
    // toutes les périodes depuis le début du contrat ; un prix saisi pour une périodicité serait appliqué à une autre. Écarte :
    // un changement admis avec une ligne au prix saisi (ouverte ou close) ; une ligne retirée sans aucun jour couvert qui
    // bloquerait encore ; une garde limitée à l'API ; une garde trop large qui bloquerait le libellé ou le taux.
    test('R1 : périodicité et terme refusés (409, rien d’écrit) tant qu’une ligne non retirée porte un prix saisi, close comprise ; libellé et taux modifiables ; admis après le retrait de la ligne ; même garde en base', async () => {
      const client = await creerClient('R1');
      const motif = 'TEST changement refusé par R1';
      const ouvert = await creerRecurrent(client.id, { tauxRemise: '10', lignes: [corpsLigne({ prixPeriodeHt: '1000' }), corpsLigne()] });
      for (const [quoi, corps] of [
        ['annuel → semestriel', { periodiciteFacturationMois: 6, tauxRemise: '5' }], ['annuel → trimestriel sans remise', { periodiciteFacturationMois: 3, tauxRemise: null }],
        ['annuel → mensuel', { periodiciteFacturationMois: 1 }], ['à échoir → échu', { terme: 'ECHU' }],
      ]) await sansEcriture(() => modifier(ouvert.id, { ...corps, motif }, comptes.AT.auth), 409, REFUS.prixSaisi, `ligne ouverte au prix saisi : ${quoi}`);
      assert.equal((await ok(modifier(ouvert.id, { tauxRemise: '5', motif: 'TEST taux changé malgré le prix saisi' }))).tauxRemise, 5, 'le taux reste modifiable');
      assert.match((await ok(modifier(ouvert.id, { libelle: `TEST Libellé R1 ${suffixe()}`, motif: 'TEST libellé changé' }))).libelle, /^TEST Libellé R1/, 'le libellé reste modifiable');
      refusParDeclencheur(await essai('UPDATE "ContratRecurrent" SET "periodiciteFacturationMois" = 6 WHERE "id" = $1', [ouvert.id]), BASE.prixSaisi, 'SQL : périodicité');
      refusParDeclencheur(await essai(`UPDATE "ContratRecurrent" SET "terme" = 'ECHU', "tauxRemise" = NULL WHERE "id" = $1`, [ouvert.id]), BASE.prixSaisi, 'SQL : terme');
      // Ligne close (un jour couvert) : compte encore.
      const close = await creerRecurrent(client.id, { tauxRemise: '10' });
      const ligneClose = await nouvelleLigne(close.id, { dateDebut: '01-02-2027', prixPeriodeHt: '1000' });
      await fermerLigne(close.id, ligneClose.id, '01-02-2027');
      await sansEcriture(() => modifier(close.id, { periodiciteFacturationMois: 6, tauxRemise: '5', motif }), 409, REFUS.prixSaisi, 'ligne close au prix saisi');
      refusParDeclencheur(await essai('UPDATE "ContratRecurrent" SET "periodiciteFacturationMois" = 6 WHERE "id" = $1', [close.id]), BASE.prixSaisi, 'SQL : ligne close');
      // Ligne retirée (date de fin la veille de son début) : ne compte plus.
      const retire = await creerRecurrent(client.id, { tauxRemise: '10' });
      const ligneRetiree = await nouvelleLigne(retire.id, { dateDebut: '01-02-2027', prixPeriodeHt: '1000' });
      await fermerLigne(retire.id, ligneRetiree.id, '31-01-2027');
      assert.equal(await essai('UPDATE "ContratRecurrent" SET "periodiciteFacturationMois" = 3 WHERE "id" = $1', [retire.id]), null, 'SQL : ligne retirée, changement admis');
      const change = await ok(modifier(retire.id, { periodiciteFacturationMois: 6, tauxRemise: '5', motif: 'TEST changement après retrait de la ligne' }));
      assert.deepEqual([change.periodiciteFacturationMois, change.tauxRemise], [6, 5], 'ligne retirée : changement admis');
      const sansPrix = await creerRecurrent(client.id, { tauxRemise: '10', lignes: [corpsLigne()] });
      assert.equal((await ok(modifier(sansPrix.id, { terme: 'ECHU', motif: 'TEST passage à échu sans prix saisi' }))).terme, 'ECHU', 'sans prix saisi : changement admis');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Lectures : quatre chiffres de la fiche (règle 8), échéancier remisé par l'API (règle 1), règle 9.
    // ------------------------------------------------------------------------------------------------------------------

    // Une ligne par contrat. Montants (écartés par chaque attendu) :
    //  - 100 € par mois, 3 / 5 / 10 % : 291,00 / 570,00 / 1 080,00 €, équivalents 97,00 / 95,00 / 90,00 € (exemple de Nelson) ;
    //    mensuel 100 / 100 / 100 / 0 (écarte une remise en mensuel, et une remise affichée vide sur une base non nulle) ;
    //  - prix saisi 1 000 € à l'année : équivalent 83,33 € (écarte 83,34), remise affichée 16,67 % (exemple de Nelson ; écarte
    //    une troncature, 16,66 %, et le taux du contrat affiché tel quel, 10 %) ;
    //  - trimestriel échu : 300,00 €, remise 0 (écarte une remise à terme échu, 291,00 €) ;
    //  - 2,125 × 29,95 € au semestre à 3,33 % : prix de base 63,64 €, période 369,15 € (écarte deux arrondis, 63,64 × 6 × 0,9667
    //    = 369,12 €), équivalent 61,53 € = 369,15 / 6 arrondi demi au-dessus (écarte l'arrondi au pair, 61,52 €, et le prix
    //    mensuel remisé, 63,64375 × 0,9667 → 61,52 €), remise affichée 3,33 % ;
    //  - 0,33 € au trimestre à 3 % : période 0,96 €, remise affichée 3,03 % (recalculée : écarte le taux du contrat, 3 %) ;
    //  - prix mensuel nul : 0 / 0 / 0, remise affichée vide (écarte une division par zéro, 500, NaN ou 100 %) ;
    //  - 2,333 unités à 20 € par mois, prix saisi 200 € par unité à l'année : base 46,66 €, période 466,60 € (écarte un prix
    //    saisi non multiplié par la quantité, 200,00 €), équivalent 38,88 €, remise affichée 16,67 % (sur 559,92 €) ;
    //  - 1,5 × 29,95 € par mois (44,925 €) à l'année à 10 % : prix mensuel de base au centime, demi au-dessus, 44,93 € (écarte la
    //    troncature, 44,92 €, que les autres cas ne distinguent pas : mutant joué le 05-12-2026), période 485,19 € (écarte
    //    l'arrondi par mois, 40,43 × 12 = 485,16 €), équivalent 40,43 €, remise 10 % ; à 5 %, 512,145 € exactement → 512,15 €
    //    (écarte l'arrondi au pair, 512,14 €), équivalent 42,68 €, remise 5 % (mêmes valeurs que le parcours E2E des remises).
    // Ligne de maintenance : aucun des quatre chiffres (règle 8 : « pour chaque ligne d'abonnement »).
    test('fiche : prix mensuel de base, prix de la période, équivalent par mois et remise affichée de chaque ligne d’abonnement, calculés par le serveur, égaux compris ; rien pour une ligne de maintenance', async () => {
      const client = await creerClient('fiche');
      const cas = [
        ['mensuel', { periodiciteFacturationMois: 1 }, {}, [100, 100, 100, 0]],
        ['trimestriel 3 %', { periodiciteFacturationMois: 3, tauxRemise: '3' }, {}, [100, 291, 97, 3]],
        ['semestriel 5 %', { periodiciteFacturationMois: 6, tauxRemise: '5' }, {}, [100, 570, 95, 5]],
        ['annuel 10 %', { tauxRemise: '10' }, {}, [100, 1080, 90, 10]],
        ['annuel, prix saisi 1 000 €', { tauxRemise: '10' }, { prixPeriodeHt: '1000' }, [100, 1000, 83.33, 16.67]],
        ['trimestriel échu', { periodiciteFacturationMois: 3, terme: 'ECHU' }, {}, [100, 300, 100, 0]],
        ['2,125 × 29,95 € au semestre à 3,33 %', { periodiciteFacturationMois: 6, tauxRemise: '3,33' }, { quantite: '2,125', prixUnitaireHt: '29,95' }, [63.64, 369.15, 61.53, 3.33]],
        ['0,33 € au trimestre à 3 %', { periodiciteFacturationMois: 3, tauxRemise: '3' }, { prixUnitaireHt: '0,33' }, [0.33, 0.96, 0.32, 3.03]],
        ['prix mensuel nul', { periodiciteFacturationMois: 3, tauxRemise: '3' }, { prixUnitaireHt: '0' }, [0, 0, 0, null]],
        ['2,333 × 20 €, prix saisi 200 € par unité à l’année', { tauxRemise: '10' }, { quantite: '2,333', prixUnitaireHt: '20', prixPeriodeHt: '200' }, [46.66, 466.6, 38.88, 16.67]],
        ['1,5 × 29,95 € à l’année à 10 %', { tauxRemise: '10' }, { quantite: '1,5', prixUnitaireHt: '29,95' }, [44.93, 485.19, 40.43, 10]],
        ['1,5 × 29,95 € à l’année à 5 %', { tauxRemise: '5' }, { quantite: '1,5', prixUnitaireHt: '29,95' }, [44.93, 512.15, 42.68, 5]],
      ];
      for (const [quoi, contrat, ligne, attendu] of cas) {
        const cree = await creerRecurrent(client.id, { ...contrat, lignes: [corpsLigne(ligne)] });
        const lue = await fiche(cree.id);
        assert.deepEqual(chiffres(lue.lignes[0]), attendu, `${quoi} : fiche lue par l’assistante technique`);
        assert.deepEqual(chiffres((await fiche(cree.id, comptes.DIR.auth)).lignes[0]), attendu, `${quoi} : fiche lue par le directeur`);
      }
      const maintenance = await creerRecurrent(client.id, { type: 'MAINTENANCE', periodiciteFacturationMois: 3, lignes: [corpsLigne(), corpsLigne({ periodePrix: 'AN', prixUnitaireHt: '1200' })] });
      for (const l of (await fiche(maintenance.id)).lignes) {
        assert.ok(chiffres(l).every((v) => v === undefined || v === null), `maintenance, ligne ${l.periodePrix} : aucun chiffre d’abonnement (${JSON.stringify(chiffres(l))})`);
      }
    });

    // Abonnement annuel à 10 %, du 01-01-2027 au 31-12-2028 (24 mois sans reconduction) :
    //  - L1 : 100 € par mois du 01-01-2027 → 1 080,00 € (base 1 200,00 €, remise 120,00 €) chaque année ;
    //  - L2 : 2,333 unités à 20 € par mois, prix saisi 200 € par unité → 466,60 € (base 559,92 €, remise 93,32 €) ;
    //  - L3 : 100 € par mois ajoutée le 10-04-2027 (cas 6 du tableau, Q7 option A) → 783,00 € en 2027 (base 870,00 €, remise
    //    87,00 € ; F = 21/30 + 8 mois), puis 1 080,00 € en 2028.
    // Écarte : une route qui ne passerait pas le taux du contrat au calcul (1 200,00 € et 870,00 €) ; un prix saisi ignoré par
    // l'échéancier (2,333 × 20 × 12 × 0,9 = 503,93 €) ou pris pour la ligne entière (200,00 €) ; une ligne ajoutée comptée au
    // jour sur l'année (100 × 12 × 0,9 × 266/365 = 787,07 €) ou sans remise au prorata (870,00 €) ; une remise appliquée à une
    // seule ligne ; une régularisation sur un abonnement.
    test('échéancier par l’API d’un abonnement annuel remisé : remise du contrat sur chaque ligne, prix saisi × quantité, ligne ajoutée en cours d’année au prorata remisé ; base et remise de chaque ligne, sans régularisation', async () => {
      const client = await creerClient('échéancier remisé');
      const contrat = await creerRecurrent(client.id, {
        tauxRemise: '10', lignes: [corpsLigne({ designation: 'TEST L1' }), corpsLigne({ designation: 'TEST L2', quantite: '2,333', prixUnitaireHt: '20', prixPeriodeHt: '200' })],
      }, comptes.AT.auth);
      const l3 = await nouvelleLigne(contrat.id, { designation: 'TEST L3', dateDebut: '10-04-2027' }, comptes.AT.auth);
      const noms = { [contrat.lignes[0].id]: 'L1', [contrat.lignes[1].id]: 'L2', [l3.id]: 'L3' };
      const e = await echeancier(contrat.id);
      assert.deepEqual([e.finEngagement, e.finFacturation, e.sansFinConnue], ['2028-12-31', '2028-12-31', false]);
      assert.deepEqual(resume(e, noms), [
        ['2027-01-01', '2027-12-31', 2329.6, [['L1', 1200, 120, 1080, false], ['L2', 559.92, 93.32, 466.6, false], ['L3', 870, 87, 783, false]]],
        ['2028-01-01', '2028-12-31', 2626.6, [['L1', 1200, 120, 1080, false], ['L2', 559.92, 93.32, 466.6, false], ['L3', 1200, 120, 1080, false]]],
      ]);
      assert.deepEqual(resume(await echeancier(contrat.id, comptes.DIR.auth), noms), resume(e, noms), 'même échéancier lu par le directeur');
    });

    // Règle 9 (données de test, N10) : une ligne « par an » d'un abonnement déjà en base, insérée ici sous un déclencheur
    // suspendu le temps d'une transaction, suit la règle de la maintenance à prix annuel, sans remise ni prix saisi. Abonnement
    // trimestriel à 10 %, 2027 entière : ligne « par an » de 1 000,01 € → 250,00 € × 3 puis 250,01 € (régularisation) ; ligne
    // à 100 € par mois → 270,00 € (base 300,00 €, remise 30,00 €). Écarte : une remise appliquée à la ligne « par an »
    // (225,00 €) ; l'année comptée au jour (1 000,01 × 90/365 = 246,58 €) ; un échéancier refusé (422 ou 500) à cause d'une
    // ligne « par an » d'abonnement ; une régularisation absente (250,00 € × 4 = 1 000,00 €, un centime perdu). Fiche (règle 8,
    // « pour chaque ligne d'abonnement » au prix mensuel ; règle 9) : la ligne « par an » n'a aucun des quatre chiffres (null),
    // la ligne mensuelle a les siens (100,00 / 270,00 / 90,00 / 10 %) ; écarte des chiffres calculés comme si le prix annuel était
    // mensuel (1 000,01 / 2 700,03 / 900,01 / 10 : mutant joué le 05-12-2026, que rien d'autre ne tuait).
    test('ligne « par an » d’un abonnement déjà en base (données de test) : échéancier selon la règle de la maintenance à prix annuel, sans remise, avec la régularisation de l’année entière', async () => {
      const client = await creerClient('règle 9');
      const contrat = await creerRecurrent(client.id, { periodiciteFacturationMois: 3, tauxRemise: '10', dureeEngagementMois: 12, lignes: [corpsLigne({ designation: 'TEST Mensuelle' })] });
      const idAncienne = randomUUID();
      await sql.query('BEGIN');
      try {
        await sql.query('ALTER TABLE "ContratRecurrentLigne" DISABLE TRIGGER ligne_contrat_recurrent_figee');
        await sql.query(...insererLigne(contrat.id, { id: idAncienne, ordre: 1, designation: 'TEST Ancienne par an', periodePrix: 'AN', prixUnitaireHt: '1000.01' }));
        await sql.query('ALTER TABLE "ContratRecurrentLigne" ENABLE TRIGGER ligne_contrat_recurrent_figee');
        await sql.query('COMMIT');
      } catch (erreur) {
        await sql.query('ROLLBACK');
        throw erreur;
      }
      const { rows } = await sql.query(`SELECT tgenabled FROM pg_trigger WHERE tgname = 'ligne_contrat_recurrent_figee'`);
      assert.deepEqual(rows, [{ tgenabled: 'O' }], 'déclencheur des lignes rétabli');
      const noms = { [contrat.lignes[0].id]: 'M', [idAncienne]: 'A' };
      const e = await echeancier(contrat.id);
      assert.deepEqual(resume(e, noms), [
        ['2027-01-01', '2027-03-31', 520, [['M', 300, 30, 270, false], ['A', 250, 0, 250, false]]],
        ['2027-04-01', '2027-06-30', 520, [['M', 300, 30, 270, false], ['A', 250, 0, 250, false]]],
        ['2027-07-01', '2027-09-30', 520, [['M', 300, 30, 270, false], ['A', 250, 0, 250, false]]],
        ['2027-10-01', '2027-12-31', 520.01, [['M', 300, 30, 270, false], ['A', 250.01, 0, 250.01, true]]],
      ]);
      const lignesFiche = Object.fromEntries((await fiche(contrat.id)).lignes.map((l) => [noms[l.id], chiffres(l)]));
      assert.deepEqual(lignesFiche, { M: [100, 270, 90, 10], A: [null, null, null, null] }, 'fiche : chiffres de la ligne mensuelle, aucun pour la ligne « par an »');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Montant négatif (règle 2, Q6 option B, retenue par Nelson le 06-12-2026, « Q6: B ») : refus d'une ligne à prix annuel, ou
    // d'un changement de périodicité, qui rendrait négative la régularisation d'une année entièrement couverte ; une dernière
    // période à 0,00 € reste admise (Q6-N, « je suis ta recommandation pour l'admettre » : 0,11 €, 0,22 €, 0,33 €, 0,44 €, 0,55 €
    // ou 0,66 € par an au mois, 0,03 € ou 0,06 € au trimestre, 0,01 € au semestre).
    // ------------------------------------------------------------------------------------------------------------------

    // Contrat de maintenance du 15-01-2027 avec reconduction tacite, ligne « par an » ouverte du 01-02-2027 : l'année 2028 est
    // entièrement couverte. Au mois, quinze prix annuels donnent une régularisation négative (0,10 € : onze mois à 0,01 €, le
    // douzième à −0,01 €) : 6 à 10, 18 à 21, 30 à 32, 42, 43 et 54 centimes ; leurs voisins (5, 11, 17, 22, 29, 33, 41, 44,
    // 53, 55 centimes) sont admis. Au trimestre, seul 0,02 € (0,01 × 3, puis −0,01 €) ; au semestre et à l'année, aucun.
    // Écarte : un seuil unique (refus de tout prix sous 0,55 €, qui refuserait 0,05 € et 0,11 €) ; un contrôle sur le prix
    // unitaire seul (2 × 0,05 € et 0,5 × 0,20 € passeraient) ; un même contrôle pour toutes les périodicités (0,10 € refusé au
    // trimestre, ou 0,02 € au mois) ; un refus à l'ajout seul (la création avec lignes passerait) ; un refus qui écrirait.
    test('Q6 : ligne de maintenance à prix annuel refusée (400, rien d’écrit) si la régularisation d’une année entière serait négative — quinze prix au mois, 0,02 € au trimestre, quantité comprise ; voisins et autres périodicités admis', async () => {
      const client = await creerClient('Q6 saisie');
      const at = comptes.AT.auth;
      const ligneAn = (prix, extra = {}) => corpsLigne({ periodePrix: 'AN', prixUnitaireHt: prix, dateDebut: '01-02-2027', ...extra });
      const centimes = (c) => `0,${String(c).padStart(2, '0')}`;
      const mensuel = await creerRecurrent(client.id, corpsMaintenance(1), at);
      for (const c of [6, 7, 8, 9, 10, 18, 19, 20, 21, 30, 31, 32, 42, 43, 54]) {
        await sansEcriture(() => ajouterLigne(mensuel.id, ligneAn(centimes(c)), at), 400, REFUS.regularisationNegative('mensuelle', centimes(c), '0,55'), `au mois, ${c} centimes par an`);
      }
      for (const c of [5, 11, 17, 22, 29, 33, 41, 44, 53, 55]) assert.equal((await nouvelleLigne(mensuel.id, { periodePrix: 'AN', prixUnitaireHt: centimes(c), dateDebut: '01-02-2027' }, at)).periodePrix, 'AN', `au mois, ${c} centimes par an admis`);
      await sansEcriture(() => ajouterLigne(mensuel.id, ligneAn('0,05', { quantite: '2' }), at), 400, REFUS.regularisationNegative('mensuelle', '0,10', '0,55'), 'au mois, 2 × 0,05 €');
      await sansEcriture(() => ajouterLigne(mensuel.id, ligneAn('0,20', { quantite: '0,5' }), at), 400, REFUS.regularisationNegative('mensuelle', '0,10', '0,55'), 'au mois, 0,5 × 0,20 €');
      await sansEcriture(() => creer(client.id, { ...corpsMaintenance(1), lignes: [ligneAn('0,10')] }, at), 400, REFUS.regularisationNegative('mensuelle', '0,10', '0,55'), 'création avec une ligne à 0,10 € par an au mois');
      const trimestriel = await creerRecurrent(client.id, corpsMaintenance(3), at);
      await sansEcriture(() => ajouterLigne(trimestriel.id, ligneAn('0,02'), at), 400, REFUS.regularisationNegative('trimestrielle', '0,02', '0,03'), 'au trimestre, 0,02 € par an');
      await sansEcriture(() => ajouterLigne(trimestriel.id, ligneAn('0,01', { quantite: '2' }), at), 400, REFUS.regularisationNegative('trimestrielle', '0,02', '0,03'), 'au trimestre, 2 × 0,01 €');
      for (const prix of ['0,01', '0,03', '0,10', '0,54']) await nouvelleLigne(trimestriel.id, { periodePrix: 'AN', prixUnitaireHt: prix, dateDebut: '01-02-2027' }, at);
      for (const periodicite of [6, 12]) {
        const contrat = await creerRecurrent(client.id, corpsMaintenance(periodicite), at);
        for (const prix of ['0,01', '0,02', '0,10']) await nouvelleLigne(contrat.id, { periodePrix: 'AN', prixUnitaireHt: prix, dateDebut: '01-02-2027' }, at);
      }
    });

    // Contrats de maintenance annuels du 15-01-2027 avec reconduction tacite, ligne « par an » ouverte du 01-02-2027 (2028
    // entièrement couverte). Écarte : un changement de périodicité qui créerait une régularisation négative (l'échéancier
    // refuserait ensuite de se calculer) ; un contrôle indépendant de la périodicité visée (0,10 € refusé au trimestre, 0,02 €
    // au mois) ; une ligne retirée sans aucun jour couvert qui bloquerait encore ; un refus qui écrirait.
    test('Q6 : changement de périodicité refusé (400, rien d’écrit) s’il rendrait négative la régularisation d’une ligne à prix annuel, selon la périodicité visée ; ligne retirée exceptée', async () => {
      const client = await creerClient('Q6 périodicité');
      const motif = 'TEST changement de périodicité';
      const dix = await creerRecurrent(client.id, corpsMaintenance(12));
      const designation = `TEST Q6 dix centimes ${suffixe()}`;
      await nouvelleLigne(dix.id, { designation, periodePrix: 'AN', prixUnitaireHt: '0,10', dateDebut: '01-02-2027' });
      const refusDix = `Ligne « ${designation} » : ${REFUS.regularisationNegative('mensuelle', '0,10', '0,55')}`;
      await sansEcriture(() => modifier(dix.id, { periodiciteFacturationMois: 1, motif }, comptes.AT.auth), 400, refusDix, '0,10 € : annuel → mensuel');
      assert.equal((await ok(modifier(dix.id, { periodiciteFacturationMois: 3, motif }))).periodiciteFacturationMois, 3, '0,10 € : annuel → trimestriel admis');
      await sansEcriture(() => modifier(dix.id, { periodiciteFacturationMois: 1, motif }), 400, refusDix, '0,10 € : trimestriel → mensuel');
      const deux = await creerRecurrent(client.id, corpsMaintenance(12));
      const designationDeux = `TEST Q6 deux centimes ${suffixe()}`;
      await nouvelleLigne(deux.id, { designation: designationDeux, periodePrix: 'AN', prixUnitaireHt: '0,02', dateDebut: '01-02-2027' });
      const refusDeux = `Ligne « ${designationDeux} » : ${REFUS.regularisationNegative('trimestrielle', '0,02', '0,03')}`;
      await sansEcriture(() => modifier(deux.id, { periodiciteFacturationMois: 3, motif }), 400, refusDeux, '0,02 € : annuel → trimestriel');
      assert.equal((await ok(modifier(deux.id, { periodiciteFacturationMois: 1, motif }))).periodiciteFacturationMois, 1, '0,02 € : annuel → mensuel admis');
      await sansEcriture(() => modifier(deux.id, { periodiciteFacturationMois: 3, motif }), 400, refusDeux, '0,02 € : mensuel → trimestriel');
      const retire = await creerRecurrent(client.id, corpsMaintenance(12));
      const ligneRetiree = await nouvelleLigne(retire.id, { periodePrix: 'AN', prixUnitaireHt: '0,10', dateDebut: '01-02-2027' });
      await fermerLigne(retire.id, ligneRetiree.id, '31-01-2027');
      assert.equal((await ok(modifier(retire.id, { periodiciteFacturationMois: 1, motif }))).periodiciteFacturationMois, 1, 'ligne retirée : annuel → mensuel admis');
    });
  });
}
