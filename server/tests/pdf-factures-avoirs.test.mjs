// Lot « PDF des factures et des avoirs » (cadrage v1 du 14-12-2026, main 29e97c1 ; contrôle de cohérence du cadrage, mode 1 :
// B1, B2, N4, N5, N10, N11). Tests HTTP contre PostgreSQL et tests des fonctions pures du rendu.
//
// Sources appliquées (cadrage, § 1) :
//  - FE-2b Q3 A (réponse de Nelson du 13-12-2026) : l'unité copiée de la ligne s'imprime après la quantité ; son code (UN/ECE)
//    jamais. Colonnes alignées sur le PDF du devis : [33, 12, 16, 8, 16], désignation repliée à 31 ; une unité longue déborde
//    comme sur le devis (une espace avant la cellule ; choix par défaut, à confirmer) ;
//  - #818 : quantité et taux au format français (« 1,5 », « 5,5 % »), sur la ligne, dans la ventilation et dans le bloc des
//    totaux après réduction. Commit fcc70f3, en attente d'une réponse de Nelson (passation, section 3) : ses tests et assertions
//    portent « #818 » dans leur titre ou leur message, et l'écriture du taux à décimale du bloc passe par TAUX_55, plus bas ;
//  - RC-10, réponse « a » de Nelson du 13-12-2026 : l'avoir imprime « Émis le <date> » seul ; la facture garde « Émise le
//    <date> · Échéance : <date> » ; la date d'échéance de l'avoir reste en base ;
//  - QN-2, réponse « option 1 » de Nelson du 13-12-2026 (avis de l'expert-comptable sur #829) : en-tête « PU HT net » quand une
//    ligne de la pièce porte une copie d'échéance remisée, sinon « PU HT » (en-tête conditionnel : choix par défaut, à confirmer) ;
//    l'avoir d'une facture d'échéance remisée garde « PU HT » (hors périmètre, cadrage § 4 : question à l'expert, sans code) ;
//  - AVO-1 avec RC-11 (réponse de Nelson du 13-12-2026 : « les calculer comme difference des mintant figés » ; avis de
//    l'expert-comptable sur #824, commentaire 7644875654, exemples E1 à E5) : sur le PDF d'un avoir, après ses totaux, le bloc
//    « Total hors taxes et TVA dus après application de la réduction » (mots du § 260 du BOI-TVA-DECLA-30-20-20-20), par taux de
//    la facture d'origine (même à 0,00 €), facture moins les avoirs émis jusqu'à l'avoir imprimé compris, dans l'ordre d'émission
//    (instant d'émission, puis identifiant ; la date de l'avoir seulement sans instant : audit des montants de #904, R1), en
//    centimes entiers. Libellés distincts de ceux des totaux de la pièce (N4 du
//    contrôle) : « Taux τ % : X € HT, TVA Y € » et « Total après réduction : X € HT, TVA Y € » (choix d'affichage du code, à
//    confirmer ; le cadrage v1, § 2.5, écrivait la forme des totaux, que N4 écarte) ; la mention d'un cas de TVA à 0 % n'y est pas
//    répétée ;
//  - RI-1 et RI-2 (réserves de l'avis de l'expert-comptable sur #888 ; exception à Q12 A posée à Nelson, B1 du contrôle) :
//    « SIREN du client : … » et « Numéro de TVA intracommunautaire du client : … » sous l'adresse du client, « Catégorie
//    d’opération : … » en toutes lettres en tête du bloc des mentions, depuis les seules copies figées (un avoir les recopie de sa
//    facture d'origine). Commit 6e1930b, en attente de la réponse de Nelson : ses tests portent « RI-1 / RI-2 » dans leur titre ;
//  - § 3 du cadrage (question posée à Nelson, B2 du contrôle) : le nouveau rendu vaut pour toute réimpression ; aucun montant,
//    aucune copie ni aucune mention figée ne change (invariance, N11 du contrôle : montants relus en base, écrits en dur, et
//    chaque lecture d'un PDF prouvée sans écriture par l'empreinte de toute la base).
//
// Montants (pour l'auditeur-montants : un test manquant qui touche un montant est une remarque C). Chaque attendu est écrit en
// dur ; les lectures qu'il écarte sont écrites à côté. Les exemples E1 à E5 sont ceux de l'avis sur #824 (§ 3, tableau) :
//  - E1 : facture 1 000,00 / 200,00, avoir 333,33 / 66,67 → 666,67 / 133,33 (écarte l'avoir seul, 333,33 / 66,67 ; la facture
//    seule, 1 000,00 / 200,00 ; un reste TTC, 800,00) ;
//  - E2 : facture 100,03 / 20,01, avoir 50,01 / 10,00 → 50,02 / 10,01 (écarte le recalcul de la TVA sur le HT restant :
//    50,02 × 20 % = 10,004 → 10,00) ;
//  - E3 (5,5 %) : facture 10,10 / 0,56 ; avoir 1 de 0,10 / 0,01 (0,0055 arrondi au-dessus) → 10,00 / 0,55 ; avoir 2 de 5,00 / 0,27
//    (différence des arrondis cumulés 0,28 − 0,01) → 5,00 / 0,28 (écarte la TVA de l'avoir 2 recalculée seule, 0,275 → 0,28, qui
//    donnerait 0,27 ; la troncature du recalcul sur le reste, 0,27) ; la réimpression de l'avoir 1 après l'avoir 2 reste
//    10,00 / 0,55 (écarte l'état après tous les avoirs, 5,00 / 0,28) ;
//  - E4 (trois taux) : facture 20 % 291,00 / 58,20, 10 % 74,35 / 7,44, 5,5 % 3,00 / 0,17 ; avoir 1 : 10 % 0,05 / 0,01, 5,5 %
//    1,00 / 0,06 → 5,5 % 2,00 / 0,11, 10 % 74,30 / 7,43, 20 % 291,00 / 58,20, total 367,30 / 65,74 (écarte l'omission du taux
//    absent de l'avoir, 20 %) ; avoir 2 : 20 % 100,00 / 20,00, 10 % 74,30 / 7,43 → 5,5 % 2,00 / 0,11, 10 % 0,00 / 0,00, 20 %
//    191,00 / 38,20, total 193,00 / 38,31 (écarte l'omission du taux ramené à 0,00 €) ;
//  - E5 : avoir total d'une facture à deux taux (20 % 1 000,00 / 200,00 ; 10 % 50,00 / 5,00 ; 1 050,00 / 205,00) → tous les taux
//    à 0,00 € (écarte les montants de la facture, et un bloc tu).
//
// Fichier propre au lot, avec sa base jetable (banc de aides/facture-echeance.mjs, copiée du modèle migré). Sans
// TEST_DATABASE_URL, la partie HTTP s'annonce ignorée : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import test, { before, describe } from 'node:test';
import { PDFParse } from 'pdf-parse';
import { ADMINISTRATION, AUTRES_TYPES, REFUS, ROUTES, banc, fr } from './aides/facture-echeance.mjs';
import { outilsFe2b, ligneSaisie, normal } from './aides/lignes-tva-zero.mjs';
import { outilsFe2c } from './aides/en-tete-facture.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot « PDF des factures et des avoirs » : unité, PU HT net, avoir sans échéance, totaux après réduction (AVO-1), identité du client (RI-1 / RI-2), format français (#818)';
const TITRE_BLOC = 'Total hors taxes et TVA dus après application de la réduction';
// #818 : écriture du taux à décimale sur le PDF (« 5,5 % », et non « 5.5 % »). Si le commit fcc70f3 est retiré, cette seule
// constante redevient « 5.5 % » pour les tests de montants E3 et E4.
const TAUX_55 = '5,5 %';
// Espaces d'Intl (fine insécable des milliers) ramenées à une espace ordinaire, comme dans le texte lu d'un PDF.
const espaces = (texte) => String(texte).replace(/\s/g, ' ');
const decaler = (jourIso, jours) => new Date(Date.parse(`${jourIso}T00:00:00.000Z`) + jours * 86_400_000).toISOString().slice(0, 10);
const occurrences = (lignes, predicat) => lignes.filter(predicat).length;

// Texte d'un PDF en lignes (blancs regroupés, séparateurs de page retirés), et aplati.
async function lirePdf(octets) {
  const lecteur = new PDFParse({ data: new Uint8Array(octets) });
  try {
    const { text } = await lecteur.getText();
    const lignes = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && !/^-- \d+ of \d+ --$/.test(l));
    return { lignes, texte: lignes.join('\n'), plat: ` ${lignes.join(' ')} ` };
  } finally { await lecteur.destroy(); }
}
// Lignes du tableau telles que PDFKit les écrit dans le flux (opérateurs TJ), en latin1 : les blancs de chaque colonne y sont
// gardés, que l'extraction du texte écrase (modèle : test des colonnes de api.test.mjs).
function lignesDuFlux(octets) {
  const brut = octets.toString('latin1');
  const lignes = [];
  for (const flux of brut.matchAll(/stream\r?\n/g)) {
    const debut = flux.index + flux[0].length;
    let contenu;
    try { contenu = inflateSync(octets.subarray(debut, brut.indexOf('endstream', debut))).toString('latin1'); } catch { continue; }
    for (const [, morceaux] of contenu.matchAll(/\[([^\]]*)\] TJ/g)) lignes.push([...morceaux.matchAll(/<([0-9a-f]*)>/g)].map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1')).join(''));
  }
  return lignes;
}
// Bloc des totaux après réduction : la ligne qui précède le titre, et les lignes du bloc (« Taux … », « Total après réduction »).
function blocApresReduction(pdf, quoi) {
  assert.equal(occurrences(pdf.lignes, (l) => l === TITRE_BLOC), 1, `${quoi} : titre du bloc attendu une fois\n${pdf.texte}`);
  const rang = pdf.lignes.indexOf(TITRE_BLOC);
  const bloc = [];
  for (let k = rang + 1; k < pdf.lignes.length && /^(Taux |Total après réduction : )/u.test(pdf.lignes[k]); k += 1) bloc.push(pdf.lignes[k]);
  return { precedente: pdf.lignes[rang - 1], bloc };
}
// Ligne du tableau qui commence par la désignation donnée, exigée une fois.
function ligneDe(pdf, designation, quoi) {
  const trouvees = pdf.lignes.filter((l) => l.startsWith(`${designation} `));
  assert.equal(trouvees.length, 1, `${quoi} : une ligne « ${designation} … » attendue\n${pdf.texte}`);
  return trouvees[0];
}

// ---------------------------------------------------------------------------------------------------------------------
// Fonctions pures du rendu, sans base (code compilé de server/dist)
// ---------------------------------------------------------------------------------------------------------------------
describe('Lot « PDF des factures et des avoirs » : fonctions pures (sans base)', () => {
  // AVO-1, RC-11 (cadrage § 2.5) : totauxApresReduction rend null si l'avoir imprimé manque à la liste lue (aucun bloc plutôt
  // qu'un reste faux) ; sinon, par taux de la facture d'origine (taux croissant), facture moins les avoirs retenus. Ordre
  // d'émission (audit des montants de #904, R1) : instant d'émission, puis identifiant ; la date de l'avoir (minuit UTC) pour un
  // avoir sans instant. Pour l'avoir A (id « b », 10-12, 10 h) sont retenus : C (instant plus tôt), E (même instant,
  // identifiant « a0 » < « b »), F (sans instant : sa date, 10-12 à minuit), et A ; ni B (daté du 09-12, mais émis plus tard, à
  // 12 h : état d'un changement de fuseau), ni D (même instant, « d » > « b »). HT retenu 10,00 + 0,10 + 5,00 + 0,03 = 15,13 →
  // reste 84,87 ; TVA 2,00 + 0,02 + 1,00 + 0,01 = 3,03 → reste 16,97. Lectures écartées : la date d'abord, comme le bloc
  // « Règlements et avoirs » (B retenu : 83,87), l'identifiant seul (B, E, A : 84,00), un avoir sans instant rangé le dernier
  // (F exclu : 84,90), tous les avoirs (83,86), sans l'avoir imprimé (94,87), l'avoir seul (90,00).
  test('totaux après réduction : null sans l’avoir imprimé ; ordre d’émission (instant, identifiant ; la date sans instant) ; centimes exacts (AVO-1, RC-11)', async () => {
    const { totauxApresReduction } = await import('../dist/src/domaines/factures/apresReduction.js');
    const origine = { lignes: [], ventilationTva: [{ tauxTva: 20, totalHt: 100, totalTva: 20, totalTtc: 120 }] };
    const avoir = (id, date, instant, ht, tva) => ({ id, dateEmission: new Date(`${date}T00:00:00.000Z`), emisLe: instant ? new Date(instant) : null, lignes: [], ventilationTva: [{ tauxTva: 20, totalHt: ht, totalTva: tva, totalTtc: ht + tva }] });
    const avoirs = [
      avoir('b', '2026-12-10', '2026-12-10T10:00:00.000Z', 10, 2), // A, imprimé
      avoir('a', '2026-12-09', '2026-12-10T12:00:00.000Z', 1, 0.2), // B
      avoir('c', '2026-12-10', '2026-12-10T09:00:00.000Z', 0.1, 0.02), // C
      avoir('d', '2026-12-10', '2026-12-10T10:00:00.000Z', 0.01, 0), // D, après A
      avoir('a0', '2026-12-10', '2026-12-10T10:00:00.000Z', 5, 1), // E
      avoir('z', '2026-12-10', null, 0.03, 0.01), // F
    ];
    assert.equal(totauxApresReduction(origine, avoirs, 'absent'), null, 'avoir imprimé absent de la liste : null');
    assert.equal(totauxApresReduction(origine, [], 'b'), null, 'liste vide : null');
    assert.deepEqual(totauxApresReduction(origine, avoirs, 'b'), { parTaux: [{ tauxTva: 20, totalHtCentimes: 8487n, totalTvaCentimes: 1697n }], totalHtCentimes: 8487n, totalTvaCentimes: 1697n });
    // B, daté du 09-12 mais émis le dernier (12 h) : tous les avoirs le précèdent (et non lui seul, 99,00 / 19,80, ordre par date).
    assert.deepEqual(totauxApresReduction(origine, avoirs, 'a'), { parTaux: [{ tauxTva: 20, totalHtCentimes: 8386n, totalTvaCentimes: 1677n }], totalHtCentimes: 8386n, totalTvaCentimes: 1677n });
    assert.deepEqual(totauxApresReduction(origine, avoirs, 'z').parTaux, [{ tauxTva: 20, totalHtCentimes: 9997n, totalTvaCentimes: 1999n }], 'F : le premier, seul (et non après B, 98,97)');
    assert.deepEqual(totauxApresReduction(origine, avoirs, 'd').parTaux, [{ tauxTva: 20, totalHtCentimes: 8486n, totalTvaCentimes: 1697n }], 'D : après F, C, E et A, sans B');
    // L'ordre de la liste lue ne compte pas : la même liste inversée donne le même reste.
    assert.deepEqual(totauxApresReduction(origine, [...avoirs].reverse(), 'b'), totauxApresReduction(origine, avoirs, 'b'), 'liste inversée');
  });

  // Cadrage § 2.5 : montants figés lus par ventilationFacture (ventilation enregistrée, sinon repli sur les lignes) ; tous les taux
  // de la facture d'origine, triés par taux croissant, même à 0,00 € ; totaux = sommes des taux, en centimes entiers (aucun
  // flottant : 0,1 + 0,2 ne donne pas 0,30000000000000004). E2 sur le repli : facture sans ventilation enregistrée, une ligne de
  // 100,03 € à 20 % (TVA 20,006 → 20,01 sur la base cumulée) ; avoir sans ventilation, une ligne de 50,01 € (10,002 → 10,00) :
  // reste 50,02 / 10,01 (écarte 10,00, recalcul sur le reste). E4 sur les ventilations enregistrées.
  test('totaux après réduction : repli sur les lignes sans ventilation enregistrée (E2), trois taux triés dont un ramené à 0,00 € (E4)', async () => {
    const { totauxApresReduction } = await import('../dist/src/domaines/factures/apresReduction.js');
    const jour = new Date('2026-12-10T00:00:00.000Z');
    const e2 = totauxApresReduction({ lignes: [{ tauxTva: 20, totalHt: 100.03 }], ventilationTva: [] },
      [{ id: 'av', dateEmission: jour, emisLe: jour, lignes: [{ tauxTva: 20, totalHt: 50.01 }] }], 'av');
    assert.deepEqual(e2, { parTaux: [{ tauxTva: 20, totalHtCentimes: 5002n, totalTvaCentimes: 1001n }], totalHtCentimes: 5002n, totalTvaCentimes: 1001n }, 'E2 : 50,02 / 10,01, et non 10,00');
    const v = (tauxTva, totalHt, totalTva) => ({ tauxTva, totalHt, totalTva, totalTtc: Number((totalHt + totalTva).toFixed(2)) });
    const origine = { lignes: [], ventilationTva: [v(20, 291, 58.2), v(5.5, 3, 0.17), v(10, 74.35, 7.44)] };
    const a1 = { id: 'a1', dateEmission: jour, emisLe: new Date('2026-12-10T08:00:00.000Z'), lignes: [], ventilationTva: [v(10, 0.05, 0.01), v(5.5, 1, 0.06)] };
    const a2 = { id: 'a2', dateEmission: jour, emisLe: new Date('2026-12-10T09:00:00.000Z'), lignes: [], ventilationTva: [v(20, 100, 20), v(10, 74.3, 7.43)] };
    assert.deepEqual(totauxApresReduction(origine, [a2, a1], 'a1'), {
      parTaux: [{ tauxTva: 5.5, totalHtCentimes: 200n, totalTvaCentimes: 11n }, { tauxTva: 10, totalHtCentimes: 7430n, totalTvaCentimes: 743n }, { tauxTva: 20, totalHtCentimes: 29100n, totalTvaCentimes: 5820n }],
      totalHtCentimes: 36730n, totalTvaCentimes: 6574n,
    }, 'E4, avoir 1 : le taux de 20 %, absent de l’avoir, figure aux montants de la facture');
    assert.deepEqual(totauxApresReduction(origine, [a2, a1], 'a2'), {
      parTaux: [{ tauxTva: 5.5, totalHtCentimes: 200n, totalTvaCentimes: 11n }, { tauxTva: 10, totalHtCentimes: 0n, totalTvaCentimes: 0n }, { tauxTva: 20, totalHtCentimes: 19100n, totalTvaCentimes: 3820n }],
      totalHtCentimes: 19300n, totalTvaCentimes: 3831n,
    }, 'E4, avoir 2 : le taux de 10 % ramené à 0,00 € figure');
    // Centimes exacts : 0,10 + 0,20 crédités sur 0,30.
    const exact = totauxApresReduction({ lignes: [], ventilationTva: [v(20, 0.3, 0.06)] }, [
      { id: 'x', dateEmission: jour, emisLe: new Date('2026-12-10T08:00:00.000Z'), lignes: [], ventilationTva: [v(20, 0.1, 0.02)] },
      { id: 'y', dateEmission: jour, emisLe: new Date('2026-12-10T09:00:00.000Z'), lignes: [], ventilationTva: [v(20, 0.2, 0.04)] },
    ], 'y');
    assert.deepEqual([exact.totalHtCentimes, exact.totalTvaCentimes], [0n, 0n], 'avoir total en deux fois : reste nul exact');
  });

  // Libellés du bloc (choix d'affichage du code, N4 du contrôle) et titre (mots du § 260). Aucun bloc sans totaux ou sans taux.
  test('lignes du bloc : titre du § 260, « Taux τ % : X € HT, TVA Y € » par taux, « Total après réduction : X € HT, TVA Y € » ; rien sans totaux (AVO-1, N4)', async () => {
    const { lignesApresReduction, TITRE_APRES_REDUCTION } = await import('../dist/src/domaines/factures/pdf.js');
    assert.equal(TITRE_APRES_REDUCTION, TITRE_BLOC);
    assert.deepEqual(lignesApresReduction(null), []);
    assert.deepEqual(lignesApresReduction({ parTaux: [], totalHtCentimes: 0n, totalTvaCentimes: 0n }), []);
    const lignes = lignesApresReduction({
      parTaux: [{ tauxTva: 10, totalHtCentimes: 0n, totalTvaCentimes: 0n }, { tauxTva: 20, totalHtCentimes: 123456789n, totalTvaCentimes: 24691358n }],
      totalHtCentimes: 123456789n, totalTvaCentimes: 24691358n,
    });
    assert.deepEqual(lignes.map(espaces), [
      'Taux 10 % : 0,00 € HT, TVA 0,00 €',
      'Taux 20 % : 1 234 567,89 € HT, TVA 246 913,58 €',
      'Total après réduction : 1 234 567,89 € HT, TVA 246 913,58 €',
    ]);
    // Libellés distincts des totaux de la pièce (N4) : ni « Total HT : », ni « TVA … sur … : », ni « TVA totale : ».
    for (const ligne of lignes) assert.doesNotMatch(ligne, /^Total HT :|^TVA .* sur .* :|^TVA totale :/u, ligne);
  });

  // #818 : taux à décimale dans le bloc, au format français.
  test('#818 : taux à décimale du bloc au format français (« Taux 5,5 % », et non « Taux 5.5 % »)', async () => {
    const { lignesApresReduction } = await import('../dist/src/domaines/factures/pdf.js');
    assert.deepEqual(lignesApresReduction({ parTaux: [{ tauxTva: 5.5, totalHtCentimes: 200n, totalTvaCentimes: 11n }], totalHtCentimes: 200n, totalTvaCentimes: 11n }),
      ['Taux 5,5 % : 2,00 € HT, TVA 0,11 €', 'Total après réduction : 2,00 € HT, TVA 0,11 €']);
  });

  // QN-2 option 1 (cadrage § 2.4) : « PU HT net » dès qu'une ligne porte une copie d'échéance remisée (remise > 0), sinon
  // « PU HT ». Lectures écartées : en-tête constant ; « net » pour une copie d'échéance sans remise ; « net » pour une ligne sans
  // copie d'échéance.
  test('en-tête du prix unitaire : « PU HT net » dès qu’une ligne porte une échéance remisée, « PU HT » sinon (QN-2)', async () => {
    const { enTetePrixUnitaire } = await import('../dist/src/domaines/factures/pdf.js');
    const cas = [
      [[], 'PU HT'],
      [[{ echeanceFacturee: null }], 'PU HT'],
      [[{}], 'PU HT'],
      [[{ echeanceFacturee: { remiseHt: 0 } }], 'PU HT'],
      [[{ echeanceFacturee: { remiseHt: '0.00' } }], 'PU HT'],
      [[{ echeanceFacturee: { remiseHt: 0.01 } }], 'PU HT net'],
      [[{ echeanceFacturee: null }, { echeanceFacturee: { remiseHt: 0 } }, { echeanceFacturee: { remiseHt: '27.00' } }], 'PU HT net'],
    ];
    for (const [lignes, attendu] of cas) assert.equal(enTetePrixUnitaire(lignes), attendu, JSON.stringify(lignes));
  });

  // FE-2b Q3 A : unité après la quantité, séparée par une espace ; rien de plus sans unité (quantités entières : indépendant de
  // #818). Lectures écartées : « 2h », « h 2 », « 2 null ».
  test('quantité imprimée : unité après la quantité, rien sans unité (FE-2b Q3 A)', async () => {
    const { quantiteImprimee } = await import('../dist/src/domaines/factures/lignesTva.js');
    assert.equal(quantiteImprimee({ quantite: 2, unite: 'h' }), '2 h');
    assert.equal(quantiteImprimee({ quantite: 3, unite: 'heures sur site' }), '3 heures sur site');
    assert.equal(quantiteImprimee({ quantite: 2, unite: null }), '2');
    assert.equal(quantiteImprimee({ quantite: 2 }), '2');
  });

  // #818 : quantité au format français, sans zéro inutile (exacte sur Decimal(12,3)), milliers séparés ; taux « 5,5 % ».
  test('#818 : quantité et taux au format français (« 1,5 h », « 2,5 », « 0,125 », « 1 234,5 m » ; « 5,5 % », « 20 % », « 0 % »)', async () => {
    const { quantiteImprimee, tauxImprime } = await import('../dist/src/domaines/factures/lignesTva.js');
    assert.equal(quantiteImprimee({ quantite: 1.5, unite: 'h' }), '1,5 h');
    assert.equal(quantiteImprimee({ quantite: '2.500', unite: null }), '2,5', 'zéros inutiles retirés');
    assert.equal(quantiteImprimee({ quantite: 0.125 }), '0,125');
    assert.equal(espaces(quantiteImprimee({ quantite: '1234.500', unite: 'm' })), '1 234,5 m');
    assert.equal(tauxImprime(5.5), '5,5 %');
    assert.equal(tauxImprime('20.00'), '20 %');
    assert.equal(tauxImprime(0), '0 %');
    assert.equal(tauxImprime('2.1'), '2,1 %');
  });

  // RI-1 / RI-2 (cadrage § 2.6 et § 2.7) : lignes imprimées depuis les copies seules ; libellés de la catégorie de factures/enTete.ts.
  test('RI-1 / RI-2 : SIREN et TVA du client imprimés si copiés, chacun sa ligne ; catégorie en toutes lettres si copiée ; rien sinon', async () => {
    const { identiteClientImprimee, categorieImprimee } = await import('../dist/src/domaines/factures/enTete.js');
    assert.deepEqual(identiteClientImprimee({ clientSiren: '123456789', clientTvaIntra: 'FR12123456789' }), ['SIREN du client : 123456789', 'Numéro de TVA intracommunautaire du client : FR12123456789']);
    assert.deepEqual(identiteClientImprimee({ clientSiren: '123456789', clientTvaIntra: null }), ['SIREN du client : 123456789']);
    assert.deepEqual(identiteClientImprimee({ clientSiren: null, clientTvaIntra: 'BE0123456789' }), ['Numéro de TVA intracommunautaire du client : BE0123456789']);
    assert.deepEqual(identiteClientImprimee({ clientSiren: null, clientTvaIntra: null }), []);
    assert.deepEqual(identiteClientImprimee({}), []);
    assert.deepEqual(categorieImprimee({ categorieOperation: 'B' }), ['Catégorie d’opération : Livraison de biens']);
    assert.deepEqual(categorieImprimee({ categorieOperation: 'S' }), ['Catégorie d’opération : Prestation de services']);
    assert.deepEqual(categorieImprimee({ categorieOperation: 'M' }), ['Catégorie d’opération : Livraison de biens et prestation de services']);
    assert.deepEqual(categorieImprimee({ categorieOperation: null }), []);
    assert.deepEqual(categorieImprimee({}), []);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Requêtes HTTP réelles contre PostgreSQL
// ---------------------------------------------------------------------------------------------------------------------
if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('pdfav');
    const fe2b = outilsFe2b(b);
    const fe2c = outilsFe2c(b);
    const ABO = (periodicite, tauxRemise = null) => ({ type: 'ABONNEMENT', periodiciteFacturationMois: periodicite, terme: 'A_ECHOIR', tauxRemise });
    const MAINT = (periodicite) => ({ type: 'MAINTENANCE', periodiciteFacturationMois: periodicite, terme: 'A_ECHOIR', tauxRemise: null });

    // --- Aides propres au fichier ---
    // PDF d'une pièce lu sans écriture (empreinte de toute la base inchangée : la réimpression ne modifie aucune ligne, N11).
    const pdf = async (id, quoi, auth = b.par('SA')) => {
      const octets = await b.sansEcriture(() => b.appeler('get', ROUTES.pdf(id), undefined, auth), 200, `PDF ${quoi}`);
      return { ...(await lirePdf(octets)), octets };
    };
    // Refus de lecture du PDF : statut et corps JSON exacts, rien d'écrit.
    const pdfRefuse = async (id, auth, statut, message, quoi) => {
      const avant = await b.empreinte();
      const res = await b.appeler('get', ROUTES.pdf(id), undefined, auth);
      assert.equal(res.status, statut, `${quoi} : ${res.status}`);
      assert.deepEqual(JSON.parse(Buffer.from(res.body).toString('utf8')), { error: message }, `${quoi} : refus exact`);
      assert.deepEqual(tablesChangees(avant, await b.empreinte()), [], `${quoi} : rien ne doit être écrit`);
    };
    const L = (designation, quantite, prixUnitaireHt, tauxTva, extra = {}) => ({ designation, nature: 'PRESTATION', quantite, prixUnitaireHt, tauxTva, ...extra });
    // Facture hors affaire datée du jour de la société, échéance à J+30 (deux dates distinctes sur le PDF).
    const brouillon = async (lignes, { client = b.client, auth = b.par('SA') } = {}) => b.ok(b.appeler('post', '/factures', {
      clientId: client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: `TEST PDF factures et avoirs ${b.suffixe()}`, dateEmission: fr(b.jour), dateEcheance: fr(decaler(b.jour, 30)), lignes,
    }, auth), 201);
    const emise = async (lignes, options = {}) => {
      const f = await brouillon(lignes, options);
      return b.emise(f.id, options.auth ?? b.par('SA'));
    };
    const avoirPartiel = (factureId, lignes, auth = b.par('SA')) => b.ok(b.avoirPartiel(factureId, lignes, auth), 201);
    // Montants enregistrés d'une pièce (numeric::text, aucun flottant) : totaux, puis ventilation par taux croissant (b.ventilation
    // trie sur le taux rendu en texte, où « 20.00 » précède « 5.50 » : l'ordre est refait ici sur la valeur).
    const montants = async (id) => {
      const f = await b.facture(id);
      const ventilation = (await b.ventilation(id)).sort((x, y) => Number(x.tauxTva) - Number(y.tauxTva));
      return { totaux: [f.totalHt, f.totalTva, f.totalTtc], ventilation: ventilation.map((v) => [v.tauxTva, v.totalHt, v.totalTva, v.totalTtc]) };
    };
    const ecritures = async (id) => (await b.sql.query('SELECT "cle", "compteNum", "debit"::text, "credit"::text FROM "EcritureFacture" WHERE "factureId" = $1 ORDER BY "ordre"', [id])).rows.map((e) => [e.cle, e.compteNum, e.debit, e.credit]);
    // Client professionnel avec SIREN et TVA intracommunautaire française (clé de test « 12 », non recalculée par Iris).
    const clientAvecTva = async (libelle) => {
      for (let essai = 1; ; essai += 1) {
        const siren = b.sirenLibre();
        const res = await b.appeler('post', '/clients', { raisonSociale: `TEST PDF ${libelle} ${b.suffixe()}`, siren, tvaIntra: `FR12${siren}` });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        await b.ok(b.appeler('post', `/clients/${res.body.id}/sites`, { nom: `TEST Facturation ${libelle}`, adresse: '7 rue des Avoirs', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
        return res.body;
      }
    };
    const particulier = async () => {
      const client = await b.ok(b.appeler('post', '/clients', { raisonSociale: `TEST PDF particulier ${b.suffixe()}`, typeClient: 'PARTICULIER' }), 201);
      await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: 'TEST Domicile', adresse: '9 rue du Particulier', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
      return client;
    };

    before(async () => {
      // TVA à 5,5 % (exemples E3 et E4) : compte et règle, comme les taux de 20 % et de 10 % du banc.
      const tva55 = await b.ok(b.appeler('post', '/comptabilite/comptes', { code: '445712', libelle: 'TEST TVA 5,5 PDF', nature: 'TVA' }), 201);
      await b.ok(b.appeler('put', '/comptabilite/tva/5.5', { compteId: tva55.id, motif: 'TEST paramétrage du lot PDF des factures et des avoirs' }));
      // Code d'unité de l'unité « h » (FE-2b-1) : la copie du code ne doit jamais s'imprimer.
      await fe2b.creerCorrespondance('h', 'HUR');
    });

    // -----------------------------------------------------------------------------------------------------------------
    // Quantité, unité et colonnes (FE-2b Q3 A)
    // -----------------------------------------------------------------------------------------------------------------
    // Ligne « 2 h » (unité copiée, code HUR copié en base), ligne sans unité (« 1 »), ligne d'unité longue (« 3 heures sur site »,
    // 17 caractères, plus large que la colonne de 12 : elle déborde, précédée d'une espace, comme sur le devis). Colonnes relevées
    // dans le flux : largeurs 33, 12, 16, 8 et 16. Avoir partiel « 1 h ». Lectures écartées : l'unité tue (« 2 40,00 € ») ; le code
    // imprimé (« 2 HUR ») ; l'unité avant la quantité ; les colonnes d'avant le lot (38, 9, 16, 8, 16).
    test('quantité suivie de son unité, ligne sans unité, unité longue qui déborde ; code d’unité jamais imprimé ; colonnes 33, 12, 16, 8, 16 (FE-2b Q3 A)', async () => {
      const s = b.suffixe();
      const [pose, forfait, site] = [`TEST Q3A pose ${s}`, `TEST Q3A forfait ${s}`, `TEST Q3A site ${s}`];
      const f = await emise([L(pose, 2, 40, 20, { unite: 'h' }), L(forfait, 1, 25, 20), L(site, 3, 10, 20, { unite: 'heures sur site' })]);
      const enBase = await fe2b.lignes(f.id);
      assert.deepEqual(enBase.map((l) => [l.unite, l.uniteCode]), [['h', 'HUR'], [null, null], ['heures sur site', null]], 'unités et code copiés');
      const texte = await pdf(f.id, 'facture Q3 A');
      assert.equal(ligneDe(texte, pose, 'pose'), `${pose} 2 h 40,00 € 20 % 80,00 €`);
      assert.equal(ligneDe(texte, forfait, 'forfait'), `${forfait} 1 25,00 € 20 % 25,00 €`);
      assert.equal(ligneDe(texte, site, 'site'), `${site} 3 heures sur site 10,00 € 20 % 30,00 €`);
      assert.doesNotMatch(texte.plat, /\bHUR\b/u, 'code d’unité imprimé');
      // Colonnes dans le flux (euro en WinAnsi, 0x80) : la désignation sur 33, chaque cellule calée à droite ; l'unité longue
      // garde une espace devant elle.
      const colonnes = (a, q, pu, t, total) => a.padEnd(33) + q.padStart(12) + pu.padStart(16) + t.padStart(8) + total.padStart(16);
      const flux = lignesDuFlux(texte.octets);
      for (const attendue of [
        colonnes('D\xe9signation', 'Qt\xe9', 'PU HT', 'TVA', 'Total HT'),
        colonnes(pose, '2 h', '40,00 \x80', '20 %', '80,00 \x80'),
        colonnes(forfait, '1', '25,00 \x80', '20 %', '25,00 \x80'),
        `${site.padEnd(33)} 3 heures sur site${'10,00 \x80'.padStart(16)}${'20 %'.padStart(8)}${'30,00 \x80'.padStart(16)}`,
      ]) assert.ok(flux.includes(attendue), `ligne du flux attendue « ${attendue} »\n${JSON.stringify(flux)}`);
      const avoir = await avoirPartiel(f.id, [L(pose, 1, 40, 20, { unite: 'h' })]);
      const texteAvoir = await pdf(avoir.id, 'avoir Q3 A');
      assert.equal(ligneDe(texteAvoir, pose, 'avoir'), `${pose} 1 h 40,00 € 20 % 40,00 €`);
      assert.doesNotMatch(texteAvoir.plat, /\bHUR\b/u, 'code d’unité imprimé sur l’avoir');
    });

    // #818 : 1,5 h × 40,00 € à 20 % = 60,00 € ; 2,5 × 4,00 € à 5,5 % = 10,00 € ; 1 234,5 m × 0,02 € à 20 % = 24,69 €. Ventilation :
    // « TVA 5,5 % sur 10,00 € : 0,55 € », « TVA 20 % sur 84,69 € : 16,94 € » (16,938 arrondi une fois). Avoir partiel 0,5 h ×
    // 40,00 € = 20,00 € (TVA 4,00 €) : « 0,5 h » et le bloc « Taux 5,5 % : 10,00 € HT, TVA 0,55 € », « Taux 20 % : 64,69 € HT, TVA
    // 12,94 € ». Lectures écartées : « 1.5 », « 2.500 », « 2,500 », « 5.5 % », « 1234.5 ».
    test('#818 : quantité 1,5 avec son unité, 2,5 sans zéro inutile, 1 234,5 m, et taux 5,5 % au format français, sur la ligne, dans la ventilation et dans le bloc d’un avoir', async () => {
      const s = b.suffixe();
      const [reglage, fourniture, cable] = [`T818 réglage ${s}`, `T818 fourniture ${s}`, `T818 câble ${s}`];
      const f = await emise([L(reglage, 1.5, 40, 20, { unite: 'h' }), L(fourniture, '2.500', 4, 5.5), L(cable, 1234.5, 0.02, 20, { unite: 'm' })]);
      assert.deepEqual((await montants(f.id)).ventilation, [['5.50', '10.00', '0.55', '10.55'], ['20.00', '84.69', '16.94', '101.63']], 'ventilation en base');
      const texte = await pdf(f.id, 'facture #818');
      assert.equal(ligneDe(texte, reglage, 'réglage'), `${reglage} 1,5 h 40,00 € 20 % 60,00 €`);
      assert.equal(ligneDe(texte, fourniture, 'fourniture'), `${fourniture} 2,5 4,00 € 5,5 % 10,00 €`);
      assert.equal(ligneDe(texte, cable, 'câble'), `${cable} 1 234,5 m 0,02 € 20 % 24,69 €`);
      for (const attendu of ['TVA 5,5 % sur 10,00 € : 0,55 €', 'TVA 20 % sur 84,69 € : 16,94 €']) assert.ok(texte.lignes.includes(attendu), `« ${attendu} » (#818)\n${texte.texte}`);
      assert.doesNotMatch(texte.plat, /1\.5|2\.5|2,500|5\.5 %|1234\.5/u, `écriture au point ou zéros inutiles (#818)\n${texte.texte}`);
      const avoir = await avoirPartiel(f.id, [L(reglage, 0.5, 40, 20, { unite: 'h' })]);
      const texteAvoir = await pdf(avoir.id, 'avoir #818');
      assert.equal(ligneDe(texteAvoir, reglage, 'avoir'), `${reglage} 0,5 h 40,00 € 20 % 20,00 €`);
      assert.deepEqual(blocApresReduction(texteAvoir, 'avoir #818').bloc, ['Taux 5,5 % : 10,00 € HT, TVA 0,55 €', 'Taux 20 % : 64,69 € HT, TVA 12,94 €', 'Total après réduction : 74,69 € HT, TVA 13,49 €']);
      assert.doesNotMatch(texteAvoir.plat, /0\.5 h|5\.5 %/u, `écriture au point (#818)\n${texteAvoir.texte}`);
    });

    // -----------------------------------------------------------------------------------------------------------------
    // En-tête « PU HT net » (QN-2 option 1)
    // -----------------------------------------------------------------------------------------------------------------
    // Facture d'échéance d'un abonnement trimestriel à 3 % (100,00 € par mois : base 300,00 €, remise 9,00 €, net 291,00 €) : en-tête
    // « PU HT net », une fois, et la sous-ligne inchangée. Facture d'échéance d'un contrat de maintenance sans remise, et facture
    // hors affaire : « PU HT ». Avoir total de la facture remisée : « PU HT » (ses lignes ne portent pas de copie d'échéance ; hors
    // périmètre, cadrage § 4, question à l'expert-comptable). Lectures écartées : en-tête constant, « PU HT net » partout.
    test('en-tête « PU HT net » sur une facture d’échéance remisée, « PU HT » sans remise, hors affaire, et sur l’avoir de la facture remisée (QN-2)', async () => {
      const remise = await b.creerContrat({ ...ABO(3, '3'), lignes: [b.ligne({ designation: `TEST QN2 ${b.suffixe()}`, prixUnitaireHt: '100' })] });
      const fRemise = await b.facturer(remise.id, '2025-04-01');
      await b.emise(fRemise.id);
      const [echeance] = await b.echeancesDeFacture(fRemise.id);
      assert.deepEqual([echeance.montantBaseHt, echeance.remiseHt, echeance.montantHt], ['300.00', '9.00', '291.00'], 'échéance remisée en base');
      const texteRemise = await pdf(fRemise.id, 'facture remisée');
      assert.ok(texteRemise.lignes.includes('Désignation Qté PU HT net TVA Total HT'), `en-tête « PU HT net »\n${texteRemise.texte}`);
      assert.equal(occurrences(texteRemise.lignes, (l) => l.includes('PU HT')), 1, 'un seul en-tête');
      // Sous-ligne repliée à 80 caractères (rendu d'avant le lot) : lue dans le texte aplati.
      assert.ok(texteRemise.plat.includes(' Prix de base 300,00 € HT · Remise pour paiement d’avance 9,00 € HT · Prix net 291,00 € HT '), `sous-ligne inchangée\n${texteRemise.texte}`);

      const maintenance = await b.creerContrat({ ...MAINT(1), lignes: [b.ligne({ designation: `TEST QN2 maint ${b.suffixe()}`, prixUnitaireHt: '1200', periodePrix: 'AN' })] });
      const fMaint = await b.facturer(maintenance.id, '2025-01-01');
      await b.emise(fMaint.id);
      assert.equal((await b.echeancesDeFacture(fMaint.id))[0].remiseHt, '0.00', 'échéance sans remise');
      const hors = await emise([L(`TEST QN2 hors ${b.suffixe()}`, 1, 10, 20)]);
      for (const [quoi, id] of [['facture de maintenance sans remise', fMaint.id], ['facture hors affaire', hors.id]]) {
        const texte = await pdf(id, quoi);
        assert.ok(texte.lignes.includes('Désignation Qté PU HT TVA Total HT'), `${quoi} : en-tête « PU HT »\n${texte.texte}`);
        assert.ok(!texte.plat.includes('PU HT net'), `${quoi} : pas de « PU HT net »`);
      }
      const { avoir } = await b.ok(b.avoirTotal(fRemise.id));
      const texteAvoir = await pdf(avoir.id, 'avoir de la facture remisée');
      assert.ok(texteAvoir.lignes.includes('Désignation Qté PU HT TVA Total HT'), `avoir : « PU HT » (hors périmètre, cadrage § 4)\n${texteAvoir.texte}`);
    });

    // -----------------------------------------------------------------------------------------------------------------
    // Dates de l'en-tête (RC-10 a)
    // -----------------------------------------------------------------------------------------------------------------
    // Facture datée J, échéance J+30 : « Émise le J · Échéance : J+30 », sous le titre. Avoir partiel et avoir total : « Émis le A »
    // seul, puis « Facture d’origine : … » ; aucune « Échéance : » ; la date d'échéance de l'avoir reste en base. Lectures écartées :
    // l'échéance de l'avoir imprimée ; celle de la facture d'origine (J+30) reprise sur l'avoir ; la facture privée de son échéance.
    test('facture : « Émise le … · Échéance : … » ; avoir total et partiel : « Émis le … » seul, échéance gardée en base (RC-10 a)', async () => {
      const partielle = await emise([L(`TEST RC10 a ${b.suffixe()}`, 1, 100, 20)]);
      const annulee = await emise([L(`TEST RC10 b ${b.suffixe()}`, 1, 100, 20)]);
      for (const piece of [partielle, annulee]) {
        const texte = await pdf(piece.id, 'facture RC-10');
        const rang = texte.lignes.indexOf(`FACTURE ${piece.numero}`);
        assert.ok(rang >= 0, texte.texte);
        assert.equal(texte.lignes[rang + 1], `Émise le ${fr(b.jour)} · Échéance : ${fr(decaler(b.jour, 30))}`, `facture : dates sous le titre\n${texte.texte}`);
      }
      const partiel = await avoirPartiel(partielle.id, [L(`TEST RC10 avoir ${b.suffixe()}`, 1, 10, 20)]);
      const { avoir: total } = await b.ok(b.avoirTotal(annulee.id));
      for (const [quoi, avoir, origine] of [['avoir partiel', partiel, partielle], ['avoir total', total, annulee]]) {
        const enBase = await b.facture(avoir.id);
        assert.ok(enBase.dateEcheance, `${quoi} : échéance gardée en base`);
        const texte = await pdf(avoir.id, quoi);
        const rang = texte.lignes.indexOf(`AVOIR ${enBase.numero}`);
        assert.ok(rang >= 0, texte.texte);
        assert.deepEqual(texte.lignes.slice(rang + 1, rang + 3), [`Émis le ${fr(enBase.dateEmission)}`, `Facture d’origine : ${origine.numero} du ${fr(b.jour)}`], `${quoi} : « Émis le » seul\n${texte.texte}`);
        assert.equal(occurrences(texte.lignes, (l) => /Échéance :/u.test(l)), 0, `${quoi} : aucune « Échéance : »\n${texte.texte}`);
        assert.ok(!texte.plat.includes(fr(decaler(b.jour, 30))), `${quoi} : l’échéance de la facture d’origine n’est pas reprise`);
      }
    });

    // -----------------------------------------------------------------------------------------------------------------
    // Totaux après réduction (AVO-1, RC-11) : exemples E1 à E5 de l'avis sur #824
    // -----------------------------------------------------------------------------------------------------------------
    // E1. Le bloc suit les totaux de l'avoir (« Total TTC : 400,00 € ») ; libellés distincts (N4) : « Total HT : » et « TVA
    // totale : » une seule fois chacun sur l'avoir (ceux de l'avoir) ; la facture n'imprime aucun bloc.
    test('E1 : avoir partiel de 333,33 € sur 1 000,00 € à 20 % → « Taux 20 % : 666,67 € HT, TVA 133,33 € » après les totaux de l’avoir ; « TVA totale : » une seule fois (AVO-1, N4)', async () => {
      const f = await emise([L(`TEST E1 ${b.suffixe()}`, 1, 1000, 20)]);
      const avoir = await avoirPartiel(f.id, [L(`TEST E1 avoir ${b.suffixe()}`, 1, 333.33, 20)]);
      assert.deepEqual(await montants(f.id), { totaux: ['1000.00', '200.00', '1200.00'], ventilation: [['20.00', '1000.00', '200.00', '1200.00']] });
      assert.deepEqual(await montants(avoir.id), { totaux: ['333.33', '66.67', '400.00'], ventilation: [['20.00', '333.33', '66.67', '400.00']] });
      const texte = await pdf(avoir.id, 'avoir E1');
      const { precedente, bloc } = blocApresReduction(texte, 'E1');
      assert.equal(precedente, 'Total TTC : 400,00 €', 'le bloc suit les totaux de l’avoir');
      assert.deepEqual(bloc, ['Taux 20 % : 666,67 € HT, TVA 133,33 €', 'Total après réduction : 666,67 € HT, TVA 133,33 €']);
      for (const libelle of ['Total HT :', 'TVA totale :', 'Total TTC :']) assert.equal(occurrences(texte.lignes, (l) => l.startsWith(libelle)), 1, `« ${libelle} » une seule fois (N4)\n${texte.texte}`);
      assert.deepEqual(texte.lignes.filter((l) => /^TVA .* sur /u.test(l)), ['TVA 20 % sur 333,33 € : 66,67 €'], 'seule la ventilation de l’avoir porte « TVA … sur … »');
      assert.ok(!(await pdf(f.id, 'facture E1')).plat.includes(TITRE_BLOC), 'la facture n’imprime pas le bloc');
    });

    // E2, et invariance (N11) : montants enregistrés de la facture et de l'avoir (totaux, ventilation, lignes, écritures) écrits en
    // dur, relus après plusieurs réimpressions : inchangés ; chaque réimpression sans écriture ; PDF identique d'un tirage à
    // l'autre. Écritures : 411000 au débit 120,04 €, 706000 au crédit 100,03 €, 445710 au crédit 20,01 € ; l'avoir les inverse
    // (60,01 €, 50,01 €, 10,00 €).
    test('E2 : 100,03 / 20,01 puis avoir 50,01 / 10,00 → « 50,02 € HT, TVA 10,01 € », et non 10,00 ; montants, lignes et écritures inchangés par la réimpression (AVO-1, RC-11, N11)', async () => {
      const f = await emise([L(`TEST E2 ${b.suffixe()}`, 1, 100.03, 20)]);
      const avoir = await avoirPartiel(f.id, [L(`TEST E2 avoir ${b.suffixe()}`, 1, 50.01, 20)]);
      const attendus = {
        facture: { totaux: ['100.03', '20.01', '120.04'], ventilation: [['20.00', '100.03', '20.01', '120.04']] },
        avoir: { totaux: ['50.01', '10.00', '60.01'], ventilation: [['20.00', '50.01', '10.00', '60.01']] },
        ecrituresFacture: [['CLIENT', '411000', '120.04', '0.00'], ['VENTE_PRESTATION', '706000', '0.00', '100.03'], ['TVA:20', '445710', '0.00', '20.01']],
        ecrituresAvoir: [['CLIENT', '411000', '0.00', '60.01'], ['VENTE_PRESTATION', '706000', '50.01', '0.00'], ['TVA:20', '445710', '10.00', '0.00']],
      };
      const etat = async () => ({
        facture: await montants(f.id), avoir: await montants(avoir.id), ecrituresFacture: (await ecritures(f.id)).sort(), ecrituresAvoir: (await ecritures(avoir.id)).sort(),
        lignes: [(await b.lignesFacture(f.id)).map((l) => [l.quantite, l.prixUnitaireHt, l.tauxTva, l.totalHt, l.totalTtc]), (await b.lignesFacture(avoir.id)).map((l) => [l.quantite, l.prixUnitaireHt, l.tauxTva, l.totalHt, l.totalTtc])],
      });
      const avant = await etat();
      assert.deepEqual({ ...avant, lignes: undefined }, { ...attendus, ecrituresFacture: [...attendus.ecrituresFacture].sort(), ecrituresAvoir: [...attendus.ecrituresAvoir].sort(), lignes: undefined });
      assert.deepEqual(avant.lignes, [[['1.000', '100.03', '20.00', '100.03', '120.04']], [['1.000', '50.01', '20.00', '50.01', '60.01']]]);
      const premier = await pdf(avoir.id, 'avoir E2');
      assert.deepEqual(blocApresReduction(premier, 'E2').bloc, ['Taux 20 % : 50,02 € HT, TVA 10,01 €', 'Total après réduction : 50,02 € HT, TVA 10,01 €']);
      assert.ok(!premier.plat.includes('50,02 € HT, TVA 10,00 €'), 'lecture écartée : TVA recalculée sur le reste (10,00 €)');
      const second = await pdf(avoir.id, 'avoir E2, réimpression');
      assert.equal(second.texte, premier.texte, 'réimpression identique');
      await pdf(f.id, 'facture E2');
      assert.deepEqual(await etat(), avant, 'montants, lignes et écritures inchangés après les réimpressions');
    });

    // E3 (5,5 %, demi-centimes) : le premier avoir, réimprimé après le second, garde l'état après lui seul (10,00 / 0,55, et non
    // 5,00 / 0,28) ; son texte est identique à celui d'avant le second avoir.
    test('E3 : 10,10 / 0,56 à 5,5 % ; avoir 1 de 0,10 → 10,00 / 0,55 ; avoir 2 de 5,00 → 5,00 / 0,28 ; avoir 1 réimprimé après le second : 10,00 / 0,55 (AVO-1, RC-11)', async () => {
      const f = await emise([L(`TEST E3 ${b.suffixe()}`, 1, 10.1, 5.5)]);
      assert.deepEqual(await montants(f.id), { totaux: ['10.10', '0.56', '10.66'], ventilation: [['5.50', '10.10', '0.56', '10.66']] });
      const a1 = await avoirPartiel(f.id, [L(`TEST E3 avoir 1 ${b.suffixe()}`, 1, 0.1, 5.5)]);
      assert.deepEqual(await montants(a1.id), { totaux: ['0.10', '0.01', '0.11'], ventilation: [['5.50', '0.10', '0.01', '0.11']] }, 'avoir 1 : 0,0055 arrondi à 0,01');
      const avantSecond = await pdf(a1.id, 'avoir 1 E3');
      assert.deepEqual(blocApresReduction(avantSecond, 'E3 avoir 1').bloc, [`Taux ${TAUX_55} : 10,00 € HT, TVA 0,55 €`, 'Total après réduction : 10,00 € HT, TVA 0,55 €']);
      const a2 = await avoirPartiel(f.id, [L(`TEST E3 avoir 2 ${b.suffixe()}`, 1, 5, 5.5)]);
      assert.deepEqual(await montants(a2.id), { totaux: ['5.00', '0.27', '5.27'], ventilation: [['5.50', '5.00', '0.27', '5.27']] }, 'avoir 2 : 0,28 − 0,01');
      const texteA2 = await pdf(a2.id, 'avoir 2 E3');
      assert.deepEqual(blocApresReduction(texteA2, 'E3 avoir 2').bloc, [`Taux ${TAUX_55} : 5,00 € HT, TVA 0,28 €`, 'Total après réduction : 5,00 € HT, TVA 0,28 €'], 'écarte 0,27 (TVA de l’avoir 2 recalculée seule, ou troncature)');
      const apresSecond = await pdf(a1.id, 'avoir 1 E3, réimprimé après le second');
      assert.equal(apresSecond.texte, avantSecond.texte, 'un avoir émis plus tard ne change pas la réimpression d’un avoir antérieur');
    });

    // E4 (trois taux) : chaque taux de la facture d'origine figure, celui absent de l'avoir (20 % sur l'avoir 1) comme celui ramené
    // à 0,00 € (10 % après l'avoir 2), triés par taux croissant ; réimpression de l'avoir 1 après l'avoir 2 : état après l'avoir 1.
    test('E4 : trois taux ; avoir 1 → 20 % aux montants de la facture ; avoir 2 → taux de 10 % à 0,00 € imprimé, total 193,00 / 38,31 ; réimpression de l’avoir 1 inchangée (AVO-1, RC-11)', async () => {
      const s = b.suffixe();
      const f = await emise([L(`TEST E4 20 ${s}`, 1, 291, 20), L(`TEST E4 10 ${s}`, 1, 74.35, 10), L(`TEST E4 55 ${s}`, 1, 3, 5.5)]);
      assert.deepEqual(await montants(f.id), { totaux: ['368.35', '65.81', '434.16'], ventilation: [['5.50', '3.00', '0.17', '3.17'], ['10.00', '74.35', '7.44', '81.79'], ['20.00', '291.00', '58.20', '349.20']] });
      const a1 = await avoirPartiel(f.id, [L(`TEST E4 a1 10 ${s}`, 1, 0.05, 10), L(`TEST E4 a1 55 ${s}`, 1, 1, 5.5)]);
      assert.deepEqual((await montants(a1.id)).ventilation, [['5.50', '1.00', '0.06', '1.06'], ['10.00', '0.05', '0.01', '0.06']]);
      const blocA1 = [`Taux ${TAUX_55} : 2,00 € HT, TVA 0,11 €`, 'Taux 10 % : 74,30 € HT, TVA 7,43 €', 'Taux 20 % : 291,00 € HT, TVA 58,20 €', 'Total après réduction : 367,30 € HT, TVA 65,74 €'];
      const avantSecond = await pdf(a1.id, 'avoir 1 E4');
      assert.deepEqual(blocApresReduction(avantSecond, 'E4 avoir 1').bloc, blocA1);
      const a2 = await avoirPartiel(f.id, [L(`TEST E4 a2 20 ${s}`, 1, 100, 20), L(`TEST E4 a2 10 ${s}`, 1, 74.3, 10)]);
      assert.deepEqual((await montants(a2.id)).ventilation, [['10.00', '74.30', '7.43', '81.73'], ['20.00', '100.00', '20.00', '120.00']]);
      const texteA2 = await pdf(a2.id, 'avoir 2 E4');
      assert.deepEqual(blocApresReduction(texteA2, 'E4 avoir 2').bloc, [`Taux ${TAUX_55} : 2,00 € HT, TVA 0,11 €`, 'Taux 10 % : 0,00 € HT, TVA 0,00 €', 'Taux 20 % : 191,00 € HT, TVA 38,20 €', 'Total après réduction : 193,00 € HT, TVA 38,31 €']);
      const apresSecond = await pdf(a1.id, 'avoir 1 E4, réimprimé');
      assert.deepEqual(blocApresReduction(apresSecond, 'E4 avoir 1 réimprimé').bloc, blocA1);
      assert.equal(apresSecond.texte, avantSecond.texte);
    });

    // Audit des montants de #904, R1 : ordre d'émission, et non ordre des dates. Après un changement du fuseau de la société
    // (PUT /api/company, de « Europe/Paris » à « Pacific/Tahiti » entre deux avoirs, reproduit par l'API par l'audit), l'avoir 2,
    // émis après l'avoir 1, porte une date antérieure. État construit en SQL (date de l'avoir 2 reculée d'un jour, en mode
    // réplica) pour ne pas dépendre de l'heure du test : il n'existe pas de fuseau français qui donne deux jours différents entre
    // 10 h et 12 h UTC. Facture 100,00 € à 20 % ; avoir 1 de 30,00 € → 70,00 / 14,00 ; avoir 2 de 20,00 € → 50,00 / 10,00
    // (écarte 80,00 / 16,00 : l'avoir 1, émis avant, oublié) ; avoir 1 réimprimé : 70,00 / 14,00 (écarte 50,00 / 10,00).
    test('avoir émis après un autre mais daté plus tôt (changement de fuseau) : il déduit l’avoir émis avant lui, qui garde sa réimpression (AVO-1, RC-11, R1 de l’audit)', async () => {
      const s = b.suffixe();
      const f = await emise([L(`TEST R1 ordre ${s}`, 1, 100, 20)]);
      const a1 = await avoirPartiel(f.id, [L(`TEST R1 a1 ${s}`, 1, 30, 20)]);
      const avant = await pdf(a1.id, 'avoir 1 R1');
      assert.deepEqual(blocApresReduction(avant, 'R1 avoir 1').bloc, ['Taux 20 % : 70,00 € HT, TVA 14,00 €', 'Total après réduction : 70,00 € HT, TVA 14,00 €']);
      const a2 = await avoirPartiel(f.id, [L(`TEST R1 a2 ${s}`, 1, 20, 20)]);
      await fe2c.sqlReplica([['UPDATE "Facture" SET "dateEmission" = "dateEmission" - interval \'1 day\' WHERE "id" = $1', [a2.id]]]);
      const [r1, r2] = [await b.facture(a1.id), await b.facture(a2.id)];
      assert.ok(new Date(r2.dateEmission) < new Date(r1.dateEmission), 'témoin : l’avoir 2 est daté avant l’avoir 1');
      const texteA2 = await pdf(a2.id, 'avoir 2 R1');
      assert.deepEqual(blocApresReduction(texteA2, 'R1 avoir 2').bloc, ['Taux 20 % : 50,00 € HT, TVA 10,00 €', 'Total après réduction : 50,00 € HT, TVA 10,00 €'], 'écarte 80,00 / 16,00 (avoir 1 oublié)');
      assert.equal((await pdf(a1.id, 'avoir 1 R1, réimprimé')).texte, avant.texte, 'écarte 50,00 / 10,00 (avoir 2, émis plus tard, déduit)');
    });

    // E5 : avoir total d'une facture à deux taux : chaque taux à 0,00 €, total à 0,00 € (et non 1 050,00 / 205,00, ni un bloc tu).
    test('E5 : avoir total d’une facture à deux taux (1 050,00 / 205,00) → chaque taux et le total à 0,00 € (AVO-1)', async () => {
      const s = b.suffixe();
      const f = await emise([L(`TEST E5 20 ${s}`, 1, 1000, 20), L(`TEST E5 10 ${s}`, 1, 50, 10)]);
      assert.deepEqual((await montants(f.id)).totaux, ['1050.00', '205.00', '1255.00']);
      const { avoir } = await b.ok(b.avoirTotal(f.id));
      assert.deepEqual(await montants(avoir.id), await montants(f.id), 'avoir total aux montants de la facture');
      const texte = await pdf(avoir.id, 'avoir total E5');
      const { precedente, bloc } = blocApresReduction(texte, 'E5');
      assert.equal(precedente, 'Total TTC : 1 255,00 €');
      assert.deepEqual(bloc, ['Taux 10 % : 0,00 € HT, TVA 0,00 €', 'Taux 20 % : 0,00 € HT, TVA 0,00 €', 'Total après réduction : 0,00 € HT, TVA 0,00 €']);
    });

    // N4 : la mention d'un cas de TVA à 0 % n'est pas répétée dans le bloc. Facture : 3 × 45,00 € à 20 % et 1 × 1 200,00 € à 0 %
    // avec le cas ; avoir partiel de 200,00 € à 0 %, qui reprend le cas : mention une fois, sous « TVA 0 % sur 200,00 € », avant
    // « TVA totale » ; bloc « Taux 0 % : 1 000,00 € HT, TVA 0,00 € », « Taux 20 % : 135,00 € HT, TVA 27,00 € ».
    test('mention d’un cas de TVA à 0 % : une seule fois sur l’avoir, jamais dans le bloc, qui imprime le taux de 0 % (AVO-1, N4)', async () => {
      const cas = await fe2b.creerCas('AE');
      const s = b.suffixe();
      const f = await emise([ligneSaisie({ designation: `TEST N4 20 ${s}`, quantite: '3', prixUnitaireHt: '45.00', tauxTva: '20' }), ligneSaisie({ designation: `TEST N4 0 ${s}`, quantite: '1', prixUnitaireHt: '1200.00', tauxTva: '0', casTvaZeroId: cas.id })]);
      const avoir = await avoirPartiel(f.id, [ligneSaisie({ designation: `TEST N4 avoir ${s}`, quantite: '1', prixUnitaireHt: '200.00', tauxTva: '0' })]);
      const texte = await pdf(avoir.id, 'avoir N4');
      const mention = normal(cas.tvaMention);
      const lignesNormales = texte.lignes.map(normal);
      const debutMention = lignesNormales.findIndex((l) => mention.startsWith(l) && l.length > 10);
      assert.equal(normal(texte.plat).split(mention).length - 1, 1, `mention une seule fois\n${texte.texte}`);
      assert.ok(debutMention > lignesNormales.indexOf('TVA 0 % sur 200,00 € : 0,00 €') && debutMention < lignesNormales.indexOf('TVA totale : 0,00 €'), `mention sous la ventilation de l’avoir\n${texte.texte}`);
      const { bloc } = blocApresReduction(texte, 'N4');
      assert.deepEqual(bloc, ['Taux 0 % : 1 000,00 € HT, TVA 0,00 €', 'Taux 20 % : 135,00 € HT, TVA 27,00 €', 'Total après réduction : 1 135,00 € HT, TVA 27,00 €']);
      assert.ok(normal(texte.plat).indexOf(mention) < normal(texte.plat).indexOf(TITRE_BLOC), 'la mention précède le bloc, qui ne la répète pas');
    });

    // -----------------------------------------------------------------------------------------------------------------
    // Périmètre (N5 du contrôle ; cadrage § 2.5) et types de comptes
    // -----------------------------------------------------------------------------------------------------------------
    // L'assistante technique crée et émet sa facture (200,00 € à 20 %) ; l'administration y porte l'avoir 1 (30,00 €), elle l'avoir 2
    // (20,00 €). Elle lit les deux avoirs de sa facture : avoir 2 → « 150,00 € HT, TVA 30,00 € » (avoir 1 de l'administration
    // compris : écarte 180,00 / 36,00, ses seuls avoirs) ; avoir 1 → « 170,00 € HT, TVA 34,00 € ». Même document pour elle et pour
    // chaque compte de l'administration (SA, AD, AD-COM, DIR) ; les sept autres types reçoivent 403 ; l'avoir d'une facture de
    // l'administration lui reste introuvable (404). Tout refus sans écriture.
    test('assistante technique : PDF des avoirs de sa facture, bloc compris, montants justes (avoir de l’administration déduit) ; même document pour l’administration ; autres types 403, avoir hors poste 404 (N5)', async () => {
      const s = b.suffixe();
      const sienne = await emise([L(`TEST N5 AT ${s}`, 1, 200, 20)], { auth: b.par('AT') });
      assert.equal((await b.facture(sienne.id)).creeParType, 'ASSISTANTE_TECHNIQUE');
      const a1 = await avoirPartiel(sienne.id, [L(`TEST N5 a1 ${s}`, 1, 30, 20)], b.par('AD'));
      const a2 = await avoirPartiel(sienne.id, [L(`TEST N5 a2 ${s}`, 1, 20, 20)], b.par('AT'));
      const lu = {};
      for (const code of ['AT', 'AT2', ...ADMINISTRATION]) {
        lu[code] = { a1: await pdf(a1.id, `avoir 1 lu par ${code}`, b.par(code)), a2: await pdf(a2.id, `avoir 2 lu par ${code}`, b.par(code)) };
      }
      assert.deepEqual(blocApresReduction(lu.AT.a2, 'avoir 2, AT').bloc, ['Taux 20 % : 150,00 € HT, TVA 30,00 €', 'Total après réduction : 150,00 € HT, TVA 30,00 €']);
      assert.deepEqual(blocApresReduction(lu.AT.a1, 'avoir 1, AT').bloc, ['Taux 20 % : 170,00 € HT, TVA 34,00 €', 'Total après réduction : 170,00 € HT, TVA 34,00 €']);
      for (const code of ['AT2', ...ADMINISTRATION]) {
        assert.equal(lu[code].a1.texte, lu.AT.a1.texte, `avoir 1 : même document pour ${code}`);
        assert.equal(lu[code].a2.texte, lu.AT.a2.texte, `avoir 2 : même document pour ${code}`);
      }
      for (const code of AUTRES_TYPES) await pdfRefuse(a2.id, b.par(code), 403, REFUS.garde, `${code}`);
      const administration = await emise([L(`TEST N5 admin ${s}`, 1, 100, 20)]);
      const avoirAdmin = await avoirPartiel(administration.id, [L(`TEST N5 admin avoir ${s}`, 1, 10, 20)]);
      await pdfRefuse(avoirAdmin.id, b.par('AT'), 404, REFUS.factureIntrouvable, 'avoir d’une facture de l’administration, lu par l’assistante technique');
    });

    // Filtre du périmètre en ET sur la facture d'origine (N5 ; productionPdf.ts, lireApresReduction) : état construit en SQL, en mode
    // réplica (inatteignable par l'API, un avoir étant toujours du poste de sa facture d'origine) : l'avoir d'une facture de
    // l'administration est marqué créé par une assistante technique. L'assistante le lit (200), mais sans bloc : la facture
    // d'origine lui échappe, et ses montants ne s'impriment pas pour elle. L'administration lit le bloc (90,00 € HT, TVA 18,00 €).
    // Lecture écartée : la facture d'origine lue hors du périmètre du lecteur.
    test('avoir lisible par l’assistante technique dont la facture d’origine lui échappe (état construit en SQL) : aucun bloc pour elle, le bloc pour l’administration (N5)', async () => {
      const s = b.suffixe();
      const origine = await emise([L(`TEST N5 ET ${s}`, 1, 100, 20)]);
      const avoir = await avoirPartiel(origine.id, [L(`TEST N5 ET avoir ${s}`, 1, 10, 20)]);
      await fe2c.sqlReplica([['UPDATE "Facture" SET "creeParType" = \'ASSISTANTE_TECHNIQUE\' WHERE "id" = $1', [avoir.id]]]);
      const parElle = await pdf(avoir.id, 'avoir construit, lu par l’assistante technique', b.par('AT'));
      assert.ok(parElle.lignes.includes(`AVOIR ${avoir.numero}`) && parElle.lignes.includes('Total TTC : 12,00 €'), parElle.texte);
      assert.ok(!parElle.plat.includes(TITRE_BLOC) && !parElle.plat.includes('90,00 €'), `aucun bloc ni montant de la facture d’origine pour elle\n${parElle.texte}`);
      const parAdministration = await pdf(avoir.id, 'avoir construit, lu par l’administration');
      assert.deepEqual(blocApresReduction(parAdministration, 'administration').bloc, ['Taux 20 % : 90,00 € HT, TVA 18,00 €', 'Total après réduction : 90,00 € HT, TVA 18,00 €']);
    });

    // -----------------------------------------------------------------------------------------------------------------
    // Identité du client et catégorie d'opération (RI-1 / RI-2)
    // -----------------------------------------------------------------------------------------------------------------
    // Client professionnel avec SIREN et TVA : sous l'adresse, « SIREN du client : S » puis « Numéro de TVA intracommunautaire du
    // client : FR12S », juste avant l'en-tête du tableau. Catégorie choisie « M » sur le brouillon (puis « B » sur une seconde
    // facture) : « Catégorie d’opération : Livraison de biens et prestation de services » en tête du bloc des mentions, suivie de
    // la référence du bon de commande, de la période et de la date de la prestation. Avoir partiel et avoir total : mêmes lignes,
    // recopiées de la facture. Copie figée : la TVA retirée de la fiche du client après l'émission ne change ni la facture, ni
    // l'avoir créé ensuite (FE-2a-2 Q3 A : l'avoir recopie sa facture d'origine). Lectures écartées : la fiche vivante ; le code
    // de la catégorie (« M ») ; une ligne d'identité absente ou dans le désordre.
    test('RI-1 / RI-2 : SIREN, TVA du client et catégorie copiés imprimés sur la facture et ses avoirs, à leur place ; fiche du client changée après l’émission sans effet', async () => {
      const client = await clientAvecTva('RI');
      const siren = client.siren;
      const reference = `TEST-BC-${b.suffixe()}`;
      const f1 = await brouillon([L(`TEST RI M ${b.suffixe()}`, 1, 100, 20)], { client });
      await b.ok(b.modifierBrouillon(f1.id, { categorieOperation: 'M', referenceAchat: reference, periodeDebut: '01-03-2025', periodeFin: '31-03-2025', datePrestation: '15-03-2025' }));
      await b.emise(f1.id);
      const f2 = await brouillon([L(`TEST RI B ${b.suffixe()}`, 1, 50, 20)], { client });
      await b.ok(b.modifierBrouillon(f2.id, { categorieOperation: 'B' }));
      await b.emise(f2.id);
      const copies = await b.prisma.facture.findUniqueOrThrow({ where: { id: f1.id }, select: { clientSiren: true, clientTvaIntra: true, categorieOperation: true } });
      assert.deepEqual(copies, { clientSiren: siren, clientTvaIntra: `FR12${siren}`, categorieOperation: 'M' }, 'copies de l’émission');
      const identite = [`SIREN du client : ${siren}`, `Numéro de TVA intracommunautaire du client : FR12${siren}`];
      const verifierIdentite = (texte, quoi) => {
        const rang = texte.lignes.indexOf(identite[0]);
        assert.ok(rang > 0, `${quoi} : « ${identite[0]} » absent\n${texte.texte}`);
        assert.deepEqual(texte.lignes.slice(rang - 1, rang + 3), ['14000 Caen', ...identite, 'Désignation Qté PU HT TVA Total HT'], `${quoi} : sous l’adresse, avant le tableau\n${texte.texte}`);
        assert.equal(occurrences(texte.lignes, (l) => /du client :/u.test(l)), 2, `${quoi} : deux lignes d’identité\n${texte.texte}`);
      };
      const mentionsM = ['Catégorie d’opération : Livraison de biens et prestation de services', `Référence du bon de commande : ${reference}`, 'Période couverte : du 01-03-2025 au 31-03-2025', 'Date de la prestation : 15-03-2025'];
      const verifierMentions = (texte, quoi, attendues) => {
        const rang = texte.lignes.indexOf(attendues[0]);
        assert.ok(rang > 0, `${quoi} : « ${attendues[0]} » absent\n${texte.texte}`);
        assert.deepEqual(texte.lignes.slice(rang, rang + attendues.length), attendues, `${quoi} : catégorie en tête du bloc des mentions\n${texte.texte}`);
        assert.equal(occurrences(texte.lignes, (l) => l.startsWith('Catégorie d’opération')), 1, `${quoi} : une seule catégorie`);
      };
      const facture1 = await pdf(f1.id, 'facture M');
      verifierIdentite(facture1, 'facture M');
      verifierMentions(facture1, 'facture M', mentionsM);
      const facture2 = await pdf(f2.id, 'facture B');
      verifierIdentite(facture2, 'facture B');
      verifierMentions(facture2, 'facture B', ['Catégorie d’opération : Livraison de biens']);
      // Fiche du client changée après l'émission : TVA retirée, raison sociale changée.
      await b.ok(b.appeler('put', `/clients/${client.id}`, { raisonSociale: `${client.raisonSociale} renommé`, tvaIntra: '' }));
      assert.equal((await b.prisma.client.findUniqueOrThrow({ where: { id: client.id } })).tvaIntra, null, 'témoin : la fiche n’a plus de TVA');
      assert.equal((await pdf(f1.id, 'facture M après la fiche changée')).texte, facture1.texte, 'la facture émise ne lit pas la fiche vivante');
      const partiel = await avoirPartiel(f1.id, [L(`TEST RI avoir ${b.suffixe()}`, 1, 10, 20)]);
      const { avoir: total } = await b.ok(b.avoirTotal(f2.id));
      const textePartiel = await pdf(partiel.id, 'avoir partiel RI');
      verifierIdentite(textePartiel, 'avoir partiel');
      verifierMentions(textePartiel, 'avoir partiel', mentionsM);
      const texteTotal = await pdf(total.id, 'avoir total RI');
      verifierIdentite(texteTotal, 'avoir total');
      verifierMentions(texteTotal, 'avoir total', ['Catégorie d’opération : Livraison de biens']);
      assert.doesNotMatch(texteTotal.plat, /Catégorie d’opération : [BSM] /u, 'jamais le code de la catégorie');
    });

    // Client professionnel sans TVA (SIREN seul) : la seule ligne du SIREN. Particulier (ni SIREN ni TVA ; date de la prestation
    // exigée à l'émission, FE-2c-1b) : aucune ligne d'identité, la catégorie copiée « Prestation de services » (proposition par
    // la nature des lignes). Pièce sans aucune copie (état d'une pièce émise avant FE-2a-2 et FE-2c-1b, construit en SQL en mode
    // réplica ; règle 4 : sans portée faute de données réelles) : ni identité ni catégorie, sur la facture comme sur son avoir.
    test('RI-1 / RI-2 : SIREN seul pour un client sans TVA ; rien pour un particulier hors la catégorie ; rien du tout sans copie (pièce construite en SQL)', async () => {
      const proSansTva = await emise([L(`TEST RI SIREN ${b.suffixe()}`, 1, 10, 20)]);
      const texteSiren = await pdf(proSansTva.id, 'client sans TVA');
      assert.deepEqual(texteSiren.lignes.filter((l) => /du client :/u.test(l)), [`SIREN du client : ${b.client.siren}`]);
      assert.ok(texteSiren.lignes.includes('Catégorie d’opération : Prestation de services'), texteSiren.texte);

      const client = await particulier();
      const fp = await brouillon([L(`TEST RI part ${b.suffixe()}`, 1, 10, 20)], { client });
      await b.ok(b.modifierBrouillon(fp.id, { datePrestation: '15-03-2025' }));
      await b.emise(fp.id);
      const enBase = await b.prisma.facture.findUniqueOrThrow({ where: { id: fp.id } });
      assert.deepEqual([enBase.clientSiren, enBase.clientTvaIntra, enBase.categorieOperation], [null, null, 'S'], 'copies du particulier');
      const textePart = await pdf(fp.id, 'particulier');
      assert.equal(occurrences(textePart.lignes, (l) => /SIREN|TVA intracommunautaire/u.test(l)), 0, `particulier : aucune ligne d’identité\n${textePart.texte}`);
      assert.ok(textePart.lignes.includes('Catégorie d’opération : Prestation de services'), textePart.texte);

      const sansCopie = await emise([L(`TEST RI sans copie ${b.suffixe()}`, 1, 10, 20)]);
      const avoirSansCopie = await avoirPartiel(sansCopie.id, [L(`TEST RI sans copie avoir ${b.suffixe()}`, 1, 1, 20)]);
      await fe2c.sqlReplica([['UPDATE "Facture" SET "clientSiren" = NULL, "clientTvaIntra" = NULL, "categorieOperation" = NULL WHERE "id" = ANY($1)', [[sansCopie.id, avoirSansCopie.id]]]]);
      for (const [quoi, id] of [['facture sans copie', sansCopie.id], ['avoir sans copie', avoirSansCopie.id]]) {
        const texte = await pdf(id, quoi);
        assert.equal(occurrences(texte.lignes, (l) => /SIREN|TVA intracommunautaire|Catégorie d’opération/u.test(l)), 0, `${quoi} : ni identité ni catégorie\n${texte.texte}`);
      }
    });
  });
}
