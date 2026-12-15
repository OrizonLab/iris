// Lot (k), sous-lot K-1b-1 : facture d'une échéance d'un contrat récurrent — brouillon, mentions, émission et document (cadrage
// K-1b v4.1 du 11-12-2026, § 3.2.3 à § 3.2.7, § 3.2.8 critères 5, 7, 8, 11, 13, 14 et 15, § 3.2.9 « QK-R1 et garde-fou »,
// « Régularisation et paramètre », « Escompte » ; v3 du 05-12-2026, § 3.2.9 et § 3.3 pour ce qui est inchangé ; note N6 du
// contrôle de cohérence de mode 1 sur la v4 : contrôle de l'escompte sur la version des mentions attachée à la facture, ordre des
// refus).
//
// Décisions et options appliquées :
//  - ordre de Nelson du 05-12-2026 : « Mentions : la période couverte (« du … au … ») et la date de la prestation, préremplies
//    depuis l'échéance et modifiables sur le brouillon. » ; « Pour un abonnement avec remise, la facture montre le prix de base, la
//    remise et le prix net. » ; « Exigibilité de la TVA : aucune règle nouvelle dans le code. La facture suit le réglage « option
//    pour les débits » de la société créé par FE-1. » ; « Le texte de la mention de régularisation (contrats de maintenance) est un
//    paramètre » ;
//  - avis de l'expert-comptable du 06-12-2026, QK-R1 : « La période figure sur chaque ligne. Une date unique […] est le dernier
//    jour couvert par la ligne » ; garde-fou « refusée ou signalée » : refus retenu (choix 15, à confirmer) ; date préremplie au
//    plus tardif des `fin` des lignes (choix 16, lecture retenue de K-1b Q4 A) ; QK-R2 : sous-ligne quantité × prix unitaire,
//    base, remise et net, en montants (choix 4) ; QK-R3 : K-1b Q2, défaut (a') « Régularisation de fin d'année : cette échéance
//    porte l'écart d'arrondi entre le prix annuel de {prix annuel} HT et les autres échéances de l'année. » (« Q2: a' » de Nelson
//    du 13-12-2026, lot CR-S1 ; il remplace le défaut sans réponse (c), choix 17) ;
//  - K-1b Q1 (§ 3.2.6) : réglage vide → refus (Q1 A) ; K-1b Q5, réponse C de Nelson du 13-12-2026 (lot CR-S1) : « Oui » → copie
//    `OUI`, plus de refus (la mention s'écrit dans les mentions légales) ; « Non » → copie `NON` ; K-1b Q8 sans réponse (option A) :
//    émission refusée tant que la version active publiée des mentions légales n'a pas de texte d'escompte ;
//  - QN-1 A (réponse de Nelson du 13-12-2026, lot CR-S1) : la période couverte reste dans celle de l'échéancier et contient les
//    jours facturés de chaque ligne ; les tests qui la raccourcissaient passent sur des lignes qui ne couvrent pas tout le
//    trimestre (les refus eux-mêmes sont éprouvés par contrats-recurrents-suites-crs1.test.mjs) ;
//  - NC-2 (#811) : `mentionRegularisation` est journalisé sous `PARAMETRES`, gardé dix ans sans code nouveau (§ 3.2.7).
//
// Chaque refus est prouvé sans écriture (empreinte de toute la base) et, à l'émission, sans numéro consommé. Les factures émises
// sont datées du jour de la société (chronologie globale) ; seul le test de la chronologie date un brouillon plus tôt. Fichier propre
// au lot, avec sa base jetable ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import {
  ADMINISTRATION, AUTRES_TYPES, ESCOMPTE, MENTION_REGULARISATION_DEFAUT, REFUS, TEXTES, aplatir, banc, centimes, fr, randomUUID,
} from './aides/facture-echeance.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';

const TITRE = 'Lot K-1b-1 : facture d’une échéance d’un contrat récurrent — brouillon, mentions, émission, débits, escompte, régularisation et document (cadrage v4.1)';

const ABO = (periodicite, tauxRemise = null, extra = {}) => ({ type: 'ABONNEMENT', periodiciteFacturationMois: periodicite, terme: 'A_ECHOIR', tauxRemise, ...extra });
const MAINT = (periodicite, extra = {}) => ({ type: 'MAINTENANCE', periodiciteFacturationMois: periodicite, terme: 'A_ECHOIR', tauxRemise: null, ...extra });
const ligne = (designation, prix, extra = {}) => ({ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: prix, periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025', ...extra });
const an = (designation, prix, extra = {}) => ligne(designation, prix, { periodePrix: 'AN', ...extra });

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('brouillon');
    const annee = () => Number(b.jour.slice(0, 4));
    // Un brouillon d'échéance d'un abonnement trimestriel à 3 % (100 € par mois), trimestre du 01-04-2025 au 30-06-2025 : 291,00 €.
    const brouillonTrimestre = async (auth = b.par('SA'), designation = `TEST Abo ${b.suffixe()}`) => {
      const contrat = await b.creerContrat({ ...ABO(3, '3'), lignes: [ligne(designation, '100')], auth });
      const facture = await b.facturer(contrat.id, '2025-04-01', { auth });
      return { contrat, facture, designation };
    };
    // Refus d'émission : statut et message exacts, rien d'écrit, le brouillon reste brouillon et la séquence n'avance pas.
    const emissionRefusee = async (factureId, message, quoi, auth = b.par('SA')) => {
      const sequence = await b.sequence(annee());
      await b.refuse(() => b.emettre(factureId, auth), 409, message, quoi);
      assert.equal((await b.facture(factureId)).statut, 'BROUILLON', `${quoi} : le brouillon reste brouillon`);
      assert.equal(await b.sequence(annee()), sequence, `${quoi} : aucun numéro consommé`);
    };
    const reglerParametre = (texte, auth = b.par('SA')) => b.appeler('put', '/parametres', { mentionRegularisation: texte }, auth);
    const parametreEnBase = async () => (await b.sql.query('SELECT "mentionRegularisation" FROM "Parametres" WHERE "id" = \'singleton\'')).rows[0].mentionRegularisation;

    // ------------------------------------------------------------------------------------------------------------------
    // Modification du brouillon (critère 5 ; § 3.2.4, « Modification du brouillon »).
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 5 et choix 10 : la période, la date de la prestation, la date de la facture et l'échéance de paiement se modifient sur
    // le brouillon ; chaque changement s'écrit au journal de la facture (`MODIFICATION_BROUILLON_ECHEANCE`, avant → après, dates en
    // JJ-MM-AAAA, sans montant) ; une période plus courte que celle de l'échéancier et une date de prestation qui diffère du dernier
    // jour couvert sont admises avec un avertissement, au journal. Les montants, les lignes, `echeanceDebut` et le lien à l'échéance
    // ne changent pas. Écarte : une modification non journalisée ; un avertissement manquant ; des montants recalculés sur la période
    // saisie (mutant : période raccourcie → montant au prorata) ; `echeanceDebut` suivant la période saisie.
    // Depuis QN-1 A (réponse de Nelson du 13-12-2026 ; lot CR-S1), la période ne se raccourcit plus en deçà des jours facturés : la
    // ligne de ce brouillon court du 15-04-2025 au 15-06-2025 dans le trimestre du 01-04 au 30-06, si bien que la période du 02-04
    // au 29-06 reste admise (un écart permis), avec l'avertissement au texte « … est plus courte que celle de l'échéancier … » ; la
    // date de la prestation passe au 14-06, la veille du dernier jour couvert (15-06). Une seconde ligne, qui commence le 01-07-2025,
    // garde la période de l'échéancier entière (sans elle, le trimestre serait tronqué au dernier jour facturé). Les montants du
    // journal sont relus sur la facture elle-même.
    test('brouillon : période, date de la prestation et dates modifiées, journalisées avant → après sans montant, avec les avertissements ; montants, lignes et échéance inchangés', async () => {
      const contrat = await b.creerContrat({ ...ABO(3, '3'), lignes: [ligne(`TEST Abo partiel ${b.suffixe()}`, '100', { dateDebut: '15-04-2025' }), ligne(`TEST Abo suivant ${b.suffixe()}`, '100', { dateDebut: '01-07-2025' })] });
      await b.ok(b.cloturerLigne(contrat.id, contrat.lignes[0].id, '15-06-2025'));
      const facture = await b.facturer(contrat.id, '2025-04-01');
      const lignesAvant = await b.lignesFacture(facture.id);
      const echeancesAvant = await b.echeancesDeFacture(facture.id);
      const avant = await b.facture(facture.id);
      assert.deepEqual([avant.periodeDebut, avant.periodeFin, avant.datePrestation], ['2025-04-01', '2025-06-30', '2025-06-15'], 'brouillon prérempli : période de l’échéancier, dernier jour couvert');
      const res = await b.ok(b.modifierBrouillon(facture.id, { periodeDebut: '02-04-2025', periodeFin: '29-06-2025', datePrestation: '14-06-2025', dateEmission: '01-12-2025', dateEcheance: '31-12-2025' }));
      const apres = await b.facture(facture.id);
      assert.deepEqual([apres.periodeDebut, apres.periodeFin, apres.datePrestation, apres.dateEmission, apres.dateEcheance], ['2025-04-02', '2025-06-29', '2025-06-14', '2025-12-01', '2025-12-31']);
      assert.deepEqual([apres.echeanceDebut, apres.totalHt, apres.totalTva, apres.totalTtc, apres.statut], [avant.echeanceDebut, avant.totalHt, avant.totalTva, avant.totalTtc, 'BROUILLON'], 'échéance et montants inchangés');
      assert.deepEqual(await b.lignesFacture(facture.id), lignesAvant, 'lignes inchangées');
      assert.deepEqual(await b.echeancesDeFacture(facture.id), echeancesAvant, 'échéances facturées inchangées');
      assert.deepEqual(res.avertissements, [
        { code: 'PERIODE_ECART_ECHEANCIER', message: 'La période couverte (du 02-04-2025 au 29-06-2025) est plus courte que celle de l’échéancier (du 01-04-2025 au 30-06-2025).' },
        { code: 'DATE_PRESTATION_ECART', message: 'La date de la prestation (14-06-2025) diffère du dernier jour couvert par les lignes (15-06-2025).' },
      ], 'deux avertissements (période plus courte, date de la prestation), textes exacts');
      const textes = res.avertissements.map((a) => a.message);
      const journal = (await b.journalEnBase(facture.id)).filter((j) => j.action === 'MODIFICATION_BROUILLON_ECHEANCE');
      assert.equal(journal.length, 1, 'une entrée de journal');
      for (const morceau of ['01-04-2025', '02-04-2025', '30-06-2025', '29-06-2025', '15-06-2025', '14-06-2025', '→']) assert.ok(journal[0].detail.includes(morceau), `journal : « ${morceau} » absent de ${journal[0].detail}`);
      const montantFr = (texte) => texte.replace('.', ',');
      assert.doesNotMatch(journal[0].detail, new RegExp(`€|${[avant.totalHt, avant.totalTva, avant.totalTtc].map(montantFr).join('|')}`), 'le journal ne porte aucun montant');
      for (const texte of textes) assert.ok(journal[0].detail.includes(texte), `avertissement « ${texte} » au journal`);
    });

    // § 3.2.4, refus de la modification : dates invalides, période inversée, date de la facture future ou avant la date prévue,
    // échéance de paiement avant la date de la facture, date de la prestation hors de la période (après application de la demande :
    // période déplacée sans la date, ou date seule), chacun en 400, sans écriture. Écarte : une date hors période admise (garde-fou
    // retiré de l'API, mutant de la v4.1) ; une vérification sur l'ancienne période seulement ; une date de la facture antérieure à
    // la date prévue admise (« > » au lieu de « >= »).
    // Depuis QN-1 A (lot CR-S1), la période raccourcie du 01-04 au 31-05 d'un trimestre entièrement facturé est refusée d'abord
    // parce qu'elle ne contient plus les jours facturés de la ligne (ordre : période inversée, hors de l'échéancier, sans les jours
    // facturés, puis les contrôles existants) ; la date de la prestation laissée hors d'une période déplacée s'éprouve sur une ligne
    // close le 15-06-2025 (une seconde ligne, du 01-07-2025, garde le trimestre entier), dont la période se raccourcit au 20-06
    // alors que la date de la prestation a été portée au 25-06.
    test('brouillon : dates invalides, période inversée, date future ou avant la date prévue, échéance de paiement antérieure, date de la prestation hors période (seule ou après un déplacement de la période) refusées en 400, sans écriture', async () => {
      const { facture } = await brouillonTrimestre();
      const demain = fr(new Date(Date.parse(`${b.jour}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10));
      for (const [corps, message, quoi] of [
        [{ datePrestation: '31-06-2025' }, REFUS.dates, 'date de la prestation inexistante'],
        [{ periodeDebut: '01/04/2025' }, REFUS.dates, 'période illisible'],
        [{ periodeDebut: '30-06-2025', periodeFin: '01-04-2025' }, undefined, 'période inversée'],
        [{ dateEmission: demain, dateEcheance: demain }, REFUS.dateFuture, 'date de la facture future'],
        [{ dateEmission: '31-03-2025', dateEcheance: '31-03-2025' }, REFUS.avantDatePrevue('01-04-2025'), 'date de la facture avant la date prévue'],
        [{ dateEcheance: '31-03-2025' }, REFUS.echeanceAvantEmission, 'échéance de paiement avant la date de la facture'],
        [{ datePrestation: '01-07-2025' }, REFUS.datePrestationHorsPeriode('01-04-2025', '30-06-2025'), 'date de la prestation le lendemain de la période'],
        [{ datePrestation: '31-03-2025' }, REFUS.datePrestationHorsPeriode('01-04-2025', '30-06-2025'), 'date de la prestation la veille de la période'],
        [{ periodeDebut: '01-04-2025', periodeFin: '31-05-2025' }, REFUS.periodeSansLignes('01-04-2025', '30-06-2025'), 'période raccourcie sous les jours facturés, date de la prestation (30-06) laissée hors : le refus QN-1 passe d’abord'],
      ]) {
        const res = await b.refuse(() => b.modifierBrouillon(facture.id, corps), 400, message, quoi);
        assert.ok(res.body.error, `${quoi} : un message`);
      }
      // Bornes admises : la date de la prestation le premier et le dernier jour de la période.
      await b.ok(b.modifierBrouillon(facture.id, { datePrestation: '01-04-2025' }));
      await b.ok(b.modifierBrouillon(facture.id, { datePrestation: '30-06-2025' }));
      // Date de la prestation laissée hors d'une période déplacée (écart permis par QN-1 A : la ligne s'arrête le 15-06-2025).
      const partiel = await b.creerContrat({ ...ABO(3, '3'), lignes: [ligne(`TEST Abo clos ${b.suffixe()}`, '100'), ligne(`TEST Abo suivant ${b.suffixe()}`, '100', { dateDebut: '01-07-2025' })] });
      await b.ok(b.cloturerLigne(partiel.id, partiel.lignes[0].id, '15-06-2025'));
      const fp = await b.facturer(partiel.id, '2025-04-01');
      await b.ok(b.modifierBrouillon(fp.id, { datePrestation: '25-06-2025' }));
      await b.refuse(() => b.modifierBrouillon(fp.id, { periodeFin: '20-06-2025' }), 400, REFUS.datePrestationHorsPeriode('01-04-2025', '20-06-2025'), 'période raccourcie au 20-06, date de la prestation (25-06) laissée hors');
    });

    // Garde-fou QK-R1 en base (choix 15) : une date de la prestation hors de la période est refusée par la base, en SQL direct, sur
    // le brouillon (CHECK). Écarte le garde-fou retiré du CHECK (mutant de la v4.1), qui laisserait une écriture directe le violer.
    test('garde-fou QK-R1 en base : date de la prestation hors de la période refusée par un CHECK, en SQL direct', async () => {
      const { facture } = await brouillonTrimestre();
      for (const jour of ['2025-07-01', '2025-03-31']) {
        const erreur = await b.essaiSql([['UPDATE "Facture" SET "datePrestation" = $1::date WHERE "id" = $2', [jour, facture.id]]]);
        assert.equal(erreur?.code, '23514', `date ${jour} : ${JSON.stringify(erreur)}`);
      }
      const periodeSansLaDate = await b.essaiSql([['UPDATE "Facture" SET "periodeFin" = \'2025-05-31\'::date WHERE "id" = $1', [facture.id]]]);
      assert.equal(periodeSansLaDate?.code, '23514', `période raccourcie sous la date : ${JSON.stringify(periodeSansLaDate)}`);
      assert.equal(await b.essaiSql([['UPDATE "Facture" SET "datePrestation" = \'2025-05-15\'::date WHERE "id" = $1', [facture.id]]]), null, 'témoin : date dans la période admise');
    });

    // Critère 5 (suite) et v3, § 3.2.3 : après l'émission, la période, la date de la prestation et les copies de l'émission ne se
    // modifient plus : 409 à l'API, refus en base (déclencheur `interdire_modification_origine_facture_emise`, colonnes ajoutées).
    // Sur un brouillon déjà, `echeanceDebut` et `contratRecurrentId` sont figés en base. Depuis FE-2c-1 (cadrage FE-2c, § 2.1 ;
    // Q12 A), la route s'ouvre à toute origine : le brouillon d'une facture hors affaire y reçoit sa date de la prestation, sous
    // l'action MODIFICATION_BROUILLON (et non celle de l'échéance). Écarte : une colonne nouvelle oubliée dans le déclencheur ;
    // `echeanceDebut` modifiable sur un brouillon ; l'action de l'échéance écrite au journal d'une autre origine.
    // Les essais SQL laissent différées les contraintes de cohérence (`immediat: false`) et ne portent que des valeurs admises par
    // les CHECK et les clés étrangères (un autre contrat existant, une période qui contient encore la date de la prestation) :
    // le seul refus possible est celui du déclencheur de figement, et non un refus voisin qui masquerait son absence.
    test('après l’émission : modification refusée 409 à l’API et en SQL direct (période, date de la prestation, copies) ; sur un brouillon, échéance et contrat figés en base ; autre origine modifiable depuis FE-2c-1', async () => {
      const { facture } = await brouillonTrimestre();
      const { contrat: autreContrat } = await brouillonTrimestre();
      const essai = (colonne, valeur) => b.essaiSql([[`UPDATE "Facture" SET "${colonne}" = $1 WHERE "id" = $2`, [valeur, facture.id]]], { immediat: false });
      assert.equal(await essai('datePrestation', '2025-06-15'), null, 'témoin : la date de la prestation d’un brouillon se modifie en SQL');
      for (const [colonne, valeur] of [['echeanceDebut', '2025-07-01'], ['contratRecurrentId', autreContrat.id]]) {
        assert.ok(await essai(colonne, valeur), `brouillon : « ${colonne} » modifié en SQL direct`);
      }
      await b.emise(facture.id);
      await b.refuse(() => b.modifierBrouillon(facture.id, { datePrestation: '15-06-2025' }), 409, REFUS.seulBrouillon, 'facture émise');
      for (const [colonne, valeur] of [['periodeDebut', '2025-04-02'], ['periodeFin', '2025-07-01'], ['datePrestation', '2025-06-15'], ['optionDebitsEmission', 'OUI'], ['mentionRegularisation', 'TEST'], ['echeanceDebut', '2025-07-01'], ['contratRecurrentId', autreContrat.id]]) {
        assert.ok(await essai(colonne, valeur), `facture émise : « ${colonne} » modifié en SQL direct`);
      }
      const horsAffaire = await b.factureHorsAffaire();
      await b.ok(b.modifierBrouillon(horsAffaire.id, { datePrestation: '15-06-2025' }));
      assert.equal((await b.facture(horsAffaire.id)).datePrestation, '2025-06-15', 'brouillon d’une autre origine');
      assert.deepEqual((await b.journalEnBase(horsAffaire.id)).map((e) => e.action), ['CREATION_BROUILLON', 'MODIFICATION_BROUILLON']);
    });

    // v3, § 3.2.9 : « Correction de la date d'un brouillon dépassé par la chronologie, puis émission » (K-1b Q6 e, option A). Un
    // brouillon daté du 01-12-2025 est dépassé par une facture émise du jour : son émission répond 409 (chronologie), sans numéro ;
    // sa date corrigée au jour, il s'émet. Écarte une date de facture non modifiable (brouillon bloqué à jamais, faute de route
    // d'abandon, #352).
    test('chronologie : un brouillon daté avant la dernière facture émise est refusé 409, puis émis après correction de sa date', async () => {
      const contrat = await b.creerContrat({ ...ABO(1), lignes: [ligne('TEST Abo chrono', '100')] });
      const ancien = await b.facturer(contrat.id, '2025-04-01', { dateEmission: '01-12-2025', dateEcheance: '01-12-2025' });
      const recent = await b.facturer(contrat.id, '2025-05-01');
      await b.emise(recent.id);
      await emissionRefusee(ancien.id, REFUS.chronologie(fr(b.jour)), 'brouillon dépassé');
      await b.ok(b.modifierBrouillon(ancien.id, { dateEmission: fr(b.jour), dateEcheance: fr(b.jour) }));
      const emise = await b.emise(ancien.id);
      assert.equal(emise.statut, 'EMISE');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Date de la prestation préremplie (QK-R1 ; choix 16) et document.
    // ------------------------------------------------------------------------------------------------------------------

    // Choix 16 : la date préremplie est le dernier jour couvert par les lignes de la facture, le plus tardif des `fin`. Deux lignes
    // d'un trimestre, la première close le 10-05-2025, la seconde ouverte : le 30-06-2025 (écarte le premier `fin` rencontré,
    // 10-05) ; les deux closes, le 10-05 et le 20-05 : période tronquée au 20-05, date au 20-05 (écarte la fin du bloc civil,
    // 30-06, et la plus tôt, 10-05). Chaque ligne porte sa propre période dans sa désignation (QK-R1).
    test('date de la prestation préremplie au plus tardif des derniers jours couverts par les lignes ; chaque ligne porte sa période', async () => {
      const ouverte = await b.creerContrat({ ...ABO(3, '3'), lignes: [ligne('TEST L1', '100'), ligne('TEST L2', '100')] });
      await b.ok(b.cloturerLigne(ouverte.id, ouverte.lignes[0].id, '10-05-2025'));
      const f1 = await b.facturer(ouverte.id, '2025-04-01');
      assert.deepEqual([(await b.facture(f1.id)).datePrestation, (await b.facture(f1.id)).periodeFin], ['2025-06-30', '2025-06-30']);
      assert.deepEqual((await b.lignesFacture(f1.id)).map((x) => x.designation), ['TEST L1 du 01-04-2025 au 10-05-2025', 'TEST L2 du 01-04-2025 au 30-06-2025']);
      const closes = await b.creerContrat({ ...ABO(3, '3'), lignes: [ligne('TEST L3', '100'), ligne('TEST L4', '100')] });
      await b.ok(b.cloturerLigne(closes.id, closes.lignes[0].id, '10-05-2025'));
      await b.ok(b.cloturerLigne(closes.id, closes.lignes[1].id, '20-05-2025'));
      const f2 = await b.facturer(closes.id, '2025-04-01');
      assert.deepEqual([(await b.facture(f2.id)).datePrestation, (await b.facture(f2.id)).periodeFin], ['2025-05-20', '2025-05-20']);
      assert.deepEqual((await b.lignesFacture(f2.id)).map((x) => x.designation), ['TEST L3 du 01-04-2025 au 10-05-2025', 'TEST L4 du 01-04-2025 au 20-05-2025']);
    });

    // § 3.2.5 et QK-R2 (choix 4, complété) : sous une ligne de 3 unités à 100,00 € HT par mois, trimestre à 3 %, la sous-ligne
    // « 3 × 100,00 € HT par mois · Prix de base 900,00 € HT · Remise pour paiement d'avance 27,00 € HT · Prix net 873,00 € HT » ;
    // la désignation porte « (3 licences) » puis la période. Sous une ligne de maintenance de 2 postes à 600,00 € HT par an, sans
    // remise : « 2 × 600,00 € HT par an », sans base ni remise ni net. Les copies de la ligne du contrat (quantité, unité, prix
    // unitaire, période du prix) sont figées dans l'échéance facturée. Écarte une sous-ligne sans la quantité, un pourcentage
    // imprimé, une remise imprimée sans remise.
    test('document : sous-ligne quantité × prix unitaire du contrat, puis base, remise et net en montants si la remise est positive ; copies de la ligne du contrat figées', async () => {
      const abo = await b.creerContrat({ ...ABO(3, '3'), lignes: [ligne('TEST Lic', '100', { quantite: '3', unite: 'licences' })] });
      const fa = await b.facturer(abo.id, '2025-04-01');
      await b.emise(fa.id);
      const [ea] = await b.echeancesDeFacture(fa.id);
      assert.deepEqual([centimes(ea.montantHt), centimes(ea.montantBaseHt), centimes(ea.remiseHt), ea.quantite, ea.unite, ea.prixUnitaireHt, ea.periodePrix], [87300n, 90000n, 2700n, '3.000', 'licences', '100.00', 'MOIS']);
      assert.deepEqual((await b.lignesFacture(fa.id)).map((x) => [x.designation, x.quantite, x.prixUnitaireHt]), [['TEST Lic (3 licences) du 01-04-2025 au 30-06-2025', '1.000', '873.00']]);
      const texteA = await b.pdf(fa.id);
      const sousLigne = aplatir(`${TEXTES.quantitePrix('3', '100,00 €', 'mois')} · ${TEXTES.baseRemiseNet('900,00 €', '27,00 €', '873,00 €')}`);
      assert.ok(texteA.includes(sousLigne), `sous-ligne « ${sousLigne} » absente de ${texteA}`);
      const maint = await b.creerContrat({ ...MAINT(1), lignes: [an('TEST Postes', '600', { quantite: '2', unite: 'postes' })] });
      const fm = await b.facturer(maint.id, '2025-01-01');
      await b.emise(fm.id);
      const [em] = await b.echeancesDeFacture(fm.id);
      assert.deepEqual([centimes(em.montantHt), centimes(em.remiseHt), em.quantite, em.unite, em.prixUnitaireHt, em.periodePrix], [10000n, 0n, '2.000', 'postes', '600.00', 'AN']);
      const texteM = await b.pdf(fm.id);
      assert.ok(texteM.includes(aplatir(TEXTES.quantitePrix('2', '600,00 €', 'an'))), `quantité × prix unitaire absent de ${texteM}`);
      assert.doesNotMatch(texteM, /Prix de base|Remise pour paiement/, 'sans remise : ni base, ni remise, ni net');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Paramètre de la mention de régularisation (critères 7 et 15 ; § 3.2.3 et § 3.2.7 ; NC-2).
    // ------------------------------------------------------------------------------------------------------------------

    // § 3.2.3 : `Parametres.mentionRegularisation`, texte non vide avec une valeur par défaut en base (texte (a') de K-1b Q2, « Q2: a' »
    // de Nelson du 13-12-2026, lot CR-S1 ; option c avant), rendu par GET /api/parametres. PUT /api/parametres (administration) : jeton répété, autre
    // accolade, texte vide ou de plus de 300 caractères refusés en 400, sans écriture ni journal ; 300 caractères admis ; un texte
    // sans jeton admis. Chaque changement écrit une entrée `REGLAGES`/`PARAMETRES` au journal d'administration (critère 15, NC-2 :
    // conservée dix ans sans code nouveau), avant → après. L'assistante technique, qui ne règle pas les paramètres, reçoit 403.
    // Écarte : un défaut vide ou différent ; un jeton répété admis ; une accolade quelconque admise ; un changement non journalisé
    // ou journalisé sous un autre type (non protégé par la conservation des référentiels).
    test('paramètre mentionRegularisation : défaut (a’), refus 400 (jeton répété, autre accolade, vide, plus de 300 caractères, caractère de contrôle ou de mise en forme invisible), 300 caractères admis, journal REGLAGES/PARAMETRES avant → après', async () => {
      const lu = await b.ok(b.appeler('get', '/parametres'));
      assert.equal(lu.mentionRegularisation, MENTION_REGULARISATION_DEFAUT);
      assert.equal(await parametreEnBase(), MENTION_REGULARISATION_DEFAUT);
      for (const [texte, quoi] of [
        ['Régularisation {prix annuel} et {prix annuel}', 'jeton répété'],
        ['Régularisation {détail}', 'autre accolade'],
        ['Régularisation {prix annuel', 'accolade ouverte seule'],
        ['Régularisation prix annuel}', 'accolade fermée seule'],
        ['Régularisation {Prix annuel}', 'jeton à la casse différente'],
      ]) await b.refuse(() => reglerParametre(texte), 400, REFUS.jeton, quoi);
      for (const [texte, quoi] of [['', 'texte vide'], ['   ', 'espaces seules'], ['R'.repeat(301), '301 caractères'], [null, 'null']]) {
        const res = await b.refuse(() => reglerParametre(texte), 400, undefined, quoi);
        assert.ok(res.body.error, `${quoi} : un message`);
      }
      // Audit des droits de #821, T3 : caractères de contrôle et de mise en forme invisibles (\p{Cc}, \p{Cf} : inversion de sens
      // U+202E, espace sans chasse U+200B, trait d'union conditionnel U+00AD) refusés en 400 par l'API, sans écriture. La base ne
      // refuse que [[:cntrl:]] : sans ce contrôle, un texte imprimé sur chaque facture régularisée pourrait s'afficher à l'envers.
      for (const [texte, quoi] of [['TEST\u0007 sonnerie', 'BEL'], ['TEST \u202Eesrevne', 'U+202E'], ['TEST\u200Binvisible', 'U+200B'], ['TEST\u00ADtiret', 'U+00AD']]) {
        await b.refuse(() => reglerParametre(texte), 400, REFUS.mentionTexte, quoi);
      }
      await b.refuse(() => reglerParametre('TEST {prix annuel}', b.par('AT')), 403, undefined, 'assistante technique');
      try {
        const trois = `${'R'.repeat(286)} {prix annuel}`;
        assert.equal(trois.length, 300);
        await b.ok(reglerParametre(trois));
        assert.equal(await parametreEnBase(), trois, '300 caractères admis');
        await b.ok(reglerParametre('TEST Régularisation sans jeton', b.par('AD')));
        await b.ok(reglerParametre('TEST {prix annuel} HT', b.par('DIR')));
        const { rows } = await b.sql.query(`SELECT "domaine", "type", "action", "avant", "apres", "auteurId" FROM "JournalAdministration" WHERE "type" = 'PARAMETRES' AND "apres" ? 'mentionRegularisation' ORDER BY "createdAt", "id"`);
        assert.deepEqual(rows.map((r) => [r.domaine, r.type, r.action, r.avant.mentionRegularisation, r.apres.mentionRegularisation, r.auteurId]), [
          ['REGLAGES', 'PARAMETRES', 'MODIFICATION', MENTION_REGULARISATION_DEFAUT, trois, b.secours.id],
          ['REGLAGES', 'PARAMETRES', 'MODIFICATION', trois, 'TEST Régularisation sans jeton', b.comptes.AD.id],
          ['REGLAGES', 'PARAMETRES', 'MODIFICATION', 'TEST Régularisation sans jeton', 'TEST {prix annuel} HT', b.comptes.DIR.id],
        ], 'trois entrées PARAMETRES, avant → après');
      } finally {
        await b.ok(reglerParametre(MENTION_REGULARISATION_DEFAUT));
      }
    });

    // § 3.2.3 : la base refuse un caractère de contrôle et un texte vide ou de plus de 300 caractères (CHECK), en SQL direct.
    // Écarte un CHECK absent (seule l'API protégerait la colonne).
    test('paramètre mentionRegularisation en base : caractère de contrôle, texte vide et plus de 300 caractères refusés par un CHECK, en SQL direct', async () => {
      for (const [texte, quoi] of [['Régularisation\u0007', 'caractère de contrôle (BEL)'], ['Régu\nlarisation', 'saut de ligne'], ['', 'texte vide'], ['R'.repeat(301), '301 caractères']]) {
        const erreur = await b.essaiSql([['UPDATE "Parametres" SET "mentionRegularisation" = $1 WHERE "id" = \'singleton\'', [texte]]]);
        assert.equal(erreur?.code, '23514', `${quoi} : ${JSON.stringify(erreur)}`);
      }
      const nul = await b.essaiSql([['UPDATE "Parametres" SET "mentionRegularisation" = NULL WHERE "id" = \'singleton\'', []]]);
      assert.equal(nul?.code, '23502', `NULL : ${JSON.stringify(nul)}`);
    });

    // Critère 7, troisième point, et § 3.2.3 (« Sans effet sur une facture émise, qui garde sa copie ») : la facture de décembre d'une
    // maintenance à 1 000 € par an, émise avec le texte par défaut, garde sa copie et son PDF après un changement du paramètre ; une
    // facture émise ensuite copie le nouveau texte, sans jeton : imprimé tel quel. Écarte une mention lue dans le paramètre en vigueur
    // à l'impression, et un texte sans jeton refusé ou complété.
    test('mention de régularisation : copiée à l’émission, inchangée sur la facture émise après un changement du paramètre ; un texte sans jeton s’imprime tel quel', async () => {
      const contrat = await b.creerContrat({ ...MAINT(1), lignes: [an('TEST Maint régul', '1000')] });
      const decembre = await b.facturer(contrat.id, '2025-12-01');
      await b.emise(decembre.id);
      const pdfAvant = await b.pdf(decembre.id);
      const mention = aplatir(TEXTES.regularisation('1 000,00 €'));
      assert.ok(pdfAvant.includes(mention), `mention absente : ${pdfAvant}`);
      try {
        await b.ok(reglerParametre('TEST Échéance de fin d’année, sans jeton'));
        assert.equal((await b.facture(decembre.id)).mentionRegularisation, MENTION_REGULARISATION_DEFAUT, 'copie figée');
        assert.equal(await b.pdf(decembre.id), pdfAvant, 'PDF inchangé');
        const autre = await b.creerContrat({ ...MAINT(1), lignes: [an('TEST Maint régul 2', '1000')] });
        const decembre2 = await b.facturer(autre.id, '2025-12-01');
        await b.emise(decembre2.id);
        assert.equal((await b.facture(decembre2.id)).mentionRegularisation, 'TEST Échéance de fin d’année, sans jeton');
        const texte = await b.pdf(decembre2.id);
        assert.ok(texte.includes(aplatir('TEST Échéance de fin d’année, sans jeton')), 'texte sans jeton imprimé tel quel');
        assert.ok(!texte.includes('1 000,00 € HT)'), 'aucun prix annuel ajouté');
      } finally {
        await b.ok(reglerParametre(MENTION_REGULARISATION_DEFAUT));
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Conditions d'escompte (critère 14 ; K-1b Q8, sans réponse : option A ; note N6).
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 14 : version active publiée sans texte d'escompte → émission d'une facture d'échéance refusée 409, le brouillon reste
    // brouillon, aucun numéro consommé ; une facture d'une autre origine s'émet comme avant, sous la même version ; après la
    // publication d'une version qui porte ce texte, l'émission est admise et le PDF imprime « Escompte : … ». N6 : l'escompte est
    // contrôlé sur la version attachée à la facture, après la chronologie et la présence d'une version, avant les débits. Écarte :
    // le refus retiré (mutant de la v4.1) ; un refus étendu aux autres origines ; un contrôle sur une autre version que celle
    // attachée ; l'ordre inversé avec les débits.
    test('escompte : sans texte d’escompte dans la version active, émission refusée 409 sans numéro, autre origine émise ; avec une version qui le porte, émission admise et « Escompte : … » imprimé ; refus d’escompte avant celui des débits', async () => {
      const { facture } = await brouillonTrimestre();
      const sansEscompte = await b.publierMentions({ escompte: null, nom: 'sans escompte' });
      try {
        assert.equal(sansEscompte.escompte, null);
        await emissionRefusee(facture.id, REFUS.escompte, 'version sans escompte');
        // Ordre : réglage des débits vidé, le refus reste celui de l'escompte.
        await b.reglerDebits(null);
        try {
          await emissionRefusee(facture.id, REFUS.escompte, 'version sans escompte, débits non renseignés');
        } finally {
          await b.reglerDebits(false);
        }
        const horsAffaire = await b.factureHorsAffaire();
        const emise = await b.emise(horsAffaire.id);
        assert.equal(emise.statut, 'EMISE', 'autre origine émise sans texte d’escompte');
        assert.doesNotMatch(await b.pdf(horsAffaire.id), /Escompte :/, 'autre origine : rien d’imprimé sans texte');
      } finally {
        await b.republier(b.mentions);
      }
      const avecEscompte = await b.publierMentions({ escompte: 'TEST Aucun escompte n’est accordé.', nom: 'avec escompte' });
      try {
        await b.emise(facture.id);
        const f = await b.facture(facture.id);
        assert.equal(f.mentionsLegalesVersionId, avecEscompte.id);
        assert.ok((await b.pdf(facture.id)).includes(aplatir(TEXTES.escompte('TEST Aucun escompte n’est accordé.'))), 'escompte imprimé');
      } finally {
        await b.republier(b.mentions);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Option pour les débits (§ 3.2.6 ; v3, § 3.3 ; K-1b Q1 et Q5 sans réponse).
    // ------------------------------------------------------------------------------------------------------------------

    // Les trois états du réglage : « Non » → émission admise, copie `NON`, aucune mention ; « Oui » → émission admise, copie `OUI`
    // (K-1b Q5, réponse C de Nelson du 13-12-2026, « Q5: C » ; lot CR-S1 : la mention de l'option s'écrit dans les mentions légales
    // versionnées, Iris n'imprime rien de plus) ; non renseigné → refus 409 (Q1, option A). Un refus laisse le brouillon et ne
    // consomme aucun numéro. La copie est figée : un changement ultérieur du réglage ne change ni la facture ni son PDF. Une facture
    // d'une autre origine s'émet sans refus sous « Oui » ou réglage vide, et copie depuis FE-2a-2 l'état du réglage (`OUI`,
    // `NON_RENSEIGNE` ; cadrage FE-2a-2 v3 du 12-12-2026, critère 5, et instruction nominative au `redacteur-tests` : ce test
    // verrouillait l'absence de copie, l. 371). Test inversé par le lot CR-S1 : il attendait le refus de « Oui » (Q5 sans réponse).
    // Écarte : « Oui » encore refusé ; « Oui » copié `NON` ; une copie lue à l'impression ; un refus étendu aux autres origines ;
    // un réglage vide traité comme « Non » (Q1 C) ou admis avec avertissement (Q1 B) ; une autre origine restée sans copie (avant
    // FE-2a-2) ; une mention des débits ajoutée par Iris au PDF.
    test('option pour les débits : « Oui » admis, copié OUI et figé ; non renseigné refusé 409 sans numéro ; « Non » copié NON et figé ; autre origine émise sans refus, réglage copié (FE-2a-2)', async () => {
      const { facture } = await brouillonTrimestre();
      const { facture: factureOui } = await brouillonTrimestre();
      try {
        await b.reglerDebits(true);
        const emiseOui = await b.emise(factureOui.id);
        assert.equal(emiseOui.statut, 'EMISE', 'réglage « Oui » : la facture d’échéance s’émet (K-1b Q5 C)');
        assert.ok((await b.facture(factureOui.id)).numero, 'réglage « Oui » : un numéro attribué');
        assert.equal((await b.facture(factureOui.id)).optionDebitsEmission, 'OUI', 'réglage « Oui » : copié OUI');
        const pdfOui = await b.pdf(factureOui.id);
        assert.doesNotMatch(pdfOui, /débits/i, 'réglage « Oui » : Iris n’imprime aucune mention propre des débits (elle s’écrit dans les mentions légales)');
        const horsAffaireOui = await b.factureHorsAffaire();
        await b.emise(horsAffaireOui.id);
        assert.equal((await b.facture(horsAffaireOui.id)).optionDebitsEmission, 'OUI', 'autre origine : réglage « Oui » copié sans refus (FE-2a-2, critère 5)');
        await b.reglerDebits(null);
        await emissionRefusee(facture.id, REFUS.debitsNonRenseigne, 'réglage non renseigné');
        const horsAffaireVide = await b.factureHorsAffaire();
        await b.emise(horsAffaireVide.id);
        assert.equal((await b.facture(horsAffaireVide.id)).optionDebitsEmission, 'NON_RENSEIGNE', 'autre origine : réglage vide copié « non renseigné » sans refus (FE-2a-2, critère 5)');
        await b.reglerDebits(false);
        await b.emise(facture.id);
        assert.equal((await b.facture(facture.id)).optionDebitsEmission, 'NON');
        const pdf = await b.pdf(facture.id);
        assert.doesNotMatch(pdf, /débits/i, 'aucune mention des débits');
        await b.reglerDebits(true);
        assert.equal((await b.facture(facture.id)).optionDebitsEmission, 'NON', 'copie figée');
        assert.equal(await b.pdf(facture.id), pdf, 'PDF inchangé');
        await b.reglerDebits(null);
        assert.equal((await b.facture(factureOui.id)).optionDebitsEmission, 'OUI', 'copie « Oui » figée après le réglage vidé');
        assert.equal(await b.pdf(factureOui.id), pdfOui, 'PDF de la facture « Oui » inchangé');
      } finally {
        await b.reglerDebits(false);
      }
    });

    // Lot FE-2a-2 (cadrage v3 du 12-12-2026, § 3.3 : « les données de la société copiées (option pour les débits, moyen de
    // paiement, IBAN, BIC) sont lues sous le verrou partagé de CompanySettings, pris une fois au début de l'émission, avant
    // controlerEtFigerEcheance, pour que l'identité, le paiement et l'option portent sur le même état ; l'ordre des refus actuels
    // ne change pas » ; note N5 du contrôle de cohérence en mode 1). Une transaction de test tient la société (FOR UPDATE) et y
    // passe l'option à « Oui » ; l'émission d'un brouillon d'échéance, lancée alors, attend ce verrou ; la transaction validée,
    // l'émission lit « Oui » et la copie `OUI` (K-1b Q5 C, lot CR-S1 : « Oui » n'est plus refusé ; ce test, qui attendait le refus
    // 409, est inversé). Seule la facture d'échéance lit l'option avant l'identité figée : copies-identite-emission.test.mjs prouve
    // l'attente pour les autres origines. Écarte le verrou pris après le contrôle de l'option (l'émission lirait « Non », l'état
    // validé d'avant, et serait émise `NON` sous une identité copiée après le passage à « Oui »).
    test('FE-2a-2 § 3.3 : l’émission d’une facture d’échéance attend le verrou de la société avant de lire l’option pour les débits ; « Oui » validé pendant l’attente est copié OUI', async () => {
      const { facture } = await brouillonTrimestre();
      try {
        await b.reglerDebits(false);
        const sequence = await b.sequence(annee());
        const tenu = await tenirVerrou(b.prisma, async (tx) => {
          await tx.$queryRaw`SELECT 1 FROM "CompanySettings" WHERE "id" = 'singleton' FOR UPDATE`;
          await tx.$executeRaw`UPDATE "CompanySettings" SET "optionDebits" = true WHERE "id" = 'singleton'`;
        }, { contexte: 'société tenue, option « Oui »' });
        let fini = false;
        const reponse = Promise.resolve(b.emettre(facture.id)).finally(() => { fini = true; });
        let attend;
        try {
          attend = await attendreArbre(b.prisma, tenu.pid, { fini: () => fini });
        } finally {
          tenu.liberer();
          await tenu.fin;
        }
        const res = await reponse;
        assert.ok(attend, 'l’émission attend le verrou de la société');
        assert.equal(res.status, 200, JSON.stringify(res.body));
        const f = await b.facture(facture.id);
        assert.deepEqual([f.statut, f.optionDebitsEmission], ['EMISE', 'OUI'], 'émise, avec l’option validée pendant l’attente');
        assert.equal(await b.sequence(annee()), sequence + 1, 'un numéro consommé');
      } finally {
        await b.reglerDebits(false);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Droits, périmètre de l'assistante technique et journal (critères 8 et 9 ; § 3.2.4 et § 3.2.7).
    // ------------------------------------------------------------------------------------------------------------------

    // Critère 8 : deux comptes d'assistante technique (périmètre du poste, non nominatif) : le brouillon créé par l'une est lu
    // (journal), modifié et émis par l'autre ; un brouillon créé par l'administration leur répond 404 (modification, émission,
    // journal), sans écriture. Le journal de la facture, lu par `GET /api/factures/:id/journal`, porte la création, la
    // modification et l'émission, sans montant dans les détails de K-1b. Écarte un périmètre filtré sur l'auteur (mutant de la v3),
    // une assistante technique qui verrait le brouillon de l'administration.
    test('périmètre du poste : le brouillon d’une assistante technique est lu, modifié et émis par l’autre ; celui de l’administration leur répond 404 ; journal de la facture', async () => {
      const { contrat: contratAT, facture } = await brouillonTrimestre(b.par('AT'));
      const journalAvant = await b.journal(facture.id, b.par('AT2'));
      assert.deepEqual(journalAvant.map((j) => j.action), ['CREATION_BROUILLON']);
      await b.ok(b.modifierBrouillon(facture.id, { datePrestation: '29-06-2025' }, b.par('AT2')));
      await b.emise(facture.id, b.par('AT2'));
      const journal = await b.journal(facture.id, b.par('AT'));
      assert.deepEqual(journal.map((j) => j.action).sort(), ['CREATION_BROUILLON', 'EMISSION', 'MODIFICATION_BROUILLON_ECHEANCE']);
      for (const j of journal.filter((x) => x.action !== 'EMISSION')) assert.doesNotMatch(j.detail, /€/, `${j.action} : aucun montant`);
      assert.deepEqual((await b.journal(facture.id, b.par('AD'))).map((j) => [j.action, j.detail]), journal.map((j) => [j.action, j.detail]), 'même journal pour l’administration');
      const { contrat: contratAdmin, facture: admin } = await brouillonTrimestre(b.par('AD'));
      // Échéancier (v3, § 3.2.9 : « échéancier sans numéro hors périmètre ») : l'assistante technique voit le statut de la période,
      // sans la facture de l'administration ; l'administration voit la facture, puis son numéro après l'émission.
      const vuPar = async (code) => (await b.echeancier(contratAdmin.id, b.par(code))).periodes.find((p) => p.debut === '2025-04-01');
      assert.deepEqual([(await vuPar('AT')).statutFacturation, (await vuPar('AT')).facture], ['BROUILLON', null]);
      assert.deepEqual([(await vuPar('AD')).statutFacturation, (await vuPar('AD')).facture?.id, (await vuPar('AD')).facture?.numero], ['BROUILLON', admin.id, null]);
      // Aperçu (cadrage v4.1, § 3.2.4, choix par défaut 2) : même règle que l'échéancier. L'assistante technique y lit le statut de
      // la période et l'alerte « déjà facturée », jamais la facture de l'administration ; l'administration la lit. Audit des droits
      // de #821, T1 : écarte un aperçu qui rendrait la facture non annulée de la période sans filtrer le périmètre du lecteur.
      const apercuPar = (code) => b.ok(b.apercu(contratAdmin.id, '2025-04-01', b.par(code)));
      for (const code of ['AT', 'AT2']) {
        const ap = await apercuPar(code);
        assert.deepEqual([ap.statutFacturation, ap.facture, ap.alertes.some((a) => a.code === 'DEJA_FACTUREE')], ['BROUILLON', null, true], `${code} : aperçu sans la facture de l’administration`);
        assert.ok(!JSON.stringify(ap).includes(admin.id), `${code} : aucun identifiant de la facture de l’administration dans l’aperçu`);
      }
      assert.equal((await apercuPar('AD')).facture?.id, admin.id, 'administration : aperçu avec la facture de la période');
      for (const code of ['AT', 'AT2']) {
        await b.refuse(() => b.modifierBrouillon(admin.id, { datePrestation: '29-06-2025' }, b.par(code)), 404, REFUS.factureIntrouvable, `${code} : modification du brouillon de l’administration`);
        await b.refuse(() => b.emettre(admin.id, b.par(code)), 404, REFUS.factureIntrouvable, `${code} : émission du brouillon de l’administration`);
        const lu = await b.appeler('get', `/factures/${admin.id}/journal`, undefined, b.par(code));
        assert.equal(lu.status, 404, `${code} : journal du brouillon de l’administration`);
      }
      const emiseAdmin = await b.emise(admin.id, b.par('AD'));
      assert.deepEqual([(await vuPar('AT2')).statutFacturation, (await vuPar('AT2')).facture], ['FACTUREE', null], 'assistante technique : « Facturée », sans numéro');
      // T1 (suite) : ni le numéro ni l'identifiant de la facture émise par l'administration, dans l'aperçu ou l'échéancier entiers.
      for (const code of ['AT', 'AT2']) {
        const ap = await apercuPar(code);
        assert.deepEqual([ap.statutFacturation, ap.facture], ['FACTUREE', null], `${code} : aperçu « Facturée », sans la facture`);
        for (const [quoi, corps] of [['aperçu', ap], ['échéancier', await b.echeancier(contratAdmin.id, b.par(code))]]) {
          const texte = JSON.stringify(corps);
          assert.ok(!texte.includes(emiseAdmin.numero) && !texte.includes(admin.id), `${code} : ${quoi} sans le numéro ni l’identifiant de la facture de l’administration`);
        }
      }
      assert.equal((await apercuPar('DIR')).facture?.numero, emiseAdmin.numero, 'directeur : aperçu avec le numéro');
      assert.deepEqual([(await vuPar('DIR')).statutFacturation, (await vuPar('DIR')).facture?.numero], ['FACTUREE', emiseAdmin.numero]);
      const vuDuPoste = (await b.echeancier(contratAT.id, b.par('AT2'))).periodes.find((p) => p.debut === '2025-04-01');
      assert.deepEqual([vuDuPoste.statutFacturation, vuDuPoste.facture?.id], ['FACTUREE', facture.id], 'facture du poste : visible de l’autre assistante technique');
    });

    // Audit des droits de #821, T2 : l'émission et la modification du brouillon prennent le verrou de ligne de la facture avant
    // toute lecture (factures/routes.ts, contratsRecurrents/facturation.ts) ; chacune attend donc la transaction qui tient cette
    // ligne `FOR UPDATE`, puis aboutit une fois la ligne libérée. Écarte un verrou retiré de l'une ou de l'autre route : une date
    // modifiée pourrait sinon se valider entre le contrôle de chronologie de l'émission et le passage à EMISE.
    test('verrou : la modification du brouillon et l’émission attendent la transaction qui tient la ligne de la facture, puis aboutissent', async () => {
      const { facture } = await brouillonTrimestre();
      const verrou = 'FROM "Facture" WHERE "id" = \\$1 FOR UPDATE';
      for (const [quoi, appel] of [
        ['modification du brouillon', () => b.modifierBrouillon(facture.id, { datePrestation: '29-06-2025' })],
        ['émission', () => b.emettre(facture.id)],
      ]) {
        const tenu = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT "id" FROM "Facture" WHERE "id" = ${facture.id} FOR UPDATE`, { contexte: quoi });
        let fini = false;
        const reponse = Promise.resolve(appel()).finally(() => { fini = true; });
        let attend;
        try {
          attend = await attendreArbre(b.prisma, tenu.pid, { fini: () => fini, requete: verrou });
        } finally {
          tenu.liberer();
          await tenu.fin;
        }
        const res = await reponse;
        assert.ok(attend, `${quoi} : attend le verrou de la ligne de la facture, pris par sa première requête`);
        assert.equal(res.status, 200, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      }
      assert.equal((await b.facture(facture.id)).statut, 'EMISE');
    });

    // Modification du brouillon : administration (directeur compris) admise ; les sept autres types 403 au message de la garde,
    // facture existante ou non ; sans session, jeton invalide ou clé d'intégration : 401 ; aucune route /api/v1. Sans écriture.
    test('droits de la modification du brouillon : administration admise, sept autres types 403, sans session ou clé d’intégration 401, sans écriture ; aucune route /api/v1', async () => {
      const { facture } = await brouillonTrimestre();
      const jours = ['26-06-2025', '27-06-2025', '28-06-2025', '29-06-2025'];
      for (const [i, code] of ADMINISTRATION.entries()) await b.ok(b.modifierBrouillon(facture.id, { datePrestation: jours[i] }, b.par(code)));
      for (const code of AUTRES_TYPES) {
        for (const id of [facture.id, randomUUID()]) await b.refuse(() => b.modifierBrouillon(id, { datePrestation: '30-06-2025' }, b.par(code)), 403, REFUS.garde, `${code}`);
      }
      const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
      const cle = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé brouillon ${b.suffixe()}`, scopes }), 201);
      await b.refuse(() => b.modifierBrouillon(facture.id, { datePrestation: '30-06-2025' }, null), 401, REFUS.authentification, 'sans session');
      await b.refuse(() => b.modifierBrouillon(facture.id, { datePrestation: '30-06-2025' }, b.entete(cle.apiKey)), 401, REFUS.session, 'clé d’intégration');
      for (const chemin of ['brouillon', 'brouillon-echeance']) {
        const v1 = await b.request(b.app).patch(`/api/v1/factures/${facture.id}/${chemin}`).set(b.entete(cle.apiKey)).send({ datePrestation: '30-06-2025' });
        assert.equal(v1.status, 404, `aucune route /api/v1 (${chemin})`);
      }
      assert.equal((await b.facture(facture.id)).datePrestation, '2025-06-29');
    });

    // Critère 14, dernier point, et v3 § 3.3 : l'émission d'une facture d'échéance avec tout en ordre écrit l'entrée `EMISSION`
    // inchangée (numéro, version légale, identité de l'émetteur) ; l'escompte, les débits et la concordance n'ajoutent aucune entrée.
    test('émission : entrée EMISSION inchangée au journal ; mentions légales et escompte de la version publiée imprimés', async () => {
      const { facture } = await brouillonTrimestre();
      const emise = await b.emise(facture.id);
      const journal = await b.journalEnBase(facture.id);
      assert.deepEqual(journal.map((j) => j.action), ['CREATION_BROUILLON', 'EMISSION']);
      assert.match(journal[1].detail, new RegExp(`^Numéro ${emise.numero}, version légale ${b.mentions.id}, identité de l’émetteur [0-9a-f-]{36}$`));
      const texte = await b.pdf(facture.id);
      assert.ok(texte.includes(aplatir(TEXTES.escompte(ESCOMPTE))), 'escompte de la version publiée');
      assert.ok(texte.includes(aplatir(TEXTES.periodeCouverte('01-04-2025', '30-06-2025'))) && texte.includes(aplatir(TEXTES.datePrestation('30-06-2025'))));
    });
  });
}
