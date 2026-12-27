// Lot K-5a-1 : abonnement porté par un devis (cadrage du lot K-5, découpage « Après le mode 1 » ; issue de cadrage #1033).
//
// Décisions de Nelson appliquées (réponses du 24-12-2026 aux cartes du cadrage, mot pour mot, #1033) :
//  - 19:19:39 UTC, « Comment un devis doit-il porter un abonnement ? » : « Tout sur le devis, signé » ; conséquence affichée :
//    « Prix par mois, remise, hausse annuelle, périodicité, engagement, reconduction et préavis sont imprimés et signés ; la
//    conversion les recopie tels quels. » ;
//  - 19:18:52 UTC, « Le prix de l'abonnement entre-t-il dans le total et l'acompte du devis ? » : « Non, total et acompte à
//    part » ; conséquence : « Le total et l'acompte du devis restent ceux des prestations uniques ; l'abonnement affiche son
//    propre total par mois et par période. ».
// Réserves de l'avis de l'expert-comptable avant le code (ne vaut pas validation comptable) : R-K5-2 (total d'une période par la
// règle de la facture d'échéance, jamais le total mensuel multiplié), R-K5-3 (le PDF dit sur quoi porte l'acompte ; le total des
// prix uniques ne se lit pas comme le prix complet). Contrôle de cohérence avant le code : B2 (table à part ; mêmes valeurs avec et
// sans abonnement pour ce qui lit les lignes et le total du devis), B5 (une clé `devis:write` n'écrit pas l'abonnement).
// Tout le reste est un choix par défaut du code, à confirmer (droits, messages, devis d'abonnement seul, refus de la duplication,
// textes imprimés des conditions).
//
// Règles prouvées ici, par HTTP réel sur une base PostgreSQL propre au fichier et relecture de la base :
//  1. écriture de `abonnement` par POST et PATCH /api/devis : conditions et lignes enregistrées exactement ; refus avec les
//     messages de la création d'un contrat récurrent (comparés à POST /api/contrats-recurrents) ; remise et taux d'augmentation
//     préremplis depuis les paramètres quand la clé est absente ; `null` retire ; clé absente garde ; ligne existante (`ligneId`)
//     garde sa copie du catalogue ; main d'œuvre du catalogue refusée ;
//  2. devis d'abonnement seul admis, sans acompte (400) ; total et acompte du devis inchangés par l'abonnement ; budgets, heures
//     vendues du chantier et marge de l'intervention identiques avec et sans abonnement (B2) ;
//  3. totaux de l'abonnement au centime (prix par ligne, total d'un mois, total d'une période), égaux à l'aperçu de la facture
//     d'échéance d'un contrat récurrent aux mêmes conditions et lignes (R-K5-2) ;
//  4. contenu signé : empreinte d'un devis sans abonnement inchangée, empreinte d'un devis avec abonnement couvrant conditions,
//     lignes et totaux ; abonnement figé en base après signature (insertion, modification, suppression, vidage) ;
//  5. PDF : texte d'avant le lot sans abonnement ; prix uniques nommés, acompte situé, bloc « Abonnement » avec totaux et
//     conditions ; devis d'abonnement seul ;
//  6. révision (copie à l'identique) et duplication (copie, refusée sans numéro consommé hors des bornes du jour) ;
//  7. droits : comptes qui écrivent les devis, comptes refusés, clé d'intégration refusée (403) sans écriture, clé de lecture ;
//  8. contrôles en base de la migration 20261224200000_abonnement_devis (CHECK, déclencheurs).
//
// Montants (règle 2, classés C) : chaque attendu est écrit en dur ; les jeux sont choisis pour que chaque autre lecture plausible
// donne un autre résultat, et la lecture écartée est écrite en commentaire à côté de l'attendu (calculée hors de l'application en
// décimal exact, BigInt). Jeu A (trimestriel à échoir, remise 2,50 %, prix de période saisi, TVA 20 % et 10 %) :
//  - ligne 1, 0,5 × 30,17 € : mensuel 15,085 → 15,09 (demi-centime au-dessus ; au pair ou tronqué : 15,08) ; période
//    0,5 × 30,17 × 3 × 0,975 = 44,123625 → 44,12 (double arrondi, 15,09 × 3 × 0,975 = 44,13825 → 44,14 ; remise arrondie à
//    part, 45,26 − 1,13 = 44,13 ; sans remise, 45,26) ; équivalent 44,12 ÷ 3 → 14,71 ; remise affichée 2,52 (et non 2,50) ;
//  - ligne 2, 1 × 12,05 € à 10 % : période 35,24625 → 35,25 ; équivalent 11,75 ; remise affichée 2,49 ;
//  - ligne 3, 1,5 × 22,22 €, prix de période saisi 63,31 € : mensuel 33,33 ; période 1,5 × 63,31 = 94,965 → 94,97 (au pair :
//    94,96 ; prix saisi sans la quantité : 63,31 ; prix saisi ignoré : 1,5 × 22,22 × 3 × 0,975 = 97,49) ; remise affichée 5,02 ;
//  - mois : HT 60,47 ; TVA 20 % sur 48,42 = 9,684 → 9,68, 10 % sur 12,05 = 1,205 → 1,21 (demi-centime ; au pair : 1,20) ;
//    TVA 10,89 (ligne par ligne : 3,02 + 1,21 + 6,67 = 10,90) ; TTC 71,36 ;
//  - période : HT 174,34 ; TVA 20 % sur 139,09 = 27,818 → 27,82, 10 % sur 35,25 = 3,525 → 3,53 (demi-centime ; au pair : 3,52) ;
//    TVA 31,35 (ligne par ligne : 8,82 + 3,53 + 18,99 = 31,34) ; TTC 205,69 ; total mensuel × 3 : 181,41 / 32,67 / 214,08 ;
//    équivalents mensuels × 3 : 174,36 HT.
//
// Fichier propre au lot, avec sa base jetable copiée du modèle migré (aides/base-modele.mjs), supprimée à la fin : il règle des
// paramètres (remises, taux d'augmentation, bornes de l'engagement) que d'autres fichiers lisent. Sans TEST_DATABASE_URL, il
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { PDFParse } from 'pdf-parse';
import { empreinteBase, tablesChangees, tablesDeLaBase } from './matrice-droits/outils.mjs';
import { creerBaseMigree } from './aides/base-modele.mjs';
import { desactiverCommercialObligatoireDevis } from './aides/commercial-devis.mjs';

const TITRE = 'Lot K-5a-1 : abonnement porté par un devis (conditions et lignes signées, total et acompte à part, totaux d’un mois et d’une période, PDF, révision, duplication, droits, gardes en base)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Refus, mot pour mot : ceux du lot (devis/abonnement.ts, migration) et ceux de la création d'un contrat récurrent qu'il
// reprend (contratsRecurrents/metier.ts, lignes.ts, augmentation.ts ; commun/tva.ts).
const REFUS = {
  cle: 'L’abonnement d’un devis ne s’écrit que dans une session de l’application, pas avec une clé d’intégration.',
  invalide: 'L’abonnement du devis est invalide.',
  sansLigne: 'L’abonnement du devis porte au moins une ligne.',
  plafond: 'Montant de l’abonnement hors des limites acceptées.',
  ligneInconnue: 'Ligne d’abonnement inconnue : rechargez le devis.',
  ligneNature: 'Une ligne d’abonnement reprise du catalogue garde la nature de sa fiche.',
  acompteSansPrixUnique: 'L’acompte porte sur les prix uniques du devis : sans prix unique, ne cochez pas « Exiger un acompte ».',
  dateDebutPrevue: 'La date de début prévue de l’abonnement doit être valide au format JJ-MM-AAAA, ou vide.',
  corps: 'Client, objet et au moins une ligne sont requis.',
  signe: 'Ce devis est signé : créez une nouvelle révision brouillon pour le modifier.',
  permission: 'Permission requise : devis:write',
  scope: 'Scope requis : devis:write',
  duplication: (raison) => `Duplication impossible : l’abonnement du devis copié ne suit pas les réglages du jour (${raison}). Créez un nouveau devis.`,
  // Base (migration 20261224200000_abonnement_devis ; vidage : migration 20261017120000_catalogue_devis).
  figeBase: 'Devis signé : son abonnement est figé, créez une nouvelle révision.',
  vidage: 'Devis, lignes et signatures : vidage interdit (TRUNCATE).',
  prixPeriodeBaseNonRemisable: 'Ligne d\'abonnement du devis : le prix de la période ne se saisit que sur un abonnement à échoir facturé par trimestre, semestre ou année.',
  prixPeriodeBaseMax: 'Ligne d\'abonnement du devis : le prix de la période dépasse le prix mensuel multiplié par le nombre de mois de la période.',
  conditionsPrixPeriode: 'Abonnement du devis : une ligne porte un prix de période saisi ; la périodicité et le terme ne changent pas en place.',
  // Conditions (création d'un contrat récurrent).
  periodicite: 'Choisissez la périodicité de facturation : mensuelle, trimestrielle, semestrielle ou annuelle.',
  terme: 'Choisissez le terme de facturation : à échoir ou échu.',
  engagementAbsent: 'Indiquez la durée d’engagement, ou aucune pour un contrat sans engagement.',
  engagementBornes: (min, max) => `La durée d’engagement doit être un nombre entier de mois entre ${min} et ${max}, ou aucune pour un contrat sans engagement.`,
  reconductionExigee: 'Avec un engagement, choisissez la reconduction tacite : oui ou non.',
  reconductionSansEngagement: 'Un contrat sans engagement court jusqu’à sa résiliation : il n’a pas de reconduction tacite.',
  dureeReconductionExigee: 'Avec une reconduction tacite, indiquez la durée de chaque reconduction, en mois.',
  dureeReconductionSansReconduction: 'Sans reconduction tacite, le contrat n’a pas de durée de reconduction.',
  dureeReconductionBornes: (min, max) => `La durée de chaque reconduction doit être un nombre entier de mois entre ${min} et ${max}.`,
  preavisExige: 'Indiquez le préavis de résiliation, en mois entiers (0 pour aucun préavis).',
  preavisBornes: (max) => `Le préavis de résiliation doit être un nombre entier de mois entre 0 (aucun préavis) et ${max}.`,
  tauxRemise: 'La remise pour paiement d’avance doit être un pourcentage d’au moins 0 et de moins de 100, deux décimales au plus, ou vide pour aucune remise.',
  remiseNonRemisable: 'La remise pour paiement d’avance ne s’applique qu’à un abonnement à échoir facturé par trimestre, semestre ou année.',
  tauxAugmentation: 'Le taux d’augmentation annuelle des abonnements doit être un pourcentage d’au moins 0 et de moins de 100, deux décimales au plus (0 : aucune augmentation).',
  // Lignes (création d'une ligne de contrat récurrent).
  ligneInvalide: 'Ligne de contrat invalide.',
  designation: 'La désignation d’une ligne doit contenir entre 1 et 500 caractères, sans caractère de contrôle.',
  nature: 'Choisissez la nature de la ligne : prestation ou article.',
  quantite: 'La quantité d’une ligne doit être un nombre positif, trois décimales au plus.',
  prix: 'Le prix unitaire HT d’une ligne doit être un montant positif ou nul, deux décimales au plus.',
  periodePrix: 'Indiquez si le prix de la ligne est par mois ou par an.',
  prixMensuel: 'Le prix d’une ligne d’abonnement est mensuel.',
  prixPeriodeForme: 'Le prix de la période d’une ligne doit être un montant positif ou nul, deux décimales au plus, ou vide.',
  prixPeriodeNonRemisable: 'Le prix de la période ne se saisit que sur une ligne d’un abonnement à échoir facturé par trimestre, semestre ou année.',
  prixPeriodeMax: (maximum, mois) => `Le prix de la période d’une unité doit être compris entre 0,00 € et ${maximum} HT, soit le prix mensuel × ${mois} mois.`,
  tvaAbsente: 'Indiquez le taux de TVA de la ligne.',
  tva: 'Taux de TVA non accepté : 0 %, 5,5 %, 10 % ou 20 %.',
  unite: 'L’unité d’une ligne contient au plus 40 caractères, sans caractère de contrôle.',
  catalogueCouple: 'Référence au catalogue invalide : famille et fiche sont attendues ensemble.',
  catalogueNature: 'La nature de la ligne ne correspond pas à la fiche du catalogue.',
  ficheInactive: 'Fiche catalogue introuvable ou désactivée.',
  mainOeuvre: 'Une main d’œuvre du catalogue ne se reprend pas sur une ligne de contrat récurrent.',
};

// Phrases des conditions, imprimées sur le PDF et comprises dans le contenu signé, mot pour mot (devis/abonnementCalcul.ts,
// conditionsAbonnementImprimees ; rédaction : choix par défaut du code, à confirmer par Nelson). Avis de l'expert-comptable sur
// #1034 : R-1034-1 (la remise du devis n'est jamais attribuée à une ligne dont le prix de la période est fixé), R-1034-2 (prorata
// mois par mois des jours couverts, comme l'échéancier, fractionMensuelle), V-1034-2 (l'empreinte couvre les phrases).
const PHRASES = {
  // Aucune ligne au prix de période fixé.
  remise: (taux) => `Remise pour paiement d’avance : ${taux} %, comprise dans le prix d’une période.`,
  // Certaines lignes, et non toutes, au prix de période fixé ; toutes : aucune phrase de remise.
  remiseSaufFixees: (taux) => `Remise pour paiement d’avance : ${taux} %, comprise dans le prix d’une période, sauf pour les lignes dont le prix de la période est fixé, qui portent leur propre remise.`,
  periodes: {
    1: 'Les périodes de facturation suivent le calendrier : mois civils.',
    3: 'Les périodes de facturation suivent le calendrier : trimestres civils (janvier à mars, avril à juin, juillet à septembre, octobre à décembre).',
    6: 'Les périodes de facturation suivent le calendrier : semestres civils (janvier à juin, juillet à décembre).',
    12: 'Les périodes de facturation suivent le calendrier : années civiles (janvier à décembre).',
  },
  prorata: {
    1: 'Une période incomplète, la première ou la dernière, est facturée au prorata, mois par mois, des jours couverts rapportés aux jours de chaque mois : du 15 au 31 mars, 17/31 du prix du mois.',
    3: 'Une période incomplète, la première ou la dernière, est facturée au prorata, mois par mois, des jours couverts rapportés aux jours de chaque mois : du 15 au 31 mars, 17/31 du tiers du prix du trimestre.',
    6: 'Une période incomplète, la première ou la dernière, est facturée au prorata, mois par mois, des jours couverts rapportés aux jours de chaque mois : du 15 au 31 mars, 17/31 du sixième du prix du semestre.',
    12: 'Une période incomplète, la première ou la dernière, est facturée au prorata, mois par mois, des jours couverts rapportés aux jours de chaque mois : du 15 au 31 mars, 17/31 du douzième du prix de l’année.',
  },
};

// Début annoncé du jeu A : le 1er mars de l'année qui suit celle où le test tourne (jour civil de Paris, fuseau de la société du
// banc). Depuis le lot K-5a-2 (avis de l'expert-comptable sur #1040, V-1040-1), une date de début passée ne se signe pas : ce
// jour reste à venir quel que soit le jour où le test tourne. Les montants du jeu ne dépendent pas de la date de début.
const AN = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric' }).format(new Date())) + 1;
const DEBUT_A = `${AN}-03-01`;
const DEBUT_A_FR = `01-03-${AN}`;

// Jeu A : trimestriel à échoir, remise de 2,50 %, une ligne au prix de période saisi, TVA 20 % et 10 % (lectures écartées :
// en-tête du fichier). Dates au format JJ-MM-AAAA, saisies comme à l'écran.
const CONDITIONS_A = {
  periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12, preavisMois: 1,
  tauxRemise: '2,5', tauxAugmentation: '2,75', dateDebutPrevue: DEBUT_A_FR,
};
const LIGNES_A = [
  { designation: 'TEST Télésurveillance', nature: 'PRESTATION', quantite: '0,5', prixUnitaireHt: '30,17', tauxTva: '20', unite: 'mois' },
  { designation: 'TEST Location du transmetteur', nature: 'ARTICLE', quantite: '1', prixUnitaireHt: '12,05', tauxTva: '10' },
  { designation: 'TEST Maintenance du détecteur', nature: 'PRESTATION', quantite: '1,5', prixUnitaireHt: '22,22', prixPeriodeHt: '63,31', tauxTva: '20' },
];
const abonnementA = (extra = {}) => ({ ...CONDITIONS_A, lignes: LIGNES_A.map((ligne) => ({ ...ligne })), ...extra });
// Prix uniques du devis : 2 × 45 € + 1 × 120 €, TVA 20 % : 210,00 € HT, 42,00 € de TVA, 252,00 € TTC.
const LIGNES_UNIQUES = [
  { designation: 'TEST Pose du transmetteur', nature: 'MAIN_OEUVRE', quantite: 2, prixUnitaireHt: 45, tauxTva: 20 },
  { designation: 'TEST Transmetteur', nature: 'FOURNITURE', quantite: 1, prixUnitaireHt: 120, tauxTva: 20 },
];
// Attendu de l'abonnement A dans la réponse (Decimal rendus en nombres ; dates en ISO, à minuit UTC).
const ATTENDU_A = {
  periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12, preavisMois: 1,
  tauxRemise: 2.5, tauxAugmentation: 2.75, dateDebutPrevue: `${DEBUT_A}T00:00:00.000Z`,
  lignes: [
    // 15,09 : demi-centime au-dessus (15,08 au pair ou tronqué) ; 44,12 : un seul arrondi (44,14 en double arrondi, 44,13 remise
    // arrondie à part, 45,26 sans remise) ; 14,71 : 44,12 ÷ 3 ; 2,52 : remise recalculée sur 45,26 (et non le taux, 2,50).
    { ordre: 0, designation: 'TEST Télésurveillance', nature: 'PRESTATION', quantite: 0.5, prixUnitaireHt: 30.17, prixPeriodeHt: null, tauxTva: 20, unite: 'mois', reference: null, catalogueFamille: null, catalogueId: null, prixMensuelBase: 15.09, prixPeriode: 44.12, equivalentMensuel: 14.71, remiseAffichee: 2.52 },
    // 35,25 : 35,24625 au centime ; 11,75 ; 2,49 sur 36,15 (et non 2,50).
    { ordre: 1, designation: 'TEST Location du transmetteur', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 12.05, prixPeriodeHt: null, tauxTva: 10, unite: null, reference: null, catalogueFamille: null, catalogueId: null, prixMensuelBase: 12.05, prixPeriode: 35.25, equivalentMensuel: 11.75, remiseAffichee: 2.49 },
    // 94,97 : 1,5 × 63,31 = 94,965 au-dessus (94,96 au pair ; 63,31 sans la quantité ; 97,49 prix saisi ignoré) ; 31,66 ; 5,02.
    { ordre: 2, designation: 'TEST Maintenance du détecteur', nature: 'PRESTATION', quantite: 1.5, prixUnitaireHt: 22.22, prixPeriodeHt: 63.31, tauxTva: 20, unite: null, reference: null, catalogueFamille: null, catalogueId: null, prixMensuelBase: 33.33, prixPeriode: 94.97, equivalentMensuel: 31.66, remiseAffichee: 5.02 },
  ],
  totaux: {
    // TVA par taux sur la base cumulée : 9,68 + 1,21 (10,90 ligne par ligne ; 10,88 au pair).
    mensuel: { totalHt: 60.47, totalTva: 10.89, totalTtc: 71.36 },
    // 27,82 + 3,53 (31,34 ligne par ligne ; 31,34 au pair) ; jamais 3 × le mois (181,41 / 32,67 / 214,08).
    periode: { totalHt: 174.34, totalTva: 31.35, totalTtc: 205.69 },
  },
};
// Mêmes valeurs, telles que la base les garde (texte décimal à l'échelle des colonnes).
const BASE_A = {
  conditions: { periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12, preavisMois: 1, tauxRemise: '2.50', tauxAugmentation: '2.75', dateDebutPrevue: `${DEBUT_A} 00:00:00` },
  lignes: [
    { ordre: 0, designation: 'TEST Télésurveillance', nature: 'PRESTATION', quantite: '0.500', prixUnitaireHt: '30.17', prixPeriodeHt: null, tauxTva: '20.00', unite: 'mois', reference: null, catalogueFamille: null, catalogueId: null },
    { ordre: 1, designation: 'TEST Location du transmetteur', nature: 'ARTICLE', quantite: '1.000', prixUnitaireHt: '12.05', prixPeriodeHt: null, tauxTva: '10.00', unite: null, reference: null, catalogueFamille: null, catalogueId: null },
    { ordre: 2, designation: 'TEST Maintenance du détecteur', nature: 'PRESTATION', quantite: '1.500', prixUnitaireHt: '22.22', prixPeriodeHt: '63.31', tauxTva: '20.00', unite: null, reference: null, catalogueFamille: null, catalogueId: null },
  ],
};
// Clés exactes de l'abonnement rendu et de ses lignes : aucune autre (aucun prix d'achat, B5 ; prix calculés par le serveur).
const CLES_ABONNEMENT = ['dateDebutPrevue', 'devisId', 'dureeEngagementMois', 'dureeReconductionMois', 'id', 'lignes', 'periodiciteFacturationMois', 'preavisMois', 'reconductionTacite', 'tauxAugmentation', 'tauxRemise', 'terme', 'totaux'];
const CLES_LIGNE = ['catalogueFamille', 'catalogueId', 'designation', 'devisAbonnementId', 'equivalentMensuel', 'id', 'nature', 'ordre', 'prixMensuelBase', 'prixPeriode', 'prixPeriodeHt', 'prixUnitaireHt', 'quantite', 'reference', 'remiseAffichee', 'tauxTva', 'unite'];

// Identité de la société, exigée par la signature d'un devis (lot 6a-2).
const SOCIETE = {
  raisonSociale: 'TEST Société lot K5', nomCommercial: '', siret: '73282932000074', tvaIntra: '',
  adresse: '1 rue des Devis signés', codePostal: '14000', ville: 'Caen', codePays: 'FR', telephone: '02 31 00 00 05',
  email: 'societe-lot-k5@iris.test', siteWeb: '', piedFacture: 'TEST Pied lot K5', couleurPrimaire: '#0f766e', fuseauHoraire: 'Europe/Paris',
};

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_devis_abonnement_${randomBytes(6).toString('hex')}`;
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenance.toString() });
    const sql = new pg.Client({ connectionString: cible.toString() });
    let baseCreee = false;
    let sqlOuvert = false;

    let request; let app; let prisma; let appPrisma; let jwt;
    let tables = [];
    let rang = 0;
    const suffixe = () => `${Date.now()}-${(rang += 1)}`;
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    const comptes = {};
    const cles = {};
    let client = null;
    const fiches = {};
    let parametresDeDepart = null;

    const creerCompte = async (role, cle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `devis-abonnement.${cle.toLowerCase().replace(/[^a-z0-9]/g, '-')}.${s}@iris.test`, name: `TEST ${cle} ${s}`, role, ...extra } });
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    // Comptes qui portent devis:write (matrice entrees.txt), et un conducteur de travaux à qui le droit est donné.
    const ECRIVENT = () => ['SA', 'AD', 'AD-COM', 'DIR', 'AT', 'COM', 'DC', 'AC', 'CPT', 'CT+devis:write'].map((cle) => [cle, comptes[cle].auth]);
    const SANS_DROIT = () => ['CT', 'RESP', 'TECH'].map((cle) => [cle, comptes[cle].auth]);
    const SA = () => comptes.SA.auth;

    const appeler = (methode, chemin, corps, auth = SA()) => request(app)[methode](chemin).set(auth).send(corps ?? {});
    const ok = async (reponse, statut = 200) => {
      const res = await reponse;
      assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${JSON.stringify(res.body)}`);
      return res.body;
    };
    const corpsDevis = (extra = {}) => ({ clientId: client.id, objet: `TEST Devis K5 ${suffixe()}`, lignes: LIGNES_UNIQUES.map((l) => ({ ...l })), ...extra });
    const creerDevis = (extra = {}, auth = SA(), porte = '/api/devis') => appeler('post', porte, corpsDevis(extra), auth);
    const creerDevisOk = async (extra = {}, auth = SA()) => ok(creerDevis(extra, auth), 201);
    const modifier = (id, corps, auth = SA(), porte = '/api/devis') => appeler('patch', `${porte}/${id}`, corps, auth);
    const signer = (id, auth = SA()) => ok(appeler('post', `/api/devis/${id}/signature`, { signataire: 'TEST Signataire K5', confirme: true }, auth), 201);
    const lireDevis = async (id, auth = SA(), porte = '/api/devis') => {
      const liste = await ok(request(app).get(porte).set(auth));
      const devis = liste.find((d) => d.id === id);
      assert.ok(devis, `devis ${id} absent de ${porte}`);
      return devis;
    };

    // Toute la base, contenu compris ; la dernière utilisation d'une clé (écrite sans attente par /api/v1) n'en est pas.
    const empreinte = () => empreinteBase(prisma, tables, { colonnesIgnorees: { ApiAccessKey: ['dernierUsageLe'] } });
    const refuse = async (appel, statut, message, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      assert.equal(res.body.error, message, quoi);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit (numérotation comprise)`);
      return res;
    };
    // Abonnement tel que la base le garde, en texte décimal exact.
    const abonnementEnBase = async (devisId) => {
      const { rows: [a] } = await sql.query(`SELECT "id", "periodiciteFacturationMois", "terme", "dureeEngagementMois", "reconductionTacite", "dureeReconductionMois", "preavisMois",
        "tauxRemise"::text AS "tauxRemise", "tauxAugmentation"::text AS "tauxAugmentation", to_char("dateDebutPrevue", 'YYYY-MM-DD HH24:MI:SS') AS "dateDebutPrevue"
        FROM "DevisAbonnement" WHERE "devisId" = $1`, [devisId]);
      if (!a) return null;
      const { rows: lignes } = await sql.query(`SELECT "ordre", "designation", "nature", "quantite"::text AS "quantite", "prixUnitaireHt"::text AS "prixUnitaireHt",
        "prixPeriodeHt"::text AS "prixPeriodeHt", "tauxTva"::text AS "tauxTva", "unite", "reference", "catalogueFamille", "catalogueId"
        FROM "DevisLigneAbonnement" WHERE "devisAbonnementId" = $1 ORDER BY "ordre"`, [a.id]);
      const { id, ...conditions } = a;
      return { id, conditions, lignes };
    };
    const sansId = (base) => (base ? { conditions: base.conditions, lignes: base.lignes } : null);
    const idsLignesEnBase = async (devisId) => (await sql.query('SELECT l."id" FROM "DevisLigneAbonnement" l JOIN "DevisAbonnement" a ON a."id" = l."devisAbonnementId" WHERE a."devisId" = $1 ORDER BY l."ordre"', [devisId])).rows.map((r) => r.id);
    // Abonnement rendu, sans ses identifiants ; les clés exactes sont vérifiées.
    const abonnementLisible = (abonnement, quoi) => {
      assert.ok(abonnement, `${quoi} : abonnement attendu`);
      assert.deepEqual(Object.keys(abonnement).sort(), CLES_ABONNEMENT, `${quoi} : clés de l’abonnement`);
      for (const ligne of abonnement.lignes) assert.deepEqual(Object.keys(ligne).sort(), CLES_LIGNE, `${quoi} : clés d’une ligne`);
      const { id: _id, devisId: _devis, lignes, ...reste } = abonnement;
      return { ...reste, lignes: lignes.map(({ id: _l, devisAbonnementId: _a, ...ligne }) => ligne) };
    };
    const totauxDevisEnBase = async (id) => {
      const { rows: [d] } = await sql.query('SELECT "totalHt"::text AS ht, "totalTva"::text AS tva, "totalTtc"::text AS ttc, "acompteExige", "tauxAcompte"::text AS taux FROM "Devis" WHERE "id" = $1', [id]);
      return d;
    };

    // PDF d'un devis, en texte.
    const textePdf = async (id, auth = SA()) => {
      const res = await request(app).get(`/api/devis/${id}/document.pdf`).set(auth).buffer(true)
        .parse((reponse, fin) => { const morceaux = []; reponse.on('data', (m) => morceaux.push(m)); reponse.on('end', () => fin(null, Buffer.concat(morceaux))); });
      assert.equal(res.status, 200, String(res.body));
      assert.equal(res.headers['content-type'], 'application/pdf');
      const lecteur = new PDFParse({ data: res.body });
      try { return (await lecteur.getText()).text; } finally { await lecteur.destroy(); }
    };
    // Texte sur une ligne, sans l'habillage de chaque page (pied de la société, numéro de page, marqueur de page de pdf-parse) :
    // une phrase coupée par un saut de page se lit entière, mot pour mot.
    const aplati = (texte) => texte.replace(new RegExp(`\\s*${SOCIETE.piedFacture}\\s+Page \\d+ / \\d+\\s+-- \\d+ of \\d+ --\\s*`, 'g'), ' ').replace(/\s+/g, ' ');

    // Paramètres de la société (administration) ; chaque test qui les règle remet les valeurs lues au départ.
    const regler = async (valeurs) => ok(appeler('put', '/api/parametres', valeurs));
    const avecParametres = async (valeurs, corps) => {
      try {
        await regler(valeurs);
        await corps();
      } finally {
        await regler(parametresDeDepart);
      }
    };

    // Contrat récurrent aux mêmes conditions et lignes (POST /api/contrats-recurrents) : pour comparer les messages de refus et
    // les montants. Début le 01-01-2025, au début d'un bloc civil de chaque périodicité : la première période est entière et
    // passée, quel que soit le jour où le test tourne.
    const corpsContrat = (conditions, lignes) => ({
      type: 'ABONNEMENT', clientId: client.id, libelle: `TEST Contrat comparé ${suffixe()}`, dateDebut: '01-01-2025', regimeConsommateur: false,
      ...conditions, lignes: lignes.map((l) => (l && typeof l === 'object' && !Array.isArray(l) ? { periodePrix: 'MOIS', ...l, dateDebut: '01-01-2025' } : l)),
    });
    const messageContrat = async (conditions, lignes) => {
      const { dateDebutPrevue: _date, ...options } = conditions;
      const res = await appeler('post', '/api/contrats-recurrents', corpsContrat(options, lignes));
      assert.equal(res.status, 400, `contrat témoin : ${res.status} ${JSON.stringify(res.body)}`);
      return res.body.error;
    };

    before(async () => {
      assert.ok(['127.0.0.1', 'localhost'].includes(source.hostname), 'seul un PostgreSQL local est autorisé');
      assert.notEqual(source.pathname.slice(1), nomBase);
      await administrationPg.connect();
      await creerBaseMigree(administrationPg, nomBase);
      baseCreee = true;
      await sql.connect();
      sqlOuvert = true;
      process.env.DATABASE_URL = cible.toString();
      process.env.NODE_ENV = 'test';
      process.env.JWT_SECRET = 'secret-de-test-uniquement';
      process.env.BREAK_GLASS_EMAIL = 'secours@iris.test';
      process.env.BREAK_GLASS_TOKEN = 'jeton-de-secours-de-test-au-moins-32-caracteres';
      process.env.SUPERADMIN_EMAILS = 'secours@iris.test';
      request = (await import('supertest')).default;
      const serveur = await import('../dist/index.js');
      app = serveur.app;
      appPrisma = serveur.prisma;
      const { PrismaClient } = await import('@prisma/client');
      prisma = new PrismaClient({ datasources: { db: { url: cible.toString() } } });
      jwt = (await import('jsonwebtoken')).default;
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      // Sous-lot I-1c (#1080) : ce fichier signe des devis sans commercial alors que ses comptes comptent un commercial ; le
      // réglage « commercial obligatoire pour signer un devis », activé par défaut, est désactivé sur sa base (comportement
      // d'avant le lot ; aides/commercial-devis.mjs). Les règles du lot sont prouvées par commercial-devis.test.mjs.
      await desactiverCommercialObligatoireDevis(prisma);
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      const secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' } });
      comptes.SA = { ...secours, auth: entete(connexion.body.token) };
      comptes.AD = await creerCompte('ADMIN', 'AD');
      comptes['AD-COM'] = await creerCompte('ADMIN', 'AD-COM', { estCommercial: true });
      for (const [cle, role] of [
        ['DIR', 'DIRECTEUR'], ['AT', 'ASSISTANTE_TECHNIQUE'], ['COM', 'COMMERCIAL'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'],
        ['CPT', 'COMPTABLE'], ['CT', 'CONDUCTEUR_TRAVAUX'], ['RESP', 'RESPONSABLE'], ['TECH', 'TECHNICIEN'],
      ]) comptes[cle] = await creerCompte(role, cle);
      comptes['CT+devis:write'] = await creerCompte('CONDUCTEUR_TRAVAUX', 'CT-DEVIS', { permissions: ['devis:write'] });
      for (const [nom, scopes] of [['ecriture', ['devis:write']], ['lecture', ['devis:read']]]) {
        const cle = await ok(appeler('post', '/api/admin/api-keys', { nom: `TEST Clé K5 ${nom}`, scopes }), 201);
        cles[nom] = entete(cle.apiKey);
      }
      await ok(appeler('put', '/api/company', SOCIETE));
      client = await ok(appeler('post', '/api/clients', { raisonSociale: `TEST Client K5 ${suffixe()}`, siren: String(randomInt(100_000_000, 1_000_000_000)) }), 201);
      await ok(appeler('post', `/api/clients/${client.id}/sites`, { nom: 'TEST Facturation K5', adresse: '3 rue du Prix mensuel', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
      for (const famille of ['prestations', 'articles', 'equipements']) {
        fiches[famille] = await ok(appeler('post', `/api/catalogue/${famille}`, { reference: `TEST-K5-${famille.slice(0, 3).toUpperCase()}-${suffixe()}`, nom: `TEST Fiche ${famille} K5`, prixVenteHt: '80', tauxTva: '20' }), 201);
      }
      fiches.mainOeuvre = await ok(appeler('post', '/api/catalogue/prestations', {
        estMainOeuvre: true, reference: `TEST-K5-MO-${suffixe()}`, nom: 'TEST Main d’œuvre K5', tauxTva: '20',
        prixVenteHt: '45.50', prixJourHorsContratHt: '320', prixHeureSousContratHt: '40', prixJourSousContratHt: '280.25', heuresParJour: '7.5',
      }), 201);
      const p = await prisma.parametres.findUniqueOrThrow({ where: { id: 'singleton' } });
      parametresDeDepart = {
        tauxRemiseTrimestrielle: p.tauxRemiseTrimestrielle === null ? null : p.tauxRemiseTrimestrielle.toString(),
        tauxRemiseSemestrielle: p.tauxRemiseSemestrielle === null ? null : p.tauxRemiseSemestrielle.toString(),
        tauxRemiseAnnuelle: p.tauxRemiseAnnuelle === null ? null : p.tauxRemiseAnnuelle.toString(),
        tauxAugmentationAbonnements: p.tauxAugmentationAbonnements.toString(),
        engagementMinMois: p.engagementMinMois, engagementMaxMois: p.engagementMaxMois,
      };
      // Base neuve : remises vides, aucune augmentation, engagement de 12 à 60 mois (valeurs du schéma, lues).
      assert.deepEqual(parametresDeDepart, { tauxRemiseTrimestrielle: null, tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: null, tauxAugmentationAbonnements: '0', engagementMinMois: 12, engagementMaxMois: 60 });
      tables = await tablesDeLaBase(prisma);
      assert.ok(tables.includes('DevisAbonnement') && tables.includes('DevisLigneAbonnement') && tables.includes('SequenceAffaire'), `tables relevées : ${tables.join(', ')}`);
    });

    after(async () => {
      await prisma?.$disconnect().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      if (sqlOuvert) await sql.end().catch(() => {});
      try {
        for (let essai = 1; baseCreee; essai += 1) {
          try {
            await administrationPg.query(`DROP DATABASE IF EXISTS "${nomBase}" WITH (FORCE)`);
            baseCreee = false;
          } catch (erreur) {
            if (essai >= 3) throw erreur;
            await new Promise((r) => setTimeout(r, 500));
          }
        }
      } finally {
        await administrationPg.end().catch(() => {});
      }
    });

    // ==================================================================================================================
    // Section 1 : écriture de l'abonnement (création, modification), droits.
    // ==================================================================================================================

    // Réponse « Tout sur le devis, signé » et « Non, total et acompte à part » : conditions et lignes rangées à part des lignes à
    // prix unique, total et acompte du devis ceux des prix uniques. Par chaque compte qui écrit les devis (droits : choix par
    // défaut, ceux des lignes du devis). Lectures écartées : abonnement compté dans le total (210 + 60,47 ou + 174,34) ; acompte
    // calculé sur un total qui le comprend ; valeurs arrondies ou converties à l'enregistrement.
    test('création en session par chaque compte qui écrit les devis : conditions et lignes de l’abonnement enregistrées exactement, à part des lignes à prix unique ; total et acompte du devis restent ceux des prix uniques', async () => {
      for (const [compte, auth] of ECRIVENT()) {
        const devis = await creerDevisOk({ acompteExige: true, tauxAcompte: 30, abonnement: abonnementA() }, auth);
        assert.deepEqual(abonnementLisible(devis.abonnement, compte), ATTENDU_A, `${compte} : abonnement rendu`);
        assert.deepEqual(sansId(await abonnementEnBase(devis.id)), BASE_A, `${compte} : abonnement en base`);
        assert.deepEqual([devis.totalHt, devis.totalTva, devis.totalTtc, devis.acompteExige, devis.tauxAcompte], [210, 42, 252, true, 30], `${compte} : total et acompte du devis`);
        assert.deepEqual(await totauxDevisEnBase(devis.id), { ht: '210.00', tva: '42.00', ttc: '252.00', acompteExige: true, taux: '30.00' }, `${compte} : total en base`);
        assert.equal((await sql.query('SELECT count(*)::int AS n FROM "DevisLigne" WHERE "devisId" = $1', [devis.id])).rows[0].n, 2, `${compte} : seules les deux lignes à prix unique sont des lignes du devis`);
      }
      // Sans abonnement, la clé est rendue à null (création, liste, clé de lecture).
      const sans = await creerDevisOk();
      assert.equal(sans.abonnement, null);
      assert.equal((await lireDevis(sans.id)).abonnement, null);
      assert.equal((await lireDevis(sans.id, cles.lecture, '/api/v1/devis')).abonnement, null);
      assert.equal(await abonnementEnBase(sans.id), null);
    });

    test('comptes sans droit d’écrire les devis : 403 avant toute lecture de l’abonnement, en création et en modification, rien n’est écrit', async () => {
      const devis = await creerDevisOk({ abonnement: abonnementA() });
      for (const [compte, auth] of SANS_DROIT()) {
        await refuse(() => creerDevis({ abonnement: abonnementA() }, auth), 403, REFUS.permission, `${compte}, création`);
        await refuse(() => modifier(devis.id, corpsDevis({ abonnement: null }), auth), 403, REFUS.permission, `${compte}, modification`);
      }
      assert.deepEqual(sansId(await abonnementEnBase(devis.id)), BASE_A);
    });

    // Contrôle de cohérence avant le code, B5 : la clé `devis:write` n'écrit pas l'abonnement (le plus restrictif, choix par
    // défaut) ; sa modification sans la clé « abonnement » le garde en place ; la clé de lecture le lit, prix et totaux compris.
    // Lectures écartées : clé ignorée en silence (201 sans abonnement) ; refus après la numérotation ; `null` admis par clé
    // (retrait de l'abonnement par une clé) ; abonnement retiré par une modification qui ne l'envoie pas.
    test('clé d’intégration : la clé « abonnement » (objet ou null) est refusée (403, message exact) en création et en modification, sans écriture ni numéro consommé ; sans elle, la modification par clé garde l’abonnement ; la clé de lecture lit l’abonnement et ses totaux', async () => {
      await refuse(() => creerDevis({ abonnement: abonnementA() }, cles.ecriture, '/api/v1/devis'), 403, REFUS.cle, 'clé, création avec abonnement');
      await refuse(() => creerDevis({ abonnement: null }, cles.ecriture, '/api/v1/devis'), 403, REFUS.cle, 'clé, création avec abonnement null');
      await refuse(() => creerDevis({ lignes: [], abonnement: abonnementA() }, cles.ecriture, '/api/v1/devis'), 403, REFUS.cle, 'clé, devis d’abonnement seul');
      const devis = await creerDevisOk({ abonnement: abonnementA() });
      const idsAvant = await idsLignesEnBase(devis.id);
      await refuse(() => modifier(devis.id, corpsDevis({ abonnement: abonnementA({ preavisMois: 2 }) }), cles.ecriture, '/api/v1/devis'), 403, REFUS.cle, 'clé, modification de l’abonnement');
      await refuse(() => modifier(devis.id, corpsDevis({ abonnement: null }), cles.ecriture, '/api/v1/devis'), 403, REFUS.cle, 'clé, retrait de l’abonnement');
      // Sans la clé « abonnement » : la modification passe, l'abonnement reste tel quel (mêmes lignes en base, mêmes identifiants).
      const modifie = await ok(modifier(devis.id, corpsDevis({ objet: 'TEST Objet modifié par clé', lignes: [LIGNES_UNIQUES[0]] }), cles.ecriture, '/api/v1/devis'));
      assert.equal(modifie.objet, 'TEST Objet modifié par clé');
      assert.deepEqual(abonnementLisible(modifie.abonnement, 'clé, modification'), ATTENDU_A);
      assert.deepEqual([modifie.totalHt, modifie.totalTva, modifie.totalTtc], [90, 18, 108], 'clé, modification : total des seuls prix uniques');
      assert.deepEqual(sansId(await abonnementEnBase(devis.id)), BASE_A);
      assert.deepEqual(await idsLignesEnBase(devis.id), idsAvant, 'clé, modification : lignes de l’abonnement non réécrites');
      // Lecture par clé devis:read (et refus d'écrire par cette clé).
      assert.deepEqual(abonnementLisible((await lireDevis(devis.id, cles.lecture, '/api/v1/devis')).abonnement, 'clé de lecture'), ATTENDU_A);
      await refuse(() => creerDevis({ abonnement: abonnementA() }, cles.lecture, '/api/v1/devis'), 403, REFUS.scope, 'clé de lecture, création');
    });

    // Lecture des options comme à la création d'un contrat récurrent (lireOptionsContrat) : remise de la société pour la
    // périodicité et taux d'augmentation de la société quand la clé est absente ; une remise envoyée vide veut dire « sans
    // remise ». Valeurs de banc distinctes par périodicité (3,5 ; 4,25 ; 7,77), pour écarter la remise d'une autre périodicité ;
    // taux d'augmentation 1,5, distinct de 0 (schéma) et de 2,75 (jeu A). Le contrat témoin, créé aux mêmes options sans les clés,
    // reçoit les mêmes taux. Copie figée : un paramètre changé ensuite ne change pas l'abonnement enregistré ; une modification
    // qui renvoie l'abonnement sans la clé reprend le paramètre du jour.
    test('remise et taux d’augmentation préremplis depuis les paramètres quand la clé est absente, comme pour un contrat récurrent ; remise vide = aucune ; mensuel ou à terme échu : aucune remise ; copie figée ensuite', async () => {
      await avecParametres({ tauxRemiseTrimestrielle: '3,5', tauxRemiseSemestrielle: '4,25', tauxRemiseAnnuelle: '7,77', tauxAugmentationAbonnements: '1,5' }, async () => {
        const cas = [
          ['trimestriel à échoir, clés absentes', { periodiciteFacturationMois: 3, terme: 'A_ECHOIR' }, '3.50', '1.50'],
          ['semestriel à échoir, clés absentes', { periodiciteFacturationMois: 6, terme: 'A_ECHOIR' }, '4.25', '1.50'],
          ['annuel à échoir, clés absentes', { periodiciteFacturationMois: 12, terme: 'A_ECHOIR' }, '7.77', '1.50'],
          ['mensuel à échoir, clés absentes', { periodiciteFacturationMois: 1, terme: 'A_ECHOIR' }, null, '1.50'],
          ['trimestriel échu, clés absentes', { periodiciteFacturationMois: 3, terme: 'ECHU' }, null, '1.50'],
          ['trimestriel à échoir, remise null', { periodiciteFacturationMois: 3, terme: 'A_ECHOIR', tauxRemise: null }, null, '1.50'],
          ['trimestriel à échoir, remise vide', { periodiciteFacturationMois: 3, terme: 'A_ECHOIR', tauxRemise: '' }, null, '1.50'],
          ['trimestriel à échoir, remise et taux saisis', { periodiciteFacturationMois: 3, terme: 'A_ECHOIR', tauxRemise: '2,5', tauxAugmentation: '0' }, '2.50', '0.00'],
        ];
        for (const [quoi, options, remise, hausse] of cas) {
          const conditions = { dureeEngagementMois: null, preavisMois: 1, ...options };
          const devis = await creerDevisOk({ abonnement: { ...conditions, lignes: [LIGNES_A[1]] } });
          const enBase = await abonnementEnBase(devis.id);
          assert.deepEqual([enBase.conditions.tauxRemise, enBase.conditions.tauxAugmentation], [remise, hausse], `${quoi} : en base`);
          const contrat = await ok(appeler('post', '/api/contrats-recurrents', corpsContrat(conditions, [LIGNES_A[1]])), 201);
          assert.deepEqual([devis.abonnement.tauxRemise, devis.abonnement.tauxAugmentation], [contrat.tauxRemise, contrat.tauxAugmentation], `${quoi} : mêmes taux que le contrat récurrent créé aux mêmes options`);
        }
        // Copie figée : l'abonnement enregistré garde 3,50 et 1,50 une fois les paramètres changés.
        const devis = await creerDevisOk({ abonnement: { periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 1, lignes: [LIGNES_A[1]] } });
        await regler({ tauxRemiseTrimestrielle: '9', tauxAugmentationAbonnements: '4' });
        assert.deepEqual([(await abonnementEnBase(devis.id)).conditions.tauxRemise, (await abonnementEnBase(devis.id)).conditions.tauxAugmentation], ['3.50', '1.50'], 'paramètres changés : abonnement inchangé');
        const relu = await lireDevis(devis.id);
        assert.deepEqual([relu.abonnement.tauxRemise, relu.abonnement.totaux.periode], [3.5, { totalHt: 34.88, totalTva: 3.49, totalTtc: 38.37 }], 'paramètres changés : totaux relus inchangés (12,05 × 3 × 0,965 = 34,88475 → 34,88)');
        // Une modification qui ne renvoie pas l'abonnement le garde ; une modification qui le renvoie sans les clés prend le jour.
        await ok(modifier(devis.id, corpsDevis()));
        assert.equal((await abonnementEnBase(devis.id)).conditions.tauxRemise, '3.50', 'modification sans la clé « abonnement » : remise gardée');
        await ok(modifier(devis.id, corpsDevis({ abonnement: { periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 1, lignes: [LIGNES_A[1]] } })));
        assert.deepEqual([(await abonnementEnBase(devis.id)).conditions.tauxRemise, (await abonnementEnBase(devis.id)).conditions.tauxAugmentation], ['9.00', '4.00'], 'abonnement renvoyé sans les clés : paramètres du jour');
      });
    });

    // Mêmes refus qu'à la création d'un contrat récurrent : chaque message est comparé, mot pour mot, à celui de
    // POST /api/contrats-recurrents aux mêmes options, et au texte attendu. Aucun devis écrit, aucun numéro consommé.
    test('conditions refusées (400) avec les messages de la création d’un contrat récurrent, en création et en modification, sans écriture ni numéro consommé', async () => {
      const devis = await creerDevisOk({ abonnement: abonnementA() });
      const sans = (cle) => { const { [cle]: _retire, ...reste } = CONDITIONS_A; return reste; };
      const cas = [
        ['périodicité de 2 mois', { ...CONDITIONS_A, periodiciteFacturationMois: 2 }, REFUS.periodicite],
        ['périodicité absente', sans('periodiciteFacturationMois'), REFUS.periodicite],
        ['terme inconnu', { ...CONDITIONS_A, terme: 'MENSUEL' }, REFUS.terme],
        ['engagement absent', sans('dureeEngagementMois'), REFUS.engagementAbsent],
        ['engagement sous la borne (6 mois)', { ...CONDITIONS_A, dureeEngagementMois: 6 }, REFUS.engagementBornes(12, 60)],
        ['engagement au-delà de la borne (61 mois)', { ...CONDITIONS_A, dureeEngagementMois: 61 }, REFUS.engagementBornes(12, 60)],
        ['engagement non entier', { ...CONDITIONS_A, dureeEngagementMois: '12,5' }, REFUS.engagementBornes(12, 60)],
        ['reconduction absente avec un engagement', sans('reconductionTacite'), REFUS.reconductionExigee],
        ['reconduction écrite en texte', { ...CONDITIONS_A, reconductionTacite: 'true' }, REFUS.reconductionExigee],
        ['reconduction sans engagement', { ...sans('dureeReconductionMois'), dureeEngagementMois: null, reconductionTacite: false }, REFUS.reconductionSansEngagement],
        ['durée de reconduction absente', sans('dureeReconductionMois'), REFUS.dureeReconductionExigee],
        ['durée de reconduction hors bornes', { ...CONDITIONS_A, dureeReconductionMois: 6 }, REFUS.dureeReconductionBornes(12, 60)],
        ['durée de reconduction sans reconduction', { ...CONDITIONS_A, reconductionTacite: false }, REFUS.dureeReconductionSansReconduction],
        ['préavis absent', sans('preavisMois'), REFUS.preavisExige],
        ['préavis vide', { ...CONDITIONS_A, preavisMois: '' }, REFUS.preavisExige],
        ['préavis négatif', { ...CONDITIONS_A, preavisMois: -1 }, REFUS.preavisBornes(60)],
        ['préavis au-delà de l’engagement maximal', { ...CONDITIONS_A, preavisMois: 61 }, REFUS.preavisBornes(60)],
        ['remise de 100 %', { ...CONDITIONS_A, tauxRemise: 100 }, REFUS.tauxRemise],
        ['remise à trois décimales', { ...CONDITIONS_A, tauxRemise: '2,555' }, REFUS.tauxRemise],
        ['remise à terme échu', { ...CONDITIONS_A, terme: 'ECHU' }, REFUS.remiseNonRemisable],
        ['remise en mensuel', { ...CONDITIONS_A, periodiciteFacturationMois: 1 }, REFUS.remiseNonRemisable],
        ['taux d’augmentation de 100 %', { ...CONDITIONS_A, tauxAugmentation: 100 }, REFUS.tauxAugmentation],
        ['taux d’augmentation vide', { ...CONDITIONS_A, tauxAugmentation: '' }, REFUS.tauxAugmentation],
        ['taux d’augmentation négatif', { ...CONDITIONS_A, tauxAugmentation: -1 }, REFUS.tauxAugmentation],
      ];
      for (const [quoi, conditions, message] of cas) {
        assert.equal(await messageContrat(conditions, LIGNES_A), message, `${quoi} : message du contrat témoin`);
        await refuse(() => creerDevis({ abonnement: { ...conditions, lignes: LIGNES_A } }), 400, message, `${quoi}, création`);
        await refuse(() => modifier(devis.id, corpsDevis({ abonnement: { ...conditions, lignes: LIGNES_A } })), 400, message, `${quoi}, modification`);
      }
      // Date de début prévue : facultative (absente, null ou vide), sinon une date valide.
      for (const date of ['31-02-2027', '2027-13-01', '1er mars 2027', 20270301]) {
        await refuse(() => creerDevis({ abonnement: abonnementA({ dateDebutPrevue: date }) }), 400, REFUS.dateDebutPrevue, `date de début prévue ${date}`);
      }
      for (const date of [null, '', '   ']) {
        const cree = await creerDevisOk({ abonnement: abonnementA({ dateDebutPrevue: date }) });
        assert.equal((await abonnementEnBase(cree.id)).conditions.dateDebutPrevue, null, `date de début prévue ${JSON.stringify(date)} : vide`);
      }
      const isoAdmise = await creerDevisOk({ abonnement: abonnementA({ dateDebutPrevue: '2027-03-01' }) });
      assert.equal((await abonnementEnBase(isoAdmise.id)).conditions.dateDebutPrevue, '2027-03-01 00:00:00', 'date AAAA-MM-JJ du champ natif admise, à minuit');
      // Abonnement mal formé ou sans ligne.
      for (const [quoi, valeur] of [['liste', [CONDITIONS_A]], ['texte', 'mensuel'], ['nombre', 3], ['booléen', true]]) {
        await refuse(() => creerDevis({ abonnement: valeur }), 400, REFUS.invalide, `abonnement en ${quoi}`);
      }
      for (const [quoi, lignes] of [['sans lignes', undefined], ['lignes vides', []], ['lignes en objet', { 0: LIGNES_A[0] }]]) {
        await refuse(() => creerDevis({ abonnement: { ...CONDITIONS_A, lignes } }), 400, REFUS.sansLigne, `abonnement ${quoi}`);
      }
      assert.deepEqual(sansId(await abonnementEnBase(devis.id)), BASE_A, 'abonnement du devis modifié inchangé');
    });

    // Lignes : natures PRESTATION ou ARTICLE (C2 du cadrage ; MAIN_OEUVRE et FOURNITURE sont des natures de lignes de devis), prix
    // mensuel, prix de période saisi borné au prix mensuel × nombre de mois (66,66 € pour 22,22 € au trimestre), TVA française,
    // copie du catalogue sans main d'œuvre. Messages comparés à ceux du contrat témoin. Plafond : celui des pièces.
    test('lignes refusées (400) avec les messages de la création d’un contrat récurrent : nature, quantité, prix, prix par an, prix de période, TVA, désignation, unité, référence au catalogue ; plafond du montant', async () => {
      const ligne = (extra = {}) => ({ ...LIGNES_A[2], ...extra });
      const cas = [
        ['ligne en texte', 'TEST ligne', REFUS.ligneInvalide],
        ['désignation vide', ligne({ designation: '  ' }), REFUS.designation],
        ['désignation à caractère de contrôle', ligne({ designation: 'TEST\u0007Bip' }), REFUS.designation],
        ['nature main d’œuvre (nature de devis)', ligne({ nature: 'MAIN_OEUVRE' }), REFUS.nature],
        ['nature fourniture (nature de devis)', ligne({ nature: 'FOURNITURE' }), REFUS.nature],
        ['quantité nulle', ligne({ quantite: 0 }), REFUS.quantite],
        ['quantité à quatre décimales', ligne({ quantite: '1,2345' }), REFUS.quantite],
        ['prix négatif', ligne({ prixUnitaireHt: -1 }), REFUS.prix],
        ['prix à trois décimales', ligne({ prixUnitaireHt: '22,222' }), REFUS.prix],
        ['prix par an', ligne({ periodePrix: 'AN', prixPeriodeHt: null }), REFUS.prixMensuel],
        ['base du prix inconnue', ligne({ periodePrix: 'SEMAINE' }), REFUS.periodePrix],
        ['prix de période négatif', ligne({ prixPeriodeHt: -1 }), REFUS.prixPeriodeForme],
        ['prix de période au-delà du prix mensuel × 3', ligne({ prixPeriodeHt: '66,67' }), REFUS.prixPeriodeMax('66,66 €', 3)],
        ['TVA absente', ligne({ tauxTva: '' }), REFUS.tvaAbsente],
        ['TVA de 7 %', ligne({ tauxTva: 7 }), REFUS.tva],
        ['TVA de 2,1 %', ligne({ tauxTva: '2,1' }), REFUS.tva],
        ['unité trop longue', ligne({ unite: 'u'.repeat(41) }), REFUS.unite],
        ['famille sans fiche', ligne({ catalogueFamille: 'prestations' }), REFUS.catalogueCouple],
        ['fiche sans famille', ligne({ catalogueId: fiches.prestations.id }), REFUS.catalogueCouple],
        ['nature contraire à la fiche', ligne({ nature: 'ARTICLE', catalogueFamille: 'prestations', catalogueId: fiches.prestations.id }), REFUS.catalogueNature],
      ];
      for (const [quoi, valeur, message] of cas) {
        const lignes = [LIGNES_A[0], valeur];
        assert.equal(await messageContrat(CONDITIONS_A, lignes), message, `${quoi} : message du contrat témoin`);
        await refuse(() => creerDevis({ abonnement: { ...CONDITIONS_A, lignes } }), 400, message, `${quoi}, création`);
      }
      // Prix de période saisi sur un abonnement qui n'est pas « à échoir, par trimestre, semestre ou année ».
      for (const [quoi, conditions] of [['à terme échu', { terme: 'ECHU', tauxRemise: null }], ['mensuel', { periodiciteFacturationMois: 1, tauxRemise: null }]]) {
        const avec = { ...CONDITIONS_A, ...conditions };
        assert.equal(await messageContrat(avec, LIGNES_A), REFUS.prixPeriodeNonRemisable, `prix de période ${quoi} : contrat témoin`);
        await refuse(() => creerDevis({ abonnement: { ...avec, lignes: LIGNES_A } }), 400, REFUS.prixPeriodeNonRemisable, `prix de période ${quoi}`);
      }
      // Borne du prix de période atteinte : admise (66,66 € pour 22,22 € au trimestre ; 1,5 × 66,66 = 99,99 €, sans remise).
      const borne = await creerDevisOk({ abonnement: { ...CONDITIONS_A, lignes: [ligne({ prixPeriodeHt: '66,66' })] } });
      assert.deepEqual([borne.abonnement.lignes[0].prixPeriode, borne.abonnement.lignes[0].remiseAffichee], [99.99, 0], 'prix de période à la borne');
      // Plafond : le total d'une période ou d'un mois ne dépasse pas celui des pièces (9 999 999 999,99 €). 1 000 × 9 999 999 999,99 €.
      await refuse(() => creerDevis({ abonnement: { ...CONDITIONS_A, tauxRemise: null, lignes: [{ ...LIGNES_A[1], quantite: 1000, prixUnitaireHt: '9999999999,99' }] } }), 400, REFUS.plafond, 'plafond');
      // Chaque branche du plafond, seule en cause (audit des montants de #1034) :
      // - période seule au-delà : 1 × 4 000 000 000,00 € par mois, TVA 0 %, trimestre sans remise = 12 000 000 000,00 € (le mois, 4 000 000 000,00 €, reste sous le plafond) ;
      await refuse(() => creerDevis({ abonnement: { ...CONDITIONS_A, tauxRemise: null, lignes: [{ ...LIGNES_A[1], quantite: 1, prixUnitaireHt: '4000000000', tauxTva: '0' }] } }), 400, REFUS.plafond, 'plafond : période seule au-delà');
      // - mois seul au-delà : 2 × 9 999 999 999,99 € par mois, prix de période saisi à 0 € (la période, 0 €, reste sous le plafond) ;
      await refuse(() => creerDevis({ abonnement: { ...CONDITIONS_A, tauxRemise: null, lignes: [{ ...LIGNES_A[1], quantite: 2, prixUnitaireHt: '9999999999,99', prixPeriodeHt: '0', tauxTva: '0' }] } }), 400, REFUS.plafond, 'plafond : mois seul au-delà');
      // - TTC au-delà, HT en deçà : 9 000 000 000,00 € HT par mois à 20 %, 10 800 000 000,00 € TTC (lecture écartée : plafond sur le HT) ;
      await refuse(() => creerDevis({ abonnement: { periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 0, lignes: [{ ...LIGNES_A[1], quantite: 1, prixUnitaireHt: '9000000000', tauxTva: '20' }] } }), 400, REFUS.plafond, 'plafond : TTC au-delà, HT en deçà');
      // - borne atteinte, admise : 1 × 9 999 999 999,99 € par mois, TVA 0 %, mensuel (lecture écartée : borne exclue).
      const aLaBorne = await creerDevisOk({ abonnement: { periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 0, lignes: [{ ...LIGNES_A[1], quantite: 1, prixUnitaireHt: '9999999999,99', tauxTva: '0' }] } });
      assert.deepEqual(aLaBorne.abonnement.totaux.periode, { totalHt: 9999999999.99, totalTva: 0, totalTtc: 9999999999.99 }, 'plafond atteint : admis');
      // Le prix d'achat n'existe pas sur une ligne d'abonnement : envoyé, il n'est ni lu ni rendu.
      const avecAchat = await creerDevisOk({ abonnement: { ...CONDITIONS_A, lignes: [{ ...LIGNES_A[1], prixAchatUnitaireHt: 7.77, reference: 'TEST-REF-SAISIE' }] } });
      assert.ok(!('prixAchatUnitaireHt' in avecAchat.abonnement.lignes[0]), 'aucun prix d’achat rendu');
      assert.equal((await abonnementEnBase(avecAchat.id)).lignes[0].reference, null, 'une référence ne vient que d’une fiche du catalogue');
    });

    // Fiche du catalogue lue en base (désactivée, inexistante, main d'œuvre, refusée sur une ligne de contrat récurrent : réponse
    // de Nelson du 29-11-2026, « Main d'oeuvre du catalogue : refusé sur une ligne de contrat ») : même message que le contrat
    // témoin, et, comme tout refus d'une saisie de devis (lots devis et acompte : « à la création aucun numéro n'est consommé » ;
    // duplication « sans consommer de numéro »), ni écriture ni numéro consommé. En modification, aucun numéro n'est en jeu.
    test('ligne reprise d’une fiche désactivée, inexistante ou d’une main d’œuvre du catalogue : 400 au message du contrat récurrent, sans écriture ni numéro consommé, en modification comme en création', async () => {
      const desactivee = await ok(appeler('post', '/api/catalogue/articles', { reference: `TEST-K5-DESACTIVEE-${suffixe()}`, nom: 'TEST Article désactivé', prixVenteHt: '10', tauxTva: '20' }), 201);
      await ok(appeler('delete', `/api/catalogue/articles/${desactivee.id}`));
      const devis = await creerDevisOk({ abonnement: abonnementA() });
      const ligne = (extra = {}) => ({ ...LIGNES_A[2], prixPeriodeHt: null, ...extra });
      for (const [quoi, valeur, message] of [
        ['fiche désactivée', ligne({ nature: 'ARTICLE', catalogueFamille: 'articles', catalogueId: desactivee.id }), REFUS.ficheInactive],
        ['fiche inexistante', ligne({ nature: 'ARTICLE', catalogueFamille: 'articles', catalogueId: 'inexistante' }), REFUS.ficheInactive],
        ['main d’œuvre du catalogue', ligne({ nature: 'PRESTATION', catalogueFamille: 'prestations', catalogueId: fiches.mainOeuvre.id }), REFUS.mainOeuvre],
      ]) {
        const lignes = [LIGNES_A[0], valeur];
        assert.equal(await messageContrat(CONDITIONS_A, lignes), message, `${quoi} : message du contrat témoin`);
        await refuse(() => modifier(devis.id, corpsDevis({ abonnement: { ...CONDITIONS_A, lignes } })), 400, message, `${quoi}, modification`);
        await refuse(() => creerDevis({ abonnement: { ...CONDITIONS_A, lignes } }), 400, message, `${quoi}, création`);
      }
      assert.deepEqual(sansId(await abonnementEnBase(devis.id)), BASE_A);
    });

    // Copie du catalogue (C2) : la ligne garde la référence, la famille et l'identifiant de la fiche ; une ligne existante
    // (`ligneId`) garde sa copie même si la fiche change ou est désactivée (comme une ligne à prix unique, lot pilote 2, A8).
    test('copie du catalogue : référence, famille et fiche copiées (prestation, article, équipement) ; une ligne existante (ligneId) garde sa copie après modification ou désactivation de la fiche ; ligneId inconnu, en double ou d’un autre devis refusé ; nature d’une ligne du catalogue gardée', async () => {
      const prestation = await ok(appeler('post', '/api/catalogue/prestations', { reference: `TEST-K5-COPIE-PRE-${suffixe()}`, nom: 'TEST Télésurveillance du catalogue', prixVenteHt: '80', tauxTva: '20' }), 201);
      const equipement = await ok(appeler('post', '/api/catalogue/equipements', { reference: `TEST-K5-COPIE-EQU-${suffixe()}`, nom: 'TEST Détecteur du catalogue', prixVenteHt: '80', tauxTva: '20' }), 201);
      const lignes = [
        { designation: 'TEST Télésurveillance reprise', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: '29,90', tauxTva: '20', catalogueFamille: 'prestations', catalogueId: prestation.id },
        { designation: 'TEST Article repris', nature: 'ARTICLE', quantite: 2, prixUnitaireHt: '3,10', tauxTva: '10', catalogueFamille: 'articles', catalogueId: fiches.articles.id },
        { designation: 'TEST Détecteur repris', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: '4,99', tauxTva: '20', catalogueFamille: 'equipements', catalogueId: equipement.id },
      ];
      const devis = await creerDevisOk({ abonnement: { ...CONDITIONS_A, lignes } });
      const copie = (await abonnementEnBase(devis.id)).lignes.map((l) => [l.reference, l.catalogueFamille, l.catalogueId, l.prixUnitaireHt, l.tauxTva]);
      assert.deepEqual(copie, [
        [prestation.reference, 'prestations', prestation.id, '29.90', '20.00'],
        [fiches.articles.reference, 'articles', fiches.articles.id, '3.10', '10.00'],
        [equipement.reference, 'equipements', equipement.id, '4.99', '20.00'],
      ], 'copie du catalogue, prix et TVA saisis gardés');
      // Fiches renommées, repricées, désactivées : la modification qui reprend les lignes par leur identifiant garde leur copie.
      await ok(appeler('put', `/api/catalogue/prestations/${prestation.id}`, { reference: `${prestation.reference}-RENOMMEE`, nom: 'TEST Renommée', prixVenteHt: '999.99', tauxTva: '5.5' }));
      await ok(appeler('delete', `/api/catalogue/prestations/${prestation.id}`));
      await ok(appeler('delete', `/api/catalogue/equipements/${equipement.id}`));
      const existantes = devis.abonnement.lignes;
      const reprises = existantes.map((l, i) => ({ ligneId: l.id, designation: `${l.designation} modifiée`, nature: l.nature, quantite: i + 1, prixUnitaireHt: l.prixUnitaireHt, tauxTva: l.tauxTva }));
      const modifie = await ok(modifier(devis.id, corpsDevis({ abonnement: { ...CONDITIONS_A, lignes: reprises } })));
      assert.deepEqual((await abonnementEnBase(devis.id)).lignes.map((l) => [l.designation, l.quantite, l.reference, l.catalogueFamille, l.catalogueId]), [
        ['TEST Télésurveillance reprise modifiée', '1.000', prestation.reference, 'prestations', prestation.id],
        ['TEST Article repris modifiée', '2.000', fiches.articles.reference, 'articles', fiches.articles.id],
        ['TEST Détecteur repris modifiée', '3.000', equipement.reference, 'equipements', equipement.id],
      ], 'lignes reprises : copie gardée, saisie modifiée');
      // Une nouvelle ligne qui reprend une fiche désactivée est refusée ; les identifiants rendus par la modification valent.
      const nouvelles = modifie.abonnement.lignes;
      await refuse(() => modifier(devis.id, corpsDevis({ abonnement: { ...CONDITIONS_A, lignes: [lignes[0]] } })), 400, REFUS.ficheInactive, 'nouvelle ligne d’une fiche désactivée');
      const autre = await creerDevisOk({ abonnement: abonnementA() });
      const repriseDe = (l, extra = {}) => ({ ligneId: l.id, designation: l.designation, nature: l.nature, quantite: l.quantite, prixUnitaireHt: l.prixUnitaireHt, tauxTva: l.tauxTva, ...extra });
      for (const [quoi, liste] of [
        ['identifiant d’avant la modification', [repriseDe(existantes[0])]],
        ['identifiant inconnu', [repriseDe(nouvelles[0], { ligneId: 'inconnu' })]],
        ['identifiant en double', [repriseDe(nouvelles[0]), repriseDe(nouvelles[0])]],
        ['ligne d’un autre devis', [repriseDe(autre.abonnement.lignes[0])]],
      ]) await refuse(() => modifier(devis.id, corpsDevis({ abonnement: { ...CONDITIONS_A, lignes: liste } })), 400, REFUS.ligneInconnue, quoi);
      // Une ligne reprise d'un équipement (nature ARTICLE) ne devient pas une prestation.
      await refuse(() => modifier(devis.id, corpsDevis({ abonnement: { ...CONDITIONS_A, lignes: [repriseDe(nouvelles[2], { nature: 'PRESTATION' })] } })), 400, REFUS.ligneNature, 'nature d’une ligne du catalogue changée');
      // Une ligne saisie (sans fiche) peut changer de nature.
      await ok(modifier(autre.id, corpsDevis({ abonnement: { ...CONDITIONS_A, lignes: [repriseDe(autre.abonnement.lignes[1], { nature: 'PRESTATION' })] } })));
      assert.equal((await abonnementEnBase(autre.id)).lignes[0].nature, 'PRESTATION');
    });

    // « clé absente dans un PATCH : abonnement gardé ; abonnement: null le retire » (cadrage du lot) ; un nouvel abonnement remplace
    // l'ancien, avec ses lignes. Lectures écartées : abonnement retiré par une modification qui ne l'envoie pas ; lignes ajoutées
    // aux anciennes au lieu de les remplacer ; abonnement gardé malgré null.
    test('modification : sans la clé « abonnement », il est gardé tel quel ; null le retire ; un nouvel abonnement remplace l’ancien et ses lignes ; un devis sans abonnement en reçoit un', async () => {
      const devis = await creerDevisOk({ abonnement: abonnementA() });
      const ids = await idsLignesEnBase(devis.id);
      const garde = await ok(modifier(devis.id, corpsDevis({ objet: 'TEST Objet sans la clé' })));
      assert.deepEqual(abonnementLisible(garde.abonnement, 'clé absente'), ATTENDU_A);
      assert.deepEqual(await idsLignesEnBase(devis.id), ids, 'clé absente : lignes non réécrites');
      const remplace = await ok(modifier(devis.id, corpsDevis({ abonnement: { ...CONDITIONS_A, preavisMois: 3, lignes: [LIGNES_A[1]] } })));
      assert.equal(remplace.abonnement.preavisMois, 3);
      assert.deepEqual((await abonnementEnBase(devis.id)).lignes.map((l) => [l.ordre, l.designation]), [[0, 'TEST Location du transmetteur']], 'remplacé : une seule ligne');
      assert.equal((await sql.query('SELECT count(*)::int AS n FROM "DevisAbonnement" WHERE "devisId" = $1', [devis.id])).rows[0].n, 1);
      const retire = await ok(modifier(devis.id, corpsDevis({ abonnement: null })));
      assert.equal(retire.abonnement, null);
      assert.equal(await abonnementEnBase(devis.id), null);
      assert.equal((await sql.query('SELECT count(*)::int AS n FROM "DevisLigneAbonnement" WHERE "id" = ANY($1)', [ids])).rows[0].n, 0, 'retiré : plus aucune ligne');
      const ajoute = await ok(modifier(devis.id, corpsDevis({ abonnement: abonnementA() })));
      assert.deepEqual(abonnementLisible(ajoute.abonnement, 'ajouté'), ATTENDU_A);
      assert.deepEqual([ajoute.totalHt, ajoute.totalTva, ajoute.totalTtc], [210, 42, 252], 'total du devis inchangé par l’abonnement');
    });

    // Devis d'abonnement seul (choix par défaut, à confirmer) : sans ligne à prix unique, total nul, et pas d'acompte, qui porte
    // sur les prix uniques (réponse « Non, total et acompte à part »).
    test('devis d’abonnement seul : admis sans ligne à prix unique, total nul, sans acompte ; l’acompte exigé est refusé (400) en création et en modification ; sans abonnement, au moins une ligne reste exigée', async () => {
      const seul = await creerDevisOk({ lignes: [], abonnement: abonnementA() });
      assert.deepEqual([seul.totalHt, seul.totalTva, seul.totalTtc, seul.acompteExige, seul.tauxAcompte, seul.lignes.length], [0, 0, 0, false, null, 0]);
      assert.deepEqual(abonnementLisible(seul.abonnement, 'abonnement seul'), ATTENDU_A);
      await refuse(() => creerDevis({ lignes: [], acompteExige: true, abonnement: abonnementA() }), 400, REFUS.acompteSansPrixUnique, 'création, acompte exigé');
      await refuse(() => creerDevis({ lignes: [], acompteExige: true, tauxAcompte: 30, abonnement: abonnementA() }), 400, REFUS.acompteSansPrixUnique, 'création, acompte exigé à 30 %');
      await refuse(() => modifier(seul.id, corpsDevis({ lignes: [], acompteExige: true, abonnement: abonnementA() })), 400, REFUS.acompteSansPrixUnique, 'modification, acompte exigé');
      // Un devis exigeant un acompte dont on retire les prix uniques garde l'acompte (clé absente) : refusé.
      const exige = await creerDevisOk({ acompteExige: true, tauxAcompte: 30, abonnement: abonnementA() });
      await refuse(() => modifier(exige.id, corpsDevis({ lignes: [], abonnement: abonnementA() })), 400, REFUS.acompteSansPrixUnique, 'modification, prix uniques retirés d’un devis exigeant un acompte');
      // Sans abonnement (absent ou null), au moins une ligne à prix unique.
      await refuse(() => creerDevis({ lignes: [] }), 400, REFUS.corps, 'création sans ligne ni abonnement');
      await refuse(() => creerDevis({ lignes: [], abonnement: null }), 400, REFUS.corps, 'création sans ligne, abonnement null');
      await refuse(() => modifier(seul.id, corpsDevis({ lignes: [], abonnement: null })), 400, REFUS.corps, 'modification qui retire tout');
      assert.deepEqual(sansId(await abonnementEnBase(seul.id)), BASE_A);
    });

    // Combinaison de « clé absente dans un PATCH : abonnement gardé », « un devis d'abonnement seul est admis » et de l'ordre des
    // refus de #570 (corps sans ligne refusé 400 avant le taux, la case acompteExige et le 404 d'un devis inconnu : tests 3, 44 et
    // 45 de devis-acompte-saisie.test.mjs). Lecture retenue par Claude Code, la plus restrictive (règle 5 de la méthode, choix par
    // défaut, à confirmer ; metier.ts, devisPayload) : un corps sans ligne à prix unique n'est admis que s'il envoie un objet
    // « abonnement ». Un devis d'abonnement seul se modifie donc en renvoyant son abonnement ; une clé d'intégration, qui ne peut pas
    // l'envoyer (403, B5), ne le modifie qu'en lui ajoutant une ligne à prix unique, et l'abonnement reste en place. Lectures
    // écartées : clé absente et `lignes: []` admis (casserait l'ordre de #570) ; refus après une écriture ou un numéro consommé ;
    // abonnement réécrit ou retiré par la modification qui ajoute une ligne sans le renvoyer.
    test('devis d’abonnement seul modifié sans ligne et sans la clé « abonnement » : refusé (400, message exact) sans rien écrire, en session et par clé d’intégration ; une ligne à prix unique ajoutée sans la clé est admise et garde l’abonnement ; en session, l’abonnement renvoyé sans ligne est admis', async () => {
      // État relu en base : devis (objet, totaux, acompte), lignes à prix unique, abonnement (identifiant compris) et ses lignes.
      const etatEnBase = async (id) => ({
        objet: (await sql.query('SELECT "objet" FROM "Devis" WHERE "id" = $1', [id])).rows[0].objet,
        totaux: await totauxDevisEnBase(id),
        lignesDevis: (await sql.query('SELECT count(*)::int AS n FROM "DevisLigne" WHERE "devisId" = $1', [id])).rows[0].n,
        abonnement: await abonnementEnBase(id),
        idsLignes: await idsLignesEnBase(id),
      });
      for (const [quoi, auth, porte] of [['session', SA(), '/api/devis'], ['clé d’intégration', cles.ecriture, '/api/v1/devis']]) {
        const seul = await creerDevisOk({ lignes: [], abonnement: abonnementA() });
        const avant = await etatEnBase(seul.id);
        assert.equal(avant.lignesDevis, 0, `${quoi} : devis d’abonnement seul`);
        assert.deepEqual(sansId(avant.abonnement), BASE_A, `${quoi} : abonnement de départ`);
        // Sans ligne et sans la clé : 400 au message exact, rien d'écrit dans toute la base (numérotation comprise, cf. refuse).
        await refuse(() => modifier(seul.id, { clientId: client.id, objet: `TEST Objet refusé ${quoi}`, lignes: [] }, auth, porte), 400, REFUS.corps, `${quoi} : sans ligne et sans la clé « abonnement »`);
        assert.deepEqual(await etatEnBase(seul.id), avant, `${quoi} : devis, abonnement et lignes relus inchangés`);
        if (quoi === 'session') {
          // En session, l'abonnement renvoyé sans ligne à prix unique : admis, le devis reste d'abonnement seul (total nul).
          const renvoye = await ok(modifier(seul.id, { clientId: client.id, objet: 'TEST Objet du devis d’abonnement seul', lignes: [], abonnement: abonnementA() }, auth, porte));
          assert.equal(renvoye.objet, 'TEST Objet du devis d’abonnement seul');
          assert.deepEqual([renvoye.totalHt, renvoye.totalTva, renvoye.totalTtc, renvoye.acompteExige, renvoye.lignes.length], [0, 0, 0, false, 0], 'session, abonnement renvoyé : toujours un devis d’abonnement seul');
          assert.deepEqual(abonnementLisible(renvoye.abonnement, 'session, abonnement renvoyé'), ATTENDU_A);
          assert.deepEqual(sansId(await abonnementEnBase(seul.id)), BASE_A, 'session, abonnement renvoyé : en base');
        }
        // Une ligne à prix unique ajoutée sans la clé « abonnement » : admise ; l'abonnement reste à l'identique, sans réécriture
        // (même identifiant d'abonnement, mêmes identifiants de lignes).
        const garde = await etatEnBase(seul.id);
        const lignes = quoi === 'session' ? LIGNES_UNIQUES.map((l) => ({ ...l })) : [{ ...LIGNES_UNIQUES[0] }];
        const ajoute = await ok(modifier(seul.id, { clientId: client.id, objet: `TEST Ligne ajoutée ${quoi}`, lignes }, auth, porte));
        assert.equal(ajoute.objet, `TEST Ligne ajoutée ${quoi}`);
        assert.deepEqual([ajoute.totalHt, ajoute.totalTva, ajoute.totalTtc], quoi === 'session' ? [210, 42, 252] : [90, 18, 108], `${quoi} : total des seuls prix uniques`);
        assert.deepEqual(abonnementLisible(ajoute.abonnement, `${quoi}, ligne ajoutée`), ATTENDU_A);
        const apres = await etatEnBase(seul.id);
        assert.equal(apres.lignesDevis, lignes.length, `${quoi} : lignes à prix unique enregistrées`);
        assert.equal(apres.abonnement.id, garde.abonnement.id, `${quoi} : même abonnement`);
        assert.deepEqual(apres.idsLignes, garde.idsLignes, `${quoi} : lignes de l’abonnement non réécrites`);
        assert.deepEqual(sansId(apres.abonnement), BASE_A, `${quoi} : abonnement gardé à l’identique`);
      }
    });

    // ==================================================================================================================
    // Section 2 : montants de l'abonnement.
    // ==================================================================================================================

    // R-K5-2 et réponse « Non, total et acompte à part » : prix de chaque ligne et totaux d'un mois et d'une période, au centime,
    // TVA arrondie sur la base cumulée de chaque taux. Lectures écartées : voir ATTENDU_A et l'en-tête. Mêmes chiffres partout où
    // le devis se lit (création, liste en session, clé de lecture), et après modification.
    test('totaux de l’abonnement (trimestriel à échoir, remise et prix de période saisi, deux taux, demi-centimes) : prix de chaque ligne et totaux d’un mois et d’une période au centime, rendus de même par la création, la liste, la clé de lecture et la modification', async () => {
      const devis = await creerDevisOk({ abonnement: abonnementA() });
      assert.deepEqual(abonnementLisible(devis.abonnement, 'création'), ATTENDU_A);
      assert.deepEqual(abonnementLisible((await lireDevis(devis.id)).abonnement, 'liste'), ATTENDU_A);
      assert.deepEqual(abonnementLisible((await lireDevis(devis.id, cles.lecture, '/api/v1/devis')).abonnement, 'clé de lecture'), ATTENDU_A);
      const modifie = await ok(modifier(devis.id, corpsDevis({ abonnement: abonnementA() })));
      assert.deepEqual(abonnementLisible(modifie.abonnement, 'modification'), ATTENDU_A);
      // Témoins des lectures écartées, calculés ici (et non lus de l'application) : chacun diffère de l'attendu.
      assert.notDeepEqual({ totalHt: 181.41, totalTva: 32.67, totalTtc: 214.08 }, ATTENDU_A.totaux.periode, 'le total mensuel × 3 diffère du total de la période');
    });

    // R-K5-2 : le total d'une période entière imprimé sur le devis égale la facture d'échéance que le contrat récurrent aux mêmes
    // conditions et lignes porterait : aperçu de la facture de sa première période (GET …/echeances/2025-01-01/apercu-facture,
    // sans écriture), montant de chaque ligne et ventilation par taux compris ; et les trois chiffres de chaque ligne de sa fiche.
    // Jeux : A (trimestriel à échoir, remise saisie, prix de période saisi) ; C (semestriel échu : 6 × 15,085 = 90,51 et
    // 2,5 × 7,33 × 6 = 109,95, et non 6 × les mois arrondis, 90,54 et 109,98 ; TVA 18,10 + 6,05 = 24,15, et non 6 × 4,03 = 24,18) ;
    // D (annuel à échoir, remise de la société préremplie, 7,77 %, une ligne à 0 % : 555,59 € HT, et non 12 × 50,20 = 602,40,
    // remise oubliée) ; E (mensuel : 1,5 × 9,99 = 14,985 → 14,99 ; TVA 1,72 sur 17,24, et non 1,50 + 0,23 = 1,73 ligne par ligne).
    test('total d’une période entière égal à l’aperçu de la facture d’échéance d’un contrat récurrent aux mêmes conditions et lignes (trimestriel, semestriel échu, annuel avec remise préremplie, mensuel), jamais le total mensuel multiplié par le nombre de mois', async () => {
      await avecParametres({ tauxRemiseAnnuelle: '7,77' }, async () => {
        const jeux = [
          ['A, trimestriel à échoir', { ...CONDITIONS_A, reconductionTacite: false, dureeReconductionMois: null }, LIGNES_A,
            { mensuel: { totalHt: 60.47, totalTva: 10.89, totalTtc: 71.36 }, periode: { totalHt: 174.34, totalTva: 31.35, totalTtc: 205.69 } }, [44.12, 35.25, 94.97]],
          ['C, semestriel échu', { periodiciteFacturationMois: 6, terme: 'ECHU', dureeEngagementMois: 12, reconductionTacite: false, preavisMois: 2, tauxAugmentation: '0' }, [
            { designation: 'TEST Supervision', nature: 'PRESTATION', quantite: '0,5', prixUnitaireHt: '30,17', tauxTva: '20' },
            { designation: 'TEST Consommables', nature: 'ARTICLE', quantite: '2,5', prixUnitaireHt: '7,33', tauxTva: '5,5' },
          ], { mensuel: { totalHt: 33.42, totalTva: 4.03, totalTtc: 37.45 }, periode: { totalHt: 200.46, totalTva: 24.15, totalTtc: 224.61 } }, [90.51, 109.95]],
          ['D, annuel à échoir, remise préremplie', { periodiciteFacturationMois: 12, terme: 'A_ECHOIR', dureeEngagementMois: 24, reconductionTacite: false, preavisMois: 3, tauxAugmentation: '0' }, [
            { designation: 'TEST Hébergement', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '19,99', tauxTva: '20' },
            { designation: 'TEST Badges', nature: 'ARTICLE', quantite: '3', prixUnitaireHt: '4,15', tauxTva: '0' },
            { designation: 'TEST Assistance', nature: 'PRESTATION', quantite: '2', prixUnitaireHt: '8,88', tauxTva: '20' },
          ], { mensuel: { totalHt: 50.2, totalTva: 7.55, totalTtc: 57.75 }, periode: { totalHt: 555.59, totalTva: 83.56, totalTtc: 639.15 } }, [221.24, 137.79, 196.56]],
          ['E, mensuel', { periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 0, tauxAugmentation: '0' }, [
            { designation: 'TEST Accès logiciel', nature: 'PRESTATION', quantite: '1,5', prixUnitaireHt: '9,99', tauxTva: '10' },
            { designation: 'TEST Carte SIM', nature: 'ARTICLE', quantite: '1', prixUnitaireHt: '2,25', tauxTva: '10' },
          ], { mensuel: { totalHt: 17.24, totalTva: 1.72, totalTtc: 18.96 }, periode: { totalHt: 17.24, totalTva: 1.72, totalTtc: 18.96 } }, [14.99, 2.25]],
        ];
        for (const [quoi, conditions, lignes, totaux, prixPeriodes] of jeux) {
          const devis = await creerDevisOk({ abonnement: { ...conditions, lignes } });
          assert.deepEqual(devis.abonnement.totaux, totaux, `${quoi} : totaux du devis`);
          assert.deepEqual(devis.abonnement.lignes.map((l) => l.prixPeriode), prixPeriodes, `${quoi} : prix d’une période par ligne`);
          const { dateDebutPrevue: _date, ...options } = conditions;
          const contrat = await ok(appeler('post', '/api/contrats-recurrents', corpsContrat(options, lignes)), 201);
          assert.equal(contrat.tauxRemise, devis.abonnement.tauxRemise, `${quoi} : même remise que le contrat`);
          const apercu = await ok(request(app).get(`/api/contrats-recurrents/${contrat.id}/echeances/2025-01-01/apercu-facture`).set(SA()));
          assert.equal(apercu.lignes.length, lignes.length, `${quoi} : toutes les lignes facturées sur la période`);
          assert.deepEqual({ totalHt: apercu.totalHt, totalTva: apercu.totalTva, totalTtc: apercu.totalTtc }, devis.abonnement.totaux.periode, `${quoi} : total d’une période = facture d’échéance`);
          assert.deepEqual(apercu.lignes.map((l) => l.montantHt), prixPeriodes, `${quoi} : montant de chaque ligne = facture d’échéance`);
          // Ventilation par taux de la facture = TVA de chaque taux sur la base cumulée des prix d'une période du devis.
          const parTaux = new Map();
          for (const l of devis.abonnement.lignes) parTaux.set(l.tauxTva, Math.round(((parTaux.get(l.tauxTva) ?? 0) + l.prixPeriode) * 100) / 100);
          assert.deepEqual(apercu.ventilationTva.map((v) => [v.tauxTva, v.totalHt]), [...parTaux].sort((a, b) => a[0] - b[0]), `${quoi} : bases par taux`);
          // Les trois chiffres de chaque ligne de la fiche du contrat sont ceux du devis.
          const fiche = await ok(request(app).get(`/api/contrats-recurrents/${contrat.id}`).set(SA()));
          assert.deepEqual(fiche.lignes.map((l) => [l.prixMensuelBase, l.prixPeriode, l.equivalentMensuel, l.remiseAffichee]),
            devis.abonnement.lignes.map((l) => [l.prixMensuelBase, l.prixPeriode, l.equivalentMensuel, l.remiseAffichee]), `${quoi} : chiffres des lignes = fiche du contrat`);
          const fois = conditions.periodiciteFacturationMois;
          if (fois > 1) assert.notEqual(devis.abonnement.totaux.periode.totalTtc, Math.round(devis.abonnement.totaux.mensuel.totalTtc * fois * 100) / 100, `${quoi} : jamais le total mensuel × ${fois}`);
        }
      });
    });

    // Critère B2 du contrôle de cohérence : ce qui lit les lignes et le total du devis donne les mêmes valeurs avec et sans
    // abonnement. Deux devis jumeaux (mêmes lignes à prix unique, prix d'achat compris ; l'un porte l'abonnement A), signés puis
    // convertis : chantier (budget global, matériel et main-d'œuvre vendus, coût prévu, heures vendues) ; intervention (marge
    // « total du devis moins coûts »). Lectures écartées : abonnement ajouté au budget global (210 + 60,47 ou + 174,34) ou à la
    // main-d'œuvre vendue ; heures prévues comptant les lignes de l'abonnement.
    test('les calculs qui lisent les lignes et le total du devis donnent les mêmes valeurs avec et sans abonnement : total, acompte, heures prévues, budgets et heures vendues du chantier, marge de l’intervention', async () => {
      const lignes = [
        { designation: 'TEST Pose', nature: 'MAIN_OEUVRE', quantite: '2,5', prixUnitaireHt: 48, tauxTva: 20, prixAchatUnitaireHt: '12,34' },
        { designation: 'TEST Centrale', nature: 'FOURNITURE', quantite: 1, prixUnitaireHt: '250,10', tauxTva: 10, prixAchatUnitaireHt: '99,99' },
      ];
      const jumeaux = async () => {
        const avec = await creerDevisOk({ lignes, abonnement: abonnementA() });
        const sans = await creerDevisOk({ lignes });
        return [avec, sans];
      };
      const champs = (d) => ({ totalHt: d.totalHt, totalTva: d.totalTva, totalTtc: d.totalTtc, acompteExige: d.acompteExige, tauxAcompte: d.tauxAcompte, heuresPrevues: d.heuresPrevues });
      const [avec, sans] = await jumeaux();
      // 2,5 × 48 = 120 ; 250,10 ; HT 370,10 ; TVA 24 + 25,01 = 49,01 ; TTC 419,11 ; heures prévues 2,5.
      assert.deepEqual(champs(avec), { totalHt: 370.1, totalTva: 49.01, totalTtc: 419.11, acompteExige: false, tauxAcompte: null, heuresPrevues: 2.5 });
      assert.deepEqual(champs(avec), champs(sans));
      await signer(avec.id);
      await signer(sans.id);
      const chantier = async (id) => {
        const c = await ok(appeler('post', `/api/devis/${id}/convertir`, { cible: 'CHANTIER' }), 201);
        const relu = await prisma.chantier.findUniqueOrThrow({ where: { id: c.id } });
        return Object.fromEntries(['budgetGlobalVendu', 'budgetMaterielVendu', 'budgetMainOeuvreVendu', 'coutMaterielPrevu', 'heuresVendues'].map((k) => [k, relu[k].toString()]));
      };
      const chantierAvec = await chantier(avec.id);
      // Budget global 370,10 ; matériel 250,10 ; main-d'œuvre 120,00 ; coût prévu 2,5 × 12,34 = 30,85 + 99,99 = 130,84 ; 2,5 h.
      assert.deepEqual(chantierAvec, { budgetGlobalVendu: '370.1', budgetMaterielVendu: '250.1', budgetMainOeuvreVendu: '120', coutMaterielPrevu: '130.84', heuresVendues: '2.5' });
      assert.deepEqual(chantierAvec, await chantier(sans.id), 'chantier : mêmes budgets et heures vendues avec et sans abonnement');
      const [avecI, sansI] = await jumeaux();
      await signer(avecI.id);
      await signer(sansI.id);
      const marge = async (id) => {
        const intervention = await ok(appeler('post', `/api/devis/${id}/convertir`, { cible: 'INTERVENTION' }), 201);
        const couts = await ok(request(app).get(`/api/interventions/${intervention.id}/couts`).set(SA()));
        return couts.margeDevis && { totalDevisHT: couts.margeDevis.totalDevisHT, margeHT: couts.margeDevis.margeHT };
      };
      const margeAvec = await marge(avecI.id);
      assert.deepEqual(margeAvec, { totalDevisHT: 370.1, margeHT: 370.1 }, 'marge de l’intervention : total des prix uniques, sans coût');
      assert.deepEqual(margeAvec, await marge(sansI.id), 'marge de l’intervention identique avec et sans abonnement');
      // L'abonnement du devis converti reste lisible et inchangé.
      assert.deepEqual(sansId(await abonnementEnBase(avec.id)), BASE_A);
    });

    // ==================================================================================================================
    // Section 3 : contenu signé et figement.
    // ==================================================================================================================

    // Lot 6a-2 et réponse « Tout sur le devis, signé » : l'empreinte d'un devis sans abonnement est celle d'avant le lot (contenu
    // reconstruit ici, au format de main) ; celle d'un devis avec abonnement porte en plus conditions, lignes (prix par ligne
    // compris) et totaux d'un mois et d'une période. Le contenu est reconstruit en dur, indépendamment du code : si l'empreinte
    // du serveur lui est égale, chaque valeur reconstruite (préavis, remise, date de début prévue, prix de période saisi, totaux…)
    // y est couverte, et la changer changerait l'empreinte. Deux abonnements de conditions différentes (A, et un mensuel sans
    // engagement repris du catalogue) couvrent les valeurs nulles et la référence copiée. Avis de l'expert-comptable sur #1034,
    // V-1034-2 : le contenu porte aussi, en dernière clé, les phrases des conditions imprimées sur le PDF, mot pour mot ; une
    // autre rédaction (remise attribuée à la ligne au prix fixé, prorata « de ses jours ») donnerait une autre empreinte.
    test('contenu signé : l’empreinte d’un devis sans abonnement reste celle d’avant le lot ; celle d’un devis avec abonnement couvre conditions, lignes, totaux et phrases imprimées des conditions', async () => {
      const sha = (contenu) => createHash('sha256').update(JSON.stringify(contenu), 'utf8').digest('hex');
      const base = (devis) => ({
        devisId: devis.id, dossierId: devis.dossierId, numero: devis.numero, version: 1, clientId: client.id, objet: devis.objet,
        acompteExige: true, tauxAcompte: '30.00', totalHt: '210.00', totalTva: '42.00', totalTtc: '252.00',
        lignes: [
          { ordre: 0, designation: 'TEST Pose du transmetteur', nature: 'MAIN_OEUVRE', reference: null, unite: null, quantite: '2.000', prixUnitaireHt: '45.00', tauxTva: '20.00', totalHt: '90.00', totalTtc: '108.00' },
          { ordre: 1, designation: 'TEST Transmetteur', nature: 'FOURNITURE', reference: null, unite: null, quantite: '1.000', prixUnitaireHt: '120.00', tauxTva: '20.00', totalHt: '120.00', totalTtc: '144.00' },
        ],
      });
      const sans = await creerDevisOk({ acompteExige: true, tauxAcompte: 30 });
      assert.equal((await signer(sans.id)).empreinte, sha(base(sans)), 'sans abonnement : empreinte d’avant le lot');
      const avec = await creerDevisOk({ acompteExige: true, tauxAcompte: 30, abonnement: abonnementA() });
      const signatureA = await signer(avec.id);
      const abonnementSigneA = {
        periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12, preavisMois: 1,
        tauxRemise: '2.50', tauxAugmentation: '2.75', dateDebutPrevue: DEBUT_A,
        lignes: [
          { ordre: 0, designation: 'TEST Télésurveillance', nature: 'PRESTATION', reference: null, unite: 'mois', quantite: '0.500', prixUnitaireHt: '30.17', prixPeriodeHt: null, tauxTva: '20.00', prixMensuelBase: '15.09', prixPeriode: '44.12' },
          { ordre: 1, designation: 'TEST Location du transmetteur', nature: 'ARTICLE', reference: null, unite: null, quantite: '1.000', prixUnitaireHt: '12.05', prixPeriodeHt: null, tauxTva: '10.00', prixMensuelBase: '12.05', prixPeriode: '35.25' },
          { ordre: 2, designation: 'TEST Maintenance du détecteur', nature: 'PRESTATION', reference: null, unite: null, quantite: '1.500', prixUnitaireHt: '22.22', prixPeriodeHt: '63.31', tauxTva: '20.00', prixMensuelBase: '33.33', prixPeriode: '94.97' },
        ],
        mensuel: { totalHt: '60.47', totalTva: '10.89', totalTtc: '71.36' },
        periode: { totalHt: '174.34', totalTva: '31.35', totalTtc: '205.69' },
        conditions: [
          // Date de début écrite comme ferme (avis de l'expert-comptable sur #1040, R-1040-1).
          'Facturation trimestrielle, à échoir.', `Début de l’abonnement : le ${DEBUT_A_FR}.`, 'Engagement : 12 mois à compter de la date de début de l’abonnement.',
          'Reconduction tacite : par périodes de 12 mois.', 'Préavis de résiliation : 1 mois.',
          // Une ligne sur trois au prix de période fixé (63,31 €) : la remise de 2,5 % ne lui est pas attribuée (R-1034-1).
          PHRASES.remiseSaufFixees('2,5'),
          'Augmentation annuelle : 2,75 % du prix en cours, au 1er janvier, après douze mois d’abonnement au moins, au centime le plus proche.',
          PHRASES.periodes[3], PHRASES.prorata[3],
        ],
      };
      assert.equal(signatureA.empreinte, sha({ ...base(avec), abonnement: abonnementSigneA }), 'avec abonnement : conditions, lignes, totaux et phrases des conditions dans le contenu signé');
      assert.notEqual(signatureA.empreinte, sha(base(avec)), 'l’abonnement change l’empreinte');
      for (const [champ, valeur] of [['preavisMois', 2], ['tauxRemise', '2.00'], ['dateDebutPrevue', null], ['dureeReconductionMois', 24]]) {
        assert.notEqual(signatureA.empreinte, sha({ ...base(avec), abonnement: { ...abonnementSigneA, [champ]: valeur } }), `une autre valeur de ${champ} donnerait une autre empreinte`);
      }
      // Lectures écartées pour les phrases (V-1034-2) : contenu sans les phrases (valeurs seules, comme avant l'avis) ; phrase de
      // remise d'avant R-1034-1 (2,5 % attribués à toutes les lignes, la ligne au prix fixé comprise) ; prorata d'avant R-1034-2 ;
      // date de début d'avant R-1040-1 (« Date de début prévue : JJ-MM-AAAA. », lue comme indicative).
      const { conditions: phrasesA, ...valeursSeulesA } = abonnementSigneA;
      assert.notEqual(signatureA.empreinte, sha({ ...base(avec), abonnement: valeursSeulesA }), 'les phrases des conditions sont dans le contenu signé');
      for (const [quoi, rang, ancienne] of [
        ['remise attribuée à toutes les lignes', 5, PHRASES.remise('2,5')],
        ['prorata « de ses jours »', 8, 'Une période incomplète, la première ou la dernière, est facturée au prorata de ses jours.'],
        ['date de début « prévue »', 1, `Date de début prévue : ${DEBUT_A_FR}.`],
      ]) {
        assert.ok(phrasesA[rang] !== ancienne, quoi);
        assert.notEqual(signatureA.empreinte, sha({ ...base(avec), abonnement: { ...abonnementSigneA, conditions: phrasesA.with(rang, ancienne) } }), `${quoi} : une autre rédaction donnerait une autre empreinte`);
      }
      // Mensuel, sans engagement, sans date de début, préavis et augmentation nuls, ligne reprise du catalogue.
      const fiche = fiches.prestations;
      const mensuel = await creerDevisOk({ acompteExige: true, tauxAcompte: 30, abonnement: {
        periodiciteFacturationMois: 1, terme: 'ECHU', dureeEngagementMois: null, preavisMois: 0, tauxAugmentation: '0',
        lignes: [{ designation: 'TEST Supervision reprise', nature: 'PRESTATION', quantite: 2, prixUnitaireHt: '10', tauxTva: '5,5', catalogueFamille: 'prestations', catalogueId: fiche.id }],
      } });
      const signatureM = await signer(mensuel.id);
      assert.equal(signatureM.empreinte, sha({ ...base(mensuel), abonnement: {
        periodiciteFacturationMois: 1, terme: 'ECHU', dureeEngagementMois: null, reconductionTacite: null, dureeReconductionMois: null, preavisMois: 0,
        tauxRemise: null, tauxAugmentation: '0.00', dateDebutPrevue: null,
        // 2 × 10,00 = 20,00 ; TVA 5,5 % = 1,10 ; TTC 21,10 ; le mois est la période.
        lignes: [{ ordre: 0, designation: 'TEST Supervision reprise', nature: 'PRESTATION', reference: fiche.reference, unite: null, quantite: '2.000', prixUnitaireHt: '10.00', prixPeriodeHt: null, tauxTva: '5.50', prixMensuelBase: '20.00', prixPeriode: '20.00' }],
        mensuel: { totalHt: '20.00', totalTva: '1.10', totalTtc: '21.10' },
        periode: { totalHt: '20.00', totalTva: '1.10', totalTtc: '21.10' },
        // Ni date de début, ni reconduction, ni remise (à terme échu) : aucune phrase pour elles.
        conditions: ['Facturation mensuelle, à terme échu.', 'Sans engagement de durée.', 'Préavis de résiliation : aucun.', 'Augmentation annuelle : aucune.', PHRASES.periodes[1], PHRASES.prorata[1]],
      } }), 'mensuel sans engagement : valeurs nulles, référence du catalogue et phrases des conditions dans le contenu signé');
    });

    // Règle 2 (documents figés) : après la signature, la base refuse toute écriture sur l'abonnement et ses lignes, et leur vidage ;
    // l'API refuse la modification (409). Témoin : sur un devis non signé, la même écriture passe (dans une transaction annulée).
    test('devis signé : abonnement figé en base (insertion, modification, suppression, vidage refusés) et modification refusée (409) ; un devis non signé reste modifiable en base (témoin)', async () => {
      const devis = await creerDevisOk({ abonnement: abonnementA() });
      await signer(devis.id);
      await refuse(() => modifier(devis.id, corpsDevis({ abonnement: null })), 409, REFUS.signe, 'retrait de l’abonnement d’un devis signé');
      await refuse(() => modifier(devis.id, corpsDevis({ abonnement: abonnementA({ preavisMois: 2 }) })), 409, REFUS.signe, 'modification de l’abonnement d’un devis signé');
      await refuse(() => modifier(devis.id, corpsDevis()), 409, REFUS.signe, 'modification d’un devis signé sans la clé');
      const { id: abonnementId } = await abonnementEnBase(devis.id);
      const sansAbonnement = await creerDevisOk();
      await signer(sansAbonnement.id);
      const insertionAbonnement = (devisId) => sql.query(`INSERT INTO "DevisAbonnement" ("id", "devisId", "periodiciteFacturationMois", "terme", "preavisMois", "tauxAugmentation")
        VALUES (gen_random_uuid()::text, $1, 1, 'ECHU', 0, 0)`, [devisId]);
      const insertionLigne = (id) => sql.query(`INSERT INTO "DevisLigneAbonnement" ("id", "devisAbonnementId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt", "tauxTva")
        VALUES (gen_random_uuid()::text, $1, 9, 'TEST Ligne glissée', 'PRESTATION', 1, 1, 20)`, [id]);
      const ecritures = [
        ['insertion d’une ligne', () => insertionLigne(abonnementId)],
        ['modification des conditions', () => sql.query('UPDATE "DevisAbonnement" SET "preavisMois" = 2 WHERE "id" = $1', [abonnementId])],
        ['modification d’une ligne', () => sql.query('UPDATE "DevisLigneAbonnement" SET "designation" = \'TEST Désignation changée\' WHERE "devisAbonnementId" = $1', [abonnementId])],
        ['suppression d’une ligne', () => sql.query('DELETE FROM "DevisLigneAbonnement" WHERE "devisAbonnementId" = $1 AND "ordre" = 0', [abonnementId])],
        ['suppression de l’abonnement', () => sql.query('DELETE FROM "DevisAbonnement" WHERE "id" = $1', [abonnementId])],
        ['ajout d’un abonnement à un devis signé sans abonnement', () => insertionAbonnement(sansAbonnement.id)],
      ];
      for (const [quoi, ecriture] of ecritures) {
        const avant = await empreinte();
        await sql.query('BEGIN');
        try {
          await assert.rejects(ecriture(), (erreur) => erreur.message === REFUS.figeBase, quoi);
        } finally {
          await sql.query('ROLLBACK');
        }
        assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien d’écrit`);
      }
      for (const [quoi, requete] of [['vidage des deux tables', 'TRUNCATE "DevisAbonnement", "DevisLigneAbonnement"'], ['vidage des lignes', 'TRUNCATE "DevisLigneAbonnement"'], ['vidage en cascade', 'TRUNCATE "DevisAbonnement" CASCADE']]) {
        await sql.query('BEGIN');
        try {
          await assert.rejects(sql.query(requete), (erreur) => erreur.message === REFUS.vidage, quoi);
        } finally {
          await sql.query('ROLLBACK');
        }
      }
      assert.deepEqual(sansId(await abonnementEnBase(devis.id)), BASE_A, 'abonnement signé intact');
      // Témoin : devis non signé, mêmes écritures admises (transaction annulée).
      const libre = await creerDevisOk({ abonnement: abonnementA() });
      const { id: libreId } = await abonnementEnBase(libre.id);
      await sql.query('BEGIN');
      try {
        await insertionLigne(libreId);
        await sql.query('UPDATE "DevisAbonnement" SET "preavisMois" = 2 WHERE "id" = $1', [libreId]);
        await sql.query('UPDATE "DevisLigneAbonnement" SET "designation" = \'TEST Désignation changée\' WHERE "devisAbonnementId" = $1', [libreId]);
        await sql.query('DELETE FROM "DevisAbonnement" WHERE "id" = $1', [libreId]);
      } finally {
        await sql.query('ROLLBACK');
      }
      assert.deepEqual(sansId(await abonnementEnBase(libre.id)), BASE_A);
    });

    // Migration 20261224200000_abonnement_devis : contraintes des conditions et des lignes (celles d'un contrat récurrent
    // d'abonnement, désignation et unité comprises), déclencheurs du prix de période (ligne, et conditions sous une ligne au prix
    // saisi), un abonnement par devis, une ligne par rang, suppression en cascade avec un devis non signé. Chaque écriture est
    // jouée dans une transaction annulée.
    test('contrôles en base de la migration : conditions, lignes (désignation et unité bornées), prix de période saisi (périodicité et terme figés sous lui), un abonnement par devis, suppression en cascade avec le devis non signé', async () => {
      const nu = await creerDevisOk();
      const valeursAbonnement = { periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12, preavisMois: 1, tauxRemise: '2.5', tauxAugmentation: '0', dateDebutPrevue: '2027-03-01 00:00:00' };
      const insererAbonnement = (devisId, extra = {}) => {
        const v = { ...valeursAbonnement, ...extra };
        return sql.query(`INSERT INTO "DevisAbonnement" ("id", "devisId", "periodiciteFacturationMois", "terme", "dureeEngagementMois", "reconductionTacite", "dureeReconductionMois", "preavisMois", "tauxRemise", "tauxAugmentation", "dateDebutPrevue")
          VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [devisId, v.periodiciteFacturationMois, v.terme, v.dureeEngagementMois, v.reconductionTacite, v.dureeReconductionMois, v.preavisMois, v.tauxRemise, v.tauxAugmentation, v.dateDebutPrevue]);
      };
      const dansTransaction = async (corps) => {
        await sql.query('BEGIN');
        try { await corps(); } finally { await sql.query('ROLLBACK'); }
      };
      const refusEnBase = (ecriture, attendu, quoi) => dansTransaction(() => assert.rejects(ecriture(), attendu, quoi));
      await dansTransaction(() => insererAbonnement(nu.id));
      const CHECK_CONDITIONS = { code: '23514', constraint: 'DevisAbonnement_conditions_check' };
      for (const [quoi, extra] of [
        ['périodicité 2', { periodiciteFacturationMois: 2 }],
        ['terme inconnu', { terme: 'MENSUEL' }],
        ['engagement nul', { dureeEngagementMois: 0 }],
        ['reconduction sans engagement', { dureeEngagementMois: null, dureeReconductionMois: null }],
        ['engagement sans reconduction choisie', { reconductionTacite: null, dureeReconductionMois: null }],
        ['reconduction tacite sans durée', { dureeReconductionMois: null }],
        ['durée sans reconduction tacite', { reconductionTacite: false }],
        ['durée de reconduction nulle', { dureeReconductionMois: 0 }],
        ['préavis négatif', { preavisMois: -1 }],
        ['augmentation de 100 %', { tauxAugmentation: '100' }],
        ['augmentation négative', { tauxAugmentation: '-0.01' }],
        ['remise de 100 %', { tauxRemise: '100' }],
        ['remise à terme échu', { terme: 'ECHU' }],
        ['remise en mensuel', { periodiciteFacturationMois: 1 }],
        ['date de début prévue avec une heure', { dateDebutPrevue: '2027-03-01 08:00:00' }],
      ]) await refusEnBase(() => insererAbonnement(nu.id, extra), CHECK_CONDITIONS, quoi);
      await refusEnBase(async () => { await insererAbonnement(nu.id); await insererAbonnement(nu.id, { terme: 'ECHU', tauxRemise: null }); }, { code: '23505', constraint: 'DevisAbonnement_devisId_key' }, 'deux abonnements pour un devis');
      // Lignes, sur l'abonnement A (trimestriel à échoir) et sur un abonnement mensuel.
      const devisA = await creerDevisOk({ abonnement: abonnementA() });
      const { id: idA } = await abonnementEnBase(devisA.id);
      const devisM = await creerDevisOk({ abonnement: { periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 0, lignes: [LIGNES_A[1]] } });
      const { id: idM } = await abonnementEnBase(devisM.id);
      const valeursLigne = { ordre: 5, designation: 'TEST Ligne en base', nature: 'PRESTATION', quantite: '1.5', prixUnitaireHt: '22.22', prixPeriodeHt: null, tauxTva: '20', unite: null, reference: null, catalogueFamille: null, catalogueId: null };
      const insererLigne = (abonnementId, extra = {}) => {
        const v = { ...valeursLigne, ...extra };
        return sql.query(`INSERT INTO "DevisLigneAbonnement" ("id", "devisAbonnementId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt", "prixPeriodeHt", "tauxTva", "unite", "reference", "catalogueFamille", "catalogueId")
          VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`, [abonnementId, v.ordre, v.designation, v.nature, v.quantite, v.prixUnitaireHt, v.prixPeriodeHt, v.tauxTva, v.unite, v.reference, v.catalogueFamille, v.catalogueId]);
      };
      await dansTransaction(async () => {
        await insererLigne(idA);
        await insererLigne(idA, { ordre: 6, prixPeriodeHt: '66.66' }); // borne : 22,22 × 3
        await insererLigne(idA, { ordre: 7, nature: 'ARTICLE', reference: 'TEST-REF', catalogueFamille: 'equipements', catalogueId: 'fiche' });
        // Bornes de la désignation et de l'unité, atteintes, en caractères et non en octets (« é » : deux octets en UTF-8 ;
        // lectures écartées : borne exclue, longueur en octets).
        await insererLigne(idA, { ordre: 8, designation: 'é'.repeat(500), unite: 'é'.repeat(40) });
        await insererLigne(idA, { ordre: 9, designation: 'T', unite: 'h' });
      });
      const CHECK_LIGNE = { code: '23514', constraint: 'DevisLigneAbonnement_ligne_check' };
      for (const [quoi, extra] of [
        ['nature main d’œuvre', { nature: 'MAIN_OEUVRE' }],
        ['nature fourniture', { nature: 'FOURNITURE' }],
        ['rang négatif', { ordre: -1 }],
        ['quantité nulle', { quantite: '0' }],
        ['prix négatif', { prixUnitaireHt: '-0.01' }],
        ['prix de période négatif', { prixPeriodeHt: '-0.01' }],
        ['TVA de 7 %', { tauxTva: '7' }],
        ['référence sans fiche', { reference: 'TEST-REF' }],
        ['fiche sans référence', { catalogueFamille: 'articles', catalogueId: 'fiche' }],
        ['famille inconnue', { reference: 'TEST-REF', catalogueFamille: 'mains-oeuvre', catalogueId: 'fiche' }],
        // Désignation et unité bornées comme sur une ligne de contrat récurrent (20261128200000) : 1 à 500 et 1 à 40 caractères,
        // sans blanc en bord (unité vide : null, et non une chaîne vide).
        ['désignation vide', { designation: '' }],
        ['désignation précédée d’un blanc', { designation: ' TEST Ligne' }],
        ['désignation suivie d’un blanc', { designation: 'TEST Ligne ' }],
        ['désignation faite de blancs', { designation: '   ' }],
        ['désignation de 501 caractères', { designation: 'é'.repeat(501) }],
        ['unité vide', { unite: '' }],
        ['unité précédée d’un blanc', { unite: ' mois' }],
        ['unité suivie d’un blanc', { unite: 'mois ' }],
        ['unité de 41 caractères', { unite: 'é'.repeat(41) }],
      ]) await refusEnBase(() => insererLigne(idA, extra), CHECK_LIGNE, quoi);
      // Même contrôle quand la désignation ou l'unité est changée en place.
      for (const [quoi, ensemble] of [['désignation vidée', '"designation" = \'\''], ['unité de 41 caractères', `"unite" = '${'u'.repeat(41)}'`], ['désignation suivie d’un blanc', '"designation" = "designation" || \' \'']]) {
        await refusEnBase(() => sql.query(`UPDATE "DevisLigneAbonnement" SET ${ensemble} WHERE "devisAbonnementId" = $1 AND "ordre" = 0`, [idA]), CHECK_LIGNE, `modification : ${quoi}`);
      }
      await refusEnBase(() => insererLigne(idA, { prixPeriodeHt: '66.67' }), (e) => e.message === REFUS.prixPeriodeBaseMax, 'prix de période au-delà de 22,22 × 3');
      await refusEnBase(() => insererLigne(idM, { prixPeriodeHt: '10' }), (e) => e.message === REFUS.prixPeriodeBaseNonRemisable, 'prix de période sur un abonnement mensuel');
      await refusEnBase(() => sql.query('UPDATE "DevisLigneAbonnement" SET "prixPeriodeHt" = 1 WHERE "devisAbonnementId" = $1', [idM]), (e) => e.message === REFUS.prixPeriodeBaseNonRemisable, 'prix de période posé par modification');
      await refusEnBase(() => insererLigne(idA, { ordre: 0 }), { code: '23505', constraint: 'DevisLigneAbonnement_devisAbonnementId_ordre_key' }, 'deux lignes au même rang');
      // Conditions changées en place sous une ligne au prix de période saisi (63,31 € pour un trimestre, ligne 3 de A) : refusé,
      // comme figer_contrat_recurrent pour un contrat (audit des montants de #1034). Sans ce garde, la base admettait un
      // passage en mensuel ou à terme échu (prix de période sur un abonnement non remisable), ou en annuel puis un prix de
      // période de 250 € gardé au retour en trimestriel (plafond 22,22 × 3 = 66,66 €).
      for (const [quoi, ensemble] of [
        ['passage en mensuel', '"periodiciteFacturationMois" = 1, "tauxRemise" = NULL'],
        ['passage en annuel', '"periodiciteFacturationMois" = 12'],
        ['passage à terme échu', '"terme" = \'ECHU\', "tauxRemise" = NULL'],
      ]) await refusEnBase(() => sql.query(`UPDATE "DevisAbonnement" SET ${ensemble} WHERE "id" = $1`, [idA]), (e) => e.message === REFUS.conditionsPrixPeriode, `conditions : ${quoi}`);
      // Témoins : sans prix de période saisi, la périodicité change en place ; avec, une autre condition aussi.
      await dansTransaction(async () => {
        await sql.query('UPDATE "DevisAbonnement" SET "periodiciteFacturationMois" = 3 WHERE "id" = $1', [idM]);
        await sql.query('UPDATE "DevisAbonnement" SET "preavisMois" = 2 WHERE "id" = $1', [idA]);
      });
      // Suppression d'un devis non signé : son abonnement et ses lignes partent avec lui.
      await dansTransaction(async () => {
        await sql.query('DELETE FROM "Devis" WHERE "id" = $1', [devisA.id]);
        assert.equal((await sql.query('SELECT count(*)::int AS n FROM "DevisAbonnement" WHERE "id" = $1', [idA])).rows[0].n, 0);
        assert.equal((await sql.query('SELECT count(*)::int AS n FROM "DevisLigneAbonnement" WHERE "devisAbonnementId" = $1', [idA])).rows[0].n, 0);
      });
      assert.deepEqual(sansId(await abonnementEnBase(devisA.id)), BASE_A);
    });

    // Défense en profondeur (migration du lot) : une ligne qui porte une fiche et une référence du catalogue sans sa famille n'est
    // pas une copie du catalogue. La contrainte, écrite comme celle des lignes de devis (20261017120000), rend sa seconde branche
    // « inconnue » (NULL IN (…)) quand la famille est nulle, et PostgreSQL admet une contrainte inconnue ; celle des lignes de
    // contrat récurrent, que le lot dit reprendre (20261128200000), exige « catalogueFamille IS NOT NULL ».
    test('contrôle en base : une ligne d’abonnement qui porte une fiche et une référence sans famille du catalogue est refusée (23514)', async () => {
      const devis = await creerDevisOk({ abonnement: abonnementA() });
      const { id } = await abonnementEnBase(devis.id);
      await sql.query('BEGIN');
      try {
        await assert.rejects(sql.query(`INSERT INTO "DevisLigneAbonnement" ("id", "devisAbonnementId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt", "tauxTva", "reference", "catalogueFamille", "catalogueId")
          VALUES (gen_random_uuid()::text, $1, 9, 'TEST Fiche sans famille', 'ARTICLE', 1, 1, 20, 'TEST-REF', NULL, 'fiche')`, [id]), { code: '23514', constraint: 'DevisLigneAbonnement_ligne_check' }, 'fiche et référence sans famille');
      } finally {
        await sql.query('ROLLBACK');
      }
    });

    // ==================================================================================================================
    // Section 4 : PDF.
    // ==================================================================================================================

    // « Sans abonnement, rien ne change » (document.ts) : lignes de totaux et d'acompte d'avant le lot, mot pour mot, sur des
    // lignes entières ; aucun mot de l'abonnement.
    test('PDF d’un devis sans abonnement : totaux et acompte d’avant le lot, aucun mot de l’abonnement', async () => {
      const devis = await creerDevisOk({ acompteExige: true, tauxAcompte: 30 });
      const texte = await textePdf(devis.id);
      for (const ligne of [/^Total HT : 210,00 €$/m, /^TVA 20 % sur 210,00 € : 42,00 €$/m, /^TVA totale : 42,00 €$/m, /^Total TTC : 252,00 €$/m, /^Acompte demandé : 30 %$/m, /^Désignation\s+Qté\s+PU HT\s+TVA\s+Total HT$/m]) {
        assert.match(texte, ligne, texte);
      }
      for (const mot of ['Prix uniques', 'prix uniques', 'Abonnement', 'abonnement', 'Prix/mois', 'Période de', 'Préavis']) assert.ok(!texte.includes(mot), `« ${mot} » imprimé sans abonnement\n${texte}`);
    });

    // R-K5-3 : prix uniques nommés comme tels, acompte situé ; bloc « Abonnement » : lignes au prix mensuel, période de chaque
    // ligne, totaux d'un mois et d'une période (R-K5-2) avec TVA par taux, conditions signées. Montants au format français, date
    // JJ-MM-AAAA. Le devis signé s'imprime de même, depuis l'abonnement figé.
    test('PDF d’un devis avec abonnement et prix uniques : titre et totaux des prix uniques, acompte sur les prix uniques hors abonnement, bloc « Abonnement » avec lignes, totaux d’un mois et d’une période par taux et conditions ; devis signé imprimé de même', async () => {
      const devis = await creerDevisOk({ acompteExige: true, tauxAcompte: 30, abonnement: abonnementA() });
      const verifier = (texte, quoi) => {
        for (const ligne of [
          /^Prix uniques$/m, /^Total HT des prix uniques : 210,00 €$/m, /^TVA 20 % sur 210,00 € : 42,00 €$/m, /^TVA totale des prix uniques : 42,00 €$/m,
          /^Total TTC des prix uniques : 252,00 €$/m, /^Acompte demandé : 30 % du total TTC des prix uniques, hors abonnement$/m,
          /^Abonnement$/m, /^Désignation\s+Qté\s+Prix\/mois HT\s+TVA\s+Mois HT$/m,
          /^TEST Télésurveillance\s+0,5 mois\s+30,17 €\s+20 %\s+15,09 €$/m, /^TEST Location du transmetteur\s+1\s+12,05 €\s+10 %\s+12,05 €$/m,
          /^TEST Maintenance du détecteur\s+1,5\s+22,22 €\s+20 %\s+33,33 €$/m,
          // Lignes 1 et 2 : remise du devis, sans précision. Ligne 3, au prix de période saisi : « prix fixé » et sa propre remise,
          // 5,02 % (1 − 94,97 ÷ 99,99), et non celle du devis, 2,5 % (R-1034-1).
          /^\s*Période de 3 mois : 44,12 € HT$/m, /^\s*Période de 3 mois : 35,25 € HT$/m, /^\s*Période de 3 mois : 94,97 € HT, prix fixé \(remise de 5,02 %\)$/m,
          /^Total d’un mois au prix de base HT : 60,47 €$/m, /^TVA 10 % sur 12,05 € : 1,21 €$/m, /^TVA 20 % sur 48,42 € : 9,68 €$/m, /^Total d’un mois au prix de base TTC : 71,36 €$/m,
          /^Total d’une période de 3 mois HT : 174,34 €$/m, /^TVA 10 % sur 35,25 € : 3,53 €$/m, /^TVA 20 % sur 139,09 € : 27,82 €$/m, /^Total d’une période de 3 mois TTC : 205,69 €$/m,
        ]) assert.match(texte, ligne, `${quoi}\n${texte}`);
        const plat = aplati(texte);
        for (const condition of [
          'Facturation trimestrielle, à échoir.', `Début de l’abonnement : le ${DEBUT_A_FR}.`, 'Engagement : 12 mois à compter de la date de début de l’abonnement.',
          'Reconduction tacite : par périodes de 12 mois.', 'Préavis de résiliation : 1 mois.', PHRASES.remiseSaufFixees('2,5'),
          'Augmentation annuelle : 2,75 % du prix en cours, au 1er janvier, après douze mois d’abonnement au moins, au centime le plus proche.',
          PHRASES.periodes[3], PHRASES.prorata[3],
        ]) assert.ok(plat.includes(condition), `${quoi} : condition absente « ${condition} »\n${texte}`);
        // R-1034-1 : la phrase de remise n'attribue pas 2,5 % à la ligne au prix de période saisi (lecture écartée : phrase courte,
        // remise comprise dans le prix de chaque ligne) ; seule cette ligne porte « prix fixé ».
        assert.ok(!plat.includes(PHRASES.remise('2,5')), `${quoi} : remise du devis attribuée à toutes les lignes\n${texte}`);
        assert.equal((plat.match(/Remise pour paiement d’avance/g) ?? []).length, 1, `${quoi} : une seule phrase de remise`);
        assert.equal((texte.match(/prix fixé/g) ?? []).length, 1, `${quoi} : « prix fixé » sur la seule ligne au prix de période saisi`);
        assert.ok(!plat.includes('prorata de ses jours'), `${quoi} : ancienne phrase du prorata`);
        assert.ok(!plat.includes('Date de début prévue'), `${quoi} : ancienne phrase de la date de début (R-1040-1)`);
        // Les prix uniques précèdent l'abonnement ; le total mensuel précède celui de la période ; l'acompte suit les prix uniques.
        assert.ok(texte.indexOf('Prix uniques') < texte.indexOf('Total TTC des prix uniques') && texte.indexOf('Total TTC des prix uniques') < texte.indexOf('Acompte demandé'), `${quoi} : ordre des prix uniques`);
        assert.ok(texte.indexOf('Acompte demandé') < texte.indexOf('Total d’un mois') && texte.indexOf('Total d’un mois') < texte.indexOf('Total d’une période'), `${quoi} : ordre de l’abonnement`);
        assert.ok(!/^Total HT : /m.test(texte) && !/^Total TTC : /m.test(texte), `${quoi} : aucun total qui se lirait comme le prix complet`);
        assert.ok(!texte.includes('214,08') && !texte.includes('181,41'), `${quoi} : jamais le total mensuel × 3`);
      };
      verifier(await textePdf(devis.id), 'non signé');
      await signer(devis.id);
      const signe = await textePdf(devis.id);
      verifier(signe, 'signé');
      assert.ok(signe.includes('Accepté par TEST Signataire K5'), signe);
    });

    test('PDF d’un devis d’abonnement seul, mensuel sans engagement : ni tableau de prix uniques ni acompte, pas de total de période ; « sans engagement », préavis et augmentation « aucun » ; engagement sans reconduction', async () => {
      const seul = await creerDevisOk({ lignes: [], abonnement: {
        periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 0, tauxAugmentation: '0',
        lignes: [{ designation: 'TEST Accès logiciel', nature: 'PRESTATION', quantite: '1,5', prixUnitaireHt: '9,99', tauxTva: '10' }, { designation: 'TEST Carte SIM', nature: 'ARTICLE', quantite: '1', prixUnitaireHt: '2,25', tauxTva: '10' }],
      } });
      const texte = await textePdf(seul.id);
      for (const ligne of [/^Abonnement$/m, /^TEST Accès logiciel\s+1,5\s+9,99 €\s+10 %\s+14,99 €$/m, /^Total d’un mois au prix de base HT : 17,24 €$/m, /^TVA 10 % sur 17,24 € : 1,72 €$/m, /^Total d’un mois au prix de base TTC : 18,96 €$/m]) {
        assert.match(texte, ligne, texte);
      }
      for (const mot of ['Prix uniques', 'PU HT', 'Total HT des prix uniques', 'Total HT :', 'Acompte demandé', 'Période de', 'Total d’une période', 'Remise pour paiement', 'Date de début prévue', 'Début de l’abonnement', 'Reconduction']) {
        assert.ok(!texte.includes(mot), `« ${mot} » imprimé sur un devis d’abonnement seul mensuel\n${texte}`);
      }
      const plat = aplati(texte);
      for (const condition of ['Facturation mensuelle, à échoir.', 'Sans engagement de durée.', 'Préavis de résiliation : aucun.', 'Augmentation annuelle : aucune.', PHRASES.periodes[1], PHRASES.prorata[1]]) assert.ok(plat.includes(condition), `condition absente « ${condition} »\n${texte}`);
      // Engagement sans reconduction, semestriel échu : « Pas de reconduction tacite. », période de 6 mois.
      const semestriel = await creerDevisOk({ abonnement: { periodiciteFacturationMois: 6, terme: 'ECHU', dureeEngagementMois: 24, reconductionTacite: false, preavisMois: 2, tauxAugmentation: '0', lignes: [{ designation: 'TEST Supervision', nature: 'PRESTATION', quantite: '0,5', prixUnitaireHt: '30,17', tauxTva: '20' }] } });
      const texteS = await textePdf(semestriel.id);
      const platS = aplati(texteS);
      for (const condition of ['Facturation semestrielle, à terme échu.', 'Engagement : 24 mois à compter de la date de début de l’abonnement.', 'Pas de reconduction tacite.', 'Préavis de résiliation : 2 mois.', PHRASES.periodes[6], PHRASES.prorata[6]]) assert.ok(platS.includes(condition), `condition absente « ${condition} »\n${texteS}`);
      // Annuel à échoir : l'année civile (blocCivil : du 01-01 au 31-12) ; prorata d'un douzième par mois.
      const annuel = await creerDevisOk({ abonnement: { periodiciteFacturationMois: 12, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 0, tauxRemise: null, tauxAugmentation: '0', lignes: [LIGNES_A[1]] } });
      const platA = aplati(await textePdf(annuel.id));
      for (const condition of [PHRASES.periodes[12], PHRASES.prorata[12]]) assert.ok(platA.includes(condition), `condition absente « ${condition} »\n${platA}`);
      // Sans remise, aucune phrase de remise ; aucune ligne au prix fixé.
      assert.ok(!platA.includes('Remise pour paiement') && !platA.includes('prix fixé'), platA);
      assert.match(texteS, /^Total d’une période de 6 mois HT : 90,51 €$/m, texteS);
      assert.match(texteS, /^\s*Période de 6 mois : 90,51 € HT$/m, texteS);
    });

    // Avis de l'expert-comptable sur #1034, R-1034-1 : la remise pour paiement d'avance du devis n'est jamais attribuée à une
    // ligne dont le prix de la période est fixé ; cette ligne imprime « prix fixé » et sa propre remise (remise affichée,
    // 1 − prix de la période ÷ prix mensuel × 3), « prix fixé » seul quand cette remise est nulle ou sans objet. Toutes les lignes
    // au prix fixé : aucune phrase de remise ; aucune : la phrase courte (jeu A, une ligne sur trois : test du PDF ci-dessus).
    test('PDF : la remise du devis n’est jamais attribuée à une ligne au prix de période fixé, qui imprime « prix fixé » et sa propre remise ; toutes les lignes au prix fixé : aucune phrase de remise ; aucune ligne au prix fixé : la phrase courte', async () => {
      const conditions = { periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 0, tauxRemise: '2,5', tauxAugmentation: '0' };
      // Toutes au prix fixé, remise du devis de 2,5 % :
      //  - 1,5 × 22,22 €, 63,31 € la période : 94,97 € (94,965 au-dessus), remise propre 5,02 % (1 − 94,97 ÷ 99,99 ; et non 2,5) ;
      //  - 1 × 22,22 €, 66,66 € la période (le plafond, 22,22 × 3) : remise propre 0 → « prix fixé » seul (et non « remise de 0 % ») ;
      //  - 1 × 0,00 €, 0,00 € la période : remise sans objet (base nulle) → « prix fixé » seul.
      const toutes = await creerDevisOk({ abonnement: { ...conditions, lignes: [
        { ...LIGNES_A[2] },
        { designation: 'TEST Visite au plafond', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '22,22', prixPeriodeHt: '66,66', tauxTva: '20' },
        { designation: 'TEST Accès offert', nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '0', prixPeriodeHt: '0', tauxTva: '20' },
      ] } });
      assert.deepEqual(toutes.abonnement.lignes.map((l) => [l.prixPeriode, l.remiseAffichee]), [[94.97, 5.02], [66.66, 0], [0, null]], 'prix de période et remise propre de chaque ligne');
      // Total d'une période : 161,63 HT ; TVA 20 % sur la base cumulée 32,326 → 32,33 (ligne par ligne : 18,99 + 13,33 + 0 = 32,32).
      // Lectures écartées : remise du devis appliquée en plus du prix fixé, un seul arrondi : 92,59 + 64,99 = 157,58 HT ; prix fixé
      // ignoré, remise du devis : 97,49 + 64,99 = 162,48 HT (calculs hors de l'application, BigInt).
      assert.deepEqual(toutes.abonnement.totaux.periode, { totalHt: 161.63, totalTva: 32.33, totalTtc: 193.96 }, 'total d’une période, prix fixés seuls');
      const texteT = await textePdf(toutes.id);
      const platT = aplati(texteT);
      for (const ligne of [
        /^\s*Période de 3 mois : 94,97 € HT, prix fixé \(remise de 5,02 %\)$/m,
        /^\s*Période de 3 mois : 66,66 € HT, prix fixé$/m,
        /^\s*Période de 3 mois : 0,00 € HT, prix fixé$/m,
        /^Total d’une période de 3 mois HT : 161,63 €$/m,
      ]) assert.match(texteT, ligne, texteT);
      assert.ok(!platT.includes('Remise pour paiement'), `toutes les lignes au prix fixé : aucune phrase de remise\n${texteT}`);
      assert.ok(!platT.includes('remise de 0') && !platT.includes('remise de 2,5'), `ni remise nulle ni remise du devis sur une ligne au prix fixé\n${texteT}`);
      for (const condition of ['Facturation trimestrielle, à échoir.', PHRASES.periodes[3], PHRASES.prorata[3]]) assert.ok(platT.includes(condition), `condition absente « ${condition} »\n${texteT}`);
      // Aucune au prix fixé : la phrase courte, sans « sauf » ; aucune ligne ne porte « prix fixé ».
      const aucune = await creerDevisOk({ abonnement: { ...conditions, lignes: [{ ...LIGNES_A[0] }, { ...LIGNES_A[1] }] } });
      const texteN = await textePdf(aucune.id);
      const platN = aplati(texteN);
      assert.ok(platN.includes(PHRASES.remise('2,5')), `aucune ligne au prix fixé : phrase courte\n${texteN}`);
      assert.ok(!platN.includes('sauf pour les lignes') && !texteN.includes('prix fixé'), `aucune ligne au prix fixé : ni « sauf » ni « prix fixé »\n${texteN}`);
      for (const ligne of [/^\s*Période de 3 mois : 44,12 € HT$/m, /^\s*Période de 3 mois : 35,25 € HT$/m]) assert.match(texteN, ligne, texteN);
    });

    // ==================================================================================================================
    // Section 5 : révision et duplication.
    // ==================================================================================================================

    // Révision d'un devis signé : abonnement recopié à l'identique (conditions, lignes, prix de période saisi, copie du catalogue),
    // même si la fiche a été désactivée ou si les bornes du jour ont changé (une révision n'est pas une saisie nouvelle). Par la
    // session et par la clé `devis:write` (qui recopie sans envoyer la clé « abonnement »). La révision, non signée, se modifie.
    test('révision d’un devis signé : abonnement recopié à l’identique, copie du catalogue et conditions comprises, même après désactivation de la fiche et changement des bornes ; en session et par clé', async () => {
      const fiche = await ok(appeler('post', '/api/catalogue/articles', { reference: `TEST-K5-REV-${suffixe()}`, nom: 'TEST Article de la révision', prixVenteHt: '10', tauxTva: '20' }), 201);
      const lignes = [...LIGNES_A, { designation: 'TEST Article repris', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: '4,40', tauxTva: '20', catalogueFamille: 'articles', catalogueId: fiche.id }];
      for (const [quoi, auth, porte] of [['session', SA(), '/api/devis'], ['clé', cles.ecriture, '/api/v1/devis']]) {
        const devis = await creerDevisOk({ abonnement: { ...CONDITIONS_A, lignes } });
        await signer(devis.id);
        const source = sansId(await abonnementEnBase(devis.id));
        await ok(appeler('delete', `/api/catalogue/articles/${fiche.id}`));
        await avecParametres({ engagementMinMois: 24 }, async () => {
          const revision = await ok(appeler('post', `${porte}/${devis.id}/revisions`, {}, auth), 201);
          assert.equal(revision.version, 2, quoi);
          assert.deepEqual(sansId(await abonnementEnBase(revision.id)), source, `${quoi} : abonnement recopié à l’identique`);
          assert.deepEqual(revision.abonnement.totaux, (await lireDevis(devis.id)).abonnement.totaux, `${quoi} : mêmes totaux que le devis révisé`);
          assert.notEqual((await abonnementEnBase(revision.id)).id, (await abonnementEnBase(devis.id)).id, `${quoi} : un abonnement à part, pas le même`);
        });
        await ok(appeler('put', `/api/catalogue/articles/${fiche.id}`, { actif: true, reference: fiche.reference, nom: fiche.nom, prixVenteHt: '10', tauxTva: '20' }));
      }
      // Totaux de la révision de l'abonnement A seul : ceux de A.
      const devis = await creerDevisOk({ abonnement: abonnementA() });
      await signer(devis.id);
      const revision = await ok(appeler('post', `/api/devis/${devis.id}/revisions`, {}), 201);
      assert.deepEqual(abonnementLisible(revision.abonnement, 'révision'), ATTENDU_A);
      // La révision non signée se modifie ; le devis signé garde son abonnement.
      await ok(modifier(revision.id, corpsDevis({ abonnement: abonnementA({ preavisMois: 2 }) })));
      assert.equal((await abonnementEnBase(revision.id)).conditions.preavisMois, 2);
      assert.deepEqual(sansId(await abonnementEnBase(devis.id)), BASE_A);
    });

    // Duplication (choix par défaut, à confirmer) : un duplicata est un devis nouveau ; l'abonnement est recopié, mais ses
    // conditions doivent suivre les bornes du jour (engagement, durée de reconduction, préavis), sinon 409 sans consommer de
    // numéro (empreinte de toute la base, SequenceAffaire comprise). La remise copiée reste celle du devis source (et non le
    // paramètre du jour).
    test('duplication : abonnement recopié (remise du devis source, copie du catalogue) ; refusée (409, message exact) sans numéro consommé quand ses conditions ne suivent plus les bornes du jour (engagement, durée de reconduction, préavis)', async () => {
      const devis = await creerDevisOk({ abonnement: abonnementA() });
      await avecParametres({ tauxRemiseTrimestrielle: '9' }, async () => {
        const duplicata = await ok(appeler('post', `/api/devis/${devis.id}/duplication`, {}), 201);
        assert.equal(duplicata.version, 1);
        assert.notEqual(duplicata.dossierId, devis.dossierId);
        assert.deepEqual(sansId(await abonnementEnBase(duplicata.id)), BASE_A, 'abonnement recopié, remise du devis source');
        assert.deepEqual(abonnementLisible(duplicata.abonnement, 'duplicata'), ATTENDU_A);
      });
      const cas = [
        ['engagement sous le nouveau minimum', { engagementMinMois: 24 }, REFUS.engagementBornes(24, 60)],
        ['engagement au-delà du nouveau maximum', { engagementMaxMois: 6, engagementMinMois: 1 }, REFUS.engagementBornes(1, 6)],
      ];
      for (const [quoi, bornes, raison] of cas) {
        await avecParametres(bornes, async () => {
          await refuse(() => appeler('post', `/api/devis/${devis.id}/duplication`, {}), 409, REFUS.duplication(raison.replace(/\.$/, '')), quoi);
        });
      }
      // Durée de reconduction hors bornes : un abonnement sans engagement n'en a pas ; un engagement de 24 mois reconduit par
      // 12 mois, avec un minimum porté à 24.
      const reconduit = await creerDevisOk({ abonnement: abonnementA({ dureeEngagementMois: 24, dureeReconductionMois: 12 }) });
      await avecParametres({ engagementMinMois: 24 }, async () => {
        await refuse(() => appeler('post', `/api/devis/${reconduit.id}/duplication`, {}), 409, REFUS.duplication(REFUS.dureeReconductionBornes(24, 60).replace(/\.$/, '')), 'durée de reconduction sous le nouveau minimum');
      });
      // Préavis au-delà du nouveau maximum de l'engagement : sans engagement, préavis de 12 mois, maximum porté à 6.
      const preavis = await creerDevisOk({ abonnement: { ...CONDITIONS_A, dureeEngagementMois: null, reconductionTacite: undefined, dureeReconductionMois: undefined, preavisMois: 12, lignes: LIGNES_A } });
      await avecParametres({ engagementMinMois: 1, engagementMaxMois: 6 }, async () => {
        await refuse(() => appeler('post', `/api/devis/${preavis.id}/duplication`, {}), 409, REFUS.duplication(REFUS.preavisBornes(6).replace(/\.$/, '')), 'préavis au-delà du nouveau maximum');
      });
      // Bornes revenues : la duplication passe.
      await ok(appeler('post', `/api/devis/${preavis.id}/duplication`, {}), 201);
    });
  });
}
