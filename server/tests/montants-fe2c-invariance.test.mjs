// Lot FE-2c-1 (serveur) : invariance des montants (cadrage FE-2c v2 du 13-12-2026, § 2 « aucun montant ne change », § 8.1 ;
// migration 20261213150000_en_tete_facture : « Aucun montant ne change : aucun calcul ne lit les colonnes nouvelles »). Pour
// l'auditeur-montants : un test manquant qui touche un montant est une remarque C (CLAUDE.md, règle 3).
//
// Décisions appliquées : Q9 A de Nelson du 06-12-2026 (catégorie d'opération par la nature des lignes, choisie seulement
// quand elles se mêlent) ; règle existante des écritures (ventes par nature de ligne : 706 pour les prestations, 707 pour les
// articles ; TVA par taux sur la base HT cumulée, #684) ; avis de l'expert-comptable du 13-12-2026 : l'en-tête ne change aucun
// montant.
//
// Méthode : une même facture aux natures mêlées est émise sans en-tête (ni période, ni date, ni référence, ni catégorie, ni
// lieu), puis avec un en-tête complet et la catégorie choisie B, puis S ; ses avoirs total et partiel de même. Sont comparés,
// au centime : lignes, totaux, ventilation et écritures (comptes compris), au brouillon avant et après la saisie de l'en-tête,
// puis émis. Chaque attendu est écrit en dur, en texte (numeric::text, aucun flottant), et recalculé par un témoin en décimal
// exact (BigInt, hors de l'application) ; chaque lecture plausible qu'un attendu écarte y est calculée et vérifiée distincte.
//
// Exemple M1 (facture) : prestation 1,5 × 33,33 € à 20 % (49,995 → 50,00 € ; la troncature donnerait 49,99 €) et deux articles
// 1 × 0,03 € à 20 %. HT 50,06 € ; TVA sur la base cumulée 50,06 × 20 % = 10,012 → 10,01 € (la TVA arrondie ligne par ligne
// donnerait 10,00 + 0,01 + 0,01 = 10,02 €) ; TTC 60,07 €. Écritures : 411000 au débit 60,07 € ; 706000 au crédit 50,00 € ;
// 707000 au crédit 0,06 € ; 445710 au crédit 10,01 €. Lectures écartées : un compte de vente unique selon la catégorie choisie
// (B → 707000 pour 50,06 € ; S → 706000 pour 50,06 €), la TVA par ligne (10,02 €), la troncature de la ligne (HT 50,05 €).
// Exemple M2 (avoir partiel de M1) : prestation 1,5 × 33,33 € et un article 1 × 0,03 €. HT 50,03 € ; TVA 50,03 × 20 % =
// 10,006 → 10,01 € (la troncature de la TVA donnerait 10,00 €) ; TTC 60,04 €.
//
// Fichier propre au lot, avec sa base jetable ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { banc, exact } from './aides/facture-echeance.mjs';
import { outilsFe2c } from './aides/en-tete-facture.mjs';

const TITRE = 'FE-2c-1 : invariance des montants — lignes, totaux, ventilation et écritures identiques sans et avec en-tête (période, date, référence, catégorie, lieu), avoirs compris';

// --- Témoin en décimal exact (BigInt) ---
const txt = (c) => `${c < 0n ? '-' : ''}${(c < 0n ? -c : c) / 100n}.${String((c < 0n ? -c : c) % 100n).padStart(2, '0')}`;
// Montants d'une pièce depuis ses lignes { q, pu, nature } à 20 % : HT de ligne arrondi une fois (q × pu), TTC de ligne
// arrondi, TVA arrondie sur la base HT cumulée du taux ; ventes par nature de ligne. Options pour les lectures écartées.
function calculer(lignes, { ligne = exact.arrondi, tva = exact.arrondi, tvaParLigne = false, venteUnique = null } = {}) {
  const hts = lignes.map((l) => ligne(exact.unites(l.q, 3) * exact.unites(l.pu, 2), 1000n));
  const ht = hts.reduce((s, x) => s + x, 0n);
  const totalTva = tvaParLigne ? hts.reduce((s, h) => s + exact.tva(h, '20', tva), 0n) : exact.tva(ht, '20', tva);
  const parNature = (nature) => hts.filter((_, i) => lignes[i].nature === nature).reduce((s, x) => s + x, 0n);
  const ventes = venteUnique
    ? [[venteUnique === 'B' ? 'VENTE_ARTICLE' : 'VENTE_PRESTATION', venteUnique === 'B' ? '707000' : '706000', '0.00', txt(ht)]]
    : [['VENTE_PRESTATION', '706000', '0.00', txt(parNature('PRESTATION'))], ['VENTE_ARTICLE', '707000', '0.00', txt(parNature('ARTICLE'))]].filter((e) => e[3] !== '0.00');
  return {
    lignes: hts.map((h) => [txt(h), txt(exact.arrondi(h * 120000n, 100000n))]),
    totaux: [txt(ht), txt(totalTva), txt(ht + totalTva)],
    ventilation: [['20.00', txt(ht), txt(totalTva), txt(ht + totalTva)]],
    ecritures: [['CLIENT', '411000', txt(ht + totalTva), '0.00'], ...ventes, ['TVA:20', '445710', '0.00', txt(totalTva)]],
  };
}
const inverser = (ecritures) => ecritures.map(([cle, compte, debit, credit]) => [cle, compte, credit, debit]);
const sansEcritures = ({ ecritures: _e, ...reste }) => reste;

const PRESTATION = { q: '1.5', pu: '33.33', nature: 'PRESTATION' };
const ARTICLE = { q: '1', pu: '0.03', nature: 'ARTICLE' };
const M1 = {
  lignes: [PRESTATION, ARTICLE, ARTICLE],
  attendu: {
    lignes: [['50.00', '60.00'], ['0.03', '0.04'], ['0.03', '0.04']],
    totaux: ['50.06', '10.01', '60.07'],
    ventilation: [['20.00', '50.06', '10.01', '60.07']],
    ecritures: [['CLIENT', '411000', '60.07', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '50.00'], ['VENTE_ARTICLE', '707000', '0.00', '0.06'], ['TVA:20', '445710', '0.00', '10.01']],
  },
};
const M2 = {
  lignes: [PRESTATION, ARTICLE],
  attendu: {
    lignes: [['50.00', '60.00'], ['0.03', '0.04']],
    totaux: ['50.03', '10.01', '60.04'],
    ventilation: [['20.00', '50.03', '10.01', '60.04']],
    ecritures: inverser([['CLIENT', '411000', '60.04', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '50.00'], ['VENTE_ARTICLE', '707000', '0.00', '0.03'], ['TVA:20', '445710', '0.00', '10.01']]),
  },
};
// Avoir total de M1 : mêmes montants, écritures inversées.
const AVOIR_TOTAL = { ...M1.attendu, ecritures: inverser(M1.attendu.ecritures) };

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe2c1_montants');
    const o = outilsFe2c(b);
    let particulier;
    let siteBe;
    before(async () => {
      const { client, sites } = await o.client({ particulier: true, libelle: 'montants', sites: [o.SITE_FACTURATION, o.SITE_TRAVAUX_BE] });
      particulier = client;
      [, siteBe] = sites;
    });
    const saisie = (l, i) => ({ designation: `TEST FE-2c-1 montants ligne ${i + 1}`, nature: l.nature, quantite: l.q, prixUnitaireHt: l.pu, tauxTva: '20' });
    const montants = async (id, { ecritures = true } = {}) => ({
      lignes: (await b.lignesFacture(id)).map((x) => [x.totalHt, x.totalTtc]),
      totaux: Object.values((await b.sql.query('SELECT "totalHt"::text, "totalTva"::text, "totalTtc"::text FROM "Facture" WHERE "id" = $1', [id])).rows[0]),
      ventilation: (await b.ventilation(id)).map((v) => [v.tauxTva, v.totalHt, v.totalTva, v.totalTtc]),
      ...(ecritures ? { ecritures: (await o.ecritures(id)).map((e) => [e.cle, e.compteNum, e.debit, e.credit]) } : {}),
    });
    // Une facture M1 émise : sans en-tête (intervention sans site, rien saisi), ou avec (intervention sur un site en Belgique,
    // période, date, référence et la catégorie choisie). Ses montants au brouillon, avant et après la saisie, puis émise.
    const emettreM1 = async (categorie = null) => {
      const intervention = await o.intervention(particulier, { siteId: categorie ? siteBe.id : null });
      const f = await o.brouillon({ client: particulier, affaire: { origine: 'INTERVENTION', id: intervention.id }, lignes: M1.lignes.map(saisie) });
      const avant = await montants(f.id, { ecritures: false });
      if (categorie) await b.ok(o.patch(f.id, { periodeDebut: '01-03-2025', periodeFin: '31-03-2025', datePrestation: '15-03-2025', referenceAchat: 'BC-MONTANTS', categorieOperation: categorie }));
      const apres = await montants(f.id, { ecritures: false });
      await o.emise(f.id);
      const enTete = await o.enTete(f.id);
      if (categorie) {
        assert.deepEqual([enTete.periodeDebut, enTete.datePrestation, enTete.referenceAchat, enTete.categorieOperation, enTete.lieuExecutionCodePays], ['2025-03-01', '2025-03-15', 'BC-MONTANTS', categorie, 'BE'], 'la série « avec » porte son en-tête');
      } else {
        assert.deepEqual(Object.values(enTete), Object.values(enTete).map(() => null), 'la série « sans » n’a aucun en-tête');
      }
      return { id: f.id, avant, apres, emise: await montants(f.id) };
    };

    // Témoin : chaque attendu écrit en dur est retrouvé en décimal exact, et chaque lecture écartée en diffère.
    test('témoin exact : M1 et M2 retrouvés en décimal exact ; chaque lecture écartée donne un autre résultat', () => {
      assert.deepEqual(calculer(M1.lignes), M1.attendu, 'M1');
      const m2 = calculer(M2.lignes);
      assert.deepEqual({ ...sansEcritures(m2), ecritures: inverser(m2.ecritures) }, M2.attendu, 'M2');
      // Compte de vente unique selon la catégorie choisie : B → 707000, S → 706000, pour 50,06 €.
      assert.deepEqual(calculer(M1.lignes, { venteUnique: 'B' }).ecritures[1], ['VENTE_ARTICLE', '707000', '0.00', '50.06']);
      assert.deepEqual(calculer(M1.lignes, { venteUnique: 'S' }).ecritures[1], ['VENTE_PRESTATION', '706000', '0.00', '50.06']);
      for (const c of ['B', 'S']) assert.notDeepEqual(calculer(M1.lignes, { venteUnique: c }).ecritures, M1.attendu.ecritures, `vente unique ${c}`);
      // TVA par ligne : 10,02 € ; troncature de la ligne : HT 50,05 € ; troncature de la TVA de M2 : 10,00 €.
      assert.deepEqual(calculer(M1.lignes, { tvaParLigne: true }).totaux, ['50.06', '10.02', '60.08']);
      assert.deepEqual(calculer(M1.lignes, { ligne: exact.tronque }).totaux, ['50.05', '10.01', '60.06']);
      assert.deepEqual(calculer(M2.lignes, { tva: exact.tronque }).totaux, ['50.03', '10.00', '60.03']);
    });

    // Factures : M1 sans en-tête, puis avec la catégorie B, puis S ; au brouillon (avant et après la saisie) et émises, mêmes
    // lignes, totaux, ventilation et écritures, égaux aux attendus. Écarte un compte de vente choisi par la catégorie, un
    // total recalculé à la saisie de l'en-tête.
    test('factures : mêmes montants et mêmes écritures sans en-tête et avec un en-tête complet (catégorie B, puis S)', async () => {
      const sans = await emettreM1();
      assert.deepEqual(sans.avant, sansEcritures(M1.attendu), 'sans : brouillon');
      assert.deepEqual(sans.emise, M1.attendu, 'sans : émise');
      for (const categorie of ['B', 'S']) {
        const avec = await emettreM1(categorie);
        assert.deepEqual(avec.avant, sans.avant, `${categorie} : brouillon avant la saisie`);
        assert.deepEqual(avec.apres, sans.avant, `${categorie} : brouillon après la saisie de l’en-tête`);
        assert.deepEqual(avec.emise, M1.attendu, `${categorie} : émise, attendus de M1`);
      }
    });

    // Avoirs total et partiel : mêmes montants et écritures (inversées) sans et avec en-tête ; l'avoir de la série « avec »
    // recopie bien la catégorie de son origine.
    test('avoirs total et partiel : mêmes montants et écritures sans et avec en-tête', async () => {
      for (const categorie of [null, 'B', 'S']) {
        const quoi = categorie ?? 'sans en-tête';
        const pourTotal = await emettreM1(categorie);
        const total = await o.avoirTotal(pourTotal.id);
        assert.deepEqual(await montants(total.id), AVOIR_TOTAL, `${quoi} : avoir total`);
        const pourPartiel = await emettreM1(categorie);
        const partiel = await o.avoirPartiel(pourPartiel.id, M2.lignes.map((l, i) => ({ ordre: i, ...saisie(l, i) })));
        assert.deepEqual(await montants(partiel.id), M2.attendu, `${quoi} : avoir partiel`);
        assert.equal((await o.enTete(partiel.id)).categorieOperation, categorie, `${quoi} : catégorie recopiée`);
      }
    });
  });
}
