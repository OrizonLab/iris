// Lot D1a-5d-1 : factures, avoirs et règlements. Écritures réelles des routes des factures, des avoirs, des règlements, de
// la facture au temps passé et de l'envoi d'une facture ; refus et absence d'effet ; comptes refusés à l'entrée rejoués
// avec chaque corps valide du super administrateur ; montants relus en base ; pièces émises figées ; entrées des journaux
// et qui peut les lire. Tests seuls (cadrage du lot D1a-5d, version 3 du 02-11-2026, contrôlé par le
// controleur-coherence et publié sur #427, sections 3, 4.1 à 4.7, 7, 8 et 9 ; avenant au cadrage du lot D1a pour D1a-5,
// version 2 ; cadrage du lot D1a, version 3 du 01-11-2026).
//
// Tests seuls : ce fichier enregistre le comportement actuel, sans rien corriger. Il reprend les outils, les comptes, le
// jeu de données et la table des routes de D1a-1, l'outil de remise en état de D1a-5a, les outils de lecture des
// journaux de D1a-5c (journaux.mjs, avec l'option `pieces` de nommerEntree), et pose le module partagé de relecture des
// montants (matrice-droits/montants-ecritures.mjs), que D1a-5d-2 et D1a-5d-3 reprendront. Il enregistre :
//  - §4.1 : chaque route des factures, des avoirs et des règlements (toutes réservées à l'administration, aucune en
//    /api/v1), jouée un à un par SA, AD et AD-COM, avec ses cas admis et ses refus ; les écritures indirectes jouées avec
//    le constat des pièces figées (société, client renommé, mentions légales, règles comptables, prix d'une main
//    d'œuvre), par SA et AD, dont seules la ligne « écrit (tables) » et ce constat sont gardés ;
//  - §4.2 : les comptes refusés à l'entrée (12, puis 11 depuis AT-3) rejoués avec chaque corps de SA sur ces routes, en lots
//    (une empreinte par lot), un lot qui écrit étant rejoué un à un (empreinte après chaque cas, entrées nommées), comme en
//    D1a-5b ; depuis AT-3, l'assistante technique, admise sur une partie de ces routes pour les pièces de son poste, rejoue
//    chaque cas de SA un à un, avec son attendu et la relecture des montants de ses écritures admises ;
//  - §4.3 : après chaque cas, le constat des pièces émises figées (pièce, lignes, ventilation, écritures, règlements et
//    parts comparés à l'instantané, changements de statut nommés) ;
//  - §4.4 : chaque montant écrit relu en base, comparé à l'attendu écrit en dur (lecture écartée en commentaire, test
//    témoin), et pour chaque refus les montants relus inchangés ; le détail des entrées de règlement comparé à la base ;
//  - §4.6 : chaque entrée nouvelle (journal de la pièce, envois) lue par SA, AD, l'auteur hors administration et le
//    directeur, refusé de ces deux routes de lecture.
// Une ligne d'écriture : compte, route, cible, contexte (« défaut, corps <nom> »), réponse (code, et message exact d'un
// refus, montant cité normalisé en « <montant> »), « écrit (tables) » ou « inchangé », puis « entrées : … » ou « aucune
// entrée », le constat des pièces figées et celui des montants. Une ligne de lecture : comme en D1a-5c. Jamais un montant
// (garde lignesAvecMontant d'outils.mjs, options `journaux` et `comptesAChiffre`). Le tout est comparé au caractère près
// à server/tests/matrice-droits/factures.txt.
//
// Rôle PostgreSQL : comme D1a-5a à D1a-5c, la remise pose session_replication_role ; si le rôle de TEST_DATABASE_URL ne
// le peut pas, le test « rôle PostgreSQL » échoue avec un message clair, chacun des autres le cite, et aucune base n'est
// créée. Sans TEST_DATABASE_URL, le fichier s'annonce ignoré comme les autres fichiers de la matrice : un SKIP n'est pas
// une réussite. Ce fichier crée sa propre base jetable (iris_test_matrice_factures_<hex>), la migre, la sert à
// l'application, puis la supprime.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after, before, describe, mock } from 'node:test';
import { join } from 'node:path';
import {
  DOSSIER_MATRICES, EMAIL_SECOURS, JETON_SECOURS, SANS_CIBLE, SEPARATEUR, appeler, baseJetable, chargerApplication,
  comparerAvecReference, enParallele, formaterReponse, ligneMatrice, lignesAvecMontant, lireReference, tablesChangees,
  tablesDeLaBase,
} from './matrice-droits/outils.mjs';
import { COMPTES_JOUES, creerComptes } from './matrice-droits/comptes.mjs';
import { FAMILLES, SOCIETE, cibleDe, construireJeuDeDonnees, jourSociete, joursDuMoment } from './matrice-droits/donnees.mjs';
import { creerRemiseEnEtat, exigerRoleReplication } from './matrice-droits/remise-en-etat.mjs';
import { entreesNouvelles, lireVisibilite, nommerEntree, ouvrirConnexionLecture } from './matrice-droits/journaux.mjs';
import {
  MESSAGES_SANS_MONTANT, constatPiecesFigees, etatsMontants, memeValeur, montantsChanges, normaliserMontants, nouveauxReglements,
  nouvellesPieces, pourLaGarde, relirePiece,
} from './matrice-droits/montants-ecritures.mjs';

const TITRE = 'Lot D1a-5d-1 : factures, avoirs et règlements, écritures réelles et refus, comptes hors administration rejoués avec un corps valide, montants relus en base, pièces émises figées, entrées des journaux et qui peut les lire';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const REFERENCE = join(DOSSIER_MATRICES, 'factures.txt');
const SA = 'SA';
// Le directeur en fait partie depuis le lot « Directeur aligné sur l'administration » (décision de Nelson du 24-10-2026, point 14).
const ADMINISTRATION = ['SA', 'AD', 'AD-COM', 'DIR'];
// Lot « Assistante technique », PR AT-3 (cadrage AT-3 v2 ; T6 du contrôle de cohérence de mode 1 ; décisions de Nelson du
// 24-10-2026, points 27, 30 et 33, réponse 6 du 06-11-2026, réponses 1 et 2 du 09-11-2026) : l'assistante technique entre sur la
// création d'un brouillon, l'émission, l'envoi et la facture au temps passé (requireGestionFactures), sur les seules pièces de son
// poste (Facture.creeParType) ; avoirs, annulation, règlements et « réglée » à la main restent à l'administration. Elle rejoue
// chaque cas de SA, un à un (elle écrit), avec son attendu (attenduAssistante, plus bas) et la relecture des montants de ses
// écritures admises.
// PR AT-4 (cadrage AT-4 v2, § 1 ; réponse 1 du 09-11-2026, « Partiels et annulation (Recommandé) ») : l'avoir partiel et
// l'annulation s'ouvrent à elle sur les pièces de son poste (requireGestionFactures) ; les cas de SA portent sur des pièces de
// l'administration, qui lui répondent 404, sans écriture, avant tout refus propre à la pièce (taux absent compris). Les sept
// autres types reçoivent le refus de requireGestionFactures. Ses avoirs et annulations admis, et leurs montants, sont éprouvés
// par assistante-technique-avoirs.test.mjs. Règlements et « réglée » à la main restent à l'administration.
const ASSISTANTE = 'AT';
// Sous-lot K-1b-1 (cadrage v4.1, § 3.2, table des routes : gardes requireGestionContratsRecurrents et requireGestionFactures) :
// la création de la facture d'une échéance d'un contrat récurrent lui est ouverte comme la facture au temps passé.
const ROUTE_FACTURE_ECHEANCE = 'POST /api/contrats-recurrents/:id/echeances/:periodeDebut/facture';
// Lot K-3a-3a (réponses de Nelson du 23-12-2026, « Une facture unique à la date d'effet » et « Aussi pendant une reconduction ») :
// la création de la facture de l'engagement restant jusqu'au terme a les gardes de la facture d'une échéance
// (requireGestionContratsRecurrents et requireGestionFactures), et s'ouvre comme elle à l'assistante technique (choix par défaut,
// à confirmer).
const ROUTE_FACTURE_ENGAGEMENT = 'POST /api/contrats-recurrents/:id/engagement-restant/facture';
const ROUTES_OUVERTES_AT3 = [
  'POST /api/factures', 'POST /api/factures/:id/emettre', 'POST /api/factures/:id/envois', 'POST /api/interventions/:id/facture-temps-passe',
  'POST /api/factures/:id/annuler', 'POST /api/factures/:id/avoirs', ROUTE_FACTURE_ECHEANCE, ROUTE_FACTURE_ENGAGEMENT,
];
// Les 11 autres comptes, refusés à l'entrée de chaque route des factures (entrees.txt, vérifié par le test de couverture), au
// message de la garde de la route.
const REFUSES = COMPTES_JOUES.filter((c) => !ADMINISTRATION.includes(c) && c !== ASSISTANTE);
const REFUS_ADMINISTRATION_ENTREE = '403 « Accès réservé aux administrateurs »';
const refusEntree = (route) => (ROUTES_OUVERTES_AT3.includes(route) ? '403 « Accès réservé à l’administration et à l’assistante technique. »' : REFUS_ADMINISTRATION_ENTREE);
const DESTINATAIRE = 'contact-matrice@iris.test';
// Routes de la section 4.1 du cadrage (factures/routes.ts, factures/routesTempsPasse.ts, reglements/routes.ts).
const ROUTES_DES_FACTURES = [
  'POST /api/factures', 'POST /api/factures/:id/emettre', 'POST /api/factures/:id/regler', 'POST /api/factures/:id/annuler',
  'POST /api/factures/:id/avoirs', 'POST /api/factures/:id/envois', 'POST /api/interventions/:id/facture-temps-passe',
  'POST /api/reglements', 'POST /api/reglements/:id/contrepasser',
  // K-1b-1 : création du brouillon de la facture d'une échéance (contratsRecurrents/facturation.ts), réservée à D1a-5d par
  // matrice-droits-ecritures-modifications.test.mjs.
  ROUTE_FACTURE_ECHEANCE,
  // K-3a-3a : création du brouillon de la facture de l'engagement restant (contratsRecurrents/engagementRestant.ts), réservée
  // à D1a-5d de même.
  ROUTE_FACTURE_ENGAGEMENT,
];
// Constats des montants (cadrage §3 et §4.4), sans chiffre.
const MONTANTS_INCHANGES = 'montants inchangés en base';
const CONSTATS_CONFORMES = {
  creation: 'montants de la pièce créée relus en base conformes',
  emission: 'écritures et montants de la pièce relus en base conformes',
  annulation: 'avoir total égal à la facture, écritures inversées relues en base conformes',
  avoir: 'montants et écritures de l’avoir relus en base conformes',
  reglement: 'montant, parts, reste dû et statuts relus en base conformes ; montants journalisés identiques',
  contrepassation: 'montant et parts inchangés, reste dû et statuts relus en base conformes ; montants journalisés identiques',
};
// Constat d'un écart, par genre, suivi des champs qui diffèrent (aucun chiffre).
const CONSTATS_ECART = {
  creation: 'montants de la pièce créée différents de l’attendu', emission: 'écritures ou montants de la pièce différents de l’attendu',
  annulation: 'avoir total différent de l’attendu', avoir: 'montants ou écritures de l’avoir différents de l’attendu',
  reglement: 'règlement relu différent de l’attendu', contrepassation: 'règlement relu différent de l’attendu',
};

// --- Montants envoyés et attendus (cadrage §4.4) ---
// Chaque valeur envoyée est choisie pour qu'une autre lecture plausible de la règle donne un autre résultat ; l'attendu
// est écrit en dur, la lecture écartée en commentaire, et le test « témoin des montants » le recalcule en décimal exact
// et vérifie que chaque lecture écartée en diffère. Comptes du paramétrage (donnees.mjs) : 411000 clients, 706000
// prestations, 707000 articles, 445710 TVA à 20 % ; 445711 TVA à 5,5 %, posé par ce fichier.
const LIGNE_A = { designation: 'TEST Ligne A de la matrice des factures', nature: 'PRESTATION', quantite: 1.5, prixUnitaireHt: 0.35, tauxTva: 20 };
const LIGNE_B = { designation: 'TEST Ligne B de la matrice des factures', nature: 'ARTICLE', quantite: 1.5, prixUnitaireHt: 0.35, tauxTva: 20 };
const LIGNE_C = { designation: 'TEST Ligne C de la matrice des factures', nature: 'PRESTATION', quantite: 3, prixUnitaireHt: 33.33, tauxTva: 5.5 };
const ligneAttendue = (ligne, totalHt, totalTtc) => ({ nature: ligne.nature, quantite: ligne.quantite, prixUnitaireHt: ligne.prixUnitaireHt, tauxTva: ligne.tauxTva, totalHt, totalTtc });
const MONTANTS = {
  lignes: [LIGNE_A, LIGNE_B, LIGNE_C],
  // Facture à trois lignes et deux taux :
  //  - ligne A : 1,5 × 0,35 = 0,525, arrondi à 0,53 (moitié vers le haut, exacte) ; un calcul flottant (0,52499…) ou
  //    l'arrondi au pair donnerait 0,52 ; TTC de ligne 0,636, arrondi à 0,64 ;
  //  - ligne B : même calcul, nature article (707 aux écritures) ;
  //  - ligne C : 3 × 33,33 = 99,99 ; TTC de ligne 105,48945, arrondi à 105,49 ;
  //  - ventilation à 20 % sur la base cumulée 1,06 : TVA 0,212, arrondie à 0,21 ; ligne par ligne, 0,11 + 0,11 = 0,22 ;
  //  - ventilation à 5,5 % : TVA 5,49945, arrondie à 5,50 ; un taux recopié à 5 ou 6 % donnerait 5,00 ou 6,00 ;
  //  - totaux : HT 101,05 ; TVA 5,71 ; TTC 106,76 ; la somme des TTC de ligne donnerait 106,77.
  factureDeuxTaux: {
    type: 'FACTURE', statut: 'BROUILLON', totalHt: 101.05, totalTva: 5.71, totalTtc: 106.76,
    lignes: [ligneAttendue(LIGNE_A, 0.53, 0.64), ligneAttendue(LIGNE_B, 0.53, 0.64), ligneAttendue(LIGNE_C, 99.99, 105.49)],
    ventilation: [[5.5, 99.99, 5.5, 105.49], [20, 1.06, 0.21, 1.27]],
  },
  // Écritures de l'émission : 411 débit du TTC ; 706 crédit des prestations (0,53 + 99,99 = 100,52) ; 707 crédit des
  // articles (0,53) ; TVA par taux. Lectures écartées : nature mal ventilée (706 crédit 101,05, sans 707) ; TVA par ligne
  // (0,22 au crédit de 445710).
  ecrituresEmission: [['CLIENT', '411000', 106.76, 0], ['TVA:20', '445710', 0, 0.21], ['TVA:5.5', '445711', 0, 5.5], ['VENTE_ARTICLE', '707000', 0, 0.53], ['VENTE_PRESTATION', '706000', 0, 100.52]],
  // Avoir total de facture-emise-non-reglee (200 HT à 20 %) : égal à la facture, écritures inversées. Lecture écartée :
  // écritures recopiées sans inversion (411 au débit).
  avoirTotal: {
    type: 'AVOIR', statut: 'EMISE', totalHt: 200, totalTva: 40, totalTtc: 240,
    lignes: [{ nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 200, tauxTva: 20, totalHt: 200, totalTtc: 240 }],
    ventilation: [[20, 200, 40, 240]],
    ecritures: [['CLIENT', '411000', 0, 240], ['TVA:20', '445710', 40, 0], ['VENTE_PRESTATION', '706000', 200, 0]],
  },
  // Ligne d'avoir partiel : 1,5 × 0,35 = 0,53 HT, TTC de ligne 0,64.
  ligneAvoir: { designation: 'TEST Avoir partiel de la matrice des factures', nature: 'PRESTATION', quantite: 1.5, prixUnitaireHt: 0.35, tauxTva: 20 },
  // Avoir partiel sur facture-avoir-partiel, dont un premier avoir de 0,53 HT (TVA 0,11) existe : base d'avoirs cumulée
  // 1,06, TVA 0,212 arrondie à 0,21, moins 0,11 déjà créditée : 0,10 ; TTC 0,63. Lecture écartée : TVA de l'avoir seul,
  // 0,106 arrondie à 0,11 (TTC 0,64).
  avoirApresAvoir: {
    type: 'AVOIR', statut: 'EMISE', totalHt: 0.53, totalTva: 0.1, totalTtc: 0.63,
    lignes: [{ nature: 'PRESTATION', quantite: 1.5, prixUnitaireHt: 0.35, tauxTva: 20, totalHt: 0.53, totalTtc: 0.64 }],
    ventilation: [[20, 0.53, 0.1, 0.63]],
    ecritures: [['CLIENT', '411000', 0, 0.63], ['TVA:20', '445710', 0.1, 0], ['VENTE_PRESTATION', '706000', 0.53, 0]],
  },
  // Même ligne sur une facture sans avoir (facture-emise, facture-reglee) : TVA 0,11, TTC 0,64. Ici, la TVA de la base
  // cumulée et celle de l'avoir seul coïncident : ce cas ne départage pas cette lecture, que départage le précédent.
  avoirSeul: {
    type: 'AVOIR', statut: 'EMISE', totalHt: 0.53, totalTva: 0.11, totalTtc: 0.64,
    lignes: [{ nature: 'PRESTATION', quantite: 1.5, prixUnitaireHt: 0.35, tauxTva: 20, totalHt: 0.53, totalTtc: 0.64 }],
    ventilation: [[20, 0.53, 0.11, 0.64]],
    ecritures: [['CLIENT', '411000', 0, 0.64], ['TVA:20', '445710', 0.11, 0], ['VENTE_PRESTATION', '706000', 0.53, 0]],
  },
  // Règlements de facture-emise : 120 TTC, réglée de 50 par le jeu de données, reste 70.
  //  - 69,99 : reste dû 0,01, la facture reste émise ; un arrondi à l'euro (70) la ferait passer réglée ;
  //  - 70,00 : reste dû nul, réglée ;
  //  - 70,01 : surplus admis (décision de Nelson du 17-10-2026, reglements/routes.ts:100), réglée, trop-perçu 0,01 ; un
  //    refus du surplus laisserait la facture émise, sans règlement.
  reglementPartiel: 69.99, reglementSolde: 70, reglementSurplus: 70.01,
  // Deux factures : 70,00 sur facture-emise (soldée) et 239,99 sur facture-emise-non-reglee (240 TTC, reste 0,01). Une
  // part appliquée à la mauvaise facture, ou le total appliqué à chacune, changerait les deux restes et statuts.
  reglementDeuxFactures: [70, 239.99],
  // Surplus sur la première tant que la seconde reste due (409, règle de #155 confirmée par Nelson le 30-11-2026, « Surplus d’un
  // reglement, A », reglements/routes.ts:104-106 et :115 ; garantie aussi par la base, migration 20261130210000).
  reglementSurplusEtDue: [70.01, 239.99],
  // Facture d'un client désactivé (40 HT, 48 TTC) : 47,99, reste 0,01, émise ; un arrondi à l'euro la solderait.
  reglementClientDesactive: 47.99,
  // Facture au temps passé : 2,75 h saisies, minimum figé de 60 minutes, pas de 45 minutes, prix figé du devis 61,70 :
  // 165 minutes, au-delà du minimum de 105 minutes, trois tranches de 45 commencées, soit 195 minutes, 3,25 h ;
  // 3,25 × 61,70 = 200,525, arrondi à 200,53 (TVA 40,106 arrondie à 40,11 ; TTC 240,64, ligne et ventilation comprises).
  // Lectures écartées : arrondi au pair, 200,52 ; sans le pas (2,75 h), 169,68 ; au pas le plus proche, minimum ignoré (180
  // minutes, 3 h), 185,10 ; au pas le plus proche au-delà du minimum (105 minutes au-delà des 60, 2,33 tranches de 45 ramenées
  // à 2, soit 150 minutes, 2,5 h), 154,25 (#676, N3 de l'audit des montants de #675) ; minimum ignoré (quatre tranches de 45 dès
  // la première minute, 180 minutes), 185,10 ; prix de la main d'œuvre du catalogue, changé à 99,99 après la signature : 324,97.
  // Lot Z (réponse de Nelson du 23-11-2026, « les heures sur une intervention Passe au quart d'heure ») : les heures d'une
  // intervention se saisissent au quart d'heure ; 1,1 h (au pas de 15 minutes) y est refusé. Avec un pas de 15 minutes, des
  // saisies au quart d'heure tombent toujours sur le pas : l'arrondi au pas au-delà du minimum n'y joue plus. Le devis porte
  // donc un pas de 45 minutes, le seul des pas où l'arrondi au pas joue encore (30, 45 ou 60 minutes) qui, à 61,70 € l'heure,
  // donne un demi-centime (un pas de 30 ou de 60 minutes donne des demi-heures, au centime exact ; le pas de 15 minutes en donne
  // aussi, 1,25 h × 61,70 € = 77,125 €, mais l'arrondi au pas n'y joue plus : #676, N2), si bien que l'arrondi au pair reste
  // départagé ; 2,75 h départage en plus le minimum de 60 minutes, que 1,1 h ne départageait pas.
  // Réglages de la société changés après la signature (pas de 60 minutes, minimum de 120 minutes) : la facture garde le
  // pas et le minimum figés sur le devis. Lectures écartées : pas du jour, 60 + 2 × 60 minutes, 3 h, 185,10 ; minimum du
  // jour, 120 + 45 minutes, 2,75 h, 169,68.
  tempsPasse: { heures: 2.75, prixDevis: 61.7, prixApresSignature: 99.99, minimumMinutes: 60, pasMinutes: 45, totalHtAutre: 200.52, pasApresSignature: 60, minimumApresSignature: 120 },
  factureTempsPasse: {
    type: 'FACTURE', statut: 'BROUILLON', totalHt: 200.53, totalTva: 40.11, totalTtc: 240.64,
    lignes: [{ nature: 'PRESTATION', quantite: 3.25, prixUnitaireHt: 61.7, tauxTva: 20, totalHt: 200.53, totalTtc: 240.64 }],
    ventilation: [[20, 200.53, 40.11, 240.64]],
  },
  // Facture d'une échéance d'un contrat récurrent (K-1b-1 ; cadrage v4.1, § 3.2) : abonnement mensuel à échoir, une ligne de
  // 1,5 × 8,35 € HT par mois à 20 %, sur le mois entier qui précède le mois du jeu : 12,525, arrondi à 12,53 (moitié vers le
  // haut, exact) ; TVA 2,506 arrondie à 2,51 ; TTC 15,036 arrondi à 15,04 (ligne et ventilation).
  // Lectures écartées : arrondi au pair, troncature et calcul flottant (1,5 × 8,35 = 12,524999… en binaire), 12,52 ; quantité
  // entière (8,35 ou 16,70). Ligne de facture : quantité 1, prix unitaire égal au montant de l'échéance (cadrage v4.1, § 3.2,
  // l. 491 : « quantite = 1, prixUnitaireHt = montantHt ») ; écarte la recopie de la quantité 1,5 et du prix 8,35 du contrat.
  // Échéance figée : base 12,53, remise nulle (abonnement mensuel), net 12,53, copies de la quantité et du prix du contrat,
  // sans régularisation ni prix annuel. Le total attendu 12,52 (l'arrondi au pair) est refusé (409, rien d'écrit).
  echeance: { quantite: 1.5, prixUnitaireHt: 8.35, totalHtAuPair: 12.52 },
  factureEcheance: {
    type: 'FACTURE', statut: 'BROUILLON', totalHt: 12.53, totalTva: 2.51, totalTtc: 15.04,
    lignes: [{ nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 12.53, tauxTva: 20, totalHt: 12.53, totalTtc: 15.04 }],
    ventilation: [[20, 12.53, 2.51, 15.04]],
  },
  echeancesFigees: [[12.53, 0, 12.53, 1.5, 8.35, false, null]],
  // Facture de l'engagement restant jusqu'au terme (K-3a-3a ; réponses de Nelson du 23-12-2026, « Une facture unique à la date
  // d'effet » ; calcul période par période, option c1, choix par défaut, à confirmer) : abonnement mensuel à échoir du 01-01-2025,
  // 24 mois sans reconduction (terme le 31-12-2026), préavis nul, même ligne de 1,5 × 8,35 € HT par mois à 20 % ; résiliation à
  // l'initiative du client, ordinaire, à effet du 15-06-2025 (dernier jour du service), jusqu'au terme ; juin raccourci au 15
  // facturé en brouillon (12,525 × 15/30 = 6,2625, arrondi à 6,26). Engagement restant : juin entier (12,525, arrondi à 12,53)
  // moins le facturé (6,26), 6,27 ; dix-huit mois entiers de juillet 2025 à décembre 2026, 18 × 12,53 = 225,54 ; HT 231,81 ; TVA
  // 46,362 arrondie à 46,36 ; TTC 278,172 arrondi à 278,17 (ligne et ventilation).
  // Lectures écartées : d'un seul tenant (12,525 × 18,5 = 231,7125), 231,71 ; part de juin au prorata, arrondie seule (6,26),
  // 231,80 ; mois arrondis au pair, tronqués ou en flottant (12,52), 231,62 ; part de juin au prorata, date d'effet comprise (16
  // jours, 6,68), 232,22 ; un mois de trop (terme au 31-01-2027), 244,34. Ligne de facture : quantité 1, prix unitaire égal au HT
  // (écarte la recopie de la quantité 1,5 et du prix 8,35 du contrat). Registre : une ligne, du lendemain de l'effet au terme, base
  // et net 231,81, remise nulle, copies de la quantité et du prix du contrat. Le total attendu 231,80 est refusé (409, rien
  // d'écrit).
  engagement: { debut: '01-01-2025', demande: '01-06-2025', effet: '15-06-2025', juinFacture: 6.26, totalHtPartSeule: 231.8 },
  factureEngagement: {
    type: 'FACTURE', statut: 'BROUILLON', totalHt: 231.81, totalTva: 46.36, totalTtc: 278.17,
    lignes: [{ nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 231.81, tauxTva: 20, totalHt: 231.81, totalTtc: 278.17 }],
    ventilation: [[20, 231.81, 46.36, 278.17]],
  },
  registreEngagement: [[231.81, 0, 231.81, 1.5, 8.35, '2025-06-16', '2026-12-31']],
  // Montants HT des cibles propres (une ligne à 20 %) : distincts entre eux et de ceux du jeu de données (10, 100, 80), pour
  // qu'une valeur existante relue à tort ne passe pas.
  cibles: { emiseNonReglee: 200, reglee: 50, annulee: 30, avoirPartiel: 300, soldeeParAvoir: 20, autreClient: 45, clientDesactive: 40 },
  // Prix de la main d'œuvre du temps passé, changé par une écriture indirecte (copie figée : aucune pièce ne change).
  prixMainOeuvreChange: 88.88,
};

// --- Calcul décimal exact du témoin, indépendant de l'application ---
// Unités entières (BigInt) et arrondi « moitié vers le haut » des montants positifs.
const enUnites = (valeur, decimales) => {
  const [entier, fraction = ''] = String(valeur).split('.');
  return BigInt(entier) * 10n ** BigInt(decimales) + BigInt(fraction.padEnd(decimales, '0').slice(0, decimales) || '0');
};
const auCentime = (unites, diviseur) => (unites + diviseur / 2n) / diviseur;
const exact = {
  ligneHt: (quantite, prix) => auCentime(enUnites(quantite, 3) * enUnites(prix, 2), 1000n),
  tva: (baseCentimes, taux) => auCentime(baseCentimes * enUnites(taux, 3), 100000n),
  ttcLigne: (htCentimes, taux) => auCentime(htCentimes * (100000n + enUnites(taux, 3)), 100000n),
  euros: (centimes) => Number(centimes) / 100,
};
// Arrondi au pair d'un nombre de demi-centimes exact (lecture écartée).
const arrondiAuPair = (millemes) => { const q = millemes / 10n; const r = millemes % 10n; return r > 5n || (r === 5n && q % 2n === 1n) ? q + 1n : q; };
// Mise en forme d'un montant comme l'application (formatMontantFacture, factures/metier.ts), recopiée ici, et non
// importée de dist, pour que le détail d'une entrée de journal soit comparé à la base par un outil indépendant.
const enEuros = (valeur) => `${Number(valeur).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const soldeTexte = (reste) => (reste < 0 ? `trop-perçu ${enEuros(-reste)}` : `reste dû ${enEuros(reste)}`);
const somme = (montants) => montants.reduce((s, m) => s + Math.round(m * 100), 0) / 100;

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const base = baseJetable(TEST_DATABASE_URL, 'factures');
    let appli; let remise; let lecture;
    let refusRole = null;
    const PREPARATION_INTERROMPUE = 'Préparation interrompue : le contrôle du rôle PostgreSQL de TEST_DATABASE_URL a échoué (voir le test « rôle PostgreSQL » : rôle sans session_replication_role, ou serveur injoignable).';
    const testPrepare = (titre, corps) => test(titre, async (t) => {
      if (refusRole) assert.fail(PREPARATION_INTERROMPUE);
      return corps(t);
    });
    let comptes = {};
    const jetons = {};
    const noms = new Map();
    const d = {};
    // Pièces et règlements suivis (identifiant → nom de la cible) : ceux du jeu de données et les cibles propres. Ils
    // nomment la pièce d'une entrée JournalFacture (option `pieces` de nommerEntree) et le constat des pièces figées.
    const suivis = new Map();
    const idDe = (nom) => {
      const trouve = [...suivis].find(([, n]) => n === nom);
      assert.ok(trouve, `pièce ou règlement inconnu : ${nom}`);
      return trouve[0];
    };
    // L'export CSV du journal d'administration n'est pas lu par 5d-1 (cadrage §4.6 ; sa garde, T1 de #457, vient en 5d-2) :
    // aucune route des factures n'écrit dans ce journal, et une entrée qui y apparaîtrait ferait échouer lireVisibilite
    // avec un message clair (« export CSV de référence absent »).
    const exportsReference = {};
    const lignes = [];
    const cas = [];
    const chiffres = { unAUn: 0, lots: 0, refusEnLots: 0, lotsRejoues: [], lectures: 0, remises: 0, montants: 0 };
    const diagnostics = [];
    // Réponses hors droits relevées en jouant (500 et autres), enregistrées telles quelles, pour #426 (cadrage §3).
    const horsDroits = [];

    const api = async (compte, methode, chemin, corps, statut = 200) => {
      const res = await appeler(appli.adresse, methode, chemin, { jeton: jetons[compte], corps: methode === 'GET' ? undefined : corps });
      const admis = Array.isArray(statut) ? statut : [statut];
      assert.ok(admis.includes(res.status), `${methode} ${chemin} (${compte}) : ${res.status} ${JSON.stringify(res.body)?.slice(0, 400)}`);
      return res.body;
    };
    const id = (famille, nom) => cibleDe(famille, nom).ids.id;

    // --- Relectures (cadrage §3 et §4.4) ---
    // Écarts d'une pièce relue à l'attendu : noms des champs qui diffèrent (aucun chiffre).
    const ecartsPiece = (piece, attendu) => {
      if (!piece) return ['pièce introuvable'];
      const ecarts = [];
      for (const [champ, valeur] of Object.entries(attendu)) {
        if (champ === 'lignes') {
          const lues = piece.lignes.map((l) => Object.fromEntries(Object.keys(valeur[0] ?? {}).map((k) => [k, l[k]])));
          if (!memeValeur(lues, valeur)) ecarts.push('lignes');
        } else if (!memeValeur(piece[champ], valeur)) ecarts.push(champ === 'ecritures' ? 'écritures' : champ);
      }
      return ecarts;
    };
    const autresMontants = async (exclus, quoi) => {
      const tables = await montantsChanges(lecture, exclus);
      return tables.length ? [`montants changés hors ${quoi} : ${tables.join(', ')}`] : [];
    };
    const constat = (genre, ecarts, autres) => [ecarts.length ? `${CONSTATS_ECART[genre]} : ${ecarts.join(', ')}` : CONSTATS_CONFORMES[genre], ...autres].join(' ; ');
    // Soldes relus en base, indépendamment de l'application : TTC, moins les avoirs non brouillons, moins les parts des
    // règlements non contre-passés.
    const soldes = async (ids) => {
      const { rows } = await lecture.query(`SELECT f.id, f.statut,
          f."totalTtc" - coalesce((SELECT sum(a."totalTtc") FROM public."Facture" a WHERE a."factureOrigineId" = f.id AND a.type = 'AVOIR' AND a.statut <> 'BROUILLON'), 0)
            - coalesce((SELECT sum(p.montant) FROM public."AffectationReglement" p JOIN public."Reglement" r ON r.id = p."reglementId" WHERE p."factureId" = f.id AND r.statut = 'ENREGISTRE'), 0) AS reste,
          coalesce((SELECT sum(p.montant) FROM public."AffectationReglement" p JOIN public."Reglement" r ON r.id = p."reglementId" WHERE p."factureId" = f.id AND r.statut = 'ENREGISTRE'), 0) AS regle
        FROM public."Facture" f WHERE f.id = ANY($1::text[])`, [ids]);
      return new Map(rows.map((r) => [r.id, { statut: r.statut, reste: Number(r.reste), regle: Number(r.regle) }]));
    };
    const lireReglement = async (reglementId) => {
      const { rows: [r] } = await lecture.query('SELECT montant, statut FROM public."Reglement" WHERE id = $1', [reglementId]);
      const parts = (await lecture.query('SELECT "factureId", montant FROM public."AffectationReglement" WHERE "reglementId" = $1', [reglementId])).rows;
      return r ? { montant: Number(r.montant), statut: r.statut, parts: new Map(parts.map((p) => [p.factureId, Number(p.montant)])) } : null;
    };
    // Règlement créé ou contre-passé : montant, parts, statut, reste dû et statut des factures, et le détail de chaque
    // entrée qui porte un montant (REGLEMENT_AFFECTE, REGLEMENT_CONTREPASSE, REGLEMENT, RETOUR_EMISE), comparé à la base
    // (cadrage §4.4, dernier alinéa) sans entrer dans la référence.
    const constatReglement = async (m, entrees) => {
      const ecarts = [];
      const [nouveau, ...autres] = await nouveauxReglements(lecture);
      const reglementId = m.genre === 'reglement' ? nouveau?.id : idDe(m.reglement);
      if (m.genre === 'reglement' && (!nouveau || autres.length)) return `règlements créés : ${nouveau ? 'plusieurs' : 'aucun'}`;
      const r = await lireReglement(reglementId);
      if (!memeValeur(r.montant, m.montant)) ecarts.push('montant du règlement');
      if (r.statut !== (m.genre === 'reglement' ? 'ENREGISTRE' : 'CONTREPASSE')) ecarts.push('statut du règlement');
      const parts = [...r.parts].map(([factureId, montant]) => [suivis.get(factureId) ?? 'autre pièce', montant]).sort(([a], [b]) => (a < b ? -1 : 1));
      if (!memeValeur(parts, [...m.parts].sort(([a], [b]) => (a < b ? -1 : 1)))) ecarts.push('parts');
      const lus = await soldes(m.restes.map(([nom]) => idDe(nom)));
      for (const [nom, reste] of m.restes) if (!memeValeur(lus.get(idDe(nom))?.reste, reste)) ecarts.push(`reste dû de ${nom}`);
      for (const [nom, statut] of m.statuts) if (lus.get(idDe(nom))?.statut !== statut) ecarts.push(`statut de ${nom}`);
      // Entrées du journal de la pièce : une par part (affectation ou contre-passation), et une par changement de statut.
      const action = m.genre === 'reglement' ? 'REGLEMENT_AFFECTE' : 'REGLEMENT_CONTREPASSE';
      const journal = entrees.filter((e) => e.table === 'JournalFacture');
      for (const [factureId, part] of r.parts) {
        const nom = suivis.get(factureId) ?? 'autre pièce';
        const solde = lus.get(factureId) ?? (await soldes([factureId])).get(factureId);
        const entree = journal.find((e) => e.ligne.factureId === factureId && e.ligne.action === action);
        if (!entree) { ecarts.push(`entrée ${action} absente pour ${nom}`); continue; }
        const detail = String(entree.ligne.detail ?? '');
        const attendu = action === 'REGLEMENT_AFFECTE'
          ? detail.endsWith(`: ${enEuros(part)} affectés ; ${soldeTexte(solde.reste)}`)
          : detail.includes(` de ${enEuros(r.montant)} : « `) && detail.endsWith(` ; ${enEuros(part)} retirés ; ${soldeTexte(solde.reste)}`);
        if (!attendu) ecarts.push(`montant journalisé différent de la base : ${action} de ${nom}`);
      }
      for (const e of journal.filter((x) => ['REGLEMENT', 'RETOUR_EMISE'].includes(x.ligne.action))) {
        const solde = lus.get(e.ligne.factureId) ?? (await soldes([e.ligne.factureId])).get(e.ligne.factureId);
        if (!String(e.ligne.detail ?? '').endsWith(`: réglé ${enEuros(solde.regle)}, ${soldeTexte(solde.reste)}`)) ecarts.push(`montant journalisé différent de la base : ${e.ligne.action} de ${suivis.get(e.ligne.factureId) ?? 'autre pièce'}`);
      }
      const hors = await autresMontants(m.genre === 'reglement' ? { reglements: [reglementId] } : {}, 'du règlement');
      return constat(m.genre, ecarts, hors);
    };
    // Constat des montants d'un cas : relecture propre au cas pour une écriture admise, montants inchangés sinon.
    const constaterMontants = async (c, res, entrees) => {
      chiffres.montants += 1;
      const m = c.montant;
      if (!m || res.status < 200 || res.status >= 300) {
        const tables = await montantsChanges(lecture);
        return tables.length ? `montants changés en base : ${tables.join(', ')}` : MONTANTS_INCHANGES;
      }
      if (m.genre === 'reglement' || m.genre === 'contrepassation') return constatReglement(m, entrees);
      const nouvelles = await nouvellesPieces(lecture);
      if (m.genre === 'emission') {
        const cibleId = idDe(c.cible);
        const ecarts = ecartsPiece(await relirePiece(lecture, cibleId), m.attendu);
        return constat('emission', [...ecarts, ...(nouvelles.length ? ['pièce créée'] : [])], await autresMontants({ factures: [cibleId] }, 'de la pièce'));
      }
      if (nouvelles.length !== 1) return `pièces créées : ${nouvelles.length ? 'plusieurs' : 'aucune'}`;
      const [creee] = nouvelles;
      const piece = await relirePiece(lecture, creee.id);
      const ecarts = ecartsPiece(piece, m.attendu);
      if (m.genre === 'annulation') {
        // L'avoir total égale la facture source relue en base (totaux, lignes, ventilation), et ses écritures sont
        // celles de la source, débit et crédit inversés.
        const source = await relirePiece(lecture, idDe(c.cible));
        for (const champ of ['totalHt', 'totalTva', 'totalTtc', 'lignes', 'ventilation']) if (!memeValeur(piece?.[champ], source?.[champ])) ecarts.push(`${champ} différent de la facture`);
        if (!memeValeur(piece?.ecritures, source?.ecritures.map(([cle, compte, debit, credit]) => [cle, compte, credit, debit]))) ecarts.push('écritures non inversées');
        if (piece?.factureOrigineId !== idDe(c.cible)) ecarts.push('facture d’origine');
      }
      if (m.genre === 'avoir' && piece?.factureOrigineId !== idDe(c.cible)) ecarts.push('facture d’origine');
      // Facture au temps passé : les heures saisies et facturées de l'entrée CREATION_BROUILLON (routesTempsPasse.ts:24),
      // comparées à l'attendu.
      if (m.heures) {
        const entree = entrees.find((e) => e.table === 'JournalFacture' && e.ligne.factureId === creee.id && e.ligne.action === 'CREATION_BROUILLON');
        const heures = (h) => h.toLocaleString('fr-FR', { maximumFractionDigits: 3 });
        const detail = String(entree?.ligne.detail ?? '');
        if (!detail.includes(`: ${heures(m.heures.saisies)} h saisies `) || !detail.includes(`, ${heures(m.heures.facturees)} h facturées (`)) ecarts.push('heures journalisées');
      }
      // Facture d'une échéance (K-1b-1) : les échéances figées de la pièce créée (base, remise, net, copies de la quantité et
      // du prix du contrat, régularisation, prix annuel), relues en base et comparées à l'attendu.
      if (m.echeances) {
        const { rows } = await lecture.query('SELECT "montantBaseHt", "remiseHt", "montantHt", quantite, "prixUnitaireHt", regularisation, "prixAnnuelHt" FROM public."EcheanceFacturee" WHERE "factureId" = $1 ORDER BY debut, "contratRecurrentLigneId"', [creee.id]);
        if (!memeValeur(rows.map((e) => [e.montantBaseHt, e.remiseHt, e.montantHt, e.quantite, e.prixUnitaireHt, e.regularisation, e.prixAnnuelHt]), m.echeances)) ecarts.push('échéances figées');
      }
      // Facture de l'engagement restant (K-3a-3a) : le registre de la pièce créée (base, remise, net, copies de la quantité et du
      // prix du contrat, période du lendemain de l'effet au terme), relu en base et comparé à l'attendu.
      if (m.registre) {
        const { rows } = await lecture.query(`SELECT r."montantBaseHt", r."remiseHt", r."montantHt", r.quantite, r."prixUnitaireHt", r.debut::text AS debut, r.fin::text AS fin
          FROM public."EngagementRestantFacture" r JOIN public."ContratRecurrentLigne" l ON l.id = r."contratRecurrentLigneId" WHERE r."factureId" = $1 ORDER BY l.ordre`, [creee.id]);
        if (!memeValeur(rows.map((r) => [r.montantBaseHt, r.remiseHt, r.montantHt, r.quantite, r.prixUnitaireHt, r.debut, r.fin]), m.registre)) ecarts.push('registre de l’engagement restant');
      }
      return constat(m.genre, ecarts, await autresMontants({ factures: [creee.id] }, 'de la pièce'));
    };

    // --- Cas ---
    // { compte, route, cible, contexte, chemin, corps, code (réponse attendue par le cadrage, null si non écrite), montant,
    // indirect (écriture indirecte : ligne « écrit (tables) » et constat des pièces figées seulement) }.
    const ajouter = (compte, route, cible, contexte, chemin, corps, options = {}) => cas.push({ compte, route, cible, contexte, chemin, corps, code: null, ...options });
    // Noms des pièces pour un cas : les pièces suivies, et les pièces créées par le cas (« nouvelle facture », « nouvel
    // avoir »).
    const piecesDuCas = async () => {
      const pieces = new Map(suivis);
      for (const p of await nouvellesPieces(lecture)) pieces.set(p.id, p.type === 'AVOIR' ? 'nouvel avoir' : 'nouvelle facture');
      return pieces;
    };
    const releverHorsDroits = (c, res) => {
      if (res.status >= 500) horsDroits.push(`${c.compte} | ${c.route} | ${c.cible} | ${c.contexte} | ${formaterReponse(res)}`);
    };
    const reponseDe = (res, ecriture) => normaliserMontants(formaterReponse(res, { messageDu400: true, ecriture }));
    const jouer = async (c) => {
      const [methode, chemin] = c.route.split(' ');
      const res = await appeler(appli.adresse, methode, c.chemin, { jeton: jetons[c.compte], corps: c.corps() });
      chiffres.unAUn += 1;
      releverHorsDroits(c, res);
      const apres = await remise.empreinte();
      const changees = tablesChangees(remise.reference, apres);
      const debut = reponseDe(res, changees.length ? `écrit (${changees.join(',')})` : 'inchangé');
      const figees = await constatPiecesFigees(lecture, suivis);
      c.reponse = null;
      if (c.indirect) {
        c.reponse = `${debut} ; ${figees}`;
        lignes.push(ligneMatrice({ compte: c.compte, methode, chemin, cible: c.cible, contexte: c.contexte, reponse: c.reponse }));
      } else {
        const entrees = await entreesNouvelles(lecture);
        const pieces = await piecesDuCas();
        const nomsEntrees = entrees.map((e) => nommerEntree(e, noms, { pieces })).sort();
        assert.equal(new Set(nomsEntrees).size, nomsEntrees.length, `${c.compte} ${c.route} sur ${c.cible} (${c.contexte}) : deux entrées de même nom, que les lignes de lecture ne distingueraient pas (${nomsEntrees.join(' + ')})`);
        const montants = await constaterMontants(c, res, entrees);
        c.reponse = `${debut} ; ${nomsEntrees.length ? `entrées : ${nomsEntrees.join(' + ')}` : 'aucune entrée'} ; ${figees} ; ${montants}`;
        lignes.push(ligneMatrice({ compte: c.compte, methode, chemin, cible: c.cible, contexte: c.contexte, reponse: c.reponse }));
        // Lectures des entrées (cadrage §4.6) : SA, AD, l'auteur hors administration, et le compte refusé de la route.
        const taches = entrees.map((entree) => async () => {
          const nom = `${nommerEntree(entree, noms, { pieces })} ← ${c.compte} ${c.route} sur ${c.cible}`;
          const verdicts = await lireVisibilite({ appeler, adresse: appli.adresse, jetons, entree, auteur: c.compte, exportsReference, entreesDuCas: entrees, nom });
          chiffres.lectures += verdicts.length;
          return verdicts.map((v) => ligneMatrice({ compte: v.lecteur, methode: 'GET', chemin: v.route.slice(4), cible: nom, contexte: c.contexte, reponse: v.verdict }));
        });
        for (const groupe of await enParallele(taches, 4)) lignes.push(...groupe);
        assert.deepEqual(tablesChangees(apres, await remise.empreinte()), [], `${c.compte} ${c.route} sur ${c.cible} : une lecture des journaux a écrit`);
      }
      const aRemettre = remise.changees(apres);
      if (aRemettre.length) { await remise.remettre(aRemettre, `${c.compte} ${c.route}, cible ${c.cible}, contexte ${c.contexte}`); chiffres.remises += 1; }
    };
    // Comptes refusés à l'entrée, rejoués avec chaque corps de SA (cadrage §4.2) : en parallèle, une empreinte par lot
    // de 64 au plus ; un lot qui écrit est remis, puis rejoué un à un (comme D1a-5b), si bien que ses écritures, leurs
    // entrées et leurs lectures se lisent dans le diff.
    const jouerLot = async (route, lot) => {
      const resultats = await enParallele(lot.map((c) => () => appeler(appli.adresse, c.route.split(' ')[0], c.chemin, { jeton: jetons[c.compte], corps: c.corps() })), 8);
      chiffres.lots += 1;
      const changees = remise.changees(await remise.empreinte());
      if (changees.length) {
        chiffres.lotsRejoues.push(`${route} (${changees.join(', ')})`);
        await remise.remettre(changees, `lot des comptes refusés de ${route}`);
        for (const c of lot) await jouer(c);
        return;
      }
      chiffres.refusEnLots += lot.length;
      assert.deepEqual(await entreesNouvelles(lecture), [], `lot des comptes refusés de ${route} : entrée nouvelle sans écriture`);
      const figees = await constatPiecesFigees(lecture, suivis);
      const tables = await montantsChanges(lecture);
      const montants = tables.length ? `montants changés en base : ${tables.join(', ')}` : MONTANTS_INCHANGES;
      lot.forEach((c, i) => {
        releverHorsDroits(c, resultats[i]);
        const [methode, chemin] = c.route.split(' ');
        c.reponse = `${reponseDe(resultats[i], 'inchangé')} ; aucune entrée ; ${figees} ; ${montants}`;
        lignes.push(ligneMatrice({ compte: c.compte, methode, chemin, cible: c.cible, contexte: c.contexte, reponse: c.reponse }));
      });
    };

    before(async () => {
      try {
        await exigerRoleReplication(TEST_DATABASE_URL);
      } catch (erreur) {
        refusRole = erreur;
        return;
      }
      await base.creer();
      appli = await chargerApplication(base);
      const connexion = await appeler(appli.adresse, 'POST', '/api/auth/secours', { corps: { token: JETON_SECOURS } });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      const secours = await appli.prisma.user.findUniqueOrThrow({ where: { email: EMAIL_SECOURS }, select: { id: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN');
      const crees = await creerComptes({
        prisma: appli.prisma, signer: appli.signer, signerAutreSecret: (i) => appli.jwt.sign({ id: i }, 'autre-secret-que-celui-de-l-application'),
        secours: { id: secours.id, jeton: connexion.body.token },
        supprimerCompte: async (i) => {
          const res = await appeler(appli.adresse, 'DELETE', `/api/users/${i}`, { jeton: connexion.body.token });
          assert.equal(res.status, 200, JSON.stringify(res.body));
        },
        rattacherCompte: async (i, responsableHierarchiqueId) => {
          const res = await appeler(appli.adresse, 'PATCH', `/api/users/${i}/responsable-hierarchique`, { jeton: connexion.body.token, corps: { responsableHierarchiqueId } });
          assert.equal(res.status, 200, JSON.stringify(res.body));
        },
      });
      comptes = crees.comptes;
      for (const [cle, compte] of Object.entries(comptes)) { jetons[cle] = compte.jeton; noms.set(compte.id, cle); }
      await construireJeuDeDonnees({ prisma: appli.prisma, api, comptes, donnees: crees.donnees });
      // Jours de la construction des cibles propres ci-dessous, lus ensemble (#700). Les cas, eux, calculent leurs dates au moment
      // où ils sont joués (construireCas).
      Object.assign(d, {
        ...joursDuMoment(),
        clientActif: id('client', 'client-actif'), ficheTech: id('fiche-intervenant', 'fiche-tech'),
      });
      // #700 : « date avant l'émission » est la veille de l'émission de facture-emise, relue en base (date seule, à minuit UTC), et non la
      // veille du jour où le cas est joué : passé minuit après la construction du jeu de données, cette veille-là serait le jour même de
      // l'émission, et le règlement serait admis (201 au lieu de 409).
      const emissionFactureEmise = (await appli.prisma.facture.findUniqueOrThrow({ where: { id: id('facture', 'facture-emise') }, select: { dateEmission: true } })).dateEmission;
      d.veilleEmissionFactureEmise = jourSociete(-1, 'UTC', emissionFactureEmise);
      for (const nom of ['facture-brouillon', 'facture-emise', 'avoir-emis', 'facture-at-brouillon', 'facture-at-emise', 'avoir-facture-at']) suivis.set(id('facture', nom), nom);
      suivis.set(id('reglement', 'reglement'), 'reglement');
      const avoirEmis = await appli.prisma.facture.findUniqueOrThrow({ where: { id: id('facture', 'avoir-emis') }, select: { factureOrigineId: true } });
      suivis.set(avoirEmis.factureOrigineId, 'facture-avoir');
      suivis.set((await appli.prisma.facture.findUniqueOrThrow({ where: { id: id('facture', 'avoir-facture-at') }, select: { factureOrigineId: true } })).factureOrigineId, 'facture-at-avoir');

      // --- Paramétrage propre à ce fichier (cadrage §4.5) ---
      // Compte 445711 et règle de TVA à 5,5 % (sans eux, l'émission de la facture à deux taux répond 409,
      // comptabilite/metier.ts:58-63) ; second compte client et second compte de TVA, pour les remappages des écritures
      // indirectes.
      const compte = async (code, libelle, nature) => (await api(SA, 'POST', '/api/comptabilite/comptes', { code, libelle, nature }, 201)).id;
      const tva55 = await compte('445711', 'TEST TVA à 5,5 % de la matrice des factures', 'TVA');
      await api(SA, 'PUT', '/api/comptabilite/tva/5.5', { compteId: tva55, motif: 'TEST règle de TVA à 5,5 % de la matrice des factures' }, [200, 201]);
      d.clientsBis = await compte('411100', 'TEST Clients bis de la matrice des factures', 'ACTIF');
      d.tvaBis = await compte('445712', 'TEST TVA bis de la matrice des factures', 'TVA');

      // --- Cibles propres (cadrage §4.5), construites par l'API avant l'instantané ---
      const creerClient = async (raisonSociale, siren) => {
        const client = await api(SA, 'POST', '/api/clients', { raisonSociale, siren }, 201);
        await api(SA, 'POST', `/api/clients/${client.id}/sites`, { nom: `TEST Facturation ${raisonSociale}`, adresse: '7 rue des Factures', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }, 201);
        return client.id;
      };
      const brouillon = (clientId, motif, lignesFacture) => api(SA, 'POST', '/api/factures', { clientId, origine: 'HORS_AFFAIRE', motifHorsAffaire: motif, dateEmission: d.aujourdhui, dateEcheance: d.aujourdhui, lignes: lignesFacture }, 201);
      const emettre = async (nom, prix, clientId = d.clientActif) => {
        const creee = await brouillon(clientId, `TEST ${nom} de la matrice des factures`, [{ designation: `TEST Ligne de ${nom}`, quantite: 1, prixUnitaireHt: prix, tauxTva: 20 }]);
        await api(SA, 'POST', `/api/factures/${creee.id}/emettre`, {});
        suivis.set(creee.id, nom);
        return creee.id;
      };
      // Chaque cible porte sa référence (lot « Règlements : double saisie signalée », #154, amendement N3) : sans elle, le règlement
      // de 60,00 € qui solde facture-reglee serait semblable à celui de 60,00 € que le jeu de données affecte à facture-at-emise
      // (même client, même jour, sans référence) et recevrait l'avertissement (409) au lieu d'être écrit.
      const regler = async (nom, factureId, montant, clientId = d.clientActif) => {
        const r = await api(SA, 'POST', '/api/reglements', { clientId, dateReglement: d.aujourdhui, montant, moyen: 'VIREMENT', reference: `TEST ${nom} de la matrice des factures`, affectations: [{ factureId, montant }] }, 201);
        suivis.set(r.id, nom);
        return r.id;
      };
      const avoir = async (nom, factureId, ligne) => {
        const a = await api(SA, 'POST', `/api/factures/${factureId}/avoirs`, { lignes: [ligne] }, 201);
        suivis.set(a.id, nom);
      };
      // Émise, ni règlement ni avoir : annulable.
      await emettre('facture-emise-non-reglee', MONTANTS.cibles.emiseNonReglee);
      // Émise puis soldée par un règlement de 60 (60 TTC) : réglée ; la contre-passation de ce règlement la rend émise.
      await regler('reglement-solde', await emettre('facture-reglee', MONTANTS.cibles.reglee), 60);
      // Émise puis annulée, avec son avoir total.
      const annulee = await emettre('facture-annulee', MONTANTS.cibles.annulee);
      suivis.set((await api(SA, 'POST', `/api/factures/${annulee}/annuler`, {})).avoir.id, 'avoir-total');
      // Émise, avec un premier avoir partiel de 0,53 HT (TVA 0,11), et un règlement de 10 contre-passé.
      const avecAvoir = await emettre('facture-avoir-partiel', MONTANTS.cibles.avoirPartiel);
      await avoir('avoir-de-facture-avoir-partiel', avecAvoir, MONTANTS.ligneAvoir);
      const aContrepasser = await regler('reglement-contrepasse', avecAvoir, 10);
      await api(SA, 'POST', `/api/reglements/${aContrepasser}/contrepasser`, { motif: 'TEST contre-passation préalable de la matrice des factures' });
      // Soldée par un avoir partiel de son montant, sans règlement : reste dû nul. Cible ajoutée au §4.5, pour le refus
      // « soldée (409) » du tableau §4.1. Depuis le lot « Statut d'une facture couverte par des avoirs » (réponse de Nelson du
      // 09-11-2026, lecture retenue ; cadrage v3, C2), elle est « réglée » : un règlement y est refusé par le contrôle de
      // statut (« Seule une facture émise non soldée reçoit un règlement »), et le refus « déjà soldée » n'est plus atteint
      // que par une facture émise à 0,00 € TTC (statut-facture-avoirs.test.mjs), ou déjà soldée par ses avoirs avant la
      // migration 20261110090000 (reglee-par-avoirs-migration.test.mjs).
      const soldee = await emettre('facture-soldee-par-avoir', MONTANTS.cibles.soldeeParAvoir);
      await avoir('avoir-de-facture-soldee-par-avoir', soldee, { designation: 'TEST Avoir soldant de la matrice des factures', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: MONTANTS.cibles.soldeeParAvoir, tauxTva: 20 });
      // Facture d'un autre client (refus « autre client ») ; facture d'un client désactivé après l'émission (règlement admis,
      // choix par défaut, à confirmer, appliqué par #155).
      d.clientSecond = await creerClient('TEST Client second de la matrice des factures', '552100562');
      await emettre('facture-autre-client', MONTANTS.cibles.autreClient, d.clientSecond);
      d.clientDesactive = await creerClient('TEST Client désactivé après facture de la matrice des factures', '552100570');
      await emettre('facture-client-desactive', MONTANTS.cibles.clientDesactive, d.clientDesactive);
      await api(SA, 'DELETE', `/api/clients/${d.clientDesactive}`, {});
      // Brouillon à trois lignes et deux taux, émis par la matrice.
      const brouillonDeuxTaux = (await brouillon(d.clientActif, 'TEST facture à deux taux de la matrice des factures', MONTANTS.lignes)).id;
      suivis.set(brouillonDeuxTaux, 'facture-brouillon-deux-taux');
      // AT-3 : le même brouillon, créé par l'assistante technique (type figé ASSISTANTE_TECHNIQUE) ; émis par l'administration
      // (réponse 1 du 09-11-2026) comme par elle (réponse 6 du 06-11-2026), mêmes montants attendus.
      const brouillonDeuxTauxAt = (await api(ASSISTANTE, 'POST', '/api/factures', { clientId: d.clientActif, origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST facture à deux taux de l’assistante, matrice des factures', dateEmission: d.aujourdhui, dateEcheance: d.aujourdhui, lignes: MONTANTS.lignes }, 201)).id;
      suivis.set(brouillonDeuxTauxAt, 'facture-brouillon-deux-taux-at');
      // Lot RI-2/C (décision de Nelson du 15-12-2026, « Refus toujours actif ») : ces brouillons mêlent prestations et article ;
      // leur catégorie d'opération est choisie avant l'instantané (PATCH …/brouillon, par le compte qui a créé chacun), pour que
      // l'émission reste jouée par la matrice. Aucun montant ne dépend de la catégorie ; le refus sans elle est éprouvé par
      // ri2c-categorie-refus.test.mjs.
      await api(SA, 'PATCH', `/api/factures/${brouillonDeuxTaux}/brouillon`, { categorieOperation: 'M' });
      await api(ASSISTANTE, 'PATCH', `/api/factures/${brouillonDeuxTauxAt}/brouillon`, { categorieOperation: 'M' });
      // Intervention au temps passé : main d'œuvre à 61,70, pas de 45 minutes, devis au temps passé signé et converti,
      // placée, démarrée, 2,75 h du technicien, compte rendu, terminée (motif) ; prix de la main d'œuvre changé à 99,99
      // après la signature.
      const corpsMainOeuvre = (prix) => ({ estMainOeuvre: true, reference: 'TEST-FACTURES-MO-TP', nom: 'TEST Main d’œuvre au temps passé de la matrice des factures', tauxTva: 20, prixVenteHt: prix, prixJourHorsContratHt: 430, prixHeureSousContratHt: 57.25, prixJourSousContratHt: 390, heuresParJour: 7 });
      d.mainOeuvre = (await api(SA, 'POST', '/api/catalogue/prestations', corpsMainOeuvre(MONTANTS.tempsPasse.prixDevis), 201)).id;
      d.corpsMainOeuvre = corpsMainOeuvre;
      await api(SA, 'PUT', '/api/parametres', { pasTempsPasseMinutes: MONTANTS.tempsPasse.pasMinutes });
      const devis = await api(SA, 'POST', '/api/devis', { clientId: d.clientActif, objet: 'TEST Devis au temps passé de la matrice des factures', auTempsPasse: true, lignes: [{ tempsPasse: true, designation: 'TEST Main d’œuvre au temps passé', quantite: 1, tarifTempsPasse: 'HORS_CONTRAT', catalogueFamille: 'prestations', catalogueId: d.mainOeuvre }] }, 201);
      await api(SA, 'PUT', `/api/devis/${devis.id}/statut`, { statut: 'ENVOYE' });
      await api(SA, 'POST', `/api/devis/${devis.id}/signature`, { signataire: 'TEST Signataire de la matrice des factures', confirme: true }, 201);
      const intervention = await api(SA, 'POST', `/api/devis/${devis.id}/convertir`, { cible: 'INTERVENTION' }, 201);
      await api(SA, 'PUT', `/api/interventions/${intervention.id}/planning`, { dateDebut: d.hier, creneau: 'JOURNEE', intervenantIds: [d.ficheTech] }, [200, 201]);
      if ((await appli.prisma.intervention.findUniqueOrThrow({ where: { id: intervention.id } })).statut === 'A_PLANIFIER') await api(SA, 'PATCH', `/api/interventions/${intervention.id}/statut`, { statut: 'PLANIFIEE' });
      await api(SA, 'PATCH', `/api/interventions/${intervention.id}/statut`, { statut: 'EN_COURS' });
      await api('TECH', 'POST', `/api/interventions/${intervention.id}/couts/heures`, { date: d.hier, nbrHeures: MONTANTS.tempsPasse.heures }, 201);
      await api('TECH', 'POST', `/api/interventions/${intervention.id}/rapports`, { contenu: 'TEST Compte rendu au temps passé de la matrice des factures', cleEnvoi: randomUUID() }, 201);
      await api(SA, 'PATCH', `/api/interventions/${intervention.id}/statut`, { statut: 'TERMINEE', motifSansSignature: 'CLIENT_ABSENT' });
      await api(SA, 'PUT', `/api/catalogue/prestations/${d.mainOeuvre}`, corpsMainOeuvre(MONTANTS.tempsPasse.prixApresSignature));
      await api(SA, 'PUT', '/api/parametres', { pasTempsPasseMinutes: MONTANTS.tempsPasse.pasApresSignature, tempsMinimumMinutes: MONTANTS.tempsPasse.minimumApresSignature });
      d.interventionTempsPasse = intervention.id;
      d.devisTempsPasse = devis.id;
      d.apercu = await api(SA, 'GET', `/api/interventions/${intervention.id}/facture-temps-passe`);
      // Facture d'une échéance (K-1b-1) : abonnement de client-actif, mensuel, à échoir, sans engagement, commencé le premier
      // jour du mois qui précède celui du jeu ; une ligne de 1,5 × 8,35 € HT par mois à 20 %, jamais close. Échéance jouée :
      // ce mois entier (date de facturation prévue : son premier jour, passée). Aperçu lu avant l'instantané.
      const [, moisDuJour, anneeDuJour] = d.aujourdhui.split('-').map(Number);
      const [moisPrecedent, anneePrecedente] = moisDuJour === 1 ? [12, anneeDuJour - 1] : [moisDuJour - 1, anneeDuJour];
      const mm = String(moisPrecedent).padStart(2, '0');
      const contratEcheance = await api(SA, 'POST', '/api/contrats-recurrents', {
        clientId: d.clientActif, type: 'ABONNEMENT', libelle: 'TEST Abonnement facturé de la matrice des factures', dateDebut: `01-${mm}-${anneePrecedente}`,
        periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 1, regimeConsommateur: false,
        lignes: [{ designation: 'TEST Ligne facturée de la matrice des factures', nature: 'PRESTATION', quantite: MONTANTS.echeance.quantite, prixUnitaireHt: MONTANTS.echeance.prixUnitaireHt, periodePrix: 'MOIS', tauxTva: 20, dateDebut: `01-${mm}-${anneePrecedente}` }],
      }, 201);
      d.contratEcheance = contratEcheance.id;
      d.periodeEcheance = `${anneePrecedente}-${mm}-01`;
      // Un jour qui n'ouvre aucune période de l'échéancier (le 15 du même mois) : 404 « Échéance introuvable ».
      d.horsEcheancier = `${anneePrecedente}-${mm}-15`;
      d.apercuEcheance = await api(SA, 'GET', `/api/contrats-recurrents/${d.contratEcheance}/echeances/${d.periodeEcheance}/apercu-facture`);
      // Facture de l'engagement restant (K-3a-3a) : abonnement de client-actif (B2B, régime « non »), mensuel, à échoir, du
      // 01-01-2025, 24 mois sans reconduction (terme le 31-12-2026), préavis nul, même ligne que l'échéance ; résiliation reçue le
      // 01-06-2025, à l'initiative du client, ordinaire, à effet du 15-06-2025, jusqu'au terme ; juin raccourci au 15 facturé en
      // brouillon (la période de l'effet se facture avant l'engagement restant). Dates passées : le cas ne dépend pas du jour.
      // Aperçu lu avant l'instantané.
      const eng = MONTANTS.engagement;
      d.contratEngagement = (await api(SA, 'POST', '/api/contrats-recurrents', {
        clientId: d.clientActif, type: 'ABONNEMENT', libelle: 'TEST Abonnement résilié jusqu’au terme de la matrice des factures', dateDebut: eng.debut,
        periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: 24, reconductionTacite: false, preavisMois: 0, regimeConsommateur: false,
        lignes: [{ designation: 'TEST Ligne résiliée jusqu’au terme de la matrice des factures', nature: 'PRESTATION', quantite: MONTANTS.echeance.quantite, prixUnitaireHt: MONTANTS.echeance.prixUnitaireHt, periodePrix: 'MOIS', tauxTva: 20, dateDebut: eng.debut }],
      }, 201)).id;
      const resiliation = await api(SA, 'POST', `/api/contrats-recurrents/${d.contratEngagement}/resiliation`, {
        initiative: 'CLIENT', nature: 'ORDINAIRE', motif: 'TEST résiliation jusqu’au terme de la matrice des factures', dateDemande: eng.demande, dateEffet: eng.effet, jusquAuTerme: true,
        // Lot K-3b-3 : canal obligatoire (option recommandée appliquée, choix par défaut, à confirmer).
        canal: 'LETTRE_RECOMMANDEE',
      });
      const apercuJuin = await api(SA, 'GET', `/api/contrats-recurrents/${d.contratEngagement}/echeances/2025-06-01/apercu-facture`);
      const juin = await api(SA, 'POST', `/api/contrats-recurrents/${d.contratEngagement}/echeances/2025-06-01/facture`, { dateEmission: d.aujourdhui, dateEcheance: d.aujourdhui, totalHtAttendu: apercuJuin.totalHt }, 201);
      d.apercuEngagement = await api(SA, 'GET', `/api/contrats-recurrents/${d.contratEngagement}/engagement-restant/apercu-facture`);
      // Version brouillon des mentions légales, publiée par une écriture indirecte.
      d.versionBrouillon = (await api(SA, 'POST', '/api/mentions-legales', { mentions: 'TEST mentions de la matrice des factures v2', cgv: 'TEST CGV v2', penalites: 'TEST pénalités v2', escompte: 'TEST escompte FE-2c-1', indemniteForfaitaire: 'TEST indemnité FE-2c-1' }, 201)).version;
      // Versions des règles comptables, relues en base pour les remappages.
      const regleClient = await appli.prisma.regleComptable.findUniqueOrThrow({ where: { cle: 'CLIENT' } });
      const regleTva = await appli.prisma.regleTvaComptable.findFirstOrThrow({ where: { taux: 20 } });
      Object.assign(d, { regleClientValeur: regleClient.compteId, regleClientMaj: regleClient.updatedAt.toISOString(), regleTvaCompte: regleTva.compteId, regleTvaMaj: regleTva.updatedAt.toISOString() });

      // --- Valeurs relues avant l'instantané, pour le témoin des montants ---
      const facture = async (factureId) => {
        const f = await appli.prisma.facture.findUniqueOrThrow({ where: { id: factureId }, select: { totalHt: true, totalTtc: true, statut: true } });
        return [Number(f.totalHt), Number(f.totalTtc), f.statut];
      };
      const ligneDevis = await appli.prisma.devisLigne.findFirstOrThrow({ where: { devisId: devis.id, tempsPasse: true } });
      const devisFige = await appli.prisma.devis.findUniqueOrThrow({ where: { id: devis.id }, select: { tempsMinimumMinutes: true, pasTempsPasseMinutes: true } });
      const heures = await appli.prisma.coutInterventionHeure.findMany({ where: { interventionId: intervention.id } });
      const reglages = await appli.prisma.parametres.findUniqueOrThrow({ where: { id: 'singleton' }, select: { pasTempsPasseMinutes: true, tempsMinimumMinutes: true } });
      d.temoin = {
        jeu: Object.fromEntries(await Promise.all(['facture-brouillon', 'facture-emise', 'avoir-emis', 'facture-avoir'].map(async (nom) => [nom, await facture(idDe(nom))]))),
        reglementJeu: Number((await appli.prisma.reglement.findUniqueOrThrow({ where: { id: id('reglement', 'reglement') } })).montant),
        reglementSolde: Number((await appli.prisma.reglement.findUniqueOrThrow({ where: { id: idDe('reglement-solde') } })).montant),
        cibles: Object.fromEntries(await Promise.all(['facture-emise-non-reglee', 'facture-reglee', 'facture-annulee', 'avoir-total', 'facture-avoir-partiel', 'avoir-de-facture-avoir-partiel', 'facture-soldee-par-avoir', 'avoir-de-facture-soldee-par-avoir', 'facture-autre-client', 'facture-client-desactive', 'facture-brouillon-deux-taux', 'facture-brouillon-deux-taux-at'].map(async (nom) => [nom, await facture(idDe(nom))]))),
        clients: [(await appli.prisma.client.findUniqueOrThrow({ where: { id: d.clientDesactive } })).actif, (await appli.prisma.client.findUniqueOrThrow({ where: { id: d.clientSecond } })).actif],
        tempsPasse: {
          heures: heures.map((h) => Number(h.nbrHeures)), prixDevis: Number(ligneDevis.prixUnitaireHt), minimum: devisFige.tempsMinimumMinutes, pas: devisFige.pasTempsPasseMinutes,
          prixCatalogue: Number((await appli.prisma.cataloguePrestation.findUniqueOrThrow({ where: { id: d.mainOeuvre } })).prixVenteHt), apercu: d.apercu.totalHt,
          reglagesDuJour: [reglages.pasTempsPasseMinutes, reglages.tempsMinimumMinutes],
        },
        // K-1b-1 : période, statut, total et lignes de l'aperçu de l'échéance jouée, et alertes (aucune ne bloque la création).
        echeance: {
          periode: [d.apercuEcheance.periode.debut, d.apercuEcheance.periode.fin, d.apercuEcheance.periode.dateFacturationPrevue], statut: d.apercuEcheance.statutFacturation,
          totaux: [d.apercuEcheance.totalHt, d.apercuEcheance.totalTva, d.apercuEcheance.totalTtc],
          lignes: d.apercuEcheance.lignes.map((l) => [l.quantite, l.prixUnitaireHt, l.montantBaseHt, l.remiseHt, l.montantHt, l.totalTtc, l.regularisation]),
          alertes: d.apercuEcheance.alertes.map((a) => a.code).filter((code) => ['DEJA_FACTUREE', 'DATE_PREVUE_FUTURE', 'CONCORDANCE'].includes(code)),
        },
        // K-3a-3a : choix et terme notés, juin raccourci facturé en brouillon, aperçu de l'engagement restant (totaux, effet, terme,
        // sans facture vivante, et alertes : aucune ne bloque la création).
        engagement: {
          resiliation: [resiliation.resiliationJusquAuTerme, resiliation.resiliationTermeLe], juin: [juin.totalHt, juin.statut],
          totaux: [d.apercuEngagement.totalHt, d.apercuEngagement.totalTva, d.apercuEngagement.totalTtc], effet: d.apercuEngagement.effet, terme: d.apercuEngagement.terme, facture: d.apercuEngagement.facture,
          alertes: d.apercuEngagement.alertes.map((a) => a.code).filter((code) => ['DEJA_FACTUREE', 'DATE_EFFET_FUTURE', 'RIEN_A_FACTURER'].includes(code)),
        },
      };

      // Instantané et outil de remise en état, une fois tout construit ; connexion de lecture.
      const tables = await tablesDeLaBase(appli.prisma);
      remise = await creerRemiseEnEtat({ url: base.url, nomBase: base.nom, tables, connexionApplication: appli.serveur.prisma, factureEmiseId: id('facture', 'facture-emise') });
      lecture = await ouvrirConnexionLecture(base.url);
      assert.deepEqual(await entreesNouvelles(lecture), [], 'aucune entrée nouvelle juste après l’instantané');
      construireCas();
    });

    after(async () => {
      await lecture?.end().catch(() => {});
      await remise?.fermer();
      await appli?.fermer();
      await base.supprimer();
    });

    // --- Table des cas (cadrage §4.1 et §4.4) ---
    function construireCas() {
      const corpsVide = () => ({});
      const piece = (route, nom) => route.split(' ')[1].replace(':id', idDe(nom));
      // #700 (C4 du contrôle de cohérence du 30-11-2026) : chaque corps daté lit le jour de la société au moment où le cas est joué
      // (joursDuMoment, une seule lecture de l'horloge par corps), et non à la construction de cette table : un cas « date future »
      // joué après minuit enverrait sinon le jour même, et serait admis. « date avant l'émission » est la veille de l'émission de
      // facture-emise, relue en base (before). Preuve : test « #700 », horloge simulée.
      for (const compte of ADMINISTRATION) {
        // POST /api/factures : les quatre origines, avec les trois lignes à deux taux ; refus. `extra` : champs du corps, ou fonction des
        // jours du moment qui les rend.
        const corpsFacture = (extra = {}) => () => {
          const jours = joursDuMoment();
          return { clientId: d.clientActif, origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST facture de la matrice des factures', dateEmission: jours.aujourdhui, dateEcheance: jours.aujourdhui, lignes: MONTANTS.lignes, ...(typeof extra === 'function' ? extra(jours) : extra) };
        };
        const origine = (champ, valeur, nomOrigine) => ({ origine: nomOrigine, motifHorsAffaire: undefined, [champ]: valeur });
        const facture = (cible, contexte, corps, options) => ajouter(compte, 'POST /api/factures', cible, contexte, '/api/factures', corps, options);
        const deuxTaux = 'défaut, corps trois lignes à deux taux';
        const creation = { genre: 'creation', attendu: MONTANTS.factureDeuxTaux };
        facture('clientId=client-actif', deuxTaux, corpsFacture(), { code: 201, montant: creation });
        facture('chantierId=chantier-ct', deuxTaux, corpsFacture(origine('chantierId', id('chantier', 'chantier-ct'), 'CHANTIER')), { code: 201, montant: creation });
        facture('interventionId=intervention-terminee-motif', deuxTaux, corpsFacture(origine('interventionId', id('intervention', 'intervention-terminee-motif'), 'INTERVENTION')), { code: 201, montant: creation });
        facture('contratMaintenanceId=contrat-actif', deuxTaux, corpsFacture(origine('contratMaintenanceId', id('contrat', 'contrat-actif'), 'CONTRAT')), { code: 201, montant: creation });
        facture('clientId=client-actif', 'défaut, corps date d’émission future', corpsFacture((jours) => ({ dateEmission: jours.demain, dateEcheance: jours.demain })), { code: 400 });
        facture('clientId=client-actif', 'défaut, corps échéance avant l’émission', corpsFacture((jours) => ({ dateEcheance: jours.hier })), { code: 400 });
        facture('clientId=client-actif', 'défaut, corps taux non français', corpsFacture({ lignes: [{ ...LIGNE_A, tauxTva: 7 }] }), { code: 400 });
        facture('clientId=client-actif', 'défaut, corps origine hors affaire avec un chantier', corpsFacture({ chantierId: id('chantier', 'chantier-ct') }), { code: 400 });
        facture('clientId=client-desactive', deuxTaux, corpsFacture({ clientId: id('client', 'client-desactive') }), { code: 404 });
        facture('chantierId=chantier-annule', deuxTaux, corpsFacture(origine('chantierId', id('chantier', 'chantier-annule'), 'CHANTIER')), { code: 409 });
        facture('interventionId=intervention-temps-passe', deuxTaux, corpsFacture(origine('interventionId', d.interventionTempsPasse, 'INTERVENTION')), { code: 409 });

        // Émission du brouillon à deux taux, écritures relues (les refus de l'émission sont joués en 5a).
        const emission = 'POST /api/factures/:id/emettre';
        ajouter(compte, emission, 'facture-brouillon-deux-taux', 'défaut', piece(emission, 'facture-brouillon-deux-taux'), corpsVide, {
          code: 200, montant: { genre: 'emission', attendu: { ...MONTANTS.factureDeuxTaux, statut: 'EMISE', ecritures: MONTANTS.ecrituresEmission } },
        });
        // AT-3, réponse 1 du 09-11-2026 : le brouillon d'une assistante technique, émis par l'administration (mêmes montants).
        ajouter(compte, emission, 'facture-brouillon-deux-taux-at', 'défaut', piece(emission, 'facture-brouillon-deux-taux-at'), corpsVide, {
          code: 200, montant: { genre: 'emission', attendu: { ...MONTANTS.factureDeuxTaux, statut: 'EMISE', ecritures: MONTANTS.ecrituresEmission } },
        });
        // « Réglée » à la main : 410 (D1a-1 l'enregistre à corps vide), inchangé.
        ajouter(compte, 'POST /api/factures/:id/regler', 'facture-emise', 'défaut', piece('POST /api/factures/:id/regler', 'facture-emise'), corpsVide, { code: 410 });

        // Annulation : avoir total de facture-emise-non-reglee ; refus.
        const annuler = 'POST /api/factures/:id/annuler';
        ajouter(compte, annuler, 'facture-emise-non-reglee', 'défaut', piece(annuler, 'facture-emise-non-reglee'), corpsVide, { code: 200, montant: { genre: 'annulation', attendu: MONTANTS.avoirTotal } });
        for (const nom of ['facture-brouillon', 'avoir-emis', 'facture-reglee', 'facture-annulee', 'facture-emise', 'facture-avoir-partiel']) ajouter(compte, annuler, nom, 'défaut', piece(annuler, nom), corpsVide, { code: 409 });

        // Avoirs partiels : émise, réglée, avec avoir partiel ; refus.
        const avoirs = 'POST /api/factures/:id/avoirs';
        const uneLigne = 'défaut, corps une ligne';
        const corpsAvoir = (ligne = MONTANTS.ligneAvoir) => () => ({ lignes: [ligne] });
        ajouter(compte, avoirs, 'facture-emise', uneLigne, piece(avoirs, 'facture-emise'), corpsAvoir(), { code: 201, montant: { genre: 'avoir', attendu: MONTANTS.avoirSeul } });
        ajouter(compte, avoirs, 'facture-reglee', uneLigne, piece(avoirs, 'facture-reglee'), corpsAvoir(), { code: 201, montant: { genre: 'avoir', attendu: MONTANTS.avoirSeul } });
        ajouter(compte, avoirs, 'facture-avoir-partiel', uneLigne, piece(avoirs, 'facture-avoir-partiel'), corpsAvoir(), { code: 201, montant: { genre: 'avoir', attendu: MONTANTS.avoirApresAvoir } });
        // Refus : 1 × 1 000 HT dépasse le reste à créditer de facture-emise (100 HT) ; taux de 5,5 %, absent de la facture.
        // Seule l'absence d'écriture est attendue : montants relus inchangés.
        ajouter(compte, avoirs, 'facture-emise', 'défaut, corps au-delà du reste à créditer', piece(avoirs, 'facture-emise'), corpsAvoir({ ...MONTANTS.ligneAvoir, quantite: 1, prixUnitaireHt: 1000 }), { code: 409 });
        ajouter(compte, avoirs, 'facture-emise', 'défaut, corps taux absent de la facture', piece(avoirs, 'facture-emise'), corpsAvoir({ ...MONTANTS.ligneAvoir, tauxTva: 5.5 }), { code: 400 });
        for (const nom of ['facture-brouillon', 'avoir-emis', 'facture-annulee']) ajouter(compte, avoirs, nom, uneLigne, piece(avoirs, nom), corpsAvoir(), { code: 409 });

        // Envoi d'une facture par la messagerie (jamais Microsoft 365, avenant §2). La facture annulée garde son document, et
        // son envoi est admis (201) : passation, section 4, bloc « Envoi des documents par la messagerie et journal des
        // envois » (lot 6a-3), « toute facture ou tout avoir émis (émis, réglé ou annulé) » ; STATUTS_DOCUMENT_FACTURE,
        // factures/metier.ts:27 (N4 de l'audit des droits et N1 de l'audit des montants de #460).
        const envois = 'POST /api/factures/:id/envois';
        for (const [nom, code] of [['facture-emise', 201], ['avoir-emis', 201], ['facture-brouillon', 409], ['facture-annulee', 201]]) {
          ajouter(compte, envois, nom, 'défaut, corps destinataire, messagerie', piece(envois, nom), () => ({ destinataire: DESTINATAIRE }), { code });
        }

        // Facture au temps passé : total de l'aperçu lu avant l'instantané ; autre total (200,52, l'arrondi au pair) ;
        // chaque cible de la famille intervention.
        const tempsPasse = 'POST /api/interventions/:id/facture-temps-passe';
        const corpsTempsPasse = (total) => () => {
          const { aujourdhui } = joursDuMoment();
          return { dateEmission: aujourdhui, dateEcheance: aujourdhui, totalHtAttendu: total };
        };
        const cheminTempsPasse = (interventionId) => `/api/interventions/${interventionId}/facture-temps-passe`;
        ajouter(compte, tempsPasse, 'intervention-temps-passe', 'défaut, corps dates et total de l’aperçu', cheminTempsPasse(d.interventionTempsPasse), corpsTempsPasse(d.apercu.totalHt), {
          code: 201, montant: { genre: 'creation', attendu: MONTANTS.factureTempsPasse, heures: { saisies: MONTANTS.tempsPasse.heures, facturees: MONTANTS.factureTempsPasse.lignes[0].quantite } },
        });
        ajouter(compte, tempsPasse, 'intervention-temps-passe', 'défaut, corps dates et autre total', cheminTempsPasse(d.interventionTempsPasse), corpsTempsPasse(MONTANTS.tempsPasse.totalHtAutre), { code: 409 });
        for (const c of FAMILLES.intervention.cibles) {
          ajouter(compte, tempsPasse, c.nom, 'défaut, corps dates et total de l’aperçu', cheminTempsPasse(c.ids.id), corpsTempsPasse(d.apercu.totalHt), { code: c.nom === 'inexistant' ? 404 : 409 });
        }

        // Facture d'une échéance d'un contrat récurrent (K-1b-1 ; cadrage v4.1, § 3.2) : total de l'aperçu lu avant l'instantané
        // (201, montants et échéances figées relus) ; total arrondi au pair (409) ; date d'émission future (400) ; jour qui
        // n'ouvre aucune période (404) ; contrat inexistant (404). Aucun refus n'écrit.
        const cheminEcheance = (contratId, periode) => `/api/contrats-recurrents/${contratId}/echeances/${periode}/facture`;
        const corpsEcheance = (total, { futur = false } = {}) => () => {
          const jours = joursDuMoment();
          const date = futur ? jours.demain : jours.aujourdhui;
          return { dateEmission: date, dateEcheance: date, totalHtAttendu: total };
        };
        const echeance = (cible, contexte, chemin, corps, attendu) => ajouter(compte, ROUTE_FACTURE_ECHEANCE, cible, contexte, chemin, corps, attendu);
        echeance('contrat-recurrent-echeance', 'défaut, corps dates et total de l’aperçu', cheminEcheance(d.contratEcheance, d.periodeEcheance), corpsEcheance(d.apercuEcheance.totalHt), {
          code: 201, montant: { genre: 'creation', attendu: MONTANTS.factureEcheance, echeances: MONTANTS.echeancesFigees },
        });
        echeance('contrat-recurrent-echeance', 'défaut, corps dates et total arrondi au pair', cheminEcheance(d.contratEcheance, d.periodeEcheance), corpsEcheance(MONTANTS.echeance.totalHtAuPair), { code: 409 });
        echeance('contrat-recurrent-echeance', 'défaut, corps date d’émission future', cheminEcheance(d.contratEcheance, d.periodeEcheance), corpsEcheance(d.apercuEcheance.totalHt, { futur: true }), { code: 400 });
        echeance('contrat-recurrent-echeance', 'défaut, jour hors de l’échéancier, corps dates et total de l’aperçu', cheminEcheance(d.contratEcheance, d.horsEcheancier), corpsEcheance(d.apercuEcheance.totalHt), { code: 404 });
        echeance('inexistant', 'défaut, corps dates et total de l’aperçu', cheminEcheance(id('contrat-recurrent', 'inexistant'), d.periodeEcheance), corpsEcheance(d.apercuEcheance.totalHt), { code: 404 });

        // Facture de l'engagement restant jusqu'au terme (K-3a-3a) : total de l'aperçu lu avant l'instantané (201, montants et
        // registre relus) ; total de la part de juin arrondie seule (409) ; date d'émission future (400) ; contrat sans résiliation
        // notée jusqu'au terme (l'abonnement de l'échéance, 409) ; contrat inexistant (404). Aucun refus n'écrit.
        const cheminEngagement = (contratId) => `/api/contrats-recurrents/${contratId}/engagement-restant/facture`;
        const engagement = (cible, contexte, chemin, corps, attendu) => ajouter(compte, ROUTE_FACTURE_ENGAGEMENT, cible, contexte, chemin, corps, attendu);
        engagement('contrat-recurrent-engagement-restant', 'défaut, corps dates et total de l’aperçu', cheminEngagement(d.contratEngagement), corpsEcheance(d.apercuEngagement.totalHt), {
          code: 201, montant: { genre: 'creation', attendu: MONTANTS.factureEngagement, registre: MONTANTS.registreEngagement },
        });
        engagement('contrat-recurrent-engagement-restant', 'défaut, corps dates et total de la part de juin arrondie seule', cheminEngagement(d.contratEngagement), corpsEcheance(MONTANTS.engagement.totalHtPartSeule), { code: 409 });
        engagement('contrat-recurrent-engagement-restant', 'défaut, corps date d’émission future', cheminEngagement(d.contratEngagement), corpsEcheance(d.apercuEngagement.totalHt, { futur: true }), { code: 400 });
        engagement('contrat-recurrent-echeance', 'défaut, contrat sans résiliation jusqu’au terme, corps dates et total de l’aperçu', cheminEngagement(d.contratEcheance), corpsEcheance(d.apercuEngagement.totalHt), { code: 409 });
        engagement('inexistant', 'défaut, corps dates et total de l’aperçu', cheminEngagement(id('contrat-recurrent', 'inexistant')), corpsEcheance(d.apercuEngagement.totalHt), { code: 404 });

        // Règlements (cible portée par le corps : factureId).
        const reglements = 'POST /api/reglements';
        // `date` : fonction des jours du moment où le cas est joué (#700), le jour même par défaut.
        const corpsReglement = (parts, { clientId = d.clientActif, date = (jours) => jours.aujourdhui, montant = somme(parts.map(([, m]) => m)) } = {}) => () => ({
          clientId, dateReglement: date(joursDuMoment()), montant, moyen: 'VIREMENT', affectations: parts.map(([nom, m]) => ({ factureId: idDe(nom), montant: m })),
        });
        const reglement = (cible, contexte, parts, options, attendu) => ajouter(compte, reglements, cible, contexte, '/api/reglements', corpsReglement(parts, options), attendu);
        const cree = (parts, restes, statuts) => ({ genre: 'reglement', montant: somme(parts.map(([, m]) => m)), parts, restes, statuts });
        reglement('factureId=facture-emise', 'défaut, corps reste dû moins un centime', [['facture-emise', MONTANTS.reglementPartiel]], {},
          { code: 201, montant: cree([['facture-emise', MONTANTS.reglementPartiel]], [['facture-emise', 0.01]], [['facture-emise', 'EMISE']]) });
        reglement('factureId=facture-emise', 'défaut, corps reste dû', [['facture-emise', MONTANTS.reglementSolde]], {},
          { code: 201, montant: cree([['facture-emise', MONTANTS.reglementSolde]], [['facture-emise', 0]], [['facture-emise', 'REGLEE']]) });
        reglement('factureId=facture-emise', 'défaut, corps surplus d’un centime', [['facture-emise', MONTANTS.reglementSurplus]], {},
          { code: 201, montant: cree([['facture-emise', MONTANTS.reglementSurplus]], [['facture-emise', -0.01]], [['facture-emise', 'REGLEE']]) });
        const deux = [['facture-emise', MONTANTS.reglementDeuxFactures[0]], ['facture-emise-non-reglee', MONTANTS.reglementDeuxFactures[1]]];
        reglement('factureId=facture-emise et facture-emise-non-reglee', 'défaut, corps deux factures, la première soldée, la seconde encore due', deux, {},
          { code: 201, montant: cree(deux, [['facture-emise', 0], ['facture-emise-non-reglee', 0.01]], [['facture-emise', 'REGLEE'], ['facture-emise-non-reglee', 'EMISE']]) });
        const desactive = [['facture-client-desactive', MONTANTS.reglementClientDesactive]];
        reglement('factureId=facture-client-desactive', 'défaut, corps client désactivé, reste dû moins un centime', desactive, { clientId: d.clientDesactive },
          { code: 201, montant: cree(desactive, [['facture-client-desactive', 0.01]], [['facture-client-desactive', 'EMISE']]) });
        reglement('factureId=facture-emise', 'défaut, corps non affecté en entier', [['facture-emise', MONTANTS.reglementPartiel]], { montant: MONTANTS.reglementSolde }, { code: 400 });
        reglement('factureId=facture-emise', 'défaut, corps date future', [['facture-emise', MONTANTS.reglementSolde]], { date: (jours) => jours.demain }, { code: 400 });
        reglement('factureId=facture-emise', 'défaut, corps date avant l’émission', [['facture-emise', MONTANTS.reglementSolde]], { date: () => d.veilleEmissionFactureEmise }, { code: 409 });
        // Refus selon la pièce : un règlement de 10, dont seule l'absence d'écriture est attendue (montants relus inchangés).
        for (const nom of ['facture-brouillon', 'facture-reglee', 'avoir-emis', 'facture-annulee', 'facture-autre-client', 'facture-soldee-par-avoir']) {
          reglement(`factureId=${nom}`, 'défaut, corps règlement de la facture', [[nom, 10]], {}, { code: 409 });
        }
        reglement('factureId=facture-emise et facture-emise-non-reglee', 'défaut, corps surplus sur la première, la seconde encore due', [['facture-emise', MONTANTS.reglementSurplusEtDue[0]], ['facture-emise-non-reglee', MONTANTS.reglementSurplusEtDue[1]]], {}, { code: 409 });

        // Contre-passation : règlement partiel, règlement qui soldait ; déjà contre-passé ; sans motif.
        const contrepasser = 'POST /api/reglements/:id/contrepasser';
        const motif = () => ({ motif: 'TEST contre-passation par la matrice des factures' });
        ajouter(compte, contrepasser, 'reglement', 'défaut, corps motif', piece(contrepasser, 'reglement'), motif, {
          code: 200, montant: { genre: 'contrepassation', reglement: 'reglement', montant: 50, parts: [['facture-emise', 50]], restes: [['facture-emise', 120]], statuts: [['facture-emise', 'EMISE']] },
        });
        ajouter(compte, contrepasser, 'reglement-solde', 'défaut, corps motif', piece(contrepasser, 'reglement-solde'), motif, {
          code: 200, montant: { genre: 'contrepassation', reglement: 'reglement-solde', montant: 60, parts: [['facture-reglee', 60]], restes: [['facture-reglee', 60]], statuts: [['facture-reglee', 'EMISE']] },
        });
        ajouter(compte, contrepasser, 'reglement-contrepasse', 'défaut, corps motif', piece(contrepasser, 'reglement-contrepasse'), motif, { code: 409 });
        ajouter(compte, contrepasser, 'reglement', 'défaut, corps sans motif', piece(contrepasser, 'reglement'), corpsVide, { code: 400 });
      }
      // Comptes refusés à l'entrée : chaque cas de SA sur ces routes, rejoué par chacun (cadrage §4.2).
      const casDeSa = cas.filter((c) => c.compte === SA);
      for (const compte of REFUSES) for (const c of casDeSa) cas.push({ ...c, compte, code: 403, montant: null, enLot: true });
      // AT-3 : l'assistante technique rejoue chaque cas de SA, un à un, avec son attendu : sur les routes qui lui restent fermées,
      // 403 ; sur une pièce de l'administration (émission du brouillon de SA, envois), 404 « Facture introuvable. », avant tout 409
      // (T4) ; ailleurs (création d'un brouillon de toute origine, émission de son brouillon, facture au temps passé), la
      // réponse de SA et la relecture de ses montants (classées C : ses montants sont ceux de l'administration).
      // AT-4 : avoir partiel et annulation, sur les pièces de SA, 404 comme l'envoi.
      const attenduAssistante = (c) => {
        if (!ROUTES_OUVERTES_AT3.includes(c.route)) return { code: 403, montant: null };
        if (c.route === 'POST /api/factures/:id/emettre') return c.cible === 'facture-brouillon-deux-taux-at' ? { code: c.code, montant: c.montant } : { code: 404, montant: null };
        if (['POST /api/factures/:id/envois', 'POST /api/factures/:id/annuler', 'POST /api/factures/:id/avoirs'].includes(c.route)) return { code: 404, montant: null };
        return { code: c.code, montant: c.montant };
      };
      for (const c of casDeSa) cas.push({ ...c, compte: ASSISTANTE, ...attenduAssistante(c) });

      // Écritures indirectes jouées avec le constat des pièces figées (cadrage §4.1), par SA, AD et DIR (droits de
      // l'administration, comme AD).
      for (const compte of [SA, 'AD', 'DIR']) {
        const indirect = (route, cible, contexte, chemin, corps) => ajouter(compte, route, cible, contexte, chemin, corps, { indirect: true });
        indirect('PUT /api/company', SANS_CIBLE, 'défaut, corps raison sociale changée', '/api/company', () => ({ ...SOCIETE, raisonSociale: 'TEST Société matrice des droits renommée' }));
        indirect('PUT /api/clients/:id', 'client-actif', 'défaut, corps raison sociale changée', `/api/clients/${d.clientActif}`, () => ({ raisonSociale: 'TEST Client actif matrice renommé' }));
        indirect('POST /api/mentions-legales', SANS_CIBLE, 'défaut, corps mentions, CGV, pénalités, escompte et indemnité', '/api/mentions-legales', () => ({ mentions: 'TEST mentions de la matrice des factures v3', cgv: 'TEST CGV v3', penalites: 'TEST pénalités v3', escompte: 'TEST escompte FE-2c-1', indemniteForfaitaire: 'TEST indemnité FE-2c-1' }));
        indirect('POST /api/mentions-legales/:version/publier', 'version-brouillon', 'défaut', `/api/mentions-legales/${d.versionBrouillon}/publier`, () => ({}));
        indirect('PUT /api/comptabilite/regles/:cle', 'cle=CLIENT', 'défaut, corps autre compte client, version et motif', '/api/comptabilite/regles/CLIENT', () => ({ compteId: d.clientsBis, expectedValeur: d.regleClientValeur, expectedUpdatedAt: d.regleClientMaj, motif: 'TEST remappage par la matrice des factures' }));
        indirect('PUT /api/comptabilite/tva/:taux', 'taux=20', 'défaut, corps autre compte de TVA, version et motif', '/api/comptabilite/tva/20', () => ({ compteId: d.tvaBis, expectedCompteId: d.regleTvaCompte, expectedUpdatedAt: d.regleTvaMaj, motif: 'TEST remappage par la matrice des factures' }));
        indirect('PUT /api/catalogue/:family/:id', 'main-oeuvre-temps-passe', 'défaut, corps main d’œuvre, prix horaire changé', `/api/catalogue/prestations/${d.mainOeuvre}`, () => d.corpsMainOeuvre(MONTANTS.prixMainOeuvreChange));
      }
    }

    // Avenant, section 1 : « les fichiers de D1a-5 l'exigent et échouent avec un message clair si le rôle de
    // TEST_DATABASE_URL ne peut pas poser ce paramètre — jamais de SKIP ».
    test('rôle PostgreSQL : le rôle de TEST_DATABASE_URL peut poser session_replication_role, sans quoi la base ne peut pas être remise en état entre deux cas (échec clair, jamais un SKIP)', () => {
      if (refusRole) throw refusRole;
    });

    // Cadrage §3 (« chaque attendu est écrit en dur, avec la lecture écartée en commentaire, et vérifié par un test
    // témoin ») et §4.4 ; règle des montants du rédacteur des tests : chaque attendu recalculé en décimal exact, chaque
    // lecture écartée calculée et distincte de l'attendu, les valeurs du jeu de données et des cibles relues en base.
    testPrepare('témoin des montants : attendus du tableau 4.4 recalculés en décimal exact, chaque lecture écartée distincte, valeurs du jeu de données et des cibles relues en base', () => {
      const [a, b, c] = MONTANTS.lignes;
      const ht = [a, b, c].map((l) => exact.ligneHt(l.quantite, l.prixUnitaireHt));
      const ttc = [a, b, c].map((l, i) => exact.ttcLigne(ht[i], l.tauxTva));
      const base20 = ht[0] + ht[1]; const tva20 = exact.tva(base20, 20); const tva55 = exact.tva(ht[2], 5.5);
      const totalHt = ht[0] + ht[1] + ht[2]; const totalTva = tva20 + tva55;
      const f = MONTANTS.factureDeuxTaux;
      assert.deepEqual(f.lignes.map((l) => [l.totalHt, l.totalTtc]), ht.map((h, i) => [exact.euros(h), exact.euros(ttc[i])]), 'lignes : HT et TTC de ligne');
      assert.deepEqual(f.ventilation, [[5.5, exact.euros(ht[2]), exact.euros(tva55), exact.euros(ht[2] + tva55)], [20, exact.euros(base20), exact.euros(tva20), exact.euros(base20 + tva20)]], 'ventilation par taux');
      assert.deepEqual([f.totalHt, f.totalTva, f.totalTtc], [exact.euros(totalHt), exact.euros(totalTva), exact.euros(totalHt + totalTva)], 'totaux');
      assert.deepEqual(MONTANTS.ecrituresEmission, [['CLIENT', '411000', exact.euros(totalHt + totalTva), 0], ['TVA:20', '445710', 0, exact.euros(tva20)], ['TVA:5.5', '445711', 0, exact.euros(tva55)], ['VENTE_ARTICLE', '707000', 0, exact.euros(ht[1])], ['VENTE_PRESTATION', '706000', 0, exact.euros(ht[0] + ht[2])]], 'écritures de l’émission');
      // Lectures écartées de la facture.
      assert.notEqual(Math.round(a.quantite * a.prixUnitaireHt * 100) / 100, f.lignes[0].totalHt, 'calcul flottant de la ligne A');
      assert.notEqual(exact.euros(arrondiAuPair(enUnites(a.quantite, 3) * enUnites(a.prixUnitaireHt, 2) / 100n)), f.lignes[0].totalHt, 'arrondi au pair de la ligne A');
      assert.notEqual(exact.euros(exact.tva(ht[0], 20) + exact.tva(ht[1], 20)), f.ventilation[1][2], 'TVA ligne par ligne');
      for (const taux of [5, 6]) assert.notEqual(exact.euros(exact.tva(ht[2], taux)), f.ventilation[0][2], `taux recopié à ${taux} %`);
      assert.notEqual(exact.euros(ttc[0] + ttc[1] + ttc[2]), f.totalTtc, 'TTC par ligne');
      assert.notEqual(exact.euros(ht[0] + ht[1] + ht[2]), MONTANTS.ecrituresEmission[4][3], 'nature mal ventilée (706 crédit de tout le HT)');
      // Avoirs partiels : base cumulée, et avoir seul.
      const htAvoir = exact.ligneHt(MONTANTS.ligneAvoir.quantite, MONTANTS.ligneAvoir.prixUnitaireHt);
      const tvaApres = exact.tva(htAvoir * 2n, 20) - exact.tva(htAvoir, 20);
      assert.deepEqual([MONTANTS.avoirApresAvoir.totalHt, MONTANTS.avoirApresAvoir.totalTva, MONTANTS.avoirApresAvoir.totalTtc, MONTANTS.avoirApresAvoir.lignes[0].totalTtc], [exact.euros(htAvoir), exact.euros(tvaApres), exact.euros(htAvoir + tvaApres), exact.euros(exact.ttcLigne(htAvoir, 20))], 'avoir après un premier avoir');
      assert.deepEqual([MONTANTS.avoirSeul.totalTva, MONTANTS.avoirSeul.totalTtc], [exact.euros(exact.tva(htAvoir, 20)), exact.euros(htAvoir + exact.tva(htAvoir, 20))], 'avoir sans avoir précédent');
      assert.notEqual(MONTANTS.avoirSeul.totalTva, MONTANTS.avoirApresAvoir.totalTva, 'TVA de l’avoir seul');
      // Facture au temps passé.
      const tp = MONTANTS.tempsPasse;
      const minutesSaisies = Math.round(tp.heures * 60);
      const minutes = tp.minimumMinutes + Math.ceil(Math.max(0, minutesSaisies - tp.minimumMinutes) / tp.pasMinutes) * tp.pasMinutes;
      const htTp = exact.ligneHt(minutes / 60, tp.prixDevis);
      const tvaTp = exact.tva(htTp, 20);
      const ft = MONTANTS.factureTempsPasse;
      assert.deepEqual([ft.lignes[0].quantite, ft.totalHt, ft.totalTva, ft.totalTtc, ft.lignes[0].totalTtc, ft.ventilation[0]], [minutes / 60, exact.euros(htTp), exact.euros(tvaTp), exact.euros(htTp + tvaTp), exact.euros(exact.ttcLigne(htTp, 20)), [20, exact.euros(htTp), exact.euros(tvaTp), exact.euros(htTp + tvaTp)]], 'facture au temps passé');
      // #676, N3 : au pas le plus proche au-delà du minimum, 60 + 2 × 45 = 150 minutes, 2,5 h × 61,70 = 154,25.
      const minutesAuPlusProcheAuDela = tp.minimumMinutes + Math.round(Math.max(0, minutesSaisies - tp.minimumMinutes) / tp.pasMinutes) * tp.pasMinutes;
      assert.deepEqual([minutesAuPlusProcheAuDela, exact.euros(exact.ligneHt(minutesAuPlusProcheAuDela / 60, tp.prixDevis))], [150, 154.25], 'lecture écartée « au pas le plus proche au-delà du minimum »');
      for (const [ecartee, quoi] of [
        [exact.euros(arrondiAuPair(enUnites(minutes / 60, 3) * enUnites(tp.prixDevis, 2) / 100n)), 'arrondi au pair'],
        [exact.euros(exact.ligneHt(tp.heures, tp.prixDevis)), 'sans le pas'],
        [exact.euros(exact.ligneHt(Math.round(minutesSaisies / tp.pasMinutes) * tp.pasMinutes / 60, tp.prixDevis)), 'au pas le plus proche, minimum ignoré'],
        [exact.euros(exact.ligneHt(minutesAuPlusProcheAuDela / 60, tp.prixDevis)), 'au pas le plus proche au-delà du minimum'],
        [exact.euros(exact.ligneHt(Math.ceil(minutesSaisies / tp.pasMinutes) * tp.pasMinutes / 60, tp.prixDevis)), 'minimum ignoré'],
        [exact.euros(exact.ligneHt(minutes / 60, tp.prixApresSignature)), 'prix du catalogue après la signature'],
        [exact.euros(exact.ligneHt((tp.minimumMinutes + Math.ceil(Math.max(0, minutesSaisies - tp.minimumMinutes) / tp.pasApresSignature) * tp.pasApresSignature) / 60, tp.prixDevis)), 'pas du jour après la signature'],
        [exact.euros(exact.ligneHt((tp.minimumApresSignature + Math.ceil(Math.max(0, minutesSaisies - tp.minimumApresSignature) / tp.pasMinutes) * tp.pasMinutes) / 60, tp.prixDevis)), 'minimum du jour après la signature'],
      ]) assert.notEqual(ecartee, ft.totalHt, `facture au temps passé, lecture écartée : ${quoi}`);
      // Règlements : un arrondi à l'euro ou au dixième changerait le statut ou le reste dû.
      for (const m of [MONTANTS.reglementPartiel, MONTANTS.reglementSurplus, MONTANTS.reglementDeuxFactures[1], MONTANTS.reglementClientDesactive]) {
        assert.ok(m !== Math.round(m) && m !== Math.round(m * 10) / 10, `règlement ${m} : ni l’euro, ni le dixième`);
      }
      // Valeurs relues en base avant l'instantané.
      const t = d.temoin;
      assert.deepEqual(t.jeu, { 'facture-brouillon': [10, 12, 'BROUILLON'], 'facture-emise': [100, 120, 'EMISE'], 'avoir-emis': [10, 12, 'EMISE'], 'facture-avoir': [80, 96, 'EMISE'] }, 'pièces du jeu de données');
      assert.equal(t.reglementJeu, 50, 'règlement du jeu de données : facture-emise reste due de 70');
      assert.deepEqual(t.cibles, {
        'facture-emise-non-reglee': [200, 240, 'EMISE'], 'facture-reglee': [50, 60, 'REGLEE'], 'facture-annulee': [30, 36, 'ANNULEE'], 'avoir-total': [30, 36, 'EMISE'],
        'facture-avoir-partiel': [300, 360, 'EMISE'], 'avoir-de-facture-avoir-partiel': [0.53, 0.64, 'EMISE'], 'facture-soldee-par-avoir': [20, 24, 'REGLEE'], 'avoir-de-facture-soldee-par-avoir': [20, 24, 'EMISE'],
        'facture-autre-client': [45, 54, 'EMISE'], 'facture-client-desactive': [40, 48, 'EMISE'], 'facture-brouillon-deux-taux': [101.05, 106.76, 'BROUILLON'],
        'facture-brouillon-deux-taux-at': [101.05, 106.76, 'BROUILLON'],
      }, 'cibles propres');
      assert.deepEqual(t.clients, [false, true], 'client désactivé après l’émission de sa facture ; client second actif');
      const htJeu = [10, 100, 80];
      for (const [nom, ht] of Object.entries(MONTANTS.cibles)) assert.ok(!htJeu.includes(ht), `cible ${nom} : montant distinct du jeu de données`);
      assert.equal(new Set(Object.values(MONTANTS.cibles)).size, Object.values(MONTANTS.cibles).length, 'montants des cibles distincts entre eux');
      assert.deepEqual(t.tempsPasse, { heures: [tp.heures], prixDevis: tp.prixDevis, minimum: tp.minimumMinutes, pas: tp.pasMinutes, prixCatalogue: tp.prixApresSignature, apercu: ft.totalHt, reglagesDuJour: [tp.pasApresSignature, tp.minimumApresSignature] }, 'facture au temps passé : heures, prix figé du devis, minimum et pas figés, prix du catalogue et réglages changés après la signature, aperçu');
      // Facture d'une échéance (K-1b-1) : HT, TVA et TTC recalculés en décimal exact depuis la quantité et le prix de la ligne du
      // contrat ; lectures écartées ; aperçu relu avant l'instantané (période du mois précédent, à facturer, mêmes montants).
      const ech = MONTANTS.echeance;
      const htEch = exact.ligneHt(ech.quantite, ech.prixUnitaireHt);
      const tvaEch = exact.tva(htEch, 20);
      const fe = MONTANTS.factureEcheance;
      assert.deepEqual([fe.totalHt, fe.totalTva, fe.totalTtc, fe.lignes[0].prixUnitaireHt, fe.lignes[0].totalHt, fe.lignes[0].totalTtc, fe.ventilation[0]],
        [exact.euros(htEch), exact.euros(tvaEch), exact.euros(htEch + tvaEch), exact.euros(htEch), exact.euros(htEch), exact.euros(exact.ttcLigne(htEch, 20)), [20, exact.euros(htEch), exact.euros(tvaEch), exact.euros(htEch + tvaEch)]], 'facture d’une échéance : totaux, ligne et ventilation');
      assert.deepEqual(MONTANTS.echeancesFigees, [[exact.euros(htEch), 0, exact.euros(htEch), ech.quantite, ech.prixUnitaireHt, false, null]], 'facture d’une échéance : échéance figée');
      for (const [ecartee, quoi] of [
        [exact.euros(arrondiAuPair(enUnites(ech.quantite, 3) * enUnites(ech.prixUnitaireHt, 2) / 100n)), 'arrondi au pair'],
        [Math.round(ech.quantite * ech.prixUnitaireHt * 100) / 100, 'calcul flottant'],
        [Math.trunc(ech.quantite * ech.prixUnitaireHt * 100) / 100, 'troncature'],
        [ech.prixUnitaireHt, 'quantité 1'],
        [exact.euros(exact.ligneHt(2, ech.prixUnitaireHt)), 'quantité 2'],
      ]) assert.notEqual(ecartee, fe.totalHt, `facture d’une échéance, lecture écartée : ${quoi}`);
      assert.equal(ech.totalHtAuPair, exact.euros(arrondiAuPair(enUnites(ech.quantite, 3) * enUnites(ech.prixUnitaireHt, 2) / 100n)), 'total refusé : l’arrondi au pair');
      assert.ok(![10, 100, 80, ...Object.values(MONTANTS.cibles)].includes(fe.totalHt), 'facture d’une échéance : montant distinct du jeu de données et des cibles');
      assert.deepEqual(t.echeance, {
        periode: [d.periodeEcheance, `${d.periodeEcheance.slice(0, 8)}${String(new Date(Date.UTC(Number(d.periodeEcheance.slice(0, 4)), Number(d.periodeEcheance.slice(5, 7)), 0)).getUTCDate())}`, d.periodeEcheance],
        statut: 'A_FACTURER', totaux: [fe.totalHt, fe.totalTva, fe.totalTtc],
        lignes: [[ech.quantite, ech.prixUnitaireHt, fe.totalHt, 0, fe.totalHt, fe.totalTtc, false]], alertes: [],
      }, 'facture d’une échéance : aperçu relu avant l’instantané');
      // Facture de l'engagement restant (K-3a-3a) : HT recalculé en décimal exact, période par période, depuis la quantité et le
      // prix de la ligne du contrat (en 10^-5 €) : juin entier moins juin raccourci au 15 (15 jours sur 30), plus dix-huit mois
      // entiers ; TVA, TTC, ligne, ventilation et registre en découlent ; chaque lecture écartée en diffère ; aperçu relu avant
      // l'instantané (choix et terme notés, juin en brouillon, effet, terme, sans facture vivante ni alerte qui bloque).
      const eng = MONTANTS.engagement;
      const qpEng = enUnites(ech.quantite, 3) * enUnites(ech.prixUnitaireHt, 2);
      const moisEng = auCentime(qpEng, 1000n);
      const juinRaccourci = auCentime(qpEng * 15n, 1000n * 30n);
      const htEng = (moisEng - juinRaccourci) + 18n * moisEng;
      const tvaEng = exact.tva(htEng, 20);
      const fg = MONTANTS.factureEngagement;
      assert.equal(eng.juinFacture, exact.euros(juinRaccourci), 'engagement restant : juin raccourci au 15');
      assert.deepEqual([fg.totalHt, fg.totalTva, fg.totalTtc, fg.lignes[0].quantite, fg.lignes[0].prixUnitaireHt, fg.lignes[0].totalHt, fg.lignes[0].totalTtc, fg.ventilation],
        [exact.euros(htEng), exact.euros(tvaEng), exact.euros(htEng + tvaEng), 1, exact.euros(htEng), exact.euros(htEng), exact.euros(exact.ttcLigne(htEng, 20)), [[20, exact.euros(htEng), exact.euros(tvaEng), exact.euros(htEng + tvaEng)]]], 'engagement restant : totaux, ligne et ventilation');
      assert.deepEqual(MONTANTS.registreEngagement, [[exact.euros(htEng), 0, exact.euros(htEng), ech.quantite, ech.prixUnitaireHt, '2025-06-16', '2026-12-31']], 'engagement restant : registre');
      const moisAuPair = arrondiAuPair(qpEng / 100n);
      for (const [ecartee, quoi] of [
        [auCentime(qpEng * 37n, 1000n * 2n), 'd’un seul tenant (18,5 mois)'],
        [juinRaccourci + 18n * moisEng, 'part de juin au prorata, arrondie seule'],
        [(moisAuPair - juinRaccourci) + 18n * moisAuPair, 'mois arrondis au pair'],
        [auCentime(qpEng * 16n, 1000n * 30n) + 18n * moisEng, 'part de juin au prorata, date d’effet comprise'],
        [htEng + moisEng, 'un mois de trop'],
        [htEng - moisEng, 'un mois de moins'],
      ]) assert.notEqual(exact.euros(ecartee), fg.totalHt, `engagement restant, lecture écartée : ${quoi}`);
      assert.equal(eng.totalHtPartSeule, exact.euros(juinRaccourci + 18n * moisEng), 'total refusé : la part de juin arrondie seule');
      assert.ok(![10, 100, 80, fe.totalHt, ...Object.values(MONTANTS.cibles)].includes(fg.totalHt), 'engagement restant : montant distinct du jeu de données, des cibles et de l’échéance');
      assert.deepEqual(t.engagement, {
        resiliation: [true, '2026-12-31T00:00:00.000Z'], juin: [eng.juinFacture, 'BROUILLON'], totaux: [fg.totalHt, fg.totalTva, fg.totalTtc], effet: '2025-06-15', terme: '2026-12-31', facture: null, alertes: [],
      }, 'engagement restant : résiliation, juin et aperçu relus avant l’instantané');
      // Avoir total de facture-emise-non-reglee : totaux, ligne, ventilation et écritures recalculés en décimal exact depuis
      // le HT relu en base ; les écritures sont celles de l'émission, débit et crédit inversés. Lecture écartée : écritures
      // recopiées sans inversion.
      const htAnnulee = enUnites(t.cibles['facture-emise-non-reglee'][0], 2);
      const tvaAnnulee = exact.tva(htAnnulee, 20);
      const at = MONTANTS.avoirTotal;
      assert.deepEqual([at.totalHt, at.totalTva, at.totalTtc, at.lignes[0].totalHt, at.lignes[0].totalTtc, at.ventilation], [exact.euros(htAnnulee), exact.euros(tvaAnnulee), exact.euros(htAnnulee + tvaAnnulee), exact.euros(htAnnulee), exact.euros(exact.ttcLigne(htAnnulee, 20)), [[20, exact.euros(htAnnulee), exact.euros(tvaAnnulee), exact.euros(htAnnulee + tvaAnnulee)]]], 'avoir total : totaux, ligne et ventilation');
      const ecrituresAnnulee = [['CLIENT', '411000', exact.euros(htAnnulee + tvaAnnulee), 0], ['TVA:20', '445710', 0, exact.euros(tvaAnnulee)], ['VENTE_PRESTATION', '706000', 0, exact.euros(htAnnulee)]];
      assert.deepEqual(at.ecritures, ecrituresAnnulee.map(([cle, compte, debit, credit]) => [cle, compte, credit, debit]), 'avoir total : écritures de la facture inversées');
      assert.notDeepEqual(at.ecritures, ecrituresAnnulee, 'avoir total, lecture écartée : écritures sans inversion');
      // Règlements et contre-passations (cas de SA, que reprennent AD et AD-COM) : montant égal à la somme des parts ;
      // chaque reste dû attendu recalculé en centimes exacts (TTC relu en base, moins ce que réglaient déjà le règlement du
      // jeu de données et celui de facture-reglee, plus ou moins la part du cas) ; chaque statut attendu en découle
      // (réglée si le reste est nul ou négatif et qu'un règlement reste affecté, reglements/metier.ts:63-72). Lectures
      // écartées : part arrondie à l'euro ; part non retirée à la contre-passation.
      const centimesDe = (euros) => (euros < 0 ? -enUnites(-euros, 2) : enUnites(euros, 2));
      const ttcDe = (nom) => centimesDe((t.cibles[nom] ?? t.jeu[nom])[1]);
      const regleAvant = new Map([['facture-emise', centimesDe(t.reglementJeu)], ['facture-reglee', centimesDe(t.reglementSolde)]]);
      const reglementsDeSa = cas.filter((c) => c.compte === SA && ['reglement', 'contrepassation'].includes(c.montant?.genre));
      assert.equal(reglementsDeSa.length, 7, 'cinq règlements et deux contre-passations relus');
      for (const { cible, contexte, montant: m } of reglementsDeSa) {
        const quoi = `${cible} (${contexte})`;
        const partDe = (nom) => centimesDe(m.parts.find(([n]) => n === nom)?.[1] ?? 0);
        assert.equal(m.montant, exact.euros(m.parts.reduce((s, [, p]) => s + centimesDe(p), 0n)), `${quoi} : montant égal à la somme des parts`);
        assert.deepEqual(m.statuts.map(([nom]) => nom), m.restes.map(([nom]) => nom), `${quoi} : un statut attendu par reste dû attendu`);
        for (const [nom, reste] of m.restes) {
          const avant = regleAvant.get(nom) ?? 0n;
          const regle = avant + (m.genre === 'reglement' ? partDe(nom) : -partDe(nom));
          const calcule = ttcDe(nom) - regle;
          assert.equal(reste, exact.euros(calcule), `${quoi} : reste dû de ${nom}`);
          assert.equal(m.statuts.find(([n]) => n === nom)[1], calcule <= 0n && regle > 0n ? 'REGLEE' : 'EMISE', `${quoi} : statut de ${nom}`);
          if (m.genre === 'reglement' && partDe(nom) % 100n !== 0n) {
            assert.notEqual(exact.euros(ttcDe(nom) - avant - ((partDe(nom) + 50n) / 100n) * 100n), reste, `${quoi}, lecture écartée : part de ${nom} arrondie à l’euro`);
          }
          if (m.genre === 'contrepassation') assert.notEqual(exact.euros(ttcDe(nom) - avant), reste, `${quoi}, lecture écartée : part non retirée de ${nom}`);
        }
      }
    });

    // Outils propres à 5d (cadrage §3, §4.2 et §4.6) : normalisation des trois messages qui citent un montant, garde
    // « aucun montant » et noms de comptes à chiffre (patch joint à #457, trois témoins), nature d'une entrée JournalFacture
    // par l'option `pieces`, état d'un montant d'une réponse. Chaque outil est éprouvé sur un échantillon, et son
    // comportement par défaut, celui de 5a à 5c, est vérifié inchangé.
    testPrepare('outils de 5d : montants des trois messages normalisés et aucun autre, garde « aucun montant » et noms de comptes à chiffre, nature de l’entrée JournalFacture par option, état d’un montant d’une réponse', () => {
      const n = (texte) => normaliserMontants(`409 « ${texte} » inchangé`);
      assert.equal(n('La facture au temps passé a changé depuis l’aperçu (total HT 77,13 € au lieu de 77,12 €) : relisez l’aperçu avant de la créer.'), '409 « La facture au temps passé a changé depuis l’aperçu (total HT <montant> au lieu de <montant>) : relisez l’aperçu avant de la créer. » inchangé');
      assert.equal(n('Le règlement doit être entièrement affecté : 1 234,56 € répartis pour un montant de 70,00 €.'), '409 « Le règlement doit être entièrement affecté : <montant> répartis pour un montant de <montant>. » inchangé');
      assert.equal(n('La facture <numéro> est déjà soldée (reste dû 0,00 €) : elle ne reçoit plus de règlement.'), '409 « La facture <numéro> est déjà soldée (reste dû <montant>) : elle ne reçoit plus de règlement. » inchangé');
      // K-3a-3a : total de l'engagement restant changé depuis l'aperçu.
      assert.equal(n('L’engagement restant a changé depuis l’aperçu (total HT 231,81 € au lieu de 231,80 €) : relisez l’aperçu.'), '409 « L’engagement restant a changé depuis l’aperçu (total HT <montant> au lieu de <montant>) : relisez l’aperçu. » inchangé');
      assert.equal(n('Un autre message à 12,50 €.'), '409 « Un autre message à 12,50 €. » inchangé', 'un montant d’un autre message n’est pas normalisé');
      // Garde « aucun montant » : option `comptesAChiffre` (patch de #457, trois témoins), et comportement par défaut.
      const comptesAdmis = [...COMPTES_JOUES];
      const garde = (ligne, options = {}) => lignesAvecMontant([ligne], { comptes: comptesAdmis, ciblesAdmises: ['taux=20'], journaux: true, ...options }).length === 1;
      const ecritureCtN1 = 'CT-N1 | POST /api/reglements | factureId=facture-emise | défaut, corps reste dû | 201 écrit (AffectationReglement,JournalFacture,Reglement) ; entrées : JournalFacture facture-emise REGLEMENT_AFFECTE par CT-N1 ; pièces émises figées ; montants inchangés en base';
      const lectureCtN1 = 'SA | GET /api/factures/:id/journal | JournalFacture facture-emise REGLEMENT_AFFECTE par CT-N1 ← CT-N1 POST /api/reglements sur factureId=facture-emise | défaut, corps reste dû | 200 visible';
      const lectureCtN2 = lectureCtN1.replaceAll('CT-N1', 'CT-N2');
      assert.equal(garde(ecritureCtN1, { comptesAChiffre: true }), false, 'écriture par CT-N1 : son nom n’est pas un montant');
      assert.equal(garde(lectureCtN1, { comptesAChiffre: true }), false, 'lecture d’une entrée de CT-N1 : son nom n’est pas un montant');
      assert.equal(garde(lectureCtN2, { comptesAChiffre: true }), true, 'nom inconnu à chiffre : refusé');
      assert.equal(garde(ecritureCtN1), true, 'sans l’option, comportement de 5c inchangé : le nom de CT-N1 est refusé');
      assert.equal(garde(`${ecritureCtN1.replace(' ; montants inchangés en base', '')} ; montant 12,50 €`, { comptesAChiffre: true }), true, 'montant en euros refusé');
      assert.equal(garde('SA | POST /api/reglements | factureId=facture-emise | défaut | 201 écrit (Reglement) ; aucune entrée ; montant 69.99', { comptesAChiffre: true }), true, 'montant en chiffres refusé');
      // Seul le nom d'un compte joué est masqué : un montant sans « € » dans une ligne qui nomme CT-N1 reste refusé, dans
      // la réponse d'une écriture comme dans la cible d'une lecture (audit des droits de #460, T1).
      assert.equal(garde(ecritureCtN1.replace(' ; montants inchangés en base', ' ; montant 69,99'), { comptesAChiffre: true }), true, 'écriture par CT-N1 qui porte un montant sans « € » : refusée');
      assert.equal(garde(lectureCtN1.replace('REGLEMENT_AFFECTE par CT-N1', 'REGLEMENT_AFFECTE de 69,99 par CT-N1'), { comptesAChiffre: true }), true, 'lecture d’une entrée de CT-N1 dont la cible porte un montant : refusée');
      // Messages de refus fixes à chiffre sans montant : admis à leur texte exact, une variante reste refusée.
      for (const message of MESSAGES_SANS_MONTANT) {
        const ligne = `SA | POST /api/factures | clientId=client-actif | défaut | 400 « ${message} » inchangé ; aucune entrée ; pièces émises figées ; montants inchangés en base`;
        assert.equal(garde(ligne), true, `sans masque, le message à chiffre est refusé : ${message}`);
        assert.equal(garde(pourLaGarde(ligne)), false, `message fixe admis : ${message}`);
        assert.equal(garde(pourLaGarde(ligne.replace(message, message.replace(/\p{Nd}/u, '9')))), true, `variante du message refusée : ${message}`);
      }
      // Nature d'une entrée JournalFacture : la pièce, avec l'option ; rien sans elle (journaux.txt de 5c inchangé).
      const entree = { table: 'JournalFacture', ligne: { id: 'x', factureId: 'piece-1', acteurId: comptes.SA.id, action: 'REGLEMENT_AFFECTE' }, avant: null };
      assert.equal(nommerEntree(entree, noms), 'JournalFacture REGLEMENT_AFFECTE par SA');
      assert.equal(nommerEntree(entree, noms, { pieces: new Map([['piece-1', 'facture-emise']]) }), 'JournalFacture facture-emise REGLEMENT_AFFECTE par SA');
      assert.equal(nommerEntree(entree, noms, { pieces: new Map() }), 'JournalFacture autre pièce REGLEMENT_AFFECTE par SA');
      // État d'un montant d'une réponse, jamais sa valeur.
      assert.equal(etatsMontants({ a: 1, b: null, l: [{ m: 2 }, {}] }, ['a', 'b', 'c', 'l[].m', 'x.y']), 'a présent, b null, c absent, l[].m absent/présent, x.y non porté');
    });

    // #700 (CI de #699 rouge : « date future » joué après minuit, 201 au lieu de 400 pour AD, AD-COM et DIR) et C4 du contrôle de
    // cohérence du 30-11-2026 : chaque corps daté calcule sa date au moment où le cas est joué. L'horloge du processus est simulée
    // (mock.timers, Date seulement) le temps de calculer les corps, sans requête : la base et l'application ne voient pas cette horloge.
    // Instants (heure de Paris) : 23:59:59,999 le 30-11-2026, puis une milliseconde plus tard (passage de minuit) ; 00:30 et 23:30 le
    // 25-10-2026, jour du passage à l'heure d'hiver (25 heures) ; 23:30 le 27-03-2027 et 00:30 le 29-03-2027, autour du passage à
    // l'heure d'été (jour de 23 heures). Lectures écartées : date calculée à la construction de la table des cas (le corps ne change
    // pas au passage de minuit) ; décalage de 24 heures (ancien jourSociete : « demain » vaut le 25-10-2026 à 00:30 ce jour-là, « hier »
    // vaut le 25-10-2026 à 23:30, « demain » le 29-03-2027 le 27 à 23:30, « hier » le 27-03-2027 le 29 à 00:30) ; « date avant
    // l'émission » relative au moment du cas (elle suivrait l'horloge, au lieu de rester la veille de l'émission de facture-emise).
    testPrepare('#700 : chaque corps daté des factures, de la facture au temps passé et des règlements calcule le jour de la société au moment où le cas est joué, en jours du calendrier (horloge simulée : passage de minuit, heure d’hiver, heure d’été) ; « date avant l’émission » reste la veille de l’émission de facture-emise relue en base', async () => {
      // Corps d'un cas, pour chaque compte qui le joue (chaque compte de l'administration a le sien ; les comptes refusés et l'assistante
      // technique rejouent celui de SA) : tous calculent les mêmes dates.
      const corpsDe = (route, cible, contexte) => {
        const trouves = cas.filter((c) => c.route === route && c.cible === cible && c.contexte === contexte);
        assert.ok(trouves.filter((c) => c.compte === SA).length === 1 && trouves.length > ADMINISTRATION.length, `${route} ${cible} (${contexte}) : cas de SA, de l’administration et des autres comptes`);
        return (champs) => {
          const lus = [...new Set(trouves.map((c) => JSON.stringify(champs.map((champ) => c.corps()[champ]))))];
          assert.equal(lus.length, 1, `${route} (${contexte}) : mêmes dates pour tous les comptes (${lus.join(' ; ')})`);
          return JSON.parse(lus[0]);
        };
      };
      const emissionFuture = corpsDe('POST /api/factures', 'clientId=client-actif', 'défaut, corps date d’émission future');
      const echeanceAvant = corpsDe('POST /api/factures', 'clientId=client-actif', 'défaut, corps échéance avant l’émission');
      const creation = corpsDe('POST /api/factures', 'clientId=client-actif', 'défaut, corps trois lignes à deux taux');
      const tempsPasse = corpsDe('POST /api/interventions/:id/facture-temps-passe', 'intervention-temps-passe', 'défaut, corps dates et total de l’aperçu');
      const reglementFutur = corpsDe('POST /api/reglements', 'factureId=facture-emise', 'défaut, corps date future');
      const reglementAvant = corpsDe('POST /api/reglements', 'factureId=facture-emise', 'défaut, corps date avant l’émission');
      const reglementDuJour = corpsDe('POST /api/reglements', 'factureId=facture-emise', 'défaut, corps reste dû');
      // Veille de l'émission de facture-emise, relue en base ici, indépendamment du before.
      const { rows: [emise] } = await lecture.query(`SELECT to_char("dateEmission" - interval '1 day', 'DD-MM-YYYY') AS veille FROM public."Facture" WHERE id = $1`, [idDe('facture-emise')]);
      const piece = ['dateEmission', 'dateEcheance'];
      const dates = () => ({
        emissionFuture: emissionFuture(piece), echeanceAvant: echeanceAvant(piece), creation: creation(piece), tempsPasse: tempsPasse(piece),
        reglements: [...reglementFutur(['dateReglement']), ...reglementDuJour(['dateReglement']), ...reglementAvant(['dateReglement'])],
      });
      const attendu = (hier, aujourdhui, demain) => ({
        emissionFuture: [demain, demain], echeanceAvant: [aujourdhui, hier], creation: [aujourdhui, aujourdhui], tempsPasse: [aujourdhui, aujourdhui],
        reglements: [demain, aujourdhui, emise.veille],
      });
      const sous = (instantUtc, lire) => {
        mock.timers.enable({ apis: ['Date'], now: Date.parse(instantUtc) });
        try { return lire(); } finally { mock.timers.reset(); }
      };
      // Passage de minuit : les mêmes corps, une milliseconde plus tard, portent le jour suivant.
      const [avantMinuit, apresMinuit] = sous('2026-11-30T22:59:59.999Z', () => {
        const avant = dates();
        mock.timers.tick(1);
        return [avant, dates()];
      });
      assert.deepEqual(avantMinuit, attendu('29-11-2026', '30-11-2026', '01-12-2026'), '23:59:59,999 le 30-11-2026');
      assert.deepEqual(apresMinuit, attendu('30-11-2026', '01-12-2026', '02-12-2026'), 'minuit passé, le 01-12-2026');
      for (const [quoi, instant, jours] of [
        ['heure d’hiver, 00:30 le 25-10-2026', '2026-10-24T22:30:00.000Z', ['24-10-2026', '25-10-2026', '26-10-2026']],
        ['heure d’hiver, 23:30 le 25-10-2026', '2026-10-25T22:30:00.000Z', ['24-10-2026', '25-10-2026', '26-10-2026']],
        ['heure d’été, 23:30 le 27-03-2027', '2027-03-27T22:30:00.000Z', ['26-03-2027', '27-03-2027', '28-03-2027']],
        ['heure d’été, 00:30 le 29-03-2027', '2027-03-28T22:30:00.000Z', ['28-03-2027', '29-03-2027', '30-03-2027']],
      ]) assert.deepEqual(sous(instant, dates), attendu(...jours), quoi);
      // Hors horloge simulée : le jour réel de la société (relevé avant et après la lecture), et la veille de l'émission inchangée.
      const avant = joursDuMoment(); const lues = dates(); const apres = joursDuMoment();
      assert.ok([avant, apres].some((j) => JSON.stringify(lues) === JSON.stringify(attendu(j.hier, j.aujourdhui, j.demain))), JSON.stringify(lues));
      assert.equal(d.veilleEmissionFactureEmise, emise.veille);
    });

    // Cadrage §4.1 et §4.2 : chaque route des factures a ses cas pour SA, AD et AD-COM, avec les mêmes cibles et corps ;
    // chaque compte refusé à l'entrée (entrees.txt) rejoue chaque cas de SA ; chaque écriture de montant admise a sa
    // relecture (cadrage §3, classement C).
    testPrepare('couverture : chaque route des factures jouée par SA, AD et AD-COM sur les mêmes cas, chaque cas de SA rejoué par les 11 comptes refusés à l’entrée (entrees.txt) et par l’assistante technique (AT-3), chaque écriture de montant admise relue', (t) => {
      const cle = (c) => [c.route, c.cible, c.contexte].join(SEPARATEUR);
      const deSa = cas.filter((c) => c.compte === SA && !c.indirect).map(cle).sort();
      for (const route of ROUTES_DES_FACTURES) assert.ok(cas.some((c) => c.route === route && c.compte === SA), `${route} : aucun cas`);
      for (const compte of [...ADMINISTRATION, ...REFUSES, ASSISTANTE]) assert.deepEqual(cas.filter((c) => c.compte === compte && !c.indirect).map(cle).sort(), deSa, `${compte} : cas différents de ceux de SA`);
      assert.ok(cas.filter((c) => !c.indirect).every((c) => ROUTES_DES_FACTURES.includes(c.route)), 'cas hors des routes des factures');
      // Les comptes refusés le sont à l'entrée de chaque route, par la garde de la route (D1a-1 ; requireGestionFactures depuis
      // AT-3 sur les routes ouvertes à l'assistante technique) ; elle-même entre sur celles-là, et reste refusée sur les autres.
      const entrees = lireReference(join(DOSSIER_MATRICES, 'entrees.txt'));
      assert.ok(entrees, 'entrees.txt absent');
      const parCouple = new Map();
      for (const ligne of entrees.split('\n').filter(Boolean)) {
        const [compte, route, , , reponse] = ligne.split(SEPARATEUR);
        if (!ROUTES_DES_FACTURES.includes(route)) continue;
        if (!parCouple.has(`${compte} ${route}`)) parCouple.set(`${compte} ${route}`, new Set());
        parCouple.get(`${compte} ${route}`).add(reponse);
      }
      for (const route of ROUTES_DES_FACTURES) {
        for (const compte of REFUSES) assert.deepEqual([...(parCouple.get(`${compte} ${route}`) ?? [])], [refusEntree(route)], `${compte} sur ${route} dans entrees.txt`);
        // #461, N7 (suivi de l'audit des droits de #460) : un compte de l'administration a au moins une ligne dans entrees.txt
        // pour chaque route, et aucune n'est un refus d'entrée ; sans ligne, il ne serait admis par rien.
        for (const compte of ADMINISTRATION) {
          const reponses = [...(parCouple.get(`${compte} ${route}`) ?? [])];
          assert.ok(reponses.length && reponses.every((r) => !/^40[13]/.test(r)), `${compte} admis sur ${route} dans entrees.txt : ${reponses.join(' ; ') || 'aucune ligne'}`);
        }
        const reponsesAt = [...(parCouple.get(`${ASSISTANTE} ${route}`) ?? [])];
        if (ROUTES_OUVERTES_AT3.includes(route)) assert.ok(reponsesAt.length && reponsesAt.every((r) => !/^40[13]/.test(r)), `${ASSISTANTE} admise sur ${route} : ${reponsesAt.join(' ; ')}`);
        else assert.deepEqual(reponsesAt, [REFUS_ADMINISTRATION_ENTREE], `${ASSISTANTE} refusée sur ${route} dans entrees.txt`);
      }
      // Écritures de montant admises : chacune relue (classement C du cadrage §3).
      const admises = cas.filter((c) => !c.enLot && !c.indirect && [200, 201].includes(c.code) && c.route !== 'POST /api/factures/:id/envois');
      for (const c of admises) assert.ok(c.montant, `${c.compte} ${c.route} sur ${c.cible} (${c.contexte}) : écriture de montant admise sans relecture`);
      const parRoute = {};
      for (const c of cas) parRoute[c.route] = (parRoute[c.route] ?? 0) + 1;
      diagnostics.push(`cas : ${cas.length} (un à un des administrateurs ${cas.filter((c) => !c.enLot && !c.indirect).length}, comptes refusés ${cas.filter((c) => c.enLot).length}, écritures indirectes ${cas.filter((c) => c.indirect).length}) ; par route : ${Object.entries(parRoute).map(([r, n]) => `${r} ${n}`).join(', ')}`);
      t.diagnostic(diagnostics[diagnostics.length - 1]);
    });

    // Cadrage §4.1 à §4.6 : chaque cas, ses entrées et leurs lectures, ses constats, la base remise après chaque cas ; les
    // comptes refusés en lots, rejoués un à un si un lot écrit.
    testPrepare('écritures des factures, avoirs et règlements : cas des administrateurs un à un, comptes refusés en lots (rejoués un à un si un lot écrit), écritures indirectes, entrées lues, montants relus, pièces émises figées, base remise en état après chaque cas', async () => {
      for (const route of ROUTES_DES_FACTURES) {
        for (const c of cas.filter((x) => x.route === route && !x.enLot && !x.indirect)) await jouer(c);
        const refuses = cas.filter((x) => x.route === route && x.enLot);
        for (let i = 0; i < refuses.length; i += 64) await jouerLot(route, refuses.slice(i, i + 64));
      }
      for (const c of cas.filter((x) => x.indirect)) await jouer(c);
    });

    // Cadrage §4.1 : la réponse de chaque cas est celle du tableau (code), et chaque refus est « inchangé ».
    testPrepare('réponses du tableau 4.1 : cas admis écrits, refus sans écriture, comptes hors administration refusés à l’entrée, « réglée » à la main 410', () => {
      const ecarts = [];
      for (const c of cas.filter((x) => x.code !== null && !x.indirect)) {
        if (!c.reponse?.startsWith(`${c.code} `)) ecarts.push(`${c.compte} ${c.route} sur ${c.cible} (${c.contexte}) : attendu ${c.code}, obtenu « ${c.reponse} »`);
        else if (c.code >= 300 && !c.reponse.includes(' inchangé ; aucune entrée ; ')) ecarts.push(`${c.compte} ${c.route} sur ${c.cible} (${c.contexte}) : refus qui écrit`);
        else if (c.enLot && !c.reponse.startsWith(`${refusEntree(c.route)} inchangé ; `)) ecarts.push(`${c.compte} ${c.route} sur ${c.cible} : refus à l’entrée attendu`);
        else if (c.compte === ASSISTANTE && c.code === 403 && !c.reponse.startsWith(`${REFUS_ADMINISTRATION_ENTREE} inchangé ; `)) ecarts.push(`${c.compte} ${c.route} sur ${c.cible} : refus de l’administration attendu`);
        else if (c.compte === ASSISTANTE && c.code === 404 && ['POST /api/factures/:id/emettre', 'POST /api/factures/:id/envois', 'POST /api/factures/:id/annuler', 'POST /api/factures/:id/avoirs'].includes(c.route) && !c.reponse.startsWith('404 « Facture introuvable. » inchangé ; ')) ecarts.push(`${c.compte} ${c.route} sur ${c.cible} : « Facture introuvable. » attendu (pièce de l’administration)`);
      }
      assert.deepEqual(ecarts, [], 'réponses différentes du tableau 4.1');
    });

    // Cadrage §3, §4.3 et §4.4 : chaque écriture de montant admise relue conforme, chaque refus et chaque écriture sans
    // montant laissent les montants inchangés, et les pièces émises restent figées après chaque cas.
    testPrepare('montants relus en base et pièces émises figées : écritures admises conformes à l’attendu, refus et autres écritures sans changement de montant, aucune pièce émise modifiée', () => {
      const ecarts = [];
      for (const c of cas) {
        const r = c.reponse ?? '';
        if (!/ ; pièces émises figées( ; |$)/.test(r)) ecarts.push(`${c.compte} ${c.route} sur ${c.cible} (${c.contexte}) : pièce émise modifiée (« ${r} »)`);
        if (c.indirect) continue;
        const attendu = c.montant && r.startsWith(`${c.code} `) && c.code < 300 ? CONSTATS_CONFORMES[c.montant.genre] : MONTANTS_INCHANGES;
        if (!r.endsWith(` ; ${attendu}`)) ecarts.push(`${c.compte} ${c.route} sur ${c.cible} (${c.contexte}) : constat des montants « ${r} »`);
      }
      assert.deepEqual(ecarts, [], 'montants ou pièces émises différents de l’attendu');
      diagnostics.push(`montants relus : ${chiffres.montants} constats, dont ${cas.filter((c) => c.montant && !c.enLot).length} écritures de montant admises`);
    });

    // Cadrage §3 et §4.6 : la matrice obtenue est la référence, au caractère près ; aucune ligne ne porte de montant.
    testPrepare('la matrice obtenue est la référence matrice-droits/factures.txt, chaque cas et chaque lecture y ont une ligne, aucune ligne ne porte de montant, et la base est revenue à l’état de référence', async (t) => {
      const cles = lignes.map((l) => l.split(SEPARATEUR).slice(0, 4).join(SEPARATEUR));
      const doublons = cles.filter((c, i) => cles.indexOf(c) !== i);
      assert.deepEqual(doublons, [], 'chaque cas et chaque lecture n’ont qu’une ligne');
      assert.deepEqual(lignesAvecMontant(lignes.map(pourLaGarde), { comptes: COMPTES_JOUES, ciblesAdmises: ['taux=20'], journaux: true, comptesAChiffre: true }), [], 'lignes qui portent un montant, ou un nombre hors du code de la réponse et des comptes d’objets d’un refus');
      const etatFinal = remise.changees(await remise.empreinte());
      const ecritures = lignes.filter((l) => !l.split(SEPARATEUR)[2].includes(' ← '));
      for (const texte of diagnostics) t.diagnostic(texte);
      t.diagnostic(`lignes : ${lignes.length} (écritures ${ecritures.length}, lectures ${lignes.length - ecritures.length}) ; cas un à un ${chiffres.unAUn} ; lots ${chiffres.lots} (${chiffres.refusEnLots} refus) ; lots rejoués un à un ${chiffres.lotsRejoues.length ? chiffres.lotsRejoues.join(' ; ') : 'aucun'} ; lectures ${chiffres.lectures} ; remises ${remise.remises}`);
      t.diagnostic(`hors droits (pour #426) : ${horsDroits.length ? horsDroits.join(' ; ') : 'aucune réponse'}`);
      comparerAvecReference(lignes, REFERENCE, 'factures.txt', { champsResume: 2 });
      assert.deepEqual(etatFinal, [], 'la base n’est pas revenue à l’état de référence après le dernier cas');
    });
  });
}

// #700 (C4 et N1 du contrôle de cohérence du 30-11-2026), sans base : jourSociete (matrice-droits/donnees.mjs), partagé par toutes les
// matrices, compte en jours du calendrier à partir du jour civil de la société, et lit l'horloge à chaque appel. Horloge simulée
// (mock.timers, Date seulement). Chaque attendu écarte l'ancien calcul (`instant + jours × 86 400 000`, puis jour civil à Paris), qui
// donne, aux mêmes instants : « demain » = 25-10-2026 à 00:30 le 25-10-2026 (jour de 25 heures), « hier » = 25-10-2026 à 23:30 le même
// jour, « demain » = 29-03-2027 à 23:30 le 27-03-2027, « hier » = 27-03-2027 à 00:30 le 29-03-2027, et 04-10-2026 trente jours avant
// le 02-11-2026 à 23:30.
test('jourSociete (#700) : jours du calendrier au fuseau de la société, lus à chaque appel : passage de minuit, passage à l’heure d’hiver et à l’heure d’été, fin de mois et d’année, trente jours en arrière par-dessus le changement d’heure', () => {
  const sous = (instantUtc, lire) => {
    mock.timers.enable({ apis: ['Date'], now: Date.parse(instantUtc) });
    try { return lire(); } finally { mock.timers.reset(); }
  };
  const trois = () => [jourSociete(-1), jourSociete(0), jourSociete(1)];
  // Passage de minuit à Paris (23:00 UTC en hiver) : le même appel, une milliseconde plus tard, rend le jour suivant.
  assert.deepEqual(sous('2026-11-30T22:59:59.999Z', () => { const avant = trois(); mock.timers.tick(1); return [avant, trois()]; }),
    [['29-11-2026', '30-11-2026', '01-12-2026'], ['30-11-2026', '01-12-2026', '02-12-2026']]);
  // Heure d'hiver : le 25-10-2026 dure 25 heures.
  assert.deepEqual(sous('2026-10-24T22:30:00.000Z', trois), ['24-10-2026', '25-10-2026', '26-10-2026'], '00:30 le 25-10-2026');
  assert.deepEqual(sous('2026-10-25T22:30:00.000Z', trois), ['24-10-2026', '25-10-2026', '26-10-2026'], '23:30 le 25-10-2026');
  // Heure d'été : le 28-03-2027 dure 23 heures.
  assert.deepEqual(sous('2027-03-27T22:30:00.000Z', trois), ['26-03-2027', '27-03-2027', '28-03-2027'], '23:30 le 27-03-2027');
  assert.deepEqual(sous('2027-03-28T22:30:00.000Z', trois), ['28-03-2027', '29-03-2027', '30-03-2027'], '00:30 le 29-03-2027');
  // Fin de mois, fin d'année, année bissextile.
  assert.deepEqual(sous('2026-12-31T22:30:00.000Z', trois), ['30-12-2026', '31-12-2026', '01-01-2027'], '23:30 le 31-12-2026');
  assert.deepEqual(sous('2028-02-28T22:30:00.000Z', trois), ['27-02-2028', '28-02-2028', '29-02-2028'], '23:30 le 28-02-2028');
  // Trente et soixante jours en arrière, vingt en avant, depuis 23:30 le 02-11-2026, par-dessus le passage à l'heure d'hiver.
  assert.deepEqual(sous('2026-11-02T22:30:00.000Z', () => [jourSociete(-30), jourSociete(-60), jourSociete(20)]), ['03-10-2026', '03-09-2026', '22-11-2026']);
  // Instant et fuseau donnés : le jour civil de cet instant dans ce fuseau (une date seule stockée à minuit UTC, lue en UTC).
  assert.equal(jourSociete(-1, 'UTC', new Date('2026-11-30T00:00:00.000Z')), '29-11-2026');
  assert.equal(jourSociete(0, 'Pacific/Kiritimati', new Date('2026-11-30T12:00:00.000Z')), '01-12-2026');
  // Veille, jour et lendemain d'une seule lecture de l'horloge.
  assert.deepEqual(sous('2026-10-25T22:30:00.000Z', () => joursDuMoment()), { hier: '24-10-2026', aujourdhui: '25-10-2026', demain: '26-10-2026' });
});
