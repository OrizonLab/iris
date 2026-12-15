// Lot (k), sous-lot K-1b-1 : facture d'une échéance d'un contrat récurrent — gardes du registre (cadrage K-1b v4.1 du
// 11-12-2026, § 3.2.4 « Gardes du registre » et § 3.2.9 « Registre » ; v3 du 05-12-2026, § 3.2.4 et § 3.2.9, fichier du
// registre, pour les cas inchangés ; critère 12 de la v4.1 ; note N15 du contrôle de cohérence de mode 1 sur la v4).
//
// Décisions et options appliquées :
//  - K-1b Q3 : depuis le lot CR-S3, réponse A de Nelson du 13-12-2026 (« Q3: A » ; règle « une ligne et une période, une seule
//    facture ») ; une ligne s'ajoute au plus tôt le **premier jour de la dernière période** qui porte une échéance facturée non
//    annulée (lecture restrictive de A, choix C4 du cadrage CR-S3, à confirmer), sa part de cette période se facturant par une
//    facture complémentaire (contrats-recurrents-facture-complementaire.test.mjs). Avant CR-S3, sans réponse : option C (borne au
//    lendemain de la fin du **bloc civil** de cette période, correctif R1 de la v3 et borne corrigée de la v4) ; les cas 1 à 4
//    de cette borne sont inversés ou adaptés à la nouvelle (N13 du contrôle du cadrage CR-S3), et l'index d'une seule facture
//    par période, retiré par la migration 20261215210000, ne refuse plus une seconde facture (cas 3) ;
//  - K-1b Q6 b, sans réponse : option A (le contrat ne se modifie plus dès qu'une facture d'échéance existe, brouillon compris,
//    même annulée depuis) ; K-1b Q6 c : l'annulation du contrat attend l'avoir total de chaque facture d'échéance ;
//  - clôture d'une ligne : pas avant la fin de sa dernière échéance facturée (cas de −50,00 € montré à Nelson, K-1b Q6 b) ;
//    après l'avoir total, la période se refacture au prorata (règle de Nelson du 05-12-2026 : « Une période incomplète […] est
//    au prorata des jours de cette période, jamais des jours de l'année. »).
//
// Chaque garde est éprouvée à l'API (409, message exact, rien d'écrit) et en base (écriture SQL directe dans une transaction
// annulée), avec un témoin : la même écriture SQL, sur la borne admise ou sur un contrat sans facture, passe ; le refus vient
// donc de la garde, et non d'une autre contrainte. Les cas datés de 2027 dans la v3 sont transposés en 2025 (§ 3.2.9,
// « Préalables communs » : aucune date future). Fichier propre au lot, avec sa base jetable ; sans TEST_DATABASE_URL, il
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { REFUS, banc, centimes, randomUUID } from './aides/facture-echeance.mjs';

const TITRE = 'Lot K-1b-1 : facture d’une échéance d’un contrat récurrent — gardes du registre (ajout et clôture de ligne, modification, annulation, immuabilité, cohérence en base) (cadrage v4.1)';

const ABO = (periodicite, tauxRemise = null, extra = {}) => ({ type: 'ABONNEMENT', periodiciteFacturationMois: periodicite, terme: 'A_ECHOIR', tauxRemise, ...extra });
const ligne = (designation, prix, extra = {}) => ({ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: prix, periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025', ...extra });
const finDuMois = (jour) => { const [a, m] = jour.split('-').map(Number); return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10); };

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('registre');

    // Insertion SQL directe d'une ligne de contrat (forme de contrats-recurrents-remises.test.mjs, `insererLigne`).
    const insererLigne = (contratId, dateDebut, valeurs = {}) => {
      const l = {
        id: randomUUID(), contratRecurrentId: contratId, ordre: 50, designation: 'TEST Ligne SQL registre', nature: 'PRESTATION', quantite: '1.000', prixUnitaireHt: '100.00',
        periodePrix: 'MOIS', prixPeriodeHt: null, tauxTva: '20', dateDebut: `${dateDebut}T00:00:00.000Z`, dateFin: null, createdById: b.secours.id, ...valeurs,
      };
      const colonnes = Object.keys(l);
      return [`INSERT INTO "ContratRecurrentLigne" (${colonnes.map((c) => `"${c}"`).join(', ')}) VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')})`, colonnes.map((c) => l[c])];
    };
    const sql = (texte, valeurs = []) => [texte, valeurs];
    // Refus d'une écriture SQL directe et témoin admis : l'écart entre les deux tient à la seule valeur éprouvée.
    const refusSql = async (requete, quoi) => {
      const erreur = await b.essaiSql([requete]);
      assert.ok(erreur, `${quoi} : l’écriture SQL directe devait être refusée`);
      return erreur;
    };
    const admisSql = async (requete, quoi) => assert.equal(await b.essaiSql([requete]), null, `${quoi} : témoin admis en SQL direct`);
    const contratMensuel = (designation, extra = {}) => b.creerContrat({ ...ABO(1), lignes: [ligne(designation, '100')], ...extra });
    const facturerEtEmettre = async (contratId, debut) => {
      const f = await b.facturer(contratId, debut);
      await b.emise(f.id);
      return f;
    };

    // ------------------------------------------------------------------------------------------------------------------
    // Ajout d'une ligne (K-1b Q3 A, lot CR-S3 ; borne restrictive C4 : premier jour de la dernière période facturée).
    // ------------------------------------------------------------------------------------------------------------------

    // Cas 1 (inversé par CR-S3 ; v3, R1, cas 1 transposé) : abonnement mensuel depuis le 01-01-2025 ; janvier, février et mars
    // facturés et émis ; avoir total de janvier. La borne est le 01-03-2025, premier jour de mars, dernière période facturée : une
    // ligne au 10-01-2025, puis au 28-02-2025 (veille de la borne), est refusée à l'API (409, message N5 du contrôle du cadrage)
    // et en SQL direct (message de la base) ; au 01-03-2025, elle est admise (témoin SQL). Puis l'avoir total de mars : la borne
    // recule au 01-02-2025 (mars libéré ne compte plus) ; le 31-01-2025 est refusé, au message du 01-02-2025, et le 01-02-2025
    // admis (SQL et API). Écarte : une garde qui ne lirait que la période de la date de début (janvier, libérée par l'avoir) ;
    // une borne stricte (le 01-03 refusé, « <= » pour « < ») ou décalée d'un jour (le 28-02 admis) ; l'ancienne borne de
    // l'option C (01-04, lendemain de la fin du bloc de mars : le 01-03 refusé) ; une échéance annulée qui compterait encore
    // (le 01-02 refusé après l'avoir de mars) ; une borne lue sur la plus ancienne période (01-02 dès le début).
    test('ajout d’une ligne, cas 1 : après l’avoir total de janvier, une ligne au 10-01-2025 ou au 28-02-2025 est refusée (API et SQL) ; au 01-03-2025, premier jour de mars facturé, admise ; après l’avoir de mars, la borne recule au 01-02-2025', async () => {
      const contrat = await contratMensuel('TEST R1 cas 1');
      const janvier = await facturerEtEmettre(contrat.id, '2025-01-01');
      await facturerEtEmettre(contrat.id, '2025-02-01');
      const mars = await facturerEtEmettre(contrat.id, '2025-03-01');
      await b.ok(b.avoirTotal(janvier.id));
      for (const jour of ['10-01-2025', '28-02-2025']) {
        await b.refuse(() => b.ajouterLigne(contrat.id, ligne('TEST R1 ajout', '50', { dateDebut: jour })), 409, REFUS.ligneAvantFacture('01-03-2025'), `ligne au ${jour}`);
        const erreur = await refusSql(insererLigne(contrat.id, jour.split('-').reverse().join('-')), `ligne au ${jour}`);
        assert.deepEqual([erreur.code, erreur.message], ['23514', REFUS.ligneAvantFactureBase('01-03-2025')], `ligne au ${jour} : refus de la garde en base`);
      }
      await admisSql(insererLigne(contrat.id, '2025-03-01'), 'ligne au 01-03-2025');
      await b.ok(b.avoirTotal(mars.id));
      await b.refuse(() => b.ajouterLigne(contrat.id, ligne('TEST R1 ajout', '50', { dateDebut: '31-01-2025' })), 409, REFUS.ligneAvantFacture('01-02-2025'), 'ligne au 31-01-2025 après l’avoir de mars');
      const erreur = await refusSql(insererLigne(contrat.id, '2025-01-31'), 'ligne au 31-01-2025 après l’avoir de mars');
      assert.equal(erreur.message, REFUS.ligneAvantFactureBase('01-02-2025'));
      await admisSql(insererLigne(contrat.id, '2025-02-01'), 'ligne au 01-02-2025 après l’avoir de mars');
      const admise = await b.ok(b.ajouterLigne(contrat.id, ligne('TEST R1 ajout', '50', { dateDebut: '01-02-2025' })), 201);
      assert.equal(admise.dateDebut.slice(0, 10), '2025-02-01');
    });

    // Cas 2 (adapté par CR-S3 ; v3, R1, cas 2 transposé) : mars facturé avant janvier (brouillons) ; la borne est le premier jour
    // de mars, période facturée la plus tardive, et non celui de la dernière facture créée (janvier) : une ligne au 10-01-2025,
    // au 15-02-2025 ou au 28-02-2025 est refusée (API ; SQL pour le 15-02) ; au 01-03-2025, admise (SQL). Écarte une borne lue sur
    // la dernière facture créée (01-01 : le 10-01 admis), ou sur la période de la date de début.
    test('ajout d’une ligne, cas 2 : mars facturé avant janvier, une ligne au 10-01-2025, au 15-02-2025 ou au 28-02-2025 est refusée ; au 01-03-2025, admise', async () => {
      const contrat = await contratMensuel('TEST R1 cas 2');
      await b.facturer(contrat.id, '2025-03-01');
      await b.facturer(contrat.id, '2025-01-01');
      for (const jour of ['10-01-2025', '15-02-2025', '28-02-2025']) {
        await b.refuse(() => b.ajouterLigne(contrat.id, ligne('TEST R1 désordre', '50', { dateDebut: jour })), 409, REFUS.ligneAvantFacture('01-03-2025'), `ligne au ${jour}`);
      }
      await refusSql(insererLigne(contrat.id, '2025-02-15'), 'ligne au 15-02-2025');
      await admisSql(insererLigne(contrat.id, '2025-03-01'), 'ligne au 01-03-2025');
    });

    // Cas 3 (inversé par CR-S3 ; v3, R1, cas 3 transposé) : la règle « une ligne et une période, une seule facture » remplace
    // « une période, une facture ». L'index unique de `Facture` (`Facture_echeance_contrat_recurrent_unique`) est retiré par la
    // migration 20261215210000 ; une seconde facture non annulée pour une période déjà facturée, portant l'échéance d'une autre
    // ligne du contrat, insérée en SQL direct et complète, passe désormais toutes les contraintes, différées comprises (c'est la
    // facture complémentaire) ; la même, portant l'échéance de la ligne déjà facturée dans la période, est refusée par l'index du
    // registre (23505, `EcheanceFacturee_ligne_periode_unique`). Témoin : juin, période non facturée, admis. Écarte un index de
    // `Facture` resté en place (la facture complémentaire refusée), et un registre sans index (la même ligne facturée deux fois).
    test('ajout d’une ligne, cas 3 : seconde facture d’une période facturée, sur une autre ligne, admise en SQL (index de Facture retiré) ; sur la même ligne, refusée par l’index du registre ; témoin admis pour une autre période', async () => {
      const contrat = await b.creerContrat({ ...ABO(1), lignes: [ligne('TEST R1 cas 3 L1', '100'), ligne('TEST R1 cas 3 L2', '100', { dateDebut: '01-05-2025' })] });
      const avril = await b.facturer(contrat.id, '2025-04-01');
      assert.equal((await b.echeancesDeFacture(avril.id)).length, 1, 'avril ne porte que la première ligne');
      const index = (await b.sql.query(`SELECT indexname, indexdef FROM pg_indexes WHERE tablename IN ('Facture', 'EcheanceFacturee') AND indexname IN ('Facture_echeance_contrat_recurrent_unique', 'EcheanceFacturee_ligne_periode_unique')`)).rows;
      assert.deepEqual(index.map((i) => i.indexname), ['EcheanceFacturee_ligne_periode_unique'], 'index d’une facture par période retiré, index du registre en place');
      assert.match(index[0].indexdef, /UNIQUE INDEX .*\("contratRecurrentLigneId", "periodeDebut"\) WHERE \(NOT annulee\)/, `définition de l’index du registre : ${index[0].indexdef}`);
      assert.equal(await b.essaiSql(factureSql({ contratId: contrat.id, ligneId: contrat.lignes[1].id, echeanceDebut: '2025-04-01', debut: '2025-04-01' }), { immediat: true }), null, 'autre ligne, même période : admise');
      const doublon = await b.essaiSql(factureSql({ contratId: contrat.id, ligneId: contrat.lignes[0].id, echeanceDebut: '2025-04-01', debut: '2025-04-01' }), { immediat: true });
      assert.equal(doublon?.code, '23505', JSON.stringify(doublon));
      assert.match(doublon.constraint ?? doublon.message, /EcheanceFacturee_ligne_periode_unique/);
      assert.equal(await b.essaiSql(factureSql({ contratId: contrat.id, ligneId: contrat.lignes[1].id, echeanceDebut: '2025-06-01' }), { immediat: true }), null, 'témoin : juin, période non facturée');
    });

    // Cas 4 (inversé par CR-S3, B1 du contrôle de son cadrage ; critère 12 et borne corrigée de la v4) : trimestriel à 3 %, une
    // ligne close au 20-05-2025 ; le trimestre, tronqué du 01-04 au 20-05, est facturé et émis. La borne n'est plus la fin du bloc
    // civil (30-06) mais le premier jour du trimestre (01-04) : une ligne au 31-03-2025 est refusée (API et SQL) ; au 21-05-2025,
    // elle est admise (API et témoin SQL), sa part du trimestre se facturant par une facture complémentaire (éprouvée dans
    // contrats-recurrents-facture-complementaire.test.mjs). La facture d'origine garde sa période (01-04 au 20-05) et son montant
    // (100 × (1 + 20/31) × 0,97 = 159,5806… → 159,58 € HT, cas 5 de #790) ; l'échéancier ne montre aucun écart de concordance ; la
    // facture du 3e trimestre passe et porte la seule ligne ouverte, entière : 3 × 100 × 0,97 = 291,00 € HT (et non 159,58 + 291,
    // ni la ligne close refacturée). Écarte : l'ancienne borne du bloc civil (21-05 refusé) ; une borne sur la fin de la période
    // facturée (le 31-03… admis, lecture de la v4.1) ; une concordance qui comparerait la fin de la période (3e trimestre refusé).
    test('borne de l’ajout : trimestre tronqué au 20-05-2025 facturé ; ligne au 31-03-2025 refusée (API et SQL), au 21-05-2025 admise (plus de borne au bloc civil) ; la facture d’origine est inchangée et la concordance passe au trimestre suivant', async () => {
      const contrat = await b.creerContrat({ ...ABO(3, '3'), lignes: [ligne('TEST Borne L1', '100')] });
      await b.ok(b.cloturerLigne(contrat.id, contrat.lignes[0].id, '20-05-2025'));
      const t2 = await facturerEtEmettre(contrat.id, '2025-04-01');
      assert.deepEqual([(await b.facture(t2.id)).periodeDebut, (await b.facture(t2.id)).periodeFin], ['2025-04-01', '2025-05-20']);
      await b.refuse(() => b.ajouterLigne(contrat.id, ligne('TEST Borne ajout', '100', { dateDebut: '31-03-2025' })), 409, REFUS.ligneAvantFacture('01-04-2025'), 'ligne au 31-03-2025');
      const erreur = await refusSql(insererLigne(contrat.id, '2025-03-31'), 'ligne au 31-03-2025');
      assert.equal(erreur.message, REFUS.ligneAvantFactureBase('01-04-2025'));
      for (const jour of ['2025-04-01', '2025-05-21', '2025-06-30']) await admisSql(insererLigne(contrat.id, jour), `ligne au ${jour}`);
      const l2 = await b.ok(b.ajouterLigne(contrat.id, ligne('TEST Borne L2', '100', { dateDebut: '21-05-2025' })), 201);
      assert.equal(l2.dateDebut.slice(0, 10), '2025-05-21');
      const echeancier = await b.echeancier(contrat.id);
      assert.equal(echeancier.ecartConcordance, null);
      const f = await b.facture(t2.id);
      assert.deepEqual([f.periodeDebut, f.periodeFin, centimes(f.totalHt)], ['2025-04-01', '2025-05-20', 15958n], 'facture d’origine inchangée');
      const t3 = await b.facturer(contrat.id, '2025-07-01');
      assert.equal(centimes((await b.facture(t3.id)).totalHt), 29100n);
      assert.deepEqual((await b.lignesFacture(t3.id)).map((l) => l.designation), ['TEST Borne L2 du 01-07-2025 au 30-09-2025']);
    });

    // Lot CR-S3 (N4 du contrôle de son cadrage) : la fonction SQL `fin_bloc_civil(date, int)`, qui ne servait qu'à la borne de
    // l'option C, est retirée par la migration 20261215210000 (son appel échoue, 42883) ; la garde de l'ajout ne s'en sert plus.
    // `blocCivil` (echeancier.ts), qui reste, est toujours comparé au témoin dans contrats-recurrents-facture-echeance-calcul.test.mjs.
    // Écarte une fonction laissée en place, et une garde qui l'appellerait encore (l'ajout d'une ligne échouerait).
    test('fin_bloc_civil retirée de la base (CR-S3) : aucune fonction de ce nom, son appel échoue ; la garde de l’ajout ne l’appelle plus', async () => {
      const { rows } = await b.sql.query(`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'fin_bloc_civil'`);
      assert.equal(rows[0].n, 0, 'fonction fin_bloc_civil absente');
      await assert.rejects(b.sql.query(`SELECT fin_bloc_civil('2025-05-20'::date, 3)`), (e) => e.code === '42883');
      const { rows: [garde] } = await b.sql.query(`SELECT pg_get_functiondef(p.oid) AS def FROM pg_proc p WHERE proname = 'garder_ligne_contrat_recurrent_facturee'`);
      assert.ok(garde, 'garde de l’ajout présente');
      assert.doesNotMatch(garde.def, /fin_bloc_civil/);
      assert.match(garde.def, /max\(e\."periodeDebut"\)/);
    });

    // N15 du contrôle de cohérence : deux lignes, l'une close à la fin de la dernière période facturée (31-03-2025, admise : pas
    // avant la fin de sa dernière échéance) ; la facture d'avril passe la concordance et ne porte que l'autre ligne (100,00 € HT ;
    // écarte 200,00 €, ligne close encore facturée), mars restant à 200,00 € HT.
    test('concordance après la clôture d’une ligne à la fin de la dernière période facturée : la facture suivante passe et ne porte que l’autre ligne', async () => {
      const contrat = await b.creerContrat({ ...ABO(1), lignes: [ligne('TEST N15 L1', '100'), ligne('TEST N15 L2', '100')] });
      const mars = await facturerEtEmettre(contrat.id, '2025-03-01');
      await b.ok(b.cloturerLigne(contrat.id, contrat.lignes[1].id, '31-03-2025'));
      const avril = await b.facturer(contrat.id, '2025-04-01');
      await b.emise(avril.id);
      assert.equal(centimes((await b.facture(avril.id)).totalHt), 10000n);
      assert.deepEqual((await b.lignesFacture(avril.id)).map((l) => l.designation), ['TEST N15 L1 du 01-04-2025 au 30-04-2025']);
      assert.equal(centimes((await b.facture(mars.id)).totalHt), 20000n);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Clôture d'une ligne (v3, § 3.2.4, inchangée).
    // ------------------------------------------------------------------------------------------------------------------

    // Mensuel à 100 € : après la facture de juin, la clôture au 15-06-2025 ou au 29-06-2025 est refusée, à l'API (« facturée
    // jusqu'au 30-06-2025 ») et en SQL direct ; au 30-06-2025, admise. Sur un second contrat, après l'avoir total de juin, la
    // clôture au 15-06-2025 est admise et juin se refacture au prorata des jours du mois : 100 × 15 / 30 = 50,00 € HT. Écarte :
    // −50,00 € (le montant négatif montré à Nelson) ; 49,32 € (prorata des jours de l'année, 1 200 × 15 / 365, interdit par la
    // règle du 05-12-2026) ; 100,00 € (mois entier) ; une borne stricte (29-06 admis) ou lue sur la période (30-06 refusé).
    test('clôture d’une ligne : refusée avant la fin de sa dernière échéance facturée (API et SQL), admise le dernier jour ; après l’avoir total, admise et juin refacturé 50,00 € HT', async () => {
      const contrat = await contratMensuel('TEST Clôture 1');
      await b.facturer(contrat.id, '2025-06-01');
      const ligneId = contrat.lignes[0].id;
      for (const jour of ['15-06-2025', '29-06-2025']) {
        await b.refuse(() => b.cloturerLigne(contrat.id, ligneId, jour), 409, REFUS.clotureAvantFacture('30-06-2025'), `clôture au ${jour}`);
        await refusSql(sql('UPDATE "ContratRecurrentLigne" SET "dateFin" = $1::timestamp WHERE "id" = $2', [jour.split('-').reverse().join('-'), ligneId]), `clôture au ${jour}`);
      }
      await admisSql(sql('UPDATE "ContratRecurrentLigne" SET "dateFin" = \'2025-06-30\'::timestamp WHERE "id" = $1', [ligneId]), 'clôture au 30-06-2025');
      await b.ok(b.cloturerLigne(contrat.id, ligneId, '30-06-2025'));

      const autre = await contratMensuel('TEST Clôture 2');
      const juin = await facturerEtEmettre(autre.id, '2025-06-01');
      await b.refuse(() => b.cloturerLigne(autre.id, autre.lignes[0].id, '15-06-2025'), 409, REFUS.clotureAvantFacture('30-06-2025'), 'clôture avant l’avoir');
      await b.ok(b.avoirTotal(juin.id));
      await b.ok(b.cloturerLigne(autre.id, autre.lignes[0].id, '15-06-2025'));
      const refaite = await b.facturer(autre.id, '2025-06-01');
      assert.equal(centimes((await b.facture(refaite.id)).totalHt), 5000n, 'juin au prorata : 50,00 € HT');
      assert.deepEqual((await b.lignesFacture(refaite.id)).map((l) => l.designation), ['TEST Clôture 2 du 01-06-2025 au 15-06-2025']);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Modification et annulation du contrat (K-1b Q6 b, option A ; K-1b Q6 c).
    // ------------------------------------------------------------------------------------------------------------------

    // Option A de K-1b Q6 b : la modification du contrat est refusée (409, sans écriture ; en SQL direct, pour le libellé, la date
    // de signature, la périodicité et la remise) avec un brouillon d'échéance, avec une facture émise, et avec une facture émise
    // puis annulée par son avoir total ; elle est admise sur un contrat sans facture (API et témoin SQL). Écarte une garde qui ne
    // compterait que les factures non annulées (option B, mutant de la v3) ou que les factures émises (brouillon ignoré).
    test('modification du contrat refusée avec un brouillon, une facture émise ou une facture émise puis annulée (API et SQL) ; admise sans facture', async () => {
      const colonnes = [['libelle', 'TEST libellé SQL'], ['dateSignature', '2025-01-02T00:00:00.000Z'], ['periodiciteFacturationMois', 6], ['tauxRemise', '2']];
      const essais = async (contratId, quoi, admis) => {
        for (const [colonne, valeur] of colonnes) {
          const requete = sql(`UPDATE "ContratRecurrent" SET "${colonne}" = $1 WHERE "id" = $2`, [valeur, contratId]);
          if (admis) await admisSql(requete, `${quoi} : ${colonne}`);
          else await refusSql(requete, `${quoi} : ${colonne}`);
        }
      };
      const nouveau = () => b.creerContrat({ ...ABO(3, '3'), lignes: [ligne('TEST Modif', '100')] });
      const sansFacture = await nouveau();
      await essais(sansFacture.id, 'sans facture', true);
      const brouillon = await nouveau();
      await b.facturer(brouillon.id, '2025-04-01');
      const emise = await nouveau();
      await facturerEtEmettre(emise.id, '2025-04-01');
      const annulee = await nouveau();
      const fa = await facturerEtEmettre(annulee.id, '2025-04-01');
      await b.ok(b.avoirTotal(fa.id));
      for (const [contrat, quoi] of [[brouillon, 'brouillon'], [emise, 'facture émise'], [annulee, 'facture émise puis annulée']]) {
        await b.refuse(() => b.modifierContrat(contrat.id, { libelle: `TEST nouveau libellé ${b.suffixe()}` }), 409, REFUS.contratFacture, `${quoi} : libellé`);
        await b.refuse(() => b.modifierContrat(contrat.id, { dateSignature: '02-01-2025' }), 409, REFUS.contratFacture, `${quoi} : date de signature`);
        await essais(contrat.id, quoi, false);
      }
      const modifie = await b.ok(b.modifierContrat(sansFacture.id, { libelle: `TEST libellé modifié ${b.suffixe()}` }));
      assert.match(modifie.libelle, /^TEST libellé modifié/);
    });

    // K-1b Q6 c : l'annulation du contrat est refusée (409, sans écriture ; SQL direct) avec un brouillon d'échéance et avec une
    // facture émise ; après l'avoir total de la facture émise, elle est admise. Témoin SQL : un contrat sans facture s'annule.
    // Écarte une annulation qui laisserait une échéance facturée vivante sur un contrat annulé.
    test('annulation du contrat refusée avec une échéance facturée non annulée (brouillon ou émise ; API et SQL), admise après l’avoir total', async () => {
      const annulerSql = (contratId) => sql('UPDATE "ContratRecurrent" SET "statut" = \'ANNULE\' WHERE "id" = $1', [contratId]);
      const temoin = await contratMensuel('TEST Annulation témoin');
      await admisSql(annulerSql(temoin.id), 'contrat sans facture');
      const avecBrouillon = await contratMensuel('TEST Annulation brouillon');
      await b.facturer(avecBrouillon.id, '2025-03-01');
      await b.refuse(() => b.changerStatut(avecBrouillon.id, 'ANNULE'), 409, REFUS.annulationContrat, 'brouillon');
      await refusSql(annulerSql(avecBrouillon.id), 'brouillon');
      const avecEmise = await contratMensuel('TEST Annulation émise');
      const mars = await facturerEtEmettre(avecEmise.id, '2025-03-01');
      await b.refuse(() => b.changerStatut(avecEmise.id, 'ANNULE'), 409, REFUS.annulationContrat, 'facture émise');
      await refusSql(annulerSql(avecEmise.id), 'facture émise');
      await b.ok(b.avoirTotal(mars.id));
      await admisSql(annulerSql(avecEmise.id), 'après l’avoir total');
      await b.ok(b.changerStatut(avecEmise.id, 'ANNULE'));
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Immuabilité des échéances facturées et contrainte différée de cohérence (v3, § 3.2.3 et § 3.2.9, inchangées).
    // ------------------------------------------------------------------------------------------------------------------

    // Une échéance facturée ne se modifie ni ne se supprime en SQL direct (montant, drapeau `annulee` posé à la main, suppression,
    // vidage) ; seul l'avoir total de sa facture la libère (éprouvé dans le fichier principal), ou, depuis CR-S2, l'abandon de son
    // brouillon (contrats-recurrents-abandon-brouillon.test.mjs).
    test('échéance facturée immuable en SQL direct : modification du montant, annulation à la main, suppression et vidage refusés', async () => {
      const contrat = await contratMensuel('TEST Immuable');
      const f = await b.facturer(contrat.id, '2025-02-01');
      const [e] = await b.echeancesDeFacture(f.id);
      for (const [requete, quoi] of [
        [sql('UPDATE "EcheanceFacturee" SET "montantHt" = 99, "montantBaseHt" = 99 WHERE "id" = $1', [e.id]), 'montant'],
        [sql('UPDATE "EcheanceFacturee" SET "annulee" = true WHERE "id" = $1', [e.id]), 'annulation à la main'],
        [sql('DELETE FROM "EcheanceFacturee" WHERE "id" = $1', [e.id]), 'suppression'],
        [sql('TRUNCATE "EcheanceFacturee"'), 'vidage'],
      ]) await refusSql(requete, quoi);
      assert.deepEqual(await b.echeancesDeFacture(f.id), [e]);
    });

    // Les lignes d'une facture d'échéance portent les montants figés de ses échéances (cadrage v4.1, § 3.2, l. 491 : « quantite = 1,
    // prixUnitaireHt = montantHt », aucun recalcul) ; aucune route ne les change, brouillon compris (§ 3.2.8 : seules les mentions
    // du brouillon se modifient). Garde de la base, immédiat (compte rendu du code, migration, point 6) : en SQL direct, le
    // montant d'une ligne, une ligne ajoutée et une ligne d'une autre facture déplacée sur elle sont refusés dès l'écriture
    // (23514), sans attendre la validation ; sa suppression, par la clé étrangère de son échéance (23503). Témoin : la ligne
    // d'un brouillon hors affaire se modifie. Écarte un garde différé seulement, ou porté sur la seule facture émise.
    //
    // Étendu par le lot FE-2b-1 (cadrage FE-2b v3 du 13-12-2026, § 4.1 et § 4.5, correctif R1 du contrôle, § 10.2 : « En SQL
    // direct, sur une ligne d'échéance d'un brouillon : la modification des sept colonnes du lot est admise ; celle de
    // `prixUnitaireHt`, `totalHt`, `quantite`, `tauxTva`, `designation`, `nature`, `ordre` ou `factureId` reste refusée
    // (23514) »). Le garde ne relâche que les sept colonnes : sur la ligne à 0 % d'un brouillon d'échéance, chacune se modifie
    // seule, et les sept ensemble ; toute autre colonne (et `totalTtc`, autre montant : § 4.5, « la seule modification des
    // sept colonnes ») est refusée dès l'écriture par le garde (23514, sans nom de contrainte : ni un CHECK ni la vérification
    // différée), seule ou jointe aux sept. Écarte un garde qui ne lirait que les montants (désignation, nature, ordre ou facture
    // passeraient), et un garde qui ne laisserait passer que les deux colonnes choisies (les copies seraient refusées).
    test('ligne d’une facture d’échéance figée en SQL direct, brouillon compris : montant changé, ligne ajoutée, déplacée ou supprimée refusés dès l’écriture ; témoin hors affaire admis ; FE-2b-1 : les sept colonnes du lot seules se modifient', async () => {
      const contrat = await contratMensuel('TEST Ligne figée');
      const f = await b.facturer(contrat.id, '2025-03-01');
      const lignes = await b.lignesFacture(f.id);
      const [ligneF] = lignes;
      const horsAffaire = await b.factureHorsAffaire();
      const [ligneHA] = await b.lignesFacture(horsAffaire.id);
      for (const [requete, quoi, code] of [
        [sql('UPDATE "FactureLigne" SET "prixUnitaireHt" = 99, "totalHt" = 99, "totalTtc" = 118.8 WHERE "id" = $1', [ligneF.id]), 'montant de la ligne', '23514'],
        [sql(`INSERT INTO "FactureLigne" ("id", "factureId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt", "tauxTva", "totalHt", "totalTtc")
          VALUES ($1, $2, 5, 'TEST ligne ajoutée', 'PRESTATION', 1, 10, 20, 10, 12)`, [randomUUID(), f.id]), 'ligne ajoutée', '23514'],
        [sql('UPDATE "FactureLigne" SET "factureId" = $2 WHERE "id" = $1', [ligneHA.id, f.id]), 'ligne d’une autre facture déplacée sur elle', '23514'],
        [sql('DELETE FROM "FactureLigne" WHERE "id" = $1', [ligneF.id]), 'ligne supprimée', '23503'],
      ]) {
        const erreur = await b.essaiSql([requete], { immediat: false });
        assert.equal(erreur?.code, code, `${quoi} : refusé dès l’écriture (${JSON.stringify(erreur)})`);
      }
      assert.equal(await b.essaiSql([sql('UPDATE "FactureLigne" SET "prixUnitaireHt" = 11, "totalHt" = 11, "totalTtc" = 13.2 WHERE "id" = $1', [ligneHA.id])], { immediat: true }), null, 'témoin : ligne d’un brouillon hors affaire');
      assert.deepEqual(await b.lignesFacture(f.id), lignes, 'lignes de la facture d’échéance inchangées');

      // FE-2b-1 (R1) : ligne à 0 % d'un brouillon d'échéance (le cas ne se pose que sur une ligne à 0 %, CHECK du lot) ; le cas
      // d'essai est inséré dans la même transaction annulée (clé étrangère), et rien n'en reste.
      const contratZero = await contratMensuel('TEST Ligne figée à 0 %', { lignes: [ligne('TEST Ligne figée à 0 %', '100', { tauxTva: '0' })] });
      const fZero = await b.facturer(contratZero.id, '2025-03-01');
      const lignesZero = await b.lignesFacture(fZero.id);
      const [ligneZ] = lignesZero;
      assert.equal(ligneZ.tauxTva, '0.00');
      const casId = randomUUID();
      const cas = sql(`INSERT INTO "CasTvaZero" ("id", "libelle", "tvaCategorie", "tvaMotifCode", "tvaMotifTexte", "tvaMention", "actif", "updatedAt")
        VALUES ($1, $2, 'AE', 'VATEX-EU-AE', 'TEST motif R1', 'TEST Autoliquidation R1', true, now())`, [casId, `TEST Cas R1 ${casId}`]);
      const SEPT = { unite: 'heure', casTvaZeroId: casId, uniteCode: 'C62', tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE', tvaMotifTexte: 'TEST motif R1', tvaMention: 'TEST Autoliquidation R1' };
      const miseAJour = (valeurs) => {
        const colonnes = Object.keys(valeurs);
        return sql(`UPDATE "FactureLigne" SET ${colonnes.map((c, i) => `"${c}" = $${i + 2}`).join(', ')} WHERE "id" = $1`, [ligneZ.id, ...colonnes.map((c) => valeurs[c])]);
      };
      // Admis : chacune des sept colonnes seule, puis les sept ensemble (contraintes différées comprises).
      for (const [colonne, valeur] of Object.entries(SEPT)) {
        assert.equal(await b.essaiSql([cas, miseAJour({ [colonne]: valeur })], { immediat: true }), null, `colonne du lot « ${colonne} » : modification admise`);
      }
      assert.equal(await b.essaiSql([cas, miseAJour(SEPT)], { immediat: true }), null, 'les sept colonnes du lot ensemble : admises');
      // Refusés dès l'écriture par le garde : chaque autre colonne, seule puis jointe aux sept.
      const AUTRES = {
        prixUnitaireHt: '99', totalHt: '99', totalTtc: '99', quantite: '2', tauxTva: '20', designation: 'TEST désignation changée',
        nature: 'ARTICLE', ordre: 7, factureId: horsAffaire.id,
      };
      for (const [colonne, valeur] of Object.entries(AUTRES)) {
        // Le garde est un déclencheur BEFORE (migration 20261211120000, facture_ligne_echeance_figee) : il refuse avant tout CHECK,
        // même pour le taux de 20 % joint au cas.
        for (const [valeurs, quoi] of [[{ [colonne]: valeur }, `« ${colonne} » seule`], [{ ...SEPT, [colonne]: valeur }, `« ${colonne} » jointe aux sept colonnes du lot`]]) {
          const erreur = await b.essaiSql([cas, miseAJour(valeurs)], { immediat: false });
          assert.equal(erreur?.code, '23514', `${quoi} : refusée dès l’écriture (${JSON.stringify(erreur)})`);
          assert.equal(erreur.constraint, undefined, `${quoi} : refus du garde, et non d’un CHECK (${JSON.stringify(erreur)})`);
          assert.match(erreur.message, /La ligne d'une facture d'échéance ne se modifie pas\./, `${quoi} : message du garde`);
        }
      }
      assert.deepEqual(await b.lignesFacture(fZero.id), lignesZero, 'ligne à 0 % inchangée (transactions annulées)');
      assert.equal((await b.sql.query('SELECT count(*)::int AS n FROM "CasTvaZero" WHERE "id" = $1', [casId])).rows[0].n, 0, 'aucun cas d’essai conservé');
    });

    // Contrainte différée (v3, § 3.2.9) : une facture d'échéance insérée en SQL direct, complète et cohérente, passe toutes les
    // contraintes à la validation (témoin) ; la même, avec une ligne de facture sans échéance, avec une ligne dont le montant
    // diffère de celui de l'échéance, ou avec une échéance d'une autre période que `echeanceDebut`, est refusée à la validation ;
    // une échéance rattachée à une facture d'une autre origine aussi.
    test('contrainte différée : facture d’échéance cohérente admise en SQL ; ligne sans échéance, montant différent, période différente ou autre origine refusés à la validation', async () => {
      const contrat = await contratMensuel('TEST Différée');
      const base = { contratId: contrat.id, ligneId: contrat.lignes[0].id, echeanceDebut: '2025-08-01' };
      assert.equal(await b.essaiSql(factureSql(base), { immediat: true }), null, 'témoin : facture d’échéance cohérente');
      for (const [variante, quoi] of [
        [{ sansEcheance: true }, 'ligne de facture sans échéance'],
        [{ montantLigne: '101.00' }, 'montant de la ligne différent de celui de l’échéance'],
        [{ debut: '2025-09-01' }, 'échéance d’une autre période que echeanceDebut'],
      ]) {
        const requetes = factureSql({ ...base, ...variante });
        assert.equal(await b.essaiSql(requetes, { immediat: false }), null, `${quoi} : rien n’est refusé avant la validation`);
        assert.ok(await b.essaiSql(requetes, { immediat: true }), `${quoi} : refusé à la validation`);
      }
      const horsAffaire = await b.factureHorsAffaire();
      const [ligneHA] = await b.lignesFacture(horsAffaire.id);
      const autreOrigine = await b.essaiSql([echeanceSql({ ...base, factureId: horsAffaire.id, factureLigneId: ligneHA.id, debut: '2025-08-01', montant: '10.00' })], { immediat: true });
      assert.ok(autreOrigine, 'échéance rattachée à une facture hors affaire');
    });

    // Audit des montants de #821 (auditeur-montants, passage sur a30cbcc) : trois gardes de montant de la base qu'aucun test
    // n'éprouvait (leur retrait laissait la suite verte). Chaque variante ne viole que la garde visée, le témoin cohérent
    // étant admis : total HT de la ligne seul différent du montant de l'échéance (prix unitaire égal) ; taux de TVA de la ligne
    // différent de celui de la ligne du contrat (10 % au lieu de 20 %) ; base de l'échéance différente du net + remise
    // (CHECK EcheanceFacturee_montants_check, refusé dès l'écriture, 23514). Le refus à la validation est celui de la cohérence
    // facture-échéances (verifier_echeances_de_la_facture, message vérifié), et le refus immédiat celui du CHECK nommé : un refus
    // venu d'une autre garde ne passerait pas pour celui-ci.
    test('audit des montants : en base, total HT de la ligne, taux de TVA de la ligne et base de l’échéance (net + remise) gardés, chacun seul', async () => {
      const contrat = await contratMensuel('TEST Gardes montants');
      const base = { contratId: contrat.id, ligneId: contrat.lignes[0].id, echeanceDebut: '2025-10-01' };
      assert.equal(await b.essaiSql(factureSql(base), { immediat: true }), null, 'témoin : facture d’échéance cohérente');
      for (const [variante, quoi] of [
        [{ totalLigne: '101.00' }, 'total HT de la ligne seul différent du montant de l’échéance'],
        [{ tauxLigne: '10' }, 'taux de TVA de la ligne différent de celui de la ligne du contrat'],
      ]) {
        const requetes = factureSql({ ...base, ...variante });
        assert.equal(await b.essaiSql(requetes, { immediat: false }), null, `${quoi} : rien n’est refusé avant la validation`);
        const refus = await b.essaiSql(requetes, { immediat: true });
        assert.equal(refus?.code, '23514', `${quoi} : refusé à la validation (${JSON.stringify(refus)})`);
        assert.match(refus.message, /^Une échéance facturée ne concorde pas avec sa facture /, `${quoi} : refus de la cohérence facture-échéances`);
      }
      const erreur = await b.essaiSql(factureSql({ ...base, baseEcheance: '120.00' }), { immediat: false });
      assert.deepEqual([erreur?.code, erreur?.constraint], ['23514', 'EcheanceFacturee_montants_check'], `base de l’échéance différente du net + remise : refusée dès l’écriture (${JSON.stringify(erreur)})`);
    });

    // --- Insertion SQL complète d'une facture d'échéance mensuelle (brouillon), pour les essais de contraintes ---
    function echeanceSql({ contratId, ligneId, factureId, factureLigneId, debut, montant = '100.00', base = montant }) {
      const fin = finDuMois(debut);
      return sql(`INSERT INTO "EcheanceFacturee" ("id", "contratRecurrentId", "contratRecurrentLigneId", "factureId", "factureLigneId", "periodeDebut", "periodeFin",
        "dateFacturationPrevue", "debut", "fin", "montantBaseHt", "remiseHt", "montantHt", "regularisation", "quantite", "unite", "prixUnitaireHt", "periodePrix", "prixAnnuelHt",
        "annulee", "createdById") VALUES ($1, $2, $3, $4, $5, $6::date, $7::date, $6::date, $6::date, $7::date, $10::numeric, 0, $8::numeric, false, 1, NULL, 100, 'MOIS', NULL, false, $9)`,
      [randomUUID(), contratId, ligneId, factureId, factureLigneId, debut, fin, montant, b.secours.id, base]);
    }
    // Montants en texte (HT, TVA à 20 %, TTC), calculés en centimes entiers.
    const montants = (ht) => {
      const c = centimes(ht); const tva = (c * 20n + 50n) / 100n;
      const texte = (x) => `${x / 100n}.${String(x % 100n).padStart(2, '0')}`;
      return [texte(c), texte(tva), texte(c + tva)];
    };
    function factureSql({ contratId, ligneId, echeanceDebut, debut = echeanceDebut, montantLigne = '100.00', totalLigne = montantLigne, tauxLigne = '20', baseEcheance, sansEcheance = false }) {
      const idF = randomUUID(); const idL = randomUUID();
      const fin = finDuMois(echeanceDebut);
      const [ht, tva, ttc] = montants(montantLigne);
      const requetes = [
        sql(`INSERT INTO "Facture" ("id", "clientId", "clientRaisonSociale", "statut", "type", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc", "origine",
          "contratRecurrentId", "echeanceDebut", "periodeDebut", "periodeFin", "datePrestation", "creeParType", "createdById", "updatedAt")
          VALUES ($1, $2, 'TEST SQL', 'BROUILLON', 'FACTURE', $3::date, $3::date, $4::numeric, $5::numeric, $6::numeric, 'CONTRAT_RECURRENT', $7, $8::date, $8::date, $9::date, $9::date,
          'SUPERADMIN', $10, now())`,
        [idF, b.client.id, b.jour, ht, tva, ttc, contratId, echeanceDebut, fin, b.secours.id]),
        sql(`INSERT INTO "FactureLigne" ("id", "factureId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt", "tauxTva", "totalHt", "totalTtc")
          VALUES ($1, $2, 0, 'TEST SQL', 'PRESTATION', 1, $3::numeric, $5::numeric, $6::numeric, $4::numeric)`, [idL, idF, ht, ttc, tauxLigne, totalLigne]),
      ];
      if (!sansEcheance) requetes.push(echeanceSql({ contratId, ligneId, factureId: idF, factureLigneId: idL, debut, ...(baseEcheance ? { base: baseEcheance } : {}) }));
      return requetes;
    }
  });
}
