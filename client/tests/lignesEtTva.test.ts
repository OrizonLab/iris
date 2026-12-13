import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ABSENT, ABSENTE, AIDE_UN_CAS_PAR_FACTURE, CAS_LISTE_INDISPONIBLE, PHRASE_BROUILLON, PHRASE_COPIES, SANS_OBJET, aZero,
  changementsLigne, copiesLigne, estBrouillon, ligneAvecTaux, motifLisible, phraseCasRepris, uniteEtCasEnvoyes, type LigneTva,
} from '../src/lib/lignesEtTva.ts';

// Lot FE-2b-2, écrans de l'unité et du cas de TVA à 0 % des lignes de facture (cadrage FE-2b-2 v2, § 2.2 à 2.4, § 8.1 ;
// contrat commun du lot, § 1, « lignesEtTva.ts »). Rien ici ne touche un montant : ces fonctions ne lisent que l'unité, le
// cas et ses copies (cadrage FE-2b, § 6). Options appliquées sans réponse de Nelson (FE-2b Q1 A, au plus un cas par
// facture ; Q2 B, mélange de lignes à 0 % avec et sans cas admis) : choix par défaut, à confirmer, et non décisions.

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
// 0 % sans copie (aucun cas, option FE-2b Q2 B) se lit en absences ; l'identifiant du cas seul ne produit rien (lecture
// écartée : retrouver le cas par son identifiant dans les réglages).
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
  // Une ligne à 0 % sans cas (option FE-2b Q2 B, mélange admis). Lecture écartée : « au moins une ligne porte le cas ».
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
