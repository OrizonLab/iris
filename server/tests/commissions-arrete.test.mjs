// Lot (i), sous-lot I-2b-1 : arrêté des commissions et relevé figé, côté serveur (cadrage d'I-2b, version 3, #1080, commentaire
// 8145394636, sections 2 (I-2b-1), 4 (conservation) et 5 (droits) ; la section 3, compléments et régularisations, est I-2b-2 ;
// consigne de Claude Code du 28-12-2026 au rédacteur des tests, commit de code 8f655a9b).
//
// Décisions appliquées :
//  - réponse de Nelson du 27-12-2026 à Q-I-4, « Arrêté, puis complément ou correction » : le super administrateur arrête chaque
//    mois, un seul arrêté pour tous les commerciaux ; un arrêté ne s'annule jamais ; règles 2, 5, 9 et 10 du corps de #1080
//    (Q-I-11, « Oui, telles quelles ») : une affaire figée ne compte plus ailleurs ; base figée à l'arrêté ; relevé « état
//    préparatoire à la paie » ; lecture par l'administration, le commercial lit ses lignes (Q-I-9) ;
//  - Q-I-16, « Fin du contrat, préavis compris » (lecture retenue : jamais dans un mois arrêté) ; Q-I-19, « Mois ajusté,
//    objectifs entiers » (transitions, R-I2-6, R-I2b-3) ; R-1096-3 (montant par différence après la date de fin du contrat) ;
//    R-1100-1 (poids de la répartition figés) ; R-1100-2 a (détail des avoirs déduits, chantier ou intervention du devis) ;
//  - QN-C6 A du 18-12-2026 et réserve R-C6 : journal REMUNERATION et PRIME_COMMERCIAL gardé dix ans, règle (d) (cadrage § 4) ;
//  - choix par défaut du cadrage, à confirmer : mois antérieurs au premier arrêté réputés arrêtés, leur prime de suivi refusée ;
//    super administrateur « aussi commercial » qui fige ses propres lignes (exception au choix 8 de #1081, § 2.1) ; lecture
//    retenue des transitions (quand la clé du jour est arrêtée, les jours restants vont à la clé suivante) ; date de fin saisie à
//    une sortie portée au lendemain du dernier jour arrêté.
//
// Ce que le fichier prouve, par des requêtes HTTP réelles (POST et GET /api/commissions/arretes, GET /api/commissions,
// GET /api/commissions/mes-commissions, PUT /api/commerciaux/:id/prime-mensuelle, PATCH /api/users/:id/fin-contrat, /actif et
// /est-commercial, DELETE /api/users/:id, GET /api/journal-administration) et du SQL direct sur une base PostgreSQL jetable propre
// au fichier : chaque refus avec son statut, son texte exact et sans aucune écriture (empreinte de toute la base) ; chaque montant
// figé calculé à la main dans le test, avec en commentaire la lecture qu'il écarte ; la base qui refuse modification, suppression
// et vidage.
//
// Ordre : les arrêtés se suivent mois après mois et ne s'annulent jamais ; les tests de ce fichier forment donc un scénario,
// joué dans l'ordre (tests d'une même suite, séquentiels) : avril 2025 (premier arrêté, à la commande), mai 2025 (fin des
// travaux, deux arrêtés simultanés), juin 2025 (jour de coupure 20), puis juillet 2025 premier mois ouvert (jour de coupure 25).
// Mois de 2025 : toujours terminés, quel que soit le jour de l'exécution.
//
// Données : comme commissions-calcul.test.mjs, les pièces datées (signature d'un devis, première clôture, facture, avoir,
// règlement, achat, pointage, version et attribution d'un plan) sont posées en SQL direct, en mode réplica (SET LOCAL
// session_replication_role), à des jours passés que l'API n'écrit pas.
//
// Fichier propre au lot, avec sa base jetable copiée du modèle migré (aides/base-modele.mjs). Sans TEST_DATABASE_URL, il
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Sous-lot I-2b-1 : arrêté des commissions et relevé figé (droits, conditions, relevé figé, transitions, mois réputés arrêtés, affaires tardives, gardes, figé en base, journal gardé dix ans)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts : textes du code du lot (commissions/arreteRoutes.ts, arretes.ts, calcul.ts, moisCommission.ts,
// utilisateurs/equipes.ts, finContrat.ts, comptes.ts) et des gardes existantes (http/gardes.ts, http/auth.ts).
const REFUS = {
  mois: 'Mois de commission invalide (attendu « AAAA-MM »).',
  superAdmin: 'Accès réservé au super administrateur',
  administration: 'Accès réservé aux administrateurs',
  pasCommercial: 'Accès réservé aux commerciaux.',
  authentification: 'Authentification requise',
  sansFaitGenerateur: 'Le fait générateur des commissions n’est pas réglé (Administration > Plans commerciaux) : aucune commission n’est calculée.',
  deja: 'Ce mois de commission est déjà arrêté.',
  anterieur: 'Ce mois précède le premier arrêté : il est réputé arrêté, sans relevé.',
  ordre: (mmaaaa) => `Les mois s'arrêtent dans l'ordre : le prochain mois à arrêter est ${mmaaaa}.`,
  nonTermine: (jjmmaaaa) => `Ce mois de commission n'est pas terminé : il s'arrête à partir du ${jjmmaaaa}.`,
  primeArretee: 'Ce mois de commission est arrêté, ou réputé arrêté : sa prime de suivi ne se modifie plus.',
  periode: 'Période invalide (attendu "YYYY-MM").',
  finArretee: (jjmmaaaa) => `La date de fin du contrat ne peut tomber dans un mois de commission arrêté : au plus tôt le ${jjmmaaaa}.`,
  // Décompte des données tracées de la suppression d'un compte (comptes.ts) ; la clé RESTRICT seule rend l'autre message.
  donneesTracees: 'Ce compte est l’auteur de données tracées : le supprimer effacerait une preuve de traçabilité. Désactivez-le plutôt pour lui retirer l’accès.',
};
const INTITULE = 'Relevé de commissions : état préparatoire à la paie, ne vaut pas bulletin de paie';
const METHODE = 'Prorata des affaires positives, réponse de Nelson du 28-12-2026 à R-1096-1';
const MENTION_INDICATIVE = 'Montants indicatifs, recalculés à chaque lecture avec les réglages et les données du jour : ils ne sont ni arrêtés ni versés en paie.';
// Texte du choix 12 du sous-lot I-2b-2b (les affaires tardives d'un mois réputé arrêté sont payées par un complément).
const MENTION_REPUTE = 'Mois antérieur au premier arrêté des commissions : réputé arrêté, sans relevé. Les affaires dont le fait générateur y tombe sont reprises au premier mois ouvert, dans un complément calculé pour ce mois.';
const MESSAGE_FIGE = { modification: 'Un arrêté des commissions ne se modifie pas.', suppression: 'Un arrêté des commissions ne se supprime pas.' };
const MESSAGE_JOURNAL_REMUNERATION = 'Journal des paramètres et des droits : une entrée de la rémunération des commerciaux ne se supprime qu\'au-delà de dix ans après la plus tardive de deux dates, le 31-12 de son année ou la clôture de l\'exercice qui la contient, une fois cet exercice connu';
const MESSAGE_JOURNAL_DUREE = 'Journal des paramètres et des droits : une entrée ne se supprime qu\'au-delà de la durée de conservation';
// Barèmes des versions (tranches d'I-1a : plafond en euros, null pour la dernière ; taux en %).
const PROGRESSIF = [{ plafond: 10000, taux: 5 }, { plafond: null, taux: 8 }];
const PLAT = (taux) => [{ plafond: null, taux }];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const proche = (obtenu, attendu, quoi) => assert.ok(typeof obtenu === 'number' && Math.abs(obtenu - attendu) < 1e-9, `${quoi} : ${obtenu} au lieu de ${attendu}`);
const fr = (iso) => iso.split('-').reverse().join('-');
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
    const nomBase = `iris_test_i2b1_arrete_${randomBytes(6).toString('hex')}`;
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
    const fuseauSociete = 'Europe/Paris';
    const auth = (cle) => comptes[cle].auth;
    const sa = () => auth('SA');

    const creerCompte = async (role, libelle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `i2b1.${libelle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${s}@iris.test`, name: `TEST ${libelle} ${s}`, role, ...extra } });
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
    const lireCalcul = (mois, en = sa()) => appeler('get', `/commissions?mois=${encodeURIComponent(mois)}`, undefined, en);
    const lireMes = (mois, en) => appeler('get', `/commissions/mes-commissions?mois=${encodeURIComponent(mois)}`, undefined, en);
    const calcul = (mois, en = sa()) => ok(lireCalcul(mois, en));
    const duCommercial = (corps, compte) => corps.commerciaux.find((c) => c.commercial.id === compte.id);
    const pour = async (mois, compte, en = sa()) => {
      const ligne = duCommercial(await calcul(mois, en), compte);
      assert.ok(ligne, `${compte.name} : compte calculé en ${mois}`);
      return ligne;
    };
    const regler = (faitGenerateur, jourCoupure = null) => ok(appeler('put', '/plans-commerciaux/reglages', { faitGenerateur, jourCoupure }));
    const marquer = (compte, periode, suiviAdministratif = true, en = auth('AD')) => appeler('put', `/commerciaux/${compte.id}/prime-mensuelle`, { periode, suiviAdministratif }, en);
    const margeActive = (active) => ok(appeler('put', '/parametres', { margeCommercialeActive: active }));

    // --- Jours de la société (AAAA-MM-JJ) ---
    const jourIso = (decalage = 0, instant = new Date()) => {
      const parties = new Intl.DateTimeFormat('en-CA', { timeZone: fuseauSociete, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
      const v = (type) => Number(parties.find((p) => p.type === type).value);
      return new Date(Date.UTC(v('year'), v('month') - 1, v('day') + decalage)).toISOString().slice(0, 10);
    };
    const horsDuPassageDeMinuit = async () => {
      const parties = new Intl.DateTimeFormat('en-GB', { timeZone: fuseauSociete, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date());
      const v = (type) => Number(parties.find((p) => p.type === type).value);
      const reste = 86_400_000 - ((v('hour') * 60 + v('minute')) * 60 + v('second')) * 1000;
      if (reste < 180_000) await pause(reste + 2_000);
    };

    // --- État de la base ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await sql.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`)).rows.map((t) => t.tablename);
        assert.ok(['ArreteCommission', 'ReleveCommission', 'LigneArreteCommission', 'PrimeMensuelleCommercial', 'JournalAdministration', 'User'].every((t) => tables.includes(t)) && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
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
    const nouvellesEntrees = async (avant) => (await sql.query(`SELECT "id", "domaine", "type", "action", "cibleId", "cibleLibelle", "avant", "apres", "detail", "auteurId", "auteurNom", "concerneSuperAdmin", "createdAt" FROM "JournalAdministration" ORDER BY "createdAt", "id"`)).rows
      .filter((e) => !avant.has(e.id)).map(({ id, ...reste }) => reste);
    const numeroFacture = async (id) => (await sql.query('SELECT "numero" FROM "Facture" WHERE "id" = $1', [id])).rows[0].numero;
    const nombreArretes = async () => (await sql.query('SELECT count(*)::int AS n FROM "ArreteCommission"')).rows[0].n;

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
    // Requête SQL tentée dans une transaction toujours annulée : rend l'erreur (code, message), ou null si la base l'admet.
    const essai = async (texte, params = []) => {
      await sql.query('BEGIN');
      try {
        await sql.query(texte, params);
        return null;
      } catch (erreur) {
        return { code: erreur.code, message: erreur.message };
      } finally {
        await sql.query('ROLLBACK');
      }
    };
    // Plans (structure d'I-1a) : un plan, ses versions datées, l'attribution datée d'un commercial.
    const poserPlan = async (nom = `TEST Plan I2b1 ${suffixe()}`) => {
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
    const planDe = async (compte, versions, { depuis = '2025-01-01', nom } = {}) => {
      const plan = await poserPlan(nom);
      const ids = [];
      for (const [jour, contenu] of versions) ids.push(await poserVersion(plan.id, jour, contenu));
      if (compte) await poserAttribution(compte.id, plan.id, depuis);
      return { ...plan, versions: ids };
    };
    // Affaire : chantier du commercial ; avec `signeLe` (instant), le devis signé (au total HT donné) converti en ce chantier ;
    // `achats` : [[jour, montant HT]] ; `heures` : [[jour, heures, taux horaire]] ; `commercialDevis` : commercial nommé sur le
    // devis (null : aucun, pour un compte dont le relevé est la seule donnée tracée).
    const poserAffaire = async ({
      commercial, nom = 'Affaire', signeLe = null, totalHt = 0, vendu = totalHt, statut = 'EN_COURS', premiereCloture = null,
      creeLe = '2025-01-15T09:00:00.000Z', baremeReduit = false, achats = [], heures = [], commercialDevis = commercial,
    }) => {
      const s = suffixe();
      const chantier = { id: randomUUID(), nom: `TEST I2b1 ${nom} ${s}`, devis: null };
      const requetes = [[
        `INSERT INTO "Chantier" ("id", "nom", "client", "clientId", "dateDebut", "dateFin", "premiereClotureLe", "statut", "budgetGlobalVendu", "baremeReduit", "commercialId", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, '2025-01-02T00:00:00.000Z'::timestamp, $5::timestamp, $6::date, $7, $8::numeric, $9, $10, $11::timestamp, now())`,
        [chantier.id, chantier.nom, clientNom, clientId, premiereCloture, premiereCloture, statut, String(vendu), baremeReduit, commercial.id, creeLe],
      ]];
      if (signeLe) {
        chantier.devis = { id: randomUUID(), dossierId: randomUUID(), numero: `TEST-D-I2B1-${s}`, version: 1 };
        requetes.push(
          [`INSERT INTO "Devis" ("id", "dossierId", "numero", "version", "clientId", "objet", "statut", "totalHt", "totalTva", "totalTtc", "commercialId", "updatedAt")
            VALUES ($1, $2, $3, 1, $4, $5, 'ACCEPTE', $6::numeric, round($6::numeric * 0.2, 2), round($6::numeric * 1.2, 2), $7, now())`,
          [chantier.devis.id, chantier.devis.dossierId, chantier.devis.numero, clientId, `TEST Devis I2b1 ${s}`, String(totalHt), commercialDevis?.id ?? null]],
          [`INSERT INTO "DevisSignature" ("id", "devisId", "enregistreParId", "signataire", "empreinte", "signeLe", "fuseauHoraire") VALUES ($1, $2, $3, 'TEST Signataire I2b1', $4, $5::timestamp, 'Europe/Paris')`,
            [randomUUID(), chantier.devis.id, secours.id, `empreinte-i2b1-${s}`, signeLe]],
          [`INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang") VALUES ($1, $2, $3, 'CHANTIER', $4, 1)`,
            [randomUUID(), chantier.devis.id, chantier.devis.dossierId, chantier.id]],
        );
      }
      for (const [jour, montant] of achats) requetes.push(achat(chantier.id, jour, montant));
      for (const [jour, nbr, taux] of heures) {
        requetes.push([`INSERT INTO "PointageHeure" ("id", "date", "intervenantId", "chantierId", "nbrHeures", "tauxHoraireApplique", "createdById", "updatedById", "updatedAt")
          VALUES ($1, $2::timestamp, $3, $4, $5::numeric, $6::numeric, $7, $7, now())`, [randomUUID(), `${jour}T00:00:00.000Z`, intervenantId, chantier.id, String(nbr), String(taux), secours.id]]);
      }
      await enReplica(...requetes);
      return chantier;
    };
    const achat = (chantierId, jour, montant) => [`INSERT INTO "AchatReel" ("id", "chantierId", "categorieId", "fournisseurId", "createdById", "date", "description", "montantHT", "updatedAt", "updatedById")
      VALUES ($1, $2, $3, $4, $5, $6::timestamp, 'TEST achat I2b1', $7::numeric, now(), $5)`, [randomUUID(), chantierId, categorieId, fournisseurId, secours.id, `${jour}T00:00:00.000Z`, String(montant)]];
    const poserFacture = async ({ chantierId = null, interventionId = null, jour, ht, ttc }) => {
      const id = randomUUID();
      await enReplica([
        `INSERT INTO "Facture" ("id", "numero", "annee", "clientId", "clientRaisonSociale", "statut", "type", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc", "origine", "chantierId", "interventionId", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, 'EMISE', 'FACTURE', $6::timestamp, $6::timestamp, $7::numeric, $8::numeric - $7::numeric, $8::numeric, $9, $10, $11, now())`,
        [id, `TEST-F-I2B1-${suffixe()}`, Number(jour.slice(0, 4)), clientId, clientNom, `${jour}T00:00:00.000Z`, String(ht), String(ttc), chantierId ? 'CHANTIER' : 'INTERVENTION', chantierId, interventionId],
      ]);
      return { id, chantierId, interventionId };
    };
    const poserAvoir = async (facture, { jour, ht, ttc }) => {
      const id = randomUUID();
      await enReplica([
        `INSERT INTO "Facture" ("id", "numero", "annee", "clientId", "clientRaisonSociale", "statut", "type", "factureOrigineId", "estAvoirAnnulation", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc", "origine", "chantierId", "interventionId", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, 'EMISE', 'AVOIR', $6, false, $7::timestamp, $7::timestamp, $8::numeric, $9::numeric - $8::numeric, $9::numeric, $10, $11, $12, now())`,
        [id, `TEST-A-I2B1-${suffixe()}`, Number(jour.slice(0, 4)), clientId, clientNom, facture.id, `${jour}T00:00:00.000Z`, String(ht), String(ttc), facture.chantierId ? 'CHANTIER' : 'INTERVENTION', facture.chantierId, facture.interventionId],
      ]);
      return { id };
    };
    const poserReglement = async (facture, { jour, montant, contrePasseLe = null }) => {
      const id = randomUUID();
      await enReplica(
        [`INSERT INTO "Reglement" ("id", "clientId", "createdById", "dateReglement", "montant", "moyen", "statut", "motifContrepassation", "contrepasseLe", "contrepasseParId")
          VALUES ($1, $2, $3, $4::timestamp, $5::numeric, 'VIREMENT', $6, $7, $8::timestamp, $9)`,
        [id, clientId, secours.id, `${jour}T00:00:00.000Z`, String(montant), contrePasseLe ? 'CONTREPASSE' : 'ENREGISTRE', contrePasseLe ? 'TEST contre-passation I2b1' : null, contrePasseLe, contrePasseLe ? secours.id : null]],
        [`INSERT INTO "AffectationReglement" ("id", "reglementId", "factureId", "montant") VALUES ($1, $2, $3, $4::numeric)`, [randomUUID(), id, facture.id, String(montant)]],
      );
    };
    const cloturer = (chantier, jour) => enReplica([`UPDATE "Chantier" SET "statut" = 'TERMINE', "premiereClotureLe" = $2::date, "dateFin" = $3::timestamp WHERE "id" = $1`, [chantier.id, jour, jour]]);

    // Lecture indicative d'un commercial, mise dans la forme attendue du relevé figé (releve.ts) : lignes triées par jour du fait
    // générateur puis par nom, versions triées par identifiant (l'ordre de la lecture indicative suit celui des affaires lues).
    const versionsTriees = (versions) => [...versions].sort((a, b) => (a.version.id < b.version.id ? -1 : 1));
    const commeFige = (c) => ({ ...c, lignes: [...c.lignes].sort(parJourPuisNom), sansMontant: [...c.sansMontant].sort(parJourPuisNom), tardives: [], versions: versionsTriees(c.versions) });
    // Relevé figé ramené à la forme indicative : sans les tranches copiées par version, ni l'auteur et la date du marquage.
    const sansCopies = (c) => {
      const { marquageSuivi: _marquage, ...objectifs } = c.objectifs;
      return { ...c, objectifs, versions: versionsTriees(c.versions.map(({ baremeStandard: _s, baremeReduit: _r, ...reste }) => reste)) };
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
      sql = new pg.Client({ connectionString: cible.toString(), application_name: 'iris-test-commissions-arrete' });
      await sql.connect();
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, email: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      comptes.SA = { ...secours, auth: entete(jwt.sign({ id: secours.id }, process.env.JWT_SECRET)) };
      comptes.SA2 = await creerCompte('SUPERADMIN', 'SA2');
      comptes['SA-COM'] = await creerCompte('SUPERADMIN', 'SA-COM', { estCommercial: true });
      comptes.AD = await creerCompte('ADMIN', 'AD');
      comptes['AD-COM'] = await creerCompte('ADMIN', 'AD-COM', { estCommercial: true });
      for (const [cle, role] of [['DIR', 'DIRECTEUR'], ['COM', 'COMMERCIAL'], ['CT', 'CONDUCTEUR_TRAVAUX']]) comptes[cle] = await creerCompte(role, cle);
      clientId = randomUUID(); clientNom = `TEST Client arrêté ${suffixe()}`;
      categorieId = randomUUID(); fournisseurId = randomUUID(); intervenantId = randomUUID();
      await enReplica(
        [`INSERT INTO "Client" ("id", "raisonSociale", "updatedAt") VALUES ($1, $2, now())`, [clientId, clientNom]],
        [`INSERT INTO "Categorie" ("id", "nom") VALUES ($1, $2)`, [categorieId, `TEST Catégorie I2b1 ${suffixe()}`]],
        [`INSERT INTO "Fournisseur" ("id", "nom", "updatedAt") VALUES ($1, $2, now())`, [fournisseurId, `TEST Fournisseur I2b1 ${suffixe()}`]],
        [`INSERT INTO "Intervenant" ("id", "nom", "role", "tauxHoraireCharge") VALUES ($1, $2, 'TECHNICIEN', 40)`, [intervenantId, `TEST Intervenant I2b1 ${suffixe()}`]],
      );
      // Paramètres lus une première fois (getParametres crée sa ligne) ; marge commerciale active (valeur par défaut). Réglages de
      // la société lus une première fois par une lecture du calcul (getCompanySettings crée sa ligne, comme à toute lecture) :
      // l'empreinte des refus ne compte ensuite que les écritures de l'arrêté. Témoin : à l'installation, aucun fait générateur.
      await margeActive(true);
      const installation = await calcul('2025-04');
      assert.deepEqual([installation.statut, installation.avertissements, installation.commerciaux], ['OUVERT', [REFUS.sansFaitGenerateur], []]);
      assert.equal((await sql.query(`SELECT count(*)::int AS n FROM "CompanySettings"`)).rows[0].n, 1);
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
    // Avant tout arrêté : droits et conditions (cadrage § 2.1, § 2.2, § 5)
    // ------------------------------------------------------------------------------------------------------------------

    // § 2.1 et § 5 : « Arrêté […] : super administrateur (remuneration.modifier) » ; « Lecture des relevés : super administrateur,
    // administrateur, directeur » ; « routes en session seulement, sans clé ni /api/v1 ». Le corps porte un mois valide et
    // terminé : le refus vient de la garde, et non de la clé. Écarte : l'arrêté ouvert à l'administration (requireAdmin) ou à
    // l'administrateur « aussi commercial » ; la liste ouverte au commercial ; une écriture (arrêté, journal) malgré le refus.
    test('droits : l’arrêté (POST /api/commissions/arretes) est réservé au super administrateur, 403 pour l’administrateur, l’administrateur « aussi commercial », le directeur et le commercial, 401 sans session, sans écriture ; la liste des arrêtés (vide à l’installation) est lue par le super administrateur, l’administrateur et le directeur, refusée au commercial', async () => {
      for (const qui of ['AD', 'AD-COM', 'DIR', 'COM', 'CT']) {
        await sansEcriture(() => arreter('2025-04', auth(qui)), 403, REFUS.superAdmin, `arrêté par ${qui}`);
      }
      await sansEcriture(() => arreter('2025-04', null), 401, REFUS.authentification, 'arrêté sans session');
      for (const qui of ['SA', 'AD', 'AD-COM', 'DIR']) {
        assert.deepEqual(await ok(appeler('get', '/commissions/arretes', undefined, auth(qui))), [], `${qui} : aucune arrêté à l’installation`);
      }
      for (const qui of ['COM', 'CT']) await sansEcriture(() => appeler('get', '/commissions/arretes', undefined, auth(qui)), 403, REFUS.administration, `liste par ${qui}`);
      await sansEcriture(() => appeler('get', '/commissions/arretes', undefined, null), 401, REFUS.authentification, 'liste sans session');
      assert.equal(await nombreArretes(), 0);
    });

    // § 2.2 et N8 de #1097 : la clé de l'arrêté est contrôlée comme celle du calcul (lireMoisCommission). Écarte : une clé
    // « 2025-13 », un mois sur un chiffre, une année hors de 2000 à 2999 ou un nombre acceptés ; un corps vide lu comme le mois
    // courant ; une écriture avant le refus.
    test('clé de l’arrêté invalide : 400 « Mois de commission invalide (attendu « AAAA-MM ») » sans écriture (corps vide, mois 13, mois sur un chiffre, année 1999, nombre, tableau, date complète)', async () => {
      await sansEcriture(() => appeler('post', '/commissions/arretes', {}), 400, REFUS.mois, 'corps vide');
      for (const mois of ['2025-13', '2025-00', '2025-4', '1999-12', '3000-01', 202504, ['2025-04'], '2025-04-30', ' 2025-04', null, true]) {
        await sansEcriture(() => arreter(mois), 400, REFUS.mois, `clé ${JSON.stringify(mois)}`);
      }
    });

    // § 2.2 : « Conditions (409, message en français) : fait générateur réglé ». Le message est l'avertissement du calcul
    // (calcul.ts). Écarte : un arrêté posé sans fait générateur (relevés vides figés à jamais) ; un 400 ou un 500.
    test('fait générateur non réglé (installation) : l’arrêté d’un mois terminé est refusé (409, avertissement du calcul), sans écriture', async () => {
      await sansEcriture(() => arreter('2025-04'), 409, REFUS.sansFaitGenerateur, 'sans fait générateur');
    });

    // § 2.2 : « mois terminé (dernier jour antérieur au jour de la société) ». Clé du jour (sans jour de coupure, le mois civil du
    // jour) et mois suivant ; puis, avec un jour de coupure J, la clé dont le dernier jour est le premier jour au plus tôt
    // aujourd'hui (aujourd'hui même quand le jour du mois est au plus 28 : la borne « antérieur », stricte). Message : « il s'arrête
    // à partir du » lendemain de son dernier jour, en JJ-MM-AAAA. Écarte : un mois du jour arrêté avant sa fin ; la borne lue
    // « au plus tard aujourd'hui » ; la date du message en AAAA-MM-JJ ou celle du dernier jour.
    test('mois non terminé : le mois de commission du jour et le mois suivant sont refusés (409, « il s’arrête à partir du JJ-MM-AAAA », lendemain de son dernier jour), avec ou sans jour de coupure, sans écriture', async () => {
      await horsDuPassageDeMinuit();
      await regler('COMMANDE', null);
      const aujourdhui = jourIso(0);
      const cle = aujourdhui.slice(0, 7);
      const [annee, mois] = cle.split('-').map(Number);
      const suivant = mois === 12 ? `${annee + 1}-01` : `${annee}-${String(mois + 1).padStart(2, '0')}`;
      const premierDuSuivant = `${suivant}-01`;
      await sansEcriture(() => arreter(cle), 409, REFUS.nonTermine(fr(premierDuSuivant)), `clé du jour ${cle}`);
      const [as, ms] = suivant.split('-').map(Number);
      const finSuivant = new Date(Date.UTC(as, ms, 0)).toISOString().slice(0, 10);
      const lendemainFinSuivant = new Date(Date.UTC(as, ms, 1)).toISOString().slice(0, 10);
      assert.ok(finSuivant > aujourdhui);
      await sansEcriture(() => arreter(suivant), 409, REFUS.nonTermine(fr(lendemainFinSuivant)), `mois suivant ${suivant}`);
      const jour = Number(aujourdhui.slice(8, 10));
      const J = Math.min(jour, 28);
      await regler('COMMANDE', J);
      const cleCoupee = jour <= J ? cle : suivant;
      const dernier = `${cleCoupee}-${String(J).padStart(2, '0')}`;
      assert.ok(dernier >= aujourdhui, 'témoin : dernier jour au plus tôt aujourd’hui');
      const lendemain = new Date(Date.UTC(Number(dernier.slice(0, 4)), Number(dernier.slice(5, 7)) - 1, J + 1)).toISOString().slice(0, 10);
      await sansEcriture(() => arreter(cleCoupee), 409, REFUS.nonTermine(fr(lendemain)), `coupure ${J}, clé ${cleCoupee} (dernier jour ${dernier})`);
      await regler('COMMANDE', null);
      assert.equal(await nombreArretes(), 0);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Premier arrêté : avril 2025, à la commande, mois civil (§ 2.1, § 2.4, § 2.5, § 2.7)
    // ------------------------------------------------------------------------------------------------------------------

    // Jeu d'avril 2025 (fait générateur « commande », sans jour de coupure : du 01-04 au 30-04).
    //  - K1, plan P1 (version V1 du 01-01-2025 : standard 5 % jusqu'à 10 000,00 € puis 8 % ; réduit 2 % ; objectif de CA
    //    10 000,00 € (prime 300,00 €) ; prime de suivi 50,00 €, avril marqué par l'administrateur). Affaires :
    //      A, devis de 8 000,00 € signé le 10-04 ; B, devis de 4 000,00 € signé le 05-04, avoir partiel de 500,00 € HT (600,00 € TTC)
    //      émis le 20-04 sur la facture du chantier : base 3 500 ; H, devis de 2 000,00 € signé le 08-04, barème réduit ; G, sans
    //      devis (repli : fin des travaux, sur la marge), vendu 5 000,00 €, achats 1 000,00 €, 10 h à 40,00 € (400,00 €), close le
    //      25-04 : marge 3 600 ; I, sans devis, vendu 1 000,00 €, achats 1 500,00 €, close le 26-04 : marge − 500 (affaire en perte).
    //    S = 8 000 + 3 500 + 3 600 − 500 = 14 600 → 500 + 4 600 × 8 % = 868,00 € ; P standard = 15 100 (bases positives) ;
    //    parts A 868 × 8 000 / 15 100 = 459,8675…, B 868 × 3 500 / 15 100 = 201,1920…, G 868 × 3 600 / 15 100 = 206,9403…, I 0 ;
    //    R = P réduit = 2 000 → 40,00 € ; commission 908,00 € ; CA 8 000 + 3 500 + 2 000 + 5 000 + 1 000 = 19 500 ≥ 10 000 → prime
    //    300,00 € ; suivi 50,00 € ; montant dû 1 258,00 €.
    //  - K2, sans plan : D, devis de 2 000,00 € signé le 12-04 (sans commercial nommé sur le devis : le relevé est la seule donnée
    //    tracée de K2, test de la suppression d'un compte), listée « sans plan » ; montant dû 0.
    //  - K3, parti (désactivé, fin du contrat le 15-04-2025), plan P3 (5 % puis 8 %, objectif de CA 10 000,00 €, prime 300,00 €,
    //    suivi 50,00 €, avril marqué) : E, 6 000,00 € signé le 10-04, comptée (300,00 €) ; F, 5 000,00 € signée le 20-04, après la
    //    fin du contrat, listée sans montant ; montant dû 300 + 50 = 350,00 €. Montant par différence de F (R-1096-3) : avec F,
    //    S = 11 000 → 580,00 €, CA 11 000 → prime 300,00 €, suivi 50,00 € : 930,00 € ; moins 350,00 € : 580,00 €.
    //  - SA-COM, super administrateur « aussi commercial », plan P4 (10 %) : S1, 1 500,05 € signé le 14-04 → 150,005 € exact,
    //    montant dû 150,01 € ; il arrête lui-même le mois (exception déclarée au choix 8 de #1081, § 2.1).
    test('jeu d’avril 2025 posé et lu en indicatif (statut OUVERT) : montants calculés à la main avant l’arrêté', async () => {
      await regler('COMMANDE', null);
      const K1 = s.K1 = await nouveauCommercial('K1');
      s.P1 = await planDe(K1, [['2025-01-01', { baremeStandard: PROGRESSIF, baremeReduit: PLAT(2), objectifCaMensuel: 10000, primeObjectifCa: 300, primeSuiviAdministratif: 50 }]]);
      // Noms choisis pour que l'ordre alphabétique soit l'inverse de l'ordre des jours (tri des lignes figées, règle 9).
      s.A = await poserAffaire({ commercial: K1, nom: 'C-A', signeLe: '2025-04-10T08:00:00.000Z', totalHt: 8000 });
      s.FA = await poserFacture({ chantierId: s.A.id, jour: '2025-04-15', ht: 8000, ttc: 9600 });
      s.B = await poserAffaire({ commercial: K1, nom: 'E-B', signeLe: '2025-04-05T08:00:00.000Z', totalHt: 4000 });
      s.FB = await poserFacture({ chantierId: s.B.id, jour: '2025-04-12', ht: 4000, ttc: 4800 });
      s.AB = await poserAvoir(s.FB, { jour: '2025-04-20', ht: 500, ttc: 600 });
      s.H = await poserAffaire({ commercial: K1, nom: 'D-H', signeLe: '2025-04-08T08:00:00.000Z', totalHt: 2000, baremeReduit: true });
      s.G = await poserAffaire({ commercial: K1, nom: 'B-G', vendu: 5000, statut: 'TERMINE', premiereCloture: '2025-04-25', creeLe: '2025-03-01T09:00:00.000Z', achats: [['2025-03-20', 1000]], heures: [['2025-03-21', 10, 40]] });
      s.I = await poserAffaire({ commercial: K1, nom: 'A-I', vendu: 1000, statut: 'TERMINE', premiereCloture: '2025-04-26', creeLe: '2025-03-02T09:00:00.000Z', achats: [['2025-03-22', 1500]] });
      await ok(marquer(K1, '2025-04'));
      const K2 = s.K2 = await nouveauCommercial('K2 sans plan');
      s.D = await poserAffaire({ commercial: K2, nom: 'D', signeLe: '2025-04-12T08:00:00.000Z', totalHt: 2000, commercialDevis: null });
      const K3 = s.K3 = await nouveauCommercial('K3 parti', { actif: false, dateFinContrat: new Date('2025-04-15T00:00:00.000Z') });
      s.P3 = await planDe(K3, [['2025-01-01', { baremeStandard: PROGRESSIF, objectifCaMensuel: 10000, primeObjectifCa: 300, primeSuiviAdministratif: 50 }]]);
      s.E = await poserAffaire({ commercial: K3, nom: 'E', signeLe: '2025-04-10T08:00:00.000Z', totalHt: 6000 });
      s.F = await poserAffaire({ commercial: K3, nom: 'F', signeLe: '2025-04-20T08:00:00.000Z', totalHt: 5000 });
      await ok(marquer(K3, '2025-04'));
      s.P4 = await planDe(comptes['SA-COM'], [['2025-01-01', { baremeStandard: PLAT(10) }]]);
      s.S1 = await poserAffaire({ commercial: comptes['SA-COM'], nom: 'S1', signeLe: '2025-04-14T08:00:00.000Z', totalHt: '1500.05' });

      const avril = await calcul('2025-04');
      assert.deepEqual([avril.statut, avril.indicatif, avril.mention, avril.premierJour, avril.dernierJour], ['OUVERT', true, MENTION_INDICATIVE, '2025-04-01', '2025-04-30']);
      assert.deepEqual(avril.commerciaux.map((c) => c.commercial.id).sort(), [K1.id, K2.id, K3.id, comptes['SA-COM'].id].sort(), 'quatre comptes calculés : ceux des affaires et des attributions');
      const k1 = duCommercial(avril, K1);
      assert.deepEqual([k1.commission, k1.montantDu], [908, 1258]);
      assert.deepEqual(k1.totaux, { baseStandard: 14600, baseReduite: 2000, chiffreAffaires: 19500, poidsStandard: 15100, poidsReduit: 2000 });
      const k3 = duCommercial(avril, K3);
      assert.deepEqual([k3.commission, k3.montantDu, k3.sansMontant.map((l) => [l.chantierId, l.motif, l.montantParDifference])], [300, 350, [[s.F.id, 'APRES_FIN_CONTRAT', 580]]]);
      const saCom = duCommercial(avril, comptes['SA-COM']);
      assert.deepEqual([saCom.superAdmin, saCom.commission, saCom.montantDu], [true, 150.005, 150.01]);
      s.indicatifAvril = avril;
      // Coût de main-d'œuvre et totaux qui l'incluent (moReel, totalDepenses) : réservés à l'administration (MODELE-DROITS-COMPTES,
      // « Taux horaire et coût de main-d'œuvre », #134). Le commercial (type COMMERCIAL) garde le matériel et les heures du détail de
      // la base, marge active (Q-I-9) ; l'administration lit tout. Écarte : 400 € pour 10 h rendus au commercial (taux de 40 €/h).
      const gIndicatif = (await ok(lireMes('2025-04', K1.auth))).commercial.lignes.find((l) => l.chantierId === s.G.id);
      assert.deepEqual(gIndicatif.detailBase.depenses, { materielReel: 1000, mainOeuvreReelle: null, totalDepenses: null, heuresRealisees: 10 }, 'commercial, mois ouvert : sans coût de main-d’œuvre');
      assert.deepEqual(k1.lignes.find((l) => l.chantierId === s.G.id).detailBase.depenses, { materielReel: 1000, mainOeuvreReelle: 400, totalDepenses: 1400, heuresRealisees: 10 }, 'administration : tout');
    });

    // § 2.1, § 2.5 et § 2.7 ; règle 9 ; R-I2b-4 ; Q-I-4. L'arrêté est fait par le super administrateur « aussi commercial »,
    // qui fige ses propres lignes (exception au choix 8 de #1081). Le relevé figé est comparé, commercial par commercial, à la
    // lecture indicative faite juste avant (même état de la base) : lignes, affaires sans montant, totaux et poids, versions,
    // objectifs et primes, commission, montant dû ; puis chaque valeur de K1, K2, K3 et SA-COM, calculée à la main. Écarte : un
    // relevé recalculé autrement que la lecture indicative (montant dû, parts, poids) ; la mention des montants indicatifs gardée ;
    // un relevé marqué indicatif ; un arrêté refusé parce qu'un relevé est celui de son auteur.
    test('premier arrêté (avril 2025) par le super administrateur « aussi commercial », ses propres lignes comprises : 201 { id, mois } ; relevé figé égal à la lecture indicative juste avant ; intitulé de la règle 9, indicatif faux, sans la mention des montants indicatifs, méthode et auteur', async () => {
      const avant = await idsJournal();
      const cree = await ok(arreter('2025-04', auth('SA-COM')), 201);
      assert.deepEqual(Object.keys(cree).sort(), ['id', 'mois']);
      assert.equal(cree.mois, '2025-04');
      s.arreteAvril = cree.id;
      s.journalAvril = (await nouvellesEntrees(avant)).filter((e) => e.type === 'REMUNERATION');
      const fige = await calcul('2025-04');
      s.figeAvril = fige;
      assert.deepEqual(Object.keys(fige).sort(), ['arrete', 'avertissements', 'commerciaux', 'dernierJour', 'indicatif', 'intitule', 'mois', 'noteRegularisationNegative', 'premierJour', 'reglages', 'statut', 'transition']);
      assert.deepEqual(
        { mois: fige.mois, premierJour: fige.premierJour, dernierJour: fige.dernierJour, reglages: fige.reglages, statut: fige.statut, indicatif: fige.indicatif, intitule: fige.intitule, avertissements: fige.avertissements },
        { mois: '2025-04', premierJour: '2025-04-01', dernierJour: '2025-04-30', reglages: { faitGenerateur: 'COMMANDE', jourCoupure: null }, statut: 'ARRETE', indicatif: false, intitule: INTITULE, avertissements: [] },
      );
      assert.deepEqual({ ...fige.arrete, creeLe: undefined }, { id: cree.id, methode: METHODE, auteur: comptes['SA-COM'].name, creeLe: undefined });
      assert.ok(Math.abs(Date.parse(fige.arrete.creeLe) - Date.now()) < 120_000, `instant de l’arrêté : ${fige.arrete.creeLe}`);
      // Même comptes, mêmes valeurs que la lecture indicative juste avant (forme commune ; l'ordre des lignes est celui du relevé).
      assert.deepEqual(fige.commerciaux.map((c) => c.commercial.id).sort(), s.indicatifAvril.commerciaux.map((c) => c.commercial.id).sort());
      for (const indicatif of s.indicatifAvril.commerciaux) {
        assert.deepEqual(sansCopies(duCommercial(fige, indicatif.commercial)), commeFige(indicatif), `${indicatif.commercial.name} : relevé figé = lecture indicative`);
      }
    });

    test('relevé figé d’avril, valeurs calculées à la main : K1 (lignes, parts, poids, détail de la base, objectifs, primes, marquage), K2 (sans plan), K3 (après la fin du contrat, montant par différence 580,00 €), SA-COM (150,005 € exact, montant dû 150,01 €)', async () => {
      const fige = s.figeAvril;
      const K1 = duCommercial(fige, s.K1);
      const V1 = { id: s.P1.versions[0], dateEffet: '2025-01-01', plan: { id: s.P1.id, nom: s.P1.nom } };
      assert.deepEqual([K1.commercial, K1.superAdmin, K1.dateFinContrat], [{ id: s.K1.id, name: s.K1.name, actif: true }, false, null]);
      // Lignes triées par jour du fait générateur (règle 9) : B (05-04), H (08-04), A (10-04), G (25-04), I (26-04) ; l'ordre des
      // noms (I, G, A, H, B) et celui des créations (A, B, H, G, I) l'écartent.
      assert.deepEqual(K1.lignes.map((l) => [l.chantierId, l.jourFaitGenerateur]), [[s.B.id, '2025-04-05'], [s.H.id, '2025-04-08'], [s.A.id, '2025-04-10'], [s.G.id, '2025-04-25'], [s.I.id, '2025-04-26']]);
      const ligne = (chantier) => K1.lignes.find((l) => l.chantierId === chantier.id);
      // Parts exactes (non arrondies, B1) au prorata des bases positives (R-1096-1). Écarte : un poids égal à S (14 600 : A
      // 475,62 €) ; la part de l'affaire en perte non nulle.
      proche(ligne(s.A).montantIndicatif, 868 * 8000 / 15100, 'part de A');
      proche(ligne(s.B).montantIndicatif, 868 * 3500 / 15100, 'part de B');
      proche(ligne(s.G).montantIndicatif, 868 * 3600 / 15100, 'part de G');
      assert.equal(ligne(s.I).montantIndicatif, 0, 'affaire en perte : aucune part (R-1100-1)');
      assert.equal(ligne(s.H).montantIndicatif, 40, 'part réduite de H');
      assert.deepEqual(ligne(s.A), {
        chantierId: s.A.id, chantier: s.A.nom, devis: { id: s.A.devis.id, numero: s.A.devis.numero, version: 1 }, faitGenerateur: 'COMMANDE', jourFaitGenerateur: '2025-04-10',
        jourPlan: '2025-04-10', nature: 'CA', base: 8000, avoirsPartielsHt: 0, chiffreAffaires: 8000, bareme: 'STANDARD',
        detailBase: { vendu: 8000, avoirs: [], depenses: null, marge: null }, version: V1, montantIndicatif: ligne(s.A).montantIndicatif,
      });
      // Détail de la base de B (R-1100-2 a) : l'avoir partiel déduit, numéro, jour, HT (et non TTC), facture d'origine du chantier.
      assert.deepEqual([ligne(s.B).base, ligne(s.B).avoirsPartielsHt, ligne(s.B).chiffreAffaires], [3500, 500, 3500]);
      assert.deepEqual(ligne(s.B).detailBase, { vendu: 4000, avoirs: [{ numero: await numeroFacture(s.AB.id), jour: '2025-04-20', totalHt: 500, factureOrigine: await numeroFacture(s.FB.id), origine: 'CHANTIER' }], depenses: null, marge: null });
      assert.deepEqual([ligne(s.H).bareme, ligne(s.H).base], ['REDUIT', 2000]);
      // Détail d'une base marge : dépenses par poste, heures comprises (R-I2-5), et marge ; repli de la commande (sans devis).
      assert.deepEqual(
        { devis: ligne(s.G).devis, faitGenerateur: ligne(s.G).faitGenerateur, jourPlan: ligne(s.G).jourPlan, nature: ligne(s.G).nature, base: ligne(s.G).base, chiffreAffaires: ligne(s.G).chiffreAffaires, detailBase: ligne(s.G).detailBase },
        { devis: null, faitGenerateur: 'FIN_TRAVAUX', jourPlan: '2025-03-01', nature: 'MARGE', base: 3600, chiffreAffaires: 5000, detailBase: { vendu: 5000, avoirs: [], depenses: { materielReel: 1000, mainOeuvreReelle: 400, totalDepenses: 1400, heuresRealisees: 10 }, marge: 3600 } },
      );
      assert.deepEqual([ligne(s.I).base, ligne(s.I).detailBase], [-500, { vendu: 1000, avoirs: [], depenses: { materielReel: 1500, mainOeuvreReelle: 0, totalDepenses: 1500, heuresRealisees: 0 }, marge: -500 }]);
      assert.deepEqual(K1.sansMontant, []);
      assert.deepEqual(K1.tardives, []);
      // Totaux et poids de la répartition (R-1100-1) : poids standard 15 100 ≠ S (14 600). Écarte : poids = S ; poids commun.
      assert.deepEqual(K1.totaux, { baseStandard: 14600, baseReduite: 2000, chiffreAffaires: 19500, poidsStandard: 15100, poidsReduit: 2000 });
      // Version avec les tranches copiées (réserve 3, R-I2-5).
      assert.deepEqual(K1.versions, [{
        version: V1, baremeStandard: PROGRESSIF, baremeReduit: PLAT(2), baseStandard: 14600, baseReduite: 2000, poidsStandard: 15100, poidsReduit: 2000,
        baremeStandardDuTotal: 868, baremeReduitDuTotal: 40, part: 908,
      }]);
      // Objectifs et primes (version du premier jour) et marquage de la prime de suivi (auteur et date, § 2.5 et § 2.9).
      const [marquage] = (await sql.query(`SELECT "auteurNom", to_char("createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS le FROM "JournalAdministration" WHERE "type" = 'PRIME_COMMERCIAL' AND "cibleId" = $1 AND "detail" = 'Période 04-2025' ORDER BY "createdAt" DESC LIMIT 1`, [s.K1.id])).rows;
      assert.equal(marquage.auteurNom, comptes.AD.name, 'marquage par l’administrateur');
      assert.deepEqual(K1.objectifs, {
        version: V1, objectifCaMensuel: 10000, caAtteint: true, primeObjectifCa: 300, objectifMargeMensuel: 0, margeAtteinte: false, primeObjectifMarge: 0,
        suiviAdministratif: true, primeSuiviAdministratif: 50, marquageSuivi: { auteur: comptes.AD.name, le: marquage.le },
      });
      assert.deepEqual([K1.commission, K1.montantDu], [908, 1258]);

      const K2 = duCommercial(fige, s.K2);
      assert.deepEqual([K2.lignes, K2.versions, K2.commission, K2.montantDu], [[], [], 0, 0]);
      assert.deepEqual(K2.sansMontant.map((l) => [l.chantierId, l.motif, l.nature, l.base, l.montantParDifference]), [[s.D.id, 'SANS_PLAN', 'CA', 2000, null]]);
      assert.deepEqual([K2.objectifs.version, K2.objectifs.objectifCaMensuel, K2.objectifs.marquageSuivi], [null, null, null]);
      assert.deepEqual(K2.totaux, { baseStandard: 0, baseReduite: 0, chiffreAffaires: 0, poidsStandard: 0, poidsReduit: 0 });

      // K3 : date de fin du contrat appliquée (§ 2.5) ; F listée sans montant, avec son montant par différence (R-1096-3, méthode de
      // l'avis) : 580,00 €. Écarte : la commission seule (580 − 300 = 280,00 €) ; le barème appliqué à F seule (250,00 €) ; une part
      // au prorata (580 × 5 000 / 11 000 = 263,64 €) ; aucun montant.
      const K3 = duCommercial(fige, s.K3);
      assert.deepEqual([K3.commercial.actif, K3.dateFinContrat], [false, '2025-04-15']);
      assert.deepEqual(K3.lignes.map((l) => [l.chantierId, l.montantIndicatif]), [[s.E.id, 300]]);
      assert.deepEqual(K3.sansMontant.map((l) => [l.chantierId, l.motif, l.base, l.jourFaitGenerateur, l.montantParDifference]), [[s.F.id, 'APRES_FIN_CONTRAT', 5000, '2025-04-20', 580]]);
      assert.ok(!('montantIndicatif' in K3.sansMontant[0]), 'aucune part sur l’affaire après la fin du contrat');
      assert.deepEqual([K3.totaux.baseStandard, K3.objectifs.caAtteint, K3.objectifs.primeSuiviAdministratif, K3.commission, K3.montantDu], [6000, false, 50, 300, 350]);

      // SA-COM : ses propres lignes figées par son propre arrêté ; 150,005 € exact → 150,01 € (moitié vers le haut, arrondi unique
      // en décimal). Écarte : l'arrondi au pair ou la troncature, un calcul en nombres binaires (150,00 €).
      const saCom = duCommercial(fige, comptes['SA-COM']);
      assert.deepEqual([saCom.superAdmin, saCom.commission, saCom.montantDu, saCom.lignes.map((l) => [l.chantierId, l.base, l.montantIndicatif])], [true, 150.005, 150.01, [[s.S1.id, 1500.05, 150.005]]]);
    });

    // § 2.5 : ce qui est figé en base, avec les copies (noms de l'auteur, du commercial, du chantier et du plan ; bornes ; réglages ;
    // méthode ; devis ; détail de la base ; date de fin du contrat ; montant dû au centime, total exact en précision étendue).
    // Écarte : un relevé lu à la volée sans écriture ; une affaire figée deux fois ou oubliée. Limite : écrire le total exact dans
    // la colonne du montant dû (DECIMAL(12,2)) ne se distingue pas de l'arrondi du code, car PostgreSQL arrondit la moitié en
    // s'éloignant de zéro, comme la moitié vers le haut pour un montant positif ou nul (contrainte ReleveCommission_montant_du_check) :
    // mutant équivalent, relevé en I-2b-1.
    test('en base : l’arrêté (clé, bornes, fait générateur et jour de coupure appliqués, méthode, auteur copié), un relevé par commercial (nom copié, montant dû au centime, total exact), une ligne par affaire (comptée avec sa part, ou sans montant avec son motif, version applicable et montant par différence)', async () => {
      const { rows: [arrete] } = await sql.query(`SELECT "mois", to_char("premierJour", 'YYYY-MM-DD') AS p, to_char("dernierJour", 'YYYY-MM-DD') AS d, "faitGenerateur", "jourCoupure", "methode", "auteurId", "auteurNom" FROM "ArreteCommission" WHERE "id" = $1`, [s.arreteAvril]);
      assert.deepEqual(arrete, { mois: '2025-04', p: '2025-04-01', d: '2025-04-30', faitGenerateur: 'COMMANDE', jourCoupure: null, methode: METHODE, auteurId: comptes['SA-COM'].id, auteurNom: comptes['SA-COM'].name });
      const { rows: releves } = await sql.query(`SELECT "commercialId", "commercialNom", "superAdmin", to_char("dateFinContrat", 'YYYY-MM-DD') AS fin, "montantDu"::text AS du, "totalExact"::numeric::text AS total FROM "ReleveCommission" WHERE "arreteId" = $1 ORDER BY "commercialNom"`, [s.arreteAvril]);
      const parCompte = Object.fromEntries(releves.map((r) => [r.commercialId, r]));
      assert.equal(releves.length, 4);
      assert.deepEqual([parCompte[s.K1.id].commercialNom, parCompte[s.K1.id].du, Number(parCompte[s.K1.id].total)], [s.K1.name, '1258.00', 1258]);
      assert.deepEqual([parCompte[s.K3.id].fin, parCompte[s.K3.id].du], ['2025-04-15', '350.00']);
      assert.deepEqual([parCompte[comptes['SA-COM'].id].superAdmin, parCompte[comptes['SA-COM'].id].du, Number(parCompte[comptes['SA-COM'].id].total)], [true, '150.01', 150.005]);
      const { rows: lignes } = await sql.query(`SELECT l."chantierId", l."chantierNom", l."versionId", l."planNom", l."motifSansMontant" AS motif, l."part" IS NULL AS "sansPart", l."montantParDifference"::numeric::float8 AS difference, l."devis"
        FROM "LigneArreteCommission" l JOIN "ReleveCommission" r ON r."id" = l."releveId" WHERE r."arreteId" = $1`, [s.arreteAvril]);
      const parChantier = Object.fromEntries(lignes.map((l) => [l.chantierId, l]));
      assert.deepEqual(Object.keys(parChantier).sort(), [s.A, s.B, s.H, s.G, s.I, s.D, s.E, s.F, s.S1].map((c) => c.id).sort(), 'une ligne par affaire du mois, comptée ou non');
      assert.deepEqual([parChantier[s.A.id].chantierNom, parChantier[s.A.id].planNom, parChantier[s.A.id].versionId, parChantier[s.A.id].devis], [s.A.nom, s.P1.nom, s.P1.versions[0], { id: s.A.devis.id, numero: s.A.devis.numero, version: 1 }]);
      // Affaire après la fin du contrat : version applicable gardée (§ 2.5), sans part, avec le montant par différence.
      assert.deepEqual([parChantier[s.F.id].motif, parChantier[s.F.id].sansPart, parChantier[s.F.id].versionId, parChantier[s.F.id].planNom, parChantier[s.F.id].difference], ['APRES_FIN_CONTRAT', true, s.P3.versions[0], s.P3.nom, 580]);
      assert.deepEqual([parChantier[s.D.id].motif, parChantier[s.D.id].sansPart, parChantier[s.D.id].versionId, parChantier[s.D.id].planNom, parChantier[s.D.id].difference], ['SANS_PLAN', true, null, null, null]);
    });

    // § 2.4 et règle 5 (« après l'arrêté, rien ne la change ») ; réserve 4 ; R-I2-2 d ; § 2.5 (noms copiés, tranches copiées).
    // Après l'arrêté : un avoir partiel de 2 000,00 € HT sur la facture de A (daté du 28-04, dans le mois), un achat de 600,00 € sur
    // G, un règlement de B contre-passé, une version du plan de K1 datée du 02-04 (50 %), les tranches de V1 réécrites, le plan, le
    // commercial et un chantier renommés, puis les réglages changés (fin des travaux, jour de coupure 10). Chacun changerait la
    // lecture indicative d'avril (base de A 6 000, marge de G 3 000, barème de 50 %, mois du 11-03 au 10-04, affaires sans clôture
    // écartées). Écarte : un relevé recalculé à la lecture ; un nom ou des tranches lus en direct au lieu de leur copie.
    test('après l’arrêté, un avoir, un coût, une contre-passation, une nouvelle version, des tranches réécrites, un plan, un commercial et un chantier renommés, et des réglages changés ne changent plus le relevé d’avril (lecture et en base)', async () => {
      const enBase = async () => (await sql.query(`SELECT r.*, (SELECT json_agg(l ORDER BY l."id") FROM "LigneArreteCommission" l WHERE l."releveId" = r."id") AS lignes FROM "ReleveCommission" r WHERE r."arreteId" = $1 ORDER BY r."id"`, [s.arreteAvril])).rows;
      const avant = await enBase();
      await poserAvoir(s.FA, { jour: '2025-04-28', ht: 2000, ttc: 2400 });
      await enReplica(achat(s.G.id, '2025-04-27', 600));
      await poserReglement(s.FB, { jour: '2025-04-22', montant: 4200, contrePasseLe: '2025-04-29T10:00:00.000Z' });
      s.V1b = await poserVersion(s.P1.id, '2025-04-02', { baremeStandard: PLAT(50), baremeReduit: PLAT(50) });
      await enReplica(
        [`UPDATE "VersionPlanCommercial" SET "baremeStandard" = $2::jsonb WHERE "id" = $1`, [s.P1.versions[0], JSON.stringify(PLAT(1))]],
        [`UPDATE "PlanCommercial" SET "nom" = $2 WHERE "id" = $1`, [s.P1.id, `${s.P1.nom} renommé`]],
        [`UPDATE "User" SET "name" = $2 WHERE "id" = $1`, [s.K1.id, `${s.K1.name} renommé`]],
        [`UPDATE "Chantier" SET "nom" = $2 WHERE "id" = $1`, [s.A.id, `${s.A.nom} renommé`]],
        [`UPDATE "User" SET "name" = $2 WHERE "id" = $1`, [comptes['SA-COM'].id, `${comptes['SA-COM'].name} renommé`]],
      );
      await regler('FIN_TRAVAUX', 10);
      try {
        assert.deepEqual(await calcul('2025-04'), s.figeAvril, 'lecture du relevé d’avril inchangée');
        assert.deepEqual(await enBase(), avant, 'relevés et lignes inchangés en base');
      } finally {
        await regler('COMMANDE', null);
      }
      assert.deepEqual(await calcul('2025-04'), s.figeAvril);
    });

    // § 2.7 (« le masquage de la marge pour le commercial (M7 et sa limite) ») et § 5 (« le commercial lit ses lignes figées, par
    // affaire (Q-I-9) »). Marge commerciale masquée : le commercial ne lit ni la base ni le détail d'une ligne marge (G, I), ni les
    // totaux, poids et bases par version qui en dépendent ; ses lignes CA restent lues ; l'administration lit tout. Écarte : le
    // relevé de l'administration rendu au commercial ; les poids ou le détail de la base, qui redonnent la marge, laissés visibles ;
    // la lecture d'un autre relevé ; un 200 au commercial sur la lecture de l'administration.
    test('lecture d’un mois arrêté : l’administrateur et le directeur lisent le relevé figé ; le commercial ne lit que le sien par /mes-commissions, marge masquée (base et détail d’une ligne marge, totaux, poids et bases par version à null) ; un commercial sans relevé lit null ; 403 aux autres', async () => {
      for (const qui of ['AD', 'DIR', 'AD-COM']) assert.deepEqual(await calcul('2025-04', auth(qui)), s.figeAvril, `${qui} : relevé figé`);
      await sansEcriture(() => lireCalcul('2025-04', auth('COM')), 403, REFUS.administration, 'commercial sur la lecture de l’administration');
      await sansEcriture(() => lireMes('2025-04', auth('AD')), 403, REFUS.pasCommercial, 'administrateur non commercial sur /mes-commissions');
      const sien = await ok(lireMes('2025-04', s.K1.auth));
      assert.deepEqual(Object.keys(sien).sort(), ['arrete', 'avertissements', 'commercial', 'dernierJour', 'indicatif', 'intitule', 'mois', 'moisDuJour', 'noteRegularisationNegative', 'premierJour', 'reglages', 'statut', 'transition']);
      assert.deepEqual([sien.statut, sien.indicatif, sien.intitule, sien.arrete.methode], ['ARRETE', false, INTITULE, METHODE]);
      // Coût de main-d'œuvre réservé à l'administration (#134) : le relevé de l'administration, pour lui seul, sans ce coût ni le
      // total des dépenses qui l'inclut.
      const sansCoutMainOeuvre = (l) => (l.detailBase?.depenses ? { ...l, detailBase: { ...l.detailBase, depenses: { ...l.detailBase.depenses, mainOeuvreReelle: null, totalDepenses: null } } } : l);
      const releveAdmin = duCommercial(s.figeAvril, s.K1);
      assert.deepEqual(sien.commercial, { ...releveAdmin, lignes: releveAdmin.lignes.map(sansCoutMainOeuvre), sansMontant: releveAdmin.sansMontant.map(sansCoutMainOeuvre) }, 'marge active : le relevé de l’administration, pour lui seul, sans coût de main-d’œuvre');
      assert.deepEqual(sien.commercial.lignes.find((l) => l.chantierId === s.G.id).detailBase.depenses, { materielReel: 1000, mainOeuvreReelle: null, totalDepenses: null, heuresRealisees: 10 }, 'commercial, mois arrêté : sans coût de main-d’œuvre');
      assert.equal(sien.commercial.commercial.id, s.K1.id);
      assert.equal((await ok(lireMes('2025-04', comptes.COM.auth))).commercial, null, 'commercial sans relevé');
      await margeActive(false);
      try {
        const masque = (await ok(lireMes('2025-04', s.K1.auth))).commercial;
        const parChantier = Object.fromEntries(masque.lignes.map((l) => [l.chantierId, [l.nature, l.base, l.detailBase === null]]));
        assert.deepEqual(parChantier, { [s.A.id]: ['CA', 8000, false], [s.B.id]: ['CA', 3500, false], [s.H.id]: ['CA', 2000, false], [s.G.id]: ['MARGE', null, true], [s.I.id]: ['MARGE', null, true] });
        assert.deepEqual(masque.totaux, { baseStandard: null, baseReduite: null, chiffreAffaires: 19500, poidsStandard: null, poidsReduit: null });
        assert.deepEqual(masque.versions.map((v) => [v.baseStandard, v.baseReduite, v.poidsStandard, v.poidsReduit, v.part]), [[null, null, null, null, 908]]);
        assert.deepEqual([masque.commission, masque.montantDu], [908, 1258], 'les montants restent lus');
        // K2, sans ligne de marge : rien n'est masqué.
        const k2 = (await ok(lireMes('2025-04', s.K2.auth))).commercial;
        assert.deepEqual(k2, duCommercial(s.figeAvril, s.K2));
        assert.deepEqual(await calcul('2025-04', auth('DIR')), s.figeAvril, 'l’administration lit tout');
      } finally {
        await margeActive(true);
      }
    });

    // § 2.1 : « journal REMUNERATION, action ARRETE ». Détail : bornes en JJ-MM-AAAA, nombre de relevés, montant dû total
    // (1 258,00 + 0 + 350,00 + 150,01 = 1 758,01 €) au format français (séparateur des milliers, comme formatMontantFacture). Le
    // relevé de SA-COM est celui d'un super administrateur : l'entrée le concerne (lue du seul super administrateur). Écarte : un
    // arrêté sans entrée ; deux entrées ; un montant total au format anglais ou sans séparateur des milliers ; des dates AAAA-MM-JJ.
    test('journal de l’arrêté : une entrée REMUNERATION, action ARRETE, domaine REGLAGES, cible l’arrêté, libellé « Commissions 04-2025 », détail (bornes JJ-MM-AAAA, quatre relevés, montant dû total au format français), qui concerne un super administrateur', async () => {
      assert.equal(s.journalAvril.length, 1, 'une seule entrée de la rémunération');
      const [entree] = s.journalAvril;
      assert.deepEqual(
        { domaine: entree.domaine, type: entree.type, action: entree.action, cibleId: entree.cibleId, cibleLibelle: entree.cibleLibelle, auteurId: entree.auteurId, concerneSuperAdmin: entree.concerneSuperAdmin, avant: entree.avant, apres: entree.apres },
        { domaine: 'REGLAGES', type: 'REMUNERATION', action: 'ARRETE', cibleId: s.arreteAvril, cibleLibelle: 'Commissions 04-2025', auteurId: comptes['SA-COM'].id, concerneSuperAdmin: true, avant: null, apres: null },
      );
      assert.equal(entree.detail, `Mois du 01-04-2025 au 30-04-2025 : 4 relevé(s), montant dû total ${euros(1758.01)}`);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Ordre des mois et mois réputés arrêtés (§ 2.2)
    // ------------------------------------------------------------------------------------------------------------------

    // § 2.2 : « dans l'ordre des mois : le mois de la clé qui suit le dernier mois arrêté » ; « Mois antérieurs au premier
    // arrêté : réputés arrêtés vides » ; Q-I-4 : un arrêté ne s'annule jamais. Écarte : un mois déjà arrêté refigé ; un mois
    // sauté ; un mois antérieur au premier arrêté arrêté après coup ; un message qui ne nomme pas le prochain mois (MM-AAAA).
    test('ordre des arrêtés (409, sans écriture) : avril déjà arrêté ; mars et février 2025 antérieurs au premier arrêté ; juin 2025 hors d’ordre (« le prochain mois à arrêter est 05-2025 »)', async () => {
      await sansEcriture(() => arreter('2025-04'), 409, REFUS.deja, 'avril déjà arrêté');
      for (const mois of ['2025-03', '2025-02', '2024-12']) await sansEcriture(() => arreter(mois), 409, REFUS.anterieur, `${mois} antérieur`);
      for (const mois of ['2025-06', '2025-12']) await sansEcriture(() => arreter(mois), 409, REFUS.ordre('05-2025'), `${mois} hors d’ordre`);
      assert.equal(await nombreArretes(), 1);
    });

    // § 2.2 : « Mois antérieurs au premier arrêté : réputés arrêtés vides » (choix par défaut, à confirmer, le plus restrictif).
    // Écarte : un mois antérieur recalculé en indicatif (ses affaires y compteraient encore) ; un relevé inventé.
    test('mois antérieur au premier arrêté : lu « réputé arrêté », sans relevé ni commercial, avec sa mention, par l’administration comme par le commercial', async () => {
      // Sous-lot I-3c-1 : la lecture du commercial porte moisDuJour (réglages du test précédent : sans jour de coupure, mois civil).
      await horsDuPassageDeMinuit();
      for (const mois of ['2025-03', '2024-11']) {
        assert.deepEqual(await calcul(mois), { mois, statut: 'REPUTE_ARRETE', indicatif: false, mention: MENTION_REPUTE, avertissements: [], commerciaux: [] }, mois);
        assert.deepEqual(await ok(lireMes(mois, s.K1.auth)), { mois, statut: 'REPUTE_ARRETE', indicatif: false, mention: MENTION_REPUTE, avertissements: [], moisDuJour: jourIso(0).slice(0, 7), commercial: null }, `${mois} : commercial`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Après l'arrêté : premier mois ouvert, affaires figées, affaires tardives, fait générateur changé (§ 2.8 ; § 3, 10)
    // ------------------------------------------------------------------------------------------------------------------

    // § 2.8 et § 3 (10) : « Affaire tardive : affaire jamais comptée dont le fait générateur, inchangé, tombe entre les dates figées
    // d'un mois arrêté (ou dans un mois antérieur au premier arrêté) » ; listée au premier mois ouvert avec son mois d'origine et
    // payée par le complément cumulatif de ce mois (sous-lot I-2b-2b ; cadrage, version 3, § 3.10 ; choix 1 et 9, choix par défaut,
    // à confirmer), hors des lignes et des totaux du mois. Après l'arrêté, deux affaires de K1 apparaissent, à la commande : T1
    // signée le 18-04 (avril, arrêté : complément de 04-2025, montant arrêté 1 258,00 €, celui du relevé d'avril) et T0 signée le
    // 10-02 (antérieur au premier arrêté : complément de 02-2025, réputé arrêté, montant arrêté 0) ; N1, signée le 06-05, compte en
    // mai. Les montants des compléments ne sont pas vérifiés ici : les tranches de V1 ont été réécrites en SQL direct par un test
    // précédent (état que le déclencheur de #1081 interdit) ; ils le sont, calculés à la main, dans commissions-complements.test.mjs.
    // Écarte : une affaire tardive comptée dans les lignes ou les totaux du mois ouvert, oubliée, sans complément, ou listée encore au
    // mois suivant ; une affaire du mois ouvert prise pour tardive ; un montant dû sans les compléments.
    test('affaires tardives : une affaire jamais figée dont le fait générateur, inchangé, tombe dans un mois arrêté ou antérieur au premier arrêté est listée dans « tardives » du premier mois ouvert (mai 2025, du 01-05 au 31-05) avec son mois d’origine, payée par le complément de ce mois (arrêté ou réputé arrêté), hors des lignes et des totaux du mois ; pas au mois suivant', async () => {
      s.T1 = await poserAffaire({ commercial: s.K1, nom: 'T1', signeLe: '2025-04-18T08:00:00.000Z', totalHt: 700 });
      s.T0 = await poserAffaire({ commercial: s.K1, nom: 'T0', signeLe: '2025-02-10T09:00:00.000Z', totalHt: 1000 });
      s.N1 = await poserAffaire({ commercial: s.K1, nom: 'N1', signeLe: '2025-05-06T08:00:00.000Z', totalHt: 900 });
      const mai = await calcul('2025-05');
      assert.deepEqual([mai.statut, mai.indicatif, mai.premierJour, mai.dernierJour], ['OUVERT', true, '2025-05-01', '2025-05-31']);
      const k1 = duCommercial(mai, s.K1);
      assert.deepEqual(k1.lignes.map((l) => l.chantierId), [s.N1.id], 'seule N1 compte en mai');
      assert.deepEqual([...k1.tardives].sort((a, b) => (a.jourFaitGenerateur < b.jourFaitGenerateur ? -1 : 1)), [
        { chantierId: s.T0.id, chantier: s.T0.nom, commercialId: s.K1.id, faitGenerateur: 'COMMANDE', jourFaitGenerateur: '2025-02-10', moisOrigine: '2025-02' },
        { chantierId: s.T1.id, chantier: s.T1.nom, commercialId: s.K1.id, faitGenerateur: 'COMMANDE', jourFaitGenerateur: '2025-04-18', moisOrigine: '2025-04' },
      ]);
      assert.deepEqual([k1.totaux.baseStandard, k1.totaux.chiffreAffaires], [900, 900], 'les affaires tardives restent hors des totaux');
      assert.deepEqual(k1.complements.map((k) => [k.moisOrigine, k.statutOrigine, k.montantArreteOrigine, k.complementsAnterieurs, k.lignes.map((l) => l.chantierId), k.sansMontant]), [
        ['2025-02', 'REPUTE_ARRETE', 0, 0, [s.T0.id], []], ['2025-04', 'ARRETE', 1258, 0, [s.T1.id], []],
      ], 'chaque affaire tardive payée par le complément de son mois d’origine');
      assert.equal(k1.totalComplements, Math.round(k1.complements.reduce((t, k) => t + k.montant, 0) * 100) / 100);
      assert.equal(k1.montantDu, Math.round((k1.montantCalcule + k1.totalComplements) * 100) / 100, 'montant dû = montant calculé + compléments');
      const sien = (await ok(lireMes('2025-05', s.K1.auth))).commercial;
      assert.deepEqual([sien.tardives.map((t) => t.chantierId).sort(), sien.complements.map((k) => k.moisOrigine)], [[s.T0.id, s.T1.id].sort(), ['2025-02', '2025-04']], 'le commercial lit ses affaires tardives et leurs compléments');
      for (const autre of mai.commerciaux.filter((c) => c.commercial.id !== s.K1.id)) assert.deepEqual([autre.tardives, autre.complements], [[], []], `${autre.commercial.name} : aucune affaire tardive`);
      const juin = duCommercial(await calcul('2025-06'), s.K1);
      assert.deepEqual([juin.tardives, juin.complements], [[], []], 'juin n’est pas le premier mois ouvert');
      const avril = duCommercial(await calcul('2025-04'), s.K1);
      assert.deepEqual([avril.tardives, avril.complements, avril.totalComplements], [[], [], 0], 'le relevé d’avril ne gagne pas T1');
    });

    // § 2.8 : « Un fait générateur changé vaut à partir du premier mois ouvert ; une affaire jamais comptée dont le nouveau fait
    // générateur est passé compte au premier mois ouvert, sans complément (règle 2) » ; « Fait générateur inchangé : celui figé par
    // l'arrêté du mois d'origine est le réglage actuel ». Règle 2 : « une affaire figée, même sans montant, n'est plus comptée
    // ailleurs ». Réglage passé à la fin des travaux. K5 (plan à 10 %) : L, devis signé le 03-05, close le 22-04 (avril, arrêté à la
    // commande), marge 2 000 → compte en mai (200,00 €), sans être tardive. Affaires figées closes en mai (A, E) ou en avril (G, I) :
    // jamais comptées en mai. Écarte : L tenue pour tardive (fait générateur comparé au jour, non au réglage figé) ; L perdue ;
    // une affaire figée recomptée (A : marge de 8 000,00 € ; G et I, closes dans un mois arrêté au réglage d'alors).
    test('fait générateur changé après l’arrêté (commande → fin des travaux) : une affaire jamais comptée dont le nouveau fait générateur tombe dans le mois arrêté compte au premier mois ouvert (200,00 €), sans être tardive ; une affaire figée n’est plus comptée, close dans le mois ouvert ou dans le mois arrêté', async () => {
      await regler('FIN_TRAVAUX', null);
      const K5 = s.K5 = await nouveauCommercial('K5');
      s.P5 = await planDe(K5, [['2025-01-01', { baremeStandard: PLAT(10) }]]);
      s.L = await poserAffaire({ commercial: K5, nom: 'L', signeLe: '2025-05-03T08:00:00.000Z', totalHt: 1000, vendu: 3000, statut: 'TERMINE', premiereCloture: '2025-04-22', achats: [['2025-04-10', 1000]] });
      await cloturer(s.A, '2025-05-06');
      await cloturer(s.E, '2025-05-07');
      const mai = await calcul('2025-05');
      const k5 = duCommercial(mai, K5);
      assert.deepEqual(k5.lignes.map((l) => [l.chantierId, l.faitGenerateur, l.jourFaitGenerateur, l.nature, l.base, l.montantIndicatif]), [[s.L.id, 'FIN_TRAVAUX', '2025-04-22', 'MARGE', 2000, 200]]);
      assert.deepEqual([k5.tardives, k5.montantDu], [[], 200]);
      const comptees = mai.commerciaux.flatMap((c) => [...c.lignes, ...c.sansMontant, ...c.tardives].map((l) => l.chantierId));
      for (const fige of [s.A, s.B, s.H, s.G, s.I, s.E, s.F, s.D, s.S1]) assert.ok(!comptees.includes(fige.id), `${fige.nom} : figée en avril, jamais recomptée`);
      for (const mois of ['2025-06', '2025-07']) {
        const lu = await calcul(mois);
        const ailleurs = lu.commerciaux.flatMap((c) => [...c.lignes, ...c.sansMontant, ...c.tardives].map((l) => l.chantierId));
        assert.deepEqual([s.A, s.E, s.G, s.I].filter((f) => ailleurs.includes(f.id)).map((f) => f.nom), [], `${mois} : aucune affaire figée`);
      }
    });

    // Concurrence (§ 2.2 ; verrou des arrêtés) : deux arrêtés simultanés du même mois, par deux super administrateurs. Écarte : deux
    // arrêtés du même mois (doublon de relevés), un 500 au second, deux entrées au journal.
    test('deux arrêtés simultanés de mai 2025 : un seul passe (201), l’autre est refusé (409 « déjà arrêté ») ; un seul arrêté, ses relevés et une seule entrée au journal', async () => {
      const avant = await idsJournal();
      const reponses = await Promise.all([arreter('2025-05', sa()), arreter('2025-05', auth('SA2'))]);
      assert.deepEqual(reponses.map((r) => r.status).sort(), [201, 409], JSON.stringify(reponses.map((r) => r.body)));
      assert.equal(reponses.find((r) => r.status === 409).body.error, REFUS.deja);
      const { rows } = await sql.query(`SELECT "id", "auteurId" FROM "ArreteCommission" WHERE "mois" = '2025-05'`);
      assert.equal(rows.length, 1);
      s.arreteMai = rows[0].id;
      assert.equal(reponses.find((r) => r.status === 201).body.id, s.arreteMai);
      assert.deepEqual((await nouvellesEntrees(avant)).filter((e) => e.type === 'REMUNERATION').map((e) => [e.action, e.cibleId]), [['ARRETE', s.arreteMai]]);
      const mai = await calcul('2025-05');
      assert.deepEqual([mai.statut, mai.reglages, duCommercial(mai, s.K5).montantDu], ['ARRETE', { faitGenerateur: 'FIN_TRAVAUX', jourCoupure: null }, 200]);
      // Deux relevés du même compte refusés par la base (un relevé par commercial et par arrêté).
      assert.equal((await sql.query(`SELECT count(*)::int AS n FROM "ReleveCommission" WHERE "arreteId" = $1 AND "commercialId" = $2`, [s.arreteMai, s.K5.id])).rows[0].n, 1);
    });

    // § 2.8 (règle 2 ; Q-I-19 A ; R-I2-6 ; R-I2b-3) : « le premier mois ouvert va du lendemain du dernier jour arrêté au jour de
    // coupure actuel du mois de la clé suivante » ; lecture retenue : « quand la clé du jour est déjà arrêtée, les jours restants
    // vont à la clé suivante (de 20 à 25 […] : 36 jours) ». Ici : mai arrêté au 31-05 ; jour de coupure 20 : juin, premier mois
    // ouvert, va du 01-06 au 20-06 (et non du 21-05 au 20-06) ; juin arrêté ; jour de coupure 25 : juillet va du 21-06 au 25-07
    // (35 jours, et non du 26-06), août du 26-07 au 25-08. K5 : M1 close le 10-06 (juin), M2 close le 23-06 (juillet, jour qui
    // tomberait dans la clé de juin, arrêtée, avec la coupure actuelle), M3 close le 26-07 (août). Écarte : les bornes de la clé
    // seule pour le premier mois ouvert (M2 perdue) ; le premier jour du premier mois ouvert recalculé avec la coupure actuelle ;
    // M3 gardée en juillet.
    test('transition du jour de coupure : coupure 20 après un mois civil arrêté, juin du 01-06 au 20-06 ; juin arrêté ; coupure 25, juillet (premier mois ouvert) du 21-06 au 25-07 et compte l’affaire close le 23-06 ; août du 26-07 au 25-08', async () => {
      await regler('FIN_TRAVAUX', 20);
      s.M1 = await poserAffaire({ commercial: s.K5, nom: 'M1', vendu: 1000, statut: 'TERMINE', premiereCloture: '2025-06-10' });
      const juin = await calcul('2025-06');
      assert.deepEqual([juin.premierJour, juin.dernierJour, juin.reglages], ['2025-06-01', '2025-06-20', { faitGenerateur: 'FIN_TRAVAUX', jourCoupure: 20 }]);
      assert.deepEqual(duCommercial(juin, s.K5).lignes.map((l) => l.chantierId), [s.M1.id]);
      const cree = await ok(arreter('2025-06', auth('SA2')), 201);
      s.arreteJuin = cree.id;
      const fige = await calcul('2025-06');
      assert.deepEqual([fige.statut, fige.premierJour, fige.dernierJour, fige.reglages, fige.arrete.auteur], ['ARRETE', '2025-06-01', '2025-06-20', { faitGenerateur: 'FIN_TRAVAUX', jourCoupure: 20 }, comptes.SA2.name]);
      await regler('FIN_TRAVAUX', 25);
      s.M2 = await poserAffaire({ commercial: s.K5, nom: 'M2', vendu: 2000, statut: 'TERMINE', premiereCloture: '2025-06-23' });
      s.M3 = await poserAffaire({ commercial: s.K5, nom: 'M3', vendu: 3000, statut: 'TERMINE', premiereCloture: '2025-07-26' });
      const juillet = await calcul('2025-07');
      assert.deepEqual([juillet.statut, juillet.premierJour, juillet.dernierJour], ['OUVERT', '2025-06-21', '2025-07-25']);
      const k5 = duCommercial(juillet, s.K5);
      assert.deepEqual(k5.lignes.map((l) => [l.chantierId, l.jourFaitGenerateur, l.montantIndicatif]), [[s.M2.id, '2025-06-23', 200]]);
      assert.deepEqual(k5.tardives, [], 'M2 n’est pas tardive : son jour suit le dernier jour arrêté');
      const aout = await calcul('2025-08');
      assert.deepEqual([aout.premierJour, aout.dernierJour], ['2025-07-26', '2025-08-25']);
      assert.deepEqual(duCommercial(aout, s.K5).lignes.map((l) => l.chantierId), [s.M3.id]);
      // Le relevé de juin garde ses dates figées, et non celles de la coupure actuelle (du 26-05 au 25-06).
      assert.deepEqual(await calcul('2025-06'), fige);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Gardes (§ 2.9) : prime de suivi et date de fin du contrat
    // ------------------------------------------------------------------------------------------------------------------

    // § 2.9 : « prime de suivi d'un mois arrêté, ou antérieur au premier arrêté : refusée (409 ; règle 9) ; sa période est contrôlée
    // comme la clé du calcul (lireMoisCommission, N8 de #1097) ». Dernier mois arrêté : juin 2025. Écarte : une prime figée modifiée
    // après l'arrêté (accordée ou retirée) ; un mois antérieur au premier arrêté admis ; le mois ouvert refusé ; une période
    // « 2025-13 » admise (regex d'avant le lot) ; une ligne ou une entrée de journal écrite malgré le refus.
    test('prime de suivi : refusée (409) pour un mois arrêté (avril, juin) ou antérieur au premier arrêté (mars, janvier), accordée comme retirée, sans écriture ; acceptée pour juillet, premier mois ouvert ; période contrôlée comme la clé du calcul (2025-13 : 400)', async () => {
      for (const periode of ['2025-06', '2025-04', '2025-03', '2025-01']) {
        for (const suivi of [true, false]) await sansEcriture(() => marquer(s.K5, periode, suivi), 409, REFUS.primeArretee, `${periode} ${suivi}`);
      }
      await sansEcriture(() => marquer(s.K1, '2025-04', false), 409, REFUS.primeArretee, 'retrait d’une prime figée au relevé d’avril');
      for (const periode of ['2025-13', '2025-00', '1999-12', '2025-7']) await sansEcriture(() => marquer(s.K5, periode), 400, REFUS.periode, `période ${periode}`);
      const avant = await idsJournal();
      await ok(marquer(s.K5, '2025-07'));
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.type, e.cibleId, e.detail]), [['PRIME_COMMERCIAL', s.K5.id, 'Période 07-2025']]);
      assert.equal(duCommercial(await calcul('2025-07'), s.K5).objectifs.suiviAdministratif, true);
      assert.equal(duCommercial(await calcul('2025-04'), s.K1).objectifs.suiviAdministratif, true, 'le relevé d’avril garde sa prime');
    });

    // § 2.9 : « date de fin du contrat (lecture retenue de Q-I-16 : « jamais dans un mois arrêté ») : refusée au plus tard le dernier
    // jour arrêté sur PATCH /api/users/:id/fin-contrat (409) ». Dernier jour arrêté : 20-06-2025. Écarte : la borne lue
    // « strictement avant » (le 20-06 admis) ou « au plus tard le lendemain » (le 21-06 refusé) ; un message sans le premier jour
    // ouvert (JJ-MM-AAAA) ; une écriture avant le refus.
    test('date de fin du contrat (PATCH /api/users/:id/fin-contrat) : refusée (409) au plus tard le dernier jour arrêté (20-06-2025, 30-04-2025), message « au plus tôt le 21-06-2025 », sans écriture ; acceptée le 21-06-2025, journalisée', async () => {
      const K6 = s.K6 = await nouveauCommercial('K6 désactivé', { actif: false });
      for (const date of ['20-06-2025', '2025-06-20', '30-04-2025', '15-01-2025']) {
        await sansEcriture(() => appeler('patch', `/users/${K6.id}/fin-contrat`, { dateFinContrat: date }), 409, REFUS.finArretee('21-06-2025'), `date ${date}`);
      }
      const avant = await idsJournal();
      const reponse = await ok(appeler('patch', `/users/${K6.id}/fin-contrat`, { dateFinContrat: '21-06-2025' }));
      assert.equal(reponse.dateFinContrat, '2025-06-21');
      assert.deepEqual((await nouvellesEntrees(avant)).map((e) => [e.domaine, e.action, e.cibleId, e.avant, e.apres]), [['DROITS', 'FIN_CONTRAT', K6.id, { dateFinContrat: null }, { dateFinContrat: '2025-06-21' }]]);
    });

    // § 2.9 : « à une désactivation ou une sortie des commerciaux, jamais refusées à l'administrateur ni au directeur (B1 d'I-2a v2),
    // une date saisie au plus tard le dernier jour arrêté est portée au premier jour ouvert, avec une alerte et au journal ». La
    // date portée est rendue et journalisée (l'alerte à l'écran vient avec I-3, choix par défaut du code, à confirmer). Écarte : une
    // désactivation refusée ; la date saisie gardée dans un mois arrêté ; la date portée non journalisée ; une date postérieure
    // déplacée.
    test('désactivation ou sortie des commerciaux avec une date dans un mois arrêté : jamais refusée, date portée au lendemain du dernier jour arrêté (21-06-2025), rendue et journalisée ; une date postérieure est gardée', async () => {
      const K7 = await nouveauCommercial('K7');
      await poserAttribution(K7.id, s.P5.id, '2025-01-01');
      let avant = await idsJournal();
      const desactive = await ok(appeler('patch', `/users/${K7.id}/actif`, { actif: false, dateFinContrat: '10-05-2025' }, auth('AD')));
      assert.deepEqual([desactive.actif, desactive.dateFinContrat], [false, '2025-06-21']);
      assert.equal((await sql.query(`SELECT to_char("dateFinContrat", 'YYYY-MM-DD') AS d FROM "User" WHERE "id" = $1`, [K7.id])).rows[0].d, '2025-06-21');
      assert.deepEqual((await nouvellesEntrees(avant)).filter((e) => e.domaine === 'DROITS').map((e) => [e.action, e.avant, e.apres]), [['DESACTIVATION', { actif: true, dateFinContrat: null }, { actif: false, dateFinContrat: '2025-06-21' }]]);
      const K8 = await nouveauCommercial('K8');
      assert.equal((await ok(appeler('patch', `/users/${K8.id}/actif`, { actif: false, dateFinContrat: '20-06-2025' }, auth('DIR')))).dateFinContrat, '2025-06-21', 'dernier jour arrêté : porté au lendemain');
      const K9 = await nouveauCommercial('K9');
      assert.equal((await ok(appeler('patch', `/users/${K9.id}/actif`, { actif: false, dateFinContrat: '22-06-2025' }, auth('DIR')))).dateFinContrat, '2025-06-22', 'date postérieure gardée');
      const adCom = await creerCompte('ADMIN', 'AD-COM sortie', { estCommercial: true });
      avant = await idsJournal();
      const sorti = await ok(appeler('patch', `/users/${adCom.id}/est-commercial`, { estCommercial: false, dateFinContrat: '01-06-2025' }, auth('AD')));
      assert.deepEqual([sorti.estCommercial, sorti.dateFinContrat], [false, '2025-06-21']);
      assert.deepEqual((await nouvellesEntrees(avant)).filter((e) => e.domaine === 'DROITS').map((e) => [e.action, e.apres]), [['AUSSI_COMMERCIAL', { estCommercial: false, dateFinContrat: '2025-06-21' }]]);
    });

    // § 2.7 : « liste des arrêtés (GET /api/commissions/arretes, administration) ». Écarte : un ordre croissant ; un montant total
    // faux (somme des montants dus des relevés) ; un auteur lu en direct (SA-COM a été renommé après son arrêté).
    test('liste des arrêtés : du plus récent au plus ancien, avec mois, bornes, réglages, méthode, auteur copié, instant, nombre de relevés et montant dû total', async () => {
      const liste = await ok(appeler('get', '/commissions/arretes', undefined, auth('DIR')));
      assert.deepEqual(liste.map((a) => a.mois), ['2025-06', '2025-05', '2025-04']);
      const avril = liste.find((a) => a.mois === '2025-04');
      assert.deepEqual({ ...avril, creeLe: undefined }, {
        id: s.arreteAvril, mois: '2025-04', premierJour: '2025-04-01', dernierJour: '2025-04-30', faitGenerateur: 'COMMANDE', jourCoupure: null, methode: METHODE,
        auteur: comptes['SA-COM'].name, creeLe: undefined, commerciaux: 4, montantDu: 1758.01,
      });
      const juin = liste.find((a) => a.mois === '2025-06');
      assert.deepEqual([juin.id, juin.premierJour, juin.dernierJour, juin.faitGenerateur, juin.jourCoupure, juin.auteur], [s.arreteJuin, '2025-06-01', '2025-06-20', 'FIN_TRAVAUX', 20, comptes.SA2.name]);
      const releves = (id) => sql.query(`SELECT count(*)::int AS n, coalesce(sum("montantDu"), 0)::float8 AS t FROM "ReleveCommission" WHERE "arreteId" = $1`, [id]);
      for (const a of liste) {
        const { rows: [r] } = await releves(a.id);
        assert.deepEqual([a.commerciaux, a.montantDu], [r.n, r.t], `${a.mois} : décompte des relevés`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Figé en base (§ 2.6) et suppression d'un compte
    // ------------------------------------------------------------------------------------------------------------------

    // § 2.6 : « tables en ajout seul, déclencheurs refusant UPDATE, DELETE et TRUNCATE (schéma des échéances créditées) ; clés
    // RESTRICT vers les comptes et les chantiers ; BEFORE TRUNCATE sur les versions et les attributions de plans (M9) » ; règle 2
    // (un chantier figé une fois) ; § 2.3 (montant dû négatif refusé en base). Chaque essai dans une transaction annulée. Écarte :
    // une ligne réécrite ou supprimée en SQL direct ; un vidage admis (TRUNCATE ne passe pas par les déclencheurs de ligne) ; une
    // affaire figée deux fois ; un montant dû négatif ; un chantier ou un compte d'un relevé supprimé.
    test('figé en base : UPDATE, DELETE et TRUNCATE refusés sur ArreteCommission, ReleveCommission et LigneArreteCommission ; TRUNCATE refusé sur VersionPlanCommercial et AttributionPlanCommercial ; un chantier ne se fige pas deux fois ; montant dû négatif refusé ; chantier figé et compte d’un relevé non supprimables', async () => {
      const { rows: [releve] } = await sql.query(`SELECT "id" FROM "ReleveCommission" WHERE "arreteId" = $1 AND "commercialId" = $2`, [s.arreteAvril, s.K1.id]);
      const { rows: [ligne] } = await sql.query(`SELECT "id" FROM "LigneArreteCommission" WHERE "chantierId" = $1`, [s.A.id]);
      const cibles = [['ArreteCommission', s.arreteAvril, `"methode" = 'TEST réécrite'`], ['ReleveCommission', releve.id, `"montantDu" = 0`], ['LigneArreteCommission', ligne.id, `"part" = 0`]];
      for (const [table, id, affectation] of cibles) {
        const modif = await essai(`UPDATE "${table}" SET ${affectation} WHERE "id" = $1`, [id]);
        assert.ok(modif?.message.includes(MESSAGE_FIGE.modification), `${table} : modification refusée (${JSON.stringify(modif)})`);
        const suppr = await essai(`DELETE FROM "${table}" WHERE "id" = $1`, [id]);
        assert.ok(suppr?.message.includes(MESSAGE_FIGE.suppression), `${table} : suppression refusée (${JSON.stringify(suppr)})`);
        const vidage = await essai(`TRUNCATE "${table}" CASCADE`);
        assert.ok(vidage?.message.includes(`Vidage de « ${table} » interdit`), `${table} : vidage refusé (${JSON.stringify(vidage)})`);
      }
      for (const table of ['VersionPlanCommercial', 'AttributionPlanCommercial']) {
        const vidage = await essai(`TRUNCATE "${table}" CASCADE`);
        assert.ok(vidage?.message.includes(`Vidage de « ${table} » interdit`), `${table} : vidage refusé (${JSON.stringify(vidage)})`);
      }
      // Une affaire ne se fige qu'une fois (règle 2 ; index unique), même sans déclencheur (mode réplica).
      const doublon = await essai(`INSERT INTO "LigneArreteCommission" ("id", "releveId", "chantierId", "chantierNom", "jourPlan", "faitGenerateur", "jourFaitGenerateur", "versionId", "planNom", "bareme", "nature", "base", "chiffreAffaires", "detailBase", "part")
        VALUES ($1, $2, $3, 'TEST doublon', '2025-04-10', 'COMMANDE', '2025-04-10', $4, 'TEST', 'STANDARD', 'CA', 1, 1, '{}'::jsonb, 1)`, [randomUUID(), releve.id, s.A.id, s.P1.versions[0]]);
      assert.equal(doublon?.code, '23505', `chantier figé deux fois : ${JSON.stringify(doublon)}`);
      assert.match(doublon.message, /LigneArreteCommission_chantierId_key/);
      // Montant dû négatif (§ 2.3 : contrôle d'intégrité d'I-2b-1).
      const negatif = await essai(`INSERT INTO "ReleveCommission" ("id", "arreteId", "commercialId", "commercialNom", "superAdmin", "baseStandard", "baseReduite", "poidsStandard", "poidsReduit", "chiffreAffaires", "versions", "objectifs", "commissionExacte", "totalExact", "montantDu")
        VALUES ($1, $2, $3, 'TEST', false, 0, 0, 0, 0, 0, '[]'::jsonb, '{}'::jsonb, 0, -0.01, -0.01)`, [randomUUID(), s.arreteMai, comptes.COM.id]);
      assert.equal(negatif?.code, '23514', `montant dû négatif : ${JSON.stringify(negatif)}`);
      assert.match(negatif.message, /ReleveCommission_montant_du_check/);
      // Clés RESTRICT : un chantier figé (D, sans facture), le compte d'un relevé (K2, sans autre donnée) et l'auteur d'un arrêté
      // (SA2) ne se suppriment pas ; la contrainte nommée prouve que le refus vient de l'arrêté.
      for (const [quoi, requete, params, contrainte] of [
        ['chantier figé', 'DELETE FROM "Chantier" WHERE "id" = $1', [s.D.id], 'LigneArreteCommission_chantierId_fkey'],
        ['compte d’un relevé', 'DELETE FROM "User" WHERE "id" = $1', [s.K2.id], 'ReleveCommission_commercialId_fkey'],
        ['auteur d’un arrêté', 'DELETE FROM "User" WHERE "id" = $1', [comptes.SA2.id], 'ArreteCommission_auteurId_fkey'],
      ]) {
        const refus = await essai(requete, params);
        assert.equal(refus?.code, '23503', `${quoi} : ${JSON.stringify(refus)}`);
        assert.ok(refus.message.includes(contrainte), `${quoi} : ${refus.message}`);
      }
    });

    // T2 de api.test.mjs (« une clé nouvelle doit être comptée par le décompte des données tracées (comptes.ts, DELETE
    // /api/users/:id) ») et § 2.6 (clés RESTRICT vers les comptes). Un commercial qui a un relevé (K2, sans autre donnée tracée)
    // et l'auteur d'un arrêté (SA2) : la suppression est refusée par le décompte, avec son message, et non par la seule clé (409
    // « vient d'être rattaché à des données métier », message d'une course). Écarte : un compte d'un relevé supprimé ; le refus
    // laissé à la clé RESTRICT.
    test('suppression d’un compte qui a un relevé ou qui a arrêté un mois : refusée par le décompte des données tracées (409, son message), sans écriture', async () => {
      await sansEcriture(() => appeler('delete', `/users/${s.K2.id}`, undefined, auth('AD')), 409, REFUS.donneesTracees, 'commercial d’un relevé');
      await sansEcriture(() => appeler('delete', `/users/${comptes.SA2.id}`), 409, REFUS.donneesTracees, 'auteur d’un arrêté');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Conservation du journal (§ 4 ; R-C6 ; QN-C6 A du 18-12-2026)
    // ------------------------------------------------------------------------------------------------------------------

    // § 4 : « Journal REMUNERATION et PRIME_COMMERCIAL : dix ans, règle (d), plancher gardé dans le code ». Entrées vieillies
    // (horodatage forcé suspendu le temps de l'insertion, dans une seule transaction) : REMUNERATION et PRIME_COMMERCIAL de
    // 100 jours (au-delà de la durée réglée, 90 jours) ; COMPTE de 100 jours (témoin, purgé) ; REMUNERATION d'un jour de 2010, dans
    // un exercice connu clos le 31-12-2010 (dix ans échus le 31-12-2020). La purge passe par la lecture du journal. Écarte : les
    // entrées de la rémunération purgées à la durée réglée (ancien classement « autres entrées ») ; supprimables en SQL direct ;
    // gardées sans fin (l'entrée de 2010, échue, reste) ; une purge qui échouerait sur elles et garderait le témoin.
    test('journal REMUNERATION et PRIME_COMMERCIAL gardé dix ans : suppression directe refusée au-delà de la durée réglée (message de la rémunération), entrées épargnées par la purge ; une entrée dont les dix ans sont échus est purgée ; un autre type est purgé à la durée réglée', async () => {
      const maintenant = Date.now();
      const s100 = new Date(maintenant - 100 * 86_400_000);
      const entree = (type, createdAt, etiquette) => ({ id: randomUUID(), domaine: type === 'COMPTE' ? 'DROITS' : 'REGLAGES', type, action: 'MODIFICATION', auteurNom: `TEST I2b1 ${etiquette} ${type}`, reserveSuperAdmin: true, createdAt });
      const gardees = [entree('REMUNERATION', s100, '100 jours'), entree('PRIME_COMMERCIAL', s100, '100 jours')];
      const temoin = entree('COMPTE', s100, '100 jours');
      const echue = entree('REMUNERATION', new Date('2010-06-15T10:00:00.000Z'), '2010');
      await enReplica([`INSERT INTO "ExerciceComptable" ("id", "debut", "cloture", "updatedAt") VALUES ($1, '2010-01-01', '2010-12-31', now())`, [randomUUID()]]);
      await sql.query('BEGIN');
      try {
        await sql.query('ALTER TABLE "JournalAdministration" DISABLE TRIGGER "journal_administration_horodatage"');
        for (const e of [...gardees, temoin, echue]) {
          await sql.query(`INSERT INTO "JournalAdministration" ("id", "domaine", "type", "action", "auteurNom", "reserveSuperAdmin", "createdAt") VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz AT TIME ZONE 'UTC')`, [e.id, e.domaine, e.type, e.action, e.auteurNom, e.reserveSuperAdmin, e.createdAt.toISOString()]);
        }
        await sql.query('ALTER TABLE "JournalAdministration" ENABLE TRIGGER "journal_administration_horodatage"');
        await sql.query('COMMIT');
      } catch (erreur) {
        await sql.query('ROLLBACK');
        throw erreur;
      }
      const presentes = async (liste) => new Set((await sql.query('SELECT "id" FROM "JournalAdministration" WHERE "id" = ANY($1::text[])', [liste.map((e) => e.id)])).rows.map((r) => r.id));
      assert.equal((await presentes([...gardees, temoin, echue])).size, 4, 'entrées vieillies posées');
      for (const e of gardees) {
        const refus = await essai('DELETE FROM "JournalAdministration" WHERE "id" = $1', [e.id]);
        assert.ok(refus?.message.includes(MESSAGE_JOURNAL_REMUNERATION) && !refus.message.includes(MESSAGE_JOURNAL_DUREE), `${e.type} de 100 jours : ${JSON.stringify(refus)}`);
      }
      // Purge à la lecture du journal (purgerJournalAdministration).
      await ok(appeler('get', '/journal-administration'));
      const restent = await presentes([...gardees, temoin, echue]);
      assert.deepEqual(gardees.filter((e) => !restent.has(e.id)).map((e) => e.type), [], 'entrées de la rémunération de 100 jours gardées par la purge');
      assert.ok(!restent.has(temoin.id), 'témoin : une entrée COMPTE de 100 jours est purgée à la durée réglée');
      assert.ok(!restent.has(echue.id), 'une entrée de la rémunération dont les dix ans sont échus est purgée');
      // Une entrée récente de la rémunération (l'arrêté d'avril) reste refusée par le contrôle de la durée réglée, qui passe avant.
      const recente = await essai('DELETE FROM "JournalAdministration" WHERE "id" = (SELECT "id" FROM "JournalAdministration" WHERE "action" = \'ARRETE\' AND "cibleId" = $1)', [s.arreteAvril]);
      assert.ok(recente?.message.includes(MESSAGE_JOURNAL_DUREE), `entrée récente : ${JSON.stringify(recente)}`);
    });

    // § 4 (« Relevés […] : dix ans, règle (d), depuis l'arrêté ; aucune purge dans ce lot (suppression refusée en base) ») : la purge
    // au démarrage ne touche à aucun relevé. Écarte : une purge qui supprimerait des arrêtés (elle échouerait ou les effacerait).
    test('aucune purge des relevés : le démarrage (initDb, purges de la conservation) laisse les arrêtés, relevés et lignes intacts', async () => {
      const compter = async () => (await sql.query(`SELECT (SELECT count(*) FROM "ArreteCommission")::int AS a, (SELECT count(*) FROM "ReleveCommission")::int AS r, (SELECT count(*) FROM "LigneArreteCommission")::int AS l`)).rows[0];
      const avant = await compter();
      await serveur.initDb();
      assert.deepEqual(await compter(), avant);
      assert.deepEqual(avant.a, 3);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Juillet 2025, premier mois ouvert (du 21-06 au 25-07, fin des travaux, jour de coupure 25), puis son arrêté : tests de
    // montants ajoutés par l'audit des montants de #1102 (rattachement des affaires, base figée, montant par différence, poids par
    // version, précision du relevé figé).
    // ------------------------------------------------------------------------------------------------------------------

    // § 2.8 (« Fait générateur inchangé : celui figé par l'arrêté du mois d'origine est le réglage actuel » ; pour un jour antérieur
    // au premier arrêté, le premier arrêté, arretes.ts) et § 3 (10). Réglage actuel : fin des travaux ; arrêtés : avril (commande),
    // mai et juin (fin des travaux, juin jusqu'au 20-06). K12 (plan à 10 %), affaires closes : Q1 le 15-03 (antérieur au premier
    // arrêté, à la commande) et Q2 le 15-04 (avril, à la commande) comptent en juillet ; Q3 le 15-05 (mai, fin des travaux) et Q4 le
    // 20-06 (dernier jour arrêté, fin des travaux) sont tardives. Écarte : le fait générateur comparé à celui du dernier arrêté (Q1
    // et Q2 tardives) ; un jour antérieur au premier arrêté toujours tardif (Q1) ; le fait générateur du premier arrêté pour tout
    // jour (Q3 comptée) ; le dernier jour arrêté exclu de l'arrêté (Q4 comptée en juillet).
    // § 2.4 (« Base figée : avoirs partiels émis et coûts saisis jusqu'à l'arrêté, même après la fin du mois ») : Z1, close le 15-07,
    // vendu 5 000,05 €, achats de 1 000,00 € (01-07) et de 500,00 € (10-08, après la fin du mois), avoir partiel de 300,00 € HT émis
    // le 05-08 sur sa facture : base 5 000,05 − 1 500 − 300 = 3 200,05. Écarte : les avoirs (base 3 500,05) ou les coûts (base
    // 3 700,05) arrêtés à la fin du mois. S = 1 000 + 2 000 + 3 200,05 = 6 200,05 → 620,005 € exact, montant calculé 620,01 €.
    // Depuis I-2b-2b (cadrage, version 3, § 3.10 ; choix 1 à 3 et 7, choix par défaut, à confirmer), Q3 et Q4 sont payées par le
    // complément de leur mois d'origine. K12, créé après les arrêtés de mai et de juin, n'a pas de relevé pour ces mois : montant
    // arrêté 0 ; objectifs de la version du premier jour (aucun objectif). Q3 (marge 4 000) : recalcul de mai 400,00 €, complément
    // 400,00 € ; Q4 (marge 8 000) : recalcul de juin 800,00 €, complément 800,00 €. Montant dû 620,01 + 400 + 800 = 1 820,01 €.
    // Écarte : les affaires tardives comptées dans le mois (S = 18 200,05) ; un montant dû sans les compléments (620,01 €).
    test('premier mois ouvert après trois arrêtés (juillet 2025) : rattachement selon le fait générateur figé du mois d’origine (Q1, Q2 comptées ; Q3, Q4 tardives, Q4 close le dernier jour arrêté, payées par les compléments de mai et de juin) ; avoir et coût postérieurs à la fin du mois déduits de la base ; montant dû 1 820,01 €', async () => {
      const K12 = s.K12 = await nouveauCommercial('K12');
      s.P12 = await planDe(K12, [['2025-01-01', { baremeStandard: PLAT(10) }]]);
      s.Q1 = await poserAffaire({ commercial: K12, nom: 'Q1', signeLe: '2025-02-01T09:00:00.000Z', totalHt: 900, vendu: 1000, statut: 'TERMINE', premiereCloture: '2025-03-15' });
      s.Q2 = await poserAffaire({ commercial: K12, nom: 'Q2', signeLe: '2025-01-20T09:00:00.000Z', totalHt: 1900, vendu: 2000, statut: 'TERMINE', premiereCloture: '2025-04-15' });
      s.Q3 = await poserAffaire({ commercial: K12, nom: 'Q3', signeLe: '2025-01-21T09:00:00.000Z', totalHt: 3900, vendu: 4000, statut: 'TERMINE', premiereCloture: '2025-05-15' });
      s.Q4 = await poserAffaire({ commercial: K12, nom: 'Q4', signeLe: '2025-01-22T09:00:00.000Z', totalHt: 7900, vendu: 8000, statut: 'TERMINE', premiereCloture: '2025-06-20' });
      s.Z1 = await poserAffaire({ commercial: K12, nom: 'Z1', vendu: '5000.05', statut: 'TERMINE', premiereCloture: '2025-07-15', achats: [['2025-07-01', 1000], ['2025-08-10', 500]] });
      s.FZ1 = await poserFacture({ chantierId: s.Z1.id, jour: '2025-07-16', ht: 5000, ttc: 6000 });
      s.AZ1 = await poserAvoir(s.FZ1, { jour: '2025-08-05', ht: 300, ttc: 360 });
      const juillet = await calcul('2025-07');
      assert.deepEqual([juillet.statut, juillet.premierJour, juillet.dernierJour, juillet.reglages], ['OUVERT', '2025-06-21', '2025-07-25', { faitGenerateur: 'FIN_TRAVAUX', jourCoupure: 25 }]);
      const k12 = duCommercial(juillet, K12);
      assert.deepEqual([...k12.lignes].sort(parJourPuisNom).map((l) => [l.chantierId, l.jourFaitGenerateur, l.base, l.montantIndicatif]), [
        [s.Q1.id, '2025-03-15', 1000, 100], [s.Q2.id, '2025-04-15', 2000, 200], [s.Z1.id, '2025-07-15', 3200.05, 320.005],
      ]);
      assert.deepEqual([...k12.tardives].sort((a, b) => (a.jourFaitGenerateur < b.jourFaitGenerateur ? -1 : 1)).map((t) => [t.chantierId, t.faitGenerateur, t.jourFaitGenerateur, t.moisOrigine]), [
        [s.Q3.id, 'FIN_TRAVAUX', '2025-05-15', '2025-05'], [s.Q4.id, 'FIN_TRAVAUX', '2025-06-20', '2025-06'],
      ]);
      assert.deepEqual(k12.complements.map((k) => [k.moisOrigine, k.statutOrigine, k.recalculExact, k.montantArreteOrigine, k.complementsAnterieurs, k.montant, k.lignes.map((l) => [l.chantierId, l.base, l.montantIndicatif])]), [
        ['2025-05', 'ARRETE', 400, 0, 0, 400, [[s.Q3.id, 4000, 400]]], ['2025-06', 'ARRETE', 800, 0, 0, 800, [[s.Q4.id, 8000, 800]]],
      ]);
      const z1 = k12.lignes.find((l) => l.chantierId === s.Z1.id);
      assert.deepEqual([z1.avoirsPartielsHt, z1.chiffreAffaires, z1.detailBase], [300, 4700.05, {
        vendu: 5000.05, avoirs: [{ numero: await numeroFacture(s.AZ1.id), jour: '2025-08-05', totalHt: 300, factureOrigine: await numeroFacture(s.FZ1.id), origine: 'CHANTIER' }],
        depenses: { materielReel: 1500, mainOeuvreReelle: 0, totalDepenses: 1500, heuresRealisees: 0 }, marge: 3500.05,
      }]);
      assert.deepEqual([k12.totaux.baseStandard, k12.commission, k12.montantCalcule, k12.totalComplements, k12.montantDu], [6200.05, 620.005, 620.01, 1200, 1820.01]);
    });

    // R-1096-3 (méthode de l'avis : « mois recalculé avec l'affaire, moins le même mois sans elle »), deux affaires après la date de
    // fin du contrat dans le même mois. K10 (parti, fin du contrat le 30-06-2025 ; 5 % jusqu'à 10 000,00 € puis 8 % ; objectif de
    // CA 9 500,00 €, prime 100,00 €) : X1 close le 25-06 (vendu 6 000,00 €) comptée : 300,00 €, CA 6 000 sous l'objectif ; X2 (3 000)
    // et X3 (4 000), closes les 05-07 et 10-07, listées. X2 : S = 9 000 → 450,00 €, CA 9 000 < 9 500 : 450 − 300 = 150,00 € ; X3 :
    // S = 10 000 → 500,00 €, CA 10 000 ≥ 9 500 → prime 100,00 € : 600 − 300 = 300,00 €. Écarte : chaque affaire ajoutée aux
    // précédentes (X3 : 840 − 450 = 390,00 €, ou X2 : 840 − 600 = 240,00 € dans l'autre ordre) ; la commission seule (X3 : 200,00 €).
    test('montant par différence de deux affaires après la date de fin du contrat dans un même mois : chacune contre le mois sans elle (150,00 € et 300,00 €, objectif de CA compris), et non cumulées', async () => {
      const K10 = s.K10 = await nouveauCommercial('K10 parti', { actif: false, dateFinContrat: new Date('2025-06-30T00:00:00.000Z') });
      await planDe(K10, [['2025-01-01', { baremeStandard: PROGRESSIF, objectifCaMensuel: 9500, primeObjectifCa: 100 }]]);
      s.X1 = await poserAffaire({ commercial: K10, nom: 'X1', vendu: 6000, statut: 'TERMINE', premiereCloture: '2025-06-25' });
      s.X2 = await poserAffaire({ commercial: K10, nom: 'X2', vendu: 3000, statut: 'TERMINE', premiereCloture: '2025-07-05' });
      s.X3 = await poserAffaire({ commercial: K10, nom: 'X3', vendu: 4000, statut: 'TERMINE', premiereCloture: '2025-07-10' });
      const k10 = await pour('2025-07', K10);
      assert.deepEqual(k10.lignes.map((l) => [l.chantierId, l.montantIndicatif]), [[s.X1.id, 300]]);
      assert.deepEqual([...k10.sansMontant].sort(parJourPuisNom).map((l) => [l.chantierId, l.motif, l.montantParDifference]), [[s.X2.id, 'APRES_FIN_CONTRAT', 150], [s.X3.id, 'APRES_FIN_CONTRAT', 300]]);
      assert.deepEqual([k10.objectifs.caAtteint, k10.commission, k10.montantDu], [false, 300, 300]);
    });

    // R-1100-1 (« pour chaque version, la somme de ses bases positives ») et § 2.5 (« part exacte en décimal », « commission exacte
    // avant arrondi »). K11 : version V1 (01-01-2025, 10 %) et V2 (01-06-2025, 3 %), choisies par le jour de création du chantier
    // (sans devis). Y1 (V1, 4 000), Y2 (V1, perte de − 1 000), Y3 (V2, 2 000), closes en juillet. S = 5 000 ; barèmes du total :
    // 500,00 € (V1) et 150,00 € (V2) ; P = 6 000. Parts : Y1 500 × 4 000 / 6 000 = 333,333…, Y2 0, Y3 50 ; commission 2 300 000 /
    // 6 000 = 383,333… ; montant dû 383,33 €. Poids par version : V1 4 000 (et non sa base nette 3 000, ni P = 6 000), V2 2 000.
    // Écarte : le poids total recopié sur chaque version.
    test('deux versions dans le mois avec une perte : poids de chaque version (somme de ses bases positives), parts et commission non bornées (383,333…), montant dû 383,33 €', async () => {
      const K11 = s.K11 = await nouveauCommercial('K11');
      s.P11 = await planDe(K11, [['2025-01-01', { baremeStandard: PLAT(10) }], ['2025-06-01', { baremeStandard: PLAT(3) }]]);
      s.Y1 = await poserAffaire({ commercial: K11, nom: 'Y1', vendu: 4000, statut: 'TERMINE', premiereCloture: '2025-07-02', creeLe: '2025-05-10T09:00:00.000Z' });
      s.Y2 = await poserAffaire({ commercial: K11, nom: 'Y2', vendu: 1000, statut: 'TERMINE', premiereCloture: '2025-07-03', creeLe: '2025-05-11T09:00:00.000Z', achats: [['2025-05-20', 2000]] });
      s.Y3 = await poserAffaire({ commercial: K11, nom: 'Y3', vendu: 2000, statut: 'TERMINE', premiereCloture: '2025-07-04', creeLe: '2025-06-10T09:00:00.000Z' });
      const k11 = await pour('2025-07', K11);
      const [V1, V2] = s.P11.versions;
      assert.deepEqual([...k11.versions].sort((a, b) => (a.version.dateEffet < b.version.dateEffet ? -1 : 1)).map((v) => [v.version.id, v.baseStandard, v.poidsStandard, v.baremeStandardDuTotal]), [[V1, 3000, 4000, 500], [V2, 2000, 2000, 150]]);
      assert.deepEqual([k11.totaux.baseStandard, k11.totaux.poidsStandard], [5000, 6000]);
      proche(k11.lignes.find((l) => l.chantierId === s.Y1.id).montantIndicatif, 500 * 4000 / 6000, 'part de Y1');
      proche(k11.commission, 2300000 / 6000, 'commission de K11');
      assert.equal(k11.montantDu, 383.33);
    });

    // Second relevé à un demi-centime en juillet (journal de l'arrêté, § 2.1) : K13 (plan à 10 %), W1 close le 10-07, vendu
    // 100,05 € : 10,005 € exact, montant dû 10,01 €.
    test('un second relevé à un demi-centime en juillet (K13 : 10,005 € exact, montant dû 10,01 €)', async () => {
      const K13 = s.K13 = await nouveauCommercial('K13');
      await planDe(K13, [['2025-01-01', { baremeStandard: PLAT(10) }]]);
      s.W1 = await poserAffaire({ commercial: K13, nom: 'W1', vendu: '100.05', statut: 'TERMINE', premiereCloture: '2025-07-10' });
      const k13 = await pour('2025-07', K13);
      assert.deepEqual([k13.commission, k13.montantDu], [10.005, 10.01]);
    });

    // § 2.5 et § 2.7 : l'arrêté de juillet fige ce que la lecture indicative rendait juste avant ; journal (§ 2.1) : montant dû total
    // égal à la somme des montants dus figés, compléments compris ; chaque montant calculé arrondi une fois (K12 620,01 € et K13
    // 10,01 € : la somme des totaux exacts, arrondie, donnerait un centime de moins que celle des montants calculés, montants dus moins
    // compléments et régularisations ; témoin vérifié) ; en base, valeurs exactes et non
    // arrondies : commission et total exacts de K11 à trente décimales (383,333… : 30 chiffres après la virgule, et non le nombre
    // binaire 383,3333333333333), part de Y1 à moins de 1e-15 près de 1 000 000 / 3 000, chaînes décimales dans le JSON des
    // versions (part de V1 au même écart) ; montants par différence de X2 et X3 ; base de Z1 (3 200) et son avoir du 05-08 ; Q3 et Q4,
    // tardives, figées avec les compléments de mai et de juin qui les paient (lignes de source COMPLEMENT et leur mois d'origine,
    // sous-lot I-2b-2b, choix 10), et non plus listées au mois ouvert suivant (août). Écarte : un relevé figé en nombres binaires
    // (part, commission, JSON) ; une valeur figée arrondie ; une affaire tardive non figée, figée comme une affaire du mois, ou
    // encore tardive en août ; le journal qui arrondit la somme des totaux exacts.
    test('arrêté de juillet 2025 : relevé figé égal à la lecture indicative juste avant ; en base, commission et total exacts à trente décimales, part et JSON des versions en décimal exact, montants par différence, base figée de Z1 ; Q3 et Q4 figées avec leurs compléments (source COMPLEMENT, mois d’origine), plus tardives en août', async () => {
      const indicatif = await calcul('2025-07');
      const avantJournal = await idsJournal();
      const cree = await ok(arreter('2025-07'), 201);
      const { rows: [somme] } = await sql.query(`SELECT count(*)::int AS n, sum("montantDu")::text AS du, sum("montantDu" - "totalComplements" - "totalRegularisations")::text AS calcule, round(sum("totalExact"), 2)::text AS exact FROM "ReleveCommission" WHERE "arreteId" = $1`, [cree.id]);
      assert.notEqual(somme.calcule, somme.exact, `témoin : la somme des totaux exacts arrondie (${somme.exact}) diffère de celle des montants calculés (${somme.calcule})`);
      const journal = (await nouvellesEntrees(avantJournal)).filter((e) => e.type === 'REMUNERATION');
      assert.deepEqual(journal.map((e) => [e.action, e.cibleId, e.detail]), [['ARRETE', cree.id, `Mois du 21-06-2025 au 25-07-2025 : ${somme.n} relevé(s), montant dû total ${euros(Number(somme.du))}`]]);
      const fige = await calcul('2025-07');
      assert.equal(fige.statut, 'ARRETE');
      for (const c of [s.K10, s.K11, s.K12, s.K13]) assert.deepEqual(sansCopies(duCommercial(fige, c)), commeFige(duCommercial(indicatif, c)), `${c.name} : relevé figé = lecture indicative`);
      const releve = async (compte) => (await sql.query(`SELECT "id", "commissionExacte"::text AS c, "totalExact"::text AS t, "montantDu"::text AS du, "versions", "objectifs" FROM "ReleveCommission" WHERE "arreteId" = $1 AND "commercialId" = $2`, [cree.id, compte.id])).rows[0];
      const r11 = await releve(s.K11);
      assert.deepEqual([r11.c, r11.t, r11.du], ['383.333333333333333333333333333333', '383.333333333333333333333333333333', '383.33']);
      const { rows: [y1] } = await sql.query(`SELECT abs("part" - 1000000::numeric / 3000) < 1e-15 AS exacte FROM "LigneArreteCommission" WHERE "chantierId" = $1`, [s.Y1.id]);
      assert.equal(y1.exacte, true, 'part de Y1 figée en décimal exact');
      const v1 = r11.versions.find((v) => v.version.id === s.P11.versions[0]);
      for (const cle of ['baseStandard', 'baseReduite', 'poidsStandard', 'poidsReduit', 'baremeStandardDuTotal', 'baremeReduitDuTotal', 'part']) assert.equal(typeof v1[cle], 'string', `versions[V1].${cle} figé en chaîne décimale`);
      assert.deepEqual([v1.baseStandard, v1.poidsStandard, v1.baremeStandardDuTotal], ['3000', '4000', '500']);
      const { rows: [jsonExact] } = await sql.query('SELECT abs($1::numeric - 1000000::numeric / 3000) < 1e-15 AS exacte', [v1.part]);
      assert.equal(jsonExact.exacte, true, `part de V1 dans le JSON : ${v1.part}`);
      for (const cle of ['primeObjectifCa', 'primeObjectifMarge', 'primeSuiviAdministratif']) assert.equal(typeof r11.objectifs[cle], 'string', `objectifs.${cle} figé en chaîne décimale`);
      const lignes = Object.fromEntries((await sql.query(`SELECT "chantierId", "base"::numeric::float8 AS base, "motifSansMontant" AS motif, "montantParDifference"::numeric::float8 AS difference, "detailBase" FROM "LigneArreteCommission" WHERE "chantierId" = ANY($1::text[])`, [[s.X2, s.X3, s.Z1, s.Q1, s.Q2, s.Q3, s.Q4].map((c) => c.id)])).rows.map((l) => [l.chantierId, l]));
      assert.deepEqual([lignes[s.X2.id].motif, lignes[s.X2.id].difference, lignes[s.X3.id].motif, lignes[s.X3.id].difference], ['APRES_FIN_CONTRAT', 150, 'APRES_FIN_CONTRAT', 300]);
      assert.deepEqual([lignes[s.Z1.id].base, lignes[s.Z1.id].detailBase.avoirs.map((a) => [a.jour, a.totalHt]), lignes[s.Q1.id].base, lignes[s.Q2.id].base], [3200.05, [['2025-08-05', 300]], 1000, 2000]);
      const { rows: tardivesFigees } = await sql.query(`SELECT l."chantierId", l."source", l."moisOrigine", l."part"::numeric::float8 AS part, r."commercialId" FROM "LigneArreteCommission" l JOIN "ReleveCommission" r ON r."id" = l."releveId"
        WHERE r."arreteId" = $1 AND l."chantierId" = ANY($2::text[]) ORDER BY l."moisOrigine"`, [cree.id, [s.Q3.id, s.Q4.id]]);
      assert.deepEqual(tardivesFigees, [
        { chantierId: s.Q3.id, source: 'COMPLEMENT', moisOrigine: '2025-05', part: 400, commercialId: s.K12.id },
        { chantierId: s.Q4.id, source: 'COMPLEMENT', moisOrigine: '2025-06', part: 800, commercialId: s.K12.id },
      ], 'affaires tardives figées avec les compléments de leur mois d’origine');
      assert.deepEqual((await sql.query(`SELECT c."moisOrigine", c."montant"::text AS montant FROM "ComplementCommission" c JOIN "ReleveCommission" r ON r."id" = c."releveId" WHERE r."arreteId" = $1 AND r."commercialId" = $2 ORDER BY c."moisOrigine"`, [cree.id, s.K12.id])).rows,
        [{ moisOrigine: '2025-05', montant: '400.00' }, { moisOrigine: '2025-06', montant: '800.00' }]);
      assert.deepEqual([lignes[s.Q3.id].motif, lignes[s.Q4.id].motif], [null, null]);
      const aout = await calcul('2025-08');
      assert.deepEqual([aout.premierJour, aout.dernierJour], ['2025-07-26', '2025-08-25']);
      const k12 = duCommercial(aout, s.K12);
      assert.deepEqual([k12.lignes, k12.tardives, k12.complements], [[], [], []], 'août : Q3 et Q4 figées, plus tardives');
    });
  });
}
