// Lot (k), sous-lot K-1b-3 : écrans de la facture d'une échéance d'un contrat récurrent — les deux changements côté serveur
// (cadrage K-1b-3 v2 du 12-12-2026, § 3.5, § 3.8 et § 8.2 ; annexe, P1 a et P2 a, choix par défaut, à confirmer) :
//  1. la traçabilité d'une facture (`GET /api/factures/:id/tracabilite`) rend son contrat récurrent (`contratRecurrent`,
//     `{ id, libelle }`) et la période de l'échéancier de sa facture (`echeancesFacturees`, dates seules, sans montant), au
//     seul compte qui gère aussi les contrats récurrents (choix C12, le plus restrictif, règle 5) ; exposition minimale (N5 du
//     contrôle de cohérence de mode 1 : ni `debut` ni `fin`, qu'aucun écran n'affiche ; une seule entrée, la première, même
//     pour une facture de plusieurs lignes) ; périmètre (`pieceVisible`, 404), garde (403), session seule (401) inchangés ;
//  2. le message de refus de l'échéance de paiement avant la date de la facture devient, sur les seules routes d'échéance
//     (création et mentions du brouillon), « L’échéance de paiement ne peut pas précéder la date de la facture. » (N3 de #822,
//     texte proposé mot pour mot) ; `POST /api/factures` garde « L’échéance ne peut pas précéder la date d’émission. ».
// S'y ajoute T1 du contrôle de cohérence de mode 1 (§ 4) : l'avoir d'une facture d'échéance (total comme partiel) porte le
// contrat récurrent, sans échéance facturée (`echeancesFacturees` vide), puisqu'il ne recopie ni la période ni `echeanceDebut`
// (`factures/routes.ts:509` et `641`).
//
// Aujourd'hui, `gereLesFactures` et `gereLesContratsRecurrents` couvrent les mêmes comptes (administration et assistante
// technique, `server/src/droits/roles.ts:80` et `:104`) : la condition C12 ne peut pas être mise en défaut par une requête
// HTTP tant que les deux listes coïncident. Ce fichier prouve ce qui est observable : les quatre comptes de l'administration et
// les deux assistantes techniques reçoivent les champs, les sept autres types un 403 sans rien lire. La condition elle-même
// est éprouvée par un test qui remplace `gereLesContratsRecurrents` le temps du test (risque R10 du cadrage ; audit des droits
// de K-1b-3, mutants « condition retirée » et « clé hors de la condition »).
//
// Chaque lecture est prouvée sans écriture (empreinte de toute la base), chaque refus avec son statut et son message exacts.
// Fichier propre au lot, avec sa base jetable (banc de K-1b-1, tests/aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, il
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test, { describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc, fr, randomUUID } from './aides/facture-echeance.mjs';

const TITRE = 'Lot K-1b-3 : traçabilité d’une facture d’échéance vers son contrat récurrent et message de l’échéance de paiement (cadrage v2, § 3.5, § 3.8 et § 8.2)';

const ABO = (periodicite, tauxRemise = null) => ({ type: 'ABONNEMENT', periodiciteFacturationMois: periodicite, terme: 'A_ECHOIR', tauxRemise });
const ligne = (designation, prix, extra = {}) => ({ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: prix, periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025', ...extra });
// Date seule rendue par l'API (Date sérialisée) : minuit UTC du jour.
const instant = (jourIso) => `${jourIso}T00:00:00.000Z`;
// Période de l'échéancier telle que la traçabilité étendue la rend : une seule entrée, ses deux dates, rien d'autre.
const periodeEcheancier = (debut, fin) => [{ periodeDebut: instant(debut), periodeFin: instant(fin) }];
// Message de N3 de #822 (P2 a) et message gardé par la création générique.
const ECHEANCE_DE_PAIEMENT = 'L’échéance de paiement ne peut pas précéder la date de la facture.';
const ECHEANCE_GENERIQUE = 'L’échéance ne peut pas précéder la date d’émission.';
// Module des capacités, tel que le serveur compilé le charge (CommonJS, même instance que dist/index.js) : remplacé le temps d'un
// test pour simuler un compte qui gère les factures sans gérer les contrats récurrents (aucun aujourd'hui).
const roles = createRequire(import.meta.url)('../dist/src/droits/roles.js');

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('tracabilite');
    const trace = (factureId, auth = b.par('SA')) => b.appeler('get', `/factures/${factureId}/tracabilite`, undefined, auth);
    // Lecture admise : 200, rien d'écrit.
    const lue = (factureId, code = 'SA') => b.sansEcriture(() => trace(factureId, b.par(code)), 200, `traçabilité lue par ${code}`);
    // Un brouillon d'échéance d'un abonnement mensuel (100 € par mois), avril 2025, créé par le compte donné.
    const brouillonAvril = async (code = 'SA', lignes = [ligne(`TEST Abo ${b.suffixe()}`, '100')]) => {
      const contrat = await b.creerContrat({ ...ABO(1), lignes, auth: b.par(code) });
      const facture = await b.facturer(contrat.id, '2025-04-01', { auth: b.par(code) });
      return { contrat, facture };
    };
    const avoirDe = async (factureId) => (await b.sql.query('SELECT "id" FROM "Facture" WHERE "factureOrigineId" = $1 ORDER BY "createdAt", "id"', [factureId])).rows.map((r) => r.id);

    // -----------------------------------------------------------------------------------------------------------------
    // Traçabilité étendue (§ 3.5 ; § 8.2, « Traçabilité »)
    // -----------------------------------------------------------------------------------------------------------------

    // § 8.2, premier point : facture d'échéance lue par l'administration. Clés exactes : `contratRecurrent` vaut `{ id, libelle }`
    // (lectures écartées : le contrat entier, avec son client, ses lignes, ses prix ou sa remise ; un identifiant seul, que la
    // facture porte déjà dans `contratRecurrentId`) ; `echeancesFacturees` porte la période de l'échéancier, sans montant ni
    // `debut`/`fin` de ligne (N5 du contrôle : exposition minimale ; lectures écartées : la sélection entière de l'échéance
    // facturée, avec `montantHt`, `montantBaseHt`, `remiseHt`, `prixUnitaireHt` ou `prixAnnuelHt`). Mêmes corps pour les quatre
    // comptes de l'administration (super administrateur, administrateur, administrateur aussi commercial, directeur) ; le reste
    // de la réponse inchangé (client, chantier, devis, interventions liées). Lecture sans écriture.
    test('facture d’échéance lue par l’administration : `contratRecurrent` vaut { id, libelle } et `echeancesFacturees` la seule période de l’échéancier (dates, sans montant) ; même corps pour ses quatre comptes ; reste de la réponse inchangé ; rien d’écrit', async () => {
      const { contrat, facture } = await brouillonAvril();
      const corps = await lue(facture.id);
      assert.deepEqual(Object.keys(corps).sort(), ['devis', 'devisAmbigu', 'facture', 'interventionsLiees'], 'clés de la réponse');
      assert.deepEqual(corps.facture.contratRecurrent, { id: contrat.id, libelle: contrat.libelle }, 'contrat récurrent : identifiant et libellé seuls');
      assert.deepEqual(corps.facture.echeancesFacturees, periodeEcheancier('2025-04-01', '2025-04-30'), 'période de l’échéancier, dates seules');
      // Reste de la réponse : celui d'avant le lot (origine, client, aucune affaire, aucun devis, aucune intervention liée).
      assert.equal(corps.facture.id, facture.id);
      assert.equal(corps.facture.origine, 'CONTRAT_RECURRENT');
      assert.equal(corps.facture.contratRecurrentId, contrat.id);
      assert.deepEqual(corps.facture.client, { id: b.client.id, raisonSociale: b.client.raisonSociale });
      assert.deepEqual([corps.facture.chantier, corps.facture.intervention, corps.facture.contratMaintenance, corps.devis, corps.devisAmbigu, corps.interventionsLiees], [null, null, null, null, false, []]);
      // Période couverte du brouillon (modifiable) et période de l'échéancier : deux notions, deux champs (N5, N4 de #822).
      assert.deepEqual([corps.facture.periodeDebut, corps.facture.periodeFin], [instant('2025-04-01'), instant('2025-04-30')]);
      // Aucun montant ni aucune autre donnée du contrat dans les deux champs nouveaux (texte de la réponse).
      const nouveaux = JSON.stringify([corps.facture.contratRecurrent, corps.facture.echeancesFacturees]);
      for (const interdit of ['montant', 'remise', 'prix', 'quantite', 'client', 'lignes', 'tauxRemise', '"debut"', '"fin"']) assert.ok(!nouveaux.includes(interdit), `« ${interdit} » exposé : ${nouveaux}`);
      for (const code of ADMINISTRATION) assert.deepEqual(await lue(facture.id, code), corps, `${code} : même corps`);
    });

    // § 8.2 : période de l'échéancier, une seule entrée même pour une facture de deux lignes (deux échéances facturées, N5 :
    // « Il y a une ligne par ligne de facture : prendre la première ») ; trimestre remisé (3 %) du 01-07-2025 au 30-09-2025.
    // Écarte une liste d'une entrée par ligne de facture (deux fois la même période) et une période tirée de la facture
    // (modifiable) au lieu de l'échéancier : la période couverte du brouillon est déplacée avant la lecture. Depuis QN-1 A
    // (réponse de Nelson du 13-12-2026 ; lot CR-S1), la période couverte contient les jours facturés de chaque ligne : les deux
    // lignes commencent le 02-07-2025 et sont closes le 29-09-2025, pour que la période raccourcie du 02-07 au 29-09 reste admise
    // (elle était refusée avec deux lignes couvrant tout le trimestre) ; une troisième ligne, qui commence le 01-10-2025, garde le
    // trimestre de l'échéancier entier (sans elle, il serait tronqué au 29-09, dernier jour facturé).
    test('facture d’échéance de deux lignes : une seule période de l’échéancier, celle de l’échéance, même après le déplacement de la période couverte du brouillon', async () => {
      const contrat = await b.creerContrat({ ...ABO(3, '3'), lignes: [
        ligne(`TEST Abo A ${b.suffixe()}`, '100', { dateDebut: '02-07-2025' }), ligne(`TEST Abo B ${b.suffixe()}`, '25,55', { dateDebut: '02-07-2025' }),
        ligne(`TEST Abo C ${b.suffixe()}`, '10', { dateDebut: '01-10-2025' }),
      ] });
      for (const l of contrat.lignes.slice(0, 2)) await b.ok(b.cloturerLigne(contrat.id, l.id, '29-09-2025'));
      const facture = await b.facturer(contrat.id, '2025-07-01');
      assert.equal((await b.echeancesDeFacture(facture.id)).length, 2, 'deux échéances facturées, une par ligne');
      await b.ok(b.modifierBrouillon(facture.id, { periodeDebut: '02-07-2025', periodeFin: '29-09-2025', datePrestation: '29-09-2025' }));
      const corps = await lue(facture.id);
      assert.deepEqual(corps.facture.echeancesFacturees, periodeEcheancier('2025-07-01', '2025-09-30'), 'période de l’échéancier, et non la période couverte');
      assert.deepEqual([corps.facture.periodeDebut, corps.facture.periodeFin], [instant('2025-07-02'), instant('2025-09-29')], 'période couverte du brouillon, modifiée');
      assert.deepEqual(corps.facture.contratRecurrent, { id: contrat.id, libelle: contrat.libelle });
    });

    // § 8.2, deuxième point : une facture d'une autre origine (hors affaire) : `contratRecurrent` nul et `echeancesFacturees`
    // vide. Écarte un champ absent (l'écran lirait `undefined`) et une relation remplie par erreur.
    test('facture d’une autre origine : `contratRecurrent` vaut null et `echeancesFacturees` [] ; rien d’écrit', async () => {
      const facture = await b.factureHorsAffaire();
      const corps = await lue(facture.id);
      assert.ok(Object.hasOwn(corps.facture, 'contratRecurrent'), 'clé contratRecurrent présente');
      assert.equal(corps.facture.contratRecurrent, null);
      assert.deepEqual(corps.facture.echeancesFacturees, []);
      assert.equal(corps.facture.origine, 'HORS_AFFAIRE');
    });

    // § 8.2, troisième point, et T1 du contrôle de mode 1 : l'avoir total d'une facture d'échéance porte le contrat (l'avoir
    // recopie `contratRecurrentId`), sans échéance facturée ; un avoir partiel de même. Écarte un avoir sans contrat, et un
    // avoir qui se présenterait comme l'échéance facturée (`echeanceDebut` ou `echeancesFacturees` non vides).
    // Depuis FE-2c-1 (cadrage FE-2c v2, § 2.1 et § 2.6, AVO-2, Q12 A, point tranché ; § 8.4) : l'avoir recopie la période et la
    // date de la prestation de sa facture d'origine, telles quelles ; l'attendu « ni période » de K-1b-3 est remplacé par la
    // copie, sans échéance (`echeanceDebut` reste nul). Écarte un avoir sans période, et une période recalculée à la date de
    // l'avoir.
    test('avoir total et avoir partiel d’une facture d’échéance : `contratRecurrent` vaut { id, libelle } et `echeancesFacturees` [] (T1), période et date de la prestation recopiées de l’origine sans échéance (AVO-2, FE-2c-1) ; rien d’écrit', async () => {
      const { contrat, facture } = await brouillonAvril();
      await b.emise(facture.id);
      await b.ok(b.avoirTotal(facture.id));
      const [avoirTotal] = await avoirDe(facture.id);
      assert.ok(avoirTotal, 'avoir total créé');
      const corpsTotal = await lue(avoirTotal);
      assert.deepEqual([corpsTotal.facture.type, corpsTotal.facture.origine, corpsTotal.facture.contratRecurrentId], ['AVOIR', 'CONTRAT_RECURRENT', contrat.id]);
      assert.deepEqual(corpsTotal.facture.contratRecurrent, { id: contrat.id, libelle: contrat.libelle }, 'avoir total : contrat');
      assert.deepEqual(corpsTotal.facture.echeancesFacturees, [], 'avoir total : aucune échéance facturée');
      assert.deepEqual([corpsTotal.facture.periodeDebut, corpsTotal.facture.periodeFin, corpsTotal.facture.datePrestation, corpsTotal.facture.echeanceDebut],
        [instant('2025-04-01'), instant('2025-04-30'), instant('2025-04-30'), null], 'avoir total : période et date de la prestation de la facture d’origine (AVO-2), sans échéance');

      const mai = await b.facturer(contrat.id, '2025-05-01');
      await b.emise(mai.id);
      const partiel = await b.ok(b.avoirPartiel(mai.id, [{ ordre: 0, designation: 'TEST Geste commercial K-1b-3', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }]), 201);
      const corpsPartiel = await lue(partiel.id);
      assert.deepEqual(corpsPartiel.facture.contratRecurrent, { id: contrat.id, libelle: contrat.libelle }, 'avoir partiel : contrat');
      assert.deepEqual(corpsPartiel.facture.echeancesFacturees, [], 'avoir partiel : aucune échéance facturée');
      assert.deepEqual([corpsPartiel.facture.periodeDebut, corpsPartiel.facture.periodeFin, corpsPartiel.facture.datePrestation, corpsPartiel.facture.echeanceDebut],
        [instant('2025-05-01'), instant('2025-05-31'), instant('2025-05-31'), null], 'avoir partiel : période et date de la prestation de la facture d’origine (AVO-2), sans échéance');
      // La facture de mai, émise avec un avoir partiel, garde sa période de l'échéancier (l'échéance reste facturée, N7 de #822).
      assert.deepEqual((await lue(mai.id)).facture.echeancesFacturees, periodeEcheancier('2025-05-01', '2025-05-31'));
    });

    // § 8.2, quatrième point (choix 1 de la v3, périmètre du poste) : le brouillon d'une assistante technique est lu par elle et
    // par l'autre assistante, avec les mêmes champs, et par l'administration (même corps) ; le brouillon de l'administration
    // répond 404 « Facture introuvable. » aux deux assistantes, comme avant, sans rien lire du contrat. L'avoir total de sa
    // facture lui rend aussi le contrat. Écarte un périmètre nominatif, et une extension qui ouvrirait le contrat d'une pièce
    // hors du périmètre.
    test('assistante technique : son brouillon et l’avoir de sa facture lus avec le contrat récurrent, par elle et l’autre assistante (même corps que l’administration) ; brouillon de l’administration : 404, comme avant ; rien d’écrit', async () => {
      const { contrat, facture } = await brouillonAvril('AT');
      const parElle = await lue(facture.id, 'AT');
      assert.deepEqual(parElle.facture.contratRecurrent, { id: contrat.id, libelle: contrat.libelle });
      assert.deepEqual(parElle.facture.echeancesFacturees, periodeEcheancier('2025-04-01', '2025-04-30'));
      for (const code of [...ASSISTANTES, ...ADMINISTRATION]) assert.deepEqual(await lue(facture.id, code), parElle, `${code} : même corps`);

      const { facture: deLAdministration } = await brouillonAvril('AD');
      for (const code of ASSISTANTES) {
        const res = await b.refuse(() => trace(deLAdministration.id, b.par(code)), 404, REFUS.factureIntrouvable, `${code} : brouillon de l’administration`);
        assert.deepEqual(res.body, { error: REFUS.factureIntrouvable }, `${code} : rien d’autre dans le refus`);
      }

      await b.emise(facture.id, b.par('AT2'));
      await b.ok(b.avoirTotal(facture.id, b.par('AT')));
      const [avoir] = await avoirDe(facture.id);
      const avoirLu = await lue(avoir, 'AT2');
      assert.deepEqual([avoirLu.facture.contratRecurrent, avoirLu.facture.echeancesFacturees], [{ id: contrat.id, libelle: contrat.libelle }, []], 'avoir de son poste');
    });

    // § 8.2, cinquième point : un compte sans droit (les sept autres types) reçoit le 403 de la garde, message exact, sur une
    // facture d'échéance comme sur une autre ; sans session, 401 ; par une clé d'intégration, même à tous les scopes, 401 (route
    // de session seule, aucune route `/api/v1`). Rien n'est écrit. Écarte une extension qui rendrait le contrat avant la garde.
    test('sept autres types : 403 de la garde ; sans session et par une clé d’intégration : 401 ; aucune route /api/v1 ; rien d’écrit', async () => {
      const { facture } = await brouillonAvril();
      const autre = await b.factureHorsAffaire();
      for (const code of AUTRES_TYPES) {
        for (const id of [facture.id, autre.id]) {
          const res = await b.refuse(() => trace(id, b.par(code)), 403, REFUS.garde, `${code} ${id}`);
          assert.deepEqual(res.body, { error: REFUS.garde }, `${code} : rien d’autre dans le refus`);
        }
      }
      await b.refuse(() => b.appeler('get', `/factures/${facture.id}/tracabilite`, undefined, null), 401, undefined, 'sans session');
      const scopes = (await b.ok(b.appeler('get', '/admin/api-scopes'))).scopes;
      const cle = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST K-1b-3 traçabilité ${b.suffixe()}`, scopes }), 201);
      await b.refuse(() => b.request(b.app).get(`/api/factures/${facture.id}/tracabilite`).set({ Authorization: `Bearer ${cle.apiKey}` }), 401, undefined, 'clé d’intégration à tous les scopes');
      const v1 = await b.request(b.app).get(`/api/v1/factures/${facture.id}/tracabilite`).set({ Authorization: `Bearer ${cle.apiKey}` });
      assert.ok([401, 404].includes(v1.status), `/api/v1 : ${v1.status}`);
      assert.equal(v1.body?.facture, undefined, '/api/v1 : aucune traçabilité rendue');
    });

    // Choix C12 (le plus restrictif) : un compte qui gère les factures sans gérer les contrats récurrents ne reçoit ni
    // `contratRecurrent` ni `echeancesFacturees`, ni, depuis le lot CR-S3 (C3, B3 du contrôle de son cadrage : « mêmes comptes »),
    // `joursFactures`. Aucun type de compte n'est dans ce cas aujourd'hui (les deux capacités couvrent les mêmes comptes) : le
    // test remplace `gereLesContratsRecurrents`, le temps du test, par une capacité qui refuse l'administrateur. La garde du
    // registre, qui lit la même capacité, le refuse alors (preuve que le remplacement porte) ; la traçabilité lui répond 200,
    // sans les trois clés, le reste du corps identique ; les autres comptes gardent les clés. Écarte une condition retirée (clés
    // rendues à tout compte qui passe la garde des factures) et une clé posée hors de la condition (`joursFactures` compris).
    test('compte qui gère les factures sans gérer les contrats récurrents (simulé) : traçabilité sans `contratRecurrent`, `echeancesFacturees` ni `joursFactures`, reste du corps identique ; les autres comptes gardent les clés ; rien d’écrit', async (t) => {
      const { contrat, facture } = await brouillonAvril();
      const avant = await lue(facture.id, 'AD');
      assert.deepEqual(avant.facture.contratRecurrent, { id: contrat.id, libelle: contrat.libelle }, 'avant le remplacement : clés rendues');
      assert.deepEqual(avant.facture.joursFactures, { debut: '2025-04-01', fin: '2025-04-30' }, 'avant le remplacement : jours facturés rendus');
      assert.equal(avant.facture.locationFinancee, null, 'avant le remplacement : location financée rendue, null pour une facture d’échéance (lot K-6d-1)');
      const capacite = roles.gereLesContratsRecurrents;
      t.mock.method(roles, 'gereLesContratsRecurrents', (role) => role !== 'ADMIN' && capacite(role));
      await b.refuse(() => b.appeler('get', `/contrats-recurrents/${contrat.id}`, undefined, b.par('AD')), 403, REFUS.garde, 'registre refusé à l’administrateur (simulé)');
      for (const code of ['AD', 'AD-COM']) {
        const sans = await lue(facture.id, code);
        assert.equal(Object.hasOwn(sans.facture, 'contratRecurrent'), false, `${code} : contratRecurrent absent`);
        assert.equal(Object.hasOwn(sans.facture, 'echeancesFacturees'), false, `${code} : echeancesFacturees absent`);
        assert.equal(Object.hasOwn(sans.facture, 'joursFactures'), false, `${code} : joursFactures absent`);
        // Lot K-6d-1 : la location financée liée (`locationFinancee`, null hors facture au financeur) suit la même condition.
        assert.equal(Object.hasOwn(sans.facture, 'locationFinancee'), false, `${code} : locationFinancee absent`);
        const { contratRecurrent: _c, echeancesFacturees: _e, joursFactures: _j, locationFinancee: _l, ...reste } = avant.facture;
        assert.deepEqual(sans, { ...avant, facture: reste }, `${code} : reste du corps identique`);
      }
      for (const code of ['SA', 'DIR']) {
        const avec = await lue(facture.id, code);
        assert.deepEqual([avec.facture.contratRecurrent, avec.facture.echeancesFacturees, avec.facture.joursFactures],
          [{ id: contrat.id, libelle: contrat.libelle }, periodeEcheancier('2025-04-01', '2025-04-30'), { debut: '2025-04-01', fin: '2025-04-30' }], `${code} : clés gardées`);
      }
    });

    // Périmètre inchangé : une facture inexistante répond 404, comme avant.
    test('facture inexistante : 404 « Facture introuvable. », comme avant ; rien d’écrit', async () => {
      await b.refuse(() => trace(randomUUID()), 404, REFUS.factureIntrouvable, 'facture inexistante');
    });

    // -----------------------------------------------------------------------------------------------------------------
    // Message N3 de #822 (§ 3.8 ; § 8.2, « Message N3 » ; P2 a)
    // -----------------------------------------------------------------------------------------------------------------

    // Création du brouillon d'une échéance et modification de ses mentions : 400 « L’échéance de paiement ne peut pas précéder la
    // date de la facture. », mots des écrans de K-1b-3 (« Date de la facture », « Échéance de paiement ») ; sans écriture. Écarte
    // l'ancien message, qui nommait des champs absents de ces écrans (« date d’émission »).
    test('échéance de paiement avant la date de la facture : 400 « L’échéance de paiement ne peut pas précéder la date de la facture. » à la création du brouillon d’une échéance et à la modification de ses mentions, sans écriture', async () => {
      const contrat = await b.creerContrat({ ...ABO(1), lignes: [ligne(`TEST Abo N3 ${b.suffixe()}`, '100')] });
      const veille = fr(new Date(Date.parse(`${b.jour}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10));
      await b.refuse(() => b.creer(contrat.id, '2025-04-01', { totalHtAttendu: 100, dateEmission: fr(b.jour), dateEcheance: veille }), 400, ECHEANCE_DE_PAIEMENT, 'création');
      assert.deepEqual(await b.facturesDuContrat(contrat.id), [], 'aucune facture créée');
      const facture = await b.facturer(contrat.id, '2025-04-01');
      await b.refuse(() => b.modifierBrouillon(facture.id, { dateEcheance: '15-04-2025' }), 400, ECHEANCE_DE_PAIEMENT, 'modification des mentions');
      assert.equal((await b.facture(facture.id)).dateEcheance, b.jour, 'échéance de paiement inchangée');
    });

    // Routes génériques (P2 a) : `POST /api/factures` garde son message, dont l'écran dit « Date d’émission » et « Date
    // d’échéance » (Factures.tsx). Écarte un changement de la constante partagée qui changerait aussi l'écran générique.
    test('création générique (`POST /api/factures`) : le message « L’échéance ne peut pas précéder la date d’émission. » est gardé, sans écriture', async () => {
      const veille = fr(new Date(Date.parse(`${b.jour}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10));
      await b.refuse(() => b.appeler('post', '/factures', {
        clientId: b.client.id, dateEmission: fr(b.jour), dateEcheance: veille, origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST facture hors affaire K-1b-3',
        lignes: [{ designation: 'TEST Prestation hors affaire', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }],
      }), 400, ECHEANCE_GENERIQUE, 'création générique');
    });
  });
}
