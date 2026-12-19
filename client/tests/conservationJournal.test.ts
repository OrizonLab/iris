import { test } from 'node:test';
import assert from 'node:assert/strict';
// Ce module se charge sous tsx --test : lib/conservationJournal.ts n'importe ni api.ts ni import.meta.env, introuvable ici. Son
// import seul le prouve.
import {
  AIDE_CONSERVATION_COMPTES_RENDUS, AIDE_CONSERVATION_SANS_LIEN, AVERTISSEMENT_REDUCTION_COMPTES_RENDUS, AVERTISSEMENT_REDUCTION_SANS_LIEN,
  CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MAX, CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MIN, CONSERVATION_SANS_LIEN_ANS_MAX, CONSERVATION_SANS_LIEN_ANS_MIN,
  LIBELLE_CONSERVATION_COMPTES_RENDUS, LIBELLE_CONSERVATION_SANS_LIEN, LIBELLES_TYPES_JOURNAL, texteConservationJournal, texteDureeComptesRendusEnregistree,
  texteDureeSansLienEnregistree, texteReductionConservation,
} from '../src/lib/conservationJournal.ts';
import { CHAMPS_JOURNAL } from '../src/lib/journalAdministration.ts';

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
// C-a, qui ne nommait pas les interventions ; une durée comptée depuis l'entrée pour une chaîne d'interventions.
test('l’aide du champ est celle de la note N-955-4, complétée par le lot C-a : entrées concernées (chaîne d’interventions sans pièce émise, une fois close, depuis sa dernière activité), durée comptée depuis le 31-12 de l’année, entrées liées à la comptabilité gardées dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient, aucune fiche, pièce, intervention ni aucun compte rendu supprimé', () => {
  assert.equal(
    AIDE_CONSERVATION_SANS_LIEN,
    'Désactivations et réactivations de fiches clients, passages de la génération des visites, historique d’une chaîne d’interventions sans facture ni avoir émis, une fois close : durée comptée depuis le 31-12 de l’année de l’entrée (de la dernière activité, pour une chaîne d’interventions). Les entrées liées à la comptabilité sont gardées dix ans comptés depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient (règle légale). Aucune fiche, pièce, intervention ni aucun compte rendu n’est supprimé.',
  );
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
  for (const ans of [1, 5, 10]) assert.notEqual(AVERTISSEMENT_REDUCTION_SANS_LIEN, texteReductionConservation(ans), 'pas l’avertissement du journal des paramètres');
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

// Cadrage du lot C-a, section 4 : « champ « Durée supplémentaire des comptes rendus signés (années) » ». Lecture écartée : un autre
// libellé. Le code écrit « Durée supplémentaire de conservation des comptes rendus signés (années) » : écart au cadrage signalé à
// Claude Code (rapport du rédacteur), attendu laissé au texte du cadrage tant qu'il n'est pas tranché.
test('le libellé du champ est celui du cadrage (section 4) : « Durée supplémentaire des comptes rendus signés (années) »', () => {
  assert.equal(LIBELLE_CONSERVATION_COMPTES_RENDUS, 'Durée supplémentaire des comptes rendus signés (années)');
});

// Cadrage, section 4 : « libellé du journal pour le champ » (texte non écrit). Lectures écartées : le code du champ affiché tel
// quel ; un libellé sans l'unité ; un libellé qui ne nomme pas les comptes rendus signés.
test('au journal des paramètres, le champ de la durée supplémentaire se lit en français, en années, et nomme les comptes rendus signés', () => {
  const libelle = CHAMPS_JOURNAL.conservationComptesRendusSupplementAns;
  assert.ok(libelle, 'libellé présent');
  assert.match(libelle, /^Durée supplémentaire .*comptes rendus signés \(années\)$/);
  assert.equal(libelle, 'Durée supplémentaire de conservation des comptes rendus signés (années)');
});

// QN-C3 A (la durée s'ajoute aux dix ans, qu'elle ne réduit jamais ; aucune à l'installation) et QN-C2 A (le compte rendu signé, sa
// signature et leurs entrées partent d'un bloc) : textes du code. Lectures écartées : une aide qui laisserait croire que la durée
// remplace les dix ans ou peut les réduire ; une aide muette sur ce qui part ensemble ; une valeur d'installation autre qu'aucune ;
// un avertissement qui ne dit pas que la réduction supprime aussitôt.
test('l’aide dit que la durée s’ajoute aux dix ans sans jamais les réduire, que compte rendu, signature et entrées partent ensemble, et qu’il n’y en a aucune à l’installation ; l’avertissement, qu’une réduction supprime aussitôt les comptes rendus devenus échus', () => {
  assert.equal(
    AIDE_CONSERVATION_COMPTES_RENDUS,
    'Ajoutée aux dix ans de la règle légale, qu’elle ne réduit jamais : un compte rendu signé, sa signature et leurs entrées du journal sont supprimés ensemble à son échéance. Utile, par exemple, pour des travaux couverts par une garantie (à voir avec le juriste et l’assureur de la société). Aucune à l’installation.',
  );
  assert.equal(AVERTISSEMENT_REDUCTION_COMPTES_RENDUS, 'Réduire la durée supprime aussitôt les comptes rendus signés dont la nouvelle échéance est passée.');
  assert.notEqual(AVERTISSEMENT_REDUCTION_COMPTES_RENDUS, AVERTISSEMENT_REDUCTION_SANS_LIEN);
});

// Message après l'enregistrement (choix du code) : la valeur rendue par l'API, en lettres de un à dix ans, « aucune » pour 0.
// Lectures écartées : « 0 an » ou « zéro an » ; « un ans » ; la durée en chiffres.
test('le message d’enregistrement de la durée supplémentaire écrit « aucune » pour 0, puis la durée en lettres, « an » au singulier pour un, jusqu’à dix ans', () => {
  const attendus = ['aucune', 'un an', 'deux ans', 'trois ans', 'quatre ans', 'cinq ans', 'six ans', 'sept ans', 'huit ans', 'neuf ans', 'dix ans'];
  attendus.forEach((duree, ans) => assert.equal(texteDureeComptesRendusEnregistree(ans), `Durée supplémentaire de conservation des comptes rendus signés : ${duree}.`, `${ans} an(s)`));
});

test('les textes de la durée supplémentaire des comptes rendus signés n’emploient que l’apostrophe typographique', () => {
  for (const texte of [LIBELLE_CONSERVATION_COMPTES_RENDUS, AIDE_CONSERVATION_COMPTES_RENDUS, AVERTISSEMENT_REDUCTION_COMPTES_RENDUS, CHAMPS_JOURNAL.conservationComptesRendusSupplementAns, texteDureeComptesRendusEnregistree(0), texteDureeComptesRendusEnregistree(10)]) {
    assert.ok(!texte.includes('\''), texte);
  }
});
