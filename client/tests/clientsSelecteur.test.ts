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

// Lot C-b de la conservation (cadrage, point 10, B7, et « Interfaces fixées » : « cheminClientsSelecteur(q?, desactives?) : second
// paramètre facultatif qui ajoute actif=false (la route rend alors les seuls clients désactivés) »). Le gel en cas de litige se
// pose aussi sur un client désactivé. L'ordre de vue et d'actif n'est pas fixé ; q reste en tête (N3). Lectures écartées : actif
// ajouté sans le second paramètre, ou avec false (le sélecteur de Devis et Factures proposerait des clients désactivés) ; « actif=0 »
// ou « actif=non », que la route ne lit pas ; q déplacé après les autres paramètres ; un « actif=true » glissé dans la recherche qui
// l'emporterait (une seule valeur d'actif, « false »).
const parametresTries = (chemin: string) => {
  const { chemin: route, parametres } = lire(chemin);
  return { route, tete: parametres[0], reste: parametres.slice(parametres[0]?.[0] === 'q' ? 1 : 0).sort(([a], [b]) => a.localeCompare(b)) };
};
test('cheminClientsSelecteur(q, true) cherche parmi les clients désactivés : vue=selecteur et actif=false, q toujours en tête et relu tel quel ; sans second paramètre ou à false, chemin inchangé', () => {
  for (const q of [undefined, '']) {
    const chemin = cheminClientsSelecteur(q, true);
    assert.ok(chemin.startsWith('/clients?'), chemin);
    assert.deepEqual(parametresTries(chemin).route, '/api/clients');
    assert.deepEqual(lire(chemin).parametres.sort(([a], [b]) => a.localeCompare(b)), [['actif', 'false'], ['vue', 'selecteur']], `${JSON.stringify(q)} : liste des désactivés, sans q`);
  }
  for (const texte of ['Dupont', 'Société Dupont & Fils', 'x&actif=true', 'Atelier #2', '100 %']) {
    const chemin = cheminClientsSelecteur(texte, true);
    assert.ok(chemin.startsWith('/clients?q='), `${texte} : q en tête (${chemin})`);
    const lu = parametresTries(chemin);
    assert.deepEqual([lu.route, lu.tete, lu.reste], ['/api/clients', ['q', texte], [['actif', 'false'], ['vue', 'selecteur']]], `${texte} : relu tel quel, un seul actif, à false`);
  }
  assert.equal(cheminClientsSelecteur(undefined, false), '/clients?vue=selecteur');
  assert.equal(cheminClientsSelecteur('', false), '/clients?vue=selecteur');
  assert.equal(cheminClientsSelecteur('Dupont', false), '/clients?q=Dupont&vue=selecteur');
  assert.equal(cheminClientsSelecteur('Dupont'), '/clients?q=Dupont&vue=selecteur');
});
