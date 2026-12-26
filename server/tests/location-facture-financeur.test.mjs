// Lot K-6d-1 : adresse de livraison du locataire sur la facture au financeur, côté serveur (issue #1049 ; cadrage K-6d du
// 25-12-2026, corrigé par le contrôle de cohérence avant le lot, points B1 à B3).
//
// Réserve R-K6-3 de l'avis de l'expert-comptable sur le cadrage de K-6 (#1049, commentaire 8072999996) : la facture hors affaire
// au financeur « doit porter […] l'adresse de livraison du site du locataire. […] Levée : lien entre le contrat de location et
// la facture au financeur, avec copie figée du site du locataire ». Réponse de Nelson du 25-12-2026 à Q-K6-3 : « Facture hors
// affaire au financeur ». QF-2 (réponse « A » de Nelson du 13-12-2026) : le lieu ne se saisit pas sur le brouillon, il découle
// de l'objet facturé (ici, la location). RI-3 : « Adresse de livraison : … » imprimée pour une catégorie B ou M.
// Corrections du contrôle avant le lot, appliquées :
//  - B1 : le site de livraison se corrige seulement tant qu'aucune facture émise liée ne l'a copié comme lieu (règle de V-2 :
//    cartes V-2 « Oui, avant toute facture émise », V-2/R « Oui, après annulation », V-2/R0 « Oui, l'ignorer » pour une facture
//    à 0,00 €) ; renseigné de vide à un site à tout moment tant que la location est active ;
//  - B2 : l'annulation d'une location est refusée tant qu'une facture liée vit (brouillon ou émise), comme un devis dont
//    l'abonnement a une facture (réponse de Nelson du 24-12-2026, « Non, refusée tant qu'une facture vit ») ; même garde en
//    base ; la clôture reste admise ;
//  - B3 : les factures de la fiche d'une location sont filtrées par le périmètre des factures du compte (facturesVisibles).
// Choix par défaut du cadrage, à confirmer : site facultatif, porté par la location (1) ; lien facultatif (2) ; aucun refus
// d'émission sans site, un signal sur le brouillon (3) ; aucun lien vers une location annulée, une facture émise garde son lien
// (4) ; site modifiable sur une location active (5, restreint par B1).
// Depuis la réponse de Nelson du 26-12-2026 à la carte CE-1055-1 (« Oui, bloquer dans ce seul cas » ; réserve R-1059-2), le
// choix 3 ne vaut plus pour une facture B ou M liée à une location sans site : son émission est refusée avant le numéro
// (location-emission-sans-site.test.mjs). Les tests ci-dessous qui émettaient une telle facture pour éprouver une autre règle
// l'émettent désormais en catégorie S (prestations seules), sans changer leur intention.
// Depuis la réponse de Nelson du 26-12-2026 (13:28:01 UTC) à la carte « Location clôturée sans adresse : que faire, puisque
// l'émission sera bloquée ? » (« Refuser la clôture sans adresse » ; réserve R-1066-1), une location financée ne se clôture
// qu'avec son site de livraison (location-cloture-sans-site.test.mjs) : les locations que ces tests clôturent, par l'API ou en
// SQL, portent un site, sans changer leur intention.
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier (banc de
// aides/facture-echeance.mjs : société, comptes de chaque type, paramétrage comptable, mentions publiées, empreinte de toute la
// base) :
//  1. site de livraison d'une location (POST et PATCH /api/contrats-recurrents, `siteLivraisonId`) : admis, refus (forme 400,
//     site d'un autre client 404, autre type 400), correction gardée par les factures émises liées (409), journal, liste et
//     fiche ; gardes de la base ;
//  2. lien d'une facture hors affaire à la location (`locationFinanceeId` de POST /api/factures et de PATCH
//     /api/factures/:id/brouillon) : admis, refus, journal lisible sans identifiant ; gardes de la base, gel à l'émission ;
//  3. émission : lieu copié (lieuExecution*) du site de livraison, lu à l'émission, figé ; adresse de livraison imprimée pour
//     une catégorie B, rien en S ; avoir total et avoir partiel recopient le lien et le lieu ; préfiguration du brouillon (BG-15)
//     égale au modèle de la pièce émise ; montants inchangés par le lien ;
//  4. signal `signalLivraison` de GET /api/factures ;
//  5. annulation et clôture de la location, fiche (`facturesFinanceur`), traçabilité (`locationFinancee`) ;
//  6. droits : refus 403 hors administration et assistante technique, 401 sans session ou par une clé d'intégration.
// Pas d'écran ni d'E2E dans ce sous-lot (K-6d-2).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { describe } from 'node:test';
import { tablesChangees } from './matrice-droits/outils.mjs';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS as REFUS_BANC, banc, fr } from './aides/facture-echeance.mjs';
import { LIEU_NUL, MESSAGES, outilsFe2c } from './aides/en-tete-facture.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';
import { avecOptionsCycleDeVie } from './aides/options-cycle-de-vie.mjs';

const TITRE = 'Lot K-6d-1 : adresse de livraison du locataire sur la facture au financeur (réserve R-K6-3) — site de livraison d’une location, lien d’une facture hors affaire, copie figée à l’émission, signal, annulation de la location, fiche, droits';

// Messages exacts (apostrophe typographique), relevés dans le code du lot (contratsRecurrents/location.ts, locationFactures.ts ;
// factures/locationFinancee.ts, metier.ts) et dans le code existant qu'il réemploie (clients/siteRenseigne.ts, routes du
// brouillon et des contrats).
const REFUS = {
  garde: REFUS_BANC.garde,
  authentification: REFUS_BANC.authentification,
  session: REFUS_BANC.session,
  factureIntrouvable: REFUS_BANC.factureIntrouvable,
  // Site de livraison.
  siteForme: 'Le site de livraison est un site du client locataire, choisi dans sa liste, ou vide.',
  siteIntrouvable: 'Site de livraison introuvable parmi les sites du client locataire.',
  champsLocation: 'Le financeur, le numéro de dossier, le loyer indicatif et le site de livraison ne concernent qu’une location financée.',
  siteCopie: 'Une ou plusieurs factures émises et non annulées ont déjà copié ce site comme lieu : il ne se corrige qu’une fois chacune annulée par son avoir total (une facture émise à 0,00 € ne compte pas ; une facture émise ne change pas ; une facture qui a reçu un règlement ou un avoir partiel ne peut plus être annulée).',
  contratInchange: 'Le contrat est inchangé.',
  // Lien de la facture.
  horsAffaire: 'La location financée ne se lie qu’à une facture hors affaire, adressée à son financeur.',
  locationIntrouvable: 'Location financée introuvable pour ce client : la facture doit être adressée au financeur de la location.',
  locationAnnulee: 'Une location financée annulée ne reçoit pas de facture.',
  financeurParticulier: 'La fiche client de ce financeur est celle d’un particulier : elle ne reçoit pas la facture d’une location financée.',
  forme: 'Choisissez la location financée dans la liste, ou aucune.',
  brouillonInchange: MESSAGES.inchange,
  seulBrouillon: MESSAGES.seulBrouillon,
  cles: MESSAGES.cles,
  vide: MESSAGES.vide,
  // Émission (garde contre une écriture directe en base).
  emissionLocationAnnulee: 'La location financée liée à ce brouillon est annulée : retirez le lien avant d’émettre.',
  // Annulation de la location.
  annulationFacturee: 'Cette location a une facture au financeur non annulée : retirez le lien de son brouillon (écran Factures), ou annulez par un avoir la facture émise. La location peut aussi se clôturer, une fois son site de livraison renseigné.',
};
// Messages des déclencheurs de la migration 20261226000000_location_facture_financeur (SQLSTATE 23514).
const BASE = {
  siteAutreClient: 'Location financée : le site de livraison doit être un site du client locataire.',
  lienType: 'Facture : le lien vise une location financée.',
  lienFinanceur: 'Facture : la location financée liée doit avoir pour financeur le client de la facture.',
  lienAnnulee: 'Facture : un brouillon ne se lie pas à une location financée annulée.',
  annulation: 'Location financée : elle a une facture au financeur non annulée.',
  figee: MESSAGES.figee,
};
// Signal du brouillon (factures/locationFinancee.ts, SIGNAL_LIVRAISON_LOCATION ; texte changé par le lot du refus sans site,
// CE-1055-1, pour dire le refus).
const SIGNAL = {
  SANS_SITE: 'Adresse de livraison absente : la location financée liée n’a pas de site de livraison ; renseignez-le sur la location (écran Contrats récurrents) : sans lui, Iris refuse d’émettre cette facture en livraison de biens (catégorie B ou M).',
  SANS_LIEN: 'Ce client est le financeur d’une location financée : si cette facture lui vend le matériel d’une location, liez-la à cette location pour imprimer l’adresse de livraison chez le locataire.',
};
// Sites du locataire. Le site français porte un complément ; le site belge, un pays autre que la France (imprimé en toutes
// lettres, « Belgique », et non « BE »).
const SITE_FR = { nom: 'TEST Dépôt du locataire K-6d-1', adresse: '8 allée des Travaux', complementAdresse: 'Porte 2', codePostal: '50000', ville: 'Saint-Lô' };
const SITE_BE = { nom: 'TEST Agence belge du locataire K-6d-1', adresse: '12 rue du Chantier', complementAdresse: 'Bâtiment B', codePostal: '1000', ville: 'Bruxelles', codePays: 'BE' };
const LIVRAISON = 'Adresse de livraison';
const LIVRAISON_FR = `${LIVRAISON} : 8 allée des Travaux, Porte 2, 50000 Saint-Lô`;
const LIVRAISON_BE = `${LIVRAISON} : 12 rue du Chantier, Bâtiment B, 1000 Bruxelles, Belgique`;
// Clés d'une pièce de la fiche d'une location (locationFactures.ts, piecesDuFinanceur).
const CLES_PIECE_FICHE = ['dateEmission', 'id', 'numero', 'statut', 'type'];
const CLES_SITE = ['adresse', 'codePays', 'codePostal', 'complementAdresse', 'id', 'nom', 'ville'];
const trie = (liste) => [...liste].sort();
const occurrences = (texte, motif) => texte.split(motif).length - 1;

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k6d1');
    const o = outilsFe2c(b);
    const ADMIS = [...ADMINISTRATION, ...ASSISTANTES];
    const auteur = (code) => (code === 'SA' ? b.secours : b.comptes[code]);

    // --- Dossier : un financeur (fiche client complète), un locataire et ses deux sites de livraison ---
    const dossier = async (libelle) => {
      const financeurClient = await b.nouveauClient(`K-6d-1 financeur ${libelle}`);
      const financeur = await b.ok(b.appeler('post', '/financeurs', { clientId: financeurClient.id }), 201);
      const locataire = await b.nouveauClient(`K-6d-1 locataire ${libelle}`);
      const siteFr = await b.ok(b.appeler('post', `/clients/${locataire.id}/sites`, SITE_FR), 201);
      const siteBe = await b.ok(b.appeler('post', `/clients/${locataire.id}/sites`, SITE_BE), 201);
      return { financeur, financeurClient, locataire, siteFr, siteBe };
    };
    const corpsLocation = (d, extra = {}) => ({
      clientId: d.locataire.id, type: 'LOCATION', libelle: `TEST Location K-6d-1 ${b.suffixe()}`, dateDebut: '15-01-2027', dateSignature: '20-12-2026',
      periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 36, financeurId: d.financeur.id, numeroDossier: `TEST-K6D-${b.suffixe()}`, loyerHt: '1234,56', ...extra,
    });
    const creerLocation = (d, extra = {}, auth = b.par('SA')) => b.ok(b.appeler('post', '/contrats-recurrents', corpsLocation(d, extra), auth), 201);
    const modifierLocation = (id, corps, auth = b.par('SA')) => b.appeler('patch', `/contrats-recurrents/${id}`, { motif: 'TEST K-6d-1 site de livraison', ...corps }, auth);
    const changerStatut = (id, statut, auth = b.par('SA')) => b.appeler('patch', `/contrats-recurrents/${id}/statut`, { statut, motif: `TEST K-6d-1 passage à ${statut}` }, auth);
    const ficheLocation = (id, auth = b.par('SA')) => b.ok(b.appeler('get', `/contrats-recurrents/${id}`, undefined, auth));
    const lisible = (location) => `« ${location.libelle} », dossier n° ${location.numeroDossier}`;

    // --- Factures au financeur ---
    const ARTICLE = (prix = 1000, quantite = 1) => ({ designation: `TEST K-6d-1 matériel loué ${b.suffixe()}`, nature: 'ARTICLE', quantite, prixUnitaireHt: prix, tauxTva: 20 });
    const PRESTATION = (prix = 100) => ({ designation: `TEST K-6d-1 mise en service ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: prix, tauxTva: 20 });
    // `locationId` absent : aucune clé envoyée ; sinon la valeur envoyée telle quelle.
    const corpsFacture = (client, locationId, { lignes = [ARTICLE()], ...extra } = {}) => ({
      clientId: client.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST K-6d-1 vente du matériel au financeur', lignes,
      ...(locationId === undefined ? {} : { locationFinanceeId: locationId }), ...extra,
    });
    const creerFacture = (client, locationId, options = {}, auth = b.par('SA')) => b.appeler('post', '/factures', corpsFacture(client, locationId, options), auth);
    const brouillon = async (client, locationId, options = {}, auth = b.par('SA')) => b.ok(creerFacture(client, locationId, options, auth), 201);
    const emise = async (client, locationId, options = {}, auth = b.par('SA')) => b.emise((await brouillon(client, locationId, options, auth)).id, auth);
    const patchBrouillon = (id, corps, auth = b.par('SA')) => b.modifierBrouillon(id, corps, auth);
    const avoirTotal = async (id, auth = b.par('SA')) => (await b.ok(b.avoirTotal(id, auth))).avoir;
    const avoirPartiel = (id, lignes, auth = b.par('SA')) => b.ok(b.avoirPartiel(id, lignes, auth), 201);

    // --- Lectures en base (SQL brut) ---
    const lienEnBase = async (id) => (await b.sql.query('SELECT "locationFinanceeId" FROM "Facture" WHERE "id" = $1', [id])).rows[0].locationFinanceeId;
    const siteEnBase = async (id) => (await b.sql.query('SELECT "siteLivraisonId" FROM "ContratRecurrent" WHERE "id" = $1', [id])).rows[0].siteLivraisonId;
    const statutContrat = async (id) => (await b.sql.query('SELECT "statut" FROM "ContratRecurrent" WHERE "id" = $1', [id])).rows[0].statut;
    const journalContrat = (id) => b.prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const listeFactures = async (auth = b.par('SA')) => b.ok(b.appeler('get', '/factures', undefined, auth));
    const signalDe = async (id, auth = b.par('SA')) => {
      const piece = (await listeFactures(auth)).find((f) => f.id === id);
      assert.ok(piece, `pièce ${id} absente de la liste`);
      assert.ok(Object.hasOwn(piece, 'signalLivraison'), `${id} : clé signalLivraison absente`);
      return piece.signalLivraison;
    };
    // Site tel que la location le rend (CONTRAT_RECURRENT_INCLUDE.siteLivraison).
    const siteRendu = (site) => ({ id: site.id, nom: site.nom, adresse: site.adresse, complementAdresse: site.complementAdresse ?? null, codePostal: site.codePostal, ville: site.ville, codePays: site.codePays });
    // Lieu du modèle canonique (BG-15 : BT-75, BT-76, BT-77, BT-78, BT-80).
    const lieuCanonique = (site) => ({ ligne1: site.adresse, ligne2: site.complementAdresse ?? null, ville: site.ville, codePostal: site.codePostal, codePays: site.codePays });
    // Écriture admise : réponse, tables changées, entrées nouvelles du journal des factures et du journal des contrats.
    const ecriture = async (appel, statut, quoi) => {
      const avant = await b.empreinte();
      const factures = new Set((await b.prisma.journalFacture.findMany({ select: { id: true } })).map((e) => e.id));
      const contrats = new Set((await b.prisma.journalSaisieChantier.findMany({ select: { id: true } })).map((e) => e.id));
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      const tables = tablesChangees(avant, await b.empreinte());
      const journalFacture = (await b.prisma.journalFacture.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).filter((e) => !factures.has(e.id));
      const journalContrats = (await b.prisma.journalSaisieChantier.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).filter((e) => !contrats.has(e.id));
      return { res, tables, journalFacture, journalContrats };
    };
    // Essai SQL annulé : [code, contrainte ou message] de l'erreur PostgreSQL, ou null.
    const erreurSql = async (requetes) => {
      const e = await b.essaiSql(requetes);
      return e && [e.code, e.constraint ?? e.message];
    };
    let cleIntegration = null;
    const cle = async () => {
      if (!cleIntegration) {
        const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
        cleIntegration = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-6d-1 ${b.suffixe()}`, scopes }), 201);
      }
      return b.entete(cleIntegration.apiKey);
    };
    const modules = {};
    const charger = async () => {
      modules.mc ??= await import('../dist/src/domaines/factures/modeleCanonique.js');
      modules.sig ??= await import('../dist/src/domaines/factures/signalFactureElectronique.js');
      return modules;
    };

    // ==================================================================================================================
    // Modèle (migration 20261226000000_location_facture_financeur).
    // ==================================================================================================================

    // Écarte : une migration absente ; une colonne obligatoire ou avec une valeur par défaut (une facture ou un contrat d'avant
    // le lot en recevrait une, règle 4) ; une clé étrangère en cascade (supprimer un site ou une location effacerait le lien
    // d'une facture émise) ; une contrainte ou un déclencheur absent ou désactivé.
    test('modèle : migration appliquée ; siteLivraisonId et locationFinanceeId facultatifs, sans valeur par défaut, clés étrangères RESTRICT ; deux contraintes CHECK et trois déclencheurs actifs', async () => {
      const { rows: migration } = await b.sql.query(`SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '20261226000000_location_facture_financeur'`);
      assert.equal(migration.length, 1, 'migration du lot enregistrée');
      assert.ok(migration[0].finished_at && !migration[0].rolled_back_at, 'migration terminée');
      const { rows: colonnes } = await b.sql.query(`SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns
        WHERE (table_name, column_name) IN (('ContratRecurrent', 'siteLivraisonId'), ('Facture', 'locationFinanceeId')) ORDER BY 1`);
      assert.deepEqual(colonnes.map((c) => [c.table_name, c.column_name, c.data_type, c.is_nullable, c.column_default]), [
        ['ContratRecurrent', 'siteLivraisonId', 'text', 'YES', null], ['Facture', 'locationFinanceeId', 'text', 'YES', null],
      ]);
      const { rows: cles } = await b.sql.query(`SELECT conname::text AS nom, confdeltype::text AS suppression, confrelid::regclass::text AS cible FROM pg_constraint
        WHERE conname IN ('ContratRecurrent_siteLivraisonId_fkey', 'Facture_locationFinanceeId_fkey') ORDER BY 1`);
      assert.deepEqual(cles.map((c) => [c.nom, c.suppression, c.cible]), [
        ['ContratRecurrent_siteLivraisonId_fkey', 'r', '"ClientSite"'], ['Facture_locationFinanceeId_fkey', 'r', '"ContratRecurrent"'],
      ], 'clés étrangères en RESTRICT');
      const { rows: checks } = await b.sql.query(`SELECT conname::text AS nom FROM pg_constraint WHERE conname IN ('ContratRecurrent_siteLivraison_location_check', 'Facture_locationFinancee_origine_check') AND contype = 'c' ORDER BY 1`);
      assert.deepEqual(checks.map((c) => c.nom), ['ContratRecurrent_siteLivraison_location_check', 'Facture_locationFinancee_origine_check']);
      const { rows: declencheurs } = await b.sql.query(`SELECT c.relname::text AS t, tg.tgname::text AS nom, tg.tgenabled::text AS etat FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
        WHERE NOT tg.tgisinternal AND tg.tgname = ANY($1) ORDER BY 2`, [['contrat_recurrent_site_livraison', 'facture_location_financee', 'contrat_recurrent_annulation_location_facturee']]);
      assert.deepEqual(declencheurs.map((d) => [d.t, d.nom, d.etat]), [
        ['ContratRecurrent', 'contrat_recurrent_annulation_location_facturee', 'O'], ['ContratRecurrent', 'contrat_recurrent_site_livraison', 'O'], ['Facture', 'facture_location_financee', 'O'],
      ]);
    });

    // ==================================================================================================================
    // 1. Site de livraison d'une location (choix par défaut 1 ; B1 du contrôle avant le lot).
    // ==================================================================================================================

    // Chaque compte admis crée une location avec le site de livraison de son choix. Écarte : un site ignoré en silence ; un site
    // rendu sans son adresse (l'écran K-6d-2 l'affiche) ; un « après » du journal sans le site ; une autre table écrite ; une
    // fiche, une liste ou un journal sans le site ; une fiche sans la liste (vide) de ses factures au financeur ; un site posé
    // d'office quand il n'est pas envoyé.
    test('création d’une location avec un site de livraison du locataire par chaque compte admis : 201, site relu en base et rendu avec son adresse, entrée CREATION qui le porte ; fiche (factures au financeur vides), liste et journal le portent ; sans site, null', async () => {
      const d = await dossier('création');
      for (const [i, code] of ADMIS.entries()) {
        const site = i % 2 ? d.siteBe : d.siteFr;
        const { res, tables, journalContrats } = await ecriture(() => b.appeler('post', '/contrats-recurrents', corpsLocation(d, { siteLivraisonId: site.id }), b.par(code)), 201, `création par ${code}`);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : seuls le contrat et son journal sont écrits`);
        assert.equal(res.body.siteLivraisonId, site.id, `${code} : identifiant rendu`);
        assert.deepEqual(res.body.siteLivraison, siteRendu(site), `${code} : site rendu avec son adresse`);
        assert.deepEqual(trie(Object.keys(res.body.siteLivraison)), CLES_SITE, `${code} : clés du site`);
        assert.equal(await siteEnBase(res.body.id), site.id, `${code} : site en base`);
        assert.equal(journalContrats.length, 1, `${code} : une entrée`);
        assert.deepEqual([journalContrats[0].action, journalContrats[0].auteurId, journalContrats[0].apres.siteLivraisonId, journalContrats[0].apres.siteLivraison],
          ['CREATION', auteur(code).id, site.id, siteRendu(site)], `${code} : l’entrée CREATION porte le site`);
        const fiche = await ficheLocation(res.body.id, b.par(code));
        assert.deepEqual([fiche.siteLivraisonId, fiche.siteLivraison, fiche.facturesFinanceur], [site.id, siteRendu(site), []], `${code} : fiche`);
        const liste = await b.ok(b.appeler('get', '/contrats-recurrents', undefined, b.par(code)));
        assert.deepEqual(liste.find((c) => c.id === res.body.id).siteLivraison, siteRendu(site), `${code} : liste`);
        const journal = await b.ok(b.appeler('get', `/contrats-recurrents/${res.body.id}/journal-saisies`, undefined, b.par(code)));
        assert.deepEqual(journal.map((e) => [e.action, e.apres.siteLivraison]), [['CREATION', siteRendu(site)]], `${code} : journal lu`);
      }
      for (const [quoi, extra] of [['clé absente', {}], ['vide', { siteLivraisonId: '' }], ['espaces', { siteLivraisonId: '   ' }], ['null', { siteLivraisonId: null }]]) {
        const c = await creerLocation(d, extra);
        assert.deepEqual([c.siteLivraisonId, c.siteLivraison, await siteEnBase(c.id)], [null, null, null], `sans site (${quoi})`);
      }
    });

    // Écarte : le site d'un autre client admis (adresse d'un tiers imprimée chez le financeur) ; un site inconnu admis ou rendu
    // 500 ; une forme invalide lue comme vide ; un refus réservé à un type de compte ; un refus qui écrirait.
    test('création refusée sans rien écrire : site d’un autre client, du financeur ou inconnu (404), forme invalide (nombre, objet, plus de 100 caractères : 400)', async () => {
      const d = await dossier('création refusée');
      const autre = await b.nouveauClient('K-6d-1 autre client');
      const siteAutre = await b.ok(b.appeler('post', `/clients/${autre.id}/sites`, { ...SITE_FR, nom: 'TEST Site d’un tiers K-6d-1' }), 201);
      const siteFinanceur = (await b.sql.query('SELECT "id" FROM "ClientSite" WHERE "clientId" = $1', [d.financeurClient.id])).rows[0].id;
      for (const code of ['SA', 'AT']) {
        for (const [quoi, valeur, statut, message] of [
          ['site d’un autre client', siteAutre.id, 404, REFUS.siteIntrouvable], ['site du financeur', siteFinanceur, 404, REFUS.siteIntrouvable],
          ['site inconnu', randomUUID(), 404, REFUS.siteIntrouvable], ['nombre', 12, 400, REFUS.siteForme], ['objet', { id: d.siteFr.id }, 400, REFUS.siteForme],
          ['101 caractères', 'x'.repeat(101), 400, REFUS.siteForme], ['booléen', true, 400, REFUS.siteForme],
        ]) await b.refuse(() => b.appeler('post', '/contrats-recurrents', corpsLocation(d, { siteLivraisonId: valeur }), b.par(code)), statut, message, `${code} : ${quoi}`);
      }
    });

    // REFUS_CHAMPS_LOCATION (K-6b, étendu par K-6d-1). Écarte : un site accepté ou ignoré en silence sur un abonnement ou une
    // maintenance (la base le refuserait : ContratRecurrent_siteLivraison_location_check) ; un site vide refusé à la création
    // (formulaire commun). À la modification, la clé même est refusée (comme le loyer vide, K-6a).
    test('abonnement et maintenance : site de livraison non vide refusé 400 à la création, toute valeur refusée 400 à la modification, au nouveau texte, sans rien écrire ; vide admis à la création, rien n’est gardé', async () => {
      const d = await dossier('autre type');
      for (const type of ['ABONNEMENT', 'MAINTENANCE']) {
        for (const code of ['SA', 'AT']) {
          await b.refuse(() => b.appeler('post', '/contrats-recurrents', avecOptionsCycleDeVie({
            clientId: d.locataire.id, type, libelle: `TEST ${type} K-6d-1 ${b.suffixe()}`, dateDebut: '01-01-2027', periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
            dureeEngagementMois: null, tauxRemise: null, lignes: [], siteLivraisonId: d.siteFr.id,
          }, d.locataire.typeClient), b.par(code)), 400, REFUS.champsLocation, `${type}, ${code} : création avec un site`);
        }
        const contrat = await b.creerContrat({ client: d.locataire, type, dateDebut: '01-01-2027', siteLivraisonId: '' });
        assert.deepEqual([contrat.siteLivraisonId, contrat.siteLivraison, await siteEnBase(contrat.id)], [null, null, null], `${type} : site vide admis, rien gardé`);
        for (const [quoi, valeur] of [['site', d.siteFr.id], ['vide', ''], ['null', null]]) {
          await b.refuse(() => modifierLocation(contrat.id, { siteLivraisonId: valeur }), 400, REFUS.champsLocation, `${type} : modification, ${quoi}`);
        }
      }
    });

    // Choix par défaut 5 et B1 : sans facture émise liée, le site se renseigne et se corrige (site → autre site, site → vide),
    // avec un motif, journalisé ; un brouillon lié ne bloque pas. Écarte : une correction refusée sans facture émise (B1 ne
    // bloque qu'une copie faite) ; un brouillon compté comme une facture émise ; une entrée sans l'avant ou l'après du site ; un
    // site d'un autre client admis à la modification ; une demande sans effet journalisée.
    test('modification du site sans facture émise liée, par chaque compte admis : renseigné (vide → site), corrigé (site → autre site, site → vide, même avec un brouillon lié), entrée MODIFICATION (avant, après, motif) ; refus : site d’un autre client 404, forme 400, même site ou vide → vide 409', async () => {
      const d = await dossier('modification');
      const autre = await b.nouveauClient('K-6d-1 autre client, modification');
      const siteAutre = await b.ok(b.appeler('post', `/clients/${autre.id}/sites`, { ...SITE_BE, nom: 'TEST Site d’un tiers K-6d-1' }), 201);
      const location = await creerLocation(d);
      // Un brouillon lié, jamais émis dans ce test : il ne bloque aucune correction.
      await brouillon(d.financeurClient, location.id);
      const etapes = [['SA', d.siteFr], ['AD', d.siteBe], ['AD-COM', null], ['DIR', d.siteBe], ['AT', d.siteFr], ['AT2', null]];
      let avantSite = null;
      for (const [code, site] of etapes) {
        const motif = `TEST K-6d-1 site par ${code}`;
        const { res, tables, journalContrats } = await ecriture(() => modifierLocation(location.id, { siteLivraisonId: site?.id ?? null, motif: `  ${motif} ` }, b.par(code)), 200, `${code} → ${site?.nom ?? 'vide'}`);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : seuls le contrat et son journal sont écrits`);
        assert.deepEqual([res.body.siteLivraisonId, res.body.siteLivraison, await siteEnBase(location.id)], [site?.id ?? null, site ? siteRendu(site) : null, site?.id ?? null], `${code} : site`);
        assert.equal(journalContrats.length, 1, `${code} : une entrée`);
        const e = journalContrats[0];
        assert.deepEqual([e.action, e.motif, e.auteurId], ['MODIFICATION', motif, auteur(code).id], `${code} : entrée`);
        assert.deepEqual([e.avant.siteLivraison, e.apres.siteLivraison], [avantSite ? siteRendu(avantSite) : null, site ? siteRendu(site) : null], `${code} : avant et après du site`);
        avantSite = site;
      }
      // Fin des étapes : site vide.
      for (const code of ['SA', 'AT']) {
        for (const [quoi, valeur, statut, message] of [
          ['site d’un autre client', siteAutre.id, 404, REFUS.siteIntrouvable], ['site inconnu', randomUUID(), 404, REFUS.siteIntrouvable],
          ['nombre', 7, 400, REFUS.siteForme], ['101 caractères', 'y'.repeat(101), 400, REFUS.siteForme], ['vide, déjà vide', '', 409, REFUS.contratInchange], ['null, déjà vide', null, 409, REFUS.contratInchange],
        ]) await b.refuse(() => modifierLocation(location.id, { siteLivraisonId: valeur }, b.par(code)), statut, message, `${code} : ${quoi}`);
      }
      await b.ok(modifierLocation(location.id, { siteLivraisonId: d.siteFr.id }));
      await b.refuse(() => modifierLocation(location.id, { siteLivraisonId: d.siteFr.id }), 409, REFUS.contratInchange, 'même site');
      await b.refuse(() => modifierLocation(location.id, { siteLivraisonId: ` ${d.siteFr.id} ` }), 409, REFUS.contratInchange, 'même site, entouré d’espaces');
    });

    // B1 (règle de V-2, V-2/R) : dès qu'une facture émise liée a copié le site comme lieu, il ne se corrige plus, ni vers un autre
    // site ni vers vide, jusqu'à l'avoir d'annulation total de chacune ; une facture qui a reçu un avoir partiel (elle ne
    // s'annule plus) bloque toujours ; une facture en catégorie S copie aussi le lieu (BG-15) et bloque de même. Écarte : une garde
    // limitée aux factures B ; un avoir d'annulation, ou la facture annulée, qui bloquerait encore ; un avoir partiel ignoré ; une
    // correction admise qui changerait la copie d'une facture émise ; un refus qui écrirait ; un refus réservé à un compte.
    test('B1 : site copié par une facture émise liée (B ou S) : correction refusée 409 vers un autre site ou vers vide, par l’administration et l’assistante technique, sans rien écrire ; admise après l’avoir d’annulation total ; la facture et son avoir gardent l’ancien lieu ; un avoir partiel ne lève pas le refus', async () => {
      const d = await dossier('B1');
      const location = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const f = await emise(d.financeurClient, location.id, { lignes: [PRESTATION(250)] });
      assert.deepEqual(await o.lieu(f.id), o.lieuDuSite(d.siteFr), 'facture S : lieu copié');
      for (const code of ['SA', 'AD', 'AT']) {
        for (const [quoi, valeur] of [['autre site', d.siteBe.id], ['vide', null], ['chaîne vide', '']]) {
          await b.refuse(() => modifierLocation(location.id, { siteLivraisonId: valeur }, b.par(code)), 409, REFUS.siteCopie, `${code} : ${quoi}`);
        }
      }
      // Une autre modification de la location reste admise (B1 ne fige que le site).
      assert.equal((await b.ok(modifierLocation(location.id, { loyerHt: '99,99', motif: 'TEST K-6d-1 loyer revu' }))).loyerHt, 99.99, 'le loyer se modifie toujours');
      const avoir = await avoirTotal(f.id);
      const { res } = await ecriture(() => modifierLocation(location.id, { siteLivraisonId: d.siteBe.id }, b.par('AT')), 200, 'correction après l’avoir total');
      assert.equal(res.body.siteLivraisonId, d.siteBe.id);
      for (const [quoi, id] of [['facture annulée', f.id], ['avoir d’annulation', avoir.id]]) assert.deepEqual(await o.lieu(id), o.lieuDuSite(d.siteFr), `${quoi} : ancien lieu gardé`);
      // Seconde facture (B), émise sur le site corrigé, puis créditée en partie : elle bloque toujours.
      const f2 = await emise(d.financeurClient, location.id, { lignes: [ARTICLE(500)] });
      assert.deepEqual(await o.lieu(f2.id), o.lieuDuSite(d.siteBe), 'seconde facture : site corrigé copié');
      await avoirPartiel(f2.id, [{ designation: 'TEST K-6d-1 avoir partiel', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }]);
      await b.refuse(() => modifierLocation(location.id, { siteLivraisonId: d.siteFr.id }), 409, REFUS.siteCopie, 'facture créditée en partie : refus');
      await b.refuse(() => modifierLocation(location.id, { siteLivraisonId: null }, b.par('AT2')), 409, REFUS.siteCopie, 'facture créditée en partie : vers vide');
    });

    // B1, V-2/R0 et lecture C3 de V-2 : une facture émise sans lieu copié (location sans site à l'émission) ne bloque pas, et
    // le site se renseigne de vide à tout moment ; une facture émise à 0,00 € qui a copié le lieu ne bloque pas non plus. Depuis
    // CE-1055-1, la facture émise sans site est une facture S (une B y serait refusée). Écarte :
    // un blocage par toute facture émise liée (lieu ou non) ; un blocage par une facture à 0,00 € (elle ne s'annule pas : le site
    // resterait figé sans voie) ; une correction qui toucherait la copie de la facture à 0,00 €.
    test('B1 : une facture émise liée sans lieu copié ne bloque ni le renseignement ni la correction du site ; une facture émise à 0,00 € qui l’a copié ne bloque pas, et garde l’ancien lieu', async () => {
      const d = await dossier('B1 sans lieu');
      const location = await creerLocation(d);
      const sansLieu = await emise(d.financeurClient, location.id, { lignes: [PRESTATION(250)] });
      assert.deepEqual(await o.lieu(sansLieu.id), LIEU_NUL, 'émise sans site (S) : aucun lieu');
      assert.equal((await b.ok(modifierLocation(location.id, { siteLivraisonId: d.siteFr.id }))).siteLivraisonId, d.siteFr.id, 'renseigné de vide malgré une facture émise');
      const zero = await emise(d.financeurClient, location.id, { lignes: [ARTICLE(0)] });
      assert.deepEqual([(await b.facture(zero.id)).totalTtc, await o.lieu(zero.id)], ['0.00', o.lieuDuSite(d.siteFr)], 'facture à 0,00 € : lieu copié');
      assert.equal((await b.ok(modifierLocation(location.id, { siteLivraisonId: d.siteBe.id }, b.par('AT')))).siteLivraisonId, d.siteBe.id, 'corrigé malgré la facture à 0,00 €');
      assert.equal((await b.ok(modifierLocation(location.id, { siteLivraisonId: null }))).siteLivraisonId, null, 'vidé malgré la facture à 0,00 €');
      assert.deepEqual(await o.lieu(zero.id), o.lieuDuSite(d.siteFr), 'la facture à 0,00 € garde l’ancien lieu');
      assert.deepEqual(await o.lieu(sansLieu.id), LIEU_NUL, 'la facture sans lieu reste sans lieu');
    });

    // Gardes de la base. Écarte : une garde de l'API seule (une écriture directe poserait le site d'un tiers, ou un site sur un
    // abonnement) ; un site supprimé sous une location (la clé RESTRICT le refuse) ; une garde trop large (témoins admis).
    test('base : site d’un autre client refusé sur une location (déclencheur, insertion et mise à jour), site refusé sur un abonnement (CHECK), suppression d’un site de livraison refusée (RESTRICT) ; témoins admis', async () => {
      const d = await dossier('base, site');
      const autre = await b.nouveauClient('K-6d-1 autre client, base');
      const siteAutre = await b.ok(b.appeler('post', `/clients/${autre.id}/sites`, { ...SITE_FR, nom: 'TEST Site d’un tiers K-6d-1' }), 201);
      const location = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const abonnement = await b.creerContrat({ client: d.locataire, dateDebut: '01-01-2027' });
      const maj = (id, siteId) => ['UPDATE "ContratRecurrent" SET "siteLivraisonId" = $2 WHERE "id" = $1', [id, siteId]];
      assert.deepEqual(await erreurSql([maj(location.id, siteAutre.id)]), ['23514', BASE.siteAutreClient], 'mise à jour : site d’un autre client');
      const copie = [`INSERT INTO "ContratRecurrent" SELECT (jsonb_populate_record(NULL::"ContratRecurrent", to_jsonb(c) || jsonb_build_object('id', $2::text, 'numeroDossier', $3::text, 'siteLivraisonId', $4::text))).* FROM "ContratRecurrent" c WHERE c."id" = $1`];
      assert.deepEqual(await erreurSql([[copie[0], [location.id, randomUUID(), `TEST-K6D-SQL-${b.suffixe()}`, siteAutre.id]]]), ['23514', BASE.siteAutreClient], 'insertion : site d’un autre client');
      assert.equal(await erreurSql([[copie[0], [location.id, randomUUID(), `TEST-K6D-SQL-${b.suffixe()}`, d.siteBe.id]]]), null, 'témoin : insertion avec un site du locataire');
      assert.deepEqual(await erreurSql([maj(abonnement.id, d.siteFr.id)]), ['23514', 'ContratRecurrent_siteLivraison_location_check'], 'abonnement : site refusé');
      assert.equal(await erreurSql([maj(location.id, d.siteBe.id)]), null, 'témoin : autre site du locataire');
      assert.equal(await erreurSql([maj(location.id, null)]), null, 'témoin : site retiré');
      assert.deepEqual(await erreurSql([['DELETE FROM "ClientSite" WHERE "id" = $1', [d.siteFr.id]]]), ['23503', 'ContratRecurrent_siteLivraisonId_fkey'], 'site de livraison supprimé');
      assert.equal(await siteEnBase(location.id), d.siteFr.id, 'essais annulés');
    });

    // ==================================================================================================================
    // 2. Lien d'une facture hors affaire à la location (Q-K6-3 ; choix par défaut 2 et 4).
    // ==================================================================================================================

    // Chaque compte admis crée un brouillon lié. Journal : la location désignée par son libellé et son numéro de dossier, jamais
    // par son identifiant. Écarte : un lien ignoré en silence ; un journal muet sur le lien, ou qui écrirait l'identifiant ; une
    // autre table écrite ; une location clôturée refusée (seule l'annulée l'est, choix par défaut 4) ; un lien vide lu comme une
    // location.
    test('création d’un brouillon hors affaire lié par chaque compte admis : 201, lien relu en base, entrée CREATION_BROUILLON « Origine HORS_AFFAIRE ; Location financée : « libellé », dossier n° … », sans l’identifiant ; location clôturée admise ; lien vide ou null : aucun lien', async () => {
      const d = await dossier('lien');
      const location = await creerLocation(d);
      for (const code of ADMIS) {
        const { res, tables, journalFacture } = await ecriture(() => creerFacture(d.financeurClient, location.id, {}, b.par(code)), 201, `création par ${code}`);
        assert.deepEqual(tables, ['Facture', 'FactureLigne', 'FactureVentilationTva', 'JournalFacture'], `${code} : tables écrites`);
        assert.deepEqual([res.body.locationFinanceeId, res.body.statut, res.body.origine], [location.id, 'BROUILLON', 'HORS_AFFAIRE'], `${code} : réponse`);
        assert.equal(await lienEnBase(res.body.id), location.id, `${code} : lien en base`);
        assert.equal(journalFacture.length, 1, `${code} : une entrée`);
        assert.deepEqual([journalFacture[0].action, journalFacture[0].acteurId, journalFacture[0].detail], ['CREATION_BROUILLON', auteur(code).id, `Origine HORS_AFFAIRE ; Location financée : ${lisible(location)}`], `${code} : entrée`);
        assert.ok(!journalFacture[0].detail.includes(location.id), `${code} : l’identifiant de la location n’est pas au journal`);
      }
      // Location clôturée avec son site de livraison, qu'exige sa clôture (réponse de Nelson du 26-12-2026, « Refuser la clôture
      // sans adresse ») ; le site ne change rien au lien.
      const close = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      await b.ok(changerStatut(close.id, 'TERMINE'));
      assert.equal((await brouillon(d.financeurClient, close.id)).locationFinanceeId, close.id, 'location clôturée : lien admis');
      for (const valeur of ['', '  ', null]) {
        const f = await brouillon(d.financeurClient, valeur);
        assert.deepEqual([f.locationFinanceeId, await lienEnBase(f.id)], [null, null], `lien ${JSON.stringify(valeur)} : aucun`);
        assert.deepEqual((await b.journalEnBase(f.id)).map((e) => e.detail), ['Origine HORS_AFFAIRE'], `lien ${JSON.stringify(valeur)} : journal d’avant le lot`);
      }
    });

    // Écarte : un lien sur une facture d'une autre origine (la base le refuserait) ; une location d'un autre financeur, ou d'un
    // autre type, liée à la facture (l'adresse d'un autre locataire serait imprimée) ; une location annulée liée ; une fiche du
    // financeur devenue celle d'un particulier admise ; une facture adressée au locataire plutôt qu'au financeur ; un refus qui
    // écrirait ; un refus réservé à un type de compte.
    test('création refusée sans rien écrire : autre origine que hors affaire (400), forme invalide (400), location d’un autre financeur, adressée au locataire, d’un autre type ou inconnue (404), location annulée (409), fiche client du financeur passée en particulier (409)', async () => {
      const d = await dossier('lien refusé');
      const d2 = await dossier('lien refusé, autre financeur');
      const location = await creerLocation(d);
      const locationAutre = await creerLocation(d2);
      const annulee = await creerLocation(d);
      await b.ok(changerStatut(annulee.id, 'ANNULE'));
      const abonnement = await b.creerContrat({ client: d.financeurClient, dateDebut: '01-01-2027' });
      const intervention = await o.intervention(d.financeurClient);
      const contrat = await o.contrat(d.financeurClient);
      for (const code of ['SA', 'AT']) {
        const auth = b.par(code);
        for (const [quoi, appel, statut, message] of [
          ['origine intervention', () => creerFacture(d.financeurClient, location.id, { origine: 'INTERVENTION', interventionId: intervention.id, motifHorsAffaire: undefined }, auth), 400, REFUS.horsAffaire],
          ['origine contrat', () => creerFacture(d.financeurClient, location.id, { origine: 'CONTRAT', contratMaintenanceId: contrat.id, motifHorsAffaire: undefined }, auth), 400, REFUS.horsAffaire],
          ['nombre', () => creerFacture(d.financeurClient, 42, {}, auth), 400, REFUS.forme],
          ['objet', () => creerFacture(d.financeurClient, { id: location.id }, {}, auth), 400, REFUS.forme],
          ['101 caractères', () => creerFacture(d.financeurClient, 'z'.repeat(101), {}, auth), 400, REFUS.forme],
          ['location d’un autre financeur', () => creerFacture(d.financeurClient, locationAutre.id, {}, auth), 404, REFUS.locationIntrouvable],
          ['facture adressée au locataire', () => creerFacture(d.locataire, location.id, {}, auth), 404, REFUS.locationIntrouvable],
          ['abonnement du financeur', () => creerFacture(d.financeurClient, abonnement.id, {}, auth), 404, REFUS.locationIntrouvable],
          ['location inconnue', () => creerFacture(d.financeurClient, randomUUID(), {}, auth), 404, REFUS.locationIntrouvable],
          ['location annulée', () => creerFacture(d.financeurClient, annulee.id, {}, auth), 409, REFUS.locationAnnulee],
        ]) await b.refuse(appel, statut, message, `${code} : ${quoi}`);
      }
      const typeAvant = (await b.sql.query('SELECT "typeClient" FROM "Client" WHERE "id" = $1', [d.financeurClient.id])).rows[0].typeClient;
      await b.ok(b.appeler('put', `/clients/${d.financeurClient.id}`, { typeClient: 'PARTICULIER', siren: null, tvaIntra: null }));
      try {
        for (const code of ['SA', 'AT']) await b.refuse(() => creerFacture(d.financeurClient, location.id, {}, b.par(code)), 409, REFUS.financeurParticulier, `${code} : fiche du financeur passée en particulier`);
      } finally {
        await b.ok(b.appeler('put', `/clients/${d.financeurClient.id}`, { typeClient: typeAvant, siren: d.financeurClient.siren }));
      }
      assert.equal((await brouillon(d.financeurClient, location.id)).locationFinanceeId, location.id, 'témoin : fiche revenue en entreprise, lien admis');
    });

    // Modification de l'en-tête d'un brouillon (PATCH /api/factures/:id/brouillon) : poser, changer, retirer le lien, seul ou avec
    // un autre champ. Écarte : un lien changé sans entrée, ou une entrée qui écrirait l'identifiant ; l'ancienne location absente
    // de l'avant ; un retrait refusé ; un changement vers la même location journalisé ; l'ordre des parties du détail changé.
    test('brouillon : lien posé, changé puis retiré par l’administration et l’assistante technique (sur son brouillon), seul ou avec la référence du bon de commande ; entrée MODIFICATION_BROUILLON « Location financée : avant → après », sans identifiant ; même lien 409 « Le brouillon est inchangé. »', async () => {
      const d = await dossier('brouillon');
      const l1 = await creerLocation(d);
      const l2 = await creerLocation(d);
      for (const code of ['SA', 'AT']) {
        const f = await brouillon(d.financeurClient, undefined, {}, b.par(code));
        for (const [quoi, corps, lien, detail] of [
          ['posé', { locationFinanceeId: l1.id }, l1.id, `Location financée : — → ${lisible(l1)}`],
          ['changé, avec la référence', { referenceAchat: 'BC-K6D-1', locationFinanceeId: l2.id }, l2.id, `Référence du bon de commande : — → BC-K6D-1 ; Location financée : ${lisible(l1)} → ${lisible(l2)}`],
          ['retiré', { locationFinanceeId: null }, null, `Location financée : ${lisible(l2)} → —`],
          ['reposé', { locationFinanceeId: ` ${l1.id} ` }, l1.id, `Location financée : — → ${lisible(l1)}`],
          ['retiré par une chaîne vide', { locationFinanceeId: '' }, null, `Location financée : ${lisible(l1)} → —`],
        ]) {
          const { res, tables, journalFacture } = await ecriture(() => patchBrouillon(f.id, corps, b.par(code)), 200, `${code} : ${quoi}`);
          assert.deepEqual(tables, ['Facture', 'JournalFacture'], `${code} ${quoi} : tables écrites`);
          assert.deepEqual([res.body.locationFinanceeId, await lienEnBase(f.id)], [lien, lien], `${code} ${quoi} : lien`);
          assert.equal(journalFacture.length, 1, `${code} ${quoi} : une entrée`);
          assert.deepEqual([journalFacture[0].action, journalFacture[0].acteurId, journalFacture[0].detail], ['MODIFICATION_BROUILLON', auteur(code).id, detail], `${code} ${quoi} : entrée`);
          assert.ok(![l1.id, l2.id].some((id) => journalFacture[0].detail.includes(id)), `${code} ${quoi} : aucun identifiant au journal`);
        }
        await b.refuse(() => patchBrouillon(f.id, { locationFinanceeId: null }, b.par(code)), 409, REFUS.brouillonInchange, `${code} : retrait d’un lien absent`);
        await b.ok(patchBrouillon(f.id, { locationFinanceeId: l2.id }, b.par(code)));
        await b.refuse(() => patchBrouillon(f.id, { locationFinanceeId: l2.id }, b.par(code)), 409, REFUS.brouillonInchange, `${code} : même lien`);
        await b.refuse(() => patchBrouillon(f.id, { locationFinanceeId: l2.id, referenceAchat: 'BC-K6D-1' }, b.par(code)), 409, REFUS.brouillonInchange, `${code} : même lien et même référence`);
      }
    });

    // Écarte : un lien posé sur un brouillon d'une autre origine (même à null : la clé n'y a pas de sens) ; un lien posé sur une
    // pièce émise ; une location d'un autre financeur, annulée, inconnue ou d'un autre type admise ; la fiche du financeur
    // devenue celle d'un particulier admise ; un brouillon de l'administration modifié par l'assistante technique ; une clé
    // inconnue envoyée avec le lien acceptée ; un corps vide accepté ; un refus qui écrirait.
    test('brouillon : refus sans rien écrire — brouillon d’une autre origine (400, même pour retirer), pièce émise (409), forme (400), location d’un autre financeur, inconnue ou d’un autre type (404), annulée (409), financeur passé en particulier (409), brouillon de l’administration pour l’assistante technique (404), clé inconnue (400), corps vide (400)', async () => {
      const d = await dossier('brouillon refusé');
      const d2 = await dossier('brouillon refusé, autre financeur');
      const location = await creerLocation(d);
      const locationAutre = await creerLocation(d2);
      const annulee = await creerLocation(d);
      await b.ok(changerStatut(annulee.id, 'ANNULE'));
      const abonnement = await b.creerContrat({ client: d.financeurClient, dateDebut: '01-01-2027' });
      const f = await brouillon(d.financeurClient, undefined);
      const fAt = await brouillon(d.financeurClient, undefined, {}, b.par('AT'));
      const intervention = await o.intervention(d.financeurClient);
      const surIntervention = await o.brouillon({ client: d.financeurClient, affaire: { origine: 'INTERVENTION', id: intervention.id } });
      const emiseNonLiee = await emise(d.financeurClient, undefined);
      for (const [code, cible] of [['SA', f], ['AT', fAt]]) {
        const auth = b.par(code);
        for (const [quoi, id, corps, statut, message] of [
          ['brouillon d’intervention, lien', surIntervention.id, { locationFinanceeId: location.id }, 400, REFUS.horsAffaire],
          ['brouillon d’intervention, null', surIntervention.id, { locationFinanceeId: null }, 400, REFUS.horsAffaire],
          ['pièce émise', emiseNonLiee.id, { locationFinanceeId: location.id }, 409, REFUS.seulBrouillon],
          ['nombre', cible.id, { locationFinanceeId: 3 }, 400, REFUS.forme],
          ['autre financeur', cible.id, { locationFinanceeId: locationAutre.id }, 404, REFUS.locationIntrouvable],
          ['inconnue', cible.id, { locationFinanceeId: randomUUID() }, 404, REFUS.locationIntrouvable],
          ['abonnement', cible.id, { locationFinanceeId: abonnement.id }, 404, REFUS.locationIntrouvable],
          ['annulée', cible.id, { locationFinanceeId: annulee.id }, 409, REFUS.locationAnnulee],
          ['clé inconnue avec le lien', cible.id, { locationFinanceeId: location.id, lieuExecutionAdresse: 'TEST' }, 400, REFUS.cles],
          ['corps vide', cible.id, {}, 400, REFUS.vide],
        ]) {
          // L'assistante technique ne voit pas les brouillons de l'administration (intervention, pièce émise) : 404 d'abord.
          const horsPerimetre = code === 'AT' && [surIntervention.id, emiseNonLiee.id].includes(id);
          await b.refuse(() => patchBrouillon(id, corps, auth), horsPerimetre ? 404 : statut, horsPerimetre ? REFUS.factureIntrouvable : message, `${code} : ${quoi}`);
        }
      }
      await b.refuse(() => patchBrouillon(f.id, { locationFinanceeId: location.id }, b.par('AT2')), 404, REFUS.factureIntrouvable, 'brouillon de l’administration : assistante technique');
      const typeAvant = (await b.sql.query('SELECT "typeClient" FROM "Client" WHERE "id" = $1', [d.financeurClient.id])).rows[0].typeClient;
      await b.ok(b.appeler('put', `/clients/${d.financeurClient.id}`, { typeClient: 'PARTICULIER', siren: null, tvaIntra: null }));
      try {
        await b.refuse(() => patchBrouillon(f.id, { locationFinanceeId: location.id }), 409, REFUS.financeurParticulier, 'financeur passé en particulier');
      } finally {
        await b.ok(b.appeler('put', `/clients/${d.financeurClient.id}`, { typeClient: typeAvant, siren: d.financeurClient.siren }));
      }
      assert.equal((await b.ok(patchBrouillon(f.id, { locationFinanceeId: location.id }))).locationFinanceeId, location.id, 'témoin : lien admis une fois la fiche revenue en entreprise');
    });

    // Gardes de la base. Écarte : une garde de l'API seule (une écriture directe lierait la facture d'une autre origine, la
    // location d'un autre financeur ou d'un autre type, ou un brouillon à une location annulée) ; un lien modifiable sur une pièce
    // émise (gel : interdire_modification_origine_facture_emise) ; une garde trop large (témoins).
    test('base : lien refusé sur une autre origine (CHECK), vers la location d’un autre financeur ou d’un autre type, d’un brouillon vers une location annulée (déclencheur) ; lien d’une pièce émise figé (retrait et changement) ; témoins admis', async () => {
      const d = await dossier('base, lien');
      const d2 = await dossier('base, lien, autre financeur');
      // Location avec site : la pièce émise liée (`liee`) est une facture B, qui ne s'émet qu'avec un site depuis CE-1055-1.
      const location = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const autreLocation = await creerLocation(d);
      const locationAutre = await creerLocation(d2);
      const annulee = await creerLocation(d);
      await b.ok(changerStatut(annulee.id, 'ANNULE'));
      const abonnement = await b.creerContrat({ client: d.financeurClient, dateDebut: '01-01-2027' });
      const f = await brouillon(d.financeurClient, undefined);
      const intervention = await o.intervention(d.financeurClient);
      const surIntervention = await o.brouillon({ client: d.financeurClient, affaire: { origine: 'INTERVENTION', id: intervention.id } });
      const liee = await emise(d.financeurClient, location.id);
      const lier = (id, lien) => ['UPDATE "Facture" SET "locationFinanceeId" = $2 WHERE "id" = $1', [id, lien]];
      assert.deepEqual(await erreurSql([lier(surIntervention.id, location.id)]), ['23514', 'Facture_locationFinancee_origine_check'], 'origine intervention');
      assert.deepEqual(await erreurSql([lier(f.id, locationAutre.id)]), ['23514', BASE.lienFinanceur], 'location d’un autre financeur');
      assert.deepEqual(await erreurSql([lier(f.id, abonnement.id)]), ['23514', BASE.lienType], 'abonnement');
      assert.deepEqual(await erreurSql([lier(f.id, annulee.id)]), ['23514', BASE.lienAnnulee], 'brouillon vers une location annulée');
      assert.equal(await erreurSql([lier(f.id, location.id)]), null, 'témoin : brouillon lié à une location de son financeur');
      // Le déclencheur suit aussi le client de la pièce (UPDATE OF "clientId") : un brouillon lié ne passe pas à un autre client.
      const fLie = await brouillon(d.financeurClient, location.id);
      assert.deepEqual(await erreurSql([['UPDATE "Facture" SET "clientId" = $2 WHERE "id" = $1', [fLie.id, d2.financeurClient.id]]]), ['23514', BASE.lienFinanceur], 'brouillon lié : client changé');
      assert.deepEqual(await erreurSql([lier(liee.id, null)]), ['P0001', BASE.figee], 'pièce émise : lien retiré');
      assert.deepEqual(await erreurSql([lier(liee.id, autreLocation.id)]), ['P0001', BASE.figee], 'pièce émise : lien changé');
      assert.equal(await lienEnBase(liee.id), location.id, 'essais annulés');
    });

    // ==================================================================================================================
    // 3. Émission : copie figée du site de livraison (R-K6-3 ; BG-15 ; RI-3).
    // ==================================================================================================================

    // Facture B (articles) liée à une location dont le site est en France : lieu copié champ à champ ; « Adresse de livraison »
    // imprimée une fois, sans « Lieu des travaux » (réservé au particulier) ; préfiguration du brouillon égale au modèle de la
    // pièce émise. Copie figée : l'adresse du site modifiée après l'émission ne change ni la pièce, ni son PDF, ni son modèle.
    // Écarte : aucun lieu copié (decisionLieu limité aux affaires, R-K6-3 non levée) ; le site de facturation du financeur ou du
    // locataire copié à la place ; une copie lue du site vivant ; une préfiguration différente de la pièce émise.
    test('émission d’une facture B liée (administration et assistante technique) : lieu copié du site de livraison, « Adresse de livraison : … » imprimée une fois, préfiguration du brouillon (BG-15) égale au modèle de la pièce émise ; adresse du site changée après l’émission sans effet', async () => {
      const { mc, sig } = await charger();
      const d = await dossier('émission B');
      const location = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      for (const code of ['SA', 'AT']) {
        const f = await brouillon(d.financeurClient, location.id, { lignes: [ARTICLE(1000)] }, b.par(code));
        const prefiguration = (await sig.prefigurerBrouillons(b.prisma, [f.id])).get(f.id);
        assert.deepEqual(prefiguration.livraison.lieu, lieuCanonique(d.siteFr), `${code} : préfiguration du lieu (BG-15)`);
        assert.deepEqual(await o.lieu(f.id), LIEU_NUL, `${code} : aucun lieu sur le brouillon (QF-2)`);
        const reponse = await b.emise(f.id, b.par(code));
        assert.deepEqual(await o.lieu(f.id), o.lieuDuSite(d.siteFr), `${code} : lieu copié`);
        assert.equal(reponse.lieuExecutionAdresse, d.siteFr.adresse, `${code} : réponse de l’émission`);
        assert.equal(await lienEnBase(f.id), location.id, `${code} : lien gardé`);
        const modele = await mc.lireModeleCanonique(b.prisma, f.id);
        assert.deepEqual(modele.livraison.lieu, prefiguration.livraison.lieu, `${code} : modèle de la pièce émise égal à la préfiguration`);
        const texte = await b.pdf(f.id, b.par(code));
        assert.ok(texte.includes(LIVRAISON_FR), `${code} : adresse de livraison imprimée\n${texte}`);
        assert.equal(occurrences(texte, LIVRAISON), 1, `${code} : une seule fois`);
        assert.ok(!texte.includes('Lieu des travaux'), `${code} : aucun lieu des travaux pour un professionnel`);
        await o.modifierSite(d.locataire.id, d.siteFr.id, { adresse: '1 rue Après', codePostal: '14100', ville: 'Lisieux' });
        try {
          assert.deepEqual(await o.lieu(f.id), o.lieuDuSite(d.siteFr), `${code} : copie figée en base`);
          assert.equal(await b.pdf(f.id, b.par(code)), texte, `${code} : PDF inchangé`);
          assert.deepEqual(await mc.lireModeleCanonique(b.prisma, f.id), modele, `${code} : modèle inchangé`);
        } finally {
          await o.modifierSite(d.locataire.id, d.siteFr.id, { adresse: SITE_FR.adresse, codePostal: SITE_FR.codePostal, ville: SITE_FR.ville });
        }
      }
    });

    // Site belge : le pays s'imprime en toutes lettres et le modèle porte BT-80 « BE ». Écarte : le code du pays imprimé ; un pays
    // perdu par la copie.
    test('émission d’une facture B liée à une location dont le site est en Belgique : lieu copié avec le pays, « Adresse de livraison : …, Belgique », modèle BT-80 « BE »', async () => {
      const { mc } = await charger();
      const d = await dossier('émission BE');
      const location = await creerLocation(d, { siteLivraisonId: d.siteBe.id });
      const f = await emise(d.financeurClient, location.id);
      assert.deepEqual(await o.lieu(f.id), o.lieuDuSite(d.siteBe));
      assert.deepEqual((await mc.lireModeleCanonique(b.prisma, f.id)).livraison.lieu, lieuCanonique(d.siteBe));
      const texte = await b.pdf(f.id);
      assert.ok(texte.includes(LIVRAISON_BE), texte);
      assert.equal(occurrences(texte, LIVRAISON), 1);
    });

    // Avoir d'annulation et avoir partiel (cadrage : « Un avoir la recopie ») : lien et lieu recopiés de la facture, adresse de
    // livraison imprimée. Écarte : un avoir sans lien (la fiche de la location ne le listerait pas) ; un avoir qui lirait le
    // site vivant de la location (corrigé depuis) au lieu de la copie de sa facture ; un avoir sans adresse de livraison.
    test('avoir total et avoir partiel d’une facture B liée : lien et lieu recopiés de la facture, « Adresse de livraison » imprimée ; site de la location corrigé après l’avoir total sans effet sur l’avoir ; avoirs d’une facture émise sans lieu (S, location sans site) sans lieu, même si le site a été renseigné depuis', async () => {
      const d = await dossier('avoirs');
      const location = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const f = await emise(d.financeurClient, location.id, { lignes: [ARTICLE(1000)] });
      const total = await avoirTotal(f.id, b.par('AD'));
      assert.deepEqual([await lienEnBase(total.id), await o.lieu(total.id)], [location.id, o.lieuDuSite(d.siteFr)], 'avoir total : lien et lieu');
      await b.ok(modifierLocation(location.id, { siteLivraisonId: d.siteBe.id }));
      assert.deepEqual(await o.lieu(total.id), o.lieuDuSite(d.siteFr), 'avoir total : copie figée après la correction du site');
      const texteTotal = await b.pdf(total.id);
      assert.ok(texteTotal.includes(LIVRAISON_FR) && occurrences(texteTotal, LIVRAISON) === 1, `avoir total : adresse de livraison\n${texteTotal}`);
      const f2 = await emise(d.financeurClient, location.id, { lignes: [ARTICLE(1000)] }, b.par('AT'));
      const partiel = await avoirPartiel(f2.id, [{ designation: 'TEST K-6d-1 reprise partielle', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }], b.par('AT'));
      assert.deepEqual([await lienEnBase(partiel.id), await o.lieu(partiel.id)], [location.id, o.lieuDuSite(d.siteBe)], 'avoir partiel : lien et lieu de sa facture');
      const textePartiel = await b.pdf(partiel.id, b.par('AT'));
      assert.ok(textePartiel.includes(LIVRAISON_BE) && occurrences(textePartiel, LIVRAISON) === 1, `avoir partiel : adresse de livraison\n${textePartiel}`);
      // Un avoir recopie le lieu de sa facture, et non le site de la location au jour de l'avoir : facture émise sans site (aucun
      // lieu), site renseigné ensuite (admis de vide à tout moment), puis avoir partiel et avoir total sans lieu. Depuis CE-1055-1,
      // une facture B liée sans site ne s'émet plus : les factures émises sans site sont des factures S (prestations seules).
      const sansSite = await creerLocation(d);
      const f3 = await emise(d.financeurClient, sansSite.id, { lignes: [PRESTATION(1000)] });
      const f4 = await emise(d.financeurClient, sansSite.id, { lignes: [PRESTATION(1000)] });
      await b.ok(modifierLocation(sansSite.id, { siteLivraisonId: d.siteFr.id }));
      const partielSansLieu = await avoirPartiel(f3.id, [{ designation: 'TEST K-6d-1 reprise sans lieu', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }]);
      const totalSansLieu = await avoirTotal(f4.id);
      for (const [quoi, avoir] of [['avoir partiel', partielSansLieu], ['avoir total', totalSansLieu]]) {
        assert.deepEqual([await lienEnBase(avoir.id), await o.lieu(avoir.id)], [sansSite.id, LIEU_NUL], `${quoi} d’une facture sans lieu : lien, aucun lieu`);
        assert.ok(!(await b.pdf(avoir.id)).includes(LIVRAISON), `${quoi} d’une facture sans lieu : aucune adresse de livraison`);
      }
    });

    // RI-3 (réponse de l'expert à Q-24 : le site d'une prestation de services n'est pas une adresse de livraison) : une facture S
    // liée copie le lieu (BG-15) sans imprimer d'adresse de livraison ; sans site, aucun lieu ni ligne. Témoin : une facture hors
    // affaire du financeur sans lien ne porte aucun lieu. Écarte : une ligne imprimée pour tout lieu copié ; un lieu inventé sans
    // site (site de facturation du locataire) ; un lieu copié sans lien. Depuis CE-1055-1, la facture émise sur la location sans
    // site est une facture S (une B y est refusée : location-emission-sans-site.test.mjs).
    test('facture S liée : lieu copié, aucune « Adresse de livraison » ; location sans site (facture S) : aucun lieu, ni ligne, ni lieu au modèle ; facture du financeur sans lien : aucun lieu', async () => {
      const { mc } = await charger();
      const d = await dossier('S et sans site');
      const avecSite = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const sansSite = await creerLocation(d);
      const s = await emise(d.financeurClient, avecSite.id, { lignes: [PRESTATION(300)] });
      assert.deepEqual([(await b.facture(s.id)).origine, await o.lieu(s.id)], ['HORS_AFFAIRE', o.lieuDuSite(d.siteFr)], 'S : lieu copié');
      assert.ok(!(await b.pdf(s.id)).includes(LIVRAISON), 'S : aucune adresse de livraison');
      const sSansSite = await emise(d.financeurClient, sansSite.id, { lignes: [PRESTATION(300)] });
      assert.deepEqual(await o.lieu(sSansSite.id), LIEU_NUL, 'sans site : aucun lieu');
      assert.equal((await mc.lireModeleCanonique(b.prisma, sSansSite.id)).livraison.lieu, null, 'sans site : aucun lieu au modèle');
      assert.ok(!(await b.pdf(sSansSite.id)).includes(LIVRAISON), 'sans site : aucune adresse de livraison');
      const nonLiee = await emise(d.financeurClient, undefined);
      assert.deepEqual([await lienEnBase(nonLiee.id), await o.lieu(nonLiee.id)], [null, LIEU_NUL], 'sans lien : aucun lieu');
    });

    // Le lieu est lu à l'émission, et non à la création du brouillon (Q11 A, copie figée à l'émission). Écarte : une copie prise à
    // la création du brouillon (site FR) ; un lieu gardé alors que le site a été retiré avant l'émission ; un site renseigné après
    // la création du brouillon ignoré. Depuis CE-1055-1, le brouillon dont le site est retiré avant l'émission est une facture S
    // (une B y serait refusée) : une S copie aussi le lieu (BG-15), l'intention est gardée.
    test('lieu lu à l’émission : site corrigé entre la création du brouillon et l’émission (FR → BE) copié corrigé ; site retiré avant l’émission (facture S) : aucun lieu ; site renseigné après la création du brouillon : copié', async () => {
      const d = await dossier('lu à l’émission');
      const location = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const f1 = await brouillon(d.financeurClient, location.id);
      await b.ok(modifierLocation(location.id, { siteLivraisonId: d.siteBe.id }));
      await b.emise(f1.id);
      assert.deepEqual(await o.lieu(f1.id), o.lieuDuSite(d.siteBe), 'site corrigé avant l’émission');
      await avoirTotal(f1.id);
      const f2 = await brouillon(d.financeurClient, location.id, { lignes: [PRESTATION(300)] });
      await b.ok(modifierLocation(location.id, { siteLivraisonId: null }));
      await b.emise(f2.id);
      assert.deepEqual(await o.lieu(f2.id), LIEU_NUL, 'site retiré avant l’émission');
      const f3 = await brouillon(d.financeurClient, location.id);
      await b.ok(modifierLocation(location.id, { siteLivraisonId: d.siteFr.id }));
      await b.emise(f3.id);
      assert.deepEqual(await o.lieu(f3.id), o.lieuDuSite(d.siteFr), 'site renseigné après la création du brouillon');
    });

    // Choix par défaut 4 de K-6d (« une location clôturée en reçoit un : le matériel peut se facturer après la clôture ») : la
    // clôture ne bloque ni l'émission d'un brouillon lié, créé avant ou après elle, ni la copie du site de livraison ; seule
    // l'annulation est refusée (refuserOrigineAnnulee). Écarte : une émission refusée pour toute location qui n'est plus active
    // (lecture « contrat terminé ») ; une copie du lieu réservée à une location active. Audit des montants de #1055, T1.
    test('location clôturée : un brouillon lié, créé avant ou après la clôture, s’émet et copie le site de livraison', async () => {
      const d = await dossier('clôturée, émission');
      const location = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const avant = await brouillon(d.financeurClient, location.id);
      await b.ok(changerStatut(location.id, 'TERMINE'));
      assert.equal(await statutContrat(location.id), 'TERMINE', 'location clôturée');
      const apres = await brouillon(d.financeurClient, location.id);
      for (const [quoi, f] of [['brouillon d’avant la clôture', avant], ['brouillon d’après la clôture', apres]]) {
        await b.emise(f.id);
        assert.deepEqual([await lienEnBase(f.id), await o.lieu(f.id)], [location.id, o.lieuDuSite(d.siteFr)], `${quoi} : lien et lieu copiés`);
      }
    });

    // Garde de l'émission contre une écriture directe en base (refuserOrigineAnnulee, location lue FOR SHARE) : la location est
    // annulée en mode réplica (déclencheurs coupés, ce que l'API et la base refusent sinon). Écarte : un numéro attribué à un
    // brouillon dont la location est annulée ; un refus rendu après une écriture.
    test('émission refusée 409 « La location financée liée à ce brouillon est annulée : retirez le lien avant d’émettre. », sans rien écrire, quand la location a été annulée par une écriture directe en base ; admise une fois le lien retiré', async () => {
      const d = await dossier('émission, location annulée');
      const location = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const f = await brouillon(d.financeurClient, location.id);
      await o.sqlReplica([['UPDATE "ContratRecurrent" SET "statut" = \'ANNULE\' WHERE "id" = $1', [location.id]]]);
      assert.equal(await statutContrat(location.id), 'ANNULE', 'location annulée en base');
      for (const code of ['SA', 'AD']) await b.refuse(() => b.emettre(f.id, b.par(code)), 409, REFUS.emissionLocationAnnulee, `${code} : émission refusée`);
      await b.ok(patchBrouillon(f.id, { locationFinanceeId: null }));
      await b.emise(f.id);
      assert.deepEqual(await o.lieu(f.id), LIEU_NUL, 'émise sans lien : aucun lieu');
    });

    // Sérialisation de l'émission et de la correction du site (verrou de la location : FOR SHARE à l'émission, FOR UPDATE à la
    // correction). Le test tient le verrou exclusif de la location ; l'ordre d'arrivée des deux demandes est garanti par l'arbre
    // de blocage. Émission d'abord : elle copie le site FR, puis la correction voit la facture émise et répond 409. Correction
    // d'abord : elle passe (aucune facture émise), puis l'émission copie le site corrigé. Écarte : une émission qui ne lirait pas
    // la location sous verrou (elle n'attendrait pas, ou copierait un site corrigé ensuite) ; une correction admise après une copie.
    test('concurrence : émission puis correction du site, sérialisées par le verrou de la location (lieu FR, correction 409) ; correction puis émission (correction 200, lieu BE)', async () => {
      for (const ordre of ['émission d’abord', 'correction d’abord']) {
        const d = await dossier(`concurrence, ${ordre}`);
        const location = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
        const f = await brouillon(d.financeurClient, location.id);
        const tenue = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT 1 FROM "ContratRecurrent" WHERE "id" = ${location.id} FOR UPDATE`, { contexte: 'verrou de la location tenu par le test' });
        let reponses;
        try {
          const emission = () => b.emettre(f.id).then((r) => r);
          const correction = () => modifierLocation(location.id, { siteLivraisonId: d.siteBe.id }).then((r) => r);
          const [premiere, seconde] = ordre === 'émission d’abord' ? [emission, correction] : [correction, emission];
          const p1 = premiere();
          assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), `${ordre} : la première demande attend le verrou de la location`);
          const p2 = seconde();
          assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 2 }), `${ordre} : la seconde demande attend aussi`);
          tenue.liberer();
          await tenue.fin;
          reponses = await Promise.all([p1, p2]);
        } finally {
          tenue.liberer();
          await tenue.fin.catch(() => {});
        }
        const [rEmission, rCorrection] = ordre === 'émission d’abord' ? reponses : [reponses[1], reponses[0]];
        assert.equal(rEmission.status, 200, `${ordre} : émission ${JSON.stringify(rEmission.body)}`);
        if (ordre === 'émission d’abord') {
          assert.deepEqual([rCorrection.status, rCorrection.body.error], [409, REFUS.siteCopie], `${ordre} : correction refusée`);
          assert.deepEqual([await o.lieu(f.id), await siteEnBase(location.id)], [o.lieuDuSite(d.siteFr), d.siteFr.id], `${ordre} : lieu FR, site inchangé`);
        } else {
          assert.equal(rCorrection.status, 200, `${ordre} : correction ${JSON.stringify(rCorrection.body)}`);
          assert.deepEqual([await o.lieu(f.id), await siteEnBase(location.id)], [o.lieuDuSite(d.siteBe), d.siteBe.id], `${ordre} : lieu BE, site corrigé`);
        }
      }
    });

    // Montants (règle 2 de la méthode ; R-K6-3 ne touche aucun montant) : le lien et la copie du lieu ne changent ni les lignes,
    // ni les totaux, ni la ventilation, ni les écritures. Deux lignes de 10,03 € HT à 20 % : TVA de 4,01 € sur la base cumulée de
    // 20,06 € (règle existante des factures), et non 4,02 € (TVA arrondie ligne à ligne, 2,01 + 2,01) ; avoir partiel d'une ligne
    // de 10,03 € : 10,03 / 2,01 / 12,04. Lectures écartées : un total recalculé autrement pour une facture liée (comparée à sa
    // jumelle sans lien, émise le même jour aux mêmes lignes) ; une TVA ligne à ligne ; un avoir total aux montants différents de
    // sa facture ; un avoir partiel recalculé sur la facture entière.
    test('montants inchangés par le lien : facture liée et jumelle sans lien aux mêmes totaux (20,06 / 4,01 / 24,07, et non 4,02 de TVA), ventilation et écritures égales ; avoir total aux montants de sa facture ; avoir partiel de 10,03 / 2,01 / 12,04', async () => {
      const d = await dossier('montants');
      const location = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const lignes = () => [{ designation: 'TEST K-6d-1 matériel A', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: '10.03', tauxTva: 20 }, { designation: 'TEST K-6d-1 matériel B', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: '10.03', tauxTva: 20 }];
      const liee = await emise(d.financeurClient, location.id, { lignes: lignes() });
      const jumelle = await emise(d.financeurClient, undefined, { lignes: lignes() });
      const montants = async (id) => {
        const f = await b.facture(id);
        return { totaux: [f.totalHt, f.totalTva, f.totalTtc], lignes: (await b.lignesFacture(id)).map((l) => [l.designation, l.quantite, l.prixUnitaireHt, l.tauxTva, l.totalHt, l.totalTtc]), ventilation: await b.ventilation(id), ecritures: (await o.ecritures(id)).map((e) => [e.cle, e.compteNum, e.debit, e.credit]) };
      };
      const mLiee = await montants(liee.id);
      assert.deepEqual(mLiee.totaux, ['20.06', '4.01', '24.07'], 'facture liée : totaux');
      assert.deepEqual(mLiee, await montants(jumelle.id), 'facture liée et jumelle sans lien : mêmes montants');
      const total = await avoirTotal(liee.id);
      const mTotal = await montants(total.id);
      assert.deepEqual([mTotal.totaux, mTotal.ventilation], [mLiee.totaux, mLiee.ventilation], 'avoir total : montants de sa facture');
      const f2 = await emise(d.financeurClient, location.id, { lignes: lignes() });
      const partiel = await avoirPartiel(f2.id, [{ designation: 'TEST K-6d-1 reprise de A', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: '10.03', tauxTva: 20 }]);
      assert.deepEqual((await montants(partiel.id)).totaux, ['10.03', '2.01', '12.04'], 'avoir partiel : montants');
      assert.deepEqual((await montants(f2.id)).totaux, ['20.06', '4.01', '24.07'], 'facture créditée : montants inchangés');
    });

    // ==================================================================================================================
    // 4. Signal du brouillon (`signalLivraison` de GET /api/factures ; choix par défaut 3, à confirmer).
    // ==================================================================================================================

    // Écarte : un signal sur une pièce émise ; un signal pour une catégorie S (aucune adresse de livraison ne s'imprime) ; un
    // signal sur un brouillon lié à une location qui a un site ; un rappel du lien pour un client qui ne finance aucune location
    // vivante (financeur d'une seule location annulée, client ordinaire, locataire) ; un rappel retiré pour une location clôturée
    // (non annulée) ; un signal figé à la création du brouillon (il suit le site renseigné ensuite) ; une liste paginée qui ne le
    // porterait pas ; un autre signal touché.
    test('signal : « Adresse de livraison absente… » sur un brouillon B ou M lié à une location sans site ; rappel du lien sur un brouillon B non lié d’un financeur d’une location non annulée (active ou clôturée) ; rien en S, lié avec site, pour un client sans location vivante, ni sur une pièce émise ; suit le site renseigné ; liste paginée et assistante technique', async () => {
      const d = await dossier('signal');
      const sansSite = await creerLocation(d);
      const avecSite = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const cas = [];
      const ajouter = async (quoi, attendu, faire) => cas.push([quoi, attendu, await faire()]);
      await ajouter('B lié sans site', SIGNAL.SANS_SITE, () => brouillon(d.financeurClient, sansSite.id));
      await ajouter('M choisie, lié sans site', SIGNAL.SANS_SITE, async () => {
        const f = await brouillon(d.financeurClient, sansSite.id, { lignes: [ARTICLE(), PRESTATION()] });
        return b.ok(patchBrouillon(f.id, { categorieOperation: 'M' }));
      });
      await ajouter('S (prestations), lié sans site', null, () => brouillon(d.financeurClient, sansSite.id, { lignes: [PRESTATION()] }));
      await ajouter('S choisie sur des articles, lié sans site', null, async () => {
        const f = await brouillon(d.financeurClient, sansSite.id);
        return b.ok(patchBrouillon(f.id, { categorieOperation: 'S' }));
      });
      // Lot K-6d-2 (cadrage, point 7 ; point 3 de la réserve R-1055-1 de l'avis sur #1055) : le rappel paraît aussi pour des natures
      // mêlées sans catégorie choisie (null avant K-6d-2) ; cas détaillés dans location-facture-financeur-ecrans.test.mjs.
      await ajouter('natures mêlées sans catégorie, lié sans site', SIGNAL.SANS_SITE, () => brouillon(d.financeurClient, sansSite.id, { lignes: [ARTICLE(), PRESTATION()] }));
      await ajouter('B lié avec site', null, () => brouillon(d.financeurClient, avecSite.id));
      await ajouter('B non lié du financeur', SIGNAL.SANS_LIEN, () => brouillon(d.financeurClient, undefined));
      await ajouter('S non lié du financeur', null, () => brouillon(d.financeurClient, undefined, { lignes: [PRESTATION()] }));
      await ajouter('B du locataire', null, () => brouillon(d.locataire, undefined));
      const ordinaire = await b.nouveauClient('K-6d-1 client ordinaire');
      await ajouter('B d’un client ordinaire', null, () => brouillon(ordinaire, undefined));
      const dAnnulee = await dossier('signal, location annulée');
      const seuleAnnulee = await creerLocation(dAnnulee);
      await b.ok(changerStatut(seuleAnnulee.id, 'ANNULE'));
      await ajouter('B d’un financeur dont la seule location est annulée', null, () => brouillon(dAnnulee.financeurClient, undefined));
      const dClose = await dossier('signal, location clôturée');
      // Avec son site de livraison, qu'exige la clôture (réponse de Nelson du 26-12-2026) ; le rappel du lien n'en dépend pas.
      const close = await creerLocation(dClose, { siteLivraisonId: dClose.siteFr.id });
      await b.ok(changerStatut(close.id, 'TERMINE'));
      await ajouter('B d’un financeur dont la seule location est clôturée', SIGNAL.SANS_LIEN, () => brouillon(dClose.financeurClient, undefined));
      // Pièce émise d'un brouillon qui portait un rappel : depuis CE-1055-1, un brouillon B lié sans site ne s'émet plus ; le
      // brouillon signalé émis est celui d'un financeur, non lié (rappel du lien).
      const aEmettre = await brouillon(d.financeurClient, undefined);
      assert.equal(await signalDe(aEmettre.id), SIGNAL.SANS_LIEN, 'brouillon à émettre : signal');
      await b.emise(aEmettre.id);
      cas.push(['pièce émise d’un brouillon signalé', null, aEmettre]);
      const liste = await b.sansEcriture(() => b.appeler('get', '/factures'), 200, 'liste');
      const page = await b.ok(b.appeler('get', '/factures?page=1&pageSize=100'));
      for (const [quoi, attendu, f] of cas) {
        const lue = liste.find((x) => x.id === f.id);
        assert.equal(lue.signalLivraison, attendu, `${quoi} : signal`);
        assert.deepEqual([lue.signalLieuTravaux, lue.signalTypePays], [null, null], `${quoi} : autres signaux inchangés`);
        // Les pièces les plus récentes ouvrent la première page (date d'émission, puis création, décroissantes).
        const enPage = page.items.find((x) => x.id === f.id);
        assert.ok(enPage, `${quoi} : présent en première page`);
        assert.equal(enPage.signalLivraison, attendu, `${quoi} : liste paginée`);
      }
      // Le signal suit l'état de la location : le site renseigné l'éteint.
      await b.ok(modifierLocation(sansSite.id, { siteLivraisonId: d.siteBe.id }));
      assert.equal(await signalDe(cas[0][2].id), null, 'site renseigné : plus de signal');
      // Assistante technique : son brouillon lié à une location sans site porte le signal ; ceux de l'administration ne sont pas
      // dans sa liste.
      const autreSansSite = await creerLocation(d);
      const fAt = await brouillon(d.financeurClient, autreSansSite.id, {}, b.par('AT'));
      assert.equal(await signalDe(fAt.id, b.par('AT2')), SIGNAL.SANS_SITE, 'assistante technique : signal sur son brouillon');
      assert.ok(!(await listeFactures(b.par('AT'))).some((x) => x.id === cas[0][2].id), 'assistante technique : brouillon de l’administration absent');
    });

    // ==================================================================================================================
    // 5. Annulation et clôture de la location (B2), fiche (B3), traçabilité.
    // ==================================================================================================================

    // B2 : l'annulation est refusée tant qu'un brouillon lié vit ; un brouillon hors affaire ne s'abandonne pas (l'abandon est
    // celui d'un brouillon d'échéance), le remède est le retrait du lien. Le refus ne cite aucun numéro ni identifiant. Écarte :
    // une annulation admise avec un brouillon lié (il ne pourrait plus s'émettre ni se relier) ; un refus réservé à un compte ;
    // un refus qui écrirait ; un refus qui citerait la pièce ; un refus maintenu après le retrait du lien.
    test('B2 : annulation d’une location refusée 409 tant qu’un brouillon lié vit (administration, assistante technique), message sans référence de pièce, sans rien écrire ; admise après le retrait du lien, entrée ANNULATION', async () => {
      const d = await dossier('annulation, brouillon');
      const location = await creerLocation(d);
      const f = await brouillon(d.financeurClient, location.id, {}, b.par('AT'));
      for (const code of ADMIS) {
        const res = await b.refuse(() => changerStatut(location.id, 'ANNULE', b.par(code)), 409, REFUS.annulationFacturee, `${code} : annulation refusée`);
        assert.ok(!res.body.error.includes(f.id), `${code} : aucun identifiant de pièce`);
      }
      // L'abandon est réservé au brouillon d'une facture d'échéance (factures/abandon.ts) : il n'est pas un remède ici.
      await b.refuse(() => b.appeler('post', `/factures/${f.id}/abandon`, { motif: 'TEST K-6d-1 abandon du brouillon lié' }), 400, 'Seul un brouillon de facture d’échéance d’un contrat récurrent s’abandonne.', 'abandon du brouillon lié');
      await b.ok(patchBrouillon(f.id, { locationFinanceeId: null }, b.par('AT')));
      const { res, journalContrats } = await ecriture(() => changerStatut(location.id, 'ANNULE', b.par('AT')), 200, 'annulation après le retrait du lien');
      assert.deepEqual([res.body.statut, await statutContrat(location.id), journalContrats.map((e) => e.action)], ['ANNULE', 'ANNULE', ['ANNULATION']]);
    });

    // B2 : une facture émise liée bloque l'annulation jusqu'à son avoir total ; l'avoir (type AVOIR) ne bloque pas ; la clôture
    // reste admise avec une facture vivante. Écarte : un refus qui citerait le numéro de la facture ; l'avoir compté comme une
    // facture vivante ; la clôture refusée ; une facture réglée ou créditée en partie ignorée.
    test('B2 : annulation refusée 409 tant qu’une facture émise liée vit (même créditée en partie), message sans numéro ; admise après l’avoir d’annulation total, la facture et son avoir gardant leur lien ; clôture admise avec une facture émise vivante', async () => {
      const d = await dossier('annulation, émise');
      const location = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const f = await emise(d.financeurClient, location.id);
      const partielle = await emise(d.financeurClient, location.id);
      await avoirPartiel(partielle.id, [{ designation: 'TEST K-6d-1 avoir partiel', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }]);
      await avoirTotal(f.id);
      const res = await b.refuse(() => changerStatut(location.id, 'ANNULE'), 409, REFUS.annulationFacturee, 'facture créditée en partie : refus');
      assert.ok(partielle.numero && !res.body.error.includes(String(partielle.numero)), 'aucun numéro de facture dans le refus');
      const location2 = await creerLocation(d, { siteLivraisonId: d.siteBe.id });
      const f2 = await emise(d.financeurClient, location2.id);
      await b.refuse(() => changerStatut(location2.id, 'ANNULE', b.par('AT')), 409, REFUS.annulationFacturee, 'facture émise : refus');
      const avoir2 = await avoirTotal(f2.id);
      assert.equal((await b.ok(changerStatut(location2.id, 'ANNULE', b.par('AT')))).statut, 'ANNULE', 'admise après l’avoir total');
      assert.deepEqual([await lienEnBase(f2.id), await lienEnBase(avoir2.id)], [location2.id, location2.id], 'la facture annulée et son avoir gardent leur lien (choix par défaut 4)');
      assert.equal((await b.ok(changerStatut(location.id, 'TERMINE'))).statut, 'TERMINE', 'clôture admise avec une facture émise vivante');
    });

    // Même garde en base (garder_annulation_location_facturee). Écarte : une garde de l'API seule ; une garde qui refuserait la
    // clôture, ou l'annulation d'une location dont les factures sont annulées ou n'existent pas.
    test('base : annulation d’une location refusée tant qu’un brouillon ou une facture émise liée vit ; clôture admise ; annulation admise sans facture vivante (témoins)', async () => {
      const d = await dossier('base, annulation');
      // Avec son site : le témoin la clôture en SQL, que le déclencheur garder_cloture_location_site refuse sans site (réponse de
      // Nelson du 26-12-2026, « Refuser la clôture sans adresse ») ; le site ne change rien à la garde de l'annulation.
      const avecBrouillon = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      await brouillon(d.financeurClient, avecBrouillon.id);
      // Locations avec site : depuis CE-1055-1, une facture B liée ne s'émet qu'avec un site (le site ne change rien à la garde).
      const avecEmise = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      await emise(d.financeurClient, avecEmise.id);
      const avecAnnulee = await creerLocation(d, { siteLivraisonId: d.siteBe.id });
      await avoirTotal((await emise(d.financeurClient, avecAnnulee.id)).id);
      const sansFacture = await creerLocation(d);
      const statut = (id, valeur) => ['UPDATE "ContratRecurrent" SET "statut" = $2 WHERE "id" = $1', [id, valeur]];
      assert.deepEqual(await erreurSql([statut(avecBrouillon.id, 'ANNULE')]), ['23514', BASE.annulation], 'brouillon vivant');
      assert.deepEqual(await erreurSql([statut(avecEmise.id, 'ANNULE')]), ['23514', BASE.annulation], 'facture émise vivante');
      for (const [quoi, id, valeur] of [['clôture avec un brouillon', avecBrouillon.id, 'TERMINE'], ['clôture avec une facture émise', avecEmise.id, 'TERMINE'], ['annulation, facture annulée', avecAnnulee.id, 'ANNULE'], ['annulation sans facture', sansFacture.id, 'ANNULE']]) {
        assert.equal(await erreurSql([statut(id, valeur)]), null, `témoin : ${quoi}`);
      }
    });

    // B3 et cadrage, point 5 : la fiche liste les factures et avoirs liés (numéro, type, statut, date), les plus anciens d'abord,
    // filtrés par le périmètre des factures du compte ; null pour un autre type. Écarte : une fiche qui montrerait à l'assistante
    // technique une facture de l'administration (numéro et statut d'une pièce hors de son poste) ; un avoir oublié ; une fiche
    // d'abonnement qui rendrait une liste ; une clé de montant rendue.
    test('B3 : fiche d’une location — factures et avoirs au financeur liés, du plus ancien au plus récent, numéro, type, statut et date ; l’assistante technique ne voit que ceux de son poste ; null pour un abonnement ; pièces non liées absentes', async () => {
      const d = await dossier('fiche');
      const location = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const fAdmin = await emise(d.financeurClient, location.id, {}, b.par('AD'));
      const fAt = await brouillon(d.financeurClient, location.id, {}, b.par('AT'));
      const avoirAdmin = await avoirPartiel(fAdmin.id, [{ designation: 'TEST K-6d-1 avoir de la fiche', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }], b.par('AD'));
      await emise(d.financeurClient, undefined);
      const piece = async (id) => {
        const f = await b.prisma.facture.findUniqueOrThrow({ where: { id }, select: { id: true, numero: true, type: true, statut: true, dateEmission: true } });
        return { ...f, dateEmission: f.dateEmission.toISOString() };
      };
      for (const code of ADMINISTRATION) {
        const fiche = await b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${location.id}`, undefined, b.par(code)), 200, `${code} : fiche`);
        assert.deepEqual(fiche.facturesFinanceur, [await piece(fAdmin.id), await piece(fAt.id), await piece(avoirAdmin.id)], `${code} : factures et avoirs liés`);
        for (const p of fiche.facturesFinanceur) assert.deepEqual(trie(Object.keys(p)), CLES_PIECE_FICHE, `${code} : clés d’une pièce`);
      }
      for (const code of ASSISTANTES) {
        const fiche = await ficheLocation(location.id, b.par(code));
        assert.deepEqual(fiche.facturesFinanceur, [await piece(fAt.id)], `${code} : seulement la pièce de son poste`);
      }
      const abonnement = await b.creerContrat({ client: d.locataire, dateDebut: '01-01-2027' });
      assert.equal((await ficheLocation(abonnement.id)).facturesFinanceur, null, 'abonnement : null');
    });

    // Traçabilité d'une facture (cadrage, point 5 ; locationFinancee au compte qui gère aussi les contrats récurrents, comme le
    // contrat récurrent d'une échéance). Écarte : une location rendue sans son numéro de dossier ou son locataire ; un avoir lié
    // sans la location ; une location inventée pour une facture non liée.
    test('traçabilité : locationFinancee (identifiant, libellé, numéro de dossier, statut, site renseigné, locataire) pour une facture liée et son avoir, lue par l’administration et l’assistante technique ; null pour une facture non liée', async () => {
      const d = await dossier('traçabilité');
      const location = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const sansSite = await creerLocation(d);
      const attendu = (l, site) => ({ id: l.id, libelle: l.libelle, numeroDossier: l.numeroDossier, statut: 'ACTIF', siteLivraisonId: site, client: { id: d.locataire.id, raisonSociale: d.locataire.raisonSociale } });
      const fAt = await emise(d.financeurClient, location.id, {}, b.par('AT'));
      const avoir = await avoirTotal(fAt.id, b.par('AT'));
      const fSansSite = await brouillon(d.financeurClient, sansSite.id);
      const nonLiee = await brouillon(d.financeurClient, undefined);
      const trace = (id, code) => b.sansEcriture(() => b.appeler('get', `/factures/${id}/tracabilite`, undefined, b.par(code)), 200, `traçabilité ${id} par ${code}`);
      for (const code of ['SA', 'AD', 'AT', 'AT2']) {
        assert.deepEqual((await trace(fAt.id, code)).facture.locationFinancee, attendu(location, d.siteFr.id), `${code} : facture liée`);
        assert.deepEqual((await trace(avoir.id, code)).facture.locationFinancee, attendu(location, d.siteFr.id), `${code} : avoir lié`);
      }
      assert.deepEqual((await trace(fSansSite.id, 'SA')).facture.locationFinancee, attendu(sansSite, null), 'location sans site');
      assert.equal((await trace(nonLiee.id, 'SA')).facture.locationFinancee, null, 'facture non liée');
    });

    // ==================================================================================================================
    // 6. Droits (choix par défaut, à confirmer : garde des factures pour le lien, garde du registre pour le site).
    // ==================================================================================================================

    // Écarte : une route ouverte à un autre type de compte par la clé nouvelle ; un refus rendu après la lecture du corps (400) ou
    // de la location (404) ; un refus qui écrirait ; une clé d'intégration admise (aucune route /api/v1 de facture ni de contrat
    // récurrent).
    test('droits : lien d’une facture (création, brouillon), site d’une location (création, modification), fiche et annulation refusés 403 aux sept autres types de compte, 401 sans session et par une clé d’intégration portant tous les scopes ; rien d’écrit', async () => {
      const d = await dossier('droits');
      const location = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const f = await brouillon(d.financeurClient, undefined);
      const routes = [
        ['post', '/factures', corpsFacture(d.financeurClient, location.id)],
        ['patch', `/factures/${f.id}/brouillon`, { locationFinanceeId: location.id }],
        ['post', '/contrats-recurrents', corpsLocation(d, { siteLivraisonId: d.siteBe.id })],
        ['patch', `/contrats-recurrents/${location.id}`, { siteLivraisonId: d.siteBe.id, motif: 'TEST K-6d-1 refusé' }],
        ['get', `/contrats-recurrents/${location.id}`],
        ['patch', `/contrats-recurrents/${location.id}/statut`, { statut: 'ANNULE', motif: 'TEST K-6d-1 refusé' }],
        ['get', '/factures'],
      ];
      const cleAuth = await cle();
      for (const [methode, chemin, corps] of routes) {
        for (const code of AUTRES_TYPES) await b.refuse(() => b.appeler(methode, chemin, corps, b.par(code)), 403, REFUS.garde, `${code} ${methode.toUpperCase()} ${chemin}`);
        await b.refuse(() => b.appeler(methode, chemin, corps, null), 401, REFUS.authentification, `sans session ${methode.toUpperCase()} ${chemin}`);
        await b.refuse(() => b.appeler(methode, chemin, corps, cleAuth), 401, REFUS.session, `clé d’intégration ${methode.toUpperCase()} ${chemin}`);
      }
      for (const [methode, chemin, corps] of [['post', '/v1/factures', corpsFacture(d.financeurClient, location.id)], ['patch', `/v1/contrats-recurrents/${location.id}`, { siteLivraisonId: d.siteBe.id }]]) {
        await b.refuse(() => b.appeler(methode, chemin, corps, cleAuth), 404, undefined, `clé d’intégration ${methode.toUpperCase()} ${chemin} : route absente`);
      }
      assert.deepEqual([await siteEnBase(location.id), await lienEnBase(f.id)], [d.siteFr.id, null], 'rien n’a changé');
    });
  });
}
