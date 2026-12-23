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
import {
  LIBELLES_NATURE_RESILIATION, LIBELLES_STATUT, type ContratRecurrent, type EntreeJournalContrat, type NatureResiliation,
} from '../src/lib/contratsRecurrents.ts';
import {
  AIDE_ANNULATION, AIDE_DEFAUT_INFORMATION, AIDE_MOTIF_LEGAL, AIDE_RETRACTATION, FILTRE_RESILIES_A_CLOTURER, ORDRE_NATURES_RESILIATION,
  aideDelaiRetractation, aideNature, annulationProposee, avertissementEngagement, corpsAnnulation, corpsResiliation, effetPasse,
  erreurSaisieAnnulation, erreurSaisieResiliation, ligneResiliationListe, naturesProposees, notationResiliation, resilieACloturer,
  texteEffetPasse, type SaisieAnnulation, type SaisieResiliation,
} from '../src/lib/resiliationContrat.ts';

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
// « pas passée » (rien ne serait confirmé quand l'échéancier est illisible) ; une date ISO dans le texte.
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
  assert.equal(texteEffetPasse('2027-03-16'), 'La date d’effet, le 16-03-2027, est passée : une fois notée, la résiliation ne pourra plus être annulée ni corrigée, et la facturation s’arrêtera à cette date.');
  assert.equal(texteEffetPasse('2027-01-01'), 'La date d’effet, le 01-01-2027, est passée : une fois notée, la résiliation ne pourra plus être annulée ni corrigée, et la facturation s’arrêtera à cette date.');
  // Audit des droits de #1002 (N1) : jour de référence le plus tardif du serveur (fiche chargée) et du navigateur (à l'envoi) ;
  // un navigateur en retard ne fait pas oublier le jour du serveur ; jour inconnu : confirmation, sans affirmer la date passée.
  assert.equal(effetPasse('2027-03-17', '2027-03-17', '2027-03-18'), true, 'fiche chargée la veille, envoi après minuit');
  assert.equal(effetPasse('2027-03-18', '2027-03-17', '2027-03-18'), false, 'effet du jour du navigateur');
  assert.equal(effetPasse('2027-03-16', '2027-03-17', '2027-03-10'), true, 'navigateur en retard : le jour du serveur compte');
  assert.equal(effetPasse('2027-03-17', '2027-03-17', '2027-03-10'), false, 'navigateur en retard, effet du jour du serveur');
  assert.equal(effetPasse('2099-01-01', undefined, '2027-03-17'), true, 'jour de la société inconnu');
  assert.equal(texteEffetPasse('2099-01-01', false), 'Le jour de la société n’a pas pu être lu : si la date d’effet, le 01-01-2099, est passée, la résiliation ne pourra plus être annulée ni corrigée une fois notée, et la facturation s’arrêtera à cette date.');
});

// --- Contrôles de saisie et corps envoyé ---------------------------------------------------------------------------------
// Cadrage, périmètre 1 : « dates envoyées telles que saisies (le serveur lit JJ-MM-AAAA) » ; hors périmètre : « jusqu'au
// terme » (K-3a-3 ; T3 du contrôle du cadrage : le corps ne porte jamais `jusquAuTerme`). Saisie incomplète : un message,
// sans requête ; la nature doit être l'une des natures proposées (« La société » ne garde pas un motif légal). Écarte : des
// dates converties en AAAA-MM-JJ (ou au fuseau du processus) ; une date impossible (31-02) ou ISO admise ; un corps qui porte
// une clé en trop ; un motif légal envoyé pour la société ; l'ordre des contrôles changé (initiative d'abord).
test('saisie d’une résiliation : initiative, nature proposée, dates JJ-MM-AAAA valides ; corps aux dates saisies, sans « jusqu’au terme »', () => {
  const complete: SaisieResiliation = { dateDemande: ' 10-02-2027 ', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '10-03-2027 ', motif: 'Déménagement du client' };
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
  assert.deepEqual(corps, { dateDemande: '10-02-2027', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '10-03-2027', motif: 'Déménagement du client' });
  assert.deepEqual(Object.keys(corps).sort(), ['dateDemande', 'dateEffet', 'initiative', 'motif', 'nature']);
  for (const saisie of [complete, { ...complete, initiative: 'SOCIETE' as const }, { ...complete, nature: 'RETRACTATION' as const }]) {
    assert.ok(!('jusquAuTerme' in corpsResiliation(saisie, 'Motif')) && !/jusqu/i.test(JSON.stringify(corpsResiliation(saisie, 'Motif'))), 'jamais « jusqu’au terme »');
  }
});

// Le composant n'envoie pas non plus « jusqu'au terme » (T3 du contrôle du cadrage) : aucune mention dans sa source.
test('formulaire de la résiliation : la source du composant ne mentionne jamais « jusqu’au terme »', () => {
  assert.ok(existsSync(COMPOSANT), 'client/src/components/ResiliationContrat.tsx');
  assert.doesNotMatch(readFileSync(COMPOSANT, 'utf8'), /jusquAuTerme|jusqu[’']au terme/i);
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
  assert.equal(AIDE_ANNULATION, 'La résiliation s’annule jusqu’au jour de sa date d’effet inclus, avec l’accord du client. Une facture d’échéance qui couvre la période raccourcie doit d’abord être annulée par un avoir total, ou son brouillon abandonné.');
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
