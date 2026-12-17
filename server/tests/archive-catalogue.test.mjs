// Lot « Archive datée du catalogue » (QC5 A, E6 (1)), sur une base PostgreSQL jetable propre au fichier.
//
// Décisions et cadrage appliqués :
//  - QC5 A, réponse de Nelson du 06-12-2026 (« QC-5: A ») sur l'option « Iris produit à chaque clôture annuelle un export daté du
//    catalogue (référence, désignation, unité, prix, taux de TVA, état actif), conservé dix ans » ; réserves R2 et R3 du premier
//    avis de l'expert-comptable sur #811 (présenter les tarifs de chaque année archivée, BOI-BIC-DECLA-30-10-20-40 § 490) ;
//  - E6 (1), réponse de Nelson du 13-12-2026 (« E6: ok ») : archive à la clôture de l'exercice, instantané pris à la fin du jour
//    de clôture, aucune archive tant que la date n'est pas renseignée ;
//  - petit lot « Conservation : la date la plus tardive » (option (d) de l'erratum E-1 de l'avis de l'expert-comptable du
//    17-12-2026 sur #942 ; réponse de Nelson du 17-12-2026, « Oui, la date la plus tardive » ; cadrage du petit lot, périmètre 2 :
//    la suppression d'une archive suit la nouvelle règle de conservation_dix_ans_echue sans autre changement, seul le message du
//    déclencheur change) : dix ans depuis la plus tardive du 31-12 de l'année civile du jour de la prise et de la clôture de
//    l'exercice qui contient ce jour, au fuseau de la société ;
//  - cadrage du lot, corrigé après le contrôle de cohérence : périmètre 1 (table immuable : modification et vidage refusés,
//    suppression refusée tant que conservation_dix_ans_echue("priseLe") est faux, jamais avec un fuseau invalide, aucune purge),
//    2 (contenu), 3 (prise par la base avant toute instruction d'écriture du catalogue, à la consultation et au démarrage ; chaque
//    clôture connue et passée sans archive reçoit l'état présent ; verrou consultatif et ON CONFLICT ; chemin rapide sans verrou),
//    4 (clôtures connues selon cloture_exercice_du_jour, #942), 5 (fuseau de la société, Europe/Paris s'il est vide ou invalide),
//    6 (routes de session, administration seule, aucune route /api/v1), 7 (CSV) ; choix par défaut, à confirmer, C1 à C7 ;
//    critères observables.
//
// Horloge. La prise compare le jour civil de « maintenant » à chaque clôture. Deux façons de l'éprouver sans dépendre du jour où
// le test tourne :
//  - « maintenant » explicite (archiver_catalogue_echu(maintenant), paramètre réservé aux tests) sur des exercices d'un siècle
//    plus tard (2101 et suivants) : aucune écriture ni consultation à l'horloge réelle ne rend ces clôtures passées, si bien que
//    seule la prise explicite les archive, et le fichier lu par la route porte une date de prise fixe ;
//  - horloge réelle, avec des exercices écrits en SQL relativement au jour civil de Paris (clôture d'hier, ou deux clôtures
//    passées), pour le déclencheur, l'API, le démarrage, la simultanéité et les droits. L'API ne laisse saisir que l'exercice en
//    cours (clôture non antérieure à aujourd'hui) : une clôture passée s'écrit en base, comme une base la porte une fois sa date
//    échue. Un test qui lit le jour réel se tient hors des deux dernières minutes de la journée.
// Les instants sont écrits en SQL depuis des chaînes (jour, heure, fuseau), jamais depuis des `Date` JavaScript.
//
// Fichier à base propre (banc commun d'aides/facture-echeance.mjs : copie de la base modèle, comptes de chaque type, société au
// fuseau de Paris) : il écrit des exercices, change le fuseau de la société et laisse des archives insupprimables, ce que la base
// partagée d'api.test.mjs ne doit jamais recevoir. Entre deux tests, les archives sont retirées le temps d'une transaction qui
// désactive le seul déclencheur de figement (remise à zéro du banc, jamais un chemin de l'application), puis le réactive et le
// vérifie. Sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
//
// Montants : le lot n'en calcule aucun ; il recopie des prix et des taux figés. Chaque attendu est écrit à la main, avec en
// commentaire la lecture qu'il écarte (nombre JSON au lieu du texte exact, point décimal, séparateur de milliers, zéros retirés
// d'un montant, zéros gardés d'un taux, colonnes de prix permutées, prix d'achat recopié).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, describe } from 'node:test';
import pg from 'pg';
import { banc, fr } from './aides/facture-echeance.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Archive datée du catalogue (QC5 A, E6 (1)) : prise à la fin du jour de chaque clôture connue et passée, contenu, figement, simultanéité, liste et fichier réservés à l’administration';
const ROUTE_LISTE = '/company/exercices/archives-catalogue';
const ROUTE_FICHIER = '/company/exercices/archive-catalogue.csv';
const PARIS = 'Europe/Paris';

// Messages des déclencheurs de la table, au mot près (migration 20261217160000_archive_catalogue ; message de la suppression
// redéfini par la migration 20261217200000_journal_conservation_date_plus_tardive, qui nomme les deux dates). Lecture écartée :
// l'ancien message, qui ne nommait que la clôture de l'exercice.
const MESSAGE_MODIFICATION = 'Archive du catalogue immuable : modification interdite';
const MESSAGE_SUPPRESSION = 'Archive du catalogue : une archive ne se supprime qu\'au-delà de dix ans après la plus tardive de deux dates, le 31-12 de l\'année de sa prise ou la clôture de l\'exercice qui contient le jour de sa prise, une fois cet exercice connu';
const MESSAGE_VIDAGE = 'Archive du catalogue : vidage interdit';
// Réponses des routes (cadrage, périmètre 6 ; textes de src/domaines/catalogue/archive.ts).
const REFUS = {
  date: 'La date de clôture de l’archive est absente ou invalide (JJ-MM-AAAA).',
  inconnue: 'Aucune archive du catalogue pour cette clôture.',
  admin: 'Accès réservé aux administrateurs',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  liste500: 'Lecture des archives du catalogue impossible.',
  fichier500: 'Lecture de l’archive du catalogue impossible.',
};
const ADMINISTRATION = ['SA', 'AD', 'AD-COM', 'DIR'];
const HORS_ADMINISTRATION = ['AT', 'AT2', 'CT', 'RESP', 'DC', 'AC', 'CPT', 'TECH', 'COM'];

// En-tête exact du fichier (ENTETE_ARCHIVE, apostrophe typographique), écrit à la main.
const ENTETE = 'Clôture de l’exercice (état du catalogue à la fin de ce jour);Archive prise le;Famille;Référence;Désignation;Unité;Taux de TVA (%);Prix de vente HT (main d’œuvre : à l’heure, hors contrat);Prix de vente HT à l’heure, sous contrat;Prix de vente HT au forfait jour, hors contrat;Prix de vente HT au forfait jour, sous contrat;Prix de vente HT à la demi-journée, hors contrat;Prix de vente HT à la demi-journée, sous contrat;Heures par jour (forfait jour);Active';

// --- Catalogue du jeu d'essai (cadrage, périmètre 2) ---
// Trois prestations (deux mains d'œuvre, dont une inactive sans prix à la demi-journée, et une prestation ordinaire), deux articles
// (dont un inactif dont la désignation est une formule), un équipement (sans unité). Prix d'achat, description, durée, stock et
// fabricant renseignés, pour prouver qu'ils ne sont pas archivés (hors périmètre). Les six prix d'une main d'œuvre sont deux à deux
// distincts (une colonne permutée se verrait). Insertion dans le désordre : l'ordre de l'archive vient de son tri, et non de
// l'ordre d'écriture. Références choisies pour que chaque ordre plausible donne une suite différente : par référence seule
// (A1, A2, E1, P1, P2, P3), par libellé de famille (articles d'abord), mains d'œuvre avant ou après les prestations ordinaires.
const FICHES = {
  CataloguePrestation: [
    { reference: 'TEST-ARC-P3', nom: 'TEST Main d’œuvre apprenti', unite: 'heure', tauxTva: '20.00', prixVenteHt: '32.00', estMainOeuvre: true, prixHeureSousContratHt: '29.00', prixJourHorsContratHt: '256.00', prixJourSousContratHt: '232.00', heuresParJour: '7.50', actif: false },
    { reference: 'TEST-ARC-P2', nom: 'TEST Dépannage "urgent"; nuit', description: 'TEST description non archivée', unite: 'forfait', dureeIndicativeMin: 90, tauxTva: '10.00', prixAchatHt: '80.00', prixVenteHt: '120.00', estMainOeuvre: false, actif: true },
    { reference: 'TEST-ARC-P1', nom: 'TEST Main d’œuvre électricien', unite: 'heure', tauxTva: '20.00', prixVenteHt: '65.10', estMainOeuvre: true, prixHeureSousContratHt: '58.20', prixJourHorsContratHt: '455.30', prixJourSousContratHt: '407.40', prixDemiJourneeHorsContratHt: '240.50', prixDemiJourneeSousContratHt: '215.60', heuresParJour: '7.25', actif: true },
  ],
  CatalogueArticle: [
    { reference: 'TEST-ARC-A2', nom: 'TEST Câble 3G2,5', unite: 'm', tauxTva: '20.00', prixVenteHt: '0.00', stockSuivi: false, stockActuel: '0', actif: true },
    { reference: 'TEST-ARC-A1', nom: '=SOMME(A1:A2)', description: 'TEST description non archivée', unite: 'unité', tauxTva: '5.50', prixAchatHt: '999.99', prixVenteHt: '1234.50', stockSuivi: true, stockActuel: '12.345', actif: false },
  ],
  CatalogueEquipement: [
    { reference: 'TEST-ARC-E1', nom: 'TEST Chaudière à condensation', fabricant: 'TEST Fabricant non archivé', tauxTva: '5.50', prixAchatHt: '2500.00', prixVenteHt: '3999.90', actif: true },
  ],
};
// Lignes attendues de l'archive, au format 1, écrites à la main (cadrage, périmètre 2 ; C2). Écartent : un nombre JSON (65.1, 20)
// au lieu du texte exact de la colonne (« 65.10 », « 20.00 ») ; les fiches inactives omises ; l'unité « unité » prêtée à un
// équipement ; le prix d'achat, la description, la durée, le stock ou le fabricant recopiés ; tout autre ordre (voir FICHES).
const SANS_PRIX_MO = { prixHeureSousContratHt: null, prixJourHorsContratHt: null, prixJourSousContratHt: null, prixDemiJourneeHorsContratHt: null, prixDemiJourneeSousContratHt: null, heuresParJour: null };
const LIGNES = [
  { famille: 'MAIN_OEUVRE', reference: 'TEST-ARC-P1', designation: 'TEST Main d’œuvre électricien', unite: 'heure', tauxTva: '20.00', prixVenteHt: '65.10', prixHeureSousContratHt: '58.20', prixJourHorsContratHt: '455.30', prixJourSousContratHt: '407.40', prixDemiJourneeHorsContratHt: '240.50', prixDemiJourneeSousContratHt: '215.60', heuresParJour: '7.25', actif: true },
  { famille: 'PRESTATION', reference: 'TEST-ARC-P2', designation: 'TEST Dépannage "urgent"; nuit', unite: 'forfait', tauxTva: '10.00', prixVenteHt: '120.00', ...SANS_PRIX_MO, actif: true },
  { famille: 'MAIN_OEUVRE', reference: 'TEST-ARC-P3', designation: 'TEST Main d’œuvre apprenti', unite: 'heure', tauxTva: '20.00', prixVenteHt: '32.00', prixHeureSousContratHt: '29.00', prixJourHorsContratHt: '256.00', prixJourSousContratHt: '232.00', prixDemiJourneeHorsContratHt: null, prixDemiJourneeSousContratHt: null, heuresParJour: '7.50', actif: false },
  { famille: 'ARTICLE', reference: 'TEST-ARC-A1', designation: '=SOMME(A1:A2)', unite: 'unité', tauxTva: '5.50', prixVenteHt: '1234.50', ...SANS_PRIX_MO, actif: false },
  { famille: 'ARTICLE', reference: 'TEST-ARC-A2', designation: 'TEST Câble 3G2,5', unite: 'm', tauxTva: '20.00', prixVenteHt: '0.00', ...SANS_PRIX_MO, actif: true },
  { famille: 'EQUIPEMENT', reference: 'TEST-ARC-E1', designation: 'TEST Chaudière à condensation', unite: null, tauxTva: '5.50', prixVenteHt: '3999.90', ...SANS_PRIX_MO, actif: true },
];

// --- Jours civils (AAAA-MM-JJ), témoins écrits ici, sans le code du lot ---
const JOUR_MS = 86_400_000;
const ajouterJours = (jour, n) => new Date(Date.parse(`${jour}T00:00:00.000Z`) + n * JOUR_MS).toISOString().slice(0, 10);
const bissextile = (a) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
// Comme `date + interval 'n years'` de PostgreSQL : un 29-02 tombe au 28-02 d'une année non bissextile.
const plusAns = (jour, n) => {
  const a = Number(jour.slice(0, 4)) + n;
  const moisJour = jour.slice(5);
  return moisJour === '02-29' && !bissextile(a) ? `${a}-02-28` : `${String(a).padStart(4, '0')}-${moisJour}`;
};
// Règle de février admise par ExerciceComptable_finFevrier_check (nulle hors d'une clôture au 28-02 ou au 29-02).
const regleAdmise = (cloture) => {
  const moisJour = cloture.slice(5);
  if (moisJour === '02-29') return true;
  if (moisJour === '02-28') return !bissextile(Number(cloture.slice(0, 4)));
  return null;
};
// Exercice saisi de cent jours qui se clôt à `cloture`.
const exerciceClosLe = (cloture) => [ajouterJours(cloture, -99), cloture, regleAdmise(cloture)];
// Règle (d) de conservation_dix_ans_echue (petit lot « Conservation : la date la plus tardive ») : une prise de l'année civile qui
// précède celle de la clôture a son 31-12 plus dix ans déjà passé, si bien que seule la clôture borne son délai. Exercice saisi
// commencé 99 jours avant le 31-12 de l'année d'avant, clos à `cloture` (465 jours au plus, sous la borne de 24 mois).
const finAnneePrecedente = (cloture) => `${Number(cloture.slice(0, 4)) - 1}-12-31`;
const exerciceAcheval = (cloture) => [ajouterJours(finAnneePrecedente(cloture), -99), cloture, regleAdmise(cloture)];
// Une seule clôture passée : hier (l'exercice suivant, déduit, se clôt dans un an).
const clotureHier = (J) => ({ cloture: ajouterJours(J, -1), exercices: [exerciceClosLe(ajouterJours(J, -1))] });
// Deux clôtures passées : C1 saisie (hors de février), il y a quatre cents jours environ, et C2 = C1 + un an, déduite (entre 34 et
// 64 jours avant aujourd'hui) ; la suivante tombe dans dix mois au moins.
const deuxCloturesPassees = (J) => {
  for (let recul = 400; ; recul += 1) {
    const c1 = ajouterJours(J, -recul);
    if (c1.slice(5, 7) !== '02') return { c1, c2: plusAns(c1, 1), exercices: [exerciceClosLe(c1)] };
  }
};

// --- Lecture d'un fichier CSV (même lecture que l'état des périodes à cheval) : BOM, en-tête non entouré de guillemets, puis une
// ligne par fiche, chaque champ entre guillemets (csvComptable), guillemets doublés, séparés par « ; », fin de ligne « \n ».
function champsCsv(ligne) {
  const champs = [];
  let i = 0;
  while (i < ligne.length) {
    assert.equal(ligne[i], '"', `champ sans guillemet ouvrant : ${ligne}`);
    let j = i + 1;
    let valeur = '';
    for (;;) {
      assert.ok(j < ligne.length, `champ sans guillemet fermant : ${ligne}`);
      if (ligne[j] === '"') {
        if (ligne[j + 1] === '"') { valeur += '"'; j += 2; continue; }
        break;
      }
      valeur += ligne[j];
      j += 1;
    }
    champs.push(valeur);
    i = j + 1;
    if (i < ligne.length) { assert.equal(ligne[i], ';', `séparateur attendu après un champ : ${ligne}`); i += 1; }
  }
  return champs;
}
function lireCsv(texte) {
  assert.equal(texte.charCodeAt(0), 0xfeff, 'le fichier commence par le BOM UTF-8');
  assert.ok(texte.endsWith('\n'), 'le fichier finit par un saut de ligne');
  assert.ok(!texte.includes('\r'), 'fins de ligne « \\n »');
  const [entete, ...lignes] = texte.slice(1, -1).split('\n');
  return { entete, lignes: lignes.filter((l) => l !== '').map(champsCsv) };
}
// Lignes attendues du fichier pour LIGNES, une clôture et une date de prise données (cadrage, périmètre 7). Écartent : le point
// décimal (« 65.10 »), un séparateur de milliers (« 1 234,50 »), un montant sans ses zéros (« 120 », « 0 », « 1234,5 »), un taux
// avec ses zéros (« 20,00 », « 5,50 », « 10,00 »), « true »/« false » au lieu de « Oui »/« Non », la formule non neutralisée,
// l'unité « null » d'un équipement, une colonne de prix permutée ; heures par jour sans leur zéro final (« 7,5 », et non « 7,50 ») ;
// taux de l'équipement relu sur sa fiche (5,5), et non le taux par défaut de la colonne (20).
const lignesCsv = (cloture, prise) => [
  [cloture, prise, 'Main d’œuvre', 'TEST-ARC-P1', 'TEST Main d’œuvre électricien', 'heure', '20', '65,10', '58,20', '455,30', '407,40', '240,50', '215,60', '7,25', 'Oui'],
  [cloture, prise, 'Prestation', 'TEST-ARC-P2', 'TEST Dépannage "urgent"; nuit', 'forfait', '10', '120,00', '', '', '', '', '', '', 'Oui'],
  [cloture, prise, 'Main d’œuvre', 'TEST-ARC-P3', 'TEST Main d’œuvre apprenti', 'heure', '20', '32,00', '29,00', '256,00', '232,00', '', '', '7,5', 'Non'],
  [cloture, prise, 'Article', 'TEST-ARC-A1', '\'=SOMME(A1:A2)', 'unité', '5,5', '1234,50', '', '', '', '', '', '', 'Non'],
  [cloture, prise, 'Article', 'TEST-ARC-A2', 'TEST Câble 3G2,5', 'm', '20', '0,00', '', '', '', '', '', '', 'Oui'],
  [cloture, prise, 'Équipement', 'TEST-ARC-E1', 'TEST Chaudière à condensation', '', '5,5', '3999,90', '', '', '', '', '', '', 'Oui'],
];

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('arch');
    let serveur;
    const cles = {};

    // --- Connexions dédiées (transactions simultanées) ---
    const urlBase = () => {
      const url = new URL(process.env.TEST_DATABASE_URL);
      url.pathname = `/${b.nomBase}`;
      return url.toString();
    };
    const nouvelleConnexion = async () => {
      const connexion = new pg.Client({ connectionString: urlBase() });
      await connexion.connect();
      return connexion;
    };

    // --- État de la base ---
    const poserExercices = async (lignes) => {
      await b.sql.query('DELETE FROM "ExerciceComptable"');
      for (const [debut, cloture, finFevrier = null] of lignes) {
        await b.sql.query('INSERT INTO "ExerciceComptable" ("id", "debut", "cloture", "finFevrier", "updatedAt") VALUES ($1, $2::date, $3::date, $4, CURRENT_TIMESTAMP)', [randomUUID(), debut, cloture, finFevrier]);
      }
    };
    const poserFuseau = (fuseau) => b.sql.query('UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = \'singleton\'', [fuseau]);
    // Remise à zéro du banc : archives retirées dans une transaction qui désactive le seul déclencheur de figement des lignes, puis
    // le réactive ; le test vérifie qu'il est de nouveau actif.
    const viderArchives = async () => {
      const connexion = await b.pool.connect();
      try {
        await connexion.query('BEGIN');
        await connexion.query('ALTER TABLE "ArchiveCatalogue" DISABLE TRIGGER "archive_catalogue_immuable"');
        await connexion.query('DELETE FROM "ArchiveCatalogue"');
        await connexion.query('ALTER TABLE "ArchiveCatalogue" ENABLE TRIGGER "archive_catalogue_immuable"');
        await connexion.query('COMMIT');
      } catch (erreur) {
        await connexion.query('ROLLBACK').catch(() => {});
        throw erreur;
      } finally {
        connexion.release();
      }
      const { rows } = await b.sql.query('SELECT tgname, tgenabled::text AS etat FROM pg_trigger WHERE tgrelid = \'"ArchiveCatalogue"\'::regclass AND NOT tgisinternal ORDER BY tgname');
      assert.deepEqual(rows, [{ tgname: 'archive_catalogue_immuable', etat: 'O' }, { tgname: 'archive_catalogue_sans_vidage', etat: 'O' }], 'gardes de l’archive actives');
    };
    const inserer = (connexion, table, fiche) => {
      const donnees = { id: randomUUID(), ...fiche };
      const colonnes = Object.keys(donnees);
      return connexion.query(
        `INSERT INTO "${table}" (${colonnes.map((c) => `"${c}"`).join(', ')}, "updatedAt") VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')}, CURRENT_TIMESTAMP)`,
        colonnes.map((c) => donnees[c]),
      );
    };
    // Catalogue remis au jeu d'essai (ou vidé). Appelé sans exercice : ces écritures ne prennent aucune archive.
    const poserCatalogue = async (avecFiches = true) => {
      await b.sql.query('TRUNCATE "CataloguePrestation", "IntervenantMainOeuvre", "CatalogueArticle", "CatalogueEquipement", "EquipementInstalle"');
      if (!avecFiches) return;
      for (const [table, fiches] of Object.entries(FICHES)) for (const fiche of fiches) await inserer(b.sql, table, fiche);
    };
    // Point de départ d'un test : aucune archive, fuseau donné, catalogue du jeu d'essai, puis les exercices demandés.
    const depart = async ({ exercices = [], fuseau = PARIS, catalogue = true } = {}) => {
      await poserExercices([]);
      await viderArchives();
      await poserFuseau(fuseau);
      await poserCatalogue(catalogue);
      await poserExercices(exercices);
      assert.deepEqual(await archives(), [], 'aucune archive au départ');
    };
    // Archives relues en base : clôture (AAAA-MM-JJ), instant de prise en UTC (milliseconde, comme la colonne), format, lignes.
    const archives = async () => (await b.sql.query(
      'SELECT "cloture"::text AS "cloture", to_char("priseLe", \'YYYY-MM-DD HH24:MI:SS.MS\') AS "prise", "format", "lignes" FROM "ArchiveCatalogue" ORDER BY "cloture"',
    )).rows;
    const archiver = async (maintenant) => (await b.sql.query('SELECT "archiver_catalogue_echu"($1::timestamptz) AS n', [maintenant])).rows[0].n;
    const instantBase = async () => (await b.sql.query('SELECT to_char(clock_timestamp() AT TIME ZONE \'UTC\', \'YYYY-MM-DD HH24:MI:SS.MS\') AS t')).rows[0].t;
    const ms = (texte) => Date.parse(`${texte.replace(' ', 'T')}Z`);
    // Prise à l'horloge réelle : entre deux instants relevés avant et après l'écriture (colonne à la milliseconde, arrondie).
    const priseEntre = (prise, avant, apres, quoi) => {
      assert.ok(ms(prise) >= ms(avant) - 1 && ms(prise) <= ms(apres) + 1, `${quoi} : prise ${prise} hors de [${avant}, ${apres}]`);
    };
    const references = async (table) => (await b.sql.query(`SELECT "reference" FROM "${table}" ORDER BY "reference"`)).rows.map((r) => r.reference);
    // Jour civil de Paris à l'horloge de la base, hors des 120 dernières secondes de la journée (un test ne chevauche pas minuit).
    const jourParis = async () => {
      for (;;) {
        const { rows: [r] } = await b.sql.query(`SELECT to_char(CURRENT_TIMESTAMP AT TIME ZONE '${PARIS}', 'YYYY-MM-DD') AS jour,
          extract(epoch FROM (date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE '${PARIS}') + interval '1 day') - (CURRENT_TIMESTAMP AT TIME ZONE '${PARIS}'))::float8 AS reste`);
        if (r.reste > 120) return r.jour;
        await new Promise((fin) => setTimeout(fin, (r.reste + 2) * 1000));
      }
    };
    // Lecture admise ou refusée par une route, avec les tables écrites pendant l'appel (empreinte de toute la base).
    const appel = async (chemin, auth, statut, quoi) => {
      const avant = await b.empreinte();
      const res = await b.appeler('get', chemin, undefined, auth);
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${res.text?.slice(0, 300)}`);
      return { res, ecrites: tablesChangees(avant, await b.empreinte()) };
    };
    const fichier = (cloture) => (cloture === undefined ? ROUTE_FICHIER : `${ROUTE_FICHIER}?cloture=${encodeURIComponent(cloture)}`);

    before(async () => {
      serveur = await import('../dist/index.js');
      cles.ecriture = (await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST archive clé catalogue ${b.suffixe()}`, scopes: ['catalogue:write'] }), 201)).apiKey;
      cles.tous = (await b.ok(b.appeler('post', '/admin/api-keys', {
        nom: `TEST archive clé tous scopes ${b.suffixe()}`,
        scopes: ['clients:read', 'clients:write', 'catalogue:read', 'catalogue:write', 'equipements:read', 'equipements:write', 'devis:read', 'devis:write', 'company:read', 'chantiers:read', 'chantiers:write', 'chantiers:archive', 'finances:read'],
      }), 201)).apiKey;
      // Le banc a posé la société au fuseau de Paris ; aucun exercice, aucune archive au départ.
      assert.equal((await b.sql.query('SELECT count(*)::int AS n FROM "ExerciceComptable"')).rows[0].n, 0);
      assert.deepEqual(await archives(), []);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Aucune clôture connue
    // ------------------------------------------------------------------------------------------------------------------

    // E6 (1) : « aucune archive tant que la date n'est pas renseignée » ; critère observable « Sans exercice saisi : aucune
    // archive ». Écarte : une clôture supposée (31-12 par défaut) quand aucun exercice n'est saisi.
    test('sans exercice saisi : la prise rend 0, même en 2100 ; ni une écriture du catalogue, ni la consultation, ni le démarrage ne créent d’archive ; la liste est vide', async () => {
      await depart();
      assert.equal(await archiver('2100-01-01 00:00:00 Europe/Paris'), 0);
      assert.equal(await archiver('2027-01-01 00:00:00 Europe/Paris'), 0);
      await b.sql.query('UPDATE "CatalogueArticle" SET "prixVenteHt" = "prixVenteHt" + 1');
      await b.sql.query('TRUNCATE "CatalogueArticle"');
      await serveur.initDb();
      const liste = await appel(ROUTE_LISTE, b.par('SA'), 200, 'liste sans exercice');
      assert.deepEqual(liste.res.body, { archives: [] });
      assert.deepEqual(liste.ecrites, [], 'la liste n’écrit rien');
      const absente = await appel(fichier('31-12-2025'), b.par('SA'), 404, 'fichier sans exercice');
      assert.deepEqual(absente.res.body, { error: REFUS.inconnue });
      assert.deepEqual(absente.ecrites, []);
      assert.deepEqual(await archives(), []);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Déclencheur : la première écriture après la clôture
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, périmètre 3 (« appelée par la base avant toute instruction d'écriture (INSERT, UPDATE, DELETE, TRUNCATE) sur
    // CataloguePrestation, CatalogueArticle, CatalogueEquipement ») ; critère observable « la première écriture du catalogue après la
    // clôture crée l'archive avec l'état d'avant l'écriture ; une seconde n'en crée pas ». Chaque instruction sur chaque table.
    // Écarte : une prise après l'écriture (état d'après), un déclencheur oublié sur une table ou une instruction, une seconde prise.
    test('clôture passée : la première écriture du catalogue (INSERT, UPDATE, DELETE ou TRUNCATE, sur chacune des trois tables) prend l’archive avec l’état d’avant elle ; une seconde écriture n’en prend pas d’autre', async () => {
      const J = await jourParis();
      const { cloture, exercices } = clotureHier(J);
      const ecritures = {
        CataloguePrestation: {
          INSERT: [() => inserer(b.sql, 'CataloguePrestation', { reference: 'TEST-ARC-P9', nom: 'TEST Prestation ajoutée', unite: 'forfait', tauxTva: '20.00', prixVenteHt: '10.00' }), async () => assert.ok((await references('CataloguePrestation')).includes('TEST-ARC-P9'))],
          UPDATE: [() => b.sql.query('UPDATE "CataloguePrestation" SET "prixVenteHt" = "prixVenteHt" + 1'), async () => assert.equal((await b.sql.query('SELECT "prixVenteHt"::text AS p FROM "CataloguePrestation" WHERE "reference" = \'TEST-ARC-P1\'')).rows[0].p, '66.10')],
          DELETE: [() => b.sql.query('DELETE FROM "CataloguePrestation" WHERE "reference" = \'TEST-ARC-P2\''), async () => assert.deepEqual(await references('CataloguePrestation'), ['TEST-ARC-P1', 'TEST-ARC-P3'])],
          TRUNCATE: [() => b.sql.query('TRUNCATE "CataloguePrestation", "IntervenantMainOeuvre"'), async () => assert.deepEqual(await references('CataloguePrestation'), [])],
        },
        CatalogueArticle: {
          INSERT: [() => inserer(b.sql, 'CatalogueArticle', { reference: 'TEST-ARC-A9', nom: 'TEST Article ajouté', unite: 'unité', tauxTva: '20.00', prixVenteHt: '1.00' }), async () => assert.ok((await references('CatalogueArticle')).includes('TEST-ARC-A9'))],
          UPDATE: [() => b.sql.query('UPDATE "CatalogueArticle" SET "actif" = NOT "actif"'), async () => assert.equal((await b.sql.query('SELECT "actif" FROM "CatalogueArticle" WHERE "reference" = \'TEST-ARC-A1\'')).rows[0].actif, true)],
          DELETE: [() => b.sql.query('DELETE FROM "CatalogueArticle" WHERE "reference" = \'TEST-ARC-A1\''), async () => assert.deepEqual(await references('CatalogueArticle'), ['TEST-ARC-A2'])],
          TRUNCATE: [() => b.sql.query('TRUNCATE "CatalogueArticle"'), async () => assert.deepEqual(await references('CatalogueArticle'), [])],
        },
        CatalogueEquipement: {
          INSERT: [() => inserer(b.sql, 'CatalogueEquipement', { reference: 'TEST-ARC-E9', nom: 'TEST Équipement ajouté', tauxTva: '20.00', prixVenteHt: '5.00' }), async () => assert.ok((await references('CatalogueEquipement')).includes('TEST-ARC-E9'))],
          UPDATE: [() => b.sql.query('UPDATE "CatalogueEquipement" SET "tauxTva" = 10'), async () => assert.equal((await b.sql.query('SELECT "tauxTva"::text AS t FROM "CatalogueEquipement"')).rows[0].t, '10.00')],
          DELETE: [() => b.sql.query('DELETE FROM "CatalogueEquipement" WHERE "reference" = \'TEST-ARC-E1\''), async () => assert.deepEqual(await references('CatalogueEquipement'), [])],
          TRUNCATE: [() => b.sql.query('TRUNCATE "CatalogueEquipement", "EquipementInstalle"'), async () => assert.deepEqual(await references('CatalogueEquipement'), [])],
        },
      };
      for (const [table, parInstruction] of Object.entries(ecritures)) {
        for (const [instruction, [ecrire, ecrite]] of Object.entries(parInstruction)) {
          const quoi = `${instruction} sur ${table}`;
          await depart({ exercices });
          const avant = await instantBase();
          await ecrire();
          const apres = await instantBase();
          await ecrite();
          const [archive, ...autres] = await archives();
          assert.deepEqual(autres, [], `${quoi} : une seule archive`);
          assert.ok(archive, `${quoi} : archive prise`);
          assert.equal(archive.cloture, cloture, `${quoi} : clôture d’hier`);
          assert.equal(archive.format, 1, `${quoi} : format`);
          assert.deepEqual(archive.lignes, LIGNES, `${quoi} : état d’avant l’écriture`);
          priseEntre(archive.prise, avant, apres, quoi);
          // Seconde écriture, sur une autre table : aucune nouvelle prise, l'archive reste celle de la première.
          await inserer(b.sql, 'CatalogueArticle', { reference: 'TEST-ARC-A8', nom: 'TEST Article de la seconde écriture', unite: 'unité', tauxTva: '20.00', prixVenteHt: '2.00' });
          assert.deepEqual(await archives(), [archive], `${quoi} : la seconde écriture ne prend pas d’autre archive`);
        }
      }
    });

    // Cadrage, périmètre 3 : la base prend l'archive avant toute écriture, quel qu'en soit l'auteur : écran (session) ou clé
    // d'intégration (le catalogue est ouvert à /api/v1 avec catalogue:write). Un refus de l'API (saisie invalide, avant toute
    // instruction d'écriture) ne prend rien.
    test('écriture par l’API : la modification d’un article par un administrateur (PUT /api/catalogue/articles/:id), ou par une clé catalogue:write (PUT /api/v1/…), prend l’archive avec l’ancien prix ; un refus de saisie n’écrit rien', async () => {
      const J = await jourParis();
      const { cloture, exercices } = clotureHier(J);
      const corps = (prix) => ({ reference: 'TEST-ARC-A2', nom: 'TEST Câble 3G2,5', unite: 'm', tauxTva: 20, prixVenteHt: prix, stockSuivi: false, stockActuel: 0, actif: true });
      for (const [quoi, chemin, auth] of [
        ['administrateur en session', (id) => `/catalogue/articles/${id}`, () => b.par('AD')],
        ['clé catalogue:write', (id) => `/v1/catalogue/articles/${id}`, () => b.entete(cles.ecriture)],
      ]) {
        await depart({ exercices });
        const id = (await b.sql.query('SELECT "id" FROM "CatalogueArticle" WHERE "reference" = \'TEST-ARC-A2\'')).rows[0].id;
        // Refus de saisie (taux de TVA hors des taux français) : 400, rien d'écrit, pas même l'archive.
        const avant = await b.empreinte();
        const refus = await b.appeler('put', chemin(id), { ...corps('2.40'), tauxTva: 7 }, auth());
        assert.equal(refus.status, 400, `${quoi}, refus : ${refus.status} ${JSON.stringify(refus.body)}`);
        assert.deepEqual(tablesChangees(avant, await b.empreinte()), [], `${quoi} : un refus n’écrit rien`);
        // Modification admise : archive de l'état d'avant (0,00), puis le nouveau prix en base.
        const res = await b.appeler('put', chemin(id), corps('2.40'), auth());
        assert.equal(res.status, 200, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
        assert.equal((await b.sql.query('SELECT "prixVenteHt"::text AS p FROM "CatalogueArticle" WHERE "id" = $1', [id])).rows[0].p, '2.40');
        const lues = await archives();
        assert.deepEqual(lues.map((a) => [a.cloture, a.lignes]), [[cloture, LIGNES]], `${quoi} : archive de l’état d’avant la modification`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Fin du jour de clôture, au fuseau de la société
    // ------------------------------------------------------------------------------------------------------------------

    // E6 (1), « instantané pris à la fin du jour de clôture » ; cadrage, périmètres 3 et 5 (jour civil au fuseau de la société) ;
    // critère observable « À 23:59 du jour de clôture (fuseau de la société) : aucune archive ; à 00:00 le lendemain : archive ».
    // Exercice du 01-01-2101 au 31-12-2101. Lectures écartées, cas par cas :
    //  - Paris, minuit le 01-01-2102 (23:00 UTC le 31-12) : une lecture en UTC ne prendrait rien ;
    //  - Nouméa (UTC+11), minuit le 01-01-2102 (13:00 UTC, 14:00 à Paris, le 31-12) : une lecture à Paris ou en UTC ne prendrait rien ;
    //  - Tahiti (UTC−10), dernière microseconde du 31-12-2101 (09:59 UTC, 10:59 à Paris, le 01-01-2102) : une lecture à Paris ou en
    //    UTC prendrait l'archive un jour trop tôt, avant la fin du jour de clôture.
    test('bornes au fuseau de la société : aucune archive jusqu’à la dernière microseconde du jour de clôture, une archive à minuit le lendemain, à Paris, à Nouméa (UTC+11) et à Tahiti (UTC−10) ; l’instant de prise est « maintenant » en UTC', async () => {
      for (const [fuseau, priseUtc] of [[PARIS, '2101-12-31 23:00:00.000'], ['Pacific/Noumea', '2101-12-31 13:00:00.000'], ['Pacific/Tahiti', '2102-01-01 10:00:00.000']]) {
        await depart({ exercices: [['2101-01-01', '2101-12-31']], fuseau });
        assert.equal(await archiver(`2101-12-31 23:59:00 ${fuseau}`), 0, `${fuseau} : 23:59 le jour de clôture`);
        assert.equal(await archiver(`2101-12-31 23:59:59.999999 ${fuseau}`), 0, `${fuseau} : dernière microseconde du jour de clôture`);
        assert.deepEqual(await archives(), [], `${fuseau} : aucune archive le jour de clôture`);
        assert.equal(await archiver(`2102-01-01 00:00:00 ${fuseau}`), 1, `${fuseau} : minuit le lendemain`);
        const lues = await archives();
        assert.deepEqual(lues.map((a) => [a.cloture, a.prise, a.format]), [['2101-12-31', priseUtc, 1]], `${fuseau} : archive de la clôture du 31-12-2101`);
        assert.deepEqual(lues[0].lignes, LIGNES, `${fuseau} : état du catalogue`);
        assert.equal(await archiver(`2102-01-01 00:00:01 ${fuseau}`), 0, `${fuseau} : aucune seconde prise`);
      }
    });

    // Cadrage, périmètre 3 et E6 (1) (« instantané pris à la fin du jour de clôture ») : « maintenant » par défaut est le début de
    // l'instruction qui prend (statement_timestamp), et non celui de sa transaction (CURRENT_TIMESTAMP, défaut de
    // conservation_dix_ans_echue de #942). Écarte cette lecture : une transaction ouverte le jour de la clôture qui écrit le
    // catalogue après minuit ne prendrait pas l'archive avant son écriture, et l'archive prise ensuite recopierait un tarif du
    // nouvel exercice. Transaction ouverte, 300 ms d'attente, puis l'écriture : la prise date de l'écriture.
    test('instant de prise : le début de l’instruction qui prend, et non le début de sa transaction', async () => {
      const J = await jourParis();
      const { cloture, exercices } = clotureHier(J);
      await depart({ exercices });
      const connexion = await nouvelleConnexion();
      const horloge = async (expression) => (await connexion.query(`SELECT to_char(${expression} AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.MS') AS t`)).rows[0].t;
      try {
        await connexion.query('BEGIN');
        const debutTransaction = await horloge('transaction_timestamp()');
        await connexion.query('SELECT pg_sleep(0.3)');
        const avant = await horloge('clock_timestamp()');
        await connexion.query('UPDATE "CatalogueArticle" SET "prixVenteHt" = "prixVenteHt" + 1 WHERE "reference" = \'TEST-ARC-A2\'');
        const apres = await horloge('clock_timestamp()');
        await connexion.query('COMMIT');
        const [archive, ...autres] = await archives();
        assert.deepEqual(autres, [], 'une seule archive');
        assert.equal(archive?.cloture, cloture, 'archive de la clôture d’hier');
        assert.deepEqual(archive.lignes, LIGNES, 'état d’avant l’écriture');
        priseEntre(archive.prise, avant, apres, 'prise par l’écriture, 300 ms après l’ouverture de la transaction');
        assert.ok(ms(archive.prise) - ms(debutTransaction) >= 250, `prise ${archive.prise} au début de la transaction (${debutTransaction})`);
      } finally {
        await connexion.end().catch(() => {});
      }
    });

    // Cadrage, périmètre 5 et C7 : « Europe/Paris s'il est vide ou invalide ». Écarte : un repli en UTC (minuit à Paris est 23:00
    // UTC la veille : rien ne serait pris) ; une erreur qui ferait échouer la prise, donc toute écriture du catalogue.
    test('fuseau de la société vide, nul, fait d’espaces ou invalide : jour civil de Paris, sans erreur, et le catalogue reste modifiable', async () => {
      for (const fuseau of ['', null, '   ', 'Mars/Olympus']) {
        const quoi = `fuseau ${JSON.stringify(fuseau)}`;
        await depart({ exercices: [['2101-01-01', '2101-12-31']], fuseau });
        assert.equal(await archiver('2101-12-31 23:59:59.999999 Europe/Paris'), 0, `${quoi} : dernière microseconde du jour de clôture à Paris`);
        assert.equal(await archiver('2102-01-01 00:00:00 Europe/Paris'), 1, `${quoi} : minuit à Paris`);
        assert.deepEqual((await archives()).map((a) => [a.cloture, a.prise]), [['2101-12-31', '2101-12-31 23:00:00.000']], quoi);
        await b.sql.query('UPDATE "CatalogueArticle" SET "prixVenteHt" = "prixVenteHt" + 1');
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Clôtures connues
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, périmètres 3 et 4 (« Plusieurs clôtures passées sans archive [...] reçoivent le même état » ; « aucune avant le
    // premier exercice saisi ») ; critère observable « Deux clôtures passées sans archive : deux archives, mêmes lignes ». Exercice
    // saisi du 01-01-2101 au 31-12-2101, exercices suivants déduits. Écarte : la seule dernière clôture passée archivée (1 au lieu
    // de 3) ; les seules lignes saisies (1) ; l'exercice en cours archivé (4) ; une clôture avant le premier exercice (31-12-2100) ;
    // une archive déjà prise remplacée ou modifiée par une prise suivante.
    test('plusieurs clôtures passées sans archive : une archive par clôture, saisie ou déduite, au même état et au même instant ; aucune avant le premier exercice ; une archive déjà prise reste intacte quand la clôture suivante est archivée', async () => {
      await depart({ exercices: [['2101-01-01', '2101-12-31']] });
      assert.equal(await archiver('2104-03-01 12:00:00 Europe/Paris'), 3);
      const premieres = await archives();
      assert.deepEqual(premieres.map((a) => [a.cloture, a.prise, a.format]), [
        ['2101-12-31', '2104-03-01 11:00:00.000', 1], ['2102-12-31', '2104-03-01 11:00:00.000', 1], ['2103-12-31', '2104-03-01 11:00:00.000', 1],
      ]);
      for (const archive of premieres) assert.deepEqual(archive.lignes, LIGNES, `clôture du ${archive.cloture} : état présent`);
      // Le catalogue change (à l'horloge réelle, aucune de ces clôtures n'est passée : rien n'est pris), puis la clôture suivante
      // passe : sa seule archive reçoit le nouvel état ; les trois premières restent telles quelles.
      await b.sql.query('UPDATE "CatalogueArticle" SET "prixVenteHt" = 7.70 WHERE "reference" = \'TEST-ARC-A2\'');
      assert.deepEqual(await archives(), premieres, 'une écriture à l’horloge réelle ne prend aucune de ces archives');
      assert.equal(await archiver('2105-01-01 00:00:00 Europe/Paris'), 1);
      const toutes = await archives();
      assert.deepEqual(toutes.slice(0, 3), premieres, 'archives déjà prises intactes');
      assert.equal(toutes.length, 4);
      assert.deepEqual([toutes[3].cloture, toutes[3].prise], ['2104-12-31', '2104-12-31 23:00:00.000']);
      assert.deepEqual(toutes[3].lignes, LIGNES.map((l) => (l.reference === 'TEST-ARC-A2' ? { ...l, prixVenteHt: '7.70' } : l)), 'nouvel état pour la nouvelle clôture');
      assert.equal(await archiver('2105-06-01 00:00:00 Europe/Paris'), 0, 'rien de plus avant la clôture suivante');
    });

    // Cadrage, périmètre 4 : « celles des exercices saisis ou déduits après le dernier saisi, avec les règles de
    // cloture_exercice_du_jour (#942 : contiguïté, borne de 2 000) ». Attendus écrits à la main, puis comparés à l'ensemble des
    // clôtures que rend cloture_exercice_du_jour jour par jour. Écarte : des exercices toujours déduits de la première ligne
    // (31-12-2102 et 31-12-2103 au lieu des clôtures au 30-06) ; une ligne non contiguë reprise (28-02-2103).
    test('clôtures connues : une ligne saisie contiguë d’une autre durée est suivie, une ligne non contiguë est ignorée, comme le fait cloture_exercice_du_jour', async () => {
      const cas = [
        ['ligne contiguë de six mois', [['2101-01-01', '2101-12-31'], ['2102-01-01', '2102-06-30']], ['2101-12-31', '2102-06-30', '2103-06-30']],
        ['ligne non contiguë', [['2101-01-01', '2101-12-31'], ['2102-03-01', '2103-02-28', true]], ['2101-12-31', '2102-12-31', '2103-12-31']],
      ];
      for (const [quoi, exercices, attendues] of cas) {
        await depart({ exercices });
        assert.equal(await archiver('2104-03-01 12:00:00 Europe/Paris'), attendues.length, quoi);
        const lues = (await archives()).map((a) => a.cloture);
        assert.deepEqual(lues, attendues, quoi);
        const { rows } = await b.sql.query(`SELECT DISTINCT "cloture_exercice_du_jour"(j::date)::text AS c FROM generate_series('2100-06-01'::date, '2104-02-29'::date, interval '1 day') AS j
          WHERE "cloture_exercice_du_jour"(j::date) < '2104-03-01'::date ORDER BY 1`);
        assert.deepEqual(rows.map((r) => r.c), attendues, `${quoi} : mêmes clôtures que cloture_exercice_du_jour`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Contenu d'une archive
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, périmètre 2 (« toutes les fiches des trois familles, actives ou non [...] Décimales gardées en texte exact ») et C2
    // (prix de vente seulement) ; hors périmètre : prix d'achat, description, catégorie, stock, fabricant, durée indicative.
    test('contenu : toutes les fiches des trois familles, actives ou non, dans l’ordre (prestations et mains d’œuvre, articles, équipements, puis référence), décimales en texte exact, sans prix d’achat, description, durée, stock ni fabricant ; format 1 ; catalogue vide archivé vide', async () => {
      await depart({ exercices: [['2101-01-01', '2101-12-31']] });
      assert.equal(await archiver('2102-01-01 00:00:00 Europe/Paris'), 1);
      const [archive] = await archives();
      assert.equal(archive.format, 1);
      assert.deepEqual(archive.lignes, LIGNES);
      // Texte exact : chaque prix, taux et nombre d'heures est une chaîne JSON, et non un nombre (un nombre perdrait les zéros de
      // l'échelle, « 65.1 », « 20 »).
      const { rows: types } = await b.sql.query(`SELECT DISTINCT jsonb_typeof(l -> c) AS t FROM "ArchiveCatalogue", jsonb_array_elements("lignes") AS l,
        unnest(ARRAY['tauxTva', 'prixVenteHt', 'prixHeureSousContratHt', 'prixJourHorsContratHt', 'prixJourSousContratHt', 'prixDemiJourneeHorsContratHt', 'prixDemiJourneeSousContratHt', 'heuresParJour']) AS c
        WHERE l -> c IS NOT NULL ORDER BY 1`);
      assert.deepEqual(types.map((r) => r.t), ['null', 'string']);
      const texte = (await b.sql.query('SELECT "lignes"::text AS t FROM "ArchiveCatalogue"')).rows[0].t;
      for (const absent of ['prixAchat', '80.00', '999.99', '2500.00', 'description non archivée', 'Fabricant non archivé', 'stock', '12.345', 'dureeIndicative', 'categorie']) {
        assert.ok(!texte.includes(absent), `« ${absent} » ne figure pas dans l’archive`);
      }
      // Catalogue vide à la clôture (Iris part d'un catalogue vide) : l'archive existe, sans ligne.
      await depart({ exercices: [['2101-01-01', '2101-12-31']], catalogue: false });
      assert.equal(await archiver('2102-01-01 00:00:00 Europe/Paris'), 1);
      assert.deepEqual((await archives()).map((a) => [a.cloture, a.format, a.lignes]), [['2101-12-31', 1, []]]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Figement et conservation
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, périmètre 1 et C6 : « toute modification refusée ; vidage (TRUNCATE) refusé ; suppression refusée tant que
    // conservation_dix_ans_echue("priseLe") (#942) est faux, et jamais avec un fuseau invalide ; aucune purge automatique » ;
    // critère observable « Archive non modifiable, non supprimable avant dix ans ». Depuis le petit lot « Conservation : la date la
    // plus tardive » (option (d) de l'erratum E-1 ; réponse de Nelson du 17-12-2026 ; cadrage du petit lot, périmètre 2), la
    // fonction compte dix ans depuis la plus tardive du 31-12 de l'année civile du jour de la prise et de la clôture de l'exercice
    // qui le contient, au fuseau de la société (C2). Archives écrites en SQL (une prise vieille de dix ans ne se simule pas
    // autrement). Bornes du jour J : `veille` est la clôture la plus récente dont les dix ans sont échus (veille + 10 ans < J),
    // `anniversaire` le lendemain (anniversaire + 10 ans = J, non échu). Seule la clôture borne exactement J : les prises dont
    // l'échéance se joue à la clôture sont faites dans l'année civile qui précède celle de la clôture (exerciceAcheval).
    //
    // Deux prises dépendent du jour : celle du jour de la clôture échue, et celle de 00 h 30, heure de Paris, le 01-01 de l'année de
    // cette clôture (23 h 30 UTC le 31-12 de l'année d'avant). Toutes deux sont de l'année de la clôture échue : non supprimables tant
    // que le 31-12 de cette année plus dix ans n'est pas passé, soit tous les jours sauf le 01-01 (la clôture échue est alors un
    // 31-12, et elles sont supprimables) ; le 01-01, (c) et (d) coïncident à l'horloge réelle (la fonction elle-même est éprouvée
    // à « maintenant » explicite par journal-conservation-exercice.test.mjs). Lectures écartées :
    //  - dix ans depuis la date de la prise : la prise de l'exercice clos à `anniversaire`, faite dans l'année d'avant, aurait ses dix
    //    ans échus ;
    //  - dix ans depuis la colonne `cloture` : la ligne de l'exercice clos à `veille` porte une clôture d'hier (non échue), et la
    //    ligne prise aujourd'hui une clôture de dix ans (échue) ;
    //  - (c) seule, la règle d'avant ce petit lot : la prise du jour de la clôture échue, et celle de 00 h 30 le 01-01, seraient
    //    supprimables (sauf le 01-01) ; (b) seule, 31-12 de l'année plus dix ans : les prises de l'année d'avant d'un exercice clos à
    //    `anniversaire` seraient supprimables ; l'année lue en UTC : la prise de 00 h 30 le 01-01 serait supprimable (sauf le 01-01) ;
    //  - un exercice inconnu (prise avant le premier exercice) tenu pour échu ; un fuseau invalide qui laisserait supprimer.
    test('figement : modification et vidage refusés ; suppression refusée avant le lendemain du dixième anniversaire de la plus tardive du 31-12 de l’année de la prise et de la clôture de l’exercice du jour de la prise, admise ensuite, jamais pour un exercice inconnu ni avec un fuseau invalide ; aucune purge au démarrage', async () => {
      const J = await jourParis();
      let anniversaire = plusAns(J, -10);
      if (plusAns(anniversaire, 10) < J) anniversaire = ajouterJours(anniversaire, 1);
      const veille = ajouterJours(anniversaire, -1);
      const { rows: [bornes] } = await b.sql.query('SELECT ($1::date + interval \'10 years\')::date::text AS a, ($2::date + interval \'10 years\')::date::text AS v', [anniversaire, veille]);
      assert.ok(bornes.a >= J && bornes.v < J, `bornes du ${J} : ${veille} échue (${bornes.v}), ${anniversaire} non échue (${bornes.a})`);
      const precedente = finAnneePrecedente(veille);
      const annee = veille.slice(0, 4);
      // Le 31-12 de l'année de la clôture échue plus dix ans est-il encore à venir ? Oui sauf le 01-01 (clôture échue au 31-12).
      const anneeEnCours = veille.slice(5) !== '12-31';
      assert.equal(plusAns(`${annee}-12-31`, 10) >= J, anneeEnCours, `31-12-${annee} plus dix ans, au ${J}`);
      const insererArchive = async (cloture, jour, heure = '12:00:00') => (await b.sql.query(
        `INSERT INTO "ArchiveCatalogue" ("cloture", "priseLe", "format", "lignes") VALUES ($1::date, (($2::date + $3::time) AT TIME ZONE '${PARIS}') AT TIME ZONE 'UTC', 1, $4::jsonb) RETURNING "id"`,
        [cloture, jour, heure, JSON.stringify(LIGNES)],
      )).rows[0].id;
      const presente = async (id) => (await b.sql.query('SELECT count(*)::int AS n FROM "ArchiveCatalogue" WHERE "id" = $1', [id])).rows[0].n === 1;
      const ligneDe = async (id) => (await b.sql.query('SELECT "cloture"::text, "priseLe"::text, "format", "lignes"::text FROM "ArchiveCatalogue" WHERE "id" = $1', [id])).rows[0];
      const refusee = async (requete, valeurs, message, quoi) => {
        await assert.rejects(b.sql.query(requete, valeurs), (erreur) => {
          assert.equal(erreur.message, message, `${quoi} : message`);
          return true;
        }, quoi);
      };
      const suppressionRefusee = async (id, quoi) => {
        await refusee('DELETE FROM "ArchiveCatalogue" WHERE "id" = $1', [id], MESSAGE_SUPPRESSION, quoi);
        assert.ok(await presente(id), `${quoi} : archive toujours là`);
      };
      const suppressionAdmise = async (id, quoi) => {
        const res = await b.sql.query('DELETE FROM "ArchiveCatalogue" WHERE "id" = $1', [id]).catch((erreur) => assert.fail(`${quoi} : suppression refusée : ${erreur.message}`));
        assert.equal(res.rowCount, 1, `${quoi} : une archive supprimée`);
        assert.ok(!(await presente(id)), `${quoi} : supprimée`);
      };

      // Exercice clos à `veille` (dix ans échus), commencé dans l'année civile précédente.
      await depart({ exercices: [exerciceAcheval(veille)] });
      const echue = await insererArchive(ajouterJours(J, -1), ajouterJours(precedente, -50));
      const finAnnee = await insererArchive(ajouterJours(J, -3), precedente, '23:59:59');
      const inconnue = await insererArchive(ajouterJours(J, -2), ajouterJours(precedente, -200));
      const recente = await insererArchive(ajouterJours(veille, -1), J, '10:00:00');
      const jourCloture = await insererArchive(ajouterJours(J, -4), veille);
      const nouvelAn = await insererArchive(ajouterJours(J, -5), `${annee}-01-01`, '00:30:00');
      // Témoin C2 : la prise de 00 h 30 à Paris le 01-01 porte en UTC le 31-12 de l'année précédente.
      assert.equal((await b.sql.query('SELECT to_char("priseLe", \'YYYY-MM-DD\') AS d FROM "ArchiveCatalogue" WHERE "id" = $1', [nouvelAn])).rows[0].d, precedente, 'prise de 00 h 30 le 01-01 à Paris datée en UTC de l’année précédente');
      const avant = await ligneDe(echue);
      // Modification refusée, même d'une archive dont les dix ans sont échus, quelle que soit la colonne.
      for (const [colonne, valeur] of [['lignes', '\'[]\'::jsonb'], ['priseLe', 'CURRENT_TIMESTAMP'], ['cloture', '\'2000-12-31\'::date'], ['format', '2']]) {
        await refusee(`UPDATE "ArchiveCatalogue" SET "${colonne}" = ${valeur} WHERE "id" = $1`, [echue], MESSAGE_MODIFICATION, `modification de ${colonne}`);
      }
      assert.deepEqual(await ligneDe(echue), avant, 'archive inchangée');
      // Vidage refusé.
      await refusee('TRUNCATE "ArchiveCatalogue"', [], MESSAGE_VIDAGE, 'vidage');
      assert.equal((await archives()).length, 6, 'aucune archive vidée');
      // Aucune purge automatique : ni le démarrage ni la consultation ne suppriment une archive échue.
      await serveur.initDb();
      await b.ok(b.appeler('get', ROUTE_LISTE));
      assert.ok(await presente(echue), 'archive échue gardée par le démarrage et la consultation');
      assert.ok(await presente(finAnnee), 'archive échue de la dernière seconde de l’année gardée par le démarrage et la consultation');
      // Exercice inconnu (prise avant le premier exercice) et prise d'aujourd'hui : refusées.
      await suppressionRefusee(inconnue, 'prise avant le premier exercice');
      await suppressionRefusee(recente, 'prise d’aujourd’hui (colonne cloture de dix ans)');
      // Prises de l'année de la clôture échue : refusées tant que le 31-12 de cette année plus dix ans n'est pas passé.
      if (anneeEnCours) {
        await suppressionRefusee(jourCloture, `prise du jour de la clôture échue (${veille}), 31-12-${annee} plus dix ans à venir`);
        await suppressionRefusee(nouvelAn, `prise de 00 h 30 le 01-01-${annee} à Paris (31-12 de l’année précédente en UTC), 31-12-${annee} plus dix ans à venir`);
      } else {
        await suppressionAdmise(jourCloture, `prise du jour de la clôture échue au 31-12, le 01-01`);
        await suppressionAdmise(nouvelAn, `prise de 00 h 30 le 01-01 de l’année de la clôture échue au 31-12, le 01-01`);
      }
      // Fuseau invalide : jamais, même échue ; fuseau rétabli : admise.
      await poserFuseau('Mars/Olympus');
      await suppressionRefusee(echue, 'fuseau invalide');
      await suppressionRefusee(finAnnee, 'fuseau invalide, dernière seconde de l’année précédente');
      await poserFuseau(PARIS);
      await suppressionAdmise(echue, 'archive prise dans l’année précédant la clôture à la veille du dixième anniversaire');
      await suppressionAdmise(finAnnee, 'archive prise à la dernière seconde de l’année précédant la clôture à la veille du dixième anniversaire');

      // Exercice clos à `anniversaire` (dixième anniversaire aujourd'hui, non échu) : prises dans l'année d'avant (dont le 31-12
      // plus dix ans est passé : seule la clôture les protège) et 50 jours avant la clôture, refusées.
      await depart({ exercices: [exerciceAcheval(anniversaire)] });
      const precedenteAnniversaire = finAnneePrecedente(anniversaire);
      const nonEchue = await insererArchive(ajouterJours(J, -1), ajouterJours(precedenteAnniversaire, -50));
      const nonEchueFinAnnee = await insererArchive(ajouterJours(J, -2), precedenteAnniversaire, '23:59:59');
      const nonEchueJour = await insererArchive(ajouterJours(J, -3), ajouterJours(anniversaire, -50));
      await suppressionRefusee(nonEchue, 'exercice clos il y a dix ans jour pour jour, prise dans l’année d’avant');
      await suppressionRefusee(nonEchueFinAnnee, 'exercice clos il y a dix ans jour pour jour, prise à la dernière seconde de l’année d’avant');
      await suppressionRefusee(nonEchueJour, 'exercice clos il y a dix ans jour pour jour, prise 50 jours avant la clôture');
    });

    // Audit des droits et de la sécurité de #944, remarque R1 : une archive supprimée une fois ses dix ans échus (suppression que
    // le figement admet) n'est pas recréée par la prise suivante avec l'état présent du catalogue, qui n'est pas celui de la fin
    // de son jour, et qui serait de nouveau non supprimable pendant dix ans. Exercice saisi clos il y a douze ans (`c0`), suivants
    // déduits : la clôture de cette année tombe aujourd'hui, celle de l'an prochain dans un an. Écarte : la recréation de `c0`
    // avec les prix du jour quand la clôture suivante passe.
    test('archive supprimée après ses dix ans : la prise suivante ne la recrée pas avec l’état présent du catalogue ; les autres archives restent intactes', async () => {
      const J = await jourParis();
      const c0 = plusAns(J, -12);
      await depart({ exercices: [exerciceClosLe(c0)] });
      // 1. Prise de `c0` le lendemain de sa clôture (instant passé explicite) : état du jeu d'essai.
      assert.equal(await archiver(`${ajouterJours(c0, 1)} 12:00:00 ${PARIS}`), 1, `clôture du ${c0} archivée le lendemain`);
      // 2. Une écriture d'aujourd'hui prend les clôtures passées depuis, puis change les prix.
      await b.sql.query('UPDATE "CatalogueArticle" SET "prixVenteHt" = "prixVenteHt" + 1');
      const avant = await archives();
      assert.ok(avant.length >= 11, `clôtures passées archivées : ${avant.length}`);
      for (const a of avant) assert.deepEqual(a.lignes, LIGNES, `clôture du ${a.cloture} : état d’avant l’écriture`);
      // 3. Suppression de l'archive de `c0`, admise (prise du lendemain de `c0` : exercice clos un an après, plus dix ans échus).
      assert.equal((await b.sql.query('DELETE FROM "ArchiveCatalogue" WHERE "cloture" = $1::date', [c0])).rowCount, 1, 'archive échue supprimée');
      // 4. La clôture d'aujourd'hui passe (prise dans un an) : elle est archivée, `c0` n'est pas recréée.
      assert.equal(await archiver(`${plusAns(J, 1)} 12:00:00 ${PARIS}`), 1, 'seule la clôture d’aujourd’hui est archivée');
      const apres = await archives();
      assert.deepEqual(apres.filter((a) => a.cloture === c0), [], `clôture du ${c0} : aucune archive recréée`);
      assert.deepEqual(apres.filter((a) => a.cloture !== J), avant.filter((a) => a.cloture !== c0), 'archives existantes intactes');
      assert.notDeepEqual(apres.find((a) => a.cloture === J).lignes, LIGNES, 'la clôture d’aujourd’hui porte l’état présent');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Prises simultanées
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, périmètre 3 : « Verrou consultatif de transaction et ON CONFLICT DO NOTHING contre deux prises simultanées ;
    // chemin rapide sans verrou quand la dernière clôture passée a déjà son archive ». Deux clôtures passées. Écarte : deux
    // archives pour une clôture, une erreur d'unicité rendue à l'une des écritures, l'état d'une transaction annulée archivé, une
    // archive perdue quand la première transaction est annulée, un verrou pris à chaque écriture.
    test('deux prises simultanées : la seconde attend le verrou consultatif de la première, une seule archive par clôture, sans erreur ; si la première est annulée, la seconde prend l’archive ; une fois les archives prises, une écriture ne demande plus le verrou', async () => {
      const J = await jourParis();
      const { c1, c2, exercices } = deuxCloturesPassees(J);
      const article = (reference) => ({ reference, nom: `TEST Article ${reference}`, unite: 'unité', tauxTva: '20.00', prixVenteHt: '3.00' });
      const connexions = [];
      const ouvrir = async () => { const c = await nouvelleConnexion(); connexions.push(c); return c; };
      // Attend que la connexion `pid` attende un verrou consultatif ; rend la clé du verrou attendu.
      const attendreVerrou = async (pid) => {
        for (let essai = 0; essai < 200; essai += 1) {
          const { rows } = await b.sql.query('SELECT classid::text AS classid, objid::text AS objid, objsubid FROM pg_locks WHERE pid = $1 AND locktype = \'advisory\' AND NOT granted', [pid]);
          if (rows.length) return rows[0];
          await new Promise((fin) => setTimeout(fin, 25));
        }
        return assert.fail('la seconde transaction n’attend aucun verrou consultatif');
      };
      try {
        // 1. La première valide.
        await depart({ exercices });
        let [a, s] = [await ouvrir(), await ouvrir()];
        const pidS = (await s.query('SELECT pg_backend_pid() AS p')).rows[0].p;
        await a.query('BEGIN');
        await inserer(a, 'CatalogueArticle', article('TEST-ARC-A7'));
        await s.query('BEGIN');
        let finie = false;
        let seconde = inserer(s, 'CatalogueArticle', article('TEST-ARC-A6')).then((r) => { finie = true; return r; });
        const verrou = await attendreVerrou(pidS);
        assert.equal(finie, false, 'la seconde écriture attend');
        const priseA = (await a.query('SELECT to_char("priseLe", \'YYYY-MM-DD HH24:MI:SS.MS\') AS p FROM "ArchiveCatalogue" ORDER BY "cloture"')).rows.map((r) => r.p);
        assert.equal(priseA.length, 2, 'la première transaction a pris les deux archives');
        await a.query('COMMIT');
        await seconde;
        await s.query('COMMIT');
        let lues = await archives();
        assert.deepEqual(lues.map((x) => [x.cloture, x.prise]), [[c1, priseA[0]], [c2, priseA[1]]], 'une archive par clôture, celles de la première transaction');
        for (const x of lues) assert.deepEqual(x.lignes, LIGNES, `clôture du ${x.cloture} : état d’avant les deux écritures`);
        assert.deepEqual(await references('CatalogueArticle'), ['TEST-ARC-A1', 'TEST-ARC-A2', 'TEST-ARC-A6', 'TEST-ARC-A7'], 'les deux écritures sont faites');

        // 2. La première est annulée : la seconde prend les archives, sans l'écriture annulée.
        await depart({ exercices });
        [a, s] = [await ouvrir(), await ouvrir()];
        const pidS2 = (await s.query('SELECT pg_backend_pid() AS p')).rows[0].p;
        await a.query('BEGIN');
        await inserer(a, 'CatalogueArticle', article('TEST-ARC-A7'));
        await s.query('BEGIN');
        // L'instant de prise est le début de l'instruction qui prend (statement_timestamp) : celle de la seconde transaction
        // commence après cet instant, celle de la première avant.
        const avantSeconde = await instantBase();
        finie = false;
        seconde = inserer(s, 'CatalogueArticle', article('TEST-ARC-A6')).then((r) => { finie = true; return r; });
        await attendreVerrou(pidS2);
        assert.equal(finie, false, 'la seconde écriture attend');
        await a.query('ROLLBACK');
        await seconde;
        await s.query('COMMIT');
        lues = await archives();
        assert.deepEqual(lues.map((x) => x.cloture), [c1, c2], 'une archive par clôture après l’annulation de la première');
        for (const x of lues) {
          assert.deepEqual(x.lignes, LIGNES, `clôture du ${x.cloture} : ni l’écriture annulée ni la seconde`);
          assert.ok(ms(x.prise) >= ms(avantSeconde) - 1, `clôture du ${x.cloture} : prise par la seconde transaction (${x.prise}, après ${avantSeconde})`);
        }
        assert.deepEqual(await references('CatalogueArticle'), ['TEST-ARC-A1', 'TEST-ARC-A2', 'TEST-ARC-A6']);

        // 3. Course libre : deux transactions lancées ensemble, sans erreur, une archive par clôture.
        await depart({ exercices });
        const [x1, x2] = [await ouvrir(), await ouvrir()];
        const ecrire = async (c, reference) => { await c.query('BEGIN'); await inserer(c, 'CatalogueArticle', article(reference)); await c.query('COMMIT'); };
        await Promise.all([ecrire(x1, 'TEST-ARC-A5'), ecrire(x2, 'TEST-ARC-A4')]);
        lues = await archives();
        assert.deepEqual(lues.map((x) => x.cloture), [c1, c2]);
        for (const x of lues) assert.deepEqual(x.lignes, LIGNES);

        // 4. Chemin rapide : la dernière clôture passée a son archive ; le verrou de la prise, tenu par une autre session, ne
        //    retient pas une écriture. Témoin : sans archive, la même écriture attend ce verrou (délai d'instruction dépassé).
        const [tenante, ecrivain] = [await ouvrir(), await ouvrir()];
        const cle = verrou.objsubid === 1 ? ['SELECT pg_advisory_lock(($1::bigint << 32) | $2::bigint)', 'SELECT pg_advisory_unlock(($1::bigint << 32) | $2::bigint)']
          : ['SELECT pg_advisory_lock($1::int, $2::int)', 'SELECT pg_advisory_unlock($1::int, $2::int)'];
        await tenante.query(cle[0], [verrou.classid, verrou.objid]);
        await ecrivain.query('SET statement_timeout = \'5s\'');
        await inserer(ecrivain, 'CatalogueArticle', article('TEST-ARC-A3'));
        assert.deepEqual(await archives(), lues, 'aucune nouvelle prise');
        await viderArchives();
        await ecrivain.query('SET statement_timeout = \'1s\'');
        await assert.rejects(inserer(ecrivain, 'CatalogueArticle', article('TEST-ARC-A0')), (erreur) => {
          assert.equal(erreur.code, '57014', `écriture retenue par le verrou de la prise : ${erreur.message}`);
          return true;
        });
        assert.ok(!(await references('CatalogueArticle')).includes('TEST-ARC-A0'), 'écriture annulée');
        assert.deepEqual(await archives(), [], 'aucune archive sans le verrou');
        await tenante.query(cle[1], [verrou.classid, verrou.objid]);
      } finally {
        for (const c of connexions) await c.end().catch(() => {});
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Démarrage et prise impossible
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, périmètre 3 : « à la consultation des archives et au démarrage du serveur (erreur au démarrage journalisée, sans
    // arrêt) ». Choix par défaut écrit dans la migration (« Une erreur de la prise fait échouer l'écriture [...] : l'archive
    // d'abord ») : une écriture du catalogue échoue si la prise échoue. Les erreurs des routes répondent leur message générique,
    // sans détail technique. La prise est rendue impossible en renommant la table, le temps du test, sur la base propre au fichier.
    test('démarrage : une clôture passée sans archive la reçoit ; une prise impossible est journalisée sans arrêter le démarrage, fait échouer l’écriture du catalogue sans rien écrire, et les routes répondent 500 sans détail technique', async (t) => {
      const J = await jourParis();
      const { cloture, exercices } = clotureHier(J);
      await depart({ exercices });
      await serveur.initDb();
      assert.deepEqual((await archives()).map((a) => [a.cloture, a.lignes]), [[cloture, LIGNES]], 'archive prise au démarrage');

      await depart({ exercices });
      const erreurs = t.mock.method(console, 'error', () => {});
      await b.sql.query('ALTER TABLE "ArchiveCatalogue" RENAME TO "ArchiveCatalogue_essai"');
      let liste; let csv; let api; let ecriture;
      try {
        await serveur.initDb();
        ecriture = await b.sql.query('UPDATE "CatalogueArticle" SET "prixVenteHt" = 9.99').then(() => null, (erreur) => erreur);
        const id = (await b.sql.query('SELECT "id" FROM "CatalogueArticle" WHERE "reference" = \'TEST-ARC-A2\'')).rows[0].id;
        api = await b.appeler('put', `/catalogue/articles/${id}`, { reference: 'TEST-ARC-A2', nom: 'TEST Câble 3G2,5', unite: 'm', tauxTva: 20, prixVenteHt: '9.99' }, b.par('AD'));
        liste = await b.appeler('get', ROUTE_LISTE);
        csv = await b.appeler('get', fichier(fr(cloture)));
      } finally {
        await b.sql.query('ALTER TABLE "ArchiveCatalogue_essai" RENAME TO "ArchiveCatalogue"');
      }
      const appelsCatalogue = erreurs.mock.calls.filter((c) => c.arguments[0] === '[CATALOGUE] Prise des archives échues impossible au démarrage :');
      assert.equal(appelsCatalogue.length, 1, 'erreur de la prise journalisée au démarrage');
      assert.ok(appelsCatalogue[0].arguments[1] instanceof Error, 'avec l’erreur');
      assert.ok(ecriture, 'l’écriture du catalogue échoue quand la prise échoue');
      assert.equal(api.status, 500, `modification par l’API : ${api.status} ${JSON.stringify(api.body)}`);
      assert.deepEqual((await b.sql.query('SELECT DISTINCT "prixVenteHt"::text AS p FROM "CatalogueArticle" ORDER BY 1')).rows.map((r) => r.p), ['0.00', '1234.50'], 'aucun prix modifié');
      assert.deepEqual([liste.status, liste.body], [500, { error: REFUS.liste500 }]);
      assert.deepEqual([csv.status, csv.body], [500, { error: REFUS.fichier500 }]);
      for (const res of [liste, csv, api]) assert.ok(!/ArchiveCatalogue|archiver_catalogue|prisma|SELECT|does not exist|relation/i.test(res.text), res.text);
      assert.notEqual(csv.headers['content-type'], 'text/csv; charset=utf-8');
      // Table rétablie : la clôture d'hier n'a toujours pas d'archive ; la consultation suivante la prend, avec l'état inchangé.
      assert.deepEqual(await archives(), []);
      await b.ok(b.appeler('get', ROUTE_LISTE));
      assert.deepEqual((await archives()).map((a) => [a.cloture, a.lignes]), [[cloture, LIGNES]]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Routes : droits
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, périmètre 6 et C4 : « session seulement, administration : requireAuth + requireAdmin, comme l'état des périodes à
    // cheval et l'export comptable ; aucune route /api/v1 ; aucune écriture par l'API » ; critère observable « 401 sans session,
    // 403 hors administration, absent de /api/v1 ». Comptes de etat-periodes-a-cheval.test.mjs. Deux clôtures passées sans archive
    // au départ : un refus, quel qu'il soit, ne prend aucune archive (rien n'est écrit) ; le premier appel admis les prend.
    test('droits : 401 sans session, par un jeton invalide et par une clé d’intégration ; 403 « Accès réservé aux administrateurs » pour les deux assistantes techniques, le comptable et chaque autre type ; aucune route /api/v1 ; aucun refus ne prend d’archive ; 200 au même contenu pour le super administrateur, l’administrateur, l’administrateur aussi commercial et le directeur', async () => {
      const J = await jourParis();
      const { c1, c2, exercices } = deuxCloturesPassees(J);
      await depart({ exercices });
      for (const [nom, chemin] of [['liste', ROUTE_LISTE], ['fichier', fichier(fr(c2))]]) {
        await b.refuse(() => b.appeler('get', chemin, undefined, null), 401, REFUS.authentification, `${nom} sans session`);
        await b.refuse(() => b.appeler('get', chemin, undefined, b.entete('jeton-invalide')), 401, REFUS.session, `${nom}, jeton invalide`);
        await b.refuse(() => b.appeler('get', chemin, undefined, b.entete(cles.tous)), 401, REFUS.session, `${nom}, clé d’intégration`);
        const v1 = await b.refuse(() => b.appeler('get', `/v1${chemin}`, undefined, b.entete(cles.tous)), 404, undefined, `${nom}, porte /api/v1`);
        assert.ok(!('archives' in (v1.body ?? {})) && !v1.text?.startsWith('\uFEFF'), `${nom} : rien rendu par /api/v1`);
        for (const code of HORS_ADMINISTRATION) await b.refuse(() => b.appeler('get', chemin, undefined, b.par(code)), 403, REFUS.admin, `${nom}, ${code}`);
      }
      assert.deepEqual(await archives(), [], 'aucun refus n’a pris d’archive');
      const premier = await appel(ROUTE_LISTE, b.par('SA'), 200, 'liste, super administrateur');
      assert.deepEqual(premier.ecrites, ['ArchiveCatalogue'], 'le premier appel admis prend les archives échues, et rien d’autre');
      assert.deepEqual(premier.res.body.archives.map((a) => [a.cloture, a.nombreLignes]), [[c2, 6], [c1, 6]]);
      let reference;
      for (const code of ADMINISTRATION) {
        const liste = await appel(ROUTE_LISTE, b.par(code), 200, `liste, ${code}`);
        assert.deepEqual(liste.ecrites, [], `liste, ${code} : rien écrit`);
        assert.deepEqual(liste.res.body, premier.res.body, `liste, ${code}`);
        const csv = await appel(fichier(fr(c2)), b.par(code), 200, `fichier, ${code}`);
        assert.deepEqual(csv.ecrites, [], `fichier, ${code} : rien écrit`);
        reference ??= csv.res.text;
        assert.equal(csv.res.text, reference, `fichier, ${code}`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Routes : liste et fichier
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, périmètre 6 : « prend d'abord les archives échues, puis liste { archives: [{ cloture, priseLe, nombreLignes }] }, la
    // plus récente d'abord ». C1 archivée à un instant explicite (lendemain de C1, 10:00 à Paris), C2 passée sans archive. Écarte :
    // une liste lue avant la prise (C2 absente) ; l'ordre croissant ; une clôture décalée d'un jour par un fuseau ; un nombre de
    // fiches relu sur le catalogue présent (copie figée : il change, l'archive non).
    test('liste : prend d’abord les archives échues, puis les rend de la plus récente à la plus ancienne, clôture en AAAA-MM-JJ, instant de prise ISO, nombre de fiches de l’archive (et non du catalogue présent)', async () => {
      const J = await jourParis();
      const { c1, c2, exercices } = deuxCloturesPassees(J);
      await depart({ exercices });
      assert.equal(await archiver(`${ajouterJours(c1, 1)} 10:00:00 Europe/Paris`), 1);
      const [archiveC1] = await archives();
      assert.equal(archiveC1.cloture, c1);
      const avant = await instantBase();
      const { res, ecrites } = await appel(ROUTE_LISTE, b.par('AD'), 200, 'liste');
      const apres = await instantBase();
      assert.deepEqual(ecrites, ['ArchiveCatalogue']);
      const [, archiveC2] = await archives();
      assert.equal(archiveC2.cloture, c2);
      priseEntre(archiveC2.prise, avant, apres, 'prise de C2 par la consultation');
      const iso = (prise) => `${prise.replace(' ', 'T')}Z`;
      assert.deepEqual(res.body, { archives: [
        { cloture: c2, priseLe: iso(archiveC2.prise), nombreLignes: 6 },
        { cloture: c1, priseLe: iso(archiveC1.prise), nombreLignes: 6 },
      ] });
      // Copie figée : le catalogue gagne une fiche et en perd une ; les archives et leur nombre de fiches ne changent pas.
      await inserer(b.sql, 'CatalogueArticle', { reference: 'TEST-ARC-A9', nom: 'TEST Article postérieur', unite: 'unité', tauxTva: '20.00', prixVenteHt: '1.00' });
      await inserer(b.sql, 'CatalogueArticle', { reference: 'TEST-ARC-A8', nom: 'TEST Article postérieur bis', unite: 'unité', tauxTva: '20.00', prixVenteHt: '1.00' });
      await b.sql.query('DELETE FROM "CatalogueEquipement"');
      const relue = await appel(ROUTE_LISTE, b.par('AD'), 200, 'liste relue');
      assert.deepEqual(relue.ecrites, []);
      assert.deepEqual(relue.res.body, res.body);
    });

    // Cadrage, périmètre 7 : « BOM, ;, virgule décimale, csvComptable (garde contre les formules) ; colonnes [...] ; Instantané pris
    // le (JJ-MM-AAAA HH:MM, fuseau de la société) ; [...] Active (Oui/Non). Ordre : famille [...] puis référence. Fichier
    // archive-catalogue-JJ-MM-AAAA.csv ». Archive de la clôture du 31-12-2101 prise à 13:05:59 UTC le 01-01-2102 : 14:05 à Paris
    // (heure d'hiver), 00:05 le 02-01-2102 à Nouméa, 03:05 le 01-01-2102 à Tahiti. Écarte : l'heure UTC (« 13:05 »), une minute
    // arrondie (« 14:06 »), une date de prise lue à Paris quel que soit le fuseau, la date en AAAA-MM-JJ, un fichier relu sur le
    // catalogue présent (modifié après la prise), le nom du fichier en AAAA-MM-JJ.
    test('fichier : BOM, en-tête exact, une ligne par fiche dans l’ordre de l’archive, virgule décimale, montants à deux décimales, taux sans zéros inutiles, « Oui »/« Non », formule neutralisée, guillemets doublés, date de prise JJ-MM-AAAA HH:MM au fuseau de la société, valeurs de l’archive et non du catalogue présent, nom du fichier', async () => {
      await depart({ exercices: [['2101-01-01', '2101-12-31']] });
      assert.equal(await archiver('2102-01-01 13:05:59+00'), 1);
      // Le catalogue change après la prise (à l'horloge réelle, la clôture de 2101 n'est pas passée : rien n'est pris).
      await b.sql.query('UPDATE "CataloguePrestation" SET "prixVenteHt" = "prixVenteHt" + 100');
      await b.sql.query('UPDATE "CatalogueArticle" SET "nom" = "nom" || \' modifié\', "actif" = NOT "actif"');
      for (const [fuseau, prise] of [[PARIS, '01-01-2102 14:05'], ['Pacific/Noumea', '02-01-2102 00:05'], ['Pacific/Tahiti', '01-01-2102 03:05']]) {
        await poserFuseau(fuseau);
        const { res, ecrites } = await appel(fichier('31-12-2101'), b.par('SA'), 200, `fichier, ${fuseau}`);
        assert.deepEqual(ecrites, [], `${fuseau} : la lecture n’écrit rien`);
        assert.equal(res.headers['content-type'], 'text/csv; charset=utf-8');
        assert.equal(res.headers['content-disposition'], 'attachment; filename="archive-catalogue-31-12-2101.csv"');
        const { entete, lignes } = lireCsv(res.text);
        assert.equal(entete, ENTETE, 'en-tête exact');
        assert.deepEqual(lignes, lignesCsv('31-12-2101', prise), `${fuseau} : lignes du fichier`);
        // Texte brut : apostrophe devant la formule, guillemets doublés, point-virgule gardé dans le champ.
        assert.ok(res.text.includes('"\'=SOMME(A1:A2)"'), 'formule neutralisée dans le texte brut');
        assert.ok(res.text.includes('"TEST Dépannage ""urgent""; nuit"'), 'guillemets doublés dans le texte brut');
      }
      // Catalogue vide à la clôture : en-tête seul.
      await poserFuseau(PARIS);
      await depart({ exercices: [['2101-01-01', '2101-12-31']], catalogue: false });
      assert.equal(await archiver('2102-01-01 13:05:59+00'), 1);
      const vide = await appel(fichier('31-12-2101'), b.par('SA'), 200, 'fichier d’un catalogue vide');
      assert.equal(vide.res.text, `\uFEFF${ENTETE}\n`);
    });

    // Cadrage, périmètre 6 : « 400 date invalide (même texte que l'état), 404 « Aucune archive du catalogue pour cette clôture. » » ;
    // le fichier prend d'abord les archives échues (archive.ts : « une clôture passée mais pas encore archivée reçoit son archive
    // avant la lecture »). Clôture d'hier passée sans archive. Écarte : une date invalide qui prendrait ou lirait quand même ; un
    // 404 pour une clôture passée encore sans archive (la prise n'aurait pas eu lieu) ; une archive rendue pour un jour qui n'est
    // pas une clôture, ou pour la clôture de l'exercice en cours.
    test('fichier : 400 au texte exact pour une date absente, vide, invalide ou répétée, sans rien prendre ni écrire ; une clôture passée encore sans archive est prise d’abord, puis rendue ; 404 au texte exact pour un jour sans archive, après la prise', async () => {
      const J = await jourParis();
      const { cloture, exercices } = clotureHier(J);
      await depart({ exercices });
      for (const valeur of [undefined, '', '31-02-2025', '2025-13-01', '32-12-2025', 'demain', '31/12/2025', '31-12-25']) {
        await b.refuse(() => b.appeler('get', fichier(valeur)), 400, REFUS.date, `date ${JSON.stringify(valeur)}`);
      }
      await b.refuse(() => b.appeler('get', `${ROUTE_FICHIER}?cloture=${fr(cloture)}&cloture=${fr(cloture)}`), 400, REFUS.date, 'paramètre répété');
      assert.deepEqual(await archives(), [], 'aucune prise avant une date valide');
      // Clôture passée sans archive : prise, puis rendue.
      const { res, ecrites } = await appel(fichier(fr(cloture)), b.par('DIR'), 200, 'clôture d’hier');
      assert.deepEqual(ecrites, ['ArchiveCatalogue']);
      assert.equal(res.headers['content-disposition'], `attachment; filename="archive-catalogue-${fr(cloture)}.csv"`);
      const { lignes } = lireCsv(res.text);
      assert.deepEqual(lignes.map((l) => [l[0], l[3]]), LIGNES.map((l) => [fr(cloture), l.reference]), 'six fiches de la clôture d’hier');
      // Jours sans archive : aujourd'hui, la clôture de l'exercice en cours (déduit), un jour au hasard.
      for (const date of [fr(J), fr(plusAns(cloture, 1)), '15-06-2020']) {
        await b.refuse(() => b.appeler('get', fichier(date)), 404, REFUS.inconnue, `jour sans archive ${date}`);
      }
      // 404 après la prise : deux clôtures passées sans archive, un jour qui n'en est pas une ; les archives sont prises.
      const deux = deuxCloturesPassees(J);
      await depart({ exercices: deux.exercices });
      const absent = await appel(fichier(fr(J)), b.par('SA'), 404, 'jour sans archive, prise d’abord');
      assert.deepEqual(absent.res.body, { error: REFUS.inconnue });
      assert.deepEqual(absent.ecrites, ['ArchiveCatalogue']);
      assert.deepEqual((await archives()).map((a) => a.cloture), [deux.c1, deux.c2]);
    });
  });
}
