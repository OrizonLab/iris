// Lot (k), sous-lot K-3a-2a : résiliation d'un contrat récurrent, notée sur le contrat et annulable avant son effet (issue de
// cadrage #995 ; spécification telle qu'implémentée au commit 66bb9e8b de la branche feat/k3a2a-resiliation, qui prime sur le
// cadrage d'avant le contrôle de cohérence : B1 « jusqu'au terme » hors du lot, B2 périodes facturées au-delà listées à part, B3
// borne unique, B4 clôture d'un contrat résilié, B5 contrat de maintenance « actif ou suspendu » ; corrections du commit
// ce7a1410, après les audits de 3987bd72 et l'avis de l'expert-comptable du 23-12-2026, qui priment sur ce qui précède).
//
// Décisions appliquées, mot pour mot (réponses de Nelson du 22-12-2026 aux cartes de K-3, consignées dans l'issue #995) :
//  - « Noter la résiliation sur le contrat, avec les motifs légaux d'un particulier ? » : « Oui, motifs légaux compris » ;
//  - « Comment fixer la date d'effet d'une résiliation de contrat récurrent ? » : « Au jour près » ;
//  - « Après une résiliation, garder les lignes du contrat ouvertes jusqu'à sa clôture ? » : « Oui, la date d'effet arrête tout » ;
//  - « Appliquer la hausse annuelle à un contrat résilié qui court encore ? » : « Non, prix gelé à la résiliation » ;
//  - « Résilier aussi le contrat de maintenance rattaché à un abonnement résilié ? » : « Non, Iris avertit seulement » ;
//  - « Que faire quand la date d'effet tombe dans une période déjà facturée ? » : « La lister jusqu'à son avoir » ;
//  - « Clôturer un contrat résilié à la main ou automatiquement ? » : « À la main » ;
//  - « Peut-on annuler une résiliation déjà notée sur un contrat ? » : « Avant l'effet, accord noté ».
// Message de Nelson du 05-12-2026 : « Ne code pas le cas d'une résiliation en cours de période payée d'avance avec remise :
// pose-moi la question au cadrage de la résiliation. » ; sa réponse du 23-12-2026 à 06:48:25 UTC à la carte « Comment facturer une
// période remisée coupée par une résiliation ? » : « Remise au prorata, même taux » (commentaire 7983657576 de #995 ; lot K-3
// « remise au prorata », qui retire le refus provisoire 409 d'une résiliation ordinaire, R10 de #1000). Une résiliation ordinaire
// dont la date d'effet coupe une période d'un abonnement payé d'avance avec remise est admise ; la période coupée se facture par
// le calcul existant : prix exact de la période entière (taux du contrat, ou prix de période saisi) × F / P, F compté mois par
// mois (jours couverts sur jours du mois, Q4 A), remise au même taux ou prix saisi au même rapport (Q7 A), arrondi une seule
// fois ; comme pour un motif légal (relecture de l'avis de l'expert-comptable du 23-12-2026, R-1000-8 : F33991, F10485).
// Avis de l'expert-comptable du 22-12-2026 avant le code (R-K3-3 : motif légal à la date demandée, sans préavis ; R-K3-5 : un
// seul préavis, et R212-2, 4° pour une résiliation par la société d'un contrat de consommateur ; R-K3-6 : annulation avant
// l'effet avec l'accord du client noté) et du 23-12-2026 sur la PR (R-1000-1 : rétractation admise pour tout client, avec un
// avertissement L221-3 pour un professionnel ; R-1000-2 : date d'effet d'une rétractation entre la veille du début, rien n'étant
// dû, et le jour de sa réception, la veille du début seule quand elle est reçue avant (commit f1445570) ; R-1000-3 : préavis de
// date à date, remplacé par la réponse de Nelson du 23-12-2026 à 06:48:57 UTC à la carte du préavis, « La veille du même jour »
// (commentaire 7983657576 de #995 ; lot K-3 « préavis veille ») : exemple E2, réception le 10-03-2027, préavis de 1 mois, dernier
// jour le 09-04-2027 (et non le 10-04), transposé ici en 2025, la date de réception ne pouvant pas être future ; R-1000-4 : la
// « date de la demande » est la date de réception de la
// résiliation par l'autre partie ; R-1000-7 : R212-2, 4°, et R212-5).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, chaque refus sans
// aucune écriture (empreinte de toute la base) :
//  - modèle : sept colonnes facultatives, sans valeur par défaut, vides sur un contrat neuf, rendues null ;
//  - noter (POST …/:id/resiliation) : chaque compte du registre, journal RESILIATION (avant, après, motif) ; chaque refus de la
//    spécification, son statut, son message et son ordre ; préavis compté la veille du même jour (E2, jour ramené au dernier
//    jour du mois, année bissextile, veille qui change de mois, sans préavis, motif légal) et la facturation bornée à la date au
//    plus tôt, au centime ; bornes de la date d'effet (veille du début, fin d'engagement sans reconduction) ; rétractation
//    (tout client, avertissement L221-3, effet entre la veille du début et la réception, la veille seule si elle est reçue
//    avant) ; défaut d'information (L215-1, consommateur seul) ; avertissements (contrat de maintenance actif ou suspendu, périodes déjà facturées au-delà, L221-3,
//    R212-2) ; résiliation ordinaire (client ou société) dont la date d'effet coupe une période d'un abonnement payé d'avance
//    avec remise admise à chaque compte (trimestriel, semestriel, annuel ; taux ou prix de période saisi ; au plus tôt ; avant
//    la fin d'un engagement sans reconduction) ; motif légal admis en cours de période au prorata du prix convenu, remise
//    comprise (exemple a de R-1000-8 au centime) ; clés en trop ignorées ;
//  - annuler (POST …/:id/resiliation/annulation) : chaque compte, journal ANNULATION_RESILIATION (accord du client), chaque refus,
//    jusqu'au jour d'effet inclus (horloge figée), refus qui casserait la concordance, échéancier hors limites (422) ;
//  - droits : 403 aux sept autres types de compte, 401 sans session et par une clé d'intégration, aucune route /api/v1 ;
//    périmètre de l'assistante technique dans la liste des périodes facturées au-delà ;
//  - borne de la facturation : dernière période raccourcie au jour près, au prorata existant (montants au centime), échéancier
//    (`finFacturation`, `finResiliation`), aperçu, facture, facturation automatique (K-2 : état et passage) ; périodes facturées
//    au-delà listées sans écart de concordance (lecture, aperçu, création), brouillon au-delà non émis, jusqu'à l'avoir total
//    ou l'abandon ; période remisée coupée par une résiliation ordinaire facturée au prorata, remise au même taux, au centime
//    (échéancier, aperçu, facture en brouillon puis émise et son PDF, facturation automatique : état et passage ; période déjà
//    facturée au-delà, avoir total, puis refacturation au prorata) ;
//  - prix gelé (K-4b) : aucune augmentation posée ni prévue, raison RESILIATION, dans l'échéancier, la liste des augmentations et
//    la tâche ; les augmentations déjà posées restent ; annulation : de nouveau due ; taux d'augmentation non modifiable (409) ;
//    hausse perdue pour l'année (réponse de Nelson du 23-12-2026, « Non, perdue pour l'année ») : résiliation annulée après la
//    facture de janvier (brouillon ou émise), aucune augmentation dans l'année (raison PERIODE_FACTUREE : échéancier, liste,
//    tâche, facture de février), la suivante posée au prix en cours (102,50 €, et non 105,06 €) ;
//  - options figées (PATCH 409), ajout d'une ligne après l'effet (409), ajout d'une ligne au prix de période saisi après une
//    résiliation ordinaire qui coupe une période (201 à chaque compte, période coupée au prorata du prix saisi ; 401 par une clé
//    d'intégration), clôture d'un contrat résilié (lignes ouvertes closes à
//    max(effet, veille de leur début), CLOTURE_LIGNE par ligne ; refus avant l'effet, même lignes finies, avec une échéance
//    au-delà, la plus ancienne citée, avec un contrat de maintenance actif) ;
//  - base : les CHECK de la migration 20261222230000_resiliation_contrat_recurrent (rétractation comprise) et ses deux
//    déclencheurs, en SQL direct.
//
// Montants : chaque attendu est écrit en dur, recalculé à part en fractions exactes (témoin `exact` d'aides/facture-echeance.mjs,
// vérifié aussi dans le test), et choisi pour qu'une autre lecture plausible de la règle donne un autre résultat ; le commentaire
// « Écarte » de chaque test nomme ces lectures et leur résultat.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, aides/base-modele.mjs, par le banc
// d'aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { describe, mock } from 'node:test';
import {
  ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS as REFUS_BANC, TEXTES as TEXTES_BANC, aplatir, banc, centimes, exact, fr, iso, jourSociete, lendemain, veille,
} from './aides/facture-echeance.mjs';
import { avecOptionsCycleDeVie } from './aides/options-cycle-de-vie.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot K-3a-2a : résiliation d’un contrat récurrent — noter, annuler, borne de la facturation, prix gelé, clôture (réponses de Nelson du 22-12-2026)';

// Messages exacts (apostrophe typographique), relevés dans le code du lot aux commits ce7a1410, f1445570 et 69f2b692
// (contratsRecurrents/resiliation.ts, routes.ts, lignes.ts, facturationCalcul.ts, augmentation.ts et la migration, apostrophe
// droite du SQL). Lot K-3b-1 (cadrage, périmètre 5, « libellé unique ») : les refus de la nature et du motif légal de la
// société prennent le libellé de l'écran, « inexécution ou mauvaise exécution par le prestataire ».
const REFUS = {
  garde: REFUS_BANC.garde,
  authentification: REFUS_BANC.authentification,
  session: REFUS_BANC.session,
  motif: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.',
  introuvable: 'Contrat récurrent introuvable.',
  terminal: 'Un contrat récurrent terminé ou annulé ne se modifie plus.',
  dateDemande: 'La date de réception de la résiliation doit être valide au format JJ-MM-AAAA.',
  dateEffet: 'La date d’effet (dernier jour du service, inclus) doit être valide au format JJ-MM-AAAA.',
  initiative: 'Indiquez l’initiative de la résiliation : le client ou la société.',
  nature: 'Indiquez la nature de la résiliation : ordinaire, avec le préavis du contrat, ou un motif légal (défaut d’information, rétractation, inexécution ou mauvaise exécution par le prestataire, motif prévu au contrat).',
  // Depuis le lot K-3a-3a, `true` est admis (contrats-recurrents-engagement-restant.test.mjs) ; toute autre forme que l'absence, null,
  // true ou false reste refusée, avec ce texte.
  jusquAuTerme: 'Indiquez si l’engagement restant est facturé jusqu’au terme (oui ou non).',
  dejaNotee: 'Une résiliation est déjà notée sur ce contrat : annulez-la avant d’en noter une autre.',
  demandeFuture: 'La date de réception de la résiliation ne peut pas être future.',
  motifLegalSociete: 'Ces motifs (défaut d’information, rétractation, inexécution ou mauvaise exécution par le prestataire, motif prévu au contrat) se notent à l’initiative du client. Pour une résiliation par la société, choisissez « ordinaire ».',
  motifConsommateur: 'Le défaut d’information avant reconduction (art. L215-1 du code de la consommation) ne vaut que pour un client consommateur ou non-professionnel.',
  preavisNonRenseigne: 'Le préavis du contrat n’est pas renseigné : renseignez-le avant de noter une résiliation ordinaire.',
  defautInformationSansReconduction: 'Le défaut d’information avant reconduction (art. L215-1 du code de la consommation) ne vaut que pour un contrat à reconduction tacite.',
  defautInformationAvant: (finFr) => `Le défaut d’information avant reconduction (art. L215-1 du code de la consommation) ne vaut qu’à compter de la reconduction tacite du contrat, après le ${finFr}.`,
  // Lot K-3 « préavis veille » (cadrage, périmètre 3 ; C2 du contrôle de cohérence) : la raison dit la nouvelle règle. Écarte le
  // texte d'avant, « (réception de la résiliation plus le préavis de N mois) », faux d'un jour avec la nouvelle date.
  effetAvantPreavis: (jourFr, mois) => `La date d’effet est au plus tôt le ${jourFr} (veille du même jour, ${mois} mois après la réception de la résiliation).`,
  effetAvantDemande: (jourFr) => `La date d’effet est au plus tôt le ${jourFr} (le jour de la réception de la résiliation).`,
  retractationApresReception: (receptionFr) => `La date d’effet d’une rétractation est au plus tard le jour de sa réception, le ${receptionFr} (la veille du début du contrat si rien n’est dû).`,
  retractationAvantDebut: (veilleFr) => `Rétractation reçue avant le début du contrat : la date d’effet est la veille du début, le ${veilleFr} (rien n’est dû).`,
  effetAvantDebut: (jourFr) => `La date d’effet est au plus tôt la veille de la date de début du contrat, le ${jourFr}.`,
  effetApresEngagement: (finFr) => `Le contrat s’arrête déjà le ${finFr}, à la fin de son engagement sans reconduction tacite : la date d’effet ne peut pas être plus tardive.`,
  aucuneResiliation: 'Aucune résiliation n’est notée sur ce contrat.',
  dateAccord: 'La date de l’accord du client doit être valide au format JJ-MM-AAAA.',
  moyenAccord: 'Indiquez le moyen de l’accord du client (de 3 à 100 caractères, sans caractère de contrôle), par exemple « courriel du client ».',
  effetPasse: (effetFr) => `La date d’effet de la résiliation, le ${effetFr}, est passée : elle ne s’annule plus.`,
  accordHorsBornes: (demandeFr) => `La date de l’accord du client est comprise entre la date de réception de la résiliation, le ${demandeFr}, et aujourd’hui.`,
  annulationFacturee: (designation, debutFr) => `Une facture d’échéance couvre la période raccourcie par la résiliation (ligne « ${designation} », période commençant le ${debutFr}) : annulez-la par un avoir total, ou abandonnez son brouillon, avant d’annuler la résiliation.`,
  tropLong: 'Échéancier trop long : plus de 1 200 périodes à calculer.',
  modificationNotee: 'Une résiliation est notée : le contrat ne se modifie plus. Annulez d’abord la résiliation.',
  ligneApresEffet: (effetFr) => `Une résiliation prend effet le ${effetFr} : aucune ligne ne commence après cette date.`,
  ligneApresEffetBase: (effetFr) => `Ligne de contrat récurrent : une résiliation prend effet le ${effetFr} ; aucune ligne ne commence après cette date.`,
  // Message du déclencheur réécrit par le lot K-3a-4 (migration 20261223200000_correction_resiliation ; réponse de Nelson du
  // 23-12-2026, « Oui, correction motivée ») : seule la date d'effet se corrige, par la route de correction, avec un motif.
  baseModifiee: 'Contrat récurrent : une résiliation notée ne se modifie pas ; seule sa date d\'effet se corrige, avec un motif.',
  baseOptions: 'Contrat récurrent : une résiliation est notée ; ses options ne changent plus (annulez d\'abord la résiliation).',
  emissionAuDela: (effetFr) => `Ce brouillon couvre des jours après la date d’effet de la résiliation (${effetFr}) : la facture n’est pas émise. Abandonnez ce brouillon, puis créez la facture de la période raccourcie.`,
  // Texte reformulé par le lot K-3a-2b (la part après la date d'effet se crédite depuis la fiche du contrat ; contratsRecurrents/routes.ts).
  clotureAuDela: (debutFr, effetFr) => `La période commençant le ${debutFr} est facturée au-delà de la date d’effet de la résiliation (${effetFr}) : créditez la part après cette date depuis la fiche du contrat, ou abandonnez son brouillon, avant de clôturer le contrat.`,
  encoreFacturee: (finFr) => `Une ligne se facture encore jusqu’au ${finFr} : le contrat se clôt à partir de cette date.`,
  clotureAvantEffet: (effetFr) => `La résiliation prend effet le ${effetFr} : le contrat se clôt à partir de cette date.`,
  tauxMaintenance: 'Le taux d’augmentation annuelle ne s’applique qu’à un abonnement, pas à un contrat de maintenance.',
  maintenanceVivante: 'Un contrat de maintenance actif ou suspendu est rattaché : détachez-le ou clôturez-le d’abord.',
  lignesOuvertes: 'Clôturez d’abord les lignes du contrat.',
  echeanceIntrouvable: REFUS_BANC.echeanceIntrouvable,
};
const TEXTES = {
  // Textes reformulés par le lot K-3a-2b (avoir de la part après la date d'effet, à partir de cette date ; facturationCalcul.ts et
  // resiliation.ts ; choix par défaut, à confirmer).
  factureeAuDela: (effetFr) => `facturée au-delà de la date d’effet de la résiliation (${effetFr}). À partir de cette date, créditez la part qui la suit (« Créditer la part après la date d’effet ») ; un brouillon s’abandonne, puis la période raccourcie se facture.`,
  avertissementMaintenance: (titre) => `Le contrat de maintenance « ${titre} » est rattaché : il n’est pas résilié. Résiliez-le ou détachez-le avant la clôture de ce contrat.`,
  avertissementUnePeriode: (effetFr) => `Une période est déjà facturée au-delà de la date d’effet : à partir du ${effetFr}, créditez la part qui suit cette date depuis la fiche du contrat (« Créditer la part après la date d’effet »), ou abandonnez son brouillon puis facturez la période raccourcie.`,
  avertissementPeriodes: (n, effetFr) => `${n} périodes sont déjà facturées au-delà de la date d’effet : à partir du ${effetFr}, créditez la part qui suit cette date depuis la fiche du contrat (« Créditer la part après la date d’effet »), ou abandonnez leurs brouillons puis facturez les périodes raccourcies.`,
  // Lot K-3a-2b : une facture émise ou réglée lisible de la liste « facturée au-delà » porte l'avoir de la part après la date
  // d'effet, possible à partir de cette date (null pour un brouillon ou une pièce hors du périmètre du lecteur).
  avoirPossible: (effetIso) => ({ aPartirDu: effetIso, possible: true }),
  avertissementR2122: 'La société résilie sans préavis un contrat de consommateur ou de non-professionnel : la clause qui permet au professionnel de résilier sans préavis d’une durée raisonnable est présumée abusive, sauf preuve contraire (code de la consommation, art. R212-2, 4°, et R212-5). Vérifiez votre contrat avec votre conseil.',
  avertissementL2213: 'Un client professionnel ne peut se rétracter que s’il emploie cinq salariés au plus, pour un contrat conclu hors de votre établissement dont l’objet n’entre pas dans son activité principale (art. L221-3 du code de la consommation). Vérifiez ces conditions.',
  prixGele: 'Une résiliation est notée sur ce contrat : son prix est gelé, aucune augmentation n’est posée.',
  // Alerte PERIODE_FACTUREE de K-4b (contratsRecurrents/augmentation.ts ; texte de l'avis de l'expert-comptable du 21-12-2026 sur
  // #976), relevée pour le test « hausse perdue pour l'année » (réponse de Nelson du 23-12-2026, « Non, perdue pour l'année »).
  periodeFacturee: 'Une période qui commence à la date d’effet ou après est déjà facturée à l’ancien prix (facture émise ou brouillon) : l’augmentation n’est pas posée cette année sur cette ligne, toutes ses périodes de l’année restent à l’ancien prix, et l’augmentation suivante partira de ce prix. Si le contrat prévoit l’augmentation et que vous souhaitez l’appliquer, facturez l’écart par une facture distincte qui renvoie à la facture initiale (numéro et date) ; aucune facture émise n’est modifiée.',
};
// Les sept colonnes de la résiliation ; clés exactes d'un contrat rendu par le registre (sans ses lignes) depuis le lot. Lot K-3a-3a :
// le choix et le terme de la facturation jusqu'au terme (`resiliationJusquAuTerme`, faux, et `resiliationTermeLe`, null, sans ce
// choix), éprouvés par contrats-recurrents-engagement-restant.test.mjs. Lot K-3a-4 : l'horodatage et l'auteur de la dernière correction
// de la date d'effet (`resiliationCorrigeeLe`, `resiliationCorrigeeParId`, null sans correction et vidés par l'annulation), éprouvés
// par contrats-recurrents-correction-resiliation.test.mjs.
// Lot K-3b-3 : le canal de la résiliation, sa précision et sa date d'envoi (`resiliationCanal`, obligatoire pour une résiliation
// nouvellement notée, `resiliationCanalPrecision` et `resiliationEnvoyeeLe`, null sans résiliation et vidés par l'annulation),
// éprouvés par contrats-recurrents-confirmation-resiliation.test.mjs.
const RESIL = ['resiliationDemandeLe', 'resiliationInitiative', 'resiliationNature', 'resiliationEffetLe', 'resiliationMotif', 'resiliationNoteeParId', 'resiliationNoteeLe'];
const CANAL = ['resiliationCanal', 'resiliationCanalPrecision', 'resiliationEnvoyeeLe'];
// Lot K-6a : le financeur, son identifiant, le numéro de dossier et le loyer indicatif d'une location financée, null pour un
// autre type (contrats-recurrents-location.test.mjs).
// Lot K-6d-1 (adresse de livraison du locataire sur la facture au financeur ; réserve R-K6-3, #1049) : le site de livraison
// d'une location (`siteLivraison`, `siteLivraisonId`), null pour un autre type (location-facture-financeur.test.mjs).
const LOCATION = ['financeur', 'financeurId', 'numeroDossier', 'loyerHt', 'siteLivraison', 'siteLivraisonId'];
// Lot K-6c : la location de matériel en propre d'un abonnement (`locationMateriel`, faux pour un autre type), éprouvée par
// contrats-recurrents-location-materiel.test.mjs.
// Sous-lot I-4a (cadrage d'I-4, version 2, règle 3) : commercial du contrat, identifiant et { id, name }, rendus par chaque réponse.
const CLES_CONTRAT = ['client', 'clientId', 'commercial', 'commercialId', 'contratMaintenance', 'createdAt', 'createdById', 'dateDebut', 'dateSignature', 'dureeEngagementMois', 'dureeReconductionMois', ...LOCATION, 'id', 'libelle', 'locationMateriel',
  'periodiciteFacturationMois', 'preavisMois', 'reconductionTacite', 'regimeConsommateur', 'remplaceContratId', ...RESIL, ...CANAL, 'resiliationCorrigeeLe', 'resiliationCorrigeeParId', 'resiliationJusquAuTerme', 'resiliationTermeLe', 'statut', 'tauxAugmentation', 'tauxRemise', 'terme', 'type', 'updatedAt'].sort();
const NATURES_LEGALES = ['DEFAUT_INFORMATION', 'RETRACTATION', 'FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT'];
const sans = (objet, cles) => Object.fromEntries(Object.entries(objet).filter(([cle]) => !cles.includes(cle)));
const choisir = (objet, cles) => Object.fromEntries(cles.map((cle) => [cle, objet[cle]]));
const plusJours = (jourIso, n) => new Date(Date.parse(`${jourIso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const minuit = (jourIso) => `${jourIso}T00:00:00.000Z`;
// Instant figé de l'horloge (mock.timers sur Date seulement) : le 10-06-2026 à midi à Paris, jour de la société le 10-06-2026.
const LE_10_JUIN_2026 = Date.UTC(2026, 5, 10, 10);
// Centimes (BigInt) → texte d'une colonne Decimal(12,2) relue en base (« 314.20 »).
const enTexte = (c) => `${c / 100n}.${String(c % 100n).padStart(2, '0')}`;

// Lectures écartées du montant d'une période coupée (lot K-3 « remise au prorata »), en centimes, calculées ici à part du témoin
// juste (`exact.abonnement`, `exact.prixSaisi` d'aides/facture-echeance.mjs), en fractions exactes. Ligne : { quantite, prix,
// taux } ou { quantite, prix, prixPeriode } ; [debut, fin] : la période coupée ; [blocDebut, blocFin] : la période qu'elle coupe.
const joursCouverts = (debut, fin) => BigInt(Math.round((Date.parse(`${fin}T00:00:00Z`) - Date.parse(`${debut}T00:00:00Z`)) / 86_400_000) + 1);
const LECTURES = {
  // Prorata aux jours de la période : prix exact de la période qu'elle coupe × jours couverts / jours de cette période (au lieu
  // de F mois par mois). Une période civile entière vaut P mois.
  joursPeriode: ({ quantite = '1', prix, taux = '0', prixPeriode, periodicite, debut, fin, blocDebut, blocFin }) => {
    const q = exact.unites(quantite, 3);
    const [n, d] = exact.fraction(blocDebut, blocFin);
    const j = joursCouverts(debut, fin);
    const J = joursCouverts(blocDebut, blocFin);
    return prixPeriode === undefined
      ? exact.arrondi(q * exact.unites(prix, 2) * (10000n - exact.unites(taux, 2)) * n * j, 1000n * 10000n * d * J)
      : exact.arrondi(q * exact.unites(prixPeriode, 2) * n * j, 1000n * d * BigInt(periodicite) * J);
  },
  // Remise arrondie à part : base arrondie − arrondi(base exacte × taux).
  remiseAPart: ({ quantite = '1', prix, taux, debut, fin }) => {
    const [n, d] = exact.fraction(debut, fin);
    const qp = exact.unites(quantite, 3) * exact.unites(prix, 2);
    return exact.arrondi(qp * n, 1000n * d) - exact.arrondi(qp * n * exact.unites(taux, 2), 1000n * d * 10000n);
  },
  // Net pris sur la base arrondie : arrondi(base arrondie × (1 − taux)).
  netSurBase: ({ quantite = '1', prix, taux, debut, fin }) => exact.arrondi(exact.abonnement({ quantite, prix, debut, fin }).base * (10000n - exact.unites(taux, 2)), 10000n),
  // Arrondi par mois : somme des parts de chaque mois civil, arrondies une à une (témoin `exact.abonnement` ou `exact.prixSaisi`).
  parMois: (temoin, { debut, fin, ...ligne }) => {
    let total = 0n;
    for (let curseur = debut; curseur <= fin;) {
      const [a, m] = curseur.split('-').map(Number);
      const finMois = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
      const borne = finMois < fin ? finMois : fin;
      total += temoin({ ...ligne, debut: curseur, fin: borne }).ht;
      curseur = lendemain(borne);
    }
    return total;
  },
  // Prix de période saisi lu comme la remise affichée de la fiche (pour cent à deux décimales, remise.ts, prixAffichesLigne)
  // appliquée à la base de la période coupée, au lieu du prix saisi au même rapport.
  remiseAffichee: ({ quantite = '1', prix, prixPeriode, periodicite, debut, fin }) => {
    const q = exact.unites(quantite, 3);
    const pu = exact.unites(prix, 2);
    const baseP = exact.arrondi(q * pu * BigInt(periodicite), 1000n);
    const remise = exact.arrondi((baseP - exact.arrondi(q * exact.unites(prixPeriode, 2), 1000n)) * 10000n, baseP);
    const [n, d] = exact.fraction(debut, fin);
    return exact.arrondi(q * pu * n * (10000n - remise), 1000n * d * 10000n);
  },
};

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k3a2a');
    const auteur = (code) => (code === 'SA' ? b.secours : b.comptes[code]);
    const ADMIS = [...ADMINISTRATION, ...ASSISTANTES];
    const MOTIF = 'TEST motif de la résiliation K-3a-2a';

    // --- Données ---
    // Contrat de départ : abonnement mensuel à échoir du 01-01-2025, sans engagement, une ligne de 100,00 € HT par mois ouverte,
    // préavis de 1 mois et régime « non » (valeurs de banc, aides/options-cycle-de-vie.mjs), client B2B France du banc.
    const contrat = ({ lignes, ...extra } = {}) => b.creerContrat({ lignes: lignes ?? [b.ligne({ designation: `TEST Ligne K-3a-2a ${b.suffixe()}` })], ...extra });
    // Corps de résiliation valide sur ce contrat : réception le 10-02-2025, au plus tôt le 09-03-2025 avec 1 mois de préavis (la
    // veille du même jour, réponse de Nelson du 23-12-2026). Lot K-3b-3 : le canal est obligatoire pour noter une résiliation
    // (carte posée à Nelson le 24-12-2026, sans réponse : option recommandée appliquée, choix par défaut, à confirmer) ; ses
    // refus et ses effets sont éprouvés par contrats-recurrents-confirmation-resiliation.test.mjs.
    const corpsResiliation = (extra = {}) => ({ dateDemande: '10-02-2025', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '17-03-2025', motif: MOTIF, canal: 'LETTRE_RECOMMANDEE', ...extra });
    const resilier = (id, corps = corpsResiliation(), auth = b.par('SA')) => b.appeler('post', `/contrats-recurrents/${id}/resiliation`, corps, auth);
    const resilie = (id, extra = {}, auth = b.par('SA')) => b.ok(resilier(id, corpsResiliation(extra), auth));
    const corpsAnnulation = (extra = {}) => ({ motif: 'TEST annulation de la résiliation', dateAccordClient: fr(b.jour), moyenAccordClient: 'Courriel du client', ...extra });
    const annuler = (id, corps = corpsAnnulation(), auth = b.par('SA')) => b.appeler('post', `/contrats-recurrents/${id}/resiliation/annulation`, corps, auth);
    // Résiliation à partir d'aujourd'hui (préavis 0 sur le contrat) : la date d'effet donnée en jours après aujourd'hui.
    const resilieDepuisAujourdhui = (id, joursEffet, extra = {}, auth = b.par('SA')) => resilie(id, { dateDemande: fr(b.jour), dateEffet: fr(plusJours(b.jour, joursEffet)), ...extra }, auth);
    const fiche = (id, auth = b.par('SA')) => b.ok(b.appeler('get', `/contrats-recurrents/${id}`, undefined, auth));
    // Les sept colonnes relues en base : dates en AAAA-MM-JJ, horodatage de la notation tel quel.
    const enBase = async (id) => (await b.sql.query(`SELECT to_char("resiliationDemandeLe", 'YYYY-MM-DD') AS "demande", "resiliationInitiative" AS "initiative",
      "resiliationNature" AS "nature", to_char("resiliationEffetLe", 'YYYY-MM-DD') AS "effet", "resiliationMotif" AS "motif", "resiliationNoteeParId" AS "noteeParId",
      "resiliationNoteeLe" AS "noteeLe", "statut" FROM "ContratRecurrent" WHERE "id" = $1`, [id])).rows[0];
    const VIDE_EN_BASE = { demande: null, initiative: null, nature: null, effet: null, motif: null, noteeParId: null, noteeLe: null };
    const lignesEnBase = async (id) => (await b.sql.query(`SELECT "id", "ordre", to_char("dateDebut", 'YYYY-MM-DD') AS "dateDebut", to_char("dateFin", 'YYYY-MM-DD') AS "dateFin"
      FROM "ContratRecurrentLigne" WHERE "contratRecurrentId" = $1 ORDER BY "ordre"`, [id])).rows;
    const journal = (id) => b.prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    // Écriture admise : statut, tables changées et entrées nouvelles du journal des contrats.
    const ecriture = async (appel, statut, quoi) => {
      const avant = await b.empreinte();
      const anciennes = new Set((await b.prisma.journalSaisieChantier.findMany({ select: { id: true } })).map((e) => e.id));
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      const tables = tablesChangees(avant, await b.empreinte());
      const nouvelles = (await b.prisma.journalSaisieChantier.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).filter((e) => !anciennes.has(e.id));
      return { res, tables, nouvelles };
    };
    const nouveauClient = async (typeClient, libelle) => b.ok(b.appeler('post', '/clients', { raisonSociale: `TEST K-3a-2a ${libelle} ${b.suffixe()}`, typeClient }), 201);
    const maintenanceRattachee = async (contratRecurrent, statut = 'ACTIF') => {
      const maintenance = await b.ok(b.appeler('post', '/contrats-maintenance', {
        clientId: contratRecurrent.clientId, titre: `TEST Maintenance K-3a-2a ${b.suffixe()}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-03-2099',
      }), 201);
      await b.ok(b.appeler('post', `/contrats-recurrents/${contratRecurrent.id}/rattachement`, { contratMaintenanceId: maintenance.id, motif: 'TEST rattachement K-3a-2a' }));
      if (statut !== 'ACTIF') await b.ok(b.appeler('patch', `/contrats-maintenance/${maintenance.id}/statut`, { statut, motif: `TEST passage à ${statut}` }));
      return maintenance;
    };
    const abandonner = (factureId, auth = b.par('SA')) => b.ok(b.appeler('post', `/factures/${factureId}/abandon`, { motif: 'TEST abandon du brouillon K-3a-2a' }, auth));
    let cleIntegration = null;
    const cle = async () => {
      if (!cleIntegration) {
        const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
        cleIntegration = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-3a-2a ${b.suffixe()}`, scopes }), 201);
      }
      return b.entete(cleIntegration.apiKey);
    };
    // Horloge figée (mock.timers sur Date seulement), remise dans un finally ; les jetons des comptes du banc sont sans expiration.
    const sousHorloge = async (instant, corps) => {
      mock.timers.enable({ apis: ['Date'], now: instant });
      try { return await corps(); } finally { mock.timers.reset(); }
    };
    // Écriture SQL déclencheurs suspendus, le temps d'une transaction (dates de création vieillies, comme
    // contrats-recurrents-augmentation-pose.test.mjs).
    const sousReplica = async (requetes) => {
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        await cx.query('SET LOCAL session_replication_role = replica');
        for (const [texte, valeurs] of requetes) await cx.query(texte, valeurs);
        await cx.query('COMMIT');
      } catch (erreur) {
        await cx.query('ROLLBACK').catch(() => {});
        throw erreur;
      } finally { cx.release(); }
    };

    // ==================================================================================================================
    // Modèle (migration 20261222230000_resiliation_contrat_recurrent).
    // ==================================================================================================================

    // Écarte : une migration absente ou annulée ; une colonne obligatoire ou dotée d'une valeur par défaut (un contrat neuf serait
    // « résilié ») ; une date de type texte ; une fiche ou une liste qui omettrait les colonnes ou les rendrait autrement que null.
    test('modèle : migration enregistrée ; sept colonnes facultatives sans valeur par défaut (trois horodatages, quatre textes) ; vides sur un contrat neuf, rendues null par la fiche et la liste à chaque compte admis', async () => {
      const { rows: migration } = await b.sql.query(`SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '20261222230000_resiliation_contrat_recurrent'`);
      assert.equal(migration.length, 1, 'migration du lot enregistrée');
      assert.ok(migration[0].finished_at && !migration[0].rolled_back_at, 'migration terminée, sans retour arrière');
      // Les deux colonnes du lot K-3a-3a (choix et terme de la facturation jusqu'au terme) sont éprouvées par
      // contrats-recurrents-engagement-restant.test.mjs, les deux du lot K-3a-4 (correction de la date d'effet) par
      // contrats-recurrents-correction-resiliation.test.mjs, les trois du lot K-3b-3 (canal, précision, date d'envoi) par
      // contrats-recurrents-confirmation-resiliation.test.mjs.
      const colonnes = (await b.sql.query(`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_name = 'ContratRecurrent' AND column_name LIKE 'resiliation%' AND column_name NOT IN ('resiliationJusquAuTerme', 'resiliationTermeLe', 'resiliationCorrigeeLe', 'resiliationCorrigeeParId',
          'resiliationCanal', 'resiliationCanalPrecision', 'resiliationEnvoyeeLe')
        ORDER BY column_name`)).rows;
      const horodatage = 'timestamp without time zone';
      assert.deepEqual(colonnes, [
        ['resiliationDemandeLe', horodatage], ['resiliationEffetLe', horodatage], ['resiliationInitiative', 'text'], ['resiliationMotif', 'text'],
        ['resiliationNature', 'text'], ['resiliationNoteeLe', horodatage], ['resiliationNoteeParId', 'text'],
      ].map(([column_name, data_type]) => ({ column_name, data_type, is_nullable: 'YES', column_default: null })));
      const c = await contrat();
      assert.deepEqual(sans(await enBase(c.id), ['statut']), VIDE_EN_BASE, 'contrat neuf : colonnes vides');
      assert.deepEqual(choisir(c, RESIL), Object.fromEntries(RESIL.map((k) => [k, null])), 'réponse de la création');
      for (const code of ADMIS) {
        assert.deepEqual(choisir(await fiche(c.id, b.par(code)), RESIL), Object.fromEntries(RESIL.map((k) => [k, null])), `${code} : fiche`);
        const liste = await b.ok(b.appeler('get', '/contrats-recurrents', undefined, b.par(code)));
        assert.deepEqual(choisir(liste.find((x) => x.id === c.id), RESIL), Object.fromEntries(RESIL.map((k) => [k, null])), `${code} : liste`);
      }
    });

    // ==================================================================================================================
    // Noter une résiliation : comptes, journal, droits.
    // ==================================================================================================================

    // Un cas par compte admis, chacun avec une autre saisie admise (nature, initiative, forme des dates, motif rogné). Écarte : un
    // compte du registre refusé ; une colonne non écrite ou écrite autrement que saisie (date décalée d'un jour par un fuseau, motif
    // non rogné) ; un auteur pris ailleurs que dans la session ; une écriture hors du contrat et du journal ; une entrée absente,
    // en double, sans motif, dont l'« avant » serait déjà résilié ou dont d'autres champs que la résiliation changeraient ; des
    // avertissements inventés.
    test('noter : chaque compte admis (SA, AD, AD-COM, DIR, AT, AT2) — 200, réponse = le contrat avec ses sept colonnes et ses avertissements (aucun), colonnes en base, une seule entrée RESILIATION (auteur, motif rogné, avant sans résiliation, après avec, rien d’autre ne change) ; seuls le contrat et le journal sont écrits', async () => {
      const cas = {
        SA: [{}, {}, ['2025-02-10', 'CLIENT', 'ORDINAIRE', '2025-03-17', MOTIF]],
        // Au plus tôt exact (préavis de 1 mois, la veille du même jour : le 09-03-2025, et non le 10-03-2025 « de date à date »),
        // à l'initiative de la société.
        AD: [{}, { initiative: 'SOCIETE', dateEffet: '09-03-2025' }, ['2025-02-10', 'SOCIETE', 'ORDINAIRE', '2025-03-09', MOTIF]],
        // Motifs légaux : au plus tôt le jour de la réception, sans préavis.
        'AD-COM': [{}, { nature: 'FAUTE_PRESTATAIRE', dateEffet: '10-02-2025' }, ['2025-02-10', 'CLIENT', 'FAUTE_PRESTATAIRE', '2025-02-10', MOTIF]],
        DIR: [{}, { nature: 'MOTIF_CONTRAT', dateDemande: '01-07-2025', dateEffet: '15-08-2025' }, ['2025-07-01', 'CLIENT', 'MOTIF_CONTRAT', '2025-08-15', MOTIF]],
        // Rétractation d'un consommateur : date d'effet avant sa réception (R-1000-2), sans avertissement.
        AT: [{ regimeConsommateur: true }, { nature: 'RETRACTATION', dateDemande: '05-01-2025', dateEffet: '03-01-2025' }, ['2025-01-05', 'CLIENT', 'RETRACTATION', '2025-01-03', MOTIF]],
        // Dates en AAAA-MM-JJ, « jusqu'au terme » à false, motif entouré d'espaces.
        AT2: [{}, { dateDemande: '2025-02-10', dateEffet: '2025-03-31', jusquAuTerme: false, motif: '  TEST motif entouré d’espaces  ' }, ['2025-02-10', 'CLIENT', 'ORDINAIRE', '2025-03-31', 'TEST motif entouré d’espaces']],
      };
      for (const code of ADMIS) {
        const [extraContrat, extraCorps, [demande, initiative, nature, effet, motif]] = cas[code];
        const c = await contrat(extraContrat);
        const avantAppel = Date.now();
        const { res, tables, nouvelles } = await ecriture(() => resilier(c.id, corpsResiliation(extraCorps), b.par(code)), 200, `noter par ${code}`);
        const apresAppel = Date.now();
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : seuls le contrat et le journal sont écrits`);
        assert.deepEqual(Object.keys(res.body).sort(), [...CLES_CONTRAT, 'avertissements'].sort(), `${code} : clés de la réponse`);
        assert.deepEqual(res.body.avertissements, [], `${code} : aucun avertissement`);
        assert.deepEqual(sans(choisir(res.body, RESIL), ['resiliationNoteeLe']), {
          resiliationDemandeLe: minuit(demande), resiliationInitiative: initiative, resiliationNature: nature, resiliationEffetLe: minuit(effet),
          resiliationMotif: motif, resiliationNoteeParId: auteur(code).id,
        }, `${code} : réponse`);
        const lu = await enBase(c.id);
        assert.deepEqual(sans(lu, ['noteeLe']), { demande, initiative, nature, effet, motif, noteeParId: auteur(code).id, statut: 'ACTIF' }, `${code} : en base`);
        const notee = new Date(lu.noteeLe).getTime();
        assert.ok(notee >= avantAppel - 1000 && notee <= apresAppel + 1000, `${code} : notée à l’instant de l’appel (${lu.noteeLe.toISOString()})`);
        assert.equal(res.body.resiliationNoteeLe, lu.noteeLe.toISOString(), `${code} : horodatage rendu`);
        assert.equal(nouvelles.length, 1, `${code} : une seule entrée`);
        const [e] = nouvelles;
        assert.deepEqual([e.action, e.cible, e.cibleId, e.contratRecurrentId, e.auteurId, e.motif], ['RESILIATION', 'CONTRAT_RECURRENT', c.id, c.id, auteur(code).id, motif], `${code} : entrée`);
        assert.deepEqual(choisir(e.avant, RESIL), Object.fromEntries(RESIL.map((k) => [k, null])), `${code} : avant sans résiliation`);
        assert.deepEqual(choisir(e.apres, RESIL), choisir(res.body, RESIL), `${code} : après = la réponse`);
        // Lot K-3b-3 : le canal du corps (lettre recommandée, sans précision ni date d'envoi) est noté avec la résiliation.
        assert.deepEqual(choisir(e.apres, CANAL), { resiliationCanal: 'LETTRE_RECOMMANDEE', resiliationCanalPrecision: null, resiliationEnvoyeeLe: null }, `${code} : canal noté`);
        assert.deepEqual(sans(e.avant, [...RESIL, ...CANAL, 'updatedAt']), sans(e.apres, [...RESIL, ...CANAL, 'updatedAt']), `${code} : rien d’autre ne change`);
      }
    });

    // Mêmes droits que le registre (requireGestionContratsRecurrents), en session seulement, pour les deux routes. Écarte : une
    // garde ouverte par le lot à un autre type de compte (commercial, comptable, conducteur de travaux…) ; une clé d'intégration
    // admise ; une route /api/v1 ; un refus de droit écrit après une lecture du contrat (un 404 ou un 409 servi à un compte refusé).
    test('droits des deux routes : 403 au message de la garde pour les sept autres types de compte, 401 sans session, par un jeton d’un autre secret et par une clé d’intégration ; aucune route /api/v1 (404) ; rien d’écrit', async () => {
      const libre = await contrat();
      const resiliee = await contrat({ preavisMois: 0 });
      await resilieDepuisAujourdhui(resiliee.id, 20);
      const parCle = await cle();
      for (const [route, id, corps] of [['noter', libre.id, corpsResiliation()], ['annuler', resiliee.id, corpsAnnulation()]]) {
        const appel = (cible, auth) => (route === 'noter' ? resilier(cible, corps, auth) : annuler(cible, corps, auth));
        for (const code of AUTRES_TYPES) {
          await b.refuse(() => appel(id, b.par(code)), 403, REFUS.garde, `${route} par ${code}`);
          await b.refuse(() => appel(randomUUID(), b.par(code)), 403, REFUS.garde, `${route} par ${code}, contrat inexistant`);
        }
        await b.refuse(() => appel(id, null), 401, REFUS.authentification, `${route} sans session`);
        await b.refuse(() => appel(id, b.entete(b.jwt.sign({ id: b.comptes.AD.id }, 'autre-secret'))), 401, REFUS.session, `${route} par un jeton d’un autre secret`);
        await b.refuse(() => appel(id, parCle), 401, REFUS.session, `${route} par une clé d’intégration`);
        const chemin = route === 'noter' ? `/v1/contrats-recurrents/${id}/resiliation` : `/v1/contrats-recurrents/${id}/resiliation/annulation`;
        await b.refuse(() => b.appeler('post', chemin, corps, parCle), 404, undefined, `${route} par une clé d’intégration sur /api/v1 : route absente`);
      }
      assert.deepEqual(sans(await enBase(libre.id), ['statut']), VIDE_EN_BASE, 'contrat libre : toujours sans résiliation');
      assert.equal((await enBase(resiliee.id)).effet, plusJours(b.jour, 20), 'contrat résilié : résiliation toujours notée');
    });

    // ==================================================================================================================
    // Noter : refus de saisie (400, avant toute lecture du contrat) et leur ordre.
    // ==================================================================================================================

    // Ordre : date de réception (dateDemande), initiative, nature, date d'effet, « jusqu'au terme », motif, motif légal à l'initiative de la
    // société ; chaque cas rend aussi invalides les champs qui suivent, pour prouver l'ordre. Écarte : une date au format libre ou
    // impossible (31-02) acceptée ; une liste ouverte (minuscules, valeur inconnue) ; « jusqu'au terme » accepté sous une autre
    // forme que l'absence, null, true ou false (true admis depuis le lot K-3a-3a) ; un motif trop court, trop long, ou avec un caractère de contrôle ou
    // invisible ; un motif légal noté à l'initiative de la société ; un refus de saisie rendu après la recherche du contrat (404).
    test('noter, saisie : chaque refus 400 au message exact, dans l’ordre (réception, initiative, nature, effet, jusqu’au terme, motif, motif légal de la société), avant la recherche du contrat ; rien d’écrit', async () => {
      const c = await contrat();
      const tout = { dateDemande: 'hier', initiative: 'client', nature: 'ordinaire', dateEffet: 'fin du mois', jusquAuTerme: true, motif: 'ab' };
      const cas = [];
      for (const valeur of [undefined, null, '', '31-02-2025', '2025-02-30', '10/02/2025', '10-02-25', 'demain', 20250210]) cas.push([`demande ${JSON.stringify(valeur)}`, { ...tout, dateDemande: valeur }, REFUS.dateDemande]);
      const demandeOk = { ...tout, dateDemande: '10-02-2025' };
      for (const valeur of [undefined, null, '', 'client', 'Client', 'AUTRE', 'SOCIETE ']) cas.push([`initiative ${JSON.stringify(valeur)}`, { ...demandeOk, initiative: valeur }, REFUS.initiative]);
      const initiativeOk = { ...demandeOk, initiative: 'CLIENT' };
      for (const valeur of [undefined, null, '', 'ordinaire', 'JUSQU_AU_TERME', 'RESILIATION', 'FAUTE']) cas.push([`nature ${JSON.stringify(valeur)}`, { ...initiativeOk, nature: valeur }, REFUS.nature]);
      const natureOk = { ...initiativeOk, nature: 'ORDINAIRE' };
      for (const valeur of [undefined, null, '', '32-03-2025', '2025-13-17', '17-03', 'fin du mois']) cas.push([`effet ${JSON.stringify(valeur)}`, { ...natureOk, dateEffet: valeur }, REFUS.dateEffet]);
      const effetOk = { ...natureOk, dateEffet: '17-03-2025' };
      for (const valeur of ['true', 'false', 'oui', 1, 0, '', [true], {}]) cas.push([`jusqu’au terme ${JSON.stringify(valeur)}`, { ...effetOk, jusquAuTerme: valeur }, REFUS.jusquAuTerme]);
      const termeOk = { ...effetOk, jusquAuTerme: false };
      for (const valeur of [undefined, null, '', 'ab', '  ab  ', 'x'.repeat(501), 'TEST\u0007motif', 'TEST\u200Bmotif', 42]) cas.push([`motif ${JSON.stringify(valeur)?.slice(0, 20)}`, { ...termeOk, motif: valeur }, REFUS.motif]);
      for (const nature of NATURES_LEGALES) cas.push([`société, ${nature}`, { ...termeOk, motif: MOTIF, initiative: 'SOCIETE', nature }, REFUS.motifLegalSociete]);
      for (const [quoi, corps, message] of cas) {
        const envoye = Object.fromEntries(Object.entries(corps).filter(([, v]) => v !== undefined));
        await b.refuse(() => resilier(c.id, envoye), 400, message, quoi);
      }
      // Avant la recherche du contrat : un contrat inexistant avec une saisie invalide répond 400, avec une saisie valide 404.
      await b.refuse(() => resilier(randomUUID(), { ...tout }), 400, REFUS.dateDemande, 'contrat inexistant, saisie invalide');
      await b.refuse(() => resilier(randomUUID(), { ...termeOk, motif: 'ab' }), 400, REFUS.motif, 'contrat inexistant, motif invalide');
      await b.refuse(() => resilier(randomUUID(), corpsResiliation()), 404, REFUS.introuvable, 'contrat inexistant, saisie valide');
      await b.refuse(() => resilier('pas-un-uuid', corpsResiliation()), 404, REFUS.introuvable, 'identifiant quelconque');
      assert.deepEqual(sans(await enBase(c.id), ['statut']), VIDE_EN_BASE);
    });

    // Écarte : un motif de 3 ou de 500 caractères refusé (bornes exclusives) ; un motif gardé avec ses espaces ; « jusqu'au terme »
    // absent ou null refusé ; une date avec heure (forme que l'API rend elle-même) refusée ou lue au jour UTC décalé.
    test('noter, saisie admise aux bornes : motif de 3 et de 500 caractères (rogné), « jusqu’au terme » absent ou null, dates avec heure lues au jour écrit', async () => {
      for (const [quoi, extra, attendu] of [
        ['motif de 3 caractères', { motif: ' abc ' }, { motif: 'abc' }],
        ['motif de 500 caractères', { motif: 'é'.repeat(500) }, { motif: 'é'.repeat(500) }],
        ['jusqu’au terme null', { jusquAuTerme: null }, {}],
        ['dates avec heure', { dateDemande: '2025-02-10T23:30:00+02:00', dateEffet: '2025-03-17T00:00:00.000Z' }, {}],
      ]) {
        const c = await contrat();
        await resilie(c.id, extra);
        assert.deepEqual(choisir(await enBase(c.id), ['demande', 'effet', 'motif']), { demande: '2025-02-10', effet: '2025-03-17', motif: MOTIF, ...attendu }, quoi);
      }
    });

    // ==================================================================================================================
    // Noter : refus liés au contrat, dans la transaction.
    // ==================================================================================================================

    // Écarte : une résiliation notée sur un contrat terminé ou annulé ; une seconde résiliation qui remplacerait la première ; une
    // demande datée de demain (jour de la société) acceptée ; une demande du jour refusée comme « future » (comparaison d'une date
    // avec heure au jour) ; un 404 qui écrirait.
    test('noter, contrat : 404 inexistant ; 409 terminé ou annulé ; 409 résiliation déjà notée (la première reste) ; 400 réception de demain ; réception et effet du jour admis', async () => {
      const termine = await contrat();
      await b.ok(b.cloturerLigne(termine.id, termine.lignes[0].id, '31-01-2025'));
      await b.ok(b.changerStatut(termine.id, 'TERMINE'));
      await b.refuse(() => resilier(termine.id), 409, REFUS.terminal, 'contrat terminé');
      const annule = await contrat();
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      await b.refuse(() => resilier(annule.id), 409, REFUS.terminal, 'contrat annulé');
      const deja = await contrat();
      await resilie(deja.id);
      await b.refuse(() => resilier(deja.id, corpsResiliation({ dateEffet: '31-03-2025', motif: 'TEST seconde résiliation' })), 409, REFUS.dejaNotee, 'seconde résiliation');
      await b.refuse(() => resilier(deja.id, corpsResiliation({ dateEffet: 'invalide' })), 400, REFUS.dateEffet, 'seconde résiliation, saisie invalide : 400 d’abord');
      assert.deepEqual(choisir(await enBase(deja.id), ['effet', 'motif']), { effet: '2025-03-17', motif: MOTIF }, 'la première résiliation reste');
      const sansPreavis = await contrat({ preavisMois: 0 });
      const demain = fr(plusJours(b.jour, 1));
      await b.refuse(() => resilier(sansPreavis.id, corpsResiliation({ dateDemande: demain, dateEffet: demain })), 400, REFUS.demandeFuture, 'réception de demain');
      await b.refuse(() => resilier(sansPreavis.id, corpsResiliation({ dateDemande: fr(plusJours(b.jour, 400)), dateEffet: fr(plusJours(b.jour, 400)) })), 400, REFUS.demandeFuture, 'demande dans plus d’un an');
      await resilie(sansPreavis.id, { dateDemande: fr(b.jour), dateEffet: fr(b.jour) });
      assert.deepEqual(choisir(await enBase(sansPreavis.id), ['demande', 'effet']), { demande: b.jour, effet: b.jour }, 'demande et effet du jour');
    });

    // « Oui, motifs légaux compris » ; lecture retenue (choix par défaut, à confirmer) : le défaut d'information (L215-1) ne vaut
    // que pour un client consommateur ou non-professionnel, régime « Oui » du contrat ou client actuellement particulier ; depuis
    // ce7a1410 (R-1000-1), la rétractation n'est plus réservée au consommateur (test suivant). Écarte : le défaut d'information
    // admis pour une entreprise ou une association au régime « Non » ; un régime lu sur le seul contrat (un client devenu
    // particulier refusé) ; la faute du prestataire ou le motif prévu au contrat réservés au consommateur, ou avertis.
    test('défaut d’information réservé au consommateur : refusé (400) pour une entreprise ou une association au régime « Non », admis au régime « Oui » et pour un client devenu particulier ; inexécution par le prestataire et motif prévu au contrat admis pour une entreprise, sans avertissement ; rien d’écrit à chaque refus', async () => {
      const options = { dureeEngagementMois: 12, reconductionTacite: true };
      const corps = { nature: 'DEFAUT_INFORMATION', dateDemande: '10-01-2026', dateEffet: '10-01-2026' };
      const entreprise = await contrat(options);
      const association = await contrat({ client: await nouveauClient('ASSOCIATION', 'association'), regimeConsommateur: false, ...options });
      for (const [quoi, c] of [['entreprise', entreprise], ['association, régime non', association]]) {
        await b.refuse(() => resilier(c.id, corpsResiliation(corps)), 400, REFUS.motifConsommateur, quoi);
      }
      const regimeOui = await contrat({ regimeConsommateur: true, ...options });
      assert.deepEqual((await resilie(regimeOui.id, corps)).avertissements, [], 'régime oui : admis, sans avertissement');
      const client = await nouveauClient('B2B_FRANCE', 'devenu particulier');
      const devenuParticulier = await contrat({ client, regimeConsommateur: false, ...options });
      assert.equal((await b.ok(b.appeler('put', `/clients/${client.id}`, { typeClient: 'PARTICULIER' }))).typeClient, 'PARTICULIER');
      assert.deepEqual((await resilie(devenuParticulier.id, corps)).avertissements, [], 'devenu particulier : admis, sans avertissement');
      assert.deepEqual(choisir(await enBase(devenuParticulier.id), ['nature', 'effet']), { nature: 'DEFAUT_INFORMATION', effet: '2026-01-10' });
      for (const nature of ['FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT']) {
        const c = await contrat({ preavisMois: 2 });
        assert.deepEqual((await resilie(c.id, { nature, dateEffet: '10-02-2025' })).avertissements, [], `${nature} : aucun avertissement`);
        assert.deepEqual(choisir(await enBase(c.id), ['nature', 'effet']), { nature, effet: '2025-02-10' }, `${nature} : entreprise au régime « Non », sans préavis`);
      }
    });

    // Rétractation (avis de l'expert-comptable du 23-12-2026 : R-1000-1, admise pour tout client, un professionnel ne se rétractant
    // que dans les conditions de L221-3, que l'API ne voit pas, d'où un avertissement seul ; R-1000-2, sans demande expresse
    // d'exécution anticipée, rien n'est dû : date d'effet entre la veille du début et le jour de la réception, inclus ; commit
    // f1445570 : reçue avant la veille du début, la date d'effet est la veille du début, seule admise, rien n'étant dû).
    // Contrat du 01-01-2025, préavis de 1 mois (ignoré). Écarte : la rétractation refusée à une entreprise ou à une association au
    // régime « Non » (règle d'avant ce7a1410) ; l'avertissement L221-3 absent pour un professionnel, ou servi à un consommateur ;
    // une date d'effet après la réception admise (borne large), ou la réception elle-même refusée (borne stricte) ; un préavis
    // appliqué à la rétractation ; une date d'effet avant la veille du début admise.
    // Reçue avant la veille du début (contrat du 01-06-2025, réception le 10-01-2025, veille le 31-05-2025). Écarte : la veille
    // refusée (règle d'avant f1445570 : effet au plus tard la réception, au plus tôt la veille, aucune date possible) ; une date
    // d'effet avant la réception, le jour de la réception, entre la réception et la veille, ou après la veille admise ; avant la
    // veille, le refus « au plus tôt la veille du début » servi au lieu du message de la rétractation (comparaison `>` au lieu de
    // `!==`, ou branche absente) ; une période facturée malgré la veille (01-06-2025, un jour ou un mois). Reçue la veille même du
    // début (contrat du 11-01-2025) : écarte cette réception traitée comme reçue avant le début (`<=` au lieu de `<` : le message de
    // la veille servi au lieu de celui de la réception).
    test('rétractation : admise pour tout client, avertissement L221-3 pour un professionnel (entreprise, association au régime « Non ») et pas pour un consommateur ; date d’effet entre la veille du début et le jour de la réception inclus ; au-delà de la réception, 400 au message exact ; avant la veille du début, 400 ; reçue avant la veille du début : la veille seule admise (aucune période, 0 €), toute autre date 400 au message exact ; rien d’écrit à chaque refus', async () => {
      const retractation = (extra) => ({ nature: 'RETRACTATION', dateDemande: '10-01-2025', ...extra });
      const entreprise = await contrat();
      for (const effet of ['11-01-2025', '10-02-2025']) {
        await b.refuse(() => resilier(entreprise.id, corpsResiliation(retractation({ dateEffet: effet }))), 400, REFUS.retractationApresReception('10-01-2025'), `entreprise, effet le ${effet}`);
      }
      await b.refuse(() => resilier(entreprise.id, corpsResiliation(retractation({ dateEffet: '30-12-2024' }))), 400, REFUS.effetAvantDebut('31-12-2024'), 'effet avant la veille du début');
      // Reçue avant la veille du début : toute autre date que la veille refusée au message de la rétractation, puis la veille admise.
      const tardif = await contrat({ dateDebut: '01-06-2025', lignes: [b.ligne({ dateDebut: '01-06-2025' })] });
      for (const [effet, quoi] of [['09-01-2025', 'avant la réception'], ['10-01-2025', 'le jour de la réception'], ['11-01-2025', 'le lendemain de la réception'],
        ['30-05-2025', 'l’avant-veille du début'], ['01-06-2025', 'le jour du début'], ['10-02-2025', 'un mois après la réception']]) {
        await b.refuse(() => resilier(tardif.id, corpsResiliation(retractation({ dateEffet: effet }))), 400, REFUS.retractationAvantDebut('31-05-2025'), `reçue avant le début, effet ${quoi} (${effet})`);
      }
      const avant = await ecriture(() => resilier(tardif.id, corpsResiliation(retractation({ dateEffet: '31-05-2025' }))), 200, 'reçue avant le début, effet la veille du début');
      assert.deepEqual(avant.tables, ['ContratRecurrent', 'JournalSaisieChantier'], 'reçue avant le début : seuls le contrat et le journal');
      assert.deepEqual(avant.nouvelles.map((e) => e.action), ['RESILIATION'], 'reçue avant le début : une entrée RESILIATION');
      assert.deepEqual(avant.res.body.avertissements, [TEXTES.avertissementL2213], 'reçue avant le début, entreprise : avertissement L221-3');
      assert.deepEqual(choisir(await enBase(tardif.id), ['demande', 'initiative', 'nature', 'effet']), { demande: '2025-01-10', initiative: 'CLIENT', nature: 'RETRACTATION', effet: '2025-05-31' });
      const et = await b.echeancier(tardif.id);
      assert.deepEqual([et.finFacturation, et.finResiliation, et.calculeJusquAu, et.sansFinConnue, et.periodes, et.ecartConcordance, et.periodesFactureesAuDelaResiliation],
        ['2025-05-31', '2025-05-31', null, false, [], null, []], 'reçue avant le début : aucune période, rien à facturer');
      await b.refuse(() => b.apercu(tardif.id, '2025-06-01'), 404, REFUS.echeanceIntrouvable, 'reçue avant le début : aperçu de juin');
      // Reçue la veille même du début : la règle de la réception (au plus tard ce jour), et non celle d'une réception antérieure.
      const borne = await contrat({ dateDebut: '11-01-2025', lignes: [b.ligne({ dateDebut: '11-01-2025' })] });
      await b.refuse(() => resilier(borne.id, corpsResiliation(retractation({ dateEffet: '11-01-2025' }))), 400, REFUS.retractationApresReception('10-01-2025'), 'reçue la veille du début, effet le jour du début');
      assert.deepEqual((await resilie(borne.id, retractation({ dateEffet: '10-01-2025' }))).avertissements, [TEXTES.avertissementL2213], 'reçue la veille du début, effet ce jour');
      assert.equal((await enBase(borne.id)).effet, '2025-01-10', 'reçue la veille du début : date d’effet');
      // Le jour de la réception, malgré le préavis de 1 mois : admis, avec l'avertissement L221-3.
      const { res, tables } = await ecriture(() => resilier(entreprise.id, corpsResiliation(retractation({ dateEffet: '10-01-2025' }))), 200, 'entreprise, effet le jour de la réception');
      assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier']);
      assert.deepEqual(res.body.avertissements, [TEXTES.avertissementL2213], 'entreprise : avertissement L221-3');
      assert.deepEqual(choisir(await enBase(entreprise.id), ['demande', 'initiative', 'nature', 'effet']), { demande: '2025-01-10', initiative: 'CLIENT', nature: 'RETRACTATION', effet: '2025-01-10' });
      const particulier = await nouveauClient('PARTICULIER', 'particulier rétractation');
      for (const [quoi, extraContrat, effet, attendu] of [
        ['association, régime non, effet entre les deux', { client: await nouveauClient('ASSOCIATION', 'association rétractation'), regimeConsommateur: false }, '05-01-2025', [TEXTES.avertissementL2213]],
        ['association, régime oui, veille du début', { client: await nouveauClient('ASSOCIATION', 'association oui'), regimeConsommateur: true }, '31-12-2024', []],
        ['entreprise, régime oui, jour de la réception', { regimeConsommateur: true }, '10-01-2025', []],
        ['particulier, veille du début', { client: particulier }, '31-12-2024', []],
      ]) {
        const c = await contrat(extraContrat);
        assert.deepEqual((await resilie(c.id, retractation({ dateEffet: effet }))).avertissements, attendu, quoi);
        assert.equal(fr((await enBase(c.id)).effet), effet, `${quoi} : date d’effet`);
      }
    });

    // R-1000-2 : sans demande expresse d'exécution anticipée, rien n'est dû, la date d'effet est la veille du début ; « La lister
    // jusqu'à son avoir » (B2) vaut aussi pour une période facturée avant la rétractation. Abonnement mensuel du 01-01-2025 à
    // 100,00 € HT par mois. Écarte : une période d'un jour ou d'un mois facturée après une rétractation à la veille du début (le
    // 01-01, 3,23 € ; janvier, 100,00 €) ; une période due dans la facturation automatique ; une facture de janvier encore
    // créable ; janvier, déjà facturé et émis, oublié de la liste, compté comme un écart de concordance, ou rendu à facturer après
    // son avoir total ; une clôture admise avant l'avoir ; une ligne close après la veille de son début.
    test('rétractation à effet la veille du début : aucune période ni rien à facturer (0 €, rien dû à la facturation automatique, facture de janvier introuvable) ; janvier déjà facturé et émis reste listé au-delà de l’effet, sans écart de concordance, jusqu’à son avoir total, sans nouvelle facture à créer ; clôture ensuite, ligne close la veille de son début', async () => {
      const corps = { nature: 'RETRACTATION', dateDemande: '10-01-2025', dateEffet: '31-12-2024' };
      const vide = await contrat({ regimeConsommateur: true });
      assert.deepEqual((await resilie(vide.id, corps)).avertissements, [], 'consommateur, rien de facturé : aucun avertissement');
      const e = await b.echeancier(vide.id);
      assert.deepEqual([e.finFacturation, e.finResiliation, e.calculeJusquAu, e.sansFinConnue, e.periodes, e.ecartConcordance, e.periodesFactureesAuDelaResiliation],
        ['2024-12-31', '2024-12-31', null, false, [], null, []], 'aucune période');
      await b.refuse(() => b.apercu(vide.id, '2025-01-01'), 404, REFUS.echeanceIntrouvable, 'aperçu de janvier');
      await b.refuse(() => b.creer(vide.id, '2025-01-01', { totalHtAttendu: 100 }), 404, REFUS.echeanceIntrouvable, 'facture de janvier');
      const automatique = async () => (await b.ok(b.appeler('get', '/contrats-recurrents/facturation-automatique'))).periodesSansFacture.map((p) => p.contrat.id);
      assert.ok(!(await automatique()).includes(vide.id), 'facturation automatique : rien de dû');
      // Janvier facturé et émis avant la rétractation d'une entreprise : avertissements dans l'ordre (période, L221-3).
      const facture = await contrat();
      const janvier = await b.facturer(facture.id, '2025-01-01');
      await b.emise(janvier.id);
      const numero = (await b.facture(janvier.id)).numero;
      assert.ok(numero, 'janvier numérotée');
      assert.deepEqual((await resilie(facture.id, corps)).avertissements, [TEXTES.avertissementUnePeriode('31-12-2024'), TEXTES.avertissementL2213], 'période au-delà, puis L221-3');
      let ef = await b.echeancier(facture.id);
      assert.deepEqual([ef.periodes, ef.ecartConcordance, ef.periodesFactureesAuDelaResiliation], [[], null, [
        { periodeDebut: '2025-01-01', fin: '2025-01-31', factures: [{ id: janvier.id, numero, statut: 'EMISE', avoirResiliation: TEXTES.avoirPossible('2024-12-31') }], message: TEXTES.factureeAuDela('31-12-2024') },
      ]], 'janvier listée au-delà, aucune période à facturer');
      await b.refuse(() => b.changerStatut(facture.id, 'TERMINE'), 409, REFUS.clotureAuDela('01-01-2025', '31-12-2024'), 'clôture avant l’avoir');
      await b.ok(b.avoirTotal(janvier.id));
      ef = await b.echeancier(facture.id);
      assert.deepEqual([ef.periodes, ef.periodesFactureesAuDelaResiliation, ef.ecartConcordance], [[], [], null], 'après l’avoir total : rien de listé, rien à facturer');
      await b.refuse(() => b.creer(facture.id, '2025-01-01', { totalHtAttendu: 100 }), 404, REFUS.echeanceIntrouvable, 'aucune nouvelle facture de janvier');
      assert.ok(!(await automatique()).includes(facture.id), 'facturation automatique : rien de dû après l’avoir');
      const { tables } = await ecriture(() => b.changerStatut(facture.id, 'TERMINE'), 200, 'clôture');
      assert.deepEqual(tables, ['ContratRecurrent', 'ContratRecurrentLigne', 'JournalSaisieChantier']);
      assert.deepEqual((await lignesEnBase(facture.id)).map((l) => [l.dateDebut, l.dateFin]), [['2025-01-01', '2024-12-31']], 'ligne close la veille de son début');
    });

    // L215-1 (avis de l'expert-comptable, R-K3-3) : la résiliation à tout moment pour défaut d'information ne vaut qu'à compter de
    // la reconduction tacite. Contrat du 01-01-2025 engagé 12 mois : fin d'engagement le 31-12-2025. Écarte : un défaut
    // d'information admis sans reconduction tacite, sans engagement, ou demandé le jour même de la fin d'engagement (comparaison
    // d'une date avec heure au jour : le 31-12-2025 passerait) ; un préavis appliqué à ce motif (3 mois : effet au 31-03-2026).
    test('défaut d’information (L215-1) : refusé sans reconduction tacite ou sans engagement ; refusé pour une demande au plus tard le dernier jour de l’engagement (31-12-2025), message à cette date ; admis le lendemain, effet le jour de la demande malgré 3 mois de préavis', async () => {
      const tacite = await contrat({ regimeConsommateur: true, dureeEngagementMois: 12, reconductionTacite: true, preavisMois: 3 });
      for (const demande of ['15-06-2025', '31-12-2025']) {
        await b.refuse(() => resilier(tacite.id, corpsResiliation({ nature: 'DEFAUT_INFORMATION', dateDemande: demande, dateEffet: demande })), 400, REFUS.defautInformationAvant('31-12-2025'), `demande du ${demande}`);
      }
      for (const [quoi, extra] of [['sans reconduction tacite', { dureeEngagementMois: 12, reconductionTacite: false }], ['sans engagement', {}]]) {
        const c = await contrat({ regimeConsommateur: true, ...extra });
        await b.refuse(() => resilier(c.id, corpsResiliation({ nature: 'DEFAUT_INFORMATION', dateDemande: '10-01-2026', dateEffet: '10-01-2026' })), 400, REFUS.defautInformationSansReconduction, quoi);
      }
      await resilie(tacite.id, { nature: 'DEFAUT_INFORMATION', dateDemande: '01-01-2026', dateEffet: '01-01-2026' });
      assert.deepEqual(choisir(await enBase(tacite.id), ['demande', 'nature', 'effet']), { demande: '2026-01-01', nature: 'DEFAUT_INFORMATION', effet: '2026-01-01' });
    });

    // « Au jour près » ; préavis compté « la veille du même jour » : réponse de Nelson du 23-12-2026 à 06:48:57 UTC à la carte
    // « Comment compter un préavis en mois, sachant qu'il fixe aussi la date limite de non-reconduction ? » (commentaire
    // 7983657576 de #995 ; « Reçue le 15-01, préavis 2 mois : fin au plus tôt le 14-03 »). Cadrage du lot, périmètre 1 : date
    // d'effet au plus tôt = finEngagement(réception, préavis), le jour ramené au dernier jour d'un mois plus court, puis la
    // veille (règle 6 « A » ; lecture retenue pour le préavis, à confirmer). Dates recalculées à part
    // (/tmp/k3pv/ctrl/verif_dates.py). Chaque borne écarte :
    //  - « de date à date » (R-1000-3, règle d'avant ce lot), toujours un jour plus tard : la borne d'avant est ici la date
    //    « plus tard », admise, et la veille de la nouvelle borne est refusée ;
    //  - E2 (10-03-2025, 1 mois) → 09-04-2025 : 10-04 (de date à date), 30-04 (dernier jour du mois) ;
    //  - 15-01-2025, 2 mois → 14-03-2025 (exemple de la carte) : 15-03 (de date à date), 16-03 (60 jours), 31-03 ;
    //  - 31-01-2025, 1 mois → 27-02-2025 : 28-02 (de date à date, ou la veille de la réception plus un mois), 02-03 (fin de mois
    //    sans ramener le jour : débordement de Date.UTC, puis la veille) ;
    //  - 31-01-2024, 1 mois → 28-02-2024 (année bissextile) : 29-02 (de date à date), 27-02 (février de 28 jours) ;
    //  - 31-12-2024, 2 mois → 27-02-2025 : 28-02 (de date à date), 02-03 (débordement) ;
    //  - 01-01-2025, 2 mois → 28-02-2025 (N4 du contrôle de cohérence, transposé de 2027 : réception non future) : 01-03 (de date
    //    à date ; la borne au plus tôt finit désormais la période civile de février au lieu d'entamer mars) ;
    //  - préavis 0 et motif légal (préavis de 2 mois ignoré) : le jour de la réception, la veille refusée ;
    //  - préavis non renseigné (contrat d'avant K-3a-1) : 409 pour une résiliation ordinaire, un motif légal admis ;
    //  - comparaison inversée (un effet plus tardif refusé) ; raison du refus d'avant ce lot (« réception de la résiliation plus
    //    le préavis de N mois »).
    test('préavis compté la veille du même jour : au plus tôt la veille du même jour, préavis mois après la réception, le jour ramené au dernier jour d’un mois plus court (E2 : 09-04-2025 ; 15-01, 2 mois → 14-03 ; 31-01 → 27-02 ; 31-01-2024 → 28-02-2024 ; 31-12, 2 mois → 27-02 ; 01-01, 2 mois → 28-02) ; préavis 0 ou motif légal : le jour de la réception ; préavis non renseigné : 409 pour une résiliation ordinaire ; refus 400 au message exact, la veille de la borne refusée, la borne et la date « de date à date » admises', async () => {
      for (const [preavis, demande, borne, veilleBorne, deDateADate] of [
        [1, '10-03-2025', '09-04-2025', '08-04-2025', '10-04-2025'],
        [2, '15-01-2025', '14-03-2025', '13-03-2025', '15-03-2025'],
        [1, '31-01-2025', '27-02-2025', '26-02-2025', '28-02-2025'],
        [1, '31-01-2024', '28-02-2024', '27-02-2024', '29-02-2024'],
        [2, '31-12-2024', '27-02-2025', '26-02-2025', '28-02-2025'],
        [2, '01-01-2025', '28-02-2025', '27-02-2025', '01-03-2025'],
      ]) {
        const extra = { preavisMois: preavis, dateDebut: '01-01-2024', lignes: [b.ligne({ dateDebut: '01-01-2024' })] };
        const c = await contrat(extra);
        await b.refuse(() => resilier(c.id, corpsResiliation({ dateDemande: demande, dateEffet: veilleBorne })), 400, REFUS.effetAvantPreavis(borne, preavis), `préavis ${preavis}, réception ${demande}, effet ${veilleBorne}`);
        await b.refuse(() => resilier(c.id, corpsResiliation({ dateDemande: demande, dateEffet: demande })), 400, REFUS.effetAvantPreavis(borne, preavis), `préavis ${preavis}, effet le jour de la réception`);
        await resilie(c.id, { dateDemande: demande, dateEffet: borne });
        assert.equal(fr((await enBase(c.id)).effet), borne, `préavis ${preavis}, réception ${demande} : borne admise`);
        const tard = await contrat(extra);
        await resilie(tard.id, { dateDemande: demande, dateEffet: deDateADate });
        assert.equal(fr((await enBase(tard.id)).effet), deDateADate, `préavis ${preavis}, réception ${demande} : effet plus tardif (borne « de date à date ») admis`);
      }
      const sansPreavis = await contrat({ preavisMois: 0 });
      await b.refuse(() => resilier(sansPreavis.id, corpsResiliation({ dateEffet: '09-02-2025' })), 400, REFUS.effetAvantDemande('10-02-2025'), 'préavis 0, effet la veille de la réception');
      await resilie(sansPreavis.id, { dateEffet: '10-02-2025' });
      for (const nature of ['FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT']) {
        const c = await contrat({ preavisMois: 2 });
        await b.refuse(() => resilier(c.id, corpsResiliation({ nature, dateEffet: '09-02-2025' })), 400, REFUS.effetAvantDemande('10-02-2025'), `${nature}, effet la veille de la réception`);
        await resilie(c.id, { nature, dateEffet: '10-02-2025' });
      }
      // Contrat d'avant K-3a-1 : préavis vide en base (aucune facture : l'écriture directe est admise).
      const ancien = await contrat();
      await b.sql.query('UPDATE "ContratRecurrent" SET "preavisMois" = NULL WHERE "id" = $1', [ancien.id]);
      await b.refuse(() => resilier(ancien.id), 409, REFUS.preavisNonRenseigne, 'préavis non renseigné, résiliation ordinaire');
      await b.refuse(() => resilier(ancien.id, corpsResiliation({ dateEffet: 'invalide' })), 400, REFUS.dateEffet, 'préavis non renseigné, saisie invalide : 400 d’abord');
      await resilie(ancien.id, { nature: 'FAUTE_PRESTATAIRE', dateEffet: '10-02-2025' });
      assert.equal((await enBase(ancien.id)).nature, 'FAUTE_PRESTATAIRE', 'motif légal admis sans préavis renseigné');
    });

    // Montant (lot K-3 « préavis veille », cadrage, périmètre 2 : la fin de facturation suit la date d'effet saisie, donc un jour
    // plus tôt quand la résiliation est notée au plus tôt). Abonnement mensuel à échoir du 01-01-2025, 100,00 € HT par mois,
    // préavis de 1 mois, TVA 20 % ; prorata existant (F mois par mois, Q4 A ; arrondi une seule fois), recalculé par le témoin
    // exact. Chaque attendu écarte :
    //  - réception le 31-01-2025, effet au plus tôt le 27-02-2025 : février du 01 au 27, 100 × 27/28 = 96,428… → 96,43 € HT, TVA
    //    19,29 €, TTC 115,72 €. Écarte « de date à date » (effet le 28-02 : février entier, 100,00 €, TVA 20,00 €) ; la fin de
    //    mois sans ramener le jour (effet le 02-03 : février entier et 2/31 de mars, 6,45 €) ; la date d'effet exclue (26-02 :
    //    92,86 €) ; une troncature (96,42 €) ;
    //  - E2 transposé, réception le 10-03-2025, effet au plus tôt le 09-04-2025 : avril du 01 au 09, 100 × 9/30 = 30,00 € HT, TVA
    //    6,00 €, TTC 36,00 €. Écarte « de date à date » (10-04 : 33,33 €) ; la date d'effet exclue (08-04 : 26,67 €).
    test('montant : résiliation ordinaire notée au plus tôt (la veille du même jour) — dernière période raccourcie au centime (réception le 31-01-2025, effet le 27-02-2025 : 96,43 € HT, TVA 19,29 €, TTC 115,72 € ; E2, réception le 10-03-2025, effet le 09-04-2025 : 30,00 € HT, TVA 6,00 €, TTC 36,00 €) ; échéancier, aperçu et facture bornés, période suivante introuvable', async () => {
      const fevrier = exact.abonnement({ prix: '100', debut: '2025-02-01', fin: '2025-02-27' });
      assert.deepEqual([fevrier.ht, exact.tva(fevrier.ht, '20')], [9643n, 1929n], 'témoin : 96,43 € HT, TVA 19,29 €');
      assert.equal(exact.abonnement({ prix: '100', debut: '2025-02-01', fin: '2025-02-28' }).ht, 10000n, 'témoin : « de date à date » donnerait 100,00 €');
      assert.equal(exact.abonnement({ prix: '100', debut: '2025-03-01', fin: '2025-03-02' }).ht, 645n, 'témoin : la fin de mois sans ramener le jour ajouterait 6,45 €');
      assert.equal(exact.abonnement({ prix: '100', debut: '2025-02-01', fin: '2025-02-26' }).ht, 9286n, 'témoin : la date d’effet exclue donnerait 92,86 €');
      assert.equal(exact.abonnement({ prix: '100', debut: '2025-02-01', fin: '2025-02-27' }, exact.tronque).ht, 9642n, 'témoin : la troncature donnerait 96,42 €');
      const avril = exact.abonnement({ prix: '100', debut: '2025-04-01', fin: '2025-04-09' });
      assert.deepEqual([avril.ht, exact.tva(avril.ht, '20')], [3000n, 600n], 'témoin : 30,00 € HT, TVA 6,00 €');
      assert.equal(exact.abonnement({ prix: '100', debut: '2025-04-01', fin: '2025-04-10' }).ht, 3333n, 'témoin : « de date à date » donnerait 33,33 €');
      assert.equal(exact.abonnement({ prix: '100', debut: '2025-04-01', fin: '2025-04-08' }).ht, 2667n, 'témoin : la date d’effet exclue donnerait 26,67 €');
      for (const [quoi, demande, effet, periodes, [debut, ht, tva, ttc], suivante] of [
        ['31-01-2025', '31-01-2025', '27-02-2025', [['2025-01-01', '2025-01-31', 100], ['2025-02-01', '2025-02-27', 96.43]], ['2025-02-01', 96.43, 19.29, 115.72], '2025-02-28'],
        ['E2', '10-03-2025', '09-04-2025', [['2025-01-01', '2025-01-31', 100], ['2025-02-01', '2025-02-28', 100], ['2025-03-01', '2025-03-31', 100], ['2025-04-01', '2025-04-09', 30]], ['2025-04-01', 30, 6, 36], '2025-04-10'],
      ]) {
        const c = await contrat({ lignes: [b.ligne({ designation: `TEST Ligne au plus tôt K-3 ${b.suffixe()}` })] });
        await b.refuse(() => resilier(c.id, corpsResiliation({ dateDemande: demande, dateEffet: fr(plusJours(effet.split('-').reverse().join('-'), -1)) })), 400, REFUS.effetAvantPreavis(effet, 1), `${quoi} : la veille de la borne refusée`);
        await resilie(c.id, { dateDemande: demande, dateEffet: effet });
        const e = await b.echeancier(c.id);
        const fin = periodes.at(-1)[1];
        assert.deepEqual([e.finFacturation, e.finResiliation, e.calculeJusquAu, e.sansFinConnue], [fin, fin, fin, false], `${quoi} : bornes de l’échéancier`);
        assert.deepEqual(e.periodes.map((p) => [p.debut, p.fin, p.totalHt]), periodes, `${quoi} : périodes, la dernière raccourcie au centime`);
        const apercu = await b.ok(b.apercu(c.id, debut));
        assert.deepEqual([apercu.periode.debut, apercu.periode.fin, apercu.totalHt, apercu.totalTva, apercu.totalTtc], [debut, fin, ht, tva, ttc], `${quoi} : aperçu`);
        const facture = await b.facturer(c.id, debut);
        assert.deepEqual(choisir(await b.facture(facture.id), ['totalHt', 'totalTva', 'totalTtc', 'periodeDebut', 'periodeFin']),
          { totalHt: ht.toFixed(2), totalTva: tva.toFixed(2), totalTtc: ttc.toFixed(2), periodeDebut: debut, periodeFin: fin }, `${quoi} : facture en base`);
        await b.refuse(() => b.apercu(c.id, suivante), 404, REFUS.echeanceIntrouvable, `${quoi} : période suivante introuvable`);
      }
    });

    // Écarte : une date d'effet avant la veille du début admise (CHECK en base : 500 au lieu de 400) ; la veille du début refusée
    // (une résiliation avant le premier jour, qui ne facture rien, doit pouvoir se noter) ; une date d'effet après la fin d'un
    // engagement sans reconduction admise ; la fin d'engagement elle-même refusée (comparaison d'une date avec heure au jour) ;
    // une borne appliquée à un contrat à reconduction tacite.
    test('bornes de la date d’effet : au plus tôt la veille du début (30-05-2025 refusé, 31-05-2025 admis, aucune période facturée) ; sans reconduction tacite, au plus tard la fin de l’engagement (31-12-2025 admis, 01-01-2026 refusé) ; avec reconduction tacite, pas de borne', async () => {
      const futur = await contrat({ preavisMois: 0, dateDebut: '01-06-2025', lignes: [b.ligne({ dateDebut: '01-06-2025' })] });
      await b.refuse(() => resilier(futur.id, corpsResiliation({ dateEffet: '30-05-2025' })), 400, REFUS.effetAvantDebut('31-05-2025'), 'effet avant la veille du début');
      await resilie(futur.id, { dateEffet: '31-05-2025' });
      const e = await b.echeancier(futur.id);
      assert.deepEqual([e.finFacturation, e.finResiliation, e.periodes.length, e.calculeJusquAu, e.sansFinConnue], ['2025-05-31', '2025-05-31', 0, null, false], 'aucune période facturée');
      const engage = await contrat({ dureeEngagementMois: 12, reconductionTacite: false });
      await b.refuse(() => resilier(engage.id, corpsResiliation({ dateEffet: '01-01-2026' })), 400, REFUS.effetApresEngagement('31-12-2025'), 'effet après la fin d’engagement');
      await resilie(engage.id, { dateEffet: '31-12-2025' });
      const ee = await b.echeancier(engage.id);
      assert.deepEqual([ee.finEngagement, ee.finFacturation, ee.finResiliation], ['2025-12-31', '2025-12-31', '2025-12-31'], 'effet à la fin de l’engagement');
      const tacite = await contrat({ dureeEngagementMois: 12, reconductionTacite: true });
      await resilie(tacite.id, { dateEffet: '01-01-2026' });
      const et = await b.echeancier(tacite.id);
      assert.deepEqual([et.finEngagement, et.finFacturation, et.finResiliation, et.calculeJusquAu], ['2025-12-31', '2026-01-01', '2026-01-01', '2026-01-01'], 'reconduction tacite : effet après l’engagement');
    });

    // « Non, Iris avertit seulement » (contrat de maintenance actif ou suspendu, B5) ; R212-2, 4° (avertissement seul, choix par
    // défaut, à confirmer) ; périodes déjà facturées au-delà (B2). Ordre : maintenance, périodes, R212-2. Écarte : un contrat de
    // maintenance résilié ou refusant la notation ; un avertissement pour un contrat de maintenance terminé ; l'avertissement
    // R212-2 sans préavis nul, pour une entreprise au régime « Non » ou à l'initiative du client ; une période facturée qui finit à
    // la date d'effet comptée au-delà ; un compte de périodes qui compterait les factures ou les lignes.
    test('avertissements de la notation : contrat de maintenance actif ou suspendu (rien pour un terminé, qui reste actif ou suspendu en base) ; R212-2 pour la société, un consommateur (régime oui, particulier) et un préavis nul ; une période au-delà ; les trois ensemble, dans l’ordre', async () => {
      for (const statut of ['ACTIF', 'SUSPENDU', 'TERMINE']) {
        const c = await contrat();
        const maintenance = await maintenanceRattachee(c, statut);
        const res = await resilie(c.id);
        assert.deepEqual(res.avertissements, statut === 'TERMINE' ? [] : [TEXTES.avertissementMaintenance(maintenance.titre)], `contrat de maintenance ${statut}`);
        const { rows: [lu] } = await b.sql.query('SELECT "statut" FROM "ContratMaintenance" WHERE "id" = $1', [maintenance.id]);
        assert.equal(lu.statut, statut, `contrat de maintenance ${statut} : non résilié`);
      }
      const particulier = await nouveauClient('PARTICULIER', 'particulier');
      for (const [quoi, extraContrat, initiative, attendu] of [
        ['société, régime oui, préavis 0', { regimeConsommateur: true, preavisMois: 0 }, 'SOCIETE', [TEXTES.avertissementR2122]],
        ['société, particulier, préavis 0', { client: particulier, preavisMois: 0 }, 'SOCIETE', [TEXTES.avertissementR2122]],
        ['société, régime oui, préavis 1', { regimeConsommateur: true, preavisMois: 1 }, 'SOCIETE', []],
        ['société, régime non, préavis 0', { regimeConsommateur: false, preavisMois: 0 }, 'SOCIETE', []],
        ['client, régime oui, préavis 0', { regimeConsommateur: true, preavisMois: 0 }, 'CLIENT', []],
      ]) {
        const c = await contrat(extraContrat);
        assert.deepEqual((await resilie(c.id, { initiative, dateEffet: '10-03-2025' })).avertissements, attendu, quoi);
      }
      // Les trois ensemble : février facturé (fin le 28-02, avant l'effet), mars facturé (au-delà du 17-03) ; maintenance active.
      const tout = await contrat({ regimeConsommateur: true, preavisMois: 0 });
      const maintenance = await maintenanceRattachee(tout);
      await b.facturer(tout.id, '2025-02-01');
      await b.facturer(tout.id, '2025-03-01');
      const res = await resilie(tout.id, { initiative: 'SOCIETE' });
      assert.deepEqual(res.avertissements, [TEXTES.avertissementMaintenance(maintenance.titre), TEXTES.avertissementUnePeriode('17-03-2025'), TEXTES.avertissementR2122]);
      // Une période qui finit le jour même de l'effet n'est pas au-delà.
      const aLaBorne = await contrat();
      await b.facturer(aLaBorne.id, '2025-02-01');
      assert.deepEqual((await resilie(aLaBorne.id, { dateEffet: '28-02-2025', dateDemande: '20-01-2025' })).avertissements, [], 'février facturé, effet le 28-02-2025');
    });

    // ==================================================================================================================
    // Borne de la facturation : échéancier, montants, aperçu, facture, facturation automatique.
    // ==================================================================================================================

    // « Oui, la date d'effet arrête tout » ; « Au jour près » ; prorata existant (« Une période incomplète […] est au prorata des
    // jours de cette période », F mois par mois, Q4 A ; arrondi une seule fois). Abonnement trimestriel à échoir remisable sans
    // remise (taux 0 ; un taux non nul ou un prix de période saisi : tests de la période remisée coupée, plus loin), 100,00 € HT par mois,
    // effet le 17-05-2025 : T2 du 01-04 au 17-05, F = 1 + 17/31 = 48/31 mois ; HT = base = 100 × 48/31 = 154,838… → 154,84 €.
    // Contrat de maintenance trimestriel échu au même prix : 154,84 €, facturé le 17-05-2025. Chaque attendu écarte :
    //  - la période non bornée : 300,00 €, et des périodes après l'effet ;
    //  - la date d'effet exclue (dernier jour le 16-05) : F = 47/31, 151,61 € ;
    //  - un prorata sur les jours de la période (47 j sur 91) : 154,95 € ;
    //  - une borne à la fin du mois de l'effet (31-05) : 200,00 € ;
    //  - une troncature au lieu de l'arrondi : 154,83 € ;
    //  - pour le contrat échu, une facturation prévue à la fin du trimestre (30-06) au lieu du dernier jour facturé ;
    //  - TVA de l'aperçu calculée sur la période entière (60,00 €) : 30,97 € attendus, TTC 185,81 €.
    test('échéancier borné au jour près : dernière période raccourcie à la date d’effet incluse, au prorata (abonnement trimestriel à taux de remise nul : 154,84 € ; maintenance trimestrielle échue : 154,84 € facturés le 17-05-2025) ; finFacturation et finResiliation ; aperçu et facture de la période raccourcie ; période après l’effet introuvable ; facturation automatique bornée', async () => {
      const abonnement = await contrat({ periodiciteFacturationMois: 3, tauxRemise: '0', lignes: [b.ligne({ designation: 'TEST Abonnement trimestriel K-3a-2a' })] });
      const maintenance = await contrat({ type: 'MAINTENANCE', periodiciteFacturationMois: 3, terme: 'ECHU', lignes: [b.ligne({ designation: 'TEST Maintenance trimestrielle K-3a-2a' })] });
      const avant = await b.echeancier(abonnement.id);
      assert.deepEqual([avant.finFacturation, avant.finResiliation, avant.sansFinConnue, avant.periodes[1].totalHt], [null, null, true, 300], 'avant la résiliation : T2 entier, sans fin connue');
      for (const c of [abonnement, maintenance]) await resilie(c.id, { dateDemande: '10-03-2025', dateEffet: '17-05-2025' });
      // Témoin exact, hors du code de l'application.
      const t2 = exact.abonnement({ prix: '100', taux: '0', debut: '2025-04-01', fin: '2025-05-17' });
      assert.deepEqual([t2.ht, t2.base], [15484n, 15484n], 'témoin : 154,84 €');
      assert.equal(exact.abonnement({ prix: '100', debut: '2025-04-01', fin: '2025-05-17' }, exact.tronque).base, 15483n, 'témoin : la troncature donnerait 154,83 €');
      assert.equal(exact.abonnement({ prix: '100', debut: '2025-04-01', fin: '2025-05-16' }).ht, 15161n, 'témoin : la date d’effet exclue donnerait 151,61 €');
      const ligneDe = (e) => e.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue, p.totalHt, p.lignes.map((l) => [l.debut, l.fin, l.montantHt, l.montantBaseHt, l.remiseHt])]);
      const ea = await b.echeancier(abonnement.id);
      assert.deepEqual([ea.finEngagement, ea.finFacturation, ea.finResiliation, ea.calculeJusquAu, ea.sansFinConnue, ea.ecartConcordance, ea.periodesFactureesAuDelaResiliation],
        [null, '2025-05-17', '2025-05-17', '2025-05-17', false, null, []], 'abonnement : bornes de l’échéancier');
      assert.deepEqual(ligneDe(ea), [
        ['2025-01-01', '2025-03-31', '2025-01-01', 300, [['2025-01-01', '2025-03-31', 300, 300, 0]]],
        ['2025-04-01', '2025-05-17', '2025-04-01', 154.84, [['2025-04-01', '2025-05-17', 154.84, 154.84, 0]]],
      ], 'abonnement : périodes');
      const em = await b.echeancier(maintenance.id);
      assert.deepEqual([em.finFacturation, em.finResiliation, em.calculeJusquAu], ['2025-05-17', '2025-05-17', '2025-05-17'], 'maintenance : bornes');
      assert.deepEqual(ligneDe(em), [
        ['2025-01-01', '2025-03-31', '2025-03-31', 300, [['2025-01-01', '2025-03-31', 300, 300, 0]]],
        ['2025-04-01', '2025-05-17', '2025-05-17', 154.84, [['2025-04-01', '2025-05-17', 154.84, 154.84, 0]]],
      ], 'maintenance : périodes, la dernière facturée le jour de l’effet');
      // Facturation automatique (K-2) : mêmes périodes sans facture, bornées.
      const automatique = await b.ok(b.appeler('get', '/contrats-recurrents/facturation-automatique'));
      const sansFacture = (id) => automatique.periodesSansFacture.filter((p) => p.contrat.id === id).map((p) => [p.periodeDebut, p.periodeFin, p.totalHt]);
      assert.deepEqual(sansFacture(abonnement.id), [['2025-01-01', '2025-03-31', 300], ['2025-04-01', '2025-05-17', 154.84]], 'facturation automatique : abonnement');
      assert.deepEqual(sansFacture(maintenance.id), [['2025-01-01', '2025-03-31', 300], ['2025-04-01', '2025-05-17', 154.84]], 'facturation automatique : maintenance');
      // Aperçu et facture de la période raccourcie (TVA à 20 % sur 154,84 € : 30,968 → 30,97 €).
      const apercu = await b.ok(b.apercu(abonnement.id, '2025-04-01'));
      assert.deepEqual([apercu.periode.debut, apercu.periode.fin, apercu.totalHt, apercu.totalTva, apercu.totalTtc], ['2025-04-01', '2025-05-17', 154.84, 30.97, 185.81], 'aperçu');
      assert.equal(exact.tva(15484n, '20'), 3097n, 'témoin : TVA 30,97 €');
      const facture = await b.facturer(abonnement.id, '2025-04-01');
      const [echeance] = await b.echeancesDeFacture(facture.id);
      assert.deepEqual([echeance.periodeDebut, echeance.debut, echeance.fin, echeance.montantHt, echeance.montantBaseHt, echeance.remiseHt],
        ['2025-04-01', '2025-04-01', '2025-05-17', '154.84', '154.84', '0.00'], 'échéance figée');
      const enBaseFacture = await b.facture(facture.id);
      assert.deepEqual([enBaseFacture.totalHt, enBaseFacture.totalTva, enBaseFacture.totalTtc, enBaseFacture.periodeDebut, enBaseFacture.periodeFin],
        ['154.84', '30.97', '185.81', '2025-04-01', '2025-05-17'], 'facture en base');
      assert.equal(centimes(apercu.totalHt), t2.ht, 'aperçu égal au témoin');
      await b.emise(facture.id);
      assert.equal((await b.facture(facture.id)).statut, 'EMISE', 'la facture de la période raccourcie s’émet');
      for (const debut of ['2025-05-18', '2025-07-01']) await b.refuse(() => b.creer(abonnement.id, debut, { totalHtAttendu: 300 }), 404, REFUS.echeanceIntrouvable, `période du ${debut}`);
    });

    // ==================================================================================================================
    // Période remisée coupée par une résiliation ordinaire : admise, facturée au prorata, remise au même taux (lot K-3 « remise
    // au prorata » ; réponse de Nelson du 23-12-2026 à 06:48:25 UTC, « Remise au prorata, même taux »).
    // ==================================================================================================================

    // Cadrage du lot, périmètre 1 et 2 : le refus provisoire 409 d'une résiliation ordinaire qui coupe une période d'un abonnement
    // payé d'avance avec remise (R10 de #1000) est retiré ; la période coupée se facture par le calcul existant (prix exact de la
    // période entière × F / P, F mois par mois, Q4 A ; remise au même taux, ou prix de période saisi au même rapport, Q7 A et Q9 A ;
    // arrondi une seule fois). Un cas par compte admis, chacun avec une autre forme de la règle (périodicité, initiative, taux ou
    // prix saisi, date au plus tôt, engagement) ; montants au centime recalculés par le témoin exact (aides/facture-echeance.mjs) :
    //  - SA, annuel à 58,71 € HT par mois, remise de 5 %, client, effet le 19-06-2025 : 2025 du 01-01 au 19-06, F = 5 + 19/30 ;
    //    HT 58,71 × 0,95 × 169/30 = 314,196… → 314,20 €, base 330,73 €, remise 16,53 €, TVA 62,84 €, TTC 377,04 € ;
    //  - AD, trimestriel, 2 × 87,37 € HT par mois, remise de 4 %, contrat du 10-02-2025, société, réception le 20-02-2025, effet au
    //    plus tôt le 19-03-2025 (préavis de 1 mois, la veille du même jour ; la veille de cette borne refusée, 400) : première
    //    période du 10-02 au 19-03, coupée aux deux bouts, F = 19/28 + 19/31 ; HT 216,65 €, base 225,67 €, remise 9,02 €, TVA
    //    43,33 €, TTC 259,98 € ;
    //  - AD-COM, semestriel à 99,99 € HT par mois, remise de 6 %, client, effet le 18-09-2025 : premier semestre entier 563,94 €,
    //    second du 01-07 au 18-09, F = 2 + 18/30 ; HT 244,38 €, base 259,97 €, remise 15,59 €, TVA 48,88 €, TTC 293,26 € ;
    //  - DIR, annuel, 2 × 58,71 € HT par mois au prix de période saisi de 650,00 € l'unité (le taux de 5 % du contrat ne s'y
    //    applique pas), société, effet le 19-06-2025 : HT 2 × 650 × 169/30 / 12 = 610,277… → 610,28 €, base 661,47 €, remise
    //    51,19 €, TVA 122,06 €, TTC 732,34 € ;
    //  - AT, trimestriel sans taux, 2 × 99,99 € HT par mois au prix de période saisi de 285,71 €, client, effet le 17-05-2025 : T1
    //    entier 571,42 €, T2 du 01-04 au 17-05, F = 1 + 17/31 ; HT 2 × 285,71 × 48/31 / 3 = 294,926… → 294,93 €, base 309,65 €,
    //    remise 14,72 €, TVA 58,99 €, TTC 353,92 € ;
    //  - AT2, annuel à 49,99 € HT par mois, remise de 10 %, engagement de 14 mois sans reconduction (fin le 28-02-2026), société,
    //    réception le 10-01-2026, effet le 27-02-2026 : 2025 entière 539,89 €, 2026 du 01-01 au 27-02, F = 1 + 27/28 ; HT 88,38 €,
    //    base 98,19 €, remise 9,81 €, TVA 17,68 €, TTC 106,06 €.
    // Chaque attendu écarte : le refus 409 d'avant ce lot ; « Sans remise sur la période coupée » (option non retenue : la base,
    // 330,73 € ; 225,67 € ; 259,97 € ; 661,47 € ; 309,65 € ; 98,19 €) ; un prorata aux jours de la période coupée par l'effet
    // (311,73 € ; 212,48 € ; 245,19 € ; 605,48 € ; 295,13 € ; 85,79 €) ; une troncature (314,19 € ; 216,64 € ; 244,37 € ;
    // 610,27 € ; 294,92 € ; 88,37 €) ; la date d'effet exclue (312,34 € ; 211,23 € ; 241,24 € ; 606,67 € ; 288,78 € ; 86,77 €) ;
    // pour AD, « de date à date » (effet le 20-03 : 222,06 €), la fin de la première période que proposait le refus (31-03 :
    // 281,58 €) et la quantité oubliée (108,32 €) ; pour DIR, le taux du contrat appliqué au lieu du prix saisi (628,39 €), la
    // quantité oubliée (305,14 €) et la remise affichée de la fiche (7,74 %) appliquée à la base (610,27 €) ; pour AT, cette
    // remise affichée (4,75 % : 294,94 €) ; pour AT2, la fin d'engagement retenue au lieu de l'effet (89,98 €) ; une autre
    // écriture que le contrat et le journal, un journal absent, des avertissements inventés ; un aperçu, un brouillon ou une
    // facture émise à un autre montant, ou une échéance figée changée à l'émission.
    test('période remisée coupée par une résiliation ordinaire : admise (200) à chaque compte admis, à l’initiative du client ou de la société (annuel, trimestriel au plus tôt, semestriel, taux ou prix de période saisi, avant la fin d’un engagement) ; échéancier, aperçu, facture en brouillon puis émise de la période coupée au prorata, remise au même taux, au centime (314,20 € ; 216,65 € ; 244,38 € ; 610,28 € ; 294,93 € ; 88,38 €)', async () => {
      const CAS = {
        SA: {
          contrat: { periodiciteFacturationMois: 12, tauxRemise: '5' }, ligne: { prixUnitaireHt: '58.71' }, corps: { dateEffet: '19-06-2025' },
          temoin: { prix: '58.71', taux: '5' }, P: 12, bloc: ['2025-01-01', '2025-12-31'],
          periodes: [['2025-01-01', '2025-06-19', 314.2]], attendu: [31420n, 33073n, 6284n, 37704n],
        },
        AD: {
          contrat: { periodiciteFacturationMois: 3, tauxRemise: '4', dateDebut: '10-02-2025' }, ligne: { quantite: '2', prixUnitaireHt: '87.37', dateDebut: '10-02-2025' },
          corps: { initiative: 'SOCIETE', dateDemande: '20-02-2025', dateEffet: '19-03-2025' }, veille: ['18-03-2025', REFUS.effetAvantPreavis('19-03-2025', 1)],
          temoin: { quantite: '2', prix: '87.37', taux: '4' }, P: 3, bloc: ['2025-01-01', '2025-03-31'],
          periodes: [['2025-02-10', '2025-03-19', 216.65]], attendu: [21665n, 22567n, 4333n, 25998n],
          lectures: [
            ['de date à date (effet le 20-03)', exact.abonnement({ quantite: '2', prix: '87.37', taux: '4', debut: '2025-02-10', fin: '2025-03-20' }).ht, 22206n],
            ['fin de la première période (31-03)', exact.abonnement({ quantite: '2', prix: '87.37', taux: '4', debut: '2025-02-10', fin: '2025-03-31' }).ht, 28158n],
            ['quantité oubliée', exact.abonnement({ prix: '87.37', taux: '4', debut: '2025-02-10', fin: '2025-03-19' }).ht, 10832n],
          ],
        },
        'AD-COM': {
          contrat: { periodiciteFacturationMois: 6, tauxRemise: '6' }, ligne: { prixUnitaireHt: '99.99' }, corps: { dateEffet: '18-09-2025' },
          temoin: { prix: '99.99', taux: '6' }, P: 6, bloc: ['2025-07-01', '2025-12-31'],
          periodes: [['2025-01-01', '2025-06-30', 563.94], ['2025-07-01', '2025-09-18', 244.38]], attendu: [24438n, 25997n, 4888n, 29326n],
        },
        DIR: {
          contrat: { periodiciteFacturationMois: 12, tauxRemise: '5' }, ligne: { quantite: '2', prixUnitaireHt: '58.71', prixPeriodeHt: '650' },
          corps: { initiative: 'SOCIETE', dateEffet: '19-06-2025' },
          temoin: { quantite: '2', prix: '58.71', prixPeriode: '650' }, P: 12, bloc: ['2025-01-01', '2025-12-31'],
          periodes: [['2025-01-01', '2025-06-19', 610.28]], attendu: [61028n, 66147n, 12206n, 73234n],
          lectures: [
            ['taux du contrat au lieu du prix saisi', exact.abonnement({ quantite: '2', prix: '58.71', taux: '5', debut: '2025-01-01', fin: '2025-06-19' }).ht, 62839n],
            ['quantité oubliée', exact.prixSaisi({ prix: '58.71', prixPeriode: '650', periodicite: 12, debut: '2025-01-01', fin: '2025-06-19' }).ht, 30514n],
            ['remise affichée appliquée à la base', LECTURES.remiseAffichee({ quantite: '2', prix: '58.71', prixPeriode: '650', periodicite: 12, debut: '2025-01-01', fin: '2025-06-19' }), 61027n],
          ],
        },
        AT: {
          contrat: { periodiciteFacturationMois: 3, tauxRemise: null }, ligne: { quantite: '2', prixUnitaireHt: '99.99', prixPeriodeHt: '285.71' }, corps: { dateEffet: '17-05-2025' },
          temoin: { quantite: '2', prix: '99.99', prixPeriode: '285.71' }, P: 3, bloc: ['2025-04-01', '2025-06-30'],
          periodes: [['2025-01-01', '2025-03-31', 571.42], ['2025-04-01', '2025-05-17', 294.93]], attendu: [29493n, 30965n, 5899n, 35392n],
          lectures: [
            ['remise affichée appliquée à la base', LECTURES.remiseAffichee({ quantite: '2', prix: '99.99', prixPeriode: '285.71', periodicite: 3, debut: '2025-04-01', fin: '2025-05-17' }), 29494n],
          ],
        },
        AT2: {
          contrat: { periodiciteFacturationMois: 12, tauxRemise: '10', dureeEngagementMois: 14, reconductionTacite: false }, ligne: { prixUnitaireHt: '49.99' },
          corps: { initiative: 'SOCIETE', dateDemande: '10-01-2026', dateEffet: '27-02-2026' },
          temoin: { prix: '49.99', taux: '10' }, P: 12, bloc: ['2026-01-01', '2026-12-31'],
          periodes: [['2025-01-01', '2025-12-31', 539.89], ['2026-01-01', '2026-02-27', 88.38]], attendu: [8838n, 9819n, 1768n, 10606n],
          lectures: [['fin d’engagement au lieu de l’effet', exact.abonnement({ prix: '49.99', taux: '10', debut: '2026-01-01', fin: '2026-02-28' }).ht, 8998n]],
        },
      };
      for (const code of ADMIS) {
        const cas = CAS[code];
        const [debut, fin] = cas.periodes.at(-1);
        // Témoin exact et lectures écartées, hors du code de l'application.
        const saisi = cas.temoin.prixPeriode !== undefined;
        const calcul = (d, f, arrondir) => (saisi ? exact.prixSaisi({ ...cas.temoin, periodicite: cas.P, debut: d, fin: f }, arrondir) : exact.abonnement({ ...cas.temoin, debut: d, fin: f }, arrondir));
        const temoin = calcul(debut, fin);
        const tva = exact.tva(temoin.ht, '20');
        assert.deepEqual([temoin.ht, temoin.base, tva, temoin.ht + tva], cas.attendu, `${code} : témoin (HT, base, TVA, TTC)`);
        for (const [lecture, montant, attendu] of [
          ['sans remise', temoin.base],
          ['jours de la période', LECTURES.joursPeriode({ ...cas.temoin, periodicite: cas.P, debut, fin, blocDebut: cas.bloc[0], blocFin: cas.bloc[1] })],
          ['troncature', calcul(debut, fin, exact.tronque).ht],
          ['date d’effet exclue', calcul(debut, veille(fin)).ht],
          ...(cas.lectures ?? []),
        ]) {
          assert.notEqual(montant, temoin.ht, `${code} : la lecture « ${lecture} » donnerait le même montant`);
          if (attendu !== undefined) assert.equal(montant, attendu, `${code} : lecture « ${lecture} »`);
        }
        const designation = `TEST Remise coupée ${code} ${b.suffixe()}`;
        const c = await contrat({ ...cas.contrat, lignes: [b.ligne({ designation, ...cas.ligne })] });
        const corps = corpsResiliation(cas.corps);
        if (cas.veille) await b.refuse(() => resilier(c.id, { ...corps, dateEffet: cas.veille[0] }, b.par(code)), 400, cas.veille[1], `${code} : la veille de la date au plus tôt`);
        // Résiliation admise par ce compte, dans la période remisée.
        const { res, tables, nouvelles } = await ecriture(() => resilier(c.id, corps, b.par(code)), 200, `${code} : résiliation ordinaire en cours de période remisée`);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : seuls le contrat et le journal sont écrits`);
        assert.deepEqual([res.body.avertissements, nouvelles.map((e) => [e.action, e.auteurId, e.motif])], [[], [['RESILIATION', auteur(code).id, MOTIF]]], `${code} : aucun avertissement, une entrée RESILIATION`);
        assert.deepEqual(choisir(await enBase(c.id), ['initiative', 'nature', 'effet']), { initiative: corps.initiative, nature: 'ORDINAIRE', effet: iso(corps.dateEffet) }, `${code} : en base`);
        // Échéancier : la période coupée au centime.
        const e = await b.echeancier(c.id);
        assert.deepEqual([e.finFacturation, e.finResiliation, e.ecartConcordance, e.periodesFactureesAuDelaResiliation], [fin, fin, null, []], `${code} : bornes de l’échéancier`);
        assert.deepEqual(e.periodes.map((p) => [p.debut, p.fin, p.totalHt]), cas.periodes, `${code} : périodes`);
        assert.deepEqual(e.periodes.at(-1).lignes.map((l) => [l.designation, l.debut, l.fin, centimes(l.montantHt), centimes(l.montantBaseHt), centimes(l.remiseHt)]),
          [[designation, debut, fin, temoin.ht, temoin.base, temoin.base - temoin.ht]], `${code} : ligne de la période coupée (net, base, remise)`);
        // Aperçu, puis facture en brouillon et émise : mêmes montants, figés à la création.
        const apercu = await b.sansEcriture(() => b.apercu(c.id, debut), 200, `${code} : aperçu`);
        assert.deepEqual([apercu.periode.debut, apercu.periode.fin, centimes(apercu.totalHt), centimes(apercu.totalTva), centimes(apercu.totalTtc)],
          [debut, fin, temoin.ht, tva, temoin.ht + tva], `${code} : aperçu`);
        const facture = await b.facturer(c.id, debut);
        const attendu = { statut: 'BROUILLON', totalHt: enTexte(temoin.ht), totalTva: enTexte(tva), totalTtc: enTexte(temoin.ht + tva), periodeDebut: debut, periodeFin: fin };
        assert.deepEqual(choisir(await b.facture(facture.id), Object.keys(attendu)), attendu, `${code} : brouillon`);
        const figee = (await b.echeancesDeFacture(facture.id)).map((x) => [x.debut, x.fin, x.montantBaseHt, x.remiseHt, x.montantHt]);
        assert.deepEqual(figee, [[debut, fin, enTexte(temoin.base), enTexte(temoin.base - temoin.ht), enTexte(temoin.ht)]], `${code} : échéance figée`);
        await b.emise(facture.id);
        assert.deepEqual(choisir(await b.facture(facture.id), Object.keys(attendu)), { ...attendu, statut: 'EMISE' }, `${code} : émise, montants inchangés`);
        assert.deepEqual((await b.echeancesDeFacture(facture.id)).map((x) => [x.debut, x.fin, x.montantBaseHt, x.remiseHt, x.montantHt]), figee, `${code} : échéance inchangée à l’émission`);
      }
    });

    // Critère observable 1 du cadrage, de bout en bout, et copie figée du taux : le réglage de la société « remise annuelle »
    // (Parametres.tauxRemiseAnnuelle) à 5 % préremplit le taux du contrat créé sans la clé `tauxRemise` (remise.ts,
    // tauxRemiseSociete) ; il passe à 12 % après la résiliation : la période coupée garde le taux du contrat. Abonnement annuel à
    // échoir du 01-01-2025, 58,71 € HT par mois, résiliation ordinaire du client, effet le 19-06-2025 : HT 314,20 €, base
    // 330,73 €, remise 16,53 €, TVA 62,84 €, TTC 377,04 € (calcul au test précédent). Chaque attendu écarte :
    //  - « Sans remise sur la période coupée » (330,73 €) ; un prorata aux jours de l'année (170/365 de 669,29 € : 311,73 €) ;
    //  - une troncature (314,19 €) ; la date d'effet exclue (312,34 €) ; l'année entière (669,29 €) ;
    //  - la remise arrondie à part (330,73 − 16,54 = 314,19 €) ; le net pris sur la base arrondie (330,73 × 0,95 → 314,19 €) ;
    //  - un arrondi par mois (5 × 55,77 + 35,32 = 314,17 €) ;
    //  - le taux relu dans le réglage changé après coup (12 % : 291,05 €) ;
    //  - pour l'aperçu et la facture : une sous-ligne sans la base, la remise et le net de la période coupée ; une période couverte
    //    qui ne s'arrêterait pas à la date d'effet ; un brouillon ou une facture émise à un autre montant ; une échéance figée
    //    changée à l'émission ; un écart de concordance après coup ; une période suivante facturable (20-06-2025, 2026) ;
    //  - pour l'état de la facturation automatique (K-2) : une période coupée absente ou à un autre montant.
    test('critère observable 1, de bout en bout : annuel remisé de 5 % (taux prérempli par le réglage de la société), résiliation ordinaire du client à effet le 19-06-2025 — échéancier, état de la facturation automatique, aperçu (sous-ligne base, remise, net), facture en brouillon puis émise et son PDF : 314,20 € HT, TVA 62,84 €, TTC 377,04 € ; le réglage passé à 12 % après coup ne change rien ; période suivante introuvable', async () => {
      const ligne = { prix: '58.71', taux: '5', debut: '2025-01-01', fin: '2025-06-19' };
      const t = exact.abonnement(ligne);
      assert.deepEqual([t.ht, t.base, exact.tva(t.ht, '20')], [31420n, 33073n, 6284n], 'témoin : 314,20 €, base 330,73 €, TVA 62,84 €');
      assert.deepEqual([
        LECTURES.joursPeriode({ ...ligne, periodicite: 12, blocDebut: '2025-01-01', blocFin: '2025-12-31' }), exact.abonnement(ligne, exact.tronque).ht,
        exact.abonnement({ ...ligne, fin: '2025-06-18' }).ht, exact.abonnement({ ...ligne, fin: '2025-12-31' }).ht, LECTURES.remiseAPart(ligne), LECTURES.netSurBase(ligne),
        LECTURES.parMois(exact.abonnement, ligne), exact.abonnement({ ...ligne, taux: '12' }).ht,
      ], [31173n, 31419n, 31234n, 66929n, 31419n, 31419n, 31417n, 29105n], 'témoin : lectures écartées');
      const sousLigne = aplatir(TEXTES_BANC.baseRemiseNet(exact.texte(t.base), exact.texte(t.base - t.ht), exact.texte(t.ht)));
      assert.equal(sousLigne, 'Prix de base 330,73 € HT · Remise pour paiement d’avance 16,53 € HT · Prix net 314,20 € HT');
      const reglageAvant = (await b.ok(b.appeler('get', '/parametres'))).tauxRemiseAnnuelle ?? null;
      await b.ok(b.appeler('put', '/parametres', { tauxRemiseAnnuelle: '5' }));
      try {
        const designation = `TEST Annuel remisé K-3 ${b.suffixe()}`;
        const c = await b.ok(b.appeler('post', '/contrats-recurrents', avecOptionsCycleDeVie({
          clientId: b.client.id, type: 'ABONNEMENT', libelle: `TEST Contrat remise coupée K-3 ${b.suffixe()}`, dateDebut: '01-01-2025',
          periodiciteFacturationMois: 12, terme: 'A_ECHOIR', dureeEngagementMois: null, lignes: [b.ligne({ designation, prixUnitaireHt: '58.71' })],
        })), 201);
        assert.equal(Number(c.tauxRemise), 5, 'taux prérempli par le réglage de la société');
        assert.deepEqual((await b.echeancier(c.id)).periodes[0].lignes.map((l) => [l.fin, l.montantHt, l.montantBaseHt, l.remiseHt]), [['2025-12-31', 669.29, 704.52, 35.23]], 'avant la résiliation : 2025 entière');
        const { res, tables } = await ecriture(() => resilier(c.id, corpsResiliation({ dateEffet: '19-06-2025' })), 200, 'résiliation ordinaire du client, effet le 19-06-2025');
        assert.deepEqual([tables, res.body.avertissements, res.body.resiliationNature, fr(res.body.resiliationEffetLe.slice(0, 10))], [['ContratRecurrent', 'JournalSaisieChantier'], [], 'ORDINAIRE', '19-06-2025']);
        // Le réglage change après coup : la remise reste celle du contrat.
        await b.ok(b.appeler('put', '/parametres', { tauxRemiseAnnuelle: '12' }));
        const e = await b.echeancier(c.id);
        assert.deepEqual([e.finFacturation, e.finResiliation, e.calculeJusquAu, e.sansFinConnue, e.ecartConcordance, e.periodesFactureesAuDelaResiliation],
          ['2025-06-19', '2025-06-19', '2025-06-19', false, null, []], 'bornes de l’échéancier');
        assert.deepEqual(e.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue, p.totalHt, p.statutFacturation, p.lignes.map((l) => [l.debut, l.fin, l.montantHt, l.montantBaseHt, l.remiseHt])]),
          [['2025-01-01', '2025-06-19', '2025-01-01', 314.2, 'A_FACTURER', [['2025-01-01', '2025-06-19', 314.2, 330.73, 16.53]]]], 'une seule période, coupée, remise au même taux');
        const etat = await b.ok(b.appeler('get', '/contrats-recurrents/facturation-automatique'));
        assert.deepEqual(etat.periodesSansFacture.filter((p) => p.contrat.id === c.id).map((p) => [p.periodeDebut, p.periodeFin, p.dateFacturationPrevue, p.totalHt, p.statutFacturation]),
          [['2025-01-01', '2025-06-19', '2025-01-01', 314.2, 'A_FACTURER']], 'état de la facturation automatique : la période coupée, au même montant');
        const apercu = await b.sansEcriture(() => b.apercu(c.id, '2025-01-01'), 200, 'aperçu');
        assert.deepEqual([apercu.periode.debut, apercu.periode.fin, apercu.totalHt, apercu.totalTva, apercu.totalTtc], ['2025-01-01', '2025-06-19', 314.2, 62.84, 377.04], 'aperçu : totaux');
        assert.deepEqual(apercu.lignes.map((x) => [x.designation, centimes(x.montantBaseHt), centimes(x.remiseHt), centimes(x.montantHt), aplatir(x.sousLigne)]),
          [[`${designation} du 01-01-2025 au 19-06-2025`, t.base, t.base - t.ht, t.ht, sousLigne]], 'aperçu : ligne et sous-ligne');
        // Facture en brouillon : montants figés ; puis émise : rien ne change.
        const facture = await b.facturer(c.id, '2025-01-01');
        const attendu = { statut: 'BROUILLON', numero: null, echeanceDebut: '2025-01-01', periodeDebut: '2025-01-01', periodeFin: '2025-06-19', totalHt: '314.20', totalTva: '62.84', totalTtc: '377.04' };
        assert.deepEqual(choisir(await b.facture(facture.id), Object.keys(attendu)), attendu, 'brouillon');
        assert.deepEqual((await b.lignesFacture(facture.id)).map((x) => [x.designation, x.totalHt, x.totalTtc]), [[`${designation} du 01-01-2025 au 19-06-2025`, '314.20', '377.04']], 'ligne du brouillon');
        const figee = await b.echeancesDeFacture(facture.id);
        assert.deepEqual(figee.map((x) => [x.periodeDebut, x.debut, x.fin, x.prixUnitaireHt, x.montantBaseHt, x.remiseHt, x.montantHt, x.annulee]),
          [['2025-01-01', '2025-01-01', '2025-06-19', '58.71', '330.73', '16.53', '314.20', false]], 'échéance figée');
        await b.emise(facture.id);
        const emise = await b.facture(facture.id);
        assert.ok(emise.numero, 'facture numérotée');
        assert.deepEqual(choisir(emise, Object.keys(attendu)), { ...attendu, statut: 'EMISE', numero: emise.numero }, 'émise : montants inchangés');
        assert.deepEqual(await b.echeancesDeFacture(facture.id), figee, 'échéance inchangée à l’émission');
        const pdf = await b.pdf(facture.id);
        for (const texte of [sousLigne, TEXTES_BANC.periodeCouverte('01-01-2025', '19-06-2025'), 'Total HT : 314,20 €', 'TVA 20 % sur 314,20 € : 62,84 €', 'Total TTC : 377,04 €']) {
          assert.ok(pdf.includes(aplatir(texte)), `PDF : « ${texte} » absent de ${pdf}`);
        }
        assert.equal((await b.echeancier(c.id)).ecartConcordance, null, 'après la facture : aucun écart de concordance');
        for (const debut of ['2025-06-20', '2026-01-01']) await b.refuse(() => b.apercu(c.id, debut), 404, REFUS.echeanceIntrouvable, `période du ${debut} introuvable`);
      } finally {
        await b.ok(b.appeler('put', '/parametres', { tauxRemiseAnnuelle: reglageAvant }));
      }
    });

    // « La lister jusqu'à son avoir » (réponse de Nelson du 22-12-2026) pour une résiliation ordinaire en cours de période remisée,
    // désormais admise (cadrage, périmètre 2 : la période déjà facturée au-delà de la date d'effet reste listée ; l'avoir partiel,
    // K-3a-2b, est hors du lot ; l'avoir total existe). Annuel à 87,37 € HT par mois, remise de 8 % : 2026 facturée et émise
    // 964,56 € HT (87,37 × 12 × 0,92 = 964,5648), TVA 192,91 €, TTC 1 157,47 € ; résiliation par la société reçue le 23-05-2026,
    // effet le 23-06-2026 (au plus tôt le 22-06) : 2026 coupée du 01-01 au 23-06, F = 5 + 23/30 = 173/30 ; HT 87,37 × 0,92 ×
    // 173/30 = 463,526… → 463,53 €, base 503,83 €, remise 40,30 €, TVA 92,71 €, TTC 556,24 € ; remboursement net 1 157,47 −
    // 556,24 = 601,23 € TTC. Écarte : un refus (409) ; la période facturée au-delà oubliée de la liste, comptée comme un écart de
    // concordance ou gardée après l'avoir ; une clôture ou une seconde facture admises avant l'avoir ; la refacturation « sans
    // remise » (503,83 €), aux jours de l'année (174/365 de 964,56 € : 459,82 €), tronquée (463,52 €), à la date d'effet exclue
    // (460,85 €) ou à l'année entière (964,56 €).
    test('période remisée déjà facturée au-delà de l’effet d’une résiliation ordinaire : listée (avertissement, sans écart de concordance), clôture et seconde facture refusées ; après l’avoir total, la période coupée se refacture au prorata, remise au même taux (463,53 € HT, TVA 92,71 €, TTC 556,24 € ; 601,23 € TTC remboursés), s’émet, puis le contrat se clôt', async () => {
      const ligne = { prix: '87.37', taux: '8', debut: '2026-01-01', fin: '2026-06-23' };
      const t = exact.abonnement(ligne);
      const annee = exact.abonnement({ ...ligne, fin: '2026-12-31' }).ht;
      assert.deepEqual([t.ht, t.base, exact.tva(t.ht, '20'), annee, exact.tva(annee, '20')], [46353n, 50383n, 9271n, 96456n, 19291n], 'témoin : 463,53 € (base 503,83 €, TVA 92,71 €) ; 2026 entière 964,56 € (TVA 192,91 €)');
      assert.deepEqual([LECTURES.joursPeriode({ ...ligne, periodicite: 12, blocDebut: '2026-01-01', blocFin: '2026-12-31' }), exact.abonnement(ligne, exact.tronque).ht, exact.abonnement({ ...ligne, fin: '2026-06-22' }).ht],
        [45982n, 46352n, 46085n], 'témoin : lectures écartées');
      const designation = `TEST Annuel facturé au-delà K-3 ${b.suffixe()}`;
      const c = await contrat({ periodiciteFacturationMois: 12, tauxRemise: '8', lignes: [b.ligne({ designation, prixUnitaireHt: '87.37' })] });
      const annuelle = await b.facturer(c.id, '2026-01-01');
      await b.emise(annuelle.id);
      const figee = await b.facture(annuelle.id);
      assert.deepEqual(choisir(figee, ['statut', 'totalHt', 'totalTva', 'totalTtc', 'periodeDebut', 'periodeFin']),
        { statut: 'EMISE', totalHt: '964.56', totalTva: '192.91', totalTtc: '1157.47', periodeDebut: '2026-01-01', periodeFin: '2026-12-31' }, '2026 facturée et émise');
      const notee = await ecriture(() => resilier(c.id, corpsResiliation({ initiative: 'SOCIETE', dateDemande: '23-05-2026', dateEffet: '23-06-2026' })), 200, 'résiliation ordinaire par la société, effet le 23-06-2026');
      assert.deepEqual([notee.tables, notee.nouvelles.map((x) => x.action), notee.res.body.avertissements], [['ContratRecurrent', 'JournalSaisieChantier'], ['RESILIATION'], [TEXTES.avertissementUnePeriode('23-06-2026')]], 'admise, avertissement de la période facturée au-delà');
      let e = await b.echeancier(c.id);
      assert.deepEqual([e.finFacturation, e.finResiliation, e.ecartConcordance], ['2026-06-23', '2026-06-23', null], 'bornes, sans écart de concordance');
      assert.deepEqual(e.periodesFactureesAuDelaResiliation, [
        { periodeDebut: '2026-01-01', fin: '2026-12-31', factures: [{ id: annuelle.id, numero: figee.numero, statut: 'EMISE', avoirResiliation: TEXTES.avoirPossible('2026-06-23') }], message: TEXTES.factureeAuDela('23-06-2026') },
      ], '2026 listée au-delà de l’effet');
      await b.refuse(() => b.changerStatut(c.id, 'TERMINE'), 409, REFUS.clotureAuDela('01-01-2026', '23-06-2026'), 'clôture avant l’avoir');
      await b.refuse(() => b.creer(c.id, '2026-01-01', { totalHtAttendu: 463.53 }), 409, REFUS_BANC.dejaFacturee, 'seconde facture de 2026 avant l’avoir');
      await b.ok(b.avoirTotal(annuelle.id));
      e = await b.echeancier(c.id);
      assert.deepEqual([e.periodesFactureesAuDelaResiliation, e.ecartConcordance], [[], null], 'après l’avoir total : rien de listé');
      assert.deepEqual(e.periodes.map((p) => [p.debut, p.fin, p.totalHt, p.statutFacturation, p.lignes.map((l) => [l.montantHt, l.montantBaseHt, l.remiseHt])]), [
        ['2025-01-01', '2025-12-31', 964.56, 'A_FACTURER', [[964.56, 1048.44, 83.88]]],
        ['2026-01-01', '2026-06-23', 463.53, 'ANNULEE_A_REFACTURER', [[463.53, 503.83, 40.3]]],
      ], '2026 coupée au 23-06, au prorata, remise au même taux, à refacturer');
      const apercu = await b.sansEcriture(() => b.apercu(c.id, '2026-01-01'), 200, 'aperçu de la refacturation');
      assert.deepEqual([apercu.periode.debut, apercu.periode.fin, apercu.totalHt, apercu.totalTva, apercu.totalTtc], ['2026-01-01', '2026-06-23', 463.53, 92.71, 556.24], 'aperçu');
      const refacturee = await b.facturer(c.id, '2026-01-01');
      const attendu = { statut: 'BROUILLON', totalHt: '463.53', totalTva: '92.71', totalTtc: '556.24', periodeDebut: '2026-01-01', periodeFin: '2026-06-23' };
      assert.deepEqual(choisir(await b.facture(refacturee.id), Object.keys(attendu)), attendu, 'brouillon de la refacturation');
      assert.deepEqual((await b.echeancesDeFacture(refacturee.id)).map((x) => [x.debut, x.fin, x.montantBaseHt, x.remiseHt, x.montantHt]), [['2026-01-01', '2026-06-23', '503.83', '40.30', '463.53']], 'échéance figée');
      await b.emise(refacturee.id);
      const emise = await b.facture(refacturee.id);
      assert.deepEqual(choisir(emise, Object.keys(attendu)), { ...attendu, statut: 'EMISE' }, 'refacturation émise');
      assert.equal(centimes(figee.totalTtc) - centimes(emise.totalTtc), 60123n, '601,23 € TTC remboursés (1 157,47 − 556,24)');
      const { tables } = await ecriture(() => b.changerStatut(c.id, 'TERMINE'), 200, 'clôture');
      assert.deepEqual(tables, ['ContratRecurrent', 'ContratRecurrentLigne', 'JournalSaisieChantier'], 'clôture : contrat, ligne et journal');
      assert.deepEqual((await lignesEnBase(c.id)).map((l) => l.dateFin), ['2026-06-23'], 'ligne close à la date d’effet');
    });

    // Relecture de l'avis de l'expert-comptable du 23-12-2026 (R-1000-8 ; sources F33991 et F10485, lues par l'avis) : un motif
    // légal (défaut d'information, rétractation, inexécution par le prestataire, motif prévu au contrat) est admis à la date que la
    // loi impose, en cours de période d'un abonnement payé d'avance avec remise ; la période coupée est facturée au prorata du prix
    // convenu, remise comprise (prorata existant : fraction F mois par mois, Q4 A ; arrondi une seule fois), comme pour une
    // résiliation ordinaire depuis la réponse de Nelson du 23-12-2026, « Remise au prorata, même taux » (tests de la période
    // remisée coupée, plus haut). Montants recalculés par le témoin
    // exact et par le script de l'avis (/tmp/ec-1000/calc/k3a2a-relecture.py, exemples a, b et d) :
    //  - défaut d'information, exemple a transposé de 2028 en 2026 (la réception ne peut pas être future ; janvier et février y
    //    sont des mois entiers les deux années, F = 2 + 15/31 = 77/31 inchangé) : annuel à 100,00 € HT par mois, remise de 10 %,
    //    reconduction tacite après 12 mois, client consommateur, 2026 facturée et émise 1 080,00 € HT (TVA 216,00 €, TTC
    //    1 296,00 €), réception et effet le 15-03-2026 : dû 90 × 77/31 = 223,548… → 223,55 € HT, base 248,39 €, remise 24,84 €,
    //    TVA 44,71 €, TTC 268,26 € ; remboursement net 1 296,00 − 268,26 = 1 027,74 € TTC. Écarte : un refus (409 : seule la fin de
    //    la période admise, rien de remboursé) ; « sans remise sur la période coupée » (248,39 €) ; la
    //    date d'effet exclue (F = 2 + 14/31 : 220,65 €) ; un prorata sur les jours de l'année (1 080 × 74/365 : 218,96 €) ;
    //    l'année entière (1 080,00 €) ; une troncature (223,54 €) ;
    //  - défaut d'information, exemple b (demi-centime) transposé en 2026 : 50,10 € HT par mois, remise de 10 %, effet le
    //    15-06-2026, F = 5 + 15/30 = 11/2 : 45,09 × 11/2 = 247,995 → 248,00 € ; base 275,55 €, remise 27,55 €. Écarte : la
    //    troncature (247,99 €) ; une remise arrondie à part (27,56 €, soit 247,99 €) ;
    //  - rétractation le jour de sa réception, exemple d transposé en 2025 (juillet a 31 jours chaque année) : trimestriel à
    //    49,90 € HT par mois, remise de 10 %, début le 06-07-2025, réception et effet le 15-07-2025, client consommateur (aucun
    //    avertissement) : F = 10/31, HT 44,91 × 10/31 = 14,487… → 14,49 €, base 16,10 €, remise 1,61 €, TVA 2,90 €, TTC 17,39 €.
    //    Écarte : un refus (409) ; la remise ignorée (16,10 €) ; la date d'effet exclue (13,04 €) ; la première période entière,
    //    jusqu'au 30-09 (127,49 €) ; un prorata sur les jours de la période (10/87 du trimestre : 15,49 €) ;
    //  - inexécution par le prestataire et motif prévu au contrat (client professionnel du banc) : trimestriel du 01-01-2025 à
    //    100,00 € HT par mois, remise de 10 %, effet le 17-05-2025 : T2 du 01-04 au 17-05, F = 48/31, HT 139,35 €, base 154,84 €,
    //    remise 15,49 €. Écarte : un refus (409) ; la remise ignorée (154,84 €) ; la date d'effet exclue (136,45 €) ; T2 entier
    //    (270,00 €) ; les jours de la période (47/91 de 270 € : 139,45 €).
    test('motif légal en cours de période d’un abonnement payé d’avance avec remise : admis à la date que la loi impose (défaut d’information, rétractation le jour de sa réception, inexécution, motif prévu au contrat), période coupée au prorata du prix convenu, remise comprise (exemple a : 223,55 € HT, TVA 44,71 €, TTC 268,26 €, 1 027,74 € remboursés après l’avoir total ; exemple b : 248,00 € ; rétractation : 14,49 € ; inexécution : 139,35 €)', async () => {
      // Témoins exacts, hors du code de l'application.
      const a = exact.abonnement({ prix: '100', taux: '10', debut: '2026-01-01', fin: '2026-03-15' });
      assert.deepEqual([a.ht, a.base, exact.tva(a.ht, '20')], [22355n, 24839n, 4471n], 'témoin a : 223,55 €, base 248,39 €, TVA 44,71 €');
      assert.equal(exact.abonnement({ prix: '100', taux: '10', debut: '2026-01-01', fin: '2026-03-14' }).ht, 22065n, 'témoin a : la date d’effet exclue donnerait 220,65 €');
      assert.equal(exact.abonnement({ prix: '100', taux: '10', debut: '2026-01-01', fin: '2026-03-15' }, exact.tronque).ht, 22354n, 'témoin a : la troncature donnerait 223,54 €');
      const exempleB = exact.abonnement({ prix: '50.10', taux: '10', debut: '2026-01-01', fin: '2026-06-15' });
      assert.deepEqual([exempleB.ht, exempleB.base, exact.abonnement({ prix: '50.10', taux: '10', debut: '2026-01-01', fin: '2026-06-15' }, exact.tronque).ht], [24800n, 27555n, 24799n], 'témoin b : 248,00 € (troncature : 247,99 €)');
      const r = exact.abonnement({ prix: '49.90', taux: '10', debut: '2025-07-06', fin: '2025-07-15' });
      assert.deepEqual([r.ht, r.base, exact.tva(r.ht, '20')], [1449n, 1610n, 290n], 'témoin de la rétractation : 14,49 €, base 16,10 €, TVA 2,90 €');
      assert.equal(exact.abonnement({ prix: '49.90', taux: '10', debut: '2025-07-06', fin: '2025-07-14' }).ht, 1304n, 'témoin de la rétractation : la date d’effet exclue donnerait 13,04 €');
      const f = exact.abonnement({ prix: '100', taux: '10', debut: '2025-04-01', fin: '2025-05-17' });
      assert.deepEqual([f.ht, f.base], [13935n, 15484n], 'témoin de l’inexécution : 139,35 €, base 154,84 €');
      const detail = (e) => e.periodes.map((p) => [p.debut, p.fin, p.totalHt, p.lignes.map((l) => [l.montantHt, l.montantBaseHt, l.remiseHt])]);
      const tacite = { periodiciteFacturationMois: 12, tauxRemise: '10', regimeConsommateur: true, dureeEngagementMois: 12, reconductionTacite: true };

      // Exemple a : 2026 facturée et émise, défaut d'information le 15-03-2026, avoir total, facture de la période raccourcie.
      const exA = await contrat({ ...tacite, lignes: [b.ligne({ designation: `TEST Exemple a K-3a-2a ${b.suffixe()}` })] });
      const annee = await b.facturer(exA.id, '2026-01-01');
      await b.emise(annee.id);
      const figee = await b.facture(annee.id);
      assert.deepEqual(choisir(figee, ['statut', 'totalHt', 'totalTva', 'totalTtc', 'periodeDebut', 'periodeFin']),
        { statut: 'EMISE', totalHt: '1080.00', totalTva: '216.00', totalTtc: '1296.00', periodeDebut: '2026-01-01', periodeFin: '2026-12-31' }, 'exemple a : 2026 facturée et émise');
      const notee = await ecriture(() => resilier(exA.id, corpsResiliation({ nature: 'DEFAUT_INFORMATION', dateDemande: '15-03-2026', dateEffet: '15-03-2026' })), 200, 'exemple a : défaut d’information le 15-03-2026');
      assert.deepEqual([notee.tables, notee.nouvelles.map((x) => x.action)], [['ContratRecurrent', 'JournalSaisieChantier'], ['RESILIATION']], 'exemple a : seuls le contrat et le journal');
      assert.deepEqual(notee.res.body.avertissements, [TEXTES.avertissementUnePeriode('15-03-2026')], 'exemple a : 2026 facturée au-delà de l’effet');
      assert.deepEqual(choisir(await enBase(exA.id), ['demande', 'initiative', 'nature', 'effet']), { demande: '2026-03-15', initiative: 'CLIENT', nature: 'DEFAUT_INFORMATION', effet: '2026-03-15' });
      let ea = await b.echeancier(exA.id);
      assert.deepEqual([ea.finFacturation, ea.finResiliation, ea.ecartConcordance], ['2026-03-15', '2026-03-15', null], 'exemple a : bornes, sans écart de concordance');
      assert.deepEqual(ea.periodesFactureesAuDelaResiliation, [
        { periodeDebut: '2026-01-01', fin: '2026-12-31', factures: [{ id: annee.id, numero: figee.numero, statut: 'EMISE', avoirResiliation: TEXTES.avoirPossible('2026-03-15') }], message: TEXTES.factureeAuDela('15-03-2026') },
      ], 'exemple a : 2026 listée au-delà de l’effet jusqu’à son avoir');
      await b.ok(b.avoirTotal(annee.id));
      ea = await b.echeancier(exA.id);
      assert.deepEqual([ea.periodesFactureesAuDelaResiliation, ea.ecartConcordance], [[], null], 'exemple a : après l’avoir total, rien de listé');
      assert.deepEqual([detail(ea), ea.periodes.at(-1).statutFacturation], [[
        ['2025-01-01', '2025-12-31', 1080, [[1080, 1200, 120]]],
        ['2026-01-01', '2026-03-15', 223.55, [[223.55, 248.39, 24.84]]],
      ], 'ANNULEE_A_REFACTURER'], 'exemple a : 2026 raccourcie au 15-03, au prorata, remise comprise, annulée par l’avoir et à refacturer');
      const apercuA = await b.ok(b.apercu(exA.id, '2026-01-01'));
      assert.deepEqual([apercuA.periode.debut, apercuA.periode.fin, apercuA.totalHt, apercuA.totalTva, apercuA.totalTtc], ['2026-01-01', '2026-03-15', 223.55, 44.71, 268.26], 'exemple a : aperçu');
      const raccourcie = await b.facturer(exA.id, '2026-01-01');
      const enBaseA = await b.facture(raccourcie.id);
      assert.deepEqual(choisir(enBaseA, ['totalHt', 'totalTva', 'totalTtc', 'periodeDebut', 'periodeFin']),
        { totalHt: '223.55', totalTva: '44.71', totalTtc: '268.26', periodeDebut: '2026-01-01', periodeFin: '2026-03-15' }, 'exemple a : facture de la période raccourcie');
      const [echeanceA] = await b.echeancesDeFacture(raccourcie.id);
      assert.deepEqual([echeanceA.debut, echeanceA.fin, echeanceA.montantBaseHt, echeanceA.remiseHt, echeanceA.montantHt], ['2026-01-01', '2026-03-15', '248.39', '24.84', '223.55'], 'exemple a : échéance figée');
      assert.equal(centimes(figee.totalTtc) - centimes(enBaseA.totalTtc), 102774n, 'exemple a : 1 027,74 € TTC remboursés (1 296,00 − 268,26)');

      // Exemple b : demi-centime, arrondi une seule fois, au-dessus.
      const exB = await contrat({ ...tacite, lignes: [b.ligne({ designation: `TEST Exemple b K-3a-2a ${b.suffixe()}`, prixUnitaireHt: '50.10' })] });
      await resilie(exB.id, { nature: 'DEFAUT_INFORMATION', dateDemande: '15-06-2026', dateEffet: '15-06-2026' });
      assert.deepEqual(detail(await b.echeancier(exB.id)).at(-1), ['2026-01-01', '2026-06-15', 248, [[248, 275.55, 27.55]]], 'exemple b : 248,00 €');

      // Rétractation le jour de sa réception, en cours de la première période.
      const exD = await contrat({ periodiciteFacturationMois: 3, tauxRemise: '10', regimeConsommateur: true, dateDebut: '06-07-2025',
        lignes: [b.ligne({ designation: `TEST Rétractation remisée K-3a-2a ${b.suffixe()}`, prixUnitaireHt: '49.90', dateDebut: '06-07-2025' })] });
      const retractation = await ecriture(() => resilier(exD.id, corpsResiliation({ nature: 'RETRACTATION', dateDemande: '15-07-2025', dateEffet: '15-07-2025' })), 200, 'rétractation le jour de sa réception');
      assert.deepEqual([retractation.tables, retractation.res.body.avertissements], [['ContratRecurrent', 'JournalSaisieChantier'], []], 'rétractation : consommateur, aucun avertissement');
      assert.deepEqual(choisir(await enBase(exD.id), ['demande', 'nature', 'effet']), { demande: '2025-07-15', nature: 'RETRACTATION', effet: '2025-07-15' });
      const ed = await b.echeancier(exD.id);
      assert.deepEqual([ed.finFacturation, detail(ed)], ['2025-07-15', [['2025-07-06', '2025-07-15', 14.49, [[14.49, 16.1, 1.61]]]]], 'rétractation : du 06-07 au 15-07, au prorata, remise comprise');
      const apercuD = await b.ok(b.apercu(exD.id, '2025-07-06'));
      assert.deepEqual([apercuD.totalHt, apercuD.totalTva, apercuD.totalTtc], [14.49, 2.9, 17.39], 'rétractation : aperçu');

      // Inexécution par le prestataire et motif prévu au contrat : T2 raccourci au 17-05.
      for (const nature of ['FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT']) {
        const c = await contrat({ periodiciteFacturationMois: 3, tauxRemise: '10' });
        const { tables } = await ecriture(() => resilier(c.id, corpsResiliation({ nature, dateEffet: '17-05-2025' })), 200, `${nature}, effet le 17-05-2025`);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${nature} : seuls le contrat et le journal`);
        const e = await b.echeancier(c.id);
        assert.deepEqual([e.finFacturation, detail(e)], ['2025-05-17', [
          ['2025-01-01', '2025-03-31', 270, [[270, 300, 30]]],
          ['2025-04-01', '2025-05-17', 139.35, [[139.35, 154.84, 15.49]]],
        ]], `${nature} : T2 raccourci au 17-05, au prorata, remise comprise`);
      }
    });

    // Engagement sans reconduction tacite qui finit en cours de période remisée (cadrage, périmètre 3, « fin d'engagement ») : la
    // facturation s'arrête déjà à la fin de l'engagement, au prorata (finFacturationContrat) ; une résiliation ordinaire dont la
    // date d'effet tombe avant elle, dans une période remisée, est désormais admise (le refus 409 d'avant ce lot proposait la fin
    // de l'engagement, ou celle de la période). Annuel à 49,99 € HT par mois, remise de 10 %, du 01-01-2025, préavis de 1 mois,
    // engagement de 14 mois sans reconduction : fin le 28-02-2026. Montants (témoin exact) :
    //  - effet le 27-02-2026, la veille de la fin d'engagement : 2026 du 01-01 au 27-02, F = 1 + 27/28 ; HT 49,99 × 0,9 × 55/28 =
    //    88,375… → 88,38 €, base 98,19 €, remise 9,81 €. Écarte : un refus (409) ; la fin d'engagement retenue au lieu de l'effet
    //    (89,98 €) ; la remise ignorée (98,19 €) ; les jours de l'année (58/365 de 539,89 € : 85,79 €) ; une troncature (88,37 €) ;
    //  - effet le 30-06-2025, dans une période qui finit avant l'engagement : 2025 du 01-01 au 30-06, F = 6 ; HT 49,99 × 0,9 × 6 =
    //    269,946 → 269,95 €, base 299,94 €. Écarte : un refus (409, qui proposait le 31-12-2025) ; une troncature (269,94 €) ; les
    //    jours de l'année (181/365 de 539,89 € : 267,73 €) ; 2025 entière (539,89 €) ;
    //  - effet à la fin de l'engagement (28-02-2026) : admis, comme avant ce lot : 2026 du 01-01 au 28-02, 89,98 € ;
    //  - après la fin de l'engagement (01-03-2026, 31-12-2026) : 400 inchangé (la borne de la date d'effet reste), rien d'écrit.
    test('engagement sans reconduction tacite qui finit en cours de période remisée : résiliation ordinaire admise avant sa fin (effet le 27-02-2026 : 88,38 € ; le 30-06-2025 : 269,95 €) et à sa fin (89,98 €) ; après sa fin, 400 ; rien d’écrit à chaque refus', async () => {
      const engagement = { periodiciteFacturationMois: 12, tauxRemise: '10', dureeEngagementMois: 14, reconductionTacite: false };
      const nouveau = (quoi) => contrat({ ...engagement, lignes: [b.ligne({ designation: `TEST Engagement remisé ${quoi} ${b.suffixe()}`, prixUnitaireHt: '49.99' })] });
      const veilleFin = exact.abonnement({ prix: '49.99', taux: '10', debut: '2026-01-01', fin: '2026-02-27' });
      const juin = exact.abonnement({ prix: '49.99', taux: '10', debut: '2025-01-01', fin: '2025-06-30' });
      assert.deepEqual([veilleFin.ht, veilleFin.base, juin.ht, juin.base, exact.abonnement({ prix: '49.99', taux: '10', debut: '2026-01-01', fin: '2026-02-28' }).ht],
        [8838n, 9819n, 26995n, 29994n, 8998n], 'témoin : 88,38 € (base 98,19 €), 269,95 € (base 299,94 €), fin d’engagement 89,98 €');
      assert.deepEqual([
        LECTURES.joursPeriode({ prix: '49.99', taux: '10', periodicite: 12, debut: '2026-01-01', fin: '2026-02-27', blocDebut: '2026-01-01', blocFin: '2026-12-31' }),
        exact.abonnement({ prix: '49.99', taux: '10', debut: '2026-01-01', fin: '2026-02-27' }, exact.tronque).ht,
        LECTURES.joursPeriode({ prix: '49.99', taux: '10', periodicite: 12, debut: '2025-01-01', fin: '2025-06-30', blocDebut: '2025-01-01', blocFin: '2025-12-31' }),
        exact.abonnement({ prix: '49.99', taux: '10', debut: '2025-01-01', fin: '2025-06-30' }, exact.tronque).ht,
      ], [8579n, 8837n, 26773n, 26994n], 'témoin : lectures écartées');
      const engage = await nouveau('veille de la fin');
      const avant = await b.echeancier(engage.id);
      assert.deepEqual([avant.finEngagement, avant.finFacturation], ['2026-02-28', '2026-02-28'], 'fin d’engagement le 28-02-2026');
      const demande = '10-01-2026';
      for (const effet of ['01-03-2026', '31-12-2026']) {
        await b.refuse(() => resilier(engage.id, corpsResiliation({ dateDemande: demande, dateEffet: effet })), 400, REFUS.effetApresEngagement('28-02-2026'), `effet le ${effet}, après la fin d’engagement`);
      }
      const { res, tables } = await ecriture(() => resilier(engage.id, corpsResiliation({ dateDemande: demande, dateEffet: '27-02-2026' })), 200, 'effet la veille de la fin d’engagement');
      assert.deepEqual([tables, res.body.avertissements], [['ContratRecurrent', 'JournalSaisieChantier'], []], 'veille de la fin d’engagement : admise');
      assert.deepEqual(choisir(await enBase(engage.id), ['demande', 'nature', 'effet']), { demande: '2026-01-10', nature: 'ORDINAIRE', effet: '2026-02-27' });
      const e = await b.echeancier(engage.id);
      assert.deepEqual([e.finEngagement, e.finFacturation, e.finResiliation, e.periodes.map((p) => [p.debut, p.fin, p.totalHt, p.lignes.map((l) => [l.montantHt, l.montantBaseHt, l.remiseHt])])],
        ['2026-02-28', '2026-02-27', '2026-02-27', [['2025-01-01', '2025-12-31', 539.89, [[539.89, 599.88, 59.99]]], ['2026-01-01', '2026-02-27', 88.38, [[88.38, 98.19, 9.81]]]]],
        'facturation jusqu’à la date d’effet, avant la fin de l’engagement');
      const en2025 = await nouveau('effet en 2025');
      await resilie(en2025.id, { dateEffet: '30-06-2025' });
      assert.deepEqual((await b.echeancier(en2025.id)).periodes.map((p) => [p.debut, p.fin, p.totalHt, p.lignes.map((l) => [l.montantHt, l.montantBaseHt, l.remiseHt])]),
        [['2025-01-01', '2025-06-30', 269.95, [[269.95, 299.94, 29.99]]]], 'effet le 30-06-2025 : 2025 coupée, remise au même taux');
      const aLaFin = await nouveau('fin d’engagement');
      await resilie(aLaFin.id, { dateDemande: demande, dateEffet: '28-02-2026' });
      assert.deepEqual((await b.echeancier(aLaFin.id)).periodes.map((p) => [p.debut, p.fin, p.totalHt]), [['2025-01-01', '2025-12-31', 539.89], ['2026-01-01', '2026-02-28', 89.98]], 'effet à la fin de l’engagement');
    });

    // Ajout d'une ligne au prix de période saisi après une résiliation ordinaire qui coupe une période (cadrage, périmètre 1, et
    // critère observable 2) : le refus 409 d'avant ce lot (commit 69f2b692 de #1000) est retiré ; la ligne s'ajoute (201) et sa part
    // de la période coupée vaut le prix saisi au prorata, au même rapport (Q7 et Q9, option A). Trimestriel à taux nul (remisable
    // sans remise), une ligne mensuelle de 100,00 € HT, résiliation ordinaire à effet du 17-05-2025 ; lignes ajoutées : 2 × 99,99 €
    // HT par mois au prix de période saisi de 285,71 € : T1 entier 571,42 € ; T2 du 01-04 au 17-05, F = 1 + 17/31 = 48/31, HT
    // 2 × 285,71 × 48/31 / 3 = 294,926… → 294,93 €, base 309,65 €, remise 14,72 €. Écarte : le refus retiré pour une partie des
    // comptes seulement ; le prix saisi ignoré (309,65 €) ; la quantité oubliée (147,46 €) ; T2 entier (571,42 €) ; les jours du
    // trimestre (47/91 de 571,42 € : 295,13 €) ; une troncature (294,92 €) ; la date d'effet exclue (288,78 €) ; la remise
    // affichée du prix saisi (4,75 %) appliquée à la base (294,94 €) ; un motif légal facturé autrement qu'une résiliation
    // ordinaire. Prix saisi nul : admis, 0,00 €, toute la base en remise (309,65 €). Gardes inchangées : ligne qui commence après
    // l'effet (409), clé d'intégration (401), rien d'écrit. Effet à la fin de T2 : T2 entier, 571,42 € (base 599,94 €).
    // Engagement de 14 mois sans reconduction (fin le 28-02-2026), annuel à taux nul, effet le 15-02-2026 : ligne de 100,00 € HT
    // par mois au prix saisi de 1 000,00 € l'année ; 2026 du 01-01 au 15-02, F = 1 + 15/28 = 43/28, HT 1 000 × 43/28 / 12 =
    // 127,976… → 127,98 € (base 153,57 €). Écarte : le refus 409 d'avant ce lot ; la troncature (127,97 €) ; la fin d'engagement
    // retenue au lieu de l'effet (166,67 €) ; la date d'effet exclue (125,00 €).
    test('ligne au prix de période saisi après une résiliation ordinaire qui coupe une période : admise (201, ligne et journal AJOUT_LIGNE) à chaque compte admis, prix nul compris ; T2 coupé au prorata du prix saisi (294,93 €, base 309,65 €) ; même montant pour un motif légal ; avant la fin d’un engagement : 127,98 € ; ligne après l’effet 409 et clé d’intégration 401, rien d’écrit', async () => {
      const t2 = { quantite: '2', prix: '99.99', prixPeriode: '285.71', periodicite: 3, debut: '2025-04-01', fin: '2025-05-17' };
      const temoin = exact.prixSaisi(t2);
      assert.deepEqual([temoin.ht, temoin.base], [29493n, 30965n], 'témoin : 294,93 €, base 309,65 €');
      assert.deepEqual([
        exact.prixSaisi({ ...t2, quantite: '1' }).ht, LECTURES.joursPeriode({ ...t2, blocDebut: '2025-04-01', blocFin: '2025-06-30' }), exact.prixSaisi(t2, exact.tronque).ht,
        exact.prixSaisi({ ...t2, fin: '2025-05-16' }).ht, LECTURES.remiseAffichee(t2), exact.prixSaisi({ ...t2, fin: '2025-06-30' }).ht,
      ], [14746n, 29513n, 29492n, 28878n, 29494n, 57142n], 'témoin : lectures écartées');
      const engagementT = exact.prixSaisi({ prixPeriode: '1000', prix: '100', periodicite: 12, debut: '2026-01-01', fin: '2026-02-15' });
      assert.deepEqual([engagementT.ht, engagementT.base, exact.prixSaisi({ prixPeriode: '1000', prix: '100', periodicite: 12, debut: '2026-01-01', fin: '2026-02-15' }, exact.tronque).ht,
        exact.prixSaisi({ prixPeriode: '1000', prix: '100', periodicite: 12, debut: '2026-01-01', fin: '2026-02-28' }).ht, exact.prixSaisi({ prixPeriode: '1000', prix: '100', periodicite: 12, debut: '2026-01-01', fin: '2026-02-14' }).ht],
      [12798n, 15357n, 12797n, 16667n, 12500n], 'témoin de l’engagement : 127,98 € (base 153,57 €) ; lectures écartées');
      const saisie = (extra = {}) => b.ligne({ designation: `TEST Prix saisi après résiliation ${b.suffixe()}`, quantite: '2', prixUnitaireHt: '99.99', prixPeriodeHt: '285.71', ...extra });
      const trimestriel = () => contrat({ periodiciteFacturationMois: 3, tauxRemise: '0' });
      const montants = async (id, debut, designation) => {
        const ligne = (await b.periode(id, debut)).lignes.find((l) => l.designation === designation);
        return ligne && [ligne.debut, ligne.fin, ligne.montantHt, ligne.montantBaseHt, ligne.remiseHt];
      };
      const coupe = await trimestriel();
      await resilie(coupe.id, { dateEffet: '17-05-2025' });
      for (const code of ADMIS) {
        const ligne = saisie();
        const { res, tables, nouvelles } = await ecriture(() => b.ajouterLigne(coupe.id, ligne, b.par(code)), 201, `${code} : ligne au prix de période saisi, effet en cours de T2`);
        assert.deepEqual([tables, nouvelles.map((x) => [x.action, x.auteurId])], [['ContratRecurrentLigne', 'JournalSaisieChantier'], [['AJOUT_LIGNE', auteur(code).id]]], `${code} : ligne et journal`);
        assert.deepEqual([res.body.designation, Number(res.body.quantite), Number(res.body.prixPeriodeHt)], [ligne.designation, 2, 285.71], `${code} : ligne rendue`);
        assert.deepEqual(await montants(coupe.id, '2025-04-01', ligne.designation), ['2025-04-01', '2025-05-17', 294.93, 309.65, 14.72], `${code} : T2 coupé au prorata du prix saisi`);
        assert.deepEqual(await montants(coupe.id, '2025-01-01', ligne.designation), ['2025-01-01', '2025-03-31', 571.42, 599.94, 28.52], `${code} : T1 entier au prix saisi`);
      }
      const nulle = saisie({ prixPeriodeHt: '0' });
      await b.ok(b.ajouterLigne(coupe.id, nulle), 201);
      assert.deepEqual(await montants(coupe.id, '2025-04-01', nulle.designation), ['2025-04-01', '2025-05-17', 0, 309.65, 309.65], 'prix de période saisi nul : 0,00 €');
      await b.refuse(() => b.ajouterLigne(coupe.id, saisie({ dateDebut: '18-05-2025' })), 409, REFUS.ligneApresEffet('17-05-2025'), 'ligne qui commence après l’effet');
      const parCle = await cle();
      await b.refuse(() => b.ajouterLigne(coupe.id, saisie(), parCle), 401, REFUS.session, 'par une clé d’intégration');
      // Motif légal en cours de T2 : même calcul que la résiliation ordinaire.
      const legal = await trimestriel();
      await resilie(legal.id, { nature: 'FAUTE_PRESTATAIRE', dateEffet: '17-05-2025' });
      const ligneLegal = saisie();
      await b.ok(b.ajouterLigne(legal.id, ligneLegal), 201);
      assert.deepEqual(await montants(legal.id, '2025-04-01', ligneLegal.designation), ['2025-04-01', '2025-05-17', 294.93, 309.65, 14.72], 'motif légal : même montant');
      // Effet à la fin de T2 : T2 entier au prix saisi.
      const entiere = await trimestriel();
      await resilie(entiere.id, { dateEffet: '30-06-2025' });
      const ligneEntiere = saisie();
      await b.ok(b.ajouterLigne(entiere.id, ligneEntiere, b.par('AT')), 201);
      assert.deepEqual(await montants(entiere.id, '2025-04-01', ligneEntiere.designation), ['2025-04-01', '2025-06-30', 571.42, 599.94, 28.52], 'effet à la fin de T2 : T2 entier');
      // Engagement de 14 mois sans reconduction : effet avant sa fin, en cours de 2026.
      const avantFin = await contrat({ periodiciteFacturationMois: 12, tauxRemise: '0', dureeEngagementMois: 14, reconductionTacite: false });
      await resilie(avantFin.id, { dateDemande: '10-01-2026', dateEffet: '15-02-2026' });
      const ligneEngagement = b.ligne({ designation: `TEST Prix saisi engagement ${b.suffixe()}`, prixPeriodeHt: '1000' });
      await b.ok(b.ajouterLigne(avantFin.id, ligneEngagement), 201);
      assert.deepEqual(await montants(avantFin.id, '2026-01-01', ligneEngagement.designation), ['2026-01-01', '2026-02-15', 127.98, 153.57, 25.59], 'engagement : effet avant sa fin, au prorata du prix saisi');
    });

    // Lignes d'un contrat résilié : chacune bornée par sa propre fin ou par l'effet ; une ligne qui commence après l'effet
    // (ajoutée avant la notation) n'est pas facturée. Mensuel, effet le 17-03-2025 : A ouverte, 17/31 de 100,00 € = 54,84 € en
    // mars ; B close le 10-03-2025, 10/31 de 31,00 € = 10,00 € ; C du 01-06-2025, absente. Écarte : une ligne close facturée jusqu'à
    // l'effet (17/31 de 31 € = 17,00 €) ; une ligne d'après l'effet facturée, ou qui repousserait l'horizon.
    test('lignes d’un contrat résilié : chacune bornée par sa fin ou par l’effet (mars : 54,84 € et 10,00 €), une ligne qui commence après l’effet n’est pas facturée ; horizon à la date d’effet', async () => {
      const c = await contrat({ lignes: [
        b.ligne({ designation: 'TEST A K-3a-2a' }), b.ligne({ designation: 'TEST B K-3a-2a', prixUnitaireHt: '31' }), b.ligne({ designation: 'TEST C K-3a-2a', dateDebut: '01-06-2025' }),
      ] });
      await b.ok(b.cloturerLigne(c.id, c.lignes[1].id, '10-03-2025'));
      await resilie(c.id);
      const e = await b.echeancier(c.id);
      assert.deepEqual([e.calculeJusquAu, e.sansFinConnue, e.periodes.map((p) => p.debut)], ['2025-03-17', false, ['2025-01-01', '2025-02-01', '2025-03-01']]);
      assert.deepEqual(e.periodes[2].lignes.map((l) => [l.designation, l.debut, l.fin, l.montantHt]), [
        ['TEST A K-3a-2a', '2025-03-01', '2025-03-17', 54.84], ['TEST B K-3a-2a', '2025-03-01', '2025-03-10', 10],
      ]);
      assert.equal(e.periodes[2].totalHt, 64.84);
    });

    // « La lister jusqu'à son avoir » (B2) : une échéance non annulée (brouillon compris) qui couvre un jour après l'effet n'est pas
    // un écart de concordance ; elle est listée à part, son brouillon n'est pas émis, la clôture attend son avoir total ou
    // l'abandon du brouillon. Mensuel, 100,00 € HT par mois : février émise, avril émise, puis mars en brouillon (créée après
    // avril), puis effet le 17-03-2025. Écarte : un écart de concordance (mars figé à 100,00 € face aux 54,84 € calculés) qui
    // bloquerait la lecture,
    // la création et l'émission d'autres factures ; une liste qui oublierait le brouillon, ou garderait une facture annulée par
    // avoir ou un brouillon abandonné ; l'émission du brouillon de mars ; une clôture ou une annulation qui passerait outre ; la
    // facture de la période raccourcie à un autre montant que 54,84 € (17/31 de 100 €) ; un refus de clôture qui citerait la
    // dernière période, ou la première échéance trouvée (avril, créée avant mars), au lieu de la plus ancienne.
    test('périodes facturées au-delà de l’effet : listées (brouillon et facture émise, numéros), sans écart de concordance ; création et émission des autres admises ; brouillon au-delà non émis (409) ; clôture refusée (409) ; listées jusqu’à l’avoir total ou l’abandon ; puis facture de la période raccourcie (54,84 €) et clôture', async () => {
      const designation = `TEST Ligne au-delà ${b.suffixe()}`;
      const c = await contrat({ lignes: [b.ligne({ designation })] });
      const fevrier = await b.facturer(c.id, '2025-02-01');
      await b.emise(fevrier.id);
      const avril = await b.facturer(c.id, '2025-04-01');
      await b.emise(avril.id);
      const mars = await b.facturer(c.id, '2025-03-01');
      const numeroAvril = (await b.facture(avril.id)).numero;
      assert.ok(numeroAvril, 'avril numérotée');
      const res = await resilie(c.id);
      assert.deepEqual(res.avertissements, [TEXTES.avertissementPeriodes(2, '17-03-2025')], 'deux périodes au-delà');
      const message = TEXTES.factureeAuDela('17-03-2025');
      let e = await b.echeancier(c.id);
      assert.equal(e.ecartConcordance, null, 'aucun écart de concordance');
      assert.deepEqual(e.periodesFactureesAuDelaResiliation, [
        { periodeDebut: '2025-03-01', fin: '2025-03-31', factures: [{ id: mars.id, numero: null, statut: 'BROUILLON', avoirResiliation: null }], message },
        { periodeDebut: '2025-04-01', fin: '2025-04-30', factures: [{ id: avril.id, numero: numeroAvril, statut: 'EMISE', avoirResiliation: TEXTES.avoirPossible('2025-03-17') }], message },
      ], 'périodes facturées au-delà');
      assert.deepEqual([e.finFacturation, e.finResiliation], ['2025-03-17', '2025-03-17']);
      // Le brouillon de mars ne s'émet pas ; janvier se crée et s'émet (les échéances au-delà sont exemptées de la concordance).
      await b.refuse(() => b.emettre(mars.id), 409, REFUS.emissionAuDela('17-03-2025'), 'émission du brouillon de mars');
      const janvier = await b.facturer(c.id, '2025-01-01');
      await b.emise(janvier.id);
      // Deux périodes au-delà : le refus de la clôture cite la plus ancienne (mars), et non la première créée (avril).
      await b.refuse(() => b.changerStatut(c.id, 'TERMINE'), 409, REFUS.clotureAuDela('01-03-2025', '17-03-2025'), 'clôture avec mars et avril au-delà');
      // Avoir total d'avril : la période sort de la liste.
      await b.ok(b.avoirTotal(avril.id));
      e = await b.echeancier(c.id);
      assert.deepEqual(e.periodesFactureesAuDelaResiliation.map((p) => [p.periodeDebut, p.factures.map((f) => f.id)]), [['2025-03-01', [mars.id]]], 'avril sorti de la liste après son avoir');
      await b.refuse(() => b.changerStatut(c.id, 'TERMINE'), 409, REFUS.clotureAuDela('01-03-2025', '17-03-2025'), 'clôture avec mars au-delà');
      await b.refuse(() => annuler(c.id), 409, REFUS.effetPasse('17-03-2025'), 'annulation après l’effet');
      // Abandon du brouillon de mars : la liste se vide ; mars raccourci se facture à 54,84 € et s'émet.
      await abandonner(mars.id);
      e = await b.echeancier(c.id);
      assert.deepEqual(e.periodesFactureesAuDelaResiliation, [], 'liste vide après l’abandon');
      const marsRaccourci = e.periodes.find((p) => p.debut === '2025-03-01');
      assert.deepEqual([marsRaccourci.fin, marsRaccourci.totalHt, marsRaccourci.statutFacturation], ['2025-03-17', 54.84, 'A_FACTURER'], 'mars raccourci à facturer');
      const nouvelle = await b.facturer(c.id, '2025-03-01');
      assert.equal((await b.facture(nouvelle.id)).totalHt, '54.84');
      await b.emise(nouvelle.id);
      const { tables } = await ecriture(() => b.changerStatut(c.id, 'TERMINE'), 200, 'clôture');
      assert.deepEqual(tables, ['ContratRecurrent', 'ContratRecurrentLigne', 'JournalSaisieChantier']);
      assert.deepEqual((await lignesEnBase(c.id)).map((l) => l.dateFin), ['2025-03-17'], 'ligne close à la date d’effet');
    });

    // Cas limite de « au-delà » : une échéance qui finit le jour même de l'effet (mars facturé, effet le 31-03-2025) ne couvre
    // aucun jour après lui (« la date d'effet incluse », réponse de Nelson du 22-12-2026). Écarte une comparaison large (≥) à
    // chacun des trois endroits : liste des périodes au-delà, refus d'émettre le brouillon, refus de clôturer (mutant M15 du
    // rapport, survivant avant ce test).
    test('échéance qui finit le jour de l’effet : ni listée au-delà, ni refusée à l’émission (brouillon de mars émis, 100,00 €), ni bloquante pour la clôture (ligne close le 31-03-2025)', async () => {
      const c = await contrat();
      const mars = await b.facturer(c.id, '2025-03-01');
      const res = await resilie(c.id, { dateEffet: '31-03-2025' });
      assert.deepEqual(res.avertissements, [], 'aucun avertissement : mars ne dépasse pas l’effet');
      const e = await b.echeancier(c.id);
      assert.deepEqual([e.finResiliation, e.ecartConcordance, e.periodesFactureesAuDelaResiliation], ['2025-03-31', null, []], 'aucune période au-delà');
      assert.deepEqual(e.periodes.map((p) => [p.debut, p.fin, p.totalHt]).slice(-1), [['2025-03-01', '2025-03-31', 100]], 'mars entier, dernière période');
      await b.emise(mars.id);
      const relue = await b.facture(mars.id);
      assert.deepEqual([relue.statut, relue.totalHt], ['EMISE', '100.00'], 'brouillon de mars émis à 100,00 €');
      const { tables } = await ecriture(() => b.changerStatut(c.id, 'TERMINE'), 200, 'clôture');
      assert.deepEqual(tables, ['ContratRecurrent', 'ContratRecurrentLigne', 'JournalSaisieChantier']);
      assert.deepEqual((await lignesEnBase(c.id)).map((l) => l.dateFin), ['2025-03-31'], 'ligne close à la date d’effet');
      assert.equal((await enBase(c.id)).statut, 'TERMINE');
    });

    // ==================================================================================================================
    // Prix gelé (K-4b) : « Non, prix gelé à la résiliation ».
    // ==================================================================================================================

    // Abonnement vieilli, commun aux tests « prix gelé » et « hausse perdue pour l'année » : 2,5 % d'augmentation annuelle, préavis
    // nul, sans engagement (aucune fin de facturation tant qu'aucune résiliation n'est notée, donc aucune raison FIN_ENGAGEMENT),
    // une ligne de 100,00 € HT par mois depuis le 01-01 de l'an dernier ; contrat, ligne et journal créés le 01-06 de l'an dernier
    // (écriture SQL déclencheurs suspendus) : l'augmentation du 01-01 de cette année lui est due.
    const vieilli = async (designation) => {
      const A = Number(b.jour.slice(0, 4));
      const c = await contrat({ tauxAugmentation: '2,5', preavisMois: 0, dateDebut: `01-01-${A - 1}`, lignes: [b.ligne({ designation, dateDebut: `01-01-${A - 1}` })] });
      await sousReplica([
        ['UPDATE "ContratRecurrent" SET "createdAt" = $2::timestamp WHERE "id" = $1', [c.id, `${A - 1}-06-01 10:00:00`]],
        ['UPDATE "ContratRecurrentLigne" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [c.id, `${A - 1}-06-01 10:00:00`]],
        ['UPDATE "JournalSaisieChantier" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [c.id, `${A - 1}-06-01 10:00:00`]],
      ]);
      return c;
    };

    // Abonnement à 2,5 % d'augmentation annuelle, ligne de 100,00 € HT par mois depuis le 01-01 de l'an dernier, vieilli (créé
    // le 01-06 de l'an dernier) : l'augmentation du 01-01 de cette année est due (102,50 €). Résiliation à effet du 31-12 de cette
    // année, après la date de l'augmentation (« quelle que soit la date »). Écarte : une augmentation posée ou montrée sur un
    // contrat résilié (102,50 € dans l'échéancier, une ligne nouvelle posée par la tâche ou à la facture) ; la raison
    // FIN_ENGAGEMENT (la borne seule ne gèle pas un prix dont la date d'effet la précède) ; un gel qui survivrait à l'annulation ;
    // une augmentation déjà posée retirée à la notation.
    test('prix gelé : sur un contrat résilié, l’augmentation due n’est ni montrée (échéancier à 100,00 €, alerte RESILIATION) ni listée à poser (NON_POSEE, raison RESILIATION), ni posée par la tâche ou à la facture ; une augmentation déjà posée reste ; après l’annulation, de nouveau due', async () => {
      const A = Number(b.jour.slice(0, 4));
      const designation = `TEST Ligne gelée ${b.suffixe()}`;
      const gele = await vieilli(designation);
      const ligneId = gele.lignes[0].id;
      const janvier = (e) => e.periodes.find((p) => p.debut === `${A}-01-01`).lignes.map((l) => l.montantHt);
      let e = await b.echeancier(gele.id);
      assert.deepEqual([e.augmentation.dues, janvier(e)], [[{ ligneId, dateEffet: `${A}-01-01` }], [102.5]], 'avant la résiliation : augmentation due, montrée à 102,50 €');
      const effet = `31-12-${A}`;
      await resilie(gele.id, { dateDemande: fr(b.jour), dateEffet: effet });
      e = await b.echeancier(gele.id);
      assert.deepEqual(e.augmentation, { tauxAugmentation: 2.5, prochaineDateEffet: `${A + 1}-01-01`, dues: [], alertes: [{ ligneId, designation, dateEffet: `${A}-01-01`, message: TEXTES.prixGele }] }, 'échéancier : alerte RESILIATION');
      assert.ok(e.periodes.filter((p) => p.debut >= `${A}-01-01`).every((p) => p.totalHt === 100), 'échéancier : toute l’année à 100,00 €');
      assert.equal(e.periodes.at(-1).fin, `${A}-12-31`);
      const liste = (await b.ok(b.appeler('get', '/contrats-recurrents/augmentations'))).lignes.filter((l) => l.contrat.id === gele.id);
      assert.deepEqual(liste.map((l) => [l.ligne.id, l.dateEffet, l.etat, l.raison, l.message]), [[ligneId, `${A}-01-01`, 'NON_POSEE', 'RESILIATION', TEXTES.prixGele]], 'liste des augmentations');
      // La tâche pose l'augmentation d'un autre contrat, non résilié, et pas celle du contrat résilié.
      const libre = await vieilli(`TEST Ligne libre ${b.suffixe()}`);
      const pose = await import('../dist/src/domaines/contratsRecurrents/augmentationsPose.js');
      const bilan = await (pose.default ?? pose).poserAugmentationsDues({ aujourdhui: b.jour });
      assert.equal(bilan.erreurs, 0);
      assert.equal((await lignesEnBase(gele.id)).length, 1, 'contrat résilié : aucune ligne posée');
      assert.deepEqual((await lignesEnBase(libre.id)).map((l) => l.dateFin), [`${A - 1}-12-31`, null], 'contrat non résilié : augmentation posée');
      assert.deepEqual((await journal(gele.id)).map((x) => x.action), ['CREATION', 'RESILIATION'], 'journal du contrat résilié');
      // La facture de janvier se crée à 100,00 €, sans augmentation posée.
      const apercu = await b.ok(b.apercu(gele.id, `${A}-01-01`));
      assert.equal(apercu.totalHt, 100, 'aperçu de janvier à 100,00 €');
      // Une augmentation déjà posée reste à la notation.
      await resilie(libre.id, { dateDemande: fr(b.jour), dateEffet: effet });
      const posees = await lignesEnBase(libre.id);
      assert.deepEqual(posees.map((l) => [l.dateDebut, l.dateFin]), [[`${A - 1}-01-01`, `${A - 1}-12-31`], [`${A}-01-01`, null]], 'lignes posées inchangées');
      assert.deepEqual(janvier(await b.echeancier(libre.id)), [102.5], 'prix déjà augmenté gardé');
      // Annulation : l'augmentation redevient due.
      await b.ok(annuler(gele.id));
      e = await b.echeancier(gele.id);
      assert.deepEqual([e.augmentation.dues, e.augmentation.alertes, janvier(e)], [[{ ligneId, dateEffet: `${A}-01-01` }], [], [102.5]], 'après l’annulation : de nouveau due');
    });

    // Réponse de Nelson du 23-12-2026 (06:48:31 UTC) à la carte « Rattraper la hausse annuelle quand une résiliation est annulée
    // après une facture ? », mot pour mot : « Non, perdue pour l'année » (consignée sur #995, commentaire 7983657576). Avec « Non,
    // prix gelé à la résiliation » (22-12-2026), aucune augmentation n'est posée tant qu'une résiliation est notée. Lecture du
    // code vérifiée ici (contratsRecurrents/augmentation.ts, evaluerAugmentation ; augmentationsPose.ts) : résiliation notée →
    // raison RESILIATION ; après l'annulation, une période de l'année déjà facturée (brouillon ou facture émise) → raison
    // PERIODE_FACTUREE, dont le message dit que toutes les périodes de l'année restent à l'ancien prix et que l'augmentation
    // suivante partira de ce prix ; la tâche (poserAugmentationsDues) et la création d'une facture d'échéance suivent cette
    // évaluation.
    // Scénario, sur deux abonnements vieillis (ci-dessus ; A : l'année du jour de la société), l'un avec la facture de janvier A
    // laissée en brouillon, l'autre avec cette facture émise : témoin, l'augmentation du 01-01-A est due, 100,00 × 1,025 =
    // 102,50 € ; résiliation notée le jour même, à effet du 31-12-A ; facture de janvier A créée (puis émise sur le second) à
    // 100,00 € ; résiliation annulée, accord du client noté. Puis la tâche du jour, la facture de février A, et la tâche passée
    // au 01-01-(A+1). Attendus : aucune augmentation en A (échéancier sans augmentation due et alerte PERIODE_FACTUREE, les douze
    // périodes de A à 100,00 €, liste NON_POSEE raison PERIODE_FACTUREE, tâche sans ligne posée ni entrée AUGMENTATION_LIGNE,
    // février à 100,00 € à l'aperçu et à la création) ; au 01-01-(A+1), l'augmentation posée au prix en cours : 102,50 €.
    // Montants (HT ; TVA à 20 %), choisis pour que chaque lecture donne un autre résultat :
    //  - rattrapage dans l'année (« Oui, dès la période suivante », l'autre option de la carte) : février A et les autres périodes
    //    non facturées de A à 102,50 € (aperçu de février 102,50 € HT, 20,50 € de TVA, 123,00 € TTC), augmentation due ou à poser
    //    (A_POSER), ligne nouvelle posée par la tâche ou à la création de la facture ; écarté par 100,00 € et l'alerte ;
    //  - cumul l'an prochain : 100,00 × 1,025 × 1,025 = 105,0625, soit 105,06 € (ou le taux doublé, 100,00 × 1,05 = 105,00 €) au
    //    01-01-(A+1) ; écarté par 102,50 € ;
    //  - augmentation perdue aussi l'an prochain : ligne restée à 100,00 € au 01-01-(A+1), aucune augmentation prévue dans la
    //    liste ; écarté par la ligne nouvelle à 102,50 € et la ligne PREVUE de 100,00 à 102,50 € ;
    //  - prix non gelé sous la résiliation : facture de janvier A à 102,50 € ; écarté par 100,00 € (échéance figée comprise).
    // Février A est facturé le jour même, ou, avant le 01-02-A (passage en janvier), sous l'horloge figée au 01-02-A à 11 h, heure
    // de Paris : sa date de facturation prévue (à échoir) est le 01-02-A ; ce brouillon n'est pas émis, la chronologie de la
    // numérotation des tests suivants reste intacte. Les deux passages de la tâche (le jour même, puis au 01-01-(A+1)) parcourent
    // toute la base du fichier : ils posent aussi les augmentations dues des abonnements à taux non nul créés plus haut (test
    // « prix gelé »), qu'aucun test ne relit ensuite.
    test('hausse perdue pour l’année : résiliation annulée après la facture de janvier (brouillon ou émise) — l’augmentation du 01-01 n’est pas rattrapée (échéancier à 100,00 € et alerte PERIODE_FACTUREE, liste NON_POSEE, tâche sans pose, février à 100,00 €) ; au 01-01 suivant, posée au prix en cours : 102,50 € et non 105,06 €', async () => {
      const A = Number(b.jour.slice(0, 4));
      const COMPTE_SYSTEME_ID = '00000000-0000-4000-8000-000000000001';
      const pose = await import('../dist/src/domaines/contratsRecurrents/augmentationsPose.js');
      const { poserAugmentationsDues } = pose.default ?? pose;
      const janvierA = `${A}-01-01`;
      const fevrierA = `${A}-02-01`;
      const finFevrierA = new Date(Date.UTC(A, 2, 0)).toISOString().slice(0, 10);
      const janvierSuivant = `${A + 1}-01-01`;
      const moisDeA = Array.from({ length: 12 }, (_, i) => `${A}-${String(i + 1).padStart(2, '0')}-01`);
      const periodesDeA = (echeancier) => echeancier.periodes.filter((p) => p.debut.startsWith(`${A}-`)).map((p) => [p.debut, p.totalHt, p.lignes.map((l) => [l.ligneId, l.montantHt])]);
      const actions = async (id) => (await journal(id)).map((x) => x.action);
      const prixEnBase = async (id) => (await b.sql.query(`SELECT to_char("dateDebut", 'YYYY-MM-DD') AS "debut", to_char("dateFin", 'YYYY-MM-DD') AS "fin", "prixUnitaireHt"::text AS "prix"
        FROM "ContratRecurrentLigne" WHERE "contratRecurrentId" = $1 ORDER BY "ordre"`, [id])).rows.map((l) => [l.debut, l.fin, l.prix]);
      const figees = async (factureId) => (await b.echeancesDeFacture(factureId)).map((x) => [x.contratRecurrentLigneId, x.debut, x.fin, x.prixUnitaireHt, x.montantHt, x.annulee]);
      const totaux = async (factureId) => { const f = await b.facture(factureId); return [f.statut, f.totalHt, f.totalTva, f.totalTtc]; };
      const instantFevrier = Math.max(Date.now(), Date.parse(`${fevrierA}T10:00:00.000Z`));
      const jourFevrier = jourSociete(new Date(instantFevrier));
      const AD = b.par('AD');
      const cas = [];
      for (const etatJanvier of ['BROUILLON', 'EMISE']) {
        const quoi = `janvier ${etatJanvier === 'EMISE' ? 'émise' : 'en brouillon'}`;
        const designation = `TEST Ligne hausse perdue ${b.suffixe()}`;
        const c = await vieilli(designation);
        const ligneId = c.lignes[0].id;
        // Témoin : sans résiliation ni facture, l'augmentation du 01-01-A est due et montrée à 102,50 €.
        let e = await b.echeancier(c.id);
        assert.deepEqual([e.augmentation.dues, e.augmentation.alertes, periodesDeA(e)[0]], [[{ ligneId, dateEffet: janvierA }], [], [janvierA, 102.5, [[`augmentation:${ligneId}`, 102.5]]]], `${quoi} : témoin, augmentation due à 102,50 €`);

        // Résiliation notée, facture de janvier A à 100,00 € (prix gelé), annulation avec l'accord du client.
        await resilie(c.id, { dateDemande: fr(b.jour), dateEffet: `31-12-${A}` });
        const janvier = await b.facturer(c.id, janvierA);
        if (etatJanvier === 'EMISE') await b.emise(janvier.id);
        assert.deepEqual(await totaux(janvier.id), [etatJanvier, '100.00', '20.00', '120.00'], `${quoi} : facture de janvier à 100,00 € HT`);
        assert.deepEqual(await figees(janvier.id), [[ligneId, janvierA, `${A}-01-31`, '100.00', '100.00', false]], `${quoi} : échéance de janvier figée à 100,00 €`);
        await b.ok(annuler(c.id));
        assert.deepEqual(sans(await enBase(c.id), ['statut']), VIDE_EN_BASE, `${quoi} : résiliation annulée`);
        assert.deepEqual(await prixEnBase(c.id), [[`${A - 1}-01-01`, null, '100.00']], `${quoi} : une seule ligne, à 100,00 €`);

        // Échéancier : aucune augmentation due, alerte PERIODE_FACTUREE au 01-01-A ; les douze périodes de A à 100,00 € sur la ligne.
        e = await b.echeancier(c.id);
        assert.deepEqual(e.augmentation, { tauxAugmentation: 2.5, prochaineDateEffet: janvierSuivant, dues: [], alertes: [{ ligneId, designation, dateEffet: janvierA, message: TEXTES.periodeFacturee }] }, `${quoi} : échéancier, alerte PERIODE_FACTUREE`);
        assert.deepEqual(periodesDeA(e), moisDeA.map((debut) => [debut, 100, [[ligneId, 100]]]), `${quoi} : toutes les périodes de A à 100,00 €`);
        assert.equal(e.ecartConcordance, null, `${quoi} : aucun écart de concordance`);

        // Liste des augmentations : A non posée (PERIODE_FACTUREE) ; A+1 prévue au prix en cours, de 100,00 à 102,50 €.
        const liste = (await b.sansEcriture(() => b.appeler('get', '/contrats-recurrents/augmentations'), 200, `${quoi} : liste des augmentations`)).lignes.filter((l) => l.contrat.id === c.id);
        assert.deepEqual(liste.map((l) => [l.ligne.id, l.dateEffet, l.etat, l.raison ?? null, l.message, l.prixUnitaireHt ?? null, l.nouveauPrixUnitaireHt ?? null]), [
          [ligneId, janvierA, 'NON_POSEE', 'PERIODE_FACTUREE', TEXTES.periodeFacturee, null, null],
          [ligneId, janvierSuivant, 'PREVUE', null, null, 100, 102.5],
        ], `${quoi} : liste des augmentations`);

        // Tâche du jour : rien de posé sur ce contrat, aucune entrée AUGMENTATION_LIGNE.
        const bilan = await poserAugmentationsDues({ aujourdhui: b.jour });
        assert.equal(bilan.erreurs, 0, `${quoi} : tâche du jour sans erreur`);
        assert.deepEqual(await prixEnBase(c.id), [[`${A - 1}-01-01`, null, '100.00']], `${quoi} : tâche du jour, aucune ligne posée`);
        assert.deepEqual(await actions(c.id), ['CREATION', 'RESILIATION', 'ANNULATION_RESILIATION'], `${quoi} : tâche du jour, aucune entrée AUGMENTATION_LIGNE`);

        // Février A : aperçu sans écriture et création à 100,00 € HT, sans augmentation posée.
        // Par l'administrateur : son jeton est sans expiration, celui de la session de secours dure une heure (horloge avancée).
        let fevrier;
        await sousHorloge(instantFevrier, async () => {
          const apercu = await b.sansEcriture(() => b.apercu(c.id, fevrierA, AD), 200, `${quoi} : aperçu de février`);
          assert.deepEqual([apercu.totalHt, apercu.totalTva, apercu.totalTtc], [100, 20, 120], `${quoi} : aperçu de février à 100,00 € HT`);
          fevrier = await b.facturer(c.id, fevrierA, { auth: AD, dateEmission: fr(jourFevrier), dateEcheance: fr(jourFevrier) });
        });
        assert.deepEqual(await totaux(fevrier.id), ['BROUILLON', '100.00', '20.00', '120.00'], `${quoi} : facture de février à 100,00 € HT`);
        assert.deepEqual(await figees(fevrier.id), [[ligneId, fevrierA, finFevrierA, '100.00', '100.00', false]], `${quoi} : échéance de février figée à 100,00 €`);
        assert.deepEqual(await prixEnBase(c.id), [[`${A - 1}-01-01`, null, '100.00']], `${quoi} : facture de février, aucune ligne posée`);
        assert.deepEqual(await actions(c.id), ['CREATION', 'RESILIATION', 'ANNULATION_RESILIATION'], `${quoi} : facture de février, aucune entrée AUGMENTATION_LIGNE`);
        cas.push({ quoi, c, ligneId, janvierId: janvier.id, fevrierId: fevrier.id, etatJanvier });
      }

      // L'an prochain : la tâche au 01-01-(A+1) pose l'augmentation au prix en cours, 100,00 × 1,025 = 102,50 € (et non 105,06 €,
      // cumul de deux années, ni 100,00 €, augmentation perdue aussi l'an prochain) ; A reste à 100,00 €, factures comprises.
      const bilan = await poserAugmentationsDues({ aujourdhui: janvierSuivant });
      assert.equal(bilan.erreurs, 0, 'tâche du 01-01 suivant sans erreur');
      for (const { quoi, c, ligneId, janvierId, fevrierId, etatJanvier } of cas) {
        assert.deepEqual(await prixEnBase(c.id), [[`${A - 1}-01-01`, `${A}-12-31`, '100.00'], [janvierSuivant, null, '102.50']], `${quoi} : ligne close le 31-12-A, ligne nouvelle à 102,50 € au 01-01-(A+1)`);
        const entrees = (await journal(c.id)).filter((x) => x.action === 'AUGMENTATION_LIGNE');
        assert.deepEqual(entrees.map((x) => [x.auteurId, x.motif, x.apres.tauxAugmentation, x.apres.dateEffet, x.apres.ligneCloturee.id, x.apres.nouvelleLigne.prixUnitaireHt]), [
          [COMPTE_SYSTEME_ID, `Augmentation annuelle de 2,5 % au ${fr(janvierSuivant)} (taux du contrat), posée par la tâche des augmentations.`, 2.5, janvierSuivant, ligneId, 102.5],
        ], `${quoi} : une entrée AUGMENTATION_LIGNE, au nom d’Iris`);
        const e = await b.echeancier(c.id);
        assert.deepEqual(periodesDeA(e), moisDeA.map((debut) => [debut, 100, [[ligneId, 100]]]), `${quoi} : les périodes de A restent à 100,00 €`);
        assert.deepEqual(e.periodes.find((p) => p.debut === janvierSuivant)?.lignes.map((l) => l.montantHt), [102.5], `${quoi} : janvier A+1 à 102,50 €`);
        assert.deepEqual([await totaux(janvierId), await totaux(fevrierId)], [[etatJanvier, '100.00', '20.00', '120.00'], ['BROUILLON', '100.00', '20.00', '120.00']], `${quoi} : factures de janvier et février inchangées`);
      }
    });

    // ==================================================================================================================
    // Options, lignes, clôture d'un contrat résilié.
    // ==================================================================================================================

    // « Le contrat ne se modifie plus » (choix par défaut, à confirmer) : PATCH refusé (409) pour chaque champ, avant le refus d'un
    // contrat facturé ; l'annulation de la résiliation lève le refus. Écarte : une option qui changerait la borne ou le préavis
    // après la notation ; le refus « contrat facturé » servi à sa place ; un refus qui survivrait à l'annulation.
    test('options : PATCH refusé 409 « Une résiliation est notée… » pour chaque champ (libellé, signature, périodicité, terme, engagement, reconduction, remise, préavis, durée de reconduction, régime), par l’administration et l’assistante, même avec une facture ; après l’annulation, admis ; rien d’écrit à chaque refus', async () => {
      const c = await contrat({ preavisMois: 0, dureeEngagementMois: 12, reconductionTacite: true });
      await b.facturer(c.id, '2025-01-01');
      await resilieDepuisAujourdhui(c.id, 30);
      for (const [quoi, envoi] of [
        ['libellé', { libelle: 'TEST Libellé après résiliation' }], ['signature', { dateSignature: '01-12-2024' }], ['périodicité', { periodiciteFacturationMois: 3 }],
        ['terme', { terme: 'ECHU' }], ['engagement', { dureeEngagementMois: 24 }], ['reconduction', { reconductionTacite: false }], ['remise', { tauxRemise: '5' }],
        ['préavis', { preavisMois: 2 }], ['durée de reconduction', { dureeReconductionMois: 24 }], ['régime', { regimeConsommateur: true }],
      ]) {
        for (const code of ['SA', 'AT']) await b.refuse(() => b.modifierContrat(c.id, envoi, b.par(code)), 409, REFUS.modificationNotee, `${quoi} par ${code}`);
      }
      await b.refuse(() => b.modifierContrat(randomUUID(), { libelle: 'TEST' }), 404, REFUS.introuvable, 'contrat inexistant');
      const libre = await contrat({ preavisMois: 0 });
      await resilieDepuisAujourdhui(libre.id, 30);
      await b.refuse(() => b.modifierContrat(libre.id, { libelle: 'TEST Libellé' }), 409, REFUS.modificationNotee, 'contrat sans facture');
      await b.ok(annuler(libre.id));
      const modifie = await b.ok(b.modifierContrat(libre.id, { libelle: 'TEST Libellé après annulation', preavisMois: 2 }));
      assert.deepEqual([modifie.libelle, modifie.preavisMois], ['TEST Libellé après annulation', 2], 'modifiable après l’annulation');
    });

    // « Non, prix gelé à la résiliation » ; correction de ce7a1410 (choix par défaut, à confirmer) : le taux d'augmentation annuelle
    // d'un abonnement résilié ne se modifie plus (PATCH …/:id/taux-augmentation, 409 au message des options), avant le refus d'un
    // taux inchangé, après celui d'un contrat de maintenance ; l'annulation de la résiliation lève le refus. Écarte : un taux qui
    // changerait sous une résiliation notée (et jouerait après son annulation, depuis un autre jour) ; le refus « inchangé » servi
    // à sa place ; un refus qui survivrait à l'annulation.
    test('taux d’augmentation annuelle d’un abonnement résilié : PATCH …/taux-augmentation refusé 409 « Une résiliation est notée… » par l’administration et l’assistante, même taux compris ; contrat de maintenance : son propre refus d’abord ; après l’annulation, admis et journalisé ; rien d’écrit à chaque refus', async () => {
      const modifierTaux = (id, tauxAugmentation, auth = b.par('SA')) => b.appeler('patch', `/contrats-recurrents/${id}/taux-augmentation`, { tauxAugmentation, motif: 'TEST taux sous résiliation' }, auth);
      const c = await contrat({ preavisMois: 0, tauxAugmentation: '2,5' });
      await resilieDepuisAujourdhui(c.id, 30);
      for (const code of ['SA', 'AD', 'AT', 'AT2']) {
        await b.refuse(() => modifierTaux(c.id, '3,5', b.par(code)), 409, REFUS.modificationNotee, `taux changé par ${code}`);
      }
      await b.refuse(() => modifierTaux(c.id, '2,5'), 409, REFUS.modificationNotee, 'même taux : la résiliation d’abord');
      await b.refuse(() => modifierTaux(c.id, 'abc'), 400, undefined, 'taux invalide : 400 d’abord');
      const maintenance = await contrat({ type: 'MAINTENANCE', preavisMois: 0 });
      await resilieDepuisAujourdhui(maintenance.id, 30);
      await b.refuse(() => modifierTaux(maintenance.id, '3'), 409, REFUS.tauxMaintenance, 'contrat de maintenance résilié');
      assert.equal((await enBase(c.id)).effet, plusJours(b.jour, 30), 'résiliation toujours notée');
      await b.ok(annuler(c.id));
      const { res, nouvelles } = await ecriture(() => modifierTaux(c.id, '3,5', b.par('AT')), 200, 'taux après l’annulation');
      assert.equal(res.body.tauxAugmentation, 3.5, 'taux modifié après l’annulation');
      assert.deepEqual(nouvelles.map((e) => [e.action, e.auteurId]), [['MODIFICATION_TAUX_AUGMENTATION', b.comptes.AT.id]], 'journalisé');
    });

    // « Oui, la date d'effet arrête tout » : aucune ligne nouvelle ne commence après la date d'effet (API et base). La ligne du jour
    // d'effet est admise et facturée ce seul jour : 1/31 de 100,00 € = 3,23 € (mars : 54,84 + 3,23 = 58,07 €). Écarte : une ligne
    // du lendemain admise ; la ligne du jour d'effet refusée (borne exclusive) ou facturée jusqu'à la fin du mois (48,39 €).
    test('ajout d’une ligne : après la date d’effet, refusé 409 par l’API et par la base (déclencheur) ; le jour de l’effet, admis et facturé ce seul jour (3,23 €)', async () => {
      const c = await contrat();
      await resilie(c.id);
      await b.refuse(() => b.ajouterLigne(c.id, b.ligne({ dateDebut: '18-03-2025' })), 409, REFUS.ligneApresEffet('17-03-2025'), 'ligne du lendemain de l’effet');
      await b.refuse(() => b.ajouterLigne(c.id, b.ligne({ dateDebut: '01-01-2026' }), b.par('AT')), 409, REFUS.ligneApresEffet('17-03-2025'), 'ligne de l’an prochain, par AT');
      const ajout = await b.ok(b.ajouterLigne(c.id, b.ligne({ designation: 'TEST Ligne du jour d’effet', dateDebut: '17-03-2025' })), 201);
      const mars = (await b.echeancier(c.id)).periodes.find((p) => p.debut === '2025-03-01');
      assert.deepEqual([mars.fin, mars.lignes.map((l) => [l.designation, l.debut, l.fin, l.montantHt]).at(-1), mars.totalHt], ['2025-03-17', ['TEST Ligne du jour d’effet', '2025-03-17', '2025-03-17', 3.23], 58.07]);
      assert.deepEqual([ajout.designation, ajout.dateDebut], ['TEST Ligne du jour d’effet', minuit('2025-03-17')], 'ligne créée');
      const insertion = (dateDebut) => b.essaiSql([[`INSERT INTO "ContratRecurrentLigne" ("id", "contratRecurrentId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt",
        "periodePrix", "tauxTva", "dateDebut", "createdById") VALUES ($1, $2, 90, 'TEST Ligne SQL K-3a-2a', 'PRESTATION', 1, 100, 'MOIS', 20, $3::timestamp, $4)`, [randomUUID(), c.id, `${dateDebut} 00:00:00`, b.secours.id]]]);
      const erreur = await insertion('2025-03-18');
      assert.deepEqual([erreur?.code, erreur?.message], ['23514', REFUS.ligneApresEffetBase('17-03-2025')], `SQL, ligne du lendemain : ${JSON.stringify(erreur)}`);
      assert.equal(await insertion('2025-03-17'), null, 'SQL, ligne du jour d’effet : admise');
    });

    // « À la main » (B4) : la clôture d'un contrat résilié clôt ses lignes ouvertes à max(effet, veille de leur début), chacune
    // journalisée (CLOTURE_LIGNE, motif de la clôture), avant le passage à TERMINE ; une ligne déjà close garde sa date. Refus :
    // avant l'effet (409 au message existant, à la date d'effet), contrat de maintenance actif rattaché. Écarte : « Clôturez
    // d'abord les lignes » servi à un contrat résilié, ou plus servi à un contrat non résilié ; une ligne d'après l'effet close à
    // l'effet (date de fin avant son début) ; une ligne déjà close réécrite ; des entrées CLOTURE_LIGNE absentes, sans motif, ou
    // après CLOTURE ; une clôture admise avant l'effet.
    test('clôture d’un contrat résilié : refusée avant l’effet (409, à la date d’effet) et avec un contrat de maintenance actif ; admise ensuite : lignes ouvertes closes à l’effet ou à la veille de leur début, ligne déjà close inchangée, CLOTURE_LIGNE par ligne puis CLOTURE ; un contrat non résilié garde « Clôturez d’abord les lignes »', async () => {
      const futur = await contrat({ preavisMois: 0 });
      await resilieDepuisAujourdhui(futur.id, 10);
      await b.refuse(() => b.changerStatut(futur.id, 'TERMINE'), 409, REFUS.encoreFacturee(fr(plusJours(b.jour, 10))), 'avant l’effet');
      const c = await contrat({ lignes: [
        b.ligne({ designation: 'TEST L1 ouverte' }), b.ligne({ designation: 'TEST L2 close' }), b.ligne({ designation: 'TEST L3 après l’effet', dateDebut: '01-06-2025' }),
      ] });
      await b.ok(b.cloturerLigne(c.id, c.lignes[1].id, '28-02-2025'));
      await maintenanceRattachee(c);
      await resilie(c.id);
      await b.refuse(() => b.changerStatut(c.id, 'TERMINE'), 409, REFUS.maintenanceVivante, 'contrat de maintenance actif rattaché');
      await b.ok(b.appeler('post', `/contrats-recurrents/${c.id}/detachement`, { motif: 'TEST détachement K-3a-2a' }));
      const echeancierAvant = await b.echeancier(c.id);
      const { res, tables, nouvelles } = await ecriture(() => b.changerStatut(c.id, 'TERMINE', b.par('AT')), 200, 'clôture par AT');
      assert.deepEqual(tables, ['ContratRecurrent', 'ContratRecurrentLigne', 'JournalSaisieChantier']);
      assert.equal(res.body.statut, 'TERMINE');
      const [l1, l2, l3] = c.lignes;
      assert.deepEqual((await lignesEnBase(c.id)).map((l) => [l.id, l.dateDebut, l.dateFin]), [
        [l1.id, '2025-01-01', '2025-03-17'], [l2.id, '2025-01-01', '2025-02-28'], [l3.id, '2025-06-01', '2025-05-31'],
      ], 'lignes closes');
      const motif = 'TEST passage à TERMINE';
      assert.deepEqual(nouvelles.map((e) => [e.action, e.auteurId, e.motif, e.avant?.id ?? e.avant?.statut, e.avant?.dateFin ?? null, e.apres.dateFin ?? e.apres.statut]), [
        ['CLOTURE_LIGNE', b.comptes.AT.id, motif, l1.id, null, minuit('2025-03-17')],
        ['CLOTURE_LIGNE', b.comptes.AT.id, motif, l3.id, null, minuit('2025-05-31')],
        ['CLOTURE', b.comptes.AT.id, motif, c.id, null, 'TERMINE'],
      ], 'journal de la clôture');
      const echeancierApres = await b.echeancier(c.id);
      assert.deepEqual(echeancierApres.periodes.map((p) => [p.debut, p.fin, p.totalHt]), echeancierAvant.periodes.map((p) => [p.debut, p.fin, p.totalHt]), 'échéancier inchangé par la clôture');
      const nonResilie = await contrat();
      await b.refuse(() => b.changerStatut(nonResilie.id, 'TERMINE'), 409, REFUS.lignesOuvertes, 'contrat non résilié, ligne ouverte');
    });

    // Audit des droits de #1000, T1 (mutant M28) : périmètre de l'assistante technique dans la liste des périodes facturées
    // au-delà de l'effet (règle « Factures de l'assistante technique », CR-S3 C7). Une pièce créée par l'administration y figure
    // sans identifiant ni numéro, au statut réduit ; une pièce de son poste, avec les siens, pour toute assistante technique.
    // Écarte : un identifiant ou un numéro de pièce hors de son périmètre rendu par cette liste.
    test('périodes facturées au-delà, périmètre de l’assistante technique : pièce de l’administration sans identifiant ni numéro, statut réduit ; pièce de son poste lisible ; administration : tout', async () => {
      const c = await contrat();
      const mars = await b.facturer(c.id, '2025-03-01');
      await b.emise(mars.id);
      const numeroMars = (await b.facture(mars.id)).numero;
      assert.ok(numeroMars, 'mars numérotée');
      const avril = await b.facturer(c.id, '2025-04-01', { auth: b.par('AT') });
      await resilie(c.id);
      const message = TEXTES.factureeAuDela('17-03-2025');
      assert.deepEqual((await b.echeancier(c.id)).periodesFactureesAuDelaResiliation, [
        { periodeDebut: '2025-03-01', fin: '2025-03-31', factures: [{ id: mars.id, numero: numeroMars, statut: 'EMISE', avoirResiliation: TEXTES.avoirPossible('2025-03-17') }], message },
        { periodeDebut: '2025-04-01', fin: '2025-04-30', factures: [{ id: avril.id, numero: null, statut: 'BROUILLON', avoirResiliation: null }], message },
      ], 'administration : toutes les pièces');
      for (const code of ASSISTANTES) {
        assert.deepEqual((await b.echeancier(c.id, b.par(code))).periodesFactureesAuDelaResiliation, [
          { periodeDebut: '2025-03-01', fin: '2025-03-31', factures: [{ id: null, numero: null, statut: 'EMISE', avoirResiliation: null }], message },
          { periodeDebut: '2025-04-01', fin: '2025-04-30', factures: [{ id: avril.id, numero: null, statut: 'BROUILLON', avoirResiliation: null }], message },
        ], `${code} : pièces de son poste seulement`);
      }
    });

    // Audit des droits de #1000, T2 (mutant M18b) : un contrat résilié se clôt à partir de la date d'effet, même si ses lignes
    // finissent avant (B4 ; jusque-là, la résiliation reste annulable). Écarte : une clôture admise avant l'effet parce que le
    // dernier jour facturé est déjà atteint.
    test('clôture d’un contrat résilié dont les lignes finissent avant l’effet : refusée (409, à la date d’effet), rien d’écrit ; la résiliation reste annulable', async () => {
      const c = await contrat({ preavisMois: 0 });
      await b.ok(b.cloturerLigne(c.id, c.lignes[0].id, fr(b.jour)));
      await resilieDepuisAujourdhui(c.id, 10);
      const effetFr = fr(plusJours(b.jour, 10));
      for (const code of ['SA', 'AT']) {
        await b.refuse(() => b.changerStatut(c.id, 'TERMINE', b.par(code)), 409, REFUS.clotureAvantEffet(effetFr), `clôture par ${code}, lignes finies, effet à venir`);
      }
      assert.equal((await enBase(c.id)).statut, 'ACTIF', 'contrat toujours actif');
      await b.ok(annuler(c.id));
    });

    // Audit des droits de #1000, T3 (mutant M16) : l'auteur et l'instant de la notation viennent de la session et de l'horloge du
    // serveur ; les clés en trop du corps sont ignorées. Écarte : un auteur, un horodatage ou un statut pris dans le corps.
    test('noter : clés en trop du corps (auteur, horodatage, statut) ignorées ; auteur de la session', async () => {
      const c = await contrat();
      const res = await b.ok(resilier(c.id, corpsResiliation({
        resiliationNoteeParId: b.comptes.AD.id, auteurId: b.comptes.AD.id, resiliationNoteeLe: '2000-01-01T00:00:00.000Z', statut: 'TERMINE',
      }), b.par('AT')));
      assert.deepEqual([res.resiliationNoteeParId, res.statut], [b.comptes.AT.id, 'ACTIF'], 'auteur de la session, statut inchangé');
      assert.notEqual(res.resiliationNoteeLe, '2000-01-01T00:00:00.000Z', 'horodatage du serveur');
      const [e] = (await journal(c.id)).filter((x) => x.action === 'RESILIATION');
      assert.equal(e.auteurId, b.comptes.AT.id, 'journal : auteur de la session');
    });

    // ==================================================================================================================
    // Annuler une résiliation : « Avant l'effet, accord noté ».
    // ==================================================================================================================

    // Écarte : un compte du registre refusé ; des colonnes gardées (même une seule) ; un accord du client non journalisé ou sans son
    // moyen ; un motif non rogné ; une écriture hors du contrat et du journal ; une résiliation qui ne pourrait plus se noter
    // ensuite.
    test('annuler : chaque compte admis — 200, réponse = le contrat sans résiliation, colonnes vidées en base, une seule entrée ANNULATION_RESILIATION (avant : la résiliation ; après : vide, avec l’accord du client, date et moyen rognés ; motif rogné) ; une nouvelle résiliation se note ensuite', async () => {
      for (const code of ADMIS) {
        const c = await contrat({ preavisMois: 0 });
        const notee = await resilieDepuisAujourdhui(c.id, 20);
        const motif = `TEST annulation par ${code}`;
        const { res, tables, nouvelles } = await ecriture(() => annuler(c.id, corpsAnnulation({ motif: `  ${motif}  `, moyenAccordClient: '  Courriel du client  ' }), b.par(code)), 200, `annulation par ${code}`);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : seuls le contrat et le journal sont écrits`);
        assert.deepEqual(Object.keys(res.body).sort(), CLES_CONTRAT, `${code} : clés de la réponse`);
        assert.deepEqual(choisir(res.body, RESIL), Object.fromEntries(RESIL.map((k) => [k, null])), `${code} : réponse sans résiliation`);
        assert.deepEqual(sans(await enBase(c.id), ['statut']), VIDE_EN_BASE, `${code} : colonnes vidées`);
        assert.equal(nouvelles.length, 1, `${code} : une seule entrée`);
        const [e] = nouvelles;
        assert.deepEqual([e.action, e.cible, e.contratRecurrentId, e.auteurId, e.motif], ['ANNULATION_RESILIATION', 'CONTRAT_RECURRENT', c.id, auteur(code).id, motif], `${code} : entrée`);
        assert.deepEqual(choisir(e.avant, RESIL), choisir(notee, RESIL), `${code} : avant = la résiliation notée`);
        assert.deepEqual(choisir(e.apres, RESIL), Object.fromEntries(RESIL.map((k) => [k, null])), `${code} : après sans résiliation`);
        assert.deepEqual(Object.keys(e.apres.accordClient).sort(), ['date', 'moyen'], `${code} : accord du client`);
        assert.equal(e.apres.accordClient.moyen, 'Courriel du client', `${code} : moyen rogné`);
        // Date de l'accord en AAAA-MM-JJ, jour seul (spécification : « dateAccordClient (AAAA-MM-JJ) »).
        assert.equal(e.apres.accordClient.date, b.jour, `${code} : date de l’accord, jour seul`);
        // Lot K-3b-3 : le canal est vidé avec la résiliation.
        assert.deepEqual(choisir(e.apres, CANAL), { resiliationCanal: null, resiliationCanalPrecision: null, resiliationEnvoyeeLe: null }, `${code} : canal vidé`);
        assert.deepEqual(sans(e.avant, [...RESIL, ...CANAL, 'updatedAt']), sans(e.apres, [...RESIL, ...CANAL, 'updatedAt', 'accordClient']), `${code} : rien d’autre ne change`);
        await resilieDepuisAujourdhui(c.id, 10, { motif: 'TEST nouvelle résiliation' });
        assert.deepEqual((await journal(c.id)).map((x) => x.action), ['CREATION', 'RESILIATION', 'ANNULATION_RESILIATION', 'RESILIATION'], `${code} : journal`);
      }
    });

    // Ordre : motif, date de l'accord, moyen (400, avant la recherche du contrat) ; puis 404, 409 terminé ou annulé, 409 aucune
    // résiliation, 409 effet passé, 400 accord hors bornes. Écarte : un accord non daté ou daté avant la demande ou après
    // aujourd'hui accepté ; l'accord du jour refusé (comparaison d'une date avec heure au jour) ; une annulation après l'effet ;
    // une annulation le jour même de l'effet refusée ; une résiliation d'un contrat terminé ou annulé effacée.
    test('annuler, refus : saisie (motif, date de l’accord, moyen : 400 dans cet ordre, avant le 404) ; 404 ; 409 contrat terminé ou annulé ; 409 aucune résiliation ; 409 effet passé ; 400 accord avant la réception ou après aujourd’hui ; accord le jour de la réception ou aujourd’hui admis ; annulation le jour même de l’effet admise ; rien d’écrit à chaque refus', async () => {
      const c = await contrat({ preavisMois: 0 });
      await resilie(c.id, { dateDemande: fr(plusJours(b.jour, -5)), dateEffet: fr(plusJours(b.jour, 5)) });
      const tout = { motif: 'ab', dateAccordClient: 'hier', moyenAccordClient: 'ab' };
      for (const valeur of [undefined, '', 'ab', 'x'.repeat(501), 'TEST\u0007motif']) await b.refuse(() => annuler(c.id, { ...tout, motif: valeur }), 400, REFUS.motif, `motif ${JSON.stringify(valeur)?.slice(0, 20)}`);
      for (const valeur of [undefined, '', '31-02-2026', 'hier', '2026/06/10']) await b.refuse(() => annuler(c.id, { ...tout, motif: 'TEST motif', dateAccordClient: valeur }), 400, REFUS.dateAccord, `date ${JSON.stringify(valeur)}`);
      for (const valeur of [undefined, '', 'ab', '  ab  ', 'x'.repeat(101), 'courriel\u0007', 12]) {
        await b.refuse(() => annuler(c.id, { motif: 'TEST motif', dateAccordClient: fr(b.jour), moyenAccordClient: valeur }), 400, REFUS.moyenAccord, `moyen ${JSON.stringify(valeur)?.slice(0, 20)}`);
      }
      await b.refuse(() => annuler(randomUUID(), tout), 400, REFUS.motif, 'contrat inexistant, saisie invalide');
      await b.refuse(() => annuler(randomUUID()), 404, REFUS.introuvable, 'contrat inexistant');
      const sansResiliation = await contrat();
      await b.refuse(() => annuler(sansResiliation.id), 409, REFUS.aucuneResiliation, 'aucune résiliation notée');
      const annule = await contrat({ preavisMois: 0 });
      await resilieDepuisAujourdhui(annule.id, 20);
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      await b.refuse(() => annuler(annule.id), 409, REFUS.terminal, 'contrat annulé');
      const termine = await contrat({ preavisMois: 0 });
      await resilieDepuisAujourdhui(termine.id, 0);
      await b.ok(b.changerStatut(termine.id, 'TERMINE'));
      await b.refuse(() => annuler(termine.id), 409, REFUS.terminal, 'contrat terminé le jour de l’effet');
      assert.equal((await enBase(termine.id)).effet, b.jour, 'résiliation du contrat terminé gardée');
      const passee = await contrat();
      await resilie(passee.id);
      await b.refuse(() => annuler(passee.id, corpsAnnulation({ dateAccordClient: '15-02-2025' })), 409, REFUS.effetPasse('17-03-2025'), 'effet passé');
      const demandeFr = fr(plusJours(b.jour, -5));
      for (const accord of [plusJours(b.jour, -6), plusJours(b.jour, 1)]) await b.refuse(() => annuler(c.id, corpsAnnulation({ dateAccordClient: fr(accord) })), 400, REFUS.accordHorsBornes(demandeFr), `accord du ${accord}`);
      await b.ok(annuler(c.id, corpsAnnulation({ dateAccordClient: demandeFr })));
      const duJour = await contrat({ preavisMois: 0 });
      await resilieDepuisAujourdhui(duJour.id, 0);
      await b.ok(annuler(duJour.id, corpsAnnulation({ dateAccordClient: fr(b.jour) })));
      assert.deepEqual(sans(await enBase(duJour.id), ['statut']), VIDE_EN_BASE, 'annulée le jour même de l’effet, accord du jour');
    });

    // Horloge figée au 10-06-2026 (jour de la société), pour qu'une période raccourcie se facture avant l'effet quel que soit le
    // jour du passage. Mensuel, 100,00 € HT par mois ; effet le 20-06-2026 : juin raccourci du 01-06 au 20-06, 20/30 de 100 € =
    // 66,67 €. Écarte : une annulation qui rallongerait juin malgré sa facture (concordance cassée) ; un refus qui ne nommerait pas
    // la ligne et la période ; un échéancier sans fin connue (ligne close au 31-12-9999) calculé sans borne et non refusé (422) ;
    // une annulation refusée le jour de l'effet, ou admise le lendemain.
    test('annuler sous horloge figée : refusée (409) si une facture couvre la période raccourcie (juin 2026, 66,67 €), admise après l’abandon de son brouillon ; 422 si l’échéancier sans la borne est trop long ; admise le jour de l’effet, refusée (409) le lendemain', async () => {
      const AD = b.par('AD');
      const designation = `TEST Ligne horloge ${b.suffixe()}`;
      const c = await contrat({ preavisMois: 0, lignes: [b.ligne({ designation })] });
      const long = await contrat({ preavisMois: 0 });
      await b.ok(b.cloturerLigne(long.id, long.lignes[0].id, '31-12-9999'));
      const corps = { dateDemande: '10-06-2026', dateEffet: '20-06-2026' };
      await sousHorloge(LE_10_JUIN_2026, async () => {
        await resilie(c.id, corps, AD);
        const juin = (await b.echeancier(c.id, AD)).periodes.at(-1);
        assert.deepEqual([juin.debut, juin.fin, juin.totalHt], ['2026-06-01', '2026-06-20', 66.67], 'juin raccourci');
        const brouillon = await b.facturer(c.id, '2026-06-01', { auth: AD, dateEmission: '10-06-2026', dateEcheance: '10-06-2026' });
        assert.equal((await b.facture(brouillon.id)).totalHt, '66.67');
        await b.refuse(() => annuler(c.id, corpsAnnulation({ dateAccordClient: '10-06-2026' }), AD), 409, REFUS.annulationFacturee(designation, '01-06-2026'), 'facture de la période raccourcie');
        await b.refuse(() => annuler(c.id, corpsAnnulation({ dateAccordClient: '09-06-2026' }), AD), 400, REFUS.accordHorsBornes('10-06-2026'), 'accord la veille de la réception');
        await b.refuse(() => annuler(c.id, corpsAnnulation({ dateAccordClient: '11-06-2026' }), AD), 400, REFUS.accordHorsBornes('10-06-2026'), 'accord le lendemain');
        await abandonner(brouillon.id, AD);
        await b.ok(annuler(c.id, corpsAnnulation({ dateAccordClient: '10-06-2026' }), AD));
        assert.equal((await b.echeancier(c.id, AD)).periodes.find((p) => p.debut === '2026-06-01').fin, '2026-06-30', 'juin rallongé après l’annulation');
        await resilie(long.id, corps, AD);
        await b.refuse(() => annuler(long.id, corpsAnnulation({ dateAccordClient: '10-06-2026' }), AD), 422, REFUS.tropLong, 'échéancier sans borne trop long');
        await resilie(c.id, corps, AD);
        mock.timers.setTime(Date.UTC(2026, 5, 20, 10));
        await b.ok(annuler(c.id, corpsAnnulation({ dateAccordClient: '20-06-2026' }), AD));
        await resilie(c.id, corps, AD);
        mock.timers.setTime(Date.UTC(2026, 5, 21, 10));
        await b.refuse(() => annuler(c.id, corpsAnnulation({ dateAccordClient: '21-06-2026' }), AD), 409, REFUS.effetPasse('20-06-2026'), 'le lendemain de l’effet');
      });
    });

    // ==================================================================================================================
    // Base : contraintes et déclencheurs de la migration.
    // ==================================================================================================================

    // Écriture directe, dans une transaction annulée, sur un contrat sans résiliation (abonnement du 01-01-2025, sans engagement).
    // CHECK des dates modifié par ce7a1410 (R-1000-2) puis par f1445570 : effet au plus tôt la veille du début, et, pour une
    // rétractation, au plus tard le plus tardif du jour de sa réception et de la veille du début (GREATEST) ; pour toute autre
    // nature, au plus tôt le jour de la réception. Écarte : une résiliation partielle admise ; une liste ouverte ; un motif légal à
    // l'initiative de la société ; une date d'effet avant la réception (ordinaire, inexécution par le prestataire) ou avant la
    // veille du début (rétractation comprise, reçue avant le début : le jour de la réception, entre la réception et la veille) ;
    // une rétractation à effet après sa réception (CHECK d'avant ce7a1410, qui l'admettait), ou, reçue avant le début, après la
    // veille du début (le jour du début : GREATEST avec la date de début, sans le jour retiré) ; une rétractation reçue avant le
    // début refusée à la veille du début (CHECK d'avant f1445570, sans GREATEST) ; un défaut d'information sans reconduction
    // tacite ; un motif rogné trop court ou trop long ; une contrainte trop stricte qui refuserait les cas admis (effet le jour de
    // la réception ou la veille du début, rétractation à effet avant sa réception, société et nature ordinaire, motif de 3 ou de
    // 500 caractères).
    test('base : CHECK de la résiliation (complète ou vide, initiative, nature et motif légal du client, dates selon la nature, rétractation comprise, défaut d’information, motif rogné de 3 à 500) refusent leurs cas sous leur nom et admettent les autres', async () => {
      const c = await contrat();
      const tacite = await contrat({ dureeEngagementMois: 12, reconductionTacite: true, regimeConsommateur: true });
      // Lot K-3b-3 : une résiliation nouvellement notée porte son canal (déclencheur, avant les CHECK).
      const complet = (extra = {}) => ({ resiliationDemandeLe: '2025-02-10', resiliationInitiative: 'CLIENT', resiliationNature: 'ORDINAIRE', resiliationEffetLe: '2025-03-17',
        resiliationMotif: 'TEST motif SQL', resiliationNoteeParId: b.secours.id, resiliationNoteeLe: '2025-02-10 10:00:00', resiliationCanal: 'LETTRE_RECOMMANDEE', ...extra });
      const essai = (id, valeurs) => {
        const cles = Object.keys(valeurs);
        return b.essaiSql([[`UPDATE "ContratRecurrent" SET ${cles.map((k, i) => `"${k}" = $${i + 2}`).join(', ')} WHERE "id" = $1`, [id, ...cles.map((k) => valeurs[k])]]]);
      };
      for (const [contrainte, id, valeurs] of [
        ['ContratRecurrent_resiliation_complete_check', c.id, { resiliationEffetLe: '2025-03-17', resiliationCanal: 'LETTRE_RECOMMANDEE' }],
        ['ContratRecurrent_resiliation_complete_check', c.id, complet({ resiliationNoteeLe: null })],
        ['ContratRecurrent_resiliation_complete_check', c.id, complet({ resiliationMotif: null })],
        ['ContratRecurrent_resiliation_initiative_check', c.id, complet({ resiliationInitiative: 'AUTRE' })],
        ['ContratRecurrent_resiliation_nature_check', c.id, complet({ resiliationNature: 'AUTRE' })],
        ['ContratRecurrent_resiliation_nature_check', c.id, complet({ resiliationNature: 'FAUTE_PRESTATAIRE', resiliationInitiative: 'SOCIETE' })],
        ['ContratRecurrent_resiliation_nature_check', c.id, complet({ resiliationNature: 'MOTIF_CONTRAT', resiliationInitiative: 'SOCIETE' })],
        ['ContratRecurrent_resiliation_nature_check', tacite.id, complet({ resiliationNature: 'RETRACTATION', resiliationInitiative: 'SOCIETE', resiliationEffetLe: '2025-02-10' })],
        ['ContratRecurrent_resiliation_dates_check', c.id, complet({ resiliationEffetLe: '2025-02-09' })],
        ['ContratRecurrent_resiliation_dates_check', c.id, complet({ resiliationNature: 'FAUTE_PRESTATAIRE', resiliationEffetLe: '2025-02-09' })],
        ['ContratRecurrent_resiliation_dates_check', c.id, complet({ resiliationNature: 'MOTIF_CONTRAT', resiliationEffetLe: '2024-12-31' })],
        ['ContratRecurrent_resiliation_dates_check', c.id, complet({ resiliationDemandeLe: '2024-12-01', resiliationEffetLe: '2024-12-30' })],
        ['ContratRecurrent_resiliation_dates_check', c.id, complet({ resiliationNature: 'RETRACTATION', resiliationEffetLe: '2025-02-11' })],
        ['ContratRecurrent_resiliation_dates_check', c.id, complet({ resiliationNature: 'RETRACTATION', resiliationEffetLe: '2025-03-17' })],
        ['ContratRecurrent_resiliation_dates_check', c.id, complet({ resiliationNature: 'RETRACTATION', resiliationEffetLe: '2024-12-30' })],
        // Rétractation reçue avant le début (01-12-2024 ; veille du début : 31-12-2024) : le jour de la réception, entre les deux, le
        // jour du début.
        ['ContratRecurrent_resiliation_dates_check', c.id, complet({ resiliationNature: 'RETRACTATION', resiliationDemandeLe: '2024-12-01', resiliationEffetLe: '2024-12-01' })],
        ['ContratRecurrent_resiliation_dates_check', c.id, complet({ resiliationNature: 'RETRACTATION', resiliationDemandeLe: '2024-12-01', resiliationEffetLe: '2024-12-15' })],
        ['ContratRecurrent_resiliation_dates_check', c.id, complet({ resiliationNature: 'RETRACTATION', resiliationDemandeLe: '2024-12-01', resiliationEffetLe: '2025-01-01' })],
        ['ContratRecurrent_resiliation_defaut_information_check', c.id, complet({ resiliationNature: 'DEFAUT_INFORMATION' })],
        ['ContratRecurrent_resiliation_motif_check', c.id, complet({ resiliationMotif: '  ab  ' })],
        ['ContratRecurrent_resiliation_motif_check', c.id, complet({ resiliationMotif: 'x'.repeat(501) })],
      ]) {
        const erreur = await essai(id, valeurs);
        assert.deepEqual([erreur?.code, erreur?.constraint], ['23514', contrainte], `${JSON.stringify(valeurs).slice(0, 160)} : ${erreur?.message}`);
      }
      for (const [id, valeurs] of [
        [c.id, complet()], [c.id, complet({ resiliationEffetLe: '2025-02-10' })], [c.id, complet({ resiliationInitiative: 'SOCIETE' })],
        [c.id, complet({ resiliationDemandeLe: '2024-12-01', resiliationEffetLe: '2024-12-31' })], [c.id, complet({ resiliationMotif: '  abc  ' })],
        [c.id, complet({ resiliationMotif: 'x'.repeat(500) })], [c.id, complet({ resiliationNature: 'FAUTE_PRESTATAIRE' })],
        [tacite.id, complet({ resiliationNature: 'DEFAUT_INFORMATION' })],
        // Rétractation (le régime du client n'est pas vu par la base) : effet le jour de la réception, entre les deux, la veille du
        // début ; reçue avant le début (01-12-2024), la veille du début.
        [c.id, complet({ resiliationNature: 'RETRACTATION', resiliationEffetLe: '2025-02-10' })], [c.id, complet({ resiliationNature: 'RETRACTATION', resiliationEffetLe: '2025-01-15' })],
        [tacite.id, complet({ resiliationNature: 'RETRACTATION', resiliationEffetLe: '2024-12-31' })],
        [c.id, complet({ resiliationNature: 'RETRACTATION', resiliationDemandeLe: '2024-12-01', resiliationEffetLe: '2024-12-31' })],
      ]) assert.equal(await essai(id, valeurs), null, `${JSON.stringify(valeurs).slice(0, 160)} admis`);
    });

    // Déclencheur contrat_recurrent_resiliation sur un contrat résilié par l'API. Écarte : une résiliation modifiée en place (une
    // seule colonne suffit) ; une option qui changerait sous une résiliation notée (chacune des huit colonnes gardées) ; une garde
    // qui empêcherait l'annulation (colonnes vidées ensemble), la réécriture des mêmes valeurs ou un changement de libellé en base.
    test('base : une résiliation notée ne se modifie pas en place (chacune des sept colonnes) ; ses huit options ne changent pas (déclencheur, messages exacts) ; vidée entièrement, réécrite à l’identique ou libellé changé : admis', async () => {
      const c = await contrat();
      await resilie(c.id);
      const essai = (ensemble, valeurs = []) => b.essaiSql([[`UPDATE "ContratRecurrent" SET ${ensemble} WHERE "id" = $1`, [c.id, ...valeurs]]]);
      for (const ensemble of [
        `"resiliationDemandeLe" = '2025-02-11'`, `"resiliationInitiative" = 'SOCIETE'`, `"resiliationNature" = 'FAUTE_PRESTATAIRE'`, `"resiliationEffetLe" = '2025-03-18'`,
        `"resiliationMotif" = 'TEST autre motif'`, `"resiliationNoteeParId" = '${b.comptes.AD.id}'`, `"resiliationNoteeLe" = now()`,
      ]) {
        const erreur = await essai(ensemble);
        assert.deepEqual([erreur?.code, erreur?.message], ['23514', REFUS.baseModifiee], `${ensemble} : ${JSON.stringify(erreur)}`);
      }
      for (const ensemble of [
        '"periodiciteFacturationMois" = 3', `"terme" = 'ECHU'`, '"dureeEngagementMois" = 12, "reconductionTacite" = FALSE', '"reconductionTacite" = TRUE', '"tauxRemise" = 5',
        '"preavisMois" = 2', '"dureeReconductionMois" = 12', '"regimeConsommateur" = TRUE',
      ]) {
        const erreur = await essai(ensemble);
        assert.deepEqual([erreur?.code, erreur?.message], ['23514', REFUS.baseOptions], `${ensemble} : ${JSON.stringify(erreur)}`);
      }
      // Lot K-3b-3 : le canal se vide avec la résiliation (CHECK ContratRecurrent_resiliation_canal_check).
      assert.equal(await essai([...RESIL, ...CANAL].map((k) => `"${k}" = NULL`).join(', ')), null, 'colonnes vidées ensemble : admis');
      assert.equal(await essai([...RESIL, ...CANAL].map((k) => `"${k}" = "${k}"`).join(', ') + ', "preavisMois" = "preavisMois"'), null, 'mêmes valeurs réécrites : admis');
      assert.equal(await essai(`"libelle" = 'TEST Libellé changé en base'`), null, 'libellé : la base ne le garde pas (l’API le refuse)');
    });

    // ==================================================================================================================
    // Ajouts de l'audit des montants de #1000 : deux lecteurs de la borne non séparés par un test (mutants M14 et M27).
    // ==================================================================================================================

    // « La lister jusqu'à son avoir » (B2) : l'aperçu d'une autre période applique la même exemption de la concordance que la
    // lecture, la création et l'émission. Mensuel, 100,00 € HT par mois : mars en brouillon, entier (100,00 €), puis effet le
    // 17-03-2025. L'aperçu de février ne porte aucune alerte CONCORDANCE (que l'écran range sous « La création sera refusée »,
    // client/src/lib/factureEcheance.ts) et la création de février est admise à 100,00 € ; l'aperçu de mars dit seulement que la
    // période est déjà facturée. Écarte (mutant M14) : un aperçu qui comparerait mars figé (100,00 €) à mars raccourci (54,84 €) et
    // annoncerait un refus que la création n'oppose pas.
    test('aperçu d’une autre période d’un contrat résilié : aucune alerte de concordance pour une échéance facturée au-delà de l’effet (février : 100,00 €, créée) ; mars : déjà facturée, sans écart', async () => {
      const c = await contrat();
      const mars = await b.facturer(c.id, '2025-03-01');
      await resilie(c.id);
      const fevrier = await b.ok(b.apercu(c.id, '2025-02-01'));
      assert.deepEqual([fevrier.totalHt, fevrier.alertes.filter((a) => a.code === 'CONCORDANCE')], [100, []], 'février : aucune alerte de concordance');
      const apercuMars = await b.ok(b.apercu(c.id, '2025-03-01'));
      assert.deepEqual(apercuMars.alertes.filter((a) => ['CONCORDANCE', 'DEJA_FACTUREE'].includes(a.code)).map((a) => a.code), ['DEJA_FACTUREE'], 'mars : déjà facturée, sans écart');
      const creee = await b.facturer(c.id, '2025-02-01');
      assert.equal((await b.facture(creee.id)).totalHt, '100.00', 'février créée');
      assert.deepEqual((await b.echeancier(c.id)).periodesFactureesAuDelaResiliation.map((p) => [p.periodeDebut, p.factures.map((f) => f.id)]), [['2025-03-01', [mars.id]]], 'mars reste listée');
    });

    // « Oui, la date d'effet arrête tout » : le passage de la facturation automatique (K-2) choisit ses périodes dans l'échéancier
    // borné. Horloge figée au 17 du mois qui suit le mois d'aujourd'hui (milieu de mois : la date d'effet n'est jamais la fin du
    // mois ; jour postérieur à toute facture émise par ce fichier). Abonnement échu mensuel du 1er de ce mois, 100,00 € HT par mois,
    // préavis nul, résilié à effet du 17 : la période raccourcie est due le 17 (date prévue d'un contrat échu : son dernier jour
    // facturé) ; le passage la facture et l'émet ce jour-là, au prorata (17 jours sur ceux du mois, témoin exact), au nom d'Iris.
    // Écarte (mutant M27) : des candidats tirés d'un échéancier sans la borne (période due à la fin du mois : rien de facturé le
    // 17, puis une facture datée de la fin du mois) ; une période entière (100,00 €). Facture électronique de la société et du
    // client complétée comme dans contrats-recurrents-facturation-automatique.test.mjs, sans quoi le brouillon porterait un signal.
    test('facturation automatique d’un contrat échu résilié : la période raccourcie est facturée et émise par Iris le jour de l’effet, au prorata (témoin exact), seule', async () => {
      const [a, m] = b.jour.split('-').map(Number);
      const mois = new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 7);
      const premier = `${mois}-01`;
      const effet = `${mois}-17`;
      const SIREN = '732829320';
      await b.ok(b.appeler('put', '/company', { siren: SIREN, tvaIntra: `FR44${SIREN}`, adresseReceptionStatuts: `${SIREN}_STATUTS` }));
      await b.ok(b.appeler('put', `/clients/${b.client.id}`, { adresseFacturationElectronique: b.client.siren }));
      await b.ok(b.appeler('post', '/correspondances-unites', { unite: 'période', uniteCode: 'C62' }), 201);
      await b.sql.query(`UPDATE "Parametres" SET "joursOuvres" = '{1,2,3,4,5,6,7}'::int[], "joursFeries" = '{}'::text[], "facturationAutomatiqueDepuis" = $1::date WHERE "id" = 'singleton'`, [premier]);
      const AD = b.par('AD');
      const temoin = exact.abonnement({ prix: '100', debut: premier, fin: effet }).ht;
      assert.ok(temoin < 10000n, 'témoin : moins qu’un mois entier');
      await sousHorloge(Date.parse(`${effet}T10:00:00.000Z`), async () => {
        const c = await contrat({ auth: AD, terme: 'ECHU', preavisMois: 0, dateDebut: fr(premier), lignes: [b.ligne({ designation: `TEST Ligne K-2 résiliée ${b.suffixe()}`, dateDebut: fr(premier) })] });
        await resilie(c.id, { dateDemande: fr(effet), dateEffet: fr(effet) }, AD);
        const execution = await b.ok(b.appeler('post', '/contrats-recurrents/facturation-automatique/passages', {}, AD), 201);
        const passage = execution.execution ?? execution;
        assert.deepEqual(passage.periodesRefusees.filter((p) => p.contratId === c.id), [], 'aucune période refusée pour ce contrat');
        const { rows } = await b.sql.query(`SELECT "statut", "creeParType", to_char("echeanceDebut", 'YYYY-MM-DD') AS "echeance", to_char("periodeFin", 'YYYY-MM-DD') AS "fin",
          to_char("dateEmission", 'YYYY-MM-DD') AS "emission", "totalHt"::text AS "ht" FROM "Facture" WHERE "contratRecurrentId" = $1 AND "type" = 'FACTURE'`, [c.id]);
        const texte = `${temoin / 100n}.${String(temoin % 100n).padStart(2, '0')}`;
        assert.deepEqual(rows, [{ statut: 'EMISE', creeParType: 'SYSTEME', echeance: premier, fin: effet, emission: effet, ht: texte }], 'une seule facture, émise le jour de l’effet, au prorata');
      });
    });
    // Facturation automatique (K-2) d'une période remisée coupée par une résiliation ordinaire (N5 du contrôle de cohérence avant
    // ce lot ; #1001, commentaire 7976902852 : « facturation automatique d'une période remisée coupée … non couverts par un test »).
    // Horloge figée au 17 du mois qui suit le mois d'aujourd'hui, comme le test précédent, qui doit le précéder : les factures
    // émises ce jour-là le sont après toute autre de ce fichier (chronologie de la numérotation) ; les réglages de la facture
    // électronique sont repris sans doublon. Abonnement annuel à échoir du 1er de ce mois, 67,89 € HT par mois, remise de 5 %,
    // préavis nul, résilié par le client à effet du 17 : la période coupée, du 1er au 17, est due le 1er (à échoir) ; l'état la
    // montre au montant du témoin, et le passage la facture et l'émet au nom d'Iris, au prorata, remise au même taux :
    // arrondi(67,89 × 0,95 × 17 / jours du mois) (35,37 € en un mois de 31 jours, 36,55 € de 30, 37,81 € de 29, 39,16 € de 28).
    // Le prix est choisi pour que, quel que soit le mois, le témoin diffère de la remise ignorée, d'une troncature, de la date
    // d'effet exclue et de la période entière (du 1er au 31-12) ; le prorata aux jours de la période, qui ne diffère pas de F
    // dans un seul mois (décembre), est écarté par les tests de la période remisée coupée, plus haut. Écarte aussi : une période
    // coupée absente de l'état ou du passage, refusée, à un autre montant, ou facturée sans la remise dans l'échéance figée.
    test('facturation automatique d’une période remisée coupée par une résiliation ordinaire : état (due, au montant du témoin) puis passage qui la facture et l’émet au nom d’Iris, au prorata, remise au même taux ; plus rien de dû ensuite', async () => {
      const [a, m] = b.jour.split('-').map(Number);
      const mois = new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 7);
      const premier = `${mois}-01`;
      const effet = `${mois}-17`;
      const finAnnee = `${mois.slice(0, 4)}-12-31`;
      const ligne = { prix: '67.89', taux: '5', debut: premier, fin: effet };
      const t = exact.abonnement(ligne);
      for (const [lecture, montant] of [['remise ignorée', t.base], ['troncature', exact.abonnement(ligne, exact.tronque).ht],
        ['date d’effet exclue', exact.abonnement({ ...ligne, fin: veille(effet) }).ht], ['période entière', exact.abonnement({ ...ligne, fin: finAnnee }).ht]]) {
        assert.notEqual(montant, t.ht, `témoin : la lecture « ${lecture} » donnerait le même montant`);
      }
      const SIREN = '732829320';
      await b.ok(b.appeler('put', '/company', { siren: SIREN, tvaIntra: `FR44${SIREN}`, adresseReceptionStatuts: `${SIREN}_STATUTS` }));
      await b.ok(b.appeler('put', `/clients/${b.client.id}`, { adresseFacturationElectronique: b.client.siren }));
      if (!(await b.ok(b.appeler('get', '/correspondances-unites'))).some((x) => x.unite === 'période')) {
        await b.ok(b.appeler('post', '/correspondances-unites', { unite: 'période', uniteCode: 'C62' }), 201);
      }
      await b.sql.query(`UPDATE "Parametres" SET "joursOuvres" = '{1,2,3,4,5,6,7}'::int[], "joursFeries" = '{}'::text[], "facturationAutomatiqueDepuis" = $1::date WHERE "id" = 'singleton'`, [premier]);
      const AD = b.par('AD');
      await sousHorloge(Date.parse(`${effet}T10:00:00.000Z`), async () => {
        const designation = `TEST Annuel remisé K-2 résilié ${b.suffixe()}`;
        const c = await contrat({ auth: AD, periodiciteFacturationMois: 12, tauxRemise: '5', preavisMois: 0, dateDebut: fr(premier), lignes: [b.ligne({ designation, prixUnitaireHt: '67.89', dateDebut: fr(premier) })] });
        await resilie(c.id, { dateDemande: fr(effet), dateEffet: fr(effet) }, AD);
        const etat = async () => (await b.ok(b.appeler('get', '/contrats-recurrents/facturation-automatique', undefined, AD))).periodesSansFacture
          .filter((p) => p.contrat.id === c.id).map((p) => [p.periodeDebut, p.periodeFin, p.dateFacturationPrevue, centimes(p.totalHt), p.statutFacturation, p.repriseAutomatique]);
        assert.deepEqual(await etat(), [[premier, effet, premier, t.ht, 'A_FACTURER', true]], 'état : la période coupée, due, au montant du témoin');
        const execution = await b.ok(b.appeler('post', '/contrats-recurrents/facturation-automatique/passages', {}, AD), 201);
        const passage = execution.execution ?? execution;
        assert.deepEqual(passage.periodesRefusees.filter((p) => p.contratId === c.id), [], 'aucune période refusée pour ce contrat');
        const { rows } = await b.sql.query(`SELECT "id", "statut", "creeParType", to_char("echeanceDebut", 'YYYY-MM-DD') AS "echeance", to_char("periodeFin", 'YYYY-MM-DD') AS "fin",
          to_char("dateEmission", 'YYYY-MM-DD') AS "emission", "totalHt"::text AS "ht" FROM "Facture" WHERE "contratRecurrentId" = $1 AND "type" = 'FACTURE'`, [c.id]);
        assert.deepEqual(rows.map(({ id: _id, ...r }) => r), [{ statut: 'EMISE', creeParType: 'SYSTEME', echeance: premier, fin: effet, emission: effet, ht: enTexte(t.ht) }], 'une seule facture, émise par Iris, au prorata');
        assert.deepEqual((await b.echeancesDeFacture(rows[0].id)).map((x) => [x.debut, x.fin, x.montantBaseHt, x.remiseHt, x.montantHt]),
          [[premier, effet, enTexte(t.base), enTexte(t.base - t.ht), enTexte(t.ht)]], 'échéance figée : base, remise au même taux, net');
        assert.deepEqual(await etat(), [], 'plus rien de dû pour ce contrat');
      });
    });
  });
}
