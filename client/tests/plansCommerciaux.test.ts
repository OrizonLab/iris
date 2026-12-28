import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  AIDE_DATE_EFFET, CHAMPS_MONTANTS_VERSION, LIBELLES_ETAT_VERSION, MENTION_ATTRIBUTION, MENTION_VERSION, TEXTE_SANS_CALCUL, alertesFaitGenerateur,
  baremeLisible, enVigueur, etatVersion, lendemain, montantLisible, tauxLisible, versionDeReference, versionsAVenirUtiles, type MonPlan, type VersionPlan,
} from '../src/lib/plansCommerciaux.ts';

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
// Cadrage v2, M8 (avis de l'expert-comptable, § 5.3) : aide sur la date d'effet, remplacée au sous-lot I-2a-1 par le texte de la
// réserve A de l'avis de l'expert-comptable du 27-12-2026 (cadrage d'I-2a, version 1, #1080 commentaire 8133709552, règle 1 :
// « Une date au premier jour d'un mois de commission (le lendemain du jour de coupure, ou le 1er du mois sans jour de coupure)
// évite de changer les objectifs et les primes d'un mois déjà commencé. », apostrophes typographiques à l'écran). Lecture écartée :
// le texte d'I-1b, « … évite deux versions dans un même mois. ».
test('textes des plans commerciaux : texte transitoire sans calcul, mentions de la règle 14 (attribution et version) et aide de la date d’effet, mot pour mot du cadrage v2', () => {
  assert.equal(TEXTE_SANS_CALCUL, 'Aucune commission calculée pour l’instant : le calcul selon les plans commerciaux n’est pas encore disponible.');
  assert.equal(MENTION_ATTRIBUTION, 'Attribuer un plan ne remplace pas l’accord écrit du salarié sur sa rémunération.');
  assert.equal(MENTION_VERSION, 'Une nouvelle version change la rémunération des commerciaux qui ont ce plan : elle ne remplace pas leur accord écrit.');
  assert.equal(AIDE_DATE_EFFET, 'Une date au premier jour d’un mois de commission (le lendemain du jour de coupure, ou le 1er du mois sans jour de coupure) évite de changer les objectifs et les primes d’un mois déjà commencé.');
  for (const texte of [TEXTE_SANS_CALCUL, MENTION_ATTRIBUTION, MENTION_VERSION, AIDE_DATE_EFFET]) {
    assert.ok(!texte.includes('\''), `${texte} : apostrophe typographique`);
    assert.ok(!/aucun plan commercial attribué/i.test(texte), `${texte} : plus « aucun plan commercial attribué »`);
  }
  // Libellés des états d'une version (cadrage v1, point 3 : « en vigueur, à venir, passée »).
  assert.deepEqual(LIBELLES_ETAT_VERSION, { EN_VIGUEUR: 'En vigueur', A_VENIR: 'À venir', PASSEE: 'Passée' });
  // Objectifs et primes d'une version, dans l'ordre des règles générales qu'ils reprennent (Q-I-1 : « Règles actuelles »).
  assert.deepEqual(CHAMPS_MONTANTS_VERSION.map(([cle]) => cle), ['objectifCaMensuel', 'primeObjectifCa', 'objectifMargeMensuel', 'primeObjectifMarge', 'primeSuiviAdministratif']);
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
