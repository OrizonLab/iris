// Sous-lot FE-2b-1 (serveur) : mention du cas de TVA à 0 % imprimée sur le PDF (cadrage FE-2b v3 du 13-12-2026, § 2.7 « NC-1 :
// mention imprimée », conditions NC-1/3 et NC-1/4 ; critère C11 du § 10.1 ; fichier prévu au § 10.2, « Texte extrait du PDF
// émis ; fonction de rendu pour le brouillon (N13) » ; mutant visé : « mention imprimée sur un brouillon »).
//
// Options appliquées faute de réponse de Nelson (consigne de Claude Code) : FE-2b Q2 B (mélange de lignes à 0 % avec et sans cas
// admis : la mention s'imprime une fois sous « TVA 0 % sur … » si toutes les lignes à 0 % portent le cas, sinon sous chaque
// ligne qui le porte, et rien sous « TVA 0 % sur … ») ; Q3 B (l'unité n'est pas imprimée, Q12 A).
//
// Le texte du PDF émis est lu par l'API (GET /api/factures/:id/document.pdf) ; celui d'un brouillon, que l'API refuse
// (refusDocumentFacture, 409), par la fonction de rendu compilée, appelée directement (N13 du contrôle). Les textes sont
// comparés espaces regroupées et apostrophes droites (`normal`), comme le texte extrait du PDF les rend.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { ROUTES, banc, texteDuPdf } from './aides/facture-echeance.mjs';
import { ligneSaisie, normal, outilsFe2b } from './aides/lignes-tva-zero.mjs';

const TITRE = 'FE-2b-1 : mention du cas de TVA à 0 % imprimée depuis les copies de la pièce émise, jamais sur un brouillon (cadrage FE-2b v3, § 2.7, C11)';
const occurrences = (texte, morceau) => texte.split(morceau).length - 1;
const MENTION_ESSAI = 'TEST Autoliquidation';

// Position d'un morceau de texte, exigé présent une seule fois.
function position(texte, morceau, quoi) {
  const n = occurrences(texte, morceau);
  assert.equal(n, 1, `${quoi} : « ${morceau} » attendu une fois, trouvé ${n} fois\n${texte}`);
  return texte.indexOf(morceau);
}
// Ordre strict de morceaux uniques dans le texte.
function dansLOrdre(texte, morceaux, quoi) {
  const positions = morceaux.map((m) => position(texte, m, quoi));
  for (let i = 1; i < positions.length; i += 1) assert.ok(positions[i - 1] < positions[i], `${quoi} : « ${morceaux[i - 1]} » doit précéder « ${morceaux[i]} »\n${texte}`);
}

// --- Brouillon rendu par la fonction de rendu, sans base (N13) ---
// Pièce de la forme que lui donne rendreFichierFacturePdf (productionPdf.ts) : montants en nombres, mentions légales figées.
// Le brouillon porte le cas choisi (identifiant et relation vivante `casTvaZero`, avec sa mention), mais aucune copie (§ 2.4 :
// copies posées à l'émission seulement, M-10) ; le témoin est la même pièce, émise, avec la copie de la mention.
const MENTION_RENDU = 'TEST Autoliquidation : mention du rendu direct FE-2b-1';
function pieceRendue({ statut, copie }) {
  const jour = new Date('2026-12-13T00:00:00.000Z');
  return {
    type: 'FACTURE', statut, numero: statut === 'BROUILLON' ? null : 'TEST-F-FE2B1-0001', dateEmission: jour, dateEcheance: jour, factureOrigine: null,
    identiteEmetteur: null, mentionsLegalesVersion: { version: 1, mentions: 'TEST mentions FE-2b-1', cgv: 'TEST CGV FE-2b-1', penalites: 'TEST pénalités FE-2b-1', escompte: null },
    clientRaisonSociale: 'TEST Client FE-2b-1', clientAdresse: '1 rue de la Mention\n14000 Caen',
    lignes: [
      { designation: 'TEST Ligne à 20 %', quantite: 3, prixUnitaireHt: 45, tauxTva: 20, totalHt: 135, totalTtc: 162, echeanceFacturee: null, unite: 'heure', casTvaZeroId: null, casTvaZero: null,
        uniteCode: copie ? 'HUR' : null, tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null, tvaMention: null },
      { designation: 'TEST Ligne à 0 %', quantite: 1, prixUnitaireHt: 1200, tauxTva: 0, totalHt: 1200, totalTtc: 1200, echeanceFacturee: null, unite: 'forfait', casTvaZeroId: 'TEST-CAS-RENDU',
        casTvaZero: { id: 'TEST-CAS-RENDU', libelle: 'TEST Cas du rendu', tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE', tvaMotifTexte: 'TEST motif du rendu', tvaMention: MENTION_RENDU, actif: true },
        uniteCode: null, tvaCategorie: copie ? 'AE' : null, tvaMotifCode: copie ? 'VATEX-EU-AE' : null, tvaMotifTexte: copie ? 'TEST motif du rendu' : null, tvaMention: copie ? MENTION_RENDU : null },
    ],
    ventilationTva: [{ tauxTva: 0, totalHt: 1200, totalTva: 0, totalTtc: 1200 }, { tauxTva: 20, totalHt: 135, totalTva: 27, totalTtc: 162 }],
    totalHt: 1335, totalTva: 27, totalTtc: 1362,
  };
}

describe('FE-2b-1 : rendu d’un brouillon qui porte un cas, sans base — aucune mention ; témoin émis avec la copie — la mention (N13, NC-1/4)', () => {
  test('brouillon : la mention du cas vivant n’est pas imprimée ; la même pièce émise, avec sa copie, l’imprime une fois sous « TVA 0 % sur … »', async () => {
    const { rendreDocumentFacturePdf } = await import('../dist/src/domaines/factures/pdf.js');
    const brouillon = normal(await texteDuPdf(await rendreDocumentFacturePdf(pieceRendue({ statut: 'BROUILLON', copie: false }))));
    assert.ok(brouillon.includes('TVA 0 % sur 1 200,00 € : 0,00 €'), `le rendu du brouillon a bien lieu\n${brouillon}`);
    assert.ok(!brouillon.includes(normal(MENTION_RENDU)) && !brouillon.includes('Autoliquidation'), `aucune mention sur un brouillon\n${brouillon}`);
    // Témoin : sans lui, un rendu qui n'imprimerait jamais la mention passerait le test du brouillon.
    const emise = normal(await texteDuPdf(await rendreDocumentFacturePdf(pieceRendue({ statut: 'EMISE', copie: true }))));
    dansLOrdre(emise, ['TVA 0 % sur 1 200,00 € : 0,00 €', normal(MENTION_RENDU), 'TVA 20 % sur 135,00 € : 27,00 €', 'TVA totale : 27,00 €'], 'témoin émis');
    // Unité non imprimée (Q3 B) : ni le texte de la société, ni le code.
    for (const texte of [brouillon, emise]) assert.ok(!/\bforfait\b|\bheure\b|\bHUR\b/.test(texte), `unité imprimée\n${texte}`);
  });
});

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe2b_pdf');
    const o = outilsFe2b(b);
    let cas;
    let uniteEssai;
    const pdf = async (id) => normal(await b.pdf(id));
    const L = (designation, q, pu, taux, extra = {}) => ligneSaisie({ designation, quantite: q, prixUnitaireHt: pu, tauxTva: taux, ...extra });

    before(async () => {
      cas = await o.creerCas('AE');
      uniteEssai = o.unite('u');
      await o.creerCorrespondance(uniteEssai, 'HUR');
    });

    // C11, X1 : toutes les lignes à 0 % portent le cas ; la mention copiée s'imprime une fois, sous « TVA 0 % sur … », avant
    // la ligne du taux suivant et la TVA totale. L'unité n'est pas imprimée (Q3 B), ni son texte ni son code.
    test('facture X1 : mention imprimée une fois sous « TVA 0 % sur 1 200,00 € : 0,00 € », unité non imprimée (C11, Q3 B)', async () => {
      const s = b.suffixe();
      const f = await o.brouillon([L(`TEST X1 main d’œuvre ${s}`, '3', '45.00', '20', { unite: uniteEssai }), L(`TEST X1 forfait ${s}`, '1', '1200.00', '0', { unite: uniteEssai, casTvaZeroId: cas.id })]);
      await b.emise(f.id);
      const texte = await pdf(f.id);
      dansLOrdre(texte, ['Total HT : 1 335,00 €', 'TVA 0 % sur 1 200,00 € : 0,00 €', normal(cas.tvaMention), 'TVA 20 % sur 135,00 € : 27,00 €', 'TVA totale : 27,00 €', 'Total TTC : 1 362,00 €'], 'X1');
      assert.ok(!texte.includes(uniteEssai) && !/\bHUR\b/.test(texte), `unité imprimée\n${texte}`);
    });

    // C11 : deux lignes à 0 % portent le même cas ; la mention s'imprime une seule fois, sous « TVA 0 % sur … », et non sous
    // chaque ligne.
    test('deux lignes à 0 % avec le même cas : une seule mention, sous « TVA 0 % sur … » (C11)', async () => {
      const s = b.suffixe();
      const f = await o.brouillon([L(`TEST Deux-A ${s}`, '1', '100.00', '0', { casTvaZeroId: cas.id }), L(`TEST Deux-B ${s}`, '2', '40.00', '0', { casTvaZeroId: cas.id }), L(`TEST Deux-C ${s}`, '1', '10.00', '20')]);
      await b.emise(f.id);
      const texte = await pdf(f.id);
      dansLOrdre(texte, [`TEST Deux-A ${s}`, `TEST Deux-B ${s}`, `TEST Deux-C ${s}`, 'TVA 0 % sur 180,00 € : 0,00 €', normal(cas.tvaMention), 'TVA 20 % sur 10,00 € : 2,00 €', 'TVA totale : 2,00 €'], 'deux lignes, même cas');
    });

    // C11, Q2 B : lignes à 0 % avec et sans cas ; la mention s'imprime sous chaque ligne qui porte le cas (lignes 1 et 3), repliée
    // comme les sous-lignes, et rien sous « TVA 0 % sur … ». La mention est longue (plus de 80 caractères) : elle s'imprime en
    // entier, sur plusieurs lignes.
    test('lignes à 0 % mêlées avec et sans cas : mention sous chaque ligne qui le porte, entière et repliée, rien sous « TVA 0 % sur … » (C11, Q2 B)', async () => {
      const s = b.suffixe();
      const long = await o.creerCas('AE', { tvaMention: `TEST Autoliquidation longue ${s} : ${Array.from({ length: 30 }, (_, i) => `segment${i + 1}`).join(' ')}` });
      assert.ok(long.tvaMention.length > 160, 'mention repliée sur plusieurs lignes');
      const f = await o.brouillon([
        L(`TEST Mêlée-1 ${s}`, '1', '100.00', '0', { casTvaZeroId: long.id }), L(`TEST Mêlée-2 ${s}`, '1', '80.00', '0'),
        L(`TEST Mêlée-3 ${s}`, '1', '20.00', '0', { casTvaZeroId: long.id }), L(`TEST Mêlée-4 ${s}`, '1', '10.00', '20'),
      ]);
      await b.emise(f.id);
      const texte = await pdf(f.id);
      const mention = normal(long.tvaMention);
      assert.equal(occurrences(texte, mention), 2, `mention entière, deux fois\n${texte}`);
      const p = (m) => position(texte, m, 'mêlée');
      const [l1, l2, l3, l4, tva0, tva20, totale] = [`TEST Mêlée-1 ${s}`, `TEST Mêlée-2 ${s}`, `TEST Mêlée-3 ${s}`, `TEST Mêlée-4 ${s}`, 'TVA 0 % sur 200,00 € : 0,00 €', 'TVA 20 % sur 10,00 € : 2,00 €', 'TVA totale : 2,00 €'].map(p);
      const entre = (debut, fin) => occurrences(texte.slice(debut, fin), mention);
      assert.deepEqual([entre(l1, l2), entre(l2, l3), entre(l3, l4), entre(l4, tva0), entre(tva0, tva20), entre(tva20, totale)], [1, 0, 1, 0, 0, 0], `placement\n${texte}`);
    });

    // C11 et NC-1/2 : une pièce dont aucune ligne à 0 % ne porte de cas n'imprime aucune mention ; une pièce sans ligne à 0 %
    // non plus.
    test('aucune ligne à 0 % avec cas : aucune mention (C11)', async () => {
      const s = b.suffixe();
      const sansCas = await o.brouillon([L(`TEST Sans cas ${s}`, '1', '80.00', '0', { unite: uniteEssai }), L(`TEST Sans cas 20 ${s}`, '1', '10.00', '20')]);
      const sansZero = await o.brouillon([L(`TEST Sans zéro ${s}`, '1', '10.00', '20')]);
      for (const f of [sansCas, sansZero]) {
        await b.emise(f.id);
        const texte = await pdf(f.id);
        assert.ok(!texte.includes(MENTION_ESSAI) && !texte.includes('Autoliquidation'), `aucune mention\n${texte}`);
      }
      dansLOrdre(await pdf(sansCas.id), ['TVA 0 % sur 80,00 € : 0,00 €', 'TVA 20 % sur 10,00 € : 2,00 €', 'TVA totale : 2,00 €'], 'sans cas');
    });

    // C11 et NC-1/3 : l'avoir total recopie la mention ; l'avoir partiel d'une facture dont toutes les lignes à 0 % portent le
    // cas la reprend et l'imprime sous « TVA 0 % sur … » ; un avoir partiel à 20 % seul n'en imprime aucune ; l'avoir partiel
    // d'une facture mêlée n'en reprend aucune (réserve de NC-1/3, § 2.7).
    test('avoirs : l’avoir total et l’avoir partiel impriment la mention copiée ; l’avoir partiel d’une facture mêlée, aucune (C11, NC-1/3)', async () => {
      const s = b.suffixe();
      const ligneX1 = () => [L(`TEST Avoir X1 main d’œuvre ${s}`, '3', '45.00', '20'), L(`TEST Avoir X1 forfait ${s}`, '1', '1200.00', '0', { casTvaZeroId: cas.id })];
      const total = await o.brouillon(ligneX1());
      await b.emise(total.id);
      const { avoir } = await b.ok(b.avoirTotal(total.id));
      dansLOrdre(await pdf(avoir.id), ['TVA 0 % sur 1 200,00 € : 0,00 €', normal(cas.tvaMention), 'TVA 20 % sur 135,00 € : 27,00 €', 'TVA totale : 27,00 €'], 'avoir total');

      const origine = await o.brouillon(ligneX1());
      await b.emise(origine.id);
      const partiel = await b.ok(o.avoirPartiel(origine.id, [L(`TEST AP0 ${s}`, '1', '200.00', '0', { unite: uniteEssai })]), 201);
      const textePartiel = await pdf(partiel.id);
      dansLOrdre(textePartiel, [`TEST AP0 ${s}`, 'TVA 0 % sur 200,00 € : 0,00 €', normal(cas.tvaMention), 'TVA totale : 0,00 €'], 'avoir partiel');
      assert.ok(!textePartiel.includes(uniteEssai) && !/\bHUR\b/.test(textePartiel), 'unité non imprimée sur l’avoir partiel');
      const partiel20 = await b.ok(o.avoirPartiel(origine.id, [L(`TEST Avoir partiel 20 ${s}`, '1', '10.00', '20')]), 201);
      assert.ok(!(await pdf(partiel20.id)).includes(MENTION_ESSAI), 'avoir partiel sans ligne à 0 % : aucune mention');

      const melee = await o.brouillon([L(`TEST Avoir mêlée A ${s}`, '1', '100.00', '0', { casTvaZeroId: cas.id }), L(`TEST Avoir mêlée B ${s}`, '1', '80.00', '0')]);
      await b.emise(melee.id);
      const partielMelee = await b.ok(o.avoirPartiel(melee.id, [L(`TEST Avoir partiel mêlée ${s}`, '1', '50.00', '0')]), 201);
      const texteMelee = await pdf(partielMelee.id);
      assert.ok(texteMelee.includes('TVA 0 % sur 50,00 € : 0,00 €') && !texteMelee.includes(MENTION_ESSAI), `avoir partiel d’une facture mêlée : aucune mention\n${texteMelee}`);
    });

    // NC-1/4 et C9 : après l'émission, le cas est modifié (nouvelle mention) puis désactivé : le PDF de la facture et de son
    // avoir partiel ne change pas ; il garde la mention copiée et n'imprime pas la nouvelle.
    test('cas modifié puis désactivé après l’émission : le PDF de la facture et de ses avoirs ne change pas (NC-1/4)', async () => {
      const s = b.suffixe();
      const dedie = await o.creerCas('AE');
      const ancienne = normal(dedie.tvaMention);
      const facture = await o.brouillon([L(`TEST Figé 20 ${s}`, '3', '45.00', '20'), L(`TEST Figé 0 ${s}`, '1', '1200.00', '0', { casTvaZeroId: dedie.id, unite: uniteEssai })]);
      await b.emise(facture.id);
      const partiel = await b.ok(o.avoirPartiel(facture.id, [L(`TEST Figé partiel ${s}`, '1', '200.00', '0')]), 201);
      const avant = { facture: await pdf(facture.id), partiel: await pdf(partiel.id) };
      for (const texte of Object.values(avant)) assert.equal(occurrences(texte, ancienne), 1);
      const nouvelle = `TEST Autoliquidation : mention modifiée après l’émission ${s}`;
      const modifie = await o.modifierCas(dedie, { tvaMention: nouvelle });
      await b.ok(o.desactiver(modifie));
      assert.equal((await o.casEnBase(dedie.id)).actif, false);
      const apres = { facture: await pdf(facture.id), partiel: await pdf(partiel.id) };
      assert.deepEqual(apres, avant, 'le PDF d’une pièce émise ne lit pas le cas vivant');
      for (const texte of Object.values(apres)) assert.ok(!texte.includes(normal(nouvelle)), 'nouvelle mention absente');
    });

    // C11 sur une facture d'échéance : la ligne à 0 % reçoit le cas sur le brouillon (PATCH), la mention copiée s'imprime sous
    // « TVA 0 % sur … » de la facture émise.
    test('facture d’échéance : le cas choisi sur le brouillon imprime sa mention sous « TVA 0 % sur … » (C11)', async () => {
      const contrat = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST Échéance à 0 % ${b.suffixe()}`, prixUnitaireHt: '100', tauxTva: '0' })] });
      const f = await b.facturer(contrat.id, '2025-01-01');
      const [ligne] = await o.lignes(f.id);
      await b.ok(o.patch(f.id, ligne.id, { unite: uniteEssai, casTvaZeroId: cas.id }));
      await b.emise(f.id);
      dansLOrdre(await pdf(f.id), ['TVA 0 % sur 100,00 € : 0,00 €', normal(cas.tvaMention), 'TVA totale : 0,00 €', 'Total TTC : 100,00 €'], 'échéance');
    });

    // N13 et NC-1/4 sur une pièce réelle : l'API refuse le PDF d'un brouillon (409, refusDocumentFacture, sans écriture) ; la
    // fonction de rendu, appelée sur ce brouillon relu en base (cas choisi, relation vivante jointe), n'imprime aucune mention ;
    // une fois le brouillon émis, l'API imprime la mention.
    test('brouillon réel : PDF refusé par l’API (409) ; rendu direct sans mention ; une fois émis, la mention s’imprime (N13)', async () => {
      const s = b.suffixe();
      const f = await o.brouillon([L(`TEST Brouillon 20 ${s}`, '3', '45.00', '20'), L(`TEST Brouillon 0 ${s}`, '1', '1200.00', '0', { casTvaZeroId: cas.id })]);
      const refus = await b.sansEcriture(() => b.appeler('get', ROUTES.pdf(f.id)), 409, 'PDF d’un brouillon');
      assert.equal(JSON.parse(Buffer.from(refus).toString('utf8')).error, 'Le document est disponible uniquement pour une facture émise.');
      const { rendreDocumentFacturePdf } = await import('../dist/src/domaines/factures/pdf.js');
      const entete = await b.facture(f.id);
      const vivant = await o.casEnBase(cas.id);
      const lignes = (await o.lignes(f.id)).map((l) => ({ ...l, quantite: Number(l.quantite), prixUnitaireHt: Number(l.prixUnitaireHt), tauxTva: Number(l.tauxTva), totalHt: Number(l.totalHt),
        totalTtc: Number(l.totalTtc), echeanceFacturee: null, casTvaZero: l.casTvaZeroId ? vivant : null }));
      assert.deepEqual(lignes.map((l) => [l.casTvaZeroId, l.tvaMention]), [[null, null], [cas.id, null]], 'brouillon : cas choisi, aucune copie');
      const ventilationTva = (await b.ventilation(f.id)).map((v) => ({ tauxTva: Number(v.tauxTva), totalHt: Number(v.totalHt), totalTva: Number(v.totalTva), totalTtc: Number(v.totalTtc) }));
      const octets = await rendreDocumentFacturePdf({
        type: 'FACTURE', statut: entete.statut, numero: entete.numero, dateEmission: new Date(`${entete.dateEmission}T00:00:00.000Z`), dateEcheance: new Date(`${entete.dateEcheance}T00:00:00.000Z`), factureOrigine: null,
        identiteEmetteur: null, mentionsLegalesVersion: { version: b.mentions.version, mentions: 'TEST mentions', cgv: 'TEST CGV', penalites: 'TEST pénalités', escompte: null },
        clientRaisonSociale: 'TEST Client du brouillon', clientAdresse: '1 rue du Brouillon\n14000 Caen',
        lignes, ventilationTva, totalHt: Number(entete.totalHt), totalTva: Number(entete.totalTva), totalTtc: Number(entete.totalTtc),
      });
      const brouillon = normal(await texteDuPdf(octets));
      assert.equal(entete.statut, 'BROUILLON');
      assert.ok(brouillon.includes('TVA 0 % sur 1 200,00 € : 0,00 €'), `rendu du brouillon\n${brouillon}`);
      assert.ok(!brouillon.includes(normal(cas.tvaMention)) && !brouillon.includes('Autoliquidation'), `aucune mention sur le brouillon\n${brouillon}`);
      await b.emise(f.id);
      dansLOrdre(await pdf(f.id), ['TVA 0 % sur 1 200,00 € : 0,00 €', normal(cas.tvaMention), 'TVA 20 % sur 135,00 € : 27,00 €'], 'brouillon émis');
    });
  });
}
