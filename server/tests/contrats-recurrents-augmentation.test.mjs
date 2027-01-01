// Lot (k), sous-lot K-4a : taux d'augmentation annuelle des abonnements, côté serveur et base (cadrage de K-4 du 21-12-2026,
// périmètre, points 1 et 2 ; le calcul, la pose, la liste des hausses et l'échéancier sont K-4b, hors de ce lot).
//
// Décisions appliquées, mot pour mot :
//  - NK-16, réponse de Nelson du 13-12-2026 : « pour les abonnement et non les financement , un pourcentage a parametrer sera
//    dans les parametre. Si 0 pas d'augmentation automatique » (lecture retenue : paramètre général, 0 % à l'installation) ;
//  - réponse de Nelson du 21-12-2026 à 10:09:51 UTC, carte « Le taux d'augmentation des abonnements est-il fixé contrat par
//    contrat, à la signature ? » : « Copié sur chaque contrat » (conséquence affichée : « Le taux des paramètres est copié à la
//    création du contrat, modifiable avec un motif ; changer le paramètre ne touche aucun contrat déjà signé. ») ;
//  - réserve R-K4-1 de l'avis de l'expert-comptable du 21-12-2026 (#971) : taux propre à chaque contrat, copié du paramètre à la
//    création, un changement du paramètre ne touche aucun contrat existant.
// Choix par défaut du cadrage, à confirmer : C1 (bornes du taux, 0 inclus à 100 exclu), C6 (abonnements existants à 0 %),
// C7 (avertissement non bloquant, à l'écran seulement : l'API ne voit pas le contrat signé). Contrat de l'API pris dans la
// demande de rédaction des tests de Claude Code (code au commit 1d280c86) : la route dédiée est
// `PATCH /api/contrats-recurrents/:id/taux-augmentation` (le cadrage écrivait `PUT`) ; ordre des refus : taux, motif,
// contrat introuvable, maintenance, contrat terminé ou annulé, taux inchangé.
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, chaque refus sans
// aucune écriture (empreinte de toute la base) :
//  - modèle : colonnes décimales (5,2), paramètre NOT NULL à 0 par défaut, taux du contrat facultatif ; déclencheur
//    contrat_recurrent_fige toujours actif après la migration (qui le suspend le temps d'une mise à jour) ;
//  - paramètre (PUT /api/parametres) : bornes, virgule, vide refusé, journal d'administration des seuls changements, droits de
//    l'administration (directeur compris), refus de l'assistante technique, des sept autres types et d'une clé d'intégration ;
//    CHECK en base ;
//  - lecture des taux de la société (GET /api/contrats-recurrents/remises) : le taux d'augmentation s'ajoute aux trois remises,
//    pour les mêmes comptes ;
//  - création : copie du paramètre sans la clé, saisie gardée (0 compris), vide et hors bornes refusés ; maintenance sans
//    taux, taux refusé ; entrée CREATION qui porte le taux ; CHECK (type = ABONNEMENT) ⇔ taux renseigné ;
//  - copie figée : changer le paramètre ne touche ni le contrat, ni son journal ;
//  - PATCH /api/contrats-recurrents/:id refuse la clé ; route dédiée : nominal, journal (motif, avant et après = contrat
//    complet), chaque refus dans l'ordre, droits, clé d'intégration, admise après une facture d'échéance émise (le contrat
//    reste figé pour le reste), aucune ligne ni échéance touchée (K-4a ne pose aucune augmentation), concurrence sous verrou.
// Montants : aucun prix n'est calculé dans ce lot ; les taux sont des valeurs qui fixeront les montants de K-4b. Chaque taux
// attendu est relu en texte décimal dans la base et choisi pour qu'une autre lecture plausible donne un autre résultat ; le
// commentaire « Écarte » de chaque test nomme ces lectures.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, aides/base-modele.mjs, par le banc
// d'aides/facture-echeance.mjs, qui fournit aussi la facture d'une échéance) ; sans TEST_DATABASE_URL, il s'annonce ignoré :
// un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc } from './aides/facture-echeance.mjs';
import { avecOptionsCycleDeVie } from './aides/options-cycle-de-vie.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot K-4a : taux d’augmentation annuelle des abonnements (NK-16 ; réponse de Nelson du 21-12-2026, « Copié sur chaque contrat ») — paramètre, copie à la création, route dédiée avec motif, droits, journaux, gardes en base';

// Messages exacts (apostrophe typographique), relevés dans le code du lot (contratsRecurrents/augmentation.ts et routes.ts,
// parametres/routes.ts) et confrontés à la demande de rédaction des tests.
const K4A = {
  taux: 'Le taux d’augmentation annuelle des abonnements doit être un pourcentage d’au moins 0 et de moins de 100, deux décimales au plus (0 : aucune augmentation).',
  maintenance: 'Le taux d’augmentation annuelle ne s’applique qu’à un abonnement, pas à un contrat de maintenance.',
  inchange: 'Le taux d’augmentation annuelle du contrat est inchangé.',
  parSaRoute: 'Le taux d’augmentation annuelle se modifie par sa propre action, avec un motif.',
  motif: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.',
  terminal: 'Un contrat récurrent terminé ou annulé ne se modifie plus.',
  administration: 'Accès réservé aux administrateurs',
};
const ACTION = 'MODIFICATION_TAUX_AUGMENTATION';
// Clés d'un contrat rendu par le registre (sans ses lignes) depuis K-4a : celles de K-1a-1 et du correctif des montants, et le
// taux d'augmentation du contrat. Lot K-3a-1 : options du cycle de vie (contrats-recurrents-cycle-de-vie.test.mjs).
// Lot K-3a-2a : les sept colonnes de la résiliation notée (contrats-recurrents-resiliation.test.mjs).
// Lot K-3a-3a : le choix et le terme de la facturation jusqu'au terme (contrats-recurrents-engagement-restant.test.mjs).
// Lot K-3a-4 : l'horodatage et l'auteur de la dernière correction de la date d'effet (contrats-recurrents-correction-resiliation.test.mjs).
// Lot K-3b-3 : le canal de la résiliation, sa précision et sa date d'envoi (`resiliationCanal`, `resiliationCanalPrecision`,
// `resiliationEnvoyeeLe`), null sans résiliation, éprouvés par contrats-recurrents-confirmation-resiliation.test.mjs.
// Lot K-6a : le financeur, son identifiant, le numéro de dossier et le loyer indicatif d'une location financée, null pour un
// autre type (contrats-recurrents-location.test.mjs) ; la fiche porte aussi la date de fin d'une location (null ici).
// Lot K-6d-1 (adresse de livraison du locataire sur la facture au financeur ; réserve R-K6-3, #1049) : le site de livraison
// d'une location (`siteLivraison`, `siteLivraisonId`), null pour un autre type (location-facture-financeur.test.mjs).
// La fiche porte aussi ses factures au financeur (`facturesFinanceur`, null hors location), calculées à la lecture.
// Lot K-6c : la location de matériel en propre d'un abonnement (`locationMateriel`, faux pour un autre type), éprouvée par
// contrats-recurrents-location-materiel.test.mjs.
// Sous-lot I-4a (cadrage d'I-4, version 2, règle 3) : commercial du contrat, identifiant et { id, name }, rendus par chaque réponse.
const CLES_CONTRAT = ['client', 'clientId', 'commercial', 'commercialId', 'contratMaintenance', 'createdAt', 'createdById', 'dateDebut', 'dateSignature', 'dureeEngagementMois', 'dureeReconductionMois', 'financeur', 'financeurId', 'id', 'libelle', 'locationMateriel', 'loyerHt', 'numeroDossier',
  'periodiciteFacturationMois', 'preavisMois', 'reconductionTacite', 'regimeConsommateur', 'remplaceContratId', 'resiliationCanal', 'resiliationCanalPrecision', 'resiliationCorrigeeLe', 'resiliationCorrigeeParId', 'resiliationDemandeLe', 'resiliationEffetLe', 'resiliationEnvoyeeLe', 'resiliationInitiative', 'resiliationJusquAuTerme',
  'resiliationMotif', 'resiliationNature', 'resiliationNoteeLe', 'resiliationNoteeParId', 'resiliationTermeLe', 'siteLivraison', 'siteLivraisonId', 'statut', 'tauxAugmentation', 'tauxRemise', 'terme', 'type', 'updatedAt'];
const CLES_REMISES = ['tauxAugmentationAbonnements', 'tauxRemiseAnnuelle', 'tauxRemiseSemestrielle', 'tauxRemiseTrimestrielle'];
const trie = (liste) => [...liste].sort();
const sans = (objet, cles) => Object.fromEntries(Object.entries(objet).filter(([cle]) => !cles.includes(cle)));

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k4a');
    const auteur = (code) => (code === 'SA' ? b.secours : b.comptes[code]);
    const ADMIS_REGISTRE = [...ADMINISTRATION, ...ASSISTANTES];

    // --- Appels ---
    const regler = (corps, code = 'SA') => b.appeler('put', '/parametres', corps, b.par(code));
    const reglerTaux = (valeur, code = 'SA') => b.ok(regler({ tauxAugmentationAbonnements: valeur }, code));
    const remises = (auth) => b.appeler('get', '/contrats-recurrents/remises', undefined, auth);
    // Lot K-3a-1 : options du cycle de vie complétées (aides/options-cycle-de-vie.mjs).
    const creer = (corps, auth = b.par('SA')) => b.appeler('post', '/contrats-recurrents', avecOptionsCycleDeVie({
      clientId: b.client.id, type: 'ABONNEMENT', libelle: `TEST Abonnement K-4a ${b.suffixe()}`, dateDebut: '01-01-2025',
      periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, ...corps,
    }), auth);
    const nouveau = async (corps = {}, auth = b.par('SA')) => b.ok(creer(corps, auth), 201);
    const changerTaux = (id, corps, auth = b.par('SA')) => b.appeler('patch', `/contrats-recurrents/${id}/taux-augmentation`, corps, auth);
    const journalContrat = (id) => b.prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    // Contrat tel que la fiche le rend, sans ses lignes : la forme de l'« avant » et de l'« après » des entrées du contrat.
    const ficheSansLignes = async (id) => {
      const fiche = await b.ok(b.appeler('get', `/contrats-recurrents/${id}`));
      assert.ok(Array.isArray(fiche.lignes), 'fiche : lignes en liste');
      // Lot K-6a : la date de fin d'une location (null pour un abonnement), calculée à la lecture, que le journal ne garde pas.
      assert.equal(fiche.dateFinLocation, null, 'fiche : aucune date de fin de location');
      // Lot K-6d-1 : les factures au financeur d'une location (null pour un abonnement), calculées à la lecture, hors du journal.
      assert.equal(fiche.facturesFinanceur, null, 'fiche : aucune facture au financeur');
      return sans(fiche, ['lignes', 'dateFinLocation', 'facturesFinanceur', 'signatureMoisArrete', 'commissionCompteeMois', 'remplacement', 'remplacementsPossibles', 'signalSignesPdf']);
    };

    // --- Lecture directe en base (texte décimal : aucun flottant) ---
    const tauxSociete = async () => (await b.sql.query(`SELECT "tauxAugmentationAbonnements"::text AS t FROM "Parametres" WHERE "id" = 'singleton'`)).rows[0].t;
    const tauxContrat = async (id) => (await b.sql.query('SELECT "tauxAugmentation"::text AS t FROM "ContratRecurrent" WHERE "id" = $1', [id])).rows[0].t;
    const ligneContratTexte = async (id) => (await b.sql.query('SELECT row_to_json(c)::text AS l FROM "ContratRecurrent" c WHERE "id" = $1', [id])).rows[0].l;
    const derniereEntreeAdministration = async () => (await b.prisma.journalAdministration.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 }))[0];
    const refusSql = (erreur, code, contrainte, quoi) => assert.deepEqual([erreur?.code, erreur?.constraint ?? null], [code, contrainte], `${quoi} : ${erreur?.message}`);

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
    let cleIntegration = null;
    const cle = async () => {
      if (!cleIntegration) {
        const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
        cleIntegration = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-4a ${b.suffixe()}`, scopes }), 201);
        assert.match(cleIntegration.apiKey, /^iris_/);
      }
      return b.entete(cleIntegration.apiKey);
    };

    // ==================================================================================================================
    // Modèle (périmètre, points 1 et 2 ; C1 et C6).
    // ==================================================================================================================

    // Écarte : une migration absente ou annulée ; un taux de la société inventé à l'installation (2, 2,5 ou 3 %) ou vide (le
    // paramètre est « toujours renseigné », 0 dit « aucune augmentation ») ; un taux entier ou à une décimale (2,55 % deviendrait
    // 3 % ou 2,6 %) ; un taux du contrat obligatoire (une maintenance n'en porte pas) ou à valeur par défaut (la copie du
    // paramètre serait contournée) ; un déclencheur contrat_recurrent_fige laissé suspendu par la migration (un contrat terminé
    // redeviendrait modifiable en base).
    test('modèle : paramètre tauxAugmentationAbonnements DECIMAL(5,2) NOT NULL à 0 par défaut, taux du contrat DECIMAL(5,2) facultatif sans défaut ; 0 à l’installation, lu 0 par l’API ; déclencheur contrat_recurrent_fige actif après la migration', async () => {
      const { rows } = await b.sql.query(`SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '20261221120000_taux_augmentation_abonnements'`);
      assert.equal(rows.length, 1, 'migration K-4a enregistrée');
      assert.ok(rows[0].finished_at && !rows[0].rolled_back_at, 'migration terminée, sans retour arrière');
      const colonnes = (await b.sql.query(`SELECT table_name AS t, column_name AS c, data_type AS d, numeric_precision AS p, numeric_scale AS s, is_nullable AS n, column_default AS v
        FROM information_schema.columns WHERE table_schema = 'public' AND ((table_name = 'Parametres' AND column_name = 'tauxAugmentationAbonnements')
          OR (table_name = 'ContratRecurrent' AND column_name = 'tauxAugmentation')) ORDER BY table_name`)).rows;
      assert.deepEqual(colonnes.map((c) => [c.t, c.c, c.d, c.p, c.s, c.n, c.v]), [
        ['ContratRecurrent', 'tauxAugmentation', 'numeric', 5, 2, 'YES', null],
        ['Parametres', 'tauxAugmentationAbonnements', 'numeric', 5, 2, 'NO', '0'],
      ]);
      assert.equal(await tauxSociete(), '0.00', 'paramètre à 0 en base');
      assert.equal((await b.ok(b.appeler('get', '/parametres'))).tauxAugmentationAbonnements, 0, 'paramètre lu 0 (nombre) par l’API');
      const declencheur = (await b.sql.query(`SELECT tgenabled FROM pg_trigger WHERE tgname = 'contrat_recurrent_fige' AND tgrelid = '"ContratRecurrent"'::regclass`)).rows;
      assert.deepEqual(declencheur, [{ tgenabled: 'O' }], 'déclencheur réactivé par la migration');
      // Preuve par l'effet : un contrat terminé ne se modifie toujours pas en base, même son seul taux.
      const contrat = await nouveau();
      await b.ok(b.changerStatut(contrat.id, 'TERMINE'));
      const erreur = await b.essaiSql([['UPDATE "ContratRecurrent" SET "tauxAugmentation" = 5 WHERE "id" = $1', [contrat.id]]]);
      assert.ok(erreur?.code === 'P0001' && erreur.message === 'Contrat récurrent terminé ou annulé : il ne se modifie plus.', JSON.stringify(erreur));
    });

    // ==================================================================================================================
    // Paramètre de la société (périmètre, point 1) : PUT /api/parametres, administration, journalisé (PARAMETRES).
    // ==================================================================================================================

    // Taux relus en texte décimal dans la base. « 2,5 » → 2.50 : écarte une virgule refusée ou lue comme séparateur de milliers
    // (25), un taux arrondi à l'entier (2 ou 3). « 99,99 » → 99.99 : écarte une borne à 99 ou un arrondi à 100. « 0,01 » →
    // 0.01 : écarte un plancher à 1 % ou un arrondi à 0. 0 → 0.00, journalisé : écarte un zéro lu comme « rien à changer ».
    // Écarte aussi : un réglage non journalisé, journalisé avec des champs non changés, ou au nom d'un autre compte ; une entrée
    // écrite pour une même valeur écrite autrement (« 2.50 », 2.5) ; un autre réglage (remise) qui effacerait le taux ; une
    // table de contrat écrite par le réglage.
    test('paramètre réglé par l’administration (super administrateur, administrateur, administrateur aussi commercial, directeur) : « 2,5 », « 0,01 », « 99,99 » et 0 exacts en base ; journal d’administration REGLAGES / PARAMETRES des seuls changements ; même valeur réécrite sans entrée ; autre réglage sans effet sur le taux', async () => {
      try {
        const journalAvant = await b.prisma.journalAdministration.count();
        const avant = await b.empreinte();
        const res = await regler({ tauxAugmentationAbonnements: '2,5' }, 'AD');
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.deepEqual(tablesChangees(avant, await b.empreinte()), ['JournalAdministration', 'Parametres'], 'seuls les paramètres et leur journal sont écrits');
        assert.equal(res.body.tauxAugmentationAbonnements, 2.5, 'réponse : nombre');
        assert.equal(await tauxSociete(), '2.50');
        assert.equal(await b.prisma.journalAdministration.count(), journalAvant + 1, 'une entrée');
        let entree = await derniereEntreeAdministration();
        assert.deepEqual(
          { domaine: entree.domaine, type: entree.type, action: entree.action, avant: entree.avant, apres: entree.apres, auteurId: entree.auteurId },
          { domaine: 'REGLAGES', type: 'PARAMETRES', action: 'MODIFICATION', avant: { tauxAugmentationAbonnements: 0 }, apres: { tauxAugmentationAbonnements: 2.5 }, auteurId: b.comptes.AD.id },
        );
        // Même valeur, écrite autrement, par l'administrateur aussi commercial puis le directeur : aucune entrée.
        await reglerTaux('2.50', 'AD-COM');
        await reglerTaux(2.5, 'DIR');
        assert.equal(await b.prisma.journalAdministration.count(), journalAvant + 1, 'même valeur : aucune entrée');
        // Un autre réglage, envoyé seul, laisse le taux en place.
        await b.ok(regler({ tauxRemiseAnnuelle: '7' }, 'DIR'));
        assert.equal(await tauxSociete(), '2.50', 'remise réglée seule : taux gardé');
        entree = await derniereEntreeAdministration();
        assert.deepEqual([entree.avant, entree.apres], [{ tauxRemiseAnnuelle: null }, { tauxRemiseAnnuelle: 7 }], 'seule la remise est journalisée');
        for (const [code, saisie, attendu, nombre] of [['DIR', '0,01', '0.01', 0.01], ['AD-COM', '99,99', '99.99', 99.99], ['SA', 0, '0.00', 0]]) {
          const precedent = await tauxSociete();
          const corps = await reglerTaux(saisie, code);
          assert.deepEqual([corps.tauxAugmentationAbonnements, await tauxSociete()], [nombre, attendu], `${code} : ${saisie}`);
          entree = await derniereEntreeAdministration();
          assert.deepEqual([entree.type, entree.avant, entree.apres, entree.auteurId], ['PARAMETRES', { tauxAugmentationAbonnements: Number(precedent) }, { tauxAugmentationAbonnements: nombre }, auteur(code).id], `${code} : entrée`);
        }
        assert.equal((await b.ok(b.appeler('get', '/parametres', undefined, b.par('DIR')))).tauxAugmentationAbonnements, 0, 'relu par le directeur');
      } finally {
        await b.ok(regler({ tauxAugmentationAbonnements: 0, tauxRemiseAnnuelle: null }));
      }
    });

    // Écarte : un taux de 100 % ou plus accepté (« 100,00 », « 99,999 » arrondi par PostgreSQL) ; négatif ; à trois décimales
    // (« 2,555 » arrondi en silence à 2,56) ; vide (null, chaîne vide, espaces) lu comme 0 ou comme « aucun changement »
    // (le paramètre est toujours renseigné : choix par défaut du lot, à confirmer) ; texte, booléen, notation scientifique,
    // liste ou objet acceptés ; un refus partiel qui écrirait le réglage valide envoyé avec le taux invalide ; un réglage ouvert
    // à l'assistante technique ou à un autre type de compte (requireAdmin) ; une clé d'intégration admise sur la route de
    // session ; une contrainte en base absente, trop large ou trop stricte.
    test('paramètre refusé sans écriture : 100 ou plus, négatif, trois décimales, vide, null, texte, booléen, notation scientifique (400, message du taux) ; assistante technique et sept autres types (403) ; clé d’intégration (401) ; contrainte Parametres_tauxAugmentationAbonnements_check en base', async () => {
      for (const valeur of [100, '100', '100,00', '99,999', 150, -1, '-0,01', '2,555', 0.001, '', '   ', null, 'deux', true, false, '1e1', [], {}, ['2']]) {
        await b.refuse(() => regler({ tauxAugmentationAbonnements: valeur }), 400, K4A.taux, `tauxAugmentationAbonnements = ${JSON.stringify(valeur)}`);
      }
      await b.refuse(() => regler({ tauxRemiseAnnuelle: '7', tauxAugmentationAbonnements: '100' }), 400, K4A.taux, 'une remise valide et un taux invalide : rien d’écrit');
      for (const code of [...ASSISTANTES, ...AUTRES_TYPES]) {
        await b.refuse(() => regler({ tauxAugmentationAbonnements: '2' }, code), 403, K4A.administration, `${code} : réglage du taux`);
      }
      const parCle = await cle();
      await b.refuse(() => b.appeler('put', '/parametres', { tauxAugmentationAbonnements: '2' }, parCle), 401, REFUS.session, 'clé d’intégration');
      await b.refuse(() => b.appeler('put', '/parametres', { tauxAugmentationAbonnements: '2' }, null), 401, REFUS.authentification, 'sans session');
      for (const valeur of ['100', '-0.01', '999.99', 'NULL']) {
        const erreur = await b.essaiSql([[`UPDATE "Parametres" SET "tauxAugmentationAbonnements" = ${valeur} WHERE "id" = 'singleton'`, []]]);
        if (valeur === 'NULL') refusSql(erreur, '23502', null, 'NULL en base');
        else refusSql(erreur, '23514', 'Parametres_tauxAugmentationAbonnements_check', `${valeur} en base`);
      }
      for (const valeur of ['99.99', '0', '0.01']) {
        assert.equal(await b.essaiSql([[`UPDATE "Parametres" SET "tauxAugmentationAbonnements" = ${valeur} WHERE "id" = 'singleton'`, []]]), null, `${valeur} admis en base`);
      }
      assert.equal(await tauxSociete(), '0.00', 'paramètre inchangé');
    });

    // ==================================================================================================================
    // Lecture des taux de la société (GET /api/contrats-recurrents/remises) : le taux d'augmentation préremplit le formulaire.
    // ==================================================================================================================

    // Écarte : un taux d'augmentation absent de la route (l'assistante technique, qui crée les contrats, ne lit pas
    // GET /api/parametres : le formulaire ne serait pas prérempli) ; un taux lu en texte (« 2.5 ») ; une route qui rendrait
    // d'autres paramètres ; une route ouverte à d'autres comptes, sans session ou par une clé ; une lecture qui écrirait.
    test('lecture des taux de la société : les six comptes du registre lisent quatre clés, dont tauxAugmentationAbonnements en nombre (0, puis 2,5) ; sept autres types 403, sans session et clé d’intégration 401, sans écriture', async () => {
      try {
        for (const code of ADMIS_REGISTRE) {
          const lu = await b.sansEcriture(() => remises(b.par(code)), 200, `${code} : lecture à l’installation`);
          assert.deepEqual(trie(Object.keys(lu)), CLES_REMISES, `${code} : quatre clés`);
          assert.equal(lu.tauxAugmentationAbonnements, 0, `${code} : 0 à l’installation`);
        }
        await reglerTaux('2,5');
        for (const code of ADMIS_REGISTRE) {
          assert.deepEqual(await b.sansEcriture(() => remises(b.par(code)), 200, `${code} : lecture après réglage`), {
            tauxRemiseTrimestrielle: null, tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: null, tauxAugmentationAbonnements: 2.5,
          }, `${code} : taux en nombre`);
        }
        for (const code of AUTRES_TYPES) await b.refuse(() => remises(b.par(code)), 403, REFUS.garde, `${code} : lecture`);
        await b.refuse(() => remises(null), 401, REFUS.authentification, 'sans session');
        const parCle = await cle();
        await b.refuse(() => remises(parCle), 401, REFUS.session, 'clé d’intégration');
      } finally {
        await reglerTaux(0);
      }
    });

    // ==================================================================================================================
    // Taux du contrat à la création (périmètre, point 2) : copie du paramètre, saisie, maintenance sans taux.
    // ==================================================================================================================

    // Paramètre à 2,5 %. Création par l'assistante technique. Taux relus en texte décimal dans la base.
    // Écarte : un abonnement créé sans taux ou à 0 quand le paramètre vaut 2,5 (copie absente) ; un taux saisi remplacé par
    // celui de la société (« 3,75 » deviendrait 2,5) ; 0 saisi lu comme absent (deviendrait 2,5) ; un taux saisi arrondi
    // (3,75 → 3,8 ou 4) ; une virgule refusée ; un taux posé sur une maintenance (copie du paramètre) ; une clé envoyée vide sur
    // une maintenance refusée ; une copie faite une fois pour toutes (après réglage à 4, le nouvel abonnement reçoit 4) ; une
    // entrée de création qui ne dirait pas le taux.
    test('création : un abonnement sans la clé reçoit le taux de la société (2,5) ; « 3,75 », 0, « 99,99 » et « 4 » entouré d’espaces saisis sont gardés ; une maintenance n’a aucun taux (clé absente, null, vide ou espaces) ; l’entrée CREATION porte le taux ; un nouveau réglage vaut pour les créations suivantes', async () => {
      try {
        await reglerTaux('2,5');
        const { res, tables, nouvelles } = await ecriture(() => creer({}, b.par('AT')), 201, 'abonnement sans la clé');
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], 'seuls le contrat et son journal sont écrits');
        assert.equal(res.body.tauxAugmentation, 2.5, 'réponse : taux copié, en nombre');
        assert.equal(await tauxContrat(res.body.id), '2.50', 'taux copié en base');
        assert.deepEqual(trie(Object.keys(sans(res.body, ['lignes']))), trie([...CLES_CONTRAT, 'dateFinLocation']), 'clés de la fiche rendue (lot K-6a : avec la date de fin d’une location)');
        assert.equal(nouvelles.length, 1);
        assert.deepEqual([nouvelles[0].action, nouvelles[0].avant, nouvelles[0].apres.tauxAugmentation, nouvelles[0].motif], ['CREATION', null, 2.5, null], 'l’entrée de création porte le taux');
        for (const [quoi, corps, attendu, texte] of [
          ['abonnement, « 3,75 » saisi', { tauxAugmentation: '3,75' }, 3.75, '3.75'],
          ['abonnement, 0 saisi', { tauxAugmentation: 0 }, 0, '0.00'],
          ['abonnement, « 0 » saisi', { tauxAugmentation: '0' }, 0, '0.00'],
          ['abonnement, « 99.99 » saisi', { tauxAugmentation: '99.99' }, 99.99, '99.99'],
          ['abonnement, « 4 » entouré d’espaces', { tauxAugmentation: '  4 ' }, 4, '4.00'],
          ['abonnement annuel à échoir remisable, sans la clé', { periodiciteFacturationMois: 12 }, 2.5, '2.50'],
          ['maintenance sans la clé', { type: 'MAINTENANCE' }, null, null],
          ['maintenance, clé null', { type: 'MAINTENANCE', tauxAugmentation: null }, null, null],
          ['maintenance, clé vide', { type: 'MAINTENANCE', tauxAugmentation: '' }, null, null],
          ['maintenance, clé faite d’espaces', { type: 'MAINTENANCE', tauxAugmentation: '   ' }, null, null],
        ]) {
          const cree = await nouveau(corps, b.par('AT2'));
          assert.equal(cree.tauxAugmentation, attendu, quoi);
          assert.equal(await tauxContrat(cree.id), texte, `${quoi} : en base`);
          const [creation] = await journalContrat(cree.id);
          assert.equal(creation.apres.tauxAugmentation, attendu, `${quoi} : entrée de création`);
        }
        // Un nouveau réglage vaut pour les créations suivantes, par chaque compte du registre.
        await reglerTaux('4');
        for (const code of ADMIS_REGISTRE) {
          const cree = await nouveau({}, b.par(code));
          assert.deepEqual([cree.tauxAugmentation, await tauxContrat(cree.id), cree.createdById], [4, '4.00', auteur(code).id], `${code} : copie du réglage en vigueur`);
        }
      } finally {
        await reglerTaux(0);
      }
      const aZero = await nouveau();
      assert.deepEqual([aZero.tauxAugmentation, await tauxContrat(aZero.id)], [0, '0.00'], 'paramètre à 0 : abonnement à 0 (aucune augmentation), et non sans taux');
    });

    // Écarte : un abonnement dont la clé est envoyée vide (null, chaîne vide, espaces) qui recevrait le taux de la société (la
    // clé présente veut dire « saisi » ; vide refusé, 0 dit « aucune augmentation ») ; un taux hors bornes, à trois décimales,
    // textuel ou booléen accepté ; un taux, même nul, accepté sur une maintenance ; un refus qui créerait le contrat ; un
    // contrôle du taux fait par l'écran seul.
    test('création refusée sans écriture : abonnement au taux vide, null, hors bornes ou mal écrit (400, message du taux) ; maintenance avec un taux, même 0 (400, message de la maintenance)', async () => {
      try {
        await reglerTaux('2,5');
        for (const valeur of [null, '', '   ', 100, '100', -1, '-0,5', '2,555', 'deux', true, '1e1', {}]) {
          await b.refuse(() => creer({ tauxAugmentation: valeur }, b.par('AT')), 400, K4A.taux, `abonnement, taux ${JSON.stringify(valeur)}`);
        }
        for (const valeur of [0, '0', '2', 2.5, '2,5', -1, 'deux', true]) {
          await b.refuse(() => creer({ type: 'MAINTENANCE', tauxAugmentation: valeur }, b.par('AT')), 400, K4A.maintenance, `maintenance, taux ${JSON.stringify(valeur)}`);
        }
      } finally {
        await reglerTaux(0);
      }
    });

    // CHECK ContratRecurrent_tauxAugmentation_check : (type = ABONNEMENT) ⇔ taux renseigné, et 0 ≤ taux < 100. Écarte : un
    // abonnement sans taux écrit hors de l'API (K-4b ne saurait pas s'il faut l'augmenter) ; un taux posé sur une maintenance ;
    // un taux de 100 % ou négatif ; une contrainte trop stricte qui refuserait 0 ou 99,99.
    test('base : ContratRecurrent_tauxAugmentation_check refuse un abonnement sans taux, une maintenance avec un taux (0 compris), un taux de 100 ou négatif ; admet 0 et 99,99 sur un abonnement et l’absence de taux sur une maintenance', async () => {
      const abonnement = await nouveau();
      const maintenance = await nouveau({ type: 'MAINTENANCE' });
      const essai = (id, valeur) => b.essaiSql([[`UPDATE "ContratRecurrent" SET "tauxAugmentation" = ${valeur} WHERE "id" = $1`, [id]]]);
      for (const valeur of ['NULL', '100', '-0.01', '999.99']) refusSql(await essai(abonnement.id, valeur), '23514', 'ContratRecurrent_tauxAugmentation_check', `abonnement, ${valeur}`);
      for (const valeur of ['0', '2.5', '99.99']) refusSql(await essai(maintenance.id, valeur), '23514', 'ContratRecurrent_tauxAugmentation_check', `maintenance, ${valeur}`);
      for (const valeur of ['0', '99.99', '0.01']) assert.equal(await essai(abonnement.id, valeur), null, `abonnement, ${valeur} admis`);
      assert.equal(await essai(maintenance.id, 'NULL'), null, 'maintenance sans taux admise');
      assert.deepEqual([await tauxContrat(abonnement.id), await tauxContrat(maintenance.id)], ['0.00', null], 'rien n’a été gardé');
    });

    // ==================================================================================================================
    // Copie figée (réponse du 21-12-2026 : « changer le paramètre ne touche aucun contrat déjà signé » ; R-K4-1).
    // ==================================================================================================================

    // Contrat créé au taux de la société de 2,5 %, puis réglage passé à 4, puis à 0. Écarte : un taux du contrat relu dans les
    // paramètres à chaque lecture (la fiche dirait 4 puis 0) ; une mise à jour en masse des contrats par le réglage (la ligne
    // en base changerait, ne serait-ce que sa version) ; une entrée écrite au journal du contrat par le réglage.
    test('copie figée : un réglage passé de 2,5 à 4 puis à 0 ne change ni le taux du contrat (2,5), ni sa ligne en base, ni son journal ; le réglage n’écrit que les paramètres et le journal d’administration', async () => {
      try {
        await reglerTaux('2,5');
        const contrat = await nouveau({ lignes: [b.ligne()] }, b.par('AT'));
        const ligneAvant = await ligneContratTexte(contrat.id);
        const journalAvant = await journalContrat(contrat.id);
        const ficheAvant = await ficheSansLignes(contrat.id);
        for (const reglage of ['4', 0]) {
          const avant = await b.empreinte();
          await reglerTaux(reglage);
          assert.deepEqual(tablesChangees(avant, await b.empreinte()), ['JournalAdministration', 'Parametres'], `réglage ${reglage} : seuls les paramètres et leur journal`);
          assert.equal(await ligneContratTexte(contrat.id), ligneAvant, `réglage ${reglage} : contrat non réécrit`);
          assert.equal(await tauxContrat(contrat.id), '2.50', `réglage ${reglage} : taux du contrat gardé`);
          assert.deepEqual(await ficheSansLignes(contrat.id), ficheAvant, `réglage ${reglage} : fiche inchangée`);
          assert.deepEqual(await journalContrat(contrat.id), journalAvant, `réglage ${reglage} : journal du contrat inchangé`);
        }
      } finally {
        await reglerTaux(0);
      }
    });

    // ==================================================================================================================
    // Modification ordinaire : la clé est refusée (le taux a sa propre action, avec un motif).
    // ==================================================================================================================

    // Écarte : un taux changé en silence par la modification ordinaire (hors de son action et de son entrée de journal) ; une
    // clé ignorée en silence, même envoyée à sa valeur actuelle ou avec un autre champ modifiable (le libellé changerait seul) ;
    // un refus réservé à un abonnement.
    test('PATCH /api/contrats-recurrents/:id refuse la clé tauxAugmentation (400), seule, à sa valeur actuelle ou avec le libellé, sur un abonnement comme sur une maintenance, sans rien écrire', async () => {
      const abonnement = await nouveau({ tauxAugmentation: '2,5' });
      const maintenance = await nouveau({ type: 'MAINTENANCE' });
      for (const [quoi, id, corps] of [
        ['abonnement, taux seul', abonnement.id, { tauxAugmentation: '3' }],
        ['abonnement, taux actuel', abonnement.id, { tauxAugmentation: 2.5 }],
        ['abonnement, taux et libellé', abonnement.id, { libelle: 'TEST Libellé changé avec le taux', tauxAugmentation: '3' }],
        ['abonnement, taux null', abonnement.id, { tauxAugmentation: null }],
        ['maintenance, taux', maintenance.id, { tauxAugmentation: '3' }],
      ]) {
        for (const code of ['SA', 'AT']) await b.refuse(() => b.modifierContrat(id, corps, b.par(code)), 400, K4A.parSaRoute, `${code} : ${quoi}`);
      }
      assert.equal(await tauxContrat(abonnement.id), '2.50');
    });

    // ==================================================================================================================
    // Route dédiée : PATCH /api/contrats-recurrents/:id/taux-augmentation (mêmes droits que le registre, motif obligatoire,
    // journalisée MODIFICATION_TAUX_AUGMENTATION avec l'avant et l'après).
    // ==================================================================================================================

    // Abonnement à 2,5 %, puis 3 (administrateur), « 0 » (assistante technique : désactivation), « 99,99 » (seconde
    // assistante), « 1,25 » (directeur), « 2,5 » (super administrateur), « 7 » (administrateur aussi commercial). Écarte : un
    // taux réécrit sans motif ou avec ses espaces de bord ; une entrée sans l'avant, ou dont l'avant et l'après n'ont pas la
    // forme du contrat (client, contrat de maintenance) ; une entrée qui changerait autre chose que le taux et la version ; un
    // autre champ du contrat touché ; une ligne de prix touchée (K-4a ne pose aucune augmentation) ; « 0 » refusé (0 dit
    // « aucune augmentation », A4 « désactivable ») ; « 1,25 » arrondi à 1,3 ou lu 125.
    test('modification du taux par chaque compte du registre, avec un motif : 200, réponse = contrat (taux en nombre), taux exact en base, seuls le contrat et son journal écrits, entrée MODIFICATION_TAUX_AUGMENTATION (auteur, motif rogné, avant et après = contrat complet, seuls le taux et la version diffèrent) ; lignes inchangées', async () => {
      const contrat = await nouveau({ tauxAugmentation: '2,5', lignes: [b.ligne()] });
      const lignesAvant = (await b.sql.query('SELECT row_to_json(l)::text AS l FROM "ContratRecurrentLigne" l WHERE "contratRecurrentId" = $1 ORDER BY "ordre"', [contrat.id])).rows;
      let precedent = 2.5;
      for (const [code, saisie, nombre, texte] of [
        ['AD', '3', 3, '3.00'], ['AT', '0', 0, '0.00'], ['AT2', '99,99', 99.99, '99.99'], ['DIR', '1,25', 1.25, '1.25'], ['SA', 2.5, 2.5, '2.50'], ['AD-COM', '7', 7, '7.00'],
      ]) {
        const avant = await ficheSansLignes(contrat.id);
        const motif = `TEST hausse prévue au contrat signé, par ${code}`;
        const { res, tables, nouvelles } = await ecriture(() => changerTaux(contrat.id, { tauxAugmentation: saisie, motif: `   ${motif}  ` }, b.par(code)), 200, `${code} : ${saisie}`);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : seuls le contrat et son journal sont écrits`);
        assert.deepEqual(trie(Object.keys(res.body)), CLES_CONTRAT, `${code} : la réponse est le contrat`);
        assert.equal(res.body.tauxAugmentation, nombre, `${code} : taux rendu en nombre`);
        assert.equal(await tauxContrat(contrat.id), texte, `${code} : taux en base`);
        assert.deepEqual(sans(res.body, ['tauxAugmentation', 'updatedAt']), sans(avant, ['tauxAugmentation', 'updatedAt']), `${code} : seul le taux change`);
        assert.equal(nouvelles.length, 1, `${code} : une seule entrée`);
        const e = nouvelles[0];
        assert.deepEqual(
          [e.chantierId, e.interventionId, e.contratMaintenanceId, e.contratRecurrentId, e.cible, e.cibleId, e.action, e.auteurId, e.auteurNom, e.motif],
          [null, null, null, contrat.id, 'CONTRAT_RECURRENT', contrat.id, ACTION, auteur(code).id, auteur(code).name, motif],
          `${code} : entrée du contrat, à son nom, motif rogné`,
        );
        assert.deepEqual(e.avant, avant, `${code} : l’avant est le contrat lu avant`);
        assert.deepEqual(e.apres, res.body, `${code} : l’après est le contrat rendu`);
        assert.deepEqual([e.avant.tauxAugmentation, e.apres.tauxAugmentation], [precedent, nombre], `${code} : taux avant et après`);
        assert.deepEqual(sans(e.avant, ['tauxAugmentation', 'updatedAt']), sans(e.apres, ['tauxAugmentation', 'updatedAt']), `${code} : avant et après ne diffèrent que du taux et de la version`);
        precedent = nombre;
      }
      const lignesApres = (await b.sql.query('SELECT row_to_json(l)::text AS l FROM "ContratRecurrentLigne" l WHERE "contratRecurrentId" = $1 ORDER BY "ordre"', [contrat.id])).rows;
      assert.deepEqual(lignesApres, lignesAvant, 'aucune ligne de prix touchée : K-4a ne pose aucune augmentation');
      // Journal lu par l'API : les six modifications, plus récentes d'abord, puis la création.
      const lu = await b.ok(b.appeler('get', `/contrats-recurrents/${contrat.id}/journal-saisies`, undefined, b.par('AT')));
      assert.deepEqual(lu.map((e) => [e.action, e.apres.tauxAugmentation]), [[ACTION, 7], [ACTION, 2.5], [ACTION, 1.25], [ACTION, 99.99], [ACTION, 0], [ACTION, 3], ['CREATION', 2.5]]);
    });

    // Ordre des refus de la demande : taux (400), motif (400), contrat introuvable (404), maintenance (409), contrat terminé ou
    // annulé (409), taux inchangé (409). Chaque cas est construit pour que le refus suivant s'applique aussi : un ordre
    // différent rendrait un autre statut ou un autre message. Écarte aussi : un motif de 2 ou de 501 caractères, avec un
    // caractère de contrôle, ou non textuel, accepté ; un taux absent lu comme 0 ; un taux inchangé écrit autrement (« 2,50 »)
    // journalisé comme un changement ; un taux posé sur une maintenance ; un contrat terminé ou annulé modifié.
    test('refus dans l’ordre, sans écriture : taux invalide ou absent (400) avant le motif ; motif absent ou invalide (400) avant le contrat ; contrat introuvable (404) ; maintenance (409) avant le statut ; contrat terminé ou annulé (409) avant le taux inchangé ; taux inchangé (409)', async () => {
      const abonnement = await nouveau({ tauxAugmentation: '2,5' });
      const maintenance = await nouveau({ type: 'MAINTENANCE' });
      const maintenanceTerminee = await nouveau({ type: 'MAINTENANCE' });
      await b.ok(b.changerStatut(maintenanceTerminee.id, 'TERMINE'));
      const termine = await nouveau({ tauxAugmentation: '2,5' });
      await b.ok(b.changerStatut(termine.id, 'TERMINE'));
      const annule = await nouveau({ tauxAugmentation: '2,5' });
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      const inconnu = '00000000-0000-4000-8000-00000000a4a4';
      const motif = 'TEST motif valide';
      // 1. Taux : invalide, vide ou absent, quel que soit le motif et le contrat (inexistant compris).
      for (const valeur of [undefined, null, '', '  ', 100, '100,00', -1, '2,555', 'deux', true, '1e1', {}]) {
        const corps = valeur === undefined ? { motif: '' } : { tauxAugmentation: valeur, motif: '' };
        for (const id of [abonnement.id, inconnu, maintenance.id]) await b.refuse(() => changerTaux(id, corps), 400, K4A.taux, `taux ${JSON.stringify(valeur)} sur ${id === inconnu ? 'un contrat inexistant' : id === maintenance.id ? 'une maintenance' : 'un abonnement'}`);
      }
      // 2. Motif : absent ou invalide, avant le contrat (inexistant, maintenance, terminé, taux inchangé).
      for (const motifInvalide of [undefined, '', '  ', 'ab', 'x'.repeat(501), 'TEST\u0007motif', 'TEST\u200bmotif', 12345, null]) {
        const corps = motifInvalide === undefined ? { tauxAugmentation: '2,5' } : { tauxAugmentation: '2,5', motif: motifInvalide };
        for (const id of [inconnu, maintenance.id, termine.id, abonnement.id]) await b.refuse(() => changerTaux(id, corps), 400, K4A.motif, `motif ${JSON.stringify(motifInvalide)?.slice(0, 20)}`);
      }
      // 3. Contrat introuvable.
      await b.refuse(() => changerTaux(inconnu, { tauxAugmentation: '3', motif }), 404, REFUS.contratIntrouvable, 'contrat inexistant');
      // 4. Maintenance, active ou terminée (le type passe avant le statut).
      await b.refuse(() => changerTaux(maintenance.id, { tauxAugmentation: '3', motif }), 409, K4A.maintenance, 'maintenance active');
      await b.refuse(() => changerTaux(maintenance.id, { tauxAugmentation: 0, motif }), 409, K4A.maintenance, 'maintenance active, taux 0');
      await b.refuse(() => changerTaux(maintenanceTerminee.id, { tauxAugmentation: '3', motif }), 409, K4A.maintenance, 'maintenance terminée');
      // 5. Terminé ou annulé, même au taux en place (le statut passe avant le taux inchangé).
      for (const [quoi, id] of [['terminé', termine.id], ['annulé', annule.id]]) {
        await b.refuse(() => changerTaux(id, { tauxAugmentation: '3', motif }), 409, K4A.terminal, `abonnement ${quoi}`);
        await b.refuse(() => changerTaux(id, { tauxAugmentation: '2,5', motif }), 409, K4A.terminal, `abonnement ${quoi}, taux en place`);
      }
      // 6. Taux inchangé, écrit autrement.
      for (const valeur of ['2,5', '2.50', 2.5, '2,50', ' 2.5 ']) await b.refuse(() => changerTaux(abonnement.id, { tauxAugmentation: valeur, motif }), 409, K4A.inchange, `taux inchangé ${JSON.stringify(valeur)}`);
      assert.deepEqual([await tauxContrat(abonnement.id), await tauxContrat(maintenance.id), await tauxContrat(termine.id), await tauxContrat(annule.id)], ['2.50', null, '2.50', '2.50']);
    });

    // Écarte : une route ouverte à tout compte connecté (technicien, commercial, comptable…) ou réservée à l'administration
    // (l'assistante technique gère le registre : réponse 10 « A » du 28-11-2026) ; un 404 au lieu du 403 ; une route ouverte
    // sans session, avec un jeton d'un autre secret ou avec une clé d'intégration portant tous les scopes ; une route /api/v1.
    test('droits de la route dédiée : sept autres types refusés 403 « Accès réservé à l’administration et à l’assistante technique. », avant toute validation ; 401 sans session, avec un jeton invalide ou une clé d’intégration ; aucune route /api/v1 ; rien d’écrit', async () => {
      const contrat = await nouveau({ tauxAugmentation: '2,5' });
      for (const code of AUTRES_TYPES) {
        await b.refuse(() => changerTaux(contrat.id, { tauxAugmentation: '3', motif: 'TEST motif valide' }, b.par(code)), 403, REFUS.garde, `${code} : corps valide`);
        await b.refuse(() => changerTaux(contrat.id, {}, b.par(code)), 403, REFUS.garde, `${code} : corps vide (la garde passe avant la validation)`);
      }
      const corps = { tauxAugmentation: '3', motif: 'TEST motif valide' };
      await b.refuse(() => changerTaux(contrat.id, corps, null), 401, REFUS.authentification, 'sans session');
      await b.refuse(() => changerTaux(contrat.id, corps, b.entete(b.jwt.sign({ id: b.comptes.AD.id }, 'autre-secret'))), 401, REFUS.session, 'jeton d’un autre secret');
      // Clé créée avant les appels mesurés : sa création écrit la clé et le journal d'administration.
      const parCle = await cle();
      await b.refuse(() => changerTaux(contrat.id, corps, parCle), 401, REFUS.session, 'clé d’intégration');
      await b.refuse(() => b.appeler('patch', `/v1/contrats-recurrents/${contrat.id}/taux-augmentation`, corps, parCle), 404, undefined, 'clé d’intégration sur /api/v1 : route absente');
      await b.refuse(() => b.appeler('post', '/contrats-recurrents', { clientId: b.client.id, type: 'ABONNEMENT', tauxAugmentation: '3' }, parCle), 401, REFUS.session, 'création par une clé d’intégration');
      assert.equal(await tauxContrat(contrat.id), '2.50');
    });

    // Après une facture d'échéance émise (abonnement mensuel à 100,00 € HT, période de janvier 2025) : le taux reste
    // modifiable (A4, « toujours modifiable ou désactivable » ; le déclencheur contrat_recurrent_facture ne fige que les
    // options), et le reste du contrat reste figé. Écarte : un taux figé par la facture (409 « Ce contrat a une facture
    // d’échéance ») ; une modification du taux qui rouvrirait les options ; une facture, une échéance facturée, une ligne ou un
    // montant de l'échéancier touchés par le changement de taux (K-4a ne calcule ni ne pose aucune augmentation ; aucune pièce
    // émise n'est modifiée, R-K4-3).
    test('après une facture d’échéance émise : le taux se modifie (200, journalisé), le libellé reste figé (409) ; facture, échéances facturées, lignes et montants de l’échéancier inchangés', async () => {
      const contrat = await nouveau({ tauxAugmentation: '2,5', lignes: [b.ligne({ designation: 'TEST Télésurveillance K-4a', prixUnitaireHt: '49,90' })] });
      const facture = await b.facturer(contrat.id, '2025-01-01');
      await b.emise(facture.id);
      const [factureAvant, echeancesAvant, echeancierAvant] = await Promise.all([b.facture(facture.id), b.echeancesDuContrat(contrat.id), b.echeancier(contrat.id)]);
      assert.deepEqual([factureAvant.statut, factureAvant.totalHt], ['EMISE', '49.90'], 'facture émise de la période de janvier 2025');
      await b.refuse(() => b.modifierContrat(contrat.id, { libelle: 'TEST Libellé après facture' }), 409, REFUS.contratFacture, 'libellé après facture');
      const lignesAvant = (await b.sql.query('SELECT row_to_json(l)::text AS l FROM "ContratRecurrentLigne" l WHERE "contratRecurrentId" = $1', [contrat.id])).rows;
      const { res, tables, nouvelles } = await ecriture(() => changerTaux(contrat.id, { tauxAugmentation: '3,5', motif: 'TEST hausse prévue au contrat signé' }, b.par('AT')), 200, 'taux après facture');
      assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], 'seuls le contrat et son journal sont écrits');
      assert.deepEqual([res.body.tauxAugmentation, await tauxContrat(contrat.id)], [3.5, '3.50']);
      assert.deepEqual(nouvelles.map((e) => [e.action, e.avant.tauxAugmentation, e.apres.tauxAugmentation, e.motif]), [[ACTION, 2.5, 3.5, 'TEST hausse prévue au contrat signé']]);
      assert.deepEqual(await b.facture(facture.id), factureAvant, 'facture inchangée');
      assert.deepEqual(await b.echeancesDuContrat(contrat.id), echeancesAvant, 'échéances facturées inchangées');
      assert.deepEqual((await b.sql.query('SELECT row_to_json(l)::text AS l FROM "ContratRecurrentLigne" l WHERE "contratRecurrentId" = $1', [contrat.id])).rows, lignesAvant, 'lignes inchangées');
      assert.deepEqual((await b.echeancier(contrat.id)).periodes, echeancierAvant.periodes, 'échéancier inchangé : aucune augmentation posée');
      // Le contrat reste figé pour ses options, et le taux redescend à 0 (désactivation).
      await b.refuse(() => b.modifierContrat(contrat.id, { libelle: 'TEST Libellé après le taux' }), 409, REFUS.contratFacture, 'libellé après le changement de taux');
      assert.equal((await b.ok(changerTaux(contrat.id, { tauxAugmentation: 0, motif: 'TEST augmentation retirée' }))).tauxAugmentation, 0);
    });

    // Deux demandes simultanées du même taux (4 %) sur un abonnement à 2,5 % : le verrou du contrat les sérialise ; la première
    // l'écrit, la seconde lit 4 et répond « inchangé ». Le verrou est tenu par le test jusqu'à ce que les deux attendent : leur
    // ordre ne dépend pas de la charge. Écarte : une route sans verrou (les deux liraient 2,5 et écriraient chacune une entrée,
    // dont une de 4 à 4) ; une entrée écrite pour la seconde.
    test('concurrence : deux demandes simultanées du même taux, sérialisées par le verrou du contrat : 200 puis 409 « inchangé », une seule entrée au journal', async () => {
      const contrat = await nouveau({ tauxAugmentation: '2,5' });
      const journalAvant = (await journalContrat(contrat.id)).length;
      const tenue = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT 1 FROM "ContratRecurrent" WHERE "id" = ${contrat.id} FOR UPDATE`, { contexte: 'verrou du contrat tenu par le test' });
      let reponses;
      try {
        const lancer = (motif) => changerTaux(contrat.id, { tauxAugmentation: '4', motif }).then((r) => r);
        const premiere = lancer('TEST première demande simultanée');
        assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), 'la première demande attend le verrou du contrat');
        const seconde = lancer('TEST seconde demande simultanée');
        assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 2 }), 'la seconde demande attend aussi');
        assert.equal(await tauxContrat(contrat.id), '2.50', 'pendant l’attente : taux inchangé');
        tenue.liberer();
        await tenue.fin;
        reponses = await Promise.all([premiere, seconde]);
      } finally {
        tenue.liberer();
        await tenue.fin.catch(() => {});
      }
      assert.deepEqual(reponses.map((r) => [r.status, r.body.error ?? r.body.tauxAugmentation]), [[200, 4], [409, K4A.inchange]], JSON.stringify(reponses.map((r) => r.body)));
      const journal = await journalContrat(contrat.id);
      assert.equal(journal.length, journalAvant + 1, 'une seule entrée');
      assert.deepEqual([journal.at(-1).action, journal.at(-1).avant.tauxAugmentation, journal.at(-1).apres.tauxAugmentation, journal.at(-1).motif], [ACTION, 2.5, 4, 'TEST première demande simultanée']);
      assert.equal(await tauxContrat(contrat.id), '4.00');
    });
  });
}
