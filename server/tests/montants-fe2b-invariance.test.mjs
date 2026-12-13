// Sous-lot FE-2b-1 (serveur) : invariance des montants (cadrage FE-2b v3 du 13-12-2026, § 6 « Règles de calcul et de
// montants », exemples X1 à X4 et L1 à L5, « Test d'invariance » ; critères C1 et C12 du § 10.1 ; fichier prévu au § 10.2,
// « montants-fe2b-invariance.test.mjs », pour l'auditeur-montants).
//
// Décisions appliquées : Q7 B (un total par taux) et Q8 A (« non dans FE-2, qui ne change aucun montant »), réponses de
// Nelson du 06-12-2026, lecture retenue, à confirmer ; avis de l'expert-comptable du 13-12-2026, § 1 : « aucun montant ne
// change, et aucun montant n'est faux ». Option appliquée faute de réponse (consigne de Claude Code) : FE-2b Q1 A (X3
// refusé). FE-2b Q2 : réponse A de Nelson du 13-12-2026 (« Q2:A ») ; depuis le correctif FE-2b Q2 A (cadrage v2 du
// 13-12-2026, § 5), L4 « avec » (lignes à 0 % avec et sans cas) est refusé à la création (400, message exact) ; L4 garde son
// témoin exact et sa série « sans », et le critère 3 du correctif (L4 mêlé par le PATCH, émission refusée, puis corrigé et
// émis aux attendus de L4) a son test. « Cas A » et « AE-BTP » sont des libellés de test, non des valeurs fiscales (§ 6).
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
  // L5 : 1 × 80,00 € à 0 % sans cas. HT 80,00 € ; TTC 80,00 € ; aucune mention (condition NC-1/2).
  { nom: 'L5', lignes: [l('1', '80.00', '0')], attendu: {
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

    before(async () => {
      // TVA à 5,5 % (L2) : compte et règle, comme le banc le fait pour 20 % et 10 %.
      const compte = await b.ok(b.appeler('post', '/comptabilite/comptes', { code: '445712', libelle: 'TEST TVA 5,5 FE-2b-1', nature: 'TVA' }), 201);
      await b.ok(b.appeler('put', '/comptabilite/tva/5.5', { compteId: compte.id, motif: 'TEST paramétrage comptable du lot FE-2b-1' }));
    });

    // C1 : à l'installation, les deux listes sont vides (aucune valeur par défaut, § 5) ; une facture s'émet sans unité ni cas,
    // avec les montants d'avant le lot (X1, attendus écrits en dur). Premier test du fichier, sur une base neuve.
    test('C1 : à l’installation, listes vides ; une facture sans unité ni cas s’émet avec les montants d’avant le lot (X1)', async () => {
      assert.equal(await o.nombreDeCas(), 0);
      assert.deepEqual(await o.correspondancesEnBase(), []);
      for (const code of ADMINISTRATION) {
        assert.deepEqual(await b.ok(b.appeler('get', ROUTES_FE2B.cas, undefined, b.par(code))), [], `${code} : cas`);
        assert.deepEqual(await b.ok(b.appeler('get', ROUTES_FE2B.correspondances, undefined, b.par(code))), [], `${code} : correspondances`);
      }
      const x1 = exemple('X1');
      const { brouillon, emise, id } = await emettreExemple(x1, false);
      assert.deepEqual(brouillon, sansEcritures(x1.attendu), 'brouillon X1');
      assert.deepEqual(emise, x1.attendu, 'X1 émise');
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
    });

    // C12 : factures saisies. Chaque exemple est émis deux fois, sans puis avec unité et cas ; au brouillon comme émis, les deux
    // pièces ont les mêmes lignes, totaux, ventilation et écritures, égaux aux attendus du § 6. La série « avec » porte bien ses
    // copies (sinon l'invariance ne prouverait rien). Correctif FE-2b Q2 A : la série « avec » de L4 (lignes à 0 % avec et sans
    // cas) est refusée à la création (400, message exact, rien d'écrit) ; sa série « sans » garde ses attendus.
    test('factures saisies X1, X2, L1 à L6 : mêmes lignes, totaux, ventilation et écritures, au brouillon et émises, sans puis avec unité et cas ; L4 « avec », mêlée, refusée (400) (C12, FE-2b Q2 A)', async () => {
      for (const ex of EXEMPLES) {
        const sans = await emettreExemple(ex, false);
        assert.deepEqual(sans.brouillon, sansEcritures(ex.attendu), `${ex.nom} sans : brouillon`);
        assert.deepEqual(sans.emise, ex.attendu, `${ex.nom} sans : émise`);
        for (const ligne of await o.lignes(sans.id)) assert.deepEqual([ligne.unite, ligne.uniteCode, ligne.casTvaZeroId, ligne.tvaCategorie], [null, null, null, null], `${ex.nom} : série « sans »`);
        if (ex.melee) {
          await b.refuse(() => o.creerBrouillon(lignesDe(ex, true)), 400, MESSAGES.melangeCas, `${ex.nom} avec : lignes à 0 % avec et sans cas`);
          continue;
        }
        const avec = await emettreExemple(ex, true);
        assert.deepEqual(avec.brouillon, sans.brouillon, `${ex.nom} : brouillon identique avec unité et cas`);
        assert.deepEqual(avec.emise, sans.emise, `${ex.nom} : émise identique avec unité et cas`);
        const lignesAvec = await o.lignes(avec.id);
        const codeAttendu = { [uniteEssai]: 'HUR', h: 'HUR', jour: 'DAY' };
        ex.lignes.forEach((x, i) => {
          const unite = x.unite === undefined ? uniteEssai : x.unite;
          assert.deepEqual([lignesAvec[i].unite, lignesAvec[i].uniteCode, lignesAvec[i].casTvaZeroId, lignesAvec[i].tvaCategorie],
            [unite, unite === null ? null : codeAttendu[unite], x.cas ? cas[x.cas].id : null, x.cas ? 'AE' : null], `${ex.nom} ligne ${i + 1} : unité, code et cas de la série « avec »`);
        });
      }
      assert.ok(EXEMPLES.filter((ex) => ex.melee).map((ex) => ex.nom).join() === 'L4', 'seule L4 mêle des lignes à 0 % avec et sans cas');
    });

    // Correctif FE-2b Q2 A, critère 3 (cadrage v2 du 13-12-2026, § 4) : L4 saisi sans cas, mêlé par le PATCH de sa ligne 1
    // (cas BTP, admis : MQ-3). Montants du brouillon inchangés (attendus de L4) ; émission refusée (409, message exact), sans
    // numéro consommé ni écriture comptable (empreinte de toute la base) ; corrigé, le cas posé sur sa ligne 2 aussi, ou retiré
    // de sa ligne 1, il s'émet au numéro suivant avec les attendus écrits en dur de L4 (lignes, totaux, ventilation,
    // écritures), égaux à ceux de son brouillon. Lectures écartées, comme pour L4 : une ventilation par catégorie après le PATCH
    // (deux lignes à 0 % de 100,00 € et 80,00 € au lieu d'une de 180,00 €) ; la ligne à cas sortie de la base (HT 80,00 €,
    // écritures de 80,00 €) ; un montant recalculé par la correction (le PATCH ne touche que l'unité et le cas).
    test('L4 mêlé par le PATCH : émission refusée (409, message exact) sans numéro ni écriture ; corrigé (cas sur chaque ligne à 0 %, ou retiré de toutes), émis au numéro suivant aux montants écrits en dur de L4 (FE-2b Q2 A, critère 3)', async () => {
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
        else await b.ok(o.patch(f.id, l1.id, { casTvaZeroId: null }));
        const brouillon = await montants(f.id, { ecritures: false });
        const emise = await b.emise(f.id);
        assert.equal(await b.sequence(annee), sequence + 1, `${correction} : numéro suivant`);
        assert.ok(emise.numero.endsWith(`-${String(sequence + 1).padStart(4, '0')}`), `${correction} : ${emise.numero}`);
        assert.deepEqual(brouillon, sansEcritures(l4.attendu), `${correction} : brouillon corrigé aux montants de L4`);
        assert.deepEqual(await montants(f.id), l4.attendu, `${correction} : émise aux montants écrits en dur de L4`);
        const attenduCas = correction === 'cas posé sur chaque ligne à 0 %' ? [cas.BTP.id, cas.BTP.id] : [null, null];
        assert.deepEqual((await o.lignes(f.id)).map((x) => x.casTvaZeroId), attenduCas, `${correction} : cas des lignes émises`);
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
    // montants que X1 dans les deux séries, au brouillon (avant et après le PATCH) et émises. Écritures : la fourniture est
    // une vente d'articles (tempsPasse.ts, nature FOURNITURE → ARTICLE), d'où un crédit de 1 200,00 € en 707000 au lieu de 706000.
    test('facture au temps passé (X1) : mêmes montants sans puis avec unité et cas, au brouillon, après le PATCH et émise (C12)', async () => {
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
        }
        await b.emise(f.id);
        return { id: f.id, brouillon, emise: await montants(f.id) };
      };
      const sans = await serie(false);
      await o.creerCorrespondance('heure', 'HUR');
      const avec = await serie(true);
      assert.deepEqual(sans.brouillon, sansEcritures(attendu));
      assert.deepEqual(avec.brouillon, sans.brouillon);
      assert.deepEqual(sans.emise, attendu);
      assert.deepEqual(avec.emise, sans.emise);
      assert.deepEqual((await o.lignes(sans.id)).map((x) => [x.quantite, x.unite, x.uniteCode, x.casTvaZeroId, x.tvaCategorie]), [['3.000', 'heure', null, null, null], ['1.000', null, null, null, null]]);
      assert.deepEqual((await o.lignes(avec.id)).map((x) => [x.quantite, x.unite, x.uniteCode, x.casTvaZeroId, x.tvaCategorie]), [['3.000', 'heure', 'HUR', null, null], ['1.000', uniteEssai, 'HUR', cas.A.id, 'AE']]);
    });

    // C12, facture d'échéance (X1 transposé) : contrat mensuel de deux lignes, 3 × 45,00 € à 20 % et 1 × 1 200,00 € à 0 %,
    // facturé pour janvier 2025 : lignes de 1 × 135,00 € et 1 × 1 200,00 € (« 1 × montant de la période »). La série « avec »
    // reçoit le cas A et une unité sur sa ligne à 0 % (PATCH, garde de K-1b relâché pour les sept colonnes). Mêmes montants que
    // X1 dans les deux séries.
    test('facture d’échéance (X1) : mêmes montants sans puis avec unité et cas, au brouillon, après le PATCH et émise (C12)', async () => {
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
        }
        await b.emise(f.id);
        return { id: f.id, brouillon, emise: await montants(f.id) };
      };
      const sans = await serie(false);
      const avec = await serie(true);
      assert.deepEqual(sans.brouillon, sansEcritures(x1.attendu));
      assert.deepEqual(avec.brouillon, sans.brouillon);
      assert.deepEqual(sans.emise, x1.attendu);
      assert.deepEqual(avec.emise, sans.emise);
      const zero = (await o.lignes(avec.id)).find((x) => x.tauxTva === '0.00');
      assert.deepEqual([zero.uniteCode, zero.tvaCategorie, zero.quantite, zero.prixUnitaireHt], ['HUR', 'AE', '1.000', '1200.00']);
    });

    // C12, avoir total de X1 : mêmes lignes, totaux, ventilation et écritures (débit et crédit inversés) dans les deux séries,
    // égaux à ceux de X1.
    test('avoir total de X1 : mêmes montants et écritures sans puis avec unité et cas (C12)', async () => {
      const x1 = exemple('X1');
      const resultats = [];
      for (const avec of [false, true]) {
        const { id } = await emettreExemple(x1, avec);
        const { avoir } = await b.ok(b.avoirTotal(id));
        resultats.push(await montants(avoir.id));
      }
      assert.deepEqual(resultats[0], { ...x1.attendu, ecritures: inverser(x1.attendu.ecritures) }, 'avoir total, série sans');
      assert.deepEqual(resultats[1], resultats[0], 'avoir total identique avec unité et cas');
    });

    // C12 et X4 : sur X1 émise, un avoir partiel de 1 × 200,00 € à 0 % (HT 200,00 €, TVA 0,00 €, TTC 200,00 €) ; puis les
    // plafonds restants par taux : 1 000,01 € à 0 % refusé (409, plafond du taux 0 %), 135,01 € à 20 % refusé (plafond du taux
    // 20 %), 1 000,00 € à 0 % et 135,00 € à 20 % admis. Mêmes réponses, mêmes montants et mêmes écritures dans les deux séries ;
    // la ligne de la série « avec » reprend le cas A. Écarte un plafond global seul et des plafonds qui dépendraient du cas.
    test('X4 et plafonds : avoir partiel de 200,00 € à 0 %, plafonds restants de 1 000,00 € à 0 % et 135,00 € à 20 %, identiques sans et avec unité et cas (C12)', async () => {
      const x1 = exemple('X1');
      const series = [];
      for (const avec of [false, true]) {
        const { id } = await emettreExemple(x1, avec);
        const ligneAvoir = (q, pu, taux) => ligneSaisie({ designation: `TEST X4 avoir ${taux} %`, quantite: q, prixUnitaireHt: pu, tauxTva: taux, ...(avec ? { unite: uniteEssai } : {}) });
        const avoir = await b.ok(o.avoirPartiel(id, X4.lignes.map((x) => ligneAvoir(x.q, x.pu, x.taux))), 201);
        const x4 = await montants(avoir.id);
        await b.refuse(() => o.avoirPartiel(id, [ligneAvoir('1', '1000.01', '0')]), 409, REFUS_PLAFOND('0'), 'plafond à 0 % dépassé d’un centime');
        await b.refuse(() => o.avoirPartiel(id, [ligneAvoir('1', '135.01', '20')]), 409, REFUS_PLAFOND('20'), 'plafond à 20 % dépassé d’un centime');
        const reste0 = await b.ok(o.avoirPartiel(id, [ligneAvoir('1', X4.plafond0, '0')]), 201);
        const reste20 = await b.ok(o.avoirPartiel(id, [ligneAvoir('1', X4.plafond20, '20')]), 201);
        series.push({ x4, reste0: await montants(reste0.id), reste20: await montants(reste20.id), lignes: await o.lignes(avoir.id) });
      }
      assert.deepEqual(series[0].x4, X4.attendu, 'X4, série sans');
      assert.deepEqual(series[1].x4, series[0].x4, 'X4 identique avec unité et cas');
      assert.deepEqual(series[1].reste0, series[0].reste0);
      assert.deepEqual(series[1].reste20, series[0].reste20);
      assert.deepEqual(series[0].reste20.totaux, ['135.00', '27.00', '162.00'], 'dernier avoir à 20 % : TVA 27,00 €');
      assert.equal(series[1].lignes[0].casTvaZeroId, cas.A.id, 'la ligne de l’avoir reprend le cas A');
      assert.equal(series[0].lignes[0].casTvaZeroId, null, 'série sans : aucun cas');
    });
  });
}
