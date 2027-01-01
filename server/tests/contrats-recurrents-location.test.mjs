// Lot K-6a : référentiel des financeurs et location financée, côté serveur (issue #1049 : cadrage, contrôle de cohérence avant
// le code, avis de l'expert-comptable sur le cadrage, et réponses de Nelson du 25-12-2026, commentaire 8074960371).
//
// Réponses de Nelson du 25-12-2026 appliquées (cartes de K-6, mot pour mot) :
//  - 19:45:59 UTC, « Quand un financeur loue le matériel à votre client, qui facture les loyers ? » : « Le financeur » ;
//  - 19:46:05 UTC, « Que faut-il voir d'une location financée dans Iris ? » : « L'essentiel du contrat » ;
//  - 19:46:46 UTC, « Comment Iris doit-il facturer le matériel que le financeur achète ? » : « Facture hors affaire au financeur » ;
//  - 19:47:03 UTC, « Louez-vous aussi du matériel vous-même, en facturant les loyers ? » : « Oui, comme un abonnement » (la
//    location en propre n'est pas de ce type : sous-lot K-6c) ;
//  - 19:47:28 UTC, « Faut-il relier chaque location aux équipements installés chez le client ? » : « Plus tard ».
// Lectures retenues (même commentaire) : type LOCATION du registre avec un financeur obligatoire ; suivi de l'essentiel (financeur,
// numéro de dossier, début, durée, date de fin, loyer et périodicité indicatifs) ; aucune facture de loyer, aucun calendrier des
// loyers, ni augmentation, ni remise, ni résiliation, ni information avant reconduction, ni facturation automatique ; gardes B4
// du contrôle de cohérence (API et base). NK-01 « 2. A » : un contrat commun (type du ContratRecurrent, pas de table à part).
// NK-16 : « pour les abonnement et non les financement ». Principe 1 : aucun financeur écrit en dur.
// Choix par défaut de l'issue #1049, à confirmer : 1 droits du registre (administration et assistante technique), en session
// seulement ; 2 libellés ; 3 financeur lié à un client actif, aucun à l'installation, journalisé, un financeur désactivé reste
// sur ses contrats ; 4 financeur figé, numéro de dossier obligatoire, unique par financeur (hors location annulée) ; 5 durée
// bornée par les paramètres d'engagement ; 6 ni reconduction, ni préavis, ni régime du client ; 7 ni lignes de prix ni
// rattachement de maintenance ; 8 clôture motivée à tout moment. Locataire particulier refusé (question laissée pour plus tard
// dans l'issue, choix le plus restrictif du code, à confirmer).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier (aides/
// facture-echeance.mjs, banc : société et client complets, comptes de chaque type, empreinte de toute la base) :
//  - financeurs (GET/POST /api/financeurs, PATCH /api/financeurs/:id) : comptes admis et refusés, 401 sans session ou par une clé
//    d'intégration, aucune route /api/v1 ; ajout, désactivation et réactivation, chaque refus sans écriture, entrées du journal des
//    paramètres et des droits (type FINANCEUR) ; ajout concurrent ;
//  - location (POST et PATCH /api/contrats-recurrents, type LOCATION) : réponse, ligne en base, journal du contrat, date de fin ;
//    chaque refus de la création et de la modification ; loyer indicatif au centime (montant stocké, jamais calculé) ; unicité du
//    numéro de dossier par financeur, création concurrente ;
//  - gardes de l'API : ligne, résiliation, rattachement, échéancier, facture d'une échéance, taux d'augmentation, et chemins sans
//    résiliation (engagement restant, information avant reconduction) ; facturation automatique (état et passage) ; clôture et
//    annulation ;
//  - gardes de la base, en SQL direct : déclencheurs et contraintes de la migration 20261225200000_location_financee.
//
// Lot K-6b (écrans ; points N-2, N-3 et N-5 de l'issue de suivi #1051), dernier bloc du fichier : date de fin d'une location dans la
// liste du registre et dans la réponse de la modification (null pour un autre type) ; loyer exigé quand la périodicité d'une
// location change alors qu'un loyer est en place (REFUS_LOYER_EXIGE, choix par défaut, le plus restrictif, à confirmer) ; financeur,
// numéro de dossier ou loyer non vides refusés à la création d'un abonnement ou d'une maintenance (REFUS_CHAMPS_LOCATION) ; refus du
// financeur à la modification reformulé pour tout type (REFUS_FINANCEUR_FIGE).
//
// Lot K-6d-1 (adresse de livraison du locataire sur la facture au financeur ; réserve R-K6-3, #1049), adaptations seules : le refus
// des champs d'une location nomme aussi le site de livraison ; la fiche porte `facturesFinanceur`, que ni la création, ni la liste,
// ni la modification, ni le journal ne portent. Le lot est éprouvé par location-facture-financeur.test.mjs.
//
// Lot du refus de la clôture sans site (réponse de Nelson du 26-12-2026, 13:28:01 UTC : « Refuser la clôture sans adresse » ;
// réserve R-1066-1), adaptations seules : chaque location clôturée par ce fichier, par l'API ou en SQL, porte un site de livraison
// du locataire ; le choix par défaut 8 (« clôture motivée à tout moment ») vaut pour une location qui a son site. Le lot est
// éprouvé par location-cloture-sans-site.test.mjs.
//
// Montants : le loyer est indicatif (Iris ne le facture pas et n'en tire aucun total, Q-K6-1 et Q-K6-2) ; seul compte qu'il soit
// gardé tel que saisi, au centime, sans arrondi ni conversion. Chaque valeur éprouvée écarte une lecture nommée au test.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { describe } from 'node:test';
import { tablesChangees } from './matrice-droits/outils.mjs';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS as REFUS_BANC, banc, fr, jourSociete } from './aides/facture-echeance.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';
import { avecOptionsCycleDeVie } from './aides/options-cycle-de-vie.mjs';

const TITRE = 'Lots K-6a et K-6b : référentiel des financeurs et location financée (réponses de Nelson du 25-12-2026 à Q-K6-1 à Q-K6-5) — financeurs, création et modification d’une location, gardes de l’API et de la base ; date de fin dans la liste et la modification, loyer exigé avec une périodicité changée, champs de la location refusés à un autre type';

// Messages exacts (apostrophe typographique), relevés dans le code du lot (contratsRecurrents/financeurs.ts, location.ts, routes.ts)
// et dans le code existant qu'il réemploie.
const REFUS = {
  garde: REFUS_BANC.garde,
  authentification: REFUS_BANC.authentification,
  session: REFUS_BANC.session,
  contratIntrouvable: 'Contrat récurrent introuvable.',
  // Financeurs.
  financeurIntrouvable: 'Financeur introuvable.',
  client: 'Client introuvable.',
  clientAbsent: 'Choisissez la fiche client du financeur.',
  particulierFinanceur: 'Un particulier ne peut pas être financeur : choisissez la fiche client d’une société de financement.',
  dejaFinanceur: 'Ce client est déjà dans la liste des financeurs.',
  seuleActivation: 'Seule l’activation d’un financeur se modifie : sa fiche client est figée.',
  actif: 'Indiquez si le financeur est actif : oui ou non.',
  financeurInchange: 'Le financeur est inchangé.',
  reactivationClientDesactive: 'La fiche client de ce financeur est désactivée : réactivez-la d’abord.',
  // Création d'une location.
  locataireParticulier: 'La location financée à un particulier n’est pas encore prise en charge dans Iris.',
  financeurAbsent: 'Choisissez le financeur de la location.',
  financeurDesactive: 'Ce financeur est désactivé : il ne reçoit plus de nouvelle location.',
  clientFinanceurDesactive: 'La fiche client de ce financeur est désactivée.',
  financeurLocataire: 'Le client locataire et le financeur doivent être deux fiches client différentes.',
  horsLocation: 'Une location financée n’a ni reconduction tacite, ni préavis, ni régime du client, ni remise, ni augmentation : son contrat est celui du financeur.',
  lignes: 'Une location financée n’a pas de lignes de prix : les loyers sont facturés par le financeur.',
  numeroDossier: 'Le numéro de dossier chez le financeur est obligatoire : 1 à 50 caractères, sans caractère de contrôle.',
  loyer: 'Le loyer indicatif doit être un montant HT strictement positif, au centime, ou vide.',
  periodicite: 'Choisissez la périodicité des loyers : mensuelle, trimestrielle, semestrielle ou annuelle.',
  terme: 'Choisissez le terme des loyers : à échoir ou échu.',
  dureeAbsente: 'Indiquez la durée de la location, en mois.',
  duree: (min, max) => `La durée de la location doit être un nombre entier de mois entre ${min} et ${max}.`,
  libelle: 'Le libellé du contrat doit contenir entre 3 et 200 caractères, sans caractère de contrôle.',
  dateDebut: 'La date de début doit être valide au format JJ-MM-AAAA.',
  dateSignature: 'La date de signature doit être valide au format JJ-MM-AAAA, ou vide.',
  dossierEnDouble: 'Ce numéro de dossier est déjà celui d’une autre location de ce financeur (hors location annulée).',
  // Modification.
  // Lot K-6b (N-5 de #1051) : le refus du financeur, envoyé à la modification de tout contrat, vaut aussi pour un abonnement et une
  // maintenance, qui n'en ont pas (message d'avant K-6b : « Le financeur d’une location financée est figé : annulez-la et créez-en
  // une nouvelle. », inexact pour un autre type).
  financeurFige: 'Le financeur ne se modifie pas : celui d’une location financée est figé (annulez-la et créez-en une nouvelle), et les autres contrats n’en ont pas.',
  figes: 'Le client, le type et la date de début d’un contrat récurrent sont figés : annulez-le et créez-en un nouveau.',
  tauxParSaRoute: 'Le taux d’augmentation annuelle se modifie par sa propre action, avec un motif.',
  inchange: 'Le contrat est inchangé.',
  motif: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.',
  terminal: 'Un contrat récurrent terminé ou annulé ne se modifie plus.',
  // Lot K-6b (N-5 de #1051) : même refus à la création et à la modification d'un abonnement ou d'une maintenance, qui nomme aussi le
  // financeur (message d'avant K-6b, à la modification seule : « Le numéro de dossier et le loyer indicatif ne concernent qu’une
  // location financée. »).
  // Lot K-6d-1 : le même refus nomme aussi le site de livraison (CHAMPS_PROPRES_LOCATION ; message d'avant K-6d-1 : « Le
  // financeur, le numéro de dossier et le loyer indicatif ne concernent qu’une location financée. »).
  champsLocation: 'Le financeur, le numéro de dossier, le loyer indicatif et le site de livraison ne concernent qu’une location financée.',
  // Lot K-6b (N-3 de #1051 ; choix par défaut, le plus restrictif, à confirmer) : le loyer indicatif est celui d'une période.
  loyerExige: 'La périodicité des loyers change : indiquez aussi le loyer indicatif de la nouvelle période (vide s’il n’est pas connu).',
  // Gardes de l'API.
  echeancier: 'Une location financée n’a pas d’échéancier dans Iris : les loyers sont facturés par le financeur.',
  facture: 'Une location financée ne se facture pas depuis son contrat : les loyers sont facturés par le financeur. Le matériel se facture au financeur par une facture hors affaire.',
  resiliation: 'Une location financée ne se résilie pas dans Iris : sa fin se règle avec le financeur. Clôturez le contrat, avec un motif.',
  rattachement: 'Une location financée n’a pas de contrat de maintenance rattaché.',
  // Chemins qu'une location ne peut pas emprunter faute de résiliation notée ou de reconduction (code existant, inchangé).
  sansJusquAuTerme: 'Aucune résiliation n’est notée sur ce contrat avec la facturation de l’engagement restant jusqu’au terme.',
  nonConcerne: 'L’information avant reconduction (code de la consommation, art. L215-1) ne vaut que pour un contrat actif à reconduction tacite d’un client consommateur ou non-professionnel.',
  aucuneResiliation: 'Aucune résiliation n’est notée sur ce contrat.',
};
// Messages des déclencheurs de la migration du lot (SQLSTATE 23514, check_violation).
const BASE = {
  financeurFige: 'Financeur : sa fiche client est figée.',
  financeurContratFige: 'Contrat récurrent : le financeur d\'une location est figé.',
  ligne: 'Location financée : elle n\'a pas de ligne de prix.',
  facture: 'Location financée : elle n\'a pas de facture : les loyers sont facturés par le financeur.',
  maintenance: 'Location financée : elle n\'a pas de contrat de maintenance rattaché.',
  reconduction: 'Location financée : elle n\'a pas d\'information avant reconduction.',
};
// Clés exactes d'un financeur rendu par les trois routes (FINANCEUR_INCLUDE) : sa fiche client réduite et le nombre de ses contrats.
const CLES_FINANCEUR = ['_count', 'actif', 'client', 'clientId', 'createdAt', 'id', 'updatedAt'];
const CLES_OPTIONS = ['preavisMois', 'dureeReconductionMois', 'regimeConsommateur', 'tauxRemise', 'tauxAugmentation'];
const trie = (liste) => [...liste].sort();
const sans = (objet, cles) => Object.fromEntries(Object.entries(objet).filter(([cle]) => !cles.includes(cle)));
const json = (valeur) => JSON.parse(JSON.stringify(valeur));
const premierDuMois = (iso) => `${iso.slice(0, 8)}01`;

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k6a');
    const ADMIS = [...ADMINISTRATION, ...ASSISTANTES];
    const auteur = (code) => (code === 'SA' ? b.secours : b.comptes[code]);

    // --- Appels ---
    const financeurs = (auth = b.par('SA')) => b.appeler('get', '/financeurs', undefined, auth);
    const ajouter = (clientId, auth = b.par('SA')) => b.appeler('post', '/financeurs', clientId === undefined ? {} : { clientId }, auth);
    const activer = (id, corps, auth = b.par('SA')) => b.appeler('patch', `/financeurs/${id}`, corps, auth);
    const creer = (corps, auth = b.par('SA')) => b.appeler('post', '/contrats-recurrents', corps, auth);
    const modifier = (id, corps, auth = b.par('SA')) => b.appeler('patch', `/contrats-recurrents/${id}`, corps, auth);
    const changerStatut = (id, corps, auth = b.par('SA')) => b.appeler('patch', `/contrats-recurrents/${id}/statut`, corps, auth);
    const fiche = (id, auth = b.par('SA')) => b.ok(b.appeler('get', `/contrats-recurrents/${id}`, undefined, auth));
    const regler = (corps) => b.ok(b.appeler('put', '/parametres', corps));

    // --- Données ---
    // Client complet (raison sociale, SIREN, site de facturation : banc). Le libellé ordonne les raisons sociales entre elles.
    const nouveauClient = (libelle) => b.nouveauClient(`K-6a ${libelle}`);
    const nouveauParticulier = async (libelle) => b.ok(b.appeler('post', '/clients', { raisonSociale: `TEST K-6a particulier ${libelle} ${b.suffixe()}`, typeClient: 'PARTICULIER' }), 201);
    const desactiverClient = (id) => b.ok(b.appeler('delete', `/clients/${id}`));
    const reactiverClient = (id) => b.ok(b.appeler('put', `/clients/${id}`, { actif: true }));
    const nouveauFinanceur = async (libelle = 'financeur') => {
      const client = await nouveauClient(libelle);
      const financeur = await b.ok(ajouter(client.id), 201);
      return { ...financeur, client };
    };
    // Corps valide d'une location : début le 15-01-2027 (date de début distincte du jour de tout passage : une date du jour écrite
    // à sa place se voit), 36 mois, loyer trimestriel à échoir indicatif de 1 234,56 € HT. Aucune option d'abonnement envoyée.
    const corpsLocation = (financeurId, extra = {}) => ({
      clientId: b.client.id, type: 'LOCATION', libelle: `TEST Location financée K-6a ${b.suffixe()}`, dateDebut: '15-01-2027', dateSignature: '20-12-2026',
      periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 36, financeurId, numeroDossier: `TEST-DOS-${b.suffixe()}`, loyerHt: '1234,56', ...extra,
    });
    const creerLocation = async (financeurId, extra = {}, auth = b.par('SA')) => b.ok(creer(corpsLocation(financeurId, extra), auth), 201);
    // Financeur partagé par les tests qui n'éprouvent pas le financeur lui-même.
    let financeurCommun = null;
    const commun = async () => {
      if (!financeurCommun) financeurCommun = await nouveauFinanceur('financeur commun');
      return financeurCommun;
    };
    // Site de livraison du locataire (b.client), partagé, créé au premier besoin, avant toute mesure d'écriture. Depuis le lot du
    // refus de la clôture sans site (réponse de Nelson du 26-12-2026, 13:28:01 UTC, à la carte « Location clôturée sans adresse :
    // que faire, puisque l'émission sera bloquée ? » : « Refuser la clôture sans adresse »), une location financée ne se clôture
    // qu'avec son site de livraison : les tests de ce fichier qui clôturent une location la créent avec ce site (le refus lui-même
    // est éprouvé par location-cloture-sans-site.test.mjs).
    let siteCommun = null;
    const siteLivraison = async () => {
      if (!siteCommun) siteCommun = await b.ok(b.appeler('post', `/clients/${b.client.id}/sites`, { nom: 'TEST Dépôt du locataire K-6a', adresse: '5 rue des Locations', codePostal: '14000', ville: 'Caen' }), 201);
      return siteCommun;
    };
    const avecSite = async (extra = {}) => ({ siteLivraisonId: (await siteLivraison()).id, ...extra });

    // --- Lectures en base (SQL brut : texte décimal et dates en texte, aucun flottant) ---
    const contratEnBase = async (id) => (await b.sql.query(`SELECT "type", "statut", "clientId", "financeurId", "numeroDossier", "loyerHt"::text AS "loyerHt", "libelle",
      to_char("dateDebut", 'YYYY-MM-DD"T"HH24:MI:SS') AS "dateDebut", to_char("dateSignature", 'YYYY-MM-DD') AS "dateSignature", "periodiciteFacturationMois", "terme",
      "dureeEngagementMois", "reconductionTacite", "preavisMois", "dureeReconductionMois", "regimeConsommateur", "tauxRemise"::text AS "tauxRemise",
      "tauxAugmentation"::text AS "tauxAugmentation", "resiliationEffetLe", "createdById" FROM "ContratRecurrent" WHERE "id" = $1`, [id])).rows[0];
    const financeurEnBase = async (id) => (await b.sql.query('SELECT "clientId", "actif" FROM "Financeur" WHERE "id" = $1', [id])).rows[0];
    const journalContrat = (id) => b.prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const entreeAdmin = (e) => ({
      domaine: e.domaine, type: e.type, action: e.action, cibleId: e.cibleId, cibleLibelle: e.cibleLibelle, avant: e.avant, apres: e.apres, detail: e.detail,
      concerneSuperAdmin: e.concerneSuperAdmin, reserveSuperAdmin: e.reserveSuperAdmin, auteurId: e.auteurId, auteurNom: e.auteurNom, auteurSuperAdmin: e.auteurSuperAdmin,
    });
    // Écriture admise : statut ; tables changées ; entrées nouvelles du journal des contrats et du journal des paramètres et des droits.
    const ecriture = async (appel, statut, quoi) => {
      const avant = await b.empreinte();
      const contrats = new Set((await b.prisma.journalSaisieChantier.findMany({ select: { id: true } })).map((e) => e.id));
      const administration = new Set((await b.prisma.journalAdministration.findMany({ select: { id: true } })).map((e) => e.id));
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      const tables = tablesChangees(avant, await b.empreinte());
      const nouvelles = (await b.prisma.journalSaisieChantier.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).filter((e) => !contrats.has(e.id));
      const admin = (await b.prisma.journalAdministration.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).filter((e) => !administration.has(e.id));
      return { res, tables, nouvelles, admin };
    };
    // Contrat tel que le journal le garde : la fiche sans ses lignes ni sa date de fin (calculée à la lecture).
    // Lot K-6d-1 : ni les factures au financeur (`facturesFinanceur`, fiche seulement), calculées à la lecture.
    const commeAuJournal = (contrat) => sans(contrat, ['lignes', 'dateFinLocation', 'facturesFinanceur', 'signatureMoisArrete', 'commissionCompteeMois', 'remplacement', 'remplacementsPossibles', 'signalSignesPdf']);
    let cleIntegration = null;
    const cle = async () => {
      if (!cleIntegration) {
        const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
        cleIntegration = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-6a ${b.suffixe()}`, scopes }), 201);
        assert.match(cleIntegration.apiKey, /^iris_/);
      }
      return b.entete(cleIntegration.apiKey);
    };
    // Essai SQL annulé : [code, contrainte ou message] de l'erreur PostgreSQL, ou null.
    const erreurSql = async (requetes) => {
      const e = await b.essaiSql(requetes);
      return e && [e.code, e.constraint ?? e.message];
    };
    const inserer = (table, ligne) => [`INSERT INTO "${table}" (${Object.keys(ligne).map((c) => `"${c}"`).join(', ')}) VALUES (${Object.keys(ligne).map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(ligne)];
    // Contrat récurrent écrit en SQL : une location valide par défaut (financeur, numéro, durée, reconduction « non », aucune option).
    const ligneContratSql = (financeurId, valeurs = {}) => ({
      id: randomUUID(), clientId: b.client.id, type: 'LOCATION', statut: 'ACTIF', libelle: 'TEST Location SQL K-6a', dateSignature: null, dateDebut: '2027-01-15T00:00:00.000Z',
      periodiciteFacturationMois: 3, terme: 'ECHU', dureeEngagementMois: 36, reconductionTacite: false, financeurId, numeroDossier: `TEST-SQL-${b.suffixe()}`, loyerHt: '100.00',
      createdById: b.secours.id, updatedAt: new Date().toISOString(), ...valeurs,
    });
    // Ligne de prix écrite en SQL (modèle : contrats-recurrents-lignes.test.mjs).
    const ligneDePrixSql = (contratId, valeurs = {}) => ({
      id: randomUUID(), contratRecurrentId: contratId, ordre: 0, designation: 'TEST Ligne SQL K-6a', nature: 'PRESTATION', quantite: '1.000', prixUnitaireHt: '100.00',
      periodePrix: 'MOIS', tauxTva: '20', dateDebut: '2027-01-15T00:00:00.000Z', dateFin: null, createdById: b.secours.id, ...valeurs,
    });

    // ==================================================================================================================
    // Modèle (migration 20261225200000_location_financee).
    // ==================================================================================================================

    // Principe 1 (« aucun financeur écrit en dur ») et choix par défaut 3 : référentiel vide à l'installation. Écarte : une migration
    // absente ou annulée ; un financeur fourni par Iris (Grenke ou autre) ; un financeur sans fiche client, ou deux pour une même
    // fiche ; une colonne du contrat obligatoire ou avec une valeur par défaut (un abonnement en recevrait une) ; un loyer flottant
    // ou à une autre échelle que le centime ; un déclencheur absent ou désactivé.
    test('modèle : migration appliquée ; référentiel des financeurs vide à l’installation (GET /api/financeurs rend une liste vide), fiche client obligatoire et unique ; financeur, numéro de dossier et loyer facultatifs sur le contrat, loyer en DECIMAL(12,2) ; six déclencheurs actifs', async () => {
      const { rows: migration } = await b.sql.query(`SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '20261225200000_location_financee'`);
      assert.equal(migration.length, 1, 'migration du lot enregistrée');
      assert.ok(migration[0].finished_at && !migration[0].rolled_back_at, 'migration terminée, sans retour arrière');
      assert.deepEqual((await b.sql.query('SELECT count(*)::int AS n FROM "Financeur"')).rows[0].n, 0, 'aucun financeur à l’installation');
      assert.deepEqual(await b.ok(financeurs()), [], 'GET /api/financeurs : liste vide à l’installation');
      const colonnes = async (table, noms) => (await b.sql.query(`SELECT column_name, data_type, is_nullable, column_default, numeric_precision, numeric_scale
        FROM information_schema.columns WHERE table_name = $1 AND column_name = ANY($2) ORDER BY column_name`, [table, noms])).rows
        .map((c) => [c.column_name, c.data_type, c.is_nullable, c.column_default, c.numeric_precision, c.numeric_scale]);
      assert.deepEqual(await colonnes('Financeur', ['id', 'clientId', 'actif', 'createdAt', 'updatedAt']), [
        ['actif', 'boolean', 'NO', 'true', null, null], ['clientId', 'text', 'NO', null, null, null], ['createdAt', 'timestamp without time zone', 'NO', 'CURRENT_TIMESTAMP', null, null],
        ['id', 'text', 'NO', null, null, null], ['updatedAt', 'timestamp without time zone', 'NO', null, null, null],
      ]);
      assert.deepEqual(await colonnes('ContratRecurrent', ['financeurId', 'numeroDossier', 'loyerHt']), [
        ['financeurId', 'text', 'YES', null, null, null], ['loyerHt', 'numeric', 'YES', null, 12, 2], ['numeroDossier', 'text', 'YES', null, null, null],
      ]);
      const { rows: index } = await b.sql.query(`SELECT indexname FROM pg_indexes WHERE tablename = 'Financeur' AND indexdef LIKE 'CREATE UNIQUE INDEX%' AND indexdef LIKE '%("clientId")%'`);
      assert.deepEqual(index.map((i) => i.indexname), ['Financeur_clientId_key'], 'au plus un financeur par fiche client');
      const { rows: declencheurs } = await b.sql.query(`SELECT c.relname::text AS t, tg.tgname::text AS nom, tg.tgenabled::text AS etat FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
        WHERE NOT tg.tgisinternal AND tg.tgname = ANY($1) ORDER BY 2`, [['financeur_fige', 'contrat_recurrent_financeur_fige', 'ligne_contrat_recurrent_location', 'facture_contrat_recurrent_location', 'contrat_maintenance_location', 'information_reconduction_location']]);
      assert.deepEqual(declencheurs.map((d) => [d.t, d.nom, d.etat]), [
        ['ContratMaintenance', 'contrat_maintenance_location', 'O'], ['ContratRecurrent', 'contrat_recurrent_financeur_fige', 'O'], ['Facture', 'facture_contrat_recurrent_location', 'O'],
        ['Financeur', 'financeur_fige', 'O'], ['InformationReconduction', 'information_reconduction_location', 'O'], ['ContratRecurrentLigne', 'ligne_contrat_recurrent_location', 'O'],
      ]);
    });

    // ==================================================================================================================
    // Financeurs : droits (choix par défaut 1 de l'issue #1049, à confirmer : droits du registre, en session seulement).
    // ==================================================================================================================

    // Écarte : une garde requireAdmin (qui refuserait l'assistante technique) ; une garde ouverte au technicien ou à un autre type
    // de compte ; un refus qui écrirait quand même ; un refus rendu après la lecture du corps (400) ou du financeur (404).
    test('financeurs : les trois routes refusent 403 « Accès réservé à l’administration et à l’assistante technique. » au conducteur, au responsable, au directeur commercial, à l’assistante commerciale, au comptable, au technicien et au commercial, avec un corps valide, invalide ou un financeur inexistant, sans rien écrire', async () => {
      const f = await commun();
      const client = await nouveauClient('droits');
      for (const code of AUTRES_TYPES) {
        for (const [methode, chemin, corps] of [
          ['get', '/financeurs'], ['post', '/financeurs', { clientId: client.id }], ['post', '/financeurs', {}],
          ['patch', `/financeurs/${f.id}`, { actif: false }], ['patch', `/financeurs/${f.id}`, { clientId: client.id }], ['patch', `/financeurs/${randomUUID()}`, { actif: false }],
        ]) {
          await b.refuse(() => b.appeler(methode, chemin, corps, b.par(code)), 403, REFUS.garde, `${code} ${methode.toUpperCase()} ${chemin} ${JSON.stringify(corps ?? {})}`);
        }
      }
      assert.equal((await financeurEnBase(f.id)).actif, true, 'financeur inchangé');
    });

    // Écarte : une route ouverte sans session ; un jeton signé d'un autre secret admis ; une clé d'intégration admise en session
    // (requireAuth ne lit que les jetons de session), même portant tous les scopes ; une route /api/v1 ouverte au référentiel.
    test('financeurs : sans session 401 « Authentification requise », jeton d’un autre secret et clé d’intégration portant tous les scopes 401 « Session expirée ou invalide », rien d’écrit ; aucune route /api/v1/financeurs (404)', async () => {
      const f = await commun();
      const client = await nouveauClient('sans session');
      const cleAuth = await cle();
      const autreSecret = b.entete(b.jwt.sign({ id: b.comptes.AD.id }, 'autre-secret'));
      for (const [methode, chemin, corps] of [['get', '/financeurs'], ['post', '/financeurs', { clientId: client.id }], ['patch', `/financeurs/${f.id}`, { actif: false }]]) {
        await b.refuse(() => b.appeler(methode, chemin, corps, null), 401, REFUS.authentification, `sans session ${methode.toUpperCase()} ${chemin}`);
        await b.refuse(() => b.appeler(methode, chemin, corps, autreSecret), 401, REFUS.session, `jeton d’un autre secret ${methode.toUpperCase()} ${chemin}`);
        await b.refuse(() => b.appeler(methode, chemin, corps, cleAuth), 401, REFUS.session, `clé d’intégration ${methode.toUpperCase()} ${chemin}`);
      }
      for (const [methode, chemin, corps] of [['get', '/v1/financeurs'], ['post', '/v1/financeurs', { clientId: client.id }], ['patch', `/v1/financeurs/${f.id}`, { actif: false }]]) {
        await b.refuse(() => b.appeler(methode, chemin, corps, cleAuth), 404, undefined, `clé d’intégration ${methode.toUpperCase()} ${chemin} : route absente`);
      }
    });

    // ==================================================================================================================
    // Financeurs : ajout (choix par défaut 3 : financeur lié à un client actif qui n'est pas un particulier, journalisé).
    // ==================================================================================================================

    // Chaque compte admis ajoute un financeur. Écarte : un financeur créé désactivé ; lié à une autre fiche que celle envoyée ; un
    // nom propre copié (doublon D1 du contrôle de cohérence : seule la fiche client porte la raison sociale) ; une entrée absente du
    // journal, au nom d'un autre compte, d'un autre type ou d'une autre action, sans sa raison sociale, ou dans le journal des
    // contrats ; une autre table écrite ; la marque « super administrateur » posée pour un autre que le super administrateur ; une
    // liste dans un autre ordre que celui des raisons sociales.
    test('ajout d’un financeur par chaque compte admis (SA, AD, AD-COM, DIR, AT, AT2) : 201, financeur actif lié à sa fiche client (raison sociale, type), seuls Financeur et JournalAdministration écrits, une entrée REGLAGES / FINANCEUR / CREATION à son nom (cible, raison sociale, après) ; liste rendue par raison sociale', async () => {
      const crees = [];
      for (const [i, code] of ADMIS.entries()) {
        // Raisons sociales ordonnées à l'inverse des ajouts : la liste suit la raison sociale, et non l'ordre de création.
        const client = await nouveauClient(`financeur ${String.fromCharCode(90 - i)} ajouté par ${code}`);
        const { res, tables, nouvelles, admin } = await ecriture(() => ajouter(client.id, b.par(code)), 201, `ajout par ${code}`);
        assert.deepEqual(tables, ['Financeur', 'JournalAdministration'], `${code} : seuls le financeur et le journal des paramètres et des droits sont écrits`);
        assert.deepEqual(trie(Object.keys(res.body)), CLES_FINANCEUR, `${code} : clés du financeur rendu`);
        assert.deepEqual([res.body.clientId, res.body.actif, res.body.client, res.body._count], [client.id, true, { id: client.id, raisonSociale: client.raisonSociale, actif: true, typeClient: 'B2B_FRANCE' }, { contratsRecurrents: 0 }], `${code} : financeur rendu`);
        assert.deepEqual(await financeurEnBase(res.body.id), { clientId: client.id, actif: true }, `${code} : financeur en base`);
        assert.deepEqual(nouvelles, [], `${code} : rien au journal des contrats`);
        assert.equal(admin.length, 1, `${code} : une seule entrée`);
        assert.deepEqual(entreeAdmin(admin[0]), {
          domaine: 'REGLAGES', type: 'FINANCEUR', action: 'CREATION', cibleId: res.body.id, cibleLibelle: client.raisonSociale, avant: null,
          apres: { client: client.raisonSociale, actif: true }, detail: null, concerneSuperAdmin: false, reserveSuperAdmin: false,
          auteurId: auteur(code).id, auteurNom: auteur(code).name, auteurSuperAdmin: code === 'SA',
        }, `${code} : entrée du journal`);
        crees.push({ id: res.body.id, raisonSociale: client.raisonSociale });
      }
      for (const code of ADMIS) {
        const liste = await b.sansEcriture(() => financeurs(b.par(code)), 200, `${code} : liste`);
        for (const f of liste) assert.deepEqual(trie(Object.keys(f)), CLES_FINANCEUR, `${code} : clés d’un financeur de la liste`);
        const ids = crees.map((c) => c.id);
        const lus = liste.filter((f) => ids.includes(f.id)).map((f) => f.client.raisonSociale);
        assert.deepEqual(lus, [...crees].reverse().map((c) => c.raisonSociale), `${code} : par raison sociale (Z ajouté le premier, U le dernier)`);
      }
    });

    // Écarte : une fiche absente lue comme « nouvelle » ; une fiche désactivée ou inconnue admise ; un particulier admis (c'est au
    // financeur que se facture le matériel, Q-K6-3) ; deux financeurs pour une même fiche, même quand le premier est désactivé ; un
    // refus rendu après une écriture.
    test('ajout refusé sans rien écrire : fiche client absente, vide ou non textuelle (400), inconnue ou désactivée (404), particulier (409), déjà financeur, même désactivé (409)', async () => {
      const desactive = await nouveauClient('fiche désactivée');
      await desactiverClient(desactive.id);
      const particulier = await nouveauParticulier('financeur');
      const deja = await nouveauFinanceur('déjà financeur');
      const dejaDesactive = await nouveauFinanceur('déjà financeur désactivé');
      await b.ok(activer(dejaDesactive.id, { actif: false }));
      for (const [quoi, corps, statut, message] of [
        ['clé absente', {}, 400, REFUS.clientAbsent], ['chaîne vide', { clientId: '' }, 400, REFUS.clientAbsent], ['nombre', { clientId: 12 }, 400, REFUS.clientAbsent],
        ['null', { clientId: null }, 400, REFUS.clientAbsent], ['fiche inconnue', { clientId: randomUUID() }, 404, REFUS.client],
        ['fiche désactivée', { clientId: desactive.id }, 404, REFUS.client], ['particulier', { clientId: particulier.id }, 409, REFUS.particulierFinanceur],
        ['déjà financeur', { clientId: deja.clientId }, 409, REFUS.dejaFinanceur], ['déjà financeur, désactivé', { clientId: dejaDesactive.clientId }, 409, REFUS.dejaFinanceur],
      ]) {
        for (const code of ['SA', 'AT']) await b.refuse(() => b.appeler('post', '/financeurs', corps, b.par(code)), statut, message, `${code} : ${quoi}`);
      }
    });

    // Écarte : deux financeurs pour une même fiche quand deux ajouts se croisent ; un doublon rendu 500 ; une entrée de journal
    // pour l'ajout refusé.
    test('ajout concurrent de la même fiche client : un seul financeur (201), l’autre refusé 409 « Ce client est déjà dans la liste des financeurs. », une seule entrée au journal', async () => {
      const client = await nouveauClient('concurrence');
      const reponses = await Promise.all([ajouter(client.id, b.par('AD')), ajouter(client.id, b.par('AT'))]);
      assert.deepEqual(reponses.map((r) => r.status).sort(), [201, 409], JSON.stringify(reponses.map((r) => r.body)));
      assert.equal(reponses.find((r) => r.status === 409).body.error, REFUS.dejaFinanceur);
      assert.equal((await b.sql.query('SELECT count(*)::int AS n FROM "Financeur" WHERE "clientId" = $1', [client.id])).rows[0].n, 1, 'un seul financeur');
      const gagnant = reponses.find((r) => r.status === 201).body;
      assert.equal((await b.sql.query(`SELECT count(*)::int AS n FROM "JournalAdministration" WHERE "type" = 'FINANCEUR' AND "cibleId" = $1`, [gagnant.id])).rows[0].n, 1, 'une seule entrée');
    });

    // ==================================================================================================================
    // Financeurs : désactivation et réactivation (choix par défaut 3 : un financeur désactivé reste sur ses contrats).
    // ==================================================================================================================

    // Écarte : une activation non relue en base ; une entrée absente, d'une autre action, sans l'avant ou l'après, au nom d'un autre
    // compte ; une autre table écrite (fiche client, contrats) ; un financeur désactivé retiré de la liste (il reste sur ses contrats).
    test('désactivation puis réactivation par chaque compte admis : 200, actif relu en base, entrées DESACTIVATION puis REACTIVATION (avant et après, auteur, raison sociale) ; seuls Financeur et JournalAdministration écrits ; le financeur désactivé reste dans la liste', async () => {
      for (const code of ADMIS) {
        const f = await nouveauFinanceur(`activation ${code}`);
        for (const [actif, action] of [[false, 'DESACTIVATION'], [true, 'REACTIVATION']]) {
          const { res, tables, admin } = await ecriture(() => activer(f.id, { actif }, b.par(code)), 200, `${code} : ${action}`);
          assert.deepEqual(tables, ['Financeur', 'JournalAdministration'], `${code} ${action} : tables écrites`);
          assert.deepEqual(trie(Object.keys(res.body)), CLES_FINANCEUR, `${code} ${action} : clés`);
          assert.deepEqual([res.body.id, res.body.actif, res.body.clientId], [f.id, actif, f.clientId], `${code} ${action} : réponse`);
          assert.deepEqual(await financeurEnBase(f.id), { clientId: f.clientId, actif }, `${code} ${action} : en base`);
          assert.equal(admin.length, 1, `${code} ${action} : une seule entrée`);
          assert.deepEqual(entreeAdmin(admin[0]), {
            domaine: 'REGLAGES', type: 'FINANCEUR', action, cibleId: f.id, cibleLibelle: f.client.raisonSociale, avant: { actif: !actif }, apres: { actif }, detail: null,
            concerneSuperAdmin: false, reserveSuperAdmin: false, auteurId: auteur(code).id, auteurNom: auteur(code).name, auteurSuperAdmin: code === 'SA',
          }, `${code} ${action} : entrée`);
          if (!actif) assert.equal((await b.ok(financeurs(b.par(code)))).find((x) => x.id === f.id)?.actif, false, `${code} : le financeur désactivé reste listé`);
        }
      }
    });

    // Écarte : une autre clé ignorée en silence (la fiche client d'un financeur est figée) ; un actif lu d'une chaîne ou d'un nombre ;
    // une demande sans effet journalisée ; un financeur inconnu créé ; une réactivation admise alors que la fiche client est
    // désactivée (il recevrait de nouvelles locations au nom d'une fiche qu'Iris ne propose plus) ; une désactivation refusée pour
    // la même raison (elle retire le financeur, rien de plus).
    test('modification d’un financeur refusée sans rien écrire : autre clé que actif (400), actif absent ou non booléen (400), inchangé (409), financeur inconnu (404), réactivation avec une fiche client désactivée (409) ; désactivation admise avec une fiche client désactivée, réactivation admise une fois la fiche réactivée', async () => {
      const f = await nouveauFinanceur('refus de modification');
      const autre = await nouveauClient('autre fiche');
      for (const [quoi, corps, statut, message] of [
        ['fiche client changée', { clientId: autre.id }, 400, REFUS.seuleActivation], ['fiche client et actif', { actif: false, clientId: autre.id }, 400, REFUS.seuleActivation],
        ['clé inconnue', { actif: false, nom: 'TEST' }, 400, REFUS.seuleActivation], ['corps vide', {}, 400, REFUS.actif], ['actif « false »', { actif: 'false' }, 400, REFUS.actif],
        ['actif 0', { actif: 0 }, 400, REFUS.actif], ['actif null', { actif: null }, 400, REFUS.actif], ['inchangé', { actif: true }, 409, REFUS.financeurInchange],
      ]) await b.refuse(() => activer(f.id, corps), statut, message, quoi);
      for (const id of [randomUUID(), 'pas-un-identifiant']) await b.refuse(() => activer(id, { actif: false }), 404, REFUS.financeurIntrouvable, `financeur inconnu ${id}`);
      await desactiverClient(f.clientId);
      const { admin } = await ecriture(() => activer(f.id, { actif: false }, b.par('AT')), 200, 'désactivation, fiche client désactivée');
      assert.deepEqual(admin.map((e) => e.action), ['DESACTIVATION']);
      await b.refuse(() => activer(f.id, { actif: true }, b.par('AT')), 409, REFUS.reactivationClientDesactive, 'réactivation, fiche client désactivée');
      await b.refuse(() => activer(f.id, { actif: false }), 409, REFUS.financeurInchange, 'déjà désactivé');
      await reactiverClient(f.clientId);
      assert.equal((await b.ok(activer(f.id, { actif: true }, b.par('AT')))).actif, true, 'réactivation une fois la fiche réactivée');
    });

    // Audit des droits de #1050 (T1) : deux désactivations simultanées du même financeur. Le verrou de la ligne (SELECT … FOR UPDATE de
    // PATCH /api/financeurs/:id) les sérialise : la première écrit, la seconde relit « désactivé » et répond « inchangé ». Le verrou est
    // tenu par le test jusqu'à ce que les deux attendent : leur ordre ne dépend pas de la charge. Écarte : une route sans verrou (les
    // deux liraient « actif » et écriraient chacune une entrée DESACTIVATION, la seconde avec un « avant » faux).
    test('concurrence : deux désactivations simultanées du même financeur, sérialisées par le verrou de sa ligne : 200 puis 409 « inchangé », une seule entrée au journal', async () => {
      const f = await nouveauFinanceur('concurrence de l’activation');
      const entrees = async () => (await b.sql.query(`SELECT "action" FROM "JournalAdministration" WHERE "type" = 'FINANCEUR' AND "cibleId" = $1 ORDER BY "createdAt", "id"`, [f.id])).rows.map((e) => e.action);
      assert.deepEqual(await entrees(), ['CREATION']);
      const tenue = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT 1 FROM "Financeur" WHERE "id" = ${f.id} FOR UPDATE`, { contexte: 'verrou du financeur tenu par le test' });
      let reponses;
      try {
        const lancer = (code) => activer(f.id, { actif: false }, b.par(code)).then((r) => r);
        const premiere = lancer('AD');
        assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), 'la première demande attend le verrou du financeur');
        const seconde = lancer('AT');
        assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 2 }), 'la seconde demande attend aussi');
        tenue.liberer();
        await tenue.fin;
        reponses = await Promise.all([premiere, seconde]);
      } finally {
        tenue.liberer();
        await tenue.fin.catch(() => {});
      }
      assert.deepEqual(reponses.map((r) => [r.status, r.body.error ?? r.body.actif]), [[200, false], [409, REFUS.financeurInchange]], JSON.stringify(reponses.map((r) => r.body)));
      assert.deepEqual(await entrees(), ['CREATION', 'DESACTIVATION'], 'une seule entrée DESACTIVATION');
      assert.equal((await financeurEnBase(f.id)).actif, false);
    });

    // ==================================================================================================================
    // Location financée : création (Q-K6-2, « L'essentiel du contrat » ; choix par défaut 4 à 7).
    // ==================================================================================================================

    // Chaque compte admis crée une location, chacune avec une variante. Date de fin : veille de l'anniversaire, comme la fin d'un
    // engagement (finEngagement ; « aucun second calcul de dates », D2 du contrôle de cohérence). Écarte, pour la date de fin : le
    // jour anniversaire lui-même (2030-01-15 au lieu de 2030-01-14) ; une durée comptée en jours (36 × 30 jours : 2029-12-30) ; le
    // dernier jour du mois de l'anniversaire (2028-02-29 au lieu de 2028-02-28 pour 13 mois depuis le 31-01-2027, anniversaire
    // ramené au 29-02-2028) ; un anniversaire reporté au 1er mars pour un début au 29-02 (veille 2029-02-28 au lieu de 2029-02-27) ;
    // une année bissextile ignorée (2032-02-28 au lieu de 2032-02-29 pour 60 mois depuis le 01-03-2027). Écarte aussi : une
    // reconduction tacite posée « oui » ou laissée vide ; une option d'abonnement remplie par un paramètre de la société (taux
    // d'augmentation copié : NK-16 « pour les abonnement et non les financement » ; remise ; préavis) ; un numéro de dossier gardé
    // avec ses espaces ; un loyer arrondi, converti ou perdu ; une ligne de prix créée ; un financeur rendu sans la raison sociale de
    // sa fiche ; un « après » du journal qui ne serait pas le contrat rendu ; une autre table écrite.
    test('création d’une location financée par chaque compte admis : 201, fiche (financeur avec la raison sociale de sa fiche, numéro de dossier rogné, loyer au centime, reconduction tacite non, options d’abonnement vides, aucune ligne, date de fin la veille de l’anniversaire), ligne relue en base, une entrée CREATION ; seuls le contrat et le journal écrits ; liste et fiche par chaque compte admis', async () => {
      const f = await nouveauFinanceur('création');
      const variantes = [
        // [compte, corps envoyé, attendu en base (hors champs communs), date de fin]
        ['SA', { dateDebut: '15-01-2027', dureeEngagementMois: 36, numeroDossier: '  DOS 2027/0001  ', loyerHt: '1234,56' },
          { dateDebut: '2027-01-15T00:00:00', dureeEngagementMois: 36, numeroDossier: 'DOS 2027/0001', loyerHt: '1234.56', periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dateSignature: '2026-12-20' }, '2030-01-14'],
        ['AD', { dateDebut: '2027-01-31', dureeEngagementMois: '13', periodiciteFacturationMois: '6', terme: 'ECHU', dateSignature: '', loyerHt: '' },
          { dateDebut: '2027-01-31T00:00:00', dureeEngagementMois: 13, loyerHt: null, periodiciteFacturationMois: 6, terme: 'ECHU', dateSignature: null }, '2028-02-28'],
        ['AD-COM', { dateDebut: '29-02-2028', dureeEngagementMois: 12, periodiciteFacturationMois: 1, loyerHt: 0.01, reconductionTacite: false },
          { dateDebut: '2028-02-29T00:00:00', dureeEngagementMois: 12, loyerHt: '0.01', periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dateSignature: '2026-12-20' }, '2029-02-27'],
        ['DIR', { dateDebut: '01-03-2027', dureeEngagementMois: 60, periodiciteFacturationMois: 12, dateSignature: null, loyerHt: '9999999999,99' },
          { dateDebut: '2027-03-01T00:00:00', dureeEngagementMois: 60, loyerHt: '9999999999.99', periodiciteFacturationMois: 12, terme: 'A_ECHOIR', dateSignature: null }, '2032-02-29'],
        // Options d'abonnement envoyées vides (formulaire commun) : admises, et rien n'est rempli.
        ['AT', { loyerHt: null, preavisMois: null, dureeReconductionMois: '', regimeConsommateur: null, tauxRemise: '', tauxAugmentation: null, reconductionTacite: false, lignes: [] },
          { dateDebut: '2027-01-15T00:00:00', dureeEngagementMois: 36, loyerHt: null, periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dateSignature: '2026-12-20' }, '2030-01-14'],
        ['AT2', { loyerHt: ' 12,5 ' }, { dateDebut: '2027-01-15T00:00:00', dureeEngagementMois: 36, loyerHt: '12.50', periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dateSignature: '2026-12-20' }, '2030-01-14'],
      ];
      // Un taux d'augmentation et une remise de la société, non nuls : une location ne doit rien en recevoir.
      await regler({ tauxAugmentationAbonnements: '2,5', tauxRemiseTrimestrielle: '3' });
      try {
        for (const [code, envoye, attendu, fin] of variantes) {
          const corps = corpsLocation(f.id, envoye);
          const { res, tables, nouvelles, admin } = await ecriture(() => creer(corps, b.par(code)), 201, `création par ${code}`);
          assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : seuls le contrat et le journal sont écrits`);
          const c = res.body;
          assert.deepEqual([c.type, c.statut, c.clientId, c.financeurId, c.libelle, c.reconductionTacite], ['LOCATION', 'ACTIF', b.client.id, f.id, corps.libelle, false], `${code} : réponse`);
          assert.deepEqual(c.financeur, { id: f.id, actif: true, client: { id: f.clientId, raisonSociale: f.client.raisonSociale } }, `${code} : financeur et raison sociale de sa fiche`);
          assert.deepEqual(c.client, { id: b.client.id, raisonSociale: b.client.raisonSociale }, `${code} : locataire`);
          assert.deepEqual(CLES_OPTIONS.map((k) => c[k]), [null, null, null, null, null], `${code} : options d’abonnement vides`);
          assert.deepEqual([c.lignes, c.contratMaintenance, c.resiliationEffetLe], [[], null, null], `${code} : ni ligne, ni contrat de maintenance, ni résiliation`);
          assert.equal(c.dateFinLocation, fin, `${code} : date de fin, veille de l’anniversaire`);
          assert.equal(c.numeroDossier, attendu.numeroDossier ?? corps.numeroDossier.trim(), `${code} : numéro de dossier`);
          assert.equal(c.loyerHt, attendu.loyerHt === null ? null : Number(attendu.loyerHt), `${code} : loyer rendu en nombre`);
          assert.deepEqual(await contratEnBase(c.id), {
            type: 'LOCATION', statut: 'ACTIF', clientId: b.client.id, financeurId: f.id, numeroDossier: corps.numeroDossier.trim(), libelle: corps.libelle,
            reconductionTacite: false, preavisMois: null, dureeReconductionMois: null, regimeConsommateur: null, tauxRemise: null, tauxAugmentation: null,
            resiliationEffetLe: null, createdById: auteur(code).id, ...attendu,
          }, `${code} : ligne en base`);
          assert.deepEqual(admin, [], `${code} : rien au journal des paramètres et des droits`);
          assert.equal(nouvelles.length, 1, `${code} : une seule entrée`);
          const e = nouvelles[0];
          assert.deepEqual([e.cible, e.cibleId, e.contratRecurrentId, e.action, e.auteurId, e.auteurNom, e.avant, e.motif], ['CONTRAT_RECURRENT', c.id, c.id, 'CREATION', auteur(code).id, auteur(code).name, null, null], `${code} : entrée de création`);
          assert.deepEqual(e.apres, { ...commeAuJournal(c), lignes: [] }, `${code} : l’après est le contrat rendu (lignes vides, sans la date de fin calculée)`);
          for (const lecteur of ADMIS) {
            const lue = await fiche(c.id, b.par(lecteur));
            // Lot K-6d-1 : la fiche porte en plus les factures au financeur de la location (aucune ici), que la réponse de la
            // création ne porte pas.
            assert.deepEqual(lue.facturesFinanceur, [], `${code} : fiche lue par ${lecteur}, aucune facture au financeur`);
            assert.deepEqual(sans(lue, ['facturesFinanceur', 'signatureMoisArrete', 'commissionCompteeMois', 'remplacement', 'remplacementsPossibles', 'signalSignesPdf']), c, `${code} : fiche lue par ${lecteur}, égale à la réponse de la création`);
          }
        }
        const liste = await b.ok(b.appeler('get', '/contrats-recurrents', undefined, b.par('AT')));
        const lues = liste.filter((c) => c.financeurId === f.id);
        assert.equal(lues.length, variantes.length, 'la liste du registre rend les locations');
        assert.ok(lues.every((c) => c.type === 'LOCATION' && c.financeur?.client?.raisonSociale === f.client.raisonSociale && typeof c.numeroDossier === 'string'), 'chaque location de la liste porte son financeur et son numéro');
        assert.equal((await b.ok(financeurs())).find((x) => x.id === f.id)._count.contratsRecurrents, variantes.length, 'nombre de contrats du financeur');
      } finally {
        await regler({ tauxAugmentationAbonnements: '0', tauxRemiseTrimestrielle: '' });
      }
    });

    // Ordre de la route (lot K-6a) : saisie, puis locataire (404), puis financeur. Écarte : un financeur facultatif ; un financeur
    // désactivé, ou dont la fiche client est désactivée, qui recevrait une nouvelle location ; un financeur qui serait aussi le
    // locataire (le matériel lui serait vendu et loué à lui-même) ; un particulier locataire (question laissée pour plus tard, choix
    // le plus restrictif) ; un locataire inconnu ou désactivé admis ; un refus qui écrirait.
    test('création refusée sans rien écrire : financeur absent ou vide (400), inconnu (404), désactivé (409), fiche client du financeur désactivée (409), financeur égal au locataire (409), locataire particulier (409), locataire inconnu ou désactivé (404)', async () => {
      const desactive = await nouveauFinanceur('désactivé');
      await b.ok(activer(desactive.id, { actif: false }));
      const ficheDesactivee = await nouveauFinanceur('fiche désactivée');
      await desactiverClient(ficheDesactivee.clientId);
      const soiMeme = await nouveauFinanceur('locataire et financeur');
      const particulier = await nouveauParticulier('locataire');
      const locataireDesactive = await nouveauClient('locataire désactivé');
      await desactiverClient(locataireDesactive.id);
      const f = await commun();
      for (const [quoi, corps, statut, message] of [
        ['financeur absent', sans(corpsLocation(undefined), ['financeurId']), 400, REFUS.financeurAbsent],
        ['financeur vide', corpsLocation(''), 400, REFUS.financeurAbsent],
        ['financeur null', corpsLocation(null), 400, REFUS.financeurAbsent],
        ['financeur inconnu', corpsLocation(randomUUID()), 404, REFUS.financeurIntrouvable],
        ['financeur désactivé', corpsLocation(desactive.id), 409, REFUS.financeurDesactive],
        ['fiche client du financeur désactivée', corpsLocation(ficheDesactivee.id), 409, REFUS.clientFinanceurDesactive],
        ['financeur égal au locataire', corpsLocation(soiMeme.id, { clientId: soiMeme.clientId }), 409, REFUS.financeurLocataire],
        ['locataire particulier', corpsLocation(f.id, { clientId: particulier.id }), 409, REFUS.locataireParticulier],
        ['locataire inconnu', corpsLocation(f.id, { clientId: randomUUID() }), 404, REFUS.client],
        ['locataire désactivé', corpsLocation(f.id, { clientId: locataireDesactive.id }), 404, REFUS.client],
      ]) {
        for (const code of ['SA', 'AT']) await b.refuse(() => creer(corps, b.par(code)), statut, message, `${code} : ${quoi}`);
      }
    });

    // Choix par défaut 6 et 7 : une location n'a ni reconduction tacite, ni préavis, ni durée de reconduction, ni régime du client, ni
    // remise, ni augmentation (NK-16), ni ligne de prix. Écarte : une option envoyée avec une valeur ignorée en silence (elle serait
    // perdue sans que l'utilisateur le sache) ou acceptée ; zéro et « non » tenus pour vides (seule la reconduction « non », celle
    // d'une location, est admise) ; des lignes acceptées ou ignorées.
    // Audit des droits de #1050 (T2) : choix par défaut 3, « Une fiche passée en particulier ne finance plus de nouvelle location »
    // (financeurPourLocation, commit faea0643). Écarte : un financeur dont la fiche client est passée en particulier après son ajout qui
    // recevrait encore une location (l'ajout refuse un particulier, la création ne relisait que l'activation) ; un refus qui écrirait
    // quand même. Témoin : la fiche revenue à un type d'entreprise finance de nouveau.
    test('création refusée 409 sans rien écrire quand la fiche client du financeur est passée en particulier après son ajout ; admise de nouveau une fois la fiche revenue en entreprise', async () => {
      const f = await nouveauFinanceur('devenu particulier');
      const typeAvant = (await b.sql.query('SELECT "typeClient" FROM "Client" WHERE "id" = $1', [f.clientId])).rows[0].typeClient;
      await b.ok(b.appeler('put', `/clients/${f.clientId}`, { typeClient: 'PARTICULIER', siren: null, tvaIntra: null }));
      assert.equal((await b.sql.query('SELECT "typeClient" FROM "Client" WHERE "id" = $1', [f.clientId])).rows[0].typeClient, 'PARTICULIER', 'fiche passée en particulier');
      assert.equal((await financeurEnBase(f.id)).actif, true, 'financeur toujours actif');
      await b.refuse(() => creer(corpsLocation(f.id)), 409, REFUS.particulierFinanceur, 'fiche du financeur passée en particulier');
      await b.ok(b.appeler('put', `/clients/${f.clientId}`, { typeClient: typeAvant }));
      assert.equal((await creerLocation(f.id)).financeurId, f.id, 'témoin : fiche revenue en entreprise');
    });

    test('création refusée 400 sans rien écrire : options d’un abonnement envoyées avec une valeur (préavis 0 ou 3, durée de reconduction, régime oui ou non, remise 0 ou 5, taux d’augmentation 0 ou 2, reconduction tacite oui ou « true »), lignes non vides', async () => {
      const f = await commun();
      for (const [quoi, extra, message] of [
        ['préavis 0', { preavisMois: 0 }, REFUS.horsLocation], ['préavis 3', { preavisMois: 3 }, REFUS.horsLocation],
        ['durée de reconduction', { dureeReconductionMois: 12 }, REFUS.horsLocation], ['régime oui', { regimeConsommateur: true }, REFUS.horsLocation],
        ['régime non', { regimeConsommateur: false }, REFUS.horsLocation], ['remise 0', { tauxRemise: 0 }, REFUS.horsLocation], ['remise « 5 »', { tauxRemise: '5' }, REFUS.horsLocation],
        ['taux d’augmentation 0', { tauxAugmentation: 0 }, REFUS.horsLocation], ['taux d’augmentation « 2 »', { tauxAugmentation: '2' }, REFUS.horsLocation],
        ['reconduction oui', { reconductionTacite: true }, REFUS.horsLocation], ['reconduction « true »', { reconductionTacite: 'true' }, REFUS.horsLocation],
        ['une ligne', { lignes: [{ designation: 'TEST Loyer', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '15-01-2027' }] }, REFUS.lignes],
        ['lignes non listées', { lignes: 'TEST' }, REFUS.lignes],
      ]) await b.refuse(() => creer(corpsLocation(f.id, extra)), 400, message, quoi);
    });

    // Choix par défaut 4 : numéro de dossier obligatoire, 1 à 50 caractères, sans caractère de contrôle. Écarte : un numéro facultatif
    // ou fait d'espaces ; une longueur comptée en octets ou en unités UTF-16 (50 caractères accentués ou hors du plan de base
    // refusés) ; un caractère de contrôle ou une marque invisible acceptés.
    test('numéro de dossier : absent, vide, fait d’espaces, de plus de 50 caractères, avec un caractère de contrôle ou une marque invisible refusé 400 sans rien écrire ; 50 caractères admis, accents et caractères hors du plan de base compris', async () => {
      const f = await commun();
      for (const [quoi, corps] of [
        ['absent', sans(corpsLocation(f.id), ['numeroDossier'])], ['null', corpsLocation(f.id, { numeroDossier: null })], ['vide', corpsLocation(f.id, { numeroDossier: '' })],
        ['espaces', corpsLocation(f.id, { numeroDossier: '   ' })], ['51 caractères', corpsLocation(f.id, { numeroDossier: 'D'.repeat(51) })],
        ['caractère de contrôle', corpsLocation(f.id, { numeroDossier: 'DOS\u00071' })], ['saut de ligne', corpsLocation(f.id, { numeroDossier: 'DOS\n1' })],
        ['espace insécable de largeur nulle', corpsLocation(f.id, { numeroDossier: 'DOS\u200B1' })],
      ]) await b.refuse(() => creer(corps), 400, REFUS.numeroDossier, quoi);
      for (const numero of [`D${'é'.repeat(48)}${b.suffixe().slice(-1)}`, `${'𝔇'.repeat(49)}${b.suffixe().slice(-1)}`, `X${b.suffixe().slice(-1)}`]) {
        const c = await creerLocation(f.id, { numeroDossier: numero });
        assert.equal((await contratEnBase(c.id)).numeroDossier, numero, `numéro de ${[...numero].length} caractères admis`);
      }
    });

    // Montant (règle 2 de la méthode) : le loyer indicatif est stocké tel que saisi, au centime, jamais calculé. Lectures écartées :
    // « 12,345 » arrondi à 12,35 (demi au-dessus) ou à 12,34 (troncature) au lieu d'être refusé ; « 0,005 » arrondi à 0,01 ou à 0,00 ;
    // zéro admis comme « non connu » (vide le dit ; la base exige > 0) ; un négatif admis ; « 1234,56 » lu sans la virgule (123 456)
    // ou arrondi à l'euro (1 235) ; 9 999 999 999,99 perdu par un flottant (9 999 999 999,989 999…) ou refusé (onze chiffres
    // significatifs tenus pour trop) ; onze chiffres avant la virgule tronqués au lieu d'être refusés (DECIMAL(12,2)) ; la notation
    // scientifique lue (1e3 = 1 000) ; un loyer vide lu comme zéro.
    test('loyer indicatif : 0, « 0,00 », négatif, « 12,345 », « 0,005 », onze chiffres avant la virgule, notation scientifique ou texte refusés 400 sans rien écrire ; vide, null ou absent gardés null ; « 1234,56 », 0,01, « 1234.5 » et 9 999 999 999,99 gardés exactement en base et rendus en nombre', async () => {
      const f = await commun();
      for (const loyer of [0, '0', '0,00', -10, '-0,01', '12,345', '0,005', '10000000000', '1e3', 'mille', '12 000', true]) {
        await b.refuse(() => creer(corpsLocation(f.id, { loyerHt: loyer })), 400, REFUS.loyer, `loyer ${JSON.stringify(loyer)}`);
      }
      for (const [saisi, texte, nombre] of [
        ['1234,56', '1234.56', 1234.56], [0.01, '0.01', 0.01], ['1234.5', '1234.50', 1234.5], ['9999999999,99', '9999999999.99', 9999999999.99], ['', null, null], [null, null, null], [undefined, null, null],
      ]) {
        const corps = saisi === undefined ? sans(corpsLocation(f.id), ['loyerHt']) : corpsLocation(f.id, { loyerHt: saisi });
        const c = await b.ok(creer(corps), 201);
        assert.equal((await contratEnBase(c.id)).loyerHt, texte, `loyer ${JSON.stringify(saisi)} : en base`);
        assert.equal(c.loyerHt, nombre, `loyer ${JSON.stringify(saisi)} : rendu`);
        assert.equal((await journalContrat(c.id))[0].apres.loyerHt, nombre, `loyer ${JSON.stringify(saisi)} : au journal, en nombre`);
      }
    });

    // Choix par défaut 5 : durée obligatoire, sans « sans engagement », bornée par les paramètres d'engagement lus au moment de la
    // saisie. Écarte : une durée facultative (location sans fin) ; null lu comme « sans engagement » ; des bornes exclusives (12 ou
    // 60 refusés) ou écrites en dur (12 encore admis une fois le minimum porté à 24) ; une durée décimale arrondie.
    test('durée : absente, null, vide, décimale ou hors des bornes d’engagement (11, 61) refusée 400 sans rien écrire ; 12 et 60 admises ; minimum des paramètres porté à 24 : 12 refusé, 24 admis', async () => {
      const f = await commun();
      await b.refuse(() => creer(sans(corpsLocation(f.id), ['dureeEngagementMois'])), 400, REFUS.dureeAbsente, 'durée absente');
      for (const duree of [null, '', 11, 61, 12.5, '12,5', 0, -12, 'douze']) {
        await b.refuse(() => creer(corpsLocation(f.id, { dureeEngagementMois: duree })), 400, REFUS.duree(12, 60), `durée ${JSON.stringify(duree)}`);
      }
      for (const duree of [12, 60]) assert.equal((await creerLocation(f.id, { dureeEngagementMois: duree })).dureeEngagementMois, duree, `durée ${duree} admise`);
      await regler({ engagementMinMois: 24 });
      try {
        await b.refuse(() => creer(corpsLocation(f.id, { dureeEngagementMois: 12 })), 400, REFUS.duree(24, 60), 'durée 12 sous un minimum de 24');
        assert.equal((await creerLocation(f.id, { dureeEngagementMois: 24 })).dureeEngagementMois, 24, 'durée 24 admise');
      } finally {
        await regler({ engagementMinMois: 12 });
      }
    });

    // Champs communs à tout contrat, lus par la saisie de la location. Écarte : une valeur par défaut posée pour un champ absent
    // (« pas de valeurs par defaut », réponse de Nelson du 28-11-2026) ; une périodicité hors de 1, 3, 6 et 12 ; un terme lu sans casse.
    test('création refusée 400 sans rien écrire : libellé, date de début, date de signature, périodicité et terme invalides ou absents', async () => {
      const f = await commun();
      for (const [quoi, corps, message] of [
        ['libellé absent', sans(corpsLocation(f.id), ['libelle']), REFUS.libelle], ['libellé de 2 caractères', corpsLocation(f.id, { libelle: 'ab' }), REFUS.libelle],
        ['date de début absente', sans(corpsLocation(f.id), ['dateDebut']), REFUS.dateDebut], ['date de début impossible', corpsLocation(f.id, { dateDebut: '31-02-2027' }), REFUS.dateDebut],
        ['date de signature impossible', corpsLocation(f.id, { dateSignature: '32-12-2026' }), REFUS.dateSignature],
        ['périodicité absente', sans(corpsLocation(f.id), ['periodiciteFacturationMois']), REFUS.periodicite], ['périodicité 2', corpsLocation(f.id, { periodiciteFacturationMois: 2 }), REFUS.periodicite],
        ['terme absent', sans(corpsLocation(f.id), ['terme']), REFUS.terme], ['terme en minuscules', corpsLocation(f.id, { terme: 'echu' }), REFUS.terme],
      ]) await b.refuse(() => creer(corps), 400, message, quoi);
    });

    // Choix par défaut 4 : numéro unique par financeur parmi les contrats non annulés (une location saisie par erreur s'annule et se
    // ressaisit). Écarte : une unicité globale (même numéro refusé chez un autre financeur) ; une unicité par locataire (même numéro
    // admis chez le même financeur pour un autre locataire) ; une location clôturée qui libérerait son numéro ; une location annulée
    // qui le garderait ; un doublon rendu 500 ; deux créations concurrentes qui passeraient toutes deux.
    test('numéro de dossier unique par financeur, hors location annulée : même numéro chez le même financeur refusé 409 (autre locataire, location clôturée compris), admis chez un autre financeur, de nouveau admis après l’annulation ; deux créations concurrentes : une seule', async () => {
      const f = await nouveauFinanceur('unicité');
      const autreFinanceur = await nouveauFinanceur('unicité, autre');
      const autreLocataire = await nouveauClient('autre locataire');
      const numero = `TEST-UNIQUE-${b.suffixe()}`;
      // Avec son site de livraison : elle est clôturée plus bas (refus de la clôture sans site, réponse de Nelson du 26-12-2026).
      const premiere = await creerLocation(f.id, await avecSite({ numeroDossier: numero }));
      await b.refuse(() => creer(corpsLocation(f.id, { numeroDossier: numero })), 409, REFUS.dossierEnDouble, 'même financeur, même locataire');
      await b.refuse(() => creer(corpsLocation(f.id, { numeroDossier: numero, clientId: autreLocataire.id }), b.par('AT')), 409, REFUS.dossierEnDouble, 'même financeur, autre locataire');
      await b.refuse(() => creer(corpsLocation(f.id, { numeroDossier: `  ${numero} ` })), 409, REFUS.dossierEnDouble, 'même numéro entouré d’espaces');
      const chezAutre = await creerLocation(autreFinanceur.id, { numeroDossier: numero });
      assert.equal(chezAutre.numeroDossier, numero, 'même numéro admis chez un autre financeur');
      await b.ok(changerStatut(premiere.id, { statut: 'TERMINE', motif: 'TEST clôture de la première location' }));
      await b.refuse(() => creer(corpsLocation(f.id, { numeroDossier: numero })), 409, REFUS.dossierEnDouble, 'location clôturée : le numéro reste pris');
      const numeroAnnule = `TEST-ANNULE-${b.suffixe()}`;
      const annulee = await creerLocation(f.id, { numeroDossier: numeroAnnule });
      await b.ok(changerStatut(annulee.id, { statut: 'ANNULE', motif: 'TEST location saisie par erreur' }));
      const ressaisie = await creerLocation(f.id, { numeroDossier: numeroAnnule });
      assert.deepEqual([ressaisie.numeroDossier, (await contratEnBase(annulee.id)).statut], [numeroAnnule, 'ANNULE'], 'numéro de nouveau admis après l’annulation');
      const concurrent = `TEST-CONCURRENT-${b.suffixe()}`;
      const reponses = await Promise.all([creer(corpsLocation(f.id, { numeroDossier: concurrent }), b.par('AD')), creer(corpsLocation(f.id, { numeroDossier: concurrent }), b.par('AT'))]);
      assert.deepEqual(reponses.map((r) => r.status).sort(), [201, 409], JSON.stringify(reponses.map((r) => r.body)));
      assert.equal(reponses.find((r) => r.status === 409).body.error, REFUS.dossierEnDouble);
      assert.equal((await b.sql.query(`SELECT count(*)::int AS n FROM "ContratRecurrent" WHERE "financeurId" = $1 AND "numeroDossier" = $2`, [f.id, concurrent])).rows[0].n, 1, 'une seule location');
    });

    // Droits du registre sur une location (choix par défaut 1). Écarte : une location ouverte à un compte que le registre refuse ;
    // une clé d'intégration admise ; une route /api/v1.
    test('location : création, modification, lecture et clôture refusées 403 aux sept autres types de compte, 401 sans session et par une clé d’intégration portant tous les scopes ; rien d’écrit', async () => {
      const f = await commun();
      const c = await creerLocation(f.id);
      const cleAuth = await cle();
      const routes = [
        ['post', '/contrats-recurrents', corpsLocation(f.id)], ['get', `/contrats-recurrents/${c.id}`], ['patch', `/contrats-recurrents/${c.id}`, { libelle: 'TEST Libellé refusé', motif: 'TEST motif refusé' }],
        ['patch', `/contrats-recurrents/${c.id}/statut`, { statut: 'TERMINE', motif: 'TEST motif refusé' }],
      ];
      for (const [methode, chemin, corps] of routes) {
        for (const code of AUTRES_TYPES) await b.refuse(() => b.appeler(methode, chemin, corps, b.par(code)), 403, REFUS.garde, `${code} ${methode.toUpperCase()} ${chemin}`);
        await b.refuse(() => b.appeler(methode, chemin, corps, null), 401, REFUS.authentification, `sans session ${methode.toUpperCase()} ${chemin}`);
        await b.refuse(() => b.appeler(methode, chemin, corps, cleAuth), 401, REFUS.session, `clé d’intégration ${methode.toUpperCase()} ${chemin}`);
      }
      await b.refuse(() => b.appeler('post', '/v1/contrats-recurrents', corpsLocation(f.id), cleAuth), 404, undefined, 'aucune route /api/v1');
    });

    // ==================================================================================================================
    // Location financée : modification (avec un motif ; financeur figé, choix par défaut 4).
    // ==================================================================================================================

    // Chaque compte admis modifie un champ différent. Écarte : une modification sans entrée, ou une entrée sans motif, au nom d'un
    // autre compte ; un « avant » qui ne serait pas le contrat lu avant l'écriture ; un « après » qui ne serait pas le contrat rendu ;
    // un motif gardé avec ses espaces ; un autre champ touché ; un loyer arrondi ; un loyer qu'on ne pourrait plus vider ; une date de
    // fin qui ne suivrait pas la durée ; une autre table écrite.
    test('modification d’une location par chaque compte admis, avec un motif : libellé, date de signature, numéro de dossier, loyer (vidé compris), périodicité, terme, durée ; 200, seul le champ envoyé change, entrée MODIFICATION (avant, après, motif rogné) ; la date de fin suit la durée', async () => {
      const f = await commun();
      const c = await creerLocation(f.id, { loyerHt: '1234,56' });
      const nouveauNumero = `TEST-MODIFIE-${b.suffixe()}`;
      const changements = [
        ['SA', { libelle: '  TEST Location renommée  ' }, { libelle: 'TEST Location renommée' }],
        ['AD', { dateSignature: '22-12-2026' }, { dateSignature: '2026-12-22' }],
        ['AD-COM', { numeroDossier: `  ${nouveauNumero}  ` }, { numeroDossier: nouveauNumero }],
        ['DIR', { loyerHt: '1500,05' }, { loyerHt: '1500.05' }],
        // Lot K-6b (N-3 de #1051) : un loyer étant en place (1 500,05 € par trimestre), la périodicité ne change plus sans lui ; il
        // est envoyé avec elle. 5 800,10 € par an : ni le loyer gardé (1 500,05), ni converti au rapport des périodicités
        // (1 500,05 × 4 = 6 000,20).
        ['AT', { periodiciteFacturationMois: '12', loyerHt: '5800,10' }, { periodiciteFacturationMois: 12, loyerHt: '5800.10' }],
        ['AT2', { terme: 'ECHU' }, { terme: 'ECHU' }],
        ['AT', { dureeEngagementMois: 48 }, { dureeEngagementMois: 48 }],
        ['SA', { loyerHt: '' }, { loyerHt: null }],
        ['AD', { dateSignature: null }, { dateSignature: null }],
      ];
      for (const [code, corps, attendu] of changements) {
        const ligneAvant = await contratEnBase(c.id);
        const avant = commeAuJournal(await fiche(c.id));
        const motif = `TEST modification par ${code} (${Object.keys(corps)[0]})`;
        const { res, tables, nouvelles } = await ecriture(() => modifier(c.id, { ...corps, motif: `  ${motif} ` }, b.par(code)), 200, `${code} : ${JSON.stringify(corps)}`);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : seuls le contrat et le journal sont écrits`);
        assert.deepEqual(await contratEnBase(c.id), { ...ligneAvant, ...attendu }, `${code} : seul le champ envoyé change`);
        assert.equal(nouvelles.length, 1, `${code} : une seule entrée`);
        const e = nouvelles[0];
        assert.deepEqual([e.action, e.cible, e.contratRecurrentId, e.auteurId, e.auteurNom, e.motif], ['MODIFICATION', 'CONTRAT_RECURRENT', c.id, auteur(code).id, auteur(code).name, motif], `${code} : entrée`);
        assert.deepEqual(e.avant, avant, `${code} : l’avant est le contrat lu avant`);
        // Lot K-6b (N-2 de #1051) : la réponse porte en plus la date de fin, calculée à la lecture, que le journal ne garde pas.
        assert.deepEqual(e.apres, commeAuJournal(json(res.body)), `${code} : l’après est le contrat rendu, sans sa date de fin calculée`);
        assert.equal(res.body.dateFinLocation, (await fiche(c.id)).dateFinLocation, `${code} : la réponse porte la date de fin de la fiche`);
        assert.deepEqual(res.body.financeur, { id: f.id, actif: true, client: { id: f.clientId, raisonSociale: f.client.raisonSociale } }, `${code} : financeur inchangé`);
      }
      const lue = await fiche(c.id);
      assert.deepEqual([lue.dureeEngagementMois, lue.dateFinLocation], [48, '2031-01-14'], 'la date de fin suit la durée (15-01-2027 + 48 mois, veille)');
      assert.deepEqual([lue.loyerHt, lue.numeroDossier], [null, nouveauNumero]);
    });

    // Écarte : un financeur changé (ou renvoyé à sa valeur) ignoré en silence au lieu d'être refusé ; le client, le type ou la date
    // de début modifiables ; une option d'abonnement acceptée sur une location ; un taux d'augmentation posé par la modification ; une
    // demande sans effet journalisée ; un numéro en double admis ou rendu 500 ; une durée retirée (location sans fin) ; une saisie
    // invalide acceptée ; une modification sans motif ; une location terminée ou annulée modifiable.
    test('modification d’une location refusée sans rien écrire : financeur (400, même à sa valeur), client, type ou date de début (400), options d’un abonnement (400), taux d’augmentation (400, par sa route), inchangé (409), numéro en double chez le même financeur (409), durée nulle ou hors bornes (400), numéro ou loyer invalide (400), sans motif (400), location terminée ou annulée (409)', async () => {
      const f = await commun();
      const autre = await nouveauFinanceur('modification, autre');
      const c = await creerLocation(f.id, { loyerHt: '1234,56', reconductionTacite: false });
      // La voisine porte son site de livraison : elle est clôturée plus bas (refus de la clôture sans site, 26-12-2026).
      const voisine = await creerLocation(f.id, await avecSite());
      const annulee = await creerLocation(f.id);
      await b.ok(changerStatut(annulee.id, { statut: 'ANNULE', motif: 'TEST annulation de la voisine' }));
      const motif = 'TEST modification refusée';
      for (const [quoi, corps, statut, message] of [
        ['autre financeur', { financeurId: autre.id }, 400, REFUS.financeurFige], ['même financeur', { financeurId: f.id }, 400, REFUS.financeurFige],
        ['financeur null', { financeurId: null, libelle: 'TEST Libellé' }, 400, REFUS.financeurFige],
        ['client', { clientId: b.client.id }, 400, REFUS.figes], ['type', { type: 'ABONNEMENT' }, 400, REFUS.figes], ['date de début', { dateDebut: '01-02-2027' }, 400, REFUS.figes],
        ['préavis', { preavisMois: 1 }, 400, REFUS.horsLocation], ['reconduction oui', { reconductionTacite: true }, 400, REFUS.horsLocation],
        ['remise', { tauxRemise: '5' }, 400, REFUS.horsLocation], ['régime', { regimeConsommateur: true }, 400, REFUS.horsLocation],
        ['durée de reconduction', { dureeReconductionMois: 12 }, 400, REFUS.horsLocation], ['taux d’augmentation', { tauxAugmentation: '2' }, 400, REFUS.tauxParSaRoute],
        ['inchangé (même libellé)', { libelle: c.libelle }, 409, REFUS.inchange], ['inchangé (même loyer, autre écriture)', { loyerHt: '1234.560' }, 400, REFUS.loyer],
        ['inchangé (même loyer)', { loyerHt: '1234.56' }, 409, REFUS.inchange], ['inchangé (reconduction non)', { reconductionTacite: false }, 409, REFUS.inchange],
        ['inchangé (options vides)', { preavisMois: null, tauxRemise: '' }, 409, REFUS.inchange], ['inchangé (même numéro rogné)', { numeroDossier: ` ${c.numeroDossier} ` }, 409, REFUS.inchange],
        ['numéro de la voisine', { numeroDossier: voisine.numeroDossier }, 409, REFUS.dossierEnDouble],
        ['durée null', { dureeEngagementMois: null }, 400, REFUS.duree(12, 60)], ['durée 61', { dureeEngagementMois: 61 }, 400, REFUS.duree(12, 60)],
        ['numéro vide', { numeroDossier: '' }, 400, REFUS.numeroDossier], ['loyer nul', { loyerHt: 0 }, 400, REFUS.loyer], ['loyer à trois décimales', { loyerHt: '10,005' }, 400, REFUS.loyer],
        ['périodicité 2', { periodiciteFacturationMois: 2 }, 400, REFUS.periodicite], ['terme inconnu', { terme: 'MENSUEL' }, 400, REFUS.terme],
      ]) await b.refuse(() => modifier(c.id, { ...corps, motif }), statut, message, quoi);
      await b.refuse(() => modifier(c.id, { libelle: 'TEST Libellé sans motif' }), 400, REFUS.motif, 'sans motif');
      // Le numéro d'une location annulée est libre (index hors annulée) : admis.
      assert.equal((await b.ok(modifier(c.id, { numeroDossier: annulee.numeroDossier, motif: 'TEST reprise du numéro d’une location annulée' }))).numeroDossier, annulee.numeroDossier, 'numéro d’une location annulée admis');
      await b.ok(changerStatut(voisine.id, { statut: 'TERMINE', motif: 'TEST clôture de la voisine' }));
      await b.refuse(() => modifier(voisine.id, { libelle: 'TEST Libellé après clôture', motif }), 409, REFUS.terminal, 'location terminée');
      await b.refuse(() => modifier(annulee.id, { libelle: 'TEST Libellé après annulation', motif }), 409, REFUS.terminal, 'location annulée');
    });

    // Écarte : un numéro de dossier ou un loyer acceptés (ou ignorés en silence) sur un abonnement ou un contrat de maintenance (la
    // base les refuserait : CHECK ContratRecurrent_location_check).
    test('abonnement et maintenance : numéro de dossier ou loyer indicatif envoyés à la modification refusés 400 « … ne concernent qu’une location financée. » sans rien écrire ; financeur refusé 400', async () => {
      for (const type of ['ABONNEMENT', 'MAINTENANCE']) {
        const contrat = await b.creerContrat({ type, dateDebut: '01-01-2027' });
        for (const [quoi, corps, message] of [
          ['numéro de dossier', { numeroDossier: 'TEST-DOS-1' }, REFUS.champsLocation], ['loyer', { loyerHt: '100' }, REFUS.champsLocation],
          ['loyer vide', { loyerHt: '' }, REFUS.champsLocation], ['libellé et numéro', { libelle: 'TEST Libellé', numeroDossier: 'TEST-DOS-2' }, REFUS.champsLocation],
          ['financeur', { financeurId: (await commun()).id }, REFUS.financeurFige],
        ]) await b.refuse(() => modifier(contrat.id, { ...corps, motif: 'TEST modification refusée' }), 400, message, `${type} : ${quoi}`);
      }
    });

    // Choix par défaut 3 : « un financeur désactivé reste sur ses contrats ». Écarte : une location dont le financeur est désactivé
    // (ou dont la fiche client du financeur l'est) devenue impossible à modifier ou à clôturer ; un financeur désactivé retiré de la
    // fiche. Location créée avec son site de livraison, qu'exige sa clôture (refus de la clôture sans site, 26-12-2026).
    test('une location dont le financeur est désactivé, puis dont la fiche client du financeur l’est aussi, reste lisible, modifiable et clôturable, et rend son financeur désactivé', async () => {
      const f = await nouveauFinanceur('désactivé après coup');
      const c = await creerLocation(f.id, await avecSite());
      await b.ok(activer(f.id, { actif: false }));
      await desactiverClient(f.clientId);
      assert.deepEqual((await fiche(c.id, b.par('AT'))).financeur, { id: f.id, actif: false, client: { id: f.clientId, raisonSociale: f.client.raisonSociale } }, 'fiche : financeur désactivé');
      const maj = await b.ok(modifier(c.id, { loyerHt: '99,90', motif: 'TEST loyer revu par le financeur' }, b.par('AT')));
      assert.deepEqual([maj.loyerHt, maj.financeurId], [99.9, f.id]);
      assert.equal((await b.ok(changerStatut(c.id, { statut: 'TERMINE', motif: 'TEST fin de la location' }, b.par('AT')))).statut, 'TERMINE');
    });

    // ==================================================================================================================
    // Gardes de l'API (B4 du contrôle de cohérence ; Q-K6-1 « Le financeur » : aucune facture, ni ligne, ni résiliation, ni
    // échéancier, ni augmentation, ni rattachement de maintenance).
    // ==================================================================================================================

    // Écarte, pour chaque chemin : une écriture admise (ligne, résiliation notée, contrat de maintenance rattaché, facture, taux) ; un
    // échéancier ou un aperçu calculés avec les règles de facturation d'Iris (B2) ; un refus rendu sous un autre message, qui ne dirait
    // pas pourquoi ; un refus après une écriture. Les chemins qui supposent une résiliation notée ou une reconduction tacite (facture
    // de l'engagement restant, information avant reconduction, annulation et confirmation de la résiliation) restent refusés (409),
    // une location n'en ayant pas.
    test('gardes de l’API sur une location : ajout de ligne, résiliation, rattachement d’un contrat de maintenance, échéancier, aperçu et création de la facture d’une échéance, taux d’augmentation refusés 409 au message exact, sans rien écrire, pour l’administration et l’assistante technique ; facture de l’engagement restant, information avant reconduction, annulation de la résiliation refusées 409 sans rien écrire', async () => {
      const f = await commun();
      // Avec son site de livraison : la location est clôturée à la fin du test (refus de la clôture sans site, 26-12-2026).
      const c = await creerLocation(f.id, await avecSite({ dateDebut: '15-01-2027' }));
      const maintenance = await b.ok(b.appeler('post', '/contrats-maintenance', {
        clientId: b.client.id, titre: `TEST Maintenance K-6a ${b.suffixe()}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-03-2027',
      }), 201);
      const jour = jourSociete();
      for (const code of ['SA', 'AD', 'DIR', 'AT', 'AT2']) {
        const auth = b.par(code);
        for (const [quoi, appel, message] of [
          ['ajout d’une ligne', () => b.appeler('post', `/contrats-recurrents/${c.id}/lignes`, { designation: 'TEST Loyer', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '15-01-2027', motif: 'TEST ajout refusé' }, auth), REFUS.lignes],
          ['résiliation', () => b.appeler('post', `/contrats-recurrents/${c.id}/resiliation`, { dateDemande: fr(jour), initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '15-06-2027', motif: 'TEST résiliation refusée', canal: 'LETTRE_RECOMMANDEE' }, auth), REFUS.resiliation],
          ['rattachement', () => b.appeler('post', `/contrats-recurrents/${c.id}/rattachement`, { contratMaintenanceId: maintenance.id, motif: 'TEST rattachement refusé' }, auth), REFUS.rattachement],
          ['échéancier', () => b.appeler('get', `/contrats-recurrents/${c.id}/echeancier`, undefined, auth), REFUS.echeancier],
          ['aperçu de la facture d’une échéance', () => b.appeler('get', `/contrats-recurrents/${c.id}/echeances/2027-01-15/apercu-facture`, undefined, auth), REFUS.facture],
          ['facture d’une échéance', () => b.appeler('post', `/contrats-recurrents/${c.id}/echeances/2027-01-15/facture`, { dateEmission: fr(jour), dateEcheance: fr(jour), totalHtAttendu: 0 }, auth), REFUS.facture],
          ['taux d’augmentation', () => b.appeler('patch', `/contrats-recurrents/${c.id}/taux-augmentation`, { tauxAugmentation: '2', motif: 'TEST taux refusé' }, auth), REFUS.horsLocation],
          ['aperçu de la facture de l’engagement restant', () => b.appeler('get', `/contrats-recurrents/${c.id}/engagement-restant/apercu-facture`, undefined, auth), REFUS.sansJusquAuTerme],
          ['facture de l’engagement restant', () => b.appeler('post', `/contrats-recurrents/${c.id}/engagement-restant/facture`, { dateEmission: fr(jour), dateEcheance: fr(jour), totalHtAttendu: 0 }, auth), REFUS.sansJusquAuTerme],
          ['information avant reconduction', () => b.appeler('post', `/contrats-recurrents/${c.id}/reconduction/envois`, { dateReconduction: '15-01-2030', dateEnvoi: fr(jour), canal: 'LETTRE_NOMINATIVE' }, auth), REFUS.nonConcerne],
          ['annulation de la résiliation', () => b.appeler('post', `/contrats-recurrents/${c.id}/resiliation/annulation`, { motif: 'TEST annulation refusée', dateAccordClient: fr(jour), moyenAccordClient: 'Courriel du client' }, auth), REFUS.aucuneResiliation],
        ]) await b.refuse(appel, 409, message, `${code} : ${quoi}`);
      }
      assert.equal((await b.sql.query('SELECT "contratRecurrentId" FROM "ContratMaintenance" WHERE "id" = $1', [maintenance.id])).rows[0].contratRecurrentId, null, 'contrat de maintenance non rattaché');
      // Une location terminée reste sans taux d'augmentation (refus de la location d'abord, quel que soit le statut).
      await b.ok(changerStatut(c.id, { statut: 'TERMINE', motif: 'TEST clôture avant le taux' }));
      await b.refuse(() => b.appeler('patch', `/contrats-recurrents/${c.id}/taux-augmentation`, { tauxAugmentation: '2', motif: 'TEST taux refusé' }), 409, REFUS.horsLocation, 'location terminée : taux');
    });

    // Choix par défaut 8 (« Clôture motivée à tout moment ») : sans aucun jour facturé, la règle 4 « C » (« un contrat ne se clôt qu'à
    // partir de son dernier jour facturé ») n'a pas d'objet. Écarte : une clôture refusée avant le début ou avant la fin de la durée ;
    // une clôture sans motif ; une annulation refusée ; une entrée absente ou d'une autre action.
    // Depuis la réponse de Nelson du 26-12-2026 (« Refuser la clôture sans adresse »), la location clôturée porte son site de
    // livraison ; la location annulée n'en a pas (l'annulation n'est pas visée). Le refus sans site : location-cloture-sans-site.test.mjs.
    test('clôture (TERMINE) admise à tout moment avec un motif, même avant le début de la location, par chaque compte admis, pour une location qui porte son site de livraison ; annulation admise sans site ; entrées CLOTURE et ANNULATION ; sans motif 400', async () => {
      const f = await commun();
      for (const code of ADMIS) {
        for (const [statut, action, debut] of [['TERMINE', 'CLOTURE', '15-01-2027'], ['TERMINE', 'CLOTURE', '01-01-2026'], ['ANNULE', 'ANNULATION', '15-01-2027']]) {
          const c = await creerLocation(f.id, statut === 'TERMINE' ? await avecSite({ dateDebut: debut }) : { dateDebut: debut });
          await b.refuse(() => changerStatut(c.id, { statut }, b.par(code)), 400, REFUS.motif, `${code} ${statut} : sans motif`);
          const avant = commeAuJournal(await fiche(c.id));
          const motif = `TEST ${action} de la location par ${code}`;
          const { res, tables, nouvelles } = await ecriture(() => changerStatut(c.id, { statut, motif }, b.par(code)), 200, `${code} ${statut} (début ${debut})`);
          assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} ${statut} : tables`);
          assert.equal((await contratEnBase(c.id)).statut, statut, `${code} ${statut} : en base`);
          assert.equal(nouvelles.length, 1);
          assert.deepEqual([nouvelles[0].action, nouvelles[0].motif, nouvelles[0].auteurId], [action, motif, auteur(code).id], `${code} ${statut} : entrée`);
          assert.deepEqual(nouvelles[0].avant, avant, `${code} ${statut} : avant`);
          assert.deepEqual(nouvelles[0].apres, json(res.body), `${code} ${statut} : après`);
        }
      }
    });

    // Facturation automatique (K-2 ; contrôle de cohérence, note sur K-2 : « Exclure la location financée n'est pas une contradiction,
    // puisque Iris n'y facture rien »). Une location n'a pas de ligne (garde de l'API et de la base) : sans ligne, aucune période ne
    // serait listée de toute façon. Pour éprouver l'exclusion elle-même, une ligne lui est forcée en base (session_replication_role à
    // replica, le temps de l'écrire, ce qui contourne ses déclencheurs). Un abonnement témoin, à la même ligne et aux mêmes dates, prouve
    // qu'une telle ligne donne une période due. Écarte : une location listée dans les périodes dues sans facture (« Périodes dues sans
    // facture », B4) ; une location reprise par le passage (facture, ou période refusée par la garde de la facture d'une échéance) ; un
    // témoin absent, qui rendrait le test muet.
    test('facturation automatique : une location, même portant une ligne forcée en base, n’apparaît ni dans les périodes dues sans facture de l’état ni dans le passage (aucune facture, aucun refus) ; un abonnement témoin de même ligne y apparaît', async () => {
      const f = await commun();
      const jour = jourSociete();
      const debut = premierDuMois(jour);
      const calendrier = (await b.sql.query(`SELECT "joursOuvres", "joursFeries", to_char("facturationAutomatiqueDepuis", 'YYYY-MM-DD') AS depuis FROM "Parametres" WHERE "id" = 'singleton'`)).rows[0];
      // Sept jours ouvrés, aucun jour férié (le test ne dépend pas du jour où il tourne), réglage actif depuis le premier du mois.
      await b.sql.query(`UPDATE "Parametres" SET "joursOuvres" = $1::int[], "joursFeries" = $2::text[], "facturationAutomatiqueDepuis" = $3::date WHERE "id" = 'singleton'`, [[1, 2, 3, 4, 5, 6, 7], [], debut]);
      try {
        const temoin = await b.creerContrat({ dateDebut: fr(debut), lignes: [b.ligne({ dateDebut: fr(debut), designation: `TEST Témoin K-6a ${b.suffixe()}` })] });
        const location = await creerLocation(f.id, { dateDebut: fr(debut), dureeEngagementMois: 12, periodiciteFacturationMois: 1 });
        const connexion = await b.pool.connect();
        try {
          await connexion.query('BEGIN');
          await connexion.query('SET LOCAL session_replication_role = replica');
          await connexion.query(...inserer('ContratRecurrentLigne', ligneDePrixSql(location.id, { dateDebut: `${debut}T00:00:00.000Z` })));
          await connexion.query('COMMIT');
        } catch (erreur) {
          await connexion.query('ROLLBACK').catch(() => {});
          throw erreur;
        } finally {
          connexion.release();
        }
        assert.equal((await b.sql.query('SELECT count(*)::int AS n FROM "ContratRecurrentLigne" WHERE "contratRecurrentId" = $1', [location.id])).rows[0].n, 1, 'ligne forcée sur la location');
        for (const code of ['SA', 'AT']) {
          const etat = await b.sansEcriture(() => b.appeler('get', '/contrats-recurrents/facturation-automatique', undefined, b.par(code)), 200, `${code} : état`);
          assert.ok(etat.periodesSansFacture.some((p) => p.contrat.id === temoin.id && p.periodeDebut === debut), `${code} : témoin listé (${JSON.stringify(etat.periodesSansFacture.map((p) => [p.contrat.libelle, p.periodeDebut]))})`);
          assert.deepEqual(etat.periodesSansFacture.filter((p) => p.contrat.id === location.id), [], `${code} : la location n’est pas listée`);
        }
        await b.refuse(() => b.appeler('get', `/contrats-recurrents/${location.id}/echeancier`), 409, REFUS.echeancier, 'échéancier toujours refusé');
        const reponse = await b.ok(b.appeler('post', '/contrats-recurrents/facturation-automatique/passages', {}), 201);
        const passage = reponse.execution ?? reponse;
        const facturesTemoin = (await b.facturesDuContrat(temoin.id)).length;
        const refusTemoin = passage.periodesRefusees.filter((p) => p.contratId === temoin.id).length;
        assert.ok(facturesTemoin + refusTemoin >= 1, `témoin repris par le passage : ${JSON.stringify(passage)}`);
        assert.deepEqual(passage.periodesRefusees.filter((p) => p.contratId === location.id), [], 'location : aucune période refusée');
        assert.ok(!JSON.stringify(passage.erreurs ?? []).includes(location.id), 'location : aucune erreur');
        assert.deepEqual(await b.facturesDuContrat(location.id), [], 'location : aucune facture');
      } finally {
        await b.sql.query(`UPDATE "Parametres" SET "joursOuvres" = $1::int[], "joursFeries" = $2::text[], "facturationAutomatiqueDepuis" = $3::date WHERE "id" = 'singleton'`, [calendrier.joursOuvres, calendrier.joursFeries, calendrier.depuis]);
      }
    });

    // ==================================================================================================================
    // Gardes de la base (SQL direct, essais annulés) : déclencheurs et contraintes de la migration du lot.
    // ==================================================================================================================

    // Écarte : une garde de l'API seule, qu'une écriture hors de l'API contournerait (ligne, facture, contrat de maintenance,
    // information avant reconduction posés sur une location ; financeur changé ; fiche client d'un financeur changée) ; une garde
    // trop large, qui refuserait les mêmes écritures sur un abonnement (témoins).
    test('base : ligne de prix, facture (ajout et rattachement), contrat de maintenance et information avant reconduction refusés sur une location ; financeur d’une location et fiche client d’un financeur figés ; activation d’un financeur modifiable ; témoins admis sur un abonnement', async () => {
      const f = await commun();
      const autre = await nouveauFinanceur('SQL, autre');
      const location = await creerLocation(f.id);
      const abonnement = await b.creerContrat({ dateDebut: '01-01-2027' });
      const maintenance = await b.ok(b.appeler('post', '/contrats-maintenance', {
        clientId: b.client.id, titre: `TEST Maintenance SQL K-6a ${b.suffixe()}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-03-2027',
      }), 201);
      const brouillon = await b.factureHorsAffaire();
      // Ligne de prix.
      assert.deepEqual(await erreurSql([inserer('ContratRecurrentLigne', ligneDePrixSql(location.id))]), ['23514', BASE.ligne], 'ligne sur une location');
      assert.equal(await erreurSql([inserer('ContratRecurrentLigne', ligneDePrixSql(abonnement.id))]), null, 'témoin : ligne sur un abonnement');
      const ligneAbonnement = (await b.sql.query('SELECT "id" FROM "ContratRecurrentLigne" WHERE "contratRecurrentId" = $1', [abonnement.id])).rows;
      assert.deepEqual(ligneAbonnement, [], 'essai annulé');
      // Facture : ajout (copie d'un brouillon hors affaire, sans numéro) et rattachement d'une facture existante.
      const copieFacture = (contratId) => [`INSERT INTO "Facture" SELECT (jsonb_populate_record(NULL::"Facture", to_jsonb(f) || jsonb_build_object('id', $2::text, 'contratRecurrentId', $3::text, 'numero', NULL))).* FROM "Facture" f WHERE f."id" = $1`, [brouillon.id, randomUUID(), contratId]];
      assert.deepEqual(await erreurSql([copieFacture(location.id)]), ['23514', BASE.facture], 'facture ajoutée sur une location');
      assert.deepEqual(await erreurSql([['UPDATE "Facture" SET "contratRecurrentId" = $2 WHERE "id" = $1', [brouillon.id, location.id]]]), ['23514', BASE.facture], 'facture rattachée à une location');
      for (const essai of [copieFacture(abonnement.id), ['UPDATE "Facture" SET "contratRecurrentId" = $2 WHERE "id" = $1', [brouillon.id, abonnement.id]]]) {
        const e = await b.essaiSql([essai]);
        assert.ok(!e || !/Location financée/.test(e.message), `témoin : aucun refus de la location sur un abonnement (${e?.message})`);
      }
      // Contrat de maintenance rattaché.
      assert.deepEqual(await erreurSql([['UPDATE "ContratMaintenance" SET "contratRecurrentId" = $2 WHERE "id" = $1', [maintenance.id, location.id]]]), ['23514', BASE.maintenance], 'contrat de maintenance rattaché à une location');
      assert.equal(await erreurSql([['UPDATE "ContratMaintenance" SET "contratRecurrentId" = $2 WHERE "id" = $1', [maintenance.id, abonnement.id]]]), null, 'témoin : rattaché à un abonnement');
      // Information avant reconduction.
      const envoi = (contratId) => inserer('InformationReconduction', {
        id: randomUUID(), contratRecurrentId: contratId, dateReconduction: '2026-03-31', dateLimite: '2025-12-31', fenetreDebut: '2025-10-01', fenetreFin: '2025-11-30',
        dateEnvoi: '2025-10-10', canal: 'LETTRE_NOMINATIVE', auteurId: b.secours.id, auteurNom: 'TEST SQL K-6a',
      });
      assert.deepEqual(await erreurSql([envoi(location.id)]), ['23514', BASE.reconduction], 'information avant reconduction sur une location');
      assert.equal(await erreurSql([envoi(abonnement.id)]), null, 'témoin : information sur un abonnement');
      // Financeur d'une location figé ; un abonnement ne reçoit pas de financeur.
      for (const [quoi, valeur] of [['autre financeur', autre.id], ['financeur retiré', null]]) {
        assert.deepEqual(await erreurSql([['UPDATE "ContratRecurrent" SET "financeurId" = $2 WHERE "id" = $1', [location.id, valeur]]]), ['23514', BASE.financeurContratFige], `location : ${quoi}`);
      }
      assert.deepEqual(await erreurSql([['UPDATE "ContratRecurrent" SET "financeurId" = $2 WHERE "id" = $1', [abonnement.id, f.id]]]), ['23514', BASE.financeurContratFige], 'abonnement : financeur posé');
      assert.equal(await erreurSql([['UPDATE "ContratRecurrent" SET "financeurId" = "financeurId", "numeroDossier" = $2 WHERE "id" = $1', [location.id, `TEST-SQL-${b.suffixe()}`]]]), null, 'témoin : numéro de dossier modifiable, financeur réécrit à sa valeur');
      // Fiche client d'un financeur figée ; son activation et sa version changent.
      const autreClient = await nouveauClient('SQL, autre fiche');
      assert.deepEqual(await erreurSql([['UPDATE "Financeur" SET "clientId" = $2 WHERE "id" = $1', [f.id, autreClient.id]]]), ['23514', BASE.financeurFige], 'fiche client changée');
      assert.deepEqual(await erreurSql([['UPDATE "Financeur" SET "createdAt" = $2 WHERE "id" = $1', [f.id, '2020-01-01T00:00:00.000Z']]]), ['23514', BASE.financeurFige], 'date de création changée');
      assert.deepEqual(await erreurSql([['UPDATE "Financeur" SET "id" = $2 WHERE "id" = $1', [autre.id, randomUUID()]]]), ['23514', BASE.financeurFige], 'identifiant changé');
      assert.equal(await erreurSql([['UPDATE "Financeur" SET "actif" = false, "updatedAt" = now() WHERE "id" = $1', [f.id]]]), null, 'témoin : activation modifiable');
    });

    // Écarte : une contrainte absente ou trop large (location sans financeur, sans numéro ou sans durée ; location qui porterait une
    // option d'abonnement ou une résiliation notée ; abonnement ou maintenance portant un financeur, un numéro ou un loyer ; numéro non
    // rogné, vide ou trop long ; loyer nul ou négatif ; deux locations vivantes au même numéro chez un même financeur ; financeur ou
    // fiche client inexistants ; un financeur supprimé sous ses contrats) ; une contrainte trop stricte (location valide, loyer vide,
    // numéro repris après annulation, même numéro chez un autre financeur).
    test('base : contraintes de la location (ContratRecurrent_location_check, _numeroDossier_check, _loyerHt_check, unicité du numéro par financeur hors annulée, clés étrangères) et du référentiel (Financeur_clientId_key, Financeur_clientId_fkey) ; lignes valides admises', async () => {
      const f = await commun();
      const autre = await nouveauFinanceur('contraintes, autre');
      const loc = (valeurs) => inserer('ContratRecurrent', ligneContratSql(f.id, valeurs));
      assert.equal(await erreurSql([loc({})]), null, 'témoin : location valide');
      assert.equal(await erreurSql([loc({ loyerHt: null, dateSignature: '2026-12-20T00:00:00.000Z' })]), null, 'témoin : loyer vide');
      for (const [quoi, valeurs] of [
        ['sans financeur', { financeurId: null }], ['sans numéro', { numeroDossier: null }], ['sans durée', { dureeEngagementMois: null }],
        ['reconduction tacite oui', { reconductionTacite: true }], ['reconduction vide', { reconductionTacite: null }], ['préavis', { preavisMois: 1 }],
        ['régime du client', { regimeConsommateur: false }], ['remise', { tauxRemise: '0' }], ['taux d’augmentation', { tauxAugmentation: '0' }],
        ['résiliation notée', { resiliationEffetLe: '2027-06-30T00:00:00.000Z' }],
      ]) {
        const e = await erreurSql([loc(valeurs)]);
        assert.deepEqual(e, ['23514', 'ContratRecurrent_location_check'], `location ${quoi}`);
      }
      // Durée de reconduction sur une location : refusée par ContratRecurrent_duree_reconduction_check (lot K-3a-1), que PostgreSQL
      // évalue avant ContratRecurrent_location_check (contraintes CHECK évaluées par ordre de nom). La clause de location_check sur
      // cette colonne ne peut jamais être seule en cause : une durée de reconduction n'est admise qu'avec la reconduction tacite
      // « oui », que location_check refuse déjà sur une location. L'attendu prouve le refus de la ligne, quelle que soit la contrainte.
      assert.deepEqual(await erreurSql([loc({ dureeReconductionMois: 12 })]), ['23514', 'ContratRecurrent_duree_reconduction_check'], 'location durée de reconduction');
      assert.deepEqual(await erreurSql([loc({ dureeReconductionMois: 12, reconductionTacite: true })]), ['23514', 'ContratRecurrent_location_check'], 'location reconduction tacite oui et durée de reconduction');
      for (const type of ['ABONNEMENT', 'MAINTENANCE']) {
        const base = { type, financeurId: null, numeroDossier: null, loyerHt: null, reconductionTacite: true, tauxAugmentation: type === 'ABONNEMENT' ? '0' : null };
        assert.equal(await erreurSql([loc(base)]), null, `témoin : ${type} sans financeur`);
        for (const [quoi, valeurs] of [['financeur', { financeurId: f.id }], ['numéro de dossier', { numeroDossier: 'TEST-DOS-SQL' }], ['loyer', { loyerHt: '100.00' }]]) {
          assert.deepEqual(await erreurSql([loc({ ...base, ...valeurs })]), ['23514', 'ContratRecurrent_location_check'], `${type} avec ${quoi}`);
        }
      }
      for (const numero of [' TEST-DOS', 'TEST-DOS ', '', 'D'.repeat(51)]) {
        assert.deepEqual(await erreurSql([loc({ numeroDossier: numero })]), ['23514', 'ContratRecurrent_numeroDossier_check'], `numéro ${JSON.stringify(numero.length > 10 ? `${numero.length} caractères` : numero)}`);
      }
      assert.equal(await erreurSql([loc({ numeroDossier: 'D'.repeat(50) })]), null, 'témoin : numéro de 50 caractères');
      for (const loyer of ['0.00', '-0.01']) assert.deepEqual(await erreurSql([loc({ loyerHt: loyer })]), ['23514', 'ContratRecurrent_loyerHt_check'], `loyer ${loyer}`);
      // Unicité du numéro par financeur, hors contrat annulé.
      const numero = `TEST-UNIQUE-SQL-${b.suffixe()}`;
      assert.deepEqual(await erreurSql([loc({ numeroDossier: numero }), loc({ numeroDossier: numero })]), ['23505', 'ContratRecurrent_financeurId_numeroDossier_vivant_key'], 'deux locations vivantes au même numéro');
      // La location terminée porte son site de livraison : sans lui, le déclencheur garder_cloture_location_site la refuserait
      // (23514) avant l'index unique (réponse de Nelson du 26-12-2026, « Refuser la clôture sans adresse »).
      const site = await siteLivraison();
      assert.deepEqual(await erreurSql([loc({ numeroDossier: numero }), loc({ numeroDossier: numero, statut: 'TERMINE', siteLivraisonId: site.id })]), ['23505', 'ContratRecurrent_financeurId_numeroDossier_vivant_key'], 'une location terminée garde son numéro');
      assert.equal(await erreurSql([loc({ numeroDossier: numero, statut: 'ANNULE' }), loc({ numeroDossier: numero }), loc({ numeroDossier: numero, statut: 'ANNULE' })]), null, 'témoin : numéro repris après annulation');
      assert.equal(await erreurSql([loc({ numeroDossier: numero }), inserer('ContratRecurrent', ligneContratSql(autre.id, { numeroDossier: numero }))]), null, 'témoin : même numéro chez un autre financeur');
      // Clés étrangères.
      assert.deepEqual(await erreurSql([loc({ financeurId: randomUUID() })]), ['23503', 'ContratRecurrent_financeurId_fkey'], 'financeur inexistant');
      const location = await creerLocation(f.id);
      assert.deepEqual(await erreurSql([['DELETE FROM "Financeur" WHERE "id" = $1', [f.id]]]), ['23503', 'ContratRecurrent_financeurId_fkey'], 'financeur supprimé sous ses contrats');
      assert.ok(location.id);
      const sansContrat = await nouveauFinanceur('contraintes, sans contrat');
      assert.deepEqual(await erreurSql([inserer('Financeur', { id: randomUUID(), clientId: sansContrat.clientId, updatedAt: new Date().toISOString() })]), ['23505', 'Financeur_clientId_key'], 'deux financeurs pour une fiche');
      assert.deepEqual(await erreurSql([inserer('Financeur', { id: randomUUID(), clientId: randomUUID(), updatedAt: new Date().toISOString() })]), ['23503', 'Financeur_clientId_fkey'], 'fiche client inexistante');
      assert.deepEqual(await erreurSql([['DELETE FROM "Client" WHERE "id" = $1', [sansContrat.clientId]]]), ['23503', 'Financeur_clientId_fkey'], 'fiche client d’un financeur supprimée');
    });

    // ==================================================================================================================
    // Lot K-6b (écrans de la location financée), côté serveur : points N-2, N-3 et N-5 de l'issue de suivi #1051 (remarques
    // non bloquantes de l'audit de #1050, « À traiter avec K-6b »).
    // ==================================================================================================================

    // N-2 de #1051 : « le PATCH d'une location ne rend pas dateFinLocation, que rendent POST et GET /:id (la liste non plus) ».
    // Le registre de l'écran (ligne « Début : … · Fin : … », lib/financeurs.ts) lit la date de fin dans la liste. Date de fin :
    // veille de l'anniversaire (finEngagement, comme la fiche). Écarte : une liste sans la clé (l'écran n'afficherait aucune fin) ;
    // une date de la liste autre que celle de la fiche (second calcul) ; le jour anniversaire (2028-02-29 pour 13 mois depuis le
    // 31-01-2027, au lieu de 2028-02-28) ; une date de fin rendue pour un autre type (la fin d'engagement d'un abonnement engagé
    // 24 mois depuis le 01-01-2027, 2028-12-31, au lieu de null) ; une liste qui écrirait ; une liste restée sur l'ancienne durée.
    test('liste du registre (lot K-6b, N-2 de #1051) : chaque compte admis lit la date de fin d’une location (veille de l’anniversaire), celle de sa fiche, et la liste est la fiche sans ses lignes ; null, clé présente, pour un abonnement engagé et pour une maintenance ; la liste suit une durée modifiée ; aucune écriture', async () => {
      const f = await commun();
      const location = await creerLocation(f.id, { dateDebut: '31-01-2027', dureeEngagementMois: 13 });
      const abonnementEngage = await b.creerContrat({ dateDebut: '01-01-2027', dureeEngagementMois: 24, reconductionTacite: false });
      const maintenance = await b.creerContrat({ type: 'MAINTENANCE', dateDebut: '01-01-2027' });
      assert.equal(abonnementEngage.dureeEngagementMois, 24, 'témoin : abonnement engagé');
      for (const code of ADMIS) {
        const liste = await b.sansEcriture(() => b.appeler('get', '/contrats-recurrents', undefined, b.par(code)), 200, `${code} : liste`);
        const lue = liste.find((c) => c.id === location.id);
        assert.equal(lue.dateFinLocation, '2028-02-28', `${code} : date de fin de la location dans la liste`);
        // Lot K-6d-1 : ni ses factures au financeur, que la fiche seule porte.
        assert.deepEqual(lue, sans(await fiche(location.id, b.par(code)), ['lignes', 'facturesFinanceur', 'signatureMoisArrete', 'commissionCompteeMois', 'remplacement', 'remplacementsPossibles', 'signalSignesPdf']), `${code} : la liste est la fiche sans ses lignes, date de fin comprise`);
        for (const [quoi, autre] of [['abonnement engagé', abonnementEngage], ['maintenance', maintenance]]) {
          const l = liste.find((c) => c.id === autre.id);
          assert.ok(Object.prototype.hasOwnProperty.call(l, 'dateFinLocation'), `${code} : ${quoi}, clé présente`);
          assert.equal(l.dateFinLocation, null, `${code} : ${quoi}, aucune date de fin de location`);
        }
      }
      await b.ok(modifier(location.id, { dureeEngagementMois: 24, motif: 'TEST K-6b durée allongée' }, b.par('AT')));
      const apres = await b.ok(b.appeler('get', '/contrats-recurrents', undefined, b.par('AT2')));
      assert.equal(apres.find((c) => c.id === location.id).dateFinLocation, '2029-01-30', 'la liste suit la durée modifiée (31-01-2027 + 24 mois, veille)');
    });

    // N-2 de #1051 : la réponse du PATCH porte la date de fin, comme POST et GET /:id. Écarte : une réponse sans la clé ; une date
    // calculée sur la durée d'avant la modification (2030-01-30 pour 36 mois au lieu de 2028-02-28 pour 13) ; le jour anniversaire ;
    // une date absente quand un autre champ que la durée change ; une réponse qui différerait de la fiche relue (hors lignes) ; une
    // date de fin rendue pour un abonnement engagé ou une maintenance.
    test('modification (lot K-6b, N-2 de #1051) : la réponse du PATCH porte la date de fin d’une location, recalculée quand la durée change et rendue quand un autre champ change, égale à la fiche relue sans ses lignes ; null, clé présente, pour un abonnement engagé et une maintenance', async () => {
      const f = await commun();
      const c = await creerLocation(f.id, { dateDebut: '31-01-2027', dureeEngagementMois: 36 });
      assert.equal(c.dateFinLocation, '2030-01-30', 'témoin : 31-01-2027 + 36 mois, veille');
      for (const [code, corps, fin] of [
        ['AD', { dureeEngagementMois: 13 }, '2028-02-28'],
        ['AT', { libelle: `TEST Location renommée K-6b ${b.suffixe()}` }, '2028-02-28'],
        ['AT2', { dureeEngagementMois: '24' }, '2029-01-30'],
        ['DIR', { numeroDossier: `TEST-K6B-${b.suffixe()}`, loyerHt: '99,99' }, '2029-01-30'],
      ]) {
        const res = await b.ok(modifier(c.id, { ...corps, motif: `TEST K-6b réponse du PATCH par ${code}` }, b.par(code)));
        assert.equal(res.dateFinLocation, fin, `${code} : date de fin de la réponse`);
        // Lot K-6d-1 : ni ses factures au financeur, que la fiche seule porte.
        assert.deepEqual(res, sans(await fiche(c.id, b.par(code)), ['lignes', 'facturesFinanceur', 'signatureMoisArrete', 'commissionCompteeMois', 'remplacement', 'remplacementsPossibles', 'signalSignesPdf']), `${code} : la réponse est la fiche relue, sans ses lignes`);
      }
      for (const [quoi, contrat] of [
        ['abonnement engagé', await b.creerContrat({ dateDebut: '01-01-2027', dureeEngagementMois: 24, reconductionTacite: false })],
        ['maintenance', await b.creerContrat({ type: 'MAINTENANCE', dateDebut: '01-01-2027' })],
      ]) {
        const res = await b.ok(b.modifierContrat(contrat.id, { libelle: `TEST ${quoi} renommé K-6b ${b.suffixe()}` }, b.par('AT')));
        assert.ok(Object.prototype.hasOwnProperty.call(res, 'dateFinLocation'), `${quoi} : clé présente`);
        assert.equal(res.dateFinLocation, null, `${quoi} : aucune date de fin de location`);
      }
    });

    // N-3 de #1051 (montants N1) : « le loyer indicatif est donné par période ; changer la seule périodicité garde le loyer, dont le
    // sens change en silence ». Correctif retenu (choix par défaut, le plus restrictif, à confirmer) : refus de l'API si la
    // périodicité change sans le loyer, alors qu'un loyer est en place. Écarte : une périodicité changée seule admise (1 234,56 € par
    // trimestre deviendrait 1 234,56 € par mois ou par an sans que personne ne l'ait dit) ; une périodicité en texte qui passerait ;
    // un refus évité en changeant un autre champ en même temps ; un refus qui écrirait ; un refus réservé à un type de compte ; la
    // même périodicité renvoyée prise pour un changement (refus du loyer au lieu de « inchangé », ou refus d'un autre champ changé).
    test('location : la périodicité changée sans le loyer alors qu’un loyer est en place est refusée 400 « La périodicité des loyers change : indiquez aussi le loyer… », sans rien écrire, pour chaque compte admis, seule ou avec un autre champ ; la même périodicité renvoyée n’est pas un changement', async () => {
      const f = await commun();
      const c = await creerLocation(f.id, { loyerHt: '1234,56', periodiciteFacturationMois: 3, terme: 'A_ECHOIR' });
      const motif = 'TEST K-6b périodicité sans le loyer';
      for (const code of ADMIS) {
        for (const [quoi, corps] of [
          ['mensuelle', { periodiciteFacturationMois: 1 }], ['annuelle, en texte', { periodiciteFacturationMois: '12' }],
          ['semestrielle avec le libellé', { periodiciteFacturationMois: 6, libelle: 'TEST Libellé changé K-6b' }],
          ['annuelle avec la durée et le terme', { periodiciteFacturationMois: 12, dureeEngagementMois: 48, terme: 'ECHU' }],
        ]) await b.refuse(() => modifier(c.id, { ...corps, motif }, b.par(code)), 400, REFUS.loyerExige, `${code} : ${quoi}`);
      }
      await b.refuse(() => modifier(c.id, { periodiciteFacturationMois: '3', motif }), 409, REFUS.inchange, 'même périodicité renvoyée seule : inchangé');
      const ligneAvant = await contratEnBase(c.id);
      const maj = await b.ok(modifier(c.id, { periodiciteFacturationMois: 3, terme: 'ECHU', motif: 'TEST K-6b même périodicité, autre terme' }, b.par('AT')));
      assert.deepEqual([maj.periodiciteFacturationMois, maj.terme, maj.loyerHt], [3, 'ECHU', 1234.56], 'même périodicité renvoyée avec un autre champ : admise sans le loyer');
      assert.deepEqual(await contratEnBase(c.id), { ...ligneAvant, terme: 'ECHU' }, 'seul le terme change, le loyer reste 1 234,56');
    });

    // N-3 de #1051 : admis si le loyer est envoyé (valeur ou vide), ou si aucun loyer n'est en place. Montant (règle 2) : le loyer
    // gardé est celui envoyé, au centime, jamais calculé. Chaque attendu écarte :
    //  - trimestre → année avec 5 000 € : un loyer converti au rapport des périodicités (1 234,56 × 4 = 4 938,24) ou gardé
    //    (1 234,56) ;
    //  - trimestre → mois avec le même loyer (1 234,56) : un loyer converti au mois (1 234,56 / 3 = 411,52) ; un loyer égal à
    //    l'ancien tenu pour « non envoyé » (refus) ;
    //  - trimestre → semestre avec un loyer vide, puis trimestre → année avec null : « vide » tenu pour « non envoyé » (refus), lu
    //    comme zéro (refusé par la base) ou ignoré (1 234,56 gardé) ;
    //  - location sans loyer, mois → année sans le loyer : un refus étendu aux locations sans loyer (rien ne change de sens).
    // Écarte aussi : une entrée MODIFICATION muette sur le loyer ou la périodicité ; une autre table écrite ; une réponse sans la
    // date de fin.
    test('location : la périodicité change avec le loyer envoyé (autre valeur, même valeur, vide ou null), ou sans loyer quand aucun n’est en place : 200, loyer gardé tel qu’envoyé, jamais converti ; entrée MODIFICATION (avant et après : périodicité et loyer) ; seuls le contrat et le journal écrits', async () => {
      const f = await commun();
      for (const [code, depart, corps, attendu, loyerRendu] of [
        ['SA', { loyerHt: '1234,56' }, { periodiciteFacturationMois: 12, loyerHt: '5000' }, { periodiciteFacturationMois: 12, loyerHt: '5000.00' }, 5000],
        ['AD', { loyerHt: '1234,56' }, { periodiciteFacturationMois: '1', loyerHt: '1234,56' }, { periodiciteFacturationMois: 1, loyerHt: '1234.56' }, 1234.56],
        ['AT', { loyerHt: '1234,56' }, { periodiciteFacturationMois: 6, loyerHt: '' }, { periodiciteFacturationMois: 6, loyerHt: null }, null],
        ['AT2', { loyerHt: '1234,56' }, { periodiciteFacturationMois: 12, loyerHt: null }, { periodiciteFacturationMois: 12, loyerHt: null }, null],
        ['DIR', { loyerHt: '', periodiciteFacturationMois: 1 }, { periodiciteFacturationMois: 12 }, { periodiciteFacturationMois: 12, loyerHt: null }, null],
      ]) {
        const c = await creerLocation(f.id, { periodiciteFacturationMois: 3, ...depart });
        const ligneAvant = await contratEnBase(c.id);
        const avant = commeAuJournal(await fiche(c.id));
        const motif = `TEST K-6b périodicité et loyer par ${code}`;
        const { res, tables, nouvelles } = await ecriture(() => modifier(c.id, { ...corps, motif }, b.par(code)), 200, `${code} : ${JSON.stringify(corps)}`);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : seuls le contrat et le journal sont écrits`);
        assert.deepEqual(await contratEnBase(c.id), { ...ligneAvant, ...attendu }, `${code} : périodicité et loyer en base`);
        assert.deepEqual([res.body.periodiciteFacturationMois, res.body.loyerHt, res.body.dateFinLocation], [attendu.periodiciteFacturationMois, loyerRendu, '2030-01-14'], `${code} : réponse`);
        assert.equal(nouvelles.length, 1, `${code} : une seule entrée`);
        const e = nouvelles[0];
        assert.deepEqual([e.action, e.motif, e.auteurId], ['MODIFICATION', motif, auteur(code).id], `${code} : entrée`);
        assert.deepEqual(e.avant, avant, `${code} : l’avant est le contrat lu avant`);
        assert.deepEqual([e.avant.periodiciteFacturationMois, e.avant.loyerHt, e.apres.periodiciteFacturationMois, e.apres.loyerHt], [ligneAvant.periodiciteFacturationMois, depart.loyerHt ? 1234.56 : null, attendu.periodiciteFacturationMois, loyerRendu], `${code} : périodicité et loyer, avant et après`);
        assert.deepEqual(e.apres, commeAuJournal(json(res.body)), `${code} : l’après est le contrat rendu, sans sa date de fin calculée`);
      }
    });

    // N-5 de #1051 (montants N3, cohérence N8) : « la création d'un abonnement ou d'une maintenance ignore financeurId,
    // numeroDossier et loyerHt en silence, que la modification refuse (400) ». Correctif : même refus 400 à la création, champs vides
    // admis (un formulaire commun peut les envoyer vides). Écarte : une valeur ignorée en silence (201, rien gardé, l'utilisateur
    // croirait avoir saisi un loyer) ; un financeur inconnu rendu 404 (le refus porte sur le type, avant le financeur) ; zéro tenu pour
    // vide ; un nombre admis là où une chaîne est refusée ; un refus qui écrirait ; un refus réservé à un type de compte ; une
    // chaîne d'espaces ou un null refusés ; un champ vide gardé autrement que null.
    test('création d’un abonnement ou d’une maintenance avec un financeur, un numéro de dossier ou un loyer indicatif non vides : 400 « Le financeur, le numéro de dossier, le loyer indicatif et le site de livraison ne concernent qu’une location financée. » (texte de K-6d-1), sans rien écrire, par l’administration et l’assistante technique ; vides (absents, null, chaîne vide ou faite d’espaces) admis, rien n’est gardé', async () => {
      const f = await commun();
      for (const type of ['ABONNEMENT', 'MAINTENANCE']) {
        const corps = (extra) => avecOptionsCycleDeVie({
          clientId: b.client.id, type, libelle: `TEST ${type} K-6b ${b.suffixe()}`, dateDebut: '01-01-2027', periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
          dureeEngagementMois: null, tauxRemise: null, lignes: [], ...extra,
        }, b.client.typeClient);
        for (const [quoi, extra] of [
          ['financeur', { financeurId: f.id }], ['financeur inconnu', { financeurId: randomUUID() }], ['numéro de dossier', { numeroDossier: 'TEST-DOS-K6B' }],
          ['loyer « 100 »', { loyerHt: '100' }], ['loyer 100', { loyerHt: 100 }], ['loyer 0', { loyerHt: 0 }], ['loyer « 0,00 »', { loyerHt: '0,00' }],
          ['numéro seul, autres vides', { financeurId: '', numeroDossier: 'X', loyerHt: null }],
          ['les trois', { financeurId: f.id, numeroDossier: 'TEST-DOS-K6B-2', loyerHt: '1234,56' }],
        ]) {
          for (const code of ['SA', 'AD', 'AT']) await b.refuse(() => creer(corps(extra), b.par(code)), 400, REFUS.champsLocation, `${type}, ${code} : ${quoi}`);
        }
        for (const [code, extra] of [
          ['AD', {}], ['AT', { financeurId: null, numeroDossier: null, loyerHt: null }], ['SA', { financeurId: '', numeroDossier: '   ', loyerHt: '' }], ['AT2', { financeurId: '  ', numeroDossier: '', loyerHt: ' ' }],
        ]) {
          const c = await b.ok(creer(corps(extra), b.par(code)), 201);
          assert.deepEqual([c.type, c.financeurId, c.financeur, c.numeroDossier, c.loyerHt, c.dateFinLocation], [type, null, null, null, null, null], `${type}, ${code} : ${JSON.stringify(extra)}, réponse`);
          const enBase = await contratEnBase(c.id);
          assert.deepEqual([enBase.type, enBase.financeurId, enBase.numeroDossier, enBase.loyerHt], [type, null, null, null], `${type}, ${code} : rien n’est gardé`);
        }
      }
    });
  });
}
