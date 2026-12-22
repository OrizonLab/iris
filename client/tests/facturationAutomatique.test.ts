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
  MESSAGE_LECTURE_IMPOSSIBLE, NOTE_TRANSMISSION, TEXTE_ACTIVATION, TITRE_PERIODES_REFUSEES, bilanFacturation, etatActivation, libelleDeclenchement,
  montantPeriode, periodeDe, refuseeAuDernierPassage, suitePeriode, type PeriodeRefusee,
} from '../src/lib/facturationAutomatique.ts';

const NNBSP = '\u202f'; // espace fine insécable d'Intl, séparateur des milliers en fr-FR
const NBSP = '\u00a0'; // espace insécable, avant « € » au centime en devise

// --- Sources du serveur ---
const racineServeur = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server');
const SERVEUR = readFileSync(path.join(racineServeur, 'src/domaines/contratsRecurrents/facturationAutomatique.ts'), 'utf8');
// Composant de l'écran : ses textes écrits en ligne (en-tête, note du minuteur), relus pour R-984-1.
const COMPOSANT = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src/components/FacturationAutomatique.tsx'), 'utf8');

// Suites d'une période due sans facture, mot pour mot.
const PAR_IRIS = 'Facturée par Iris au prochain passage';
const A_LA_MAIN = 'À facturer à la main';
const REFUSEE = 'Refusée au dernier passage : corrigez la cause ; Iris la reprend à chaque passage';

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
// cause ; Iris la reprend à chaque passage » (le passage suivant la reprend et la refuse tant que la cause demeure : N-7 de l'avis
// sur #981). Une période que le passage ne reprend pas (prévue avant l'activation, réglage vide, complément) reste « À facturer
// à la main », refusée ou non. Lectures écartées : une suite déduite d'autre chose que ce champ ; « Facturée par Iris au prochain
// passage » pour une période refusée (texte d'avant l'avis) ; « Refusée… » pour une période que le passage ne reprend plus ; une
// période tenue pour refusée par défaut.
test('la suite d’une période due sans facture : « Facturée par Iris au prochain passage », « Refusée au dernier passage… » quand le dernier passage l’a refusée, ou « À facturer à la main » (R-984-2)', () => {
  assert.equal(suitePeriode({ repriseAutomatique: true }), PAR_IRIS);
  assert.equal(suitePeriode({ repriseAutomatique: true }, false), PAR_IRIS);
  assert.equal(suitePeriode({ repriseAutomatique: true }, true), REFUSEE);
  assert.equal(suitePeriode({ repriseAutomatique: false }), A_LA_MAIN);
  assert.equal(suitePeriode({ repriseAutomatique: false }, false), A_LA_MAIN);
  assert.equal(suitePeriode({ repriseAutomatique: false }, true), A_LA_MAIN, 'non reprise par Iris : à la main, même refusée');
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
  assert.equal(suitePeriode({ repriseAutomatique: true }, refuseeAuDernierPassage(periode, derniere)), REFUSEE);
  assert.equal(suitePeriode({ repriseAutomatique: true }, refuseeAuDernierPassage({ ...periode, periodeDebut: '2027-01-01' }, derniere)), PAR_IRIS);
});

// R-984-2 (levée (b)) : titre de la liste des refus du dernier passage, mot pour mot. Lecture écartée : l'ancien titre « Périodes
// refusées, à facturer à la main après correction », qui taisait que le passage les reprend tant qu'elles restent dues (N-7 de
// l'avis sur #981).
test('la liste des refus du dernier passage s’intitule « Périodes refusées : corrigez la cause ; Iris les reprend à chaque passage, ou facturez-les à la main » (R-984-2)', () => {
  assert.equal(TITRE_PERIODES_REFUSEES, 'Périodes refusées : corrigez la cause ; Iris les reprend à chaque passage, ou facturez-les à la main');
  assert.ok(!TITRE_PERIODES_REFUSEES.includes('après correction'), 'ancien titre retiré');
  assert.ok(!COMPOSANT.includes('à facturer à la main après correction'), 'ancien titre retiré du composant');
});

// R-984-1 de l'avis de l'expert-comptable sur #984 (levée (1), texte qu'il proposait) : la note de la liste des factures à
// transmettre dit que seul un envoi par courriel enregistré l'en retire, à n'employer que pour un client qui peut recevoir ses
// factures par courriel, et qu'une transmission par un autre canal ne s'enregistre pas encore. C'est le seul texte de la section
// qui parle de courriel (C4 de K-2b et R-981-5 : les autres disent « transmettre », par le canal exigé). Lectures écartées :
// l'ancienne note « Une facture sort de cette liste dès qu'un envoi est enregistré », qui laissait croire qu'une transmission par
// un autre canal s'enregistre ; « courriel » écrit dans un autre texte de la section.
test('la note de la liste des factures à transmettre dit que seul un envoi par courriel enregistré en retire une facture, et c’est le seul texte de la section qui parle de courriel (R-984-1)', () => {
  assert.equal(NOTE_TRANSMISSION, 'Seul un envoi par courriel enregistré depuis l’écran Factures retire aujourd’hui une facture de cette liste : ne l’utilisez que pour un client qui peut recevoir ses factures par courriel. Une transmission par un autre canal (plateforme agréée, Chorus Pro, courrier, remise en main propre) ne s’enregistre pas encore dans Iris.');
  assert.ok(!NOTE_TRANSMISSION.includes('dès qu’un envoi est enregistré'), 'ancienne note retirée');
  assert.ok(!COMPOSANT.includes('dès qu’un envoi est enregistré'), 'ancienne note retirée du composant');
  for (const texte of [TEXTE_ACTIVATION, TITRE_PERIODES_REFUSEES, MESSAGE_LECTURE_IMPOSSIBLE, PAR_IRIS, A_LA_MAIN, REFUSEE,
    suitePeriode({ repriseAutomatique: true }, true), montantPeriode({ statutFacturation: 'COMPLEMENT_A_FACTURER', totalHt: 1 })]) {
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
  assert.match(TEXTE_ACTIVATION, /^Une fois activée, Iris crée et émet la facture de chaque période dont la date prévue arrive à partir d’aujourd’hui : en général dans les 15 minutes pour celles du jour, puis chaque jour vers minuit, ou quand un passage est lancé ici\. /);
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
