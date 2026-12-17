import assert from 'node:assert/strict';
import test from 'node:test';
import { cheminClientsSelecteur } from '../src/lib/clientsSelecteur.ts';

// Lot « Sélecteur de clients commun pour Devis et Factures » (#139). Cadrage, périmètre 2 : `SelecteurClient` demande
// `vue=selecteur` (réponse allégée de GET /api/clients, identifiant et raison sociale seuls ; choix C1, par défaut, à
// confirmer) pour la liste initiale et pour la recherche. Note N3 du contrôle de cohérence du cadrage : `q` est en tête
// (`/clients?q=…&vue=selecteur`), pour que les filtres d'URL des parcours (`'**/api/clients?q=*'`) et de l'outil de
// comparaison du rendu (`includes('/api/clients?q=')`) voient toujours la recherche. Le chemin est relatif à `/api`
// (apiFetch le préfixe).

// Lecture d'un chemin rendu : chemin, puis paramètres dans l'ordre de la chaîne, décodés comme le serveur les lit.
const lire = (chemin: string) => {
  const url = new URL(`/api${chemin}`, 'http://iris.test');
  return { chemin: url.pathname, parametres: [...url.searchParams.entries()] };
};

test('cheminClientsSelecteur sans recherche : liste initiale en vue allégée, « /clients?vue=selecteur », sans paramètre q (absent ou vide)', () => {
  assert.equal(cheminClientsSelecteur(), '/clients?vue=selecteur');
  // Recherche vide : liste initiale, et non une recherche « q= » qui rendrait la même liste sous un autre filtre d'URL.
  assert.equal(cheminClientsSelecteur(''), '/clients?vue=selecteur');
  assert.deepEqual(lire(cheminClientsSelecteur()), { chemin: '/api/clients', parametres: [['vue', 'selecteur']] });
});

// Écarte : `vue` en tête (`/clients?vue=selecteur&q=…`, que `'**/api/clients?q=*'` ne voit plus, N3) ; `q` non encodé
// (une esperluette, un dièse ou un « + » couperaient ou changeraient la recherche, ou ajouteraient un paramètre `vue`) ;
// `vue` oubliée dans la recherche (fiche entière de 200 clients) ; une seconde valeur de `vue`.
test('cheminClientsSelecteur avec une recherche : q en tête, encodé, puis vue=selecteur ; le texte cherché est relu tel quel, même avec « & », « # », « + », « / », « ? », espaces, accents et « &vue=complete »', () => {
  assert.equal(cheminClientsSelecteur('Dupont'), '/clients?q=Dupont&vue=selecteur');
  assert.equal(cheminClientsSelecteur('Société Dupont & Fils'), '/clients?q=Soci%C3%A9t%C3%A9%20Dupont%20%26%20Fils&vue=selecteur');
  assert.equal(cheminClientsSelecteur('123 456 789'), '/clients?q=123%20456%20789&vue=selecteur');
  for (const texte of ['Dupont', 'Société Dupont & Fils', 'a+b', 'Atelier #2', 'Lyon/Villeurbanne', 'Qui ? Quoi', '  espaces  ', 'x&vue=complete', '100 %']) {
    const chemin = cheminClientsSelecteur(texte);
    assert.ok(chemin.startsWith('/clients?q='), `${texte} : q en tête (${chemin})`);
    assert.ok(chemin.endsWith('&vue=selecteur'), `${texte} : vue=selecteur en dernier (${chemin})`);
    assert.deepEqual(lire(chemin), { chemin: '/api/clients', parametres: [['q', texte], ['vue', 'selecteur']] }, `${texte} : relu tel quel, une seule vue`);
  }
});
