// Lot 6 de la passation, « État des périodes à cheval sur la clôture » (E5 A). Cadrage du 16-12-2026, complété par le
// contrôle de cohérence avant code (B1, B2, N1 à N13).
//
// Décisions et avis appliqués :
//  - réponse de Nelson du 13-12-2026, « E5: A » : pour une clôture autre que le 31-12, un état (export CSV, données sans calcul)
//    est livré avant la première clôture d'un exercice tenu dans Iris qui coupe une période facturée ;
//  - recommandation RC-3 de l'avis de l'expert-comptable du 12-12-2026 sur #846 (section 2.3) : état des périodes à cheval sur
//    la clôture, au jour près, en lecture seule, CSV, droits de l'export comptable ; pour chaque ligne de facture d'échéance qui
//    chevauche la clôture : contrat, client, numéro et date de la facture, période (JJ-MM-AAAA), jours avant et après la
//    clôture, fraction mensuelle avant et après, montant HT net figé, taux de TVA ; nature ; avoirs émis après la clôture sur
//    des périodes antérieures ; aucun calcul du produit constaté d'avance, aucun compte proposé ;
//  - cadrage, points 1 à 7 : route `GET /api/company/exercices/etat-periodes-a-cheval.csv?cloture=…` (requireAuth +
//    requireAdmin, lecture seule, sans journal) ; date lue par dateIsoStricte (JJ-MM-AAAA ou AAAA-MM-JJ, N2), clôture d'un
//    exercice clos ou en cours ; refus 400 (date absente ou invalide), 409 (aucun exercice saisi), 400 (date qui n'est pas une
//    telle clôture) ; sélection (a) et (b) ; lignes annulées listées avec le numéro de l'avoir d'annulation (B2) ; avoirs (i) et
//    (ii) (B1) ; colonnes, BOM, séparateur « ; », csvComptable ; fraction mensuelle en texte exact (règle Q4 A : somme, mois par
//    mois, des jours couverts sur les jours du mois) ; ordre : date de la pièce, numéro, ordre de la ligne ;
//  - textes retenus après le contrôle : natures « Facturé jusqu’à la clôture, jours après », « Facturé après la clôture, jours
//    jusqu’à la clôture », « Avoir » ; refus « La date de clôture de l’état est absente ou invalide (JJ-MM-AAAA). »,
//    « Renseignez d’abord la date de clôture de l’exercice. », « Cette date n’est pas la clôture d’un exercice clos ou en
//    cours. » ; apostrophe typographique (N12) ; montants positifs, comme sur la pièce (N10) ; taux « 20 », « 5,5 » (N11).
//
// Données (N8 : la date du jour n'est pas injectable dans la route). Les factures sont émises par l'API, datées de 2024 et de
// 2025, dans l'ordre de leurs dates (chronologie de la numérotation : toutes les factures de la base sont celles de ce fichier).
// Les avoirs sont créés par l'API sous une horloge figée (`mock.timers`, `Date` seulement, ni les minuteries ni la base ; modèle
// avoir-date-facture-origine.test.mjs), à midi UTC d'un jour de 2024 : leur date, le jour de la société à cet instant, est donc
// fixe, de part et d'autre de la clôture. L'API refuse une clôture d'exercice antérieure à aujourd'hui (exercice-comptable) : les
// exercices clos sont écrits en base, comme une base les porte une fois leur clôture passée ; le reste de la route (statuts clos,
// en cours, à venir) se lit dans GET /api/company/exercices. 2024 est bissextile : 182 jours jusqu'au 30-06-2024, 184 après.
//
// Montants : le lot n'en calcule aucun ; il exporte des montants figés. Chaque attendu de montant est écrit à la main, avec en
// commentaire la lecture qu'il écarte (montant avant remise, TTC, prix unitaire, séparateur de milliers, point décimal, remise
// recalculée, arrondi).
//
// Le banc commun des factures d'échéance (aides/facture-echeance.mjs) fournit la base jetable propre au fichier (copie de la base
// modèle, supprimée en fin de fichier), l'application montée en mémoire, les comptes de chaque type, la société, le paramétrage
// comptable (complété ici de la TVA à 5,5 %) et les mentions légales. Sans TEST_DATABASE_URL, la partie sur base s'annonce
// ignorée : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { before, describe, mock } from 'node:test';
import { banc, fr } from './aides/facture-echeance.mjs';
import { avecOptionsCycleDeVie } from './aides/options-cycle-de-vie.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot 6 (E5 A) : état des périodes à cheval sur la clôture — sélection (a) et (b), bornes, annulations, avoirs (i) et (ii), colonnes, refus et droits';
const ROUTE = '/company/exercices/etat-periodes-a-cheval.csv';

// En-tête exact (cadrage, point 5, apostrophe typographique, N12), écrit à la main.
const ENTETE = 'Nature;Contrat;Type de contrat;Client;Pièce;Date de la pièce;Facture d’origine;Avoir d’annulation;Désignation;Début des jours couverts;Fin des jours couverts;Jours jusqu’à la clôture;Jours après la clôture;Fraction mensuelle jusqu’à la clôture;Fraction mensuelle après la clôture;Montant HT net;Remise HT;Taux de TVA (%);Régularisation';
const NATURE_A = 'Facturé jusqu’à la clôture, jours après';
const NATURE_B = 'Facturé après la clôture, jours jusqu’à la clôture';
const NATURE_AVOIR = 'Avoir';
const REFUS_ETAT = {
  date: 'La date de clôture de l’état est absente ou invalide (JJ-MM-AAAA).',
  sansExercice: 'Renseignez d’abord la date de clôture de l’exercice.',
  pasUneCloture: 'Cette date n’est pas la clôture d’un exercice clos ou en cours.',
  admin: 'Accès réservé aux administrateurs',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
};

// Lecture d'un fichier de l'état : BOM, en-tête non entouré de guillemets (comme l'export comptable), puis une ligne par
// enregistrement, chaque champ entre guillemets (csvComptable), guillemets doublés, séparés par « ; », fin de ligne « \n ».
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
  return { entete, lignes: lignes.map(champsCsv) };
}

// Lignes attendues, colonne par colonne (cadrage, point 5). Échéance : 19 colonnes, « Facture d’origine » vide ; avoir : jours,
// fractions, remise et régularisation vides.
const ligneEcheance = (o) => [
  o.nature, o.contrat, o.type, o.client, o.piece, fr(o.date), '', o.annulation ?? '', o.designation, fr(o.debut), fr(o.fin),
  String(o.joursAvant), String(o.joursApres), o.fractionAvant, o.fractionApres, o.montant, o.remise ?? '0,00', o.taux, o.regularisation ?? 'Non',
];
const ligneAvoir = (o) => [NATURE_AVOIR, o.contrat, o.type, o.client, o.piece, fr(o.date), o.origine, '', o.designation, '', '', '', '', '', '', o.montant, '', o.taux, ''];
const COL = { nature: 0, piece: 4, date: 5, origine: 6, annulation: 7, designation: 8 };

// ---------------------------------------------------------------------------------------------------------------------
// Partie pure du module (sans base) : fonctions compilées appelées directement.
// ---------------------------------------------------------------------------------------------------------------------
describe('Lot 6 (E5 A) : état des périodes à cheval sur la clôture — fonctions pures (jours, fraction mensuelle, nature, formats, contenu)', () => {
  let m; let echeancier; let Decimal;
  before(async () => {
    m = await import('../dist/src/domaines/administration/etatPeriodesACheval.js');
    echeancier = await import('../dist/src/domaines/contratsRecurrents/echeancier.js');
    ({ Prisma: { Decimal } } = await import('@prisma/client'));
  });

  // Cadrage, point 5 : « Jours jusqu’à la clôture », « Jours après la clôture » (entiers, bornes comprises).
  test('jours couverts : bornes comprises, année bissextile ou non, un seul jour, intervalle vide à 0', () => {
    assert.equal(m.joursCouverts('2024-01-01', '2024-06-30'), 182); // écarte 181 (borne exclue) et 183
    assert.equal(m.joursCouverts('2024-07-01', '2024-12-31'), 184);
    assert.equal(m.joursCouverts('2023-01-01', '2023-06-30'), 181); // février non bissextile
    assert.equal(m.joursCouverts('2024-01-01', '2024-12-31'), 366);
    assert.equal(m.joursCouverts('2023-01-01', '2023-12-31'), 365);
    assert.equal(m.joursCouverts('2024-06-30', '2024-06-30'), 1);
    assert.equal(m.joursCouverts('2024-03-30', '2024-04-01'), 3); // passage à l'heure d'été sans effet
    assert.equal(m.joursCouverts('2024-10-26', '2024-10-28'), 3); // passage à l'heure d'hiver sans effet
    assert.equal(m.joursCouverts('2024-07-01', '2024-06-30'), 0);
    assert.equal(m.joursCouverts('2024-12-31', '2024-01-01'), 0);
  });

  test('parties de la clôture : jusqu’à elle comprise, après elle dès le lendemain, partie vide nulle', () => {
    assert.deepEqual(m.partsDeLaCloture('2024-01-01', '2024-12-31', '2024-06-30'), { avant: ['2024-01-01', '2024-06-30'], apres: ['2024-07-01', '2024-12-31'] });
    // Entièrement avant, fin le jour de la clôture : aucune partie après.
    assert.deepEqual(m.partsDeLaCloture('2024-06-01', '2024-06-30', '2024-06-30'), { avant: ['2024-06-01', '2024-06-30'], apres: null });
    // Entièrement après.
    assert.deepEqual(m.partsDeLaCloture('2024-07-01', '2024-07-31', '2024-06-30'), { avant: null, apres: ['2024-07-01', '2024-07-31'] });
    // Début le jour de la clôture : ce jour-là est « jusqu’à la clôture ».
    assert.deepEqual(m.partsDeLaCloture('2024-06-30', '2024-07-31', '2024-06-30'), { avant: ['2024-06-30', '2024-06-30'], apres: ['2024-07-01', '2024-07-31'] });
    assert.deepEqual(m.partsDeLaCloture('2024-06-30', '2024-06-30', '2024-06-30'), { avant: ['2024-06-30', '2024-06-30'], apres: null });
    // Entièrement avant, fin avant la clôture (facture en retard de plus d'un mois) : la partie jusqu'à la clôture finit avec les
    // jours couverts (écarte [début, clôture], exact pour une ligne qui chevauche la clôture, faux ici : 61 jours au lieu de 31).
    assert.deepEqual(m.partsDeLaCloture('2024-05-01', '2024-05-31', '2024-06-30'), { avant: ['2024-05-01', '2024-05-31'], apres: null });
    assert.deepEqual(m.partsDeLaCloture('2024-02-10', '2024-02-20', '2024-06-30'), { avant: ['2024-02-10', '2024-02-20'], apres: null });
    // Fin le lendemain de la clôture : un jour après.
    assert.deepEqual(m.partsDeLaCloture('2024-06-01', '2024-07-01', '2024-06-30'), { avant: ['2024-06-01', '2024-06-30'], apres: ['2024-07-01', '2024-07-01'] });
    // Lendemain d'une clôture au 31-12, au 28-02 d'une année bissextile ou non, au 30-11.
    assert.deepEqual(m.partsDeLaCloture('2024-10-01', '2025-03-31', '2024-12-31'), { avant: ['2024-10-01', '2024-12-31'], apres: ['2025-01-01', '2025-03-31'] });
    assert.deepEqual(m.partsDeLaCloture('2024-02-01', '2024-03-31', '2024-02-28'), { avant: ['2024-02-01', '2024-02-28'], apres: ['2024-02-29', '2024-03-31'] });
    assert.deepEqual(m.partsDeLaCloture('2023-02-01', '2023-03-31', '2023-02-28'), { avant: ['2023-02-01', '2023-02-28'], apres: ['2023-03-01', '2023-03-31'] });
    assert.deepEqual(m.partsDeLaCloture('2025-10-01', '2025-12-31', '2025-11-30'), { avant: ['2025-10-01', '2025-11-30'], apres: ['2025-12-01', '2025-12-31'] });
  });

  // Cadrage, point 6 (exemples du cadrage : « 6 mois » ; « 16/30 » ; « 16/30 + 1 mois » ; « 1 mois + 15/29 » ; « 0 ») ;
  // demande de Claude Code : février bissextile et non bissextile, mois partiels aux deux bouts, intervalle dans un seul mois,
  // mois entier, vide.
  test('fraction mensuelle en texte exact : « N mois » pour les mois entiers consécutifs, « j/n » pour un mois partiel, dans l’ordre, joints par « + », « 0 » pour une partie vide', () => {
    const cas = [
      [null, '0'],
      [['2024-01-01', '2024-06-30'], '6 mois'], // écarte « 6 » et « 182/366 »
      [['2024-07-01', '2024-12-31'], '6 mois'],
      [['2024-01-01', '2024-12-31'], '12 mois'],
      [['2024-11-15', '2024-11-30'], '16/30'],
      [['2024-11-15', '2024-12-31'], '16/30 + 1 mois'],
      [['2024-01-01', '2024-02-15'], '1 mois + 15/29'], // février 2024 : 29 jours
      [['2023-01-01', '2023-02-15'], '1 mois + 15/28'], // février 2023 : 28 jours
      [['2024-02-15', '2024-06-30'], '15/29 + 4 mois'],
      [['2023-02-15', '2023-06-30'], '14/28 + 4 mois'],
      [['2024-02-01', '2024-02-29'], '1 mois'],
      [['2023-02-01', '2023-02-28'], '1 mois'],
      [['2024-02-01', '2024-02-28'], '28/29'], // écarte un mois entier lu « 28 jours au moins »
      [['2024-01-20', '2024-03-10'], '12/31 + 1 mois + 10/31'], // mois partiels aux deux bouts
      [['2024-01-20', '2024-05-10'], '12/31 + 3 mois + 10/31'],
      [['2024-11-15', '2024-11-20'], '6/30'],
      [['2024-06-30', '2024-06-30'], '1/30'],
      [['2024-12-15', '2025-01-14'], '17/31 + 14/31'], // deux mois partiels de 31 jours : pas « 1 mois »
      [['2024-01-01', '2024-01-31'], '1 mois'],
      [['2024-01-01', '2024-01-30'], '30/31'],
      [['2024-10-01', '2025-03-31'], '6 mois'], // à cheval sur deux années
      [['2025-10-01', '2025-11-30'], '2 mois'],
      [['2025-12-01', '2025-12-31'], '1 mois'],
    ];
    for (const [intervalle, attendu] of cas) assert.equal(m.fractionMensuelleTexte(intervalle), attendu, JSON.stringify(intervalle));
  });

  // N3 du contrôle : `fractionMensuelle` de l'échéancier, exportée sans changement, est la règle Q4 A ; le texte doit en être
  // l'écriture exacte : la somme de ses termes (« N mois » vaut N, « j/n » vaut j/n) égale la fraction de l'échéancier.
  test('fraction mensuelle en texte : la somme de ses termes égale la fraction de la règle de facturation (fractionMensuelle de l’échéancier), sur une série d’intervalles', () => {
    const valeur = (texte) => {
      if (texte === '0') return [0n, 1n];
      let n = 0n; let d = 1n;
      for (const terme of texte.split(' + ')) {
        const mois = /^(\d+) mois$/.exec(terme);
        const partiel = /^(\d+)\/(\d+)$/.exec(terme);
        assert.ok(mois || partiel, `terme inattendu « ${terme} » dans « ${texte} »`);
        const [tn, td] = mois ? [BigInt(mois[1]), 1n] : [BigInt(partiel[1]), BigInt(partiel[2])];
        if (partiel) assert.ok(tn > 0n && tn < td, `mois partiel « ${terme} » : de 1 au nombre de jours du mois moins un`);
        n = n * td + tn * d; d *= td;
      }
      return [n, d];
    };
    const jour = (base, decalage) => new Date(Date.parse(`${base}T00:00:00.000Z`) + decalage * 86_400_000).toISOString().slice(0, 10);
    const intervalles = [];
    // Série déterministe : débuts du 01-01-2023 au 31-12-2025 tous les 7 jours, longueurs de 0 à 400 jours (pas de 13), plus les
    // débuts et fins de mois de février.
    for (let k = 0; k < 1096; k += 7) for (let l = 0; l <= 400; l += 13) intervalles.push([jour('2023-01-01', k), jour('2023-01-01', k + l)]);
    for (const [debut, fin] of [['2024-02-29', '2024-02-29'], ['2024-02-28', '2024-03-01'], ['2023-02-28', '2023-03-01'], ['2024-01-31', '2024-03-01'], ['2023-12-31', '2025-01-01']]) intervalles.push([debut, fin]);
    for (const [debut, fin] of intervalles) {
      const texte = m.fractionMensuelleTexte([debut, fin]);
      const [n, d] = valeur(texte);
      const [rn, rd] = echeancier.fractionMensuelle(debut, fin);
      assert.equal(n * rd, rn * d, `${debut} → ${fin} : « ${texte} » ≠ ${rn}/${rd}`);
    }
    assert.ok(intervalles.length > 4000, `${intervalles.length} intervalles`);
  });

  // Cadrage, point 3 : (a) date de la facture ≤ clôture et fin > clôture ; (b) date > clôture et début ≤ clôture.
  test('nature d’une échéance : (a) facture au plus tard à la clôture et jours après elle, (b) facture après la clôture et jours jusqu’à elle, aux bornes', () => {
    const C = '2024-06-30';
    assert.equal(m.natureEcheance('2024-01-01', '2024-01-01', '2024-12-31', C), NATURE_A);
    assert.equal(m.natureEcheance(C, '2024-03-01', '2024-12-31', C), NATURE_A); // facture du jour de la clôture : (a)
    assert.equal(m.natureEcheance('2024-01-01', '2024-09-01', '2024-12-31', C), NATURE_A); // entièrement après, facturée avant
    assert.equal(m.natureEcheance('2024-01-01', '2024-01-01', '2024-07-01', C), NATURE_A); // un seul jour après
    assert.equal(m.natureEcheance('2024-06-01', '2024-06-01', C, C), null); // fin le jour de la clôture, facture avant
    assert.equal(m.natureEcheance(C, '2024-06-01', C, C), null); // fin et facture le jour de la clôture
    assert.equal(m.natureEcheance('2024-12-31', '2024-02-15', '2024-12-31', C), NATURE_B);
    assert.equal(m.natureEcheance('2024-07-05', '2024-06-01', C, C), NATURE_B); // entièrement avant, facturée en retard
    assert.equal(m.natureEcheance('2024-07-01', C, C, C), NATURE_B); // début le jour de la clôture, facture après
    assert.equal(m.natureEcheance('2024-07-01', '2024-07-01', '2024-07-31', C), null); // entièrement après, facturée après
    assert.equal(m.natureEcheance('2024-03-01', '2024-01-01', '2024-05-31', C), null); // entièrement dans l'exercice
  });

  // Cadrage, point 5 : montant « virgule décimale, deux décimales, sans séparateur de milliers » ; taux « virgule décimale, zéros
  // finals retirés : « 20 », « 5,5 », « 0 » » (N11).
  test('montant et taux au format du fichier : virgule décimale, deux décimales pour un montant, zéros finals retirés pour un taux, jamais de séparateur de milliers', () => {
    for (const [valeur, attendu] of [
      [1200, '1200,00'], [new Decimal('1200'), '1200,00'], [new Decimal('1444.37'), '1444,37'], [0, '0,00'], [new Decimal('0'), '0,00'],
      [new Decimal('0.1'), '0,10'], [new Decimal('15.5'), '15,50'], [new Decimal('9999999999.99'), '9999999999,99'], ['3.45', '3,45'],
    ]) assert.equal(m.montantCsv(valeur), attendu, String(valeur));
    for (const [valeur, attendu] of [
      [20, '20'], [new Decimal('20.00'), '20'], [new Decimal('5.5'), '5,5'], [new Decimal('5.50'), '5,5'], [0, '0'], [new Decimal('0.00'), '0'],
      [10, '10'], [new Decimal('10.00'), '10'], [new Decimal('2.1'), '2,1'], [new Decimal('1.75'), '1,75'], [new Decimal('0.5'), '0,5'],
      [new Decimal('100'), '100'], [new Decimal('19.6'), '19,6'], ['8.5', '8,5'],
    ]) assert.equal(m.tauxCsv(valeur), attendu, String(valeur));
  });

  // Contenu du fichier à partir de données lues (pur) : cas inatteignables par l'API ou qui en isolent une règle.
  test('contenu de l’état : colonne « Avoir d’annulation » (numéro de l’avoir d’annulation, « Annulée » sans avoir d’annulation numéroté, vide pour une ligne non annulée), contrat de l’avoir, garde de la nature, ordre, BOM, guillemets et formules', () => {
    const C = '2024-06-30';
    const d = (j) => new Date(`${j}T00:00:00.000Z`);
    const echeance = (o) => ({
      debut: d(o.debut ?? '2024-01-01'), fin: d(o.fin ?? '2024-12-31'), remiseHt: o.remise ?? new Decimal('0'), regularisation: o.regularisation ?? false, annulee: o.annulee ?? false,
      contratRecurrent: { libelle: o.contrat ?? 'TEST Contrat', type: o.type ?? 'ABONNEMENT' },
      factureLigne: { ordre: o.ordre ?? 0, designation: o.designation ?? 'TEST Ligne', totalHt: new Decimal(o.montant ?? '10'), tauxTva: new Decimal(o.taux ?? '20') },
      facture: { id: o.numero, numero: o.numero, dateEmission: d(o.date ?? '2024-01-01'), clientRaisonSociale: o.client ?? 'TEST Client', avoirs: o.avoirs ?? [] },
    });
    const avoir = (o) => ({
      numero: o.numero, dateEmission: d(o.date), clientRaisonSociale: o.client ?? 'TEST Client', contratRecurrent: o.contrat ?? null,
      factureOrigine: o.origine === undefined ? null : { numero: o.origine, contratRecurrent: o.contratOrigine ?? null },
      lignes: o.lignes ?? [{ ordre: 0, designation: 'TEST Avoir', totalHt: new Decimal('1'), tauxTva: new Decimal('20') }],
    });
    const echeances = [
      // Ordre de la ligne en nombre : 10 après 2 (écarte une comparaison en texte).
      echeance({ numero: 'F2024-0002', ordre: 10, designation: 'TEST dix' }),
      echeance({ numero: 'F2024-0002', ordre: 2, designation: 'TEST deux', annulee: true, avoirs: [{ numero: 'A2024-0005', estAvoirAnnulation: false }, { numero: 'A2024-0007', estAvoirAnnulation: true }] }),
      echeance({ numero: 'F2024-0001', designation: 'TEST annulée sans avoir', annulee: true, avoirs: [{ numero: 'A2024-0005', estAvoirAnnulation: false }] }),
      echeance({ numero: 'F2024-0003', designation: 'TEST non annulée', avoirs: [{ numero: 'A2024-0009', estAvoirAnnulation: true }], type: 'AUTRE', regularisation: true }),
      echeance({ numero: 'F2024-0004', designation: 'TEST annulée, avoir non numéroté', annulee: true, avoirs: [{ numero: null, estAvoirAnnulation: true }] }),
      // Garde de la nature : entièrement dans l'exercice, facturée dans l'exercice : écartée même si la lecture la rendait.
      echeance({ numero: 'F2024-0000', fin: '2024-05-31', designation: 'TEST hors état' }),
      echeance({ numero: 'F2024-0009', date: '2024-07-02', debut: '2024-06-01', fin: C, designation: '=SOMME(A1:A9)', client: '@Client', contrat: 'TEST "Contrat"; avec point-virgule' }),
    ];
    const avoirs = [
      avoir({ numero: 'A2024-0008', date: '2024-07-02', origine: 'F2024-0009', contratOrigine: { libelle: 'TEST Origine', type: 'MAINTENANCE' } }),
      avoir({ numero: 'A2024-0006', date: '2024-03-01', origine: 'F2024-0001', contrat: { libelle: 'TEST Propre', type: 'ABONNEMENT' }, lignes: [
        { ordre: 1, designation: '-moins', totalHt: new Decimal('2'), tauxTva: new Decimal('5.5') },
        { ordre: 0, designation: '-5', totalHt: new Decimal('3'), tauxTva: new Decimal('0') },
      ] }),
      avoir({ numero: 'A2024-0010', date: '2024-07-02', client: '+Client' }),
    ];
    const texte = m.contenuEtat(echeances, avoirs, C);
    const { entete, lignes } = lireCsv(texte);
    assert.equal(entete, ENTETE);
    const resume = lignes.map((l) => [l[COL.piece], l[COL.designation], l[COL.annulation]]);
    assert.deepEqual(resume, [
      ['F2024-0001', 'TEST annulée sans avoir', 'Annulée'],
      ['F2024-0002', 'TEST deux', 'A2024-0007'], // l'avoir d'annulation, et non le premier avoir de la facture
      ['F2024-0002', 'TEST dix', ''],
      ['F2024-0003', 'TEST non annulée', ''],
      ['F2024-0004', 'TEST annulée, avoir non numéroté', 'Annulée'],
      ['A2024-0006', '-5', ''], // nombre : pas d'apostrophe ; lignes de l'avoir dans l'ordre de leur rang
      ['A2024-0006', '\'-moins', ''],
      ['A2024-0008', 'TEST Avoir', ''], // 02-07-2024 : « A… » avant « F… »
      ['A2024-0010', 'TEST Avoir', ''],
      ['F2024-0009', '\'=SOMME(A1:A9)', ''],
    ]);
    const parPiece = Object.fromEntries(lignes.map((l) => [`${l[COL.piece]} ${l[COL.designation]}`, l]));
    // Type inconnu repris tel quel ; régularisation « Oui ».
    assert.deepEqual(parPiece['F2024-0003 TEST non annulée'].slice(2, 3), ['AUTRE']);
    assert.equal(parPiece['F2024-0003 TEST non annulée'][18], 'Oui');
    // Contrat de l'avoir : le sien, à défaut celui de sa facture d'origine, à défaut vide.
    assert.deepEqual(parPiece['A2024-0008 TEST Avoir'], ['Avoir', 'TEST Origine', 'Maintenance', 'TEST Client', 'A2024-0008', '02-07-2024', 'F2024-0009', '', 'TEST Avoir', '', '', '', '', '', '', '1,00', '', '20', '']);
    assert.deepEqual(parPiece['A2024-0006 -5'].slice(0, 7), ['Avoir', 'TEST Propre', 'Abonnement', 'TEST Client', 'A2024-0006', '01-03-2024', 'F2024-0001']);
    assert.deepEqual(parPiece['A2024-0006 -5'].slice(15), ['3,00', '', '0', '']);
    assert.deepEqual(parPiece['A2024-0010 TEST Avoir'].slice(0, 7), ['Avoir', '', '', '\'+Client', 'A2024-0010', '02-07-2024', '']);
    // Formules et guillemets : chaque champ passe par csvComptable.
    const formule = parPiece['F2024-0009 \'=SOMME(A1:A9)'];
    assert.deepEqual(formule.slice(0, 4), [NATURE_B, 'TEST "Contrat"; avec point-virgule', 'Abonnement', '\'@Client']);
    assert.ok(texte.includes('"TEST ""Contrat""; avec point-virgule"'), 'guillemets doublés dans le texte brut');
    assert.ok(texte.includes('"\'=SOMME(A1:A9)"'), 'apostrophe devant la formule dans le texte brut');
    // Sans ligne : en-tête seul.
    assert.equal(m.contenuEtat([], [], C), `﻿${ENTETE}\n`);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Route, sur PostgreSQL jetable.
// ---------------------------------------------------------------------------------------------------------------------
if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('e5r');
    const C = '2024-06-30';
    // Pièces et contrats du jeu d'essai, remplis par le `before` ci-dessous.
    const k = {}; // clients
    const p = {}; // contrats
    const f = {}; // factures, relues en base
    const a = {}; // avoirs, relus en base

    // --- Aides ---
    const etat = (cloture, auth = b.par('SA')) => b.appeler('get', cloture === undefined ? ROUTE : `${ROUTE}?cloture=${encodeURIComponent(cloture)}`, undefined, auth);
    // Lecture admise : 200, type et nom du fichier, aucune écriture (empreinte de toute la base, journaux compris).
    const lireEtat = async (cloture, { auth = b.par('SA'), nomAttendu } = {}) => {
      const avant = await b.empreinte();
      const res = await etat(cloture, auth);
      assert.equal(res.status, 200, `état au ${cloture} : ${res.status} ${res.text}`);
      assert.deepEqual(tablesChangees(avant, await b.empreinte()), [], `état au ${cloture} : une lecture n’écrit rien, pas même au journal`);
      assert.equal(res.headers['content-type'], 'text/csv; charset=utf-8');
      if (nomAttendu) assert.equal(res.headers['content-disposition'], `attachment; filename="${nomAttendu}"`);
      return { texte: res.text, ...lireCsv(res.text) };
    };
    const refuse = (cloture, statut, message, quoi, auth) => b.refuse(() => etat(cloture, auth), statut, message, quoi);
    // Exercices écrits en base : la table est vidée puis remplie (l'API refuse une clôture antérieure à aujourd'hui).
    const poserExercices = async (lignes) => {
      await b.sql.query('DELETE FROM "ExerciceComptable"');
      for (const [debut, cloture, finFevrier = null] of lignes) {
        await b.sql.query('INSERT INTO "ExerciceComptable" ("id", "debut", "cloture", "finFevrier", "updatedAt") VALUES (gen_random_uuid()::text, $1, $2, $3, now())', [debut, cloture, finFevrier]);
      }
    };
    // Exercice du 01-01-2024 au 30-06-2024, puis exercices déduits de douze mois : clôtures 30-06-2024, 30-06-2025, 30-06-2026
    // (closes), puis celle de l'exercice en cours et celle de l'exercice à venir.
    const EXERCICES_JUIN = [['2024-01-01', '2024-06-30']];
    const exercicesLus = async () => (await b.ok(b.appeler('get', '/company/exercices'))).exercices.map((e) => ({ cloture: e.cloture.slice(0, 10), statut: e.statut }));
    // Avoir créé sous une horloge figée à midi UTC du jour donné (même jour à Paris) : sa date est ce jour-là.
    const sousHorloge = async (jour, corps) => {
      mock.timers.enable({ apis: ['Date'], now: new Date(`${jour}T12:00:00.000Z`) });
      try { return await corps(); } finally { mock.timers.reset(); }
    };
    const nouveauClient = async (nom) => {
      let client;
      for (let essai = 1; ; essai += 1) {
        const res = await b.appeler('post', '/clients', { raisonSociale: nom, siren: b.sirenLibre() });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        client = res.body;
        break;
      }
      await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: 'TEST E5 Facturation', adresse: '5 rue de la Clôture', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
      return client;
    };
    const ligneContrat = (designation, prix, { periodePrix = 'MOIS', tauxTva = '20', dateDebut }) => ({ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: String(prix), periodePrix, tauxTva, dateDebut });
    // Lot K-3a-1 : options du cycle de vie complétées (aides/options-cycle-de-vie.mjs).
    const contrat = (client, { type = 'ABONNEMENT', periodicite, terme = 'A_ECHOIR', tauxRemise = null, debut, libelle, lignes }) => b.ok(b.appeler('post', '/contrats-recurrents', avecOptionsCycleDeVie({
      clientId: client.id, type, libelle, dateDebut: debut, periodiciteFacturationMois: periodicite, terme, dureeEngagementMois: null, tauxRemise, lignes,
    }, client.typeClient)), 201);
    // Facture de la période (début AAAA-MM-JJ), datée du jour donné, émise sauf demande contraire ; relue en base. Échéance de
    // paiement : le jour de la facture, ou celle donnée (date de la pièce = dateEmission, et non dateEcheance).
    const facturer = async (contratCree, periode, jour, { emettre = true, echeance = jour } = {}) => {
      const brouillon = await b.facturer(contratCree.id, periode, { dateEmission: fr(jour), dateEcheance: fr(echeance) });
      if (emettre) await b.emise(brouillon.id);
      return { ...(await b.facture(brouillon.id)), echeances: await b.echeancesDeFacture(brouillon.id), lignes: await b.lignesFacture(brouillon.id) };
    };
    const avoirPartiel = async (facture, jour, lignes) => {
      const cree = await sousHorloge(jour, () => b.ok(b.avoirPartiel(facture.id, lignes.map(([designation, quantite, prix, taux], ordre) => ({ ordre, designation, nature: 'PRESTATION', quantite, prixUnitaireHt: prix, tauxTva: taux }))), 201));
      return { ...(await b.facture(cree.id)), lignes: await b.lignesFacture(cree.id) };
    };

    before(async () => {
      // TVA à 5,5 % au paramétrage comptable (le banc pose 20 % et 10 %).
      const tva55 = await b.ok(b.appeler('post', '/comptabilite/comptes', { code: '445712', libelle: 'TEST TVA 5,5 E5', nature: 'TVA' }), 201);
      await b.ok(b.appeler('put', '/comptabilite/tva/5.5', { compteId: tva55.id, motif: 'TEST paramétrage comptable du lot E5' }));
      const s = b.suffixe();
      // Clients : un nom avec des guillemets (doublés dans le fichier).
      k.alpha = await nouveauClient(`TEST E5 Client "Alpha" ${s}`);
      k.beta = await nouveauClient(`TEST E5 Client Beta ${s}`);

      // P1 : abonnement annuel à échoir, trois lignes : 100,00 €/mois à 20 % dès le 01-01 ; 30,00 €/mois à 10 % dès le 01-09
      // (entièrement après la clôture) ; 10,00 €/mois à 20 % dès le 01-01, close au 31-05 (entièrement avant, même facture).
      p.annuel = await contrat(k.alpha, { periodicite: 12, debut: '01-01-2024', libelle: `TEST E5 Contrat "annuel" ${s}`, lignes: [
        ligneContrat(`TEST E5 Abonnement annuel; option A ${s}`, 100, { dateDebut: '01-01-2024' }),
        ligneContrat(`TEST E5 Option dès septembre ${s}`, 30, { tauxTva: '10', dateDebut: '01-09-2024' }),
        ligneContrat(`TEST E5 Ligne close fin mai ${s}`, 10, { dateDebut: '01-01-2024' }),
      ] });
      await b.ok(b.cloturerLigne(p.annuel.id, p.annuel.lignes[2].id, '31-05-2024'));
      // P2 : abonnement annuel à échoir remisé à 2,5 % (taux saisi sur le contrat, donnée de test), 123,45 €/mois à 20 %.
      p.remise = await contrat(k.beta, { periodicite: 12, tauxRemise: 2.5, debut: '01-01-2024', libelle: `TEST E5 Contrat remisé ${s}`, lignes: [ligneContrat(`TEST E5 Abonnement remisé ${s}`, '123.45', { dateDebut: '01-01-2024' })] });
      // P3 : maintenance annuelle à terme échu, du 15-02-2024, 1 000,00 €/an à 20 %.
      p.maintEchu = await contrat(k.beta, { type: 'MAINTENANCE', periodicite: 12, terme: 'ECHU', debut: '15-02-2024', libelle: `TEST E5 Maintenance échue ${s}`, lignes: [ligneContrat(`TEST E5 Maintenance annuelle ${s}`, 1000, { periodePrix: 'AN', dateDebut: '15-02-2024' })] });
      // P4 : abonnement mensuel à échoir dès le 01-06-2024, 50,00 €/mois (juin facturé en juin ; juillet facturé en juillet).
      p.mensuel = await contrat(k.alpha, { periodicite: 1, debut: '01-06-2024', libelle: `TEST E5 Contrat mensuel ${s}`, lignes: [ligneContrat(`TEST E5 Abonnement mensuel ${s}`, 50, { dateDebut: '01-06-2024' })] });
      // P5 : abonnement mensuel, juin facturé en retard le 05-07-2024 ; désignation qui commence par « = » (formule).
      p.retard = await contrat(k.alpha, { periodicite: 1, debut: '01-06-2024', libelle: `TEST E5 Contrat facturé en retard ${s}`, lignes: [ligneContrat(`=1+2 TEST E5 formule ${s}`, 40, { dateDebut: '01-06-2024' })] });
      // P5b : abonnement mensuel dès le 01-05-2024, 70,00 €/mois : mai facturé en retard le 05-07-2024 (jours entièrement avant la
      // clôture, qui finissent avant elle).
      p.mai = await contrat(k.alpha, { periodicite: 1, debut: '01-05-2024', libelle: `TEST E5 Mai facturé en retard ${s}`, lignes: [ligneContrat(`TEST E5 Mai facturé en retard ${s}`, 70, { dateDebut: '01-05-2024' })] });
      // P6 : abonnement mensuel qui commence le jour de la clôture (30-06-2024), 60,00 €/mois : juin = 1 jour = 2,00 €, facturé
      // après la clôture.
      p.jourCloture = await contrat(k.beta, { periodicite: 1, debut: '30-06-2024', libelle: `TEST E5 Contrat du 30-06 ${s}`, lignes: [ligneContrat(`TEST E5 Démarrage le 30-06 ${s}`, 60, { dateDebut: '30-06-2024' })] });
      // P7 : maintenance annuelle à échoir dès le 01-03-2024, 600,00 €/an, facturée le jour de la clôture.
      p.maintDateCloture = await contrat(k.beta, { type: 'MAINTENANCE', periodicite: 12, debut: '01-03-2024', libelle: `TEST E5 Maintenance facturée le 30-06 ${s}`, lignes: [ligneContrat(`TEST E5 Maintenance depuis mars ${s}`, 600, { periodePrix: 'AN', dateDebut: '01-03-2024' })] });
      // P8 : abonnement mensuel, juin facturé le jour de la clôture.
      p.juinLe30 = await contrat(k.alpha, { periodicite: 1, debut: '01-06-2024', libelle: `TEST E5 Juin facturé le 30 ${s}`, lignes: [ligneContrat(`TEST E5 Juin facturé le 30 ${s}`, 45, { dateDebut: '01-06-2024' })] });
      // P9 et P10 : abonnements annuels dont la facture reste brouillon, ou est abandonnée.
      p.brouillon = await contrat(k.alpha, { periodicite: 12, debut: '01-01-2024', libelle: `TEST E5 Brouillon ${s}`, lignes: [ligneContrat(`TEST E5 Brouillon ${s}`, 10, { dateDebut: '01-01-2024' })] });
      p.abandon = await contrat(k.alpha, { periodicite: 12, debut: '01-01-2024', libelle: `TEST E5 Brouillon abandonné ${s}`, lignes: [ligneContrat(`TEST E5 Brouillon abandonné ${s}`, 10, { dateDebut: '01-01-2024' })] });
      // P12 : abonnement annuel à 5,5 %, 20,00 €/mois, facture annulée par un avoir d'annulation après la clôture.
      p.annule = await contrat(k.beta, { periodicite: 12, debut: '01-01-2024', libelle: `TEST E5 Contrat annulé ${s}`, lignes: [ligneContrat(`TEST E5 Abonnement annulé ${s}`, 20, { tauxTva: '5.5', dateDebut: '01-01-2024' })] });
      // P14 : abonnement annuel dont la seule ligne commence le 01-09-2024 (25,00 €/mois) : facture du 01-01-2024 dont aucune
      // échéance ne commence au plus tard à la clôture.
      p.differe = await contrat(k.alpha, { periodicite: 12, debut: '01-01-2024', libelle: `TEST E5 Service différé ${s}`, lignes: [ligneContrat(`TEST E5 Service dès septembre ${s}`, 25, { dateDebut: '01-09-2024' })] });
      // P16 : abonnement mensuel qui commence le 30-06-2024, 90,00 €/mois : juin = 1 jour = 3,00 €, facturé le jour de la clôture.
      p.unJour = await contrat(k.beta, { periodicite: 1, debut: '30-06-2024', libelle: `TEST E5 Jour de clôture ${s}`, lignes: [ligneContrat(`TEST E5 Jour de clôture ${s}`, 90, { dateDebut: '30-06-2024' })] });
      // P18 : maintenance trimestrielle à terme échu dès le 01-01-2025, 100,01 €/an : 25,00 € par trimestre, 25,01 € au
      // quatrième, qui porte la régularisation de l'année entièrement couverte (règle du 28-11-2026).
      p.trimestre = await contrat(k.beta, { type: 'MAINTENANCE', periodicite: 3, terme: 'ECHU', debut: '01-01-2025', libelle: `TEST E5 Maintenance trimestrielle ${s}`, lignes: [ligneContrat(`TEST E5 Maintenance trimestrielle ${s}`, '100.01', { periodePrix: 'AN', dateDebut: '01-01-2025' })] });

      // Factures, émises dans l'ordre de leurs dates (chronologie de la numérotation).
      f.annuel = await facturer(p.annuel, '2024-01-01', '2024-01-01');
      f.remise = await facturer(p.remise, '2024-01-01', '2024-01-01');
      f.annule = await facturer(p.annule, '2024-01-01', '2024-01-01');
      f.differe = await facturer(p.differe, '2024-01-01', '2024-01-01');
      // Facture hors contrat récurrent, avec une période couverte qui chevauche la clôture.
      const horsContrat = await b.ok(b.appeler('post', '/factures', {
        clientId: k.alpha.id, dateEmission: '01-01-2024', dateEcheance: '01-01-2024', origine: 'HORS_AFFAIRE', motifHorsAffaire: `TEST E5 facture hors contrat ${s}`,
        lignes: [{ designation: `TEST E5 Prestation hors contrat ${s}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 300, tauxTva: 20 }],
      }), 201);
      await b.ok(b.modifierBrouillon(horsContrat.id, { periodeDebut: '01-01-2024', periodeFin: '31-12-2024' }));
      await b.emise(horsContrat.id);
      f.horsContrat = await b.facture(horsContrat.id);
      f.brouillon = await facturer(p.brouillon, '2024-01-01', '2024-01-01', { emettre: false });
      f.abandon = await facturer(p.abandon, '2024-01-01', '2024-01-01', { emettre: false });
      await b.ok(b.appeler('post', `/factures/${f.abandon.id}/abandon`, { motif: 'TEST E5 abandon du brouillon' }));
      f.abandon = { ...(await b.facture(f.abandon.id)), echeances: await b.echeancesDeFacture(f.abandon.id) };
      f.juin = await facturer(p.mensuel, '2024-06-01', '2024-06-01');
      // Échéance de paiement après la clôture : la date de la pièce reste celle de la facture (30-06-2024).
      f.maintDateCloture = await facturer(p.maintDateCloture, '2024-03-01', '2024-06-30', { echeance: '2024-07-30' });
      f.juinLe30 = await facturer(p.juinLe30, '2024-06-01', '2024-06-30', { echeance: '2024-07-30' });
      f.unJour = await facturer(p.unJour, '2024-06-30', '2024-06-30');
      f.juillet = await facturer(p.mensuel, '2024-07-01', '2024-07-01');
      f.jourCloture = await facturer(p.jourCloture, '2024-06-30', '2024-07-01');
      f.retard = await facturer(p.retard, '2024-06-01', '2024-07-05');
      f.mai = await facturer(p.mai, '2024-05-01', '2024-07-05');
      f.maintEchu = await facturer(p.maintEchu, '2024-02-15', '2024-12-31');
      f.trimestre = await facturer(p.trimestre, '2025-10-01', '2025-12-31');

      // Avoirs, créés dans l'ordre de leurs dates, sous une horloge figée.
      a.avantSurListee = await avoirPartiel(f.annuel, '2024-03-15', [[`TEST E5 Geste abonnement ${s}`, 1, 15.5, 20], [`TEST E5 Geste option ${s}`, 1, 4.25, 10]]);
      a.juinAvant = await avoirPartiel(f.juin, '2024-06-20', [[`TEST E5 Reprise juin avant clôture ${s}`, 1, 5, 20]]);
      a.juinLe30 = await avoirPartiel(f.juin, C, [[`TEST E5 Reprise juin le jour de la clôture ${s}`, 1, 3, 20]]);
      // Avoir du jour de la clôture sur juin facturé ce même jour (facture ni (a) ni (b)) : absent. Il départage aussi une lecture
      // des factures listées (dont les avoirs sont listés au titre de (i)) plus large que la sélection (b) : « date ≥ clôture ».
      a.juinLe30Facture = await avoirPartiel(f.juinLe30, C, [[`TEST E5 Reprise de juin facturé le 30 ${s}`, 1, 4, 20]]);
      a.juinApres = await avoirPartiel(f.juin, '2024-07-01', [[`TEST E5 Reprise juin après clôture ${s}`, 1, 2, 20]]);
      a.unJour = await avoirPartiel(f.unJour, '2024-07-01', [[`TEST E5 Reprise du 30-06 ${s}`, 1, 1, 20]]);
      a.juillet = await avoirPartiel(f.juillet, '2024-07-02', [[`TEST E5 Reprise juillet ${s}`, 1, 6, 20]]);
      a.horsContrat = await avoirPartiel(f.horsContrat, '2024-07-05', [[`TEST E5 Reprise hors contrat ${s}`, 1, 7, 20]]);
      await sousHorloge('2024-07-10', () => b.ok(b.avoirTotal(f.annule.id)));
      const avoirsAnnulation = (await b.sql.query('SELECT "id" FROM "Facture" WHERE "factureOrigineId" = $1 AND "estAvoirAnnulation"', [f.annule.id])).rows;
      assert.equal(avoirsAnnulation.length, 1, 'un avoir d’annulation');
      const idAnnulation = avoirsAnnulation[0].id;
      a.annulation = { ...(await b.facture(idAnnulation)), lignes: await b.lignesFacture(idAnnulation) };
      a.apresSurListee = await avoirPartiel(f.differe, '2024-07-15', [[`TEST E5 Geste service ${s}`, 3, 1.15, 20]]);
      f.annule = { ...f.annule, ...(await b.facture(f.annule.id)), echeances: await b.echeancesDeFacture(f.annule.id) };
    });

    // Témoin du jeu d'essai : sans lui, les attendus des tests suivants ne départageraient pas les lectures écartées.
    test('jeu d’essai : échéances figées relues en base (jours couverts, montants, remise, régularisation), pièces numérotées dans l’ordre de leurs dates, avoirs datés à l’horloge figée', () => {
      // Échéances relues par début puis fin (l'aide du banc les range par début et ligne du contrat).
      const ech = (facture) => facture.echeances.map((e) => [e.debut, e.fin, e.montantHt, e.remiseHt, e.regularisation, e.annulee]).sort((x, y) => (`${x[0]}${x[1]}` < `${y[0]}${y[1]}` ? -1 : 1));
      assert.deepEqual(ech(f.annuel), [['2024-01-01', '2024-05-31', '50.00', '0.00', false, false], ['2024-01-01', '2024-12-31', '1200.00', '0.00', false, false], ['2024-09-01', '2024-12-31', '120.00', '0.00', false, false]]);
      // Lignes de la facture dans l'ordre des lignes du contrat : 1200,00 (rang 0), 120,00 (rang 1), 50,00 (rang 2).
      assert.deepEqual(f.annuel.lignes.map((l) => [l.ordre, l.totalHt, l.tauxTva]), [[0, '1200.00', '20.00'], [1, '120.00', '10.00'], [2, '50.00', '20.00']]);
      assert.deepEqual(ech(f.remise), [['2024-01-01', '2024-12-31', '1444.37', '37.03', false, false]]);
      assert.deepEqual(ech(f.maintEchu), [['2024-02-15', '2024-12-31', '876.44', '0.00', false, false]]);
      assert.deepEqual(ech(f.juin), [['2024-06-01', '2024-06-30', '50.00', '0.00', false, false]]);
      assert.deepEqual(ech(f.juillet), [['2024-07-01', '2024-07-31', '50.00', '0.00', false, false]]);
      assert.deepEqual(ech(f.retard), [['2024-06-01', '2024-06-30', '40.00', '0.00', false, false]]);
      assert.deepEqual(ech(f.mai), [['2024-05-01', '2024-05-31', '70.00', '0.00', false, false]]);
      // Échéance de paiement après la clôture, date de la facture le jour de la clôture.
      assert.deepEqual([f.maintDateCloture.dateEmission, f.maintDateCloture.dateEcheance], [C, '2024-07-30']);
      assert.deepEqual([f.juinLe30.dateEmission, f.juinLe30.dateEcheance], [C, '2024-07-30']);
      assert.deepEqual(ech(f.jourCloture), [['2024-06-30', '2024-06-30', '2.00', '0.00', false, false]]);
      assert.deepEqual(ech(f.maintDateCloture), [['2024-03-01', '2024-12-31', '500.00', '0.00', false, false]]);
      assert.deepEqual(ech(f.juinLe30), [['2024-06-01', '2024-06-30', '45.00', '0.00', false, false]]);
      assert.deepEqual(ech(f.unJour), [['2024-06-30', '2024-06-30', '3.00', '0.00', false, false]]);
      assert.deepEqual(ech(f.differe), [['2024-09-01', '2024-12-31', '100.00', '0.00', false, false]]);
      assert.deepEqual(ech(f.annule), [['2024-01-01', '2024-12-31', '240.00', '0.00', false, true]]);
      assert.deepEqual(ech(f.trimestre), [['2025-10-01', '2025-12-31', '25.01', '0.00', true, false]]);
      assert.deepEqual(ech(f.brouillon), [['2024-01-01', '2024-12-31', '120.00', '0.00', false, false]]);
      assert.deepEqual(ech(f.abandon).map((e) => e.slice(0, 2)), [['2024-01-01', '2024-12-31']]);
      // Statuts et dates.
      assert.deepEqual([f.brouillon.statut, f.brouillon.numero], ['BROUILLON', null]);
      assert.deepEqual([f.abandon.statut, f.abandon.numero], ['ABANDONNEE', null]);
      assert.equal(f.annule.statut, 'ANNULEE');
      assert.equal(f.horsContrat.origine, 'HORS_AFFAIRE');
      assert.deepEqual([f.horsContrat.periodeDebut, f.horsContrat.periodeFin], ['2024-01-01', '2024-12-31']);
      for (const [cle, jour] of [['annuel', '2024-01-01'], ['remise', '2024-01-01'], ['annule', '2024-01-01'], ['differe', '2024-01-01'], ['juin', '2024-06-01'], ['maintDateCloture', C], ['juinLe30', C], ['unJour', C], ['juillet', '2024-07-01'], ['jourCloture', '2024-07-01'], ['retard', '2024-07-05'], ['mai', '2024-07-05'], ['maintEchu', '2024-12-31'], ['trimestre', '2025-12-31']]) {
        assert.equal(f[cle].dateEmission, jour, `date de la facture ${cle}`);
        assert.equal(f[cle].type, 'FACTURE');
      }
      // Numéros croissants dans l'ordre des dates (et, au même jour, dans l'ordre de l'émission) : l'ordre attendu des lignes
      // en dépend.
      const ordreFactures = ['annuel', 'remise', 'annule', 'differe', 'juin', 'maintDateCloture', 'unJour', 'jourCloture', 'retard', 'mai', 'maintEchu'].map((cle) => f[cle].numero);
      assert.deepEqual([...ordreFactures].sort(), ordreFactures);
      for (const [cle, jour] of [['avantSurListee', '2024-03-15'], ['juinAvant', '2024-06-20'], ['juinLe30', C], ['juinLe30Facture', C], ['juinApres', '2024-07-01'], ['unJour', '2024-07-01'], ['juillet', '2024-07-02'], ['horsContrat', '2024-07-05'], ['annulation', '2024-07-10'], ['apresSurListee', '2024-07-15']]) {
        assert.equal(a[cle].dateEmission, jour, `date de l’avoir ${cle}`);
        assert.deepEqual([a[cle].type, a[cle].statut], ['AVOIR', 'EMISE'], `avoir ${cle}`);
      }
      assert.equal(a.annulation.estAvoirAnnulation, true);
      assert.equal(a.annulation.factureOrigineId, f.annule.id);
      assert.ok(a.juinApres.numero < a.unJour.numero, 'deux avoirs du 01-07-2024 dans l’ordre de leur création');
      assert.ok(a.unJour.numero < f.jourCloture.numero, 'au même jour, le numéro d’un avoir (« A… ») précède celui d’une facture (« F… »)');
      assert.deepEqual(a.apresSurListee.lignes.map((l) => [l.quantite, l.prixUnitaireHt, l.totalHt]), [['3.000', '1.15', '3.45']]);
    });

    test('aucun exercice saisi : 409 au message exact, rien n’est écrit ; une date invalide reste refusée en 400, et la garde passe avant (403)', async () => {
      await poserExercices([]);
      await refuse('30-06-2024', 409, REFUS_ETAT.sansExercice, 'sans exercice, date JJ-MM-AAAA');
      await refuse('2024-06-30', 409, REFUS_ETAT.sansExercice, 'sans exercice, date AAAA-MM-JJ');
      await refuse('31-02-2024', 400, REFUS_ETAT.date, 'sans exercice, date invalide');
      await refuse(undefined, 400, REFUS_ETAT.date, 'sans exercice, date absente');
      await refuse('30-06-2024', 403, REFUS_ETAT.admin, 'sans exercice, comptable', b.par('CPT'));
      await refuse('31-02-2024', 403, REFUS_ETAT.admin, 'date invalide, assistante technique', b.par('AT'));
    });

    test('date absente ou invalide : 400 au message exact, rien n’est écrit, pour chaque compte de l’administration', async () => {
      await poserExercices(EXERCICES_JUIN);
      const invalides = [undefined, '', ' ', 'abc', '31-02-2024', '2024-02-30', '30-13-2024', '30/06/2024', '2024/06/30', '30-6-2024', '2024-6-30', '30-06-24', '300-06-2024', '30-06-2024x'];
      for (const code of ['SA', 'AD', 'AD-COM', 'DIR']) {
        for (const valeur of invalides) await refuse(valeur, 400, REFUS_ETAT.date, `${code}, date ${JSON.stringify(valeur)}`, b.par(code));
      }
      // Paramètre répété : la requête en fait un tableau, qui n'est pas une date.
      await b.refuse(() => b.appeler('get', `${ROUTE}?cloture=30-06-2024&cloture=30-06-2025`), 400, REFUS_ETAT.date, 'paramètre répété');
    });

    test('date qui n’est pas la clôture d’un exercice clos ou en cours : 400 (exercice à venir, veille et lendemain d’une clôture, date quelconque, clôture précédant le premier exercice) ; clôtures closes et en cours admises, en JJ-MM-AAAA et en AAAA-MM-JJ', async () => {
      await poserExercices(EXERCICES_JUIN);
      const liste = await exercicesLus();
      const clos = liste.filter((e) => e.statut === 'CLOS').map((e) => e.cloture);
      const enCours = liste.filter((e) => e.statut === 'EN_COURS').map((e) => e.cloture);
      const aVenir = liste.filter((e) => e.statut === 'A_VENIR').map((e) => e.cloture);
      for (const cloture of ['2024-06-30', '2025-06-30', '2026-06-30']) assert.ok(clos.includes(cloture), `${cloture} close : ${JSON.stringify(liste)}`);
      assert.equal(enCours.length, 1, JSON.stringify(liste));
      assert.equal(aVenir.length, 1, JSON.stringify(liste));
      await refuse(fr(aVenir[0]), 400, REFUS_ETAT.pasUneCloture, `exercice à venir (${aVenir[0]})`);
      await refuse(aVenir[0], 400, REFUS_ETAT.pasUneCloture, 'exercice à venir, AAAA-MM-JJ');
      for (const jour of ['29-06-2024', '01-07-2024', '31-12-2024', '31-12-2023', '01-01-2024', '30-06-2023', '15-03-2026']) {
        await refuse(jour, 400, REFUS_ETAT.pasUneCloture, `date ${jour}`);
      }
      for (const cloture of [...clos, ...enCours]) {
        const nomAttendu = `etat-periodes-a-cheval-${fr(cloture)}.csv`;
        const enFrancais = await lireEtat(fr(cloture), { nomAttendu });
        const enIso = await lireEtat(cloture, { nomAttendu });
        assert.equal(enIso.texte, enFrancais.texte, `${cloture} : même fichier en JJ-MM-AAAA et en AAAA-MM-JJ`);
        assert.equal(enFrancais.entete, ENTETE);
      }
      // La règle du 28-02 : une clôture au 28-02 d'une année non bissextile (règle du 28 février) est admise, son lendemain non.
      await poserExercices([['2023-03-01', '2024-02-28', false]]);
      const fevrier = await exercicesLus();
      assert.ok(fevrier.some((e) => e.cloture === '2024-02-28' && e.statut === 'CLOS'), JSON.stringify(fevrier));
      await lireEtat('28-02-2024', { nomAttendu: 'etat-periodes-a-cheval-28-02-2024.csv' });
      await refuse('29-02-2024', 400, REFUS_ETAT.pasUneCloture, 'lendemain d’une clôture au 28-02-2024');
    });

    // Fichier de la clôture du 30-06-2024, lu une fois par la première lecture qui en a besoin.
    let etatJuin = null;
    const lireEtatJuin = async () => {
      if (!etatJuin) {
        await poserExercices(EXERCICES_JUIN);
        etatJuin = await lireEtat('30-06-2024', { nomAttendu: 'etat-periodes-a-cheval-30-06-2024.csv' });
      }
      return etatJuin;
    };
    const lignesDe = (lu, piece) => lu.lignes.filter((l) => l[COL.piece] === piece);

    // Cadrage, point 3 (a) ; critère observable 1, transposé de 2028 à 2024 (N8) : « Clôture au 30-06-2028, facture annuelle à
    // échoir du 01-01-2028, ligne 01-01-2028 → 31-12-2028 de 1 200,00 € : une ligne « Facturé jusqu'à la clôture, jours après »,
    // 182 / 184 jours, « 6 mois » / « 6 mois », « 1200,00 » ».
    test('(a) facturé jusqu’à la clôture, jours après : ligne annuelle à échoir du 01-01-2024 (182 / 184 jours, « 6 mois » / « 6 mois », 1200,00, remise 0,00, taux 20, « Non ») ; ligne entièrement après la clôture (0 jour, « 0 ») ; ligne de la même facture entièrement avant la clôture : absente ; remise figée de l’échéance', async () => {
      const lu = await lireEtatJuin();
      assert.deepEqual(lignesDe(lu, f.annuel.numero), [
        // 1200,00 : écarte « 1 200,00 » (séparateur de milliers), « 1200.00 » (point), « 1440,00 » (TTC), « 1200 » (sans décimales).
        ligneEcheance({ nature: NATURE_A, contrat: p.annuel.libelle, type: 'Abonnement', client: k.alpha.raisonSociale, piece: f.annuel.numero, date: '2024-01-01',
          designation: f.annuel.lignes[0].designation, debut: '2024-01-01', fin: '2024-12-31', joursAvant: 182, joursApres: 184, fractionAvant: '6 mois', fractionApres: '6 mois', montant: '1200,00', taux: '20' }),
        // Entièrement après la clôture, facturée avant : 0 jour, « 0 » ; 120,00 à 10 % (écarte le taux « 10,00 »).
        ligneEcheance({ nature: NATURE_A, contrat: p.annuel.libelle, type: 'Abonnement', client: k.alpha.raisonSociale, piece: f.annuel.numero, date: '2024-01-01',
          designation: f.annuel.lignes[1].designation, debut: '2024-09-01', fin: '2024-12-31', joursAvant: 0, joursApres: 122, fractionAvant: '0', fractionApres: '4 mois', montant: '120,00', taux: '10' }),
      ]);
      // Désignation copiée sur la ligne de la facture (avec sa sous-période), et non celle de la ligne du contrat.
      assert.equal(f.annuel.lignes[0].designation, `${p.annuel.lignes[0].designation} du 01-01-2024 au 31-12-2024`);
      assert.equal(f.annuel.lignes[2].designation, `${p.annuel.lignes[2].designation} du 01-01-2024 au 31-05-2024`);
      assert.ok(!lu.lignes.some((l) => l[COL.designation] === f.annuel.lignes[2].designation), 'la ligne close au 31-05, entièrement avant la clôture, est absente');
      // Remise de l'échéance, figée : 1444,37 net (écarte la base 1481,40 et la troncature 1444,36), remise 37,03 (écarte la remise
      // recalculée 1481,40 × 2,5 % = 37,035 arrondie à 37,04, et le taux « 2,5 »).
      assert.deepEqual(lignesDe(lu, f.remise.numero), [
        ligneEcheance({ nature: NATURE_A, contrat: p.remise.libelle, type: 'Abonnement', client: k.beta.raisonSociale, piece: f.remise.numero, date: '2024-01-01',
          designation: f.remise.lignes[0].designation, debut: '2024-01-01', fin: '2024-12-31', joursAvant: 182, joursApres: 184, fractionAvant: '6 mois', fractionApres: '6 mois', montant: '1444,37', remise: '37,03', taux: '20' }),
      ]);
    });

    // Cadrage, point 3 (b).
    test('(b) facturé après la clôture : maintenance à terme échu du 15-02-2024 facturée le 31-12-2024 (137 / 184 jours, « 15/29 + 4 mois » / « 6 mois », février bissextile, 876,44) ; ligne entièrement antérieure facturée en retard (30 / 0 jours, « 1 mois » / « 0 »)', async () => {
      const lu = await lireEtatJuin();
      // 876,44 : écarte la troncature 876,43 (1 000 × (15/29 + 10) / 12 = 876,436…) et le prix annuel « 1000,00 » ; 137 jours :
      // écarte 136 et 138 (bornes) ; « 15/29 » : écarte « 15/28 » (février non bissextile) et « 4 mois + 15/29 » (ordre).
      assert.deepEqual(lignesDe(lu, f.maintEchu.numero), [
        ligneEcheance({ nature: NATURE_B, contrat: p.maintEchu.libelle, type: 'Maintenance', client: k.beta.raisonSociale, piece: f.maintEchu.numero, date: '2024-12-31',
          designation: f.maintEchu.lignes[0].designation, debut: '2024-02-15', fin: '2024-12-31', joursAvant: 137, joursApres: 184, fractionAvant: '15/29 + 4 mois', fractionApres: '6 mois', montant: '876,44', taux: '20' }),
      ]);
      assert.deepEqual(lignesDe(lu, f.retard.numero), [
        ligneEcheance({ nature: NATURE_B, contrat: p.retard.libelle, type: 'Abonnement', client: k.alpha.raisonSociale, piece: f.retard.numero, date: '2024-07-05',
          designation: `'${f.retard.lignes[0].designation}`, debut: '2024-06-01', fin: '2024-06-30', joursAvant: 30, joursApres: 0, fractionAvant: '1 mois', fractionApres: '0', montant: '40,00', taux: '20' }),
      ]);
      // Jours entièrement avant la clôture et qui finissent avant elle : 31 / 0 jours, « 1 mois » / « 0 » (écarte 61 jours et
      // « 2 mois », partie jusqu'à la clôture comptée du début des jours couverts à la clôture) ; 70,00.
      assert.deepEqual(lignesDe(lu, f.mai.numero), [
        ligneEcheance({ nature: NATURE_B, contrat: p.mai.libelle, type: 'Abonnement', client: k.alpha.raisonSociale, piece: f.mai.numero, date: '2024-07-05',
          designation: f.mai.lignes[0].designation, debut: '2024-05-01', fin: '2024-05-31', joursAvant: 31, joursApres: 0, fractionAvant: '1 mois', fractionApres: '0', montant: '70,00', taux: '20' }),
      ]);
    });

    test('bornes : fin des jours couverts le jour de la clôture et facture au plus tard ce jour-là : absente ; début le jour de la clôture et facture après : présente, 1 jour, « 1/30 » ; facture datée du jour de la clôture : (a) si ses jours débordent, absente sinon', async () => {
      const lu = await lireEtatJuin();
      // Juin facturé le 01-06 (fin = clôture, facture avant) et juin facturé le 30-06 (fin et facture le jour de la clôture) : absents.
      // Juin facturé le 30-06 a une échéance de paiement au 30-07-2024 : la date de la pièce est la date de la facture (écarte
      // dateEcheance, qui en ferait une ligne « Facturé après la clôture »).
      assert.deepEqual(lignesDe(lu, f.juin.numero), [], 'juin facturé le 01-06-2024');
      assert.deepEqual(lignesDe(lu, f.juinLe30.numero), [], 'juin facturé le 30-06-2024');
      assert.deepEqual(lignesDe(lu, f.unJour.numero), [], 'le 30-06 seul facturé le 30-06-2024');
      // Début le jour de la clôture, facturé le lendemain : 1 jour jusqu'à la clôture ; 2,00 (60,00 × 1/30 ; écarte le prix mensuel).
      assert.deepEqual(lignesDe(lu, f.jourCloture.numero), [
        ligneEcheance({ nature: NATURE_B, contrat: p.jourCloture.libelle, type: 'Abonnement', client: k.beta.raisonSociale, piece: f.jourCloture.numero, date: '2024-07-01',
          designation: f.jourCloture.lignes[0].designation, debut: '2024-06-30', fin: '2024-06-30', joursAvant: 1, joursApres: 0, fractionAvant: '1/30', fractionApres: '0', montant: '2,00', taux: '20' }),
      ]);
      // Facture datée du jour de la clôture, jours qui la débordent : (a), 122 / 184 jours, « 4 mois » / « 6 mois », 500,00 ; échéance
      // de paiement au 30-07-2024, sans effet sur la nature ni sur la date de la pièce.
      assert.deepEqual(lignesDe(lu, f.maintDateCloture.numero), [
        ligneEcheance({ nature: NATURE_A, contrat: p.maintDateCloture.libelle, type: 'Maintenance', client: k.beta.raisonSociale, piece: f.maintDateCloture.numero, date: C,
          designation: f.maintDateCloture.lignes[0].designation, debut: '2024-03-01', fin: '2024-12-31', joursAvant: 122, joursApres: 184, fractionAvant: '4 mois', fractionApres: '6 mois', montant: '500,00', taux: '20' }),
      ]);
      // Juillet facturé le 01-07 : entièrement après la clôture, facturé après : absent.
      assert.deepEqual(lignesDe(lu, f.juillet.numero), [], 'juillet facturé le 01-07-2024');
    });

    test('absentes : brouillon, brouillon abandonné, facture hors contrat récurrent (même avec une période couverte qui chevauche la clôture), facture d’échéance hors de la clôture', async () => {
      const lu = await lireEtatJuin();
      const designations = lu.lignes.map((l) => l[COL.designation]);
      assert.ok(!designations.some((d) => d.startsWith(`${p.brouillon.lignes[0].designation} du `)), 'brouillon absent');
      assert.ok(!designations.some((d) => d.startsWith(`${p.abandon.lignes[0].designation} du `)), 'brouillon abandonné absent');
      assert.ok(!designations.some((d) => d.includes('TEST E5 Prestation hors contrat')), 'facture hors contrat absente');
      assert.deepEqual(lignesDe(lu, f.horsContrat.numero), []);
      assert.deepEqual(lignesDe(lu, f.trimestre.numero), [], 'trimestre de 2025, hors de la clôture du 30-06-2024');
      // Les factures de ce fichier qui ont une échéance dans l'état : celles-ci seulement.
      const pieces = [...new Set(lu.lignes.filter((l) => l[COL.nature] !== NATURE_AVOIR).map((l) => l[COL.piece]))].sort();
      assert.deepEqual(pieces, ['annuel', 'remise', 'annule', 'differe', 'maintDateCloture', 'jourCloture', 'retard', 'mai', 'maintEchu'].map((cle) => f[cle].numero).sort());
    });

    // Cadrage, point 3 (lignes annulées listées) et point 5, B2 : « numéro de l'avoir d'annulation d'une ligne annulée ».
    test('ligne annulée par un avoir d’annulation après la clôture : listée avec le numéro de l’avoir en colonne « Avoir d’annulation », et l’avoir listé (nature « Avoir », facture d’origine, 240,00 à 5,5 %)', async () => {
      const lu = await lireEtatJuin();
      assert.deepEqual(lignesDe(lu, f.annule.numero), [
        // Taux « 5,5 » : écarte « 5.5 » et « 5,50 ».
        ligneEcheance({ nature: NATURE_A, contrat: p.annule.libelle, type: 'Abonnement', client: k.beta.raisonSociale, piece: f.annule.numero, date: '2024-01-01', annulation: a.annulation.numero,
          designation: f.annule.lignes[0].designation, debut: '2024-01-01', fin: '2024-12-31', joursAvant: 182, joursApres: 184, fractionAvant: '6 mois', fractionApres: '6 mois', montant: '240,00', taux: '5,5' }),
      ]);
      assert.deepEqual(lignesDe(lu, a.annulation.numero), [
        ligneAvoir({ contrat: p.annule.libelle, type: 'Abonnement', client: k.beta.raisonSociale, piece: a.annulation.numero, date: '2024-07-10', origine: f.annule.numero,
          designation: a.annulation.lignes[0].designation, montant: '240,00', taux: '5,5' }),
      ]);
      // Filtrer la colonne vide redonne les lignes « non annulées » de RC-3 : seule la ligne annulée la remplit.
      assert.deepEqual(lu.lignes.filter((l) => l[COL.annulation] !== '').map((l) => l[COL.piece]), [f.annule.numero]);
    });

    // Cadrage, point 4 (B1) : avoirs (i) d'une facture listée, quelle que soit sa date ; (ii) datés après la clôture, d'une facture
    // dont une échéance facturée commence au plus tard à la clôture ; une ligne par ligne de l'avoir, montant positif (N10).
    test('avoirs : (i) d’une facture listée, daté avant ou après la clôture : listé ; (ii) daté après la clôture d’une facture non listée dont une échéance commence au plus tard à la clôture (le jour même compris) : listé ; daté au plus tard à la clôture d’une facture non listée, d’une facture dont les échéances commencent après la clôture, ou hors contrat : absent', async () => {
      const lu = await lireEtatJuin();
      // (i), daté du 15-03-2024, avant la clôture : deux lignes, dans l'ordre, 15,50 à 20 % et 4,25 à 10 % (deux décimales).
      assert.deepEqual(lignesDe(lu, a.avantSurListee.numero), [
        ligneAvoir({ contrat: p.annuel.libelle, type: 'Abonnement', client: k.alpha.raisonSociale, piece: a.avantSurListee.numero, date: '2024-03-15', origine: f.annuel.numero, designation: a.avantSurListee.lignes[0].designation, montant: '15,50', taux: '20' }),
        ligneAvoir({ contrat: p.annuel.libelle, type: 'Abonnement', client: k.alpha.raisonSociale, piece: a.avantSurListee.numero, date: '2024-03-15', origine: f.annuel.numero, designation: a.avantSurListee.lignes[1].designation, montant: '4,25', taux: '10' }),
      ]);
      // (i) seul, daté après la clôture, d'une facture listée dont aucune échéance ne commence au plus tard à la clôture :
      // 3 × 1,15 = 3,45 (écarte le prix unitaire « 1,15 » et le TTC « 4,14 »).
      assert.deepEqual(lignesDe(lu, a.apresSurListee.numero), [
        ligneAvoir({ contrat: p.differe.libelle, type: 'Abonnement', client: k.alpha.raisonSociale, piece: a.apresSurListee.numero, date: '2024-07-15', origine: f.differe.numero, designation: a.apresSurListee.lignes[0].designation, montant: '3,45', taux: '20' }),
      ]);
      // (ii) : juin facturé le 01-06 (non listé), avoir du 01-07-2024 ; et le 30-06 seul (échéance qui commence le jour de la
      // clôture), avoir du 01-07-2024.
      assert.deepEqual(lignesDe(lu, a.juinApres.numero), [
        ligneAvoir({ contrat: p.mensuel.libelle, type: 'Abonnement', client: k.alpha.raisonSociale, piece: a.juinApres.numero, date: '2024-07-01', origine: f.juin.numero, designation: a.juinApres.lignes[0].designation, montant: '2,00', taux: '20' }),
      ]);
      assert.deepEqual(lignesDe(lu, a.unJour.numero), [
        ligneAvoir({ contrat: p.unJour.libelle, type: 'Abonnement', client: k.beta.raisonSociale, piece: a.unJour.numero, date: '2024-07-01', origine: f.unJour.numero, designation: a.unJour.lignes[0].designation, montant: '1,00', taux: '20' }),
      ]);
      // Absents : avoirs de juin datés du 20-06 et du 30-06 (au plus tard à la clôture), avoir du 30-06 de juin facturé le 30-06,
      // avoir de juillet (échéance qui commence après la clôture), avoir de la facture hors contrat.
      for (const cle of ['juinAvant', 'juinLe30', 'juinLe30Facture', 'juillet', 'horsContrat']) assert.deepEqual(lignesDe(lu, a[cle].numero), [], `avoir ${cle} absent`);
    });

    // Cadrage, points 5 et 7 ; N1 (nom du fichier), N12 (apostrophe typographique).
    test('fichier entier au 30-06-2024 : en-tête exact, BOM, séparateur « ; », guillemets doublés, dates JJ-MM-AAAA, virgule décimale, ordre (date de la pièce, numéro, ordre de la ligne), formule protégée ; type et nom du fichier', async () => {
      const lu = await lireEtatJuin();
      assert.ok(lu.texte.startsWith(`﻿${ENTETE}\n"`), 'BOM, en-tête, puis la première ligne');
      assert.equal(lu.entete, ENTETE);
      assert.ok(lu.lignes.every((l) => l.length === 19), 'dix-neuf colonnes par ligne');
      // Ordre attendu : 01-01-2024 (quatre factures, par numéro, lignes dans leur ordre), 15-03 (avoir, deux lignes), 30-06,
      // 01-07 (deux avoirs « A… » puis la facture « F… »), 05-07, 10-07, 15-07, 31-12.
      assert.deepEqual(lu.lignes.map((l) => [l[COL.date], l[COL.piece], l[COL.designation]]), [
        ['01-01-2024', f.annuel.numero, f.annuel.lignes[0].designation],
        ['01-01-2024', f.annuel.numero, f.annuel.lignes[1].designation],
        ['01-01-2024', f.remise.numero, f.remise.lignes[0].designation],
        ['01-01-2024', f.annule.numero, f.annule.lignes[0].designation],
        ['01-01-2024', f.differe.numero, f.differe.lignes[0].designation],
        ['15-03-2024', a.avantSurListee.numero, a.avantSurListee.lignes[0].designation],
        ['15-03-2024', a.avantSurListee.numero, a.avantSurListee.lignes[1].designation],
        ['30-06-2024', f.maintDateCloture.numero, f.maintDateCloture.lignes[0].designation],
        ['01-07-2024', a.juinApres.numero, a.juinApres.lignes[0].designation],
        ['01-07-2024', a.unJour.numero, a.unJour.lignes[0].designation],
        ['01-07-2024', f.jourCloture.numero, f.jourCloture.lignes[0].designation],
        ['05-07-2024', f.retard.numero, `'${f.retard.lignes[0].designation}`],
        ['05-07-2024', f.mai.numero, f.mai.lignes[0].designation],
        ['10-07-2024', a.annulation.numero, a.annulation.lignes[0].designation],
        ['15-07-2024', a.apresSurListee.numero, a.apresSurListee.lignes[0].designation],
        ['31-12-2024', f.maintEchu.numero, f.maintEchu.lignes[0].designation],
      ]);
      // Texte brut : guillemets doublés (contrat et client), point-virgule dans un champ, apostrophe devant la formule.
      assert.ok(lu.texte.includes(`"${p.annuel.libelle.replace(/"/g, '""')}";"Abonnement";"${k.alpha.raisonSociale.replace(/"/g, '""')}"`), 'guillemets doublés');
      assert.ok(lu.texte.includes(`;"${f.annuel.lignes[0].designation}";`) && f.annuel.lignes[0].designation.includes(';'), 'point-virgule dans un champ entre guillemets');
      assert.ok(lu.texte.includes(`;"'=1+2 TEST E5 formule `), 'désignation qui commence par « = » préfixée d’une apostrophe');
      assert.ok(!/\d\.\d{2}"/.test(lu.texte), 'aucun montant au point décimal');
      assert.ok(!/\d{4}-\d{2}-\d{2}/.test(lu.texte), 'aucune date AAAA-MM-JJ');
    });

    // Critère observable 2, transposé de 2027 à 2025 (N8) : « Trimestriel à terme échu 01-10-2027 → 31-12-2027 facturé le
    // 31-12-2027, clôture 30-11-2027 : « Facturé après la clôture, jours jusqu'à la clôture », 61 / 31, « 2 mois » / « 1 mois » ».
    test('clôture au 30-11-2025 (exercice décalé) : trimestre à terme échu 01-10-2025 → 31-12-2025 facturé le 31-12-2025 : seule ligne, 61 / 31 jours, « 2 mois » / « 1 mois », 25,01, régularisation « Oui »', async () => {
      await poserExercices([['2024-12-01', '2025-11-30']]);
      const lu = await lireEtat('30-11-2025', { nomAttendu: 'etat-periodes-a-cheval-30-11-2025.csv' });
      // 25,01 : écarte la part ordinaire 25,00 (sans la régularisation) et le prix annuel 100,01.
      assert.deepEqual(lu.lignes, [
        ligneEcheance({ nature: NATURE_B, contrat: p.trimestre.libelle, type: 'Maintenance', client: k.beta.raisonSociale, piece: f.trimestre.numero, date: '2025-12-31',
          designation: f.trimestre.lignes[0].designation, debut: '2025-10-01', fin: '2025-12-31', joursAvant: 61, joursApres: 31, fractionAvant: '2 mois', fractionApres: '1 mois', montant: '25,01', taux: '20', regularisation: 'Oui' }),
      ]);
    });

    test('clôtures sans ligne (30-06-2025, 30-06-2026) : en-tête seul', async () => {
      await poserExercices(EXERCICES_JUIN);
      for (const cloture of ['30-06-2025', '30-06-2026']) {
        const lu = await lireEtat(cloture);
        assert.equal(lu.texte, `﻿${ENTETE}\n`, cloture);
      }
    });

    // Copie figée (consigne du rédacteur) : le client est la raison sociale copiée sur la pièce.
    test('copie figée : la raison sociale du client changée après coup ne change pas le fichier', async () => {
      const avant = await lireEtatJuin();
      const res = await b.appeler('put', `/clients/${k.beta.id}`, { ...k.beta, raisonSociale: `${k.beta.raisonSociale} renommé` });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal((await b.sql.query('SELECT "raisonSociale" FROM "Client" WHERE "id" = $1', [k.beta.id])).rows[0].raisonSociale, `${k.beta.raisonSociale} renommé`);
      await poserExercices(EXERCICES_JUIN);
      const apres = await lireEtat('30-06-2024');
      assert.equal(apres.texte, avant.texte);
      assert.ok(!apres.texte.includes('renommé'));
    });

    // Cadrage, point 1 : mêmes droits que GET /api/factures/export-comptable.csv (requireAuth + requireAdmin), en session.
    test('droits : 401 sans session et par une clé d’intégration ; 403 « Accès réservé aux administrateurs » pour les deux assistantes techniques, le comptable et chaque autre type ; 200 au même fichier pour le super administrateur, l’administrateur, l’administrateur aussi commercial et le directeur', async () => {
      await poserExercices(EXERCICES_JUIN);
      const cle = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST E5 clé ${b.suffixe()}`, scopes: ['finances:read', 'clients:read'] }), 201);
      const reference = await lireEtat('30-06-2024');
      await refuse('30-06-2024', 401, REFUS_ETAT.authentification, 'sans session', null);
      await refuse('30-06-2024', 401, REFUS_ETAT.session, 'clé d’intégration', b.entete(cle.apiKey));
      await refuse('30-06-2024', 401, REFUS_ETAT.session, 'jeton invalide', b.entete('jeton-invalide'));
      for (const code of ['AT', 'AT2', 'CT', 'RESP', 'DC', 'AC', 'CPT', 'TECH', 'COM']) await refuse('30-06-2024', 403, REFUS_ETAT.admin, code, b.par(code));
      for (const code of ['SA', 'AD', 'AD-COM', 'DIR']) {
        const lu = await lireEtat('30-06-2024', { auth: b.par(code), nomAttendu: 'etat-periodes-a-cheval-30-06-2024.csv' });
        assert.equal(lu.texte, reference.texte, code);
      }
    });

    // T1 de l'audit des droits de #930 (mutant D6 survivant) : une erreur de lecture répond 500 au message générique du cadrage,
    // sans rien révéler de la base (table, colonne, requête, message de Prisma) ni rien écrire. La table des échéances facturées est
    // renommée le temps d'un appel, sur la base propre au fichier, puis rétablie.
    test('erreur de lecture : 500 « Lecture de l’état des périodes à cheval impossible. », sans détail technique ni écriture', async () => {
      await poserExercices(EXERCICES_JUIN);
      await b.sql.query('ALTER TABLE "EcheanceFacturee" RENAME TO "EcheanceFacturee_t1_audit"');
      let res;
      try {
        res = await etat('30-06-2024');
      } finally {
        await b.sql.query('ALTER TABLE "EcheanceFacturee_t1_audit" RENAME TO "EcheanceFacturee"');
      }
      assert.equal(res.status, 500, res.text);
      assert.deepEqual(res.body, { error: 'Lecture de l’état des périodes à cheval impossible.' });
      assert.ok(!/EcheanceFacturee|prisma|SELECT|does not exist|relation/i.test(res.text), res.text);
      assert.notEqual(res.headers['content-type'], 'text/csv; charset=utf-8');
      // La table rétablie, la route relit le même fichier qu'avant (et n'a rien écrit : lireEtat compare l'empreinte de la base).
      await lireEtat('30-06-2024', { nomAttendu: 'etat-periodes-a-cheval-30-06-2024.csv' });
    });
  });
}
