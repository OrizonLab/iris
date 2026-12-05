import assert from 'node:assert/strict';
import test from 'node:test';
import { regleTvaDuTaux, type RegleTvaAffichee } from '../src/lib/reglesTva.ts';

// Lot « TVA aux taux réels » (#656, réponse de Nelson du 04-12-2026, option A). Cadrage, périmètre 2 (N5 du contrôle de #739) : sur
// l'écran Plan comptable, la règle courante du taux saisi est cherchée par la valeur du taux (« 5,50 » ou « 5.5 » valent 5,5), et non
// par son texte : une saisie « 5,50 » face à une règle à 5,5 % est un remappage (version envoyée, libellé « Motif du remappage
// TVA »), pas une création. La saisie est lue comme le serveur (trois chiffres, deux décimales au plus, virgule ou point) : une saisie
// illisible n'a aucune règle courante. Le taux légal reste contrôlé par le serveur seul (commun/tva.ts).
// Mutants tués, chacun par un cas au moins : comparaison au texte (« 5,50 », « 05,5 », « 20,0 »), lecture sans contrôle de la forme
// (« », « 1e1 », « 0x14 », « 5,500 » : Number les lirait 0, 10, 20 ou 5,5), 0 pris pour une absence de taux (« 0 », « 0,00 »),
// taux arrondi ou tronqué (« 5,51 », « 10,5 »), espaces de bord non retirés (« 5,5 »).

const mise = '2026-12-04T08:00:00.000Z';
const regles: (RegleTvaAffichee & { compte: { code: string } })[] = [
  { taux: 0, compteId: 'compte-0', updatedAt: mise, compte: { code: '445700' } },
  { taux: 5.5, compteId: 'compte-55', updatedAt: mise, compte: { code: '445711' } },
  // Taux reçu en texte (Decimal sérialisé) : comparé à sa valeur, comme les autres.
  { taux: '10', compteId: 'compte-10', updatedAt: mise, compte: { code: '445712' } },
  { taux: 20, compteId: 'compte-20', updatedAt: mise, compte: { code: '445713' } },
  // Règle enregistrée avant le lot à un autre taux : retrouvée par sa valeur, pour être retirée ou refusée par le serveur.
  { taux: 19.6, compteId: 'compte-196', updatedAt: mise, compte: { code: '445714' } },
];

test('la règle courante du taux saisi est cherchée par sa valeur : « 5,50 », « 5.50 », « 05,5 », « 5,5 » et « 5.5 » trouvent la règle à 5,5 %, la même règle, compte compris', () => {
  for (const saisi of ['5,50', '5.50', '05,5', '005,5', '5,5', '5.5', ' 5,5 ', '5,5\t']) {
    assert.equal(regleTvaDuTaux(regles, saisi), regles[1], `« ${saisi} »`);
  }
  assert.equal(regleTvaDuTaux(regles, '5,50')?.compte.code, '445711', 'la règle rendue garde ses champs');
});

test('0 %, 10 % et 20 % se retrouvent sous chacune de leurs écritures (« 0 », « 0,00 », « 00 », « 10,0 », « 010 », « 20,00 », « 20.0 »), y compris quand le taux de la règle est reçu en texte', () => {
  for (const saisi of ['0', '0,0', '0,00', '0.00', '00', '000']) assert.equal(regleTvaDuTaux(regles, saisi), regles[0], `« ${saisi} »`);
  for (const saisi of ['10', '10,0', '10.00', '010']) assert.equal(regleTvaDuTaux(regles, saisi), regles[2], `« ${saisi} »`);
  for (const saisi of ['20', '20,0', '20,00', '20.0', '020']) assert.equal(regleTvaDuTaux(regles, saisi), regles[3], `« ${saisi} »`);
  assert.equal(regleTvaDuTaux(regles, '19,60'), regles[4], '« 19,60 » : règle enregistrée avant le lot');
});

test('un taux voisin d’une règle n’en a aucune : ni arrondi, ni tronqué, ni lu sans son séparateur (« 5,51 », « 5,49 », « 5,6 », « 55 », « 0,55 », « 10,5 », « 20,01 », « 0,01 », « 19,99 »)', () => {
  for (const saisi of ['5,51', '5,49', '5,6', '55', '0,55', '10,5', '10,01', '20,01', '0,01', '19,99', '9,99', '2,1', '100']) {
    assert.equal(regleTvaDuTaux(regles, saisi), undefined, `« ${saisi} »`);
  }
});

// « 5,500 », « 20,000 », « 0,000 » et « 0020 » valent un taux réglé mais dépassent la forme lue par le serveur (deux décimales, trois
// chiffres), qui les refuse en « Taux de TVA invalide. » : mutant tué, forme élargie à trois décimales ou quatre chiffres.
test('une saisie illisible n’a aucune règle courante, même quand JavaScript la lirait comme le taux d’une règle (« », « 1e1 », « 0x14 », « 5,5 % », « 5,5/ », « 5.5.5 », « 5,500 », « 0020 », « 1000 », « -5,5 », « 5, », « ,5 »)', () => {
  for (const saisi of ['', '   ', '1e1', '2e1', '0x14', '0b1010', 'Infinity', '5,5 %', '5,5/', '5,5?x', '5.5.5', '5,555', '5,500', '20,000', '0,000', '0020', '1000', '-5,5', '+5,5', '5,', ',5', '.5', '5 5', '5,5,0']) {
    assert.equal(regleTvaDuTaux(regles, saisi), undefined, `« ${saisi} »`);
  }
});

test('sans règle enregistrée, aucune saisie n’a de règle courante', () => {
  for (const saisi of ['0', '5,5', '10', '20']) assert.equal(regleTvaDuTaux([], saisi), undefined, `« ${saisi} »`);
});
