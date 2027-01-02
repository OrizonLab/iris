// Lot (k), sous-lot K-1a-2 : lignes de prix des contrats récurrents, côté serveur (cadrage K-1a-2, section v2, qui fait
// foi ; consigne des tests du 28-11-2026).
//
// Décisions appliquées (réponses de Nelson du 28-11-2026) : « Lignes d'un contrat actif : oui » (16:33:36 UTC : on ajoute
// ou on clôt une ligne, on ne la réécrit pas ; un changement de prix est une nouvelle ligne) ; « Valeurs non decidees :
// pas de valeurs par defaut » (16:33:36 UTC ; lecture retenue, C2 du contrôle de mode 1 : ni nature, ni TVA, ni base du
// prix, ni date préremplies) ; 5 bis « A » (16:58:14 UTC : le prix se saisit par mois ou par an, stocké tel quel, aucune
// conversion dans ce sous-lot) ; 10 « A » (16:58:14 UTC : l'administration et l'assistante technique gèrent le registre,
// lignes comprises ; le technicien jamais) ; taux de TVA français seulement (#364). Choix par défaut, à confirmer, du
// cadrage v2 : date de fin = dernier jour couvert, inclus, au plus tôt la veille de la date de début (C1) ; base du prix
// MOIS | AN en constante vérifiée en base (C3) ; clôture du contrat refusée tant qu'une ligne est ouverte, annulation
// admise (C4) ; lignes facultatives à la création (Q2) ; début de ligne avant celui du contrat refusé (Q3) ; date de fin
// libre, passée comprise, une seule fois (Q4) ; main-d'œuvre du catalogue refusée (Q5) ; ordre automatique (Q6) ; aucun
// total (Q7).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier :
//  - droits : les deux routes nouvelles (ajout, clôture d'une ligne) réservées à l'administration (super administrateur,
//    administrateur, administrateur aussi commercial, directeur) et à l'assistante technique ; les sept autres types
//    reçoivent 403 au message de la garde, sans session ou avec une clé 401, aucune route /api/v1 ; chaque refus sans
//    aucune écriture (empreinte de toute la base) ;
//  - saisie d'une ligne : chaque champ, chaque refus au message exact, aucune valeur par défaut ; copie du catalogue
//    (référence copiée, fiche qui ne suit plus, fiche désactivée et main-d'œuvre refusées) ;
//  - création avec lignes (même transaction, ordre 0, 1, …, lignes dans l'« après » de l'entrée CREATION ; une ligne
//    invalide refuse tout), ajout motivé (AJOUT_LIGNE), clôture motivée d'une ligne (CLOTURE_LIGNE), clôture du contrat
//    refusée avec une ligne ouverte, annulation admise ; concurrence sous le verrou du contrat : ajout et clôture du
//    contrat, deux ajouts, clôture d'une ligne et annulation du contrat (T1 de l'audit des droits de #712) ;
//  - lectures : fiche avec ses lignes dans l'ordre, liste sans lignes, entrées du contrat sans lignes ; prix annuel et
//    mensuel relus tels que saisis par la fiche, le journal et la clôture, avant et après chaque changement de
//    périodicité du contrat ; modification du contrat qui envoie des lignes refusée (400) sans rien écrire (C1 et N6 de
//    l'audit des montants de #712) ;
//  - exposition : aucune route lue par le technicien ne rend une ligne ni un prix ;
//  - base : chaque contrainte, l'index unique, la clé étrangère, le déclencheur des lignes et celui du contrat remplacé,
//    nommés, en SQL direct (cas refusés et admis).
// Lot K-1a-3 (consigne des tests de K-1a-3, point 2) : message de la main d'œuvre harmonisé (« main d’œuvre », N9 de #713),
// et ordre des refus de la clôture du contrat : lignes ouvertes, puis contrat de maintenance actif ou suspendu rattaché
// (#710, N1 ; refus éprouvé par contrats-recurrents.test.mjs).
// Lot R-1168-1 (réponse de Nelson du 02-01-2027, « Corriger le seul texte de la ligne » ; cadrage v2, #1146 c. 8295463027) : la
// désignation et l'unité d'une ligne se corrigent seules, sur une ligne ouverte ou close ; le test du déclencheur est inversé en
// conséquence (C2 du contrôle de cohérence). La route de la correction est éprouvée par contrats-recurrents-texte-ligne.test.mjs.
// Montants : aucun montant n'est calculé ni stocké ; chaque valeur relue (API et base, en texte décimal) est exactement
// celle saisie, et chaque valeur choisie diffère sous chaque autre lecture plausible (commentaire « Écarte » de chaque
// test).
//
// Correctif des montants (ordre de Nelson du 05-12-2026, « RÈGLE DES MONTANTS » : « Le prix de base d'une ligne est toujours
// mensuel. Le choix « par an » disparaît pour les abonnements. » ; « Sur le contrat, le prix de la période reste modifiable à la
// main pour tomber sur un prix rond. »), repris à la demande de Claude Code (N5 du contrôle de cohérence) : colonne
// `prixPeriodeHt` de la ligne et clé `tauxRemise` du contrat ajoutées aux clés attendues ; la fiche et la réponse de la création
// portent, pour chaque ligne, les quatre chiffres affichés (prixMensuelBase, prixPeriode, equivalentMensuel, remiseAffichee),
// que le journal ne recopie pas (aucun montant dérivé stocké) ; les lignes « par an » des tests d'ajout, de création, de relecture
// et des contraintes passent sur un contrat de maintenance (refusées sur un abonnement, API et base). Les règles du correctif
// sont éprouvées par contrats-recurrents-remises.test.mjs.
//
// Fichier propre au lot, avec sa base jetable, comme contrats-recurrents.test.mjs (K-1a-1), dont il reprend les aides :
// `node --test` exécute les fichiers en parallèle, et api.test.mjs purge les données « TEST » de TEST_DATABASE_URL, qui ne
// sert ici que de connexion administrative. Une base neuve est créée par copie du modèle migré depuis le vide
// (aides/base-modele.mjs), servie à l'application montée en mémoire, puis supprimée. Sans TEST_DATABASE_URL, le fichier
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';
import { avecOptionsCycleDeVie } from './aides/options-cycle-de-vie.mjs';

const TITRE = 'Lot K-1a-2 : lignes de prix des contrats récurrents (réponses de Nelson du 28-11-2026, cadrage v2)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts (apostrophe typographique), relevés dans le code du lot (lignes.ts, routes.ts) et dans la consigne.
const REFUS = {
  garde: 'Accès réservé à l’administration et à l’assistante technique.',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  introuvable: 'Contrat récurrent introuvable.',
  terminal: 'Un contrat récurrent terminé ou annulé ne se modifie plus.',
  statutTerminal: 'Un contrat récurrent terminé ou annulé ne change plus de statut.',
  motif: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.',
  ligneInvalide: 'Ligne de contrat invalide.',
  lignesListe: 'Les lignes du contrat doivent être une liste.',
  designation: 'La désignation d’une ligne doit contenir entre 1 et 500 caractères, sans caractère de contrôle.',
  nature: 'Choisissez la nature de la ligne : prestation ou article.',
  quantite: 'La quantité d’une ligne doit être un nombre positif, trois décimales au plus.',
  prix: 'Le prix unitaire HT d’une ligne doit être un montant positif ou nul, deux décimales au plus.',
  periode: 'Indiquez si le prix de la ligne est par mois ou par an.',
  tvaAbsente: 'Indiquez le taux de TVA de la ligne.',
  tva: 'Taux de TVA non accepté : 0 %, 5,5 %, 10 % ou 20 %.',
  unite: 'L’unité d’une ligne contient au plus 40 caractères, sans caractère de contrôle.',
  dateDebut: 'La date de début d’une ligne doit être valide au format JJ-MM-AAAA.',
  catalogueCouple: 'Référence au catalogue invalide : famille et fiche sont attendues ensemble.',
  catalogueNature: 'La nature de la ligne ne correspond pas à la fiche du catalogue.',
  ficheInactive: 'Fiche catalogue introuvable ou désactivée.',
  // Lot K-1a-3 (N9 de #713) : « main d’œuvre », sans trait d'union, comme le catalogue.
  mainOeuvre: 'Une main d’œuvre du catalogue ne se reprend pas sur une ligne de contrat récurrent.',
  avantContrat: 'Une ligne ne commence pas avant le contrat.',
  ligneIntrouvable: 'Ligne du contrat récurrent introuvable.',
  dejaCloturee: 'Cette ligne est déjà clôturée.',
  finTropTot: 'La date de fin d’une ligne est au plus tôt la veille de sa date de début (ligne retirée sans aucun jour couvert).',
  dateFin: 'La date de fin de la ligne doit être valide au format JJ-MM-AAAA.',
  lignesOuvertes: 'Clôturez d’abord les lignes du contrat.',
  // Lot K-1a-3 (#710, N1) : clôture et annulation refusées tant qu'un contrat de maintenance actif ou suspendu est rattaché.
  maintenanceVivante: 'Un contrat de maintenance actif ou suspendu est rattaché : détachez-le ou clôturez-le d’abord.',
  // Audit des montants de #712, N6 : la modification du contrat refuse un corps qui porte des lignes (avant le motif).
  lignesParModification: 'Les lignes d’un contrat récurrent s’ajoutent et se clôturent par leurs propres actions, avec un motif.',
};
const FUSEAU = 'Europe/Paris';
// Clés exactes d'un contrat de la liste et des entrées MODIFICATION, CLOTURE et ANNULATION (sans lignes), et de la fiche
// (avec ses lignes).
// Correctif du 05-12-2026 : remise pour paiement d'avance du contrat (`tauxRemise`). Lot K-4a : taux d'augmentation annuelle
// du contrat (`tauxAugmentation`), éprouvé par contrats-recurrents-augmentation.test.mjs.
// Lot K-3a-1 : options du cycle de vie du contrat (éprouvées par contrats-recurrents-cycle-de-vie.test.mjs).
// Lot K-3a-2a (réponses de Nelson du 22-12-2026, issue #995 : « Oui, motifs légaux compris ») : les sept colonnes de la résiliation
// notée (`resiliation*`), toutes null sans résiliation, éprouvées par contrats-recurrents-resiliation.test.mjs.
// Lot K-3a-3a : le choix et le terme de la facturation jusqu'au terme (`resiliationJusquAuTerme`, faux, et `resiliationTermeLe`,
// null, sans résiliation), éprouvés par contrats-recurrents-engagement-restant.test.mjs.
// Lot K-3a-4 (réponse de Nelson du 23-12-2026, « Oui, correction motivée ») : l'horodatage et l'auteur de la dernière correction de
// la date d'effet, null sans correction, éprouvés par contrats-recurrents-correction-resiliation.test.mjs.
// Lot K-3b-3 : le canal de la résiliation, sa précision et sa date d'envoi (`resiliationCanal`, `resiliationCanalPrecision`,
// `resiliationEnvoyeeLe`), null sans résiliation, éprouvés par contrats-recurrents-confirmation-resiliation.test.mjs.
// Lot K-6a : le financeur, son identifiant, le numéro de dossier et le loyer indicatif d'une location financée, null pour un
// autre type, et, sur la fiche, la date de fin d'une location (null ici, calculée à la lecture et absente du journal) ;
// éprouvés par contrats-recurrents-location.test.mjs.
// Lot K-6c : la location de matériel en propre d'un abonnement (`locationMateriel`, faux pour un autre type), éprouvée par
// contrats-recurrents-location-materiel.test.mjs.
// Sous-lot I-4a (cadrage d'I-4, version 2, règle 3) : commercial du contrat, identifiant et { id, name }, rendus par chaque réponse.
const CLES_CONTRAT = ['client', 'clientId', 'commercial', 'commercialId', 'contratMaintenance', 'createdAt', 'createdById', 'dateDebut', 'dateSignature', 'dureeEngagementMois', 'dureeReconductionMois', 'financeur', 'financeurId', 'id', 'libelle', 'locationMateriel', 'loyerHt', 'numeroDossier', 'periodiciteFacturationMois', 'preavisMois', 'reconductionTacite', 'regimeConsommateur', 'remplaceContratId', 'resiliationCanal', 'resiliationCanalPrecision', 'resiliationCorrigeeLe', 'resiliationCorrigeeParId', 'resiliationDemandeLe', 'resiliationEffetLe', 'resiliationEnvoyeeLe', 'resiliationInitiative', 'resiliationJusquAuTerme', 'resiliationMotif', 'resiliationNature', 'resiliationNoteeLe', 'resiliationNoteeParId', 'resiliationTermeLe', 'siteLivraison', 'siteLivraisonId', 'statut', 'tauxAugmentation', 'tauxRemise', 'terme', 'type', 'updatedAt'];
// Lot K-6d-1 (adresse de livraison du locataire sur la facture au financeur ; réserve R-K6-3, #1049) : le site de livraison
// d'une location (`siteLivraison`, `siteLivraisonId`), null pour un autre type (location-facture-financeur.test.mjs).
// La fiche (GET /api/contrats-recurrents/:id) porte aussi `facturesFinanceur` (null hors location), que la réponse de la création ne
// porte pas.
const CLES_CREATION = [...CLES_CONTRAT, 'dateFinLocation', 'lignes'].sort();
const CLES_FICHE = [...CLES_CONTRAT, 'dateFinLocation', 'facturesFinanceur', 'lignes', 'signatureMoisArrete', 'commissionCompteeMois', 'remplacement', 'remplacementsPossibles', 'signalSignesPdf'].sort(); // Sous-lot I-4a : signature dans un mois de commission arrêté (texte T28), fiche seulement ; sous-lot I-4b-2a : mois de l'arrêté qui a compté le contrat (R-1136-1) ; sous-lot I-4b-2b : contrat remplacé et contrats désignables (remplaceContratId est une colonne du contrat).
// Lot K-6b (N-2 de l'issue #1051) : un contrat de la liste et la réponse de la modification portent aussi la date de fin d'une
// location (null pour un autre type), sans les lignes.
const CLES_LISTE = [...CLES_CONTRAT, 'dateFinLocation'].sort();
// Fiche sans la date de fin d'une location (lot K-6a), une fois vérifié qu'elle est null : le journal ne la porte pas (depuis K-6b,
// la liste et la réponse de la modification la portent).
const sansFinLocation = (fiche) => {
  assert.equal(fiche.dateFinLocation, null, 'hors location : aucune date de fin de location');
  return Object.fromEntries(Object.entries(fiche).filter(([cle]) => cle !== 'dateFinLocation'));
};
// Clés exactes d'une ligne : aucun total, aucun montant dérivé, aucun prix d'achat (cadrage v2, Q7 et N12).
// Correctif du 05-12-2026 : prix d'une période saisi à la main (`prixPeriodeHt`), facultatif.
const CLES_LIGNE = ['catalogueFamille', 'catalogueId', 'contratRecurrentId', 'createdAt', 'createdById', 'dateDebut', 'dateFin', 'designation', 'id', 'nature', 'ordre', 'periodePrix', 'prixPeriodeHt', 'prixUnitaireHt', 'quantite', 'reference', 'tauxTva', 'unite'];
// Ligne d'abonnement de la fiche (GET /api/contrats-recurrents/:id et réponse de la création) : les quatre chiffres affichés,
// calculés par le serveur (règle 8 du cadrage v2 du correctif), en plus des colonnes.
const CHIFFRES_AFFICHES = ['equivalentMensuel', 'prixMensuelBase', 'prixPeriode', 'remiseAffichee'];
const CLES_LIGNE_FICHE = [...CLES_LIGNE, ...CHIFFRES_AFFICHES].sort();
const sans = (objet, cles) => Object.fromEntries(Object.entries(objet).filter(([cle]) => !cles.includes(cle)));
const trie = (liste) => [...liste].sort();
// Date seule saisie (JJ-MM-AAAA ou AAAA-MM-JJ), telle que la base la garde : minuit UTC du jour écrit.
const iso = (date) => {
  if (date[4] === '-') return `${date}T00:00:00.000Z`;
  const [j, m, a] = date.split('-');
  return `${a}-${m}-${j}T00:00:00.000Z`;
};

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_k1a2_${randomBytes(6).toString('hex')}`;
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
      const compte = await prisma.user.create({ data: { email: `k1a2.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST ${cle} ${s}`, role, ...extra } });
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    // Comptes admis par la garde du registre : l'administration et l'assistante technique (réponse 10 « A »).
    const ADMIS = () => [
      ['SA', admin(), secours], ['AD', comptes.AD.auth, comptes.AD], ['AD-COM', comptes['AD-COM'].auth, comptes['AD-COM']],
      ['DIR', comptes.DIR.auth, comptes.DIR], ['AT', comptes.AT.auth, comptes.AT],
    ];
    // Les sept autres types de compte : refusés par la garde (403).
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

    // --- État de la base (aides de K-1a-1) ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(tables.includes('ContratRecurrentLigne') && tables.includes('ContratRecurrent') && tables.includes('JournalSaisieChantier') && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await prisma.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]).sort();
    const toutLeJournal = () => prisma.journalSaisieChantier.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const ligneContrat = (id) => prisma.contratRecurrent.findUniqueOrThrow({ where: { id } });
    const json = (valeur) => JSON.parse(JSON.stringify(valeur));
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
    const contenu = (e) => ({
      chantierId: e.chantierId, interventionId: e.interventionId, contratMaintenanceId: e.contratMaintenanceId, contratRecurrentId: e.contratRecurrentId,
      cible: e.cible, cibleId: e.cibleId, action: e.action, auteurId: e.auteurId, auteurNom: e.auteurNom, avant: e.avant, apres: e.apres, motif: e.motif,
    });
    const entreeRecurrent = (contratId, action, auteur, avant, apres, motif) => ({
      chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: contratId, cible: 'CONTRAT_RECURRENT', cibleId: contratId,
      action, auteurId: auteur.id, auteurNom: auteur.name, avant, apres, motif,
    });

    // --- Données ---
    const creerClient = async (libelle) => ok(appeler('post', '/clients', { raisonSociale: `TEST Client K-1a-2 ${libelle} ${suffixe()}` }), 201);
    const creerMaintenance = async (clientId, libelle, extra = {}) => ok(appeler('post', '/contrats-maintenance', {
      clientId, titre: `TEST Maintenance K-1a-2 ${libelle} ${suffixe()}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-03-2099', ...extra,
    }), 201);
    // Contrat valide : abonnement trimestriel à échoir, engagé 24 mois avec reconduction tacite, début le 15-01-2027
    // (distinct du jour de tout passage). Lot K-3a-1 : options du cycle de vie complétées (aides/options-cycle-de-vie.mjs).
    const corpsCreation = (clientId, extra = {}) => avecOptionsCycleDeVie({
      clientId, type: 'ABONNEMENT', libelle: `TEST Abonnement K-1a-2 ${suffixe()}`, dateDebut: '15-01-2027',
      periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 24, reconductionTacite: true, ...extra,
    });
    const creerRecurrent = async (clientId, extra = {}, auth = admin()) => ok(appeler('post', '/contrats-recurrents', corpsCreation(clientId, extra), auth), 201);
    const changerStatut = (id, corps, auth = admin()) => appeler('patch', `/contrats-recurrents/${id}/statut`, corps, auth);
    const modifier = (id, corps, auth = admin()) => appeler('patch', `/contrats-recurrents/${id}`, corps, auth);
    const rattacher = (id, contratMaintenanceId, motif = 'TEST rattachement du contrat de maintenance', auth = admin()) => appeler('post', `/contrats-recurrents/${id}/rattachement`, { contratMaintenanceId, motif }, auth);
    // Ligne valide (saisie sans valeur par défaut : chaque champ obligatoire est écrit) : désignation propre à chaque appel,
    // début le 01-02-2027, après celui du contrat.
    const corpsLigne = (extra = {}) => ({
      designation: `TEST Ligne K-1a-2 ${suffixe()}`, nature: 'PRESTATION', quantite: '2', prixUnitaireHt: '45,50', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-02-2027', ...extra,
    });
    const ajouterLigne = (id, ligne, motif = 'TEST ajout de la ligne', auth = admin()) => appeler('post', `/contrats-recurrents/${id}/lignes`, { ...ligne, ...(motif === undefined ? {} : { motif }) }, auth);
    const nouvelleLigne = async (id, extra = {}, auth = admin()) => ok(ajouterLigne(id, corpsLigne(extra), 'TEST ajout préalable de la ligne', auth), 201);
    const cloturerLigne = (id, ligneId, corps, auth = admin()) => appeler('post', `/contrats-recurrents/${id}/lignes/${ligneId}/cloture`, corps, auth);
    const fermerLigne = async (id, ligneId, dateFin) => ok(cloturerLigne(id, ligneId, { dateFin, motif: 'TEST clôture préalable de la ligne' }));
    const ligneEnBase = (id) => prisma.contratRecurrentLigne.findUniqueOrThrow({ where: { id } });
    // Ligne de la base telle que l'API et le journal la rendent : décimaux en nombres, dates en ISO.
    const ligneJson = (ligne) => json({
      ...ligne, quantite: Number(ligne.quantite), prixUnitaireHt: Number(ligne.prixUnitaireHt), tauxTva: Number(ligne.tauxTva),
      prixPeriodeHt: ligne.prixPeriodeHt === null ? null : Number(ligne.prixPeriodeHt),
    });
    // Fiche telle que le journal la garde : sans les chiffres affichés de ses lignes (calculés à la lecture, jamais stockés).
    const sansChiffres = (fiche) => ({ ...fiche, lignes: fiche.lignes.map((l) => sans(l, CHIFFRES_AFFICHES)) });
    // Valeurs exactes en base, lues en texte décimal (aucune conversion flottante entre la base et l'attendu).
    const decimauxEnBase = async (id) => (await sql.query('SELECT "quantite"::text AS quantite, "prixUnitaireHt"::text AS prix, "tauxTva"::text AS tva, "periodePrix" AS base FROM "ContratRecurrentLigne" WHERE "id" = $1', [id])).rows[0];
    // Fiches du catalogue (administration).
    const creerFiche = async (famille, extra = {}) => {
      const s = suffixe();
      return ok(appeler('post', `/catalogue/${famille}`, { reference: `TEST-K1A2-${famille.slice(0, 3).toUpperCase()}-${s}`, nom: `TEST Fiche ${famille} K-1a-2 ${s}`, prixVenteHt: '80', tauxTva: '20', ...extra }), 201);
    };
    const creerMainOeuvre = async () => {
      const s = suffixe();
      return ok(appeler('post', '/catalogue/prestations', {
        estMainOeuvre: true, reference: `TEST-K1A2-MO-${s}`, nom: `TEST Main d’œuvre K-1a-2 ${s}`, tauxTva: '20',
        prixVenteHt: '45.50', prixJourHorsContratHt: '320', prixHeureSousContratHt: '40', prixJourSousContratHt: '280.25', heuresParJour: '7.5',
      }), 201);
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
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      session = connexion.body.token;
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      await ok(appeler('put', '/company', { raisonSociale: 'TEST Émetteur lot K-1a-2', siret: '45245245200052', adresse: '52 rue des Lignes', codePostal: '14000', ville: 'Caen', fuseauHoraire: FUSEAU }));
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
    // Migration et modèle (cadrage, « Périmètre », point 1 ; v2, Q7 : aucun total).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une migration absente, en échec ou annulée ; une colonne de total, de montant dérivé (prix mensuel calculé
    // d'un prix annuel) ou de prix d'achat ; une échelle de quantité ou de prix autre que celle des colonnes décidées (une
    // quantité au centième arrondirait 2,125, un prix au millième garderait 0,105) ; une colonne obligatoire laissée
    // facultative (nature, base du prix, TVA, date de début : aucune valeur par défaut) ; une valeur par défaut en base
    // pour la nature, la base du prix ou la TVA.
    test('migration des lignes appliquée sur une base vierge : table ContratRecurrentLigne aux colonnes exactes (quantité au millième, prix au centime, TVA au centième), sans total ni valeur par défaut métier', async () => {
      const { rows } = await sql.query(`SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '20261128200000_contrats_recurrents_lignes'`);
      assert.equal(rows.length, 1, 'migration du lot enregistrée');
      assert.ok(rows[0].finished_at && !rows[0].rolled_back_at, 'migration du lot terminée, sans retour arrière');
      const colonnes = (await sql.query(`SELECT column_name AS c, data_type AS t, numeric_precision AS p, numeric_scale AS s, is_nullable AS n, column_default AS d
        FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ContratRecurrentLigne' ORDER BY column_name`)).rows;
      assert.deepEqual(colonnes.map((c) => [c.c, c.t, c.p, c.s, c.n, c.d]), [
        ['catalogueFamille', 'text', null, null, 'YES', null],
        ['catalogueId', 'text', null, null, 'YES', null],
        ['contratRecurrentId', 'text', null, null, 'NO', null],
        ['createdAt', 'timestamp without time zone', null, null, 'NO', 'CURRENT_TIMESTAMP'],
        ['createdById', 'text', null, null, 'NO', null],
        ['dateDebut', 'timestamp without time zone', null, null, 'NO', null],
        ['dateFin', 'timestamp without time zone', null, null, 'YES', null],
        ['designation', 'text', null, null, 'NO', null],
        ['id', 'text', null, null, 'NO', null],
        ['nature', 'text', null, null, 'NO', null],
        ['ordre', 'integer', 32, 0, 'NO', null],
        ['periodePrix', 'text', null, null, 'NO', null],
        // Correctif du 05-12-2026 : prix d'une période saisi à la main, facultatif (vide : la ligne suit la remise du contrat).
        ['prixPeriodeHt', 'numeric', 12, 2, 'YES', null],
        ['prixUnitaireHt', 'numeric', 12, 2, 'NO', null],
        ['quantite', 'numeric', 12, 3, 'NO', null],
        ['reference', 'text', null, null, 'YES', null],
        ['tauxTva', 'numeric', 5, 2, 'NO', null],
        ['unite', 'text', null, null, 'YES', null],
      ]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Droits (réponse 10 « A » ; cadrage, « Droits ») : administration et assistante technique, en session ; aucune clé.
    // ------------------------------------------------------------------------------------------------------------------

    // Chaque route nouvelle, par chaque type refusé, avec un corps valide (le refus ne doit pas tenir au corps) et sur une
    // ligne ouverte réelle. Écarte : une garde requireAdmin (refus de l'assistante technique, ou message « Accès réservé
    // aux administrateurs ») ; une garde ouverte au technicien ou à un autre type ; un refus qui écrirait (ligne ajoutée ou
    // close) ; un 404 qui dirait l'existence du contrat ou de la ligne.
    test('ajout et clôture d’une ligne refusés 403 « Accès réservé à l’administration et à l’assistante technique. » au conducteur, au responsable, au directeur commercial, à l’assistante commerciale, au comptable, au technicien et au commercial, sans rien écrire', async () => {
      const client = await creerClient('droits');
      const contrat = await creerRecurrent(client.id);
      const ligne = await nouvelleLigne(contrat.id);
      for (const [compte, auth] of REFUSES()) {
        await sansEcriture(() => ajouterLigne(contrat.id, corpsLigne(), 'TEST ajout refusé', auth), 403, REFUS.garde, `${compte} : ajout`);
        await sansEcriture(() => cloturerLigne(contrat.id, ligne.id, { dateFin: '28-02-2027', motif: 'TEST clôture refusée' }, auth), 403, REFUS.garde, `${compte} : clôture de la ligne`);
      }
      assert.equal((await ligneEnBase(ligne.id)).dateFin, null, 'la ligne reste ouverte');
    });

    // Écarte : une route ouverte sans session ; un jeton d'un autre secret accepté ; une clé d'intégration admise en session
    // (même portant tous les scopes) ; une route /api/v1 des lignes.
    test('ajout et clôture d’une ligne sans session, avec un jeton invalide ou avec une clé d’intégration portant tous les scopes : 401, rien d’écrit ; aucune route /api/v1 des lignes', async () => {
      const client = await creerClient('sans session');
      const contrat = await creerRecurrent(client.id);
      const ligne = await nouvelleLigne(contrat.id);
      const { scopes } = await ok(appeler('get', '/admin/api-scopes'));
      const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST Clé K-1a-2 ${suffixe()}`, scopes }), 201);
      assert.match(cle.apiKey, /^iris_/);
      const routes = [[`/contrats-recurrents/${contrat.id}/lignes`, { ...corpsLigne(), motif: 'TEST ajout sans session' }], [`/contrats-recurrents/${contrat.id}/lignes/${ligne.id}/cloture`, { dateFin: '28-02-2027', motif: 'TEST clôture sans session' }]];
      for (const [chemin, corps] of routes) {
        await sansEcriture(() => appeler('post', chemin, corps, null), 401, REFUS.authentification, `sans session POST ${chemin}`);
        await sansEcriture(() => appeler('post', chemin, corps, entete(jwt.sign({ id: comptes.AD.id }, 'autre-secret'))), 401, REFUS.session, `jeton d’un autre secret POST ${chemin}`);
        await sansEcriture(() => appeler('post', chemin, corps, entete(cle.apiKey)), 401, REFUS.session, `clé d’intégration POST ${chemin}`);
        await sansEcriture(() => appeler('post', `/v1${chemin}`, corps, entete(cle.apiKey)), 404, undefined, `clé d’intégration POST /api/v1${chemin} : route absente`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Ajout d'une ligne (« Lignes d'un contrat actif : oui » ; motif obligatoire, contrainte du journal hors CREATION).
    // ------------------------------------------------------------------------------------------------------------------

    // Chaque compte admis ajoute une ligne au même contrat, avec des valeurs différentes. Montants (lectures écartées par
    // chaque attendu, relu en texte décimal dans la base) :
    //  - SA : quantité « 2,125 » → 2.125 (écarte un arrondi au centième, 2.13 ou 2.12 ; une troncature à l'entier, 2 ; une
    //    virgule lue comme séparateur de milliers, 2125) ; prix « 1234,56 » par an → 1234.56 AN (écarte un prix annuel
    //    converti par mois, 102.88, et la base MOIS ; la virgule des milliers, 123456) ; TVA « 5,5 » → 5.50 (écarte une TVA
    //    en fraction, 0.055, ou arrondie à l'entier, 6 ou 5) ;
    //  - AD : quantité 0.001 (le minimum, écarte une quantité au centième, qui la refuserait ou l'arrondirait à 0) ; prix 0
    //    (gratuit admis, écarte un prix strictement positif) ; TVA 0 (autoliquidation, écarte une TVA nulle lue comme
    //    absente, refusée ou remplacée par 20) ; nature ARTICLE ;
    //  - AD-COM : quantité 999 999 999,999 et prix 9 999 999 999,99 (bornes des colonnes et plafond, écarte un plafond
    //    exclusif ou plus bas, et un passage par un flottant arrondi à 10 000 000 000) ;
    //  - DIR : prix « 0,10 » → 0.10 (écarte une lecture à un chiffre après la virgule perdue, 0.01 ou 1) ; quantité entière ;
    //  - AT : prix « 89.90 » au point, TVA 20 en chaîne, unité de 40 caractères accentués (comptée en caractères, non en
    //    octets).
    // Écarte aussi : un ordre saisi ou qui ne suit pas le dernier (0, 1, 2, 3, 4) ; une ligne au nom d'un autre compte ;
    // une entrée sans motif, avec un « avant » non nul, ou dont l'« après » ne serait pas la ligne rendue ; le contrat
    // réécrit (sa version) ; une autre table écrite ; un total ou un montant dérivé dans la réponse. Correctif du 05-12-2026 :
    // contrat de maintenance trimestriel, seul type où une ligne « par an » reste admise ; prix de période saisi vide.
    // Lot CR-S1 (RC-6 A, réponse de Nelson du 13-12-2026 : quantité entière seulement sur une ligne de maintenance à prix
    // mensuel) : les quantités décimales de AD (0.001) et de AD-COM (999 999 999,999) passent sur un prix annuel, où elles
    // restent admises, et AT saisit 3 au lieu de 1.5 sur son prix mensuel (sa ligne éprouve le prix au point, la TVA en
    // chaîne et l'unité) ; contrats-recurrents-suites-crs1.test.mjs éprouve le refus.
    test('ajout d’une ligne par chaque compte admis : 201, ligne à son nom, valeurs exactement telles que saisies (relues en décimal), ordre = dernier + 1, entrée AJOUT_LIGNE (avant vide, après = la ligne, motif sans ses espaces) ; seuls la ligne et le journal écrits', async () => {
      const client = await creerClient('ajout');
      const contrat = await creerRecurrent(client.id, { type: 'MAINTENANCE' });
      const versionContrat = json(await ligneContrat(contrat.id));
      const e40 = 'é'.repeat(40);
      const cas = [
        { saisie: { quantite: '2,125', prixUnitaireHt: '1234,56', periodePrix: 'AN', tauxTva: '5,5', nature: 'PRESTATION', unite: '  visite  ', dateDebut: '15-01-2027' },
          api: { quantite: 2.125, prixUnitaireHt: 1234.56, periodePrix: 'AN', tauxTva: 5.5, nature: 'PRESTATION', unite: 'visite', dateDebut: '2027-01-15T00:00:00.000Z' },
          base: { quantite: '2.125', prix: '1234.56', tva: '5.50', base: 'AN' } },
        { saisie: { quantite: 0.001, prixUnitaireHt: 0, periodePrix: 'AN', tauxTva: 0, nature: 'ARTICLE', dateDebut: '2027-02-28' },
          api: { quantite: 0.001, prixUnitaireHt: 0, periodePrix: 'AN', tauxTva: 0, nature: 'ARTICLE', unite: null, dateDebut: '2027-02-28T00:00:00.000Z' },
          base: { quantite: '0.001', prix: '0.00', tva: '0.00', base: 'AN' } },
        { saisie: { quantite: '999999999.999', prixUnitaireHt: '9999999999.99', periodePrix: 'AN', tauxTva: '20', nature: 'PRESTATION', unite: null, dateDebut: '01-06-2031' },
          api: { quantite: 999999999.999, prixUnitaireHt: 9999999999.99, periodePrix: 'AN', tauxTva: 20, nature: 'PRESTATION', unite: null, dateDebut: '2031-06-01T00:00:00.000Z' },
          base: { quantite: '999999999.999', prix: '9999999999.99', tva: '20.00', base: 'AN' } },
        { saisie: { quantite: '12', prixUnitaireHt: '0,10', periodePrix: 'AN', tauxTva: 10, nature: 'ARTICLE', unite: '', dateDebut: '29-02-2028' },
          api: { quantite: 12, prixUnitaireHt: 0.1, periodePrix: 'AN', tauxTva: 10, nature: 'ARTICLE', unite: null, dateDebut: '2028-02-29T00:00:00.000Z' },
          base: { quantite: '12.000', prix: '0.10', tva: '10.00', base: 'AN' } },
        { saisie: { quantite: '3', prixUnitaireHt: '89.90', periodePrix: 'MOIS', tauxTva: '20', nature: 'PRESTATION', unite: e40, dateDebut: '01-02-2027' },
          api: { quantite: 3, prixUnitaireHt: 89.9, periodePrix: 'MOIS', tauxTva: 20, nature: 'PRESTATION', unite: e40, dateDebut: '2027-02-01T00:00:00.000Z' },
          base: { quantite: '3.000', prix: '89.90', tva: '20.00', base: 'MOIS' } },
      ];
      const admis = ADMIS();
      for (let i = 0; i < admis.length; i += 1) {
        const [compte, auth, auteur] = admis[i];
        const designation = `TEST Ligne de ${compte} ${suffixe()}`;
        const motif = `TEST ajout par ${compte}`;
        const corps = { designation: `  ${designation} `, ...cas[i].saisie, ordre: 7, createdById: comptes.CT.id, dateFin: '01-01-2030', reference: 'TEST-REF-FORCEE', totalHt: 1 };
        const { res, tables, nouvelles } = await ecritureAdmise(() => ajouterLigne(contrat.id, corps, `  ${motif}  `, auth), 201, `ajout par ${compte}`);
        assert.deepEqual(tables, ['ContratRecurrentLigne', 'JournalSaisieChantier'], `${compte} : seuls la ligne et le journal sont écrits`);
        assert.deepEqual(trie(Object.keys(res.body)), CLES_LIGNE, `${compte} : clés de la ligne rendue (aucun total)`);
        const relue = await ligneEnBase(res.body.id);
        assert.deepEqual(sans(ligneJson(relue), ['id', 'createdAt']), {
          contratRecurrentId: contrat.id, ordre: i, designation, ...cas[i].api, prixPeriodeHt: null, reference: null, catalogueFamille: null, catalogueId: null, dateFin: null, createdById: auteur.id,
        }, `${compte} : ligne relue en base`);
        assert.deepEqual(await decimauxEnBase(res.body.id), cas[i].base, `${compte} : décimaux exacts en base`);
        assert.deepEqual(res.body, ligneJson(relue), `${compte} : la réponse est la ligne en base, prix en nombres`);
        assert.equal(nouvelles.length, 1, `${compte} : une seule entrée`);
        assert.deepEqual(contenu(nouvelles[0]), entreeRecurrent(contrat.id, 'AJOUT_LIGNE', auteur, null, res.body, motif), `${compte} : entrée AJOUT_LIGNE`);
      }
      assert.deepEqual(json(await ligneContrat(contrat.id)), versionContrat, 'le contrat lui-même n’est pas réécrit');
    });

    // Écarte : un ordre compté sur les seules lignes ouvertes (doublon après une clôture) ; un ordre commun à tous les
    // contrats ; un ordre qui commencerait à 1.
    test('ordre des lignes : 0 pour la première ligne de chaque contrat, puis dernier + 1, lignes closes comprises', async () => {
      const client = await creerClient('ordre');
      const premier = await creerRecurrent(client.id);
      const second = await creerRecurrent(client.id);
      const l0 = await nouvelleLigne(premier.id);
      const l1 = await nouvelleLigne(premier.id);
      await fermerLigne(premier.id, l1.id, '31-03-2027');
      await fermerLigne(premier.id, l0.id, '31-01-2027');
      const l2 = await nouvelleLigne(premier.id);
      const autre = await nouvelleLigne(second.id);
      assert.deepEqual([l0.ordre, l1.ordre, l2.ordre, autre.ordre], [0, 1, 2, 0]);
    });

    // Chaque champ invalide, les autres valides, motif valide : 400 au message exact, rien d'écrit. Écarte : une valeur par
    // défaut posée à la place d'un champ absent (nature, quantité, prix, base du prix, TVA, date : « pas de valeurs par
    // defaut ») ; une nature, une base du prix ou une TVA lue sans casse ou hors de sa liste (main-d'œuvre, 19,6 %, 2,1 %,
    // 8,5 %) ; une quantité nulle, négative, à quatre décimales, à dix chiffres avant la virgule ou en notation
    // scientifique acceptée (PostgreSQL arrondirait en silence ou déborderait) ; un prix négatif, au millième, au-delà du
    // plafond ou en notation scientifique accepté ; une désignation vide, trop longue, avec un caractère de contrôle ou
    // invisible ; une unité trop longue ou non textuelle ; une date impossible ou d'un autre format ; un motif absent,
    // court ou avec un caractère de contrôle (contrainte du journal hors création).
    test('ajout refusé (400, rien d’écrit) pour chaque champ invalide : désignation, nature, quantité, prix unitaire HT, base du prix, taux de TVA (absent, null, vide ou fait d’espaces, ou hors des taux français), unité, date de début, motif', async () => {
      const client = await creerClient('refus de saisie');
      const contrat = await creerRecurrent(client.id);
      const base = corpsLigne();
      const sansCle = (cle) => sans(base, [cle]);
      const cas = [
        ['désignation absente', sansCle('designation'), REFUS.designation], ['désignation vide', { ...base, designation: '' }, REFUS.designation],
        ['désignation blanche', { ...base, designation: '    ' }, REFUS.designation], ['désignation de 501 caractères', { ...base, designation: 'é'.repeat(501) }, REFUS.designation],
        ['désignation avec un caractère de contrôle', { ...base, designation: 'TEST\u0007ligne' }, REFUS.designation], ['désignation avec un caractère invisible', { ...base, designation: 'TEST​ligne' }, REFUS.designation],
        ['désignation non textuelle', { ...base, designation: 123 }, REFUS.designation],
        ['nature absente', sansCle('nature'), REFUS.nature], ['nature nulle', { ...base, nature: null }, REFUS.nature], ['nature en minuscules', { ...base, nature: 'prestation' }, REFUS.nature],
        ['nature main-d’œuvre', { ...base, nature: 'MAIN_OEUVRE' }, REFUS.nature], ['nature fourniture', { ...base, nature: 'FOURNITURE' }, REFUS.nature],
        ['quantité absente', sansCle('quantite'), REFUS.quantite], ['quantité vide', { ...base, quantite: '' }, REFUS.quantite], ['quantité nulle (null)', { ...base, quantite: null }, REFUS.quantite],
        ['quantité zéro', { ...base, quantite: 0 }, REFUS.quantite], ['quantité « 0,000 »', { ...base, quantite: '0,000' }, REFUS.quantite],
        ['quantité négative', { ...base, quantite: -1 }, REFUS.quantite], ['quantité « -1 »', { ...base, quantite: '-1' }, REFUS.quantite],
        ['quantité « 1e3 »', { ...base, quantite: '1e3' }, REFUS.quantite], ['quantité 1e-7 (nombre)', { ...base, quantite: 1e-7 }, REFUS.quantite],
        ['quantité à quatre décimales « 12,3456 »', { ...base, quantite: '12,3456' }, REFUS.quantite], ['quantité 0.0001 (nombre)', { ...base, quantite: 0.0001 }, REFUS.quantite],
        ['quantité à dix chiffres', { ...base, quantite: '1234567890' }, REFUS.quantite], ['quantité « 1 000 »', { ...base, quantite: '1 000' }, REFUS.quantite],
        ['quantité textuelle', { ...base, quantite: 'deux' }, REFUS.quantite], ['quantité booléenne', { ...base, quantite: true }, REFUS.quantite],
        ['prix absent', sansCle('prixUnitaireHt'), REFUS.prix], ['prix vide', { ...base, prixUnitaireHt: '' }, REFUS.prix], ['prix nul (null)', { ...base, prixUnitaireHt: null }, REFUS.prix],
        ['prix négatif', { ...base, prixUnitaireHt: -1 }, REFUS.prix], ['prix « -0,01 »', { ...base, prixUnitaireHt: '-0,01' }, REFUS.prix],
        ['prix au millième « 0,105 »', { ...base, prixUnitaireHt: '0,105' }, REFUS.prix], ['prix au millième 12.345 (nombre)', { ...base, prixUnitaireHt: 12.345 }, REFUS.prix],
        ['prix au-delà du plafond « 10000000000 »', { ...base, prixUnitaireHt: '10000000000' }, REFUS.prix], ['prix « 9999999999,999 »', { ...base, prixUnitaireHt: '9999999999,999' }, REFUS.prix],
        ['prix « 1e3 »', { ...base, prixUnitaireHt: '1e3' }, REFUS.prix], ['prix textuel', { ...base, prixUnitaireHt: 'gratuit' }, REFUS.prix], ['prix booléen', { ...base, prixUnitaireHt: false }, REFUS.prix],
        ['base du prix absente', sansCle('periodePrix'), REFUS.periode], ['base du prix nulle', { ...base, periodePrix: null }, REFUS.periode], ['base du prix vide', { ...base, periodePrix: '' }, REFUS.periode],
        ['base du prix en minuscules', { ...base, periodePrix: 'mois' }, REFUS.periode], ['base du prix « an »', { ...base, periodePrix: 'an' }, REFUS.periode],
        ['base du prix « MENSUEL »', { ...base, periodePrix: 'MENSUEL' }, REFUS.periode], ['base du prix « ANNUEL »', { ...base, periodePrix: 'ANNUEL' }, REFUS.periode],
        ['base du prix « TRIMESTRE »', { ...base, periodePrix: 'TRIMESTRE' }, REFUS.periode],
        ['TVA absente', sansCle('tauxTva'), REFUS.tvaAbsente], ['TVA nulle (null)', { ...base, tauxTva: null }, REFUS.tvaAbsente], ['TVA vide', { ...base, tauxTva: '' }, REFUS.tvaAbsente],
        // TVA faite d'espaces : lue comme absente (correctif de f7dd930, à la demande de Claude Code), non comme un taux refusé.
        ['TVA faite d’espaces', { ...base, tauxTva: '   ' }, REFUS.tvaAbsente],
        ['TVA à 19,6 %', { ...base, tauxTva: 19.6 }, REFUS.tva], ['TVA à 7 %', { ...base, tauxTva: 7 }, REFUS.tva], ['TVA à 2,1 %', { ...base, tauxTva: '2,1' }, REFUS.tva],
        ['TVA à 8,5 %', { ...base, tauxTva: 8.5 }, REFUS.tva], ['TVA à 21 %', { ...base, tauxTva: 21 }, REFUS.tva], ['TVA négative', { ...base, tauxTva: -20 }, REFUS.tva],
        ['TVA « 20 % »', { ...base, tauxTva: '20 %' }, REFUS.tva], ['TVA textuelle', { ...base, tauxTva: 'vingt' }, REFUS.tva], ['TVA booléenne', { ...base, tauxTva: true }, REFUS.tva],
        ['TVA en fraction 0,2', { ...base, tauxTva: 0.2 }, REFUS.tva], ['TVA en fraction 0,055', { ...base, tauxTva: 0.055 }, REFUS.tva],
        ['unité de 41 caractères', { ...base, unite: 'é'.repeat(41) }, REFUS.unite], ['unité avec un caractère de contrôle', { ...base, unite: 'h\u0000' }, REFUS.unite],
        ['unité non textuelle', { ...base, unite: 12 }, REFUS.unite],
        ['date de début absente', sansCle('dateDebut'), REFUS.dateDebut], ['date de début vide', { ...base, dateDebut: '' }, REFUS.dateDebut],
        ['date de début impossible', { ...base, dateDebut: '31-02-2027' }, REFUS.dateDebut], ['date de début en JJ/MM/AAAA', { ...base, dateDebut: '01/02/2027' }, REFUS.dateDebut],
        ['date de début en texte libre', { ...base, dateDebut: 'demain' }, REFUS.dateDebut], ['date de début numérique', { ...base, dateDebut: 20270201 }, REFUS.dateDebut],
      ];
      for (const [quoi, corps, message] of cas) {
        await sansEcriture(() => ajouterLigne(contrat.id, corps, 'TEST motif valide'), 400, message, `ajout, ${quoi}`);
      }
      for (const [quoi, motif] of [['absent', undefined], ['vide', ''], ['de 2 caractères', 'ok'], ['de 501 caractères', 'x'.repeat(501)], ['avec un caractère de contrôle', 'TEST\u0007motif'], ['non textuel', 42]]) {
        const corps = motif === undefined ? base : { ...base, motif };
        await sansEcriture(() => appeler('post', `/contrats-recurrents/${contrat.id}/lignes`, corps), 400, REFUS.motif, `ajout, motif ${quoi}`);
      }
      assert.equal(await prisma.contratRecurrentLigne.count({ where: { contratRecurrentId: contrat.id } }), 0, 'aucune ligne écrite');
    });

    // Cas limites admis. Écarte : une désignation comptée en octets (500 « é » refusés) ; une désignation d'un caractère
    // refusée ; une unité absente, nulle, vide ou faite d'espaces remplacée par une valeur par défaut (« unité », « mois »),
    // ou refusée ; une date de début égale à celle du contrat refusée (borne exclusive) ; une date de début après la fin
    // d'engagement refusée (Q3 : admise) ; une date ISO (champ HTML) refusée.
    test('ajout : désignation d’un et de 500 caractères accentués, unité absente, nulle, vide ou faite d’espaces (aucune unité), date de début égale à celle du contrat, postérieure à la fin d’engagement, au format AAAA-MM-JJ : admis', async () => {
      const client = await creerClient('limites');
      const contrat = await creerRecurrent(client.id);
      for (const [quoi, extra, attendu] of [
        ['désignation d’un caractère', { designation: 'x' }, { designation: 'x' }],
        ['désignation de 500 caractères accentués', { designation: 'é'.repeat(500) }, { designation: 'é'.repeat(500) }],
        ['unité absente', {}, { unite: null }],
        ['unité nulle', { unite: null }, { unite: null }],
        ['unité vide', { unite: '' }, { unite: null }],
        // Unité faite d'espaces : lue comme absente (correctif de f7dd930, à la demande de Claude Code), non refusée.
        ['unité faite d’espaces', { unite: '   ' }, { unite: null }],
        ['début le jour du contrat', { dateDebut: '15-01-2027' }, { dateDebut: '2027-01-15T00:00:00.000Z' }],
        ['début après la fin d’engagement (24 mois)', { dateDebut: '16-01-2029' }, { dateDebut: '2029-01-16T00:00:00.000Z' }],
        ['début au format AAAA-MM-JJ', { dateDebut: '2027-03-31' }, { dateDebut: '2027-03-31T00:00:00.000Z' }],
      ]) {
        const ligne = await ok(ajouterLigne(contrat.id, corpsLigne(extra)), 201);
        const relue = ligneJson(await ligneEnBase(ligne.id));
        for (const [cle, valeur] of Object.entries(attendu)) assert.deepEqual(relue[cle], valeur, `${quoi} : ${cle}`);
      }
    });

    // Écarte : une ligne commençant avant le contrat (la veille) acceptée ; un contrat inexistant créé ; une ligne ajoutée à
    // un contrat terminé ou annulé (même avec des lignes ouvertes, pour l'annulé).
    test('ajout refusé sans écriture : début de ligne avant celui du contrat (400), contrat inexistant (404), contrat terminé ou annulé (409)', async () => {
      const client = await creerClient('refus d’ajout');
      const contrat = await creerRecurrent(client.id);
      await sansEcriture(() => ajouterLigne(contrat.id, corpsLigne({ dateDebut: '14-01-2027' })), 400, REFUS.avantContrat, 'début la veille du contrat');
      await sansEcriture(() => ajouterLigne(contrat.id, corpsLigne({ dateDebut: '2026-12-01' })), 400, REFUS.avantContrat, 'début un mois avant le contrat');
      for (const id of [randomUUID(), 'pas-un-identifiant']) await sansEcriture(() => ajouterLigne(id, corpsLigne()), 404, REFUS.introuvable, `contrat inexistant ${id}`);
      const termine = await creerRecurrent(client.id);
      await ok(changerStatut(termine.id, { statut: 'TERMINE', motif: 'TEST clôture du contrat sans ligne' }));
      const annule = await creerRecurrent(client.id);
      await nouvelleLigne(annule.id);
      await ok(changerStatut(annule.id, { statut: 'ANNULE', motif: 'TEST annulation du contrat avec une ligne ouverte' }));
      for (const [quoi, ferme] of [['terminé', termine], ['annulé', annule]]) {
        await sansEcriture(() => ajouterLigne(ferme.id, corpsLigne()), 409, REFUS.terminal, `contrat ${quoi}`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Copie du catalogue (cadrage, « Périmètre », point 5 ; v2, Q5 et N3) : référence, famille et identifiant copiés, la
    // fiche ne suit plus ; nature cohérente ; fiche désactivée et main-d'œuvre refusées.
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une référence non copiée, ou relue de la fiche à la lecture (la fiche renommée après coup changerait la
    // ligne) ; une désignation, un prix, une TVA ou une unité repris de la fiche à la place de la saisie (valeur par défaut
    // venue du catalogue : la fiche vaut 80 € à 20 %, la ligne est saisie à 95,25 € à 10 %) ; un équipement copié en
    // prestation ; une fiche désactivée après coup qui changerait la ligne.
    test('ligne reprise d’une prestation, d’un article et d’un équipement du catalogue : référence, famille et identifiant copiés, valeurs saisies gardées ; la fiche renommée, son prix changé ou désactivée ensuite, la ligne ne change pas', async () => {
      const client = await creerClient('catalogue');
      const contrat = await creerRecurrent(client.id);
      const fiches = { prestations: await creerFiche('prestations', { unite: 'forfait' }), articles: await creerFiche('articles'), equipements: await creerFiche('equipements') };
      const natures = { prestations: 'PRESTATION', articles: 'ARTICLE', equipements: 'ARTICLE' };
      const lignes = {};
      for (const [famille, fiche] of Object.entries(fiches)) {
        const designation = `TEST Ligne reprise de ${famille} ${suffixe()}`;
        const { res, tables } = await ecritureAdmise(() => ajouterLigne(contrat.id, corpsLigne({ designation, nature: natures[famille], quantite: '1', prixUnitaireHt: '95,25', tauxTva: '10', unite: 'mois', catalogueFamille: famille, catalogueId: fiche.id })), 201, `reprise de ${famille}`);
        assert.deepEqual(tables, ['ContratRecurrentLigne', 'JournalSaisieChantier'], `${famille} : seuls la ligne et le journal sont écrits, la fiche n’est pas touchée`);
        assert.deepEqual([res.body.reference, res.body.catalogueFamille, res.body.catalogueId], [fiche.reference, famille, fiche.id], `${famille} : copie du catalogue`);
        assert.deepEqual([res.body.designation, res.body.nature, res.body.prixUnitaireHt, res.body.tauxTva, res.body.unite], [designation, natures[famille], 95.25, 10, 'mois'], `${famille} : valeurs saisies, non celles de la fiche`);
        lignes[famille] = json(await ligneEnBase(res.body.id));
      }
      // La fiche change après coup : référence, nom, prix ; puis elle est désactivée.
      for (const [famille, fiche] of Object.entries(fiches)) {
        await ok(appeler('put', `/catalogue/${famille}/${fiche.id}`, { reference: `${fiche.reference}-RENOMMEE`, nom: `${fiche.nom} renommée`, prixVenteHt: '999.99', tauxTva: '5.5', ...(famille === 'equipements' ? {} : { unite: 'heure' }) }));
        await ok(appeler('delete', `/catalogue/${famille}/${fiche.id}`));
      }
      const fiche = await ok(appeler('get', `/contrats-recurrents/${contrat.id}`));
      for (const [famille, avant] of Object.entries(lignes)) {
        assert.deepEqual(json(await ligneEnBase(avant.id)), avant, `${famille} : ligne inchangée en base`);
        const lue = fiche.lignes.find((l) => l.id === avant.id);
        assert.deepEqual([lue.reference, lue.prixUnitaireHt, lue.tauxTva, lue.unite], [fiches[famille].reference, 95.25, 10, 'mois'], `${famille} : fiche du contrat inchangée`);
      }
    });

    // Écarte : une famille sans fiche ou une fiche sans famille acceptée (copie à moitié) ; une famille inconnue (la
    // main-d'œuvre n'est pas une famille) ; une nature incohérente avec la fiche (prestation reprise en article, article ou
    // équipement repris en prestation) ; une fiche cherchée dans une autre famille que la sienne ; une fiche inexistante,
    // désactivée ou de main-d'œuvre acceptée ; la nature contrôlée après la main-d'œuvre.
    test('reprise du catalogue refusée (400, rien d’écrit) : famille ou fiche seule, famille inconnue, nature incohérente, fiche d’une autre famille, inexistante ou désactivée, main-d’œuvre du catalogue', async () => {
      const client = await creerClient('refus du catalogue');
      const contrat = await creerRecurrent(client.id);
      const prestation = await creerFiche('prestations');
      const article = await creerFiche('articles');
      const equipement = await creerFiche('equipements');
      const desactivee = await creerFiche('articles');
      await ok(appeler('delete', `/catalogue/articles/${desactivee.id}`));
      const mainOeuvre = await creerMainOeuvre();
      const ligne = (extra) => corpsLigne({ nature: 'PRESTATION', ...extra });
      const cas = [
        ['famille seule', ligne({ catalogueFamille: 'prestations' }), REFUS.catalogueCouple],
        ['fiche seule', ligne({ catalogueId: prestation.id }), REFUS.catalogueCouple],
        ['famille inconnue', ligne({ catalogueFamille: 'mains-oeuvre', catalogueId: mainOeuvre.id }), REFUS.catalogueCouple],
        ['famille vide', ligne({ catalogueFamille: '', catalogueId: prestation.id }), REFUS.catalogueCouple],
        ['fiche vide', ligne({ catalogueFamille: 'prestations', catalogueId: '' }), REFUS.catalogueCouple],
        ['fiche blanche', ligne({ catalogueFamille: 'prestations', catalogueId: '   ' }), REFUS.catalogueCouple],
        ['fiche non textuelle', ligne({ catalogueFamille: 'prestations', catalogueId: 12 }), REFUS.catalogueCouple],
        ['prestation reprise en article', ligne({ nature: 'ARTICLE', catalogueFamille: 'prestations', catalogueId: prestation.id }), REFUS.catalogueNature],
        ['article repris en prestation', ligne({ catalogueFamille: 'articles', catalogueId: article.id }), REFUS.catalogueNature],
        ['équipement repris en prestation', ligne({ catalogueFamille: 'equipements', catalogueId: equipement.id }), REFUS.catalogueNature],
        ['main-d’œuvre reprise en article (nature d’abord)', ligne({ nature: 'ARTICLE', catalogueFamille: 'prestations', catalogueId: mainOeuvre.id }), REFUS.catalogueNature],
        ['article cherché parmi les prestations', ligne({ catalogueFamille: 'prestations', catalogueId: article.id }), REFUS.ficheInactive],
        ['prestation cherchée parmi les équipements', ligne({ nature: 'ARTICLE', catalogueFamille: 'equipements', catalogueId: prestation.id }), REFUS.ficheInactive],
        ['fiche inexistante', ligne({ nature: 'ARTICLE', catalogueFamille: 'articles', catalogueId: randomUUID() }), REFUS.ficheInactive],
        ['fiche désactivée', ligne({ nature: 'ARTICLE', catalogueFamille: 'articles', catalogueId: desactivee.id }), REFUS.ficheInactive],
        ['main-d’œuvre du catalogue', ligne({ catalogueFamille: 'prestations', catalogueId: mainOeuvre.id }), REFUS.mainOeuvre],
      ];
      for (const [quoi, corps, message] of cas) await sansEcriture(() => ajouterLigne(contrat.id, corps), 400, message, `catalogue, ${quoi}`);
      // Une prestation saisie librement reste possible (Q5).
      const libre = await ok(ajouterLigne(contrat.id, corpsLigne({ designation: 'TEST Main-d’œuvre saisie librement', nature: 'PRESTATION' })), 201);
      assert.deepEqual([libre.catalogueFamille, libre.catalogueId, libre.reference], [null, null, null]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Création avec lignes (v2, Q2 : facultatives, même validation, même transaction, dans l'« après » de CREATION).
    // ------------------------------------------------------------------------------------------------------------------

    // Chaque compte admis crée un contrat avec un nombre de lignes différent (1 à 3), dont des reprises du catalogue.
    // Écarte : des lignes écrites hors de la transaction du contrat ; un ordre qui ne suit pas la liste envoyée ; des
    // lignes absentes de l'entrée CREATION, ou une entrée AJOUT_LIGNE par ligne ; une ligne au nom d'un autre compte ; une
    // valeur convertie (prix annuel 600 € gardé à 600, non 50 par mois ; quantité 0,5 gardée) ; une référence non copiée.
    // Correctif du 05-12-2026 : contrats de maintenance (une ligne « par an » est refusée sur un abonnement) ; la réponse porte
    // les quatre chiffres affichés de chaque ligne, que l'entrée CREATION ne recopie pas. Lot CR-S1 (RC-6 A) : les deux lignes
    // à prix mensuel de ces contrats de maintenance passent de 0,5 à 2 (quantité entière exigée) ; la quantité 0,5 reste
    // éprouvée sur les lignes à prix annuel.
    test('création d’un contrat avec ses lignes par chaque compte admis : 201, fiche rendue avec les lignes dans l’ordre envoyé (0, 1, 2), valeurs telles que saisies, une seule entrée CREATION dont l’après porte les lignes ; contrat, lignes et journal seuls écrits', async () => {
      const client = await creerClient('création avec lignes');
      const prestation = await creerFiche('prestations');
      const article = await creerFiche('articles');
      const libre = (designation, extra = {}) => ({ designation, nature: 'PRESTATION', quantite: '0,5', prixUnitaireHt: '600', periodePrix: 'AN', tauxTva: '20', dateDebut: '15-01-2027', ...extra });
      const listes = [
        [libre('TEST Abonnement annuel'), { ...libre('TEST Prestation du catalogue'), quantite: '2', periodePrix: 'MOIS', prixUnitaireHt: '35,40', catalogueFamille: 'prestations', catalogueId: prestation.id }, { ...libre('TEST Article du catalogue'), nature: 'ARTICLE', quantite: '3', prixUnitaireHt: '12,99', tauxTva: '5.5', unite: 'pièce', dateDebut: '01-03-2027', catalogueFamille: 'articles', catalogueId: article.id }],
        [libre('TEST Ligne unique de l’administrateur')],
        [libre('TEST Première ligne'), libre('TEST Seconde ligne', { quantite: '2', periodePrix: 'MOIS', tauxTva: 0 })],
        [libre('TEST Ligne du directeur', { quantite: 1 })],
        [libre('TEST Ligne de l’assistante', { dateDebut: '2027-06-01' }), libre('TEST Autre ligne de l’assistante', { nature: 'ARTICLE', tauxTva: '10' })],
      ];
      for (const [i, [compte, auth, auteur]] of ADMIS().entries()) {
        const corps = corpsCreation(client.id, { type: 'MAINTENANCE', lignes: listes[i] });
        const { res, tables, nouvelles } = await ecritureAdmise(() => appeler('post', '/contrats-recurrents', corps, auth), 201, `création par ${compte}`);
        assert.deepEqual(tables, ['ContratRecurrent', 'ContratRecurrentLigne', 'JournalSaisieChantier'], `${compte} : contrat, lignes et journal`);
        assert.deepEqual(trie(Object.keys(res.body)), CLES_CREATION, `${compte} : la réponse est la fiche`);
        const enBase = await prisma.contratRecurrentLigne.findMany({ where: { contratRecurrentId: res.body.id }, orderBy: { ordre: 'asc' } });
        for (const l of res.body.lignes) assert.deepEqual(trie(Object.keys(l)), CLES_LIGNE_FICHE, `${compte} : clés d’une ligne de la fiche`);
        assert.deepEqual(sansChiffres(res.body).lignes, enBase.map(ligneJson), `${compte} : lignes rendues = lignes en base, dans l’ordre`);
        assert.deepEqual(enBase.map((l) => [l.ordre, l.designation, l.createdById, l.dateFin]), listes[i].map((l, ordre) => [ordre, l.designation, auteur.id, null]), `${compte} : ordre, désignation, auteur`);
        for (const [j, ligne] of res.body.lignes.entries()) {
          const saisie = listes[i][j];
          const attendu = {
            nature: saisie.nature, periodePrix: saisie.periodePrix, unite: saisie.unite ?? null, dateDebut: iso(saisie.dateDebut),
            quantite: Number(String(saisie.quantite).replace(',', '.')), prixUnitaireHt: Number(String(saisie.prixUnitaireHt).replace(',', '.')), tauxTva: Number(String(saisie.tauxTva).replace(',', '.')),
            catalogueFamille: saisie.catalogueFamille ?? null, catalogueId: saisie.catalogueId ?? null,
            reference: saisie.catalogueFamille === 'prestations' ? prestation.reference : saisie.catalogueFamille === 'articles' ? article.reference : null,
          };
          for (const [cle, valeur] of Object.entries(attendu)) assert.deepEqual(ligne[cle], valeur, `${compte}, ligne ${j} : ${cle}`);
        }
        assert.equal(nouvelles.length, 1, `${compte} : une seule entrée, aucune AJOUT_LIGNE`);
        assert.deepEqual(contenu(nouvelles[0]), entreeRecurrent(res.body.id, 'CREATION', auteur, null, sansFinLocation(sansChiffres(res.body)), null), `${compte} : entrée CREATION, lignes comprises, sans les chiffres affichés`);
        assert.equal(nouvelles[0].apres.lignes.length, listes[i].length, `${compte} : les lignes dans l’après`);
      }
      // Valeurs exactes de la première liste, relues en texte décimal : un prix annuel n'est ni converti ni divisé.
      const premier = await prisma.contratRecurrent.findFirstOrThrow({ where: { lignes: { some: { designation: 'TEST Abonnement annuel' } } }, include: { lignes: { orderBy: { ordre: 'asc' } } } });
      assert.deepEqual(await decimauxEnBase(premier.lignes[0].id), { quantite: '0.500', prix: '600.00', tva: '20.00', base: 'AN' }, 'prix annuel gardé à 600, non 50 par mois');
      assert.deepEqual(await decimauxEnBase(premier.lignes[1].id), { quantite: '2.000', prix: '35.40', tva: '20.00', base: 'MOIS' });
      assert.deepEqual(await decimauxEnBase(premier.lignes[2].id), { quantite: '3.000', prix: '12.99', tva: '5.50', base: 'AN' });
    });

    // Écarte : un contrat créé sans lignes refusé quand la liste est vide ; des lignes écrites ou une liste attendue.
    test('création avec une liste de lignes vide : 201, contrat sans ligne, entrée CREATION avec des lignes vides ; contrat et journal seuls écrits', async () => {
      const client = await creerClient('liste vide');
      const { res, tables, nouvelles } = await ecritureAdmise(() => appeler('post', '/contrats-recurrents', corpsCreation(client.id, { lignes: [] }), comptes.AT.auth), 201, 'liste vide');
      assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier']);
      assert.deepEqual(res.body.lignes, []);
      assert.deepEqual(nouvelles.map((e) => [e.action, e.apres.lignes]), [['CREATION', []]]);
    });

    // Une ligne invalide parmi des valides refuse tout : ni contrat, ni ligne, ni entrée. Écarte : une validation ligne par
    // ligne qui écrirait les premières ; un contrat écrit avant le refus d'une ligne (fiche désactivée, main-d'œuvre ou
    // début avant le contrat, refusés après la création du contrat dans la transaction) ; une liste lue d'un objet ou d'un
    // texte ; une ligne qui n'est pas un objet acceptée.
    test('création refusée sans rien écrire (ni contrat, ni ligne, ni entrée) : lignes qui ne sont pas une liste, ligne qui n’est pas un objet, seconde ligne invalide, ligne commençant avant le contrat, fiche désactivée ou main-d’œuvre (400)', async () => {
      const client = await creerClient('refus de création');
      const desactivee = await creerFiche('prestations');
      await ok(appeler('delete', `/catalogue/prestations/${desactivee.id}`));
      const mainOeuvre = await creerMainOeuvre();
      const valide = corpsLigne({ dateDebut: '15-01-2027' });
      const cas = [
        ['lignes en objet', { designation: 'TEST Ligne seule' }, REFUS.lignesListe], ['lignes en texte', 'une ligne', REFUS.lignesListe], ['lignes en nombre', 3, REFUS.lignesListe],
        ['ligne nulle', [null], REFUS.ligneInvalide], ['ligne textuelle', [valide, 'TEST ligne'], REFUS.ligneInvalide], ['ligne en liste', [[valide]], REFUS.ligneInvalide],
        ['seconde ligne au prix au millième', [valide, corpsLigne({ prixUnitaireHt: '12,345' })], REFUS.prix],
        ['seconde ligne sans TVA', [valide, sans(corpsLigne(), ['tauxTva'])], REFUS.tvaAbsente],
        ['seconde ligne sans base du prix', [valide, sans(corpsLigne(), ['periodePrix'])], REFUS.periode],
        ['seconde ligne commençant la veille du contrat', [valide, corpsLigne({ dateDebut: '14-01-2027' })], REFUS.avantContrat],
        ['seconde ligne d’une fiche désactivée', [valide, corpsLigne({ catalogueFamille: 'prestations', catalogueId: desactivee.id })], REFUS.ficheInactive],
        ['seconde ligne d’une main-d’œuvre', [valide, corpsLigne({ catalogueFamille: 'prestations', catalogueId: mainOeuvre.id })], REFUS.mainOeuvre],
      ];
      for (const [quoi, lignes, message] of cas) {
        await sansEcriture(() => appeler('post', '/contrats-recurrents', corpsCreation(client.id, { lignes })), 400, message, `création, ${quoi}`);
      }
      assert.equal(await prisma.contratRecurrent.count({ where: { clientId: client.id } }), 0, 'aucun contrat écrit pour ce client');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Clôture d'une ligne (v2, C1 et Q4 : date de fin = dernier jour couvert, inclus ; veille du début admise, ligne sans
    // effet ; date libre, passée comprise, une seule fois ; motivée et journalisée).
    // ------------------------------------------------------------------------------------------------------------------

    // Chaque compte admis clôt une ligne différente. Écarte la lecture semi-ouverte [début, fin) de la v1 (fin = premier
    // jour non couvert) : sous elle, la date de fin égale au début serait une ligne sans effet et la veille serait refusée ;
    // ici, la fin égale au début couvre un jour et la veille est admise (ligne sans effet), y compris par-dessus un 29
    // février (le 29-02-2028, veille du 01-03-2028). Écarte aussi : une date de fin bornée par le jour présent (passée
    // refusée) ; une date stockée décalée d'un jour (fuseau) ; une autre colonne changée ; une entrée sans motif, sans
    // « avant », ou dont l'« après » n'est pas la ligne rendue ; le contrat réécrit ; une autre table écrite.
    test('clôture d’une ligne par chaque compte admis : 200, seule la date de fin posée (dernier jour couvert, inclus : fin du mois, jour même, veille du début, date ISO, date passée), entrée CLOTURE_LIGNE (avant : la ligne ouverte, après : la ligne rendue, motif) ; seuls la ligne et le journal écrits', async () => {
      const client = await creerClient('clôture de ligne');
      const contrat = await creerRecurrent(client.id);
      const ancien = await creerRecurrent(client.id, { dateDebut: '01-01-2025' });
      const cas = [
        [contrat, '01-03-2027', '31-03-2027'],
        [contrat, '01-03-2027', '01-03-2027'],
        [contrat, '01-03-2028', '29-02-2028'],
        [contrat, '01-03-2027', '2027-12-31'],
        [ancien, '01-01-2025', '30-06-2025'],
      ];
      for (const [i, [compte, auth, auteur]] of ADMIS().entries()) {
        const [cible, debut, fin] = cas[i];
        const ligne = await nouvelleLigne(cible.id, { dateDebut: debut });
        const brut = await ligneEnBase(ligne.id);
        const avant = json(brut);
        const versionContrat = json(await ligneContrat(cible.id));
        const motif = `TEST clôture de ligne par ${compte}`;
        const { res, tables, nouvelles } = await ecritureAdmise(() => cloturerLigne(cible.id, ligne.id, { dateFin: fin, motif: ` ${motif}  `, dateDebut: '01-01-2020', prixUnitaireHt: 1 }, auth), 200, `clôture par ${compte}`);
        assert.deepEqual(tables, ['ContratRecurrentLigne', 'JournalSaisieChantier'], `${compte} : seuls la ligne et le journal sont écrits`);
        const relue = await ligneEnBase(ligne.id);
        assert.deepEqual(json(relue), { ...avant, dateFin: iso(fin) }, `${compte} : seule la date de fin est posée`);
        assert.deepEqual(res.body, ligneJson(relue), `${compte} : la réponse est la ligne en base`);
        assert.equal(nouvelles.length, 1, `${compte} : une seule entrée`);
        assert.deepEqual(contenu(nouvelles[0]), entreeRecurrent(cible.id, 'CLOTURE_LIGNE', auteur, ligneJson(brut), res.body, motif), `${compte} : entrée CLOTURE_LIGNE`);
        assert.equal(nouvelles[0].avant.dateFin, null, `${compte} : l’avant est la ligne ouverte`);
        assert.deepEqual(json(await ligneContrat(cible.id)), versionContrat, `${compte} : le contrat n’est pas réécrit`);
      }
    });

    // Écarte : une date de fin à l'avant-veille du début acceptée (la ligne finirait avant de commencer) ; une date de fin
    // absente, vide, impossible ou d'un autre format ; une seconde clôture (la date de fin ne se pose qu'une fois, même plus
    // tard ou plus tôt) ; une ligne d'un autre contrat close par le chemin de celui-ci ; une ligne ou un contrat inexistant ;
    // une ligne d'un contrat annulé close ; un motif absent ou invalide.
    test('clôture d’une ligne refusée sans écriture : fin avant la veille du début (400), date de fin invalide (400), motif invalide (400), ligne déjà clôturée (409), ligne d’un autre contrat ou inexistante (404), contrat inexistant (404), contrat annulé ou terminé (409)', async () => {
      const client = await creerClient('refus de clôture');
      const contrat = await creerRecurrent(client.id);
      const autre = await creerRecurrent(client.id);
      const ligne = await nouvelleLigne(contrat.id, { dateDebut: '01-03-2028' });
      const ligneAutre = await nouvelleLigne(autre.id);
      const corps = (extra = {}) => ({ dateFin: '31-03-2028', motif: 'TEST clôture refusée', ...extra });
      await sansEcriture(() => cloturerLigne(contrat.id, ligne.id, corps({ dateFin: '28-02-2028' })), 400, REFUS.finTropTot, 'avant-veille du début (28-02-2028 pour un début au 01-03-2028)');
      await sansEcriture(() => cloturerLigne(contrat.id, ligne.id, corps({ dateFin: '01-01-2027' })), 400, REFUS.finTropTot, 'un an avant le début');
      for (const [quoi, dateFin] of [['absente', undefined], ['vide', ''], ['impossible', '31-02-2028'], ['en JJ/MM/AAAA', '31/03/2028'], ['en texte libre', 'fin du mois'], ['nulle', null]]) {
        await sansEcriture(() => cloturerLigne(contrat.id, ligne.id, dateFin === undefined ? { motif: 'TEST clôture refusée' } : corps({ dateFin })), 400, REFUS.dateFin, `date de fin ${quoi}`);
      }
      for (const [quoi, motif] of [['absent', undefined], ['vide', ''], ['de 2 caractères', 'ok'], ['avec un caractère de contrôle', 'TEST\u0000motif']]) {
        await sansEcriture(() => cloturerLigne(contrat.id, ligne.id, motif === undefined ? { dateFin: '31-03-2028' } : corps({ motif })), 400, REFUS.motif, `motif ${quoi}`);
      }
      await sansEcriture(() => cloturerLigne(contrat.id, ligneAutre.id, corps()), 404, REFUS.ligneIntrouvable, 'ligne d’un autre contrat');
      await sansEcriture(() => cloturerLigne(contrat.id, randomUUID(), corps()), 404, REFUS.ligneIntrouvable, 'ligne inexistante');
      await sansEcriture(() => cloturerLigne(randomUUID(), ligne.id, corps()), 404, REFUS.introuvable, 'contrat inexistant');
      await fermerLigne(contrat.id, ligne.id, '31-03-2028');
      for (const dateFin of ['31-03-2028', '30-04-2028', '29-02-2028']) {
        await sansEcriture(() => cloturerLigne(contrat.id, ligne.id, corps({ dateFin })), 409, REFUS.dejaCloturee, `seconde clôture au ${dateFin}`);
      }
      // Contrat annulé avec une ligne ouverte : la ligne ne se clôt plus. Contrat terminé (lignes closes) : plus rien. Lot K-1a-4
      // (réponse de Nelson du 29-11-2026 à la question 4, « C ») : la clôture attend le dernier jour facturé ; le contrat terminé
      // est donc daté au passé (début le 15-01-2025, ligne close au 31-03-2025).
      const annule = await creerRecurrent(client.id);
      const ouverte = await nouvelleLigne(annule.id);
      await ok(changerStatut(annule.id, { statut: 'ANNULE', motif: 'TEST annulation avec une ligne ouverte' }));
      await sansEcriture(() => cloturerLigne(annule.id, ouverte.id, corps({ dateFin: '28-02-2027' })), 409, REFUS.terminal, 'ligne ouverte d’un contrat annulé');
      const termine = await creerRecurrent(client.id, { dateDebut: '15-01-2025' });
      const ligneTerminee = await nouvelleLigne(termine.id, { dateDebut: '01-03-2025' });
      await fermerLigne(termine.id, ligneTerminee.id, '31-03-2025');
      await ok(changerStatut(termine.id, { statut: 'TERMINE', motif: 'TEST clôture du contrat aux lignes closes' }));
      await sansEcriture(() => cloturerLigne(termine.id, ligneTerminee.id, corps({ dateFin: '30-04-2025' })), 409, REFUS.terminal, 'ligne d’un contrat terminé');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Clôture du contrat (v2, C4 : refusée tant qu'une ligne n'a pas de date de fin ; annulation admise).
    // ------------------------------------------------------------------------------------------------------------------

    // Écarte : une clôture admise avec une ligne ouverte (la ligne resterait sans fin pour l'échéancier) ; un refus qui
    // écrirait ; une ligne close « sans effet » (veille du début) qui bloquerait encore ; un refus compté sur toutes les
    // lignes (closes comprises) ; une annulation refusée avec des lignes ouvertes, ou qui closerait les lignes en cascade ;
    // une entrée CLOTURE ou ANNULATION qui recopierait les lignes.
    test('clôture d’un contrat refusée 409 « Clôturez d’abord les lignes du contrat. » tant qu’une ligne est ouverte, sans rien écrire ; admise quand toutes ont une date de fin (une ligne close sans effet ne bloque pas) ; annulation admise avec des lignes ouvertes, qui restent ouvertes', async () => {
      const client = await creerClient('clôture du contrat');
      // Lot K-1a-4 (réponse 4 « C ») : la clôture attend aussi le dernier jour facturé ; contrat et lignes datés au passé.
      const contrat = await creerRecurrent(client.id, { dateDebut: '15-01-2025' });
      const close = await nouvelleLigne(contrat.id, { dateDebut: '01-02-2025' });
      const ouverte = await nouvelleLigne(contrat.id, { dateDebut: '01-03-2025' });
      await fermerLigne(contrat.id, close.id, '30-06-2025');
      for (const [compte, auth] of ADMIS()) {
        await sansEcriture(() => changerStatut(contrat.id, { statut: 'TERMINE', motif: `TEST clôture refusée pour ${compte}` }, auth), 409, REFUS.lignesOuvertes, `${compte} : clôture avec une ligne ouverte`);
      }
      // Ligne retirée sans effet (veille de son début) : plus aucune ligne ouverte.
      await fermerLigne(contrat.id, ouverte.id, '28-02-2025');
      const { res, tables, nouvelles } = await ecritureAdmise(() => changerStatut(contrat.id, { statut: 'TERMINE', motif: 'TEST clôture aux lignes closes' }, comptes.AT.auth), 200, 'clôture aux lignes closes');
      assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier']);
      assert.equal(res.body.statut, 'TERMINE');
      assert.deepEqual(trie(Object.keys(nouvelles[0].avant)), CLES_CONTRAT, 'l’avant de CLOTURE ne recopie pas les lignes');
      assert.deepEqual(trie(Object.keys(nouvelles[0].apres)), CLES_CONTRAT, 'l’après de CLOTURE ne recopie pas les lignes');
      // Annulation avec deux lignes ouvertes.
      const annule = await creerRecurrent(client.id);
      const a = await nouvelleLigne(annule.id);
      const b = await nouvelleLigne(annule.id);
      const annulation = await ecritureAdmise(() => changerStatut(annule.id, { statut: 'ANNULE', motif: 'TEST annulation avec des lignes ouvertes' }, comptes.AD.auth), 200, 'annulation');
      assert.deepEqual(annulation.tables, ['ContratRecurrent', 'JournalSaisieChantier'], 'aucune ligne close en cascade');
      assert.deepEqual([(await ligneEnBase(a.id)).dateFin, (await ligneEnBase(b.id)).dateFin], [null, null], 'les lignes restent ouvertes');
      assert.deepEqual(trie(Object.keys(annulation.nouvelles[0].apres)), CLES_CONTRAT, 'l’après d’ANNULATION ne recopie pas les lignes');
    });

    // Lot K-1a-3 (#710, N1 ; consigne des tests de K-1a-3, point 2 : « ordre des refus lignes puis maintenance ») : la
    // clôture compte d'abord les lignes ouvertes, puis regarde le contrat de maintenance rattaché ; l'annulation, que les
    // lignes ouvertes ne bloquent pas, s'arrête au contrat de maintenance actif. Écarte : l'ordre inverse (le refus du
    // contrat de maintenance pour une clôture qui a aussi une ligne ouverte) ; une annulation refusée pour ses lignes
    // ouvertes, ou admise avec un contrat de maintenance actif ; un ordre propre à un type de compte ; un refus qui écrirait ;
    // un refus qui persisterait après le détachement.
    test('ordre des refus : clôture avec une ligne ouverte et un contrat de maintenance actif rattaché, « Clôturez d’abord les lignes du contrat. » ; annulation, refus du contrat de maintenance ; lignes closes, refus du contrat de maintenance pour les deux ; admise après le détachement ; rien d’écrit sur refus', async () => {
      const client = await creerClient('ordre des refus');
      // Lot K-1a-4 (réponse 4 « C ») : contrat et ligne datés au passé, pour que la date de fin de la ligne soit atteinte.
      const contrat = await creerRecurrent(client.id, { dateDebut: '15-01-2025' });
      const ligne = await nouvelleLigne(contrat.id, { dateDebut: '01-02-2025' });
      const maintenance = await creerMaintenance(client.id, 'ordre des refus');
      await ok(rattacher(contrat.id, maintenance.id));
      for (const [compte, auth] of ADMIS()) {
        await sansEcriture(() => changerStatut(contrat.id, { statut: 'TERMINE', motif: `TEST clôture refusée pour ${compte}` }, auth), 409, REFUS.lignesOuvertes, `${compte} : clôture, ligne ouverte et contrat de maintenance actif`);
        await sansEcriture(() => changerStatut(contrat.id, { statut: 'ANNULE', motif: `TEST annulation refusée pour ${compte}` }, auth), 409, REFUS.maintenanceVivante, `${compte} : annulation, ligne ouverte et contrat de maintenance actif`);
      }
      await fermerLigne(contrat.id, ligne.id, '31-03-2025');
      for (const statut of ['TERMINE', 'ANNULE']) {
        await sansEcriture(() => changerStatut(contrat.id, { statut, motif: `TEST ${statut} refusé, lignes closes` }), 409, REFUS.maintenanceVivante, `${statut}, lignes closes et contrat de maintenance actif`);
      }
      await ok(appeler('post', `/contrats-recurrents/${contrat.id}/detachement`, { motif: 'TEST détachement avant la clôture' }));
      const { res, tables } = await ecritureAdmise(() => changerStatut(contrat.id, { statut: 'TERMINE', motif: 'TEST clôture après le détachement' }, comptes.AT.auth), 200, 'clôture après le détachement');
      assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier']);
      assert.deepEqual([res.body.statut, res.body.contratMaintenance], ['TERMINE', null]);
      assert.equal((await ligneContrat(contrat.id)).statut, 'TERMINE');
    });

    // Concurrence (consigne : « le verrou du contrat les sérialise ; un seul ordre de résultat cohérent, jamais un contrat
    // terminé avec une ligne ouverte »). Une transaction de test tient la ligne du contrat (FOR UPDATE) ; les deux requêtes
    // partent et l'attendent toutes deux ; la transaction est validée sans rien changer (aide reprise de K-1a-1). Écarte : un contrat terminé
    // avec une ligne ouverte ; deux réussites ; un 500 (déclencheur) au lieu du 409 ; une entrée écrite pour le perdant.
    const enConcurrence = async (idTenu, lancer) => {
      let reponses;
      await prisma.$transaction(async (tx) => {
        const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        await tx.$queryRawUnsafe('SELECT "id" FROM "ContratRecurrent" WHERE "id" = $1 FOR UPDATE', idTenu);
        reponses = Promise.all(lancer().map((p) => p.then((r) => r)));
        let enAttente = 0;
        for (let tour = 0; tour < 300 && enAttente < 2; tour += 1) {
          enAttente = (await prisma.$queryRaw`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND pid <> ${pid}::int AND cardinality(pg_blocking_pids(pid)) > 0`)[0].n;
          if (enAttente < 2) await new Promise((r) => setTimeout(r, 20));
        }
        assert.equal(enAttente, 2, 'les deux requêtes attendent la ligne tenue du contrat');
      }, { timeout: 30_000, maxWait: 10_000 });
      return reponses;
    };
    test('concurrence : ajout d’une ligne et clôture du contrat simultanés ; un seul gagne (201 puis 409 « Clôturez d’abord… », ou 200 puis 409 « terminé ou annulé »), jamais un contrat terminé avec une ligne ouverte, une seule entrée', async () => {
      const client = await creerClient('concurrence');
      const issues = new Set();
      for (let tour = 1; tour <= 4; tour += 1) {
        // Lot K-1a-4 (réponse 4 « C ») : contrat et ligne close datés au passé, pour que la clôture ne bute que sur la ligne ajoutée.
        const contrat = await creerRecurrent(client.id, { dateDebut: '15-01-2025' });
        const ancienne = await nouvelleLigne(contrat.id, { dateDebut: '01-02-2025' });
        await fermerLigne(contrat.id, ancienne.id, '30-06-2025');
        const journalAvant = await prisma.journalSaisieChantier.count();
        const [ajout, cloture] = await enConcurrence(contrat.id, () => [
          ajouterLigne(contrat.id, corpsLigne(), `TEST ajout concurrent ${tour}`),
          changerStatut(contrat.id, { statut: 'TERMINE', motif: `TEST clôture concurrente ${tour}` }),
        ]);
        const constat = `tour ${tour} : ajout ${ajout.status} ${JSON.stringify(ajout.body).slice(0, 120)} / clôture ${cloture.status} ${JSON.stringify(cloture.body).slice(0, 120)}`;
        const relu = await ligneContrat(contrat.id);
        const ouvertes = await prisma.contratRecurrentLigne.count({ where: { contratRecurrentId: contrat.id, dateFin: null } });
        if (ajout.status === 201) {
          assert.deepEqual([cloture.status, cloture.body.error], [409, REFUS.lignesOuvertes], constat);
          assert.deepEqual([relu.statut, ouvertes], ['ACTIF', 1], constat);
          issues.add('ajout d’abord');
        } else {
          assert.deepEqual([ajout.status, ajout.body.error, cloture.status], [409, REFUS.terminal, 200], constat);
          assert.deepEqual([relu.statut, ouvertes], ['TERMINE', 0], constat);
          issues.add('clôture d’abord');
        }
        assert.equal(await prisma.journalSaisieChantier.count(), journalAvant + 1, `${constat} : une seule entrée`);
      }
      assert.ok(issues.size >= 1, `issues observées : ${[...issues].join(', ')}`);
    });

    // v2, Q6 : « ordre automatique (0, 1, …), unique par contrat, sous le verrou ». Écarte : un ordre lu hors du verrou
    // (deux ajouts simultanés liraient le même dernier ordre : doublon refusé par l'index unique, soit un 500) ; un ajout
    // perdu ; une entrée manquante.
    test('concurrence : deux ajouts simultanés au même contrat ; tous deux admis (201), ordres 0 et 1 distincts, deux lignes et deux entrées', async () => {
      const client = await creerClient('ajouts concurrents');
      for (let tour = 1; tour <= 3; tour += 1) {
        const contrat = await creerRecurrent(client.id);
        const journalAvant = await prisma.journalSaisieChantier.count();
        const resultats = await enConcurrence(contrat.id, () => [
          ajouterLigne(contrat.id, corpsLigne(), `TEST ajout concurrent A ${tour}`),
          ajouterLigne(contrat.id, corpsLigne(), `TEST ajout concurrent B ${tour}`),
        ]);
        assert.deepEqual(resultats.map((r) => r.status), [201, 201], `tour ${tour} : ${resultats.map((r) => `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`).join(' / ')}`);
        assert.deepEqual(trie(resultats.map((r) => r.body.ordre)), [0, 1], `tour ${tour} : ordres distincts`);
        assert.equal(await prisma.contratRecurrentLigne.count({ where: { contratRecurrentId: contrat.id } }), 2, `tour ${tour} : deux lignes`);
        assert.equal(await prisma.journalSaisieChantier.count(), journalAvant + 2, `tour ${tour} : deux entrées`);
      }
    });

    // Audit des droits de #712, T1 : la clôture d'une ligne prend, elle aussi, le verrou du contrat. Écarte : une clôture
    // de ligne sans ce verrou (elle n'attendrait pas la ligne tenue du contrat et pourrait clore une ligne d'un contrat que
    // l'annulation simultanée vient de figer : écriture sur un contrat terminal, entrée CLOTURE_LIGNE après l'ANNULATION) ;
    // un 500 (déclencheur) au lieu du 409 ; une entrée écrite pour le perdant.
    test('concurrence : clôture d’une ligne et annulation du contrat simultanées ; les deux attendent le verrou du contrat ; jamais une ligne close après l’annulation, une entrée par écriture admise', async () => {
      const client = await creerClient('clôture de ligne concurrente');
      const issues = new Set();
      for (let tour = 1; tour <= 4; tour += 1) {
        const contrat = await creerRecurrent(client.id);
        const ligne = await nouvelleLigne(contrat.id);
        const journalAvant = await prisma.journalSaisieChantier.count();
        const [cloture, annulation] = await enConcurrence(contrat.id, () => [
          cloturerLigne(contrat.id, ligne.id, { dateFin: '30-06-2027', motif: `TEST clôture concurrente de la ligne ${tour}` }),
          changerStatut(contrat.id, { statut: 'ANNULE', motif: `TEST annulation concurrente ${tour}` }),
        ]);
        const constat = `tour ${tour} : clôture ${cloture.status} ${JSON.stringify(cloture.body).slice(0, 120)} / annulation ${annulation.status} ${JSON.stringify(annulation.body).slice(0, 120)}`;
        assert.equal(annulation.status, 200, constat);
        assert.equal((await ligneContrat(contrat.id)).statut, 'ANNULE', constat);
        const actions = (await prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: contrat.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map((e) => e.action);
        if (cloture.status === 200) {
          assert.equal((await ligneEnBase(ligne.id)).dateFin?.toISOString(), iso('30-06-2027'), constat);
          assert.deepEqual(actions.slice(-2), ['CLOTURE_LIGNE', 'ANNULATION'], `${constat} : la clôture de la ligne précède l’annulation`);
          assert.equal(await prisma.journalSaisieChantier.count(), journalAvant + 2, `${constat} : deux entrées`);
          issues.add('clôture de la ligne d’abord');
        } else {
          assert.deepEqual([cloture.status, cloture.body.error], [409, REFUS.terminal], constat);
          assert.equal((await ligneEnBase(ligne.id)).dateFin, null, `${constat} : la ligne reste ouverte`);
          assert.equal(actions.at(-1), 'ANNULATION', constat);
          assert.equal(await prisma.journalSaisieChantier.count(), journalAvant + 1, `${constat} : une seule entrée`);
          issues.add('annulation d’abord');
        }
      }
      assert.ok(issues.size >= 1, `issues observées : ${[...issues].join(', ')}`);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Lectures (cadrage, « API » ; v2, N6) : fiche avec ses lignes, liste sans lignes, entrées du contrat sans lignes.
    // ------------------------------------------------------------------------------------------------------------------

    // Les lignes sont posées en base dans un ordre physique mélangé (2, 0, 3, 1), avec des dates de début, des dates de
    // création et des identifiants dans l'ordre inverse de leur ordre. Écarte : une fiche triée par date de début, par
    // date de création, par identifiant ou sans tri (ordre physique) ; des prix rendus en texte (Decimal) ; une liste qui
    // emporterait les lignes ou leurs prix ; un journal qui ne montrerait pas AJOUT_LIGNE et CLOTURE_LIGNE.
    test('lectures par chaque compte admis : fiche avec ses lignes par ordre croissant (ni par date de début, ni par création, ni par identifiant), prix et quantités en nombres ; liste sans lignes ; journal du contrat avec AJOUT_LIGNE et CLOTURE_LIGNE', async () => {
      const client = await creerClient('lectures');
      const contrat = await creerRecurrent(client.id);
      const posees = [
        { ordre: 2, id: `bbbbbbbb-0000-4000-8000-${suffixe().slice(-12).padStart(12, '0')}`, dateDebut: '2027-04-01T00:00:00.000Z', createdAt: '2026-01-02T00:00:00.000Z' },
        { ordre: 0, id: `dddddddd-0000-4000-8000-${suffixe().slice(-12).padStart(12, '0')}`, dateDebut: '2027-06-01T00:00:00.000Z', createdAt: '2026-01-04T00:00:00.000Z' },
        { ordre: 3, id: `aaaaaaaa-0000-4000-8000-${suffixe().slice(-12).padStart(12, '0')}`, dateDebut: '2027-03-01T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z' },
        { ordre: 1, id: `cccccccc-0000-4000-8000-${suffixe().slice(-12).padStart(12, '0')}`, dateDebut: '2027-05-01T00:00:00.000Z', createdAt: '2026-01-03T00:00:00.000Z' },
      ];
      for (const l of posees) {
        await sql.query(`INSERT INTO "ContratRecurrentLigne" ("id", "contratRecurrentId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt", "periodePrix", "tauxTva", "dateDebut", "createdById", "createdAt")
          VALUES ($1, $2, $3, $4, 'PRESTATION', 1.25, 19.99, 'MOIS', 20, $5, $6, $7)`, [l.id, contrat.id, l.ordre, `TEST Ligne d’ordre ${l.ordre}`, l.dateDebut, secours.id, l.createdAt]);
      }
      // Une cinquième ligne par l'API (ordre 4), close : AJOUT_LIGNE et CLOTURE_LIGNE au journal.
      const cinquieme = await nouvelleLigne(contrat.id, { dateDebut: '01-02-2027' });
      assert.equal(cinquieme.ordre, 4, 'l’ajout suit le dernier ordre posé en base');
      await fermerLigne(contrat.id, cinquieme.id, '30-04-2027');
      for (const [compte, auth] of ADMIS()) {
        const fiche = await ok(appeler('get', `/contrats-recurrents/${contrat.id}`, undefined, auth));
        assert.deepEqual(trie(Object.keys(fiche)), CLES_FICHE, `${compte} : clés de la fiche`);
        assert.deepEqual(fiche.lignes.map((l) => l.ordre), [0, 1, 2, 3, 4], `${compte} : lignes par ordre croissant`);
        assert.deepEqual(fiche.lignes.slice(0, 4).map((l) => l.designation), ['TEST Ligne d’ordre 0', 'TEST Ligne d’ordre 1', 'TEST Ligne d’ordre 2', 'TEST Ligne d’ordre 3'], `${compte} : désignations dans l’ordre`);
        for (const l of fiche.lignes) {
          assert.deepEqual(trie(Object.keys(l)), CLES_LIGNE_FICHE, `${compte} : clés d’une ligne (correctif du 05-12-2026 : quatre chiffres affichés)`);
          assert.ok(typeof l.quantite === 'number' && typeof l.prixUnitaireHt === 'number' && typeof l.tauxTva === 'number', `${compte} : nombres`);
        }
        assert.deepEqual([fiche.lignes[0].quantite, fiche.lignes[0].prixUnitaireHt, fiche.lignes[0].tauxTva], [1.25, 19.99, 20], `${compte} : valeurs posées`);
        const liste = await ok(appeler('get', '/contrats-recurrents', undefined, auth));
        const lu = liste.find((c) => c.id === contrat.id);
        assert.deepEqual(trie(Object.keys(lu)), CLES_LISTE, `${compte} : la liste ne porte pas les lignes (lot K-6b : elle porte la date de fin d’une location)`);
        assert.equal(lu.dateFinLocation, null, `${compte} : hors location, aucune date de fin de location dans la liste`);
        // Lot K-6d-1 : ni les factures au financeur d'une location (null ici), que la fiche seule porte.
        assert.equal(fiche.facturesFinanceur, null, `${compte} : hors location, aucune facture au financeur`);
        assert.deepEqual(lu, sans(fiche, ['lignes', 'facturesFinanceur', 'signatureMoisArrete', 'commissionCompteeMois', 'remplacement', 'remplacementsPossibles', 'signalSignesPdf']), `${compte} : la liste est la fiche sans ses lignes`);
        const journal = await ok(appeler('get', `/contrats-recurrents/${contrat.id}/journal-saisies`, undefined, auth));
        assert.deepEqual(journal.map((e) => e.action), ['CLOTURE_LIGNE', 'AJOUT_LIGNE', 'CREATION'], `${compte} : journal du contrat, plus récentes d’abord`);
      }
      const vide = await creerRecurrent(client.id);
      assert.deepEqual((await ok(appeler('get', `/contrats-recurrents/${vide.id}`))).lignes, [], 'contrat sans ligne : lignes vides');
    });

    // Écarte : une entrée MODIFICATION qui recopierait les lignes (et leurs prix) dans son « avant » ou son « après » ; une
    // modification qui toucherait les lignes ; une réponse de modification portant les lignes.
    test('modification d’un contrat qui a des lignes : l’entrée MODIFICATION ne recopie pas les lignes, les lignes ne changent pas', async () => {
      const client = await creerClient('modification');
      const contrat = await creerRecurrent(client.id);
      const ligne = await nouvelleLigne(contrat.id);
      const avant = json(await ligneEnBase(ligne.id));
      const { res, tables, nouvelles } = await ecritureAdmise(() => modifier(contrat.id, { libelle: `TEST Libellé modifié ${suffixe()}`, motif: 'TEST modification avec des lignes' }, comptes.AT.auth), 200, 'modification');
      assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier']);
      assert.deepEqual(trie(Object.keys(res.body)), CLES_LISTE, 'réponse sans lignes (lot K-6b : avec la date de fin d’une location)');
      assert.equal(res.body.dateFinLocation, null, 'hors location, aucune date de fin de location dans la réponse');
      assert.deepEqual([trie(Object.keys(nouvelles[0].avant)), trie(Object.keys(nouvelles[0].apres))], [CLES_CONTRAT, CLES_CONTRAT], 'avant et après sans lignes');
      assert.deepEqual(json(await ligneEnBase(ligne.id)), avant, 'ligne inchangée');
    });
    // Audit des montants de #712 (C1) : un prix annuel est relu tel quel par chaque lecture (fiche, journal, réponse de la
    // clôture), par chaque compte admis, avant et après chaque changement de périodicité du contrat (paramètre du contrat
    // modifié entre deux actions, réponse 12 « A ») ; une modification du contrat qui envoie des lignes est refusée, 400
    // « Les lignes d’un contrat récurrent s’ajoutent et se clôturent par leurs propres actions, avec un motif. », avant le
    // motif et sans rien écrire (N6 du même audit : seul l'ajout motivé ajoute une ligne). Écarte : une fiche qui rendrait
    // un prix annuel converti par mois
    // (1 234,56 / 12 = 102,88), par période de facturation (trimestrielle : 308,64 ; semestrielle : 617,28), ou une ligne
    // annuelle relue en ligne mensuelle ; un prix mensuel relu par période (45,50 × 3 = 136,50 : option 5 B, écartée) ; une
    // réponse de clôture convertie ; un changement de périodicité qui ré-exprimerait les lignes (le déclencheur le
    // refuserait : 500) ; des lignes écrites ou réécrites par la modification du contrat, ou des lignes ignorées en silence
    // avec la modification des autres champs (200), ou lues après le motif. Les périodicités successives (3,
    // puis 12, 1 et 6) font différer chaque lecture écartée de la saisie au moins une fois (sous 12, la lecture « par
    // période » d'un prix annuel coïncide avec la saisie ; sous 1, celle d'un prix mensuel).
    // Correctif du 05-12-2026 : contrat de maintenance, seul type où une ligne « par an » reste admise (et dont la périodicité
    // change sans remise à indiquer).
    test('prix annuel et prix mensuel relus tels que saisis par la fiche, le journal et la clôture, avant et après chaque changement de périodicité ; une modification du contrat qui envoie des lignes est refusée (400) sans rien écrire', async () => {
      const client = await creerClient('prix annuel relu');
      const contrat = await creerRecurrent(client.id, { type: 'MAINTENANCE' });
      assert.equal(contrat.periodiciteFacturationMois, 3, 'contrat trimestriel au départ');
      const annuelle = await nouvelleLigne(contrat.id, { quantite: '2,125', prixUnitaireHt: '1234,56', periodePrix: 'AN', tauxTva: '5,5' });
      const mensuelle = await nouvelleLigne(contrat.id, { quantite: '3', prixUnitaireHt: '45,50', periodePrix: 'MOIS', tauxTva: '20' });
      const attendus = [
        [annuelle.id, { quantite: 2.125, prixUnitaireHt: 1234.56, periodePrix: 'AN', tauxTva: 5.5 }, { quantite: '2.125', prix: '1234.56', tva: '5.50', base: 'AN' }],
        [mensuelle.id, { quantite: 3, prixUnitaireHt: 45.5, periodePrix: 'MOIS', tauxTva: 20 }, { quantite: '3.000', prix: '45.50', tva: '20.00', base: 'MOIS' }],
      ];
      const montants = (l) => ({ quantite: l.quantite, prixUnitaireHt: l.prixUnitaireHt, periodePrix: l.periodePrix, tauxTva: l.tauxTva });
      const verifier = async (quoi) => {
        for (const [compte, auth] of ADMIS()) {
          const fiche = await ok(appeler('get', `/contrats-recurrents/${contrat.id}`, undefined, auth));
          for (const [id, api] of attendus) {
            assert.deepEqual(montants(fiche.lignes.find((l) => l.id === id)), api, `${quoi}, ${compte} : ligne ${api.periodePrix} relue par la fiche telle que saisie`);
          }
        }
        for (const [id, , base] of attendus) assert.deepEqual(await decimauxEnBase(id), base, `${quoi} : décimaux exacts en base`);
      };
      await verifier('après les ajouts');
      const journal = await ok(appeler('get', `/contrats-recurrents/${contrat.id}/journal-saisies`, undefined, comptes.AT.auth));
      for (const [id, api] of attendus) {
        const entree = journal.find((e) => e.action === 'AJOUT_LIGNE' && e.apres.id === id);
        assert.deepEqual(montants(entree.apres), api, `journal : ligne ${api.periodePrix} telle que saisie`);
      }
      for (const periodicite of [12, 1, 6]) {
        const modifie = await ok(modifier(contrat.id, { periodiciteFacturationMois: periodicite, motif: `TEST périodicité ${periodicite} avec des lignes` }));
        assert.equal(modifie.periodiciteFacturationMois, periodicite);
        await verifier(`périodicité ${periodicite}`);
      }
      // Modification qui envoie des lignes (N6 de l'audit des montants de #712) : refusée 400, au message exact, avant le
      // motif (même sans motif, même avec une liste vide ou nulle), sans rien écrire (empreinte de toute la base : ni ligne,
      // ni libellé, ni entrée).
      const avant = json(await prisma.contratRecurrentLigne.findMany({ where: { contratRecurrentId: contrat.id }, orderBy: { ordre: 'asc' } }));
      for (const [quoi, corps] of [
        ['libellé, une ligne et motif', { libelle: `TEST Libellé avec lignes ${suffixe()}`, lignes: [corpsLigne({ prixUnitaireHt: '999' })], motif: 'TEST modification envoyant des lignes' }],
        ['lignes seules, sans motif', { lignes: [corpsLigne()] }],
        ['liste vide et périodicité', { periodiciteFacturationMois: 12, lignes: [], motif: 'TEST modification avec une liste vide' }],
        ['lignes nulles et terme', { terme: 'ECHU', lignes: null, motif: 'TEST modification avec des lignes nulles' }],
      ]) await sansEcriture(() => modifier(contrat.id, corps), 400, REFUS.lignesParModification, `modification envoyant des lignes : ${quoi}`);
      assert.deepEqual(json(await prisma.contratRecurrentLigne.findMany({ where: { contratRecurrentId: contrat.id }, orderBy: { ordre: 'asc' } })), avant, 'aucune ligne écrite ni changée par la modification du contrat');
      // Clôture de chaque ligne : la réponse rend la ligne telle que saisie.
      for (const [id, api] of attendus) {
        const close = await ok(cloturerLigne(contrat.id, id, { dateFin: '31-12-2027', motif: `TEST clôture de la ligne ${api.periodePrix}` }));
        assert.deepEqual(montants(close), api, `clôture : ligne ${api.periodePrix} rendue telle que saisie`);
      }
      await verifier('après les clôtures');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Exposition (réponse 10 « A » : le technicien jamais ; cadrage, « Droits » : aucune route lue par le technicien
    // n'expose les prix). Reprise du contrôle d'exposition de K-1a-1.
    // ------------------------------------------------------------------------------------------------------------------

    // Parcourt une réponse JSON : aucune clé « periodePrix » (propre aux lignes) ; aucun texte qui contienne la désignation,
    // l'identifiant de la ligne ou son prix (point ou virgule) ; aucun nombre égal à son prix ou à sa quantité.
    const sansLigne = (valeur, temoins, chemin, ecarts) => {
      if (Array.isArray(valeur)) { valeur.forEach((v, i) => sansLigne(v, temoins, `${chemin}[${i}]`, ecarts)); return; }
      if (valeur && typeof valeur === 'object') {
        for (const [k, v] of Object.entries(valeur)) {
          if (k === 'periodePrix') ecarts.push(`${chemin}.${k}`);
          sansLigne(v, temoins, `${chemin}.${k}`, ecarts);
        }
        return;
      }
      if (typeof valeur === 'number' && temoins.nombres.includes(valeur)) ecarts.push(`${chemin} : ${valeur}`);
      if (typeof valeur === 'string') for (const texte of temoins.textes) if (valeur.includes(texte)) ecarts.push(`${chemin} : « ${texte} »`);
    };
    // Écarte : un include des lignes (ou de leurs prix) dans les lectures d'une intervention, d'une visite, du planning ou
    // d'un contrat de maintenance, pour le technicien affecté comme pour l'administration et l'assistante technique.
    test('les lectures des interventions, de « Ma journée », des coûts et du planning par le technicien affecté, et celles des contrats de maintenance et des visites par l’administration et l’assistante technique, ne rendent jamais une ligne de prix du contrat récurrent rattaché', async () => {
      const client = await creerClient('exposition');
      const maintenance = await creerMaintenance(client.id, 'exposition', { dateDebut: '01-03-2099' });
      const contrat = await creerRecurrent(client.id, { type: 'MAINTENANCE' });
      const designation = `TEST Ligne à ne pas exposer ${suffixe()}`;
      const ligne = await ok(ajouterLigne(contrat.id, corpsLigne({ designation, quantite: '4,321', prixUnitaireHt: '7531,86', periodePrix: 'AN', tauxTva: '10' })), 201);
      await ok(rattacher(contrat.id, maintenance.id, 'TEST rattachement avant les lectures'));
      const visite = await ok(appeler('post', `/contrats-maintenance/${maintenance.id}/generer-intervention`, {}), 201);
      const fiche = await prisma.intervenant.create({ data: { nom: `TEST Fiche du technicien K-1a-2 ${suffixe()}`, role: 'Technicien', tauxHoraireCharge: '40', userId: comptes.TECH.id } });
      const jour = jourCivilEntreprise(new Date(), FUSEAU).split('-').reverse().join('-');
      await ok(appeler('put', `/interventions/${visite.id}/planning`, { dateDebut: jour, creneau: 'JOURNEE', intervenantIds: [fiche.id] }));
      // La quantité n'est cherchée qu'en nombre : « 4.321 » se lit aussi dans un horodatage (…:34.321Z).
      const temoins = { textes: [designation, ligne.id, '7531.86', '7531,86'], nombres: [7531.86, 4.321] };
      const lectures = [
        ['TECH', comptes.TECH.auth, '/interventions'], ['TECH', comptes.TECH.auth, `/interventions/${visite.id}`], ['TECH', comptes.TECH.auth, `/interventions/journee?jour=${jour}`],
        ['TECH', comptes.TECH.auth, `/interventions/${visite.id}/couts`], ['TECH', comptes.TECH.auth, `/planning/events?start=${jour}&end=${jour}`],
      ];
      for (const [compte, auth] of [['AD', comptes.AD.auth], ['AT', comptes.AT.auth]]) {
        lectures.push(
          [compte, auth, '/contrats-maintenance'], [compte, auth, `/contrats-maintenance/${maintenance.id}/journal-saisies`], [compte, auth, `/contrats-maintenance/${maintenance.id}/envois`],
          [compte, auth, '/interventions'], [compte, auth, `/interventions/${visite.id}`], [compte, auth, `/interventions/${visite.id}/journal-saisies`],
          [compte, auth, '/planning/interventions-a-planifier'], [compte, auth, `/planning/events?start=${jour}&end=${jour}`],
        );
      }
      lectures.push(['AD', comptes.AD.auth, `/contrats-maintenance/${maintenance.id}/marge`]);
      for (const [compte, auth, chemin] of lectures) {
        const res = await appeler('get', chemin, undefined, auth);
        assert.equal(res.status, 200, `${compte} GET ${chemin} : ${res.status} ${JSON.stringify(res.body).slice(0, 200)}`);
        const ecarts = [];
        sansLigne(res.body, temoins, `${compte} GET ${chemin}`, ecarts);
        assert.deepEqual(ecarts, [], `${compte} GET ${chemin} : ligne de prix exposée`);
      }
      // Témoin : la fiche du contrat récurrent, lue par l'administration, porte bien la ligne et son prix.
      const ecartsFiche = [];
      sansLigne(await ok(appeler('get', `/contrats-recurrents/${contrat.id}`)), temoins, 'fiche', ecartsFiche);
      assert.ok(ecartsFiche.length >= 3, `le témoin voit la ligne dans la fiche : ${ecartsFiche.join(' ; ')}`);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Base (consigne, « Base ») : contraintes, index, clé étrangère et déclencheurs, en SQL direct, chacun nommé.
    // ------------------------------------------------------------------------------------------------------------------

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
    const insererLigne = (contratId, valeurs = {}) => {
      const ligne = {
        id: randomUUID(), contratRecurrentId: contratId, ordre: 50, designation: 'TEST Ligne SQL', nature: 'PRESTATION', quantite: '1.000', prixUnitaireHt: '10.00',
        periodePrix: 'MOIS', tauxTva: '20', unite: null, reference: null, catalogueFamille: null, catalogueId: null, dateDebut: '2027-02-01T00:00:00.000Z', dateFin: null,
        createdById: secours.id, ...valeurs,
      };
      const colonnes = Object.keys(ligne);
      return [`INSERT INTO "ContratRecurrentLigne" (${colonnes.map((c) => `"${c}"`).join(', ')}) VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')})`, colonnes.map((c) => ligne[c])];
    };

    // Écarte : une contrainte absente ou mal bornée (nature, base du prix ou TVA hors liste, quantité nulle, prix négatif,
    // désignation ou unité non rognée, vide ou trop longue, copie du catalogue à moitié, date avec une heure, fin avant la
    // veille du début), qui laisserait une écriture hors de l'API contourner les règles ; une contrainte trop stricte qui
    // refuserait une ligne valide (prix nul, TVA à 0 %, 5,5 %, 10 % ou 20 %, fin la veille du début, 500 caractères accentués).
    // Correctif du 05-12-2026 : contrat de maintenance, pour que la ligne « par an » valide ne soit pas refusée par le
    // déclencheur (une ligne d'abonnement n'a qu'un prix par mois, éprouvé par contrats-recurrents-remises.test.mjs).
    test('base : chaque CHECK de ContratRecurrentLigne refuse sa valeur interdite, sous son nom (ordre, nature, base du prix, TVA, quantité, prix, désignation, unité, catalogue, dates), et admet les lignes valides ; colonnes bornées (débordement)', async () => {
      const client = await creerClient('SQL');
      const contrat = await creerRecurrent(client.id, { type: 'MAINTENANCE' });
      const cas = [
        ['ContratRecurrentLigne_ordre_check', { ordre: -1 }],
        ['ContratRecurrentLigne_nature_check', { nature: 'MAIN_OEUVRE' }], ['ContratRecurrentLigne_nature_check', { nature: 'prestation' }],
        ['ContratRecurrentLigne_periodePrix_check', { periodePrix: 'MENSUEL' }], ['ContratRecurrentLigne_periodePrix_check', { periodePrix: 'mois' }], ['ContratRecurrentLigne_periodePrix_check', { periodePrix: 'ANNUEL' }],
        ['ContratRecurrentLigne_tauxTva_check', { tauxTva: '19.6' }], ['ContratRecurrentLigne_tauxTva_check', { tauxTva: '7' }], ['ContratRecurrentLigne_tauxTva_check', { tauxTva: '5.55' }],
        // Audit des montants de #712 (C1) : taux appliqués en France hors des quatre décidés (2,1 % ; 8,5 % des DOM), et base du
        // prix par période de facturation (option 5 B, écartée par la réponse 5 bis « A »).
        ['ContratRecurrentLigne_tauxTva_check', { tauxTva: '2.1' }], ['ContratRecurrentLigne_tauxTva_check', { tauxTva: '8.5' }],
        ['ContratRecurrentLigne_periodePrix_check', { periodePrix: 'TRIMESTRE' }], ['ContratRecurrentLigne_periodePrix_check', { periodePrix: 'SEMESTRE' }],
        ['ContratRecurrentLigne_quantite_check', { quantite: '0' }], ['ContratRecurrentLigne_quantite_check', { quantite: '-1' }],
        ['ContratRecurrentLigne_prix_check', { prixUnitaireHt: '-0.01' }],
        ['ContratRecurrentLigne_designation_check', { designation: '' }], ['ContratRecurrentLigne_designation_check', { designation: ' TEST non rogné' }], ['ContratRecurrentLigne_designation_check', { designation: 'x'.repeat(501) }],
        ['ContratRecurrentLigne_unite_check', { unite: '' }], ['ContratRecurrentLigne_unite_check', { unite: ' h' }], ['ContratRecurrentLigne_unite_check', { unite: 'x'.repeat(41) }],
        ['ContratRecurrentLigne_catalogue_check', { catalogueFamille: 'prestations' }], ['ContratRecurrentLigne_catalogue_check', { catalogueId: randomUUID() }],
        ['ContratRecurrentLigne_catalogue_check', { catalogueFamille: 'mains-oeuvre', catalogueId: randomUUID() }],
        ['ContratRecurrentLigne_dates_check', { dateDebut: '2027-02-01T10:00:00.000Z' }], ['ContratRecurrentLigne_dates_check', { dateFin: '2027-02-28T00:00:01.000Z' }],
        ['ContratRecurrentLigne_dates_check', { dateFin: '2027-01-30T00:00:00.000Z' }],
      ];
      // Écarts relevés cas par cas, puis comparés ensemble : chaque contrainte trop large est nommée.
      const ecarts = [];
      for (const [contrainte, valeurs] of cas) {
        const erreur = await essai(...insererLigne(contrat.id, valeurs));
        if (erreur?.code !== '23514' || erreur?.contrainte !== contrainte) ecarts.push(`${contrainte} ${JSON.stringify(valeurs).slice(0, 80)} : ${erreur ? `${erreur.code} ${erreur.contrainte} ${erreur.message}` : 'ligne admise'}`);
      }
      assert.deepEqual(ecarts, [], 'chaque valeur interdite est refusée par sa contrainte');
      for (const valeurs of [{}, { prixUnitaireHt: '0' }, { tauxTva: '0' }, { tauxTva: '5.5' }, { tauxTva: '10' }, { nature: 'ARTICLE', periodePrix: 'AN' }, { quantite: '0.001' },
        { designation: 'é'.repeat(500), unite: 'é'.repeat(40) }, { dateFin: '2027-01-31T00:00:00.000Z' }, { dateFin: '2027-02-01T00:00:00.000Z' },
        { catalogueFamille: 'equipements', catalogueId: randomUUID(), reference: 'TEST-REF' }, { quantite: '999999999.999', prixUnitaireHt: '9999999999.99' }]) {
        assert.equal(await essai(...insererLigne(contrat.id, valeurs)), null, `ligne valide ${JSON.stringify(valeurs).slice(0, 80)}`);
      }
      for (const valeurs of [{ quantite: '1000000000' }, { prixUnitaireHt: '10000000000' }, { tauxTva: '1000' }]) {
        const erreur = await essai(...insererLigne(contrat.id, valeurs));
        assert.equal(erreur?.code, '22003', `débordement de colonne ${JSON.stringify(valeurs)} : ${erreur?.message}`);
      }
    });

    // Écarte : un déclencheur absent ou trop large : ligne écrite sur un contrat terminé ou annulé, ou commençant avant le
    // contrat ; ligne réécrite (chaque colonne autre que la date de fin, la désignation et l'unité) ; date de fin posée deux
    // fois, retirée, ou posée en même temps qu'une autre colonne ; date de fin posée sur la ligne d'un contrat annulé ; texte
    // d'une ligne corrigé sur un contrat annulé ; et un déclencheur trop strict : début le jour du contrat refusé, date de fin à
    // la veille refusée (l'avant-veille l'est par le CHECK), désignation ou unité seules refusées sur une ligne ouverte ou close.
    // Lot R-1168-1 (cadrage v2, #1146 c. 8295463027, point 3 ; C2 du contrôle de cohérence ; réponse de Nelson du 02-01-2027,
    // « Corriger le seul texte de la ligne ») : inversion voulue. Avant le lot, la désignation et l'unité étaient refusées sur une
    // ligne ouverte, et la désignation sur une ligne close ; elles sont désormais admises seules, et les messages nomment
    // l'exception. Les mises à jour mixtes, colonne par colonne, et le contrat terminé sont éprouvés par
    // contrats-recurrents-texte-ligne.test.mjs.
    test('base : déclencheur ligne_contrat_recurrent_figee — insertion sur un contrat non actif ou avant son début refusée ; chaque colonne autre que la date de fin, la désignation et l’unité figée ; désignation et unité seules corrigées sur une ligne ouverte ou close ; date de fin posée une seule fois (veille admise, avant-veille refusée par le CHECK) ; rien sur la ligne d’un contrat annulé', async () => {
      const client = await creerClient('déclencheur des lignes');
      const actif = await creerRecurrent(client.id);
      const termine = await creerRecurrent(client.id);
      await ok(changerStatut(termine.id, { statut: 'TERMINE', motif: 'TEST clôture pour le déclencheur' }));
      const annule = await creerRecurrent(client.id);
      const ligneAnnulee = await nouvelleLigne(annule.id);
      await ok(changerStatut(annule.id, { statut: 'ANNULE', motif: 'TEST annulation pour le déclencheur' }));
      // Messages exacts du déclencheur (apostrophe droite, texte SQL) : l'insertion garde le sien ; une mise à jour hors du texte
      // d'une ligne d'un contrat qui n'est pas actif nomme l'exception ; le texte seul d'un contrat annulé a le sien.
      const pasActif = /^Ligne de contrat récurrent : le contrat n'est pas actif\.$/;
      const pasActifMiseAJour = 'Ligne de contrat récurrent : le contrat n\'est pas actif ; seules la désignation et l\'unité d\'une ligne se corrigent.';
      const annuleTexte = 'Ligne de contrat récurrent : le contrat est annulé ; ses lignes ne se modifient plus.';
      for (const [quoi, id] of [['terminé', termine.id], ['annulé', annule.id]]) {
        const erreur = await essai(...insererLigne(id));
        assert.ok(erreur?.code === 'P0001' && pasActif.test(erreur.message), `insertion sur un contrat ${quoi} : ${JSON.stringify(erreur)}`);
      }
      const inexistant = await essai(...insererLigne(randomUUID()));
      assert.ok(inexistant && ['P0001', '23503'].includes(inexistant.code), `insertion sur un contrat inexistant : ${JSON.stringify(inexistant)}`);
      const avantContrat = await essai(...insererLigne(actif.id, { dateDebut: '2027-01-14T00:00:00.000Z' }));
      assert.ok(avantContrat?.code === 'P0001' && /Ligne de contrat récurrent : elle ne commence pas avant le contrat\./.test(avantContrat.message), `début la veille du contrat : ${JSON.stringify(avantContrat)}`);
      assert.equal(await essai(...insererLigne(actif.id, { dateDebut: '2027-01-15T00:00:00.000Z' })), null, 'début le jour du contrat admis');
      // Ligne ouverte : chaque autre colonne que la date de fin, la désignation et l'unité figée.
      const ligne = await nouvelleLigne(actif.id, { dateDebut: '01-03-2027' });
      const reecrite = 'Ligne de contrat récurrent : elle ne se réécrit pas ; seule sa date de fin se pose, une fois, et seules sa désignation et son unité se corrigent.';
      const autre = await creerRecurrent(client.id);
      for (const [colonne, valeur] of [
        ['id', randomUUID()], ['contratRecurrentId', autre.id], ['ordre', 9], ['nature', 'ARTICLE'], ['quantite', '3'],
        ['prixUnitaireHt', '1.00'], ['periodePrix', 'AN'], ['tauxTva', '10'], ['reference', 'TEST-REF'], ['catalogueFamille', 'articles'], ['catalogueId', randomUUID()],
        ['dateDebut', '2027-04-01T00:00:00.000Z'], ['createdById', comptes.AD.id], ['createdAt', '2020-01-01T00:00:00.000Z'],
      ]) {
        const ensemble = colonne === 'catalogueFamille' ? `"catalogueFamille" = $2, "catalogueId" = '${randomUUID()}'` : `"${colonne}" = $2`;
        const erreur = await essai(`UPDATE "ContratRecurrentLigne" SET ${ensemble} WHERE "id" = $1`, [ligne.id, valeur]);
        assert.ok(erreur?.code === 'P0001' && erreur.message === reecrite, `${colonne} : ${JSON.stringify(erreur)}`);
      }
      // Inversion voulue (R-1168-1) : la désignation et l'unité seules, ou ensemble, se corrigent sur une ligne ouverte.
      for (const [quoi, requete] of [['désignation', `"designation" = 'TEST Désignation corrigée'`], ['unité', `"unite" = 'jour'`], ['désignation et unité', `"designation" = 'TEST Désignation corrigée', "unite" = 'jour'`]]) {
        assert.equal(await essai(`UPDATE "ContratRecurrentLigne" SET ${requete} WHERE "id" = $1`, [ligne.id]), null, `ligne ouverte, ${quoi} seule admise`);
      }
      const ensemble = await essai(`UPDATE "ContratRecurrentLigne" SET "dateFin" = '2027-03-31', "prixUnitaireHt" = 1 WHERE "id" = $1`, [ligne.id]);
      assert.ok(ensemble?.code === 'P0001' && ensemble.message === reecrite, `date de fin et prix ensemble : ${JSON.stringify(ensemble)}`);
      assert.equal(await essai(`UPDATE "ContratRecurrentLigne" SET "dateFin" = '2027-02-28' WHERE "id" = $1`, [ligne.id]), null, 'date de fin à la veille du début admise');
      const avantVeille = await essai(`UPDATE "ContratRecurrentLigne" SET "dateFin" = '2027-02-27' WHERE "id" = $1`, [ligne.id]);
      assert.deepEqual([avantVeille?.code, avantVeille?.contrainte], ['23514', 'ContratRecurrentLigne_dates_check'], `avant-veille : ${avantVeille?.message}`);
      // Ligne close : sa date de fin ne change plus ; seuls sa désignation et son unité se corrigent (inversion voulue, R-1168-1).
      await fermerLigne(actif.id, ligne.id, '31-03-2027');
      const close = 'Ligne de contrat récurrent déjà clôturée : seules sa désignation et son unité se corrigent.';
      for (const [quoi, requete] of [['seconde date de fin', `"dateFin" = '2027-04-30'`], ['date de fin retirée', '"dateFin" = NULL']]) {
        const erreur = await essai(`UPDATE "ContratRecurrentLigne" SET ${requete} WHERE "id" = $1`, [ligne.id]);
        assert.ok(erreur?.code === 'P0001' && erreur.message === close, `ligne close, ${quoi} : ${JSON.stringify(erreur)}`);
      }
      for (const [quoi, requete] of [['désignation', `"designation" = 'TEST Réécrite'`], ['unité', `"unite" = 'jour'`]]) {
        assert.equal(await essai(`UPDATE "ContratRecurrentLigne" SET ${requete} WHERE "id" = $1`, [ligne.id]), null, `ligne close, ${quoi} seule admise`);
      }
      // Ligne ouverte d'un contrat annulé : sa date de fin ne se pose plus, et son texte ne se corrige pas.
      const surAnnule = await essai(`UPDATE "ContratRecurrentLigne" SET "dateFin" = '2027-12-31' WHERE "id" = $1`, [ligneAnnulee.id]);
      assert.ok(surAnnule?.code === 'P0001' && surAnnule.message === pasActifMiseAJour, `ligne d’un contrat annulé : ${JSON.stringify(surAnnule)}`);
      const texteSurAnnule = await essai(`UPDATE "ContratRecurrentLigne" SET "designation" = 'TEST Réécrite' WHERE "id" = $1`, [ligneAnnulee.id]);
      assert.ok(texteSurAnnule?.code === 'P0001' && texteSurAnnule.message === annuleTexte, `désignation d’une ligne d’un contrat annulé : ${JSON.stringify(texteSurAnnule)}`);
    });

    // Écarte : deux lignes de même ordre dans un contrat (index unique absent) ; un ordre unique pour toute la table ; la
    // suppression d'un contrat qui a des lignes (cascade qui effacerait les prix) ; un contrat clôturé en base avec une
    // ligne ouverte ; un déclencheur du contrat qui refuserait l'annulation avec des lignes ouvertes, la clôture quand
    // toutes les lignes sont closes (même sans effet), ou un libellé ; la clôture d'un contrat sans ligne (cas de K-1a-1).
    test('base : un seul ordre par contrat (ContratRecurrentLigne_contratRecurrentId_ordre_key), suppression d’un contrat aux lignes restreinte (ContratRecurrentLigne_contratRecurrentId_fkey) ; figer_contrat_recurrent remplacé : TERMINE refusé en base avec une ligne ouverte, admis lignes closes, ANNULE et libellé admis', async () => {
      const client = await creerClient('index et contrat');
      const contrat = await creerRecurrent(client.id);
      const autre = await creerRecurrent(client.id);
      const ligne = await nouvelleLigne(contrat.id);
      let erreur = await essai(...insererLigne(contrat.id, { ordre: ligne.ordre }));
      assert.deepEqual([erreur?.code, erreur?.contrainte], ['23505', 'ContratRecurrentLigne_contratRecurrentId_ordre_key'], `même ordre dans le contrat : ${erreur?.message}`);
      assert.equal(await essai(...insererLigne(autre.id, { ordre: ligne.ordre })), null, 'même ordre dans un autre contrat admis');
      erreur = await essai('DELETE FROM "ContratRecurrent" WHERE "id" = $1', [contrat.id]);
      assert.deepEqual([erreur?.code, erreur?.contrainte], ['23503', 'ContratRecurrentLigne_contratRecurrentId_fkey'], `suppression d’un contrat aux lignes : ${erreur?.message}`);
      const clotureRefusee = /Contrat récurrent : clôturez d'abord ses lignes\./;
      erreur = await essai(`UPDATE "ContratRecurrent" SET "statut" = 'TERMINE' WHERE "id" = $1`, [contrat.id]);
      assert.ok(erreur?.code === 'P0001' && clotureRefusee.test(erreur.message), `TERMINE avec une ligne ouverte : ${JSON.stringify(erreur)}`);
      assert.equal(await essai(`UPDATE "ContratRecurrent" SET "statut" = 'ANNULE' WHERE "id" = $1`, [contrat.id]), null, 'ANNULE avec une ligne ouverte admis');
      assert.equal(await essai(`UPDATE "ContratRecurrent" SET "libelle" = 'TEST Libellé changé en base' WHERE "id" = $1`, [contrat.id]), null, 'libellé modifiable avec une ligne ouverte');
      assert.equal(await essai(`UPDATE "ContratRecurrent" SET "statut" = 'TERMINE' WHERE "id" = $1`, [autre.id]), null, 'TERMINE sans ligne admis');
      await fermerLigne(contrat.id, ligne.id, '31-01-2027');
      const seconde = await nouvelleLigne(contrat.id, { dateDebut: '01-04-2027' });
      erreur = await essai(`UPDATE "ContratRecurrent" SET "statut" = 'TERMINE' WHERE "id" = $1`, [contrat.id]);
      assert.ok(erreur?.code === 'P0001' && clotureRefusee.test(erreur.message), `TERMINE avec une seconde ligne ouverte : ${JSON.stringify(erreur)}`);
      await fermerLigne(contrat.id, seconde.id, '30-06-2027');
      assert.equal(await essai(`UPDATE "ContratRecurrent" SET "statut" = 'TERMINE' WHERE "id" = $1`, [contrat.id]), null, 'TERMINE lignes closes (dont une sans effet) admis');
    });
  });
}
