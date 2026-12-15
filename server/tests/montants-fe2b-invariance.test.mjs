// Sous-lot FE-2b-1 (serveur) : invariance des montants (cadrage FE-2b v3 du 13-12-2026, § 6 « Règles de calcul et de
// montants », exemples X1 à X4 et L1 à L5, « Test d'invariance » ; critères C1 et C12 du § 10.1 ; fichier prévu au § 10.2,
// « montants-fe2b-invariance.test.mjs », pour l'auditeur-montants).
//
// Décisions appliquées : Q7 B (un total par taux) et Q8 A (« non dans FE-2, qui ne change aucun montant »), réponses de
// Nelson du 06-12-2026, lecture retenue, à confirmer ; avis de l'expert-comptable du 13-12-2026, § 1 : « aucun montant ne
// change, et aucun montant n'est faux ». FE-2b Q1 : réponse A de Nelson du 13-12-2026, déjà appliquée (X3
// refusé). FE-2b Q2 : réponse A de Nelson du 13-12-2026 (« Q2:A ») ; depuis le correctif FE-2b Q2 A (cadrage v2 du
// 13-12-2026, § 5), L4 « avec » (lignes à 0 % avec et sans cas) est refusé à la création (400, message exact) ; L4 garde son
// témoin exact et sa série « sans », et le critère 3 du correctif (L4 mêlé par le PATCH, émission refusée, puis corrigé et
// émis aux attendus de L4) a son test. « Cas A » et « AE-BTP » sont des libellés de test, non des valeurs fiscales (§ 6).
//
// FE-2d-1 (cadrage v2 du 13-12-2026, § 2.1 et § 5 ; réponse de Nelson du 13-12-2026, « Refus toujours actif ») : une facture dont
// une ligne à 0 % n'a pas de cas est refusée à l'émission (409, avant la séquence). La comparaison « sans unité ni cas » /
// « avec » n'est pas vidée par une fixture : pour un exemple qui a une ligne à 0 % (X1, L3, L4, L5), la série « sans » garde
// ses montants de brouillon, égaux aux attendus écrits en dur, et son émission est refusée (409, message exact, aucun numéro
// ni écriture : empreinte de toute la base) ; la série « avec » s'émet aux mêmes montants, ceux de l'attendu. Les exemples
// sans ligne à 0 % (X2, L1, L2, L6) s'émettent dans les deux séries, comme avant (critère 3). Les avoirs n'ont plus de série
// « sans » : leur origine sans cas ne s'émet pas ; ceux de l'origine « avec » sont comparés aux attendus écrits en dur, et le
// témoin exact les recalcule.
//
// Méthode (§ 6, « Test d'invariance ») : une même série de pièces est créée sans unité ni cas, puis avec — factures saisies,
// au temps passé et d'échéance, avoirs total et partiel — et sont comparés, au centime : les totaux, les lignes, les lignes de
// ventilation, les écritures et les plafonds d'avoir. Chaque attendu est écrit en dur, en texte (numeric::text, aucun
// flottant), recalculé par un témoin en décimal exact (BigInt, hors de l'application) dans le deuxième test ; chaque lecture
// plausible qu'un attendu écarte y est calculée et vérifiée distincte, et elle est écrite en commentaire à côté de l'exemple.
// Montants : remarques classées C (CLAUDE.md, « un test manquant qui touche un montant »).
//
// Fichier propre au lot, avec sa base jetable ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, banc, exact } from './aides/facture-echeance.mjs';
import { MESSAGES, ROUTES_FE2B, ligneSaisie, outilsFe2b } from './aides/lignes-tva-zero.mjs';

const TITRE = 'FE-2b-1 : invariance des montants — totaux, ventilation, écritures et plafonds identiques sans et avec unité ni cas (cadrage FE-2b v3, § 6, C1 et C12)';

// --- Témoin en décimal exact (BigInt) ---
const txt = (c) => `${c / 100n}.${String(c % 100n).padStart(2, '0')}`;
const tauxTexte = (taux) => Number(taux).toFixed(2);
const COMPTES_TVA = { 20: '445710', 10: '445711', 5.5: '445712' };
// Montants d'une pièce depuis ses lignes { q, pu, taux, cas, unite } : HT de ligne arrondi une fois (q × pu), TTC de ligne
// arrondi (HT × (100 + taux) / 100), TVA arrondie sur la base HT cumulée de chaque groupe (le taux, pour la règle d'Iris).
// Options pour les lectures écartées : arrondi de la ligne ou de la TVA, clé du groupe de ventilation, ligne à cas exclue.
function calculer(lignes, { ligne = exact.arrondi, tva = exact.arrondi, cle = (l) => l.taux, exclureCas = false } = {}) {
  const retenues = lignes.filter((l) => !(exclureCas && l.cas));
  const hts = retenues.map((l) => ligne(exact.unites(l.q, 3) * exact.unites(l.pu, 2), 1000n));
  const groupes = new Map();
  retenues.forEach((l, i) => {
    const k = cle(l, i);
    const g = groupes.get(k) ?? { taux: l.taux, ht: 0n };
    g.ht += hts[i];
    groupes.set(k, g);
  });
  const tranches = [...groupes.values()].sort((a, c) => Number(a.taux) - Number(c.taux)).map((g) => ({ ...g, tva: exact.tva(g.ht, g.taux, tva) }));
  const ht = hts.reduce((s, x) => s + x, 0n);
  const totalTva = tranches.reduce((s, g) => s + g.tva, 0n);
  return {
    lignes: hts.map((h, i) => [txt(h), txt(exact.arrondi(h * (100000n + exact.unites(retenues[i].taux, 3)), 100000n))]),
    totaux: [txt(ht), txt(totalTva), txt(ht + totalTva)],
    ventilation: tranches.map((g) => [tauxTexte(g.taux), txt(g.ht), txt(g.tva), txt(g.ht + g.tva)]),
    ecritures: [
      ['CLIENT', '411000', txt(ht + totalTva), '0.00'],
      ['VENTE_PRESTATION', '706000', '0.00', txt(ht)],
      ...tranches.filter((g) => g.tva > 0n).map((g) => [`TVA:${Number(g.taux)}`, COMPTES_TVA[Number(g.taux)], '0.00', txt(g.tva)]),
    ],
  };
}
// Écritures d'un avoir : débit et crédit de l'origine inversés.
const inverser = (ecritures) => ecritures.map(([cle, compte, debit, credit]) => [cle, compte, credit, debit]);
const l = (q, pu, taux, extra = {}) => ({ q, pu, taux, ...extra });

// --- Exemples du § 6 (recalculés en décimal exact par l'avis, § 7, et par le contrôle), attendus écrits en dur ---
// `cas` : « A » ou « BTP » (libellés de test) ; `unite` : unité de la série « avec » (par défaut, une unité dont la
// correspondance existe).
const EXEMPLES = [
  // X1 : 3 × 45,00 € à 20 % ; 1 × 1 200,00 € à 0 % (cas A). HT 1 335,00 € ; TVA 20 % : 27,00 € ; TVA 0 % : 0,00 € ; TTC
  // 1 362,00 €. Écarte : la ligne qui porte un cas sortie de la base (HT 135,00 €, TTC 162,00 €) ; le taux de 20 % appliqué à
  // toute la pièce (TVA 267,00 €, la ligne du cas traitée en S).
  { nom: 'X1', lignes: [l('3', '45.00', '20'), l('1', '1200.00', '0', { cas: 'A' })], attendu: {
    lignes: [['135.00', '162.00'], ['1200.00', '1200.00']], totaux: ['1335.00', '27.00', '1362.00'],
    ventilation: [['0.00', '1200.00', '0.00', '1200.00'], ['20.00', '135.00', '27.00', '162.00']],
    ecritures: [['CLIENT', '411000', '1362.00', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '1335.00'], ['TVA:20', '445710', '0.00', '27.00']],
  }, ecarte: [['ligne à cas sortie de la base', { exclureCas: true }], ['toute la pièce à 20 %', { cle: () => '20', tauxUnique: '20' }]] },
  // X2 : 1,5 × 33,33 € à 10 % ; 2 × 0,01 € à 10 %. Lignes 49,995 € arrondi à 50,00 €, et 0,02 € ; HT 50,02 € ; TVA 5,002 €
  // arrondie à 5,00 € ; TTC 55,02 €. Écarte la troncature de la ligne (49,99 € : HT 50,01 €, TTC 55,01 €). L'arrondi au pair
  // (50,00 €) et la TVA par ligne (5,00 €) donnent ici le même résultat : X2 ne les départage pas (L1 et L6 le font).
  { nom: 'X2', lignes: [l('1.5', '33.33', '10'), l('2', '0.01', '10')], attendu: {
    lignes: [['50.00', '55.00'], ['0.02', '0.02']], totaux: ['50.02', '5.00', '55.02'], ventilation: [['10.00', '50.02', '5.00', '55.02']],
    ecritures: [['CLIENT', '411000', '55.02', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '50.02'], ['TVA:10', '445711', '0.00', '5.00']],
  }, ecarte: [['troncature de la ligne', { ligne: exact.tronque }]] },
  // L1 : 0,5 × 0,01 € à 20 %. Ligne 0,005 € arrondie à 0,01 € ; TVA 0,002 € arrondie à 0,00 € ; TTC 0,01 €. Écarte l'arrondi
  // au pair et la troncature de la ligne (0,00 € tous deux : la pièce serait à 0,00 €).
  { nom: 'L1', lignes: [l('0.5', '0.01', '20')], attendu: {
    lignes: [['0.01', '0.01']], totaux: ['0.01', '0.00', '0.01'], ventilation: [['20.00', '0.01', '0.00', '0.01']],
    ecritures: [['CLIENT', '411000', '0.01', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '0.01']],
  }, ecarte: [['arrondi au pair de la ligne', { ligne: exact.auPair }], ['troncature de la ligne', { ligne: exact.tronque }]] },
  // L2 : 1 × 10,10 € à 5,5 %. TVA 0,5555 € arrondie à 0,56 € ; TTC 10,66 €. Écarte la troncature de la TVA (0,55 €, TTC
  // 10,65 €).
  { nom: 'L2', lignes: [l('1', '10.10', '5.5')], attendu: {
    lignes: [['10.10', '10.66']], totaux: ['10.10', '0.56', '10.66'], ventilation: [['5.50', '10.10', '0.56', '10.66']],
    ecritures: [['CLIENT', '411000', '10.66', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '10.10'], ['TVA:5.5', '445712', '0.00', '0.56']],
  }, ecarte: [['troncature de la TVA', { tva: exact.tronque }]] },
  // L3 : 1,5 × 24,69 € à 20 % ; 1 × 250,00 € à 0 % (AE-BTP) ; 2 × 19,99 € à 10 %. HT 327,02 € ; TVA 11,41 € (7,41 € + 4,00 €) ;
  // TTC 338,43 €. Écarte la troncature de la ligne (37,035 € → 37,03 € : HT 327,01 €) et celle de la TVA (7,40 € + 3,99 € =
  // 11,39 €) ; la ligne à cas sortie de la base (HT 77,02 €).
  { nom: 'L3', lignes: [l('1.5', '24.69', '20'), l('1', '250.00', '0', { cas: 'BTP' }), l('2', '19.99', '10')], attendu: {
    lignes: [['37.04', '44.45'], ['250.00', '250.00'], ['39.98', '43.98']], totaux: ['327.02', '11.41', '338.43'],
    ventilation: [['0.00', '250.00', '0.00', '250.00'], ['10.00', '39.98', '4.00', '43.98'], ['20.00', '37.04', '7.41', '44.45']],
    ecritures: [['CLIENT', '411000', '338.43', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '327.02'], ['TVA:10', '445711', '0.00', '4.00'], ['TVA:20', '445710', '0.00', '7.41']],
  }, ecarte: [['troncature de la ligne', { ligne: exact.tronque }], ['troncature de la TVA', { tva: exact.tronque }], ['ligne à cas sortie de la base', { exclureCas: true }]] },
  // L4 : 1 × 100,00 € à 0 % (AE-BTP) ; 1 × 80,00 € à 0 % sans cas. HT 180,00 € ; TVA 0,00 € ; TTC 180,00 €. Série « avec »
  // refusée à la création depuis le correctif FE-2b Q2 A (`melee` : lignes à 0 % avec et sans cas) ; la série « sans » et le
  // brouillon corrigé (critère 3 du correctif) gardent ces attendus. Écarte une ventilation par catégorie (deux lignes de
  // ventilation à 0 %, 100,00 € et 80,00 €) et la ligne à cas sortie de la base (HT 80,00 €).
  { nom: 'L4', melee: true, lignes: [l('1', '100.00', '0', { cas: 'BTP' }), l('1', '80.00', '0')], attendu: {
    lignes: [['100.00', '100.00'], ['80.00', '80.00']], totaux: ['180.00', '0.00', '180.00'], ventilation: [['0.00', '180.00', '0.00', '180.00']],
    ecritures: [['CLIENT', '411000', '180.00', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '180.00']],
  }, ecarte: [['ventilation par catégorie', { cle: (x) => `${x.taux}|${x.cas ?? ''}` }], ['ligne à cas sortie de la base', { exclureCas: true }]] },
  // L5 : 1 × 80,00 € à 0 %. HT 80,00 € ; TTC 80,00 €. Avant FE-2d-1, sa série « avec » restait sans cas (aucune mention,
  // condition NC-1/2) ; depuis FE-2d-1, une ligne à 0 % sans cas ne s'émet plus : la série « sans » est refusée à l'émission et
  // la série « avec » porte le cas A, aux mêmes montants.
  { nom: 'L5', lignes: [l('1', '80.00', '0', { cas: 'A' })], attendu: {
    lignes: [['80.00', '80.00']], totaux: ['80.00', '0.00', '80.00'], ventilation: [['0.00', '80.00', '0.00', '80.00']],
    ecritures: [['CLIENT', '411000', '80.00', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '80.00']],
  }, ecarte: [] },
  // L6, ajouté par le rédacteur des tests (hors des exemples du cadrage) : trois lignes de 1 × 0,03 € à 20 %, d'unités « h »,
  // « jour » et sans unité dans la série « avec ». HT 0,09 € ; TVA 0,018 € arrondie à 0,02 € ; TTC 0,11 €. Écarte une
  // ventilation groupée par unité (0,006 € → 0,01 € par groupe : TVA 0,03 €) et la TVA par ligne (0,03 €) : une clé de
  // regroupement qui lirait la nouvelle colonne changerait le montant.
  { nom: 'L6', lignes: [l('1', '0.03', '20', { unite: 'h' }), l('1', '0.03', '20', { unite: 'jour' }), l('1', '0.03', '20', { unite: null })], attendu: {
    lignes: [['0.03', '0.04'], ['0.03', '0.04'], ['0.03', '0.04']], totaux: ['0.09', '0.02', '0.11'], ventilation: [['20.00', '0.09', '0.02', '0.11']],
    ecritures: [['CLIENT', '411000', '0.11', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '0.09'], ['TVA:20', '445710', '0.00', '0.02']],
  }, ecarte: [['ventilation groupée par unité', { cle: (x) => `${x.taux}|${x.unite ?? ''}` }], ['TVA par ligne', { cle: (_x, i) => i }]] },
];
const exemple = (nom) => EXEMPLES.find((e) => e.nom === nom);
// X4 : avoir partiel de X1, 1 × 200,00 € à 0 %. HT 200,00 € ; TVA 0,00 € ; TTC 200,00 € ; plafond restant à 0 % : 1 000,00 € ;
// plafond à 20 % inchangé (135,00 €) ; la ligne reprend le cas A. Écarte un plafond global seul (un second avoir de
// 1 000,01 € à 0 % passerait : 200,00 + 1 000,01 = 1 200,01 € ≤ 1 335,00 € HT de la facture).
const X4 = { lignes: [l('1', '200.00', '0')], attendu: {
  lignes: [['200.00', '200.00']], totaux: ['200.00', '0.00', '200.00'], ventilation: [['0.00', '200.00', '0.00', '200.00']],
  ecritures: [['CLIENT', '411000', '0.00', '200.00'], ['VENTE_PRESTATION', '706000', '200.00', '0.00']],
}, plafond0: '1000.00', plafond20: '135.00' };
const REFUS_PLAFOND = (taux) => `Cet avoir dépasse le plafond restant pour la TVA à ${taux} % de la facture d’origine.`;
// Avoirs partiels des plafonds restants de X1 (après X4) : 1 × 1 000,00 € à 0 %, puis 1 × 135,00 € à 20 % (TVA 27,00 €).
// Écrits en dur depuis FE-2d-1, faute de série « sans » à comparer ; recalculés par le témoin exact. Montants ronds : ils ne
// départagent aucune lecture d'arrondi ; ils prouvent l'admission au plafond exact, dont les lectures écartées (plafond global
// seul ; dépassement d'un centime admis) le sont par les refus à 1 000,01 € et 135,01 € du même test.
const RESTE0 = { lignes: [l('1', '1000.00', '0')], attendu: {
  lignes: [['1000.00', '1000.00']], totaux: ['1000.00', '0.00', '1000.00'], ventilation: [['0.00', '1000.00', '0.00', '1000.00']],
  ecritures: [['CLIENT', '411000', '0.00', '1000.00'], ['VENTE_PRESTATION', '706000', '1000.00', '0.00']],
} };
const RESTE20 = { lignes: [l('1', '135.00', '20')], attendu: {
  lignes: [['135.00', '162.00']], totaux: ['135.00', '27.00', '162.00'], ventilation: [['20.00', '135.00', '27.00', '162.00']],
  ecritures: [['CLIENT', '411000', '0.00', '162.00'], ['VENTE_PRESTATION', '706000', '135.00', '0.00'], ['TVA:20', '445710', '27.00', '0.00']],
} };
// Exemple qui a une ligne à 0 % : sa série « sans » est refusée à l'émission depuis FE-2d-1.
const aUneLigneAZero = (ex) => ex.lignes.some((x) => exact.unites(x.taux, 2) === 0n);

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe2b_montants');
    const o = outilsFe2b(b);
    const cas = {};
    let uniteEssai;

    // Lignes saisies d'un exemple : série « sans » (corps d'avant le lot) ou « avec » (unité et cas).
    const lignesDe = (ex, avec, prefixe = ex.nom) => ex.lignes.map((x, i) => ligneSaisie({
      designation: `TEST ${prefixe} ligne ${i + 1}`, quantite: x.q, prixUnitaireHt: x.pu, tauxTva: x.taux,
      ...(avec ? { unite: x.unite === undefined ? uniteEssai : x.unite, ...(x.cas ? { casTvaZeroId: cas[x.cas].id } : {}) } : {}),
    }));
    // Montants relus en base, en texte.
    const montants = async (id, { ecritures = true } = {}) => ({
      lignes: (await o.lignes(id)).map((x) => [x.totalHt, x.totalTtc]),
      totaux: Object.values((await b.sql.query('SELECT "totalHt"::text, "totalTva"::text, "totalTtc"::text FROM "Facture" WHERE "id" = $1', [id])).rows[0]),
      ventilation: (await b.ventilation(id)).map((v) => [v.tauxTva, v.totalHt, v.totalTva, v.totalTtc]),
      ...(ecritures ? { ecritures: (await b.sql.query('SELECT "cle", "compteNum", "debit"::text, "credit"::text FROM "EcritureFacture" WHERE "factureId" = $1 ORDER BY "ordre"', [id])).rows.map((e) => [e.cle, e.compteNum, e.debit, e.credit]) } : {}),
    });
    const sansEcritures = ({ ecritures: _e, ...reste }) => reste;
    // Une pièce émise de l'exemple, dans une série ; ses montants au brouillon puis émise.
    const emettreExemple = async (ex, avec) => {
      const f = await o.brouillon(lignesDe(ex, avec));
      const brouillon = await montants(f.id, { ecritures: false });
      await b.emise(f.id);
      return { id: f.id, brouillon, emise: await montants(f.id) };
    };
    // FE-2d-1 : émission d'un brouillon dont une ligne à 0 % n'a pas de cas refusée (409, message exact, rien d'écrit :
    // empreinte de toute la base, donc ni numéro, ni écriture comptable, ni copie) ; la séquence et le statut sont relus après
    // coup, et les montants du brouillon restent ceux d'avant le refus.
    const emissionSansCasRefusee = async (id, quoi) => {
      const annee = o.annee();
      const sequence = await b.sequence(annee);
      const avant = await montants(id, { ecritures: false });
      await b.refuse(() => b.emettre(id), 409, MESSAGES.sansCas, `${quoi} : émission sans cas`);
      assert.equal(await b.sequence(annee), sequence, `${quoi} : aucun numéro consommé`);
      const piece = await b.facture(id);
      assert.deepEqual([piece.statut, piece.numero], ['BROUILLON', null], `${quoi} : le brouillon reste brouillon`);
      assert.deepEqual(await montants(id, { ecritures: false }), avant, `${quoi} : montants du brouillon inchangés par le refus`);
      assert.deepEqual(await montants(id), { ...avant, ecritures: [] }, `${quoi} : aucune écriture comptable`);
    };
    // Série « sans » d'un exemple : brouillon, puis émission (exemple sans ligne à 0 %) ou refus sans cas (FE-2d-1).
    const serieSans = async (ex) => {
      const f = await o.brouillon(lignesDe(ex, false));
      const brouillon = await montants(f.id, { ecritures: false });
      if (aUneLigneAZero(ex)) {
        await emissionSansCasRefusee(f.id, `${ex.nom} sans`);
        return { id: f.id, brouillon, emise: null };
      }
      await b.emise(f.id);
      return { id: f.id, brouillon, emise: await montants(f.id) };
    };

    before(async () => {
      // TVA à 5,5 % (L2) : compte et règle, comme le banc le fait pour 20 % et 10 %.
      const compte = await b.ok(b.appeler('post', '/comptabilite/comptes', { code: '445712', libelle: 'TEST TVA 5,5 FE-2b-1', nature: 'TVA' }), 201);
      await b.ok(b.appeler('put', '/comptabilite/tva/5.5', { compteId: compte.id, motif: 'TEST paramétrage comptable du lot FE-2b-1' }));
    });

    // C1 : à l'installation, les deux listes sont vides (aucune valeur par défaut, § 5). FE-2d-1 (cadrage v2, § 2.1 ; § 3 :
    // « avec (b), aucune facture à 0 % ne s'émet tant que les cas ne sont pas saisis ») : une facture sans unité ni cas dont une
    // ligne est à 0 % (X1) garde au brouillon les montants d'avant le lot, mais son émission est refusée (409, aucun numéro ni
    // écriture) ; une facture sans ligne à 0 % (X2) s'émet sans unité ni cas, aux montants d'avant le lot (critère 3), même sans
    // aucun cas saisi. Premier test du fichier, sur une base neuve.
    test('C1 : à l’installation, listes vides ; X1 sans unité ni cas garde ses montants au brouillon et son émission est refusée sans cas (409) ; X2, sans ligne à 0 %, s’émet aux montants d’avant le lot (FE-2d-1, critère 3)', async () => {
      assert.equal(await o.nombreDeCas(), 0);
      assert.deepEqual(await o.correspondancesEnBase(), []);
      for (const code of ADMINISTRATION) {
        assert.deepEqual(await b.ok(b.appeler('get', ROUTES_FE2B.cas, undefined, b.par(code))), [], `${code} : cas`);
        assert.deepEqual(await b.ok(b.appeler('get', ROUTES_FE2B.correspondances, undefined, b.par(code))), [], `${code} : correspondances`);
      }
      const x1 = exemple('X1');
      const sansX1 = await serieSans(x1);
      assert.deepEqual(sansX1.brouillon, sansEcritures(x1.attendu), 'brouillon X1');
      assert.equal(sansX1.emise, null, 'X1 sans cas : émission refusée');
      for (const ligne of await o.lignes(sansX1.id)) assert.deepEqual([ligne.unite, ligne.casTvaZeroId, ligne.uniteCode, ligne.tvaCategorie], [null, null, null, null]);
      const x2 = exemple('X2');
      const { brouillon, emise, id } = await emettreExemple(x2, false);
      assert.deepEqual(brouillon, sansEcritures(x2.attendu), 'brouillon X2');
      assert.deepEqual(emise, x2.attendu, 'X2 émise');
      for (const ligne of await o.lignes(id)) assert.deepEqual([ligne.unite, ligne.casTvaZeroId, ligne.uniteCode, ligne.tvaCategorie], [null, null, null, null]);
      // Préparation des séries suivantes : deux cas d'essai et une unité dont la correspondance existe.
      cas.A = await o.creerCas('AE');
      cas.BTP = await o.creerCas('AE');
      uniteEssai = o.unite('heure');
      await o.creerCorrespondance(uniteEssai, 'HUR');
      await o.creerCorrespondance('h', 'HUR');
      await o.creerCorrespondance('jour', 'DAY');
    });

    // Témoin : chaque attendu écrit en dur est retrouvé en décimal exact (BigInt), et chaque lecture écartée, calculée de même,
    // en diffère. Sans ce test, un attendu faux et un code faux pourraient s'accorder.
    test('témoin exact : chaque attendu est retrouvé en décimal exact, et chaque lecture écartée donne un autre résultat', () => {
      for (const ex of EXEMPLES) {
        assert.deepEqual(calculer(ex.lignes), ex.attendu, `${ex.nom} : témoin exact`);
        for (const [lecture, options] of ex.ecarte) {
          const { tauxUnique, ...reste } = options;
          const lignes = tauxUnique ? ex.lignes.map((x) => ({ ...x, taux: tauxUnique })) : ex.lignes;
          const autre = calculer(lignes, reste);
          assert.notDeepEqual(sansEcritures(autre), sansEcritures(ex.attendu), `${ex.nom} : la lecture « ${lecture} » doit donner un autre résultat`);
        }
      }
      // Montants cités dans les commentaires des lectures écartées.
      assert.deepEqual(calculer(exemple('X1').lignes, { exclureCas: true }).totaux, ['135.00', '27.00', '162.00']);
      assert.equal(calculer(exemple('X1').lignes.map((x) => ({ ...x, taux: '20' }))).totaux[1], '267.00');
      assert.deepEqual(calculer(exemple('X2').lignes, { ligne: exact.tronque }).totaux, ['50.01', '5.00', '55.01']);
      assert.deepEqual(calculer(exemple('X2').lignes, { ligne: exact.auPair }).totaux, exemple('X2').attendu.totaux, 'X2 ne départage pas l’arrondi au pair');
      assert.deepEqual(calculer(exemple('L1').lignes, { ligne: exact.auPair }).totaux, ['0.00', '0.00', '0.00']);
      assert.deepEqual(calculer(exemple('L2').lignes, { tva: exact.tronque }).totaux, ['10.10', '0.55', '10.65']);
      assert.deepEqual(calculer(exemple('L3').lignes, { ligne: exact.tronque }).totaux[0], '327.01');
      assert.deepEqual(calculer(exemple('L3').lignes, { tva: exact.tronque }).totaux[1], '11.39');
      assert.deepEqual(calculer(exemple('L4').lignes, { cle: (x) => `${x.taux}|${x.cas ?? ''}` }).ventilation, [['0.00', '100.00', '0.00', '100.00'], ['0.00', '80.00', '0.00', '80.00']]);
      assert.deepEqual(calculer(exemple('L6').lignes, { cle: (x) => `${x.taux}|${x.unite ?? ''}` }).totaux, ['0.09', '0.03', '0.12']);
      // X4 : avoir et plafonds restants par taux ; plafond global écarté.
      const x4 = calculer(X4.lignes);
      assert.deepEqual({ ...sansEcritures(x4), ecritures: inverser(x4.ecritures) }, X4.attendu, 'X4 : témoin exact');
      const x1 = calculer(exemple('X1').lignes);
      const base = (v, taux) => exact.unites(v.find(([t]) => t === taux)[1], 2);
      assert.equal(txt(base(x1.ventilation, '0.00') - base(x4.ventilation, '0.00')), X4.plafond0);
      assert.equal(txt(base(x1.ventilation, '20.00')), X4.plafond20);
      assert.ok(exact.unites('200.00', 2) + exact.unites('1000.01', 2) <= exact.unites(x1.totaux[0], 2), 'plafond global seul : 1 000,01 € passerait');
      // FE-2d-1 : avoirs des plafonds restants, écrits en dur faute de série « sans ».
      for (const [nom, reste] of [['RESTE0', RESTE0], ['RESTE20', RESTE20]]) {
        const r = calculer(reste.lignes);
        assert.deepEqual({ ...sansEcritures(r), ecritures: inverser(r.ecritures) }, reste.attendu, `${nom} : témoin exact`);
      }
      assert.equal(RESTE0.lignes[0].pu, X4.plafond0);
      assert.equal(RESTE20.lignes[0].pu, X4.plafond20);
    });

    // C12 : factures saisies. Chaque exemple est saisi deux fois, sans puis avec unité et cas ; au brouillon, les deux pièces
    // ont les mêmes lignes, totaux et ventilation, égaux aux attendus du § 6. Émises : un exemple sans ligne à 0 % s'émet dans
    // les deux séries, aux mêmes montants et écritures, ceux de l'attendu ; un exemple qui a une ligne à 0 % voit sa série
    // « sans » refusée à l'émission (FE-2d-1 : 409, message exact, aucun numéro ni écriture) et sa série « avec » émise aux
    // montants et écritures de l'attendu. La série « avec » porte bien ses copies (sinon l'invariance ne prouverait rien).
    // Correctif FE-2b Q2 A : la série « avec » de L4 (lignes à 0 % avec et sans cas) est refusée à la création (400, message
    // exact, rien d'écrit) ; sa série « sans » garde ses attendus au brouillon, et le test qui suit l'émet aux attendus de L4.
    test('factures saisies X1, X2, L1 à L6 : mêmes lignes, totaux et ventilation au brouillon sans puis avec unité et cas ; émises aux attendus, série « sans » à 0 % refusée sans cas (409) ; L4 « avec », mêlée, refusée (400) (C12, FE-2b Q2 A, FE-2d-1)', async () => {
      for (const ex of EXEMPLES) {
        const sans = await serieSans(ex);
        assert.deepEqual(sans.brouillon, sansEcritures(ex.attendu), `${ex.nom} sans : brouillon`);
        if (aUneLigneAZero(ex)) assert.equal(sans.emise, null, `${ex.nom} sans : émission refusée sans cas`);
        else assert.deepEqual(sans.emise, ex.attendu, `${ex.nom} sans : émise`);
        for (const ligne of await o.lignes(sans.id)) assert.deepEqual([ligne.unite, ligne.uniteCode, ligne.casTvaZeroId, ligne.tvaCategorie], [null, null, null, null], `${ex.nom} : série « sans »`);
        if (ex.melee) {
          await b.refuse(() => o.creerBrouillon(lignesDe(ex, true)), 400, MESSAGES.melangeCas, `${ex.nom} avec : lignes à 0 % avec et sans cas`);
          continue;
        }
        const avec = await emettreExemple(ex, true);
        assert.deepEqual(avec.brouillon, sans.brouillon, `${ex.nom} : brouillon identique avec unité et cas`);
        assert.deepEqual(avec.emise, ex.attendu, `${ex.nom} avec : émise aux attendus`);
        if (sans.emise) assert.deepEqual(avec.emise, sans.emise, `${ex.nom} : émise identique avec unité et cas`);
        const lignesAvec = await o.lignes(avec.id);
        const codeAttendu = { [uniteEssai]: 'HUR', h: 'HUR', jour: 'DAY' };
        ex.lignes.forEach((x, i) => {
          const unite = x.unite === undefined ? uniteEssai : x.unite;
          assert.deepEqual([lignesAvec[i].unite, lignesAvec[i].uniteCode, lignesAvec[i].casTvaZeroId, lignesAvec[i].tvaCategorie],
            [unite, unite === null ? null : codeAttendu[unite], x.cas ? cas[x.cas].id : null, x.cas ? 'AE' : null], `${ex.nom} ligne ${i + 1} : unité, code et cas de la série « avec »`);
        });
      }
      assert.ok(EXEMPLES.filter((ex) => ex.melee).map((ex) => ex.nom).join() === 'L4', 'seule L4 mêle des lignes à 0 % avec et sans cas');
      // Les deux sortes d'exemples sont représentées : la règle de FE-2d-1 départage bien les séries.
      assert.deepEqual(EXEMPLES.filter(aUneLigneAZero).map((ex) => ex.nom), ['X1', 'L3', 'L4', 'L5']);
      assert.deepEqual(EXEMPLES.filter((ex) => !aUneLigneAZero(ex)).map((ex) => ex.nom), ['X2', 'L1', 'L2', 'L6']);
    });

    // Correctif FE-2b Q2 A, critère 3 (cadrage v2 du 13-12-2026, § 4) : L4 saisi sans cas, mêlé par le PATCH de sa ligne 1
    // (cas BTP, admis : MQ-3). Montants du brouillon inchangés (attendus de L4) ; émission refusée (409, message exact), sans
    // numéro consommé ni écriture comptable (empreinte de toute la base) ; corrigé, le cas posé sur sa ligne 2 aussi, il s'émet
    // au numéro suivant avec les attendus écrits en dur de L4 (lignes, totaux, ventilation, écritures), égaux à ceux de son
    // brouillon. Le cas retiré de sa ligne 1 (correction admise par le correctif), FE-2d-1 refuse l'émission sans cas (409,
    // aucun numéro ni écriture), montants du brouillon toujours ceux de L4 ; le cas posé sur ses deux lignes, il s'émet au
    // numéro suivant aux attendus de L4. Lectures écartées, comme pour L4 : une ventilation par catégorie après le PATCH (deux
    // lignes à 0 % de 100,00 € et 80,00 € au lieu d'une de 180,00 €) ; la ligne à cas sortie de la base (HT 80,00 €,
    // écritures de 80,00 €) ; un montant recalculé par la correction (le PATCH ne touche que l'unité et le cas).
    test('L4 mêlé par le PATCH : émission refusée (409, message exact) sans numéro ni écriture ; corrigé (cas sur chaque ligne à 0 %), émis au numéro suivant aux montants écrits en dur de L4 ; cas retiré de toutes : refusé sans cas, puis corrigé et émis de même (FE-2b Q2 A, critère 3 ; FE-2d-1)', async () => {
      const l4 = exemple('L4');
      const annee = o.annee();
      for (const correction of ['cas posé sur chaque ligne à 0 %', 'cas retiré de toutes les lignes']) {
        const f = await o.brouillon(lignesDe(l4, false, `L4 ${correction}`));
        const [l1, l2] = await o.lignes(f.id);
        await b.ok(o.patch(f.id, l1.id, { casTvaZeroId: cas.BTP.id }));
        assert.deepEqual(await montants(f.id, { ecritures: false }), sansEcritures(l4.attendu), `${correction} : brouillon mêlé aux montants de L4`);
        const sequence = await b.sequence(annee);
        await b.refuse(() => b.emettre(f.id), 409, MESSAGES.melangeCas, `${correction} : émission du brouillon mêlé`);
        assert.equal(await b.sequence(annee), sequence, `${correction} : aucun numéro consommé`);
        if (correction === 'cas posé sur chaque ligne à 0 %') await b.ok(o.patch(f.id, l2.id, { casTvaZeroId: cas.BTP.id }));
        else {
          await b.ok(o.patch(f.id, l1.id, { casTvaZeroId: null }));
          await emissionSansCasRefusee(f.id, `${correction}`);
          assert.deepEqual(await montants(f.id, { ecritures: false }), sansEcritures(l4.attendu), `${correction} : brouillon sans cas aux montants de L4`);
          await b.ok(o.patch(f.id, l1.id, { casTvaZeroId: cas.BTP.id }));
          await b.ok(o.patch(f.id, l2.id, { casTvaZeroId: cas.BTP.id }));
        }
        const brouillon = await montants(f.id, { ecritures: false });
        const emise = await b.emise(f.id);
        assert.equal(await b.sequence(annee), sequence + 1, `${correction} : numéro suivant`);
        assert.ok(emise.numero.endsWith(`-${String(sequence + 1).padStart(4, '0')}`), `${correction} : ${emise.numero}`);
        assert.deepEqual(brouillon, sansEcritures(l4.attendu), `${correction} : brouillon corrigé aux montants de L4`);
        assert.deepEqual(await montants(f.id), l4.attendu, `${correction} : émise aux montants écrits en dur de L4`);
        assert.deepEqual((await o.lignes(f.id)).map((x) => [x.casTvaZeroId, x.tvaCategorie]), [[cas.BTP.id, 'AE'], [cas.BTP.id, 'AE']], `${correction} : cas des lignes émises`);
      }
    });

    // X3 : 1 × 100,00 € à 0 % (cas A) ; 1 × 50,00 € à 0 % (cas B) : refusé à la création (400), aucun montant calculé (FE-2b Q1 A).
    // Le refus à l'émission (409) est éprouvé par lignes-unite-cas-tva-zero.test.mjs.
    test('X3 : deux cas sur une facture refusés à la création (400), sans écriture ni montant (FE-2b Q1 A)', async () => {
      await o.refus(() => o.creerBrouillon([
        ligneSaisie({ designation: 'TEST X3 ligne 1', quantite: '1', prixUnitaireHt: '100.00', tauxTva: '0', casTvaZeroId: cas.A.id }),
        ligneSaisie({ designation: 'TEST X3 ligne 2', quantite: '1', prixUnitaireHt: '50.00', tauxTva: '0', casTvaZeroId: cas.BTP.id }),
      ]), 400, 'X3');
    });

    // C12, facture au temps passé (X1 transposé) : 3 h de main d'œuvre à 45,00 € HT à 20 % (pas et minimum de 15 minutes : 3 h
    // facturées, 135,00 €) et une fourniture de 1 × 1 200,00 € à 0 % ; la série « avec » reçoit, sur son brouillon, le cas A et
    // une unité (PATCH). La main d'œuvre porte dans les deux séries l'unité « heure » de son devis (§ 2.2) ; la correspondance
    // « heure » → HUR n'est créée qu'entre les deux séries, si bien que seule la série « avec » porte un code d'unité. Mêmes
    // montants que X1 dans les deux séries, au brouillon (avant et après le PATCH). FE-2d-1 : la série « sans » (fourniture à
    // 0 % sans cas) est refusée à l'émission (409, aucun numéro ni écriture) ; la série « avec » s'émet aux attendus écrits en
    // dur. Écritures : la fourniture est une vente d'articles (tempsPasse.ts, nature FOURNITURE → ARTICLE), d'où un crédit de
    // 1 200,00 € en 707000 au lieu de 706000.
    test('facture au temps passé (X1) : mêmes montants sans puis avec unité et cas, au brouillon et après le PATCH ; série « sans » refusée sans cas (409), série « avec » émise aux attendus (C12, FE-2d-1)', async () => {
      await o.preparerTempsPasse({ prixHeure: '45', tauxTva: '20' });
      const x1 = exemple('X1');
      const attendu = { ...x1.attendu, ecritures: [['CLIENT', '411000', '1362.00', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '135.00'], ['VENTE_ARTICLE', '707000', '0.00', '1200.00'], ['TVA:20', '445710', '0.00', '27.00']] };
      const serie = async (avec) => {
        const { intervention } = await o.interventionTempsPasse(`X1 ${avec ? 'avec' : 'sans'}`, '3', [{ designation: 'TEST X1 fourniture', nature: 'FOURNITURE', quantite: 1, prixUnitaireHt: 1200, tauxTva: 0, ...(avec ? { unite: uniteEssai } : {}) }]);
        const f = await o.factureTempsPasse(intervention.id);
        const brouillon = await montants(f.id, { ecritures: false });
        if (avec) {
          const zero = (await o.lignes(f.id)).find((x) => x.tauxTva === '0.00');
          await b.ok(o.patch(f.id, zero.id, { unite: uniteEssai, casTvaZeroId: cas.A.id }));
          assert.deepEqual(await montants(f.id, { ecritures: false }), brouillon, 'le PATCH ne change aucun montant');
        } else {
          await emissionSansCasRefusee(f.id, 'temps passé X1 sans');
          return { id: f.id, brouillon, emise: null };
        }
        // Lot RI-2/C (décision de Nelson du 15-12-2026, « Refus toujours actif ») : main d'œuvre (PRESTATION) et fourniture
        // (ARTICLE) mêlées ; la catégorie d'opération est choisie avant l'émission, sans effet sur les montants (relus ensuite).
        await b.ok(b.modifierBrouillon(f.id, { categorieOperation: 'M' }));
        assert.deepEqual(await montants(f.id, { ecritures: false }), brouillon, 'le choix de la catégorie ne change aucun montant');
        await b.emise(f.id);
        return { id: f.id, brouillon, emise: await montants(f.id) };
      };
      const sans = await serie(false);
      await o.creerCorrespondance('heure', 'HUR');
      const avec = await serie(true);
      assert.deepEqual(sans.brouillon, sansEcritures(attendu));
      assert.deepEqual(avec.brouillon, sans.brouillon);
      assert.equal(sans.emise, null, 'série « sans » refusée sans cas');
      assert.deepEqual(avec.emise, attendu);
      assert.deepEqual((await o.lignes(sans.id)).map((x) => [x.quantite, x.unite, x.uniteCode, x.casTvaZeroId, x.tvaCategorie]), [['3.000', 'heure', null, null, null], ['1.000', null, null, null, null]], 'série « sans », restée brouillon');
      assert.deepEqual((await o.lignes(avec.id)).map((x) => [x.quantite, x.unite, x.uniteCode, x.casTvaZeroId, x.tvaCategorie]), [['3.000', 'heure', 'HUR', null, null], ['1.000', uniteEssai, 'HUR', cas.A.id, 'AE']]);
    });

    // C12, facture d'échéance (X1 transposé) : contrat mensuel de deux lignes, 3 × 45,00 € à 20 % et 1 × 1 200,00 € à 0 %,
    // facturé pour janvier 2025 : lignes de 1 × 135,00 € et 1 × 1 200,00 € (« 1 × montant de la période »). La série « avec »
    // reçoit le cas A et une unité sur sa ligne à 0 % (PATCH, garde de K-1b relâché pour les sept colonnes). Mêmes montants que
    // X1 dans les deux séries au brouillon ; FE-2d-1 : la série « sans » est refusée à l'émission (409, aucun numéro, aucune
    // écriture au registre des échéances : empreinte), la série « avec » s'émet aux attendus de X1 (critère 2, échéance).
    test('facture d’échéance (X1) : mêmes montants sans puis avec unité et cas, au brouillon et après le PATCH ; série « sans » refusée sans cas (409), série « avec » émise aux attendus (C12, FE-2d-1)', async () => {
      const x1 = exemple('X1');
      const serie = async (avec) => {
        const contrat = await b.creerContrat({ lignes: [
          b.ligne({ designation: `TEST X1 échéance main d’œuvre ${avec}`, quantite: '3', prixUnitaireHt: '45', tauxTva: '20' }),
          b.ligne({ designation: `TEST X1 échéance forfait ${avec}`, quantite: '1', prixUnitaireHt: '1200', tauxTva: '0' }),
        ] });
        const f = await b.facturer(contrat.id, '2025-01-01');
        const brouillon = await montants(f.id, { ecritures: false });
        if (avec) {
          const zero = (await o.lignes(f.id)).find((x) => x.tauxTva === '0.00');
          await b.ok(o.patch(f.id, zero.id, { unite: uniteEssai, casTvaZeroId: cas.A.id }));
          assert.deepEqual(await montants(f.id, { ecritures: false }), brouillon, 'le PATCH ne change aucun montant');
        } else {
          await emissionSansCasRefusee(f.id, 'échéance X1 sans');
          return { id: f.id, brouillon, emise: null };
        }
        await b.emise(f.id);
        return { id: f.id, brouillon, emise: await montants(f.id) };
      };
      const sans = await serie(false);
      const avec = await serie(true);
      assert.deepEqual(sans.brouillon, sansEcritures(x1.attendu));
      assert.deepEqual(avec.brouillon, sans.brouillon);
      assert.equal(sans.emise, null, 'série « sans » refusée sans cas');
      assert.deepEqual(avec.emise, x1.attendu);
      const zero = (await o.lignes(avec.id)).find((x) => x.tauxTva === '0.00');
      assert.deepEqual([zero.uniteCode, zero.tvaCategorie, zero.quantite, zero.prixUnitaireHt], ['HUR', 'AE', '1.000', '1200.00']);
    });

    // C12, avoir total de X1 : lignes, totaux et ventilation de X1, écritures de X1 débit et crédit inversés, et cas repris.
    // FE-2d-1 : la série « sans » n'a pas d'avoir, son origine étant refusée à l'émission (409, éprouvé ici aussi) ; l'avoir de
    // l'origine « avec » est comparé aux attendus écrits en dur de X1 (témoin exact). Écarte un avoir total qui recalculerait
    // ses montants (aucun ne change) ou perdrait le cas de son origine (critère 6).
    test('avoir total de X1 : origine « sans » refusée sans cas (409) ; avoir de l’origine « avec » aux montants et écritures inversés de X1, cas repris (C12, FE-2d-1)', async () => {
      const x1 = exemple('X1');
      const sans = await serieSans(x1);
      assert.equal(sans.emise, null, 'origine « sans » refusée sans cas');
      const { id } = await emettreExemple(x1, true);
      const { avoir } = await b.ok(b.avoirTotal(id));
      assert.deepEqual(await montants(avoir.id), { ...x1.attendu, ecritures: inverser(x1.attendu.ecritures) }, 'avoir total de l’origine « avec »');
      assert.deepEqual((await o.lignes(avoir.id)).map((x) => [x.casTvaZeroId, x.tvaCategorie]), [[null, null], [cas.A.id, 'AE']], 'cas de l’origine repris');
    });

    // C12 et X4 : sur X1 émise, un avoir partiel de 1 × 200,00 € à 0 % (HT 200,00 €, TVA 0,00 €, TTC 200,00 €) ; puis les
    // plafonds restants par taux : 1 000,01 € à 0 % refusé (409, plafond du taux 0 %), 135,01 € à 20 % refusé (plafond du taux
    // 20 %), 1 000,00 € à 0 % et 135,00 € à 20 % admis. FE-2d-1 : l'origine X1 « sans unité ni cas » ne s'émet plus (aucun
    // avoir possible) ; sur X1 « avec », les avoirs partiels sont saisis sans puis avec unité (deux origines) : mêmes réponses,
    // mêmes montants et mêmes écritures, égaux aux attendus écrits en dur (X4, RESTE0, RESTE20, témoin exact) ; la ligne à 0 %
    // de l'avoir reprend le cas A dans les deux. Écarte un plafond global seul et des plafonds qui dépendraient de l'unité.
    test('X4 et plafonds : avoir partiel de 200,00 € à 0 %, plafonds restants de 1 000,00 € à 0 % et 135,00 € à 20 %, identiques sans et avec unité sur l’avoir, aux attendus écrits en dur (C12, FE-2d-1)', async () => {
      const x1 = exemple('X1');
      const series = [];
      for (const uniteSurAvoir of [false, true]) {
        const { id } = await emettreExemple(x1, true);
        const ligneAvoir = (q, pu, taux) => ligneSaisie({ designation: `TEST X4 avoir ${taux} %`, quantite: q, prixUnitaireHt: pu, tauxTva: taux, ...(uniteSurAvoir ? { unite: uniteEssai } : {}) });
        const avoir = await b.ok(o.avoirPartiel(id, X4.lignes.map((x) => ligneAvoir(x.q, x.pu, x.taux))), 201);
        const x4 = await montants(avoir.id);
        await b.refuse(() => o.avoirPartiel(id, [ligneAvoir('1', '1000.01', '0')]), 409, REFUS_PLAFOND('0'), 'plafond à 0 % dépassé d’un centime');
        await b.refuse(() => o.avoirPartiel(id, [ligneAvoir('1', '135.01', '20')]), 409, REFUS_PLAFOND('20'), 'plafond à 20 % dépassé d’un centime');
        const reste0 = await b.ok(o.avoirPartiel(id, [ligneAvoir('1', X4.plafond0, '0')]), 201);
        const reste20 = await b.ok(o.avoirPartiel(id, [ligneAvoir('1', X4.plafond20, '20')]), 201);
        series.push({ x4, reste0: await montants(reste0.id), reste20: await montants(reste20.id), lignes: await o.lignes(avoir.id) });
      }
      assert.deepEqual(series[0].x4, X4.attendu, 'X4, avoir sans unité');
      assert.deepEqual(series[1].x4, series[0].x4, 'X4 identique avec unité');
      assert.deepEqual(series[0].reste0, RESTE0.attendu, 'reste à 0 %');
      assert.deepEqual(series[0].reste20, RESTE20.attendu, 'reste à 20 % : TVA 27,00 €');
      assert.deepEqual(series[1].reste0, series[0].reste0);
      assert.deepEqual(series[1].reste20, series[0].reste20);
      for (const [i, serie] of series.entries()) assert.deepEqual([serie.lignes[0].casTvaZeroId, serie.lignes[0].unite], [cas.A.id, i ? uniteEssai : null], 'la ligne de l’avoir reprend le cas A');
    });
  });
}
