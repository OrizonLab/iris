// Lot (k), sous-lot K-1b-1 : facture d'une échéance d'un contrat récurrent, côté serveur — création, montants, concordance V-1,
// double facturation, refus et droits (cadrage K-1b v4.1 du 11-12-2026, § 3.2.4, § 3.2.8 et § 3.2.9 ; v3 du 05-12-2026 pour ce qui
// est inchangé ; contrôle de cohérence de mode 1 sur la v4, « prêt à coder », notes N7 et N15).
//
// Décisions appliquées :
//  - ordre de Nelson du 05-12-2026, bloc K-1b (HISTORIQUE-DECISIONS.md:9757), mot pour mot : « La facture d'une échéance reprend
//    le montant de l'échéancier corrigé, sans recalcul. » ; « Il ne doit plus exister de montant négatif. » ;
//  - règle des montants du 05-12-2026 (« Prix d'une période = prix mensuel × nombre de mois × (1 − remise), arrondi une seule
//    fois. » ; « Une période incomplète […] est au prorata des jours de cette période, jamais des jours de l'année. » ; « Sur une
//    année entièrement couverte, le total fait pile le prix annuel et la dernière facture de l'année porte l'écart, avec une mention
//    de régularisation. ») ; réponses du 06-12-2026 : Q4 A (F mois par mois), Q6 B (aucun montant négatif), Q8 A (seule une année
//    entière est régularisée), Q6-N (« je suis ta recommandation pour l'admettre » : une dernière échéance à 0,00 € est admise) ;
//  - avis de l'expert-comptable du 06-12-2026 sur #790, V-1 : « la régularisation de décembre doit se calculer sur les montants
//    réellement facturés » ; « K-1b doit le garantir et le tester ». Lecture retenue (choix 18 du cadrage, à confirmer) :
//    concordance stricte à la création et à l'émission, 409 sinon, sans écriture ; « montants facturés » = montants figés des
//    échéances non annulées, avant tout avoir partiel ;
//  - options « sans réponse » de K-1b Q1 à Q9 (cadrage, § 1.6 et § 4) : Q6 b A (contrat figé), Q6 c (annulation refusée), Q6 d
//    (contrat terminé admis), Q6 f A (une facture d'échéance à 0,00 € compte), NK-04 (date au plus tôt la date prévue).
//
// Montants (classés C : CLAUDE.md, « un test manquant qui touche un montant ») : chaque attendu est écrit en dur, en centimes, et
// recalculé par le témoin en décimal exact (BigInt, aides/facture-echeance.mjs, hors de l'application) dans le premier test, qui
// vérifie aussi que chaque lecture plausible écartée donne un autre résultat ; la lecture écartée est écrite en commentaire à côté
// de chaque attendu. Dates transposées dans le passé (cadrage, § 3.2.9, « Dates passées ») : 2027 → 2025, 2028 → 2024 ; les cas
// sur deux années (H, I) gardent leur écart d'un an (2025-2026).
//
// Chaque refus est prouvé sans écriture (empreinte de toute la base, aucun numéro consommé). Fichier propre au lot, avec sa base
// jetable ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import {
  ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, MENTION_REGULARISATION_DEFAUT as MENTION_DEFAUT, REFUS, TEXTES, aplatir, banc, centimes, exact, fr, lendemain, randomUUID,
} from './aides/facture-echeance.mjs';

const TITRE = 'Lot K-1b-1 : facture d’une échéance d’un contrat récurrent — montants, concordance V-1, double facturation, refus et droits (cadrage v4.1)';

// ---------------------------------------------------------------------------------------------------------------------
// Jeu de montants (centimes). `l(...)` : une ligne attendue [désignation, début, fin, HT, base, remise, régularisation, taux].
// ---------------------------------------------------------------------------------------------------------------------
const l = (designation, debut, fin, ht, base = ht, remise = 0n, regularisation = false, taux = '20') => ({ designation, debut, fin, ht, base, remise, regularisation, taux });
// Contrats (corps de POST /api/contrats-recurrents, sans client ni lignes) et lignes (corps d'une ligne).
const ABO = (periodicite, tauxRemise = null, extra = {}) => ({ type: 'ABONNEMENT', periodiciteFacturationMois: periodicite, terme: 'A_ECHOIR', tauxRemise, ...extra });
const MAINT = (periodicite, extra = {}) => ({ type: 'MAINTENANCE', periodiciteFacturationMois: periodicite, terme: 'A_ECHOIR', tauxRemise: null, ...extra });
const ligne = (designation, prix, extra = {}) => ({ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: prix, periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025', ...extra });
const an = (designation, prix, extra = {}) => ligne(designation, prix, { periodePrix: 'AN', ...extra });

// Cas du tableau de #790 (v3, § 3.2.9) et cas limites A à J de l'avis (§ 2.3) avec Q6-N (v4.1, § 3.2.9). Pour chaque cas : le
// contrat, ses lignes (clôtures et ajouts compris), la période facturée, et l'attendu : lignes, totaux HT, TVA et TTC, ventilation
// par taux [taux, HT, TVA, TTC], fin de la période, date de facturation prévue, date de la prestation préremplie (le plus tardif
// des `fin` des lignes : QK-R1 et K-1b Q4 A, choix 16), prix annuel figé d'une ligne régularisée.
const CAS = {
  // 1. Abonnement à 100 € par mois, à échoir.
  // Mensuel, avril 2025 : 100,00 € ; TVA 20,00 € ; TTC 120,00 €.
  mensuel: {
    contrat: ABO(1), lignes: [ligne('Abo M', '100')], periode: '2025-04-01',
    attendu: { lignes: [l('Abo M', '2025-04-01', '2025-04-30', 10000n)], ht: 10000n, tva: 2000n, ttc: 12000n, ventilation: [['20', 10000n, 2000n, 12000n]], fin: '2025-04-30', prevue: '2025-04-01', prestation: '2025-04-30' },
  },
  // Trimestriel à 3 %, du 01-04-2025 au 30-06-2025 (critère 1, transposé) : 100 × 3 × 0,97 = 291,00 € ; base 300,00 €, remise
  // 9,00 € ; TVA 58,20 € (sur le net ; sur la base, 60,00 €) ; TTC 349,20 €.
  trimestriel: {
    contrat: ABO(3, '3'), lignes: [ligne('Abo T', '100')], periode: '2025-04-01',
    attendu: { lignes: [l('Abo T', '2025-04-01', '2025-06-30', 29100n, 30000n, 900n)], ht: 29100n, tva: 5820n, ttc: 34920n, ventilation: [['20', 29100n, 5820n, 34920n]], fin: '2025-06-30', prevue: '2025-04-01', prestation: '2025-06-30' },
  },
  // Semestriel à 5 %, 1er semestre 2025 : 570,00 € ; base 600,00 €, remise 30,00 € ; TVA 114,00 € ; TTC 684,00 €.
  semestriel: {
    contrat: ABO(6, '5'), lignes: [ligne('Abo S', '100')], periode: '2025-01-01',
    attendu: { lignes: [l('Abo S', '2025-01-01', '2025-06-30', 57000n, 60000n, 3000n)], ht: 57000n, tva: 11400n, ttc: 68400n, ventilation: [['20', 57000n, 11400n, 68400n]], fin: '2025-06-30', prevue: '2025-01-01', prestation: '2025-06-30' },
  },
  // Annuel à 10 %, 2025 : 1 080,00 € ; base 1 200,00 €, remise 120,00 € ; TVA 216,00 € ; TTC 1 296,00 €.
  annuel: {
    contrat: ABO(12, '10'), lignes: [ligne('Abo A', '100')], periode: '2025-01-01',
    attendu: { lignes: [l('Abo A', '2025-01-01', '2025-12-31', 108000n, 120000n, 12000n)], ht: 108000n, tva: 21600n, ttc: 129600n, ventilation: [['20', 108000n, 21600n, 129600n]], fin: '2025-12-31', prevue: '2025-01-01', prestation: '2025-12-31' },
  },
  // 2. Prix annuel saisi à 1 000 € (prix de la période, annuel à 10 %) : 1 000,00 € ; base 1 200,00 €, remise 200,00 € ; TVA
  // 200,00 € ; TTC 1 200,00 €. Écarte la remise du contrat appliquée par-dessus le prix saisi (900,00 €).
  prixSaisi: {
    contrat: ABO(12, '10'), lignes: [ligne('Abo PS', '100', { prixPeriodeHt: '1000' })], periode: '2025-01-01',
    attendu: { lignes: [l('Abo PS', '2025-01-01', '2025-12-31', 100000n, 120000n, 20000n)], ht: 100000n, tva: 20000n, ttc: 120000n, ventilation: [['20', 100000n, 20000n, 120000n]], fin: '2025-12-31', prevue: '2025-01-01', prestation: '2025-12-31' },
  },
  // 4. Début le 15-03-2025, 100 € par mois.
  // Mensuel, mars : 100 × 17/31 = 54,838… → 54,84 € ; TVA 10,968 → 10,97 € ; TTC 65,81 €. Écarte le prorata sur 30 jours
  // (56,67 €) et le prorata sur les jours de l'année (1 200 × 17/365 = 55,89 €).
  debutMensuel: {
    contrat: ABO(1, null, { dateDebut: '15-03-2025' }), lignes: [ligne('Abo DM', '100', { dateDebut: '15-03-2025' })], periode: '2025-03-15',
    attendu: { lignes: [l('Abo DM', '2025-03-15', '2025-03-31', 5484n)], ht: 5484n, tva: 1097n, ttc: 6581n, ventilation: [['20', 5484n, 1097n, 6581n]], fin: '2025-03-31', prevue: '2025-03-15', prestation: '2025-03-31' },
  },
  // Trimestriel à 3 %, du 15-03-2025 au 31-03-2025 : 291 × (17/31) / 3 = 53,193… → 53,19 € ; base 54,84 €, remise 1,65 € ; TVA
  // 10,638 → 10,64 € ; TTC 63,83 €. Écarte la remise retirée d'une période incomplète (54,84 €) et la remise arrondie seule puis
  // retranchée (54,84 − 1,65 = 53,19 : même valeur ici, écartée par le cas A).
  debutTrimestriel: {
    contrat: ABO(3, '3', { dateDebut: '15-03-2025' }), lignes: [ligne('Abo DT', '100', { dateDebut: '15-03-2025' })], periode: '2025-03-15',
    attendu: { lignes: [l('Abo DT', '2025-03-15', '2025-03-31', 5319n, 5484n, 165n)], ht: 5319n, tva: 1064n, ttc: 6383n, ventilation: [['20', 5319n, 1064n, 6383n]], fin: '2025-03-31', prevue: '2025-03-15', prestation: '2025-03-31' },
  },
  // Annuel à 10 %, du 15-03-2025 au 31-12-2025 : F = 17/31 + 9 ; 90 × F = 859,354… → 859,35 € ; base 954,838… → 954,84 €,
  // remise 95,49 € ; TVA 171,87 € ; TTC 1 031,22 €. Écarte l'année au jour (1 080 × 292/365 = 864,00 €).
  debutAnnuel: {
    contrat: ABO(12, '10', { dateDebut: '15-03-2025' }), lignes: [ligne('Abo DA', '100', { dateDebut: '15-03-2025' })], periode: '2025-03-15',
    attendu: { lignes: [l('Abo DA', '2025-03-15', '2025-12-31', 85935n, 95484n, 9549n)], ht: 85935n, tva: 17187n, ttc: 103122n, ventilation: [['20', 85935n, 17187n, 103122n]], fin: '2025-12-31', prevue: '2025-03-15', prestation: '2025-12-31' },
  },
  // 5. Fin le 20-06-2025, mensuel : 100 × 20/30 = 66,666… → 66,67 € ; TVA 13,334 → 13,33 € ; TTC 80,00 €. Période tronquée à
  // l'horizon (fin 20-06), date de la prestation préremplie au 20-06-2025 (dernier jour couvert, QK-R1).
  finMensuel: {
    contrat: ABO(1), lignes: [ligne('Abo FM', '100')], clotures: [[0, '20-06-2025']], periode: '2025-06-01',
    attendu: { lignes: [l('Abo FM', '2025-06-01', '2025-06-20', 6667n)], ht: 6667n, tva: 1333n, ttc: 8000n, ventilation: [['20', 6667n, 1333n, 8000n]], fin: '2025-06-20', prevue: '2025-06-01', prestation: '2025-06-20' },
  },
  // Fin le 20-05-2025, trimestriel à 3 % : F = 1 + 20/31 ; 291 × F / 3 = 159,580… → 159,58 € ; base 164,516… → 164,52 €, remise
  // 4,94 € ; TVA 31,916 → 31,92 € ; TTC 191,50 €. Trimestre tronqué au 20-05 (critère 11 : date préremplie au 20-05, et non au
  // 30-06, fin du bloc civil). Écarte le prorata sur les jours du trimestre (291 × 50/91 = 159,89 €).
  finTrimestriel: {
    contrat: ABO(3, '3'), lignes: [ligne('Abo FT', '100')], clotures: [[0, '20-05-2025']], periode: '2025-04-01',
    attendu: { lignes: [l('Abo FT', '2025-04-01', '2025-05-20', 15958n, 16452n, 494n)], ht: 15958n, tva: 3192n, ttc: 19150n, ventilation: [['20', 15958n, 3192n, 19150n]], fin: '2025-05-20', prevue: '2025-04-01', prestation: '2025-05-20' },
  },
  // 6. Ligne ajoutée le 10-04-2025 à un contrat annuel à 10 % sans ligne (période non encore facturée) : F = 21/30 + 8 ; 90 × 8,7
  // = 783,00 € ; base 870,00 €, remise 87,00 € ; TVA 156,60 € ; TTC 939,60 €. Écarte l'année au jour (1 080 × 266/365 =
  // 787,07 €) et la remise oubliée au prorata (870,00 €).
  ligneAjoutee: {
    contrat: ABO(12, '10'), lignes: [], ajouts: [ligne('Abo LA', '100', { dateDebut: '10-04-2025' })], periode: '2025-01-01',
    attendu: { lignes: [l('Abo LA', '2025-04-10', '2025-12-31', 78300n, 87000n, 8700n)], ht: 78300n, tva: 15660n, ttc: 93960n, ventilation: [['20', 78300n, 15660n, 93960n]], fin: '2025-12-31', prevue: '2025-01-01', prestation: '2025-12-31' },
  },
  // 7. Maintenance à 1 000 € par an, début le 15-03-2025, au mois : mars 1 000 / 12 × 17/31 = 45,698… → 45,70 € ; TVA 9,14 € ; TTC
  // 54,84 €. Écarte l'année au jour (1 000 × 17/365 = 46,58 €).
  maintenanceMars: {
    contrat: MAINT(1, { dateDebut: '15-03-2025' }), lignes: [an('Maint 7', '1000', { dateDebut: '15-03-2025' })], periode: '2025-03-15',
    attendu: { lignes: [l('Maint 7', '2025-03-15', '2025-03-31', 4570n)], ht: 4570n, tva: 914n, ttc: 5484n, ventilation: [['20', 4570n, 914n, 5484n]], fin: '2025-03-31', prevue: '2025-03-15', prestation: '2025-03-31' },
  },
  // Même contrat, décembre 2025 : année incomplète (début le 15-03), sans régularisation ni mention (Q8 A) : 83,33 € ; TVA 16,67 € ;
  // TTC 100,00 €. Écarte la régularisation d'une année incomplète (1 000 − 45,70 − 8 × 83,33 = 287,66 €, ou 83,37 €).
  maintenanceDecembreIncomplete: {
    contrat: MAINT(1, { dateDebut: '15-03-2025' }), lignes: [an('Maint 7D', '1000', { dateDebut: '15-03-2025' })], periode: '2025-12-01',
    attendu: { lignes: [l('Maint 7D', '2025-12-01', '2025-12-31', 8333n)], ht: 8333n, tva: 1667n, ttc: 10000n, ventilation: [['20', 8333n, 1667n, 10000n]], fin: '2025-12-31', prevue: '2025-12-01', prestation: '2025-12-31' },
  },
  // 8. Terme échu, trimestriel, sans remise (la remise ne s'applique qu'à échoir) : 300,00 € ; TVA 60,00 € ; TTC 360,00 € ; date
  // prévue le 30-06-2025 (fin de la période, NK-04).
  echu: {
    contrat: ABO(3, null, { terme: 'ECHU' }), lignes: [ligne('Abo E', '100')], periode: '2025-04-01',
    attendu: { lignes: [l('Abo E', '2025-04-01', '2025-06-30', 30000n)], ht: 30000n, tva: 6000n, ttc: 36000n, ventilation: [['20', 30000n, 6000n, 36000n]], fin: '2025-06-30', prevue: '2025-06-30', prestation: '2025-06-30' },
  },
  // A. 49,50 € par mois, trimestriel à 3 % : 144,045 exact → 144,05 € (demi au-dessus) ; base 148,50 €, remise 4,45 € ; TVA
  // 28,81 € ; TTC 172,86 €. Écarte la troncature et l'arrondi au pair (144,04 €), la remise arrondie d'abord puis retranchée
  // (148,50 − 4,46 = 144,04 €) et le prix mensuel remisé arrondi puis multiplié (48,02 × 3 = 144,06 €).
  A: {
    contrat: ABO(3, '3'), lignes: [ligne('Abo A49', '49,50')], periode: '2025-04-01',
    attendu: { lignes: [l('Abo A49', '2025-04-01', '2025-06-30', 14405n, 14850n, 445n)], ht: 14405n, tva: 2881n, ttc: 17286n, ventilation: [['20', 14405n, 2881n, 17286n]], fin: '2025-06-30', prevue: '2025-04-01', prestation: '2025-06-30' },
  },
  // B. 0,50 € par mois, trimestriel à 1 % : 1,485 exact → 1,49 € ; base 1,50 €, remise 0,01 € ; TVA 0,298 → 0,30 € ; TTC 1,79 €.
  // Écarte la troncature et l'arrondi au pair (1,48 €), la remise arrondie d'abord (0,02 € : 1,48 €) et le prix mensuel remisé
  // arrondi (0,50 × 3 = 1,50 €).
  B: {
    contrat: ABO(3, '1'), lignes: [ligne('Abo B', '0,50')], periode: '2025-04-01',
    attendu: { lignes: [l('Abo B', '2025-04-01', '2025-06-30', 149n, 150n, 1n)], ht: 149n, tva: 30n, ttc: 179n, ventilation: [['20', 149n, 30n, 179n]], fin: '2025-06-30', prevue: '2025-04-01', prestation: '2025-06-30' },
  },
  // D. 100 € par mois, début le 15-02-2025, mensuel : 14/28 = 0,5 → 50,00 € ; TVA 10,00 € ; TTC 60,00 €. Écarte le prorata sur
  // 30 jours (46,67 €) et un jour de moins compté (13/28 : 46,43 €).
  Dmensuel2025: {
    contrat: ABO(1, null, { dateDebut: '15-02-2025' }), lignes: [ligne('Abo D25', '100', { dateDebut: '15-02-2025' })], periode: '2025-02-15',
    attendu: { lignes: [l('Abo D25', '2025-02-15', '2025-02-28', 5000n)], ht: 5000n, tva: 1000n, ttc: 6000n, ventilation: [['20', 5000n, 1000n, 6000n]], fin: '2025-02-28', prevue: '2025-02-15', prestation: '2025-02-28' },
  },
  // Idem, début le 15-02-2024 (bissextile) : 15/29 → 51,724… → 51,72 € ; TVA 10,344 → 10,34 € ; TTC 62,06 €. Écarte un février de
  // 28 jours en 2024 (15/28 : 53,57 €) et le prorata sur 30 jours (50,00 €).
  Dmensuel2024: {
    contrat: ABO(1, null, { dateDebut: '15-02-2024' }), lignes: [ligne('Abo D24', '100', { dateDebut: '15-02-2024' })], periode: '2024-02-15',
    attendu: { lignes: [l('Abo D24', '2024-02-15', '2024-02-29', 5172n)], ht: 5172n, tva: 1034n, ttc: 6206n, ventilation: [['20', 5172n, 1034n, 6206n]], fin: '2024-02-29', prevue: '2024-02-15', prestation: '2024-02-29' },
  },
  // 100 € par mois, début le 15-02-2025, trimestriel à 3 % : F = 14/28 + 1 = 1,5 ; 291 × 1,5 / 3 = 145,50 € ; base 150,00 €, remise
  // 4,50 € ; TVA 29,10 € ; TTC 174,60 €. (Le prorata sur les jours du trimestre, 45/90, donne ici la même valeur : le cas 2024
  // l'écarte.)
  Dtrimestriel2025: {
    contrat: ABO(3, '3', { dateDebut: '15-02-2025' }), lignes: [ligne('Abo DT25', '100', { dateDebut: '15-02-2025' })], periode: '2025-02-15',
    attendu: { lignes: [l('Abo DT25', '2025-02-15', '2025-03-31', 14550n, 15000n, 450n)], ht: 14550n, tva: 2910n, ttc: 17460n, ventilation: [['20', 14550n, 2910n, 17460n]], fin: '2025-03-31', prevue: '2025-02-15', prestation: '2025-03-31' },
  },
  // Idem, début le 15-02-2024 : F = 15/29 + 1 ; 291 × F / 3 = 147,172… → 147,17 € ; base 151,724… → 151,72 €, remise 4,55 € ; TVA
  // 29,434 → 29,43 € ; TTC 176,60 €. Écarte le prorata sur les jours du trimestre (291 × 46/91 = 147,10 €) et un février de 28
  // jours (145,50 + 0,52 → 150,64 € de base).
  Dtrimestriel2024: {
    contrat: ABO(3, '3', { dateDebut: '15-02-2024' }), lignes: [ligne('Abo DT24', '100', { dateDebut: '15-02-2024' })], periode: '2024-02-15',
    attendu: { lignes: [l('Abo DT24', '2024-02-15', '2024-03-31', 14717n, 15172n, 455n)], ht: 14717n, tva: 2943n, ttc: 17660n, ventilation: [['20', 14717n, 2943n, 17660n]], fin: '2024-03-31', prevue: '2024-02-15', prestation: '2024-03-31' },
  },
  // F. Deux taux, trimestriel à 3 % (taux d'illustration, sans qualification) : 100 € par mois à 20 % → 291,00 € (base 300,00 €,
  // remise 9,00 €) ; 25,55 € par mois à 10 % → 74,3505 → 74,35 € (base 76,65 €, remise 2,30 €). TVA par taux, sur le net :
  // 58,20 € + 7,435 → 7,44 € = 65,64 € ; HT 365,35 € ; TTC 430,99 €. Écarte la TVA sur la base (60,00 + 7,67 = 67,67 €), la TVA
  // tronquée (7,43 €) et un taux unique (73,07 €).
  F: {
    contrat: ABO(3, '3'), lignes: [ligne('Abo F20', '100'), ligne('Abo F10', '25,55', { tauxTva: '10' })], periode: '2025-04-01',
    attendu: {
      lignes: [l('Abo F20', '2025-04-01', '2025-06-30', 29100n, 30000n, 900n), l('Abo F10', '2025-04-01', '2025-06-30', 7435n, 7665n, 230n, false, '10')],
      ht: 36535n, tva: 6564n, ttc: 43099n, ventilation: [['10', 7435n, 744n, 8179n], ['20', 29100n, 5820n, 34920n]], fin: '2025-06-30', prevue: '2025-04-01', prestation: '2025-06-30',
    },
  },
  // I. Maintenance à 1 000 € par an, trimestriel, début le 15-11-2025 : 4e trimestre 2025, F = 16/30 + 1 ; 1 000 / 12 × 46/30 =
  // 127,777… → 127,78 € ; TVA 25,556 → 25,56 € ; TTC 153,34 €. Écarte le prorata sur les jours du trimestre (250 × 47/92 =
  // 127,72 €) et l'année au jour (1 000 × 47/365 = 128,77 €).
  Iq4_2025: {
    contrat: MAINT(3, { dateDebut: '15-11-2025' }), lignes: [an('Maint I', '1000', { dateDebut: '15-11-2025' })], periode: '2025-11-15',
    attendu: { lignes: [l('Maint I', '2025-11-15', '2025-12-31', 12778n)], ht: 12778n, tva: 2556n, ttc: 15334n, ventilation: [['20', 12778n, 2556n, 15334n]], fin: '2025-12-31', prevue: '2025-11-15', prestation: '2025-12-31' },
  },
};

// Cas régularisés ou à mention (émis, PDF lu) : maintenance au mois sur une année entière (3, C, H), semestrielle (J), et Q6-N.
// Chacun : le contrat, sa ligne (année 2025 entière, ligne ouverte), les périodes facturées dans l'ordre, et l'attendu de chacune.
const REGULARISES = {
  // 3. Maintenance à 1 000 € par an, au mois, 2025 entière : janvier 1 000 / 12 = 83,333… → 83,33 € (TVA 16,67 €, TTC 100,00 €) ;
  // décembre 1 000,00 − 11 × 83,33 = 83,37 €, régularisé (TVA 16,674 → 16,67 €, TTC 100,04 €), mention « Régularisation de fin
  // d'année : cette échéance porte l'écart d'arrondi entre le prix annuel de 1 000,00 € HT et les autres échéances de l'année. »
  // (critère 7 ; texte (a'), K-1b Q2, « Q2: a' » de Nelson du 13-12-2026, lot CR-S1, au lieu de (c)). Écarte un décembre sans régularisation
  // (83,33 €, un total annuel de 999,96 €) et une mention sans le prix annuel.
  maintenance1000: {
    contrat: MAINT(1), ligne: an('Maint 3', '1000'), prixAnnuel: 100000n,
    periodes: [['2025-01-01', '2025-01-31', 8333n, false, 1667n, 10000n], ['2025-12-01', '2025-12-31', 8337n, true, 1667n, 10004n]],
  },
  // C. Maintenance à 1 000,02 € par an, au mois : janvier 83,335 exact → 83,34 € (TVA 16,668 → 16,67 €, TTC 100,01 €) ; décembre
  // 1 000,02 − 11 × 83,34 = 83,28 €, régularisé à la baisse (TVA 16,656 → 16,66 €, TTC 99,94 €), mention « … 1 000,02 € HT ».
  // Écarte la troncature de la part (83,33 € et un décembre à 83,39 €) et un décembre non régularisé (83,34 €).
  C: {
    contrat: MAINT(1), ligne: an('Maint C', '1000,02'), prixAnnuel: 100002n,
    periodes: [['2025-01-01', '2025-01-31', 8334n, false, 1667n, 10001n], ['2025-12-01', '2025-12-31', 8328n, true, 1666n, 9994n]],
  },
  // J. Maintenance à 1 000,01 € par an, semestrielle : 1er semestre 500,005 exact → 500,01 € (TVA 100,002 → 100,00 €, TTC
  // 600,01 €) ; 2e semestre 1 000,01 − 500,01 = 500,00 €, régularisé (TVA 100,00 €, TTC 600,00 €), mention « … 1 000,01 € HT ».
  // Écarte la troncature (500,00 € puis 500,01 €) et un 2e semestre non régularisé (500,01 €).
  J: {
    contrat: MAINT(6), ligne: an('Maint J', '1000,01'), prixAnnuel: 100001n,
    periodes: [['2025-01-01', '2025-06-30', 50001n, false, 10000n, 60001n], ['2025-07-01', '2025-12-31', 50000n, true, 10000n, 60000n]],
  },
  // Q6-N. Maintenance à 0,11 € par an, au mois : janvier 0,11 / 12 = 0,00916… → 0,01 € (TVA 0,002 → 0,00 €, TTC 0,01 €) ; décembre
  // 0,11 − 11 × 0,01 = 0,00 €, régularisé (drapeau vrai : 0,00 ≠ 0,01), avec la mention « … 0,11 € HT » (critère 13). Écarte la
  // troncature (0,00 € en janvier, 0,11 € en décembre) et un décembre sans régularisation (0,01 €).
  Q6N: {
    contrat: MAINT(1), ligne: an('Maint N', '0,11'), prixAnnuel: 11n,
    periodes: [['2025-01-01', '2025-01-31', 1n, false, 0n, 1n], ['2025-12-01', '2025-12-31', 0n, true, 0n, 0n]],
  },
  // Quantité différente de 1 (QK-R3, prix annuel figé = arrondi(quantité × prix unitaire), § 3.2.3). Maintenance de 1,5 unité à
  // 666,67 € par an, au mois : prix annuel 1,5 × 666,67 = 1 000,005 exact → 1 000,01 € (demi au-dessus) ; janvier 1 000,005 / 12
  // = 83,33375 → 83,33 € (TVA 16,666 → 16,67 €, TTC 100,00 €) ; décembre 1 000,01 − 11 × 83,33 = 83,38 €, régularisé (TVA 16,676
  // → 16,68 €, TTC 100,06 €), mention « … 1 000,01 € HT ». Écarte : un prix annuel pris sur le prix unitaire seul (666,67 €) ou
  // sur la quantité seule (1,50 €) ; un prix annuel tronqué ou arrondi au pair (1 000,00 €, et un décembre à 83,37 €).
  quantite: {
    contrat: MAINT(1), ligne: an('Maint Q', '666,67', { quantite: '1,5' }), prixAnnuel: 100001n,
    periodes: [['2025-01-01', '2025-01-31', 8333n, false, 1667n, 10000n], ['2025-12-01', '2025-12-31', 8338n, true, 1668n, 10006n]],
  },
};

const montantFr = (c) => exact.texte(c);
// Chemins des deux routes nouvelles sous /api/v1, qui ne doivent pas exister (session seulement).
const ROUTES_V1 = {
  apercu: (id) => `/contrats-recurrents/${id}/echeances/2025-04-01/apercu-facture`,
  creation: (id) => `/contrats-recurrents/${id}/echeances/2025-04-01/facture`,
};
const aplatiFr = (texte) => aplatir(texte);

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('cas');

    // --- Aides propres au fichier ---
    const nouveauContrat = async ({ contrat, lignes, ajouts = [], clotures = [] }, auth) => {
      const cree = await b.creerContrat({ ...contrat, lignes, ...(auth ? { auth } : {}) });
      for (const ajout of ajouts) await b.ok(b.ajouterLigne(cree.id, ajout), 201);
      for (const [index, dateFin] of clotures) await b.ok(b.cloturerLigne(cree.id, cree.lignes[index].id, dateFin));
      return cree;
    };
    // Vérifie une facture d'échéance en base : la pièce, ses lignes (quantité 1, prix unitaire = montant, aucun recalcul), sa
    // ventilation, et une échéance facturée par ligne avec ses copies figées.
    const verifierFacture = async (factureId, contrat, periode, attendu, quoi, { statut = 'BROUILLON' } = {}) => {
      const f = await b.facture(factureId);
      assert.deepEqual(
        [f.type, f.statut, f.origine, f.contratRecurrentId, f.echeanceDebut, f.periodeDebut, f.periodeFin, f.datePrestation],
        ['FACTURE', statut, 'CONTRAT_RECURRENT', contrat.id, periode, periode, attendu.fin, attendu.prestation], `${quoi} : pièce`,
      );
      assert.deepEqual([centimes(f.totalHt), centimes(f.totalTva), centimes(f.totalTtc)], [attendu.ht, attendu.tva, attendu.ttc], `${quoi} : totaux HT, TVA, TTC`);
      const lignes = await b.lignesFacture(factureId);
      assert.deepEqual(
        lignes.map((x) => [x.designation, x.quantite, centimes(x.prixUnitaireHt), centimes(x.totalHt), exact.unites(x.tauxTva, 2)]),
        attendu.lignes.map((x) => [`${x.designation} du ${fr(x.debut)} au ${fr(x.fin)}`, '1.000', x.ht, x.ht, exact.unites(x.taux, 2)]),
        `${quoi} : lignes (désignation avec la période de la ligne, quantité 1, prix unitaire = montant de l’échéance)`,
      );
      const ventilation = await b.ventilation(factureId);
      assert.deepEqual(ventilation.map((v) => [String(Number(v.tauxTva)), centimes(v.totalHt), centimes(v.totalTva), centimes(v.totalTtc)]), attendu.ventilation, `${quoi} : ventilation par taux`);
      const echeances = await b.echeancesDeFacture(factureId);
      const parLigne = new Map(lignes.map((x) => [x.id, x]));
      assert.equal(echeances.length, attendu.lignes.length, `${quoi} : une échéance facturée par ligne`);
      for (const e of echeances) {
        const ligneFacture = parLigne.get(e.factureLigneId);
        assert.ok(ligneFacture, `${quoi} : échéance rattachée à une ligne de la facture`);
        const a = attendu.lignes[lignes.indexOf(ligneFacture)];
        assert.deepEqual(
          [e.contratRecurrentId, e.periodeDebut, e.periodeFin, e.dateFacturationPrevue, e.debut, e.fin, centimes(e.montantHt), centimes(e.montantBaseHt), centimes(e.remiseHt), e.regularisation, e.annulee],
          [contrat.id, periode, attendu.fin, attendu.prevue, a.debut, a.fin, a.ht, a.base, a.remise, a.regularisation, false],
          `${quoi} : échéance facturée de « ${a.designation} »`,
        );
      }
      return { f, lignes, echeances };
    };
    // Aperçu : totaux HT, TVA et TTC égaux à ceux de la facture créée ensuite.
    const verifierApercu = (apercu, attendu, quoi) => {
      assert.deepEqual([centimes(apercu.totalHt), centimes(apercu.totalTva), centimes(apercu.totalTtc)], [attendu.ht, attendu.tva, attendu.ttc], `${quoi} : totaux de l’aperçu`);
    };

    // ------------------------------------------------------------------------------------------------------------------
    // Témoin : chaque attendu recalculé en décimal exact, et chaque lecture écartée vérifiée distincte.
    // ------------------------------------------------------------------------------------------------------------------

    // Le témoin recalcule chaque ligne (abonnement : arrondi(q × pu × F × (1 − t)) et arrondi(q × pu × F) ; maintenance :
    // arrondi(A / 12 × F)), chaque TVA par taux et chaque TTC. Il vérifie ensuite, cas par cas, que la lecture écartée écrite en
    // commentaire donne un autre résultat : sans cela, le test ne prouverait rien contre elle.
    test('témoin en décimal exact : chaque montant attendu recalculé, et chaque lecture écartée donne un autre montant', () => {
      const prixDe = { 'Abo M': ['100', '0'], 'Abo T': ['100', '3'], 'Abo S': ['100', '5'], 'Abo A': ['100', '10'], 'Abo DM': ['100', '0'], 'Abo DT': ['100', '3'], 'Abo DA': ['100', '10'], 'Abo FM': ['100', '0'], 'Abo FT': ['100', '3'], 'Abo LA': ['100', '10'], 'Abo E': ['100', '0'], 'Abo A49': ['49,50', '3'], 'Abo B': ['0,50', '1'], 'Abo D25': ['100', '0'], 'Abo D24': ['100', '0'], 'Abo DT25': ['100', '3'], 'Abo DT24': ['100', '3'], 'Abo F20': ['100', '3'], 'Abo F10': ['25,55', '3'] };
      const annuels = { 'Maint 7': '1000', 'Maint 7D': '1000', 'Maint I': '1000' };
      for (const [nom, cas] of Object.entries(CAS)) {
        const parTaux = new Map();
        for (const x of cas.attendu.lignes) {
          if (x.designation === 'Abo PS') {
            // Prix de la période saisi (1 000 € pour l'année entière) : le montant est le prix saisi ; la base, 100 × 12.
            assert.deepEqual([x.ht, x.base], [100000n, exact.abonnement({ prix: '100', debut: x.debut, fin: x.fin }).base], nom);
          } else if (prixDe[x.designation]) {
            const [prix, taux] = prixDe[x.designation];
            const calcule = exact.abonnement({ prix, taux, debut: x.debut, fin: x.fin });
            assert.deepEqual([x.ht, x.base, x.remise], [calcule.ht, calcule.base, calcule.base - calcule.ht], `${nom} : ${x.designation}`);
          } else {
            assert.equal(x.ht, exact.partAnnuelle({ prix: annuels[x.designation], debut: x.debut, fin: x.fin }), `${nom} : ${x.designation}`);
            assert.deepEqual([x.base, x.remise], [x.ht, 0n], `${nom} : maintenance sans remise`);
          }
          parTaux.set(x.taux, (parTaux.get(x.taux) ?? 0n) + x.ht);
        }
        const ventilation = [...parTaux].sort(([a], [c]) => Number(a) - Number(c)).map(([taux, ht]) => [taux, ht, exact.tva(ht, taux), ht + exact.tva(ht, taux)]);
        assert.deepEqual(ventilation, cas.attendu.ventilation, `${nom} : ventilation`);
        const somme = (i) => ventilation.reduce((s, v) => s + v[i], 0n);
        assert.deepEqual([somme(1), somme(2), somme(3)], [cas.attendu.ht, cas.attendu.tva, cas.attendu.ttc], `${nom} : totaux`);
      }
      for (const [nom, cas] of Object.entries(REGULARISES)) {
        const { prixUnitaireHt: prix, quantite } = cas.ligne;
        const periodicite = cas.contrat.periodiciteFacturationMois;
        const part = exact.partAnnuelle({ quantite, prix, debut: '2025-01-01', fin: periodicite === 1 ? '2025-01-31' : '2025-06-30' });
        const decembre = exact.prixAnnuel({ quantite, prix }) - (12n / BigInt(periodicite) - 1n) * part;
        assert.equal(cas.prixAnnuel, exact.prixAnnuel({ quantite, prix }), `${nom} : prix annuel`);
        const [premiere, derniere] = cas.periodes;
        assert.deepEqual([premiere[2], premiere[3], derniere[2], derniere[3]], [part, false, decembre, decembre !== part], `${nom} : part ordinaire et régularisation`);
        for (const [, , ht, , tva, ttc] of cas.periodes) assert.deepEqual([tva, ttc], [exact.tva(ht, '20'), ht + exact.tva(ht, '20')], `${nom} : TVA et TTC de ${ht}`);
        assert.notEqual(derniere[2], part, `${nom} : la régularisation change le dernier montant (sinon aucune lecture n’est départagée)`);
      }
      // Lectures écartées, une par une (chacune distincte de l'attendu).
      const differe = (lecture, attendu, quoi) => assert.notEqual(lecture, attendu, `lecture écartée « ${quoi} » : elle donnerait le même montant`);
      const q2 = { debut: '2025-04-01', fin: '2025-06-30' };
      differe(exact.abonnement({ prix: '49,50', taux: '3', ...q2 }, exact.tronque).ht, CAS.A.attendu.ht, 'A tronqué');
      differe(exact.abonnement({ prix: '49,50', taux: '3', ...q2 }, exact.auPair).ht, CAS.A.attendu.ht, 'A au pair');
      differe(14850n - exact.arrondi(14850n * 300n, 10000n), CAS.A.attendu.ht, 'A : remise arrondie puis retranchée');
      differe(exact.arrondi(4950n * 9700n, 10000n) * 3n, CAS.A.attendu.ht, 'A : prix mensuel remisé arrondi puis multiplié');
      differe(exact.abonnement({ prix: '0,50', taux: '1', ...q2 }, exact.tronque).ht, CAS.B.attendu.ht, 'B tronqué');
      differe(exact.abonnement({ prix: '0,50', taux: '1', ...q2 }, exact.auPair).ht, CAS.B.attendu.ht, 'B au pair');
      differe(150n - exact.arrondi(150n * 100n, 10000n), CAS.B.attendu.ht, 'B : remise arrondie puis retranchée');
      differe(exact.arrondi(10000n * 17n, 30n), CAS.debutMensuel.attendu.ht, '4 : prorata sur 30 jours');
      differe(exact.arrondi(120000n * 17n, 365n), CAS.debutMensuel.attendu.ht, '4 : prorata sur les jours de l’année');
      differe(exact.arrondi(108000n * 292n, 365n), CAS.debutAnnuel.attendu.ht, '4 annuel : année au jour');
      differe(exact.arrondi(29100n * 50n, 91n), CAS.finTrimestriel.attendu.ht, '5 : prorata sur les jours du trimestre');
      differe(exact.arrondi(108000n * 266n, 365n), CAS.ligneAjoutee.attendu.ht, '6 : année au jour');
      differe(87000n, CAS.ligneAjoutee.attendu.ht, '6 : remise oubliée au prorata');
      differe(exact.arrondi(100000n * 17n, 365n), CAS.maintenanceMars.attendu.ht, '7 : année au jour');
      differe(100000n - 4570n - 8n * 8333n, CAS.maintenanceDecembreIncomplete.attendu.ht, '7 : régularisation d’une année incomplète');
      differe(exact.arrondi(10000n * 14n, 30n), CAS.Dmensuel2025.attendu.ht, 'D : prorata sur 30 jours');
      differe(exact.arrondi(10000n * 13n, 28n), CAS.Dmensuel2025.attendu.ht, 'D : un jour de moins');
      differe(exact.arrondi(10000n * 15n, 28n), CAS.Dmensuel2024.attendu.ht, 'D 2024 : février de 28 jours');
      differe(exact.arrondi(29100n * 46n, 91n), CAS.Dtrimestriel2024.attendu.ht, 'D 2024 trimestriel : jours du trimestre');
      differe(exact.tva(30000n, '20') + exact.tva(7665n, '10'), CAS.F.attendu.tva, 'F : TVA sur la base');
      differe(5820n + exact.tva(7435n, '10', exact.tronque), CAS.F.attendu.tva, 'F : TVA tronquée');
      differe(exact.tva(36535n, '20'), CAS.F.attendu.tva, 'F : taux unique');
      differe(exact.arrondi(25000n * 47n, 92n), CAS.Iq4_2025.attendu.ht, 'I : jours du trimestre');
      differe(exact.arrondi(100000n * 47n, 365n), CAS.Iq4_2025.attendu.ht, 'I : année au jour');
      differe(exact.partAnnuelle({ prix: '1000,02', debut: '2025-01-01', fin: '2025-01-31' }, exact.tronque), REGULARISES.C.periodes[0][2], 'C tronqué');
      differe(exact.partAnnuelle({ prix: '1000,01', debut: '2025-01-01', fin: '2025-06-30' }, exact.tronque), REGULARISES.J.periodes[0][2], 'J tronqué');
      differe(exact.partAnnuelle({ prix: '0,11', debut: '2025-01-01', fin: '2025-01-31' }, exact.tronque), REGULARISES.Q6N.periodes[0][2], 'Q6-N tronqué');
      // Quantité 1,5 : prix annuel tronqué ou au pair (1 000,00 €), pris sur le prix unitaire (666,67 €) ou sur la quantité (1,50 €).
      const qp = exact.unites('1,5', 3) * exact.unites('666,67', 2);
      differe(exact.tronque(qp, 1000n), REGULARISES.quantite.prixAnnuel, 'prix annuel tronqué');
      differe(exact.auPair(qp, 1000n), REGULARISES.quantite.prixAnnuel, 'prix annuel au pair');
      differe(exact.tronque(qp, 1000n) - 11n * 8333n, REGULARISES.quantite.periodes[1][2], 'décembre sur un prix annuel tronqué');
      differe(66667n, REGULARISES.quantite.prixAnnuel, 'prix annuel = prix unitaire');
      differe(150n, REGULARISES.quantite.prixAnnuel, 'prix annuel = quantité');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Montants : chaque cas créé par l'API, relu en base au centime (critères 1 et 2 ; cas A à J et Q6-N).
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 2 (« Chaque cas du tableau de #790 […] donne le même montant au centime, sans autre calcul que celui de
    // l'échéancier ») et cas limites de l'avis. Pour chaque cas : la période de l'échéancier porte les montants attendus ; l'aperçu
    // rend les mêmes totaux ; la création recopie ligne par ligne `montantHt`, `montantBaseHt` et `remiseHt` dans l'échéance
    // facturée, avec une ligne de facture à la quantité 1 et au prix unitaire égal au montant (choix 3) ; la TVA est calculée par
    // taux sur le net (règle existante) ; la désignation porte toujours la période de la ligne (QK-R1, choix 3 modifié : aussi
    // quand elle égale celle de la facture) ; la date de la prestation est préremplie au dernier jour couvert (choix 16).
    // Écarte : un prix unitaire égal à la base (mutant de la v3) ; un montant repris de `prixPeriode` au lieu de `montantHt` ; un
    // recalcul à la facture (arrondi de quantité × prix différent) ; une période omise de la désignation (mutant de la v4.1) ; une
    // date de prestation au premier jour de la période, à la date de la facture ou à la fin du bloc civil d'une période tronquée.
    for (const [nom, cas] of Object.entries(CAS)) {
      test(`montants du cas « ${nom} » : échéancier, aperçu et brouillon au centime, copies figées par ligne, période dans chaque désignation, date de la prestation au dernier jour couvert`, async () => {
        const contrat = await nouveauContrat(cas);
        const periode = await b.periode(contrat.id, cas.periode);
        assert.deepEqual([periode.fin, periode.dateFacturationPrevue], [cas.attendu.fin, cas.attendu.prevue], `${nom} : période de l’échéancier`);
        assert.deepEqual(periode.lignes.map((x) => [centimes(x.montantHt), centimes(x.montantBaseHt), centimes(x.remiseHt), x.regularisation]),
          cas.attendu.lignes.map((x) => [x.ht, x.base, x.remise, x.regularisation]), `${nom} : lignes de l’échéancier`);
        const apercu = await b.sansEcriture(() => b.apercu(contrat.id, cas.periode), 200, `${nom} : aperçu`);
        verifierApercu(apercu, cas.attendu, nom);
        const facture = await b.ok(b.creer(contrat.id, cas.periode, { totalHtAttendu: apercu.totalHt }), 201);
        await verifierFacture(facture.id, contrat, cas.periode, cas.attendu, nom);
        const journal = await b.journalEnBase(facture.id);
        assert.deepEqual(journal.map((j) => [j.action, j.detail]), [['CREATION_BROUILLON', `Origine CONTRAT_RECURRENT, contrat ${contrat.libelle}, échéance du ${fr(cas.periode)} au ${fr(cas.attendu.fin)}`]], `${nom} : journal de création, sans montant`);
      });
    }

    // § 1.5 du cadrage (« l'égalité `montantHt` = `prixPeriode` pour une période entière ») : la facture d'une période entière
    // reprend le prix de la période affiché par la fiche du contrat (291,00 € au trimestre à 3 %, 570,00 € au semestre à 5 %,
    // 1 080,00 € à l'année à 10 %, 1 000,00 € au prix saisi). Écarte une facture qui reprendrait le prix de base (300,00 €…).
    test('période entière : le montant facturé égale le prix de la période affiché par la fiche du contrat (trimestre, semestre, année, prix saisi)', async () => {
      for (const nom of ['trimestriel', 'semestriel', 'annuel', 'prixSaisi']) {
        const cas = CAS[nom];
        const contrat = await nouveauContrat(cas);
        const fiche = await b.ok(b.appeler('get', `/contrats-recurrents/${contrat.id}`));
        const facture = await b.facturer(contrat.id, cas.periode);
        const [echeance] = await b.echeancesDeFacture(facture.id);
        assert.equal(centimes(echeance.montantHt), centimes(fiche.lignes[0].prixPeriode), `${nom} : montant de l’échéance = prix de la période`);
        assert.equal(centimes(echeance.montantHt), cas.attendu.ht, nom);
      }
    });

    // Critère 1 (transposé en 2025), sous-ligne du § 3.2.5 et ventilation à deux taux (cas F) sur la facture émise : le PDF
    // imprime chaque désignation avec sa période, la sous-ligne « Prix de base … · Remise pour paiement d'avance … · Prix net … »,
    // la période couverte et la date de la prestation ; la TVA par taux. Copies figées à l'émission : option pour les débits « NON »
    // (réglage « Non »), aucune mention de régularisation. Écarte une sous-ligne absente, un pourcentage ou un signe moins imprimés,
    // une remise imprimée sur une ligne non remisée, une mention de régularisation sur une facture qui n'en porte pas.
    test('facture émise du cas F (deux taux, trimestriel à 3 %) : PDF avec la période sur chaque ligne, base, remise et net en montants, période couverte, date de la prestation, TVA par taux ; copies de l’émission', async () => {
      const cas = CAS.F;
      const contrat = await nouveauContrat(cas);
      const facture = await b.facturer(contrat.id, cas.periode);
      await b.emise(facture.id);
      await verifierFacture(facture.id, contrat, cas.periode, cas.attendu, 'F émise', { statut: 'EMISE' });
      const f = await b.facture(facture.id);
      assert.deepEqual([f.optionDebitsEmission, f.mentionRegularisation], ['NON', null], 'copies de l’émission : débits « NON », aucune mention de régularisation');
      const texte = await b.pdf(facture.id);
      // Lot « PDF des factures et des avoirs » : colonnes alignées sur le PDF du devis, désignation repliée à 31 caractères (au lieu
      // de 36) ; « Abo F20 du 01-04-2025 au 30-06-2025 » (35 caractères) se replie donc après « au », la fin de la période passant
      // sous les montants de la ligne (texte aplati). En-tête « PU HT net » : les lignes portent une remise (QN-2, réponse
      // « option 1 » de Nelson du 13-12-2026).
      assert.ok(texte.includes('Désignation Qté PU HT net TVA Total HT'), `PDF du cas F : en-tête « PU HT net » (QN-2) absent de ${texte}`);
      for (const attendu of [
        // Quantité imprimée « 1 période » (FE-2b Q4 A, réponse de Nelson du 13-12-2026 ; lot CR-S1 : la ligne naît avec cette unité).
        'Abo F20 du 01-04-2025 au 1 période 291,00 € 20 % 291,00 € 30-06-2025', 'Abo F10 du 01-04-2025 au 1 période 74,35 € 10 % 74,35 € 30-06-2025',
        TEXTES.baseRemiseNet('300,00 €', '9,00 €', '291,00 €'), TEXTES.baseRemiseNet('76,65 €', '2,30 €', '74,35 €'),
        TEXTES.periodeCouverte('01-04-2025', '30-06-2025'), TEXTES.datePrestation('30-06-2025'),
        'TVA 10 % sur 74,35 € : 7,44 €', 'TVA 20 % sur 291,00 € : 58,20 €', 'Total HT : 365,35 €', 'Total TTC : 430,99 €',
      ]) assert.ok(texte.includes(aplatiFr(attendu)), `PDF du cas F : « ${attendu} » absent de ${texte}`);
      assert.doesNotMatch(texte, /%\s*(?:de remise|remise)|−|-\s*9,00|Régularisation/, 'ni pourcentage de remise, ni signe moins, ni mention de régularisation');
    });

    // Critère 7 et cas C, H, J, Q6-N : la dernière période d'une année entière porte la régularisation, et la facture émise imprime
    // sous sa ligne le texte du paramètre (défaut sans réponse K-1b Q2 c), le jeton remplacé par le prix annuel figé de la ligne
    // (1 000,00 € ; 1 000,02 € ; 1 000,01 € ; 0,11 €). La première période ne porte aucune mention. Écarte : un jeton non remplacé ;
    // un prix annuel pris sur la quantité seule (1,00 €) ou sur la part (83,33 €) ; une mention sur une période non régularisée ; une
    // mention copiée sur la facture qui n'a aucune ligne régularisée.
    for (const [nom, cas] of Object.entries(REGULARISES)) {
      test(`régularisation « ${nom} » : première et dernière période au centime, drapeau de régularisation, prix annuel figé, mention imprimée avec le prix annuel sur la seule facture régularisée`, async () => {
        const contrat = await b.creerContrat({ ...cas.contrat, lignes: [cas.ligne] });
        for (const [debut, fin, ht, regularisation, tva, ttc] of cas.periodes) {
          const facture = await b.facturer(contrat.id, debut);
          await b.emise(facture.id);
          const f = await b.facture(facture.id);
          assert.deepEqual([centimes(f.totalHt), centimes(f.totalTva), centimes(f.totalTtc), f.periodeFin, f.datePrestation], [ht, tva, ttc, fin, fin], `${nom} ${debut} : totaux`);
          const [e] = await b.echeancesDeFacture(facture.id);
          assert.deepEqual([centimes(e.montantHt), e.regularisation, e.periodePrix, e.prixAnnuelHt === null ? null : centimes(e.prixAnnuelHt)],
            [ht, regularisation, 'AN', regularisation ? cas.prixAnnuel : null], `${nom} ${debut} : échéance figée (prix annuel posé si et seulement si régularisée)`);
          assert.equal(f.mentionRegularisation, regularisation ? MENTION_DEFAUT : null, `${nom} ${debut} : mention copiée à l’émission si une ligne est régularisée`);
          const texte = await b.pdf(facture.id);
          const mention = aplatiFr(TEXTES.regularisation(montantFr(cas.prixAnnuel)));
          if (regularisation) assert.ok(texte.includes(mention), `${nom} ${debut} : « ${mention} » absent du PDF : ${texte}`);
          else assert.doesNotMatch(texte, /Régularisation/, `${nom} ${debut} : aucune mention`);
          assert.doesNotMatch(texte, /\{prix annuel\}/, `${nom} ${debut} : jeton remplacé`);
        }
      });
    }

    // Cas H : maintenance à 1 000 € par an, au mois, du 01-01-2025 au 30-06-2026. Décembre 2025, année entière, régularisé à
    // 83,37 € ; juin 2026, année incomplète : 83,33 €, sans régularisation ni mention ; l'échéancier de 2026 totalise 499,98 €
    // (6 × 83,33). Écarte une régularisation de l'année incomplète (juin à 83,35 € pour 500,00 €) et une régularisation sur la fin
    // de la ligne au lieu du 31-12.
    test('cas H : décembre 2025 régularisé (83,37 €, mention) et juin 2026, année incomplète, à 83,33 € sans mention ; 2026 totalise 499,98 €', async () => {
      const contrat = await b.creerContrat({ ...MAINT(1), lignes: [an('Maint H', '1000')] });
      await b.ok(b.cloturerLigne(contrat.id, contrat.lignes[0].id, '30-06-2026'));
      const e = await b.echeancier(contrat.id);
      const de2026 = e.periodes.filter((p) => p.debut.startsWith('2026-'));
      assert.equal(de2026.length, 6);
      assert.equal(de2026.reduce((s, p) => s + centimes(p.totalHt), 0n), 49998n, 'total 2026 : 499,98 €');
      for (const [debut, ht, regularisation, ttc] of [['2025-12-01', 8337n, true, 10004n], ['2026-06-01', 8333n, false, 10000n]]) {
        const facture = await b.facturer(contrat.id, debut);
        await b.emise(facture.id);
        const f = await b.facture(facture.id);
        const [ech] = await b.echeancesDeFacture(facture.id);
        assert.deepEqual([centimes(f.totalHt), centimes(f.totalTtc), ech.regularisation, f.mentionRegularisation], [ht, ttc, regularisation, regularisation ? MENTION_DEFAUT : null], `H ${debut}`);
        const texte = await b.pdf(facture.id);
        if (regularisation) assert.ok(texte.includes(aplatiFr(TEXTES.regularisation('1 000,00 €'))), `H ${debut} : mention`);
        else assert.doesNotMatch(texte, /Régularisation/, `H ${debut} : sans mention`);
      }
    });

    // Cas I, 4e trimestre 2026 : l'année 2026 est entière (ligne du 15-11-2025, ouverte) ; 1 000 − 3 × 250,00 = 250,00 €, égal à la
    // part ordinaire : drapeau faux, aucune mention (lecture retenue de K-1a-4 : la mention ne suit que si le montant diffère). Date
    // prévue le 01-10-2026, au plus tard le jour (cas « à échoir », cadrage § 3.2.9). Écarte une mention posée sur toute période qui
    // finit le 31-12 d'une année entière.
    test('cas I : 4e trimestre 2026 à 250,00 €, égal à la part ordinaire, sans régularisation ni mention', async () => {
      const contrat = await b.creerContrat({ ...MAINT(3, { dateDebut: '15-11-2025' }), lignes: [an('Maint I26', '1000', { dateDebut: '15-11-2025' })] });
      const facture = await b.facturer(contrat.id, '2026-10-01');
      await b.emise(facture.id);
      const f = await b.facture(facture.id);
      const [ech] = await b.echeancesDeFacture(facture.id);
      assert.deepEqual([centimes(f.totalHt), centimes(f.totalTva), centimes(f.totalTtc), ech.regularisation, ech.prixAnnuelHt, f.mentionRegularisation], [25000n, 5000n, 30000n, false, null, null]);
      assert.doesNotMatch(await b.pdf(facture.id), /Régularisation/);
    });

    // Cas 7, maintenance close le 30-06-2025 : six factures de 83,33 € (499,98 € sur l'année), sans régularisation (année
    // incomplète). Écarte une régularisation portée par la dernière période de la ligne (juin à 83,35 €).
    test('cas 7 : maintenance à 1 000 € par an close le 30-06-2025, six factures de 83,33 € (499,98 €), sans régularisation', async () => {
      const contrat = await b.creerContrat({ ...MAINT(1), lignes: [an('Maint 7C', '1000')] });
      await b.ok(b.cloturerLigne(contrat.id, contrat.lignes[0].id, '30-06-2025'));
      for (const mois of ['01', '02', '03', '04', '05', '06']) await b.facturer(contrat.id, `2025-${mois}-01`);
      const echeances = await b.echeancesDuContrat(contrat.id);
      assert.deepEqual(echeances.map((e) => [centimes(e.montantHt), e.regularisation]), Array.from({ length: 6 }, () => [8333n, false]));
      assert.equal(centimes(await b.sommeFigee(contrat.id, 2025)), 49998n);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // V-1 : concordance des montants facturés avec l'échéancier (critère 10 ; cadrage § 3.2.4, point 4, et § 3.2.9, « V-1 »).
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 10, transposé en 2025 : maintenance à 1 000 € HT par an, au mois. Janvier à octobre facturés et émis dans l'ordre ;
    // janvier reçoit un avoir partiel de 10,00 € HT ; mars est annulé par un avoir total ; décembre est facturé avant novembre ;
    // mars est refacturé. Décembre vaut 83,37 €, novembre 83,33 €, mars refacturé 83,33 € ; l'ancienne échéance de mars est
    // « annulée » ; la somme des montants figés non annulés de 2025 vaut 1 000,00 € HT (avant tout avoir partiel : choix 18). Chaque
    // création passe la concordance (aucun 409). Écarte : une régularisation recalculée sur les montants nets des avoirs (décembre
    // à 93,37 € ou 83,37 € − 10,00 €) ; une échéance annulée comptée deux fois (somme 1 083,33 €) ; un refus de facturer dans le
    // désordre ; une échéance annulée qui bloquerait la refacturation.
    test('V-1 : désordre, avoir partiel puis avoir total et refacturation : chaque création passe la concordance, décembre 83,37 €, somme des montants figés non annulés de 2025 = 1 000,00 €', async () => {
      const contrat = await b.creerContrat({ ...MAINT(1), lignes: [an('Maint V1', '1000')] });
      const factures = {};
      for (let m = 1; m <= 10; m += 1) {
        const debut = `2025-${String(m).padStart(2, '0')}-01`;
        factures[debut] = await b.facturer(contrat.id, debut);
        await b.emise(factures[debut].id);
      }
      // Avoir partiel de 10,00 € HT sur janvier : la facture reste émise, son échéance reste facturée.
      await b.ok(b.avoirPartiel(factures['2025-01-01'].id, [{ ordre: 0, designation: 'TEST Geste commercial', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }]), 201);
      // Avoir total de mars : la facture passe « annulée », son échéance « annulee ».
      const annulation = await b.ok(b.avoirTotal(factures['2025-03-01'].id));
      assert.equal(annulation.statut, 'ANNULEE');
      const decembre = await b.facturer(contrat.id, '2025-12-01');
      await b.emise(decembre.id);
      const novembre = await b.facturer(contrat.id, '2025-11-01');
      await b.emise(novembre.id);
      const mars = await b.facturer(contrat.id, '2025-03-01');
      await b.emise(mars.id);
      const [ed] = await b.echeancesDeFacture(decembre.id);
      const [en] = await b.echeancesDeFacture(novembre.id);
      const [em] = await b.echeancesDeFacture(mars.id);
      assert.deepEqual([centimes(ed.montantHt), ed.regularisation, centimes(en.montantHt), en.regularisation, centimes(em.montantHt)], [8337n, true, 8333n, false, 8333n]);
      const anciennes = (await b.echeancesDuContrat(contrat.id)).filter((e) => e.periodeDebut === '2025-03-01');
      assert.deepEqual(anciennes.map((e) => [e.factureId, e.annulee]).sort(([a], [c]) => (a === mars.id ? 1 : c === mars.id ? -1 : 0)), [[factures['2025-03-01'].id, true], [mars.id, false]], 'mars : ancienne échéance annulée, nouvelle facturée');
      assert.equal(centimes(await b.sommeFigee(contrat.id, 2025)), 100000n, 'somme des montants figés non annulés de 2025');
      assert.equal((await b.echeancesDuContrat(contrat.id)).filter((e) => !e.annulee).length, 12);
    });

    // Critère 10, dérive simulée (cadrage § 3.2.9, V-1, point 4) : après la facture de janvier (émise) et le brouillon de février, le
    // déclencheur `ligne_contrat_recurrent_figee` est désactivé le temps d'une transaction (précédent : contrats-recurrents-
    // remises.test.mjs:841) et le prix de la ligne passe de 1 000 € à 1 200 € par an en SQL. La création de mars répond 409
    // (concordance), sans `Facture` ni `EcheanceFacturee` ; l'émission du brouillon de février répond 409, il reste brouillon, et la
    // séquence n'avance pas. Le prix rétabli, février s'émet : le refus ne venait que de la dérive. Écarte : une concordance absente
    // (mars créé à 100,00 €), vérifiée à la création seulement (février émis), ou qui écrirait avant de refuser ; un message qui
    // citerait un numéro de facture.
    test('V-1 : dérive simulée d’un montant facturé (prix de la ligne changé en SQL) : création refusée 409 sans écriture, émission refusée 409 sans numéro consommé ; prix rétabli, l’émission passe', async () => {
      const designation = `TEST Maint dérive ${b.suffixe()}`;
      const contrat = await b.creerContrat({ ...MAINT(1), lignes: [an(designation, '1000')] });
      const janvier = await b.facturer(contrat.id, '2025-01-01');
      await b.emise(janvier.id);
      const fevrier = await b.facturer(contrat.id, '2025-02-01');
      const changerPrix = async (prix) => {
        const connexion = await b.pool.connect();
        try {
          await connexion.query('BEGIN');
          await connexion.query('ALTER TABLE "ContratRecurrentLigne" DISABLE TRIGGER ligne_contrat_recurrent_figee');
          await connexion.query('UPDATE "ContratRecurrentLigne" SET "prixUnitaireHt" = $1 WHERE "id" = $2', [prix, contrat.lignes[0].id]);
          await connexion.query('ALTER TABLE "ContratRecurrentLigne" ENABLE TRIGGER ligne_contrat_recurrent_figee');
          await connexion.query('COMMIT');
        } catch (erreur) {
          await connexion.query('ROLLBACK');
          throw erreur;
        } finally { connexion.release(); }
        const { rows } = await b.sql.query(`SELECT tgenabled FROM pg_trigger WHERE tgname = 'ligne_contrat_recurrent_figee'`);
        assert.deepEqual(rows, [{ tgenabled: 'O' }], 'déclencheur des lignes rétabli');
      };
      await changerPrix('1200.00');
      try {
        const refus = REFUS.concordance(designation, '01-01-2025');
        const sequence = await b.sequence(Number(b.jour.slice(0, 4)));
        // L'aperçu de mars rend 1 200 / 12 = 100,00 € : la création à ce total est refusée par la concordance, et non par le total.
        await b.refuse(() => b.creer(contrat.id, '2025-03-01', { totalHtAttendu: 100 }), 409, refus, 'création de mars après la dérive');
        const emission = await b.refuse(() => b.emettre(fevrier.id), 409, undefined, 'émission de février après la dérive');
        assert.ok(emission.body.error.startsWith(REFUS.concordanceDebut(designation, '01-01-2025')), `émission : ${emission.body.error}`);
        assert.doesNotMatch(emission.body.error, /F\d{4}-/, 'le message ne cite aucun numéro de facture');
        assert.equal((await b.facture(fevrier.id)).statut, 'BROUILLON');
        assert.equal(await b.sequence(Number(b.jour.slice(0, 4))), sequence, 'aucun numéro consommé');
        assert.doesNotMatch(refus, /F\d{4}-/, 'le message ne cite aucun numéro de facture');
      } finally {
        await changerPrix('1000.00');
      }
      await b.emise(fevrier.id);
      assert.equal((await b.facture(fevrier.id)).statut, 'EMISE');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Double facturation (critère 3 ; cadrage § 3.2.3 et § 3.2.4, points 6 et 10).
    // ------------------------------------------------------------------------------------------------------------------

    // Une deuxième demande sur la même échéance répond 409, séquentielle (brouillon puis facture émise) et concurrente (deux
    // requêtes en parallèle : un seul 201, l'autre 409 au même message, que ce soit le refus de l'API ou celui de l'index, P2002).
    // Le message ne donne pas de numéro (la facture peut être hors du périmètre du lecteur). Écarte une clé absente, une course
    // qui créerait deux brouillons, un 500 sur la violation d'index.
    test('double facturation : seconde création 409 sur un brouillon puis sur une facture émise, sans écriture ; deux créations concurrentes, une seule facture', async () => {
      const contrat = await b.creerContrat({ ...ABO(3, '3'), lignes: [ligne('Abo DF', '100')] });
      const brouillon = await b.facturer(contrat.id, '2025-04-01');
      await b.refuse(() => b.creer(contrat.id, '2025-04-01', { totalHtAttendu: 291 }), 409, REFUS.dejaFacturee, 'brouillon existant');
      await b.emise(brouillon.id);
      await b.refuse(() => b.creer(contrat.id, '2025-04-01', { totalHtAttendu: 291 }), 409, REFUS.dejaFacturee, 'facture émise existante');
      const autre = await b.creerContrat({ ...ABO(3, '3'), lignes: [ligne('Abo DFC', '100')] });
      const [r1, r2] = await Promise.all([b.creer(autre.id, '2025-04-01', { totalHtAttendu: 291 }), b.creer(autre.id, '2025-04-01', { totalHtAttendu: 291 }, b.par('AD'))]);
      assert.deepEqual([r1.status, r2.status].sort(), [201, 409], `${r1.status} ${JSON.stringify(r1.body)} / ${r2.status} ${JSON.stringify(r2.body)}`);
      assert.equal([r1, r2].find((r) => r.status === 409).body.error, REFUS.dejaFacturee);
      assert.equal((await b.facturesDuContrat(autre.id)).length, 1);
      assert.equal((await b.echeancesDuContrat(autre.id)).length, 1);
    });

    // Critère 3 : après un avoir total, l'échéance se refacture ; l'avoir porte `contratRecurrentId` sans `echeanceDebut`
    // (§ 3.2.3 : « Les deux routes d'avoir recopient `contratRecurrentId`, et aucun autre champ de K-1b ») ; depuis FE-2c-1
    // (cadrage FE-2c, § 2.6, AVO-2), il recopie aussi la période et la date de la prestation de sa facture (avril : du 01-04 au
    // 30-04-2025, date au 30-04 ; mai : du 01-05 au 31-05-2025) ; après un avoir partiel, même couvrant toute la facture (« réglée » par ses avoirs, #524), l'échéance reste
    // facturée. Écarte un index sans filtre sur le type (l'avoir heurterait la facture refaite), une échéance libérée par un avoir
    // partiel, un avoir qui recopierait l'échéance.
    test('avoir total : l’échéance se refacture, l’avoir porte le contrat et la période de sa facture, sans échéance ; avoir partiel, même total : l’échéance reste facturée (409)', async () => {
      const contrat = await b.creerContrat({ ...ABO(1), lignes: [ligne('Abo AV', '100')] });
      const avril = await b.facturer(contrat.id, '2025-04-01');
      await b.emise(avril.id);
      const { avoir } = await b.ok(b.avoirTotal(avril.id));
      const a = await b.facture(avoir.id);
      assert.deepEqual([a.type, a.origine, a.contratRecurrentId, a.echeanceDebut, a.periodeDebut, a.periodeFin, a.datePrestation], ['AVOIR', 'CONTRAT_RECURRENT', contrat.id, null, '2025-04-01', '2025-04-30', '2025-04-30'], 'avoir total');
      assert.deepEqual((await b.echeancesDeFacture(avril.id)).map((e) => e.annulee), [true], 'échéance libérée');
      const refaite = await b.facturer(contrat.id, '2025-04-01');
      await b.emise(refaite.id);
      const mai = await b.facturer(contrat.id, '2025-05-01');
      await b.emise(mai.id);
      // Avoir partiel couvrant toute la facture de mai (100,00 € HT) : elle devient « réglée », son échéance reste facturée.
      const partiel = await b.ok(b.avoirPartiel(mai.id, [{ ordre: 0, designation: 'TEST Reprise de mai', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }]), 201);
      const p = await b.facture(partiel.id);
      assert.deepEqual([p.type, p.contratRecurrentId, p.echeanceDebut, p.periodeDebut, p.periodeFin, p.datePrestation], ['AVOIR', contrat.id, null, '2025-05-01', '2025-05-31', '2025-05-31'], 'avoir partiel');
      assert.equal((await b.facture(mai.id)).statut, 'REGLEE');
      assert.deepEqual((await b.echeancesDeFacture(mai.id)).map((e) => e.annulee), [false]);
      await b.refuse(() => b.creer(contrat.id, '2025-05-01', { totalHtAttendu: 100 }), 409, REFUS.dejaFacturee, 'mai couvert par un avoir partiel');
    });

    // § 3.2.3, inversé par le lot CR-S3 (K-1b Q3, réponse A de Nelson du 13-12-2026, « Q3: A » ; règle « une ligne et une période,
    // une seule facture ») : l'index d'une seule facture non annulée par période (`Facture_echeance_contrat_recurrent_unique`)
    // est retiré par la migration 20261215210000 ; la clé du registre reste. Insertions SQL directes dans des transactions
    // annulées : une seconde facture de la même période du contrat passe désormais les index (elle n'échoue, sans ligne, qu'à la
    // vérification différée de la facture d'échéance, au message de cette vérification) ; une seconde échéance facturée pour la
    // même ligne et la même période est refusée en 23505 par l'index partiel d'`EcheanceFacturee`. Témoin : la même insertion pour
    // une autre période passe l'index du registre. Écarte un index de `Facture` resté en place (une facture complémentaire serait
    // refusée), un registre sans index, sans `WHERE NOT annulee`, ou une vérification différée qui admettrait une facture
    // d'échéance sans ligne.
    test('clés uniques en base (CR-S3) : seconde facture d’une période admise par les index, refusée sans ligne par la vérification différée ; seconde échéance d’une ligne pour une période refusée par l’index du registre (SQL direct)', async () => {
      const contrat = await b.creerContrat({ ...ABO(1), lignes: [ligne('Abo SQL', '100')] });
      const avril = await b.facturer(contrat.id, '2025-04-01');
      const [ech] = await b.echeancesDeFacture(avril.id);
      const nouvelleFacture = (id, echeanceDebut) => [`INSERT INTO "Facture" ("id", "clientId", "clientRaisonSociale", "statut", "type", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc",
        "origine", "contratRecurrentId", "echeanceDebut", "periodeDebut", "periodeFin", "datePrestation", "creeParType", "createdById", "updatedAt")
        VALUES ($1, $2, 'TEST SQL', 'BROUILLON', 'FACTURE', $3::date, $3::date, 100, 20, 120, 'CONTRAT_RECURRENT', $4, $5::date, $5::date, ($5::date + interval '1 month' - interval '1 day')::date,
        ($5::date + interval '1 month' - interval '1 day')::date, 'SUPERADMIN', $6, now())`, [id, b.client.id, b.jour, contrat.id, echeanceDebut, b.secours.id]];
      const { rows: index } = await b.sql.query(`SELECT indexname, indexdef FROM pg_indexes WHERE indexname IN ('Facture_echeance_contrat_recurrent_unique', 'EcheanceFacturee_ligne_periode_unique')`);
      assert.deepEqual(index.map((i) => i.indexname), ['EcheanceFacturee_ligne_periode_unique'], 'seul l’index du registre reste');
      assert.match(index[0].indexdef, /WHERE \(NOT annulee\)/);
      assert.equal(await b.essaiSql([nouvelleFacture(randomUUID(), '2025-04-01')], { immediat: false }), null, 'seconde facture de la période : admise par les index');
      const sansLigne = await b.essaiSql([nouvelleFacture(randomUUID(), '2025-04-01')], { immediat: true });
      assert.ok(sansLigne, 'seconde facture sans ligne : refusée à la validation');
      assert.notEqual(sansLigne.code, '23505', `refusée par la vérification différée, et non par un index : ${JSON.stringify(sansLigne)}`);
      const idF = randomUUID(); const idL = randomUUID();
      const echeanceEnDouble = await b.essaiSql([
        nouvelleFacture(idF, '2025-05-01'),
        [`INSERT INTO "FactureLigne" ("id", "factureId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt", "tauxTva", "totalHt", "totalTtc") VALUES ($1, $2, 0, 'TEST SQL', 'PRESTATION', 1, 100, 20, 100, 120)`, [idL, idF]],
        [`INSERT INTO "EcheanceFacturee" ("id", "contratRecurrentId", "contratRecurrentLigneId", "factureId", "factureLigneId", "periodeDebut", "periodeFin", "dateFacturationPrevue", "debut", "fin",
          "montantBaseHt", "remiseHt", "montantHt", "regularisation", "quantite", "unite", "prixUnitaireHt", "periodePrix", "prixAnnuelHt", "annulee", "createdById")
          SELECT $1, "contratRecurrentId", "contratRecurrentLigneId", $2, $3, "periodeDebut", "periodeFin", "dateFacturationPrevue", "debut", "fin", "montantBaseHt", "remiseHt", "montantHt",
          "regularisation", "quantite", "unite", "prixUnitaireHt", "periodePrix", "prixAnnuelHt", false, "createdById" FROM "EcheanceFacturee" WHERE "id" = $4`, [randomUUID(), idF, idL, ech.id]],
      ], { immediat: false });
      assert.equal(echeanceEnDouble?.code, '23505', `échéance en double : ${JSON.stringify(echeanceEnDouble)}`);
      assert.match(echeanceEnDouble.constraint ?? echeanceEnDouble.message, /EcheanceFacturee_ligne_periode_unique/);
      // Témoin : la même échéance déplacée sur juin (période non facturée) passe l'index du registre.
      const temoinF = randomUUID(); const temoinL = randomUUID();
      const autrePeriode = await b.essaiSql([
        nouvelleFacture(temoinF, '2025-06-01'),
        [`INSERT INTO "FactureLigne" ("id", "factureId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt", "tauxTva", "totalHt", "totalTtc") VALUES ($1, $2, 0, 'TEST SQL', 'PRESTATION', 1, 100, 20, 100, 120)`, [temoinL, temoinF]],
        [`INSERT INTO "EcheanceFacturee" ("id", "contratRecurrentId", "contratRecurrentLigneId", "factureId", "factureLigneId", "periodeDebut", "periodeFin", "dateFacturationPrevue", "debut", "fin",
          "montantBaseHt", "remiseHt", "montantHt", "regularisation", "quantite", "unite", "prixUnitaireHt", "periodePrix", "prixAnnuelHt", "annulee", "createdById")
          SELECT $1, "contratRecurrentId", "contratRecurrentLigneId", $2, $3, '2025-06-01', '2025-06-30', '2025-06-01', '2025-06-01', '2025-06-30', "montantBaseHt", "remiseHt", "montantHt",
          "regularisation", "quantite", "unite", "prixUnitaireHt", "periodePrix", "prixAnnuelHt", false, "createdById" FROM "EcheanceFacturee" WHERE "id" = $4`, [randomUUID(), temoinF, temoinL, ech.id]],
      ], { immediat: false });
      assert.equal(autrePeriode, null, `autre période : ${JSON.stringify(autrePeriode)}`);
    });

    // Q6-N et K-1b Q6 f, option A (critère 13) : une facture d'échéance émise à 0,00 € compte comme échéance facturée : elle ne
    // s'annule pas (refus existant d'une facture à 0,00 €), une seconde facture de la période est refusée, et le contrat ne
    // s'annule plus. Écarte un prédicat qui exclurait la facture émise à 0,00 € (comme `FACTURE_VIVANTE`).
    test('Q6-N : la facture de décembre à 0,00 € compte (Q6 f A) : ni annulation de la facture, ni seconde facture, ni annulation du contrat', async () => {
      const contrat = await b.creerContrat({ ...MAINT(1), lignes: [an('Maint Q6N', '0,11')] });
      const decembre = await b.facturer(contrat.id, '2025-12-01');
      await b.emise(decembre.id);
      assert.deepEqual([centimes((await b.facture(decembre.id)).totalTtc)], [0n]);
      await b.refuse(() => b.avoirTotal(decembre.id), 409, REFUS.annulationZero, 'annulation de la facture à 0,00 €');
      await b.refuse(() => b.creer(contrat.id, '2025-12-01', { totalHtAttendu: 0 }), 409, REFUS.dejaFacturee, 'seconde facture de décembre');
      await b.refuse(() => b.changerStatut(contrat.id, 'ANNULE'), 409, REFUS.annulationContrat, 'annulation du contrat');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Refus de la création (cadrage § 3.2.4, points 1 à 8 ; v3 § 3.2.9, « Refus du § 3.2.4, un par un »).
    // ------------------------------------------------------------------------------------------------------------------

    // Point 1 : dates JJ-MM-AAAA valides, échéance de paiement au plus tôt à la date de la facture, date de la facture jamais future
    // dans le fuseau de la société ; 400 sans écriture. Écarte une date ISO admise, une date future admise (refus seulement à
    // l'émission), une échéance antérieure admise.
    test('création : dates invalides, future ou échéance de paiement antérieure refusées en 400, sans écriture', async () => {
      const contrat = await b.creerContrat({ ...ABO(1), lignes: [ligne('Abo R1', '100')] });
      const demain = fr(lendemain(b.jour));
      for (const [corps, message, quoi] of [
        [{ dateEmission: '15/04/2025' }, REFUS.dates, 'date à barres obliques'],
        [{ dateEmission: '31-04-2025' }, REFUS.dates, 'jour inexistant'],
        [{ dateEcheance: 'demain' }, REFUS.dates, 'échéance illisible'],
        [{ dateEmission: demain, dateEcheance: demain }, REFUS.dateFuture, 'date de la facture future'],
        [{ dateEmission: fr(b.jour), dateEcheance: '01-04-2025' }, REFUS.echeanceAvantEmission, 'échéance de paiement avant la date de la facture'],
      ]) await b.refuse(() => b.creer(contrat.id, '2025-04-01', { totalHtAttendu: 100, ...corps }), 400, message, quoi);
    });

    // Points 2 et 3 : contrat inexistant (404), contrat annulé (409, aussi à l'aperçu), client désactivé (404 « Client
    // introuvable. »), période absente de l'échéancier (404), échéancier hors limites (422, choix 19, comme la route de l'échéancier).
    // Contrat terminé : admis (K-1b Q6 d). Écarte une facture d'un contrat annulé, un contrat terminé refusé, un 500 sur un
    // échéancier démesuré, une période inventée (début qui n'est pas celui d'une période).
    test('création : contrat inexistant 404, annulé 409, client désactivé 404, période absente 404, échéancier hors limites 422, sans écriture ; contrat terminé admis', async () => {
      await b.refuse(() => b.creer(randomUUID(), '2025-04-01', { totalHtAttendu: 100 }), 404, REFUS.contratIntrouvable, 'contrat inexistant');
      const annule = await b.creerContrat({ ...ABO(1), lignes: [ligne('Abo ANN', '100')] });
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      await b.refuse(() => b.creer(annule.id, '2025-04-01', { totalHtAttendu: 100 }), 409, REFUS.contratAnnule, 'contrat annulé');
      await b.refuse(() => b.apercu(annule.id, '2025-04-01'), 409, REFUS.contratAnnule, 'aperçu d’un contrat annulé');
      const clientInactif = await b.nouveauClient('inactif');
      const contratInactif = await b.creerContrat({ client: clientInactif, ...ABO(1), lignes: [ligne('Abo CI', '100')] });
      await b.ok(b.appeler('delete', `/clients/${clientInactif.id}`));
      await b.refuse(() => b.creer(contratInactif.id, '2025-04-01', { totalHtAttendu: 100 }), 404, REFUS.clientIntrouvable, 'client désactivé');
      const contrat = await b.creerContrat({ ...ABO(1), lignes: [ligne('Abo PA', '100')] });
      for (const debut of ['2025-04-15', '2024-12-01', '2035-01-01']) {
        await b.refuse(() => b.creer(contrat.id, debut, { totalHtAttendu: 100 }), 404, REFUS.echeanceIntrouvable, `période absente ${debut}`);
      }
      const demesure = await b.creerContrat({ ...ABO(1), lignes: [ligne('Abo HL', '100')] });
      await b.ok(b.cloturerLigne(demesure.id, demesure.lignes[0].id, '31-12-9999'));
      await b.refuse(() => b.apercu(demesure.id, '2025-04-01'), 422, REFUS.tropLong, 'aperçu, échéancier hors limites');
      await b.refuse(() => b.creer(demesure.id, '2025-04-01', { totalHtAttendu: 100 }), 422, REFUS.tropLong, 'création, échéancier hors limites');
      // Contrat terminé (ligne close au 31-12-2025, dernier jour facturé passé) : sa facture est admise.
      const termine = await b.creerContrat({ ...ABO(1), lignes: [ligne('Abo TER', '100')] });
      await b.ok(b.cloturerLigne(termine.id, termine.lignes[0].id, '31-12-2025'));
      await b.ok(b.changerStatut(termine.id, 'TERMINE'));
      const facture = await b.facturer(termine.id, '2025-12-01');
      assert.equal(centimes((await b.facture(facture.id)).totalHt), 10000n);
    });

    // Point 5 (lecture retenue de NK-04) : une facture datée avant la date de facturation prévue est refusée (400) ; datée du jour
    // même, admise (écarte « > » au lieu de « >= », mutant de la v3). À terme échu, la date prévue est la fin de la période.
    test('création : date de la facture avant la date prévue 400, sans écriture ; le jour même admis (à échoir : début de période ; à terme échu : fin de période)', async () => {
      const echoir = await b.creerContrat({ ...ABO(1), lignes: [ligne('Abo DP', '100')] });
      await b.refuse(() => b.creer(echoir.id, '2025-04-01', { totalHtAttendu: 100, dateEmission: '31-03-2025', dateEcheance: '31-03-2025' }), 400, REFUS.avantDatePrevue('01-04-2025'), 'à échoir, la veille');
      const admis = await b.ok(b.creer(echoir.id, '2025-04-01', { totalHtAttendu: 100, dateEmission: '01-04-2025', dateEcheance: '01-04-2025' }), 201);
      assert.equal((await b.facture(admis.id)).dateEmission, '2025-04-01');
      const echu = await b.creerContrat({ ...ABO(3, null, { terme: 'ECHU' }), lignes: [ligne('Abo DPE', '100')] });
      await b.refuse(() => b.creer(echu.id, '2025-04-01', { totalHtAttendu: 300, dateEmission: '29-06-2025', dateEcheance: '30-06-2025' }), 400, REFUS.avantDatePrevue('30-06-2025'), 'à terme échu, la veille de la fin');
      await b.ok(b.creer(echu.id, '2025-04-01', { totalHtAttendu: 300, dateEmission: '30-06-2025', dateEcheance: '30-06-2025' }), 201);
    });

    // Point 7 : le total HT calculé diffère de `totalHtAttendu` (aperçu périmé) → 409, sans écriture ; aucune tolérance (écarte un
    // centime d'écart admis, mutant de la v3) ; un total absent est refusé.
    test('création : total HT attendu différent du total calculé (d’un centime) ou absent refusé, sans écriture', async () => {
      const contrat = await b.creerContrat({ ...ABO(3, '3'), lignes: [ligne('Abo TA', '49,50')] });
      await b.refuse(() => b.creer(contrat.id, '2025-04-01', { totalHtAttendu: 144.04 }), 409, REFUS.totalChange('144,05 €', '144,04 €'), 'un centime de moins');
      await b.refuse(() => b.creer(contrat.id, '2025-04-01', { totalHtAttendu: 144.06 }), 409, REFUS.totalChange('144,05 €', '144,06 €'), 'un centime de plus');
      const absent = await b.refuse(() => b.creer(contrat.id, '2025-04-01', {}), 400, undefined, 'total attendu absent');
      assert.ok(absent.body.error, 'un message dit le refus');
    });

    // L'origine `CONTRAT_RECURRENT` reste refusée par `POST /api/factures` (liste de la l. 238, 400) : une facture d'échéance ne se
    // crée que par la route de K-1b. Écarte une origine ajoutée à la liste de la saisie libre.
    test('POST /api/factures avec l’origine CONTRAT_RECURRENT : 400, sans écriture', async () => {
      const contrat = await b.creerContrat({ ...ABO(1), lignes: [ligne('Abo OR', '100')] });
      await b.refuse(() => b.appeler('post', '/factures', {
        clientId: b.client.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'CONTRAT_RECURRENT', contratRecurrentId: contrat.id,
        lignes: [{ designation: 'TEST Échéance saisie à la main', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }],
      }), 400, REFUS.origine, 'origine CONTRAT_RECURRENT');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Droits (critères 8 et 9 ; cadrage § 3.2.4, « Droits », choix par défaut 1 et 2).
    // ------------------------------------------------------------------------------------------------------------------

    // Administration (super administrateur, administrateur, administrateur aussi commercial, directeur) et assistante technique :
    // aperçu 200 (même réponse pour tous, rien d'écrit) et création 201. Les sept autres types : 403 au message de la garde, que
    // le contrat existe ou non, sans écriture. Écarte une garde `requireAdmin` (assistante technique refusée), une route ouverte au
    // commercial ou au technicien, un 404 servi avant la garde, un aperçu qui dépendrait du compte.
    test('droits : aperçu 200 et création 201 pour l’administration (directeur compris) et l’assistante technique ; 403 pour les sept autres types, contrat existant ou non, sans écriture', async () => {
      const contrat = await b.creerContrat({ ...ABO(1), lignes: [ligne('Abo DR', '100')] });
      const reponses = [];
      for (const code of [...ADMINISTRATION, ...ASSISTANTES]) reponses.push([code, await b.sansEcriture(() => b.apercu(contrat.id, '2025-04-01', b.par(code)), 200, `${code} : aperçu`)]);
      for (const [code, corps] of reponses) assert.deepEqual(corps, reponses[0][1], `${code} : même aperçu que le super administrateur`);
      const inconnu = randomUUID();
      for (const code of AUTRES_TYPES) {
        for (const id of [contrat.id, inconnu]) {
          await b.refuse(() => b.apercu(id, '2025-04-01', b.par(code)), 403, REFUS.garde, `${code} : aperçu`);
          await b.refuse(() => b.creer(id, '2025-04-01', { totalHtAttendu: 100 }, b.par(code)), 403, REFUS.garde, `${code} : création`);
        }
      }
      const mois = ['2025-04-01', '2025-05-01', '2025-06-01', '2025-07-01', '2025-08-01', '2025-09-01'];
      for (const [i, code] of [...ADMINISTRATION, ...ASSISTANTES].entries()) {
        const facture = await b.facturer(contrat.id, mois[i], { auth: b.par(code) });
        const f = await b.facture(facture.id);
        assert.equal(f.creeParType, code === 'SA' ? 'SUPERADMIN' : (code.startsWith('AT') ? 'ASSISTANTE_TECHNIQUE' : (code === 'DIR' ? 'DIRECTEUR' : 'ADMIN')), `${code} : type du créateur figé`);
        const [e] = await b.echeancesDeFacture(facture.id);
        assert.equal(e.createdById, code === 'SA' ? b.secours.id : b.comptes[code].id, `${code} : auteur de l’échéance facturée`);
      }
    });

    // Session seulement : sans session, avec un jeton invalide ou une clé d'intégration aux 13 scopes, 401 sur l'aperçu et la
    // création ; aucune route sous /api/v1 (404). Écarte une clé admise, une porte /api/v1.
    test('droits : sans session, jeton invalide ou clé d’intégration aux 13 scopes : 401, sans écriture ; aucune route /api/v1', async () => {
      const contrat = await b.creerContrat({ ...ABO(1), lignes: [ligne('Abo CLE', '100')] });
      const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
      assert.equal(scopes.length, 13);
      const cle = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-1b-1 ${b.suffixe()}`, scopes }), 201);
      const jetonFaux = b.entete(b.jwt.sign({ id: b.comptes.AD.id }, 'autre-secret'));
      for (const [auth, statut, message, quoi] of [[null, 401, REFUS.authentification, 'sans session'], [jetonFaux, 401, REFUS.session, 'jeton d’un autre secret'], [b.entete(cle.apiKey), 401, REFUS.session, 'clé d’intégration']]) {
        await b.refuse(() => b.apercu(contrat.id, '2025-04-01', auth), statut, message, `aperçu ${quoi}`);
        await b.refuse(() => b.creer(contrat.id, '2025-04-01', { totalHtAttendu: 100 }, auth), statut, message, `création ${quoi}`);
      }
      const v1Apercu = await b.request(b.app).get(`/api/v1${ROUTES_V1.apercu(contrat.id)}`).set(b.entete(cle.apiKey));
      const v1Creation = await b.request(b.app).post(`/api/v1${ROUTES_V1.creation(contrat.id)}`).set(b.entete(cle.apiKey)).send({ totalHtAttendu: 100 });
      assert.deepEqual([v1Apercu.status, v1Creation.status], [404, 404], 'aucune route /api/v1');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Audit des montants de #821 (auditeur-montants, passage sur a30cbcc) : tests ajoutés à la PR.
    // ------------------------------------------------------------------------------------------------------------------

    // TTC de chaque ligne de facture et lignes de l'aperçu. Le TTC d'une ligne suit la règle existante de POST /api/factures
    // (`centimesTtcLigne` : arrondi(net × (1 + taux)), demi au-dessus), calculé sur le net de l'échéance, jamais sur sa base
    // avant remise ; l'aperçu, que l'écran de K-1b-3 affichera avant la création, rend ligne par ligne la base, la remise, le net,
    // le TTC, la sous-ligne, le prix annuel et la mention résolue, égaux à ce que la création fige puis que le PDF imprime.
    // Cas F (trimestriel à 3 %) : 291,00 € à 20 % → 349,20 € TTC (sur la base de 300,00 € : 360,00 €) ; 74,35 € à 10 % → 81,785
    // → 81,79 € (sur la base de 76,65 € : 84,32 € ; tronqué : 81,78 €). Maintenance à 1 000 € par an, décembre 2025 : 83,37 €,
    // prix annuel 1 000,00 €, mention résolue. Écarte : un TTC de ligne pris sur la base, tronqué ou oublié ; un aperçu dont la
    // base, la remise, la sous-ligne, le prix annuel ou la mention s'écarteraient de la facture créée (mention non résolue).
    test('audit des montants : TTC de chaque ligne sur le net (en base et dans l’aperçu) ; aperçu ligne par ligne égal aux copies figées (base, remise, net, sous-ligne, prix annuel, mention résolue)', async () => {
      const cas = CAS.F;
      const contrat = await nouveauContrat(cas);
      const ttc = cas.attendu.lignes.map((x) => x.ht + exact.tva(x.ht, x.taux));
      assert.deepEqual(ttc, [34920n, 8179n], 'témoin : TTC de chaque ligne sur le net');
      assert.notDeepEqual(cas.attendu.lignes.map((x) => x.base + exact.tva(x.base, x.taux)), ttc, 'lecture écartée : TTC sur la base');
      assert.notDeepEqual(cas.attendu.lignes.map((x) => x.ht + exact.tva(x.ht, x.taux, exact.tronque)), ttc, 'lecture écartée : TVA de ligne tronquée');
      const apercu = await b.sansEcriture(() => b.apercu(contrat.id, cas.periode), 200, 'aperçu du cas F');
      assert.deepEqual(
        apercu.lignes.map((x) => [x.designation, centimes(x.montantBaseHt), centimes(x.remiseHt), centimes(x.montantHt), centimes(x.totalTtc), x.regularisation, x.prixAnnuelHt, x.mentionRegularisation]),
        cas.attendu.lignes.map((x, i) => [`${x.designation} du ${fr(x.debut)} au ${fr(x.fin)}`, x.base, x.remise, x.ht, ttc[i], false, null, null]),
        'aperçu : lignes du cas F',
      );
      assert.deepEqual(apercu.lignes.map((x) => aplatir(x.sousLigne)), [TEXTES.baseRemiseNet('300,00 €', '9,00 €', '291,00 €'), TEXTES.baseRemiseNet('76,65 €', '2,30 €', '74,35 €')].map(aplatir), 'aperçu : sous-lignes du cas F');
      const facture = await b.ok(b.creer(contrat.id, cas.periode, { totalHtAttendu: apercu.totalHt }), 201);
      assert.deepEqual((await b.lignesFacture(facture.id)).map((x) => centimes(x.totalTtc)), ttc, 'base : TTC de chaque ligne de la facture');
      const maint = await b.creerContrat({ ...MAINT(1), lignes: [an('Maint AUD', '1000')] });
      const decembre = await b.sansEcriture(() => b.apercu(maint.id, '2025-12-01'), 200, 'aperçu de décembre');
      assert.deepEqual(
        decembre.lignes.map((x) => [centimes(x.montantHt), centimes(x.totalTtc), x.regularisation, centimes(x.prixAnnuelHt), aplatir(x.mentionRegularisation), x.sousLigne]),
        [[8337n, 10004n, true, 100000n, aplatir(TEXTES.regularisation('1 000,00 €')), null]],
        'aperçu de décembre : régularisation, prix annuel et mention résolue',
      );
      const janvier = await b.ok(b.apercu(maint.id, '2025-01-01'));
      assert.deepEqual(janvier.lignes.map((x) => [centimes(x.montantHt), x.regularisation, x.prixAnnuelHt, x.mentionRegularisation]), [[8333n, false, null, null]], 'aperçu de janvier : ni prix annuel ni mention');
    });

    // TVA d'une facture d'échéance à plusieurs lignes au même taux : la règle existante (C-07, « La TVA se calcule à la facture,
    // par la règle existante », cadrage § 0) l'arrondit une fois par taux, sur la base HT cumulée du taux, et non ligne par ligne.
    // Deux lignes à 1,03 € par mois à 20 %, avril 2025 : HT 2,06 € ; TVA arrondi(0,412) = 0,41 € ; TTC 2,47 €. Ligne par ligne
    // (TVA de chaque ligne arrondie, ou somme des TTC de ligne) : 0,21 + 0,21 = 0,42 €, TTC 2,48 €. Aucun cas du tableau n'a deux
    // lignes au même taux : sans ce cas, les deux lectures donnent les mêmes montants.
    test('audit des montants : TVA arrondie par taux sur la base cumulée (deux lignes au même taux), et non ligne par ligne, dans l’aperçu, en base et sur le PDF', async () => {
      const ht = 103n + 103n;
      const parTaux = exact.tva(ht, '20');
      const parLigne = exact.tva(103n, '20') + exact.tva(103n, '20');
      assert.deepEqual([parTaux, parLigne], [41n, 42n], 'témoin : les deux lectures donnent deux montants');
      const contrat = await b.creerContrat({ ...ABO(1), lignes: [ligne('TEST TVA 1', '1,03'), ligne('TEST TVA 2', '1,03')] });
      const apercu = await b.ok(b.apercu(contrat.id, '2025-04-01'));
      assert.deepEqual([centimes(apercu.totalHt), centimes(apercu.totalTva), centimes(apercu.totalTtc)], [ht, parTaux, ht + parTaux], 'aperçu : totaux');
      const facture = await b.ok(b.creer(contrat.id, '2025-04-01', { totalHtAttendu: apercu.totalHt }), 201);
      const f = await b.facture(facture.id);
      assert.deepEqual([centimes(f.totalHt), centimes(f.totalTva), centimes(f.totalTtc)], [ht, parTaux, ht + parTaux], 'base : totaux');
      assert.deepEqual((await b.ventilation(facture.id)).map((v) => [String(Number(v.tauxTva)), centimes(v.totalHt), centimes(v.totalTva), centimes(v.totalTtc)]), [['20', ht, parTaux, ht + parTaux]], 'base : ventilation');
      await b.emise(facture.id);
      const texte = await b.pdf(facture.id);
      for (const attendu of ['TVA 20 % sur 2,06 € : 0,41 €', 'Total TTC : 2,47 €']) assert.ok(texte.includes(aplatir(attendu)), `PDF : « ${attendu} » absent de ${texte}`);
    });

    // Date de la prestation préremplie (QK-R1 ; lecture retenue de K-1b Q4 A, choix 16 : le dernier jour couvert par les lignes
    // de la facture) sur une période qui n'est pas tronquée : la ligne A finit le 20-05-2025, la ligne B commence le
    // 01-07-2025 ; le 2e trimestre va du 01-04 au 30-06 (l'horizon est plus loin), et seule A le couvre, jusqu'au 20-05. La date
    // préremplie est le 20-05-2025, et non le 30-06-2025, fin de la période (lettre de l'option A posée le 05-12-2026). Les
    // tests existants ne départagent pas ces deux lectures : leurs périodes finissent au dernier jour couvert.
    test('audit : date de la prestation au dernier jour couvert par les lignes, et non à la fin d’une période non tronquée ; période et date imprimées depuis la pièce', async () => {
      const contrat = await b.creerContrat({ ...ABO(3, '3'), lignes: [ligne('TEST DP A', '100'), ligne('TEST DP B', '100', { dateDebut: '01-07-2025' })] });
      await b.ok(b.cloturerLigne(contrat.id, contrat.lignes[0].id, '20-05-2025'));
      const periode = await b.periode(contrat.id, '2025-04-01');
      assert.deepEqual([periode.fin, periode.lignes.map((x) => [x.debut, x.fin])], ['2025-06-30', [['2025-04-01', '2025-05-20']]], 'période non tronquée, une seule ligne');
      const apercu = await b.ok(b.apercu(contrat.id, '2025-04-01'));
      assert.deepEqual([apercu.mentions.periodeFin, apercu.mentions.datePrestation], ['2025-06-30', '2025-05-20'], 'aperçu');
      const facture = await b.facturer(contrat.id, '2025-04-01');
      const f = await b.facture(facture.id);
      assert.deepEqual([f.periodeFin, f.datePrestation], ['2025-06-30', '2025-05-20'], 'brouillon');
      // Document : la date de la prestation imprimée est celle de la pièce (20-05-2025), et la période couverte celle du brouillon,
      // ici raccourcie au 31-05-2025 avant l'émission (mention modifiable, § 3.2.8), et non celle de l'échéance (30-06-2025).
      await b.ok(b.modifierBrouillon(facture.id, { periodeFin: '31-05-2025' }));
      await b.emise(facture.id);
      const texte = await b.pdf(facture.id);
      for (const attendu of ['Période couverte : du 01-04-2025 au 31-05-2025', 'Date de la prestation : 20-05-2025']) {
        assert.ok(texte.includes(aplatir(attendu)), `PDF : « ${attendu} » absent de ${texte}`);
      }
    });

    // PDF de l'avoir total d'une facture d'échéance régularisée (non éprouvé jusqu'ici) : le document de l'avoir se produit,
    // recopie les lignes (désignation avec la période) et les totaux de la facture, sans sous-ligne ni mention de régularisation
    // (l'avoir ne porte pas d'échéance, § 3.2.3) ; depuis FE-2c-1 (cadrage FE-2c, § 2.6, AVO-2 ; Q12 A), il recopie et imprime la
    // période couverte et la date de la prestation de sa facture (du 01-12-2025 au 31-12-2025, date au 31-12-2025) ; la facture annulée garde son document, mention comprise. Depuis FE-2a-2, l'avoir recopie l'option pour
    // les débits de sa facture d'origine, ici `NON` (réglage « Non » ; depuis K-1b Q5 C, lot CR-S1, « Oui » s'émet aussi, copié
    // `OUI`, et contrats-recurrents-suites-crs1.test.mjs prouve sa recopie sur l'avoir). Lot CR-S1 (FE-2b Q4 A) : la ligne de
    // l'avoir recopie l'unité « période » de sa facture et l'imprime après la quantité (« 1 période ») :
    // cadrage FE-2a-2 v3 du 12-12-2026, § 3.5 et critère 7 (question Q2, option A), et instruction nominative au
    // `redacteur-tests` (ce test verrouillait l'option nulle, l. 927). Écarte : un avoir sans option (avant FE-2a-2) ; l'option
    // du jour plutôt que celle de l'origine (Q2 B, réglage inchangé ici : copies-identite-emission.test.mjs les départage).
    test('audit : PDF de l’avoir total d’une facture d’échéance régularisée, aux totaux de la facture, avec la période et la date de la prestation de la facture (FE-2c-1), sans sous-ligne ni régularisation, option pour les débits de l’origine recopiée (FE-2a-2)', async () => {
      const contrat = await b.creerContrat({ ...MAINT(1), lignes: [an('Mnt AV', '1000')] });
      const decembre = await b.facturer(contrat.id, '2025-12-01');
      await b.emise(decembre.id);
      const { avoir } = await b.ok(b.avoirTotal(decembre.id));
      const a = await b.facture(avoir.id);
      assert.equal((await b.facture(decembre.id)).optionDebitsEmission, 'NON', 'facture d’échéance d’origine : option « Non » copiée');
      assert.deepEqual([a.type, centimes(a.totalHt), centimes(a.totalTva), centimes(a.totalTtc), a.mentionRegularisation, a.optionDebitsEmission], ['AVOIR', 8337n, 1667n, 10004n, null, 'NON'], 'avoir en base : totaux de la facture, sans mention de régularisation, option pour les débits de l’origine recopiée (FE-2a-2)');
      const texte = await b.pdf(avoir.id);
      // Désignation repliée à 31 caractères depuis le lot « PDF des factures et des avoirs » : la fin de la période passe sous les
      // montants de la ligne (texte aplati) ; en-tête « PU HT » : l'avoir ne porte aucune copie d'échéance remisée (QN-2).
      for (const attendu of ['Désignation Qté PU HT TVA Total HT', 'Mnt AV du 01-12-2025 au 1 période 83,37 € 20 % 83,37 € 31-12-2025', 'Total HT : 83,37 €', 'Total TTC : 100,04 €']) {
        assert.ok(texte.includes(aplatir(attendu)), `PDF de l’avoir : « ${attendu} » absent de ${texte}`);
      }
      // Correctif NC-A (cadrage v2, § Périmètre 1 et 4) : l'avoir cite la facture d'échéance par son numéro et sa date d'émission,
      // relue en base (BOI-TVA-DECLA-30-20-20-20 § 220), et dit « Émis le » (#540 N4) ; une seule mention, entière (texte aplati :
      // la ligne est bornée par la ligne voisine). avoir-date-facture-origine.test.mjs départage cette date de celle de l'avoir.
      const origine = await b.facture(decembre.id);
      const ligneOrigine = `Facture d’origine : ${origine.numero} du ${fr(origine.dateEmission)}`;
      // Depuis RC-10 (réponse « a » de Nelson du 13-12-2026) : « Émis le <date> » seul, l'échéance de l'avoir reste en base.
      assert.ok(texte.includes(` Émis le ${fr(a.dateEmission)} ${ligneOrigine} `), `PDF de l’avoir : « Émis le … » puis « ${ligneOrigine} » absents de ${texte}`);
      assert.ok(a.dateEcheance, 'avoir en base : date d’échéance gardée (RC-10 a)');
      assert.doesNotMatch(texte, /Échéance :/u, 'PDF de l’avoir : aucune « Échéance : » (RC-10 a)');
      assert.equal(texte.split('Facture d’origine').length, 2, `PDF de l’avoir : une seule mention de la facture d’origine dans ${texte}`);
      assert.doesNotMatch(texte, /Émise le/u, 'PDF de l’avoir : « Émis le », et non « Émise le »');
      for (const attendu of [TEXTES.periodeCouverte('01-12-2025', '31-12-2025'), TEXTES.datePrestation('31-12-2025')]) {
        assert.ok(texte.includes(aplatir(attendu)), `PDF de l’avoir : « ${attendu} » absent de ${texte}`);
      }
      assert.doesNotMatch(texte, /Régularisation|Prix de base/, 'PDF de l’avoir : ni sous-ligne ni mention de régularisation');
      const facture = await b.pdf(decembre.id);
      assert.ok(facture.includes(aplatir(TEXTES.regularisation('1 000,00 €'))), `PDF de la facture annulée : mention absente de ${facture}`);
    });

    // Copies figées d'une ligne à prix de période saisi (contrat remisable) et de quantité 2 : l'échéance facturée copie le prix
    // unitaire de la ligne du contrat (100,00 € par mois), et non le prix de la période saisi (290,00 €), que le net applique
    // déjà ; la sous-ligne du document, imprimée depuis ces copies, dit « 2 × 100,00 € HT par mois », puis la base (2 × 100 × 3 =
    // 600,00 €), la remise (20,00 €) et le net (2 × 290 = 580,00 €). Aucun test ne portait une quantité avec un prix de période.
    test('audit des montants : ligne à prix de période saisi et quantité 2 : prix unitaire du contrat copié et imprimé, et non le prix de la période', async () => {
      const contrat = await b.creerContrat({ ...ABO(3, '3'), lignes: [ligne('TEST PS2', '100', { quantite: '2', prixPeriodeHt: '290' })] });
      const sousLigne = `${TEXTES.quantitePrix('2', '100,00 €', 'mois')} · ${TEXTES.baseRemiseNet('600,00 €', '20,00 €', '580,00 €')}`;
      const apercu = await b.ok(b.apercu(contrat.id, '2025-04-01'));
      assert.deepEqual(apercu.lignes.map((x) => [centimes(x.montantHt), centimes(x.montantBaseHt), centimes(x.remiseHt), aplatir(x.sousLigne)]), [[58000n, 60000n, 2000n, aplatir(sousLigne)]], 'aperçu');
      const facture = await b.facturer(contrat.id, '2025-04-01');
      const [e] = await b.echeancesDeFacture(facture.id);
      assert.deepEqual([e.quantite, e.prixUnitaireHt, e.periodePrix, centimes(e.montantHt), centimes(e.montantBaseHt), centimes(e.remiseHt)], ['2.000', '100.00', 'MOIS', 58000n, 60000n, 2000n], 'copies figées');
      await b.emise(facture.id);
      const texte = await b.pdf(facture.id);
      assert.ok(texte.includes(aplatir(sousLigne)), `PDF : sous-ligne « ${sousLigne} » absente de ${texte}`);
    });
  });
}
