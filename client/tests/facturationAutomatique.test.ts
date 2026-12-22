// Lot (k), sous-lot K-2b (PR #984) : écrans de la facturation automatique des contrats récurrents, règles d'affichage du client
// (client/src/lib/facturationAutomatique.ts). Cadrage : corps de la PR #984 (« Périmètre », choix C1 à C5, à confirmer).
// Réponses de Nelson du 22-12-2026 aux cartes du cadrage de K-2 (#980), mot pour mot : « Préparer et émettre » (07:06:41 UTC),
// « Le jour de la date prévue » (07:06:48), « La date du jour de l'émission » (07:07:01), « Tous les contrats récurrents »
// (07:07:06), « Les lister, à facturer à la main » (07:07:11). Choix appliqués : C3 (une période « Complément à facturer »
// n'affiche pas de montant, son total HT étant celui de toute la période : N1 de l'audit des montants de #981) ; C4 (les textes
// disent « transmettre », « par le canal exigé pour ce client », et jamais « envoyer par courriel » : R-981-5 de l'avis de
// l'expert-comptable sur #981) ; suite d'une période due sans facture d'après `repriseAutomatique` du serveur (N4 du contrôle
// avant fusion de #981).
//
// Ce fichier doit être inscrit au script `test:unit` de client/package.json, sans quoi il n'est pas lancé (demande faite à Claude
// Code : le rédacteur des tests ne modifie pas package.json). `test:unit` tourne sous TZ=Pacific/Gambier (UTC−9) : une date lue
// au fuseau du processus, et non telle qu'écrite, y reculerait d'un jour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fmtEuroCentime, fmtMontantDocument } from '../src/lib/formats.ts';
import {
  MESSAGE_LECTURE_IMPOSSIBLE, NOTE_TRANSMISSION, TEXTE_ACTIVATION, TITRE_PERIODES_REFUSEES, TITRE_PERIODES_REFUSEES_DESACTIVEE, bilanFacturation, etatActivation,
  libelleDeclenchement, montantPeriode, noteJourNonOuvre, periodeDe, refuseeAuDernierPassage, suitePeriode, titrePeriodesRefusees, type PeriodeRefusee,
} from '../src/lib/facturationAutomatique.ts';
import { JOURS_FERIES, JOURS_SEMAINE, libelleJoursFeries, libelleJoursOuvres } from '../src/lib/calendrier.ts';
import { CANAUX_TRANSMISSION, LIBELLES_CANAL_TRANSMISSION } from '../src/lib/transmissionFacture.ts';

const NNBSP = '\u202f'; // espace fine insécable d'Intl, séparateur des milliers en fr-FR
const NBSP = '\u00a0'; // espace insécable, avant « € » au centime en devise

// --- Sources du serveur ---
const racineServeur = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server');
const SERVEUR = readFileSync(path.join(racineServeur, 'src/domaines/contratsRecurrents/facturationAutomatique.ts'), 'utf8');
// Composant de l'écran : ses textes écrits en ligne (en-tête, note du minuteur), relus pour R-984-1.
const COMPOSANT = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src/components/FacturationAutomatique.tsx'), 'utf8');

// Suites d'une période due sans facture, mot pour mot. « au prochain jour ouvré » et « chaque jour ouvré » : N-986-8 de l'avis
// de l'expert-comptable sur #986 (le passage d'un jour non ouvré ne facture rien) ; textes d'avant l'avis écartés : « au
// prochain passage », « à chaque passage ».
const PAR_IRIS = 'Facturée par Iris au prochain jour ouvré';
const A_LA_MAIN = 'À facturer à la main';
const REFUSEE = 'Refusée au dernier passage : corrigez la cause ; Iris la reprend chaque jour ouvré';

// Bilan d'un passage (« Dernier passage : … : bilan. » et « Facturation terminée : bilan. ») : factures émises et périodes
// refusées, accordés au nombre comme le bilan de la génération des visites (pluriel au-delà de 1, « 0 facture émise »). Le
// nombre de périodes refusées est celui de la liste du passage. Lectures écartées : le pluriel sur 0 ou 1 ; un compteur de
// refus lu ailleurs que dans la liste.
test('le bilan d’un passage de la facturation automatique s’accorde au nombre de factures émises et de périodes refusées', () => {
  const refus = (n: number) => Array.from({ length: n }, (_, i) => ({ contratId: `c${i}`, libelle: `Contrat ${i}`, client: 'Client', periodeDebut: null, motif: 'Client introuvable.' }));
  assert.equal(bilanFacturation({ facturesEmises: 0, periodesRefusees: [] }), '0 facture émise, 0 période refusée');
  assert.equal(bilanFacturation({ facturesEmises: 1, periodesRefusees: refus(1) }), '1 facture émise, 1 période refusée');
  assert.equal(bilanFacturation({ facturesEmises: 2, periodesRefusees: refus(3) }), '2 factures émises, 3 périodes refusées');
  assert.equal(bilanFacturation({ facturesEmises: 12, periodesRefusees: refus(0) }), '12 factures émises, 0 période refusée');
});

// Déclenchement : un passage automatique se lit « automatique », sans le nom du compte système (comme la génération des visites,
// N2 du second audit de #302) ; un passage manuel « lancé par » son auteur. Lecture écartée : « lancé par Iris (automatique) ».
test('un passage automatique se lit « automatique », un passage manuel « lancé par » son auteur', () => {
  assert.equal(libelleDeclenchement({ declenchement: 'AUTOMATIQUE', auteurNom: 'Iris (automatique)' }), 'automatique');
  assert.equal(libelleDeclenchement({ declenchement: 'MANUEL', auteurNom: 'Claire Martin' }), 'lancé par Claire Martin');
  assert.doesNotMatch(libelleDeclenchement({ declenchement: 'AUTOMATIQUE', auteurNom: 'Iris (automatique)' }), /Iris|lancé/);
});

// Période d'une période refusée ou en erreur : « période du JJ-MM-AAAA », rien si elle n'est pas connue (échéancier hors limites,
// periodeDebut null). Le jour est lu tel qu'écrit, sans fuseau : sous UTC−9, « 2026-12-01T00:00:00.000Z » relu par Date serait le
// 30-11-2026. Lectures écartées : AAAA-MM-JJ ; la veille ; « période du » sans date.
test('la période d’une période refusée se lit « période du JJ-MM-AAAA », et rien quand elle n’est pas connue', () => {
  assert.equal(periodeDe('2026-12-01'), 'période du 01-12-2026');
  assert.equal(periodeDe('2026-12-01T00:00:00.000Z'), 'période du 01-12-2026');
  assert.equal(periodeDe('2027-01-01'), 'période du 01-01-2027');
  assert.equal(periodeDe(null), '');
});

// État du réglage (cadrage, « état du réglage (« Activée depuis le JJ-MM-AAAA » ou « Désactivée ») ») : le jour d'activation de
// GET /api/contrats-recurrents/facturation-automatique (AAAA-MM-JJ), en JJ-MM-AAAA, sans fuseau. Lectures écartées : la date ISO
// brute ; la veille ; « Activée » pour un réglage vide.
test('l’état du réglage se lit « Activée depuis le JJ-MM-AAAA. » ou « Désactivée. »', () => {
  assert.equal(etatActivation('2026-12-22'), 'Activée depuis le 22-12-2026.');
  assert.equal(etatActivation('2027-01-01T00:00:00.000Z'), 'Activée depuis le 01-01-2027.');
  assert.equal(etatActivation(null), 'Désactivée.');
});

// Montant d'une période due sans facture (« total HT ») : le total HT rendu par le serveur, à la forme des documents (deux
// décimales, virgule, espace fine insécable des milliers, espace ordinaire avant « € »), suivi de « HT », comme l'échéancier de
// la fiche ; aucun calcul. C3 : une période « Complément à facturer » n'affiche pas de montant (« Complément : voir la fiche ») :
// son total HT est celui de toute la période, et non le reste à facturer. Lectures écartées : le point décimal (« 1234.5 ») ; une
// seule décimale (« 1 234,5 ») ; le centime en devise (espace insécable avant « € ») ; le total de toute la période affiché pour
// un complément (« 1 234,50 € HT ») ; un montant sans « HT ».
test('le montant d’une période due sans facture se lit au format des documents suivi de « HT », sauf un complément, renvoyé à la fiche (C3)', () => {
  assert.equal(montantPeriode({ statutFacturation: 'A_FACTURER', totalHt: 1234.5 }), `1${NNBSP}234,50 € HT`);
  assert.equal(montantPeriode({ statutFacturation: 'A_FACTURER', totalHt: 1234.5 }), `${fmtMontantDocument(1234.5)} HT`);
  assert.notEqual(montantPeriode({ statutFacturation: 'A_FACTURER', totalHt: 1234.5 }), `${fmtEuroCentime(1234.5)} HT`, 'pas le centime en devise');
  assert.notEqual(fmtEuroCentime(1234.5), fmtMontantDocument(1234.5), 'témoin : les deux familles diffèrent');
  assert.equal(montantPeriode({ statutFacturation: 'ANNULEE_A_REFACTURER', totalHt: 99.9 }), '99,90 € HT');
  assert.equal(montantPeriode({ statutFacturation: 'A_FACTURER', totalHt: 0.1 + 0.2 }), '0,30 € HT');
  assert.equal(montantPeriode({ statutFacturation: 'A_FACTURER', totalHt: 0 }), '0,00 € HT');
  const complement = montantPeriode({ statutFacturation: 'COMPLEMENT_A_FACTURER', totalHt: 1234.5 });
  assert.equal(complement, 'Complément : voir la fiche');
  assert.doesNotMatch(complement, /\d|€/, 'aucun montant pour un complément');
  // Le code du complément est celui que le serveur liste parmi les périodes dues sans facture (STATUTS_SANS_FACTURE).
  const statuts = SERVEUR.match(/const STATUTS_SANS_FACTURE = new Set\(\[([^\]]*)\]\)/);
  assert.ok(statuts, 'STATUTS_SANS_FACTURE relevée dans les sources du serveur');
  assert.deepEqual([...statuts[1].matchAll(/'([^']+)'/g)].map((m) => m[1]), ['A_FACTURER', 'ANNULEE_A_REFACTURER', 'COMPLEMENT_A_FACTURER']);
  for (const texte of [montantPeriode({ statutFacturation: 'A_FACTURER', totalHt: 1234.5 })]) assert.ok(!texte.includes(NBSP), 'pas d’espace insécable avant « € »');
});

// Suite d'une période due sans facture, d'après `repriseAutomatique` du serveur : le prochain passage la facture, ou elle se
// facture à la main (réponse « Les lister, à facturer à la main »). R-984-2 de l'avis de l'expert-comptable sur #984 (levée (a)) :
// une période que le passage reprend, mais qu'il a refusée au dernier passage, se lit « Refusée au dernier passage : corrigez la
// cause ; Iris la reprend chaque jour ouvré » (le passage suivant la reprend et la refuse tant que la cause demeure : N-7 de
// l'avis sur #981 ; « chaque jour ouvré » : N-986-8 de l'avis sur #986). Une période que le passage ne reprend pas (prévue avant
// l'activation, réglage vide, complément) reste « À facturer à la main », refusée ou non. Lectures écartées : une suite déduite
// d'autre chose que ce champ ; « Facturée par Iris au prochain jour ouvré » pour une période refusée (texte d'avant l'avis sur
// #984) ; « Refusée… » pour une période que le passage ne reprend plus ; une période tenue pour refusée par défaut.
test('la suite d’une période due sans facture : « Facturée par Iris au prochain jour ouvré », « Refusée au dernier passage… » quand le dernier passage l’a refusée, ou « À facturer à la main » (R-984-2, N-986-8)', () => {
  assert.equal(suitePeriode({ repriseAutomatique: true, clientDesactive: false }), PAR_IRIS);
  assert.equal(suitePeriode({ repriseAutomatique: true, clientDesactive: false }, false), PAR_IRIS);
  assert.equal(suitePeriode({ repriseAutomatique: true, clientDesactive: false }, true), REFUSEE);
  assert.equal(suitePeriode({ repriseAutomatique: false, clientDesactive: false }), A_LA_MAIN);
  assert.equal(suitePeriode({ repriseAutomatique: false, clientDesactive: false }, false), A_LA_MAIN);
  assert.equal(suitePeriode({ repriseAutomatique: false, clientDesactive: false }, true), A_LA_MAIN, 'non reprise par Iris : à la main, même refusée');
  assert.ok(!REFUSEE.includes('\''), 'apostrophe typographique');
});

// R-984-2 (levée (a), « rapprochement de `derniereExecution.periodesRefusees` par contrat et début de période ») : une période due
// sans facture est refusée au dernier passage si ce passage a refusé le même contrat pour la même période. Les deux débuts sont
// le `debut` AAAA-MM-JJ des échéanciers du serveur (periodesAFacturer pour le passage, état pour la liste). Lectures écartées :
// le seul contrat (une autre période du contrat refusée) ; le seul début (un autre contrat refusé pour la même période) ; le
// premier refus seulement ; un refus sans période (échéancier hors limites, contrat que l'état ne liste pas) qui désignerait
// toutes les périodes du contrat ; une période tenue pour refusée sans passage.
test('une période est « refusée au dernier passage » si ce passage a refusé le même contrat pour le même début de période (R-984-2)', () => {
  const periode = { contrat: { id: 'c1', libelle: 'Télésurveillance', type: 'ABONNEMENT' }, periodeDebut: '2026-12-01' };
  const refus = (contratId: string, periodeDebut: string | null): PeriodeRefusee => ({ contratId, libelle: 'Télésurveillance', client: 'Client', periodeDebut, motif: 'Client introuvable.' });
  assert.equal(refuseeAuDernierPassage(periode, null), false, 'aucun passage');
  assert.equal(refuseeAuDernierPassage(periode, { periodesRefusees: [] }), false, 'passage sans refus');
  assert.equal(refuseeAuDernierPassage(periode, { periodesRefusees: [refus('c1', '2026-12-01')] }), true, 'même contrat, même période');
  assert.equal(refuseeAuDernierPassage(periode, { periodesRefusees: [refus('c2', '2026-12-01')] }), false, 'autre contrat, même période');
  assert.equal(refuseeAuDernierPassage(periode, { periodesRefusees: [refus('c1', '2026-11-01')] }), false, 'même contrat, autre période');
  assert.equal(refuseeAuDernierPassage(periode, { periodesRefusees: [refus('c1', null)] }), false, 'refus sans période');
  assert.equal(refuseeAuDernierPassage(periode, { periodesRefusees: [refus('c2', '2026-12-01'), refus('c1', '2026-11-01'), refus('c1', '2026-12-01')] }), true, 'refus après d’autres');
  // L'écran en tire la suite de la période, comme ci-dessus.
  const derniere = { periodesRefusees: [refus('c1', '2026-12-01')] };
  assert.equal(suitePeriode({ repriseAutomatique: true, clientDesactive: false }, refuseeAuDernierPassage(periode, derniere)), REFUSEE);
  assert.equal(suitePeriode({ repriseAutomatique: true, clientDesactive: false }, refuseeAuDernierPassage({ ...periode, periodeDebut: '2027-01-01' }, derniere)), PAR_IRIS);
});

// R-984-2 (levée (b)) : titre de la liste des refus du dernier passage, mot pour mot (« chaque jour ouvré » : N-986-8 de l'avis
// sur #986). Lectures écartées : l'ancien titre « Périodes refusées, à facturer à la main après correction », qui taisait que le
// passage les reprend tant qu'elles restent dues (N-7 de l'avis sur #981) ; « Iris les reprend à chaque passage », alors que le
// passage d'un jour non ouvré ne reprend rien (texte d'avant l'avis sur #986).
test('la liste des refus du dernier passage s’intitule « Périodes refusées : corrigez la cause ; Iris les reprend chaque jour ouvré, ou facturez-les à la main » (R-984-2, N-986-8)', () => {
  assert.equal(TITRE_PERIODES_REFUSEES, 'Périodes refusées : corrigez la cause ; Iris les reprend chaque jour ouvré, ou facturez-les à la main');
  assert.ok(!TITRE_PERIODES_REFUSEES.includes('après correction'), 'ancien titre retiré');
  assert.ok(!COMPOSANT.includes('à facturer à la main après correction'), 'ancien titre retiré du composant');
});

// Note de la liste des factures à transmettre. Lot K-2d (réponse de Nelson du 22-12-2026 à Q-981-5, « Oui, date et canal ») : la
// transmission notée hors d'Iris retire elle aussi une facture de la liste ; la note reprend mot pour mot le texte de N-989-1 de
// l'avis de l'expert-comptable sur #989 (cinq canaux, dont le courriel envoyé hors d'Iris ; entité publique par Chorus Pro), qui
// remplace celui de l'avis sur #986 (section 7, point 6), lui-même venu remplacer celui de R-984-1 (avis sur #984). Elle reste le
// seul texte de la section qui parle de courriel (C4 de K-2b et R-981-5 : les autres disent « transmettre », par le canal exigé).
// Lectures écartées : la note de R-984-1 (« Seul un envoi par courriel enregistré […] retire aujourd'hui une facture » ; « ne
// s'enregistre pas encore dans Iris »), devenue fausse avec K-2d ; l'ancienne note « Une facture sort de cette liste dès qu'un
// envoi est enregistré », qui taisait la transmission notée ; la note de l'avis sur #986, à quatre canaux (« remise en main
// propre). ») et muette sur l'entité publique ; « courriel » écrit dans un autre texte de la section.
test('la note de la liste des factures à transmettre dit qu’une facture en sort dès que sa transmission est enregistrée, par courriel depuis Factures ou notée ici avec sa date et l’un des cinq canaux, que l’entité publique reçoit par Chorus Pro, et c’est le seul texte de la section qui parle de courriel (K-2d, N-989-1)', () => {
  assert.equal(NOTE_TRANSMISSION, 'Une facture sort de cette liste dès que sa transmission est enregistrée : envoi par courriel depuis l’écran Factures, ou transmission notée ici avec sa date et son canal (plateforme agréée, Chorus Pro, courrier, remise en main propre, courriel envoyé hors d’Iris). Le courriel ne convient qu’à un client qui peut recevoir ses factures par courriel ; une facture à un client assujetti établi en France se transmet par une plateforme agréée à partir de la date d’obligation de la société, et une facture à une entité publique, par Chorus Pro.');
  // Les cinq canaux de la liste fermée (choix 1), nommés comme dans la liste de choix du panneau, dans le même ordre.
  const parenthese = NOTE_TRANSMISSION.match(/avec sa date et son canal \(([^)]*)\)/);
  assert.ok(parenthese, 'canaux énumérés entre parenthèses');
  assert.deepEqual(parenthese[1].split(', '), CANAUX_TRANSMISSION.map((canal) => LIBELLES_CANAL_TRANSMISSION[canal]));
  for (const ancienne of ['dès qu’un envoi est enregistré', 'ne s’enregistre pas encore', 'Seul un envoi par courriel', 'remise en main propre). ']) {
    assert.ok(!NOTE_TRANSMISSION.includes(ancienne), `ancienne note retirée : ${ancienne}`);
    assert.ok(!COMPOSANT.includes(ancienne), `ancienne note retirée du composant : ${ancienne}`);
  }
  // Chaque facture de la liste porte son bouton « Noter la transmission », nommé par son numéro, qui ouvre le panneau des
  // transmissions de la pièce (le même que sur l'écran Factures).
  assert.match(COMPOSANT, /aria-label=\{`Noter la transmission de la facture \$\{f\.numero \?\? ''\}`\.trim\(\)\}/);
  assert.match(COMPOSANT, />Noter la transmission<\/button>/);
  assert.match(COMPOSANT, /<TransmissionsFacture key=\{aTransmettre\.id\} factureId=\{aTransmettre\.id\}/);
  for (const texte of [TEXTE_ACTIVATION, TITRE_PERIODES_REFUSEES, MESSAGE_LECTURE_IMPOSSIBLE, PAR_IRIS, A_LA_MAIN, REFUSEE,
    suitePeriode({ repriseAutomatique: true, clientDesactive: false }, true), montantPeriode({ statutFacturation: 'COMPLEMENT_A_FACTURER', totalHt: 1 })]) {
    assert.doesNotMatch(texte, /courriel|e-mail|mail|envo[iy]/i, texte);
  }
  // Le composant n'écrit « courriel » nulle part lui-même : la note vient de NOTE_TRANSMISSION.
  assert.doesNotMatch(COMPOSANT, /courriel|e-mail/i, 'aucun « courriel » écrit dans le composant');
  assert.match(COMPOSANT, /\{NOTE_TRANSMISSION\}/, 'la note de la liste vient de NOTE_TRANSMISSION');
  for (const texte of [NOTE_TRANSMISSION, TITRE_PERIODES_REFUSEES]) assert.ok(!texte.includes('\''), `apostrophe typographique : ${texte}`);
});

// Texte montré avant l'activation (N-2 de l'avis de l'expert-comptable sur #981 ; C2 : confirmation après ce texte) et C4 ;
// précisé par l'avis sur #984 :
//  - N-984-1 : « en général » dans les 15 minutes pour celles du jour (le minuteur peut être arrêté : l'écran montre alors sa
//    note pendant la confirmation, parcours E2E) ; les périodes prévues avant aujourd'hui restent à facturer à la main ;
//  - N-984-3 : la facture est émise par la société ; le compte « Iris (automatique) » n'en est que l'auteur au journal ;
//  - N-984-4 : une erreur se corrige par un avoir et, au besoin, une nouvelle facture.
// Il dit que la facture se transmet au client par le canal exigé pour ce client ; il ne dit jamais « envoyer », ni « courriel » ou
// « e-mail » (Iris n'envoie rien). Apostrophes typographiques. Lectures écartées : « au nom du compte « Iris (automatique) » »
// (N-984-3) ; « celles d'aujourd'hui dans les 15 minutes », promesse ferme (N-984-1) ; un texte muet sur les périodes d'avant
// l'activation (N-984-1) ; « une erreur se corrige par un avoir. », sans la nouvelle facture (N-984-4).
test('le texte d’activation dit ce que l’activation déclenche, « transmet » par le canal exigé, sans « envoyer » ni « courriel » (C2, C4 ; N-984-1, N-984-3, N-984-4)', () => {
  // Lot K-2c (réponses de Nelson du 22-12-2026 à Q-981-1, « Le jour ouvré suivant », et à Q-981-3, « Ne pas l'émettre, la
  // lister ») : les jours ouvrés seulement ; une période prévue un jour non ouvré facturée le jour ouvré suivant, à la date de
  // ce jour ; un brouillon qui porte un signal n'est pas émis, sa période est listée parmi les refus. Textes de N-986-9 de l'avis
  // de l'expert-comptable sur #986 : le texte s'ouvre sur la procédure écrite à adopter avant d'activer (qui transmet, qui
  // traite les refus) ; la phrase du signal nomme les signaux, dit qu'Iris n'en garde rien et que la période est refusée chaque
  // jour ouvré jusqu'à correction. Lectures écartées : le texte de K-2b (« chaque jour vers minuit », sans jour ouvré) ; une
  // période d'un jour non ouvré datée de sa date prévue ; un texte muet sur la procédure écrite ; l'ancienne phrase du signal
  // (« Une facture dont le brouillon porte un signal à vérifier n’est pas émise : sa période est listée parmi les refus. »).
  assert.match(TEXTE_ACTIVATION, /^Avant d’activer, adoptez une procédure écrite : qui transmet les factures chaque jour ouvré, et qui traite les périodes refusées\. Une fois activée, Iris crée et émet, les jours ouvrés, la facture de chaque période dont la date prévue arrive à partir d’aujourd’hui : en général dans les 15 minutes pour celles du jour si c’est un jour ouvré, puis chaque jour ouvré vers minuit, ou quand un passage est lancé ici\. /, 'N-986-9');
  assert.match(TEXTE_ACTIVATION, / Une période prévue un jour non ouvré est facturée le jour ouvré suivant, à la date de ce jour\. /, 'Q-981-1');
  assert.match(TEXTE_ACTIVATION, / Iris n’émet pas la facture d’une période dont le brouillon porterait un signal à vérifier \(lieu des travaux, type de client et pays, données de la facture électronique\) : il n’en garde rien et liste la période parmi les refus, chaque jour ouvré jusqu’à correction\. /, 'Q-981-3, N-986-9');
  assert.doesNotMatch(TEXTE_ACTIVATION, /n’est pas émise : sa période est listée parmi les refus/, 'phrase du signal d’avant N-986-9 retirée');
  assert.doesNotMatch(TEXTE_ACTIVATION, /puis chaque jour vers minuit/, 'texte de K-2b retiré');
  assert.match(TEXTE_ACTIVATION, / Le journal en donne pour auteur le compte « Iris \(automatique\) »\. /, 'N-984-3');
  assert.doesNotMatch(TEXTE_ACTIVATION, /au nom du compte/, 'N-984-3 : la facture n’est pas émise au nom du compte');
  assert.doesNotMatch(TEXTE_ACTIVATION, /celles d’aujourd’hui dans les 15 minutes/, 'N-984-1 : pas de promesse ferme');
  assert.match(TEXTE_ACTIVATION, / Les périodes prévues avant aujourd’hui restent à facturer à la main\. /, 'N-984-1');
  assert.match(TEXTE_ACTIVATION, / Une facture émise ne se modifie plus : une erreur se corrige par un avoir et, au besoin, une nouvelle facture\. /, 'N-984-4');
  assert.match(TEXTE_ACTIVATION, /Chaque facture se transmet au client le jour même, par le canal exigé pour ce client\.$/);
  assert.doesNotMatch(TEXTE_ACTIVATION, /envo[iy]|courriel|e-mail|mail/i);
  for (const texte of [TEXTE_ACTIVATION, MESSAGE_LECTURE_IMPOSSIBLE]) assert.ok(!texte.includes('\''), `apostrophe typographique : ${texte}`);
  // Le serveur dit de même dans l'alerte des factures non transmises (même verbe, même canal).
  assert.ok(SERVEUR.includes('transmettez-la sans attendre, par le canal exigé pour ce client.'), 'alerte du serveur au singulier');
  assert.ok(SERVEUR.includes('transmettez-les sans attendre, par le canal exigé pour chaque client.'), 'alerte du serveur au pluriel');
  assert.ok(!/envoyez-l[ae]s? sans attendre/.test(SERVEUR), 'ancien texte « envoyez-la sans attendre » retiré');
});

// ---------------------------------------------------------------------------------------------------------------------------
// Lot K-2c (PR #986) : jour non ouvré, client désactivé, titre des refus une fois désactivée, calendrier de la société.
// ---------------------------------------------------------------------------------------------------------------------------

// N2 et N5 de #985 (lot K-2c) : une période d'un client désactivé (le serveur la rend `clientDesactive: true`,
// `repriseAutomatique: false`) se lit « Client désactivé : réactivez-le pour la facturer », avant toute autre suite. Lectures
// écartées : « À facturer à la main » (la facture à la main est refusée tant que le client est désactivé) ; « Refusée au
// dernier passage… » (le passage la refuse tant que le client est désactivé, et la reprend une fois réactivé).
test('la suite d’une période d’un client désactivé : « Client désactivé : réactivez-le pour la facturer », avant toute autre (K-2c)', () => {
  const DESACTIVE = 'Client désactivé : réactivez-le pour la facturer';
  for (const repriseAutomatique of [false, true]) {
    for (const refusee of [false, true]) {
      assert.equal(suitePeriode({ repriseAutomatique, clientDesactive: true }, refusee), DESACTIVE, `reprise ${repriseAutomatique}, refusée ${refusee}`);
    }
  }
  // Client actif : suites de K-2b, inchangées (témoins).
  assert.equal(suitePeriode({ repriseAutomatique: false, clientDesactive: false }, true), A_LA_MAIN);
  assert.equal(suitePeriode({ repriseAutomatique: true, clientDesactive: false }, true), REFUSEE);
  assert.ok(!DESACTIVE.includes('\''), 'apostrophe typographique');
  assert.doesNotMatch(DESACTIVE, /courriel|e-mail|envo[iy]/i);
});

// N6 de #985 (lot K-2c) : une fois la facturation automatique désactivée, aucun passage ne reprend les périodes refusées du
// dernier passage : le titre de leur liste le dit, et renvoie à la facturation à la main. Lecture écartée : « Iris les reprend
// chaque jour ouvré » affiché alors qu'aucun passage n'aura lieu.
test('le titre des périodes refusées du dernier passage, une fois la facturation automatique désactivée : « facturez-les à la main », sans reprise par Iris (N6 de #985)', () => {
  assert.equal(titrePeriodesRefusees(true), TITRE_PERIODES_REFUSEES);
  assert.equal(titrePeriodesRefusees(false), 'Périodes refusées au dernier passage : la facturation automatique est désactivée, facturez-les à la main');
  assert.equal(TITRE_PERIODES_REFUSEES_DESACTIVEE, titrePeriodesRefusees(false));
  assert.doesNotMatch(titrePeriodesRefusees(false), /reprend/);
  assert.ok(!TITRE_PERIODES_REFUSEES_DESACTIVEE.includes('\''), 'apostrophe typographique');
  assert.match(COMPOSANT, /titrePeriodesRefusees\(active\)/, 'le composant choisit le titre selon le réglage');
});

// Q-981-1 (« Le jour ouvré suivant ») et C3 de K-2c : un jour non ouvré, l'écran dit que la facturation automatique n'émet
// aucune facture (N-986-4 de l'avis de l'expert-comptable sur #986 : une facture à la main reste possible), et jusqu'à quel jour
// (le prochain jour ouvré, en JJ-MM-AAAA, lu tel qu'écrit : sous TZ=Pacific/Gambier, « 2027-01-04T00:00:00.000Z » relu par
// Date serait le 03-01-2027) ; le bouton de lancement est grisé (le serveur refuse le passage ce jour-là). Lectures écartées :
// la date ISO ; la veille ; « avant le » sans date quand le prochain jour ouvré n'est pas connu ; « Iris n’émet aucune
// facture », texte d'avant l'avis.
test('un jour non ouvré : « Aujourd’hui n’est pas un jour ouvré : la facturation automatique n’émet aucune facture avant le JJ-MM-AAAA. », lancement grisé (K-2c, N-986-4)', () => {
  assert.equal(noteJourNonOuvre('2027-01-04'), 'Aujourd’hui n’est pas un jour ouvré : la facturation automatique n’émet aucune facture avant le 04-01-2027.');
  assert.equal(noteJourNonOuvre('2027-01-04T00:00:00.000Z'), 'Aujourd’hui n’est pas un jour ouvré : la facturation automatique n’émet aucune facture avant le 04-01-2027.');
  assert.equal(noteJourNonOuvre(null), 'Aujourd’hui n’est pas un jour ouvré : la facturation automatique n’émet aucune facture.');
  assert.ok(!noteJourNonOuvre(null).includes('\''), 'apostrophe typographique');
  assert.match(COMPOSANT, /!etat\.jourOuvre && <p[^>]*>\{noteJourNonOuvre\(etat\.prochainJourOuvre\)\}/, 'note montrée un jour non ouvré');
  assert.match(COMPOSANT, /disabled=\{enCours \|\| !depuis \|\| !etat\.jourOuvre\}/, 'lancement grisé un jour non ouvré');
});

// Calendrier de la société (client/src/lib/calendrier.ts, C1 et C2 de K-2c) : jours de la semaine numérotés comme la norme ISO,
// libellés en français ; jours ouvrés lus « du lundi au vendredi » (trois jours au moins qui se suivent), « tous les jours »,
// sinon énumérés (« lundi, mercredi et vendredi ») ; jours fériés énumérés dans l'ordre de la liste, « aucun » pour une liste
// vide, un code inconnu gardé tel quel en fin de liste. Lectures écartées : l'ordre de la saisie ; un doublon répété ;
// « du samedi au dimanche » pour deux jours ; une liste vide affichée vide ; un code inconnu perdu. Libellé du vendredi saint :
// N-986-5 de l'avis de l'expert-comptable sur #986 (fiche F2405 de Service-Public) ; écarte l'ancien libellé, incomplet,
// « vendredi saint (Alsace-Moselle) ».
test('calendrier de la société : libellés des jours ouvrés et des jours fériés retenus (K-2c)', () => {
  assert.deepEqual(JOURS_SEMAINE.map((j) => [j.numero, j.libelle]), [[1, 'lundi'], [2, 'mardi'], [3, 'mercredi'], [4, 'jeudi'], [5, 'vendredi'], [6, 'samedi'], [7, 'dimanche']]);
  assert.deepEqual(JOURS_FERIES.map((f) => f.libelle), ['1er janvier', 'vendredi saint (Alsace-Moselle, communes ayant un temple protestant ou une église mixte)', 'lundi de Pâques', '1er mai', '8 mai', 'Ascension', 'lundi de Pentecôte',
    '14 juillet', '15 août', '1er novembre', '11 novembre', '25 décembre', '26 décembre (Alsace-Moselle)']);
  for (const [jours, attendu] of [
    [[1, 2, 3, 4, 5], 'du lundi au vendredi'], [[5, 4, 3, 2, 1, 1], 'du lundi au vendredi'], [[1, 2, 3, 4, 5, 6], 'du lundi au samedi'],
    [[1, 2, 3, 4, 5, 6, 7], 'tous les jours'], [[1, 3, 5], 'lundi, mercredi et vendredi'], [[6, 7], 'samedi et dimanche'], [[7], 'dimanche'],
    [[2, 3, 4], 'du mardi au jeudi'], [[1, 2, 4], 'lundi, mardi et jeudi'], [[], 'aucun'],
  ] as Array<[number[], string]>) assert.equal(libelleJoursOuvres(jours), attendu, JSON.stringify(jours));
  const LEGAUX = JOURS_FERIES.filter((f) => f.legal).map((f) => f.code);
  assert.equal(libelleJoursFeries(LEGAUX), '1er janvier, lundi de Pâques, 1er mai, 8 mai, Ascension, lundi de Pentecôte, 14 juillet, 15 août, 1er novembre, 11 novembre et 25 décembre');
  assert.equal(libelleJoursFeries(['NOEL', 'JOUR_DE_L_AN']), '1er janvier et 25 décembre', 'ordre de la liste');
  assert.equal(libelleJoursFeries(['SAINT_ETIENNE']), '26 décembre (Alsace-Moselle)');
  assert.equal(libelleJoursFeries([]), 'aucun');
  assert.equal(libelleJoursFeries(['NOEL', 'CODE_INCONNU']), '25 décembre et CODE_INCONNU', 'code inconnu gardé');
  for (const texte of [...JOURS_FERIES.map((f) => f.libelle), libelleJoursFeries(LEGAUX)]) assert.ok(!texte.includes('\''), `apostrophe typographique : ${texte}`);
});
