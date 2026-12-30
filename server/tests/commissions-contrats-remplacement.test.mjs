// Sous-lot I-4b-2b : contrat annulé puis recréé, le nouveau contrat désigne celui qu'il remplace (réponse de Nelson du 30-12-2026 à
// R-I4-4, « Le nouveau désigne l'ancien », option (a) de l'avis de l'expert-comptable sur le cadrage d'I-4, § 3.6 ; texte T27 a du
// § 5 : « Remplace le contrat [libellé], déjà compté au mois [MM-AAAA] : seule la différence est versée. »).
//
// Règle appliquée (option (a), mot pour mot) : « le nouveau contrat désigne celui qu'il remplace. Iris verse alors la
// différence, nouveau montant moins montant figé, jamais négative d'office ; une différence négative passe par une régularisation
// motivée ». Choix de mise en œuvre du code
// (choix par défaut, à confirmer, en-tête de contratsRecurrents/remplacement.ts) éprouvés ici :
//  - PATCH /api/contrats-recurrents/:id/remplacement { remplaceContratId (null pour retirer), motif } : comptes qui gèrent les
//    contrats récurrents (administration et assistante technique), en session seulement, motif obligatoire, journal REMPLACEMENT ;
//  - le contrat qui désigne : abonnement ou location financée, actif, avec un commercial, pas encore compté ; un contrat terminé ou
//    annulé ne se modifie plus (ni désignation ni retrait) ; l'annulation d'un contrat pas encore compté (registre ou annulation de
//    son devis) retire d'office sa désignation, sous le motif de l'annulation ; un contrat compté ou terminé garde la sienne ;
//  - le contrat désigné : annulé, compté à un arrêté avec un montant pour le même commercial, remplacé par aucun autre ; ni client,
//    ni date de signature imposés ;
//  - montant : max(0, commission calculée − commission déjà comptée), la différence signée gardée au détail ; pour une chaîne
//    (A → B → C), la commission déjà comptée est celle de toute la chaîne ;
//  - alerte au relevé du mois ouvert sur un contrat compté qui ne désigne rien quand un contrat annulé du même client, compté pour le
//    même commercial et remplacé par aucun, existe ; l'arrêté n'est jamais refusé pour autant (la garde N-1136-3 d'I-4b-2a est
//    retirée) ;
//  - le commercial d'un contrat qui désigne ne se change plus ; la fiche rend la désignation et les contrats désignables, sans montant.
//
// Montants (plan V1 du 01-01-2023, abonnements en développé à 1 %, pour K1 et K2) : chaque contrat a une commission propre, et
// chaque différence se lit dans le total. Lectures écartées écrites au-dessus de chaque test.
//
// Scénario joué dans l'ordre (les arrêtés ne s'annulent pas) : mois civils (« Commande », sans jour de coupure) ; arrêté de 01-2024,
// annulation des contrats comptés ; contrats recréés en 02-2024 (mois ouvert), désignations, arrêté de 02-2024 ; chaîne en 03-2024 ;
// chaîne de trois maillons, arrêtés de 03-2024, 04-2024 et 05-2024, contrat tardif lu en 06-2024 (test 12) ; verrou partagé des
// arrêtés (test 13).
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, banc d'aides/facture-echeance.mjs). Sans TEST_DATABASE_URL,
// il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, describe } from 'node:test';
import { banc, jourSociete } from './aides/facture-echeance.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Sous-lot I-4b-2b : contrat annulé puis recréé (désignation du contrat remplacé, droits et refus, différence positive, nulle ou négative, chaîne, contrat tardif, alerte, relevé figé, fiche, journal)';

// Refus, mot pour mot (contratsRecurrents/remplacement.ts, commercial.ts ; gardes).
const REFUS = {
  invalide: 'Contrat remplacé invalide.',
  motif: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.',
  introuvable: 'Contrat récurrent introuvable.',
  type: 'Seuls un abonnement ou une location financée désignent le contrat qu’ils remplacent : les commissions sur contrat ne valent que pour eux.',
  statut: 'Un contrat récurrent terminé ou annulé ne se modifie plus : le contrat qu’il remplace ne se désigne ni ne se retire.',
  sansCommercial: 'Choisissez d’abord le commercial de ce contrat : le contrat remplacé doit avoir été compté pour le même commercial.',
  fige: 'La commission de ce contrat est déjà comptée et figée à un arrêté : le contrat qu’il remplace ne se désigne plus. Une erreur se corrige par une régularisation motivée.',
  inchange: 'Ce contrat désigne déjà ce contrat remplacé.',
  aucun: 'Ce contrat ne désigne aucun contrat remplacé.',
  cible: 'Le contrat remplacé doit être un contrat annulé, compté à un arrêté pour le même commercial, et remplacé par aucun autre contrat.',
  commercial: 'Ce contrat désigne le contrat qu’il remplace : retirez d’abord la désignation pour changer de commercial.',
  garde: 'Accès réservé à l’administration et à l’assistante technique.',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
};
const ADMIS = ['SA', 'AD', 'AD-COM', 'DIR', 'AT', 'AT2'];
const REFUSES = ['CT', 'RESP', 'DC', 'AC', 'CPT', 'TECH', 'COM'];

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('i4b2b');
    const SA = () => b.par('SA');
    const acteur = (code) => (code === 'SA' ? b.secours : b.comptes[code]);
    const autres = {};
    // Contrats du scénario par nom (A1… : 01-2024 ; B1… : 02-2024 ; C4, C8 : 03-2024), et nom d'un identifiant.
    const n = {};
    const nom = (id) => Object.keys(n).find((k) => n[k].id === id) ?? id;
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
    const nouveauCommercial = async (libelle) => {
      const suffixe = b.suffixe();
      const compte = await b.prisma.user.create({ data: { email: `i4b2b.${suffixe}@iris.test`, name: `TEST I-4b-2b ${libelle} ${suffixe}`, role: 'COMMERCIAL' } });
      const plan = { id: randomUUID(), version: randomUUID() };
      await enReplica([
        ['INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())', [plan.id, `TEST Plan I-4b-2b ${libelle} ${suffixe}`, b.secours.id]],
        [`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa", "objectifMargeMensuel",
          "primeObjectifMarge", "primeSuiviAdministratif", "createdById", "recurrentAbonnementMode", "recurrentAbonnementValeur", "recurrentLocationMode", "recurrentLocationValeur",
          "retractationAnnuleCommission")
          VALUES ($1, $2, '2023-01-01'::date, '[]'::jsonb, '[]'::jsonb, 0, 0, 0, 0, 0, $3, 'DEVELOPPE', 1, 'AUCUNE', NULL, false)`, [plan.version, plan.id, b.secours.id]],
        ['INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, \'2023-01-01\'::date, $4)',
          [randomUUID(), compte.id, plan.id, b.secours.id]],
      ]);
      return { ...compte, auth: b.entete(b.jwt.sign({ id: compte.id }, process.env.JWT_SECRET)), plan };
    };

    // --- Contrats (l'API) ---
    // Abonnement mensuel à échoir, une ligne au prix donné (quantité 1) ; engagement de 12 mois : base = prix × 12, commission 1 %.
    const abonnement = (cle, { client = b.client, commercial = autres.K1, signature, debut, engagement = 12, prix = '100' }) => b.creerContrat({
      client, libelle: `TEST ${cle} I-4b-2b ${b.suffixe()}`, commercialId: commercial?.id ?? null, dateSignature: signature, dateDebut: debut, periodiciteFacturationMois: 1,
      terme: 'A_ECHOIR', dureeEngagementMois: engagement, ...(engagement === null ? {} : { reconductionTacite: false }), tauxRemise: null, tauxAugmentation: '0',
      lignes: [b.ligne({ dateDebut: debut, prixUnitaireHt: prix })],
    }).then((c) => { n[cle] = c; return c; });
    const annuler = (cle) => b.ok(b.changerStatut(n[cle].id, 'ANNULE'));
    const motif = (texte = 'contrat recréé') => `TEST ${texte}`;
    const designer = (contrat, cible, auth = SA(), texte = motif()) => b.appeler('patch', `/contrats-recurrents/${contrat.id}/remplacement`,
      { remplaceContratId: cible === null ? null : cible.id ?? cible, motif: texte }, auth);
    const ecrit = async (appel, statut, quoi) => {
      const avant = await b.empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      return { res, tables: tablesChangees(avant, await b.empreinte()) };
    };
    const remplaceEnBase = async (id) => (await b.sql.query('SELECT "remplaceContratId" FROM "ContratRecurrent" WHERE "id" = $1', [id])).rows[0].remplaceContratId;
    const journalDuContrat = async (id) => (await b.sql.query(`SELECT "action", "cible", "cibleId", "avant", "apres", "motif", "auteurId", "auteurNom"
      FROM "JournalSaisieChantier" WHERE "contratRecurrentId" = $1 ORDER BY "createdAt", "id"`, [id])).rows;
    const entreeRemplacement = (id, code, avant, apres, texte) => ({
      action: 'REMPLACEMENT', cible: 'CONTRAT_RECURRENT', cibleId: id, auteurId: acteur(code).id, auteurNom: acteur(code).name, motif: texte,
      avant: { remplaceContratId: avant?.id ?? null, remplaceLibelle: avant?.libelle ?? null }, apres: { remplaceContratId: apres?.id ?? null, remplaceLibelle: apres?.libelle ?? null },
    });

    // --- Lectures (sans écriture : empreinte de toute la base) ---
    const fiche = (cle, auth = SA()) => b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${n[cle].id}`, undefined, auth), 200, `fiche ${cle}`);
    const lireMois = (mois) => b.sansEcriture(() => b.appeler('get', `/commissions?mois=${mois}`, undefined, SA()), 200, `commissions ${mois}`);
    const releveDe = async (k, mois) => {
      const ligne = (await lireMois(mois)).commerciaux.find((c) => c.commercial.id === k.id);
      assert.ok(ligne, `${k.name} absent de ${mois}`);
      return ligne;
    };
    // Commission de chaque contrat compté, par nom ; alerte de chaque contrat compté (nom du contrat annulé et mois, ou null).
    const parNom = (releve) => Object.fromEntries(releve.contrats.map((c) => [nom(c.contratId), c.commission]));
    const alertes = (releve) => Object.fromEntries(releve.contrats.map((c) => [nom(c.contratId), c.alerteRemplacement ? [c.alerteRemplacement.libelle, c.alerteRemplacement.mois] : null]));
    const alerte = (cle, mois) => [n[cle].libelle, mois];
    const ligneDe = (releve, cle) => releve.contrats.find((c) => c.contratId === n[cle].id);
    const remplacement = (cle, mois, calculee, comptee, difference) => ({ contratId: n[cle].id, libelle: n[cle].libelle, mois, commissionCalculee: calculee, commissionComptee: comptee, difference });
    const sansAlerte = (contrats) => contrats.map(({ alerteRemplacement: _a, ...c }) => c);
    const parId = (liste) => [...liste].sort((x, y) => (x.contratId < y.contratId ? -1 : 1));
    // Contrat désignable tel que la fiche le rend (aucun montant).
    const nomClient = (c) => c.nomCommercial || c.raisonSociale;
    const designable = (cle, client, jourSignature, mois) => ({ id: n[cle].id, libelle: n[cle].libelle, client: nomClient(client), jourSignature, mois });
    const lignesFigees = async (mois, k) => (await b.sql.query(`SELECT l."contratRecurrentId", l."contratCompteId", l."commission"::text AS "commission", l."source", l."moisOrigine", l."detailBase"
      FROM "LigneContratCommission" l JOIN "ReleveCommission" r ON r."id" = l."releveId" JOIN "ArreteCommission" a ON a."id" = r."arreteId"
      WHERE a."mois" = $1 AND r."commercialId" = $2 ORDER BY l."jourSignature", l."libelle"`, [mois, k.id])).rows;
    const releveEnBase = async (mois, k) => (await b.sql.query(`SELECT r."montantDu"::text AS "montantDu", r."totalContrats"::text AS "totalContrats"
      FROM "ReleveCommission" r JOIN "ArreteCommission" a ON a."id" = r."arreteId" WHERE a."mois" = $1 AND r."commercialId" = $2`, [mois, k.id])).rows[0];

    before(async () => {
      await b.ok(b.appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null }));
      autres.K1 = await nouveauCommercial('K1');
      autres.K2 = await nouveauCommercial('K2');
      autres.clientB = await b.nouveauClient('client B I-4b-2b');
      autres.clientC = await b.nouveauClient('client C I-4b-2b');
      autres.clientD = await b.nouveauClient('client D I-4b-2b');
      const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
      const cle = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé I-4b-2b ${b.suffixe()}`, scopes }), 201);
      autres.cle = b.entete(cle.apiKey);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 1. Mois 01-2024 : contrats comptés, arrêté, puis annulation (les contrats « à remplacer »).
    // ------------------------------------------------------------------------------------------------------------------------
    // K1 (client A sauf mention) : A10 signé le 09-01 (100,00 → 12,00), A1 le 10-01 (100,00 → 12,00), A2 le 12-01 (300,00 → 36,00),
    // A3 le 15-01 (200,00 → 24,00), A4 le 18-01 (50,00 → 6,00), A8 le 19-01 (50,00 → 6,00), A5 le 20-01 pour le client B (200,00 →
    // 24,00), A7 le 24-01 sans engagement (sans montant), A9 le 25-01 (100,00 → 12,00, qui restera actif) ; K2 : A6 le 22-01 pour le
    // client D (100,00 → 12,00). Total des contrats de K1 132,00, de K2 12,00. Tous annulés après l'arrêté, sauf A9.
    test('mois 01-2024 arrêté : les contrats comptés sont figés (contratCompteId), puis annulés, sauf A9 ; A7 reste sans montant', async () => {
      const { K1, K2 } = autres;
      const debut = '01-02-2024';
      await abonnement('A10', { signature: '09-01-2024', debut });
      await abonnement('A1', { signature: '10-01-2024', debut });
      await abonnement('A2', { signature: '12-01-2024', debut, prix: '300' });
      await abonnement('A3', { signature: '15-01-2024', debut, prix: '200' });
      await abonnement('A4', { signature: '18-01-2024', debut, prix: '50' });
      await abonnement('A8', { signature: '19-01-2024', debut, prix: '50' });
      await abonnement('A5', { client: autres.clientB, signature: '20-01-2024', debut, prix: '200' });
      await abonnement('A6', { client: autres.clientD, commercial: K2, signature: '22-01-2024', debut });
      await abonnement('A7', { signature: '24-01-2024', debut, engagement: null });
      await abonnement('A9', { signature: '25-01-2024', debut });
      await b.ok(b.appeler('post', '/commissions/arretes', { mois: '2024-01' }, SA()), 201);
      const janvier = await lireMois('2024-01');
      const k1 = janvier.commerciaux.find((c) => c.commercial.id === K1.id);
      assert.deepEqual(parNom(k1), { A10: 12, A1: 12, A2: 36, A3: 24, A4: 6, A8: 6, A5: 24, A9: 12 });
      assert.deepEqual(k1.contratsSansMontant.map((c) => nom(c.contratId)), ['A7']);
      assert.deepEqual([k1.totalContrats, parNom(janvier.commerciaux.find((c) => c.commercial.id === K2.id))], [132, { A6: 12 }]);
      for (const cle of ['A10', 'A1', 'A2', 'A3', 'A4', 'A8', 'A5', 'A6', 'A7']) await annuler(cle);
      s.janvier = await lireMois('2024-01');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 2. Contrats recréés en 02-2024 (mois ouvert) : fiche (contrats désignables, sans montant) et alerte avant toute désignation.
    // ------------------------------------------------------------------------------------------------------------------------
    // K1 : B1 (client A, 05-02, 150,00 → 18,00), B2 (06-02, 100,00 → 12,00), B3 (07-02, 200,00 → 24,00), B4 (08-02, 60,00 → 7,20),
    // B8 (09-02, 40,00 → 4,80), D1 (client D, 10-02, 100,00 → 12,00), C1 (client C, 11-02, 12,00), F1 (client A, 12-02, 12,00), G1
    // (client C, 13-02, 12,00), et B5 (client B), signé le 21-01-2024 dans le mois arrêté, créé maintenant : contrat tardif,
    // 300,00 → 36,00, mois d'origine 01-2024. Total des contrats de K1 150,00 avant toute désignation.
    // Contrats désignables par un contrat de K1 : annulés, comptés pour K1, remplacés par aucun ; par date de signature décroissante :
    // A5 (client B : aucune condition de client), A8, A4, A3, A2, A1, A10. Écarte : A9 (actif), A7 (sans montant), A6 (compté pour
    // K2), le contrat lui-même ; un montant dans la fiche (lue par l'assistante technique, qui ne lit pas les commissions).
    // Alerte (contrat annulé du même client, compté pour le même commercial, remplacé par aucun ; le plus récemment signé) : A8 pour
    // chaque contrat compté du client A ; A5 pour B5 (client B) ; aucune pour D1 (client D : A6 est compté pour K2), ni pour C1 et G1
    // (client C, aucun contrat annulé). Écarte : alerte qui ignorerait le client (C1 recevrait A5), le commercial (D1 recevrait A6),
    // le statut (A9, signé le 25-01, serait choisi) ou la ligne comptée (A7, signé le 24-01, serait choisi) ; le plus ancien choisi
    // (A10) ; alerte sur un contrat sans montant.
    test('fiche d’un contrat recréé : les contrats annulés comptés pour son commercial et remplacés par aucun, sans montant, lus aussi par l’assistante technique ; relevé du mois ouvert : alerte sur chaque contrat compté dont le client a un contrat annulé compté pour le même commercial, et sur lui seul', async () => {
      const debut = '01-03-2024';
      await abonnement('B1', { signature: '05-02-2024', debut, prix: '150' });
      await abonnement('B2', { signature: '06-02-2024', debut });
      await abonnement('B3', { signature: '07-02-2024', debut, prix: '200' });
      await abonnement('B4', { signature: '08-02-2024', debut, prix: '60' });
      await abonnement('B8', { signature: '09-02-2024', debut, prix: '40' });
      await abonnement('D1', { client: autres.clientD, signature: '10-02-2024', debut });
      await abonnement('C1', { client: autres.clientC, signature: '11-02-2024', debut });
      await abonnement('F1', { signature: '12-02-2024', debut });
      await abonnement('G1', { client: autres.clientC, signature: '13-02-2024', debut });
      await abonnement('B5', { client: autres.clientB, signature: '21-01-2024', debut, prix: '300' });

      const tous = [
        designable('A5', autres.clientB, '2024-01-20', '2024-01'), designable('A8', b.client, '2024-01-19', '2024-01'), designable('A4', b.client, '2024-01-18', '2024-01'),
        designable('A3', b.client, '2024-01-15', '2024-01'), designable('A2', b.client, '2024-01-12', '2024-01'), designable('A1', b.client, '2024-01-10', '2024-01'),
        designable('A10', b.client, '2024-01-09', '2024-01'),
      ];
      for (const code of ['SA', 'AT']) {
        const f = await fiche('B1', b.par(code));
        assert.deepEqual([f.remplaceContratId, f.remplacement, f.remplacementsPossibles], [null, null, tous], `fiche de B1 lue par ${code}`);
      }
      // Contrat déjà compté (A9) ou annulé (A1) : aucun contrat désignable (maintenance et contrat sans commercial : test 4).
      assert.deepEqual([(await fiche('A9')).remplacementsPossibles, (await fiche('A1')).remplacementsPossibles], [[], []]);

      const fev = await releveDe(autres.K1, '2024-02');
      assert.deepEqual(parNom(fev), { B1: 18, B2: 12, B3: 24, B4: 7.2, B8: 4.8, D1: 12, C1: 12, F1: 12, G1: 12, B5: 36 });
      assert.equal(ligneDe(fev, 'B5').moisOrigine, '2024-01');
      assert.deepEqual([fev.totalContrats, fev.montantDu], [150, 150]);
      const a8 = alerte('A8', '2024-01');
      assert.deepEqual(alertes(fev), { B1: a8, B2: a8, B3: a8, B4: a8, B8: a8, F1: a8, B5: alerte('A5', '2024-01'), D1: null, C1: null, G1: null });
      assert.equal(fev.contrats.filter((c) => c.detail.remplacement !== undefined).length, 0, 'aucun détail de remplacement avant la désignation');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 3. Droits et corps de la route (rien n'est écrit).
    // ------------------------------------------------------------------------------------------------------------------------
    test('désignation, droits et corps : 403 au conducteur de travaux, au responsable, au directeur commercial, à l’assistante commerciale, au comptable, au technicien et au commercial ; 401 sans session et par une clé d’intégration ; 400 sans la clé remplaceContratId, vide ou qui n’est pas un texte, puis motif invalide ; 404 contrat inconnu ; rien n’est écrit', async () => {
      const { B1, A1 } = n;
      for (const code of REFUSES) await b.refuse(() => designer(B1, A1, b.par(code)), 403, REFUS.garde, code);
      await b.refuse(() => designer(B1, A1, null), 401, REFUS.authentification, 'sans session');
      await b.refuse(() => designer(B1, A1, autres.cle), 401, REFUS.session, 'clé d’intégration');
      const patch = (corps) => () => b.appeler('patch', `/contrats-recurrents/${B1.id}/remplacement`, corps, SA());
      for (const [quoi, corps] of [['corps vide', {}], ['sans la clé', { motif: motif() }], ['vide', { remplaceContratId: '', motif: motif() }],
        ['espaces', { remplaceContratId: '   ', motif: motif() }], ['nombre', { remplaceContratId: 42, motif: motif() }], ['objet', { remplaceContratId: { id: A1.id }, motif: motif() }],
        ['tableau', { remplaceContratId: [A1.id], motif: motif() }], ['sans la clé ni motif valide', { motif: 'x' }]]) {
        await b.refuse(patch(corps), 400, REFUS.invalide, quoi);
      }
      for (const [quoi, texte] of [['absent', undefined], ['vide', ''], ['deux caractères', 'ab'], ['501 caractères', 'a'.repeat(501)], ['retour à la ligne', 'TEST motif\nsur deux lignes'], ['nombre', 123]]) {
        await b.refuse(patch({ remplaceContratId: A1.id, ...(texte === undefined ? {} : { motif: texte }) }), 400, REFUS.motif, `motif ${quoi}`);
      }
      // Retrait aussi : motif obligatoire.
      await b.refuse(patch({ remplaceContratId: null }), 400, REFUS.motif, 'retrait sans motif');
      await b.refuse(() => b.appeler('patch', `/contrats-recurrents/${randomUUID()}/remplacement`, { remplaceContratId: A1.id, motif: motif() }, SA()), 404, REFUS.introuvable, 'contrat inconnu');
      assert.equal(await remplaceEnBase(B1.id), null);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 4. Refus 409 de la désignation (rien n'est écrit).
    // ------------------------------------------------------------------------------------------------------------------------
    // Écarte : contrat de maintenance admis ; contrat annulé qui désigne ou retire ; contrat sans commercial admis (ou refusé par le
    // texte de la cible) ; contrat désigné actif (A9), sans montant (A7), jamais compté (X1), compté pour un autre commercial (A6),
    // lui-même ou inconnu ; retrait d'une désignation absente qui écrirait une entrée de journal (texte : N1 de l'audit, « Ce contrat
    // ne désigne aucun contrat remplacé. »).
    test('désignation, refus 409 sans rien écrire : contrat de maintenance (désignation ou retrait), contrat annulé (désignation ou retrait), contrat sans commercial ; contrat désigné actif, sans montant, jamais compté, compté pour un autre commercial, lui-même ou inconnu ; retrait sans désignation', async () => {
      const { B1, A1 } = n;
      const maintenance = await b.creerContrat({ type: 'MAINTENANCE', libelle: `TEST Maintenance I-4b-2b ${b.suffixe()}` });
      await b.refuse(() => designer(maintenance, A1), 409, REFUS.type, 'contrat de maintenance');
      await b.refuse(() => designer(maintenance, null), 409, REFUS.type, 'contrat de maintenance, retrait');
      n.MAINT = maintenance;
      assert.deepEqual([(await fiche('MAINT')).remplacement, (await fiche('MAINT')).remplacementsPossibles], [null, []], 'fiche du contrat de maintenance');
      await abonnement('Z1', { client: autres.clientC, signature: '15-02-2024', debut: '01-03-2024' });
      await annuler('Z1');
      // Contrat qui ne désignait rien : l'annulation n'écrit aucune entrée REMPLACEMENT.
      assert.deepEqual((await journalDuContrat(n.Z1.id)).map((e) => e.action), ['CREATION', 'ANNULATION']);
      await b.refuse(() => designer(n.Z1, A1), 409, REFUS.statut, 'contrat annulé');
      await b.refuse(() => designer(n.Z1, null), 409, REFUS.statut, 'contrat annulé, retrait (le statut passe avant « aucune désignation »)');
      assert.deepEqual((await fiche('Z1')).remplacementsPossibles, [], 'fiche d’un contrat annulé jamais compté');
      const sans = await abonnement('S1', { client: autres.clientC, commercial: null, signature: '16-02-2024', debut: '01-03-2024' });
      await b.refuse(() => designer(sans, A1), 409, REFUS.sansCommercial, 'contrat sans commercial');
      assert.deepEqual((await fiche('S1')).remplacementsPossibles, [], 'fiche du contrat sans commercial');
      await abonnement('X1', { client: autres.clientC, signature: '17-02-2024', debut: '01-03-2024' });
      await annuler('X1');
      for (const [quoi, cible] of [['contrat actif compté (A9)', n.A9], ['contrat annulé sans montant (A7)', n.A7], ['contrat annulé jamais compté (X1)', n.X1],
        ['contrat compté pour un autre commercial (A6)', n.A6], ['lui-même', B1], ['contrat inconnu', randomUUID()]]) {
        await b.refuse(() => designer(B1, cible), 409, REFUS.cible, quoi);
      }
      // Retrait d'une désignation absente : refusé, sans entrée de journal.
      await b.refuse(() => designer(B1, null), 409, REFUS.aucun, 'retrait sans désignation');
      assert.equal(await remplaceEnBase(B1.id), null);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 5. Désignation et retrait par chaque compte admis, journal, fiche, commercial verrouillé.
    // ------------------------------------------------------------------------------------------------------------------------
    // G1 (client C) désigne A10 (client A : aucune condition de client), puis retire, tour à tour par SA, AD, AD-COM, DIR, AT et AT2 ;
    // seules les tables ContratRecurrent et JournalSaisieChantier changent ; entrée REMPLACEMENT exacte (avant, après, motif, auteur).
    // Désigné, G1 ne change pas de commercial (409) ; après le retrait, il passe à K2.
    test('désignation puis retrait par chaque compte de l’administration et l’assistante technique (200) : contrat et journal seuls écrits, entrée REMPLACEMENT exacte, lue par la route du journal ; fiche ; commercial refusé tant que la désignation existe', async () => {
      const { G1, A10, K2 } = { ...n, K2: autres.K2 };
      let enPlace = null;
      for (const code of ADMIS) {
        const cible = enPlace ? null : A10;
        const texte = motif(`${cible ? 'désignation' : 'retrait'} par ${code}`);
        const { res, tables } = await ecrit(() => designer(G1, cible, b.par(code), texte), 200, code);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : tables écrites`);
        assert.deepEqual([res.body.id, res.body.remplaceContratId], [G1.id, cible?.id ?? null], `${code} : réponse`);
        assert.equal(await remplaceEnBase(G1.id), cible?.id ?? null, `${code} : base`);
        assert.deepEqual((await journalDuContrat(G1.id)).at(-1), entreeRemplacement(G1.id, code, enPlace, cible, texte), `${code} : journal`);
        enPlace = cible;
      }
      const lu = await b.ok(b.appeler('get', `/contrats-recurrents/${G1.id}/journal-saisies`));
      assert.deepEqual(lu.slice(0, 2).map((e) => [e.action, e.avant, e.apres, e.motif]), [
        ['REMPLACEMENT', { remplaceContratId: A10.id, remplaceLibelle: A10.libelle }, { remplaceContratId: null, remplaceLibelle: null }, motif('retrait par AT2')],
        ['REMPLACEMENT', { remplaceContratId: null, remplaceLibelle: null }, { remplaceContratId: A10.id, remplaceLibelle: A10.libelle }, motif('désignation par AT')],
      ]);

      // Désigné : la fiche rend la désignation (sans montant) ; A10 n'est plus désignable ; le commercial ne se change plus.
      await b.ok(designer(G1, A10, SA(), motif('désignation avant le changement de commercial')));
      const f = await fiche('G1', b.par('AT'));
      assert.deepEqual(f.remplacement, { id: A10.id, libelle: A10.libelle, mois: '2024-01' });
      assert.ok(!f.remplacementsPossibles.some((c) => c.id === A10.id), 'A10, remplacé par G1, n’est plus désignable');
      const changer = (auth = SA()) => b.appeler('patch', `/contrats-recurrents/${G1.id}/commercial`, { commercialId: K2.id, motif: motif('changement de commercial') }, auth);
      await b.refuse(() => changer(), 409, REFUS.commercial, 'commercial d’un contrat qui désigne');
      await b.ok(designer(G1, null, b.par('AT'), motif('retrait avant le changement de commercial')));
      await b.ok(changer());
      assert.deepEqual((await journalDuContrat(G1.id)).map((e) => e.action), ['CREATION', ...ADMIS.map(() => 'REMPLACEMENT'), 'REMPLACEMENT', 'REMPLACEMENT', 'CHANGEMENT_COMMERCIAL']);
      assert.deepEqual((await fiche('B1')).remplacementsPossibles.map((c) => nom(c.id)), ['A5', 'A8', 'A4', 'A3', 'A2', 'A1', 'A10'], 'A10 de nouveau désignable après le retrait');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 6. Montants au mois ouvert (02-2024) : différence positive, nulle ou négative ramenée à 0, contrat tardif, total et montant dû.
    // ------------------------------------------------------------------------------------------------------------------------
    // Désignations : B8 → A8 (4,80 − 6,00 = −1,20 → 0,00) ; puis B4 → A4 (7,20 − 6,00 = 1,20) ; B3 → A3 (24,00 − 24,00 = 0,00) ;
    // B2 → A2 (12,00 − 36,00 = −24,00 → 0,00) ; B1 → A1, signé à une autre date (18,00 − 12,00 = 6,00) ; B5 → A5, contrat tardif
    // (36,00 − 24,00 = 12,00).
    // Total des contrats de K1 (G1 est passé à K2) : 6,00 + 0 + 0 + 1,20 + 0 + 12,00 + 12,00 (D1) + 12,00 (C1) + 12,00 (F1) = 55,20 ;
    // montant dû 55,20. Lectures écartées : commission entière (138,00 ; B1 18,00) ; commission de l'ancien contrat reprise (B1
    // 12,00) ; somme des deux (B1 30,00) ; différence inversée (B1 −6,00 ou 0,00 ; B4 −1,20 ou 0,00) ; différence négative reprise
    // (B2 −24,00, B8 −1,20 : total 30,00) ou prise en valeur absolue (B2 24,00, B8 1,20 : total 80,40) ; détail sans la différence
    // signée (−24 et −1,2) ; contrat tardif non déduit (B5 36,00).
    // Alerte : après B8 → A8, celle du client A passe à A4 (A8 est remplacé) ; à la fin, à A10, seul contrat annulé non remplacé du
    // client A ; aucune sur un contrat qui désigne. Écarte : alerte qui ignorerait le remplacement (F1 garderait A8) ; alerte sur un
    // contrat qui désigne.
    test('différence versée au mois ouvert : positive (6,00 €, 1,20 €, contrat tardif 12,00 €), nulle (0,00 €) ou négative ramenée à 0,00 € avec la différence signée au détail ; total des contrats et montant dû 55,20 € ; alerte qui suit les contrats encore à remplacer ; contrat déjà remplacé ou désignation identique refusés ; relevé arrêté de 01-2024 inchangé', async () => {
      const { K1, K2 } = autres;
      await b.ok(designer(n.B8, n.A8));
      const apresB8 = await releveDe(K1, '2024-02');
      assert.equal(ligneDe(apresB8, 'B8').commission, 0);
      assert.deepEqual(ligneDe(apresB8, 'B8').detail.remplacement, remplacement('A8', '2024-01', 4.8, 6, -1.2));
      const a4 = alerte('A4', '2024-01');
      assert.deepEqual(alertes(apresB8), { B1: a4, B2: a4, B3: a4, B4: a4, B8: null, F1: a4, B5: alerte('A5', '2024-01'), D1: null, C1: null });

      for (const [qui, quoi] of [['B4', 'A4'], ['B3', 'A3'], ['B2', 'A2'], ['B1', 'A1'], ['B5', 'A5']]) await b.ok(designer(n[qui], n[quoi], b.par('AT'), motif(`${qui} recrée ${quoi}`)));
      const fev = await releveDe(K1, '2024-02');
      assert.deepEqual(parNom(fev), { B1: 6, B2: 0, B3: 0, B4: 1.2, B8: 0, D1: 12, C1: 12, F1: 12, B5: 12 });
      assert.deepEqual(Object.fromEntries(['B1', 'B2', 'B3', 'B4', 'B8', 'B5'].map((cle) => [cle, ligneDe(fev, cle).detail.remplacement])), {
        B1: remplacement('A1', '2024-01', 18, 12, 6), B2: remplacement('A2', '2024-01', 12, 36, -24), B3: remplacement('A3', '2024-01', 24, 24, 0),
        B4: remplacement('A4', '2024-01', 7.2, 6, 1.2), B8: remplacement('A8', '2024-01', 4.8, 6, -1.2), B5: remplacement('A5', '2024-01', 36, 24, 12),
      });
      // La base du contrat reste la sienne (18,00 € de commission sur 1 800,00 €) : seule la commission est diminuée.
      assert.deepEqual([ligneDe(fev, 'B1').detail.base, ligneDe(fev, 'B5').moisOrigine], [1800, '2024-01']);
      assert.deepEqual([fev.totalContrats, fev.montantCalcule, fev.montantDu], [55.2, 0, 55.2]);
      const a10 = alerte('A10', '2024-01');
      assert.deepEqual(alertes(fev), { B1: null, B2: null, B3: null, B4: null, B8: null, F1: a10, B5: null, D1: null, C1: null });
      assert.deepEqual(parNom(await releveDe(K2, '2024-02')), { G1: 12 });
      s.fevrier = fev;

      // Contrat déjà remplacé (A2, par B2 ; A4, par B4) ou désignation identique : refusés, rien n'est écrit.
      await b.refuse(() => designer(n.F1, n.A2), 409, REFUS.cible, 'contrat déjà remplacé (A2)');
      await b.refuse(() => designer(n.B1, n.A4), 409, REFUS.cible, 'contrat déjà remplacé (A4)');
      await b.refuse(() => designer(n.B1, n.A1), 409, REFUS.inchange, 'désignation identique');
      assert.deepEqual((await fiche('F1')).remplacementsPossibles.map((c) => nom(c.id)), ['A10'], 'seul A10 reste désignable');
      const f = await fiche('B1', b.par('AT'));
      assert.deepEqual([f.remplacement, f.commissionCompteeMois], [{ id: n.A1.id, libelle: n.A1.libelle, mois: '2024-01' }, null]);
      // Le relevé arrêté de 01-2024 ne change pas.
      assert.deepEqual(await lireMois('2024-01'), s.janvier, 'relevé figé de 01-2024 inchangé');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 7. Arrêté de 02-2024 : accepté malgré l'alerte (F1) ; lignes figées, à 0,00 € comprises ; détail gardé ; refus du figé.
    // ------------------------------------------------------------------------------------------------------------------------
    // Écarte : arrêté refusé par une alerte (garde N-1136-3) ; relevé figé qui recalculerait la commission entière ou perdrait le
    // détail du remplacement ; ligne à 0,00 € non figée (le contrat serait recompté au mois suivant) ; montant dû figé à 138,00 ;
    // alerte figée sur le relevé ; désignation changée après l'arrêté.
    test('arrêté de 02-2024 accepté malgré une alerte : le relevé figé garde chaque différence et son détail, sans alerte ; lignes à 0,00 € figées (contratCompteId) ; montant dû 55,20 € en base ; désignation et retrait refusés sur un contrat compté ; fiche', async () => {
      const { K1 } = autres;
      await b.ok(b.appeler('post', '/commissions/arretes', { mois: '2024-02' }, SA()), 201);
      const fige = await releveDe(K1, '2024-02');
      assert.deepEqual(parId(fige.contrats), parId(sansAlerte(s.fevrier.contrats)), 'contrats figés tels que lus au mois ouvert, détail compris, sans alerte');
      assert.deepEqual(fige.contrats.filter((c) => 'alerteRemplacement' in c), [], 'aucune alerte sur le relevé figé');
      assert.deepEqual([fige.totalContrats, fige.montantDu], [55.2, 55.2]);
      assert.deepEqual(await releveEnBase('2024-02', K1), { montantDu: '55.20', totalContrats: '55.20' });
      const lignes = await lignesFigees('2024-02', K1);
      assert.deepEqual(lignes.map((l) => [nom(l.contratRecurrentId), nom(l.contratCompteId), l.commission, l.source, l.moisOrigine]), [
        ['B5', 'B5', '12.00', 'TARDIF', '2024-01'], ['B1', 'B1', '6.00', 'MOIS', null], ['B2', 'B2', '0.00', 'MOIS', null], ['B3', 'B3', '0.00', 'MOIS', null],
        ['B4', 'B4', '1.20', 'MOIS', null], ['B8', 'B8', '0.00', 'MOIS', null], ['D1', 'D1', '12.00', 'MOIS', null], ['C1', 'C1', '12.00', 'MOIS', null], ['F1', 'F1', '12.00', 'MOIS', null],
      ]);
      assert.deepEqual(lignes.find((l) => l.contratRecurrentId === n.B2.id).detailBase.remplacement, remplacement('A2', '2024-01', 12, 36, -24));
      const mes = await b.sansEcriture(() => b.appeler('get', '/commissions/mes-commissions?mois=2024-02', undefined, K1.auth), 200, 'Mes commissions');
      assert.deepEqual([mes.commercial.contrats, mes.commercial.montantDu], [fige.contrats, 55.2]);

      // Contrat compté : la désignation ne se change plus (retrait, autre contrat, contrat qui n'en désignait aucun).
      await b.refuse(() => designer(n.B1, null), 409, REFUS.fige, 'retrait après l’arrêté');
      await b.refuse(() => designer(n.B5, null), 409, REFUS.fige, 'retrait du contrat tardif après l’arrêté');
      await b.refuse(() => designer(n.F1, n.A10), 409, REFUS.fige, 'désignation après l’arrêté');
      const f = await fiche('B1');
      assert.deepEqual([f.remplacement, f.remplacementsPossibles, f.commissionCompteeMois], [{ id: n.A1.id, libelle: n.A1.libelle, mois: '2024-01' }, [], '2024-02']);
      s.fevrierFige = await lireMois('2024-02');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 8. Chaîne (03-2024) : A4 → B4 → C4 et A8 → B8 → C8 ; la commission déjà comptée est celle de toute la chaîne.
    // ------------------------------------------------------------------------------------------------------------------------
    // B4 et B8 annulés ; C4 (client A, 05-03, 100,00 → 12,00) désigne B4 (figé 1,20, après A4 6,00) : déjà compté 7,20, versé 4,80 ;
    // C8 (06-03, 12,00) désigne B8 (figé 0,00, après A8 6,00) : déjà compté 6,00, versé 6,00. Total de K1 en 03-2024 : 10,80.
    // Lectures écartées (chaque lecture se trompe sur au moins un des deux) : premier maillon seul (C4 10,80, C8 12,00) ; contrat
    // d'origine seul (C4 6,00) ; commission calculée du contrat remplacé au lieu de ses lignes figées (C8 12,00 − 4,80 = 7,20).
    // Alerte avant la désignation : B8 (09-02), le plus récemment signé des contrats annulés non remplacés du client A (B8, B4, A10) ;
    // un contrat qui en désigne un autre reste désignable tant qu'aucun ne le remplace. Le relevé figé de 02-2024 ne change pas.
    // B4 et B8, comptés à l'arrêté de 02-2024, gardent leur désignation à l'annulation (aucune entrée REMPLACEMENT) : leur ligne figée
    // ne porte que la différence, et la chaîne se lit par elle. Écarte : désignation retirée d'office d'un contrat compté (C4
    // recevrait 10,80 et C8 12,00).
    test('chaîne de remplacements : le contrat recréé deux fois ne reçoit que la différence avec toute la chaîne déjà comptée (4,80 € et 6,00 €, total 10,80 €) ; un contrat compté puis annulé garde sa désignation ; alerte et contrats désignables de la chaîne ; relevé figé de 02-2024 inchangé', async () => {
      const { K1 } = autres;
      await annuler('B4');
      await annuler('B8');
      assert.deepEqual([await remplaceEnBase(n.B4.id), await remplaceEnBase(n.B8.id)], [n.A4.id, n.A8.id], 'contrats comptés puis annulés : désignation gardée');
      for (const cle of ['B4', 'B8']) assert.deepEqual((await journalDuContrat(n[cle].id)).map((e) => e.action), ['CREATION', 'REMPLACEMENT', 'ANNULATION'], `${cle} : aucune entrée REMPLACEMENT à l’annulation`);
      const debut = '01-04-2024';
      await abonnement('C4', { signature: '05-03-2024', debut });
      await abonnement('C8', { signature: '06-03-2024', debut });
      assert.deepEqual((await fiche('C4')).remplacementsPossibles, [
        designable('B8', b.client, '2024-02-09', '2024-02'), designable('B4', b.client, '2024-02-08', '2024-02'), designable('A10', b.client, '2024-01-09', '2024-01'),
      ]);
      const avant = await releveDe(K1, '2024-03');
      assert.deepEqual([parNom(avant), alertes(avant)], [{ C4: 12, C8: 12 }, { C4: alerte('B8', '2024-02'), C8: alerte('B8', '2024-02') }]);

      await b.ok(designer(n.C4, n.B4));
      await b.ok(designer(n.C8, n.B8));
      const mars = await releveDe(K1, '2024-03');
      assert.deepEqual(parNom(mars), { C4: 4.8, C8: 6 });
      assert.deepEqual([ligneDe(mars, 'C4').detail.remplacement, ligneDe(mars, 'C8').detail.remplacement], [remplacement('B4', '2024-02', 12, 7.2, 4.8), remplacement('B8', '2024-02', 12, 6, 6)]);
      assert.deepEqual(alertes(mars), { C4: null, C8: null });
      assert.deepEqual([mars.totalContrats, mars.montantDu], [10.8, 10.8]);
      assert.deepEqual(await lireMois('2024-02'), s.fevrierFige, 'relevé figé de 02-2024 inchangé');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 9. Annulation d'un contrat qui désigne sans avoir été compté : désignation retirée d'office ; le contrat remplacé redevient
    //    désignable.
    // ------------------------------------------------------------------------------------------------------------------------
    // H1 (client C, 07-03-2024) désigne A10 ; H2 (client A, 08-03-2024, 100,00 → 12,00) perd alors son alerte (A10 est remplacé).
    // H1 est annulé par le registre : dans la même opération, sa désignation est retirée (entrée REMPLACEMENT sous le motif de
    // l'annulation) puis il passe à ANNULE (entrée ANNULATION) ; un contrat annulé ne désigne ni ne retire plus rien (409). A10
    // redevient désignable, l'alerte de H2 revient, et H2 le désigne : 12,00 − 12,00 = 0,00. Écarte : A10 gardé par un contrat annulé
    // jamais compté (personne ne pourrait plus le désigner, et sa commission serait versée deux fois) ; retrait sans trace au journal ;
    // erreur 500 au retrait.
    test('annulation d’un contrat qui désigne sans avoir été compté : la désignation est retirée d’office (entrée REMPLACEMENT sous le motif de l’annulation, puis ANNULATION) ; le contrat annulé ne désigne ni ne retire plus rien (409) ; le contrat remplacé redevient désignable, l’alerte revient, un nouveau contrat le désigne', async () => {
      const { K1 } = autres;
      const { A10 } = n;
      const debut = '01-04-2024';
      const h1 = await abonnement('H1', { client: autres.clientC, signature: '07-03-2024', debut });
      await abonnement('H2', { signature: '08-03-2024', debut });
      assert.deepEqual(alertes(await releveDe(K1, '2024-03')), { C4: null, C8: null, H1: null, H2: alerte('A10', '2024-01') });
      await b.ok(designer(h1, A10, SA(), motif('désignation de H1')));
      assert.deepEqual([alertes(await releveDe(K1, '2024-03')).H2, (await fiche('H2')).remplacementsPossibles], [null, []], 'A10, remplacé par H1, sans alerte et non désignable');

      const texte = motif('annulation de H1');
      const { tables } = await ecrit(() => b.appeler('patch', `/contrats-recurrents/${h1.id}/statut`, { statut: 'ANNULE', motif: texte }, b.par('AD')), 200, 'annulation de H1');
      assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier']);
      const { rows: [enBase] } = await b.sql.query('SELECT "statut", "remplaceContratId" FROM "ContratRecurrent" WHERE "id" = $1', [h1.id]);
      assert.deepEqual(enBase, { statut: 'ANNULE', remplaceContratId: null });
      // Les deux entrées naissent dans la même transaction (même horodatage) : lues par action.
      const journal = await journalDuContrat(h1.id);
      assert.deepEqual(journal.map((e) => e.action).sort(), ['ANNULATION', 'CREATION', 'REMPLACEMENT', 'REMPLACEMENT']);
      assert.deepEqual(journal.filter((e) => e.action === 'REMPLACEMENT' && e.motif === texte), [entreeRemplacement(h1.id, 'AD', A10, null, texte)], 'retrait d’office sous le motif de l’annulation');
      assert.deepEqual(journal.filter((e) => e.action === 'ANNULATION').map((e) => [e.motif, e.auteurId, e.apres.statut]), [[texte, b.comptes.AD.id, 'ANNULE']]);
      await b.refuse(() => designer(h1, null), 409, REFUS.statut, 'retrait sur un contrat annulé');
      await b.refuse(() => designer(h1, A10), 409, REFUS.statut, 'désignation par un contrat annulé');
      assert.equal((await fiche('H1')).remplacement, null);

      assert.deepEqual([alertes(await releveDe(K1, '2024-03')).H2, (await fiche('H2')).remplacementsPossibles.map((c) => nom(c.id))], [alerte('A10', '2024-01'), ['A10']], 'A10 de nouveau désignable, alerte revenue');
      await b.ok(designer(n.H2, A10));
      const mars = await releveDe(K1, '2024-03');
      assert.deepEqual([ligneDe(mars, 'H2').commission, ligneDe(mars, 'H2').detail.remplacement, alertes(mars).H2], [0, remplacement('A10', '2024-01', 12, 12, 0), null]);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 10. Contrat terminé qui désigne : il garde sa désignation et reste compté avec la différence.
    // ------------------------------------------------------------------------------------------------------------------------
    // C4 (désigne B4, pas encore compté) : sa ligne est retirée au terme de son engagement (31-03-2025), puis il est clôturé (TERMINE).
    // Écarte : désignation retirée par la clôture (C4 compté entier, 12,00) ; retrait admis sur un contrat terminé ; contrat terminé
    // sorti du relevé.
    test('contrat terminé qui désigne : désignation gardée (aucune entrée REMPLACEMENT), retrait refusé (409), toujours compté avec la différence (4,80 €)', async () => {
      const { K1 } = autres;
      const { C4, B4 } = n;
      await b.ok(b.cloturerLigne(C4.id, C4.lignes[0].id, '31-03-2025'));
      await b.ok(b.appeler('patch', `/contrats-recurrents/${C4.id}/statut`, { statut: 'TERMINE', motif: motif('clôture de C4') }, SA()));
      assert.equal(await remplaceEnBase(C4.id), B4.id);
      const actions = (await journalDuContrat(C4.id)).map((e) => e.action);
      assert.deepEqual([actions.filter((a) => a === 'REMPLACEMENT').length, actions.at(-1)], [1, 'CLOTURE'], 'aucune entrée REMPLACEMENT à la clôture');
      await b.refuse(() => designer(C4, null), 409, REFUS.statut, 'retrait sur un contrat terminé');
      const f = await fiche('C4');
      assert.deepEqual([f.statut, f.remplacement, f.remplacementsPossibles], ['TERMINE', { id: B4.id, libelle: B4.libelle, mois: '2024-02' }, []]);
      const mars = await releveDe(K1, '2024-03');
      assert.deepEqual([ligneDe(mars, 'C4').commission, ligneDe(mars, 'C4').detail.remplacement], [4.8, remplacement('B4', '2024-02', 12, 7.2, 4.8)]);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 11. Annulation d'un devis dont l'abonnement désigne un contrat : désignation retirée sous le motif de l'annulation du devis.
    // ------------------------------------------------------------------------------------------------------------------------
    // H2 annulé par le registre libère A10 ; un devis de K1 signé et converti en abonnement (K-5, commercial du devis repris) désigne
    // A10 ; le devis est annulé par l'administrateur : l'abonnement est annulé et sa désignation retirée (entrée REMPLACEMENT sous le
    // motif « Annulation du devis N (version 1) : … ») ; A10 redevient désignable. Écarte : désignation gardée par l'abonnement annulé
    // avec son devis ; motif du registre au lieu de celui du devis.
    test('annulation d’un devis dont l’abonnement désigne un contrat : l’abonnement annulé perd sa désignation, entrée REMPLACEMENT sous le motif de l’annulation du devis ; le contrat remplacé redevient désignable', async () => {
      const { K1 } = autres;
      const { A10 } = n;
      await annuler('H2');
      assert.equal(await remplaceEnBase(n.H2.id), null, 'H2 annulé sans avoir été compté : A10 libéré');
      const an = Number(jourSociete().slice(0, 4)) + 1;
      const devis = await b.ok(b.appeler('post', '/devis', {
        clientId: b.client.id, objet: `TEST Devis I-4b-2b ${b.suffixe()}`, commercialId: K1.id,
        lignes: [{ designation: 'TEST Pose du transmetteur', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 45, tauxTva: 20 }],
        abonnement: { periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 0, tauxAugmentation: '0', dateDebutPrevue: `01-01-${an}`,
          lignes: [{ designation: 'TEST Abonnement I-4b-2b', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: '100', tauxTva: '20' }] },
      }), 201);
      await b.ok(b.appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST Signataire I-4b-2b', confirme: true }), 201);
      const contrat = await b.ok(b.appeler('post', `/devis/${devis.id}/convertir`, { cible: 'ABONNEMENT', regimeConsommateur: false }), 201);
      assert.equal(contrat.commercialId, K1.id, 'commercial du devis repris');
      await b.ok(designer(contrat, A10, SA(), motif('désignation par l’abonnement du devis')));

      const { res, tables } = await ecrit(() => b.appeler('post', `/devis/${devis.id}/annulation`, { motif: 'TEST le client renonce' }, b.par('AD')), 200, 'annulation du devis');
      assert.deepEqual([tables, res.body.abonnementAnnule], [['ContratRecurrent', 'Devis', 'JournalSaisieChantier'], contrat.id]);
      const { rows: [enBase] } = await b.sql.query('SELECT "statut", "remplaceContratId" FROM "ContratRecurrent" WHERE "id" = $1', [contrat.id]);
      assert.deepEqual(enBase, { statut: 'ANNULE', remplaceContratId: null });
      const texte = `Annulation du devis ${devis.numero} (version 1) : TEST le client renonce`;
      const journal = await journalDuContrat(contrat.id);
      assert.deepEqual(journal.filter((e) => e.action === 'REMPLACEMENT' && e.motif === texte), [entreeRemplacement(contrat.id, 'AD', A10, null, texte)], 'retrait sous le motif du devis');
      assert.deepEqual(journal.filter((e) => e.action === 'ANNULATION').map((e) => e.motif), [texte]);
      assert.deepEqual((await fiche('C8')).remplacementsPossibles.map((c) => nom(c.id)), ['A10'], 'A10 de nouveau désignable');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 12. Chaîne de trois maillons, et contrat désigné qui a d'abord figuré sans montant (audit des montants de #1138).
    // ------------------------------------------------------------------------------------------------------------------------
    // E (client D, signé le 10-03-2024, sans engagement) figure sans montant au relevé arrêté de 03-2024 ; son engagement saisi
    // ensuite (12 mois, 100,00 → 12,00), il est compté au premier mois ouvert (04-2024, contrat tardif) et figé à l'arrêté de 04-2024 :
    // il a alors deux lignes figées, l'une sans montant, l'autre comptée. C8 (compté 6,00 à l'arrêté de 03-2024, après B8 0,00 et A8
    // 6,00) est annulé ; D8 (05-04-2024, 150,00 → 18,00) le désigne : déjà compté 12,00 (C8 + B8 + A8), versé 6,00. E est annulé ;
    // E2 (06-05-2024, 200,00 → 24,00) le désigne : 24,00 − 12,00 = 12,00. E2, figé à l'arrêté de 05-2024, est annulé ; E3, signé le
    // 20-05-2024 et créé après cet arrêté (contrat tardif de 06-2024, 300,00 → 36,00), le désigne : déjà compté 24,00 (E2 12,00 +
    // E 12,00), versé 12,00.
    // Écarte : chaîne lue sur deux maillons seulement (D8 12,00) ; ligne sans montant du contrat désigné prise pour sa ligne comptée
    // (E2 : lecture en échec, ou 24,00) ; ligne sans montant d'un maillon prise pour sa ligne comptée (E3 24,00) ; chaîne non suivie
    // pour un contrat tardif (E3 24,00).
    test('chaîne de trois maillons : la commission déjà comptée est celle de tous les maillons (6,00 €) ; un contrat désigné qui a d’abord figuré sans montant est déduit de sa seule ligne comptée, comme premier maillon (12,00 €) ou plus loin dans la chaîne, pour un contrat tardif (12,00 €)', async () => {
      const { K1 } = autres;
      const client = autres.clientD;
      await abonnement('E', { client, signature: '10-03-2024', debut: '01-04-2024', engagement: null });
      await b.ok(b.appeler('post', '/commissions/arretes', { mois: '2024-03' }, SA()), 201);
      const lignesMars = await lignesFigees('2024-03', K1);
      assert.deepEqual(lignesMars.filter((l) => l.contratRecurrentId === n.E.id).map((l) => [l.contratCompteId, l.commission]), [[null, null]], 'E figé sans montant en 03-2024');
      assert.deepEqual(lignesMars.filter((l) => l.contratRecurrentId === n.C8.id).map((l) => [l.contratCompteId, l.commission]), [[n.C8.id, '6.00']], 'C8 figé à 6,00 en 03-2024');

      await b.ok(b.modifierContrat(n.E.id, { dureeEngagementMois: 12, reconductionTacite: false }));
      await annuler('C8');
      await abonnement('D8', { client, signature: '05-04-2024', debut: '01-05-2024', prix: '150' });
      await b.ok(designer(n.D8, n.C8));
      const avril = await releveDe(K1, '2024-04');
      assert.deepEqual(parNom(avril), { D8: 6, E: 12 });
      assert.deepEqual([ligneDe(avril, 'D8').detail.remplacement, ligneDe(avril, 'E').moisOrigine], [remplacement('C8', '2024-03', 18, 12, 6), '2024-03']);
      assert.deepEqual([avril.totalContrats, avril.montantDu], [18, 18]);
      await b.ok(b.appeler('post', '/commissions/arretes', { mois: '2024-04' }, SA()), 201);

      await annuler('E');
      await abonnement('E2', { client, signature: '06-05-2024', debut: '01-06-2024', prix: '200' });
      await b.ok(designer(n.E2, n.E));
      const mai = await releveDe(K1, '2024-05');
      assert.deepEqual([parNom(mai), ligneDe(mai, 'E2').detail.remplacement], [{ E2: 12 }, remplacement('E', '2024-04', 24, 12, 12)]);
      await b.ok(b.appeler('post', '/commissions/arretes', { mois: '2024-05' }, SA()), 201);

      await annuler('E2');
      await abonnement('E3', { client, signature: '20-05-2024', debut: '01-07-2024', prix: '300' });
      await b.ok(designer(n.E3, n.E2));
      const juin = await releveDe(K1, '2024-06');
      assert.deepEqual([parNom(juin), ligneDe(juin, 'E3').moisOrigine, ligneDe(juin, 'E3').detail.remplacement], [{ E3: 12 }, '2024-05', remplacement('E2', '2024-05', 36, 24, 12)]);
      assert.deepEqual([juin.totalContrats, juin.montantDu], [12, 12]);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 13. Verrou partagé des arrêtés (audit des droits de #1138, T1) : une connexion distincte tient le verrou exclusif d'un arrêté
    // en cours (pg_advisory_xact_lock(hashtext('commissions-arretes')), celui d'arreteRoutes.ts). La route de la désignation (même
    // un retrait refusé, le verrou étant pris avant tout contrôle), l'annulation d'un contrat par le registre et celle d'un devis
    // l'attendent (toujours en cours après 800 ms), puis aboutissent. Écarte : une désignation posée pendant qu'un arrêté compte le
    // contrat en entier (commission versée deux fois) ; une annulation qui retire la désignation d'un contrat que l'arrêté en cours
    // fige avec la seule différence.
    const attendUnArrete = async (appel, quoi) => {
      const verrou = await b.pool.connect();
      try {
        await verrou.query('BEGIN');
        await verrou.query(`SELECT pg_advisory_xact_lock(hashtext('commissions-arretes'))`);
        let fini = false;
        const enCours = appel().then((res) => { fini = true; return res; });
        await new Promise((r) => setTimeout(r, 800));
        const pendant = fini;
        await verrou.query('ROLLBACK');
        const res = await enCours;
        assert.equal(pendant, false, `${quoi} attend le verrou des arrêtés`);
        return res;
      } finally {
        await verrou.query('ROLLBACK').catch(() => {});
        verrou.release();
      }
    };
    test('verrou partagé des arrêtés : la désignation (même un retrait refusé), l’annulation d’un contrat et celle d’un devis attendent un arrêté en cours, puis aboutissent', async () => {
      const { K1 } = autres;
      const contrat = await abonnement('V1', { signature: null, debut: '01-03-2024' });
      const retrait = await attendUnArrete(() => designer(contrat, null, SA(), motif('retrait pendant un arrêté')), 'le retrait de la désignation');
      assert.deepEqual([retrait.status, retrait.body.error], [409, REFUS.aucun]);
      const annulation = await attendUnArrete(() => b.changerStatut(contrat.id, 'ANNULE'), 'l’annulation du contrat');
      assert.equal(annulation.status, 200, JSON.stringify(annulation.body));
      const devis = await b.ok(b.appeler('post', '/devis', {
        clientId: b.client.id, objet: `TEST Devis verrou I-4b-2b ${b.suffixe()}`, commercialId: K1.id,
        lignes: [{ designation: 'TEST Pose du transmetteur', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 45, tauxTva: 20 }],
      }), 201);
      await b.ok(b.appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST Signataire I-4b-2b', confirme: true }), 201);
      const annulationDevis = await attendUnArrete(() => b.appeler('post', `/devis/${devis.id}/annulation`, { motif: 'TEST pendant un arrêté' }, b.par('AD')), 'l’annulation du devis');
      assert.equal(annulationDevis.status, 200, JSON.stringify(annulationDevis.body));
    });
  });
}
