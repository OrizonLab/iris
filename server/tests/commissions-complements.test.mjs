// Lot (i), sous-lot I-2b-2b : compléments des affaires tardives et refus du premier arrêté, côté serveur (cadrage d'I-2b,
// version 3, § 3.10, #1080, commentaire 8145394636 ; version 4, § 1, commentaire 8149529018 ; choix de mise en œuvre 1 à 12 du
// sous-lot, choix par défaut, à confirmer ; consigne de Claude Code du 28-12-2026 au rédacteur des tests, commit de code cc18ed46).
//
// Décisions appliquées :
//  - réponse de Nelson du 27-12-2026 à Q-I-4, « Arrêté, puis complément ou correction » : une affaire tardive (jamais comptée,
//    fait générateur inchangé, entre les dates figées d'un mois arrêté ou dans un mois antérieur au premier arrêté) est payée au
//    premier mois ouvert par un complément cumulatif de son mois d'origine k :
//      Cₖ = max(0 ; arrondi(recalcul de k, commission et primes, hors compléments et régularisations, sur ses données figées avec
//      toutes ses affaires tardives connues) − montant calculé arrêté de k − compléments déjà figés pour k)
//    jamais négatif, dû au commercial parti, figé à l'arrêté qui le paie avec ses affaires (règles 2, 5 et 9 du corps de #1080,
//    Q-I-11) ; réserve 2 du lot, R-I2-4, R-I2b-2 ;
//  - R-1100-2 c de l'avis de l'expert-comptable sur #1100 : le recalcul relit les affaires arrêtées sur leurs bases figées,
//    avoirs compris, sans déduire à nouveau un avoir émis depuis ;
//  - R-1102-1 de l'avis sur #1102 (choix 4) : mois réputé arrêté, mois d'origine et premier jour selon la coupure figée du premier
//    arrêté, et non la coupure du jour ; montant arrêté nul (choix 3) ;
//  - réponse de Nelson du 28-12-2026 à R-1102-2, « Refuser ce premier arrêté », lecture consignée sur #1080 (commentaire
//    8151612621 ; choix 8) : sans arrêté, le premier arrêté est refusé (409, sans écriture) tant qu'un mois plus ancien a une
//    affaire (fait générateur dans ce mois, avec ou sans montant) ou une prime de suivi marquée ; le refus nomme le mois le plus
//    ancien, selon la coupure du jour ; « on arrête alors depuis ce mois-là, et rien ne se perd » ;
//  - choix par défaut du sous-lot, à confirmer : recalcul (choix 1), versions et objectifs du recalcul (choix 2), montant arrêté
//    (choix 3), affaire tardive sans montant listée et figée (choix 5), complément nul figé (choix 6), montant dû (choix 7),
//    lecture (choix 9), base (choix 10), date de fin du contrat du jour (choix 11), mention d'un mois réputé arrêté (choix 12).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles (POST et GET /api/commissions/arretes, GET /api/commissions,
// GET /api/commissions/mes-commissions, PUT /api/commerciaux/:id/prime-mensuelle, POST /api/commissions/regularisations,
// PUT /api/plans-commerciaux/reglages, PUT /api/parametres) et du SQL direct sur une base PostgreSQL jetable propre au fichier :
// chaque refus avec son statut, son texte exact et sans aucune écriture (empreinte de toute la base) ; chaque complément calculé à
// la main dans le commentaire du test, avec la lecture qu'il écarte ; ce que l'arrêté fige en base, en décimal exact ; la base qui
// refuse modification, suppression, vidage et insertions hors des règles du choix 10.
//
// Ordre : les arrêtés se suivent et ne s'annulent jamais ; les tests forment un scénario joué dans l'ordre, à la commande, sans
// jour de coupure (mois civils), sauf mention : refus du premier arrêté puis octobre 2024 (premier arrêté) ; novembre 2024 (paie
// une affaire tardive d'un mois réputé arrêté) ; décembre 2024 ; janvier 2025 (paie les affaires tardives de décembre et de
// novembre) ; février 2025 (second complément de décembre) ; puis la base. Mois de 2024 et 2025 : toujours terminés.
//
// Données : comme commissions-arrete.test.mjs, les pièces datées (signature d'un devis, première clôture, facture, avoir, achat,
// pointage, version et attribution d'un plan) sont posées en SQL direct, en mode réplica (SET LOCAL session_replication_role), à
// des jours passés que l'API n'écrit pas.
//
// Fichier propre au lot, avec sa base jetable copiée du modèle migré (aides/base-modele.mjs). Sans TEST_DATABASE_URL, il
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Sous-lot I-2b-2b : compléments des affaires tardives et refus du premier arrêté (R-1102-2, complément cumulatif, bases figées, mois réputé arrêté, affaires sans montant, perte, montant dû, figement, lecture du commercial, figé en base)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts : textes du code du lot (commissions/arreteRoutes.ts, arretes.ts, migration 20261228160000) et des gardes
// existantes (utilisateurs/equipes.ts, migrations 20261019120000 et 20261228120000).
const REFUS = {
  // R-1102-2 (arreteRoutes.ts, refusPremierArrete) : mois nommé en MM-AAAA.
  // Sous-lot I-4b-1 : le refus nomme aussi un contrat signé d'un commercial (arreteRoutes.ts, refusPremierArrete).
  premierArrete: (mmaaaa) => `Le premier arrêté part du mois le plus ancien qui a une affaire, un contrat signé d'un commercial ou une prime de suivi marquée : arrêtez d'abord le mois ${mmaaaa}.`,
  primeArretee: 'Ce mois de commission est arrêté, ou réputé arrêté : sa prime de suivi ne se modifie plus.',
};
// Choix 12 : mention d'un mois réputé arrêté.
const MENTION_REPUTE = 'Mois antérieur au premier arrêté des commissions : réputé arrêté, sans relevé. Les affaires dont le fait générateur y tombe sont reprises au premier mois ouvert, dans un complément calculé pour ce mois.';
const MESSAGE_BASE = {
  modification: 'Un arrêté des commissions ne se modifie pas.',
  suppression: 'Un arrêté des commissions ne se supprime pas.',
  vidage: 'Vidage de « ComplementCommission » interdit',
  complementHorsArrete: 'Un complément se fige sur un relevé de l\'arrêté qui le paie, pour un mois d\'origine antérieur.',
  ligneHorsArrete: 'Une affaire tardive se fige sur un relevé de l\'arrêté qui la paie, avec un mois d\'origine antérieur.',
  ligneSansComplement: 'Une affaire tardive figée a le complément de son mois d\'origine sur le même relevé.',
};
// Barèmes des versions (tranches d'I-1a : plafond en euros, null pour la dernière ; taux en %).
const PROGRESSIF = [{ plafond: 10000, taux: 5 }, { plafond: null, taux: 8 }];
const PAR_PALIER = [{ plafond: 5000, taux: 4 }, { plafond: null, taux: 10 }];
const PLAT = (taux) => [{ plafond: null, taux }];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const proche = (obtenu, attendu, quoi) => assert.ok(typeof obtenu === 'number' && Math.abs(obtenu - attendu) < 1e-9, `${quoi} : ${obtenu} au lieu de ${attendu}`);
// Montant au format français des pièces (factures/metier.ts, formatMontantFacture) : séparateur des milliers, virgule, deux décimales.
const euros = (n) => `${Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const parJourPuisNom = (a, b) => (a.jourFaitGenerateur === b.jourFaitGenerateur ? (a.chantier < b.chantier ? -1 : 1) : (a.jourFaitGenerateur < b.jourFaitGenerateur ? -1 : 1));

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_i2b2b_compl_${randomBytes(6).toString('hex')}`;
    const maintenancePg = new URL(source);
    maintenancePg.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenancePg.toString() });
    let baseCreee = false;
    let sql = null;

    let request; let app; let prisma; let appPrisma; let jwt; let serveur;
    let secours = { id: '', name: '', email: '' };
    let clientId = ''; let clientNom = ''; let categorieId = ''; let fournisseurId = ''; let intervenantId = '';
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    let rang = 0;
    const suffixe = () => `${Date.now()}${String((rang += 1)).padStart(4, '0')}`;
    const comptes = {};
    const auth = (cle) => comptes[cle].auth;
    const sa = () => auth('SA');

    const creerCompte = async (role, libelle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `i2b2b.${libelle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${s}@iris.test`, name: `TEST ${libelle} ${s}`, role, ...extra } });
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    const nouveauCommercial = (libelle, extra = {}) => creerCompte('COMMERCIAL', libelle, extra);

    // --- Appels ---
    const appeler = (methode, chemin, corps, en = sa()) => {
      const requete = request(app)[methode](`/api${chemin}`);
      if (en) requete.set(en);
      return methode === 'get' || methode === 'delete' ? requete : requete.send(corps ?? {});
    };
    const ok = async (reponse, statut = 200) => {
      const res = await reponse;
      assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${res.status} ${JSON.stringify(res.body)}`);
      return res.body;
    };
    const arreter = (mois, en = sa()) => appeler('post', '/commissions/arretes', { mois }, en);
    const calcul = (mois, en = sa()) => ok(appeler('get', `/commissions?mois=${encodeURIComponent(mois)}`, undefined, en));
    const lireMes = (mois, en) => ok(appeler('get', `/commissions/mes-commissions?mois=${encodeURIComponent(mois)}`, undefined, en));
    const duCommercial = (corps, compte) => corps.commerciaux.find((c) => c.commercial.id === compte.id);
    const de = (corps, compte) => {
      const ligne = duCommercial(corps, compte);
      assert.ok(ligne, `${compte.name} : compte calculé en ${corps.mois}`);
      return ligne;
    };
    const regler = (faitGenerateur, jourCoupure = null) => ok(appeler('put', '/plans-commerciaux/reglages', { faitGenerateur, jourCoupure }));
    const marquer = (compte, periode, suiviAdministratif = true, en = auth('AD')) => appeler('put', `/commerciaux/${compte.id}/prime-mensuelle`, { periode, suiviAdministratif }, en);
    const margeActive = (active) => ok(appeler('put', '/parametres', { margeCommercialeActive: active }));

    // --- État de la base ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await sql.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`)).rows.map((t) => t.tablename);
        assert.ok(['ArreteCommission', 'ReleveCommission', 'LigneArreteCommission', 'ComplementCommission', 'PrimeMensuelleCommercial', 'JournalAdministration', 'User'].every((t) => tables.includes(t)) && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await sql.query(requeteEmpreinte)).rows.map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]).sort();
    const sansEcriture = async (appel, statut, message, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      if (message !== undefined) assert.equal(res.body.error, message, quoi);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };
    const idsJournal = async () => new Set((await sql.query('SELECT "id" FROM "JournalAdministration"')).rows.map((r) => r.id));
    const nouvellesEntrees = async (avant) => (await sql.query(`SELECT "id", "type", "action", "cibleId", "detail" FROM "JournalAdministration" ORDER BY "createdAt", "id"`)).rows
      .filter((e) => !avant.has(e.id)).map(({ id, ...reste }) => reste);
    const nombreArretes = async () => (await sql.query('SELECT count(*)::int AS n FROM "ArreteCommission"')).rows[0].n;
    const arreteDe = async (mois) => (await sql.query('SELECT "id" FROM "ArreteCommission" WHERE "mois" = $1', [mois])).rows[0]?.id;
    const releveDe = async (mois, compte) => (await sql.query(`SELECT r."id", r."montantDu"::text AS du, r."totalExact"::numeric::float8 AS exact, r."totalComplements"::text AS complements, r."totalRegularisations"::text AS regularisations
      FROM "ReleveCommission" r JOIN "ArreteCommission" a ON a."id" = r."arreteId" WHERE a."mois" = $1 AND r."commercialId" = $2`, [mois, compte.id])).rows[0];
    // Compléments figés par l'arrêté d'un mois : [commercial, mois d'origine, statut, recalcul exact sans zéros de droite, montant
    // arrêté, compléments antérieurs, montant] (colonnes décimales lues en texte : aucune conversion binaire).
    const complementsFiges = async (mois) => (await sql.query(`SELECT r."commercialId", c."moisOrigine", c."statutOrigine", trim_scale(c."recalculExact")::text AS recalcul,
      c."montantArreteOrigine"::text AS arrete, c."complementsAnterieurs"::text AS anterieurs, c."montant"::text AS montant
      FROM "ComplementCommission" c JOIN "ReleveCommission" r ON r."id" = c."releveId" JOIN "ArreteCommission" a ON a."id" = r."arreteId" WHERE a."mois" = $1 ORDER BY r."commercialNom", c."moisOrigine"`, [mois])).rows
      .map((c) => [c.commercialId, c.moisOrigine, c.statutOrigine, c.recalcul, c.arrete, c.anterieurs, c.montant]);
    // Lignes figées d'un chantier : source, mois d'origine, relevé (commercial et mois de l'arrêté), part, motif, montant par
    // différence, version.
    const ligneFigee = async (chantier) => (await sql.query(`SELECT l."source", l."moisOrigine", r."commercialId", a."mois", l."part"::numeric::float8 AS part, l."motifSansMontant" AS motif,
      l."montantParDifference"::numeric::float8 AS difference, l."versionId" FROM "LigneArreteCommission" l JOIN "ReleveCommission" r ON r."id" = l."releveId" JOIN "ArreteCommission" a ON a."id" = r."arreteId"
      WHERE l."chantierId" = $1`, [chantier.id])).rows;

    // --- Écritures en mode réplica (déclencheurs muets : pièces enregistrées à des jours passés) ---
    const enReplica = async (...requetes) => {
      await sql.query('BEGIN');
      try {
        await sql.query('SET LOCAL session_replication_role = replica');
        for (const [texte, params] of requetes) await sql.query(texte, params ?? []);
        await sql.query('COMMIT');
      } catch (erreur) {
        await sql.query('ROLLBACK');
        throw erreur;
      }
    };
    // Requêtes SQL tentées dans une transaction (en mode réplica sur demande, pour éprouver une contrainte seule, sans les
    // déclencheurs) ; annulée, sauf `valider` (COMMIT, qui joue les contrôles différés). Rend l'erreur, ou null si la base l'admet.
    const essai = async (requetes, { replica = false, valider = false } = {}) => {
      await sql.query('BEGIN');
      try {
        if (replica) await sql.query('SET LOCAL session_replication_role = replica');
        for (const [texte, params] of requetes) await sql.query(texte, params ?? []);
        if (valider) await sql.query('COMMIT');
        return null;
      } catch (erreur) {
        return { code: erreur.code, message: erreur.message, contrainte: erreur.constraint };
      } finally {
        // Sans transaction en cours (COMMIT passé ou refusé), PostgreSQL n'émet qu'un avertissement.
        await sql.query('ROLLBACK').catch(() => {});
      }
    };
    // Plans (structure d'I-1a) : un plan, ses versions datées, l'attribution datée d'un commercial.
    const poserPlan = async (nom = `TEST Plan I2b2b ${suffixe()}`) => {
      const id = randomUUID();
      await enReplica([`INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())`, [id, nom, secours.id]]);
      return { id, nom };
    };
    const poserVersion = async (planId, jour, contenu = {}) => {
      const c = { baremeStandard: [], baremeReduit: [], objectifCaMensuel: 0, primeObjectifCa: 0, objectifMargeMensuel: 0, primeObjectifMarge: 0, primeSuiviAdministratif: 0, ...contenu };
      const id = randomUUID();
      await enReplica([
        `INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa", "objectifMargeMensuel", "primeObjectifMarge", "primeSuiviAdministratif", "createdById")
         VALUES ($1, $2, $3::date, $4::jsonb, $5::jsonb, $6::numeric, $7::numeric, $8::numeric, $9::numeric, $10::numeric, $11)`,
        [id, planId, jour, JSON.stringify(c.baremeStandard), JSON.stringify(c.baremeReduit), String(c.objectifCaMensuel), String(c.primeObjectifCa), String(c.objectifMargeMensuel), String(c.primeObjectifMarge), String(c.primeSuiviAdministratif), secours.id],
      ]);
      return id;
    };
    const poserAttribution = async (commercialId, planId, jour) => {
      await enReplica([`INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, $4::date, $5)`, [randomUUID(), commercialId, planId, jour, secours.id]]);
    };
    const planDe = async (compte, versions, { depuis = '2024-01-01' } = {}) => {
      const plan = await poserPlan();
      const ids = [];
      for (const [jour, contenu] of versions) ids.push(await poserVersion(plan.id, jour, contenu));
      if (compte) await poserAttribution(compte.id, plan.id, depuis);
      // Version lue par l'API ({ id, dateEffet, plan }) de chaque version, dans l'ordre donné.
      return { ...plan, versions: ids, lues: ids.map((id, i) => ({ id, dateEffet: versions[i][0], plan: { id: plan.id, nom: plan.nom } })) };
    };
    // Affaire : chantier du commercial ; avec `signeLe` (instant), le devis signé (au total HT donné) converti en ce chantier ;
    // sans devis : repli de la commande sur la fin des travaux, base marge (vendu − achats − heures) ; `achats` : [[jour, montant HT]] ;
    // `heures` : [[jour, heures, taux horaire]].
    const poserAffaire = async ({
      commercial, nom = 'Affaire', signeLe = null, totalHt = 0, vendu = totalHt, statut = 'EN_COURS', premiereCloture = null,
      creeLe = '2024-01-15T09:00:00.000Z', achats = [], heures = [],
    }) => {
      const s = suffixe();
      const chantier = { id: randomUUID(), nom: `TEST I2b2b ${nom} ${s}`, devis: null };
      const requetes = [[
        `INSERT INTO "Chantier" ("id", "nom", "client", "clientId", "dateDebut", "dateFin", "premiereClotureLe", "statut", "budgetGlobalVendu", "baremeReduit", "commercialId", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, '2024-01-02T00:00:00.000Z'::timestamp, $5::timestamp, $6::date, $7, $8::numeric, false, $9, $10::timestamp, now())`,
        [chantier.id, chantier.nom, clientNom, clientId, premiereCloture, premiereCloture, statut, String(vendu), commercial.id, creeLe],
      ]];
      if (signeLe) {
        chantier.devis = { id: randomUUID(), dossierId: randomUUID(), numero: `TEST-D-I2B2B-${s}`, version: 1 };
        requetes.push(
          [`INSERT INTO "Devis" ("id", "dossierId", "numero", "version", "clientId", "objet", "statut", "totalHt", "totalTva", "totalTtc", "commercialId", "updatedAt")
            VALUES ($1, $2, $3, 1, $4, $5, 'ACCEPTE', $6::numeric, round($6::numeric * 0.2, 2), round($6::numeric * 1.2, 2), $7, now())`,
          [chantier.devis.id, chantier.devis.dossierId, chantier.devis.numero, clientId, `TEST Devis I2b2b ${s}`, String(totalHt), commercial.id]],
          [`INSERT INTO "DevisSignature" ("id", "devisId", "enregistreParId", "signataire", "empreinte", "signeLe", "fuseauHoraire") VALUES ($1, $2, $3, 'TEST Signataire I2b2b', $4, $5::timestamp, 'Europe/Paris')`,
            [randomUUID(), chantier.devis.id, secours.id, `empreinte-i2b2b-${s}`, signeLe]],
          [`INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang") VALUES ($1, $2, $3, 'CHANTIER', $4, 1)`,
            [randomUUID(), chantier.devis.id, chantier.devis.dossierId, chantier.id]],
        );
      }
      for (const [jour, montant] of achats) {
        requetes.push([`INSERT INTO "AchatReel" ("id", "chantierId", "categorieId", "fournisseurId", "createdById", "date", "description", "montantHT", "updatedAt", "updatedById")
          VALUES ($1, $2, $3, $4, $5, $6::timestamp, 'TEST achat I2b2b', $7::numeric, now(), $5)`, [randomUUID(), chantier.id, categorieId, fournisseurId, secours.id, `${jour}T00:00:00.000Z`, String(montant)]]);
      }
      for (const [jour, nbr, taux] of heures) {
        requetes.push([`INSERT INTO "PointageHeure" ("id", "date", "intervenantId", "chantierId", "nbrHeures", "tauxHoraireApplique", "createdById", "updatedById", "updatedAt")
          VALUES ($1, $2::timestamp, $3, $4, $5::numeric, $6::numeric, $7, $7, now())`, [randomUUID(), `${jour}T00:00:00.000Z`, intervenantId, chantier.id, String(nbr), String(taux), secours.id]]);
      }
      await enReplica(...requetes);
      return chantier;
    };
    // Affaire signée (fait générateur « commande ») au jour donné, devis au total HT donné.
    const signee = (commercial, nom, jour, totalHt) => poserAffaire({ commercial, nom, signeLe: `${jour}T09:00:00.000Z`, totalHt });
    const poserFacture = async ({ chantierId, jour, ht, ttc }) => {
      const id = randomUUID();
      await enReplica([
        `INSERT INTO "Facture" ("id", "numero", "annee", "clientId", "clientRaisonSociale", "statut", "type", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc", "origine", "chantierId", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, 'EMISE', 'FACTURE', $6::timestamp, $6::timestamp, $7::numeric, $8::numeric - $7::numeric, $8::numeric, 'CHANTIER', $9, now())`,
        [id, `TEST-F-I2B2B-${suffixe()}`, Number(jour.slice(0, 4)), clientId, clientNom, `${jour}T00:00:00.000Z`, String(ht), String(ttc), chantierId],
      ]);
      return { id, chantierId };
    };
    const poserAvoir = async (facture, { jour, ht, ttc }) => {
      const id = randomUUID();
      await enReplica([
        `INSERT INTO "Facture" ("id", "numero", "annee", "clientId", "clientRaisonSociale", "statut", "type", "factureOrigineId", "estAvoirAnnulation", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc", "origine", "chantierId", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, 'EMISE', 'AVOIR', $6, false, $7::timestamp, $7::timestamp, $8::numeric, $9::numeric - $8::numeric, $9::numeric, 'CHANTIER', $10, now())`,
        [id, `TEST-A-I2B2B-${suffixe()}`, Number(jour.slice(0, 4)), clientId, clientNom, facture.id, `${jour}T00:00:00.000Z`, String(ht), String(ttc), facture.chantierId],
      ]);
      return { id };
    };

    // Ligne d'affaire attendue (forme de la lecture, calcul.ts et releve.ts) : affaire signée, base CA.
    const ligneCA = (chantier, jour, base, version, montantIndicatif) => ({
      chantierId: chantier.id, chantier: chantier.nom, devis: { id: chantier.devis.id, numero: chantier.devis.numero, version: 1 }, faitGenerateur: 'COMMANDE',
      jourFaitGenerateur: jour, jourPlan: jour, nature: 'CA', base, avoirsPartielsHt: 0, chiffreAffaires: base, bareme: 'STANDARD',
      detailBase: { vendu: base, avoirs: [], depenses: null, marge: null }, version, montantIndicatif,
    });
    // Complément lu, ramené à ses valeurs : [mois d'origine, statut, recalcul exact, montant arrêté, compléments antérieurs,
    // montant, [affaire, part] des lignes, [affaire, motif, montant par différence] des affaires sans montant].
    const valeurs = (k) => [k.moisOrigine, k.statutOrigine, k.recalculExact, k.montantArreteOrigine, k.complementsAnterieurs, k.montant,
      k.lignes.map((l) => [l.chantierId, l.montantIndicatif]), k.sansMontant.map((l) => [l.chantierId, l.motif, l.montantParDifference])];

    // Lecture indicative d'un commercial, mise dans la forme attendue du relevé figé (releve.ts) : lignes triées par jour du fait
    // générateur puis par nom (y compris celles des compléments), versions triées par identifiant, affaires tardives figées (liste
    // vide au relevé), régularisations figées.
    const versionsTriees = (versions) => [...versions].sort((a, b) => (a.version.id < b.version.id ? -1 : 1));
    const triees = (lignes) => [...lignes].sort(parJourPuisNom);
    const commeFige = (c) => ({
      ...c, lignes: triees(c.lignes), sansMontant: triees(c.sansMontant), tardives: [], versions: versionsTriees(c.versions),
      complements: c.complements.map((k) => ({ ...k, lignes: triees(k.lignes), sansMontant: triees(k.sansMontant) })),
      regularisations: c.regularisations.map((r) => ({ ...r, figee: true })),
    });
    // Relevé figé ramené à la forme indicative : sans les tranches copiées par version, ni l'auteur et la date du marquage.
    const sansCopies = (c) => {
      const { marquageSuivi: _marquage, ...objectifs } = c.objectifs;
      return { ...c, objectifs, versions: versionsTriees(c.versions.map(({ baremeStandard: _s, baremeReduit: _r, ...reste }) => reste)) };
    };
    // Lecture figée d'un mois = lecture indicative faite juste avant l'arrêté, commercial par commercial.
    const figeCommeIndicatif = (fige, indicatif) => {
      assert.equal(fige.statut, 'ARRETE');
      assert.deepEqual(fige.commerciaux.map((c) => c.commercial.id).sort(), indicatif.commerciaux.map((c) => c.commercial.id).sort(), 'mêmes comptes');
      for (const c of indicatif.commerciaux) assert.deepEqual(sansCopies(duCommercial(fige, c.commercial)), commeFige(c), `${c.commercial.name} : relevé figé = lecture indicative`);
    };

    // Scénario partagé entre les tests (ordre du fichier).
    const s = {};

    before(async () => {
      assert.ok(['127.0.0.1', 'localhost'].includes(source.hostname), 'seul un PostgreSQL local est autorisé');
      assert.notEqual(source.pathname.slice(1), nomBase);
      await administrationPg.connect();
      await creerBaseMigree(administrationPg, nomBase);
      baseCreee = true;
      process.env.DATABASE_URL = cible.toString();
      process.env.NODE_ENV = 'test';
      process.env.JWT_SECRET = 'secret-de-test-uniquement';
      process.env.BREAK_GLASS_EMAIL = 'secours@iris.test';
      process.env.BREAK_GLASS_TOKEN = 'jeton-de-secours-de-test-au-moins-32-caracteres';
      process.env.SUPERADMIN_EMAILS = 'secours@iris.test';
      request = (await import('supertest')).default;
      serveur = await import('../dist/index.js');
      app = serveur.app;
      appPrisma = serveur.prisma;
      delete process.env.AZURE_TENANT_ID;
      delete process.env.AZURE_CLIENT_ID;
      const { PrismaClient } = await import('@prisma/client');
      prisma = new PrismaClient({ datasources: { db: { url: cible.toString() } } });
      jwt = (await import('jsonwebtoken')).default;
      sql = new pg.Client({ connectionString: cible.toString(), application_name: 'iris-test-commissions-complements' });
      await sql.connect();
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, email: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      comptes.SA = { ...secours, auth: entete(jwt.sign({ id: secours.id }, process.env.JWT_SECRET)) };
      comptes.AD = await creerCompte('ADMIN', 'AD');
      for (const [cle, role] of [['DIR', 'DIRECTEUR'], ['COM', 'COMMERCIAL']]) comptes[cle] = await creerCompte(role, cle);
      clientId = randomUUID(); clientNom = `TEST Client compléments ${suffixe()}`;
      categorieId = randomUUID(); fournisseurId = randomUUID(); intervenantId = randomUUID();
      await enReplica(
        [`INSERT INTO "Client" ("id", "raisonSociale", "updatedAt") VALUES ($1, $2, now())`, [clientId, clientNom]],
        [`INSERT INTO "Categorie" ("id", "nom") VALUES ($1, $2)`, [categorieId, `TEST Catégorie I2b2b ${suffixe()}`]],
        [`INSERT INTO "Fournisseur" ("id", "nom", "updatedAt") VALUES ($1, $2, now())`, [fournisseurId, `TEST Fournisseur I2b2b ${suffixe()}`]],
        [`INSERT INTO "Intervenant" ("id", "nom", "role", "tauxHoraireCharge") VALUES ($1, $2, 'TECHNICIEN', 40)`, [intervenantId, `TEST Intervenant I2b2b ${suffixe()}`]],
      );
      // Paramètres et réglages de la société lus une première fois (getParametres et getCompanySettings créent leur ligne) :
      // l'empreinte des refus ne compte ensuite que les écritures de l'arrêté.
      await margeActive(true);
      await calcul('2024-10');
      await empreinte();
    });

    after(async () => {
      await sql?.end().catch(() => {});
      await prisma?.$disconnect().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      try {
        if (baseCreee) {
          for (let essaiDrop = 1; ; essaiDrop += 1) {
            try { await administrationPg.query(`DROP DATABASE IF EXISTS "${nomBase}" WITH (FORCE)`); break; } catch (erreur) {
              if (essaiDrop >= 5) throw erreur;
              await pause(500 * essaiDrop);
            }
          }
        }
      } finally {
        await administrationPg.end().catch(() => {});
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Refus du premier arrêté (R-1102-2, réponse de Nelson du 28-12-2026, « Refuser ce premier arrêté » ; choix 8)
    // ------------------------------------------------------------------------------------------------------------------

    // Choix 8 : refus « si une prime de suivi est marquée pour une période antérieure ». Lecture consignée : « une prime de
    // suivi », une prime de suivi marquée pour ce mois. K1 (plan P1) : prime de suivi marquée pour 01-2025, seule donnée plus
    // ancienne que les mois demandés (aucune affaire, témoin) ; une prime marquée puis retirée pour 06-2024. Écarte : un premier
    // arrêté qui ignore les primes de suivi (201) ; une prime retirée comptée (le refus nommerait 06-2024) ; une écriture.
    test('premier arrêté refusé par une seule prime de suivi marquée pour un mois plus ancien : 409, message nommant 01-2025, sans écriture (mois demandés 03-2025 et 02-2025) ; une prime retirée (06-2024) ne compte pas', async () => {
      await regler('COMMANDE', null);
      const K1 = s.K1 = await nouveauCommercial('K1');
      s.P1 = await planDe(K1, [['2024-01-01', { baremeStandard: PROGRESSIF, baremeReduit: PLAT(2), objectifCaMensuel: 20000, primeObjectifCa: 300, primeSuiviAdministratif: 50 }]]);
      await ok(marquer(K1, '2024-06', true));
      await ok(marquer(K1, '2024-06', false));
      await ok(marquer(K1, '2025-01', true));
      assert.deepEqual((await sql.query(`SELECT "periode", "suiviAdministratif" FROM "PrimeMensuelleCommercial" WHERE "commercialId" = $1 ORDER BY "periode"`, [K1.id])).rows,
        [{ periode: '2024-06', suiviAdministratif: false }, { periode: '2025-01', suiviAdministratif: true }], 'témoin : 06-2024 retirée, 01-2025 marquée');
      assert.equal((await sql.query('SELECT count(*)::int AS n FROM "Chantier"')).rows[0].n, 0, 'témoin : aucune affaire');
      for (const mois of ['2025-03', '2025-02']) await sansEcriture(() => arreter(mois), 409, REFUS.premierArrete('01-2025'), `premier arrêté ${mois}`);
      assert.equal(await nombreArretes(), 0);
    });

    // Choix 8 : « une affaire jamais figée a le jour de son fait générateur […] avant le premier jour du mois demandé, avec ou sans
    // montant » ; « le refus nomme le mois le plus ancien ». A0, affaire de K1 signée le 15-12-2024 (devis de 4 000,00 €), comptée
    // avec un montant (témoin : lue en décembre 2024 avec sa part, 200,00 €). Elle précède la prime de 01-2025 : le refus nomme
    // 12-2024. Écarte : un refus limité aux primes ; le mois de la première donnée trouvée au lieu du plus ancien ; le mois qui
    // précède le mois demandé (02-2025) ; une écriture.
    test('premier arrêté refusé par une affaire comptée d’un mois plus ancien : le refus nomme 12-2024, le plus ancien (et non 01-2025, la prime), sans écriture', async () => {
      s.A0 = await signee(s.K1, 'A0', '2024-12-15', 4000);
      const decembre = await calcul('2024-12');
      assert.deepEqual(de(decembre, s.K1).lignes.map((l) => [l.chantierId, l.montantIndicatif]), [[s.A0.id, 200]], 'témoin : A0 comptée, avec un montant');
      for (const mois of ['2025-03', '2025-01']) await sansEcriture(() => arreter(mois), 409, REFUS.premierArrete('12-2024'), `premier arrêté ${mois}`);
      assert.equal(await nombreArretes(), 0);
    });

    // Choix 8, « avec ou sans montant », et « mois selon la coupure du jour ». B0, affaire de K2 (sans plan) signée le 25-11-2024
    // (1 000,00 €), listée sans montant (témoin). Sans jour de coupure, elle tombe en 11-2024 : le refus nomme 11-2024 ; avec un jour
    // de coupure 20, le 25-11 tombe dans le mois de décembre : le refus nomme 12-2024. Écarte : une affaire sans montant ignorée (le
    // refus nommerait 12-2024 sans coupure) ; le mois civil du jour quel que soit le réglage (11-2024 avec la coupure 20).
    test('premier arrêté refusé par une affaire sans montant (sans plan) d’un mois plus ancien : le refus nomme 11-2024 ; avec un jour de coupure 20, 12-2024 (mois selon la coupure du jour), sans écriture', async () => {
      s.K2 = await nouveauCommercial('K2 sans plan');
      s.B0 = await signee(s.K2, 'B0', '2024-11-25', 1000);
      const novembre = await calcul('2024-11');
      assert.deepEqual(de(novembre, s.K2).sansMontant.map((l) => [l.chantierId, l.motif]), [[s.B0.id, 'SANS_PLAN']], 'témoin : B0 sans montant');
      for (const mois of ['2025-03', '2024-12']) await sansEcriture(() => arreter(mois), 409, REFUS.premierArrete('11-2024'), `premier arrêté ${mois}`);
      await regler('COMMANDE', 20);
      try {
        await sansEcriture(() => arreter('2025-03'), 409, REFUS.premierArrete('12-2024'), 'premier arrêté 2025-03, coupure 20');
      } finally {
        await regler('COMMANDE', null);
      }
      assert.equal(await nombreArretes(), 0);
    });

    // Carte de R-1102-2 : « on arrête alors depuis ce mois-là, et rien ne se perd ». Prime de suivi de K1 marquée pour 10-2024, plus
    // ancienne que les affaires : le refus nomme 10-2024, même pour 11-2024 ; l'arrêté du mois nommé passe (201) et fige la prime
    // (50,00 €, version V1 du premier jour ; aucune affaire en octobre). Écarte : le refus limité aux affaires quand elles existent ;
    // un premier arrêté refusé pour le mois nommé lui-même (prime de ce mois, période non antérieure) ; la prime perdue.
    test('premier arrêté : une prime de suivi plus ancienne que les affaires (10-2024) est nommée, même pour 11-2024 ; le mois nommé s’arrête (201), sa prime figée sur le relevé (50,00 €)', async () => {
      await ok(marquer(s.K1, '2024-10', true));
      for (const mois of ['2024-11', '2025-03']) await sansEcriture(() => arreter(mois), 409, REFUS.premierArrete('10-2024'), `premier arrêté ${mois}`);
      const cree = await ok(arreter('2024-10'), 201);
      assert.equal(cree.mois, '2024-10');
      s.arreteOctobre = cree.id;
      const octobre = await calcul('2024-10');
      const k1 = de(octobre, s.K1);
      assert.deepEqual([octobre.statut, octobre.commerciaux.length, k1.objectifs.suiviAdministratif, k1.objectifs.primeSuiviAdministratif, k1.montantCalcule, k1.complements, k1.totalComplements, k1.montantDu], ['ARRETE', 1, true, 50, 50, [], 0, 50]);
      const { id: _id, ...releve } = await releveDe('2024-10', s.K1);
      assert.deepEqual(releve, { du: '50.00', exact: 50, complements: '0.00', regularisations: '0.00' });
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Novembre 2024 : premier mois ouvert ; affaire tardive d'un mois réputé arrêté (R-1102-1 ; choix 3 et 4)
    // ------------------------------------------------------------------------------------------------------------------

    // § 3.10 : « une affaire dont le fait générateur [tombe dans un mois antérieur au premier arrêté] est une affaire tardive […],
    // complétée sur un montant arrêté nul » ; choix 4 : mois d'origine selon la coupure figée du premier arrêté (aucune, mois civil).
    // T_rep, affaire de K1 signée le 25-08-2024 (3 000,00 €), posée après le premier arrêté. Recalcul de 08-2024 : V1, 3 000 × 5 % =
    // 150,00 € ; objectifs de V1, version du premier jour (01-08), CA 3 000 < 20 000 ; aucune prime de suivi pour 08-2024 ; montant
    // arrêté 0 ; complément 150,00 €. Novembre de K1 : aucune affaire, montant calculé 0, montant dû 150,00 €. Avec un jour de
    // coupure 10 (le 25-08 tomberait en 09-2024), le mois d'origine reste 08-2024. Écarte : l'affaire comptée au mois ouvert
    // (montant calculé 150, base 3 000 dans les totaux) ; le mois d'origine selon la coupure du jour (09-2024) ; l'ancienne mention.
    test('mois réputé arrêté : l’affaire tardive du 25-08-2024 est payée au premier mois ouvert (novembre) par un complément de 08-2024 (REPUTE_ARRETE, montant arrêté 0, 150,00 €), hors des totaux du mois ; mois d’origine selon la coupure du premier arrêté, même avec un jour de coupure 10 ; mention du mois réputé arrêté', async () => {
      s.Trep = await signee(s.K1, 'T-rep', '2024-08-25', 3000);
      const novembre = s.novembreAvant = await calcul('2024-11');
      assert.deepEqual([novembre.statut, novembre.premierJour, novembre.dernierJour], ['OUVERT', '2024-11-01', '2024-11-30']);
      const k1 = de(novembre, s.K1);
      assert.deepEqual(k1.tardives, [{ chantierId: s.Trep.id, chantier: s.Trep.nom, commercialId: s.K1.id, faitGenerateur: 'COMMANDE', jourFaitGenerateur: '2024-08-25', moisOrigine: '2024-08' }]);
      assert.deepEqual([k1.lignes, k1.totaux.baseStandard, k1.totaux.chiffreAffaires, k1.montantCalcule], [[], 0, 0, 0], 'l’affaire tardive reste hors des totaux du mois');
      assert.deepEqual(k1.complements, [{
        moisOrigine: '2024-08', statutOrigine: 'REPUTE_ARRETE', recalculExact: 150, montantRecalcule: 150, montantArreteOrigine: 0, complementsAnterieurs: 0, montant: 150,
        lignes: [ligneCA(s.Trep, '2024-08-25', 3000, s.P1.lues[0], 150)], sansMontant: [],
      }]);
      assert.deepEqual([k1.totalComplements, k1.montantDu], [150, 150]);
      await regler('COMMANDE', 10);
      try {
        const coupe = de(await calcul('2024-11'), s.K1);
        assert.deepEqual([coupe.tardives.map((t) => t.moisOrigine), coupe.complements.map((k) => [k.moisOrigine, k.statutOrigine, k.montant])], [['2024-08'], [['2024-08', 'REPUTE_ARRETE', 150]]], 'coupure du jour 10 : mois d’origine inchangé');
      } finally {
        await regler('COMMANDE', null);
      }
      for (const mois of ['2024-08', '2024-09']) assert.deepEqual(await calcul(mois), { mois, statut: 'REPUTE_ARRETE', indicatif: false, mention: MENTION_REPUTE, avertissements: [], commerciaux: [] }, `${mois} réputé arrêté`);
    });

    // Choix 8 : le refus ne vaut que « sans arrêté » ; R-1102-2 : « on arrête alors depuis ce mois-là ». Novembre s'arrête malgré
    // l'affaire de 08-2024, plus ancienne et jamais figée avant cet arrêté ; § 3.10 : le complément est « figé à son arrêté avec
    // l'affaire tardive » ; choix 10 : ligne de source COMPLEMENT et son mois d'origine. Relevé de K1 : total exact 0 (le mois seul),
    // compléments 150,00 €, montant dû 150,00 €. Écarte : le refus de R-1102-2 appliqué aux arrêtés suivants ; un complément lu mais
    // non figé ; l'affaire tardive figée comme une affaire du mois ; l'affaire encore payée au mois suivant.
    test('arrêté suivant non concerné par le refus : novembre s’arrête (201) malgré l’affaire de 08-2024 ; complément et affaire figés (source COMPLEMENT, mois d’origine 08-2024) ; relevé figé égal à la lecture indicative juste avant ; l’affaire ne revient pas en décembre', async () => {
      const cree = await ok(arreter('2024-11'), 201);
      s.arreteNovembre = cree.id;
      figeCommeIndicatif(await calcul('2024-11'), s.novembreAvant);
      assert.deepEqual(await complementsFiges('2024-11'), [[s.K1.id, '2024-08', 'REPUTE_ARRETE', '150', '0.00', '0.00', '150.00']]);
      const releve = await releveDe('2024-11', s.K1);
      assert.deepEqual([releve.du, releve.exact, releve.complements], ['150.00', 0, '150.00']);
      assert.deepEqual(await ligneFigee(s.Trep), [{ source: 'COMPLEMENT', moisOrigine: '2024-08', commercialId: s.K1.id, mois: '2024-11', part: 150, motif: null, difference: null, versionId: s.P1.versions[0] }]);
      assert.deepEqual(await ligneFigee(s.B0), [{ source: 'MOIS', moisOrigine: null, commercialId: s.K2.id, mois: '2024-11', part: null, motif: 'SANS_PLAN', difference: null, versionId: null }], 'une affaire du mois : source MOIS, sans mois d’origine');
      const k1 = de(await calcul('2024-12'), s.K1);
      assert.deepEqual([k1.tardives, k1.complements, k1.totalComplements], [[], [], 0], 'décembre : l’affaire figée n’est plus tardive');
      await sansEcriture(() => marquer(s.K1, '2024-08', true), 409, REFUS.primeArretee, 'prime de suivi d’un mois réputé arrêté');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Décembre 2024 : jeu des commerciaux et arrêté
    // ------------------------------------------------------------------------------------------------------------------

    // Jeu de décembre 2024 (à la commande, du 01-12 au 31-12). Chaque commercial a son plan (attribution du 01-01-2024) :
    //  - K1 : A0 (4 000,00 €, 15-12) → 200,00 € ; CA 4 000 < 20 000 ; montant dû 200,00 € ;
    //  - KA (5 % jusqu'à 10 000,00 € puis 8 %) : A1, 9 000,08 € signée le 05-12, facturée le 10-12 → 450,004 € exact, 450,00 € ;
    //  - KB (4 % jusqu'à 5 000,00 € puis 10 % ; objectif de CA 5 000,00 €, prime 200,00 € ; version V2 du 01-01-2025 : objectif
    //    10 000,00 €, prime 999,00 €) : B1, 4 000,00 € → 160,00 €, CA 4 000 < 5 000 ;
    //  - KC (10 % ; prime de suivi 50,00 €, décembre marqué) : C1, 2 000,00 € → 200 + 50 = 250,00 € ;
    //  - KD (5 % puis 8 %) : D1, 6 000,00 € → 300,00 € ;
    //  - KE (10 %) : E1, 5 000,00 € → 500,00 € ;
    //  - KG, parti (désactivé, fin du contrat le 10-12-2024 ; 5 % puis 8 % ; objectif de CA 12 000,00 €, prime 100,00 €) : G1,
    //    9 000,00 € signée le 05-12 → 450,00 €, CA 9 000 < 12 000 ;
    //  - KH (10 %) : aucune affaire, relevé de 0 ;
    //  - KM (10 %) : M1, 2 000,00 € → 200,00 € ;
    //  - KX (V1 du 01-01-2024 : 5 % puis 8 % ; V2 du 16-12-2024 : 3 %) : X1, 9 000,00 € signée le 05-12 (V1) → 450,00 €.
    // Total : 200 + 450 + 160 + 250 + 300 + 500 + 450 + 0 + 200 + 450 = 2 960,00 €.
    test('décembre 2024 : jeu posé, montants du mois calculés à la main, arrêté (201) ; dix relevés, sans complément', async () => {
      s.KA = await nouveauCommercial('KA');
      s.PA = await planDe(s.KA, [['2024-01-01', { baremeStandard: PROGRESSIF }]]);
      s.KB = await nouveauCommercial('KB');
      s.PB = await planDe(s.KB, [['2024-01-01', { baremeStandard: PAR_PALIER, objectifCaMensuel: 5000, primeObjectifCa: 200 }], ['2025-01-01', { baremeStandard: PAR_PALIER, objectifCaMensuel: 10000, primeObjectifCa: 999 }]]);
      s.KC = await nouveauCommercial('KC');
      s.PC = await planDe(s.KC, [['2024-01-01', { baremeStandard: PLAT(10), primeSuiviAdministratif: 50 }]]);
      s.KD = await nouveauCommercial('KD');
      s.PD = await planDe(s.KD, [['2024-01-01', { baremeStandard: PROGRESSIF }]]);
      s.KE = await nouveauCommercial('KE');
      s.PE = await planDe(s.KE, [['2024-01-01', { baremeStandard: PLAT(10) }]]);
      s.KG = await nouveauCommercial('KG parti', { actif: false, dateFinContrat: new Date('2024-12-10T00:00:00.000Z') });
      s.PG = await planDe(s.KG, [['2024-01-01', { baremeStandard: PROGRESSIF, objectifCaMensuel: 12000, primeObjectifCa: 100 }]]);
      s.KH = await nouveauCommercial('KH');
      s.PH = await planDe(s.KH, [['2024-01-01', { baremeStandard: PLAT(10) }]]);
      s.KM = await nouveauCommercial('KM');
      s.PM = await planDe(s.KM, [['2024-01-01', { baremeStandard: PLAT(10) }]]);
      s.KX = await nouveauCommercial('KX');
      s.PX = await planDe(s.KX, [['2024-01-01', { baremeStandard: PROGRESSIF }], ['2024-12-16', { baremeStandard: PLAT(3) }]]);
      s.A1 = await signee(s.KA, 'A1', '2024-12-05', '9000.08');
      s.FA1 = await poserFacture({ chantierId: s.A1.id, jour: '2024-12-10', ht: '9000.08', ttc: '10800.10' });
      s.B1 = await signee(s.KB, 'B1', '2024-12-03', 4000);
      s.C1 = await signee(s.KC, 'C1', '2024-12-04', 2000);
      await ok(marquer(s.KC, '2024-12', true));
      s.D1 = await signee(s.KD, 'D1', '2024-12-02', 6000);
      s.E1 = await signee(s.KE, 'E1', '2024-12-06', 5000);
      s.G1 = await signee(s.KG, 'G1', '2024-12-05', 9000);
      s.M1 = await signee(s.KM, 'M1', '2024-12-07', 2000);
      s.X1 = await signee(s.KX, 'X1', '2024-12-05', 9000);
      const decembre = await calcul('2024-12');
      const attendus = [[s.K1, 200, 200], [s.KA, 450.004, 450], [s.KB, 160, 160], [s.KC, 200, 250], [s.KD, 300, 300], [s.KE, 500, 500], [s.KG, 450, 450], [s.KH, 0, 0], [s.KM, 200, 200], [s.KX, 450, 450]];
      assert.deepEqual(decembre.commerciaux.map((c) => c.commercial.id).sort(), attendus.map(([c]) => c.id).sort(), 'dix comptes calculés (K2 n’a ni attribution ni affaire en décembre)');
      for (const [compte, commission, du] of attendus) {
        const c = de(decembre, compte);
        assert.deepEqual([c.commission, c.montantCalcule, c.complements, c.totalComplements, c.montantDu], [commission, du, [], 0, du], compte.name);
      }
      const cree = await ok(arreter('2024-12'), 201);
      s.arreteDecembre = cree.id;
      figeCommeIndicatif(await calcul('2024-12'), decembre);
      assert.deepEqual(await complementsFiges('2024-12'), []);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Janvier 2025 : premier mois ouvert ; compléments des affaires tardives de décembre et de novembre
    // ------------------------------------------------------------------------------------------------------------------

    // Jeu de janvier 2025 (du 01-01 au 31-01), posé après l'arrêté de décembre : un avoir partiel de 1 000,00 € HT émis le
    // 05-01-2025 sur la facture de A1 (affaire figée de KA) ; les affaires tardives T1 (KA), TB (KB), TC (KC), TD1 (KD), TE (KE),
    // TG (KG), TH (KH, désactivé le jour même, fin du contrat le 05-01-2025), TM (KM), TX (KX), TK1 (K1) de décembre, TN (K1) et
    // TF (K2) de novembre ; A2, affaire de janvier de KA (1 000,10 €) ; une régularisation de + 12,34 € pour KA. Valeurs vérifiées par les
    // tests qui suivent.
    test('janvier 2025 : jeu des affaires tardives posé après l’arrêté de décembre ; chacune listée dans « tardives » avec son mois d’origine, aucune dans les lignes ni les totaux du mois', async () => {
      s.AV1 = await poserAvoir(s.FA1, { jour: '2025-01-05', ht: 1000, ttc: 1200 });
      s.T1 = await signee(s.KA, 'T1', '2024-12-20', '2999.99');
      s.A2 = await signee(s.KA, 'A2', '2025-01-10', '1000.10');
      s.TB = await signee(s.KB, 'TB', '2024-12-18', 1500);
      s.TC = await signee(s.KC, 'TC', '2024-12-22', 700);
      s.TD1 = await signee(s.KD, 'TD1', '2024-12-10', 3000);
      s.TE = await poserAffaire({ commercial: s.KE, nom: 'TE', vendu: 1000, statut: 'TERMINE', premiereCloture: '2024-12-15', creeLe: '2024-11-01T09:00:00.000Z', achats: [['2024-12-01', 1600]] });
      s.TF = await signee(s.K2, 'TF', '2024-11-14', 1200);
      s.TG = await signee(s.KG, 'TG', '2024-12-20', 4000);
      await enReplica([`UPDATE "User" SET "actif" = false, "dateFinContrat" = '2025-01-05'::date WHERE "id" = $1`, [s.KH.id]]);
      s.TH = await signee(s.KH, 'TH', '2024-12-28', 2500);
      s.TM = await poserAffaire({ commercial: s.KM, nom: 'TM', vendu: 3000, statut: 'TERMINE', premiereCloture: '2024-12-16', creeLe: '2024-11-02T09:00:00.000Z', achats: [['2024-12-02', 500]], heures: [['2024-12-03', 10, 40]] });
      s.TX = await signee(s.KX, 'TX', '2024-12-20', 2000);
      s.TN = await signee(s.K1, 'TN', '2024-11-12', 2000);
      s.TK1 = await signee(s.K1, 'TK1', '2024-12-29', 1000);
      s.regulKA = (await ok(appeler('post', '/commissions/regularisations', { commercialId: s.KA.id, montant: '12,34', motif: 'TEST régularisation I2b2b', jour: '10-01-2025' }), 201)).regularisation;
      const janvier = s.janvier = await calcul('2025-01');
      assert.deepEqual([janvier.statut, janvier.premierJour, janvier.dernierJour], ['OUVERT', '2025-01-01', '2025-01-31']);
      const tardives = janvier.commerciaux.flatMap((c) => c.tardives.map((t) => [t.chantierId, t.commercialId, t.faitGenerateur, t.jourFaitGenerateur, t.moisOrigine])).sort((a, b) => (a[0] < b[0] ? -1 : 1));
      const attendues = [
        [s.T1, s.KA, 'COMMANDE', '2024-12-20', '2024-12'], [s.TB, s.KB, 'COMMANDE', '2024-12-18', '2024-12'], [s.TC, s.KC, 'COMMANDE', '2024-12-22', '2024-12'],
        [s.TD1, s.KD, 'COMMANDE', '2024-12-10', '2024-12'], [s.TE, s.KE, 'FIN_TRAVAUX', '2024-12-15', '2024-12'], [s.TF, s.K2, 'COMMANDE', '2024-11-14', '2024-11'],
        [s.TG, s.KG, 'COMMANDE', '2024-12-20', '2024-12'], [s.TH, s.KH, 'COMMANDE', '2024-12-28', '2024-12'], [s.TM, s.KM, 'FIN_TRAVAUX', '2024-12-16', '2024-12'],
        [s.TX, s.KX, 'COMMANDE', '2024-12-20', '2024-12'], [s.TN, s.K1, 'COMMANDE', '2024-11-12', '2024-11'], [s.TK1, s.K1, 'COMMANDE', '2024-12-29', '2024-12'],
      ].map(([c, k, ...reste]) => [c.id, k.id, ...reste]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
      assert.deepEqual(tardives, attendues);
      const tardivesIds = new Set(attendues.map(([id]) => id));
      for (const c of janvier.commerciaux) {
        assert.deepEqual([...c.lignes, ...c.sansMontant].filter((l) => tardivesIds.has(l.chantierId)), [], `${c.commercial.name} : aucune affaire tardive dans les lignes du mois`);
      }
      const ka = de(janvier, s.KA);
      assert.deepEqual([ka.lignes.map((l) => l.chantierId), ka.totaux.baseStandard, ka.totaux.chiffreAffaires], [[s.A2.id], 1000.1, 1000.1], 'KA : seule A2 dans les totaux du mois');
    });

    // § 3.10 (« Complément cumulatif : […] calcul du mois d'origine […] refait sur ses données figées avec toutes ses affaires
    // tardives connues ») et R-1100-2 c (« il ne déduit à nouveau aucun avoir émis depuis »). KA (5 % jusqu'à 10 000,00 € puis 8 %) :
    // relevé de décembre, A1 9 000,08 € → 450,004 € exact, montant arrêté 450,00 €. T1, 2 999,99 € signée le 20-12 : recalcul sur la
    // base figée de A1, S = 12 000,07 → 500 + 2 000,07 × 8 % = 660,0056 € exact, arrondi 660,01 € ; complément 660,01 − 450,00 =
    // 210,01 €. Part indicative de T1 : 660,0056 × 2 999,99 / 12 000,07. Écarte : la base du jour de A1, avoir de 1 000,00 € déduit
    // (S = 11 000,07 → 580,0056 → 130,01 €) ; « base tardive × taux » (5 % : 150,00 € ; 8 % : 240,00 €) ; T1 calculée seule
    // (150,00 €) ; l'arrondi de la différence exacte (660,0056 − 450,004 = 210,0016 → 210,00 €).
    test('complément cumulatif à tranches (KA) : 210,01 €, recalcul de décembre sur la base figée de A1 (660,0056 € exact) et non « base tardive × taux » ; l’avoir partiel émis après l’arrêté sur A1 ne change pas le recalcul (R-1100-2 c)', async () => {
      assert.equal((await sql.query('SELECT count(*)::int AS n FROM "Facture" WHERE "id" = $1 AND "type" = \'AVOIR\'', [s.AV1.id])).rows[0].n, 1, 'témoin : l’avoir de A1 est émis');
      const ka = de(s.janvier, s.KA);
      assert.equal(ka.complements.length, 1);
      const [k] = ka.complements;
      assert.deepEqual(valeurs({ ...k, lignes: [] }), ['2024-12', 'ARRETE', 660.0056, 450, 0, 210.01, [], []]);
      assert.equal(k.lignes.length, 1);
      proche(k.lignes[0].montantIndicatif, 660.0056 * 2999.99 / 12000.07, 'part de T1');
      assert.deepEqual(k.lignes[0], ligneCA(s.T1, '2024-12-20', 2999.99, s.PA.lues[0], k.lignes[0].montantIndicatif));
      assert.equal(ka.totalComplements, 210.01);
    });

    // § 3.10 : recalcul « commission et primes » ; choix 2 : objectifs figés sur le relevé de k. KB (4 % jusqu'à 5 000,00 € puis
    // 10 % ; objectif de CA 5 000,00 €, prime 200,00 €) : décembre, B1 4 000,00 € → 160,00 €, CA 4 000 non atteint. TB, 1 500,00 € :
    // S = 5 500 → 200 + 50 = 250,00 €, CA 5 500 ≥ 5 000 → prime 200,00 € ; recalcul 450,00 € ; complément 450 − 160 = 290,00 €.
    // Part de TB : 250 × 1 500 / 5 500. Écarte : le complément sans la prime d'objectif (90,00 €) ; les objectifs de la version du
    // mois ouvert (V2, 10 000,00 € non atteint : 90,00 €) ; TB calculée seule, avec la prime (260,00 €) ; TB au taux marginal de
    // 10 %, avec la prime (350,00 €).
    test('objectif de CA atteint grâce à l’affaire tardive (KB) : prime de 200,00 € comprise, complément 290,00 € (recalcul 450,00 € − 160,00 €), objectifs de la version figée de décembre', async () => {
      const [k] = de(s.janvier, s.KB).complements;
      assert.deepEqual(valeurs({ ...k, lignes: [] }), ['2024-12', 'ARRETE', 450, 160, 0, 290, [], []]);
      assert.deepEqual(k.lignes.map((l) => l.chantierId), [s.TB.id]);
      proche(k.lignes[0].montantIndicatif, 250 * 1500 / 5500, 'part de TB');
      assert.equal(de(s.janvier, s.KB).objectifs.version.id, s.PB.versions[1], 'témoin : la version du mois ouvert est V2');
    });

    // Choix 2 : prime de suivi figée sur le relevé de k. KC (10 % ; prime de suivi 50,00 €) : décembre marqué, C1 2 000,00 € →
    // 200 + 50 = 250,00 € arrêtés. TC, 700,00 € : recalcul 270 + 50 = 320,00 € ; complément 70,00 €. Écarte : la prime de suivi payée
    // deux fois (120,00 €) ; le recalcul sans la prime figée (270 − 250 = 20,00 €).
    test('prime de suivi figée non payée deux fois (KC) : complément 70,00 € (recalcul 320,00 €, prime de suivi comprise, − 250,00 €)', async () => {
      const kc = de(s.janvier, s.KC);
      assert.deepEqual(kc.complements.map(valeurs), [['2024-12', 'ARRETE', 320, 250, 0, 70, [[s.TC.id, 70]], []]]);
      assert.deepEqual([kc.objectifs.suiviAdministratif, kc.montantCalcule, kc.montantDu], [false, 0, 70], 'janvier non marqué : seule la prime de décembre, déjà payée');
    });

    // Choix 6 : « Complément nul : figé comme les autres […]. Une affaire tardive en perte ne se régularise pas : elle reste dans le recalcul de son mois d'origine et réduit les compléments suivants de ce mois » ; § 3.10
    // « Jamais négatif ». KE (10 %) : décembre, E1 5 000,00 € → 500,00 €. TE, sans devis (repli sur la fin des travaux, close le
    // 15-12), vendu 1 000,00 €, achats 1 600,00 € : marge − 600. Recalcul : S = 4 400 → 440,00 € ; 440 − 500 < 0 → complément 0 ;
    // TE sans part (affaire en perte). Écarte : un complément négatif (− 60,00 €) ; l'affaire en perte omise du complément.
    test('affaire tardive en perte (KE) : complément nul (recalcul 440,00 € < 500,00 € arrêtés), jamais négatif ; l’affaire listée sans part', async () => {
      const ke = de(s.janvier, s.KE);
      assert.deepEqual(ke.complements.map(valeurs), [['2024-12', 'ARRETE', 440, 500, 0, 0, [[s.TE.id, 0]], []]]);
      assert.deepEqual([ke.complements[0].lignes[0].nature, ke.complements[0].lignes[0].base, ke.totalComplements, ke.montantDu], ['MARGE', -600, 0, 0]);
    });

    // Choix 5 : « Affaire tardive sans montant (sans plan, ou postérieure à la date de fin du contrat du compte) : listée dans le
    // complément de son mois d'origine avec son motif et, après la fin du contrat, son montant par différence sur le recalcul ».
    // K2 (sans plan) : TF, signée le 14-11-2024 (novembre arrêté ; relevé de K2 : B0 sans montant, total 0) : complément de 11-2024,
    // recalcul 0, montant 0, TF sans plan. KG (parti, fin du contrat le 10-12-2024 ; 5 % puis 8 % ; objectif de CA 12 000,00 €,
    // prime 100,00 €) : relevé de décembre, G1 9 000,00 € → 450,00 €. TG, signée le 20-12 (après la fin du contrat), 4 000,00 € :
    // sans montant ; recalcul 450,00 € (G1 seule), complément 0 ; montant par différence (R-1096-3) : avec TG, S = 13 000 → 500 + 240
    // = 740,00 €, CA 13 000 ≥ 12 000 → prime 100,00 € : 840 − 450 = 390,00 €. Écarte : TG comptée (complément 390,00 €) ; TG seule
    // (200,00 €) ; TG au taux de 8 % (320,00 €) ; la différence sans la prime d'objectif (290,00 €) ; une affaire sans plan comptée.
    test('affaires tardives sans montant : TF sans plan (K2, complément de 11-2024 nul) et TG après la date de fin du contrat (KG, complément nul, montant par différence 390,00 € sur le recalcul de décembre)', async () => {
      const k2 = de(s.janvier, s.K2);
      assert.deepEqual(k2.complements.map(valeurs), [['2024-11', 'ARRETE', 0, 0, 0, 0, [], [[s.TF.id, 'SANS_PLAN', null]]]]);
      assert.deepEqual([k2.lignes, k2.sansMontant, k2.montantDu], [[], [], 0], 'K2 : rien au mois ouvert');
      const kg = de(s.janvier, s.KG);
      assert.deepEqual(kg.complements.map(valeurs), [['2024-12', 'ARRETE', 450, 450, 0, 0, [], [[s.TG.id, 'APRES_FIN_CONTRAT', 390]]]]);
      const [tg] = kg.complements[0].sansMontant;
      assert.ok(!('montantIndicatif' in tg), 'aucune part sur l’affaire après la fin du contrat');
      assert.deepEqual([tg.base, tg.jourFaitGenerateur, kg.dateFinContrat, kg.commercial.actif, kg.montantDu], [4000, '2024-12-20', '2024-12-10', false, 0]);
    });

    // § 3.10 « dû au commercial parti » ; choix 2 et 3 ; choix 1 (« quel que soit le relevé qui les a payées ») et choix 3 (« total
    // exact figé du relevé de k […] hors compléments »).
    //  - KH, désactivé (fin du contrat le 05-01-2025) : relevé de décembre de 0 ; TH, 2 500,00 € signée le 28-12 → complément 250,00 €.
    //    Écarte : un commercial parti privé de son complément.
    //  - KX : relevé de décembre, X1 9 000,00 € (V1) → 450,00 €. TX, 2 000,00 € signée le 20-12 (V2, 3 %) : S = 11 000 ; barème de V1
    //    sur S : 580,00 € ; de V2 : 330,00 € ; recalcul (580 × 9 000 + 330 × 2 000) / 11 000 = 534,5454… € ; arrondi 534,55 € ;
    //    complément 84,55 €. Écarte : TX au barème de la version de X1 (S → 580,00 € : 130,00 €) ; TX seule au taux de V2 (60,00 €).
    //  - K1 : relevé de novembre, total exact 0 (aucune affaire du mois), montant dû 150,00 € (complément de 08-2024). TN, 2 000,00 €
    //    signée le 12-11 → recalcul 100,00 € ; complément 100,00 €. Écarte : le montant dû du relevé (compléments compris) pris pour
    //    montant arrêté (100 − 150 < 0 : 0) ; la ligne du complément de 08-2024, figée sur ce relevé, comptée dans le recalcul de
    //    novembre (S = 5 000 → 250,00 €). Second mois d'origine du même relevé : TK1, 1 000,00 € signée le 29-12 ; décembre de K1,
    //    A0 4 000,00 € → 200,00 € ; recalcul S = 5 000 → 250,00 € (CA 5 000 < 20 000) ; complément 50,00 €. Compléments rangés par mois
    //    d'origine ; total 150,00 € ; montant dû de janvier : 50,00 € (prime de suivi de 01-2025) + 150,00 € = 200,00 €. Écarte : un
    //    seul complément par relevé ; le total réduit au dernier complément.
    test('commercial désactivé payé (KH, 250,00 €) ; deux versions dans le recalcul (KX, 534,5454… €, complément 84,55 €) ; montant arrêté hors compléments et lignes d’un autre mois d’origine exclues (K1, 100,00 €) ; deux mois d’origine sur un relevé (K1, total 150,00 €)', async () => {
      const kh = de(s.janvier, s.KH);
      assert.deepEqual(kh.complements.map(valeurs), [['2024-12', 'ARRETE', 250, 0, 0, 250, [[s.TH.id, 250]], []]]);
      assert.deepEqual([kh.commercial.actif, kh.dateFinContrat, kh.montantCalcule, kh.montantDu], [false, '2025-01-05', 0, 250]);
      const kx = de(s.janvier, s.KX);
      const [k] = kx.complements;
      proche(k.recalculExact, 5880000 / 11000, 'recalcul de décembre de KX');
      assert.deepEqual(valeurs({ ...k, recalculExact: null }), ['2024-12', 'ARRETE', null, 450, 0, 84.55, [[s.TX.id, 60]], []]);
      assert.equal(k.lignes[0].version.id, s.PX.versions[1], 'TX : version V2 au jour de sa signature');
      const k1 = de(s.janvier, s.K1);
      assert.deepEqual(k1.complements.map(valeurs), [['2024-11', 'ARRETE', 100, 0, 0, 100, [[s.TN.id, 100]], []], ['2024-12', 'ARRETE', 250, 200, 0, 50, [[s.TK1.id, 50]], []]]);
      assert.deepEqual([k1.montantCalcule, k1.totalComplements, k1.montantDu], [50, 150, 200]);
    });

    // Choix 7 : « Montant dû : montant calculé du mois au centime + compléments + régularisations non annulées » ; R-I2b-2. KA en
    // janvier : A2, 1 000,10 € → 50,005 € exact, montant calculé 50,01 € ; complément 210,01 € ; régularisation + 12,34 € : montant
    // dû 272,36 €. Écarte : un arrondi unique de toutes les valeurs exactes (50,005 + 210,0016 + 12,34 = 272,3466 → 272,35 €) ; le
    // complément ou la régularisation omis (62,35 € ; 260,02 €) ; montantCalcule qui inclurait le complément.
    test('montant dû = montant calculé du mois au centime + compléments + régularisations (KA : 50,01 + 210,01 + 12,34 = 272,36 €)', async () => {
      const ka = de(s.janvier, s.KA);
      assert.deepEqual([ka.commission, ka.montantCalcule, ka.totalComplements, ka.totalRegularisations, ka.montantDu], [50.005, 50.01, 210.01, 12.34, 272.36]);
      assert.deepEqual(ka.regularisations.map((r) => [r.id, r.montant, r.figee]), [[s.regulKA.id, 12.34, false]]);
    });

    // Choix 9 : « Le commercial lit ses compléments ; leurs affaires suivent le même masquage que celles du mois (marge masquée,
    // coût de main-d'œuvre) ; leurs montants ne sont pas masqués ». KM (10 %) : relevé de décembre, M1 2 000,00 € → 200,00 €. TM,
    // sans devis (close le 16-12), vendu 3 000,00 €, achats 500,00 €, 10 h à 40,00 € : marge 2 100 ; recalcul S = 4 100 → 410,00 € ;
    // complément 210,00 €. Le commercial KM lit TM sans coût de main-d'œuvre ni total des dépenses (#134) ; marge masquée, sans base
    // ni détail ; la ligne CA d'un complément (T1 de KA) reste lue ; un autre commercial (COM) ne lit rien. Écarte : le complément d'un
    // autre commercial rendu ; le coût de main-d'œuvre (400,00 €) rendu au commercial ; la base marge d'une affaire tardive laissée
    // visible quand la société masque la marge ; le montant du complément masqué.
    test('lecture du commercial (/mes-commissions) : ses seuls compléments ; affaire tardive sans coût de main-d’œuvre ; marge masquée (base et détail à null), montants du complément lus ; ligne CA lue ; un commercial sans complément lit null', async () => {
      const admin = de(s.janvier, s.KM);
      assert.deepEqual(admin.complements.map(valeurs), [['2024-12', 'ARRETE', 410, 200, 0, 210, [[s.TM.id, 210]], []]]);
      assert.deepEqual(admin.complements[0].lignes[0].detailBase, { vendu: 3000, avoirs: [], depenses: { materielReel: 500, mainOeuvreReelle: 400, totalDepenses: 900, heuresRealisees: 10 }, marge: 2100 }, 'administration : tout');
      const sien = (await lireMes('2025-01', s.KM.auth)).commercial;
      assert.equal(sien.commercial.id, s.KM.id);
      const tm = sien.complements[0].lignes[0];
      assert.deepEqual([sien.complements.length, tm.chantierId, tm.base, tm.detailBase.depenses], [1, s.TM.id, 2100, { materielReel: 500, mainOeuvreReelle: null, totalDepenses: null, heuresRealisees: 10 }]);
      const sansMo = (l) => ({ ...l, detailBase: { ...l.detailBase, depenses: { ...l.detailBase.depenses, mainOeuvreReelle: null, totalDepenses: null } } });
      assert.deepEqual(sien, { ...admin, complements: admin.complements.map((k) => ({ ...k, lignes: k.lignes.map(sansMo) })) }, 'la lecture de l’administration, pour lui seul, sans coût de main-d’œuvre');
      const ka = (await lireMes('2025-01', s.KA.auth)).commercial;
      assert.deepEqual([ka.complements, ka.montantDu], [de(s.janvier, s.KA).complements, 272.36], 'KA : son seul complément, ligne CA');
      assert.equal((await lireMes('2025-01', comptes.COM.auth)).commercial, null, 'commercial sans complément ni relevé');
      await margeActive(false);
      try {
        const masque = (await lireMes('2025-01', s.KM.auth)).commercial;
        const [k] = masque.complements;
        assert.deepEqual([k.recalculExact, k.montant, k.lignes[0].nature, k.lignes[0].base, k.lignes[0].detailBase, k.lignes[0].montantIndicatif, masque.montantDu], [410, 210, 'MARGE', null, null, 210, 210]);
        const kaMasque = (await lireMes('2025-01', s.KA.auth)).commercial;
        assert.deepEqual([kaMasque.complements[0].lignes[0].nature, kaMasque.complements[0].lignes[0].base], ['CA', 2999.99], 'ligne CA d’un complément : lue');
        assert.deepEqual(de(await calcul('2025-01', auth('DIR')), s.KM).complements, admin.complements, 'l’administration lit tout');
      } finally {
        await margeActive(true);
      }
    });

    // § 3.10 (« figé à son arrêté avec l'affaire tardive, son jour de fait générateur, sa base et le recalcul ») ; choix 9 (« figés
    // au mois arrêté (formes identiques) ») et 10. Arrêté de janvier : relevé figé égal à la lecture indicative juste avant, pour
    // les onze comptes ; en base, un complément par commercial et mois d'origine, valeurs en décimal exact (recalcul de KX à trente
    // décimales, 534,545454…, et non le nombre binaire 534,5454545454545 ; recalcul de KA 660,0056 et non 660,01) ; lignes de source
    // COMPLEMENT avec leur mois d'origine, sans montant comprises (motif, version, montant par différence) ; total des compléments
    // et montant dû du relevé. Journal : montant dû total 200 + 272,36 + 290 + 70 + 150 + 0 + 0 + 0 + 250 + 210 + 84,55 =
    // 1 526,91 €, compléments et régularisation compris. Écarte : un complément lu mais non figé ; un complément nul non figé (KE,
    // K2, KG) ; une affaire sans montant non figée ; une valeur figée arrondie ou binaire ; un montant dû figé sans les compléments.
    test('arrêté de janvier 2025 : relevé figé égal à la lecture indicative juste avant ; en base, compléments (décimal exact, nuls compris), lignes de source COMPLEMENT et mois d’origine, total des compléments et montant dû ; journal (1 526,91 €)', async () => {
      const indicatif = await calcul('2025-01');
      const avant = await idsJournal();
      const cree = await ok(arreter('2025-01'), 201);
      s.arreteJanvier = cree.id;
      const journal = (await nouvellesEntrees(avant)).filter((e) => e.type === 'REMUNERATION');
      assert.deepEqual(journal.map((e) => [e.action, e.cibleId, e.detail]), [['ARRETE', cree.id, `Mois du 01-01-2025 au 31-01-2025 : 11 relevé(s), montant dû total ${euros(1526.91)}`]]);
      const fige = s.janvierFige = await calcul('2025-01');
      figeCommeIndicatif(fige, indicatif);
      const parNom = (a, b) => (`${a[0]} ${a[1]}` < `${b[0]} ${b[1]}` ? -1 : 1);
      const attendus = [
        [s.K1, '2024-11', '100', '0.00', '100.00'], [s.K1, '2024-12', '250', '200.00', '50.00'], [s.K2, '2024-11', '0', '0.00', '0.00'], [s.KA, '2024-12', '660.0056', '450.00', '210.01'],
        [s.KB, '2024-12', '450', '160.00', '290.00'], [s.KC, '2024-12', '320', '250.00', '70.00'], [s.KD, '2024-12', '450', '300.00', '150.00'],
        [s.KE, '2024-12', '440', '500.00', '0.00'], [s.KG, '2024-12', '450', '450.00', '0.00'], [s.KH, '2024-12', '250', '0.00', '250.00'],
        [s.KM, '2024-12', '410', '200.00', '210.00'],
      ];
      const figes = await complementsFiges('2025-01');
      assert.deepEqual(figes.filter(([id]) => id !== s.KX.id).sort(parNom), attendus.map(([c, mois, recalcul, arrete, montant]) => [c.id, mois, 'ARRETE', recalcul, arrete, '0.00', montant]).sort(parNom));
      const kx = figes.filter(([id]) => id === s.KX.id);
      // Division en précision étendue (dividende à quarante décimales), puis arrondi à trente : 534,545…455.
      const { rows: [exact] } = await sql.query(`SELECT round(5880000::numeric(60,40) / 11000, 30)::text AS t`);
      assert.equal(exact.t, '534.545454545454545454545454545455', 'témoin : valeur attendue à trente décimales');
      assert.deepEqual(kx, [[s.KX.id, '2024-12', 'ARRETE', exact.t, '450.00', '0.00', '84.55']], 'KX : recalcul à trente décimales');
      // Relevés : total des compléments, régularisations, montant dû (montant calculé au centime + les deux).
      const releves = Object.fromEntries(await Promise.all([s.K1, s.KA, s.KE, s.KH, s.KX, s.K2].map(async (c) => [c.id, await releveDe('2025-01', c)])));
      assert.deepEqual([releves[s.K1.id].complements, releves[s.K1.id].du, releves[s.K1.id].exact], ['150.00', '200.00', 50]);
      assert.deepEqual([releves[s.KA.id].complements, releves[s.KA.id].regularisations, releves[s.KA.id].du, releves[s.KA.id].exact], ['210.01', '12.34', '272.36', 50.005]);
      assert.deepEqual([releves[s.KE.id].complements, releves[s.KE.id].du], ['0.00', '0.00']);
      assert.deepEqual([releves[s.KH.id].complements, releves[s.KH.id].du], ['250.00', '250.00']);
      assert.deepEqual([releves[s.KX.id].complements, releves[s.KX.id].du], ['84.55', '84.55']);
      assert.deepEqual([releves[s.K2.id].complements, releves[s.K2.id].du], ['0.00', '0.00']);
      // Lignes figées : source, mois d'origine, relevé qui les paie, part, motif, montant par différence, version.
      const comptee = (compte, mois, part, versionId) => [{ source: 'COMPLEMENT', moisOrigine: mois, commercialId: compte.id, mois: '2025-01', part, motif: null, difference: null, versionId }];
      assert.deepEqual(await ligneFigee(s.TN), comptee(s.K1, '2024-11', 100, s.P1.versions[0]));
      assert.deepEqual(await ligneFigee(s.TK1), comptee(s.K1, '2024-12', 50, s.P1.versions[0]));
      assert.deepEqual(await ligneFigee(s.TC), comptee(s.KC, '2024-12', 70, s.PC.versions[0]));
      assert.deepEqual(await ligneFigee(s.TD1), comptee(s.KD, '2024-12', 150, s.PD.versions[0]));
      assert.deepEqual(await ligneFigee(s.TE), comptee(s.KE, '2024-12', 0, s.PE.versions[0]), 'affaire en perte figée, part nulle');
      assert.deepEqual(await ligneFigee(s.TH), comptee(s.KH, '2024-12', 250, s.PH.versions[0]));
      assert.deepEqual(await ligneFigee(s.TM), comptee(s.KM, '2024-12', 210, s.PM.versions[0]));
      assert.deepEqual(await ligneFigee(s.TX), comptee(s.KX, '2024-12', 60, s.PX.versions[1]));
      assert.deepEqual(await ligneFigee(s.TF), [{ source: 'COMPLEMENT', moisOrigine: '2024-11', commercialId: s.K2.id, mois: '2025-01', part: null, motif: 'SANS_PLAN', difference: null, versionId: null }]);
      assert.deepEqual(await ligneFigee(s.TG), [{ source: 'COMPLEMENT', moisOrigine: '2024-12', commercialId: s.KG.id, mois: '2025-01', part: null, motif: 'APRES_FIN_CONTRAT', difference: 390, versionId: s.PG.versions[0] }]);
      assert.deepEqual(await ligneFigee(s.A2), [{ source: 'MOIS', moisOrigine: null, commercialId: s.KA.id, mois: '2025-01', part: 50.005, motif: null, difference: null, versionId: s.PA.versions[0] }]);
      // Parts en décimal exact : TB (250 × 1 500 / 5 500 = 68,1818…) et T1 (660,0056 × 2 999,99 / 12 000,07), à 1e-15 près.
      const { rows: parts } = await sql.query(`SELECT "chantierId", abs("part" - 375000::numeric(60,40) / 5500) < 1e-15 AS tb, abs("part" - 660.0056::numeric(60,40) * 2999.99 / 12000.07) < 1e-15 AS t1 FROM "LigneArreteCommission" WHERE "chantierId" = ANY($1::text[])`, [[s.TB.id, s.T1.id]]);
      assert.deepEqual(parts.map((p) => [p.chantierId, p.chantierId === s.TB.id ? p.tb : p.t1]).sort(parNom), [[s.TB.id, true], [s.T1.id, true]].sort(parNom));
      // Lecture figée de KA : complément et ligne de T1 avec la base figée, montant calculé 50,01 € (montant dû moins compléments et
      // régularisations).
      const ka = de(fige, s.KA);
      assert.deepEqual([ka.montantCalcule, ka.totalComplements, ka.totalRegularisations, ka.montantDu, ka.complements.map((k) => [k.moisOrigine, k.montant, k.lignes.map((l) => [l.chantierId, l.base])])], [50.01, 210.01, 12.34, 272.36, [['2024-12', 210.01, [[s.T1.id, 2999.99]]]]]);
    });

    // § 2.7 et choix 9 : un mois arrêté se lit figé par /mes-commissions, avec le même masquage pour le commercial. KM, marge masquée :
    // complément figé lu, ligne TM sans base ni détail ; marge active : sans coût de main-d'œuvre. Écarte : les lignes figées d'un
    // complément rendues sans masquage (le masquage ne couvrirait que la lecture indicative).
    test('lecture figée du commercial (janvier arrêté) : son complément figé, ligne marge sans coût de main-d’œuvre, masquée quand la société masque la marge', async () => {
      const sien = (await lireMes('2025-01', s.KM.auth)).commercial;
      assert.deepEqual([sien.complements.map(valeurs), sien.complements[0].lignes[0].detailBase.depenses], [[['2024-12', 'ARRETE', 410, 200, 0, 210, [[s.TM.id, 210]], []]], { materielReel: 500, mainOeuvreReelle: null, totalDepenses: null, heuresRealisees: 10 }]);
      await margeActive(false);
      try {
        const [k] = (await lireMes('2025-01', s.KM.auth)).commercial.complements;
        assert.deepEqual([k.montant, k.lignes[0].base, k.lignes[0].detailBase], [210, null, null]);
      } finally {
        await margeActive(true);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Février 2025 : second complément du même mois d'origine (compléments antérieurs déduits)
    // ------------------------------------------------------------------------------------------------------------------

    // Choix 1 : « affaires tardives de k déjà payées par un complément (lignes de source COMPLEMENT, même mois d'origine, quel que
    // soit le relevé qui les a payées) » ; « − compléments déjà figés pour k ». KD (5 % jusqu'à 10 000,00 € puis 8 %) : décembre,
    // D1 6 000,00 € → 300,00 € ; TD1 (3 000,00 €) payée en janvier, complément 150,00 € (S = 9 000 → 450,00 €). TD2, 2 000,00 € signée
    // le 12-12, posée après l'arrêté de janvier : recalcul D1 + TD1 (figée) + TD2, S = 11 000 → 500 + 80 = 580,00 € ; complément
    // 580 − 300 − 150 = 130,00 €. Part de TD2 : 580 × 2 000 / 11 000. Écarte : sans déduire le complément de janvier (280,00 €) ; sans
    // TD1 dans le recalcul (S = 8 000 → 400,00 € : 100,00 €) ; TD2 seule à 5 % (100,00 €) ou à 8 % (160,00 €). Les affaires figées en
    // janvier (dont TE, en perte, et les affaires sans montant) ne reviennent pas.
    // Choix 1 : « Les lignes figées sans montant restent hors du recalcul (règle 2) ». KG : TG2, 1 000,00 € signée le 22-12 (après la
    // fin du contrat) : recalcul de décembre sur G1 seule (450,00 €), TG, figée sans montant en janvier, exclue ; montant par
    // différence de TG2 : S = 10 000 → 500,00 €, CA 10 000 < 12 000 : 500 − 450 = 50,00 € ; complément 0. Écarte : TG comptée dans le
    // recalcul (recalcul 840,00 €, complément 390,00 €, différence de TG2 920 − 840 = 80,00 €).
    test('second complément du même mois d’origine (KD, février) : recalcul avec l’affaire tardive déjà figée (580,00 €), complément de janvier déduit (150,00 €), complément 130,00 € ; affaire figée sans montant hors du recalcul (KG, TG2 : 50,00 € par différence, complément nul) ; les affaires figées en janvier ne reviennent pas ; arrêté de février figé égal à la lecture indicative', async () => {
      s.TD2 = await signee(s.KD, 'TD2', '2024-12-12', 2000);
      s.TG2 = await signee(s.KG, 'TG2', '2024-12-22', 1000);
      const fevrier = await calcul('2025-02');
      assert.deepEqual(fevrier.commerciaux.flatMap((c) => c.tardives.map((t) => [t.chantierId, t.moisOrigine])).sort(), [[s.TD2.id, '2024-12'], [s.TG2.id, '2024-12']].sort(), 'seules TD2 et TG2 sont tardives');
      const kd = de(fevrier, s.KD);
      const [k] = kd.complements;
      assert.deepEqual(valeurs({ ...k, lignes: [] }), ['2024-12', 'ARRETE', 580, 300, 150, 130, [], []]);
      assert.deepEqual(k.lignes.map((l) => l.chantierId), [s.TD2.id]);
      proche(k.lignes[0].montantIndicatif, 580 * 2000 / 11000, 'part de TD2');
      assert.deepEqual([kd.montantCalcule, kd.totalComplements, kd.montantDu], [0, 130, 130]);
      assert.deepEqual(de(fevrier, s.KG).complements.map(valeurs), [['2024-12', 'ARRETE', 450, 450, 0, 0, [], [[s.TG2.id, 'APRES_FIN_CONTRAT', 50]]]]);
      for (const c of fevrier.commerciaux.filter((x) => ![s.KD.id, s.KG.id].includes(x.commercial.id))) assert.deepEqual([c.complements, c.totalComplements], [[], 0], `${c.commercial.name} : aucun complément en février`);
      const cree = await ok(arreter('2025-02'), 201);
      s.arreteFevrier = cree.id;
      figeCommeIndicatif(await calcul('2025-02'), fevrier);
      assert.deepEqual((await complementsFiges('2025-02')).sort(), [[s.KD.id, '2024-12', 'ARRETE', '580', '300.00', '150.00', '130.00'], [s.KG.id, '2024-12', 'ARRETE', '450', '450.00', '0.00', '0.00']].sort());
      assert.deepEqual(await ligneFigee(s.TG2), [{ source: 'COMPLEMENT', moisOrigine: '2024-12', commercialId: s.KG.id, mois: '2025-02', part: null, motif: 'APRES_FIN_CONTRAT', difference: 50, versionId: s.PG.versions[0] }]);
      assert.deepEqual((await ligneFigee(s.TD2)).map((l) => [l.source, l.moisOrigine, l.mois, l.commercialId]), [['COMPLEMENT', '2024-12', '2025-02', s.KD.id]]);
      assert.deepEqual((await ligneFigee(s.TD1)).map((l) => [l.source, l.moisOrigine, l.mois]), [['COMPLEMENT', '2024-12', '2025-01']], 'TD1 reste figée sur le relevé de janvier');
    });

    // § 2.7 (« liste des arrêtés ») et choix 7 : montant dû total de chaque arrêté, somme des montants dus figés, compléments et
    // régularisations compris : février 130,00 € ; janvier 1 526,91 € ; décembre 2 960,00 € ; novembre 150,00 € (le seul
    // complément de 08-2024) ; octobre 50,00 €. Écarte : un total réduit aux montants calculés du mois (novembre 0,00 €, février
    // 0,00 €, janvier 100,01 €).
    test('liste des arrêtés : montant dû total de chaque arrêté, compléments et régularisations compris (février 130,00 €, janvier 1 526,91 €, décembre 2 960,00 €, novembre 150,00 €, octobre 50,00 €)', async () => {
      const liste = await ok(appeler('get', '/commissions/arretes'));
      assert.deepEqual(liste.map((a) => [a.mois, a.commerciaux, a.montantDu]), [['2025-02', 10, 130], ['2025-01', 11, 1526.91], ['2024-12', 10, 2960], ['2024-11', 2, 150], ['2024-10', 1, 50]]);
      assert.deepEqual(await ok(appeler('get', '/commissions/arretes', undefined, auth('DIR'))), liste, 'le directeur lit la même liste');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Figé en base (choix 10)
    // ------------------------------------------------------------------------------------------------------------------

    // Choix 10 : « Ni modification, ni suppression, ni vidage » ; règle 5 (« après l'arrêté, rien ne la change »). Écarte : un
    // complément réécrit, supprimé ou vidé en SQL direct (TRUNCATE ne passe pas par les déclencheurs de ligne).
    test('figé en base : UPDATE, DELETE et TRUNCATE refusés sur ComplementCommission', async () => {
      const { rows: [complement] } = await sql.query(`SELECT c."id" FROM "ComplementCommission" c JOIN "ReleveCommission" r ON r."id" = c."releveId" WHERE r."arreteId" = $1 AND r."commercialId" = $2`, [s.arreteFevrier, s.KD.id]);
      for (const affectation of [`"montant" = 0`, `"recalculExact" = 0`, `"moisOrigine" = '2024-11'`]) {
        const modif = await essai([[`UPDATE "ComplementCommission" SET ${affectation} WHERE "id" = $1`, [complement.id]]]);
        assert.ok(modif?.message.includes(MESSAGE_BASE.modification), `modification (${affectation}) refusée : ${JSON.stringify(modif)}`);
      }
      const suppr = await essai([['DELETE FROM "ComplementCommission" WHERE "id" = $1', [complement.id]]]);
      assert.ok(suppr?.message.includes(MESSAGE_BASE.suppression), `suppression refusée : ${JSON.stringify(suppr)}`);
      const vidage = await essai([['TRUNCATE "ComplementCommission"']]);
      assert.ok(vidage?.message.includes(MESSAGE_BASE.vidage), `vidage refusé : ${JSON.stringify(vidage)}`);
      assert.deepEqual((await complementsFiges('2025-02')).filter(([id]) => id === s.KD.id), [[s.KD.id, '2024-12', 'ARRETE', '580', '300.00', '150.00', '130.00']], 'complément inchangé');
    });

    // Choix 10 : « un complément, ou une ligne de complément, ne s'insère que sur un relevé du dernier arrêté, pour un mois
    // d'origine antérieur ; une ligne de complément exige le complément de son mois d'origine sur le même relevé (contrôle différé à
    // la fin de la transaction) ». Dernier arrêté : février 2025. Témoins admis (transactions annulées) : complément de 11-2024 sur
    // le relevé de février de KD ; ligne de complément écrite avant son complément, contrôle différé joué (SET CONSTRAINTS ALL
    // IMMEDIATE). Écarte : une insertion sur le relevé d'un arrêté ancien (janvier) ; un mois d'origine égal ou postérieur au mois
    // de l'arrêté ; une ligne de complément sans complément validée ; un contrôle immédiat qui refuserait la ligne écrite avant son
    // complément.
    test('insertions en base : complément ou ligne de complément refusés sur le relevé d’un arrêté ancien ou pour un mois d’origine non antérieur ; ligne de complément sans complément refusée à la fin de la transaction (contrôle différé), admise avec son complément', async () => {
      const releveFevrier = (await releveDe('2025-02', s.KD)).id;
      const releveJanvier = (await releveDe('2025-01', s.KA)).id;
      s.libre = await poserAffaire({ commercial: s.KD, nom: 'libre', vendu: 100, creeLe: '2024-11-03T09:00:00.000Z' });
      const complement = (releveId, mois, valeurs = ['0', '0', '0', '0'], statut = 'ARRETE') => [`INSERT INTO "ComplementCommission" ("id", "releveId", "moisOrigine", "statutOrigine", "recalculExact", "montantArreteOrigine", "complementsAnterieurs", "montant")
        VALUES ($1, $2, $3, $4, $5::numeric, $6::numeric, $7::numeric, $8::numeric)`, [randomUUID(), releveId, mois, statut, ...valeurs]];
      const ligne = (releveId, source, mois) => [`INSERT INTO "LigneArreteCommission" ("id", "releveId", "chantierId", "chantierNom", "jourPlan", "faitGenerateur", "jourFaitGenerateur", "bareme", "nature", "base", "chiffreAffaires", "detailBase", "motifSansMontant", "source", "moisOrigine")
        VALUES ($1, $2, $3, 'TEST libre', '2024-11-03', 'FIN_TRAVAUX', '2024-11-20', 'STANDARD', 'MARGE', 100, 100, '{}'::jsonb, 'SANS_PLAN', $4, $5)`, [randomUUID(), releveId, s.libre.id, source, mois]];
      // Témoins admis.
      assert.equal(await essai([complement(releveFevrier, '2024-11')]), null, 'témoin : complément de 11-2024 sur le relevé de février admis');
      assert.equal(await essai([ligne(releveFevrier, 'COMPLEMENT', '2024-11'), complement(releveFevrier, '2024-11'), ['SET CONSTRAINTS ALL IMMEDIATE']]), null, 'témoin : ligne écrite avant son complément, admise');
      // Relevé d'un arrêté ancien, mois d'origine non antérieur.
      for (const [quoi, requete, message] of [
        ['complément sur le relevé de janvier', complement(releveJanvier, '2024-11'), MESSAGE_BASE.complementHorsArrete],
        ['complément de 02-2025 sur le relevé de février', complement(releveFevrier, '2025-02'), MESSAGE_BASE.complementHorsArrete],
        ['complément de 03-2025 sur le relevé de février', complement(releveFevrier, '2025-03'), MESSAGE_BASE.complementHorsArrete],
        ['ligne de complément sur le relevé de janvier', ligne(releveJanvier, 'COMPLEMENT', '2024-11'), MESSAGE_BASE.ligneHorsArrete],
        ['ligne de complément de 02-2025 sur le relevé de février', ligne(releveFevrier, 'COMPLEMENT', '2025-02'), MESSAGE_BASE.ligneHorsArrete],
        ['ligne de complément sans mois d’origine', ligne(releveFevrier, 'COMPLEMENT', null), MESSAGE_BASE.ligneHorsArrete],
      ]) {
        const refus = await essai([requete]);
        assert.equal(refus?.code, '23514', `${quoi} : ${JSON.stringify(refus)}`);
        assert.ok(refus.message.includes(message), `${quoi} : ${refus.message}`);
      }
      // Ligne de complément sans complément : écrite dans la transaction (contrôle différé), refusée à sa validation.
      await sql.query('BEGIN');
      let refusFin = null;
      try {
        const [texte, params] = ligne(releveFevrier, 'COMPLEMENT', '2024-11');
        await sql.query(texte, params);
        assert.equal((await sql.query('SELECT count(*)::int AS n FROM "LigneArreteCommission" WHERE "chantierId" = $1', [s.libre.id])).rows[0].n, 1, 'ligne écrite dans la transaction : contrôle différé');
        await sql.query('COMMIT');
      } catch (erreur) {
        refusFin = erreur;
      } finally {
        await sql.query('ROLLBACK').catch(() => {});
      }
      assert.equal(refusFin?.code, '23514', `ligne de complément sans complément validée : ${refusFin?.message}`);
      assert.ok(refusFin.message.includes(MESSAGE_BASE.ligneSansComplement), refusFin.message);
      assert.equal((await sql.query('SELECT count(*)::int AS n FROM "LigneArreteCommission" WHERE "chantierId" = $1', [s.libre.id])).rows[0].n, 0, 'rien n’est écrit');
      assert.equal((await sql.query('SELECT count(*)::int AS n FROM "ComplementCommission" c JOIN "ReleveCommission" r ON r."id" = c."releveId" WHERE r."arreteId" = $1', [s.arreteFevrier])).rows[0].n, 2, 'les deux compléments de février, sans plus');
      s.ligne = ligne; s.complement = complement; s.releveFevrier = releveFevrier;
    });

    // Choix 10 : « tous ≥ 0 ; un par relevé et mois d'origine » ; « moisOrigine (obligatoire pour COMPLEMENT, interdit pour MOIS) » ;
    // source MOIS ou COMPLEMENT ; statut ARRETE ou REPUTE_ARRETE ; total des compléments du relevé ≥ 0. Les contraintes de la ligne
    // sont éprouvées en mode réplica (déclencheurs muets), pour qu'elles seules refusent ; celles du complément, sur le relevé du
    // dernier arrêté (le déclencheur d'insertion admet). Écarte : une contrainte absente, que seul un déclencheur suppléerait.
    test('contraintes en base : source et mois d’origine de la ligne figée, montants du complément positifs ou nuls, statut, mois d’origine au format AAAA-MM, un complément par relevé et mois d’origine, total des compléments du relevé positif ou nul', async () => {
      const { ligne, complement, releveFevrier } = s;
      for (const [quoi, requete, contrainte] of [
        ['source inconnue', ligne(releveFevrier, 'AUTRE', null), /LigneArreteCommission_(source|mois_origine)_check/],
        ['source MOIS avec un mois d’origine', ligne(releveFevrier, 'MOIS', '2024-12'), /LigneArreteCommission_mois_origine_check/],
        ['source COMPLEMENT, mois d’origine 2024-13', ligne(releveFevrier, 'COMPLEMENT', '2024-13'), /LigneArreteCommission_mois_origine_check/],
      ]) {
        const refus = await essai([requete], { replica: true });
        assert.equal(refus?.code, '23514', `${quoi} : ${JSON.stringify(refus)}`);
        assert.match(refus.message, contrainte, quoi);
      }
      assert.equal(await essai([ligne(releveFevrier, 'MOIS', null)], { replica: true }), null, 'témoin : ligne du mois sans mois d’origine admise');
      for (const [quoi, requete, contrainte] of [
        ['montant négatif', complement(releveFevrier, '2024-11', ['0', '0', '0', '-0.01']), /ComplementCommission_montants_check/],
        ['montant arrêté négatif', complement(releveFevrier, '2024-11', ['0', '-0.01', '0', '0']), /ComplementCommission_montants_check/],
        ['compléments antérieurs négatifs', complement(releveFevrier, '2024-11', ['0', '0', '-0.01', '0']), /ComplementCommission_montants_check/],
        ['recalcul négatif', complement(releveFevrier, '2024-11', ['-0.000000000000000000000000000001', '0', '0', '0']), /ComplementCommission_montants_check/],
        ['statut inconnu', complement(releveFevrier, '2024-11', undefined, 'OUVERT'), /ComplementCommission_statut_origine_check/],
        ['mois d’origine 2024-1', complement(releveFevrier, '2024-1'), /ComplementCommission_mois_origine_check/],
      ]) {
        const refus = await essai([requete]);
        assert.equal(refus?.code, '23514', `${quoi} : ${JSON.stringify(refus)}`);
        assert.match(refus.message, contrainte, quoi);
      }
      const doublon = await essai([complement(releveFevrier, '2024-12')]);
      assert.equal(doublon?.code, '23505', `second complément de 12-2024 sur le même relevé : ${JSON.stringify(doublon)}`);
      assert.match(doublon.message, /ComplementCommission_releveId_moisOrigine_key/);
      const releveNegatif = await essai([[`INSERT INTO "ReleveCommission" ("id", "arreteId", "commercialId", "commercialNom", "superAdmin", "baseStandard", "baseReduite", "poidsStandard", "poidsReduit", "chiffreAffaires", "versions", "objectifs", "commissionExacte", "totalExact", "montantDu", "totalComplements")
        VALUES ($1, $2, $3, 'TEST', false, 0, 0, 0, 0, 0, '[]'::jsonb, '{}'::jsonb, 0, 0, 0, -0.01)`, [randomUUID(), s.arreteFevrier, comptes.COM.id]]]);
      assert.equal(releveNegatif?.code, '23514', `total des compléments négatif : ${JSON.stringify(releveNegatif)}`);
      assert.match(releveNegatif.message, /ReleveCommission_total_complements_check/);
    });

    // Choix 10 : « moisOrigine (obligatoire pour COMPLEMENT, interdit pour MOIS) ». La contrainte seule (mode réplica, déclencheurs
    // muets) doit refuser une ligne de complément sans mois d'origine, comme elle refuse un mois d'origine mal formé : le déclencheur
    // d'insertion la refuse déjà (test précédent), mais une contrainte CHECK dont l'expression vaut NULL est satisfaite. Écarte : une
    // contrainte qui laisse passer NULL (« "source" = 'COMPLEMENT' AND "moisOrigine" ~ … » vaut NULL quand le mois d'origine manque).
    test('contrainte en base : une ligne de source COMPLEMENT sans mois d’origine est refusée par la contrainte seule (mode réplica)', async () => {
      const refus = await essai([s.ligne(s.releveFevrier, 'COMPLEMENT', null)], { replica: true });
      assert.equal(refus?.code, '23514', `source COMPLEMENT sans mois d’origine, contrainte seule : ${JSON.stringify(refus)}`);
      assert.match(refus.message, /LigneArreteCommission_mois_origine_check/);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Mars et avril 2025 : tests de l'audit des montants (lectures plausibles que les tests précédents ne séparaient pas)
    // ------------------------------------------------------------------------------------------------------------------

    // Mars 2025, premier mois ouvert (du 01-03 au 31-03), après l'arrêté de février :
    //  - A1, choix 13 (« Affaire tardive en perte, une fois figée : elle reste dans le recalcul de son mois d'origine […] et réduit
    //    donc les compléments suivants de ce mois ») : KE (10 %), décembre : E1 5 000,00 € (500,00 € arrêtés), TE en perte (− 600,
    //    figée en janvier, part nulle, complément 0). TE2, 1 000,00 € signée le 11-12-2024 : recalcul S = 5 000 − 600 + 1 000 = 5 400
    //    → 540,00 € ; complément 540 − 500 − 0 = 40,00 € ; part de TE2 540 × 1 000 / 6 000 = 90,00 €. Écarte : TE exclue des
    //    recalculs une fois figée (S = 6 000 → 600,00 € : 100,00 €).
    //  - A2, choix 3 (« arrondi au centime du total exact figé du relevé de k (commission et primes, hors compléments et
    //    régularisations) ») : KA, janvier : A2 1 000,10 € → 50,005 € exact, 50,01 € ; régularisation de + 12,34 € et complément de
    //    210,01 € figés sur ce relevé. TA3, 1 000,00 € signée le 15-01-2025 : recalcul S = 2 000,10 → 100,005 €, arrondi 100,01 € ;
    //    complément 100,01 − 50,01 = 50,00 €. Écarte : le montant dû moins les compléments, régularisation comprise (62,35 € :
    //    37,66 €) ; le total exact non arrondi (50,005 € : 50,005 €).
    //  - A3, Q-I-2 B (« Celui du jour de la commande ») et règle 4 (chantier sans devis signé : plan en vigueur à sa création) : KX
    //    (V1 du 01-01-2024 : 5 % puis 8 % ; V2 du 16-12-2024 : 3 %). TX3, chantier sans devis créé le 20-11-2024 (V1), clos le
    //    20-12-2024 (V2), vendu 1 000,00 €, sans coût : marge 1 000. Recalcul : X1 9 000 (V1), TX 2 000 (V2, figée), TX3 1 000 (V1) ;
    //    S = 12 000 ; V1 → 660,00 €, V2 → 360,00 € ; (660 × 9 000 + 360 × 2 000 + 660 × 1 000) / 12 000 = 610,00 € ; complément
    //    610 − 450 − 84,55 = 75,45 €. Écarte : la version du jour du fait générateur (TX3 en V2 : 585,00 €, complément 50,45 €).
    //  - A4, Q-I-16 (« Fin du contrat, préavis compris ») : KG (fin du contrat le 10-12-2024). TG4, 1 000,00 € signée le 10-12-2024,
    //    jour de la fin du contrat : comptée ; recalcul G1 9 000 + TG4 1 000 = 10 000 → 500,00 € (CA 10 000 < 12 000) ; complément
    //    500 − 450 − 0 = 50,00 €. Écarte : l'affaire du dernier jour du contrat exclue (complément 0).
    //  - A5, choix 1 (« lignes de source COMPLEMENT, même mois d'origine ») : K1 (5 % puis 8 %). TN2 (1 000,00 €, 13-11-2024) :
    //    recalcul de novembre TN 2 000 (figée) + TN2 1 000 = 3 000 → 150,00 € ; complément 150 − 0 − 100 = 50,00 €. TK2 (1 000,00 €,
    //    30-12-2024) : recalcul de décembre A0 4 000 + TK1 1 000 (figée) + TK2 1 000 = 6 000 → 300,00 € ; complément 300 − 200 − 50
    //    = 50,00 €. Écarte : les affaires déjà payées d'un autre mois d'origine comptées (novembre 4 000 → 100,00 € ; décembre
    //    8 000 → 150,00 €).
    //  - A6, choix 2 et 4 (« sans relevé de k : version du premier jour de k » ; « premier jour selon la coupure figée du premier
    //    arrêté, et non la coupure du jour ») : KR, plan à 10 % et objectif de CA de 2 000,00 €, trois versions : V0 du 01-01-2024
    //    (prime 999,00 €), V1 du 20-06-2024 (prime 100,00 €), V2 du 20-07-2024 (prime 555,00 €). TR, 3 000,00 € signée le 10-07-2024
    //    (mois réputé arrêté 07-2024, premier jour 01-07-2024, sans coupure au premier arrêté) : recalcul 300 + 100 (V1) = 400,00 € ;
    //    complément 400,00 €, le même avec une coupure du jour de 10. Écarte : un mois réputé arrêté sans objectifs (300,00 €) ; le
    //    premier jour selon la coupure du jour (11-06-2024, V0 : 1 299,00 €) ; la version du dernier jour (31-07-2024, V2 : 855,00 €).
    //  - A7, choix 7 (« la garde de Q-I-21 est inchangée ») : régularisation de − 40,00 € pour KA, sans alerte (montant dû
    //    0 + 50,00 − 40,00 = 10,00 €) ; l'arrêté de mars passe (201), relevé figé égal à la lecture indicative. Écarte : une garde qui
    //    ignorerait les compléments (− 40,00 € : 409).
    //  - Préparation d'avril, règle 1 du corps de #1080 (« une affaire en perte réduit la base du mois ») : KE, affaires de mars EM1
    //    (2 000,00 €, signée le 05-03-2025) et EP (sans devis, close le 10-03-2025, vendu 100,00 €, achats 300,00 € : − 200) ;
    //    montant calculé de mars 1 800 × 10 % = 180,00 € ; montant dû 180 + 40 = 220,00 €.
    test('audit des montants, mars 2025 : perte figée gardée (KE, 40,00 €), montant arrêté hors régularisation, arrondi (KA, 50,00 €), version du jour du plan (KX, 75,45 €), affaire du jour de fin du contrat (KG, 50,00 €), mois d’origine distincts (K1), objectifs d’un mois réputé arrêté (KR, 400,00 €), garde de Q-I-21 avec les compléments (arrêté 201)', async () => {
      s.TE2 = await signee(s.KE, 'TE2', '2024-12-11', 1000);
      s.TA3 = await signee(s.KA, 'TA3', '2025-01-15', 1000);
      s.TX3 = await poserAffaire({ commercial: s.KX, nom: 'TX3', vendu: 1000, statut: 'TERMINE', premiereCloture: '2024-12-20', creeLe: '2024-11-20T09:00:00.000Z' });
      s.TG4 = await signee(s.KG, 'TG4', '2024-12-10', 1000);
      s.TN2 = await signee(s.K1, 'TN2', '2024-11-13', 1000);
      s.TK2 = await signee(s.K1, 'TK2', '2024-12-30', 1000);
      s.KR = await nouveauCommercial('KR');
      s.PR = await planDe(s.KR, [
        ['2024-01-01', { baremeStandard: PLAT(10), objectifCaMensuel: 2000, primeObjectifCa: 999 }],
        ['2024-06-20', { baremeStandard: PLAT(10), objectifCaMensuel: 2000, primeObjectifCa: 100 }],
        ['2024-07-20', { baremeStandard: PLAT(10), objectifCaMensuel: 2000, primeObjectifCa: 555 }],
      ]);
      s.TR = await signee(s.KR, 'TR', '2024-07-10', 3000);
      s.EM1 = await signee(s.KE, 'EM1', '2025-03-05', 2000);
      s.EP = await poserAffaire({ commercial: s.KE, nom: 'EP', vendu: 100, statut: 'TERMINE', premiereCloture: '2025-03-10', creeLe: '2025-02-01T09:00:00.000Z', achats: [['2025-03-01', 300]] });
      const mars = await calcul('2025-03');
      assert.deepEqual([mars.statut, mars.premierJour, mars.dernierJour], ['OUVERT', '2025-03-01', '2025-03-31']);
      const ke = de(mars, s.KE);
      assert.deepEqual(ke.complements.map(valeurs), [['2024-12', 'ARRETE', 540, 500, 0, 40, [[s.TE2.id, 90]], []]], 'A1 : TE, en perte et figée, reste dans le recalcul');
      assert.deepEqual([ke.montantCalcule, ke.totalComplements, ke.montantDu], [180, 40, 220]);
      const ka = de(mars, s.KA);
      assert.deepEqual(ka.complements.map(valeurs), [['2025-01', 'ARRETE', 100.005, 50.01, 0, 50, [[s.TA3.id, 50]], []]], 'A2 : montant arrêté de janvier 50,01 €, hors régularisation et complément');
      const kx = de(mars, s.KX);
      assert.deepEqual(kx.complements.map(valeurs), [['2024-12', 'ARRETE', 610, 450, 84.55, 75.45, [[s.TX3.id, 55]], []]], 'A3 : TX3 en V1, version du jour de sa création');
      assert.equal(kx.complements[0].lignes[0].version.id, s.PX.versions[0]);
      const kg = de(mars, s.KG);
      assert.deepEqual(kg.complements.map(valeurs), [['2024-12', 'ARRETE', 500, 450, 0, 50, [[s.TG4.id, 50]], []]], 'A4 : affaire du jour de la fin du contrat comptée');
      const k1 = de(mars, s.K1);
      assert.deepEqual(k1.complements.map(valeurs), [['2024-11', 'ARRETE', 150, 0, 100, 50, [[s.TN2.id, 50]], []], ['2024-12', 'ARRETE', 300, 200, 50, 50, [[s.TK2.id, 50]], []]], 'A5 : chaque recalcul avec les seules affaires déjà payées de son mois d’origine');
      const kr = de(mars, s.KR);
      assert.deepEqual(kr.complements.map(valeurs), [['2024-07', 'REPUTE_ARRETE', 400, 0, 0, 400, [[s.TR.id, 300]], []]], 'A6 : objectifs de V1, version du 01-07-2024');
      await regler('COMMANDE', 10);
      try {
        assert.deepEqual(de(await calcul('2025-03'), s.KR).complements.map(valeurs), [['2024-07', 'REPUTE_ARRETE', 400, 0, 0, 400, [[s.TR.id, 300]], []]], 'A6 : coupure du jour 10, premier jour du mois réputé inchangé');
      } finally {
        await regler('COMMANDE', null);
      }
      const regul = await ok(appeler('post', '/commissions/regularisations', { commercialId: s.KA.id, montant: '-40,00', motif: 'TEST régularisation négative I2b2b audit', jour: '15-03-2025' }), 201);
      assert.equal(regul.alerte, null, 'A7 : montant dû de KA positif, compléments compris');
      const indicatif = await calcul('2025-03');
      assert.deepEqual([de(indicatif, s.KA).montantCalcule, de(indicatif, s.KA).totalComplements, de(indicatif, s.KA).totalRegularisations, de(indicatif, s.KA).montantDu], [0, 50, -40, 10]);
      s.arreteMars = (await ok(arreter('2025-03'), 201)).id;
      figeCommeIndicatif(await calcul('2025-03'), indicatif);
      const releveKA = await releveDe('2025-03', s.KA);
      assert.deepEqual([releveKA.du, releveKA.complements, releveKA.regularisations], ['10.00', '50.00', '-40.00']);
    });

    // Avril 2025, A8 : règle 1 du corps de #1080 (« une affaire en perte réduit la base du mois ») et choix 1 (« affaires comptées
    // figées par l'arrêté de k (lignes de source MOIS) ») : KE, mars arrêté (EM1 2 000, EP − 200, part nulle : 180,00 €). TE3,
    // 1 000,00 € signée le 20-03-2025 : recalcul S = 2 000 − 200 + 1 000 = 2 800 → 280,00 € ; complément 280 − 180 = 100,00 € ; part
    // de TE3 280 × 1 000 / 3 000. Écarte : la ligne du mois en perte (part nulle) hors du recalcul (S = 3 000 → 300,00 € : 120,00 €).
    test('audit des montants, avril 2025 : ligne du mois en perte gardée dans le recalcul (KE, complément de 03-2025 de 100,00 €)', async () => {
      s.TE3 = await signee(s.KE, 'TE3', '2025-03-20', 1000);
      const avril = await calcul('2025-04');
      const [k] = de(avril, s.KE).complements;
      assert.deepEqual(valeurs({ ...k, lignes: [] }), ['2025-03', 'ARRETE', 280, 180, 0, 100, [], []]);
      assert.deepEqual(k.lignes.map((l) => l.chantierId), [s.TE3.id]);
      proche(k.lignes[0].montantIndicatif, 280 * 1000 / 3000, 'part de TE3');
    });

    // R1 de l'audit des montants : § 3.10 du cadrage, version 3 (« refait sur ses données figées ») et § 2.5 (« par commercial :
    // date de fin du contrat appliquée ») ; réponse de Nelson à Q-I-16 (« Fin du contrat, préavis compris »). KG, relevé de
    // décembre : date de fin du contrat appliquée 10-12-2024 (G1 comptée ; TG et TG2, après cette date, figées sans montant). Le super
    // administrateur reporte la date du compte au 15-04-2025 (au-delà du dernier jour arrêté, 31-03-2025 : admis). TG3, 1 000,00 €
    // signée le 21-12-2024, après la date appliquée à décembre : sans montant, comme TG2 ; recalcul G1 9 000 + TG4 1 000 (figée en
    // mars) = 10 000 → 500,00 € ; complément 500 − 450 − 50 = 0 ; montant par différence 11 000 → 580,00 €, 580 − 500 = 80,00 €.
    // Écarte : la date du compte au jour du calcul (TG3 payée : recalcul 580,00 €, complément 80,00 €), qui paierait TG3 et non TG2,
    // de même mois et postérieures à la même date appliquée.
    test('R1 de l’audit des montants : date de fin du contrat figée sur le relevé du mois d’origine (KG, TG3 sans montant malgré la date du compte reportée au 15-04-2025), arrêté d’avril figé égal à la lecture indicative', async () => {
      assert.equal((await ok(appeler('patch', `/users/${s.KG.id}/fin-contrat`, { dateFinContrat: '15-04-2025' }))).dateFinContrat, '2025-04-15');
      s.TG3 = await signee(s.KG, 'TG3', '2024-12-21', 1000);
      const avril = await calcul('2025-04');
      const kg = de(avril, s.KG);
      assert.equal(kg.dateFinContrat, '2025-04-15', 'témoin : date du compte reportée');
      assert.deepEqual(kg.complements.map(valeurs), [['2024-12', 'ARRETE', 500, 450, 50, 0, [], [[s.TG3.id, 'APRES_FIN_CONTRAT', 80]]]]);
      s.arreteAvril = (await ok(arreter('2025-04'), 201)).id;
      figeCommeIndicatif(await calcul('2025-04'), avril);
      assert.deepEqual(await ligneFigee(s.TG3), [{ source: 'COMPLEMENT', moisOrigine: '2024-12', commercialId: s.KG.id, mois: '2025-04', part: null, motif: 'APRES_FIN_CONTRAT', difference: 80, versionId: s.PG.versions[0] }]);
    });
  });
}
