import { test } from 'node:test';
import assert from 'node:assert/strict';
// Ce module se charge sous tsx --test : lib/conservationJournal.ts n'importe ni api.ts ni import.meta.env, introuvable ici. Son
// import seul le prouve.
import { LIBELLES_TYPES_JOURNAL, texteConservationJournal, texteReductionConservation } from '../src/lib/conservationJournal.ts';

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

const PROTEGES = ['SOCIETE', 'PARAMETRES', 'MAIN_OEUVRE', 'CONSERVATION_JOURNAL'];
// Point de départ des dix ans, au mot près (cadrage du petit lot (d), C1).
const DEPART = 'comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient';
const SANS_EXERCICE = 'tant que cet exercice n’est pas connu (date de clôture non renseignée dans le bloc « Exercice comptable » de la page Société, ou entrée antérieure au premier exercice), elles ne sont pas supprimées.';
const phrase = (jours: number, noms: string, duree: string) =>
  `Les entrées sont conservées ${jours} jours, sauf celles qui tracent un référentiel de facturation (${noms}), conservées ${duree} ${DEPART} (obligation fiscale) ; ${SANS_EXERCICE}`;

// Lectures écartées : les libellés du filtre tels quels (« Paramètres (marge, acompte, alertes, destinataires, cas de TVA à 0 %,
// codes d’unité) », « Mains d’œuvre (prix de vente) », majuscule initiale) ; une liste écrite en dur, indépendante des types
// reçus ; la durée en chiffres (« 10 ans ») ; six ans, l'ancienne durée, écrits en dur (la durée reçue est reprise : sept ans pour 7) ;
// E6 (2) : dix ans sans point de départ (l'ancienne phrase, « conservées dix ans (obligation fiscale). »), ou sans le repli quand
// l'exercice n'est pas connu. Petit lot (d) : « conservées dix ans après la clôture de l’exercice qui les contient », la phrase
// d'E6 (2), qui ne nomme pas le 31-12 de l'année.
test('l’en-tête du journal annonce la durée réglée et les quatre types protégés, nommés dans l’ordre reçu de l’API, conservés dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient (obligation fiscale), et jamais supprimés tant que cet exercice n’est pas connu', () => {
  assert.equal(
    texteConservationJournal(60, PROTEGES, 10),
    'Les entrées sont conservées 60 jours, sauf celles qui tracent un référentiel de facturation (identité et exercice comptable de la société, paramètres, mains d’œuvre, conservation du journal), conservées dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient (obligation fiscale) ; tant que cet exercice n’est pas connu (date de clôture non renseignée dans le bloc « Exercice comptable » de la page Société, ou entrée antérieure au premier exercice), elles ne sont pas supprimées.',
  );
  assert.ok(!texteConservationJournal(60, PROTEGES, 10).includes('après la clôture'), 'plus de point de départ à la seule clôture de l’exercice');
  assert.equal(texteConservationJournal(90, PROTEGES, 10), phrase(90, 'identité et exercice comptable de la société, paramètres, mains d’œuvre, conservation du journal', 'dix ans'), 'durée réglée reprise telle quelle');
  assert.equal(texteConservationJournal(90, PROTEGES, 7), phrase(90, 'identité et exercice comptable de la société, paramètres, mains d’œuvre, conservation du journal', 'sept ans'), 'durée des types protégés reprise de l’API');
  // Ordre reçu, et seuls les types reçus.
  assert.equal(texteConservationJournal(60, ['CONSERVATION_JOURNAL', 'SOCIETE'], 10), phrase(60, 'conservation du journal, identité et exercice comptable de la société', 'dix ans'));
  assert.equal(texteConservationJournal(45, ['MAIN_OEUVRE'], 10), phrase(45, 'mains d’œuvre', 'dix ans'));
});

// Lecture écartée : la phrase à rallonge avec une parenthèse vide quand l'API ne rend aucun type protégé.
test('sans type protégé reçu, l’en-tête garde la phrase d’avant NC-2', () => {
  assert.equal(texteConservationJournal(60, [], 10), 'Les entrées sont conservées 60 jours.');
  assert.equal(texteConservationJournal(90, [], 1), 'Les entrées sont conservées 90 jours.');
});

// Lectures écartées : « un ans » ; un nombre en chiffres de un à dix ; un nombre en lettres au-delà de dix.
test('la durée des types protégés s’écrit en lettres de un à dix ans, « an » au singulier pour un, et en chiffres au-delà', () => {
  const enLettres = ['un an', 'deux ans', 'trois ans', 'quatre ans', 'cinq ans', 'six ans', 'sept ans', 'huit ans', 'neuf ans', 'dix ans'];
  enLettres.forEach((duree, rang) => {
    assert.equal(texteConservationJournal(30, ['SOCIETE'], rang + 1), phrase(30, 'identité et exercice comptable de la société', duree), duree);
  });
  assert.equal(texteConservationJournal(30, ['SOCIETE'], 11), phrase(30, 'identité et exercice comptable de la société', '11 ans'));
  assert.equal(texteConservationJournal(30, ['SOCIETE'], 12), phrase(30, 'identité et exercice comptable de la société', '12 ans'));
});

// Contrat, section 2 : « un type inconnu de la table → son libellé du filtre (LIBELLES_TYPES_JOURNAL) en minuscule initiale, ou à
// défaut son code ». Lectures écartées : le type inconnu omis de la phrase ; son libellé du filtre avec sa majuscule ; un code
// inconnu remplacé par un texte vide.
test('un type protégé que la phrase ne connaît pas se nomme par son libellé du filtre « Type » en minuscule initiale, ou à défaut par son code', () => {
  assert.equal(texteConservationJournal(60, ['SOCIETE', 'INTERVENANT', 'COMPTE'], 10), phrase(60, 'identité et exercice comptable de la société, fiche intervenant, droits d’un compte', 'dix ans'));
  assert.equal(texteConservationJournal(60, ['MAIN_OEUVRE', 'NOUVEAU_TYPE'], 10), phrase(60, 'mains d’œuvre, NOUVEAU_TYPE', 'dix ans'));
});

// Ancien texte, devenu faux : « Réduire la durée supprime aussitôt les entrées plus anciennes. La durée conforme au RGPD reste à
// faire valider par le cabinet juridique. » La durée est celle que rend l'API (conservationReferentielsAns), écrite en lettres
// comme dans l'en-tête. Lectures écartées : une durée écrite en dur dans l'avertissement (« dix ans » pour 7 ou pour 1, ou six
// ans, l'ancienne durée) ; la durée en chiffres ; « un ans ».
// E6 (2) : la durée se compte depuis la clôture de l'exercice qui contient l'entrée ; depuis le petit lot (d), depuis le 31-12 de
// l'année de l'entrée ou, si elle est plus tardive, depuis cette clôture (même point de départ que l'en-tête). Lectures écartées :
// l'ancien texte, « restent conservées dix ans. », sans point de départ ; celui d'E6 (2), « après la clôture de l’exercice qui les
// contient », qui ne nomme pas le 31-12.
const reduction = (duree: string) =>
  `Réduire la durée supprime aussitôt les autres entrées plus anciennes ; celles qui tracent un référentiel de facturation restent conservées ${duree} ${DEPART}. La durée conforme au RGPD reste à faire valider par le cabinet juridique.`;
test('l’avertissement du réglage dit que la réduction ne supprime que les autres entrées, celles des référentiels de facturation restant conservées la durée rendue par l’API comptée depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient : dix ans pour 10, sept ans pour 7', () => {
  assert.equal(
    texteReductionConservation(10),
    'Réduire la durée supprime aussitôt les autres entrées plus anciennes ; celles qui tracent un référentiel de facturation restent conservées dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient. La durée conforme au RGPD reste à faire valider par le cabinet juridique.',
  );
  assert.equal(texteReductionConservation(7), reduction('sept ans'), 'durée reprise de l’API, et non écrite en dur');
  assert.equal(texteReductionConservation(1), reduction('un an'), '« an » au singulier pour un');
  assert.equal(texteReductionConservation(12), reduction('12 ans'), 'en chiffres au-delà de dix');
});

// Les libellés sortent de JournalAdministration.tsx (TYPES_JOURNAL) sans changer, sauf celui de SOCIETE : depuis le lot « Date de
// clôture de l'exercice », le type porte aussi l'exercice comptable (cadrage v3, § 3, « le libellé du type SOCIETE devient
// « Société (identité et exercice comptable) », et la phrase de conservation suit » ; C4 du contrôle de cohérence ; choix
// d'affichage, règle 5, choix par défaut, à confirmer). Lecture écartée : « Identité de la société », que l'exercice n'est pas.
// Sous-lot FE-2b-2 (cadrage FE-2b-2 v2 du 13-12-2026, § 2.5, D5 et § 8.3 ; #862, N5) : PARAMETRES, sous lequel s'inscrivent les
// cas de TVA à 0 % et les codes d'unité, se lit « Paramètres (marge, acompte, alertes, destinataires, cas de TVA à 0 %, codes
// d’unité) » ; la phrase de conservation garde « paramètres » (test plus haut, inchangé).
test('les libellés des types, au filtre et dans la colonne « Type », sont ceux d’avant NC-2 pour neuf types, SOCIETE se lit « Société (identité et exercice comptable) » et PARAMETRES nomme les cas de TVA à 0 % et les codes d’unité (FE-2b-2)', () => {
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
  });
});

test('les textes de la conservation n’emploient que l’apostrophe typographique', () => {
  for (const texte of [texteConservationJournal(60, PROTEGES, 10), texteConservationJournal(60, ['COMPTE', 'PRIME_COMMERCIAL', 'CLE_INTEGRATION'], 1), texteReductionConservation(10), texteReductionConservation(1), ...Object.values(LIBELLES_TYPES_JOURNAL)]) {
    assert.ok(!texte.includes('\''), texte);
  }
});
