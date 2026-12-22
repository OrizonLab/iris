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
  MESSAGE_LECTURE_IMPOSSIBLE, TEXTE_ACTIVATION, bilanFacturation, etatActivation, libelleDeclenchement, montantPeriode, periodeDe, suitePeriode,
} from '../src/lib/facturationAutomatique.ts';

const NNBSP = '\u202f'; // espace fine insécable d'Intl, séparateur des milliers en fr-FR
const NBSP = '\u00a0'; // espace insécable, avant « € » au centime en devise

// --- Sources du serveur ---
const racineServeur = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server');
const SERVEUR = readFileSync(path.join(racineServeur, 'src/domaines/contratsRecurrents/facturationAutomatique.ts'), 'utf8');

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
// facture à la main (réponse « Les lister, à facturer à la main »). Lecture écartée : une suite déduite d'autre chose que ce champ.
test('la suite d’une période due sans facture : « Facturée par Iris au prochain passage » ou « À facturer à la main »', () => {
  assert.equal(suitePeriode({ repriseAutomatique: true }), 'Facturée par Iris au prochain passage');
  assert.equal(suitePeriode({ repriseAutomatique: false }), 'À facturer à la main');
});

// Texte montré avant l'activation (N-2 de l'avis de l'expert-comptable sur #981 ; C2 : confirmation après ce texte) et C4 : il
// nomme le compte « Iris (automatique) », dit qu'une facture émise ne se modifie plus et se corrige par un avoir, et qu'elle se
// transmet au client par le canal exigé pour ce client ; il ne dit jamais « envoyer », ni « courriel » ou « e-mail » (Iris
// n'envoie rien). Apostrophes typographiques.
test('le texte d’activation dit ce que l’activation déclenche, « transmet » par le canal exigé, sans « envoyer » ni « courriel » (C2, C4)', () => {
  assert.match(TEXTE_ACTIVATION, /au nom du compte « Iris \(automatique\) »/);
  assert.match(TEXTE_ACTIVATION, /Une facture émise ne se modifie plus : une erreur se corrige par un avoir\./);
  assert.match(TEXTE_ACTIVATION, /Chaque facture se transmet au client le jour même, par le canal exigé pour ce client\.$/);
  assert.doesNotMatch(TEXTE_ACTIVATION, /envo[iy]|courriel|e-mail|mail/i);
  for (const texte of [TEXTE_ACTIVATION, MESSAGE_LECTURE_IMPOSSIBLE]) assert.ok(!texte.includes('\''), `apostrophe typographique : ${texte}`);
  // Le serveur dit de même dans l'alerte des factures non transmises (même verbe, même canal).
  assert.ok(SERVEUR.includes('transmettez-la sans attendre, par le canal exigé pour ce client.'), 'alerte du serveur au singulier');
  assert.ok(SERVEUR.includes('transmettez-les sans attendre, par le canal exigé pour chaque client.'), 'alerte du serveur au pluriel');
  assert.ok(!/envoyez-l[ae]s? sans attendre/.test(SERVEUR), 'ancien texte « envoyez-la sans attendre » retiré');
});
