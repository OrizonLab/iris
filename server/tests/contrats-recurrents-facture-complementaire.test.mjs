// Lot « contrats récurrents, suites », sous-lot CR-S3 : facture complémentaire d'une ligne ajoutée dans une période déjà
// facturée d'un contrat récurrent, côté serveur (cadrage CR-S3 du 15-12-2026 ; corrections B1 à B4 du contrôle de cohérence
// de son cadrage, notes N6 à N9).
//
// Décision appliquée, mot pour mot : question K-1b Q3 posée à Nelson, « Exemple : le trimestre est facturé le 01-04-2027,
// puis une ligne est ajoutée le 10-04-2027. A (recommandée) : facture complémentaire pour cette seule ligne, du 10-04 au
// 30-06, datée au plus tôt du 10-04. […] La règle devient « une ligne et une période, une seule facture », au lieu de « une
// période, une facture » » ; réponse de Nelson du 13-12-2026, section « 5. » : « Q3: A ». Choix par défaut du cadrage, à
// confirmer : C1 (nom « facture complémentaire »), C2 (date au plus tôt : le plus tardif de la date prévue de la période et
// du premier jour facturé de ses lignes, écrite sur ses échéances), C3 (période couverte préremplie du premier au dernier
// jour facturé de ses lignes ; pas d'avertissement « plus courte » quand la période couverte est celle des jours facturés),
// C4 (borne de l'ajout d'une ligne : premier jour de la dernière période facturée, lecture restrictive de A), C5 (statuts
// « Complément à facturer » et « Complément à venir », statut par ligne, liste `factures`), C6 (textes).
//
// Ce que le fichier prouve, sur PostgreSQL jetable, par l'API (et en SQL direct pour la borne) :
//  - l'exemple de la question, transposé en 2025 (aucune date future) : échéancier « Complément à facturer », statut et
//    montants de chaque ligne (figés pour L1 et L2, calculés pour L3), `factures`, `montantsFigesEnPartie` ; aperçu de L3 seule
//    au prorata, `complementaire`, `dateAuPlusTot`, période couverte du 10-04 au 30-06, rappel FACTURE_COMPLEMENTAIRE ;
//    création refusée datée du 09-04, admise datée du 10-04 ; journal « facture complémentaire » ; émission au numéro suivant ;
//    trimestre « Facturée », période figée ; trimestre suivant facturé avec L1, L2 et L3 entiers ; PDF ;
//  - terme échu (borne et date au plus tôt = date prévue, fin de période) ; facture complémentaire de deux lignes (premier
//    jour = le plus petit) ; facture d'origine encore brouillon (deux brouillons, ordre d'émission libre, numérotation
//    chronologique) ; trimestre tronqué puis allongé (B1) ; période toute figée à la fin et à la date prévue de ses échéances, à
//    échoir et à terme échu, et période en partie facturée aux montants de ses échéances malgré une dérive simulée en SQL (B1) ;
//  - avoir total de la facture complémentaire, abandon de son brouillon, avoir total de la facture d'origine ; tout facturé
//    (409, aperçu N6) ; « Complément à venir » (horloge figée) ; mentions du brouillon (B2, B3) ; traçabilité `joursFactures` ;
//    périmètre de l'assistante technique (`factures`, `facture`) ; droits ; concurrence.
//
// Montants : aucun calcul nouveau (cadrage, « Aucun calcul de montant nouveau ») ; la part d'une ligne est celle de
// l'échéancier (règle de Nelson du 05-12-2026 : « Une période incomplète (début ou fin en cours de période) est au prorata des
// jours de cette période, jamais des jours de l'année. » ; Q4 A du 06-12-2026, fraction mois par mois). Chaque attendu est
// recalculé par le témoin en décimal exact d'aides/facture-echeance.mjs et écrit à la main ; chaque test dit la lecture qu'il
// écarte.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, aides/base-modele.mjs, par le banc
// d'aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { describe, mock } from 'node:test';
import {
  ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, MENTION_REGULARISATION_DEFAUT, RAPPEL_FACTURE_COMPLEMENTAIRE, REFUS, TEXTES, banc, centimes, exact, fr,
} from './aides/facture-echeance.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot CR-S3 : facture complémentaire d’une ligne ajoutée dans une période déjà facturée d’un contrat récurrent (K-1b Q3 A) — échéancier, aperçu, création, dates, mentions, avoirs et abandon, droits, concurrence';

// Textes relevés dans le code du lot (contratsRecurrents/facturation.ts ; choix C6, à confirmer).
const DATE_FUTURE_COMPLEMENT = (jourFr) => `La facture complémentaire de cette échéance se crée à partir du ${jourFr} (premier jour facturé de ses lignes).`;
const detailCreation = (libelle, debutFr, finFr, complementaire) => `Origine CONTRAT_RECURRENT, contrat ${libelle}, échéance du ${debutFr} au ${finFr}${complementaire ? ', facture complémentaire' : ''}`;
const ecartPeriode = (debutFr, finFr, debutEchFr, finEchFr) => ({
  code: 'PERIODE_ECART_ECHEANCIER', message: `La période couverte (du ${debutFr} au ${finFr}) est plus courte que celle de l’échéancier (du ${debutEchFr} au ${finEchFr}).`,
});

const T2 = '2025-04-01';
const T3 = '2025-07-01';
const TRIMESTRIEL = (extra = {}) => ({ type: 'ABONNEMENT', periodiciteFacturationMois: 3, terme: 'A_ECHOIR', tauxRemise: null, ...extra });
const ligne = (designation, prix, extra = {}) => ({ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: prix, periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025', ...extra });
const rang = (numero) => Number(/-(\d+)$/.exec(numero)[1]);
const prefixe = (numero) => numero.replace(/\d+$/, '');
// Instant figé (Date seule) : le jour de la société (Europe/Paris) est celui de l'instant ; midi UTC, sans ambiguïté de fuseau.
const midi = (jourIso) => Date.parse(`${jourIso}T10:00:00.000Z`);

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('crs3');
    const annee = () => Number(b.jour.slice(0, 4));
    const periodeDe = async (contratId, debut, auth = b.par('SA')) => {
      const p = (await b.echeancier(contratId, auth)).periodes.find((x) => x.debut === debut);
      assert.ok(p, `période du ${debut} absente de l’échéancier`);
      return p;
    };
    const lignesVues = (p) => p.lignes.map((l) => [l.ligneId, l.debut, l.fin, centimes(l.montantHt), l.statutFacturation, l.montantFige]);
    const lisible = (f, numero = f.numero) => ({ id: f.id, numero, statut: numero ? 'EMISE' : 'BROUILLON' });
    // Contrat trimestriel de l'exemple : L1 (1 × 100,00 € par mois à 20 %), L2 (3 × 12,50 € par mois à 10 %), depuis le 01-01-2025.
    const contratExemple = (nom, { auth = b.par('SA'), lignes } = {}) => b.creerContrat({
      ...TRIMESTRIEL(), auth, lignes: lignes ?? [ligne(`TEST CR-S3 ${nom} L1`, '100'), ligne(`TEST CR-S3 ${nom} L2`, '12,50', { quantite: '3', tauxTva: '10' })],
    });
    // L3 de l'exemple : 1 × 45,55 € par mois à 20 %, ajoutée au 10-04-2025.
    const ajouterL3 = async (contratId, nom, { dateDebut = '10-04-2025', prix = '45,55', auth = b.par('SA') } = {}) => b.ok(b.ajouterLigne(contratId, ligne(`TEST CR-S3 ${nom} L3`, prix, { dateDebut }), auth), 201);
    const facturerEtEmettre = async (contratId, debut, corps = {}) => {
      const f = await b.facturer(contratId, debut, corps);
      const emise = await b.emise(f.id, corps.auth);
      return { ...f, numero: emise.numero };
    };
    const abandonner = (factureId, auth = b.par('SA')) => b.appeler('post', `/factures/${factureId}/abandon`, { motif: `TEST CR-S3 abandon ${b.suffixe()}` }, auth);
    const trace = (factureId, auth = b.par('SA')) => b.appeler('get', `/factures/${factureId}/tracabilite`, undefined, auth);
    const sousHorloge = async (instant, corps) => {
      mock.timers.enable({ apis: ['Date'], now: instant });
      try { return await corps(); } finally { mock.timers.reset(); }
    };

    // ==================================================================================================================
    // Exemple de la question K-1b Q3 (critère observable 1 du cadrage).
    // ==================================================================================================================

    // Premier test du fichier : ses factures, datées de 2025, sont les premières émises de la base (chronologie de la
    // numérotation, aides/facture-echeance.mjs) ; les tests suivants datent leurs factures du jour de la société.
    //
    // Abonnement trimestriel à échoir sans remise : L1, 1 × 100,00 € HT par mois à 20 % ; L2, 3 × 12,50 € HT par mois à 10 %. Le
    // 2e trimestre est facturé le 01-04-2025 (date prévue) et émis : 300,00 + 112,50 = 412,50 € HT, TVA 60,00 + 11,25 = 71,25 €,
    // TTC 483,75 €. Une ligne au 31-03-2025 est refusée (borne : 01-04-2025, premier jour de la dernière période facturée) ; L3,
    // 1 × 45,55 € HT par mois à 20 %, ajoutée au 10-04-2025, est admise.
    // Part de L3 du 10-04 au 30-06 : 45,55 × (21/30 + 1 + 1) = 45,55 × 2,7 = 122,985 → 122,99 € HT (demi-centime au-dessus).
    // Lectures écartées : arrondi au pair ou troncature (122,98) ; prorata des jours du trimestre (45,55 × 3 × 82/91 = 123,135… →
    // 123,14) ; prorata des jours de l'année (546,60 × 82/365 = 122,797… → 122,80, interdit par la règle du 05-12-2026) ; trimestre
    // entier (136,65) ; L3 comptée depuis le début de la période. TVA 20 % de 122,99 = 24,598 → 24,60 € (troncature : 24,59) ;
    // TTC 147,59 €. Total HT de la période en partie facturée : 412,50 figés + 122,99 calculés = 535,49 € (et non 412,50, montants
    // figés seuls, ni 549,15, trimestre recalculé entier).
    // 3e trimestre, L1, L2 et L3 entières : 300,00 + 112,50 + 136,65 = 549,15 € HT ; TVA 20 % de 436,65 = 87,33 € plus 10 % de
    // 112,50 = 11,25 €, soit 98,58 € ; TTC 647,73 €. Lectures écartées : L3 au prorata de son début (535,49), L3 absente (412,50),
    // TVA arrondie par ligne (60,00 + 27,33 + 11,25 = 98,58 : même valeur, non écartée ici, cas couvert par K-1b-1).
    test('exemple de K-1b Q3 : trimestre facturé le 01-04-2025 avec L1 et L2, L3 ajoutée le 10-04-2025 ; échéancier « Complément à facturer », aperçu de L3 seule (122,99 € HT), création refusée le 09-04 et admise le 10-04, journal, émission au numéro suivant, trimestre « Facturée » figé, trimestre suivant avec L1, L2 et L3 entières', async () => {
      const contrat = await contratExemple('exemple');
      const [L1, L2] = contrat.lignes;
      const t2 = await facturerEtEmettre(contrat.id, T2, { dateEmission: '01-04-2025', dateEcheance: '01-04-2025' });
      const origineAvant = { facture: await b.facture(t2.id), echeances: await b.echeancesDeFacture(t2.id), lignes: await b.lignesFacture(t2.id) };
      assert.deepEqual([origineAvant.facture.totalHt, origineAvant.facture.totalTva, origineAvant.facture.totalTtc, origineAvant.facture.dateEmission], ['412.50', '71.25', '483.75', '2025-04-01']);
      const avantL3 = await periodeDe(contrat.id, T2);
      assert.deepEqual([avantL3.statutFacturation, avantL3.montantsFiges, avantL3.montantsFigesEnPartie, avantL3.factures], ['FACTUREE', true, false, [lisible(t2)]]);

      // Borne de l'ajout (C4) : la veille du premier jour du trimestre facturé, refusée ; le 10-04, admise.
      await b.refuse(() => b.ajouterLigne(contrat.id, ligne('TEST CR-S3 exemple refusée', '45,55', { dateDebut: '31-03-2025' })), 409, REFUS.ligneAvantFacture('01-04-2025'), 'ligne au 31-03-2025');
      const L3 = await ajouterL3(contrat.id, 'exemple');

      // Échéancier (B1, B4) : période aux dates de l'échéancier calculé, montants figés de L1 et L2, calculés de L3.
      const p = await b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${contrat.id}/echeancier`), 200, 'échéancier').then((e) => e.periodes.find((x) => x.debut === T2));
      assert.deepEqual([p.debut, p.fin, p.dateFacturationPrevue, p.statutFacturation, p.montantsFiges, p.montantsFigesEnPartie, centimes(p.totalHt)],
        [T2, '2025-06-30', T2, 'COMPLEMENT_A_FACTURER', false, true, 53549n]);
      assert.deepEqual([p.facture, p.factures], [lisible(t2), [lisible(t2)]]);
      assert.deepEqual(lignesVues(p), [
        [L1.id, T2, '2025-06-30', 30000n, 'FACTUREE', true],
        [L2.id, T2, '2025-06-30', 11250n, 'FACTUREE', true],
        [L3.id, '2025-04-10', '2025-06-30', 12299n, 'A_FACTURER', false],
      ]);
      const suivante = await periodeDe(contrat.id, T3);
      assert.deepEqual([suivante.statutFacturation, suivante.montantsFigesEnPartie, suivante.factures, suivante.facture], ['A_FACTURER', false, [], null], 'trimestre suivant sans facture');

      // Aperçu : L3 seule, période couverte du 10-04 au 30-06, date au plus tôt 10-04, rappel sans refus.
      const apercu = await b.sansEcriture(() => b.apercu(contrat.id, T2), 200, 'aperçu de la facture complémentaire');
      assert.deepEqual([apercu.complementaire, apercu.dateAuPlusTot, apercu.statutFacturation], [true, '2025-04-10', 'COMPLEMENT_A_FACTURER']);
      assert.deepEqual(apercu.periode, { debut: T2, fin: '2025-06-30', dateFacturationPrevue: T2 }, 'la date prévue de la période reste celle de l’échéancier');
      assert.deepEqual([apercu.facture, apercu.factures], [lisible(t2), [lisible(t2)]]);
      assert.deepEqual(apercu.lignes.map((l) => [l.ligneId, l.designation, l.debut, l.fin, centimes(l.montantBaseHt), centimes(l.remiseHt), centimes(l.montantHt), centimes(l.totalTtc)]),
        [[L3.id, 'TEST CR-S3 exemple L3 du 10-04-2025 au 30-06-2025', '2025-04-10', '2025-06-30', 12299n, 0n, 12299n, 14759n]]);
      assert.equal(exact.abonnement({ prix: '45.55', debut: '2025-04-10', fin: '2025-06-30' }).ht, 12299n, 'témoin exact');
      assert.deepEqual([centimes(apercu.totalHt), centimes(apercu.totalTva), centimes(apercu.totalTtc)], [12299n, exact.tva(12299n, '20'), 14759n]);
      assert.deepEqual(apercu.ventilationTva.map((v) => [Number(v.tauxTva), centimes(v.totalHt), centimes(v.totalTva), centimes(v.totalTtc)]), [[20, 12299n, 2460n, 14759n]], 'une seule ventilation, celle de L3');
      assert.deepEqual(apercu.mentions, { periodeDebut: '2025-04-10', periodeFin: '2025-06-30', datePrestation: '2025-06-30' });
      assert.deepEqual(apercu.alertes.filter((a) => ['FACTURE_COMPLEMENTAIRE', 'DEJA_FACTUREE', 'DATE_PREVUE_FUTURE'].includes(a.code)),
        [{ code: 'FACTURE_COMPLEMENTAIRE', message: RAPPEL_FACTURE_COMPLEMENTAIRE }], 'rappel sans refus ; ni « déjà facturée » ni date future');

      // Création : refusée datée du 09-04-2025 (C2, B2), admise datée du 10-04-2025.
      await b.refuse(() => b.creer(contrat.id, T2, { dateEmission: '09-04-2025', dateEcheance: '09-04-2025', totalHtAttendu: 122.99 }), 400, REFUS.avantDateComplement('10-04-2025'), 'facture complémentaire datée du 09-04-2025');
      const creee = await b.ok(b.creer(contrat.id, T2, { dateEmission: '10-04-2025', dateEcheance: '10-04-2025', totalHtAttendu: 122.99 }), 201);
      const f = await b.facture(creee.id);
      assert.deepEqual([f.type, f.statut, f.numero, f.origine, f.contratRecurrentId, f.echeanceDebut, f.periodeDebut, f.periodeFin, f.datePrestation, f.dateEmission, f.totalHt, f.totalTva, f.totalTtc],
        ['FACTURE', 'BROUILLON', null, 'CONTRAT_RECURRENT', contrat.id, T2, '2025-04-10', '2025-06-30', '2025-06-30', '2025-04-10', '122.99', '24.60', '147.59']);
      assert.deepEqual((await b.lignesFacture(creee.id)).map((l) => [l.designation, l.quantite, l.prixUnitaireHt, l.tauxTva, l.totalHt, l.totalTtc]),
        [['TEST CR-S3 exemple L3 du 10-04-2025 au 30-06-2025', '1.000', '122.99', '20.00', '122.99', '147.59']]);
      assert.deepEqual((await b.ventilation(creee.id)), [{ tauxTva: '20.00', totalHt: '122.99', totalTva: '24.60', totalTtc: '147.59' }]);
      assert.deepEqual((await b.echeancesDeFacture(creee.id)).map((e) => [e.contratRecurrentLigneId, e.periodeDebut, e.periodeFin, e.dateFacturationPrevue, e.debut, e.fin, e.montantBaseHt, e.remiseHt, e.montantHt, e.annulee]),
        [[L3.id, T2, '2025-06-30', '2025-04-10', '2025-04-10', '2025-06-30', '122.99', '0.00', '122.99', false]], 'échéance de L3, date au plus tôt écrite (C2)');
      assert.deepEqual((await b.journalEnBase(creee.id)).map((j) => [j.action, j.detail, j.acteurId]), [['CREATION_BROUILLON', detailCreation(contrat.libelle, '01-04-2025', '30-06-2025', true), b.secours.id]]);
      assert.deepEqual((await b.journalEnBase(t2.id)).filter((j) => j.action === 'CREATION_BROUILLON').map((j) => j.detail), [detailCreation(contrat.libelle, '01-04-2025', '30-06-2025', false)], 'facture d’origine : sans la mention');
      assert.deepEqual({ facture: await b.facture(t2.id), echeances: await b.echeancesDeFacture(t2.id), lignes: await b.lignesFacture(t2.id) }, origineAvant, 'facture d’origine inchangée');
      const brouillonVu = await periodeDe(contrat.id, T2);
      assert.deepEqual([brouillonVu.statutFacturation, brouillonVu.factures], ['BROUILLON', [lisible(t2), lisible(creee, null)]], 'toutes les lignes figées, un brouillon : « Brouillon »');

      // Émission au numéro suivant ; période « Facturée », figée (B1 : début = clé, fin la plus tardive, date prévue la plus ancienne).
      const emise = await b.emise(creee.id);
      assert.deepEqual([prefixe(emise.numero), rang(emise.numero)], [prefixe(t2.numero), rang(t2.numero) + 1], 'numéro suivant, sans trou');
      const figee = await periodeDe(contrat.id, T2);
      assert.deepEqual([figee.debut, figee.fin, figee.dateFacturationPrevue, figee.statutFacturation, figee.montantsFiges, figee.montantsFigesEnPartie, centimes(figee.totalHt)],
        [T2, '2025-06-30', T2, 'FACTUREE', true, false, 53549n]);
      assert.deepEqual([figee.facture, figee.factures], [lisible(t2), [lisible(t2), lisible(creee, emise.numero)]], 'factures dans l’ordre de leur création');
      assert.deepEqual(lignesVues(figee), [
        [L1.id, T2, '2025-06-30', 30000n, 'FACTUREE', true],
        [L2.id, T2, '2025-06-30', 11250n, 'FACTUREE', true],
        [L3.id, '2025-04-10', '2025-06-30', 12299n, 'FACTUREE', true],
      ]);
      const pdf = await b.pdf(creee.id);
      // Texte lu du PDF (désignation repliée dans sa colonne : « … L3 du 1 période 122,99 € 20 % 122,99 € 10-04-2025 au 30-06-2025 »).
      for (const attendu of [TEXTES.periodeCouverte('10-04-2025', '30-06-2025'), TEXTES.datePrestation('30-06-2025'), 'TEST CR-S3 exemple L3 du 1 période 122,99 € 20 % 122,99 € 10-04-2025 au 30-06-2025',
        'Total HT : 122,99 €', 'TVA 20 % sur 122,99 € : 24,60 €', 'Total TTC : 147,59 €', `FACTURE ${emise.numero} Émise le 10-04-2025`]) assert.ok(pdf.includes(attendu), `PDF : « ${attendu} »`);
      assert.ok(!pdf.includes('TEST CR-S3 exemple L1'), 'PDF : L1 absente de la facture complémentaire');
      await b.refuse(() => b.creer(contrat.id, T2, { totalHtAttendu: 0 }), 409, REFUS.dejaFacturee, 'trimestre entièrement facturé');

      // 3e trimestre : facture ordinaire, L1, L2 et L3 entières.
      const apercuT3 = await b.ok(b.apercu(contrat.id, T3));
      assert.deepEqual([apercuT3.complementaire, apercuT3.dateAuPlusTot, apercuT3.factures, apercuT3.alertes.some((a) => a.code === 'FACTURE_COMPLEMENTAIRE')], [false, T3, [], false]);
      const t3 = await b.facturer(contrat.id, T3, { dateEmission: '01-07-2025', dateEcheance: '01-07-2025' });
      const f3 = await b.facture(t3.id);
      assert.deepEqual([f3.periodeDebut, f3.periodeFin, f3.totalHt, f3.totalTva, f3.totalTtc], [T3, '2025-09-30', '549.15', '98.58', '647.73']);
      assert.deepEqual((await b.echeancesDeFacture(t3.id)).map((e) => [e.contratRecurrentLigneId, e.debut, e.fin, e.dateFacturationPrevue, e.montantHt]).sort(),
        [[L1.id, T3, '2025-09-30', T3, '300.00'], [L2.id, T3, '2025-09-30', T3, '112.50'], [L3.id, T3, '2025-09-30', T3, '136.65']].sort());
      assert.deepEqual((await b.journalEnBase(t3.id)).map((j) => j.detail), [detailCreation(contrat.libelle, '01-07-2025', '30-09-2025', false)]);
    });

    // ==================================================================================================================
    // Dates de la facture complémentaire (N7 du contrôle du cadrage).
    // ==================================================================================================================

    // Terme échu : la date prévue de la période est sa fin (30-06-2025), et reste la borne de la facture complémentaire (C2 : le
    // plus tardif de la date prévue et du premier jour facturé, 10-04) : aperçu `dateAuPlusTot` 30-06, création refusée le 29-06
    // au texte de la date prévue (la date au plus tôt n'est pas le premier jour facturé), admise le 30-06 ; échéance écrite au
    // 30-06 ; brouillon : la date de la facture au 29-06 refusée au même texte. La borne de l'ajout reste le premier jour de la
    // période (31-03 refusé). Montant de L3 : 45,55 × 2,7 = 122,985 → 122,99 € HT (mêmes lectures écartées que l'exemple).
    // Écarte : une date au plus tôt au premier jour facturé seul (10-04 admis, facture avant la fin de la période échue) ; le texte
    // de la facture complémentaire pour une borne qui est la date prévue.
    test('terme échu : la borne de l’ajout reste le premier jour de la période, et la date au plus tôt de la facture complémentaire est la date prévue (fin de période, 30-06-2025), à la création comme sur le brouillon', async () => {
      const contrat = await b.creerContrat({ ...TRIMESTRIEL({ terme: 'ECHU' }), lignes: [ligne('TEST CR-S3 échu L1', '100')] });
      const t2 = await facturerEtEmettre(contrat.id, T2);
      assert.equal((await b.echeancesDeFacture(t2.id))[0].dateFacturationPrevue, '2025-06-30');
      await b.refuse(() => b.ajouterLigne(contrat.id, ligne('TEST CR-S3 échu refusée', '45,55', { dateDebut: '31-03-2025' })), 409, REFUS.ligneAvantFacture('01-04-2025'), 'terme échu : ligne au 31-03-2025');
      const L3 = await ajouterL3(contrat.id, 'échu');
      const p = await periodeDe(contrat.id, T2);
      assert.deepEqual([p.dateFacturationPrevue, p.statutFacturation, lignesVues(p).at(-1)], ['2025-06-30', 'COMPLEMENT_A_FACTURER', [L3.id, '2025-04-10', '2025-06-30', 12299n, 'A_FACTURER', false]]);
      const apercu = await b.ok(b.apercu(contrat.id, T2));
      assert.deepEqual([apercu.complementaire, apercu.dateAuPlusTot, apercu.periode.dateFacturationPrevue, apercu.mentions], [true, '2025-06-30', '2025-06-30', { periodeDebut: '2025-04-10', periodeFin: '2025-06-30', datePrestation: '2025-06-30' }]);
      await b.refuse(() => b.creer(contrat.id, T2, { dateEmission: '29-06-2025', dateEcheance: '29-06-2025', totalHtAttendu: 122.99 }), 400, REFUS.avantDatePrevue('30-06-2025'), 'terme échu : facture complémentaire du 29-06-2025');
      const creee = await b.ok(b.creer(contrat.id, T2, { dateEmission: '30-06-2025', dateEcheance: '30-06-2025', totalHtAttendu: 122.99 }), 201);
      assert.deepEqual((await b.echeancesDeFacture(creee.id)).map((e) => [e.dateFacturationPrevue, e.debut, e.fin, e.montantHt]), [['2025-06-30', '2025-04-10', '2025-06-30', '122.99']]);
      await b.refuse(() => b.modifierBrouillon(creee.id, { dateEmission: '29-06-2025', dateEcheance: '29-06-2025' }), 400, REFUS.avantDatePrevue('30-06-2025'), 'terme échu : brouillon daté du 29-06-2025');
    });

    // Deux lignes ajoutées (N7) : L4 au 20-05-2025, puis L5 au 10-04-2025 (ajoutée après, et plus tôt) ; la facture d'origine du
    // trimestre porte L1. La facture complémentaire porte L4 et L5 : sa date au plus tôt est le plus petit premier jour facturé,
    // 10-04 (et non le 20-05, ni le début de la première ligne ajoutée) ; période couverte du 10-04 au 30-06 ; les deux échéances
    // portent la date au plus tôt du 10-04 ; sur le brouillon, la date du 09-04 est refusée au texte de la facture complémentaire.
    // Montants : L4, 1 × 31,00 € du 20-05 au 30-06 : 31 × (12/31 + 1) = 43,00 € ; L5, 1 × 10,00 € du 10-04 : 10 × 2,7 = 27,00 € ;
    // 70,00 € HT, TVA 14,00 €, TTC 84,00 €. Lectures écartées : les deux lignes depuis le 10-04 (31 × 2,7 + 27 = 110,70) ou depuis
    // le début du trimestre (93 + 30 = 123,00) ; une seule ligne (43,00 ou 27,00).
    test('facture complémentaire de deux lignes : date au plus tôt et période couverte au plus petit premier jour facturé (10-04-2025), et non au premier de la liste ni au plus tardif ; 70,00 € HT', async () => {
      const contrat = await b.creerContrat({ ...TRIMESTRIEL(), lignes: [ligne('TEST CR-S3 deux L1', '100')] });
      const t2 = await facturerEtEmettre(contrat.id, T2);
      const L4 = await b.ok(b.ajouterLigne(contrat.id, ligne('TEST CR-S3 deux L4', '31', { dateDebut: '20-05-2025' })), 201);
      const L5 = await b.ok(b.ajouterLigne(contrat.id, ligne('TEST CR-S3 deux L5', '10', { dateDebut: '10-04-2025' })), 201);
      const p = await periodeDe(contrat.id, T2);
      assert.deepEqual([p.statutFacturation, p.factures, centimes(p.totalHt)], ['COMPLEMENT_A_FACTURER', [lisible(t2)], 37000n]);
      const apercu = await b.ok(b.apercu(contrat.id, T2));
      assert.deepEqual([apercu.dateAuPlusTot, apercu.mentions, centimes(apercu.totalHt), centimes(apercu.totalTva), centimes(apercu.totalTtc)],
        ['2025-04-10', { periodeDebut: '2025-04-10', periodeFin: '2025-06-30', datePrestation: '2025-06-30' }, 7000n, 1400n, 8400n]);
      assert.deepEqual(apercu.lignes.map((l) => [l.ligneId, l.debut, centimes(l.montantHt)]).sort(), [[L4.id, '2025-05-20', 4300n], [L5.id, '2025-04-10', 2700n]].sort());
      await b.refuse(() => b.creer(contrat.id, T2, { dateEmission: '09-04-2025', dateEcheance: '09-04-2025', totalHtAttendu: 70 }), 400, REFUS.avantDateComplement('10-04-2025'), 'deux lignes : datée du 09-04-2025');
      const creee = await b.ok(b.creer(contrat.id, T2, { dateEmission: '10-04-2025', dateEcheance: fr(b.jour), totalHtAttendu: 70 }), 201);
      const f = await b.facture(creee.id);
      assert.deepEqual([f.periodeDebut, f.periodeFin, f.datePrestation, f.totalHt], ['2025-04-10', '2025-06-30', '2025-06-30', '70.00']);
      assert.deepEqual((await b.echeancesDeFacture(creee.id)).map((e) => [e.contratRecurrentLigneId, e.dateFacturationPrevue, e.debut, e.fin, e.montantHt]),
        [[L5.id, '2025-04-10', '2025-04-10', '2025-06-30', '27.00'], [L4.id, '2025-04-10', '2025-05-20', '2025-06-30', '43.00']]);
      await b.refuse(() => b.modifierBrouillon(creee.id, { dateEmission: '09-04-2025' }), 400, REFUS.avantDateComplement('10-04-2025'), 'deux lignes : brouillon daté du 09-04-2025');
      const modifie = await b.ok(b.modifierBrouillon(creee.id, { dateEmission: fr(b.jour) }));
      assert.deepEqual(modifie.avertissements, [], 'période couverte égale aux jours facturés : aucun avertissement');
    });

    // Facture d'origine encore brouillon (N7) : la période porte deux brouillons ; chacun s'émet, dans l'ordre choisi (ici la
    // facture complémentaire d'abord), et prend le numéro suivant, sans trou ; la chronologie de la numérotation s'applique à la
    // date de chaque facture : la facture complémentaire datée du 10-04-2025, émise après une facture du jour, est refusée (409,
    // sans numéro), puis, redatée du jour, émise. Échéancier : « Complément à facturer » avec le brouillon d'origine, puis
    // « Brouillon » (deux brouillons), puis « Facturée » ; `factures` dans l'ordre de création, et non de numérotation. Écarte une
    // facture complémentaire qui exigerait l'émission de la facture d'origine, et une numérotation suivant l'ordre de création.
    test('facture d’origine encore brouillon : deux brouillons de la période, émis dans l’ordre choisi aux numéros suivants, chronologie de la numérotation appliquée à la date de chacun', async () => {
      const contrat = await contratExemple('origine brouillon');
      const origine = await b.facturer(contrat.id, T2);
      const L3 = await ajouterL3(contrat.id, 'origine brouillon');
      const p = await periodeDe(contrat.id, T2);
      assert.deepEqual([p.statutFacturation, p.factures, lignesVues(p).map((l) => l[4])], ['COMPLEMENT_A_FACTURER', [lisible(origine, null)], ['BROUILLON', 'BROUILLON', 'A_FACTURER']]);
      const complement = await b.ok(b.creer(contrat.id, T2, { dateEmission: '10-04-2025', dateEcheance: '10-04-2025', totalHtAttendu: 122.99 }), 201);
      assert.deepEqual((await b.journalEnBase(complement.id)).map((j) => j.detail), [detailCreation(contrat.libelle, '01-04-2025', '30-06-2025', true)], 'complémentaire, même si l’origine est un brouillon');
      const deux = await periodeDe(contrat.id, T2);
      assert.deepEqual([deux.statutFacturation, deux.montantsFiges, deux.factures], ['BROUILLON', true, [lisible(origine, null), lisible(complement, null)]]);
      const temoin = await b.emise((await b.factureHorsAffaire()).id);
      const sequence = await b.sequence(annee());
      await b.refuse(() => b.emettre(complement.id), 409, REFUS.chronologie(fr(b.jour)), 'facture complémentaire datée du 10-04-2025 après une facture du jour');
      assert.equal(await b.sequence(annee()), sequence, 'aucun numéro consommé');
      await b.ok(b.modifierBrouillon(complement.id, { dateEmission: fr(b.jour), dateEcheance: fr(b.jour) }));
      const c = await b.emise(complement.id);
      const o = await b.emise(origine.id);
      assert.deepEqual([rang(c.numero), rang(o.numero)], [rang(temoin.numero) + 1, rang(temoin.numero) + 2], 'numéros dans l’ordre d’émission, sans trou');
      const fin = await periodeDe(contrat.id, T2);
      assert.deepEqual([fin.statutFacturation, fin.facture, fin.factures], ['FACTUREE', lisible(origine, o.numero), [lisible(origine, o.numero), lisible(complement, c.numero)]]);
      assert.deepEqual(lignesVues(fin).map((l) => [l[0], l[4]]), [[contrat.lignes[0].id, 'FACTUREE'], [contrat.lignes[1].id, 'FACTUREE'], [L3.id, 'FACTUREE']]);
    });

    // B1 du contrôle du cadrage (le test de la borne du bloc civil s'inverse) : trimestriel à 3 % de remise, L1 de 100,00 € HT par
    // mois close au 20-05-2025 ; le trimestre, tronqué du 01-04 au 20-05, est facturé et émis : 100 × (1 + 20/31) × 0,97 =
    // 159,5806… → 159,58 € HT. L2, 100,00 € HT par mois au 21-05-2025, est admise (borne : 01-04). Échéancier : période en partie
    // facturée aux dates de l'échéancier calculé (fin 30-06), L1 figée, L2 calculée : 100 × (11/31 + 1) × 0,97 = 131,4193… →
    // 131,42 € HT (base 135,48 €, remise 4,06 €). Facture complémentaire du 21-05 au 30-06 ; la facture d'origine garde sa période
    // (01-04 au 20-05) et son échéance (fin 20-05). Une fois facturée, la période est figée : début 01-04 (clé), fin 30-06 (la
    // plus tardive des `periodeFin`), date prévue 01-04 (la plus ancienne), 159,58 + 131,42 = 291,00 € HT. Le 3e trimestre porte L2
    // entière, 3 × 100 × 0,97 = 291,00 € HT. Lectures écartées pour L2 : prorata des jours du trimestre (291 × 41/91 = 131,11) ;
    // des jours de l'année (1 200 × 41/365 × 0,97 = 130,75) ; mois de 30 jours (100 × (11/30 + 1) × 0,97 = 132,57) ; sans remise
    // (135,48) ; le trimestre entier (291,00). Pour la période figée : fin de la première échéance (20-05), date prévue de la
    // facture complémentaire (21-05).
    test('B1 : trimestre tronqué au 20-05-2025 et facturé, ligne au 21-05-2025 admise ; facture complémentaire du 21-05 au 30-06 (131,42 € HT), facture d’origine inchangée, période figée du 01-04 au 30-06 (291,00 € HT)', async () => {
      const contrat = await b.creerContrat({ ...TRIMESTRIEL({ tauxRemise: '3' }), lignes: [ligne('TEST CR-S3 B1 L1', '100')] });
      await b.ok(b.cloturerLigne(contrat.id, contrat.lignes[0].id, '20-05-2025'));
      const t2 = await facturerEtEmettre(contrat.id, T2);
      const origineAvant = { facture: await b.facture(t2.id), echeances: await b.echeancesDeFacture(t2.id) };
      assert.deepEqual([origineAvant.facture.periodeDebut, origineAvant.facture.periodeFin, origineAvant.facture.totalHt, origineAvant.echeances.map((e) => e.periodeFin)], [T2, '2025-05-20', '159.58', ['2025-05-20']]);
      const L2 = await b.ok(b.ajouterLigne(contrat.id, ligne('TEST CR-S3 B1 L2', '100', { dateDebut: '21-05-2025' })), 201);
      const partielle = await periodeDe(contrat.id, T2);
      assert.deepEqual([partielle.debut, partielle.fin, partielle.dateFacturationPrevue, partielle.statutFacturation, partielle.montantsFiges, partielle.montantsFigesEnPartie, centimes(partielle.totalHt)],
        [T2, '2025-06-30', T2, 'COMPLEMENT_A_FACTURER', false, true, 29100n]);
      assert.deepEqual(lignesVues(partielle), [[contrat.lignes[0].id, T2, '2025-05-20', 15958n, 'FACTUREE', true], [L2.id, '2025-05-21', '2025-06-30', 13142n, 'A_FACTURER', false]]);
      assert.equal(exact.abonnement({ prix: '100', taux: '3', debut: '2025-05-21', fin: '2025-06-30' }).ht, 13142n, 'témoin exact');
      const apercu = await b.ok(b.apercu(contrat.id, T2));
      assert.deepEqual([apercu.dateAuPlusTot, apercu.mentions], ['2025-05-21', { periodeDebut: '2025-05-21', periodeFin: '2025-06-30', datePrestation: '2025-06-30' }]);
      assert.deepEqual(apercu.lignes.map((l) => [l.ligneId, centimes(l.montantBaseHt), centimes(l.remiseHt), centimes(l.montantHt)]), [[L2.id, 13548n, 406n, 13142n]]);
      const complement = await b.facturer(contrat.id, T2);
      const f = await b.facture(complement.id);
      assert.deepEqual([f.periodeDebut, f.periodeFin, f.datePrestation, f.totalHt], ['2025-05-21', '2025-06-30', '2025-06-30', '131.42']);
      assert.deepEqual((await b.echeancesDeFacture(complement.id)).map((e) => [e.periodeDebut, e.periodeFin, e.dateFacturationPrevue, e.debut, e.fin, e.montantBaseHt, e.remiseHt, e.montantHt]),
        [[T2, '2025-06-30', '2025-05-21', '2025-05-21', '2025-06-30', '135.48', '4.06', '131.42']]);
      // Mentions du brouillon (C3) : début avancé au 15-05, plus court que l'échéancier et plus long que les jours facturés :
      // avertissement ; rétabli au 21-05 : aucun.
      assert.deepEqual((await b.ok(b.modifierBrouillon(complement.id, { periodeDebut: '15-05-2025' }))).avertissements, [ecartPeriode('15-05-2025', '30-06-2025', '01-04-2025', '30-06-2025')]);
      assert.deepEqual((await b.ok(b.modifierBrouillon(complement.id, { periodeDebut: '21-05-2025' }))).avertissements, []);
      await b.emise(complement.id);
      assert.deepEqual({ facture: await b.facture(t2.id), echeances: await b.echeancesDeFacture(t2.id) }, origineAvant, 'facture d’origine et son échéance inchangées');
      const echeancier = await b.echeancier(contrat.id);
      assert.equal(echeancier.ecartConcordance, null);
      const figee = echeancier.periodes.find((x) => x.debut === T2);
      assert.deepEqual([figee.debut, figee.fin, figee.dateFacturationPrevue, figee.statutFacturation, figee.montantsFiges, figee.montantsFigesEnPartie, centimes(figee.totalHt)],
        [T2, '2025-06-30', T2, 'FACTUREE', true, false, 29100n]);
      assert.deepEqual(lignesVues(figee), [[contrat.lignes[0].id, T2, '2025-05-20', 15958n, 'FACTUREE', true], [L2.id, '2025-05-21', '2025-06-30', 13142n, 'FACTUREE', true]]);
      const t3 = await b.facturer(contrat.id, T3);
      assert.equal((await b.facture(t3.id)).totalHt, '291.00');
      assert.deepEqual((await b.lignesFacture(t3.id)).map((l) => l.designation), ['TEST CR-S3 B1 L2 du 01-07-2025 au 30-09-2025']);
    });

    // B1 du contrôle du cadrage, période toute figée : `fin` = la plus tardive des `periodeFin` de ses échéances vivantes, et non
    // la fin de l'échéancier calculé. Trimestriel à 3 % de remise, L1 de 100,00 € HT par mois close au 20-05-2025 ; le trimestre,
    // tronqué du 01-04 au 20-05, est facturé et émis (159,58 € HT, comme le test B1). L2, 100,00 € HT par mois, ajoutée au
    // 01-07-2025 (trimestre suivant) et close au 30-09-2025 : l'échéancier calculé allonge le 2e trimestre jusqu'au 30-06 (fin du
    // bloc), mais aucune de ses lignes n'est sans facture : la période reste figée du 01-04 au 20-05 (fin de son échéance),
    // « Facturée », 159,58 € HT, sans écart de concordance ; le 3e trimestre porte L2 entière, 3 × 100 × 0,97 = 291,00 € HT.
    // Écarte : la fin de l'échéancier calculé (30-06) pour une période toute figée ; un écart de concordance signalé à tort (fin
    // de période différente, montants égaux) ; une facture complémentaire proposée pour une période sans ligne à facturer.
    test('B1, période toute figée : trimestre tronqué au 20-05-2025 et facturé, ligne ajoutée au trimestre suivant ; la période garde la fin de son échéance (20-05-2025, et non 30-06-2025), 159,58 € HT, sans écart de concordance', async () => {
      const contrat = await b.creerContrat({ ...TRIMESTRIEL({ tauxRemise: '3' }), lignes: [ligne('TEST CR-S3 B1 figée L1', '100')] });
      await b.ok(b.cloturerLigne(contrat.id, contrat.lignes[0].id, '20-05-2025'));
      const t2 = await facturerEtEmettre(contrat.id, T2);
      const avant = await periodeDe(contrat.id, T2);
      assert.deepEqual([avant.debut, avant.fin, avant.statutFacturation, centimes(avant.totalHt)], [T2, '2025-05-20', 'FACTUREE', 15958n]);
      const L2 = await b.ok(b.ajouterLigne(contrat.id, ligne('TEST CR-S3 B1 figée L2', '100', { dateDebut: '01-07-2025' })), 201);
      await b.ok(b.cloturerLigne(contrat.id, L2.id, '30-09-2025'));
      const echeancier = await b.echeancier(contrat.id);
      assert.equal(echeancier.ecartConcordance, null, 'aucun écart de concordance');
      const p = echeancier.periodes.find((x) => x.debut === T2);
      assert.deepEqual([p.debut, p.fin, p.dateFacturationPrevue, p.statutFacturation, p.montantsFiges, p.montantsFigesEnPartie, centimes(p.totalHt), p.factures],
        [T2, '2025-05-20', T2, 'FACTUREE', true, false, 15958n, [lisible(t2)]]);
      assert.deepEqual(lignesVues(p), [[contrat.lignes[0].id, T2, '2025-05-20', 15958n, 'FACTUREE', true]]);
      const suivante = echeancier.periodes.find((x) => x.debut === T3);
      assert.deepEqual([suivante.fin, suivante.statutFacturation, centimes(suivante.totalHt), lignesVues(suivante)],
        ['2025-09-30', 'A_FACTURER', 29100n, [[L2.id, T3, '2025-09-30', 29100n, 'A_FACTURER', false]]]);
      await b.refuse(() => b.creer(contrat.id, T2, { totalHtAttendu: 0 }), 409, REFUS.dejaFacturee, '2e trimestre tout facturé');
    });

    // B1 du contrôle du cadrage, période toute figée, terme échu : `dateFacturationPrevue` = la plus ancienne des dates de ses
    // échéances vivantes, et non celle de l'échéancier calculé. Trimestriel à terme échu, sans remise, L1 de 100,00 € HT par mois
    // close au 20-05-2025 : le trimestre, tronqué du 01-04 au 20-05, a pour date prévue sa fin, le 20-05-2025 ; il est facturé et
    // émis : 100 × (1 + 20/31) = 164,516… → 164,52 € HT. L2, ajoutée au 01-07-2025 et close au 30-09-2025, allonge le trimestre
    // calculé jusqu'au 30-06, de date prévue 30-06 : la période figée garde le 20-05-2025 pour fin et pour date prévue. Écarte la
    // date prévue (30-06) et la fin (30-06) de l'échéancier calculé ; un montant changé (arrondi au pair ou troncature : 164,51).
    test('B1, période toute figée à terme échu : la période garde la date prévue et la fin de son échéance (20-05-2025, et non 30-06-2025) quand une ligne ajoutée au trimestre suivant allonge l’échéancier calculé ; 164,52 € HT', async () => {
      const contrat = await b.creerContrat({ ...TRIMESTRIEL({ terme: 'ECHU' }), lignes: [ligne('TEST CR-S3 B1 échu L1', '100')] });
      await b.ok(b.cloturerLigne(contrat.id, contrat.lignes[0].id, '20-05-2025'));
      const t2 = await facturerEtEmettre(contrat.id, T2);
      assert.deepEqual((await b.echeancesDeFacture(t2.id)).map((e) => [e.periodeFin, e.dateFacturationPrevue, e.montantHt]), [['2025-05-20', '2025-05-20', '164.52']]);
      assert.equal(exact.abonnement({ prix: '100', debut: '2025-04-01', fin: '2025-05-20' }).ht, 16452n, 'témoin exact');
      const L2 = await b.ok(b.ajouterLigne(contrat.id, ligne('TEST CR-S3 B1 échu L2', '100', { dateDebut: '01-07-2025' })), 201);
      await b.ok(b.cloturerLigne(contrat.id, L2.id, '30-09-2025'));
      const echeancier = await b.echeancier(contrat.id);
      assert.equal(echeancier.ecartConcordance, null, 'aucun écart de concordance');
      const p = echeancier.periodes.find((x) => x.debut === T2);
      assert.deepEqual([p.debut, p.fin, p.dateFacturationPrevue, p.statutFacturation, p.montantsFiges, centimes(p.totalHt)], [T2, '2025-05-20', '2025-05-20', 'FACTUREE', true, 16452n]);
      const suivante = echeancier.periodes.find((x) => x.debut === T3);
      assert.deepEqual([suivante.fin, suivante.dateFacturationPrevue, centimes(suivante.totalHt)], ['2025-09-30', '2025-09-30', 30000n]);
    });

    // B1 du contrôle du cadrage, période en partie facturée : chaque ligne d'une facture vivante garde les montants et les dates
    // de son échéance (`montantFige`), même si le contrat a changé depuis, et une échéance vivante dont la ligne a quitté la
    // période calculée reste listée. Le changement n'est possible qu'en SQL (dérive simulée : déclencheur
    // `ligne_contrat_recurrent_figee` désactivé le temps d'une transaction, comme le test V-1 de
    // contrats-recurrents-facture-echeance.test.mjs). Trimestriel sans remise : L1 de 100,00 € et L2 de 50,00 € HT par mois
    // depuis le 01-01-2025 ; 2e trimestre facturé en brouillon (L1 300,00, L2 150,00) ; L3 de 45,55 € HT par mois au 10-04-2025
    // (122,99 € HT, calculée). Dérive : prix de L1 porté à 120,00 € (recalculé : 360,00 €) et début de L2 porté au 01-07-2025 (L2
    // hors du 2e trimestre calculé). Échéancier : L1 figée à 300,00 €, L3 calculée à 122,99 €, L2 figée à 150,00 € (après les
    // lignes calculées), total 572,99 € HT ; écart de concordance signalé. Lectures écartées : L1 au prix du contrat (360,00 €,
    // total 632,99) ; L2 omise (total 422,99) ; l'une et l'autre (482,99) ; les seuls montants figés (450,00) ; les seuls
    // montants calculés (122,99). Contrat rétabli : plus d'écart, mêmes montants.
    test('B1, période en partie facturée : les lignes facturées gardent les montants de leur échéance (300,00 € et 150,00 €) malgré un contrat changé en SQL, la ligne sortie de la période reste listée ; total 572,99 € HT avec l’écart de concordance', async () => {
      const contrat = await b.creerContrat({ ...TRIMESTRIEL(), lignes: [ligne('TEST CR-S3 dérive L1', '100'), ligne('TEST CR-S3 dérive L2', '50')] });
      const [L1, L2] = contrat.lignes;
      const origine = await b.facturer(contrat.id, T2);
      const L3 = await ajouterL3(contrat.id, 'dérive');
      const deriver = async (prixL1, debutL2) => {
        const connexion = await b.pool.connect();
        try {
          await connexion.query('BEGIN');
          await connexion.query('ALTER TABLE "ContratRecurrentLigne" DISABLE TRIGGER ligne_contrat_recurrent_figee');
          await connexion.query('UPDATE "ContratRecurrentLigne" SET "prixUnitaireHt" = $1 WHERE "id" = $2', [prixL1, L1.id]);
          await connexion.query('UPDATE "ContratRecurrentLigne" SET "dateDebut" = $1 WHERE "id" = $2', [debutL2, L2.id]);
          await connexion.query('ALTER TABLE "ContratRecurrentLigne" ENABLE TRIGGER ligne_contrat_recurrent_figee');
          await connexion.query('COMMIT');
        } catch (erreur) {
          await connexion.query('ROLLBACK');
          throw erreur;
        } finally { connexion.release(); }
        const { rows } = await b.sql.query(`SELECT tgenabled FROM pg_trigger WHERE tgname = 'ligne_contrat_recurrent_figee'`);
        assert.deepEqual(rows, [{ tgenabled: 'O' }], 'déclencheur des lignes rétabli');
      };
      const avant = await periodeDe(contrat.id, T2);
      assert.deepEqual([avant.statutFacturation, centimes(avant.totalHt), lignesVues(avant)], ['COMPLEMENT_A_FACTURER', 57299n, [
        [L1.id, T2, '2025-06-30', 30000n, 'BROUILLON', true], [L2.id, T2, '2025-06-30', 15000n, 'BROUILLON', true], [L3.id, '2025-04-10', '2025-06-30', 12299n, 'A_FACTURER', false],
      ]]);
      await deriver('120.00', '2025-07-01');
      try {
        const echeancier = await b.echeancier(contrat.id);
        assert.match(echeancier.ecartConcordance ?? '', /^Les montants déjà facturés de ce contrat ne concordent plus avec son échéancier \(ligne « TEST CR-S3 dérive L[12] », période commençant le 01-04-2025\) : /);
        const p = echeancier.periodes.find((x) => x.debut === T2);
        assert.deepEqual([p.debut, p.fin, p.statutFacturation, p.montantsFiges, p.montantsFigesEnPartie, centimes(p.totalHt), p.factures],
          [T2, '2025-06-30', 'COMPLEMENT_A_FACTURER', false, true, 57299n, [lisible(origine, null)]]);
        assert.deepEqual(lignesVues(p), [
          [L1.id, T2, '2025-06-30', 30000n, 'BROUILLON', true],
          [L3.id, '2025-04-10', '2025-06-30', 12299n, 'A_FACTURER', false],
          [L2.id, T2, '2025-06-30', 15000n, 'BROUILLON', true],
        ], 'L1 et L2 aux montants de leur échéance ; L2, hors de la période calculée, après les lignes calculées');
        assert.deepEqual(p.lignes.map((l) => [l.ligneId, centimes(l.montantBaseHt), centimes(l.remiseHt)]), [[L1.id, 30000n, 0n], [L3.id, 12299n, 0n], [L2.id, 15000n, 0n]]);
      } finally {
        await deriver('100.00', '2025-01-01');
      }
      const retabli = await b.echeancier(contrat.id);
      assert.equal(retabli.ecartConcordance, null, 'contrat rétabli : plus d’écart');
      const p = retabli.periodes.find((x) => x.debut === T2);
      assert.deepEqual([centimes(p.totalHt), lignesVues(p).map((l) => l[0])], [57299n, [L1.id, L2.id, L3.id]]);
    });

    // ==================================================================================================================
    // Avoir, abandon, tout facturé (critères observables 3 à 5 ; N6).
    // ==================================================================================================================

    // Avoir total de la facture complémentaire : son échéance est libérée (annulée) ; L3 « Annulée, à refacturer », période
    // « Complément à facturer », `factures` sans la facture annulée ; L3 se refacture par une nouvelle facture complémentaire, au
    // même montant (122,99 € HT, et non 0,00 ni le trimestre entier), datée au plus tôt du 10-04. Écarte : une période laissée
    // « Facturée » ; la ligne « À facturer » (la trace de l'annulation perdue) ; la facture annulée comptée vivante (refacturation
    // refusée).
    test('avoir total de la facture complémentaire : L3 « Annulée, à refacturer », période « Complément à facturer », puis L3 refacturée par une nouvelle facture complémentaire', async () => {
      const contrat = await contratExemple('avoir complément', { lignes: [ligne('TEST CR-S3 avoir complément L1', '100')] });
      const t2 = await facturerEtEmettre(contrat.id, T2);
      const L3 = await ajouterL3(contrat.id, 'avoir complément');
      const complement = await facturerEtEmettre(contrat.id, T2);
      await b.ok(b.avoirTotal(complement.id));
      assert.deepEqual((await b.echeancesDeFacture(complement.id)).map((e) => e.annulee), [true]);
      const p = await periodeDe(contrat.id, T2);
      assert.deepEqual([p.statutFacturation, p.montantsFigesEnPartie, p.facture, p.factures], ['COMPLEMENT_A_FACTURER', true, lisible(t2), [lisible(t2)]]);
      assert.deepEqual(lignesVues(p), [[contrat.lignes[0].id, T2, '2025-06-30', 30000n, 'FACTUREE', true], [L3.id, '2025-04-10', '2025-06-30', 12299n, 'ANNULEE_A_REFACTURER', false]]);
      const apercu = await b.ok(b.apercu(contrat.id, T2));
      assert.deepEqual([apercu.complementaire, apercu.dateAuPlusTot, apercu.lignes.map((l) => l.ligneId), centimes(apercu.totalHt)], [true, '2025-04-10', [L3.id], 12299n]);
      const refaite = await b.facturer(contrat.id, T2);
      assert.deepEqual((await b.echeancesDeFacture(refaite.id)).map((e) => [e.contratRecurrentLigneId, e.dateFacturationPrevue, e.montantHt, e.annulee]), [[L3.id, '2025-04-10', '122.99', false]]);
      assert.deepEqual((await b.journalEnBase(refaite.id)).map((j) => j.detail), [detailCreation(contrat.libelle, '01-04-2025', '30-06-2025', true)]);
      const apres = await periodeDe(contrat.id, T2);
      assert.deepEqual([apres.statutFacturation, apres.factures], ['BROUILLON', [lisible(t2), lisible(refaite, null)]]);
    });

    // Abandon du brouillon complémentaire (lot CR-S2) : l'échéance est libérée sans facture annulée ; L3 redevient « À facturer »
    // (et non « Annulée, à refacturer », réservé à l'avoir) ; la période « Complément à facturer » ; le brouillon abandonné hors
    // de `factures` ; L3 se refacture. Écarte un abandon compté comme une annulation, et un brouillon abandonné compté vivant.
    test('abandon du brouillon complémentaire : L3 « À facturer », période « Complément à facturer », brouillon abandonné hors de la liste, L3 refacturable', async () => {
      const contrat = await contratExemple('abandon', { lignes: [ligne('TEST CR-S3 abandon L1', '100')] });
      const t2 = await facturerEtEmettre(contrat.id, T2);
      const L3 = await ajouterL3(contrat.id, 'abandon');
      const brouillon = await b.facturer(contrat.id, T2);
      await b.ok(abandonner(brouillon.id));
      assert.deepEqual([(await b.facture(brouillon.id)).statut, (await b.echeancesDeFacture(brouillon.id)).map((e) => e.annulee)], ['ABANDONNEE', [true]]);
      const p = await periodeDe(contrat.id, T2);
      assert.deepEqual([p.statutFacturation, p.factures], ['COMPLEMENT_A_FACTURER', [lisible(t2)]]);
      assert.deepEqual(lignesVues(p).map((l) => [l[0], l[4], l[5]]), [[contrat.lignes[0].id, 'FACTUREE', true], [L3.id, 'A_FACTURER', false]]);
      const refaite = await b.facturer(contrat.id, T2);
      assert.deepEqual((await b.echeancesDeFacture(refaite.id)).map((e) => [e.contratRecurrentLigneId, e.montantHt]), [[L3.id, '122.99']]);
    });

    // Avoir total de la facture d'origine, la facture complémentaire émise (critère observable 4) : L1 et L2 « Annulée, à
    // refacturer », L3 « Facturée » ; la période « Complément à facturer », `facture` devient la facture complémentaire (première
    // facture vivante) ; L1 et L2 se refacturent par une facture complémentaire de la période : 300,00 + 112,50 = 412,50 € HT,
    // TVA 71,25 €, période couverte du 01-04 au 30-06 (leurs jours facturés), date au plus tôt 01-04 (la date prévue), journal
    // « facture complémentaire ». Écarte : un refus « déjà facturée » (la facture complémentaire prise pour toute la période) ;
    // une refacturation de L3 (doublon) ; une facture ordinaire (la période a une facture vivante).
    test('avoir total de la facture d’origine, facture complémentaire émise : L1 et L2 refacturées par une facture complémentaire de la période (412,50 € HT), L3 reste facturée', async () => {
      const contrat = await contratExemple('avoir origine');
      const [L1, L2] = contrat.lignes;
      const t2 = await facturerEtEmettre(contrat.id, T2);
      const L3 = await ajouterL3(contrat.id, 'avoir origine');
      const complement = await facturerEtEmettre(contrat.id, T2);
      await b.ok(b.avoirTotal(t2.id));
      const p = await periodeDe(contrat.id, T2);
      assert.deepEqual([p.statutFacturation, p.facture, p.factures, centimes(p.totalHt)], ['COMPLEMENT_A_FACTURER', lisible(complement), [lisible(complement)], 53549n]);
      assert.deepEqual(lignesVues(p).map((l) => [l[0], l[4], l[5]]), [[L1.id, 'ANNULEE_A_REFACTURER', false], [L2.id, 'ANNULEE_A_REFACTURER', false], [L3.id, 'FACTUREE', true]]);
      const apercu = await b.ok(b.apercu(contrat.id, T2));
      assert.deepEqual([apercu.complementaire, apercu.dateAuPlusTot, apercu.mentions, centimes(apercu.totalHt), centimes(apercu.totalTva)],
        [true, T2, { periodeDebut: T2, periodeFin: '2025-06-30', datePrestation: '2025-06-30' }, 41250n, 7125n]);
      assert.deepEqual(apercu.lignes.map((l) => l.ligneId), [L1.id, L2.id]);
      const refaite = await b.facturer(contrat.id, T2);
      const f = await b.facture(refaite.id);
      assert.deepEqual([f.periodeDebut, f.periodeFin, f.totalHt, f.totalTva, f.totalTtc], [T2, '2025-06-30', '412.50', '71.25', '483.75']);
      assert.deepEqual((await b.echeancesDeFacture(refaite.id)).map((e) => [e.contratRecurrentLigneId, e.dateFacturationPrevue, e.montantHt]).sort(), [[L1.id, T2, '300.00'], [L2.id, T2, '112.50']].sort());
      assert.deepEqual((await b.journalEnBase(refaite.id)).map((j) => j.detail), [detailCreation(contrat.libelle, '01-04-2025', '30-06-2025', true)]);
      const apres = await periodeDe(contrat.id, T2);
      assert.deepEqual([apres.statutFacturation, apres.facture, apres.factures], ['BROUILLON', lisible(complement), [lisible(complement), lisible(refaite, null)]]);
    });

    // Toutes les lignes ont une facture vivante (critère 5 ; N6) : création refusée 409 au texte de CR-S3, sans écriture, que la
    // dernière facture soit un brouillon ou émise ; aperçu sans rien à facturer : aucune ligne, totaux à 0,00 €, aucune
    // ventilation, alerte DEJA_FACTUREE, ni `complementaire` ni rappel FACTURE_COMPLEMENTAIRE, période couverte de l'échéancier.
    // Écarte : une facture vide créée ; un aperçu qui reprendrait les lignes déjà facturées ; un 500 sur une liste vide.
    test('tout facturé : création refusée 409 « Toutes les lignes de cette échéance ont déjà une facture » (brouillon ou émise), sans écriture ; aperçu sans ligne, totaux à 0,00 €, alerte DEJA_FACTUREE', async () => {
      const contrat = await contratExemple('tout facturé', { lignes: [ligne('TEST CR-S3 tout facturé L1', '100')] });
      await facturerEtEmettre(contrat.id, T2);
      await ajouterL3(contrat.id, 'tout facturé');
      const complement = await b.facturer(contrat.id, T2);
      await b.refuse(() => b.creer(contrat.id, T2, { totalHtAttendu: 122.99 }), 409, REFUS.dejaFacturee, 'facture complémentaire en brouillon');
      await b.refuse(() => b.creer(contrat.id, T2, { totalHtAttendu: 0 }), 409, REFUS.dejaFacturee, 'facture complémentaire en brouillon, total nul');
      const apercu = await b.sansEcriture(() => b.apercu(contrat.id, T2), 200, 'aperçu sans rien à facturer');
      assert.deepEqual([apercu.complementaire, apercu.statutFacturation, apercu.lignes, centimes(apercu.totalHt), centimes(apercu.totalTva), centimes(apercu.totalTtc), apercu.ventilationTva, apercu.mentions],
        [false, 'BROUILLON', [], 0n, 0n, 0n, [], { periodeDebut: T2, periodeFin: '2025-06-30', datePrestation: '2025-06-30' }]);
      assert.deepEqual(apercu.alertes.filter((a) => ['DEJA_FACTUREE', 'FACTURE_COMPLEMENTAIRE'].includes(a.code)), [{ code: 'DEJA_FACTUREE', message: REFUS.dejaFacturee }]);
      await b.emise(complement.id);
      await b.refuse(() => b.creer(contrat.id, T2, { totalHtAttendu: 0 }), 409, REFUS.dejaFacturee, 'facture complémentaire émise');
    });

    // ==================================================================================================================
    // « Complément à venir » (horloge figée), mentions du brouillon, traçabilité.
    // ==================================================================================================================

    // B4 : « Complément à venir » tant que la date au plus tôt de la facture complémentaire est future. Exemple de la question,
    // l'horloge de l'application figée au 09-04-2025 (Date seule ; jour de la société Europe/Paris), après la facture du trimestre
    // et l'ajout de L3 au 10-04 : échéancier « Complément à venir », L3 « À venir » ; aperçu : alerte DATE_PREVUE_FUTURE au texte
    // de la facture complémentaire ; création datée du 09-04 refusée (date au plus tôt), datée du 10-04 refusée (date future), sans
    // écriture. Au 10-04 : « Complément à facturer », L3 « À facturer », plus d'alerte de date. Écarte : la date prévue de la
    // période seule (« Complément à facturer » dès le 01-04) ; le texte de la date prévue pour une facture complémentaire.
    test('« Complément à venir » : au 09-04-2025, la période et L3 attendent leur date au plus tôt (10-04), l’aperçu le dit et la création est refusée ; au 10-04-2025, « Complément à facturer »', async () => {
      const contrat = await contratExemple('à venir');
      const t2 = await facturerEtEmettre(contrat.id, T2);
      const L3 = await ajouterL3(contrat.id, 'à venir');
      await sousHorloge(midi('2025-04-09'), async () => {
        const e = await b.echeancier(contrat.id);
        assert.equal(e.aujourdhui, '2025-04-09');
        const p = e.periodes.find((x) => x.debut === T2);
        assert.deepEqual([p.statutFacturation, p.factures, lignesVues(p).map((l) => [l[0], l[4]])],
          ['COMPLEMENT_A_VENIR', [lisible(t2)], [[contrat.lignes[0].id, 'FACTUREE'], [contrat.lignes[1].id, 'FACTUREE'], [L3.id, 'A_VENIR']]]);
        const apercu = await b.ok(b.apercu(contrat.id, T2));
        assert.deepEqual([apercu.statutFacturation, apercu.dateAuPlusTot], ['COMPLEMENT_A_VENIR', '2025-04-10']);
        assert.deepEqual(apercu.alertes.filter((a) => ['DATE_PREVUE_FUTURE', 'FACTURE_COMPLEMENTAIRE'].includes(a.code)),
          [{ code: 'DATE_PREVUE_FUTURE', message: DATE_FUTURE_COMPLEMENT('10-04-2025') }, { code: 'FACTURE_COMPLEMENTAIRE', message: RAPPEL_FACTURE_COMPLEMENTAIRE }]);
        await b.refuse(() => b.creer(contrat.id, T2, { dateEmission: '09-04-2025', dateEcheance: '09-04-2025', totalHtAttendu: 122.99 }), 400, REFUS.avantDateComplement('10-04-2025'), 'au 09-04 : datée du jour');
        await b.refuse(() => b.creer(contrat.id, T2, { dateEmission: '10-04-2025', dateEcheance: '10-04-2025', totalHtAttendu: 122.99 }), 400, REFUS.dateFuture, 'au 09-04 : datée du lendemain');
      });
      await sousHorloge(midi('2025-04-10'), async () => {
        const p = await periodeDe(contrat.id, T2);
        assert.deepEqual([p.statutFacturation, lignesVues(p).at(-1)[4]], ['COMPLEMENT_A_FACTURER', 'A_FACTURER']);
        const apercu = await b.ok(b.apercu(contrat.id, T2));
        assert.equal(apercu.alertes.some((a) => a.code === 'DATE_PREVUE_FUTURE'), false);
      });
    });

    // Mentions du brouillon d'une facture complémentaire (B2, B3 ; QN-1 A inchangée) : la date de la facture avant sa date au plus
    // tôt est refusée au texte de la facture complémentaire ; la période couverte du 10-04 au 30-06 (jours facturés) n'a pas
    // d'avertissement, celle de l'échéancier (01-04 au 30-06) non plus, une période entre les deux (05-04) l'a, au texte exact ; une
    // période qui ne contient pas les jours facturés (11-04) ou qui sort de l'échéancier (31-03) est refusée. Témoin : le brouillon
    // d'origine de la même période, daté avant sa date prévue, reçoit le texte de la date prévue, et non celui de la facture
    // complémentaire. Écarte : la date prévue de la période seule (le 09-04 admis) ; un avertissement pour la période des jours
    // facturés (C3) ; un texte de facture complémentaire donné à toute facture d'une période qui en a une.
    test('mentions du brouillon complémentaire : date avant le 10-04-2025 refusée au texte de la facture complémentaire ; période des jours facturés ou de l’échéancier sans avertissement, entre les deux avec ; bornes de QN-1 ; brouillon d’origine au texte de la date prévue', async () => {
      const contrat = await contratExemple('mentions', { lignes: [ligne('TEST CR-S3 mentions L1', '100')] });
      const origine = await b.facturer(contrat.id, T2);
      await ajouterL3(contrat.id, 'mentions');
      const complement = await b.facturer(contrat.id, T2);
      const sans = async (corps, quoi) => assert.deepEqual((await b.ok(b.modifierBrouillon(complement.id, corps))).avertissements, [], quoi);
      await b.refuse(() => b.modifierBrouillon(complement.id, { dateEmission: '09-04-2025', dateEcheance: '09-04-2025' }), 400, REFUS.avantDateComplement('10-04-2025'), 'date de la facture au 09-04-2025');
      await sans({ dateEmission: '10-04-2025', dateEcheance: '10-04-2025' }, 'date de la facture au 10-04-2025, période des jours facturés');
      assert.deepEqual((await b.ok(b.modifierBrouillon(complement.id, { periodeDebut: '05-04-2025' }))).avertissements, [ecartPeriode('05-04-2025', '30-06-2025', '01-04-2025', '30-06-2025')], 'entre l’échéancier et les jours facturés');
      await sans({ periodeDebut: '01-04-2025' }, 'période de l’échéancier');
      await b.refuse(() => b.modifierBrouillon(complement.id, { periodeDebut: '11-04-2025' }), 400, REFUS.periodeSansLignes('10-04-2025', '30-06-2025'), 'sans le premier jour facturé');
      await b.refuse(() => b.modifierBrouillon(complement.id, { periodeDebut: '31-03-2025' }), 400, REFUS.periodeHorsEcheancier('01-04-2025', '30-06-2025'), 'hors de l’échéancier');
      await sans({ periodeDebut: '10-04-2025' }, 'période des jours facturés, rétablie');
      const f = await b.facture(complement.id);
      assert.deepEqual([f.periodeDebut, f.periodeFin, f.datePrestation, f.dateEmission], ['2025-04-10', '2025-06-30', '2025-06-30', '2025-04-10']);
      await b.refuse(() => b.modifierBrouillon(origine.id, { dateEmission: '31-03-2025', dateEcheance: '31-03-2025' }), 400, REFUS.avantDatePrevue('01-04-2025'), 'brouillon d’origine daté du 31-03-2025');
    });

    // Traçabilité (B3 ; C12 étendu) : `joursFactures` rend le premier et le dernier jour facturés des lignes de la facture, dates
    // seules, sans montant ; facture complémentaire : du 10-04 au 30-06 ; facture d'origine : du 01-04 au 30-06 ; avoir et autre
    // origine : null. Lue par les comptes qui gèrent les contrats récurrents (administration et assistantes, pièce de leur poste),
    // le même corps ; les sept autres types : 403 ; assistante sur une pièce de l'administration : 404. Lecture sans écriture.
    // (Le compte qui gère les factures sans gérer les contrats récurrents est simulé dans
    // contrats-recurrents-facture-echeance-tracabilite.test.mjs.) Écarte des bornes prises sur la période de l'échéancier, un
    // montant exposé, une clé rendue hors du périmètre.
    test('traçabilité : `joursFactures` du 10-04 au 30-06 pour la facture complémentaire, du 01-04 au 30-06 pour celle d’origine, null pour un avoir ou une autre origine ; mêmes comptes que le contrat récurrent, sans montant', async () => {
      const contrat = await contratExemple('traçabilité', { auth: b.par('AT'), lignes: [ligne('TEST CR-S3 traçabilité L1', '100')] });
      const origine = await facturerEtEmettre(contrat.id, T2, { auth: b.par('AT') });
      await ajouterL3(contrat.id, 'traçabilité', { auth: b.par('AT') });
      const complement = await b.facturer(contrat.id, T2, { auth: b.par('AT') });
      const lue = (id, code) => b.sansEcriture(() => trace(id, b.par(code)), 200, `traçabilité lue par ${code}`);
      const corps = await lue(complement.id, 'AT');
      assert.deepEqual(corps.facture.joursFactures, { debut: '2025-04-10', fin: '2025-06-30' });
      assert.deepEqual(Object.keys(corps.facture.joursFactures).sort(), ['debut', 'fin'], 'dates seules, sans montant');
      assert.deepEqual([corps.facture.periodeDebut.slice(0, 10), corps.facture.echeancesFacturees.map((e) => [e.periodeDebut.slice(0, 10), e.periodeFin.slice(0, 10)])], ['2025-04-10', [[T2, '2025-06-30']]]);
      for (const code of [...ASSISTANTES, ...ADMINISTRATION]) assert.deepEqual(await lue(complement.id, code), corps, `${code} : même corps`);
      assert.deepEqual((await lue(origine.id, 'AD')).facture.joursFactures, { debut: T2, fin: '2025-06-30' });
      await b.ok(b.avoirTotal(origine.id));
      const { rows: [avoir] } = await b.sql.query('SELECT "id" FROM "Facture" WHERE "factureOrigineId" = $1', [origine.id]);
      assert.equal((await lue(avoir.id, 'AT2')).facture.joursFactures, null, 'avoir : null');
      const horsAffaire = await b.factureHorsAffaire();
      assert.equal((await lue(horsAffaire.id, 'SA')).facture.joursFactures, null, 'autre origine : null');
      for (const code of AUTRES_TYPES) await b.refuse(() => trace(complement.id, b.par(code)), 403, REFUS.garde, `${code} : traçabilité`);
      const deLAdministration = await b.facturer((await contratExemple('traçabilité adm', { lignes: [ligne('TEST CR-S3 traçabilité adm', '100')] })).id, T2, { auth: b.par('AD') });
      for (const code of ASSISTANTES) await b.refuse(() => trace(deLAdministration.id, b.par(code)), 404, REFUS.factureIntrouvable, `${code} : pièce de l’administration`);
    });

    // ==================================================================================================================
    // Périmètre et droits.
    // ==================================================================================================================

    // B4 et choix 2 étendu (C5) : la facture d'origine est de l'administration, hors du périmètre de l'assistante technique.
    // Lue par elle : `facture` null (la première facture vivante n'est pas visible) ; `factures` porte le statut, identifiant et
    // numéro nuls ; l'aperçu de même. Elle crée la facture complémentaire (sa pièce) : `factures` porte alors l'identifiant de la
    // sienne, pas celui de l'administration ; l'autre assistante lit le même corps (périmètre du poste) ; l'administration voit
    // les deux identifiants et numéros. Écarte : un identifiant ou un numéro rendu hors du périmètre ; une facture hors du
    // périmètre retirée de la liste (le statut doit rester visible) ; une création refusée à l'assistante parce que la première
    // facture n'est pas la sienne.
    test('périmètre de l’assistante technique : facture d’origine de l’administration vue sans identifiant ni numéro (`facture` null, `factures` au statut seul) ; sa facture complémentaire vue en entier ; l’administration voit tout', async () => {
      const contrat = await contratExemple('périmètre');
      const origine = await facturerEtEmettre(contrat.id, T2, { auth: b.par('AD') });
      await ajouterL3(contrat.id, 'périmètre', { auth: b.par('AT') });
      const masquee = { id: null, numero: null, statut: 'EMISE' };
      for (const code of ASSISTANTES) {
        const p = await periodeDe(contrat.id, T2, b.par(code));
        assert.deepEqual([p.statutFacturation, p.facture, p.factures], ['COMPLEMENT_A_FACTURER', null, [masquee]], `${code} : échéancier`);
        const apercu = await b.ok(b.apercu(contrat.id, T2, b.par(code)));
        assert.deepEqual([apercu.complementaire, apercu.facture, apercu.factures], [true, null, [masquee]], `${code} : aperçu`);
        assert.ok(!JSON.stringify([p, apercu]).includes(origine.id) && !JSON.stringify([p, apercu]).includes(origine.numero), `${code} : ni l’identifiant ni le numéro de la facture de l’administration`);
      }
      const complement = await b.facturer(contrat.id, T2, { auth: b.par('AT') });
      assert.equal((await b.facture(complement.id)).creeParType, 'ASSISTANTE_TECHNIQUE');
      for (const code of ASSISTANTES) {
        const p = await periodeDe(contrat.id, T2, b.par(code));
        assert.deepEqual([p.statutFacturation, p.facture, p.factures], ['BROUILLON', null, [masquee, lisible(complement, null)]], `${code} : après la facture complémentaire`);
      }
      for (const code of ADMINISTRATION) {
        const p = await periodeDe(contrat.id, T2, b.par(code));
        assert.deepEqual([p.facture, p.factures], [lisible(origine), [lisible(origine), lisible(complement, null)]], `${code} : tout`);
      }
      // Facture de l'administration réglée (règlement saisi par l'administration) : l'assistante, qui ne lit ni la pièce ni ses
      // règlements (404), la voit toujours « EMISE » dans `factures`, à l'échéancier comme à l'aperçu ; l'administration lit
      // « REGLEE ». Écarte le statut brut rendu hors du périmètre (il dirait que l'administration a été payée).
      const { totalTtc } = await b.facture(origine.id);
      await b.ok(b.appeler('post', '/reglements', {
        clientId: b.client.id, dateReglement: fr(b.jour), montant: totalTtc, moyen: 'VIREMENT', affectations: [{ factureId: origine.id, montant: totalTtc }],
      }, b.par('AD')), 201);
      assert.equal((await b.facture(origine.id)).statut, 'REGLEE');
      for (const code of ASSISTANTES) {
        await b.refuse(() => b.appeler('get', `/factures/${origine.id}/reglements`, undefined, b.par(code)), 404, REFUS.factureIntrouvable, `${code} : règlements de la pièce de l’administration`);
        const p = await periodeDe(contrat.id, T2, b.par(code));
        const apercu = await b.ok(b.apercu(contrat.id, T2, b.par(code)));
        assert.deepEqual([p.factures[0], apercu.factures[0]], [masquee, masquee], `${code} : facture réglée de l’administration rendue « EMISE »`);
        assert.ok(!JSON.stringify([p, apercu]).includes('REGLEE'), `${code} : aucun statut « REGLEE » hors du périmètre`);
      }
      for (const code of ADMINISTRATION) assert.equal((await periodeDe(contrat.id, T2, b.par(code))).factures[0].statut, 'REGLEE', `${code} : statut réel`);
    });

    // Droits des deux routes pour une facture complémentaire (inchangés, session seule) : les sept autres types reçoivent le 403
    // de la garde, sans écriture ; sans session et par une clé d'intégration, 401 ; le directeur et l'administrateur aussi
    // commercial lisent l'aperçu, le directeur crée la facture complémentaire (type du créateur copié). Écarte une route de
    // facture complémentaire ouverte à un autre compte, ou à une clé.
    test('droits : sept autres types 403, sans session et clé d’intégration 401, sans écriture ; le directeur crée la facture complémentaire', async () => {
      const contrat = await contratExemple('droits', { lignes: [ligne('TEST CR-S3 droits L1', '100')] });
      await facturerEtEmettre(contrat.id, T2);
      await ajouterL3(contrat.id, 'droits');
      for (const code of AUTRES_TYPES) {
        await b.refuse(() => b.apercu(contrat.id, T2, b.par(code)), 403, REFUS.garde, `${code} : aperçu`);
        await b.refuse(() => b.creer(contrat.id, T2, { totalHtAttendu: 122.99 }, b.par(code)), 403, REFUS.garde, `${code} : création`);
      }
      await b.refuse(() => b.apercu(contrat.id, T2, null), 401, REFUS.authentification, 'aperçu sans session');
      await b.refuse(() => b.creer(contrat.id, T2, { totalHtAttendu: 122.99 }, null), 401, REFUS.authentification, 'création sans session');
      const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
      const cle = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST CR-S3 clé ${b.suffixe()}`, scopes }), 201);
      await b.refuse(() => b.apercu(contrat.id, T2, b.entete(cle.apiKey)), 401, REFUS.session, 'aperçu par une clé');
      await b.refuse(() => b.creer(contrat.id, T2, { totalHtAttendu: 122.99 }, b.entete(cle.apiKey)), 401, REFUS.session, 'création par une clé');
      for (const code of ['AD-COM', 'DIR']) assert.equal((await b.ok(b.apercu(contrat.id, T2, b.par(code)))).complementaire, true, `${code} : aperçu`);
      const parDirecteur = await b.facturer(contrat.id, T2, { auth: b.par('DIR') });
      assert.deepEqual([(await b.facture(parDirecteur.id)).creeParType, (await b.journalEnBase(parDirecteur.id))[0].acteurId], ['DIRECTEUR', b.comptes.DIR.id]);
    });

    // ==================================================================================================================
    // Concurrence (cadrage, point 1 : la création se fait sous le verrou du contrat ; une course bute sur l'index du registre).
    // ==================================================================================================================

    // Deux créations de la facture complémentaire, puis la création et l'ajout d'une ligne, chaque fois dans les deux ordres,
    // forcés par une transaction du test qui tient le verrou du contrat (la première demande lancée l'attend la première ; arbre
    // de blocage) ; puis deux créations libres. Attendus : jamais de 500 ; deux créations : une seule passe (201), l'autre 409
    // « Toutes les lignes … » sans écriture, une seule échéance vivante de L3 ; création puis ajout : la facture complémentaire
    // porte L3 seule (122,99 €), L4 reste « À facturer » ; ajout puis création : la création, au total de l'aperçu lu avant
    // l'ajout, est refusée 409 (« L’échéance a changé depuis l’aperçu (total HT 148,32 € au lieu de 122,99 €) »), rien n'est
    // créé. L4 : 1 × 10,00 € du 15-04 au 30-06 = 10 × (16/30 + 2) = 25,333… → 25,33 € ; 122,99 + 25,33 = 148,32 €. Écarte une
    // création hors du verrou (deux factures de L3, ou L4 facturée sans aperçu relu), et un 500 sur la course.
    test('concurrence : deux créations de la facture complémentaire (une seule passe, 409 sinon) ; création et ajout d’une ligne dans les deux ordres ; jamais de 500', async () => {
      const preparer = async (nom) => {
        const contrat = await contratExemple(`course ${nom}`, { lignes: [ligne(`TEST CR-S3 course ${nom} L1`, '100')] });
        await facturerEtEmettre(contrat.id, T2);
        const L3 = await ajouterL3(contrat.id, `course ${nom}`);
        const apercu = await b.ok(b.apercu(contrat.id, T2));
        assert.equal(centimes(apercu.totalHt), 12299n);
        return { contrat, L3 };
      };
      const creer = (contrat, auth = b.par('SA')) => b.creer(contrat.id, T2, { totalHtAttendu: 122.99 }, auth);
      const ajouterL4 = (contrat) => b.ajouterLigne(contrat.id, ligne(`TEST CR-S3 L4 ${b.suffixe()}`, '10', { dateDebut: '15-04-2025' }));
      const lancer = (requete) => requete.then((r) => r);
      const ordreForce = async (contrat, premier, second) => {
        const tenue = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT 1 FROM "ContratRecurrent" WHERE "id" = ${contrat.id} FOR UPDATE`, { contexte: 'verrou du contrat tenu par le test' });
        try {
          const p1 = lancer(premier());
          assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), 'la première demande attend le verrou du contrat');
          const p2 = lancer(second());
          assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 2 }), 'la seconde demande attend aussi');
          tenue.liberer();
          await tenue.fin;
          return await Promise.all([p1, p2]);
        } finally {
          tenue.liberer();
          await tenue.fin.catch(() => {});
        }
      };
      const vivantesDeL3 = async (L3) => (await b.sql.query('SELECT count(*)::int AS n FROM "EcheanceFacturee" WHERE "contratRecurrentLigneId" = $1 AND NOT "annulee"', [L3.id])).rows[0].n;

      {
        const { contrat, L3 } = await preparer('deux créations');
        const [r1, r2] = await ordreForce(contrat, () => creer(contrat), () => creer(contrat, b.par('AT')));
        assert.deepEqual([r1.status, r2.status, r2.body.error], [201, 409, REFUS.dejaFacturee], JSON.stringify([r1.body, r2.body]));
        assert.equal(await vivantesDeL3(L3), 1);
        assert.equal((await b.facturesDuContrat(contrat.id)).length, 2, 'facture d’origine et une seule facture complémentaire');
      }
      {
        const { contrat, L3 } = await preparer('création puis ajout');
        const [c, a] = await ordreForce(contrat, () => creer(contrat), () => ajouterL4(contrat));
        assert.deepEqual([c.status, a.status], [201, 201], JSON.stringify([c.body, a.body]));
        assert.deepEqual((await b.echeancesDeFacture(c.body.id)).map((e) => [e.contratRecurrentLigneId, e.montantHt]), [[L3.id, '122.99']]);
        const p = await periodeDe(contrat.id, T2);
        assert.deepEqual([p.statutFacturation, lignesVues(p).at(-1).slice(3)], ['COMPLEMENT_A_FACTURER', [2533n, 'A_FACTURER', false]]);
      }
      {
        const { contrat, L3 } = await preparer('ajout puis création');
        const avant = await b.empreinte();
        const [a, c] = await ordreForce(contrat, () => ajouterL4(contrat), () => creer(contrat));
        assert.deepEqual([a.status, c.status, c.body.error], [201, 409, REFUS.totalChange(exact.texte(14832n), exact.texte(12299n))], JSON.stringify([a.body, c.body]));
        assert.deepEqual(tablesChangees(avant, await b.empreinte()).sort(), ['ContratRecurrentLigne', 'JournalSaisieChantier'].sort(), 'seul l’ajout de la ligne est écrit');
        assert.equal(await vivantesDeL3(L3), 0);
      }
      {
        const { contrat, L3 } = await preparer('course libre');
        const reponses = await Promise.all([lancer(creer(contrat)), lancer(creer(contrat, b.par('AD')))]);
        assert.deepEqual(reponses.map((r) => r.status).sort(), [201, 409], JSON.stringify(reponses.map((r) => r.body)));
        assert.equal(reponses.find((r) => r.status === 409).body.error, REFUS.dejaFacturee);
        assert.equal(await vivantesDeL3(L3), 1);
      }
    });
    // ==================================================================================================================
    // Tests ajoutés par l'audit des montants de #924 (premier passage, 15-12-2026).
    // ==================================================================================================================

    // C3 et point 4 du cadrage (« période couverte du premier au dernier jour facturé de ses lignes ») : L3, ajoutée au
    // 10-04-2025, est close au 20-05-2025 avant sa facture complémentaire. Part de L3 du 10-04 au 20-05 : 45,55 × (21/30 +
    // 20/31) = 45,55 × 1 251/930 = 61,2721… → 61,27 € HT ; TVA 20 % 12,254 → 12,25 € ; TTC 73,52 €. Période couverte préremplie
    // du 10-04 au 20-05 et date de la prestation au 20-05 (dernier jour couvert par ses lignes), dans l'aperçu comme sur le
    // brouillon créé ; sur le brouillon, une fin au 31-05 (entre les jours facturés et l'échéancier) porte l'avertissement, une
    // fin au 20-05 non. Lectures écartées : période couverte jusqu'à la fin de la période de l'échéancier (« du 10-04 au 30-06 »
    // lu comme « jusqu'à la fin du trimestre ») ; date de la prestation à la fin de la période (30-06), hors de la période
    // couverte ; L3 comptée jusqu'à la fin du trimestre (122,99) ; avertissement supprimé sur le seul premier jour facturé.
    test('audit #924 : facture complémentaire d’une ligne close dans la période (10-04 au 20-05-2025) ; période couverte et date de la prestation au dernier jour facturé de ses lignes, 61,27 € HT', async () => {
      const contrat = await contratExemple('close', { lignes: [ligne('TEST CR-S3 close L1', '100')] });
      await facturerEtEmettre(contrat.id, T2);
      const L3 = await ajouterL3(contrat.id, 'close');
      await b.ok(b.cloturerLigne(contrat.id, L3.id, '20-05-2025'));
      assert.equal(exact.abonnement({ prix: '45.55', debut: '2025-04-10', fin: '2025-05-20' }).ht, 6127n, 'témoin exact');
      const apercu = await b.ok(b.apercu(contrat.id, T2));
      assert.deepEqual([apercu.complementaire, apercu.dateAuPlusTot, apercu.mentions], [true, '2025-04-10', { periodeDebut: '2025-04-10', periodeFin: '2025-05-20', datePrestation: '2025-05-20' }]);
      assert.deepEqual(apercu.lignes.map((l) => [l.ligneId, l.debut, l.fin, centimes(l.montantHt)]), [[L3.id, '2025-04-10', '2025-05-20', 6127n]]);
      assert.deepEqual([centimes(apercu.totalHt), centimes(apercu.totalTva), centimes(apercu.totalTtc)], [6127n, exact.tva(6127n, '20'), 7352n]);
      const creee = await b.ok(b.creer(contrat.id, T2, { totalHtAttendu: 61.27 }), 201);
      const f = await b.facture(creee.id);
      assert.deepEqual([f.periodeDebut, f.periodeFin, f.datePrestation, f.totalHt, f.totalTva, f.totalTtc], ['2025-04-10', '2025-05-20', '2025-05-20', '61.27', '12.25', '73.52']);
      assert.deepEqual((await b.echeancesDeFacture(creee.id)).map((e) => [e.periodeFin, e.dateFacturationPrevue, e.debut, e.fin, e.montantHt]), [['2025-06-30', '2025-04-10', '2025-04-10', '2025-05-20', '61.27']]);
      assert.deepEqual((await b.ok(b.modifierBrouillon(creee.id, { periodeFin: '31-05-2025' }))).avertissements, [ecartPeriode('10-04-2025', '31-05-2025', '01-04-2025', '30-06-2025')], 'fin au 31-05 : avertissement');
      assert.deepEqual((await b.ok(b.modifierBrouillon(creee.id, { periodeFin: '20-05-2025' }))).avertissements, [], 'fin au 20-05, jours facturés : aucun avertissement');
    });

    // N8 du contrôle du cadrage, vérifiée : une facture complémentaire peut porter la régularisation de fin d'année quand elle
    // refacture une ligne de la période après l'avoir total de la facture qui la portait (une ligne ajoutée n'en porte jamais :
    // elle ne couvre pas l'année civile entière). Contrat de maintenance trimestriel à échoir : L1 à prix annuel de 1 000,01 € HT
    // (trimestres 250,00 €, 4e trimestre régularisé 1 000,01 − 750,00 = 250,01 €), L2 de 100,00 € HT par mois. 4e trimestre 2025
    // facturé et émis (L1, L2) ; L3 de 45,55 € HT par mois ajoutée au 10-10-2025 : 45,55 × (22/31 + 2) = 123,4258… → 123,43 €,
    // facture complémentaire émise ; avoir total de la première. L1 et L2 se refacturent par une facture complémentaire : L1 à
    // 250,01 € régularisée (prix annuel copié, 1 000,01 €), L2 à 300,00 € ; 550,01 € HT, TVA 110,00 €, TTC 660,01 € ; la mention
    // de régularisation est copiée à l'émission et imprimée. Lectures écartées : une facture complémentaire sans régularisation
    // (250,00 € ou mention absente, lecture de N8 dans le corps de #924) ; une refacturation au trimestre ordinaire.
    test('audit #924 : facture complémentaire qui refacture, après l’avoir total de la première facture, une ligne régularisée en fin d’année (250,01 €, mention copiée et imprimée)', async () => {
      const T4 = '2025-10-01';
      const contrat = await b.creerContrat({ ...TRIMESTRIEL({ type: 'MAINTENANCE' }), lignes: [
        ligne('TEST CR-S3 régularisation L1', '1000,01', { periodePrix: 'AN' }), ligne('TEST CR-S3 régularisation L2', '100'),
      ] });
      const [L1, L2] = contrat.lignes;
      const premiere = await facturerEtEmettre(contrat.id, T4);
      assert.deepEqual((await b.echeancesDeFacture(premiere.id)).map((e) => [e.contratRecurrentLigneId, e.montantHt, e.regularisation]).sort(), [[L1.id, '250.01', true], [L2.id, '300.00', false]].sort());
      const L3 = await ajouterL3(contrat.id, 'régularisation', { dateDebut: '10-10-2025' });
      assert.equal(exact.abonnement({ prix: '45.55', debut: '2025-10-10', fin: '2025-12-31' }).ht, 12343n, 'témoin exact');
      const complement = await facturerEtEmettre(contrat.id, T4);
      assert.deepEqual((await b.echeancesDeFacture(complement.id)).map((e) => [e.contratRecurrentLigneId, e.montantHt, e.regularisation]), [[L3.id, '123.43', false]]);
      await b.ok(b.avoirTotal(premiere.id));
      const apercu = await b.ok(b.apercu(contrat.id, T4));
      assert.deepEqual([apercu.complementaire, apercu.dateAuPlusTot, apercu.mentions], [true, T4, { periodeDebut: T4, periodeFin: '2025-12-31', datePrestation: '2025-12-31' }]);
      assert.deepEqual(apercu.lignes.map((l) => [l.ligneId, centimes(l.montantHt), l.regularisation, l.prixAnnuelHt]), [[L1.id, 25001n, true, 1000.01], [L2.id, 30000n, false, null]]);
      const refaite = await facturerEtEmettre(contrat.id, T4);
      assert.deepEqual((await b.journalEnBase(refaite.id)).filter((j) => j.action === 'CREATION_BROUILLON').map((j) => j.detail), [detailCreation(contrat.libelle, '01-10-2025', '31-12-2025', true)]);
      assert.deepEqual((await b.echeancesDeFacture(refaite.id)).map((e) => [e.contratRecurrentLigneId, e.montantHt, e.regularisation, e.prixAnnuelHt]).sort(), [[L1.id, '250.01', true, '1000.01'], [L2.id, '300.00', false, null]].sort());
      const f = await b.facture(refaite.id);
      assert.deepEqual([f.totalHt, f.totalTva, f.totalTtc, f.mentionRegularisation], ['550.01', '110.00', '660.01', MENTION_REGULARISATION_DEFAUT]);
      const pdf = await b.pdf(refaite.id);
      assert.ok(pdf.includes(TEXTES.regularisation('1 000,01 €')), `PDF : mention de régularisation absente : ${pdf}`);
    });

    // B1 du contrôle du cadrage, période toute figée (branche réécrite par le lot) : son total et ses lignes sont ceux de ses
    // échéances figées, même si le contrat a changé depuis (dérive simulée en SQL, déclencheur `ligne_contrat_recurrent_figee`
    // désactivé le temps d'une transaction, comme le test « B1, période en partie facturée »). Trimestriel sans remise, L1 de
    // 100,00 € HT par mois ; 2e trimestre facturé en brouillon (300,00 € HT). Dérive : prix de L1 porté à 120,00 € (recalculé :
    // 360,00 €). Échéancier : écart de concordance signalé ; période « Brouillon », figée, 300,00 € HT, L1 à 300,00 €. Lecture
    // écartée : le total ou la ligne de l'échéancier recalculé (360,00 €). Contrat rétabli : plus d'écart.
    test('audit #924 : période toute figée, total et ligne aux montants de leur échéance (300,00 €) malgré un contrat changé en SQL (360,00 € recalculés)', async () => {
      const contrat = await contratExemple('figée dérive', { lignes: [ligne('TEST CR-S3 figée dérive L1', '100')] });
      const [L1] = contrat.lignes;
      await b.facturer(contrat.id, T2);
      const deriver = async (prix) => {
        const connexion = await b.pool.connect();
        try {
          await connexion.query('BEGIN');
          await connexion.query('ALTER TABLE "ContratRecurrentLigne" DISABLE TRIGGER ligne_contrat_recurrent_figee');
          await connexion.query('UPDATE "ContratRecurrentLigne" SET "prixUnitaireHt" = $1 WHERE "id" = $2', [prix, L1.id]);
          await connexion.query('ALTER TABLE "ContratRecurrentLigne" ENABLE TRIGGER ligne_contrat_recurrent_figee');
          await connexion.query('COMMIT');
        } catch (erreur) {
          await connexion.query('ROLLBACK');
          throw erreur;
        } finally { connexion.release(); }
      };
      await deriver('120.00');
      try {
        const echeancier = await b.echeancier(contrat.id);
        assert.match(echeancier.ecartConcordance ?? '', /^Les montants déjà facturés de ce contrat ne concordent plus avec son échéancier \(ligne « TEST CR-S3 figée dérive L1 », période commençant le 01-04-2025\) : /);
        const p = echeancier.periodes.find((x) => x.debut === T2);
        assert.deepEqual([p.statutFacturation, p.montantsFiges, p.montantsFigesEnPartie, centimes(p.totalHt), lignesVues(p)],
          ['BROUILLON', true, false, 30000n, [[L1.id, T2, '2025-06-30', 30000n, 'BROUILLON', true]]]);
        assert.equal(centimes(echeancier.periodes.find((x) => x.debut === T3).totalHt), 36000n, 'témoin : le trimestre suivant, calculé, suit le prix changé');
      } finally {
        await deriver('100.00');
      }
      assert.equal((await b.echeancier(contrat.id)).ecartConcordance, null, 'contrat rétabli : plus d’écart');
    });
    // T de l'audit des montants de #924 (non bloquant) : B1, période toute figée dont la première facture vivante n'est pas la
    // plus ancienne date prévue. Avoir total de la facture d'origine (L1, L2 ; date prévue 01-04), la facture complémentaire de L3
    // (date au plus tôt 10-04) restant vivante ; L1 et L2 refacturées par une facture complémentaire (date au plus tôt 01-04).
    // La période, toute figée, porte la date prévue la plus ancienne de ses échéances vivantes (01-04), et non celle de sa
    // première facture vivante (10-04) ni la plus tardive. Total : 412,50 + 122,99 = 535,49 € HT.
    test('audit #924 (T) : période toute figée après l’avoir de la facture d’origine et sa refacturation ; date prévue la plus ancienne (01-04-2025), et non celle de la première facture vivante (10-04-2025)', async () => {
      const contrat = await contratExemple('date prévue figée');
      const t2 = await facturerEtEmettre(contrat.id, T2);
      await ajouterL3(contrat.id, 'date prévue figée');
      const complement = await facturerEtEmettre(contrat.id, T2);
      await b.ok(b.avoirTotal(t2.id));
      const refaite = await b.facturer(contrat.id, T2);
      const p = await periodeDe(contrat.id, T2);
      assert.deepEqual([p.debut, p.fin, p.dateFacturationPrevue, p.statutFacturation, p.montantsFiges, centimes(p.totalHt), p.factures],
        [T2, '2025-06-30', T2, 'BROUILLON', true, 53549n, [lisible(complement), lisible(refaite, null)]]);
    });
  });
}
