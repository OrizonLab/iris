import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AIDE_COMMERCIAL_DEVIS, LIBELLE_SANS_COMMERCIAL, MENTION_COMMERCIAL_VERROUILLE, commercialParDefaut, commercialVerrouille, limiteALuiMeme,
  optionsCommercialDevis, type CompteCommercial,
} from '../src/lib/commercialDevis.ts';
import { changementJournalDevis } from '../src/lib/statutsDevis.ts';
import { CHAMPS_JOURNAL, lisible } from '../src/lib/journalAdministration.ts';

// Lot (i), sous-lot I-1c : commercial du devis (réponses de Nelson du 27-12-2026 à I-1c, « Oui, obligatoire pour signer », et à
// Q-I-13, « Le commercial, lui-même seulement » : « Proposé d'office à sa création ; assistantes, direction, comptable et
// administration choisissent tout commercial actif, jusqu'à la signature. » ; issue #1080). L'écran Devis ne fait que proposer les
// choix que le serveur admet (server/src/domaines/devis/commercial.ts, prouvé par server/tests/commercial-devis.test.mjs) :
// seul le type de compte COMMERCIAL est limité à lui-même ; un commercial ne change pas le commercial qu'un autre compte a
// choisi (choix par défaut, à confirmer).

const jeanne: CompteCommercial = { id: 'u-jeanne', name: 'Jeanne Martin' };
const paul: CompteCommercial = { id: 'u-paul', name: 'Paul Durand' };
const lea: CompteCommercial = { id: 'u-lea', name: 'Léa Petit' };
const AUTRES_TYPES = ['SUPERADMIN', 'ADMIN', 'DIRECTEUR', 'ASSISTANTE_TECHNIQUE', 'DIRECTEUR_COMMERCIAL', 'ASSISTANTE_COMMERCIALE', 'COMPTABLE', 'CONDUCTEUR_TRAVAUX'];

// Écarte : un directeur commercial ou un administrateur « aussi commercial » limité à lui-même (le serveur ne limite que le type
// COMMERCIAL) ; une casse différente admise ; un compte inconnu (rôle absent) limité ou admis à tort.
test('seul le type de compte COMMERCIAL est limité à lui-même', () => {
  assert.equal(limiteALuiMeme('COMMERCIAL'), true);
  for (const role of [...AUTRES_TYPES, 'commercial', 'Commercial', '', undefined, null]) assert.equal(limiteALuiMeme(role), false, String(role));
});

// Q-I-13 : « Proposé d'office à sa création ». Écarte : un commercial proposé à un autre type de compte ; « undefined » ou une
// valeur non vide proposée sans compte connu (getCurrentUser peut arriver après le premier rendu).
test('commercial proposé d’office sur un nouveau devis : le commercial qui le crée, sinon aucun (valeur vide)', () => {
  assert.equal(commercialParDefaut('COMMERCIAL', jeanne.id), jeanne.id);
  for (const id of [undefined, null, '']) assert.equal(commercialParDefaut('COMMERCIAL', id), '', `compte ${String(id)}`);
  for (const role of [...AUTRES_TYPES, undefined, null]) assert.equal(commercialParDefaut(role, jeanne.id), '', String(role));
});

// Choix par défaut du lot : « un commercial ne retire ni ne remplace le commercial qu'un autre compte a choisi ». Écarte : le
// champ verrouillé pour son propre devis ou un devis sans commercial ; le champ verrouillé pour l'administration ; un commercial
// dont le compte n'est pas encore connu qui verrait un champ modifiable sur le devis d'un autre.
test('champ en lecture seule pour un commercial face au commercial qu’un autre a choisi, et seulement dans ce cas', () => {
  assert.equal(commercialVerrouille('COMMERCIAL', jeanne.id, paul.id), true, 'devis de Paul');
  assert.equal(commercialVerrouille('COMMERCIAL', jeanne.id, jeanne.id), false, 'son propre devis');
  assert.equal(commercialVerrouille('COMMERCIAL', jeanne.id, ''), false, 'devis sans commercial');
  assert.equal(commercialVerrouille('COMMERCIAL', undefined, paul.id), true, 'compte inconnu : verrouillé');
  for (const role of AUTRES_TYPES) assert.equal(commercialVerrouille(role, jeanne.id, paul.id), false, role);
});

// Q-I-13 : un commercial ne se voit proposer que lui-même ; les autres comptes, tous les commerciaux actifs (GET /api/commerciaux).
// Le commercial déjà choisi reste proposé s'il n'est plus dans la liste (désactivé depuis) : le formulaire renvoie sa valeur sans
// l'effacer en silence. Écarte : la liste entière proposée à un commercial ; un commercial absent de la liste lue (lecture échouée)
// à qui rien ne serait proposé ; le commercial actuel effacé ou proposé deux fois ; l'administrateur ajouté à la liste ; la liste
// lue modifiée en place.
test('options du sélecteur : le commercial seul pour lui-même, tous les commerciaux actifs pour les autres, le commercial actuel gardé même désactivé, sans doublon ni modification de la liste lue', () => {
  const commerciaux = [jeanne, paul];
  const copie = JSON.stringify(commerciaux);
  assert.deepEqual(optionsCommercialDevis('COMMERCIAL', jeanne, commerciaux, null), [jeanne], 'commercial : lui seul');
  assert.deepEqual(optionsCommercialDevis('COMMERCIAL', jeanne, [], null), [jeanne], 'commercial absent de la liste lue : lui-même');
  assert.deepEqual(optionsCommercialDevis('COMMERCIAL', jeanne, commerciaux, jeanne), [jeanne], 'son propre devis : sans doublon');
  assert.deepEqual(optionsCommercialDevis('COMMERCIAL', null, commerciaux, null), [], 'compte inconnu : aucun commercial proposé');
  for (const role of AUTRES_TYPES) {
    const autre = { id: `u-${role}`, name: `Compte ${role}` };
    assert.deepEqual(optionsCommercialDevis(role, autre, commerciaux, null), [jeanne, paul], `${role} : tous les commerciaux actifs`);
    assert.deepEqual(optionsCommercialDevis(role, autre, commerciaux, paul), [jeanne, paul], `${role} : actuel déjà proposé, sans doublon`);
    assert.deepEqual(optionsCommercialDevis(role, autre, commerciaux, lea), [jeanne, paul, lea], `${role} : actuel désactivé gardé`);
  }
  const options = optionsCommercialDevis('ADMIN', paul, commerciaux, lea);
  assert.notEqual(options, commerciaux, 'une nouvelle liste');
  assert.equal(JSON.stringify(commerciaux), copie, 'liste lue intacte');
});

test('textes du champ Commercial : aide, mention de la lecture seule et choix vide', () => {
  assert.equal(AIDE_COMMERCIAL_DEVIS, 'Le commercial de l’affaire est repris au chantier à la conversion. Un commercial ne choisit que lui-même.');
  assert.equal(MENTION_COMMERCIAL_VERROUILLE, 'Choisi par un autre compte : seuls l’administration, la direction, le comptable et les assistantes le changent.');
  assert.equal(LIBELLE_SANS_COMMERCIAL, 'Aucun commercial');
});

// Historique du devis : « Commercial : Aucun commercial → Jeanne Martin », noms figés à l'acte (entrée CHANGEMENT_COMMERCIAL du
// journal du devis) ; un changement de statut garde son rendu. Écarte : l'identifiant affiché au lieu du nom ; « null »,
// « undefined » ou l'objet brut pour un commercial absent ; l'ordre inversé ; une entrée de statut rendue comme un commercial.
test('historique du devis : changement de commercial en clair, « Aucun commercial » pour une valeur absente ; changement de statut inchangé', () => {
  const changement = (avant: unknown, apres: unknown) => changementJournalDevis({ action: 'CHANGEMENT_COMMERCIAL', avant, apres });
  assert.equal(changement({ commercialId: null, commercialNom: null }, { commercialId: jeanne.id, commercialNom: jeanne.name }), 'Commercial : Aucun commercial → Jeanne Martin');
  assert.equal(changement({ commercialId: jeanne.id, commercialNom: jeanne.name }, { commercialId: paul.id, commercialNom: paul.name }), 'Commercial : Jeanne Martin → Paul Durand');
  assert.equal(changement({ commercialId: paul.id, commercialNom: paul.name }, { commercialId: null, commercialNom: null }), 'Commercial : Paul Durand → Aucun commercial');
  for (const absent of [undefined, null, {}, { commercialNom: '' }, { commercialNom: 3 }, { commercialId: jeanne.id }, 'Jeanne Martin']) {
    assert.equal(changement(absent, { commercialNom: paul.name }), 'Commercial : Aucun commercial → Paul Durand', JSON.stringify(absent));
  }
  assert.equal(changementJournalDevis({ action: 'CHANGEMENT_STATUT', avant: { statut: 'BROUILLON' }, apres: { statut: 'ENVOYE' } }), 'Brouillon → Envoyé');
  assert.equal(changementJournalDevis({ action: 'CHANGEMENT_STATUT', avant: { commercialNom: jeanne.name }, apres: { statut: 'ACCEPTE' } }), '— → Accepté', 'une entrée de statut ne lit pas de commercial');
});

// Journal d'administration (réglages des commissions, type REMUNERATION) : le champ en clair, sa valeur « oui » ou « non ».
test('journal d’administration : réglage « Commercial obligatoire pour signer un devis », valeurs oui ou non', () => {
  assert.equal(CHAMPS_JOURNAL.commercialObligatoireDevis, 'Commercial obligatoire pour signer un devis');
  assert.equal(lisible(true, 'commercialObligatoireDevis'), 'oui');
  assert.equal(lisible(false, 'commercialObligatoireDevis'), 'non');
});
