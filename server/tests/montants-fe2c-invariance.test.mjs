// Lot FE-2c-1 (serveur) : invariance des montants (cadrage FE-2c v2 du 13-12-2026, § 2 « aucun montant ne change », § 8.1 ;
// migration 20261213150000_en_tete_facture : « Aucun montant ne change : aucun calcul ne lit les colonnes nouvelles »). Lot
// FE-2c-1b (cadrage FE-2c-1b v2 du 13-12-2026, périmètre 1 et critères : « Une catégorie contraire à la catégorie déduite laisse
// lignes, totaux, ventilation de TVA et écritures identiques » ; « La catégorie ne pèse sur aucun montant ni aucune écriture
// (compte de vente choisi par la nature des lignes, comme avant) »). Pour l'auditeur-montants : un test manquant qui touche un
// montant est une remarque C (CLAUDE.md, règle 3).
//
// Décisions appliquées : Q9 A de Nelson du 06-12-2026 (catégorie d'opération par la nature des lignes) et « Qf-3:A » du
// 13-12-2026 (option A du message de questions : « la déduction devient une simple proposition, et l'on peut choisir B, S
// ou M sur tout brouillon ») ; « Qf-4: A »
// et « QB-1: B » du 13-12-2026 (la facture d'un particulier ne s'émet qu'avec sa date de la prestation : la série « sans
// en-tête » est donc celle d'un client professionnel) ; règle existante des écritures (ventes par nature de ligne : 706 pour
// les prestations, 707 pour les articles ; TVA par taux sur la base HT cumulée, #684) ; avis de l'expert-comptable du
// 13-12-2026 : l'en-tête ne change aucun montant.
//
// Méthode : une même facture est émise sans en-tête (client professionnel, ni période, ni date, ni référence, ni catégorie
// choisie, ni lieu ; pour M1, aux natures mêlées, la catégorie M seule, depuis le lot RI-2/C : décision de Nelson du
// 15-12-2026, « Refus toujours actif », une facture sans catégorie ne s'émet plus), puis avec un en-tête complet et une
// catégorie choisie, pour un professionnel et pour un particulier ; ses
// avoirs total et partiel de même. Sont comparés, au centime : lignes, totaux, ventilation et écritures (comptes compris), au
// brouillon avant et après la saisie de l'en-tête, puis émis. Chaque attendu est écrit en dur, en texte (numeric::text, aucun
// flottant), et recalculé par un témoin en décimal exact (BigInt, hors de l'application) ; chaque lecture plausible qu'un
// attendu écarte y est calculée et vérifiée distincte.
//
// Exemple M1 (facture aux natures mêlées, sans catégorie proposée) : prestation 1,5 × 33,33 € à 20 % (49,995 → 50,00 € ; la
// troncature donnerait 49,99 €) et deux articles 1 × 0,03 € à 20 %. HT 50,06 € ; TVA sur la base cumulée 50,06 × 20 % = 10,012
// → 10,01 € (la TVA arrondie ligne par ligne donnerait 10,00 + 0,01 + 0,01 = 10,02 €) ; TTC 60,07 €. Écritures : 411000 au
// débit 60,07 € ; 706000 au crédit 50,00 € ; 707000 au crédit 0,06 € ; 445710 au crédit 10,01 €. Lectures écartées : un compte
// de vente unique selon la catégorie choisie (B → 707000 pour 50,06 € ; S → 706000 pour 50,06 €), la TVA par ligne (10,02 €),
// la troncature de la ligne (HT 50,05 €).
// Exemple M2 (avoir partiel de M1) : prestation 1,5 × 33,33 € et un article 1 × 0,03 €. HT 50,03 € ; TVA 50,03 × 20 % =
// 10,006 → 10,01 € (la troncature de la TVA donnerait 10,00 €) ; TTC 60,04 €.
// Exemple M3 (FE-2c-1b, articles seuls, catégorie proposée B, choisie S ou M) : article 1,5 × 33,33 € et deux articles
// 1 × 0,03 €, à 20 %. Mêmes montants que M1 (HT 50,06 €, TVA 10,01 €, TTC 60,07 €) ; écritures : 411000 au débit 60,07 €,
// 707000 au crédit 50,06 €, 445710 au crédit 10,01 €. Lecture écartée : le compte de vente de la catégorie choisie (S → 706000
// pour 50,06 €), ou une vente partagée entre 706000 et 707000 pour M.
// Exemple M4 (FE-2c-1b, prestations seules, catégorie proposée S, choisie B ou M) : prestation 1,5 × 33,33 € et deux prestations
// 1 × 0,03 €, à 20 %. Mêmes montants ; écritures : 411000 au débit 60,07 €, 706000 au crédit 50,06 €, 445710 au crédit 10,01 €.
// Lecture écartée : B → 707000 pour 50,06 €.
// Exemples M5 et M6 (avoirs partiels de M3 et de M4) : 1,5 × 33,33 € et 1 × 0,03 €, de même nature. HT 50,03 €, TVA 10,01 €,
// TTC 60,04 € ; vente 707000 (M5) ou 706000 (M6) pour 50,03 €, écritures inversées.
//
// Fichier propre au lot, avec sa base jetable ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { banc, exact } from './aides/facture-echeance.mjs';
import { outilsFe2c } from './aides/en-tete-facture.mjs';

const TITRE = 'FE-2c-1 et FE-2c-1b : invariance des montants — lignes, totaux, ventilation et écritures identiques sans et avec en-tête (période, date, référence, catégorie, lieu), catégorie contraire à la proposition et avoirs compris';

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
// Lecture écartée d'une catégorie M : la vente partagée à parts égales entre 706000 et 707000 (au centime inférieur pour la
// première), quelles que soient les natures.
const ventePartagee = (attendu) => {
  const ht = exact.unites(attendu.totaux[0], 2);
  return [['VENTE_PRESTATION', '706000', '0.00', txt(ht / 2n)], ['VENTE_ARTICLE', '707000', '0.00', txt(ht - ht / 2n)]];
};

const PRESTATION = { q: '1.5', pu: '33.33', nature: 'PRESTATION' };
const ARTICLE = { q: '1', pu: '0.03', nature: 'ARTICLE' };
const ARTICLE_LOURD = { q: '1.5', pu: '33.33', nature: 'ARTICLE' };
const PRESTATION_LEGERE = { q: '1', pu: '0.03', nature: 'PRESTATION' };
const LIGNES_M1 = [['50.00', '60.00'], ['0.03', '0.04'], ['0.03', '0.04']];
const LIGNES_M2 = [['50.00', '60.00'], ['0.03', '0.04']];
const M1 = {
  lignes: [PRESTATION, ARTICLE, ARTICLE],
  attendu: {
    lignes: LIGNES_M1,
    totaux: ['50.06', '10.01', '60.07'],
    ventilation: [['20.00', '50.06', '10.01', '60.07']],
    ecritures: [['CLIENT', '411000', '60.07', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '50.00'], ['VENTE_ARTICLE', '707000', '0.00', '0.06'], ['TVA:20', '445710', '0.00', '10.01']],
  },
};
const M2 = {
  lignes: [PRESTATION, ARTICLE],
  attendu: {
    lignes: LIGNES_M2,
    totaux: ['50.03', '10.01', '60.04'],
    ventilation: [['20.00', '50.03', '10.01', '60.04']],
    ecritures: inverser([['CLIENT', '411000', '60.04', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '50.00'], ['VENTE_ARTICLE', '707000', '0.00', '0.03'], ['TVA:20', '445710', '0.00', '10.01']]),
  },
};
// FE-2c-1b : natures homogènes, catégorie proposée B (M3) ou S (M4), et leurs avoirs partiels (M5, M6).
const M3 = {
  lignes: [ARTICLE_LOURD, ARTICLE, ARTICLE], proposee: 'B', contraires: ['S', 'M'],
  attendu: {
    lignes: LIGNES_M1,
    totaux: ['50.06', '10.01', '60.07'],
    ventilation: [['20.00', '50.06', '10.01', '60.07']],
    ecritures: [['CLIENT', '411000', '60.07', '0.00'], ['VENTE_ARTICLE', '707000', '0.00', '50.06'], ['TVA:20', '445710', '0.00', '10.01']],
  },
};
const M4 = {
  lignes: [PRESTATION, PRESTATION_LEGERE, PRESTATION_LEGERE], proposee: 'S', contraires: ['B', 'M'],
  attendu: {
    lignes: LIGNES_M1,
    totaux: ['50.06', '10.01', '60.07'],
    ventilation: [['20.00', '50.06', '10.01', '60.07']],
    ecritures: [['CLIENT', '411000', '60.07', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '50.06'], ['TVA:20', '445710', '0.00', '10.01']],
  },
};
const M5 = {
  lignes: [ARTICLE_LOURD, ARTICLE],
  attendu: {
    lignes: LIGNES_M2,
    totaux: ['50.03', '10.01', '60.04'],
    ventilation: [['20.00', '50.03', '10.01', '60.04']],
    ecritures: inverser([['CLIENT', '411000', '60.04', '0.00'], ['VENTE_ARTICLE', '707000', '0.00', '50.03'], ['TVA:20', '445710', '0.00', '10.01']]),
  },
};
const M6 = {
  lignes: [PRESTATION, PRESTATION_LEGERE],
  attendu: {
    lignes: LIGNES_M2,
    totaux: ['50.03', '10.01', '60.04'],
    ventilation: [['20.00', '50.03', '10.01', '60.04']],
    ecritures: inverser([['CLIENT', '411000', '60.04', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '50.03'], ['TVA:20', '445710', '0.00', '10.01']]),
  },
};
// Avoir total : mêmes montants que la facture, écritures inversées.
const avoirTotalDe = (m) => ({ ...m.attendu, ecritures: inverser(m.attendu.ecritures) });

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe2c1_montants');
    const o = outilsFe2c(b);
    // Un professionnel et un particulier, chacun avec son site de facturation et un site de travaux en Belgique (lieu copié
    // pour l'un, site différent du site de facturation, comme pour l'autre).
    const clients = {};
    before(async () => {
      for (const [cle, particulier] of [['professionnel', false], ['particulier', true]]) {
        const { client, sites } = await o.client({ particulier, libelle: `montants ${cle}`, sites: [o.SITE_FACTURATION, o.SITE_TRAVAUX_BE] });
        clients[cle] = { client, siteBe: sites[1] };
      }
    });
    const saisie = (l, i) => ({ designation: `TEST FE-2c-1 montants ligne ${i + 1}`, nature: l.nature, quantite: l.q, prixUnitaireHt: l.pu, tauxTva: '20' });
    const montants = async (id, { ecritures = true } = {}) => ({
      lignes: (await b.lignesFacture(id)).map((x) => [x.totalHt, x.totalTtc]),
      totaux: Object.values((await b.sql.query('SELECT "totalHt"::text, "totalTva"::text, "totalTtc"::text FROM "Facture" WHERE "id" = $1', [id])).rows[0]),
      ventilation: (await b.ventilation(id)).map((v) => [v.tauxTva, v.totalHt, v.totalTva, v.totalTtc]),
      ...(ecritures ? { ecritures: (await o.ecritures(id)).map((e) => [e.cle, e.compteNum, e.debit, e.credit]) } : {}),
    });
    // Une facture émise : sans en-tête (`enTete: false` ; client professionnel, intervention sans site, rien saisi ; la catégorie
    // est alors la proposition ; pour des natures mêlées, la catégorie donnée, seule saisie, faute de quoi l'émission est refusée
    // depuis RI-2/C), ou avec (intervention sur le site en Belgique, période, date, référence et, si elle est donnée, la
    // catégorie choisie). Ses montants au brouillon, avant et après la saisie, puis émise.
    const emettre = async ({ lignes, client = 'professionnel', enTete = true, categorie = null, categorieAttendue }) => {
      const { client: fiche, siteBe } = clients[client];
      const intervention = await o.intervention(fiche, { siteId: enTete ? siteBe.id : null });
      const f = await o.brouillon({ client: fiche, affaire: { origine: 'INTERVENTION', id: intervention.id }, lignes: lignes.map(saisie) });
      const avant = await montants(f.id, { ecritures: false });
      if (enTete) {
        await b.ok(o.patch(f.id, {
          periodeDebut: '01-03-2025', periodeFin: '31-03-2025', datePrestation: '15-03-2025', referenceAchat: 'BC-MONTANTS', ...(categorie ? { categorieOperation: categorie } : {}),
        }));
      } else if (categorie) {
        await b.ok(o.patch(f.id, { categorieOperation: categorie }));
      }
      const apres = await montants(f.id, { ecritures: false });
      await o.emise(f.id);
      const e = await o.enTete(f.id);
      const quoi = `${client}, ${enTete ? 'avec' : 'sans'} en-tête, catégorie ${categorie ?? 'non choisie'}`;
      if (enTete) {
        assert.deepEqual([e.periodeDebut, e.datePrestation, e.referenceAchat, e.categorieOperation, e.lieuExecutionCodePays], ['2025-03-01', '2025-03-15', 'BC-MONTANTS', categorieAttendue, 'BE'], `${quoi} : la série « avec » porte son en-tête`);
      } else {
        const { categorieOperation, ...reste } = e;
        assert.deepEqual(Object.values(reste), Object.values(reste).map(() => null), `${quoi} : la série « sans » n’a aucun en-tête`);
        assert.equal(categorieOperation, categorieAttendue, `${quoi} : catégorie proposée, ou choisie seule (natures mêlées)`);
      }
      return { id: f.id, avant, apres, emise: await montants(f.id) };
    };

    // Témoin : chaque attendu écrit en dur est retrouvé en décimal exact, et chaque lecture écartée en diffère.
    test('témoin exact : M1 à M6 retrouvés en décimal exact ; chaque lecture écartée donne un autre résultat', () => {
      assert.deepEqual(calculer(M1.lignes), M1.attendu, 'M1');
      for (const [nom, m] of [['M2', M2], ['M5', M5], ['M6', M6]]) {
        const calcule = calculer(m.lignes);
        assert.deepEqual({ ...sansEcritures(calcule), ecritures: inverser(calcule.ecritures) }, m.attendu, nom);
      }
      assert.deepEqual(calculer(M3.lignes), M3.attendu, 'M3');
      assert.deepEqual(calculer(M4.lignes), M4.attendu, 'M4');
      // Compte de vente unique selon la catégorie choisie : B → 707000, S → 706000, pour 50,06 €.
      assert.deepEqual(calculer(M1.lignes, { venteUnique: 'B' }).ecritures[1], ['VENTE_ARTICLE', '707000', '0.00', '50.06']);
      assert.deepEqual(calculer(M1.lignes, { venteUnique: 'S' }).ecritures[1], ['VENTE_PRESTATION', '706000', '0.00', '50.06']);
      for (const c of ['B', 'S']) assert.notDeepEqual(calculer(M1.lignes, { venteUnique: c }).ecritures, M1.attendu.ecritures, `M1, vente unique ${c}`);
      // FE-2c-1b : la catégorie contraire à la proposition, lue comme compte de vente, change les écritures de M3 (S → 706000) et
      // de M4 (B → 707000) ; M lu comme une vente partagée aussi (25,03 € et 25,03 €).
      assert.notDeepEqual(calculer(M3.lignes, { venteUnique: 'S' }).ecritures, M3.attendu.ecritures, 'M3, vente selon S');
      assert.notDeepEqual(calculer(M4.lignes, { venteUnique: 'B' }).ecritures, M4.attendu.ecritures, 'M4, vente selon B');
      for (const m of [M3, M4]) {
        const partage = [m.attendu.ecritures[0], ...ventePartagee(m.attendu), m.attendu.ecritures.at(-1)];
        assert.deepEqual(ventePartagee(m.attendu).map((v) => v[3]), ['25.03', '25.03']);
        assert.notDeepEqual(partage, m.attendu.ecritures, 'vente partagée pour M');
      }
      // TVA par ligne : 10,02 € ; troncature de la ligne : HT 50,05 € ; troncature de la TVA de M2 : 10,00 €.
      assert.deepEqual(calculer(M1.lignes, { tvaParLigne: true }).totaux, ['50.06', '10.02', '60.08']);
      assert.deepEqual(calculer(M1.lignes, { ligne: exact.tronque }).totaux, ['50.05', '10.01', '60.06']);
      assert.deepEqual(calculer(M2.lignes, { tva: exact.tronque }).totaux, ['50.03', '10.00', '60.03']);
    });

    // Factures : M1 sans en-tête (client professionnel : la facture d'un particulier sans date ne s'émet plus, FE-2c-1b ; catégorie
    // M seule choisie, natures mêlées, RI-2/C ; M y laisse les ventes par nature, 706000 et 707000, et non partagées), puis
    // avec un en-tête complet et la catégorie B, puis S, pour un professionnel et pour un particulier ; au brouillon (avant et
    // après la saisie) et émises, mêmes lignes, totaux, ventilation et écritures, égaux aux attendus. Écarte un compte de vente
    // choisi par la catégorie, un total recalculé à la saisie de l'en-tête.
    test('factures : mêmes montants et mêmes écritures sans en-tête et avec un en-tête complet (catégorie B, puis S), professionnel et particulier', async () => {
      const sans = await emettre({ lignes: M1.lignes, enTete: false, categorie: 'M', categorieAttendue: 'M' });
      assert.deepEqual(sans.avant, sansEcritures(M1.attendu), 'sans : brouillon');
      assert.deepEqual(sans.apres, sans.avant, 'sans : brouillon après le choix de la catégorie M');
      assert.deepEqual(sans.emise, M1.attendu, 'sans : émise');
      for (const client of ['professionnel', 'particulier']) {
        for (const categorie of ['B', 'S']) {
          const quoi = `${client}, ${categorie}`;
          const avec = await emettre({ lignes: M1.lignes, client, categorie, categorieAttendue: categorie });
          assert.deepEqual(avec.avant, sans.avant, `${quoi} : brouillon avant la saisie`);
          assert.deepEqual(avec.apres, sans.avant, `${quoi} : brouillon après la saisie de l’en-tête`);
          assert.deepEqual(avec.emise, M1.attendu, `${quoi} : émise, attendus de M1`);
        }
      }
    });

    // FE-2c-1b, critère « Une catégorie contraire à la catégorie déduite laisse lignes, totaux, ventilation de TVA et écritures
    // identiques » : M3 (articles) sans choix porte B ; choisie S ou M, elle garde 707000 pour 50,06 €. M4 (prestations) sans
    // choix porte S ; choisie B ou M, elle garde 706000 pour 50,06 €. Pour un professionnel et pour un particulier, au brouillon
    // et émise. Écarte le compte de vente de la catégorie choisie (S → 706000, B → 707000), une vente partagée pour M, un total
    // recalculé à la saisie de la catégorie.
    test('FE-2c-1b : une catégorie contraire à la proposition (S ou M sur des articles, B ou M sur des prestations) laisse lignes, totaux, ventilation et écritures identiques', async () => {
      for (const [nom, m] of [['M3', M3], ['M4', M4]]) {
        const sans = await emettre({ lignes: m.lignes, enTete: false, categorieAttendue: m.proposee });
        assert.deepEqual(sans.avant, sansEcritures(m.attendu), `${nom} sans choix : brouillon`);
        assert.deepEqual(sans.emise, m.attendu, `${nom} sans choix : émise`);
        for (const client of ['professionnel', 'particulier']) {
          for (const categorie of m.contraires) {
            const quoi = `${nom}, ${client}, ${categorie}`;
            const avec = await emettre({ lignes: m.lignes, client, categorie, categorieAttendue: categorie });
            assert.deepEqual(avec.avant, sans.avant, `${quoi} : brouillon avant la saisie`);
            assert.deepEqual(avec.apres, sans.avant, `${quoi} : brouillon après la saisie de la catégorie`);
            assert.deepEqual(avec.emise, m.attendu, `${quoi} : émise, attendus de ${nom}`);
          }
        }
      }
    });

    // Avoirs total et partiel : mêmes montants et écritures (inversées) sans en-tête (catégorie M seule, RI-2/C) et avec en-tête
    // (catégorie B ou S, particulier) ;
    // l'avoir recopie la catégorie de son origine. FE-2c-1b : de même pour M3 choisie S et M4 choisie B (catégorie contraire,
    // recopiée), avoirs partiels M5 et M6. Écarte un compte de vente de l'avoir choisi par la catégorie recopiée.
    test('avoirs total et partiel : mêmes montants et écritures sans et avec en-tête, catégorie contraire à la proposition comprise', async () => {
      const series = [
        [M1, M2, { enTete: false, categorie: 'M', categorieAttendue: 'M' }],
        [M1, M2, { client: 'particulier', categorie: 'B', categorieAttendue: 'B' }],
        [M1, M2, { client: 'particulier', categorie: 'S', categorieAttendue: 'S' }],
        [M3, M5, { client: 'particulier', categorie: 'S', categorieAttendue: 'S' }],
        [M4, M6, { client: 'professionnel', categorie: 'B', categorieAttendue: 'B' }],
      ];
      for (const [facture, partielAttendu, options] of series) {
        const quoi = `${facture === M1 ? 'M1' : facture === M3 ? 'M3' : 'M4'}, ${options.enTete === false ? 'sans en-tête' : options.categorie}`;
        const pourTotal = await emettre({ lignes: facture.lignes, ...options });
        const total = await o.avoirTotal(pourTotal.id);
        assert.deepEqual(await montants(total.id), avoirTotalDe(facture), `${quoi} : avoir total`);
        assert.equal((await o.enTete(total.id)).categorieOperation, options.categorieAttendue, `${quoi} : catégorie recopiée par l’avoir total`);
        const pourPartiel = await emettre({ lignes: facture.lignes, ...options });
        const partiel = await o.avoirPartiel(pourPartiel.id, partielAttendu.lignes.map((l, i) => ({ ordre: i, ...saisie(l, i) })));
        assert.deepEqual(await montants(partiel.id), partielAttendu.attendu, `${quoi} : avoir partiel`);
        assert.equal((await o.enTete(partiel.id)).categorieOperation, options.categorieAttendue, `${quoi} : catégorie recopiée par l’avoir partiel`);
      }
    });
  });
}
