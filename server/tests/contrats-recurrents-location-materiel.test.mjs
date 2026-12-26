// Lot K-6c : location de matériel en propre, saisie comme un abonnement (catégorie S), côté serveur. Cadrage K-6c du 26-12-2026,
// dont la section « Révision après le contrôle avant le lot » fait foi sur ce qui la précède (B1, B2, B3, P5).
//
// Réponses de Nelson appliquées, mot pour mot :
//  - Q-K6-4, 25-12-2026 19:47:03 UTC, « Oui, comme un abonnement » (conséquence affichée : « Les loyers se saisissent comme un
//    abonnement, facturés en prestation de services ; la location simple seulement, sans option d'achat. ») ;
//  - N-11, 25-12-2026 23:51:07 UTC, « Oui, comme un abonnement » (augmentation annuelle et remise comme tout abonnement : règles
//    de l'abonnement inchangées, rien de propre au lot à prouver ici).
// Réserve R-K6-1 de l'avis de l'expert-comptable sur le cadrage de K-6 (#1049) : « Toute facture d'échéance d'une location en
// propre est en catégorie S, quelle que soit la nature des lignes. » Mise en œuvre retenue (B3, les deux voies de l'avis) : les
// lignes de toute facture née d'un abonnement `locationMateriel` (échéance, complément, facturation automatique, engagement
// restant) naissent en nature PRESTATION, d'où la proposition S ; `PATCH /api/factures/:id/brouillon` refuse B et M (400,
// REFUS_CATEGORIE_LOCATION_MATERIEL), admet S et null ; même garde en base (déclencheur facture_categorie_location_materiel,
// avoirs exclus). B2 : exception déclarée à QF-3 A (« on peut choisir B, S ou M sur tout brouillon »).
//
// Règles prouvées ici, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, et en SQL direct :
//  1. case `locationMateriel` : création avec ou sans elle, par chaque compte admis ; refus 400 (maintenance ou location financée
//     cochée, valeur non booléenne) à la création et à la modification ; modification motivée qui coche et décoche, journalisée
//     (avant, après) ; 409 « inchangé » ; 409 après une facture d'échéance non abandonnée, levé par l'abandon du seul brouillon,
//     rétabli par une facture émise ; résiliation notée et contrat annulé la figent ; garde en base (déclencheur du contrat
//     facturé, CHECK du type) ; 403 aux autres comptes, 401 par une clé d'intégration ;
//  2. conversion d'un devis en abonnement avec la case (B1) : contrat créé coché, valeur non booléenne refusée, facture du jour en
//     prestation de services ;
//  3. factures d'un abonnement coché aux lignes d'articles : échéance (aperçu et brouillon), complément, facturation automatique,
//     engagement restant : lignes en PRESTATION, proposition S, journal CREATION_BROUILLON qui le dit, émission en S, écritures en
//     prestations ; témoins non cochés : nature ARTICLE, catégorie B ; mêmes montants ;
//  4. brouillon : B et M refusés (400, rien d'écrit), S et null admis, par l'administration et l'assistante technique ; B admis
//     sans la case ; garde en base (mise à jour, insertion, rattachement au contrat), avoirs exclus ; émission en S ; avoir en S ;
//  5. liste des factures : `categorieImposee` « S » pour un brouillon de facture d'un abonnement coché, null sinon ;
//  6. avertissement de la ligne d'article (facturation jusqu'au terme, P5) absent pour une location de matériel, à la saisie de la
//     résiliation comme à sa correction ; présent sinon.
//
// Montants : le lot n'en change aucun (cadrage, proposition 2 : « Aucun montant, aucune TVA, aucune date ne change »). Chaque
// facture d'un abonnement coché est comparée à celle d'un témoin non coché aux lignes identiques, et à un attendu écrit en dur
// (lecture écartée nommée au test) ; seule la nature des lignes, donc la catégorie et le compte de produit, diffère.
//
// Dates : la date d'une facture est le jour de la société (chronologie de la numérotation) ; les périodes facturées sont passées
// (2025), sauf la facturation automatique (mois en cours) et la conversion (début au jour de la signature). Le premier test, la
// facturation automatique, vient d'abord : son passage facture toute période due de la base, et il doit trouver ses seuls
// contrats. Fichier propre au lot, avec sa base jetable (copie du modèle migré, aides/base-modele.mjs, par le banc
// d'aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS as REFUS_BANC, banc, centimes, fr, randomUUID } from './aides/facture-echeance.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot K-6c : location de matériel en propre, saisie comme un abonnement (« Oui, comme un abonnement », R-K6-1) — case, factures en prestation de services, catégorie S imposée, gardes en base';

// --- Textes exacts du serveur (apostrophe typographique), relevés dans contratsRecurrents/locationMateriel.ts et voisins ---
const TEXTES = {
  type: 'La location de matériel en propre ne concerne qu’un abonnement.',
  valeur: 'La location de matériel en propre se coche (oui) ou non.',
  categorie: 'Facture d’une location de matériel en propre : la catégorie d’opération est « Prestation de services » (location simple), quelle que soit la nature des lignes.',
  suffixeJournal: ', location de matériel en propre (lignes en prestation de services)',
  inchange: 'Le contrat est inchangé.',
  contratFacture: REFUS_BANC.contratFacture,
  terminal: 'Un contrat récurrent terminé ou annulé ne se modifie plus.',
  resiliationNotee: 'Une résiliation est notée : le contrat ne se modifie plus. Annulez d’abord la résiliation.',
  // Lot RI-2/C (factures/controleFactureElectronique.ts) : émission d'un brouillon de natures mêlées sans catégorie.
  refusCategorieEmission: 'Mention obligatoire manquante : catégorie d’opération (BT-23), que les lignes ne permettent pas de proposer : choisissez-la sur le brouillon (livraison de biens, prestation de services, ou livraison de biens et prestation de services) avant d’émettre.',
  // Lot K-3a-3a (engagementRestantCalcul.ts) : avertissement RC-1 c et avertissement de la ligne d'article (V-K3a3-2).
  avertissementTerme: (termeFr) => `Engagement restant facturé jusqu’au ${termeFr} par une facture unique, à partir de la date d’effet. À n’utiliser que si le contrat signé prévoit, en cas de résiliation anticipée par le client, le paiement des sommes restant dues jusqu’au terme.`,
  article: 'Le contrat porte une ligne d’article (livraison de biens) : la facturation jusqu’au terme d’un bien jamais livré reste à confirmer par le cabinet comptable de la société. La facture de l’engagement restant suit le taux de TVA, la nature et la catégorie de chaque ligne.',
};
// Gardes en base (migration 20261226040000_location_materiel), apostrophes droites comme dans le SQL.
const BASE = {
  check: 'ContratRecurrent_location_materiel_check',
  categorie: 'Facture d\'une location de matériel en propre : la catégorie d\'opération est « Prestation de services ».',
  contratFacture: 'Contrat récurrent : il a une facture d\'échéance ; il ne se modifie plus.',
  pieceFigee: 'Les mentions et liens figés d’une facture émise sont immuables.',
};
const MOTIF = 'TEST motif K-6c';
const TOUS_LES_JOURS = [1, 2, 3, 4, 5, 6, 7];
const SIREN_SOCIETE = '732829320';

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k6c');
    const ADMIS = [...ADMINISTRATION, ...ASSISTANTES];
    const auteur = (code) => (code === 'SA' ? b.secours : b.comptes[code]);

    // --- Appels ---
    const creer = (corps, auth = b.par('SA')) => b.appeler('post', '/contrats-recurrents', corps, auth);
    const modifier = (id, corps, auth = b.par('SA')) => b.appeler('patch', `/contrats-recurrents/${id}`, corps, auth);
    // Corps de création d'un abonnement complet (client B2B du banc : régime « non »), sans la clé `locationMateriel`.
    const corpsAbonnement = (extra = {}) => ({
      clientId: b.client.id, type: 'ABONNEMENT', libelle: `TEST Location K-6c ${b.suffixe()}`, dateDebut: '01-01-2025', periodiciteFacturationMois: 1,
      terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1, regimeConsommateur: false, ...extra,
    });
    const corpsMaintenance = (extra = {}) => corpsAbonnement({ type: 'MAINTENANCE', libelle: `TEST Maintenance K-6c ${b.suffixe()}`, ...extra });
    // Location financée (lot K-6a) : financeur et numéro de dossier ; ni préavis, ni régime, ni remise.
    let financeur = null;
    const corpsLocationFinancee = async (extra = {}) => {
      if (!financeur) financeur = await b.ok(b.appeler('post', '/financeurs', { clientId: (await b.nouveauClient('financeur K-6c')).id }), 201);
      return {
        clientId: b.client.id, type: 'LOCATION', libelle: `TEST Location financée K-6c ${b.suffixe()}`, dateDebut: '15-01-2027', dateSignature: '20-12-2026',
        periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 36, financeurId: financeur.id, numeroDossier: `TEST-K6C-${b.suffixe()}`, ...extra,
      };
    };
    // Lignes de contrat : article (matériel loué) ou prestation, dates de 2025.
    const article = (designation, prix = '49.90', extra = {}) => b.ligne({ designation: `TEST ${designation} ${b.suffixe()}`, nature: 'ARTICLE', prixUnitaireHt: prix, ...extra });
    const prestation = (designation, prix = '10.05', extra = {}) => b.ligne({ designation: `TEST ${designation} ${b.suffixe()}`, nature: 'PRESTATION', prixUnitaireHt: prix, ...extra });
    const abandonner = (factureId, auth = b.par('SA')) => b.ok(b.appeler('post', `/factures/${factureId}/abandon`, { motif: 'TEST abandon du brouillon K-6c' }, auth));
    const listeFactures = (auth = b.par('SA')) => b.ok(b.appeler('get', '/factures', undefined, auth));
    let cleIntegration = null;
    const cle = async () => {
      if (!cleIntegration) {
        const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
        cleIntegration = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-6c ${b.suffixe()}`, scopes }), 201);
      }
      return b.entete(cleIntegration.apiKey);
    };
    // Résiliation jusqu'au terme (lots K-3a-2a, K-3a-3a, K-3b-3 : canal obligatoire).
    const resilier = (contratId, corps = {}) => b.appeler('post', `/contrats-recurrents/${contratId}/resiliation`, {
      initiative: 'CLIENT', nature: 'ORDINAIRE', motif: 'TEST résiliation K-6c', canal: 'LETTRE_RECOMMANDEE', jusquAuTerme: true, dateDemande: '15-05-2025', dateEffet: '15-06-2025', ...corps,
    });
    const facturerEngagement = async (contratId) => {
      const apercu = await b.ok(b.appeler('get', `/contrats-recurrents/${contratId}/engagement-restant/apercu-facture`));
      const facture = await b.ok(b.appeler('post', `/contrats-recurrents/${contratId}/engagement-restant/facture`, { dateEmission: fr(b.jour), dateEcheance: fr(b.jour), totalHtAttendu: apercu.totalHt }), 201);
      return { apercu, facture };
    };

    // --- Lecture directe en base ---
    const caseEnBase = async (id) => (await b.sql.query('SELECT "locationMateriel" FROM "ContratRecurrent" WHERE "id" = $1', [id])).rows[0].locationMateriel;
    const pieceEnBase = async (id) => (await b.sql.query(`SELECT "id", "type", "statut", "numero", "contratRecurrentId", "categorieOperation", "referenceAchat", "creeParType",
      "totalHt"::text AS "totalHt", "totalTva"::text AS "totalTva", "totalTtc"::text AS "totalTtc" FROM "Facture" WHERE "id" = $1`, [id])).rows[0];
    const naturesEnBase = async (id) => (await b.sql.query('SELECT "nature" FROM "FactureLigne" WHERE "factureId" = $1 ORDER BY "ordre"', [id])).rows.map((r) => r.nature);
    const ecrituresParCompte = async (id) => Object.fromEntries((await b.sql.query(`SELECT "compteNum", sum("debit" - "credit")::text AS solde FROM "EcritureFacture"
      WHERE "factureId" = $1 GROUP BY "compteNum" ORDER BY "compteNum"`, [id])).rows.map((r) => [r.compteNum, r.solde]));
    const facturesDuContrat = async (contratId) => (await b.sql.query(`SELECT "id" FROM "Facture" WHERE "contratRecurrentId" = $1 AND "type" = 'FACTURE' ORDER BY "createdAt", "id"`, [contratId])).rows.map((r) => r.id);
    const journalContrat = (id) => b.prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const totaux = (piece) => [centimes(piece.totalHt), centimes(piece.totalTva), centimes(piece.totalTtc)];
    // Écriture admise : statut, tables changées et entrées nouvelles du journal des contrats.
    const ecriture = async (appel, statut, quoi) => {
      const avant = await b.empreinte();
      const anciennes = new Set((await b.prisma.journalSaisieChantier.findMany({ select: { id: true } })).map((e) => e.id));
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      const tables = tablesChangees(avant, await b.empreinte());
      const nouvelles = (await b.prisma.journalSaisieChantier.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).filter((e) => !anciennes.has(e.id));
      return { res, tables, nouvelles };
    };
    // Modification admise de la case : une seule entrée MODIFICATION au nom de l'auteur, avec le motif, l'avant et l'après de la
    // case ; seuls le contrat et le journal sont écrits ; la réponse et la base portent la nouvelle valeur.
    const caseModifiee = async (id, envoi, attendu, code = 'SA') => {
      const avant = await caseEnBase(id);
      const { res, tables, nouvelles } = await ecriture(() => modifier(id, { ...envoi, motif: MOTIF }, b.par(code)), 200, `${JSON.stringify(envoi)} par ${code}`);
      assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${JSON.stringify(envoi)} : seuls le contrat et le journal sont écrits`);
      assert.equal(res.body.locationMateriel, attendu, 'réponse');
      assert.equal(await caseEnBase(id), attendu, 'en base');
      assert.equal(nouvelles.length, 1, 'une seule entrée');
      const [e] = nouvelles;
      assert.deepEqual([e.action, e.cible, e.contratRecurrentId, e.auteurId, e.motif], ['MODIFICATION', 'CONTRAT_RECURRENT', id, auteur(code).id, MOTIF], 'entrée du journal');
      assert.deepEqual([e.avant.locationMateriel, e.apres.locationMateriel], [avant, attendu], 'journal : avant et après de la case');
      return res.body;
    };

    // ==================================================================================================================
    // Facturation automatique (premier test : le passage facture toute période due de la base).
    // ==================================================================================================================

    // Deux abonnements du mois en cours, à échoir, une ligne d'article de 30,00 € HT par mois à 20 % : l'un coché, l'autre non.
    // Le passage manuel (K-2a) crée et émet les deux factures au nom du compte système. Coché : ligne en PRESTATION, catégorie S
    // copiée à l'émission, produit au compte des prestations (706000), journal « …, facturation automatique, location de matériel
    // en propre (lignes en prestation de services) ». Témoin : ARTICLE, B, 707000. Montants égaux : 30,00 € HT, 6,00 € de TVA,
    // 36,00 € TTC (écarte un montant changé par la case ; la période entière ne dépend pas des jours du mois). Écarte : une nature
    // prise de la ligne du contrat sur la voie automatique ; une proposition B émise pour une location ; un journal muet.
    test('facturation automatique : la facture d’un abonnement coché aux lignes d’articles est émise en prestation de services (ligne PRESTATION, catégorie S, compte 706000), journal « facturation automatique, location de matériel en propre… » ; le témoin non coché reste en articles (B, 707000) ; mêmes montants (30,00 € HT, 36,00 € TTC)', async () => {
      const jour = b.jour;
      const m0 = `${jour.slice(0, 8)}01`;
      const [a, m] = jour.split('-').map(Number);
      const finMois = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
      const calendrier = (await b.sql.query('SELECT "joursOuvres", "joursFeries", "facturationAutomatiqueDepuis" FROM "Parametres" WHERE "id" = \'singleton\'')).rows[0];
      // Facture électronique complète (société, client, unité « période ») : sans quoi le brouillon porterait un signal et le
      // passage refuserait la période (K-2c ; préparation reprise de contrats-recurrents-facturation-automatique.test.mjs).
      await b.ok(b.appeler('put', '/company', { siren: SIREN_SOCIETE, tvaIntra: `FR44${SIREN_SOCIETE}`, adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS` }));
      const client = await b.nouveauClient('facturation automatique K-6c');
      await b.ok(b.appeler('put', `/clients/${client.id}`, { adresseFacturationElectronique: client.siren }));
      await b.ok(b.appeler('post', '/correspondances-unites', { unite: 'période', uniteCode: 'C62' }), 201);
      try {
        await b.sql.query('UPDATE "Parametres" SET "joursOuvres" = $1::int[], "joursFeries" = $2::text[], "facturationAutomatiqueDepuis" = $3::date WHERE "id" = \'singleton\'', [TOUS_LES_JOURS, [], m0]);
        const contrat = (locationMateriel) => b.creerContrat({
          client, dateDebut: fr(m0), ...(locationMateriel ? { locationMateriel: true } : {}),
          lignes: [article(`Groupe électrogène ${locationMateriel ? 'loué' : 'vendu'}`, '30', { dateDebut: fr(m0) })],
        });
        const location = await contrat(true);
        const temoin = await contrat(false);
        assert.deepEqual([location.locationMateriel, temoin.locationMateriel], [true, false], 'cases à la création');
        const passage = (await b.ok(b.appeler('post', '/contrats-recurrents/facturation-automatique/passages', {}), 201)).execution;
        assert.deepEqual([passage.statut, passage.facturesEmises, passage.periodesRefusees, passage.erreurs], ['REUSSIE', 2, [], []], `passage : ${JSON.stringify(passage)}`);
        const [idLocation] = await facturesDuContrat(location.id);
        const [idTemoin] = await facturesDuContrat(temoin.id);
        assert.ok(idLocation && idTemoin, 'une facture par contrat');
        for (const [quoi, id, nature, categorie, produit, ct] of [['location', idLocation, 'PRESTATION', 'S', '706000', location], ['témoin', idTemoin, 'ARTICLE', 'B', '707000', temoin]]) {
          const f = await pieceEnBase(id);
          assert.deepEqual([f.statut, f.creeParType, f.categorieOperation], ['EMISE', 'SYSTEME', categorie], `${quoi} : émise par Iris, catégorie copiée`);
          assert.deepEqual(totaux(f), [3000n, 600n, 3600n], `${quoi} : 30,00 € HT, 6,00 € de TVA, 36,00 € TTC`);
          assert.deepEqual(await naturesEnBase(id), [nature], `${quoi} : nature de la ligne`);
          assert.deepEqual(await ecrituresParCompte(id), { '411000': '36.00', '445710': '-6.00', [produit]: '-30.00' }, `${quoi} : écritures`);
          const [creation] = await b.journalEnBase(id);
          assert.deepEqual([creation.action, creation.detail], ['CREATION_BROUILLON',
            `Origine CONTRAT_RECURRENT, contrat ${ct.libelle}, échéance du ${fr(m0)} au ${fr(finMois)}, facturation automatique${quoi === 'location' ? TEXTES.suffixeJournal : ''}`], `${quoi} : journal`);
        }
      } finally {
        await b.sql.query('UPDATE "Parametres" SET "joursOuvres" = $1::int[], "joursFeries" = $2::text[], "facturationAutomatiqueDepuis" = $3 WHERE "id" = \'singleton\'',
          [calendrier.joursOuvres, calendrier.joursFeries, calendrier.facturationAutomatiqueDepuis]);
      }
    });

    // ==================================================================================================================
    // Case à la création.
    // ==================================================================================================================

    // Écarte : une case perdue à la création (réponse, base ou journal) ; une case posée par défaut ; null lu autrement qu'absent
    // (cadrage : « absente ou null → false ») ; un droit nouveau ouvert à un autre compte ; une clé d'intégration admise.
    test('création d’un abonnement coché par chaque compte admis (SA, AD, AD-COM, DIR, AT, AT2) : case vraie dans la réponse, en base et dans l’« après » de l’entrée CREATION ; sans la case, fausse ou null : non coché ; 403 pour les sept autres types, 401 par une clé d’intégration, rien d’écrit', async () => {
      for (const code of ADMIS) {
        const { res, tables, nouvelles } = await ecriture(() => creer(corpsAbonnement({ locationMateriel: true }), b.par(code)), 201, `création cochée par ${code}`);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : seuls le contrat et le journal sont écrits`);
        assert.equal(res.body.locationMateriel, true, `${code} : réponse`);
        assert.equal(await caseEnBase(res.body.id), true, `${code} : en base`);
        assert.deepEqual([nouvelles.length, nouvelles[0].action, nouvelles[0].auteurId, nouvelles[0].apres.locationMateriel], [1, 'CREATION', auteur(code).id, true], `${code} : entrée CREATION`);
        const fiche = await b.ok(b.appeler('get', `/contrats-recurrents/${res.body.id}`, undefined, b.par(code)));
        assert.equal(fiche.locationMateriel, true, `${code} : fiche`);
      }
      for (const [quoi, extra] of [['sans la clé', {}], ['fausse', { locationMateriel: false }], ['null', { locationMateriel: null }]]) {
        const { res, nouvelles } = await ecriture(() => creer(corpsAbonnement(extra)), 201, `création ${quoi}`);
        assert.deepEqual([res.body.locationMateriel, await caseEnBase(res.body.id), nouvelles[0].apres.locationMateriel], [false, false, false], `${quoi} : non coché`);
      }
      const registre = await b.ok(b.appeler('get', '/contrats-recurrents'));
      assert.ok(registre.every((c) => typeof c.locationMateriel === 'boolean'), 'le registre rend la case de chaque contrat');
      for (const code of AUTRES_TYPES) await b.refuse(() => creer(corpsAbonnement({ locationMateriel: true }), b.par(code)), 403, REFUS_BANC.garde, `création cochée par ${code}`);
      const parCle = await cle();
      await b.refuse(() => creer(corpsAbonnement({ locationMateriel: true }), parCle), 401, REFUS_BANC.session, 'création cochée par une clé d’intégration');
    });

    // Écarte : une case admise sur un autre type que l'abonnement (la base la refuserait en 500, ou une location financée la
    // porterait) ; une valeur convertie en booléen (« true », 1, « oui ») au lieu d'être refusée ; un refus qui écrirait.
    test('création : case cochée sur une maintenance ou une location financée refusée (400, « …ne concerne qu’un abonnement. ») ; valeur non booléenne refusée (400) pour chaque type ; case fausse admise hors abonnement ; rien d’écrit à chaque refus', async () => {
      await b.refuse(() => creer(corpsMaintenance({ locationMateriel: true })), 400, TEXTES.type, 'maintenance cochée');
      const locationCochee = await corpsLocationFinancee({ locationMateriel: true });
      await b.refuse(() => creer(locationCochee), 400, TEXTES.type, 'location financée cochée');
      for (const valeur of ['true', 'oui', 1, 0, '', {}, []]) {
        await b.refuse(() => creer(corpsAbonnement({ locationMateriel: valeur })), 400, TEXTES.valeur, `abonnement, ${JSON.stringify(valeur)}`);
        await b.refuse(() => creer(corpsMaintenance({ locationMateriel: valeur })), 400, TEXTES.valeur, `maintenance, ${JSON.stringify(valeur)}`);
        const location = await corpsLocationFinancee({ locationMateriel: valeur });
        await b.refuse(() => creer(location), 400, TEXTES.valeur, `location financée, ${JSON.stringify(valeur)}`);
      }
      const maintenance = await b.ok(creer(corpsMaintenance({ locationMateriel: false })), 201);
      const location = await b.ok(creer(await corpsLocationFinancee({ locationMateriel: false })), 201);
      assert.deepEqual([maintenance.locationMateriel, await caseEnBase(maintenance.id), location.locationMateriel, await caseEnBase(location.id)], [false, false, false, false], 'case fausse admise hors abonnement');
    });

    // ==================================================================================================================
    // Case à la modification.
    // ==================================================================================================================

    // Écarte : une case non modifiable ; une modification non journalisée ou sans avant ; une demande sans effet écrite (409
    // attendu) ; null lu autrement que « non » (cadrage : « absente ou null → false ») ; une valeur non booléenne convertie ; la
    // case posée sur une maintenance ou une location financée par la modification ; un autre compte admis.
    test('modification motivée : la case se coche puis se décoche (SA, AT), journalisée avant et après ; même valeur 409 « Le contrat est inchangé. » ; null décoche ; non booléenne 400 ; maintenance et location financée cochées 400 ; 403 aux autres comptes, 401 par une clé d’intégration ; rien d’écrit à chaque refus', async () => {
      const contrat = await b.ok(creer(corpsAbonnement()), 201);
      await caseModifiee(contrat.id, { locationMateriel: true }, true);
      await b.refuse(() => modifier(contrat.id, { locationMateriel: true, motif: MOTIF }), 409, TEXTES.inchange, 'déjà cochée');
      await caseModifiee(contrat.id, { locationMateriel: false }, false, 'AT');
      await b.refuse(() => modifier(contrat.id, { locationMateriel: false, motif: MOTIF }), 409, TEXTES.inchange, 'déjà décochée');
      await caseModifiee(contrat.id, { locationMateriel: true, libelle: `TEST Libellé changé K-6c ${b.suffixe()}` }, true, 'AT');
      await caseModifiee(contrat.id, { locationMateriel: null }, false);
      await b.refuse(() => modifier(contrat.id, { locationMateriel: true }), 400, 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.', 'sans motif');
      for (const valeur of ['true', 'oui', 1, 0, {}]) await b.refuse(() => modifier(contrat.id, { locationMateriel: valeur, motif: MOTIF }), 400, TEXTES.valeur, `valeur ${JSON.stringify(valeur)}`);
      for (const code of AUTRES_TYPES) await b.refuse(() => modifier(contrat.id, { locationMateriel: true, motif: MOTIF }, b.par(code)), 403, REFUS_BANC.garde, `modification par ${code}`);
      const parCle = await cle();
      await b.refuse(() => modifier(contrat.id, { locationMateriel: true, motif: MOTIF }, parCle), 401, REFUS_BANC.session, 'modification par une clé d’intégration');
      const maintenance = await b.ok(creer(corpsMaintenance()), 201);
      await b.refuse(() => modifier(maintenance.id, { locationMateriel: true, motif: MOTIF }), 400, TEXTES.type, 'maintenance cochée');
      await b.refuse(() => modifier(maintenance.id, { locationMateriel: false, motif: MOTIF }), 409, TEXTES.inchange, 'maintenance, case fausse renvoyée');
      const location = await b.ok(creer(await corpsLocationFinancee()), 201);
      await b.refuse(() => modifier(location.id, { locationMateriel: true, motif: MOTIF }), 400, TEXTES.type, 'location financée cochée');
      await b.refuse(() => modifier(location.id, { locationMateriel: 'oui', motif: MOTIF }), 400, TEXTES.valeur, 'location financée, valeur non booléenne');
      assert.deepEqual([await caseEnBase(maintenance.id), await caseEnBase(location.id)], [false, false], 'cases restées fausses');
    });

    // Abonnement non coché, une ligne d’article ; facture de janvier 2025. Écarte : une case modifiable par l'API après une
    // facture d'échéance (brouillon compris) ; une colonne oubliée par le déclencheur du contrat facturé (écriture directe admise) ;
    // une garde qui ne se lèverait pas après l'abandon du seul brouillon ; une garde qui figerait une écriture sans changement ; une
    // case lue à la création du contrat plutôt qu'à celle de la facture (le brouillon refait après l'abandon et la case cochée naît
    // en prestations).
    test('gel : après le brouillon d’une facture d’échéance, la case refusée par l’API (409, SA et AT, rien d’écrit) et par la base (déclencheur du contrat facturé) ; levé par l’abandon du seul brouillon (case cochée, journalisée) ; la facture refaite naît en prestations ; émise, de nouveau figée (API et base)', async () => {
      const contrat = await b.creerContrat({ lignes: [article('Compresseur')] });
      const brouillon = await b.facturer(contrat.id, '2025-01-01');
      assert.deepEqual(await naturesEnBase(brouillon.id), ['ARTICLE'], 'non coché : article');
      for (const code of ['SA', 'AT']) await b.refuse(() => modifier(contrat.id, { locationMateriel: true, motif: MOTIF }, b.par(code)), 409, TEXTES.contratFacture, `case après le brouillon, par ${code}`);
      const ecrire = (valeur) => b.essaiSql([['UPDATE "ContratRecurrent" SET "locationMateriel" = $2 WHERE "id" = $1', [contrat.id, valeur]]]);
      const erreur = await ecrire(true);
      assert.deepEqual([erreur?.code, erreur?.message], ['23514', BASE.contratFacture], `SQL après le brouillon : ${JSON.stringify(erreur)}`);
      assert.equal(await ecrire(false), null, 'SQL : la même valeur réécrite passe');
      await abandonner(brouillon.id);
      await caseModifiee(contrat.id, { locationMateriel: true }, true);
      const refaite = await b.facturer(contrat.id, '2025-01-01');
      assert.deepEqual(await naturesEnBase(refaite.id), ['PRESTATION'], 'facture refaite après la case cochée : prestation');
      await b.emise(refaite.id);
      assert.equal((await pieceEnBase(refaite.id)).categorieOperation, 'S', 'émise en S');
      await b.refuse(() => modifier(contrat.id, { locationMateriel: false, motif: MOTIF }), 409, TEXTES.contratFacture, 'case après la facture émise');
      const erreurEmise = await ecrire(false);
      assert.deepEqual([erreurEmise?.code, erreurEmise?.message], ['23514', BASE.contratFacture], `SQL après la facture émise : ${JSON.stringify(erreurEmise)}`);
      assert.equal(await caseEnBase(contrat.id), true, 'case figée');
    });

    // Écarte : une case modifiable sur un contrat résilié ou annulé (gardes existantes, que le lot reprend).
    test('gel : une résiliation notée et un contrat annulé figent aussi la case (409, rien d’écrit)', async () => {
      const resilie = await b.creerContrat({ dureeEngagementMois: 36, reconductionTacite: false, dateDebut: '01-02-2024', lignes: [article('Nacelle résiliée', '49.90', { dateDebut: '01-02-2024' })] });
      await b.ok(resilier(resilie.id));
      await b.refuse(() => modifier(resilie.id, { locationMateriel: true, motif: MOTIF }), 409, TEXTES.resiliationNotee, 'résiliation notée');
      const annule = await b.creerContrat({ lignes: [article('Nacelle annulée')] });
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      await b.refuse(() => modifier(annule.id, { locationMateriel: true, motif: MOTIF }), 409, TEXTES.terminal, 'contrat annulé');
      assert.deepEqual([await caseEnBase(resilie.id), await caseEnBase(annule.id)], [false, false]);
    });

    // Écarte : une case admise en base hors abonnement (CHECK absent ou trop large) ; un CHECK qui refuserait un abonnement.
    test('base : ContratRecurrent_location_materiel_check refuse la case vraie sur une maintenance et sur une location financée, l’admet sur un abonnement sans facture', async () => {
      const maintenance = await b.ok(creer(corpsMaintenance()), 201);
      const location = await b.ok(creer(await corpsLocationFinancee()), 201);
      const abonnement = await b.ok(creer(corpsAbonnement()), 201);
      const essai = (id) => b.essaiSql([['UPDATE "ContratRecurrent" SET "locationMateriel" = TRUE WHERE "id" = $1', [id]]]);
      for (const [quoi, id] of [['maintenance', maintenance.id], ['location financée', location.id]]) {
        const erreur = await essai(id);
        assert.deepEqual([erreur?.code, erreur?.constraint], ['23514', BASE.check], `${quoi} : ${JSON.stringify(erreur)}`);
      }
      assert.equal(await essai(abonnement.id), null, 'abonnement : admis');
    });

    // ==================================================================================================================
    // Factures d'un abonnement coché.
    // ==================================================================================================================

    // Deux lignes d'articles (49,90 € à 20 % et 10,05 € à 10 %), janvier 2025, sur un abonnement coché et sur un témoin non coché.
    // Montants identiques : 59,95 € HT ; TVA 9,98 + 1,01 = 10,99 € (10,05 × 10 % = 1,005, demi au-dessus) ; 70,94 € TTC. Écarte : un
    // montant changé par la case ; la TVA arrondie autrement (1,00 € au pair ou tronquée : 10,98 €). Coché : aperçu et brouillon en
    // PRESTATION, catégorie vide sur le brouillon (la proposition S suit des lignes), journal « …, location de matériel en propre
    // (lignes en prestation de services) », émission en S, produit au 706000 ; témoin : ARTICLE, B, 707000. Un abonnement coché aux
    // natures mêlées s'émet sans choix (proposition S), quand le même non coché est refusé à l'émission (RI-2/C). Le complément
    // (ligne d'article ajoutée dans la période facturée) naît aussi en prestation. Écarte : la nature de la ligne du contrat recopiée
    // (lignes ARTICLE, proposition B) ; une catégorie S posée sans changer les lignes (écritures au 707000) ; un aperçu qui
    // annoncerait des articles ; un complément oublié par la règle.
    test('facture d’échéance : abonnement coché aux lignes d’articles → aperçu et brouillon en PRESTATION, journal qui le dit, émis en S au 706000 ; témoin non coché en ARTICLE, B, 707000 ; mêmes montants (59,95 € HT, 10,99 € de TVA, 70,94 € TTC) ; natures mêlées cochées émises sans choix, non cochées refusées ; complément en PRESTATION', async () => {
      const lignes = () => [article('Nacelle', '49.90'), article('Transmetteur', '10.05', { tauxTva: '10' })];
      const location = await b.creerContrat({ locationMateriel: true, lignes: lignes() });
      const temoin = await b.creerContrat({ lignes: lignes() });
      const apercuLocation = await b.sansEcriture(() => b.apercu(location.id, '2025-01-01'), 200, 'aperçu coché');
      const apercuTemoin = await b.sansEcriture(() => b.apercu(temoin.id, '2025-01-01'), 200, 'aperçu témoin');
      assert.deepEqual(apercuLocation.lignes.map((l) => l.nature), ['PRESTATION', 'PRESTATION'], 'aperçu coché : prestations');
      assert.deepEqual(apercuTemoin.lignes.map((l) => l.nature), ['ARTICLE', 'ARTICLE'], 'aperçu témoin : articles');
      assert.deepEqual([apercuLocation.totalHt, apercuLocation.totalTva, apercuLocation.totalTtc], [59.95, 10.99, 70.94], 'aperçu coché : montants');
      assert.deepEqual([apercuTemoin.totalHt, apercuTemoin.totalTva, apercuTemoin.totalTtc], [59.95, 10.99, 70.94], 'aperçu témoin : mêmes montants');
      const fLocation = await b.facturer(location.id, '2025-01-01');
      const fTemoin = await b.facturer(temoin.id, '2025-01-01');
      for (const [quoi, f, ct, nature, suffixe] of [['coché', fLocation, location, 'PRESTATION', TEXTES.suffixeJournal], ['témoin', fTemoin, temoin, 'ARTICLE', '']]) {
        const enBase = await pieceEnBase(f.id);
        assert.deepEqual([enBase.statut, enBase.categorieOperation], ['BROUILLON', null], `${quoi} : brouillon, catégorie à la proposition`);
        assert.deepEqual(totaux(enBase), [5995n, 1099n, 7094n], `${quoi} : montants`);
        assert.deepEqual(await naturesEnBase(f.id), [nature, nature], `${quoi} : natures`);
        assert.deepEqual((await b.journalEnBase(f.id)).map((e) => [e.action, e.detail]), [['CREATION_BROUILLON', `Origine CONTRAT_RECURRENT, contrat ${ct.libelle}, échéance du 01-01-2025 au 31-01-2025${suffixe}`]], `${quoi} : journal`);
      }
      await b.emise(fLocation.id);
      await b.emise(fTemoin.id);
      assert.equal((await pieceEnBase(fLocation.id)).categorieOperation, 'S', 'coché : catégorie S copiée à l’émission');
      assert.equal((await pieceEnBase(fTemoin.id)).categorieOperation, 'B', 'témoin : catégorie B');
      assert.deepEqual(await ecrituresParCompte(fLocation.id), { '411000': '70.94', '445710': '-9.98', '445711': '-1.01', '706000': '-59.95' }, 'coché : produits au compte des prestations');
      assert.deepEqual(await ecrituresParCompte(fTemoin.id), { '411000': '70.94', '445710': '-9.98', '445711': '-1.01', '707000': '-59.95' }, 'témoin : produits au compte des articles');

      // Complément : ligne d'article ajoutée dans la période facturée.
      await b.ok(b.ajouterLigne(location.id, article('Remorque ajoutée', '20')), 201);
      const complement = await b.facturer(location.id, '2025-01-01');
      assert.deepEqual(await naturesEnBase(complement.id), ['PRESTATION'], 'complément : prestation');
      assert.deepEqual((await b.journalEnBase(complement.id))[0].detail, `Origine CONTRAT_RECURRENT, contrat ${location.libelle}, échéance du 01-01-2025 au 31-01-2025, facture complémentaire${TEXTES.suffixeJournal}`, 'complément : journal');

      // Natures mêlées : cochées, émises sans choix (S) ; non cochées, refusées à l'émission faute de catégorie.
      const melees = () => [article('Chariot', '15'), prestation('Mise en service', '5')];
      const mLocation = await b.creerContrat({ locationMateriel: true, lignes: melees() });
      const mTemoin = await b.creerContrat({ lignes: melees() });
      const bLocation = await b.facturer(mLocation.id, '2025-01-01');
      const bTemoin = await b.facturer(mTemoin.id, '2025-01-01');
      assert.deepEqual(await naturesEnBase(bLocation.id), ['PRESTATION', 'PRESTATION'], 'mêlées cochées : prestations');
      assert.deepEqual(await naturesEnBase(bTemoin.id), ['ARTICLE', 'PRESTATION'], 'mêlées témoin : natures du contrat');
      await b.emise(bLocation.id);
      assert.equal((await pieceEnBase(bLocation.id)).categorieOperation, 'S', 'mêlées cochées : émises en S');
      await b.refuse(() => b.emettre(bTemoin.id), 409, TEXTES.refusCategorieEmission, 'mêlées non cochées : émission sans catégorie');
    });

    // Écarte : un refus limité à B (M admis) ; un refus après écriture (référence enregistrée avec B) ; S ou null refusés (null est
    // la proposition, S ; cadrage B3) ; un refus étendu aux abonnements non cochés (QF-3 A y vaut toujours) ; une assistante
    // technique qui contournerait le refus ; une clé d'intégration admise ; un journal muet du choix admis.
    test('brouillon d’une facture d’un abonnement coché : B et M refusés (400, message de la location de matériel, rien d’écrit, même avec une référence), S et null admis et journalisés, par l’administration et l’assistante technique ; B et M admis sans la case ; 401 par une clé d’intégration ; émis en S que la catégorie soit choisie ou à la proposition', async () => {
      const location = await b.creerContrat({ locationMateriel: true, lignes: [article('Mini-pelle')] });
      const brouillon = await b.facturer(location.id, '2025-01-01');
      for (const categorieOperation of ['B', 'M']) {
        await b.refuse(() => b.modifierBrouillon(brouillon.id, { categorieOperation }), 400, TEXTES.categorie, `${categorieOperation} par SA`);
        await b.refuse(() => b.modifierBrouillon(brouillon.id, { categorieOperation, referenceAchat: `TEST BC K-6c ${b.suffixe()}` }), 400, TEXTES.categorie, `${categorieOperation} avec une référence`);
      }
      await b.ok(b.modifierBrouillon(brouillon.id, { categorieOperation: 'S' }));
      assert.equal((await pieceEnBase(brouillon.id)).categorieOperation, 'S', 'S admise');
      assert.equal((await b.journalEnBase(brouillon.id)).at(-1).detail, 'Catégorie d’opération : — → Prestation de services', 'journal : S choisie');
      await b.refuse(() => b.modifierBrouillon(brouillon.id, { categorieOperation: 'B' }), 400, TEXTES.categorie, 'B après S');
      await b.ok(b.modifierBrouillon(brouillon.id, { categorieOperation: null }));
      assert.equal((await pieceEnBase(brouillon.id)).categorieOperation, null, 'null admis : retour à la proposition');
      assert.equal((await b.journalEnBase(brouillon.id)).at(-1).detail, 'Catégorie d’opération : Prestation de services → —', 'journal : retour à la proposition');
      const parCle = await cle();
      await b.refuse(() => b.modifierBrouillon(brouillon.id, { categorieOperation: 'S' }, parCle), 401, REFUS_BANC.session, 'clé d’intégration');
      for (const code of AUTRES_TYPES) await b.refuse(() => b.modifierBrouillon(brouillon.id, { categorieOperation: 'S' }, b.par(code)), 403, REFUS_BANC.garde, `brouillon modifié par ${code}`);
      // Assistante technique, sur le brouillon de son poste.
      const locationAt = await b.creerContrat({ locationMateriel: true, auth: b.par('AT'), lignes: [article('Mini-pelle AT')] });
      const brouillonAt = await b.facturer(locationAt.id, '2025-01-01', { auth: b.par('AT') });
      for (const categorieOperation of ['B', 'M']) await b.refuse(() => b.modifierBrouillon(brouillonAt.id, { categorieOperation }, b.par('AT')), 400, TEXTES.categorie, `${categorieOperation} par AT`);
      await b.ok(b.modifierBrouillon(brouillonAt.id, { categorieOperation: 'S' }, b.par('AT')));
      assert.equal((await pieceEnBase(brouillonAt.id)).categorieOperation, 'S', 'S admise par AT');
      // Sans la case : B puis M admis (QF-3 A).
      const temoin = await b.creerContrat({ lignes: [article('Mini-pelle vendue')] });
      const brouillonTemoin = await b.facturer(temoin.id, '2025-01-01');
      await b.ok(b.modifierBrouillon(brouillonTemoin.id, { categorieOperation: 'M' }));
      await b.ok(b.modifierBrouillon(brouillonTemoin.id, { categorieOperation: 'B' }));
      assert.equal((await pieceEnBase(brouillonTemoin.id)).categorieOperation, 'B', 'non coché : B admise');
      // Émission : à la proposition (null) comme au choix S, la catégorie retenue est S.
      await b.emise(brouillon.id);
      await b.emise(brouillonAt.id, b.par('AT'));
      assert.deepEqual([(await pieceEnBase(brouillon.id)).categorieOperation, (await pieceEnBase(brouillonAt.id)).categorieOperation], ['S', 'S'], 'émises en S');
    });

    // Écarte : une garde de l'API seule (écriture directe admise) ; une garde qui ne verrait que la catégorie (rattachement d'une
    // facture B au contrat coché admis) ; une garde qui refuserait S ou null, ou toucherait un contrat non coché ; une garde étendue
    // aux avoirs (qui recopient la catégorie de leur facture) ; une émission qui retiendrait B.
    test('base : facture_categorie_location_materiel refuse B et M sur une facture d’un abonnement coché (mise à jour du brouillon ou de la pièce émise, insertion, rattachement d’une facture B au contrat), admet S et null, ne touche ni un contrat non coché ni un avoir ; l’avoir recopie S', async () => {
      const location = await b.creerContrat({ locationMateriel: true, lignes: [article('Plateforme')] });
      const temoin = await b.creerContrat({ lignes: [article('Plateforme vendue')] });
      const brouillon = await b.facturer(location.id, '2025-01-01');
      const brouillonTemoin = await b.facturer(temoin.id, '2025-01-01');
      const notre = (erreur, quoi) => assert.deepEqual([erreur?.code, erreur?.message], ['23514', BASE.categorie], `${quoi} : ${JSON.stringify(erreur)}`);
      const pasNotre = (erreur, quoi) => assert.notEqual(erreur?.message, BASE.categorie, `${quoi} : refusé par la garde de la location de matériel`);
      const majCategorie = (id, valeur) => b.essaiSql([['UPDATE "Facture" SET "categorieOperation" = $2 WHERE "id" = $1', [id, valeur]]]);
      for (const valeur of ['B', 'M']) notre(await majCategorie(brouillon.id, valeur), `brouillon coché, ${valeur}`);
      for (const valeur of ['S', null]) assert.equal(await majCategorie(brouillon.id, valeur), null, `brouillon coché, ${valeur} admis`);
      for (const valeur of ['B', 'M']) assert.equal(await majCategorie(brouillonTemoin.id, valeur), null, `brouillon non coché, ${valeur} admis`);
      // Insertion d'une copie du brouillon coché : B et M refusés par la garde (le premier des déclencheurs BEFORE, par son nom).
      const copie = (id, valeur, type = 'FACTURE') => b.essaiSql([[`INSERT INTO "Facture" SELECT (json_populate_record(NULL::"Facture",
        (to_jsonb(f) || jsonb_build_object('id', $2::text, 'categorieOperation', $3::text, 'type', $4::text))::json)).* FROM "Facture" f WHERE f."id" = $1`, [id, randomUUID(), valeur, type]]]);
      for (const valeur of ['B', 'M']) notre(await copie(brouillon.id, valeur), `insertion cochée, ${valeur}`);
      pasNotre(await copie(brouillon.id, 'S'), 'insertion cochée, S');
      pasNotre(await copie(brouillonTemoin.id, 'B'), 'insertion non cochée, B');
      pasNotre(await copie(brouillon.id, 'B', 'AVOIR'), 'insertion d’un avoir B rattaché au contrat coché');
      pasNotre(await b.essaiSql([['UPDATE "Facture" SET "type" = \'AVOIR\', "categorieOperation" = \'B\' WHERE "id" = $1', [brouillon.id]]]), 'brouillon passé en avoir B');
      // Rattachement au contrat coché d'une facture en B (brouillon non coché, B admise) : refusé ; au contrat non coché : pas par la garde.
      await b.ok(b.modifierBrouillon(brouillonTemoin.id, { categorieOperation: 'B' }));
      notre(await b.essaiSql([['UPDATE "Facture" SET "contratRecurrentId" = $2 WHERE "id" = $1', [brouillonTemoin.id, location.id]]]), 'facture B rattachée au contrat coché');
      // Pièce émise : B refusé, par la garde de la pièce figée (« Facture_immutabilite_origine_emise », dont le nom en
      // majuscule la fait passer avant celle de la location de matériel) ; la pièce reste en S. L'avoir recopie S, et la
      // garde de la location de matériel ne le vise pas.
      await b.emise(brouillon.id);
      assert.deepEqual(await majCategorie(brouillon.id, 'B'), { code: 'P0001', constraint: undefined, message: BASE.pieceFigee }, 'pièce émise cochée, B : refusé');
      assert.equal((await pieceEnBase(brouillon.id)).categorieOperation, 'S', 'pièce émise cochée : reste en S');
      const { avoir } = await b.ok(b.avoirTotal(brouillon.id));
      const avoirEnBase = await pieceEnBase(avoir.id);
      assert.deepEqual([avoirEnBase.type, avoirEnBase.categorieOperation], ['AVOIR', 'S'], 'l’avoir recopie S');
      pasNotre(await majCategorie(avoir.id, 'B'), 'avoir de la facture cochée, B');
    });

    // Écarte : une catégorie imposée calculée pour toute facture d'un contrat récurrent, pour un contrat non coché, pour une pièce
    // émise ou un avoir ; une clé absente (l'écran offrirait B et M) ; la liste paginée oubliée ; la liste de l'assistante.
    test('liste des factures : categorieImposee « S » pour le brouillon d’échéance et le brouillon de l’engagement restant d’un abonnement coché (liste complète, paginée, et assistante technique sur son brouillon) ; null pour un brouillon non coché, une facture hors affaire, une facture cochée émise et son avoir', async () => {
      const location = await b.creerContrat({ locationMateriel: true, lignes: [article('Échafaudage')] });
      const temoin = await b.creerContrat({ lignes: [article('Échafaudage vendu')] });
      const brouillon = await b.facturer(location.id, '2025-01-01');
      const brouillonTemoin = await b.facturer(temoin.id, '2025-01-01');
      const emise = await b.facturer(location.id, '2025-02-01');
      await b.emise(emise.id);
      const { avoir } = await b.ok(b.avoirTotal(emise.id));
      const horsAffaire = await b.factureHorsAffaire();
      const locationAt = await b.creerContrat({ locationMateriel: true, auth: b.par('AT'), lignes: [article('Échafaudage AT')] });
      const brouillonAt = await b.facturer(locationAt.id, '2025-01-01', { auth: b.par('AT') });
      const engagement = await b.creerContrat({ locationMateriel: true, dureeEngagementMois: 36, reconductionTacite: false, dateDebut: '01-02-2024', lignes: [article('Échafaudage engagé', '49.90', { dateDebut: '01-02-2024' })] });
      await b.ok(resilier(engagement.id));
      await b.emise((await b.facturer(engagement.id, '2025-06-01')).id);
      const { facture: brouillonEngagement } = await facturerEngagement(engagement.id);
      const attendus = [['brouillon coché', brouillon.id, 'S'], ['brouillon de l’engagement restant coché', brouillonEngagement.id, 'S'], ['brouillon non coché', brouillonTemoin.id, null],
        ['facture cochée émise', emise.id, null], ['avoir de la facture cochée', avoir.id, null], ['hors affaire', horsAffaire.id, null], ['brouillon coché de l’assistante', brouillonAt.id, 'S']];
      const liste = await b.sansEcriture(() => b.appeler('get', '/factures'), 200, 'liste');
      // Liste paginée : toutes les pages de 100 (plafond de la route), dans l'ordre d'émission.
      const page = { items: [] };
      for (let numero = 1; ; numero += 1) {
        const lue = await b.ok(b.appeler('get', `/factures?page=${numero}&pageSize=100`));
        page.items.push(...lue.items);
        if (page.items.length >= lue.total || lue.items.length === 0) break;
      }
      for (const [quoi, id, attendu] of attendus) {
        const lue = liste.find((f) => f.id === id);
        assert.ok(lue && Object.hasOwn(lue, 'categorieImposee'), `${quoi} : présent, clé categorieImposee`);
        assert.equal(lue.categorieImposee, attendu, `${quoi} : liste`);
        assert.equal(page.items.find((f) => f.id === id)?.categorieImposee, attendu, `${quoi} : liste paginée`);
      }
      const listeAt = await listeFactures(b.par('AT'));
      assert.equal(listeAt.find((f) => f.id === brouillonAt.id)?.categorieImposee, 'S', 'assistante : son brouillon coché');
      assert.ok(!listeAt.some((f) => f.id === brouillon.id), 'assistante : brouillon de l’administration hors de sa liste');
    });

    // ==================================================================================================================
    // Engagement restant et avertissement de la ligne d'article (P5).
    // ==================================================================================================================

    // Contrat de l'exemple E4 de contrats-recurrents-engagement-restant.test.mjs (début le 01-02-2024, 36 mois, terme le
    // 31-01-2027), ligne d'article de 49,90 € HT par mois, coché et témoin non coché ; résiliation reçue le 15-05-2025 à effet du
    // 15-06-2025, jusqu'au terme. Avertissements : RC-1 c seul pour la location, RC-1 c puis la ligne d'article pour le témoin (P5).
    // Facture de l'engagement restant : 15/30 × 49,90 = 24,95 € puis 19 mois × 49,90 = 948,10 €, soit 973,05 € HT pour les deux
    // (écarte un montant changé par la case ; juin compté entier : 998,00 € ; juin compté dès le 15, 16 jours : 974,71 €).
    // Coché : ligne PRESTATION, trace au journal avec la location de matériel, B et M refusés sur le brouillon, émise en S ;
    // témoin : ARTICLE, trace sans elle, émise en B. Écarte : la règle oubliée sur la voie de l'engagement restant
    // (engagementRestant.ts) ; l'avertissement de l'article gardé pour une location.
    test('engagement restant : abonnement coché aux lignes d’articles → résiliation sans l’avertissement de la ligne d’article, facture en PRESTATION, trace « …, location de matériel en propre… », B et M refusés, émise en S ; témoin non coché : avertissement, ARTICLE, émise en B ; 973,05 € HT pour les deux', async () => {
      const contrat = (locationMateriel, designation) => b.creerContrat({
        dureeEngagementMois: 36, reconductionTacite: false, dateDebut: '01-02-2024', ...(locationMateriel ? { locationMateriel: true } : {}),
        lignes: [b.ligne({ designation, nature: 'ARTICLE', prixUnitaireHt: '49.90', dateDebut: '01-02-2024' })],
      });
      const designations = { location: `TEST Nacelle louée ${b.suffixe()}`, temoin: `TEST Nacelle vendue ${b.suffixe()}` };
      const location = await contrat(true, designations.location);
      const temoin = await contrat(false, designations.temoin);
      const notee = await b.ok(resilier(location.id));
      const noteeTemoin = await b.ok(resilier(temoin.id));
      assert.deepEqual(notee.avertissements, [TEXTES.avertissementTerme('31-01-2027')], 'location : avertissement RC-1 c seul');
      assert.deepEqual(noteeTemoin.avertissements, [TEXTES.avertissementTerme('31-01-2027'), TEXTES.article], 'témoin : RC-1 c puis la ligne d’article');
      const resultats = {};
      for (const [cle, ct] of [['location', location], ['temoin', temoin]]) {
        const juin = await b.facturer(ct.id, '2025-06-01');
        await b.emise(juin.id);
        const { apercu, facture } = await facturerEngagement(ct.id);
        resultats[cle] = { juin, apercu, facture };
      }
      const nature = { location: 'PRESTATION', temoin: 'ARTICLE' };
      for (const cle of ['location', 'temoin']) {
        const { juin, apercu, facture } = resultats[cle];
        const ct = cle === 'location' ? location : temoin;
        assert.deepEqual(await naturesEnBase(juin.id), [nature[cle]], `${cle} : juin raccourci`);
        assert.equal(apercu.totalHt, 973.05, `${cle} : aperçu de l’engagement restant`);
        assert.equal(centimes((await pieceEnBase(facture.id)).totalHt), 97305n, `${cle} : 973,05 € HT`);
        assert.deepEqual(await naturesEnBase(facture.id), [nature[cle]], `${cle} : nature de la ligne de l’engagement restant`);
        const [creation] = await b.journalEnBase(facture.id);
        assert.deepEqual([creation.action, creation.detail], ['CREATION_BROUILLON',
          `Origine CONTRAT_RECURRENT, contrat ${ct.libelle}, engagement restant jusqu’au terme (31-01-2027), résiliation au 15-06-2025${cle === 'location' ? TEXTES.suffixeJournal : ''} ; « ${designations[cle]} » du 16-06-2025 au 31-01-2027 : 973,05 € HT`], `${cle} : trace`);
      }
      for (const categorieOperation of ['B', 'M']) await b.refuse(() => b.modifierBrouillon(resultats.location.facture.id, { categorieOperation }), 400, TEXTES.categorie, `engagement restant coché, ${categorieOperation}`);
      await b.emise(resultats.location.facture.id);
      await b.emise(resultats.temoin.facture.id);
      assert.deepEqual([(await pieceEnBase(resultats.location.facture.id)).categorieOperation, (await pieceEnBase(resultats.temoin.facture.id)).categorieOperation], ['S', 'B'], 'émises : S et B');
    });

    // La correction de la date d'effet (lot K-3a-4) rend aussi les avertissements de la date (avertissementsDeLaDateEffet) : même
    // règle. Écarte une règle limitée à la saisie de la résiliation.
    test('correction de la date d’effet d’une résiliation jusqu’au terme : sans l’avertissement de la ligne d’article pour une location de matériel, avec lui pour le témoin', async () => {
      const contrat = (locationMateriel) => b.creerContrat({
        dureeEngagementMois: 36, reconductionTacite: false, dateDebut: '01-02-2024', ...(locationMateriel ? { locationMateriel: true } : {}),
        lignes: [article('Nacelle corrigée', '49.90', { dateDebut: '01-02-2024' })],
      });
      for (const [locationMateriel, avecArticle] of [[true, false], [false, true]]) {
        const ct = await contrat(locationMateriel);
        await b.ok(resilier(ct.id));
        const corrigee = await b.ok(b.appeler('post', `/contrats-recurrents/${ct.id}/resiliation/correction`, { dateEffet: '20-06-2025', motif: 'TEST correction K-6c' }));
        assert.ok(Array.isArray(corrigee.avertissements), `avertissements rendus : ${JSON.stringify(corrigee)}`);
        assert.ok(corrigee.avertissements.includes(TEXTES.avertissementTerme('31-01-2027')), 'avertissement RC-1 c');
        assert.equal(corrigee.avertissements.includes(TEXTES.article), avecArticle, `location de matériel ${locationMateriel} : avertissement de la ligne d’article`);
      }
    });

    // ==================================================================================================================
    // Avoir de résiliation d'une facture d'un abonnement coché (test proposé par l'audit des montants de #1061).
    // ==================================================================================================================

    // Les lignes des factures d'un abonnement coché sont PRESTATION quand celles du contrat sont des articles : l'avoir de
    // résiliation (part après la date d'effet, lot K-3a-2b), qui lit aussi le contrat pour recalculer le dû, doit recopier la
    // nature des lignes de sa facture, et non celle des lignes du contrat ; sinon il créditerait les ventes d'articles,
    // absentes des écritures de la facture d'origine, et l'imputation comptable le refuserait (409). Abonnement trimestriel à
    // échoir, une ligne d'article de 49,90 € HT par mois à 20 %, coché et témoin non coché ; facture du premier trimestre 2025
    // émise : 149,70 € HT, 29,94 € de TVA, 179,64 € TTC ; résiliation reçue le 15-01-2025, à effet du 15-02-2025 (préavis d'un
    // mois) ; dû 49,90 × (1 + 15/28) = 76,632… → 76,63 € HT, TVA 15,33 € ; avoir 149,70 − 76,63 = 73,07 € HT, TVA
    // 29,94 − 15,33 = 14,61 €, 87,68 € TTC, pour les deux (la case ne change aucun montant). Coché : ligne PRESTATION, catégorie
    // S, écritures contre-passées au 706000 ; témoin : ARTICLE, B, 707000. Écarte : la nature de la ligne du contrat recopiée
    // par l'avoir de résiliation (refus 409 de l'imputation) ; une catégorie B sur l'avoir ; un aperçu qui annoncerait des
    // articles.
    test('avoir de résiliation d’une facture d’un abonnement coché : il recopie la nature PRESTATION des lignes de la facture (et non ARTICLE, celle du contrat), la catégorie S et le compte 706000 ; 73,07 € HT, 14,61 € de TVA, 87,68 € TTC, comme le témoin non coché en ARTICLE, B, 707000', async () => {
      const designations = { location: `TEST Nacelle louée avoir ${b.suffixe()}`, temoin: `TEST Nacelle vendue avoir ${b.suffixe()}` };
      const trimestriel = (locationMateriel, designation) => b.creerContrat({
        periodiciteFacturationMois: 3, ...(locationMateriel ? { locationMateriel: true } : {}),
        lignes: [b.ligne({ designation, nature: 'ARTICLE', prixUnitaireHt: '49.90' })],
      });
      const resultats = {};
      for (const [cle, locationMateriel] of [['location', true], ['temoin', false]]) {
        const ct = await trimestriel(locationMateriel, designations[cle]);
        const facture = await b.facturer(ct.id, '2025-01-01');
        await b.emise(facture.id);
        assert.deepEqual(totaux(await pieceEnBase(facture.id)), [14970n, 2994n, 17964n], `${cle} : facture du trimestre`);
        await b.ok(b.appeler('post', `/contrats-recurrents/${ct.id}/resiliation`, {
          initiative: 'CLIENT', nature: 'ORDINAIRE', motif: 'TEST résiliation avoir K-6c', canal: 'LETTRE_RECOMMANDEE', dateDemande: '15-01-2025', dateEffet: '15-02-2025',
        }));
        const apercu = await b.sansEcriture(() => b.appeler('get', `/factures/${facture.id}/avoir-resiliation`), 200, `${cle} : aperçu de l’avoir de résiliation`);
        const r = await b.ok(b.appeler('post', `/factures/${facture.id}/avoir-resiliation`, { totalTtcAttendu: apercu.totalTtc }), 201);
        resultats[cle] = { apercu, avoir: r.avoir };
      }
      const attendus = { location: ['PRESTATION', 'S', '706000'], temoin: ['ARTICLE', 'B', '707000'] };
      for (const cle of ['location', 'temoin']) {
        const { apercu, avoir } = resultats[cle];
        const [nature, categorie, produit] = attendus[cle];
        assert.deepEqual([apercu.totalHt, apercu.totalTva, apercu.totalTtc], [73.07, 14.61, 87.68], `${cle} : aperçu de l’avoir`);
        assert.deepEqual(apercu.lignes.map((l) => l.nature), [nature], `${cle} : nature de la ligne de l’aperçu`);
        const enBase = await pieceEnBase(avoir.id);
        assert.deepEqual([enBase.type, enBase.statut, enBase.categorieOperation], ['AVOIR', 'EMISE', categorie], `${cle} : avoir émis, catégorie recopiée`);
        assert.deepEqual(totaux(enBase), [7307n, 1461n, 8768n], `${cle} : 73,07 € HT, 14,61 € de TVA, 87,68 € TTC`);
        assert.deepEqual(await naturesEnBase(avoir.id), [nature], `${cle} : nature de la ligne de l’avoir`);
        assert.deepEqual(await ecrituresParCompte(avoir.id), { '411000': '-87.68', '445710': '14.61', [produit]: '73.07' }, `${cle} : écritures de l’avoir`);
      }
    });

    // ==================================================================================================================
    // Conversion d'un devis en abonnement (B1).
    // ==================================================================================================================

    // Devis signé portant un abonnement mensuel à échoir sans date annoncée, une ligne d'article de 100,00 € HT par mois ; conversion
    // au jour de la signature. Écarte : une case ignorée par la conversion (le contrat naîtrait non coché et la facture du jour la
    // figerait avant qu'on la coche : raison de B1) ; une valeur non booléenne admise ; un refus qui écrirait (contrat, conversion).
    test('conversion d’un devis en abonnement : locationMateriel vrai → contrat coché (réponse, base, journal CREATION), par l’administration et l’assistante technique ; faux, null ou absent → non coché ; non booléen refusé (400, rien d’écrit) ; la facture du jour naît en prestation de services', async () => {
      const devisSigne = async () => {
        const devis = await b.ok(b.appeler('post', '/devis', {
          clientId: b.client.id, objet: `TEST Devis K-6c ${b.suffixe()}`,
          lignes: [{ designation: 'TEST Pose du groupe K-6c', nature: 'MAIN_OEUVRE', quantite: 2, prixUnitaireHt: 45, tauxTva: 20 }],
          abonnement: {
            periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 0, tauxAugmentation: '0', dateDebutPrevue: null,
            lignes: [{ designation: 'TEST Groupe électrogène loué K-6c', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: '100', tauxTva: '20' }],
          },
        }), 201);
        await b.ok(b.appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST Signataire K-6c', confirme: true }), 201);
        return devis;
      };
      const convertir = (id, extra, auth = b.par('SA')) => b.appeler('post', `/devis/${id}/convertir`, { cible: 'ABONNEMENT', regimeConsommateur: false, dateDebut: fr(b.jour), ...extra }, auth);
      for (const valeur of ['true', 'oui', 1, {}]) {
        const devis = await devisSigne();
        await b.refuse(() => convertir(devis.id, { locationMateriel: valeur }), 400, TEXTES.valeur, `conversion, ${JSON.stringify(valeur)}`);
      }
      const coches = [];
      for (const code of ['SA', 'AT']) {
        const devis = await devisSigne();
        const contrat = await b.ok(convertir(devis.id, { locationMateriel: true }, b.par(code)), 201);
        assert.deepEqual([contrat.type, contrat.locationMateriel, await caseEnBase(contrat.id)], ['ABONNEMENT', true, true], `${code} : contrat coché`);
        const [creation] = await journalContrat(contrat.id);
        assert.deepEqual([creation.action, creation.apres.locationMateriel], ['CREATION', true], `${code} : journal CREATION`);
        coches.push(contrat);
      }
      for (const [quoi, extra] of [['faux', { locationMateriel: false }], ['null', { locationMateriel: null }], ['absent', {}]]) {
        const devis = await devisSigne();
        const contrat = await b.ok(convertir(devis.id, extra), 201);
        assert.deepEqual([contrat.locationMateriel, await caseEnBase(contrat.id)], [false, false], `${quoi} : non coché`);
      }
      // Facture de la première période (début au jour de la signature) : ligne d'article du devis facturée en prestation.
      const [contrat] = coches;
      const { periodes } = await b.echeancier(contrat.id);
      const facture = await b.facturer(contrat.id, periodes[0].debut);
      assert.deepEqual(await naturesEnBase(facture.id), ['PRESTATION'], 'facture du jour : prestation');
      assert.ok((await b.journalEnBase(facture.id))[0].detail.endsWith(TEXTES.suffixeJournal), 'journal de la facture du jour');
    });
  });
}
