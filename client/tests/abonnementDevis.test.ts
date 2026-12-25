// Lot K-5b : écrans de l'abonnement porté par un devis et de sa conversion (lot K-5 choisi par Nelson le 24-12-2026, « Devis
// converti en abonnement (K-5) », #1033) ; règles de la bibliothèque client/src/lib/abonnementDevis.ts, sans navigateur.
//
// Cadrage K-5b, section 2, « Envoi » : « nouveau devis sans abonnement, clé `abonnement` absente ; avec abonnement, l'objet
// ci-dessous ; modification d'un brouillon : l'objet, ou `null` si la case a été décochée. Corps : `periodiciteFacturationMois`,
// `terme`, `tauxRemise` (saisie telle que tapée, ou null), `tauxAugmentation` (saisie, espaces retirés), `dureeEngagementMois`
// (null sans engagement, la saisie avec engagement ; clé absente si l'engagement n'est pas choisi), `reconductionTacite`
// (booléen avec engagement), `dureeReconductionMois` (avec reconduction tacite), `preavisMois`, `dateDebutPrevue` (saisie ou
// null), `lignes` : comme `corpsLigne` sans `dateDebut`, avec `ligneId` (id de la ligne enregistrée, ou null) ; `prixPeriodeHt`
// envoyé seulement s'il a été changé (ou s'il était enregistré). » ; « Remise pour paiement d’avance (%) », « seulement pour un
// abonnement à échoir trimestriel, semestriel ou annuel […] ; vide : aucune remise ; envoyée null hors de ce cas » ; « aucun
// champ prérempli sauf la remise et l'augmentation » (préremplies par l'écran depuis GET /api/devis/taux-abonnement).
// « Modification d'un brouillon : l'abonnement enregistré remplit le bloc (nombres en saisie à virgule, `ligneId` gardé, prix de
// période enregistré repris). »
// Section 3, « Liste des devis » : « « Abonnement trimestriel à échoir : 205,69 € TTC par trimestre (174,34 € HT) · début le
// 01-03-2027 » (adjectifs mensuel, trimestriel, semestriel, annuel ; « par mois », « par trimestre », « par semestre », « par
// an » ; terme « à échoir » ou « à terme échu » ; la date seulement si elle est annoncée ; montants du serveur, `totaux.periode`). »
//
// Le corps est relu tel que JSON l'envoie (JSON.parse(JSON.stringify(…))) : une clé `undefined` est une clé absente, un `NaN`
// devient `null`. Les quatre nombres entiers des conditions (périodicité, durées, préavis) sont comparés en texte : le cadrage ne
// fixe pas leur type, seulement leur valeur (une saisie vide ou invalide doit rester telle quelle, jamais devenir 0 ni null).
// Le processus tourne au fuseau Pacific/Gambier (UTC−9, script test:unit) : une date ISO à minuit UTC lue en heure locale
// tomberait la veille.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  abonnementEnEdition, abonnementVide, corpsAbonnementDevis, resumeAbonnementDevis, type AbonnementDevisLu, type SaisieAbonnementDevis,
} from '../src/lib/abonnementDevis.ts';
import { ligneVide } from '../src/lib/contratsRecurrents.ts';

type LigneAbonnementSaisie = SaisieAbonnementDevis['lignes'][number];
type Corps = Record<string, unknown> & { lignes?: Record<string, unknown>[] };

// Corps tel que le serveur le reçoit.
const envoye = (s: SaisieAbonnementDevis): Corps => JSON.parse(JSON.stringify(corpsAbonnementDevis(s)));
const ENTIERS = ['periodiciteFacturationMois', 'dureeEngagementMois', 'dureeReconductionMois', 'preavisMois'];
// Entiers des conditions en texte (null et absence gardés) ; le reste tel quel.
const lisible = (c: Corps): Corps => Object.fromEntries(Object.entries(c).map(([cle, v]) => [cle, ENTIERS.includes(cle) && v !== null ? String(v) : v]));

const ligne = (extra: Partial<LigneAbonnementSaisie> = {}): LigneAbonnementSaisie => ({ ...ligneVide(), ligneId: null, ...extra });
// Ligne en saisie, sans sa base du prix ni sa date de début (ni affichées ni envoyées pour une ligne d'abonnement de devis).
const sansBaseNiDate = (l: LigneAbonnementSaisie) => { const { periodePrix: _p, dateDebut: _d, ...reste } = l; return reste; };
// Lignes du jeu A de server/tests/devis-abonnement.test.mjs, saisies comme à l'écran (virgule), nouvelles (ligneId null).
const LIGNES_A = (): LigneAbonnementSaisie[] => [
  ligne({ designation: 'TEST Télésurveillance', nature: 'PRESTATION', quantite: '0,5', prixUnitaireHt: '30,17', tauxTva: '20', unite: 'mois' }),
  ligne({ designation: 'TEST Location du transmetteur', nature: 'ARTICLE', quantite: '1', prixUnitaireHt: '12,05', tauxTva: '10' }),
  // Prix de la période saisi : 63,31 € au lieu des 64,99 € préremplis (22,22 × 3 × 0,975 = 64,9935).
  ligne({ designation: 'TEST Maintenance du détecteur', nature: 'PRESTATION', quantite: '1,5', prixUnitaireHt: '22,22', prixPeriodeHt: '63,31', tauxTva: '20' }),
];
// Saisie complète : trimestriel à échoir, remise de 2,5 %, engagement de 12 mois reconduit tacitement par périodes de 12 mois.
const saisieA = (extra: Partial<SaisieAbonnementDevis> = {}): SaisieAbonnementDevis => ({
  periodiciteFacturationMois: '3', terme: 'A_ECHOIR', tauxRemise: '2,5', tauxAugmentation: ' 2,75 ', engagement: 'AVEC', dureeEngagementMois: '12',
  reconductionTacite: 'OUI', dureeReconductionMois: '12', preavisMois: '1', dateDebutPrevue: '01-03-2027', lignes: LIGNES_A(), ...extra,
});
// Lignes attendues de saisieA : celles de corpsLigne pour un abonnement (« par mois »), sans dateDebut, avec ligneId.
const LIGNES_A_ENVOYEES = [
  { designation: 'TEST Télésurveillance', nature: 'PRESTATION', quantite: '0,5', prixUnitaireHt: '30,17', periodePrix: 'MOIS', tauxTva: '20', unite: 'mois', ligneId: null },
  { designation: 'TEST Location du transmetteur', nature: 'ARTICLE', quantite: '1', prixUnitaireHt: '12,05', periodePrix: 'MOIS', tauxTva: '10', ligneId: null },
  { designation: 'TEST Maintenance du détecteur', nature: 'PRESTATION', quantite: '1,5', prixUnitaireHt: '22,22', periodePrix: 'MOIS', tauxTva: '20', prixPeriodeHt: '63,31', ligneId: null },
];

// --- Saisie vide ---

// Cadrage : « aucun champ prérempli sauf la remise et l'augmentation » (préremplies par l'écran, depuis la route des taux) ; la
// ligne vide à l'ouverture est une ligne sans aucune valeur. Écarte une périodicité, un terme, un engagement ou un préavis
// proposés d'office, et une remise ou une augmentation inventées par la bibliothèque.
test('saisie vide : aucune condition préremplie (listes sur « Choisir… », nombres et date vides), lignes vides sans identifiant', () => {
  const vide = abonnementVide();
  const { lignes, ...conditions } = vide;
  assert.deepEqual(conditions, {
    periodiciteFacturationMois: '', terme: '', tauxRemise: '', tauxAugmentation: '', engagement: '', dureeEngagementMois: '',
    reconductionTacite: '', dureeReconductionMois: '', preavisMois: '', dateDebutPrevue: '',
  });
  assert.ok(lignes.length <= 1, `au plus la ligne vide de l’ouverture : ${lignes.length}`);
  for (const l of lignes) assert.deepEqual(sansBaseNiDate(l), sansBaseNiDate(ligne()), 'ligne vide, sans identifiant enregistré');
  assert.notEqual(abonnementVide(), vide, 'une saisie nouvelle à chaque appel');
});

// --- Corps envoyé ---

test('corps complet (trimestriel à échoir, remise, engagement reconduit) : conditions telles que saisies, augmentation sans ses espaces, lignes « par mois » sans date de début, avec ligneId null, prix de période changé envoyé', () => {
  assert.deepEqual(lisible(envoye(saisieA())), {
    periodiciteFacturationMois: '3', terme: 'A_ECHOIR', tauxRemise: '2,5', tauxAugmentation: '2,75',
    dureeEngagementMois: '12', reconductionTacite: true, dureeReconductionMois: '12', preavisMois: '1', dateDebutPrevue: '01-03-2027',
    lignes: LIGNES_A_ENVOYEES,
  });
});

// Écarte : une remise envoyée hors d'un abonnement remisable (le serveur refuse « La remise pour paiement d’avance ne s’applique
// qu’à un abonnement à échoir… ») ; une clé `tauxRemise` absente (le serveur prendrait alors le taux de la société : « remise et
// taux d'augmentation préremplis depuis les paramètres quand la clé est absente », devis-abonnement.test.mjs) ; une saisie
// normalisée (« 2,50 » envoyé « 2.5 ») ; une saisie vide ou blanche envoyée telle quelle au lieu de null.
test('remise : la saisie telle que tapée pour un abonnement à échoir trimestriel, semestriel ou annuel ; null (clé présente) en mensuel, à terme échu, ou vide', () => {
  const remise = (extra: Partial<SaisieAbonnementDevis>) => {
    const corps = envoye(saisieA(extra));
    assert.ok('tauxRemise' in corps, `${JSON.stringify(extra)} : clé tauxRemise présente`);
    return corps.tauxRemise;
  };
  assert.equal(remise({ periodiciteFacturationMois: '3', tauxRemise: '2,50' }), '2,50', 'trimestriel à échoir : telle que tapée');
  assert.equal(remise({ periodiciteFacturationMois: '6', tauxRemise: '5' }), '5', 'semestriel à échoir');
  assert.equal(remise({ periodiciteFacturationMois: '12', tauxRemise: '10,25' }), '10,25', 'annuel à échoir');
  assert.equal(remise({ periodiciteFacturationMois: '3', tauxRemise: '0' }), '0', 'remise de 0 % saisie : envoyée');
  assert.equal(remise({ periodiciteFacturationMois: '1', tauxRemise: '3' }), null, 'mensuel : aucune remise');
  assert.equal(remise({ terme: 'ECHU', tauxRemise: '3' }), null, 'trimestriel à terme échu : aucune remise');
  assert.equal(remise({ periodiciteFacturationMois: '12', terme: 'ECHU', tauxRemise: '3' }), null, 'annuel à terme échu');
  assert.equal(remise({ terme: '', tauxRemise: '3' }), null, 'terme non choisi');
  assert.equal(remise({ periodiciteFacturationMois: '', tauxRemise: '3' }), null, 'périodicité non choisie');
  assert.equal(remise({ tauxRemise: '' }), null, 'vide : aucune remise');
  assert.equal(remise({ tauxRemise: '   ' }), null, 'blanche : aucune remise');
});

// Cadrage : « `tauxAugmentation` (saisie, espaces retirés) » ; obligatoire, le serveur dit pourquoi une saisie vide est refusée.
// Écarte une conversion en nombre (« 2,75 » illisible en JavaScript), une clé absente (le serveur prendrait le taux de la société).
test('augmentation : la saisie sans ses espaces, toujours envoyée, vide comprise ; 0 envoyé « 0 »', () => {
  assert.equal(envoye(saisieA({ tauxAugmentation: '  0,5  ' })).tauxAugmentation, '0,5');
  assert.equal(envoye(saisieA({ tauxAugmentation: '0' })).tauxAugmentation, '0');
  const vide = envoye(saisieA({ tauxAugmentation: '' }));
  assert.ok('tauxAugmentation' in vide, 'clé présente même vide');
  assert.equal(vide.tauxAugmentation, '');
});

// Écarte : une durée d'engagement envoyée sans engagement choisi (null lu « sans engagement » par le serveur, qui doit au contraire
// dire « Indiquez la durée d’engagement, ou aucune… ») ; une reconduction ou une durée de reconduction gardées en mémoire après
// un changement d'avis (« Un contrat sans engagement court jusqu’à sa résiliation : il n’a pas de reconduction tacite. »,
// « Sans reconduction tacite, le contrat n’a pas de durée de reconduction. ») ; une saisie invalide convertie en nombre (NaN
// envoyé null, lu « sans engagement »).
test('engagement : clé absente s’il n’est pas choisi ; null sans engagement, sans reconduction ; avec engagement, la saisie, la reconduction en booléen et sa durée seulement si elle est tacite', () => {
  const nonChoisi = envoye(saisieA({ engagement: '', dureeEngagementMois: '12', reconductionTacite: 'OUI', dureeReconductionMois: '12' }));
  assert.equal('dureeEngagementMois' in nonChoisi, false, 'engagement non choisi : dureeEngagementMois absente');
  assert.notEqual(typeof nonChoisi.reconductionTacite, 'boolean', 'engagement non choisi : pas de reconduction');
  assert.equal(nonChoisi.dureeReconductionMois ?? null, null, 'engagement non choisi : pas de durée de reconduction');

  // Sans engagement après avoir saisi un engagement reconduit : seules les valeurs visibles partent.
  const sans = envoye(saisieA({ engagement: 'SANS', dureeEngagementMois: '12', reconductionTacite: 'OUI', dureeReconductionMois: '12' }));
  assert.ok('dureeEngagementMois' in sans, 'sans engagement : clé présente');
  assert.equal(sans.dureeEngagementMois, null, 'sans engagement : null');
  assert.notEqual(typeof sans.reconductionTacite, 'boolean', 'sans engagement : pas de reconduction tacite');
  assert.equal(sans.dureeReconductionMois ?? null, null, 'sans engagement : pas de durée de reconduction');

  const nonReconduit = lisible(envoye(saisieA({ reconductionTacite: 'NON', dureeReconductionMois: '12' })));
  assert.deepEqual([nonReconduit.dureeEngagementMois, nonReconduit.reconductionTacite, nonReconduit.dureeReconductionMois ?? null], ['12', false, null], 'avec engagement, sans reconduction');

  const reconduit = lisible(envoye(saisieA({ dureeEngagementMois: '24', reconductionTacite: 'OUI', dureeReconductionMois: '6' })));
  assert.deepEqual([reconduit.dureeEngagementMois, reconduit.reconductionTacite, reconduit.dureeReconductionMois], ['24', true, '6'], 'avec engagement et reconduction tacite');

  const reconductionNonChoisie = envoye(saisieA({ reconductionTacite: '', dureeReconductionMois: '12' }));
  assert.notEqual(typeof reconductionNonChoisie.reconductionTacite, 'boolean', 'reconduction non choisie : pas de booléen');
  assert.equal(reconductionNonChoisie.dureeReconductionMois ?? null, null, 'reconduction non choisie : pas de durée');

  // Saisies invalides : envoyées telles quelles, le serveur dit ce qui ne va pas.
  assert.equal(lisible(envoye(saisieA({ dureeEngagementMois: '12,5' }))).dureeEngagementMois, '12,5', 'durée invalide : telle que tapée');
  assert.equal(lisible(envoye(saisieA({ dureeEngagementMois: '' }))).dureeEngagementMois, '', 'durée vide avec engagement : vide, et non null (sans engagement)');
});

// Écarte un préavis vide converti en 0 (« aucun préavis », que le serveur accepterait sans que rien n'ait été saisi), ou omis.
test('préavis : toujours envoyé, tel que saisi ; 0 pour aucun préavis ; vide reste vide, jamais 0', () => {
  assert.equal(lisible(envoye(saisieA({ preavisMois: '0' }))).preavisMois, '0');
  assert.equal(lisible(envoye(saisieA({ preavisMois: '3' }))).preavisMois, '3');
  const vide = lisible(envoye(saisieA({ preavisMois: '' })));
  assert.ok('preavisMois' in vide, 'clé présente même vide');
  assert.equal(vide.preavisMois, '', 'vide : le serveur dit qu’il manque');
});

// Cadrage : « `dateDebutPrevue` (saisie ou null) ». Écarte une chaîne vide envoyée (refusée par le serveur : « La date de début
// prévue de l’abonnement doit être valide au format JJ-MM-AAAA, ou vide. » vise la saisie, pas l'absence) et une date convertie.
test('date de début annoncée : la saisie JJ-MM-AAAA telle quelle, null si vide (clé présente)', () => {
  assert.equal(envoye(saisieA({ dateDebutPrevue: '15-04-2027' })).dateDebutPrevue, '15-04-2027');
  const vide = envoye(saisieA({ dateDebutPrevue: '' }));
  assert.ok('dateDebutPrevue' in vide, 'clé présente');
  assert.equal(vide.dateDebutPrevue, null);
});

// Cadrage : « `lignes` : comme `corpsLigne` sans `dateDebut`, avec `ligneId` (id de la ligne enregistrée, ou null) ». Écarte une
// date de début envoyée (une ligne de devis n'en a pas : le champ est retiré par l'option `sansDate`), un ligneId omis pour une
// ligne nouvelle ou perdu pour une ligne enregistrée (le serveur la recréerait sans sa copie du catalogue), une base « par an ».
test('lignes : ni date de début (même saisie), ni référence ; ligneId de la ligne enregistrée ou null ; « par mois » ; unité seulement si saisie ; fiche du catalogue envoyée par famille et identifiant', () => {
  const lignes = envoye(saisieA({
    lignes: [
      ligne({ designation: 'TEST Ligne enregistrée', nature: 'ARTICLE', quantite: '2', prixUnitaireHt: '9,90', periodePrix: 'AN', tauxTva: '20', dateDebut: '01-01-2027', unite: '  ', ligneId: 'ligne-enregistree-1' }),
      ligne({
        designation: 'TEST Fiche reprise', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '15', tauxTva: '10', unite: 'forfait', ligneId: null,
        catalogue: { famille: 'prestations', id: 'fiche-1', reference: 'TEST-PRE-1' },
      }),
    ],
  })).lignes;
  assert.deepEqual(lignes, [
    { designation: 'TEST Ligne enregistrée', nature: 'ARTICLE', quantite: '2', prixUnitaireHt: '9,90', periodePrix: 'MOIS', tauxTva: '20', ligneId: 'ligne-enregistree-1' },
    { designation: 'TEST Fiche reprise', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '15', periodePrix: 'MOIS', tauxTva: '10', unite: 'forfait', catalogueFamille: 'prestations', catalogueId: 'fiche-1', ligneId: null },
  ]);
});

// Cadrage : « `prixPeriodeHt` envoyé seulement s'il a été changé », comme à la création d'un contrat (C7 du contrôle de
// cohérence du correctif des montants : la ligne suit sinon la remise). Le prix prérempli d'une unité est calculé avec la remise
// SAISIE sur le devis : 22,22 × 3 × (1 − 2,5 %) = 64,9935 → 64,99 ; sans remise, 66,66. Écarte : un prix prérempli non touché
// envoyé (la ligne ne suivrait plus la remise) ; un prérempli calculé sans la remise saisie (66,66 serait alors omis à 2,5 % et
// 64,99 envoyé) ; un prix de période envoyé sur un abonnement non remisable (mensuel ou à terme échu : refusé par le serveur).
test('prix de la période d’une ligne nouvelle : envoyé seulement s’il diffère du prix prérempli avec la remise saisie, et seulement sur un abonnement remisable', () => {
  const prixEnvoye = (prixPeriodeHt: string | null, extra: Partial<SaisieAbonnementDevis> = {}) => envoye(saisieA({
    ...extra, lignes: [ligne({ designation: 'TEST Détecteur', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '22,22', tauxTva: '20', prixPeriodeHt })],
  })).lignes![0].prixPeriodeHt;
  assert.equal(prixEnvoye(null), undefined, 'non touché : absent');
  assert.equal(prixEnvoye('64,99'), undefined, 'égal au prérempli à 2,5 % : absent');
  assert.equal(prixEnvoye('64,98'), '64,98', 'changé d’un centime : envoyé tel que tapé');
  assert.equal(prixEnvoye('66,66'), '66,66', 'prérempli sans remise, alors que la remise saisie est de 2,5 % : envoyé');
  assert.equal(prixEnvoye('66,66', { tauxRemise: '' }), undefined, 'sans remise saisie, 66,66 est le prérempli : absent');
  assert.equal(prixEnvoye('63,31', { periodiciteFacturationMois: '1' }), undefined, 'mensuel : jamais de prix de période');
  assert.equal(prixEnvoye('63,31', { terme: 'ECHU' }), undefined, 'à terme échu : jamais de prix de période');
});

// --- Modification d'un brouillon ---

// Abonnement tel que GET /api/devis le rend (jeu A de devis-abonnement.test.mjs, ATTENDU_A, avec ses identifiants).
const LU_A: AbonnementDevisLu = {
  id: 'abonnement-a', devisId: 'devis-a',
  periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12, preavisMois: 1,
  tauxRemise: 2.5, tauxAugmentation: 2.75, dateDebutPrevue: '2027-03-01T00:00:00.000Z',
  lignes: [
    { id: 'ligne-a-1', devisAbonnementId: 'abonnement-a', ordre: 0, designation: 'TEST Télésurveillance', nature: 'PRESTATION', quantite: 0.5, prixUnitaireHt: 30.17, prixPeriodeHt: null, tauxTva: 20, unite: 'mois', reference: null, catalogueFamille: null, catalogueId: null, prixMensuelBase: 15.09, prixPeriode: 44.12, equivalentMensuel: 14.71, remiseAffichee: 2.52 },
    { id: 'ligne-a-2', devisAbonnementId: 'abonnement-a', ordre: 1, designation: 'TEST Location du transmetteur', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 12.05, prixPeriodeHt: null, tauxTva: 10, unite: null, reference: null, catalogueFamille: null, catalogueId: null, prixMensuelBase: 12.05, prixPeriode: 35.25, equivalentMensuel: 11.75, remiseAffichee: 2.49 },
    { id: 'ligne-a-3', devisAbonnementId: 'abonnement-a', ordre: 2, designation: 'TEST Maintenance du détecteur', nature: 'PRESTATION', quantite: 1.5, prixUnitaireHt: 22.22, prixPeriodeHt: 63.31, tauxTva: 20, unite: null, reference: null, catalogueFamille: null, catalogueId: null, prixMensuelBase: 33.33, prixPeriode: 94.97, equivalentMensuel: 31.66, remiseAffichee: 5.02 },
  ],
  totaux: { mensuel: { totalHt: 60.47, totalTva: 10.89, totalTtc: 71.36 }, periode: { totalHt: 174.34, totalTva: 31.35, totalTtc: 205.69 } },
} as AbonnementDevisLu;
// Jeu B : semestriel à échoir, remise de 0 %, augmentation de 0 %, sans engagement, préavis de 0 mois, sans date de début, une
// ligne reprise du catalogue à 1 234,56 € par mois et 5,5 % de TVA.
const LU_B: AbonnementDevisLu = {
  id: 'abonnement-b', devisId: 'devis-b',
  periodiciteFacturationMois: 6, terme: 'A_ECHOIR', dureeEngagementMois: null, reconductionTacite: null, dureeReconductionMois: null, preavisMois: 0,
  tauxRemise: 0, tauxAugmentation: 0, dateDebutPrevue: null,
  lignes: [
    { id: 'ligne-b-1', devisAbonnementId: 'abonnement-b', ordre: 0, designation: 'TEST Fiche reprise', nature: 'PRESTATION', quantite: 2, prixUnitaireHt: 1234.56, prixPeriodeHt: null, tauxTva: 5.5, unite: null, reference: 'TEST-PRE-1', catalogueFamille: 'prestations', catalogueId: 'fiche-1', prixMensuelBase: 2469.12, prixPeriode: 14814.72, equivalentMensuel: 2469.12, remiseAffichee: 0 },
  ],
  totaux: { mensuel: { totalHt: 2469.12, totalTva: 135.8, totalTtc: 2604.92 }, periode: { totalHt: 14814.72, totalTva: 814.81, totalTtc: 15629.53 } },
} as AbonnementDevisLu;

// Cadrage : « nombres en saisie à virgule, `ligneId` gardé, prix de période enregistré repris ». Écarte : un nombre en texte à
// point (« 0.5 », refusé par aucun motif mais relu autrement) ; un montant avec séparateur des milliers (« 1 234,56 », refusé par
// le motif du champ, MOTIF_PRIX_DEVIS) ; 0 lu comme vide (préavis, remise ou augmentation à 0 perdus : « préavis » vide refusé
// à l'enregistrement, remise vide envoyée null, augmentation vide refusée) ; une date ISO lue en heure locale (28-02-2027 au
// fuseau du test) ; l'identifiant de la ligne perdu.
test('modification d’un brouillon : l’abonnement rendu par l’API remplit la saisie (nombres à virgule, sans séparateur des milliers, 0 gardé, date JJ-MM-AAAA au jour civil, ligneId et prix de période enregistrés repris)', () => {
  const a = abonnementEnEdition(LU_A);
  const { lignes: lignesA, ...conditionsA } = a;
  assert.deepEqual(conditionsA, {
    periodiciteFacturationMois: '3', terme: 'A_ECHOIR', tauxRemise: '2,5', tauxAugmentation: '2,75', engagement: 'AVEC', dureeEngagementMois: '12',
    reconductionTacite: 'OUI', dureeReconductionMois: '12', preavisMois: '1', dateDebutPrevue: '01-03-2027',
  });
  assert.deepEqual(lignesA.map(sansBaseNiDate), [
    { designation: 'TEST Télésurveillance', nature: 'PRESTATION', quantite: '0,5', prixUnitaireHt: '30,17', prixPeriodeHt: null, tauxTva: '20', unite: 'mois', catalogue: null, ligneId: 'ligne-a-1' },
    { designation: 'TEST Location du transmetteur', nature: 'ARTICLE', quantite: '1', prixUnitaireHt: '12,05', prixPeriodeHt: null, tauxTva: '10', unite: '', catalogue: null, ligneId: 'ligne-a-2' },
    { designation: 'TEST Maintenance du détecteur', nature: 'PRESTATION', quantite: '1,5', prixUnitaireHt: '22,22', prixPeriodeHt: '63,31', tauxTva: '20', unite: '', catalogue: null, ligneId: 'ligne-a-3' },
  ]);

  const b = abonnementEnEdition(LU_B);
  const { lignes: lignesB, ...conditionsB } = b;
  assert.deepEqual(conditionsB, {
    periodiciteFacturationMois: '6', terme: 'A_ECHOIR', tauxRemise: '0', tauxAugmentation: '0', engagement: 'SANS', dureeEngagementMois: '',
    reconductionTacite: '', dureeReconductionMois: '', preavisMois: '0', dateDebutPrevue: '',
  });
  assert.deepEqual(lignesB.map(sansBaseNiDate), [
    { designation: 'TEST Fiche reprise', nature: 'PRESTATION', quantite: '2', prixUnitaireHt: '1234,56', prixPeriodeHt: null, tauxTva: '5,5', unite: '', catalogue: { famille: 'prestations', id: 'fiche-1', reference: 'TEST-PRE-1' }, ligneId: 'ligne-b-1' },
  ]);

  // Remise absente (null) et reconduction non tacite.
  const c = abonnementEnEdition({ ...LU_A, tauxRemise: null, reconductionTacite: false, dureeReconductionMois: null } as AbonnementDevisLu);
  assert.deepEqual([c.tauxRemise, c.reconductionTacite, c.dureeReconductionMois], ['', 'NON', '']);
});

// Le brouillon renvoyé sans changement : les conditions et lignes enregistrées, ligneId compris, et le prix de période enregistré
// de la ligne 3 (63,31, différent du prérempli 64,99) ; une remise de 0 % renvoyée « 0 » (et non null, qui retirerait la remise
// saisie) ; sans engagement, null.
test('modification d’un brouillon renvoyé sans changement : le corps reprend l’abonnement enregistré, lignes et identifiants compris', () => {
  assert.deepEqual(lisible(envoye(abonnementEnEdition(LU_A))), {
    periodiciteFacturationMois: '3', terme: 'A_ECHOIR', tauxRemise: '2,5', tauxAugmentation: '2,75',
    dureeEngagementMois: '12', reconductionTacite: true, dureeReconductionMois: '12', preavisMois: '1', dateDebutPrevue: '01-03-2027',
    lignes: [
      { ...LIGNES_A_ENVOYEES[0], ligneId: 'ligne-a-1' },
      { ...LIGNES_A_ENVOYEES[1], ligneId: 'ligne-a-2' },
      { ...LIGNES_A_ENVOYEES[2], ligneId: 'ligne-a-3' },
    ],
  });
  const b = lisible(envoye(abonnementEnEdition(LU_B)));
  assert.deepEqual(b, {
    periodiciteFacturationMois: '6', terme: 'A_ECHOIR', tauxRemise: '0', tauxAugmentation: '0', dureeEngagementMois: null, preavisMois: '0', dateDebutPrevue: null,
    lignes: [{ designation: 'TEST Fiche reprise', nature: 'PRESTATION', quantite: '2', prixUnitaireHt: '1234,56', periodePrix: 'MOIS', tauxTva: '5,5', catalogueFamille: 'prestations', catalogueId: 'fiche-1', ligneId: 'ligne-b-1' }],
  });
});

// Cadrage : « `prixPeriodeHt` envoyé seulement s'il a été changé (ou s'il était enregistré) ». Prix de période enregistré égal
// au prérempli (22,22 × 3 × 0,975 = 64,9935 → 64,99) : la règle du changement seule (prixPeriodeAEnvoyer, C7) l'omettrait, et la
// ligne enregistrée perdrait son prix de période saisi ; il est donc renvoyé. Une ligne enregistrée sans prix de période n'en
// envoie pas.
test('prix de la période enregistré, égal au prix prérempli : renvoyé quand même ; une ligne enregistrée sans prix de période n’en envoie pas', () => {
  const lu = {
    ...LU_A,
    lignes: [
      { ...LU_A.lignes[2], id: 'ligne-c-1', quantite: 1, prixPeriodeHt: 64.99 },
      { ...LU_A.lignes[0], id: 'ligne-c-2' },
    ],
  } as AbonnementDevisLu;
  const saisie = abonnementEnEdition(lu);
  assert.equal(saisie.lignes[0].prixPeriodeHt, '64,99', 'prix enregistré repris dans la saisie');
  const [avecPrix, sansPrix] = envoye(saisie).lignes!;
  assert.equal(avecPrix.prixPeriodeHt, '64,99', 'prix enregistré égal au prérempli : renvoyé');
  assert.equal(avecPrix.ligneId, 'ligne-c-1');
  assert.equal('prixPeriodeHt' in sansPrix, false, 'ligne enregistrée sans prix de période : aucun prix envoyé');
});

// --- Résumé de la liste ---

// Cadrage, section 3 : texte exact, montants du serveur (`totaux.periode`), au format des montants de la même ligne de la liste
// (fmtMontantDocument : « 205,69 € », espace ordinaire avant « € », espace fine insécable des milliers). Écarte : le total d'un
// mois affiché au lieu de celui d'une période (« 71,36 € TTC par trimestre (60,47 € HT) ») ; HT et TTC intervertis ; un total
// recalculé (mois × 3 : 214,08 € TTC) ; le terme « échu » au lieu de « à terme échu » ; la date en ISO ou lue la veille au fuseau du
// test ; une date « début le » sans date annoncée.
test('résumé de la liste : « Abonnement trimestriel à échoir : 205,69 € TTC par trimestre (174,34 € HT) · début le 01-03-2027 », total d’une période du serveur, date seulement si annoncée', () => {
  assert.equal(resumeAbonnementDevis(LU_A), 'Abonnement trimestriel à échoir : 205,69 € TTC par trimestre (174,34 € HT) · début le 01-03-2027');
  assert.equal(resumeAbonnementDevis({ ...LU_A, dateDebutPrevue: null } as AbonnementDevisLu), 'Abonnement trimestriel à échoir : 205,69 € TTC par trimestre (174,34 € HT)');
  assert.equal(resumeAbonnementDevis(LU_B), 'Abonnement semestriel à échoir : 15\u202f629,53 € TTC par semestre (14\u202f814,72 € HT)');
  const totaux = { mensuel: { totalHt: 10, totalTva: 2, totalTtc: 12 }, periode: { totalHt: 120.5, totalTva: 24.1, totalTtc: 144.6 } };
  assert.equal(resumeAbonnementDevis({ ...LU_A, periodiciteFacturationMois: 1, terme: 'ECHU', dateDebutPrevue: '2027-01-31T00:00:00.000Z', totaux } as AbonnementDevisLu),
    'Abonnement mensuel à terme échu : 144,60 € TTC par mois (120,50 € HT) · début le 31-01-2027');
  assert.equal(resumeAbonnementDevis({ ...LU_A, periodiciteFacturationMois: 6, terme: 'ECHU', dateDebutPrevue: '2027-07-01T00:00:00.000Z', totaux } as AbonnementDevisLu),
    'Abonnement semestriel à terme échu : 144,60 € TTC par semestre (120,50 € HT) · début le 01-07-2027');
  assert.equal(resumeAbonnementDevis({ ...LU_A, periodiciteFacturationMois: 12, terme: 'A_ECHOIR', dateDebutPrevue: null, totaux } as AbonnementDevisLu),
    'Abonnement annuel à échoir : 144,60 € TTC par an (120,50 € HT)');
});
