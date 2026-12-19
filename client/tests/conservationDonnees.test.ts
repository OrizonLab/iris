import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// Ce module se charge sous tsx --test : lib/conservationDonnees.ts n'importe ni api.ts ni import.meta.env, introuvables ici
// (cadrage, périmètre 4 : « fonction pure » ; B4 : seul import, lib/conservationJournal.ts). Son import seul le prouve.
import {
  APPLICATION_A_VENIR, APPLICATION_APPLIQUEE, APPLICATION_JAMAIS, AVERTISSEMENT_CONSERVATION_SANS_EXERCICE, COLONNES_CONSERVATION,
  INTRODUCTION_CONSERVATION, lignesConservation, MESSAGE_CONSERVATION_IMPOSSIBLE, NATURE_LEGALE, TEXTE_REGLAGES_CONSERVATION,
  TEXTE_VALIDATION_JURISTE, texteRegleDixAns, TITRE_CONSERVATION, type LigneConservation, type ValeursConservation,
} from '../src/lib/conservationDonnees.ts';
import { dureeEnAns, LIBELLE_CONSERVATION_JOURNAL_JOURS, LIBELLES_TYPES_JOURNAL, nomTypeProtege } from '../src/lib/conservationJournal.ts';

// Lot « Écran Conservation en lecture » (partie en lecture de C-4). Sources : réponse de Nelson du 19-12-2026 (10:07:26 UTC),
// carte « Quel lot dois-je commencer après le lot B de la conservation ? », option « Écran Conservation en lecture » ; avis de
// l'expert-comptable du 18-12-2026 (issue 953), section 7, point 4 : « chaque durée, son plancher légal (en lecture) et sa
// source, les paramètres ; avertissement tant qu'aucun exercice n'est saisi » ; QN-C7 A (écran en lecture avant la mise en
// service) ; tableau de docs/CONSERVATION-DONNEES.md. Cadrage du lot : périmètre 2 à 4, critères observables, et « Corrections
// après le contrôle mode 1 » du 19-12-2026 : B3 (textes exacts : ceux de lib/conservationDonnees.ts ; natures et états
// d'application ; durées en lettres pour les années, en chiffres pour les jours ; une source non vide par ligne ; références
// admises : LPF, C. com., C. civ., C. consom., BOI, CNIL, fiche F10029 ; aucun nom de table, aucun code interne), B4
// (LIBELLE_CONSERVATION_JOURNAL_JOURS), N3 (toutes les durées de dix ans viennent de l'API, conservationReferentielsAns, seule
// source), N4 (introduction), N5 (classement à confirmer des autres entrées du journal des paramètres), N6 (message d'échec),
// N11 (« page Société (menu « Réglages ») »).

// --- Sources du serveur : valeurs que rend GET /api/journal-administration à l'installation ---
const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lire = (relatif: string) => readFileSync(path.join(racine, relatif), 'utf8');
const JOURNAL_SERVEUR = lire('server/src/commun/journal-administration.ts');
const SCHEMA = lire('server/prisma/schema.prisma');
const DOC = lire('docs/CONSERVATION-DONNEES.md');
const SOURCE_LIB = lire('client/src/lib/conservationDonnees.ts');
const listeDuServeur = (nom: string): string[] => {
  const trouve = new RegExp(`export const ${nom} = \\[([^\\]]*)\\]`).exec(JOURNAL_SERVEUR);
  assert.ok(trouve, `${nom} introuvable dans server/src/commun/journal-administration.ts`);
  return [...trouve[1].matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
};
const nombreDuServeur = (motif: RegExp, ou: string, texte: string): number => {
  const trouve = motif.exec(texte);
  assert.ok(trouve, `${motif} introuvable dans ${ou}`);
  return Number(trouve[1]);
};
const TYPES_SERVEUR = listeDuServeur('TYPES_JOURNAL_ADMINISTRATION');
const PROTEGES_SERVEUR = listeDuServeur('TYPES_JOURNAL_REFERENTIELS_FACTURATION');
const INSTALLATION: ValeursConservation = {
  conservationJours: nombreDuServeur(/journalConservationJours\s+Int\s+@default\((\d+)\)/, 'schema.prisma', SCHEMA),
  conservationSansLienComptableAns: nombreDuServeur(/conservationSansLienComptableAns\s+Int\s+@default\((\d+)\)/, 'schema.prisma', SCHEMA),
  conservationReferentielsAns: nombreDuServeur(/export const CONSERVATION_REFERENTIELS_ANS = (\d+);/, 'journal-administration.ts', JOURNAL_SERVEUR),
  typesReferentielsFacturation: PROTEGES_SERVEUR,
};
const valeurs = (autres: Partial<ValeursConservation>): ValeursConservation => ({ ...INSTALLATION, ...autres });

// Rang de chaque ligne, dans l'ordre du tableau de docs/CONSERVATION-DONNEES.md (un rang par catégorie).
const RANG = {
  compteRenduSigne: 0, journalFactures: 1, envoisPieces: 2, envoisComptesRendus: 3, chantiersComptables: 4, identiteFiscale: 5,
  interventions: 6, sansLienComptable: 7, autreEntreeChantiers: 8, referentiels: 9, autresTypes: 10, signatureDevis: 11,
} as const;

// Témoin : les valeurs lues dans les sources du serveur sont celles du cadrage (« 90 jours et 5 ans à l'installation », dix
// ans, quatre types protégés). Si elles changent, les attendus ci-dessous, écrits pour elles, sont à revoir.
test('témoin : à l’installation, l’API rend 90 jours, cinq ans, dix ans et les quatre types qui tracent un référentiel de facturation', () => {
  assert.deepEqual(INSTALLATION, {
    conservationJours: 90, conservationSansLienComptableAns: 5, conservationReferentielsAns: 10,
    typesReferentielsFacturation: ['SOCIETE', 'PARAMETRES', 'MAIN_OEUVRE', 'CONSERVATION_JOURNAL'],
  });
});

// Référence complète des douze lignes à l'installation (B3 : les textes exacts sont ceux du commit du code, relus par
// l'expert-comptable sur la SHA de la PR, choix C3). Un changement de texte se voit ici et se décide. Lectures écartées : une
// ligne manquante ou en trop (onze lignes, ou une ligne pour le réglage de la durée supplémentaire, hors périmètre) ; un ordre
// autre que celui de docs/CONSERVATION-DONNEES.md ; une durée sans point de départ ; « 10 ans » en chiffres ; une valeur des
// réglages absente de la nature.
const REFERENCE_INSTALLATION: LigneConservation[] = [
  {
    donnee: 'Compte rendu d’intervention signé : tracé de la signature, nom du signataire, texte du compte rendu et ses entrées du journal des chantiers, gardés ensemble',
    duree: 'Dix ans (règle des dix ans)',
    depart: 'Plus tardive de la signature et des factures ou avoirs émis pour l’intervention',
    nature: 'Règle légale, fixée dans le code',
    source: 'Piste d’audit fiable, comme un bon de livraison : BOI-TVA-DECLA-30-20-30-20 § 130 et 170 ; BOI-BIC-DECLA-30-10-20-40 § 490',
    application: 'Pas encore appliquée : conservées sans limite pour l’instant',
  },
  {
    donnee: 'Journal des factures et des avoirs, du plan comptable et des règles comptables',
    duree: 'Dix ans (règle des dix ans) ; jamais pour l’annulation d’une facture annulée sans avoir',
    depart: 'Date de l’entrée',
    nature: 'Règle légale, fixée dans le code',
    source: 'BOI-BIC-DECLA-30-10-20-40 § 220 et 480',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    donnee: 'Envois des factures, avoirs, devis et contrats de maintenance',
    duree: 'Dix ans (règle des dix ans)',
    depart: 'Date de l’envoi',
    nature: 'Règle légale, fixée dans le code',
    source: 'BOI-TVA-DECLA-30-20-30-20 § 70 et 120 ; BOI-BIC-DECLA-30-10-20-40 § 490',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    donnee: 'Envois des comptes rendus d’intervention et des rapports de chantier',
    duree: 'Celle du compte rendu signé',
    depart: 'Celui du compte rendu signé',
    nature: 'Suit le compte rendu signé',
    source: 'Celle du compte rendu signé (première ligne)',
    application: 'Pas encore appliquée : conservées sans limite pour l’instant',
  },
  {
    donnee: 'Journal des chantiers : heures, achats, coûts des interventions, contrats de maintenance, contrats récurrents, chantiers et devis',
    duree: 'Dix ans (règle des dix ans)',
    depart: 'Date de l’entrée',
    nature: 'Règle légale, fixée dans le code',
    source: 'BOI-BIC-DECLA-30-10-20-40 § 230 et 490 ; BOI-TVA-DECLA-30-20-30-20 § 70, 90 et 130',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    donnee: 'Journal des chantiers : changement de l’identité fiscale ou du pays de facturation d’un client',
    duree: 'Dix ans (règle des dix ans)',
    depart: 'Date de l’entrée',
    nature: 'Règle légale, fixée dans le code',
    source: 'BOI-BIC-DECLA-30-10-20-40 § 230 et 490 ; BOI-TVA-DECLA-30-20-30-20 § 120',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    donnee: 'Journal des chantiers : interventions, comptes rendus et signatures',
    duree: 'Dix ans (règle des dix ans) si une facture ou un avoir émis porte l’intervention, sa suite, son chantier ou son contrat de maintenance ; sinon, celle des données sans lien comptable (cinq ans)',
    depart: 'Date de l’entrée',
    nature: 'Règle légale ou réglage de la société, selon la facturation',
    source: 'Donnée liée à la comptabilité : BOI-BIC-DECLA-30-10-20-40 § 210 à 240',
    application: 'Pas encore appliquée : conservées sans limite pour l’instant',
  },
  {
    donnee: 'Désactivations et réactivations de fiches clients ; passages de la génération des visites',
    duree: 'Cinq ans (réglage de un à cinq ans ; cinq ans à l’installation), comptés depuis le 31-12 de l’année de l’entrée',
    depart: 'Date de l’entrée ; jour du passage pour la génération des visites',
    nature: 'Réglage de la société (valeur actuelle : cinq ans)',
    source: 'Aucune durée légale. Cinq ans : contrats et correspondance commerciale (C. com. art. L110-4 ; C. civ. art. 2224 ; fiche F10029 de service-public.fr). Un ou trois ans : recommandations de la CNIL sur la journalisation',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    donnee: 'Journal des chantiers : toute autre entrée',
    duree: 'Sans limite',
    depart: '—',
    nature: 'Règle de prudence, fixée dans le code',
    source: 'Aucun texte : entrée non classée, gardée par prudence',
    application: 'Jamais supprimées',
  },
  {
    donnee: 'Journal des paramètres et des droits : identité et exercice comptable de la société, paramètres, mains d’œuvre et conservation du journal',
    duree: 'Dix ans (règle des dix ans)',
    depart: 'Date de l’entrée',
    nature: 'Règle légale, fixée dans le code',
    source: 'LPF art. L102 B, I, al. 1 : référentiels de facturation',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    donnee: 'Journal des paramètres et des droits : autres entrées (droits d’un compte, modules, rémunération commerciale, prime mensuelle d’un commercial, clés d’intégration, partage public du planning et fiche intervenant)',
    duree: '90 jours (réglage de 1 à 90 jours ; 90 à l’installation)',
    depart: 'Date de l’entrée',
    nature: 'Réglage de la société (valeur actuelle : 90 jours) ; classement de la fiche intervenant, de la rémunération commerciale et de la prime mensuelle encore à confirmer',
    source: 'Aucune durée légale ; la CNIL recommande six mois à un an pour la journalisation, au-delà du plafond de 90 jours (à faire valider)',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    donnee: 'Signature d’un devis : nom saisi, empreinte et copies d’identité',
    duree: 'Dix ans (règle des dix ans) pour un devis qui a conduit à une facture (à confirmer)',
    depart: 'À confirmer avec la qualification ; pour le devis d’un particulier conclu par voie électronique, à partir de 120 € : livraison ou prestation',
    nature: 'Règle légale, qualification à confirmer par un juriste',
    source: 'BOI-TVA-DECLA-30-20-30-20 § 70 ; C. consom. art. L213-1, D213-1 et D213-2 ; fiche F10029 de service-public.fr',
    application: 'Pas encore appliquée : conservées sans limite pour l’instant',
  },
];

test('à l’installation, le tableau a douze lignes, dans l’ordre du tableau de docs/CONSERVATION-DONNEES.md, avec 90 jours, cinq ans et dix ans lus de l’API (référence complète, B3)', () => {
  const lignes = lignesConservation(INSTALLATION);
  assert.equal(lignes.length, 12);
  lignes.forEach((ligne, rang) => assert.deepEqual(ligne, REFERENCE_INSTALLATION[rang], `ligne ${rang + 1}`));
});

// Cadrage, périmètre 2 : « une ligne par catégorie du tableau de docs/CONSERVATION-DONNEES.md » ; colonne « Aujourd'hui dans
// Iris » du document : « Implémenté » → appliquée ; « Sans limite » → pas encore appliquée, sauf la ligne « toute autre cible ou
// action », jamais supprimée (règle du code). Lectures écartées : une ligne d'écran sans catégorie du document, ou l'inverse ;
// un état « Appliquée » pour une donnée que le document garde sans limite (le compte rendu signé, que le lot C purgera) ; la
// ligne de prudence annoncée « pas encore appliquée », comme si une purge allait venir.
test('l’état de chaque ligne suit la colonne « Aujourd’hui dans Iris » de docs/CONSERVATION-DONNEES.md, ligne à ligne (même nombre de lignes, même ordre)', () => {
  const section = DOC.slice(DOC.indexOf('## Tableau des durées'));
  const corps = section.slice(0, section.indexOf('\n## ', 3));
  const rangees = corps.split('\n').filter((l) => l.startsWith('| ')).slice(1).filter((l) => !/^\|\s*-/.test(l));
  const cellules = rangees.map((r) => r.split(' | ').map((c) => c.replace(/^\|\s*/, '').trim()));
  const lignes = lignesConservation(INSTALLATION);
  assert.equal(cellules.length, lignes.length, 'une ligne d’écran par ligne du tableau du document');
  cellules.forEach((c, rang) => {
    const aujourdhui = c[5];
    const attendu = aujourdhui.startsWith('**Implémenté**') ? APPLICATION_APPLIQUEE
      : aujourdhui.startsWith('Sans limite') && c[3] === 'Règle du code' ? APPLICATION_JAMAIS
        : aujourdhui.startsWith('Sans limite') ? APPLICATION_A_VENIR : null;
    assert.ok(attendu, `ligne ${rang + 1} du document : état « ${aujourdhui} » non reconnu`);
    assert.equal(lignes[rang].application, attendu, `ligne ${rang + 1} : ${lignes[rang].donnee}`);
  });
});

// Critère observable : « les données encore conservées sans limite (compte rendu signé, entrées liées à une intervention,
// signature d'un devis, envois d'un compte rendu) » ; B3 : trois états, textes exacts. Lectures écartées : une cinquième ligne
// « pas encore appliquée » (une purge du lot B annoncée comme absente) ; l'une des quatre annoncée « Appliquée ».
test('quatre lignes seulement ne sont pas encore appliquées (compte rendu signé, ses envois, entrées liées à une intervention, signature d’un devis) ; la ligne de prudence n’est jamais supprimée ; les sept autres sont appliquées (B3)', () => {
  assert.equal(APPLICATION_APPLIQUEE, 'Appliquée : supprimées chaque jour une fois la durée échue');
  assert.equal(APPLICATION_A_VENIR, 'Pas encore appliquée : conservées sans limite pour l’instant');
  assert.equal(APPLICATION_JAMAIS, 'Jamais supprimées');
  const lignes = lignesConservation(INSTALLATION);
  const rangs = (etat: string) => lignes.flatMap((l, rang) => (l.application === etat ? [rang] : []));
  assert.deepEqual(rangs(APPLICATION_A_VENIR), [RANG.compteRenduSigne, RANG.envoisComptesRendus, RANG.interventions, RANG.signatureDevis]);
  assert.deepEqual(rangs(APPLICATION_JAMAIS), [RANG.autreEntreeChantiers]);
  assert.equal(rangs(APPLICATION_APPLIQUEE).length, 7);
});

// Critère observable : « les durées légales (dix ans, règle (d)) comme non modifiables » ; B3, natures exactes. Lectures écartées :
// une durée légale présentée comme un réglage ; un réglage présenté comme une règle légale ; la nature « Règle légale, non
// modifiable » du cadrage initial, remplacée par B3.
test('les six durées légales de dix ans se lisent « Règle légale, fixée dans le code » ; les deux réglages, « Réglage de la société (valeur actuelle : …) » ; les autres natures sont celles de B3', () => {
  assert.equal(NATURE_LEGALE, 'Règle légale, fixée dans le code');
  const lignes = lignesConservation(INSTALLATION);
  for (const rang of [RANG.compteRenduSigne, RANG.journalFactures, RANG.envoisPieces, RANG.chantiersComptables, RANG.identiteFiscale, RANG.referentiels]) {
    assert.equal(lignes[rang].nature, NATURE_LEGALE, lignes[rang].donnee);
  }
  assert.equal(lignes[RANG.envoisComptesRendus].nature, 'Suit le compte rendu signé');
  assert.equal(lignes[RANG.interventions].nature, 'Règle légale ou réglage de la société, selon la facturation');
  assert.equal(lignes[RANG.sansLienComptable].nature, 'Réglage de la société (valeur actuelle : cinq ans)');
  assert.equal(lignes[RANG.autreEntreeChantiers].nature, 'Règle de prudence, fixée dans le code');
  assert.ok(lignes[RANG.autresTypes].nature.startsWith('Réglage de la société (valeur actuelle : 90 jours)'));
  assert.equal(lignes[RANG.signatureDevis].nature, 'Règle légale, qualification à confirmer par un juriste');
  assert.equal(lignes.filter((l) => l.nature === NATURE_LEGALE).length, 6, 'aucune autre ligne « Règle légale, fixée dans le code »');
});

// Cadrage, périmètre 2 (« les valeurs actuelles des deux réglages […], lues de l'API ») ; N3 (« toutes les durées de dix ans
// viennent de l'API (conservationReferentielsAns), seule source ») ; critère « Changer une durée dans l'onglet « Journal » change la
// valeur affichée ». Valeurs choisies pour qu'aucune ne coïncide avec une valeur d'installation : 37 jours (et non 90), trois ans
// (et non cinq), sept ans (et non dix). Lectures écartées : 90 jours, cinq ans ou dix ans écrits dans l'écran ; la durée des
// entrées liées à une intervention sans lien comptable écrite en dur au lieu du réglage ; une durée de dix ans oubliée sur une
// des huit lignes qui la portent ; la règle des dix ans au-dessus du tableau écrite en dur.
test('les durées affichées sont celles que rend l’API : 37 jours, trois ans et sept ans remplacent 90 jours, cinq ans et dix ans dans chaque ligne qui les porte, et dans la règle au-dessus du tableau (N3)', () => {
  const lignes = lignesConservation(valeurs({ conservationJours: 37, conservationSansLienComptableAns: 3, conservationReferentielsAns: 7 }));
  const sept = 'Sept ans (règle des sept ans)';
  for (const rang of [RANG.compteRenduSigne, RANG.journalFactures, RANG.envoisPieces, RANG.chantiersComptables, RANG.identiteFiscale, RANG.interventions, RANG.referentiels, RANG.signatureDevis]) {
    assert.ok(lignes[rang].duree.startsWith(sept), `${lignes[rang].donnee} : ${lignes[rang].duree}`);
  }
  assert.equal(lignes[RANG.journalFactures].duree, `${sept} ; jamais pour l’annulation d’une facture annulée sans avoir`);
  assert.equal(lignes[RANG.interventions].duree, `${sept} si une facture ou un avoir émis porte l’intervention, sa suite, son chantier ou son contrat de maintenance ; sinon, celle des données sans lien comptable (trois ans)`);
  assert.equal(lignes[RANG.signatureDevis].duree, `${sept} pour un devis qui a conduit à une facture (à confirmer)`);
  assert.equal(lignes[RANG.sansLienComptable].duree, 'Trois ans (réglage de un à cinq ans ; cinq ans à l’installation), comptés depuis le 31-12 de l’année de l’entrée');
  assert.equal(lignes[RANG.sansLienComptable].nature, 'Réglage de la société (valeur actuelle : trois ans)');
  assert.equal(lignes[RANG.autresTypes].duree, '37 jours (réglage de 1 à 90 jours ; 90 à l’installation)');
  assert.equal(lignes[RANG.autresTypes].nature, 'Réglage de la société (valeur actuelle : 37 jours) ; classement de la fiche intervenant, de la rémunération commerciale et de la prime mensuelle encore à confirmer');
  assert.equal(
    texteRegleDixAns(7),
    'Règle des sept ans (règle légale, fixée dans le code ; LPF art. L102 B, dans la rédaction de l’art. 36 de la loi n° 2026-534 du 25-06-2026, et C. com. art. L123-22) : sept ans comptés depuis le 31-12 de l’année de la date de départ ou, si elle est plus tardive, depuis la clôture de l’exercice qui la contient ; tant que cet exercice n’est pas connu, rien n’est supprimé.',
  );
  // Plus aucune trace de dix ans : ni dans les lignes, ni dans la règle (N3, seule source).
  const textes = [...lignes.flatMap((l) => Object.values(l)), texteRegleDixAns(7)];
  assert.deepEqual(textes.filter((t) => /\bdix\b/i.test(t)), [], 'dix ans écrits en dur');
  // 90 jours et cinq ans ne restent que dans les bornes et la valeur d'installation du réglage, jamais comme valeur actuelle.
  assert.deepEqual(textes.filter((t) => /valeur actuelle : (90 jours|cinq ans)/.test(t)), []);
});

// B3 : « Durées en lettres pour les années (dureeEnAns : « cinq ans », « dix ans »), en chiffres pour les jours » ; consigne de
// Claude Code : « 1 jour » / « N jours ». Lectures écartées : « 1 jours » ; « un ans » ; « 1 an » ou « 5 ans » en chiffres ; une
// majuscule perdue en tête de cellule (« un an (réglage … ») ; « 2 jour ».
test('les jours s’écrivent en chiffres, « 1 jour » au singulier et « N jours » au pluriel ; les années en lettres, « un an » au singulier, avec la majuscule en tête de cellule', () => {
  const un = lignesConservation(valeurs({ conservationJours: 1, conservationSansLienComptableAns: 1 }));
  assert.equal(un[RANG.autresTypes].duree, '1 jour (réglage de 1 à 90 jours ; 90 à l’installation)');
  assert.ok(un[RANG.autresTypes].nature.startsWith('Réglage de la société (valeur actuelle : 1 jour) ;'));
  assert.equal(un[RANG.sansLienComptable].duree, 'Un an (réglage de un à cinq ans ; cinq ans à l’installation), comptés depuis le 31-12 de l’année de l’entrée');
  assert.equal(un[RANG.sansLienComptable].nature, 'Réglage de la société (valeur actuelle : un an)');
  assert.ok(un[RANG.interventions].duree.endsWith('celle des données sans lien comptable (un an)'));

  const deux = lignesConservation(valeurs({ conservationJours: 2, conservationSansLienComptableAns: 2 }));
  assert.equal(deux[RANG.autresTypes].duree, '2 jours (réglage de 1 à 90 jours ; 90 à l’installation)');
  assert.ok(deux[RANG.autresTypes].nature.startsWith('Réglage de la société (valeur actuelle : 2 jours) ;'));
  assert.equal(deux[RANG.sansLienComptable].nature, 'Réglage de la société (valeur actuelle : deux ans)');
  assert.ok(deux[RANG.sansLienComptable].duree.startsWith('Deux ans (réglage'));

  for (const [ans, enLettres] of [[3, 'trois ans'], [4, 'quatre ans'], [5, 'cinq ans']] as const) {
    const lignes = lignesConservation(valeurs({ conservationSansLienComptableAns: ans }));
    assert.equal(lignes[RANG.sansLienComptable].nature, `Réglage de la société (valeur actuelle : ${enLettres})`);
    assert.ok(lignes[RANG.sansLienComptable].duree.startsWith(`${enLettres.charAt(0).toUpperCase()}${enLettres.slice(1)} (réglage`));
  }
  const tous = [...un, ...deux].flatMap((l) => Object.values(l));
  assert.deepEqual(tous.filter((t) => /\b1 jours\b|\bun ans\b|\b[2-9] jour\b|\b\d+ ans?\b/.test(t)), [], 'pluriel faux, ou années en chiffres');
});

// Au-delà de dix, dureeEnAns écrit le nombre en chiffres (comportement de lib/conservationJournal.ts, inchangé) : la valeur de
// l'API reste reprise. Lecture écartée : une durée plafonnée à « dix ans » ou remplacée par la valeur d'installation.
test('une durée légale au-delà de dix ans rendue par l’API est reprise en chiffres, et non ramenée à dix ans', () => {
  const lignes = lignesConservation(valeurs({ conservationReferentielsAns: 12 }));
  assert.equal(lignes[RANG.compteRenduSigne].duree, '12 ans (règle des 12 ans)');
  assert.ok(texteRegleDixAns(12).startsWith('Règle des 12 ans (règle légale'));
});

// Exports ajoutés à lib/conservationJournal.ts (B4), employés par la ligne de l'onglet. Lectures écartées : « un ans » ; un
// nombre en chiffres de un à dix ; un libellé du filtre « Type » avec sa majuscule ou sa précision entre parenthèses.
test('dureeEnAns et nomTypeProtege, exportées pour l’onglet, gardent leur écriture (lettres de un à dix ans, noms en minuscule initiale)', () => {
  assert.deepEqual([1, 2, 5, 10, 11].map(dureeEnAns), ['un an', 'deux ans', 'cinq ans', 'dix ans', '11 ans']);
  assert.deepEqual(['SOCIETE', 'PARAMETRES', 'MAIN_OEUVRE', 'CONSERVATION_JOURNAL', 'COMPTE', 'INTERVENANT'].map(nomTypeProtege), [
    'identité et exercice comptable de la société', 'paramètres', 'mains d’œuvre', 'conservation du journal', 'droits d’un compte', 'fiche intervenant',
  ]);
});

// Cadrage, périmètre 3 et « Tests » : « vérifier que la liste des types protégés affichée vient de l'API ». Les types protégés
// sont nommés dans l'ordre reçu ; les autres types, tous ceux du journal moins ceux-là. Lectures écartées : une liste écrite en
// dur (la ligne des types protégés ne changerait pas avec la réponse) ; un type protégé laissé aussi parmi les « autres
// entrées » ; un type du journal nommé nulle part ; un code (SOCIETE, MAIN_OEUVRE) au lieu de son nom ; « a, b, c et d » écrit
// « a, b, c, d » ; « et » devant un seul nom.
test('les types protégés sont nommés dans l’ordre que rend l’API, les autres types sont tous ceux du journal moins ceux-là, sans code', () => {
  const deuxTypes = lignesConservation(valeurs({ typesReferentielsFacturation: ['CONSERVATION_JOURNAL', 'SOCIETE'] }));
  assert.equal(deuxTypes[RANG.referentiels].donnee, 'Journal des paramètres et des droits : conservation du journal et identité et exercice comptable de la société');
  assert.equal(
    deuxTypes[RANG.autresTypes].donnee,
    'Journal des paramètres et des droits : autres entrées (droits d’un compte, paramètres, modules, rémunération commerciale, prime mensuelle d’un commercial, clés d’intégration, partage public du planning, mains d’œuvre et fiche intervenant)',
  );
  const unType = lignesConservation(valeurs({ typesReferentielsFacturation: ['MAIN_OEUVRE'] }));
  assert.equal(unType[RANG.referentiels].donnee, 'Journal des paramètres et des droits : mains d’œuvre');
  assert.ok(unType[RANG.autresTypes].donnee.includes('(droits d’un compte, paramètres, modules,'));
  assert.ok(!unType[RANG.autresTypes].donnee.includes('mains d’œuvre'), 'type protégé retiré des autres entrées');
});

// Tous les types du journal (liste du serveur, TYPES_JOURNAL_ADMINISTRATION) sont nommés une fois, dans l'une des deux lignes
// du journal des paramètres et des droits, à l'installation. Lecture écartée : un type ajouté au serveur sans libellé à
// l'écran, que l'écran omettrait de la ligne des autres entrées (la liste des autres types est tirée de LIBELLES_TYPES_JOURNAL).
test('à l’installation, chaque type du journal des paramètres et des droits du serveur est nommé, en français, dans l’une des deux lignes de ce journal', () => {
  const lignes = lignesConservation(INSTALLATION);
  const enFrancais = (noms: string[]) => noms.length <= 1 ? noms.join('') : `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`;
  const autres = TYPES_SERVEUR.filter((type) => !PROTEGES_SERVEUR.includes(type));
  assert.deepEqual(Object.keys(LIBELLES_TYPES_JOURNAL).sort(), [...TYPES_SERVEUR].sort(), 'un libellé par type du serveur');
  assert.equal(lignes[RANG.referentiels].donnee, `Journal des paramètres et des droits : ${enFrancais(PROTEGES_SERVEUR.map(nomTypeProtege))}`);
  assert.equal(lignes[RANG.autresTypes].donnee, `Journal des paramètres et des droits : autres entrées (${enFrancais(autres.map(nomTypeProtege))})`);
  for (const type of TYPES_SERVEUR) {
    assert.notEqual(nomTypeProtege(type), type, `${type} nommé par son code`);
    assert.doesNotMatch(nomTypeProtege(type), /[A-Z_]{3,}/, type);
  }
});

// B3 : « Chaque ligne a une source non vide (texte, ou « Celle du compte rendu signé », ou « Aucun texte : … ») ». Toutes les
// cellules sont remplies. Lectures écartées : une source vide ou un tiret ; une ligne légale sans texte cité.
test('aucune ligne sans source : chaque source cite un texte, ou renvoie au compte rendu signé, ou dit « Aucun texte : … » ; aucune cellule vide', () => {
  const REFERENCE = /BOI-|LPF art\.|C\. com\. art\.|C\. civ\. art\.|C\. consom\. art\.|CNIL|fiche F10029/;
  for (const jeu of [INSTALLATION, valeurs({ conservationJours: 1, conservationSansLienComptableAns: 1, conservationReferentielsAns: 7, typesReferentielsFacturation: ['SOCIETE'] })]) {
    for (const ligne of lignesConservation(jeu)) {
      for (const [champ, texte] of Object.entries(ligne)) assert.ok(texte.trim().length > 0, `${ligne.donnee} : ${champ} vide`);
      assert.notEqual(ligne.source.trim(), '—', ligne.donnee);
      assert.ok(
        REFERENCE.test(ligne.source) || ligne.source.startsWith('Celle du compte rendu signé') || ligne.source.startsWith('Aucun texte : '),
        `${ligne.donnee} : source sans texte cité (${ligne.source})`,
      );
    }
  }
  // Les lignes de règle légale citent un texte (et non un renvoi ou « Aucun texte »).
  for (const ligne of lignesConservation(INSTALLATION).filter((l) => l.nature.startsWith('Règle légale'))) {
    assert.match(ligne.source, REFERENCE, ligne.donnee);
  }
});

// Critère observable : « aucun nom de table ni code technique à l'écran (sauf les références des textes : LPF, C. com., BOI) » ;
// B3 : références admises LPF, C. com., C. civ., C. consom., BOI, CNIL, fiche F10029 ; aucun code interne (QN-, RB-, #).
// Tables : noms composés des modèles du schéma Prisma (JournalSaisieChantier, InterventionSignature, ExecutionGenerationVisites…).
// Lectures écartées : le tableau du document recopié avec ses colonnes techniques (`JournalFacture`, cibles `HEURE`, actions
// `MODIFICATION_IDENTITE_FISCALE`, statuts `EMISE`) ; un renvoi à une réserve (R-C3, RB-1, N-B2, QN-C6) ou à une issue (#953) ;
// un nom de champ (conservationJours).
const tousLesTextes = () => [
  TITRE_CONSERVATION, ...COLONNES_CONSERVATION, INTRODUCTION_CONSERVATION, texteRegleDixAns(10), TEXTE_REGLAGES_CONSERVATION,
  AVERTISSEMENT_CONSERVATION_SANS_EXERCICE, TEXTE_VALIDATION_JURISTE, MESSAGE_CONSERVATION_IMPOSSIBLE,
  ...[INSTALLATION, valeurs({ conservationJours: 1, conservationSansLienComptableAns: 2, typesReferentielsFacturation: ['CONSERVATION_JOURNAL', 'SOCIETE'] })]
    .flatMap((jeu) => lignesConservation(jeu).flatMap((l) => Object.values(l))),
];
test('aucun nom de table, de champ ou de code interne à l’écran : seules les références des textes (LPF, C. com., C. civ., C. consom., BOI, CNIL, F10029) s’écrivent en majuscules', () => {
  const tables = [...SCHEMA.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]);
  assert.ok(tables.includes('JournalSaisieChantier') && tables.includes('InterventionSignature'), 'témoin : modèles lus dans le schéma');
  const MAJUSCULES_ADMISES = new Set(['LPF', 'BOI', 'TVA', 'DECLA', 'BIC', 'CNIL']);
  const fautes: string[] = [];
  for (const texte of tousLesTextes()) {
    for (const table of tables.filter((t) => /^[A-Z][a-z]+[A-Z]/.test(t))) if (new RegExp(`\\b${table}\\b`).test(texte)) fautes.push(`table ${table} : ${texte}`);
    if (texte.includes('#')) fautes.push(`# : ${texte}`);
    if (texte.includes('`')) fautes.push(`code entre accents graves : ${texte}`);
    if (/\b(?:QN|QC|QK|RB|NC|R|N|C|E|T)-[A-Z]?\d/.test(texte)) fautes.push(`code de réserve ou de question : ${texte}`);
    if (/\b[A-Z]+_[A-Z_]+\b/.test(texte)) fautes.push(`code en majuscules : ${texte}`);
    if (/\b[a-z]+[A-Z]\w*\b/.test(texte)) fautes.push(`nom de champ : ${texte}`);
    if (/\b[A-Z][a-z]+[A-Z]\w*\b/.test(texte)) fautes.push(`nom composé de table : ${texte}`);
    for (const mot of texte.match(/\b[A-Z]{3,}\b/g) ?? []) if (!MAJUSCULES_ADMISES.has(mot)) fautes.push(`${mot} : ${texte}`);
    for (const code of [...TYPES_SERVEUR, 'HEURE', 'ACHAT', 'CHANTIER', 'DEVIS', 'CLIENT', 'INTERVENTION', 'EMISE', 'REGLEE', 'ANNULEE', 'ANNULATION']) {
      if (new RegExp(`\\b${code}\\b`).test(texte)) fautes.push(`code ${code} : ${texte}`);
    }
  }
  assert.deepEqual(fautes, []);
});

// Critère observable : « Dates écrites JJ-MM (« 31-12 ») » ; une date complète en JJ-MM-AAAA (CLAUDE.md). Lectures écartées :
// « 31/12 », « 31 décembre », « 12-31 », une date ISO AAAA-MM-JJ.
test('les dates s’écrivent « 31-12 » (JJ-MM) et « 25-06-2026 » (JJ-MM-AAAA), jamais « 31/12 », « 31 décembre » ni en AAAA-MM-JJ', () => {
  assert.ok(texteRegleDixAns(10).includes('comptés depuis le 31-12 de l’année de la date de départ ou, si elle est plus tardive, depuis la clôture de l’exercice qui la contient'));
  assert.ok(texteRegleDixAns(10).includes('loi n° 2026-534 du 25-06-2026'));
  assert.ok(lignesConservation(INSTALLATION)[RANG.sansLienComptable].duree.includes('comptés depuis le 31-12 de l’année de l’entrée'));
  for (const texte of tousLesTextes()) {
    assert.doesNotMatch(texte, /\d\s*\/\s*\d/, texte);
    assert.doesNotMatch(texte, /\b(janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)\b/i, texte);
    assert.doesNotMatch(texte, /\b\d{4}-\d{2}-\d{2}\b/, texte);
    assert.doesNotMatch(texte, /\b12-31\b/, texte);
  }
});

// Règle des dix ans au-dessus du tableau, à l'installation : règle (d) (31-12 de l'année ou clôture de l'exercice, la plus
// tardive), plancher légal et sources (LPF art. L102 B dans la rédaction de la loi n° 2026-534, C. com. art. L123-22), aucune
// suppression tant que l'exercice n'est pas connu. Lectures écartées : le 31-12 seul ; la clôture seule ; dix ans sans point de
// départ ; une règle sans source ; l'absence du repli sans exercice.
test('la règle des dix ans, au-dessus du tableau, nomme la date la plus tardive du 31-12 et de la clôture, ses sources et le repli sans exercice connu', () => {
  assert.equal(
    texteRegleDixAns(10),
    'Règle des dix ans (règle légale, fixée dans le code ; LPF art. L102 B, dans la rédaction de l’art. 36 de la loi n° 2026-534 du 25-06-2026, et C. com. art. L123-22) : dix ans comptés depuis le 31-12 de l’année de la date de départ ou, si elle est plus tardive, depuis la clôture de l’exercice qui la contient ; tant que cet exercice n’est pas connu, rien n’est supprimé.',
  );
});

// Textes fixes de l'onglet. Cadrage, périmètre 2 (introduction, avertissement, renvoi vers « Journal », phrase finale) et
// périmètre 3 (message d'échec, mot pour mot) ; N4 (« jamais supprimés par cette purge » ; durées des autres données à fixer pour
// le registre) ; N11 (« page Société (menu « Réglages ») ») ; N5 (classement à confirmer, ligne des autres entrées) ; B4.
// Lectures écartées : « jamais supprimés par Iris » (N4 : ce n'est vrai que de cette purge) ; un avertissement qui ne dit pas où
// saisir la date ; un renvoi à un écran de réglage dans l'onglet lui-même (C1 : les réglages restent dans « Journal ») ; un
// message d'échec autre que celui du cadrage.
test('textes fixes : titre, colonnes, introduction (N4), renvoi vers l’onglet « Journal », avertissement sans exercice (N11), phrase du juriste, message d’échec (cadrage, périmètre 3)', () => {
  assert.equal(TITRE_CONSERVATION, 'Durées de conservation des données');
  assert.deepEqual([...COLONNES_CONSERVATION], ['Donnée', 'Durée', 'Point de départ', 'Nature', 'Source', 'Application']);
  assert.equal(
    INTRODUCTION_CONSERVATION,
    'Durées pendant lesquelles Iris conserve les entrées de ses journaux et les comptes rendus signés, qu’il supprime à leur échéance. Les factures, avoirs, devis, clients, chantiers et interventions ne sont jamais supprimés par cette purge ; la durée de conservation des autres données reste à fixer par la société pour son registre des traitements.',
  );
  assert.ok(!INTRODUCTION_CONSERVATION.includes('jamais supprimés par Iris'), 'N4');
  assert.equal(TEXTE_REGLAGES_CONSERVATION, 'Les deux durées réglables se modifient dans l’onglet « Journal », par le super administrateur ; chaque changement est journalisé. Les durées légales ne se modifient pas.');
  assert.equal(
    AVERTISSEMENT_CONSERVATION_SANS_EXERCICE,
    'Aucune donnée liée à la comptabilité n’est supprimée : la date de clôture de l’exercice n’est pas renseignée. Le super administrateur la saisit dans la page Société (menu « Réglages »), bloc « Exercice comptable ». Une entrée antérieure au premier exercice n’est pas supprimée non plus.',
  );
  assert.equal(TEXTE_VALIDATION_JURISTE, 'La durée des données sans lien comptable, la qualification des signatures et l’information des salariés et des clients restent à faire valider par le juriste ou le délégué à la protection des données de la société.');
  assert.equal(MESSAGE_CONSERVATION_IMPOSSIBLE, 'Les durées de conservation n’ont pas pu être chargées. Rechargez la page pour réessayer.');
  assert.ok(lignesConservation(INSTALLATION)[RANG.autresTypes].nature.endsWith('; classement de la fiche intervenant, de la rémunération commerciale et de la prime mensuelle encore à confirmer'), 'N5');
});

// B4 : libellé du réglage de l'onglet « Journal » sorti en constante, sans changer (journal-administration.spec.ts le lit mot pour
// mot). Lecture écartée : un libellé changé au passage.
test('le libellé du réglage de la durée du journal, sorti en constante, est inchangé (B4)', () => {
  assert.equal(LIBELLE_CONSERVATION_JOURNAL_JOURS, 'Durée de conservation des autres entrées (jours, 90 au plus)');
});

test('les textes de l’onglet n’emploient que l’apostrophe typographique', () => {
  for (const texte of tousLesTextes()) assert.ok(!texte.includes('\''), texte);
});

// Cadrage, périmètre 4 (« fonction pure […] ; aucun import ») corrigé par B4 (« la lib importe lib/conservationJournal.ts ») :
// aucun autre import, ni api.ts, ni React. Lecture écartée : une lecture de l'API dans la bibliothèque des lignes.
test('la bibliothèque des lignes n’importe que lib/conservationJournal.ts (B4) et ne lit aucune API', () => {
  const imports = [...SOURCE_LIB.matchAll(/^import\b[^;]*?from '([^']+)'/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ['./conservationJournal']);
  // Code seul, sans les commentaires (l'en-tête cite « import.meta.env » pour dire qu'il ne le lit pas).
  const code = SOURCE_LIB.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.doesNotMatch(code, /apiFetch|fetch\(|import\.meta|useEffect|useState/);
});
