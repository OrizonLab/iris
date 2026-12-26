// Lot K-6c : location de matériel en propre, saisie comme un abonnement (catégorie S), règles d'affichage et de saisie du client
// (lib/locationMateriel.ts, lib/contratsRecurrents.ts, lib/enTeteFacture.ts). Cadrage K-6c du 26-12-2026, dont la section
// « Révision après le contrôle avant le lot » fait foi (B1 : case à la conversion du devis ; B3 : catégorie S imposée, l'écran
// n'offre que S et la proposition ; P5 : avertissement de la ligne d'article).
//
// Décisions appliquées : réponse de Nelson du 25-12-2026 à Q-K6-4, « Oui, comme un abonnement » (conséquence affichée : « Les
// loyers se saisissent comme un abonnement, facturés en prestation de services ; la location simple seulement, sans option
// d'achat. ») ; réserves R-K6-1 (« Toute facture d'échéance d'une location en propre est en catégorie S, quelle que soit la
// nature des lignes. ») et R-K6-2 (location simple : ni transfert ni réserve de propriété, ni option d'achat) de l'avis de
// l'expert-comptable sur le cadrage de K-6 (#1049) ; textes d'écran : choix par défaut, à confirmer.
//
// Le libellé est comparé à celui du serveur, relevé dans sa source : un mot changé d'un côté sans l'autre fait échouer le test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AIDE_CATEGORIE_IMPOSEE, AIDE_LOCATION_MATERIEL, AIDE_LOCATION_MATERIEL_FIGEE, LIBELLE_LOCATION_MATERIEL, libelleLocationMateriel,
} from '../src/lib/locationMateriel.ts';
import {
  corpsCreation, corpsModification, optionsDe, optionsVides, resumeEntree,
  type ContratRecurrent, type EntreeJournalContrat, type OptionsSaisies,
} from '../src/lib/contratsRecurrents.ts';
import { CATEGORIES_OPERATION, categoriesOffertes, ligneCategorieListe } from '../src/lib/enTeteFacture.ts';

const racineServeur = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server');
const sourceServeur = readFileSync(path.join(racineServeur, 'src', 'domaines', 'contratsRecurrents', 'locationMateriel.ts'), 'utf8');
const constanteServeur = (nom: string) => {
  const trouve = sourceServeur.match(new RegExp(`export const ${nom} = '([^']*)';`));
  assert.ok(trouve, `${nom} relevée dans la source du serveur`);
  return trouve[1];
};

// ---------------------------------------------------------------------------------------------------------------------
// Libellés et aides
// ---------------------------------------------------------------------------------------------------------------------

// Écarte : un libellé de l'écran différent de celui du serveur (journal, registre, fiche) ; une aide qui omettrait la location
// simple (R-K6-2), la catégorie S (R-K6-1) ou la désignation du bien loué ; une apostrophe droite dans un texte d'écran.
test('libellé et aides : même libellé que le serveur ; l’aide de la case dit la location simple (sans transfert ni réserve de propriété, sans option d’achat), la catégorie S quelle que soit la nature des lignes et la désignation du bien loué ; aide de la case figée et de la catégorie imposée ; apostrophes typographiques', () => {
  assert.equal(LIBELLE_LOCATION_MATERIEL, 'Location de matériel en propre');
  assert.equal(LIBELLE_LOCATION_MATERIEL, constanteServeur('LIBELLE_LOCATION_MATERIEL'), 'même libellé que le serveur');
  for (const passage of [
    'loue elle-même ce matériel au client et facture les loyers',
    'Location simple seulement',
    'le matériel reste la propriété de votre société',
    'sans transfert ni réserve de propriété',
    'sans option d’achat',
    'prestation de services (catégorie S), quelle que soit la nature des lignes',
    'Désignez le bien loué dans chaque ligne (référence ou numéro de série)',
  ]) assert.ok(AIDE_LOCATION_MATERIEL.includes(passage), `aide de la case : « ${passage} »`);
  assert.equal(AIDE_LOCATION_MATERIEL_FIGEE, 'La case se fige, comme les autres options, dès que le contrat a une facture d’échéance.');
  assert.equal(AIDE_CATEGORIE_IMPOSEE, 'Facture d’une location de matériel en propre : prestation de services (catégorie S), quelle que soit la nature des lignes.');
  for (const texte of [LIBELLE_LOCATION_MATERIEL, AIDE_LOCATION_MATERIEL, AIDE_LOCATION_MATERIEL_FIGEE, AIDE_CATEGORIE_IMPOSEE]) assert.ok(!texte.includes('\''), `apostrophe droite : ${texte}`);
});

// Écarte : « Oui » affiché pour une case absente (contrat d'avant le lot, maintenance, location financée) ou null.
test('fiche : « Oui » pour un abonnement coché, « Non » sinon (case fausse, absente ou null)', () => {
  assert.equal(libelleLocationMateriel({ locationMateriel: true }), 'Oui');
  assert.equal(libelleLocationMateriel({ locationMateriel: false }), 'Non');
  assert.equal(libelleLocationMateriel({}), 'Non');
  assert.equal(libelleLocationMateriel({ locationMateriel: null }), 'Non');
});

// ---------------------------------------------------------------------------------------------------------------------
// En-tête et liste des factures : catégorie imposée (B3)
// ---------------------------------------------------------------------------------------------------------------------

// Écarte : B ou M offertes sur la facture d'une location de matériel (le serveur les refuse, cadrage B3) ; les trois catégories
// retirées d'une facture ordinaire (QF-3 A y vaut toujours).
test('en-tête : catégorie imposée « S » → seule « Prestation de services » offerte ; sans catégorie imposée (null, absente, vide) → les trois', () => {
  assert.deepEqual(categoriesOffertes('S'), ['S']);
  for (const imposee of [null, undefined, '']) assert.deepEqual(categoriesOffertes(imposee), [...CATEGORIES_OPERATION], `imposée ${JSON.stringify(imposee)}`);
  assert.deepEqual([...CATEGORIES_OPERATION], ['B', 'S', 'M'], 'les trois catégories du serveur');
});

// Écarte : la proposition ou le choix affichés pour une location de matériel (natures d'articles : « Livraison de biens
// (proposition) » ; lignes mêlées : « à choisir ») ; la ligne d'une facture ordinaire changée par le lot ; un code B, S ou M affiché.
test('liste : un brouillon d’une location de matériel affiche « Prestation de services (imposée : location de matériel en propre) », quels que soient les lignes et le choix ; sans catégorie imposée, la ligne ne change pas', () => {
  const IMPOSEE = 'Catégorie d’opération : Prestation de services (imposée : location de matériel en propre)';
  const cas: Array<[string, string[], string | null]> = [
    ['articles sans choix', ['ARTICLE', 'ARTICLE'], null],
    ['prestations sans choix', ['PRESTATION'], null],
    ['lignes mêlées sans choix', ['ARTICLE', 'PRESTATION'], null],
    ['articles, choix S', ['ARTICLE'], 'S'],
    ['aucune ligne', [], null],
  ];
  for (const [quoi, natures, choix] of cas) {
    const ligne = ligneCategorieListe(natures, choix, 'S');
    assert.equal(ligne, IMPOSEE, quoi);
    assert.doesNotMatch(ligne, /(^|[^\p{L}])[BSM]([^\p{L}]|$)/u, `code affiché : ${ligne}`);
  }
  // Sans catégorie imposée (null, ou troisième argument omis) : la ligne d'avant le lot.
  assert.equal(ligneCategorieListe(['ARTICLE'], null, null), 'Catégorie d’opération : Livraison de biens (proposition)');
  assert.equal(ligneCategorieListe(['ARTICLE'], null), 'Catégorie d’opération : Livraison de biens (proposition)');
  assert.equal(ligneCategorieListe(['ARTICLE', 'PRESTATION'], null), 'Catégorie d’opération : à choisir');
  assert.equal(ligneCategorieListe(['ARTICLE'], 'B'), 'Catégorie d’opération : Livraison de biens (choix)');
});

// ---------------------------------------------------------------------------------------------------------------------
// Saisie du contrat : création et modification
// ---------------------------------------------------------------------------------------------------------------------

const options = (extra: Partial<OptionsSaisies> = {}): OptionsSaisies => ({
  libelle: 'Location de la nacelle', dateSignature: '', periodiciteFacturationMois: '1', terme: 'A_ECHOIR', engagement: 'SANS', dureeEngagementMois: '', reconductionTacite: '',
  tauxRemise: '', preavisMois: '1', dureeReconductionMois: '', regimeConsommateur: 'NON', locationMateriel: false, ...extra,
});
const entete = (type: 'ABONNEMENT' | 'MAINTENANCE' | '') => ({ clientId: 'client-1', type, dateDebut: '01-02-2027' });

// Écarte : une case partie pour un autre type que l'abonnement (case cochée puis type changé : le serveur la refuserait) ; une
// clé `locationMateriel: false` envoyée sans case (le serveur lit l'absence comme « non », le corps reste celui d'avant le lot) ;
// une case cochée non envoyée ; une saisie vide qui la cocherait.
test('création : la case cochée part (locationMateriel: true) pour un abonnement seulement ; décochée, ou pour une maintenance ou un type non choisi, la clé n’est pas envoyée ; la saisie vide la décoche', () => {
  assert.equal(optionsVides().locationMateriel, false, 'saisie vide : décochée');
  assert.equal(corpsCreation(entete('ABONNEMENT'), options({ locationMateriel: true }), []).locationMateriel, true, 'abonnement coché');
  for (const [quoi, en, o] of [
    ['abonnement décoché', entete('ABONNEMENT'), options()],
    ['maintenance, case restée cochée', entete('MAINTENANCE'), options({ locationMateriel: true })],
    ['type non choisi, case restée cochée', entete(''), options({ locationMateriel: true })],
    ['saisie vide', entete('ABONNEMENT'), optionsVides()],
  ] as const) assert.equal('locationMateriel' in corpsCreation(en, o, []), false, quoi);
  // Le reste du corps ne change pas avec la case.
  const { locationMateriel, ...reste } = corpsCreation(entete('ABONNEMENT'), options({ locationMateriel: true }), []);
  assert.equal(locationMateriel, true);
  assert.deepEqual(reste, corpsCreation(entete('ABONNEMENT'), options(), []), 'seule la case diffère');
});

const contrat = (extra: Partial<ContratRecurrent> = {}): ContratRecurrent => ({
  id: 'cr-1', clientId: 'client-1', client: { id: 'client-1', raisonSociale: 'Client' }, type: 'ABONNEMENT', statut: 'ACTIF', libelle: 'Location de la nacelle',
  dateSignature: null, dateDebut: '2027-02-01T00:00:00.000Z', periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null,
  reconductionTacite: null, tauxRemise: null, contratMaintenance: null, updatedAt: '2026-12-26T08:00:00.000Z', preavisMois: 1, regimeConsommateur: false, ...extra,
});

// Écarte : une case lue autrement que vraie (contrat d'avant le lot sans la clé, null) ; une modification qui n'enverrait pas la
// case changée, ou qui l'enverrait inchangée (le serveur répondrait 409 « Le contrat est inchangé. ») ; une case décochée
// envoyée null au lieu de false.
test('modification : la case du contrat préremplit la saisie (vraie seulement si le contrat est coché) ; cochée ou décochée, elle part seule (true ou false) ; inchangée, elle ne part pas', () => {
  assert.equal(optionsDe(contrat({ locationMateriel: true })).locationMateriel, true, 'contrat coché');
  assert.equal(optionsDe(contrat({ locationMateriel: false })).locationMateriel, false, 'contrat non coché');
  assert.equal(optionsDe(contrat()).locationMateriel, false, 'contrat sans la clé');
  const decoche = optionsDe(contrat({ locationMateriel: false }));
  const coche = optionsDe(contrat({ locationMateriel: true }));
  assert.deepEqual(corpsModification(decoche, { ...decoche, locationMateriel: true }), { locationMateriel: true }, 'coche');
  assert.deepEqual(corpsModification(coche, { ...coche, locationMateriel: false }), { locationMateriel: false }, 'décoche');
  assert.deepEqual(corpsModification(coche, { ...coche }), {}, 'inchangée');
  assert.deepEqual(corpsModification(coche, { ...coche, libelle: 'Location de la nacelle 12 m' }), { libelle: 'Location de la nacelle 12 m' }, 'autre champ seul');
});

// ---------------------------------------------------------------------------------------------------------------------
// Historique du contrat
// ---------------------------------------------------------------------------------------------------------------------

const entree = (action: string, avant: unknown, apres: unknown): EntreeJournalContrat => ({ id: `e-${action}`, action, auteurNom: 'Assistante', motif: 'Motif', avant, apres, createdAt: '2026-12-26T08:00:00.000Z' });
const instantane = (extra: Record<string, unknown> = {}) => ({ ...contrat(), createdAt: '2026-12-26T08:00:00.000Z', createdById: 'u-1', ...extra });

// Écarte : une création cochée muette sur la location de matériel ; une création non cochée qui la mentionnerait ; une
// modification de la case absente de l'historique, ou affichée « true → false » au lieu de « Oui → Non ».
test('historique : la création d’un abonnement coché le dit (« …créé, location de matériel en propre, avec 2 lignes. ») ; non coché, rien ; la modification de la case s’affiche « Location de matériel en propre : Non → Oui » et l’inverse', () => {
  const lignes = [{ designation: 'Nacelle 12 m' }, { designation: 'Remorque' }];
  assert.deepEqual(resumeEntree(entree('CREATION', null, instantane({ locationMateriel: true, lignes }))), ['Contrat « Location de la nacelle » créé, location de matériel en propre, avec 2 lignes.']);
  assert.deepEqual(resumeEntree(entree('CREATION', null, instantane({ locationMateriel: true, lignes: [] }))), ['Contrat « Location de la nacelle » créé, location de matériel en propre, sans ligne.']);
  assert.deepEqual(resumeEntree(entree('CREATION', null, instantane({ locationMateriel: false, lignes: [lignes[0]] }))), ['Contrat « Location de la nacelle » créé, avec 1 ligne.']);
  assert.deepEqual(resumeEntree(entree('CREATION', null, instantane({ lignes: [] }))), ['Contrat « Location de la nacelle » créé, sans ligne.'], 'instantané sans la clé');
  assert.deepEqual(resumeEntree(entree('MODIFICATION', instantane({ locationMateriel: false }), instantane({ locationMateriel: true }))), ['Location de matériel en propre : Non → Oui']);
  assert.deepEqual(resumeEntree(entree('MODIFICATION', instantane({ locationMateriel: true }), instantane({ locationMateriel: false }))), ['Location de matériel en propre : Oui → Non']);
  assert.deepEqual(resumeEntree(entree('MODIFICATION', instantane({ locationMateriel: true, libelle: 'A' }), instantane({ locationMateriel: true, libelle: 'B' }))), ['Libellé : A → B'], 'case inchangée : non listée');
});
