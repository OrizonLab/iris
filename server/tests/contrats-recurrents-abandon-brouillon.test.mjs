// Lot « contrats récurrents, suites », sous-lot CR-S2 : abandon d'un brouillon de facture d'échéance d'un contrat récurrent,
// côté serveur (cadrage du 15-12-2026 ; corrections B1 à B6 du contrôle de cohérence de son cadrage, inventaire de sa
// section 6).
//
// Décision appliquée, mot pour mot : réponse de Nelson du 13-12-2026 à QN-5, « QN-5: abandonn avec trace au journal » (option
// A : « un brouillon d'échéance non numéroté peut être abandonné, avec une trace au journal »), lue avec K-1b Q6 e B
// (« abandon d'un brouillon d'échéance, jamais numéroté, avec un motif journalisé. — L'échéance est libérée. — Il faut un état
// nouveau dans le cycle des pièces, fixé par votre décision du 19-10-2026 (#221). » ; le texte de l'option, rédigé par Claude
// Code, ajoutait « Avec B, un brouillon ne bloque plus rien durablement ») et Q6 b A (une facture émise, même annulée depuis,
// fige le contrat). Lecture retenue, à corriger par Nelson : un
// statut ABANDONNEE, final, sans numéro (C1 et B6). Choix par défaut, à confirmer : route POST /api/factures/:id/abandon, comptes
// de la création du brouillon d'échéance (C2), motif de 3 à 500 caractères sans caractère de contrôle (C3), brouillons
// d'échéance seuls (C4), PDF et envoi refusés (C5), textes des refus et de l'action du journal (C6).
//
// Ce que le fichier prouve, sur PostgreSQL jetable, par l'API et en SQL direct :
//  - abandon réussi : 200, statut ABANDONNEE, numéro nul, montants, lignes et ventilation inchangés, échéances libérées (seul
//    `annulee` change), entrée ABANDON_BROUILLON (acteur, contrat, période JJ-MM-AAAA, motif), aucun numéro consommé ;
//  - période redevenue « À facturer » (échéancier, aperçu) ; nouveau brouillon de la même période créé, émis au numéro suivant,
//    sans trou ; période annulée puis brouillon abandonné : « Annulée, à refacturer » (N14) ;
//  - contrat de nouveau modifiable et annulable (B1), toujours figé par une facture émise même annulée ;
//  - refus dans l'ordre de B4 (garde 403, motif 400, introuvable ou hors périmètre 404, nature 400 pour l'avoir depuis le lot
//    V1 de #352, statut 409), chacun sans écriture (empreinte de toute la base) ; refus propres au brouillon abandonné
//    (émission, mentions, ligne : 409) ; PDF, envoi, annulation, avoir partiel et règlement refusés ;
//  - gardes en base (B2) : abandon admis en SQL et libération dans la même transaction, insertion d'une pièce abandonnée,
//    transitions hors du cycle, abandon d'une autre origine (admis depuis le lot V1 de #352), figement de l'en-tête, des
//    montants, des lignes, de la ventilation et des écritures, échéance libérée immuable ; messages des gardes du contrat et du
//    registre (B5) ;
//  - abandon et émission simultanés : 200 et 409, jamais 500 (B3), dans les deux ordres.
//
// Montants : aucun calcul ne change dans ce lot. Les attendus en euros prouvent que la période abandonnée se refacture depuis le
// contrat, et non depuis le registre du brouillon abandonné ; chaque test écrit la lecture que son attendu écarte.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, aides/base-modele.mjs, par le banc
// d'aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc, centimes, fr, lendemain, randomUUID } from './aides/facture-echeance.mjs';
import { outilsFe2b } from './aides/lignes-tva-zero.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot CR-S2 : abandon d’un brouillon de facture d’échéance d’un contrat récurrent (QN-5 A) — motif au journal, période libérée, contrat débloqué, refus dans l’ordre, gardes en base, concurrence';

// Messages exacts (apostrophe typographique), relevés dans le code du lot (factures/abandon.ts, choix par défaut C6, à confirmer).
const ABANDON = {
  motif: 'Indiquez le motif de l’abandon du brouillon (3 à 500 caractères, sans caractère de contrôle).',
  // Depuis le lot V1 de #352 (réponse de Nelson du 02-01-2027 à la carte A, « Oui, tout brouillon, motif au journal »), tout
  // brouillon de facture s'abandonne : le refus de nature ne vise plus que l'avoir (état d'avant : « Seul un brouillon de facture
  // d’échéance d’un contrat récurrent s’abandonne. »). L'abandon des autres origines est éprouvé par factures-abandon-brouillon.test.mjs.
  nature: 'Un avoir ne s’abandonne pas : seul un brouillon de facture s’abandonne.',
  statut: 'Seul un brouillon s’abandonne : une facture émise s’annule par un avoir.',
  dejaAbandonne: 'Ce brouillon est déjà abandonné.',
  pieceAbandonnee: 'Ce brouillon a été abandonné : il ne se modifie plus et ne s’émet pas.',
};
const ACTION_ABANDON = 'ABANDON_BROUILLON';
// Entrée du journal de la facture (factures/abandon.ts) : contrat, période de l'échéancier (JJ-MM-AAAA) et motif, tel que lu
// (espaces de bord retirées).
const detailAbandon = (libelle, debutFr, finFr, motif) => `Brouillon abandonné, contrat ${libelle}, échéance du ${debutFr} au ${finFr} ; motif : ${motif}`;
// Refus existants que la pièce abandonnée reçoit (factures/routes.ts, factures/metier.ts, reglements/routes.ts).
const REFUS_DOCUMENT = 'Le document est disponible uniquement pour une facture émise.';
const REFUS_ANNULATION = 'Seule une facture émise peut être annulée.';
const REFUS_AVOIR_PARTIEL = 'Seule une facture émise ou réglée peut recevoir un avoir partiel.';
const REFUS_REGLEMENT = 'Seule une facture émise non soldée reçoit un règlement : le brouillon abandonné ne le peut pas.';
// Messages des gardes en base (migration 20261215180000_abandon_brouillon_echeance ; B5 pour les deux derniers).
const BASE = {
  insertion: 'Création hors du cycle des pièces : une pièce naît brouillon ou émise, pas « ABANDONNEE ».',
  transition: (avant, apres) => `Transition de statut hors du cycle des pièces : ${avant} → ${apres}.`,
  ecriture: 'Brouillon abandonné : insertion d’écriture comptable interdite',
  echeance: 'Une échéance facturée ne se modifie pas : seuls l\'avoir total de sa facture ou l\'abandon de son brouillon la libèrent.',
  contratModifie: 'Contrat récurrent : il a une facture d\'échéance ; il ne se modifie plus.',
  contratAnnule: 'Contrat récurrent : il a une facture d\'échéance non annulée ; abandonnez son brouillon, ou annulez par un avoir la facture émise.',
};

const ABO = (periodicite, tauxRemise = null) => ({ type: 'ABONNEMENT', periodiciteFacturationMois: periodicite, terme: 'A_ECHOIR', tauxRemise });
const ligne = (designation, prix, extra = {}) => ({ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: prix, periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025', ...extra });
const finDuMois = (jour) => { const [a, m] = jour.split('-').map(Number); return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10); };
const rang = (numero) => Number(/-(\d+)$/.exec(numero)[1]);
const prefixe = (numero) => numero.replace(/\d+$/, '');

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('crs2');
    const o = outilsFe2b(b);
    const annee = () => Number(b.jour.slice(0, 4));
    const abandonner = (factureId, motif, auth = b.par('SA')) => b.appeler('post', `/factures/${factureId}/abandon`, { motif }, auth);
    const abandonnerBrut = (factureId, corps, auth = b.par('SA')) => b.appeler('post', `/factures/${factureId}/abandon`, corps, auth);
    const abandonne = async (factureId, motif = `TEST abandon ${b.suffixe()}`, auth = b.par('SA')) => b.ok(abandonner(factureId, motif, auth));
    const contratMensuel = (designation, extra = {}) => b.creerContrat({ ...ABO(1), lignes: [ligne(designation, '100')], ...extra });
    const facturerEtEmettre = async (contratId, debut) => {
      const f = await b.facturer(contratId, debut);
      await b.emise(f.id);
      return f;
    };
    const periodeDe = async (contratId, debut, auth = b.par('SA')) => (await b.echeancier(contratId, auth)).periodes.find((p) => p.debut === debut);
    const acteur = (code) => (code === 'SA' ? b.secours.id : b.comptes[code].id);
    const sql = (texte, valeurs = []) => [texte, valeurs];
    // Transaction SQL toujours annulée, pour lire l'effet d'une écriture directe avant son annulation.
    const dansTransaction = async (travail) => {
      const connexion = await b.pool.connect();
      try {
        await connexion.query('BEGIN');
        return await travail(connexion);
      } finally {
        await connexion.query('ROLLBACK').catch(() => {});
        connexion.release();
      }
    };
    const refusSql = async (requetes, quoi, options) => {
      const erreur = await b.essaiSql(Array.isArray(requetes[0]) ? requetes : [requetes], options);
      assert.ok(erreur, `${quoi} : l’écriture SQL directe devait être refusée`);
      return erreur;
    };
    const admisSql = async (requetes, quoi, options) => assert.equal(await b.essaiSql(Array.isArray(requetes[0]) ? requetes : [requetes], options), null, `${quoi} : témoin admis en SQL direct`);

    // ==================================================================================================================
    // Abandon réussi : effets, journal, aucun numéro consommé.
    // ==================================================================================================================

    // Critère observable 1 du cadrage et périmètre, point 2 (effet, dans une transaction) : brouillon de mars d'un abonnement
    // mensuel à 100,00 € HT, abandonné par l'administrateur avec un motif entouré d'espaces. Réponse 200 avec la facture
    // (ABANDONNEE, sans numéro) ; en base, seules Facture (statut), EcheanceFacturee (`annulee` de faux à vrai, rien d'autre) et
    // JournalFacture (une entrée) changent ; montants, lignes et ventilation intacts (le registre garde ses montants, libérés
    // comme ceux d'une facture annulée : hors périmètre, « tout montant ») ; séquence des factures inchangée. Écarte : une
    // suppression (journal et registre en ajout seul) ; une réutilisation d'ANNULEE (#221 : l'annulation exige l'avoir) ; une
    // échéance laissée vivante ; un numéro consommé ; un journal sans acteur, sans période ou sans motif ; un motif écrit avec
    // ses espaces de bord.
    test('abandon par l’administrateur : 200, statut « ABANDONNEE » sans numéro, montants, lignes et ventilation inchangés, échéances libérées, entrée ABANDON_BROUILLON (acteur, contrat, période JJ-MM-AAAA, motif), aucun numéro consommé', async () => {
      const contrat = await contratMensuel('TEST CR-S2 nominal');
      const brouillon = await b.facturer(contrat.id, '2025-03-01');
      const [factureAvant, lignesAvant, ventilationAvant, echeancesAvant, journalAvant, sequenceAvant] = await Promise.all([
        b.facture(brouillon.id), b.lignesFacture(brouillon.id), b.ventilation(brouillon.id), b.echeancesDeFacture(brouillon.id), b.journalEnBase(brouillon.id), b.sequence(annee()),
      ]);
      assert.deepEqual([factureAvant.statut, factureAvant.numero, factureAvant.totalHt, factureAvant.totalTtc], ['BROUILLON', null, '100.00', '120.00']);
      assert.deepEqual(echeancesAvant.map((e) => e.annulee), [false]);
      const exportComptable = () => b.request(b.app).get('/api/factures/export-comptable.csv').set(b.par('SA'));
      const exportAvant = await exportComptable();
      assert.equal(exportAvant.status, 200, 'export comptable lisible avant l’abandon');
      const avant = await b.empreinte();
      const motif = 'TEST Brouillon créé par erreur : mauvaise période';
      const res = await abandonner(brouillon.id, `   ${motif}   `, b.par('AD'));
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual([res.body.id, res.body.statut, res.body.numero, res.body.totalHt, res.body.type, res.body.origine], [brouillon.id, 'ABANDONNEE', null, 100, 'FACTURE', 'CONTRAT_RECURRENT']);
      assert.deepEqual(tablesChangees(avant, await b.empreinte()), ['EcheanceFacturee', 'Facture', 'JournalFacture'], 'seules la facture, ses échéances et son journal changent');
      assert.deepEqual(await b.facture(brouillon.id), { ...factureAvant, statut: 'ABANDONNEE' }, 'seul le statut de la facture change');
      assert.deepEqual(await b.lignesFacture(brouillon.id), lignesAvant, 'lignes intactes');
      assert.deepEqual(await b.ventilation(brouillon.id), ventilationAvant, 'ventilation intacte');
      assert.deepEqual(await b.echeancesDeFacture(brouillon.id), echeancesAvant.map((e) => ({ ...e, annulee: true })), 'échéances libérées, montants et période intacts');
      const journal = await b.journalEnBase(brouillon.id);
      assert.deepEqual(journal.slice(0, -1), journalAvant, 'les entrées antérieures restent');
      assert.deepEqual(journal.at(-1), { action: ACTION_ABANDON, detail: detailAbandon(contrat.libelle, '01-03-2025', '31-03-2025', motif), acteurId: b.comptes.AD.id });
      assert.equal(await b.sequence(annee()), sequenceAvant, 'aucun numéro consommé');
      // Le journal reste lisible par l'API (cadrage C5 : « journal lisible »).
      const lu = await b.journal(brouillon.id, b.par('AD'));
      assert.deepEqual(lu.map((e) => e.action), ['CREATION_BROUILLON', ACTION_ABANDON]);
      assert.equal(lu.at(-1).detail, detailAbandon(contrat.libelle, '01-03-2025', '31-03-2025', motif));
      // Visible en lecture seule dans la liste des factures, sans numéro, au statut abandonné.
      const liste = await b.ok(b.appeler('get', '/factures'));
      assert.deepEqual(liste.filter((f) => f.id === brouillon.id).map((f) => [f.statut, f.numero]), [['ABANDONNEE', null]]);
      // Audit des montants (mutants E1 et E2) : une pièce abandonnée ne compte pas comme émise (cadrage, critère « ni comme
      // émise (listes, exports, tableaux de bord) »). Ni reste dû, ni montant réglé, ni avoirs (liste ; solde nul de la route des
      // règlements de la facture) : écarte un reste dû lu sur toute facture ni brouillon ni annulée (120,00 €). Export comptable
      // inchangé, toujours 200 : écarte un export de toute pièce non brouillon, que le brouillon abandonné, sans écriture,
      // bloquerait en entier (409 « pièce historique sans imputation comptable validée »).
      assert.deepEqual(liste.filter((f) => f.id === brouillon.id).map((f) => [f.resteDu, f.montantRegle, f.montantAvoirs]), [[null, null, null]], 'aucun reste dû');
      assert.equal((await b.ok(b.appeler('get', `/factures/${brouillon.id}/reglements`))).solde, null, 'aucun solde');
      const exportApres = await exportComptable();
      assert.deepEqual([exportApres.status, exportApres.text], [200, exportAvant.text], 'export comptable inchangé par l’abandon');
    });

    // Audit des montants (mutant E3) : une pièce abandonnée ne compte pas parmi les taux « déjà facturés » du contrôle « Règles
    // TVA » de « Prêt à facturer » (liste des statuts émis, réglés et annulés). Brouillon d'un abonnement à 5,5 %, taux sans
    // compte de TVA dans ce banc (20 % et 10 % seulement) : le contrôle est identique avant et après l'abandon, sans « 5,5 % ».
    // Écarte une lecture des taux sur toute pièce non brouillon, qui afficherait « ce taux a déjà été facturé » et rendrait le
    // contrôle bloquant pour une pièce jamais émise.
    test('pièce abandonnée à 5,5 %, taux sans compte de TVA : le contrôle « Règles TVA » de « Prêt à facturer » ne la compte pas comme facturée', async () => {
      const contrat = await b.creerContrat({ ...ABO(1), lignes: [ligne('TEST CR-S2 taux 5,5', '100', { tauxTva: '5.5' })] });
      const brouillon = await b.facturer(contrat.id, '2025-03-01');
      assert.equal((await b.facture(brouillon.id)).totalTva, '5.50');
      const controleTva = async () => (await b.ok(b.appeler('get', '/facturation/prete-a-facturer'))).controles.find((c) => c.cle === 'TVA');
      const avant = await controleTva();
      await abandonne(brouillon.id);
      const apres = await controleTva();
      assert.deepEqual(apres, avant, 'contrôle « Règles TVA » inchangé par l’abandon');
      assert.doesNotMatch(apres.detail, /5,5 %/);
    });

    // Critère observable 1 (suite) : la période redevient « À facturer » dans l'échéancier (sans facture, montants recalculés et
    // non figés) et dans l'aperçu (plus d'alerte « déjà facturée ») ; un nouveau brouillon de la même période se crée au même
    // total (100,00 € HT), s'émet et prend le numéro qui suit la dernière facture émise, même préfixe, sans trou ; le brouillon
    // abandonné reste à côté, sans numéro. Écarte : une période qui resterait « Brouillon » ou passerait « Annulée, à
    // refacturer » ; un index de la période qui compterait le brouillon abandonné (création refusée) ; un numéro sauté.
    test('après l’abandon, la période redevient « À facturer » (échéancier et aperçu) ; un nouveau brouillon de la même période se crée, s’émet et prend le numéro suivant, sans trou', async () => {
      const contrat = await contratMensuel('TEST CR-S2 refacturation');
      const temoin = await b.emise((await b.factureHorsAffaire()).id);
      const brouillon = await b.facturer(contrat.id, '2025-03-01');
      const avantAbandon = await periodeDe(contrat.id, '2025-03-01');
      assert.deepEqual([avantAbandon.statutFacturation, avantAbandon.facture, avantAbandon.montantsFiges], ['BROUILLON', { id: brouillon.id, numero: null, statut: 'BROUILLON' }, true]);
      assert.deepEqual((await b.ok(b.apercu(contrat.id, '2025-03-01'))).alertes.map((a) => [a.code, a.message]), [['DEJA_FACTUREE', REFUS.dejaFacturee]]);
      await abandonne(brouillon.id);
      const apres = await periodeDe(contrat.id, '2025-03-01');
      assert.deepEqual([apres.statutFacturation, apres.facture, apres.montantsFiges, centimes(apres.totalHt)], ['A_FACTURER', null, false, 10000n]);
      assert.ok(apres.lignes.every((l) => l.statutFacturation === 'A_FACTURER'), 'chaque ligne de la période est « À facturer »');
      const apercu = await b.ok(b.apercu(contrat.id, '2025-03-01'));
      assert.deepEqual(apercu.alertes.filter((a) => a.code === 'DEJA_FACTUREE'), [], 'plus d’alerte « déjà facturée »');
      assert.equal(centimes(apercu.totalHt), 10000n);
      const nouveau = await b.facturer(contrat.id, '2025-03-01');
      assert.notEqual(nouveau.id, brouillon.id);
      assert.equal((await periodeDe(contrat.id, '2025-03-01')).statutFacturation, 'BROUILLON');
      const emise = await b.emise(nouveau.id);
      assert.equal(prefixe(emise.numero), prefixe(temoin.numero), 'même préfixe et même année');
      assert.equal(rang(emise.numero), rang(temoin.numero) + 1, 'numéro suivant la dernière facture émise, sans trou');
      assert.deepEqual((await b.facturesDuContrat(contrat.id)).map((f) => [f.id, f.statut, f.numero, f.totalHt]), [[brouillon.id, 'ABANDONNEE', null, '100.00'], [nouveau.id, 'EMISE', emise.numero, '100.00']]);
      assert.deepEqual((await periodeDe(contrat.id, '2025-03-01')).statutFacturation, 'FACTUREE');
    });

    // Libération (Q6 e B : « L'échéance est libérée. ») prouvée par un montant : abonnement mensuel à 100,00 € HT, brouillon de
    // juin. Avant l'abandon, la clôture de la ligne au 15-06-2025 est refusée (409, sans écriture : juin est facturé jusqu'au
    // 30-06-2025) ; après, elle est admise, et juin se refacture au prorata des jours du mois : 100,00 × 15 / 30 = 50,00 € HT,
    // TVA 10,00 €, TTC 60,00 €. Le brouillon abandonné garde 100,00 € HT et son échéance (registre figé). Écarte : 100,00 € (le
    // registre du brouillon abandonné repris) ; 49,32 € (prorata des jours de l'année, 1 200 × 15 / 365, interdit par la règle de
    // Nelson du 05-12-2026) ; −50,00 € (l'écart montré à Nelson pour K-1b Q6 b) ; un refus 409 (échéance non libérée).
    test('après l’abandon, la ligne se clôt au 15-06-2025 et juin se refacture 50,00 € HT au prorata (et non 100,00 €, 49,32 € ni −50,00 €) ; avant, la clôture est refusée', async () => {
      const contrat = await contratMensuel('TEST CR-S2 clôture');
      const juin = await b.facturer(contrat.id, '2025-06-01');
      const ligneId = contrat.lignes[0].id;
      await b.refuse(() => b.cloturerLigne(contrat.id, ligneId, '15-06-2025'), 409, REFUS.clotureAvantFacture('30-06-2025'), 'clôture avant l’abandon');
      await abandonne(juin.id);
      await b.ok(b.cloturerLigne(contrat.id, ligneId, '15-06-2025'));
      const refait = await b.facturer(contrat.id, '2025-06-01');
      const f = await b.facture(refait.id);
      assert.deepEqual([centimes(f.totalHt), centimes(f.totalTva), centimes(f.totalTtc)], [5000n, 1000n, 6000n], 'juin au prorata : 50,00 € HT, 10,00 € de TVA, 60,00 € TTC');
      assert.deepEqual((await b.lignesFacture(refait.id)).map((l) => l.designation), ['TEST CR-S2 clôture du 01-06-2025 au 15-06-2025']);
      assert.deepEqual([(await b.facture(juin.id)).totalHt, (await b.echeancesDeFacture(juin.id)).map((e) => [e.montantHt, e.annulee])], ['100.00', [['100.00', true]]], 'le brouillon abandonné garde ses montants figés');
    });

    // ==================================================================================================================
    // Contrat : modification et annulation (B1 ; K-1b Q6 b A et Q6 e B ; textes de B5).
    // ==================================================================================================================

    // B1, avec un montant : abonnement trimestriel à 3 % de remise, une ligne à 100,00 € HT par mois. Avec le brouillon du premier
    // trimestre (291,00 € HT), la modification de la remise est refusée (API 409, SQL refusé au message de la base) ; abandonné,
    // le contrat se modifie (API, et SQL témoin), et le trimestre se refacture à la nouvelle remise : 3 × 100,00 × 0,98 = 294,00 €
    // HT, TVA 58,80 €, TTC 352,80 €. Le brouillon abandonné garde 291,00 €. Écarte : 291,00 € (registre du brouillon abandonné ou
    // ancienne remise repris) ; 300,00 € (remise perdue) ; un refus de concordance V-1 (échéances abandonnées comptées) ; un
    // contrat figé pour toujours par un brouillon abandonné (constat du cadrage avant B1).
    test('B1 : après l’abandon du seul brouillon, le contrat se modifie (API et SQL) ; le trimestre se refacture à la nouvelle remise, 294,00 € HT (et non 291,00 € ni 300,00 €)', async () => {
      const contrat = await b.creerContrat({ ...ABO(3, '3'), lignes: [ligne('TEST CR-S2 remise', '100')] });
      const t1 = await b.facturer(contrat.id, '2025-01-01');
      assert.equal((await b.facture(t1.id)).totalHt, '291.00');
      await b.refuse(() => b.modifierContrat(contrat.id, { tauxRemise: '2' }), 409, REFUS.contratFacture, 'remise changée avec le brouillon');
      const refus = await refusSql(sql('UPDATE "ContratRecurrent" SET "tauxRemise" = 2 WHERE "id" = $1', [contrat.id]), 'remise changée en SQL avec le brouillon');
      assert.equal(refus.message, BASE.contratModifie);
      await abandonne(t1.id);
      await admisSql(sql('UPDATE "ContratRecurrent" SET "tauxRemise" = 2, "libelle" = \'TEST libellé SQL\' WHERE "id" = $1', [contrat.id]), 'remise et libellé changés en SQL après l’abandon');
      const modifie = await b.ok(b.modifierContrat(contrat.id, { tauxRemise: '2', libelle: `TEST CR-S2 remise modifiée ${b.suffixe()}` }));
      assert.equal(Number(modifie.tauxRemise), 2);
      // Audit des montants (mutant M2) : le registre du brouillon abandonné (291,00 € HT, remise 9,00 €) ne compte plus parmi
      // les échéances figées. L'échéancier montre le trimestre à facturer, calculé à la nouvelle remise (294,00 € HT, remise
      // 6,00 €), sans écart de concordance V-1 ; l'aperçu, de même, sans alerte CONCORDANCE. Écarte : une concordance de
      // l'échéancier qui comparerait encore les échéances du brouillon abandonné (291,00 € ≠ 294,00 € : « aucune facture ne peut
      // être créée ni émise » affiché à tort), alors que la création passe.
      const echeancierApres = await b.echeancier(contrat.id);
      const t1Apres = echeancierApres.periodes.find((p) => p.debut === '2025-01-01');
      assert.deepEqual([t1Apres.statutFacturation, t1Apres.montantsFiges, centimes(t1Apres.totalHt), t1Apres.lignes.map((l) => centimes(l.remiseHt))], ['A_FACTURER', false, 29400n, [600n]], 'trimestre à facturer, à la nouvelle remise');
      assert.equal(echeancierApres.ecartConcordance, null, 'aucun écart de concordance : le brouillon abandonné ne compte pas');
      const apercuApres = await b.ok(b.apercu(contrat.id, '2025-01-01'));
      assert.deepEqual([centimes(apercuApres.totalHt), apercuApres.alertes.filter((a) => a.code === 'CONCORDANCE')], [29400n, []], 'aperçu à 294,00 € HT, sans alerte de concordance');
      const refait = await b.facturer(contrat.id, '2025-01-01');
      const f = await b.facture(refait.id);
      assert.deepEqual([centimes(f.totalHt), centimes(f.totalTva), centimes(f.totalTtc)], [29400n, 5880n, 35280n], 'nouvelle remise : 294,00 € HT, 58,80 € de TVA, 352,80 € TTC');
      // Le nouveau brouillon fige le trimestre à 294,00 € ; le brouillon abandonné, à 291,00 €, ne crée toujours aucun écart.
      const echeancierRefait = await b.echeancier(contrat.id);
      const t1Refait = echeancierRefait.periodes.find((p) => p.debut === '2025-01-01');
      assert.deepEqual([t1Refait.statutFacturation, t1Refait.montantsFiges, centimes(t1Refait.totalHt), echeancierRefait.ecartConcordance], ['BROUILLON', true, 29400n, null]);
      assert.equal((await b.facture(t1.id)).totalHt, '291.00', 'le brouillon abandonné garde ses montants');
    });

    // B1 et Q6 b A : une facture émise, même annulée depuis par son avoir total, fige toujours le contrat, même quand le brouillon
    // d'une autre période est abandonné (API 409 ; SQL refusé au message de la base) ; le contrat s'annule pourtant, aucune
    // échéance facturée non libérée ne restant (avoir total et abandon). Une facture émise non annulée et un brouillon abandonné :
    // ni modification ni annulation (409, nouveau texte de B5 ; SQL refusé au nouveau message de la base). Un brouillon non
    // abandonné : annulation refusée au nouveau texte. Écarte : une garde de modification qui ne compterait plus les factures
    // annulées (option B, non retenue) ; une garde d'annulation qui ignorerait l'échéance d'une facture émise ; les anciens
    // textes (« annulez-la d’abord par un avoir »), faux pour un brouillon (#827).
    test('B1 : une facture émise, même annulée, fige toujours le contrat malgré l’abandon d’un brouillon (API et SQL) ; l’annulation du contrat suit les seules échéances non libérées, au texte de B5', async () => {
      const annulerSql = (contratId) => sql('UPDATE "ContratRecurrent" SET "statut" = \'ANNULE\' WHERE "id" = $1', [contratId]);
      const libelleSql = (contratId) => sql('UPDATE "ContratRecurrent" SET "libelle" = \'TEST libellé SQL\' WHERE "id" = $1', [contratId]);

      const annuleEtAbandonne = await contratMensuel('TEST CR-S2 annulée et abandonné');
      const janvier = await facturerEtEmettre(annuleEtAbandonne.id, '2025-01-01');
      await b.ok(b.avoirTotal(janvier.id));
      await abandonne((await b.facturer(annuleEtAbandonne.id, '2025-02-01')).id);
      await b.refuse(() => b.modifierContrat(annuleEtAbandonne.id, { libelle: `TEST nouveau ${b.suffixe()}` }), 409, REFUS.contratFacture, 'facture annulée et brouillon abandonné : modification');
      assert.equal((await refusSql(libelleSql(annuleEtAbandonne.id), 'facture annulée : libellé en SQL')).message, BASE.contratModifie);
      await admisSql(annulerSql(annuleEtAbandonne.id), 'facture annulée et brouillon abandonné : annulation en SQL');
      assert.equal((await b.ok(b.changerStatut(annuleEtAbandonne.id, 'ANNULE'))).statut, 'ANNULE');

      const emiseEtAbandonne = await contratMensuel('TEST CR-S2 émise et abandonné');
      await facturerEtEmettre(emiseEtAbandonne.id, '2025-01-01');
      await abandonne((await b.facturer(emiseEtAbandonne.id, '2025-02-01')).id);
      await b.refuse(() => b.modifierContrat(emiseEtAbandonne.id, { libelle: `TEST nouveau ${b.suffixe()}` }), 409, REFUS.contratFacture, 'facture émise et brouillon abandonné : modification');
      await b.refuse(() => b.changerStatut(emiseEtAbandonne.id, 'ANNULE'), 409, REFUS.annulationContrat, 'facture émise et brouillon abandonné : annulation');
      assert.equal((await refusSql(annulerSql(emiseEtAbandonne.id), 'facture émise : annulation en SQL')).message, BASE.contratAnnule);

      const abandonSeul = await contratMensuel('TEST CR-S2 abandon seul');
      await abandonne((await b.facturer(abandonSeul.id, '2025-02-01')).id);
      await admisSql(libelleSql(abandonSeul.id), 'brouillon abandonné seul : libellé en SQL');
      await admisSql(annulerSql(abandonSeul.id), 'brouillon abandonné seul : annulation en SQL');
      const modifie = await b.ok(b.modifierContrat(abandonSeul.id, { libelle: `TEST CR-S2 abandon seul modifié ${b.suffixe()}`, dateSignature: '02-01-2025' }));
      assert.match(modifie.libelle, /^TEST CR-S2 abandon seul modifié/);
      assert.equal((await b.ok(b.changerStatut(abandonSeul.id, 'ANNULE'))).statut, 'ANNULE');

      const brouillonVivant = await contratMensuel('TEST CR-S2 brouillon vivant');
      await b.facturer(brouillonVivant.id, '2025-02-01');
      await b.refuse(() => b.changerStatut(brouillonVivant.id, 'ANNULE'), 409, REFUS.annulationContrat, 'brouillon non abandonné : annulation');
      assert.equal((await refusSql(annulerSql(brouillonVivant.id), 'brouillon non abandonné : annulation en SQL')).message, BASE.contratAnnule);
    });

    // N14 du contrôle du cadrage : une période dont la facture émise a été annulée par son avoir total, puis dont le nouveau
    // brouillon est abandonné, reste « Annulée, à refacturer » (la facture annulée compte, le brouillon abandonné non) ; elle se
    // refacture encore. Écarte : « À facturer » (facture annulée oubliée) et « Brouillon » (brouillon abandonné compté).
    test('N14 : période annulée par son avoir total, puis brouillon abandonné : « Annulée, à refacturer », et la période se refacture encore', async () => {
      const contrat = await contratMensuel('TEST CR-S2 N14');
      const mars = await facturerEtEmettre(contrat.id, '2025-03-01');
      await b.ok(b.avoirTotal(mars.id));
      assert.equal((await periodeDe(contrat.id, '2025-03-01')).statutFacturation, 'ANNULEE_A_REFACTURER');
      const second = await b.facturer(contrat.id, '2025-03-01');
      assert.equal((await periodeDe(contrat.id, '2025-03-01')).statutFacturation, 'BROUILLON');
      await abandonne(second.id);
      const periode = await periodeDe(contrat.id, '2025-03-01');
      assert.deepEqual([periode.statutFacturation, periode.facture, periode.montantsFiges], ['ANNULEE_A_REFACTURER', null, false]);
      const troisieme = await b.facturer(contrat.id, '2025-03-01');
      assert.equal((await b.facture(troisieme.id)).statut, 'BROUILLON');
    });

    // ==================================================================================================================
    // Droits et périmètre (C2, B4) ; refus dans l'ordre de B4, chacun sans écriture.
    // ==================================================================================================================

    // C2 et B4 : chaque compte de l'administration (super administrateur, administrateur, administrateur aussi commercial,
    // directeur) abandonne un brouillon créé par l'administration ; l'assistante technique abandonne le sien ; la seconde
    // assistante abandonne celui de la première (périmètre du poste, non nominatif) ; l'administrateur abandonne celui d'une
    // assistante. Chaque entrée porte son auteur. L'assistante technique (et la seconde) reçoit 404 « Facture introuvable. », sans
    // écriture, sur un brouillon de l'administration. Les sept autres types reçoivent 403 avant toute lecture du motif et de la
    // pièce (motif absent, pièce inconnue) ; sans session, 401 ; une clé d'intégration (tous les scopes), 401 : la route est de
    // session seulement. Écarte : une route ouverte à la seule administration ; une assistante qui abandonnerait hors de son
    // périmètre (pieceVisible absent) ; un 400 ou un 404 rendu avant la garde.
    test('droits : l’administration et l’assistante technique abandonnent dans leur périmètre (journal à leur nom) ; l’assistante reçoit 404 sur un brouillon de l’administration ; 403 aux sept autres types, 401 sans session et par une clé, chacun sans écriture', async () => {
      const contrat = await contratMensuel('TEST CR-S2 droits');
      const periodes = ['2025-01-01', '2025-02-01', '2025-03-01', '2025-04-01', '2025-05-01', '2025-06-01', '2025-07-01', '2025-08-01'];
      const brouillonAdmin = await b.facturer(contrat.id, periodes[0]);
      for (const code of [...ASSISTANTES]) {
        await b.refuse(() => abandonner(brouillonAdmin.id, 'TEST abandon hors périmètre', b.par(code)), 404, REFUS.factureIntrouvable, `${code} : brouillon de l’administration`);
      }
      for (const code of AUTRES_TYPES) {
        await b.refuse(() => abandonner(brouillonAdmin.id, 'TEST abandon sans droit', b.par(code)), 403, REFUS.garde, `${code} : garde`);
        await b.refuse(() => abandonnerBrut(brouillonAdmin.id, {}, b.par(code)), 403, REFUS.garde, `${code} : garde avant le motif`);
        await b.refuse(() => abandonner(randomUUID(), 'TEST abandon sans droit', b.par(code)), 403, REFUS.garde, `${code} : garde avant la pièce`);
      }
      await b.refuse(() => abandonner(brouillonAdmin.id, 'TEST abandon sans session', null), 401, REFUS.authentification, 'sans session');
      const cle = await o.cleIntegration();
      await b.refuse(() => abandonner(brouillonAdmin.id, 'TEST abandon par une clé', b.entete(cle.apiKey)), 401, REFUS.session, 'clé d’intégration');
      assert.equal((await b.facture(brouillonAdmin.id)).statut, 'BROUILLON');

      let rangPeriode = 0;
      for (const code of ADMINISTRATION) {
        const f = rangPeriode === 0 ? brouillonAdmin : await b.facturer(contrat.id, periodes[rangPeriode]);
        rangPeriode += 1;
        const motif = `TEST abandon par ${code}`;
        const res = await b.ok(abandonner(f.id, motif, b.par(code)));
        assert.equal(res.statut, 'ABANDONNEE', code);
        assert.deepEqual((await b.journalEnBase(f.id)).at(-1), { action: ACTION_ABANDON, detail: detailAbandon(contrat.libelle, fr(periodes[rangPeriode - 1]), fr(finDuMois(periodes[rangPeriode - 1])), motif), acteurId: acteur(code) }, `${code} : entrée à son nom`);
      }
      const duPoste = await b.facturer(contrat.id, periodes[rangPeriode], { auth: b.par('AT') });
      await b.ok(abandonner(duPoste.id, 'TEST abandon par l’assistante', b.par('AT')));
      assert.equal((await b.journalEnBase(duPoste.id)).at(-1).acteurId, b.comptes.AT.id);
      const deLaPremiere = await b.facturer(contrat.id, periodes[rangPeriode + 1], { auth: b.par('AT') });
      await b.ok(abandonner(deLaPremiere.id, 'TEST abandon par la seconde assistante', b.par('AT2')));
      assert.equal((await b.journalEnBase(deLaPremiere.id)).at(-1).acteurId, b.comptes.AT2.id);
      const autre = await contratMensuel('TEST CR-S2 droits, assistante');
      const parAssistante = await b.facturer(autre.id, '2025-01-01', { auth: b.par('AT') });
      await b.ok(abandonner(parAssistante.id, 'TEST abandon par l’administrateur', b.par('AD')));
      assert.equal((await b.journalEnBase(parAssistante.id)).at(-1).acteurId, b.comptes.AD.id);
      // L'assistante lit le journal de sa pièce abandonnée ; l'administration aussi.
      assert.deepEqual((await b.journal(duPoste.id, b.par('AT'))).map((e) => e.action), ['CREATION_BROUILLON', ACTION_ABANDON]);
    });

    // C3 et B4 (motif lu avant la pièce, comme le 400 d'un envoi mal formé) : motif absent, nul, non textuel, vide, de 2
    // caractères après retrait des espaces, de 501 caractères (dont un emoji compté pour un), avec un retour à la ligne, une
    // tabulation, un caractère nul ou une espace sans chasse (\p{Cf}) : 400 au message exact, sans écriture ; le même refus sur
    // une pièce inconnue, émise, d'une autre origine, et pour l'assistante sur une pièce de l'administration (et non 404, 409 ni
    // 400 de nature). Bornes admises : 3 caractères ; 500 caractères dont un emoji (501 unités UTF-16), écrits tels quels au
    // journal. Écarte : un motif facultatif ; une longueur comptée en unités UTF-16 (emoji compté deux fois) ; une borne stricte ;
    // un refus après la lecture de la pièce.
    test('motif : absent, non textuel, trop court, trop long ou avec un caractère de contrôle refusé 400 au message exact, sans écriture, avant la pièce ; 3 et 500 caractères admis, emoji compté pour un', async () => {
      const contrat = await contratMensuel('TEST CR-S2 motif');
      const brouillon = await b.facturer(contrat.id, '2025-01-01');
      const invalides = [
        ['corps vide', {}], ['motif nul', { motif: null }], ['motif nombre', { motif: 12345 }], ['motif tableau', { motif: ['TEST motif'] }], ['motif vide', { motif: '' }],
        ['2 caractères après retrait des espaces', { motif: '   ab   ' }], ['501 caractères dont un emoji', { motif: `😀${'a'.repeat(500)}` }],
        ['retour à la ligne', { motif: 'TEST motif\nsur deux lignes' }], ['tabulation', { motif: 'TEST\tmotif' }], ['caractère nul', { motif: 'TEST\u0000motif' }],
        ['espace sans chasse', { motif: 'TEST motif​' }],
      ];
      for (const [quoi, corps] of invalides) await b.refuse(() => abandonnerBrut(brouillon.id, corps), 400, ABANDON.motif, `motif : ${quoi}`);
      const emise = await facturerEtEmettre(contrat.id, '2025-02-01');
      const horsAffaire = await b.factureHorsAffaire();
      for (const [quoi, id, auth] of [['pièce inconnue', randomUUID(), b.par('SA')], ['facture émise', emise.id, b.par('SA')], ['autre origine', horsAffaire.id, b.par('SA')], ['assistante, pièce de l’administration', brouillon.id, b.par('AT')]]) {
        await b.refuse(() => abandonnerBrut(id, { motif: 'ab' }), 400, ABANDON.motif, `motif avant la pièce : ${quoi}`);
        await b.refuse(() => abandonnerBrut(id, {}, auth), 400, ABANDON.motif, `corps vide avant la pièce : ${quoi}`);
      }
      await b.ok(abandonner(brouillon.id, 'abc'));
      assert.equal((await b.journalEnBase(brouillon.id)).at(-1).detail, detailAbandon(contrat.libelle, '01-01-2025', '31-01-2025', 'abc'));
      const long = `😀${'é'.repeat(499)}`;
      assert.deepEqual([[...long].length, long.length], [500, 501]);
      const second = await b.facturer(contrat.id, '2025-03-01');
      await b.ok(abandonner(second.id, long));
      assert.equal((await b.journalEnBase(second.id)).at(-1).detail, detailAbandon(contrat.libelle, '01-03-2025', '31-03-2025', long));
    });

    // Périmètre, point 2, et B4 : facture inconnue, 404 ; avoir d'une facture d'échéance (avoir total, `origine`
    // CONTRAT_RECURRENT, émis) : 400 « Un avoir ne s'abandonne pas… », la nature lue avant le statut ; facture d'échéance émise,
    // réglée ou annulée, et facture émise d'une autre origine (hors affaire) : 409 « Seul un brouillon s'abandonne : une facture
    // émise s'annule par un avoir. » ; brouillon déjà abandonné : 409 « Ce brouillon est déjà abandonné. » ; l'assistante sur une
    // pièce de l'administration (émise, hors affaire) : 404 avant la nature et le statut. Chacun sans écriture (empreinte de toute
    // la base). Depuis le lot V1 de #352, le brouillon hors affaire s'abandonne (factures-abandon-brouillon.test.mjs) : il n'est
    // plus un refus de nature, et la facture hors affaire émise reçoit le refus de statut. Écarte : un 500 rendu par la contrainte
    // en base (abandon d'une pièce émise tenté) ; un 409 pour l'avoir, émis ; l'abandon d'une facture numérotée.
    test('refus dans l’ordre : inconnue 404 ; avoir 400 ; facture émise (d’échéance ou hors affaire), réglée ou annulée 409 ; déjà abandonnée 409 ; assistante hors périmètre 404 avant la nature et le statut — chacun sans écriture', async () => {
      const contrat = await contratMensuel('TEST CR-S2 refus');
      await b.refuse(() => abandonner(randomUUID(), 'TEST pièce inconnue'), 404, REFUS.factureIntrouvable, 'facture inconnue');
      const horsAffaireEmise = await b.emise((await b.factureHorsAffaire()).id);
      await b.refuse(() => abandonner(horsAffaireEmise.id, 'TEST autre origine émise'), 409, ABANDON.statut, 'facture hors affaire émise');
      const emise = await facturerEtEmettre(contrat.id, '2025-01-01');
      await b.refuse(() => abandonner(emise.id, 'TEST facture émise'), 409, ABANDON.statut, 'facture d’échéance émise');
      await b.refuse(() => abandonner(emise.id, 'TEST facture émise', b.par('AT')), 404, REFUS.factureIntrouvable, 'assistante : facture émise de l’administration');
      await b.refuse(() => abandonner(horsAffaireEmise.id, 'TEST autre origine', b.par('AT')), 404, REFUS.factureIntrouvable, 'assistante : facture hors affaire de l’administration');
      const annulee = await facturerEtEmettre(contrat.id, '2025-02-01');
      const { avoir } = await b.ok(b.avoirTotal(annulee.id));
      assert.deepEqual([(await b.facture(avoir.id)).type, (await b.facture(avoir.id)).origine, (await b.facture(avoir.id)).statut], ['AVOIR', 'CONTRAT_RECURRENT', 'EMISE']);
      await b.refuse(() => abandonner(annulee.id, 'TEST facture annulée'), 409, ABANDON.statut, 'facture d’échéance annulée');
      await b.refuse(() => abandonner(avoir.id, 'TEST avoir'), 400, ABANDON.nature, 'avoir d’une facture d’échéance');
      const reglee = await facturerEtEmettre(contrat.id, '2025-03-01');
      const ttc = Number((await b.facture(reglee.id)).totalTtc);
      await b.ok(b.appeler('post', '/reglements', { clientId: b.client.id, dateReglement: fr(b.jour), montant: ttc, moyen: 'VIREMENT', reference: `TEST-CRS2-${b.suffixe()}`, affectations: [{ factureId: reglee.id, montant: ttc }] }), 201);
      assert.equal((await b.facture(reglee.id)).statut, 'REGLEE');
      await b.refuse(() => abandonner(reglee.id, 'TEST facture réglée'), 409, ABANDON.statut, 'facture d’échéance réglée');
      const brouillon = await b.facturer(contrat.id, '2025-04-01');
      await abandonne(brouillon.id);
      await b.refuse(() => abandonner(brouillon.id, 'TEST deuxième abandon'), 409, ABANDON.dejaAbandonne, 'déjà abandonnée');
      await b.refuse(() => abandonner(brouillon.id, 'TEST deuxième abandon', b.par('DIR')), 409, ABANDON.dejaAbandonne, 'déjà abandonnée, directeur');
    });

    // QN-5 A, mot pour mot dans la question posée : « permettre d'abandonner un brouillon non numéroté » ; cadrage, garde de statut
    // (« brouillon », « numéro nul ») et contrainte Facture_abandon_check. Un brouillon d'échéance porteur d'un numéro n'existe pas
    // par l'API (le numéro se prend à l'émission), mais la base l'admet en SQL direct (aucune contrainte « brouillon ⇒ sans
    // numéro ») : posé ici à la main, il est refusé 409 au message de la garde de statut, sans écriture. Écarte une garde qui ne
    // regarderait que le statut : la base refuserait alors l'abandon par sa contrainte, rendu en 500.
    test('refus : un brouillon d’échéance porteur d’un numéro (posé en SQL direct) ne s’abandonne pas — 409 de la garde de statut, sans écriture', async () => {
      const contrat = await contratMensuel('TEST CR-S2 brouillon numéroté');
      const brouillon = await b.facturer(contrat.id, '2025-01-01');
      const numero = `TEST-CRS2-${b.suffixe()}`;
      await b.pool.query('UPDATE "Facture" SET "numero" = $1 WHERE "id" = $2', [numero, brouillon.id]);
      assert.deepEqual([(await b.facture(brouillon.id)).statut, (await b.facture(brouillon.id)).numero], ['BROUILLON', numero], 'état anormal posé en SQL');
      await b.refuse(() => abandonner(brouillon.id, 'TEST brouillon numéroté'), 409, ABANDON.statut, 'brouillon porteur d’un numéro');
      assert.deepEqual([(await b.facture(brouillon.id)).statut, (await b.echeancesDeFacture(brouillon.id)).map((e) => e.annulee)], ['BROUILLON', [false]]);
    });

    // N7 du contrôle du cadrage (refus propres au statut abandonné) et C5 : sur un brouillon abandonné, l'émission, la
    // modification des mentions (PATCH …/brouillon, corps valide) et celle d'une ligne (PATCH …/lignes/:ligneId, unité) sont
    // refusées 409 « Ce brouillon a été abandonné : il ne se modifie plus et ne s'émet pas. », par l'administration comme par
    // l'assistante sur sa pièce ; le PDF et l'envoi (lecture et enregistrement) 409 « Le document est disponible uniquement pour
    // une facture émise. » ; l'annulation, l'avoir partiel et le règlement reçoivent leur refus existant (409) ; aucun numéro
    // consommé, rien d'écrit. Écarte : un brouillon abandonné qui s'émettrait (numéro pris) ou se modifierait ; le refus générique
    // « Seul un brouillon peut être émis. » (N7) ; un document imprimé pour une pièce jamais émise.
    test('brouillon abandonné : émission, mentions et ligne refusées 409 « Ce brouillon a été abandonné… » ; PDF, envoi, annulation, avoir partiel et règlement refusés 409 ; rien d’écrit, aucun numéro', async () => {
      const contrat = await contratMensuel('TEST CR-S2 pièce abandonnée');
      const brouillon = await b.facturer(contrat.id, '2025-03-01');
      await abandonne(brouillon.id);
      const [{ id: ligneId }] = await b.lignesFacture(brouillon.id);
      const sequence = await b.sequence(annee());
      for (const code of ['SA', 'AD', 'DIR']) {
        await b.refuse(() => b.emettre(brouillon.id, b.par(code)), 409, ABANDON.pieceAbandonnee, `${code} : émission`);
        await b.refuse(() => b.modifierBrouillon(brouillon.id, { datePrestation: '15-03-2025' }, b.par(code)), 409, ABANDON.pieceAbandonnee, `${code} : mentions`);
        await b.refuse(() => o.patch(brouillon.id, ligneId, { unite: 'TEST unité' }, b.par(code)), 409, ABANDON.pieceAbandonnee, `${code} : ligne`);
      }
      const document = (id, auth = b.par('SA')) => b.request(b.app).get(`/api/factures/${id}/document.pdf`).set(auth);
      await b.refuse(() => document(brouillon.id), 409, REFUS_DOCUMENT, 'PDF');
      await b.refuse(() => b.appeler('get', `/factures/${brouillon.id}/envois`), 409, REFUS_DOCUMENT, 'lecture des envois');
      await b.refuse(() => b.appeler('post', `/factures/${brouillon.id}/envois`, { destinataire: 'contact-crs2@iris.test' }), 409, REFUS_DOCUMENT, 'envoi');
      await b.refuse(() => b.avoirTotal(brouillon.id), 409, REFUS_ANNULATION, 'annulation');
      await b.refuse(() => b.avoirPartiel(brouillon.id, [{ designation: 'TEST avoir', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }]), 409, REFUS_AVOIR_PARTIEL, 'avoir partiel');
      await b.refuse(() => b.appeler('post', '/reglements', { clientId: b.client.id, dateReglement: fr(b.jour), montant: 120, moyen: 'VIREMENT', reference: `TEST-CRS2-${b.suffixe()}`, affectations: [{ factureId: brouillon.id, montant: 120 }] }), 409, REFUS_REGLEMENT, 'règlement');
      assert.equal(await b.sequence(annee()), sequence, 'aucun numéro consommé');
      // L'assistante, sur la pièce abandonnée de son poste : mêmes refus.
      const duPoste = await b.facturer(contrat.id, '2025-04-01', { auth: b.par('AT') });
      await abandonne(duPoste.id, 'TEST abandon par l’assistante', b.par('AT'));
      await b.refuse(() => b.emettre(duPoste.id, b.par('AT')), 409, ABANDON.pieceAbandonnee, 'AT : émission');
      await b.refuse(() => b.modifierBrouillon(duPoste.id, { datePrestation: '15-04-2025' }, b.par('AT')), 409, ABANDON.pieceAbandonnee, 'AT : mentions');
      await b.refuse(() => document(duPoste.id, b.par('AT')), 409, REFUS_DOCUMENT, 'AT : PDF');
      await b.refuse(() => document(brouillon.id, b.par('AT')), 404, REFUS.factureIntrouvable, 'AT : PDF d’une pièce abandonnée de l’administration');
      assert.deepEqual((await b.facture(brouillon.id)).statut, 'ABANDONNEE');
    });

    // ==================================================================================================================
    // Gardes en base (B2 ; inventaire de la section 6.1 du contrôle du cadrage), par SQL direct dans des transactions annulées.
    // ==================================================================================================================

    // B2 : la base admet l'abandon d'un brouillon d'échéance (aucune copie, identité, écriture ni contrôle de cohérence exigé,
    // contraintes différées comprises) et libère ses échéances dans la même transaction. Depuis le lot V1 de #352 (migration
    // 20270102200000_abandon_tout_brouillon), elle admet aussi ABANDONNEE pour une autre origine, comme un brouillon hors affaire
    // (état d'avant : refusé par Facture_abandon_check, 23514) ; la portée de la contrainte est éprouvée par le test suivant et par
    // factures-abandon-brouillon.test.mjs. Écarte : un abandon que les gardes de l'émission refuseraient (copies, identité,
    // équilibre des écritures, cohérence) ; une libération laissée à l'application.
    test('base : abandon d’un brouillon d’échéance admis en SQL direct, échéances libérées dans la même transaction ; ABANDONNEE admis aussi sur un brouillon d’une autre origine (lot V1 de #352)', async () => {
      const contrat = await contratMensuel('TEST CR-S2 base abandon');
      const f = await b.facturer(contrat.id, '2025-04-01');
      const effet = await dansTransaction(async (c) => {
        await c.query('UPDATE "Facture" SET "statut" = \'ABANDONNEE\' WHERE "id" = $1', [f.id]);
        const annulees = (await c.query('SELECT "annulee" FROM "EcheanceFacturee" WHERE "factureId" = $1', [f.id])).rows.map((e) => e.annulee);
        await c.query('SET CONSTRAINTS ALL IMMEDIATE');
        return annulees;
      });
      assert.deepEqual(effet, [true], 'échéance libérée par la base, dans la transaction de l’abandon');
      assert.deepEqual([(await b.facture(f.id)).statut, (await b.echeancesDeFacture(f.id)).map((e) => e.annulee)], ['BROUILLON', [false]], 'transaction annulée : rien n’est resté');
      const horsAffaire = await b.factureHorsAffaire();
      await admisSql(sql('UPDATE "Facture" SET "statut" = \'ABANDONNEE\' WHERE "id" = $1', [horsAffaire.id]), 'brouillon hors affaire abandonné en SQL');
      assert.equal((await b.facture(horsAffaire.id)).statut, 'BROUILLON', 'transaction annulée : rien n’est resté');
    });

    // Audit des montants (mutants D9, D10 et D11) : la portée de Facture_abandon_check, condition par condition, en SQL direct
    // (états anormaux, écrits dans des transactions annulées ; l'API ne les produit pas). Refusés 23514 au nom de la contrainte :
    // l'abandon d'un brouillon d'échéance porteur d'un numéro (numéro consommé par une pièce jamais émise : continuité de la
    // numérotation) ; celui d'un avoir brouillon d'origine « contrat récurrent » (un avoir abandonné, qui n'est plus
    // « BROUILLON », serait compté parmi les avoirs émis par reste_du_facture, le plafond des avoirs et soldesFactures, qui
    // retiennent statut <> 'BROUILLON' : reste dû et plafond faussés) ; celui d'un brouillon aux écritures scellées. Témoin : le
    // même brouillon, sans numéro ni scellement, s'abandonne (test « base : abandon d'un brouillon d'échéance admis »).
    // Écarte une contrainte qui ne garderait que l'origine.
    test('base : Facture_abandon_check refuse l’abandon d’un brouillon numéroté, d’un avoir brouillon d’échéance et d’un brouillon scellé (23514, SQL direct)', async () => {
      const contrat = await contratMensuel('TEST CR-S2 base portée');
      const emise = await facturerEtEmettre(contrat.id, '2025-01-01');
      const f = await b.facturer(contrat.id, '2025-02-01');
      const abandonSql = (id) => sql('UPDATE "Facture" SET "statut" = \'ABANDONNEE\' WHERE "id" = $1', [id]);
      const attendu = ['23514', 'Facture_abandon_check'];
      const numerote = await refusSql([sql('UPDATE "Facture" SET "numero" = $2 WHERE "id" = $1', [f.id, `TEST-CRS2-${b.suffixe()}`]), abandonSql(f.id)], 'brouillon numéroté abandonné');
      assert.deepEqual([numerote.code, numerote.constraint], attendu, JSON.stringify(numerote));
      const scelle = await refusSql([sql('UPDATE "Facture" SET "ecrituresScellees" = true WHERE "id" = $1', [f.id]), abandonSql(f.id)], 'brouillon scellé abandonné');
      assert.deepEqual([scelle.code, scelle.constraint], attendu, JSON.stringify(scelle));
      const idAvoir = randomUUID();
      const avoirBrouillon = sql(`INSERT INTO "Facture" SELECT (jsonb_populate_record(NULL::"Facture", to_jsonb(f) || jsonb_build_object('id', $2::text, 'type', 'AVOIR',
        'factureOrigineId', $3::text, 'echeanceDebut', NULL, 'totalHt', 10, 'totalTva', 2, 'totalTtc', 12))).* FROM "Facture" f WHERE f."id" = $1`, [f.id, idAvoir, emise.id]);
      await admisSql([avoirBrouillon], 'témoin : avoir brouillon d’échéance écrit en SQL', { immediat: false });
      const avoir = await refusSql([avoirBrouillon, abandonSql(idAvoir)], 'avoir brouillon abandonné', { immediat: false });
      assert.deepEqual([avoir.code, avoir.constraint], attendu, JSON.stringify(avoir));
      assert.deepEqual([(await b.facture(f.id)).statut, (await b.facture(f.id)).numero, (await b.facture(emise.id)).statut], ['BROUILLON', null, 'EMISE'], 'transactions annulées : rien n’est resté');
    });

    // B2 : une pièce ne naît pas abandonnée. La copie en SQL d'une facture abandonnée, au statut ABANDONNEE, est refusée par le
    // cycle des pièces (message exact) ; la même copie au statut BROUILLON passe les contraintes immédiates, l'index de la période
    // excluant le brouillon abandonné qu'elle double (Facture_echeance_contrat_recurrent_unique). Écarte : une pièce abandonnée
    // insérée sans brouillon ni journal (la contrainte de portée seule ne la refuserait pas : origine, type et numéro conformes) ;
    // un index qui compterait le brouillon abandonné.
    test('base : l’insertion d’une facture ABANDONNEE est refusée par le cycle des pièces ; la même copie au statut BROUILLON passe l’index de la période', async () => {
      const contrat = await contratMensuel('TEST CR-S2 base insertion');
      const f = await b.facturer(contrat.id, '2025-05-01');
      await abandonne(f.id);
      const copie = (statut) => sql(`INSERT INTO "Facture" SELECT (jsonb_populate_record(NULL::"Facture", to_jsonb(f) || jsonb_build_object('id', $2::text, 'statut', $3::text))).*
        FROM "Facture" f WHERE f."id" = $1`, [f.id, randomUUID(), statut]);
      const erreur = await refusSql(copie('ABANDONNEE'), 'copie au statut ABANDONNEE', { immediat: false });
      assert.equal(erreur.message, BASE.insertion);
      await admisSql(copie('BROUILLON'), 'copie au statut BROUILLON (témoin, contraintes immédiates)', { immediat: false });
    });

    // B2 : ABANDONNEE est final, et seul un brouillon s'abandonne. Refusés en SQL direct : émise → ABANDONNEE ; ABANDONNEE →
    // BROUILLON, EMISE, REGLEE et ANNULEE. Témoin : BROUILLON → ABANDONNEE admis (test précédent). Écarte un cycle qui laisserait
    // revenir ou numéroter un brouillon abandonné, ou abandonner une pièce numérotée.
    test('base : transitions hors du cycle refusées (émise → ABANDONNEE ; ABANDONNEE → BROUILLON, EMISE, REGLEE, ANNULEE)', async () => {
      const contrat = await contratMensuel('TEST CR-S2 base transitions');
      const emise = await facturerEtEmettre(contrat.id, '2025-06-01');
      // Le cycle des pièces refuse le premier (déclencheur BEFORE, avant la contrainte Facture_abandon_check, qui le refuserait
      // aussi) : son message exact prouve la garde du cycle elle-même, et non la seule contrainte.
      const emiseAbandonnee = await refusSql(sql('UPDATE "Facture" SET "statut" = \'ABANDONNEE\' WHERE "id" = $1', [emise.id]), 'émise → ABANDONNEE');
      assert.equal(emiseAbandonnee.message, BASE.transition('EMISE', 'ABANDONNEE'));
      await refusSql(sql('UPDATE "Facture" SET "statut" = \'ABANDONNEE\', "numero" = NULL, "annee" = NULL WHERE "id" = $1', [emise.id]), 'émise → ABANDONNEE, numéro retiré');
      const f = await b.facturer(contrat.id, '2025-07-01');
      await abandonne(f.id);
      // Message attendu quand le cycle des pièces est la première garde qui refuse ; vers REGLEE, la garde des règlements
      // (« ne passe à « réglée » que soldée… ») refuse avant lui, et vers BROUILLON, celle des mentions figées peut le précéder.
      const messages = { BROUILLON: /hors du cycle des pièces|ne redevient jamais brouillon/, EMISE: BASE.transition('ABANDONNEE', 'EMISE'), REGLEE: /hors du cycle des pièces|réglée/, ANNULEE: BASE.transition('ABANDONNEE', 'ANNULEE') };
      for (const [statut, attendu] of Object.entries(messages)) {
        const erreur = await refusSql(sql('UPDATE "Facture" SET "statut" = $2 WHERE "id" = $1', [f.id, statut]), `ABANDONNEE → ${statut}`);
        if (typeof attendu === 'string') assert.equal(erreur.message, attendu, `ABANDONNEE → ${statut}`);
        else assert.match(erreur.message, attendu, `ABANDONNEE → ${statut} : ${erreur.message}`);
      }
      assert.equal((await b.facture(f.id)).statut, 'ABANDONNEE');
    });

    // B2 (figement de l'en-tête et des montants, comme une pièce émise) : sur une facture abandonnée, la mise à jour de la date
    // d'échéance, des trois totaux, de la période couverte, de la date de la prestation, de la référence d'achat ou de la raison
    // sociale copiée est refusée en SQL direct ; la même mise à jour sur un brouillon d'échéance du même contrat passe (témoin).
    // Écarte une pièce abandonnée dont on pourrait réécrire les montants ou les mentions.
    test('base : en-tête et montants d’une facture abandonnée figés (UPDATE refusé) ; la même mise à jour sur un brouillon passe', async () => {
      const contrat = await contratMensuel('TEST CR-S2 base figement');
      const abandon = await b.facturer(contrat.id, '2025-08-01');
      await abandonne(abandon.id);
      const temoin = await b.facturer(contrat.id, '2025-09-01');
      const essais = (id, debut) => [
        ['date d’échéance', sql('UPDATE "Facture" SET "dateEcheance" = "dateEcheance" + interval \'1 day\' WHERE "id" = $1', [id])],
        ['totaux', sql('UPDATE "Facture" SET "totalHt" = "totalHt" + 1, "totalTva" = "totalTva" + 0.2, "totalTtc" = "totalTtc" + 1.2 WHERE "id" = $1', [id])],
        ['période couverte', sql('UPDATE "Facture" SET "periodeDebut" = $2::date, "datePrestation" = $2::date WHERE "id" = $1', [id, lendemain(debut)])],
        ['date de la prestation', sql('UPDATE "Facture" SET "datePrestation" = $2::date WHERE "id" = $1', [id, lendemain(debut)])],
        ['référence d’achat', sql('UPDATE "Facture" SET "referenceAchat" = \'TEST-REF-SQL\' WHERE "id" = $1', [id])],
        ['raison sociale', sql('UPDATE "Facture" SET "clientRaisonSociale" = \'TEST Raison sociale SQL\' WHERE "id" = $1', [id])],
      ];
      for (const [quoi, requete] of essais(abandon.id, '2025-08-01')) await refusSql(requete, `facture abandonnée : ${quoi}`);
      for (const [quoi, requete] of essais(temoin.id, '2025-09-01')) await admisSql(requete, `brouillon : ${quoi}`, { immediat: false });
    });

    // B2 (figer_contenu_facture_emise à l'insertion, verifier_insertion_ecriture_facture) : sur une facture abandonnée, l'insertion
    // d'une ventilation de TVA et celle d'une écriture comptable (message exact) sont refusées, la modification et la suppression
    // de sa ligne aussi, et l'insertion d'une ligne ; les mêmes insertions sur un brouillon d'échéance passent (témoins). Pour
    // isoler la garde de la ligne nouvelle de celle des lignes d'échéance (garder_ligne_facture_echeance), un brouillon
    // CONTRAT_RECURRENT sans échéance est écrit, abandonné et complété dans une même transaction annulée : la ligne y est refusée,
    // et admise sans l'abandon. Écarte une pièce abandonnée que l'on compléterait (ventilation, écritures, lignes) alors qu'elle
    // ne s'émet plus.
    test('base : ligne, ventilation et écriture refusées sur une facture abandonnée (insertion ; ligne modifiée ou supprimée) ; admises sur un brouillon (témoins)', async () => {
      const contrat = await contratMensuel('TEST CR-S2 base contenu');
      const abandon = await b.facturer(contrat.id, '2025-10-01');
      await abandonne(abandon.id);
      const temoin = await b.facturer(contrat.id, '2025-11-01');
      const ventilation = (id) => sql('INSERT INTO "FactureVentilationTva" ("id", "factureId", "tauxTva", "totalHt", "totalTva", "totalTtc") VALUES ($1, $2, 5.5, 10, 0.55, 10.55)', [randomUUID(), id]);
      const ecriture = (id) => sql(`INSERT INTO "EcritureFacture" ("id", "factureId", "ordre", "cle", "tauxTva", "journalCode", "compteNum", "compteLib", "debit", "credit")
        VALUES ($1, $2, 90, 'CLIENT', NULL, 'VE', '411000', 'TEST Clients', 1, 0)`, [randomUUID(), id]);
      await refusSql(ventilation(abandon.id), 'ventilation sur la facture abandonnée');
      assert.equal((await refusSql(ecriture(abandon.id), 'écriture sur la facture abandonnée')).message, BASE.ecriture);
      const [l] = await b.lignesFacture(abandon.id);
      await refusSql(sql('UPDATE "FactureLigne" SET "designation" = \'TEST désignation SQL\' WHERE "id" = $1', [l.id]), 'ligne modifiée');
      await refusSql(sql('DELETE FROM "FactureLigne" WHERE "id" = $1', [l.id]), 'ligne supprimée');
      await refusSql(sql(`INSERT INTO "FactureLigne" ("id", "factureId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt", "tauxTva", "totalHt", "totalTtc")
        VALUES ($1, $2, 9, 'TEST ligne SQL', 'PRESTATION', 1, 10, 20, 10, 12)`, [randomUUID(), abandon.id]), 'ligne ajoutée');
      await admisSql(ventilation(temoin.id), 'ventilation sur un brouillon');
      await admisSql(ecriture(temoin.id), 'écriture sur un brouillon');
      // Brouillon CONTRAT_RECURRENT sans échéance, écrit en SQL (période libre du contrat), abandonné puis complété d'une ligne.
      const idF = randomUUID();
      const facture = sql(`INSERT INTO "Facture" ("id", "clientId", "clientRaisonSociale", "statut", "type", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc", "origine",
        "contratRecurrentId", "echeanceDebut", "periodeDebut", "periodeFin", "datePrestation", "creeParType", "createdById", "updatedAt")
        VALUES ($1, $2, 'TEST SQL', 'BROUILLON', 'FACTURE', $3::date, $3::date, 0, 0, 0, 'CONTRAT_RECURRENT', $4, '2025-12-01'::date, '2025-12-01'::date, '2025-12-31'::date, '2025-12-31'::date,
        'SUPERADMIN', $5, now())`, [idF, b.client.id, b.jour, contrat.id, b.secours.id]);
      const nouvelleLigne = sql(`INSERT INTO "FactureLigne" ("id", "factureId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt", "tauxTva", "totalHt", "totalTtc")
        VALUES ($1, $2, 0, 'TEST ligne SQL', 'PRESTATION', 1, 10, 20, 10, 12)`, [randomUUID(), idF]);
      const abandonSql = sql('UPDATE "Facture" SET "statut" = \'ABANDONNEE\' WHERE "id" = $1', [idF]);
      await admisSql([facture, nouvelleLigne], 'témoin : ligne sur un brouillon sans échéance', { immediat: false });
      await refusSql([facture, abandonSql, nouvelleLigne], 'ligne sur un brouillon sans échéance, abandonné', { immediat: false });
      await refusSql([facture, abandonSql, ventilation(idF)], 'ventilation sur un brouillon sans échéance, abandonné', { immediat: false });
    });

    // B2 et B5 : l'échéance libérée par l'abandon ne se modifie plus (`annulee` remis à faux, montant) : refusé au nouveau message
    // de figer_echeance_facturee, qui nomme l'abandon. Écarte une libération réversible à la main, et l'ancien message (« seul
    // l'avoir total de sa facture la libère »), faux depuis le lot.
    test('base : l’échéance libérée par l’abandon est immuable (annulee remis à faux, montant), au message qui nomme l’abandon', async () => {
      const contrat = await contratMensuel('TEST CR-S2 base échéance');
      const f = await b.facturer(contrat.id, '2025-12-01');
      await abandonne(f.id);
      const [e] = await b.echeancesDeFacture(f.id);
      assert.equal(e.annulee, true);
      assert.equal((await refusSql(sql('UPDATE "EcheanceFacturee" SET "annulee" = false WHERE "id" = $1', [e.id]), 'annulee remis à faux')).message, BASE.echeance);
      assert.equal((await refusSql(sql('UPDATE "EcheanceFacturee" SET "montantHt" = 99, "montantBaseHt" = 99 WHERE "id" = $1', [e.id]), 'montant')).message, BASE.echeance);
      // Avant l'abandon, le même message vaut pour une échéance vivante.
      const vivant = await b.facturer(contrat.id, '2025-11-01');
      const [ev] = await b.echeancesDeFacture(vivant.id);
      assert.equal((await refusSql(sql('UPDATE "EcheanceFacturee" SET "annulee" = true WHERE "id" = $1', [ev.id]), 'annulation à la main')).message, BASE.echeance);
    });

    // ==================================================================================================================
    // Concurrence (B3) : la facture d'abord, puis le contrat, comme l'émission.
    // ==================================================================================================================

    // B3 : abandon et émission du même brouillon. Ordre forcé : une transaction du test tient la ligne de la facture (FOR UPDATE) ;
    // la première demande lancée s'y bloque, puis la seconde (arbre de blocage de la transaction tenante, aides/verrous.mjs) ; le
    // verrou relâché, la première passe. Abandon d'abord : 200 puis émission 409 « Ce brouillon a été abandonné… » ; émission
    // d'abord : 200 puis abandon 409 « Seul un brouillon s'abandonne… ». Puis trois paires lancées ensemble sans ordre forcé :
    // toujours une réponse 200 et une 409, jamais 500. L'état final est cohérent : abandonné sans numéro, ou émis numéroté avec
    // son échéance vivante. Écarte un interblocage (verrou du contrat pris avant celui de la facture : 40P01 rendu en 500) et une
    // pièce à la fois émise et abandonnée.
    test('B3 : abandon et émission simultanés du même brouillon donnent 200 et 409, jamais 500, dans les deux ordres ; l’état final est abandonné sans numéro ou émis numéroté', async () => {
      const contrat = await contratMensuel('TEST CR-S2 concurrence');
      const periodes = Array.from({ length: 5 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}-01`);
      const lancer = (requete) => requete.then((r) => r);
      const emission = (id) => b.emettre(id);
      const abandon = (id) => abandonner(id, 'TEST abandon concurrent');
      const etatFinal = async (id) => {
        const f = await b.facture(id);
        const echeances = (await b.echeancesDeFacture(id)).map((e) => e.annulee);
        if (f.statut === 'ABANDONNEE') assert.deepEqual([f.numero, echeances], [null, [true]], `${id} : abandonné sans numéro, échéance libérée`);
        else assert.deepEqual([f.statut, Boolean(f.numero), echeances], ['EMISE', true, [false]], `${id} : émis numéroté, échéance vivante`);
        return f.statut;
      };
      const ordreForce = async (premier, second, debut) => {
        const f = await b.facturer(contrat.id, debut);
        const tenue = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT 1 FROM "Facture" WHERE "id" = ${f.id} FOR UPDATE`, { contexte: 'verrou de la facture tenu par le test' });
        let reponses;
        try {
          const p1 = lancer(premier(f.id));
          assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), 'la première demande attend le verrou de la facture');
          const p2 = lancer(second(f.id));
          assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 2 }), 'la seconde demande attend aussi');
          tenue.liberer();
          await tenue.fin;
          reponses = await Promise.all([p1, p2]);
        } finally {
          tenue.liberer();
          await tenue.fin.catch(() => {});
        }
        return { f, reponses };
      };
      {
        const { f, reponses: [a, e] } = await ordreForce(abandon, emission, periodes[0]);
        assert.deepEqual([a.status, e.status, e.body.error], [200, 409, ABANDON.pieceAbandonnee], JSON.stringify([a.body, e.body]));
        assert.equal(await etatFinal(f.id), 'ABANDONNEE');
      }
      {
        const { f, reponses: [e, a] } = await ordreForce(emission, abandon, periodes[1]);
        assert.deepEqual([e.status, a.status, a.body.error], [200, 409, ABANDON.statut], JSON.stringify([e.body, a.body]));
        assert.equal(await etatFinal(f.id), 'EMISE');
      }
      for (const debut of periodes.slice(2)) {
        const f = await b.facturer(contrat.id, debut);
        const [a, e] = await Promise.all([lancer(abandon(f.id)), lancer(emission(f.id))]);
        assert.deepEqual([a.status, e.status].sort(), [200, 409], `${debut} : ${JSON.stringify([a.body, e.body])}`);
        const statut = await etatFinal(f.id);
        if (statut === 'ABANDONNEE') assert.deepEqual([a.status, e.body.error], [200, ABANDON.pieceAbandonnee]);
        else assert.deepEqual([e.status, a.body.error], [200, ABANDON.statut]);
      }
    });

    // B3 (suite) : l'abandon prend aussi le contrat (FOR SHARE), après la facture. Une transaction du test tient le contrat
    // (FOR UPDATE, comme la création d'un brouillon, la modification ou l'annulation du contrat, qui le verrouillent en
    // premier) : l'abandon l'attend (arbre de blocage), sans rien avoir écrit de visible ; le verrou relâché, il passe (200).
    // Écarte un abandon qui ne prendrait pas le contrat : il passerait pendant qu'une opération du contrat est en cours, qui
    // lirait alors un brouillon encore vivant (création refusée « déjà facturée », modification refusée) au lieu d'attendre.
    test('B3 : l’abandon attend la fin d’une transaction qui tient le contrat, puis passe ; pendant l’attente, le brouillon reste vivant pour les autres lecteurs', async () => {
      const contrat = await contratMensuel('TEST CR-S2 verrou du contrat');
      const f = await b.facturer(contrat.id, '2025-01-01');
      const tenue = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT 1 FROM "ContratRecurrent" WHERE "id" = ${contrat.id} FOR UPDATE`, { contexte: 'verrou du contrat tenu par le test' });
      let reponse;
      try {
        const enCours = abandonner(f.id, 'TEST abandon qui attend le contrat').then((r) => r);
        assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), 'l’abandon attend le verrou du contrat');
        assert.deepEqual([(await b.facture(f.id)).statut, (await b.echeancesDeFacture(f.id)).map((e) => e.annulee)], ['BROUILLON', [false]], 'pendant l’attente : brouillon et échéance vivants');
        tenue.liberer();
        await tenue.fin;
        reponse = await enCours;
      } finally {
        tenue.liberer();
        await tenue.fin.catch(() => {});
      }
      assert.equal(reponse.status, 200, JSON.stringify(reponse.body));
      assert.deepEqual([(await b.facture(f.id)).statut, (await b.echeancesDeFacture(f.id)).map((e) => e.annulee)], ['ABANDONNEE', [true]]);
    });

    // Suivi de l'audit des droits de #922 (T1) : le journal d'un brouillon abandonné de l'administration suit le périmètre de la
    // pièce (404 pour les assistantes, 403 pour les sept autres types, sans écriture) ; l'assistante reçoit le refus propre au
    // brouillon abandonné sur la ligne de sa pièce (409), comme l'administration. Écarte un journal lisible hors du poste et une
    // ligne modifiable par l'assistante sur sa pièce abandonnée.
    test('suivi T1 : journal d’un brouillon abandonné de l’administration, 404 aux assistantes et 403 aux autres types ; ligne de sa pièce abandonnée refusée 409 à l’assistante', async () => {
      const contrat = await contratMensuel('TEST CR-S2 suivi T1');
      const deLAdministration = await b.facturer(contrat.id, '2025-01-01');
      await abandonne(deLAdministration.id);
      const journal = (code) => b.appeler('get', `/factures/${deLAdministration.id}/journal`, undefined, b.par(code));
      for (const code of ASSISTANTES) await b.refuse(() => journal(code), 404, REFUS.factureIntrouvable, `${code} : journal hors de son poste`);
      for (const code of AUTRES_TYPES) await b.refuse(() => journal(code), 403, REFUS.garde, `${code} : journal`);
      const duPoste = await b.facturer(contrat.id, '2025-02-01', { auth: b.par('AT') });
      await abandonne(duPoste.id, 'TEST abandon par l’assistante', b.par('AT'));
      const [{ id: ligneId }] = await b.lignesFacture(duPoste.id);
      await b.refuse(() => o.patch(duPoste.id, ligneId, { unite: 'TEST unité' }, b.par('AT')), 409, ABANDON.pieceAbandonnee, 'AT : ligne de sa pièce abandonnée');
    });
  });
}
