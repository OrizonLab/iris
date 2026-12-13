import assert from 'node:assert/strict';
import test from 'node:test';
import { LIBELLES_CATEGORIES_CAS, libelleCategorie } from '../src/lib/categoriesTva.ts';
import {
  LIBELLES_CATEGORIES_CAS as LIBELLES_CATEGORIES_CAS_SERVEUR, libelleCategorie as libelleCategorieServeur, listesOfficielles,
} from '../../server/src/domaines/tvaZeroUnites/metier.ts';

// Lot FE-2b-2, écrans de l'unité et du cas de TVA à 0 % (cadrage FE-2b-2 v2, § 2.5 et § 8.1, D8 ; contrat commun du lot,
// § 1, « categoriesTva.ts ») : le client garde une copie exacte des libellés des catégories d'un cas, parce que l'assistante
// technique, qui ne lit pas /api/listes-officielles, en a besoin pour le panneau « Lignes et TVA ». Comme pour les pays
// (identiteClient.test.ts), la copie est comparée au serveur : une catégorie ajoutée ou renommée d'un seul côté fait échouer
// ce test. Une catégorie s'affiche toujours « libellé (code) », jamais par son code seul (contrôle C4 du cadrage FE-2b).

test('la copie des libellés des catégories de TVA d’un cas est celle du serveur, clés, ordre et libellés compris', () => {
  assert.deepEqual(Object.entries(LIBELLES_CATEGORIES_CAS), Object.entries(LIBELLES_CATEGORIES_CAS_SERVEUR));
  // Les six catégories d'un cas, sans S (taux non nul, refusée pour un cas : D12).
  assert.deepEqual(Object.keys(LIBELLES_CATEGORIES_CAS), ['E', 'AE', 'K', 'G', 'O', 'Z']);
  assert.ok(!('S' in LIBELLES_CATEGORIES_CAS));
  // Les libellés que rend GET /api/listes-officielles sont les mêmes : l'administration et l'assistante lisent le même nom.
  assert.deepEqual(
    listesOfficielles().categories.map((categorie) => [categorie.code, categorie.libelle]),
    Object.entries(LIBELLES_CATEGORIES_CAS),
  );
});

test('une catégorie se lit « libellé (code) », comme au serveur, jamais par son code seul ; un code inconnu reste lisible', () => {
  assert.equal(libelleCategorie('AE'), 'Autoliquidation (AE)');
  assert.equal(libelleCategorie('Z'), 'Taux zéro (Z)');
  for (const code of [...Object.keys(LIBELLES_CATEGORIES_CAS_SERVEUR), 'S', 'XX', '']) {
    assert.equal(libelleCategorie(code), libelleCategorieServeur(code), code);
  }
  for (const code of Object.keys(LIBELLES_CATEGORIES_CAS)) {
    // Lecture écartée : le code seul, ou le libellé sans son code.
    assert.notEqual(libelleCategorie(code), code);
    assert.ok(libelleCategorie(code).endsWith(` (${code})`), code);
    assert.ok(libelleCategorie(code).startsWith(LIBELLES_CATEGORIES_CAS[code]), code);
  }
});
