// Sous-lot FE-2b-1 (serveur) : mention du cas de TVA à 0 % imprimée sur le PDF (cadrage FE-2b v3 du 13-12-2026, § 2.7 « NC-1 :
// mention imprimée », conditions NC-1/3 et NC-1/4 ; critère C11 du § 10.1 ; fichier prévu au § 10.2, « Texte extrait du PDF
// émis ; fonction de rendu pour le brouillon (N13) » ; mutant visé : « mention imprimée sur un brouillon »).
//
// FE-2b Q2 : réponse A de Nelson du 13-12-2026 (« Q2:A ») ; depuis le correctif FE-2b Q2 A (cadrage v2 du 13-12-2026), une
// facture qui mêle, à 0 %, des lignes avec et sans cas est refusée à la création (400) et à l'émission (409) : la mention
// s'imprime une fois sous « TVA 0 % sur … » quand toutes les lignes à 0 % portent le cas ; sous chaque ligne qui la porte, et
// rien sous « TVA 0 % sur … », pour une pièce mêlée émise avant le correctif (règle 4 : sans portée faute de données réelles),
// éprouvé sans base par placementMentionTvaZero et par le rendu direct (cadrage du correctif, § 5). Depuis le lot « PDF des
// factures et des avoirs » (FE-2b Q3 A, réponse de Nelson du 13-12-2026), l'unité copiée de la ligne (texte de la société)
// s'imprime après la quantité, séparée par une espace ; son code (UN/ECE) ne s'imprime jamais.
//
// Le texte du PDF émis est lu par l'API (GET /api/factures/:id/document.pdf) ; celui d'un brouillon, que l'API refuse
// (refusDocumentFacture, 409), par la fonction de rendu compilée, appelée directement (N13 du contrôle). Les textes sont
// comparés espaces regroupées et apostrophes droites (`normal`), comme le texte extrait du PDF les rend.
//
// Sous-lot FE-2b-2 (cadrage FE-2b-2 v2 du 13-12-2026, § 2.8, critère D13 ; MB-2, #861 N-13, choix d'affichage par défaut, à
// confirmer), en fin de fichier, sans base : la mention imprimée sous une ligne est décalée de deux caractères et repliée à
// 78 ; celle du sous-total reste repliée à 80, sans retrait. L'extraction du texte (texteDuPdf) écrase les blancs : le retrait
// se prouve par les fonctions pures (T1 du contrôle de la v1), puis par la position des glyphes d'un PDF rendu, lue par
// pdfjs-dist (dépendance de pdf-parse, déjà installée), qui rend chaque morceau de texte avec son abscisse et sa ligne.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { ROUTES, banc, texteDuPdf } from './aides/facture-echeance.mjs';
import { MESSAGES, ligneSaisie, normal, outilsFe2b } from './aides/lignes-tva-zero.mjs';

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
    // Unité imprimée après la quantité (FE-2b Q3 A, lot « PDF des factures et des avoirs ») : le texte de la société, entre la
    // quantité et le prix unitaire ; jamais le code (HUR).
    for (const texte of [brouillon, emise]) {
      assert.ok(texte.includes('TEST Ligne à 20 % 3 heure 45,00 € 20 % 135,00 €'), `unité « heure » après la quantité (Q3 A)\n${texte}`);
      assert.ok(texte.includes('TEST Ligne à 0 % 1 forfait 1 200,00 € 0 % 1 200,00 €'), `unité « forfait » après la quantité (Q3 A)\n${texte}`);
      assert.ok(!/\bHUR\b/.test(texte), `code d’unité imprimé\n${texte}`);
    }
  });
});

// --- FE-2b-2 : retrait de la mention sous une ligne (MB-2, D13), sans base ---
// Mentions d'essai (textes de test, aucune mention fiscale proposée) choisies pour que chaque autre lecture du repli donne un
// autre découpage :
//  - M80 compte 80 caractères : une ligne à 80, deux à 78 ;
//  - M78 compte 82 caractères, dont une première ligne de 78 exactement à 78 (borne admise), qu'un repli à 77 ou moins coupe
//    autrement ;
//  - LONGUE s'étend sur plusieurs lignes.
const M80 = 'TEST Autoliquidation : TVA due par le preneur assujetti, article 283-2 nonies du';
const M78 = 'TEST Autoliquidation : TVA due par le preneur assujetti, articles 283-2 nonies CGI';
const LONGUE = `TEST Autoliquidation longue : ${Array.from({ length: 24 }, (_, i) => `segment${i + 1}`).join(' ')} fin de la mention d’essai`;
// Largeur d'un caractère de Courier (police des lignes, pdf.ts) : 600 millièmes du corps ; la mention s'imprime en corps 8.
const CHASSE_COURIER = 0.6;
const CORPS_MENTION = 8;

// Lignes de texte d'un PDF, page par page, de haut en bas : texte reconstitué (morceaux pris dans l'ordre des abscisses) et
// abscisse du premier glyphe visible (les blancs de tête d'un morceau, s'il en garde, sont comptés à la chasse du morceau).
async function lignesDuPdf(octets) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const document = await pdfjs.getDocument({ data: new Uint8Array(octets), verbosity: 0 }).promise;
  try {
    const lignes = [];
    for (let numero = 1; numero <= document.numPages; numero += 1) {
      const { items } = await (await document.getPage(numero)).getTextContent();
      const parY = new Map();
      for (const item of items) {
        if (typeof item.str !== 'string' || item.str === '') continue;
        const y = Math.round(item.transform[5] * 10) / 10;
        if (!parY.has(y)) parY.set(y, []);
        parY.get(y).push({ x: item.transform[4], str: item.str, largeur: item.width, corps: item.transform[0] });
      }
      for (const [y, morceaux] of [...parY.entries()].sort(([a], [b]) => b - a)) {
        morceaux.sort((a, b) => a.x - b.x);
        const premier = morceaux.find((m) => m.str.trim() !== '');
        if (!premier) continue;
        const blancs = premier.str.length - premier.str.trimStart().length;
        lignes.push({ page: numero, y, x: premier.x + (blancs ? (blancs * premier.largeur) / premier.str.length : 0), corps: premier.corps, texte: morceaux.map((m) => m.str).join('').trim() });
      }
    }
    return lignes;
  } finally {
    await document.destroy();
  }
}

// Pièce émise rendue directement (même forme que pieceRendue) : chaque ligne porte ses copies, la mention donnée.
function pieceEmise(lignes) {
  const jour = new Date('2026-12-13T00:00:00.000Z');
  const ventilation = new Map();
  for (const l of lignes) {
    const v = ventilation.get(l.tauxTva) ?? { tauxTva: l.tauxTva, totalHt: 0, totalTva: 0, totalTtc: 0 };
    v.totalHt += l.totalHt; v.totalTva += l.totalTtc - l.totalHt; v.totalTtc += l.totalTtc;
    ventilation.set(l.tauxTva, v);
  }
  const ventilationTva = [...ventilation.values()].sort((a, b) => a.tauxTva - b.tauxTva);
  return {
    type: 'FACTURE', statut: 'EMISE', numero: 'TEST-F-FE2B2-0001', dateEmission: jour, dateEcheance: jour, factureOrigine: null,
    identiteEmetteur: null, mentionsLegalesVersion: { version: 1, mentions: 'TEST mentions FE-2b-2', cgv: 'TEST CGV FE-2b-2', penalites: 'TEST pénalités FE-2b-2', escompte: null },
    clientRaisonSociale: 'TEST Client FE-2b-2', clientAdresse: '1 rue du Retrait\n14000 Caen',
    lignes: lignes.map((l) => ({ quantite: 1, prixUnitaireHt: l.totalHt, echeanceFacturee: null, unite: null, casTvaZeroId: l.tvaMention ? 'TEST-CAS-FE2B2' : null, casTvaZero: null,
      uniteCode: null, tvaCategorie: l.tvaMention ? 'AE' : null, tvaMotifCode: l.tvaMention ? 'VATEX-EU-AE' : null, tvaMotifTexte: l.tvaMention ? 'TEST motif' : null, ...l })),
    ventilationTva,
    totalHt: ventilationTva.reduce((s, v) => s + v.totalHt, 0), totalTva: ventilationTva.reduce((s, v) => s + v.totalTva, 0), totalTtc: ventilationTva.reduce((s, v) => s + v.totalTtc, 0),
  };
}

describe('FE-2b-2 : mention imprimée sous une ligne décalée de deux caractères et repliée à 78, mention du sous-total repliée à 80 sans retrait (MB-2, D13), sans base', () => {
  // D13 par les fonctions pures (T1) : chaque morceau de mentionSousLigne commence par deux espaces exactement, compte 80
  // caractères au plus, et le texte qui suit le retrait est celui de replierTexte(mention, 78) ; mentionRepliee (sous-total)
  // reste replierTexte(mention, 80), sans aucun blanc de tête. Lectures écartées, chacune par un attendu :
  //  - repli à 80 puis retrait : M80 donnerait un morceau de 82 caractères ;
  //  - repli à 78 sans retrait : aucun morceau ne commencerait par deux espaces ;
  //  - retrait compté deux fois (repli à 76) : M78 se couperait avant « nonies » ;
  //  - retrait appliqué au sous-total (mutant du § 8.4) : mentionRepliee(M80) serait repliée à 78, avec des blancs de tête ;
  //  - texte perdu ou dupliqué au repli : les mots de LONGUE se retrouvent tous, une fois, dans l'ordre.
  test('mentionSousLigne : deux espaces en tête de chaque morceau, 80 caractères au plus, repli à 78 ; mentionRepliee inchangée, repliée à 80 sans retrait', async () => {
    const { mentionSousLigne, mentionRepliee, LARGEUR_MENTION, LARGEUR_MENTION_LIGNE } = await import('../dist/src/domaines/factures/lignesTva.js');
    const { replierTexte } = await import('../dist/src/domaines/documents/gabarit.js');
    assert.equal(LARGEUR_MENTION, 80, 'largeur du sous-total inchangée');
    assert.equal(LARGEUR_MENTION_LIGNE, 78, 'largeur sous une ligne');
    // Préalables des mentions d'essai : sans eux, le test ne départagerait pas les lectures.
    assert.equal(M80.length, 80);
    assert.deepEqual(replierTexte(M80, 80), [M80]);
    assert.equal(replierTexte(M80, 78).length, 2);
    assert.deepEqual(replierTexte(M78, 78).map((m) => m.length), [78, 3]);
    assert.notDeepEqual(replierTexte(M78, 76), replierTexte(M78, 78));

    assert.deepEqual(mentionSousLigne(M80), ['  TEST Autoliquidation : TVA due par le preneur assujetti, article 283-2 nonies', '  du']);
    assert.deepEqual(mentionSousLigne(M78), ['  TEST Autoliquidation : TVA due par le preneur assujetti, articles 283-2 nonies', '  CGI']);
    assert.equal(mentionSousLigne(M78)[0].length, 80, 'borne : 78 caractères de texte et deux de retrait');
    for (const mention of [M80, M78, LONGUE, 'TEST Autoliquidation']) {
      const morceaux = mentionSousLigne(mention);
      assert.ok(morceaux.length >= 1);
      for (const morceau of morceaux) {
        assert.match(morceau, /^ {2}\S/, `deux espaces exactement en tête : ${JSON.stringify(morceau)}`);
        assert.ok(morceau.length <= 80, `80 caractères au plus : ${morceau.length} ${JSON.stringify(morceau)}`);
      }
      assert.deepEqual(morceaux.map((m) => m.slice(2)), replierTexte(mention, 78), `repli à 78 : ${mention}`);
      assert.equal(morceaux.map((m) => m.slice(2)).join(' '), mention.split(/\s+/).join(' '), 'texte entier, dans l’ordre');
    }
    assert.ok(mentionSousLigne(LONGUE).length >= 3, 'LONGUE s’étend sur plusieurs lignes');

    // Sous-total : inchangé, à 80, sans retrait.
    assert.deepEqual(mentionRepliee(M80), [M80]);
    assert.deepEqual(mentionRepliee(M78), replierTexte(M78, 80));
    for (const mention of [M80, M78, LONGUE]) {
      assert.deepEqual(mentionRepliee(mention), replierTexte(mention, 80));
      for (const morceau of mentionRepliee(mention)) assert.match(morceau, /^\S/, `sous-total sans retrait : ${JSON.stringify(morceau)}`);
    }
  });

  // D13 sur le PDF rendu (pdf.ts) : la fonction pure ne suffit pas, l'impression pourrait ne pas l'appeler. Deux pièces émises,
  // rendues directement :
  //  - lignes à 0 % mêlées, avec et sans cas (pièce émise avant le correctif FE-2b Q2 A, qui refuse depuis ce mélange :
  //    mention sous la ligne qui porte le cas) :
  //    sous la ligne, M80 s'imprime sur deux lignes (repli à 78), et le premier glyphe de chacune est décalé de deux chasses
  //    de Courier en corps 8 (2 × 0,6 × 8 = 9,6 points) par rapport au début de la ligne de la facture ;
  //  - toutes les lignes à 0 % portent le cas : M80 s'imprime une fois, sous « TVA 0 % sur … », sur une seule ligne (repli
  //    à 80).
  // Lectures écartées : l'impression qui garderait mentionRepliee sous la ligne (aucun décalage, une seule ligne) ; le retrait
  // appliqué au sous-total (mutant du § 8.4 : M80 s'y couperait en deux) ; un décalage d'un seul caractère, ou de deux en
  // corps 9.
  test('PDF rendu : sous une ligne, la mention commence deux chasses de Courier plus loin que la ligne et se replie à 78 ; sous « TVA 0 % sur … », elle se replie à 80', async () => {
    const { rendreDocumentFacturePdf } = await import('../dist/src/domaines/factures/pdf.js');
    const { replierTexte } = await import('../dist/src/domaines/documents/gabarit.js');
    assert.equal(replierTexte(M80, 78).length, 2, 'préalable : M80 se replie en deux à 78');
    const melee = await lignesDuPdf(await rendreDocumentFacturePdf(pieceEmise([
      { designation: 'TEST Retrait ligne avec cas', tauxTva: 0, totalHt: 100, totalTtc: 100, tvaMention: M80 },
      { designation: 'TEST Retrait ligne sans cas', tauxTva: 0, totalHt: 80, totalTtc: 80, tvaMention: null },
      { designation: 'TEST Retrait ligne à 20', tauxTva: 20, totalHt: 10, totalTtc: 12, tvaMention: null },
    ])));
    const rang = (debut) => {
      const trouves = melee.map((l, i) => [l, i]).filter(([l]) => l.texte.startsWith(debut));
      assert.equal(trouves.length, 1, `« ${debut} » attendu une fois\n${melee.map((l) => `${l.x.toFixed(1)} ${l.texte}`).join('\n')}`);
      return trouves[0][1];
    };
    const ligneAvecCas = rang('TEST Retrait ligne avec cas');
    const ligneSansCas = rang('TEST Retrait ligne sans cas');
    assert.deepEqual(melee.slice(ligneAvecCas + 1, ligneSansCas).map((l) => l.texte), replierTexte(M80, 78), `deux lignes de mention, repliée à 78\n${melee.map((l) => l.texte).join('\n')}`);
    const decalage = 2 * CHASSE_COURIER * CORPS_MENTION;
    for (const mention of melee.slice(ligneAvecCas + 1, ligneSansCas)) {
      assert.equal(mention.corps, CORPS_MENTION, 'corps 8 inchangé');
      assert.ok(Math.abs(mention.x - melee[ligneAvecCas].x - decalage) < 0.2, `décalage de deux caractères : ${(mention.x - melee[ligneAvecCas].x).toFixed(2)} points au lieu de ${decalage}`);
    }

    const sousTotal = await lignesDuPdf(await rendreDocumentFacturePdf(pieceEmise([
      { designation: 'TEST Sous-total ligne A', tauxTva: 0, totalHt: 100, totalTtc: 100, tvaMention: M80 },
      { designation: 'TEST Sous-total ligne B', tauxTva: 0, totalHt: 80, totalTtc: 80, tvaMention: M80 },
    ])));
    const textes = sousTotal.map((l) => l.texte);
    const tva0 = textes.indexOf('TVA 0 % sur 180,00 € : 0,00 €');
    assert.ok(tva0 > 0, `ligne « TVA 0 % sur … »\n${textes.join('\n')}`);
    assert.equal(textes[tva0 + 1], M80, `mention du sous-total sur une seule ligne, repliée à 80\n${textes.join('\n')}`);
    assert.ok(textes[tva0 + 2].startsWith('TVA totale'), `rien d’autre sous « TVA 0 % sur … »\n${textes.join('\n')}`);
    assert.equal(textes.filter((t) => t.includes('TEST Autoliquidation')).length, 1, 'aucune mention sous les lignes');
  });
});

// Correctif FE-2b Q2 A (cadrage v2 du 13-12-2026, § 5) : le test de placement qui émettait une facture mêlée (option B
// appliquée sans réponse) passe par la fonction pure placementMentionTvaZero, que le rendu appelle (pdf.ts) ; l'API refuse
// désormais d'en créer une (test à base, plus bas). Placement M-7 : la mention s'imprime une fois sous « TVA 0 % sur … » quand
// toutes les lignes à 0 % portent la même mention ; sinon (pièce mêlée émise avant le correctif), sous chaque ligne à 0 % qui
// la porte, rien sous le sous-total ; rien sans mention ni sans ligne à 0 %. Lectures écartées : la mention imprimée sous le
// sous-total dès qu'une ligne la porte (une ligne à 0 % sans cas l'en priverait à tort) ; la mention sous chaque ligne même
// quand toutes la portent ; une mention posée sous une ligne à 20 % ; un taux en texte (« 0.00 ») non lu comme 0 %.
describe('FE-2b-2 et correctif FE-2b Q2 A : placement de la mention (placementMentionTvaZero), sans base (M-7)', () => {
  test('placement : une fois sous « TVA 0 % sur … » si toutes les lignes à 0 % la portent ; sous chaque ligne qui la porte pour une pièce mêlée émise avant le correctif ; rien sans mention', async () => {
    const { placementMentionTvaZero } = await import('../dist/src/domaines/factures/lignesTva.js');
    const M = 'TEST Autoliquidation : mention du placement';
    assert.deepEqual(placementMentionTvaZero([{ tauxTva: 0, tvaMention: M }, { tauxTva: '0.00', tvaMention: M }, { tauxTva: 20, tvaMention: null }]), { sousTotal: M, parLigne: [null, null, null] }, 'toutes les lignes à 0 % au même cas');
    // Lignes 1 et 3 au cas, ligne 2 à 0 % sans cas, ligne 4 à 20 % (l'ancien test « mêlée » émis sous l'option B).
    assert.deepEqual(placementMentionTvaZero([{ tauxTva: 0, tvaMention: M }, { tauxTva: 0, tvaMention: null }, { tauxTva: '0.00', tvaMention: M }, { tauxTva: 20, tvaMention: null }]), { sousTotal: null, parLigne: [M, null, M, null] }, 'pièce mêlée émise avant le correctif');
    assert.deepEqual(placementMentionTvaZero([{ tauxTva: 0, tvaMention: null }, { tauxTva: 0, tvaMention: M }]), { sousTotal: null, parLigne: [null, M] }, 'pièce mêlée, ligne sans cas d’abord');
    assert.deepEqual(placementMentionTvaZero([{ tauxTva: 0, tvaMention: null }, { tauxTva: 20 }]), { sousTotal: null, parLigne: [null, null] }, 'aucune ligne à 0 % avec cas');
    assert.deepEqual(placementMentionTvaZero([{ tauxTva: 20, tvaMention: null }, { tauxTva: 10, tvaMention: null }]), { sousTotal: null, parLigne: [null, null] }, 'aucune ligne à 0 %');
  });

  // Avoir partiel d'une facture mêlée émise avant le correctif (le cas que réservait NC-1/3, § 2.7) : l'ancien test émettait l'origine
  // mêlée sous l'option B ; il passe par lignesAvoirAvecCopies (fonction compilée qu'appelle la route), transaction réduite à
  // `correspondanceUnite.findMany`, puis par le rendu direct de l'avoir (cadrage du correctif, § 5). L'avoir ne reprend aucun
  // cas ni aucune copie, et son PDF n'imprime aucune mention ; témoin : la même origine au même cas sur toutes ses lignes à
  // 0 % donne un avoir qui imprime la mention copiée sous « TVA 0 % sur … ». Écarte un cas repris d'une facture mêlée.
  test('avoir partiel d’une facture mêlée émise avant le correctif : aucun cas repris, aucune mention imprimée ; témoin, origine au même cas : mention copiée imprimée (NC-1/3)', async () => {
    const { lignesAvoirAvecCopies } = await import('../dist/src/domaines/factures/lignesTva.js');
    const { rendreDocumentFacturePdf } = await import('../dist/src/domaines/factures/pdf.js');
    const { Prisma } = await import('@prisma/client');
    const mention = 'TEST Autoliquidation : mention de l’origine mêlée';
    const avecCas = { casTvaZeroId: 'TEST-CAS-ORIGINE', tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE', tvaMotifTexte: 'TEST motif de l’origine', tvaMention: mention };
    const sansCas = { casTvaZeroId: null, tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null, tvaMention: null };
    const tx = { correspondanceUnite: { findMany: async () => [] } };
    const jour = new Date('2026-12-13T00:00:00.000Z');
    const avoirDe = async (origine) => {
      const [ligneAvoir] = await lignesAvoirAvecCopies(tx, [{ designation: 'TEST Avoir partiel mêlée', quantite: 1, prixUnitaireHt: 50, tauxTva: 0, totalHt: 50, totalTtc: 50, unite: null }], origine);
      const octets = await rendreDocumentFacturePdf({
        type: 'AVOIR', statut: 'EMISE', numero: 'TEST-A-Q2A-0001', dateEmission: jour, dateEcheance: jour, factureOrigine: { numero: 'TEST-F-Q2A-0001', dateEmission: jour },
        identiteEmetteur: null, mentionsLegalesVersion: { version: 1, mentions: 'TEST mentions Q2 A', cgv: 'TEST CGV Q2 A', penalites: 'TEST pénalités Q2 A', escompte: null },
        clientRaisonSociale: 'TEST Client Q2 A', clientAdresse: '1 rue du Mélange\n14000 Caen',
        lignes: [{ echeanceFacturee: null, casTvaZero: null, uniteCode: null, ...sansCas, ...ligneAvoir }],
        ventilationTva: [{ tauxTva: 0, totalHt: 50, totalTva: 0, totalTtc: 50 }], totalHt: 50, totalTva: 0, totalTtc: 50,
      });
      return { ligneAvoir, texte: normal(await texteDuPdf(octets)) };
    };
    const D = (taux) => new Prisma.Decimal(taux);
    const melee = await avoirDe([{ tauxTva: D('0'), ...avecCas }, { tauxTva: D('0'), ...sansCas }]);
    assert.deepEqual([melee.ligneAvoir.casTvaZeroId ?? null, melee.ligneAvoir.tvaMention ?? null], [null, null], 'aucun cas repris d’une origine mêlée');
    assert.ok(melee.texte.includes('TVA 0 % sur 50,00 € : 0,00 €') && !melee.texte.includes(MENTION_ESSAI), `avoir partiel d’une facture mêlée : aucune mention\n${melee.texte}`);
    const temoin = await avoirDe([{ tauxTva: D('0'), ...avecCas }, { tauxTva: D('0'), ...avecCas }]);
    assert.deepEqual([temoin.ligneAvoir.casTvaZeroId, temoin.ligneAvoir.tvaMention], ['TEST-CAS-ORIGINE', mention], 'témoin : cas repris');
    dansLOrdre(temoin.texte, ['TVA 0 % sur 50,00 € : 0,00 €', normal(mention), 'TVA totale : 0,00 €'], 'témoin : avoir d’une origine au même cas');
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
    // la ligne du taux suivant et la TVA totale. Depuis le lot « PDF des factures et des avoirs » (FE-2b Q3 A), l'unité (texte
    // de la société) s'imprime après la quantité, son code jamais. L'unité d'essai, plus longue que la colonne « Qté » (12),
    // déborde comme sur le devis (une espace avant la cellule ; choix par défaut, à confirmer).
    test('facture X1 : mention imprimée une fois sous « TVA 0 % sur 1 200,00 € : 0,00 € », unité imprimée après la quantité, sans son code (C11, Q3 A)', async () => {
      const s = b.suffixe();
      const f = await o.brouillon([L(`TEST X1 main d’œuvre ${s}`, '3', '45.00', '20', { unite: uniteEssai }), L(`TEST X1 forfait ${s}`, '1', '1200.00', '0', { unite: uniteEssai, casTvaZeroId: cas.id })]);
      await b.emise(f.id);
      const texte = await pdf(f.id);
      dansLOrdre(texte, ['Total HT : 1 335,00 €', 'TVA 0 % sur 1 200,00 € : 0,00 €', normal(cas.tvaMention), 'TVA 20 % sur 135,00 € : 27,00 €', 'TVA totale : 27,00 €', 'Total TTC : 1 362,00 €'], 'X1');
      for (const attendu of [`3 ${uniteEssai} 45,00 € 20 % 135,00 €`, `1 ${uniteEssai} 1 200,00 € 0 % 1 200,00 €`]) assert.ok(texte.includes(attendu), `« ${attendu} » : unité après la quantité (Q3 A)\n${texte}`);
      assert.ok(!/\bHUR\b/.test(texte), `code d’unité imprimé\n${texte}`);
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

    // C11 et correctif FE-2b Q2 A (cadrage v2, § 5 ; ce test émettait, sous l'option B appliquée sans réponse, une facture
    // mêlée dont la mention s'imprimait sous chaque ligne qui la portait : ce placement est éprouvé sans base, plus haut). Lignes
    // à 0 % avec et sans cas : la création est refusée (400, message exact, rien d'écrit) ; aucune pièce mêlée ne s'émet, donc
    // aucune ne s'imprime. Les mêmes lignes, le cas posé sur chaque ligne à 0 % : la mention, longue (plus de 160 caractères),
    // s'imprime en entier une seule fois, sous « TVA 0 % sur … », et sous aucune ligne. Écarte : le mélange encore admis
    // (option B) ; une mention longue tronquée ; une mention imprimée sous chaque ligne quand toutes la portent.
    test('lignes à 0 % mêlées avec et sans cas : création refusée (400, message exact) ; le cas posé sur chaque ligne à 0 %, la mention longue s’imprime entière une fois, sous « TVA 0 % sur … » (C11, FE-2b Q2 A)', async () => {
      const s = b.suffixe();
      const long = await o.creerCas('AE', { tvaMention: `TEST Autoliquidation longue ${s} : ${Array.from({ length: 30 }, (_, i) => `segment${i + 1}`).join(' ')}` });
      assert.ok(long.tvaMention.length > 160, 'mention repliée sur plusieurs lignes');
      const lignes = (sansCasPourLigne2) => [
        L(`TEST Mêlée-1 ${s}`, '1', '100.00', '0', { casTvaZeroId: long.id }), L(`TEST Mêlée-2 ${s}`, '1', '80.00', '0', sansCasPourLigne2 ? {} : { casTvaZeroId: long.id }),
        L(`TEST Mêlée-3 ${s}`, '1', '20.00', '0', { casTvaZeroId: long.id }), L(`TEST Mêlée-4 ${s}`, '1', '10.00', '20'),
      ];
      await b.refuse(() => o.creerBrouillon(lignes(true)), 400, MESSAGES.melangeCas, 'facture mêlée');
      const f = await o.brouillon(lignes(false));
      await b.emise(f.id);
      const texte = await pdf(f.id);
      const mention = normal(long.tvaMention);
      assert.equal(occurrences(texte, mention), 1, `mention entière, une fois\n${texte}`);
      const p = (m) => position(texte, m, 'toutes au cas');
      const [l1, l2, l3, l4, tva0, tva20, totale] = [`TEST Mêlée-1 ${s}`, `TEST Mêlée-2 ${s}`, `TEST Mêlée-3 ${s}`, `TEST Mêlée-4 ${s}`, 'TVA 0 % sur 200,00 € : 0,00 €', 'TVA 20 % sur 10,00 € : 2,00 €', 'TVA totale : 2,00 €'].map(p);
      const entre = (debut, fin) => occurrences(texte.slice(debut, fin), mention);
      assert.deepEqual([entre(l1, l2), entre(l2, l3), entre(l3, l4), entre(l4, tva0), entre(tva0, tva20), entre(tva20, totale)], [0, 0, 0, 0, 1, 0], `placement\n${texte}`);
    });

    // C11 et NC-1/2 : une pièce sans ligne à 0 % n'imprime aucune mention. FE-2d-1 (cadrage v2, § 2.1) : une pièce dont aucune
    // ligne à 0 % ne porte de cas, qui s'émettait sans mention avant ce lot (condition NC-1/2 non remplie), ne s'émet plus :
    // refus 409 au message exact, sans écriture, et son PDF reste refusé comme celui de tout brouillon (409). Le placement
    // d'une telle pièce, émise avant le lot, reste éprouvé sans base (placementMentionTvaZero, plus haut).
    test('aucune ligne à 0 % avec cas : émission refusée sans cas (409), PDF d’un brouillon refusé ; pièce sans ligne à 0 % : aucune mention (C11, FE-2d-1)', async () => {
      const s = b.suffixe();
      const sansCas = await o.brouillon([L(`TEST Sans cas ${s}`, '1', '80.00', '0', { unite: uniteEssai }), L(`TEST Sans cas 20 ${s}`, '1', '10.00', '20')]);
      const sansZero = await o.brouillon([L(`TEST Sans zéro ${s}`, '1', '10.00', '20')]);
      await b.refuse(() => b.emettre(sansCas.id), 409, MESSAGES.sansCas, 'ligne à 0 % sans cas');
      assert.equal((await b.facture(sansCas.id)).statut, 'BROUILLON');
      await b.sansEcriture(() => b.appeler('get', ROUTES.pdf(sansCas.id)), 409, 'PDF d’un brouillon refusé');
      await b.emise(sansZero.id);
      const texte = await pdf(sansZero.id);
      assert.ok(!texte.includes(MENTION_ESSAI) && !texte.includes('Autoliquidation'), `aucune mention\n${texte}`);
      dansLOrdre(texte, ['TVA 20 % sur 10,00 € : 2,00 €', 'TVA totale : 2,00 €'], 'sans ligne à 0 %');
      assert.ok(!texte.includes('TVA 0 %'), `aucune ligne de TVA à 0 %\n${texte}`);
    });

    // C11 et NC-1/3 : l'avoir total recopie la mention ; l'avoir partiel d'une facture dont toutes les lignes à 0 % portent le
    // cas la reprend et l'imprime sous « TVA 0 % sur … » ; un avoir partiel à 20 % seul n'en imprime aucune. L'avoir partiel
    // d'une facture mêlée (le cas que réservait NC-1/3, § 2.7), dont l'origine ne s'émet plus depuis le correctif FE-2b Q2 A, est
    // éprouvé sans base, plus haut (lignesAvoirAvecCopies et rendu direct ; cadrage du correctif, § 5).
    test('avoirs : l’avoir total et l’avoir partiel impriment la mention copiée ; un avoir partiel à 20 % seul, aucune (C11, NC-1/3)', async () => {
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
      // L'avoir partiel imprime l'unité de sa ligne après la quantité (FE-2b Q3 A), jamais son code.
      assert.ok(textePartiel.includes(`1 ${uniteEssai} 200,00 € 0 % 200,00 €`), `unité après la quantité sur l’avoir partiel (Q3 A)\n${textePartiel}`);
      assert.ok(!/\bHUR\b/.test(textePartiel), 'code d’unité non imprimé sur l’avoir partiel');
      const partiel20 = await b.ok(o.avoirPartiel(origine.id, [L(`TEST Avoir partiel 20 ${s}`, '1', '10.00', '20')]), 201);
      assert.ok(!(await pdf(partiel20.id)).includes(MENTION_ESSAI), 'avoir partiel sans ligne à 0 % : aucune mention');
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
