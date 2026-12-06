import { test } from 'node:test';
import assert from 'node:assert/strict';
// Ce module se charge sous tsx --test : lib/conservationJournal.ts n'importe ni api.ts ni import.meta.env, introuvable ici. Son
// import seul le prouve.
import { LIBELLES_TYPES_JOURNAL, TEXTE_REDUCTION_CONSERVATION, texteConservationJournal } from '../src/lib/conservationJournal.ts';

// NC-2 (issue #809 : avis de l'expert-comptable du 06-12-2026 ; réponse de Nelson « QC3 : A » du 06-12-2026 ; cadrage v2,
// critère 5 ; contrat, section 2). L'en-tête du journal des paramètres et des droits annonce la durée réglée et les types qui
// tracent un référentiel de facturation, conservés six ans ; l'écran lit ces types et cette durée dans la réponse de
// GET /api/journal-administration (typesReferentielsFacturation, conservationReferentielsAns) au lieu de les écrire en dur.
// Libellés exacts : choix par défaut, à confirmer (cadrage v2, section 2, « Écran »), avec l'apostrophe typographique du
// composant.

const PROTEGES = ['SOCIETE', 'PARAMETRES', 'MAIN_OEUVRE', 'CONSERVATION_JOURNAL'];
const phrase = (jours: number, noms: string, duree: string) =>
  `Les entrées sont conservées ${jours} jours, sauf celles qui tracent un référentiel de facturation (${noms}), conservées ${duree} (obligation fiscale).`;

// Lectures écartées : les libellés du filtre tels quels (« Paramètres (marge, acompte, alertes, destinataires) », « Mains d’œuvre
// (prix de vente) », majuscule initiale) ; une liste écrite en dur, indépendante des types reçus ; la durée en chiffres (« 6 ans »).
test('l’en-tête du journal annonce la durée réglée et les quatre types protégés, nommés dans l’ordre reçu de l’API, conservés six ans (obligation fiscale)', () => {
  assert.equal(
    texteConservationJournal(60, PROTEGES, 6),
    'Les entrées sont conservées 60 jours, sauf celles qui tracent un référentiel de facturation (identité de la société, paramètres, mains d’œuvre, conservation du journal), conservées six ans (obligation fiscale).',
  );
  assert.equal(texteConservationJournal(90, PROTEGES, 6), phrase(90, 'identité de la société, paramètres, mains d’œuvre, conservation du journal', 'six ans'), 'durée réglée reprise telle quelle');
  // Ordre reçu, et seuls les types reçus.
  assert.equal(texteConservationJournal(60, ['CONSERVATION_JOURNAL', 'SOCIETE'], 6), phrase(60, 'conservation du journal, identité de la société', 'six ans'));
  assert.equal(texteConservationJournal(45, ['MAIN_OEUVRE'], 6), phrase(45, 'mains d’œuvre', 'six ans'));
});

// Lecture écartée : la phrase à rallonge avec une parenthèse vide quand l'API ne rend aucun type protégé.
test('sans type protégé reçu, l’en-tête garde la phrase d’avant NC-2', () => {
  assert.equal(texteConservationJournal(60, [], 6), 'Les entrées sont conservées 60 jours.');
  assert.equal(texteConservationJournal(90, [], 1), 'Les entrées sont conservées 90 jours.');
});

// Lectures écartées : « un ans » ; un nombre en chiffres de un à dix ; un nombre en lettres au-delà de dix.
test('la durée des types protégés s’écrit en lettres de un à dix ans, « an » au singulier pour un, et en chiffres au-delà', () => {
  const enLettres = ['un an', 'deux ans', 'trois ans', 'quatre ans', 'cinq ans', 'six ans', 'sept ans', 'huit ans', 'neuf ans', 'dix ans'];
  enLettres.forEach((duree, rang) => {
    assert.equal(texteConservationJournal(30, ['SOCIETE'], rang + 1), phrase(30, 'identité de la société', duree), duree);
  });
  assert.equal(texteConservationJournal(30, ['SOCIETE'], 11), phrase(30, 'identité de la société', '11 ans'));
  assert.equal(texteConservationJournal(30, ['SOCIETE'], 12), phrase(30, 'identité de la société', '12 ans'));
});

// Contrat, section 2 : « un type inconnu de la table → son libellé du filtre (LIBELLES_TYPES_JOURNAL) en minuscule initiale, ou à
// défaut son code ». Lectures écartées : le type inconnu omis de la phrase ; son libellé du filtre avec sa majuscule ; un code
// inconnu remplacé par un texte vide.
test('un type protégé que la phrase ne connaît pas se nomme par son libellé du filtre « Type » en minuscule initiale, ou à défaut par son code', () => {
  assert.equal(texteConservationJournal(60, ['SOCIETE', 'INTERVENANT', 'COMPTE'], 6), phrase(60, 'identité de la société, fiche intervenant, droits d’un compte', 'six ans'));
  assert.equal(texteConservationJournal(60, ['MAIN_OEUVRE', 'NOUVEAU_TYPE'], 6), phrase(60, 'mains d’œuvre, NOUVEAU_TYPE', 'six ans'));
});

// Ancien texte, devenu faux : « Réduire la durée supprime aussitôt les entrées plus anciennes. La durée conforme au RGPD reste à
// faire valider par le cabinet juridique. »
test('l’avertissement du réglage dit que la réduction ne supprime que les autres entrées, celles des référentiels de facturation restant six ans', () => {
  assert.equal(
    TEXTE_REDUCTION_CONSERVATION,
    'Réduire la durée supprime aussitôt les autres entrées plus anciennes ; celles qui tracent un référentiel de facturation restent conservées six ans. La durée conforme au RGPD reste à faire valider par le cabinet juridique.',
  );
});

// Les libellés sortent de JournalAdministration.tsx (TYPES_JOURNAL) sans changer : filtre « Type » et colonne inchangés à l'écran.
test('les libellés des types, au filtre et dans la colonne « Type », sont ceux d’avant NC-2, pour les onze types du journal', () => {
  assert.deepEqual(LIBELLES_TYPES_JOURNAL, {
    COMPTE: 'Droits d’un compte',
    PARAMETRES: 'Paramètres (marge, acompte, alertes, destinataires)',
    MODULES: 'Modules',
    REMUNERATION: 'Rémunération commerciale',
    PRIME_COMMERCIAL: 'Prime mensuelle d’un commercial',
    SOCIETE: 'Identité de la société',
    CLE_INTEGRATION: 'Clés d’intégration',
    PARTAGE_PLANNING: 'Partage public du planning',
    CONSERVATION_JOURNAL: 'Conservation du journal',
    MAIN_OEUVRE: 'Mains d’œuvre (prix de vente)',
    INTERVENANT: 'Fiche intervenant',
  });
});

test('les textes de la conservation n’emploient que l’apostrophe typographique', () => {
  for (const texte of [texteConservationJournal(60, PROTEGES, 6), texteConservationJournal(60, ['COMPTE', 'PRIME_COMMERCIAL', 'CLE_INTEGRATION'], 1), TEXTE_REDUCTION_CONSERVATION, ...Object.values(LIBELLES_TYPES_JOURNAL)]) {
    assert.ok(!texte.includes('\''), texte);
  }
});
