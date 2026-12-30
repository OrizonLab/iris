// Sous-lot I-4b-2a : arrêté des commissions sur contrats récurrents et contrat tardif (cadrage d'I-4, version 2, #1080,
// commentaire 8185095911, règles 11 et 12 ; avis de l'expert-comptable sur le cadrage, commentaire 8185077143, R-I4-3 et
// textes T23, T24 et T26 du § 5). Depuis I-4b-2b, contrat recréé désigné (réponse de Nelson du 30-12-2026 à R-I4-4, « Le nouveau
// désigne l'ancien » ; T27 a) : la garde provisoire (texte N-1136-3) est retirée.
//
// Règles appliquées :
//  - règle 11 (R-I4-3, M5) : l'arrêté fige, sur le relevé de chaque commercial, ses contrats comptés (base et détail, version,
//    mode et valeur, jour de signature, mois d'origine) et ceux listés sans montant ; un contrat n'est figé (contratCompteId,
//    unique) que s'il est compté avec un montant ; total des contrats au relevé ; relevé d'un commercial qui n'a que des contrats ;
//    après l'arrêté, rien ne change la ligne (T24) ;
//  - règle 12 (M6, R-I4-3) : contrat signé dans un mois arrêté ou réputé arrêté (créé, signé ou daté après coup) ou motif levé
//    après l'arrêté (loyer ou signature saisis) : compté entier au premier mois ouvert, avec son mois d'origine, selon la version
//    du jour de signature, puis figé à l'arrêté suivant (source TARDIF) ; corriger la date de signature d'un contrat figé ne crée
//    aucun second compte ;
//  - R-I4-4 (réponse de Nelson du 30-12-2026, « Le nouveau désigne l'ancien », sous-lot I-4b-2b) : plus de refus de l'arrêté ; le
//    relevé du mois ouvert alerte sur le contrat peut-être recréé ; le contrat recréé désigne le contrat annulé déjà compté et ne
//    reçoit que la différence (ici nulle), figée à 0 € à l'arrêté (le détail complet est éprouvé par
//    commissions-contrats-remplacement.test.mjs) ;
//  - lecture d'un mois arrêté (administration et « Mes commissions ») : contrats et contrats sans montant figés, total des
//    contrats ; montant calculé = montant dû − régularisations − compléments − contrats.
//
// Montants (version V1 du 01-01-2023 : abonnements en développé à 1 %, locations financées à la prise de commande à 150 %, prime de
// suivi 45,50 € ; V2 du 01-02-2024 : abonnements à 2 %, locations à 100 %) : chaque contrat a une commission propre, pour que la
// présence, l'absence ou le double compte de chacun se lise dans le total, et que la version appliquée se lise dans le montant
// (V1 contre V2). Les lectures écartées sont écrites au-dessus de chaque test.
//
// Scénario joué dans l'ordre (les arrêtés ne s'annulent pas) : mois civils (fait générateur « Commande », sans jour de coupure) ;
// arrêté de 01-2024 (premier arrêté), contrats tardifs au premier mois ouvert 02-2024, arrêté de 02-2024, lecture de 03-2024 et
// 04-2024. Plans, versions et attributions datés du passé, posés en SQL direct en mode réplica ; contrats par l'API.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, banc d'aides/facture-echeance.mjs). Sans TEST_DATABASE_URL,
// il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, describe } from 'node:test';
import { banc } from './aides/facture-echeance.mjs';

const TITRE = 'Sous-lot I-4b-2a : arrêté des commissions sur contrats (lignes figées, contrat tardif au premier mois ouvert, contrat recréé désigné sans refus de l’arrêté, relevé figé, Mes commissions, déclencheurs)';

// Messages exacts (déclencheurs des arrêtés).
const MESSAGE_FIGE = { modification: 'Un arrêté des commissions ne se modifie pas.', suppression: 'Un arrêté des commissions ne se supprime pas.' };

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('i4b2');
    const SA = () => b.par('SA');
    const autres = {};
    // Contrats et comptes du scénario, partagés d'un test à l'autre.
    const s = {};

    // --- Écritures en mode réplica (déclencheurs muets : plans et attributions datés du passé) ---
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
    // Plan du commercial : versions datées, attribution à `attribution`.
    const planPour = async (compte, versions, { attribution }) => {
      const plan = { id: randomUUID(), nom: `TEST Plan I-4b-2a ${b.suffixe()}`, versions: [] };
      const requetes = [[`INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())`, [plan.id, plan.nom, b.secours.id]]];
      for (const v of versions) {
        const c = { primeSuiviAdministratif: 0, abonnement: ['AUCUNE', null], location: ['AUCUNE', null], ...v };
        const id = randomUUID();
        plan.versions.push({ id, dateEffet: c.dateEffet });
        requetes.push([`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa",
          "objectifMargeMensuel", "primeObjectifMarge", "primeSuiviAdministratif", "createdById", "recurrentAbonnementMode", "recurrentAbonnementValeur", "recurrentLocationMode",
          "recurrentLocationValeur", "retractationAnnuleCommission")
          VALUES ($1, $2, $3::date, '[]'::jsonb, '[]'::jsonb, 0, 0, 0, 0, $4::numeric, $5, $6, $7::numeric, $8, $9::numeric, false)`,
        [id, plan.id, c.dateEffet, String(c.primeSuiviAdministratif), b.secours.id, c.abonnement[0], c.abonnement[1], c.location[0], c.location[1]]]);
      }
      requetes.push([`INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, $4::date, $5)`,
        [randomUUID(), compte.id, plan.id, attribution, b.secours.id]]);
      await enReplica(requetes);
      return plan;
    };
    const nouveauCommercial = async (libelle, versions = null, { attribution = '2023-01-01' } = {}) => {
      const suffixe = b.suffixe();
      const compte = await b.prisma.user.create({ data: { email: `i4b2a.${suffixe}@iris.test`, name: `TEST I-4b-2a ${libelle} ${suffixe}`, role: 'COMMERCIAL' } });
      const k = { ...compte, auth: b.entete(b.jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
      if (versions) k.plan = await planPour(k, versions, { attribution });
      return k;
    };
    const versionLue = (k, rang) => ({ id: k.plan.versions[rang].id, dateEffet: k.plan.versions[rang].dateEffet, plan: { id: k.plan.id, nom: k.plan.nom } });

    // --- Contrats (l'API) ---
    const L = (prix) => ({ prixUnitaireHt: prix });
    // Abonnement mensuel, à échoir ; lignes datées du début ; taux d'augmentation nul.
    const abonnement = ({ commercial, signature = null, debut, engagement = 12, lignes = [L('100')] }) => b.creerContrat({
      commercialId: commercial?.id ?? null, dateSignature: signature, dateDebut: debut, periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: engagement,
      ...(engagement === null ? {} : { reconductionTacite: false }), tauxRemise: null, tauxAugmentation: '0', lignes: lignes.map((l) => b.ligne({ dateDebut: debut, ...l })),
    });
    // Location financée trimestrielle, 60 mois ; loyer HT par période (null : à saisir).
    const location = ({ commercial, signature, debut, loyer }) => b.ok(b.appeler('post', '/contrats-recurrents', {
      clientId: b.client.id, type: 'LOCATION', libelle: `TEST Location I-4b-2a ${b.suffixe()}`, dateDebut: debut, dateSignature: signature, periodiciteFacturationMois: 3,
      terme: 'A_ECHOIR', dureeEngagementMois: 60, financeurId: autres.financeur.id, numeroDossier: `TEST-DOS-${b.suffixe()}`, loyerHt: loyer, commercialId: commercial.id,
    }), 201);

    // --- Lectures (chaque lecture sans écriture : empreinte de toute la base) ---
    const lireMois = (mois) => b.sansEcriture(() => b.appeler('get', `/commissions?mois=${mois}`, undefined, SA()), 200, `commissions ${mois}`);
    const de = (corps, k) => corps.commerciaux.find((c) => c.commercial.id === k.id);
    const releveDe = async (k, mois) => {
      const ligne = de(await lireMois(mois), k);
      assert.ok(ligne, `${k.name} absent de ${mois}`);
      return ligne;
    };
    const mesCommissions = (k, mois) => b.sansEcriture(() => b.appeler('get', `/commissions/mes-commissions?mois=${mois}`, undefined, k.auth), 200, `Mes commissions ${mois}`);
    // Mois de l'arrêté qui a compté le contrat, lu sur sa fiche (R-1136-1 de l'avis sur #1136 ; null sinon).
    const compteeMois = (c) => b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${c.id}`, undefined, SA()), 200, `fiche ${c.libelle}`).then((f) => f.commissionCompteeMois);
    const prochain = () => b.sansEcriture(() => b.appeler('get', '/commissions/prochain-arrete', undefined, SA()), 200, 'prochain arrêté');
    const arreter = (mois) => () => b.appeler('post', '/commissions/arretes', { mois }, SA());
    const ids = (liste) => liste.map((c) => c.contratId);
    const commissions = (liste) => liste.map((c) => [c.contratId, c.commission, c.moisOrigine]);
    const parId = (liste) => [...liste].sort((x, y) => (x.contratId < y.contratId ? -1 : 1));
    // Lignes de contrats figées en base d'un arrêté, par relevé.
    const lignesFigees = async (mois) => (await b.sql.query(`SELECT r."commercialId", l."contratRecurrentId", l."contratCompteId", l."libelle", l."type", l."clientId", l."clientNom",
        to_char(l."jourSignature", 'YYYY-MM-DD') AS "jourSignature", to_char(l."jourDebut", 'YYYY-MM-DD') AS "jourDebut", l."versionId", l."planNom", l."mode", l."valeur"::text AS "valeur",
        l."detailBase", l."commission"::text AS "commission", l."motifSansMontant", l."source", l."moisOrigine"
      FROM "LigneContratCommission" l JOIN "ReleveCommission" r ON r."id" = l."releveId" JOIN "ArreteCommission" a ON a."id" = r."arreteId"
      WHERE a."mois" = $1 ORDER BY r."commercialNom", l."jourSignature", l."libelle"`, [mois])).rows;
    const releveEnBase = async (mois, k) => (await b.sql.query(`SELECT r."id", r."montantDu"::text AS "montantDu", r."totalContrats"::text AS "totalContrats"
      FROM "ReleveCommission" r JOIN "ArreteCommission" a ON a."id" = r."arreteId" WHERE a."mois" = $1 AND r."commercialId" = $2`, [mois, k.id])).rows[0];

    before(async () => {
      // Mois civils : fait générateur « Commande », sans jour de coupure.
      await b.ok(b.appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null }));
      const clientFinanceur = await b.nouveauClient('financeur I-4b-2a');
      autres.financeur = await b.ok(b.appeler('post', '/financeurs', { clientId: clientFinanceur.id }), 201);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 1. Premier arrêté (01-2024) : contrats comptés et sans montant figés, relevé d'un commercial qui n'a que des contrats.
    // ------------------------------------------------------------------------------------------------------------------------
    // K1 (V1) en 01-2024 : C0 signé le 08-01, 100,00 × 12 = 1 200,00 → 12,00 ; C1 signé le 10-01, (3 × 19,90 + 45,00) × 36 =
    // 3 769,20 → 37,69 ; C2 location financée signée le 15-01, loyer 289,50 par trimestre → 96,50 par mois × 150 % = 144,75 ; C3
    // signé le 20-01, sans engagement (SANS_ENGAGEMENT, définitif) ; C4 location signée le 25-01, loyer à saisir (LOYER_A_SAISIR,
    // levable) ; prime de suivi de 01-2024 marquée, 45,50. Total des contrats 194,44 ; montant dû 239,94 ; montant calculé 45,50.
    // K2, sans plan : C20 signé le 12-01 (SANS_PLAN), montant dû 0,00.
    // Écarte : arrêté refusé ou relevé figé sans contrat (lecture d'I-4b-1) ; ligne sans montant non figée ; contrat sans montant
    // figé comme compté (contratCompteId renseigné) ; total des contrats absent du relevé (0) ou du montant dû (45,50) ; montant
    // calculé qui garde les contrats (239,94) ; relevé de K2 absent ; relevé figé qui diffère de ce que montrait le mois ouvert ;
    // « Mes commissions » qui montrerait les contrats d'un autre commercial.
    test('premier arrêté : les contrats comptés (contratCompteId) et sans montant du mois sont figés tels que le relevé les montrait, total des contrats 194,44 € compris au montant dû (239,94 €), montant calculé 45,50 € ; le commercial qui n’a qu’un contrat sans plan a son relevé ; chacun lit le sien dans « Mes commissions » ; la fiche d’un contrat compté rend le mois de l’arrêté, après l’arrêté seulement', async () => {
      const k1 = await nouveauCommercial('K1', [
        { dateEffet: '2023-01-01', abonnement: ['DEVELOPPE', '1'], location: ['PRISE_COMMANDE', '150'], primeSuiviAdministratif: '45.50' },
        { dateEffet: '2024-02-01', abonnement: ['DEVELOPPE', '2'], location: ['PRISE_COMMANDE', '100'] },
      ]);
      const k2 = await nouveauCommercial('K2 sans plan');
      Object.assign(s, { k1, k2 });
      s.c0 = await abonnement({ commercial: k1, signature: '08-01-2024', debut: '01-02-2024' });
      s.c1 = await abonnement({ commercial: k1, signature: '10-01-2024', debut: '01-02-2024', engagement: 36, lignes: [{ ...L('19,90'), quantite: '3' }, L('45')] });
      s.c2 = await location({ commercial: k1, signature: '15-01-2024', debut: '01-02-2024', loyer: '289,50' });
      s.c3 = await abonnement({ commercial: k1, signature: '20-01-2024', debut: '01-02-2024', engagement: null });
      s.c4 = await location({ commercial: k1, signature: '25-01-2024', debut: '01-02-2024', loyer: null });
      s.c20 = await abonnement({ commercial: k2, signature: '12-01-2024', debut: '01-02-2024' });
      await b.ok(b.appeler('put', `/commerciaux/${k1.id}/prime-mensuelle`, { periode: '2024-01', suiviAdministratif: true }, SA()));
      const p = await prochain();
      assert.deepEqual([p.mois, p.premierJour, p.dernierJour, p.termine, p.premier], ['2024-01', '2024-01-01', '2024-01-31', true, true], 'premier arrêté : 01-2024');

      // Mois ouvert : ce que l'arrêté doit figer.
      const ouvert = await lireMois('2024-01');
      const o1 = de(ouvert, k1);
      assert.deepEqual(commissions(o1.contrats), [[s.c0.id, 12, null], [s.c1.id, 37.69, null], [s.c2.id, 144.75, null]]);
      assert.deepEqual(o1.contratsSansMontant.map((c) => [c.contratId, c.motif, c.levable, c.moisOrigine]), [[s.c3.id, 'SANS_ENGAGEMENT', false, null], [s.c4.id, 'LOYER_A_SAISIR', true, null]]);
      assert.deepEqual([o1.totalContrats, o1.montantCalcule, o1.montantDu], [194.44, 45.5, 239.94]);
      const o2 = de(ouvert, k2);
      assert.deepEqual([o2.contrats, o2.contratsSansMontant.map((c) => [c.contratId, c.motif, c.version]), o2.montantDu], [[], [[s.c20.id, 'SANS_PLAN', null]], 0]);
      // Fiche (R-1136-1) : compté au mois ouvert, mais pas encore figé : aucun mois.
      assert.deepEqual(await Promise.all([s.c1, s.c3].map(compteeMois)), [null, null], 'fiche avant l’arrêté');

      await b.ok(arreter('2024-01')(), 201);
      // Fiche après l'arrêté : le mois de l'arrêté pour un contrat compté ; rien pour un contrat listé sans montant.
      assert.deepEqual(await Promise.all([s.c0, s.c1, s.c2, s.c3, s.c4, s.c20].map(compteeMois)), ['2024-01', '2024-01', '2024-01', null, null, null], 'fiche après l’arrêté');

      // Relevé figé : mêmes lignes que le mois ouvert, totaux, montant calculé hors contrats.
      const fige = await lireMois('2024-01');
      assert.equal(fige.statut, 'ARRETE');
      const f1 = de(fige, k1);
      assert.deepEqual(f1.contrats, o1.contrats, 'K1 : contrats comptés figés tels quels (version, mode, valeur, détail, commission)');
      assert.deepEqual(f1.contratsSansMontant, o1.contratsSansMontant, 'K1 : contrats sans montant figés tels quels');
      assert.deepEqual([f1.totalContrats, f1.montantCalcule, f1.montantDu], [194.44, 45.5, 239.94]);
      const f2 = de(fige, k2);
      assert.ok(f2, 'K2 : relevé d’un commercial qui n’a qu’un contrat');
      assert.deepEqual([f2.contrats, f2.contratsSansMontant, f2.totalContrats, f2.montantDu], [[], o2.contratsSansMontant, 0, 0]);
      s.fige1 = fige;

      // En base : une ligne par contrat ; contratCompteId sur les seules lignes comptées ; source MOIS, sans mois d'origine.
      assert.deepEqual(await releveEnBase('2024-01', k1).then((r) => [r.montantDu, r.totalContrats]), ['239.94', '194.44']);
      assert.deepEqual(await releveEnBase('2024-01', k2).then((r) => [r.montantDu, r.totalContrats]), ['0.00', '0.00']);
      const v1 = k1.plan.versions[0].id;
      const lignes = await lignesFigees('2024-01');
      const attendu = (c, k, extra) => ({
        commercialId: k.id, contratRecurrentId: c.id, libelle: c.libelle, type: c.type, clientId: b.client.id, clientNom: b.client.raisonSociale,
        jourSignature: c.dateSignature.slice(0, 10), jourDebut: c.dateDebut.slice(0, 10), source: 'MOIS', moisOrigine: null, ...extra,
      });
      const compteEnBase = (c, ligneLue) => ({ contratCompteId: c.id, versionId: v1, planNom: k1.plan.nom, mode: ligneLue.mode, valeur: ligneLue.mode === 'DEVELOPPE' ? '1.00' : '150.00',
        detailBase: ligneLue.detail, commission: ligneLue.commission.toFixed(2), motifSansMontant: null });
      const [l0, l1, l2] = o1.contrats;
      const parCommercial = [
        attendu(s.c0, k1, compteEnBase(s.c0, l0)), attendu(s.c1, k1, compteEnBase(s.c1, l1)), attendu(s.c2, k1, compteEnBase(s.c2, l2)),
        attendu(s.c3, k1, { contratCompteId: null, versionId: v1, planNom: k1.plan.nom, mode: null, valeur: null, detailBase: null, commission: null, motifSansMontant: 'SANS_ENGAGEMENT' }),
        attendu(s.c4, k1, { contratCompteId: null, versionId: v1, planNom: k1.plan.nom, mode: null, valeur: null, detailBase: null, commission: null, motifSansMontant: 'LOYER_A_SAISIR' }),
        attendu(s.c20, k2, { contratCompteId: null, versionId: null, planNom: null, mode: null, valeur: null, detailBase: null, commission: null, motifSansMontant: 'SANS_PLAN' }),
      ];
      assert.deepEqual(lignes, parCommercial);

      // « Mes commissions » du mois arrêté : chacun son relevé figé, rien de l'autre.
      const mes1 = await mesCommissions(k1, '2024-01');
      assert.deepEqual([mes1.statut, mes1.commercial.contrats, mes1.commercial.contratsSansMontant, mes1.commercial.totalContrats, mes1.commercial.montantDu],
        ['ARRETE', f1.contrats, f1.contratsSansMontant, 194.44, 239.94]);
      const mes2 = await mesCommissions(k2, '2024-01');
      assert.deepEqual([mes2.commercial.contrats, ids(mes2.commercial.contratsSansMontant), mes2.commercial.montantDu], [[], [s.c20.id], 0]);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 2. Après l'arrêté (T24) : ni une résiliation ni une modification ne changent la ligne figée ; date de signature corrigée en
    //    base : aucun second compte.
    // ------------------------------------------------------------------------------------------------------------------------
    // C1 renommé, une ligne de 500,00 ajoutée (sa base indicative passerait à 21 769,20), résilié ; sa date de signature déplacée
    // en base au 05-03-2024 (mois ouvert) ; C2, déjà compté, signé dans le mois arrêté. Écarte : relevé figé relu sur le contrat du
    // jour (libellé, lignes) ; contrat compté relu comme tardif au premier mois ouvert (C2, 144,75 de plus en 02-2024) ou recompté
    // dans le mois de sa nouvelle date (C1 en 03-2024).
    test('T24 : la ligne figée ne change ni par une modification (libellé, ligne ajoutée) ni par une résiliation ; un contrat compté n’est jamais relu, ni tardif au premier mois ouvert, ni au mois de sa date de signature corrigée en base', async () => {
      await b.ok(b.modifierContrat(s.c1.id, { libelle: `TEST Libellé changé après l’arrêté ${b.suffixe()}` }));
      await b.ok(b.ajouterLigne(s.c1.id, b.ligne({ prixUnitaireHt: '500', dateDebut: '01-02-2024' })), 201);
      await b.ok(b.appeler('post', `/contrats-recurrents/${s.c1.id}/resiliation`, {
        initiative: 'CLIENT', nature: 'ORDINAIRE', motif: 'TEST résiliation après l’arrêté', canal: 'LETTRE_RECOMMANDEE', dateDemande: '10-06-2024', dateEffet: '31-07-2024',
      }));
      assert.deepEqual(await lireMois('2024-01'), s.fige1, 'relevé figé inchangé');
      await enReplica([['UPDATE "ContratRecurrent" SET "dateSignature" = \'2024-03-05\' WHERE "id" = $1', [s.c1.id]]]);
      assert.deepEqual(await lireMois('2024-01'), s.fige1, 'relevé figé inchangé après la date corrigée');
      const fevrier = await releveDe(s.k1, '2024-02');
      for (const c of [s.c0, s.c1, s.c2]) assert.ok(!ids(fevrier.contrats).includes(c.id), `${c.libelle} : jamais relu au premier mois ouvert`);
      const mars = await releveDe(s.k1, '2024-03');
      assert.deepEqual([mars.contrats, mars.contratsSansMontant], [[], []], 'date de signature corrigée : aucun second compte');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 3. Contrats tardifs au premier mois ouvert (02-2024), contrat recréé (alerte, désignation, différence nulle ; I-4b-2b), arrêté
    //    qui les fige (TARDIF).
    // ------------------------------------------------------------------------------------------------------------------------
    // Créés après l'arrêté de 01-2024, signés dans un mois arrêté ou réputé arrêté (version V1, 1 % et 150 %) :
    //  - C7 signé le 15-12-2023 (réputé arrêté, avant le premier arrêté) : 50,00 × 12 = 600,00 → 6,00, mois d'origine 12-2023 ;
    //  - C9 signé le 15-01-2024, même client et même jour que C2, compté mais non annulé : 110,00 × 12 = 1 320,00 → 13,20 ;
    //  - C5 signé le 18-01-2024 : 100,00 × 24 = 2 400,00 → 24,00 (V2 donnerait 48,00) ;
    //  - C10 signé le 20-01-2024, même jour que C3, annulé mais jamais compté : 70,00 × 12 = 840,00 → 8,40 ;
    //  - C6 signé le 22-01-2024, sans engagement : listé sans montant, mois d'origine 01-2024 ;
    //  - C4, loyer saisi après l'arrêté (motif levé) : 144,75 (V2 donnerait 96,50) ; il figure déjà, sans montant, au relevé de
    //    01-2024 ;
    //  - C11 créé sans signature, puis signé au 28-01-2024 : 80,00 × 12 = 960,00 → 9,60 ;
    //  - C8 signé le 08-01-2024, même client et même jour que C0, recréé après l'annulation de C0 (compté 12,00 en 01-2024) :
    //    100,00 × 12 → 12,00 avant désignation ;
    // et C12, signé le 05-02-2024 dans le mois (V2, 2 %) : 60,00 × 12 = 720,00 → 14,40 (V1 donnerait 7,20). C3 (sans montant, déjà
    // figé) n'est pas relisté. Total avant désignation : 232,35 ; chaque contrat compté de K1 porte l'alerte du contrat peut-être
    // recréé (C0 : annulé, même client, compté pour K1, remplacé par aucun) ; C8 désigne C0 : 12,00 − 12,00 = 0,00, total 220,35,
    // plus d'alerte ; arrêté accepté (la garde N-1136-3 l'aurait refusé : C8 est un contrat tardif signé le même jour que C0, annulé
    // et compté) ; C8 figé à 0,00 € (contratCompteId), son détail garde la différence ; lignes TARDIF figées.
    // Écarte : contrat tardif ignoré, compté sans mois d'origine, ou selon la version du mois ouvert ; contrat sans montant déjà
    // figé relisté (C3) ; nouveau sans montant (C6) non listé ; motif levé après l'arrêté jamais compté (C4) ; alerte absente, ou
    // portée par un contrat sans montant ; alerte gardée après la désignation ; C8 compté entier après la désignation (232,35) ;
    // garde N-1136-3 encore en place (409) ; C8 non figé (ligne à 0 € absente : il serait recompté au mois suivant) ; relevé figé
    // sans le détail du remplacement ; lignes figées en source MOIS.
    test('contrats tardifs au premier mois ouvert : comptés entiers avec leur mois d’origine (12-2023 réputé arrêté, 01-2024), selon la version du jour de signature, motif levé après l’arrêté compté, sans montant listé une fois ; contrat recréé après l’annulation d’un contrat compté : alerte sur le relevé, puis désignation (différence nulle), arrêté accepté sans refus ; puis figés en source TARDIF, le contrat recréé à 0,00 €', async () => {
      const { k1 } = s;
      const debut = '01-03-2024';
      s.c7 = await abonnement({ commercial: k1, signature: '15-12-2023', debut: '01-01-2024', lignes: [L('50')] });
      s.c9 = await abonnement({ commercial: k1, signature: '15-01-2024', debut, lignes: [L('110')] });
      s.c5 = await abonnement({ commercial: k1, signature: '18-01-2024', debut, engagement: 24 });
      await b.ok(b.changerStatut(s.c3.id, 'ANNULE'));
      s.c10 = await abonnement({ commercial: k1, signature: '20-01-2024', debut, lignes: [L('70')] });
      s.c6 = await abonnement({ commercial: k1, signature: '22-01-2024', debut, engagement: null });
      await b.ok(b.modifierContrat(s.c4.id, { loyerHt: '289,50' }));
      s.c11 = await abonnement({ commercial: k1, debut, lignes: [L('80')] });
      await b.ok(b.modifierContrat(s.c11.id, { dateSignature: '28-01-2024' }));
      await b.ok(b.changerStatut(s.c0.id, 'ANNULE'));
      s.c8 = await abonnement({ commercial: k1, signature: '08-01-2024', debut });
      s.c12 = await abonnement({ commercial: k1, signature: '05-02-2024', debut, lignes: [L('60')] });

      const fev = await releveDe(k1, '2024-02');
      // Contrats du mois d'abord, puis les tardifs par jour de signature.
      assert.deepEqual(commissions(fev.contrats), [
        [s.c12.id, 14.4, null], [s.c7.id, 6, '2023-12'], [s.c8.id, 12, '2024-01'], [s.c9.id, 13.2, '2024-01'], [s.c5.id, 24, '2024-01'], [s.c10.id, 8.4, '2024-01'],
        [s.c4.id, 144.75, '2024-01'], [s.c11.id, 9.6, '2024-01'],
      ]);
      assert.deepEqual(fev.contrats.map((c) => c.version.id), [1, 0, 0, 0, 0, 0, 0, 0].map((rang) => k1.plan.versions[rang].id), 'version du jour de signature');
      assert.deepEqual(fev.contratsSansMontant.map((c) => [c.contratId, c.motif, c.levable, c.moisOrigine, c.version.id]), [[s.c6.id, 'SANS_ENGAGEMENT', false, '2024-01', versionLue(k1, 0).id]]);
      assert.deepEqual([fev.totalContrats, fev.montantCalcule, fev.montantDu], [232.35, 0, 232.35]);
      const prochainFev = await prochain();
      assert.deepEqual([prochainFev.mois, prochainFev.premier], ['2024-02', false]);

      // Contrat peut-être recréé (I-4b-2b) : C0, annulé, compté pour K1 en 01-2024 et remplacé par aucun, même client que chaque
      // contrat compté de K1 : l'alerte est sur chacun d'eux, et sur aucun contrat sans montant.
      const alerteC0 = { libelle: s.c0.libelle, mois: '2024-01' };
      assert.deepEqual(fev.contrats.map((c) => [c.contratId, c.alerteRemplacement ?? null]), fev.contrats.map((c) => [c.contratId, alerteC0]), 'alerte sur chaque contrat compté');
      assert.deepEqual(fev.contratsSansMontant.filter((c) => 'alerteRemplacement' in c), [], 'aucune alerte sur un contrat sans montant');
      // C8 désigne C0 : seule la différence (nulle) est comptée ; plus d'alerte (C0 est remplacé).
      await b.ok(b.appeler('patch', `/contrats-recurrents/${s.c8.id}/remplacement`, { remplaceContratId: s.c0.id, motif: 'TEST C8 recrée C0 annulé' }, SA()));
      const avant = await releveDe(k1, '2024-02');
      assert.deepEqual(commissions(avant.contrats), [
        [s.c12.id, 14.4, null], [s.c7.id, 6, '2023-12'], [s.c8.id, 0, '2024-01'], [s.c9.id, 13.2, '2024-01'], [s.c5.id, 24, '2024-01'], [s.c10.id, 8.4, '2024-01'],
        [s.c4.id, 144.75, '2024-01'], [s.c11.id, 9.6, '2024-01'],
      ]);
      const ligneC8 = avant.contrats.find((c) => c.contratId === s.c8.id);
      assert.deepEqual(ligneC8.detail.remplacement, { contratId: s.c0.id, libelle: s.c0.libelle, mois: '2024-01', commissionCalculee: 12, commissionComptee: 12, difference: 0 });
      assert.deepEqual(avant.contrats.filter((c) => 'alerteRemplacement' in c).map((c) => c.contratId), [], 'plus d’alerte après la désignation');
      assert.deepEqual([avant.totalContrats, avant.montantDu], [220.35, 220.35]);
      // Arrêté accepté : la garde provisoire N-1136-3 est retirée.
      await b.ok(arreter('2024-02')(), 201);

      // Relevé figé de 02-2024 : mêmes lignes (ordre du relevé figé : par jour de signature), mois d'origine gardés, détail du
      // remplacement compris.
      const fige = await releveDe(k1, '2024-02');
      assert.deepEqual(parId(fige.contrats), parId(avant.contrats), 'contrats figés tels que lus au mois ouvert');
      assert.deepEqual(ids(fige.contrats), [s.c7.id, s.c8.id, s.c9.id, s.c5.id, s.c10.id, s.c4.id, s.c11.id, s.c12.id]);
      assert.deepEqual(fige.contratsSansMontant, avant.contratsSansMontant);
      assert.deepEqual([fige.totalContrats, fige.montantCalcule, fige.montantDu], [220.35, 0, 220.35]);
      const lignes = (await lignesFigees('2024-02')).filter((l) => l.commercialId === k1.id);
      assert.deepEqual(lignes.map((l) => [l.contratRecurrentId, l.contratCompteId, l.source, l.moisOrigine, l.commission, l.motifSansMontant]), [
        [s.c7.id, s.c7.id, 'TARDIF', '2023-12', '6.00', null], [s.c8.id, s.c8.id, 'TARDIF', '2024-01', '0.00', null], [s.c9.id, s.c9.id, 'TARDIF', '2024-01', '13.20', null],
        [s.c5.id, s.c5.id, 'TARDIF', '2024-01', '24.00', null],
        [s.c10.id, s.c10.id, 'TARDIF', '2024-01', '8.40', null], [s.c6.id, null, 'TARDIF', '2024-01', null, 'SANS_ENGAGEMENT'], [s.c4.id, s.c4.id, 'TARDIF', '2024-01', '144.75', null],
        [s.c11.id, s.c11.id, 'TARDIF', '2024-01', '9.60', null], [s.c12.id, s.c12.id, 'MOIS', null, '14.40', null],
      ]);
      assert.deepEqual(await releveEnBase('2024-02', k1).then((r) => [r.montantDu, r.totalContrats]), ['220.35', '220.35']);
      // C4 : sa ligne sans montant de 01-2024 reste, sa ligne comptée est sur 02-2024.
      const { rows } = await b.sql.query('SELECT count(*)::int AS n, count("contratCompteId")::int AS comptees FROM "LigneContratCommission" WHERE "contratRecurrentId" = $1', [s.c4.id]);
      assert.deepEqual(rows, [{ n: 2, comptees: 1 }]);
      // « Mes commissions » de 02-2024 : le relevé figé, mois d'origine compris.
      const mes = await mesCommissions(k1, '2024-02');
      assert.deepEqual([mes.commercial.contrats, mes.commercial.contratsSansMontant, mes.commercial.montantDu], [fige.contrats, fige.contratsSansMontant, 220.35]);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 4. Après l'arrêté de 02-2024 : le sans montant figé n'est plus listé ; un tardif n'est lu qu'au premier mois ouvert.
    // ------------------------------------------------------------------------------------------------------------------------
    // C13, créé maintenant, signé le 10-02-2024 (V2, 2 %) : 100,00 × 12 → 24,00 en 03-2024 (premier mois ouvert), mois d'origine
    // 02-2024 ; absent de 04-2024. C6 (sans montant, figé en 02-2024) n'est plus listé. Écarte : tardif lu à chaque mois ouvert
    // (compté deux fois avant d'être figé) ; sans montant relisté à chaque mois.
    test('après le deuxième arrêté : le contrat sans montant déjà figé n’est plus listé ; un nouveau contrat tardif n’est lu qu’au premier mois ouvert (03-2024), et non au suivant', async () => {
      const { k1 } = s;
      s.c13 = await abonnement({ commercial: k1, signature: '10-02-2024', debut: '01-04-2024' });
      const mars = await releveDe(k1, '2024-03');
      assert.deepEqual([commissions(mars.contrats), mars.contrats.map((c) => c.version.id), mars.contratsSansMontant], [[[s.c13.id, 24, '2024-02']], [k1.plan.versions[1].id], []]);
      const avril = await releveDe(k1, '2024-04');
      assert.deepEqual([avril.contrats, avril.contratsSansMontant, avril.totalContrats], [[], [], 0]);
    });

    // Borne du contrat tardif (règle 12) : un contrat signé le dernier jour arrêté (29-02-2024, dernier jour de 02-2024) et créé après
    // l'arrêté est un contrat tardif du premier mois ouvert (03-2024), mois d'origine 02-2024, selon V2 (2 %) : 75,00 × 12 = 900,00
    // → 18,00 ; avec C13 (24,00), total des contrats 42,00 en 03-2024. Écarte : dernier jour arrêté exclu des tardifs (le contrat,
    // hors des bornes du mois ouvert qui commencent le 01-03-2024, ne serait compté nulle part : 24,00).
    test('borne du contrat tardif : signé le dernier jour arrêté (29-02-2024), le contrat est compté au premier mois ouvert (03-2024, 18,00 €, mois d’origine 02-2024) et non perdu', async () => {
      const { k1 } = s;
      s.c14 = await abonnement({ commercial: k1, signature: '29-02-2024', debut: '01-04-2024', lignes: [L('75')] });
      const corps = await lireMois('2024-03');
      assert.deepEqual([corps.premierJour, corps.dernierJour], ['2024-03-01', '2024-03-31'], 'le mois ouvert commence le lendemain du dernier jour arrêté');
      const mars = de(corps, k1);
      assert.deepEqual([commissions(mars.contrats), mars.contrats.map((c) => c.version.id)], [[[s.c13.id, 24, '2024-02'], [s.c14.id, 18, '2024-02']], [1, 1].map((rang) => k1.plan.versions[rang].id)]);
      assert.deepEqual([mars.totalContrats, mars.montantDu], [42, 42]);
    });

    // Fiche d'un contrat (R-1136-1 de l'avis de l'expert-comptable sur #1136) : commissionCompteeMois, mois de l'arrêté dont le relevé
    // porte la ligne comptée du contrat, null sinon. Écarte : mois d'origine d'un contrat tardif (C7 : 12-2023 et non 02-2024) ; mois
    // de la première ligne, même sans montant (C4 : 01-2024 et non 02-2024) ; mois de la signature ou mois réputé arrêté du jour
    // (C1, signature déplacée en base au 05-03-2024 : rien, ou 03-2024) ; contrat compté au mois ouvert sans arrêté (C13, C14) ; contrat
    // listé sans montant, figé ou non (C3, C6, C20) ; compte perdu par l'annulation (C0) ; contrat recréé compté à 0,00 € (C8, qui
    // désigne C0, I-4b-2b) lu comme jamais compté.
    test('fiche du contrat : le mois de l’arrêté qui a compté le contrat (tardif compris, et non son mois d’origine ; ligne comptée seule, et non une ligne sans montant antérieure ; annulé ensuite compris ; contrat recréé compté à 0,00 € compris), null pour un contrat compté au seul mois ouvert, listé sans montant ou jamais compté', async () => {
      assert.deepEqual(await Promise.all([s.c0, s.c1, s.c7, s.c4, s.c12, s.c13, s.c14, s.c3, s.c6, s.c20, s.c8].map(compteeMois)),
        ['2024-01', '2024-01', '2024-02', '2024-02', '2024-02', null, null, null, null, null, '2024-02']);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 5. Figée en base : déclencheurs et contraintes de LigneContratCommission (migration 20261230120000_arrete_contrats).
    // ------------------------------------------------------------------------------------------------------------------------
    // Écarte : ligne réécrite, supprimée ou vidée en SQL direct ; contrat compté deux fois ; commission négative ; ligne comptée sans
    // version, sans détail, sans contratCompteId, sans mode, sans valeur ou pour un autre contrat (une colonne nulle ne doit pas
    // passer la contrainte) ; ligne sans montant qui renseigne contratCompteId (elle figerait le contrat) ; ligne à la fois
    // comptée et sans montant, ou ni l'une ni l'autre ; ligne tardive sans mois d'origine ; motif ou type inconnus ; une seconde
    // ligne sans montant refusée (elle n'empêche pas un compte, R-I4-3) ; contrat figé supprimable.
    test('figée en base : UPDATE, DELETE et TRUNCATE refusés sur LigneContratCommission ; un contrat ne se compte qu’une fois (contratCompteId unique), une ligne sans montant en plus est admise ; contraintes de la ligne comptée, du motif, de la source et du type ; contrat figé non supprimable', async () => {
      const { rows: [ligne] } = await b.sql.query('SELECT "id", "releveId" FROM "LigneContratCommission" WHERE "contratCompteId" = $1', [s.c2.id]);
      const modif = await b.essaiSql([['UPDATE "LigneContratCommission" SET "commission" = 0 WHERE "id" = $1', [ligne.id]]]);
      assert.ok(modif?.message.includes(MESSAGE_FIGE.modification), `modification refusée : ${JSON.stringify(modif)}`);
      const suppr = await b.essaiSql([['DELETE FROM "LigneContratCommission" WHERE "id" = $1', [ligne.id]]]);
      assert.ok(suppr?.message.includes(MESSAGE_FIGE.suppression), `suppression refusée : ${JSON.stringify(suppr)}`);
      const vidage = await b.essaiSql([['TRUNCATE "LigneContratCommission" CASCADE', []]]);
      assert.ok(vidage?.message.includes('Vidage de « LigneContratCommission » interdit'), `vidage refusé : ${JSON.stringify(vidage)}`);
      const totalReleve = await b.essaiSql([['UPDATE "ReleveCommission" SET "totalContrats" = 0 WHERE "id" = $1', [ligne.releveId]]]);
      assert.ok(totalReleve?.message.includes(MESSAGE_FIGE.modification), `total des contrats du relevé : ${JSON.stringify(totalReleve)}`);

      // Contrat figé, relevé et version : clés RESTRICT (une suppression du contrat bute d'abord sur ses lignes de contrat : la règle
      // de la clé se lit dans le catalogue).
      const { rows: cles } = await b.sql.query(`SELECT conname, confdeltype FROM pg_constraint WHERE conrelid = '"LigneContratCommission"'::regclass AND contype = 'f' ORDER BY conname`);
      assert.deepEqual(cles, [
        { conname: 'LigneContratCommission_contratRecurrentId_fkey', confdeltype: 'r' }, { conname: 'LigneContratCommission_releveId_fkey', confdeltype: 'r' },
        { conname: 'LigneContratCommission_versionId_fkey', confdeltype: 'r' },
      ]);
      // Insertions : une ligne comptée valide pour C3 (jamais compté), puis chacune de ses variantes interdites.
      const v1 = s.k1.plan.versions[0].id;
      const colonnes = ['id', 'releveId', 'contratRecurrentId', 'contratCompteId', 'libelle', 'type', 'clientId', 'clientNom', 'jourSignature', 'jourDebut', 'versionId', 'planNom', 'mode', 'valeur', 'detailBase', 'commission', 'motifSansMontant', 'source', 'moisOrigine'];
      const inserer = (surcharge) => {
        const v = { id: randomUUID(), releveId: ligne.releveId, contratRecurrentId: s.c3.id, contratCompteId: s.c3.id, libelle: 'TEST ligne', type: 'ABONNEMENT', clientId: b.client.id, clientNom: 'TEST',
          jourSignature: '2024-01-20', jourDebut: '2024-02-01', versionId: v1, planNom: 'TEST', mode: 'DEVELOPPE', valeur: '1', detailBase: '{}', commission: '1', motifSansMontant: null, source: 'MOIS', moisOrigine: null, ...surcharge };
        return b.essaiSql([[`INSERT INTO "LigneContratCommission" (${colonnes.map((c) => `"${c}"`).join(', ')}) VALUES (${colonnes.map((c, i) => (c === 'detailBase' ? `$${i + 1}::jsonb` : `$${i + 1}`)).join(', ')})`, colonnes.map((c) => v[c])]]);
      };
      assert.equal(await inserer({}), null, 'ligne comptée valide');
      assert.equal(await inserer({ contratCompteId: null, mode: null, valeur: null, detailBase: null, commission: null, motifSansMontant: 'SANS_ENGAGEMENT', contratRecurrentId: s.c2.id }), null,
        'ligne sans montant d’un contrat déjà compté : admise');
      assert.equal(await inserer({ source: 'TARDIF', moisOrigine: '2024-01' }), null, 'ligne tardive avec son mois d’origine');
      const ecarts = [];
      for (const [quoi, surcharge, contrainte, code = '23514'] of [
        ['contrat déjà compté', { contratRecurrentId: s.c2.id, contratCompteId: s.c2.id }, 'LigneContratCommission_contratCompteId_key', '23505'],
        ['commission négative', { commission: '-0.01' }, 'LigneContratCommission_compte_check'],
        ['compte d’un autre contrat', { contratCompteId: s.c6.id }, 'LigneContratCommission_compte_check'],
        ['ligne comptée sans version', { versionId: null }, 'LigneContratCommission_compte_check'],
        ['ligne comptée sans détail', { detailBase: null }, 'LigneContratCommission_compte_check'],
        ['ligne comptée sans contratCompteId', { contratCompteId: null }, 'LigneContratCommission_compte_check'],
        ['ligne comptée sans mode', { mode: null }, 'LigneContratCommission_compte_check'],
        ['ligne comptée sans valeur', { valeur: null }, 'LigneContratCommission_compte_check'],
        // contratCompteId ne se renseigne que sur une ligne comptée (R-I4-3, en-tête de la migration) : une ligne sans montant ne
        // fige pas le contrat, quelles que soient ses autres colonnes.
        ['ligne sans montant qui fige le contrat', { commission: null, motifSansMontant: 'SANS_ENGAGEMENT' }, 'LigneContratCommission_compte_check'],
        ['ligne sans montant qui fige le contrat, sans mode ni valeur', { commission: null, motifSansMontant: 'SANS_ENGAGEMENT', mode: null, valeur: null }, 'LigneContratCommission_compte_check'],
        ['ligne comptée à un mode inconnu', { mode: 'AUCUNE' }, 'LigneContratCommission_compte_check'],
        ['ligne comptée à une valeur nulle', { valeur: '0' }, 'LigneContratCommission_compte_check'],
        ['comptée et sans montant', { motifSansMontant: 'SANS_PLAN' }, 'LigneContratCommission_montant_ou_motif_check'],
        ['ni comptée ni sans montant', { contratCompteId: null, mode: null, valeur: null, detailBase: null, commission: null }, 'LigneContratCommission_montant_ou_motif_check'],
        ['tardive sans mois d’origine', { source: 'TARDIF' }, 'LigneContratCommission_origine_check'],
        ['du mois avec un mois d’origine', { moisOrigine: '2024-01' }, 'LigneContratCommission_origine_check'],
        ['motif inconnu', { contratCompteId: null, mode: null, valeur: null, detailBase: null, commission: null, motifSansMontant: 'INCONNU' }, 'LigneContratCommission_motif_check'],
        ['type maintenance', { type: 'MAINTENANCE' }, 'LigneContratCommission_type_check'],
      ]) {
        const erreur = await inserer(surcharge);
        if (erreur?.code !== code || erreur?.constraint !== contrainte) ecarts.push(`${quoi} : ${erreur ? `${erreur.code} ${erreur.constraint}` : 'admise'}`);
      }
      // Tous les écarts d'un coup, pour qu'un échec les nomme chacun.
      assert.deepEqual(ecarts, [], 'variantes interdites admises ou refusées par une autre contrainte');
    });
  });
}
