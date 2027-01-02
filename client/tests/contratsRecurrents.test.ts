// Lot (k), sous-lot K-1a-3 : écran du registre des contrats récurrents, règles d'affichage du client (lib/contratsRecurrents.ts
// et fmtQuantite de lib/formats.ts). Cadrage K-1a-3 (« Libellés et formats », « Création », « Fiche », « Actions de la fiche »,
// « Reprise du catalogue pour une ligne », « Tests : unitaires du client ») et consigne des tests de K-1a-3, point 1.
//
// Décisions appliquées : « Valeurs non decidees : pas de valeurs par defaut » (réponse de Nelson du 28-11-2026, 16:33:36 UTC) :
// aucune saisie préremplie, ni par la création, ni par la reprise d'une fiche du catalogue (ni prix, ni base du prix, ni TVA, ni
// quantité) ; sans engagement, pas de reconduction (question 7, 16:47:13 UTC) ; prix saisi par mois ou par an, affiché tel quel,
// jamais converti ni multiplié (5 bis « A », 16:58:14 UTC) ; date de fin d'une ligne = dernier jour couvert, inclus, la veille
// du début retirant une ligne saisie par erreur, et main d'œuvre du catalogue refusée sur une ligne (confirmations de Nelson du
// 29-11-2026) ; un contrat de maintenance annulé avec son devis ne se détache pas (refus du serveur, lot K-1a-1).
//
// Correctif des montants (ordre de Nelson du 05-12-2026, « RÈGLE DES MONTANTS » : « Le prix de base d'une ligne est toujours
// mensuel. Le choix « par an » disparaît pour les abonnements. » ; « Les trois taux de remise sont des réglages de la société,
// vides par défaut (pas de valeur inventée). Ils préremplissent le contrat à sa création. » ; « Sur le contrat, le prix de la
// période reste modifiable à la main pour tomber sur un prix rond. La remise affichée est alors recalculée. » ; « L'écran montre
// toujours trois chiffres : le prix mensuel de base, le prix de la période, et l'équivalent par mois. »), cadrage v2, « Écrans »
// et « Tests » (unitaires du client : aperçu du prix de la période, resumeEntree) : la ligne en saisie porte `prixPeriodeHt`
// (null tant que le prix prérempli n'est pas touché) ; la création envoie toujours la clé `tauxRemise` ; les options portent la
// remise ; l'aperçu des trois chiffres (affichage seul, le serveur fait foi) suit le même calcul que le serveur
// (server/src/domaines/contratsRecurrents/remise.ts), éprouvé aux mêmes valeurs que contrats-recurrents-remises.test.mjs.
//
// Les libellés sont comparés aux listes du serveur relevées dans ses sources (server/src/domaines/contratsRecurrents/ et la
// migration du registre) : une valeur ajoutée d'un côté sans l'autre fait échouer le test. `test:unit` tourne avec
// TZ=Pacific/Gambier (UTC-9) : une date lue au fuseau du processus, et non telle qu'écrite, s'y voit (la veille).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { fmtEuro, fmtMontantDocument, fmtQuantite } from '../src/lib/formats.ts';
import type { FicheCatalogueDevis } from '../src/lib/catalogueDevis.ts';
import { MOTIF_PRIX_DEVIS, MOTIF_QUANTITE_DEVIS, MOTIF_TVA_DEVIS } from '../src/lib/catalogueDevis.ts';
import { MOTIF_TAUX_REMISE } from '../src/lib/saisiesDecimales.ts';
import {
  apercuPrixLigne, augmentationLisible, contratActif, contratRemisable, corpsCreation, corpsLigne, corpsModification, detachementPossible, fichesProposables, finDeLigne,
  horodatageEntree, jourDe, libelleEngagement, libellePeriodicite, libelleReconduction, libelleRemiseContrat, LIBELLES_ACTION, LIBELLES_NATURE,
  LIBELLES_INITIATIVE_RESILIATION, LIBELLES_NATURE_RESILIATION, lignesResiliation, resiliationNotee, LIBELLE_JUSQU_AU_TERME,
  LIBELLES_PERIODE_PRIX, LIBELLES_PERIODICITE, LIBELLES_STATUT, LIBELLES_STATUT_MAINTENANCE, LIBELLES_TERME, LIBELLES_TYPE, ligneDepuisFiche, ligneVide,
  natureDeFamille, optionsDe, optionsVides, periodeLisible, prixPeriodeAEnvoyer, prixPeriodePrerempli, prixUnitaireLisible, quantiteLisible,
  remiseLisible, resumeEntree, saisieDe, tauxRemiseSociete, tvaLisible,
  LIBELLE_AUGMENTATION, RAPPEL_CLAUSE_AUGMENTATION, TITRE_TAUX_AUGMENTATION, LIBELLES_ETAT_AUGMENTATION, phrasesAugmentation,
  AIDE_REGIME_ASSOCIATION, AIDE_REGIME_PARTICULIER, AVERTISSEMENT_RECONDUCTION_CONSOMMATEUR, LIBELLE_DUREE_RECONDUCTION, LIBELLE_PREAVIS, LIBELLE_REGIME, MOTIF_PREAVIS,
  TITRE_PREAVIS, libelleDureeReconduction, libellePreavis, libelleRegime, reconductionLongueConsommateur, regimePropose,
  AVERTISSEMENT_PREAVIS_NUL_CONSOMMATEUR, preavisNulConsommateur,
  type ContexteLigne, type ContratRecurrent, type EntreeJournalContrat, type LigneSaisie, type OptionsSaisies,
} from '../src/lib/contratsRecurrents.ts';
// Lot K-3b-3 : canal de la résiliation sur la fiche et dans l'historique.
import { intituleCanalResiliation, libelleCanalResiliation, LIBELLES_CANAL_RESILIATION } from '../src/lib/contratsRecurrents.ts';

const NBSP = ' '; // espace insécable d'Intl avant « € »
const NNBSP = ' '; // espace fine insécable d'Intl, séparateur des milliers en fr-FR

// --- Sources du serveur ---
const racineServeur = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server');
const source = (relatif: string) => readFileSync(path.join(racineServeur, relatif), 'utf8');
const METIER = source('src/domaines/contratsRecurrents/metier.ts');
const RESILIATION = source('src/domaines/contratsRecurrents/resiliation.ts');
const LIGNES = source('src/domaines/contratsRecurrents/lignes.ts');
// Lot K-6b : le type LOCATION est saisi par sa propre branche du serveur (location.ts, TYPE_LOCATION), hors de
// TYPES_CONTRAT_RECURRENT.
const LOCATION = source('src/domaines/contratsRecurrents/location.ts');
const MIGRATION = source('prisma/migrations/20261128120000_contrats_recurrents_registre/migration.sql');
const SCHEMA = source('prisma/schema.prisma');
// Valeurs d'une liste « export const NOM = [...] as const; » : chaînes entre apostrophes ou nombres.
const listeDuServeur = (texte: string, nom: string): (string | number)[] => {
  const trouvee = texte.match(new RegExp(`export const ${nom} = \\[([^\\]]*)\\] as const;`));
  assert.ok(trouvee, `${nom} relevée dans les sources du serveur`);
  return [...trouvee[1].matchAll(/'([^']+)'|(\d+)/g)].map((m) => (m[1] !== undefined ? m[1] : Number(m[2])));
};
const cles = (objet: object) => Object.keys(objet).sort();
const triees = (valeurs: (string | number)[]) => valeurs.map(String).sort();

// Lot K-4a (cadrage, « Modification » et « Journal ») : une neuvième action, MODIFICATION_TAUX_AUGMENTATION, « Modification de
// l’augmentation annuelle ». Lot K-4b (choix 8 de « Oui, les huit choix prudents », réponse de Nelson du 21-12-2026) : une
// dixième, AUGMENTATION_LIGNE, « Augmentation annuelle d’une ligne ». Lot K-3a-2a (réponses de Nelson du 22-12-2026, issue #995 :
// « Oui, motifs légaux compris », « Avant l'effet, accord noté ») : onzième et douzième, RESILIATION, « Résiliation notée », et
// ANNULATION_RESILIATION, « Annulation de la résiliation ». Lot K-3a-4 (réponse de Nelson du 23-12-2026, « Oui, correction
// motivée » ; N7 du contrôle du cadrage) : treizième, CORRECTION_RESILIATION, « Correction de la date d’effet de la résiliation ».
// Sous-lot I-4a (cadrage d'I-4, version 2, règle 3 : « journal CONTRAT_RECURRENT CHANGEMENT_COMMERCIAL ») : quatorzième,
// CHANGEMENT_COMMERCIAL, « Changement du commercial ».
// Lot K-6b (N-1 de l'issue #1051 : « LIBELLES_TYPE (client) et TYPES_CONTRAT_RECURRENT (serveur) ignorent LOCATION ; le test
// « exactement les valeurs du serveur » ne la voit pas ») : les types sont ceux de TYPES_CONTRAT_RECURRENT et TYPE_LOCATION, et
// LOCATION se lit « Location financée » (choix par défaut 2 de #1049, à confirmer). Lecture écartée : une location affichée au
// registre sans type (LIBELLES_TYPE.LOCATION absent).
test('libellés : exactement les valeurs du serveur, ni plus ni moins (types, location financée comprise, statuts, périodicités 1, 3, 6 et 12, termes, bases du prix, natures, quinze actions du journal, statuts du contrat de maintenance), chacune en français', () => {
  const typeLocation = LOCATION.match(/export const TYPE_LOCATION = '([A-Z_]+)';/);
  assert.ok(typeLocation, 'TYPE_LOCATION relevé dans les sources du serveur');
  const types = [...listeDuServeur(METIER, 'TYPES_CONTRAT_RECURRENT'), typeLocation[1]];
  const periodicites = listeDuServeur(METIER, 'PERIODICITES_FACTURATION_MOIS');
  const termes = listeDuServeur(METIER, 'TERMES_CONTRAT_RECURRENT');
  const periodesPrix = listeDuServeur(LIGNES, 'PERIODES_PRIX');
  const natures = listeDuServeur(LIGNES, 'NATURES_LIGNE');
  assert.deepEqual(periodicites, [1, 3, 6, 12], 'périodicités du serveur (témoin du relevé)');
  const statuts = MIGRATION.match(/"ContratRecurrent_statut_check" CHECK \("statut" IN \(([^)]*)\)\)/);
  assert.ok(statuts, 'contrainte des statuts relevée dans la migration');
  const actions = METIER.match(/export type ActionContratRecurrent = ([^;]+);/);
  assert.ok(actions, 'type ActionContratRecurrent relevé');
  const statutsMaintenance = SCHEMA.match(/model ContratMaintenance \{[\s\S]*?statut\s+String\s+@default\("ACTIF"\) \/\/ ([A-Z_ |]+)\n/);
  assert.ok(statutsMaintenance, 'statuts du contrat de maintenance relevés dans le schéma');

  assert.deepEqual(cles(LIBELLES_TYPE), triees(types));
  assert.deepEqual(cles(LIBELLES_STATUT), triees([...statuts[1].matchAll(/'([^']+)'/g)].map((m) => m[1])));
  assert.deepEqual(cles(LIBELLES_PERIODICITE), triees(periodicites));
  assert.deepEqual(cles(LIBELLES_TERME), triees(termes));
  assert.deepEqual(cles(LIBELLES_PERIODE_PRIX), triees(periodesPrix));
  assert.deepEqual(cles(LIBELLES_NATURE), triees(natures));
  assert.deepEqual(cles(LIBELLES_ACTION), triees([...actions[1].matchAll(/'([^']+)'/g)].map((m) => m[1])));
  // Sous-lot I-4b-2b : REMPLACEMENT (désignation du contrat remplacé, contratsRecurrents/remplacement.ts). Lot R-1168-1 (réponse de
  // Nelson du 02-01-2027, « Corriger le seul texte de la ligne » ; cadrage v2, #1146 c. 8295463027, point 4) : CORRECTION_TEXTE_LIGNE.
  assert.equal(Object.keys(LIBELLES_ACTION).length, 16, 'seize actions du journal du contrat');
  assert.deepEqual(cles(LIBELLES_STATUT_MAINTENANCE), triees(statutsMaintenance[1].split('|').map((s) => s.trim())));

  // Textes exacts (cadrage, « Libellés et formats » ; type MAINTENANCE : « Maintenance », retenu au contrôle de mode 1).
  assert.deepEqual(LIBELLES_TYPE, { ABONNEMENT: 'Abonnement', MAINTENANCE: 'Maintenance', LOCATION: 'Location financée' });
  assert.deepEqual(LIBELLES_STATUT, { ACTIF: 'Actif', TERMINE: 'Terminé', ANNULE: 'Annulé' });
  assert.deepEqual(LIBELLES_PERIODICITE, { 1: 'Mensuelle', 3: 'Trimestrielle', 6: 'Semestrielle', 12: 'Annuelle' });
  assert.deepEqual(LIBELLES_TERME, { A_ECHOIR: 'À échoir', ECHU: 'Échu' });
  assert.deepEqual(LIBELLES_PERIODE_PRIX, { MOIS: 'par mois', AN: 'par an' });
  assert.deepEqual(LIBELLES_NATURE, { PRESTATION: 'Prestation', ARTICLE: 'Article' });
  assert.deepEqual(LIBELLES_ACTION, {
    CREATION: 'Création', MODIFICATION: 'Modification', CLOTURE: 'Clôture', ANNULATION: 'Annulation',
    RATTACHEMENT_MAINTENANCE: 'Rattachement d’un contrat de maintenance', DETACHEMENT_MAINTENANCE: 'Détachement du contrat de maintenance',
    AJOUT_LIGNE: 'Ajout d’une ligne', CLOTURE_LIGNE: 'Clôture d’une ligne', MODIFICATION_TAUX_AUGMENTATION: 'Modification de l’augmentation annuelle',
    AUGMENTATION_LIGNE: 'Augmentation annuelle d’une ligne', RESILIATION: 'Résiliation notée', ANNULATION_RESILIATION: 'Annulation de la résiliation',
    CORRECTION_RESILIATION: 'Correction de la date d’effet de la résiliation', CHANGEMENT_COMMERCIAL: 'Changement du commercial',
    REMPLACEMENT: 'Désignation du contrat remplacé', CORRECTION_TEXTE_LIGNE: 'Correction du texte d’une ligne',
  });
  // Statuts du contrat de maintenance rattaché : « Annulé avec son devis », seule voie d'annulation d'un contrat de maintenance.
  assert.deepEqual(LIBELLES_STATUT_MAINTENANCE, { BROUILLON: 'Brouillon', ACTIF: 'Actif', SUSPENDU: 'Suspendu', TERMINE: 'Terminé', ANNULE: 'Annulé avec son devis' });
  // Aucun code technique affiché : ni majuscule soulignée, ni code brut.
  for (const libelles of [LIBELLES_TYPE, LIBELLES_STATUT, LIBELLES_PERIODICITE, LIBELLES_TERME, LIBELLES_PERIODE_PRIX, LIBELLES_NATURE, LIBELLES_ACTION, LIBELLES_STATUT_MAINTENANCE]) {
    for (const [code, libelle] of Object.entries(libelles)) assert.ok(!/_|^[A-Z]{3,}$/.test(libelle) && libelle !== code, `${code} : « ${libelle} »`);
  }
  // Mêmes mots que les refus du serveur, qui nomment les choix possibles.
  const minuscule = (texte: string) => texte.toLocaleLowerCase('fr-FR');
  // Lot K-6a (côté serveur) : le refus du type nomme aussi la location financée, saisie par sa propre branche du serveur (hors
  // de TYPES_CONTRAT_RECURRENT). Lot K-6b : son libellé à l'écran est le mot du refus.
  assert.ok(METIER.includes(`« ${LIBELLES_TYPE.ABONNEMENT} », « ${LIBELLES_TYPE.MAINTENANCE} » ou « ${LIBELLES_TYPE.LOCATION} »`), 'refus du type');
  assert.ok(METIER.includes(`${[1, 3, 6].map((m) => minuscule(LIBELLES_PERIODICITE[m])).join(', ')} ou ${minuscule(LIBELLES_PERIODICITE[12])}`), 'refus de la périodicité');
  assert.ok(METIER.includes(`${minuscule(LIBELLES_TERME.A_ECHOIR)} ou ${minuscule(LIBELLES_TERME.ECHU)}`), 'refus du terme');
  assert.ok(LIGNES.includes(`${LIBELLES_PERIODE_PRIX.MOIS} ou ${LIBELLES_PERIODE_PRIX.AN}`), 'refus de la base du prix');
  assert.ok(LIGNES.includes(`${minuscule(LIBELLES_NATURE.PRESTATION)} ou ${minuscule(LIBELLES_NATURE.ARTICLE)}`), 'refus de la nature');
  // Périodicité affichée dans la liste : la valeur en mois, lue par son libellé.
  for (const mois of [1, 3, 6, 12]) assert.equal(libellePeriodicite(mois), LIBELLES_PERIODICITE[mois]);
});

// Montant affiché tel que saisi, au centime, en devise (famille fmtEuroCentime), suivi de sa base. Chaque attendu écarte :
//  - « 1 234,56 € par an » (1234,56, AN) : un prix multiplié par la quantité (3 703,68 € pour 3), converti au mois
//    (102,88 €), arrondi à l'euro (fmtEuro : « 1 235 € »), écrit à la forme des documents (fmtMontantDocument, espace ordinaire
//    avant « € ») ou au point décimal (« 1234.56 ») ;
//  - « 45,50 € par mois » : un prix écrit sans ses centimes (« 45,5 € ») ;
//  - « 0,00 € par mois » : un prix nul effacé ou écrit « 0 € » ;
//  - « 1 000 000,00 € par an » : un séparateur des milliers absent ou ordinaire.
test('prix unitaire HT : « 1 234,56 € par an », au centime, espaces insécables d’Intl, jamais multiplié par la quantité ni converti ; base « par mois » ou « par an »', () => {
  assert.equal(prixUnitaireLisible({ prixUnitaireHt: 1234.56, periodePrix: 'AN' }), `1${NNBSP}234,56${NBSP}€ par an`);
  assert.equal(prixUnitaireLisible({ prixUnitaireHt: 45.5, periodePrix: 'MOIS' }), `45,50${NBSP}€ par mois`);
  assert.equal(prixUnitaireLisible({ prixUnitaireHt: 0, periodePrix: 'MOIS' }), `0,00${NBSP}€ par mois`);
  assert.equal(prixUnitaireLisible({ prixUnitaireHt: 1000000, periodePrix: 'AN' }), `1${NNBSP}000${NNBSP}000,00${NBSP}€ par an`);
  // Lectures écartées, nommées.
  const affiche = prixUnitaireLisible({ prixUnitaireHt: 1234.56, periodePrix: 'AN' });
  assert.notEqual(affiche, `${fmtEuro(1234.56)} par an`, 'pas à l’euro près');
  assert.notEqual(affiche, `${fmtMontantDocument(1234.56)} par an`, 'pas la forme des documents');
  // La quantité n'entre pas dans le prix affiché : la même ligne à 3 unités affiche le même prix unitaire.
  const ligne = { prixUnitaireHt: 1234.56, periodePrix: 'AN' as const, quantite: 3 };
  assert.equal(prixUnitaireLisible(ligne), affiche);
});

// Taux de TVA (fmtPourcentage, deux décimales au plus, espace ordinaire avant « % ») : les quatre taux français admis par le
// serveur. « 5,5 % » écarte un taux arrondi à l'unité (« 6 % ») et écrit au point (« 5.5 % »). Une lecture à une décimale au
// plus donnerait les mêmes textes pour les quatre taux admis : elle n'est pas départagée ici (aucun taux admis n'a deux décimales).
test('taux de TVA : « 0 % », « 5,5 % », « 10 % », « 20 % »', () => {
  assert.deepEqual([0, 5.5, 10, 20].map(tvaLisible), ['0 %', '5,5 %', '10 %', '20 %']);
});

// Quantité au millième (fmtQuantite) : « 2,125 » écarte deux décimales au plus (« 2,13 ») et le point décimal ; « 1 000 » le
// séparateur absent ; « 1,5 » un zéro inutile (« 1,500 »).
test('quantité : au format français, trois décimales au plus, sans zéro inutile, suivie de l’unité si elle existe', () => {
  assert.equal(fmtQuantite(2.125), '2,125');
  assert.equal(fmtQuantite(1000), `1${NNBSP}000`);
  assert.equal(fmtQuantite(1.5), '1,5');
  assert.equal(fmtQuantite(0.001), '0,001');
  assert.equal(quantiteLisible({ quantite: 2.125, unite: 'm' }), '2,125 m');
  assert.equal(quantiteLisible({ quantite: 1.5, unite: null }), '1,5');
  assert.equal(quantiteLisible({ quantite: 12, unite: '' }), '12');
});

test('dates seules en JJ-MM-AAAA, telles qu’écrites par l’API (jamais la veille au fuseau du processus) ; vides si absentes ; saisie de modification en JJ-MM-AAAA', () => {
  assert.equal(jourDe('2026-12-01T00:00:00.000Z'), '01-12-2026');
  assert.equal(jourDe('2027-03-31T00:00:00.000Z'), '31-03-2027');
  assert.equal(jourDe(null), '');
  assert.equal(jourDe(undefined), '');
  assert.equal(saisieDe('2026-12-20T00:00:00.000Z'), '20-12-2026');
  assert.equal(saisieDe(null), '');
});

test('engagement et reconduction : « Sans engagement » ou « 24 mois » ; la reconduction n’existe qu’avec un engagement (« — » sinon), « Oui » ou « Non »', () => {
  assert.equal(libelleEngagement({ dureeEngagementMois: null }), 'Sans engagement');
  assert.equal(libelleEngagement({ dureeEngagementMois: 24 }), '24 mois');
  assert.equal(libelleReconduction({ dureeEngagementMois: null, reconductionTacite: null }), '—');
  // Même un drapeau incohérent n'est pas affiché sans engagement.
  assert.equal(libelleReconduction({ dureeEngagementMois: null, reconductionTacite: true }), '—');
  assert.equal(libelleReconduction({ dureeEngagementMois: 24, reconductionTacite: true }), 'Oui');
  assert.equal(libelleReconduction({ dureeEngagementMois: 12, reconductionTacite: false }), 'Non');
});

// Date de fin = dernier jour couvert, inclus (confirmé par Nelson le 29-11-2026). Écarte : une fin le jour du début lue comme
// une ligne retirée (elle couvre ce jour) ; une fin à la veille du début lue comme « Jusqu’au … » ; une date lue au fuseau
// du processus (la veille, à UTC-9) ; une date ISO affichée.
test('fin d’une ligne : « En cours », « Jusqu’au JJ-MM-AAAA inclus », « Retirée (aucun jour couvert) » pour une fin à la veille du début ; une fin le jour du début couvre ce jour', () => {
  assert.equal(finDeLigne({ dateDebut: '2027-02-01T00:00:00.000Z', dateFin: null }), 'En cours');
  assert.equal(finDeLigne({ dateDebut: '2027-02-01T00:00:00.000Z', dateFin: '2027-03-31T00:00:00.000Z' }), 'Jusqu’au 31-03-2027 inclus');
  assert.equal(finDeLigne({ dateDebut: '2027-02-01T00:00:00.000Z', dateFin: '2027-02-01T00:00:00.000Z' }), 'Jusqu’au 01-02-2027 inclus');
  assert.equal(finDeLigne({ dateDebut: '2027-02-01T00:00:00.000Z', dateFin: '2027-01-31T00:00:00.000Z' }), 'Retirée (aucun jour couvert)');
  assert.equal(finDeLigne({ dateDebut: '2027-01-01T00:00:00.000Z', dateFin: '2026-12-31T00:00:00.000Z' }), 'Retirée (aucun jour couvert)', 'veille au changement d’année');
});

// Lot K-1a-4 (#716, N5 de l'audit des montants de #715 ; choix d'affichage par défaut, à confirmer) : une ligne sans date de fin
// n'est « En cours » que si elle a commencé (jour civil de l'entreprise rendu par le serveur, `aujourdhui` de l'échéancier) et
// si le contrat n'est pas annulé (un contrat annulé n'est pas facturé). Écarte : « En cours » pour une ligne qui commence demain
// ou pour une ligne d'un contrat annulé ; « À venir » le jour même de son début ; un jour lu au fuseau du processus (UTC-9 : la
// veille) ; « À venir » ou « Sans suite » à la place d'une date de fin saisie (la ligne close garde « Jusqu’au … » ou
// « Retirée ») ; un changement d'affichage sans le contexte (« En cours », comme avant le lot).
test('fin d’une ligne sans date de fin selon le contexte : « À venir » avant son premier jour, « En cours » dès ce jour, « Sans suite (contrat annulé) » sur un contrat annulé ; une date de fin saisie s’affiche toujours', () => {
  const sansFin = (dateDebut: string) => ({ dateDebut, dateFin: null });
  assert.equal(finDeLigne(sansFin('2027-02-01T00:00:00.000Z'), { aujourdhui: '2027-01-31' }), 'À venir');
  assert.equal(finDeLigne(sansFin('2027-02-01T00:00:00.000Z'), { aujourdhui: '2027-02-01' }), 'En cours', 'commence aujourd’hui');
  assert.equal(finDeLigne(sansFin('2027-02-01T00:00:00.000Z'), { aujourdhui: '2027-03-15' }), 'En cours');
  assert.equal(finDeLigne(sansFin('2028-01-01T00:00:00.000Z'), { aujourdhui: '2027-12-31' }), 'À venir', 'veille au changement d’année');
  assert.equal(finDeLigne(sansFin('2027-02-01T00:00:00.000Z')), 'En cours', 'sans contexte : comme avant le lot');
  assert.equal(finDeLigne(sansFin('2027-02-01T00:00:00.000Z'), {}), 'En cours');
  for (const aujourdhui of [undefined, '2027-01-31', '2027-03-15']) {
    assert.equal(finDeLigne(sansFin('2027-02-01T00:00:00.000Z'), { aujourdhui, contratAnnule: true }), 'Sans suite (contrat annulé)', `contrat annulé, jour ${aujourdhui}`);
  }
  assert.equal(finDeLigne(sansFin('2027-02-01T00:00:00.000Z'), { aujourdhui: '2027-03-15', contratAnnule: false }), 'En cours');
  // Date de fin saisie : affichée telle quelle, contrat annulé ou ligne qui n'a pas commencé compris.
  assert.equal(finDeLigne({ dateDebut: '2027-02-01T00:00:00.000Z', dateFin: '2027-03-31T00:00:00.000Z' }, { aujourdhui: '2027-01-15', contratAnnule: true }), 'Jusqu’au 31-03-2027 inclus');
  assert.equal(finDeLigne({ dateDebut: '2027-02-01T00:00:00.000Z', dateFin: '2027-01-31T00:00:00.000Z' }, { aujourdhui: '2027-01-15', contratAnnule: true }), 'Retirée (aucun jour couvert)');
});

// Période d'un échéancier (lot K-1a-4 ; dates seules rendues par le serveur, AAAA-MM-JJ). Écarte : une date ISO affichée ; une
// date lue au fuseau du processus (UTC-9 : la veille) ; « du 01-03-2028 au 01-03-2028 » pour un seul jour ; un ordre inversé.
test('période d’un échéancier : « du JJ-MM-AAAA au JJ-MM-AAAA », ou « le JJ-MM-AAAA » sur un seul jour', () => {
  assert.equal(periodeLisible('2027-03-15', '2027-03-31'), 'du 15-03-2027 au 31-03-2027');
  assert.equal(periodeLisible('2027-12-01', '2028-01-31'), 'du 01-12-2027 au 31-01-2028');
  assert.equal(periodeLisible('2028-03-01', '2028-03-01'), 'le 01-03-2028');
  assert.equal(periodeLisible('2028-02-29', '2028-02-29'), 'le 29-02-2028');
  assert.equal(periodeLisible('2027-01-01T00:00:00.000Z', '2027-03-31T00:00:00.000Z'), 'du 01-01-2027 au 31-03-2027', 'date-heure de l’API lue au jour écrit');
});

// Actions de la fiche (cadrage, « Actions de la fiche » : contrat actif seulement) et détachement : le serveur refuse le
// détachement d'un contrat de maintenance annulé avec son devis, et tout détachement d'un contrat récurrent terminal ; il admet
// celui d'un contrat de maintenance suspendu ou terminé.
test('actions selon le statut : seulement sur un contrat actif ; détachement proposé pour un contrat de maintenance actif, suspendu ou terminé, jamais annulé avec son devis, ni sur un contrat terminé ou annulé, ni sans contrat de maintenance', () => {
  assert.equal(contratActif({ statut: 'ACTIF' }), true);
  assert.equal(contratActif({ statut: 'TERMINE' }), false);
  assert.equal(contratActif({ statut: 'ANNULE' }), false);
  const maintenance = (statut: string) => ({ id: 'cm', titre: 'Visites annuelles', statut });
  for (const [statut, statutMaintenance, attendu] of [
    ['ACTIF', 'ACTIF', true], ['ACTIF', 'SUSPENDU', true], ['ACTIF', 'TERMINE', true], ['ACTIF', 'ANNULE', false],
    ['TERMINE', 'TERMINE', false], ['ANNULE', 'TERMINE', false], ['ANNULE', 'ANNULE', false], ['TERMINE', 'ACTIF', false],
  ] as const) {
    assert.equal(detachementPossible({ statut, contratMaintenance: maintenance(statutMaintenance) }), attendu, `${statut}, contrat de maintenance ${statutMaintenance}`);
  }
  for (const statut of ['ACTIF', 'TERMINE', 'ANNULE'] as const) assert.equal(detachementPossible({ statut, contratMaintenance: null }), false, `${statut}, sans contrat de maintenance`);
});

const fiche = (extra: Partial<FicheCatalogueDevis> = {}): FicheCatalogueDevis => ({
  famille: 'prestations', id: 'fiche-1', reference: 'PRE-001', nom: 'Télésurveillance', unite: 'mois', nature: 'MAIN_OEUVRE',
  prixVenteHt: 1234.5, tauxTva: 5.5, prixAchatHt: 600, ...extra,
});

test('reprise du catalogue : une prestation donne une prestation, un article ou un équipement un article ; une main d’œuvre n’est pas proposée, les autres fiches le sont, dans leur ordre', () => {
  assert.equal(natureDeFamille('prestations'), 'PRESTATION');
  assert.equal(natureDeFamille('articles'), 'ARTICLE');
  assert.equal(natureDeFamille('equipements'), 'ARTICLE');
  const fiches = [
    fiche({ id: 'a', famille: 'articles', nature: 'FOURNITURE' }),
    fiche({ id: 'mo', estMainOeuvre: true, prixHeureSousContratHt: 40, prixJourHorsContratHt: 320, prixJourSousContratHt: 280 }),
    fiche({ id: 'p' }),
    fiche({ id: 'e', famille: 'equipements', nature: 'FOURNITURE' }),
  ];
  assert.deepEqual(fichesProposables(fiches).map((f) => f.id), ['a', 'p', 'e']);
  assert.deepEqual(fichesProposables([]), []);
});

// « Pas de valeurs par defaut » (16:33:36 UTC) et cadrage, « Reprise du catalogue » : la reprise préremplit la désignation,
// l'unité, la nature et la trace du catalogue ; ni le prix de vente de la fiche (ce n'est pas un prix d'abonnement), ni la
// base du prix, ni son taux de TVA, ni une quantité. Écarte : un prix « 1234,5 » ou « 1 234,50 » repris ; un taux « 5,5 »
// repris ; une quantité « 1 » posée ; un prix d'achat recopié ; une saisie déjà faite écrasée par la fiche.
test('ligne vide : chaque champ vide ; reprise d’une fiche : désignation, unité, nature et trace du catalogue seulement, ni prix, ni base du prix, ni TVA, ni quantité, et les saisies déjà faites restent', () => {
  const vide = ligneVide();
  // Correctif du 05-12-2026 : prix de la période null (non touché : la ligne suivra la remise du contrat).
  assert.deepEqual(vide, { designation: '', nature: '', quantite: '', prixUnitaireHt: '', periodePrix: '', prixPeriodeHt: null, tauxTva: '', unite: '', dateDebut: '', catalogue: null });
  assert.notEqual(ligneVide(), ligneVide(), 'une ligne neuve à chaque appel');
  const reprise = ligneDepuisFiche(vide, fiche());
  assert.deepEqual(reprise, {
    designation: 'Télésurveillance', nature: 'PRESTATION', quantite: '', prixUnitaireHt: '', periodePrix: '', prixPeriodeHt: null, tauxTva: '', unite: 'mois', dateDebut: '',
    catalogue: { famille: 'prestations', id: 'fiche-1', reference: 'PRE-001' },
  });
  assert.equal(JSON.stringify(reprise).includes('1234'), false, 'aucun prix de la fiche');
  assert.equal(JSON.stringify(reprise).includes('600'), false, 'aucun prix d’achat');
  // Saisies déjà faites : gardées telles quelles ; la désignation, l'unité et la nature suivent la fiche choisie.
  const saisie: LigneSaisie = { designation: 'Libre', nature: 'ARTICLE', quantite: '2', prixUnitaireHt: '45,50', periodePrix: 'MOIS', prixPeriodeHt: '130', tauxTva: '20', unite: 'u', dateDebut: '01-02-2027', catalogue: null };
  assert.deepEqual(ligneDepuisFiche(saisie, fiche({ famille: 'equipements', id: 'eq-9', reference: 'EQ-9', nom: 'Caméra', unite: null, nature: 'FOURNITURE' })), {
    designation: 'Caméra', nature: 'ARTICLE', quantite: '2', prixUnitaireHt: '45,50', periodePrix: 'MOIS', prixPeriodeHt: '130', tauxTva: '20', unite: '', dateDebut: '01-02-2027',
    catalogue: { famille: 'equipements', id: 'eq-9', reference: 'EQ-9' },
  });
});

// Corps d'une ligne : les saisies telles que tapées (le serveur lit la virgule), sans référence (recopiée par le serveur).
test('corps d’une ligne : saisies telles que tapées, unité seulement si écrite, trace du catalogue sans la référence', () => {
  const libre: LigneSaisie = { designation: 'Supervision', nature: 'ARTICLE', quantite: '2,5', prixUnitaireHt: '1234,56', periodePrix: 'AN', prixPeriodeHt: null, tauxTva: '5,5', unite: '  ', dateDebut: '01-02-2027', catalogue: null };
  assert.deepEqual(corpsLigne(libre), { designation: 'Supervision', nature: 'ARTICLE', quantite: '2,5', prixUnitaireHt: '1234,56', periodePrix: 'AN', tauxTva: '5,5', dateDebut: '01-02-2027' });
  const copiee: LigneSaisie = { ...libre, nature: 'PRESTATION', unite: 'mois', catalogue: { famille: 'prestations', id: 'fiche-1', reference: 'PRE-001' } };
  assert.deepEqual(corpsLigne(copiee), {
    designation: 'Supervision', nature: 'PRESTATION', quantite: '2,5', prixUnitaireHt: '1234,56', periodePrix: 'AN', tauxTva: '5,5', dateDebut: '01-02-2027',
    unite: 'mois', catalogueFamille: 'prestations', catalogueId: 'fiche-1',
  });
  assert.equal('reference' in corpsLigne(copiee), false);
});

// Lot K-3a-1 : préavis, durée de chaque reconduction et régime du client, vides tant qu'ils ne sont pas saisis.
const options = (extra: Partial<OptionsSaisies> = {}): OptionsSaisies => ({
  libelle: 'Télésurveillance du siège', dateSignature: '', periodiciteFacturationMois: '3', terme: 'A_ECHOIR', engagement: 'SANS', dureeEngagementMois: '', reconductionTacite: '',
  tauxRemise: '', preavisMois: '', dureeReconductionMois: '', regimeConsommateur: '', locationMateriel: false, ...extra,
});
const entete = { clientId: 'client-1', type: 'ABONNEMENT' as const, dateDebut: '15-01-2027' };

// Cadrage, « Création » : aucune valeur présélectionnée ; la durée d'engagement est toujours écrite (null sans engagement,
// exigence du serveur) ; la reconduction n'est envoyée qu'avec un engagement. Écarte : une reconduction « non » envoyée sans
// engagement (le serveur la refuse) ; une durée d'engagement omise sans engagement (le serveur la refuse) ; une valeur
// posée à la place d'un choix non fait ; une date de signature vide envoyée.
test('création : sans engagement, dureeEngagementMois null sans reconduction ; avec engagement, la durée et la reconduction choisies ; un choix non fait n’est pas comblé ; lignes envoyées telles que saisies', () => {
  // Correctif du 05-12-2026 : remise vide dans les options ; la clé tauxRemise est toujours envoyée (null : sans remise).
  // Lot K-3a-1 : trois options vides de plus ; le préavis part toujours, tel que tapé (vide : le serveur dit qu'il manque).
  // Lot K-6c : la case de la location de matériel en propre, décochée (le serveur lit l'absence comme « non »).
  assert.deepEqual(optionsVides(), {
    libelle: '', dateSignature: '', periodiciteFacturationMois: '', terme: '', engagement: '', dureeEngagementMois: '', reconductionTacite: '', tauxRemise: '',
    preavisMois: '', dureeReconductionMois: '', regimeConsommateur: '', locationMateriel: false,
  });
  assert.deepEqual(corpsCreation(entete, options(), []), {
    clientId: 'client-1', type: 'ABONNEMENT', libelle: 'Télésurveillance du siège', dateDebut: '15-01-2027', periodiciteFacturationMois: '3', terme: 'A_ECHOIR', tauxRemise: null, dureeEngagementMois: null,
    preavisMois: '',
  });
  // Sans engagement, une reconduction restée dans la saisie (après un aller-retour) n'est pas envoyée.
  assert.equal('reconductionTacite' in corpsCreation(entete, options({ reconductionTacite: 'NON', dureeEngagementMois: '24' }), []), false);
  assert.equal(corpsCreation(entete, options({ reconductionTacite: 'NON', dureeEngagementMois: '24' }), []).dureeEngagementMois, null);
  // Lot K-3a-1 : avec une reconduction tacite, la durée de chaque reconduction part, telle que tapée (vide ici).
  assert.deepEqual(corpsCreation(entete, options({ engagement: 'AVEC', dureeEngagementMois: '24', reconductionTacite: 'OUI', dateSignature: '20-12-2026' }), []), {
    clientId: 'client-1', type: 'ABONNEMENT', libelle: 'Télésurveillance du siège', dateDebut: '15-01-2027', periodiciteFacturationMois: '3', terme: 'A_ECHOIR',
    tauxRemise: null, dateSignature: '20-12-2026', dureeEngagementMois: '24', reconductionTacite: true, dureeReconductionMois: '', preavisMois: '',
  });
  assert.equal(corpsCreation(entete, options({ engagement: 'AVEC', dureeEngagementMois: '12', reconductionTacite: 'NON' }), []).reconductionTacite, false);
  // Choix non faits : rien n'est comblé, le serveur dit ce qui manque.
  const sansChoix = corpsCreation({ clientId: '', type: '', dateDebut: '' }, optionsVides(), []);
  assert.deepEqual(sansChoix, { clientId: '', type: '', libelle: '', dateDebut: '', periodiciteFacturationMois: '', terme: '', tauxRemise: null, preavisMois: '' });
  assert.equal('reconductionTacite' in corpsCreation(entete, options({ engagement: 'AVEC', dureeEngagementMois: '24' }), []), false, 'reconduction non choisie : non envoyée');
  // Lignes : chacune par corpsLigne, dans l'ordre de saisie.
  // Correctif du 05-12-2026 : sur un abonnement, chaque ligne part « par mois » (le choix « par an » disparaît, une base restée
  // « par an » dans la saisie n'est pas envoyée) ; le prix de la période n'est envoyé que s'il a été changé.
  const lignes: LigneSaisie[] = [
    { designation: 'Télésurveillance', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '49,90', periodePrix: 'MOIS', prixPeriodeHt: null, tauxTva: '20', unite: 'mois', dateDebut: '15-01-2027', catalogue: { famille: 'prestations', id: 'fiche-1', reference: 'PRE-001' } },
    { designation: 'Supervision', nature: 'ARTICLE', quantite: '2,5', prixUnitaireHt: '1234,56', periodePrix: 'AN', prixPeriodeHt: null, tauxTva: '5,5', unite: '', dateDebut: '01-02-2027', catalogue: null },
  ];
  assert.deepEqual(corpsCreation(entete, options(), lignes).lignes, [
    { designation: 'Télésurveillance', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '49,90', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '15-01-2027', unite: 'mois', catalogueFamille: 'prestations', catalogueId: 'fiche-1' },
    { designation: 'Supervision', nature: 'ARTICLE', quantite: '2,5', prixUnitaireHt: '1234,56', periodePrix: 'MOIS', tauxTva: '5,5', dateDebut: '01-02-2027' },
  ]);
  // Contrat de maintenance : la base choisie part telle quelle, sans prix de période (contrat non remisable).
  const maintenance = { ...entete, type: 'MAINTENANCE' as const };
  assert.deepEqual(corpsCreation(maintenance, options({ tauxRemise: '5' }), [{ ...lignes[1], prixPeriodeHt: '3000' }]).lignes, [
    { designation: 'Supervision', nature: 'ARTICLE', quantite: '2,5', prixUnitaireHt: '1234,56', periodePrix: 'AN', tauxTva: '5,5', dateDebut: '01-02-2027' },
  ]);
  assert.equal(corpsCreation(maintenance, options({ tauxRemise: '5' }), []).tauxRemise, null, 'maintenance : aucune remise envoyée');
  assert.equal('lignes' in corpsCreation(entete, options(), []), false);
});

const contrat = (extra: Partial<ContratRecurrent> = {}): ContratRecurrent => ({
  id: 'cr-1', clientId: 'client-1', client: { id: 'client-1', raisonSociale: 'Client' }, type: 'ABONNEMENT', statut: 'ACTIF', libelle: 'Télésurveillance du siège',
  dateSignature: '2026-12-20T00:00:00.000Z', dateDebut: '2027-01-15T00:00:00.000Z', periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 24,
  reconductionTacite: true, tauxRemise: null, contratMaintenance: null, updatedAt: '2026-11-29T08:00:00.000Z', ...extra,
});

// Modification (réponse « 12. A » du 28-11-2026 : options modifiables avec un motif) : seuls les champs changés partent ; le
// serveur répond 409 « inchangé » à un corps sans effet et revérifie toute durée envoyée contre les bornes en vigueur.
// Écarte : un corps complet (une durée inchangée serait revérifiée et pourrait être refusée après un changement de bornes) ;
// un passage sans engagement qui garderait la reconduction ; un passage avec engagement sans la reconduction choisie ; une
// date de signature effacée envoyée vide au lieu de null.
test('modification : rien si rien ne change ; seuls les champs changés ; avec → sans engagement (null, sans reconduction), sans → avec (durée et reconduction) ; date de signature effacée envoyée null', () => {
  const avant = optionsDe(contrat());
  // Correctif du 05-12-2026 : la remise du contrat fait partie des options (vide : sans remise). Lot K-3a-1 : un contrat créé avant
  // le lot (options du cycle de vie absentes) donne trois saisies vides. Lot K-6c : un contrat sans la clé locationMateriel
  // donne la case décochée.
  assert.deepEqual(avant, {
    libelle: 'Télésurveillance du siège', dateSignature: '20-12-2026', periodiciteFacturationMois: '3', terme: 'A_ECHOIR', engagement: 'AVEC', dureeEngagementMois: '24', reconductionTacite: 'OUI', tauxRemise: '',
    preavisMois: '', dureeReconductionMois: '', regimeConsommateur: '', locationMateriel: false,
  });
  assert.deepEqual(optionsDe(contrat({ dureeEngagementMois: null, reconductionTacite: null, dateSignature: null })), {
    libelle: 'Télésurveillance du siège', dateSignature: '', periodiciteFacturationMois: '3', terme: 'A_ECHOIR', engagement: 'SANS', dureeEngagementMois: '', reconductionTacite: '', tauxRemise: '',
    preavisMois: '', dureeReconductionMois: '', regimeConsommateur: '', locationMateriel: false,
  });
  assert.deepEqual(corpsModification(avant, { ...avant }), {});
  assert.deepEqual(corpsModification(avant, { ...avant, libelle: 'Télésurveillance et astreinte' }), { libelle: 'Télésurveillance et astreinte' });
  assert.deepEqual(corpsModification(avant, { ...avant, periodiciteFacturationMois: '12', terme: 'ECHU' }), { periodiciteFacturationMois: '12', terme: 'ECHU' });
  assert.deepEqual(corpsModification(avant, { ...avant, dateSignature: '' }), { dateSignature: null });
  assert.deepEqual(corpsModification(avant, { ...avant, dateSignature: '21-12-2026' }), { dateSignature: '21-12-2026' });
  assert.deepEqual(corpsModification(avant, { ...avant, dureeEngagementMois: '36' }), { dureeEngagementMois: '36' });
  assert.deepEqual(corpsModification(avant, { ...avant, reconductionTacite: 'NON' }), { reconductionTacite: false });
  // Avec → sans engagement : la durée part à null, la reconduction ne part pas (le serveur la retire avec l'engagement).
  assert.deepEqual(corpsModification(avant, { ...avant, engagement: 'SANS' }), { dureeEngagementMois: null });
  // Sans → avec engagement : la durée et la reconduction choisies partent ensemble.
  const sans = optionsDe(contrat({ dureeEngagementMois: null, reconductionTacite: null }));
  assert.deepEqual(corpsModification(sans, { ...sans }), {});
  assert.deepEqual(corpsModification(sans, { ...sans, engagement: 'AVEC', dureeEngagementMois: '24', reconductionTacite: 'NON' }), { dureeEngagementMois: '24', reconductionTacite: false });
  // Lot K-3a-1 : la reconduction qui devient tacite emporte la durée de chaque reconduction (exigée par le serveur).
  assert.deepEqual(corpsModification(sans, { ...sans, engagement: 'AVEC', dureeEngagementMois: '24', reconductionTacite: 'OUI', dureeReconductionMois: '12' }), { dureeEngagementMois: '24', reconductionTacite: true, dureeReconductionMois: '12' });
  // Reconduction non choisie : seule la durée part, le serveur dit que la reconduction manque.
  assert.deepEqual(corpsModification(sans, { ...sans, engagement: 'AVEC', dureeEngagementMois: '24' }), { dureeEngagementMois: '24' });
});

// --- Remise pour paiement d'avance et prix de la période (correctif des montants du 05-12-2026) ---

// Cadrage v2, règles 1, 5 et 6, et « Écrans » (formulaire du contrat). Écarte : une remise envoyée sur un contrat non remisable
// (mensuel, échu, maintenance : le serveur la refuserait, 400) ; une remise omise quand la périodicité ou le terme d'un
// abonnement changent (le serveur l'exige s'il reste remisable, 400) ; une remise envoyée sur un contrat de maintenance dont la
// périodicité change ; une remise vide envoyée « » au lieu de null ; le taux de la société lu pour une autre périodicité.
test('remise du contrat : remisable seulement pour un abonnement à échoir trimestriel, semestriel ou annuel ; taux de la société selon la périodicité ; modification : remise envoyée quand la périodicité ou le terme d’un abonnement changent, null s’il n’est plus remisable', () => {
  for (const [contexte, attendu] of [
    [{ type: 'ABONNEMENT', terme: 'A_ECHOIR', periodiciteFacturationMois: '3' }, true], [{ type: 'ABONNEMENT', terme: 'A_ECHOIR', periodiciteFacturationMois: 6 }, true],
    [{ type: 'ABONNEMENT', terme: 'A_ECHOIR', periodiciteFacturationMois: '12' }, true], [{ type: 'ABONNEMENT', terme: 'A_ECHOIR', periodiciteFacturationMois: '1' }, false],
    [{ type: 'ABONNEMENT', terme: 'ECHU', periodiciteFacturationMois: '12' }, false], [{ type: 'MAINTENANCE', terme: 'A_ECHOIR', periodiciteFacturationMois: '12' }, false],
    [{ type: '', terme: 'A_ECHOIR', periodiciteFacturationMois: '12' }, false], [{ type: 'ABONNEMENT', terme: '', periodiciteFacturationMois: '12' }, false],
  ] as const) assert.equal(contratRemisable(contexte), attendu, JSON.stringify(contexte));
  const societe = { tauxRemiseTrimestrielle: 3, tauxRemiseSemestrielle: 5.5, tauxRemiseAnnuelle: 10 };
  assert.deepEqual([3, '6', 12, 1, ''].map((p) => tauxRemiseSociete(societe, p)), [3, 5.5, 10, null, null]);
  assert.equal(tauxRemiseSociete(null, 3), null, 'taux non chargés : aucune proposition');
  assert.equal(tauxRemiseSociete({ tauxRemiseTrimestrielle: null, tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: null }, 12), null, 'réglage vide : aucune proposition');
  // Création : la remise saisie part sur un contrat remisable, null ailleurs (et toujours la clé).
  assert.equal(corpsCreation(entete, options({ periodiciteFacturationMois: '12', tauxRemise: '7,5' }), []).tauxRemise, '7,5');
  assert.equal(corpsCreation(entete, options({ periodiciteFacturationMois: '12', tauxRemise: '  ' }), []).tauxRemise, null);
  assert.equal(corpsCreation(entete, options({ periodiciteFacturationMois: '1', tauxRemise: '7,5' }), []).tauxRemise, null, 'mensuel : aucune remise');
  assert.equal(corpsCreation(entete, options({ terme: 'ECHU', tauxRemise: '7,5' }), []).tauxRemise, null, 'échu : aucune remise');
  // Modification d'un abonnement annuel à 10 %.
  const avant = optionsDe(contrat({ periodiciteFacturationMois: 12, tauxRemise: 10 }));
  assert.equal(avant.tauxRemise, '10');
  assert.equal(optionsDe(contrat({ periodiciteFacturationMois: 12, tauxRemise: 7.5 })).tauxRemise, '7,5', 'saisie à la virgule');
  assert.deepEqual(corpsModification(avant, { ...avant }, 'ABONNEMENT'), {});
  assert.deepEqual(corpsModification(avant, { ...avant, tauxRemise: '7,5' }, 'ABONNEMENT'), { tauxRemise: '7,5' });
  assert.deepEqual(corpsModification(avant, { ...avant, tauxRemise: '' }, 'ABONNEMENT'), { tauxRemise: null });
  assert.deepEqual(corpsModification(avant, { ...avant, periodiciteFacturationMois: '6', tauxRemise: '5' }, 'ABONNEMENT'), { periodiciteFacturationMois: '6', tauxRemise: '5' });
  assert.deepEqual(corpsModification(avant, { ...avant, periodiciteFacturationMois: '6' }, 'ABONNEMENT'), { periodiciteFacturationMois: '6', tauxRemise: '10' }, 'remise gardée, mais envoyée');
  assert.deepEqual(corpsModification(avant, { ...avant, periodiciteFacturationMois: '1' }, 'ABONNEMENT'), { periodiciteFacturationMois: '1', tauxRemise: null }, 'passage au mensuel : remise vidée');
  assert.deepEqual(corpsModification(avant, { ...avant, terme: 'ECHU' }, 'ABONNEMENT'), { terme: 'ECHU', tauxRemise: null }, 'passage à échu : remise vidée');
  const mensuel = optionsDe(contrat({ periodiciteFacturationMois: 1, tauxRemise: null }));
  assert.deepEqual(corpsModification(mensuel, { ...mensuel, periodiciteFacturationMois: '12' }, 'ABONNEMENT'), { periodiciteFacturationMois: '12', tauxRemise: null }, 'devient remisable : clé envoyée, vide = sans remise');
  const maintenance = optionsDe(contrat({ type: 'MAINTENANCE' }));
  assert.deepEqual(corpsModification(maintenance, { ...maintenance, periodiciteFacturationMois: '12' }, 'MAINTENANCE'), { periodiciteFacturationMois: '12' }, 'maintenance : aucune remise');
  // Fiche : remise du contrat.
  assert.equal(libelleRemiseContrat(contrat({ periodiciteFacturationMois: 12, tauxRemise: 7.5 })), '7,5 %');
  assert.equal(libelleRemiseContrat(contrat({ periodiciteFacturationMois: 12, tauxRemise: null })), 'Aucune');
  assert.equal(libelleRemiseContrat(contrat({ periodiciteFacturationMois: 1, tauxRemise: null })), '—');
  assert.equal(libelleRemiseContrat(contrat({ type: 'MAINTENANCE', tauxRemise: null })), '—');
  assert.deepEqual([remiseLisible(16.67), remiseLisible(3.03), remiseLisible(0), remiseLisible(null), remiseLisible(undefined)], ['16,67 %', '3,03 %', '0 %', '—', '—']);
});

// Cadrage v2, « Écrans » (saisie d'une ligne) : prix de la période d'une unité prérempli sur un contrat remisable, prix mensuel
// × nombre de mois × (1 − remise), un seul arrondi au centime, demi au-dessus, comme le serveur. Montants (lecture écartée) :
// 100 € par mois à 3 / 5 / 10 % → 291,00 / 570,00 / 1 080,00 € (exemple de Nelson) ; 0,05 € par mois à l'année à 12,5 % →
// 0,525 → 0,53 € (écarte l'arrondi au pair et la troncature, 0,52 €, et deux arrondis, 0,04 × 12 = 0,48 €) ; 29,95 € au
// semestre à 3,33 % → 173,72 € ; sans remise → 300,00 €. Le prix n'est envoyé que s'il a été changé (C7 du contrôle de
// cohérence) : « 1080 » ou « 1080,00 » égalent le prérempli et ne partent pas (écarte une comparaison de textes) ; « 1000 »
// part tel que tapé ; rien hors d'un contrat remisable.
test('prix de la période prérempli et prix envoyé : prix mensuel × mois × (1 − remise), arrondi une fois ; envoyé seulement s’il a été changé, sur un contrat remisable, et ligne d’abonnement toujours « par mois »', () => {
  assert.deepEqual([['100', 3, '3'], ['100', '6', 5], ['100', 12, '10']].map(([u, p, t]) => prixPeriodePrerempli(u as string, p, t)), ['291,00', '570,00', '1080,00']);
  assert.equal(prixPeriodePrerempli('0,05', 12, '12,5'), '0,53');
  assert.equal(prixPeriodePrerempli('29,95', 6, '3,33'), '173,72');
  assert.equal(prixPeriodePrerempli('100', 3, null), '300,00');
  assert.equal(prixPeriodePrerempli('100', 3, ''), '300,00');
  for (const [u, p, t] of [['abc', 3, '3'], ['', 3, '3'], ['100', 3, '100'], ['100', 3, '3,333'], ['100', '', '3']] as const) {
    assert.equal(prixPeriodePrerempli(u, p, t), '', `saisie invalide ${JSON.stringify([u, p, t])}`);
  }
  const annuel: ContexteLigne = { type: 'ABONNEMENT', terme: 'A_ECHOIR', periodiciteFacturationMois: '12', tauxRemise: '10' };
  const ligne = (prixPeriodeHt: string | null): LigneSaisie => ({ ...ligneVide(), designation: 'Télésurveillance', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', tauxTva: '20', dateDebut: '01-01-2027', prixPeriodeHt });
  assert.deepEqual([null, '', '  ', '1080,00', '1080', '1080.00'].map((v) => prixPeriodeAEnvoyer(ligne(v), annuel)), [null, null, null, null, null, null], 'prérempli inchangé : rien envoyé');
  assert.equal(prixPeriodeAEnvoyer(ligne('1000'), annuel), '1000');
  assert.equal(prixPeriodeAEnvoyer(ligne('1000,5x'), annuel), '1000,5x', 'saisie illisible envoyée telle quelle : le serveur la refuse');
  for (const contexte of [{ ...annuel, periodiciteFacturationMois: '1' }, { ...annuel, terme: 'ECHU' as const }, { ...annuel, type: 'MAINTENANCE' as const }]) {
    assert.equal(prixPeriodeAEnvoyer(ligne('1000'), contexte), null, `contrat non remisable ${JSON.stringify(contexte)}`);
  }
  assert.deepEqual(corpsLigne(ligne('1000'), annuel), { designation: 'Télésurveillance', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', prixPeriodeHt: '1000', tauxTva: '20', dateDebut: '01-01-2027' });
  assert.deepEqual(corpsLigne(ligne('1080,00'), annuel), { designation: 'Télésurveillance', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2027' });
  assert.equal(corpsLigne({ ...ligne(null), periodePrix: 'AN' }, { ...annuel, periodiciteFacturationMois: '1' }).periodePrix, 'MOIS', 'abonnement mensuel : « par mois » même si la saisie disait « par an »');
  assert.equal(corpsLigne({ ...ligne(null), periodePrix: 'AN' }, { ...annuel, type: 'MAINTENANCE' }).periodePrix, 'AN', 'maintenance : base choisie');
});

// Cadrage v2, règle 8 et « Écrans » : l'aperçu des trois chiffres et de la remise pendant la saisie suit le calcul du serveur
// (remise.ts, prixAffichesLigne), aux mêmes valeurs que la fiche de contrats-recurrents-remises.test.mjs. Montants (lecture
// écartée) : 2,125 × 29,95 € au semestre à 3,33 % → 63,64 / 369,15 / 61,53 € / 3,33 % (écarte deux arrondis, 369,12 €, et un
// équivalent pris sur le prix mensuel remisé, 61,52 €) ; prix saisi 1 000 € à l'année → équivalent 83,33 €, remise 16,67 %
// (écarte la troncature, 16,66 %, et le taux du contrat, 10 %) ; 0,33 € au trimestre à 3 % → 0,96 €, remise recalculée 3,03 % ;
// 2,333 × 20 € avec un prix saisi de 200 € par unité → 466,60 € (écarte un prix saisi non multiplié par la quantité) ; prix
// nul → remise « — » (écarte une division par zéro) ; mensuel ou échu → aucune remise, même avec un taux saisi ; prix saisi
// au-dessus de la borne → signalé, sans remise affichée.
test('aperçu d’une ligne d’abonnement : prix mensuel de base, prix de la période, équivalent par mois et remise, au calcul du serveur ; prix saisi hors bornes signalé ; null tant qu’une saisie manque', () => {
  const contexte = (periodicite: string, tauxRemise: string | null, terme: 'A_ECHOIR' | 'ECHU' = 'A_ECHOIR'): ContexteLigne => ({ type: 'ABONNEMENT', terme, periodiciteFacturationMois: periodicite, tauxRemise });
  const saisie = (quantite: string, prixUnitaireHt: string, prixPeriodeHt: string | null = null) => ({ quantite, prixUnitaireHt, prixPeriodeHt });
  const chiffres = (a: ReturnType<typeof apercuPrixLigne>) => (a ? [a.prixMensuelBase, a.prixPeriode, a.equivalentMensuel, a.remiseAffichee, a.horsBornes] : null);
  for (const [quoi, ligne, ctx, attendu] of [
    ['mensuel, taux saisi ignoré', saisie('1', '100'), contexte('1', '5'), [100, 100, 100, 0, false]],
    ['trimestriel 3 %', saisie('1', '100'), contexte('3', '3'), [100, 291, 97, 3, false]],
    ['semestriel 5 %', saisie('1', '100'), contexte('6', '5'), [100, 570, 95, 5, false]],
    ['annuel 10 %', saisie('1', '100'), contexte('12', '10'), [100, 1080, 90, 10, false]],
    ['annuel, prix saisi 1 000 €', saisie('1', '100', '1000'), contexte('12', '10'), [100, 1000, 83.33, 16.67, false]],
    ['trimestriel échu, taux saisi ignoré', saisie('1', '100'), contexte('3', '3', 'ECHU'), [100, 300, 100, 0, false]],
    ['2,125 × 29,95 € au semestre à 3,33 %', saisie('2,125', '29,95'), contexte('6', '3,33'), [63.64, 369.15, 61.53, 3.33, false]],
    ['0,33 € au trimestre à 3 %', saisie('1', '0,33'), contexte('3', '3'), [0.33, 0.96, 0.32, 3.03, false]],
    ['prix mensuel nul', saisie('1', '0'), contexte('3', '3'), [0, 0, 0, null, false]],
    ['2,333 × 20 €, prix saisi 200 € par unité', saisie('2,333', '20', '200'), contexte('12', '10'), [46.66, 466.6, 38.88, 16.67, false]],
    ['prix saisi au-dessus de la borne', saisie('1', '100', '1200,01'), contexte('12', '10'), [100, 1200.01, 100, null, true]],
    ['prix saisi à la borne', saisie('1', '100', '1200'), contexte('12', '10'), [100, 1200, 100, 0, false]],
    // 1,5 × 29,95 € = 44,925 € par mois : prix mensuel de base au centime, demi au-dessus, 44,93 € (écarte la troncature, 44,92 €,
    // qu'aucun autre cas ne distingue) ; à 5 %, 512,145 € exactement : 512,15 € (écarte l'arrondi au pair, 512,14 €, et l'arrondi
    // par mois, 40,43 × 12 = 485,16 € à 10 %, 42,68 × 12 = 512,16 € à 5 %). Mêmes valeurs que le parcours E2E des remises.
    ['1,5 × 29,95 € à l’année à 10 %', saisie('1,5', '29,95'), contexte('12', '10'), [44.93, 485.19, 40.43, 10, false]],
    ['1,5 × 29,95 € à l’année à 5 %', saisie('1,5', '29,95'), contexte('12', '5'), [44.93, 512.15, 42.68, 5, false]],
  ] as const) assert.deepEqual(chiffres(apercuPrixLigne(ligne, ctx)), attendu, quoi);
  for (const [quoi, ligne, ctx] of [
    ['quantité vide', saisie('', '100'), contexte('12', '10')], ['prix illisible', saisie('1', 'abc'), contexte('12', '10')],
    ['remise de 100 %', saisie('1', '100'), contexte('12', '100')], ['prix saisi illisible', saisie('1', '100', '12,345'), contexte('12', '10')],
    ['périodicité non choisie', saisie('1', '100'), contexte('', '10')],
  ] as const) assert.equal(apercuPrixLigne(ligne, ctx), null, quoi);
});

// --- Historique ---
const entree = (action: string, avant: unknown, apres: unknown): EntreeJournalContrat => ({ id: `e-${action}`, action, auteurNom: 'Assistante', motif: 'Motif', avant, apres, createdAt: '2026-11-29T08:00:00.000Z' });
const enBase = (extra: Record<string, unknown> = {}) => ({
  id: 'cr-1', clientId: 'client-1', client: { id: 'client-1', raisonSociale: 'Client' }, type: 'ABONNEMENT', statut: 'ACTIF', libelle: 'Télésurveillance du siège',
  dateSignature: null, dateDebut: '2027-01-15T00:00:00.000Z', periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 24, reconductionTacite: true,
  contratMaintenance: null, createdAt: '2026-11-29T08:00:00.000Z', updatedAt: '2026-11-29T08:00:00.000Z', createdById: 'u-1', ...extra,
});
const ligneEnBase = (extra: Record<string, unknown> = {}) => ({
  id: 'l-1', contratRecurrentId: 'cr-1', ordre: 1, designation: 'Supervision', nature: 'ARTICLE', quantite: 2.5, prixUnitaireHt: 1234.56, periodePrix: 'AN', tauxTva: 5.5,
  unite: null, reference: null, catalogueFamille: null, catalogueId: null, dateDebut: '2027-02-01T00:00:00.000Z', dateFin: null,
  createdAt: '2026-11-29T08:00:00.000Z', createdById: 'u-1', ...extra,
});
// Résiliation notée telle que le serveur l'écrit (dates seules à minuit UTC, horodatage de la notation), lot K-3a-2a.
const RESILIE = {
  resiliationDemandeLe: '2027-02-10T00:00:00.000Z', resiliationInitiative: 'CLIENT', resiliationNature: 'ORDINAIRE', resiliationEffetLe: '2027-03-17T00:00:00.000Z',
  resiliationMotif: 'Déménagement du client', resiliationNoteeParId: 'u-1', resiliationNoteeLe: '2027-02-10T09:30:00.000Z',
};

// Entrée AUGMENTATION_LIGNE telle que le serveur l'écrit (augmentationsPose.ts, K-4b) : avant, la ligne augmentée ; après, le taux,
// la date d'effet, la ligne close la veille et la ligne nouvelle (valeurJournal : nombres et dates ISO).
const entreeAugmentation = ({ taux = 2.5, prix = 49.8, nouveau = 51.05, periode = null, nouvellePeriode = null }: { taux?: number; prix?: number; nouveau?: number; periode?: number | null; nouvellePeriode?: number | null } = {}) => {
  const ancienne = ligneEnBase({ designation: 'Télésurveillance', nature: 'PRESTATION', quantite: 3, prixUnitaireHt: prix, periodePrix: 'MOIS', prixPeriodeHt: periode, tauxTva: 20, dateDebut: '2025-01-01T00:00:00.000Z' });
  return entree('AUGMENTATION_LIGNE', ancienne, {
    tauxAugmentation: taux, dateEffet: '2027-01-01', ligneCloturee: { ...ancienne, dateFin: '2026-12-31T00:00:00.000Z' },
    nouvelleLigne: { ...ancienne, id: 'l-2', ordre: 2, prixUnitaireHt: nouveau, prixPeriodeHt: nouvellePeriode, dateDebut: '2027-01-01T00:00:00.000Z', createdById: '00000000-0000-4000-8000-000000000001' },
  });
};

// Chaque action du journal, avec un « avant » et un « après » de la forme que le serveur écrit (fiche, contrat, lien, ligne) :
// un résumé en français, sans JSON ni date ISO. Écarte : un JSON brut affiché ; une date ISO ou un horodatage technique ;
// un code (A_ECHOIR, MOIS, ANNULE…) ; un champ technique (updatedAt) listé parmi les changements ; une reconduction ou un
// engagement « null » écrit tel quel.
test('historique : un résumé français pour chacune des seize actions, champs changés dans l’ordre des options, aucun texte avec « { » ni date ISO', () => {
  const resumes: [EntreeJournalContrat, string[]][] = [
    [entree('CREATION', null, { ...enBase(), lignes: [ligneEnBase(), ligneEnBase({ id: 'l-2' })] }), ['Contrat « Télésurveillance du siège » créé, avec 2 lignes.']],
    [entree('CREATION', null, { ...enBase(), lignes: [ligneEnBase()] }), ['Contrat « Télésurveillance du siège » créé, avec 1 ligne.']],
    [entree('CREATION', null, { ...enBase(), lignes: [] }), ['Contrat « Télésurveillance du siège » créé, sans ligne.']],
    [entree('MODIFICATION', enBase(), enBase({
      libelle: 'Télésurveillance et astreinte', dateSignature: '2026-12-20T00:00:00.000Z', periodiciteFacturationMois: 12, terme: 'ECHU',
      dureeEngagementMois: null, reconductionTacite: null, updatedAt: '2026-11-29T09:00:00.000Z',
    })), [
      'Libellé : Télésurveillance du siège → Télésurveillance et astreinte',
      'Date de signature : — → 20-12-2026',
      'Périodicité de facturation : Trimestrielle → Annuelle',
      'Terme : À échoir → Échu',
      'Engagement : 24 mois → Sans engagement',
      'Reconduction tacite : Oui → —',
    ]],
    [entree('MODIFICATION', enBase({ dureeEngagementMois: null, reconductionTacite: null }), enBase({ dureeEngagementMois: 36, reconductionTacite: false, updatedAt: '2026-11-29T09:00:00.000Z' })), [
      'Engagement : Sans engagement → 36 mois',
      'Reconduction tacite : — → Non',
    ]],
    [entree('MODIFICATION', enBase(), enBase({ updatedAt: '2026-11-29T09:00:00.000Z' })), []],
    [entree('CLOTURE', enBase(), enBase({ statut: 'TERMINE' })), ['Statut : Actif → Terminé']],
    [entree('ANNULATION', enBase(), enBase({ statut: 'ANNULE' })), ['Statut : Actif → Annulé']],
    [entree('RATTACHEMENT_MAINTENANCE', { contratMaintenance: null }, { contratMaintenance: { id: 'cm-1', titre: 'Visites annuelles du siège' } }), ['Contrat de maintenance rattaché : Visites annuelles du siège']],
    [entree('DETACHEMENT_MAINTENANCE', { contratMaintenance: { id: 'cm-1', titre: 'Visites annuelles du siège' } }, { contratMaintenance: null }), ['Contrat de maintenance détaché : Visites annuelles du siège']],
    [entree('AJOUT_LIGNE', null, ligneEnBase()), [`Ligne ajoutée : Supervision · Article · quantité 2,5 · prix unitaire HT 1${NNBSP}234,56${NBSP}€ par an · TVA 5,5 % · à partir du 01-02-2027`]],
    [entree('AJOUT_LIGNE', null, ligneEnBase({ designation: 'Télésurveillance', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 49.9, periodePrix: 'MOIS', tauxTva: 20, dateDebut: '2027-01-15T00:00:00.000Z' })),
      [`Ligne ajoutée : Télésurveillance · Prestation · quantité 1 · prix unitaire HT 49,90${NBSP}€ par mois · TVA 20 % · à partir du 15-01-2027`]],
    [entree('CLOTURE_LIGNE', ligneEnBase(), ligneEnBase({ dateFin: '2027-12-31T00:00:00.000Z' })), ['Ligne « Supervision » : jusqu’au 31-12-2027 inclus']],
    [entree('CLOTURE_LIGNE', ligneEnBase({ designation: 'Astreinte', dateDebut: '2027-03-01T00:00:00.000Z' }), ligneEnBase({ designation: 'Astreinte', dateDebut: '2027-03-01T00:00:00.000Z', dateFin: '2027-02-28T00:00:00.000Z' })),
      ['Ligne « Astreinte » : retirée (aucun jour couvert)']],
    // Lot K-4a : la modification du taux d'augmentation annuelle, avant et après étant le contrat complet.
    [entree('MODIFICATION_TAUX_AUGMENTATION', enBase({ tauxAugmentation: 2.5 }), enBase({ tauxAugmentation: 3, updatedAt: '2026-11-29T09:00:00.000Z' })), ['Augmentation annuelle : 2,5 % → 3 %']],
    // Lot K-4b : la pose d'une augmentation annuelle (avant : la ligne augmentée ; après : taux, date d'effet, ligne close et
    // ligne nouvelle, comme le serveur les écrit).
    [entreeAugmentation(), [`Ligne « Télésurveillance » augmentée de 2,5 % au 01-01-2027 : prix unitaire HT 49,80${NBSP}€ → 51,05${NBSP}€ par mois`]],
    // Lot K-3a-2a : la résiliation notée (avant : le contrat sans résiliation ; après : le contrat avec ses sept colonnes) et son
    // annulation (avant : le contrat résilié ; après : le contrat vidé, avec l'accord du client), comme le serveur les écrit.
    // Textes de la correction ce7a1410 (avis de l'expert-comptable du 23-12-2026, R-1000-4 : la « demande » est la date de
    // réception de la résiliation ; la date d'effet est le dernier jour du service) ; initiative en minuscule dans la phrase de
    // l'historique depuis 69f2b692 (« Initiative : le client ; nature : … »), la fiche gardant « Le client ».
    [entree('RESILIATION', enBase(), enBase(RESILIE)), [
      'Résiliation reçue le 10-02-2027 ; dernier jour du service : 17-03-2027', 'Initiative : le client ; nature : Ordinaire, avec le préavis du contrat',
    ]],
    [entree('RESILIATION', enBase(), enBase({ ...RESILIE, resiliationInitiative: 'CLIENT', resiliationNature: 'DEFAUT_INFORMATION' })), [
      'Résiliation reçue le 10-02-2027 ; dernier jour du service : 17-03-2027', 'Initiative : le client ; nature : Défaut d’information avant reconduction (art. L215-1 du code de la consommation)',
    ]],
    // Rétractation à effet avant sa réception (R-1000-2) : les deux dates telles qu'écrites, sans contrôle de leur ordre.
    [entree('RESILIATION', enBase(), enBase({ ...RESILIE, resiliationNature: 'RETRACTATION', resiliationEffetLe: '2026-12-31T00:00:00.000Z' })), [
      'Résiliation reçue le 10-02-2027 ; dernier jour du service : 31-12-2026', 'Initiative : le client ; nature : Rétractation',
    ]],
    [entree('RESILIATION', enBase(), enBase({ ...RESILIE, resiliationInitiative: 'SOCIETE' })), [
      'Résiliation reçue le 10-02-2027 ; dernier jour du service : 17-03-2027', 'Initiative : la société ; nature : Ordinaire, avec le préavis du contrat',
    ]],
    [entree('ANNULATION_RESILIATION', enBase(RESILIE), { ...enBase(), accordClient: { date: '2027-02-20', moyen: 'Courriel du client' } }), [
      'Résiliation annulée (dernier jour du service prévu : 17-03-2027)', 'Accord du client du 20-02-2027 : Courriel du client',
    ]],
    // Date de l'accord écrite avec son heure (forme d'une date-seule rendue par l'API) : même jour, sans heure.
    [entree('ANNULATION_RESILIATION', enBase(RESILIE), { ...enBase(), accordClient: { date: '2027-02-20T00:00:00.000Z', moyen: 'Appel téléphonique' } }), [
      'Résiliation annulée (dernier jour du service prévu : 17-03-2027)', 'Accord du client du 20-02-2027 : Appel téléphonique',
    ]],
    // Lot K-3a-4 (réponse de Nelson du 23-12-2026, « Oui, correction motivée ») : la correction de la date d'effet, avant et après
    // étant le contrat résilié complet, comme le serveur les écrit (correctionResiliation.ts) ; le terme, avec la facturation
    // jusqu'au terme, seulement s'il change. Écarte : l'horodatage ou l'auteur de la correction affichés comme des champs
    // changés ; un terme inchangé répété ; une date au fuseau du processus (le 01-01 lu le 31-12 à Gambier).
    [entree('CORRECTION_RESILIATION', enBase(RESILIE), enBase({ ...RESILIE, resiliationEffetLe: '2027-03-31T00:00:00.000Z', resiliationCorrigeeLe: '2027-04-02T08:00:00.000Z', resiliationCorrigeeParId: 'u-2', updatedAt: '2027-04-02T08:00:00.000Z' })), [
      'Dernier jour du service : 17-03-2027 → 31-03-2027',
    ]],
    [entree('CORRECTION_RESILIATION', enBase({ ...RESILIE, resiliationJusquAuTerme: true, resiliationTermeLe: '2027-12-31T00:00:00.000Z' }),
      enBase({ ...RESILIE, resiliationEffetLe: '2028-01-01T00:00:00.000Z', resiliationJusquAuTerme: true, resiliationTermeLe: '2028-12-31T00:00:00.000Z', resiliationCorrigeeLe: '2028-01-05T08:00:00.000Z', resiliationCorrigeeParId: 'u-2' })), [
      'Dernier jour du service : 17-03-2027 → 01-01-2028', 'Terme de l’engagement facturé jusqu’au terme : 31-12-2027 → 31-12-2028',
    ]],
    [entree('CORRECTION_RESILIATION', enBase({ ...RESILIE, resiliationJusquAuTerme: true, resiliationTermeLe: '2027-12-31T00:00:00.000Z' }),
      enBase({ ...RESILIE, resiliationEffetLe: '2027-03-20T00:00:00.000Z', resiliationJusquAuTerme: true, resiliationTermeLe: '2027-12-31T00:00:00.000Z', resiliationCorrigeeLe: '2027-04-02T08:00:00.000Z', resiliationCorrigeeParId: 'u-2' })), [
      'Dernier jour du service : 17-03-2027 → 20-03-2027',
    ]],
    // Sous-lot I-4a : changement du commercial, avant et après étant { commercialId, commercialNom } comme le serveur les écrit
    // (contratsRecurrents/commercial.ts) ; « Aucun » sans commercial (ajout, retrait). Écarte : l'identifiant affiché au lieu du nom ;
    // « null » ou un tiret pour l'absence de commercial.
    [entree('CHANGEMENT_COMMERCIAL', { commercialId: 'u-1', commercialNom: 'TEST Claire Martin' }, { commercialId: 'u-2', commercialNom: 'TEST Paul Durand' }), ['Commercial : TEST Claire Martin → TEST Paul Durand']],
    [entree('CHANGEMENT_COMMERCIAL', { commercialId: null, commercialNom: null }, { commercialId: 'u-2', commercialNom: 'TEST Paul Durand' }), ['Commercial : Aucun → TEST Paul Durand']],
    [entree('CHANGEMENT_COMMERCIAL', { commercialId: 'u-1', commercialNom: 'TEST Claire Martin' }, { commercialId: null, commercialNom: null }), ['Commercial : TEST Claire Martin → Aucun']],
    // Sous-lot I-4b-2b : désignation du contrat remplacé, avant et après étant { remplaceContratId, remplaceLibelle } comme le serveur
    // les écrit (contratsRecurrents/remplacement.ts) ; « Aucun » sans désignation (désignation, retrait). Écarte : l'identifiant
    // affiché au lieu du libellé ; « null » ou un tiret pour l'absence de désignation.
    [entree('REMPLACEMENT', { remplaceContratId: null, remplaceLibelle: null }, { remplaceContratId: 'c-1', remplaceLibelle: 'TEST Télésurveillance annulée' }), ['Contrat remplacé : Aucun → TEST Télésurveillance annulée']],
    [entree('REMPLACEMENT', { remplaceContratId: 'c-1', remplaceLibelle: 'TEST Télésurveillance annulée' }, { remplaceContratId: null, remplaceLibelle: null }), ['Contrat remplacé : TEST Télésurveillance annulée → Aucun']],
    // Lot R-1168-1 (cadrage v2, #1146 c. 8295463027, point 4 : « Ligne « A » : désignation → « B » ; unité « x » → « y » », « — »
    // sans unité, comme le journal des factures, seulement pour ce qui change) : avant et après étant la ligne entière, comme le
    // serveur les écrit (lignes.ts). Écarte : une désignation ou une unité inchangées listées ; la nouvelle désignation comme nom de
    // la ligne (« Ligne « B » ») ; « null », un vide ou des guillemets vides pour une unité absente ; l'ordre unité puis désignation ;
    // un séparateur autre que « ; » ; les prix, la quantité ou les dates listés (ils ne changent pas).
    [entree('CORRECTION_TEXTE_LIGNE', ligneEnBase(), ligneEnBase({ designation: 'Supervision 24 h/24' })), ['Ligne « Supervision » : désignation → « Supervision 24 h/24 »']],
    [entree('CORRECTION_TEXTE_LIGNE', ligneEnBase(), ligneEnBase({ unite: 'h' })), ['Ligne « Supervision » : unité — → « h »']],
    [entree('CORRECTION_TEXTE_LIGNE', ligneEnBase({ unite: 'm²' }), ligneEnBase({ unite: null })), ['Ligne « Supervision » : unité « m² » → —']],
    [entree('CORRECTION_TEXTE_LIGNE', ligneEnBase({ designation: 'Dalle 12 ㎡', unite: '㎡' }), ligneEnBase({ designation: 'Dalle 12 m²', unite: 'm²' })),
      ['Ligne « Dalle 12 ㎡ » : désignation → « Dalle 12 m² » ; unité « ㎡ » → « m² »']],
  ];
  for (const [e, attendu] of resumes) {
    const obtenu = resumeEntree(e);
    assert.deepEqual(obtenu, attendu, e.action);
    for (const ligne of obtenu) {
      assert.ok(!ligne.includes('{') && !ligne.includes('}'), `${e.action} : pas de JSON (« ${ligne} »)`);
      assert.ok(!/\d{4}-\d{2}-\d{2}/.test(ligne) && !/T\d{2}:\d{2}/.test(ligne), `${e.action} : pas de date ISO (« ${ligne} »)`);
      assert.ok(!/\b(?:A_ECHOIR|ECHU|MOIS|AN|ACTIF|TERMINE|ANNULE|PRESTATION|ARTICLE|null|undefined|NaN)\b/.test(ligne), `${e.action} : pas de code ni de valeur brute (« ${ligne} »)`);
    }
  }
  // Les seize actions ont chacune leur résumé ; une action inconnue n'en a pas (l'écran affiche alors « Écriture »).
  assert.deepEqual([...new Set(resumes.map(([e]) => e.action))].sort(), Object.keys(LIBELLES_ACTION).sort());
  assert.deepEqual(resumeEntree(entree('INCONNUE', null, { a: 1 })), []);
  assert.equal(LIBELLES_ACTION.INCONNUE, undefined);
});

// Lot K-3a-2a (réponses de Nelson du 22-12-2026, issue #995 : « Oui, motifs légaux compris ») : libellés de l'initiative et de la
// nature d'une résiliation (choix d'affichage par défaut, à confirmer ; textes de la correction ce7a1410, avis de
// l'expert-comptable du 23-12-2026), relevés contre les listes du serveur (contratsRecurrents/resiliation.ts), avec les mots de
// ses refus. L'écran dit « Inexécution ou mauvaise exécution par le prestataire » (spécification de ce7a1410) ; depuis le lot
// K-3b-1 (cadrage, périmètre 5, « libellé unique »), les deux refus du serveur qui citent cette nature (nature invalide, motif
// légal à l'initiative de la société) prennent ce libellé, mot pour mot, au lieu de « inexécution par le prestataire ».
// Écarte : un code affiché (SOCIETE, FAUTE_PRESTATAIRE) ; une liste qui oublierait ou ajouterait une valeur ; la « faute du
// prestataire » d'avant ce7a1410 ; des mots qui ne seraient pas ceux du refus du serveur ; un refus qui garderait l'ancien
// libellé « inexécution par le prestataire ».
test('résiliation, libellés : initiative et nature, exactement les valeurs du serveur, en français, avec les mots de ses refus', () => {
  assert.deepEqual(cles(LIBELLES_INITIATIVE_RESILIATION), triees(listeDuServeur(RESILIATION, 'INITIATIVES_RESILIATION')));
  assert.deepEqual(cles(LIBELLES_NATURE_RESILIATION), triees(listeDuServeur(RESILIATION, 'NATURES_RESILIATION')));
  assert.deepEqual(listeDuServeur(RESILIATION, 'NATURES_RESILIATION'), ['ORDINAIRE', 'DEFAUT_INFORMATION', 'RETRACTATION', 'FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT'], 'témoin du relevé');
  assert.deepEqual(LIBELLES_INITIATIVE_RESILIATION, { CLIENT: 'Le client', SOCIETE: 'La société' });
  assert.deepEqual(LIBELLES_NATURE_RESILIATION, {
    ORDINAIRE: 'Ordinaire, avec le préavis du contrat', DEFAUT_INFORMATION: 'Défaut d’information avant reconduction (art. L215-1 du code de la consommation)',
    RETRACTATION: 'Rétractation', FAUTE_PRESTATAIRE: 'Inexécution ou mauvaise exécution par le prestataire', MOTIF_CONTRAT: 'Motif prévu au contrat',
  });
  for (const libelles of [LIBELLES_INITIATIVE_RESILIATION, LIBELLES_NATURE_RESILIATION]) {
    for (const [code, libelle] of Object.entries(libelles)) assert.ok(!/_|^[A-Z]{3,}$/.test(libelle) && libelle !== code, `${code} : « ${libelle} »`);
  }
  const minuscule = (texte: string) => texte.charAt(0).toLocaleLowerCase('fr-FR') + texte.slice(1);
  assert.ok(RESILIATION.includes(`: ${minuscule(LIBELLES_INITIATIVE_RESILIATION.CLIENT)} ou ${minuscule(LIBELLES_INITIATIVE_RESILIATION.SOCIETE)}.`), 'refus de l’initiative');
  assert.ok(RESILIATION.includes(`: ${minuscule(LIBELLES_NATURE_RESILIATION.ORDINAIRE)}, ou un motif légal (`), 'refus de la nature : ordinaire');
  for (const code of ['RETRACTATION', 'FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT'] as const) assert.ok(RESILIATION.includes(minuscule(LIBELLES_NATURE_RESILIATION[code])), `refus de la nature : ${code}`);
  assert.ok(RESILIATION.includes('ou un motif légal (défaut d’information, rétractation, inexécution ou mauvaise exécution par le prestataire, motif prévu au contrat).'), 'refus de la nature : libellé de l’écran');
  assert.ok(RESILIATION.includes('Ces motifs (défaut d’information, rétractation, inexécution ou mauvaise exécution par le prestataire, motif prévu au contrat) se notent à l’initiative du client.'), 'refus du motif légal de la société : libellé de l’écran');
  assert.ok(!RESILIATION.includes('inexécution par le prestataire'), 'plus de « inexécution par le prestataire » dans les refus');
  assert.ok(!/faute du prestataire/i.test(RESILIATION), 'plus de « faute du prestataire » dans les refus');
  assert.ok(RESILIATION.includes(`Le ${minuscule(LIBELLES_NATURE_RESILIATION.DEFAUT_INFORMATION)} ne vaut`), 'refus du défaut d’information');
});

// Fiche d'un contrat résilié : le bloc « Résiliation notée », en lecture (ContratRecurrentDetail.tsx). Dates seules en
// JJ-MM-AAAA telles qu'écrites par l'API (la suite tourne au fuseau de Pacific/Gambier, UTC−9 : une relecture au fuseau du
// processus afficherait la veille, et le 31-12 pour un 1er janvier). Écarte : une date ISO ou décalée d'un jour ; un code
// affiché ; un JSON ; des lignes montrées sans résiliation ; une résiliation reconnue sur une autre colonne que la date d'effet.
test('résiliation, fiche : resiliationNotee selon la date d’effet ; lignesResiliation (date d’effet, date de réception, initiative, nature, motif) en JJ-MM-AAAA et en français, vide sans résiliation', () => {
  const contrat = (extra: Record<string, unknown> = {}) => ({ ...enBase(), lignes: [], ...extra }) as unknown as ContratRecurrent;
  assert.equal(resiliationNotee(contrat(RESILIE)), true);
  for (const effet of [null, undefined, '']) assert.equal(resiliationNotee(contrat({ resiliationEffetLe: effet })), false, String(effet));
  assert.equal(resiliationNotee(contrat()), false, 'contrat d’avant le lot, sans les colonnes');
  assert.deepEqual(lignesResiliation(contrat()), []);
  assert.deepEqual(lignesResiliation(contrat({ ...RESILIE, resiliationEffetLe: null })), []);
  assert.deepEqual(lignesResiliation(contrat(RESILIE)), [
    ['Date d’effet (dernier jour du service, inclus)', '17-03-2027'], ['Date de réception de la résiliation', '10-02-2027'], ['Initiative', 'Le client'],
    ['Nature', 'Ordinaire, avec le préavis du contrat'], ['Motif', 'Déménagement du client'],
  ]);
  assert.deepEqual(lignesResiliation(contrat({ ...RESILIE, resiliationDemandeLe: '2027-01-01T00:00:00.000Z', resiliationEffetLe: '2027-01-01T00:00:00.000Z', resiliationInitiative: 'SOCIETE' })).slice(0, 3), [
    ['Date d’effet (dernier jour du service, inclus)', '01-01-2027'], ['Date de réception de la résiliation', '01-01-2027'], ['Initiative', 'La société'],
  ], 'premier janvier, sans recul au 31-12');
  for (const nature of Object.keys(LIBELLES_NATURE_RESILIATION)) {
    const lignes = lignesResiliation(contrat({ ...RESILIE, resiliationNature: nature }));
    assert.deepEqual(lignes[3], ['Nature', LIBELLES_NATURE_RESILIATION[nature as keyof typeof LIBELLES_NATURE_RESILIATION]], nature);
    for (const [terme, valeur] of lignes) {
      assert.ok(!valeur.includes('{') && !/\d{4}-\d{2}-\d{2}/.test(valeur) && !/T\d{2}:\d{2}/.test(valeur), `${terme} : « ${valeur} »`);
      assert.ok(!/\b(?:CLIENT|SOCIETE|ORDINAIRE|DEFAUT_INFORMATION|RETRACTATION|FAUTE_PRESTATAIRE|MOTIF_CONTRAT|null|undefined)\b/.test(valeur), `${terme} : pas de code (« ${valeur} »)`);
    }
  }
});

// Lot K-3a-2a, « À la main » (B4 du contrôle du cadrage) et correction de ce7a1410 : l'aide de la clôture d'un contrat résilié
// (ContratRecurrentDetail.tsx) dit ce que fait le serveur (routes.ts, PATCH …/statut) : date d'effet atteinte, aucune facture
// au-delà, lignes ouvertes closes à la date d'effet, ou à la veille de leur début pour une ligne qui commence après, ligne déjà
// clôturée inchangée, contrat de maintenance actif ou suspendu détaché ou clôturé d'abord. Écarte : l'aide d'avant ce7a1410, qui
// taisait la veille du début et la ligne déjà clôturée (N4 des deux audits de 3987bd72) ; l'aide d'un contrat non résilié
// (« Clôturez d'abord les lignes ») servie à un contrat résilié ; un sigle ou un code dans le texte.
// Depuis K-3a-3b (cadrage, périmètre 7), sur instruction de Claude Code : une troisième aide, propre à un contrat résilié avec la
// facturation jusqu'au terme (test suivant) ; l'aide d'un contrat résilié sans ce choix reste celle-ci, mot pour mot.
// Depuis K-6b (location financée), sur instruction de Claude Code (tests existants touchés par le lot) : une quatrième aide, celle
// d'une location financée, sans ligne ni facture ni résiliation (test « location financée : aides de la clôture et de
// l'annulation » plus bas) ; les trois autres restent mot pour mot.
test('aide de la clôture d’un contrat résilié : date d’effet atteinte, aucune facture au-delà, lignes ouvertes closes à la date d’effet ou à la veille de leur début, ligne déjà clôturée inchangée, contrat de maintenance d’abord ; en français, sans sigle', () => {
  const textes = textesDEcran('pages/ContratRecurrentDetail.tsx');
  const aides = textes.filter((t) => t.startsWith('Le contrat passera « Terminé »'));
  assert.equal(aides.length, 4, `quatre aides de clôture (contrat résilié avec ou sans la facturation jusqu’au terme, contrat non résilié, location financée) : ${aides.join(' | ')}`);
  const [resilie] = aides.filter((t) => t.includes('date d’effet de la résiliation') && !t.includes('engagement restant'));
  assert.equal(resilie, 'Le contrat passera « Terminé » et ne se modifiera plus. La date d’effet de la résiliation doit être atteinte, et aucune facture ne doit couvrir un jour après elle. Ses lignes encore ouvertes prendront pour date de fin la date d’effet (la veille de leur début pour une ligne qui commence après) ; une ligne déjà clôturée garde sa date. Un contrat de maintenance actif ou suspendu rattaché doit d’abord être détaché ou clôturé.');
  assert.ok(!resilie.includes('Clôturez d’abord') && !resilie.includes('toutes ses lignes doivent avoir une date de fin'), 'pas l’aide d’un contrat non résilié');
  assert.doesNotMatch(resilie, /(?<!\p{L})\p{Lu}{2,}(?!\p{L})/u, 'aucun sigle');
});

// Lot K-3a-3b, cadrage, périmètre 7 : aide de la clôture d'un contrat résilié avec la facturation jusqu'au terme, qui dit ce que
// fait le serveur (routes.ts, PATCH …/statut ; refusClotureEngagementRestant, engagementRestant.ts) : date d'effet atteinte ;
// facture de l'engagement restant émise, sauf s'il n'y a rien à facturer (un brouillon en cours refuse la clôture) ; aucune
// facture au-delà du terme ; lignes ouvertes closes au terme (borne des sommes dues), ou à la veille de leur début ; contrat de
// maintenance d'abord. Servie seulement si `resiliationJusquAuTerme` est vrai. Écarte : l'aide d'un contrat résilié sans ce choix
// (« closes à la date d'effet », faux ici) ; une aide qui tairait la facture de l'engagement restant ; une aide servie sur un
// simple contrat résilié ; un sigle.
test('aide de la clôture d’un contrat résilié jusqu’au terme : facture de l’engagement restant émise, aucune facture au-delà du terme, lignes closes au terme ; servie seulement avec le choix noté', () => {
  const aides = textesDEcran('pages/ContratRecurrentDetail.tsx').filter((t) => t.startsWith('Le contrat passera « Terminé »') && t.includes('engagement restant'));
  assert.deepEqual(aides, ['Le contrat passera « Terminé » et ne se modifiera plus. La date d’effet de la résiliation doit être atteinte, la facture de l’engagement restant doit être émise (sauf s’il n’y a rien à facturer jusqu’au terme), et aucune facture ne doit couvrir un jour après le terme de l’engagement. Ses lignes encore ouvertes prendront pour date de fin le terme (la veille de leur début pour une ligne qui commence après) ; une ligne déjà clôturée garde sa date. Un contrat de maintenance actif ou suspendu rattaché doit d’abord être détaché ou clôturé.']);
  assert.doesNotMatch(aides[0], /(?<!\p{L})\p{Lu}{2,}(?!\p{L})/u, 'aucun sigle');
  const page = readFileSync(path.join(SOURCES_CLIENT, 'pages/ContratRecurrentDetail.tsx'), 'utf8').replace(/\s+/g, ' ');
  // Depuis K-6b : l'aide d'une location financée passe d'abord (une location n'a pas de résiliation) ; la suite est inchangée.
  assert.ok(page.includes(": dialogue === 'TERMINE' && resilie && contrat.resiliationJusquAuTerme === true ? 'Le contrat passera « Terminé » et ne se modifiera plus. La date d’effet de la résiliation doit être atteinte, la facture de l’engagement restant"), 'aide servie à un contrat résilié avec le choix noté seulement, avant celle d’un contrat résilié');
  // Le serveur refuse bien la clôture sur un brouillon en cours et sur un engagement restant non nul jamais facturé.
  const engagement = source('src/domaines/contratsRecurrents/engagementRestant.ts');
  assert.ok(engagement.includes('Le brouillon de la facture de l’engagement restant est en cours : émettez-le ou abandonnez-le avant de clôturer le contrat.'));
  assert.ok(engagement.includes('if (calcul.totalHt === 0) return null;'), 'rien à facturer : la clôture passe sans facture');
});

// Lot K-3a-3b, cadrage, périmètre 2 : dans le bloc « Résiliation notée », la ligne « Facturation jusqu’au terme » : « Oui, par une
// facture unique jusqu’au JJ-MM-AAAA » quand le choix est noté (terme figé par le serveur à la résiliation), et pas de ligne
// sinon. Écarte : une ligne « Non » ajoutée sans le choix ; le terme en ISO ou reculé d'un jour (1er janvier sous UTC−9) ; une
// ligne affichée sans terme ; une ligne affichée sans résiliation.
test('résiliation, fiche : ligne « Facturation jusqu’au terme » « Oui, par une facture unique jusqu’au JJ-MM-AAAA » avec le choix noté ; absente sans lui', () => {
  const contrat = (extra: Record<string, unknown> = {}) => ({ ...enBase(), lignes: [], ...extra }) as unknown as ContratRecurrent;
  const cinq = lignesResiliation(contrat(RESILIE));
  assert.equal(LIBELLE_JUSQU_AU_TERME, 'Facturation jusqu’au terme');
  assert.deepEqual(lignesResiliation(contrat({ ...RESILIE, resiliationJusquAuTerme: true, resiliationTermeLe: '2028-01-01T00:00:00.000Z' })), [
    ...cinq, ['Facturation jusqu’au terme', 'Oui, par une facture unique jusqu’au 01-01-2028'],
  ]);
  assert.deepEqual(lignesResiliation(contrat({ ...RESILIE, resiliationJusquAuTerme: true, resiliationTermeLe: '2027-12-31' })).at(-1), ['Facturation jusqu’au terme', 'Oui, par une facture unique jusqu’au 31-12-2027']);
  for (const extra of [{ resiliationJusquAuTerme: false, resiliationTermeLe: null }, { resiliationJusquAuTerme: undefined }, { resiliationJusquAuTerme: true, resiliationTermeLe: null }]) {
    assert.deepEqual(lignesResiliation(contrat({ ...RESILIE, ...extra })), cinq, JSON.stringify(extra));
  }
  assert.equal(cinq.length, 5);
  assert.deepEqual(lignesResiliation(contrat({ resiliationJusquAuTerme: true, resiliationTermeLe: '2027-12-31' })), [], 'sans résiliation : aucune ligne');
});

// N12 du contrôle du cadrage de K-3a-3b : l'historique d'une résiliation notée avec la facturation jusqu'au terme dit le choix et
// le terme (entrée RESILIATION écrite par le serveur : contrat après, avec resiliationJusquAuTerme et resiliationTermeLe à minuit
// UTC). Écarte : le choix tu ; le terme en ISO ou reculé d'un jour ; une troisième ligne écrite pour une résiliation sans le choix
// (faux, ou vrai sans terme) ; une valeur non booléenne (« true » écrit en texte) prise pour le choix.
test('historique d’une résiliation jusqu’au terme : troisième ligne « Engagement restant facturé jusqu’au terme, le JJ-MM-AAAA, par une facture unique » ; rien de plus sans le choix', () => {
  const deux = ['Résiliation reçue le 10-02-2027 ; dernier jour du service : 17-03-2027', 'Initiative : le client ; nature : Ordinaire, avec le préavis du contrat'];
  assert.deepEqual(resumeEntree(entree('RESILIATION', enBase(), enBase({ ...RESILIE, resiliationJusquAuTerme: true, resiliationTermeLe: '2028-01-01T00:00:00.000Z' }))), [
    ...deux, 'Engagement restant facturé jusqu’au terme, le 01-01-2028, par une facture unique',
  ]);
  for (const extra of [{ resiliationJusquAuTerme: false, resiliationTermeLe: null }, { resiliationJusquAuTerme: true, resiliationTermeLe: null }, { resiliationJusquAuTerme: 'true', resiliationTermeLe: '2028-01-01T00:00:00.000Z' }, {}]) {
    assert.deepEqual(resumeEntree(entree('RESILIATION', enBase(), enBase({ ...RESILIE, ...extra }))), deux, JSON.stringify(extra));
  }
});

// Cadrage v2, « Journaux » (C8) : la remise du contrat dans l'historique, « Remise pour paiement d’avance : 10 % → 5 % », vide
// « — » ; le prix de la période saisi dans le résumé d'un ajout de ligne. Écarte : une remise brute (« 7.5 », « null ») ou en
// fraction ; une remise absente du résumé d'une modification ; le mot « escompte » (N1) ; un prix saisi nul effacé (test de
// vérité au lieu du type) ; un prix saisi affiché sur une ligne qui n'en a pas.
test('historique du correctif : « Remise pour paiement d’avance : 10 % → 5 % », vide « — » ; prix de la période saisi dans l’ajout d’une ligne, nul compris', () => {
  assert.deepEqual(resumeEntree(entree('MODIFICATION', enBase({ tauxRemise: 10 }), enBase({ tauxRemise: 5, updatedAt: '2026-11-29T09:00:00.000Z' }))), ['Remise pour paiement d’avance : 10 % → 5 %']);
  assert.deepEqual(resumeEntree(entree('MODIFICATION', enBase({ tauxRemise: null }), enBase({ tauxRemise: 7.5 }))), ['Remise pour paiement d’avance : — → 7,5 %']);
  assert.deepEqual(resumeEntree(entree('MODIFICATION', enBase({ periodiciteFacturationMois: 3, tauxRemise: 16.67 }), enBase({ periodiciteFacturationMois: 1, tauxRemise: null }))), [
    'Périodicité de facturation : Trimestrielle → Mensuelle', 'Remise pour paiement d’avance : 16,67 % → —',
  ]);
  assert.deepEqual(resumeEntree(entree('MODIFICATION', enBase({ tauxRemise: 5 }), enBase({ tauxRemise: 5, libelle: 'Autre' }))), ['Libellé : Télésurveillance du siège → Autre'], 'remise inchangée : non listée');
  const saisie = ligneEnBase({ designation: 'Télésurveillance', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, periodePrix: 'MOIS', tauxTva: 20, dateDebut: '2027-01-01T00:00:00.000Z' });
  assert.deepEqual(resumeEntree(entree('AJOUT_LIGNE', null, { ...saisie, prixPeriodeHt: 1000 })), [
    `Ligne ajoutée : Télésurveillance · Prestation · quantité 1 · prix unitaire HT 100,00${NBSP}€ par mois · prix de la période HT saisi 1${NNBSP}000,00${NBSP}€ par unité · TVA 20 % · à partir du 01-01-2027`,
  ]);
  assert.deepEqual(resumeEntree(entree('AJOUT_LIGNE', null, { ...saisie, prixPeriodeHt: 0 })), [
    `Ligne ajoutée : Télésurveillance · Prestation · quantité 1 · prix unitaire HT 100,00${NBSP}€ par mois · prix de la période HT saisi 0,00${NBSP}€ par unité · TVA 20 % · à partir du 01-01-2027`,
  ]);
  assert.deepEqual(resumeEntree(entree('AJOUT_LIGNE', null, { ...saisie, prixPeriodeHt: null })), [
    `Ligne ajoutée : Télésurveillance · Prestation · quantité 1 · prix unitaire HT 100,00${NBSP}€ par mois · TVA 20 % · à partir du 01-01-2027`,
  ]);
  for (const e of [entree('MODIFICATION', enBase({ tauxRemise: 10 }), enBase({ tauxRemise: 5 })), entree('AJOUT_LIGNE', null, { ...saisie, prixPeriodeHt: 1000 })]) {
    for (const ligne of resumeEntree(e)) assert.ok(!/escompte|null|undefined|NaN/i.test(ligne), `pas d’« escompte » ni de valeur brute : « ${ligne} »`);
  }
});

// Horodatage d'une entrée au fuseau de la société, et non à celui du processus (UTC-9 ici) : 23:30 UTC le 29-11-2026 est le
// 30-11-2026 à 00:30 à Paris (le 29-11-2026 à 14:30 à Tahiti-Gambier).
test('horodatage d’une entrée : JJ-MM-AAAA HH:MM au fuseau de la société ; vide pour une date illisible', () => {
  assert.equal(horodatageEntree({ createdAt: '2026-11-29T23:30:00.000Z' }, 'Europe/Paris'), '30-11-2026 00:30');
  assert.equal(horodatageEntree({ createdAt: '2026-07-01T06:05:00.000Z' }, 'Europe/Paris'), '01-07-2026 08:05');
  assert.equal(horodatageEntree({ createdAt: 'pas une date' }, 'Europe/Paris'), '');
});

// Audit des montants de K-1a-3, C1 (mutants survivants : historique). L'historique d'un ajout de ligne écrit ses montants
// comme le tableau des lignes : un prix nul (« 0,00 € », une ligne offerte), une TVA nulle (« 0 % ») et une quantité au
// millième (« 2,125 »). Écarte : un prix ou une TVA nuls effacés du résumé (test de vérité au lieu du type) ; une quantité
// écrite à deux décimales au plus (« 2,13 », fmtNombreHeures).
test('historique d’un ajout de ligne : prix nul « 0,00 € », TVA « 0 % », quantité au millième « 2,125 »', () => {
  const ajout = entree('AJOUT_LIGNE', null, ligneEnBase({ designation: 'Mise en service offerte', quantite: 2.125, prixUnitaireHt: 0, periodePrix: 'MOIS', tauxTva: 0 }));
  assert.deepEqual(resumeEntree(ajout), [`Ligne ajoutée : Mise en service offerte · Article · quantité 2,125 · prix unitaire HT 0,00${NBSP}€ par mois · TVA 0 % · à partir du 01-02-2027`]);
});

// Audit des montants de K-1a-3, C1 (mutants survivants : saisie d'une ligne). Chaque champ de montant de la saisie d'une ligne
// (components/SaisieLigneContrat.tsx) porte le motif aux bornes de lireLigne (server/src/domaines/contratsRecurrents/lignes.ts),
// relevées dans ses sources : quantité strictement positive, neuf chiffres, trois décimales ; prix unitaire HT nul admis, dix
// chiffres, deux décimales ; taux de TVA, trois chiffres, deux décimales (le serveur juge ensuite le taux français). Chaque
// champ est requis, en texte décimal, et sa valeur est la saisie telle que tapée. Relevé par le parseur TypeScript : seul le JSX
// compte. Écarte : une quantité au motif du prix (« 2,125 » refusé par le navigateur, alors que le serveur l'admet) ; un prix au
// motif de la quantité ou strictement positif (une ligne à 0,00 € refusée) ; un champ sans motif ; un motif plus large ou plus
// étroit que le serveur.
const SAISIE_LIGNE = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'components', 'SaisieLigneContrat.tsx'), 'utf8');
function champDuLibelle(texte: string, libelle: string): Record<string, string> {
  const arbre = ts.createSourceFile('SaisieLigneContrat.tsx', texte, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const trouves: Record<string, string>[] = [];
  const visiter = (noeud: ts.Node): void => {
    if (ts.isJsxElement(noeud) && noeud.openingElement.tagName.getText(arbre) === 'label') {
      const premierTexte = noeud.children.find((enfant): enfant is ts.JsxText => ts.isJsxText(enfant) && enfant.text.trim() !== '');
      const champ = noeud.children.find((enfant): enfant is ts.JsxSelfClosingElement => ts.isJsxSelfClosingElement(enfant) && enfant.tagName.getText(arbre) === 'input');
      if (premierTexte?.text.trim() === libelle && champ) {
        const attributs: Record<string, string> = {};
        for (const attribut of champ.attributes.properties) {
          if (!ts.isJsxAttribute(attribut)) continue;
          const valeur = attribut.initializer;
          attributs[attribut.name.getText(arbre)] = !valeur ? 'true' : ts.isStringLiteral(valeur) ? valeur.text : ts.isJsxExpression(valeur) && valeur.expression ? valeur.expression.getText(arbre) : '';
        }
        trouves.push(attributs);
      }
    }
    ts.forEachChild(noeud, visiter);
  };
  visiter(arbre);
  assert.equal(trouves.length, 1, `un seul champ « ${libelle} »`);
  return trouves[0];
}

test('saisie d’une ligne : quantité, prix unitaire HT et TVA aux motifs des bornes du serveur (quantité au millième, prix nul admis), requis, saisies telles que tapées', () => {
  const champs = [
    ['Quantité', 'MOTIF_QUANTITE_DEVIS', 'TITRE_QUANTITE_DEVIS', 'ligne.quantite'],
    ['Prix unitaire HT (€)', 'MOTIF_PRIX_DEVIS', 'TITRE_PRIX_DEVIS', 'ligne.prixUnitaireHt'],
    ['Taux de TVA (%)', 'MOTIF_TVA_DEVIS', 'TITRE_TVA_DEVIS', 'ligne.tauxTva'],
  ] as const;
  for (const [libelle, motif, titre, valeur] of champs) {
    const champ = champDuLibelle(SAISIE_LIGNE, libelle);
    assert.deepEqual([champ.pattern, champ.title, champ.value, champ.required, champ.inputMode, champ.type], [motif, titre, valeur, 'true', 'decimal', undefined], libelle);
  }
  // Bornes de lireLigne, relevées dans ses sources : nombreDecimalNonNegatif(item.<champ>, entiers, zéro admis, décimales).
  const bornes = (champ: string) => {
    const appel = LIGNES.match(new RegExp(`nombreDecimalNonNegatif\\(item\\.${champ}, (\\d+)(?:, (true|false))?(?:, (\\d+))?\\)`));
    assert.ok(appel, `bornes de ${champ} relevées dans lignes.ts`);
    return { entiers: Number(appel[1]), zero: appel[2] === 'true', decimales: appel[3] ? Number(appel[3]) : 2 };
  };
  assert.deepEqual([bornes('quantite'), bornes('prixUnitaireHt'), bornes('tauxTva')], [
    { entiers: 9, zero: false, decimales: 3 }, { entiers: 10, zero: true, decimales: 2 }, { entiers: 3, zero: true, decimales: 2 },
  ], 'témoin du relevé');
  const compiler = (motif: string) => new RegExp(`^(?:${motif})$`, 'v');
  const admiseParLeServeur = (saisie: string, b: ReturnType<typeof bornes>) =>
    new RegExp(`^\\d{1,${b.entiers}}(?:[,.]\\d{1,${b.decimales}})?$`).test(saisie) && (b.zero || /[1-9]/.test(saisie));
  const entiers = ['0', '00', '1', '01', '7', '10', '100', '999', '1000', '123456789', '0123456789', '1234567890', '12345678901'];
  const decimales = ['', ',0', ',00', ',000', ',0000', ',5', ',05', ',50', ',125', ',001', ',1255', '.5', '.125', '.00'];
  const saisies = [...entiers.flatMap((e) => decimales.map((d) => `${e}${d}`)), '', ' 1', '1 ', '-1', '1e3', ',5', '1,', '1 000', '1,5,5', '5,5 %'];
  for (const [motif, champ] of [[MOTIF_QUANTITE_DEVIS, 'quantite'], [MOTIF_PRIX_DEVIS, 'prixUnitaireHt'], [MOTIF_TVA_DEVIS, 'tauxTva']] as const) {
    const b = bornes(champ);
    const ecarts = saisies.filter((saisie) => compiler(motif).test(saisie) !== admiseParLeServeur(saisie, b));
    assert.deepEqual(ecarts, [], `${champ} : saisies où le motif diffère du serveur`);
  }
  // Témoins nommés.
  assert.deepEqual(['0', '0,00', '49,90', '9999999999,99'].map((s) => compiler(MOTIF_PRIX_DEVIS).test(s)), [true, true, true, true], 'prix nul ou au plafond admis');
  assert.deepEqual(['18,755', '10000000000'].map((s) => compiler(MOTIF_PRIX_DEVIS).test(s)), [false, false], 'prix au millième ou au-delà du plafond refusé');
  assert.deepEqual(['2,125', '0,001', '1', '2,5'].map((s) => compiler(MOTIF_QUANTITE_DEVIS).test(s)), [true, true, true, true], 'quantité au millième admise');
  assert.deepEqual(['0', '0,000', '2,1255'].map((s) => compiler(MOTIF_QUANTITE_DEVIS).test(s)), [false, false, false], 'quantité nulle ou au dix-millième refusée');
});

// Lot K-1b-3 (cadrage K-1b-3 v2, § 8.1 ; N5 de #822, commentaire 7642576150 : « L’écran de K-1b-3 devra convertir les deux en
// `JJ-MM-AAAA`, sans décalage de fuseau. Un test unitaire du client est à inscrire au cadrage de K-1b-3. ») : l'API rend un même
// jour sous deux formes, AAAA-MM-JJ (`aujourdhui`, périodes de l'aperçu) et ISO avec heure (dates seules de la facture). jourDe les
// écrit en JJ-MM-AAAA, y compris une heure tardive, sans lire de Date : prouvé (1) en rendant Date inutilisable pendant l'appel,
// (2) sous deux fuseaux extrêmes du processus, Pacific/Kiritimati (UTC+14) et America/Los_Angeles (UTC−7 fin mars, heure d’été), dans des
// processus fils. Témoin : sous Kiritimati, une lecture par Date du 31-03-2025 à 23:00 UTC donnerait le 01-04-2025, et sous Los
// Angeles celle du 31-03-2025 à minuit UTC le 30-03-2025. Lectures écartées : `new Date(iso).toLocaleDateString()`,
// `formatDateOnly` sans fuseau, un découpage qui ignorerait l'heure en la lisant au fuseau du processus.
test('dates de l’API sous leurs deux formes (AAAA-MM-JJ et ISO avec heure, même tardive) : jourDe rend « 31-03-2025 » sans lire de Date, sous Pacific/Kiritimati comme sous America/Los_Angeles (N5 de #822)', () => {
  const formes = ['2025-03-31', '2025-03-31T00:00:00.000Z', '2025-03-31T23:00:00.000Z'];
  const DateReelle = globalThis.Date;
  const piege = new Proxy(DateReelle, {
    construct() { throw new Error('jourDe ne doit pas construire de Date'); },
    apply() { throw new Error('jourDe ne doit pas appeler Date'); },
    get(cible, cle, recepteur) {
      if (cle === 'parse' || cle === 'UTC' || cle === 'now') return () => { throw new Error(`jourDe ne doit pas appeler Date.${String(cle)}`); };
      return Reflect.get(cible, cle, recepteur);
    },
  });
  let rendus: string[];
  globalThis.Date = piege as DateConstructor;
  try { rendus = formes.map((forme) => jourDe(forme)); } finally { globalThis.Date = DateReelle; }
  assert.deepEqual(rendus, ['31-03-2025', '31-03-2025', '31-03-2025']);

  const module = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'lib', 'contratsRecurrents.ts');
  const script = `import { jourDe } from ${JSON.stringify(module)};
const formes = ${JSON.stringify(formes)};
const temoin = [new Date('2025-03-31T23:00:00.000Z').getDate(), new Date('2025-03-31T00:00:00.000Z').getDate()];
console.log(JSON.stringify({ fuseau: Intl.DateTimeFormat().resolvedOptions().timeZone, rendus: formes.map((f) => jourDe(f)), temoin }));`;
  for (const [fuseau, temoin] of [['Pacific/Kiritimati', [1, 31]], ['America/Los_Angeles', [31, 30]]] as const) {
    const fils = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], { env: { ...process.env, TZ: fuseau }, encoding: 'utf8', timeout: 60_000 });
    assert.equal(fils.status, 0, `${fuseau} : ${fils.stderr}`);
    const lu = JSON.parse(fils.stdout.trim().split('\n').at(-1) as string) as { fuseau: string; rendus: string[]; temoin: number[] };
    assert.equal(lu.fuseau, fuseau, 'fuseau du processus fils appliqué');
    assert.deepEqual(lu.temoin, [...temoin], `${fuseau} : témoin, une lecture par Date s’y décalerait`);
    assert.deepEqual(lu.rendus, ['31-03-2025', '31-03-2025', '31-03-2025'], fuseau);
  }
});

// --- Lot (k), K-4a : taux d'augmentation annuelle d'un abonnement ---
// NK-16 (réponse de Nelson du 13-12-2026 : « un pourcentage a parametrer sera dans les parametre. Si 0 pas d'augmentation
// automatique ») et réponse du 21-12-2026, « Copié sur chaque contrat » ; cadrage K-4, périmètre 1 et 2 (sous-lot K-4a) : le
// taux d'un abonnement s'affiche sur sa fiche, 0 se lit « aucune augmentation » ; une maintenance n'a pas de taux. Écarte :
// « 2.5 % » (point décimal) ; « 2,50 % » (deux décimales imposées) ; « 1,3 % » pour 1,25 (une décimale) ; « 0 % » ou « — »
// pour 0 (un test de vérité confondrait 0 et l'absence de taux) ; « Aucune (0 %) » pour un taux absent.
test('augmentation annuelle lisible : « — » sans taux, « Aucune (0 %) » pour 0, sinon le taux au format français (« 2,5 % », « 1,25 % », « 99,99 % »)', () => {
  assert.equal(LIBELLE_AUGMENTATION, 'Augmentation annuelle');
  assert.equal(augmentationLisible(null), '—');
  assert.equal(augmentationLisible(undefined), '—');
  assert.equal(augmentationLisible(0), 'Aucune (0 %)');
  assert.equal(augmentationLisible(2.5), '2,5 %');
  assert.equal(augmentationLisible(3), '3 %');
  assert.equal(augmentationLisible(1.25), '1,25 %');
  assert.equal(augmentationLisible(0.01), '0,01 %');
  assert.equal(augmentationLisible(99.99), '99,99 %');
});

// Cadrage K-4, périmètre 2 : « copié du paramètre à la création (le formulaire le préremplit, modifiable) ; NULL sur une
// maintenance » ; brief K-4a : sans la clé, le serveur copie le taux des paramètres ; avec la clé, il la lit (virgule admise) et
// refuse le vide ; une maintenance avec un taux est refusée. corpsCreation envoie donc la saisie de l'abonnement telle que tapée,
// rognée, et jamais la clé pour une maintenance ni pour un type non choisi. Écarte : une saisie convertie (« 2.5 » au lieu de
// « 2,5 ») ou en nombre ; une saisie non rognée (« ␣3,75␣ ») ; un zéro omis (test de vérité : la copie du paramètre
// remplacerait le 0 saisi) ; un vide omis (le serveur copierait le paramètre au lieu de refuser la saisie effacée) ; la clé
// envoyée pour une maintenance (refusée par le serveur) ; la clé envoyée sans saisie (le serveur ne copierait plus le paramètre).
test('création : l’augmentation annuelle d’un abonnement part telle que tapée et rognée, zéro et vide compris ; sans saisie fournie, pas de clé (copie des paramètres) ; jamais pour une maintenance ni sans type', () => {
  assert.deepEqual(corpsCreation({ ...entete, tauxAugmentation: '2,5' }, options(), []), {
    clientId: 'client-1', type: 'ABONNEMENT', libelle: 'Télésurveillance du siège', dateDebut: '15-01-2027', periodiciteFacturationMois: '3', terme: 'A_ECHOIR',
    tauxRemise: null, tauxAugmentation: '2,5', dureeEngagementMois: null, preavisMois: '',
  });
  const envoye = (tauxAugmentation: string | undefined, type: ContratRecurrent['type'] | '' = 'ABONNEMENT') => {
    const corps = corpsCreation({ ...entete, type, tauxAugmentation }, options(), []);
    return Object.hasOwn(corps, 'tauxAugmentation') ? corps.tauxAugmentation : 'clé absente';
  };
  assert.equal(envoye('  3,75 '), '3,75', 'saisie rognée');
  assert.equal(envoye('3.75'), '3.75', 'point gardé tel que tapé');
  assert.equal(envoye('0'), '0', 'zéro envoyé : aucune augmentation');
  assert.equal(envoye(''), '', 'vide envoyé : le serveur le refuse');
  assert.equal(envoye('   '), '', 'blancs seuls : vide envoyé');
  assert.equal(envoye(undefined), 'clé absente', 'sans saisie fournie : le serveur copie le taux des paramètres');
  for (const saisie of ['2,5', '0', '', undefined]) {
    assert.equal(envoye(saisie, 'MAINTENANCE'), 'clé absente', `maintenance, saisie ${JSON.stringify(saisie)}`);
    assert.equal(envoye(saisie, ''), 'clé absente', `type non choisi, saisie ${JSON.stringify(saisie)}`);
  }
  // La saisie de l'augmentation ne change rien d'autre au corps.
  const sans = corpsCreation(entete, options({ engagement: 'AVEC', dureeEngagementMois: '24', reconductionTacite: 'OUI' }), []);
  const avec = corpsCreation({ ...entete, tauxAugmentation: '4' }, options({ engagement: 'AVEC', dureeEngagementMois: '24', reconductionTacite: 'OUI' }), []);
  assert.deepEqual(avec, { ...sans, tauxAugmentation: '4' });
});

// Cadrage K-4, périmètre 2 : modification « journalisé MODIFICATION_TAUX_AUGMENTATION avec avant/après » ; brief K-4a : avant et
// après sont le contrat complet. Le résumé de l'historique ne dit que le taux, sous le libellé de la fiche. Écarte : un taux brut
// (« 2.5 », « null ») ; 0 lu « — » (test de vérité) ; « 0 % » au lieu de « Aucune (0 %) » ; un résumé vide (l'écran afficherait
// une écriture muette) ; les autres champs du contrat (identiques avant et après) listés comme changés.
test('historique de l’augmentation annuelle : « Augmentation annuelle : Aucune (0 %) → 2,5 % », au format français, sans valeur brute ni autre champ', () => {
  const resume = (avant: number | null, apres: number | null) => resumeEntree(entree('MODIFICATION_TAUX_AUGMENTATION',
    enBase({ tauxAugmentation: avant, tauxRemise: null }), enBase({ tauxAugmentation: apres, tauxRemise: null, updatedAt: '2026-11-29T09:00:00.000Z' })));
  assert.deepEqual(resume(0, 2.5), ['Augmentation annuelle : Aucune (0 %) → 2,5 %']);
  assert.deepEqual(resume(2.5, 0), ['Augmentation annuelle : 2,5 % → Aucune (0 %)']);
  assert.deepEqual(resume(1.25, 99.99), ['Augmentation annuelle : 1,25 % → 99,99 %']);
  assert.deepEqual(resume(3, 0.01), ['Augmentation annuelle : 3 % → 0,01 %']);
  assert.equal(LIBELLES_ACTION.MODIFICATION_TAUX_AUGMENTATION, 'Modification de l’augmentation annuelle');
  for (const ligne of [...resume(0, 2.5), ...resume(1.25, 99.99)]) {
    assert.ok(!/\d\.\d|null|undefined|NaN|MODIFICATION_TAUX_AUGMENTATION|\{/.test(ligne), `pas de valeur brute : « ${ligne} »`);
  }
});

// Textes d'écran du lot K-4a (brief K-4a, point 3 : « Les textes d'écran ne contiennent aucun sigle hors de la liste
// admise ») : constantes de lib/contratsRecurrents.ts, textes des deux composants du lot (réglage de la société, modification
// depuis la fiche) et textes du formulaire et de la fiche qui parlent de l'augmentation, relevés par le parseur TypeScript.
// Aucune liste de sigles admis n'a été trouvée dans le dépôt : aucun sigle n'est admis dans ces textes (aucun n'y est utile).
// Cadrage K-4, périmètre 1 (« 0 % = aucune augmentation ; copié à la création d'un abonnement, sans effet sur les contrats
// existants ») et périmètre 2 (avertissement non bloquant à la modification : la hausse doit être prévue au contrat signé ;
// pour un client particulier, une hausse non prévue à la signature est interdite). Les trois champs de saisie du taux portent
// le motif de la remise (mêmes bornes que le serveur : au moins 0, moins de 100, deux décimales), et l'exemple du titre l'est.
const SOURCES_CLIENT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
function textesDEcran(relatif: string): string[] {
  const texte = readFileSync(path.join(SOURCES_CLIENT, relatif), 'utf8');
  const arbre = ts.createSourceFile(relatif, texte, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const textes: string[] = [];
  const attributsTechniques = new Set(['className', 'id', 'htmlFor', 'type', 'inputMode', 'key', 'role', 'pattern', 'to', 'aria-describedby']);
  const technique = (noeud: ts.Node): boolean => {
    for (let p: ts.Node | undefined = noeud.parent; p; p = p.parent) {
      if (ts.isImportDeclaration(p) || ts.isCaseClause(p)) return true;
      // Comparaison à un code (« type === 'ABONNEMENT' ») ; un texte de repli (« data.error || '…' ») reste un texte d'écran.
      if (ts.isBinaryExpression(p) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
        ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(p.operatorToken.kind)) return true;
      if (ts.isJsxAttribute(p) && attributsTechniques.has(p.name.getText(arbre))) return true;
      if (ts.isPropertyAssignment(p) && ['method', 'body'].includes(p.name.getText(arbre))) return true;
      if (ts.isCallExpression(p) && ['apiFetch', 'useState', 'useRef'].includes(p.expression.getText(arbre))) return true;
      if (ts.isJsxElement(p) || ts.isJsxSelfClosingElement(p) || ts.isJsxFragment(p)) break;
    }
    return false;
  };
  const visiter = (noeud: ts.Node): void => {
    if (ts.isJsxText(noeud) && noeud.text.trim()) textes.push(noeud.text.trim());
    else if ((ts.isStringLiteral(noeud) || ts.isNoSubstitutionTemplateLiteral(noeud) || ts.isTemplateHead(noeud) || ts.isTemplateMiddle(noeud) || ts.isTemplateTail(noeud))
      && noeud.text.trim() && !technique(noeud)) textes.push(noeud.text.trim());
    ts.forEachChild(noeud, visiter);
  };
  visiter(arbre);
  return textes;
}
test('textes d’écran de l’augmentation annuelle : en français, sans sigle ; aide du réglage et rappel de la clause du contrat signé ; champs au motif des bornes du serveur', () => {
  const reglage = textesDEcran('components/ReglageAugmentationAbonnements.tsx');
  const modification = textesDEcran('components/AugmentationContrat.tsx');
  const formulaire = textesDEcran('components/FormulaireContratRecurrent.tsx').filter((t) => /augmentation/i.test(t));
  const fiche = textesDEcran('pages/ContratRecurrentDetail.tsx').filter((t) => /augmentation/i.test(t));
  assert.ok(reglage.length >= 5 && modification.length >= 5, 'textes des deux composants relevés');
  assert.ok(formulaire.some((t) => t.includes('0 : aucune augmentation')), `formulaire : ${formulaire.join(' | ')}`);
  assert.ok(fiche.includes('Modifier l’augmentation annuelle'), `fiche : ${fiche.join(' | ')}`);
  const tous = [LIBELLE_AUGMENTATION, TITRE_TAUX_AUGMENTATION, RAPPEL_CLAUSE_AUGMENTATION, LIBELLES_ACTION.MODIFICATION_TAUX_AUGMENTATION, ...reglage, ...modification, ...formulaire, ...fiche];
  for (const t of tous) {
    assert.doesNotMatch(t, /(?<!\p{L})\p{Lu}{2,}(?!\p{L})/u, `sigle dans « ${t} »`);
    assert.doesNotMatch(t, /\b(?:null|undefined|NaN|ABONNEMENT|MAINTENANCE|ACTIF)\b/, `valeur brute dans « ${t} »`);
    assert.doesNotMatch(t, /escompte/i, `« escompte » dans « ${t} »`);
  }
  // Aide du réglage (périmètre 1) : 0 % sans augmentation, copie à la création, sans effet sur les contrats existants.
  const aide = reglage.join(' ');
  assert.match(aide, /0 % : aucune augmentation/);
  assert.match(aide, /copié sur chaque abonnement à sa création/);
  assert.match(aide, /ne touche aucun contrat existant/);
  // Rappel de la clause (périmètre 2, avertissement non bloquant ; R-K4-5) : contrat signé et client particulier.
  assert.match(RAPPEL_CLAUSE_AUGMENTATION, /contrat signé avec le client doit prévoir cette augmentation/);
  assert.match(RAPPEL_CLAUSE_AUGMENTATION, /particulier/);
  for (const source of ['components/AugmentationContrat.tsx', 'components/FormulaireContratRecurrent.tsx']) {
    assert.ok(readFileSync(path.join(SOURCES_CLIENT, source), 'utf8').includes('{RAPPEL_CLAUSE_AUGMENTATION}'), `rappel affiché par ${source}`);
  }
  // Les trois champs du taux : motif et titre de l'augmentation.
  for (const source of ['components/ReglageAugmentationAbonnements.tsx', 'components/AugmentationContrat.tsx', 'components/FormulaireContratRecurrent.tsx']) {
    assert.ok(readFileSync(path.join(SOURCES_CLIENT, source), 'utf8').includes('pattern={MOTIF_TAUX_REMISE} title={TITRE_TAUX_AUGMENTATION}'), `champ du taux de ${source}`);
  }
  const motif = new RegExp(`^(?:${MOTIF_TAUX_REMISE})$`, 'v');
  assert.match(TITRE_TAUX_AUGMENTATION, /par exemple 2,5/);
  assert.deepEqual(['0', '2,5', '0,01', '99,99', '3.75'].map((s) => motif.test(s)), [true, true, true, true, true]);
  assert.deepEqual(['100', '100,00', '2,555', '-1', '', 'deux'].map((s) => motif.test(s)), [false, false, false, false, false, false]);
});

// --- Lot (k), K-4b : pose des augmentations annuelles (réponses de Nelson du 21-12-2026 : « 1er janvier, après 12 mois au
// moins », « Prix en cours + %, centime proche » et « Oui, les huit choix prudents ») ---

// Choix 8 : l'entrée AUGMENTATION_LIGNE du journal du contrat ; le résumé dit la ligne, le taux, la date d'effet au format
// JJ-MM-AAAA et les prix au centime en devise. Écarte : un prix brut (« 49.8 »), une date ISO, un taux « 2.5 % » ou « 0.01 » ; le
// prix de la ligne close répété comme nouveau prix ; un prix de la période saisi omis quand il change ; un prix de la période
// « null » ou « — » affiché quand il n'y en a pas.
test('historique de l’augmentation d’une ligne : « Ligne « … » augmentée de 2,5 % au 01-01-2027 : prix unitaire HT 49,80 € → 51,05 € par mois », prix de la période saisi s’il y en a un', () => {
  assert.equal(LIBELLES_ACTION.AUGMENTATION_LIGNE, 'Augmentation annuelle d’une ligne');
  assert.deepEqual(resumeEntree(entreeAugmentation()), [`Ligne « Télésurveillance » augmentée de 2,5 % au 01-01-2027 : prix unitaire HT 49,80${NBSP}€ → 51,05${NBSP}€ par mois`]);
  assert.deepEqual(resumeEntree(entreeAugmentation({ taux: 0.01, prix: 50, nouveau: 50.01 })), [`Ligne « Télésurveillance » augmentée de 0,01 % au 01-01-2027 : prix unitaire HT 50,00${NBSP}€ → 50,01${NBSP}€ par mois`]);
  assert.deepEqual(resumeEntree(entreeAugmentation({ prix: 10.19, nouveau: 10.44, periode: 122.28, nouvellePeriode: 125.28 })),
    [`Ligne « Télésurveillance » augmentée de 2,5 % au 01-01-2027 : prix unitaire HT 10,19${NBSP}€ → 10,44${NBSP}€ par mois ; prix de la période HT saisi 122,28${NBSP}€ → 125,28${NBSP}€ par unité`]);
  assert.deepEqual(resumeEntree(entreeAugmentation({ prix: 1234.5, nouveau: 1265.36 })), [`Ligne « Télésurveillance » augmentée de 2,5 % au 01-01-2027 : prix unitaire HT 1${NNBSP}234,50${NBSP}€ → 1${NNBSP}265,36${NBSP}€ par mois`]);
  for (const ligne of [...resumeEntree(entreeAugmentation()), ...resumeEntree(entreeAugmentation({ prix: 10.19, nouveau: 10.44, periode: 122.28, nouvellePeriode: 125.28 }))]) {
    assert.ok(!/\d\.\d|null|undefined|NaN|AUGMENTATION_LIGNE|\{|\d{4}-\d{2}-\d{2}/.test(ligne), `pas de valeur brute : « ${ligne} »`);
  }
});

// Échéancier (K-4b, bloc « Augmentation annuelle ») : le taux et la prochaine date d'effet ; l'augmentation de l'année déjà
// comprise, avec le nombre de lignes (singulier, pluriel). Écarte : « 2.5 % » ; une date ISO ; « 1 lignes » ; une phrase sur
// l'augmentation comprise quand aucune n'est due.
// Première phrase : texte de l'avis de l'expert-comptable du 21-12-2026 sur #976 (précision proposée) ; la date de début « au
// plus tard » est la prochaine date d'effet moins un an (réponse de Nelson du 21-12-2026 : « 1er janvier, après 12 mois au
// moins »). Écarte : la date d'effet elle-même (01-01-2028), la veille de la date d'effet un an plus tôt (31-12-2026), une date
// fixe qui ne suit pas la date d'effet, l'année seule ou une date ISO.
test('phrases de l’échéancier : taux et prochaine date d’effet au format français, lignes commencées au plus tard un an avant ; augmentation de l’année comprise pour 1 ligne ou pour n lignes', () => {
  const info = (dues: number, taux = 2.5, prochaineDateEffet = '2028-01-01') => ({ tauxAugmentation: taux, prochaineDateEffet, alertes: [],
    dues: Array.from({ length: dues }, (_, i) => ({ ligneId: `l-${i}`, dateEffet: '2027-01-01' })) });
  const premiere = 'Augmentation annuelle de 2,5 % : le 01-01-2028, les lignes sans date de fin commencées au plus tard le 01-01-2027 seront augmentées, sauf exclusion signalée ; d’ici là, l’échéancier les montre au prix en cours.';
  assert.deepEqual(phrasesAugmentation(info(0)), [premiere]);
  assert.deepEqual(phrasesAugmentation(info(1)), [premiere, 'Augmentation du 01-01-2027 comprise pour 1 ligne : elle sera enregistrée au prochain passage de la tâche des augmentations ou à la prochaine facture.']);
  assert.deepEqual(phrasesAugmentation(info(3)), [premiere, 'Augmentation du 01-01-2027 comprise pour 3 lignes : elle sera enregistrée au prochain passage de la tâche des augmentations ou à la prochaine facture.']);
  assert.equal(phrasesAugmentation(info(0, 1.25))[0].slice(0, 32), 'Augmentation annuelle de 1,25 % ');
  // Date « au plus tard » : exactement une année de moins que la date d'effet, qui la suit (01-01-2031 → 01-01-2030).
  assert.deepEqual(phrasesAugmentation(info(0, 2.5, '2031-01-01')), ['Augmentation annuelle de 2,5 % : le 01-01-2031, les lignes sans date de fin commencées au plus tard le 01-01-2030 seront augmentées, sauf exclusion signalée ; d’ici là, l’échéancier les montre au prix en cours.']);
});

// Liste des augmentations à venir : les états sont exactement ceux que le serveur écrit (augmentationsPose.ts, « etat: '…' »),
// chacun en français. Écarte : un état du serveur sans libellé (l'écran afficherait « undefined ») ; un libellé d'un état que le
// serveur n'écrit pas ; un code brut.
test('états de la liste des augmentations : exactement les quatre états du serveur, libellés en français', () => {
  const serveur = readFileSync(path.join(racineServeur, 'src/domaines/contratsRecurrents/augmentationsPose.ts'), 'utf8');
  const etats = [...new Set([...serveur.matchAll(/etat: '([A-Z_]+)'/g)].map((m) => m[1]))].sort();
  assert.deepEqual(etats, ['A_POSER', 'NON_POSEE', 'PREVUE', 'SANS_AUGMENTATION'], 'états relevés dans le serveur');
  assert.deepEqual(cles(LIBELLES_ETAT_AUGMENTATION), etats);
  assert.deepEqual(LIBELLES_ETAT_AUGMENTATION, { A_POSER: 'Due, à enregistrer', PREVUE: 'Prévue', NON_POSEE: 'Non posée cette année', SANS_AUGMENTATION: 'Sans augmentation' });
  for (const [code, libelle] of Object.entries(LIBELLES_ETAT_AUGMENTATION)) assert.ok(!/_|^[A-Z]{3,}$/.test(libelle) && libelle !== code, `${code} : « ${libelle} »`);
});

// Écran « Augmentations annuelles à venir » (K-4b) et bloc de l'échéancier : textes en français, sans sigle ni valeur brute ;
// la page est ouverte aux comptes du registre (route de App.tsx sous ROLES_CONTRATS_RECURRENTS, déclarée avant /:id) et
// atteinte depuis la liste des contrats (« Augmentations à venir ») et depuis l'échéancier ; l'aide du réglage ne dit plus que
// les prix ne sont pas augmentés. Écarte : une page sans garde de rôle ; une route masquée par /contrats-recurrents/:id ; un
// lien absent ; l'ancien texte « Les prix ne sont pas encore augmentés automatiquement. » laissé dans l'aide.
test('écran des augmentations à venir : textes français sans sigle, route gardée par les rôles du registre avant /:id, liens depuis la liste et l’échéancier ; aide du réglage à jour', () => {
  const page = textesDEcran('pages/AugmentationsAbonnements.tsx');
  assert.ok(page.includes('Augmentations annuelles à venir') && page.includes('Aucune augmentation à venir.'), page.join(' | '));
  for (const enTete of ['Client', 'Contrat', 'Ligne', 'Date d’effet', 'Taux', 'Prix unitaire HT par mois', 'Prix de la période HT saisi, par unité', 'État']) assert.ok(page.includes(enTete), `en-tête « ${enTete} »`);
  const echeancier = textesDEcran('components/EcheancierContrat.tsx').filter((t) => /augmentation/i.test(t));
  assert.ok(echeancier.includes('Voir les augmentations à venir'), echeancier.join(' | '));
  // « HT » est le seul sigle de ces textes, celui des prix de la fiche (« Prix unitaire HT », LignesContratRecurrent.tsx) et du
  // résumé de l'historique ; aucun autre n'est admis.
  for (const t of [...page, ...echeancier, ...Object.values(LIBELLES_ETAT_AUGMENTATION)]) {
    assert.doesNotMatch(t.replace(/(?<!\p{L})HT(?!\p{L})/gu, ''), /(?<!\p{L})\p{Lu}{2,}(?!\p{L})/u, `sigle dans « ${t} »`);
    assert.doesNotMatch(t, /\b(?:null|undefined|NaN|A_POSER|PREVUE|NON_POSEE|ABONNEMENT)\b/, `valeur brute dans « ${t} »`);
  }
  const app = readFileSync(path.join(SOURCES_CLIENT, 'App.tsx'), 'utf8');
  const route = app.indexOf('path="/contrats-recurrents/augmentations"');
  assert.ok(route > 0 && route < app.indexOf('path="/contrats-recurrents/:id"'), 'route déclarée avant /contrats-recurrents/:id');
  assert.match(app.slice(route, route + 300), /<PrivateRoute requiredRoles=\{ROLES_CONTRATS_RECURRENTS\}>\s*<AugmentationsAbonnements \/>/);
  const listeContrats = readFileSync(path.join(SOURCES_CLIENT, 'pages/ContratsRecurrents.tsx'), 'utf8');
  assert.match(listeContrats, /<Link to="\/contrats-recurrents\/augmentations"[^>]*>Augmentations à venir<\/Link>/);
  assert.ok(readFileSync(path.join(SOURCES_CLIENT, 'components/EcheancierContrat.tsx'), 'utf8').includes('aria-label="Augmentation annuelle"'));
  const aide = textesDEcran('components/ReglageAugmentationAbonnements.tsx').join(' ');
  assert.doesNotMatch(aide, /pas encore augmentés/);
  // Aide complétée selon l'avis de l'expert-comptable du 21-12-2026 sur #976 (réserve 1 : base hors taxes, arrondi, factures
  // émises intactes, clause du contrat signé ou des conditions générales).
  assert.match(aide, /Chaque 1er janvier, Iris augmente, du taux propre à chaque abonnement actif, le prix unitaire hors taxes des lignes sans date de fin commencées douze mois au moins avant cette date, au centime le plus proche ; aucune facture émise n’est modifiée\./);
  assert.match(aide, /Un taux ne s’applique que si le contrat signé, ou les conditions générales acceptées par le client, prévoit l’augmentation\./);
});

// --- Lot (k), K-3a-1 : options du cycle de vie d'un contrat récurrent (réponses de Nelson du 22-12-2026 aux cartes de K-3,
// issue #995 : préavis « Saisi sur chaque contrat », durée de reconduction « De 12 à 60 mois », régime « Oui, association
// proposée ») ---

// Fiche du contrat : trois lignes, « Non renseigné » sur un contrat créé avant le lot (colonnes vides), « Aucun préavis » pour
// 0, « — » pour la durée d'un contrat sans reconduction tacite. Écarte : 0 lu comme vide (test de vérité : « Non renseigné » au
// lieu de « Aucun préavis ») ; « 0 mois » ; une durée affichée sur un contrat sans reconduction tacite ; « Non renseignée »
// au lieu de « — » sans reconduction ; un régime absent lu « Non » ; une valeur brute (null, true).
test('fiche : préavis « Non renseigné », « Aucun préavis », « 3 mois » ; durée de chaque reconduction « — » sans reconduction tacite, « Non renseignée » ou « 24 mois » avec ; régime « Non renseigné », « Oui », « Non »', () => {
  assert.deepEqual([LIBELLE_PREAVIS, LIBELLE_DUREE_RECONDUCTION, LIBELLE_REGIME], ['Préavis de résiliation', 'Durée de chaque reconduction', 'Client consommateur ou non-professionnel']);
  assert.deepEqual([null, undefined, 0, 1, 3, 60].map((preavisMois) => libellePreavis({ preavisMois })), ['Non renseigné', 'Non renseigné', 'Aucun préavis', '1 mois', '3 mois', '60 mois']);
  assert.deepEqual([
    { reconductionTacite: null, dureeReconductionMois: null }, { reconductionTacite: false, dureeReconductionMois: null }, { reconductionTacite: false, dureeReconductionMois: 24 },
    { reconductionTacite: true, dureeReconductionMois: null }, { reconductionTacite: true, dureeReconductionMois: undefined }, { reconductionTacite: true, dureeReconductionMois: 24 },
    { reconductionTacite: true, dureeReconductionMois: 12 },
  ].map(libelleDureeReconduction), ['—', '—', '—', 'Non renseignée', 'Non renseignée', '24 mois', '12 mois']);
  assert.deepEqual([null, undefined, true, false].map((regimeConsommateur) => libelleRegime({ regimeConsommateur })), ['Non renseigné', 'Non renseigné', 'Oui', 'Non']);
  // La fiche les affiche, dans cet ordre, après la reconduction tacite.
  const fiche = readFileSync(path.join(SOURCES_CLIENT, 'pages/ContratRecurrentDetail.tsx'), 'utf8');
  assert.ok(fiche.includes("['Reconduction tacite', libelleReconduction(contrat)],\n    // Options du cycle de vie (lot K-3a-1) : « Non renseigné » sur un contrat créé avant le lot.\n    [LIBELLE_DUREE_RECONDUCTION, libelleDureeReconduction(contrat)], [LIBELLE_PREAVIS, libellePreavis(contrat)], [LIBELLE_REGIME, libelleRegime(contrat)],"), 'trois lignes de la fiche');
});

// Régime proposé à la saisie, d'après le type du client lu à son choix. Écarte : un régime proposé pour une entreprise ou une
// entité publique (au choix : rien de présélectionné, NK-04) ; un particulier ou une association sans proposition ; un type
// inconnu ou non lu (null) qui proposerait « Oui ». Les six types sont ceux du serveur.
test('régime proposé : « Oui » pour un particulier et une association, rien pour les quatre autres types du serveur ni pour un type non lu', () => {
  const types = listeDuServeur(source('src/domaines/clients/metier.ts'), 'TYPES_CLIENT');
  assert.deepEqual(triees(types), triees(['B2B_FRANCE', 'B2B_UE', 'B2B_HORS_UE', 'PARTICULIER', 'ENTITE_PUBLIQUE', 'ASSOCIATION']));
  const attendus: Record<string, 'OUI' | ''> = { PARTICULIER: 'OUI', ASSOCIATION: 'OUI', B2B_FRANCE: '', B2B_UE: '', B2B_HORS_UE: '', ENTITE_PUBLIQUE: '' };
  for (const type of types) assert.equal(regimePropose(String(type)), attendus[String(type)], String(type));
  assert.equal(regimePropose(null), '', 'type non lu');
  assert.equal(regimePropose('particulier'), '', 'type écrit autrement que le serveur');
});

// Avertissement sans refus (avis de l'expert-comptable du 22-12-2026 sur K-3 ; choix par défaut, à confirmer) : régime « Oui » et
// plus de 12 mois saisis. Écarte : un seuil inclusif (12 averti) ; un avertissement sans régime « Oui » (« Non » ou non choisi) ;
// une saisie illisible (décimale, texte, vide) lue comme un nombre ; une saisie entourée de blancs non reconnue.
test('avertissement de reconduction longue : seulement avec le régime « Oui » et plus de 12 mois saisis (13, « 24 », « 60 ») ; ni à 12, ni avec « Non » ou sans régime, ni pour une saisie vide ou illisible', () => {
  for (const [regime, duree, attendu] of [
    ['OUI', '13', true], ['OUI', '24', true], ['OUI', ' 60 ', true], ['OUI', '12', false], ['OUI', '1', false], ['OUI', '', false], ['OUI', '24,5', false], ['OUI', 'deux ans', false],
    ['NON', '24', false], ['', '24', false],
  ] as const) assert.equal(reconductionLongueConsommateur({ regimeConsommateur: regime, dureeReconductionMois: duree }), attendu, `${regime || 'non choisi'}, ${JSON.stringify(duree)}`);
  assert.match(AVERTISSEMENT_RECONDUCTION_CONSOMMATEUR, /consommateur ou un non-professionnel, une reconduction de plus de 12 mois peut être jugée abusive/);
  assert.match(AVERTISSEMENT_RECONDUCTION_CONSOMMATEUR, /juriste/);
});

// Lot K-3b-2 : avertissement T-A6 de l'avis de l'expert-comptable du 23-12-2026 (section 5 ; N-1000-5), sans refus, à la saisie
// des options : régime « Oui » et préavis nul saisi. Texte de l'avis, mot pour mot, apostrophes typographiques. Écarte : un
// avertissement sans régime « Oui » (« Non », non choisi) ; un préavis non nul averti (1, 3) ; une saisie vide ou illisible lue
// comme 0 (« », « 0,5 », « zéro ») ; « 00 » ou « 0 » entouré de blancs non reconnus ; un refus au lieu d'un avertissement.
test('avertissement T-A6 du préavis nul : seulement avec le régime « Oui » et un préavis de 0 saisi (« 0 », « 00 », « 0 » entouré de blancs) ; ni à 1, ni avec « Non » ou sans régime, ni pour une saisie vide ou illisible ; texte de l’avis mot pour mot, affiché sous le préavis sans refus', () => {
  for (const [regime, preavis, attendu] of [
    ['OUI', '0', true], ['OUI', '00', true], ['OUI', ' 0 ', true], ['OUI', '1', false], ['OUI', '3', false], ['OUI', '', false], ['OUI', '   ', false],
    ['OUI', '0,5', false], ['OUI', '-0', false], ['OUI', 'zéro', false], ['NON', '0', false], ['', '0', false],
  ] as const) assert.equal(preavisNulConsommateur({ regimeConsommateur: regime, preavisMois: preavis }), attendu, `${regime || 'non choisi'}, ${JSON.stringify(preavis)}`);
  assert.equal(AVERTISSEMENT_PREAVIS_NUL_CONSOMMATEUR, 'Préavis nul pour un client consommateur ou non-professionnel : il vaut aussi pour la société, qui pourra résilier le contrat sans préavis. La clause qui permet au professionnel de résilier sans préavis d’une durée raisonnable est présumée abusive, sauf preuve contraire (code de la consommation, art. R212-2, 4°, et R212-5). Vérifiez votre contrat avec votre conseil.');
  const formulaire = readFileSync(path.join(SOURCES_CLIENT, 'components/FormulaireContratRecurrent.tsx'), 'utf8');
  assert.ok(formulaire.includes('{preavisNulConsommateur(options) && <span className="block text-xs text-amber-800 mt-1">{AVERTISSEMENT_PREAVIS_NUL_CONSOMMATEUR}</span>}'), 'avertissement affiché sous le préavis');
  assert.equal(formulaire.match(/AVERTISSEMENT_PREAVIS_NUL_CONSOMMATEUR/g)?.length, 2, 'avertissement importé et affiché, jamais repris dans un refus');
});

// Création (« Saisi sur chaque contrat » : aucune valeur proposée ; NK-04). Écarte : un préavis omis quand il est vide (le serveur
// ne dirait plus qu'il manque… il le dit de toute façon, mais un préavis par défaut comblerait le vide) ; un préavis converti ;
// une durée de reconduction envoyée sans reconduction tacite (le serveur la refuse) ou omise avec (il l'exige) ; un régime
// non choisi envoyé (« non » par défaut, ce que le serveur refuserait pour un particulier) ; un régime envoyé en texte.
test('création : préavis toujours envoyé tel que tapé (vide compris) ; durée de reconduction envoyée avec une reconduction tacite seulement ; régime envoyé en booléen s’il est choisi, absent sinon', () => {
  const corps = (o: Partial<OptionsSaisies>) => corpsCreation(entete, options(o), []);
  assert.equal(corps({ preavisMois: '3' }).preavisMois, '3');
  assert.equal(corps({ preavisMois: '0' }).preavisMois, '0', 'zéro envoyé : aucun préavis');
  assert.equal(corps({ preavisMois: '' }).preavisMois, '', 'vide envoyé : le serveur dit qu’il manque');
  assert.equal(corps({ regimeConsommateur: 'OUI' }).regimeConsommateur, true);
  assert.equal(corps({ regimeConsommateur: 'NON' }).regimeConsommateur, false);
  assert.equal('regimeConsommateur' in corps({ regimeConsommateur: '' }), false, 'régime non choisi : pas de clé');
  const avec = { engagement: 'AVEC', dureeEngagementMois: '24' } as const;
  assert.deepEqual(corps({ ...avec, reconductionTacite: 'OUI', dureeReconductionMois: '36', preavisMois: '2', regimeConsommateur: 'NON' }), {
    clientId: 'client-1', type: 'ABONNEMENT', libelle: 'Télésurveillance du siège', dateDebut: '15-01-2027', periodiciteFacturationMois: '3', terme: 'A_ECHOIR',
    tauxRemise: null, dureeEngagementMois: '24', reconductionTacite: true, dureeReconductionMois: '36', preavisMois: '2', regimeConsommateur: false,
  });
  assert.equal(corps({ ...avec, reconductionTacite: 'OUI', dureeReconductionMois: '' }).dureeReconductionMois, '', 'durée vide envoyée : le serveur l’exige');
  for (const [quoi, o] of [
    ['reconduction non', { ...avec, reconductionTacite: 'NON', dureeReconductionMois: '36' }], ['reconduction non choisie', { ...avec, reconductionTacite: '', dureeReconductionMois: '36' }],
    ['sans engagement', { engagement: 'SANS', dureeEngagementMois: '24', reconductionTacite: 'OUI', dureeReconductionMois: '36' }],
  ] as const) assert.equal('dureeReconductionMois' in corps(o), false, `${quoi} : durée restée dans la saisie, non envoyée`);
});

// Modification (le serveur exige la durée quand la reconduction devient tacite, la vide quand elle ne l'est plus, et répond 409
// à une demande sans effet). Écarte : une durée omise quand la reconduction devient tacite (refus du serveur) ; une durée
// envoyée quand rien ne change (409) ou sans reconduction (refus) ; un préavis comparé sans rogner (« 2 » et « 2 » entouré de
// blancs) ; un régime remis à « non choisi » envoyé ; un préavis 0 lu comme vide par optionsDe (test de vérité).
test('modification : préavis et régime envoyés s’ils changent ; durée envoyée quand la reconduction devient tacite ou que la durée change, jamais sans reconduction tacite ; optionsDe lit 0, la durée et le régime d’un contrat', () => {
  const avant = optionsDe(contrat({ preavisMois: 2, dureeReconductionMois: 24, regimeConsommateur: false }));
  assert.deepEqual([avant.preavisMois, avant.dureeReconductionMois, avant.regimeConsommateur], ['2', '24', 'NON']);
  assert.deepEqual([optionsDe(contrat({ preavisMois: 0, regimeConsommateur: true })).preavisMois, optionsDe(contrat({ regimeConsommateur: true })).regimeConsommateur], ['0', 'OUI']);
  assert.deepEqual(corpsModification(avant, { ...avant }), {});
  assert.deepEqual(corpsModification(avant, { ...avant, preavisMois: '0' }), { preavisMois: '0' });
  assert.deepEqual(corpsModification(avant, { ...avant, preavisMois: ' 2 ' }), {}, 'même préavis entouré de blancs');
  assert.deepEqual(corpsModification(avant, { ...avant, preavisMois: '' }), { preavisMois: '' }, 'préavis effacé : envoyé vide, le serveur le refuse');
  assert.deepEqual(corpsModification(avant, { ...avant, regimeConsommateur: 'OUI' }), { regimeConsommateur: true });
  assert.deepEqual(corpsModification(avant, { ...avant, regimeConsommateur: '' }), {}, 'régime remis à « non choisi » : rien envoyé');
  assert.deepEqual(corpsModification(avant, { ...avant, dureeReconductionMois: '36' }), { dureeReconductionMois: '36' });
  assert.deepEqual(corpsModification(avant, { ...avant, dureeReconductionMois: ' 24 ' }), {}, 'même durée entourée de blancs');
  assert.deepEqual(corpsModification(avant, { ...avant, reconductionTacite: 'NON' }), { reconductionTacite: false }, 'reconduction retirée : le serveur vide la durée');
  assert.deepEqual(corpsModification(avant, { ...avant, engagement: 'SANS' }), { dureeEngagementMois: null }, 'engagement retiré : ni reconduction ni durée');
  const nonTacite = optionsDe(contrat({ reconductionTacite: false, preavisMois: 2, regimeConsommateur: false }));
  assert.deepEqual(corpsModification(nonTacite, { ...nonTacite, reconductionTacite: 'OUI', dureeReconductionMois: '12' }), { reconductionTacite: true, dureeReconductionMois: '12' });
  assert.deepEqual(corpsModification(nonTacite, { ...nonTacite, reconductionTacite: 'OUI' }), { reconductionTacite: true, dureeReconductionMois: '' }, 'durée non saisie : envoyée vide, le serveur l’exige');
  assert.deepEqual(corpsModification(nonTacite, { ...nonTacite, dureeReconductionMois: '12' }), {}, 'durée saisie sans reconduction tacite : non envoyée');
  // Contrat d'avant le lot (options vides) : un libellé changé n'envoie aucune option vide ; un préavis saisi part.
  const ancien = optionsDe(contrat());
  assert.deepEqual([ancien.preavisMois, ancien.dureeReconductionMois, ancien.regimeConsommateur], ['', '', '']);
  assert.deepEqual(corpsModification(ancien, { ...ancien, libelle: 'Télésurveillance et astreinte' }), { libelle: 'Télésurveillance et astreinte' });
  assert.deepEqual(corpsModification(ancien, { ...ancien, preavisMois: '1', regimeConsommateur: 'OUI', dureeReconductionMois: '24' }), { preavisMois: '1', regimeConsommateur: true, dureeReconductionMois: '24' });
});

// Historique (« historique MODIFICATION lisible pour les trois clés ») : libellés de la fiche, valeurs au format de la fiche.
// Écarte : une option changée absente du résumé ; une valeur brute (« 0 », « true », « null ») ; 0 affiché « 0 mois » ou « — » ;
// une option inchangée listée.
test('historique : « Durée de chaque reconduction : 24 mois → 36 mois », « Préavis de résiliation : 2 mois → Aucun préavis », « Client consommateur ou non-professionnel : Non → Oui » ; option vide « — » ; option inchangée absente', () => {
  const modifie = (avant: Record<string, unknown>, apres: Record<string, unknown>) => resumeEntree(entree('MODIFICATION', enBase(avant), enBase({ ...apres, updatedAt: '2026-11-29T09:00:00.000Z' })));
  assert.deepEqual(modifie({ preavisMois: 2, dureeReconductionMois: 24, regimeConsommateur: false }, { preavisMois: 0, dureeReconductionMois: 36, regimeConsommateur: true }), [
    'Durée de chaque reconduction : 24 mois → 36 mois', 'Préavis de résiliation : 2 mois → Aucun préavis', 'Client consommateur ou non-professionnel : Non → Oui',
  ]);
  assert.deepEqual(modifie({ preavisMois: 0 }, { preavisMois: 6 }), ['Préavis de résiliation : Aucun préavis → 6 mois']);
  assert.deepEqual(modifie({ preavisMois: null, regimeConsommateur: null }, { preavisMois: 3, regimeConsommateur: false }), ['Préavis de résiliation : — → 3 mois', 'Client consommateur ou non-professionnel : — → Non']);
  assert.deepEqual(modifie({ reconductionTacite: true, dureeReconductionMois: 24 }, { reconductionTacite: false, dureeReconductionMois: null }), ['Reconduction tacite : Oui → Non', 'Durée de chaque reconduction : 24 mois → —']);
  assert.deepEqual(modifie({ preavisMois: 2, dureeReconductionMois: 24, regimeConsommateur: true }, { preavisMois: 2, dureeReconductionMois: 24, regimeConsommateur: true, libelle: 'Télésurveillance et astreinte' }), [
    'Libellé : Télésurveillance du siège → Télésurveillance et astreinte',
  ]);
});

// Formulaire (cadrage : « Champs du formulaire : Durée de chaque reconduction (mois) (avec reconduction tacite Oui), Préavis de
// résiliation (mois), Client consommateur ou non-professionnel » ; régime imposé pour un particulier, proposé pour une
// association). Écarte : un champ sans libellé ou avec un sigle ; un préavis sans motif d'entier ; une durée proposée ; un « Non »
// sélectionnable pour un particulier ; un avertissement qui bloquerait l'envoi (il n'est qu'un texte sous le champ).
test('formulaire : trois champs libellés en français, préavis au motif d’un entier (0 compris), aides du régime imposé et proposé, avertissement affiché sous la durée sans refus ; régime lu du type du client', () => {
  const formulaire = readFileSync(path.join(SOURCES_CLIENT, 'components/FormulaireContratRecurrent.tsx'), 'utf8');
  for (const morceau of [
    '{LIBELLE_DUREE_RECONDUCTION} (mois)', '{LIBELLE_PREAVIS} (mois)', '{LIBELLE_REGIME}', 'pattern={MOTIF_PREAVIS} title={TITRE_PREAVIS}',
    "options.engagement === 'AVEC' && options.reconductionTacite === 'OUI' && <label",
    '{reconductionLongueConsommateur(options) && <span className="block text-xs text-amber-800 mt-1">{AVERTISSEMENT_RECONDUCTION_CONSOMMATEUR}</span>}',
    '<option value="NON" disabled={typeClient === \'PARTICULIER\'}>Non</option>',
    "{typeClient === 'PARTICULIER' && <span className=\"block text-xs text-gray-500 mt-1\">{AIDE_REGIME_PARTICULIER}</span>}",
    "{typeClient === 'ASSOCIATION' && <span className=\"block text-xs text-gray-500 mt-1\">{AIDE_REGIME_ASSOCIATION}</span>}",
    'apiFetch(`/clients/${encodeURIComponent(clientDuContrat)}`)', 'regimeConsommateur: regimePropose(lu)',
  ]) assert.ok(formulaire.includes(morceau), `formulaire : « ${morceau} »`);
  assert.equal(formulaire.match(/AVERTISSEMENT_RECONDUCTION_CONSOMMATEUR/g)?.length, 2, 'avertissement importé et affiché, jamais repris dans un refus');
  assert.deepEqual([AIDE_REGIME_PARTICULIER, AIDE_REGIME_ASSOCIATION], ['Imposé pour un client particulier.', 'Proposé pour une association : modifiable.']);
  assert.ok(textesDEcran('components/FormulaireContratRecurrent.tsx').includes('Un seul préavis pour le client et la société ; 0 : aucun préavis.'));
  const motif = new RegExp(`^(?:${MOTIF_PREAVIS})$`, 'v');
  assert.deepEqual(['0', '3', '12', '60'].map((s) => motif.test(s)), [true, true, true, true]);
  assert.deepEqual(['-1', '2,5', '2.5', '', 'trois', ' 3'].map((s) => motif.test(s)), [false, false, false, false, false, false]);
  assert.match(TITRE_PREAVIS, /0 pour aucun préavis/);
  for (const t of [LIBELLE_PREAVIS, LIBELLE_DUREE_RECONDUCTION, LIBELLE_REGIME, TITRE_PREAVIS, AIDE_REGIME_PARTICULIER, AIDE_REGIME_ASSOCIATION, AVERTISSEMENT_RECONDUCTION_CONSOMMATEUR]) {
    assert.doesNotMatch(t, /(?<!\p{L})\p{Lu}{2,}(?!\p{L})/u, `sigle dans « ${t} »`);
    assert.doesNotMatch(t, /\b(?:null|undefined|NaN|PARTICULIER|ASSOCIATION|OUI|NON)\b/, `valeur brute dans « ${t} »`);
  }
});

// --- Canal de la résiliation (lot K-3b-3) ------------------------------------------------------------------------------------
// Cadrage K-3b-3 v2, périmètre 1 : « Canal dans l'entrée RESILIATION du journal (contrat entier avant/après) et sur la fiche
// (« Reçue par » / « Envoyée par ») » ; date d'envoi facultative ; « résiliations antérieures : canal vide (règle 4) ». Carte
// « Noter le canal de chaque résiliation dans une liste fixe et obligatoire ? » posée à Nelson le 24-12-2026, sans réponse :
// option recommandée appliquée, choix par défaut, à confirmer ; libellés : choix d'affichage par défaut, à confirmer.

// Fiche : « Reçue par » quand le client résilie (la société reçoit), « Envoyée par » quand la société résilie ; « Autre : <précision> » ;
// date d'envoi en JJ-MM-AAAA telle qu'écrite par l'API (la suite tourne à Pacific/Gambier, UTC−9 : une relecture au fuseau du
// processus afficherait la veille, et le 31-12 pour un 1er janvier) ; rien pour une résiliation notée avant le lot (canal vide).
// Ordre : le canal et la date d'envoi juste après la date de réception, avant l'initiative (N2 du contrôle de cohérence de la
// PR #1029, commit 3e32040d). Écarte : « Reçue par » pour la société ; un code affiché (LETTRE_RECOMMANDEE, AUTRE) ; « Autre » sans
// sa précision, ou la précision montrée pour un autre canal ; une ligne « Reçue par — » ou une date d'envoi vide inventée pour une
// résiliation d'avant le lot ; la date d'envoi en ISO ou reculée d'un jour ; le canal en fin de bloc (ordre d'avant le contrôle),
// ou après l'initiative ; les lignes de K-3b-1 changées.
test('résiliation, fiche : « Reçue par » (client) ou « Envoyée par » (société) avec le libellé du canal, « Autre : précision », date d’envoi en JJ-MM-AAAA, juste après la date de réception ; rien pour une résiliation d’avant le lot', () => {
  const contrat = (extra: Record<string, unknown> = {}) => ({ ...enBase(), lignes: [], ...extra }) as unknown as ContratRecurrent;
  const dates = [['Date d’effet (dernier jour du service, inclus)', '17-03-2027'], ['Date de réception de la résiliation', '10-02-2027']];
  const suite = [['Initiative', 'Le client'], ['Nature', 'Ordinaire, avec le préavis du contrat'], ['Motif', 'Déménagement du client']];
  const cinq = [...dates, ...suite];
  assert.deepEqual(lignesResiliation(contrat({ ...RESILIE, resiliationCanal: 'LETTRE_RECOMMANDEE', resiliationCanalPrecision: null, resiliationEnvoyeeLe: '2027-01-01T00:00:00.000Z' })), [
    ...dates, ['Reçue par', 'Lettre recommandée avec avis de réception (papier ou électronique)'], ['Date d’envoi de la résiliation', '01-01-2027'], ...suite,
  ]);
  assert.deepEqual(lignesResiliation(contrat({ ...RESILIE, resiliationCanal: 'AUTRE', resiliationCanalPrecision: 'Remis au technicien', resiliationEnvoyeeLe: null })), [
    ...dates, ['Reçue par', 'Autre : Remis au technicien'], ...suite,
  ]);
  const societe = lignesResiliation(contrat({ ...RESILIE, resiliationInitiative: 'SOCIETE', resiliationCanal: 'COURRIEL', resiliationEnvoyeeLe: '2027-02-09' }));
  assert.deepEqual(societe.slice(2, 5), [['Envoyée par', 'Courriel'], ['Date d’envoi de la résiliation', '09-02-2027'], ['Initiative', 'La société']]);
  for (const canal of Object.keys(LIBELLES_CANAL_RESILIATION)) {
    const lignes = lignesResiliation(contrat({ ...RESILIE, resiliationCanal: canal, resiliationCanalPrecision: canal === 'AUTRE' ? 'Fax' : null }));
    assert.deepEqual([...lignes.slice(0, 2), ...lignes.slice(3)], cinq, `${canal} : lignes de K-3b-1 inchangées autour du canal`);
    assert.equal(lignes.length, 6, `${canal} : une ligne de plus, sans date d’envoi`);
    assert.equal(lignes[2][0], 'Reçue par', `${canal} : troisième ligne, après la date de réception`);
    assert.ok(!/_|\b[A-Z]{3,}\b/.test(lignes[2][1]), `${canal} : pas de code (« ${lignes[2][1]} »)`);
  }
  // Résiliation d'avant le lot : ni canal ni date d'envoi (aucune valeur inventée, règle 4).
  for (const avant of [{}, { resiliationCanal: null, resiliationCanalPrecision: null, resiliationEnvoyeeLe: null }, { resiliationCanal: '', resiliationEnvoyeeLe: '' }]) {
    assert.deepEqual(lignesResiliation(contrat({ ...RESILIE, ...avant })), cinq, JSON.stringify(avant));
  }
  // Avec la facturation jusqu'au terme (K-3a-3b) : le canal après la réception, la ligne du terme en dernier.
  assert.deepEqual(lignesResiliation(contrat({ ...RESILIE, resiliationJusquAuTerme: true, resiliationTermeLe: '2028-01-01T00:00:00.000Z', resiliationCanal: 'COURRIEL' })), [
    ...dates, ['Reçue par', 'Courriel'], ...suite, ['Facturation jusqu’au terme', 'Oui, par une facture unique jusqu’au 01-01-2028'],
  ]);
});

// Libellé et intitulé : fonctions de la bibliothèque, partagées par la fiche et l'historique. Écarte : « Autre » sans sa
// précision ; « Autre : » suivi de rien ; la précision ajoutée à un autre canal ; un libellé inventé pour un canal vide ; « Reçue
// par » pour la société ; une valeur non textuelle affichée.
test('résiliation, canal : « Autre : précision » seulement pour « Autre » ; rien sans canal ; « Envoyée par » pour la société seule', () => {
  assert.equal(libelleCanalResiliation('AUTRE', 'Fax'), 'Autre : Fax');
  for (const precision of [null, undefined, '', 12]) assert.equal(libelleCanalResiliation('AUTRE', precision), 'Autre', `précision ${String(precision)}`);
  assert.equal(libelleCanalResiliation('COURRIEL', 'Fax'), 'Courriel', 'précision ignorée hors « Autre »');
  for (const canal of [null, undefined, '', 3]) assert.equal(libelleCanalResiliation(canal, 'Fax'), null, `canal ${String(canal)}`);
  assert.equal(intituleCanalResiliation('SOCIETE'), 'Envoyée par');
  for (const initiative of ['CLIENT', null, undefined, '']) assert.equal(intituleCanalResiliation(initiative), 'Reçue par', String(initiative));
});

// Historique (cadrage : « Canal dans l'entrée RESILIATION du journal ») : le résumé de l'entrée RESILIATION écrite par le
// serveur (contrat après, dates à minuit UTC) dit le canal, puis la date d'envoi, juste après la première ligne (« Résiliation
// reçue le … »), avant celle de l'initiative (N2 du contrôle de cohérence de la PR #1029, commit 3e32040d), et la ligne de la
// facturation jusqu'au terme en dernier. Écarte : le canal tu dans l'historique ; « Reçue par » pour la société ; la date d'envoi
// en ISO ou reculée d'un jour ; une ligne de canal écrite pour une résiliation d'avant le lot ; le canal après l'initiative (ordre
// d'avant le contrôle) ; l'ancien libellé « Remise en main propre », sans la décharge (N-1029-2).
test('historique d’une résiliation : « Reçue par : … » ou « Envoyée par : … », puis « Date d’envoi de la résiliation : JJ-MM-AAAA », juste après « Résiliation reçue le … » et avant l’initiative ; ligne du terme en dernier ; rien sans canal', () => {
  const recue = 'Résiliation reçue le 10-02-2027 ; dernier jour du service : 17-03-2027';
  const initiative = 'Initiative : le client ; nature : Ordinaire, avec le préavis du contrat';
  const deux = [recue, initiative];
  assert.deepEqual(resumeEntree(entree('RESILIATION', enBase(), enBase({ ...RESILIE, resiliationCanal: 'REMISE_EN_MAIN_PROPRE', resiliationCanalPrecision: null, resiliationEnvoyeeLe: '2027-01-01T00:00:00.000Z' }))), [
    recue, 'Reçue par : Remise en main propre contre décharge', 'Date d’envoi de la résiliation : 01-01-2027', initiative,
  ]);
  assert.deepEqual(resumeEntree(entree('RESILIATION', enBase(), enBase({ ...RESILIE, resiliationInitiative: 'SOCIETE', resiliationCanal: 'AUTRE', resiliationCanalPrecision: 'Fax' }))), [
    recue, 'Envoyée par : Autre : Fax', 'Initiative : la société ; nature : Ordinaire, avec le préavis du contrat',
  ]);
  assert.deepEqual(resumeEntree(entree('RESILIATION', enBase(), enBase({ ...RESILIE, resiliationJusquAuTerme: true, resiliationTermeLe: '2028-01-01T00:00:00.000Z', resiliationCanal: 'COURRIEL' }))), [
    recue, 'Reçue par : Courriel', initiative, 'Engagement restant facturé jusqu’au terme, le 01-01-2028, par une facture unique',
  ]);
  for (const avant of [{}, { resiliationCanal: null, resiliationCanalPrecision: null, resiliationEnvoyeeLe: null }]) {
    assert.deepEqual(resumeEntree(entree('RESILIATION', enBase(), enBase({ ...RESILIE, ...avant }))), deux, JSON.stringify(avant));
  }
});

// --- Sous-lot I-4a : commercial d'un contrat récurrent (cadrage d'I-4, version 2, #1080, commentaire 8185095911, règles 2 et 3) ---
// Texte T28 de l'avis de l'expert-comptable (#1080, commentaire 8185077143, § 5), repris mot pour mot (R-I4-6), recopié ici en
// littéral. Règle 2 : jamais de commercial sur un contrat de maintenance ; « Aucun » sans commercial, comme au journal.
test('commercial du contrat : texte T28 mot pour mot, libellé et aide de la fiche, commercial sur l’abonnement et la location seulement, « Aucun » sans commercial', async () => {
  const commercialContrat = await import('../src/lib/commercialContrat.ts');
  assert.equal(commercialContrat.TEXTE_SIGNATURE_MOIS_ARRETE, 'Contrat signé dans un mois déjà arrêté : sa commission sera comptée au premier mois ouvert. Vérifiez qu’elle n’a pas déjà été versée hors d’Iris.');
  assert.equal(commercialContrat.LIBELLE_COMMERCIAL_CONTRAT, 'Commercial (commissions)');
  assert.equal(commercialContrat.AIDE_COMMERCIAL_CONTRAT, 'Facultatif. Il se change ensuite depuis la fiche, avec un motif, tant que le mois de commission de la signature n’est pas arrêté.');
  // Même règle et mêmes mots que le refus du serveur (contratsRecurrents/commercial.ts, REFUS_COMMERCIAL_MOIS_ARRETE).
  assert.equal(commercialContrat.TEXTE_COMMERCIAL_FIGE, 'Le mois de commission de la signature est arrêté : le commercial ne se change plus. Une erreur se corrige par une régularisation motivée.');
  for (const texte of [commercialContrat.TEXTE_SIGNATURE_MOIS_ARRETE, commercialContrat.AIDE_COMMERCIAL_CONTRAT, commercialContrat.TEXTE_COMMERCIAL_FIGE]) assert.ok(!texte.includes('\''), texte);
  assert.deepEqual(['ABONNEMENT', 'LOCATION', 'MAINTENANCE'].map((type) => commercialContrat.avecCommercial({ type } as never)), [true, true, false]);
  assert.equal(commercialContrat.commercialLisible({ id: 'u-1', name: 'TEST Claire Martin' }), 'TEST Claire Martin');
  assert.equal(commercialContrat.commercialLisible(null), 'Aucun');
  assert.equal(commercialContrat.commercialLisible(undefined), 'Aucun');
});

// --- Sous-lot I-4b-2a : commission du contrat comptée et figée à un arrêté (R-1136-1 de l'avis de l'expert-comptable sur #1136) ---
// Texte T34 de l'avis, repris mot pour mot, recopié ici en littéral : la fiche rend commissionCompteeMois (AAAA-MM), affiché
// MM-AAAA ; T28 ne s'affiche plus (parcours commissions-contrats-arrete.spec.ts). Écarte : mois affiché au format technique
// (2024-02) ou mois et année intervertis ; texte qui reprendrait T28.
test('commission comptée (T34) : texte mot pour mot, mois de l’arrêté au format MM-AAAA', async () => {
  const commercialContrat = await import('../src/lib/commercialContrat.ts');
  assert.equal(commercialContrat.texteCommissionComptee('2024-02'), 'Commission de ce contrat comptée au mois 02-2024 et figée à son arrêté : elle ne sera plus comptée.');
  assert.equal(commercialContrat.texteCommissionComptee('2001-11'), 'Commission de ce contrat comptée au mois 11-2001 et figée à son arrêté : elle ne sera plus comptée.');
  assert.notEqual(commercialContrat.texteCommissionComptee('2024-02'), commercialContrat.TEXTE_SIGNATURE_MOIS_ARRETE);
});

// --- Date de signature corrigée dans un mois de commission arrêté (réponse de Nelson du 30-12-2026 à la question N1 de #1133) ---
// Option « Correction motivée, sans second compte » (#1080, commentaire 8225451675) : « Le gestionnaire des contrats corrige la date
// avec un motif journalisé. Une commission déjà comptée reste figée et n'est jamais recomptée ; sinon le contrat compte selon la
// nouvelle date. » Le verrou de #1130 (#1132) est levé : dans les deux formulaires de modification (FormulaireContratRecurrent,
// FormulaireLocation), le champ de la date n'est plus désactivé, et TEXTE_DATE_SIGNATURE_CORRIGEE s'affiche sous le champ quand la
// fiche rend `signatureMoisArrete` (jamais à la création, aucun contrat). Sur la fiche, « Changer le commercial » est masqué aussi
// pour un contrat compté à un arrêté (`commissionCompteeMois`), même après une correction de sa date vers un mois ouvert (refus 409
// du serveur, REFUS_COMMERCIAL_COMPTE). Les composants importent api.ts (import.meta.env), qui ne se charge pas sous tsx : leur JSX
// est relevé par le parseur TypeScript, comme pour la saisie d'une ligne ; le parcours commissions-contrats-date-corrigee.spec.ts le
// prouve dans le navigateur. Écarte : un champ encore désactivé (par la condition ou d'office) ; un avertissement absent, affiché
// pour tout contrat, ou dans un seul des deux formulaires ; un texte qui dirait encore que la date « ne se change plus », ou qui
// promettrait un nouveau compte d'une commission déjà comptée ; l'ancien texte encore exporté ; le bouton du commercial offert sur un
// contrat compté dont la date a été corrigée.
test('date de signature corrigée (réponse de Nelson du 30-12-2026) : texte exact de l’avertissement ; champ de la date jamais désactivé ; avertissement sous le champ à la seule condition « signé dans un mois arrêté », dans les formulaires d’un abonnement et d’une location ; commercial non modifiable sur un contrat compté', async () => {
  const commercialContrat = await import('../src/lib/commercialContrat.ts');
  assert.equal(commercialContrat.TEXTE_DATE_SIGNATURE_CORRIGEE,
    'Le mois de commission de la signature est arrêté : tant qu’aucune facture d’échéance n’existe, une date erronée se corrige avec le motif de la modification. Une commission déjà comptée reste figée et n’est jamais recomptée ; sinon, la commission est comptée selon la nouvelle date.');
  assert.ok(!commercialContrat.TEXTE_DATE_SIGNATURE_CORRIGEE.includes('\''), 'apostrophe typographique');
  assert.ok(!('TEXTE_DATE_SIGNATURE_FIGEE' in commercialContrat), 'l’ancien texte du verrou n’est plus exporté');
  const LIBELLE = 'Date de signature (facultative, JJ-MM-AAAA)';
  for (const [fichier, valeur, saisie] of [
    ['FormulaireContratRecurrent.tsx', 'options.dateSignature', "option('dateSignature', e.target.value)"],
    ['FormulaireLocation.tsx', 'saisie.dateSignature', "champ('dateSignature', e.target.value)"],
  ] as const) {
    const texte = readFileSync(path.join(SOURCES_CLIENT, 'components', fichier), 'utf8');
    const champ = champDuLibelle(texte, LIBELLE);
    assert.ok(!('disabled' in champ) && !('readOnly' in champ), `${fichier} : champ jamais désactivé ni en lecture seule : ${JSON.stringify(champ)}`);
    assert.equal(champ.value, valeur, `${fichier} : valeur du champ`);
    assert.equal(champ.onChange, `(e) => ${saisie}`, `${fichier} : saisie du champ`);
    assert.ok(!texte.includes('TEXTE_DATE_SIGNATURE_FIGEE') && !texte.includes('dateSignatureFigee'), `${fichier} : plus rien de l’ancien verrou`);
    const arbre = ts.createSourceFile(fichier, texte, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const conditions: string[] = [];
    const affichages: string[] = [];
    const importe: string[] = [];
    const visiter = (noeud: ts.Node): void => {
      if (ts.isVariableDeclaration(noeud) && noeud.name.getText(arbre) === 'signatureArretee') conditions.push(noeud.initializer?.getText(arbre) ?? '');
      if (ts.isJsxElement(noeud) && noeud.openingElement.tagName.getText(arbre) === 'label'
        && noeud.children.some((enfant) => ts.isJsxText(enfant) && enfant.text.trim() === LIBELLE)) {
        for (const enfant of noeud.children) if (ts.isJsxExpression(enfant) && enfant.expression) affichages.push(enfant.expression.getText(arbre).replace(/\s+/g, ' '));
      }
      if (ts.isImportDeclaration(noeud) && noeud.moduleSpecifier.getText(arbre) === '\'../lib/commercialContrat\'') importe.push(noeud.importClause?.getText(arbre) ?? '');
      ts.forEachChild(noeud, visiter);
    };
    visiter(arbre);
    assert.deepEqual(conditions, ['contrat?.signatureMoisArrete === true'], `${fichier} : avertissement du seul contrat modifié signé dans un mois arrêté`);
    assert.equal(affichages.length, 1, `${fichier} : une seule expression dans le libellé du champ : ${affichages.join(' | ')}`);
    assert.match(affichages[0], /^signatureArretee && <span\b[^>]*>\{TEXTE_DATE_SIGNATURE_CORRIGEE\}<\/span>$/, `${fichier} : avertissement sous le champ, à la même condition`);
    assert.ok(importe.some((clause) => /\bTEXTE_DATE_SIGNATURE_CORRIGEE\b/.test(clause)), `${fichier} : texte importé de lib/commercialContrat`);
  }
  // Fiche : « Changer le commercial » suit les refus du serveur (contrat terminé ou annulé, maintenance, mois arrêté, contrat qui
  // désigne celui qu'il remplace, contrat compté à un arrêté).
  const fiche = readFileSync(path.join(SOURCES_CLIENT, 'pages', 'ContratRecurrentDetail.tsx'), 'utf8');
  const arbreFiche = ts.createSourceFile('ContratRecurrentDetail.tsx', fiche, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const modifiable: string[] = [];
  const visiterFiche = (noeud: ts.Node): void => {
    if (ts.isVariableDeclaration(noeud) && noeud.name.getText(arbreFiche) === 'commercialModifiable') modifiable.push(noeud.initializer?.getText(arbreFiche).replace(/\s+/g, ' ') ?? '');
    ts.forEachChild(noeud, visiterFiche);
  };
  visiterFiche(arbreFiche);
  assert.deepEqual(modifiable, ['actif && commercialPorte && contrat.signatureMoisArrete !== true && !contrat.remplacement && !contrat.commissionCompteeMois'],
    'commercial non modifiable sur un contrat compté à un arrêté');
});
