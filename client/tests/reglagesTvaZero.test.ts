import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AIDE_CAS_AE, AIDE_UNITES, FORMULAIRE_CAS_VIDE, VIDE_CAS, VIDE_UNITES, codesVatexPour, corpsCas, etatCas, formulaireApresCategorie,
  formulaireDepuisCas, mentionContient, motifExige, type CasTvaZero, type FormulaireCas, type ListesOfficielles,
} from '../src/lib/reglagesTvaZero.ts';
import { listesOfficielles } from '../../server/src/domaines/tvaZeroUnites/metier.ts';

// Lot FE-2b-2, page « TVA à 0 % et unités » (cadrage FE-2b-2 v2, § 2.1 et § 8.1, D3 et D4 ; contrat commun du lot, § 1,
// « reglagesTvaZero.ts »). Le client ne recopie aucune règle de la norme : les codes VATEX proposés pour une catégorie sont
// ceux que rend GET /api/listes-officielles (categories[].codesVatex), jamais `paires`, qui ignore N-11 (AE n'admet que les
// codes de l'autoliquidation, E les refuse ; choix par défaut de l'avis sur FE-2b-1, à confirmer). Les listes de ces tests
// sont celles que rend le serveur (listesOfficielles() de metier.ts), pour que la lecture `paires` donne un autre résultat.

const LISTES: ListesOfficielles = listesOfficielles() as unknown as ListesOfficielles;
const codesParPaires = (categorie: string) => Object.entries(LISTES.paires).filter(([, cat]) => cat === categorie).map(([code]) => code);

test('les codes VATEX proposés pour une catégorie sont ceux de categories[].codesVatex, jamais ceux de paires', () => {
  // AE : les deux codes de l'autoliquidation (N-11). Lecture écartée, `paires` : VATEX-EU-AE seul.
  assert.deepEqual(codesVatexPour(LISTES, 'AE'), ['VATEX-EU-AE', 'VATEX-FR-AE']);
  assert.notDeepEqual(codesVatexPour(LISTES, 'AE'), codesParPaires('AE'));
  // E : tous les codes admis pour un cas, moins ceux réservés à une autre catégorie et ceux de l'autoliquidation, franchise
  // comprise. Lecture écartée, `paires` : VATEX-EU-D, -F, -I et -J seuls.
  const e = codesVatexPour(LISTES, 'E');
  assert.deepEqual(e, LISTES.categories.find((categorie) => categorie.code === 'E')?.codesVatex);
  assert.ok(e.includes('VATEX-FR-FRANCHISE') && e.includes('VATEX-EU-132') && e.includes('VATEX-EU-D'));
  assert.ok(!e.includes('VATEX-EU-AE') && !e.includes('VATEX-FR-AE') && !e.includes('VATEX-EU-IC'));
  assert.ok(e.length > codesParPaires('E').length);
  // K, G et O : le seul code que l'annexe A leur réserve ; Z : aucun ; catégorie inconnue ou vide : aucun.
  assert.deepEqual([codesVatexPour(LISTES, 'K'), codesVatexPour(LISTES, 'G'), codesVatexPour(LISTES, 'O')], [['VATEX-EU-IC'], ['VATEX-EU-G'], ['VATEX-EU-O']]);
  assert.deepEqual([codesVatexPour(LISTES, 'Z'), codesVatexPour(LISTES, 'S'), codesVatexPour(LISTES, '')], [[], [], []]);
  // Listes où paires et codesVatex se contredisent : seule la catégorie compte.
  const contradictoires: ListesOfficielles = {
    codesUnite: [], codesVatex: ['VATEX-X', 'VATEX-Y'], paires: { 'VATEX-X': 'K' },
    categories: [{ code: 'K', libelle: 'Livraison intracommunautaire', motifExige: true, codesVatex: ['VATEX-Y'], mentionContient: null }],
  };
  assert.deepEqual(codesVatexPour(contradictoires, 'K'), ['VATEX-Y']);
});

test('le motif est exigé hors Z, la mention d’un cas AE contient « Autoliquidation », d’après les listes rendues', () => {
  assert.deepEqual(['E', 'AE', 'K', 'G', 'O', 'Z', 'S', ''].map((categorie) => motifExige(LISTES, categorie)), [true, true, true, true, true, false, false, false]);
  assert.deepEqual(['E', 'AE', 'K', 'G', 'O', 'Z', 'S'].map((categorie) => mentionContient(LISTES, categorie)), [null, 'Autoliquidation', null, null, null, null, null]);
});

// Cadrage, § 2.1 (N9) : un champ masqué se vide au changement de catégorie, sans quoi l'API refuserait une valeur invisible.
// Le motif (code et texte) quand la catégorie n'en exige pas ; le code VATEX quand il n'appartient pas à la nouvelle catégorie.
// Lectures écartées : garder un code invisible ; vider le texte du motif quand seul le code sort de la liste ; choisir d'office
// le seul code de K, G ou O (le contrat dit « vidé »).
test('changer la catégorie vide les champs masqués : motif sous Z, code VATEX hors de la nouvelle catégorie', () => {
  const ae: FormulaireCas = {
    libelle: 'Sous-traitance BTP', tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE',
    tvaMotifTexte: 'Autoliquidation, article 283-2 nonies du CGI', tvaMention: 'Autoliquidation',
  };
  assert.deepEqual(formulaireApresCategorie(ae, LISTES, 'Z'), { ...ae, tvaCategorie: 'Z', tvaMotifCode: '', tvaMotifTexte: '' });
  assert.deepEqual(formulaireApresCategorie(ae, LISTES, 'E'), { ...ae, tvaCategorie: 'E', tvaMotifCode: '' });
  assert.deepEqual(formulaireApresCategorie(ae, LISTES, 'K'), { ...ae, tvaCategorie: 'K', tvaMotifCode: '' });
  assert.deepEqual(formulaireApresCategorie(ae, LISTES, 'AE'), ae);
  // VATEX-FR-AE : admis pour AE par codesVatex, absent de paires.
  const frAe = { ...ae, tvaMotifCode: 'VATEX-FR-AE' };
  assert.deepEqual(formulaireApresCategorie({ ...frAe, tvaCategorie: 'E' }, LISTES, 'AE'), frAe);
  // Franchise : admise pour E seulement.
  const franchise = { ...ae, tvaCategorie: 'E', tvaMotifCode: 'VATEX-FR-FRANCHISE' };
  assert.deepEqual(formulaireApresCategorie(franchise, LISTES, 'E'), franchise);
  assert.deepEqual(formulaireApresCategorie(franchise, LISTES, 'AE'), { ...franchise, tvaCategorie: 'AE', tvaMotifCode: '' });
  // De Z vers E : rien à garder, rien d'inventé.
  const z = { ...FORMULAIRE_CAS_VIDE, libelle: 'Taux zéro', tvaCategorie: 'Z', tvaMention: 'Taux zéro' };
  assert.deepEqual(formulaireApresCategorie(z, LISTES, 'E'), { ...z, tvaCategorie: 'E' });
  // La saisie d'origine n'est pas modifiée.
  assert.equal(ae.tvaMotifCode, 'VATEX-EU-AE');
  assert.equal(ae.tvaCategorie, 'AE');
});

// Contrat, § 1 : corps de POST /api/cas-tva-zero et de PUT …/:id ; textes nettoyés des espaces de bord ; code et texte du
// motif vides → null. Les cinq champs seuls : ni `actif`, ni `id`, que l'API refuserait à la création (D12).
test('le corps d’un cas porte ses cinq champs nettoyés ; un code ou un texte de motif vide part à null', () => {
  assert.deepEqual(corpsCas({
    libelle: '  Sous-traitance BTP ', tvaCategorie: ' AE ', tvaMotifCode: ' VATEX-EU-AE ', tvaMotifTexte: '  Article 283-2 nonies ', tvaMention: ' Autoliquidation ',
  }), { libelle: 'Sous-traitance BTP', tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE', tvaMotifTexte: 'Article 283-2 nonies', tvaMention: 'Autoliquidation' });
  const z = corpsCas({ libelle: 'Taux zéro', tvaCategorie: 'Z', tvaMotifCode: '', tvaMotifTexte: '   ', tvaMention: 'Taux zéro' });
  assert.deepEqual(z, { libelle: 'Taux zéro', tvaCategorie: 'Z', tvaMotifCode: null, tvaMotifTexte: null, tvaMention: 'Taux zéro' });
  assert.deepEqual(Object.keys(z), ['libelle', 'tvaCategorie', 'tvaMotifCode', 'tvaMotifTexte', 'tvaMention']);
});

test('le formulaire d’un cas existant reprend ses champs, null → vide, et son corps le rend inchangé ; son état se lit en français', () => {
  const cas: CasTvaZero = {
    id: 'c1', libelle: 'Taux zéro', tvaCategorie: 'Z', tvaMotifCode: null, tvaMotifTexte: null, tvaMention: 'Taux zéro', actif: false, updatedAt: '2026-12-13T10:00:00.000Z',
  };
  assert.deepEqual(formulaireDepuisCas(cas), { libelle: 'Taux zéro', tvaCategorie: 'Z', tvaMotifCode: '', tvaMotifTexte: '', tvaMention: 'Taux zéro' });
  assert.deepEqual(corpsCas(formulaireDepuisCas(cas)), { libelle: 'Taux zéro', tvaCategorie: 'Z', tvaMotifCode: null, tvaMotifTexte: null, tvaMention: 'Taux zéro' });
  assert.deepEqual(FORMULAIRE_CAS_VIDE, { libelle: '', tvaCategorie: '', tvaMotifCode: '', tvaMotifTexte: '', tvaMention: '' });
  assert.deepEqual([etatCas(true), etatCas(false)], ['Actif', 'Désactivé']);
});

// Cadrage, § 2.1 (avis sur le cadrage FE-2b, N-8 et N-5 ; M-16) : textes d'aide et pages vides, apostrophe typographique
// (contrat, en tête).
test('les textes d’aide et des pages vides sont ceux du cadrage, en apostrophe typographique', () => {
  assert.equal(AIDE_CAS_AE, 'La mention doit contenir « Autoliquidation ». Un contrat de sous-traitance unique est autoliquidé en entier ; Iris ne vérifie pas le rattachement des lignes aux contrats.');
  assert.equal(AIDE_UNITES, 'L’unité est comparée au texte exact, majuscules comprises : saisissez chaque graphie employée, par exemple « heure » et « Heure ».');
  assert.equal(VIDE_CAS, 'Aucun cas saisi : le contenu se saisit à l’installation, sur avis du cabinet.');
  assert.equal(VIDE_UNITES, 'Aucun code d’unité saisi : le contenu se saisit à l’installation, sur avis du cabinet.');
  for (const texte of [AIDE_UNITES, VIDE_CAS, VIDE_UNITES]) assert.ok(!texte.includes('\''), texte);
});
