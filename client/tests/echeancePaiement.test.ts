// Lot « paramètres de facturation » (RC-17, QN-4) : règles de l'écran pour l'échéance de paiement d'une nouvelle facture
// (client/src/lib/echeancePaiement.ts). Décisions appliquées (réponses de Nelson du 13-12-2026, mot pour mot) : RC-17, « 30jours
// par defaut mais reste parametrable » (l'échéance d'une nouvelle facture est préremplie à la date de la facture plus ce délai) ;
// QN-4, « avertissement parametrable », précision « A » (seuil vide à l'installation : aucun avertissement tant que la société ne
// l'a pas réglé). Cadrage du lot : périmètre 3 (préremplissage, en jours civils, choix C4) et 4 (avertissement non bloquant au-delà
// du seuil, strictement plus de S jours, choix C5), corrections du contrôle de cohérence de mode 1 : B1 (réglages illisibles :
// jamais de repli sur un délai inventé ; seuil illisible : aucun avertissement), B2 (texte exact, singulier pour 0 et 1), N2
// (libellés du journal), N8 (aides de date existantes).
//
// Ce fichier doit être inscrit au script `test:unit` de client/package.json, sans quoi il n'est pas lancé (demande faite à Claude
// Code : le rédacteur des tests ne modifie pas package.json). `test:unit` tourne sous TZ=Pacific/Gambier (UTC−9, sans heure
// d'été) : un dernier test rejoue les calculs sous d'autres fuseaux, dont Europe/Paris aux changements d'heure, où un calcul en
// heure locale reculerait d'un jour.
//
// Chaque attendu est choisi pour qu'une autre lecture plausible de la règle donne un autre résultat ; le commentaire « Écarte »
// nomme ces lectures et leur résultat.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avertissementEcheancePaiement, echeancePreremplie, lireReglagesPaiement } from '../src/lib/echeancePaiement.ts';
import { CHAMPS_JOURNAL, lisible } from '../src/lib/journalAdministration.ts';

// Texte B2 du contrôle de cohérence de mode 1, mot pour mot (apostrophes typographiques).
const avertissement = (ecart: string, seuil: string) => `L’échéance de paiement tombe ${ecart} après la date de la facture, au-delà du seuil de ${seuil} réglé par la société. Vérifiez les délais de paiement applicables.`;

// ---------------------------------------------------------------------------------------------------------------------------
// Échéance préremplie : date de la facture plus le délai, en jours civils (RC-17 ; C4).
// ---------------------------------------------------------------------------------------------------------------------------

// Écarte : un délai lu en mois (« 30 jours » pris pour « un mois » : 15-02-2027, 28-02-2027 ou 03-03-2027 en fin de mois,
// 29-03-2028 depuis le 29-02-2028) ; « fin de mois » (hors périmètre : 28-02-2027 ou 31-03-2027) ; un calcul qui ignore le
// 29 février (02-03-2028 au lieu du 01-03-2028) ; des jours ouvrés (26-02-2027 depuis le 15-01-2027) ; un compte inclusif (un
// jour de moins : 13-02-2027).
test('échéance préremplie : la date de la facture plus le délai, en jours civils, au fil des mois de 28, 29, 30 et 31 jours', () => {
  assert.equal(echeancePreremplie('15-01-2027', 30), '14-02-2027', '30 jours depuis le 15-01-2027, et non le 15-02-2027 (un mois)');
  assert.equal(echeancePreremplie('31-01-2027', 30), '02-03-2027', 'fin de janvier, février de 28 jours');
  assert.equal(echeancePreremplie('31-01-2028', 30), '01-03-2028', 'fin de janvier, février de 29 jours (année bissextile)');
  assert.equal(echeancePreremplie('29-02-2028', 30), '30-03-2028', 'depuis le 29-02-2028, et non le 29-03-2028 (un mois)');
  assert.equal(echeancePreremplie('28-02-2027', 1), '01-03-2027', 'lendemain du 28-02 d’une année non bissextile');
  assert.equal(echeancePreremplie('28-02-2028', 1), '29-02-2028', 'lendemain du 28-02 d’une année bissextile');
  assert.equal(echeancePreremplie('30-04-2027', 31), '31-05-2027', 'mois de 30 jours');
  assert.equal(echeancePreremplie('15-01-2027', 45), '01-03-2027', '45 jours, et non 45 jours fin de mois');
});

// Écarte : une année figée à celle de la facture (14-01-2026 ou 01-01-2026) ; un mois qui déborderait sans changer d'année
// (13-2026).
test('échéance préremplie : changement d’année', () => {
  assert.equal(echeancePreremplie('15-12-2026', 30), '14-01-2027');
  assert.equal(echeancePreremplie('31-12-2026', 1), '01-01-2027');
  assert.equal(echeancePreremplie('02-12-2026', 30), '01-01-2027');
});

// Bornes du réglage (C1) : 0, paiement à réception, et 365, borne technique. Écarte : un délai 0 lu comme « pas de délai, pas
// d'échéance » (chaîne vide) ou remplacé par le défaut de 30 jours (14-01-2027) ; 365 jours lus « un an » (01-03-2028 au lieu du
// 29-02-2028, et 15-12-2027 tombe juste dans les deux lectures, d'où le premier cas).
test('échéance préremplie : délai 0 (paiement à réception) et délai 365 (borne), sur une année bissextile', () => {
  assert.equal(echeancePreremplie('15-12-2026', 0), '15-12-2026', 'délai 0 : le jour même');
  assert.equal(echeancePreremplie('29-02-2028', 0), '29-02-2028', 'délai 0 un 29 février');
  assert.equal(echeancePreremplie('01-03-2027', 365), '29-02-2028', '365 jours, et non un an (01-03-2028)');
  assert.equal(echeancePreremplie('15-12-2026', 365), '15-12-2027', '365 jours sur une année de 365 jours');
});

// B1 : jamais de date inventée. Écarte : une date AAAA-MM-JJ acceptée (l'écran saisit JJ-MM-AAAA) ; une date impossible
// (31-02, 29-02 d'une année non bissextile, mois 13, jour 00) reportée au mois suivant par Date ; une date partielle ; un
// « Invalid Date » ou « NaN-NaN-NaN » affiché dans le champ.
test('échéance préremplie : rien (chaîne vide) pour une date de la facture vide, mal écrite ou impossible', () => {
  for (const date of ['', '2027-01-15', '15/01/2027', '15-1-2027', '15-01-27', '31-02-2027', '29-02-2027', '15-13-2027', '00-01-2027', '32-01-2027', '15-01-0000', 'JJ-MM-AAAA', '15-01-2027x']) {
    assert.equal(echeancePreremplie(date, 30), '', JSON.stringify(date));
  }
});

// ---------------------------------------------------------------------------------------------------------------------------
// Avertissement non bloquant au-delà du seuil (QN-4 ; C5 : strictement plus de S jours ; B2 : texte, singulier pour 0 et 1).
// ---------------------------------------------------------------------------------------------------------------------------

// QN-4 « A » : seuil vide, aucun avertissement, même pour une échéance très éloignée. Écarte : un seuil vide lu 0 (tout
// avertirait) ou un seuil par défaut inventé (30, 45 ou 60 jours).
test('avertissement : aucun sans seuil réglé (null ou absent), quelle que soit l’échéance', () => {
  for (const seuil of [null, undefined]) {
    assert.equal(avertissementEcheancePaiement('01-12-2026', '01-12-2026', seuil), null);
    assert.equal(avertissementEcheancePaiement('01-12-2026', '01-12-2027', seuil), null, `${seuil} : 365 jours`);
    assert.equal(avertissementEcheancePaiement('01-12-2026', '31-12-2030', seuil), null, `${seuil} : plus de quatre ans`);
  }
});

// C5 : strictement plus de S jours. Seuil de 30 jours depuis le 01-12-2026 : échéance au 31-12-2026, 30 jours, rien ; au
// 01-01-2027, 31 jours, avertissement. Écarte : « au moins S jours » (le 31-12-2026 avertirait) ; un compte inclusif (le
// 31-12-2026 ferait 31 jours et avertirait, le 01-01-2027 annoncerait 32 jours) ; un écart en mois (un mois, rien au
// 01-01-2027) ; l'écart pris sur le jour courant au lieu de la date de la facture.
test('avertissement : rien quand l’échéance tombe exactement au seuil, avertissement dès un jour de plus, avec l’écart et le seuil en jours', () => {
  assert.equal(avertissementEcheancePaiement('01-12-2026', '31-12-2026', 30), null, 'égal au seuil : rien');
  assert.equal(avertissementEcheancePaiement('01-12-2026', '01-01-2027', 30), avertissement('31 jours', '30 jours'), 'seuil dépassé d’un jour');
  assert.equal(avertissementEcheancePaiement('01-12-2026', '30-12-2026', 30), null, 'en deçà du seuil : rien');
  assert.equal(avertissementEcheancePaiement('15-01-2027', '16-03-2027', 59), avertissement('60 jours', '59 jours'), '60 jours sur un février de 28 jours');
  assert.equal(avertissementEcheancePaiement('01-01-2027', '01-01-2028', 365), null, '365 jours, seuil 365 : rien');
  assert.equal(avertissementEcheancePaiement('01-01-2027', '02-01-2028', 365), avertissement('366 jours', '365 jours'), '366 jours, seuil 365');
});

// B2 : singulier pour 0 et 1, pluriel à partir de 2, pour l'écart comme pour le seuil. Écarte : « 0 jours », « 1 jours »,
// « 2 jour » ; un seuil 0 lu comme vide (aucun avertissement) ; une échéance le jour même avertie sous un seuil 0 (0 n'est pas
// plus de 0).
test('avertissement : « jour » au singulier pour 0 et 1, « jours » à partir de 2 ; seuil 0 : avertissement dès le lendemain, rien le jour même', () => {
  assert.equal(avertissementEcheancePaiement('15-12-2026', '15-12-2026', 0), null, 'seuil 0, le jour même : rien');
  assert.equal(avertissementEcheancePaiement('15-12-2026', '16-12-2026', 0), avertissement('1 jour', '0 jour'), 'seuil 0, le lendemain');
  assert.equal(avertissementEcheancePaiement('15-12-2026', '17-12-2026', 0), avertissement('2 jours', '0 jour'));
  assert.equal(avertissementEcheancePaiement('15-12-2026', '16-12-2026', 1), null, 'seuil 1, un jour : rien');
  assert.equal(avertissementEcheancePaiement('15-12-2026', '17-12-2026', 1), avertissement('2 jours', '1 jour'), 'seuil 1, deux jours');
  assert.equal(avertissementEcheancePaiement('15-12-2026', '18-12-2026', 2), avertissement('3 jours', '2 jours'), 'seuil 2, trois jours');
});

// Jours civils entre deux dates JJ-MM-AAAA (périmètre 4 ; N8 : joursCivilsEntre). Seuil de 28 jours, du 01-02 au 01-03 : 29 jours
// en 2028, avertissement ; 28 jours en 2027, rien. Écarte : un mois compté 30 jours ou un février toujours de 28 jours ; un
// changement d'année mal compté (du 15-12-2026 au 14-01-2027 : 30 jours).
test('avertissement : écart en jours civils, février de 28 ou 29 jours et changement d’année compris', () => {
  assert.equal(avertissementEcheancePaiement('01-02-2028', '01-03-2028', 28), avertissement('29 jours', '28 jours'), 'février 2028, 29 jours');
  assert.equal(avertissementEcheancePaiement('01-02-2027', '01-03-2027', 28), null, 'février 2027, 28 jours');
  assert.equal(avertissementEcheancePaiement('15-12-2026', '14-01-2027', 29), avertissement('30 jours', '29 jours'), 'changement d’année');
  assert.equal(avertissementEcheancePaiement('15-12-2026', '14-01-2027', 30), null);
});

// Écarte : un écart négatif (échéance avant la date de la facture, refusée par le serveur) qui avertirait, ou annoncerait « -5
// jours » ; une date invalide lue comme le 1er janvier 1970 ou le jour courant (avertissement faux) ; une date AAAA-MM-JJ
// acceptée.
test('avertissement : rien pour une échéance antérieure à la date de la facture, ni pour une date vide, mal écrite ou impossible', () => {
  assert.equal(avertissementEcheancePaiement('15-01-2027', '10-01-2027', 0), null, 'échéance cinq jours avant');
  for (const [dateFacture, echeance] of [['', '01-01-2027'], ['01-12-2026', ''], ['31-02-2027', '01-06-2027'], ['01-12-2026', '31-02-2027'], ['2026-12-01', '01-06-2027'], ['01-12-2026', '2027-06-01'], ['01-12-2026', 'JJ-MM-AAAA']]) {
    assert.equal(avertissementEcheancePaiement(dateFacture, echeance, 0), null, `${JSON.stringify(dateFacture)} → ${JSON.stringify(echeance)}`);
  }
});

// ---------------------------------------------------------------------------------------------------------------------------
// Réponse de GET /api/factures/reglages-paiement (B1 : réglages illisibles, jamais de repli sur un délai inventé).
// ---------------------------------------------------------------------------------------------------------------------------

// Écarte : un 0 lu comme absent (délai 0 remplacé par 30, seuil 0 lu vide) ; une clé de plus recopiée ; une borne 365 refusée.
test('réglages de paiement lus : délai et seuil en nombres entiers de 0 à 365, seuil vide gardé vide, zéro gardé zéro, rien d’autre', () => {
  assert.deepEqual(lireReglagesPaiement({ delaiPaiementJours: 30, seuilEcheancePaiementJours: null }), { delaiPaiementJours: 30, seuilEcheancePaiementJours: null });
  assert.deepEqual(lireReglagesPaiement({ delaiPaiementJours: 0, seuilEcheancePaiementJours: 0 }), { delaiPaiementJours: 0, seuilEcheancePaiementJours: 0 });
  assert.deepEqual(lireReglagesPaiement({ delaiPaiementJours: 365, seuilEcheancePaiementJours: 365 }), { delaiPaiementJours: 365, seuilEcheancePaiementJours: 365 });
  assert.deepEqual(lireReglagesPaiement({ delaiPaiementJours: 45, seuilEcheancePaiementJours: 60, tauxAcompteDefaut: 30 }), { delaiPaiementJours: 45, seuilEcheancePaiementJours: 60 });
});

// B1 : « jamais de repli sur la date de la facture » ni sur un délai inventé. Écarte : un délai manquant ou illisible remplacé
// par 30 (défaut du serveur) ou par 0 (comportement d'avant le lot) ; un délai en texte (« 30 ») accepté ; un décimal arrondi ;
// une borne dépassée acceptée ; une réponse d'erreur ({ error }) ou non JSON lue comme des réglages.
test('réglages de paiement illisibles : délai absent, vide, en texte, décimal, négatif ou au-delà de 365, ou réponse qui n’est pas un objet de réglages : rien (null)', () => {
  for (const delai of [undefined, null, '', '30', 30.5, -1, 366, Number.NaN, true]) {
    assert.equal(lireReglagesPaiement({ delaiPaiementJours: delai, seuilEcheancePaiementJours: null }), null, `délai ${JSON.stringify(delai) ?? 'absent'}`);
  }
  for (const reponse of [null, undefined, {}, [], 'réglages', 30, { error: 'Lecture des réglages de l’échéance de paiement impossible.' }]) {
    assert.equal(lireReglagesPaiement(reponse), null, JSON.stringify(reponse) ?? 'undefined');
  }
});

// B1 : « Seuil illisible : aucun avertissement. » Le cadrage ne dit pas si le délai reste alors utilisable (question posée à
// Claude Code) : le test n'exige que ce que les deux lectures partagent, aucun avertissement et aucun délai autre que celui reçu.
test('réglages de paiement au seuil illisible (texte, décimal, négatif, au-delà de 365, absent) : aucun avertissement, et aucun délai autre que celui reçu', () => {
  for (const seuil of ['10', 10.5, -1, 366, Number.NaN, true, undefined]) {
    const lu = lireReglagesPaiement(seuil === undefined ? { delaiPaiementJours: 30 } : { delaiPaiementJours: 30, seuilEcheancePaiementJours: seuil });
    assert.equal(lu?.seuilEcheancePaiementJours ?? null, null, `seuil ${JSON.stringify(seuil) ?? 'absent'} : aucun seuil retenu`);
    assert.ok(lu === null || lu.delaiPaiementJours === 30, `seuil ${JSON.stringify(seuil) ?? 'absent'} : délai reçu ou rien`);
    assert.equal(avertissementEcheancePaiement('01-12-2026', '31-12-2030', lu?.seuilEcheancePaiementJours), null, `seuil ${JSON.stringify(seuil) ?? 'absent'} : aucun avertissement`);
  }
});

// ---------------------------------------------------------------------------------------------------------------------------
// Libellés du journal d'administration (N2 : mêmes libellés à l'écran et au journal).
// ---------------------------------------------------------------------------------------------------------------------------

// Écarte : les noms techniques affichés au journal ; un seuil vide affiché « null » ou « 0 » ; un zéro affiché « — ».
test('journal d’administration : les deux réglages sous leurs libellés de l’écran ; seuil vide « — », zéro « 0 »', () => {
  assert.equal(CHAMPS_JOURNAL.delaiPaiementJours, 'Délai de paiement par défaut (jours)');
  assert.equal(CHAMPS_JOURNAL.seuilEcheancePaiementJours, 'Seuil d’avertissement de l’échéance de paiement (jours)');
  assert.equal(lisible(null, 'seuilEcheancePaiementJours'), '—');
  assert.equal(lisible(0, 'seuilEcheancePaiementJours'), '0');
  assert.equal(lisible(0, 'delaiPaiementJours'), '0');
  assert.equal(lisible(30, 'delaiPaiementJours'), '30');
});

// ---------------------------------------------------------------------------------------------------------------------------
// Indépendance du fuseau du navigateur (calcul sur le jour écrit, et non sur un instant local).
// ---------------------------------------------------------------------------------------------------------------------------

// Mêmes résultats sous quatre fuseaux du processus, dont Europe/Paris à ses deux changements d'heure de 2027 (28-03 et 31-10).
// Écarte : une date lue à minuit local (new Date('…T00:00:00') : la veille sous un fuseau à l'est d'UTC, 26-03-2027 au lieu du
// 27-03-2027 sous Europe/Paris, délai 0) ; un ajout de jours en heure locale (setDate) sur un instant UTC, qui recule d'un jour
// au passage à l'heure d'été (27-03-2027 au lieu du 28-03-2027 sous Europe/Paris) ; un écart compté sans arrondi (Math.floor
// d'un jour de 23 heures).
test('échéance préremplie et avertissement identiques sous Pacific/Gambier, Europe/Paris (changements d’heure compris), Pacific/Kiritimati et America/Los_Angeles', () => {
  const avant = process.env.TZ;
  try {
    for (const fuseau of ['Pacific/Gambier', 'Europe/Paris', 'Pacific/Kiritimati', 'America/Los_Angeles']) {
      process.env.TZ = fuseau;
      assert.equal(echeancePreremplie('27-03-2027', 0), '27-03-2027', `${fuseau} : délai 0`);
      assert.equal(echeancePreremplie('27-03-2027', 1), '28-03-2027', `${fuseau} : passage à l’heure d’été`);
      assert.equal(echeancePreremplie('28-03-2027', 1), '29-03-2027', `${fuseau} : lendemain du passage à l’heure d’été`);
      assert.equal(echeancePreremplie('30-10-2027', 1), '31-10-2027', `${fuseau} : passage à l’heure d’hiver`);
      assert.equal(echeancePreremplie('15-03-2027', 30), '14-04-2027', `${fuseau} : 30 jours à cheval sur le changement d’heure`);
      assert.equal(echeancePreremplie('15-10-2027', 30), '14-11-2027', `${fuseau} : 30 jours à cheval sur l’heure d’hiver`);
      assert.equal(avertissementEcheancePaiement('27-03-2027', '29-03-2027', 1), avertissement('2 jours', '1 jour'), `${fuseau} : écart sur le passage à l’heure d’été`);
      assert.equal(avertissementEcheancePaiement('27-03-2027', '28-03-2027', 0), avertissement('1 jour', '0 jour'), `${fuseau} : un jour de 23 heures`);
      assert.equal(avertissementEcheancePaiement('30-10-2027', '31-10-2027', 1), null, `${fuseau} : un jour de 25 heures`);
    }
  } finally {
    if (avant === undefined) delete process.env.TZ;
    else process.env.TZ = avant;
  }
});
