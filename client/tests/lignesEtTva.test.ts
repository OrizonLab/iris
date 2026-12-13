import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ABSENT, ABSENTE, AIDE_UN_CAS_PAR_FACTURE, CAS_LISTE_INDISPONIBLE, PHRASE_BROUILLON, PHRASE_COPIES, SANS_OBJET, SIGNAL_MELANGE_CAS, aZero,
  changementsLigne, copiesLigne, estBrouillon, ligneAvecTaux, lignesAZeroMelees, motifLisible, phraseCasRepris, uniteEtCasEnvoyes, type LigneTva,
} from '../src/lib/lignesEtTva.ts';

// Lot FE-2b-2, écrans de l'unité et du cas de TVA à 0 % des lignes de facture (cadrage FE-2b-2 v2, § 2.2 à 2.4, § 8.1 ;
// contrat commun du lot, § 1, « lignesEtTva.ts »). Rien ici ne touche un montant : ces fonctions ne lisent que l'unité, le
// cas et ses copies (cadrage FE-2b, § 6). Option appliquée sans réponse de Nelson : FE-2b Q1 A, au plus un cas par facture
// (choix par défaut, à confirmer). FE-2b Q2 : réponse A de Nelson du 13-12-2026 (« Q2:A ») ; correctif FE-2b Q2 A (cadrage
// v2 du 13-12-2026, § 2.2 et § 5) : le serveur refuse l'émission d'une facture dont les lignes à 0 % mêlent lignes avec et
// sans cas, et le panneau d'un brouillon mêlé le signale (MQ-2, choix d'affichage par défaut, à confirmer) ; une pièce mêlée
// déjà émise ne peut l'avoir été qu'avant le correctif (sans portée faute de données réelles, règle 4).

const AE = {
  casTvaZeroId: 'cas-ae', tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE',
  tvaMotifTexte: 'Autoliquidation, article 283-2 nonies du CGI', tvaMention: 'Autoliquidation : TVA due par le preneur',
};
const ligne = (champs: Partial<LigneTva>): LigneTva => ({ id: 'l1', designation: 'Main-d’œuvre', quantite: 2, tauxTva: 20, unite: null, ...champs });
const valeurs = (copies: { libelle: string; valeur: string }[]) => copies.map((copie) => [copie.libelle, copie.valeur]);

// Cadrage, § 2.2 (N5, lecture impossible des cas actifs) et § 2.3 (phrase d'en-tête du panneau) : textes exacts, apostrophe
// typographique (contrat, en tête).
test('les textes du panneau, du nouveau brouillon et des absences sont ceux du cadrage, en apostrophe typographique', () => {
  assert.equal(ABSENTE, 'Non renseignée');
  assert.equal(ABSENT, 'Non renseigné');
  assert.equal(SANS_OBJET, 'Sans objet');
  assert.equal(AIDE_UN_CAS_PAR_FACTURE, 'Une facture porte au plus un cas de TVA à 0 % : pour changer de cas, retirez d’abord le cas des autres lignes.');
  assert.equal(PHRASE_BROUILLON, 'Unité et cas de TVA à 0 % modifiables tant que la pièce est un brouillon ; ils sont copiés à l’émission.');
  assert.equal(PHRASE_COPIES, 'Données copiées à l’émission : une modification ultérieure des réglages ne les change pas.');
  assert.equal(CAS_LISTE_INDISPONIBLE, 'Liste des cas de TVA à 0 % indisponible : actualisez avant de choisir un cas.');
  for (const texte of [AIDE_UN_CAS_PAR_FACTURE, PHRASE_BROUILLON, PHRASE_COPIES]) assert.ok(!texte.includes('\''), texte);
});

// Cadrage, § 2.3 (N7) : seul le statut BROUILLON ouvre la modification ; émise, réglée ou annulée se lisent en copies.
test('seule une pièce au statut BROUILLON est un brouillon ; émise, réglée ou annulée se lisent en copies', () => {
  assert.equal(estBrouillon({ statut: 'BROUILLON' }), true);
  for (const statut of ['EMISE', 'REGLEE', 'ANNULEE', 'brouillon', '']) assert.equal(estBrouillon({ statut }), false, statut);
});

// Contrat, § 1, et message de Claude Code du lot : le taux se lit comme l'écran l'envoie (virgule admise, nombreFr) ; une
// saisie vide ou illisible ne vaut pas 0. Lectures écartées : Number('') === 0 (une ligne sans taux traitée comme à 0 %) ;
// parseFloat('0abc') === 0 ; '0,0' illisible faute de lire la virgule.
test('une TVA vaut 0 % en nombre ou en saisie (« 0 », « 0,0 », « 0.00 ») ; une saisie vide ou illisible ne vaut pas 0', () => {
  for (const taux of [0, '0', '0,0', '0.00', ' 0 ']) assert.equal(aZero(taux), true, String(taux));
  for (const taux of [20, 5.5, '20', '5,5', '10.0', '', '   ', 'abc', '0abc', null, undefined]) assert.equal(aZero(taux), false, String(taux));
});

// Cadrage, § 2.3, « Motif » : son texte, sinon « Code VATEX » suivi du code ; « Sans objet » pour un cas Z (BR-Z-10) ;
// « Non renseigné » sinon (masculin : le motif).
test('le motif se lit par son texte, sinon « Code VATEX » et le code, « Sans objet » pour un cas Z, « Non renseigné » sinon', () => {
  assert.equal(motifLisible(AE), 'Autoliquidation, article 283-2 nonies du CGI');
  assert.equal(motifLisible({ tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE', tvaMotifTexte: null }), 'Code VATEX VATEX-EU-AE');
  assert.equal(motifLisible({ tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE', tvaMotifTexte: '  ' }), 'Code VATEX VATEX-EU-AE');
  assert.equal(motifLisible({ tvaCategorie: 'Z', tvaMotifCode: null, tvaMotifTexte: null }), 'Sans objet');
  assert.equal(motifLisible({ tvaCategorie: 'E', tvaMotifCode: null, tvaMotifTexte: null }), 'Non renseigné');
  assert.equal(motifLisible({ tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null }), 'Non renseigné');
});

// Cadrage, § 2.3 et MB-9 : sur une pièce qui n'est pas un brouillon, l'unité et le code d'unité pour toutes les lignes ; la
// catégorie, le code VATEX, le motif et la mention pour les seules lignes à 0 % (une ligne à 5,5, 10 ou 20 % n'a pas de
// catégorie enregistrée : l'afficher « Non renseignée » ferait croire à un manque). Lecture écartée : quatre champs de TVA
// « Non renseignée » sous une ligne à 20 %.
test('copies d’une ligne à 5,5 ou 20 % : l’unité et le code d’unité seuls, avec leurs absences au bon genre', () => {
  assert.deepEqual(valeurs(copiesLigne(ligne({ tauxTva: 20, unite: 'heure', uniteCode: 'HUR' }))), [['Unité', 'heure'], ['Code d’unité', 'HUR']]);
  assert.deepEqual(valeurs(copiesLigne(ligne({ tauxTva: '5.5', unite: null, uniteCode: null }))), [['Unité', 'Non renseignée'], ['Code d’unité', 'Non renseigné']]);
  // Une unité sans correspondance n'a pas de code ; une unité faite d'espaces est absente.
  assert.deepEqual(valeurs(copiesLigne(ligne({ tauxTva: '20', unite: 'forfait', uniteCode: null }))), [['Unité', 'forfait'], ['Code d’unité', 'Non renseigné']]);
  assert.deepEqual(valeurs(copiesLigne(ligne({ tauxTva: 10, unite: '  ' }))), [['Unité', 'Non renseignée'], ['Code d’unité', 'Non renseigné']]);
});

test('copies d’une ligne à 0 % portant un cas AE : catégorie « libellé (code) », code VATEX, motif et mention copiés', () => {
  assert.deepEqual(valeurs(copiesLigne(ligne({ tauxTva: 0, unite: 'heure', uniteCode: 'HUR', ...AE }))), [
    ['Unité', 'heure'],
    ['Code d’unité', 'HUR'],
    ['Catégorie de TVA', 'Autoliquidation (AE)'],
    ['Code VATEX', 'VATEX-EU-AE'],
    ['Motif', 'Autoliquidation, article 283-2 nonies du CGI'],
    ['Mention', 'Autoliquidation : TVA due par le preneur'],
  ]);
  // Taux rendu en texte par l'API (« 0.00 ») : la ligne est à 0 %.
  assert.equal(copiesLigne(ligne({ tauxTva: '0.00', ...AE })).length, 6);
});

// Cadrage, § 2.3 et MB-9 (N-a du contrôle sur la v2) : « Sans objet » pour le code VATEX et le motif d'un cas Z.
test('copies d’une ligne à 0 % portant un cas Z : code VATEX et motif « Sans objet », jamais « Non renseigné »', () => {
  assert.deepEqual(valeurs(copiesLigne(ligne({
    tauxTva: '0', casTvaZeroId: 'cas-z', tvaCategorie: 'Z', tvaMotifCode: null, tvaMotifTexte: null, tvaMention: 'Taux zéro',
  }))).slice(2), [['Catégorie de TVA', 'Taux zéro (Z)'], ['Code VATEX', 'Sans objet'], ['Motif', 'Sans objet'], ['Mention', 'Taux zéro']]);
});

// Cadrage, § 2.3 : les données sont lues dans les copies figées de la ligne, jamais dans les réglages du jour. Une ligne à
// 0 % sans copie (aucun cas : pièce sans aucun cas, ou pièce mêlée émise avant le correctif FE-2b Q2 A) se lit en absences ;
// l'identifiant du cas seul ne produit rien (lecture écartée : retrouver le cas par son identifiant dans les réglages).
test('copies d’une ligne à 0 % sans copie : absences au bon genre, même si la ligne garde l’identifiant d’un cas', () => {
  const attendu = [
    ['Unité', 'Non renseignée'], ['Code d’unité', 'Non renseigné'], ['Catégorie de TVA', 'Non renseignée'],
    ['Code VATEX', 'Non renseigné'], ['Motif', 'Non renseigné'], ['Mention', 'Non renseignée'],
  ];
  assert.deepEqual(valeurs(copiesLigne(ligne({ tauxTva: 0 }))), attendu);
  assert.deepEqual(valeurs(copiesLigne(ligne({ tauxTva: 0, casTvaZeroId: 'cas-ae', tvaCategorie: null, tvaMotifCode: null, tvaMotifTexte: null, tvaMention: null }))), attendu);
  // Copies d'une pièce émise avant un changement du cas : ce sont elles qui s'affichent.
  const ancienne = copiesLigne(ligne({ tauxTva: 0, ...AE, tvaMention: 'Autoliquidation (mention de l’émission)' }));
  assert.equal(ancienne.find((copie) => copie.libelle === 'Mention')?.valeur, 'Autoliquidation (mention de l’émission)');
});

// Cadrage, § 2.3 (champs changés seuls) et contrat : le PATCH d'une ligne de brouillon ne porte que les champs changés ; un
// texte vide après nettoyage vaut null ; rien à envoyer si rien ne change (le serveur refuserait une ligne inchangée).
// Lectures écartées : corps complet à chaque envoi ; '' envoyé au lieu de null ; « heure » ≠ « heure » entouré d'espaces.
test('changements d’une ligne de brouillon : seuls les champs changés, vides → null, rien si la saisie ne change rien', () => {
  const avant = { unite: 'heure', casTvaZeroId: 'cas-ae' };
  assert.equal(changementsLigne(avant, { unite: 'heure', casTvaZeroId: 'cas-ae' }), null);
  assert.equal(changementsLigne(avant, { unite: '  heure ', casTvaZeroId: ' cas-ae ' }), null);
  assert.equal(changementsLigne({ unite: null, casTvaZeroId: null }, { unite: '', casTvaZeroId: '' }), null);
  assert.equal(changementsLigne({ unite: null, casTvaZeroId: null }, { unite: '   ', casTvaZeroId: '' }), null);
  assert.deepEqual(changementsLigne(avant, { unite: 'h', casTvaZeroId: 'cas-ae' }), { unite: 'h' });
  assert.deepEqual(changementsLigne(avant, { unite: '  ', casTvaZeroId: 'cas-ae' }), { unite: null });
  assert.deepEqual(changementsLigne(avant, { unite: 'heure', casTvaZeroId: '' }), { casTvaZeroId: null });
  assert.deepEqual(changementsLigne({ unite: null, casTvaZeroId: null }, { unite: ' jour ', casTvaZeroId: 'cas-k' }), { unite: 'jour', casTvaZeroId: 'cas-k' });
  assert.deepEqual(changementsLigne(avant, { unite: 'heure', casTvaZeroId: 'cas-z' }), { casTvaZeroId: 'cas-z' });
});

// Cadrage, § 2.2 (corps du brouillon : vides → null, cas seulement sur une ligne à 0 %, REFUS_CAS_TAUX sinon) et contrat.
test('unité et cas d’une ligne du nouveau brouillon : vides → null ; le cas n’est envoyé que sur une ligne à 0 %', () => {
  assert.deepEqual(uniteEtCasEnvoyes({ unite: ' heure ', casTvaZeroId: 'cas-ae', tauxTva: '0' }), { unite: 'heure', casTvaZeroId: 'cas-ae' });
  assert.deepEqual(uniteEtCasEnvoyes({ unite: 'heure', casTvaZeroId: 'cas-ae', tauxTva: '0,0' }), { unite: 'heure', casTvaZeroId: 'cas-ae' });
  // Lecture écartée : envoyer le cas d'une ligne qui n'est plus à 0 % (le serveur refuserait tout le brouillon).
  assert.deepEqual(uniteEtCasEnvoyes({ unite: 'heure', casTvaZeroId: 'cas-ae', tauxTva: '20' }), { unite: 'heure', casTvaZeroId: null });
  assert.deepEqual(uniteEtCasEnvoyes({ unite: 'heure', casTvaZeroId: 'cas-ae', tauxTva: '5,5' }), { unite: 'heure', casTvaZeroId: null });
  assert.deepEqual(uniteEtCasEnvoyes({ unite: 'heure', casTvaZeroId: 'cas-ae', tauxTva: '' }), { unite: 'heure', casTvaZeroId: null });
  assert.deepEqual(uniteEtCasEnvoyes({ unite: '', casTvaZeroId: '', tauxTva: '0' }), { unite: null, casTvaZeroId: null });
  assert.deepEqual(uniteEtCasEnvoyes({ unite: '   ', casTvaZeroId: '  ', tauxTva: '0' }), { unite: null, casTvaZeroId: null });
  assert.deepEqual(uniteEtCasEnvoyes({ tauxTva: '0' }), { unite: null, casTvaZeroId: null });
});

// Cadrage, § 2.2 (« cas vidé quand la TVA quitte 0 ») et contrat : le reste de la ligne est conservé ; la saisie d'origine
// n'est pas modifiée.
test('changer la TVA d’une ligne saisie vide son cas quand elle ne vaut plus 0, et le garde sinon', () => {
  const saisie = { designation: 'Pose', quantite: '2', prixUnitaireHt: '45', tauxTva: '0', unite: 'heure', casTvaZeroId: 'cas-ae' };
  assert.deepEqual(ligneAvecTaux(saisie, '20'), { ...saisie, tauxTva: '20', casTvaZeroId: '' });
  assert.deepEqual(ligneAvecTaux(saisie, '5.5'), { ...saisie, tauxTva: '5.5', casTvaZeroId: '' });
  assert.deepEqual(ligneAvecTaux(saisie, '0'), saisie);
  assert.deepEqual(ligneAvecTaux({ ...saisie, tauxTva: '20', casTvaZeroId: '' }, '0'), { ...saisie, tauxTva: '0', casTvaZeroId: '' });
  assert.equal(saisie.casTvaZeroId, 'cas-ae');
  assert.equal(saisie.tauxTva, '0');
});

// Cadrage, § 2.4 (N6, T3 ; même critère que le serveur, lignesTva.ts, M-6) : la phrase de l'avoir partiel ne paraît que si la
// facture d'origine a au moins une ligne à 0 % ; elle reprend le cas quand toutes ses lignes à 0 % portent le même cas non
// nul, d'après les copies de la première ligne à 0 % ; sinon « Cas de TVA à 0 % : Non renseigné. ».
test('phrase de l’avoir partiel : le cas repris quand toutes les lignes à 0 % portent le même cas, d’après la première ligne à 0 %', () => {
  const lignes = [
    ligne({ id: 'a', tauxTva: 20, unite: 'heure' }),
    ligne({ id: 'b', tauxTva: '0.00', ...AE }),
    ligne({ id: 'c', tauxTva: 0, ...AE }),
  ];
  // Lecture écartée : exiger le cas sur toutes les lignes, y compris celle à 20 %.
  assert.equal(phraseCasRepris(lignes), 'Une ligne à 0 % reprend le cas de TVA à 0 % de la facture : Autoliquidation (AE) — Autoliquidation : TVA due par le preneur.');
  assert.equal(
    phraseCasRepris([ligne({ tauxTva: 0, ...AE, tvaMention: null })]),
    'Une ligne à 0 % reprend le cas de TVA à 0 % de la facture : Autoliquidation (AE) — Non renseignée.',
  );
});

test('phrase de l’avoir partiel : « Non renseigné » si une ligne à 0 % n’a pas de cas ou en porte un autre ; aucune phrase sans ligne à 0 %', () => {
  const cas = ligne({ id: 'b', tauxTva: 0, ...AE });
  const NON = 'Cas de TVA à 0 % : Non renseigné.';
  // Une ligne à 0 % sans cas (pièce mêlée émise avant le correctif FE-2b Q2 A, qui refuse depuis ce mélange). Lecture écartée :
  // « au moins une ligne porte le cas ».
  assert.equal(phraseCasRepris([cas, ligne({ id: 'c', tauxTva: 0 })]), NON);
  assert.equal(phraseCasRepris([ligne({ id: 'c', tauxTva: 0 }), cas]), NON);
  // Deux cas différents (pièce antérieure à la règle d'un cas par facture).
  assert.equal(phraseCasRepris([cas, ligne({ id: 'd', tauxTva: 0, ...AE, casTvaZeroId: 'cas-k', tvaCategorie: 'K' })]), NON);
  // Aucune ligne à 0 % ne porte de cas. Lecture écartée : aucune phrase.
  assert.equal(phraseCasRepris([ligne({ tauxTva: 0 }), ligne({ id: 'e', tauxTva: '0,0' })]), NON);
  // Aucune ligne à 0 % : aucune phrase.
  assert.equal(phraseCasRepris([ligne({ tauxTva: 20 }), ligne({ id: 'f', tauxTva: '5.5' })]), null);
  assert.equal(phraseCasRepris([]), null);
});

// --- Correctif FE-2b Q2 A (cadrage v2 du 13-12-2026, § 2.2, critère 5 du § 4, § 5 « Unitaires du client ») ---
// Signal du panneau d'un brouillon mêlé (MQ-2, choix d'affichage par défaut, à confirmer) : texte exact du cadrage, apostrophe
// typographique.
test('signal du brouillon mêlé : texte exact du cadrage (MQ-2), en apostrophe typographique', () => {
  assert.equal(SIGNAL_MELANGE_CAS, 'L’émission sera refusée : choisissez le même cas sur chacune des lignes à 0 %.');
  assert.ok(!SIGNAL_MELANGE_CAS.includes('\''), SIGNAL_MELANGE_CAS);
});

// lignesAZeroMelees, sur les lignes enregistrées : vrai quand les lignes à 0 % mêlent lignes avec et sans cas, quel que soit
// l'ordre ; faux pour des lignes à 0 % toutes au même cas, toutes sans cas, des lignes taxées seules, ou aucune ligne. Le taux
// se lit comme l'écran le reçoit ou le saisit (aZero : nombre, « 0.00 », « 0,0 »). Lectures écartées : une ligne taxée sans
// cas comptée dans le mélange ; un taux vide ou illisible lu comme 0 % ; le mélange lu sur la seule première ligne à 0 % ; un
// identifiant de cas absent (champ omis) compté comme un cas.
const L0 = (champs: Partial<LigneTva>) => ({ tauxTva: 0 as LigneTva['tauxTva'], casTvaZeroId: null as string | null | undefined, ...champs });
test('lignes à 0 % mêlées : avec et sans cas, dans un ordre ou dans l’autre ; ni des lignes toutes au même cas, ni toutes sans cas, ni des lignes taxées seules', () => {
  const avec = L0({ casTvaZeroId: 'cas-ae' });
  const sans = L0({});
  assert.equal(lignesAZeroMelees([avec, sans]), true, 'cas d’abord');
  assert.equal(lignesAZeroMelees([sans, L0({ tauxTva: 20 }), avec]), true, 'sans cas d’abord, ligne taxée entre les deux');
  assert.equal(lignesAZeroMelees([avec, avec, L0({ tauxTva: '0.00' })]), true, 'taux en texte rendu par l’API');
  assert.equal(lignesAZeroMelees([L0({ tauxTva: '0,0', casTvaZeroId: 'cas-ae' }), L0({ casTvaZeroId: undefined })]), true, 'taux saisi à virgule ; identifiant omis = sans cas');
  assert.equal(lignesAZeroMelees([avec, L0({ tauxTva: 20 }), avec]), false, 'toutes au même cas');
  assert.equal(lignesAZeroMelees([sans, L0({ tauxTva: '0.00' }), L0({ tauxTva: 20 })]), false, 'toutes sans cas');
  assert.equal(lignesAZeroMelees([L0({ tauxTva: 20 }), L0({ tauxTva: '5,5' })]), false, 'lignes taxées seules');
  assert.equal(lignesAZeroMelees([avec, L0({ tauxTva: 20 }), L0({ tauxTva: '5.5' })]), false, 'ligne taxée sans cas à côté du cas');
  assert.equal(lignesAZeroMelees([avec, L0({ tauxTva: '' }), L0({ tauxTva: '0abc' }), L0({ tauxTva: '   ' })]), false, 'taux vide ou illisible : pas une ligne à 0 %');
  assert.equal(lignesAZeroMelees([]), false, 'aucune ligne');
});

// Copie de lignesAZeroMelees du serveur (server/src/domaines/factures/lignesTva.ts, que le client ne peut importer : il importe
// @prisma/client), comparée à sa source comme enTeteFacture.test.ts : le corps de la fonction du serveur est relevé et joué,
// avec un aZero au sens du serveur (nombre, ou décimal Prisma par isZero), sur les mêmes lignes que la copie du client. Une
// règle changée d'un côté sans l'autre fait échouer le test. Le serveur reçoit des identifiants nuls (Prisma), jamais omis.
const racineServeur = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server');
const LIGNES_TVA = readFileSync(path.join(racineServeur, 'src/domaines/factures/lignesTva.ts'), 'utf8');
test('lignesAZeroMelees du client donne, ligne pour ligne, le résultat de celle du serveur (corps relevé dans ses sources)', () => {
  const trouvee = LIGNES_TVA.match(/export function lignesAZeroMelees\([^)]*\)[^{]*\{\n([\s\S]*?)\n\}/);
  assert.ok(trouvee, 'fonction lignesAZeroMelees relevée dans les sources du serveur');
  type LigneServeur = { tauxTva: number | { isZero: () => boolean }; casTvaZeroId: string | null };
  const duServeur = new Function('lignes', 'aZero', trouvee[1]) as (lignes: LigneServeur[], aZero: (t: LigneServeur['tauxTva']) => boolean) => boolean;
  const aZeroServeur = (t: LigneServeur['tauxTva']) => (typeof t === 'number' ? t === 0 : t.isZero());
  const decimal = (valeur: number) => ({ isZero: () => valeur === 0 });
  const jeux: [string, { taux: number; cas: string | null }[]][] = [
    ['cas puis sans cas', [{ taux: 0, cas: 'a' }, { taux: 0, cas: null }]],
    ['sans cas puis cas, ligne taxée entre', [{ taux: 0, cas: null }, { taux: 20, cas: null }, { taux: 0, cas: 'a' }]],
    ['toutes au même cas', [{ taux: 0, cas: 'a' }, { taux: 20, cas: null }, { taux: 0, cas: 'a' }]],
    ['toutes sans cas', [{ taux: 0, cas: null }, { taux: 0, cas: null }]],
    ['taxées seules', [{ taux: 20, cas: null }, { taux: 5.5, cas: null }]],
    ['cas et ligne taxée sans cas', [{ taux: 0, cas: 'a' }, { taux: 10, cas: null }]],
    ['deux cas et une ligne sans cas', [{ taux: 0, cas: 'a' }, { taux: 0, cas: 'k' }, { taux: 0, cas: null }]],
    ['aucune ligne', []],
  ];
  for (const [quoi, lignes] of jeux) {
    const client = lignesAZeroMelees(lignes.map((l) => ({ tauxTva: l.taux, casTvaZeroId: l.cas })));
    assert.equal(duServeur(lignes.map((l) => ({ tauxTva: l.taux, casTvaZeroId: l.cas })), aZeroServeur), client, `${quoi} : taux en nombres`);
    assert.equal(duServeur(lignes.map((l) => ({ tauxTva: decimal(l.taux), casTvaZeroId: l.cas })), aZeroServeur), client, `${quoi} : taux en décimaux`);
    // Le client lit aussi le taux en texte (« 0.00 », rendu par l'API) : même résultat.
    assert.equal(lignesAZeroMelees(lignes.map((l) => ({ tauxTva: l.taux.toFixed(2), casTvaZeroId: l.cas }))), client, `${quoi} : taux en texte`);
  }
  // Préalable : les jeux départagent (les deux résultats sont représentés).
  assert.deepEqual([...new Set(jeux.map(([, lignes]) => lignesAZeroMelees(lignes.map((l) => ({ tauxTva: l.taux, casTvaZeroId: l.cas })))))].sort(), [false, true]);
});
