// Sous-lot FE-2b-1 (serveur) : unité et cas de TVA à 0 % des lignes de facture et d'avoir — origines, PATCH d'une ligne,
// règle d'un cas par facture, copies figées à l'émission, avoirs, verrous (cadrage FE-2b v3 du 13-12-2026 : § 2.1 à § 2.6,
// § 4.1, § 5 « Concurrence », § 7, § 13 ; critères C5 à C10 du § 10.1 ; fichier prévu au § 10.2,
// « lignes-unite-cas-tva-zero.test.mjs », avec T1, T2, la création concurrente de la désactivation et la `ligneId` d'une autre
// pièce, N14 de la vérification).
//
// Décisions appliquées : Q1 A (données saisies et copiées dès FE-2, aucun refus d'un manque avant FE-2d), Q5 A, Q6 A
// (« Chaque ligne à 0 % choisit un cas »), Q7 B (un total par taux ; « refuser deux catégories au même taux sur une même
// facture »), Q8 A (aucun montant ne change), réponses de Nelson du 06-12-2026, lecture retenue, à confirmer. Réponses de
// Nelson du 13-12-2026 : FE-2b Q1 A (au plus un cas de 0 % par facture : refus à la création 400, au PATCH 409, à l'émission
// 409 ; déjà appliquée) ; Q4 A, appliquée par le lot CR-S1 (unité « période » d'une ligne d'échéance dès la création ; Q4 B,
// unité vide, l'était jusque-là) ; M-13, « Oui » à « le refus de deux catégories de TVA au même taux reste actif dès maintenant » (refus d'un
// second cas sur une facture, sans réglage ; formulation précisée par #881 N5). FE-2b Q2 : réponse A de Nelson du 13-12-2026
// (« Q2:A » ; lecture consignée : « Une facture qui mêle, à 0 %, des lignes avec un cas et des lignes sans cas est refusée
// tout de suite. On
// n'attend pas FE-2d. ») ; correctif FE-2b Q2 A (cadrage v2 du 13-12-2026) : refus à la création d'un brouillon saisi (400) et
// à l'émission (409, aucun numéro consommé), aucun au PATCH d'une ligne (MQ-3), message MQ-1 (choix par défaut, à confirmer),
// sans réglage (MQ-4) ; ses tests sont en fin de fichier, et les tests de FE-2b-1 qui créaient ou émettaient une pièce mêlée
// (option B appliquée sans réponse) sont adaptés (cadrage du correctif, § 5). Choix par défaut, à confirmer : M-3, M-5, M-6,
// M-10 (absence de copie sur un brouillon garantie par l'API), M-14. FE-2d-1 (cadrage v2 du 13-12-2026, § 2.1, § 2.5 et § 5 ;
// réponse de Nelson du 13-12-2026, « Refus toujours actif ») : une ligne à 0 % sans cas refuse l'émission (409), après le refus
// d'un second cas puis celui du mélange ; les tests qui émettaient une pièce à 0 % sans cas lui donnent un cas actif, ou
// prennent une pièce sans ligne à 0 % quand ils éprouvaient une pièce « sans copie » ; textes des refus réécrits (N-24, N6).
// Les tests propres à FE-2d-1 sont dans lignes-tva-zero-sans-cas.test.mjs.
//
// Chaque refus est prouvé sans aucune écriture (empreinte de toute la base). Le contrat de l'API (chemins ; statuts non fixés
// par le cadrage, vérifiés sur le code) est dans aides/lignes-tva-zero.mjs. Fichier propre au lot, avec sa base jetable ; sans
// TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, banc, randomUUID } from './aides/facture-echeance.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';
import { ACTION_LIGNE, COPIES_NULLES, MESSAGES, ROUTES_FE2B, STATUTS, ligneSaisie, normal, outilsFe2b } from './aides/lignes-tva-zero.mjs';

const TITRE = 'FE-2b-1 : unité et cas de TVA à 0 % des lignes — origines, PATCH, un cas par facture, copies à l’émission, avoirs, verrous (cadrage FE-2b v3, C5 à C10)';

// Ligne saisie de facture ou d'avoir.
const L = (designation, quantite, prixUnitaireHt, tauxTva, extra = {}) => ligneSaisie({ designation: `TEST ${designation}`, quantite, prixUnitaireHt, tauxTva, ...extra });

// Correctif FE-2b Q2 A (cadrage v2 du 13-12-2026, § 5, « Avoir partiel d'une origine mêlée ») : une facture mêlée ne s'émet
// plus, mais une pièce émise avant le correctif peut l'être (sans portée faute de données réelles, règle 4). L'avoir partiel
// d'une telle origine ne reprend aucun cas (M-6 ; cadrage FE-2b v3, § 2.2 ; le cas que réservait NC-1/3) : prouvé ici sans base, par la
// fonction compilée qu'appelle la route (factures/routes.ts, création de l'avoir partiel), avec une transaction réduite à
// `correspondanceUnite.findMany` et des taux d'origine en décimaux Prisma, comme les lignes lues en base. Témoin : la même
// origine, sa ligne à 0 % sans cas passée au même cas, reprend le cas et ses copies. Écarte : un cas repris d'une facture
// mêlée (NC-1/3) ; la reprise du cas de la première ligne à 0 % qui en porte un ; un mélange lu sur la seule première ligne à
// 0 % (l'ordre inverse, sans cas d'abord, est joué) ; un code d'unité lu ailleurs que dans la correspondance du jour.
describe('Correctif FE-2b Q2 A : avoir partiel d’une facture mêlée émise avant le correctif, sans base (lignesAvoirAvecCopies ; NC-1/3, M-6)', () => {
  test('avoir partiel d’une facture mêlée : aucun cas ni copie repris, code d’unité du jour ; témoin, toutes les lignes à 0 % au même cas : cas et copies repris', async () => {
    const { lignesAvoirAvecCopies } = await import('../dist/src/domaines/factures/lignesTva.js');
    const { Prisma } = await import('@prisma/client');
    const D = (taux) => new Prisma.Decimal(taux);
    const COPIES_A = { tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE', tvaMotifTexte: 'TEST motif de l’origine', tvaMention: 'TEST Autoliquidation : mention de l’origine' };
    const SANS = { casTvaZeroId: null, tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null, tvaMention: null };
    const avecCas = { casTvaZeroId: 'TEST-CAS-A', ...COPIES_A };
    const appels = [];
    const tx = { correspondanceUnite: { findMany: async (args) => { appels.push(args); return [{ unite: 'heure', uniteCode: 'HUR' }]; } } };
    const lignes = [
      { designation: 'TEST avoir 0 % heure', quantite: 1, prixUnitaireHt: 30, tauxTva: 0, unite: 'heure' },
      { designation: 'TEST avoir 20 %', quantite: 1, prixUnitaireHt: 10, tauxTva: 20, unite: null },
      { designation: 'TEST avoir 0 % sans code', quantite: 1, prixUnitaireHt: 5, tauxTva: 0, unite: 'sans-code' },
    ];
    const casEtCopies = (l) => [l.casTvaZeroId ?? null, l.tvaCategorie ?? null, l.tvaMotifCode ?? null, l.tvaMotifTexte ?? null, l.tvaMention ?? null];
    const aucun = [null, null, null, null, null];
    for (const [quoi, origine] of [
      ['cas d’abord', [{ tauxTva: D('20'), ...SANS }, { tauxTva: D('0'), ...avecCas }, { tauxTva: D('0.00'), ...SANS }]],
      ['sans cas d’abord', [{ tauxTva: D('0'), ...SANS }, { tauxTva: D('0'), ...avecCas }]],
    ]) {
      const rendues = await lignesAvoirAvecCopies(tx, lignes, origine);
      assert.deepEqual(rendues.map((l) => l.uniteCode), ['HUR', null, null], `${quoi} : code d’unité du jour`);
      assert.deepEqual(rendues.map(casEtCopies), [aucun, aucun, aucun], `${quoi} : aucun cas ni copie repris d’une origine mêlée`);
      assert.deepEqual(rendues.map((l) => [l.designation, l.quantite, l.prixUnitaireHt, l.tauxTva, l.unite]), lignes.map((l) => [l.designation, l.quantite, l.prixUnitaireHt, l.tauxTva, l.unite]), `${quoi} : ligne saisie inchangée`);
    }
    assert.deepEqual(appels.map((a) => [...a.where.unite.in].sort()), [['heure', 'sans-code'], ['heure', 'sans-code']], 'correspondance du jour lue pour les unités de l’avoir');
    // Témoin : la ligne à 0 % sans cas de l'origine porte le même cas ; l'avoir le reprend sur ses lignes à 0 %.
    const temoin = await lignesAvoirAvecCopies(tx, lignes, [{ tauxTva: D('20'), ...SANS }, { tauxTva: D('0'), ...avecCas }, { tauxTva: D('0.00'), ...avecCas }]);
    assert.deepEqual(temoin.map(casEtCopies), [['TEST-CAS-A', ...Object.values(COPIES_A)], aucun, ['TEST-CAS-A', ...Object.values(COPIES_A)]], 'témoin : cas et copies de l’origine repris');
  });
});

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe2b_lignes');
    const o = outilsFe2b(b);
    before(async () => {
      await o.preparerTempsPasse();
    });

    const sansChoix = (ligne) => [ligne.unite, ligne.casTvaZeroId, o.copies(ligne)];
    // Contrat récurrent mensuel d'une ligne (abonnement, sans remise), facturé pour janvier 2025 : brouillon d'échéance.
    const brouillonEcheance = async ({ auth = b.par('SA'), tauxTva = '0', unite = null, quantite = '1', prix = '100' } = {}) => {
      const contrat = await b.creerContrat({ auth, lignes: [b.ligne({ designation: `TEST échéance ${b.suffixe()}`, tauxTva, prixUnitaireHt: prix, quantite, ...(unite ? { unite } : {}) })] });
      const facture = await b.facturer(contrat.id, '2025-01-01', { auth });
      return { contrat, facture };
    };
    const tenirEtAppeler = async (travail, appel, quoi, { auMoins = 1 } = {}) => {
      const tenu = await tenirVerrou(b.prisma, travail, { contexte: quoi });
      let fini = false;
      const reponses = Promise.all([appel()].flat().map((p) => Promise.resolve(p))).finally(() => { fini = true; });
      let attend;
      try {
        attend = await attendreArbre(b.prisma, tenu.pid, { fini: () => fini, auMoins });
      } finally {
        tenu.liberer();
        await tenu.fin;
      }
      return { attend, reponses: await reponses };
    };

    // ------------------------------------------------------------------------------------------------------------------
    // Données de la ligne à la création, selon l'origine (§ 2.1, § 2.2 ; C6, C9).
    // ------------------------------------------------------------------------------------------------------------------

    // Brouillon saisi (POST /api/factures) : l'unité est nettoyée des espaces de bord (« même borne que le devis », 1 à 40
    // caractères, sinon nulle), le cas choisi sur une ligne à 0 %. Aucune copie sur le brouillon, même si une correspondance
    // existe pour l'unité (C9, M-10). Écarte : une copie posée à la création (mutant « copie posée sur un brouillon ») ; une unité
    // gardée avec ses espaces, ou une chaîne vide au lieu de nul. Correctif FE-2b Q2 A : les deux lignes à 0 % portent le même
    // cas (une ligne à 0 % sans cas à côté d'elles rendrait le brouillon mêlé, refusé en 400).
    test('brouillon saisi : unité nettoyée, vide devenue nulle, 40 caractères admis ; cas choisi sur une ligne à 0 % ; aucune copie sur le brouillon (C9)', async () => {
      const cas = await o.creerCas('AE');
      const unite = o.unite('heure');
      await o.creerCorrespondance(unite, 'HUR');
      const quarante = `T${b.suffixe()}`.padEnd(40, 'u');
      const f = await o.brouillon([
        L('20 % unité à nettoyer', 3, 45, 20, { unite: `  ${unite}  ` }),
        L('0 % avec cas', 1, 1200, 0, { unite, casTvaZeroId: cas.id }),
        L('0 % unité de blancs', 1, 10, 0, { unite: '   ', casTvaZeroId: cas.id }),
        L('10 % unité de 40 caractères', 1, 10, 10, { unite: quarante }),
        L('20 % sans unité ni cas', 1, 5, 20),
      ]);
      const lignes = await o.lignes(f.id);
      assert.deepEqual(lignes.map((l) => [l.unite, l.casTvaZeroId]), [[unite, null], [unite, cas.id], [null, cas.id], [quarante, null], [null, null]]);
      for (const l of lignes) assert.deepEqual(o.copies(l), COPIES_NULLES, `${l.designation} : aucune copie sur un brouillon`);
      assert.deepEqual(f.lignes.map((l) => [l.unite, l.casTvaZeroId]), lignes.map((l) => [l.unite, l.casTvaZeroId]), 'la réponse porte l’unité et le cas');
    });

    // C5 : un cas sur une ligne dont le taux n'est pas 0 % (« Une ligne à 20 % avec un cas est refusée (400) »), un cas inactif,
    // un cas inconnu, une unité de 41 caractères : 400 à la création, rien d'écrit. Écarte : un cas admis sur 20 % ou 5,5 %
    // (la ventilation à 0 % porterait une ligne imposable) ; un cas désactivé encore choisi (M-3).
    test('création refusée (400, rien d’écrit) : cas sur une ligne à 20 % ou à 5,5 %, cas désactivé, cas inconnu, unité de 41 caractères (C5)', async () => {
      const cas = await o.creerCas('AE');
      const desactive = await b.ok(o.desactiver(await o.creerCas('E')));
      for (const [quoi, lignes, statut] of [
        ['cas sur une ligne à 20 %', [L('20 % avec cas', 1, 10, 20, { casTvaZeroId: cas.id })], STATUTS.casSurTauxNonNul],
        ['cas sur une ligne à 5,5 %', [L('5,5 % avec cas', 1, 10, 5.5, { casTvaZeroId: cas.id })], STATUTS.casSurTauxNonNul],
        ['cas désactivé', [L('0 % cas désactivé', 1, 10, 0, { casTvaZeroId: desactive.id })], STATUTS.casInactifCreation],
        ['cas inconnu', [L('0 % cas inconnu', 1, 10, 0, { casTvaZeroId: randomUUID() })], STATUTS.casInactifCreation],
        ['unité de 41 caractères', [L('0 % unité trop longue', 1, 10, 0, { unite: `TEST-${'u'.repeat(36)}` })], 400],
      ]) {
        await o.refus(() => o.creerBrouillon(lignes), statut, quoi);
        for (const code of ASSISTANTES) await o.refus(() => o.creerBrouillon(lignes, b.par(code)), statut, `${quoi}, par ${code}`);
      }
    });

    // Audit des droits de #859 (mutant « filtre des caractères de contrôle retiré ») : l'unité d'une ligne qui porte, en son
    // milieu, un caractère de contrôle (\p{Cc}) ou de format (\p{Cf}) est refusée (400, rien d'écrit), à la création d'un brouillon
    // comme au PATCH d'une ligne ; la base ne la refuse pas.
    test('unité d’une ligne avec un caractère de contrôle ou de format refusée (400, rien d’écrit), à la création comme au PATCH', async () => {
      const f = await o.brouillon([L('0 % unité saine', 1, 10, 0)]);
      const [ligne] = await o.lignes(f.id);
      for (const [nom, c] of [['BEL', '\u0007'], ['saut de ligne', '\n'], ['espace sans chasse', '\u200B'], ['inversion bidirectionnelle', '\u202E']]) {
        await o.refus(() => o.creerBrouillon([L(`unité avec ${nom}`, 1, 10, 20, { unite: `heu${c}re` })]), 400, `création : unité avec ${nom}`);
        await o.refus(() => o.patch(f.id, ligne.id, { unite: `heu${c}re` }), 400, `PATCH : unité avec ${nom}`);
      }
      assert.deepEqual(sansChoix((await o.lignes(f.id))[0]), [null, null, COPIES_NULLES]);
    });

    // Q7 B étendue par FE-2b Q1, option A (au plus un cas de 0 % par facture), premier point : la création. Deux cas de la même
    // catégorie (AE et AE) sont refusés comme deux catégories différentes (AE et E) : 400, rien d'écrit. Le même cas sur deux
    // lignes est admis. Un cas à côté d'une ligne à 0 % sans cas, admis sous l'option B appliquée sans réponse (M-14), est refusé
    // depuis le correctif FE-2b Q2 A (400, message exact, rien d'écrit). Écarte : l'option B de Q1 (seules deux catégories
    // refusées : AE + AE passerait) ; une règle qui compterait les lignes au lieu des cas ; un mélange encore admis (Q2 B).
    test('un cas par facture à la création : deux cas de même catégorie ou de catégories différentes refusés (400) ; le même cas sur deux lignes admis ; à côté d’une ligne à 0 % sans cas, refusé (400, FE-2b Q2 A) (C8, FE-2b Q1 A)', async () => {
      const a = await o.creerCas('AE');
      const autreAe = await o.creerCas('AE');
      const e = await o.creerCas('E');
      for (const [quoi, second] of [['deux cas de la même catégorie', autreAe], ['deux cas de catégories différentes', e]]) {
        const lignes = [L('0 % cas A', 1, 100, 0, { casTvaZeroId: a.id }), L('0 % second cas', 1, 50, 0, { casTvaZeroId: second.id })];
        await o.refus(() => o.creerBrouillon(lignes), 400, quoi);
        await o.refus(() => o.creerBrouillon(lignes, b.par('AT')), 400, `${quoi}, par l’assistante technique`);
      }
      const memeCas = await o.brouillon([L('0 % cas A', 1, 100, 0, { casTvaZeroId: a.id }), L('20 %', 1, 10, 20), L('0 % cas A encore', 1, 50, 0, { casTvaZeroId: a.id })]);
      assert.deepEqual((await o.lignes(memeCas.id)).map((l) => l.casTvaZeroId), [a.id, null, a.id]);
      await b.refuse(() => o.creerBrouillon([L('0 % cas A', 1, 100, 0, { casTvaZeroId: a.id }), L('0 % sans cas', 1, 80, 0)]), 400, MESSAGES.melangeCas, 'un cas à côté d’une ligne à 0 % sans cas (Q2 A)');
    });

    // § 2.2 : la facture au temps passé copie l'unité de chaque ligne du devis (DevisLigne.unite, aujourd'hui perdue) :
    // « heure » pour la main d'œuvre (catalogue/main-oeuvre.ts), l'unité saisie sur une ligne ordinaire, rien sans unité ; aucun
    // cas ni copie. Écarte une unité fixe (« heure » partout) et l'unité perdue (nulle partout).
    test('facture au temps passé : chaque ligne reprend l’unité de sa ligne de devis, sans cas ni copie (C6)', async () => {
      const { intervention } = await o.interventionTempsPasse('unités', '3', [
        { designation: 'TEST fourniture au mètre linéaire', nature: 'FOURNITURE', quantite: 2, prixUnitaireHt: 10, tauxTva: 0, unite: 'ml' },
        { designation: 'TEST fourniture sans unité', nature: 'FOURNITURE', quantite: 1, prixUnitaireHt: 5, tauxTva: 20 },
      ]);
      const f = await o.factureTempsPasse(intervention.id);
      const lignes = await o.lignes(f.id);
      assert.deepEqual(lignes.map((l) => [l.designation, l.unite]), [
        ['TEST FE-2b-1 main d’œuvre unités', 'heure'], ['TEST fourniture au mètre linéaire', 'ml'], ['TEST fourniture sans unité', null],
      ]);
      for (const l of lignes) assert.deepEqual([l.casTvaZeroId, o.copies(l)], [null, COPIES_NULLES], l.designation);
    });

    // § 2.2 et FE-2b Q4, réponse A de Nelson du 13-12-2026 (« Q4: A » ; lot CR-S1, qui remplace l'option B appliquée jusque-là) :
    // la ligne d'une facture d'échéance naît avec l'unité fixe « période », même quand la ligne du contrat en porte une autre ;
    // l'unité du contrat reste dans le registre des échéances (EcheanceFacturee.unite) et dans la désignation quand la quantité
    // diffère de 1 ; aucun cas, aucune copie sur le brouillon. Test inversé par le lot CR-S1 (il attendait l'unité nulle de
    // l'option B). Écarte l'option B (unité nulle) et une copie de l'unité du contrat (« mois » avec une quantité de 1, avis du
    // 13-12-2026 sur le cadrage FE-2b, § 3.3).
    test('facture d’échéance : la ligne naît avec l’unité « période », sans cas, même si la ligne du contrat a une autre unité ; le registre garde l’unité du contrat (C6, FE-2b Q4 A)', async () => {
      const { facture } = await brouillonEcheance({ unite: 'mois', quantite: '2' });
      const [ligne] = await o.lignes(facture.id);
      assert.deepEqual(sansChoix(ligne), ['période', null, COPIES_NULLES]);
      assert.match(ligne.designation, /\(2 mois\)/, 'quantité et unité du contrat dans la désignation');
      assert.deepEqual((await b.echeancesDeFacture(facture.id)).map((e) => e.unite), ['mois']);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // PATCH d'une ligne (§ 2.3 ; C7).
    // ------------------------------------------------------------------------------------------------------------------

    // Le PATCH modifie l'unité et le cas d'un brouillon de toute origine : saisi, au temps passé, d'échéance (le garde de K-1b
    // est relâché pour les sept colonnes du lot, § 4.5). Chaque modification s'inscrit au journal de la facture
    // (MODIFICATION_BROUILLON_LIGNE), l'avant et l'après dans `detail` (exemple du cadrage : « Ligne 2 : unité « h » →
    // « heure » ; cas de TVA à 0 % « — » → « <libellé> » »). Aucune copie n'est posée. Écarte : un PATCH réservé aux brouillons
    // saisis, une écriture non journalisée, un journal sans l'avant.
    test('PATCH d’une ligne : unité et cas modifiés sur un brouillon saisi, au temps passé et d’échéance, journalisés avec l’avant et l’après ; aucune copie (C7)', async () => {
      const cas = await o.creerCas('AE');
      // Brouillon saisi.
      const saisi = await o.brouillon([L('20 %', 3, 45, 20, { unite: 'forfait' }), L('0 %', 1, 1200, 0, { unite: 'h' })]);
      const [vingt, zero] = await o.lignes(saisi.id);
      await b.ok(o.patch(saisi.id, zero.id, { unite: 'heure', casTvaZeroId: cas.id }));
      assert.deepEqual(sansChoix((await o.lignes(saisi.id))[1]), ['heure', cas.id, COPIES_NULLES]);
      let journal = (await b.journalEnBase(saisi.id)).filter((j) => j.action === ACTION_LIGNE);
      assert.equal(journal.length, 1, 'une entrée au journal de la facture');
      const detail = normal(journal[0].detail);
      assert.ok(detail.startsWith('Ligne 2 :'), `ligne désignée par son rang : ${detail}`);
      assert.ok(detail.includes(normal('unité « h » → « heure »')), `avant et après de l’unité : ${detail}`);
      assert.ok(detail.includes(normal(`cas de TVA à 0 % « — » → « ${cas.libelle} »`)), `avant et après du cas : ${detail}`);
      assert.equal(journal[0].acteurId, b.secours.id);
      // Retrait du cas, puis unité de la ligne à 20 %.
      await b.ok(o.patch(saisi.id, zero.id, { unite: 'heure', casTvaZeroId: null }));
      await b.ok(o.patch(saisi.id, vingt.id, { unite: 'jour', casTvaZeroId: null }));
      assert.deepEqual((await o.lignes(saisi.id)).map((l) => [l.unite, l.casTvaZeroId]), [['jour', null], ['heure', null]]);
      journal = (await b.journalEnBase(saisi.id)).filter((j) => j.action === ACTION_LIGNE);
      assert.equal(journal.length, 3);
      assert.ok(normal(journal[1].detail).includes(normal(`cas de TVA à 0 % « ${cas.libelle} » → « — »`)), journal[1].detail);
      assert.ok(normal(journal[2].detail).startsWith('Ligne 1 :') && normal(journal[2].detail).includes(normal('unité « forfait » → « jour »')), journal[2].detail);

      // Brouillon au temps passé : cas sur sa ligne à 0 %.
      const { intervention } = await o.interventionTempsPasse('PATCH', '1', [{ designation: 'TEST fourniture TP à 0 %', nature: 'FOURNITURE', quantite: 1, prixUnitaireHt: 30, tauxTva: 0, unite: 'u' }]);
      const tp = await o.factureTempsPasse(intervention.id);
      const ligneTp = (await o.lignes(tp.id)).find((l) => l.tauxTva === '0.00');
      await b.ok(o.patch(tp.id, ligneTp.id, { unite: 'unité', casTvaZeroId: cas.id }));
      assert.deepEqual(sansChoix((await o.lignes(tp.id)).find((l) => l.id === ligneTp.id)), ['unité', cas.id, COPIES_NULLES]);
      assert.equal((await b.journalEnBase(tp.id)).filter((j) => j.action === ACTION_LIGNE).length, 1);

      // Brouillon d'échéance : la ligne, que K-1b figeait, reçoit l'unité et le cas ; ses montants ne changent pas.
      const { facture } = await brouillonEcheance();
      const [avant] = await o.lignes(facture.id);
      await b.ok(o.patch(facture.id, avant.id, { unite: 'période', casTvaZeroId: cas.id }));
      const [apres] = await o.lignes(facture.id);
      assert.deepEqual(sansChoix(apres), ['période', cas.id, COPIES_NULLES]);
      assert.deepEqual({ ...apres, unite: null, casTvaZeroId: null }, { ...avant, unite: null, casTvaZeroId: null }, 'le reste de la ligne est inchangé');
      assert.equal((await b.journalEnBase(facture.id)).filter((j) => j.action === ACTION_LIGNE).length, 1);
    });

    // § 2.3 : le PATCH « modifie unite et casTvaZeroId, et rien d'autre ». Un corps qui porte aussi un prix, une quantité, un
    // taux, une désignation ou un total ne change aucun de ces champs, ni les totaux, ni la ventilation (que la route refuse le
    // corps ou n'en retienne que les deux champs : le cadrage ne fixe pas ce choix). Écarte une route qui écrirait le corps tel
    // quel dans la ligne.
    test('PATCH : un corps qui porte aussi un prix, une quantité, un taux, une désignation ou un total ne change que l’unité et le cas, au plus', async () => {
      const f = await o.brouillon([L('0 % à protéger', 2, 50, 0), L('20 %', 1, 10, 20)]);
      const [ligne] = await o.lignes(f.id);
      const montants = async () => ({
        lignes: (await o.lignes(f.id)).map((l) => [l.designation, l.nature, l.quantite, l.prixUnitaireHt, l.tauxTva, l.totalHt, l.totalTtc]),
        facture: Object.values((await b.sql.query('SELECT "totalHt"::text, "totalTva"::text, "totalTtc"::text FROM "Facture" WHERE "id" = $1', [f.id])).rows[0]),
        ventilation: await b.ventilation(f.id),
      });
      const avant = await montants();
      const res = await o.patch(f.id, ligne.id, { unite: 'kg', casTvaZeroId: null, designation: 'TEST désignation pirate', quantite: 7, prixUnitaireHt: 999, tauxTva: 20, totalHt: 1, totalTtc: 1, nature: 'ARTICLE', ordre: 9 });
      assert.ok([200, 400].includes(res.status), `${res.status} ${JSON.stringify(res.body)}`);
      assert.deepEqual(await montants(), avant, 'désignation, nature, quantité, prix, taux, totaux et ventilation inchangés');
      assert.equal((await o.lignes(f.id))[0].ordre, 0);
    });

    // Choix du code, absents du cadrage, tranchés par Claude Code le 13-12-2026 (à tester tels quels) : un PATCH qui ne change ni
    // l'unité ni le cas de la ligne est refusé (409 « La ligne est inchangée. »), sans écriture ni entrée au journal ; un corps
    // qui porte une autre clé que `unite` et `casTvaZeroId` est refusé (400) avant toute lecture, comme un corps vide. Écarte une
    // entrée MODIFICATION_BROUILLON_LIGNE sans changement, et une route qui retiendrait les deux champs d'un corps en trop.
    test('PATCH sans changement refusé (409) ; clé en trop ou corps vide refusés (400) ; rien d’écrit', async () => {
      const cas = await o.creerCas('AE');
      const f = await o.brouillon([L('0 % inchangée', 1, 100, 0, { unite: 'heure', casTvaZeroId: cas.id }), L('20 % inchangée', 1, 10, 20)]);
      const [zero, vingt] = await o.lignes(f.id);
      const inchangee = 'La ligne est inchangée.';
      await b.refuse(() => o.patch(f.id, zero.id, { unite: 'heure', casTvaZeroId: cas.id }), 409, inchangee, 'unité et cas identiques');
      await b.refuse(() => o.patch(f.id, zero.id, { unite: ' heure ' }), 409, inchangee, 'unité seule, identique après nettoyage');
      await b.refuse(() => o.patch(f.id, zero.id, { casTvaZeroId: cas.id }), 409, inchangee, 'cas seul, identique');
      await b.refuse(() => o.patch(f.id, vingt.id, { unite: null, casTvaZeroId: null }), 409, inchangee, 'ligne sans unité ni cas, laissée vide');
      await b.refuse(() => o.patch(f.id, vingt.id, { unite: '   ' }), 409, inchangee, 'unité de blancs sur une ligne sans unité');
      const cleEnTrop = 'Seules l’unité et le cas de TVA à 0 % d’une ligne de brouillon se modifient ici.';
      for (const [quoi, corps] of [
        ['quantité en trop', { unite: 'jour', quantite: 2 }], ['prix en trop', { unite: 'jour', prixUnitaireHt: 1 }],
        ['désignation en trop', { casTvaZeroId: null, designation: 'TEST pirate' }], ['copie en trop', { unite: 'jour', tvaMention: 'TEST Autoliquidation pirate' }],
      ]) await b.refuse(() => o.patch(f.id, zero.id, corps), 400, cleEnTrop, quoi);
      await b.refuse(() => o.patch(f.id, zero.id, {}), 400, 'Aucune modification : indiquez l’unité ou le cas de TVA à 0 % de la ligne.', 'corps vide');
      assert.deepEqual((await b.journalEnBase(f.id)).filter((j) => j.action === ACTION_LIGNE), [], 'aucune entrée au journal');
    });

    // C7 : refus du PATCH, sans écriture : pièce émise (409, au lieu de l'exception du déclencheur facture_ligne_figee), avoir
    // (409), ligne d'une autre pièce (404, N14 : « comme une pièce hors périmètre »), pièce ou ligne inconnue (404), cas sur une
    // ligne à 20 % (C5), cas désactivé (C5), unité de 41 caractères. Écarte : un PATCH qui retrouverait la ligne par son seul
    // identifiant (la `ligneId` d'une autre pièce serait modifiée) ; un 500 sur une pièce émise. FE-2d-1 : la pièce émise
    // porte le cas sur sa ligne à 0 % (sans cas, son émission serait refusée).
    test('PATCH refusé sans écriture : pièce émise ou avoir (409), ligne d’une autre pièce ou inconnue (404), pièce inconnue (404), cas sur une ligne à 20 %, cas désactivé, unité trop longue (C7, C5)', async () => {
      const cas = await o.creerCas('AE');
      const emise = await o.brouillon([L('0 % émise', 1, 100, 0, { casTvaZeroId: cas.id })]);
      await b.emise(emise.id);
      const [ligneEmise] = await o.lignes(emise.id);
      await o.refus(() => o.patch(emise.id, ligneEmise.id, { unite: 'heure', casTvaZeroId: cas.id }), 409, 'pièce émise');
      await o.refus(() => o.patch(emise.id, ligneEmise.id, { unite: 'heure', casTvaZeroId: null }), 409, 'pièce émise, unité seule');
      const { avoir } = await b.ok(b.avoirTotal(emise.id));
      const [ligneAvoir] = await o.lignes(avoir.id);
      await o.refus(() => o.patch(avoir.id, ligneAvoir.id, { unite: 'heure', casTvaZeroId: cas.id }), 409, 'avoir');

      const brouillon = await o.brouillon([L('20 %', 1, 10, 20), L('0 %', 1, 10, 0)]);
      const autre = await o.brouillon([L('0 % d’une autre pièce', 1, 10, 0)]);
      const [vingt, zero] = await o.lignes(brouillon.id);
      const [ligneAutre] = await o.lignes(autre.id);
      await o.refus(() => o.patch(brouillon.id, ligneAutre.id, { unite: 'heure', casTvaZeroId: cas.id }), 404, 'ligne d’une autre pièce');
      await o.refus(() => o.patch(brouillon.id, randomUUID(), { unite: 'heure', casTvaZeroId: cas.id }), 404, 'ligne inconnue');
      await o.refus(() => o.patch(randomUUID(), zero.id, { unite: 'heure', casTvaZeroId: cas.id }), 404, 'pièce inconnue');
      await o.refus(() => o.patch(brouillon.id, vingt.id, { unite: 'heure', casTvaZeroId: cas.id }), STATUTS.casSurTauxNonNul, 'cas sur une ligne à 20 %');
      const desactive = await b.ok(o.desactiver(await o.creerCas('E')));
      await o.refus(() => o.patch(brouillon.id, zero.id, { unite: 'heure', casTvaZeroId: desactive.id }), STATUTS.casInactifPatch, 'cas désactivé');
      await o.refus(() => o.patch(brouillon.id, zero.id, { unite: 'heure', casTvaZeroId: randomUUID() }), STATUTS.casInactifPatch, 'cas inconnu');
      await o.refus(() => o.patch(brouillon.id, zero.id, { unite: `TEST-${'u'.repeat(36)}`, casTvaZeroId: null }), 400, 'unité de 41 caractères');
      assert.deepEqual([...(await o.lignes(autre.id)).map(sansChoix), ...(await o.lignes(brouillon.id)).map(sansChoix)], Array(3).fill([null, null, COPIES_NULLES]));
    });

    // Q7 B étendue par FE-2b Q1 A, deuxième point : le PATCH. Une ligne reçoit un second cas, de même catégorie ou d'une autre :
    // 409, rien d'écrit ; le même cas qu'une autre ligne : admis ; remplacer le seul cas de la pièce par un autre : admis.
    // Écarte : la règle contournée au PATCH (mutant du § 10.2) ; une règle qui compterait le cas que la ligne modifiée porte
    // déjà (le remplacement serait refusé). Correctif FE-2b Q2 A : le brouillon, mêlé dès sa création sous l'option B, naît sans
    // cas et reçoit le cas A sur sa ligne 1 par le PATCH, admis bien qu'il rende la pièce mêlée (MQ-3).
    test('un cas par facture au PATCH : un second cas refusé (409, rien d’écrit) ; le même cas sur une autre ligne, ou le remplacement du seul cas, admis (C8)', async () => {
      const a = await o.creerCas('AE');
      const autreAe = await o.creerCas('AE');
      const e = await o.creerCas('E');
      const f = await o.brouillon([L('0 % cas A', 1, 100, 0), L('0 % sans cas', 1, 50, 0), L('0 % sans cas bis', 1, 30, 0)]);
      const [l1, l2] = await o.lignes(f.id);
      await b.ok(o.patch(f.id, l1.id, { casTvaZeroId: a.id }));
      await o.refus(() => o.patch(f.id, l2.id, { unite: null, casTvaZeroId: autreAe.id }), 409, 'second cas de la même catégorie');
      await o.refus(() => o.patch(f.id, l2.id, { unite: null, casTvaZeroId: e.id }), 409, 'second cas d’une autre catégorie');
      for (const code of ASSISTANTES) await o.refus(() => o.patch(f.id, l2.id, { unite: null, casTvaZeroId: e.id }, b.par(code)), 404, `${code} : brouillon de l’administration hors périmètre`);
      await b.ok(o.patch(f.id, l2.id, { unite: null, casTvaZeroId: a.id }));
      await o.refus(() => o.patch(f.id, l1.id, { unite: null, casTvaZeroId: e.id }), 409, 'la ligne 1 change de cas alors que la ligne 2 porte encore A');
      assert.deepEqual((await o.lignes(f.id)).map((l) => l.casTvaZeroId), [a.id, a.id, null]);
      const seul = await o.brouillon([L('0 % seul cas', 1, 100, 0, { casTvaZeroId: a.id }), L('20 %', 1, 10, 20)]);
      const [ligneSeule] = await o.lignes(seul.id);
      await b.ok(o.patch(seul.id, ligneSeule.id, { unite: null, casTvaZeroId: e.id }));
      assert.deepEqual((await o.lignes(seul.id)).map((l) => l.casTvaZeroId), [e.id, null]);
    });

    // Droits et périmètre (§ 7, M-1) : requireGestionFactures. L'administration (quatre comptes) modifie une ligne ; l'assistante
    // technique choisit unité et cas à la création de son brouillon, et l'autre assistante les modifie (périmètre du poste),
    // brouillon d'échéance compris ; elle lit l'entrée du journal sans retrait (§ 7 : elle ne contient aucun montant) et les
    // colonnes de la ligne avec la facture (GET /api/factures). Un brouillon de l'administration lui répond 404 ; les sept autres
    // types 403 au message de la garde ; sans session ou par une clé d'intégration 401 ; aucune route /api/v1. Sans écriture.
    test('droits du PATCH : administration admise ; assistante technique sur les brouillons de son poste, d’échéance compris, 404 ailleurs ; autres types 403 ; sans session ou clé d’intégration 401 ; aucune route /api/v1 (C7)', async () => {
      const cas = await o.creerCas('AE');
      const admin = await o.brouillon([L('0 % de l’administration', 1, 100, 0)]);
      const [ligneAdmin] = await o.lignes(admin.id);
      for (const [i, code] of ADMINISTRATION.entries()) await b.ok(o.patch(admin.id, ligneAdmin.id, { unite: `u${i}`, casTvaZeroId: cas.id }, b.par(code)));
      assert.deepEqual(sansChoix((await o.lignes(admin.id))[0]), [`u${ADMINISTRATION.length - 1}`, cas.id, COPIES_NULLES]);

      const at = await o.brouillon([L('0 % de l’assistante', 1, 100, 0, { unite: 'h', casTvaZeroId: cas.id }), L('20 %', 1, 10, 20)], b.par('AT'));
      const [ligneAt] = await o.lignes(at.id);
      assert.deepEqual([ligneAt.unite, ligneAt.casTvaZeroId], ['h', cas.id]);
      await b.ok(o.patch(at.id, ligneAt.id, { unite: 'heure', casTvaZeroId: null }, b.par('AT2')));
      const journal = await b.journal(at.id, b.par('AT'));
      const entree = journal.find((j) => j.action === ACTION_LIGNE);
      assert.ok(entree, 'l’assistante lit l’entrée de la ligne');
      assert.equal(entree.detail, (await b.journalEnBase(at.id)).find((j) => j.action === ACTION_LIGNE).detail, 'détail rendu sans retrait');
      const lue = (await b.ok(b.appeler('get', '/factures', undefined, b.par('AT')))).find((f) => f.id === at.id);
      assert.deepEqual(lue.lignes.map((l) => [l.unite, l.casTvaZeroId]), [['heure', null], [null, null]], 'colonnes de la ligne lues avec la facture');
      const { facture: echeanceAt } = await brouillonEcheance({ auth: b.par('AT') });
      const [ligneEcheance] = await o.lignes(echeanceAt.id);
      await b.ok(o.patch(echeanceAt.id, ligneEcheance.id, { unite: 'période', casTvaZeroId: cas.id }, b.par('AT2')));
      assert.deepEqual(sansChoix((await o.lignes(echeanceAt.id))[0]), ['période', cas.id, COPIES_NULLES]);

      for (const code of ASSISTANTES) await o.refus(() => o.patch(admin.id, ligneAdmin.id, { unite: 'x', casTvaZeroId: null }, b.par(code)), 404, `${code} : brouillon de l’administration`);
      for (const code of AUTRES_TYPES) {
        for (const [id, ligneId] of [[at.id, ligneAt.id], [randomUUID(), randomUUID()]]) await b.refuse(() => o.patch(id, ligneId, { unite: 'x', casTvaZeroId: null }, b.par(code)), 403, MESSAGES.gestion, code);
      }
      const cle = await o.cleIntegration();
      await b.refuse(() => o.patch(at.id, ligneAt.id, { unite: 'x', casTvaZeroId: null }, null), 401, MESSAGES.authentification, 'sans session');
      await b.refuse(() => o.patch(at.id, ligneAt.id, { unite: 'x', casTvaZeroId: null }, b.entete(cle.apiKey)), 401, MESSAGES.session, 'clé d’intégration');
      const v1 = await b.request(b.app).patch(`/api/v1${ROUTES_FE2B.ligne(at.id, ligneAt.id)}`).set(b.entete(cle.apiKey)).send({ unite: 'x' });
      assert.equal(v1.status, 404, 'aucune route /api/v1');
      assert.equal((await o.lignes(at.id))[0].unite, 'heure');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Émission : règle d'un cas, copies figées (§ 2.4 ; C8, C9).
    // ------------------------------------------------------------------------------------------------------------------

    // Troisième point de la règle : l'émission, sous le verrou, avant le numéro. L'API refusant deux cas à la création et au
    // PATCH, le brouillon à deux cas est construit par une écriture SQL directe (fixture : seule voie pour l'atteindre, une
    // course que le verrou de la pièce empêche, T1). L'émission répond 409, sans numéro consommé, sans copie ni écriture
    // comptable, et le brouillon reste brouillon. Écarte un refus rendu après la séquence, sans lever d'erreur, qui validerait la
    // transaction et consommerait le numéro (un refus levé après la séquence ne le perdrait pas : l'annulation de la transaction
    // rend le numéro ; N1 de l'audit des montants de #859), et un contrôle absent à l'émission (une pièce émise porterait deux
    // motifs pour un seul taux). Correctif FE-2b Q2 A : les deux lignes naissent au cas A (une ligne sans cas rendrait le
    // brouillon mêlé, refusé à la création), la seconde passe au cas E en SQL, puis revient au cas A pour le témoin.
    test('un cas par facture à l’émission : un brouillon à deux cas, posé en SQL, est refusé (409) sans numéro consommé, sans copie ni écriture (C8)', async () => {
      const a = await o.creerCas('AE');
      const e = await o.creerCas('E');
      const f = await o.brouillon([L('0 % cas A', 1, 100, 0, { casTvaZeroId: a.id }), L('0 % second cas', 1, 50, 0, { casTvaZeroId: a.id })]);
      const [, l2] = await o.lignes(f.id);
      await b.sql.query('UPDATE "FactureLigne" SET "casTvaZeroId" = $2 WHERE "id" = $1', [l2.id, e.id]);
      const sequence = await b.sequence(o.annee());
      await o.refus(() => b.emettre(f.id), 409, 'émission d’un brouillon à deux cas');
      await o.refus(() => b.emettre(f.id, b.par('DIR')), 409, 'émission par le directeur');
      assert.equal(await b.sequence(o.annee()), sequence, 'aucun numéro consommé');
      const piece = await b.facture(f.id);
      assert.deepEqual([piece.statut, piece.numero], ['BROUILLON', null]);
      for (const l of await o.lignes(f.id)) assert.deepEqual(o.copies(l), COPIES_NULLES);
      // Témoin : la seconde ligne remise au cas A, la même pièce s'émet.
      await b.sql.query('UPDATE "FactureLigne" SET "casTvaZeroId" = $2 WHERE "id" = $1', [l2.id, a.id]);
      await b.emise(f.id);
      assert.equal(await b.sequence(o.annee()), sequence + 1);
    });

    // C9 : à l'émission, chaque ligne reçoit le code de son unité tiré de la correspondance DU JOUR (nul sans unité ou sans
    // correspondance), et chaque ligne à 0 % qui porte un cas, les quatre champs du cas DU JOUR ; une ligne à 0 % sans cas et
    // une ligne à 20 % n'ont ni catégorie ni motif (M-9 : S est dérivé par FE-2d). Le cas et la correspondance sont changés
    // entre le choix et l'émission : la copie prend la valeur du jour. Après l'émission, le cas est modifié puis désactivé, la
    // correspondance modifiée puis supprimée : la pièce ne change pas ; une écriture SQL directe sur ses lignes est refusée.
    // Écarte : « copie lue au lieu du cas du jour, ou l'inverse » (mutant du § 10.2), une copie posée sans cas, une catégorie
    // posée sur 20 %, une pièce qui suivrait le cas après coup. Correctif FE-2b Q2 A : la ligne à 0 % d'unité sans
    // correspondance porte aussi le cas (sans cas, la pièce serait mêlée et refusée à la création) ; la ligne à 0 % sans cas
    // passe dans une pièce sans aucun cas, au dernier test de la section « Avoirs » (copies posées en SQL direct).
    test('émission : copies de l’unité et du cas du jour sur les seules lignes concernées ; changements du cas et de la correspondance après coup sans effet ; écriture SQL refusée (C9)', async () => {
      let cas = await o.creerCas('AE');
      const u1 = o.unite('heure');
      const u2 = o.unite('sans-code');
      const correspondance = await o.creerCorrespondance(u1, 'HUR');
      const f = await o.brouillon([
        L('20 % avec unité', 3, 45, 20, { unite: u1 }),
        L('0 % unité et cas', 1, 1200, 0, { unite: u1, casTvaZeroId: cas.id }),
        L('0 % unité sans correspondance, avec cas', 1, 80, 0, { unite: u2, casTvaZeroId: cas.id }),
        L('0 % cas sans unité', 1, 20, 0, { casTvaZeroId: cas.id }),
      ]);
      // Changements entre le choix et l'émission.
      cas = await o.modifierCas(cas, { tvaMention: `TEST Autoliquidation : mention du jour ${b.suffixe()}`, tvaMotifTexte: `TEST motif du jour ${b.suffixe()}` });
      await b.ok(o.modifierCorrespondance(correspondance.id, u1, 'C62'));
      for (const l of await o.lignes(f.id)) assert.deepEqual(o.copies(l), COPIES_NULLES, 'toujours aucune copie sur le brouillon');
      await b.emise(f.id);
      const emises = await o.lignes(f.id);
      assert.deepEqual(emises.map((l) => o.choixEtCopies(l)), [
        { unite: u1, casTvaZeroId: null, ...COPIES_NULLES, uniteCode: 'C62' },
        { unite: u1, casTvaZeroId: cas.id, ...o.copiesDuCas(cas, 'C62') },
        { unite: u2, casTvaZeroId: cas.id, ...o.copiesDuCas(cas, null) },
        { unite: null, casTvaZeroId: cas.id, ...o.copiesDuCas(cas, null) },
      ]);
      // Après l'émission : la pièce ne suit plus ni le cas ni la correspondance.
      cas = await o.modifierCas(cas, { tvaMention: `TEST Autoliquidation : mention d’après ${b.suffixe()}` });
      await b.ok(o.desactiver(cas));
      await b.ok(o.modifierCorrespondance(correspondance.id, u1, 'DAY'));
      assert.equal((await o.supprimerCorrespondance(correspondance.id)).status, STATUTS.suppression);
      assert.deepEqual(await o.lignes(f.id), emises, 'lignes émises inchangées');
      for (const [colonne, valeur] of [['unite', 'autre'], ['casTvaZeroId', null], ['uniteCode', 'DAY'], ['tvaCategorie', 'E'], ['tvaMotifCode', 'VATEX-EU-D'], ['tvaMotifTexte', 'TEST'], ['tvaMention', 'TEST falsifiée']]) {
        const erreur = await b.essaiSql([[`UPDATE "FactureLigne" SET "${colonne}" = $2 WHERE "id" = $1`, [emises[1].id, valeur]]]);
        assert.ok(erreur?.message?.includes(MESSAGES.lignesFigees), `${colonne} : écriture directe refusée (${JSON.stringify(erreur)})`);
      }
    });

    // C9, facture d'échéance : le cas et l'unité, choisis sur le brouillon par le PATCH, sont copiés à l'émission comme sur toute
    // facture, le garde de K-1b n'admettant que les sept colonnes du lot. Avant l'émission, ses montants, sa quantité et son taux
    // restent refusés en SQL direct (23514) ; ses montants ne changent pas. Écarte un garde relâché au-delà des sept colonnes, et
    // une émission d'échéance qui échouerait sur le garde.
    test('facture d’échéance : unité et cas choisis sur le brouillon, copiés à l’émission ; montants, quantité et taux refusés en SQL (C9)', async () => {
      const cas = await o.creerCas('AE');
      const unite = o.unite('période');
      await o.creerCorrespondance(unite, 'C62');
      const { facture } = await brouillonEcheance({ prix: '250' });
      const [ligne] = await o.lignes(facture.id);
      await b.ok(o.patch(facture.id, ligne.id, { unite, casTvaZeroId: cas.id }));
      for (const [colonne, valeur] of [['prixUnitaireHt', '1.00'], ['totalHt', '1.00'], ['quantite', '2'], ['tauxTva', '20']]) {
        const erreur = await b.essaiSql([[`UPDATE "FactureLigne" SET "${colonne}" = $2::numeric WHERE "id" = $1`, [ligne.id, valeur]]], { immediat: false });
        assert.equal(erreur?.code, '23514', `${colonne} : refusé dès l’écriture (${JSON.stringify(erreur)})`);
      }
      await b.emise(facture.id);
      const [emise] = await o.lignes(facture.id);
      assert.deepEqual(o.choixEtCopies(emise), { unite, casTvaZeroId: cas.id, ...o.copiesDuCas(cas, 'C62') });
      assert.deepEqual([emise.quantite, emise.prixUnitaireHt, emise.totalHt, emise.totalTtc, emise.tauxTva], ['1.000', '250.00', '250.00', '250.00', '0.00']);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Désactivation d'un cas et verrous (§ 5, § 13 ; C5, N14, T1).
    // ------------------------------------------------------------------------------------------------------------------

    // M-3 : un cas porté par un brouillon ne se désactive pas (409, rien d'écrit) ; une fois la facture émise, il se désactive ;
    // désactivé, il n'est plus choisi (création et PATCH refusés) ; réactivé, il l'est de nouveau. Écarte une désactivation qui
    // compterait les pièces émises (le cas ne se désactiverait jamais) ou ignorerait les brouillons.
    test('un cas porté par un brouillon ne se désactive pas (409) ; il se désactive une fois la facture émise, n’est plus choisi, puis se réactive (C5, M-3)', async () => {
      let cas = await o.creerCas('AE');
      const f = await o.brouillon([L('0 % cas porté', 1, 100, 0, { casTvaZeroId: cas.id })]);
      await o.refus(() => o.desactiver(cas), 409, 'cas porté par un brouillon');
      await o.refus(() => o.desactiver(cas, b.par('DIR')), 409, 'cas porté par un brouillon, par le directeur');
      await b.emise(f.id);
      cas = await b.ok(o.desactiver(cas));
      assert.equal((await o.casEnBase(cas.id)).actif, false);
      await o.refus(() => o.creerBrouillon([L('0 % cas désactivé', 1, 10, 0, { casTvaZeroId: cas.id })]), STATUTS.casInactifCreation, 'création avec le cas désactivé');
      const autre = await o.brouillon([L('0 % sans cas', 1, 10, 0)]);
      const [ligne] = await o.lignes(autre.id);
      await o.refus(() => o.patch(autre.id, ligne.id, { unite: null, casTvaZeroId: cas.id }), STATUTS.casInactifPatch, 'PATCH avec le cas désactivé');
      cas = await b.ok(o.reactiver(cas));
      await b.ok(o.patch(autre.id, ligne.id, { unite: null, casTvaZeroId: cas.id }));
      // Le cas porté par ce nouveau brouillon ne se désactive plus.
      await o.refus(() => o.desactiver(cas), 409, 'cas de nouveau porté par un brouillon');
    });

    // N14 de la vérification : la création d'un brouillon avec un cas prend ce cas en partage (FOR SHARE), puis contrôle qu'il
    // est actif. Une transaction tient la ligne du cas en exclusif et le désactive, comme la désactivation (paramétrage, puis
    // `FOR UPDATE` du cas) : la création attend, puis lit le cas désactivé et refuse. Aucun brouillon ne porte un cas désactivé.
    // Écarte une création qui lirait le cas sans le prendre en partage : elle passerait, le brouillon n'étant pas encore visible
    // de la désactivation (mutant de N14).
    test('verrou N14 : une création de brouillon concurrente de la désactivation de son cas attend le cas, puis le refuse ; aucun brouillon ne porte un cas désactivé (C5)', async () => {
      const cas = await o.creerCas('AE');
      const client = await b.nouveauClient('N14');
      const avant = await o.facturesDuClient(client.id);
      const { attend, reponses: [res] } = await tenirEtAppeler(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "CasTvaZero" WHERE "id" = ${cas.id} FOR UPDATE`;
        await tx.$executeRaw`UPDATE "CasTvaZero" SET "actif" = false, "updatedAt" = now() WHERE "id" = ${cas.id}`;
      }, () => o.creerBrouillon([L('0 % cas en cours de désactivation', 1, 10, 0, { casTvaZeroId: cas.id })], b.par('SA'), client), 'cas tenu et désactivé');
      assert.ok(attend, 'la création attend la ligne du cas');
      assert.equal(res.status, STATUTS.casInactifCreation, `création refusée : ${res.status} ${JSON.stringify(res.body)}`);
      assert.equal(await o.facturesDuClient(client.id), avant, 'aucun brouillon créé');
      const { rows } = await b.sql.query('SELECT count(*)::int AS n FROM "FactureLigne" l JOIN "CasTvaZero" c ON c."id" = l."casTvaZeroId" JOIN "Facture" f ON f."id" = l."factureId" WHERE NOT c."actif" AND f."statut" = \'BROUILLON\'');
      assert.equal(rows[0].n, 0, 'aucun brouillon ne porte un cas désactivé');
    });

    // § 2.3, point 4 : le PATCH lit le cas en partage, après le verrou de la pièce. La même désactivation concurrente le fait
    // attendre, puis refuser ; la ligne est inchangée.
    test('verrou : un PATCH concurrent de la désactivation de son cas attend le cas, puis le refuse (C5)', async () => {
      const cas = await o.creerCas('AE');
      const f = await o.brouillon([L('0 %', 1, 10, 0)]);
      const [ligne] = await o.lignes(f.id);
      const { attend, reponses: [res] } = await tenirEtAppeler(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "CasTvaZero" WHERE "id" = ${cas.id} FOR UPDATE`;
        await tx.$executeRaw`UPDATE "CasTvaZero" SET "actif" = false, "updatedAt" = now() WHERE "id" = ${cas.id}`;
      }, () => o.patch(f.id, ligne.id, { unite: null, casTvaZeroId: cas.id }), 'cas tenu et désactivé');
      assert.ok(attend, 'le PATCH attend la ligne du cas');
      assert.equal(res.status, STATUTS.casInactifPatch, `${res.status} ${JSON.stringify(res.body)}`);
      assert.deepEqual(sansChoix((await o.lignes(f.id))[0]), [null, null, COPIES_NULLES]);
      assert.equal((await b.journalEnBase(f.id)).filter((j) => j.action === ACTION_LIGNE).length, 0);
    });

    // Audit des droits de #859 (mutant « désactivation sans FOR UPDATE du cas », tvaZeroUnites/routes.ts) : une transaction prend
    // le cas en partage (FOR SHARE), comme la création d'un brouillon ou le PATCH d'une ligne, et le pose sur une ligne de
    // brouillon sans encore se valider. La désactivation attend la ligne du cas, puis voit le brouillon et refuse (409) ; le cas
    // reste actif. Écarte une désactivation qui lirait les brouillons avant de prendre le cas : elle ne verrait pas la ligne non
    // validée, attendrait à son UPDATE, puis passerait, et un brouillon porterait un cas désactivé.
    test('verrou : une désactivation concurrente d’une transaction qui pose le cas sur un brouillon attend le cas, voit le brouillon et refuse (409) ; le cas reste actif (C5)', async () => {
      const cas = await o.creerCas('AE');
      const f = await o.brouillon([L('0 % cas posé en partage', 1, 10, 0)]);
      const [ligne] = await o.lignes(f.id);
      const { attend, reponses: [res] } = await tenirEtAppeler(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "CasTvaZero" WHERE "id" = ${cas.id} FOR SHARE`;
        await tx.$executeRaw`UPDATE "FactureLigne" SET "casTvaZeroId" = ${cas.id} WHERE "id" = ${ligne.id}`;
      }, () => o.desactiver(cas), 'cas tenu en partage et posé sur un brouillon');
      assert.ok(attend, 'la désactivation attend la ligne du cas');
      assert.equal(res.status, 409, `${res.status} ${JSON.stringify(res.body)}`);
      assert.equal((await o.casEnBase(cas.id)).actif, true, 'le cas reste actif');
      assert.equal((await o.lignes(f.id))[0].casTvaZeroId, cas.id);
      const { rows } = await b.sql.query('SELECT count(*)::int AS n FROM "FactureLigne" l JOIN "CasTvaZero" c ON c."id" = l."casTvaZeroId" JOIN "Facture" f ON f."id" = l."factureId" WHERE NOT c."actif" AND f."statut" = \'BROUILLON\'');
      assert.equal(rows[0].n, 0, 'aucun brouillon ne porte un cas désactivé');
    });

    // T1 du contrôle : deux PATCH simultanés posent deux cas différents sur deux lignes d'un même brouillon. Ils se sérialisent sur
    // la pièce (`Facture` FOR UPDATE, § 2.3 point 1) : l'un passe, l'autre reçoit 409, et la pièce ne porte qu'un cas. La pièce est
    // tenue par une transaction de test le temps que les deux attendent. Écarte un verrou pris sur la seule ligne : chacun
    // vérifierait la règle sans voir l'autre, et la pièce porterait deux cas.
    test('T1 : deux PATCH simultanés qui posent deux cas différents sur deux lignes d’un même brouillon : l’un passe, l’autre reçoit 409', async () => {
      const a = await o.creerCas('AE');
      const e = await o.creerCas('E');
      const f = await o.brouillon([L('0 % ligne 1', 1, 100, 0), L('0 % ligne 2', 1, 50, 0)]);
      const [l1, l2] = await o.lignes(f.id);
      const { attend, reponses } = await tenirEtAppeler(
        (tx) => tx.$queryRaw`SELECT "id" FROM "Facture" WHERE "id" = ${f.id} FOR UPDATE`,
        () => [o.patch(f.id, l1.id, { unite: null, casTvaZeroId: a.id }), o.patch(f.id, l2.id, { unite: null, casTvaZeroId: e.id }, b.par('AD'))],
        'pièce tenue', { auMoins: 2 },
      );
      assert.ok(attend, 'les deux PATCH attendent la pièce');
      assert.deepEqual(reponses.map((r) => r.status).sort(), [200, 409], reponses.map((r) => `${r.status} ${JSON.stringify(r.body)}`).join(' | '));
      const cas = (await o.lignes(f.id)).map((l) => l.casTvaZeroId).filter(Boolean);
      assert.equal(cas.length, 1, 'la pièce ne porte qu’un cas');
      assert.equal((await b.journalEnBase(f.id)).filter((j) => j.action === ACTION_LIGNE).length, 1, 'une seule entrée au journal');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Avoirs (§ 2.2, § 2.6 ; C10).
    // ------------------------------------------------------------------------------------------------------------------

    // Avoir total : il recopie toute colonne des lignes d'origine (routes.ts:526), unités, cas et copies, telles qu'émises, même
    // après que le cas et la correspondance ont changé ; une pièce sans copie donne un avoir sans copie. Écarte un avoir total
    // qui relirait le cas ou la correspondance du jour, ou qui perdrait l'unité. FE-2d-1 : une pièce dont une ligne à 0 % est
    // sans cas ne s'émet plus ; la pièce sans copie est une pièce sans ligne à 0 % ni unité.
    test('avoir total : unités, cas et copies de la facture d’origine recopiés, même après un changement du cas ; une pièce sans copie (lignes taxées sans unité) donne un avoir sans copie (C10)', async () => {
      let cas = await o.creerCas('AE');
      const u = o.unite('heure');
      const correspondance = await o.creerCorrespondance(u, 'HUR');
      const f = await o.brouillon([L('20 %', 3, 45, 20, { unite: u }), L('0 % cas', 1, 1200, 0, { unite: u, casTvaZeroId: cas.id })]);
      await b.emise(f.id);
      const origine = await o.lignes(f.id);
      cas = await o.modifierCas(cas, { tvaMention: `TEST Autoliquidation : après l’émission ${b.suffixe()}` });
      await b.ok(o.desactiver(cas));
      await b.ok(o.modifierCorrespondance(correspondance.id, u, 'DAY'));
      const { avoir } = await b.ok(b.avoirTotal(f.id));
      assert.deepEqual((await o.lignes(avoir.id)).map(o.choixEtCopies), origine.map(o.choixEtCopies), 'colonnes du lot recopiées');
      assert.equal((await o.lignes(avoir.id))[1].tvaMention, origine[1].tvaMention, 'mention de l’origine, non celle du jour');

      const sansCopie = await o.brouillon([L('10 % sans rien', 1, 80, 10), L('20 % sans rien', 1, 10, 20)]);
      await b.emise(sansCopie.id);
      const { avoir: avoirSansCopie } = await b.ok(b.avoirTotal(sansCopie.id));
      for (const l of await o.lignes(avoirSansCopie.id)) assert.deepEqual(sansChoix(l), [null, null, COPIES_NULLES]);
    });

    // Avoir partiel (§ 2.2, M-6) : l'unité est saisie ; son code est tiré de la correspondance DU JOUR (l'avoir naît émis) ; une
    // ligne à 0 % reprend le cas et les copies de la facture d'origine si toutes les lignes à 0 % de l'origine le portent, sans
    // choix possible ; une ligne à 20 % n'a ni cas ni catégorie. Écarte : le code d'unité de l'origine recopié (au lieu du
    // jour) ; le cas du jour (mention changée) au lieu des copies de l'origine. Correctif FE-2b Q2 A : une origine mêlée ne
    // s'émet plus ; l'avoir partiel d'une pièce mêlée émise avant le correctif (aucun cas repris, NC-1/3) est prouvé sans base
    // par lignesAvoirAvecCopies, en tête de fichier. FE-2d-1 : une origine dont une ligne à 0 % est sans cas ne s'émet plus ;
    // une origine sans ligne à 0 % donne une ligne d'avoir à 20 % sans cas, et sa ligne d'avoir à 0 % reste refusée (400,
    // inchangé : cadrage FE-2d-1, § 2.2, critère 5).
    test('avoir partiel : code d’unité du jour ; cas et copies de la facture d’origine si toutes ses lignes à 0 % le portent ; origine sans ligne à 0 % : ligne à 20 % sans cas, ligne à 0 % refusée (C10, M-6)', async () => {
      let cas = await o.creerCas('AE');
      const u1 = o.unite('heure');
      const u2 = o.unite('sans-code');
      const correspondance = await o.creerCorrespondance(u1, 'HUR');
      const f = await o.brouillon([L('20 %', 3, 45, 20, { unite: u1 }), L('0 % cas', 1, 1200, 0, { unite: u1, casTvaZeroId: cas.id })]);
      await b.emise(f.id);
      const [, origine0] = await o.lignes(f.id);
      await b.ok(o.modifierCorrespondance(correspondance.id, u1, 'DAY'));
      cas = await o.modifierCas(cas, { tvaMention: `TEST Autoliquidation : mention du jour de l’avoir ${b.suffixe()}` });
      const avoir = await b.ok(o.avoirPartiel(f.id, [L('avoir 0 %', 1, 200, 0, { unite: u1 }), L('avoir 20 %', 1, 10, 20, { unite: u2 }), L('avoir 0 % sans unité', 1, 50, 0)]), 201);
      const copiesOrigine = o.copies(origine0);
      assert.deepEqual((await o.lignes(avoir.id)).map(o.choixEtCopies), [
        { unite: u1, casTvaZeroId: cas.id, ...copiesOrigine, uniteCode: 'DAY' },
        { unite: u2, casTvaZeroId: null, ...COPIES_NULLES },
        { unite: null, casTvaZeroId: cas.id, ...copiesOrigine, uniteCode: null },
      ]);
      assert.notEqual(copiesOrigine.tvaMention, cas.tvaMention, 'témoin : la mention du jour diffère de celle de l’origine');

      const sansZero = await o.brouillon([L('20 % sans cas', 1, 80, 20)]);
      await b.emise(sansZero.id);
      const avoirSansZero = await b.ok(o.avoirPartiel(sansZero.id, [L('avoir 20 %', 1, 30, 20)]), 201);
      assert.deepEqual((await o.lignes(avoirSansZero.id)).map(sansChoix), [[null, null, COPIES_NULLES]]);
      await b.refuse(() => o.avoirPartiel(sansZero.id, [L('avoir 0 %', 1, 30, 0)]), 400, 'Le taux de TVA d’une ligne d’avoir doit être présent sur la facture d’origine.', 'ligne d’avoir à 0 % sur une origine sans ligne à 0 %');
      await o.refus(() => o.avoirPartiel(f.id, [L('avoir 0 %', 1, 5, 0, { unite: `TEST-${'u'.repeat(36)}` })]), 400, 'unité de 41 caractères sur un avoir partiel');
    });

    // T2 du contrôle et N6 : repondreExistant compare aussi l'unité. Une demande rejouée avec la même clé et les mêmes lignes rend
    // l'avoir déjà créé (200, `dejaEnregistre`, rien d'écrit) ; la même demande avec une autre unité, ou sans unité, n'est pas
    // confondue avec lui : 409, rien d'écrit. Écarte `unite` retirée de repondreExistant (mutant du § 10.2) : l'écran annoncerait
    // un avoir qui ne porte pas l'unité saisie.
    test('T2 : un avoir partiel rejoué avec une autre unité, ou sans unité, n’est pas rendu comme l’avoir existant (409) ; avec la même, il l’est (200) (C10, N6)', async () => {
      // FE-2d-1 : l'origine porte le cas sur sa ligne à 0 % (sans cas, elle ne s'émettrait pas).
      const cas = await o.creerCas('AE');
      const f = await o.brouillon([L('0 %', 1, 500, 0, { casTvaZeroId: cas.id })]);
      await b.emise(f.id);
      const cleEnvoi = randomUUID();
      const lignes = [L('avoir rejoué', 1, 20, 0, { unite: 'h' })];
      const avoir = await b.ok(o.avoirPartiel(f.id, lignes, { cleEnvoi }), 201);
      const rejeu = await b.sansEcriture(() => o.avoirPartiel(f.id, lignes, { cleEnvoi }), 200, 'même demande rejouée');
      assert.deepEqual([rejeu.id, rejeu.dejaEnregistre], [avoir.id, true]);
      await b.refuse(() => o.avoirPartiel(f.id, [L('avoir rejoué', 1, 20, 0, { unite: 'heure' })], { cleEnvoi }), 409, MESSAGES.cleDejaServie, 'autre unité');
      await b.refuse(() => o.avoirPartiel(f.id, [L('avoir rejoué', 1, 20, 0)], { cleEnvoi }), 409, MESSAGES.cleDejaServie, 'sans unité');
      assert.equal((await o.avoirsDe(f.id)).length, 1);
    });

    // Audit des montants de #859 (T1) : l'avoir partiel naît émis, ses lignes sont figées dès leur écriture. Le cas et les copies
    // d'une ligne d'avoir ne viennent que de la facture d'origine (M-6 ; cadrage, § 2.2 : « Non choisi ») et le code d'unité que
    // de la correspondance du jour : un cas, une catégorie, un motif, une mention ou un code d'unité envoyés par l'écran sont
    // ignorés, que l'origine porte un cas ou non. Écarte une ligne d'avoir qui reprendrait le cas saisi (lecture de la création
    // d'un brouillon, uniteEtCasSaisis) : il serait figé sur une pièce émise sans être passé par aucun contrôle. FE-2d-1 : une
    // origine à 0 % sans cas ne s'émet plus ; l'origine sans cas est une facture sans ligne à 0 %, dont la ligne d'avoir à 20 %
    // reçoit la même saisie de l'écran (le cas y serait de plus refusé en base, FactureLigne_casTvaZero_check).
    test('avoir partiel : cas, copies et code d’unité envoyés par l’écran ignorés ; seuls le cas de l’origine et le code du jour sont posés (C10, M-6)', async () => {
      const cas = await o.creerCas('AE');
      const autre = await o.creerCas('E');
      const u = o.unite('heure');
      await o.creerCorrespondance(u, 'HUR');
      const saisieEcran = { casTvaZeroId: autre.id, uniteCode: 'DAY', tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D', tvaMotifTexte: 'TEST motif envoyé par l’écran', tvaMention: 'TEST Autoliquidation envoyée par l’écran' };
      const avecCas = await o.brouillon([L('0 % cas', 1, 1200, 0, { casTvaZeroId: cas.id }), L('20 %', 3, 45, 20)]);
      await b.emise(avecCas.id);
      const [origine0] = await o.lignes(avecCas.id);
      const avoir = await b.ok(o.avoirPartiel(avecCas.id, [{ ...L('avoir 0 % saisi', 1, 200, 0, { unite: u }), ...saisieEcran }, { ...L('avoir 0 % sans unité', 1, 50, 0), ...saisieEcran }]), 201);
      assert.deepEqual((await o.lignes(avoir.id)).map(o.choixEtCopies), [
        { unite: u, casTvaZeroId: cas.id, ...o.copies(origine0), uniteCode: 'HUR' },
        { unite: null, casTvaZeroId: cas.id, ...o.copies(origine0), uniteCode: null },
      ], 'origine avec cas : cas et copies de l’origine, code d’unité du jour');
      const sansCas = await o.brouillon([L('20 % sans cas', 1, 80, 20)]);
      await b.emise(sansCas.id);
      const avoirSansCas = await b.ok(o.avoirPartiel(sansCas.id, [{ ...L('avoir 20 % saisi', 1, 30, 20), ...saisieEcran }]), 201);
      assert.deepEqual((await o.lignes(avoirSansCas.id)).map(o.choixEtCopies), [{ unite: null, casTvaZeroId: null, ...COPIES_NULLES }], 'origine sans cas : ni cas ni copie');
      // Création d'un brouillon : les copies envoyées par l'écran sont ignorées comme celles d'un avoir (aucune copie sur un brouillon).
      const brouillon = await o.brouillon([{ ...L('0 % brouillon saisi', 1, 10, 0, { unite: u, casTvaZeroId: cas.id }), ...saisieEcran, casTvaZeroId: cas.id }]);
      assert.deepEqual((await o.lignes(brouillon.id)).map(o.choixEtCopies), [{ unite: u, casTvaZeroId: cas.id, ...COPIES_NULLES }], 'brouillon : aucune copie envoyée par l’écran');
    });

    // Audit des montants de #859 (T2) : les cinq copies sont toutes réécrites à l'émission, aux valeurs du jour ou nulles
    // (lignesTva.ts, copierLignesALEmission ; M-10 : l'absence de copie sur un brouillon n'est tenue que par l'API). Des copies
    // posées sur le brouillon hors de l'API (SQL direct) ne survivent pas à l'émission : code d'unité de la correspondance du
    // jour, copies du cas choisi, rien sur une ligne sans unité ni cas. Écarte une émission qui garderait une copie déjà présente.
    // Correctif FE-2b Q2 A : la ligne à 0 % sans unité ni cas, qui rendait la pièce mêlée, passait dans une seconde pièce sans
    // aucun cas (cadrage du correctif, § 5). FE-2d-1 (cadrage v2, § 2.1) : cette seconde pièce ne s'émet plus ; ses copies
    // posées en SQL sur une ligne à 0 % sans cas (catégorie, motif, mention) ne la font pas passer pour une ligne qui porte un
    // cas : émission refusée (409, message exact), sans écriture (les copies injectées restent sur le brouillon). Écarte un refus
    // qui lirait les copies au lieu du cas choisi. La copie qui s'efface (M-9) est éprouvée sur une troisième pièce, sans ligne
    // à 0 % : motif, mention et code d'unité posés en SQL sur ses lignes taxées (la base y refuse une catégorie,
    // FactureLigne_tvaCategorie_check) sont effacés à l'émission.
    test('émission : copies posées sur le brouillon en SQL direct remplacées par celles du jour, ou effacées ; copies sans cas choisi refusées (C9, M-10, FE-2d-1)', async () => {
      const cas = await o.creerCas('AE');
      const u = o.unite('heure');
      const sansCode = o.unite('sans-code');
      await o.creerCorrespondance(u, 'HUR');
      const f = await o.brouillon([
        L('0 % unité et cas', 1, 100, 0, { unite: u, casTvaZeroId: cas.id }),
        L('20 % unité sans correspondance', 1, 10, 20, { unite: sansCode }),
      ]);
      const sansAucunCas = await o.brouillon([L('0 % sans unité ni cas', 1, 80, 0), L('20 % sans unité', 1, 10, 20)]);
      const sansZero = await o.brouillon([L('20 % sans unité ni cas', 1, 80, 20), L('10 % sans unité', 1, 10, 10)]);
      const [l1, l3] = await o.lignes(f.id);
      const [l2, l4] = await o.lignes(sansAucunCas.id);
      const [l5, l6] = await o.lignes(sansZero.id);
      const injecter = (id, valeurs) => b.sql.query(`UPDATE "FactureLigne" SET ${Object.keys(valeurs).map((c, i) => `"${c}" = $${i + 2}`).join(', ')} WHERE "id" = $1`, [id, ...Object.values(valeurs)]);
      const injectees = { uniteCode: 'DAY', tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D', tvaMotifTexte: 'TEST motif injecté', tvaMention: 'TEST Autoliquidation injectée' };
      const { tvaCategorie: _categorie, ...injecteesSansCategorie } = injectees;
      await injecter(l1.id, injectees);
      await injecter(l2.id, injectees);
      await injecter(l3.id, { uniteCode: 'LS' });
      await injecter(l4.id, { uniteCode: 'LS' });
      await injecter(l5.id, injecteesSansCategorie);
      await injecter(l6.id, { uniteCode: 'LS' });
      assert.equal((await o.lignes(f.id))[0].tvaMention, 'TEST Autoliquidation injectée', 'témoin : copies posées sur le brouillon');
      assert.equal((await o.lignes(sansAucunCas.id))[0].tvaMention, 'TEST Autoliquidation injectée', 'témoin : copies posées sur le brouillon sans cas');
      assert.equal((await o.lignes(sansZero.id))[0].tvaMention, 'TEST Autoliquidation injectée', 'témoin : copies posées sur une ligne taxée');
      await b.emise(f.id);
      const sequence = await b.sequence(o.annee());
      await b.refuse(() => b.emettre(sansAucunCas.id), 409, MESSAGES.sansCas, 'ligne à 0 % sans cas, copies posées en SQL');
      assert.equal(await b.sequence(o.annee()), sequence, 'aucun numéro consommé');
      assert.deepEqual([(await b.facture(sansAucunCas.id)).statut, (await o.lignes(sansAucunCas.id)).map(o.choixEtCopies)], ['BROUILLON', [
        { unite: null, casTvaZeroId: null, ...injectees },
        { unite: null, casTvaZeroId: null, ...COPIES_NULLES, uniteCode: 'LS' },
      ]], 'brouillon refusé laissé tel quel, copies injectées comprises');
      await b.emise(sansZero.id);
      assert.deepEqual((await o.lignes(f.id)).map(o.choixEtCopies), [
        { unite: u, casTvaZeroId: cas.id, ...o.copiesDuCas(cas, 'HUR') },
        { unite: sansCode, casTvaZeroId: null, ...COPIES_NULLES },
      ]);
      assert.deepEqual((await o.lignes(sansZero.id)).map(o.choixEtCopies), [
        { unite: null, casTvaZeroId: null, ...COPIES_NULLES },
        { unite: null, casTvaZeroId: null, ...COPIES_NULLES },
      ]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Correctif FE-2b Q2 A : refus du mélange, à 0 %, de lignes avec et sans cas (réponse de Nelson du 13-12-2026, « Q2:A » ;
    // cadrage v2 du 13-12-2026, § 2.1, critères 1, 2, 4 et 6 du § 4 ; MQ-1 à MQ-4, choix par défaut, à confirmer). Le
    // critère 3 (montants égaux aux attendus écrits en dur) est éprouvé par montants-fe2b-invariance.test.mjs.
    // ------------------------------------------------------------------------------------------------------------------

    // Montants d'une pièce relus en base, en texte : lignes, totaux, ventilation (aucun calcul ne lit le cas, cadrage, § 3).
    const montantsDe = async (id) => ({
      lignes: (await o.lignes(id)).map((l) => [l.quantite, l.prixUnitaireHt, l.tauxTva, l.totalHt, l.totalTtc]),
      totaux: Object.values((await b.sql.query('SELECT "totalHt"::text, "totalTva"::text, "totalTtc"::text FROM "Facture" WHERE "id" = $1', [id])).rows[0]),
      ventilation: await b.ventilation(id),
    });
    // Émission d'un brouillon mêlé refusée par `codes` (409, message MQ-1, rien d'écrit : empreinte de toute la base, ni
    // numéro, ni copie, ni écriture comptable, ni journal) ; la séquence, le statut et les copies sont relus après coup.
    const emissionMeleeRefusee = async (id, codes, quoi) => {
      const sequence = await b.sequence(o.annee());
      for (const code of codes) await b.refuse(() => b.emettre(id, b.par(code)), 409, MESSAGES.melangeCas, `${quoi}, émission par ${code}`);
      assert.equal(await b.sequence(o.annee()), sequence, `${quoi} : aucun numéro consommé`);
      const piece = await b.facture(id);
      assert.deepEqual([piece.statut, piece.numero], ['BROUILLON', null], `${quoi} : le brouillon reste brouillon`);
      for (const l of await o.lignes(id)) assert.deepEqual(o.copies(l), COPIES_NULLES, `${quoi} : aucune copie`);
      return sequence;
    };
    // Émission acceptée : le numéro est le suivant de la séquence (aucun trou laissé par les refus).
    const emiseALaSuite = async (id, sequence, quoi, auth = b.par('SA')) => {
      const emise = await b.emise(id, auth);
      assert.equal(await b.sequence(o.annee()), sequence + 1, `${quoi} : séquence avancée d’un seul numéro`);
      assert.ok(emise.numero.endsWith(`${o.annee()}-${String(sequence + 1).padStart(4, '0')}`), `${quoi} : numéro suivant (${emise.numero}, séquence ${sequence})`);
      return emise;
    };

    // Critère 1 : création d'un brouillon saisi qui mêle, à 0 %, une ligne avec un cas et une ligne sans cas : 400 au message
    // exact, aucun brouillon ni journal (empreinte de toute la base), pour chaque compte admis à créer une facture
    // (administration et assistantes techniques) ; les sept autres types reçoivent le 403 de la garde avant tout contrôle.
    // Variantes : cas d'abord ou ligne sans cas d'abord, ligne taxée entre les deux, deux lignes au cas et une sans, taux de la
    // ligne sans cas envoyé en texte (« 0.00 »). Lectures écartées : un refus qui ne lirait que la première ligne à 0 %, ou
    // seulement deux lignes ; un taux en texte non reconnu comme 0 % ; le mélange encore admis (option B) ; un refus réservé à
    // l'administration.
    test('Q2 A, création : un brouillon saisi qui mêle, à 0 %, des lignes avec et sans cas est refusé (400, message exact), sans brouillon ni journal, pour l’administration et l’assistante technique (critère 1)', async () => {
      const a = await o.creerCas('AE');
      const variantes = [
        ['cas d’abord', [L('Q2 0 % cas', 1, 100, 0, { casTvaZeroId: a.id }), L('Q2 0 % sans cas', 1, 80, 0)]],
        ['ligne sans cas d’abord, ligne taxée entre les deux', [L('Q2 0 % sans cas', 1, 80, 0), L('Q2 20 %', 1, 10, 20), L('Q2 0 % cas', 1, 100, 0, { casTvaZeroId: a.id })]],
        ['deux lignes au cas, une sans', [L('Q2 0 % cas 1', 1, 100, 0, { casTvaZeroId: a.id }), L('Q2 0 % cas 2', 1, 50, 0, { casTvaZeroId: a.id }), L('Q2 0 % sans cas', 1, 30, 0)]],
        ['taux de la ligne sans cas en texte', [L('Q2 0 % cas', 1, 100, '0', { casTvaZeroId: a.id }), L('Q2 0 % sans cas en texte', 1, 80, '0.00')]],
      ];
      for (const [quoi, lignes] of variantes) {
        for (const code of [...ADMINISTRATION, ...ASSISTANTES]) await b.refuse(() => o.creerBrouillon(lignes, b.par(code)), 400, MESSAGES.melangeCas, `${quoi}, par ${code}`);
      }
      for (const code of AUTRES_TYPES) await b.refuse(() => o.creerBrouillon(variantes[0][1], b.par(code)), 403, MESSAGES.gestion, `garde avant le contrôle, ${code}`);
    });

    // Critère 4 : lignes à 0 % toutes au même cas (une ligne taxée à côté), lignes taxées seulement, une ligne à 0 % au cas et
    // une ligne à 20 % sans cas : aucun refus, ni à la création ni à l'émission, par l'administration comme par l'assistante
    // technique (création par l'une, émission par l'autre). Lectures écartées : une ligne taxée sans cas comptée dans le mélange
    // (filtre des taux à 0 % retiré) ; le refus d'un second cas étendu au même cas sur plusieurs lignes. FE-2d-1 (cadrage v2,
    // § 2.1) : des lignes à 0 % toutes sans cas, admises par le correctif, se créent toujours (aucun refus à la création) mais
    // ne s'émettent plus (409, message du refus sans cas, et non celui du mélange) ; lignes-tva-zero-sans-cas.test.mjs en
    // éprouve le reste.
    test('Q2 A : lignes à 0 % toutes au même cas, lignes taxées seulement, ou cas à 0 % avec une ligne à 20 % sans cas : créées et émises sans refus ; toutes sans cas : créées, émission refusée sans cas (critère 4, FE-2d-1)', async () => {
      const a = await o.creerCas('AE');
      for (const [quoi, lignes] of [
        ['toutes au même cas, ligne taxée à côté', [L('Q2 admis cas 1', 1, 100, 0, { casTvaZeroId: a.id }), L('Q2 admis 20 %', 1, 10, 20), L('Q2 admis cas 2', 1, 50, 0, { casTvaZeroId: a.id })]],
        ['lignes taxées seulement', [L('Q2 admis 20 %', 1, 10, 20), L('Q2 admis 10 %', 1, 10, 10)]],
        ['cas à 0 %, ligne à 20 % sans cas', [L('Q2 admis cas', 1, 100, 0, { casTvaZeroId: a.id }), L('Q2 admis 20 % sans cas', 1, 10, 20)]],
      ]) {
        const f = await o.brouillon(lignes);
        await b.emise(f.id);
        const at = await o.brouillon(lignes, b.par('AT'));
        await b.emise(at.id, b.par('AT2'));
        for (const id of [f.id, at.id]) assert.equal((await b.facture(id)).statut, 'EMISE', `${quoi} : émise`);
      }
      const toutesSans = [L('Q2 sans 1', 1, 80, 0), L('Q2 sans 2', 1, 30, '0.00'), L('Q2 sans 20 %', 1, 10, 20)];
      const f = await o.brouillon(toutesSans);
      const at = await o.brouillon(toutesSans, b.par('AT'));
      await b.refuse(() => b.emettre(f.id), 409, MESSAGES.sansCas, 'toutes sans cas, émission par l’administration');
      await b.refuse(() => b.emettre(at.id, b.par('AT2')), 409, MESSAGES.sansCas, 'toutes sans cas, émission par l’assistante');
      for (const id of [f.id, at.id]) assert.deepEqual([(await b.facture(id)).statut, (await b.facture(id)).numero], ['BROUILLON', null], 'toutes sans cas : brouillon');
    });

    // Critère 6 : deux cas différents et une ligne à 0 % sans cas. Le refus d'un second cas (FE-2b Q1 A) passe avant celui du
    // mélange (cadrage du correctif, § 2.1, « ordre des refus inchangé »), à la création (400) comme à l'émission (409) ; à
    // l'émission, le second cas posé en SQL (seule voie, l'API le refusant), puis retiré : il reste le mélange, refusé ; corrigé
    // par le PATCH, la pièce s'émet au numéro suivant. Lectures écartées : le mélange contrôlé d'abord ; un seul message pour
    // les deux refus.
    test('Q2 A : deux cas différents et une ligne sans cas, le refus d’un second cas passe avant celui du mélange, à la création (400) comme à l’émission (409) (critère 6)', async () => {
      const a = await o.creerCas('AE');
      const e = await o.creerCas('E');
      await b.refuse(() => o.creerBrouillon([L('Q2 ordre cas A', 1, 100, 0, { casTvaZeroId: a.id }), L('Q2 ordre cas E', 1, 50, 0, { casTvaZeroId: e.id }), L('Q2 ordre sans cas', 1, 30, 0)]), 400, MESSAGES.plusieursCas, 'création : deux cas et une ligne sans cas');
      await b.refuse(() => o.creerBrouillon([L('Q2 ordre sans cas', 1, 30, 0), L('Q2 ordre cas A', 1, 100, 0, { casTvaZeroId: a.id }), L('Q2 ordre cas E', 1, 50, 0, { casTvaZeroId: e.id })], b.par('AT')), 400, MESSAGES.plusieursCas, 'création par l’assistante, ligne sans cas d’abord');
      const f = await o.brouillon([L('Q2 ordre 1', 1, 100, 0), L('Q2 ordre 2', 1, 50, 0), L('Q2 ordre 3', 1, 30, 0)]);
      const [l1, l2, l3] = await o.lignes(f.id);
      await b.ok(o.patch(f.id, l1.id, { casTvaZeroId: a.id }));
      await b.sql.query('UPDATE "FactureLigne" SET "casTvaZeroId" = $2 WHERE "id" = $1', [l2.id, e.id]);
      const sequence = await b.sequence(o.annee());
      await b.refuse(() => b.emettre(f.id), 409, MESSAGES.plusieursCas, 'émission : deux cas et une ligne sans cas');
      await b.sql.query('UPDATE "FactureLigne" SET "casTvaZeroId" = $2 WHERE "id" = $1', [l2.id, a.id]);
      await emissionMeleeRefusee(f.id, ['SA'], 'second cas retiré, mélange restant');
      await b.ok(o.patch(f.id, l3.id, { casTvaZeroId: a.id }));
      await emiseALaSuite(f.id, sequence, 'corrigée');
    });

    // Critère 2, brouillon saisi : il naît sans cas, le PATCH pose le cas sur une seule de ses lignes à 0 % (admis, journalisé :
    // MQ-3, correction ligne à ligne) ; l'émission est refusée à chaque compte de l'administration (409, message exact), sans
    // numéro consommé ni écriture ; corrigé (cas posé sur chaque ligne à 0 %), il s'émet au numéro suivant, avec les copies du
    // cas sur ses deux lignes à 0 % et aucune sur la ligne taxée. Un second brouillon mêlé, dont le cas est retiré de toutes
    // ses lignes, était admis par le correctif ; depuis FE-2d-1 (cadrage v2, § 2.1 et § 2.5 : le remède n'est plus le retrait du
    // cas, N-24), son émission est refusée sans cas (409, aucun numéro) ; le cas posé sur ses deux lignes, il s'émet au numéro
    // d'après : la séquence reste continue. Lectures écartées : un refus au PATCH (la correction ligne à ligne deviendrait
    // impossible) ; un refus rendu après la séquence, sans lever d'erreur (le numéro serait consommé) ; un contrôle absent à
    // l'émission (seule la création refuserait) ; le retrait du cas de toutes les lignes accepté comme correction.
    test('Q2 A, brouillon saisi mêlé par le PATCH : PATCH admis, émission refusée (409, message exact) sans numéro consommé ; corrigé (cas sur chaque ligne à 0 %), émis aux numéros suivants ; cas retiré de toutes : refusé sans cas (critère 2, FE-2d-1)', async () => {
      const a = await o.creerCas('AE');
      const f = await o.brouillon([L('Q2 saisi 0 % 1', 1, 100, 0), L('Q2 saisi 0 % 2', 1, 80, 0), L('Q2 saisi 20 %', 1, 10, 20)]);
      const [l1, l2] = await o.lignes(f.id);
      await b.ok(o.patch(f.id, l1.id, { casTvaZeroId: a.id }));
      assert.deepEqual((await o.lignes(f.id)).map((l) => l.casTvaZeroId), [a.id, null, null], 'PATCH admis : brouillon mêlé');
      assert.equal((await b.journalEnBase(f.id)).filter((j) => j.action === ACTION_LIGNE).length, 1, 'PATCH journalisé');
      const avant = await montantsDe(f.id);
      const sequence = await emissionMeleeRefusee(f.id, ADMINISTRATION, 'brouillon saisi mêlé');
      await b.ok(o.patch(f.id, l2.id, { casTvaZeroId: a.id }));
      await emiseALaSuite(f.id, sequence, 'cas posé sur chaque ligne à 0 %');
      assert.deepEqual((await o.lignes(f.id)).map((l) => [l.casTvaZeroId, l.tvaCategorie, l.tvaMention]), [[a.id, 'AE', a.tvaMention], [a.id, 'AE', a.tvaMention], [null, null, null]]);
      assert.deepEqual(await montantsDe(f.id), avant, 'montants inchangés');

      const retrait = await o.brouillon([L('Q2 retrait 0 % 1', 1, 100, 0), L('Q2 retrait 0 % 2', 1, 80, 0)]);
      const [r1] = await o.lignes(retrait.id);
      await b.ok(o.patch(retrait.id, r1.id, { casTvaZeroId: a.id }));
      await emissionMeleeRefusee(retrait.id, ['DIR'], 'second brouillon mêlé');
      await b.ok(o.patch(retrait.id, r1.id, { casTvaZeroId: null }));
      await b.refuse(() => b.emettre(retrait.id, b.par('DIR')), 409, MESSAGES.sansCas, 'cas retiré de toutes les lignes');
      assert.equal(await b.sequence(o.annee()), sequence + 1, 'cas retiré : aucun numéro consommé');
      for (const l of await o.lignes(retrait.id)) assert.deepEqual([l.casTvaZeroId, o.copies(l)], [null, COPIES_NULLES]);
      const [, r2] = await o.lignes(retrait.id);
      await b.ok(o.patch(retrait.id, r1.id, { casTvaZeroId: a.id }));
      await b.ok(o.patch(retrait.id, r2.id, { casTvaZeroId: a.id }));
      await emiseALaSuite(retrait.id, sequence + 1, 'cas posé sur chaque ligne à 0 %, après le refus sans cas');
      assert.deepEqual((await o.lignes(retrait.id)).map((l) => [l.casTvaZeroId, l.tvaMention]), [[a.id, a.tvaMention], [a.id, a.tvaMention]]);
    });

    // Critère 2, droits : l'assistante technique crée son brouillon sans cas, l'autre assistante (même poste) le mêle par le
    // PATCH ; l'émission est refusée à l'une et à l'autre (409, message exact), sans numéro consommé ; l'administration reçoit le
    // même refus sur le brouillon mêlé d'une assistante. Corrigé par l'autre assistante, il s'émet au numéro suivant.
    test('Q2 A, assistantes techniques : brouillon de leur poste mêlé par le PATCH, émission refusée (409, message exact) à chacune et à l’administration, sans numéro consommé ; corrigé, émis au numéro suivant (critère 2)', async () => {
      const a = await o.creerCas('AE');
      const f = await o.brouillon([L('Q2 AT 0 % 1', 1, 100, 0), L('Q2 AT 0 % 2', 1, 80, 0)], b.par('AT'));
      const [l1, l2] = await o.lignes(f.id);
      await b.ok(o.patch(f.id, l1.id, { casTvaZeroId: a.id }, b.par('AT2')));
      const sequence = await emissionMeleeRefusee(f.id, [...ASSISTANTES, 'SA'], 'brouillon mêlé d’une assistante');
      await b.ok(o.patch(f.id, l2.id, { casTvaZeroId: a.id }, b.par('AT2')));
      await emiseALaSuite(f.id, sequence, 'corrigée par l’autre assistante', b.par('AT'));
    });

    // Critère 2, facture d'échéance : elle naît sans cas (Q4 B), deux lignes à 0 % ; le PATCH pose le cas sur l'une (admis) ;
    // l'émission est refusée (409, message exact), sans numéro consommé ni écriture au registre des échéances (empreinte) ;
    // corrigée (cas posé sur l'autre), elle s'émet au numéro suivant, montants égaux à ceux du brouillon. Écarte un contrôle du
    // mélange limité aux factures saisies : l'échéance n'a que le PATCH pour recevoir un cas (cadrage du correctif, § 2.1,
    // « Points d'appel au complet »).
    test('Q2 A, facture d’échéance mêlée par le PATCH : émission refusée (409, message exact) sans numéro consommé ; corrigée, émise au numéro suivant, montants inchangés (critère 2)', async () => {
      const a = await o.creerCas('AE');
      const contrat = await b.creerContrat({ lignes: [
        b.ligne({ designation: `TEST Q2 échéance 0 % 1 ${b.suffixe()}`, tauxTva: '0', prixUnitaireHt: '100' }),
        b.ligne({ designation: `TEST Q2 échéance 0 % 2 ${b.suffixe()}`, tauxTva: '0', prixUnitaireHt: '40' }),
      ] });
      const f = await b.facturer(contrat.id, '2025-01-01');
      const [l1, l2] = await o.lignes(f.id);
      assert.deepEqual([l1, l2].map((l) => [l.tauxTva, l.casTvaZeroId]), [['0.00', null], ['0.00', null]], 'échéance née sans cas');
      await b.ok(o.patch(f.id, l1.id, { casTvaZeroId: a.id }));
      const avant = await montantsDe(f.id);
      const sequence = await emissionMeleeRefusee(f.id, ['SA', 'AD'], 'échéance mêlée');
      await b.ok(o.patch(f.id, l2.id, { casTvaZeroId: a.id }));
      await emiseALaSuite(f.id, sequence, 'échéance corrigée');
      assert.deepEqual(await montantsDe(f.id), avant, 'montants de l’échéance inchangés');
      assert.deepEqual((await o.lignes(f.id)).map((l) => [l.casTvaZeroId, l.tvaCategorie]), [[a.id, 'AE'], [a.id, 'AE']]);
    });

    // Critère 2, facture au temps passé : ses lignes naissent sans cas (§ 2.2) ; deux fournitures à 0 % et la main d'œuvre à
    // 20 % ; le PATCH pose le cas sur une fourniture (admis) ; l'émission est refusée (409, message exact), sans numéro
    // consommé. FE-2d-1 : le cas retiré, l'émission reste refusée, sans cas cette fois (409, aucun numéro) ; corrigée (cas posé
    // sur les deux fournitures), elle s'émet au numéro suivant, montants égaux à ceux du brouillon.
    test('Q2 A, facture au temps passé mêlée par le PATCH : émission refusée (409, message exact) sans numéro consommé ; cas retiré : refusée sans cas ; corrigée (cas sur chaque fourniture), émise au numéro suivant, montants inchangés (critère 2, FE-2d-1)', async () => {
      const a = await o.creerCas('AE');
      const { intervention } = await o.interventionTempsPasse('Q2 A', '1', [
        { designation: 'TEST Q2 fourniture 0 % 1', nature: 'FOURNITURE', quantite: 1, prixUnitaireHt: 30, tauxTva: 0 },
        { designation: 'TEST Q2 fourniture 0 % 2', nature: 'FOURNITURE', quantite: 2, prixUnitaireHt: 15, tauxTva: 0 },
      ]);
      const f = await o.factureTempsPasse(intervention.id);
      const zeros = (await o.lignes(f.id)).filter((l) => l.tauxTva === '0.00');
      assert.equal(zeros.length, 2, 'deux fournitures à 0 %');
      await b.ok(o.patch(f.id, zeros[0].id, { casTvaZeroId: a.id }));
      const avant = await montantsDe(f.id);
      const sequence = await emissionMeleeRefusee(f.id, ['SA', 'AD-COM'], 'temps passé mêlé');
      await b.ok(o.patch(f.id, zeros[0].id, { casTvaZeroId: null }));
      await b.refuse(() => b.emettre(f.id, b.par('AD-COM')), 409, MESSAGES.sansCas, 'temps passé, cas retiré');
      assert.equal(await b.sequence(o.annee()), sequence, 'temps passé, cas retiré : aucun numéro consommé');
      await b.ok(o.patch(f.id, zeros[0].id, { casTvaZeroId: a.id }));
      await b.ok(o.patch(f.id, zeros[1].id, { casTvaZeroId: a.id }));
      // Lot RI-2/C (décision de Nelson du 15-12-2026, « Refus toujours actif ») : main d'œuvre (PRESTATION) et fournitures (ARTICLE)
      // mêlées ; la catégorie d'opération est choisie avant l'émission (les refus ci-dessus, contrôlés avant elle, sont inchangés).
      await b.ok(b.modifierBrouillon(f.id, { categorieOperation: 'M' }));
      await emiseALaSuite(f.id, sequence, 'temps passé corrigé');
      assert.deepEqual(await montantsDe(f.id), avant, 'montants du temps passé inchangés');
    });
  });
}
