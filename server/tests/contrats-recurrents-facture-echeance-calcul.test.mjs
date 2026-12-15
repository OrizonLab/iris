// Lot (k), sous-lot K-1b-1 : facture d'une échéance d'un contrat récurrent — fonctions pures, sans base (cadrage K-1b v4.1 du
// 11-12-2026, § 3.2.9, « Fichiers » : « un fichier pur, sans base […] sur le modèle de contrats-recurrents-echeancier-calcul.test.mjs.
// Il porte : la concordance ; dernierJourFactureDuContrat et fin_bloc_civil ; le jeton ; la désignation ; la date du dernier jour
// couvert. » ; V-1, point 5 : « Concordance pure : écart de montantHt, de remiseHt, de regularisation, de debut ; ligne absente ;
// période tronquée puis allongée, où la concordance passe. »). Depuis le lot CR-S3 (K-1b Q3, réponse A de Nelson du 13-12-2026,
// « Q3: A »), `dernierJourFactureDuContrat` et `fin_bloc_civil` sont retirées (N4 du contrôle de son cadrage) : la borne de
// l'ajout d'une ligne est `premierJourDernierePeriodeFacturee` ; s'y ajoutent `dateAuPlusTotComplement` et
// `facturationDePeriode` (statuts de la règle « une ligne et une période, une seule facture »). `blocCivil`, qui reste (l'échéancier
// s'en sert), est toujours comparé à un témoin écrit à part.
//
// Décisions appliquées :
//  - V-1 (ordre de Nelson du 05-12-2026 : un écart entre les montants facturés et l'échéancier est montré avant tout avoir) :
//    chaque échéance facturée non annulée se retrouve dans l'échéancier recalculé, même ligne et période de même début, avec les
//    mêmes montant net, base, remise, drapeau de régularisation et jours couverts ; la fin de la période et la date prévue ne sont
//    pas comparées (§ 3.2.4, création, point 4) ; comparaison en centimes entiers (note N7 du contrôle de cohérence) ;
//  - K-1b Q3, réponse A de Nelson du 13-12-2026 (lot CR-S3 ; choix C2, C4 et C5 de son cadrage, B4 de son contrôle, à
//    confirmer) : borne de l'ajout au premier jour de la dernière période facturée ; date au plus tôt d'une facture
//    complémentaire, le plus tardif de la date prévue de la période et du premier jour facturé de ses lignes ; statuts « Complément
//    à facturer » et « Complément à venir » d'une période en partie facturée, statut de chaque ligne (option C d'avant, borne au
//    bloc civil, remplacée) ;
//  - QK-R1 (avis de l'expert-comptable du 06-12-2026) : « La période figure sur chaque ligne » ; date préremplie au dernier jour
//    couvert par les lignes, le plus tardif (choix 16) ;
//  - K-1b Q2 : texte par défaut (a') de l'avis de l'expert-comptable sur #821, retenu par Nelson le 13-12-2026 (« Q2: a' » ; lot
//    CR-S1), à la place de (c), livré sans réponse ; repère {prix annuel}, une fois au plus (§ 3.2.3) ;
//  - QK-R2 (choix 4, complété) : sous-ligne « quantité × prix unitaire », puis « base, remise, net », en montants.
//
// Fonctions compilées importées directement (`dist/src/…`), comme contrats-recurrents-echeancier-calcul.test.mjs.
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';

const calculJs = await import('../dist/src/domaines/contratsRecurrents/facturationCalcul.js');
const echeancierJs = await import('../dist/src/domaines/contratsRecurrents/echeancier.js');
const {
  ecartConcordance, premierJourDernierePeriodeFacturee, dateAuPlusTotComplement, facturationDePeriode, dernierJourFactureDeLaLigne, dernierJourCouvert,
  designationLigneFacture, lireMentionRegularisation, mentionRegularisationImprimee, sousLigneEcheance, prixAnnuelCentimes, MENTION_REGULARISATION_PAR_DEFAUT,
} = calculJs.default ?? calculJs;
const { calculerEcheancier, blocCivil } = echeancierJs.default ?? echeancierJs;

// Texte (a') (K-1b Q2, « Q2: a' », lot CR-S1), apostrophes typographiques comme l'avis.
const MENTION_DEFAUT = 'Régularisation de fin d’année : cette échéance porte l’écart d’arrondi entre le prix annuel de {prix annuel} HT et les autres échéances de l’année.';
const REFUS_REPERE = 'Le texte de la mention de régularisation n’admet que le repère {prix annuel}, une fois au plus.';
const espaces = (texte) => String(texte).replace(/\s/g, ' ');
// Valeur Decimal de Prisma (toFixed), telle que la base la rend.
const decimal = (texte) => ({ toFixed: (n) => Number(texte).toFixed(n), toString: () => texte });

// Contrat et ligne (tous les champs lus par le calcul), comme contrats-recurrents-echeancier-calcul.test.mjs.
const contrat = (champs = {}) => ({
  statut: 'ACTIF', type: 'MAINTENANCE', tauxRemise: null, dateDebut: '2025-01-01', periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
  dureeEngagementMois: null, reconductionTacite: null, ...champs,
});
const ligne = (champs = {}) => ({
  id: 'L0', ordre: 0, designation: 'Maintenance', quantite: 1, prixUnitaireHt: 1000, periodePrix: 'AN', prixPeriodeHt: null, tauxTva: 20,
  dateDebut: '2025-01-01', dateFin: '2025-12-31', ...champs,
});
const AUJOURDHUI = '2025-12-31';
// Échéances figées d'un échéancier, telles que la création les copie (montants en Decimal, comme lus en base).
const figeesDe = (echeancier, debuts) => echeancier.periodes.filter((p) => debuts.includes(p.debut)).flatMap((p) => p.lignes.map((l) => ({
  contratRecurrentLigneId: l.ligneId, designation: l.designation, periodeDebut: p.debut, debut: l.debut, fin: l.fin,
  montantHt: decimal(l.montantHt.toFixed(2)), montantBaseHt: decimal(l.montantBaseHt.toFixed(2)), remiseHt: decimal(l.remiseHt.toFixed(2)), regularisation: l.regularisation,
})));
// Montant augmenté d'un centime, en centimes entiers.
const plusUnCentime = (d) => {
  const [e, f = ''] = d.toString().split('.');
  const c = BigInt(e) * 100n + BigInt((f + '00').slice(0, 2)) + 1n;
  return decimal(`${c / 100n}.${String(c % 100n).padStart(2, '0')}`);
};
const lendemain = (j) => new Date(Date.parse(`${j}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const veille = (j) => new Date(Date.parse(`${j}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
// Témoin indépendant : dernier jour du bloc civil de p mois qui contient le jour.
const finBlocTemoin = (jour, p) => { const [a, m] = jour.split('-').map(Number); return new Date(Date.UTC(a, Math.ceil(m / p) * p, 0)).toISOString().slice(0, 10); };

describe('Lot K-1b-1 : facture d’une échéance — fonctions pures (concordance V-1, borne de l’ajout d’une ligne et facture complémentaire de CR-S3, date du dernier jour couvert, désignation, repère de la mention) (cadrage v4.1)', () => {
  // --------------------------------------------------------------------------------------------------------------------
  // Concordance V-1.
  // --------------------------------------------------------------------------------------------------------------------
  // Maintenance à 1 000 € par an, au mois, 2025 entière : les douze échéances figées concordent avec l'échéancier recalculé.
  const maintenance = calculerEcheancier(contrat(), [ligne()], AUJOURDHUI);
  const debuts = maintenance.periodes.map((p) => p.debut);

  test('concordance : les échéances figées d’une année entière, décembre régularisé compris, concordent avec l’échéancier recalculé', () => {
    assert.equal(debuts.length, 12);
    const figees = figeesDe(maintenance, debuts);
    assert.deepEqual(figees.map((f) => f.montantHt.toString()), [...Array(11).fill('83.33'), '83.37']);
    assert.equal(ecartConcordance(maintenance.periodes, figees), null);
    assert.equal(ecartConcordance(maintenance.periodes, []), null, 'aucune échéance facturée : rien à comparer');
  });

  // V-1, point 5 : un écart d'un centime sur le montant net, la base ou la remise, un drapeau de régularisation inversé, un jour
  // couvert de plus ou de moins (début ou fin) : écart rendu pour la ligne et la période en cause. Écarte une concordance qui
  // ignorerait la remise ou la régularisation (mutants de la v4.1), ou les jours couverts ; une comparaison à un centime près.
  test('concordance : un centime d’écart sur le net, la base ou la remise, une régularisation inversée ou un jour couvert déplacé rendent l’écart de la ligne et de la période', () => {
    const remisable = calculerEcheancier(contrat({ type: 'ABONNEMENT', periodiciteFacturationMois: 3, tauxRemise: 3 }),
      [ligne({ designation: 'Abonnement', periodePrix: 'MOIS', prixUnitaireHt: 100, dateFin: '2025-12-31' })], AUJOURDHUI);
    const figeesAbo = figeesDe(remisable, ['2025-04-01']);
    assert.deepEqual([figeesAbo[0].montantHt.toString(), figeesAbo[0].montantBaseHt.toString(), figeesAbo[0].remiseHt.toString()], ['291.00', '300.00', '9.00']);
    assert.equal(ecartConcordance(remisable.periodes, figeesAbo), null);
    const attenduAbo = { ligneId: 'L0', designation: 'Abonnement', periodeDebut: '2025-04-01' };
    for (const [champ, valeur] of [['montantHt', plusUnCentime(figeesAbo[0].montantHt)], ['montantBaseHt', plusUnCentime(figeesAbo[0].montantBaseHt)], ['remiseHt', plusUnCentime(figeesAbo[0].remiseHt)],
      ['debut', lendemain(figeesAbo[0].debut)], ['fin', veille(figeesAbo[0].fin)]]) {
      assert.deepEqual(ecartConcordance(remisable.periodes, [{ ...figeesAbo[0], [champ]: valeur }]), attenduAbo, `écart sur ${champ}`);
    }
    const decembre = figeesDe(maintenance, ['2025-12-01']);
    assert.equal(decembre[0].regularisation, true);
    assert.deepEqual(ecartConcordance(maintenance.periodes, [{ ...decembre[0], regularisation: false }]), { ligneId: 'L0', designation: 'Maintenance', periodeDebut: '2025-12-01' }, 'régularisation inversée');
    const janvier = figeesDe(maintenance, ['2025-01-01']);
    assert.deepEqual(ecartConcordance(maintenance.periodes, [{ ...janvier[0], regularisation: true }]), { ligneId: 'L0', designation: 'Maintenance', periodeDebut: '2025-01-01' });
  });

  // N7 : la comparaison se fait en centimes entiers, quelle que soit l'écriture du montant (Decimal à deux ou trois décimales,
  // nombre) : 83,33 figé et 83,33 recalculé concordent ; 83,329 n'est pas 83,33. Écarte une comparaison de textes (« 83.33 » ≠
  // « 83.330 ») ou de nombres à virgule.
  test('concordance en centimes entiers : écritures différentes d’un même montant admises', () => {
    const [janvier] = figeesDe(maintenance, ['2025-01-01']);
    for (const ecriture of [decimal('83.330'), 83.33, '83.33']) {
      assert.equal(ecartConcordance(maintenance.periodes, [{ ...janvier, montantHt: ecriture, montantBaseHt: ecriture }]), null, `écriture ${String(ecriture)}`);
    }
  });

  // V-1, point 5 : une échéance figée dont la ligne, ou la période, est absente de l'échéancier recalculé rend l'écart. Le
  // premier écart est celui de la période la plus ancienne. Écarte une concordance qui ne parcourrait que l'échéancier (ligne
  // figée absente ignorée), ou qui rendrait le dernier écart.
  test('concordance : ligne ou période absente de l’échéancier recalculé, écart rendu ; le premier écart est celui de la période la plus ancienne', () => {
    const figees = figeesDe(maintenance, ['2025-03-01', '2025-06-01']);
    assert.deepEqual(ecartConcordance(maintenance.periodes, [{ ...figees[0], contratRecurrentLigneId: 'L9', designation: 'Ligne disparue' }]), { ligneId: 'L9', designation: 'Ligne disparue', periodeDebut: '2025-03-01' });
    assert.deepEqual(ecartConcordance(maintenance.periodes, [{ ...figees[0], periodeDebut: '2025-03-15' }]), { ligneId: 'L0', designation: 'Maintenance', periodeDebut: '2025-03-15' });
    const deuxEcarts = [{ ...figees[1], montantHt: decimal('1.00') }, { ...figees[0], montantHt: decimal('1.00') }];
    assert.deepEqual(ecartConcordance(maintenance.periodes, deuxEcarts), { ligneId: 'L0', designation: 'Maintenance', periodeDebut: '2025-03-01' });
  });

  // V-1, point 5, et critère 12 : trimestriel à 3 %, ligne close au 20-05-2025 : le 2e trimestre est tronqué au 20-05 (159,58 €).
  // Une ligne ajoutée au 01-07-2025 rouvre l'horizon : le trimestre va jusqu'au 30-06, sa ligne garde ses jours et son montant,
  // et la concordance passe. Écarte une concordance qui comparerait la fin de la période ou la date prévue (mutant de la v4.1).
  test('concordance : période tronquée puis allongée par une ligne ajoutée après la borne, la concordance passe', () => {
    const abo = contrat({ type: 'ABONNEMENT', periodiciteFacturationMois: 3, tauxRemise: 3 });
    const l0 = ligne({ designation: 'Abonnement', periodePrix: 'MOIS', prixUnitaireHt: 100, dateFin: '2025-05-20' });
    const avant = calculerEcheancier(abo, [l0], AUJOURDHUI);
    const t2 = avant.periodes.find((p) => p.debut === '2025-04-01');
    assert.equal(t2.fin, '2025-05-20');
    const figees = figeesDe(avant, ['2025-04-01']);
    assert.deepEqual([figees[0].debut, figees[0].fin, figees[0].montantHt.toString()], ['2025-04-01', '2025-05-20', '159.58']);
    const apres = calculerEcheancier(abo, [l0, ligne({ id: 'L1', ordre: 1, designation: 'Ajout', periodePrix: 'MOIS', prixUnitaireHt: 100, dateDebut: '2025-07-01', dateFin: null })], AUJOURDHUI);
    assert.equal(apres.periodes.find((p) => p.debut === '2025-04-01').fin, '2025-06-30', 'le trimestre est allongé');
    assert.equal(ecartConcordance(apres.periodes, figees), null);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Bornes du registre.
  // --------------------------------------------------------------------------------------------------------------------
  // Borne de l'ajout (lot CR-S3, K-1b Q3 A ; choix C4, lecture restrictive, à confirmer ; remplace la fin du bloc civil de
  // l'option C) : le premier jour de la dernière période facturée (la plus tardive, quel que soit l'ordre) ; null sans échéance
  // facturée. Écarte : la fin du bloc civil (30-06 pour le trimestre du 01-04 ; ancienne borne) ; la fin de la période facturée ;
  // la dernière période de la liste (désordre) ; la plus ancienne. `blocCivil`, qui reste (découpage de l'échéancier), est comparé
  // au témoin pour chaque périodicité et chaque mois de 2024 et de 2025 (ce que prouvait aussi l'ancien test).
  test('premierJourDernierePeriodeFacturee : premier jour de la dernière période facturée, en désordre comme en ordre ; null sans échéance ; blocCivil égal au témoin', () => {
    assert.equal(premierJourDernierePeriodeFacturee([]), null);
    assert.equal(premierJourDernierePeriodeFacturee(['2025-04-01']), '2025-04-01', 'trimestre facturé, tronqué ou non : son premier jour, et non le 30-06');
    assert.equal(premierJourDernierePeriodeFacturee(['2025-03-01', '2025-01-01']), '2025-03-01', 'désordre');
    assert.equal(premierJourDernierePeriodeFacturee(['2025-01-01', '2025-03-01', '2025-02-01']), '2025-03-01', 'la plus tardive, et non la dernière ni la première de la liste');
    assert.equal(premierJourDernierePeriodeFacturee(['2024-12-01', '2025-01-01']), '2025-01-01', 'changement d’année');
    for (const p of [1, 3, 6, 12]) {
      for (const annee of [2024, 2025]) {
        for (let m = 1; m <= 12; m += 1) {
          const jour = `${annee}-${String(m).padStart(2, '0')}-${m === 2 ? '28' : '15'}`;
          assert.equal(blocCivil(jour, p).fin, finBlocTemoin(jour, p), `blocCivil(${jour}, ${p})`);
        }
      }
    }
    assert.equal(finBlocTemoin('2024-02-10', 1), '2024-02-29');
  });

  // Date au plus tôt d'une facture complémentaire (K-1b Q3 A : « datée au plus tôt du 10-04 » ; choix C2, à confirmer) : le plus
  // tardif de la date prévue de la période et du premier jour facturé de ses lignes (le plus petit `debut`). Écarte : la date
  // prévue seule (01-04 au lieu du 10-04) ; le premier jour seul (10-04 au lieu du 30-06 à terme échu) ; le plus tardif des débuts
  // (20-05 au lieu du 10-04, deux lignes) ; le premier de la liste (désordre).
  test('dateAuPlusTotComplement : le plus tardif de la date prévue et du premier jour facturé des lignes (le plus petit début)', () => {
    assert.equal(dateAuPlusTotComplement('2025-04-01', ['2025-04-10']), '2025-04-10', 'à échoir : premier jour facturé de la ligne');
    assert.equal(dateAuPlusTotComplement('2025-06-30', ['2025-04-10']), '2025-06-30', 'à terme échu : la date prévue, fin de période');
    assert.equal(dateAuPlusTotComplement('2025-04-01', ['2025-05-20', '2025-04-10']), '2025-04-10', 'deux lignes, en désordre : le plus petit début');
    assert.equal(dateAuPlusTotComplement('2025-04-01', ['2025-04-10', '2025-05-20']), '2025-04-10', 'deux lignes, en ordre');
    assert.equal(dateAuPlusTotComplement('2025-04-01', ['2025-04-01']), '2025-04-01', 'ligne du premier jour de la période');
    assert.equal(dateAuPlusTotComplement('2025-04-01', []), '2025-04-01', 'sans ligne : la date prévue');
    assert.equal(dateAuPlusTotComplement('2025-06-30', ['2025-06-30']), '2025-06-30');
  });

  // Statuts d'une période et de ses lignes (lot CR-S3, B4 du contrôle de son cadrage ; choix C5, à confirmer). Écarte : une
  // période en partie facturée laissée « Facturée » ou « Brouillon » ; « Complément à facturer » avant la date au plus tôt (date
  // prévue seule) ; une date au plus tôt prise sur le plus tardif des débuts (deux lignes) ; une ligne non figée « Annulée, à
  // refacturer » sans facture annulée qui la portait ; un brouillon ignoré quand une autre facture est émise ; une période sans
  // facture vivante qui ne garderait pas ses statuts d'avant.
  test('facturationDePeriode : statuts de la période et de chaque ligne, lignes non figées, date au plus tôt de la facture complémentaire', () => {
    const periode = (prevue, lignes) => ({ dateFacturationPrevue: prevue, lignes: lignes.map(([ligneId, debut]) => ({ ligneId, debut })) });
    const avril = periode('2025-04-01', [['L1', '2025-04-01'], ['L2', '2025-04-01'], ['L3', '2025-04-10']]);
    const vue = (r) => ({ statut: r.statut, parLigne: Object.fromEntries(r.parLigne), nonFigees: r.nonFigees, dateAuPlusTot: r.dateAuPlusTot });
    // Sans facture vivante : statuts d'avant (date prévue de la période pour toutes les lignes).
    assert.deepEqual(vue(facturationDePeriode(avril, [], new Set(), false, '2025-04-01')),
      { statut: 'A_FACTURER', parLigne: { L1: 'A_FACTURER', L2: 'A_FACTURER', L3: 'A_FACTURER' }, nonFigees: ['L1', 'L2', 'L3'], dateAuPlusTot: null });
    assert.deepEqual(vue(facturationDePeriode(avril, [], new Set(), false, '2025-03-31')).statut, 'A_VENIR');
    assert.deepEqual(vue(facturationDePeriode(avril, [], new Set(['L1', 'L2']), true, '2025-04-05')),
      { statut: 'ANNULEE_A_REFACTURER', parLigne: { L1: 'ANNULEE_A_REFACTURER', L2: 'ANNULEE_A_REFACTURER', L3: 'A_FACTURER' }, nonFigees: ['L1', 'L2', 'L3'], dateAuPlusTot: null },
    'sans facture vivante, la ligne sans facture annulée garde la date prévue de la période (L3 « À facturer » le 05-04)');
    // Toutes les lignes figées.
    const toutes = [{ statut: 'EMISE', lignes: ['L1', 'L2'] }, { statut: 'BROUILLON', lignes: ['L3'] }];
    assert.deepEqual(vue(facturationDePeriode(avril, toutes, new Set(), false, '2025-04-10')),
      { statut: 'BROUILLON', parLigne: { L1: 'FACTUREE', L2: 'FACTUREE', L3: 'BROUILLON' }, nonFigees: [], dateAuPlusTot: null });
    assert.equal(facturationDePeriode(avril, [{ statut: 'REGLEE', lignes: ['L1', 'L2'] }, { statut: 'EMISE', lignes: ['L3'] }], new Set(), false, '2025-04-10').statut, 'FACTUREE');
    // En partie facturée : L3 sans facture, du 10-04.
    const origine = [{ statut: 'EMISE', lignes: ['L1', 'L2'] }];
    assert.deepEqual(vue(facturationDePeriode(avril, origine, new Set(), false, '2025-04-10')),
      { statut: 'COMPLEMENT_A_FACTURER', parLigne: { L1: 'FACTUREE', L2: 'FACTUREE', L3: 'A_FACTURER' }, nonFigees: ['L3'], dateAuPlusTot: '2025-04-10' });
    assert.deepEqual(vue(facturationDePeriode(avril, origine, new Set(), false, '2025-04-09')),
      { statut: 'COMPLEMENT_A_VENIR', parLigne: { L1: 'FACTUREE', L2: 'FACTUREE', L3: 'A_VENIR' }, nonFigees: ['L3'], dateAuPlusTot: '2025-04-10' });
    assert.equal(facturationDePeriode(avril, [{ statut: 'BROUILLON', lignes: ['L1', 'L2'] }], new Set(), false, '2025-04-10').statut, 'COMPLEMENT_A_FACTURER', 'facture d’origine encore brouillon');
    // Deux lignes sans facture : date au plus tôt sur le plus petit début ; chaque ligne à sa propre date.
    const deux = periode('2025-04-01', [['L1', '2025-04-01'], ['L4', '2025-05-20'], ['L3', '2025-04-10']]);
    assert.deepEqual(vue(facturationDePeriode(deux, [{ statut: 'EMISE', lignes: ['L1'] }], new Set(), false, '2025-05-01')),
      { statut: 'COMPLEMENT_A_FACTURER', parLigne: { L1: 'FACTUREE', L4: 'A_VENIR', L3: 'A_FACTURER' }, nonFigees: ['L4', 'L3'], dateAuPlusTot: '2025-04-10' });
    // Facture complémentaire annulée par son avoir total : L3 « Annulée, à refacturer », période « Complément à facturer ».
    assert.deepEqual(vue(facturationDePeriode(avril, origine, new Set(['L3']), true, '2025-04-10')),
      { statut: 'COMPLEMENT_A_FACTURER', parLigne: { L1: 'FACTUREE', L2: 'FACTUREE', L3: 'ANNULEE_A_REFACTURER' }, nonFigees: ['L3'], dateAuPlusTot: '2025-04-10' });
    // À terme échu : la date prévue (fin de période) reste la borne.
    const echu = periode('2025-06-30', [['L1', '2025-04-01'], ['L3', '2025-04-10']]);
    assert.deepEqual(vue(facturationDePeriode(echu, [{ statut: 'EMISE', lignes: ['L1'] }], new Set(), false, '2025-05-01')),
      { statut: 'COMPLEMENT_A_VENIR', parLigne: { L1: 'FACTUREE', L3: 'A_VENIR' }, nonFigees: ['L3'], dateAuPlusTot: '2025-06-30' });
    assert.equal(facturationDePeriode(echu, [{ statut: 'EMISE', lignes: ['L1'] }], new Set(), false, '2025-06-30').statut, 'COMPLEMENT_A_FACTURER');
  });

  // Borne de la clôture (v3, § 3.2.4) : la fin la plus tardive des échéances facturées de la ligne ; null sans échéance.
  test('dernierJourFactureDeLaLigne : fin la plus tardive des échéances facturées de la ligne', () => {
    assert.equal(dernierJourFactureDeLaLigne([]), null);
    assert.equal(dernierJourFactureDeLaLigne(['2025-06-30', '2025-05-31']), '2025-06-30');
    assert.equal(dernierJourFactureDeLaLigne(['2025-05-20']), '2025-05-20');
  });

  // Choix 16 (QK-R1) : le dernier jour couvert par les lignes de la facture, le plus tardif des `fin`, quel que soit leur ordre.
  // Écarte le premier ou le dernier `fin` de la liste, et la fin du bloc.
  test('date de la prestation préremplie : le plus tardif des derniers jours couverts par les lignes', () => {
    assert.equal(dernierJourCouvert([{ fin: '2025-06-30' }, { fin: '2025-05-10' }]), '2025-06-30');
    assert.equal(dernierJourCouvert([{ fin: '2025-05-10' }, { fin: '2025-05-20' }]), '2025-05-20');
    assert.equal(dernierJourCouvert([{ fin: '2025-05-20' }, { fin: '2025-05-10' }]), '2025-05-20');
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Désignation et sous-ligne (QK-R1, QK-R2).
  // --------------------------------------------------------------------------------------------------------------------
  // Désignation : celle de la ligne du contrat, puis « (quantité unité) » si la quantité diffère de 1, puis toujours la période de
  // la ligne « du JJ-MM-AAAA au JJ-MM-AAAA », même égale à celle de la facture. Écarte la période omise quand elle égale celle de
  // la facture (mutant de la v4.1, règle de la v3), une quantité 1 écrite, une date ISO.
  test('désignation : période de la ligne toujours écrite, quantité et unité si la quantité diffère de 1', () => {
    assert.equal(designationLigneFacture({ designation: 'Licence', quantite: decimal('1.000'), unite: 'licences' }, '2025-04-01', '2025-06-30'), 'Licence du 01-04-2025 au 30-06-2025');
    assert.equal(designationLigneFacture({ designation: 'Licence', quantite: decimal('3.000'), unite: 'licences' }, '2025-04-01', '2025-06-30'), 'Licence (3 licences) du 01-04-2025 au 30-06-2025');
    assert.equal(designationLigneFacture({ designation: 'Poste', quantite: decimal('2.500'), unite: null }, '2025-04-01', '2025-05-10'), 'Poste (2,5) du 01-04-2025 au 10-05-2025');
  });

  // Sous-ligne (§ 3.2.5) : exemple du cadrage, 3 unités à 100,00 € HT par mois, trimestre à 3 % : « 3 × 100,00 € HT par mois · Prix
  // de base 900,00 € HT · Remise pour paiement d'avance 27,00 € HT · Prix net 873,00 € HT » ; quantité 1 et remise : base, remise
  // et net seuls ; quantité 2 par an sans remise : « 2 × 600,00 € HT par an » ; ni l'un ni l'autre : aucune sous-ligne.
  test('sous-ligne : quantité × prix unitaire si la quantité diffère de 1, base, remise et net si la remise est positive, en montants', () => {
    const copie = (champs) => ({ quantite: decimal('1.000'), prixUnitaireHt: decimal('100.00'), periodePrix: 'MOIS', montantBaseHt: decimal('300.00'), remiseHt: decimal('0.00'), montantHt: decimal('300.00'), ...champs });
    assert.equal(espaces(sousLigneEcheance(copie({ quantite: decimal('3.000'), montantBaseHt: decimal('900.00'), remiseHt: decimal('27.00'), montantHt: decimal('873.00') }))),
      '3 × 100,00 € HT par mois · Prix de base 900,00 € HT · Remise pour paiement d’avance 27,00 € HT · Prix net 873,00 € HT');
    assert.equal(espaces(sousLigneEcheance(copie({ remiseHt: decimal('9.00'), montantHt: decimal('291.00') }))), 'Prix de base 300,00 € HT · Remise pour paiement d’avance 9,00 € HT · Prix net 291,00 € HT');
    assert.equal(espaces(sousLigneEcheance(copie({ quantite: decimal('2.000'), prixUnitaireHt: decimal('600.00'), periodePrix: 'AN', montantBaseHt: decimal('100.00'), montantHt: decimal('100.00') }))), '2 × 600,00 € HT par an');
    assert.equal(sousLigneEcheance(copie({})), null);
  });

  // Prix annuel figé (§ 3.2.3) : arrondi(quantité × prix unitaire), demi au-dessus. 1,5 × 666,67 = 1 000,005 → 1 000,01 € ; écarte
  // la troncature (1 000,00 €), le prix unitaire seul (666,67 €) et la quantité seule (1,50 €).
  test('prix annuel figé : arrondi de la quantité × le prix unitaire, demi au-dessus', () => {
    assert.equal(prixAnnuelCentimes(decimal('1.500'), decimal('666.67')), 100001n);
    assert.equal(prixAnnuelCentimes(decimal('2.000'), decimal('600.00')), 120000n);
    assert.equal(prixAnnuelCentimes(decimal('1.000'), decimal('0.11')), 11n);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Repère {prix annuel} de la mention de régularisation (§ 3.2.3).
  // --------------------------------------------------------------------------------------------------------------------
  // Défaut (a') (K-1b Q2, lot CR-S1 ; écarte le texte (c) d'avant) ; repère une fois au plus, aucune autre accolade ; de 1 à 300
  // caractères, sans caractère de contrôle. Écarte : un repère répété admis, une accolade quelconque admise, une limite de 300
  // décalée d'un caractère.
  test('mention de régularisation : défaut, repère une fois au plus, aucune autre accolade, 1 à 300 caractères sans caractère de contrôle', () => {
    assert.equal(MENTION_REGULARISATION_PAR_DEFAUT, MENTION_DEFAUT);
    assert.deepEqual(lireMentionRegularisation(MENTION_DEFAUT), { texte: MENTION_DEFAUT });
    assert.deepEqual(lireMentionRegularisation('Régularisation de fin d’année'), { texte: 'Régularisation de fin d’année' }, 'sans repère');
    const trois = `${'R'.repeat(286)} {prix annuel}`;
    assert.equal(trois.length, 300);
    assert.deepEqual(lireMentionRegularisation(trois), { texte: trois });
    for (const texte of ['{prix annuel} {prix annuel}', 'Régularisation {détail}', 'Régularisation {prix annuel', 'Régularisation }', '{Prix annuel}']) {
      assert.deepEqual(lireMentionRegularisation(texte), { refus: REFUS_REPERE }, texte);
    }
    for (const texte of ['', 'R'.repeat(301), 'Régu\u0007larisation', 'Régu\nlarisation', null, 12]) {
      const lu = lireMentionRegularisation(texte);
      assert.ok('refus' in lu && lu.refus !== REFUS_REPERE, `${JSON.stringify(texte)} : refus de longueur ou de caractère`);
    }
  });

  // Impression (§ 3.2.3) : le repère remplacé par le prix annuel au format de la facture, « 1 000,00 € » ; un texte sans repère
  // imprimé tel quel. Texte (a') depuis le lot CR-S1 (K-1b Q2).
  test('mention imprimée : repère remplacé par le prix annuel au format français, texte sans repère tel quel', () => {
    assert.equal(espaces(mentionRegularisationImprimee(MENTION_DEFAUT, decimal('1000.00'))), 'Régularisation de fin d’année : cette échéance porte l’écart d’arrondi entre le prix annuel de 1 000,00 € HT et les autres échéances de l’année.');
    assert.equal(espaces(mentionRegularisationImprimee(MENTION_DEFAUT, decimal('0.11'))), 'Régularisation de fin d’année : cette échéance porte l’écart d’arrondi entre le prix annuel de 0,11 € HT et les autres échéances de l’année.');
    assert.equal(mentionRegularisationImprimee('Régularisation de fin d’année', decimal('1000.00')), 'Régularisation de fin d’année');
    assert.equal(espaces(mentionRegularisationImprimee('Écart de fin d’année sur {prix annuel}', decimal('1000.01'))), 'Écart de fin d’année sur 1 000,01 €');
  });
});
