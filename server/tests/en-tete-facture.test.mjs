// Lot FE-2c-1 : en-tête de la facture côté serveur (cadrage FE-2c v2 du 13-12-2026, § 2.1 à § 2.4, § 2.6, § 2.7 ; critères
// du § 7 ; tests du § 8.1, T1 et T2 compris ; contrat de l'API transmis par Claude Code le 13-12-2026, amendé le même jour
// après l'avis de l'expert-comptable, choix par défaut, à confirmer).
//
// Décisions et réponses appliquées :
//  - Q12 A de Nelson du 06-12-2026 et point tranché confirmé : « la date ou la période se préremplit depuis l'intervention, le
//    chantier ou l'échéance, et se corrige sur le brouillon » ; période et date de la prestation sur toute pièce ;
//  - amendement du 13-12-2026 (avis de l'expert-comptable, EC-4, RF-2 a) : intervention → date de la prestation au plus tard
//    des jours des heures saisies non archivées de l'intervention et de ses suites non annulées, à défaut au plus tard des
//    derniers jours planifiés de la même chaîne, sans période ; chantier → seulement s'il est terminé avec une date de fin ;
//  - Q9 A : catégorie d'opération par la nature des lignes ; Q1 A : aucun refus d'émission pour une donnée manquante de
//    l'en-tête ;
//  - FE-2c-1b, « Qf-3:A » de Nelson du 13-12-2026 (option A : « la déduction devient une simple proposition, et l'on peut
//    choisir B, S ou M sur tout brouillon », qui remplace Q9 A et MC-2 sur ce point ; cadrage FE-2c-1b v2, périmètre 1) : le
//    choix se pose sur tout brouillon, lignes homogènes, mêlées, sans ligne, facture d'échéance comprise, et l'emporte à
//    l'émission ; sans choix, la catégorie déduite (S, B) ou rien ;
//  - lot RI-2/C (décision de Nelson du 15-12-2026, « Refus toujours actif ») : sans catégorie retenue, l'émission est refusée
//    (409) ; le refus lui-même est éprouvé par ri2c-categorie-refus.test.mjs ; ici, la seule pièce mêlée émise sans choix
//    est désormais refusée ;
//  - FE-2c-1b, « Qf-4: A », « QF-4: ok » et « QB-1: B » : la facture d'un particulier hors affaire, d'intervention, de contrat de
//    maintenance ou de chantier ne s'émet qu'avec sa date de la prestation (date-prestation-particulier.test.mjs) ; les
//    factures d'un particulier émises ici la reçoivent d'abord par PATCH …/brouillon (MC-19, choix par défaut, à confirmer),
//    sans effet sur le lieu ni sur le document éprouvés ;
//  - BT-13 : « Référence du bon de commande » (libellé de l'amendement), 1 à 100 caractères (MC-3) ;
//  - Q11 A, QC2 A et NC-3 : lieu d'exécution copié à l'émission (site de l'affaire différent du site de facturation ; client
//    particulier, même sur son site de facturation ; texte de l'adresse du chantier d'un particulier) ; « Lieu des travaux »
//    imprimé pour un particulier seulement (MC-7) ;
//  - § 2.6 (AVO-2, NC-3 ; EC-1 et EC-2 de l'avis, en attente) : les deux avoirs recopient l'en-tête de leur origine.
//  - FE-2d-1 (cadrage FE-2d-1 v2 du 13-12-2026, § 2.4, critère 8 ; QF-2 A de Nelson du 13-12-2026 : « A » à « la société
//    renseigne toujours le site ou l'adresse, puis FE-2d le signale ») : la liste des factures expose `signalLieuTravaux`,
//    non nul pour le brouillon d'un particulier d'origine intervention, contrat de maintenance ou chantier dont l'émission ne
//    copierait aucun lieu ; nul sinon (professionnel, pièce émise). Textes du § 2.4, choix par défaut, à confirmer, ceux de
//    l'intervention et du contrat remplacés par le lot QL-1 (avis de l'expert-comptable sur #884, N-28). Section « Signal du
//    lieu des travaux », en fin de fichier.
//  - Lot QL-1 (option « Rappel et site du contrat » de la carte QL-1, choisie par Nelson le 14-12-2026 ; cadrage QL-1,
//    section 7) : le brouillon hors affaire d'un particulier porte le rappel de l'avis (option B) ; l'échéance d'un abonnement
//    sans contrat de maintenance rattaché n'a ni signal ni lieu (critère 4). Les autres cas de l'échéance sont éprouvés par
//    lieu-travaux-ql1.test.mjs.
//
// Chaque refus est prouvé sans écriture (empreinte de toute la base). Les factures émises sont datées du jour de la société
// (chronologie globale) ; les jours de prestation sont en 2025. Fichier propre au lot, avec sa base jetable ; sans
// TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, TEXTES, banc, fr, veille } from './aides/facture-echeance.mjs';
import {
  ACTION_BROUILLON, ACTION_BROUILLON_ECHEANCE, CHAMPS_EN_TETE, COLONNES_LIEU, EN_TETE_NUL, LIEU_DES_TRAVAUX, LIEU_NUL, MESSAGES, SIGNAL_LIEU, detail,
  ligneLieu, ligneLieuSite, outilsFe2c, partie,
} from './aides/en-tete-facture.mjs';
import { outilsFe2b } from './aides/lignes-tva-zero.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';

const TITRE = 'Lot FE-2c-1 : en-tête de la facture — préremplissage, brouillon, catégorie d’opération, référence du bon de commande, lieu d’exécution, avoirs et document';
const AUCUNE_DATE = { periodeDebut: null, periodeFin: null, datePrestation: null };
// Lot RI-2/C (texte N2 du cadrage, choix par défaut, à confirmer) : refus d'émettre une facture sans catégorie d'opération.
const REFUS_CATEGORIE = 'Mention obligatoire manquante : catégorie d’opération (BT-23), que les lignes ne permettent pas de proposer : choisissez-la sur le brouillon (livraison de biens, prestation de services, ou livraison de biens et prestation de services) avant d’émettre.';

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe2c1_entete');
    const o = outilsFe2c(b);
    const tp = outilsFe2b(b);
    // Clients du fichier : un professionnel avec son site de facturation, un site de travaux en Belgique et un site « jumeau »
    // (même adresse que le site de facturation, autre identifiant) ; un particulier avec son site de facturation et un site de
    // travaux en Belgique ; un particulier sans site de travaux.
    const c = {};
    before(async () => {
      c.pro = await o.client({ libelle: 'professionnel', sites: [o.SITE_FACTURATION, o.SITE_TRAVAUX_BE, { ...o.SITE_FACTURATION, nom: 'TEST Jumeau FE-2c-1', estSiteFacturation: false }] });
      [c.proFacturation, c.proBe, c.proJumeau] = c.pro.sites;
      c.part = await o.client({ particulier: true, libelle: 'particulier', sites: [o.SITE_FACTURATION, o.SITE_TRAVAUX_BE] });
      [c.partFacturation, c.partBe] = c.part.sites;
      assert.equal(c.proBe.codePays, 'BE');
      assert.equal(c.partFacturation.codePays, 'FR');
    });
    // Brouillon d'une intervention du client, sur le site donné ; émis sur demande. `date` : date de la prestation posée par
    // PATCH …/brouillon avant l'émission (FE-2c-1b : exigée pour un particulier).
    const DATE_PARTICULIER = '15-03-2025';
    const factureIntervention = async (client, siteId, { lignes, emettre = true, auth, date = null } = {}) => {
      const intervention = await o.intervention(client, { siteId });
      const facture = await o.brouillon({ client, affaire: { origine: 'INTERVENTION', id: intervention.id }, ...(lignes ? { lignes } : {}), ...(auth ? { auth } : {}) });
      if (date) await b.ok(o.patch(facture.id, { datePrestation: date }));
      if (emettre) await o.emise(facture.id);
      return { intervention, facture };
    };
    // Émission d'un brouillon d'un particulier, sa date de la prestation posée d'abord (FE-2c-1b).
    const emiseAvecDate = async (factureId) => {
      await b.ok(o.patch(factureId, { datePrestation: DATE_PARTICULIER }));
      return o.emise(factureId);
    };
    const preremplie = async (intervention, client = c.pro.client) => o.dates((await o.brouillon({ client, affaire: { origine: 'INTERVENTION', id: intervention.id } })).id);

    // -------------------------------------------------------------------------------------------------------------------
    // Base de données (§ 2.7)
    // -------------------------------------------------------------------------------------------------------------------
    // Les essais portent sur un brouillon, dans des transactions annulées ; chaque refus est attendu de sa propre contrainte
    // (les CHECK s'évaluent par ordre alphabétique de nom), et chaque refus a son témoin admis. Écarte : une paire de bornes
    // non exigée hors échéance, une catégorie ou une référence sans contrainte, une longueur comptée en octets (100 « é »
    // font 200 octets), un lieu posé sur un brouillon.
    test('en base, un brouillon refuse une période incomplète ou inversée, une date hors période, une catégorie hors liste, une référence vide ou trop longue, et tout lieu d’exécution', async () => {
      const f = await o.brouillon();
      const essai = (pose, valeurs = []) => b.essaiSql([[`UPDATE "Facture" SET ${pose} WHERE "id" = $1`, [f.id, ...valeurs]]]);
      const refusPar = async (contrainte, pose, valeurs, quoi) => {
        const e = await essai(pose, valeurs);
        assert.deepEqual([e?.code, e?.constraint], ['23514', contrainte], `${quoi} : ${JSON.stringify(e)}`);
      };
      await refusPar('Facture_periode_check', '"periodeDebut" = \'2025-03-01\'::date', [], 'début seul');
      await refusPar('Facture_periode_check', '"periodeFin" = \'2025-03-31\'::date', [], 'fin seule');
      await refusPar('Facture_periode_check', '"periodeDebut" = \'2025-03-10\'::date, "periodeFin" = \'2025-03-01\'::date', [], 'début après la fin');
      await refusPar('Facture_date_prestation_periode_check', '"periodeDebut" = \'2025-03-01\'::date, "periodeFin" = \'2025-03-31\'::date, "datePrestation" = \'2025-04-01\'::date', [], 'date hors période');
      assert.equal(await essai('"periodeDebut" = \'2025-03-01\'::date, "periodeFin" = \'2025-03-31\'::date, "datePrestation" = \'2025-03-31\'::date'), null, 'témoin : période et date admises');
      assert.equal(await essai('"periodeDebut" = \'2025-03-14\'::date, "periodeFin" = \'2025-03-14\'::date'), null, 'témoin : période d’un jour admise');
      assert.equal(await essai('"datePrestation" = \'2025-03-15\'::date'), null, 'témoin : date de la prestation seule admise hors échéance');
      await refusPar('Facture_categorieOperation_check', '"categorieOperation" = $2', ['X'], 'catégorie hors liste');
      await refusPar('Facture_categorieOperation_check', '"categorieOperation" = $2', ['s'], 'catégorie en minuscule');
      for (const code of ['B', 'S', 'M']) assert.equal(await essai('"categorieOperation" = $2', [code]), null, `témoin : catégorie ${code}`);
      await refusPar('Facture_referenceAchat_check', '"referenceAchat" = $2', [''], 'référence vide');
      await refusPar('Facture_referenceAchat_check', '"referenceAchat" = $2', ['é'.repeat(101)], 'référence de 101 caractères');
      assert.equal(await essai('"referenceAchat" = $2', ['é'.repeat(100)]), null, 'témoin : 100 caractères (200 octets) admis');
      for (const colonne of COLONNES_LIEU) {
        const valeur = colonne === 'lieuExecutionCodePays' ? 'FR' : colonne === 'lieuExecutionCodePostal' ? '14000' : 'TEST lieu';
        await refusPar('Facture_copies_emission_check', `"${colonne}" = $2`, [valeur], `brouillon : ${colonne}`);
      }
    });

    // § 2.7 : sur une pièce émise, le code pays copié a la forme ISO (deux majuscules) et l'adresse structurée exclut le texte
    // du chantier. Éprouvés en mode réplica (le déclencheur de figement refuserait avant eux), avec un témoin admis.
    test('en base, sur une pièce émise : code pays du lieu en deux majuscules, adresse structurée et texte exclusifs', async () => {
      const { facture } = await factureIntervention(c.pro.client, null);
      const pose = (colonnes) => o.essaiReplica([[`UPDATE "Facture" SET ${Object.keys(colonnes).map((col, i) => `"${col}" = $${i + 2}`).join(', ')} WHERE "id" = $1`, [facture.id, ...Object.values(colonnes)]]]);
      const adresse = { lieuExecutionAdresse: '1 rue X', lieuExecutionCodePostal: '1000', lieuExecutionVille: 'Bruxelles' };
      for (const pays of ['be', 'BEL', 'B1']) {
        const e = await pose({ ...adresse, lieuExecutionCodePays: pays });
        assert.deepEqual([e?.code, e?.constraint], ['23514', 'Facture_lieuExecutionCodePays_check'], `code pays ${pays} : ${JSON.stringify(e)}`);
      }
      const e = await pose({ ...adresse, lieuExecutionCodePays: 'BE', lieuExecutionTexte: 'TEST texte' });
      assert.deepEqual([e?.code, e?.constraint], ['23514', 'Facture_lieuExecution_exclusif_check'], `adresse et texte : ${JSON.stringify(e)}`);
      assert.equal(await pose({ ...adresse, lieuExecutionCodePays: 'BE' }), null, 'témoin : adresse structurée seule');
      assert.equal(await pose({ lieuExecutionTexte: 'TEST texte' }), null, 'témoin : texte seul');
    });

    // § 2.7 : les huit colonnes nouvelles rejoignent le déclencheur de figement. Chaque valeur essayée est admise par les CHECK
    // (le témoin en mode réplica, déclencheurs coupés, passe) : le seul refus possible est celui du déclencheur. Écarte une
    // colonne oubliée dans le déclencheur.
    test('en base, chacune des huit colonnes nouvelles d’une pièce émise est immuable (déclencheur de figement)', async () => {
      const { facture } = await factureIntervention(c.pro.client, null);
      for (const [colonne, valeur] of [
        ['categorieOperation', 'M'], ['referenceAchat', 'TEST-REF'], ['lieuExecutionAdresse', 'TEST 1 rue'], ['lieuExecutionComplementAdresse', 'TEST bât.'],
        ['lieuExecutionCodePostal', '14000'], ['lieuExecutionVille', 'Caen'], ['lieuExecutionCodePays', 'FR'], ['lieuExecutionTexte', 'TEST texte'],
      ]) {
        const requete = [`UPDATE "Facture" SET "${colonne}" = $2 WHERE "id" = $1`, [facture.id, valeur]];
        const e = await b.essaiSql([requete]);
        assert.ok(e?.message?.includes(MESSAGES.figee), `${colonne} : ${JSON.stringify(e)}`);
        assert.equal(await o.essaiReplica([requete]), null, `${colonne} : témoin, la valeur passe les contraintes`);
      }
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Préremplissage d'une facture d'intervention (amendement du 13-12-2026)
    // -------------------------------------------------------------------------------------------------------------------
    // Sans heure saisie, le dernier jour planifié : le 10-03-2025 (planning du 08-03 au 10-03). Écarte le premier jour du
    // planning, la date de la facture, et toute période pour une intervention.
    test('intervention sans heure saisie : date de la prestation au dernier jour planifié, sans période', async () => {
      const i = await o.intervention(c.pro.client);
      await o.planning(i.id, '2025-03-08', '2025-03-10');
      const brouillon = await o.brouillon({ client: c.pro.client, affaire: { origine: 'INTERVENTION', id: i.id } });
      assert.deepEqual(await o.dates(brouillon.id), { ...AUCUNE_DATE, datePrestation: '2025-03-10' });
      assert.equal(brouillon.datePrestation?.slice(0, 10), '2025-03-10', 'réponse de la création');
      assert.equal(brouillon.periodeDebut ?? null, null);
    });

    // Exemple E3 de l'amendement : planning de l'intervention au 10-03, heure saisie sur sa suite le 17-03 → 17-03. Écarte le
    // planning préféré aux heures, et les heures de la seule intervention facturée.
    test('intervention : une heure saisie sur une suite, après le planning, donne la date de la prestation (E3)', async () => {
      const i = await o.intervention(c.pro.client);
      await o.planning(i.id, '2025-03-08', '2025-03-10');
      const suite = await o.suite(i);
      await o.heure(suite.id, '2025-03-17');
      assert.deepEqual(await preremplie(i), { ...AUCUNE_DATE, datePrestation: '2025-03-17' });
    });

    // Une heure saisie l'emporte sur un planning plus tardif : 12-03 et non 20-03. Écarte « le plus tard des heures et du
    // planning ».
    test('intervention : les heures saisies l’emportent sur un planning plus tardif', async () => {
      const i = await o.intervention(c.pro.client);
      await o.planning(i.id, '2025-03-18', '2025-03-20');
      await o.heure(i.id, '2025-03-12');
      assert.deepEqual(await preremplie(i), { ...AUCUNE_DATE, datePrestation: '2025-03-12' });
    });

    // Une heure archivée est ignorée, même la plus tardive (12-03 et non 20-03) ; seule, elle ne compte pas comme heure saisie :
    // le planning reprend (10-03). Écarte un filtre `archivedAt` oublié, et un repli sur le planning qui ne regarderait que la
    // présence d'une heure.
    test('intervention : une heure archivée est ignorée, et seule elle laisse le planning décider', async () => {
      const i = await o.intervention(c.pro.client);
      await o.heure(i.id, '2025-03-12');
      await o.heure(i.id, '2025-03-20', { archivee: true });
      assert.deepEqual(await preremplie(i), { ...AUCUNE_DATE, datePrestation: '2025-03-12' }, 'heure archivée ignorée');
      const j = await o.intervention(c.pro.client);
      await o.planning(j.id, '2025-03-08', '2025-03-10');
      await o.heure(j.id, '2025-03-20', { archivee: true });
      assert.deepEqual(await preremplie(j), { ...AUCUNE_DATE, datePrestation: '2025-03-10' }, 'seule l’heure archivée : planning');
    });

    // Une suite annulée est ignorée, ses heures comme son planning, même plus tardifs. Écarte une chaîne sans filtre de statut.
    test('intervention : une suite annulée est ignorée, heures et planning', async () => {
      const i = await o.intervention(c.pro.client);
      await o.planning(i.id, '2025-03-08', '2025-03-10');
      await o.heure(i.id, '2025-03-11');
      const annulee = await o.suite(i);
      await o.heure(annulee.id, '2025-03-25');
      await o.planning(annulee.id, '2025-03-26', '2025-03-28');
      await o.annuler(annulee);
      assert.deepEqual(await preremplie(i), { ...AUCUNE_DATE, datePrestation: '2025-03-11' }, 'heures : suite annulée ignorée');
      const j = await o.intervention(c.pro.client);
      await o.planning(j.id, '2025-03-08', '2025-03-10');
      const annuleeSansHeure = await o.suite(j);
      await o.planning(annuleeSansHeure.id, '2025-03-26', '2025-03-28');
      await o.annuler(annuleeSansHeure);
      assert.deepEqual(await preremplie(j), { ...AUCUNE_DATE, datePrestation: '2025-03-10' }, 'planning : suite annulée ignorée');
    });

    // La chaîne est récursive : la suite d'une suite compte, pour le planning (sans heure : 21-03, le plus tard des trois) comme
    // pour les heures (22-03). Écarte une chaîne limitée aux suites directes.
    test('intervention : la suite d’une suite compte, pour le planning comme pour les heures', async () => {
      const i = await o.intervention(c.pro.client);
      await o.planning(i.id, '2025-03-08', '2025-03-10');
      const s1 = await o.suite(i);
      await o.planning(s1.id, '2025-03-13', '2025-03-14');
      const s2 = await o.suite(s1);
      await o.planning(s2.id, '2025-03-20', '2025-03-21');
      assert.deepEqual(await preremplie(i), { ...AUCUNE_DATE, datePrestation: '2025-03-21' }, 'planning de la suite d’une suite');
      await o.heure(i.id, '2025-03-12');
      await o.heure(s2.id, '2025-03-22');
      assert.deepEqual(await preremplie(i), { ...AUCUNE_DATE, datePrestation: '2025-03-22' }, 'heure de la suite d’une suite');
    });

    // Ni heure ni planning : rien. Écarte un repli sur la date de la facture, la date de création ou la date souhaitée.
    test('intervention sans heure ni planning : ni période ni date de la prestation', async () => {
      const i = await o.intervention(c.pro.client);
      assert.deepEqual(await preremplie(i), AUCUNE_DATE);
    });

    // Une heure enregistrée comme instant (saisie d'avant la date seule) se lit au jour civil de la société : 16-03 à 23 h 30
    // UTC est le 17-03 à Paris. Écarte la lecture en UTC (16-03).
    test('intervention : une heure enregistrée comme instant se lit au jour civil de la société (Paris)', async () => {
      const i = await o.intervention(c.pro.client);
      await o.heure(i.id, new Date('2025-03-16T23:30:00.000Z'));
      assert.deepEqual(await preremplie(i), { ...AUCUNE_DATE, datePrestation: '2025-03-17' });
    });

    // Sous un fuseau à l'ouest de Greenwich (Guadeloupe, UTC−4), un jour stocké à minuit UTC se lit sans conversion : le
    // planning au 10-03 reste le 10-03, une heure au 12-03 reste le 12-03 (une conversion donnerait la veille) ; un instant se
    // lit dans le fuseau de la société : 17-03 à 2 h UTC est le 16-03 (Paris ou UTC donneraient le 17-03). La date de la
    // facture est la veille du jour de Paris, jamais future en Guadeloupe. Le fuseau de Paris est rétabli.
    test('intervention, fuseau de la Guadeloupe : jours du planning et des heures lus sans conversion, instants lus dans le fuseau de la société', async () => {
      await o.fuseau('America/Guadeloupe');
      try {
        const dateEmission = fr(veille(b.jour));
        const brouillon = async (i) => o.dates((await o.brouillon({ client: c.pro.client, affaire: { origine: 'INTERVENTION', id: i.id }, dateEmission })).id);
        const planifiee = await o.intervention(c.pro.client);
        await o.planning(planifiee.id, '2025-03-08', '2025-03-10');
        assert.deepEqual(await brouillon(planifiee), { ...AUCUNE_DATE, datePrestation: '2025-03-10' }, 'planning');
        const saisie = await o.intervention(c.pro.client);
        await o.heure(saisie.id, '2025-03-12');
        assert.deepEqual(await brouillon(saisie), { ...AUCUNE_DATE, datePrestation: '2025-03-12' }, 'heure à minuit UTC');
        const instant = await o.intervention(c.pro.client);
        await o.heure(instant.id, new Date('2025-03-17T02:00:00.000Z'));
        assert.deepEqual(await brouillon(instant), { ...AUCUNE_DATE, datePrestation: '2025-03-16' }, 'heure enregistrée comme instant');
      } finally {
        await o.fuseau('Europe/Paris');
      }
    });

    // Une proposition, jamais recalculée : une heure plus tardive ajoutée après la création ne change ni le brouillon, ni la
    // facture émise. Écarte un recalcul à l'émission.
    test('intervention : la date préremplie n’est pas recalculée après la création, ni à l’émission', async () => {
      const i = await o.intervention(c.pro.client);
      await o.heure(i.id, '2025-03-12');
      const f = await o.brouillon({ client: c.pro.client, affaire: { origine: 'INTERVENTION', id: i.id } });
      await o.heure(i.id, '2025-03-30');
      assert.equal((await o.dates(f.id)).datePrestation, '2025-03-12', 'brouillon');
      await o.emise(f.id);
      assert.deepEqual(await o.dates(f.id), { ...AUCUNE_DATE, datePrestation: '2025-03-12' }, 'facture émise');
    });

    // Facture au temps passé : même préremplissage. Les heures sont saisies au jour de la société ; la facture est datée de la
    // veille. Écarte une date de la prestation reprise de la date de la facture, ou laissée vide par la création au temps passé.
    test('facture au temps passé : date de la prestation au jour des heures saisies, sans période', async () => {
      await tp.preparerTempsPasse();
      const { intervention } = await tp.interventionTempsPasse('préremplissage', '1');
      const apercu = await b.ok(b.appeler('get', `/interventions/${intervention.id}/facture-temps-passe`));
      const veilleFr = fr(veille(b.jour));
      const f = await b.ok(b.appeler('post', `/interventions/${intervention.id}/facture-temps-passe`, { dateEmission: veilleFr, dateEcheance: veilleFr, totalHtAttendu: apercu.totalHt }), 201);
      assert.deepEqual(await o.dates(f.id), { ...AUCUNE_DATE, datePrestation: b.jour });
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Préremplissage d'une facture de chantier (amendement du 13-12-2026)
    // -------------------------------------------------------------------------------------------------------------------
    const prerempliChantier = async (options, client = c.pro.client) => {
      const chantier = await o.chantier(client, options);
      return o.dates((await o.brouillon({ client, affaire: { origine: 'CHANTIER', id: chantier.id } })).id);
    };
    // Chantier terminé du 03-02 au 28-02-2025 : période du 03-02 au 28-02, date au 28-02. Écarte la date au premier jour, et une
    // période sans date.
    test('chantier terminé : période du premier au dernier jour, date de la prestation au dernier jour', async () => {
      assert.deepEqual(await prerempliChantier({ dateDebut: '2025-02-03', dateFin: '2025-02-28' }), { periodeDebut: '2025-02-03', periodeFin: '2025-02-28', datePrestation: '2025-02-28' });
      assert.deepEqual(await prerempliChantier({ dateDebut: '2025-02-14', dateFin: '2025-02-14' }), { periodeDebut: '2025-02-14', periodeFin: '2025-02-14', datePrestation: '2025-02-14' }, 'chantier d’un jour');
    });

    // Un début enregistré comme instant (chantier d'avant #130) se lit au jour civil de la société : 02-02 à 23 h 30 UTC est le
    // 03-02 à Paris (UTC donnerait le 02-02). Même lecture pour la fin (chantiers/document.ts, choix du code) : 27-02 à 23 h 30
    // UTC est le 28-02.
    test('chantier terminé : des jours enregistrés comme instants se lisent au jour civil de la société', async () => {
      assert.deepEqual(
        await prerempliChantier({ dateDebut: new Date('2025-02-02T23:30:00.000Z'), dateFin: new Date('2025-02-27T23:30:00.000Z') }),
        { periodeDebut: '2025-02-03', periodeFin: '2025-02-28', datePrestation: '2025-02-28' },
      );
    });

    // Début après la fin (aucune route ne le garde sur un chantier) : la création réussit, avec la date seule.
    test('chantier terminé dont le début tombe après la fin : la date de la prestation seule, et la création réussit', async () => {
      assert.deepEqual(await prerempliChantier({ dateDebut: '2025-03-10', dateFin: '2025-03-01' }), { ...AUCUNE_DATE, datePrestation: '2025-03-01' });
    });

    // Chantier en cours, même avec une date de fin (une prévision), ou terminé sans date de fin : rien.
    test('chantier en cours, même avec une date de fin, ou terminé sans date de fin : ni période ni date', async () => {
      assert.deepEqual(await prerempliChantier({ statut: 'EN_COURS', dateDebut: '2025-02-03', dateFin: '2025-02-28' }), AUCUNE_DATE, 'en cours');
      assert.deepEqual(await prerempliChantier({ statut: 'TERMINE', dateDebut: '2025-02-03', dateFin: null }), AUCUNE_DATE, 'terminé sans fin');
    });

    // Contrat de maintenance et hors affaire : rien. Facture d'échéance : règle de K-1b inchangée (période de l'échéance).
    test('contrat de maintenance et hors affaire : rien ; facture d’échéance : la période de l’échéance, inchangée', async () => {
      const contrat = await o.contrat(c.pro.client);
      assert.deepEqual(await o.dates((await o.brouillon({ client: c.pro.client, affaire: { origine: 'CONTRAT', id: contrat.id } })).id), AUCUNE_DATE, 'contrat de maintenance');
      assert.deepEqual(await o.dates((await o.brouillon({ client: c.pro.client })).id), AUCUNE_DATE, 'hors affaire');
      const recurrent = await b.creerContrat({ lignes: [b.ligne()] });
      const echeance = await b.facturer(recurrent.id, '2025-04-01');
      assert.deepEqual(await o.dates(echeance.id), { periodeDebut: '2025-04-01', periodeFin: '2025-04-30', datePrestation: '2025-04-30' }, 'échéance d’avril');
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Modification du brouillon, hors échéance (§ 2.1 à § 2.3 ; MC-4)
    // -------------------------------------------------------------------------------------------------------------------
    // Nominal : dates aux deux formats, référence rognée ; journal MODIFICATION_BROUILLON, une partie par champ, dans l'ordre
    // fixé, dates en JJ-MM-AAAA, « — » pour une valeur vide. Puis effacement : `null` pour les dates, chaîne vide pour la
    // référence. Écarte un journal sous l'action de l'échéance, des dates au journal en AAAA-MM-JJ, une référence non rognée,
    // une chaîne vide enregistrée telle quelle.
    test('brouillon hors échéance : période, date de la prestation et référence se modifient puis s’effacent, au journal de la facture', async () => {
      const f = await o.brouillon();
      const res = await b.ok(o.patch(f.id, { periodeDebut: '01-03-2025', periodeFin: '2025-03-31', datePrestation: '15-03-2025', referenceAchat: '  BC-42  ' }));
      assert.deepEqual(res.avertissements, []);
      assert.equal(res.referenceAchat, 'BC-42');
      assert.deepEqual([res.periodeDebut, res.periodeFin, res.datePrestation].map((d) => d.slice(0, 10)), ['2025-03-01', '2025-03-31', '2025-03-15']);
      let e = await o.enTete(f.id);
      assert.deepEqual([e.periodeDebut, e.periodeFin, e.datePrestation, e.referenceAchat], ['2025-03-01', '2025-03-31', '2025-03-15', 'BC-42']);
      let j = await o.dernierJournal(f.id);
      assert.deepEqual(j, {
        action: ACTION_BROUILLON, acteurId: b.secours.id,
        detail: detail(partie('periodeDebut', null, '01-03-2025'), partie('periodeFin', null, '31-03-2025'), partie('datePrestation', null, '15-03-2025'), partie('referenceAchat', null, 'BC-42')),
      });
      await b.ok(o.patch(f.id, { periodeDebut: null, periodeFin: null, referenceAchat: '' }));
      e = await o.enTete(f.id);
      assert.deepEqual([e.periodeDebut, e.periodeFin, e.datePrestation, e.referenceAchat], [null, null, '2025-03-15', null]);
      j = await o.dernierJournal(f.id);
      assert.equal(j.detail, detail(partie('periodeDebut', '01-03-2025', null), partie('periodeFin', '31-03-2025', null), partie('referenceAchat', 'BC-42', null)));
      await b.ok(o.patch(f.id, { datePrestation: null }));
      assert.equal((await o.enTete(f.id)).datePrestation, null);
      assert.equal((await o.dernierJournal(f.id)).detail, partie('datePrestation', '15-03-2025', null));
      // Une référence faite d'espaces sur une référence vide : rien ne change.
      await o.refus(() => o.patch(f.id, { referenceAchat: '   ' }), 409, 'référence d’espaces sur une référence vide', MESSAGES.inchange);
      assert.deepEqual((await o.journal(f.id)).map((l) => l.action), ['CREATION_BROUILLON', ACTION_BROUILLON, ACTION_BROUILLON, ACTION_BROUILLON]);
    });

    // Les bornes vont par paire, jugées sur l'état obtenu : une seule borne sur un brouillon vide est refusée, une borne effacée
    // seule aussi ; une seule borne envoyée quand l'autre existe est admise. Écarte une paire exigée dans la seule demande, et
    // une paire non contrôlée.
    test('brouillon hors échéance : les bornes de la période vont par paire, jugées sur l’état obtenu', async () => {
      const f = await o.brouillon();
      await o.refus(() => o.patch(f.id, { periodeDebut: '01-03-2025' }), 400, 'début seul sur un brouillon vide', MESSAGES.periodePaire);
      await o.refus(() => o.patch(f.id, { periodeFin: '31-03-2025', datePrestation: '15-03-2025' }), 400, 'fin seule sur un brouillon vide', MESSAGES.periodePaire);
      await b.ok(o.patch(f.id, { periodeDebut: '01-03-2025', periodeFin: '31-03-2025' }));
      await b.ok(o.patch(f.id, { periodeFin: '30-04-2025' }));
      assert.deepEqual(await o.dates(f.id), { periodeDebut: '2025-03-01', periodeFin: '2025-04-30', datePrestation: null }, 'une borne envoyée, l’autre conservée');
      assert.equal((await o.dernierJournal(f.id)).detail, partie('periodeFin', '31-03-2025', '30-04-2025'));
      await o.refus(() => o.patch(f.id, { periodeDebut: null }), 400, 'début effacé seul', MESSAGES.periodePaire);
    });

    // Début après la fin : refusé, dans la demande comme sur l'état obtenu. Date hors période : refusée, avec la période dans le
    // message ; bornes admises. Une période raccourcie sous la date existante est refusée. Écarte une comparaison stricte des
    // bornes, et un contrôle de la date sur la seule demande.
    test('brouillon hors échéance : début après la fin, date hors période refusés ; bornes admises', async () => {
      const f = await o.brouillon();
      await o.refus(() => o.patch(f.id, { periodeDebut: '10-03-2025', periodeFin: '01-03-2025' }), 400, 'début après la fin', MESSAGES.periodeInversee);
      await b.ok(o.patch(f.id, { periodeDebut: '01-03-2025', periodeFin: '31-03-2025' }));
      await o.refus(() => o.patch(f.id, { periodeDebut: '05-04-2025' }), 400, 'début après la fin existante', MESSAGES.periodeInversee);
      await o.refus(() => o.patch(f.id, { datePrestation: '01-04-2025' }), 400, 'date après la période', REFUS.datePrestationHorsPeriode('01-03-2025', '31-03-2025'));
      await o.refus(() => o.patch(f.id, { datePrestation: '28-02-2025' }), 400, 'date avant la période', REFUS.datePrestationHorsPeriode('01-03-2025', '31-03-2025'));
      await b.ok(o.patch(f.id, { datePrestation: '01-03-2025' }));
      await b.ok(o.patch(f.id, { datePrestation: '31-03-2025' }));
      assert.equal((await o.dates(f.id)).datePrestation, '2025-03-31', 'borne de fin admise');
      await o.refus(() => o.patch(f.id, { periodeFin: '10-03-2025' }), 400, 'période raccourcie sous la date', REFUS.datePrestationHorsPeriode('01-03-2025', '10-03-2025'));
      await b.ok(o.patch(f.id, { periodeDebut: '31-03-2025' }));
      assert.deepEqual(await o.dates(f.id), { periodeDebut: '2025-03-31', periodeFin: '2025-03-31', datePrestation: '2025-03-31' }, 'période d’un jour');
    });

    // Date de la facture et échéance de paiement : seulement pour un brouillon d'échéance (400 ailleurs, même avec un autre
    // champ valide) ; ce refus vient après le 404 du périmètre et le 409 d'une pièce émise.
    test('brouillon hors échéance : date de la facture et échéance de paiement refusées 400, après les refus 404 et 409', async () => {
      const f = await o.brouillon();
      for (const corps of [{ dateEmission: fr(b.jour) }, { dateEcheance: fr(b.jour) }, { dateEcheance: fr(b.jour), referenceAchat: 'BC-1' }]) {
        await o.refus(() => o.patch(f.id, corps), 400, `brouillon : ${Object.keys(corps).join(', ')}`, MESSAGES.datesHorsEcheance);
      }
      await o.refus(() => o.patch(f.id, { dateEcheance: fr(b.jour) }, b.par('AT')), 404, 'hors du périmètre de l’assistante technique', MESSAGES.introuvable);
      const emise = await o.brouillon();
      await o.emise(emise.id);
      await o.refus(() => o.patch(emise.id, { dateEcheance: fr(b.jour) }), 409, 'facture émise', MESSAGES.seulBrouillon);
    });

    // Saisies invalides : 400 avec le message exact, rien d'écrit.
    test('brouillon : clé inconnue, corps vide, date invalide, référence non textuelle refusés 400', async () => {
      const f = await o.brouillon();
      await o.refus(() => o.patch(f.id, { totalHt: 1 }), 400, 'clé inconnue', MESSAGES.cles);
      await o.refus(() => o.patch(f.id, { referenceAchat: 'BC-1', lieuExecutionTexte: 'TEST' }), 400, 'lieu d’exécution (ne se saisit pas)', MESSAGES.cles);
      await o.refus(() => o.patch(f.id, {}), 400, 'corps vide', MESSAGES.vide);
      for (const valeur of ['31-02-2025', '2025/03/01', '1-3-2025', 20250301, '', true]) {
        await o.refus(() => o.patch(f.id, { datePrestation: valeur }), 400, `date ${JSON.stringify(valeur)}`, MESSAGES.dates);
      }
      for (const valeur of [42, true, ['BC'], { reference: 'BC' }]) {
        await o.refus(() => o.patch(f.id, { referenceAchat: valeur }), 400, `référence ${JSON.stringify(valeur)}`, MESSAGES.referenceTexte);
      }
    });

    // Référence : 100 caractères au plus, comptés en caractères après rognage (100 « é », 100 émojis hors du plan de base, ou 100
    // caractères entourés d'espaces, admis ; 101 refusés) ; caractère de contrôle ou de mise en forme invisible refusé. Écarte
    // un compte en octets ou en unités UTF-16 (100 émojis en font 200), un compte avant rognage, un contrôle des seuls \p{Cc}.
    test('brouillon : référence du bon de commande de 100 caractères au plus, sans caractère de contrôle', async () => {
      const f = await o.brouillon();
      for (const valeur of ['é'.repeat(100), '😀'.repeat(100), ` ${'a'.repeat(100)} `]) {
        await b.ok(o.patch(f.id, { referenceAchat: valeur }));
        assert.equal((await o.enTete(f.id)).referenceAchat, valeur.trim(), `admise : ${valeur.length} unités`);
      }
      for (const valeur of ['é'.repeat(101), '😀'.repeat(101), 'a'.repeat(101)]) {
        await o.refus(() => o.patch(f.id, { referenceAchat: valeur }), 400, `101 caractères (${valeur.slice(0, 2)}…)`, MESSAGES.referenceLongueur);
      }
      for (const valeur of ['BC\u000742', 'BC\t42', 'BC\n42', 'BC​42', 'BC‮42', 'BC­42']) {
        await o.refus(() => o.patch(f.id, { referenceAchat: valeur }), 400, `caractère ${JSON.stringify(valeur)}`, MESSAGES.referenceControle);
      }
    });

    // Une pièce émise, un avoir : 409 « Seul un brouillon se modifie. ». Une demande qui ne change rien : 409.
    test('brouillon : pièce émise ou avoir refusés 409 ; demande sans changement refusée 409', async () => {
      const f = await o.brouillon();
      await b.ok(o.patch(f.id, { datePrestation: '15-03-2025', referenceAchat: 'BC-9' }));
      await o.refus(() => o.patch(f.id, { datePrestation: '2025-03-15', referenceAchat: 'BC-9' }), 409, 'mêmes valeurs, autre format de date', MESSAGES.inchange);
      await o.refus(() => o.patch(f.id, { referenceAchat: '  BC-9 ' }), 409, 'même référence, après rognage', MESSAGES.inchange);
      await o.emise(f.id);
      await o.refus(() => o.patch(f.id, { referenceAchat: 'BC-10' }), 409, 'facture émise', MESSAGES.seulBrouillon);
      const avoir = await o.avoirTotal(f.id);
      await o.refus(() => o.patch(avoir.id, { referenceAchat: 'BC-10' }), 409, 'avoir', MESSAGES.seulBrouillon);
    });

    // Droits (§ 2.1 ; requireGestionFactures et pieceVisible inchangés) : l'administration modifie un brouillon de
    // l'administration ; l'assistante technique (T1) modifie le brouillon de son poste, à son nom au journal, et reçoit 404 sur
    // un brouillon de l'administration ; les autres types 403 ; sans session ou par une clé d'intégration 401.
    test('droits : l’administration et l’assistante technique (sur son poste, T1) modifient le brouillon ; les autres types 403, hors périmètre 404, sans session ou clé 401', async () => {
      const admin = await o.brouillon();
      for (const compte of ADMINISTRATION) {
        await b.ok(o.patch(admin.id, { referenceAchat: `BC-${compte}` }, b.par(compte)));
        const j = await o.dernierJournal(admin.id);
        assert.equal(j.acteurId, compte === 'SA' ? b.secours.id : b.comptes[compte].id, `${compte} : auteur au journal`);
      }
      for (const compte of ASSISTANTES) await o.refus(() => o.patch(admin.id, { referenceAchat: 'BC-AT' }, b.par(compte)), 404, `${compte} sur un brouillon de l’administration`, MESSAGES.introuvable);
      for (const compte of AUTRES_TYPES) await o.refus(() => o.patch(admin.id, { referenceAchat: 'BC-X' }, b.par(compte)), 403, compte, MESSAGES.garde);
      const at = await o.brouillon({ auth: b.par('AT') });
      await b.ok(o.patch(at.id, { referenceAchat: 'BC-AT', datePrestation: '15-03-2025' }, b.par('AT')));
      assert.deepEqual(await o.dernierJournal(at.id), {
        action: ACTION_BROUILLON, acteurId: b.comptes.AT.id, detail: detail(partie('datePrestation', null, '15-03-2025'), partie('referenceAchat', null, 'BC-AT')),
      }, 'T1 : entrée au nom de l’assistante technique');
      await b.ok(o.patch(at.id, { referenceAchat: 'BC-AT2' }, b.par('AT2')));
      assert.equal((await o.dernierJournal(at.id)).acteurId, b.comptes.AT2.id, 'autre assistante technique, même poste');
      const cle = await o.cleIntegration();
      await o.refus(() => o.patch(at.id, { referenceAchat: 'BC-0' }, null), 401, 'sans session', REFUS.authentification);
      await o.refus(() => o.patch(at.id, { referenceAchat: 'BC-0' }, b.entete(cle.apiKey)), 401, 'clé d’intégration', REFUS.session);
      await o.refus(() => o.patch('00000000-0000-0000-0000-000000000000', { referenceAchat: 'BC-0' }), 404, 'facture inexistante', MESSAGES.introuvable);
    });

    // La modification d'un brouillon de toute origine prend le verrou de la ligne de la facture avant toute lecture, comme
    // l'émission : elle attend la transaction qui la tient, puis aboutit.
    test('verrou : la modification d’un brouillon hors échéance attend la transaction qui tient la ligne de la facture, puis aboutit', async () => {
      const f = await o.brouillon();
      const tenu = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT "id" FROM "Facture" WHERE "id" = ${f.id} FOR UPDATE`, { contexte: 'brouillon hors échéance' });
      let fini = false;
      const reponse = Promise.resolve(o.patch(f.id, { referenceAchat: 'BC-VERROU' })).finally(() => { fini = true; });
      let attend;
      try {
        attend = await attendreArbre(b.prisma, tenu.pid, { fini: () => fini, requete: 'FROM "Facture" WHERE "id" = \\$1 FOR UPDATE' });
      } finally {
        tenu.liberer();
        await tenu.fin;
      }
      const res = await reponse;
      assert.ok(attend, 'la modification attend le verrou de la ligne de la facture');
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal((await o.enTete(f.id)).referenceAchat, 'BC-VERROU');
    });

    // Brouillon d'échéance : contrôles et action de K-1b inchangés, plus la référence et la catégorie ; une date effacée est
    // refusée (toutes obligatoires). FE-2c-1b (« Qf-3:A ») : la catégorie M se choisit aussi sur une facture d'échéance (lignes
    // de prestations), sous l'action de K-1b ; avant le lot, 409 « se déduit des lignes ».
    test('brouillon d’échéance : la référence et la catégorie M (Qf-3:A) se modifient sous l’action de K-1b ; une date effacée refusée 400', async () => {
      const contrat = await b.creerContrat({ lignes: [b.ligne()] });
      const f = await b.facturer(contrat.id, '2025-04-01');
      await b.ok(o.patch(f.id, { referenceAchat: 'BC-ECH' }));
      assert.deepEqual(await o.dernierJournal(f.id), { action: ACTION_BROUILLON_ECHEANCE, acteurId: b.secours.id, detail: partie('referenceAchat', null, 'BC-ECH') });
      for (const champ of ['periodeDebut', 'periodeFin', 'datePrestation', 'dateEmission', 'dateEcheance']) {
        await o.refus(() => o.patch(f.id, { [champ]: null }), 400, `échéance : ${champ} effacé`, MESSAGES.dateObligatoireEcheance);
      }
      await b.ok(o.patch(f.id, { categorieOperation: 'M' }));
      assert.equal((await o.enTete(f.id)).categorieOperation, 'M', 'échéance : catégorie M posée sur des lignes de prestations');
      assert.deepEqual(await o.dernierJournal(f.id), {
        action: ACTION_BROUILLON_ECHEANCE, acteurId: b.secours.id, detail: partie('categorieOperation', null, 'Livraison de biens et prestation de services'),
      }, 'échéance : catégorie au journal de K-1b, par son libellé');
      // L'avertissement de K-1b (date qui s'écarte du dernier jour couvert) suit les parties, inchangé.
      await b.ok(o.patch(f.id, { datePrestation: '29-04-2025', referenceAchat: null }));
      const j = (await o.dernierJournal(f.id)).detail;
      assert.ok(j.startsWith(`${detail(partie('datePrestation', '30-04-2025', '29-04-2025'), partie('referenceAchat', 'BC-ECH', null))} ; Avertissement : La date de la prestation (29-04-2025)`), j);
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Catégorie d'opération (§ 2.2 ; FE-2c-1b, « Qf-3:A » de Nelson du 13-12-2026, qui remplace Q9 A et MC-2 sur ce point)
    // -------------------------------------------------------------------------------------------------------------------
    // Qf-3:A : B, S ou M se choisissent sur tout brouillon. Sur des prestations, chacune des trois est admise (S, la proposition,
    // comprise), et sur des articles aussi ; chaque choix au journal par son libellé ; `null` efface. Une valeur hors liste : 400,
    // sur des natures homogènes comme mêlées. Écarte le refus 409 « se déduit des lignes » d'avant le lot (REFUS_CATEGORIE_DEDUITE),
    // un choix admis seulement quand il diffère de la proposition, ou seulement quand il l'égale.
    test('catégorie (Qf-3:A) : B, S ou M choisis sur des lignes homogènes, au journal par leur libellé ; `null` efface ; une valeur hors liste refusée 400', async () => {
      const prestations = await o.brouillon({ lignes: [o.ligne('PRESTATION'), o.ligne('PRESTATION')] });
      const articles = await o.brouillon({ lignes: [o.ligne('ARTICLE'), o.ligne('ARTICLE')] });
      const libelles = { B: 'Livraison de biens', S: 'Prestation de services', M: 'Livraison de biens et prestation de services' };
      for (const [quoi, f] of [['prestations', prestations], ['articles', articles]]) {
        let avant = null;
        for (const code of ['B', 'S', 'M']) {
          const res = await b.ok(o.patch(f.id, { categorieOperation: code }));
          assert.equal(res.categorieOperation, code, `${quoi} : ${code} dans la réponse`);
          assert.equal((await o.enTete(f.id)).categorieOperation, code, `${quoi} : ${code} en base`);
          assert.deepEqual(await o.dernierJournal(f.id), { action: ACTION_BROUILLON, acteurId: b.secours.id, detail: partie('categorieOperation', avant, libelles[code]) }, `${quoi} : ${code} au journal`);
          avant = libelles[code];
        }
        await b.ok(o.patch(f.id, { categorieOperation: null }));
        assert.equal((await o.enTete(f.id)).categorieOperation, null, `${quoi} : effacée`);
        assert.equal((await o.dernierJournal(f.id)).detail, partie('categorieOperation', libelles.M, null), `${quoi} : effacement au journal`);
      }
      const melees = await o.brouillon({ lignes: [o.ligne('PRESTATION'), o.ligne('ARTICLE')] });
      for (const f of [prestations, articles, melees]) {
        for (const valeur of ['X', 'b', 'BS', '', 1, true]) {
          await o.refus(() => o.patch(f.id, { categorieOperation: valeur }), 400, `valeur ${JSON.stringify(valeur)}`, MESSAGES.categorieValeur);
        }
      }
    });

    // Qf-3:A (option A : « sur tout brouillon ») : un brouillon sans ligne admet M. Aucune route ne crée un brouillon sans ligne (« Une
    // facture doit contenir au moins une ligne. ») : ses lignes sont retirées en SQL, ce que le déclencheur de figement admet sur
    // un brouillon. Écarte le refus 409 d'avant le lot (REFUS_CATEGORIE_SANS_LIGNE).
    test('catégorie (Qf-3:A) : un brouillon sans ligne (lignes retirées en SQL) admet M, puis l’efface', async () => {
      const f = await o.brouillon();
      await b.sql.query('DELETE FROM "FactureLigne" WHERE "factureId" = $1', [f.id]);
      assert.equal((await b.lignesFacture(f.id)).length, 0, 'témoin : brouillon sans ligne');
      await b.ok(o.patch(f.id, { categorieOperation: 'M' }));
      assert.equal((await o.enTete(f.id)).categorieOperation, 'M');
      assert.equal((await o.dernierJournal(f.id)).detail, partie('categorieOperation', null, 'Livraison de biens et prestation de services'));
      await b.ok(o.patch(f.id, { categorieOperation: null }));
      assert.equal((await o.enTete(f.id)).categorieOperation, null);
    });

    // Natures mêlées : le choix se pose, se change et s'efface, au journal par son libellé ; à l'émission, le choix est gardé.
    // Sans choix, l'émission est refusée (lot RI-2/C, décision de Nelson du 15-12-2026 « Refus toujours actif », exception à
    // FE-2 Q1 A ; texte N2 du cadrage, choix par défaut, à confirmer) : 409, brouillon intact, numéro non consommé. Inversé par
    // RI-2/C : avant le lot, la pièce s'émettait sans catégorie (MC-10). Écarte une catégorie déduite « M » imposée aux natures
    // mêlées, une émission sans catégorie, le code au journal au lieu du libellé.
    test('catégorie, natures mêlées : choix posé, changé, effacé au journal par son libellé ; gardé à l’émission ; sans choix, émission refusée (RI-2/C)', async () => {
      const f = await o.brouillon({ lignes: [o.ligne('PRESTATION'), o.ligne('ARTICLE')] });
      await b.ok(o.patch(f.id, { categorieOperation: 'M' }));
      assert.equal((await o.dernierJournal(f.id)).detail, partie('categorieOperation', null, 'Livraison de biens et prestation de services'));
      await b.ok(o.patch(f.id, { categorieOperation: 'B' }));
      assert.equal((await o.dernierJournal(f.id)).detail, partie('categorieOperation', 'Livraison de biens et prestation de services', 'Livraison de biens'));
      await b.ok(o.patch(f.id, { categorieOperation: null }));
      assert.equal((await o.dernierJournal(f.id)).detail, partie('categorieOperation', 'Livraison de biens', null));
      await b.ok(o.patch(f.id, { categorieOperation: 'S', referenceAchat: 'BC-CAT' }));
      assert.equal((await o.dernierJournal(f.id)).detail, detail(partie('referenceAchat', null, 'BC-CAT'), partie('categorieOperation', null, 'Prestation de services')), 'ordre : référence, puis catégorie');
      await o.emise(f.id);
      assert.equal((await o.enTete(f.id)).categorieOperation, 'S', 'choix gardé à l’émission');
      const sansChoix = await o.brouillon({ lignes: [o.ligne('ARTICLE'), o.ligne('PRESTATION')] });
      const sequenceAvant = await b.sequence(Number(b.jour.slice(0, 4)));
      await o.refus(() => b.emettre(sansChoix.id), 409, 'natures mêlées sans choix', REFUS_CATEGORIE);
      const piece = (await b.sql.query('SELECT "statut", "numero", "categorieOperation" FROM "Facture" WHERE "id" = $1', [sansChoix.id])).rows[0];
      assert.deepEqual(piece, { statut: 'BROUILLON', numero: null, categorieOperation: null }, 'natures mêlées sans choix : brouillon intact');
      assert.deepEqual(await o.ecritures(sansChoix.id), [], 'aucune écriture');
      assert.equal((await b.journalEnBase(sansChoix.id)).some((e) => e.action === 'EMISSION'), false, 'aucune émission au journal');
      assert.equal(await b.sequence(Number(b.jour.slice(0, 4))), sequenceAvant, 'numéro non consommé');
    });

    // Qf-3:A, à l'émission (cadrage FE-2c-1b v2, périmètre 1) : le choix du brouillon s'il existe, sinon la catégorie déduite
    // (toutes PRESTATION → S, toutes ARTICLE → B). Un choix contraire à la proposition est gardé : S sur des articles, B sur des prestations, M sur l'un et
    // l'autre et sur une facture d'échéance ; un choix posé en SQL est gardé de même. Sans choix : S, B, et S pour une échéance.
    // Écarte la catégorie déduite qui écrase le choix (règle d'avant le lot), un choix gardé seulement sur des natures mêlées,
    // une émission qui ne déduirait plus rien sans choix, une correspondance inversée.
    test('catégorie à l’émission (Qf-3:A) : le choix du brouillon gardé même contraire à la proposition ; sans choix, S pour des prestations, B pour des articles, S pour une échéance', async () => {
      const cas = [
        ['articles, choix S', [o.ligne('ARTICLE'), o.ligne('ARTICLE')], 'S', 'S'],
        ['articles, choix M', [o.ligne('ARTICLE')], 'M', 'M'],
        ['prestations, choix B', [o.ligne('PRESTATION'), o.ligne('PRESTATION')], 'B', 'B'],
        ['prestations, choix M', [o.ligne('PRESTATION')], 'M', 'M'],
        ['articles, sans choix', [o.ligne('ARTICLE'), o.ligne('ARTICLE')], null, 'B'],
        ['prestations, sans choix', [o.ligne('PRESTATION')], null, 'S'],
      ];
      for (const [quoi, lignes, choix, attendue] of cas) {
        const f = await o.brouillon({ lignes });
        if (choix) await b.ok(o.patch(f.id, { categorieOperation: choix }));
        const emise = await o.emise(f.id);
        assert.equal(emise.categorieOperation, attendue, `${quoi} : réponse de l’émission`);
        assert.equal((await o.enTete(f.id)).categorieOperation, attendue, `${quoi} : en base`);
      }
      // Choix posé en SQL sur le brouillon (comme avant le lot, où l'émission l'écrasait) : gardé.
      const sql = await o.brouillon({ lignes: [o.ligne('PRESTATION')] });
      await b.sql.query('UPDATE "Facture" SET "categorieOperation" = \'B\' WHERE "id" = $1', [sql.id]);
      await o.emise(sql.id);
      assert.equal((await o.enTete(sql.id)).categorieOperation, 'B', 'choix posé en SQL gardé');
      const contrat = await b.creerContrat({ lignes: [b.ligne()] });
      const echeance = await b.facturer(contrat.id, '2025-05-01');
      await o.emise(echeance.id);
      assert.equal((await o.enTete(echeance.id)).categorieOperation, 'S', 'facture d’échéance sans choix');
      const echeanceM = await b.facturer(contrat.id, '2025-06-01');
      await b.ok(o.patch(echeanceM.id, { categorieOperation: 'M' }));
      await o.emise(echeanceM.id);
      assert.equal((await o.enTete(echeanceM.id)).categorieOperation, 'M', 'facture d’échéance, choix M');
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Lieu d'exécution (§ 2.4 ; Q11 A, QC2 A, NC-3)
    // -------------------------------------------------------------------------------------------------------------------
    // Professionnel : un site de l'intervention différent du site de facturation est copié (pays et complément compris) ; le
    // site de facturation ne l'est pas ; un site « jumeau » (même adresse, autre identifiant) l'est : la comparaison porte sur
    // l'identifiant. Sans site : rien. Écarte une comparaison des adresses, une copie systématique, une copie sans le pays.
    test('lieu, professionnel : site de l’intervention différent du site de facturation copié, comparé par identifiant ; sinon rien', async () => {
      const be = await factureIntervention(c.pro.client, c.proBe.id);
      assert.deepEqual(await o.lieu(be.facture.id), o.lieuDuSite(c.proBe), 'site en Belgique');
      assert.deepEqual(await o.lieu(be.facture.id), {
        lieuExecutionAdresse: '12 rue du Chantier', lieuExecutionComplementAdresse: 'Bâtiment B', lieuExecutionCodePostal: '1000', lieuExecutionVille: 'Bruxelles', lieuExecutionCodePays: 'BE', lieuExecutionTexte: null,
      });
      assert.deepEqual(await o.lieu((await factureIntervention(c.pro.client, c.proFacturation.id)).facture.id), LIEU_NUL, 'site de facturation');
      assert.deepEqual(await o.lieu((await factureIntervention(c.pro.client, c.proJumeau.id)).facture.id), o.lieuDuSite(c.proJumeau), 'site jumeau');
      assert.equal(c.proJumeau.adresse, c.proFacturation.adresse);
      assert.deepEqual(await o.lieu((await factureIntervention(c.pro.client, null)).facture.id), LIEU_NUL, 'intervention sans site');
      const contrat = await o.contrat(c.pro.client, { siteId: c.proBe.id });
      const fc = await o.brouillon({ client: c.pro.client, affaire: { origine: 'CONTRAT', id: contrat.id } });
      await o.emise(fc.id);
      assert.deepEqual(await o.lieu(fc.id), o.lieuDuSite(c.proBe), 'contrat de maintenance sur un autre site');
    });

    // Particulier : le site de l'intervention est copié même s'il est son site de facturation ; sans site, rien ; hors affaire,
    // rien. Écarte une règle du particulier oubliée (seul le site différent copié). Date de la prestation posée avant chaque
    // émission (FE-2c-1b).
    test('lieu, particulier : site de l’intervention copié même s’il est le site de facturation ; sans site ou hors affaire, rien', async () => {
      const f = await factureIntervention(c.part.client, c.partFacturation.id, { date: DATE_PARTICULIER });
      assert.deepEqual(await o.lieu(f.facture.id), o.lieuDuSite(c.partFacturation), 'site de facturation du particulier');
      assert.deepEqual(await o.lieu((await factureIntervention(c.part.client, c.partBe.id, { date: DATE_PARTICULIER })).facture.id), o.lieuDuSite(c.partBe), 'autre site du particulier');
      assert.deepEqual(await o.lieu((await factureIntervention(c.part.client, null, { date: DATE_PARTICULIER })).facture.id), LIEU_NUL, 'intervention sans site');
      const horsAffaire = await o.brouillon({ client: c.part.client });
      await emiseAvecDate(horsAffaire.id);
      assert.deepEqual(await o.lieu(horsAffaire.id), LIEU_NUL, 'hors affaire');
    });

    // Chantier : pour un particulier, le texte de l'adresse du chantier, rogné ; vide ou absent, rien ; pour un professionnel,
    // rien. Échéance d'un abonnement sans contrat de maintenance rattaché : rien (lot QL-1, critère 4 ; l'échéance d'un contrat
    // récurrent qui a un contrat de maintenance rattaché prend son site : lieu-travaux-ql1.test.mjs).
    test('lieu, chantier : texte de l’adresse pour un particulier, rogné ; rien pour un professionnel ou sans adresse ; rien pour l’échéance d’un abonnement sans contrat de maintenance rattaché', async () => {
      const facturerChantier = async (client, adresse) => {
        const chantier = await o.chantier(client, { dateFin: '2025-02-28', adresse });
        const f = await o.brouillon({ client, affaire: { origine: 'CHANTIER', id: chantier.id } });
        await o.emise(f.id);
        return o.lieu(f.id);
      };
      assert.deepEqual(await facturerChantier(c.part.client, '  5 impasse des Lilas\n14000 Caen  '), { ...LIEU_NUL, lieuExecutionTexte: '5 impasse des Lilas\n14000 Caen' }, 'particulier');
      assert.deepEqual(await facturerChantier(c.part.client, '   '), LIEU_NUL, 'particulier, adresse d’espaces');
      assert.deepEqual(await facturerChantier(c.part.client, null), LIEU_NUL, 'particulier, sans adresse');
      assert.deepEqual(await facturerChantier(c.pro.client, '5 impasse des Lilas'), LIEU_NUL, 'professionnel');
      const contrat = await b.creerContrat({ client: c.part.client, lignes: [b.ligne()] });
      const echeance = await b.facturer(contrat.id, '2025-04-01');
      await o.emise(echeance.id);
      assert.deepEqual(await o.lieu(echeance.id), LIEU_NUL, 'abonnement d’un particulier sans contrat de maintenance rattaché');
    });

    // Le site est lu à l'émission : modifié après la création du brouillon, la copie porte la nouvelle adresse ; modifié après
    // l'émission, la copie ne change pas.
    test('lieu : copié au jour de l’émission, puis figé quand le site change', async () => {
      const { client, sites: [, travaux] } = await o.client({ libelle: 'site modifié', sites: [o.SITE_FACTURATION, o.SITE_TRAVAUX_FR] });
      const { facture } = await factureIntervention(client, travaux.id, { emettre: false });
      await o.modifierSite(client.id, travaux.id, { adresse: '9 allée Nouvelle', ville: 'Bayeux', codePostal: '14400' });
      await o.emise(facture.id);
      const copie = await o.lieu(facture.id);
      assert.deepEqual(copie, { ...o.lieuDuSite(travaux), lieuExecutionAdresse: '9 allée Nouvelle', lieuExecutionVille: 'Bayeux', lieuExecutionCodePostal: '14400' });
      await o.modifierSite(client.id, travaux.id, { adresse: '1 rue Après', ville: 'Lisieux', codePostal: '14100' });
      assert.deepEqual(await o.lieu(facture.id), copie, 'copie figée');
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Avoirs (§ 2.6 ; AVO-2, NC-3 ; EC-1 et EC-2 en attente de l'avis)
    // -------------------------------------------------------------------------------------------------------------------
    // Facture d'origine : un particulier, une intervention sur un site en Belgique, une période, une date, une référence et des
    // natures mêlées avec le choix M.
    const origineComplete = async () => {
      const { facture } = await factureIntervention(c.part.client, c.partBe.id, { lignes: [o.ligne('PRESTATION', { prixUnitaireHt: 100 }), o.ligne('ARTICLE', { prixUnitaireHt: 50 })], emettre: false });
      await b.ok(o.patch(facture.id, { periodeDebut: '01-03-2025', periodeFin: '31-03-2025', datePrestation: '15-03-2025', referenceAchat: 'BC-AVOIR', categorieOperation: 'M' }));
      await o.emise(facture.id);
      const enTete = await o.enTete(facture.id);
      assert.deepEqual(enTete, {
        periodeDebut: '2025-03-01', periodeFin: '2025-03-31', datePrestation: '2025-03-15', categorieOperation: 'M', referenceAchat: 'BC-AVOIR', ...o.lieuDuSite(c.partBe),
      }, 'facture d’origine');
      return { facture, enTete };
    };
    const PARTIEL = [{ ordre: 0, designation: 'TEST Reprise FE-2c-1', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }];
    const sansCategorieNiReference = (e) => Object.fromEntries(Object.entries(e).filter(([cle]) => !['categorieOperation', 'referenceAchat'].includes(cle)));

    // Période, date de la prestation et lieu d'exécution recopiés par l'avoir total et par l'avoir partiel (chacun sur sa propre
    // facture d'origine : une facture qui porte un avoir partiel ne s'annule plus en totalité).
    test('avoirs total et partiel : période, date de la prestation et lieu d’exécution recopiés de la facture d’origine', async () => {
      const pourPartiel = await origineComplete();
      const partiel = await o.avoirPartiel(pourPartiel.facture.id, PARTIEL);
      assert.deepEqual(sansCategorieNiReference(await o.enTete(partiel.id)), sansCategorieNiReference(pourPartiel.enTete), 'avoir partiel');
      const pourTotal = await origineComplete();
      const total = await o.avoirTotal(pourTotal.facture.id);
      assert.deepEqual(sansCategorieNiReference(await o.enTete(total.id)), sansCategorieNiReference(pourTotal.enTete), 'avoir total');
    });

    // EC-1 (en attente de l'avis) : l'avoir recopie la catégorie de son origine, l'avoir partiel compris, quelles que soient
    // ses propres lignes (une reprise de prestation sur une facture M reste M ; RF-5 « à vérifier »).
    test('EC-1 : les avoirs total et partiel recopient la catégorie d’opération de la facture d’origine', async () => {
      const partiel = await o.avoirPartiel((await origineComplete()).facture.id, PARTIEL);
      assert.equal((await o.enTete(partiel.id)).categorieOperation, 'M', 'avoir partiel');
      const total = await o.avoirTotal((await origineComplete()).facture.id);
      assert.equal((await o.enTete(total.id)).categorieOperation, 'M', 'avoir total');
    });

    // EC-2 (en attente de l'avis) : l'avoir recopie la référence du bon de commande.
    test('EC-2 : les avoirs total et partiel recopient la référence du bon de commande de la facture d’origine', async () => {
      const partiel = await o.avoirPartiel((await origineComplete()).facture.id, PARTIEL);
      assert.equal((await o.enTete(partiel.id)).referenceAchat, 'BC-AVOIR', 'avoir partiel');
      const total = await o.avoirTotal((await origineComplete()).facture.id);
      assert.equal((await o.enTete(total.id)).referenceAchat, 'BC-AVOIR', 'avoir total');
    });

    // Une origine émise avant le lot porte un en-tête vide (posé en mode réplica, comme une base d'avant la migration) : ses
    // avoirs aussi. Écarte une recopie qui compléterait l'en-tête depuis l'affaire ou les lignes. La facture d'un particulier est
    // émise avec sa date (FE-2c-1b), effacée ensuite avec le reste de l'en-tête.
    test('avoirs d’une facture émise avant le lot : en-tête vide, recopié vide', async () => {
      const ancienne = async () => {
        const { facture } = await factureIntervention(c.part.client, c.partBe.id, { date: DATE_PARTICULIER });
        await o.sqlReplica([[`UPDATE "Facture" SET ${CHAMPS_EN_TETE.map((col) => `"${col}" = NULL`).join(', ')} WHERE "id" = $1`, [facture.id]]]);
        assert.deepEqual(await o.enTete(facture.id), EN_TETE_NUL);
        return facture;
      };
      const partiel = await o.avoirPartiel((await ancienne()).id, PARTIEL);
      assert.deepEqual(await o.enTete(partiel.id), EN_TETE_NUL, 'avoir partiel');
      const total = await o.avoirTotal((await ancienne()).id);
      assert.deepEqual(await o.enTete(total.id), EN_TETE_NUL, 'avoir total');
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Document PDF (§ 2.4, MC-7 ; Q12 A)
    // -------------------------------------------------------------------------------------------------------------------
    // Particulier : « Lieu des travaux : » et l'adresse copiée sur une ligne, sans « France » ; un pays étranger par son nom.
    // Date de la prestation posée avant chaque émission (FE-2c-1b).
    test('PDF, particulier : « Lieu des travaux » avec l’adresse copiée, sans France, un autre pays par son nom', async () => {
      const fr1 = await factureIntervention(c.part.client, c.partFacturation.id, { date: DATE_PARTICULIER });
      const texteFr = await b.pdf(fr1.facture.id);
      const ligneFr = ligneLieuSite(c.partFacturation);
      assert.equal(ligneFr, 'Lieu des travaux : 3 rue des Factures, 14000 Caen');
      assert.ok(texteFr.includes(ligneFr), `ligne attendue « ${ligneFr} » : ${texteFr}`);
      assert.ok(!texteFr.includes(`${ligneFr}, France`), 'la France ne s’imprime pas');
      const be = await factureIntervention(c.part.client, c.partBe.id, { date: DATE_PARTICULIER });
      const ligneBe = 'Lieu des travaux : 12 rue du Chantier, Bâtiment B, 1000 Bruxelles, Belgique';
      assert.ok((await b.pdf(be.facture.id)).includes(ligneBe), `ligne attendue « ${ligneBe} »`);
      const contrat = await o.contrat(c.part.client, { siteId: c.partBe.id });
      const fc = await o.brouillon({ client: c.part.client, affaire: { origine: 'CONTRAT', id: contrat.id } });
      await emiseAvecDate(fc.id);
      assert.ok((await b.pdf(fc.id)).includes(ligneBe), 'contrat de maintenance d’un particulier');
    });

    // Chantier d'un particulier : le texte de l'adresse, ses retours à la ligne remplacés par « , ».
    test('PDF, chantier d’un particulier : « Lieu des travaux » avec le texte de l’adresse du chantier', async () => {
      const chantier = await o.chantier(c.part.client, { dateFin: '2025-02-28', adresse: '5 impasse des Lilas\n14000 Caen' });
      const f = await o.brouillon({ client: c.part.client, affaire: { origine: 'CHANTIER', id: chantier.id } });
      await o.emise(f.id);
      const texte = await b.pdf(f.id);
      assert.ok(texte.includes(ligneLieu(['5 impasse des Lilas', '14000 Caen'])), texte);
    });

    // Professionnel, même avec un lieu copié : aucune ligne. Particulier sans lieu copié (date posée, FE-2c-1b) : aucune ligne.
    test('PDF : aucune ligne « Lieu des travaux » pour un professionnel, même avec un lieu copié, ni pour un particulier sans lieu', async () => {
      const pro = await factureIntervention(c.pro.client, c.proBe.id);
      assert.deepEqual(await o.lieu(pro.facture.id), o.lieuDuSite(c.proBe), 'lieu copié');
      assert.ok(!(await b.pdf(pro.facture.id)).includes(LIEU_DES_TRAVAUX), 'professionnel');
      const sansSite = await factureIntervention(c.part.client, null, { date: DATE_PARTICULIER });
      assert.ok(!(await b.pdf(sansSite.facture.id)).includes(LIEU_DES_TRAVAUX), 'particulier sans lieu');
    });

    // Q12 A : la période et la date de la prestation s'impriment sur une facture hors échéance et sur son avoir ; T2 : l'avoir
    // d'un particulier imprime le lieu des travaux.
    test('PDF : période et date de la prestation imprimées hors échéance, sur la facture et ses avoirs ; l’avoir d’un particulier imprime le lieu (T2)', async () => {
      const { facture } = await origineComplete();
      const attendus = [TEXTES.periodeCouverte('01-03-2025', '31-03-2025'), TEXTES.datePrestation('15-03-2025'), ligneLieuSite(c.partBe, 'Belgique')];
      const texte = await b.pdf(facture.id);
      for (const attendu of attendus) assert.ok(texte.includes(attendu), `facture : « ${attendu} »`);
      const partiel = await o.avoirPartiel(facture.id, PARTIEL);
      const total = await o.avoirTotal((await origineComplete()).facture.id);
      for (const [quoi, avoir] of [['avoir partiel', partiel], ['avoir total', total]]) {
        const texteAvoir = await b.pdf(avoir.id);
        for (const attendu of attendus) assert.ok(texteAvoir.includes(attendu), `${quoi} : « ${attendu} »`);
      }
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Signal du lieu des travaux (FE-2d-1, cadrage v2, § 2.4 et critère 8 ; QF-2 A de Nelson du 13-12-2026)
    // -------------------------------------------------------------------------------------------------------------------
    // Textes (choix par défaut, à confirmer), un par cause, apostrophe typographique : SIGNAL_LIEU de aides/en-tete-facture.mjs.
    // Ceux de l'intervention et du contrat de maintenance constatent le manque, aucune route d'Iris ne changeant le site d'une
    // intervention ou d'un contrat existants ; depuis le lot QL-1, ce sont ceux de l'avis de l'expert-comptable sur #884
    // (N-28 ; cadrage QL-1, section 7). Celui du chantier, qui se renseigne par PATCH /api/chantiers/:id, est celui du
    // cadrage FE-2d-1. Le rappel du hors affaire est celui de l'option B de QL-1.
    // Signal de chaque pièce `ids`, lu par `code` dans la liste complète et dans la liste paginée (toutes les pages), sans
    // écriture : le champ figure sur chaque pièce des deux listes, texte ou nul, et vaut la même chose dans les deux.
    const signaux = async (ids, code = 'SA') => {
      const complete = await b.sansEcriture(() => b.appeler('get', '/factures', undefined, b.par(code)), 200, `liste complète, ${code}`);
      const paginee = [];
      for (let page = 1; ; page += 1) {
        const lue = await b.sansEcriture(() => b.appeler('get', `/factures?page=${page}&pageSize=100`, undefined, b.par(code)), 200, `liste paginée, page ${page}, ${code}`);
        paginee.push(...lue.items);
        if (page * 100 >= lue.total) break;
      }
      for (const piece of [...complete, ...paginee]) {
        assert.ok('signalLieuTravaux' in piece, `${piece.id} : champ signalLieuTravaux absent de la liste`);
        assert.ok(piece.signalLieuTravaux === null || typeof piece.signalLieuTravaux === 'string', `${piece.id} : texte ou nul`);
      }
      const lus = {};
      for (const id of ids) {
        const a = complete.find((f) => f.id === id);
        const p = paginee.find((f) => f.id === id);
        assert.ok(a && p, `${id} absente d’une liste lue par ${code}`);
        assert.equal(p.signalLieuTravaux, a.signalLieuTravaux, `${id} : même signal dans les deux listes`);
        lus[id] = a.signalLieuTravaux;
      }
      return lus;
    };
    // Date de la prestation posée avant l'émission d'un brouillon d'un particulier (FE-2c-1b) : dans la période préremplie des
    // chantiers de cette section (du 03-02-2025 au 28-02-2025), sans effet sur le lieu.
    const DATE_SIGNAL = '20-02-2025';
    // Brouillons d'un client sur chaque origine visée, sans lieu à copier ou avec ; `cle` → brouillon.
    const brouillonsDuSignal = async (client, sites) => {
      const [facturation, autre] = sites;
      const surIntervention = async (siteId) => o.brouillon({ client, affaire: { origine: 'INTERVENTION', id: (await o.intervention(client, { siteId })).id } });
      const surContrat = async (siteId) => o.brouillon({ client, affaire: { origine: 'CONTRAT', id: (await o.contrat(client, { siteId })).id } });
      const surChantier = async (adresse) => o.brouillon({ client, affaire: { origine: 'CHANTIER', id: (await o.chantier(client, { dateFin: '2025-02-28', adresse })).id } });
      const echeance = await b.facturer((await b.creerContrat({ client, lignes: [b.ligne()] })).id, '2025-04-01');
      return {
        interventionSansSite: await surIntervention(null),
        interventionSiteFacturation: await surIntervention(facturation.id),
        interventionAutreSite: await surIntervention(autre.id),
        contratSansSite: await surContrat(null),
        contratSiteFacturation: await surContrat(facturation.id),
        chantierSansAdresse: await surChantier(null),
        chantierAdresseEspaces: await surChantier('  \n  '),
        chantierAdresse: await surChantier('  5 impasse des Lilas\n14000 Caen  '),
        horsAffaire: await o.brouillon({ client }),
        echeance,
      };
    };

    // Critère 8 et § 2.4 : pour un particulier, l'intervention ou le contrat de maintenance sans site, le chantier sans adresse
    // ou à l'adresse faite d'espaces portent le texte de leur cause ; un site, même le site de facturation, ou une adresse :
    // aucun signal. Lot QL-1 (critère 1 et critère 4) : le hors affaire porte le rappel ; l'échéance d'un abonnement sans
    // contrat de maintenance rattaché, aucun signal. Pour un professionnel, aucun signal, quelle que soit l'origine. Mêmes
    // signaux pour chaque compte de l'administration. Lectures écartées : un signal pour un professionnel (la copie d'un
    // professionnel ne prend que le site différent du site de facturation, et son PDF n'imprime aucun lieu) ; un signal sur le
    // site de facturation d'un particulier (copié pour un particulier, NC-3) ; une adresse d'espaces prise pour une adresse
    // (la copie la rogne) ; un seul texte pour toutes les causes ; le rappel absent du hors affaire, ou un signal sur
    // l'échéance d'un abonnement sans contrat de maintenance rattaché.
    test('signal du lieu, particulier : intervention ou contrat de maintenance sans site, chantier sans adresse ou d’espaces signalés selon la cause ; hors affaire : le rappel (QL-1) ; site ou adresse, échéance d’un abonnement sans contrat de maintenance rattaché et professionnel sans signal (critère 8)', async () => {
      const part = await brouillonsDuSignal(c.part.client, [c.partFacturation, c.partBe]);
      const pro = await brouillonsDuSignal(c.pro.client, [c.proFacturation, c.proBe]);
      const attendus = {
        [part.interventionSansSite.id]: SIGNAL_LIEU.INTERVENTION,
        [part.interventionSiteFacturation.id]: null,
        [part.interventionAutreSite.id]: null,
        [part.contratSansSite.id]: SIGNAL_LIEU.CONTRAT,
        [part.contratSiteFacturation.id]: null,
        [part.chantierSansAdresse.id]: SIGNAL_LIEU.CHANTIER,
        [part.chantierAdresseEspaces.id]: SIGNAL_LIEU.CHANTIER,
        [part.chantierAdresse.id]: null,
        [part.horsAffaire.id]: SIGNAL_LIEU.HORS_AFFAIRE,
        [part.echeance.id]: null,
        ...Object.fromEntries(Object.values(pro).map((f) => [f.id, null])),
      };
      for (const code of ADMINISTRATION) assert.deepEqual(await signaux(Object.keys(attendus), code), attendus, `signaux lus par ${code}`);
    });

    // § 2.4 : « une seule fonction pure de décision du lieu, dont copiesLieuExecution et le signal tirent tous deux leur
    // règle ». Chaque brouillon d'un particulier est émis (date de la prestation posée d'abord, FE-2c-1b) : le signal était non
    // nul si et seulement si l'émission ne copie aucun lieu (intervention, contrat de maintenance, chantier). Lot QL-1 : le
    // hors affaire porte toujours le rappel, et l'émission ne copie aucun lieu (Iris n'en connaît aucun pour cette origine) ;
    // l'échéance d'un abonnement sans contrat de maintenance rattaché, ni signal ni lieu. Émise, la pièce n'a plus de signal,
    // ni ses avoirs. Écarte une seconde copie de la règle qui divergerait de la copie à l'émission, et un signal ou un rappel
    // laissé sur une pièce émise.
    test('signal du lieu : non nul si et seulement si l’émission ne copie aucun lieu, sauf le rappel du hors affaire (QL-1) ; aucun signal sur une pièce émise ni sur ses avoirs (critère 8)', async () => {
      const part = await brouillonsDuSignal(c.part.client, [c.partFacturation, c.partBe]);
      const ids = Object.values(part).map((f) => f.id);
      const avant = await signaux(ids);
      for (const id of ids) {
        const origine = (await b.facture(id)).origine;
        if (origine !== 'CONTRAT_RECURRENT') await b.ok(o.patch(id, { datePrestation: DATE_SIGNAL }));
        await o.emise(id);
        const lieu = await o.lieu(id);
        const aucunLieu = JSON.stringify(lieu) === JSON.stringify(LIEU_NUL);
        // Hors affaire (lot QL-1, critère 1) : le rappel, et aucun lieu copié. Échéance d'un abonnement sans contrat de
        // maintenance rattaché (lot QL-1, critère 4) : aucun signal, et aucun lieu copié.
        if (origine === 'HORS_AFFAIRE') assert.deepEqual([avant[id], aucunLieu], [SIGNAL_LIEU.HORS_AFFAIRE, true], origine);
        else if (origine === 'CONTRAT_RECURRENT') assert.deepEqual([avant[id], aucunLieu], [null, true], origine);
        else assert.equal(avant[id] !== null, aucunLieu, `${origine} : signal ${JSON.stringify(avant[id])}, lieu copié ${JSON.stringify(lieu)}`);
      }
      assert.deepEqual(ids.filter((id) => avant[id] !== null).length, 5, 'témoin : cinq brouillons signalés parmi ceux émis (quatre sans lieu, et le rappel du hors affaire)');
      const total = await o.avoirTotal(part.interventionSansSite.id);
      const partiel = await o.avoirPartiel(part.chantierSansAdresse.id, PARTIEL);
      const apres = await signaux([...ids, total.id, partiel.id]);
      assert.deepEqual(Object.values(apres), Array(ids.length + 2).fill(null), 'pièces émises et avoirs : aucun signal');
    });

    // Critère 8 : « il disparaît quand le site ou l'adresse est renseigné ». L'adresse du chantier se renseigne par
    // PATCH /api/chantiers/:id (administration, chantier terminé) : une adresse d'espaces le laisse ; une adresse le retire, et
    // l'émission copie alors cette adresse. Le site d'une intervention ou d'un contrat de maintenance est posé ici par Prisma,
    // pour éprouver la seule lecture du signal ; depuis le lot QL-2, il se renseigne aussi par l'API (POST
    // /api/interventions/:id/site, POST /api/contrats-maintenance/:id/site), dont le texte du signal dit le remède, éprouvé
    // par site-renseigne-apres.test.mjs. Écarte un signal figé à la création du brouillon, au lieu d'être relu à chaque
    // lecture de la liste.
    test('signal du lieu : disparaît quand l’adresse du chantier est renseignée par l’API, ou le site de l’intervention ou du contrat posé ; une adresse d’espaces le laisse (critère 8)', async () => {
      const chantier = await o.chantier(c.part.client, { dateFin: '2025-02-28' });
      const fChantier = await o.brouillon({ client: c.part.client, affaire: { origine: 'CHANTIER', id: chantier.id } });
      const intervention = await o.intervention(c.part.client);
      const fIntervention = await o.brouillon({ client: c.part.client, affaire: { origine: 'INTERVENTION', id: intervention.id } });
      const contrat = await o.contrat(c.part.client);
      const fContrat = await o.brouillon({ client: c.part.client, affaire: { origine: 'CONTRAT', id: contrat.id } });
      const ids = [fChantier.id, fIntervention.id, fContrat.id];
      assert.deepEqual(Object.values(await signaux(ids)), [SIGNAL_LIEU.CHANTIER, SIGNAL_LIEU.INTERVENTION, SIGNAL_LIEU.CONTRAT]);
      await b.ok(b.appeler('patch', `/chantiers/${chantier.id}`, { adresse: '   ' }));
      assert.equal((await signaux([fChantier.id]))[fChantier.id], SIGNAL_LIEU.CHANTIER, 'adresse d’espaces : signal maintenu');
      await b.ok(b.appeler('patch', `/chantiers/${chantier.id}`, { adresse: '7 rue Neuve\n14000 Caen' }));
      await b.prisma.intervention.update({ where: { id: intervention.id }, data: { siteId: c.partBe.id } });
      await b.prisma.contratMaintenance.update({ where: { id: contrat.id }, data: { siteId: c.partFacturation.id } });
      assert.deepEqual(Object.values(await signaux(ids)), [null, null, null], 'adresse et sites renseignés : aucun signal');
      await b.ok(o.patch(fChantier.id, { datePrestation: DATE_SIGNAL }));
      await o.emise(fChantier.id);
      assert.deepEqual(await o.lieu(fChantier.id), { ...LIEU_NUL, lieuExecutionTexte: '7 rue Neuve\n14000 Caen' }, 'adresse renseignée copiée à l’émission');
    });

    // Droits : l'assistante technique lit le signal de son brouillon (périmètre du poste, AT-3), comme l'administration ; le
    // brouillon de l'administration n'est pas dans sa liste ; les sept autres types ne lisent pas la liste (403), sans écriture.
    test('signal du lieu, droits : l’assistante technique lit le signal de son brouillon comme l’administration ; autres types 403 sur la liste (critère 8)', async () => {
      const intervention = await o.intervention(c.part.client);
      const at = await o.brouillon({ client: c.part.client, affaire: { origine: 'INTERVENTION', id: intervention.id }, auth: b.par('AT') });
      for (const code of [...ASSISTANTES, 'SA']) assert.equal((await signaux([at.id], code))[at.id], SIGNAL_LIEU.INTERVENTION, `lu par ${code}`);
      const sa = await o.brouillon({ client: c.part.client, affaire: { origine: 'INTERVENTION', id: (await o.intervention(c.part.client)).id } });
      const listeAt = await b.sansEcriture(() => b.appeler('get', '/factures', undefined, b.par('AT')), 200, 'liste de l’assistante');
      assert.ok(!listeAt.some((f) => f.id === sa.id), 'brouillon de l’administration hors du périmètre du poste');
      for (const code of AUTRES_TYPES) await b.refuse(() => b.appeler('get', '/factures', undefined, b.par(code)), 403, REFUS.garde, `liste, ${code}`);
    });
  });
}
