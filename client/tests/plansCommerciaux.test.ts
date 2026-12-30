import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FormulaireVersionPlan } from '../src/components/FormulaireVersionPlan.tsx';
import { ReglagesRecurrentsVersion, type SaisieRecurrente } from '../src/components/ReglagesRecurrentsVersion.tsx';
import {
  AIDE_RETRACTATION, LIBELLE_RETRACTATION, LIBELLES_MODE_RECURRENT, MODES_RECURRENTS, TEXTE_RECURRENT_COMMUN, TEXTE_RECURRENT_DEVELOPPE,
  TEXTE_RECURRENT_PRISE_COMMANDE, TYPES_RECURRENTS, reglageRecurrentLisible, retractationLisible,
} from '../src/lib/plansCommerciaux.ts';
import {
  AIDE_DATE_EFFET_ATTRIBUTION, AIDE_DATE_EFFET_VERSION, ALERTE_COUPURE_SANS_ARRETE, CHAMPS_MONTANTS_VERSION, LIBELLES_ETAT_VERSION, MENTION_ATTRIBUTION,
  MENTION_REGLAGES, MENTION_VERSION, TEXTE_BASE_FIGEE, TEXTE_COMMISSION_DU_MOIS, alerteChangementCoupure, alertesFaitGenerateur,
  alertesJourCoupure, alertesReglages, baremeLisible, baseDesBaremes, enVigueur, etatVersion, jourCoupureSaisi, lendemain, moisDeCommissionLisible,
  montantLisible, premierMoisOuvert, tauxLisible, versionDeReference, versionsAVenirUtiles, type DernierArrete, type MonPlan, type ReglagesCommissions,
  type VersionPlan,
} from '../src/lib/plansCommerciaux.ts';
import * as modulePlans from '../src/lib/plansCommerciaux.ts';

// Lot (i), sous-lot I-1b (écrans des plans commerciaux) : cadrage sur #1080, commentaire 8119647535 (version 1) et commentaire
// 8119895043 (version 2, corrections du contrôle de cohérence). Fonctions pures et textes de client/src/lib/plansCommerciaux.ts,
// appelés directement. Réponses de Nelson du 27-12-2026 (commentaire 8116943887 de #1080) : Q-I-1 « Règles actuelles, versions
// datées », Q-I-5 « CA à la commande, marge sinon », Q-I-11 « Oui, telles quelles » (règles 2, 10 et 14 de la section 5 de #1080).
//
// Ce fichier doit être inscrit au script `test:unit` de client/package.json, sans quoi il n'est pas lancé (demande faite à Claude
// Code : le rédacteur des tests ne modifie pas package.json). `test:unit` tourne sous TZ=Pacific/Gambier (UTC−9) : les dates
// d'effet sont des jours AAAA-MM-JJ comparés en texte, aucune n'est lue au fuseau du processus.

// Espace fine insécable (U+202F) des milliers en fr-FR, espace ordinaire avant « € » et « % » (lib/formats.ts).
const F = '\u202f';

const version = (id: string, planId: string, dateEffet: string): VersionPlan => ({
  id, planId, dateEffet, baremeStandard: [], baremeReduit: [],
  objectifCaMensuel: 0, primeObjectifCa: 0, objectifMargeMensuel: 0, primeObjectifMarge: 0, primeSuiviAdministratif: 0,
});
const plan = (id: string) => ({ id, nom: `TEST ${id}` });

// --- Textes des écrans, mot pour mot du cadrage ---

// Cadrage v2, B2 : « Aucune commission calculée pour l'instant : le calcul selon les plans commerciaux n'est pas encore
// disponible. » (apostrophe typographique de l'écran). Lecture écartée : le texte d'avant le lot, « Aucune commission : aucun plan
// commercial attribué. », faux dès qu'un plan est attribué (#1082).
// Cadrage v2, B4 : mention de la règle 14 au formulaire d'attribution, et son extension au formulaire de nouvelle version.
// Aide de la date d'effet : cadrage v2, M8 (avis de l'expert-comptable, § 5.3), remplacée au sous-lot I-2a-1 par le texte de la
// réserve A de l'avis de l'expert-comptable du 27-12-2026, puis réécrite au sous-lot I-3d (cadrage d'I-3, version 2, #1080
// commentaire 8157037985, § 2 : « aide de la date d'effet réécrite (réserve A) »), en deux textes : un pour le formulaire de version,
// un pour celui d'attribution, qui parle de plans. Réponses de Nelson du 27-12-2026 : Q-I-20, « Ceux du premier jour du mois »
// (objectifs et primes du premier jour du mois de commission) ; Q-I-2 (jour du plan : signature du devis, à défaut création du
// chantier). Textes du commit de code 68a0f357 : ceux que propose R-1118-1 de l'avis de l'expert-comptable sur #1118 (§ 3.1, mois de
// transition : « après un changement du jour de coupure, le premier mois ouvert commence le lendemain du dernier jour arrêté »),
// avec deux écarts voulus par le code : « Ses barèmes valent » au lieu de « Son barème vaut » pour la version, qui a deux barèmes
// (N7 du contrôle de cohérence de #1118), et, pour l'attribution, la règle de Q-I-17 en fin de texte (réponse de Nelson du
// 27-12-2026, « Oui, si elle se conclut sous un plan » : « Elle compte avec le plan en vigueur à son fait générateur » ;
// recommandation facultative du même avis). Recopiés au caractère près : le texte de l'avis est rebâti ici avec ces deux écarts.
// Lectures écartées : l'ancien conseil d'I-2a-1 (« … évite de changer les objectifs et les primes d'un mois déjà commencé. »), qui
// n'est plus vrai depuis Q-I-20 ; les textes de 8fd901ff, sans le mois de transition (R-1118-1) ; un seul texte pour les deux
// formulaires (le formulaire d'attribution parle de versions) ; les objectifs du dernier jour du mois (option écartée de Q-I-20).
const AIDE_VERSION_AVIS_1118 = 'Les objectifs et les primes d’un mois de commission sont ceux de la version en vigueur le premier jour de ce mois (le lendemain du jour de coupure, ou le 1er du mois sans jour de coupure ; après un changement du jour de coupure, le premier mois ouvert commence le lendemain du dernier jour arrêté) : une version datée en cours de mois ne les change qu’à partir du mois suivant. Son barème vaut pour les affaires dont le devis est signé (à défaut, le chantier créé) à partir de sa date.';
const AIDE_ATTRIBUTION_AVIS_1118 = 'Les objectifs et les primes d’un mois de commission sont ceux du plan attribué le premier jour de ce mois (le lendemain du jour de coupure, ou le 1er du mois sans jour de coupure ; après un changement du jour de coupure, le premier mois ouvert commence le lendemain du dernier jour arrêté) : un plan attribué en cours de mois ne les change qu’à partir du mois suivant. Ses barèmes valent pour les affaires dont le devis est signé (à défaut, le chantier créé) à partir de sa date.';
const ANCIENNE_AIDE = 'Une date au premier jour d’un mois de commission (le lendemain du jour de coupure, ou le 1er du mois sans jour de coupure) évite de changer les objectifs et les primes d’un mois déjà commencé.';
test('textes des plans commerciaux : texte transitoire sans calcul retiré (I-3c-2), mentions de la règle 14 (attribution et version) et aides de la date d’effet de la version et de l’attribution (I-3d, Q-I-20), au caractère près', () => {
  // Sous-lot I-3c-2 (cadrage d'I-3c-2, version 2, M3 et M5 : « constantes inutiles retirées (TEXTE_SANS_CALCUL, …) ») : l'avis
  // « Aucune commission calculée pour l'instant… » n'est plus exporté. Lecture écartée : texte gardé dans le module.
  assert.equal('TEXTE_SANS_CALCUL' in modulePlans, false, 'TEXTE_SANS_CALCUL retiré');
  assert.equal(MENTION_ATTRIBUTION, 'Attribuer un plan ne remplace pas l’accord écrit du salarié sur sa rémunération.');
  assert.equal(MENTION_VERSION, 'Une nouvelle version change la rémunération des commerciaux qui ont ce plan : elle ne remplace pas leur accord écrit.');
  assert.equal(AIDE_DATE_EFFET_VERSION, 'Les objectifs et les primes d’un mois de commission sont ceux de la version en vigueur le premier jour de ce mois (le lendemain du jour de coupure, ou le 1er du mois sans jour de coupure ; après un changement du jour de coupure, le premier mois ouvert commence le lendemain du dernier jour arrêté) : une version datée en cours de mois ne les change qu’à partir du mois suivant. Ses barèmes valent pour les affaires dont le devis est signé (à défaut, le chantier créé) à partir de sa date.');
  assert.equal(AIDE_DATE_EFFET_ATTRIBUTION, 'Les objectifs et les primes d’un mois de commission sont ceux du plan attribué le premier jour de ce mois (le lendemain du jour de coupure, ou le 1er du mois sans jour de coupure ; après un changement du jour de coupure, le premier mois ouvert commence le lendemain du dernier jour arrêté) : un plan attribué en cours de mois ne les change qu’à partir du mois suivant. Ses barèmes valent pour les affaires dont le devis est signé (à défaut, le chantier créé) à partir de sa date ; une affaire dont le devis est signé sans plan attribué suit le plan en vigueur à son fait générateur.');
  // Textes de R-1118-1 (avis sur #1118, § 3.1), avec les deux écarts voulus (voir plus haut).
  assert.equal(AIDE_DATE_EFFET_VERSION, AIDE_VERSION_AVIS_1118.replace('Son barème vaut', 'Ses barèmes valent'));
  assert.equal(AIDE_DATE_EFFET_ATTRIBUTION, AIDE_ATTRIBUTION_AVIS_1118.replace(/\.$/, ' ; une affaire dont le devis est signé sans plan attribué suit le plan en vigueur à son fait générateur.'));
  assert.notEqual(AIDE_DATE_EFFET_VERSION, AIDE_DATE_EFFET_ATTRIBUTION, 'une aide par formulaire');
  assert.ok(!/version/.test(AIDE_DATE_EFFET_ATTRIBUTION), 'le formulaire d’attribution parle de plans, et non de versions');
  for (const aide of [AIDE_DATE_EFFET_VERSION, AIDE_DATE_EFFET_ATTRIBUTION]) {
    assert.notEqual(aide, ANCIENNE_AIDE, 'ancien conseil de la réserve A retiré');
    assert.ok(!aide.includes('évite de changer'), `${aide} : plus l’ancien conseil`);
    assert.ok(!/dernier jour du mois/.test(aide), `${aide} : objectifs du premier jour (Q-I-20), et non du dernier jour du mois`);
    assert.ok(aide.includes('le premier mois ouvert commence le lendemain du dernier jour arrêté'), `${aide} : mois de transition (R-1118-1)`);
  }
  for (const texte of [MENTION_ATTRIBUTION, MENTION_VERSION, AIDE_DATE_EFFET_VERSION, AIDE_DATE_EFFET_ATTRIBUTION]) {
    assert.ok(!texte.includes('\''), `${texte} : apostrophe typographique`);
    assert.ok(!/aucun plan commercial attribué/i.test(texte), `${texte} : plus « aucun plan commercial attribué »`);
  }
  // Libellés des états d'une version (cadrage v1, point 3 : « en vigueur, à venir, passée »).
  assert.deepEqual(LIBELLES_ETAT_VERSION, { EN_VIGUEUR: 'En vigueur', A_VENIR: 'À venir', PASSEE: 'Passée' });
  // Objectifs et primes d'une version, dans l'ordre des règles générales qu'ils reprennent (Q-I-1 : « Règles actuelles »). Sous-lot
  // I-3d (recommandation M12 du contrôle d'I-1, « primes brutes ») : les trois primes sont dites brutes, les objectifs ne changent
  // pas. Lectures écartées : les libellés d'avant I-3d (« Prime si objectif CA atteint »…) ; « brut » ajouté aux objectifs.
  assert.deepEqual(CHAMPS_MONTANTS_VERSION, [
    ['objectifCaMensuel', 'Objectif de CA mensuel'],
    ['primeObjectifCa', 'Prime brute si objectif CA atteint'],
    ['objectifMargeMensuel', 'Objectif de marge mensuel'],
    ['primeObjectifMarge', 'Prime brute si objectif marge atteint'],
    ['primeSuiviAdministratif', 'Prime brute de suivi administratif'],
  ]);
});

// --- Date d'effet proposée : le lendemain (sous-lot I-2a-1) ---

// Réponse de Nelson du 27-12-2026 à Q-I-15, « Non, au plus tôt le lendemain » ; cadrage d'I-2a, version 1, règle 1 : « Formulaires :
// date proposée […] au lendemain ». Les formulaires partent du jour de la société (AAAA-MM-JJ rendu par le serveur). Écarte : un
// lendemain sans retenue de fin de mois ou d'année (« 2027-01-32 ») ; un mois de février de 29 jours en année commune, ou de 28 en
// année bissextile ; un jour lu au fuseau du processus (Pacific/Gambier sous test:unit), qui décalerait d'un jour.
test('lendemain d’un jour de la société : fin de mois, fin de février en année commune et bissextile, fin d’année, jour ordinaire', () => {
  for (const [jour, attendu] of [
    ['2027-01-14', '2027-01-15'],
    ['2027-01-31', '2027-02-01'],
    ['2027-04-30', '2027-05-01'],
    ['2027-02-28', '2027-03-01'],
    ['2028-02-28', '2028-02-29'],
    ['2028-02-29', '2028-03-01'],
    ['2026-12-31', '2027-01-01'],
    ['2027-03-27', '2027-03-28'],
    ['2027-10-30', '2027-10-31'],
  ]) assert.equal(lendemain(jour), attendu, jour);
});

// --- Alerte de la règle 2 au changement du fait générateur ---

const GENERALE = 'Ce changement vaut à partir du premier mois ouvert ; une affaire n’est comptée qu’une fois.';
const NATURE = 'La base des commissions change de nature (CA HT à la commande, marge sinon) : revoyez les plans.';

// Cadrage v2, B3 : « toujours, « Ce changement vaut à partir du premier mois ouvert ; une affaire n'est comptée qu'une fois. » ;
// en plus, quand on passe à « Commande » ou qu'on en sort, « La base des commissions change de nature (CA HT à la commande, marge
// sinon) : revoyez les plans. » Au premier réglage, aucune alerte. » Q-I-5 : la base est le CA HT à la commande, la marge pour la
// fin des travaux et le paiement complet. Lectures écartées : l'alerte au premier réglage (réglage vide avant) ; l'alerte de
// nature entre « Fin des travaux » et « Paiement complet », dont la base reste la marge ; l'alerte de nature seulement en passant
// à « Commande » (et non en en sortant) ; le texte de la version 1 (« premier mois non arrêté ; la base des commissions change de
// nature : revoyez les plans. »), remplacé par B3 ; une alerte pour une valeur inchangée.
test('alerte de la règle 2 : aucune au premier réglage ni sans changement ; la générale à tout changement ; celle de la nature en plus, en passant à « Commande » ou en en sortant', () => {
  // Premier réglage (fait générateur vide avant) : aucune alerte, quelle que soit la valeur choisie.
  for (const apres of ['COMMANDE', 'FIN_TRAVAUX', 'PAIEMENT_COMPLET', null]) assert.deepEqual(alertesFaitGenerateur(null, apres), [], `vide → ${apres}`);
  // Valeur inchangée : aucune alerte.
  for (const meme of ['COMMANDE', 'FIN_TRAVAUX', 'PAIEMENT_COMPLET']) assert.deepEqual(alertesFaitGenerateur(meme, meme), [], `${meme} inchangé`);
  // Entre deux faits générateurs de la marge : l'alerte générale seule.
  assert.deepEqual(alertesFaitGenerateur('FIN_TRAVAUX', 'PAIEMENT_COMPLET'), [GENERALE]);
  assert.deepEqual(alertesFaitGenerateur('PAIEMENT_COMPLET', 'FIN_TRAVAUX'), [GENERALE]);
  // Vers « Commande » ou depuis « Commande » : la générale, puis celle de la nature, dans cet ordre (« en plus »).
  for (const autre of ['FIN_TRAVAUX', 'PAIEMENT_COMPLET']) {
    assert.deepEqual(alertesFaitGenerateur(autre, 'COMMANDE'), [GENERALE, NATURE], `${autre} → COMMANDE`);
    assert.deepEqual(alertesFaitGenerateur('COMMANDE', autre), [GENERALE, NATURE], `COMMANDE → ${autre}`);
  }
  // Réglage retiré (option « Non réglé », M4) : c'est un changement ; quitter « Commande » change aussi la nature de la base.
  assert.deepEqual(alertesFaitGenerateur('FIN_TRAVAUX', null), [GENERALE]);
  assert.deepEqual(alertesFaitGenerateur('COMMANDE', null), [GENERALE, NATURE]);
  for (const texte of [GENERALE, NATURE]) assert.ok(!texte.includes('\''), texte);
});

// --- Réglages des commissions : jour de coupure, alertes et règles du calcul (sous-lot I-3d) ---

// Sous-lot I-3d (cadrage d'I-3, version 2, #1080 commentaire 8157037985, § 2) : « Alerte au changement du jour de coupure (réponse
// de Nelson à Q-I-19 : « une alerte le signale au changement ») ; […] recommandations M12 du contrôle d'I-1 (fait générateur et
// coupure dans « Mon plan », primes brutes, mention d'accord) ». Réponse de Nelson du 27-12-2026 à Q-I-19, « Mois ajusté, objectifs
// entiers » : « Le mois va jusqu'à la nouvelle coupure ; une alerte le signale au changement. » R-1102-4 (d) de l'avis de
// l'expert-comptable sur #1102 : « L'alerte au changement doit donner la durée » (commit de code 32be7488 : dates et nombre de jours
// du premier mois ouvert, avec un mois arrêté ; sinon le texte sans arrêté), complétée par le commit 68a0f357 de la phrase « Les
// mois suivants suivront la nouvelle coupure » (recommandation facultative de l'avis sur #1118, § 3.2). Textes des commits 8fd901ff,
// 32be7488 et 68a0f357, recopiés au caractère près : un changement de texte se voit ici.
const ALERTE_SANS_ARRETE = 'Aucun mois n’est encore arrêté : tous les mois de commission suivront la nouvelle coupure.';
const SUITE_ALERTE = ' ; ses objectifs restent entiers. Les mois suivants suivront la nouvelle coupure ; les mois arrêtés, et ceux qui précèdent le premier arrêté, gardent leurs dates.';
// Alerte attendue avec un mois arrêté : premier mois ouvert (MM-AAAA), ses bornes (JJ-MM-AAAA) et sa durée en jours.
const alerteAvecArrete = (mois: string, du: string, au: string, duree: string) => `Avec ce réglage, le premier mois ouvert, ${mois}, ira du ${du} au ${au}, soit ${duree}${SUITE_ALERTE}`;
const MENTION_ACCORD = 'Ce changement touche la rémunération de tous les commerciaux : il ne remplace pas leur accord écrit.';
// Dernier mois arrêté (rendu par GET /api/plans-commerciaux) : janvier 2027, mois civil.
const JANVIER: DernierArrete = { mois: '2027-01', dernierJour: '2027-01-31' };
// Phrase du plan écrit : texte de R-1106-2 (d) de l'avis de l'expert-comptable sur #1106, précisé par l'avis sur #1118 (§ 3.3,
// « Variante proposée » : « La commission d’un mois se calcule sur toutes les affaires dont le fait générateur tombe dans ce mois,
// y compris celles connues après son arrêté, pertes déduites ; celles-ci sont payées au premier mois ouvert par un complément égal à
// la différence, si elle est positive, entre ce calcul et les montants déjà arrêtés pour ce mois (arrêté et compléments antérieurs) ;
// les régularisations restent à part. »), apostrophes typographiques. Lecture écartée : la fin de R-1106-2 (d), « ce qui a déjà été
// versé pour ce mois », qui se lisait régularisations comprises (le complément les exclut, complements.ts). Base figée : phrase
// recommandée par l'avis sur #1102, § 4.1 (« La base de chaque affaire est prise au moment de l'arrêté : les avoirs et coûts saisis
// ensuite ne la changent plus. »), relu sur GitHub le 28-12-2026. Sources indépendantes du code : les avis.
test('textes des réglages (I-3d) : alerte de coupure sans mois arrêté, mention d’accord, phrase du plan écrit (R-1106-2 d, précisée par l’avis sur #1118) et base figée (avis sur #1102, § 4.1), au caractère près', () => {
  assert.equal(ALERTE_COUPURE_SANS_ARRETE, ALERTE_SANS_ARRETE);
  assert.equal(MENTION_REGLAGES, MENTION_ACCORD);
  assert.equal(TEXTE_COMMISSION_DU_MOIS, 'La commission d’un mois se calcule sur toutes les affaires dont le fait générateur tombe dans ce mois, y compris celles connues après son arrêté, pertes déduites ; celles-ci sont payées au premier mois ouvert par un complément égal à la différence, si elle est positive, entre ce calcul et les montants déjà arrêtés pour ce mois (arrêté et compléments antérieurs) ; les régularisations restent à part.');
  assert.ok(!TEXTE_COMMISSION_DU_MOIS.includes('ce qui a déjà été versé'), 'fin ambiguë de R-1106-2 (d) retirée');
  assert.equal(TEXTE_BASE_FIGEE, 'La base de chaque affaire est prise au moment de l’arrêté : les avoirs et coûts saisis ensuite ne la changent plus.');
  for (const texte of [ALERTE_COUPURE_SANS_ARRETE, MENTION_REGLAGES, TEXTE_COMMISSION_DU_MOIS, TEXTE_BASE_FIGEE, alerteChangementCoupure(JANVIER, 20)]) {
    assert.ok(!texte.includes('\''), `${texte} : apostrophe typographique`);
  }
});

// Premier mois ouvert après le dernier arrêté, avec la coupure saisie (Q-I-19 ; bornesMoisOuvert côté serveur) : clé qui suit celle
// du dernier arrêté ; du lendemain de son dernier jour au jour de coupure de cette clé, ou au dernier jour de son mois sans coupure ;
// durée en jours, bornes comprises. Cas de la consigne de Claude Code du 29-12-2026. Lectures écartées :
//  - premier jour au 1er du mois ou au lendemain de la coupure précédente (et non au lendemain du dernier jour arrêté : 29-01, cas 2) ;
//  - durée sans l'une des bornes (19 au lieu de 20, 7 au lieu de 8) ou comptée en mois ;
//  - sans coupure, fin de mois fixe à 30 ou 31, ou février de 28 jours en 2028, de 29 en 2027 ;
//  - clé « 2027-13 » ou année inchangée au passage de décembre à janvier ;
//  - coupure le jour même du lendemain du dernier jour arrêté : un jour, et non zéro ni deux.
test('premierMoisOuvert : clé suivante, du lendemain du dernier jour arrêté à la nouvelle coupure (ou à la fin du mois sans coupure), durée bornes comprises ; février bissextile, passage d’année, un seul jour', () => {
  assert.deepEqual(premierMoisOuvert(JANVIER, 20), { mois: '2027-02', premierJour: '2027-02-01', dernierJour: '2027-02-20', jours: 20 }, 'arrêté 2027-01 au 31-01, coupure 20');
  assert.deepEqual(premierMoisOuvert({ mois: '2027-01', dernierJour: '2027-01-28' }, 5), { mois: '2027-02', premierJour: '2027-01-29', dernierJour: '2027-02-05', jours: 8 }, 'arrêté 2027-01 au 28-01, coupure 5');
  assert.deepEqual(premierMoisOuvert({ mois: '2028-01', dernierJour: '2028-01-20' }, null), { mois: '2028-02', premierJour: '2028-01-21', dernierJour: '2028-02-29', jours: 40 }, 'coupure vide, février 2028 bissextile');
  assert.deepEqual(premierMoisOuvert({ mois: '2027-01', dernierJour: '2027-01-20' }, null), { mois: '2027-02', premierJour: '2027-01-21', dernierJour: '2027-02-28', jours: 39 }, 'coupure vide, février 2027 de 28 jours');
  assert.deepEqual(premierMoisOuvert(JANVIER, null), { mois: '2027-02', premierJour: '2027-02-01', dernierJour: '2027-02-28', jours: 28 }, 'mois civil après un mois civil');
  assert.deepEqual(premierMoisOuvert({ mois: '2027-12', dernierJour: '2027-12-20' }, 10), { mois: '2028-01', premierJour: '2027-12-21', dernierJour: '2028-01-10', jours: 21 }, 'décembre → janvier');
  assert.deepEqual(premierMoisOuvert({ mois: '2027-12', dernierJour: '2027-12-31' }, null), { mois: '2028-01', premierJour: '2028-01-01', dernierJour: '2028-01-31', jours: 31 }, 'décembre civil → janvier civil');
  assert.deepEqual(premierMoisOuvert(JANVIER, 1), { mois: '2027-02', premierJour: '2027-02-01', dernierJour: '2027-02-01', jours: 1 }, 'un seul jour');
});

// Alerte au changement de coupure (alerteChangementCoupure) : sans mois arrêté, le texte sans arrêté, quelle que soit la coupure ;
// avec un mois arrêté, la clé en MM-AAAA, les bornes en JJ-MM-AAAA et la durée, « jour » au singulier pour un seul jour. Lectures
// écartées : dates en AAAA-MM-JJ ; clé en AAAA-MM ; « 1 jours » ; le texte sans arrêté quand un mois est arrêté, ou l'inverse.
test('alerteChangementCoupure : sans arrêté, le texte sans arrêté ; avec un arrêté, premier mois ouvert en MM-AAAA, bornes en JJ-MM-AAAA et durée, « soit 1 jour » au singulier', () => {
  for (const coupure of [20, 1, null]) assert.equal(alerteChangementCoupure(null, coupure), ALERTE_SANS_ARRETE, `sans arrêté, coupure ${coupure}`);
  assert.equal(alerteChangementCoupure(JANVIER, 20), alerteAvecArrete('02-2027', '01-02-2027', '20-02-2027', '20 jours'));
  assert.equal(alerteChangementCoupure({ mois: '2027-01', dernierJour: '2027-01-28' }, 5), alerteAvecArrete('02-2027', '29-01-2027', '05-02-2027', '8 jours'));
  assert.equal(alerteChangementCoupure({ mois: '2028-01', dernierJour: '2028-01-20' }, null), alerteAvecArrete('02-2028', '21-01-2028', '29-02-2028', '40 jours'));
  assert.equal(alerteChangementCoupure({ mois: '2027-12', dernierJour: '2027-12-20' }, 10), alerteAvecArrete('01-2028', '21-12-2027', '10-01-2028', '21 jours'));
  assert.equal(alerteChangementCoupure(JANVIER, 1), alerteAvecArrete('02-2027', '01-02-2027', '01-02-2027', '1 jour'));
});

// Jour de coupure saisi (champ texte du formulaire des réglages) : nombre de 1 à 28, vide pour le mois civil (Q-I-3, « Un seul jour
// pour la société » : jour de 1 à 28, ou vide), indéfini pour une saisie que le serveur refuse (« Le jour de coupure est un jour du
// mois de 1 à 28, ou vide. »). Le formulaire envoie la saisie sans ses espaces de bord, vide → null (PlansCommerciaux.tsx) ; le
// serveur lit « 07 » comme 7 (plans-commerciaux.test.mjs). Lectures écartées : 0 ou 29 admis (bornes) ; les bornes 1 et 28
// refusées ; une saisie d'espaces lue invalide (le formulaire l'envoie vide) ; « abc », « 1,5 », « -1 », « 1e1 » ou « 100 » lus
// comme un nombre (Number(« 1e1 ») vaut 10, parseInt(« 1,5 ») vaut 1) ; « 07 » refusé ou lu autrement que 7.
test('jourCoupureSaisi : vide ou espaces pour le mois civil (null), 1 à 28 lus en nombre, toute autre saisie indéfinie (refusée par le serveur)', () => {
  assert.equal(jourCoupureSaisi(''), null, 'vide');
  assert.equal(jourCoupureSaisi('   '), null, 'espaces seules');
  assert.equal(jourCoupureSaisi('1'), 1);
  assert.equal(jourCoupureSaisi('28'), 28);
  assert.equal(jourCoupureSaisi(' 20 '), 20, 'espaces de bord');
  assert.equal(jourCoupureSaisi('07'), 7, 'zéro de tête, comme le serveur');
  for (const refusee of ['0', '29', '31', 'abc', '1,5', '1.5', '-1', '1e1', '100', '2 0', '00']) {
    assert.equal(jourCoupureSaisi(refusee), undefined, refusee);
  }
});

// Q-I-19 (« une alerte le signale au changement ») et lecture du code (alertesJourCoupure) : vide compris, passer du mois civil à une
// coupure ou l'inverse déplace les bornes des mois. Aucune alerte pour une valeur inchangée, ni pour une saisie invalide, que le
// serveur refuse. Avec un mois arrêté, l'alerte donne le premier mois ouvert selon la coupure SAISIE. Lectures écartées : la saisie
// comparée en texte au réglage (« 07 » contre 7, « 20 » entouré d'espaces contre 20 : alerte à tort) ; l'alerte omise au premier
// réglage (vide vers 20) ou au retrait (20 vers vide), qui changent pourtant les bornes ; une alerte pour « 29 » ou « abc » (le
// serveur refusera) ; l'alerte deux fois ; le premier mois ouvert calculé avec l'ancienne coupure (20 → 15 : 20 jours au lieu de 15).
test('alertesJourCoupure : rien pour la même valeur ni pour une saisie invalide ; l’alerte, une seule fois, de vide vers 20, de 20 vers vide et de 20 vers 15, selon la coupure saisie, avec ou sans mois arrêté', () => {
  for (const dernier of [null, JANVIER]) {
    assert.deepEqual(alertesJourCoupure(20, '20', dernier), [], 'même valeur');
    assert.deepEqual(alertesJourCoupure(20, ' 20 ', dernier), [], 'même valeur, espaces de bord');
    assert.deepEqual(alertesJourCoupure(7, '07', dernier), [], 'même valeur, zéro de tête');
    assert.deepEqual(alertesJourCoupure(null, '', dernier), [], 'vide inchangé');
    assert.deepEqual(alertesJourCoupure(null, '  ', dernier), [], 'vide inchangé, espaces');
    for (const invalide of ['29', '0', 'abc', '1,5']) {
      assert.deepEqual(alertesJourCoupure(20, invalide, dernier), [], `20 → ${invalide}`);
      assert.deepEqual(alertesJourCoupure(null, invalide, dernier), [], `vide → ${invalide}`);
    }
  }
  // Sans mois arrêté : le texte sans arrêté.
  assert.deepEqual(alertesJourCoupure(null, '20', null), [ALERTE_SANS_ARRETE], 'vide → 20');
  assert.deepEqual(alertesJourCoupure(20, '', null), [ALERTE_SANS_ARRETE], '20 → vide');
  assert.deepEqual(alertesJourCoupure(20, '15', null), [ALERTE_SANS_ARRETE], '20 → 15');
  // Janvier 2027 arrêté (mois civil) : février selon la coupure saisie.
  assert.deepEqual(alertesJourCoupure(null, '20', JANVIER), [alerteAvecArrete('02-2027', '01-02-2027', '20-02-2027', '20 jours')], 'vide → 20');
  assert.deepEqual(alertesJourCoupure(20, '', JANVIER), [alerteAvecArrete('02-2027', '01-02-2027', '28-02-2027', '28 jours')], '20 → vide');
  assert.deepEqual(alertesJourCoupure(20, '15', JANVIER), [alerteAvecArrete('02-2027', '01-02-2027', '15-02-2027', '15 jours')], '20 → 15');
  assert.deepEqual(alertesJourCoupure(1, ' 28 ', JANVIER), [alerteAvecArrete('02-2027', '01-02-2027', '28-02-2027', '28 jours')], '1 → 28, espaces de bord');
});

// Alertes du formulaire des réglages : celles du fait générateur (règle 2, cadrage I-1b v2, B3), puis celle du jour de coupure
// (Q-I-19, avec la durée du premier mois ouvert s'il existe un mois arrêté), puis la mention d'accord (M12 du contrôle d'I-1), une
// seule fois, dès qu'une alerte s'affiche. Lectures écartées : la mention au premier réglage du fait générateur seul (aucune alerte
// de la règle 2 : B3, « Au premier réglage, aucune alerte ») ; la mention sans aucun changement ; la mention répétée après chaque
// alerte ; l'alerte de coupure avant celles du fait générateur ; la mention ailleurs qu'en dernier ; le réglage du commercial
// obligatoire, qui ne touche aucun montant, compté comme un changement ; le dernier arrêté ignoré (texte sans arrêté avec un arrêté).
test('alertesReglages : rien sans changement ni au premier réglage du fait générateur seul ; fait générateur puis jour de coupure (avec ou sans mois arrêté), et la mention d’accord une seule fois, en dernier', () => {
  const GENERALE = 'Ce changement vaut à partir du premier mois ouvert ; une affaire n’est comptée qu’une fois.';
  const NATURE = 'La base des commissions change de nature (CA HT à la commande, marge sinon) : revoyez les plans.';
  const reglages = (faitGenerateur: string | null, jourCoupure: number | null, commercialObligatoireDevis = true): ReglagesCommissions => ({ faitGenerateur, jourCoupure, commercialObligatoireDevis });
  for (const dernier of [null, JANVIER]) {
    // Aucun changement.
    assert.deepEqual(alertesReglages(reglages('FIN_TRAVAUX', 20), 'FIN_TRAVAUX', '20', dernier), []);
    assert.deepEqual(alertesReglages(reglages(null, null), null, '', dernier), []);
    assert.deepEqual(alertesReglages(reglages('COMMANDE', 20, false), 'COMMANDE', '20', dernier), [], 'réglage du commercial obligatoire désactivé : sans effet');
    // Premier réglage du fait générateur seul : aucune alerte, donc aucune mention.
    for (const premier of ['COMMANDE', 'FIN_TRAVAUX', 'PAIEMENT_COMPLET']) assert.deepEqual(alertesReglages(reglages(null, null), premier, '', dernier), [], `vide → ${premier}`);
    assert.deepEqual(alertesReglages(reglages(null, 20), 'COMMANDE', '20', dernier), [], 'vide → COMMANDE, coupure inchangée');
    // Fait générateur seul changé : son alerte, puis la mention.
    assert.deepEqual(alertesReglages(reglages('FIN_TRAVAUX', 20), 'PAIEMENT_COMPLET', '20', dernier), [GENERALE, MENTION_ACCORD]);
    // Fait générateur changé, jour de coupure invalide (refusé par le serveur) : pas d'alerte de coupure.
    assert.deepEqual(alertesReglages(reglages('FIN_TRAVAUX', 20), 'COMMANDE', '29', dernier), [GENERALE, NATURE, MENTION_ACCORD]);
  }
  // Sans mois arrêté.
  assert.deepEqual(alertesReglages(reglages('FIN_TRAVAUX', 20), 'FIN_TRAVAUX', '15', null), [ALERTE_SANS_ARRETE, MENTION_ACCORD]);
  assert.deepEqual(alertesReglages(reglages(null, null), 'COMMANDE', '20', null), [ALERTE_SANS_ARRETE, MENTION_ACCORD], 'premier réglage avec une coupure');
  assert.deepEqual(alertesReglages(reglages('COMMANDE', 20), 'FIN_TRAVAUX', '15', null), [GENERALE, NATURE, ALERTE_SANS_ARRETE, MENTION_ACCORD]);
  assert.deepEqual(alertesReglages(reglages('FIN_TRAVAUX', null), 'PAIEMENT_COMPLET', '5', null), [GENERALE, ALERTE_SANS_ARRETE, MENTION_ACCORD]);
  // Janvier 2027 arrêté : l'alerte de coupure donne février selon la coupure saisie.
  const fevrier15 = alerteAvecArrete('02-2027', '01-02-2027', '15-02-2027', '15 jours');
  assert.deepEqual(alertesReglages(reglages('FIN_TRAVAUX', 20), 'FIN_TRAVAUX', '15', JANVIER), [fevrier15, MENTION_ACCORD]);
  assert.deepEqual(alertesReglages(reglages(null, null), 'COMMANDE', '20', JANVIER), [alerteAvecArrete('02-2027', '01-02-2027', '20-02-2027', '20 jours'), MENTION_ACCORD], 'premier réglage avec une coupure');
  assert.deepEqual(alertesReglages(reglages('COMMANDE', 20), 'FIN_TRAVAUX', '15', JANVIER), [GENERALE, NATURE, fevrier15, MENTION_ACCORD]);
});

// Mois de commission lisible (règle 12 du corps de #1080, Q-I-3 ; aide du champ : « Jusqu'à ce jour inclus, le fait générateur compte
// dans le mois ; après, dans le mois suivant. ») : vide, le mois civil ; sinon, du lendemain du jour de coupure du mois précédent au
// jour de coupure du mois. Lectures écartées : « du 21 du mois précédent au 20 du mois » (lendemain calculé, faux pour une coupure au
// 28 après un février de 28 jours, où le mois commence le 1er) ; « du 20 au 19 » (coupure exclue du mois) ; « 1 » sans « er » ; le
// mois civil pour une coupure au 1er ; une coupure au 28 lue comme le mois civil.
test('moisDeCommissionLisible : mois civil sans jour de coupure ; sinon du lendemain du jour de coupure du mois précédent à ce jour du mois (1er, 20, 28)', () => {
  assert.equal(moisDeCommissionLisible(null), 'mois civil, du 1er au dernier jour du mois');
  assert.equal(moisDeCommissionLisible(1), 'du lendemain du 1er du mois précédent au 1er du mois');
  assert.equal(moisDeCommissionLisible(20), 'du lendemain du 20 du mois précédent au 20 du mois');
  assert.equal(moisDeCommissionLisible(28), 'du lendemain du 28 du mois précédent au 28 du mois');
});

// Base, et donc plafonds des barèmes (réponse de Nelson du 27-12-2026 à Q-I-5, « CA à la commande, marge sinon ») : CA HT du mois
// pour un fait générateur « commande », marge du mois pour la fin des travaux et le paiement complet ; fait générateur non réglé :
// les deux cas dits. Commit 68a0f357 : « avoirs partiels déduits » à chaque valeur (réponse à Q-I-18 ; précision recommandée par
// l'avis sur #1118, § 3.4). Lectures écartées : le CA pour la fin des travaux ou le paiement complet ; la marge à la commande ;
// « CA TTC » ; un texte vide ou la seule marge quand le fait générateur n'est pas réglé ; la précision des avoirs omise sur l'une
// des valeurs.
test('baseDesBaremes : CA HT du mois à la commande, marge du mois à la fin des travaux et au paiement complet, les deux cas sans fait générateur, avoirs partiels déduits', () => {
  assert.equal(baseDesBaremes(null), 'marge du mois, ou CA HT du mois si le fait générateur est la commande, avoirs partiels déduits');
  assert.equal(baseDesBaremes('COMMANDE'), 'CA HT du mois, avoirs partiels déduits');
  assert.equal(baseDesBaremes('FIN_TRAVAUX'), 'marge du mois, avoirs partiels déduits');
  assert.equal(baseDesBaremes('PAIEMENT_COMPLET'), 'marge du mois, avoirs partiels déduits');
});

// --- Versions datées : en vigueur, à venir, passée ---

// Q-I-1 C (versions datées) et cadrage v1, point 3 : une version vaut à partir de sa date d'effet, le jour même compris, jusqu'à
// la suivante. Lectures écartées : une version du jour lue « à venir » (comparaison stricte) ; la dernière de la liste, et non la
// plus récente déjà en vigueur (liste non triée) ; une version future retenue.
test('enVigueur : la plus récente dont la date d’effet est passée ou du jour, quel que soit l’ordre de la liste ; aucune avant la première', () => {
  const liste = [{ id: 'mars', dateEffet: '2027-03-01' }, { id: 'janvier', dateEffet: '2027-01-01' }, { id: 'juin', dateEffet: '2027-06-01' }];
  assert.equal(enVigueur(liste, '2027-03-15')?.id, 'mars');
  assert.equal(enVigueur(liste, '2027-03-01')?.id, 'mars', 'le jour même de la date d’effet');
  assert.equal(enVigueur(liste, '2027-02-28')?.id, 'janvier', 'la veille de la suivante');
  assert.equal(enVigueur(liste, '2027-12-31')?.id, 'juin');
  assert.equal(enVigueur(liste, '2026-12-31'), null, 'avant la première');
  assert.equal(enVigueur([], '2027-01-01'), null);
});

// Cadrage v1, point 3 : « versions de chaque plan avec leur date d'effet JJ-MM-AAAA et leur état (en vigueur, à venir, passée) ».
// Lectures écartées : la version du jour « à venir » ; toute version antérieure au jour « passée », la version en vigueur comprise ;
// toute version antérieure « en vigueur ».
test('etatVersion : la version en vigueur, les précédentes passées, les suivantes à venir ; une version du jour est en vigueur', () => {
  const versions = [version('v1', 'p', '2027-01-01'), version('v2', 'p', '2027-03-01'), version('v3', 'p', '2027-06-01')];
  const etats = (jour: string) => versions.map((v) => etatVersion(versions, v, jour));
  assert.deepEqual(etats('2027-03-15'), ['PASSEE', 'EN_VIGUEUR', 'A_VENIR']);
  assert.deepEqual(etats('2027-03-01'), ['PASSEE', 'EN_VIGUEUR', 'A_VENIR'], 'le jour de la date d’effet de v2');
  assert.deepEqual(etats('2027-02-28'), ['EN_VIGUEUR', 'A_VENIR', 'A_VENIR'], 'la veille de v2');
  assert.deepEqual(etats('2026-12-31'), ['A_VENIR', 'A_VENIR', 'A_VENIR'], 'plan dont la première version est à venir');
  assert.deepEqual(etats('2027-06-01'), ['PASSEE', 'PASSEE', 'EN_VIGUEUR']);
  // Liste dans un autre ordre : même état pour chaque version.
  const melangees = [versions[2], versions[0], versions[1]];
  assert.deepEqual(melangees.map((v) => etatVersion(melangees, v, '2027-03-15')), ['A_VENIR', 'PASSEE', 'EN_VIGUEUR']);
});

// Cadrage v2, M3 : la copie est « préremplie avec la version en vigueur, sinon la première à venir » ; cadrage v1, point 3 : la
// nouvelle version est « préremplie ». Lectures écartées : la dernière version (la plus lointaine) ; la première de la liste reçue
// (liste non triée) ; la plus ancienne version passée ; aucune version quand aucune n'est en vigueur ; la liste du plan réordonnée
// sur place (l'écran la relit pour l'affichage).
test('versionDeReference : la version en vigueur, sinon la première à venir, sans réordonner la liste du plan', () => {
  const v1 = version('v1', 'p', '2027-01-01');
  const v2 = version('v2', 'p', '2027-03-01');
  const v3 = version('v3', 'p', '2027-06-01');
  assert.equal(versionDeReference([v3, v1, v2], '2027-04-15')?.id, 'v2', 'en vigueur, et non la dernière ni la première');
  assert.equal(versionDeReference([v3, v1, v2], '2027-01-01')?.id, 'v1', 'en vigueur le jour même');
  const aVenir = [v3, v2];
  assert.equal(versionDeReference(aVenir, '2027-01-15')?.id, 'v2', 'aucune en vigueur : la première à venir, et non la première de la liste');
  assert.deepEqual(aVenir.map((v) => v.id), ['v3', 'v2'], 'liste du plan inchangée');
  assert.equal(versionDeReference([], '2027-01-15'), null);
});

// --- Contenu lisible : taux, montants et barèmes au format français ---

// Cadrage v1, point 3 : « contenu lisible (barèmes en tranches, objectifs et primes au format français) ». Taux en pour cent,
// deux décimales au plus (le serveur les borne à deux décimales), sans zéro inutile, espace ordinaire avant « % » (fmtPourcentage,
// #499). Lectures écartées : « 12.5 % » ou « 12.5% » (point décimal) ; « 12,50 % » (zéros) ; « 7,3 % » (une décimale) ; « 0,05 »
// (taux lu en fraction) ; une saisie à la virgule lue NaN ; un taux absent lu « 0 % ».
test('tauxLisible : pour cent au format français, deux décimales au plus, « — » pour un taux absent ou illisible', () => {
  assert.equal(tauxLisible(5), '5 %');
  assert.equal(tauxLisible(12.5), '12,5 %');
  assert.equal(tauxLisible(7.25), '7,25 %');
  assert.equal(tauxLisible(0), '0 %');
  assert.equal(tauxLisible(100), '100 %');
  assert.equal(tauxLisible('12,5'), '12,5 %', 'saisie à la virgule');
  assert.equal(tauxLisible('7.25'), '7,25 %', 'saisie au point');
  for (const absent of [null, undefined, '', 'abc']) assert.equal(tauxLisible(absent), '—', String(absent));
});

// Cadrage v1, points 3 et 8 : objectifs et primes « au format français », au centime (« 10 000,00 € » de l'exemple du point 8) :
// fmtMontantDocument (espace fine insécable U+202F des milliers, deux décimales, espace ordinaire avant « € »). Valeurs choisies
// pour que chaque autre lecture donne un autre texte. 1 250,5 € écarte : « 1 251 € » (euro près, fmtEuro) ; « 1 250,5 € » (sans
// décimales imposées) ; « 1 250,50 € » avec une espace insécable U+00A0 avant « € » (fmtEuroCentime) ; « 1250,50 € » (sans
// séparateur) ; « 1,250.50 € » (en-US). 0 écarte « — » et « 0 € ». « 1 250,50 » saisi avec ses espaces écarte NaN.
test('montantLisible : au centime, format français des documents (U+202F des milliers, espace ordinaire avant « € ») ; « — » pour un montant absent', () => {
  assert.equal(montantLisible(1250.5), `1${F}250,50 €`);
  assert.equal(montantLisible(10000), `10${F}000,00 €`);
  assert.equal(montantLisible(1234567.89), `1${F}234${F}567,89 €`);
  assert.equal(montantLisible(0), '0,00 €');
  assert.equal(montantLisible('1250,50'), `1${F}250,50 €`, 'saisie à la virgule');
  assert.equal(montantLisible(`1${F}250,50`), `1${F}250,50 €`, 'texte déjà mis en forme');
  assert.equal(montantLisible('1 250.5'), `1${F}250,50 €`, 'espace ordinaire et point');
  for (const absent of [null, undefined, '', 'douze']) assert.equal(montantLisible(absent), '—', String(absent));
  // Aucune espace insécable U+00A0 (fmtEuroCentime) ; une seule espace, ordinaire, avant « € ».
  assert.ok(!montantLisible(1250.5).includes('\u00a0'));
  assert.ok(montantLisible(1250.5).endsWith(',50 €'));
});

// Cadrage v1, point 8 (journal, #1082) : barèmes lus « jusqu'à 10 000,00 € : 5 % ; au-delà : 8 % » ; la même lecture sert aux
// écrans (point 3, « barèmes en tranches »). Exemple du cadrage recopié mot pour mot (apostrophe typographique de l'écran), puis le
// même avec une tranche intermédiaire, lue « de … à … ». Lectures écartées : « au-delà de 10 000,00 € : 8 % » (borne répétée sur la
// dernière tranche, absente de l'exemple du cadrage) ; « sans plafond : 8 % » pour la dernière tranche d'un barème à plusieurs
// tranches ; le JSON brut ; « 10000 » sans format ; « dès 10 000 € » (étiquettes de l'éditeur, à l'euro près).
test('baremeLisible : l’exemple du cadrage mot pour mot, « jusqu’à 10 000,00 € : 5 % ; au-delà : 8 % », et une tranche intermédiaire « de … à … »', () => {
  assert.equal(baremeLisible([{ plafond: 10000, taux: 5 }, { plafond: null, taux: 8 }]), `jusqu’à 10${F}000,00 € : 5 % ; au-delà : 8 %`);
  assert.equal(
    baremeLisible([{ plafond: 10000, taux: 5 }, { plafond: 20000, taux: 6 }, { plafond: null, taux: 8 }]),
    `jusqu’à 10${F}000,00 € : 5 % ; de 10${F}000,00 € à 20${F}000,00 € : 6 % ; au-delà : 8 %`,
  );
});

// Même lecture, hors de la dernière tranche sans plafond (point de l'exemple du cadrage, testé ci-dessus) : bornes au centime au
// format français, taux à deux décimales au plus, tranches séparées par « ; », valeurs reçues en nombres ou en textes saisis.
// Lectures écartées : un plafond « 1500,50 » lu NaN ou « 150050 » ; une borne basse prise à 0 (et non au plafond précédent) ; les
// tranches triées ou réordonnées (le serveur les rend déjà croissantes) ; « aucune tranche » rendu vide ou « [] » ; une tranche
// unique sans plafond lue « au-delà de 0,00 € ».
test('baremeLisible : bornes au centime au format français, taux lisibles, une seule tranche « sans plafond », « aucune tranche » pour un barème vide', () => {
  assert.equal(
    baremeLisible([{ plafond: 1500.5, taux: 12.5 }, { plafond: 20000, taux: 7.25 }]),
    `jusqu’à 1${F}500,50 € : 12,5 % ; de 1${F}500,50 € à 20${F}000,00 € : 7,25 %`,
  );
  assert.equal(baremeLisible([{ plafond: '1500,50', taux: '12,5' }, { plafond: '20000', taux: '7,25' }]), `jusqu’à 1${F}500,50 € : 12,5 % ; de 1${F}500,50 € à 20${F}000,00 € : 7,25 %`, 'saisies à la virgule');
  assert.equal(baremeLisible([{ plafond: null, taux: 4 }]), 'sans plafond : 4 %');
  assert.equal(baremeLisible([{ plafond: '', taux: 4 }]), 'sans plafond : 4 %', 'plafond vide de l’éditeur');
  assert.equal(baremeLisible([]), 'aucune tranche');
  assert.equal(baremeLisible(null), 'aucune tranche');
  assert.equal(baremeLisible({ plafond: 1, taux: 2 }), 'aucune tranche', 'valeur qui n’est pas une liste');
  assert.ok(!baremeLisible([{ plafond: 1500.5, taux: 12.5 }]).includes('\''), 'apostrophe typographique');
});

// --- « Mon plan » : versions à venir qui vaudront pour le commercial ---

// Cadrage v1, point 5 : « les versions postérieures à un retrait déjà prévu ne sont pas montrées (#1082) » ; cadrage v2, B1 :
// « Pour une attribution à venir dont la version est déjà en vigueur, seuls le nom du plan et la date sont montrés » ;
// Q-I-1 C (« un plan se modifie à partir d'une date, par versions successives ») : une version vaut jusqu'à la suivante. Le serveur (GET /api/plans-commerciaux/
// mon-plan) rend toutes les versions à venir des plans des attributions en vigueur et à venir, rangées par date ; l'écran ne
// garde que celles qui vaudront pour le commercial.
// Jour 10-01-2027 ; plan A en vigueur depuis le 01-01-2027 ; plan B à partir du 01-03-2027 ; « Sans plan » à partir du 01-06-2027.
//  - A 01-02 : montrée (pendant A) ;
//  - B 10-02 : cachée (remplacée par B 15-02 avant le début de B : elle ne vaudra jamais pour lui) ;
//  - B 15-02 : montrée (à venir aujourd'hui, en vigueur au début de B, le 01-03) ;
//  - A 01-04 : cachée (A est remplacé par B le 01-03) ;
//  - B 01-05 : montrée (pendant B) ;
//  - B 01-06 : cachée (le jour même du retrait : elle relève de la période suivante, sans plan) ;
//  - B 01-07 : cachée (postérieure au retrait, #1082) ;
//  - D 01-02 : cachée (plan d'aucune de ses attributions).
// Lectures écartées : toutes les versions rendues (huit) ; celles des seules dates comprises dans une période (B 15-02 perdue) ;
// sans borne de fin (A 01-04, B 01-06 et B 01-07 montrées) ; la version déjà remplacée avant le début (B 10-02 montrée).
test('versionsAVenirUtiles : celles du plan en vigueur jusqu’au prochain changement, celles d’un plan à venir pendant son attribution (la version en vigueur à son début comprise), aucune après un retrait prévu', () => {
  const donnees: MonPlan = {
    jour: '2027-01-10',
    attribution: { dateEffet: '2027-01-01', plan: plan('A') },
    version: version('A-0101', 'A', '2027-01-01'),
    attributionsAVenir: [{ dateEffet: '2027-03-01', plan: plan('B') }, { dateEffet: '2027-06-01', plan: null }],
    versionsAVenir: [
      version('A-0201', 'A', '2027-02-01'), version('D-0201', 'D', '2027-02-01'), version('B-0210', 'B', '2027-02-10'), version('B-0215', 'B', '2027-02-15'),
      version('A-0401', 'A', '2027-04-01'), version('B-0501', 'B', '2027-05-01'), version('B-0601', 'B', '2027-06-01'), version('B-0701', 'B', '2027-07-01'),
    ],
  };
  assert.deepEqual(versionsAVenirUtiles(donnees).map((v) => v.id), ['A-0201', 'B-0215', 'B-0501']);
});

// Même plan repris après une période sans plan : A en vigueur depuis le 01-01, « Sans plan » le 01-03, A de nouveau le 01-05.
//  - A 01-02 : montrée (première période) ;
//  - A 15-03 : cachée (pendant la période sans plan, et remplacée par A 01-04 avant la reprise) ;
//  - A 01-04 : montrée (en vigueur à la reprise du 01-05) ;
//  - A 01-06 : montrée (pendant la seconde période, sans fin).
// Lectures écartées : A 15-03 montrée (période sans plan ignorée) ; A 01-04 cachée (version en vigueur à la reprise perdue).
test('versionsAVenirUtiles : un plan repris après une période sans plan montre la version en vigueur à la reprise, jamais une version de la période sans plan', () => {
  const donnees: MonPlan = {
    jour: '2027-01-10',
    attribution: { dateEffet: '2027-01-01', plan: plan('A') },
    version: version('A-0101', 'A', '2027-01-01'),
    attributionsAVenir: [{ dateEffet: '2027-03-01', plan: null }, { dateEffet: '2027-05-01', plan: plan('A') }],
    versionsAVenir: [version('A-0201', 'A', '2027-02-01'), version('A-0315', 'A', '2027-03-15'), version('A-0401', 'A', '2027-04-01'), version('A-0601', 'A', '2027-06-01')],
  };
  assert.deepEqual(versionsAVenirUtiles(donnees).map((v) => v.id), ['A-0201', 'A-0401', 'A-0601']);
});

// Sans plan aujourd'hui (jamais attribué), plan C à partir du 01-03-2027. Le plan C a une version à venir le 15-01 et une autre
// qui prend effet le 01-03, le jour même du début de l'attribution : c'est elle qui vaut au 01-03, et la version du 15-01 ne vaudra
// jamais pour lui (une version vaut jusqu'à la suivante, Q-I-1 C ; enVigueur retient, au 01-03, la version du 01-03). Lecture
// écartée : la version du 15-01 montrée comme « la plus récente avant le début », alors qu'une version prend effet le jour même du
// début. Même règle que le premier cas (B 10-02 cachée), à la borne.
test('versionsAVenirUtiles : une version qui prend effet le jour même du début d’une attribution à venir remplace la précédente, qui n’est pas montrée', () => {
  const donnees: MonPlan = {
    jour: '2027-01-10',
    attribution: null,
    version: null,
    attributionsAVenir: [{ dateEffet: '2027-03-01', plan: plan('C') }],
    versionsAVenir: [version('C-0115', 'C', '2027-01-15'), version('C-0301', 'C', '2027-03-01'), version('C-0401', 'C', '2027-04-01')],
  };
  assert.deepEqual(versionsAVenirUtiles(donnees).map((v) => v.id), ['C-0301', 'C-0401']);
});

// Sans plan aujourd'hui (retrait en vigueur), aucune attribution à venir : aucune version, même si le serveur en rendait.
test('versionsAVenirUtiles : sans plan et sans attribution à venir, aucune version à venir n’est montrée', () => {
  const donnees: MonPlan = {
    jour: '2027-01-10',
    attribution: { dateEffet: '2027-01-05', plan: null },
    version: null,
    attributionsAVenir: [],
    versionsAVenir: [version('A-0201', 'A', '2027-02-01')],
  };
  assert.deepEqual(versionsAVenirUtiles(donnees), []);
});

// --- Sous-lot I-4a : commissions sur contrats récurrents d'une version (cadrage d'I-4, version 2, #1080, commentaire
// 8185095911, règle 1 ; réponse de Nelson du 27-12-2026 à Q-I-7, « Dans le plan, hors maintenance ») ---

// Textes T16, T17 et T18 de l'avis de l'expert-comptable sur le cadrage d'I-4 (#1080, commentaire 8185077143, § 5), repris mot
// pour mot (R-I4-6 du cadrage) : recopiés ici en littéraux, et non relus depuis le code. Lecture écartée : un texte reformulé,
// une apostrophe droite, une espace manquante avant « % ».
// Depuis l'avis de l'expert-comptable sur #1134 (R-1134-1, option b) : T16 bis et T17 bis, qui écrivent l'arrondi au centime du
// calcul dans le plan, remplacent T16 et T17. Écarte : texte du cadrage sans l'arrondi.
test('textes T16 bis, T17 bis et T18 de l’avis de l’expert-comptable, mot pour mot', () => {
  assert.equal(TEXTE_RECURRENT_DEVELOPPE, 'En développé : un pourcentage des paiements prévus sur l’engagement, calculés ainsi : prix de la période de chaque ligne en vigueur au début du contrat, tel que le contrat l’affiche (remise ou prix saisi compris), multiplié par le nombre de périodes de l’engagement, fraction comprise, et arrondi au centime ; location financée : loyer HT multiplié par le nombre de loyers, arrondi de même. L’augmentation annuelle et les lignes qui commencent après le début n’y entrent pas. Ce total peut différer de la somme des factures, qui coupent la première et la dernière période au prorata. Aucune commission sans engagement ni à la reconduction.');
  assert.equal(TEXTE_RECURRENT_PRISE_COMMANDE, 'À la prise de commande : un nombre de mois du montant mensuel, soit le prix de la période des mêmes lignes, remise déduite, divisé par ses mois et arrondi au centime (location financée : loyer HT divisé par ses mois, arrondi de même). 1,5 mois vaut 150 % du montant mensuel. Possible sans engagement ; aucune commission à la reconduction.');
  assert.equal(TEXTE_RECURRENT_COMMUN, 'La commission d’un contrat est due à sa signature, pour son montant entier, dans le mois de commission de cette date, quel que soit le fait générateur réglé pour les affaires. Elle s’ajoute au montant dû du mois, hors barème et hors objectifs. Une résiliation, avant ou après l’arrêté, ne la change pas : rien n’est repris. Ce réglage doit figurer dans le plan écrit remis au commercial.');
});

// Les trois modes, dans l'ordre, sont ceux du serveur (plansCommerciaux/metier.ts, relu en texte) : un mode ajouté d'un seul côté
// serait refusé par le serveur ou absent de l'écran. Deux types de contrat (Q-I-7 : abonnements, location de matériel en propre
// comprise, et locations financées ; jamais la maintenance).
test('modes et types des commissions sur contrats : trois modes, ceux du serveur, sous leurs libellés français ; deux types, jamais la maintenance', () => {
  assert.deepEqual([...MODES_RECURRENTS], ['AUCUNE', 'DEVELOPPE', 'PRISE_COMMANDE']);
  const serveur = readFileSync(new URL('../../server/src/domaines/plansCommerciaux/metier.ts', import.meta.url), 'utf8');
  const liste = /export const MODES_RECURRENTS = \[([^\]]*)\]/.exec(serveur);
  assert.ok(liste, 'MODES_RECURRENTS du serveur introuvable');
  assert.deepEqual(liste[1].split(',').map((m) => m.trim().replace(/^'|'$/g, '')).filter(Boolean), [...MODES_RECURRENTS]);
  assert.deepEqual(LIBELLES_MODE_RECURRENT, { AUCUNE: 'Aucune', DEVELOPPE: 'En développé', PRISE_COMMANDE: 'À la prise de commande' });
  assert.deepEqual(TYPES_RECURRENTS.map(([type, libelle]) => [type, libelle]), [
    ['recurrentAbonnement', 'Abonnements (location de matériel en propre comprise)'],
    ['recurrentLocation', 'Locations financées'],
  ]);
  assert.ok(TYPES_RECURRENTS.every(([, libelle]) => !/maintenance/i.test(libelle)));
});

// Règle 1 du cadrage : « 150 % = 1,5 mois à l'écran ». Lectures écartées : point décimal (« 12.5 % ») ; nombre de mois arrondi au
// centième (« 0,33 mois » pour 33,33 %, alors que 33,33 % vaut exactement 0,3333 mois) ; pourcentage pris pour des mois (« 150 mois »)
// ou mois pris pour des pourcentages (« 1,5 % ») ; séparateur des milliers absent (1 234,56 %) ; valeur affichée sous « Aucune ».
test('reglageRecurrentLisible : « Aucune » sans mode ou sans valeur ; en développé, le taux des paiements prévus ; à la prise de commande, le pourcentage et son nombre de mois exact (150 % = 1,5 mois)', () => {
  assert.equal(reglageRecurrentLisible('DEVELOPPE', 5), 'En développé : 5 % des paiements prévus');
  assert.equal(reglageRecurrentLisible('DEVELOPPE', 12.5), 'En développé : 12,5 % des paiements prévus');
  assert.equal(reglageRecurrentLisible('DEVELOPPE', 0.01), 'En développé : 0,01 % des paiements prévus');
  assert.equal(reglageRecurrentLisible('DEVELOPPE', 100), 'En développé : 100 % des paiements prévus');
  assert.equal(reglageRecurrentLisible('PRISE_COMMANDE', 150), 'À la prise de commande : 150 % du montant mensuel (1,5 mois)');
  assert.equal(reglageRecurrentLisible('PRISE_COMMANDE', 100), 'À la prise de commande : 100 % du montant mensuel (1 mois)');
  assert.equal(reglageRecurrentLisible('PRISE_COMMANDE', 33.33), 'À la prise de commande : 33,33 % du montant mensuel (0,3333 mois)');
  assert.equal(reglageRecurrentLisible('PRISE_COMMANDE', 1234.56), `À la prise de commande : 1${F}234,56 % du montant mensuel (12,3456 mois)`);
  assert.equal(reglageRecurrentLisible('PRISE_COMMANDE', 99999.99), `À la prise de commande : 99${F}999,99 % du montant mensuel (999,9999 mois)`);
  for (const [mode, valeur] of [['AUCUNE', null], [undefined, undefined], ['AUCUNE', 5], [undefined, 12.5]] as const) {
    assert.equal(reglageRecurrentLisible(mode, valeur), 'Aucune', `${mode} ${valeur}`);
  }
});

// Rendu statique du réglage dans le formulaire d'une version (ReglagesRecurrentsVersion.tsx, rendu par React.createElement : React
// exposé en global pour ce seul rendu, comme commissions.test.ts). Le champ de valeur n'apparaît que sous un mode, avec le libellé et
// le texte de ce mode ; T18 est toujours affiché ; la valeur s'affiche à la virgule.
(globalThis as { React?: typeof React }).React = React;
const texteRendu = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
test('formulaire d’une version : réglage « Commissions sur contrats » pour les deux types, T18 affiché, champ de valeur et texte (T16 ou T17) du seul mode choisi, valeur à la virgule', () => {
  // Sous-lot I-4b-1 : la case de la rétractation est rendue avec les réglages (test suivant) ; elle n'est pas un champ de valeur.
  const rendu = (saisie: SaisieRecurrente) => renderToStaticMarkup(React.createElement(ReglagesRecurrentsVersion, { saisie, onChange: () => {}, retractation: false, onRetractation: () => {} }));
  const aucune = rendu({ recurrentAbonnement: { mode: 'AUCUNE', valeur: '' }, recurrentLocation: { mode: 'AUCUNE', valeur: '' } });
  const texteAucune = texteRendu(aucune);
  assert.match(aucune, /<legend[^>]*>Commissions sur contrats<\/legend>/);
  assert.ok(texteAucune.includes(TEXTE_RECURRENT_COMMUN), 'T18');
  assert.ok(texteAucune.includes('Abonnements (location de matériel en propre comprise)') && texteAucune.includes('Locations financées'));
  assert.equal((aucune.match(/<select/g) ?? []).length, 2, 'un mode par type');
  assert.equal((aucune.match(/<option/g) ?? []).length, 6, 'trois modes par type');
  assert.ok(!/<input(?![^>]*type="checkbox")/.test(aucune), 'aucun champ de valeur sous « Aucune » (seule la case de la rétractation)');
  assert.ok(!texteAucune.includes(TEXTE_RECURRENT_DEVELOPPE) && !texteAucune.includes(TEXTE_RECURRENT_PRISE_COMMANDE));

  const choisis = rendu({ recurrentAbonnement: { mode: 'DEVELOPPE', valeur: 12.5 }, recurrentLocation: { mode: 'PRISE_COMMANDE', valeur: '150' } });
  const texteChoisis = texteRendu(choisis);
  assert.ok(texteChoisis.includes('Taux des paiements prévus (%)') && texteChoisis.includes(TEXTE_RECURRENT_DEVELOPPE), 'en développé : libellé et T16');
  assert.ok(texteChoisis.includes('Pourcentage du montant mensuel (%)') && texteChoisis.includes(TEXTE_RECURRENT_PRISE_COMMANDE), 'à la prise de commande : libellé et T17');
  assert.match(choisis, /id="plan-recurrentAbonnement-valeur"[^>]*value="12,5"|value="12,5"[^>]*id="plan-recurrentAbonnement-valeur"/, 'valeur à la virgule');
  assert.match(choisis, /id="plan-recurrentLocation-valeur"[^>]*value="150"|value="150"[^>]*id="plan-recurrentLocation-valeur"/);

  const seul = texteRendu(rendu({ recurrentAbonnement: { mode: 'AUCUNE', valeur: '' }, recurrentLocation: { mode: 'DEVELOPPE', valeur: '3' } }));
  assert.equal(seul.split('Taux des paiements prévus (%)').length - 1, 1, 'un seul champ de valeur');
  assert.ok(!seul.includes('Pourcentage du montant mensuel (%)'));
});

// FormulaireVersionPlan.tsx : la saisie part de la version de référence (cadrage I-1b, M3), réglages des contrats compris ; sans
// référence, « Aucune ». Lecture écartée : une nouvelle version qui repartirait de « Aucune » et effacerait en silence le réglage.
test('formulaire d’une version : réglages des contrats repris de la version de référence, « Aucune » sans référence', () => {
  const formulaire = (reference: VersionPlan | null) => renderToStaticMarkup(React.createElement(FormulaireVersionPlan, {
    titre: 'TEST', avecNom: false, reference, jour: '2027-01-15', envoyer: async () => null, annuler: () => {},
  }));
  const reference: VersionPlan = { ...version('v1', 'p1', '2027-01-01'), recurrentAbonnementMode: 'DEVELOPPE', recurrentAbonnementValeur: 7.25, recurrentLocationMode: 'PRISE_COMMANDE', recurrentLocationValeur: 150 };
  const repris = formulaire(reference);
  assert.match(repris, /id="plan-recurrentAbonnement-valeur"[^>]*value="7,25"|value="7,25"[^>]*id="plan-recurrentAbonnement-valeur"/);
  assert.match(repris, /id="plan-recurrentLocation-valeur"[^>]*value="150"|value="150"[^>]*id="plan-recurrentLocation-valeur"/);
  assert.match(repris, /<option value="DEVELOPPE" selected="">En développé<\/option>/);
  assert.match(repris, /<option value="PRISE_COMMANDE" selected="">À la prise de commande<\/option>/);
  const vierge = formulaire(null);
  assert.ok(!/id="plan-recurrent(Abonnement|Location)-valeur"/.test(vierge), 'aucun champ de valeur sans référence');
  assert.equal((vierge.match(/<option value="AUCUNE" selected="">Aucune<\/option>/g) ?? []).length, 2);
});

// Sous-lot I-4b-1 : case « la rétractation du client annule la commission » d'une version (réponse de Nelson du 30-12-2026 à la
// carte C-5, « Selon une case du plan », #1080, commentaire 8213041674 ; règle 10 du cadrage d'I-4, version 2 : « une case du plan,
// décochée par défaut »). Libellé de la carte, aide de l'avis de l'expert-comptable sur #1134 (R-1134-2), case
// rendue dans le cadre « Commissions sur contrats », cochée selon la saisie ; la nouvelle version la reprend de la version de
// référence, décochée sans référence ou pour une version d'avant I-4b-1 (clé absente). Lectures écartées : une case cochée par
// défaut ; une nouvelle version qui la décocherait en silence ; une case hors du cadre des réglages des contrats.
test('version d’un plan : case de la rétractation, libellé et aide exacts, dans le cadre des commissions sur contrats, cochée selon la saisie, reprise de la version de référence, décochée par défaut', () => {
  assert.equal(LIBELLE_RETRACTATION, 'La rétractation du client annule la commission');
  // Aide de l'avis de l'expert-comptable sur #1134 (R-1134-2) : plan écrit remis au commercial et accepté par lui.
  assert.equal(AIDE_RETRACTATION, 'À cocher seulement si le plan écrit, remis au commercial et accepté par lui, le prévoit. Décochée, une rétractation vaut résiliation : la commission du contrat reste due.');
  for (const texte of [LIBELLE_RETRACTATION, AIDE_RETRACTATION]) assert.ok(!texte.includes('\''), texte);
  assert.deepEqual([retractationLisible(true), retractationLisible(false), retractationLisible(undefined)], ['oui', 'non', 'non']);
  const saisie: SaisieRecurrente = { recurrentAbonnement: { mode: 'DEVELOPPE', valeur: '5' }, recurrentLocation: { mode: 'AUCUNE', valeur: '' } };
  const rendu = (retractation: boolean) => renderToStaticMarkup(React.createElement(ReglagesRecurrentsVersion, { saisie, onChange: () => {}, retractation, onRetractation: () => {} }));
  for (const coche of [false, true]) {
    const html = rendu(coche);
    const cadre = html.slice(html.indexOf('<fieldset'), html.indexOf('</fieldset>'));
    const cases = cadre.match(/<input[^>]*type="checkbox"[^>]*>/g) ?? [];
    assert.equal(cases.length, 1, `une seule case dans le cadre : ${cadre}`);
    assert.match(cases[0], /id="plan-retractation"/);
    assert.equal(/checked=""/.test(cases[0]), coche, `case ${coche ? 'cochée' : 'décochée'} : ${cases[0]}`);
    assert.match(cadre, new RegExp(`<label[^>]*for="plan-retractation"[^>]*>(?:(?!</label>).)*${LIBELLE_RETRACTATION}`), 'libellé lié à la case');
    assert.ok(texteRendu(cadre).includes(AIDE_RETRACTATION), 'aide sous la case');
  }
  const formulaire = (reference: VersionPlan | null) => renderToStaticMarkup(React.createElement(FormulaireVersionPlan, {
    titre: 'TEST', avecNom: false, reference, jour: '2027-01-15', envoyer: async () => null, annuler: () => {},
  }));
  const caseDe = (html: string) => (html.match(/<input[^>]*id="plan-retractation"[^>]*>/) ?? [''])[0];
  assert.match(caseDe(formulaire({ ...version('v1', 'p1', '2027-01-01'), retractationAnnuleCommission: true })), /checked=""/, 'reprise cochée');
  assert.doesNotMatch(caseDe(formulaire({ ...version('v1', 'p1', '2027-01-01'), retractationAnnuleCommission: false })), /checked=""/, 'reprise décochée');
  assert.doesNotMatch(caseDe(formulaire(version('v1', 'p1', '2027-01-01'))), /checked=""/, 'version d’avant I-4b-1 : décochée');
  assert.doesNotMatch(caseDe(formulaire(null)), /checked=""/, 'sans référence : décochée');
  assert.notEqual(caseDe(formulaire(null)), '', 'la case est rendue');
});
