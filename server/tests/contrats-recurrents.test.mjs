// Lot (k), sous-lot K-1a-1 : registre des contrats récurrents, côté serveur (cadrage K-1a-1, sections v2 et v3 ; consigne
// des tests du 28-11-2026, et sa mise à jour après la réponse de Nelson du 28-11-2026 à 16:58:14 UTC).
//
// Décisions appliquées (réponses de Nelson du 28-11-2026) : option A, un contrat commun (« 2. A », 02:10:35 UTC ; « NK-01 :
// oui c'est bien ca », 16:13:14 UTC) ; types abonnement et maintenance, la location venant avec son sous-lot ;
// périodicité mensuelle, trimestrielle, semestrielle ou annuelle, engagement de 12 à 60 mois ou sans engagement, terme
// choisi par contrat (16:23:53 UTC) ; « Acces: l'assistante technique doit avoir acces au registre. », « Valeurs non
// decidees : pas de valeurs par defaut » (16:33:36 UTC) ; sans engagement, pas de reconduction (question 7, 16:47:13 UTC) ;
// « 10.A » (consulter et gérer), « 12. A » (options d'un contrat actif modifiables avec un motif tant qu'aucune facture
// n'est émise ; aucune facture n'existe dans ce sous-lot), « 13. Oui » (création hors devis d'un contrat de maintenance
// par l'assistante technique), 16:58:14 UTC. Les bornes de l'engagement (12 et 60 mois) sont des paramètres journalisés
// (règle permanente 1, décision A4).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier :
//  - droits : les huit routes /api/contrats-recurrents réservées à l'administration (super administrateur, administrateur,
//    administrateur aussi commercial, directeur) et à l'assistante technique ; tout autre type de compte reçoit 403
//    « Accès réservé à l’administration et à l’assistante technique. », sans session 401, une clé d'intégration 401 ;
//    aucune route /api/v1 ; chaque refus sans aucune écriture (empreinte de toute la base) ;
//  - création, modification, clôture et annulation, rattachement et détachement d'un contrat de maintenance : réponse,
//    ligne relue en base, tables écrites exactement, contenu exact des entrées du journal (cible CONTRAT_RECURRENT, et
//    CONTRAT pour le contrat de maintenance), chaque refus sans écriture ;
//  - bornes de l'engagement lues dans les paramètres au moment de la saisie, sans effet sur les contrats existants ;
//  - concurrence du rattachement (un seul gagne), de la modification (version, « avant » sérialisé) et du statut (une seule
//    clôture ou annulation) ; aucune cascade de statut ;
//  - base : chaque contrainte et le déclencheur de la migration, nommés, en SQL direct (cas refusés et admis) ;
//  - les routes des interventions, des visites et des contrats de maintenance n'exposent jamais le contrat récurrent ;
//  - un compte qui a écrit au registre est auteur de données tracées (suppression refusée, 409).
// Aucun montant : ce sous-lot ne porte ni ligne de prix, ni échéance, ni facture. Depuis le lot K-1a-2 (lignes de prix,
// éprouvées par contrats-recurrents-lignes.test.mjs), la fiche et la réponse de la création portent les lignes du contrat
// (vides ici), comme l'« après » de l'entrée CREATION ; la liste et les entrées MODIFICATION, CLOTURE et ANNULATION ne
// les portent pas (cadrage K-1a-2, v2, N6). Seules ces adaptations sont faites ici.
//
// Lot K-6a (location financée ; réponses de Nelson du 25-12-2026 aux questions Q-K6-1 à Q-K6-5, issue #1049) : le type
// LOCATION entre au registre, éprouvé par contrats-recurrents-location.test.mjs. Adaptations seules faites ici : le message
// du type invalide nomme « Location financée » ; un contrat porte quatre clés de plus (`financeur`, `financeurId`,
// `numeroDossier`, `loyerHt`, toutes null hors location), et la fiche et la réponse de la création, `dateFinLocation` (null
// hors location ; calculée à la lecture, ni en base ni au journal) ; « LOCATION » n'est plus refusé par
// ContratRecurrent_type_check (une location sans financeur l'est par ContratRecurrent_location_check, éprouvée dans le
// fichier du lot), ni par la validation du type à la création : un type inconnu les remplace.
// Lot K-6b (N-2 de l'issue #1051) : la liste et la réponse de la modification portent aussi `dateFinLocation` (null hors
// location), comme la fiche. Adaptations seules faites ici : clés d'un contrat de la liste et de la réponse de la modification,
// qui porte cette clé, null, que l'entrée MODIFICATION ne garde pas.
// Lot K-6d-1 (adresse de livraison du locataire sur la facture au financeur ; réserve R-K6-3, #1049) : un contrat porte deux
// clés de plus (`siteLivraison`, `siteLivraisonId`, null hors location), et la fiche, `facturesFinanceur` (null hors location,
// calculée à la lecture, absente de la réponse de la création et du journal). Adaptations seules faites ici ; le lot est éprouvé
// par location-facture-financeur.test.mjs.
//
// Lot K-1a-3 (écran du registre ; #710, N1 ; consigne des tests de K-1a-3, point 2 ; choix par défaut, le plus restrictif,
// à confirmer) : la clôture et l'annulation d'un contrat récurrent sont refusées (409) tant qu'un contrat de maintenance
// actif ou suspendu lui est rattaché ; un contrat de maintenance terminé, ou annulé avec son devis, reste rattaché comme
// historique et ne bloque pas. Adaptés en conséquence : le test de la clôture et de l'annulation par chaque compte admis
// (contrat de maintenance rattaché puis clôturé, et non plus actif) et celui du détachement (contrat récurrent terminal
// dont le contrat de maintenance a d'abord été clôturé). Ajoutés : le refus, l'admission avec un contrat de maintenance
// annulé avec son devis, et la concurrence avec la clôture du contrat de maintenance et avec le détachement.
//
// Fichier propre au lot, avec sa base jetable : `node --test` exécute les fichiers en parallèle, et api.test.mjs, qui
// tourne en même temps sur TEST_DATABASE_URL, purge les données « TEST ». TEST_DATABASE_URL ne sert ici que de connexion
// administrative : une base neuve est créée par copie du modèle migré depuis le vide (aides/base-modele.mjs : la
// migration du lot s'y applique sur une base vierge), servie à l'application montée en mémoire, puis supprimée (retentée
// dans un `finally`). Sans TEST_DATABASE_URL, le fichier s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';
import { avecOptionsCycleDeVie } from './aides/options-cycle-de-vie.mjs';
import { desactiverCommercialObligatoireDevis } from './aides/commercial-devis.mjs';

const TITRE = 'Lot K-1a-1 : registre des contrats récurrents (réponses de Nelson du 28-11-2026)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts (apostrophe typographique), relevés dans le code du lot et dans la consigne.
const REFUS = {
  garde: 'Accès réservé à l’administration et à l’assistante technique.',
  administration: 'Accès réservé aux administrateurs',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  introuvable: 'Contrat récurrent introuvable.',
  client: 'Client introuvable.',
  terminal: 'Un contrat récurrent terminé ou annulé ne se modifie plus.',
  statutTerminal: 'Un contrat récurrent terminé ou annulé ne change plus de statut.',
  figes: 'Le client, le type et la date de début d’un contrat récurrent sont figés : annulez-le et créez-en un nouveau.',
  statutParModification: 'Le statut d’un contrat récurrent se change par sa clôture ou son annulation.',
  aucuneModification: 'Aucune modification : le libellé, la date de signature et les options de facturation se modifient.',
  motif: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.',
  perime: 'Le contrat a été modifié depuis l’ouverture de l’éditeur : actualisez la fiche.',
  inchange: 'Le contrat est inchangé.',
  statutInvalide: 'Statut de contrat récurrent invalide : terminé ou annulé.',
  // Lot K-6a : le type LOCATION (location financée) s'ajoute aux deux autres.
  type: 'Le type du contrat doit être « Abonnement », « Maintenance » ou « Location financée ».',
  libelle: 'Le libellé du contrat doit contenir entre 3 et 200 caractères, sans caractère de contrôle.',
  dateDebut: 'La date de début doit être valide au format JJ-MM-AAAA.',
  dateSignature: 'La date de signature doit être valide au format JJ-MM-AAAA, ou vide.',
  periodicite: 'Choisissez la périodicité de facturation : mensuelle, trimestrielle, semestrielle ou annuelle.',
  terme: 'Choisissez le terme de facturation : à échoir ou échu.',
  engagementAbsent: 'Indiquez la durée d’engagement, ou aucune pour un contrat sans engagement.',
  engagement: (min, max) => `La durée d’engagement doit être un nombre entier de mois entre ${min} et ${max}, ou aucune pour un contrat sans engagement.`,
  reconductionExigee: 'Avec un engagement, choisissez la reconduction tacite : oui ou non.',
  reconductionSansEngagement: 'Un contrat sans engagement court jusqu’à sa résiliation : il n’a pas de reconduction tacite.',
  maintenanceAbsente: 'Choisissez le contrat de maintenance à rattacher.',
  maintenanceIntrouvable: 'Contrat de maintenance introuvable.',
  dejaCeContrat: 'Ce contrat de maintenance est déjà rattaché à ce contrat récurrent.',
  dejaUnAutre: 'Ce contrat de maintenance est déjà rattaché à un autre contrat récurrent.',
  recurrentDejaRattache: 'Ce contrat récurrent a déjà un contrat de maintenance rattaché : détachez-le d’abord.',
  autreClient: 'Le contrat de maintenance doit être celui du même client.',
  maintenanceNonActive: 'Seul un contrat de maintenance actif se rattache.',
  aucunRattache: 'Aucun contrat de maintenance n’est rattaché à ce contrat récurrent.',
  maintenanceAnnulee: 'Ce contrat de maintenance a été annulé avec son devis : il ne se modifie plus.',
  // Lot K-1a-3 (#710, N1) : clôture et annulation refusées tant qu'un contrat de maintenance actif ou suspendu est rattaché.
  maintenanceVivante: 'Un contrat de maintenance actif ou suspendu est rattaché : détachez-le ou clôturez-le d’abord.',
  bornesFormat: 'Les bornes de la durée d’engagement sont des nombres entiers de mois, d’au moins 1.',
  bornesOrdre: 'La durée d’engagement minimale ne peut pas dépasser la durée maximale.',
  auteurTrace: 'Ce compte est l’auteur de données tracées : le supprimer effacerait une preuve de traçabilité. Désactivez-le plutôt pour lui retirer l’accès.',
};
const FUSEAU = 'Europe/Paris';
const COMPTE_SYSTEME = '00000000-0000-4000-8000-000000000001';
// Clés exactes d'un contrat rendu par les routes du registre (ni prix, ni échéance, ni commercial, ni site).
// Correctif des montants (ordre de Nelson du 05-12-2026 : « Les trois taux de remise sont des réglages de la société, vides par
// défaut (pas de valeur inventée). Ils préremplissent le contrat à sa création. ») : remise pour paiement d'avance du contrat
// (`tauxRemise`), éprouvée par contrats-recurrents-remises.test.mjs. Lot K-4a (réponse de Nelson du 21-12-2026, « Copié sur
// chaque contrat ») : taux d'augmentation annuelle du contrat (`tauxAugmentation`), éprouvé par
// contrats-recurrents-augmentation.test.mjs.
// Lot K-3a-1 (réponses de Nelson du 22-12-2026, issue #995) : options du cycle de vie (`dureeReconductionMois`, `preavisMois`,
// `regimeConsommateur`), éprouvées par contrats-recurrents-cycle-de-vie.test.mjs.
// Lot K-3a-2a (réponses de Nelson du 22-12-2026, issue #995 : « Oui, motifs légaux compris ») : les sept colonnes de la résiliation
// notée (`resiliation*`), toutes null sans résiliation, éprouvées par contrats-recurrents-resiliation.test.mjs.
// Lot K-3a-4 (réponse de Nelson du 23-12-2026, « Oui, correction motivée ») : l'horodatage et l'auteur de la dernière correction de
// la date d'effet (`resiliationCorrigeeLe`, `resiliationCorrigeeParId`), null sans correction, éprouvés par
// contrats-recurrents-correction-resiliation.test.mjs.
// Lot K-3b-3 : le canal de la résiliation, sa précision et sa date d'envoi (`resiliationCanal`, `resiliationCanalPrecision`,
// `resiliationEnvoyeeLe`), null sans résiliation, éprouvés par contrats-recurrents-confirmation-resiliation.test.mjs.
// Lot K-6a : le financeur (avec la raison sociale de sa fiche client), son identifiant, le numéro de dossier et le loyer
// indicatif d'une location financée, null pour un autre type, éprouvés par contrats-recurrents-location.test.mjs.
// Lot K-6c : la location de matériel en propre d'un abonnement (`locationMateriel`, faux pour un autre type), éprouvée par
// contrats-recurrents-location-materiel.test.mjs.
// Sous-lot I-4a (cadrage d'I-4, version 2, règle 3) : commercial du contrat, identifiant et { id, name }, rendus par chaque réponse.
const CLES_CONTRAT = ['client', 'clientId', 'commercial', 'commercialId', 'contratMaintenance', 'createdAt', 'createdById', 'dateDebut', 'dateSignature', 'dureeEngagementMois', 'dureeReconductionMois', 'financeur', 'financeurId', 'id', 'libelle', 'locationMateriel', 'loyerHt', 'numeroDossier', 'periodiciteFacturationMois', 'preavisMois', 'reconductionTacite', 'regimeConsommateur', 'remplaceContratId', 'resiliationCanal', 'resiliationCanalPrecision', 'resiliationCorrigeeLe', 'resiliationCorrigeeParId', 'resiliationDemandeLe', 'resiliationEffetLe', 'resiliationEnvoyeeLe', 'resiliationInitiative', 'resiliationJusquAuTerme', 'resiliationMotif', 'resiliationNature', 'resiliationNoteeLe', 'resiliationNoteeParId', 'resiliationTermeLe', 'siteLivraison', 'siteLivraisonId', 'statut', 'tauxAugmentation', 'tauxRemise', 'terme', 'type', 'updatedAt'];
// Clés de la fiche et de la réponse de la création depuis le lot K-1a-2 : le contrat et ses lignes de prix. Lot K-6a : et la
// date de fin d'une location (null pour un autre type), calculée à la lecture.
// Lot K-6d-1 : la fiche (GET /api/contrats-recurrents/:id) porte aussi `facturesFinanceur` (factures au financeur d'une location,
// null pour un autre type), que la réponse de la création ne porte pas.
const CLES_CREATION = [...CLES_CONTRAT, 'dateFinLocation', 'lignes'].sort();
const CLES_FICHE = [...CLES_CONTRAT, 'dateFinLocation', 'facturesFinanceur', 'lignes', 'signatureMoisArrete', 'commissionCompteeMois', 'remplacement', 'remplacementsPossibles', 'signalSignesPdf'].sort(); // Sous-lot I-4a : signature dans un mois de commission arrêté (texte T28), fiche seulement ; sous-lot I-4b-2a : mois de l'arrêté qui a compté le contrat (R-1136-1) ; sous-lot I-4b-2b : contrat remplacé et contrats désignables (remplaceContratId est une colonne du contrat).
// Lot K-6b (N-2 de #1051) : un contrat de la liste et la réponse de la modification portent la date de fin d'une location (null
// pour un autre type), sans les lignes.
const CLES_LISTE = [...CLES_CONTRAT, 'dateFinLocation'].sort();
// Fiche sans ce que le journal ne garde pas (lot K-6a : la date de fin d'une location, calculée à la lecture), une fois
// vérifié qu'elle est null (aucune location dans ce fichier).
const sansFinLocation = (fiche) => {
  assert.equal(fiche.dateFinLocation, null, 'hors location : aucune date de fin de location');
  return Object.fromEntries(Object.entries(fiche).filter(([cle]) => cle !== 'dateFinLocation'));
};
const sans = (objet, cles) => Object.fromEntries(Object.entries(objet).filter(([cle]) => !cles.includes(cle)));
const trie = (liste) => [...liste].sort();

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_k1a_${randomBytes(6).toString('hex')}`;
    const maintenancePg = new URL(source);
    maintenancePg.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenancePg.toString() });
    let baseCreee = false;
    let sql = null;

    let request; let app; let prisma; let appPrisma; let jwt; let jourCivilEntreprise;
    let session = '';
    let secours = { id: '', name: '' };
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    const admin = () => entete(session);
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}`;
    const comptes = {};

    const creerCompte = async (role, cle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `k1a.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST ${cle} ${s}`, role, ...extra } });
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    // Comptes admis par la garde du registre (gereLesContratsRecurrents) : l'administration (super administrateur de
    // secours, administrateur, administrateur aussi commercial, directeur) et l'assistante technique.
    const ADMIS = () => [
      ['SA', admin(), secours], ['AD', comptes.AD.auth, comptes.AD], ['AD-COM', comptes['AD-COM'].auth, comptes['AD-COM']],
      ['DIR', comptes.DIR.auth, comptes.DIR], ['AT', comptes.AT.auth, comptes.AT],
    ];
    // Tous les autres types de compte : refusés par la garde (403).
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

    // --- État de la base ---
    // Empreinte de toute la base : chaque table du schéma public (hors historique des migrations), nombre de lignes et
    // empreinte de leur contenu, en une seule requête.
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(tables.includes('ContratRecurrent') && tables.includes('JournalSaisieChantier') && tables.includes('Parametres') && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await prisma.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]).sort();
    const toutLeJournal = () => prisma.journalSaisieChantier.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const ligneContrat = (id) => prisma.contratRecurrent.findUniqueOrThrow({ where: { id } });
    const ligneMaintenance = (id) => prisma.contratMaintenance.findUniqueOrThrow({ where: { id } });
    // Le contrat tel que la fiche le rend (client et contrat de maintenance compris) : l'« avant » d'une modification, d'une
    // clôture ou d'une annulation a cette forme, comme l'« après » (correction de la note N1 de la rédaction des tests).
    // Depuis le lot K-1a-2, la fiche porte aussi les lignes de prix, que ces entrées ne recopient pas (cadrage K-1a-2, v2,
    // N6) : elles sont retirées ici, après avoir vérifié qu'elles sont une liste.
    const ficheContrat = async (id) => {
      const fiche = await ok(appeler('get', `/contrats-recurrents/${id}`));
      assert.ok(Array.isArray(fiche.lignes), `fiche ${id} : lignes de prix en liste`);
      // Lot K-6a : ni la date de fin d'une location (null ici), que ces entrées ne portent pas. Lot K-6d-1 : ni les factures au
      // financeur d'une location (null hors location), calculées à la lecture.
      assert.equal(fiche.facturesFinanceur, null, `fiche ${id} : hors location, aucune facture au financeur`);
      return sans(sansFinLocation(fiche), ['lignes', 'facturesFinanceur', 'signatureMoisArrete', 'commissionCompteeMois', 'remplacement', 'remplacementsPossibles', 'signalSignesPdf']);
    };

    // Un refus : statut et message attendus, empreinte de toute la base inchangée.
    const sansEcriture = async (appel, statut, message, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      if (message !== undefined) assert.equal(res.body.error, message, quoi);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };
    // Une écriture admise : statut attendu ; rend la réponse, les tables changées et les entrées nouvelles du journal
    // (toutes cibles).
    const ecritureAdmise = async (appel, statut, quoi) => {
      const avant = await empreinte();
      const anciens = new Set((await toutLeJournal()).map((e) => e.id));
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      const tables = tablesChangees(avant, await empreinte());
      const nouvelles = (await toutLeJournal()).filter((e) => !anciens.has(e.id));
      return { res, tables, nouvelles };
    };
    // Une entrée telle que le lot l'écrit : tous ses champs hors identifiant et horodatage (imposé par la base, #582).
    const contenu = (e) => ({
      chantierId: e.chantierId, interventionId: e.interventionId, contratMaintenanceId: e.contratMaintenanceId, contratRecurrentId: e.contratRecurrentId,
      cible: e.cible, cibleId: e.cibleId, action: e.action, auteurId: e.auteurId, auteurNom: e.auteurNom, avant: e.avant, apres: e.apres, motif: e.motif,
    });
    const entreeRecurrent = (contratId, action, auteur, avant, apres, motif) => ({
      chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: contratId, cible: 'CONTRAT_RECURRENT', cibleId: contratId,
      action, auteurId: auteur.id, auteurNom: auteur.name, avant, apres, motif,
    });
    const entreeMaintenance = (maintenanceId, action, auteur, avant, apres, motif) => ({
      chantierId: null, interventionId: null, contratMaintenanceId: maintenanceId, contratRecurrentId: null, cible: 'CONTRAT', cibleId: maintenanceId,
      action, auteurId: auteur.id, auteurNom: auteur.name, avant, apres, motif,
    });
    // Ligne d'un contrat telle qu'un journal la garde (JSON : dates en ISO).
    const json = (valeur) => JSON.parse(JSON.stringify(valeur));
    // Lot K-4a : le taux d'augmentation d'un contrat, décimal, se lit en texte dans la ligne Prisma (« 0 ») et en nombre dans la
    // réponse de l'API (0) : la réponse se compare à la ligne en base, taux converti en nombre.
    const enNombres = (ligne) => ({ ...ligne, tauxAugmentation: ligne.tauxAugmentation === null ? null : Number(ligne.tauxAugmentation) });

    // --- Données ---
    // Client identifié (un devis ne se signe que pour lui) : SIREN tiré au hasard, site de facturation.
    const creerClient = async (libelle, { identifie = false } = {}) => {
      if (!identifie) return ok(appeler('post', '/clients', { raisonSociale: `TEST Client K-1a ${libelle} ${suffixe()}` }), 201);
      let client;
      for (let essai = 1; ; essai += 1) {
        const res = await appeler('post', '/clients', { raisonSociale: `TEST Client K-1a ${libelle} ${suffixe()}`, siren: String(randomInt(100_000_000, 1_000_000_000)) });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        client = res.body;
        break;
      }
      await ok(appeler('post', `/clients/${client.id}/sites`, { nom: 'TEST Facturation K-1a', adresse: '12 rue du Registre', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
      return client;
    };
    const creerMaintenance = async (clientId, libelle, extra = {}) => ok(appeler('post', '/contrats-maintenance', {
      clientId, titre: `TEST Maintenance K-1a ${libelle} ${suffixe()}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-03-2099', ...extra,
    }), 201);
    // Corps valide d'une création : abonnement trimestriel à échoir, engagé 24 mois avec reconduction tacite. Les dates
    // sont distinctes du jour de tout passage : une date du jour écrite à la place de la date saisie se voit. Lot K-3a-1 :
    // préavis, durée de reconduction et régime du client complétés (valeurs de banc, aides/options-cycle-de-vie.mjs).
    const corpsCreation = (clientId, extra = {}) => avecOptionsCycleDeVie({
      clientId, type: 'ABONNEMENT', libelle: `TEST Abonnement K-1a ${suffixe()}`, dateDebut: '15-01-2027',
      periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 24, reconductionTacite: true, ...extra,
    });
    const creerRecurrent = async (clientId, extra = {}, auth = admin()) => ok(appeler('post', '/contrats-recurrents', corpsCreation(clientId, extra), auth), 201);
    const rattacher = (id, contratMaintenanceId, motif = 'TEST rattachement du contrat de maintenance', auth = admin()) => appeler('post', `/contrats-recurrents/${id}/rattachement`, { contratMaintenanceId, motif }, auth);
    const detacher = (id, motif = 'TEST détachement du contrat de maintenance', auth = admin()) => appeler('post', `/contrats-recurrents/${id}/detachement`, { motif }, auth);
    const changerStatut = (id, corps, auth = admin()) => appeler('patch', `/contrats-recurrents/${id}/statut`, corps, auth);
    const modifier = (id, corps, auth = admin()) => appeler('patch', `/contrats-recurrents/${id}`, corps, auth);
    const regler = (corps, auth = admin()) => appeler('put', '/parametres', corps, auth);
    // Devis signé d'un client identifié, converti en contrat de maintenance (pour un contrat annulé avec son devis).
    const maintenanceDeDevis = async (libelle) => {
      const client = await creerClient(libelle, { identifie: true });
      const devis = await ok(appeler('post', '/devis', { clientId: client.id, objet: `TEST Devis K-1a ${libelle}`, lignes: [{ designation: 'TEST Visite annuelle', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }), 201);
      await ok(appeler('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' }));
      await ok(appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST Signataire K-1a', confirme: true }), 201);
      const maintenance = await ok(appeler('post', `/devis/${devis.id}/convertir`, { cible: 'CONTRAT', periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2099' }), 201);
      return { client, devis, maintenance };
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
      jourCivilEntreprise = serveur.jourCivilEntreprise;
      assert.equal(typeof jourCivilEntreprise, 'function', 'jourCivilEntreprise exportée par le serveur');
      const { PrismaClient } = await import('@prisma/client');
      prisma = new PrismaClient({ datasources: { db: { url: cible.toString() } } });
      jwt = (await import('jsonwebtoken')).default;
      sql = new pg.Client({ connectionString: cible.toString() });
      await sql.connect();
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      // Sous-lot I-1c (#1080) : ce fichier signe des devis sans commercial alors que ses comptes comptent un commercial ; le
      // réglage « commercial obligatoire pour signer un devis », activé par défaut, est désactivé sur sa base (comportement
      // d'avant le lot ; aides/commercial-devis.mjs). Les règles du lot sont prouvées par commercial-devis.test.mjs.
      await desactiverCommercialObligatoireDevis(prisma);
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      session = connexion.body.token;
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      // Identité de la société (un devis ne se signe qu'avec elle) ; la lecture des paramètres crée leur ligne, avant toute
      // empreinte.
      await ok(appeler('put', '/company', { raisonSociale: 'TEST Émetteur lot K-1a', siret: '45245245200052', adresse: '52 rue du Registre', codePostal: '14000', ville: 'Caen', fuseauHoraire: FUSEAU }));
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
    // Migration (consigne, point 3) : appliquée sur une base vierge par le `before` ; bornes à 12 et 60 mois par défaut.
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une migration absente, en échec ou annulée ; des bornes par défaut autres que celles de la décision A4 (12 et
    // 60 mois) ; une colonne facultative (une borne vide rendrait la saisie impossible à borner).
    test('migration du registre appliquée sur une base vierge : bornes de l’engagement à 12 et 60 mois par défaut, obligatoires, et lues par GET /api/parametres', async () => {
      const { rows } = await sql.query(`SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '20261128120000_contrats_recurrents_registre'`);
      assert.equal(rows.length, 1, 'migration du lot enregistrée');
      assert.ok(rows[0].finished_at && !rows[0].rolled_back_at, 'migration du lot terminée, sans retour arrière');
      const colonnes = (await sql.query(`SELECT column_name, column_default, is_nullable FROM information_schema.columns WHERE table_name = 'Parametres' AND column_name IN ('engagementMinMois', 'engagementMaxMois') ORDER BY column_name`)).rows;
      assert.deepEqual(colonnes, [
        { column_name: 'engagementMaxMois', column_default: '60', is_nullable: 'NO' },
        { column_name: 'engagementMinMois', column_default: '12', is_nullable: 'NO' },
      ]);
      const parametres = await ok(appeler('get', '/parametres'));
      assert.deepEqual([parametres.engagementMinMois, parametres.engagementMaxMois], [12, 60], 'valeurs lues par l’API');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Droits (cadrage v2, « Droits » ; réponse de Nelson du 28-11-2026, 16:33:36 UTC, et « 10.A » de 16:58:14 UTC) :
    // administration et assistante technique, en session ; aucune clé ; aucune route /api/v1.
    // ------------------------------------------------------------------------------------------------------------------

    // Chaque route, appelée par chaque type de compte refusé, avec un corps valide (le refus ne doit pas tenir au corps).
    // Écarte : une garde requireAdmin (qui refuserait l'assistante technique, ou répondrait « Accès réservé aux
    // administrateurs ») ; une garde ouverte à un autre type de compte (technicien, conducteur, comptable…) ; un refus qui
    // écrirait quand même ; un refus 404 qui dirait l'existence du contrat.
    test('les huit routes du registre refusent 403 « Accès réservé à l’administration et à l’assistante technique. » au conducteur, au responsable, au directeur commercial, à l’assistante commerciale, au comptable, au technicien et au commercial, sans rien écrire', async () => {
      const client = await creerClient('droits');
      const contrat = await creerRecurrent(client.id);
      const maintenance = await creerMaintenance(client.id, 'droits');
      const routes = [
        ['get', '/contrats-recurrents', undefined],
        ['get', `/contrats-recurrents/${contrat.id}`, undefined],
        ['get', `/contrats-recurrents/${contrat.id}/journal-saisies`, undefined],
        ['post', '/contrats-recurrents', corpsCreation(client.id)],
        ['patch', `/contrats-recurrents/${contrat.id}`, { libelle: 'TEST Libellé refusé', motif: 'TEST motif refusé' }],
        ['patch', `/contrats-recurrents/${contrat.id}/statut`, { statut: 'TERMINE', motif: 'TEST motif refusé' }],
        ['post', `/contrats-recurrents/${contrat.id}/rattachement`, { contratMaintenanceId: maintenance.id, motif: 'TEST motif refusé' }],
        ['post', `/contrats-recurrents/${contrat.id}/detachement`, { motif: 'TEST motif refusé' }],
      ];
      for (const [compte, auth] of REFUSES()) {
        for (const [methode, chemin, corps] of routes) {
          await sansEcriture(() => appeler(methode, chemin, corps, auth), 403, REFUS.garde, `${compte} ${methode.toUpperCase()} ${chemin}`);
        }
      }
    });

    // Écarte : une route ouverte sans session (401 attendu de requireAuth, avant toute garde) ; un jeton signé d'un autre
    // secret accepté ; une clé d'intégration admise en session (requireAuth ne lit que les jetons de session) ; une route
    // /api/v1 ouverte au registre.
    test('sans session, avec un jeton invalide ou avec une clé d’intégration portant tous les scopes : 401 sur les huit routes, rien d’écrit ; aucune route /api/v1/contrats-recurrents', async () => {
      const client = await creerClient('sans session');
      const contrat = await creerRecurrent(client.id);
      const { scopes } = await ok(appeler('get', '/admin/api-scopes'));
      assert.ok(Array.isArray(scopes) && scopes.length >= 13, `scopes : ${JSON.stringify(scopes)}`);
      const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST Clé K-1a ${suffixe()}`, scopes }), 201);
      assert.match(cle.apiKey, /^iris_/);
      const routes = [
        ['get', '/contrats-recurrents'], ['get', `/contrats-recurrents/${contrat.id}`], ['get', `/contrats-recurrents/${contrat.id}/journal-saisies`],
        ['post', '/contrats-recurrents'], ['patch', `/contrats-recurrents/${contrat.id}`], ['patch', `/contrats-recurrents/${contrat.id}/statut`],
        ['post', `/contrats-recurrents/${contrat.id}/rattachement`], ['post', `/contrats-recurrents/${contrat.id}/detachement`],
      ];
      const corps = { ...corpsCreation(client.id), libelle: 'TEST Libellé sans session', statut: 'TERMINE', motif: 'TEST motif sans session' };
      for (const [methode, chemin] of routes) {
        await sansEcriture(() => appeler(methode, chemin, corps, null), 401, REFUS.authentification, `sans session ${methode.toUpperCase()} ${chemin}`);
        await sansEcriture(() => appeler(methode, chemin, corps, entete(jwt.sign({ id: comptes.AD.id }, 'autre-secret'))), 401, REFUS.session, `jeton d’un autre secret ${methode.toUpperCase()} ${chemin}`);
        await sansEcriture(() => appeler(methode, chemin, corps, entete(cle.apiKey)), 401, REFUS.session, `clé d’intégration ${methode.toUpperCase()} ${chemin}`);
      }
      for (const [methode, chemin] of [['get', '/v1/contrats-recurrents'], ['post', '/v1/contrats-recurrents'], ['get', `/v1/contrats-recurrents/${contrat.id}`]]) {
        await sansEcriture(() => appeler(methode, chemin, corpsCreation(client.id), entete(cle.apiKey)), 404, undefined, `clé d’intégration ${methode.toUpperCase()} ${chemin} : route absente`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Création (cadrage v2, « En-tête » ; réponses du 28-11-2026 : aucune valeur par défaut, sans engagement sans
    // reconduction) : le contrat naît actif, au nom du compte en session, et s'écrit au journal dans la même transaction.
    // ------------------------------------------------------------------------------------------------------------------

    // Chaque compte admis crée un contrat, avec des options différentes à chaque fois. Écarte : un contrat créé dans un
    // autre statut qu'ACTIF ; un auteur pris du corps (createdById envoyé) ou fixe ; un statut pris du corps ; une date de
    // début stockée à l'heure de la saisie ou décalée d'un jour (fuseau) au lieu de minuit UTC du jour saisi ; un libellé
    // gardé avec ses espaces ; une périodicité envoyée en chiffres (« 6 ») gardée en texte ; une entrée sans motif refusée,
    // ou avec un « avant » non nul ; un « après » qui ne serait pas le contrat rendu ; une autre table écrite (journal
    // d'administration, contrat de maintenance) ; une seconde entrée.
    test('création par chaque compte admis (SA, AD, AD-COM, DIR, AT) : 201, contrat ACTIF à son nom, options et dates telles que saisies, une seule entrée CONTRAT_RECURRENT CREATION (avant vide, après = le contrat, sans motif), seuls le contrat et le journal écrits', async () => {
      const client = await creerClient('création');
      // Lot K-3a-1 : chaque variante porte aussi ses options du cycle de vie, différentes d'une variante à l'autre (préavis en
      // nombre ou en chiffres, durée de reconduction distincte de l'engagement, régime oui ou non).
      const variantes = [
        { type: 'ABONNEMENT', dateDebut: '15-01-2027', dateSignature: '20-12-2026', periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 24, preavisMois: 0, regimeConsommateur: false },
        { type: 'MAINTENANCE', dateDebut: '2027-02-28', dateSignature: '', periodiciteFacturationMois: '6', terme: 'ECHU', dureeEngagementMois: 60, reconductionTacite: false, preavisMois: '3', regimeConsommateur: true },
        { type: 'ABONNEMENT', dateDebut: '01-03-2027', dateSignature: null, periodiciteFacturationMois: 12, terme: 'ECHU', dureeEngagementMois: null, preavisMois: 2, regimeConsommateur: false },
        { type: 'MAINTENANCE', dateDebut: '31-12-2026', periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: '36', reconductionTacite: true, dureeReconductionMois: '12', preavisMois: 1, regimeConsommateur: true },
        { type: 'ABONNEMENT', dateDebut: '29-02-2028', periodiciteFacturationMois: 1, terme: 'ECHU', dureeEngagementMois: null, reconductionTacite: null, preavisMois: 6, regimeConsommateur: false },
      ];
      // Correctif du 05-12-2026 : aucune de ces variantes n'est remisable (mensuel, échu ou maintenance) ; leur remise reste vide.
      // Lot K-4a : chaque abonnement reçoit le taux d'augmentation de la société, 0 à l'installation (« 0 » : décimal lu en texte dans
      // la ligne Prisma) ; une maintenance n'en a aucun.
      const attendus = [
        { type: 'ABONNEMENT', dateDebut: '2027-01-15T00:00:00.000Z', dateSignature: '2026-12-20T00:00:00.000Z', periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: 12, reconductionTacite: true, tauxRemise: null, tauxAugmentation: '0', dureeReconductionMois: 24, preavisMois: 0, regimeConsommateur: false },
        { type: 'MAINTENANCE', dateDebut: '2027-02-28T00:00:00.000Z', dateSignature: null, periodiciteFacturationMois: 6, terme: 'ECHU', dureeEngagementMois: 60, reconductionTacite: false, tauxRemise: null, tauxAugmentation: null, dureeReconductionMois: null, preavisMois: 3, regimeConsommateur: true },
        { type: 'ABONNEMENT', dateDebut: '2027-03-01T00:00:00.000Z', dateSignature: null, periodiciteFacturationMois: 12, terme: 'ECHU', dureeEngagementMois: null, reconductionTacite: null, tauxRemise: null, tauxAugmentation: '0', dureeReconductionMois: null, preavisMois: 2, regimeConsommateur: false },
        { type: 'MAINTENANCE', dateDebut: '2026-12-31T00:00:00.000Z', dateSignature: null, periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 36, reconductionTacite: true, tauxRemise: null, tauxAugmentation: null, dureeReconductionMois: 12, preavisMois: 1, regimeConsommateur: true },
        { type: 'ABONNEMENT', dateDebut: '2028-02-29T00:00:00.000Z', dateSignature: null, periodiciteFacturationMois: 1, terme: 'ECHU', dureeEngagementMois: null, reconductionTacite: null, tauxRemise: null, tauxAugmentation: '0', dureeReconductionMois: null, preavisMois: 6, regimeConsommateur: false },
      ];
      // Lot K-3a-2a : un contrat créé n'est pas résilié ; les sept colonnes de la résiliation restent vides (et, depuis K-3a-3a, le
      // choix de la facturation jusqu'au terme est faux, sans terme).
      const sansResiliation = { resiliationDemandeLe: null, resiliationEffetLe: null, resiliationInitiative: null, resiliationMotif: null, resiliationNature: null, resiliationNoteeLe: null, resiliationNoteeParId: null, resiliationJusquAuTerme: false, resiliationTermeLe: null,
        // Lot K-3a-4 : ni correction de la date d'effet, ni son auteur.
        resiliationCorrigeeLe: null, resiliationCorrigeeParId: null,
        // Lot K-3b-3 : ni canal, ni précision, ni date d'envoi.
        resiliationCanal: null, resiliationCanalPrecision: null, resiliationEnvoyeeLe: null };
      const admis = ADMIS();
      for (let i = 0; i < admis.length; i += 1) {
        const [compte, auth, auteur] = admis[i];
        const libelle = `TEST Contrat de ${compte} ${suffixe()}`;
        const corps = { clientId: client.id, libelle: `   ${libelle}  `, ...variantes[i], statut: 'TERMINE', createdById: comptes.CT.id };
        const { res, tables, nouvelles } = await ecritureAdmise(() => appeler('post', '/contrats-recurrents', corps, auth), 201, `création par ${compte}`);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${compte} : seuls le contrat et le journal sont écrits`);
        // Lot K-1a-2 : la réponse est la fiche, lignes de prix comprises (aucune ici).
        assert.deepEqual(trie(Object.keys(res.body)), CLES_CREATION, `${compte} : clés de la réponse`);
        assert.deepEqual(res.body.lignes, [], `${compte} : aucune ligne de prix`);
        assert.deepEqual(res.body.client, { id: client.id, raisonSociale: client.raisonSociale }, `${compte} : client de la réponse`);
        assert.equal(res.body.contratMaintenance, null, `${compte} : aucun contrat de maintenance rattaché`);
        // Lot K-6a : ni financeur, ni date de fin de location hors location.
        assert.deepEqual([res.body.financeur, res.body.dateFinLocation], [null, null], `${compte} : hors location, ni financeur ni date de fin`);
        // Lot K-6d-1 : ni site de livraison hors location.
        assert.equal(res.body.siteLivraison, null, `${compte} : hors location, aucun site de livraison`);
        const relu = json(await ligneContrat(res.body.id));
        assert.deepEqual(sans(relu, ['id', 'createdAt', 'updatedAt']), { clientId: client.id, statut: 'ACTIF', libelle, createdById: auteur.id, ...sansResiliation, financeurId: null, numeroDossier: null, loyerHt: null, siteLivraisonId: null, locationMateriel: false, commercialId: null, remplaceContratId: null, ...attendus[i] }, `${compte} : ligne relue en base`);
        // Sous-lot I-4a : le commercial lisible ({ id, name }) n'est pas une colonne.
        assert.deepEqual(sans(res.body, ['client', 'contratMaintenance', 'lignes', 'financeur', 'dateFinLocation', 'siteLivraison', 'commercial']), enNombres(relu), `${compte} : la réponse est la ligne en base`);
        assert.equal(nouvelles.length, 1, `${compte} : une seule entrée nouvelle, toutes cibles comprises`);
        assert.deepEqual(contenu(nouvelles[0]), entreeRecurrent(res.body.id, 'CREATION', auteur, null, sansFinLocation(res.body), null), `${compte} : entrée de création`);
      }
    });

    // Cas limites admis. Écarte : des bornes d'engagement exclusives (12 ou 60 refusés) ; un libellé compté en octets
    // (« é » compté deux fois refuserait 200 caractères accentués) ; un libellé de 3 caractères refusé.
    test('création : engagement de 12 et de 60 mois admis (bornes incluses), libellé de 3 caractères et de 200 caractères accentués admis', async () => {
      const client = await creerClient('limites');
      for (const duree of [12, 60]) {
        const contrat = await creerRecurrent(client.id, { dureeEngagementMois: duree, reconductionTacite: false });
        assert.equal((await ligneContrat(contrat.id)).dureeEngagementMois, duree, `engagement de ${duree} mois`);
      }
      for (const libelle of ['TST', 'é'.repeat(200)]) {
        const contrat = await creerRecurrent(client.id, { libelle });
        assert.equal((await ligneContrat(contrat.id)).libelle, libelle, `libellé de ${[...libelle].length} caractères`);
      }
    });

    // Chaque champ invalide, les autres valides : 400 au message exact, rien d'écrit. Écarte : une valeur par défaut posée
    // à la place d'un champ absent (périodicité, terme, durée d'engagement, reconduction : « pas de valeurs par defaut ») ;
    // un type inconnu accepté (depuis K-6a, LOCATION est la location financée, éprouvée par contrats-recurrents-location.test.mjs) ; une périodicité hors de 1, 3, 6 et 12 (2, 4, 24…) ou décimale acceptée ;
    // un terme lu sans casse ; une durée d'engagement absente lue comme « sans engagement » (la clé est obligatoire) ; une
    // durée hors des bornes (11, 61) ou décimale acceptée ; une reconduction lue d'une chaîne « true » ou de 1 ; une
    // reconduction acceptée sans engagement ; une date impossible (31-02) ou d'un autre format acceptée ; un libellé avec
    // un caractère de contrôle ou invisible accepté.
    test('création refusée (400, rien d’écrit) pour chaque champ invalide : type, libellé, date de début, date de signature, périodicité, terme, durée d’engagement (clé absente, hors bornes, décimale), reconduction tacite (absente ou non booléenne avec engagement, présente sans engagement)', async () => {
      const client = await creerClient('refus de création');
      const base = corpsCreation(client.id);
      const sansCle = (cle) => sans(base, [cle]);
      const cas = [
        ['type absent', sansCle('type'), REFUS.type], ['type LOCATION_PROPRE', { ...base, type: 'LOCATION_PROPRE' }, REFUS.type], ['type location en minuscules', { ...base, type: 'location' }, REFUS.type],
        ['type en minuscules', { ...base, type: 'abonnement' }, REFUS.type], ['type inconnu', { ...base, type: 'AUTRE' }, REFUS.type],
        ['libellé absent', sansCle('libelle'), REFUS.libelle], ['libellé de 2 caractères', { ...base, libelle: 'ab' }, REFUS.libelle],
        ['libellé de 2 caractères entouré d’espaces', { ...base, libelle: '   ab   ' }, REFUS.libelle], ['libellé de 201 caractères', { ...base, libelle: 'x'.repeat(201) }, REFUS.libelle],
        ['libellé avec un caractère de contrôle', { ...base, libelle: 'TEST\u0007libellé' }, REFUS.libelle], ['libellé avec un caractère invisible', { ...base, libelle: 'TEST​libellé' }, REFUS.libelle],
        ['libellé non textuel', { ...base, libelle: 12345 }, REFUS.libelle],
        ['date de début absente', sansCle('dateDebut'), REFUS.dateDebut], ['date de début vide', { ...base, dateDebut: '' }, REFUS.dateDebut],
        ['date de début impossible', { ...base, dateDebut: '31-02-2027' }, REFUS.dateDebut], ['date de début en JJ/MM/AAAA', { ...base, dateDebut: '15/01/2027' }, REFUS.dateDebut],
        ['date de signature impossible', { ...base, dateSignature: '30-02-2026' }, REFUS.dateSignature], ['date de signature en texte libre', { ...base, dateSignature: 'hier' }, REFUS.dateSignature],
        ['périodicité absente', sansCle('periodiciteFacturationMois'), REFUS.periodicite], ['périodicité de 2 mois', { ...base, periodiciteFacturationMois: 2 }, REFUS.periodicite],
        ['périodicité de 4 mois', { ...base, periodiciteFacturationMois: 4 }, REFUS.periodicite], ['périodicité de 24 mois', { ...base, periodiciteFacturationMois: 24 }, REFUS.periodicite],
        ['périodicité nulle', { ...base, periodiciteFacturationMois: 0 }, REFUS.periodicite], ['périodicité décimale', { ...base, periodiciteFacturationMois: 1.5 }, REFUS.periodicite],
        ['périodicité « 1.0 »', { ...base, periodiciteFacturationMois: '1.0' }, REFUS.periodicite], ['périodicité vide', { ...base, periodiciteFacturationMois: null }, REFUS.periodicite],
        ['terme absent', sansCle('terme'), REFUS.terme], ['terme en minuscules', { ...base, terme: 'echu' }, REFUS.terme], ['terme inconnu', { ...base, terme: 'A ECHOIR' }, REFUS.terme],
        ['durée d’engagement absente (clé)', sansCle('dureeEngagementMois'), REFUS.engagementAbsent],
        ['engagement de 11 mois', { ...base, dureeEngagementMois: 11 }, REFUS.engagement(12, 60)], ['engagement de 61 mois', { ...base, dureeEngagementMois: 61 }, REFUS.engagement(12, 60)],
        ['engagement décimal', { ...base, dureeEngagementMois: 24.5 }, REFUS.engagement(12, 60)], ['engagement « 24.0 »', { ...base, dureeEngagementMois: '24.0' }, REFUS.engagement(12, 60)],
        ['engagement négatif', { ...base, dureeEngagementMois: -24 }, REFUS.engagement(12, 60)], ['engagement vide (chaîne)', { ...base, dureeEngagementMois: '' }, REFUS.engagement(12, 60)],
        ['engagement booléen', { ...base, dureeEngagementMois: true }, REFUS.engagement(12, 60)],
        ['reconduction absente avec engagement', sansCle('reconductionTacite'), REFUS.reconductionExigee], ['reconduction nulle avec engagement', { ...base, reconductionTacite: null }, REFUS.reconductionExigee],
        ['reconduction « true » avec engagement', { ...base, reconductionTacite: 'true' }, REFUS.reconductionExigee], ['reconduction 1 avec engagement', { ...base, reconductionTacite: 1 }, REFUS.reconductionExigee],
        ['reconduction oui sans engagement', { ...base, dureeEngagementMois: null, reconductionTacite: true }, REFUS.reconductionSansEngagement],
        ['reconduction non sans engagement', { ...base, dureeEngagementMois: null, reconductionTacite: false }, REFUS.reconductionSansEngagement],
      ];
      for (const [quoi, corps, message] of cas) {
        await sansEcriture(() => appeler('post', '/contrats-recurrents', corps), 400, message, `création, ${quoi}`);
      }
    });

    // Écarte : un contrat ouvert pour un client désactivé (porte de contournement, comme pour un contrat de maintenance) ou
    // inexistant, ou sans client.
    test('création refusée 404 « Client introuvable. » pour un client désactivé, inexistant ou absent, sans rien écrire', async () => {
      const desactive = await creerClient('désactivé');
      await ok(appeler('delete', `/clients/${desactive.id}`));
      assert.equal((await prisma.client.findUniqueOrThrow({ where: { id: desactive.id } })).actif, false, 'client désactivé');
      await sansEcriture(() => appeler('post', '/contrats-recurrents', corpsCreation(desactive.id)), 404, REFUS.client, 'client désactivé');
      await sansEcriture(() => appeler('post', '/contrats-recurrents', corpsCreation(randomUUID())), 404, REFUS.client, 'client inexistant');
      await sansEcriture(() => appeler('post', '/contrats-recurrents', sans(corpsCreation('x'), ['clientId'])), 404, REFUS.client, 'client absent');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Bornes de l'engagement (règle permanente 1 ; décision A4 ; cadrage v2) : paramètres journalisés, lus à chaque saisie,
    // sans effet sur les contrats existants.
    // ------------------------------------------------------------------------------------------------------------------

    // Bornes portées à 24 et 36 mois. Écarte : des bornes écrites en dur (12 et 60), qui admettraient 12 et 48 ; des bornes
    // relues au démarrage seulement ; un changement de bornes non journalisé, ou journalisé avec d'autres champs ; un
    // contrat existant (12 mois) réécrit ou rendu invalide ; une modification qui revérifierait une durée non envoyée ; une
    // durée envoyée non revérifiée contre les bornes en place.
    test('bornes de l’engagement portées à 24 et 36 mois par l’administration : journalisées (REGLAGES, PARAMETRES), appliquées aux créations et aux durées envoyées ensuite, sans effet sur un contrat existant de 12 mois', async () => {
      const client = await creerClient('bornes');
      const existant = await creerRecurrent(client.id, { dureeEngagementMois: 12, reconductionTacite: true });
      const journalAvant = await prisma.journalAdministration.count();
      try {
        const { res, tables } = await ecritureAdmise(() => regler({ engagementMinMois: 24, engagementMaxMois: 36 }, comptes.AD.auth), 200, 'bornes 24 et 36 par AD');
        assert.deepEqual(tables, ['JournalAdministration', 'Parametres'], 'seuls les paramètres et leur journal sont écrits');
        assert.deepEqual([res.body.engagementMinMois, res.body.engagementMaxMois], [24, 36]);
        const [entree] = await prisma.journalAdministration.findMany({ orderBy: { createdAt: 'desc' }, take: 1 });
        assert.equal(await prisma.journalAdministration.count(), journalAvant + 1, 'une entrée au journal d’administration');
        assert.deepEqual(
          { domaine: entree.domaine, type: entree.type, action: entree.action, avant: entree.avant, apres: entree.apres, auteurId: entree.auteurId },
          { domaine: 'REGLAGES', type: 'PARAMETRES', action: 'MODIFICATION', avant: { engagementMinMois: 12, engagementMaxMois: 60 }, apres: { engagementMinMois: 24, engagementMaxMois: 36 }, auteurId: comptes.AD.id },
        );
        await sansEcriture(() => appeler('post', '/contrats-recurrents', corpsCreation(client.id, { dureeEngagementMois: 12 })), 400, REFUS.engagement(24, 36), 'création à 12 mois, sous la borne en place');
        await sansEcriture(() => appeler('post', '/contrats-recurrents', corpsCreation(client.id, { dureeEngagementMois: 48 })), 400, REFUS.engagement(24, 36), 'création à 48 mois, au-dessus de la borne en place');
        await sansEcriture(() => appeler('post', '/contrats-recurrents', corpsCreation(client.id, { dureeEngagementMois: 23 })), 400, REFUS.engagement(24, 36), 'création à 23 mois');
        await sansEcriture(() => appeler('post', '/contrats-recurrents', corpsCreation(client.id, { dureeEngagementMois: 37 })), 400, REFUS.engagement(24, 36), 'création à 37 mois');
        for (const duree of [24, 36]) assert.equal((await creerRecurrent(client.id, { dureeEngagementMois: duree })).dureeEngagementMois, duree, `création à ${duree} mois`);
        assert.equal((await creerRecurrent(client.id, { dureeEngagementMois: null, reconductionTacite: null })).dureeEngagementMois, null, 'sans engagement, toujours possible');
        assert.equal((await ligneContrat(existant.id)).dureeEngagementMois, 12, 'le contrat existant garde ses 12 mois');
        // Une modification qui n'envoie pas la durée ne la revérifie pas ; une durée envoyée l'est, même inchangée.
        const maj = await ok(modifier(existant.id, { reconductionTacite: false, motif: 'TEST reconduction retirée sous les nouvelles bornes' }, comptes.AT.auth));
        assert.deepEqual([maj.dureeEngagementMois, maj.reconductionTacite], [12, false], 'durée non envoyée : non revérifiée');
        await sansEcriture(() => modifier(existant.id, { dureeEngagementMois: 12, motif: 'TEST durée renvoyée sous les nouvelles bornes' }), 400, REFUS.engagement(24, 36), 'durée de 12 mois renvoyée');
        await sansEcriture(() => modifier(existant.id, { dureeEngagementMois: 48, motif: 'TEST durée au-dessus des nouvelles bornes' }), 400, REFUS.engagement(24, 36), 'durée de 48 mois envoyée');
        assert.equal((await ok(modifier(existant.id, { dureeEngagementMois: 30, motif: 'TEST durée dans les nouvelles bornes' }))).dureeEngagementMois, 30);
      } finally {
        await ok(regler({ engagementMinMois: 12, engagementMaxMois: 60 }));
      }
      assert.equal((await creerRecurrent(client.id, { dureeEngagementMois: 12 })).dureeEngagementMois, 12, 'bornes remises : 12 mois de nouveau admis');
    });

    // Écarte : une borne nulle, négative, décimale, textuelle, vide ou booléenne acceptée ; un minimum au-dessus du maximum
    // accepté, envoyé seul (contre la borne en place) ou avec l'autre ; une égalité refusée ; un réglage ouvert à
    // l'assistante technique ou au technicien (requireAdmin) ; un refus qui écrirait.
    test('réglage des bornes refusé sans écriture : borne non entière ou inférieure à 1 (400), minimum au-dessus du maximum, envoyé seul ou avec l’autre (400), assistante technique et technicien (403) ; égalité admise, directeur admis', async () => {
      for (const [quoi, corps] of [
        ['minimum nul', { engagementMinMois: 0 }], ['minimum négatif', { engagementMinMois: -1 }], ['minimum décimal', { engagementMinMois: 12.5 }],
        ['minimum textuel', { engagementMinMois: 'douze' }], ['minimum vide', { engagementMinMois: null }], ['maximum booléen', { engagementMaxMois: true }],
        ['maximum nul', { engagementMaxMois: 0 }],
      ]) await sansEcriture(() => regler(corps), 400, REFUS.bornesFormat, quoi);
      await sansEcriture(() => regler({ engagementMinMois: 61 }), 400, REFUS.bornesOrdre, 'minimum seul au-dessus du maximum en place (60)');
      await sansEcriture(() => regler({ engagementMaxMois: 11 }), 400, REFUS.bornesOrdre, 'maximum seul sous le minimum en place (12)');
      await sansEcriture(() => regler({ engagementMinMois: 30, engagementMaxMois: 20 }), 400, REFUS.bornesOrdre, 'minimum au-dessus du maximum envoyé');
      await sansEcriture(() => regler({ engagementMinMois: 24 }, comptes.AT.auth), 403, REFUS.administration, 'assistante technique');
      await sansEcriture(() => regler({ engagementMinMois: 24 }, comptes.TECH.auth), 403, REFUS.administration, 'technicien');
      try {
        const egal = await ok(regler({ engagementMinMois: 24, engagementMaxMois: 24 }, comptes.DIR.auth));
        assert.deepEqual([egal.engagementMinMois, egal.engagementMaxMois], [24, 24], 'minimum égal au maximum, par le directeur');
      } finally {
        await ok(regler({ engagementMinMois: 12, engagementMaxMois: 60 }));
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Lectures (consigne : liste, fiche, journal).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une liste qui emporterait le client entier (adresse, SIREN…) ou le contrat de maintenance entier ; un ordre
    // autre que du plus récent au plus ancien ; une fiche ou un journal qui répondrait 200 vide pour un contrat inexistant ;
    // un journal qui mêlerait les entrées du contrat de maintenance rattaché (cible CONTRAT) ou d'un autre contrat
    // récurrent ; un journal du plus ancien au plus récent.
    test('lectures par chaque compte admis : liste (client {id, raisonSociale}, contrat de maintenance {id, titre, statut}, du plus récent au plus ancien), fiche, journal du seul contrat (plus récentes d’abord) ; 404 « Contrat récurrent introuvable. » pour un contrat inexistant', async () => {
      const client = await creerClient('lectures');
      const premier = await creerRecurrent(client.id, { libelle: `TEST Premier contrat lu ${suffixe()}` });
      const second = await creerRecurrent(client.id, { libelle: `TEST Second contrat lu ${suffixe()}` });
      const maintenance = await creerMaintenance(client.id, 'lectures');
      await ok(rattacher(second.id, maintenance.id, 'TEST rattachement pour la lecture'));
      await ok(modifier(second.id, { libelle: `TEST Second contrat renommé ${suffixe()}`, motif: 'TEST renommage pour la lecture' }));
      for (const [compte, auth] of ADMIS()) {
        const liste = await ok(appeler('get', '/contrats-recurrents', undefined, auth));
        const ids = liste.map((c) => c.id);
        assert.ok(ids.indexOf(second.id) >= 0 && ids.indexOf(second.id) < ids.indexOf(premier.id), `${compte} : du plus récent au plus ancien`);
        const lu = liste.find((c) => c.id === second.id);
        assert.deepEqual(trie(Object.keys(lu)), CLES_LISTE, `${compte} : clés d’un contrat de la liste (lot K-6b : date de fin d’une location comprise)`);
        assert.equal(lu.dateFinLocation, null, `${compte} : hors location, aucune date de fin de location dans la liste`);
        assert.deepEqual(lu.client, { id: client.id, raisonSociale: client.raisonSociale }, `${compte} : client`);
        assert.deepEqual(lu.contratMaintenance, { id: maintenance.id, titre: maintenance.titre, statut: 'ACTIF' }, `${compte} : contrat de maintenance rattaché`);
        assert.equal(liste.find((c) => c.id === premier.id).contratMaintenance, null, `${compte} : premier contrat sans rattachement`);
        const fiche = await ok(appeler('get', `/contrats-recurrents/${second.id}`, undefined, auth));
        // Lot K-1a-2 : la fiche porte en plus les lignes de prix (aucune ici), que la liste ne porte pas.
        assert.deepEqual(trie(Object.keys(fiche)), CLES_FICHE, `${compte} : clés de la fiche`);
        assert.deepEqual(fiche.lignes, [], `${compte} : aucune ligne de prix`);
        // Lot K-6d-1 : la fiche porte en plus les factures au financeur d'une location, null hors location, que la liste ne porte pas.
        assert.equal(fiche.facturesFinanceur, null, `${compte} : hors location, aucune facture au financeur`);
        assert.deepEqual(sans(fiche, ['lignes', 'facturesFinanceur', 'signatureMoisArrete', 'commissionCompteeMois', 'remplacement', 'remplacementsPossibles', 'signalSignesPdf']), lu, `${compte} : la fiche est le contrat de la liste, avec ses lignes (depuis K-6b, la date de fin d’une location est dans les deux)`);
        const journal = await ok(appeler('get', `/contrats-recurrents/${second.id}/journal-saisies`, undefined, auth));
        assert.deepEqual(journal.map((e) => e.action), ['MODIFICATION', 'RATTACHEMENT_MAINTENANCE', 'CREATION'], `${compte} : journal du contrat, plus récentes d’abord`);
        assert.ok(journal.every((e) => e.cible === 'CONTRAT_RECURRENT' && e.contratRecurrentId === second.id && e.cibleId === second.id), `${compte} : seules les entrées du contrat`);
        for (const chemin of [`/contrats-recurrents/${randomUUID()}`, `/contrats-recurrents/${randomUUID()}/journal-saisies`, '/contrats-recurrents/pas-un-identifiant']) {
          const res = await appeler('get', chemin, undefined, auth);
          assert.deepEqual([res.status, res.body.error], [404, REFUS.introuvable], `${compte} : ${chemin}`);
        }
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Modification (réponse de Nelson du 28-11-2026, 16:58:14 UTC, « 12. A » : options modifiables avec un motif tant
    // qu'aucune facture n'est émise ; client, type et date de début figés, choix par défaut, à confirmer).
    // ------------------------------------------------------------------------------------------------------------------

    // Chaque compte admis modifie un champ différent, sur un contrat qui a un contrat de maintenance rattaché. Écarte : une
    // modification sans entrée, ou une entrée sans motif, au nom d'un autre compte ; un « avant » qui ne serait pas le contrat
    // lu avant l'écriture, ou d'une autre forme que l'« après » (sans le client ni le contrat de maintenance rattaché) ; un
    // « après » qui ne serait pas le contrat rendu ; un motif gardé avec ses espaces ; une modification qui toucherait un
    // autre champ que celui envoyé ; une autre table écrite.
    test('modification par chaque compte admis, avec un motif : libellé, date de signature, périodicité, terme, durée d’engagement, reconduction ; 200, seul le champ envoyé change, entrée MODIFICATION (avant : le contrat lu, après : le contrat rendu, tous deux avec le client et le contrat de maintenance rattaché ; motif sans ses espaces)', async () => {
      const client = await creerClient('modification');
      const contrat = await creerRecurrent(client.id, { dateSignature: null, periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 24, reconductionTacite: true });
      const maintenance = await creerMaintenance(client.id, 'modification');
      await ok(rattacher(contrat.id, maintenance.id, 'TEST rattachement avant les modifications'));
      const changements = [
        ['SA', { libelle: '  TEST Libellé corrigé par SA  ' }, { libelle: 'TEST Libellé corrigé par SA' }],
        ['AD', { dateSignature: '20-12-2026' }, { dateSignature: '2026-12-20T00:00:00.000Z' }],
        // Correctif du 05-12-2026 (règle 6 du cadrage v2) : un abonnement à échoir qui reste remisable (trimestre → année) exige
        // la remise du contrat, envoyée ici vide (sans remise) ; passé à terme échu ensuite, il n'est plus remisable et la remise
        // reste vide.
        ['AD-COM', { periodiciteFacturationMois: '12', tauxRemise: '' }, { periodiciteFacturationMois: 12 }],
        ['DIR', { terme: 'ECHU' }, { terme: 'ECHU' }],
        ['AT', { dureeEngagementMois: 48 }, { dureeEngagementMois: 48 }],
        // Lot K-3a-1 : sans reconduction tacite, la durée de chaque reconduction est vidée avec elle.
        ['AT', { reconductionTacite: false }, { reconductionTacite: false, dureeReconductionMois: null }],
        ['SA', { dateSignature: '' }, { dateSignature: null }],
      ];
      const parCle = Object.fromEntries(ADMIS().map(([compte, auth, auteur]) => [compte, { auth, auteur }]));
      for (const [compte, corps, attendu] of changements) {
        const { auth, auteur } = parCle[compte];
        const ligneAvant = json(await ligneContrat(contrat.id));
        const avant = await ficheContrat(contrat.id);
        const motif = `TEST modification par ${compte} (${Object.keys(corps)[0]})`;
        const { res, tables, nouvelles } = await ecritureAdmise(() => modifier(contrat.id, { ...corps, motif: `  ${motif} ` }, auth), 200, `${compte} : ${JSON.stringify(corps)}`);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${compte} : seuls le contrat et le journal sont écrits`);
        const relu = json(await ligneContrat(contrat.id));
        assert.deepEqual(sans(relu, ['updatedAt']), sans({ ...ligneAvant, ...attendu }, ['updatedAt']), `${compte} : seul le champ envoyé change`);
        assert.equal(res.body.financeur, null, `${compte} : hors location, aucun financeur (lot K-6a)`);
        // Lot K-6b (N-2 de #1051) : la réponse porte la date de fin d'une location, null ici, que la ligne en base et le journal
        // n'ont pas.
        assert.deepEqual(trie(Object.keys(res.body)), CLES_LISTE, `${compte} : clés de la réponse`);
        assert.deepEqual(sans(sansFinLocation(res.body), ['client', 'contratMaintenance', 'financeur', 'siteLivraison', 'commercial']), enNombres(relu), `${compte} : la réponse est la ligne en base`);
        assert.equal(nouvelles.length, 1, `${compte} : une seule entrée`);
        assert.deepEqual(contenu(nouvelles[0]), entreeRecurrent(contrat.id, 'MODIFICATION', auteur, avant, sansFinLocation(res.body), motif), `${compte} : entrée de modification`);
        assert.deepEqual(trie(Object.keys(nouvelles[0].avant)), CLES_CONTRAT, `${compte} : l’avant a la forme du contrat rendu`);
        assert.deepEqual([nouvelles[0].avant.client, nouvelles[0].avant.contratMaintenance], [{ id: client.id, raisonSociale: client.raisonSociale }, { id: maintenance.id, titre: maintenance.titre, statut: 'ACTIF' }], `${compte} : l’avant porte le client et le contrat de maintenance rattaché`);
        assert.deepEqual(sans(nouvelles[0].avant, ['updatedAt', ...Object.keys(attendu)]), sans(nouvelles[0].apres, ['updatedAt', ...Object.keys(attendu)]), `${compte} : avant et après ne diffèrent que du champ envoyé et de la version`);
      }
    });

    // Cohérence de l'engagement et de la reconduction sur l'état qui résulte de la modification (consigne mise à jour,
    // point 1). Écarte : une reconduction gardée quand l'engagement est retiré (incohérent, refusé par la base) ; un
    // engagement ajouté sans que la reconduction soit choisie (valeur par défaut) ; une reconduction posée sur un contrat
    // sans engagement ; un retrait de l'engagement accompagné d'une reconduction non nulle accepté.
    test('modification de l’engagement : le retirer retire la reconduction ; le poser exige la reconduction (oui ou non) ; une reconduction sans engagement est refusée ; refus à 400 sans écriture', async () => {
      const client = await creerClient('engagement');
      const contrat = await creerRecurrent(client.id, { dureeEngagementMois: 24, reconductionTacite: true });
      await sansEcriture(() => modifier(contrat.id, { dureeEngagementMois: null, reconductionTacite: true, motif: 'TEST retrait avec reconduction' }), 400, REFUS.reconductionSansEngagement, 'retrait de l’engagement avec une reconduction oui');
      await sansEcriture(() => modifier(contrat.id, { dureeEngagementMois: null, reconductionTacite: false, motif: 'TEST retrait avec reconduction non' }), 400, REFUS.reconductionSansEngagement, 'retrait de l’engagement avec une reconduction non');
      await sansEcriture(() => modifier(contrat.id, { reconductionTacite: null, motif: 'TEST reconduction vidée avec engagement' }), 400, REFUS.reconductionExigee, 'reconduction vidée sur un contrat engagé');
      await sansEcriture(() => modifier(contrat.id, { reconductionTacite: 'non', motif: 'TEST reconduction textuelle' }), 400, REFUS.reconductionExigee, 'reconduction textuelle');
      let maj = await ok(modifier(contrat.id, { dureeEngagementMois: null, motif: 'TEST passage sans engagement' }));
      assert.deepEqual([maj.dureeEngagementMois, maj.reconductionTacite], [null, null], 'sans engagement : la reconduction est retirée');
      await sansEcriture(() => modifier(contrat.id, { reconductionTacite: true, motif: 'TEST reconduction sans engagement' }), 400, REFUS.reconductionSansEngagement, 'reconduction seule sur un contrat sans engagement');
      await sansEcriture(() => modifier(contrat.id, { dureeEngagementMois: 36, motif: 'TEST engagement sans reconduction' }), 400, REFUS.reconductionExigee, 'engagement posé sans reconduction');
      await sansEcriture(() => modifier(contrat.id, { dureeEngagementMois: 36, reconductionTacite: null, motif: 'TEST engagement à reconduction vide' }), 400, REFUS.reconductionExigee, 'engagement posé avec une reconduction vide');
      await sansEcriture(() => modifier(contrat.id, { dureeEngagementMois: null, reconductionTacite: null, motif: 'TEST déjà sans engagement' }), 409, REFUS.inchange, 'déjà sans engagement');
      maj = await ok(modifier(contrat.id, { dureeEngagementMois: 36, reconductionTacite: false, motif: 'TEST engagement posé, sans reconduction' }));
      assert.deepEqual([maj.dureeEngagementMois, maj.reconductionTacite], [36, false], 'engagement posé avec sa reconduction');
      maj = await ok(modifier(contrat.id, { dureeEngagementMois: null, reconductionTacite: null, motif: 'TEST retrait explicite' }));
      assert.deepEqual([maj.dureeEngagementMois, maj.reconductionTacite], [null, null], 'retrait explicite des deux');
      const journal = await prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: contrat.id }, orderBy: { createdAt: 'asc' } });
      assert.deepEqual(journal.map((e) => [e.action, e.avant?.dureeEngagementMois ?? null, e.avant?.reconductionTacite ?? null, e.apres.dureeEngagementMois, e.apres.reconductionTacite]), [
        ['CREATION', null, null, 24, true], ['MODIFICATION', 24, true, null, null], ['MODIFICATION', null, null, 36, false], ['MODIFICATION', 36, false, null, null],
      ], 'trois modifications journalisées, avant et après');
    });

    // Écarte : un champ figé envoyé ignoré en silence (même à sa valeur actuelle) au lieu d'être refusé ; un statut changé
    // par la modification ; une modification sans champ modifiable acceptée (motif seul, champ inconnu) ; un motif absent,
    // trop court, trop long ou avec un caractère de contrôle accepté ; une valeur invalide acceptée ; un contrat inexistant
    // créé ou un contrat terminé ou annulé modifié ; une version périmée écrasée ; une demande sans effet journalisée.
    test('modification refusée sans écriture : client, type ou date de début envoyés (400, même inchangés), statut (400), aucun champ modifiable (400), motif invalide (400), valeur invalide (400), contrat inexistant (404), terminé ou annulé (409), version périmée (409), demande sans effet (409)', async () => {
      const client = await creerClient('refus de modification');
      const autreClient = await creerClient('autre client');
      const contrat = await creerRecurrent(client.id, { dureeEngagementMois: 24, reconductionTacite: true, periodiciteFacturationMois: 3, terme: 'A_ECHOIR' });
      const motif = 'TEST motif valide';
      for (const [quoi, corps] of [
        ['client', { clientId: autreClient.id }], ['client inchangé', { clientId: client.id }], ['type', { type: 'MAINTENANCE' }], ['type inchangé', { type: 'ABONNEMENT' }],
        ['date de début', { dateDebut: '01-02-2027' }], ['date de début inchangée', { dateDebut: '15-01-2027' }], ['client avec un libellé', { clientId: autreClient.id, libelle: 'TEST Libellé avec client' }],
      ]) await sansEcriture(() => modifier(contrat.id, { ...corps, motif }), 400, REFUS.figes, `champ figé : ${quoi}`);
      await sansEcriture(() => modifier(contrat.id, { statut: 'TERMINE', motif }), 400, REFUS.statutParModification, 'statut envoyé');
      await sansEcriture(() => modifier(contrat.id, { statut: 'ACTIF', libelle: 'TEST Libellé avec statut', motif }), 400, REFUS.statutParModification, 'statut envoyé avec un libellé');
      // Sous-lot I-4a : commercialId n'est plus un champ inconnu (sa propre route, refus prouvé par commissions-contrats-donnees.test.mjs) ;
      // le champ non modifiable du cas « champ inconnu » est désormais l'auteur du contrat.
      for (const [quoi, corps] of [['motif seul', { motif }], ['corps vide', {}], ['champ inconnu', { createdById: comptes.COM.id, motif }], ['date d’engagement inconnue', { dateFinEngagement: '01-01-2029', motif }]]) {
        await sansEcriture(() => modifier(contrat.id, corps), 400, REFUS.aucuneModification, `aucun champ modifiable : ${quoi}`);
      }
      for (const [quoi, valeur] of [['absent', undefined], ['vide', ''], ['de 2 caractères', 'ab'], ['de 501 caractères', 'x'.repeat(501)], ['avec un caractère de contrôle', 'TEST\u0000motif'], ['non textuel', 42]]) {
        await sansEcriture(() => modifier(contrat.id, { libelle: 'TEST Libellé sans motif valide', ...(valeur === undefined ? {} : { motif: valeur }) }), 400, REFUS.motif, `motif ${quoi}`);
      }
      for (const [quoi, corps, message] of [
        ['libellé trop court', { libelle: 'ab' }, REFUS.libelle], ['date de signature impossible', { dateSignature: '31-02-2026' }, REFUS.dateSignature],
        ['périodicité de 2 mois', { periodiciteFacturationMois: 2 }, REFUS.periodicite], ['périodicité vide', { periodiciteFacturationMois: null }, REFUS.periodicite],
        ['terme inconnu', { terme: 'MENSUEL' }, REFUS.terme], ['engagement de 61 mois', { dureeEngagementMois: 61 }, REFUS.engagement(12, 60)], ['engagement de 11 mois', { dureeEngagementMois: 11 }, REFUS.engagement(12, 60)],
      ]) await sansEcriture(() => modifier(contrat.id, { ...corps, motif }), 400, message, `valeur invalide : ${quoi}`);
      await sansEcriture(() => modifier(randomUUID(), { libelle: 'TEST Libellé introuvable', motif }), 404, REFUS.introuvable, 'contrat inexistant');
      for (const [quoi, corps] of [['libellé identique', { libelle: contrat.libelle }], ['périodicité identique', { periodiciteFacturationMois: 3 }], ['terme identique', { terme: 'A_ECHOIR' }],
        ['engagement et reconduction identiques', { dureeEngagementMois: 24, reconductionTacite: true }], ['date de signature déjà vide', { dateSignature: null }]]) {
        await sansEcriture(() => modifier(contrat.id, { ...corps, motif }), 409, REFUS.inchange, `sans effet : ${quoi}`);
      }
      // Version : celle de la fiche lue passe, une version périmée est refusée.
      const lu = await ok(appeler('get', `/contrats-recurrents/${contrat.id}`));
      await sansEcriture(() => modifier(contrat.id, { libelle: 'TEST Libellé d’une version périmée', motif, expectedUpdatedAt: new Date(Date.parse(lu.updatedAt) - 1000).toISOString() }), 409, REFUS.perime, 'version périmée');
      const maj = await ok(modifier(contrat.id, { libelle: 'TEST Libellé de la version lue', motif, expectedUpdatedAt: lu.updatedAt }));
      await sansEcriture(() => modifier(contrat.id, { libelle: 'TEST Libellé de l’ancienne version', motif, expectedUpdatedAt: lu.updatedAt }), 409, REFUS.perime, 'version lue avant la dernière modification');
      assert.notEqual(maj.updatedAt, lu.updatedAt, 'la modification change la version');
      // Terminé, annulé : plus aucune modification, même valide.
      for (const statut of ['TERMINE', 'ANNULE']) {
        const ferme = await creerRecurrent(client.id);
        await ok(changerStatut(ferme.id, { statut, motif: `TEST passage à ${statut}` }));
        await sansEcriture(() => modifier(ferme.id, { libelle: 'TEST Libellé d’un contrat fermé', motif }), 409, REFUS.terminal, `contrat ${statut}`);
        await sansEcriture(() => modifier(ferme.id, { periodiciteFacturationMois: 12, motif }), 409, REFUS.terminal, `contrat ${statut}, option`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Clôture et annulation (cadrage v2 : terminaux motivés, journalisés ; aucune cascade vers le contrat de maintenance).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une clôture journalisée ANNULATION ou l'inverse ; une entrée sans motif ; un « avant » d'une autre forme que
    // l'« après » (sans le client ni le contrat de maintenance rattaché) ; un statut terminal qui se rouvre,
    // ou passe de terminé à annulé ; un retour à ACTIF ; une cascade sur le contrat de maintenance rattaché (statut,
    // lien, journal) ; une autre table écrite ; un contrat de maintenance terminé qui bloquerait la clôture ou l'annulation,
    // ou qui serait détaché par elles (il reste rattaché comme historique).
    // Lot K-1a-3 (#710, N1 ; consigne des tests de K-1a-3, point 2) : jusqu'à ce lot, le contrat de maintenance restait
    // rattaché actif ; il est désormais clôturé avant la clôture ou l'annulation du contrat récurrent, qu'un contrat de
    // maintenance actif ou suspendu bloque (test suivant).
    test('clôture (TERMINE, entrée CLOTURE) et annulation (ANNULE, entrée ANNULATION) par chaque compte admis, motivées, avec un contrat de maintenance rattaché puis clôturé : il reste rattaché et terminé, inchangé, son journal aussi', async () => {
      const client = await creerClient('statut');
      for (const [compte, auth, auteur] of ADMIS()) {
        for (const [statut, action] of [['TERMINE', 'CLOTURE'], ['ANNULE', 'ANNULATION']]) {
          const contrat = await creerRecurrent(client.id);
          const maintenance = await creerMaintenance(client.id, `statut ${compte} ${statut}`);
          await ok(rattacher(contrat.id, maintenance.id));
          await ok(appeler('patch', `/contrats-maintenance/${maintenance.id}/statut`, { statut: 'TERMINE', motif: 'TEST clôture du contrat de maintenance avant celle du contrat récurrent' }));
          const maintenanceAvant = json(await ligneMaintenance(maintenance.id));
          assert.deepEqual([maintenanceAvant.statut, maintenanceAvant.contratRecurrentId], ['TERMINE', contrat.id], `${compte} ${statut} : contrat de maintenance terminé, toujours rattaché`);
          const avant = await ficheContrat(contrat.id);
          assert.deepEqual(avant.contratMaintenance, { id: maintenance.id, titre: maintenance.titre, statut: 'TERMINE' }, `${compte} ${statut} : fiche lue avant, contrat de maintenance compris`);
          const motif = `TEST ${action} par ${compte}`;
          const { res, tables, nouvelles } = await ecritureAdmise(() => changerStatut(contrat.id, { statut, motif: ` ${motif} ` }, auth), 200, `${compte} : ${statut}`);
          assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${compte} ${statut} : seuls le contrat et son journal sont écrits`);
          assert.equal(res.body.statut, statut);
          assert.equal((await ligneContrat(contrat.id)).statut, statut, `${compte} ${statut} : statut relu en base`);
          assert.deepEqual(res.body.contratMaintenance, { id: maintenance.id, titre: maintenance.titre, statut: 'TERMINE' }, `${compte} ${statut} : le contrat de maintenance reste rattaché et terminé`);
          assert.deepEqual(json(await ligneMaintenance(maintenance.id)), maintenanceAvant, `${compte} ${statut} : contrat de maintenance inchangé`);
          assert.equal(nouvelles.length, 1, `${compte} ${statut} : une seule entrée, aucune au journal du contrat de maintenance`);
          assert.deepEqual(contenu(nouvelles[0]), entreeRecurrent(contrat.id, action, auteur, avant, res.body, motif), `${compte} ${statut} : entrée`);
        }
      }
    });

    // Lot K-1a-3 (#710, N1 ; consigne des tests de K-1a-3, point 2 ; choix par défaut, le plus restrictif, à confirmer) : un
    // contrat de maintenance actif ou suspendu rattaché ne pourrait plus être détaché d'un contrat récurrent terminal, ni
    // rattaché à un autre ; la clôture et l'annulation attendent qu'il soit détaché ou clôturé. Écarte : un refus limité à la
    // clôture (l'annulation laisserait le même contrat de maintenance bloqué) ; un refus limité au contrat de maintenance
    // actif (un contrat suspendu se réactive) ; un refus propre à un type de compte ; un refus qui écrirait (statut, lien,
    // journal) ; une clôture du contrat de maintenance, ou un détachement, faits en cascade au lieu du refus ; un refus qui
    // persisterait après le détachement ou la clôture du contrat de maintenance ; un détachement implicite à la clôture.
    test('clôture et annulation refusées 409 « Un contrat de maintenance actif ou suspendu est rattaché : détachez-le ou clôturez-le d’abord. » à chaque compte admis, contrat de maintenance rattaché actif puis suspendu, sans rien écrire ; admises après son détachement ou sa clôture', async () => {
      const client = await creerClient('maintenance vivante');
      for (const [compte, auth] of ADMIS()) {
        for (const statut of ['TERMINE', 'ANNULE']) {
          const contrat = await creerRecurrent(client.id);
          const maintenance = await creerMaintenance(client.id, `vivante ${compte} ${statut}`);
          await ok(rattacher(contrat.id, maintenance.id));
          await sansEcriture(() => changerStatut(contrat.id, { statut, motif: `TEST ${statut} refusé par ${compte}, contrat de maintenance actif` }, auth), 409, REFUS.maintenanceVivante, `${compte} ${statut}, contrat de maintenance actif`);
          await ok(appeler('patch', `/contrats-maintenance/${maintenance.id}/statut`, { statut: 'SUSPENDU', motif: 'TEST suspension du contrat de maintenance' }));
          await sansEcriture(() => changerStatut(contrat.id, { statut, motif: `TEST ${statut} refusé par ${compte}, contrat de maintenance suspendu` }, auth), 409, REFUS.maintenanceVivante, `${compte} ${statut}, contrat de maintenance suspendu`);
          const [recurrent, visites] = [await ligneContrat(contrat.id), await ligneMaintenance(maintenance.id)];
          assert.deepEqual([recurrent.statut, visites.statut, visites.contratRecurrentId], ['ACTIF', 'SUSPENDU', contrat.id], `${compte} ${statut} : rien n’a bougé`);
        }
      }
      for (const [statut, action] of [['TERMINE', 'CLOTURE'], ['ANNULE', 'ANNULATION']]) {
        // Détaché (le contrat de maintenance reste actif, libre) : admise, sans toucher au contrat de maintenance.
        const detache = await creerRecurrent(client.id);
        const libre = await creerMaintenance(client.id, `détaché avant ${statut}`);
        await ok(rattacher(detache.id, libre.id));
        await sansEcriture(() => changerStatut(detache.id, { statut, motif: `TEST ${statut} avant détachement` }), 409, REFUS.maintenanceVivante, `${statut} avant détachement`);
        await ok(detacher(detache.id));
        const libreAvant = json(await ligneMaintenance(libre.id));
        const apresDetachement = await ecritureAdmise(() => changerStatut(detache.id, { statut, motif: `TEST ${statut} après détachement` }), 200, `${statut} après détachement`);
        assert.deepEqual(apresDetachement.tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${statut} après détachement : tables écrites`);
        assert.deepEqual([apresDetachement.res.body.statut, apresDetachement.res.body.contratMaintenance], [statut, null], `${statut} après détachement : réponse`);
        assert.deepEqual(apresDetachement.nouvelles.map((e) => [e.cible, e.action]), [['CONTRAT_RECURRENT', action]], `${statut} après détachement : une seule entrée`);
        assert.deepEqual(json(await ligneMaintenance(libre.id)), libreAvant, `${statut} après détachement : contrat de maintenance libre inchangé`);
        assert.equal(libreAvant.statut, 'ACTIF');
        // Suspendu, puis clôturé : admise, le contrat de maintenance reste rattaché, terminé.
        const clos = await creerRecurrent(client.id);
        const suspendu = await creerMaintenance(client.id, `clôturé avant ${statut}`);
        await ok(rattacher(clos.id, suspendu.id));
        await ok(appeler('patch', `/contrats-maintenance/${suspendu.id}/statut`, { statut: 'SUSPENDU', motif: 'TEST suspension du contrat de maintenance' }));
        await sansEcriture(() => changerStatut(clos.id, { statut, motif: `TEST ${statut} avant clôture du contrat de maintenance` }), 409, REFUS.maintenanceVivante, `${statut}, contrat de maintenance suspendu`);
        await ok(appeler('patch', `/contrats-maintenance/${suspendu.id}/statut`, { statut: 'TERMINE', motif: 'TEST clôture du contrat de maintenance suspendu' }));
        const apresCloture = await ecritureAdmise(() => changerStatut(clos.id, { statut, motif: `TEST ${statut} après clôture du contrat de maintenance` }), 200, `${statut} après clôture du contrat de maintenance`);
        assert.deepEqual(apresCloture.tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${statut} après clôture du contrat de maintenance : tables écrites`);
        assert.deepEqual(apresCloture.res.body.contratMaintenance, { id: suspendu.id, titre: suspendu.titre, statut: 'TERMINE' }, `${statut} : rattaché, terminé`);
        assert.equal((await ligneMaintenance(suspendu.id)).contratRecurrentId, clos.id, `${statut} : lien gardé`);
      }
    });

    // Lot K-1a-3 (#710, N1) : un contrat de maintenance annulé avec son devis ne se modifie plus et ne se détache pas
    // (déclencheur contrat_annule_fige) ; il reste rattaché comme historique et ne bloque pas. Écarte : un refus étendu au
    // contrat de maintenance annulé (le contrat récurrent resterait bloqué pour toujours) ; une écriture du contrat de
    // maintenance annulé (lien retiré, ou 500 du déclencheur) ; une seconde entrée.
    test('clôture et annulation admises avec un contrat de maintenance rattaché puis annulé avec son devis : 200, il reste rattaché, annulé et inchangé, une seule entrée', async () => {
      for (const [statut, action] of [['TERMINE', 'CLOTURE'], ['ANNULE', 'ANNULATION']]) {
        const annule = await maintenanceDeDevis(`annulé puis ${statut}`);
        const contrat = await creerRecurrent(annule.client.id);
        await ok(rattacher(contrat.id, annule.maintenance.id));
        await ok(appeler('post', `/devis/${annule.devis.id}/annulation`, { motif: 'TEST annulation du devis d’un contrat rattaché' }));
        const maintenanceAvant = json(await ligneMaintenance(annule.maintenance.id));
        assert.deepEqual([maintenanceAvant.statut, maintenanceAvant.contratRecurrentId], ['ANNULE', contrat.id], `${statut} : contrat de maintenance annulé, toujours rattaché`);
        const avant = await ficheContrat(contrat.id);
        const motif = `TEST ${action} avec un contrat de maintenance annulé avec son devis`;
        const { res, tables, nouvelles } = await ecritureAdmise(() => changerStatut(contrat.id, { statut, motif }, comptes.AT.auth), 200, `${statut} avec un contrat de maintenance annulé`);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${statut} : seuls le contrat et son journal sont écrits`);
        assert.equal(res.body.statut, statut);
        assert.deepEqual(res.body.contratMaintenance, { id: annule.maintenance.id, titre: annule.maintenance.titre, statut: 'ANNULE' }, `${statut} : rattaché, annulé`);
        assert.deepEqual(json(await ligneMaintenance(annule.maintenance.id)), maintenanceAvant, `${statut} : contrat de maintenance inchangé`);
        assert.equal(nouvelles.length, 1, `${statut} : une seule entrée`);
        assert.deepEqual(contenu(nouvelles[0]), entreeRecurrent(contrat.id, action, comptes.AT, avant, res.body, motif), `${statut} : entrée`);
      }
    });

    // Écarte : un statut ACTIF, SUSPENDU ou en minuscules accepté ; un changement sans motif ; un contrat inexistant ; un
    // contrat terminé rouvert, annulé après coup, ou un contrat annulé clôturé.
    test('changement de statut refusé sans écriture : statut ACTIF, SUSPENDU, en minuscules ou absent (400), motif absent ou trop court (400), contrat inexistant (404), depuis TERMINE ou ANNULE (409)', async () => {
      const client = await creerClient('refus de statut');
      const contrat = await creerRecurrent(client.id);
      for (const statut of ['ACTIF', 'SUSPENDU', 'termine', '', undefined]) {
        await sansEcriture(() => changerStatut(contrat.id, { ...(statut === undefined ? {} : { statut }), motif: 'TEST motif valide' }), 400, REFUS.statutInvalide, `statut ${JSON.stringify(statut)}`);
      }
      for (const motif of [undefined, '', 'ok', '\u0007\u0007\u0007']) {
        await sansEcriture(() => changerStatut(contrat.id, { statut: 'TERMINE', ...(motif === undefined ? {} : { motif }) }), 400, REFUS.motif, `motif ${JSON.stringify(motif)}`);
      }
      await sansEcriture(() => changerStatut(randomUUID(), { statut: 'TERMINE', motif: 'TEST motif valide' }), 404, REFUS.introuvable, 'contrat inexistant');
      for (const depuis of ['TERMINE', 'ANNULE']) {
        const ferme = await creerRecurrent(client.id);
        await ok(changerStatut(ferme.id, { statut: depuis, motif: `TEST passage à ${depuis}` }));
        for (const vers of ['TERMINE', 'ANNULE']) {
          await sansEcriture(() => changerStatut(ferme.id, { statut: vers, motif: 'TEST second passage' }), 409, REFUS.statutTerminal, `de ${depuis} à ${vers}`);
        }
        await sansEcriture(() => changerStatut(ferme.id, { statut: 'ACTIF', motif: 'TEST réouverture' }), 400, REFUS.statutInvalide, `de ${depuis} à ACTIF`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Rattachement et détachement d'un contrat de maintenance (option A ; réponses du 28-11-2026 à NK-01 et NK-02 ; cadrage
    // v2, « Rattachement »).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : un rattachement journalisé d'un seul côté ; une entrée sans motif ; un lien posé sur le contrat récurrent
    // au lieu du contrat de maintenance ; un type MAINTENANCE seul admis (l'abonnement avec visites l'est aussi, NK-01) ;
    // une écriture du contrat récurrent lui-même (son updatedAt) ; un « après » du contrat de maintenance sans le lien.
    test('rattachement par chaque compte admis, d’un abonnement ou d’un contrat de type maintenance : 200, lien posé sur le contrat de maintenance, entrée RATTACHEMENT_MAINTENANCE au journal du contrat récurrent et RATTACHEMENT_CONTRAT_RECURRENT à celui du contrat de maintenance, même motif ; seuls le contrat de maintenance et le journal écrits', async () => {
      const client = await creerClient('rattachement');
      for (const [compte, auth, auteur] of ADMIS()) {
        for (const type of ['ABONNEMENT', 'MAINTENANCE']) {
          const contrat = await creerRecurrent(client.id, { type });
          const maintenance = await creerMaintenance(client.id, `rattachement ${compte} ${type}`);
          const maintenanceAvant = json(await ligneMaintenance(maintenance.id));
          const contratAvant = json(await ligneContrat(contrat.id));
          const motif = `TEST rattachement par ${compte} (${type})`;
          const { res, tables, nouvelles } = await ecritureAdmise(() => rattacher(contrat.id, maintenance.id, `  ${motif} `, auth), 200, `${compte} ${type}`);
          assert.deepEqual(tables, ['ContratMaintenance', 'JournalSaisieChantier'], `${compte} ${type} : tables écrites`);
          assert.deepEqual(res.body.contratMaintenance, { id: maintenance.id, titre: maintenance.titre, statut: 'ACTIF' }, `${compte} ${type} : réponse`);
          assert.deepEqual(json(await ligneContrat(contrat.id)), contratAvant, `${compte} ${type} : contrat récurrent inchangé`);
          const maintenanceApres = json(await ligneMaintenance(maintenance.id));
          assert.deepEqual(sans(maintenanceApres, ['updatedAt']), { ...sans(maintenanceAvant, ['updatedAt']), contratRecurrentId: contrat.id }, `${compte} ${type} : seul le lien change`);
          assert.equal(nouvelles.length, 2, `${compte} ${type} : deux entrées`);
          const duRecurrent = nouvelles.find((e) => e.cible === 'CONTRAT_RECURRENT');
          const duMaintenance = nouvelles.find((e) => e.cible === 'CONTRAT');
          assert.deepEqual(contenu(duRecurrent), entreeRecurrent(contrat.id, 'RATTACHEMENT_MAINTENANCE', auteur, { contratMaintenance: null }, { contratMaintenance: { id: maintenance.id, titre: maintenance.titre } }, motif), `${compte} ${type} : entrée du contrat récurrent`);
          assert.deepEqual(contenu(duMaintenance), entreeMaintenance(maintenance.id, 'RATTACHEMENT_CONTRAT_RECURRENT', auteur, maintenanceAvant, maintenanceApres, motif), `${compte} ${type} : entrée du contrat de maintenance`);
        }
      }
    });

    // Écarte : un rattachement sans motif ou sans contrat de maintenance ; un identifiant non textuel accepté ; un contrat
    // récurrent inexistant, terminé ou annulé ; un contrat de maintenance inexistant, d'un autre client, suspendu, terminé,
    // annulé ou au brouillon ; un second lien d'un côté ou de l'autre ; un rattachement répété journalisé deux fois.
    test('rattachement refusé sans écriture : motif ou contrat de maintenance absent (400), contrat récurrent inexistant (404), terminé ou annulé (409), contrat de maintenance inexistant (404), déjà rattaché à ce contrat ou à un autre, contrat récurrent déjà pourvu, autre client, contrat de maintenance suspendu, terminé, annulé ou au brouillon (409)', async () => {
      const client = await creerClient('refus de rattachement');
      const autreClient = await creerClient('autre client du rattachement');
      const contrat = await creerRecurrent(client.id);
      const libre = await creerMaintenance(client.id, 'libre');
      await sansEcriture(() => appeler('post', `/contrats-recurrents/${contrat.id}/rattachement`, { contratMaintenanceId: libre.id }), 400, REFUS.motif, 'motif absent');
      await sansEcriture(() => rattacher(contrat.id, libre.id, 'ok'), 400, REFUS.motif, 'motif trop court');
      for (const [quoi, valeur] of [['absent', undefined], ['vide', ''], ['numérique', 12], ['tableau', [libre.id]]]) {
        await sansEcriture(() => appeler('post', `/contrats-recurrents/${contrat.id}/rattachement`, { ...(valeur === undefined ? {} : { contratMaintenanceId: valeur }), motif: 'TEST motif valide' }), 400, REFUS.maintenanceAbsente, `contrat de maintenance ${quoi}`);
      }
      await sansEcriture(() => rattacher(randomUUID(), libre.id), 404, REFUS.introuvable, 'contrat récurrent inexistant');
      await sansEcriture(() => rattacher(contrat.id, randomUUID()), 404, REFUS.maintenanceIntrouvable, 'contrat de maintenance inexistant');
      const dAutreClient = await creerMaintenance(autreClient.id, 'autre client');
      await sansEcriture(() => rattacher(contrat.id, dAutreClient.id), 409, REFUS.autreClient, 'contrat de maintenance d’un autre client');
      for (const statut of ['SUSPENDU', 'TERMINE']) {
        const maintenance = await creerMaintenance(client.id, statut);
        await ok(appeler('patch', `/contrats-maintenance/${maintenance.id}/statut`, { statut, motif: `TEST passage à ${statut}` }));
        await sansEcriture(() => rattacher(contrat.id, maintenance.id), 409, REFUS.maintenanceNonActive, `contrat de maintenance ${statut}`);
      }
      // Brouillon : statut posé en base (aucune route n'y mène aujourd'hui ; le modèle le connaît).
      const brouillon = await creerMaintenance(client.id, 'brouillon');
      await prisma.contratMaintenance.update({ where: { id: brouillon.id }, data: { statut: 'BROUILLON' } });
      await sansEcriture(() => rattacher(contrat.id, brouillon.id), 409, REFUS.maintenanceNonActive, 'contrat de maintenance au brouillon');
      // Annulé avec son devis.
      const annule = await maintenanceDeDevis('annulé avant rattachement');
      await ok(appeler('post', `/devis/${annule.devis.id}/annulation`, { motif: 'TEST annulation du devis du contrat' }));
      assert.equal((await ligneMaintenance(annule.maintenance.id)).statut, 'ANNULE');
      const contratDuClientAnnule = await creerRecurrent(annule.client.id);
      await sansEcriture(() => rattacher(contratDuClientAnnule.id, annule.maintenance.id), 409, REFUS.maintenanceNonActive, 'contrat de maintenance annulé');
      // Liens existants.
      await ok(rattacher(contrat.id, libre.id));
      await sansEcriture(() => rattacher(contrat.id, libre.id), 409, REFUS.dejaCeContrat, 'déjà rattaché à ce contrat');
      const autreRecurrent = await creerRecurrent(client.id);
      await sansEcriture(() => rattacher(autreRecurrent.id, libre.id), 409, REFUS.dejaUnAutre, 'déjà rattaché à un autre contrat récurrent');
      const second = await creerMaintenance(client.id, 'second');
      await sansEcriture(() => rattacher(contrat.id, second.id), 409, REFUS.recurrentDejaRattache, 'contrat récurrent déjà pourvu');
      // Contrat récurrent terminé ou annulé.
      for (const statut of ['TERMINE', 'ANNULE']) {
        const ferme = await creerRecurrent(client.id);
        await ok(changerStatut(ferme.id, { statut, motif: `TEST passage à ${statut}` }));
        const pourFerme = await creerMaintenance(client.id, `pour ${statut}`);
        await sansEcriture(() => rattacher(ferme.id, pourFerme.id), 409, REFUS.terminal, `contrat récurrent ${statut}`);
      }
    });

    // Écarte : un détachement journalisé d'un seul côté ou sans motif ; un lien laissé en place ; un détachement refusé
    // pour un contrat de maintenance suspendu ou terminé (seule l'annulation avec le devis le fige) ; un détachement d'un
    // contrat annulé (déclencheur contrat_annule_fige) accepté ; un contrat récurrent terminé détaché.
    test('détachement par chaque compte admis : 200, lien retiré, entrées DETACHEMENT_MAINTENANCE et DETACHEMENT_CONTRAT_RECURRENT, même motif ; contrat de maintenance suspendu ou terminé détachable ; refus sans écriture : motif (400), inexistant (404), terminé ou annulé (409), rien de rattaché (409), contrat de maintenance annulé avec son devis (409)', async () => {
      const client = await creerClient('détachement');
      for (const [compte, auth, auteur] of ADMIS()) {
        const contrat = await creerRecurrent(client.id);
        const maintenance = await creerMaintenance(client.id, `détachement ${compte}`);
        await ok(rattacher(contrat.id, maintenance.id));
        const maintenanceAvant = json(await ligneMaintenance(maintenance.id));
        const motif = `TEST détachement par ${compte}`;
        const { res, tables, nouvelles } = await ecritureAdmise(() => detacher(contrat.id, ` ${motif}  `, auth), 200, `détachement par ${compte}`);
        assert.deepEqual(tables, ['ContratMaintenance', 'JournalSaisieChantier'], `${compte} : tables écrites`);
        assert.equal(res.body.contratMaintenance, null, `${compte} : réponse sans contrat de maintenance`);
        const maintenanceApres = json(await ligneMaintenance(maintenance.id));
        assert.deepEqual(sans(maintenanceApres, ['updatedAt']), { ...sans(maintenanceAvant, ['updatedAt']), contratRecurrentId: null }, `${compte} : seul le lien est retiré`);
        assert.equal(nouvelles.length, 2, `${compte} : deux entrées`);
        assert.deepEqual(contenu(nouvelles.find((e) => e.cible === 'CONTRAT_RECURRENT')), entreeRecurrent(contrat.id, 'DETACHEMENT_MAINTENANCE', auteur, { contratMaintenance: { id: maintenance.id, titre: maintenance.titre } }, { contratMaintenance: null }, motif), `${compte} : entrée du contrat récurrent`);
        assert.deepEqual(contenu(nouvelles.find((e) => e.cible === 'CONTRAT')), entreeMaintenance(maintenance.id, 'DETACHEMENT_CONTRAT_RECURRENT', auteur, maintenanceAvant, maintenanceApres, motif), `${compte} : entrée du contrat de maintenance`);
      }
      for (const statut of ['SUSPENDU', 'TERMINE']) {
        const contrat = await creerRecurrent(client.id);
        const maintenance = await creerMaintenance(client.id, `détachement ${statut}`);
        await ok(rattacher(contrat.id, maintenance.id));
        await ok(appeler('patch', `/contrats-maintenance/${maintenance.id}/statut`, { statut, motif: `TEST passage à ${statut}` }));
        const { tables } = await ecritureAdmise(() => detacher(contrat.id), 200, `détachement d’un contrat de maintenance ${statut}`);
        assert.deepEqual(tables, ['ContratMaintenance', 'JournalSaisieChantier']);
        assert.deepEqual([(await ligneMaintenance(maintenance.id)).contratRecurrentId, (await ligneMaintenance(maintenance.id)).statut], [null, statut], `${statut} : lien retiré, statut gardé`);
      }
      const seul = await creerRecurrent(client.id);
      await sansEcriture(() => appeler('post', `/contrats-recurrents/${seul.id}/detachement`, {}), 400, REFUS.motif, 'motif absent');
      await sansEcriture(() => detacher(randomUUID()), 404, REFUS.introuvable, 'contrat récurrent inexistant');
      await sansEcriture(() => detacher(seul.id), 409, REFUS.aucunRattache, 'rien de rattaché');
      // Contrat récurrent terminé ou annulé : depuis le lot K-1a-3 (#710, N1), il ne se ferme qu'une fois son contrat de
      // maintenance clôturé ou détaché ; clôturé ici, il reste rattaché, et le détachement est refusé (contrat terminal).
      for (const statut of ['TERMINE', 'ANNULE']) {
        const ferme = await creerRecurrent(client.id);
        const visites = await creerMaintenance(client.id, `détachement ${statut}`);
        await ok(rattacher(ferme.id, visites.id));
        await ok(appeler('patch', `/contrats-maintenance/${visites.id}/statut`, { statut: 'TERMINE', motif: 'TEST clôture du contrat de maintenance' }));
        await ok(changerStatut(ferme.id, { statut, motif: `TEST passage à ${statut}` }));
        await sansEcriture(() => detacher(ferme.id), 409, REFUS.terminal, `contrat récurrent ${statut}`);
        assert.equal((await ligneMaintenance(visites.id)).contratRecurrentId, ferme.id, `contrat récurrent ${statut} : le contrat de maintenance clôturé reste rattaché`);
      }
      // Contrat de maintenance rattaché, puis annulé avec son devis : il reste rattaché, figé.
      const annule = await maintenanceDeDevis('annulé après rattachement');
      const contrat = await creerRecurrent(annule.client.id);
      await ok(rattacher(contrat.id, annule.maintenance.id));
      await ok(appeler('post', `/devis/${annule.devis.id}/annulation`, { motif: 'TEST annulation du devis d’un contrat rattaché' }));
      assert.deepEqual([(await ligneMaintenance(annule.maintenance.id)).statut, (await ligneMaintenance(annule.maintenance.id)).contratRecurrentId], ['ANNULE', contrat.id], 'contrat de maintenance annulé, toujours rattaché');
      await sansEcriture(() => detacher(contrat.id), 409, REFUS.maintenanceAnnulee, 'contrat de maintenance annulé avec son devis');
    });

    // Concurrence (consigne, point 1 : « deux rattachements du même contrat de maintenance en parallèle : un seul
    // réussit »). Une transaction de test tient la ligne disputée (FOR UPDATE) ; les deux requêtes partent et attendent
    // toutes deux ce verrou (constaté par pg_blocking_pids) ; la transaction est alors validée sans rien changer. Écarte :
    // deux liens posés (un contrat de maintenance pour deux contrats récurrents, ou l'inverse) ; deux réussites ; un 500 ;
    // des entrées écrites pour le perdant.
    const enConcurrence = async (table, idTenu, lancer) => {
      let reponses;
      await prisma.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        await tx.$queryRawUnsafe(`SELECT "id" FROM "${table}" WHERE "id" = $1 FOR UPDATE`, idTenu);
        reponses = Promise.all(lancer().map((p) => p.then((r) => r)));
        // La première requête attend la transaction de test ; la seconde attend la première (verrou de la ligne) : chacune
        // est bloquée par une autre session de la base.
        let enAttente = 0;
        for (let tour = 0; tour < 300 && enAttente < 2; tour += 1) {
          enAttente = (await prisma.$queryRaw`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND pid <> ${pid}::int AND cardinality(pg_blocking_pids(pid)) > 0`)[0].n;
          if (enAttente < 2) await new Promise((r) => setTimeout(r, 20));
        }
        assert.equal(enAttente, 2, 'les deux rattachements attendent la ligne tenue');
        const tenus = (await prisma.$queryRaw`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND ${pid}::int = ANY(pg_blocking_pids(pid))`)[0].n;
        assert.ok(tenus >= 1, 'au moins un rattachement attend la transaction de test');
      }, { timeout: 30_000, maxWait: 10_000 });
      return reponses;
    };
    test('concurrence : deux rattachements simultanés du même contrat de maintenance à deux contrats récurrents, puis de deux contrats de maintenance au même contrat récurrent ; un seul réussit (200), l’autre reçoit 409, un seul lien et deux entrées en base', async () => {
      const client = await creerClient('concurrence');
      for (let tour = 1; tour <= 3; tour += 1) {
        const [a, b] = [await creerRecurrent(client.id), await creerRecurrent(client.id)];
        const maintenance = await creerMaintenance(client.id, `concurrence ${tour}`);
        const journalAvant = await prisma.journalSaisieChantier.count();
        const resultats = await enConcurrence('ContratMaintenance', maintenance.id, () => [rattacher(a.id, maintenance.id, `TEST concurrence A ${tour}`), rattacher(b.id, maintenance.id, `TEST concurrence B ${tour}`)]);
        assert.deepEqual(trie(resultats.map((r) => r.status)), [200, 409], `tour ${tour} : ${resultats.map((r) => `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`).join(' / ')}`);
        const perdant = resultats.find((r) => r.status === 409);
        assert.equal(perdant.body.error, REFUS.dejaUnAutre, `tour ${tour} : refus du perdant`);
        const gagnant = resultats.find((r) => r.status === 200).body.id;
        assert.equal((await ligneMaintenance(maintenance.id)).contratRecurrentId, gagnant, `tour ${tour} : un seul lien, celui du gagnant`);
        assert.equal(await prisma.journalSaisieChantier.count(), journalAvant + 2, `tour ${tour} : deux entrées seulement`);
        assert.equal(await prisma.journalSaisieChantier.count({ where: { contratRecurrentId: gagnant === a.id ? b.id : a.id, action: 'RATTACHEMENT_MAINTENANCE' } }), 0, `tour ${tour} : aucune entrée pour le perdant`);
      }
      for (let tour = 1; tour <= 3; tour += 1) {
        const contrat = await creerRecurrent(client.id);
        const [m1, m2] = [await creerMaintenance(client.id, `concurrence inverse ${tour} 1`), await creerMaintenance(client.id, `concurrence inverse ${tour} 2`)];
        const journalAvant = await prisma.journalSaisieChantier.count();
        const resultats = await enConcurrence('ContratRecurrent', contrat.id, () => [rattacher(contrat.id, m1.id, `TEST concurrence 1 ${tour}`), rattacher(contrat.id, m2.id, `TEST concurrence 2 ${tour}`)]);
        assert.deepEqual(trie(resultats.map((r) => r.status)), [200, 409], `tour inverse ${tour}`);
        assert.equal(resultats.find((r) => r.status === 409).body.error, REFUS.recurrentDejaRattache, `tour inverse ${tour} : refus du perdant`);
        assert.equal(await prisma.contratMaintenance.count({ where: { contratRecurrentId: contrat.id } }), 1, `tour inverse ${tour} : un seul contrat de maintenance rattaché`);
        assert.equal(await prisma.journalSaisieChantier.count(), journalAvant + 2, `tour inverse ${tour} : deux entrées seulement`);
      }
    });

    // Audit des droits et de la sécurité de #709 (T1) : la modification et le changement de statut prennent le verrou du contrat
    // récurrent avant de le relire, comme le rattachement. Une transaction de test tient la ligne ; les deux requêtes partent
    // et l'attendent. Écarte : une modification perdue (deux éditeurs à la même version, deux réussites) ; une entrée du
    // journal dont l'« avant » ne serait pas l'état laissé par l'écriture validée juste avant ; un 500 (déclencheur
    // contrat_recurrent_fige) au lieu du 409 quand deux clôtures ou annulations se croisent.
    test('concurrence : deux modifications à la même version (une seule réussit, l’autre 409 « périmé »), deux modifications sans version (l’« avant » de la seconde est l’« après » de la première), une clôture et une annulation simultanées (une seule réussit, l’autre 409)', async () => {
      const client = await creerClient('concurrence modification');
      for (let tour = 1; tour <= 3; tour += 1) {
        const contrat = await creerRecurrent(client.id);
        const version = (await ligneContrat(contrat.id)).updatedAt.toISOString();
        const journalAvant = await prisma.journalSaisieChantier.count();
        const resultats = await enConcurrence('ContratRecurrent', contrat.id, () => [
          modifier(contrat.id, { libelle: `TEST Libellé concurrent ${tour}`, expectedUpdatedAt: version, motif: `TEST concurrence à la même version A ${tour}` }),
          modifier(contrat.id, { terme: 'ECHU', expectedUpdatedAt: version, motif: `TEST concurrence à la même version B ${tour}` }),
        ]);
        assert.deepEqual(trie(resultats.map((r) => r.status)), [200, 409], `version, tour ${tour} : ${resultats.map((r) => `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`).join(' / ')}`);
        assert.equal(resultats.find((r) => r.status === 409).body.error, REFUS.perime, `version, tour ${tour} : refus du perdant`);
        assert.equal(await prisma.journalSaisieChantier.count(), journalAvant + 1, `version, tour ${tour} : une seule entrée`);
      }
      for (let tour = 1; tour <= 3; tour += 1) {
        const contrat = await creerRecurrent(client.id);
        const libelle = `TEST Libellé concurrent sans version ${tour}`;
        const [motifA, motifB] = [`TEST concurrence sans version A ${tour}`, `TEST concurrence sans version B ${tour}`];
        const resultats = await enConcurrence('ContratRecurrent', contrat.id, () => [
          modifier(contrat.id, { libelle, motif: motifA }),
          modifier(contrat.id, { terme: 'ECHU', motif: motifB }),
        ]);
        assert.deepEqual(resultats.map((r) => r.status), [200, 200], `sans version, tour ${tour}`);
        const ligne = await ligneContrat(contrat.id);
        assert.deepEqual([ligne.libelle, ligne.terme], [libelle, 'ECHU'], `sans version, tour ${tour} : les deux modifications gardées`);
        const [a] = await prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: contrat.id, motif: motifA } });
        const [b] = await prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: contrat.id, motif: motifB } });
        const bApresA = b.avant.libelle === libelle && b.avant.terme === 'A_ECHOIR' && a.avant.libelle === contrat.libelle && a.avant.terme === 'A_ECHOIR';
        const aApresB = a.avant.terme === 'ECHU' && a.avant.libelle === contrat.libelle && b.avant.libelle === contrat.libelle && b.avant.terme === 'A_ECHOIR';
        assert.ok(bApresA !== aApresB, `sans version, tour ${tour} : l’« avant » de la seconde entrée est l’« après » de la première (A : ${JSON.stringify([a.avant.libelle, a.avant.terme])}, B : ${JSON.stringify([b.avant.libelle, b.avant.terme])})`);
      }
      for (let tour = 1; tour <= 3; tour += 1) {
        const contrat = await creerRecurrent(client.id);
        const journalAvant = await prisma.journalSaisieChantier.count();
        const resultats = await enConcurrence('ContratRecurrent', contrat.id, () => [
          changerStatut(contrat.id, { statut: 'TERMINE', motif: `TEST clôture concurrente ${tour}` }),
          changerStatut(contrat.id, { statut: 'ANNULE', motif: `TEST annulation concurrente ${tour}` }),
        ]);
        assert.deepEqual(trie(resultats.map((r) => r.status)), [200, 409], `statut, tour ${tour} : ${resultats.map((r) => `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`).join(' / ')}`);
        assert.equal(resultats.find((r) => r.status === 409).body.error, REFUS.statutTerminal, `statut, tour ${tour} : refus du perdant`);
        assert.equal(await prisma.journalSaisieChantier.count(), journalAvant + 1, `statut, tour ${tour} : une seule entrée`);
      }
    });

    // Lot K-1a-3 (#710, N1 ; consigne des tests de K-1a-3, point 2 : « concurrence avec une clôture du contrat de maintenance
    // si utile ») : le statut du contrat de maintenance est relu sous son verrou, pris après celui du contrat récurrent, et
    // la jointure du contrat de maintenance est lue sous le verrou du contrat récurrent, que le détachement prend aussi. Une
    // transaction de test tient une ligne (FOR UPDATE) ; les requêtes partent l'une après l'autre, chacune attendant ce verrou
    // avant que la suivante parte (pg_blocking_pids), et sont servies dans leur ordre de départ (file d'attente du verrou de
    // ligne de PostgreSQL) ; la transaction de test est validée sans rien changer. Écarte : un statut du contrat de
    // maintenance lu avant son verrou, dans la jointure de la fiche (la clôture du contrat récurrent, partie après celle du
    // contrat de maintenance et servie après elle, serait refusée sur un « actif » périmé) ; un verrou du contrat de
    // maintenance absent (la clôture du contrat récurrent n'attendrait pas) ; un contrat de maintenance lu avant le verrou du
    // contrat récurrent (la clôture servie après un détachement le verrait encore rattaché) ; un 500 ; un contrat récurrent
    // terminal avec un contrat de maintenance encore actif ou suspendu rattaché.
    const enFile = async (table, idTenu, lanceurs) => {
      const reponses = [];
      await prisma.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        await tx.$queryRawUnsafe(`SELECT "id" FROM "${table}" WHERE "id" = $1 FOR UPDATE`, idTenu);
        for (const [rang, lancer] of lanceurs.entries()) {
          reponses.push(lancer().then((r) => r));
          let enAttente = 0;
          for (let tour = 0; tour < 300 && enAttente < rang + 1; tour += 1) {
            enAttente = (await prisma.$queryRaw`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND pid <> ${pid}::int AND cardinality(pg_blocking_pids(pid)) > 0`)[0].n;
            if (enAttente < rang + 1) await new Promise((r) => setTimeout(r, 20));
          }
          assert.equal(enAttente, rang + 1, `requête ${rang + 1} : elle attend la ligne tenue, derrière les précédentes`);
        }
      }, { timeout: 30_000, maxWait: 10_000 });
      return Promise.all(reponses);
    };
    const resume = (reponses) => reponses.map((r) => `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`).join(' / ');
    test('concurrence : la clôture du contrat récurrent servie après celle du contrat de maintenance passe (statut relu sous son verrou), servie avant elle est refusée ; servie après un détachement elle passe, avant lui elle est refusée ; jamais un contrat récurrent terminé avec un contrat de maintenance actif rattaché', async () => {
      const client = await creerClient('concurrence maintenance');
      const clotureMaintenance = (id) => appeler('patch', `/contrats-maintenance/${id}/statut`, { statut: 'TERMINE', motif: 'TEST clôture concurrente du contrat de maintenance' });
      for (let tour = 1; tour <= 2; tour += 1) {
        // Le contrat de maintenance est clôturé d'abord : la clôture du contrat récurrent, servie ensuite, passe.
        const contrat = await creerRecurrent(client.id);
        const maintenance = await creerMaintenance(client.id, `concurrence ${tour} a`);
        await ok(rattacher(contrat.id, maintenance.id));
        let journalAvant = await prisma.journalSaisieChantier.count();
        let [deLaMaintenance, duRecurrent] = await enFile('ContratMaintenance', maintenance.id, [
          () => clotureMaintenance(maintenance.id),
          () => changerStatut(contrat.id, { statut: 'TERMINE', motif: `TEST clôture servie après celle du contrat de maintenance ${tour}` }),
        ]);
        assert.deepEqual([deLaMaintenance.status, duRecurrent.status], [200, 200], `tour ${tour}, contrat de maintenance d’abord : ${resume([deLaMaintenance, duRecurrent])}`);
        assert.deepEqual(duRecurrent.body.contratMaintenance, { id: maintenance.id, titre: maintenance.titre, statut: 'TERMINE' }, `tour ${tour} : la clôture a relu le contrat de maintenance terminé`);
        assert.deepEqual([(await ligneContrat(contrat.id)).statut, (await ligneMaintenance(maintenance.id)).statut, (await ligneMaintenance(maintenance.id)).contratRecurrentId], ['TERMINE', 'TERMINE', contrat.id], `tour ${tour} : état final`);
        assert.equal(await prisma.journalSaisieChantier.count(), journalAvant + 2, `tour ${tour} : une entrée de chaque côté`);
        // Audit des droits de #715, R1 : l'« avant » de l'entrée CLOTURE porte le statut du contrat de maintenance relu sous son
        // verrou, celui sur lequel la clôture est décidée, et non celui lu avant ce verrou (« actif », périmé), qui ferait
        // croire à une clôture admise avec un contrat de maintenance actif, ou à une cascade sur lui. Écarte : un « avant »
        // tiré de la lecture faite avant le verrou du contrat de maintenance.
        const entreeCloture = await prisma.journalSaisieChantier.findFirst({ where: { contratRecurrentId: contrat.id, action: 'CLOTURE' } });
        const termine = { id: maintenance.id, titre: maintenance.titre, statut: 'TERMINE' };
        assert.deepEqual([entreeCloture.avant.statut, entreeCloture.avant.contratMaintenance, entreeCloture.apres.contratMaintenance], ['ACTIF', termine, termine], `tour ${tour} : « avant » et « après » de l’entrée CLOTURE`);
        // La clôture du contrat récurrent est servie d'abord : refusée, le contrat de maintenance actif étant rattaché ; la
        // clôture du contrat de maintenance passe ensuite, puis celle du contrat récurrent.
        const second = await creerRecurrent(client.id);
        const visites = await creerMaintenance(client.id, `concurrence ${tour} b`);
        await ok(rattacher(second.id, visites.id));
        journalAvant = await prisma.journalSaisieChantier.count();
        [duRecurrent, deLaMaintenance] = await enFile('ContratMaintenance', visites.id, [
          () => changerStatut(second.id, { statut: 'TERMINE', motif: `TEST clôture servie avant celle du contrat de maintenance ${tour}` }),
          () => clotureMaintenance(visites.id),
        ]);
        assert.deepEqual([duRecurrent.status, deLaMaintenance.status], [409, 200], `tour ${tour}, contrat récurrent d’abord : ${resume([duRecurrent, deLaMaintenance])}`);
        assert.equal(duRecurrent.body.error, REFUS.maintenanceVivante, `tour ${tour} : refus du contrat récurrent`);
        assert.deepEqual([(await ligneContrat(second.id)).statut, (await ligneMaintenance(visites.id)).statut], ['ACTIF', 'TERMINE'], `tour ${tour} : contrat récurrent resté actif`);
        assert.equal(await prisma.journalSaisieChantier.count(), journalAvant + 1, `tour ${tour} : seule l’entrée du contrat de maintenance`);
        await ok(changerStatut(second.id, { statut: 'TERMINE', motif: `TEST clôture après celle du contrat de maintenance ${tour}` }));
      }
      for (let tour = 1; tour <= 2; tour += 1) {
        // Détachement servi d'abord : la clôture, servie ensuite, relit le contrat sans contrat de maintenance et passe.
        const contrat = await creerRecurrent(client.id);
        const maintenance = await creerMaintenance(client.id, `concurrence détachement ${tour} a`);
        await ok(rattacher(contrat.id, maintenance.id));
        let journalAvant = await prisma.journalSaisieChantier.count();
        let [detachement, cloture] = await enFile('ContratRecurrent', contrat.id, [
          () => detacher(contrat.id, `TEST détachement concurrent ${tour}`),
          () => changerStatut(contrat.id, { statut: 'TERMINE', motif: `TEST clôture servie après le détachement ${tour}` }),
        ]);
        assert.deepEqual([detachement.status, cloture.status], [200, 200], `tour ${tour}, détachement d’abord : ${resume([detachement, cloture])}`);
        assert.equal(cloture.body.contratMaintenance, null, `tour ${tour} : la clôture a relu le contrat sans contrat de maintenance`);
        assert.deepEqual([(await ligneContrat(contrat.id)).statut, (await ligneMaintenance(maintenance.id)).contratRecurrentId, (await ligneMaintenance(maintenance.id)).statut], ['TERMINE', null, 'ACTIF'], `tour ${tour} : état final`);
        assert.equal(await prisma.journalSaisieChantier.count(), journalAvant + 3, `tour ${tour} : deux entrées du détachement, une de la clôture`);
        // Clôture servie d'abord : refusée ; le détachement passe ensuite.
        const second = await creerRecurrent(client.id);
        const visites = await creerMaintenance(client.id, `concurrence détachement ${tour} b`);
        await ok(rattacher(second.id, visites.id));
        journalAvant = await prisma.journalSaisieChantier.count();
        [cloture, detachement] = await enFile('ContratRecurrent', second.id, [
          () => changerStatut(second.id, { statut: 'TERMINE', motif: `TEST clôture servie avant le détachement ${tour}` }),
          () => detacher(second.id, `TEST détachement servi après la clôture ${tour}`),
        ]);
        assert.deepEqual([cloture.status, detachement.status], [409, 200], `tour ${tour}, clôture d’abord : ${resume([cloture, detachement])}`);
        assert.equal(cloture.body.error, REFUS.maintenanceVivante, `tour ${tour} : refus de la clôture`);
        assert.deepEqual([(await ligneContrat(second.id)).statut, (await ligneMaintenance(visites.id)).contratRecurrentId], ['ACTIF', null], `tour ${tour} : contrat actif, contrat de maintenance détaché`);
        assert.equal(await prisma.journalSaisieChantier.count(), journalAvant + 2, `tour ${tour} : seules les entrées du détachement`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Les routes des interventions, des visites et des contrats de maintenance n'exposent pas le contrat récurrent
    // (cadrage v3, T1) : au plus l'identifiant contratRecurrentId sur la ligne du contrat de maintenance.
    // ------------------------------------------------------------------------------------------------------------------

    // Parcourt une réponse JSON : aucune clé « contratRecurrent » ; aucun texte qui contienne le libellé du contrat
    // récurrent ; son identifiant seulement comme valeur de « contratRecurrentId » d'une ligne de contrat de maintenance
    // (objet qui porte « periodiciteMois ») ; ailleurs, « contratRecurrentId » vide (colonne du journal d'une autre cible).
    const sansContratRecurrent = (valeur, contrat, chemin, ecarts, parent = null, cle = null) => {
      if (Array.isArray(valeur)) { valeur.forEach((v, i) => sansContratRecurrent(v, contrat, `${chemin}[${i}]`, ecarts, parent, cle)); return; }
      if (valeur && typeof valeur === 'object') {
        for (const [k, v] of Object.entries(valeur)) {
          if (k === 'contratRecurrent') ecarts.push(`${chemin}.${k}`);
          if (k === 'contratRecurrentId' && v !== null && !Object.hasOwn(valeur, 'periodiciteMois')) ecarts.push(`${chemin}.${k} hors d’une ligne de contrat de maintenance`);
          sansContratRecurrent(v, contrat, `${chemin}.${k}`, ecarts, valeur, k);
        }
        return;
      }
      if (typeof valeur === 'string') {
        if (valeur.includes(contrat.libelle)) ecarts.push(`${chemin} : libellé du contrat récurrent`);
        if (valeur.includes(contrat.id) && !(cle === 'contratRecurrentId' && parent && Object.hasOwn(parent, 'periodiciteMois'))) ecarts.push(`${chemin} : identifiant du contrat récurrent`);
      }
    };
    // Écarte : un include du contrat récurrent (ou de ses options) dans les lectures d'une intervention, d'une visite ou
    // d'un contrat de maintenance, pour le technicien comme pour l'administration et l'assistante technique.
    test('les lectures des interventions et des visites par le technicien affecté, et celles des contrats de maintenance et des visites par l’administration et l’assistante technique, n’exposent jamais le contrat récurrent rattaché (au plus contratRecurrentId sur la ligne du contrat de maintenance)', async () => {
      const client = await creerClient('exposition');
      const maintenance = await creerMaintenance(client.id, 'exposition', { dateDebut: '01-03-2099' });
      const contrat = await creerRecurrent(client.id, { libelle: `TEST Abonnement à ne pas exposer ${suffixe()}`, type: 'MAINTENANCE' });
      await ok(rattacher(contrat.id, maintenance.id, 'TEST rattachement avant les lectures'));
      const visite = await ok(appeler('post', `/contrats-maintenance/${maintenance.id}/generer-intervention`, {}), 201);
      const fiche = await prisma.intervenant.create({ data: { nom: `TEST Fiche du technicien K-1a ${suffixe()}`, role: 'Technicien', tauxHoraireCharge: '40', userId: comptes.TECH.id } });
      const jour = jourCivilEntreprise(new Date(), FUSEAU).split('-').reverse().join('-');
      await ok(appeler('put', `/interventions/${visite.id}/planning`, { dateDebut: jour, creneau: 'JOURNEE', intervenantIds: [fiche.id] }));
      const lectures = [
        ['TECH', comptes.TECH.auth, '/interventions'], ['TECH', comptes.TECH.auth, `/interventions/${visite.id}`], ['TECH', comptes.TECH.auth, `/interventions/journee?jour=${jour}`],
        ['TECH', comptes.TECH.auth, `/interventions/${visite.id}/couts`],
        ['TECH', comptes.TECH.auth, `/planning/events?start=${jour}&end=${jour}`],
      ];
      for (const [compte, auth] of [['AD', comptes.AD.auth], ['AT', comptes.AT.auth]]) {
        lectures.push(
          [compte, auth, '/contrats-maintenance'], [compte, auth, `/contrats-maintenance/${maintenance.id}/journal-saisies`], [compte, auth, `/contrats-maintenance/${maintenance.id}/envois`],
          [compte, auth, '/interventions'], [compte, auth, `/interventions/${visite.id}`], [compte, auth, `/interventions/${visite.id}/journal-saisies`],
          [compte, auth, '/planning/interventions-a-planifier'], [compte, auth, `/planning/events?start=${jour}&end=${jour}`],
        );
      }
      lectures.push(['AD', comptes.AD.auth, `/contrats-maintenance/${maintenance.id}/marge`]);
      let ligneDuContrat = 0;
      for (const [compte, auth, chemin] of lectures) {
        const res = await appeler('get', chemin, undefined, auth);
        assert.equal(res.status, 200, `${compte} GET ${chemin} : ${res.status} ${JSON.stringify(res.body).slice(0, 200)}`);
        const ecarts = [];
        sansContratRecurrent(res.body, contrat, `${compte} GET ${chemin}`, ecarts);
        assert.deepEqual(ecarts, [], `${compte} GET ${chemin} : contrat récurrent exposé`);
        if (chemin === '/contrats-maintenance') ligneDuContrat += res.body.filter((c) => c.id === maintenance.id && c.contratRecurrentId === contrat.id).length;
      }
      assert.equal(ligneDuContrat, 2, 'la liste des contrats de maintenance porte l’identifiant du contrat récurrent, et lui seul');
      assert.ok((await ok(appeler('get', `/interventions/${visite.id}`, undefined, comptes.TECH.auth))).id === visite.id, 'le technicien lit bien la visite');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Comptes : un compte qui a écrit au registre est auteur de données tracées (consigne, point 6).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une suppression qui effacerait l'auteur des entrées du registre (la contrainte d'auteur la refuserait en
    // 500, ou une cascade viderait la preuve) ; un refus qui écrirait.
    test('suppression d’un administrateur et d’une assistante technique qui n’ont écrit qu’au registre : 409 « auteur de données tracées », rien d’écrit', async () => {
      const client = await creerClient('auteurs');
      const administrateur = await creerCompte('ADMIN', 'AD-AUTEUR');
      const assistante = await creerCompte('ASSISTANTE_TECHNIQUE', 'AT-AUTEUR');
      await creerRecurrent(client.id, {}, administrateur.auth);
      const contrat = await creerRecurrent(client.id);
      await ok(changerStatut(contrat.id, { statut: 'ANNULE', motif: 'TEST annulation par l’assistante' }, assistante.auth));
      for (const compte of [administrateur, assistante]) {
        assert.ok(await prisma.journalSaisieChantier.count({ where: { auteurId: compte.id, cible: 'CONTRAT_RECURRENT' } }) >= 1, `${compte.name} : auteur d’une entrée du registre`);
        await sansEcriture(() => appeler('delete', `/users/${compte.id}`), 409, REFUS.auteurTrace, `suppression de ${compte.name}`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Base (consigne, point 2) : contraintes et déclencheur de la migration, en SQL direct, chacun nommé.
    // ------------------------------------------------------------------------------------------------------------------

    // Exécute une requête dans une transaction annulée ; rend l'erreur (code, contrainte, message) ou null.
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
    const insererContrat = (clientId, auteurId, valeurs = {}) => {
      // Lot K-4a : un abonnement porte son taux d'augmentation annuelle (0 : aucune augmentation), tout autre type aucun
      // (CHECK ContratRecurrent_tauxAugmentation_check, éprouvé par contrats-recurrents-augmentation.test.mjs).
      const ligne = {
        id: randomUUID(), clientId, type: 'ABONNEMENT', statut: 'ACTIF', libelle: 'TEST Contrat SQL', dateSignature: null, dateDebut: '2027-01-15T00:00:00.000Z',
        periodiciteFacturationMois: 3, terme: 'ECHU', dureeEngagementMois: 24, reconductionTacite: true, createdById: auteurId, updatedAt: new Date().toISOString(),
        tauxAugmentation: (valeurs.type ?? 'ABONNEMENT') === 'ABONNEMENT' ? '0' : null, ...valeurs,
      };
      const colonnes = Object.keys(ligne);
      return [`INSERT INTO "ContratRecurrent" (${colonnes.map((c) => `"${c}"`).join(', ')}) VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')})`, colonnes.map((c) => ligne[c])];
    };

    // Écarte : une contrainte absente ou mal bornée (location, brouillon, périodicité de 2 mois, terme libre, engagement
    // nul, reconduction incohérente avec l'engagement, date avec une heure, libellé non rogné, trop court ou trop long),
    // qui laisserait une écriture hors de l'API contourner les règles ; une contrainte trop stricte qui refuserait une
    // ligne valide (sans engagement, date de signature vide, libellé de 200 caractères).
    test('base : chaque CHECK de ContratRecurrent refuse sa valeur interdite, sous son nom (type, statut, périodicité, terme, engagement, reconduction, dates, libellé), et admet les lignes valides', async () => {
      const client = await creerClient('SQL');
      const cas = [
        // Lot K-6a : LOCATION est un type admis (location financée, contrainte ContratRecurrent_location_check éprouvée par
        // contrats-recurrents-location.test.mjs) ; un type inconnu reste refusé par cette contrainte.
        ['ContratRecurrent_type_check', { type: 'LOCATION_PROPRE' }], ['ContratRecurrent_type_check', { type: 'abonnement' }], ['ContratRecurrent_type_check', { type: 'location' }],
        ['ContratRecurrent_statut_check', { statut: 'BROUILLON' }], ['ContratRecurrent_statut_check', { statut: 'SUSPENDU' }],
        ['ContratRecurrent_periodicite_check', { periodiciteFacturationMois: 2 }], ['ContratRecurrent_periodicite_check', { periodiciteFacturationMois: 24 }],
        ['ContratRecurrent_terme_check', { terme: 'MENSUEL' }],
        ['ContratRecurrent_engagement_check', { dureeEngagementMois: 0 }], ['ContratRecurrent_engagement_check', { dureeEngagementMois: -12 }],
        ['ContratRecurrent_reconduction_check', { dureeEngagementMois: null, reconductionTacite: true }], ['ContratRecurrent_reconduction_check', { dureeEngagementMois: null, reconductionTacite: false }],
        ['ContratRecurrent_reconduction_check', { dureeEngagementMois: 24, reconductionTacite: null }],
        ['ContratRecurrent_dates_check', { dateDebut: '2027-01-15T10:00:00.000Z' }], ['ContratRecurrent_dates_check', { dateSignature: '2026-12-20T00:00:01.000Z' }],
        ['ContratRecurrent_libelle_check', { libelle: 'ab' }], ['ContratRecurrent_libelle_check', { libelle: ' TEST non rogné' }], ['ContratRecurrent_libelle_check', { libelle: 'x'.repeat(201) }],
      ];
      for (const [contrainte, valeurs] of cas) {
        const erreur = await essai(...insererContrat(client.id, secours.id, valeurs));
        assert.deepEqual([erreur?.code, erreur?.contrainte], ['23514', contrainte], `${JSON.stringify(valeurs).slice(0, 80)} : ${erreur?.message}`);
      }
      for (const valeurs of [{}, { dureeEngagementMois: null, reconductionTacite: null }, { dateSignature: '2026-12-20T00:00:00.000Z' }, { libelle: 'é'.repeat(200) }, { type: 'MAINTENANCE', terme: 'A_ECHOIR', periodiciteFacturationMois: 12 }, { statut: 'TERMINE' }, { dureeEngagementMois: 1, reconductionTacite: false }]) {
        assert.equal(await essai(...insererContrat(client.id, secours.id, valeurs)), null, `ligne valide ${JSON.stringify(valeurs).slice(0, 80)}`);
      }
      const erreurClient = await essai(...insererContrat(randomUUID(), secours.id));
      assert.deepEqual([erreurClient?.code, erreurClient?.contrainte], ['23503', 'ContratRecurrent_clientId_fkey'], 'client inexistant');
    });

    // Écarte : un déclencheur qui laisserait changer le client, le type, la date de début, l'auteur, la date de création ou
    // l'identifiant d'un contrat ; un contrat terminé ou annulé modifiable en base (même son libellé, même pour le rouvrir) ;
    // un déclencheur trop strict qui figerait aussi les options (réponse « 12. A ») ou le libellé.
    test('base : déclencheur contrat_recurrent_fige — client, type, date de début, auteur, date de création et identifiant figés ; libellé, date de signature, options et statut modifiables ; un contrat terminé ou annulé ne se modifie plus', async () => {
      const client = await creerClient('déclencheur');
      const autreClient = await creerClient('déclencheur, autre');
      const actif = await creerRecurrent(client.id);
      const fige = /Contrat récurrent : le client, le type et la date de début sont figés\./;
      for (const [quoi, ensemble, valeurs] of [
        ['client', '"clientId" = $2', [autreClient.id]], ['type', '"type" = $2', ['MAINTENANCE']], ['date de début', '"dateDebut" = $2', ['2027-02-01T00:00:00.000Z']],
        ['auteur', '"createdById" = $2', [comptes.AD.id]], ['date de création', '"createdAt" = $2', ['2020-01-01T00:00:00.000Z']], ['identifiant', '"id" = $2', [randomUUID()]],
      ]) {
        const erreur = await essai(`UPDATE "ContratRecurrent" SET ${ensemble} WHERE "id" = $1`, [actif.id, ...valeurs]);
        assert.ok(erreur && erreur.code === 'P0001' && fige.test(erreur.message), `${quoi} : ${JSON.stringify(erreur)}`);
      }
      for (const [quoi, ensemble, valeurs] of [
        ['libellé', '"libelle" = $2', ['TEST Libellé changé en base']], ['date de signature', '"dateSignature" = $2', ['2026-11-02T00:00:00.000Z']],
        ['périodicité', '"periodiciteFacturationMois" = $2', [12]], ['terme', '"terme" = $2', ['ECHU']],
        // Lot K-3a-1 : la durée de reconduction se vide avec la reconduction (CHECK ContratRecurrent_duree_reconduction_check) ;
        // préavis et régime restent des options modifiables (le déclencheur contrat_recurrent_fige ne les fige pas).
        ['engagement et reconduction', '"dureeEngagementMois" = NULL, "reconductionTacite" = NULL, "dureeReconductionMois" = NULL', []],
        ['préavis et régime', '"preavisMois" = 4, "regimeConsommateur" = TRUE', []], ['statut', '"statut" = $2', ['TERMINE']],
        ['date de mise à jour', '"updatedAt" = $2', ['2030-01-01T00:00:00.000Z']],
      ]) assert.equal(await essai(`UPDATE "ContratRecurrent" SET ${ensemble} WHERE "id" = $1`, [actif.id, ...valeurs]), null, `${quoi} modifiable sur un contrat actif`);
      for (const statut of ['TERMINE', 'ANNULE']) {
        const ferme = await creerRecurrent(client.id);
        await ok(changerStatut(ferme.id, { statut, motif: `TEST passage à ${statut}` }));
        for (const [quoi, ensemble, valeurs] of [['libellé', '"libelle" = $2', ['TEST Libellé d’un contrat fermé']], ['réouverture', '"statut" = $2', ['ACTIF']], ['date de mise à jour', '"updatedAt" = $2', ['2030-01-01T00:00:00.000Z']]]) {
          const erreur = await essai(`UPDATE "ContratRecurrent" SET ${ensemble} WHERE "id" = $1`, [ferme.id, ...valeurs]);
          assert.ok(erreur && erreur.code === 'P0001' && /Contrat récurrent terminé ou annulé : il ne se modifie plus\./.test(erreur.message), `${statut}, ${quoi} : ${JSON.stringify(erreur)}`);
        }
      }
    });

    // Écarte : deux contrats de maintenance pour un même contrat récurrent (index unique absent) ; un lien vers un contrat
    // récurrent inexistant ; la suppression d'un contrat récurrent qui a un contrat de maintenance rattaché ; des bornes
    // incohérentes en base (minimum nul, minimum au-dessus du maximum).
    test('base : un seul contrat de maintenance par contrat récurrent (ContratMaintenance_contratRecurrentId_key), lien vers un contrat existant (ContratMaintenance_contratRecurrentId_fkey, suppression restreinte) ; bornes de l’engagement cohérentes (Parametres_engagement_check)', async () => {
      const client = await creerClient('liens SQL');
      const contrat = await creerRecurrent(client.id);
      const [m1, m2] = [await creerMaintenance(client.id, 'SQL 1'), await creerMaintenance(client.id, 'SQL 2')];
      await ok(rattacher(contrat.id, m1.id));
      let erreur = await essai('UPDATE "ContratMaintenance" SET "contratRecurrentId" = $1 WHERE "id" = $2', [contrat.id, m2.id]);
      assert.deepEqual([erreur?.code, erreur?.contrainte], ['23505', 'ContratMaintenance_contratRecurrentId_key'], `second contrat de maintenance : ${erreur?.message}`);
      erreur = await essai('UPDATE "ContratMaintenance" SET "contratRecurrentId" = $1 WHERE "id" = $2', [randomUUID(), m2.id]);
      assert.deepEqual([erreur?.code, erreur?.contrainte], ['23503', 'ContratMaintenance_contratRecurrentId_fkey'], `contrat récurrent inexistant : ${erreur?.message}`);
      erreur = await essai('DELETE FROM "ContratRecurrent" WHERE "id" = $1', [contrat.id]);
      assert.deepEqual([erreur?.code, erreur?.contrainte], ['23503', 'ContratMaintenance_contratRecurrentId_fkey'], `suppression d’un contrat récurrent rattaché : ${erreur?.message}`);
      for (const [quoi, ensemble] of [['minimum nul', '"engagementMinMois" = 0'], ['minimum au-dessus du maximum', '"engagementMinMois" = 61'], ['maximum sous le minimum', '"engagementMaxMois" = 11']]) {
        erreur = await essai(`UPDATE "Parametres" SET ${ensemble} WHERE "id" = 'singleton'`);
        assert.deepEqual([erreur?.code, erreur?.contrainte], ['23514', 'Parametres_engagement_check'], `${quoi} : ${erreur?.message}`);
      }
      assert.equal(await essai(`UPDATE "Parametres" SET "engagementMinMois" = 1, "engagementMaxMois" = 1 WHERE "id" = 'singleton'`), null, 'bornes égales à un mois admises');
    });

    // Journal (ajout seul, horodaté, un seul parent, auteur obligatoire) étendu à la nouvelle cible. Écarte : une entrée à
    // deux parents ou sans parent ; une entrée CONTRAT_RECURRENT sans son identifiant, ou dont l'identifiant de cible
    // diffère du parent ; un parent contratRecurrentId sous une autre cible ; une entrée hors création sans motif (ou d'un
    // motif blanc) ; une entrée au nom du compte système ou sans auteur ; une entrée réécrite, supprimée ou antidatée.
    test('base : journal de la cible CONTRAT_RECURRENT — un seul parent (parent_unique_check à quatre parents), cible et parent cohérents (contrat_recurrent_check), motif hors création (contrat_recurrent_motif_check), auteur réel (auteur_check), ajout seul et horodatage par la base', async () => {
      const client = await creerClient('journal SQL');
      const contrat = await creerRecurrent(client.id);
      const entree = (valeurs = {}) => {
        const ligne = {
          id: randomUUID(), chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: contrat.id, cible: 'CONTRAT_RECURRENT', cibleId: contrat.id,
          action: 'MODIFICATION', auteurId: comptes.AD.id, auteurNom: 'TEST Auteur SQL', motif: 'TEST motif SQL', ...valeurs,
        };
        const colonnes = Object.keys(ligne);
        return [`INSERT INTO "JournalSaisieChantier" (${colonnes.map((c) => `"${c}"`).join(', ')}) VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')})`, colonnes.map((c) => ligne[c])];
      };
      const refusePar = async (contrainte, valeurs, quoi) => {
        const erreur = await essai(...entree(valeurs));
        assert.deepEqual([erreur?.code, erreur?.contrainte], ['23514', contrainte], `${quoi} : ${erreur?.message}`);
      };
      await refusePar('JournalSaisieChantier_parent_unique_check', { chantierId: randomUUID() }, 'deux parents (chantier et contrat récurrent)');
      await refusePar('JournalSaisieChantier_parent_unique_check', { contratMaintenanceId: randomUUID() }, 'deux parents (contrat de maintenance et contrat récurrent)');
      await refusePar('JournalSaisieChantier_parent_unique_check', { contratRecurrentId: null, cible: 'ACHAT', cibleId: randomUUID() }, 'aucun parent');
      await refusePar('JournalSaisieChantier_contrat_recurrent_check', { contratRecurrentId: null, chantierId: randomUUID() }, 'cible CONTRAT_RECURRENT sans son identifiant');
      await refusePar('JournalSaisieChantier_contrat_recurrent_check', { cible: 'CONTRAT' }, 'parent contrat récurrent sous la cible CONTRAT');
      await refusePar('JournalSaisieChantier_contrat_recurrent_check', { cibleId: randomUUID() }, 'identifiant de cible différent du parent');
      for (const [action, motif] of [['MODIFICATION', null], ['CLOTURE', '   '], ['ANNULATION', null], ['RATTACHEMENT_MAINTENANCE', ''], ['DETACHEMENT_MAINTENANCE', null]]) {
        await refusePar('JournalSaisieChantier_contrat_recurrent_motif_check', { action, motif }, `${action} sans motif (${JSON.stringify(motif)})`);
      }
      await refusePar('JournalSaisieChantier_auteur_check', { action: 'CREATION', motif: null, auteurId: COMPTE_SYSTEME, auteurNom: 'Iris (automatique)' }, 'compte système');
      await refusePar('JournalSaisieChantier_auteur_check', { action: 'CREATION', motif: null, auteurId: null }, 'sans auteur');
      for (const [action, motif] of [['CREATION', null], ['MODIFICATION', 'TEST motif'], ['CLOTURE', 'TEST motif'], ['RATTACHEMENT_MAINTENANCE', 'TEST motif']]) {
        assert.equal(await essai(...entree({ action, motif })), null, `${action} admise`);
      }
      // Horodatage imposé par la base, même pour la nouvelle cible ; ajout seul.
      const [texte, valeurs] = entree({ action: 'MODIFICATION', motif: 'TEST entrée antidatée' });
      const antidatee = await sql.query(texte.replace('"motif")', '"motif", "createdAt")').replace(/\)$/, `, '2001-01-01T00:00:00Z')`) + ' RETURNING "createdAt"', valeurs);
      assert.ok(antidatee.rows[0].createdAt.getUTCFullYear() >= 2026, `horodatage imposé par la base : ${antidatee.rows[0].createdAt.toISOString()}`);
      const [{ id: idEntree }] = (await sql.query(`SELECT "id" FROM "JournalSaisieChantier" WHERE "contratRecurrentId" = $1 AND "action" = 'CREATION'`, [contrat.id])).rows;
      for (const requete of [`UPDATE "JournalSaisieChantier" SET "motif" = 'TEST réécrit' WHERE "id" = $1`, `DELETE FROM "JournalSaisieChantier" WHERE "id" = $1`]) {
        const erreur = await essai(requete, [idEntree]);
        assert.ok(erreur && /en ajout seul/.test(erreur.message), `${requete.split(' ')[0]} : ${JSON.stringify(erreur)}`);
      }
    });
  });
}
