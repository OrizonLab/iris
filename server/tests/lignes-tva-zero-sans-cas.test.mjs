// Lot FE-2d-1 (serveur) : refus, avant le numéro, d'une facture dont une ligne à 0 % ne porte aucun cas de TVA à 0 %
// (cadrage FE-2d-1 v2 du 13-12-2026, § 2.1, § 2.2 et § 2.5 ; critères 1 à 6 du § 4 ; tests du § 5).
//
// Décisions et choix appliqués :
//  - réponse de Nelson du 13-12-2026 (19:07:58 UTC) à la carte « Refuser toujours une ligne à 0 % sans cas de TVA, ou via un
//    réglage ? » : « Refus toujours actif » (option (b) de l'avis de l'expert-comptable sur #880, issue #881, P-4) : refus sans
//    réglage, par exception décidée à FE-2 Q1 A du 06-12-2026, sur le modèle de QF-4 (« QF-4: ok ») ; règle fiscale gardée
//    dans le code (mention du cas due sans condition, règle permanente 1) ;
//  - refus à l'émission seulement (409, avant la séquence : aucun numéro consommé), pour toute origine (saisie, intervention,
//    chantier, contrat de maintenance, temps passé, échéance d'un contrat récurrent), après le refus d'un second cas (FE-2b Q1 A,
//    M-13) puis celui du mélange (FE-2b Q2 A) ; aucun refus à la création d'un brouillon ni au PATCH d'une ligne (§ 2.1) ;
//  - avoirs (§ 2.2) : aucun refus propre ; l'avoir d'une origine émise avec un cas le reprend (M-6, inchangé) ; la ligne à 0 %
//    d'un avoir partiel sur une facture sans ligne à 0 % reste refusée (400, inchangé). Pas de preuve par pièce forgée en SQL
//    pour les avoirs (§ 5) ;
//  - textes (§ 2.5, N-24 et N6 de #881, choix par défaut, à confirmer) : aides/lignes-tva-zero.mjs, MESSAGES.
//
// Chaque refus est prouvé sans aucune écriture (empreinte de toute la base : ni numéro, ni copie, ni écriture comptable, ni
// journal) ; la séquence et le statut sont relus après coup. Les factures émises ici sont celles d'un client professionnel
// complet (banc de K-1b-1, aides/facture-echeance.mjs) : aucun autre refus d'émission (identité, date de la prestation d'un
// particulier) n'y entre en jeu. « Cas A », « cas E » sont des libellés de test, non des valeurs fiscales. Fichier propre au
// lot, avec sa base jetable copiée du modèle migré ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une
// réussite. Un test sans base éprouve la fonction pure du serveur compilé.
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, banc } from './aides/facture-echeance.mjs';
import { outilsFe2c } from './aides/en-tete-facture.mjs';
import { COPIES_NULLES, MESSAGES, ligneSaisie, outilsFe2b } from './aides/lignes-tva-zero.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';

const TITRE = 'FE-2d-1 : refus d’émettre une facture dont une ligne à 0 % est sans cas de TVA à 0 % — origines, droits, ordre des refus, avoirs (cadrage v2, critères 1 à 6)';
const MESSAGE_TAUX_AVOIR = 'Le taux de TVA d’une ligne d’avoir doit être présent sur la facture d’origine.';

// Ligne saisie de facture ou d'avoir.
const L = (designation, quantite, prixUnitaireHt, tauxTva, extra = {}) => ligneSaisie({ designation: `TEST FE-2d-1 ${designation}`, quantite, prixUnitaireHt, tauxTva, ...extra });

// Règle du serveur, sans base : lignesAZeroSansCas (lignesTva.ts) dit si une ligne à 0 % au moins n'a pas de cas ; les textes
// exportés sont ceux du cadrage (§ 2.5). Taux en décimaux Prisma, comme les lignes lues en base. Lectures écartées : « toutes
// les lignes à 0 % sans cas » (une ligne au cas et une sans rendrait faux) ; une ligne taxée sans cas comptée ; un taux
// « 0.00 » non reconnu comme 0 % ; une pièce sans ligne à 0 % refusée.
describe('FE-2d-1 : règle et textes du serveur, sans base (lignesAZeroSansCas, REFUS_SANS_CAS)', () => {
  test('une ligne à 0 % au moins sans cas : vrai, même à côté d’une ligne au cas ; faux sans ligne à 0 %, ou chaque ligne à 0 % au cas ; textes du cadrage', async () => {
    const module = await import('../dist/src/domaines/factures/lignesTva.js');
    const { Prisma } = await import('@prisma/client');
    const D = (taux) => new Prisma.Decimal(taux);
    for (const nom of ['lignesAZeroSansCas', 'REFUS_SANS_CAS', 'REFUS_MELANGE_CAS', 'REFUS_PLUSIEURS_CAS']) assert.ok(nom in module, `export ${nom} absent de lignesTva.js`);
    const { lignesAZeroSansCas } = module;
    const jeux = [
      ['une ligne à 0 % sans cas', [{ tauxTva: D('0'), casTvaZeroId: null }], true],
      ['taux « 0.00 » sans cas, ligne taxée à côté', [{ tauxTva: D('20'), casTvaZeroId: null }, { tauxTva: D('0.00'), casTvaZeroId: null }], true],
      ['une ligne au cas et une sans (mélange)', [{ tauxTva: D('0'), casTvaZeroId: 'cas-a' }, { tauxTva: D('0'), casTvaZeroId: null }], true],
      ['ligne sans cas d’abord, puis au cas', [{ tauxTva: D('0'), casTvaZeroId: null }, { tauxTva: D('0'), casTvaZeroId: 'cas-a' }], true],
      ['chaque ligne à 0 % au cas, ligne taxée sans cas', [{ tauxTva: D('0'), casTvaZeroId: 'cas-a' }, { tauxTva: D('5.5'), casTvaZeroId: null }, { tauxTva: D('0.00'), casTvaZeroId: 'cas-a' }], false],
      ['lignes taxées seules, sans cas', [{ tauxTva: D('20'), casTvaZeroId: null }, { tauxTva: D('10'), casTvaZeroId: null }], false],
      ['aucune ligne', [], false],
      ['taux en nombres', [{ tauxTva: 20, casTvaZeroId: null }, { tauxTva: 0, casTvaZeroId: null }], true],
      ['taux en nombres, au cas', [{ tauxTva: 0, casTvaZeroId: 'cas-a' }], false],
    ];
    for (const [quoi, lignes, attendu] of jeux) assert.equal(lignesAZeroSansCas(lignes), attendu, quoi);
    assert.equal(module.REFUS_SANS_CAS, MESSAGES.sansCas, 'texte du refus sans cas (§ 2.5)');
    assert.equal(module.REFUS_MELANGE_CAS, MESSAGES.melangeCas, 'texte du refus du mélange (§ 2.5, N-24)');
    assert.equal(module.REFUS_PLUSIEURS_CAS, MESSAGES.plusieursCas, 'texte du refus d’un second cas (§ 2.5, N6)');
    for (const texte of [module.REFUS_SANS_CAS, module.REFUS_MELANGE_CAS, module.REFUS_PLUSIEURS_CAS]) {
      assert.ok(!texte.includes('\''), `apostrophe typographique : ${texte}`);
      // N-24 : aucun texte ne suggère de retirer le cas pour passer le refus.
      assert.ok(!/retir/i.test(texte), `aucune invitation à retirer le cas : ${texte}`);
    }
  });
});

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe2d1_sanscas');
    const o = outilsFe2b(b);
    const c = outilsFe2c(b);

    // Émission refusée sans cas par chaque compte de `codes` (409, message exact, rien d'écrit) ; la séquence, le statut et les
    // copies sont relus après coup : le brouillon reste tel quel, aucun numéro n'est consommé.
    const refusSansCas = async (id, codes, quoi) => {
      const sequence = await b.sequence(o.annee());
      for (const code of codes) await b.refuse(() => b.emettre(id, b.par(code)), 409, MESSAGES.sansCas, `${quoi}, émission par ${code}`);
      assert.equal(await b.sequence(o.annee()), sequence, `${quoi} : aucun numéro consommé`);
      const piece = await b.facture(id);
      assert.deepEqual([piece.statut, piece.numero], ['BROUILLON', null], `${quoi} : le brouillon reste brouillon`);
      for (const l of await o.lignes(id)) assert.deepEqual(o.copies(l), COPIES_NULLES, `${quoi} : aucune copie`);
      return sequence;
    };
    // Émission acceptée au numéro suivant de la séquence (aucun trou laissé par les refus).
    const emiseALaSuite = async (id, sequence, quoi, auth = b.par('SA')) => {
      const emise = await b.emise(id, auth);
      assert.equal(await b.sequence(o.annee()), sequence + 1, `${quoi} : séquence avancée d’un seul numéro`);
      assert.ok(emise.numero.endsWith(`${o.annee()}-${String(sequence + 1).padStart(4, '0')}`), `${quoi} : numéro suivant (${emise.numero}, séquence ${sequence})`);
      assert.equal(emise.statut, 'EMISE');
      return emise;
    };
    // Le cas `cas` posé par le PATCH sur chaque ligne à 0 % d'un brouillon.
    const poserCas = async (id, cas, auth = b.par('SA')) => {
      for (const l of await o.lignes(id)) if (l.tauxTva === '0.00') await b.ok(o.patch(id, l.id, { casTvaZeroId: cas.id }, auth));
    };
    // Copies attendues après l'émission : celles du cas sur chaque ligne à 0 %, aucune sur une ligne taxée.
    const copiesEmises = async (id, cas) => {
      for (const l of await o.lignes(id)) {
        // Aucune correspondance d'unité n'est saisie dans ce fichier : le code d'unité copié est nul sur toute ligne.
        const attendu = l.tauxTva === '0.00' ? [cas.id, o.copiesDuCas(cas)] : [null, COPIES_NULLES];
        assert.deepEqual([l.casTvaZeroId, o.copies(l)], attendu, `${l.designation} : copies à l’émission`);
      }
    };
    // Montants d'une pièce relus en base, en texte (aucun calcul ne lit le cas : ils ne changent pas).
    const montantsDe = async (id) => ({
      lignes: (await o.lignes(id)).map((l) => [l.quantite, l.prixUnitaireHt, l.tauxTva, l.totalHt, l.totalTtc]),
      totaux: Object.values((await b.sql.query('SELECT "totalHt"::text, "totalTva"::text, "totalTtc"::text FROM "Facture" WHERE "id" = $1', [id])).rows[0]),
      ventilation: await b.ventilation(id),
    });

    // Critères 1 et 3, premier test du fichier, sur une base neuve (« avec (b), aucune facture à 0 % ne s'émet tant que les cas
    // ne sont pas saisis », § 3) : aucun cas saisi ; un brouillon dont une ligne est à 0 % se crée (aucun refus à la création),
    // son émission est refusée (409, message exact), il reste brouillon, sans numéro ni copie ; une facture sans ligne à 0 %
    // s'émet au numéro suivant (critère 3). L'administration saisit ensuite un cas ; posé sur la ligne à 0 % par le PATCH, la
    // facture s'émet au numéro d'après, la mention du cas copiée (critère 1) et ses montants inchangés. Lectures écartées : un
    // refus réservé à une pièce qui a déjà des cas ; un refus qui toucherait aussi une facture sans ligne à 0 % ; un refus rendu
    // après la séquence (un numéro perdu) ; un refus à la création (le brouillon d'une intervention ou d'une échéance naît sans
    // cas).
    test('aucun cas saisi : brouillon à 0 % créé, émission refusée sans cas (409, aucun numéro) ; facture sans ligne à 0 % émise ; le cas saisi puis posé, la facture s’émet au numéro suivant avec la mention (critères 1 et 3)', async () => {
      assert.equal(await o.nombreDeCas(), 0, 'base neuve : aucun cas');
      const f = await o.brouillon([L('pose à 20 %', 3, 45, 20), L('sous-traitance à 0 %', 1, 1200, 0)]);
      assert.equal(f.statut, 'BROUILLON', 'aucun refus à la création');
      const avant = await montantsDe(f.id);
      const sequence = await refusSansCas(f.id, ['SA'], 'aucun cas saisi');
      const sansZero = await o.brouillon([L('pose à 20 %', 1, 10, 20), L('fourniture à 10 %', 1, 10, 10)]);
      await emiseALaSuite(sansZero.id, sequence, 'facture sans ligne à 0 %');
      const cas = await o.creerCas('AE');
      await poserCas(f.id, cas);
      await emiseALaSuite(f.id, sequence + 1, 'cas posé sur la ligne à 0 %');
      await copiesEmises(f.id, cas);
      assert.deepEqual(await montantsDe(f.id), avant, 'montants inchangés');
    });

    // Critère 1, droits : chaque compte de l'administration (SA, AD, AD-COM, DIR) reçoit le refus sur un brouillon de deux lignes
    // à 0 % sans cas (l'une au taux envoyé en texte, « 0.00 ») ; le cas posé sur une seule, l'émission est refusée pour le
    // mélange (ordre des refus) ; posé sur chaque ligne à 0 %, la facture s'émet au numéro suivant, copies du cas sur les deux
    // lignes à 0 %, aucune sur la ligne taxée. L'assistante technique crée son brouillon, l'autre assistante (même poste) le reçoit
    // refusé comme elle et comme l'administration ; corrigé par l'autre assistante, il s'émet. Les sept autres types reçoivent le
    // 403 de la garde avant tout contrôle, sans écriture ; sans session ou par une clé d'intégration, 401. Lectures écartées : un
    // refus réservé à l'administration ; un contrôle qui ne lirait que la première ligne à 0 % ; un taux en texte non reconnu.
    test('droits : l’administration et les assistantes techniques reçoivent le refus sans cas (409) ; corrigé, le brouillon s’émet au numéro suivant ; autres types 403, sans session ou clé 401, sans écriture (critère 1)', async () => {
      const cas = await o.creerCas('AE');
      const f = await o.brouillon([L('pose à 20 %', 1, 10, 20), L('0 % ligne 1', 1, 100, 0), L('0 % ligne 2 en texte', 1, 80, '0.00')]);
      const sequence = await refusSansCas(f.id, ADMINISTRATION, 'brouillon de l’administration');
      const [, z1, z2] = await o.lignes(f.id);
      await b.ok(o.patch(f.id, z1.id, { casTvaZeroId: cas.id }, b.par('AD')));
      for (const code of ['SA', 'DIR']) await b.refuse(() => b.emettre(f.id, b.par(code)), 409, MESSAGES.melangeCas, `une seule ligne au cas : mélange, par ${code}`);
      await b.ok(o.patch(f.id, z2.id, { casTvaZeroId: cas.id }, b.par('AD-COM')));
      await emiseALaSuite(f.id, sequence, 'administration, cas sur chaque ligne à 0 %', b.par('DIR'));
      await copiesEmises(f.id, cas);

      const at = await o.brouillon([L('0 % de l’assistante', 1, 60, 0), L('20 % de l’assistante', 1, 10, 20)], b.par('AT'));
      const suite = await refusSansCas(at.id, [...ASSISTANTES, 'SA'], 'brouillon de l’assistante technique');
      for (const code of AUTRES_TYPES) await b.refuse(() => b.emettre(at.id, b.par(code)), 403, MESSAGES.gestion, `garde avant le contrôle, ${code}`);
      const cle = await o.cleIntegration();
      await b.refuse(() => b.emettre(at.id, null), 401, MESSAGES.authentification, 'sans session');
      await b.refuse(() => b.emettre(at.id, b.entete(cle.apiKey)), 401, MESSAGES.session, 'clé d’intégration');
      const v1 = await b.request(b.app).post(`/api/v1/factures/${at.id}/emettre`).set(b.entete(cle.apiKey)).send({});
      assert.equal(v1.status, 404, 'aucune route /api/v1');
      await poserCas(at.id, cas, b.par('AT2'));
      await emiseALaSuite(at.id, suite, 'assistante, corrigé par l’autre assistante', b.par('AT'));
      await copiesEmises(at.id, cas);
    });

    // Critère 2 : toute origine. Pour chacune, un brouillon né sans cas, une ligne à 0 % au moins (et une ligne taxée quand
    // l'origine en a une) : émission refusée (409, message exact, aucun numéro, aucune écriture, au registre des échéances
    // compris) ; le cas posé par le PATCH sur chaque ligne à 0 % (ouvert à toute origine, échéance comprise : FE-2b-1, C7), la
    // facture s'émet au numéro suivant avec la mention copiée, montants inchangés. Origines : saisie hors affaire, intervention,
    // chantier, contrat de maintenance, temps passé (lignes reprises du devis), échéance d'un contrat récurrent. Lectures
    // écartées : un refus limité aux factures saisies (l'échéance et le temps passé n'ont que le PATCH pour recevoir un cas) ;
    // un refus qui oublierait une origine.
    test('toutes les origines : saisie, intervention, chantier, contrat de maintenance, temps passé et échéance refusées sans cas (409, aucun numéro) ; le cas posé par le PATCH, émises au numéro suivant avec la mention (critère 2)', async () => {
      const cas = await o.creerCas('E');
      await o.preparerTempsPasse();
      const lignes = () => [L('prestation à 0 %', 2, 150, 0), L('déplacement à 20 %', 1, 30, 20)];
      const intervention = await c.intervention(b.client, { titre: 'FE-2d-1' });
      const chantier = await c.chantier(b.client, { dateFin: '2025-02-28' });
      const contrat = await c.contrat(b.client);
      const { intervention: auTempsPasse } = await o.interventionTempsPasse('FE-2d-1', '1', [{ designation: 'TEST FE-2d-1 fourniture à 0 %', nature: 'FOURNITURE', quantite: 1, prixUnitaireHt: 25, tauxTva: 0 }]);
      const contratRecurrent = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST FE-2d-1 échéance à 0 % ${b.suffixe()}`, tauxTva: '0', prixUnitaireHt: '90' }), b.ligne({ designation: `TEST FE-2d-1 échéance à 20 % ${b.suffixe()}` })] });
      const origines = [
        ['saisie hors affaire', async () => o.brouillon(lignes())],
        ['intervention', async () => c.brouillon({ affaire: { origine: 'INTERVENTION', id: intervention.id }, lignes: lignes() })],
        ['chantier', async () => c.brouillon({ affaire: { origine: 'CHANTIER', id: chantier.id }, lignes: lignes() })],
        ['contrat de maintenance', async () => c.brouillon({ affaire: { origine: 'CONTRAT', id: contrat.id }, lignes: lignes() })],
        ['temps passé', async () => o.factureTempsPasse(auTempsPasse.id)],
        ['échéance d’un contrat récurrent', async () => b.facturer(contratRecurrent.id, '2025-01-01')],
      ];
      for (const [quoi, creer] of origines) {
        const f = await creer();
        const zeros = (await o.lignes(f.id)).filter((l) => l.tauxTva === '0.00');
        assert.ok(zeros.length >= 1 && zeros.every((l) => l.casTvaZeroId === null), `${quoi} : brouillon né avec une ligne à 0 % sans cas`);
        const avant = await montantsDe(f.id);
        const sequence = await refusSansCas(f.id, ['SA', 'AD'], quoi);
        await poserCas(f.id, cas);
        // Lot RI-2/C (décision de Nelson du 15-12-2026, « Refus toujours actif ») : le temps passé mêle main d'œuvre (PRESTATION) et
        // fourniture (ARTICLE) ; sa catégorie d'opération est choisie avant l'émission. Le refus sans cas, contrôlé avant elle
        // (copierLignesALEmission, avant le numéro), reste le seul servi ci-dessus.
        if (quoi === 'temps passé') await b.ok(b.modifierBrouillon(f.id, { categorieOperation: 'M' }));
        await emiseALaSuite(f.id, sequence, quoi);
        await copiesEmises(f.id, cas);
        assert.deepEqual(await montantsDe(f.id), avant, `${quoi} : montants inchangés`);
      }
    });

    // Critère 4 et ordre des refus (§ 2.1 : « après REFUS_PLUSIEURS_CAS puis REFUS_MELANGE_CAS, inchangés dans leur ordre ») :
    // à la création d'un brouillon saisi, deux cas (400, refus d'un second cas) et le mélange (400) gardent leur refus, aux
    // nouveaux textes, pour l'administration comme pour l'assistante technique ; des lignes à 0 % toutes sans cas se créent
    // (201 : aucun refus à la création). À l'émission d'un même brouillon de trois lignes à 0 % : deux cas différents (le second
    // posé en SQL, seule voie, l'API le refusant) et une ligne sans cas → refus d'un second cas ; le second cas retiré, une ligne
    // au cas et deux sans → refus du mélange ; le cas retiré de toutes (PATCH admis et journalisé : aucun refus au PATCH) →
    // refus sans cas ; le cas posé sur chacune → émise au numéro suivant, chaque refus sans numéro. Lectures écartées : le refus
    // sans cas contrôlé avant le mélange ou avant les deux cas (un seul message pour plusieurs fautes, le mauvais) ; un refus au
    // PATCH qui rendrait la correction ligne à ligne impossible ; un refus à la création des lignes toutes sans cas.
    test('ordre des refus : deux cas, puis mélange, puis sans cas, à l’émission d’un même brouillon (409, aucun numéro) ; à la création, deux cas et mélange refusés (400, nouveaux textes), toutes sans cas admises ; PATCH du retrait admis (critère 4)', async () => {
      const a = await o.creerCas('AE');
      const e = await o.creerCas('E');
      for (const code of ['SA', 'AT']) {
        await b.refuse(() => o.creerBrouillon([L('cas A', 1, 100, 0, { casTvaZeroId: a.id }), L('cas E', 1, 50, 0, { casTvaZeroId: e.id })], b.par(code)), 400, MESSAGES.plusieursCas, `création, deux cas, par ${code}`);
        await b.refuse(() => o.creerBrouillon([L('cas A', 1, 100, 0, { casTvaZeroId: a.id }), L('sans cas', 1, 50, 0)], b.par(code)), 400, MESSAGES.melangeCas, `création, mélange, par ${code}`);
        const toutesSans = await o.brouillon([L('sans cas 1', 1, 100, 0), L('sans cas 2', 1, 50, 0)], b.par(code));
        assert.deepEqual((await o.lignes(toutesSans.id)).map((l) => l.casTvaZeroId), [null, null], `création, toutes sans cas, par ${code} : admise`);
      }
      const f = await o.brouillon([L('ordre 1', 1, 100, 0), L('ordre 2', 1, 50, 0), L('ordre 3', 1, 30, 0)]);
      const [l1, l2, l3] = await o.lignes(f.id);
      await b.ok(o.patch(f.id, l1.id, { casTvaZeroId: a.id }));
      await b.sql.query('UPDATE "FactureLigne" SET "casTvaZeroId" = $2 WHERE "id" = $1', [l2.id, e.id]);
      const sequence = await b.sequence(o.annee());
      await b.refuse(() => b.emettre(f.id), 409, MESSAGES.plusieursCas, 'deux cas et une ligne sans cas : refus d’un second cas');
      await b.sql.query('UPDATE "FactureLigne" SET "casTvaZeroId" = NULL WHERE "id" = $1', [l2.id]);
      await b.refuse(() => b.emettre(f.id), 409, MESSAGES.melangeCas, 'une ligne au cas, deux sans : mélange');
      const journalAvant = (await b.journalEnBase(f.id)).length;
      await b.ok(o.patch(f.id, l1.id, { casTvaZeroId: null }));
      assert.equal((await b.journalEnBase(f.id)).length, journalAvant + 1, 'PATCH du retrait admis et journalisé');
      await refusSansCas(f.id, ['SA'], 'cas retiré de toutes les lignes');
      assert.equal(await b.sequence(o.annee()), sequence, 'aucun numéro consommé par les trois refus');
      for (const l of [l1, l2, l3]) await b.ok(o.patch(f.id, l.id, { casTvaZeroId: a.id }));
      await emiseALaSuite(f.id, sequence, 'cas posé sur chaque ligne à 0 %');
      await copiesEmises(f.id, a);
    });

    // Montant nul (audit des montants de FE-2d-1) : le refus lit le taux de la ligne, et non son montant. Une facture
    // entièrement offerte (1 × 0,00 € à 0 %, TTC 0,00 €) et une ligne offerte à 0 % (2 × 0,00 €) à côté d'une ligne payante à
    // 20 % (TTC 12,00 €) sont refusées sans cas (409, aucun numéro) ; le cas posé sur la ligne à 0 %, elles s'émettent au numéro
    // suivant (une pièce à montant nul s'émet), copies du cas sur la ligne à 0 %, montants inchangés. Lectures écartées, qu'une
    // lecture de la décision de Nelson du 19-10-2026 (« #243 on ne refuse pas une piece a emise a montant nul ») pourrait
    // porter : une ligne à 0 % de montant nul exemptée du cas ; une facture à 0,00 € exemptée du refus. L'une ou l'autre
    // laisserait émettre une ligne à 0 % sans mention.
    test('montant nul : facture entièrement offerte à 0 % et ligne offerte à 0 % à côté d’une ligne payante refusées sans cas (409, aucun numéro) ; le cas posé, émises au numéro suivant aux mêmes montants', async () => {
      const cas = await o.creerCas('AE');
      const offerte = await o.brouillon([L('offerte à 0 %', 1, 0, 0)]);
      const mixte = await o.brouillon([L('payante à 20 %', 1, 10, 20), L('offerte à 0 %', 2, 0, 0)]);
      for (const [quoi, f, totaux] of [
        ['facture entièrement offerte', offerte, ['0.00', '0.00', '0.00']],
        ['ligne offerte à 0 % à côté d’une ligne payante', mixte, ['10.00', '2.00', '12.00']],
      ]) {
        const avant = await montantsDe(f.id);
        assert.deepEqual(avant.totaux, totaux, `${quoi} : totaux du brouillon`);
        const sequence = await refusSansCas(f.id, ['SA', 'AD'], quoi);
        await poserCas(f.id, cas);
        await emiseALaSuite(f.id, sequence, quoi);
        await copiesEmises(f.id, cas);
        assert.deepEqual(await montantsDe(f.id), avant, `${quoi} : montants inchangés`);
      }
    });

    // Copies posées en SQL sur la ligne à 0 % sans cas d'un brouillon (catégorie, motif et mention, comme une émission
    // antérieure les aurait laissées : M-10, l'absence de copie sur un brouillon n'est tenue que par l'API) : le refus lit le cas
    // choisi, et non les copies ; émission refusée sans cas (409), copies laissées telles quelles. Écarte une règle qui lirait
    // `tvaCategorie` ou `tvaMention` au lieu de `casTvaZeroId`.
    test('copies posées en SQL sur une ligne à 0 % sans cas : le refus lit le cas choisi, émission refusée (409), copies laissées telles quelles', async () => {
      const f = await o.brouillon([L('0 % aux copies injectées', 1, 70, 0)]);
      const [ligne] = await o.lignes(f.id);
      const injectees = { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D', tvaMotifTexte: 'TEST motif injecté FE-2d-1', tvaMention: 'TEST mention injectée FE-2d-1' };
      await b.sql.query('UPDATE "FactureLigne" SET "tvaCategorie" = $2, "tvaMotifCode" = $3, "tvaMotifTexte" = $4, "tvaMention" = $5 WHERE "id" = $1', [ligne.id, ...Object.values(injectees)]);
      const sequence = await b.sequence(o.annee());
      await b.refuse(() => b.emettre(f.id), 409, MESSAGES.sansCas, 'copies sans cas choisi');
      assert.equal(await b.sequence(o.annee()), sequence, 'aucun numéro consommé');
      const [relue] = await o.lignes(f.id);
      assert.deepEqual([relue.casTvaZeroId, o.copies(relue)], [null, { uniteCode: null, ...injectees }], 'copies injectées inchangées');
    });

    // Verrou : l'émission lit les lignes sous le verrou de la facture. Une transaction qui tient la ligne de la facture et retire
    // le cas de sa ligne à 0 %, comme le PATCH, fait attendre l'émission ; validée, elle laisse l'émission lire la ligne sans cas
    // et refuser (409), sans numéro. Écarte un contrôle fait sur des lignes lues avant le verrou : l'émission passerait avec le
    // cas déjà retiré, et la pièce figée n'aurait pas de mention.
    test('verrou : une émission concurrente d’un retrait du cas attend la ligne de la facture, puis refuse sans cas (409), sans numéro', async () => {
      const cas = await o.creerCas('AE');
      const f = await o.brouillon([L('0 % au cas retiré pendant l’émission', 1, 40, 0, { casTvaZeroId: cas.id })]);
      const [ligne] = await o.lignes(f.id);
      const sequence = await b.sequence(o.annee());
      const tenu = await tenirVerrou(b.prisma, async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "Facture" WHERE "id" = ${f.id} FOR UPDATE`;
        await tx.$executeRaw`UPDATE "FactureLigne" SET "casTvaZeroId" = NULL WHERE "id" = ${ligne.id}`;
      }, { contexte: 'facture tenue, cas retiré' });
      let fini = false;
      const reponse = b.emettre(f.id).then((res) => { fini = true; return res; });
      let attend;
      try {
        attend = await attendreArbre(b.prisma, tenu.pid, { fini: () => fini });
      } finally {
        tenu.liberer();
        await tenu.fin;
      }
      const res = await reponse;
      assert.ok(attend, 'l’émission attend la ligne de la facture');
      assert.deepEqual([res.status, res.body?.error], [409, MESSAGES.sansCas], JSON.stringify(res.body));
      assert.equal(await b.sequence(o.annee()), sequence, 'aucun numéro consommé');
      assert.deepEqual([(await b.facture(f.id)).statut, (await o.lignes(f.id))[0].casTvaZeroId], ['BROUILLON', null]);
    });

    // Critères 5 et 6 (§ 2.2) : aucun refus nouveau sur les avoirs. Une facture saisie émise avec un cas (une ligne à 20 %, une
    // à 0 %) donne un avoir total et un avoir partiel émis, qui reprennent le cas et ses copies figées, même après que le cas a
    // été modifié puis désactivé (la reprise vient de la pièce d'origine, jamais du cas du jour) ; l'avoir partiel reçoit une
    // ligne à 0 % envoyée sans cas, sans refus. Une facture d'échéance émise avec un cas donne de même un avoir total qui le
    // reprend. Une facture sans ligne à 0 % garde le refus (400, message exact, rien d'écrit) d'une ligne d'avoir partiel à
    // 0 %, et admet sa ligne à 20 %. Lectures écartées : un refus sans cas étendu aux avoirs (la ligne d'avoir partiel naît sans
    // cas saisi) ; un avoir qui exigerait un cas encore actif ; la ligne à 0 % admise sur une facture sans ligne à 0 %.
    test('avoirs : total et partiel d’une facture émise avec un cas, puis le cas modifié et désactivé, émis et reprenant le cas ; avoir total d’une échéance de même ; ligne d’avoir à 0 % sur une facture sans ligne à 0 % refusée (400) (critères 5 et 6)', async () => {
      let cas = await o.creerCas('AE');
      const avecCas = async () => {
        const f = await o.brouillon([L('pose à 20 %', 3, 45, 20), L('sous-traitance à 0 %', 1, 1200, 0, { casTvaZeroId: cas.id })]);
        await b.emise(f.id);
        return f;
      };
      const pourTotal = await avecCas();
      const pourPartiel = await avecCas();
      const copiesOrigine = o.copies((await o.lignes(pourTotal.id))[1]);
      assert.deepEqual(copiesOrigine, o.copiesDuCas(cas), 'origine émise avec les copies du cas');
      cas = await o.modifierCas(cas, { tvaMention: `TEST Autoliquidation : mention changée après l’émission ${b.suffixe()}` });
      cas = await b.ok(o.desactiver(cas));
      assert.equal((await o.casEnBase(cas.id)).actif, false, 'cas désactivé');

      const { avoir } = await b.ok(b.avoirTotal(pourTotal.id));
      assert.equal((await b.facture(avoir.id)).statut, 'EMISE', 'avoir total émis');
      assert.deepEqual((await o.lignes(avoir.id)).map((l) => [l.tauxTva, l.casTvaZeroId, o.copies(l)]), [['20.00', null, COPIES_NULLES], ['0.00', cas.id, copiesOrigine]], 'avoir total : cas et copies de l’origine');
      const partiel = await b.ok(o.avoirPartiel(pourPartiel.id, [L('reprise à 0 %', 1, 200, 0), L('reprise à 20 %', 1, 10, 20)]), 201);
      assert.deepEqual((await o.lignes(partiel.id)).map((l) => [l.tauxTva, l.casTvaZeroId, o.copies(l)]), [['0.00', cas.id, copiesOrigine], ['20.00', null, COPIES_NULLES]], 'avoir partiel : cas et copies de l’origine sur la ligne à 0 %');
      assert.notEqual(copiesOrigine.tvaMention, cas.tvaMention, 'témoin : la mention du jour diffère de celle de l’origine');

      const casEcheance = await o.creerCas('E');
      const contrat = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST FE-2d-1 avoir d’échéance ${b.suffixe()}`, tauxTva: '0', prixUnitaireHt: '120' })] });
      const echeance = await b.facturer(contrat.id, '2025-01-01');
      await poserCas(echeance.id, casEcheance);
      await b.emise(echeance.id);
      const { avoir: avoirEcheance } = await b.ok(b.avoirTotal(echeance.id));
      assert.deepEqual((await o.lignes(avoirEcheance.id)).map((l) => [l.casTvaZeroId, o.copies(l)]), [[casEcheance.id, o.copiesDuCas(casEcheance)]], 'avoir total d’une échéance : cas repris');

      const sansZero = await o.brouillon([L('pose à 20 %', 1, 80, 20)]);
      await b.emise(sansZero.id);
      await b.refuse(() => o.avoirPartiel(sansZero.id, [L('ligne d’avoir à 0 %', 1, 10, 0)]), 400, MESSAGE_TAUX_AVOIR, 'ligne d’avoir à 0 % sur une facture sans ligne à 0 %');
      const avoir20 = await b.ok(o.avoirPartiel(sansZero.id, [L('ligne d’avoir à 20 %', 1, 10, 20)]), 201);
      assert.deepEqual((await o.lignes(avoir20.id)).map((l) => [l.casTvaZeroId, o.copies(l)]), [[null, COPIES_NULLES]]);
    });
  });
}
