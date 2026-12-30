import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AffairesComptees } from '../src/components/commissions/AffairesCommissions.tsx';
import { BandeauMois } from '../src/components/commissions/BandeauMois.tsx';
import { ContratsCommissions } from '../src/components/commissions/ContratsCommissions.tsx';
import {
  LIBELLES_TYPE_CONTRAT, TEXTE_ARRONDI_CONTRATS, TEXTE_CONTRAT_FIGE, texteContratSansMontant, texteContratTardif, texteLigneContrat, texteLignesRetenues, type LigneContrat,
  type LigneContratSansMontant,
} from '../src/lib/commissionsContrats.ts';
import { LIBELLES_TYPE } from '../src/lib/contratsRecurrents.ts';
import {
  AIDE_REMPLACEMENT, LIBELLE_REMPLACEMENT, TEXTE_COMMERCIAL_REMPLACEMENT, TEXTE_REMPLACEMENT_FIGE, optionRemplacable, texteAlerteRemplacement, texteCalculRemplacement,
  texteContratRemplace, type DetailRemplacement,
} from '../src/lib/remplacementContrat.ts';
import {
  LIBELLES_NATURE, LIBELLES_STATUT_MOIS, TEXTE_APRES_FIN_CONTRAT, TEXTE_CALCUL_SEUL, TEXTE_MES_COMMISSIONS, TEXTE_MONTANT_DU_NEGATIF, TEXTE_PERTE, TEXTE_PERTE_COMPLEMENT,
  TEXTE_MOIS_ORIGINE_INVALIDE, TEXTE_PREMIER_ARRETE, TEXTE_PRESCRIPTION, TEXTE_RETENUE, TEXTE_SANS_PLAN, TEXTE_TARDIVE, aRegularisationNegative,
  bornesLisibles, chantiersDuReleve, cleDuMoisSaisi, dernierMoisNavigable, estEnPerte, libelleBareme, libelleMois, moisDecale,
  montantParDifferenceLisible, texteComplement, texteConfirmationArrete, texteDateFin, texteTransition, triParFaitGenerateur,
  type Complement, type EnteteMois, type LigneAffaire, type LigneComptee, type LigneSansMontant, type ProchainArrete, type RegularisationLue, type ReleveCommercial,
} from '../src/lib/commissions.ts';

// Lot (i), sous-lot I-3a (écran des commissions de l'administration) : cadrage d'I-3, version 2, #1080, commentaire 8157037985,
// § 3 (« Écran », « Textes repris mot pour mot », « Textes rédigés par Claude Code ») et § 4 (« Unitaires du client : libellés,
// formats, fmtEuroCentime »). Fonctions pures et textes de client/src/lib/commissions.ts, appelés directement. Réserves de
// l'expert-comptable citées : R-1102-4 (avis sur #1102), R-1104-3 (avis sur #1104), R-1106-2 (avis sur #1106).
//
// Ce fichier doit être inscrit au script `test:unit` de client/package.json, sans quoi il n'est pas lancé (demande faite à Claude
// Code : le rédacteur des tests ne modifie pas package.json). `test:unit` tourne sous TZ=Pacific/Gambier (UTC−9) : les jours et les
// mois sont des textes AAAA-MM-JJ et AAAA-MM, aucun n'est lu au fuseau du processus (un jour lu ainsi reculerait d'un jour).

// Format monétaire fr-FR d'Intl (fmtEuroCentime, lib/formats.ts) : espace fine insécable (U+202F) des milliers, espace insécable
// (U+00A0) avant « € ».
const F = '\u202f';
const N = '\u00a0';

const ligne = (jourFaitGenerateur: string, chantier: string, base: number | null = 1000): LigneAffaire => ({
  chantierId: `id-${chantier}`, chantier, devis: null, faitGenerateur: 'COMMANDE', jourFaitGenerateur, jourPlan: jourFaitGenerateur,
  nature: 'CA', base, avoirsPartielsHt: 0, chiffreAffaires: base ?? 0, bareme: 'STANDARD',
});
const regularisation = (montant: number, annulee = false): RegularisationLue => ({
  id: `r-${montant}-${annulee}`, montant, motif: 'TEST motif', jour: '2025-05-10', chantier: null, moisOrigine: null, auteur: 'TEST Auteur',
  creeLe: '2025-05-10T08:00:00.000Z', annulation: annulee ? { le: '2025-05-11T08:00:00.000Z', par: 'TEST Autre', motif: 'TEST annulation' } : null, figee: false,
});
const releveAvec = (regularisations: RegularisationLue[]): ReleveCommercial => ({
  commercial: { id: 'k', name: 'TEST K', actif: true }, superAdmin: false, dateFinContrat: null, lignes: [], sansMontant: [],
  totaux: { chiffreAffaires: 0, baseStandard: 0, baseReduite: 0 },
  objectifs: { objectifCaMensuel: null, caAtteint: false, primeObjectifCa: 0, objectifMargeMensuel: null, margeAtteinte: false, primeObjectifMarge: 0, suiviAdministratif: false, primeSuiviAdministratif: 0 },
  commission: 0, montantCalcule: 0, complements: [], totalComplements: 0, regularisations, totalRegularisations: 0, montantDu: 0,
});

// --- Mois de commission ---

// Cadrage, § 3, écran, point 2 : « Mois affiché MM-AAAA avec ses bornes JJ-MM-AAAA » (M4 du contrôle de cohérence : le format des
// refus et du journal du serveur). Écarte : la clé AAAA-MM affichée telle quelle ; « 4-2025 » sans zéro ; un mois lu au fuseau.
test('mois de commission affiché MM-AAAA, bornes « du JJ-MM-AAAA au JJ-MM-AAAA »', () => {
  assert.equal(libelleMois('2025-04'), '04-2025');
  assert.equal(libelleMois('2024-12'), '12-2024');
  assert.equal(libelleMois('2027-01'), '01-2027');
  assert.equal(bornesLisibles('2025-05-21', '2025-06-20'), 'du 21-05-2025 au 20-06-2025');
  assert.equal(bornesLisibles('2026-12-21', '2027-01-20'), 'du 21-12-2026 au 20-01-2027');
});

// Cadrage, § 3, écran, point 2 : « mois précédent et suivant ». Écarte : un passage d'année faux (« 2025-00 », « 2024-13 ») ; un
// décalage qui ne compte que les mois sans les années.
test('mois précédent et suivant : passage d’année dans les deux sens, décalages de plusieurs mois, zéro', () => {
  assert.equal(moisDecale('2025-01', -1), '2024-12');
  assert.equal(moisDecale('2024-12', 1), '2025-01');
  assert.equal(moisDecale('2025-06', 1), '2025-07');
  assert.equal(moisDecale('2025-03', -15), '2023-12');
  assert.equal(moisDecale('2025-12', 13), '2027-01');
  assert.equal(moisDecale('2025-03', 0), '2025-03');
  assert.equal(moisDecale('2000-01', -1), '1999-12');
});

// Cadrage, § 3, écran, point 2 : « mois précédent et suivant, jusqu'au mois de commission du jour ». Le prochain mois à arrêter peut
// dépasser le mois du jour quand le jour de coupure a changé (bornes du mois ouvert) : il reste alors atteignable. Écarte : une
// navigation bornée au seul prochain mois à arrêter (le mois du jour, ouvert, deviendrait inaccessible) ; bornée au seul mois du
// jour (le prochain mois à arrêter serait hors d'atteinte).
test('dernier mois navigable : le mois de commission du jour, ou le prochain mois à arrêter s’il le dépasse', () => {
  const prochain = (mois: string, moisDuJour: string): ProchainArrete => ({ mois, premierJour: `${mois}-01`, dernierJour: `${mois}-28`, termine: mois < moisDuJour, moisDuJour, premier: false });
  assert.equal(dernierMoisNavigable(prochain('2024-03', '2026-12')), '2026-12');
  assert.equal(dernierMoisNavigable(prochain('2027-01', '2026-12')), '2027-01');
  assert.equal(dernierMoisNavigable(prochain('2026-12', '2026-12')), '2026-12');
});

// --- Libellés des codes (cadrage, § 3, écran, point 4 : « Chaque code reçoit un libellé ») ---

test('libellés des statuts du mois, de la nature de la base et du barème (libellé de la société pour le barème réduit)', () => {
  // « Mois ouvert (montants indicatifs) » : libellé changé par les corrections d'audit de #1110 (consigne de Claude Code au rédacteur
  // des tests). Écarte : l'ancien libellé « Mois ouvert : montants indicatifs ».
  assert.deepEqual(LIBELLES_STATUT_MOIS, { OUVERT: 'Mois ouvert (montants indicatifs)', ARRETE: 'Mois arrêté', REPUTE_ARRETE: 'Mois réputé arrêté' });
  assert.deepEqual(LIBELLES_NATURE, { CA: 'Chiffre d’affaires', MARGE: 'Marge' });
  assert.equal(libelleBareme('STANDARD', 'Barème SAV'), 'Barème standard');
  assert.equal(libelleBareme('REDUIT', 'Barème SAV'), 'Barème SAV');
  // Libellé de la société vide : repli sur « Barème réduit », et non une cellule vide.
  assert.equal(libelleBareme('REDUIT', ''), 'Barème réduit');
});

// --- Textes repris mot pour mot des réserves de l'expert-comptable (cadrage, § 3, « Textes repris mot pour mot ») ---

// R-1102-4 (a) de l'avis sur #1102 (R-1100-1) : « réduit la base du mois, sans part » ; R-1106-2 (e) de l'avis sur #1106, dans un
// complément : « réduit la base du mois d'origine, sans part » ; R-1102-4 (b) (R-1096-3) : « Montant indicatif, non compté : fait
// générateur postérieur à la date de fin du contrat. » ; R-1106-2 (b) : « Part indicative dans le mois d'origine recalculé ; le
// montant versé est le complément de ce mois. » Apostrophes typographiques à l'écran, comme les autres textes des écrans.
test('textes des réserves repris mot pour mot : perte (mois et complément), affaire après la fin du contrat, affaire tardive', () => {
  assert.equal(TEXTE_PERTE, 'réduit la base du mois, sans part');
  assert.equal(TEXTE_PERTE_COMPLEMENT, 'réduit la base du mois d’origine, sans part');
  assert.equal(TEXTE_APRES_FIN_CONTRAT, 'Montant indicatif, non compté : fait générateur postérieur à la date de fin du contrat.');
  assert.equal(TEXTE_TARDIVE, 'Part indicative dans le mois d’origine recalculé ; le montant versé est le complément de ce mois.');
});

// Cadrage, § 3, « Textes rédigés par Claude Code », soumis à l'avis de l'expert-comptable sur la PR : R-1102-4 (b) (calcul seul),
// sans plan, date de fin (R-1102-4 d, R-1104-3 c), mois de transition (R-1102-4 d ; Q-I-19, « Mois ajusté, objectifs entiers »),
// montant dû négatif au mois ouvert (R-1104-3 c), confirmation de l'arrêté ; texte du premier arrêté (N-5 de l'avis sur #1106,
// § 3, écran, point 6). Dates en JJ-MM-AAAA, mois en MM-AAAA. Écarte : une date en AAAA-MM-JJ dans un texte ; un mois en AAAA-MM
// dans la confirmation.
// Avis de l'expert-comptable sur #1110 (/home/user/travail-expert-1110/avis-1110.md), textes proposés repris mot pour mot, avec
// les apostrophes typographiques des écrans : R-1110-2 (a), calcul seul (§ 4.1 : « davantage … moins … ») ; R-1110-2 (b), sans plan,
// les deux conditions de Q-I-17 (§ 4.2) ; R-1110-2 (c), confirmation (§ 4.7 : « est reprise dans un complément calculé pour ce
// mois », et non « est payée par un complément ») ; recommandations du § 7.2 : phrase de la base figée dans la confirmation (§ 4.7)
// et phrase V-I2b-4 au premier arrêté (§ 4.6). Écarte : les textes d'avant l'avis.
test('textes rédigés par Claude Code, corrigés par l’avis sur #1110, mot pour mot : calcul seul, sans plan, date de fin, mois de transition, montant dû négatif, confirmation de l’arrêté, premier arrêté', () => {
  assert.equal(TEXTE_CALCUL_SEUL, 'Chaque montant indicatif d’une affaire postérieure à la fin du contrat est calculé seul, comme si elle était la seule ajoutée au mois. Plusieurs affaires ajoutées ensemble ne donnent pas la somme de leurs montants : davantage par une tranche supérieure ou une prime d’objectif, moins par une affaire en perte ou une tranche à taux plus bas. Une régularisation qui en couvre plusieurs se calcule ensemble.');
  assert.equal(TEXTE_SANS_PLAN, 'Aucun plan commercial attribué ni au jour du plan (signature du devis, à défaut création du chantier), ni au jour du fait générateur : aucune commission.');
  assert.equal(texteDateFin('2025-04-15'), 'Date de fin appliquée aux commissions : 15-04-2025.');
  assert.equal(texteTransition('2025-06-01', '2025-06-20'), 'Mois de transition, après un changement du jour de coupure : du 01-06-2025 au 20-06-2025 ; les objectifs restent entiers.');
  assert.equal(TEXTE_MONTANT_DU_NEGATIF, 'Montant dû négatif : l’arrêté de ce mois sera refusé tant qu’il le reste.');
  // Depuis I-4b-2a : T26 de l’avis de l’expert-comptable sur le cadrage d’I-4 (§ 5), ajouté mot pour mot. Écarte : confirmation sans les contrats.
  assert.equal(texteConfirmationArrete('2025-04'), 'Arrêter les commissions de 04-2025 ? Le relevé de chaque commercial sera figé. La base de chaque affaire est prise à cet instant : les avoirs et coûts saisis ensuite ne la changent plus. Un arrêté ne s’annule pas : une erreur se corrige ensuite par une régularisation motivée ; une affaire de ce mois connue plus tard est reprise dans un complément calculé pour ce mois. La base de chaque contrat est prise de même ; un contrat signé ce mois et connu plus tard est compté au premier mois ouvert.');
  // Sous-lot I-4b-1 : le premier arrêté part aussi d'un contrat signé d'un commercial (règle 12 du cadrage d'I-4, version 2).
  assert.equal(TEXTE_PREMIER_ARRETE, 'Le premier arrêté part du mois le plus ancien qui a une affaire, un contrat signé d’un commercial ou une prime de suivi marquée, même ancienne ; les mois suivants s’arrêtent ensuite un par un, dans l’ordre. Avant ce premier arrêté, vérifiez les commissions de ces mois déjà versées hors d’Iris : le relevé les compterait à nouveau.');
});

// --- Montants, au centime (cadrage, § 3, écran, point 7 : « Tous les montants au centime (fmtEuroCentime, jamais fmtEuro) ») ---

// R-1106-2 (a) de l'avis sur #1106 : « Complément du mois d'origine MM-AAAA (affaires tardives) : mois recalculé X € − montant arrêté
// Y € − compléments déjà versés Z € = C € (jamais négatif). », les quatre montants lus du serveur (montantRecalcule, montant arrêté
// d'origine, compléments antérieurs, montant), au centime en devise. Valeurs choisies pour que chaque autre lecture se voie :
// 1 234,50 € (à l'euro près, fmtEuro : « 1 235 € ») ; 84,49 € (à l'euro près : « 84 € ») ; 150,01 € (à l'euro près : « 150 € ») ;
// 1 000,00 € (forme des documents, fmtMontantDocument : espace ordinaire avant « € », et non l'espace insécable d'Intl). Les quatre
// montants sont distincts : un montant mis à la place d'un autre se voit.
test('libellé du complément (R-1106-2 a) : mois d’origine MM-AAAA et ses quatre montants, au centime en devise, dans l’ordre du texte', () => {
  const k: Complement = { moisOrigine: '2024-08', statutOrigine: 'ARRETE', montantRecalcule: 1234.5, montantArreteOrigine: 1000, complementsAnterieurs: 84.49, montant: 150.01, lignes: [], sansMontant: [] };
  assert.equal(texteComplement(k),
    `Complément du mois d’origine 08-2024 (affaires tardives) : mois recalculé 1${F}234,50${N}€ − montant arrêté 1${F}000,00${N}€ − compléments déjà versés 84,49${N}€ = 150,01${N}€ (jamais négatif).`);
  // Mois réputé arrêté (montant arrêté nul) : même texte, 0,00 € pour le montant arrêté et les compléments déjà versés.
  assert.equal(texteComplement({ ...k, moisOrigine: '2024-12', statutOrigine: 'REPUTE_ARRETE', montantRecalcule: 150, montantArreteOrigine: 0, complementsAnterieurs: 0, montant: 150 }),
    `Complément du mois d’origine 12-2024 (affaires tardives) : mois recalculé 150,00${N}€ − montant arrêté 0,00${N}€ − compléments déjà versés 0,00${N}€ = 150,00${N}€ (jamais négatif).`);
});

// R-1102-4 (b) de l'avis sur #1102 : plancher à zéro, « Il faut afficher 0,00 € ou "aucun montant" » ; cadrage, § 3 : « 0,00 €
// affiché "aucun montant" ». L'arrondi et le plancher sont faits par le serveur (montantParDifferenceAffiche) : l'écran ne fait que
// les lire. Valeurs : 5,01 € (exemple 7 de l'avis : différence des arrondis), 580,00 € (K3 des tests de #1102). Écarte : « 0,00 € »
// affiché pour un montant nul ; « null » ou une cellule vide pour une affaire sans montant par différence (version absente) ; un
// montant à l'euro près (« 5 € »).
test('montant par différence affiché : « aucun montant » pour 0 et pour null, sinon au centime en devise', () => {
  assert.equal(montantParDifferenceLisible(0), 'aucun montant');
  assert.equal(montantParDifferenceLisible(null), 'aucun montant');
  assert.equal(montantParDifferenceLisible(5.01), `5,01${N}€`);
  assert.equal(montantParDifferenceLisible(580), `580,00${N}€`);
  assert.equal(montantParDifferenceLisible(1250.5), `1${F}250,50${N}€`);
});

// R-1102-4 (a) : une affaire en perte (base négative) « réduit la base du mois, sans part ». Écarte : une base nulle lue comme une
// perte ; une base masquée (null, marge masquée au commercial) lue comme une perte.
test('affaire en perte : base strictement négative seulement (ni nulle, ni masquée)', () => {
  assert.equal(estEnPerte(ligne('2025-04-10', 'A', -500)), true);
  assert.equal(estEnPerte(ligne('2025-04-10', 'A', -0.01)), true);
  assert.equal(estEnPerte(ligne('2025-04-10', 'A', 0)), false);
  assert.equal(estEnPerte(ligne('2025-04-10', 'A', null)), false);
  assert.equal(estEnPerte(ligne('2025-04-10', 'A', 3600)), false);
});

// --- Tri et notes ---

// Règle 9 du cadrage du lot (i) : tri par date du fait générateur ; cadrage, § 3, écran, point 4 : « affaires comptées (triables par
// date du fait générateur) ». Données dans un ordre qui n'est ni celui des dates ni celui des noms. Écarte : un tri par nom (Alpha,
// Bravo, Zulu) ; l'ordre reçu ; un tri décroissant par défaut ; un tri qui modifie la liste reçue (état de React).
test('tri des affaires par date du fait générateur, croissant par défaut, puis par chantier à date égale ; décroissant sur demande ; liste reçue inchangée', () => {
  const lignes = [ligne('2025-04-10', 'Bravo'), ligne('2025-04-26', 'Alpha'), ligne('2025-04-05', 'Zulu'), ligne('2025-04-10', 'Alpha')];
  const copie = lignes.map((l) => l.chantier);
  assert.deepEqual(triParFaitGenerateur(lignes).map((l) => [l.jourFaitGenerateur, l.chantier]),
    [['2025-04-05', 'Zulu'], ['2025-04-10', 'Alpha'], ['2025-04-10', 'Bravo'], ['2025-04-26', 'Alpha']]);
  assert.deepEqual(triParFaitGenerateur(lignes, 'asc').map((l) => l.chantier), ['Zulu', 'Alpha', 'Bravo', 'Alpha']);
  assert.deepEqual(triParFaitGenerateur(lignes, 'desc').map((l) => l.jourFaitGenerateur), ['2025-04-26', '2025-04-10', '2025-04-10', '2025-04-05']);
  assert.deepEqual(lignes.map((l) => l.chantier), copie, 'liste reçue inchangée');
  // Changement de mois et d'année : comparaison des jours AAAA-MM-JJ, et non du texte JJ-MM-AAAA (« 31-12-2026 » > « 01-01-2027 »).
  assert.deepEqual(triParFaitGenerateur([ligne('2027-01-01', 'B'), ligne('2026-12-31', 'A')]).map((l) => l.jourFaitGenerateur), ['2026-12-31', '2027-01-01']);
});

// R-1104-3 (a) de l'avis sur #1104 : la note R-I2b-1 au relevé « dès qu'une [régularisation] est négative » (cadrage, § 3, écran,
// point 4). Depuis I-3b (N5 du contrôle de cohérence de #1110, consigne de Claude Code au rédacteur des tests) : « dès qu'une
// régularisation négative y figure », annulée ou non, puisque l'annulée reste listée au relevé. Écarte : la note pour une
// régularisation positive seule ; pas de note pour une négative annulée ; pas de note quand une négative est mêlée à des positives.
test('note des régularisations négatives : dès qu’une régularisation négative figure au relevé, annulée ou non', () => {
  assert.equal(aRegularisationNegative(releveAvec([])), false);
  assert.equal(aRegularisationNegative(releveAvec([regularisation(120)])), false);
  assert.equal(aRegularisationNegative(releveAvec([regularisation(120, true)])), false);
  assert.equal(aRegularisationNegative(releveAvec([regularisation(-50, true)])), true);
  assert.equal(aRegularisationNegative(releveAvec([regularisation(120), regularisation(-0.01)])), true);
  assert.equal(aRegularisationNegative(releveAvec([regularisation(-50, true), regularisation(-20)])), true);
});

// --- Saisie des régularisations (sous-lot I-3b ; cadrage d'I-3, version 2, #1080, commentaire 8157037985, § 2) ---

// Mois d'origine saisi à l'écran en MM-AAAA, comme tous les mois affichés (M4 du contrôle de cohérence d'I-3), envoyé à l'API en
// clé AAAA-MM ; vide : aucun mois d'origine (facultatif, null) ; toute autre saisie : undefined, refusée par l'écran sans appel
// (« Mois d'origine attendu au format MM-AAAA. »). Écarte : la clé AAAA-MM acceptée telle quelle à la saisie (l'écran ne l'affiche
// jamais) ; un mois 13 ou 00 ; un mois sans zéro ; une année à deux chiffres ; la barre oblique ; un vide envoyé comme chaîne.
test('mois d’origine saisi : « MM-AAAA » donne la clé AAAA-MM de l’API, le vide donne null, toute autre saisie undefined', () => {
  assert.equal(cleDuMoisSaisi('03-2025'), '2025-03');
  assert.equal(cleDuMoisSaisi('12-2024'), '2024-12');
  assert.equal(cleDuMoisSaisi('  01-2026  '), '2026-01', 'blancs de bord retirés');
  assert.equal(cleDuMoisSaisi(''), null);
  assert.equal(cleDuMoisSaisi('   '), null);
  for (const saisie of ['2025-03', '13-2025', '00-2025', '3-2025', '03-25', '03/2025', '03-20255', 'mars 2025', '03-2025-01']) {
    assert.equal(cleDuMoisSaisi(saisie), undefined, saisie);
  }
});

// Chantier d'une régularisation, facultatif : proposé parmi les affaires du relevé (affaires comptées, sans montant, et celles des
// compléments), une fois chacun (par identifiant), triés par nom dans l'ordre français. Écarte : les affaires des compléments
// oubliées ; un chantier répété ; deux chantiers homonymes fusionnés (l'un deviendrait impossible à choisir) ; un tri par code
// (« Étang » après « Zèbre »).
test('chantiers proposés pour une régularisation : affaires du mois, sans montant et des compléments, une fois chacune, triées par nom', () => {
  const comptee = (chantier: string, id = `id-${chantier}`): LigneComptee => ({
    ...ligne('2025-05-10', chantier), chantierId: id, version: { id: 'v', dateEffet: '2025-01-01', plan: { id: 'p', nom: 'TEST Plan' } }, montantIndicatif: 1,
  });
  const sansMontant = (chantier: string): LigneSansMontant => ({ ...ligne('2025-05-20', chantier), motif: 'APRES_FIN_CONTRAT', montantParDifference: 1, montantParDifferenceAffiche: 1 });
  const complement: Complement = {
    moisOrigine: '2025-04', statutOrigine: 'ARRETE', montantRecalcule: 0, montantArreteOrigine: 0, complementsAnterieurs: 0, montant: 0,
    lignes: [comptee('Béton')], sansMontant: [sansMontant('Zèbre'), sansMontant('Hangar')],
  };
  const releve: ReleveCommercial = {
    ...releveAvec([]), lignes: [comptee('Zèbre'), comptee('Atelier'), comptee('Atelier', 'id-Atelier-2')], sansMontant: [sansMontant('Étang'), sansMontant('Atelier')],
    complements: [complement],
  };
  assert.deepEqual(chantiersDuReleve(releve), [
    { id: 'id-Atelier', nom: 'Atelier' }, { id: 'id-Atelier-2', nom: 'Atelier' }, { id: 'id-Béton', nom: 'Béton' },
    { id: 'id-Étang', nom: 'Étang' }, { id: 'id-Hangar', nom: 'Hangar' }, { id: 'id-Zèbre', nom: 'Zèbre' },
  ]);
  assert.deepEqual(chantiersDuReleve(releveAvec([regularisation(10)])), [], 'relevé sans affaire : aucun chantier');
});

// Textes de la saisie, mot pour mot : R-1104-3 (d) de l'avis sur #1104 (commentaire 8152943374 de #1104, § 3.5 et § 7 :
// « Saisissez au plus ce que la paie peut retenir ce mois ; le reste se saisit les mois suivants. », apostrophe typographique de
// l'écran) ; rappel de la prescription (même réserve ; texte de Claude Code complété du point de départ recommandé par l'avis de
// l'expert-comptable sur #1112, L. 3245-1 lu sur code.travail.gouv.fr) ; refus de l'écran pour un mois d'origine mal saisi
// (consigne de Claude Code au rédacteur des tests).
test('textes de la saisie des régularisations, mot pour mot : retenue, prescription, mois d’origine mal saisi', () => {
  assert.equal(TEXTE_RETENUE, 'Saisissez au plus ce que la paie peut retenir ce mois ; le reste se saisit les mois suivants.');
  assert.equal(TEXTE_PRESCRIPTION, 'L’action en paiement ou en répétition du salaire se prescrit par trois ans à compter du jour où celui qui l’exerce a connu ou aurait dû connaître les faits lui permettant de l’exercer (C. trav. L. 3245-1).');
  assert.equal(TEXTE_MOIS_ORIGINE_INVALIDE, 'Mois d’origine attendu au format MM-AAAA.');
});

// --- « Mes commissions » du commercial (sous-lot I-3c-1 ; cadrage d'I-3, version 2, #1080, commentaire 8157037985, § 2, I-3c :
// « "Mes commissions" dans Résultat commercial […] (même composant de relevé, masquage du serveur) » ; consigne de Claude Code du
// 28-12-2026 au rédacteur des tests, commit de code da87a367) ---

// N-3 de l'avis de l'expert-comptable sur #1110 et N7 de #1111 : marge masquée au commercial, la base d'une ligne de nature marge
// n'est pas rendue (null) ; le serveur rend l'indicateur `enPerte` pour que l'écran écrive la perte « sans part ». Consigne :
// « estEnPerte lit enPerte d'abord, puis le signe de la base ». Écarte : la base seule (une perte masquée lue « non en perte » :
// l'écran écrirait une part de 0,00 €) ; « indicateur ou signe » (base −500 et indicateur faux donnerait vrai) ; « indicateur et
// signe » (base masquée et indicateur vrai donnerait faux) ; un indicateur faux ignoré au profit du signe. Le cas d'une base
// négative lue avec un indicateur faux n'est pas rendu par le serveur (l'indicateur n'accompagne qu'une base masquée) : il ne sert
// qu'à prouver que l'indicateur prime.
test('affaire en perte, marge masquée au commercial : l’indicateur du serveur décide quand la base est masquée, et prime sur le signe ; sans indicateur, le signe de la base', () => {
  const marge = (base: number | null, enPerte?: boolean): LigneAffaire => ({ ...ligne('2025-05-12', 'A2', base), nature: 'MARGE', ...(enPerte === undefined ? {} : { enPerte }) });
  assert.equal(estEnPerte(marge(null, true)), true, 'base masquée, perte rendue par le serveur');
  assert.equal(estEnPerte(marge(null, false)), false, 'base masquée, marge positive ou nulle');
  assert.equal(estEnPerte(marge(-500, false)), false, 'l’indicateur prime sur le signe');
  assert.equal(estEnPerte(marge(3600, true)), true, 'l’indicateur prime sur le signe');
  assert.equal(estEnPerte(marge(-370.35)), true, 'sans indicateur (marge visible, administration) : le signe');
  assert.equal(estEnPerte(marge(0)), false);
  assert.equal(estEnPerte(marge(null)), false, 'sans indicateur ni base : pas une perte');
});

// Texte d'en-tête de la carte « Mes commissions », rédigé par Claude Code (consigne : « TEXTE_MES_COMMISSIONS mot pour mot »),
// apostrophe typographique de l'écran. Écarte : tout changement du texte sans passer par le rédacteur des tests.
test('texte de la carte « Mes commissions », mot pour mot', () => {
  assert.equal(TEXTE_MES_COMMISSIONS, 'Votre relevé par mois de commission, selon votre plan commercial : indicatif tant que le mois n’est pas arrêté, figé ensuite.');
});

// Rendu statique des composants du relevé (react-dom/server), sous TZ=Pacific/Gambier. tsx compile le JSX en mode classique
// (React.createElement) : React est exposé en global pour ce seul rendu, comme journalChantier.test.ts.
(globalThis as { React?: typeof React }).React = React;
const texte = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, '\'').replace(/&amp;/g, '&');
const rangees = (html: string) => [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].slice(1).map((m) => [...m[1].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((c) => texte(c[1])));

// Relevé lu par le commercial, marge masquée (lecture que rend le serveur : bases de marge à null, indicateur) : mêmes affaires que
// les tests du serveur (commissions-mes-commissions.test.mjs, 05-2025) : A1, CA de 1 234,50 €, part 98,76 € ; A2, marge en perte
// (indicateur vrai), part 0 ; A3, marge positive, part 49,38 € ; Z0, marge nulle, part 0. Cellule « Base » : « non communiquée »
// pour une base masquée ; cellule « Part indicative » : « réduit la base du mois, sans part » pour la perte (R-1102-4 a de l'avis
// sur #1102), « réduit la base du mois d'origine, sans part » dans un complément (R-1106-2 e de l'avis sur #1106). Écarte : une
// part de « 0,00 € » écrite pour la perte masquée (comportement d'avant le lot, estEnPerte sur la seule base) ; la perte écrite
// pour la marge nulle ou positive ; « non communiquée » pour la base d'une ligne de CA ; une base masquée écrite « 0,00 € ».
test('relevé du commercial, marge masquée : base de marge « non communiquée », perte « réduit la base du mois, sans part » (et « du mois d’origine » dans un complément), parts des autres lignes au centime', () => {
  const version = { id: 'v', dateEffet: '2024-01-01', plan: { id: 'p', nom: 'TEST Plan' } };
  const comptee = (chantier: string, nature: 'CA' | 'MARGE', base: number | null, montantIndicatif: number, enPerte?: boolean): LigneComptee => ({
    ...ligne('2025-05-12', chantier, base), nature, chiffreAffaires: 1000, version, montantIndicatif, ...(enPerte === undefined ? {} : { enPerte }),
  });
  const lignes = [comptee('A1', 'CA', 1234.5, 98.76), comptee('A2', 'MARGE', null, 0, true), comptee('A3', 'MARGE', null, 49.38, false), comptee('Z0', 'MARGE', null, 0, false)];
  const rendu = (complement: boolean) => rangees(renderToStaticMarkup(React.createElement(AffairesComptees, { lignes, complement, libelleBaremeReduit: '' })));
  const mois = rendu(false);
  assert.deepEqual(mois.map((c) => [c[1].slice(0, 2), c[4], c[5]]), [
    ['A1', `1${F}234,50${N}€Chiffre d’affaires · Barème standard`, `98,76${N}€`],
    ['A2', 'non communiquéeMarge · Barème standard', TEXTE_PERTE],
    ['A3', 'non communiquéeMarge · Barème standard', `49,38${N}€`],
    ['Z0', 'non communiquéeMarge · Barème standard', `0,00${N}€`],
  ]);
  const complement = rendu(true);
  assert.deepEqual(complement.map((c) => [c[1].slice(0, 2), c[5]]), [
    ['A1', `98,76${N}€${TEXTE_TARDIVE}`], ['A2', TEXTE_PERTE_COMPLEMENT], ['A3', `49,38${N}€${TEXTE_TARDIVE}`], ['Z0', `0,00${N}€${TEXTE_TARDIVE}`],
  ]);
});

// Bandeau d'état d'un mois (BandeauMois, extrait de la page « Commissions » de l'administration par I-3c-1, « mêmes textes » ;
// cadrage d'I-3, § 3, écran, point 3 : « mention indicative au mois ouvert ; au mois arrêté, intitulé de la règle 9 et données de
// l'arrêté (bornes, fait générateur, coupure, méthode, auteur, instant en JJ-MM-AAAA dans le fuseau de la société) ; mention d'un
// mois réputé arrêté ; avertissements du serveur »). Instant de l'arrêté 2025-06-02T08:15:30Z, lu au fuseau de la société
// (Europe/Paris, UTC+2) : « 02-06-2025 10:15:30 », et non l'heure du poste (Gambier, UTC−9 : « 01-06-2025 23:15:30 ») ni l'UTC.
// Écarte : la mention écrite au mois arrêté ; l'intitulé ou l'auteur absents ; un mois affiché AAAA-MM ; des bornes en AAAA-MM-JJ.
test('bandeau du mois, commun à « Commissions » et à « Mes commissions » : mois ouvert (mention), arrêté (intitulé, auteur, instant au fuseau de la société, méthode), réputé arrêté (mention), transition et avertissements, réglages', () => {
  // Lignes du bandeau : les div enfants du cadre, chacune ramenée à son texte.
  const rendu = (donnees: EnteteMois, fuseau = 'Europe/Paris') => [...renderToStaticMarkup(React.createElement(BandeauMois, { donnees, fuseau })).replace(/^<div[^>]*>/, '').replace(/<\/div>$/, '')
    .matchAll(/<div[^>]*>(.*?)<\/div>/g)].map((m) => texte(m[1]));
  const reglages = { faitGenerateur: 'COMMANDE', jourCoupure: null };
  const mention = 'Montants indicatifs, recalculés à chaque lecture avec les réglages et les données du jour : ils ne sont ni arrêtés ni versés en paie.';
  assert.deepEqual(rendu({ mois: '2026-12', statut: 'OUVERT', indicatif: true, mention, premierJour: '2026-12-01', dernierJour: '2026-12-31', reglages, avertissements: [] }), [
    'Mois ouvert (montants indicatifs) : mois de commission 12-2026 (du 01-12-2026 au 31-12-2026)', mention, 'Fait générateur : Commande ; jour de coupure : aucun (mois civil).',
  ]);
  const intitule = 'Relevé de commissions : état préparatoire à la paie, ne vaut pas bulletin de paie';
  assert.deepEqual(rendu({
    mois: '2025-05', statut: 'ARRETE', indicatif: false, mention, intitule, premierJour: '2025-05-01', dernierJour: '2025-05-31', reglages: { faitGenerateur: 'FIN_TRAVAUX', jourCoupure: 20 },
    arrete: { id: 'a', methode: 'Prorata des affaires positives', auteur: 'TEST Auteur', creeLe: '2025-06-02T08:15:30.000Z' }, avertissements: ['TEST avertissement'],
  }), [
    'Mois arrêté : mois de commission 05-2025 (du 01-05-2025 au 31-05-2025)', intitule,
    'Arrêté par TEST Auteur le 02-06-2025 10:15:30 ; méthode de répartition : Prorata des affaires positives.',
    'Fait générateur : Fin des travaux ; jour de coupure : 20.', 'TEST avertissement',
  ]);
  const mentionRepute = 'Mois antérieur au premier arrêté des commissions : réputé arrêté, sans relevé.';
  assert.deepEqual(rendu({ mois: '2025-04', statut: 'REPUTE_ARRETE', indicatif: false, mention: mentionRepute, avertissements: [] }), ['Mois réputé arrêté : mois de commission 04-2025', mentionRepute]);
  assert.deepEqual(rendu({ mois: '2025-06', statut: 'OUVERT', indicatif: true, mention, premierJour: '2025-06-01', dernierJour: '2025-06-20', transition: true, reglages: { faitGenerateur: null, jourCoupure: 20 }, avertissements: [] }), [
    'Mois ouvert (montants indicatifs) : mois de commission 06-2025 (du 01-06-2025 au 20-06-2025)', mention, 'Fait générateur : non réglé ; jour de coupure : 20.',
    'Mois de transition, après un changement du jour de coupure : du 01-06-2025 au 20-06-2025 ; les objectifs restent entiers.',
  ]);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Sous-lot I-4b-1 : commissions sur contrats récurrents d'un relevé (cadrage d'I-4, version 2, #1080, commentaire 8185095911 ; textes
// T19 à T25 de l'avis de l'expert-comptable, commentaire 8185077143, § 5, repris mot pour mot, crochets remplis par l'écran, R-I4-6 ;
// T21 sans « aucun commercial sur le contrat », cadrage v2, § 4). Montants lus tels que le serveur les rend : valeurs des exemples 1,
// 2, 4, 5 et 11 de l'avis (commissions-contrats-calcul.test.mjs, côté serveur). Jours en AAAA-MM-JJ, écrits JJ-MM-AAAA, jamais lus au
// fuseau du processus (TZ=Pacific/Gambier : un jour lu ainsi reculerait d'un jour).
// ---------------------------------------------------------------------------------------------------------------------------------
const versionContrat = { id: 'v1', dateEffet: '2024-01-01', plan: { id: 'p1', nom: 'TEST Plan contrats' } };
const contratDeBase = { client: { id: 'c1', nom: 'TEST Client' }, jourDebut: '2025-01-01', version: versionContrat };
// Exemple 1 : (3 × 19,90) + 45,00 par mois, engagement 36 mois, 1 % en développé de 3 769,20 €.
const exemple1 = (extra: Partial<LigneContrat> = {}): LigneContrat => ({
  ...contratDeBase, contratId: 'k1', libelle: 'TEST Abonnement 1', type: 'ABONNEMENT', jourSignature: '2025-01-10', mode: 'DEVELOPPE', valeur: 1, commission: 37.69,
  detail: { periodiciteMois: 1, dureeEngagementMois: 36, tauxRemise: null, lignes: [{ designation: 'TEST Licence', quantite: 3, prixPeriode: 59.7 }, { designation: 'TEST Maintenance', quantite: 1, prixPeriode: 45 }], prixPeriode: 104.7, periodes: 36, base: 3769.2, montantMensuel: null },
  ...extra,
});
// Exemple 2 à la prise de commande : trimestriel, remise 3 %, mensuel 50,30 €, 150 %.
const exemple2 = (extra: Partial<LigneContrat> = {}): LigneContrat => ({
  ...contratDeBase, contratId: 'k2', libelle: 'TEST Abonnement 2', type: 'ABONNEMENT', jourSignature: '2025-02-12', mode: 'PRISE_COMMANDE', valeur: 150, commission: 75.45,
  detail: { periodiciteMois: 3, dureeEngagementMois: 24, tauxRemise: 3, lignes: [{ designation: 'TEST L1', quantite: 1, prixPeriode: 96.99 }, { designation: 'TEST L2', quantite: 1.5, prixPeriode: 53.91 }], prixPeriode: 150.9, periodes: null, base: null, montantMensuel: 50.3 },
  ...extra,
});
// Exemple 5 : location financée, loyer de 289,50 € par trimestre.
const exemple5 = (extra: Partial<LigneContrat> = {}): LigneContrat => ({
  ...contratDeBase, contratId: 'k5', libelle: 'TEST Location 5', type: 'LOCATION', jourSignature: '2025-04-15', mode: 'DEVELOPPE', valeur: 1, commission: 57.9,
  detail: { periodiciteMois: 3, dureeEngagementMois: 60, tauxRemise: null, lignes: [], prixPeriode: 289.5, periodes: 20, base: 5790, montantMensuel: null },
  ...extra,
});
const sansMontantContrat = (motif: LigneContratSansMontant['motif'], extra: Partial<LigneContratSansMontant> = {}): LigneContratSansMontant => ({
  ...contratDeBase, contratId: `s-${motif}`, libelle: `TEST Sans montant ${motif}`, type: 'ABONNEMENT', jourSignature: '2025-07-10', version: versionContrat, motif, levable: motif === 'SIGNATURE_A_SAISIR' || motif === 'LOYER_A_SAISIR',
  ...extra,
});

// T19 (ligne en développé), abonnement et location financée : taux et base au centime, prix de la période, périodes à quatre
// décimales (4,3333 pour 13 mois en trimestriel, exemple 4), engagement. Écarte : signature écrite AAAA-MM-JJ ou reculée d'un jour
// (fuseau du poste) ; montant sans les espaces du format monétaire ; périodes arrondies à l'entier (« 4 périodes ») ou à deux
// décimales (« 4,33 ») ; variante de la location absente (« Contrat … par période de 3 mois »).
test('texte T19 d’une ligne en développé, mot pour mot : abonnement (base, prix de la période, périodes fractionnaires, engagement) et location financée (loyer, nombre de loyers, durée, loyers payés au financeur)', () => {
  assert.equal(texteLigneContrat(exemple1()), `Contrat TEST Abonnement 1, signé le 10-01-2025 : 1 % de 3${F}769,20${N}€ ; base : 104,70${N}€ par période de 1 mois × 36 périodes (engagement de 36 mois).`);
  assert.equal(texteLigneContrat(exemple1({ valeur: 12.5, detail: { ...exemple1().detail, periodiciteMois: 3, dureeEngagementMois: 13, prixPeriode: 300, periodes: 4.3333, base: 1300 } })),
    `Contrat TEST Abonnement 1, signé le 10-01-2025 : 12,5 % de 1${F}300,00${N}€ ; base : 300,00${N}€ par période de 3 mois × 4,3333 périodes (engagement de 13 mois).`);
  assert.equal(texteLigneContrat(exemple5()), `Location financée TEST Location 5, signée le 15-04-2025 : 1 % de 5${F}790,00${N}€ ; base : loyer HT de 289,50${N}€ × 20 loyers (durée de 60 mois), loyers payés au financeur.`);
  assert.equal(texteLigneContrat(exemple5({ detail: { ...exemple5().detail, dureeEngagementMois: 13, periodes: 4.3333, base: 1254.5 } })),
    `Location financée TEST Location 5, signée le 15-04-2025 : 1 % de 1${F}254,50${N}€ ; base : loyer HT de 289,50${N}€ × 4,3333 loyers (durée de 13 mois), loyers payés au financeur.`);
});

// T20 (ligne à la prise de commande) : nombre de mois = pourcentage ÷ 100 (150 % = 1,5 mois ; 33,33 % = 0,3333 mois, exemple 11 ;
// 12,5 % = 0,125 mois), montant mensuel et prix de la période au centime. T20 b de l'avis sur #1134 (recommandation 1) pour une
// location financée : « Location financée …, signée le … », loyer HT et loyers payés au financeur. Écarte : pourcentage écrit en
// mois à deux décimales (« 0,33 mois », que l'exemple 11 montre faux de 0,35 €) ; « 150 mois » ; montant mensuel remplacé par le
// prix de la période ; location financée écrite comme un abonnement (« Contrat …, signé le … (289,50 € pour 3 mois) »).
test('texte T20 d’une ligne à la prise de commande, mot pour mot : nombre de mois du pourcentage (1,5 ; 0,3333 ; 0,125), montant mensuel, prix de la période et ses mois ; T20 b pour une location financée (loyer HT, loyers payés au financeur)', () => {
  assert.equal(texteLigneContrat(exemple2()), `Contrat TEST Abonnement 2, signé le 12-02-2025 : 1,5 mois × 50,30${N}€ par mois (150,90${N}€ pour 3 mois).`);
  const mensuel = (valeur: number) => exemple2({ valeur, detail: { ...exemple2().detail, periodiciteMois: 1, prixPeriode: 104.7, montantMensuel: 104.7 } });
  assert.equal(texteLigneContrat(mensuel(33.33)), `Contrat TEST Abonnement 2, signé le 12-02-2025 : 0,3333 mois × 104,70${N}€ par mois (104,70${N}€ pour 1 mois).`);
  assert.equal(texteLigneContrat(mensuel(12.5)), `Contrat TEST Abonnement 2, signé le 12-02-2025 : 0,125 mois × 104,70${N}€ par mois (104,70${N}€ pour 1 mois).`);
  assert.equal(texteLigneContrat(exemple5({ mode: 'PRISE_COMMANDE', valeur: 150, detail: { ...exemple5().detail, periodes: null, base: null, montantMensuel: 96.5 } })),
    `Location financée TEST Location 5, signée le 15-04-2025 : 1,5 mois × 96,50${N}€ par mois (loyer HT de 289,50${N}€ pour 3 mois), loyers payés au financeur.`);
  assert.equal(texteLigneContrat(exemple5({ mode: 'PRISE_COMMANDE', valeur: 33.33, detail: { ...exemple5().detail, periodiciteMois: 1, prixPeriode: 100.04, periodes: null, base: null, montantMensuel: 100.04 } })),
    `Location financée TEST Location 5, signée le 15-04-2025 : 0,3333 mois × 100,04${N}€ par mois (loyer HT de 100,04${N}€ pour 1 mois), loyers payés au financeur.`);
});

// T21 (motif levable, sans « aucun commercial sur le contrat ») corrigé par l'avis sur #1134 (R-1134-2 : comptée dans le mois de
// la signature s'il est encore ouvert), T22 (motif définitif) avec le motif de la rétractation (recommandation 2 de l'avis sur
// #1134), T25 (arrondi), libellés des types, ceux du registre des contrats (N6 du contrôle de cohérence de #1134).
// Écarte : un motif levable écrit « Aucune commission » (le commercial croirait la commission perdue) ; un motif définitif annoncé
// « comptée » ; T21 du cadrage (« comptée au premier mois ouvert après la saisie », faux quand le mois de la signature est
// ouvert) ; le troisième cas de T21 de l'avis (« aucun commercial sur le contrat »), retiré par le cadrage ; la rétractation
// écrite comme levable ; des libellés de types propres au relevé.
test('textes T21, T22 et T25 mot pour mot : signature et loyer à saisir (levables), aucun plan, commercial parti, sans engagement en développé, rétractation selon le plan (définitifs) ; arrondi contrat par contrat ; libellés des types du registre', () => {
  const suite = 'Elle sera comptée après la saisie, dans le mois de commission de la signature s’il est encore ouvert, sinon au premier mois ouvert.';
  assert.equal(texteContratSansMontant({ motif: 'SIGNATURE_A_SAISIR' }), `Commission non calculée : date de signature à saisir. ${suite}`);
  assert.equal(texteContratSansMontant({ motif: 'LOYER_A_SAISIR' }), `Commission non calculée : loyer HT à saisir. ${suite}`);
  assert.equal(texteContratSansMontant({ motif: 'SANS_PLAN' }), 'Aucune commission : aucun plan en vigueur à la signature.');
  assert.equal(texteContratSansMontant({ motif: 'APRES_FIN_CONTRAT' }), 'Aucune commission : commercial parti avant la signature.');
  assert.equal(texteContratSansMontant({ motif: 'SANS_ENGAGEMENT' }), 'Aucune commission : contrat sans engagement, mode en développé.');
  assert.equal(texteContratSansMontant({ motif: 'RETRACTATION' }), 'Aucune commission : rétractation du client, selon le plan.');
  assert.equal(TEXTE_ARRONDI_CONTRATS, 'Une commission de contrat est arrondie au centime, contrat par contrat, puis ajoutée au montant dû du mois.');
  assert.deepEqual([LIBELLES_TYPE_CONTRAT.ABONNEMENT, LIBELLES_TYPE_CONTRAT.LOCATION], ['Abonnement', 'Location financée']);
  assert.deepEqual([LIBELLES_TYPE_CONTRAT.ABONNEMENT, LIBELLES_TYPE_CONTRAT.LOCATION], [LIBELLES_TYPE.ABONNEMENT, LIBELLES_TYPE.LOCATION], 'libellés du registre');
});

// Détail de la base d'un abonnement (règle 15 : le commercial lit le détail de la base), textes de l'avis sur #1134 (R-1134-2) :
// lignes retenues au début du contrat, au prix de la période affiché sur le contrat, quantité (1,5 écrite à la virgule) et prix de
// la période de chacune au centime ; avec une remise, la phrase qui la dit comprise dans ces prix, sauf dans un prix de période
// saisi à la main ; sans ligne, base nulle et invitation à vérifier la date de début des lignes (aucune remise à dire : il n'y a
// pas de prix). Écarte : jour du début écrit AAAA-MM-JJ ; quantité « 1.5 » ; prix sans le format monétaire ; remise annoncée sans
// taux, ou comme à déduire des prix affichés ; remise de 0 % annoncée ; « aucune » sans dire que la base est nulle.
test('lignes retenues d’un abonnement : début du contrat JJ-MM-AAAA, prix de la période affiché de chaque ligne avec sa quantité ; remise du contrat comprise dans ces prix s’il en porte une ; sans ligne, base nulle et date de début à vérifier', () => {
  const debut = 'Lignes en vigueur au début du contrat (01-01-2025)';
  assert.equal(texteLignesRetenues(exemple2()),
    `${debut}, au prix de la période affiché sur le contrat : TEST L1 (quantité 1) : 96,99${N}€ ; TEST L2 (quantité 1,5) : 53,91${N}€. Remise du contrat de 3 % comprise dans ces prix, sauf dans un prix de période saisi à la main.`);
  assert.equal(texteLignesRetenues(exemple2({ detail: { ...exemple2().detail, tauxRemise: 2.5 } })),
    `${debut}, au prix de la période affiché sur le contrat : TEST L1 (quantité 1) : 96,99${N}€ ; TEST L2 (quantité 1,5) : 53,91${N}€. Remise du contrat de 2,5 % comprise dans ces prix, sauf dans un prix de période saisi à la main.`);
  const sansRemise = `${debut}, au prix de la période affiché sur le contrat : TEST Licence (quantité 3) : 59,70${N}€ ; TEST Maintenance (quantité 1) : 45,00${N}€.`;
  assert.equal(texteLignesRetenues(exemple1()), sansRemise);
  assert.equal(texteLignesRetenues(exemple1({ detail: { ...exemple1().detail, tauxRemise: 0 } })), sansRemise, 'remise de 0 % : rien à dire');
  const sansLigne = `${debut} : aucune ; la base est nulle. Vérifiez la date de début des lignes.`;
  assert.equal(texteLignesRetenues(exemple1({ detail: { ...exemple1().detail, lignes: [], base: 0 } })), sansLigne);
  assert.equal(texteLignesRetenues(exemple1({ detail: { ...exemple1().detail, lignes: [], base: 0, tauxRemise: 2.5 } })), sansLigne, 'sans ligne : aucune remise à dire');
});

// Rendu des contrats d'un relevé (ContratsCommissions) : table « Contrats comptés » (signature, client et type, plan et version, base
// T19 ou T20 et lignes retenues pour un abonnement seulement, commission au centime), note T25 ; table « Contrats sans montant »
// (signature ou « à saisir », client et type, T21 ou T22) ; rien sans contrat. Écarte : lignes retenues écrites pour une location
// financée (elle n'a pas de ligne) ; note T25 absente ; contrat sans signature écrit avec une date vide ; table vide affichée.
test('contrats d’un relevé : table des contrats comptés (signature, client, type, plan, version JJ-MM-AAAA, base, lignes retenues de l’abonnement, commission), note T25, table des contrats sans montant ; rien sans contrat', () => {
  const html = renderToStaticMarkup(React.createElement(ContratsCommissions, {
    mois: '2025-07', fige: false,
    lignes: [exemple1(), exemple5()],
    sansMontant: [sansMontantContrat('SIGNATURE_A_SAISIR', { jourSignature: null }), sansMontantContrat('SANS_ENGAGEMENT'), sansMontantContrat('RETRACTATION')],
  }));
  const tables = [...html.matchAll(/<table[^>]*aria-label="([^"]+)"[^>]*>(.*?)<\/table>/g)].map((m) => [m[1], m[2]] as const);
  assert.deepEqual(tables.map(([nom]) => nom), ['Contrats comptés', 'Contrats sans montant']);
  const entetes = (corps: string) => [...corps.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((m) => texte(m[1]));
  assert.deepEqual(entetes(tables[0][1]), ['Signature', 'Contrat', 'Plan', 'Base', 'Commission']);
  assert.deepEqual(rangees(`<table>${tables[0][1]}</table>`), [
    ['10-01-2025', 'TEST ClientAbonnement · TEST Abonnement 1', 'TEST Plan contratsVersion du 01-01-2024', `${texteLigneContrat(exemple1())}${texteLignesRetenues(exemple1())}`, `37,69${N}€`],
    ['15-04-2025', 'TEST ClientLocation financée · TEST Location 5', 'TEST Plan contratsVersion du 01-01-2024', texteLigneContrat(exemple5()), `57,90${N}€`],
  ]);
  assert.match(html, /<p role="note"[^>]*>Une commission de contrat est arrondie au centime, contrat par contrat, puis ajoutée au montant dû du mois\.<\/p>/);
  assert.deepEqual(entetes(tables[1][1]), ['Signature', 'Contrat', 'Sans montant']);
  assert.deepEqual(rangees(`<table>${tables[1][1]}</table>`), [
    ['à saisir', 'TEST ClientAbonnement · TEST Sans montant SIGNATURE_A_SAISIR', 'Commission non calculée : date de signature à saisir. Elle sera comptée après la saisie, dans le mois de commission de la signature s’il est encore ouvert, sinon au premier mois ouvert.'],
    ['10-07-2025', 'TEST ClientAbonnement · TEST Sans montant SANS_ENGAGEMENT', 'Aucune commission : contrat sans engagement, mode en développé.'],
    ['10-07-2025', 'TEST ClientAbonnement · TEST Sans montant RETRACTATION', 'Aucune commission : rétractation du client, selon le plan.'],
  ]);
  // Une seule des deux listes : une seule table ; sans contrat, rien.
  const seuleSansMontant = renderToStaticMarkup(React.createElement(ContratsCommissions, { mois: '2025-07', fige: false, lignes: [], sansMontant: [sansMontantContrat('SANS_PLAN', { version: null })] }));
  assert.deepEqual([...seuleSansMontant.matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]), ['Contrats sans montant']);
  assert.ok(!seuleSansMontant.includes('role="note"'), 'note T25 avec les seuls contrats comptés');
  assert.equal(renderToStaticMarkup(React.createElement(ContratsCommissions, { mois: '2025-07', fige: false, lignes: [], sansMontant: [] })), '');
  assert.ok(!html.includes('Contrat tardif') && !html.includes('Figée à l’arrêté'), 'ni T23 sans contrat tardif, ni T24 au mois ouvert');
});

// Sous-lot I-4b-2a : T23 (contrat tardif) et T24 (ligne figée) de l'avis de l'expert-comptable sur le cadrage d'I-4 (#1080,
// commentaire 8185077143, § 5), mot pour mot, les crochets remplis par l'écran : jour de signature JJ-MM-AAAA, mois d'origine du
// contrat (moisOrigine, mois arrêté ou réputé arrêté) et mois du relevé qui le compte, en MM-AAAA. Écarte : mois d'origine et mois
// du relevé intervertis ; mois écrits AAAA-MM ; jour de signature AAAA-MM-JJ ; T23 sous un contrat du mois ; T24 au mois ouvert ou
// sous les seuls contrats sans montant.
test('T23 et T24 mot pour mot : contrat tardif (signé le JJ-MM-AAAA, dans le mois MM-AAAA déjà arrêté, compté au mois du relevé) ; ligne figée sous les contrats comptés d’un relevé arrêté', () => {
  const tardif = exemple1({ moisOrigine: '2025-01' });
  assert.equal(texteContratTardif(tardif, '2025-03'), 'Contrat tardif : signé le 10-01-2025, dans le mois 01-2025 déjà arrêté ; compté au mois 03-2025, selon la version du plan du jour de signature, hors barème.');
  assert.equal(texteContratTardif(exemple5({ jourSignature: '2024-12-15', moisOrigine: '2024-12' }), '2025-02'),
    'Contrat tardif : signé le 15-12-2024, dans le mois 12-2024 déjà arrêté ; compté au mois 02-2025, selon la version du plan du jour de signature, hors barème.');
  assert.equal(TEXTE_CONTRAT_FIGE, 'Figée à l’arrêté : ni une résiliation ni une modification du contrat ne la changent ensuite. Une erreur se corrige par une régularisation motivée.');
  const rendu = (fige: boolean, lignes: LigneContrat[], sansMontant: LigneContratSansMontant[] = []) =>
    renderToStaticMarkup(React.createElement(ContratsCommissions, { mois: '2025-03', fige, lignes, sansMontant }));
  // Relevé ouvert : T23 sous le seul contrat tardif, pas de T24.
  const ouvert = rendu(false, [exemple2(), tardif]);
  const lignesOuvertes = rangees(`<table>${(ouvert.match(/<table[^>]*aria-label="Contrats comptés"[^>]*>(.*?)<\/table>/) ?? ['', ''])[1]}</table>`);
  assert.deepEqual(lignesOuvertes.map((r) => r[3]), [
    `${texteLigneContrat(exemple2())}${texteLignesRetenues(exemple2())}`,
    `${texteLigneContrat(tardif)}${texteLignesRetenues(tardif)}${texteContratTardif(tardif, '2025-03')}`,
  ]);
  assert.ok(!ouvert.includes(TEXTE_CONTRAT_FIGE), 'mois ouvert : pas de T24');
  // Relevé arrêté : T24 après T25, une seule fois ; rien sans contrat compté.
  const fige = rendu(true, [exemple2(), tardif]);
  const notes = [...fige.matchAll(/<p role="note"[^>]*>(.*?)<\/p>/g)].map((m) => m[1]);
  assert.deepEqual(notes, [TEXTE_ARRONDI_CONTRATS, TEXTE_CONTRAT_FIGE]);
  assert.ok(!rendu(true, [], [sansMontantContrat('SANS_PLAN', { version: null })]).includes(TEXTE_CONTRAT_FIGE), 'T24 sous les contrats comptés seulement');
});

// --- Sous-lot I-4b-2b : contrat annulé puis recréé (réponse de Nelson du 30-12-2026 à R-I4-4, « Le nouveau désigne l'ancien » ;
// option (a) de R-I4-4, avis de l'expert-comptable sur le cadrage d'I-4, § 3.6 : « Iris verse alors la différence, nouveau montant
// moins montant figé, jamais négative d'office ; une différence négative passe par une régularisation motivée ») ---
// T27 a de l'avis (§ 5), mot pour mot ; textes de Claude Code (lib/remplacementContrat.ts : calcul, différence négative, alerte,
// aide, fiche). Montants lus tels que le serveur les rend (detail.remplacement), au centime en devise. Écarte : mois AAAA-MM ;
// différence négative affichée comme un montant versé (« = −765,54 € ») ou avec son signe dans le texte (« de −765,54 € ») ;
// différence nulle traitée comme négative (« rien n'est versé ») ; montant arrondi à l'euro ; option de liste avec un champ vide
// (« · · ») ; T27 a ou alerte absents du relevé, ou alerte sous un contrat qui n'en a pas.
test('contrat remplacé : T27 a mot pour mot, calcul de la différence (positive, nulle, négative non reprise), alerte du contrat peut-être recréé, option de la liste, textes de la fiche ; rendu sous la ligne du relevé', () => {
  assert.equal(texteContratRemplace({ libelle: 'TEST Télésurveillance annulée', mois: '2025-01' }), 'Remplace le contrat TEST Télésurveillance annulée, déjà compté au mois 01-2025 : seule la différence est versée.');
  const r = (commissionCalculee: number, commissionComptee: number, difference: number): DetailRemplacement => ({ contratId: 'a', libelle: 'TEST Télésurveillance annulée', mois: '2025-01', commissionCalculee, commissionComptee, difference });
  assert.equal(texteCalculRemplacement(r(37.69, 12, 25.69)), `Commission calculée 37,69${N}€ − déjà comptée 12,00${N}€ = 25,69${N}€.`);
  assert.equal(texteCalculRemplacement(r(12, 12, 0)), `Commission calculée 12,00${N}€ − déjà comptée 12,00${N}€ = 0,00${N}€.`, 'différence nulle : rien de négatif');
  assert.equal(texteCalculRemplacement(r(1234.5, 2000.04, -765.54)),
    `Commission calculée 1${F}234,50${N}€, inférieure à celle déjà comptée (2${F}000,04${N}€) : rien n’est versé. Différence négative de 765,54${N}€ : elle n’est pas reprise d’office ; une régularisation motivée la corrige si besoin.`);
  assert.equal(texteAlerteRemplacement({ libelle: 'TEST Télésurveillance annulée', mois: '2024-11' }),
    'Un contrat annulé du même client, TEST Télésurveillance annulée, a déjà été compté au mois 11-2024 : s’il s’agit du même contrat, il doit être désigné sur la fiche de ce contrat avant l’arrêté, sinon sa commission serait versée deux fois.');
  assert.equal(optionRemplacable({ id: 'a', libelle: 'TEST Télésurveillance annulée', client: 'TEST Client', jourSignature: '2024-11-05', mois: '2024-11' }),
    'TEST Télésurveillance annulée · TEST Client · signé le 05-11-2024 · compté au mois 11-2024');
  assert.equal(optionRemplacable({ id: 'a', libelle: 'TEST Télésurveillance annulée', client: 'TEST Client', jourSignature: null, mois: null }), 'TEST Télésurveillance annulée · TEST Client');
  assert.equal(LIBELLE_REMPLACEMENT, 'Contrat remplacé');
  assert.equal(AIDE_REMPLACEMENT, 'Si ce contrat remplace un contrat annulé déjà compté pour le même commercial (contrat recréé pour changer une donnée qui ne se modifie plus), désignez-le avant l’arrêté qui comptera sa commission : seule la différence de commission sera versée.');
  assert.equal(TEXTE_REMPLACEMENT_FIGE, 'La commission de ce contrat est comptée et figée : le contrat remplacé ne se change plus. Une erreur se corrige par une régularisation motivée.');
  assert.equal(TEXTE_COMMERCIAL_REMPLACEMENT, 'Ce contrat désigne le contrat qu’il remplace : retirez d’abord la désignation pour changer de commercial.');
  for (const texte of [AIDE_REMPLACEMENT, TEXTE_REMPLACEMENT_FIGE, TEXTE_COMMERCIAL_REMPLACEMENT, texteAlerteRemplacement({ libelle: 'x', mois: '2024-11' })]) assert.ok(!texte.includes('\''), `apostrophe typographique : ${texte}`);

  // Relevé : T27 a et le calcul sous le contrat qui remplace ; l'alerte (note) sous le seul contrat qui en porte une.
  const remplacant = exemple1({ commission: 25.69, detail: { ...exemple1().detail, remplacement: r(37.69, 12, 25.69) } });
  const alerte = exemple2({ alerteRemplacement: { libelle: 'TEST Autre annulé', mois: '2024-11' } });
  const html = renderToStaticMarkup(React.createElement(ContratsCommissions, { mois: '2025-03', fige: false, lignes: [remplacant, alerte, exemple5()], sansMontant: [] }));
  const lignes = rangees(`<table>${(html.match(/<table[^>]*aria-label="Contrats comptés"[^>]*>(.*?)<\/table>/) ?? ['', ''])[1]}</table>`);
  assert.deepEqual(lignes.map((l) => [l[3], l[4]]), [
    [`${texteLigneContrat(remplacant)}${texteLignesRetenues(remplacant)}${texteContratRemplace(r(37.69, 12, 25.69))} ${texteCalculRemplacement(r(37.69, 12, 25.69))}`, `25,69${N}€`],
    [`${texteLigneContrat(alerte)}${texteLignesRetenues(alerte)}${texteAlerteRemplacement({ libelle: 'TEST Autre annulé', mois: '2024-11' })}`, `75,45${N}€`],
    [texteLigneContrat(exemple5()), `57,90${N}€`],
  ]);
  assert.deepEqual([...html.matchAll(/<div role="note"[^>]*>(.*?)<\/div>/g)].map((m) => m[1]), [texteAlerteRemplacement({ libelle: 'TEST Autre annulé', mois: '2024-11' })]);
});
