// Lot (k), sous-lot K-3b-1 : formulaires pour noter et annuler la résiliation d'un contrat récurrent, et filtre « Résiliés à
// clôturer » de la liste (issue #995 ; après K-3a-2a, #1000). Règles d'affichage de client/src/lib/resiliationContrat.ts, qui
// reflètent celles du serveur (contratsRecurrents/resiliation.ts), seul juge. Aucun montant n'est calculé par l'écran.
//
// Décisions appliquées (réponses de Nelson du 22-12-2026 aux cartes de K-3, issue #995, mot pour mot) : « Oui, motifs légaux
// compris » ; « Au jour près » ; « À la main » (carte du choix 5 : « Clôture manuelle, comme aujourd'hui : Iris liste les
// contrats résiliés dont la date d'effet est passée ») ; « Avant l'effet, accord noté ».
// Cadrage K-3b-1, après le contrôle de cohérence (mode 1) : R1 (confirmation d'une date d'effet passée, jour inconnu compris),
// C1 (« Notée le JJ-MM-AAAA HH:MM par Nom », entrée RESILIATION la plus récente), C2 (aide de l'annulation : avoir total, ou
// brouillon abandonné), C3 (T4 et T7 mot pour mot de l'avis de l'expert-comptable du 23-12-2026, apostrophes typographiques ;
// les autres aides rédigées par Claude Code, choix par défaut, à confirmer), T1 à T4 ; lectures déclarées du cadrage (défaut
// d'information proposé seulement avec une reconduction tacite ; seconde phrase de T7 pour la société et le régime « Oui » ;
// T7 provisoire, fin de l'engagement initial seulement, Q2 en attente ; liste réduite de la société, miroir de R3 de #1000).
//
// `test:unit` tourne avec TZ=Pacific/Gambier (UTC−9) : une date seule lue au fuseau du processus, et non telle qu'écrite, s'y
// voit (la veille ; le 31-12 pour un 1er janvier).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
  LIBELLES_NATURE_RESILIATION, LIBELLES_STATUT, type ContratRecurrent, type EntreeJournalContrat, type NatureResiliation,
} from '../src/lib/contratsRecurrents.ts';
import {
  AIDE_ANNULATION, AIDE_CORRECTION, AIDE_DEFAUT_INFORMATION, AIDE_JUSQU_AU_TERME, AIDE_MOTIF_LEGAL, AIDE_RETRACTATION, FILTRE_RESILIES_A_CLOTURER, LIBELLE_BOUTON_CORRECTION,
  LIBELLE_CASE_JUSQU_AU_TERME, ORDRE_NATURES_RESILIATION, REFUS_MEME_DATE, aideDelaiRetractation, aideNature, annulationProposee, avertissementEngagement,
  caseJusquAuTermeProposee, corpsAnnulation, corpsCorrection, corpsResiliation, correctionNotee, correctionProposee, effetPasse, erreurSaisieAnnulation,
  erreurSaisieCorrection, erreurSaisieResiliation, ligneResiliationListe, naturesProposees, notationResiliation, resilieACloturer, texteEffetCorrigePasse,
  texteEffetPasse, type SaisieAnnulation, type SaisieResiliation,
} from '../src/lib/resiliationContrat.ts';
// Lot K-3b-3 : canal de la résiliation (liste fixe et obligatoire, précision pour « autre », date d'envoi facultative).
import {
  AIDE_DATE_ENVOI, CANAL_PRECISION_MAX, CANAL_PRECISION_MIN, intituleCanalSaisie,
} from '../src/lib/resiliationContrat.ts';
import { LIBELLES_CANAL_RESILIATION, ORDRE_CANAUX_RESILIATION } from '../src/lib/contratsRecurrents.ts';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const RESILIATION_SERVEUR = readFileSync(path.resolve(ICI, '..', '..', 'server', 'src', 'domaines', 'contratsRecurrents', 'resiliation.ts'), 'utf8');
const COMPOSANT = path.resolve(ICI, '..', 'src', 'components', 'ResiliationContrat.tsx');
const listeDuServeur = (texte: string, nom: string): string[] => {
  const trouvee = texte.match(new RegExp(`export const ${nom} = \\[([^\\]]*)\\] as const;`));
  assert.ok(trouvee, `${nom} relevée dans les sources du serveur`);
  return [...trouvee[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
};
// Textes de l'avis de l'expert-comptable du 23-12-2026 (section 6, T4 et T7), copiés tels qu'il les écrit (apostrophes droites) ;
// le cadrage les reprend avec des apostrophes typographiques (C3 du contrôle du cadrage).
const typographique = (texte: string) => texte.replaceAll('\'', '’');
const T4_AVIS = 'Le client ne doit rien pour le service rendu avant sa rétractation si vous n\'avez pas recueilli, sur papier ou sur support durable, sa demande expresse de commencer avant la fin du délai, ou si vous ne l\'avez pas informé des frais dus dans ce cas. Date d\'effet : la veille du début du contrat. Sinon : le jour où il vous a communiqué sa rétractation.';
const T7_AVIS = (finFr: string) => `La date d'effet précède la fin de l'engagement (${finFr}) : la facturation s'arrête à la date d'effet et l'engagement restant n'est pas facturé.`;
const T7_SUITE_AVIS = 'Sauf faute du client ou clause du contrat, un contrat à durée déterminée s\'exécute jusqu\'à son terme.';

const TOUTES: NatureResiliation[] = ['ORDINAIRE', 'DEFAUT_INFORMATION', 'RETRACTATION', 'FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT'];

// --- Natures proposées ---------------------------------------------------------------------------------------------------
// Cadrage, périmètre 1 : « Nature : liste des cinq natures (libellés LIBELLES_NATURE_RESILIATION) ; la société n'a que
// « Ordinaire, avec le préavis du contrat » (liste réduite, miroir du refus serveur) » ; lecture déclarée : défaut
// d'information proposé seulement si la reconduction tacite est prévue (le serveur le refuse sinon). Aucun choix d'initiative
// par défaut : sans initiative, aucune nature. Écarte : une liste de la société qui garderait un motif légal (le serveur le
// refuse, REFUS_MOTIF_LEGAL_SOCIETE) ; le défaut d'information proposé sans reconduction tacite (refusé à coup sûr) ou retiré
// avec elle ; une reconduction « null » (contrat d'avant K-3a-1) lue comme prévue ; un ordre ou une liste autres que ceux du
// serveur ; des natures proposées avant le choix de l'initiative.
test('natures proposées : aucune sans initiative ; « La société » : l’ordinaire seul ; « Le client » : les cinq, dans l’ordre du serveur, le défaut d’information seulement avec une reconduction tacite', () => {
  assert.deepEqual(ORDRE_NATURES_RESILIATION, listeDuServeur(RESILIATION_SERVEUR, 'NATURES_RESILIATION'), 'même ordre que le serveur');
  assert.deepEqual(ORDRE_NATURES_RESILIATION, TOUTES);
  for (const reconduction of [true, false, null, undefined]) {
    assert.deepEqual(naturesProposees('', reconduction), [], `sans initiative (${reconduction})`);
    assert.deepEqual(naturesProposees('SOCIETE', reconduction), ['ORDINAIRE'], `société (${reconduction})`);
  }
  assert.deepEqual(naturesProposees('CLIENT', true), TOUTES);
  for (const reconduction of [false, null, undefined]) {
    assert.deepEqual(naturesProposees('CLIENT', reconduction), ['ORDINAIRE', 'RETRACTATION', 'FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT'], `client, reconduction ${reconduction}`);
  }
  for (const nature of TOUTES) assert.ok(LIBELLES_NATURE_RESILIATION[nature], `libellé de ${nature}`);
  // Miroirs des refus du serveur : la société n'a que l'ordinaire ; le défaut d'information exige une reconduction tacite.
  assert.ok(RESILIATION_SERVEUR.includes('if (initiative === \'SOCIETE\' && nature !== \'ORDINAIRE\') return res.status(400).json({ error: REFUS_MOTIF_LEGAL_SOCIETE });'), 'refus du serveur : société, ordinaire seul');
  assert.ok(RESILIATION_SERVEUR.includes('if (contrat.reconductionTacite !== true || !finEng) return refus(400,'), 'refus du serveur : défaut d’information sans reconduction tacite');
});

// --- Aides selon la nature -----------------------------------------------------------------------------------------------
// Cadrage, périmètre 1 : ordinaire « Préavis du contrat : N mois. Date d’effet au plus tôt la veille du même jour, N mois après
// la réception (le jour ramené au dernier jour du mois s’il n’existe pas). » (lot K-3 « préavis veille » : réponse de Nelson du
// 23-12-2026, « La veille du même jour », texte de C2 du contrôle de cohérence ; écarte l'aide d'avant, « le même quantième, N
// mois après la réception (le dernier jour du mois s’il n’existe pas) », fausse d'un jour) ; « Aucun préavis : date d’effet au
// plus tôt le jour de la réception. » ; préavis non renseigné : « Renseignez d’abord le préavis du contrat. » ; autre motif légal « Date d’effet au
// plus tôt le jour de la réception, sans préavis. » ; rétractation : T4 ; défaut d'information : « Pour un client consommateur
// ou non-professionnel, après la reconduction tacite du contrat. », suivi, à la demande de Claude Code (réponse 1 du
// 23-12-2026, phrase voulue), de la règle de date commune aux motifs légaux, « Date d’effet au plus tôt le jour de la
// réception, sans préavis. ». Écarte : un préavis écrit en dur (1 et 3 mois donnent deux textes) ; un préavis nul lu comme non
// renseigné (test de vérité au lieu de null) ou l'inverse ; une aide de l'ordinaire servie à un motif légal ; T4 reformulé ;
// une aide sans nature ; le défaut d'information sans sa règle de date, ou avec celle de l'ordinaire.
test('aide de la nature : ordinaire selon le préavis du contrat (N mois, aucun, non renseigné) ; motif légal sans préavis ; rétractation : T4 de l’avis mot pour mot ; défaut d’information ; rien sans nature', () => {
  assert.equal(aideNature('ORDINAIRE', { preavisMois: 1 }), 'Préavis du contrat : 1 mois. Date d’effet au plus tôt la veille du même jour, 1 mois après la réception (le jour ramené au dernier jour du mois s’il n’existe pas).');
  assert.equal(aideNature('ORDINAIRE', { preavisMois: 3 }), 'Préavis du contrat : 3 mois. Date d’effet au plus tôt la veille du même jour, 3 mois après la réception (le jour ramené au dernier jour du mois s’il n’existe pas).');
  assert.equal(aideNature('ORDINAIRE', { preavisMois: 0 }), 'Aucun préavis : date d’effet au plus tôt le jour de la réception.');
  for (const preavis of [null, undefined]) assert.equal(aideNature('ORDINAIRE', { preavisMois: preavis }), 'Renseignez d’abord le préavis du contrat.', String(preavis));
  for (const nature of ['FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT'] as const) {
    for (const preavisMois of [0, 2, null]) assert.equal(aideNature(nature, { preavisMois }), 'Date d’effet au plus tôt le jour de la réception, sans préavis.', `${nature}, préavis ${preavisMois}`);
  }
  assert.equal(AIDE_MOTIF_LEGAL, 'Date d’effet au plus tôt le jour de la réception, sans préavis.');
  // T4, mot pour mot (apostrophes typographiques), quel que soit le préavis.
  assert.equal(AIDE_RETRACTATION, typographique(T4_AVIS));
  for (const preavisMois of [0, 1, null]) assert.equal(aideNature('RETRACTATION', { preavisMois }), typographique(T4_AVIS));
  // Défaut d'information : texte du cadrage, puis la règle de date des motifs légaux (réponse 1 de Claude Code), quel que
  // soit le préavis du contrat.
  const aideDefaut = 'Pour un client consommateur ou non-professionnel, après la reconduction tacite du contrat. Date d’effet au plus tôt le jour de la réception, sans préavis.';
  assert.equal(AIDE_DEFAUT_INFORMATION, aideDefaut);
  for (const preavisMois of [0, 1, 3, null]) assert.equal(aideNature('DEFAUT_INFORMATION', { preavisMois }), aideDefaut, `défaut d’information, préavis ${preavisMois}`);
  assert.ok(aideDefaut.endsWith(AIDE_MOTIF_LEGAL), 'même règle de date que les autres motifs légaux');
  assert.equal(aideNature('', { preavisMois: 1 }), '');
  for (const nature of TOUTES) {
    const aide = aideNature(nature, { preavisMois: 2 });
    assert.ok(aide && !aide.includes('\''), `${nature} : apostrophes typographiques (« ${aide} »)`);
  }
});

// N-1000-3 (cadrage, périmètre 5) : aide d'une rétractation, sans refus, avec la date de signature ; lecture déclarée :
// « contrat conclu à distance ou hors établissement » ; aucune date limite calculée. Texte reformulé par Claude Code pour
// éviter la répétition (réponse 2 du 23-12-2026) : « Contrat signé le JJ-MM-AAAA : pour un contrat conclu à distance ou hors
// établissement, le délai de rétractation est de 14 jours après sa conclusion, prolongé de 12 mois si le client n’a pas reçu
// l’information sur ce droit. », et « Date de signature non renseignée : » suivi de la même règle. Date seule lue telle
// qu'écrite : un 1er janvier reste le 01-01 au fuseau de Gambier. Écarte : une date ISO ou décalée d'un jour ; une date limite
// calculée (15-01-2027 + 14 jours, ou + 12 mois) ; la phrase de la date connue servie sans date.
test('délai de rétractation (N-1000-3) : « Contrat signé le JJ-MM-AAAA : … » avec la date de signature, sans date limite calculée ; « Date de signature non renseignée : … » sans elle', () => {
  const regle = 'pour un contrat conclu à distance ou hors établissement, le délai de rétractation est de 14 jours après sa conclusion, prolongé de 12 mois si le client n’a pas reçu l’information sur ce droit';
  assert.equal(aideDelaiRetractation('2027-01-01T00:00:00.000Z'), `Contrat signé le 01-01-2027 : ${regle}.`);
  assert.equal(aideDelaiRetractation('2027-01-15'), `Contrat signé le 15-01-2027 : ${regle}.`);
  for (const absente of [null, undefined, '']) {
    assert.equal(aideDelaiRetractation(absente), `Date de signature non renseignée : ${regle}.`, String(absente));
  }
  const avecDate = aideDelaiRetractation('2027-01-15T00:00:00.000Z');
  assert.deepEqual(avecDate.match(/\d{2}-\d{2}-\d{4}/g), ['15-01-2027'], 'une seule date : la signature, aucune date limite');
  assert.doesNotMatch(avecDate, /\d{4}-\d{2}-\d{2}/);
});

// --- T7 : date d'effet avant la fin de l'engagement ----------------------------------------------------------------------
// Cadrage, périmètre 5 (N-1000-1), et T2 du contrôle du cadrage : nature ordinaire et date d'effet avant la fin de
// l'engagement de l'échéancier (`finEngagement`, AAAA-MM-JJ), texte T7 de l'avis ; seconde phrase quand la société résilie
// le contrat d'un client au régime « Oui » (lecture retenue de « consommateur ») ; sans refus. Fin d'engagement le
// 31-12-2027. Écarte : `<=` au lieu de `<` (effet le jour même de la fin : averti à tort) ; `>` (effet le lendemain averti) ;
// T7 pour un motif légal (rétractation, inexécution, motif prévu au contrat, défaut d'information) ; T7 sans fin d'engagement
// (contrat sans engagement) ou sans date d'effet ; la seconde phrase pour le client, pour la société au régime « Non » ou non
// renseigné ; la date de la fin d'engagement en ISO ou décalée.
test('T7 : averti pour une résiliation ordinaire dont l’effet précède la fin de l’engagement (la veille oui, le jour même et le lendemain non) ; jamais pour un motif légal ni sans fin d’engagement ; seconde phrase pour la société et le régime « Oui » seulement', () => {
  const t7 = typographique(T7_AVIS('31-12-2027'));
  const t7Societe = `${t7} ${typographique(T7_SUITE_AVIS)}`;
  assert.equal(avertissementEngagement('ORDINAIRE', 'CLIENT', '2027-12-30', '2027-12-31', false), t7, 'la veille de la fin');
  assert.equal(avertissementEngagement('ORDINAIRE', 'CLIENT', '2027-01-01', '2027-12-31', null), t7, 'bien avant la fin');
  assert.equal(avertissementEngagement('ORDINAIRE', 'CLIENT', '2027-12-31', '2027-12-31', false), null, 'effet le jour de la fin : rien');
  assert.equal(avertissementEngagement('ORDINAIRE', 'CLIENT', '2028-01-01', '2027-12-31', false), null, 'effet après la fin : rien');
  // Fin d'engagement rendue en date-heure : même jour.
  assert.equal(avertissementEngagement('ORDINAIRE', 'CLIENT', '2027-12-30', '2027-12-31T00:00:00.000Z', false), t7);
  // Seconde phrase : la société, client au régime « Oui » ; jamais le client ; jamais au régime « Non » ou non renseigné.
  assert.equal(avertissementEngagement('ORDINAIRE', 'SOCIETE', '2027-12-30', '2027-12-31', true), t7Societe);
  assert.equal(avertissementEngagement('ORDINAIRE', 'SOCIETE', '2027-12-31', '2027-12-31', true), null, 'société, effet le jour de la fin : rien');
  for (const regime of [false, null, undefined]) assert.equal(avertissementEngagement('ORDINAIRE', 'SOCIETE', '2027-12-30', '2027-12-31', regime), t7, `société, régime ${regime}`);
  assert.equal(avertissementEngagement('ORDINAIRE', 'CLIENT', '2027-12-30', '2027-12-31', true), t7, 'client au régime « Oui » : une phrase');
  assert.equal(avertissementEngagement('ORDINAIRE', '', '2027-12-30', '2027-12-31', true), t7, 'initiative non choisie : une phrase');
  // Motif légal : jamais.
  for (const nature of ['RETRACTATION', 'FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT', 'DEFAUT_INFORMATION', ''] as const) {
    for (const initiative of ['CLIENT', 'SOCIETE'] as const) assert.equal(avertissementEngagement(nature, initiative, '2027-01-01', '2027-12-31', true), null, `${nature || 'sans nature'}, ${initiative}`);
  }
  // Sans fin d'engagement (contrat sans engagement, échéancier illisible) ou sans date d'effet : rien.
  for (const fin of [null, undefined, '']) assert.equal(avertissementEngagement('ORDINAIRE', 'SOCIETE', '2027-01-01', fin, true), null, `fin ${fin}`);
  assert.equal(avertissementEngagement('ORDINAIRE', 'SOCIETE', null, '2027-12-31', true), null, 'sans date d’effet');
  // Premier janvier : pas de recul au 31-12 au fuseau du processus.
  assert.equal(avertissementEngagement('ORDINAIRE', 'CLIENT', '2027-06-30', '2028-01-01', false), typographique(T7_AVIS('01-01-2028')));
});

// --- Date d'effet passée (R1 du contrôle du cadrage) ---------------------------------------------------------------------
// Cadrage, périmètre 1 : si la date d'effet précède le jour de la société (`aujourdhui` de l'échéancier), ou si ce jour est
// inconnu, l'envoi demande une confirmation, avec « La date d’effet, le JJ-MM-AAAA, est passée : une fois notée, la
// résiliation ne pourra plus être annulée ni corrigée, et la facturation s’arrêtera à cette date. ». Le serveur annule
// jusqu'au jour de la date d'effet inclus (`aujourdhui > effet` refusé) : l'effet du jour même n'est pas passé. Écarte : `<=`
// (confirmation demandée pour un effet du jour, encore annulable) ; une comparaison au lendemain ; un jour inconnu traité comme
// « pas passée » (rien ne serait confirmé quand l'échéancier est illisible) ; une date ISO dans le texte. Depuis le lot K-3a-4
// (réponse de Nelson du 23-12-2026, « Oui, correction motivée » ; N5 de #1003, N6 du contrôle du cadrage), le texte ne dit plus
// « ni corrigée » : il dit que la date d'effet se corrige avec un motif, et ses limites (refus provisoire après un crédit ou la
// facture de l'engagement restant, choix par défaut à confirmer). Écarte aussi : « ni corrigée », devenu faux.
test('date d’effet passée : confirmation si l’effet précède le jour de la société ou si ce jour est inconnu ; ni le jour même ni après ; texte en JJ-MM-AAAA', () => {
  assert.equal(effetPasse('2027-03-16', '2027-03-17'), true, 'la veille');
  assert.equal(effetPasse('2026-12-31', '2027-01-01'), true, 'la veille, d’une année sur l’autre');
  assert.equal(effetPasse('2027-03-17', '2027-03-17'), false, 'le jour même');
  assert.equal(effetPasse('2027-03-18', '2027-03-17'), false, 'le lendemain');
  assert.equal(effetPasse('2027-03-16', '2027-03-17T00:00:00.000Z'), true, 'jour rendu en date-heure');
  assert.equal(effetPasse('2027-03-17', '2027-03-17T00:00:00.000Z'), false, 'jour rendu en date-heure, le jour même');
  for (const inconnu of [undefined, '']) {
    for (const effet of ['2020-01-01', '2027-03-17', '2099-12-31']) assert.equal(effetPasse(effet, inconnu), true, `jour inconnu (${String(inconnu)}), effet ${effet}`);
  }
  assert.equal(texteEffetPasse('2027-03-16'), 'La date d’effet, le 16-03-2027, est passée : une fois notée, la résiliation ne pourra plus être annulée (sa date d’effet se corrigera seulement avec un motif, tant qu’aucune part n’est créditée ni l’engagement restant facturé), et la facturation s’arrêtera à cette date.');
  assert.equal(texteEffetPasse('2027-01-01'), 'La date d’effet, le 01-01-2027, est passée : une fois notée, la résiliation ne pourra plus être annulée (sa date d’effet se corrigera seulement avec un motif, tant qu’aucune part n’est créditée ni l’engagement restant facturé), et la facturation s’arrêtera à cette date.');
  assert.doesNotMatch(texteEffetPasse('2027-03-16'), /ni corrigée/, 'plus de « ni corrigée »');
  // Audit des droits de #1002 (N1) : jour de référence le plus tardif du serveur (fiche chargée) et du navigateur (à l'envoi) ;
  // un navigateur en retard ne fait pas oublier le jour du serveur ; jour inconnu : confirmation, sans affirmer la date passée.
  assert.equal(effetPasse('2027-03-17', '2027-03-17', '2027-03-18'), true, 'fiche chargée la veille, envoi après minuit');
  assert.equal(effetPasse('2027-03-18', '2027-03-17', '2027-03-18'), false, 'effet du jour du navigateur');
  assert.equal(effetPasse('2027-03-16', '2027-03-17', '2027-03-10'), true, 'navigateur en retard : le jour du serveur compte');
  assert.equal(effetPasse('2027-03-17', '2027-03-17', '2027-03-10'), false, 'navigateur en retard, effet du jour du serveur');
  assert.equal(effetPasse('2099-01-01', undefined, '2027-03-17'), true, 'jour de la société inconnu');
  assert.equal(texteEffetPasse('2099-01-01', false), 'Le jour de la société n’a pas pu être lu : si la date d’effet, le 01-01-2099, est passée, la résiliation ne pourra plus être annulée une fois notée (sa date d’effet se corrigera seulement avec un motif, tant qu’aucune part n’est créditée ni l’engagement restant facturé), et la facturation s’arrêtera à cette date.');
});

// --- Contrôles de saisie et corps envoyé ---------------------------------------------------------------------------------
// Cadrage, périmètre 1 : « dates envoyées telles que saisies (le serveur lit JJ-MM-AAAA) » ; hors périmètre : « jusqu'au
// terme » (K-3a-3 ; T3 du contrôle du cadrage : le corps ne porte jamais `jusquAuTerme`). Saisie incomplète : un message,
// sans requête ; la nature doit être l'une des natures proposées (« La société » ne garde pas un motif légal). Écarte : des
// dates converties en AAAA-MM-JJ (ou au fuseau du processus) ; une date impossible (31-02) ou ISO admise ; un corps qui porte
// une clé en trop ; un motif légal envoyé pour la société ; l'ordre des contrôles changé (initiative d'abord).
// Lot K-3b-3 (canal obligatoire, option recommandée appliquée, choix par défaut, à confirmer) : la saisie complète porte un canal,
// que le corps envoie (contrôles du canal : tests du lot K-3b-3, plus bas).
test('saisie d’une résiliation : initiative, nature proposée, dates JJ-MM-AAAA valides ; corps aux dates saisies, sans « jusqu’au terme »', () => {
  const complete: SaisieResiliation = { dateDemande: ' 10-02-2027 ', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '10-03-2027 ', motif: 'Déménagement du client', canal: 'LETTRE_RECOMMANDEE' };
  const natures = naturesProposees('CLIENT', true);
  assert.equal(erreurSaisieResiliation(complete, natures), null);
  assert.equal(erreurSaisieResiliation({ ...complete, initiative: '' }, natures), 'Indiquez qui résilie : le client ou la société.');
  assert.equal(erreurSaisieResiliation({ ...complete, initiative: '', nature: '', dateDemande: '', dateEffet: '' }, natures), 'Indiquez qui résilie : le client ou la société.', 'initiative contrôlée d’abord');
  assert.equal(erreurSaisieResiliation({ ...complete, nature: '' }, natures), 'Indiquez la nature de la résiliation.');
  // La société ne garde pas un motif légal : la nature doit être proposée.
  assert.equal(erreurSaisieResiliation({ ...complete, initiative: 'SOCIETE', nature: 'RETRACTATION' }, naturesProposees('SOCIETE', true)), 'Indiquez la nature de la résiliation.');
  assert.equal(erreurSaisieResiliation({ ...complete, initiative: 'SOCIETE' }, naturesProposees('SOCIETE', true)), null);
  assert.equal(erreurSaisieResiliation({ ...complete, nature: 'DEFAUT_INFORMATION' }, naturesProposees('CLIENT', false)), 'Indiquez la nature de la résiliation.', 'défaut d’information sans reconduction');
  for (const date of ['', '2027-02-10', '31-02-2027', '10/02/2027', '1-2-2027', '00-01-0000']) {
    assert.equal(erreurSaisieResiliation({ ...complete, dateDemande: date }, natures), 'Date de réception de la résiliation invalide (JJ-MM-AAAA).', `réception « ${date} »`);
    assert.equal(erreurSaisieResiliation({ ...complete, dateEffet: date }, natures), 'Date d’effet invalide (JJ-MM-AAAA).', `effet « ${date} »`);
  }
  assert.equal(erreurSaisieResiliation({ ...complete, dateEffet: '29-02-2028' }, natures), null, '29-02 d’une année bissextile');
  const corps = corpsResiliation(complete, 'Déménagement du client');
  assert.deepEqual(corps, { dateDemande: '10-02-2027', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '10-03-2027', motif: 'Déménagement du client', canal: 'LETTRE_RECOMMANDEE' });
  assert.deepEqual(Object.keys(corps).sort(), ['canal', 'dateDemande', 'dateEffet', 'initiative', 'motif', 'nature']);
  for (const saisie of [complete, { ...complete, initiative: 'SOCIETE' as const }, { ...complete, nature: 'RETRACTATION' as const }]) {
    assert.ok(!('jusquAuTerme' in corpsResiliation(saisie, 'Motif')) && !/jusqu/i.test(JSON.stringify(corpsResiliation(saisie, 'Motif'))), 'jamais « jusqu’au terme »');
  }
});

// --- Facturation de l'engagement restant jusqu'au terme (lot K-3a-3b) -------------------------------------------------------
// Réponses de Nelson du 23-12-2026 : « Une facture unique à la date d'effet », « Aussi pendant une reconduction ». Cadrage
// K-3a-3b, périmètre 1 : case « Facturer l'engagement restant jusqu'au terme (facture unique) », proposée seulement pour
// l'initiative « Le client », la nature ordinaire et un régime consommateur qui n'est pas « Oui » (choix C1, à confirmer) ; N1 du
// contrôle du cadrage : masquée sans durée d'engagement, montrée avec un régime non renseigné (le serveur refuse avec son texte).
// Le serveur juge le type du client (particulier, entité publique), le régime vide et le terme. La garde de K-3b-1 qui
// interdisait toute mention de « jusqu'au terme » dans le composant (T3 de son contrôle) est remplacée, sur instruction de Claude
// Code, par la garde ci-dessous : la case existe, mais ne se montre et ne part que là où elle est proposée.
// Écarte : la case proposée à la société, pour un motif légal, au régime « Oui » ou sans durée d'engagement ; la case masquée au
// régime non renseigné (N1) ; un régime « Non » (faux) traité comme « Oui ».
test('case « jusqu’au terme » proposée : le client, résiliation ordinaire, régime qui n’est pas « Oui », durée d’engagement renseignée ; jamais sinon', () => {
  const contrat = (extra: Partial<Pick<ContratRecurrent, 'regimeConsommateur' | 'dureeEngagementMois'>> = {}) => ({ regimeConsommateur: false, dureeEngagementMois: 12, ...extra }) as Pick<ContratRecurrent, 'regimeConsommateur' | 'dureeEngagementMois'>;
  assert.equal(caseJusquAuTermeProposee('CLIENT', 'ORDINAIRE', contrat()), true);
  assert.equal(caseJusquAuTermeProposee('CLIENT', 'ORDINAIRE', contrat({ dureeEngagementMois: 36 })), true);
  for (const regime of [null, undefined]) assert.equal(caseJusquAuTermeProposee('CLIENT', 'ORDINAIRE', contrat({ regimeConsommateur: regime })), true, `régime non renseigné (${String(regime)}) : montrée, le serveur refuse (N1)`);
  assert.equal(caseJusquAuTermeProposee('CLIENT', 'ORDINAIRE', contrat({ regimeConsommateur: true })), false, 'régime « Oui »');
  for (const duree of [null, undefined]) assert.equal(caseJusquAuTermeProposee('CLIENT', 'ORDINAIRE', contrat({ dureeEngagementMois: duree })), false, `sans durée d’engagement (${String(duree)})`);
  assert.equal(caseJusquAuTermeProposee('SOCIETE', 'ORDINAIRE', contrat()), false, 'la société');
  assert.equal(caseJusquAuTermeProposee('', 'ORDINAIRE', contrat()), false, 'initiative non choisie');
  for (const nature of ['DEFAUT_INFORMATION', 'RETRACTATION', 'FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT', ''] as const) {
    assert.equal(caseJusquAuTermeProposee('CLIENT', nature, contrat()), false, `le client, ${nature || 'sans nature'}`);
  }
  assert.equal(LIBELLE_CASE_JUSQU_AU_TERME, 'Facturer l’engagement restant jusqu’au terme (facture unique)');
});

// Cadrage, périmètre 1 : « Corps : `jusquAuTerme: true` seulement si cochée » ; décochée, aucune clé (le corps reste celui de
// K-3b-1). Écarte : `jusquAuTerme: false` envoyé pour une case décochée ou non proposée ; une valeur autre qu'un booléen vrai ;
// une clé en trop ; les dates converties.
test('corps de la résiliation : « jusquAuTerme: true » seulement quand la case est cochée ; aucune clé sinon', () => {
  // Lot K-3b-3 : le canal fait partie de toute saisie complète, et part dans le corps.
  const saisie: SaisieResiliation = { dateDemande: ' 30-11-2026 ', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '30-11-2026 ', motif: 'Départ du client', canal: 'COURRIEL' };
  assert.deepEqual(corpsResiliation({ ...saisie, jusquAuTerme: true }, 'Départ du client'), {
    dateDemande: '30-11-2026', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '30-11-2026', motif: 'Départ du client', jusquAuTerme: true, canal: 'COURRIEL',
  });
  for (const jusquAuTerme of [false, undefined]) {
    const corps = corpsResiliation({ ...saisie, jusquAuTerme }, 'Départ du client');
    assert.deepEqual(Object.keys(corps).sort(), ['canal', 'dateDemande', 'dateEffet', 'initiative', 'motif', 'nature'], `case ${String(jusquAuTerme)} : aucune clé`);
    assert.ok(!('jusquAuTerme' in corps));
  }
});

// B2 du contrôle du cadrage : case cochée, la confirmation d'une date d'effet passée dit « les échéances s'arrêteront à cette
// date ; l'engagement restant sera facturé jusqu'au terme par une facture unique » (et non « la facturation s'arrêtera à cette
// date », devenu faux) ; jour de la société connu ou non. Écarte : l'ancien texte servi avec la case cochée ; le nouveau texte
// servi sans elle ; une date ISO. Texte de la correction motivée depuis le lot K-3a-4 (N6 du contrôle du cadrage), comme plus haut.
test('date d’effet passée, case cochée : les échéances s’arrêtent à cette date, l’engagement restant est facturé jusqu’au terme par une facture unique ; texte d’avant sans la case', () => {
  assert.equal(texteEffetPasse('2026-11-30', true, true), 'La date d’effet, le 30-11-2026, est passée : une fois notée, la résiliation ne pourra plus être annulée (sa date d’effet se corrigera seulement avec un motif, tant qu’aucune part n’est créditée ni l’engagement restant facturé), et les échéances s’arrêteront à cette date ; l’engagement restant sera facturé jusqu’au terme par une facture unique.');
  assert.equal(texteEffetPasse('2027-01-01', false, true), 'Le jour de la société n’a pas pu être lu : si la date d’effet, le 01-01-2027, est passée, la résiliation ne pourra plus être annulée une fois notée (sa date d’effet se corrigera seulement avec un motif, tant qu’aucune part n’est créditée ni l’engagement restant facturé), et les échéances s’arrêteront à cette date ; l’engagement restant sera facturé jusqu’au terme par une facture unique.');
  assert.equal(texteEffetPasse('2026-11-30', true, false), texteEffetPasse('2026-11-30'), 'sans la case : texte de K-3b-1');
  assert.match(texteEffetPasse('2026-11-30', true, false), /la facturation s’arrêtera à cette date\.$/);
});

// Aide sous la case (cadrage, périmètre 1 ; N2 : sans la date du terme, que l'avertissement du serveur donne après
// l'enregistrement) : sa seconde phrase est le texte RC-1 c de l'avis de l'expert-comptable, mot pour mot, tel que le serveur
// l'écrit dans son avertissement (avertissementJusquAuTerme, engagementRestantCalcul.ts), sans la partie propre à une période
// reconduite. Écarte : une seconde phrase réécrite, qui ne serait plus celle de l'avis ; le terme calculé par l'écran.
test('aide de la case : une seule facture à partir de la date d’effet, terme affiché après l’enregistrement ; seconde phrase identique à l’avertissement RC-1 c du serveur', () => {
  assert.equal(AIDE_JUSQU_AU_TERME, 'Iris facturera, par une seule facture à partir de la date d’effet, l’engagement restant jusqu’au terme de l’engagement ou de la période reconduite en cours ; le terme s’affiche après l’enregistrement. À n’utiliser que si le contrat signé prévoit, en cas de résiliation anticipée par le client, le paiement des sommes restant dues jusqu’au terme.');
  const calcul = readFileSync(path.resolve(ICI, '..', '..', 'server', 'src', 'domaines', 'contratsRecurrents', 'engagementRestantCalcul.ts'), 'utf8');
  const avertissement = calcul.match(/export function avertissementJusquAuTerme\([^)]*\): string \{\n\s*return `[^`]*?\. (À n’utiliser que si [^$`]*?)\$\{reconduite/);
  assert.ok(avertissement, 'avertissementJusquAuTerme relevé dans engagementRestantCalcul.ts');
  assert.ok(AIDE_JUSQU_AU_TERME.endsWith(` ${avertissement[1]}.`), `seconde phrase du serveur : « ${avertissement[1]} »`);
  assert.doesNotMatch(AIDE_JUSQU_AU_TERME, /\d{2}-\d{2}-\d{4}|\d{4}-\d{2}-\d{2}/, 'aucune date');
});

// Garde du composant (remplace celle de K-3b-1, voir plus haut) : la case ne se montre que sous caseJusquAuTermeProposee ; le
// choix envoyé est la case cochée ET proposée (une case cochée puis masquée ne part pas) ; l'initiative ou la nature changée la
// décoche ; cochée, l'aide RC-1 c remplace l'avertissement T7, qui n'est plus calculé (B2) ; la confirmation d'une date passée
// reçoit le choix. Relevé par le parseur TypeScript. Écarte : une case affichée hors des conditions ; `saisie.jusquAuTerme`
// envoyé tel quel ; T7 affiché avec la case cochée (il dirait que l'engagement restant n'est pas facturé) ; une case restée
// cochée après un changement de nature ou d'initiative.
test('formulaire de la résiliation : la case n’apparaît et ne part que sous caseJusquAuTermeProposee ; décochée par un changement d’initiative ou de nature ; cochée, T7 remplacé par l’aide', () => {
  assert.ok(existsSync(COMPOSANT), 'client/src/components/ResiliationContrat.tsx');
  const texte = readFileSync(COMPOSANT, 'utf8');
  const arbre = ts.createSourceFile('ResiliationContrat.tsx', texte, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const noeuds: ts.Node[] = [];
  const visiter = (n: ts.Node) => { noeuds.push(n); ts.forEachChild(n, visiter); };
  visiter(arbre);
  const declaration = (nom: string) => {
    const trouvees = noeuds.filter((n): n is ts.VariableDeclaration => ts.isVariableDeclaration(n) && n.name.getText(arbre) === nom);
    assert.equal(trouvees.length, 1, `une déclaration « ${nom} »`);
    return trouvees[0].initializer?.getText(arbre).replace(/\s+/g, ' ') ?? '';
  };
  assert.equal(declaration('caseProposee'), 'caseJusquAuTermeProposee(saisie.initiative, saisie.nature, contrat)');
  assert.equal(declaration('jusquAuTerme'), 'caseProposee && saisie.jusquAuTerme === true');
  assert.match(declaration('engagement'), /^jusquAuTerme \? null : avertissementEngagement\(/);
  // Ancêtre `condition && …` d'un nœud, s'il existe.
  const sousCondition = (noeud: ts.Node, condition: string) => {
    for (let p: ts.Node | undefined = noeud.parent; p; p = p.parent) {
      if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && p.left.getText(arbre) === condition) return true;
    }
    return false;
  };
  const cases = noeuds.filter((n) => (ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) && n.tagName.getText(arbre) === 'input'
    && n.attributes.properties.some((a) => ts.isJsxAttribute(a) && a.name.getText(arbre) === 'type' && a.initializer?.getText(arbre) === '"checkbox"'));
  assert.equal(cases.length, 1, 'une seule case à cocher dans le composant');
  assert.ok(sousCondition(cases[0], 'caseProposee'), 'case affichée sous « caseProposee && »');
  const libelle = noeuds.filter((n) => ts.isIdentifier(n) && n.text === 'LIBELLE_CASE_JUSQU_AU_TERME' && ts.isJsxExpression(n.parent));
  assert.equal(libelle.length, 1, 'libellé de la case affiché une fois');
  assert.ok(sousCondition(libelle[0], 'caseProposee'), 'libellé sous « caseProposee && »');
  const aide = noeuds.filter((n) => ts.isIdentifier(n) && n.text === 'AIDE_JUSQU_AU_TERME' && ts.isJsxExpression(n.parent));
  assert.equal(aide.length, 1, 'aide affichée une fois');
  assert.ok(sousCondition(aide[0], 'jusquAuTerme'), 'aide sous « jusquAuTerme && » (case cochée et proposée)');
  const appels = (nom: string) => noeuds.filter((n): n is ts.CallExpression => ts.isCallExpression(n) && n.expression.getText(arbre) === nom);
  assert.deepEqual(appels('corpsResiliation').map((c) => c.arguments[0].getText(arbre).replace(/\s+/g, ' ')), ['{ ...saisie, jusquAuTerme }'], 'corps : le choix cochée et proposée');
  assert.deepEqual(appels('texteEffetPasse').map((c) => c.arguments[2]?.getText(arbre)), ['jusquAuTerme'], 'confirmation de la date passée avec le choix');
  // Changement d'initiative (choisirInitiative) et de nature (liste) : la case se décoche.
  assert.match(declaration('choisirInitiative'), /setSaisie\(\(s\) => \(\{ \.\.\.s, initiative, jusquAuTerme: false,/);
  assert.match(texte, /onChange=\{\(e\) => setSaisie\(\{ \.\.\.saisie, nature: e\.target\.value as NatureResiliation \| '', jusquAuTerme: false \}\)\}/);
  // Décochée par défaut. Lot K-3b-3 : canal, précision et date d'envoi vides au départ (aucun canal choisi d'avance).
  assert.match(texte, /useState<SaisieResiliation>\(\{ dateDemande: '', initiative: '', nature: '', dateEffet: '', motif: '', jusquAuTerme: false, canal: '', canalPrecision: '', dateEnvoi: '' \}\)/);
});

// Annulation (cadrage, périmètre 2) : Motif, Date de l’accord du client (JJ-MM-AAAA), Moyen de l’accord du client (3 à 100
// caractères, comme REFUS_MOYEN_ACCORD du serveur, comptés en caractères et non en unités UTF-16, sans caractère de contrôle)
// ; aide C2 du contrôle du cadrage. Écarte : 2 caractères ou 101 admis ; des espaces comptés ; un emoji compté pour deux ; un
// caractère de contrôle admis ; la date de l'accord convertie ; l'aide d'avant C2 (« par un avoir total » seul).
test('saisie d’une annulation : date de l’accord JJ-MM-AAAA, moyen de 3 à 100 caractères sans caractère de contrôle ; corps aux valeurs saisies ; aide de l’annulation', () => {
  const s: SaisieAnnulation = { motif: 'Le client reste', dateAccordClient: ' 20-02-2027 ', moyenAccordClient: '  courriel du client  ' };
  assert.equal(erreurSaisieAnnulation(s), null);
  for (const date of ['', '2027-02-20', '30-02-2027']) assert.equal(erreurSaisieAnnulation({ ...s, dateAccordClient: date }), 'Date de l’accord du client invalide (JJ-MM-AAAA).', date);
  const refusMoyen = 'Le moyen de l’accord du client compte de 3 à 100 caractères, sans caractère de contrôle.';
  for (const moyen of ['', 'ab', '  ab  ', 'x'.repeat(101), '😀'.repeat(101), 'cou\u0007rriel', 'courriel\u200b']) assert.equal(erreurSaisieAnnulation({ ...s, moyenAccordClient: moyen }), refusMoyen, JSON.stringify(moyen).slice(0, 30));
  // 100 emojis : 100 caractères, 200 unités UTF-16 ; admis, comme par le serveur (texteSansControle compte [...texte].length).
  for (const moyen of ['abc', ' abc ', 'x'.repeat(100), '😀😀😀', '😀'.repeat(100), 'é'.repeat(100)]) assert.equal(erreurSaisieAnnulation({ ...s, moyenAccordClient: moyen }), null, JSON.stringify(moyen).slice(0, 30));
  assert.deepEqual(corpsAnnulation(s, 'Le client reste'), { motif: 'Le client reste', dateAccordClient: '20-02-2027', moyenAccordClient: 'courriel du client' });
  // Depuis K-3a-3b (N10 du contrôle du cadrage) : troisième phrase, la facture de l'engagement restant créée (brouillon compris,
  // garde factureEngagementRestantExistante du serveur) empêche l'annulation de la résiliation.
  assert.equal(AIDE_ANNULATION, 'La résiliation s’annule jusqu’au jour de sa date d’effet inclus, avec l’accord du client. Une facture d’échéance qui couvre la période raccourcie doit d’abord être annulée par un avoir total, ou son brouillon abandonné. Une fois la facture de l’engagement restant créée, la résiliation ne s’annule plus.');
});

// --- Annulation proposée (cadrage, périmètre 2 ; T5) ---------------------------------------------------------------------
// « résiliation notée, contrat actif, aujourd'hui (jour de la société, `aujourdhui` de l'échéancier) au plus tard le jour de
// la date d'effet » ; lecture déclarée : si l'échéancier ne se lit pas, le bouton reste et le serveur juge. Date d'effet
// rendue en date-heure par l'API (T00:00Z) : un 1er janvier lu au fuseau du processus deviendrait le 31-12. Écarte : `<`
// (refusée le jour même, que le serveur admet) ; `<=` décalé (proposée le lendemain, que le serveur refuse) ; une annulation
// proposée sur un contrat terminé ou annulé, ou sans résiliation ; le bouton retiré quand le jour est inconnu.
test('annulation proposée : jusqu’au jour de la date d’effet inclus (le jour même oui, le lendemain non), contrat actif avec une résiliation ; proposée si le jour est inconnu', () => {
  const contrat = (extra: Partial<ContratRecurrent>) => ({ statut: 'ACTIF', resiliationEffetLe: '2027-03-17T00:00:00.000Z', ...extra }) as Pick<ContratRecurrent, 'statut' | 'resiliationEffetLe'>;
  assert.equal(annulationProposee(contrat({}), '2027-03-16'), true, 'la veille');
  assert.equal(annulationProposee(contrat({}), '2027-03-17'), true, 'le jour même');
  assert.equal(annulationProposee(contrat({}), '2027-03-18'), false, 'le lendemain');
  assert.equal(annulationProposee(contrat({ resiliationEffetLe: '2027-01-01T00:00:00.000Z' }), '2027-01-01'), true, '1er janvier, le jour même');
  assert.equal(annulationProposee(contrat({ resiliationEffetLe: '2027-01-01T00:00:00.000Z' }), '2027-01-02'), false, '1er janvier, le lendemain');
  assert.equal(annulationProposee(contrat({}), undefined), true, 'jour inconnu : le serveur juge');
  assert.equal(annulationProposee(contrat({ resiliationEffetLe: '2020-01-01T00:00:00.000Z' }), undefined), true, 'jour inconnu, effet lointain');
  for (const statut of ['TERMINE', 'ANNULE'] as const) {
    assert.equal(annulationProposee(contrat({ statut }), '2027-03-01'), false, statut);
    assert.equal(annulationProposee(contrat({ statut }), undefined), false, `${statut}, jour inconnu`);
  }
  for (const effet of [null, undefined, '']) assert.equal(annulationProposee(contrat({ resiliationEffetLe: effet }), '2027-03-01'), false, `sans résiliation (${String(effet)})`);
});

// --- Liste : « Résiliés à clôturer » (cadrage, périmètre 3 ; T1 ; N9 et N10) ----------------------------------------------
// « contrat actif, résiliation notée, date d'effet au plus tard aujourd'hui, jour civil de l'entreprise » (comme la clôture
// du serveur, admise le jour même) ; l'option est à part : `LIBELLES_STATUT` reste aligné sur le serveur. Jour de la liste
// le 17-03-2027. Écarte : `<` (l'effet du jour exclu, alors que la clôture est admise) ; `<=` au lendemain (effet de demain
// inclus) ; un contrat terminé ou annulé listé ; un contrat sans résiliation listé ; la date d'effet lue au fuseau du
// processus (le 18-03 à 00:00 UTC deviendrait le 17-03 à Gambier, et serait listé à tort) ; une option ajoutée aux statuts.
test('« Résiliés à clôturer » : contrats actifs dont la date d’effet est au plus tard aujourd’hui (aujourd’hui inclus, demain exclu) ; terminés, annulés et sans résiliation exclus ; statuts inchangés', () => {
  const aujourdhui = '2027-03-17';
  const contrat = (statut: ContratRecurrent['statut'], resiliationEffetLe: string | null | undefined) => ({ statut, resiliationEffetLe });
  assert.equal(resilieACloturer(contrat('ACTIF', '2027-03-17T00:00:00.000Z'), aujourdhui), true, 'effet aujourd’hui');
  assert.equal(resilieACloturer(contrat('ACTIF', '2027-03-16T00:00:00.000Z'), aujourdhui), true, 'effet hier');
  assert.equal(resilieACloturer(contrat('ACTIF', '2025-01-31T00:00:00.000Z'), aujourdhui), true, 'effet lointain');
  assert.equal(resilieACloturer(contrat('ACTIF', '2027-03-18T00:00:00.000Z'), aujourdhui), false, 'effet demain');
  assert.equal(resilieACloturer(contrat('ACTIF', '2027-03-17T00:00:00.000Z'), '2027-03-16'), false, 'la veille de l’effet');
  assert.equal(resilieACloturer(contrat('ACTIF', '2027-01-01T00:00:00.000Z'), '2027-01-01'), true, '1er janvier, le jour même');
  assert.equal(resilieACloturer(contrat('ACTIF', '2027-01-01T00:00:00.000Z'), '2026-12-31'), false, '1er janvier, la veille');
  for (const statut of ['TERMINE', 'ANNULE'] as const) assert.equal(resilieACloturer(contrat(statut, '2027-03-16T00:00:00.000Z'), aujourdhui), false, statut);
  for (const effet of [null, undefined, '']) assert.equal(resilieACloturer(contrat('ACTIF', effet), aujourdhui), false, `sans résiliation (${String(effet)})`);
  assert.equal(FILTRE_RESILIES_A_CLOTURER, 'RESILIES_A_CLOTURER');
  assert.deepEqual(LIBELLES_STATUT, { ACTIF: 'Actif', TERMINE: 'Terminé', ANNULE: 'Annulé' }, 'statuts du serveur, sans l’option du filtre');
  assert.ok(!(FILTRE_RESILIES_A_CLOTURER in LIBELLES_STATUT));
});

// Ligne de la liste sous un contrat résilié (cadrage, périmètre 3) : « Résiliation notée : dernier jour du service le
// JJ-MM-AAAA ». Écarte : une date ISO, ou décalée d'un jour au fuseau du processus ; une ligne sans résiliation.
test('ligne de la liste : « Résiliation notée : dernier jour du service le JJ-MM-AAAA » sous un contrat résilié, rien sinon', () => {
  assert.equal(ligneResiliationListe({ resiliationEffetLe: '2027-03-17T00:00:00.000Z' }), 'Résiliation notée : dernier jour du service le 17-03-2027');
  assert.equal(ligneResiliationListe({ resiliationEffetLe: '2027-01-01T00:00:00.000Z' }), 'Résiliation notée : dernier jour du service le 01-01-2027');
  assert.equal(ligneResiliationListe({ resiliationEffetLe: '2028-02-29' }), 'Résiliation notée : dernier jour du service le 29-02-2028');
  for (const effet of [null, undefined, '']) assert.equal(ligneResiliationListe({ resiliationEffetLe: effet }), null, String(effet));
});

// --- « Notée le … par … » (cadrage, périmètre 5, N10 ; C1 du contrôle du cadrage) ----------------------------------------
// « Notée le JJ-MM-AAAA HH:MM par Nom », horodatage de l'entrée au fuseau de la société et son auteur, lus dans l'historique
// déjà chargé (le plus récent d'abord) : l'entrée RESILIATION la plus récente, la première de la liste. Écarte : l'entrée la
// plus ancienne (la première résiliation, annulée depuis) ; l'entrée ANNULATION_RESILIATION, dont l'action contient aussi
// « RESILIATION » ; le fuseau du processus (Gambier : 09-02-2027 14:30) ou UTC (09-02-2027 23:30) au lieu de celui de la
// société (Paris : 10-02-2027 00:30) ; le format « à 00 h 30 » écarté par C1 ; une ligne sans entrée ou sans date lisible.
test('notée le … par … : entrée RESILIATION la plus récente, « Notée le JJ-MM-AAAA HH:MM par Nom » au fuseau de la société ; rien sans entrée', () => {
  const entree = (id: string, action: string, createdAt: string, auteurNom: string): EntreeJournalContrat => ({ id, action, auteurNom, motif: 'Motif', avant: null, apres: null, createdAt });
  const journal = [
    entree('e4', 'RESILIATION', '2027-02-09T23:30:00.000Z', 'Assistante B'),
    entree('e3', 'ANNULATION_RESILIATION', '2027-02-05T10:00:00.000Z', 'Administration'),
    entree('e2', 'RESILIATION', '2027-02-01T08:00:00.000Z', 'Assistante A'),
    entree('e1', 'CREATION', '2027-01-15T08:00:00.000Z', 'Administration'),
  ];
  assert.equal(notationResiliation(journal, 'Europe/Paris'), 'Notée le 10-02-2027 00:30 par Assistante B');
  assert.equal(notationResiliation(journal, 'America/New_York'), 'Notée le 09-02-2027 18:30 par Assistante B', 'fuseau de la société, quel qu’il soit');
  // Une annulation plus récente que la résiliation (cas d'une fiche relue entre deux écritures) : l'entrée RESILIATION, pas l'annulation.
  assert.equal(notationResiliation([entree('a', 'ANNULATION_RESILIATION', '2027-02-10T09:00:00.000Z', 'Administration'), entree('r', 'RESILIATION', '2027-02-10T08:00:00.000Z', 'Assistante C')], 'Europe/Paris'),
    'Notée le 10-02-2027 09:00 par Assistante C');
  // Heure d'été : 06:05 UTC le 01-07 est 08:05 à Paris.
  assert.equal(notationResiliation([entree('r', 'RESILIATION', '2027-07-01T06:05:00.000Z', 'Assistante D')], 'Europe/Paris'), 'Notée le 01-07-2027 08:05 par Assistante D');
  assert.equal(notationResiliation([entree('c', 'CREATION', '2027-01-15T08:00:00.000Z', 'Administration'), entree('a', 'ANNULATION_RESILIATION', '2027-02-10T09:00:00.000Z', 'Administration')], 'Europe/Paris'), null, 'aucune entrée RESILIATION');
  assert.equal(notationResiliation([], 'Europe/Paris'), null);
  assert.equal(notationResiliation([entree('r', 'RESILIATION', 'pas une date', 'Assistante E')], 'Europe/Paris'), null, 'date illisible');
});

// ===========================================================================================================================
// Lot K-3a-4 : correction motivée de la date d'effet d'une résiliation passée (réponse de Nelson du 23-12-2026 à 06:48:42 UTC,
// « Oui, correction motivée »). Règles d'affichage (client/src/lib/resiliationContrat.ts) ; le serveur (correctionResiliation.ts)
// reste seul juge. Cadrage révisé après le contrôle de cohérence : B1 (bouton quand « Annuler » ne l'est plus : date notée
// passée), N6 (texte propre à la date corrigée passée), N7 (« Date d’effet corrigée le … par … » seulement si le contrat porte une
// correction, motif affiché) ; textes : choix par défaut, à confirmer.
// ===========================================================================================================================

// B1 : la correction est proposée le lendemain de la date notée, l'annulation jusqu'au jour même ; jour inconnu : proposée, le
// serveur juge. Date d'effet rendue en date-heure par l'API (T00:00Z) : un 1er janvier lu au fuseau du processus (Gambier)
// deviendrait le 31-12. Écarte : `>=` (correction proposée le jour même, que le serveur refuse : « pas encore passée ») ; une
// correction proposée sur un contrat terminé ou annulé, ou sans résiliation ; deux boutons, ou aucun, pour un jour connu.
test('correction proposée : à partir du lendemain de la date d’effet notée (ni la veille, ni le jour même), contrat actif avec une résiliation ; proposée si le jour est inconnu ; jamais en même temps que l’annulation pour un jour connu', () => {
  const contrat = (extra: Partial<ContratRecurrent>) => ({ statut: 'ACTIF', resiliationEffetLe: '2027-03-17T00:00:00.000Z', ...extra }) as Pick<ContratRecurrent, 'statut' | 'resiliationEffetLe'>;
  assert.equal(correctionProposee(contrat({}), '2027-03-16'), false, 'la veille');
  assert.equal(correctionProposee(contrat({}), '2027-03-17'), false, 'le jour même');
  assert.equal(correctionProposee(contrat({}), '2027-03-18'), true, 'le lendemain');
  assert.equal(correctionProposee(contrat({}), '2027-03-18T00:00:00.000Z'), true, 'jour rendu en date-heure');
  assert.equal(correctionProposee(contrat({ resiliationEffetLe: '2027-01-01T00:00:00.000Z' }), '2027-01-01'), false, '1er janvier, le jour même');
  assert.equal(correctionProposee(contrat({ resiliationEffetLe: '2027-01-01T00:00:00.000Z' }), '2027-01-02'), true, '1er janvier, le lendemain');
  assert.equal(correctionProposee(contrat({ resiliationEffetLe: '2026-12-31T00:00:00.000Z' }), '2027-01-01'), true, '31-12, le lendemain');
  assert.equal(correctionProposee(contrat({}), undefined), true, 'jour inconnu : le serveur juge');
  for (const statut of ['TERMINE', 'ANNULE'] as const) {
    assert.equal(correctionProposee(contrat({ statut }), '2027-04-01'), false, statut);
    assert.equal(correctionProposee(contrat({ statut }), undefined), false, `${statut}, jour inconnu`);
  }
  for (const effet of [null, undefined, '']) assert.equal(correctionProposee(contrat({ resiliationEffetLe: effet }), '2027-04-01'), false, `sans résiliation (${String(effet)})`);
  for (const jour of ['2027-03-15', '2027-03-16', '2027-03-17', '2027-03-18', '2027-03-19', '2028-01-01']) {
    assert.notEqual(correctionProposee(contrat({}), jour), annulationProposee(contrat({}), jour), `${jour} : un seul des deux boutons`);
  }
});

// Textes de l'écran : libellé du bouton, aide, refus de la même date identique au message du serveur (relevé dans
// correctionResiliation.ts). Écarte : un libellé qui ne serait pas celui que le parcours E2E cherche ; une aide qui omettrait
// ses limites (crédit, engagement restant facturé, facture d'échéance qui ne concorderait plus) ; un refus de la même date
// réécrit côté client, différent de celui du serveur.
test('correction, textes : bouton « Corriger la date d’effet », aide (seule la date d’effet, motif, mêmes règles, refus), refus de la même date identique au serveur', () => {
  assert.equal(LIBELLE_BOUTON_CORRECTION, 'Corriger la date d’effet');
  assert.equal(AIDE_CORRECTION, 'Pour une date d’effet saisie par erreur. Seule la date d’effet (dernier jour du service, inclus) se corrige, avec un motif écrit au journal ; la réception, l’initiative et la nature notées restent, et la date corrigée suit les mêmes règles qu’à la saisie. La facturation suit la date corrigée. La correction est refusée si une part a été créditée après la date d’effet, si l’engagement restant est facturé, ou si une facture d’échéance ne concorderait plus (elle s’annule d’abord par un avoir total, ou son brouillon s’abandonne).');
  const serveur = readFileSync(path.resolve(ICI, '..', '..', 'server', 'src', 'domaines', 'contratsRecurrents', 'correctionResiliation.ts'), 'utf8');
  const refus = serveur.match(/export const REFUS_MEME_DATE = '([^']+)';/);
  assert.ok(refus, 'REFUS_MEME_DATE relevé dans correctionResiliation.ts');
  assert.equal(REFUS_MEME_DATE, refus[1], 'même texte que le serveur');
  assert.equal(REFUS_MEME_DATE, 'La date d’effet corrigée est celle déjà notée : rien n’est corrigé.');
  for (const texte of [LIBELLE_BOUTON_CORRECTION, AIDE_CORRECTION, REFUS_MEME_DATE]) assert.ok(!texte.includes("'"), `apostrophe typographique : « ${texte.slice(0, 40)} »`);
});

// Saisie de la correction : date JJ-MM-AAAA valide (le serveur lit aussi AAAA-MM-JJ, l'écran la refuse comme pour la saisie),
// différente de la date notée ; corps aux valeurs saisies, date rognée. Écarte : une date convertie ou décalée au fuseau du
// processus (le 01-01 lu le 31-12 à Gambier, qui ferait passer la même date) ; une date impossible admise ; une même date
// envoyée ; une clé en trop dans le corps.
test('saisie de la correction : date JJ-MM-AAAA valide et différente de la date notée ; corps { dateEffet, motif } à la date saisie, rognée', () => {
  const note = '2027-03-17T00:00:00.000Z';
  const invalide = 'Date d’effet corrigée invalide (JJ-MM-AAAA).';
  assert.equal(erreurSaisieCorrection('20-03-2027', note), null);
  assert.equal(erreurSaisieCorrection(' 20-03-2027 ', note), null, 'espaces rognés');
  assert.equal(erreurSaisieCorrection('16-03-2027', note), null, 'date plus précoce');
  for (const date of ['', '  ', '2027-03-20', '30-02-2027', '20/03/2027', '20-3-2027', '00-03-2027', '20-03-0000']) assert.equal(erreurSaisieCorrection(date, note), invalide, JSON.stringify(date));
  assert.equal(erreurSaisieCorrection('17-03-2027', note), REFUS_MEME_DATE, 'même date');
  assert.equal(erreurSaisieCorrection(' 17-03-2027 ', '2027-03-17'), REFUS_MEME_DATE, 'même date, notée en AAAA-MM-JJ');
  assert.equal(erreurSaisieCorrection('01-01-2027', '2027-01-01T00:00:00.000Z'), REFUS_MEME_DATE, '1er janvier : même date, sans recul au fuseau du processus');
  assert.equal(erreurSaisieCorrection('31-12-2026', '2027-01-01T00:00:00.000Z'), null, 'la veille du 1er janvier : autre date');
  for (const effet of [null, undefined, '']) assert.equal(erreurSaisieCorrection('17-03-2027', effet), null, `sans date notée (${String(effet)})`);
  assert.equal(erreurSaisieCorrection('99-99-2027', null), invalide, 'invalide, sans date notée');
  const corps = corpsCorrection(' 20-03-2027 ', 'Date saisie par erreur');
  assert.deepEqual(corps, { dateEffet: '20-03-2027', motif: 'Date saisie par erreur' });
  assert.deepEqual(Object.keys(corps).sort(), ['dateEffet', 'motif'], 'aucune clé en trop');
});

// N6 : confirmation propre à une date corrigée passée (« une fois corrigée »), avec ou sans la facturation jusqu'au terme ; jour
// de la société connu ou non. Écarte : le texte de la saisie (« une fois notée, la résiliation ne pourra plus être annulée »),
// faux pour une correction ; le terme omis avec la facturation jusqu'au terme ; une date ISO ou décalée.
test('date d’effet corrigée passée : « une fois corrigée, la facturation s’arrêtera à cette date » ; avec la facturation jusqu’au terme, le terme sera recalculé ; jour inconnu', () => {
  assert.equal(texteEffetCorrigePasse('2027-03-16'), 'La date d’effet corrigée, le 16-03-2027, est passée : une fois corrigée, la facturation s’arrêtera à cette date.');
  assert.equal(texteEffetCorrigePasse('2027-01-01'), 'La date d’effet corrigée, le 01-01-2027, est passée : une fois corrigée, la facturation s’arrêtera à cette date.');
  assert.equal(texteEffetCorrigePasse('2027-03-16', false), 'Le jour de la société n’a pas pu être lu : si la date d’effet corrigée, le 16-03-2027, est passée, la facturation s’arrêtera à cette date une fois corrigée.');
  assert.equal(texteEffetCorrigePasse('2027-03-16', true, true), 'La date d’effet corrigée, le 16-03-2027, est passée : une fois corrigée, les échéances s’arrêteront à cette date et le terme de l’engagement sera recalculé.');
  assert.equal(texteEffetCorrigePasse('2027-03-16', false, true), 'Le jour de la société n’a pas pu être lu : si la date d’effet corrigée, le 16-03-2027, est passée, les échéances s’arrêteront à cette date et le terme de l’engagement sera recalculé une fois corrigée.');
  assert.equal(texteEffetCorrigePasse('2027-03-16', true, false), texteEffetCorrigePasse('2027-03-16'), 'sans la facturation jusqu’au terme : texte par défaut');
  for (const texte of [texteEffetCorrigePasse('2027-03-16'), texteEffetCorrigePasse('2027-03-16', false, true)]) {
    assert.doesNotMatch(texte, /\d{4}-\d{2}-\d{2}/, 'aucune date ISO');
    assert.doesNotMatch(texte, /une fois notée|ne pourra plus être annulée/, 'pas le texte de la saisie');
  }
});

// N7 : « Date d’effet corrigée le JJ-MM-AAAA HH:MM par Nom (motif : …) », lu dans l'entrée CORRECTION_RESILIATION la plus récente
// (l'historique arrive le plus récent d'abord), au fuseau de la société, seulement si le contrat porte une correction
// (`resiliationCorrigeeLe`, vidée par l'annulation : une correction d'une résiliation annulée puis notée de nouveau ne
// s'affiche pas). Écarte : la plus ancienne correction ; l'entrée RESILIATION ou ANNULATION_RESILIATION ; le fuseau du
// processus (Gambier) ou UTC ; une ligne affichée sans correction en cours ; un motif « null » ou des parenthèses vides.
test('correction notée : « Date d’effet corrigée le … par … (motif : …) », entrée CORRECTION_RESILIATION la plus récente, au fuseau de la société ; rien sans correction sur le contrat', () => {
  const entree = (id: string, action: string, createdAt: string, auteurNom: string, motif: string | null = null): EntreeJournalContrat => ({ id, action, auteurNom, motif, avant: null, apres: null, createdAt });
  const journal = [
    entree('e6', 'ANNULATION_RESILIATION', '2027-04-03T10:00:00.000Z', 'Administration', 'Accord'),
    entree('e5', 'CORRECTION_RESILIATION', '2027-04-02T07:15:00.000Z', 'Assistante B', 'Date saisie par erreur'),
    entree('e4', 'CORRECTION_RESILIATION', '2027-03-25T08:00:00.000Z', 'Assistante A', 'Première correction'),
    entree('e3', 'RESILIATION', '2027-02-10T08:00:00.000Z', 'Administration', 'Départ'),
  ];
  const corrige = { resiliationCorrigeeLe: '2027-04-02T07:15:00.000Z' };
  assert.equal(correctionNotee(journal, 'Europe/Paris', corrige), 'Date d’effet corrigée le 02-04-2027 09:15 par Assistante B (motif : Date saisie par erreur)');
  assert.equal(correctionNotee(journal, 'America/New_York', corrige), 'Date d’effet corrigée le 02-04-2027 03:15 par Assistante B (motif : Date saisie par erreur)', 'fuseau de la société, quel qu’il soit');
  // Hiver : 23:30 UTC le 09-02 est 00:30 le 10-02 à Paris.
  assert.equal(correctionNotee([entree('c', 'CORRECTION_RESILIATION', '2027-02-09T23:30:00.000Z', 'Assistante C', 'Erreur')], 'Europe/Paris', corrige), 'Date d’effet corrigée le 10-02-2027 00:30 par Assistante C (motif : Erreur)');
  for (const motif of [null, '']) {
    assert.equal(correctionNotee([entree('c', 'CORRECTION_RESILIATION', '2027-04-02T07:15:00.000Z', 'Assistante D', motif)], 'Europe/Paris', corrige), 'Date d’effet corrigée le 02-04-2027 09:15 par Assistante D', `sans motif (${String(motif)})`);
  }
  for (const sansCorrection of [null, undefined, '']) assert.equal(correctionNotee(journal, 'Europe/Paris', { resiliationCorrigeeLe: sansCorrection }), null, `contrat sans correction (${String(sansCorrection)})`);
  assert.equal(correctionNotee(journal.filter((e) => e.action !== 'CORRECTION_RESILIATION'), 'Europe/Paris', corrige), null, 'aucune entrée CORRECTION_RESILIATION');
  assert.equal(correctionNotee([], 'Europe/Paris', corrige), null);
  assert.equal(correctionNotee([entree('c', 'CORRECTION_RESILIATION', 'pas une date', 'Assistante E')], 'Europe/Paris', corrige), null, 'date illisible');
});

// --- Canal de la résiliation (lot K-3b-3) ------------------------------------------------------------------------------------
// Cadrage K-3b-3 v2, périmètre 1 : « `canal` obligatoire, liste fermée LETTRE_RECOMMANDEE | LETTRE_SIMPLE | COURRIEL |
// REMISE_EN_MAIN_PROPRE | ACTE_COMMISSAIRE_JUSTICE | RESILIATION_EN_LIGNE | AUTRE ; `canalPrecision` obligatoire pour AUTRE (3 à
// 100), refusée sinon ; `dateEnvoi` facultative, au plus tard la réception, sans effet sur aucun calcul (R-K3b3-4) ». Carte
// « Noter le canal de chaque résiliation dans une liste fixe et obligatoire ? » posée à Nelson le 24-12-2026, sans réponse :
// option recommandée appliquée, choix par défaut, à confirmer. L'écran reflète les refus du serveur (canalResiliation.ts), seul
// juge.
const CANAL_SERVEUR = readFileSync(path.resolve(ICI, '..', '..', 'server', 'src', 'domaines', 'contratsRecurrents', 'canalResiliation.ts'), 'utf8');
const RESILIATION_COMPLETE: SaisieResiliation = { dateDemande: '10-02-2027', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '10-03-2027', motif: 'Déménagement du client', canal: 'LETTRE_RECOMMANDEE' };
const MESSAGE_CANAL = 'Indiquez le canal de la résiliation.';
const MESSAGE_PRECISION = 'Précisez le canal « autre » (de 3 à 100 caractères, sans caractère de contrôle).';
const MESSAGE_ENVOI = 'Date d’envoi de la résiliation invalide (JJ-MM-AAAA), ou laissez-la vide.';
const MESSAGE_ENVOI_APRES = 'La date d’envoi de la résiliation ne peut pas suivre sa date de réception.';

// Liste et libellés : même liste et même ordre que le serveur ; libellés (choix d'affichage par défaut, à confirmer) relevés tels
// que la bibliothèque les écrit ; « Remise en main propre contre décharge » depuis N-1029-2 de l'avis de l'expert-comptable sur
// la PR #1029 (commit 3e32040d). Écarte : un canal du serveur absent de la liste (impossible à choisir) ; un canal que le serveur
// refuserait ; un ordre autre que celui du serveur ; un libellé vide ou en code ; une remise en main propre sans décharge, que
// le serveur compte pourtant parmi les moyens qui prouvent la réception (pas d'avertissement à la société).
test('canal de la résiliation : les sept canaux du serveur, dans son ordre, chacun avec son libellé en français', () => {
  assert.deepEqual(ORDRE_CANAUX_RESILIATION, listeDuServeur(CANAL_SERVEUR, 'CANAUX_RESILIATION'), 'même liste et même ordre que le serveur');
  assert.deepEqual(LIBELLES_CANAL_RESILIATION, {
    LETTRE_RECOMMANDEE: 'Lettre recommandée avec avis de réception (papier ou électronique)', LETTRE_SIMPLE: 'Lettre simple', COURRIEL: 'Courriel',
    REMISE_EN_MAIN_PROPRE: 'Remise en main propre contre décharge', ACTE_COMMISSAIRE_JUSTICE: 'Acte de commissaire de justice',
    RESILIATION_EN_LIGNE: 'Fonctionnalité de résiliation en ligne', AUTRE: 'Autre',
  });
});

// Canal obligatoire (cadrage, 400 « canal absent ») : un message, sans requête ; contrôlé après les dates (l'ordre de la
// bibliothèque : initiative, nature, réception, effet, puis canal, précision, envoi). Chaque canal de la liste suffit, quelle que
// soit l'initiative (R-K3b3-3 : aucun refus selon le canal reçu du client ; l'avertissement de la société vient du serveur, après
// l'enregistrement). Écarte : une résiliation sans canal laissée partir (le serveur la refuserait, 400) ; un canal refusé à la
// société ou au client selon sa nature ; le canal contrôlé avant une date invalide.
test('saisie d’une résiliation : le canal est obligatoire, chacun des sept admis pour le client comme pour la société, contrôlé après les dates', () => {
  const natures = naturesProposees('CLIENT', true);
  assert.equal(erreurSaisieResiliation(RESILIATION_COMPLETE, natures), null);
  for (const canal of ['', undefined] as const) {
    assert.equal(erreurSaisieResiliation({ ...RESILIATION_COMPLETE, canal }, natures), MESSAGE_CANAL, `canal ${String(canal)}`);
  }
  const { canal: _sansCanal, ...sansCle } = RESILIATION_COMPLETE;
  assert.equal(erreurSaisieResiliation(sansCle, natures), MESSAGE_CANAL, 'clé absente');
  for (const canal of ORDRE_CANAUX_RESILIATION.filter((c) => c !== 'AUTRE')) {
    assert.equal(erreurSaisieResiliation({ ...RESILIATION_COMPLETE, canal }, natures), null, `client, ${canal}`);
    assert.equal(erreurSaisieResiliation({ ...RESILIATION_COMPLETE, initiative: 'SOCIETE', canal }, naturesProposees('SOCIETE', true)), null, `société, ${canal}`);
  }
  // Ordre : les dates d'abord, le canal ensuite.
  assert.equal(erreurSaisieResiliation({ ...RESILIATION_COMPLETE, canal: '', dateDemande: '31-02-2027' }, natures), 'Date de réception de la résiliation invalide (JJ-MM-AAAA).');
  assert.equal(erreurSaisieResiliation({ ...RESILIATION_COMPLETE, canal: '', dateEffet: '' }, natures), 'Date d’effet invalide (JJ-MM-AAAA).');
  assert.equal(erreurSaisieResiliation({ ...RESILIATION_COMPLETE, canal: '', nature: '' }, natures), 'Indiquez la nature de la résiliation.');
  // Le canal manquant passe avant une précision ou une date d'envoi fautive.
  assert.equal(erreurSaisieResiliation({ ...RESILIATION_COMPLETE, canal: '', canalPrecision: 'x', dateEnvoi: '99-99-9999' }, natures), MESSAGE_CANAL);
});

// Précision du canal « autre » : bornes du serveur (REFUS_CANAL_PRECISION, texteSansControle : 3 à 100 caractères comptés en
// caractères et non en unités UTF-16, espaces de bord retirés, sans caractère de contrôle ni de mise en forme invisible). Pour
// un autre canal, l'écran ignore la précision (le champ n'est montré que pour « autre ») et ne l'envoie pas : le serveur la
// refuserait (REFUS_CANAL_PRECISION_INATTENDUE). Écarte : 2 ou 101 caractères admis ; des espaces de bord comptés ; un emoji compté
// pour deux (99 emojis refusés) ; une tabulation, un saut de ligne ou une espace insécable invisible (U+200B) admis ; une
// précision exigée ou envoyée pour un autre canal.
test('saisie d’une résiliation : « Autre » exige une précision de 3 à 100 caractères sans caractère de contrôle ; ignorée pour un autre canal', () => {
  assert.equal(CANAL_PRECISION_MIN, 3);
  assert.equal(CANAL_PRECISION_MAX, 100);
  assert.ok(CANAL_SERVEUR.includes('precision = vide ? null : texteSansControle(brute, 3, 100);'), 'bornes du serveur : 3 à 100');
  const natures = naturesProposees('CLIENT', true);
  const autre = (canalPrecision: string | undefined) => erreurSaisieResiliation({ ...RESILIATION_COMPLETE, canal: 'AUTRE', canalPrecision }, natures);
  for (const precision of [undefined, '', '   ', 'ab', ' ab ', 'a'.repeat(101), 'Fax\u0009reçu', 'Fax\nreçu', 'Fax\u200Breçu', '😀'.repeat(101)]) {
    assert.equal(autre(precision), MESSAGE_PRECISION, `précision ${JSON.stringify(precision)}`);
  }
  for (const precision of ['Fax', ' Fax ', 'a'.repeat(100), `  ${'a'.repeat(100)}  `, '😀😀😀', '😀'.repeat(99), 'Remis au technicien sur place']) {
    assert.equal(autre(precision), null, `précision ${JSON.stringify(precision)}`);
  }
  // Autre canal : la précision, même fautive, n'est pas contrôlée.
  for (const canalPrecision of ['', 'ab', 'Fax\nreçu', 'a'.repeat(101)]) {
    assert.equal(erreurSaisieResiliation({ ...RESILIATION_COMPLETE, canal: 'COURRIEL', canalPrecision }, natures), null, `courriel, précision ${JSON.stringify(canalPrecision)}`);
  }
  assert.equal(MESSAGE_PRECISION, `Précisez le canal « autre » (de ${CANAL_PRECISION_MIN} à ${CANAL_PRECISION_MAX} caractères, sans caractère de contrôle).`);
});

// Date d'envoi facultative (cadrage : « au plus tard la réception » ; R-K3b3-4 : sans effet sur aucun calcul) : vide ou faite
// d'espaces, aucun contrôle ; saisie, JJ-MM-AAAA valide et au plus tard la date de réception (le jour même admis, le lendemain
// refusé, comme REFUS_ENVOI_APRES_RECEPTION du serveur, comparaison de jours). Écarte : une date d'envoi exigée ; une date ISO,
// impossible ou au format libre admise ; le jour même refusé (« avant » strict) ; le lendemain admis ; une comparaison au fuseau
// du processus (Gambier) qui décalerait d'un jour ; la date d'envoi comparée à la date d'effet.
test('saisie d’une résiliation : date d’envoi facultative, JJ-MM-AAAA valide, au plus tard la réception (le jour même oui, le lendemain non)', () => {
  const natures = naturesProposees('CLIENT', true);
  const envoi = (dateEnvoi: string | undefined) => erreurSaisieResiliation({ ...RESILIATION_COMPLETE, dateEnvoi }, natures);
  for (const vide of [undefined, '', '   ']) assert.equal(envoi(vide), null, `date d’envoi ${JSON.stringify(vide)}`);
  for (const date of ['2027-02-09', '31-02-2027', '09/02/2027', '9-2-2027', '00-01-0000', 'hier']) {
    assert.equal(envoi(date), MESSAGE_ENVOI, `date d’envoi « ${date} »`);
  }
  assert.equal(envoi('10-02-2027'), null, 'le jour même de la réception');
  assert.equal(envoi(' 09-02-2027 '), null, 'la veille, espaces de bord retirés');
  assert.equal(envoi('31-12-2026'), null, 'une autre année');
  assert.equal(envoi('11-02-2027'), MESSAGE_ENVOI_APRES, 'le lendemain de la réception');
  assert.equal(envoi('01-01-2028'), MESSAGE_ENVOI_APRES, 'l’année suivante');
  // Comparée à la réception, et non à la date d'effet (10-03-2027).
  assert.equal(envoi('01-03-2027'), MESSAGE_ENVOI_APRES, 'avant la date d’effet mais après la réception');
  assert.equal(MESSAGE_ENVOI_APRES, CANAL_SERVEUR.match(/export const REFUS_ENVOI_APRES_RECEPTION = '([^']+)';/)?.[1], 'même texte que le refus du serveur');
  // Ordre : la précision de « autre » avant la date d'envoi.
  assert.equal(erreurSaisieResiliation({ ...RESILIATION_COMPLETE, canal: 'AUTRE', canalPrecision: '', dateEnvoi: '99-99-9999' }, natures), MESSAGE_PRECISION);
});

// Corps envoyé (cadrage : `canal`, `canalPrecision` pour AUTRE seulement, `dateEnvoi` facultative) : le canal toujours ; la
// précision seulement pour « autre », rognée ; la date d'envoi seulement saisie, telle qu'écrite (le serveur lit JJ-MM-AAAA).
// Écarte : une précision envoyée avec un autre canal (le serveur la refuserait, 400) ; une précision non rognée ; `dateEnvoi: ''`
// ou une date convertie en AAAA-MM-JJ ; un canal omis du corps (le serveur refuserait).
test('corps de la résiliation : canal toujours, précision seulement pour « Autre » (rognée), date d’envoi seulement saisie, telle qu’écrite', () => {
  const base = { dateDemande: '10-02-2027', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '10-03-2027', motif: 'Motif' };
  assert.deepEqual(corpsResiliation({ ...RESILIATION_COMPLETE, canal: 'AUTRE', canalPrecision: '  Remis au technicien  ', dateEnvoi: ' 09-02-2027 ' }, 'Motif'),
    { ...base, canal: 'AUTRE', canalPrecision: 'Remis au technicien', dateEnvoi: '09-02-2027' });
  for (const canal of ORDRE_CANAUX_RESILIATION.filter((c) => c !== 'AUTRE')) {
    const corps = corpsResiliation({ ...RESILIATION_COMPLETE, canal, canalPrecision: 'Précision restée du choix « Autre »' }, 'Motif');
    assert.deepEqual(corps, { ...base, canal }, `${canal} : ni précision ni date d’envoi`);
  }
  for (const dateEnvoi of [undefined, '', '  ']) {
    assert.ok(!('dateEnvoi' in corpsResiliation({ ...RESILIATION_COMPLETE, dateEnvoi }, 'Motif')), `date d’envoi ${JSON.stringify(dateEnvoi)} : aucune clé`);
  }
  assert.equal(corpsResiliation({ ...RESILIATION_COMPLETE, dateEnvoi: '09-02-2027' }, 'Motif').dateEnvoi, '09-02-2027');
  // « Autre » sans précision saisie : la clé part vide (le contrôle de saisie l'arrête avant ; le serveur la refuserait).
  assert.equal(corpsResiliation({ ...RESILIATION_COMPLETE, canal: 'AUTRE' }, 'Motif').canalPrecision, '');
});

// Intitulé du choix du canal et aide de la date d'envoi (cadrage : « Reçue par » / « Envoyée par » ; textes : choix d'affichage
// par défaut, à confirmer, relevés tels que la bibliothèque les écrit). Le composant affiche l'intitulé selon l'initiative, la
// liste des sept canaux avec « Choisir le canal » sans canal choisi d'avance, la précision seulement pour « autre », et l'aide de
// la date d'envoi. Écarte : « réception » pour la société, qui envoie ; un canal choisi d'avance ; la précision montrée pour un
// autre canal ; une aide qui annoncerait un effet de la date d'envoi sur le préavis.
test('formulaire de la résiliation : « Canal de réception » pour le client, « Canal d’envoi … au client » pour la société ; liste sans canal choisi d’avance ; précision sous « Autre » seulement ; aide de la date d’envoi', () => {
  assert.equal(intituleCanalSaisie('CLIENT'), 'Canal de réception de la résiliation');
  assert.equal(intituleCanalSaisie(''), 'Canal de réception de la résiliation');
  assert.equal(intituleCanalSaisie('SOCIETE'), 'Canal d’envoi de la résiliation au client');
  // Texte de R-1029-2 de l'avis de l'expert-comptable sur la PR #1029, mot pour mot (commit 3e32040d) : Iris compte le préavis
  // depuis la réception, sans affirmer la règle de droit (V-1029-1, à vérifier).
  assert.equal(AIDE_DATE_ENVOI, 'Facultative : date d’envoi du courrier (cachet de la poste, date du courriel), au plus tard sa réception. Elle ne change aucun calcul : Iris compte le préavis depuis la date de réception.');
  const texte = readFileSync(COMPOSANT, 'utf8');
  assert.ok(texte.includes('{intituleCanalSaisie(saisie.initiative)}'), 'intitulé selon l’initiative saisie');
  assert.ok(texte.includes('<option value="">Choisir le canal</option>'), 'option vide « Choisir le canal »');
  assert.ok(texte.includes('{ORDRE_CANAUX_RESILIATION.map((c) => <option key={c} value={c}>{LIBELLES_CANAL_RESILIATION[c]}</option>)}'), 'les sept canaux, libellés en français');
  assert.match(texte, /\{saisie\.canal === 'AUTRE' && <label htmlFor=\{`\$\{id\}-precision`\}[^>]*>Précision du canal \(obligatoire\)/, 'précision sous « Autre » seulement');
  assert.ok(texte.includes('Date d’envoi, facultative (JJ-MM-AAAA)'), 'libellé de la date d’envoi (N2 du contrôle de cohérence, commit 3e32040d)');
  assert.ok(!texte.includes('Date d’envoi (facultative) (JJ-MM-AAAA)'), 'plus de double parenthèse');
  assert.ok(texte.includes('{AIDE_DATE_ENVOI}'), 'aide de la date d’envoi affichée');
});
