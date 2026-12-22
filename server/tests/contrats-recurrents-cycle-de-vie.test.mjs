// Lot (k), sous-lot K-3a-1 : options du cycle de vie d'un contrat récurrent, côté serveur et base (cadrage K-3, issue #995 ;
// code au commit 270e3d2f de la branche feat/k3a1-options-cycle-de-vie, depuis main 269eb17).
//
// Décisions appliquées, mot pour mot (réponses de Nelson du 22-12-2026 aux cartes de K-3, consignées dans l'issue #995) :
//  - 20:51:48 UTC, « Quel préavis de résiliation Iris doit-il proposer sur un contrat récurrent ? » : « Saisi sur chaque
//    contrat » (effet affiché : « aucune valeur proposée ; un seul préavis pour le client et la société ») ;
//  - 21:00:20 UTC, « Quelles durées de reconduction tacite Iris doit-il accepter sur un contrat ? » : « De 12 à 60 mois »
//    (conséquence affichée : « Mêmes bornes que l'engagement, sans durée indéterminée ; figée après la première facture. ») ;
//  - 20:58:13 UTC, « Noter sur chaque contrat si le client relève du droit de la consommation ? » : « Oui, association
//    proposée » (« Imposé pour un particulier, proposé pour une association, au choix pour une autre personne morale. ») ;
//  - réponse de Nelson du 28-11-2026 à la question 12, « A » : options modifiables avec un motif tant qu'aucune facture n'est
//    émise, puis figées (déclencheur contrat_recurrent_facture, repris par la migration du lot) ;
//  - NK-04 du 28-11-2026, « Valeurs non decidees : pas de valeurs par defaut » : aucune valeur posée à la place d'une saisie.
// Règles de l'API prises dans la demande de rédaction des tests de Claude Code (lot K-3a-1) : préavis exigé à la création
// (absent, null ou vide : 400), entier de 0 à `Parametres.engagementMaxMois` ; durée de reconduction exigée avec une
// reconduction tacite, entre `engagementMinMois` et `engagementMaxMois`, refusée non nulle sans elle ; régime lu après la
// recherche du client (404 d'abord) : particulier, clé absente → oui, « non » refusé ; association, clé absente → oui, « non »
// admis ; autres types, clé absente → 400 ; valeur non booléenne (null compris) → 400 pour tous ; en modification, les trois
// clés sont modifiables, la durée suit la reconduction résultante, une demande identique répond 409 « Le contrat est
// inchangé. » ; contrats d'avant le lot : les trois colonnes vides.
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, chaque refus sans
// aucune écriture (empreinte de toute la base) :
//  - modèle : trois colonnes facultatives, sans valeur par défaut ; un contrat écrit sans elles (comme avant le lot) les rend
//    null et se modifie sans qu'on les exige, sauf la durée quand la reconduction devient tacite ;
//  - création : chaque refus et chaque cas admis du préavis (bornes 0 et maximum, paramètre resserré), de la durée de
//    reconduction (bornes minimum et maximum, paramètres resserrés, distincte de l'engagement), du régime selon chacun des six
//    types de client, ordre 404 du client avant le régime ; chaque compte admis, journal CREATION ; refus des autres comptes, sans
//    session et d'une clé d'intégration ;
//  - modification : chaque règle des trois options, journal MODIFICATION (avant, après, motif), 409 inchangé, motif exigé ;
//  - copie figée : le régime du contrat n'est pas réécrit quand le type du client change ; un préavis en place n'est pas
//    revérifié quand les bornes changent, il l'est s'il est renvoyé ;
//  - gel : après une facture d'échéance (brouillon), PATCH refusé (409) pour chaque option et écriture directe refusée par la
//    base sur chacune des trois colonnes ; levé par l'abandon du brouillon ; rétabli par une facture émise ;
//  - base : les deux CHECK de la migration, nommés, cas refusés et admis.
// Aucun montant : ces options ne changent aucun prix ni aucune échéance dans ce sous-lot (K-3a-2 bornera la facturation).
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, aides/base-modele.mjs, par le banc
// d'aides/facture-echeance.mjs, qui fournit aussi la facture d'une échéance) ; sans TEST_DATABASE_URL, il s'annonce ignoré :
// un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS as REFUS_BANC, banc } from './aides/facture-echeance.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot K-3a-1 : options du cycle de vie d’un contrat récurrent — préavis, durée de chaque reconduction, régime du client (réponses de Nelson du 22-12-2026)';

// Messages exacts (apostrophe typographique), relevés dans le code du lot (contratsRecurrents/metier.ts et la migration).
const REFUS = {
  preavisExige: 'Indiquez le préavis de résiliation, en mois entiers (0 pour aucun préavis).',
  preavisBornes: (max) => `Le préavis de résiliation doit être un nombre entier de mois entre 0 (aucun préavis) et ${max}.`,
  dureeExigee: 'Avec une reconduction tacite, indiquez la durée de chaque reconduction, en mois.',
  dureeBornes: (min, max) => `La durée de chaque reconduction doit être un nombre entier de mois entre ${min} et ${max}.`,
  dureeSansReconduction: 'Sans reconduction tacite, le contrat n’a pas de durée de reconduction.',
  regimeExige: 'Indiquez si le client relève du droit de la consommation (consommateur ou non-professionnel) : oui ou non.',
  regimeParticulier: 'Un client particulier relève toujours du droit de la consommation.',
  reconductionExigee: 'Avec un engagement, choisissez la reconduction tacite : oui ou non.',
  reconductionSansEngagement: 'Un contrat sans engagement court jusqu’à sa résiliation : il n’a pas de reconduction tacite.',
  inchange: 'Le contrat est inchangé.',
  motif: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.',
  client: 'Client introuvable.',
  garde: REFUS_BANC.garde,
  authentification: REFUS_BANC.authentification,
  session: REFUS_BANC.session,
  contratFacture: REFUS_BANC.contratFacture,
  // Déclencheur contrat_recurrent_facture (migration 20261222210000_options_cycle_de_vie_contrat), apostrophe droite du SQL.
  base: 'Contrat récurrent : il a une facture d\'échéance ; il ne se modifie plus.',
};
const TYPES_CLIENT = ['B2B_FRANCE', 'B2B_UE', 'B2B_HORS_UE', 'PARTICULIER', 'ENTITE_PUBLIQUE', 'ASSOCIATION'];
const OPTIONS = ['preavisMois', 'dureeReconductionMois', 'regimeConsommateur'];
const sans = (objet, cles) => Object.fromEntries(Object.entries(objet).filter(([cle]) => !cles.includes(cle)));
const choisir = (objet, cles) => Object.fromEntries(cles.map((cle) => [cle, objet[cle]]));

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k3a1');
    const auteur = (code) => (code === 'SA' ? b.secours : b.comptes[code]);
    const ADMIS = [...ADMINISTRATION, ...ASSISTANTES];
    const MOTIF = 'TEST motif K-3a-1';
    // Un client de chaque type (aucun SIREN : il n'est pas exigé à la création d'un client).
    const clients = {};
    before(async () => {
      for (const typeClient of TYPES_CLIENT) {
        clients[typeClient] = await b.ok(b.appeler('post', '/clients', { raisonSociale: `TEST K-3a-1 client ${typeClient} ${b.suffixe()}`, typeClient }), 201);
        assert.equal(clients[typeClient].typeClient, typeClient, `client ${typeClient}`);
      }
    });

    // --- Appels ---
    // Corps valide : abonnement mensuel à échoir du 01-01-2025, engagé 24 mois avec reconduction tacite de 36 mois (distincte de
    // l'engagement : une copie de l'engagement se voit), préavis de 2 mois, client B2B France du banc, régime « non ».
    const corps = (extra = {}) => ({
      clientId: b.client.id, type: 'ABONNEMENT', libelle: `TEST Contrat K-3a-1 ${b.suffixe()}`, dateDebut: '01-01-2025',
      periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: 24, reconductionTacite: true, dureeReconductionMois: 36,
      preavisMois: 2, regimeConsommateur: false, tauxRemise: null, ...extra,
    });
    const creer = (c, auth = b.par('SA')) => b.appeler('post', '/contrats-recurrents', c, auth);
    const nouveau = async (extra = {}, auth = b.par('SA')) => b.ok(creer(corps(extra), auth), 201);
    const modifier = (id, c, auth = b.par('SA')) => b.appeler('patch', `/contrats-recurrents/${id}`, c, auth);
    const regler = (c) => b.ok(b.appeler('put', '/parametres', c));
    const fiche = (id, auth = b.par('SA')) => b.ok(b.appeler('get', `/contrats-recurrents/${id}`, undefined, auth));
    // Les trois options et ce qui les commande, relues en base.
    const enBase = async (id) => (await b.sql.query(`SELECT "preavisMois", "dureeReconductionMois", "regimeConsommateur", "dureeEngagementMois", "reconductionTacite"
      FROM "ContratRecurrent" WHERE "id" = $1`, [id])).rows[0];
    const optionsEnBase = async (id) => choisir(await enBase(id), OPTIONS);
    const journal = (id) => b.prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    // Écriture admise : statut, tables changées et entrées nouvelles du journal des contrats.
    const ecriture = async (appel, statut, quoi) => {
      const avant = await b.empreinte();
      const anciennes = new Set((await b.prisma.journalSaisieChantier.findMany({ select: { id: true } })).map((e) => e.id));
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      const tables = tablesChangees(avant, await b.empreinte());
      const nouvelles = (await b.prisma.journalSaisieChantier.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).filter((e) => !anciennes.has(e.id));
      return { res, tables, nouvelles };
    };
    // Modification admise : une seule entrée MODIFICATION, au nom de l'auteur, avec le motif ; avant et après ne diffèrent que des
    // clés attendues (et de la version) ; la réponse est l'après.
    const modificationAdmise = async (id, envoi, attendu, { code = 'SA', quoi = JSON.stringify(envoi) } = {}) => {
      const avant = await enBase(id);
      const { res, tables, nouvelles } = await ecriture(() => modifier(id, { ...envoi, motif: MOTIF }, b.par(code)), 200, quoi);
      assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${quoi} : seuls le contrat et le journal sont écrits`);
      assert.deepEqual(await enBase(id), { ...avant, ...attendu }, `${quoi} : contrat relu en base`);
      assert.equal(nouvelles.length, 1, `${quoi} : une seule entrée`);
      const [e] = nouvelles;
      assert.deepEqual([e.action, e.cible, e.contratRecurrentId, e.auteurId, e.motif], ['MODIFICATION', 'CONTRAT_RECURRENT', id, auteur(code).id, MOTIF], `${quoi} : entrée`);
      const changees = Object.keys(attendu).filter((cle) => avant[cle] !== attendu[cle]);
      assert.deepEqual(choisir(e.avant, changees), choisir(avant, changees), `${quoi} : avant`);
      assert.deepEqual(choisir(e.apres, changees), choisir(attendu, changees), `${quoi} : après`);
      // Hors des options suivies ici, seules les clés envoyées (le libellé, par exemple) et la version peuvent changer.
      const libres = ['updatedAt', ...changees, ...Object.keys(envoi).filter((cle) => !(cle in avant))];
      assert.deepEqual(sans(e.avant, libres), sans(e.apres, libres), `${quoi} : rien d’autre ne change`);
      assert.deepEqual(choisir(res.body, OPTIONS), choisir(e.apres, OPTIONS), `${quoi} : la réponse est l’après`);
      return res.body;
    };
    let cleIntegration = null;
    const cle = async () => {
      if (!cleIntegration) {
        const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
        cleIntegration = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-3a-1 ${b.suffixe()}`, scopes }), 201);
      }
      return b.entete(cleIntegration.apiKey);
    };
    // Contrat écrit en base comme avant le lot : sans les trois colonnes (abonnement trimestriel engagé 24 mois, reconduction
    // tacite), au nom du super administrateur.
    const contratAvantLeLot = async (extra = {}) => {
      const ligne = {
        id: randomUUID(), clientId: b.client.id, type: 'ABONNEMENT', statut: 'ACTIF', libelle: `TEST Contrat d’avant K-3a-1 ${b.suffixe()}`, dateSignature: null,
        dateDebut: '2025-01-01T00:00:00.000Z', periodiciteFacturationMois: 3, terme: 'ECHU', dureeEngagementMois: 24, reconductionTacite: true, tauxAugmentation: '0',
        createdById: b.secours.id, updatedAt: new Date().toISOString(), ...extra,
      };
      const colonnes = Object.keys(ligne);
      await b.sql.query(`INSERT INTO "ContratRecurrent" (${colonnes.map((c) => `"${c}"`).join(', ')}) VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')})`, colonnes.map((c) => ligne[c]));
      return ligne.id;
    };

    // ==================================================================================================================
    // Modèle (migration 20261222210000_options_cycle_de_vie_contrat) et contrats d'avant le lot.
    // ==================================================================================================================

    // Écarte : une migration absente ou annulée ; une colonne obligatoire (les contrats d'avant le lot seraient refusés ou
    // remplis d'une valeur inventée) ; une valeur par défaut en base (NK-04 : aucune valeur proposée) ; un préavis ou une durée
    // décimaux ; un régime textuel ; une fiche ou une liste qui omettrait les options ou les rendrait autrement que null.
    test('modèle : trois colonnes facultatives sans valeur par défaut (préavis et durée de reconduction entiers, régime booléen) ; un contrat écrit comme avant le lot les a vides, et la fiche et la liste les rendent null', async () => {
      const { rows: migration } = await b.sql.query(`SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '20261222210000_options_cycle_de_vie_contrat'`);
      assert.equal(migration.length, 1, 'migration du lot enregistrée');
      assert.ok(migration[0].finished_at && !migration[0].rolled_back_at, 'migration terminée, sans retour arrière');
      const colonnes = (await b.sql.query(`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_name = 'ContratRecurrent' AND column_name IN ('preavisMois', 'dureeReconductionMois', 'regimeConsommateur') ORDER BY column_name`)).rows;
      assert.deepEqual(colonnes, [
        { column_name: 'dureeReconductionMois', data_type: 'integer', is_nullable: 'YES', column_default: null },
        { column_name: 'preavisMois', data_type: 'integer', is_nullable: 'YES', column_default: null },
        { column_name: 'regimeConsommateur', data_type: 'boolean', is_nullable: 'YES', column_default: null },
      ]);
      const id = await contratAvantLeLot();
      assert.deepEqual(await optionsEnBase(id), { preavisMois: null, dureeReconductionMois: null, regimeConsommateur: null }, 'colonnes vides en base');
      for (const code of ADMIS) {
        assert.deepEqual(choisir(await fiche(id, b.par(code)), OPTIONS), { preavisMois: null, dureeReconductionMois: null, regimeConsommateur: null }, `${code} : fiche`);
        const liste = await b.ok(b.appeler('get', '/contrats-recurrents', undefined, b.par(code)));
        assert.deepEqual(choisir(liste.find((c) => c.id === id), OPTIONS), { preavisMois: null, dureeReconductionMois: null, regimeConsommateur: null }, `${code} : liste`);
      }
    });

    // Un contrat d'avant le lot reste modifiable sans qu'on exige ses options vides (rien n'est repris d'office, règle 4), sauf
    // la durée de reconduction quand la reconduction devient tacite. Écarte : une modification du libellé refusée faute de
    // préavis ou de régime ; des options remplies d'office (0, « oui », durée de l'engagement) ; une reconduction rendue tacite
    // sans durée ; un préavis envoyé non relu.
    test('contrat d’avant le lot : libellé modifié sans exiger les options vides (elles restent null) ; préavis et régime renseignés quand ils sont envoyés ; reconduction retirée puis rendue tacite : la durée est alors exigée', async () => {
      const id = await contratAvantLeLot();
      await modificationAdmise(id, { libelle: 'TEST Libellé d’un contrat d’avant le lot' }, {});
      assert.deepEqual(await optionsEnBase(id), { preavisMois: null, dureeReconductionMois: null, regimeConsommateur: null }, 'options toujours vides');
      await modificationAdmise(id, { preavisMois: 3 }, { preavisMois: 3 });
      await modificationAdmise(id, { regimeConsommateur: true }, { regimeConsommateur: true });
      await modificationAdmise(id, { reconductionTacite: false }, { reconductionTacite: false });
      await b.refuse(() => modifier(id, { reconductionTacite: true, motif: MOTIF }), 400, REFUS.dureeExigee, 'reconduction rendue tacite sans durée');
      await modificationAdmise(id, { reconductionTacite: true, dureeReconductionMois: 12 }, { reconductionTacite: true, dureeReconductionMois: 12 });
    });

    // ==================================================================================================================
    // Création : préavis de résiliation (« Saisi sur chaque contrat » ; un seul pour les deux parties).
    // ==================================================================================================================

    // Écarte : un préavis par défaut posé quand il manque (0, 1, 3 mois…) ; une chaîne vide ou de blancs lue comme 0 ; une valeur
    // négative, décimale (2,5 ; « 3.0 » ; « 3,5 »), textuelle ou booléenne acceptée ; une borne haute exclusive (60 refusé) ou
    // absente (61 admis) ; une borne basse à 1 (0, « aucun préavis », refusé) ou prise de l'engagement minimal (12) ; un préavis
    // en chiffres gardé en texte ; un préavis copié de l'engagement.
    test('création : préavis exigé (clé absente, null, vide ou blancs : 400) ; entier de 0 (aucun préavis) à 60 mois, en nombre ou en chiffres ; négatif, décimal, textuel, booléen ou au-delà de 60 refusé (400, bornes dans le message), rien d’écrit', async () => {
      for (const [quoi, c] of [
        ['clé absente', sans(corps(), ['preavisMois'])], ['null', corps({ preavisMois: null })], ['chaîne vide', corps({ preavisMois: '' })], ['blancs', corps({ preavisMois: '   ' })],
      ]) await b.refuse(() => creer(c), 400, REFUS.preavisExige, `préavis ${quoi}`);
      for (const [quoi, valeur] of [
        ['-1', -1], ['« -1 »', '-1'], ['61', 61], ['« 61 »', '61'], ['2,5 en nombre', 2.5], ['« 3.0 »', '3.0'], ['« 3,5 »', '3,5'], ['« trois »', 'trois'],
        ['vrai', true], ['faux', false], ['liste', [3]], ['objet', { mois: 3 }], ['120', 120],
      ]) await b.refuse(() => creer(corps({ preavisMois: valeur })), 400, REFUS.preavisBornes(60), `préavis ${quoi}`);
      for (const [valeur, attendu] of [[0, 0], [60, 60], ['3', 3], [1, 1]]) {
        const contrat = await nouveau({ preavisMois: valeur, dureeEngagementMois: 12, reconductionTacite: false, dureeReconductionMois: null });
        assert.equal(contrat.preavisMois, attendu, `préavis ${JSON.stringify(valeur)} : réponse`);
        assert.equal((await enBase(contrat.id)).preavisMois, attendu, `préavis ${JSON.stringify(valeur)} : en base, entier`);
      }
    });

    // Bornes portées à 18 et 36 mois. Écarte : une borne haute écrite en dur (60 : 37 admis) ; une borne lue au démarrage ; une
    // borne basse prise de l'engagement minimal (0 et 17 refusés sous un minimum de 18).
    test('création : la borne haute du préavis suit le paramètre engagementMaxMois (36 : 36 admis, 37 refusé, message « et 36 ») ; l’engagement minimal ne borne pas le préavis (0 et 17 admis sous un minimum de 18)', async () => {
      try {
        await regler({ engagementMinMois: 18, engagementMaxMois: 36 });
        await b.refuse(() => creer(corps({ preavisMois: 37, dureeReconductionMois: 24 })), 400, REFUS.preavisBornes(36), 'préavis de 37 mois sous un maximum de 36');
        for (const preavis of [36, 0, 17]) {
          const contrat = await nouveau({ preavisMois: preavis, dureeReconductionMois: 24 });
          assert.equal((await enBase(contrat.id)).preavisMois, preavis, `préavis de ${preavis} mois sous des bornes de 18 et 36`);
        }
      } finally {
        await regler({ engagementMinMois: 12, engagementMaxMois: 60 });
      }
    });

    // ==================================================================================================================
    // Création : durée de chaque reconduction tacite (« De 12 à 60 mois » ; mêmes bornes que l'engagement).
    // ==================================================================================================================

    // Écarte : une durée par défaut avec une reconduction tacite (12 mois, « 1 an », ou la durée de l'engagement) ; une durée
    // indéterminée (0) ; des bornes exclusives ou autres que celles de l'engagement (11 ou 61 admis, 12 ou 60 refusés) ; une
    // durée décimale ou textuelle ; une durée copiée de l'engagement (24) au lieu de la saisie (36) ; une durée gardée sans
    // reconduction tacite, ou sans engagement ; un refus de la durée avant celui de la reconduction manquante.
    test('création : durée de reconduction exigée avec une reconduction tacite (absente, null, vide : 400), de 12 à 60 mois en nombre ou en chiffres (11, 61, 0, décimale ou texte : 400) ; refusée non nulle sans reconduction tacite ou sans engagement ; gardée telle que saisie, distincte de l’engagement', async () => {
      for (const [quoi, c] of [['clé absente', sans(corps(), ['dureeReconductionMois'])], ['null', corps({ dureeReconductionMois: null })], ['chaîne vide', corps({ dureeReconductionMois: '' })]]) {
        await b.refuse(() => creer(c), 400, REFUS.dureeExigee, `durée ${quoi}`);
      }
      for (const [quoi, valeur] of [['11', 11], ['61', 61], ['0', 0], ['-12', -12], ['« 11 »', '11'], ['12,5 en nombre', 12.5], ['« 24.0 »', '24.0'], ['« un an »', 'un an'], ['vrai', true]]) {
        await b.refuse(() => creer(corps({ dureeReconductionMois: valeur })), 400, REFUS.dureeBornes(12, 60), `durée ${quoi}`);
      }
      // La reconduction manquante est dite avant la durée.
      await b.refuse(() => creer(sans(corps(), ['reconductionTacite', 'dureeReconductionMois'])), 400, REFUS.reconductionExigee, 'engagement sans reconduction ni durée');
      for (const [quoi, extra] of [
        ['reconduction non, durée 24', { reconductionTacite: false, dureeReconductionMois: 24 }],
        ['reconduction non, durée « 12 »', { reconductionTacite: false, dureeReconductionMois: '12' }],
        ['sans engagement, durée 12', { dureeEngagementMois: null, reconductionTacite: null, dureeReconductionMois: 12 }],
        ['sans engagement ni clé de reconduction, durée 36', sans(corps({ dureeEngagementMois: null, dureeReconductionMois: 36 }), ['reconductionTacite'])],
      ]) {
        const c = extra.clientId ? extra : corps(extra);
        await b.refuse(() => creer(c), 400, REFUS.dureeSansReconduction, quoi);
      }
      for (const [engagement, duree, attendu] of [[24, 36, 36], [24, 12, 12], [12, 60, 60], [60, '24', 24]]) {
        const contrat = await nouveau({ dureeEngagementMois: engagement, dureeReconductionMois: duree });
        assert.deepEqual([contrat.dureeEngagementMois, contrat.reconductionTacite, contrat.dureeReconductionMois], [engagement, true, attendu], `engagement ${engagement}, durée ${duree} : réponse`);
        assert.equal((await enBase(contrat.id)).dureeReconductionMois, attendu, `engagement ${engagement}, durée ${duree} : en base`);
      }
      for (const [quoi, extra] of [['reconduction non, durée null', { reconductionTacite: false, dureeReconductionMois: null }], ['sans engagement, durée absente', sans(corps({ dureeEngagementMois: null, reconductionTacite: null }), ['dureeReconductionMois'])]]) {
        const contrat = await b.ok(creer(extra.clientId ? extra : corps(extra)), 201);
        assert.equal((await enBase(contrat.id)).dureeReconductionMois, null, `${quoi} : aucune durée`);
      }
    });

    // Bornes portées à 24 et 36 mois. Écarte : des bornes écrites en dur (12 et 60 : 12 et 48 admis) ; des bornes prises d'un autre
    // paramètre ; un message aux anciennes bornes.
    test('création : les bornes de la durée de reconduction suivent les paramètres de l’engagement (24 et 36 : 24 et 36 admis ; 12, 23, 37 et 48 refusés, message « entre 24 et 36 »)', async () => {
      try {
        await regler({ engagementMinMois: 24, engagementMaxMois: 36 });
        for (const duree of [12, 23, 37, 48]) {
          await b.refuse(() => creer(corps({ dureeEngagementMois: 24, dureeReconductionMois: duree })), 400, REFUS.dureeBornes(24, 36), `durée de ${duree} mois sous des bornes de 24 et 36`);
        }
        for (const duree of [24, 36]) assert.equal((await nouveau({ dureeEngagementMois: 30, dureeReconductionMois: duree })).dureeReconductionMois, duree, `durée de ${duree} mois admise`);
      } finally {
        await regler({ engagementMinMois: 12, engagementMaxMois: 60 });
      }
    });

    // ==================================================================================================================
    // Création : régime du client (« Oui, association proposée »).
    // ==================================================================================================================

    // Chacun des six types de client, chacune des trois saisies (clé absente, oui, non). Écarte : un régime proposé pour un autre
    // type que le particulier et l'association (entreprise française, européenne ou hors UE, entité publique) ; un « non » admis
    // pour un particulier ou refusé pour une association ; un régime par défaut « non » pour une entreprise ; un régime « oui »
    // réécrit en « non » (ou l'inverse) ; un type du client pris du corps et non de la fiche.
    test('création : régime selon chacun des six types de client — particulier : oui imposé (clé absente : oui ; non : 400) ; association : oui proposé (clé absente : oui ; non admis) ; entreprise France, UE, hors UE et entité publique : clé exigée (400), oui et non admis', async () => {
      const attendus = {
        PARTICULIER: { absent: true, oui: true, non: REFUS.regimeParticulier },
        ASSOCIATION: { absent: true, oui: true, non: false },
        B2B_FRANCE: { absent: REFUS.regimeExige, oui: true, non: false },
        B2B_UE: { absent: REFUS.regimeExige, oui: true, non: false },
        B2B_HORS_UE: { absent: REFUS.regimeExige, oui: true, non: false },
        ENTITE_PUBLIQUE: { absent: REFUS.regimeExige, oui: true, non: false },
      };
      for (const typeClient of TYPES_CLIENT) {
        for (const [saisie, c] of [
          ['absent', sans(corps({ clientId: clients[typeClient].id }), ['regimeConsommateur'])],
          ['oui', corps({ clientId: clients[typeClient].id, regimeConsommateur: true })],
          ['non', corps({ clientId: clients[typeClient].id, regimeConsommateur: false })],
        ]) {
          const attendu = attendus[typeClient][saisie];
          const quoi = `${typeClient}, régime ${saisie}`;
          if (typeof attendu === 'string') {
            await b.refuse(() => creer(c), 400, attendu, quoi);
          } else {
            const contrat = await b.ok(creer(c), 201);
            assert.equal(contrat.regimeConsommateur, attendu, `${quoi} : réponse`);
            assert.equal((await enBase(contrat.id)).regimeConsommateur, attendu, `${quoi} : en base`);
          }
        }
      }
    });

    // Écarte : une saisie non booléenne lue comme une valeur (« true », « oui », 1, 0, « » ou null) ; une valeur non booléenne
    // remplacée par la valeur proposée pour un particulier ou une association.
    test('création : régime non booléen (null, chaîne vide, « true », « oui », « non », 1, 0) refusé 400 pour chacun des six types de client, rien d’écrit', async () => {
      for (const typeClient of TYPES_CLIENT) {
        for (const valeur of [null, '', 'true', 'oui', 'non', 1, 0]) {
          await b.refuse(() => creer(corps({ clientId: clients[typeClient].id, regimeConsommateur: valeur })), 400, REFUS.regimeExige, `${typeClient}, régime ${JSON.stringify(valeur)}`);
        }
      }
    });

    // Le régime se lit une fois le client trouvé. Écarte : un régime refusé avant la recherche du client (le refus dirait 400 au
    // lieu de 404 et laisserait deviner le type d'un client) ; un client désactivé accepté.
    test('création : client inexistant, absent ou désactivé refusé 404 « Client introuvable. » avant le régime (absent ou invalide), rien d’écrit', async () => {
      const desactive = await b.ok(b.appeler('post', '/clients', { raisonSociale: `TEST K-3a-1 client désactivé ${b.suffixe()}`, typeClient: 'PARTICULIER' }), 201);
      await b.ok(b.appeler('delete', `/clients/${desactive.id}`));
      for (const [quoi, c] of [
        ['inexistant, régime absent', sans(corps({ clientId: randomUUID() }), ['regimeConsommateur'])],
        ['inexistant, régime « oui »', corps({ clientId: randomUUID(), regimeConsommateur: 'oui' })],
        ['absent, régime absent', sans(corps(), ['clientId', 'regimeConsommateur'])],
        ['particulier désactivé, régime non', corps({ clientId: desactive.id, regimeConsommateur: false })],
        ['particulier désactivé, régime null', corps({ clientId: desactive.id, regimeConsommateur: null })],
      ]) await b.refuse(() => creer(c), 404, REFUS.client, quoi);
    });

    // ==================================================================================================================
    // Création : comptes et journal.
    // ==================================================================================================================

    // Écarte : une option absente de la réponse ou de l'entrée CREATION ; une option écrite autrement que saisie ; une garde
    // ouverte par le lot à un autre type de compte ; une clé d'intégration admise.
    test('création par chaque compte admis (SA, AD, AD-COM, DIR, AT, AT2) : les trois options telles que saisies dans la réponse, en base et dans l’« après » de l’entrée CREATION ; 403 pour les sept autres types de compte, 401 sans session et par une clé d’intégration, rien d’écrit', async () => {
      const saisies = [
        { preavisMois: 0, dureeReconductionMois: 12, regimeConsommateur: false },
        { preavisMois: '6', dureeReconductionMois: '60', regimeConsommateur: true },
        { preavisMois: 60, reconductionTacite: false, dureeReconductionMois: null, regimeConsommateur: false },
        { preavisMois: 1, dureeEngagementMois: null, reconductionTacite: null, dureeReconductionMois: null, regimeConsommateur: true },
        { preavisMois: 3, dureeReconductionMois: 48, regimeConsommateur: true },
        { preavisMois: 12, dureeReconductionMois: 24, regimeConsommateur: false },
      ];
      const attendus = [
        { preavisMois: 0, dureeReconductionMois: 12, regimeConsommateur: false }, { preavisMois: 6, dureeReconductionMois: 60, regimeConsommateur: true },
        { preavisMois: 60, dureeReconductionMois: null, regimeConsommateur: false }, { preavisMois: 1, dureeReconductionMois: null, regimeConsommateur: true },
        { preavisMois: 3, dureeReconductionMois: 48, regimeConsommateur: true }, { preavisMois: 12, dureeReconductionMois: 24, regimeConsommateur: false },
      ];
      for (const [i, code] of ADMIS.entries()) {
        const { res, tables, nouvelles } = await ecriture(() => creer(corps(saisies[i]), b.par(code)), 201, `création par ${code}`);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : seuls le contrat et le journal sont écrits`);
        assert.deepEqual(choisir(res.body, OPTIONS), attendus[i], `${code} : réponse`);
        assert.deepEqual(await optionsEnBase(res.body.id), attendus[i], `${code} : en base`);
        assert.equal(nouvelles.length, 1, `${code} : une seule entrée`);
        assert.deepEqual([nouvelles[0].action, nouvelles[0].auteurId, nouvelles[0].avant], ['CREATION', auteur(code).id, null], `${code} : entrée de création`);
        assert.deepEqual(choisir(nouvelles[0].apres, OPTIONS), attendus[i], `${code} : l’après porte les options`);
      }
      for (const code of AUTRES_TYPES) await b.refuse(() => creer(corps(), b.par(code)), 403, REFUS.garde, `création par ${code}`);
      await b.refuse(() => creer(corps(), null), 401, REFUS.authentification, 'création sans session');
      await b.refuse(() => creer(corps(), b.entete(b.jwt.sign({ id: b.comptes.AD.id }, 'autre-secret'))), 401, REFUS.session, 'création par un jeton d’un autre secret');
      const parCle = await cle();
      await b.refuse(() => creer(corps(), parCle), 401, REFUS.session, 'création par une clé d’intégration');
      await b.refuse(() => b.appeler('post', '/v1/contrats-recurrents', corps(), parCle), 404, undefined, 'clé d’intégration sur /api/v1 : route absente');
    });

    // ==================================================================================================================
    // Modification (12 « A » : options modifiables avec un motif tant qu'aucune facture d'échéance n'existe).
    // ==================================================================================================================

    // Écarte : un préavis non modifiable ; un préavis effacé (null ou vide accepté : il ne redevient pas vide) ; un préavis hors
    // bornes accepté ; un préavis en chiffres comparé en texte (« 3 » face à 3 : modification sans effet journalisée) ; une
    // modification sans motif ; une modification par un compte refusé.
    test('modification du préavis : 2 → 0 → « 7 » journalisés (avant, après, motif) par chaque compte admis ; null, vide, 61 ou décimal refusés (400) ; même valeur, en nombre ou en chiffres : 409 « Le contrat est inchangé. » ; motif exigé ; 403 aux autres comptes ; rien d’écrit à chaque refus', async () => {
      const contrat = await nouveau();
      const suite = [['SA', 0], ['AD', '7'], ['AD-COM', 60], ['DIR', 0], ['AT', 4], ['AT2', 2]];
      for (const [code, valeur] of suite) await modificationAdmise(contrat.id, { preavisMois: valeur }, { preavisMois: Number(valeur) }, { code, quoi: `${code} : préavis ${JSON.stringify(valeur)}` });
      for (const [quoi, valeur, message] of [
        ['null', null, REFUS.preavisExige], ['vide', '', REFUS.preavisExige], ['61', 61, REFUS.preavisBornes(60)], ['-1', -1, REFUS.preavisBornes(60)], ['2,5', 2.5, REFUS.preavisBornes(60)],
      ]) await b.refuse(() => modifier(contrat.id, { preavisMois: valeur, motif: MOTIF }), 400, message, `préavis ${quoi}`);
      for (const valeur of [2, '2']) await b.refuse(() => modifier(contrat.id, { preavisMois: valeur, motif: MOTIF }), 409, REFUS.inchange, `préavis identique ${JSON.stringify(valeur)}`);
      for (const [quoi, c] of [['sans motif', { preavisMois: 5 }], ['motif trop court', { preavisMois: 5, motif: 'ab' }]]) await b.refuse(() => modifier(contrat.id, c), 400, REFUS.motif, `préavis ${quoi}`);
      for (const code of AUTRES_TYPES) await b.refuse(() => modifier(contrat.id, { preavisMois: 5, motif: MOTIF }, b.par(code)), 403, REFUS.garde, `préavis modifié par ${code}`);
      const parCle = await cle();
      await b.refuse(() => modifier(contrat.id, { preavisMois: 5, motif: MOTIF }, parCle), 401, REFUS.session, 'préavis modifié par une clé d’intégration');
      assert.equal((await enBase(contrat.id)).preavisMois, 2, 'préavis final');
    });

    // Écarte : une durée gardée quand la reconduction n'est plus tacite ou que l'engagement est retiré (refusée par la base) ; une
    // reconduction rendue tacite sans durée, ou avec une durée par défaut ; une durée exigée de nouveau quand la reconduction reste
    // tacite et qu'une autre option change ; une durée hors bornes acceptée ; une durée null acceptée sur un contrat à reconduction
    // tacite ; une durée acceptée sans reconduction résultante ; une durée renvoyée identique journalisée.
    test('modification de la durée de reconduction : changée (36 → 48), gardée quand la reconduction reste tacite, vidée quand elle ne l’est plus ou que l’engagement est retiré, exigée quand elle redevient tacite ; null, hors bornes ou sans reconduction résultante refusés ; identique : 409', async () => {
      const contrat = await nouveau();
      await modificationAdmise(contrat.id, { dureeReconductionMois: 48 }, { dureeReconductionMois: 48 });
      await b.refuse(() => modifier(contrat.id, { dureeReconductionMois: 48, motif: MOTIF }), 409, REFUS.inchange, 'durée identique');
      await b.refuse(() => modifier(contrat.id, { dureeReconductionMois: '48', motif: MOTIF }), 409, REFUS.inchange, 'durée identique en chiffres');
      for (const [quoi, valeur, message] of [['null', null, REFUS.dureeExigee], ['vide', '', REFUS.dureeExigee], ['11', 11, REFUS.dureeBornes(12, 60)], ['61', 61, REFUS.dureeBornes(12, 60)], ['0', 0, REFUS.dureeBornes(12, 60)]]) {
        await b.refuse(() => modifier(contrat.id, { dureeReconductionMois: valeur, motif: MOTIF }), 400, message, `durée ${quoi}`);
      }
      // Reconduction toujours tacite : la durée est gardée quand une autre option change, et quand la reconduction est renvoyée.
      await modificationAdmise(contrat.id, { dureeEngagementMois: 36 }, { dureeEngagementMois: 36 });
      await modificationAdmise(contrat.id, { dureeEngagementMois: 30, reconductionTacite: true }, { dureeEngagementMois: 30 });
      assert.equal((await enBase(contrat.id)).dureeReconductionMois, 48, 'durée gardée');
      // Reconduction retirée : la durée est vidée ; une durée envoyée avec ce retrait est refusée.
      await b.refuse(() => modifier(contrat.id, { reconductionTacite: false, dureeReconductionMois: 48, motif: MOTIF }), 400, REFUS.dureeSansReconduction, 'reconduction retirée avec une durée');
      await modificationAdmise(contrat.id, { reconductionTacite: false }, { reconductionTacite: false, dureeReconductionMois: null });
      await b.refuse(() => modifier(contrat.id, { dureeReconductionMois: 24, motif: MOTIF }), 400, REFUS.dureeSansReconduction, 'durée sur un contrat sans reconduction');
      await b.refuse(() => modifier(contrat.id, { dureeReconductionMois: null, motif: MOTIF }), 409, REFUS.inchange, 'durée vide renvoyée sur un contrat sans reconduction');
      // Reconduction rendue tacite : la durée est exigée, bornée, puis posée.
      await b.refuse(() => modifier(contrat.id, { reconductionTacite: true, motif: MOTIF }), 400, REFUS.dureeExigee, 'reconduction rendue tacite sans durée');
      await b.refuse(() => modifier(contrat.id, { reconductionTacite: true, dureeReconductionMois: null, motif: MOTIF }), 400, REFUS.dureeExigee, 'reconduction rendue tacite, durée null');
      await b.refuse(() => modifier(contrat.id, { reconductionTacite: true, dureeReconductionMois: 61, motif: MOTIF }), 400, REFUS.dureeBornes(12, 60), 'reconduction rendue tacite, durée de 61 mois');
      await modificationAdmise(contrat.id, { reconductionTacite: true, dureeReconductionMois: '18' }, { reconductionTacite: true, dureeReconductionMois: 18 });
      // Engagement retiré : la reconduction et sa durée sont vidées ; une durée envoyée avec ce retrait est refusée.
      await b.refuse(() => modifier(contrat.id, { dureeEngagementMois: null, dureeReconductionMois: 18, motif: MOTIF }), 400, REFUS.dureeSansReconduction, 'engagement retiré avec une durée');
      await modificationAdmise(contrat.id, { dureeEngagementMois: null }, { dureeEngagementMois: null, reconductionTacite: null, dureeReconductionMois: null });
      // Engagement reposé avec une reconduction tacite : la durée est exigée.
      await b.refuse(() => modifier(contrat.id, { dureeEngagementMois: 24, reconductionTacite: true, motif: MOTIF }), 400, REFUS.dureeExigee, 'engagement reposé, reconduction tacite sans durée');
      await modificationAdmise(contrat.id, { dureeEngagementMois: 24, reconductionTacite: true, dureeReconductionMois: 60 }, { dureeEngagementMois: 24, reconductionTacite: true, dureeReconductionMois: 60 });
      const entrees = (await journal(contrat.id)).map((e) => [e.action, e.avant?.reconductionTacite ?? null, e.avant?.dureeReconductionMois ?? null, e.apres.reconductionTacite, e.apres.dureeReconductionMois]);
      assert.deepEqual(entrees, [
        ['CREATION', null, null, true, 36], ['MODIFICATION', true, 36, true, 48], ['MODIFICATION', true, 48, true, 48], ['MODIFICATION', true, 48, true, 48],
        ['MODIFICATION', true, 48, false, null], ['MODIFICATION', false, null, true, 18], ['MODIFICATION', true, 18, null, null], ['MODIFICATION', null, null, true, 60],
      ], 'journal du contrat : reconduction et durée, avant et après');
    });

    // Écarte : un « non » admis en modification pour un particulier ; un « non » refusé pour une association ; un régime
    // effacé (null) ou non booléen accepté ; un régime renvoyé identique journalisé ; le type du client pris d'ailleurs que de sa
    // fiche.
    test('modification du régime : entreprise oui ↔ non, association non admis, particulier non refusé (400) ; null, vide ou « oui » refusés (400) ; identique : 409 ; rien d’écrit à chaque refus', async () => {
      const entreprise = await nouveau({ clientId: clients.B2B_UE.id, regimeConsommateur: false });
      await modificationAdmise(entreprise.id, { regimeConsommateur: true }, { regimeConsommateur: true });
      await modificationAdmise(entreprise.id, { regimeConsommateur: false }, { regimeConsommateur: false }, { code: 'AT' });
      await b.refuse(() => modifier(entreprise.id, { regimeConsommateur: false, motif: MOTIF }), 409, REFUS.inchange, 'entreprise : régime identique');
      for (const valeur of [null, '', 'oui', 1]) await b.refuse(() => modifier(entreprise.id, { regimeConsommateur: valeur, motif: MOTIF }), 400, REFUS.regimeExige, `entreprise : régime ${JSON.stringify(valeur)}`);
      const association = await nouveau({ clientId: clients.ASSOCIATION.id, regimeConsommateur: true });
      await modificationAdmise(association.id, { regimeConsommateur: false }, { regimeConsommateur: false });
      await modificationAdmise(association.id, { regimeConsommateur: true }, { regimeConsommateur: true });
      const particulier = await b.ok(creer(sans(corps({ clientId: clients.PARTICULIER.id }), ['regimeConsommateur'])), 201);
      await b.refuse(() => modifier(particulier.id, { regimeConsommateur: false, motif: MOTIF }), 400, REFUS.regimeParticulier, 'particulier : régime non');
      await b.refuse(() => modifier(particulier.id, { regimeConsommateur: false, libelle: 'TEST Libellé avec un régime refusé', motif: MOTIF }), 400, REFUS.regimeParticulier, 'particulier : régime non avec un libellé');
      await b.refuse(() => modifier(particulier.id, { regimeConsommateur: null, motif: MOTIF }), 400, REFUS.regimeExige, 'particulier : régime null');
      await b.refuse(() => modifier(particulier.id, { regimeConsommateur: true, motif: MOTIF }), 409, REFUS.inchange, 'particulier : régime oui déjà en place');
    });

    // Écarte : une demande sans effet journalisée pour l'une des trois options ; une modification de plusieurs options écrite en
    // plusieurs entrées, ou dont l'« avant » ne serait pas le contrat lu ; une option non envoyée réécrite.
    test('modification des trois options ensemble : une seule entrée MODIFICATION, avant et après exacts, motif ; les trois renvoyées identiques : 409 « Le contrat est inchangé. », rien d’écrit', async () => {
      const contrat = await nouveau({ preavisMois: 3, dureeReconductionMois: 24, regimeConsommateur: false });
      await b.refuse(() => modifier(contrat.id, { preavisMois: 3, dureeReconductionMois: 24, regimeConsommateur: false, motif: MOTIF }), 409, REFUS.inchange, 'trois options identiques');
      await b.refuse(() => modifier(contrat.id, { preavisMois: '3', dureeReconductionMois: '24', regimeConsommateur: false, reconductionTacite: true, dureeEngagementMois: 24, motif: MOTIF }), 409, REFUS.inchange, 'trois options identiques, en chiffres, avec l’engagement');
      const apres = await modificationAdmise(contrat.id, { preavisMois: 0, dureeReconductionMois: 12, regimeConsommateur: true }, { preavisMois: 0, dureeReconductionMois: 12, regimeConsommateur: true }, { code: 'DIR' });
      assert.deepEqual(choisir(apres, OPTIONS), { preavisMois: 0, dureeReconductionMois: 12, regimeConsommateur: true });
      const [, entree] = await journal(contrat.id);
      assert.deepEqual([choisir(entree.avant, OPTIONS), choisir(entree.apres, OPTIONS)], [
        { preavisMois: 3, dureeReconductionMois: 24, regimeConsommateur: false }, { preavisMois: 0, dureeReconductionMois: 12, regimeConsommateur: true },
      ], 'avant et après de l’entrée');
    });

    // ==================================================================================================================
    // Copie figée : fiche du client et paramètres modifiés après coup.
    // ==================================================================================================================

    // Le régime est noté sur le contrat ; il n'est relu que s'il est renvoyé. Écarte : un régime réécrit quand le type du client
    // change ; une modification d'une autre option refusée parce que le régime en place ne convient plus au type actuel ; un
    // régime renvoyé relu contre l'ancien type du client.
    test('copie figée du régime : client passé d’entreprise à particulier après la création — le régime « non » du contrat reste en base et se garde à la modification d’une autre option ; renvoyé « non », il est refusé (400) ; « oui » admis', async () => {
      const client = await b.ok(b.appeler('post', '/clients', { raisonSociale: `TEST K-3a-1 client qui change de type ${b.suffixe()}`, typeClient: 'B2B_FRANCE' }), 201);
      const contrat = await nouveau({ clientId: client.id, regimeConsommateur: false });
      const modifie = await b.ok(b.appeler('put', `/clients/${client.id}`, { typeClient: 'PARTICULIER' }));
      assert.equal(modifie.typeClient, 'PARTICULIER', 'type du client changé');
      assert.equal((await enBase(contrat.id)).regimeConsommateur, false, 'régime du contrat non réécrit');
      assert.equal((await fiche(contrat.id)).regimeConsommateur, false, 'fiche du contrat');
      await modificationAdmise(contrat.id, { preavisMois: 4 }, { preavisMois: 4 });
      await b.refuse(() => modifier(contrat.id, { regimeConsommateur: false, motif: MOTIF }), 400, REFUS.regimeParticulier, 'régime « non » renvoyé, client devenu particulier');
      await modificationAdmise(contrat.id, { regimeConsommateur: true }, { regimeConsommateur: true });
    });

    // Bornes resserrées à 12 et 24 mois après la création d'un contrat au préavis de 30 mois et à la reconduction de 36 mois.
    // Écarte : des options en place réécrites ou rendues invalides par le changement des paramètres ; des options non envoyées
    // revérifiées à la modification d'une autre ; des options renvoyées non revérifiées contre les bornes en place.
    test('copie figée des bornes : paramètres resserrés (12 et 24) après coup — préavis de 30 et durée de 36 gardés, non revérifiés à la modification d’une autre option, revérifiés s’ils sont renvoyés (400, message aux bornes en place)', async () => {
      const contrat = await nouveau({ preavisMois: 30, dureeReconductionMois: 36 });
      try {
        await regler({ engagementMinMois: 12, engagementMaxMois: 24 });
        assert.deepEqual(await optionsEnBase(contrat.id), { preavisMois: 30, dureeReconductionMois: 36, regimeConsommateur: false }, 'options en place');
        await modificationAdmise(contrat.id, { libelle: 'TEST Libellé sous des bornes resserrées' }, {});
        await b.refuse(() => modifier(contrat.id, { preavisMois: 30, motif: MOTIF }), 400, REFUS.preavisBornes(24), 'préavis de 30 mois renvoyé');
        await b.refuse(() => modifier(contrat.id, { dureeReconductionMois: 36, motif: MOTIF }), 400, REFUS.dureeBornes(12, 24), 'durée de 36 mois renvoyée');
        await modificationAdmise(contrat.id, { preavisMois: 24, dureeReconductionMois: 24 }, { preavisMois: 24, dureeReconductionMois: 24 });
      } finally {
        await regler({ engagementMinMois: 12, engagementMaxMois: 60 });
      }
    });

    // ==================================================================================================================
    // Gel après une facture d'échéance (12 « A » ; déclencheur contrat_recurrent_facture repris par la migration du lot).
    // ==================================================================================================================

    // Contrat engagé 24 mois avec reconduction tacite de 36 mois, une ligne de 100 € par mois ; facture de la période de janvier
    // 2025. Écarte : une option modifiable par l'API après la facture ; une colonne absente de la garde en base (écriture directe
    // admise) ; une garde qui ne se lèverait pas après l'abandon du brouillon, ou qui figerait une écriture sans changement ; une
    // fonction reprise qui aurait perdu les colonnes déjà gardées (libellé).
    test('gel : après le brouillon d’une facture d’échéance, préavis, durée de reconduction et régime refusés par l’API (409, rien d’écrit) et par la base en écriture directe (chacune des trois colonnes) ; levé par l’abandon du brouillon ; rétabli par une facture émise', async () => {
      const contrat = await b.creerContrat({ dureeEngagementMois: 24, reconductionTacite: true, dureeReconductionMois: 36, preavisMois: 2, regimeConsommateur: false, lignes: [b.ligne()] });
      const brouillon = await b.facturer(contrat.id, '2025-01-01');
      const envois = [['préavis', { preavisMois: 5 }], ['durée de reconduction', { dureeReconductionMois: 48 }], ['régime', { regimeConsommateur: true }]];
      for (const [quoi, envoi] of envois) {
        for (const code of ['SA', 'AT']) await b.refuse(() => modifier(contrat.id, { ...envoi, motif: MOTIF }, b.par(code)), 409, REFUS.contratFacture, `${quoi} après le brouillon, par ${code}`);
      }
      const ecrituresDirectes = [
        ['préavis', '"preavisMois" = 5'], ['préavis effacé', '"preavisMois" = NULL'], ['durée de reconduction', '"dureeReconductionMois" = 48'],
        ['régime', '"regimeConsommateur" = TRUE'], ['régime effacé', '"regimeConsommateur" = NULL'], ['libellé (colonne déjà gardée)', `"libelle" = 'TEST Libellé changé en base'`],
      ];
      const ecrire = (ensemble) => b.essaiSql([[`UPDATE "ContratRecurrent" SET ${ensemble} WHERE "id" = $1`, [contrat.id]]]);
      for (const [quoi, ensemble] of ecrituresDirectes) {
        const erreur = await ecrire(ensemble);
        assert.deepEqual([erreur?.code, erreur?.message], ['23514', REFUS.base], `SQL, ${quoi}, brouillon : ${JSON.stringify(erreur)}`);
      }
      assert.equal(await ecrire('"preavisMois" = "preavisMois", "dureeReconductionMois" = "dureeReconductionMois", "regimeConsommateur" = "regimeConsommateur"'), null, 'SQL : les mêmes valeurs réécrites passent');
      assert.deepEqual(await optionsEnBase(contrat.id), { preavisMois: 2, dureeReconductionMois: 36, regimeConsommateur: false }, 'options inchangées');
      // Abandon du brouillon (lot CR-S2) : les options redeviennent modifiables.
      await b.ok(b.appeler('post', `/factures/${brouillon.id}/abandon`, { motif: 'TEST abandon du brouillon K-3a-1' }));
      assert.equal(await ecrire('"preavisMois" = 5, "dureeReconductionMois" = 48, "regimeConsommateur" = TRUE'), null, 'SQL après l’abandon : admis');
      await modificationAdmise(contrat.id, { preavisMois: 3, dureeReconductionMois: 24, regimeConsommateur: true }, { preavisMois: 3, dureeReconductionMois: 24, regimeConsommateur: true });
      // Nouvelle facture, émise : de nouveau figées.
      const emise = await b.facturer(contrat.id, '2025-01-01');
      await b.emise(emise.id);
      for (const [quoi, envoi] of envois) await b.refuse(() => modifier(contrat.id, { ...envoi, motif: MOTIF }), 409, REFUS.contratFacture, `${quoi} après la facture émise`);
      // Valeurs en place : 3, 24 et oui ; chaque écriture les change.
      for (const [quoi, ensemble] of [...ecrituresDirectes.filter(([q]) => q !== 'régime'), ['régime', '"regimeConsommateur" = FALSE']]) {
        const erreur = await ecrire(ensemble);
        assert.deepEqual([erreur?.code, erreur?.message], ['23514', REFUS.base], `SQL, ${quoi}, facture émise : ${JSON.stringify(erreur)}`);
      }
      assert.deepEqual(await optionsEnBase(contrat.id), { preavisMois: 3, dureeReconductionMois: 24, regimeConsommateur: true }, 'options figées');
    });

    // ==================================================================================================================
    // Base : contraintes de la migration.
    // ==================================================================================================================

    // Écriture directe, dans une transaction annulée, sur un contrat sans facture. Écarte : un préavis négatif admis en base ; une
    // durée de reconduction admise sans reconduction tacite (fausse ou vide), nulle ou négative ; une contrainte trop stricte qui
    // refuserait un préavis nul ou vide, une durée vide, une durée au-delà de 60 (la borne haute vient des paramètres, vérifiée par
    // l'API : la base ne la fige pas), un régime vide.
    test('base : ContratRecurrent_preavis_check (préavis ≥ 0 ou vide) et ContratRecurrent_duree_reconduction_check (durée vide, ou > 0 avec une reconduction tacite) refusent leurs valeurs interdites sous leur nom et admettent les autres', async () => {
      const tacite = await nouveau();
      const sansEngagement = await nouveau({ dureeEngagementMois: null, reconductionTacite: null, dureeReconductionMois: null });
      const essai = (id, ensemble) => b.essaiSql([[`UPDATE "ContratRecurrent" SET ${ensemble} WHERE "id" = $1`, [id]]]);
      for (const [contrainte, id, ensemble] of [
        ['ContratRecurrent_preavis_check', tacite.id, '"preavisMois" = -1'],
        ['ContratRecurrent_duree_reconduction_check', tacite.id, '"reconductionTacite" = FALSE'],
        ['ContratRecurrent_duree_reconduction_check', tacite.id, '"dureeReconductionMois" = 0'],
        ['ContratRecurrent_duree_reconduction_check', tacite.id, '"dureeReconductionMois" = -12'],
        ['ContratRecurrent_duree_reconduction_check', sansEngagement.id, '"dureeReconductionMois" = 12'],
      ]) {
        const erreur = await essai(id, ensemble);
        assert.deepEqual([erreur?.code, erreur?.constraint], ['23514', contrainte], `${ensemble} : ${erreur?.message}`);
      }
      for (const [id, ensemble] of [
        [tacite.id, '"preavisMois" = 0'], [tacite.id, '"preavisMois" = NULL'], [tacite.id, '"preavisMois" = 120'], [tacite.id, '"dureeReconductionMois" = NULL'],
        [tacite.id, '"dureeReconductionMois" = 1'], [tacite.id, '"dureeReconductionMois" = 120'], [tacite.id, '"reconductionTacite" = FALSE, "dureeReconductionMois" = NULL'],
        [tacite.id, '"regimeConsommateur" = NULL'], [tacite.id, '"regimeConsommateur" = TRUE'], [sansEngagement.id, '"dureeReconductionMois" = NULL'],
      ]) assert.equal(await essai(id, ensemble), null, `${ensemble} admis`);
    });
  });
}
