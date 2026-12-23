// Lot (k), sous-lot K-4b : calcul pur des augmentations annuelles des abonnements (augmentation.ts, importé de `dist`), sans
// base de données. La pose, l'aperçu, l'échéancier et la liste sont éprouvés sur PostgreSQL par
// contrats-recurrents-augmentation-pose.test.mjs.
//
// Décisions appliquées, mot pour mot (issue #971) :
//  - NK-16, réponse de Nelson du 13-12-2026 : « pour les abonnement et non les financement , un pourcentage a parametrer sera
//    dans les parametre. Si 0 pas d'augmentation automatique » ;
//  - réponses de Nelson du 21-12-2026 : « Copié sur chaque contrat » (taux, K-4a), « 1er janvier, après 12 mois au moins »
//    (date d'effet), « Prix en cours + %, centime proche » (calcul) ; à 13:21:39 UTC, « Oui, les huit choix prudents »
//    (commentaire 7909002125 de #971) :
//    1. aucune augmentation rétroactive : pas de date d'effet antérieure au jour de création de la ligne, ni au jour du dernier
//       changement de taux du contrat ; ligne saisie le jour même de la date d'effet : réponse de Nelson du 21-12-2026 à
//       15:37:45 UTC à la carte « Augmenter le 1er janvier une ligne d'abonnement saisie ce jour-là ? », mot pour mot : « Non,
//       pas le jour de sa saisie » (la date d'effet doit être postérieure au jour de saisie de la ligne ; le taux garde sa
//       règle, un changement le jour même de la date d'effet reste admis) ;
//    2. délai de douze mois compté ligne par ligne : 1er janvier qui suit le premier anniversaire du début de la ligne (ou cet
//       anniversaire s'il tombe un 1er janvier) ;
//    3. seules les lignes sans date de fin ; rien après la fin d'un engagement sans reconduction tacite (alerte) ;
//    4. période qui commence à la date d'effet déjà facturée à l'ancien prix (dernier jour facturé de la ligne au moins égal à
//       la date d'effet, ou période facturée du contrat qui commence après la date d'effet) : pas d'augmentation, alerte ;
//    6. petit prix que l'arrondi laisse inchangé : pas d'augmentation (alerte PRIX_INCHANGE) ;
//    7. arrondi au centime le plus proche, demi au-dessus ;
//    8. la ligne est close la veille de la date d'effet, une ligne nouvelle la reprend au nouveau prix.
//  - réserve R-K4-2 de l'avis de l'expert-comptable (#971) : le prix de la période saisi à la main est augmenté du même taux,
//    sans dépasser le nouveau prix mensuel × le nombre de mois de la période (borne du déclencheur des lignes en base).
//
// Montants : chaque attendu est un entier de centimes calculé par un témoin écrit ici (BigInt, sans importer le code), et choisi
// pour qu'une autre lecture plausible de la règle donne un autre résultat ; le commentaire « Écarte » de chaque test nomme ces
// lectures. Le calcul est en plus comparé au témoin sur 20 000 couples tirés par un générateur déterministe.
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import prismaClient from '@prisma/client';

const calcul = await import('../dist/src/domaines/contratsRecurrents/augmentation.js');
const { Prisma } = prismaClient;
const {
  prixAugmenteCentimes, premiereAnneeAugmentable, premierJanvier, evaluerAugmentation, lignesAvecAugmentations, MESSAGES_SANS_AUGMENTATION,
  PREFIXE_LIGNE_AUGMENTEE, texteCentimes, veille,
} = calcul;

const TITRE = 'Lot K-4b : calcul pur des augmentations annuelles des abonnements (réponses de Nelson du 21-12-2026 : « 1er janvier, après 12 mois au moins », « Prix en cours + %, centime proche », « Oui, les huit choix prudents »)';

// --- Témoin, écrit d'après la règle et non d'après le code ---
// « Prix en cours + %, centime proche », demi au-dessus (choix 7) : p × (1 + t / 10 000), t en centièmes de pour cent, arrondi au
// centime le plus proche ; un reste d'exactement un demi-centime monte.
const temoin = (prixCentimes, tauxCentiemes) => {
  const produit = prixCentimes * (10000n + tauxCentiemes);
  const quotient = produit / 10000n;
  return produit % 10000n >= 5000n ? quotient + 1n : quotient;
};
// Lectures écartées, pour prouver que les valeurs choisies les distinguent.
const tronque = (p, t) => (p * (10000n + t)) / 10000n;
const auPair = (p, t) => {
  const produit = p * (10000n + t); const q = produit / 10000n; const r = produit % 10000n;
  if (r !== 5000n) return temoin(p, t);
  return q % 2n === 0n ? q : q + 1n;
};
const flottant = (p, t) => BigInt(Math.round((Number(p) / 100) * (1 + Number(t) / 10000) * 100));

// Générateur déterministe (congruence linéaire 64 bits) : les mêmes 20 000 couples à chaque passage.
function* tirages(graine, nombre) {
  let x = BigInt(graine);
  for (let i = 0; i < nombre; i += 1) {
    x = (x * 6364136223846793005n + 1442695040888963407n) & 0xffffffffffffffffn;
    yield x >> 16n;
  }
}

describe(TITRE, () => {
  // Écarte : la troncature (51,14 €) ; un taux arrondi à l'entier (2 % : 50,90 € ; 3 % : 51,40 €) ; une virgule lue comme
  // séparateur des milliers (25 % : 62,38 €).
  test('49,90 € à 2,5 % → 51,15 € (51,1475 arrondi au centime le plus proche)', () => {
    assert.equal(prixAugmenteCentimes(4990n, 250n), 5115n);
    assert.equal(temoin(4990n, 250n), 5115n, 'témoin');
    for (const ecartee of [tronque(4990n, 250n), temoin(4990n, 200n), temoin(4990n, 300n), temoin(4990n, 2500n)]) assert.notEqual(ecartee, 5115n);
  });

  // Écarte : le demi-centime vers le bas ou la troncature (51,04 €), l'arrondi au pair (51,04 €), et le calcul en flottant
  // (49,8 × 1,025 = 51,044999… en double précision, arrondi à 51,04 €).
  test('49,80 € à 2,5 % → 51,05 € : 51,045, exactement un demi-centime, monte (demi au-dessus, choix 7)', () => {
    assert.equal(prixAugmenteCentimes(4980n, 250n), 5105n);
    assert.equal(tronque(4980n, 250n), 5104n);
    assert.equal(auPair(4980n, 250n), 5104n);
    assert.equal(flottant(4980n, 250n), 5104n, 'témoin : le flottant tombe sous le demi-centime');
  });

  // 50,00 € à 0,01 % : 50,005, demi-centime → 50,01 € ; la troncature ou l'arrondi au pair laisseraient 50,00 € (prix inchangé,
  // donc aucune augmentation). 49,99 € à 0,01 % : 49,994999 → 49,99 €, inchangé. 0,30 € à 2,5 % : 0,3075 → 0,31 € (un petit
  // prix peut augmenter). 0,10 € à 2,5 % : 0,1025 → 0,10 €, inchangé (choix 6) ; écarte un arrondi par excès (0,11 €) ou une
  // hausse d'au moins un centime.
  test('demi-centimes et petits prix : 50,00 € à 0,01 % → 50,01 € ; 49,99 € à 0,01 % → 49,99 € ; 0,30 € à 2,5 % → 0,31 € ; 0,10 € à 2,5 % → 0,10 €', () => {
    assert.deepEqual([prixAugmenteCentimes(5000n, 1n), tronque(5000n, 1n), auPair(5000n, 1n)], [5001n, 5000n, 5000n]);
    assert.equal(prixAugmenteCentimes(4999n, 1n), 4999n);
    assert.deepEqual([prixAugmenteCentimes(30n, 250n), tronque(30n, 250n)], [31n, 30n]);
    assert.deepEqual([prixAugmenteCentimes(10n, 250n), 11n !== prixAugmenteCentimes(10n, 250n)], [10n, true]);
    assert.equal(prixAugmenteCentimes(0n, 250n), 0n, 'prix nul : nul');
  });

  // Taux à deux décimales et bornes des colonnes : 2,55 % (51,17245 → 51,17 € ; écarte un taux lu 2,5 % → 51,15 € ou 2,6 % →
  // 51,20 €) ; 99,99 % sur le plus grand prix d'une colonne DECIMAL(12,2), 9 999 999 999,99 € : 19 998 999 999,98 € exacts
  // (écarte un débordement ou une perte de chiffres sur un grand montant).
  test('taux à deux décimales et plus grand prix d’une colonne : calcul exact en entiers', () => {
    assert.equal(prixAugmenteCentimes(4990n, 255n), 5117n);
    assert.deepEqual([temoin(4990n, 250n), temoin(4990n, 260n)], [5115n, 5120n]);
    const plusGrand = 999999999999n;
    assert.equal(prixAugmenteCentimes(plusGrand, 9999n), 1999899999998n);
    assert.equal(prixAugmenteCentimes(plusGrand, 9999n), temoin(plusGrand, 9999n));
    assert.equal(prixAugmenteCentimes(plusGrand, 250n), 1024999999999n, '9 999 999 999,99 € à 2,5 % : 10 249 999 999,99 €');
  });

  // Comparaison au témoin sur 20 000 couples (prix de 0 à 9 999 999 999,99 €, taux de 0,01 à 99,99 %), dont tous les
  // demi-centimes tirés ; au moins un couple où le flottant se trompe, pour prouver que la grille distingue les lectures.
  test('20 000 couples prix × taux : le calcul égale le témoin demi au-dessus, centime par centime', () => {
    const valeurs = [...tirages(20261221, 40000)];
    let demis = 0;
    let fauxEnFlottant = 0;
    for (let i = 0; i < 40000; i += 2) {
      // Un tiers de petits prix (moins de 100 €), où l'arrondi joue le plus souvent.
      const prix = i % 3 === 0 ? valeurs[i] % 10000n : valeurs[i] % 1000000000000n;
      const taux = 1n + (valeurs[i + 1] % 9999n);
      const attendu = temoin(prix, taux);
      assert.equal(prixAugmenteCentimes(prix, taux), attendu, `${prix} centimes à ${taux} centièmes de pour cent`);
      if ((prix * (10000n + taux)) % 10000n === 5000n) demis += 1;
      if (flottant(prix, taux) !== attendu) fauxEnFlottant += 1;
    }
    assert.ok(demis > 0, `demi-centimes tirés : ${demis}`);
    assert.ok(fauxEnFlottant > 0, `couples où le flottant se trompe : ${fauxEnFlottant}`);
  });

  // « 1er janvier, après 12 mois au moins », compté ligne par ligne (choix 2). Écarte : le 1er janvier qui suit le début (2026
  // pour une ligne du 15-03-2025, moins de douze mois) ; l'anniversaire lui-même (15-03-2026) ; douze mois révolus comptés au
  // 1er janvier suivant le début (2027 pour une ligne du 01-01-2025) ; un 29 février mal compté.
  test('date d’effet : ligne du 15-03-2025 → 01-01-2027 ; du 01-01-2025 → 01-01-2026 ; du 02-01-2025 et du 31-12-2025 → 2027 ; du 29-02-2024 → 2026', () => {
    for (const [debut, annee] of [['2025-03-15', 2027], ['2025-01-01', 2026], ['2025-01-02', 2027], ['2025-12-31', 2027], ['2024-12-31', 2026], ['2024-02-29', 2026], ['2024-01-01', 2025]]) {
      assert.equal(premiereAnneeAugmentable(debut), annee, debut);
    }
    assert.equal(premierJanvier(2027), '2027-01-01');
    assert.deepEqual([veille('2027-01-01'), veille('2028-03-01'), veille('2027-03-01')], ['2026-12-31', '2028-02-29', '2027-02-28']);
    assert.deepEqual([texteCentimes(5105n), texteCentimes(5n), texteCentimes(100n), texteCentimes(1999899999998n)], ['51.05', '0.05', '1.00', '19998999999.98']);
  });

  // --- evaluerAugmentation : chaque branche ---
  // Ligne et contrat de référence : abonnement mensuel actif à 2,5 %, ligne de 49,90 € commencée le 15-03-2025, créée et taux
  // posé le 10-03-2025, facturée jusqu'au 31-12-2026 ; date d'effet 01-01-2027 : augmentation due.
  const ligne = (extra = {}) => ({ id: 'l-1', dateDebut: '2025-03-15', dateFin: null, prixUnitaireHt: '49.90', prixPeriodeHt: null, jourCreation: '2025-03-10', dernierJourFacture: '2026-12-31', ...extra });
  const contrat = (extra = {}) => ({ type: 'ABONNEMENT', statut: 'ACTIF', tauxAugmentation: '2.50', periodiciteFacturationMois: 1, jourTauxDepuis: '2025-03-10', finFacturation: null, premierJourDernierePeriodeFacturee: '2026-12-01', ...extra });
  const EFFET = '2027-01-01';
  const due = (prix, nouveau, extra = {}) => ({ statut: 'DUE', augmentation: {
    ligneId: 'l-1', dateEffet: EFFET, tauxCentiemes: 250n, prixUnitaireCentimes: prix, nouveauPrixUnitaireCentimes: nouveau, prixPeriodeCentimes: null, nouveauPrixPeriodeCentimes: null, ...extra,
  } });
  const sans = (raison) => ({ statut: 'SANS_AUGMENTATION', raison });
  const NON = { statut: 'NON_CONCERNEE' };

  // Écarte : une augmentation sans taux du contrat (taux des paramètres ou taux fixe) ; un taux lu dans un autre format (Decimal
  // de Prisma, texte ou nombre).
  test('augmentation due : nouveaux prix en centimes, taux du contrat, quelle que soit sa forme (texte, nombre, Decimal de Prisma)', () => {
    assert.deepEqual(evaluerAugmentation(ligne(), contrat(), EFFET), due(4990n, 5115n));
    for (const taux of ['2.5', 2.5, new Prisma.Decimal('2.50')]) assert.deepEqual(evaluerAugmentation(ligne(), contrat({ tauxAugmentation: taux }), EFFET), due(4990n, 5115n), String(taux));
    assert.deepEqual(evaluerAugmentation(ligne({ prixUnitaireHt: new Prisma.Decimal('49.8') }), contrat(), EFFET), due(4980n, 5105n));
    assert.deepEqual(evaluerAugmentation(ligne(), contrat({ tauxAugmentation: new Prisma.Decimal('2.55') }), EFFET), due(4990n, 5117n, { tauxCentiemes: 255n }));
  });

  // Écarte : une maintenance, un contrat terminé ou annulé, un taux nul ou absent augmentés (NK-16 : « Si 0 pas d'augmentation
  // automatique »).
  test('non concernée : maintenance, contrat terminé ou annulé, taux nul ou absent', () => {
    for (const extra of [{ type: 'MAINTENANCE' }, { statut: 'TERMINE' }, { statut: 'ANNULE' }, { tauxAugmentation: null }, { tauxAugmentation: undefined }, { tauxAugmentation: 0 }, { tauxAugmentation: '0.00' }, { tauxAugmentation: new Prisma.Decimal(0) }]) {
      assert.deepEqual(evaluerAugmentation(ligne(), contrat(extra), EFFET), NON, JSON.stringify(extra));
    }
  });

  // Choix 2 : la ligne du 15-03-2025 n'a pas douze mois au 01-01-2026 ; elle les a au 01-01-2027 et au 01-01-2028. Sa
  // facturation jusqu'au 31-12-2026 couvre le 01-01-2026 : le délai passe avant l'alerte (la ligne n'est pas « exclue », elle
  // n'est pas encore concernée). Écarte : une alerte « période facturée » pour une ligne trop récente.
  test('délai de douze mois non atteint : non concernée, avant toute alerte ; atteint les années suivantes', () => {
    assert.deepEqual(evaluerAugmentation(ligne(), contrat(), '2026-01-01'), NON);
    assert.deepEqual(evaluerAugmentation(ligne({ dateFin: '2026-06-30' }), contrat(), '2026-01-01'), NON, 'avant la date de fin');
    assert.deepEqual(evaluerAugmentation(ligne(), contrat(), '2028-01-01'), { statut: 'DUE', augmentation: { ...due(4990n, 5115n).augmentation, dateEffet: '2028-01-01' } });
  });

  // Choix 1 : aucune date d'effet antérieure au jour de création de la ligne ou au dernier changement de taux. Ligne saisie le
  // jour même de la date d'effet : réponse de Nelson du 21-12-2026 à 15:37:45 UTC à la carte « Augmenter le 1er janvier une ligne
  // d'abonnement saisie ce jour-là ? », mot pour mot : « Non, pas le jour de sa saisie » ; la date d'effet doit être postérieure
  // au jour de saisie de la ligne. Le taux garde sa règle (la question ne portait que sur la ligne) : changé le jour même de la
  // date d'effet, l'augmentation reste due. Bornes : ligne saisie le 01-01-2027 → non concernée ; saisie la veille, le
  // 31-12-2026 → due ; taux changé le 01-01-2027 → due. Écarte : une augmentation rétroactive (ligne créée ou taux changé le
  // 02-01-2027) ; la règle d'avant la réponse (ligne saisie le jour même augmentée) ; une borne décalée d'un jour (ligne saisie la
  // veille refusée) ; la règle de la ligne étendue au taux (taux changé le jour même refusé).
  test('aucune augmentation rétroactive : ligne créée ou taux changé après la date d’effet, non concernée ; ligne saisie le jour même, non concernée (« Non, pas le jour de sa saisie ») ; ligne saisie la veille ou taux changé le jour même, due', () => {
    assert.deepEqual(evaluerAugmentation(ligne({ jourCreation: '2027-01-02' }), contrat(), EFFET), NON);
    assert.deepEqual(evaluerAugmentation(ligne({ jourCreation: EFFET }), contrat(), EFFET), NON, 'ligne saisie le jour même de la date d’effet');
    assert.deepEqual(evaluerAugmentation(ligne({ jourCreation: '2026-12-31' }), contrat(), EFFET), due(4990n, 5115n), 'ligne saisie la veille');
    assert.deepEqual(evaluerAugmentation(ligne(), contrat({ jourTauxDepuis: '2027-01-02' }), EFFET), NON);
    assert.deepEqual(evaluerAugmentation(ligne(), contrat({ jourTauxDepuis: EFFET }), EFFET), due(4990n, 5115n), 'taux changé le jour même');
    assert.deepEqual(evaluerAugmentation(ligne({ jourCreation: '2026-12-31' }), contrat({ jourTauxDepuis: EFFET }), EFFET), due(4990n, 5115n), 'ligne de la veille, taux du jour même');
    assert.deepEqual(evaluerAugmentation(ligne({ jourCreation: EFFET }), contrat({ jourTauxDepuis: '2026-12-31' }), EFFET), NON, 'ligne du jour même, taux de la veille');
    assert.deepEqual(evaluerAugmentation(ligne(), contrat({ jourTauxDepuis: null }), EFFET), due(4990n, 5115n));
    // Même règle l'année suivante : une ligne saisie le 01-01-2028 n'est pas augmentée au 01-01-2028, celle du 31-12-2027 l'est.
    assert.deepEqual(evaluerAugmentation(ligne({ jourCreation: '2028-01-01' }), contrat(), '2028-01-01'), NON);
    assert.deepEqual(evaluerAugmentation(ligne({ jourCreation: '2027-12-31' }), contrat(), '2028-01-01'), { statut: 'DUE', augmentation: { ...due(4990n, 5115n).augmentation, dateEffet: '2028-01-01' } });
    // Rétroactivité avant l'alerte : une ligne close plus tard, créée après la date d'effet ou le jour même, n'alerte pas.
    assert.deepEqual(evaluerAugmentation(ligne({ jourCreation: '2027-01-02', dateFin: '2027-06-30' }), contrat(), EFFET), NON);
    assert.deepEqual(evaluerAugmentation(ligne({ jourCreation: EFFET, dateFin: '2027-06-30' }), contrat(), EFFET), NON, 'jour même, avant l’alerte DATE_DE_FIN');
    assert.deepEqual(evaluerAugmentation(ligne({ jourCreation: EFFET, dernierJourFacture: EFFET }), contrat(), EFFET), NON, 'jour même, avant l’alerte PERIODE_FACTUREE');
  });

  // Choix 3 : une ligne avec une date de fin qui court à la date d'effet (même le jour même) n'est pas augmentée, avec une alerte ;
  // close avant, elle n'est plus concernée. Engagement sans reconduction fini avant la date d'effet : alerte ; fini le jour même
  // ou après, ou reconduit (null) : due. Écarte : une ligne close augmentée ; une alerte pour une ligne déjà finie ; une
  // augmentation après la fin d'un engagement sans reconduction.
  test('date de fin et fin d’engagement sans reconduction : alerte DATE_DE_FIN ou FIN_ENGAGEMENT, aux bornes exactes', () => {
    assert.deepEqual(evaluerAugmentation(ligne({ dateFin: EFFET }), contrat(), EFFET), sans('DATE_DE_FIN'));
    assert.deepEqual(evaluerAugmentation(ligne({ dateFin: '2027-12-31' }), contrat(), EFFET), sans('DATE_DE_FIN'));
    assert.deepEqual(evaluerAugmentation(ligne({ dateFin: '2026-12-31' }), contrat(), EFFET), NON);
    assert.deepEqual(evaluerAugmentation(ligne(), contrat({ finFacturation: '2026-12-31' }), EFFET), sans('FIN_ENGAGEMENT'));
    assert.deepEqual(evaluerAugmentation(ligne(), contrat({ finFacturation: EFFET }), EFFET), due(4990n, 5115n));
    assert.deepEqual(evaluerAugmentation(ligne(), contrat({ finFacturation: '2029-12-31' }), EFFET), due(4990n, 5115n));
  });

  // Choix 4, par les deux voies : le dernier jour facturé de la ligne atteint la date d'effet (voie 1) ; la dernière période
  // facturée du contrat commence après la date d'effet (voie 2, ligne non facturée sur cette période). Bornes : facturée
  // jusqu'à la veille, ou période du contrat qui commence le jour même, l'augmentation est due. Écarte : une augmentation posée
  // sur une période déjà facturée à l'ancien prix ; une seule des deux voies.
  test('période déjà facturée à l’ancien prix, par chacune des deux voies : alerte PERIODE_FACTUREE ; à la veille ou au jour même, due', () => {
    assert.deepEqual(evaluerAugmentation(ligne({ dernierJourFacture: EFFET }), contrat(), EFFET), sans('PERIODE_FACTUREE'));
    assert.deepEqual(evaluerAugmentation(ligne({ dernierJourFacture: '2027-01-31' }), contrat(), EFFET), sans('PERIODE_FACTUREE'));
    assert.deepEqual(evaluerAugmentation(ligne({ dernierJourFacture: '2026-12-31' }), contrat(), EFFET), due(4990n, 5115n));
    assert.deepEqual(evaluerAugmentation(ligne({ dernierJourFacture: null }), contrat({ premierJourDernierePeriodeFacturee: null }), EFFET), due(4990n, 5115n));
    assert.deepEqual(evaluerAugmentation(ligne({ dernierJourFacture: null }), contrat({ premierJourDernierePeriodeFacturee: '2027-01-02' }), EFFET), sans('PERIODE_FACTUREE'), 'voie 2');
    assert.deepEqual(evaluerAugmentation(ligne({ dernierJourFacture: '2026-12-31' }), contrat({ premierJourDernierePeriodeFacturee: '2027-02-01' }), EFFET), sans('PERIODE_FACTUREE'), 'voie 2, ligne facturée jusqu’à la veille');
    assert.deepEqual(evaluerAugmentation(ligne({ dernierJourFacture: null }), contrat({ premierJourDernierePeriodeFacturee: EFFET }), EFFET), due(4990n, 5115n), 'voie 2, période du jour même');
  });

  // Choix 6 : 0,10 € à 2,5 % reste 0,10 € : alerte PRIX_INCHANGE ; 0,30 € → 0,31 € : due. Ordre des alertes : date de fin,
  // puis fin d'engagement, puis période facturée, puis prix inchangé (une seule alerte par ligne).
  test('prix que l’arrondi laisse inchangé : alerte PRIX_INCHANGE ; ordre des alertes date de fin, fin d’engagement, période facturée, prix inchangé', () => {
    assert.deepEqual(evaluerAugmentation(ligne({ prixUnitaireHt: '0.10' }), contrat(), EFFET), sans('PRIX_INCHANGE'));
    assert.deepEqual(evaluerAugmentation(ligne({ prixUnitaireHt: '0.30' }), contrat(), EFFET), due(30n, 31n));
    assert.deepEqual(evaluerAugmentation(ligne({ prixUnitaireHt: '0' }), contrat(), EFFET), sans('PRIX_INCHANGE'), 'prix nul');
    const tout = { prixUnitaireHt: '0.10', dateFin: '2027-06-30', dernierJourFacture: EFFET };
    assert.deepEqual(evaluerAugmentation(ligne(tout), contrat({ finFacturation: '2026-12-31' }), EFFET), sans('DATE_DE_FIN'));
    assert.deepEqual(evaluerAugmentation(ligne({ ...tout, dateFin: null }), contrat({ finFacturation: '2026-12-31' }), EFFET), sans('FIN_ENGAGEMENT'));
    assert.deepEqual(evaluerAugmentation(ligne({ ...tout, dateFin: null }), contrat(), EFFET), sans('PERIODE_FACTUREE'));
  });

  // Prix de la période saisi à la main (abonnement remisable, ici annuel : 12 mois) : augmenté du même taux, même arrondi,
  // plafonné au nouveau prix mensuel × 12 (R-K4-2). 10,19 € par mois, 122,28 € par an : 10,19 × 1,025 = 10,44475 → 10,44 € ;
  // 122,28 × 1,025 = 125,337 → 125,34 € > 10,44 × 12 = 125,28 € : le plafond joue, 125,28 €. Écarte : un prix de la période
  // sans plafond (125,34 €, que le déclencheur des lignes refuserait) ; plafonné à l'ancien prix × 12 (122,28 €). 110,00 € par
  // an (prix rond remisé) : 112,75 €, sous le plafond. Écarte : le prix de la période recalculé depuis le nouveau prix mensuel
  // (125,28 €) ou laissé inchangé (110,00 €).
  test('prix de la période saisi : augmenté du même taux, plafonné au nouveau prix mensuel × nombre de mois (10,19 € et 122,28 € → 10,44 € et 125,28 €) ; 110,00 € → 112,75 €', () => {
    const annuel = contrat({ periodiciteFacturationMois: 12 });
    assert.deepEqual(evaluerAugmentation(ligne({ prixUnitaireHt: '10.19', prixPeriodeHt: '122.28' }), annuel, EFFET), due(1019n, 1044n, { prixPeriodeCentimes: 12228n, nouveauPrixPeriodeCentimes: 12528n }));
    assert.equal(temoin(12228n, 250n), 12534n, 'sans plafond');
    assert.deepEqual(evaluerAugmentation(ligne({ prixUnitaireHt: '10.19', prixPeriodeHt: '110' }), annuel, EFFET), due(1019n, 1044n, { prixPeriodeCentimes: 11000n, nouveauPrixPeriodeCentimes: 11275n }));
    // Petit prix : 0,10 € par mois, 1,20 € par an (plafond) → 1,23 €, ramené à 0,10 × 12 = 1,20 € : rien ne change, alerte.
    assert.deepEqual(evaluerAugmentation(ligne({ prixUnitaireHt: '0.10', prixPeriodeHt: '1.20' }), annuel, EFFET), sans('PRIX_INCHANGE'));
    // Lecture du code, à confirmer : prix mensuel inchangé (0,10 €) mais prix de la période saisi qui change (1,00 € → 1,03 €,
    // 1,025 arrondi demi au-dessus) : le prix facturé change, l'augmentation est due.
    assert.deepEqual(evaluerAugmentation(ligne({ prixUnitaireHt: '0.10', prixPeriodeHt: '1' }), annuel, EFFET), due(10n, 10n, { prixPeriodeCentimes: 100n, nouveauPrixPeriodeCentimes: 103n }));
  });

  // Recherche des cas où le plafond joue (consigne de Claude Code) : prix mensuels de 0,01 € à 30,00 €, périodicités 3, 6 et 12,
  // prix de la période saisi au plafond (prix × mois, le plus grand admis en base). Le calcul égale min(témoin, plafond) ; le
  // plafond joue dans des centaines de cas, ne joue pas dans d'autres.
  test('recherche : prix de la période au plafond, de 0,01 € à 30,00 € par mois, sur 3, 6 et 12 mois — le plafond joue quand l’arrondi du prix mensuel perd plus que celui de la période', () => {
    let joue = 0; let neJouePas = 0;
    for (const mois of [3, 6, 12]) {
      for (let prix = 1n; prix <= 3000n; prix += 1n) {
        const periode = prix * BigInt(mois);
        const nouveau = temoin(prix, 250n);
        const plafond = nouveau * BigInt(mois);
        const augmente = temoin(periode, 250n);
        const attendu = augmente > plafond ? plafond : augmente;
        const e = evaluerAugmentation(ligne({ prixUnitaireHt: texteCentimes(prix), prixPeriodeHt: texteCentimes(periode) }), contrat({ periodiciteFacturationMois: mois }), EFFET);
        if (nouveau === prix && attendu === periode) { assert.deepEqual(e, sans('PRIX_INCHANGE'), `${prix} × ${mois}`); continue; }
        assert.equal(e.statut, 'DUE', `${prix} × ${mois}`);
        assert.deepEqual([e.augmentation.nouveauPrixUnitaireCentimes, e.augmentation.nouveauPrixPeriodeCentimes], [nouveau, attendu], `${prix} centimes × ${mois} mois`);
        assert.ok(e.augmentation.nouveauPrixPeriodeCentimes <= plafond, 'jamais au-dessus du plafond');
        if (augmente > plafond) joue += 1; else neJouePas += 1;
      }
    }
    assert.ok(joue > 100 && neJouePas > 100, `plafond : joue ${joue} fois, ne joue pas ${neJouePas} fois`);
  });

  // Borne des colonnes DECIMAL(12,2) des prix (R1 de l'audit des montants de #976, choix par défaut à confirmer) : un nouveau
  // prix au-delà du plus grand montant admis (9 999 999 999,99 €) ne s'enregistre pas : alerte PRIX_HORS_LIMITES. 9 756 097 560,97 €
  // à 2,5 % → 9 999 999 999,994 → 9 999 999 999,99 € : due ; 9 756 097 560,98 € → 10 000 000 000,00 € : alerte. Prix de la période
  // saisi : 3 333 333 333,33 € par mois, 9 999 999 999,99 € par trimestre → 3 416 666 666,66 € (admis) et 10 249 999 999,98 €
  // (plafonné à 3 × 3 416 666 666,66 €, au-delà) : alerte. Écarte : une augmentation posée au-delà du plafond (débordement numérique
  // en base à chaque passage de la tâche et à chaque création d'une facture du contrat) ; un contrôle du seul prix unitaire.
  test('plafond des montants : nouveau prix unitaire ou de la période au-delà de 9 999 999 999,99 € → alerte PRIX_HORS_LIMITES ; au plafond exact, due', () => {
    assert.deepEqual(evaluerAugmentation(ligne({ prixUnitaireHt: '9756097560.97' }), contrat(), EFFET), due(975609756097n, 999999999999n));
    assert.deepEqual(evaluerAugmentation(ligne({ prixUnitaireHt: '9756097560.98' }), contrat(), EFFET), sans('PRIX_HORS_LIMITES'));
    assert.equal(temoin(975609756098n, 250n), 1000000000000n, 'témoin : 10 000 000 000,00 €');
    const trimestriel = contrat({ periodiciteFacturationMois: 3 });
    assert.deepEqual(evaluerAugmentation(ligne({ prixUnitaireHt: '3333333333.33', prixPeriodeHt: '9999999999.99' }), trimestriel, EFFET), sans('PRIX_HORS_LIMITES'));
    assert.equal(temoin(333333333333n, 250n), 341666666666n, 'témoin : prix unitaire admis');
    assert.deepEqual(evaluerAugmentation(ligne({ prixUnitaireHt: '3333333333.33', prixPeriodeHt: '9000000000.00' }), trimestriel, EFFET),
      due(333333333333n, 341666666666n, { prixPeriodeCentimes: 900000000000n, nouveauPrixPeriodeCentimes: 922500000000n }));
  });

  // Lot K-3a-2a (réponse de Nelson du 22-12-2026, « Non, prix gelé à la résiliation ») : une sixième raison, RESILIATION (texte :
  // choix par défaut, à confirmer) ; son effet est éprouvé par contrats-recurrents-resiliation-calcul.test.mjs.
  test('messages des lignes exclues : exactement les six raisons, textes du serveur', () => {
    assert.deepEqual(MESSAGES_SANS_AUGMENTATION, {
      RESILIATION: 'Une résiliation est notée sur ce contrat : son prix est gelé, aucune augmentation n’est posée.',
      DATE_DE_FIN: 'Ligne avec une date de fin : elle n’est pas augmentée.',
      FIN_ENGAGEMENT: 'Le contrat s’arrête à la fin de son engagement, sans reconduction tacite : aucune augmentation après cette date.',
      PERIODE_FACTUREE: 'Une période qui commence à la date d’effet ou après est déjà facturée à l’ancien prix (facture émise ou brouillon) : l’augmentation n’est pas posée cette année sur cette ligne, toutes ses périodes de l’année restent à l’ancien prix, et l’augmentation suivante partira de ce prix. Si le contrat prévoit l’augmentation et que vous souhaitez l’appliquer, facturez l’écart par une facture distincte qui renvoie à la facture initiale (numéro et date) ; aucune facture émise n’est modifiée.',
      PRIX_INCHANGE: 'L’arrondi au centime laisse le prix inchangé : aucune augmentation.',
      PRIX_HORS_LIMITES: 'Le nouveau prix dépasserait le plus grand montant admis (9 999 999 999,99 €) : aucune augmentation.',
    });
  });

  // Choix 8 sans rien écrire (aperçu et échéancier) : la ligne augmentée close la veille de la date d'effet, une ligne nouvelle
  // « augmentation:<id> » qui la reprend au nouveau prix dès la date d'effet, à l'ordre qui suit le plus grand, dans l'ordre des
  // lignes ; les autres lignes inchangées ; l'entrée n'est pas modifiée. Écarte : une ligne remplacée en place (l'ancien prix
  // perdu pour les périodes d'avant) ; une ligne nouvelle sans date de début ou sans fin ouverte ; un ordre en double.
  test('lignes telles que la pose les laissera : ligne close la veille, ligne « augmentation:<id> » au nouveau prix dès la date d’effet, ordre suivant ; entrée intacte', () => {
    const d = (j) => new Date(`${j}T00:00:00.000Z`);
    const lignes = [
      { id: 'a', ordre: 0, designation: 'A', quantite: new Prisma.Decimal(3), dateDebut: d('2025-01-01'), dateFin: null, prixUnitaireHt: new Prisma.Decimal('49.80'), prixPeriodeHt: null },
      { id: 'b', ordre: 5, designation: 'B', quantite: new Prisma.Decimal(1), dateDebut: d('2026-03-15'), dateFin: null, prixUnitaireHt: new Prisma.Decimal('20'), prixPeriodeHt: null },
      { id: 'c', ordre: 2, designation: 'C', quantite: new Prisma.Decimal(1), dateDebut: d('2025-01-01'), dateFin: null, prixUnitaireHt: new Prisma.Decimal('10.19'), prixPeriodeHt: new Prisma.Decimal('122.28') },
    ];
    const copie = JSON.stringify(lignes);
    const augmentations = [
      { ligneId: 'c', dateEffet: '2027-01-01', tauxCentiemes: 250n, prixUnitaireCentimes: 1019n, nouveauPrixUnitaireCentimes: 1044n, prixPeriodeCentimes: 12228n, nouveauPrixPeriodeCentimes: 12528n },
      { ligneId: 'a', dateEffet: '2027-01-01', tauxCentiemes: 250n, prixUnitaireCentimes: 4980n, nouveauPrixUnitaireCentimes: 5105n, prixPeriodeCentimes: null, nouveauPrixPeriodeCentimes: null },
    ];
    const resultat = lignesAvecAugmentations(lignes, augmentations);
    assert.equal(JSON.stringify(lignes), copie, 'entrée intacte');
    const lisible = (l) => [l.id, l.ordre, l.designation, String(l.quantite), l.dateDebut.toISOString().slice(0, 10), l.dateFin === null ? null : l.dateFin.toISOString().slice(0, 10), l.prixUnitaireHt.toFixed(2), l.prixPeriodeHt === null ? null : l.prixPeriodeHt.toFixed(2)];
    assert.deepEqual(resultat.map(lisible), [
      ['a', 0, 'A', '3', '2025-01-01', '2026-12-31', '49.80', null],
      ['b', 5, 'B', '1', '2026-03-15', null, '20.00', null],
      ['c', 2, 'C', '1', '2025-01-01', '2026-12-31', '10.19', '122.28'],
      [`${PREFIXE_LIGNE_AUGMENTEE}a`, 6, 'A', '3', '2027-01-01', null, '51.05', null],
      [`${PREFIXE_LIGNE_AUGMENTEE}c`, 7, 'C', '1', '2027-01-01', null, '10.44', '125.28'],
    ]);
    assert.equal(PREFIXE_LIGNE_AUGMENTEE, 'augmentation:');
    assert.equal(resultat[1], lignes[1], 'ligne sans augmentation : rendue telle quelle');
    assert.ok(Prisma.Decimal.isDecimal(resultat[3].prixUnitaireHt) && Prisma.Decimal.isDecimal(resultat[4].prixPeriodeHt), 'prix en Decimal, comme ceux lus en base');
    assert.equal(lignesAvecAugmentations(lignes, []), lignes, 'sans augmentation : les lignes telles quelles');
  });

  // Témoin de la règle entière (choix 1 à 4, 6 et 7), réécrit d'après la décision et comparé au code sur 5 000 situations tirées
  // (dates de début, de création, de fin, de facturation, fin d'engagement, prix et taux) autour de la date d'effet. Choix 1 pour
  // la ligne : date d'effet postérieure au jour de sa saisie (réponse de Nelson du 21-12-2026 à 15:37:45 UTC, « Non, pas le jour
  // de sa saisie ») ; pour le taux, date d'effet au plus tôt le jour de son dernier changement. Les tirages comptent les
  // situations où la ligne est saisie le jour même de la date d'effet et où la règle d'avant la réponse (jour même admis)
  // donnerait une autre issue : la comparaison écarte cette lecture.
  test('5 000 situations tirées : evaluerAugmentation égale la règle réécrite d’après les huit choix et la réponse « Non, pas le jour de sa saisie »', () => {
    const jours = ['2024-12-31', '2025-01-01', '2025-01-02', '2025-06-15', '2025-12-31', '2026-01-01', '2026-01-02', '2026-06-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-12-31'];
    const prixPossibles = ['0', '0.10', '0.19', '0.20', '0.30', '49.80', '49.90', '1000.00'];
    const tauxPossibles = [null, '0', '0.01', '2.50', '2.55', '99.99'];
    // `ligneDuJourMeme` : lecture d'avant la réponse du 21-12-2026 (ligne saisie le jour même augmentée), pour compter les
    // situations qui la distinguent.
    const regle = (l, c, effet, ligneDuJourMeme = false) => {
      if (c.type !== 'ABONNEMENT' || c.statut !== 'ACTIF' || c.tauxAugmentation === null || Number(c.tauxAugmentation) <= 0) return NON;
      if (Number(effet.slice(0, 4)) < premiereAnneeAugmentable(l.dateDebut)) return NON;
      if ((ligneDuJourMeme ? effet < l.jourCreation : effet <= l.jourCreation) || (c.jourTauxDepuis !== null && effet < c.jourTauxDepuis)) return NON;
      if (l.dateFin !== null) return l.dateFin < effet ? NON : sans('DATE_DE_FIN');
      if (c.finFacturation !== null && c.finFacturation < effet) return sans('FIN_ENGAGEMENT');
      if ((l.dernierJourFacture !== null && l.dernierJourFacture >= effet) || (c.premierJourDernierePeriodeFacturee !== null && c.premierJourDernierePeriodeFacturee > effet)) return sans('PERIODE_FACTUREE');
      const p = BigInt(Math.round(Number(l.prixUnitaireHt) * 100)); const t = BigInt(Math.round(Number(c.tauxAugmentation) * 100));
      const n = temoin(p, t);
      if (n === p) return sans('PRIX_INCHANGE');
      return { statut: 'DUE', augmentation: { ligneId: l.id, dateEffet: effet, tauxCentiemes: t, prixUnitaireCentimes: p, nouveauPrixUnitaireCentimes: n, prixPeriodeCentimes: null, nouveauPrixPeriodeCentimes: null } };
    };
    const valeurs = [...tirages(4242, 5000 * 9)];
    const choisir = (liste, i) => liste[Number(valeurs[i] % BigInt(liste.length))];
    // Tirages pondérés vers les situations où l'augmentation est possible, pour que chaque issue soit bien représentée.
    const souvent = (valeur, liste) => [valeur, valeur, valeur, valeur, valeur, ...liste];
    const compte = { DUE: 0, SANS_AUGMENTATION: 0, NON_CONCERNEE: 0 };
    let jourMemeDistingue = 0; let tauxDuJourMemeDu = 0;
    for (let k = 0; k < 5000; k += 1) {
      const i = k * 9;
      const l = { id: `l-${k}`, dateDebut: choisir(jours.slice(0, 6), i), dateFin: choisir(souvent(null, jours), i + 1), prixUnitaireHt: choisir(prixPossibles, i + 2), prixPeriodeHt: null,
        jourCreation: choisir(souvent('2024-12-31', jours), i + 3), dernierJourFacture: choisir(souvent(null, jours), i + 4) };
      const c = { type: choisir(souvent('ABONNEMENT', ['MAINTENANCE']), i + 5), statut: choisir(souvent('ACTIF', ['TERMINE', 'ANNULE']), i + 6),
        tauxAugmentation: choisir(souvent('2.50', tauxPossibles), i + 7), periodiciteFacturationMois: 1, jourTauxDepuis: choisir(souvent(null, jours), i + 8),
        finFacturation: choisir(souvent(null, jours), (i + 3) % (5000 * 9)), premierJourDernierePeriodeFacturee: choisir(souvent(null, jours), (i + 5) % (5000 * 9)) };
      const effet = choisir(['2026-01-01', '2027-01-01'], i + 2);
      const obtenu = evaluerAugmentation(l, c, effet);
      assert.deepEqual(obtenu, regle(l, c, effet), JSON.stringify({ l, c, effet }));
      compte[obtenu.statut] += 1;
      if (l.jourCreation === effet && regle(l, c, effet, true).statut !== 'NON_CONCERNEE') jourMemeDistingue += 1;
      if (c.jourTauxDepuis === effet && obtenu.statut !== 'NON_CONCERNEE') tauxDuJourMemeDu += 1;
    }
    assert.ok(compte.DUE > 50 && compte.SANS_AUGMENTATION > 50 && compte.NON_CONCERNEE > 50, JSON.stringify(compte));
    assert.ok(jourMemeDistingue >= 10, `lignes saisies le jour même que la règle d'avant la réponse aurait augmentées ou alertées : ${jourMemeDistingue}`);
    assert.ok(tauxDuJourMemeDu >= 10, `taux changés le jour même, augmentation due ou alertée : ${tauxDuJourMemeDu}`);
  });
});
