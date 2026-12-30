// Date de signature corrigée dans un mois de commission arrêté (réponse de Nelson du 30-12-2026 à la question N1 de #1133, option
// « Correction motivée, sans second compte », #1080, commentaire 8225451675), mot pour mot : « Le gestionnaire des contrats corrige
// la date avec un motif journalisé. Une commission déjà comptée reste figée et n'est jamais recomptée ; sinon le contrat compte
// selon la nouvelle date. » Le refus 409 de #1132 (REFUS_DATE_SIGNATURE_ARRETEE) est retiré : la correction passe par
// PATCH /api/contrats-recurrents/:id, avec le motif de la modification (journal MODIFICATION).
//
// Ce que ce fichier prouve, montants d'abord :
//  - contrat compté à un arrêté (ligne figée, contratCompteId), date corrigée vers un mois ouvert, vers un autre mois arrêté ou
//    vidée : jamais recompté, ni au mois de la nouvelle date, ni comme contrat tardif au premier mois ouvert, ni au mois de
//    référence des contrats sans signature ; relevé figé et lignes figées inchangés ; fiche (commissionCompteeMois) inchangée ;
//    commercial refusé (409 REFUS_COMMERCIAL_COMPTE ; le refus du mois arrêté passe avant quand la date reste dans un mois arrêté) ;
//  - contrat listé sans montant à l'arrêté (loyer à saisir, sans plan), date corrigée vers un mois ouvert : compté selon la nouvelle
//    date (son mois et la version de son jour), commercial modifiable ; vers un mois arrêté : compté au premier mois ouvert comme
//    contrat tardif, avec le mois d'origine de la nouvelle date (tant qu'il reste sans montant, il n'y est pas relisté) ;
//  - contrat jamais compté signé dans un mois arrêté (contrat tardif pas encore arrêté), date corrigée vers un mois ouvert : compté au
//    mois de la nouvelle date, selon sa version, et plus comme contrat tardif ;
//  - journal MODIFICATION de chaque correction (motif, auteur, date avant et après) ; arrêtés suivants (lignes figées selon la
//    nouvelle date, contrat figé en TARDIF puis corrigé de nouveau sans second compte).
// Les droits de chaque type de compte, la clé d'intégration et les refus restants (facture d'échéance, statut, résiliation, version,
// saisie invalide) sont éprouvés par commissions-contrats-donnees.test.mjs (section 7), sans montant.
//
// Montants (K1 : V1 du 01-01-2023, abonnements en développé à 1 %, locations financées à la prise de commande à 150 % ; V2 du
// 01-03-2024, 2 % et 100 % ; K2 : V1 seule ; K3 : sans plan) : chaque contrat a une commission propre, différente sous V1 et sous V2,
// pour que la présence, l'absence, le double compte et la version de chacun se lisent dans le relevé. Les lectures écartées sont
// écrites au-dessus de chaque test.
//
// Scénario joué dans l'ordre (les arrêtés ne s'annulent pas) : mois civils (« Commande », sans jour de coupure) ; arrêté de 01-2024 ;
// corrections ; arrêtés de 02-2024 et 03-2024. Plans, versions et attributions datés du passé, posés en SQL direct en mode réplica ;
// contrats et corrections par l'API.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, banc d'aides/facture-echeance.mjs). Sans TEST_DATABASE_URL,
// il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, describe } from 'node:test';
import { banc, iso, jourSociete } from './aides/facture-echeance.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Date de signature corrigée dans un mois de commission arrêté (réponse de Nelson du 30-12-2026, « Correction motivée, sans second compte ») : commission comptée jamais recomptée, contrat sans montant ou tardif compté selon la nouvelle date, commercial, journal, arrêtés suivants';

// Refus, mot pour mot (contratsRecurrents/commercial.ts).
const REFUS = {
  moisArrete: 'Le mois de commission de la signature de ce contrat est arrêté : son commercial ne se change plus. Une erreur se corrige par une régularisation motivée.',
  compte: 'La commission de ce contrat est comptée et figée à un arrêté : son commercial ne se change plus. Une erreur se corrige par une régularisation motivée.',
};

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('datesig');
    const SA = () => b.par('SA');
    const acteur = (code) => (code === 'SA' ? b.secours : b.comptes[code]);
    const autres = {};
    // Contrats du scénario (P : comptés à l'arrêté de 01-2024 ; S : listés sans montant ; T1 : contrat tardif) et instantanés.
    const s = {};

    // --- Plans (SQL en mode réplica : versions et attributions datées du passé) ---
    const enReplica = async (requetes) => {
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        await cx.query('SET LOCAL session_replication_role = replica');
        for (const [texte, valeurs] of requetes) await cx.query(texte, valeurs ?? []);
        await cx.query('COMMIT');
      } catch (erreur) {
        await cx.query('ROLLBACK').catch(() => {});
        throw erreur;
      } finally { cx.release(); }
    };
    const planPour = async (compte, versions) => {
      const plan = { id: randomUUID(), nom: `TEST Plan date corrigée ${b.suffixe()}`, versions: [] };
      const requetes = [['INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())', [plan.id, plan.nom, b.secours.id]]];
      for (const v of versions) {
        const id = randomUUID();
        plan.versions.push({ id, dateEffet: v.dateEffet });
        requetes.push([`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa",
          "objectifMargeMensuel", "primeObjectifMarge", "primeSuiviAdministratif", "createdById", "recurrentAbonnementMode", "recurrentAbonnementValeur", "recurrentLocationMode",
          "recurrentLocationValeur", "retractationAnnuleCommission")
          VALUES ($1, $2, $3::date, '[]'::jsonb, '[]'::jsonb, 0, 0, 0, 0, 0, $4, $5, $6::numeric, $7, $8::numeric, false)`,
        [id, plan.id, v.dateEffet, b.secours.id, v.abonnement[0], v.abonnement[1], v.location[0], v.location[1]]]);
      }
      requetes.push(['INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, \'2023-01-01\'::date, $4)',
        [randomUUID(), compte.id, plan.id, b.secours.id]]);
      await enReplica(requetes);
      return plan;
    };
    const nouveauCommercial = async (libelle, versions = null) => {
      const suffixe = b.suffixe();
      const compte = await b.prisma.user.create({ data: { email: `datesig.${suffixe}@iris.test`, name: `TEST Date corrigée ${libelle} ${suffixe}`, role: 'COMMERCIAL' } });
      const k = { ...compte, auth: b.entete(b.jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
      if (versions) k.plan = await planPour(k, versions);
      return k;
    };

    // --- Contrats (l'API) ---
    // Abonnement mensuel, à échoir, une ligne au prix donné (quantité 1), engagement de 12 mois : base = prix × 12.
    const abonnement = ({ commercial, signature, debut, prix }) => b.creerContrat({
      libelle: `TEST Abonnement date corrigée ${b.suffixe()}`, commercialId: commercial.id, dateSignature: signature, dateDebut: debut, periodiciteFacturationMois: 1,
      terme: 'A_ECHOIR', dureeEngagementMois: 12, reconductionTacite: false, tauxRemise: null, tauxAugmentation: '0', lignes: [b.ligne({ dateDebut: debut, prixUnitaireHt: prix })],
    });
    // Location financée trimestrielle, 60 mois ; loyer HT par période (null : à saisir). Prise de commande : loyer ÷ 3 par mois.
    const location = ({ commercial, signature, debut, loyer }) => b.ok(b.appeler('post', '/contrats-recurrents', {
      clientId: b.client.id, type: 'LOCATION', libelle: `TEST Location date corrigée ${b.suffixe()}`, dateDebut: debut, dateSignature: signature, periodiciteFacturationMois: 3,
      terme: 'A_ECHOIR', dureeEngagementMois: 60, financeurId: autres.financeur.id, numeroDossier: `TEST-DOS-${b.suffixe()}`, loyerHt: loyer, commercialId: commercial.id,
    }), 201);

    // --- Correction de la date (PATCH du contrat, motif obligatoire) ---
    const signatureEnBase = async (id) => (await b.sql.query('SELECT "dateSignature"::date::text AS d FROM "ContratRecurrent" WHERE "id" = $1', [id])).rows[0].d;
    const commercialEnBase = async (id) => (await b.sql.query('SELECT "commercialId" FROM "ContratRecurrent" WHERE "id" = $1', [id])).rows[0].commercialId;
    const modifications = async (id) => (await b.sql.query(`SELECT "avant", "apres", "motif", "auteurId" FROM "JournalSaisieChantier"
      WHERE "contratRecurrentId" = $1 AND "action" = 'MODIFICATION' ORDER BY "createdAt", "id"`, [id])).rows;
    const instant = (jour) => (jour === null ? null : `${jour}T00:00:00.000Z`);
    // Correction admise : 200, seuls le contrat et son journal changent ; réponse et base à la nouvelle date ; une entrée
    // MODIFICATION avec le motif saisi, l'auteur, la date avant et après.
    const corriger = async (contrat, saisie, code, motif) => {
      const journalAvant = await modifications(contrat.id);
      const ancienne = await signatureEnBase(contrat.id);
      const attendue = saisie ? iso(saisie) : null;
      const empreinte = await b.empreinte();
      const res = await b.appeler('patch', `/contrats-recurrents/${contrat.id}`, { dateSignature: saisie, motif }, b.par(code));
      assert.equal(res.status, 200, `correction de ${contrat.libelle} : ${res.status} ${JSON.stringify(res.body)}`);
      assert.deepEqual(tablesChangees(empreinte, await b.empreinte()), ['ContratRecurrent', 'JournalSaisieChantier'], `${contrat.libelle} : tables écrites`);
      assert.equal(res.body.dateSignature, instant(attendue), `${contrat.libelle} : réponse`);
      assert.equal(await signatureEnBase(contrat.id), attendue, `${contrat.libelle} : base`);
      const journal = await modifications(contrat.id);
      assert.equal(journal.length, journalAvant.length + 1, `${contrat.libelle} : une entrée MODIFICATION`);
      const entree = journal.at(-1);
      assert.deepEqual([entree.motif, entree.auteurId, entree.avant.dateSignature, entree.apres.dateSignature], [motif, acteur(code).id, instant(ancienne), instant(attendue)],
        `${contrat.libelle} : journal`);
    };
    const changer = (contrat, commercial, code = 'SA') => b.appeler('patch', `/contrats-recurrents/${contrat.id}/commercial`,
      { commercialId: commercial === null ? null : commercial.id, motif: 'TEST changement du commercial' }, b.par(code));

    // --- Lectures (chaque lecture sans écriture : empreinte de toute la base) ---
    const lireMois = (mois) => b.sansEcriture(() => b.appeler('get', `/commissions?mois=${mois}`, undefined, SA()), 200, `commissions ${mois}`);
    const de = (corps, k) => corps.commerciaux.find((c) => c.commercial.id === k.id);
    const releveDe = async (k, mois) => {
      const ligne = de(await lireMois(mois), k);
      assert.ok(ligne, `${k.name} absent de ${mois}`);
      return ligne;
    };
    const fiche = (c) => b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${c.id}`, undefined, SA()), 200, `fiche ${c.libelle}`);
    const comptees = (liste) => Promise.all(liste.map((c) => fiche(c).then((f) => f.commissionCompteeMois)));
    const arreter = (mois) => b.ok(b.appeler('post', '/commissions/arretes', { mois }, SA()), 201);
    // Commission, mois d'origine et version de chaque contrat compté ; motif et mois d'origine de chaque contrat sans montant.
    const commissions = (liste) => liste.map((c) => [c.contratId, c.commission, c.moisOrigine]);
    const sansMontant = (liste) => liste.map((c) => [c.contratId, c.motif, c.levable, c.moisOrigine]);
    const lignesFigees = async (mois) => (await b.sql.query(`SELECT r."commercialId", l."contratRecurrentId", l."contratCompteId", to_char(l."jourSignature", 'YYYY-MM-DD') AS "jourSignature",
        l."versionId", l."mode", l."valeur"::text AS "valeur", l."detailBase", l."commission"::text AS "commission", l."motifSansMontant", l."source", l."moisOrigine"
      FROM "LigneContratCommission" l JOIN "ReleveCommission" r ON r."id" = l."releveId" JOIN "ArreteCommission" a ON a."id" = r."arreteId"
      WHERE a."mois" = $1 ORDER BY r."commercialNom", l."jourSignature", l."id"`, [mois])).rows;
    const releveEnBase = async (mois, k) => (await b.sql.query(`SELECT r."montantDu"::text AS "montantDu", r."totalContrats"::text AS "totalContrats"
      FROM "ReleveCommission" r JOIN "ArreteCommission" a ON a."id" = r."arreteId" WHERE a."mois" = $1 AND r."commercialId" = $2`, [mois, k.id])).rows[0];
    // Le relevé figé de 01-2024 et ses lignes en base restent ceux de l'arrêté, quoi qu'on corrige ensuite.
    const janvierInchange = async (quand) => {
      assert.deepEqual(await lireMois('2024-01'), s.janvier, `relevé figé de 01-2024 inchangé ${quand}`);
      assert.deepEqual(await lignesFigees('2024-01'), s.lignesJanvier, `lignes figées de 01-2024 inchangées ${quand}`);
    };

    before(async () => {
      await b.ok(b.appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null }));
      autres.K1 = await nouveauCommercial('K1', [
        { dateEffet: '2023-01-01', abonnement: ['DEVELOPPE', '1'], location: ['PRISE_COMMANDE', '150'] },
        { dateEffet: '2024-03-01', abonnement: ['DEVELOPPE', '2'], location: ['PRISE_COMMANDE', '100'] },
      ]);
      autres.K2 = await nouveauCommercial('K2', [{ dateEffet: '2023-01-01', abonnement: ['DEVELOPPE', '1'], location: ['PRISE_COMMANDE', '150'] }]);
      autres.K3 = await nouveauCommercial('K3 sans plan');
      const clientFinanceur = await b.nouveauClient('financeur date corrigée');
      autres.financeur = await b.ok(b.appeler('post', '/financeurs', { clientId: clientFinanceur.id }), 201);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 1. Mois 01-2024 arrêté : contrats comptés, contrats sans montant, puis contrat tardif au premier mois ouvert.
    // ------------------------------------------------------------------------------------------------------------------------
    // K1 (V1) : P1 signé le 10-01, 100,00 × 12 = 1 200,00 → 12,00 ; P2 le 12-01, 200,00 × 12 → 24,00 ; P3 le 15-01, 300,00 × 12 →
    // 36,00 ; P4 location le 16-01, loyer 289,50 par trimestre → 96,50 par mois × 150 % = 144,75 ; S1 location le 20-01 et S2 le
    // 22-01, loyer à saisir (LOYER_A_SAISIR). K3 (sans plan) : S3 le 24-01, 150,00 × 12 (SANS_PLAN). Total des contrats de K1 216,75.
    // Puis T1, créé après l'arrêté, signé le 18-01-2024 : 110,00 × 12 = 1 320,00 → 13,20 (V1) au premier mois ouvert (02-2024).
    test('mois 01-2024 arrêté : P1 à P4 comptés et figés (216,75 €), S1, S2 (loyer à saisir) et S3 (sans plan) listés sans montant ; T1, créé ensuite et signé le 18-01-2024, compté au premier mois ouvert (13,20 €, mois d’origine 01-2024)', async () => {
      const { K1, K3 } = autres;
      const debut = '01-02-2024';
      s.P1 = await abonnement({ commercial: K1, signature: '10-01-2024', debut, prix: '100' });
      s.P2 = await abonnement({ commercial: K1, signature: '12-01-2024', debut, prix: '200' });
      s.P3 = await abonnement({ commercial: K1, signature: '15-01-2024', debut, prix: '300' });
      s.P4 = await location({ commercial: K1, signature: '16-01-2024', debut, loyer: '289,50' });
      s.S1 = await location({ commercial: K1, signature: '20-01-2024', debut, loyer: null });
      s.S2 = await location({ commercial: K1, signature: '22-01-2024', debut, loyer: null });
      s.S3 = await abonnement({ commercial: K3, signature: '24-01-2024', debut, prix: '150' });
      await arreter('2024-01');

      const janvier = await lireMois('2024-01');
      assert.equal(janvier.statut, 'ARRETE');
      const k1 = de(janvier, K1);
      assert.deepEqual(commissions(k1.contrats), [[s.P1.id, 12, null], [s.P2.id, 24, null], [s.P3.id, 36, null], [s.P4.id, 144.75, null]]);
      assert.deepEqual(sansMontant(k1.contratsSansMontant), [[s.S1.id, 'LOYER_A_SAISIR', true, null], [s.S2.id, 'LOYER_A_SAISIR', true, null]]);
      assert.deepEqual([k1.totalContrats, k1.montantDu], [216.75, 216.75]);
      const k3 = de(janvier, K3);
      assert.deepEqual([k3.contrats, sansMontant(k3.contratsSansMontant)], [[], [[s.S3.id, 'SANS_PLAN', false, null]]]);
      s.janvier = janvier;
      s.lignesJanvier = await lignesFigees('2024-01');
      assert.deepEqual(s.lignesJanvier.map((l) => [l.contratRecurrentId, l.contratCompteId, l.jourSignature, l.commission, l.motifSansMontant, l.source]), [
        [s.P1.id, s.P1.id, '2024-01-10', '12.00', null, 'MOIS'], [s.P2.id, s.P2.id, '2024-01-12', '24.00', null, 'MOIS'], [s.P3.id, s.P3.id, '2024-01-15', '36.00', null, 'MOIS'],
        [s.P4.id, s.P4.id, '2024-01-16', '144.75', null, 'MOIS'], [s.S1.id, null, '2024-01-20', null, 'LOYER_A_SAISIR', 'MOIS'], [s.S2.id, null, '2024-01-22', null, 'LOYER_A_SAISIR', 'MOIS'],
        [s.S3.id, null, '2024-01-24', null, 'SANS_PLAN', 'MOIS'],
      ]);
      assert.deepEqual(await releveEnBase('2024-01', K1), { montantDu: '216.75', totalContrats: '216.75' });
      assert.deepEqual(await comptees([s.P1, s.P2, s.P3, s.P4, s.S1, s.S2, s.S3]), ['2024-01', '2024-01', '2024-01', '2024-01', null, null, null]);

      s.T1 = await abonnement({ commercial: K1, signature: '18-01-2024', debut: '01-03-2024', prix: '110' });
      const fevrier = await releveDe(K1, '2024-02');
      assert.deepEqual([commissions(fevrier.contrats), fevrier.contratsSansMontant, fevrier.totalContrats], [[[s.T1.id, 13.2, '2024-01']], [], 13.2]);
      const mars = await releveDe(K1, '2024-03');
      assert.deepEqual([mars.contrats, mars.contratsSansMontant, mars.totalContrats], [[], [], 0]);
      for (const c of [s.P1, s.P2, s.P3, s.P4, s.S1, s.S2, s.S3, s.T1]) assert.equal((await fiche(c)).signatureMoisArrete, true, `${c.libelle} : signé dans un mois arrêté`);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 2. Contrat compté à l'arrêté, date corrigée : jamais recompté ; commercial refusé.
    // ------------------------------------------------------------------------------------------------------------------------
    // Corrections, chacune avec son motif : P1 au 06-03-2024 (mois ouvert, version V2) par la direction ; P2 au 20-12-2023 (mois
    // réputé arrêté, avant le premier arrêté) par l'administrateur commercial ; P3 vidée par une assistante ; P4 (location) au
    // 07-03-2024 par une autre assistante.
    // Écarte (le relevé attendu est inchangé : T1 seul en 02-2024, 13,20 ; rien en 03-2024 ; rien au mois de référence) :
    //  - contrat compté relu au mois de sa nouvelle date, selon la version du jour : P1 24,00 et P4 96,50 en 03-2024 (total 120,50) ;
    //    selon la version de la signature d'origine : 12,00 et 144,75 (total 156,75) ;
    //  - contrat compté relu comme tardif au premier mois ouvert : P2 24,00 en 02-2024, mois d'origine 12-2023 (total 37,20) ;
    //  - contrat compté sans date relu au mois de référence des contrats sans signature (P3, SIGNATURE_A_SAISIR, au mois civil du jour) ;
    //  - relevé figé ou ligne figée relus sur le contrat du jour (jour de signature 06-03-2024 au lieu du 10-01-2024) ;
    //  - mois de l'arrêté perdu par la fiche (commissionCompteeMois null, ou mois de la nouvelle date) ;
    //  - commercial d'un contrat compté modifiable une fois sa date dans un mois ouvert ou vidée (200 : le commercial du relevé figé ne
    //    serait plus celui du contrat) ; refus du compte avant celui du mois arrêté (P2).
    test('contrat compté à l’arrêté, date corrigée (vers un mois ouvert, vers un autre mois arrêté, vidée) avec un motif journalisé : jamais recompté, ni au mois de la nouvelle date, ni comme contrat tardif, ni au mois des contrats sans signature ; relevé figé, lignes figées et fiche inchangés ; commercial refusé (409, contrat compté ; mois arrêté d’abord)', async () => {
      const { K1, K2 } = autres;
      await corriger(s.P1, '06-03-2024', 'DIR', 'TEST date de signature erronée (P1)');
      await corriger(s.P2, '20-12-2023', 'AD-COM', 'TEST date de signature erronée (P2)');
      await corriger(s.P3, '', 'AT2', 'TEST date de signature inconnue (P3)');
      await corriger(s.P4, '07-03-2024', 'AT', 'TEST date de signature erronée (P4)');

      await janvierInchange('après les corrections');
      const fevrier = await releveDe(K1, '2024-02');
      assert.deepEqual([commissions(fevrier.contrats), fevrier.contratsSansMontant, fevrier.totalContrats], [[[s.T1.id, 13.2, '2024-01']], [], 13.2], '02-2024 : P2 n’est pas un contrat tardif');
      const mars = await releveDe(K1, '2024-03');
      assert.deepEqual([mars.contrats, mars.contratsSansMontant, mars.totalContrats], [[], [], 0], '03-2024 : ni P1 ni P4');
      const moisDuJour = jourSociete().slice(0, 7);
      const duJour = await releveDe(K1, moisDuJour);
      assert.deepEqual([duJour.contrats, duJour.contratsSansMontant, duJour.totalContrats], [[], [], 0], `${moisDuJour} (mois de référence) : P3 n’est pas relu sans signature`);

      // Fiche : le mois de l'arrêté reste ; « signé dans un mois arrêté » suit la nouvelle date.
      assert.deepEqual(await comptees([s.P1, s.P2, s.P3, s.P4]), ['2024-01', '2024-01', '2024-01', '2024-01']);
      assert.deepEqual(await Promise.all([s.P1, s.P2, s.P3, s.P4].map((c) => fiche(c).then((f) => f.signatureMoisArrete))), [false, true, false, false]);

      // Commercial : refusé sans rien écrire (ajout, remplacement, retrait ; administration et assistante).
      for (const [c, quoi] of [[s.P1, 'P1, mois ouvert'], [s.P3, 'P3, sans date'], [s.P4, 'P4, location, mois ouvert']]) {
        for (const [commercial, code] of [[K2, 'SA'], [null, 'AD'], [autres.K3, 'AT']]) {
          await b.refuse(() => changer(c, commercial, code), 409, REFUS.compte, `${quoi}, ${code}`);
        }
        assert.equal(await commercialEnBase(c.id), K1.id, `${quoi} : commercial inchangé`);
      }
      await b.refuse(() => changer(s.P2, K2), 409, REFUS.moisArrete, 'P2 : date dans un mois arrêté, refus du mois arrêté d’abord');
      // Ordre des refus : « compté » avant la lecture du commercial demandé (même commercial, compte inconnu), rien n'est écrit.
      await b.refuse(() => changer(s.P1, K1), 409, REFUS.compte, 'P1 : même commercial, refus « compté » d’abord');
      await b.refuse(() => changer(s.P1, { id: randomUUID() }), 409, REFUS.compte, 'P1 : commercial inconnu, refus « compté » d’abord');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 3. Contrat listé sans montant à l'arrêté, date corrigée : compté selon la nouvelle date.
    // ------------------------------------------------------------------------------------------------------------------------
    // S1 (location) au 05-03-2024 (mois ouvert, V2), puis loyer 289,50 : 96,50 par mois × 100 % = 96,50 en 03-2024. S2 (location) au
    // 15-12-2023 (mois réputé arrêté), puis loyer 289,50 : contrat tardif de 02-2024 (V1, 144,75), mois d'origine 12-2023 ; avec T1
    // (13,20), total de 02-2024 157,95. S3 (K3, sans plan) au 12-03-2024, puis commercial K2 (V1, 1 %) : 150,00 × 12 → 18,00 en 03-2024.
    // Écarte :
    //  - S1 compté selon la version de sa signature d'origine (V1 : 144,75) ou comme contrat tardif en 02-2024 ; S1 jamais compté
    //    (contrat sans montant figé lu comme compté : 03-2024 vide) ; S1 non listé au mois de sa nouvelle date tant que son loyer manque ;
    //  - S2 relisté sans montant au premier mois ouvert tant que son loyer manque (il figure déjà sur le relevé figé de 01-2024) ;
    //    compté avec le mois d'origine de sa signature d'origine (01-2024), ou jamais compté (157,95 attendus, et non 13,20) ;
    //  - commercial de S3 refusé une fois sa date dans un mois ouvert (refus du mois arrêté lu sur la date d'origine, ou refus du
    //    contrat compté lu sur toute ligne figée, même sans montant) ; S3 compté pour K3 ou selon le plan de K1 (V2 : 36,00).
    test('contrat listé sans montant à l’arrêté, date corrigée : vers un mois ouvert, compté au mois et selon la version de la nouvelle date une fois son loyer saisi (96,50 €) ; vers un mois arrêté, compté au premier mois ouvert comme contrat tardif avec le mois d’origine de la nouvelle date (144,75 €, 12-2023), sans être relisté tant qu’il reste sans montant ; commercial modifiable une fois la date dans un mois ouvert (18,00 € pour le nouveau commercial)', async () => {
      const { K1, K2, K3 } = autres;
      const [v1, v2] = K1.plan.versions.map((v) => v.id);
      // S1 : date d'un mois ouvert, loyer encore à saisir, puis loyer saisi.
      await corriger(s.S1, '05-03-2024', 'AT', 'TEST date de signature erronée (S1)');
      let mars = await releveDe(K1, '2024-03');
      assert.deepEqual([mars.contrats, sansMontant(mars.contratsSansMontant)], [[], [[s.S1.id, 'LOYER_A_SAISIR', true, null]]], 'S1 listé au mois de sa nouvelle date');
      await b.ok(b.modifierContrat(s.S1.id, { loyerHt: '289,50' }));
      mars = await releveDe(K1, '2024-03');
      assert.deepEqual([commissions(mars.contrats), mars.contrats.map((c) => c.version.id), mars.contratsSansMontant, mars.totalContrats],
        [[[s.S1.id, 96.5, null]], [v2], [], 96.5], 'S1 compté selon la version de la nouvelle date');

      // S2 : date d'un mois réputé arrêté, loyer encore à saisir (pas relisté), puis loyer saisi (contrat tardif).
      await corriger(s.S2, '15-12-2023', 'AD', 'TEST date de signature erronée (S2)');
      let fevrier = await releveDe(K1, '2024-02');
      assert.deepEqual([commissions(fevrier.contrats), fevrier.contratsSansMontant, fevrier.totalContrats], [[[s.T1.id, 13.2, '2024-01']], [], 13.2], 'S2 sans montant non relisté');
      await b.ok(b.modifierContrat(s.S2.id, { loyerHt: '289,50' }));
      fevrier = await releveDe(K1, '2024-02');
      assert.deepEqual([commissions(fevrier.contrats), fevrier.contrats.map((c) => c.version.id), fevrier.contratsSansMontant, fevrier.totalContrats],
        [[[s.S2.id, 144.75, '2023-12'], [s.T1.id, 13.2, '2024-01']], [v1, v1], [], 157.95], 'S2 contrat tardif, mois d’origine de la nouvelle date');
      assert.deepEqual(await releveDe(K1, '2024-03').then((r) => commissions(r.contrats)), [[s.S1.id, 96.5, null]], 'S2 absent de 03-2024');

      // S3 : commercial refusé tant que la date est dans un mois arrêté ; date corrigée ; commercial changé ; compté pour K2.
      await b.refuse(() => changer(s.S3, K2), 409, REFUS.moisArrete, 'S3 avant la correction');
      await corriger(s.S3, '12-03-2024', 'SA', 'TEST date de signature erronée (S3)');
      const avant = await lireMois('2024-03');
      assert.deepEqual([de(avant, K3).contrats, sansMontant(de(avant, K3).contratsSansMontant)], [[], [[s.S3.id, 'SANS_PLAN', false, null]]], 'S3 sans plan au mois de sa nouvelle date');
      await b.ok(changer(s.S3, K2, 'AT'));
      assert.equal(await commercialEnBase(s.S3.id), K2.id);
      const apres = await lireMois('2024-03');
      const k2 = de(apres, K2);
      assert.deepEqual([commissions(k2.contrats), k2.contrats.map((c) => c.version.id), k2.contratsSansMontant, k2.totalContrats],
        [[[s.S3.id, 18, null]], [K2.plan.versions[0].id], [], 18], 'S3 compté pour K2');
      assert.equal(de(apres, K3), undefined, 'K3 n’a plus de contrat en 03-2024');
      assert.deepEqual(commissions(de(apres, K1).contrats), [[s.S1.id, 96.5, null]], 'S3 n’est pas compté pour K1');
      await janvierInchange('après les corrections des contrats sans montant');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 4. Contrat tardif jamais compté, date corrigée vers un mois ouvert : compté au mois de la nouvelle date.
    // ------------------------------------------------------------------------------------------------------------------------
    // T1 au 08-03-2024 (V2, 2 %) : 1 320,00 → 26,40 en 03-2024, et plus 13,20 en 02-2024. 02-2024 : S2 seul, 144,75 ; 03-2024 : S1
    // (05-03) 96,50 et T1 (08-03) 26,40, total 122,90 ; « Mes commissions » de K1 en 03-2024 lit les mêmes lignes.
    // Écarte : T1 encore lu comme contrat tardif (02-2024 à 157,95) ; T1 compté aux deux mois (double compte) ; T1 compté au mois de
    // sa nouvelle date selon la version de sa signature d'origine (V1 : 13,20, total 109,70).
    test('contrat tardif jamais compté, date corrigée vers un mois ouvert : compté au mois de la nouvelle date selon sa version (26,40 €), et plus comme contrat tardif au premier mois ouvert', async () => {
      const { K1 } = autres;
      const [v1, v2] = K1.plan.versions.map((v) => v.id);
      await corriger(s.T1, '08-03-2024', 'AD', 'TEST date de signature erronée (T1)');
      const fevrier = await releveDe(K1, '2024-02');
      assert.deepEqual([commissions(fevrier.contrats), fevrier.contrats.map((c) => c.version.id), fevrier.totalContrats], [[[s.S2.id, 144.75, '2023-12']], [v1], 144.75]);
      const mars = await releveDe(K1, '2024-03');
      assert.deepEqual([commissions(mars.contrats), mars.contrats.map((c) => c.version.id), mars.contratsSansMontant, mars.totalContrats, mars.montantDu],
        [[[s.S1.id, 96.5, null], [s.T1.id, 26.4, null]], [v2, v2], [], 122.9, 122.9]);
      const mes = await b.sansEcriture(() => b.appeler('get', '/commissions/mes-commissions?mois=2024-03', undefined, K1.auth), 200, 'Mes commissions de K1');
      assert.deepEqual([mes.commercial.contrats, mes.commercial.totalContrats], [mars.contrats, 122.9]);
      assert.equal((await fiche(s.T1)).signatureMoisArrete, false);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 5. Arrêtés suivants : lignes figées selon la nouvelle date ; un contrat figé en TARDIF puis corrigé n'est pas recompté.
    // ------------------------------------------------------------------------------------------------------------------------
    // Arrêté de 02-2024 : S2 figé en TARDIF (144,75, mois d'origine 12-2023). 03-2024, premier mois ouvert (contrats tardifs signés
    // au plus tard le 29-02-2024) : S1 96,50 et T1 26,40, total 122,90 pour K1 ; S3 18,00 pour K2. Arrêté de 03-2024 : lignes MOIS.
    // S2, figé, corrigé au 10-04-2024 : rien en 04-2024 ; commercial refusé (contrat compté).
    // Écarte : P2 (20-12-2023, compté en 01-2024) relu comme contrat tardif de 03-2024 (24,00 de plus) ; S2 relu en 03-2024 après son
    // arrêté ; lignes figées selon la date d'origine (jour de signature, version) ; S2 recompté au mois de sa nouvelle date (V2 :
    // 96,50 en 04-2024) ; fiche qui garde le mois de la première ligne sans montant (01-2024) au lieu de celui de la ligne comptée.
    test('arrêtés suivants : contrats figés selon leur nouvelle date (S2 en contrat tardif de 02-2024 ; S1, T1 et S3 en 03-2024), contrat compté à un arrêté plus ancien jamais relu comme tardif ; contrat figé en tardif puis corrigé vers un mois ouvert, jamais recompté ; relevé figé de 01-2024 inchangé', async () => {
      const { K1, K2 } = autres;
      const [v1, v2] = K1.plan.versions.map((v) => v.id);
      await arreter('2024-02');
      assert.deepEqual((await lignesFigees('2024-02')).map((l) => [l.contratRecurrentId, l.contratCompteId, l.jourSignature, l.versionId, l.commission, l.source, l.moisOrigine]),
        [[s.S2.id, s.S2.id, '2023-12-15', v1, '144.75', 'TARDIF', '2023-12']]);
      assert.deepEqual(await releveEnBase('2024-02', K1), { montantDu: '144.75', totalContrats: '144.75' });

      const corps = await lireMois('2024-03');
      assert.deepEqual([corps.premierJour, corps.dernierJour], ['2024-03-01', '2024-03-31']);
      const k1 = de(corps, K1);
      assert.deepEqual([commissions(k1.contrats), k1.contratsSansMontant, k1.totalContrats], [[[s.S1.id, 96.5, null], [s.T1.id, 26.4, null]], [], 122.9], 'ni P2 ni S2 en 03-2024');
      assert.deepEqual(commissions(de(corps, K2).contrats), [[s.S3.id, 18, null]]);
      await arreter('2024-03');
      assert.deepEqual((await lignesFigees('2024-03')).map((l) => [l.commercialId, l.contratRecurrentId, l.contratCompteId, l.jourSignature, l.versionId, l.commission, l.source]), [
        [K1.id, s.S1.id, s.S1.id, '2024-03-05', v2, '96.50', 'MOIS'], [K1.id, s.T1.id, s.T1.id, '2024-03-08', v2, '26.40', 'MOIS'],
        [K2.id, s.S3.id, s.S3.id, '2024-03-12', K2.plan.versions[0].id, '18.00', 'MOIS'],
      ]);
      assert.deepEqual(await releveEnBase('2024-03', K1), { montantDu: '122.90', totalContrats: '122.90' });

      // S2, figé en 02-2024, corrigé vers un mois ouvert : jamais recompté ; commercial refusé.
      await corriger(s.S2, '10-04-2024', 'AT2', 'TEST date de signature erronée (S2, après son arrêté)');
      const avril = await releveDe(K1, '2024-04');
      assert.deepEqual([avril.contrats, avril.contratsSansMontant, avril.totalContrats], [[], [], 0], '04-2024 : S2 n’est pas recompté');
      await b.refuse(() => changer(s.S2, K2), 409, REFUS.compte, 'S2 figé en contrat tardif');
      assert.deepEqual(await comptees([s.P1, s.P2, s.P3, s.P4, s.S1, s.S2, s.S3, s.T1]), ['2024-01', '2024-01', '2024-01', '2024-01', '2024-03', '2024-02', '2024-03', '2024-03']);
      await janvierInchange('après les arrêtés suivants');
    });
  });
}
