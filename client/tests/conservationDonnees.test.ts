import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// Ce module se charge sous tsx --test : lib/conservationDonnees.ts n'importe ni api.ts ni import.meta.env, introuvables ici
// (cadrage, périmètre 4 : « fonction pure » ; B4 : seul import, lib/conservationJournal.ts). Son import seul le prouve.
import {
  APPLICATION_A_VENIR, APPLICATION_APPLIQUEE, APPLICATION_GEL, APPLICATION_JAMAIS, AVERTISSEMENT_CONSERVATION_SANS_EXERCICE, COLONNES_CONSERVATION,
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
// N11 (« page Société (menu « Réglages ») »). Textes corrigés après l'audit des droits de la PR 958 (C-1 : introduction) et la
// relecture de l'expert-comptable du 19-12-2026 sur la PR 958 (réserve RT-958-1 et corrections : lignes 1, 4, 7, 8, 10, 11 et 12,
// nature légale, règle des dix ans, phrase du juriste, accord de « compté » selon la durée sans lien comptable).
// Lot C-a des durées de conservation (cadrage du lot C-a, section 4, « Onglet « Conservation » » ; B1 du contrôle de cohérence) :
// lignes du compte rendu signé, des envois d'un compte rendu ou d'un rapport de chantier et des entrées liées à une intervention
// appliquées ; une ligne « Compte rendu d'intervention non signé », jamais supprimé, ajoutée en deuxième position ; points de
// départ et rattachements écrits (RB-1) ; durée supplémentaire des comptes rendus signés (valeur actuelle, lue de l'API) ; textes
// exacts : ceux du commit du code (choix C3 du lot de l'écran, repris), à relire par l'expert-comptable.
// Lot C-b des durées de conservation (cadrage du lot C-b, points 4 ter, 5 et 10 ; réponses de Nelson du 19-12-2026 « Lot C-b : gel
// en cas de litige » et « Comme un compte rendu signé ») : quatorze lignes ; le compte rendu non signé prend la règle du signé
// (même durée, départ à la création du compte rendu, « Appliquée ») ; envois et entrées des comptes rendus suivent tout compte rendu
// (« comptes rendus », sans « signés ») ; 14e ligne « Gel en cas de litige », appliquée (APPLICATION_GEL), source écrite en toutes
// lettres (« Règlement général sur la protection des données, art. 17, 3, e », sans sigle) ; la ligne des autres entrées du journal
// des paramètres nomme le nouveau type. Textes exacts : ceux du commit du code (22879c86), à relire par l'expert-comptable.
// Lot « trace d'un gel gardée cinq ans » (QN-964-1 ; réponse de Nelson du 21-12-2026, « Cinq ans, gardée pendant le gel » ; cadrage
// du lot, périmètre 3 et compléments B2, B6, textes fixés mot pour mot) : le type « Gel en cas de litige » quitte la ligne des autres
// entrées du journal des paramètres et des droits (liste et source) et rejoint la ligne des données sans lien comptable (donnée et
// source complétées ; durée, départ et nature inchangés) ; la nature de la ligne du gel dit que pose et levée sont gardées comme
// les données sans lien comptable, et tant que le client est gelé. Source de la ligne des données sans lien comptable : le règlement
// est écrit en toutes lettres, « (règlement général sur la protection des données, art. 5, 2) », comme la ligne du gel (option (a),
// tranchée par Claude Code le 21-12-2026 ; les listes de sigles admis restent inchangées). Lecture écartée : « (RGPD art. 5, 2) ».
// Lot K-2c (décision de Nelson du 22-12-2026, « Dix ans, comme les factures », question Q-981-4 ; cadrage du lot, conservation des
// passages) : quinze lignes ; une ligne « Passages de la facturation automatique des contrats récurrents », cinquième, après les
// envois des pièces (place du tableau de docs/CONSERVATION-DONNEES.md), règle des dix ans depuis le jour du début du passage,
// appliquée ; nature « Règle légale, non réglable (piste d’audit fiable) ; durée retenue le 22-12-2026 : celle du journal des
// factures » (R-986-1 de l'avis de l'expert-comptable sur #986, levée par l'avis sur #989 ; commentaire corrigé selon N-989-14 :
// il disait encore « choix de la société », nature d'avant R-986-1). Sa source cite « BOI-CF-COM-10-10-30 » : les deux gardes de
// codes (majuscules, réserves) lisent les références BOI comme un tout, admis par B3, au lieu d'en prendre « COM » ou « COM-10 »
// pour un code interne.
// Lot K-2d (transmission d'une facture ou d'un avoir faite hors d'Iris, notée avec sa date et son canal ; choix 8 du commentaire
// 7953976007 de #980 : dix ans, règle (d), comme les envois, gel compris ; section 7, point 4, de l'avis de l'expert-comptable sur
// #986) : seize lignes ; une ligne « Transmissions des factures et des avoirs faites hors d'Iris », cinquième, après les envois des
// pièces et avant les passages de la facturation automatique (place que lui donne la bibliothèque ; le tableau de
// docs/CONSERVATION-DONNEES.md doit la porter au même rang), règle des dix ans depuis la saisie ou l'annulation, nature légale,
// appliquée ; la ligne du gel nomme les transmissions notées. Textes exacts : ceux du commit du code (72ced89), relus par l'avis de
// l'expert-comptable sur #989 (P15 : conforme) ; source complétée selon N-989-11 de cet avis (« ; Livre des procédures fiscales,
// art. L102 B, I bis (BOI-CF-COM-10-10-30 § 20) », texte qui impose la conservation, écrit comme sur la ligne des passages).
// Lot K-3b-2 (information avant reconduction d'un contrat récurrent, code de la consommation, art. L215-1 ; réponse de Nelson du
// 22-12-2026, « Oui, liste et envoi noté », #995) : dix-sept lignes ; une ligne « Informations avant reconduction des contrats
// récurrents notées », septième, après les passages de la facturation automatique et avant les envois des comptes rendus (même
// place qu'au tableau de docs/CONSERVATION-DONNEES.md). Durée : décision de Nelson du 23-12-2026 (06:49:02 UTC), carte « Combien
// de temps garder la trace des courriers d'information avant reconduction ? », réponse « Fin du contrat plus 5 ans » (option (b)
// de la section A4 de l'avis de l'expert-comptable du 23-12-2026 sur K-3b-2 ; conséquence affichée par la carte : « Gardée jusqu'au
// 31-12 de la 5e année après la fin du contrat, et au moins dix ans après l'envoi ; jamais pendant un gel. ») ; aucune purge n'est
// encore écrite : « Pas encore appliquée », aucune suppression (refusée en base) ; nature « Choix de la société, au-dessus du
// minimum légal », qui date la décision ; « dix ans » lu de l'API, comme sur les autres lignes (N3). Textes exacts : ceux de la
// copie de travail de la PR #1006 après e14e73ed (bibliothèque modifiée, non commitée à l'écriture de ce test).
// Lot K-3b-3 (confirmation de la résiliation au client, code de la consommation, art. L215-1-1) : dix-huit lignes ; une ligne
// « Confirmations de la résiliation des contrats récurrents notées », huitième, après les informations avant reconduction et avant
// les envois des comptes rendus (même place qu'au tableau de docs/CONSERVATION-DONNEES.md). Durée : carte « Combien de temps
// garder la trace des confirmations de résiliation ? » posée à Nelson le 24-12-2026, sans réponse à l'écriture de ce test ;
// option recommandée appliquée (« Fin du contrat plus 5 ans », même durée que l'information avant reconduction), choix par
// défaut, à confirmer. Aucune purge n'est encore écrite : « Pas encore appliquée ». Textes exacts : ceux du commit du code
// (a3123f58).
// Sous-lot I-2b-1 (arrêté des commissions ; cadrage d'I-2b, version 3, § 4, #1080, commentaire 8145394636 ; QN-C6 A du 18-12-2026
// et réserve R-C6, « reclassement au plus tard au cadrage du lot (i) ») : dix-neuf lignes ; les entrées de la rémunération
// commerciale et de la prime mensuelle d'un commercial quittent la ligne des autres entrées du journal des paramètres et des droits
// (liste, nature et source : leur classement n'est plus « à confirmer ») pour une ligne à elles, seizième, après celle des
// référentiels de facturation : règle des dix ans lue de l'API, depuis la date de l'entrée, appliquée. La liste de ces types vient
// de l'API (typesRemuneration de GET /api/journal-administration, copie de TYPES_JOURNAL_REMUNERATION du serveur). Textes exacts :
// ceux du commit du code (8f655a9b), sauf la source de la nouvelle ligne, attendue sans la parenthèse « (point 11 de l’avis de
// l’expert-comptable du 18-12-2026, réserve R-C6) » que les gardes existantes interdisent (code de réserve, circuit) : correctif
// proposé à Claude Code, à confirmer.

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
// Sous-lot I-2b-1 : types de la rémunération des commerciaux, gardés dix ans (rendus par l'API dans typesRemuneration).
const REMUNERATION_SERVEUR = listeDuServeur('TYPES_JOURNAL_REMUNERATION');
// Lot QN-964-1 : type des entrées d'un gel, gardées comme les données sans lien comptable (constante du serveur, « Interfaces fixées »).
const TYPE_GEL_SERVEUR = (() => {
  const trouve = /export const TYPE_JOURNAL_TRACE_GEL = '([A-Z_]+)'/.exec(JOURNAL_SERVEUR);
  assert.ok(trouve, 'TYPE_JOURNAL_TRACE_GEL introuvable dans server/src/commun/journal-administration.ts');
  return trouve[1];
})();
const INSTALLATION: ValeursConservation = {
  conservationJours: nombreDuServeur(/journalConservationJours\s+Int\s+@default\((\d+)\)/, 'schema.prisma', SCHEMA),
  conservationSansLienComptableAns: nombreDuServeur(/conservationSansLienComptableAns\s+Int\s+@default\((\d+)\)/, 'schema.prisma', SCHEMA),
  conservationReferentielsAns: nombreDuServeur(/export const CONSERVATION_REFERENTIELS_ANS = (\d+);/, 'journal-administration.ts', JOURNAL_SERVEUR),
  conservationComptesRendusSupplementAns: nombreDuServeur(/conservationComptesRendusSupplementAns\s+Int\s+@default\((\d+)\)/, 'schema.prisma', SCHEMA),
  typesReferentielsFacturation: PROTEGES_SERVEUR,
  typesRemuneration: REMUNERATION_SERVEUR,
};
const valeurs = (autres: Partial<ValeursConservation>): ValeursConservation => ({ ...INSTALLATION, ...autres });

// Rang de chaque ligne, dans l'ordre du tableau de docs/CONSERVATION-DONNEES.md (un rang par catégorie).
// Lot C-a : ligne du compte rendu non signé ajoutée en deuxième position ; lot C-b : ligne du gel en cas de litige, en dernier.
// Lot K-2c : ligne des passages de la facturation automatique, cinquième, après les envois des pièces (même place qu'au document).
// Lot K-2d : ligne des transmissions notées hors d'Iris, cinquième, entre les envois des pièces et les passages, qui deviennent sixièmes.
// Lot K-3b-2 : ligne des informations avant reconduction notées, septième, entre les passages et les envois des comptes rendus,
// qui deviennent huitièmes (chaque ligne suivante descend d'un rang).
// Lot K-3b-3 : ligne des confirmations de la résiliation notées, huitième, entre les informations avant reconduction et les envois
// des comptes rendus, qui deviennent neuvièmes (chaque ligne suivante descend d'un rang).
// Sous-lot I-2b-1 : ligne de la rémunération des commerciaux, seizième, entre les référentiels de facturation et les autres entrées
// du journal des paramètres et des droits, qui deviennent dix-septièmes (chaque ligne suivante descend d'un rang).
const RANG = {
  compteRenduSigne: 0, compteRenduNonSigne: 1, journalFactures: 2, envoisPieces: 3, transmissions: 4, passagesFacturation: 5,
  informationsReconduction: 6, confirmationsResiliation: 7, envoisComptesRendus: 8, chantiersComptables: 9, identiteFiscale: 10,
  interventions: 11, sansLienComptable: 12, autreEntreeChantiers: 13, referentiels: 14, remuneration: 15, autresTypes: 16, signatureDevis: 17, gel: 18,
} as const;

// Témoin : les valeurs lues dans les sources du serveur sont celles du cadrage (« 90 jours et 5 ans à l'installation », dix
// ans, quatre types protégés). Si elles changent, les attendus ci-dessous, écrits pour elles, sont à revoir.
test('témoin : à l’installation, l’API rend 90 jours, cinq ans, dix ans, aucune durée supplémentaire des comptes rendus, les quatre types qui tracent un référentiel de facturation et les deux types de la rémunération des commerciaux (I-2b-1)', () => {
  assert.deepEqual(INSTALLATION, {
    conservationJours: 90, conservationSansLienComptableAns: 5, conservationReferentielsAns: 10, conservationComptesRendusSupplementAns: 0,
    typesReferentielsFacturation: ['SOCIETE', 'PARAMETRES', 'MAIN_OEUVRE', 'CONSERVATION_JOURNAL'],
    typesRemuneration: ['REMUNERATION', 'PRIME_COMMERCIAL'],
  });
});

// Référence complète des dix-neuf lignes (dix-huit avant le sous-lot I-2b-1, dix-sept avant le lot K-3b-3, seize avant le lot K-3b-2, quinze avant le lot K-2d, quatorze avant le lot K-2c) à l'installation (B3 : les textes exacts sont ceux du commit du code, relus par
// l'expert-comptable sur la SHA de la PR, choix C3 ; textes corrigés après sa relecture du 19-12-2026 sur la PR 958 : réserve
// RT-958-1 et corrections des lignes 1, 4, 7, 8, 10, 11 et 12, nature légale « Règle légale, non réglable » ; lot C-a : lignes 1,
// 5 et 8 appliquées, rattachements de RB-1 écrits, ligne 2 du compte rendu non signé, durée supplémentaire). Un changement de
// texte se voit ici et se décide. Lectures écartées : une ligne manquante ou en trop (douze lignes, sans le compte rendu non
// signé) ; un ordre autre que celui de docs/CONSERVATION-DONNEES.md ; une durée sans point de départ ; « 10 ans » en chiffres ;
// une valeur des réglages absente de la nature ; le texte d'avant le lot C-a (« rattachements fixés avec la suppression à
// venir », « détail fixé avec la suppression à venir », « Pas encore appliquée » sur les lignes 1, 5 et 8). Lot C-b : ligne 2 du
// compte rendu non signé à la règle du signé ; lignes 5 et 8 sans « signé » ; ligne 12 qui nomme le gel ; ligne 14 du gel.
// Lectures écartées : le compte rendu non signé « Sans limite » ou « Jamais supprimées » (B1 de C-a, abandonné) ; son départ pris
// à la signature ; treize lignes (gel absent) ; le texte de C-a (« comptes rendus signés ») sur les envois et les entrées.
// Lot QN-964-1 : lignes 9 (entrées d'un gel ajoutées, source complétée), 12 (gel retiré de la liste et de la source) et 14 (nature).
// Lectures écartées : le gel laissé parmi les autres entrées (90 jours) ; le gel nommé deux fois ; la durée, le départ ou la nature
// de la ligne 9 changés ; le sigle « RGPD » dans la source de la ligne 9 (option (a) du 21-12-2026 : en toutes lettres).
// Sous-lot I-2b-1 : ligne 16 de la rémunération des commerciaux ; ligne 17 des autres entrées sans elles. Lectures écartées : la
// rémunération commerciale et la prime mensuelle laissées parmi les autres entrées (90 jours) ou nommées deux fois ; leur
// classement encore annoncé « à confirmer » ; une durée réglable ; une source qui cite une réserve ou l'expert-comptable.
const RATTACHEMENTS = 'par l’intervention ou une intervention de sa chaîne de suites, son chantier ou le chantier ouvert par le même devis, ou son contrat de maintenance (y compris les échéances d’un contrat récurrent auquel ce contrat est ou a été rattaché, toutes périodes du contrat confondues)';
const REFERENCE_INSTALLATION: LigneConservation[] = [
  {
    donnee: 'Compte rendu d’intervention signé : tracé de la signature, nom du signataire, empreinte, compte qui enregistre la signature, texte et auteur du compte rendu, et leurs entrées du journal des chantiers, gardés ensemble',
    duree: 'Dix ans (règle des dix ans) ; aucune durée supplémentaire réglée',
    depart: `Plus tardive de la signature et des factures ou avoirs émis rattachés à l’intervention, ${RATTACHEMENTS}`,
    nature: 'Règle légale pour une intervention facturée ; même durée, par choix de la société, pour une intervention non facturée ; plancher non réglable, durée supplémentaire réglable (aucune à l’installation)',
    source: 'Piste d’audit fiable, comme un bon de livraison : BOI-TVA-DECLA-30-20-30-20 § 130 et 170 ; BOI-BIC-DECLA-30-10-20-40 § 490',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    donnee: 'Compte rendu d’intervention non signé : texte et auteur, et son entrée du journal des chantiers',
    duree: 'Dix ans (règle des dix ans) ; aucune durée supplémentaire réglée',
    depart: `Plus tardive de la création du compte rendu et des factures ou avoirs émis rattachés à l’intervention, ${RATTACHEMENTS}`,
    nature: 'Règle légale pour une intervention facturée ; même durée que le compte rendu signé, par choix de la société (décision du 19-12-2026), pour une intervention non facturée ; plancher non réglable, durée supplémentaire réglable (aucune à l’installation)',
    source: 'Intervention facturée : piste d’audit fiable, comme le compte rendu signé (BOI-TVA-DECLA-30-20-30-20 § 130 et 170 ; BOI-BIC-DECLA-30-10-20-40 § 490) ; intervention non facturée : aucune durée légale, durée choisie par la société (règlement général sur la protection des données, art. 5, 1, e), à valider par le juriste',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    donnee: 'Journal des factures et des avoirs, du plan comptable et des règles comptables',
    duree: 'Dix ans (règle des dix ans) ; jamais pour l’annulation d’une facture annulée sans avoir',
    depart: 'Date de l’entrée',
    nature: 'Règle légale, non réglable',
    source: 'BOI-BIC-DECLA-30-10-20-40 § 220 et 480',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    donnee: 'Envois des factures, avoirs, devis et contrats de maintenance',
    duree: 'Dix ans (règle des dix ans)',
    depart: 'Date de l’envoi',
    nature: 'Règle légale, non réglable',
    source: 'BOI-TVA-DECLA-30-20-30-20 § 70 et 120 ; BOI-BIC-DECLA-30-10-20-40 § 490',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    // Lot K-2d (choix 8 du commentaire 7953976007 de #980 : dix ans, règle (d), comme les envois, gel compris). Départ : la saisie
    // ou, pour une transmission annulée, son annulation (le plus tardif des deux, transmission_facture_echue de la migration
    // 20261222160000). Lectures écartées : la ligne absente (transmissions gardées sans limite, ou comme les envois sans être
    // nommées) ; un départ à la date de la transmission (saisie au passé) ou à l'émission de la pièce ; une transmission annulée
    // comptée depuis sa saisie ; une nature de réglage. Source : N-989-11 de l'avis de l'expert-comptable sur #989 (le BOFiP sur
    // la piste d'audit, puis le texte qui impose la conservation, écrit comme sur la ligne des passages) ; lecture écartée : la
    // source d'avant l'avis, « BOI-TVA-DECLA-30-20-30-20 § 120 et 220 » seule. Lot K-2e (réponse de Nelson du 22-12-2026 à
    // 18:25:20 UTC à Q-989-1, « Oui, une raison obligatoire » ; option (c) de l'avis sur #989 : raison « gardée avec la transmission
    // et conservée de même ») : la ligne nomme la raison de l'avertissement ; lecture écartée : la ligne d'avant K-2e, muette sur
    // elle (« avertissement confirmé, annulation et son motif »).
    donnee: 'Transmissions des factures et des avoirs faites hors d’Iris (canal, date, avertissement confirmé et sa raison, annulation et son motif)',
    duree: 'Dix ans (règle des dix ans)',
    depart: 'Date de la saisie ou, pour une transmission annulée, de son annulation',
    nature: 'Règle légale, non réglable',
    source: 'BOI-TVA-DECLA-30-20-30-20 § 120 et 220 ; Livre des procédures fiscales, art. L102 B, I bis (BOI-CF-COM-10-10-30 § 20)',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    // Lot K-2c (décision de Nelson du 22-12-2026, « Dix ans, comme les factures », question Q-981-4 ; réserve R-981-3 de l'avis de
    // l'expert-comptable sur la PR 981). Nature : R-986-1 de l'avis de l'expert-comptable sur la PR 986 (les passages sont la
    // trace des contrôles de la piste d'audit fiable, que le BOFiP impose de conserver, BOI-CF-COM-10-10-30 § 20 ; seule la
    // durée, au-delà de six ans, est retenue par la décision du 22-12-2026). Lectures écartées : la ligne absente (passages
    // gardés comme les données sans lien comptable, règle de K-2a) ; « Choix de la société (décision du 22-12-2026 : même durée
    // que les factures) », nature d'avant R-986-1, qui taisait l'obligation légale ; un départ à la fin du passage ou au jour
    // facturé. La nature ne cite pas la durée (« Dix ans, comme les factures », texte d'avant le correctif de la garde N3) : la
    // durée vient de l'API, et la source l'écrit d'après elle.
    donnee: 'Passages de la facturation automatique des contrats récurrents (factures émises, périodes refusées et leur motif)',
    duree: 'Dix ans (règle des dix ans)',
    depart: 'Jour du début du passage',
    nature: 'Règle légale, non réglable (piste d’audit fiable) ; durée retenue le 22-12-2026 : celle du journal des factures',
    source: 'Livre des procédures fiscales, art. L102 B, I bis (BOI-CF-COM-10-10-30 § 20) ; dix ans, comme le journal des factures',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    // Lot K-3b-2 (réponse de Nelson du 22-12-2026, « Oui, liste et envoi noté » ; section A4 de l'avis de l'expert-comptable du
    // 23-12-2026 sur K-3b-2) ; durée : décision de Nelson du 23-12-2026, « Fin du contrat plus 5 ans » (pas avant la plus tardive
    // du 31-12 de la cinquième année qui suit la fin du contrat et de dix ans après l'envoi ou son annulation ; jamais pendant un
    // gel). Lectures écartées : la ligne absente (envois gardés sans être nommés) ; « Dix ans après l'envoi » (l'autre réponse de la
    // carte, non retenue) ; la fin du contrat seule, sans le plancher de dix ans, ou l'envoi seul ; la cinquième année comptée
    // depuis l'envoi ; l'annulation oubliée comme point de départ ; le gel oublié ; « Appliquée » ou « Jamais supprimées » (aucune
    // purge n'est encore écrite) ; une nature légale non réglable (la preuve de l'information est un choix de la société,
    // au-dessus du minimum légal) ; une nature muette sur la décision ; une source sans l'article L215-1.
    donnee: 'Informations avant reconduction des contrats récurrents notées (date, canal, référence, avertissement confirmé, annulation et son motif)',
    duree: 'Jusqu’au 31-12 de la cinquième année qui suit la fin du contrat, et au moins dix ans après l’envoi ou son annulation ; jamais pendant un gel',
    depart: 'Fin du contrat ; date de l’envoi ou de son annulation',
    nature: 'Choix de la société, au-dessus du minimum légal (preuve de l’information du client) ; durée décidée le 23-12-2026',
    source: 'Code de la consommation, art. L215-1 ; fiche F10029 de Service Public Entreprendre (contrats et correspondance commerciale : cinq ans) ; BOI-BIC-DECLA-30-10-20-40 § 490',
    application: 'Pas encore appliquée : conservées sans limite pour l’instant',
  },
  {
    // Lot K-3b-3 (code de la consommation, art. L215-1-1) ; durée : carte « Combien de temps garder la trace des confirmations de
    // résiliation ? » posée à Nelson le 24-12-2026, sans réponse ; option recommandée appliquée (« Fin du contrat plus 5 ans »,
    // même durée que l'information avant reconduction), choix par défaut, à confirmer. Lectures écartées : la ligne absente
    // (confirmations gardées sans être nommées) ; la ligne fondue dans celle des informations avant reconduction ; « Dix ans après
    // l'envoi » seul, ou la fin du contrat seule, sans le plancher ; l'annulation oubliée comme point de départ ; le gel oublié ;
    // « Appliquée » ou « Jamais supprimées » (aucune purge n'est encore écrite) ; une nature légale non réglable ; une nature qui
    // dirait la durée « décidée » (la carte est sans réponse) ; une source sans l'article L215-1-1, ou l'article L215-1 de
    // l'information avant reconduction.
    donnee: 'Confirmations de la résiliation des contrats récurrents notées (date, canal, référence, dernier jour annoncé, annulation et son motif)',
    duree: 'Jusqu’au 31-12 de la cinquième année qui suit la fin du contrat, et au moins dix ans après l’envoi ou son annulation ; jamais pendant un gel',
    depart: 'Fin du contrat ; date de l’envoi ou de son annulation',
    nature: 'Choix de la société, au-dessus du minimum légal (preuve de la confirmation donnée au client) ; choix par défaut, à confirmer',
    source: 'Code de la consommation, art. L215-1-1 ; fiche F10029 de Service Public Entreprendre (contrats et correspondance commerciale : cinq ans) ; BOI-BIC-DECLA-30-10-20-40 § 490',
    application: 'Pas encore appliquée : conservées sans limite pour l’instant',
  },
  {
    donnee: 'Envois des comptes rendus d’intervention et des rapports de chantier',
    duree: 'Envoi d’un compte rendu : celle des entrées de sa chaîne d’interventions (ligne du journal des interventions), et pas avant la suppression des comptes rendus de l’intervention ; envoi d’un rapport de chantier : dix ans (règle des dix ans), et pas avant la suppression des comptes rendus des interventions du chantier',
    depart: 'Compte rendu : celui de sa chaîne d’interventions ; rapport de chantier : date de l’envoi',
    nature: 'Choix de la société, qui suit les comptes rendus',
    source: 'Celle des comptes rendus (deux premières lignes), qu’elle suit',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    donnee: 'Journal des chantiers : heures, achats, coûts des interventions, contrats de maintenance, contrats récurrents, chantiers et devis',
    duree: 'Dix ans (règle des dix ans)',
    depart: 'Date de l’entrée',
    nature: 'Règle légale, non réglable',
    source: 'BOI-BIC-DECLA-30-10-20-40 § 230 et 490 ; BOI-TVA-DECLA-30-20-30-20 § 70, 90 et 130',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    donnee: 'Journal des chantiers : changement de l’identité fiscale ou du pays de facturation d’un client',
    duree: 'Dix ans (règle des dix ans)',
    depart: 'Date de l’entrée',
    nature: 'Règle légale, non réglable',
    source: 'BOI-BIC-DECLA-30-10-20-40 § 230 et 490 ; BOI-TVA-DECLA-30-20-30-20 § 120',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    donnee: 'Journal des chantiers : interventions, comptes rendus et signatures',
    duree: `Dix ans (règle des dix ans) si une facture ou un avoir émis est rattaché à l’intervention, ${RATTACHEMENTS} ; sinon, celle des données sans lien comptable (cinq ans, comptés depuis le 31-12 de l’année). Entrées d’un compte rendu et de sa signature : celle du compte rendu (deux premières lignes)`,
    depart: 'Dernière activité de la chaîne d’interventions, ou, si elle est plus tardive, dernière facture ou dernier avoir émis rattaché ; suppression d’un bloc, une fois toutes les interventions de la chaîne terminées ou annulées, aucune à suivre, aucune facture en brouillon, et ses chantiers et contrats terminés ou annulés ; entrées d’un compte rendu : celui du compte rendu',
    nature: 'Règle légale ou réglage de la société, selon la facturation',
    source: 'Donnée liée à la comptabilité : BOI-BIC-DECLA-30-10-20-40 § 210 à 240',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    donnee: 'Désactivations et réactivations de fiches clients ; passages de la génération des visites ; entrées d’un gel en cas de litige du journal des paramètres et des droits (pose, motif, levée), jamais supprimées tant que le client est gelé',
    duree: 'Cinq ans (réglage de un à cinq ans ; cinq ans à l’installation), comptés depuis le 31-12 de l’année de l’entrée',
    depart: 'Date de l’entrée ; jour du passage pour la génération des visites',
    nature: 'Réglage de la société (valeur actuelle : cinq ans)',
    source: 'Aucune durée légale. Cinq ans : contrats et correspondance commerciale (fiche F10029 de Service Public Entreprendre, qui renvoie à C. com. art. L110-1 à L110-4 et C. civ. art. 2224). Un ou trois ans : recommandations de la CNIL sur la journalisation. Entrées d’un gel : la société doit pouvoir démontrer qu’elle a gardé puis supprimé des données pour un litige (règlement général sur la protection des données, art. 5, 2)',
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
    nature: 'Règle légale, non réglable',
    source: 'Tables de paramétrage et fichiers référentiels liés à la facture : BOI-BIC-DECLA-30-10-20-40 § 230, 490 et 590',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    // Sous-lot I-2b-1 (cadrage d'I-2b v3, § 4 : « Journal REMUNERATION et PRIME_COMMERCIAL : dix ans, règle (d), plancher gardé
    // dans le code » ; R-C6, point 11 de l'avis de l'expert-comptable du 18-12-2026, cité par le commentaire du code et non à
    // l'écran). Textes du commit du code, source sans la parenthèse « (point 11 de l’avis de l’expert-comptable du 18-12-2026,
    // réserve R-C6) » (gardes des codes de réserve et du circuit, plus bas ; correctif proposé, à confirmer).
    donnee: 'Journal des paramètres et des droits : rémunération commerciale et prime mensuelle d’un commercial',
    duree: 'Dix ans (règle des dix ans)',
    depart: 'Date de l’entrée',
    nature: 'Commissions préparées pour la paie depuis Iris (arrêté des commissions) ; plancher non réglable',
    source: 'Commissions versées depuis Iris : BOI-BIC-DECLA-30-10-20-40 § 230',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    // Lot K-6a : le type FINANCEUR (référentiel des financeurs d'une location financée), non protégé, rejoint les autres entrées,
    // en dernier (ordre des types du serveur). Lot K-6b (N-4 de #1051) : son nom devient « financeurs des locations financées ».
    // Lot J-2a (cadrage #1065) : le type ASTREINTE, non protégé, le suit (« astreintes », dernier type du serveur).
    // Sous-lot I-2b-1 : la rémunération commerciale et la prime mensuelle en sortent (ligne 16) ; la nature et la source ne gardent
    // « à confirmer » que pour la fiche intervenant.
    donnee: 'Journal des paramètres et des droits : autres entrées (droits d’un compte, modules, clés d’intégration, partage public du planning, fiche intervenant, financeurs des locations financées et astreintes)',
    duree: '90 jours (réglage de 1 à 90 jours ; 90 à l’installation)',
    depart: 'Date de l’entrée',
    nature: 'Réglage de la société (valeur actuelle : 90 jours) ; classement de la fiche intervenant encore à confirmer',
    source: 'Comptes, droits, modules, clés d’intégration et partage du planning : aucune durée légale ; la CNIL recommande de six mois à un an pour la traçabilité des actions des utilisateurs, au-dessus du plafond de 90 jours (à faire valider). Fiche intervenant : dix ans si la société valorise ses travaux en cours avec les coûts d’Iris (BOI-BIC-DECLA-30-10-20-40 § 230), à confirmer',
    application: 'Appliquée : supprimées chaque jour une fois la durée échue',
  },
  {
    donnee: 'Signature d’un devis : nom saisi du signataire, empreinte, compte qui l’enregistre, identité de l’émetteur et nom et adresse du client recopiés à la signature',
    duree: 'Dix ans (règle des dix ans) pour un devis qui a conduit à une facture (à confirmer) ; sans facture, à fixer avec la qualification',
    depart: 'À confirmer avec la qualification ; pour un devis conclu par voie électronique avec un consommateur, à partir de 120 € : livraison ou prestation',
    nature: 'Règle légale, qualification à confirmer par un juriste',
    source: 'BOI-TVA-DECLA-30-20-30-20 § 70 ; C. consom. art. L213-1, D213-1 et D213-2 ; fiche F10029 de Service Public Entreprendre',
    application: 'Pas encore appliquée : conservées sans limite pour l’instant',
  },
  {
    // Lot K-2d : le gel suspend aussi la purge des transmissions notées (choix 8 : « gel compris »). Lecture écartée : la liste
    // d'avant le lot, muette sur les transmissions.
    donnee: 'Gel en cas de litige : données d’un client gelé que la purge supprimerait (comptes rendus et leurs signatures, entrées du journal des chantiers et du journal des factures, envois, transmissions notées hors d’Iris)',
    duree: 'Aucune suppression tant que le gel n’est pas levé ; à la levée, chaque donnée retrouve son échéance, sans délai ajouté : celles dont l’échéance est passée sont supprimées aussitôt',
    depart: 'Pose du gel par le super administrateur, dans l’onglet « Journal »',
    nature: 'Choix de la société : gel posé et levé à la main par le super administrateur, journalisé (pose et levée gardées comme les données sans lien comptable, et tant que le client est gelé)',
    source: 'Règlement général sur la protection des données, art. 17, 3, e (constatation, exercice ou défense de droits en justice)',
    application: 'Appliqué : la purge ne supprime aucune de ces données d’un client gelé',
  },
];

test('à l’installation, le tableau a dix-neuf lignes, dans l’ordre du tableau de docs/CONSERVATION-DONNEES.md, avec 90 jours, cinq ans, dix ans et aucune durée supplémentaire lus de l’API (référence complète, B3, I-2b-1)', () => {
  const lignes = lignesConservation(INSTALLATION);
  assert.equal(lignes.length, 19);
  lignes.forEach((ligne, rang) => assert.deepEqual(ligne, REFERENCE_INSTALLATION[rang], `ligne ${rang + 1}`));
});

// Cadrage, périmètre 2 : « une ligne par catégorie du tableau de docs/CONSERVATION-DONNEES.md » ; colonne « Aujourd'hui dans
// Iris » du document : « Implémenté » → appliquée ; « Sans limite » → pas encore appliquée, sauf la ligne « toute autre cible ou
// action », jamais supprimée (règle du code). Lectures écartées : une ligne d'écran sans catégorie du document, ou l'inverse ;
// un état « Appliquée » pour une donnée que le document garde sans limite (le compte rendu signé, que le lot C purgera) ; la
// ligne de prudence annoncée « pas encore appliquée », comme si une purge allait venir. Lot C-b (consigne de Claude Code du
// 19-12-2026) : la ligne du gel, « **Implémenté** (lot C-b) » au document, se lit APPLICATION_GEL à l'écran (le gel suspend la
// purge, il ne supprime rien) ; elle est traitée à part, et seule. Lecture écartée : « Appliquée : supprimées chaque jour… » dit
// d'un gel, qui ne supprime rien.
test('l’état de chaque ligne suit la colonne « Aujourd’hui dans Iris » de docs/CONSERVATION-DONNEES.md, ligne à ligne (même nombre de lignes, même ordre), la ligne du gel à part', () => {
  const section = DOC.slice(DOC.indexOf('## Tableau des durées'));
  const corps = section.slice(0, section.indexOf('\n## ', 3));
  const rangees = corps.split('\n').filter((l) => l.startsWith('| ')).slice(1).filter((l) => !/^\|\s*-/.test(l));
  const cellules = rangees.map((r) => r.split(' | ').map((c) => c.replace(/^\|\s*/, '').trim()));
  const lignes = lignesConservation(INSTALLATION);
  assert.equal(cellules.length, lignes.length, 'une ligne d’écran par ligne du tableau du document');
  cellules.forEach((c, rang) => {
    const aujourdhui = c[5];
    const gel = c[0].startsWith('Gel en cas de litige');
    assert.equal(gel, rang === RANG.gel, `ligne ${rang + 1} du document : seule la dernière est celle du gel`);
    const attendu = gel && aujourdhui.startsWith('**Implémenté**') ? APPLICATION_GEL
      : aujourdhui.startsWith('**Implémenté**') ? APPLICATION_APPLIQUEE
      : aujourdhui.startsWith('Sans limite') && c[3] === 'Règle du code' ? APPLICATION_JAMAIS
        : aujourdhui.startsWith('Sans limite') ? APPLICATION_A_VENIR : null;
    assert.ok(attendu, `ligne ${rang + 1} du document : état « ${aujourdhui} » non reconnu`);
    assert.equal(lignes[rang].application, attendu, `ligne ${rang + 1} : ${lignes[rang].donnee}`);
  });
});

// Critère observable du lot de l'écran ; B3 : trois états, textes exacts. Lot C-a (cadrage, section 4 : « lignes 1, 4 et 7
// « Appliquée » », numérotation d'avant la ligne du compte rendu non signé) : compte rendu signé, envois d'un compte rendu et
// entrées liées à une intervention appliqués ; B1 : le compte rendu non signé n'est jamais supprimé. Lectures écartées : une ligne
// du lot C-a encore « pas encore appliquée » ; la signature d'un devis (hors lot) annoncée « Appliquée » ; le compte rendu non signé
// annoncé « Pas encore appliquée », comme si une purge allait venir. Lot C-b (cadrage, point 5 : « Appliquée » ; point 10 :
// application de la ligne du gel) : le compte rendu non signé est appliqué ; le gel a son propre état. Lectures écartées : le compte
// rendu non signé « Jamais supprimées » (B1 de C-a, abandonné) ; le gel annoncé « Appliquée : supprimées… ».
// Lot K-3b-2 : les informations avant reconduction notées ne sont pas encore appliquées (durée décidée par Nelson le 23-12-2026,
// « Fin du contrat plus 5 ans », mais aucune purge n'est encore écrite). Lectures écartées : « Appliquée » (aucune purge
// n'existe) ; « Jamais supprimées » (la purge viendra, avec la durée décidée).
// Lot K-3b-3 : les confirmations de la résiliation notées ne sont pas encore appliquées non plus (durée : option recommandée
// appliquée, choix par défaut, à confirmer ; aucune purge n'est encore écrite). Lectures écartées : « Appliquée » ; « Jamais
// supprimées ».
// Sous-lot I-2b-1 : la ligne de la rémunération des commerciaux est appliquée (la purge lit TYPES_JOURNAL_DIX_ANS) : quatorze
// lignes appliquées. Lecture écartée : « Pas encore appliquée » ou « Jamais supprimées » (la purge à dix ans existe déjà).
test('seules la signature d’un devis, les informations avant reconduction notées (K-3b-2) et les confirmations de la résiliation notées (K-3b-3) ne sont pas encore appliquées ; seule la ligne de prudence n’est jamais supprimée ; le gel a son état propre ; les quatorze autres sont appliquées, dont les comptes rendus signé et non signé, leurs envois, les entrées liées à une intervention, les passages de la facturation automatique, les transmissions notées hors d’Iris et la rémunération des commerciaux (lots C-a, C-b, K-2c, K-2d et I-2b-1, B3)', () => {
  assert.equal(APPLICATION_APPLIQUEE, 'Appliquée : supprimées chaque jour une fois la durée échue');
  assert.equal(APPLICATION_A_VENIR, 'Pas encore appliquée : conservées sans limite pour l’instant');
  assert.equal(APPLICATION_JAMAIS, 'Jamais supprimées');
  assert.equal(APPLICATION_GEL, 'Appliqué : la purge ne supprime aucune de ces données d’un client gelé');
  const lignes = lignesConservation(INSTALLATION);
  const rangs = (etat: string) => lignes.flatMap((l, rang) => (l.application === etat ? [rang] : []));
  assert.deepEqual(rangs(APPLICATION_A_VENIR), [RANG.informationsReconduction, RANG.confirmationsResiliation, RANG.signatureDevis]);
  assert.deepEqual(rangs(APPLICATION_JAMAIS), [RANG.autreEntreeChantiers]);
  assert.deepEqual(rangs(APPLICATION_GEL), [RANG.gel]);
  assert.equal(rangs(APPLICATION_APPLIQUEE).length, 14);
  for (const rang of [RANG.compteRenduSigne, RANG.compteRenduNonSigne, RANG.envoisComptesRendus, RANG.interventions, RANG.passagesFacturation, RANG.transmissions, RANG.remuneration]) assert.equal(lignes[rang].application, APPLICATION_APPLIQUEE, lignes[rang].donnee);
});

// Critère observable : « les durées légales (dix ans, règle (d)) comme non modifiables » ; B3, natures exactes, corrigées par la
// relecture de l'expert-comptable du 19-12-2026 sur la PR 958 : « Règle légale, non réglable » (N7 : certaines de ces règles ne
// sont pas encore appliquées, « fixée dans le code » serait inexact) ; ligne 1 : règle légale pour une intervention facturée,
// même durée par choix de la société pour une intervention non facturée (RT-958-1). Lectures écartées : une durée légale
// présentée comme un réglage ; un réglage présenté comme une règle légale ; « Règle légale, fixée dans le code » (texte d'avant
// la relecture) ; le compte rendu signé d'une intervention non facturée présenté comme gardé dix ans par la loi.
// Lot C-a (cadrage, section 4) : nature de la ligne 1, « plancher non réglable, durée supplémentaire réglable » (texte du code,
// qui garde la distinction de RT-958-1 ; le cadrage écrit « Règle légale ou choix de la société (non facturée) ; plancher non
// réglable, durée supplémentaire réglable », écart de forme signalé dans le rapport du rédacteur) ; envois d'un compte rendu : choix
// de la société ; compte rendu non signé : règle de prudence, qualification à confirmer (C5). Lot C-b (cadrage, point 5 :
// « nature : règle légale pour une intervention facturée, même durée par décision de Nelson du 19-12-2026 sinon » ; point 10 :
// gel, « nature : choix de la société ») : le compte rendu non signé n'est plus une règle de prudence. Lectures écartées : « Règle de
// prudence, fixée dans le code » gardée pour le compte rendu non signé ; le gel présenté comme une règle légale.
test('les six durées légales de dix ans, dont les transmissions notées hors d’Iris (K-2d), se lisent « Règle légale, non réglable », et celle des passages de la facturation automatique s’ouvre sur ces mots (septième nature légale, R-986-1) ; les comptes rendus signé et non signé distinguent l’intervention facturée (règle légale) de la non facturée (choix de la société), plancher non réglable et durée supplémentaire réglable ; les deux réglages, « Réglage de la société (valeur actuelle : …) » ; le gel, un choix de la société ; les autres natures sont celles de B3 et des lots C-a et C-b', () => {
  assert.equal(NATURE_LEGALE, 'Règle légale, non réglable');
  const lignes = lignesConservation(INSTALLATION);
  for (const rang of [RANG.journalFactures, RANG.envoisPieces, RANG.transmissions, RANG.chantiersComptables, RANG.identiteFiscale, RANG.referentiels]) {
    assert.equal(lignes[rang].nature, NATURE_LEGALE, lignes[rang].donnee);
  }
  assert.equal(
    lignes[RANG.compteRenduSigne].nature,
    'Règle légale pour une intervention facturée ; même durée, par choix de la société, pour une intervention non facturée ; plancher non réglable, durée supplémentaire réglable (aucune à l’installation)',
  );
  assert.equal(lignes[RANG.compteRenduNonSigne].nature, 'Règle légale pour une intervention facturée ; même durée que le compte rendu signé, par choix de la société (décision du 19-12-2026), pour une intervention non facturée ; plancher non réglable, durée supplémentaire réglable (aucune à l’installation)');
  assert.equal(lignes[RANG.envoisComptesRendus].nature, 'Choix de la société, qui suit les comptes rendus');
  // Lot K-2c, R-986-1 de l'avis de l'expert-comptable sur la PR 986 : conservation imposée par la loi (piste d'audit fiable,
  // BOI-CF-COM-10-10-30 § 20), durée de dix ans retenue par la décision de Nelson du 22-12-2026. Lectures écartées : « Choix de
  // la société (décision du 22-12-2026 : même durée que les factures) », nature d'avant R-986-1 ; « Règle légale, non réglable »
  // seule, muette sur la durée retenue ; une nature qui écrit la durée en dur (« Dix ans, comme les factures », texte d'avant le
  // correctif de la garde N3).
  assert.equal(lignes[RANG.passagesFacturation].nature, 'Règle légale, non réglable (piste d’audit fiable) ; durée retenue le 22-12-2026 : celle du journal des factures');
  assert.ok(lignes[RANG.passagesFacturation].nature.startsWith(`${NATURE_LEGALE} `), 'passages : nature légale');
  // Lot QN-964-1 (B6) : la nature dit où vont la pose et la levée. Lecture écartée : la nature d'avant le lot, muette sur la trace.
  assert.equal(lignes[RANG.gel].nature, 'Choix de la société : gel posé et levé à la main par le super administrateur, journalisé (pose et levée gardées comme les données sans lien comptable, et tant que le client est gelé)');
  assert.equal(lignes[RANG.interventions].nature, 'Règle légale ou réglage de la société, selon la facturation');
  assert.equal(lignes[RANG.sansLienComptable].nature, 'Réglage de la société (valeur actuelle : cinq ans)');
  assert.equal(lignes[RANG.autreEntreeChantiers].nature, 'Règle de prudence, fixée dans le code');
  assert.ok(lignes[RANG.autresTypes].nature.startsWith('Réglage de la société (valeur actuelle : 90 jours)'));
  assert.equal(lignes[RANG.signatureDevis].nature, 'Règle légale, qualification à confirmer par un juriste');
  // Lot K-3b-2 (section A4 de l'avis de l'expert-comptable du 23-12-2026) : la preuve de l'information du client est un choix de la
  // société, dont la durée a été décidée par Nelson le 23-12-2026 (« Fin du contrat plus 5 ans »). Lectures écartées : une nature
  // légale non réglable ; une nature muette sur la décision.
  assert.equal(lignes[RANG.informationsReconduction].nature, 'Choix de la société, au-dessus du minimum légal (preuve de l’information du client) ; durée décidée le 23-12-2026');
  assert.ok(!lignes[RANG.informationsReconduction].nature.startsWith(NATURE_LEGALE), 'informations avant reconduction : pas une nature légale');
  // Lot K-3b-3 : la preuve de la confirmation donnée au client est un choix de la société ; la durée est l'option recommandée
  // appliquée (carte du 24-12-2026 sans réponse), choix par défaut, à confirmer. Lectures écartées : une nature légale non
  // réglable ; « durée décidée » (aucune réponse de Nelson) ; la nature des informations avant reconduction reprise telle quelle.
  assert.equal(lignes[RANG.confirmationsResiliation].nature, 'Choix de la société, au-dessus du minimum légal (preuve de la confirmation donnée au client) ; choix par défaut, à confirmer');
  assert.ok(!lignes[RANG.confirmationsResiliation].nature.startsWith(NATURE_LEGALE), 'confirmations de la résiliation : pas une nature légale');
  assert.ok(!/décidée/.test(lignes[RANG.confirmationsResiliation].nature), 'confirmations de la résiliation : aucune durée décidée');
  assert.equal(lignes.filter((l) => l.nature === NATURE_LEGALE).length, 6, 'aucune autre ligne « Règle légale, non réglable » seule');
  assert.deepEqual(lignes.filter((l) => l.nature.startsWith(NATURE_LEGALE)).map((l) => l.donnee),
    [RANG.journalFactures, RANG.envoisPieces, RANG.transmissions, RANG.passagesFacturation, RANG.chantiersComptables, RANG.identiteFiscale, RANG.referentiels].map((rang) => lignes[rang].donnee),
    'sept natures légales non réglables, dont les transmissions notées hors d’Iris (K-2d) et les passages de la facturation automatique (R-986-1)');
  assert.deepEqual(lignes.filter((l) => /fixée dans le code/.test(l.nature)).map((l) => l.nature), ['Règle de prudence, fixée dans le code']);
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
  // Lot C-b : la durée du compte rendu non signé suit aussi la règle de l'API.
  // Lot K-2c : les passages de la facturation automatique suivent la même règle, lue de l'API (et non « Dix ans » écrit en dur).
  // Lot K-2d : les transmissions notées hors d'Iris aussi.
  // Sous-lot I-2b-1 : la rémunération des commerciaux aussi (règle des dix ans lue de l'API, et non « Dix ans » écrit en dur).
  for (const rang of [RANG.compteRenduSigne, RANG.compteRenduNonSigne, RANG.journalFactures, RANG.envoisPieces, RANG.transmissions, RANG.passagesFacturation, RANG.chantiersComptables, RANG.identiteFiscale, RANG.interventions, RANG.referentiels, RANG.remuneration, RANG.signatureDevis]) {
    assert.ok(lignes[rang].duree.startsWith(sept), `${lignes[rang].donnee} : ${lignes[rang].duree}`);
  }
  assert.equal(lignes[RANG.remuneration].duree, sept);
  // Lot K-2c (garde N3) : la source des passages de la facturation automatique écrit la durée lue de l'API, et la nature, qui ne
  // la cite pas, ne change pas (R-986-1). Lectures écartées : « dix ans, comme le journal des factures » écrit en dur ; une nature
  // qui reprend la durée (« Dix ans, comme les factures »).
  assert.equal(lignes[RANG.passagesFacturation].source, 'Livre des procédures fiscales, art. L102 B, I bis (BOI-CF-COM-10-10-30 § 20) ; sept ans, comme le journal des factures');
  assert.equal(lignes[RANG.passagesFacturation].nature, 'Règle légale, non réglable (piste d’audit fiable) ; durée retenue le 22-12-2026 : celle du journal des factures');
  // Lot C-a : la règle des dix ans de l'envoi d'un rapport de chantier vient aussi de l'API.
  assert.ok(lignes[RANG.envoisComptesRendus].duree.includes('envoi d’un rapport de chantier : sept ans (règle des sept ans), et pas avant'), lignes[RANG.envoisComptesRendus].duree);
  assert.equal(lignes[RANG.journalFactures].duree, `${sept} ; jamais pour l’annulation d’une facture annulée sans avoir`);
  assert.equal(lignes[RANG.interventions].duree, `${sept} si une facture ou un avoir émis est rattaché à l’intervention, ${RATTACHEMENTS} ; sinon, celle des données sans lien comptable (trois ans, comptés depuis le 31-12 de l’année). Entrées d’un compte rendu et de sa signature : celle du compte rendu (deux premières lignes)`);
  assert.equal(lignes[RANG.signatureDevis].duree, `${sept} pour un devis qui a conduit à une facture (à confirmer) ; sans facture, à fixer avec la qualification`);
  assert.equal(lignes[RANG.sansLienComptable].duree, 'Trois ans (réglage de un à cinq ans ; cinq ans à l’installation), comptés depuis le 31-12 de l’année de l’entrée');
  assert.equal(lignes[RANG.sansLienComptable].nature, 'Réglage de la société (valeur actuelle : trois ans)');
  assert.equal(lignes[RANG.autresTypes].duree, '37 jours (réglage de 1 à 90 jours ; 90 à l’installation)');
  // Sous-lot I-2b-1 : la rémunération commerciale et la prime mensuelle ne sont plus « à confirmer » (ligne à elles).
  assert.equal(lignes[RANG.autresTypes].nature, 'Réglage de la société (valeur actuelle : 37 jours) ; classement de la fiche intervenant encore à confirmer');
  // Source des autres entrées (relecture de l'expert-comptable, ligne 11) : la durée légale possible de la fiche intervenant vient
  // elle aussi de l'API (N3). Lecture écartée : « dix ans » écrit en dur. Sous-lot I-2b-1 : la rémunération commerciale et la prime
  // mensuelle en sortent.
  assert.ok(
    lignes[RANG.autresTypes].source.endsWith('Fiche intervenant : sept ans si la société valorise ses travaux en cours avec les coûts d’Iris (BOI-BIC-DECLA-30-10-20-40 § 230), à confirmer'),
    lignes[RANG.autresTypes].source,
  );
  assert.equal(
    texteRegleDixAns(7),
    'Règle des sept ans (durée légale, fixée dans le code : LPF art. L102 B, dans la rédaction de l’art. 36 de la loi n° 2026-534 du 25-06-2026, et C. com. art. L123-22) : sept ans comptés depuis le 31-12 de l’année de la date de départ ou, si elle est plus tardive, depuis la clôture de l’exercice qui la contient, au fuseau de la société (le plus prudent des points de départ possibles) ; tant que cet exercice n’est pas connu, rien n’est supprimé.',
  );
  // Lot K-3b-2 (décision de Nelson du 23-12-2026, « Fin du contrat plus 5 ans ») : le plancher de dix ans après l'envoi suit la
  // règle des dix ans lue de l'API (sept ans ici), comme les autres lignes ; la cinquième année après la fin du contrat est la
  // décision, et non le réglage des données sans lien comptable (trois ans ici). Lectures écartées : « dix ans » écrit en dur ;
  // « la troisième année » (cinq ans pris au réglage des données sans lien comptable) ; une autre colonne qui changerait avec
  // l'API.
  assert.equal(lignes[RANG.informationsReconduction].duree, 'Jusqu’au 31-12 de la cinquième année qui suit la fin du contrat, et au moins sept ans après l’envoi ou son annulation ; jamais pendant un gel');
  const sansDuree = (l: LigneConservation) => Object.fromEntries(Object.entries(l).filter(([colonne]) => colonne !== 'duree'));
  assert.deepEqual(sansDuree(lignes[RANG.informationsReconduction]), sansDuree(lignesConservation(INSTALLATION)[RANG.informationsReconduction]), 'informations avant reconduction : seule la durée suit l’API');
  // Lot K-3b-3 : même règle pour les confirmations de la résiliation (plancher de dix ans lu de l'API, cinquième année écrite).
  // Lectures écartées : « dix ans » écrit en dur ; « la troisième année » (réglage des données sans lien comptable).
  assert.equal(lignes[RANG.confirmationsResiliation].duree, 'Jusqu’au 31-12 de la cinquième année qui suit la fin du contrat, et au moins sept ans après l’envoi ou son annulation ; jamais pendant un gel');
  assert.deepEqual(sansDuree(lignes[RANG.confirmationsResiliation]), sansDuree(lignesConservation(INSTALLATION)[RANG.confirmationsResiliation]), 'confirmations de la résiliation : seule la durée suit l’API');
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
  assert.equal(un[RANG.sansLienComptable].duree, 'Un an (réglage de un à cinq ans ; cinq ans à l’installation), compté depuis le 31-12 de l’année de l’entrée');
  assert.equal(un[RANG.sansLienComptable].nature, 'Réglage de la société (valeur actuelle : un an)');
  assert.ok(un[RANG.interventions].duree.includes('; sinon, celle des données sans lien comptable (un an, compté depuis le 31-12 de l’année). Entrées d’un compte rendu et de sa signature'));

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
  assert.equal(lignes[RANG.compteRenduSigne].duree, '12 ans (règle des 12 ans) ; aucune durée supplémentaire réglée');
  assert.equal(lignes[RANG.compteRenduNonSigne].duree, '12 ans (règle des 12 ans) ; aucune durée supplémentaire réglée');
  assert.ok(texteRegleDixAns(12).startsWith('Règle des 12 ans (durée légale, fixée dans le code : LPF art. L102 B'));
});

// Lot C-a (cadrage, section 4 : « valeur actuelle de la durée supplémentaire » ; QN-C3 A, aucune à l'installation ; C7, de 0 à
// 10 ans). Valeurs lues de l'API : 0, 1 (singulier), 3 et 10 (borne haute). Lectures écartées : une durée supplémentaire écrite en
// dur ou absente de l'écran ; « plus 3 ans » en chiffres ; « plus un ans » ; la durée supplémentaire reportée sur une autre ligne
// (envois d'un compte rendu, entrées liées à une intervention, qui suivent pourtant le compte rendu signé) ; la somme écrite à la
// place de la règle (« Treize ans ») ; la nature de la ligne qui changerait avec la valeur. Lot C-b (QN-962-1 A : « dix ans […],
// plus la durée supplémentaire » pour le compte rendu non signé) : la même durée s'écrit sur la ligne du compte rendu non signé.
// Lecture écartée : la durée supplémentaire réservée au compte rendu signé (règle de C-a).
test('la durée supplémentaire des comptes rendus, lue de l’API, s’écrit sur les seules durées des comptes rendus signé et non signé, identiques : « aucune durée supplémentaire réglée » à 0, sinon « plus un an », « plus trois ans », « plus dix ans de durée supplémentaire réglée » (lot C-b)', () => {
  const reference = lignesConservation(INSTALLATION);
  for (const [ans, duree] of [
    [0, 'Dix ans (règle des dix ans) ; aucune durée supplémentaire réglée'],
    [1, 'Dix ans (règle des dix ans), plus un an de durée supplémentaire réglée'],
    [3, 'Dix ans (règle des dix ans), plus trois ans de durée supplémentaire réglée'],
    [10, 'Dix ans (règle des dix ans), plus dix ans de durée supplémentaire réglée'],
  ] as const) {
    const lignes = lignesConservation(valeurs({ conservationComptesRendusSupplementAns: ans }));
    const comptesRendus: number[] = [RANG.compteRenduSigne, RANG.compteRenduNonSigne];
    for (const rang of comptesRendus) assert.equal(lignes[rang].duree, duree, `${ans} an(s), ligne ${rang + 1}`);
    lignes.forEach((ligne, rang) => assert.deepEqual(
      comptesRendus.includes(rang) ? { ...ligne, duree: '' } : ligne,
      comptesRendus.includes(rang) ? { ...reference[rang], duree: '' } : reference[rang],
      `${ans} an(s), ligne ${rang + 1}`,
    ));
  }
  // La règle légale vient de l'API, la durée supplémentaire s'y ajoute sans la remplacer, sur les deux lignes.
  const sept = lignesConservation(valeurs({ conservationReferentielsAns: 7, conservationComptesRendusSupplementAns: 3 }));
  for (const rang of [RANG.compteRenduSigne, RANG.compteRenduNonSigne]) assert.equal(sept[rang].duree, 'Sept ans (règle des sept ans), plus trois ans de durée supplémentaire réglée', `ligne ${rang + 1}`);
});

// Accord du participe de la ligne des données sans lien comptable (relecture de l'expert-comptable du 19-12-2026 sur la PR 958 :
// « compté » pour un an, « comptés » de deux à cinq ans ; le réglage va de un à cinq ans). Valeurs : chacune des cinq valeurs
// admises par l'API. Lectures écartées : « Un an …, comptés » (pluriel figé, texte d'avant la relecture) ; « Deux ans …, compté »
// (singulier figé) ; un accord réglé sur une autre durée que celle des données sans lien comptable (durée légale de dix ans ou
// durée en jours du journal des paramètres, toutes deux au pluriel ici, ou un jour au singulier quand ce réglage vaut deux ans).
test('la durée des données sans lien comptable s’accorde : « Un an …, compté depuis le 31-12 » au singulier, « comptés » de deux à cinq ans, quelle que soit la durée en jours', () => {
  const attendus = [[1, 'Un an', 'compté'], [2, 'Deux ans', 'comptés'], [3, 'Trois ans', 'comptés'], [4, 'Quatre ans', 'comptés'], [5, 'Cinq ans', 'comptés']] as const;
  for (const [ansSansLien, debut, participe] of attendus) {
    for (const conservationJours of [1, 90]) {
      const ligne = lignesConservation(valeurs({ conservationSansLienComptableAns: ansSansLien, conservationJours }))[RANG.sansLienComptable];
      assert.equal(ligne.duree, `${debut} (réglage de un à cinq ans ; cinq ans à l’installation), ${participe} depuis le 31-12 de l’année de l’entrée`, `${ansSansLien} an(s), ${conservationJours} jour(s)`);
    }
  }
  // Le singulier ne gagne aucune autre cellule que celles de la durée sans lien comptable (sa ligne, et la ligne des entrées
  // liées à une intervention qui la reprend depuis le lot C-a) : la règle des dix ans et les autres lignes gardent leur écriture.
  const un = lignesConservation(valeurs({ conservationSansLienComptableAns: 1 }));
  assert.deepEqual(un.flatMap((l) => Object.values(l)).filter((t) => /\bcompté(?!s)/.test(t)), [un[RANG.interventions].duree, un[RANG.sansLienComptable].duree]);
  for (const [ans, texte] of [[1, 'un an, compté'], [2, 'deux ans, comptés'], [5, 'cinq ans, comptés']] as const) {
    assert.ok(lignesConservation(valeurs({ conservationSansLienComptableAns: ans }))[RANG.interventions].duree.includes(`celle des données sans lien comptable (${texte} depuis le 31-12 de l’année)`), `${ans} an(s)`);
  }
  assert.ok(texteRegleDixAns(10).includes('dix ans comptés depuis le 31-12'));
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
// « a, b, c, d » ; « et » devant un seul nom. Lot C-b (cadrage, point 10 : « la ligne « autres entrées » du journal des
// paramètres nomme le nouveau type ») : « gel en cas de litige », en dernier ; lot QN-964-1 (périmètre 3) : il en sort, la fiche
// intervenant redevient le dernier nom. Lecture écartée : le gel laissé parmi les autres entrées. Lot K-6a : les financeurs des
// locations (type FINANCEUR) deviennent le dernier nom ; lot K-6b (N-4 de #1051) : « financeurs des locations financées ». Lot J-2a
// (cadrage #1065) : les astreintes (type ASTREINTE) deviennent le dernier nom.
test('les types protégés sont nommés dans l’ordre que rend l’API, les autres types sont tous ceux du journal moins ceux-là et moins le gel en cas de litige, sans code', () => {
  const deuxTypes = lignesConservation(valeurs({ typesReferentielsFacturation: ['CONSERVATION_JOURNAL', 'SOCIETE'] }));
  assert.equal(deuxTypes[RANG.referentiels].donnee, 'Journal des paramètres et des droits : conservation du journal et identité et exercice comptable de la société');
  assert.equal(
    deuxTypes[RANG.autresTypes].donnee,
    'Journal des paramètres et des droits : autres entrées (droits d’un compte, paramètres, modules, clés d’intégration, partage public du planning, mains d’œuvre, fiche intervenant, financeurs des locations financées et astreintes)',
  );
  assert.ok(!deuxTypes[RANG.autresTypes].donnee.includes('gel'), 'gel hors des autres entrées');
  const unType = lignesConservation(valeurs({ typesReferentielsFacturation: ['MAIN_OEUVRE'] }));
  assert.equal(unType[RANG.referentiels].donnee, 'Journal des paramètres et des droits : mains d’œuvre');
  assert.ok(unType[RANG.autresTypes].donnee.includes('(droits d’un compte, paramètres, modules,'));
  assert.ok(!unType[RANG.autresTypes].donnee.includes('mains d’œuvre'), 'type protégé retiré des autres entrées');
});

// Sous-lot I-2b-1 (cadrage d'I-2b v3, § 4) : la liste des types de la rémunération des commerciaux vient de l'API
// (typesRemuneration), comme celle des référentiels ; ces types sortent des autres entrées. Valeurs : un seul type reçu (la prime
// mensuelle), puis une liste vide. Lectures écartées : une liste écrite en dur (la ligne ne changerait pas avec la réponse) ; un
// type reçu laissé aussi parmi les autres entrées ; un type non reçu retiré des autres entrées (il ne serait nommé nulle part) ;
// une ligne de la rémunération vide quand l'API n'en rend aucun type.
test('la ligne de la rémunération des commerciaux nomme les types que rend l’API (typesRemuneration), retirés des autres entrées ; sans type reçu, elle n’est pas affichée et ces types restent parmi les autres entrées (I-2b-1)', () => {
  const prime = lignesConservation(valeurs({ typesRemuneration: ['PRIME_COMMERCIAL'] }));
  assert.equal(prime.length, 19);
  assert.equal(prime[RANG.remuneration].donnee, 'Journal des paramètres et des droits : prime mensuelle d’un commercial');
  assert.ok(prime[RANG.autresTypes].donnee.includes('rémunération commerciale'), 'type non reçu : parmi les autres entrées');
  assert.ok(!prime[RANG.autresTypes].donnee.includes('prime mensuelle'), 'type reçu : retiré des autres entrées');
  const aucun = lignesConservation(valeurs({ typesRemuneration: [] }));
  assert.equal(aucun.length, 18, 'aucune ligne de la rémunération sans type reçu');
  assert.ok(aucun.every((l) => !l.donnee.startsWith('Journal des paramètres et des droits : rémunération commerciale')));
  assert.equal(aucun[RANG.remuneration].donnee, 'Journal des paramètres et des droits : autres entrées (droits d’un compte, modules, rémunération commerciale, prime mensuelle d’un commercial, clés d’intégration, partage public du planning, fiche intervenant, financeurs des locations financées et astreintes)');
});

// Tous les types du journal (liste du serveur, TYPES_JOURNAL_ADMINISTRATION) sont nommés une fois, à l'installation : dans l'une
// des deux lignes du journal des paramètres et des droits, sauf le gel en cas de litige (TYPE_JOURNAL_TRACE_GEL du serveur), nommé
// depuis le lot QN-964-1 dans la ligne des données sans lien comptable (trois lignes nomment donc les types de ce journal).
// Lectures écartées : un type ajouté au serveur sans libellé à l'écran, que l'écran omettrait de la ligne des autres entrées (la
// liste des autres types est tirée de LIBELLES_TYPES_JOURNAL) ; le gel nommé à la fois parmi les autres entrées et les données sans
// lien comptable, ou nulle part.
// Sous-lot I-2b-1 : trois lignes de ce journal (référentiels, rémunération des commerciaux, autres entrées). Lectures écartées : la
// rémunération nommée à la fois dans sa ligne et parmi les autres entrées, ou nulle part ; un type de la rémunération protégé aussi
// comme référentiel.
test('à l’installation, chaque type du journal des paramètres et des droits du serveur est nommé, en français, une fois : dans l’une des trois lignes de ce journal (référentiels, rémunération des commerciaux, autres entrées), sauf le gel en cas de litige, nommé dans la ligne des données sans lien comptable (QN-964-1, I-2b-1)', () => {
  const lignes = lignesConservation(INSTALLATION);
  const enFrancais = (noms: string[]) => noms.length <= 1 ? noms.join('') : `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}`;
  assert.ok(TYPES_SERVEUR.includes(TYPE_GEL_SERVEUR) && !PROTEGES_SERVEUR.includes(TYPE_GEL_SERVEUR), 'témoin : le gel est un type du journal, non protégé dix ans');
  assert.deepEqual(REMUNERATION_SERVEUR, ['REMUNERATION', 'PRIME_COMMERCIAL'], 'témoin : types de la rémunération des commerciaux du serveur');
  assert.ok(REMUNERATION_SERVEUR.every((type) => TYPES_SERVEUR.includes(type) && !PROTEGES_SERVEUR.includes(type) && type !== TYPE_GEL_SERVEUR), 'témoin : types du journal, ni référentiels ni gel');
  const autres = TYPES_SERVEUR.filter((type) => !PROTEGES_SERVEUR.includes(type) && !REMUNERATION_SERVEUR.includes(type) && type !== TYPE_GEL_SERVEUR);
  assert.equal(lignes[RANG.remuneration].donnee, `Journal des paramètres et des droits : ${enFrancais(REMUNERATION_SERVEUR.map(nomTypeProtege))}`);
  for (const type of REMUNERATION_SERVEUR) {
    assert.deepEqual(lignes.flatMap((l, rang) => (l.donnee.includes(nomTypeProtege(type)) ? [rang] : [])), [RANG.remuneration], `${type} : nommé dans la seule ligne de la rémunération`);
  }
  assert.deepEqual(Object.keys(LIBELLES_TYPES_JOURNAL).sort(), [...TYPES_SERVEUR].sort(), 'un libellé par type du serveur');
  assert.equal(lignes[RANG.referentiels].donnee, `Journal des paramètres et des droits : ${enFrancais(PROTEGES_SERVEUR.map(nomTypeProtege))}`);
  assert.equal(lignes[RANG.autresTypes].donnee, `Journal des paramètres et des droits : autres entrées (${enFrancais(autres.map(nomTypeProtege))})`);
  assert.ok(lignes[RANG.sansLienComptable].donnee.includes(`entrées d’un ${nomTypeProtege(TYPE_GEL_SERVEUR)} du journal des paramètres et des droits (pose, motif, levée), jamais supprimées tant que le client est gelé`), lignes[RANG.sansLienComptable].donnee);
  assert.deepEqual(lignes.filter((l) => l.donnee.includes(nomTypeProtege(TYPE_GEL_SERVEUR))).map((l) => l.donnee.slice(0, 40)), [lignes[RANG.sansLienComptable].donnee.slice(0, 40)], 'gel nommé dans la seule ligne des données sans lien comptable (hors ligne du gel lui-même)');
  for (const type of TYPES_SERVEUR) {
    assert.notEqual(nomTypeProtege(type), type, `${type} nommé par son code`);
    assert.doesNotMatch(nomTypeProtege(type), /[A-Z_]{3,}/, type);
  }
});

// B3 : « Chaque ligne a une source non vide (texte, ou « Celle du compte rendu signé », ou « Aucun texte : … ») ». Toutes les
// cellules sont remplies. Lectures écartées : une source vide ou un tiret ; une ligne légale sans texte cité. Lot C-b : le renvoi
// des envois se lit « Celle des comptes rendus (deux premières lignes) » ; la source du gel cite le règlement général sur la
// protection des données en toutes lettres, article compris (consigne de Claude Code : pas de sigle).
test('aucune ligne sans source : chaque source cite un texte, ou renvoie aux comptes rendus, ou dit « Aucun texte : … » ; aucune cellule vide', () => {
  const REFERENCE = /BOI-|LPF art\.|C\. com\. art\.|C\. civ\. art\.|C\. consom\. art\.|CNIL|fiche F10029|Règlement général sur la protection des données, art\. \d/;
  for (const jeu of [INSTALLATION, valeurs({ conservationJours: 1, conservationSansLienComptableAns: 1, conservationReferentielsAns: 7, typesReferentielsFacturation: ['SOCIETE'] })]) {
    for (const ligne of lignesConservation(jeu)) {
      for (const [champ, texte] of Object.entries(ligne)) assert.ok(texte.trim().length > 0, `${ligne.donnee} : ${champ} vide`);
      assert.notEqual(ligne.source.trim(), '—', ligne.donnee);
      assert.ok(
        REFERENCE.test(ligne.source) || ligne.source.startsWith('Celle des comptes rendus (deux premières lignes)') || ligne.source.startsWith('Aucun texte : '),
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
  ...[INSTALLATION, valeurs({ conservationJours: 1, conservationSansLienComptableAns: 2, conservationComptesRendusSupplementAns: 3, typesReferentielsFacturation: ['CONSERVATION_JOURNAL', 'SOCIETE'] })]
    .flatMap((jeu) => lignesConservation(jeu).flatMap((l) => Object.values(l))),
];
const sansReferencesBoi = (texte: string) => texte.replace(/\bBOI(?:-[A-Z0-9]+)+\b/g, 'BOI');
test('aucun nom de table, de champ ou de code interne à l’écran : seules les références des textes (LPF, C. com., C. civ., C. consom., BOI, CNIL, F10029) s’écrivent en majuscules', () => {
  const tables = [...SCHEMA.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]);
  assert.ok(tables.includes('JournalSaisieChantier') && tables.includes('InterventionSignature'), 'témoin : modèles lus dans le schéma');
  const MAJUSCULES_ADMISES = new Set(['LPF', 'BOI', 'TVA', 'DECLA', 'BIC', 'CNIL']);
  const fautes: string[] = [];
  for (const brut of tousLesTextes()) {
    // Lot K-2c : une référence BOI (« BOI-CF-COM-10-10-30 ») est admise d'un bloc (B3) ; le reste du texte reste contrôlé.
    const texte = sansReferencesBoi(brut);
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
// suppression tant que l'exercice n'est pas connu ; texte corrigé par la relecture de l'expert-comptable du 19-12-2026 sur la
// PR 958 (N1 : « durée légale », dates au fuseau de la société, point de départ le plus prudent). Lectures écartées : le 31-12
// seul ; la clôture seule ; dix ans sans point de départ ; une règle sans source ; l'absence du repli sans exercice ; une date
// civile prise au fuseau du serveur ou du navigateur, et non à celui de la société.
test('la règle des dix ans, au-dessus du tableau, nomme la date la plus tardive du 31-12 et de la clôture, au fuseau de la société, ses sources et le repli sans exercice connu', () => {
  assert.equal(
    texteRegleDixAns(10),
    'Règle des dix ans (durée légale, fixée dans le code : LPF art. L102 B, dans la rédaction de l’art. 36 de la loi n° 2026-534 du 25-06-2026, et C. com. art. L123-22) : dix ans comptés depuis le 31-12 de l’année de la date de départ ou, si elle est plus tardive, depuis la clôture de l’exercice qui la contient, au fuseau de la société (le plus prudent des points de départ possibles) ; tant que cet exercice n’est pas connu, rien n’est supprimé.',
  );
});

// Textes fixes de l'onglet. Cadrage, périmètre 2 (introduction, avertissement, renvoi vers « Journal », phrase finale) et
// périmètre 3 (message d'échec, mot pour mot) ; N4 (« jamais supprimés par cette purge » ; durées des autres données à fixer pour
// le registre) ; N11 (« page Société (menu « Réglages ») ») ; N5 (classement à confirmer, ligne des autres entrées) ; B4.
// Lectures écartées : « jamais supprimés par Iris » (N4 : ce n'est vrai que de cette purge) ; un avertissement qui ne dit pas où
// saisir la date ; un renvoi à un écran de réglage dans l'onglet lui-même (C1 : les réglages restent dans « Journal ») ; un
// message d'échec autre que celui du cadrage. Introduction et phrase du juriste corrigées par la relecture de l'expert-comptable
// du 19-12-2026 sur la PR 958 (E9 : durées des pièces à sourcer et à écrire par la société, et non librement fixées ; E10 :
// réserves de l'avis de l'issue 953 qui restent au juriste).
test('textes fixes : titre, colonnes, introduction (N4, E9), renvoi vers l’onglet « Journal », avertissement sans exercice (N11), phrase du juriste (E10), message d’échec (cadrage, périmètre 3)', () => {
  assert.equal(TITRE_CONSERVATION, 'Durées de conservation des données');
  assert.deepEqual([...COLONNES_CONSERVATION], ['Donnée', 'Durée', 'Point de départ', 'Nature', 'Source', 'Application']);
  assert.equal(
    INTRODUCTION_CONSERVATION,
    'Durées pendant lesquelles Iris conserve les entrées de ses journaux, les comptes rendus d’intervention et les signatures des devis. La colonne « Application » dit lesquelles Iris supprime déjà chaque jour à leur échéance ; les autres sont conservées sans limite pour l’instant. Un gel en cas de litige suspend la suppression, à leur échéance, des données d’un client (dernière ligne). Les factures, avoirs, devis, contrats, clients, chantiers et interventions eux-mêmes ne sont jamais supprimés par cette purge ; leurs durées de conservation, comme celles des autres données d’Iris, restent à sourcer et à écrire par la société dans son registre des traitements.',
  );
  // Lot C-b : les comptes rendus non signés ne sont plus annoncés jamais supprimés. Lecture écartée : le texte de C-a.
  assert.doesNotMatch(INTRODUCTION_CONSERVATION, /comptes rendus non signés/);
  assert.ok(!INTRODUCTION_CONSERVATION.includes('jamais supprimés par Iris'), 'N4');
  // E9 : la durée des pièces n'est pas « à fixer » librement par la société, elle est à sourcer. Lecture écartée : « reste à fixer
  // par la société », texte d'avant la relecture.
  assert.doesNotMatch(INTRODUCTION_CONSERVATION, /à fixer par la société/);
  // Lot C-a : trois durées réglables, la durée supplémentaire des comptes rendus signés comprise ; les durées légales ne se
  // réduisent pas (la durée supplémentaire les allonge). Lecture écartée : « deux durées réglables » (texte d'avant le lot). Lot
  // C-b : « comptes rendus » sans « signés » ; le gel se pose et se lève au même endroit, par le même compte.
  assert.equal(TEXTE_REGLAGES_CONSERVATION, 'Les trois durées réglables (autres entrées du journal des paramètres et des droits, données sans lien comptable, durée supplémentaire des comptes rendus) se modifient dans l’onglet « Journal », par le super administrateur, qui y pose et lève aussi les gels en cas de litige ; chaque changement est journalisé. Les durées légales ne se réduisent pas.');
  assert.equal(
    AVERTISSEMENT_CONSERVATION_SANS_EXERCICE,
    'Aucune donnée liée à la comptabilité n’est supprimée : la date de clôture de l’exercice n’est pas renseignée. Le super administrateur la saisit dans la page Société (menu « Réglages »), bloc « Exercice comptable ». Une entrée antérieure au premier exercice n’est pas supprimée non plus.',
  );
  assert.equal(
    TEXTE_VALIDATION_JURISTE,
    'Restent à faire valider par le juriste ou le délégué à la protection des données de la société : la durée des données sans lien comptable et celle des autres entrées du journal des paramètres et des droits ; la qualification des comptes rendus et des devis signés et du tracé de la signature ; la durée des comptes rendus non signés d’une intervention non facturée ; l’usage du gel en cas de litige (quand le poser et le lever, son unité, les données sans client qu’il ne couvre pas), l’accès aux données gelées, l’information de la personne avant la levée d’un gel posé à sa demande, le contenu du motif et la durée de la trace d’un gel ; la conservation, pendant la durée légale, du nom et de l’identifiant des salariés dans les entrées liées à la comptabilité ; les obligations de conservation propres aux métiers de la société ; le registre des traitements et l’information des salariés et des clients.',
  );
  assert.equal(MESSAGE_CONSERVATION_IMPOSSIBLE, 'Les durées de conservation n’ont pas pu être chargées. Rechargez la page pour réessayer.');
  // Sous-lot I-2b-1 : la rémunération commerciale et la prime mensuelle sont classées (dix ans) ; seule la fiche intervenant reste
  // à confirmer. Lecture écartée : la nature d'avant le lot.
  assert.ok(lignesConservation(INSTALLATION)[RANG.autresTypes].nature.endsWith('; classement de la fiche intervenant encore à confirmer'), 'N5');
  assert.ok(!lignesConservation(INSTALLATION)[RANG.autresTypes].nature.includes('rémunération'), 'N5 : rémunération classée');
});

// C-1 de l'audit des droits de la PR 958 (garde proposée par l'auditeur, reprise sur le texte corrigé) : l'introduction n'annonce
// pas une suppression qu'Iris ne fait pas encore. Depuis le lot C-a, une ligne reste « Pas encore appliquée » (signature d'un
// devis) : l'introduction renvoie à la colonne « Application » et dit que les
// données qu'Iris ne supprime pas encore sont conservées sans limite. Lectures écartées : « qu’il supprime à leur échéance », dit
// de toutes les données du tableau (texte d'avant l'audit) ; une introduction muette sur les lignes non appliquées ; un renvoi à
// une colonne qui n'existe pas dans le tableau.
test('l’introduction n’annonce aucune suppression pour les lignes « Pas encore appliquée » : elle renvoie à la colonne « Application » et dit les autres données conservées sans limite pour l’instant (C-1 de l’audit des droits)', () => {
  assert.doesNotMatch(INTRODUCTION_CONSERVATION, /qu’il supprime à leur échéance/);
  assert.doesNotMatch(INTRODUCTION_CONSERVATION, /qu'il supprime/);
  const colonne = COLONNES_CONSERVATION[COLONNES_CONSERVATION.length - 1];
  assert.equal(colonne, 'Application', 'témoin : dernière colonne du tableau');
  assert.ok(INTRODUCTION_CONSERVATION.includes(`La colonne « ${colonne} » dit lesquelles Iris supprime déjà chaque jour à leur échéance ; les autres sont conservées sans limite pour l’instant.`), INTRODUCTION_CONSERVATION);
  // Témoin : les lignes que l'introduction dit conservées sans limite existent bien dans le tableau, avec l'état qui le dit.
  const lignes = lignesConservation(INSTALLATION);
  assert.ok(lignes.some((l) => l.application === APPLICATION_A_VENIR));
  assert.ok(APPLICATION_A_VENIR.endsWith('conservées sans limite pour l’instant'));
  // Les données que l'introduction nomme en tête : entrées des journaux, comptes rendus d'intervention (signés ou non, lignes 1 et
  // 2, depuis le lot C-b) et signatures des devis (ligne 13, la seule « Pas encore appliquée »).
  assert.ok(INTRODUCTION_CONSERVATION.startsWith('Durées pendant lesquelles Iris conserve les entrées de ses journaux, les comptes rendus d’intervention et les signatures des devis.'));
});

// Aucun texte affiché ne cite un code interne du circuit : lot (« lot C », « lot B », « lot 3b »), PR ou issue numérotée,
// réserve de l'avis ou remarque d'audit (consigne de Claude Code du 19-12-2026 sur la PR 958, après la relecture de
// l'expert-comptable : le commentaire de NATURE_LEGALE cite le lot C, le texte affiché ne doit pas). Lectures écartées : « lot C »
// ou « lot B » laissé dans une cellule ; un renvoi « PR 958 », « issue 953 », « RT-958-1 », « R-C2 », « E10 », « N7 ».
test('aucun texte de l’onglet ne cite un lot, une PR, une issue, une réserve ni une remarque d’audit (« lot C », « RT-958-1 », « E10 »…)', () => {
  const fautes: string[] = [];
  for (const brut of [...tousLesTextes(), texteRegleDixAns(1), texteRegleDixAns(7)]) {
    const texte = sansReferencesBoi(brut); // lot K-2c : « BOI-CF-COM-10-10-30 » n'est pas une réserve « COM-10 »
    if (/\b[Ll]ots?\s+[A-Z0-9]/.test(texte)) fautes.push(`lot : ${texte}`);
    if (/\b(?:PR|issue|avis)\s+(?:n°\s*)?\d/i.test(texte)) fautes.push(`PR ou issue : ${texte}`);
    if (/\b[A-Z]{1,3}-\d|\b[A-Z]{1,2}-[A-Z]\d|\b(?:[ENRCT]|RT|RB|QN|QC|QK)\d+\b/.test(texte)) fautes.push(`réserve ou remarque : ${texte}`);
    if (/relecture|audit des droits|expert-comptable|Nelson|cadrage/i.test(texte)) fautes.push(`circuit : ${texte}`);
  }
  assert.deepEqual(fautes, []);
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
