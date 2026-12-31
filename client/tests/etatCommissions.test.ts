import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LignesEtat, PrimesEtat, TotauxEtatCommissions, UnitesEtat } from '../src/components/commissions/TablesEtat.tsx';
import { LIBELLES_STATUT_MOIS, TEXTE_PERTE, TEXTE_PERTE_COMPLEMENT } from '../src/lib/commissions.ts';
import { cloturesPourEtat, type EtatExercices, type ExerciceLu } from '../src/lib/exercices.ts';
import {
  AIDE_PART_DATE, AIDE_PART_MOIS, TEXTE_APRES_LA_DATE, TEXTE_ARRONDI, TEXTE_AVANT_EXERCICE, TEXTE_CHARGES_A_PAYER, TEXTE_COMPLEMENT_A_CHEVAL,
  TEXTE_ESTIMATIONS_EGALES, TEXTE_ETAT_VIDE, TEXTE_FAIT_GENERATEUR_CHANGE, TEXTE_MOIS_A_CHEVAL_DATE, TEXTE_ORIGINE_A_CHEVAL_DATE, TEXTE_PAIE,
  TEXTE_PRIMES_A_CHEVAL, TEXTE_PRIMES_LUES, cloturesPassees, estimationsEgales, faitGenerateurChangeDepuis, libelleGroupe, rattachementUnite, statutUnite,
  texteAChevalSurDebut, texteBase, texteExerciceAnterieur, texteIntitule, texteLecture, texteRegularisation, texteTardive, veille,
  type ArreteLu, type EtatCommissions, type LigneEtat, type MoisACheval, type PrimesACheval, type TotauxEtat, type UniteEtat,
} from '../src/lib/etatCommissions.ts';

// Lot (i), sous-lot I-3c-3b : écran de l'état des commissions acquises à une date. Cadrage d'I-3c-3, version 2 (#1080, commentaire
// 8177113281), § 8 (« intitulé T1, ligne de lecture T2 (heure de lecture), phrase T3, avertissement T9, note T10 ; aides T4, T5 ;
// primes T6 ; tardives T7 ; groupes T8 ; régularisations T11. Textes repris mot pour mot de l'avis » ; « choix rapide des clôtures
// d'exercice, les plus récentes d'abord ») et § 11 (« unitaires : libellés, groupes, dates »). Textes de l'expert-comptable : avis
// sur le cadrage (commentaire 8177035121, § 5 : T1 à T11) et avis sur #1125 (T13 ; T15, recommandation V-1125-1 : un
// avertissement « quand la date tombe au plus tard au dernier jour d'un mois arrêté sous un autre fait générateur ») ; avis sur
// #1127 (29-12-2026, sur 725ae036) : T12 corrigé (R-1127-1 : « Première date : le début de l'exercice. Seconde : sa veille,
// calculée sur la date civile »), retouches N1 à N3 retenues par Claude Code (état vide, marque du mois à cheval sur la date, marque
// du mois d'origine à cheval, « mois non arrêté, données lues ») et phrase des estimations égales dite exacte (§ 3.4). Consignes de
// Claude Code du 29-12-2026 au rédacteur des tests (commits de code 8e1992ef, puis 6320db63), dont le test T1 du contrôle de
// cohérence : un mois à cheval aux estimations égales.
//
// Les textes attendus ci-dessous sont copiés de l'avis, caractère pour caractère (apostrophes typographiques comprises), avec
// leurs gabarits JJ-MM-AAAA, MM-AAAA et HH:MM ; chaque test remplace ces gabarits par les dates de l'état, dans l'ordre où ils
// paraissent. `test:unit` tourne sous TZ=Pacific/Gambier (UTC−9) : un jour ou une heure lus au fuseau du processus, et non à celui
// de la société, en différeraient.

// Format monétaire fr-FR d'Intl (fmtEuroCentime) : espace fine insécable (U+202F) des milliers, espace insécable (U+00A0) avant « € ».
const F = '\u202f';
const N = '\u00a0';
const eur = (texte: string) => `${texte.replace(/ /g, F)}${N}€`;

const AVIS = {
  T1: 'État des commissions acquises au JJ-MM-AAAA : état préparatoire à la clôture des comptes ; il ne vaut ni écriture comptable ni bulletin de paie.',
  // T2, seconde phrase remplacée par T32 (avis sur le cadrage d'I-4, § 5 ; I-4b-3).
  T2: 'Lu le JJ-MM-AAAA à HH:MM. Les montants figés viennent des relevés arrêtés ; les montants indicatifs changent avec les affaires, contrats, avoirs et coûts saisis ensuite.',
  T3: 'À la clôture d’un exercice, les commissions acquises et non versées, ainsi que les charges sociales qui s’y rapportent, s’inscrivent en charges à payer, que le mois soit arrêté ou non ; tant que leur montant n’est pas exactement déterminé, l’estimation peut relever d’une provision. Iris ne calcule ni ces charges sociales ni l’incidence éventuelle sur les congés payés : le cabinet de la société en arrête le montant.',
  T4: 'Part de l’affaire dans la commission du mois entier : figée si le mois est arrêté, sinon indicative, calculée avec toutes les affaires connues du mois, même postérieures à la date.',
  T5: 'Part de l’affaire dans une commission calculée sur les seules affaires du mois dont le fait générateur tombe au plus tard à la date. Elle ne diffère de la part du mois que pour un mois à cheval sur la date ; le choix de l’une ou de l’autre pour l’estimation revient au cabinet de la société.',
  T6: 'Primes d’un mois à cheval sur la date : objectif, chiffre d’affaires atteint à la date et sur le mois, jours du mois écoulés à la date. Leur rattachement à l’exercice relève du cabinet de la société.',
  T7: 'Affaire tardive : payée par le complément de son mois d’origine (MM-AAAA), au mois MM-AAAA. Sa part est indicative ; le montant dû est le complément, qui peut en différer.',
  T8_AU_PLUS_TARD: 'Mois arrêtés au plus tard le JJ-MM-AAAA',
  T8_APRES: 'Mois arrêtés après le JJ-MM-AAAA : montant figé',
  T8_NON_ARRETE: 'Mois non arrêtés : montant indicatif',
  T8_EXERCICE_ANTERIEUR: 'Exercice antérieur : commission acquise avant le JJ-MM-AAAA et non arrêtée à la date.',
  T9: 'Iris ne connaît pas la paie : un mois arrêté avant la date peut n’avoir pas encore été versé, et une avance a pu être versée sur un mois non arrêté. Rapprochez cet état des bulletins de paie.',
  T10: 'Chaque part est arrondie au centime ; le montant de chaque commercial pour chaque mois est arrondi une seule fois, comme au relevé : la somme des parts affichées peut en différer de quelques centimes.',
  T11: 'Régularisation rattachée à son mois d’origine, ou à défaut à sa date ; due au mois MM-AAAA.',
  // T12 corrigé par l'avis sur #1127 (R-1127-1) : début de l'exercice, puis sa veille.
  T12: 'Mois à cheval sur le début de l’exercice : repris entier, son montant étant une seule créance. Ses affaires antérieures au JJ-MM-AAAA relevaient de la clôture précédente, au JJ-MM-AAAA : l’état à cette date en donne l’estimation.',
  T13: 'Complément dont des affaires suivent la date : son montant n’est pas scindé et compte entier dans les deux estimations ; le cabinet de la société apprécie la part qui revient à l’exercice.',
  T15: 'Le fait générateur des commissions a changé depuis cette date : les affaires non figées sont lues selon le réglage actuel, et leur rattachement à la date peut différer de celui qui valait alors. Le cabinet de la société en apprécie l’effet.',
  // Avis sur #1127, § 3.4 : retouches proposées (N1 à N3) et phrase des estimations égales, dite exacte.
  N1_ETAT_VIDE: 'Aucune commission retenue à cette date.',
  // N2 remplacée par T31 (avis sur le cadrage d'I-4, § 5 ; I-4b-3).
  N2_MOIS_A_CHEVAL_DATE: 'Mois à cheval sur la date : seuls ses affaires et ses contrats signés au plus tard à la date ; primes à part.',
  N3_ORIGINE_A_CHEVAL_DATE: 'Mois d’origine à cheval sur la date : comptée entière.',
  N3_PRIMES_LUES: 'mois non arrêté, données lues',
  ESTIMATIONS_EGALES: 'La part du mois et la part à la date donnent les mêmes totaux.',
};
// Remplace les gabarits d'un texte de l'avis, dans l'ordre où ils paraissent.
const remplir = (texte: string, ...valeurs: string[]) => {
  let i = 0;
  const rendu = texte.replace(/JJ-MM-AAAA|MM-AAAA|HH:MM/g, () => valeurs[i++] ?? '<manquant>');
  assert.equal(i, valeurs.length, `gabarits de « ${texte.slice(0, 40)}… »`);
  return rendu;
};

// T3 à T6, T9, T10, T13, T15 : sans gabarit. Écarte toute reformulation, même typographique (apostrophe droite, espace).
test('textes de l’expert-comptable sans date (T3 à T6, T9, T10, T13, T15) repris mot pour mot', () => {
  assert.equal(TEXTE_CHARGES_A_PAYER, AVIS.T3, 'T3, phrase des charges à payer');
  assert.equal(AIDE_PART_MOIS, AVIS.T4, 'T4, aide de la part du mois');
  assert.equal(AIDE_PART_DATE, AVIS.T5, 'T5, aide de la part à la date');
  assert.equal(TEXTE_PRIMES_A_CHEVAL, AVIS.T6, 'T6, primes d’un mois à cheval');
  assert.equal(TEXTE_PAIE, AVIS.T9, 'T9, paie');
  assert.equal(TEXTE_ARRONDI, AVIS.T10, 'T10, arrondi');
  assert.equal(TEXTE_COMPLEMENT_A_CHEVAL, AVIS.T13, 'T13, complément dont des affaires suivent la date');
  assert.equal(TEXTE_FAIT_GENERATEUR_CHANGE, AVIS.T15, 'T15, fait générateur changé depuis la date');
});

// Avis sur #1127, § 3.4 : N1 (« Aucune commission acquise à cette date. » est inexact : sans exercice, ou pour un exercice
// antérieur, des commissions acquises ne sont pas retenues), N2, N3 (« mois en cours » inexact pour un mois terminé non arrêté) ;
// phrase des estimations égales, juste aussi quand un mois est à cheval (C2 du contrôle de cohérence, 725ae036). Écarte : l'ancien
// état vide (« acquise ») ; « mois en cours, données lues » ; l'ancienne phrase « Aucun mois n’est à cheval sur la date : … ».
test('textes repris de l’avis sur #1127 (N1 à N3, estimations égales) mot pour mot', () => {
  assert.equal(TEXTE_ETAT_VIDE, AVIS.N1_ETAT_VIDE, 'N1, état vide');
  assert.equal(TEXTE_MOIS_A_CHEVAL_DATE, AVIS.N2_MOIS_A_CHEVAL_DATE, 'N2, commission d’un mois à cheval sur la date');
  assert.equal(TEXTE_ORIGINE_A_CHEVAL_DATE, AVIS.N3_ORIGINE_A_CHEVAL_DATE, 'N3, régularisation dont le mois d’origine est à cheval');
  assert.equal(TEXTE_PRIMES_LUES, AVIS.N3_PRIMES_LUES, 'N3, primes d’un mois non arrêté');
  assert.equal(TEXTE_ESTIMATIONS_EGALES, AVIS.ESTIMATIONS_EGALES, 'phrase des estimations égales');
});

// T1, T7, T8, T11, T12 : gabarits remplacés par les dates de l'état, en JJ-MM-AAAA et MM-AAAA (libelleMois). Écarte : une date
// AAAA-MM-JJ ou un mois AAAA-MM laissés tels quels ; dans T7, le mois dû mis à la place du mois d'origine.
test('textes datés de l’expert-comptable (T1, T7, T8, T11, T12) : dates de l’état en JJ-MM-AAAA, mois en MM-AAAA, dans l’ordre de l’avis', () => {
  assert.equal(texteIntitule('2025-12-31'), remplir(AVIS.T1, '31-12-2025'), 'T1, intitulé');
  assert.equal(texteTardive('2024-12', '2025-04'), remplir(AVIS.T7, '12-2024', '04-2025'), 'T7, affaire tardive : mois d’origine, puis mois dû');
  assert.equal(libelleGroupe('ARRETE_AU_PLUS_TARD', '2025-03-31'), remplir(AVIS.T8_AU_PLUS_TARD, '31-03-2025'), 'T8, mois arrêtés au plus tard à la date');
  assert.equal(libelleGroupe('ARRETE_APRES', '2025-03-31'), remplir(AVIS.T8_APRES, '31-03-2025'), 'T8, mois arrêtés après la date');
  assert.equal(libelleGroupe('NON_ARRETE', '2025-03-31'), AVIS.T8_NON_ARRETE, 'T8, mois non arrêtés');
  assert.equal(texteExerciceAnterieur('2025-01-01'), remplir(AVIS.T8_EXERCICE_ANTERIEUR, '01-01-2025'), 'T8, marque « exercice antérieur » : premier jour de l’exercice');
  assert.equal(texteRegularisation('2025-04'), remplir(AVIS.T11, '04-2025'), 'T11, régularisation : mois dû');
  assert.equal(texteAChevalSurDebut('2025-02-11'), remplir(AVIS.T12, '11-02-2025', '10-02-2025'), 'T12, mois à cheval sur le début de l’exercice : début, puis sa veille');
  // Aucun libellé de groupe ne dit « versé » (cadrage, § 4).
  assert.ok((['ARRETE_AU_PLUS_TARD', 'ARRETE_APRES', 'NON_ARRETE'] as const).every((g) => !/vers[ée]/.test(libelleGroupe(g, '2025-03-31'))));
});

// T12 corrigé (R-1127-1 de l'avis sur #1127) : « Première date : le début de l'exercice. Seconde : sa veille, calculée sur la date
// civile. » Débuts au 1er du mois, où la veille change de mois ou d'année : 01-01-2025 (veille 31-12-2024), 01-03-2025 (28-02-2025)
// et 01-03-2024 (29-02-2024, année bissextile) ; début en cours de mois : 11-02-2025 (10-02-2025). Écarte : le début répété dans les
// deux mentions (texte d'avant l'avis) ; le lendemain du début ; une veille qui ne change ni de mois ni d'année (00-01-2025,
// 31-01-2025) ; février à 28 jours en 2024 ; la veille prise au fuseau du processus (Gambier, UTC−9) d'un minuit UTC.
test('T12 : le début de l’exercice, puis sa veille (clôture précédente), y compris au changement de mois, d’année et en année bissextile', () => {
  assert.equal(veille('2025-01-01'), '2024-12-31', 'changement d’année');
  assert.equal(veille('2025-03-01'), '2025-02-28', 'changement de mois, février de 28 jours');
  assert.equal(veille('2024-03-01'), '2024-02-29', 'année bissextile');
  assert.equal(veille('2025-02-11'), '2025-02-10', 'en cours de mois');
  assert.equal(texteAChevalSurDebut('2025-01-01'), remplir(AVIS.T12, '01-01-2025', '31-12-2024'));
  assert.equal(texteAChevalSurDebut('2024-03-01'), remplir(AVIS.T12, '01-03-2024', '29-02-2024'));
  assert.equal(texteAChevalSurDebut('2025-03-01'), remplir(AVIS.T12, '01-03-2025', '28-02-2025'));
});

// T2 : « Lu le JJ-MM-AAAA à HH:MM. » au fuseau de la société (cadrage, § 8 : heure de lecture). Instants :
//  - 2026-12-29T23:30Z : 30-12-2026 à 00:30 à Paris (UTC+1), 29-12-2026 à 20:30 à Cayenne (UTC−3) ; écarte l'UTC (29-12-2026 à
//    23:30) et le fuseau du processus (Gambier, UTC−9 : 29-12-2026 à 14:30) ;
//  - 2025-07-01T21:59Z : 01-07-2025 à 23:59 à Paris (heure d'été, UTC+2) ; écarte l'heure d'hiver (22:59) et l'UTC (21:59) ;
//  - 2026-03-02T08:05Z : 02-03-2026 à 09:05 à Paris ; écarte des minutes ou des heures sur un chiffre (9:5).
test('ligne de lecture T2 : jour et heure de la lecture au fuseau de la société, et non en UTC ni au fuseau du poste', () => {
  assert.equal(texteLecture('2026-12-29T23:30:00.000Z', 'Europe/Paris'), remplir(AVIS.T2, '30-12-2026', '00:30'));
  assert.equal(texteLecture('2026-12-29T23:30:00.000Z', 'America/Cayenne'), remplir(AVIS.T2, '29-12-2026', '20:30'));
  assert.equal(texteLecture('2025-07-01T21:59:00.000Z', 'Europe/Paris'), remplir(AVIS.T2, '01-07-2025', '23:59'));
  assert.equal(texteLecture('2026-03-02T08:05:00.000Z', 'Europe/Paris'), remplir(AVIS.T2, '02-03-2026', '09:05'));
});

const unite = (u: Partial<UniteEtat> = {}): UniteEtat => ({
  type: 'MOIS', commercialId: 'k1', commercial: 'TEST K1', mois: '2025-06', jour: null, moisDu: '2025-06', groupe: 'NON_ARRETE', arreteLe: null, exerciceAnterieur: false,
  aChevalSurLaDate: false, aChevalSurDebut: false, montantMois: 360, montantDate: 300, annulee: false, motif: null, regularisationId: null, ...u,
});
const ligne = (l: Partial<LigneEtat> = {}): LigneEtat => ({
  commercialId: 'k1', commercial: 'TEST K1', chantierId: 'c1', chantier: 'TEST Chantier', faitGenerateur: 'COMMANDE', jourFaitGenerateur: '2025-06-05', mois: '2025-06',
  moisDu: '2025-06', statutMois: 'OUVERT', tardive: false, nature: 'CA', base: 4000, baseFigeeLe: null, partMois: 240, partDate: 200, motifSansMontant: null,
  exerciceAnterieur: false, avantDebutExercice: false, apresLaDate: false, ...l,
});

// Statut d'un montant dû (cadrage, § 6 : « arrêté le JJ-MM-AAAA », « non arrêté, indicatif ») ; base « figée le » ou « lue le »
// (E2 de l'avis sur le cadrage) au jour de la lecture dans le fuseau de la société ; rattachement : mois d'origine, sinon date d'une
// régularisation sans mois d'origine. Écarte : une date AAAA-MM-JJ ; le jour de lecture pris en UTC (29-12-2026 au lieu du
// 30-12-2026 à Paris) ou au fuseau du poste ; la date d'une régularisation préférée à son mois d'origine.
test('statut d’un montant dû, base figée ou lue (au fuseau de la société), rattachement d’un montant dû', () => {
  assert.equal(statutUnite(unite({ arreteLe: '2025-05-06' })), 'arrêté le 06-05-2025');
  assert.equal(statutUnite(unite({ arreteLe: null })), 'non arrêté, indicatif');
  assert.equal(texteBase(ligne({ baseFigeeLe: '2025-04-01' }), '2026-12-29T23:30:00.000Z', 'Europe/Paris'), 'figée le 01-04-2025');
  assert.equal(texteBase(ligne({ baseFigeeLe: null }), '2026-12-29T23:30:00.000Z', 'Europe/Paris'), 'lue le 30-12-2026');
  assert.equal(texteBase(ligne({ baseFigeeLe: null }), '2026-12-29T23:30:00.000Z', 'America/Cayenne'), 'lue le 29-12-2026');
  assert.equal(rattachementUnite(unite({ type: 'COMPLEMENT', mois: '2024-12', moisDu: '2025-04' })), '12-2024');
  assert.equal(rattachementUnite(unite({ type: 'REGULARISATION', mois: null, jour: '2025-04-25', moisDu: '2025-04' })), '25-04-2025');
  assert.equal(rattachementUnite(unite({ type: 'REGULARISATION', mois: '2025-02', jour: '2025-04-28', moisDu: '2025-04' })), '02-2025');
  assert.equal(rattachementUnite(unite({ type: 'REGULARISATION', mois: null, jour: null })), '');
});

const totaux = (au: number, apres: number, non: number, total: number, anterieur = 0): TotauxEtat => ({
  groupes: { ARRETE_AU_PLUS_TARD: au, ARRETE_APRES: apres, NON_ARRETE: non }, total, dontExerciceAnterieur: anterieur,
});
const commercial = (commercialId: string, nom: string, partMois: TotauxEtat, partDate: TotauxEtat) => ({ commercialId, commercial: nom, partMois, partDate });
const prime = (p: Partial<PrimesACheval> = {}): PrimesACheval => ({
  commercialId: 'k1', commercial: 'TEST K1', mois: '2025-06', figees: false, version: { id: 'v1', dateEffet: '2000-01-01' }, objectifCa: 10000, primeObjectifCa: 300,
  objectifMarge: null, primeObjectifMarge: null, objectifMargeSansEffet: true, caALaDate: 6000, caDuMois: 15000, margeALaDate: 0, margeDuMois: 0, suiviMarque: false, primeSuivi: null, ...p,
});

// Les deux estimations ne diffèrent que par un mois à cheval (cadrage, § 5) : un seul tableau quand tous les totaux sont égaux,
// groupes, total, sous-total « exercice antérieur », par commercial comme au total général. Écarte : une comparaison du seul total
// (mêmes totaux, groupes différents) ; du seul total général (K1 360,00 / 300,00 et K2 300,00 / 360,00 se compensent) ; sans le
// sous-total « exercice antérieur ».
test('estimations égales : tous les totaux égaux, par groupe, au total, en exercice antérieur, par commercial et au total général', () => {
  const egal = totaux(185.18, 1200, 422.1, 1807.28, 367);
  assert.equal(estimationsEgales({ totaux: { partMois: egal, partDate: egal }, commerciaux: [commercial('k1', 'K1', egal, egal)] }), true);
  assert.equal(estimationsEgales({ totaux: { partMois: totaux(0, 0, 0, 0), partDate: totaux(0, 0, 0, 0) }, commerciaux: [] }), true, 'état vide');
  assert.equal(estimationsEgales({ totaux: { partMois: totaux(0, 0, 360, 360), partDate: totaux(0, 0, 300, 300) }, commerciaux: [] }), false, 'mois à cheval : 360,00 et 300,00');
  assert.equal(estimationsEgales({ totaux: { partMois: totaux(100, 0, 0, 100), partDate: totaux(0, 0, 100, 100) }, commerciaux: [] }), false, 'même total, groupes différents');
  assert.equal(estimationsEgales({ totaux: { partMois: totaux(0, 0, 260, 260, 260), partDate: totaux(0, 0, 260, 260, 0) }, commerciaux: [] }), false, 'exercice antérieur différent');
  const general = totaux(0, 0, 660, 660);
  assert.equal(estimationsEgales({
    totaux: { partMois: general, partDate: general },
    commerciaux: [commercial('k1', 'K1', totaux(0, 0, 360, 360), totaux(0, 0, 300, 300)), commercial('k2', 'K2', totaux(0, 0, 300, 300), totaux(0, 0, 360, 360))],
  }), false, 'totaux généraux égaux, commerciaux différents');
});

// T15 (V-1125-1 de l'avis sur #1125) : « quand la date tombe au plus tard au dernier jour d'un mois arrêté dont le fait générateur
// figé diffère du réglage actuel ». Arrêtés : 06-2025 en fin des travaux (dernier jour 30-06-2025), 07-2025 et 08-2025 à la
// commande ; réglage actuel : commande. Le jour même du dernier jour compte (« au plus tard ») ; le lendemain, non. Sans fait
// générateur réglé, aucun avertissement (le serveur ne rend alors que des montants figés, cadrage § 7). Le dernier jour se lit en
// AAAA-MM-JJ ou en instant ISO (dix premiers caractères). Écarte : l'avertissement pour tout arrêté sous un autre fait générateur,
// quelle que soit la date ; une comparaison stricte (30-06-2025 sans avertissement) ; l'avertissement sans réglage ; la comparaison
// au premier jour du mois arrêté.
test('avertissement T15 : date au plus tard au dernier jour d’un mois arrêté sous un autre fait générateur que le réglage actuel ; jamais sans fait générateur', () => {
  const arretes: ArreteLu[] = [
    { mois: '2025-08', dernierJour: '2025-08-31', faitGenerateur: 'COMMANDE' },
    { mois: '2025-07', dernierJour: '2025-07-31', faitGenerateur: 'COMMANDE' },
    { mois: '2025-06', dernierJour: '2025-06-30', faitGenerateur: 'FIN_TRAVAUX' },
  ];
  assert.equal(faitGenerateurChangeDepuis('2025-06-15', 'COMMANDE', arretes), true, 'dans le mois arrêté en fin des travaux');
  assert.equal(faitGenerateurChangeDepuis('2025-06-30', 'COMMANDE', arretes), true, 'son dernier jour');
  assert.equal(faitGenerateurChangeDepuis('2025-05-10', 'COMMANDE', arretes), true, 'avant lui');
  assert.equal(faitGenerateurChangeDepuis('2025-07-01', 'COMMANDE', arretes), false, 'le lendemain de son dernier jour');
  assert.equal(faitGenerateurChangeDepuis('2025-08-15', 'COMMANDE', arretes), false, 'mois arrêtés au réglage actuel');
  assert.equal(faitGenerateurChangeDepuis('2025-08-15', 'FIN_TRAVAUX', arretes), true, 'réglage actuel en fin des travaux : 07 et 08-2025 diffèrent');
  assert.equal(faitGenerateurChangeDepuis('2025-09-01', 'FIN_TRAVAUX', arretes), false, 'après tous les arrêtés');
  assert.equal(faitGenerateurChangeDepuis('2025-06-15', null, arretes), false, 'sans fait générateur réglé');
  assert.equal(faitGenerateurChangeDepuis('2025-06-15', 'COMMANDE', []), false, 'sans arrêté');
  assert.equal(faitGenerateurChangeDepuis('2025-06-30', 'COMMANDE', [{ mois: '2025-06', dernierJour: '2025-06-30T00:00:00.000Z', faitGenerateur: 'FIN_TRAVAUX' }]), true, 'dernier jour en instant ISO');
});

const exercice = (debut: string, cloture: string, statut: ExerciceLu['statut']): ExerciceLu => ({ debut, cloture, finFevrier: null, saisi: true, statut });

// Choix rapide des clôtures (cadrage, § 8 : « les plus récentes d'abord (cloturesPourEtat, comme l'état des périodes à cheval) ») :
// exercices clos et en cours, puis seulement les clôtures passées au jour de la société, le jour même compris (le serveur refuse
// une date future, § 2.2). Écarte : la clôture de l'exercice en cours proposée avant son jour (refus du serveur au clic) ; le jour
// même exclu ; un exercice à venir proposé ; l'ordre chronologique.
test('clôtures proposées : exercices clos et en cours, clôtures au plus tard au jour de la société, la plus récente d’abord', () => {
  const etat: EtatExercices = {
    renseigne: true, exerciceEnCours: exercice('2026-01-01', '2026-12-31', 'EN_COURS'),
    exercices: [exercice('2024-01-01', '2024-12-31', 'CLOS'), exercice('2027-01-01', '2027-12-31', 'A_VENIR'), exercice('2026-01-01', '2026-12-31', 'EN_COURS'), exercice('2025-01-01', '2025-12-31', 'CLOS')],
  };
  assert.deepEqual(cloturesPassees(cloturesPourEtat(etat), '2026-12-29'), ['2025-12-31', '2024-12-31']);
  assert.deepEqual(cloturesPassees(cloturesPourEtat(etat), '2026-12-31'), ['2026-12-31', '2025-12-31', '2024-12-31'], 'jour même de la clôture en cours');
  assert.deepEqual(cloturesPassees(cloturesPourEtat({ renseigne: false, exerciceEnCours: null, exercices: [] }), '2026-12-29'), [], 'aucun exercice');
  assert.deepEqual(cloturesPassees(['2025-12-31', '2024-12-31'], '2024-12-30'), [], 'toutes à venir');
});

// --- Rendu des tableaux (TablesEtat.tsx), en HTML statique ---
// tsx compile le JSX du composant en mode classique (React.createElement), comme dans commissions.test.ts : React global.
(globalThis as { React?: typeof React }).React = React;
const texte = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, '\'').replace(/&amp;/g, '&').replace(/&quot;/g, '"');
const rangees = (html: string) => [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].slice(1).map((m) => [...m[1].matchAll(/<td[^>]*>(.*?)<\/td>/g)].map((c) => texte(c[1])));
const entetes = (html: string) => [...html.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((m) => texte(m[1]));
const etat = (e: Partial<EtatCommissions> = {}): EtatCommissions => ({
  date: '2025-06-11', aujourdhui: '2026-12-29', lectureLe: '2026-12-29T23:30:00.000Z', dateParDefaut: '2025-12-31', exercice: { debut: '2025-01-01', cloture: '2025-12-31' },
  reglages: { faitGenerateur: 'COMMANDE', jourCoupure: null }, avertissements: [], moisACheval: null, lignes: [], unites: [], primes: [],
  totaux: { partMois: totaux(0, 0, 0, 0), partDate: totaux(0, 0, 0, 0) }, commerciaux: [], ...e,
});

// Totaux (cadrage, § 4 et 5) : groupes T8 à la date de l'état, total, dont exercice antérieur, par commercial puis « Total
// général » ; deux tableaux quand les estimations diffèrent, un seul sinon ; montants au centime (fmtEuroCentime, entrée de
// FAMILLE_PAR_FICHIER). Données : K1 (mois à cheval, 360,00 / 300,00), K2 (1 234,56 arrêté au plus tard, dont exercice antérieur
// 7,00) ; total général 1 594,56 / 1 534,56. Écarte : un seul tableau pour deux estimations différentes ; la part du mois reprise
// dans le tableau de la part à la date ; l'euro près (« 1 235 € ») ; des en-têtes de groupe sans la date.
test('totaux : deux tableaux (part du mois, part à la date) quand les estimations diffèrent, un seul sinon ; groupes T8 datés, total général, montants au centime', () => {
  const k1 = commercial('k1', 'TEST K1', totaux(0, 0, 360, 360), totaux(0, 0, 300, 300));
  const k2 = commercial('k2', 'TEST K2', totaux(1234.56, 0, 0, 1234.56, 7), totaux(1234.56, 0, 0, 1234.56, 7));
  const e = etat({ commerciaux: [k1, k2], totaux: { partMois: totaux(1234.56, 0, 360, 1594.56, 7), partDate: totaux(1234.56, 0, 300, 1534.56, 7) } });
  const tableaux = (egales: boolean) => renderToStaticMarkup(React.createElement(TotauxEtatCommissions, { etat: e, egales })).split('<h4').slice(1)
    .map((bloc) => ({ titre: texte(bloc.slice(bloc.indexOf('>') + 1, bloc.indexOf('</h4>'))), entetes: entetes(bloc), rangees: rangees(bloc) }));
  const enTetes = ['Commercial', remplir(AVIS.T8_AU_PLUS_TARD, '11-06-2025'), remplir(AVIS.T8_APRES, '11-06-2025'), AVIS.T8_NON_ARRETE, 'Total', 'Dont exercice antérieur'];
  const zero = eur('0,00');
  assert.deepEqual(tableaux(false), [
    { titre: 'Totaux selon la part du mois', entetes: enTetes, rangees: [
      ['TEST K1', zero, zero, eur('360,00'), eur('360,00'), zero],
      ['TEST K2', eur('1 234,56'), zero, zero, eur('1 234,56'), eur('7,00')],
      ['Total général', eur('1 234,56'), zero, eur('360,00'), eur('1 594,56'), eur('7,00')],
    ] },
    { titre: 'Totaux selon la part à la date', entetes: enTetes, rangees: [
      ['TEST K1', zero, zero, eur('300,00'), eur('300,00'), zero],
      ['TEST K2', eur('1 234,56'), zero, zero, eur('1 234,56'), eur('7,00')],
      ['Total général', eur('1 234,56'), zero, eur('300,00'), eur('1 534,56'), eur('7,00')],
    ] },
  ]);
  assert.deepEqual(tableaux(true).map((t) => [t.titre, t.rangees.length]), [['Totaux', 3]], 'estimations égales : un seul tableau');
});

// Montants dus (cadrage, § 3 et 8) : en-têtes (« Selon la part du mois / à la date », corrections d'audit 725ae036), libellé de
// l'unité, marque « Exercice antérieur », T12 pour une commission du mois à cheval sur le début de l'exercice (début, puis sa
// veille : avis sur #1127, R-1127-1 ; aucune sans exercice), N2 pour une commission du mois à cheval sur la date, T13 pour un
// complément à cheval sur la date, N3 pour une régularisation dont le mois d'origine est à cheval sur la date (avis sur #1127,
// § 3.4), T11 et motif d'une régularisation, « (annulée, non comptée) » (choix par défaut 5), grisée et non barrée (725ae036),
// rattachement, mois dû et statut, deux montants au centime. Données : U1, commission de 02-2025 arrêtée, à cheval sur le début
// (11-02-2025), non à cheval sur la date ; U2, complément à cheval sur la date ; U3, régularisation annulée de mois d'origine
// 06-2025, à cheval sur la date du 11-06-2025, due en 07-2025 ; U4, commission de 06-2025 à cheval sur la date. Écarte : chaque
// marque sous un autre type d'unité (T13 sous une commission du mois, dont le montant est scindé ; N2 sous un complément ou une
// régularisation ; N3 sous une commission du mois) ; N2 sans mois à cheval sur la date (U1) ; T12 sans exercice ; T12 avec le
// début répété ; une régularisation annulée sans sa mention, ou barrée.
test('montants dus : en-têtes, libellés, marques (exercice antérieur, T12, N2, T13, N3), régularisation (T11, motif, annulée), rattachement, mois dû et statut, montants au centime', () => {
  const unites = [
    unite({ mois: '2025-02', moisDu: '2025-02', groupe: 'ARRETE_AU_PLUS_TARD', arreteLe: '2025-04-01', aChevalSurDebut: true, montantMois: 500, montantDate: 500 }),
    unite({ type: 'COMPLEMENT', mois: '2024-12', moisDu: '2025-04', exerciceAnterieur: true, aChevalSurLaDate: true, montantMois: 900, montantDate: 900 }),
    unite({ type: 'REGULARISATION', mois: '2025-06', jour: '2025-07-03', moisDu: '2025-07', groupe: 'ARRETE_APRES', arreteLe: '2025-08-04', aChevalSurLaDate: true, annulee: true, motif: 'TEST motif annulé', regularisationId: 'r3', montantMois: 30, montantDate: 30 }),
    unite({ mois: '2025-06', aChevalSurLaDate: true, montantMois: 1360.5, montantDate: 300 }),
  ];
  const html = (exercice: EtatCommissions['exercice']) => renderToStaticMarkup(React.createElement(UnitesEtat, { etat: etat({ unites, exercice }) }));
  const rendu = (exercice: EtatCommissions['exercice']) => rangees(html(exercice));
  assert.deepEqual(entetes(html(null)), ['Commercial', 'Montant dû', 'Rattaché à', 'Dû au mois', 'Selon la part du mois', 'Selon la part à la date']);
  assert.deepEqual(rendu({ debut: '2025-02-11', cloture: '2026-02-10' }), [
    ['TEST K1', `Commission du mois${remplir(AVIS.T12, '11-02-2025', '10-02-2025')}`, '02-2025', '02-2025arrêté le 01-04-2025', eur('500,00'), eur('500,00')],
    ['TEST K1', `ComplémentExercice antérieur${AVIS.T13}`, '12-2024', '04-2025non arrêté, indicatif', eur('900,00'), eur('900,00')],
    ['TEST K1', `Régularisation (annulée, non comptée)TEST motif annulé${remplir(AVIS.T11, '07-2025')}${AVIS.N3_ORIGINE_A_CHEVAL_DATE}`, '06-2025', '07-2025arrêté le 04-08-2025', eur('30,00'), eur('30,00')],
    ['TEST K1', `Commission du mois${AVIS.N2_MOIS_A_CHEVAL_DATE}`, '06-2025', '06-2025non arrêté, indicatif', eur('1 360,50'), eur('300,00')],
  ]);
  assert.equal(rendu(null)[0][1], 'Commission du mois', 'sans exercice : pas de T12');
  assert.equal(rendu({ debut: '2025-01-01', cloture: '2025-12-31' })[0][1], `Commission du mois${remplir(AVIS.T12, '01-01-2025', '31-12-2024')}`, 'T12 : veille au changement d’année');
  // Régularisation annulée : montants grisés, non barrés (725ae036).
  const annulee = [...html(null).matchAll(/<tr[^>]*>(.*?)<\/tr>/g)][3][1];
  assert.equal([...annulee.matchAll(/<td class="[^"]*text-gray-400[^"]*">/g)].length, 2, 'deux montants grisés');
  assert.ok(!html(null).includes('line-through'), 'aucun montant barré');
});

// Primes d'un mois à cheval sur la date (cadrage, § 5 ; T6) : texte T6, mois avec ses bornes et les jours écoulés, puis par
// commercial l'origine des données, « données figées par l’arrêté » (mois arrêté) ou « mois non arrêté, données lues » (N3 de l'avis
// sur #1127, au lieu de « mois en cours »), objectif et prime, chiffre d'affaires et marge à la date et sur le mois au centime, prime
// de suivi ; aucune section sans prime. Écarte : « mois en cours, données lues » ; les deux origines interverties ; l'objectif de
// marge affiché quand il est sans effet à la commande ; un montant à l'euro.
test('primes du mois à cheval : T6, jours écoulés, données figées ou « mois non arrêté, données lues », objectifs et réalisé au centime, prime de suivi', () => {
  const moisACheval: MoisACheval = { mois: '2025-06', premierJour: '2025-06-01', dernierJour: '2025-06-30', joursDuMois: 30, joursEcoules: 11, statut: 'OUVERT', arreteLe: null };
  const primes = [
    prime(),
    prime({ commercialId: 'k2', commercial: 'TEST K2', figees: true, objectifMargeSansEffet: false, objectifMarge: 2000, primeObjectifMarge: 50, margeALaDate: 1234.5, margeDuMois: 2500, suiviMarque: true, primeSuivi: 45.5 }),
  ];
  const html = renderToStaticMarkup(React.createElement(PrimesEtat, { etat: etat({ primes, moisACheval }) }));
  assert.ok(texte(html).startsWith(`${AVIS.T6}Mois 06-2025, du 01-06-2025 au 30-06-2025 : 11 jours écoulés à la date sur 30.`), texte(html).slice(0, 300));
  assert.deepEqual(rangees(html), [
    [`TEST K1${AVIS.N3_PRIMES_LUES}`, `Objectif ${eur('10 000,00')}, prime ${eur('300,00')}Atteint à la date : ${eur('6 000,00')} ; sur le mois : ${eur('15 000,00')}`, 'sans effet à la commande', 'non marquée'],
    ['TEST K2données figées par l’arrêté', `Objectif ${eur('10 000,00')}, prime ${eur('300,00')}Atteint à la date : ${eur('6 000,00')} ; sur le mois : ${eur('15 000,00')}`,
      `Objectif ${eur('2 000,00')}, prime ${eur('50,00')}Atteinte à la date : ${eur('1 234,50')} ; sur le mois : ${eur('2 500,00')}`, `marquée, ${eur('45,50')}`],
  ]);
  assert.equal(renderToStaticMarkup(React.createElement(PrimesEtat, { etat: etat({ primes: [], moisACheval }) })), '', 'sans prime : rien');
});

// Test T1 du contrôle de cohérence de #1127 (consigne de Claude Code du 29-12-2026) : un mois à cheval sur la date dont les deux
// estimations sont égales (barème plat, toutes ses affaires retenues comptées au même taux) donne la phrase des mêmes totaux, un seul
// tableau, et ses primes restent listées à part. L'écran (EtatCommissions.tsx) n'affiche la phrase que selon estimationsEgales et
// la section des primes que selon etat.primes ; le parcours commissions-etat.spec.ts le vérifie dans le navigateur. Données : K1,
// mois 04-2025 à cheval sur le 10-04-2025, 300,00 dans les deux estimations, prime listée. Écarte : l'égalité refusée dès qu'un mois
// est à cheval (ancienne phrase « Aucun mois n’est à cheval… ») ; deux tableaux ; les primes masquées quand les estimations sont égales.
test('mois à cheval aux estimations égales (T1 du contrôle de cohérence) : estimations égales, un seul tableau « Totaux », primes listées', () => {
  const egal = totaux(0, 0, 300, 300);
  const e = etat({
    date: '2025-04-10', moisACheval: { mois: '2025-04', premierJour: '2025-04-01', dernierJour: '2025-04-30', joursDuMois: 30, joursEcoules: 10, statut: 'OUVERT', arreteLe: null },
    unites: [unite({ mois: '2025-04', moisDu: '2025-04', aChevalSurLaDate: true, montantMois: 300, montantDate: 300 })],
    primes: [prime({ mois: '2025-04', objectifCa: 5000, primeObjectifCa: 100, caALaDate: 3000, caDuMois: 6000 })],
    totaux: { partMois: egal, partDate: egal }, commerciaux: [commercial('k1', 'TEST K1', egal, egal)],
  });
  assert.equal(estimationsEgales(e), true);
  const totauxHtml = renderToStaticMarkup(React.createElement(TotauxEtatCommissions, { etat: e, egales: estimationsEgales(e) }));
  assert.deepEqual([...totauxHtml.matchAll(/<h4[^>]*>(.*?)<\/h4>/g)].map((m) => texte(m[1])), ['Totaux']);
  assert.deepEqual(rangees(totauxHtml)[0], ['TEST K1', eur('0,00'), eur('0,00'), eur('300,00'), eur('300,00'), eur('0,00')]);
  assert.deepEqual(rangees(renderToStaticMarkup(React.createElement(PrimesEtat, { etat: e })))[0].slice(0, 2),
    [`TEST K1${AVIS.N3_PRIMES_LUES}`, `Objectif ${eur('5 000,00')}, prime ${eur('100,00')}Atteint à la date : ${eur('3 000,00')} ; sur le mois : ${eur('6 000,00')}`]);
});

// Affaires (cadrage, § 6 et 8) : jour du fait générateur en JJ-MM-AAAA et son libellé, marques « après la date » et « avant le
// début de l'exercice », T7 d'une affaire tardive (mois d'origine, mois dû), marque « Exercice antérieur », mois de commission et
// statut (LIBELLES_STATUT_MOIS), base au centime avec sa nature et « figée le » ou « lue le » (jour de lecture au fuseau de la
// société), parts au centime, « — » pour une part absente (part à la date d'une tardive). Écarte : T7 sous une affaire non tardive ;
// une part absente écrite « 0,00 € » ; le jour de lecture en UTC.
test('affaires : jour et fait générateur, marques, affaire tardive (T7), mois et statut, base figée ou lue, parts au centime ou « — »', () => {
  const lignes = [
    ligne({ chantierId: 't', chantier: 'TEST Tardive', jourFaitGenerateur: '2024-12-15', mois: '2024-12', moisDu: '2025-04', statutMois: 'ARRETE', tardive: true, base: 4000,
      baseFigeeLe: '2025-05-06', partMois: 220, partDate: null, exerciceAnterieur: true, avantDebutExercice: true, apresLaDate: true }),
    ligne({ chantierId: 'm', chantier: 'TEST Marge', faitGenerateur: 'FIN_TRAVAUX', nature: 'MARGE', base: 2000, partMois: 100, partDate: 100 }),
  ];
  const rendu = (fuseau: string) => rangees(renderToStaticMarkup(React.createElement(LignesEtat, { etat: etat({ lignes }), fuseau })));
  assert.deepEqual(rendu('Europe/Paris'), [
    [`15-12-2024Commande${TEXTE_APRES_LA_DATE}${TEXTE_AVANT_EXERCICE}`, 'TEST K1', `TEST Tardive${remplir(AVIS.T7, '12-2024', '04-2025')}Exercice antérieur`,
      `12-2024${LIBELLES_STATUT_MOIS.ARRETE}`, `${eur('4 000,00')}Chiffre d’affaires · figée le 06-05-2025`, eur('220,00'), '—'],
    ['05-06-2025Fin des travaux', 'TEST K1', 'TEST Marge', `06-2025${LIBELLES_STATUT_MOIS.OUVERT}`, `${eur('2 000,00')}Marge · lue le 30-12-2026`, eur('100,00'), eur('100,00')],
  ]);
  assert.equal(rendu('America/Cayenne')[1][4], `${eur('2 000,00')}Marge · lue le 29-12-2026`, 'jour de lecture au fuseau de la société');
});

// Affaire en perte (base négative, sans part) : « réduit la base du mois, sans part » ; pour une affaire tardive, payée par le
// complément de son mois d'origine, « réduit la base du mois d’origine, sans part », à la place de T7 (corrections d'audit
// 725ae036). Une affaire tardive positive garde T7. Écarte : le texte du mois pour une perte tardive ; T7 ajouté sous une perte
// tardive ; le texte de perte sous une affaire tardive positive.
test('affaires en perte : texte du mois, ou du mois d’origine pour une affaire tardive (sans T7) ; une affaire tardive positive garde T7', () => {
  const tardive = { tardive: true, mois: '2024-12', moisDu: '2025-04', statutMois: 'ARRETE' as const, partDate: null };
  const lignes = [
    ligne({ chantierId: 'p', chantier: 'TEST Perte', base: -500, partMois: 0, partDate: 0 }),
    ligne({ chantierId: 'pt', chantier: 'TEST Perte tardive', ...tardive, base: -500, partMois: 0 }),
    ligne({ chantierId: 't', chantier: 'TEST Tardive positive', ...tardive, base: 1000, partMois: 50 }),
  ];
  const chantiers = rangees(renderToStaticMarkup(React.createElement(LignesEtat, { etat: etat({ lignes }), fuseau: 'Europe/Paris' }))).map((r) => r[2]);
  assert.deepEqual(chantiers, [`TEST Perte${TEXTE_PERTE}`, `TEST Perte tardive${TEXTE_PERTE_COMPLEMENT}`, `TEST Tardive positive${remplir(AVIS.T7, '12-2024', '04-2025')}`]);
});
