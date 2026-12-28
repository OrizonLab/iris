import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// Ce module se charge sous tsx --test : lib/conservationJournal.ts n'importe ni api.ts ni import.meta.env, introuvable ici. Son
// import seul le prouve.
import {
  AIDE_CONSERVATION_COMPTES_RENDUS, AIDE_CONSERVATION_SANS_LIEN, AVERTISSEMENT_REDUCTION_COMPTES_RENDUS, AVERTISSEMENT_REDUCTION_SANS_LIEN,
  CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MAX, CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MIN, CONSERVATION_SANS_LIEN_ANS_MAX, CONSERVATION_SANS_LIEN_ANS_MIN,
  LIBELLE_CONSERVATION_COMPTES_RENDUS, LIBELLE_CONSERVATION_SANS_LIEN, LIBELLES_TYPES_JOURNAL, texteConservationJournal, texteDureeComptesRendusEnregistree,
  texteDureeSansLienEnregistree, texteReductionConservation, TYPE_JOURNAL_GEL, TYPES_JOURNAL_RESERVES_SUPER_ADMIN,
} from '../src/lib/conservationJournal.ts';
import { CHAMPS_JOURNAL } from '../src/lib/journalAdministration.ts';
// Lot C-b : bibliothèque du bloc « Gel en cas de litige » (« Interfaces fixées » : « sans import d'api.ts ») ; son import seul, sous
// tsx --test, le prouve.
import {
  AIDE_GELS, AUCUN_GEL, BOUTON_GELER, BOUTON_LEVER, CONFIRMATION_LEVEE, LIBELLE_CLIENTS_DESACTIVES, LIBELLE_MOTIF_GEL, TITRE_GELS, texteGelPose,
} from '../src/lib/gelsConservation.ts';

// Lot « Date de clôture de l'exercice » (cadrage v3, § 3 ; NV5 du contrôle de cohérence) : le type SOCIETE trace aussi l'exercice
// comptable ; il se nomme « identité et exercice comptable de la société » dans la phrase de conservation (choix par défaut, à
// confirmer), au lieu de « identité de la société ».
//
// NC-2 (issue #809 : avis de l'expert-comptable du 06-12-2026 ; réponse de Nelson « QC3 : A » du 06-12-2026, option « gardées
// au moins six ans » ; cadrage v2, critère 5 ; contrat, section 2). Durée : dix ans (avis de l'expert-comptable du 06-12-2026
// sur la PR #811 : LPF art. L102 B, I, al. 1, rédaction issue de l'art. 36 de la loi n° 2026-534 du 25-06-2026). L'en-tête du
// journal des paramètres et des droits annonce la durée réglée et les types qui tracent un référentiel de facturation,
// conservés dix ans, et l'avertissement du réglage la même durée ; l'écran lit ces types et cette durée dans la réponse de
// GET /api/journal-administration (typesReferentielsFacturation, conservationReferentielsAns) au lieu de les écrire en dur.
// Libellés exacts : choix par défaut, à confirmer (cadrage v2, section 2, « Écran »), avec l'apostrophe typographique du
// composant.
//
// E6 (2) (réserve R4 de #815 ; avis de l'expert-comptable du 12-12-2026 sur #846, point 3, option (c) ; réponse de Nelson
// « E6: ok » du 13-12-2026 ; cadrage du lot, périmètre 3, et choix C5 : l'API ne change pas, seul le texte de l'écran nomme le
// point de départ) : la phrase d'en-tête et l'avertissement du réglage disent que ces entrées sont conservées dix ans après la
// clôture de l'exercice qui les contient, et l'en-tête qu'elles ne sont pas supprimées tant que cet exercice n'est pas connu
// (date de clôture non renseignée dans le bloc « Exercice comptable » de la page Société, ou entrée antérieure au premier
// exercice ; libellé : choix par défaut, à confirmer, N9 du contrôle du cadrage).
//
// Petit lot « Conservation : la date la plus tardive » (option (d) de l'erratum E-1 de l'avis de l'expert-comptable du 17-12-2026
// sur #942 ; réponse de Nelson du 17-12-2026, « Oui, la date la plus tardive » ; cadrage du petit lot, périmètre 3, et choix par
// défaut, à confirmer, C1) : le point de départ devient « dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive,
// depuis la clôture de l'exercice qui les contient (obligation fiscale) », texte du cadrage écrit ici avec l'apostrophe
// typographique de l'écran ; l'avertissement du réglage reprend le même point de départ. Le repli sans exercice connu ne change
// pas. Lectures écartées : l'ancien point de départ, « après la clôture de l'exercice qui les contient », qui ne nomme que la
// clôture ; le 31-12 seul.

//
// Lot « trace d'un gel gardée cinq ans » (QN-964-1 ; réponse de Nelson du 21-12-2026, « Cinq ans, gardée pendant le gel » ; cadrage
// du lot, compléments B2 et B6, textes fixés mot pour mot, et N5) : l'en-tête et l'avertissement du réglage disent aussi que les
// entrées d'un gel en cas de litige sont gardées la durée des données sans lien comptable (conservationSansLienComptableAns, lue de
// l'API), comptée depuis le 31-12 de leur année, et tant que le client est gelé ; texteConservationJournal et
// texteReductionConservation prennent cette durée en dernier argument. Valeurs choisies pour que la durée des référentiels (ans)
// et celle de la trace (ansSansLien) diffèrent toujours : une phrase qui prendrait l'une pour l'autre ne passe pas.

const PROTEGES = ['SOCIETE', 'PARAMETRES', 'MAIN_OEUVRE', 'CONSERVATION_JOURNAL'];
// Point de départ des dix ans, au mot près (cadrage du petit lot (d), C1).
const DEPART = 'comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient';
const SANS_EXERCICE = 'tant que cet exercice n’est pas connu (date de clôture non renseignée dans le bloc « Exercice comptable » de la page Société, ou entrée antérieure au premier exercice), elles ne sont pas supprimées.';
// Phrase des entrées d'un gel (cadrage QN-964-1, B2), écrite avec la durée sans lien comptable reçue de l'API. Accord du participe
// (tranché par Claude Code le 21-12-2026) : « un an compté » au singulier, « N ans comptés » de deux à cinq ; l'accord est donné
// explicitement par chaque attendu, et non déduit ici de la durée.
const phraseGel = (duree: string, comptes = 'comptés') => `Les entrées d’un gel en cas de litige sont conservées ${duree} ${comptes} depuis le 31-12 de leur année, et jamais supprimées tant que le client est gelé.`;
const phrase = (jours: number, noms: string, duree: string, dureeGel = 'cinq ans', comptesGel = 'comptés') =>
  `Les entrées sont conservées ${jours} jours, sauf celles qui tracent un référentiel de facturation (${noms}), conservées ${duree} ${DEPART} (obligation fiscale) ; ${SANS_EXERCICE} ${phraseGel(dureeGel, comptesGel)}`;

// Lectures écartées : les libellés du filtre tels quels (« Paramètres (marge, acompte, alertes, destinataires, cas de TVA à 0 %,
// codes d’unité) », « Mains d’œuvre (prix de vente) », majuscule initiale) ; une liste écrite en dur, indépendante des types
// reçus ; la durée en chiffres (« 10 ans ») ; six ans, l'ancienne durée, écrits en dur (la durée reçue est reprise : sept ans pour 7) ;
// E6 (2) : dix ans sans point de départ (l'ancienne phrase, « conservées dix ans (obligation fiscale). »), ou sans le repli quand
// l'exercice n'est pas connu. Petit lot (d) : « conservées dix ans après la clôture de l’exercice qui les contient », la phrase
// d'E6 (2), qui ne nomme pas le 31-12 de l'année. Lot QN-964-1 (B2) : la phrase est suivie de celle des entrées d'un gel, avec la
// durée sans lien comptable reçue (cinq ans à l'installation, trois ans ici pour la distinguer des dix ans et des cinq ans).
// Lectures écartées : la phrase du gel absente ; la durée des référentiels (dix ans) reprise pour le gel ; cinq ans écrits en dur.
test('l’en-tête du journal annonce la durée réglée et les quatre types protégés, nommés dans l’ordre reçu de l’API, conservés dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient (obligation fiscale), et jamais supprimés tant que cet exercice n’est pas connu, puis les entrées d’un gel, conservées la durée sans lien comptable reçue et tant que le client est gelé (QN-964-1)', () => {
  assert.equal(
    texteConservationJournal(60, PROTEGES, 10, 5),
    'Les entrées sont conservées 60 jours, sauf celles qui tracent un référentiel de facturation (identité et exercice comptable de la société, paramètres, mains d’œuvre, conservation du journal), conservées dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient (obligation fiscale) ; tant que cet exercice n’est pas connu (date de clôture non renseignée dans le bloc « Exercice comptable » de la page Société, ou entrée antérieure au premier exercice), elles ne sont pas supprimées. Les entrées d’un gel en cas de litige sont conservées cinq ans comptés depuis le 31-12 de leur année, et jamais supprimées tant que le client est gelé.',
  );
  assert.ok(!texteConservationJournal(60, PROTEGES, 10, 5).includes('après la clôture'), 'plus de point de départ à la seule clôture de l’exercice');
  assert.equal(texteConservationJournal(90, PROTEGES, 10, 5), phrase(90, 'identité et exercice comptable de la société, paramètres, mains d’œuvre, conservation du journal', 'dix ans'), 'durée réglée reprise telle quelle');
  assert.equal(texteConservationJournal(90, PROTEGES, 7, 5), phrase(90, 'identité et exercice comptable de la société, paramètres, mains d’œuvre, conservation du journal', 'sept ans'), 'durée des types protégés reprise de l’API');
  assert.equal(texteConservationJournal(90, PROTEGES, 10, 3), phrase(90, 'identité et exercice comptable de la société, paramètres, mains d’œuvre, conservation du journal', 'dix ans', 'trois ans'), 'durée de la trace d’un gel reprise de l’API');
  // Ordre reçu, et seuls les types reçus.
  assert.equal(texteConservationJournal(60, ['CONSERVATION_JOURNAL', 'SOCIETE'], 10, 5), phrase(60, 'conservation du journal, identité et exercice comptable de la société', 'dix ans'));
  assert.equal(texteConservationJournal(45, ['MAIN_OEUVRE'], 10, 5), phrase(45, 'mains d’œuvre', 'dix ans'));
});

// Sous-lot I-2b-1 (arrêté des commissions ; cadrage d'I-2b, version 3, § 4 : « Journal REMUNERATION et PRIME_COMMERCIAL : dix ans,
// règle (d) » ; R-C6) : l'en-tête nomme les types de la rémunération des commerciaux que rend l'API (typesRemuneration, cinquième
// argument), gardés comme les référentiels de facturation : dix ans comptés depuis la plus tardive du 31-12 de leur année et de la
// clôture de l'exercice, jamais supprimés sans exercice connu. Texte exact non fixé par le cadrage : le test en vérifie le sens,
// et non les mots. La phrase qui les nomme doit suivre celle des référentiels, avant celle du gel : placée après celle du gel, son
// « de même » renvoie à la règle du gel (durée des données sans lien comptable, cinq ans ici, et tant que le client est gelé), ce
// qui est inexact. Valeurs : sept ans pour les référentiels et trois ans pour le gel, pour que les deux règles diffèrent. Lectures
// écartées : la rémunération absente de l'en-tête ; ses types nommés par leur code ; la phrase rattachée à la règle du gel ; la
// phrase des référentiels ou celle du gel modifiées ; un en-tête changé quand l'API ne rend aucun type de la rémunération.
test('l’en-tête nomme les types de la rémunération des commerciaux reçus de l’API, rattachés à la règle des référentiels de facturation et non à celle du gel ; sans type reçu, l’en-tête est inchangé (I-2b-1)', () => {
  const remuneration = ['REMUNERATION', 'PRIME_COMMERCIAL'];
  const noms = 'identité et exercice comptable de la société, paramètres, mains d’œuvre, conservation du journal';
  const texte = texteConservationJournal(60, PROTEGES, 7, 3, remuneration);
  const referentiels = `Les entrées sont conservées 60 jours, sauf celles qui tracent un référentiel de facturation (${noms}), conservées sept ans ${DEPART} (obligation fiscale) ; ${SANS_EXERCICE}`;
  const gel = phraseGel('trois ans');
  assert.ok(texte.startsWith(referentiels), `phrase des référentiels inchangée, en tête :\n${texte}`);
  assert.ok(texte.includes(gel), `phrase du gel inchangée :\n${texte}`);
  assert.ok(texte.includes('rémunération commerciale, prime mensuelle d’un commercial'), `types de la rémunération nommés dans l’ordre reçu :\n${texte}`);
  assert.doesNotMatch(texte, /REMUNERATION|PRIME_COMMERCIAL/, 'aucun code de type');
  const rang = texte.indexOf('rémunération commerciale');
  assert.ok(rang > referentiels.length - 1, 'la rémunération suit la phrase des référentiels');
  assert.ok(rang < texte.indexOf(gel), `la rémunération précède la phrase du gel, dont la règle n’est pas la sienne :\n${texte}`);
  // Ordre reçu, et seuls les types reçus.
  const prime = texteConservationJournal(60, PROTEGES, 7, 3, ['PRIME_COMMERCIAL']);
  assert.ok(prime.includes('prime mensuelle d’un commercial') && !prime.includes('rémunération commerciale'), prime);
  // Sans type reçu (liste vide ou absente) : l'en-tête d'avant le lot.
  assert.equal(texteConservationJournal(60, PROTEGES, 7, 3, []), phrase(60, noms, 'sept ans', 'trois ans'));
  assert.equal(texteConservationJournal(60, PROTEGES, 7, 3), phrase(60, noms, 'sept ans', 'trois ans'));
});

// Lecture écartée : la phrase à rallonge avec une parenthèse vide quand l'API ne rend aucun type protégé. Lot QN-964-1 (B2) : « sans
// type protégé : « Les entrées sont conservées {jours} jours. » suivi de la même phrase » du gel. Lectures écartées : la phrase du gel
// omise sans type protégé ; la durée des référentiels reprise pour le gel.
test('sans type protégé reçu, l’en-tête garde la phrase d’avant NC-2, suivie de celle des entrées d’un gel (QN-964-1)', () => {
  assert.equal(texteConservationJournal(60, [], 10, 5), 'Les entrées sont conservées 60 jours. Les entrées d’un gel en cas de litige sont conservées cinq ans comptés depuis le 31-12 de leur année, et jamais supprimées tant que le client est gelé.');
  assert.equal(texteConservationJournal(90, [], 1, 4), `Les entrées sont conservées 90 jours. ${phraseGel('quatre ans')}`);
});

// Lot QN-964-1 (N3 : la trace suit le réglage des données sans lien comptable, de un à cinq ans) : la durée du gel, en lettres,
// pour chaque valeur admise par l'API, dans l'en-tête et dans l'avertissement du réglage, avec l'accord du participe tranché par
// Claude Code le 21-12-2026 (« un an compté », « N ans comptés » de deux à cinq ; fonction comptesDepuis). Lectures écartées : la
// durée en chiffres ; « un ans » ; une durée figée ; « un an comptés » (pluriel figé) ; « deux ans compté » (singulier figé).
test('la durée des entrées d’un gel s’écrit en lettres, de un à cinq ans, « compté » pour un an et « comptés » au-delà, dans l’en-tête et dans l’avertissement du réglage (QN-964-1)', () => {
  for (const [ans, duree, comptes] of [[1, 'un an', 'compté'], [2, 'deux ans', 'comptés'], [3, 'trois ans', 'comptés'], [4, 'quatre ans', 'comptés'], [5, 'cinq ans', 'comptés']] as const) {
    assert.ok(texteConservationJournal(30, ['SOCIETE'], 10, ans).endsWith(` ${phraseGel(duree, comptes)}`), `${duree}, en-tête`);
    assert.ok(texteConservationJournal(30, [], 10, ans).endsWith(` ${phraseGel(duree, comptes)}`), `${duree}, en-tête sans type protégé`);
    assert.ok(texteReductionConservation(10, ans).includes(`celles d’un gel en cas de litige restent conservées ${duree} ${comptes} depuis le 31-12 de leur année, et tant que le client est gelé.`), `${duree}, avertissement`);
  }
  for (const ans of [1, 2, 3, 4, 5]) {
    for (const texte of [texteConservationJournal(30, ['SOCIETE'], 10, ans), texteReductionConservation(10, ans)]) {
      assert.doesNotMatch(texte, /\b\d+ ans?\b|\bun ans\b/, texte);
    }
  }
});

// Lectures écartées : « un ans » ; un nombre en chiffres de un à dix ; un nombre en lettres au-delà de dix.
test('la durée des types protégés s’écrit en lettres de un à dix ans, « an » au singulier pour un, et en chiffres au-delà', () => {
  const enLettres = ['un an', 'deux ans', 'trois ans', 'quatre ans', 'cinq ans', 'six ans', 'sept ans', 'huit ans', 'neuf ans', 'dix ans'];
  enLettres.forEach((duree, rang) => {
    assert.equal(texteConservationJournal(30, ['SOCIETE'], rang + 1, 5), phrase(30, 'identité et exercice comptable de la société', duree), duree);
  });
  assert.equal(texteConservationJournal(30, ['SOCIETE'], 11, 5), phrase(30, 'identité et exercice comptable de la société', '11 ans'));
  assert.equal(texteConservationJournal(30, ['SOCIETE'], 12, 5), phrase(30, 'identité et exercice comptable de la société', '12 ans'));
});

// Contrat, section 2 : « un type inconnu de la table → son libellé du filtre (LIBELLES_TYPES_JOURNAL) en minuscule initiale, ou à
// défaut son code ». Lectures écartées : le type inconnu omis de la phrase ; son libellé du filtre avec sa majuscule ; un code
// inconnu remplacé par un texte vide.
test('un type protégé que la phrase ne connaît pas se nomme par son libellé du filtre « Type » en minuscule initiale, ou à défaut par son code', () => {
  assert.equal(texteConservationJournal(60, ['SOCIETE', 'INTERVENANT', 'COMPTE'], 10, 5), phrase(60, 'identité et exercice comptable de la société, fiche intervenant, droits d’un compte', 'dix ans'));
  assert.equal(texteConservationJournal(60, ['MAIN_OEUVRE', 'NOUVEAU_TYPE'], 10, 5), phrase(60, 'mains d’œuvre, NOUVEAU_TYPE', 'dix ans'));
});

// Ancien texte, devenu faux : « Réduire la durée supprime aussitôt les entrées plus anciennes. La durée conforme au RGPD reste à
// faire valider par le cabinet juridique. » La durée est celle que rend l'API (conservationReferentielsAns), écrite en lettres
// comme dans l'en-tête. Lectures écartées : une durée écrite en dur dans l'avertissement (« dix ans » pour 7 ou pour 1, ou six
// ans, l'ancienne durée) ; la durée en chiffres ; « un ans ».
// E6 (2) : la durée se compte depuis la clôture de l'exercice qui contient l'entrée ; depuis le petit lot (d), depuis le 31-12 de
// l'année de l'entrée ou, si elle est plus tardive, depuis cette clôture (même point de départ que l'en-tête). Lectures écartées :
// l'ancien texte, « restent conservées dix ans. », sans point de départ ; celui d'E6 (2), « après la clôture de l’exercice qui les
// contient », qui ne nomme pas le 31-12. Lot QN-964-1 (B2, texte fixé mot pour mot) : l'avertissement dit aussi que les entrées d'un
// gel restent conservées la durée sans lien comptable rendue par l'API (texteReductionConservation(ans, ansSansLien)), comptée depuis
// le 31-12 de leur année, et tant que le client est gelé. Lectures écartées : la réduction annoncée comme supprimant aussi les
// entrées d'un gel ; la durée des référentiels reprise pour le gel (« dix ans » au lieu de « cinq ans ») ; une durée du gel écrite
// en dur (trois ans pour 3).
const reduction = (duree: string, dureeGel = 'cinq ans', comptesGel = 'comptés') =>
  `Réduire la durée supprime aussitôt les autres entrées plus anciennes ; celles qui tracent un référentiel de facturation restent conservées ${duree} ${DEPART} ; celles d’un gel en cas de litige restent conservées ${dureeGel} ${comptesGel} depuis le 31-12 de leur année, et tant que le client est gelé. La durée conforme au RGPD reste à faire valider par le cabinet juridique.`;
test('l’avertissement du réglage dit que la réduction ne supprime que les autres entrées, celles des référentiels de facturation restant conservées la durée rendue par l’API comptée depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient, et celles d’un gel la durée sans lien comptable rendue par l’API, et tant que le client est gelé : dix ans pour 10, sept ans pour 7, cinq ou trois ans pour le gel (QN-964-1)', () => {
  assert.equal(
    texteReductionConservation(10, 5),
    'Réduire la durée supprime aussitôt les autres entrées plus anciennes ; celles qui tracent un référentiel de facturation restent conservées dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient ; celles d’un gel en cas de litige restent conservées cinq ans comptés depuis le 31-12 de leur année, et tant que le client est gelé. La durée conforme au RGPD reste à faire valider par le cabinet juridique.',
  );
  assert.equal(texteReductionConservation(7, 5), reduction('sept ans'), 'durée reprise de l’API, et non écrite en dur');
  assert.equal(texteReductionConservation(1, 5), reduction('un an'), '« an » au singulier pour un');
  assert.equal(texteReductionConservation(12, 5), reduction('12 ans'), 'en chiffres au-delà de dix');
  assert.equal(texteReductionConservation(10, 3), reduction('dix ans', 'trois ans'), 'durée du gel reprise de l’API, distincte de celle des référentiels');
  // I-2b-1 : les types de la rémunération reçus de l'API sont nommés parmi les entrées gardées ; sans type reçu, texte inchangé.
  const avecRemuneration = texteReductionConservation(10, 5, ['REMUNERATION', 'PRIME_COMMERCIAL']);
  assert.ok(avecRemuneration.includes('depuis la clôture de l’exercice qui les contient ; celles de la rémunération des commerciaux (rémunération commerciale, prime mensuelle d’un commercial) de même ; celles d’un gel'), avecRemuneration);
  assert.equal(texteReductionConservation(10, 5, []), texteReductionConservation(10, 5));
});

// Accord du participe de la phrase du gel (décision de Claude Code du 21-12-2026, sur le point remonté par le rédacteur des tests :
// « un an compté » au singulier, « N ans comptés » de deux à cinq, comme à l'onglet « Conservation »), prouvé par les textes
// entiers des deux fonctions du journal. Valeurs : un an et deux ans pour le gel, avec une durée des référentiels de dix ou sept
// ans (toujours au pluriel) pour que l'accord du gel ne puisse pas venir de l'autre durée. Lectures écartées (mutants) : le pluriel
// figé (« un an comptés », texte d'avant la décision) ; le singulier figé (« deux ans compté ») ; l'accord tiré de la durée des
// référentiels (« un an comptés » pour (10, 1)) ; l'accord appliqué aussi aux référentiels (« dix ans compté »).
test('la trace d’un gel s’accorde dans l’en-tête et dans l’avertissement du réglage : « un an compté » au singulier, « deux ans comptés » au pluriel (QN-964-1)', () => {
  assert.equal(
    texteConservationJournal(60, [], 10, 1),
    'Les entrées sont conservées 60 jours. Les entrées d’un gel en cas de litige sont conservées un an compté depuis le 31-12 de leur année, et jamais supprimées tant que le client est gelé.',
  );
  assert.equal(
    texteConservationJournal(60, [], 10, 2),
    'Les entrées sont conservées 60 jours. Les entrées d’un gel en cas de litige sont conservées deux ans comptés depuis le 31-12 de leur année, et jamais supprimées tant que le client est gelé.',
  );
  assert.equal(
    texteConservationJournal(60, ['SOCIETE'], 10, 1),
    'Les entrées sont conservées 60 jours, sauf celles qui tracent un référentiel de facturation (identité et exercice comptable de la société), conservées dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient (obligation fiscale) ; tant que cet exercice n’est pas connu (date de clôture non renseignée dans le bloc « Exercice comptable » de la page Société, ou entrée antérieure au premier exercice), elles ne sont pas supprimées. Les entrées d’un gel en cas de litige sont conservées un an compté depuis le 31-12 de leur année, et jamais supprimées tant que le client est gelé.',
  );
  assert.equal(
    texteReductionConservation(10, 1),
    'Réduire la durée supprime aussitôt les autres entrées plus anciennes ; celles qui tracent un référentiel de facturation restent conservées dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient ; celles d’un gel en cas de litige restent conservées un an compté depuis le 31-12 de leur année, et tant que le client est gelé. La durée conforme au RGPD reste à faire valider par le cabinet juridique.',
  );
  assert.equal(
    texteReductionConservation(10, 2),
    'Réduire la durée supprime aussitôt les autres entrées plus anciennes ; celles qui tracent un référentiel de facturation restent conservées dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient ; celles d’un gel en cas de litige restent conservées deux ans comptés depuis le 31-12 de leur année, et tant que le client est gelé. La durée conforme au RGPD reste à faire valider par le cabinet juridique.',
  );
  assert.equal(texteReductionConservation(7, 1), reduction('sept ans', 'un an', 'compté'), 'référentiels au pluriel, gel au singulier');
  assert.equal(texteConservationJournal(90, PROTEGES, 7, 1), phrase(90, 'identité et exercice comptable de la société, paramètres, mains d’œuvre, conservation du journal', 'sept ans', 'un an', 'compté'), 'référentiels au pluriel, gel au singulier');
  for (const texte of [texteConservationJournal(60, ['SOCIETE'], 10, 1), texteReductionConservation(10, 1)]) assert.ok(!texte.includes('un an comptés'), texte);
  for (const texte of [texteConservationJournal(60, ['SOCIETE'], 10, 2), texteReductionConservation(10, 2)]) assert.ok(!/ans compté(?!s)/.test(texte), texte);
});

// Les libellés sortent de JournalAdministration.tsx (TYPES_JOURNAL) sans changer, sauf celui de SOCIETE : depuis le lot « Date de
// clôture de l'exercice », le type porte aussi l'exercice comptable (cadrage v3, § 3, « le libellé du type SOCIETE devient
// « Société (identité et exercice comptable) », et la phrase de conservation suit » ; C4 du contrôle de cohérence ; choix
// d'affichage, règle 5, choix par défaut, à confirmer). Lecture écartée : « Identité de la société », que l'exercice n'est pas.
// Sous-lot FE-2b-2 (cadrage FE-2b-2 v2 du 13-12-2026, § 2.5, D5 et § 8.3 ; #862, N5) : PARAMETRES, sous lequel s'inscrivent les
// cas de TVA à 0 % et les codes d'unité, se lit « Paramètres (marge, acompte, alertes, destinataires, cas de TVA à 0 %, codes
// d’unité) » ; la phrase de conservation garde « paramètres » (test plus haut, inchangé).
// Lot C-b de la conservation (cadrage, point 9, B5, et « Interfaces fixées » : « LIBELLES_TYPES_JOURNAL.GEL_CONSERVATION = « Gel en cas
// de litige » ») : le nouveau type a son libellé au filtre et dans la colonne. Lecture écartée : le code GEL_CONSERVATION affiché.
// Lot K-6a (location financée ; issue #1049, choix par défaut 2 et 3, à confirmer : libellé « Financeur », changements du
// référentiel journalisés) : le type FINANCEUR se lit « Financeurs des locations ». Lecture écartée : le code FINANCEUR affiché.
// Lot K-6b (N-4 de l'issue #1051, écart E9 du lexique) : « Financeurs des locations financées », le nom du type de contrat
// (« Location financée ») et du titre de la section de l'écran. Lecture écartée : « Financeurs des locations », qui laisse croire
// qu'il s'agit aussi des locations en propre (sous-lot K-6c).
// Lot J-2a (astreintes ; cadrage #1065) : le type ASTREINTE (liste du roulement, proposition, changement de technicien, échange,
// publication et suppression d'une astreinte) se lit « Astreintes ». Lecture écartée : le code ASTREINTE affiché.
test('les libellés des types, au filtre et dans la colonne « Type », sont ceux d’avant NC-2 pour neuf types, SOCIETE se lit « Société (identité et exercice comptable) », PARAMETRES nomme les cas de TVA à 0 % et les codes d’unité (FE-2b-2), GEL_CONSERVATION se lit « Gel en cas de litige » (lot C-b), FINANCEUR « Financeurs des locations financées » (lots K-6a et K-6b) et ASTREINTE « Astreintes » (lot J-2a)', () => {
  assert.deepEqual(LIBELLES_TYPES_JOURNAL, {
    COMPTE: 'Droits d’un compte',
    PARAMETRES: 'Paramètres (marge, acompte, alertes, destinataires, cas de TVA à 0 %, codes d’unité)',
    MODULES: 'Modules',
    REMUNERATION: 'Rémunération commerciale',
    PRIME_COMMERCIAL: 'Prime mensuelle d’un commercial',
    SOCIETE: 'Société (identité et exercice comptable)',
    CLE_INTEGRATION: 'Clés d’intégration',
    PARTAGE_PLANNING: 'Partage public du planning',
    CONSERVATION_JOURNAL: 'Conservation du journal',
    MAIN_OEUVRE: 'Mains d’œuvre (prix de vente)',
    INTERVENANT: 'Fiche intervenant',
    GEL_CONSERVATION: 'Gel en cas de litige',
    FINANCEUR: 'Financeurs des locations financées',
    ASTREINTE: 'Astreintes',
  });
});

test('les textes de la conservation n’emploient que l’apostrophe typographique', () => {
  for (const texte of [texteConservationJournal(60, PROTEGES, 10, 5), texteConservationJournal(60, ['COMPTE', 'PRIME_COMMERCIAL', 'CLE_INTEGRATION'], 1, 1), texteConservationJournal(60, [], 10, 2), texteReductionConservation(10, 5), texteReductionConservation(1, 1), ...Object.values(LIBELLES_TYPES_JOURNAL)]) {
    assert.ok(!texte.includes('\''), texte);
  }
});

// --- Durées de conservation, lot B : durée des entrées de journal sans lien comptable ---
// Sources : réponse de Nelson du 18-12-2026 (« Oui, toutes les recommandations » : QN-C4 A, cinq ans à l'installation, comptés
// depuis le 31-12 de l'année de l'entrée) ; cadrage du lot B, version 1, périmètre 3 (« entier de 1 à 10 ») et 4 (écran), et
// version 2, point 7 (« Libellés (N11) », libellé cité mot pour mot ci-dessous, avec l'apostrophe typographique de l'écran) ;
// avis de l'expert-comptable du 18-12-2026 sur #955 : réserve RB-955-1 (plafond ramené à 5 ans, choix par défaut, à confirmer) et
// note N-955-4 (textes de l'aide et de l'avertissement, cités mot pour mot ci-dessous avec l'apostrophe typographique de l'écran).

// Cadrage v1, périmètre 3 (« entier de 1 à 10, sinon 400 »), plafond ramené à 5 ans par la réserve RB-955-1 (« aucune source lue
// ne justifie plus de cinq ans pour ces entrées sans lien comptable »). Les bornes du champ sont celles de l'API. Lectures
// écartées : un champ de 0 à 5 ; le plafond de 10 ans d'avant la réserve (le navigateur laisserait passer 6 à 10, que l'API refuse).
test('le champ de la durée sans lien comptable est borné de 1 à 5 ans, comme l’API (réserve RB-955-1)', () => {
  assert.deepEqual([CONSERVATION_SANS_LIEN_ANS_MIN, CONSERVATION_SANS_LIEN_ANS_MAX], [1, 5]);
});

// Cadrage v2, point 7 : « Conservation des entrées de journal sans lien comptable (années) ». Lecture écartée : le libellé de la
// version 1, « Conservation des données sans lien comptable (années) », que N11 a remplacé (ce sont des entrées de journal, et non
// des données).
test('le libellé du champ est celui du cadrage (v2, point 7) : « Conservation des entrées de journal sans lien comptable (années) »', () => {
  assert.equal(LIBELLE_CONSERVATION_SANS_LIEN, 'Conservation des entrées de journal sans lien comptable (années)');
  assert.ok(!LIBELLE_CONSERVATION_SANS_LIEN.includes('données'), 'plus « données » (N11)');
});

// Note N-955-4 de l'avis de l'expert-comptable sur #955 (point 5 b : « « gardées dix ans » simplifie la règle (d) : je propose la
// phrase déjà employée par texteReductionConservation ») : aide mot pour mot. Lectures écartées : l'aide du cadrage v2, point 7
// (« … : comptés depuis le 31-12 de l’année de l’entrée. Les entrées liées à la comptabilité sont gardées dix ans (règle
// légale). … »), dont les dix ans n'avaient pas de point de départ ; un point de départ des dix ans autre que celui de l'en-tête
// et de l'avertissement du journal (DEPART : le 31-12 seul, ou la seule clôture de l'exercice) ; l'aide de la version 1, qui
// nommait encore les « interventions sans facture émise » (reportées au lot C) ; une aide qui laisserait croire qu'une fiche, une
// pièce ou une intervention peut être supprimée. Lot C-a (N-B2 A, règle 2 du cadrage) : l'historique d'une chaîne d'interventions
// sans facture ni avoir émis suit cette durée, une fois la chaîne close, comptée depuis sa dernière activité ; aucun compte rendu
// n'est supprimé par cette durée (les comptes rendus signés suivent leur propre règle). Lecture écartée : l'aide d'avant le lot
// C-a, qui ne nommait pas les interventions ; une durée comptée depuis l'entrée pour une chaîne d'interventions. Lot QN-964-1 (B6,
// texte fixé mot pour mot) : l'aide cite les entrées d'un gel en cas de litige, jamais supprimées tant que le client est gelé, avant
// les deux-points ; la suite est inchangée. Lectures écartées : l'aide d'avant le lot, muette sur les entrées d'un gel ; les entrées
// d'un gel citées sans la garde du gel.
test('l’aide du champ est celle de la note N-955-4, complétée par les lots C-a et QN-964-1 : entrées concernées (chaîne d’interventions sans pièce émise, une fois close, depuis sa dernière activité ; entrées d’un gel en cas de litige, jamais supprimées tant que le client est gelé), durée comptée depuis le 31-12 de l’année, entrées liées à la comptabilité gardées dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient, aucune fiche, pièce, intervention ni aucun compte rendu supprimé', () => {
  assert.equal(
    AIDE_CONSERVATION_SANS_LIEN,
    'Désactivations et réactivations de fiches clients, passages de la génération des visites, historique d’une chaîne d’interventions sans facture ni avoir émis, une fois close, entrées d’un gel en cas de litige (jamais supprimées tant que le client est gelé) : durée comptée depuis le 31-12 de l’année de l’entrée (de la dernière activité, pour une chaîne d’interventions). Les entrées liées à la comptabilité sont gardées dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient (règle légale). Aucune fiche, pièce, intervention ni aucun compte rendu n’est supprimé.',
  );
  assert.ok(AIDE_CONSERVATION_SANS_LIEN.includes('entrées d’un gel en cas de litige (jamais supprimées tant que le client est gelé)'), 'QN-964-1 : entrées d’un gel citées, avec la garde du gel');
  assert.ok(AIDE_CONSERVATION_SANS_LIEN.includes(`gardées dix ans ${DEPART} (règle légale)`), 'même point de départ des dix ans que l’en-tête et l’avertissement du journal');
  assert.ok(!AIDE_CONSERVATION_SANS_LIEN.includes('gardées dix ans (règle légale)'), 'plus de dix ans sans point de départ (N-955-4)');
  assert.ok(AIDE_CONSERVATION_SANS_LIEN.includes('chaîne d’interventions sans facture ni avoir émis, une fois close'), 'lot C-a : chaîne close sans pièce émise');
});

// Note N-955-4 : avertissement mot pour mot, sous l'aide du champ. Lectures écartées : l'ancien texte, « Réduire la durée supprime
// aussitôt les entrées devenues plus anciennes. La durée conforme au RGPD reste à faire valider par le cabinet juridique. », qui ne
// disait ni quelles entrées (il laissait croire que les entrées liées à la comptabilité partaient aussi) ni par rapport à quoi ;
// l'avertissement de la durée du journal des paramètres (texteReductionConservation : « les autres entrées », référentiels de
// facturation), repris par erreur ; un avertissement sans la réserve RGPD.
test('l’avertissement du réglage sans lien comptable est celui de la note N-955-4 : seules les entrées sans lien comptable devenues plus anciennes que la nouvelle durée sont supprimées, durée RGPD à faire valider', () => {
  assert.equal(
    AVERTISSEMENT_REDUCTION_SANS_LIEN,
    'Réduire la durée supprime aussitôt les entrées sans lien comptable devenues plus anciennes que la nouvelle durée. La durée conforme au RGPD reste à faire valider par le cabinet juridique.',
  );
  assert.notEqual(AVERTISSEMENT_REDUCTION_SANS_LIEN, 'Réduire la durée supprime aussitôt les entrées devenues plus anciennes. La durée conforme au RGPD reste à faire valider par le cabinet juridique.', 'ancien texte');
  for (const ans of [1, 5, 10]) assert.notEqual(AVERTISSEMENT_REDUCTION_SANS_LIEN, texteReductionConservation(ans, 5), 'pas l’avertissement du journal des paramètres');
});

// Libellé du champ au journal des paramètres (CHAMPS_JOURNAL ; cadrage v1, périmètre 4, « Conservation des données sans lien
// comptable (années) », dont la version 2, point 7, remplace « données » par « entrées de journal » pour le champ). Le texte exact
// de ce libellé après N11 n'est pas écrit au cadrage (question posée à Claude Code) : seuls sont prouvés ici ce que toutes les
// lectures partagent. Lectures écartées : le code du champ affiché tel quel ; « données », que N11 a retiré ; une unité absente.
test('au journal des paramètres, le champ de la durée sans lien comptable se lit en français, en années, sans « données »', () => {
  const libelle = CHAMPS_JOURNAL.conservationSansLienComptableAns;
  assert.ok(libelle, 'libellé présent');
  assert.match(libelle, /^Conservation des entrées (de journal )?sans lien comptable \(années\)$/);
  assert.ok(!libelle.includes('données'));
});

// Message après l'enregistrement (texte non écrit au cadrage : choix du code, éprouvé ici et dans journal-administration.spec.ts).
// Même écriture des durées que l'en-tête du journal, pour chaque durée admise (1 à 5 ans). Lectures écartées : « un ans » ; la
// durée en chiffres ; la valeur envoyée au lieu de celle que rend l'API (l'écran passe la réponse).
test('le message d’enregistrement écrit la durée en lettres, « an » au singulier pour un, de un à cinq ans', () => {
  assert.equal(texteDureeSansLienEnregistree(1), 'Conservation des entrées sans lien comptable : un an.');
  assert.equal(texteDureeSansLienEnregistree(2), 'Conservation des entrées sans lien comptable : deux ans.');
  assert.equal(texteDureeSansLienEnregistree(3), 'Conservation des entrées sans lien comptable : trois ans.');
  assert.equal(texteDureeSansLienEnregistree(4), 'Conservation des entrées sans lien comptable : quatre ans.');
  assert.equal(texteDureeSansLienEnregistree(5), 'Conservation des entrées sans lien comptable : cinq ans.');
});

test('les textes de la durée sans lien comptable n’emploient que l’apostrophe typographique', () => {
  for (const texte of [LIBELLE_CONSERVATION_SANS_LIEN, AIDE_CONSERVATION_SANS_LIEN, AVERTISSEMENT_REDUCTION_SANS_LIEN, CHAMPS_JOURNAL.conservationSansLienComptableAns, texteDureeSansLienEnregistree(1), texteDureeSansLienEnregistree(5)]) {
    assert.ok(!texte.includes('\''), texte);
  }
});

// --- Durées de conservation, lot C-a : durée supplémentaire des comptes rendus signés ---
// Sources : réponse de Nelson du 18-12-2026 (« Oui, toutes les recommandations » : QN-C3 A, durée supplémentaire réglable, aucune à
// l'installation) ; cadrage du lot C-a, section 4 (« Onglet « Journal » : champ « Durée supplémentaire des comptes rendus signés
// (années) », super administrateur seulement, comme le réglage voisin ; libellé du journal pour le champ ») et choix C7 (« 0 à 10
// ans (borne haute : durée de la garantie décennale) »). Aide, avertissement et message d'enregistrement : textes non écrits au
// cadrage, choix du code, éprouvés ici et dans conservation-comptes-rendus.spec.ts.

// C7 : les bornes du champ sont celles de l'API (0 à 10). Lectures écartées : un champ de 1 à 10 (0, valeur d'installation, ne se
// rétablirait pas) ; une borne haute autre que 10.
test('le champ de la durée supplémentaire des comptes rendus signés est borné de 0 à 10 ans, comme l’API (C7)', () => {
  assert.deepEqual([CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MIN, CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MAX], [0, 10]);
});

// Cadrage du lot C-a, section 4 : « champ « Durée supplémentaire des comptes rendus signés (années) » » ; lot C-b, point 4 ter (B4
// du contrôle) : « « comptes rendus » au lieu de « comptes rendus signés » partout où la règle vaut désormais pour tous », la
// durée supplémentaire s'appliquant aussi au compte rendu non signé (QN-962-1 A). Lecture écartée : le libellé de C-a, « signés ».
test('le libellé du champ dit « comptes rendus », et non plus « comptes rendus signés » (lot C-b, B4) : « Durée supplémentaire des comptes rendus (années) »', () => {
  assert.equal(LIBELLE_CONSERVATION_COMPTES_RENDUS, 'Durée supplémentaire des comptes rendus (années)');
});

// Lot C-b, point 4 ter : « libellé du journal, aligné sur celui du champ ». Lectures écartées : le code du champ affiché tel quel ;
// le libellé de C-a (« de conservation des comptes rendus signés »), distinct de celui du champ.
test('au journal des paramètres, le champ de la durée supplémentaire porte le libellé du champ de l’onglet « Journal », sans « signés » (lot C-b)', () => {
  const libelle = CHAMPS_JOURNAL.conservationComptesRendusSupplementAns;
  assert.ok(libelle, 'libellé présent');
  assert.equal(libelle, LIBELLE_CONSERVATION_COMPTES_RENDUS);
  assert.doesNotMatch(libelle, /signé/);
});

// QN-C3 A (la durée s'ajoute à la règle légale, qu'elle ne réduit jamais ; aucune à l'installation) ; lot C-b, point 4 ter : aide et
// avertissement sans « signés » (la règle vaut pour tout compte rendu) ; « l'aide ne dit plus « dix ans » en dur » (la durée
// légale vient de l'API). Texte exact de l'aide non écrit au cadrage : seuls les invariants sont éprouvés ici. Lectures écartées :
// une aide ou un avertissement qui ne viseraient que les comptes rendus signés ; « dix ans » écrit en dur dans l'aide.
test('l’aide et l’avertissement de la durée supplémentaire visent tous les comptes rendus, sans « signés », et l’aide n’écrit plus « dix ans » en dur (lot C-b)', () => {
  assert.ok(AIDE_CONSERVATION_COMPTES_RENDUS.trim().length > 0, 'aide présente');
  assert.doesNotMatch(AIDE_CONSERVATION_COMPTES_RENDUS, /signé/, AIDE_CONSERVATION_COMPTES_RENDUS);
  assert.doesNotMatch(AIDE_CONSERVATION_COMPTES_RENDUS, /\bdix ans\b/, AIDE_CONSERVATION_COMPTES_RENDUS);
  assert.match(AIDE_CONSERVATION_COMPTES_RENDUS, /comptes? rendus?/, 'l’aide nomme les comptes rendus');
  assert.equal(AVERTISSEMENT_REDUCTION_COMPTES_RENDUS, 'Réduire la durée supprime aussitôt les comptes rendus dont la nouvelle échéance est passée.');
  assert.notEqual(AVERTISSEMENT_REDUCTION_COMPTES_RENDUS, AVERTISSEMENT_REDUCTION_SANS_LIEN);
});

// Message après l'enregistrement (choix du code de C-a) : la valeur rendue par l'API, en lettres de un à dix ans, « aucune » pour 0 ;
// lot C-b, point 4 ter (« message enregistré ») : « comptes rendus » sans « signés ». Lectures écartées : « 0 an » ou « zéro an » ;
// « un ans » ; la durée en chiffres ; « comptes rendus signés ».
test('le message d’enregistrement de la durée supplémentaire écrit « aucune » pour 0, puis la durée en lettres, « an » au singulier pour un, jusqu’à dix ans, pour les comptes rendus (lot C-b)', () => {
  const attendus = ['aucune', 'un an', 'deux ans', 'trois ans', 'quatre ans', 'cinq ans', 'six ans', 'sept ans', 'huit ans', 'neuf ans', 'dix ans'];
  attendus.forEach((duree, ans) => assert.equal(texteDureeComptesRendusEnregistree(ans), `Durée supplémentaire de conservation des comptes rendus : ${duree}.`, `${ans} an(s)`));
});

test('les textes de la durée supplémentaire des comptes rendus n’emploient que l’apostrophe typographique', () => {
  for (const texte of [LIBELLE_CONSERVATION_COMPTES_RENDUS, AIDE_CONSERVATION_COMPTES_RENDUS, AVERTISSEMENT_REDUCTION_COMPTES_RENDUS, CHAMPS_JOURNAL.conservationComptesRendusSupplementAns, texteDureeComptesRendusEnregistree(0), texteDureeComptesRendusEnregistree(10)]) {
    assert.ok(!texte.includes('\''), texte);
  }
});

// --- Lot C-b de la conservation : bloc « Gel en cas de litige » de l'onglet « Journal » ---
// Sources : carte du 19-12-2026, 19:57:03 UTC, « Lot C-b : gel en cas de litige » ; cadrage du lot C-b, point 10 (écran) et
// « Interfaces fixées » (textes cités mot pour mot ci-dessous, avec l'apostrophe typographique de l'écran) ; B8 du contrôle (texte
// de la confirmation de la levée) ; B7 (recherche parmi les clients désactivés). AIDE_GELS : texte non écrit au cadrage, invariants
// seulement.

// Lectures écartées : « Inclure les clients désactivés » (texte du point 10, remplacé par celui des « Interfaces fixées », la route
// ne rendant alors que les clients désactivés) ; une confirmation qui tairait la suppression aussitôt, sans retour possible ; une
// apostrophe droite.
test('textes du bloc « Gel en cas de litige » : titre, motif, recherche parmi les clients désactivés, boutons « Geler » et « Lever », confirmation de la levée (B8), liste vide', () => {
  assert.equal(TITRE_GELS, 'Gel en cas de litige');
  assert.equal(LIBELLE_MOTIF_GEL, 'Motif du gel');
  assert.equal(LIBELLE_CLIENTS_DESACTIVES, 'Chercher parmi les clients désactivés');
  assert.equal(BOUTON_GELER, 'Geler');
  assert.equal(BOUTON_LEVER, 'Lever');
  assert.equal(CONFIRMATION_LEVEE, 'Lever le gel supprime aussitôt, sans retour possible, les données de ce client dont la durée de conservation est échue, sauf celles qu’un autre gel retient.');
  assert.equal(AUCUN_GEL, 'Aucun client n’est gelé.');
  assert.equal(TITRE_GELS, LIBELLES_TYPES_JOURNAL.GEL_CONSERVATION, 'même nom au bloc et au type du journal');
  assert.ok(AIDE_GELS.trim().length > 0, 'aide présente');
  for (const texte of [TITRE_GELS, AIDE_GELS, LIBELLE_MOTIF_GEL, LIBELLE_CLIENTS_DESACTIVES, BOUTON_GELER, BOUTON_LEVER, CONFIRMATION_LEVEE, AUCUN_GEL]) {
    assert.ok(!texte.includes('\''), `apostrophe droite : ${texte}`);
    assert.doesNotMatch(texte, /GEL_CONSERVATION|GelConservation|clientId|reserveSuperAdmin/, `code interne : ${texte}`);
  }
});

// « Interfaces fixées » : texteGelPose(poseLe, poseParNom, fuseau) → « Posé le JJ-MM-AAAA par … » ; dates au fuseau de la société
// (CLAUDE.md : « fuseau d'entreprise pour la date civile »). Instants choisis à cheval sur minuit : 19-12-2026 à 23 h 30 UTC est le
// 20-12-2026 à Paris et le 19-12-2026 en Martinique ; 01-01-2027 à 02 h UTC est le 31-12-2026 en Martinique. Les tests du client
// tournent sous TZ=Pacific/Gambier (UTC − 9) : une date lue au fuseau du navigateur donnerait le 19-12-2026 à Paris. Lectures écartées :
// la date UTC ; le fuseau du navigateur ; AAAA-MM-JJ ou JJ/MM/AAAA ; l'heure ajoutée ; le nom omis.
test('texteGelPose écrit « Posé le JJ-MM-AAAA par … » au fuseau de la société, et non en UTC ni au fuseau du navigateur', () => {
  assert.equal(texteGelPose('2026-12-19T23:30:00.000Z', 'Jeanne Martin', 'Europe/Paris'), 'Posé le 20-12-2026 par Jeanne Martin');
  assert.equal(texteGelPose('2026-12-19T23:30:00.000Z', 'Jeanne Martin', 'America/Martinique'), 'Posé le 19-12-2026 par Jeanne Martin');
  assert.equal(texteGelPose('2027-01-01T02:00:00.000Z', 'Accès de secours', 'America/Martinique'), 'Posé le 31-12-2026 par Accès de secours');
  assert.equal(texteGelPose('2027-01-01T02:00:00.000Z', 'Accès de secours', 'Europe/Paris'), 'Posé le 01-01-2027 par Accès de secours');
  assert.match(texteGelPose('2026-06-05T10:00:00.000Z', 'Paul', 'Europe/Paris'), /^Posé le \d{2}-\d{2}-\d{4} par Paul$/);
});

// Lot C-b (cadrage, point 9, B5 : entrées GEL_CONSERVATION réservées au super administrateur) ; réponse de Claude Code du
// 19-12-2026 : « Filtre « Type » du journal : l'option « Gel en cas de litige » est cachée à l'administrateur et au directeur,
// comme les clés d'intégration (TYPES_JOURNAL_RESERVES_SUPER_ADMIN) ». Lectures écartées : le type du gel proposé au filtre de
// l'administrateur, qui n'en lit aucune entrée ; les clés d'intégration redevenues visibles ; un type réservé sans libellé.
test('les types réservés au super administrateur, absents du filtre des autres comptes, sont les clés d’intégration et le gel en cas de litige, chacun avec son libellé', () => {
  assert.deepEqual([...TYPES_JOURNAL_RESERVES_SUPER_ADMIN].sort(), ['CLE_INTEGRATION', 'GEL_CONSERVATION']);
  for (const type of TYPES_JOURNAL_RESERVES_SUPER_ADMIN) assert.ok(LIBELLES_TYPES_JOURNAL[type], `${type} : libellé`);
  const filtreAdministrateur = Object.keys(LIBELLES_TYPES_JOURNAL).filter((type) => !TYPES_JOURNAL_RESERVES_SUPER_ADMIN.includes(type));
  assert.ok(!filtreAdministrateur.includes('GEL_CONSERVATION') && !filtreAdministrateur.includes('CLE_INTEGRATION'));
  assert.equal(filtreAdministrateur.length, Object.keys(LIBELLES_TYPES_JOURNAL).length - 2);
});

// Lot QN-964-1 (cadrage, compléments, « Interfaces fixées », N5) : « côté client, constante TYPE_JOURNAL_GEL = 'GEL_CONSERVATION' dans
// client/src/lib/conservationJournal.ts (aucun champ d'API nouveau) », recopie de TYPE_JOURNAL_TRACE_GEL du serveur, lue ici dans sa
// source. Lectures écartées : un autre code que celui du serveur (le type du gel resterait parmi les autres entrées de l'écran
// « Conservation ») ; un type sans libellé ; le gel sorti des types réservés au super administrateur.
test('TYPE_JOURNAL_GEL vaut le TYPE_JOURNAL_TRACE_GEL du serveur, GEL_CONSERVATION : type du journal, avec son libellé, réservé au super administrateur', () => {
  const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const serveur = readFileSync(path.join(racine, 'server/src/commun/journal-administration.ts'), 'utf8');
  const trouve = /export const TYPE_JOURNAL_TRACE_GEL = '([A-Z_]+)'/.exec(serveur);
  assert.ok(trouve, 'TYPE_JOURNAL_TRACE_GEL introuvable dans server/src/commun/journal-administration.ts');
  assert.equal(TYPE_JOURNAL_GEL, trouve[1]);
  assert.equal(TYPE_JOURNAL_GEL, 'GEL_CONSERVATION');
  assert.equal(LIBELLES_TYPES_JOURNAL[TYPE_JOURNAL_GEL], 'Gel en cas de litige');
  assert.ok(TYPES_JOURNAL_RESERVES_SUPER_ADMIN.includes(TYPE_JOURNAL_GEL));
});
