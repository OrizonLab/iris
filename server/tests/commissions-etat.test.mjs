// Lot (i), sous-lot I-3c-3a : état des commissions acquises à une date, côté serveur (GET /api/commissions/etat ; cadrage
// d'I-3c-3, version 2, #1080, commentaire 8177113281, § 2 à 7 et § 11 ; avis de l'expert-comptable sur la version 1, commentaire
// 8177035121, réserves R-I3c3-1 à 4 et exemples chiffrés 1 à 8 de son § 6 ; consigne de Claude Code du 29-12-2026 au rédacteur
// des tests, commit de code 78c9afc0).
//
// Règles appliquées (cadrage, version 2) :
//  - § 2 : mêmes lecteurs que GET /api/commissions (administration), commercial refusé (403) ; date lue par dateIsoStricte,
//    invalide 400, future 400 (R-I3c3-1, M3) ; sans date, clôture du dernier exercice clos, sinon le jour de la société (choix
//    par défaut 1, à confirmer) ; sans exercice qui contienne la date, seuls les montants non arrêtés à la date, avec un
//    avertissement (choix par défaut 2, à confirmer) ;
//  - § 3 : trois unités de montant dû (commission du mois arrondie une fois, complément rattaché à son mois d'origine,
//    régularisation rattachée à son mois d'origine, à défaut à sa date), jamais la somme des parts d'affaires (R-I3c3-3, E6) ;
//    unité retenue si son rattachement commence au plus tard à la date et chevauche l'exercice, ou si elle n'est pas arrêtée à la
//    date ; marque « exercice antérieur » ; arrêtée à la date selon le jour civil de l'arrêté dans le fuseau de la société, le
//    jour même compris (E1, M1, M2) ; mois à cheval sur le premier jour de l'exercice repris entier (choix par défaut 3) ;
//  - § 4 : groupes ARRETE_AU_PLUS_TARD, ARRETE_APRES, NON_ARRETE ; totaux par commercial, par groupe et général, sous-total
//    « exercice antérieur », sommes exactes de montants au centime (E6, ex. 8) ;
//  - § 5 : mois à cheval sur la date, part du mois et part à la date, deux montants arrondis une fois, primes exclues et listées
//    à part sans prorata (R-I3c3-2, E2, E3 ; ex. 1, 2 et 6) ;
//  - § 6 : lignes des affaires au plus tard à la date ; affaire figée (jour, fait générateur et noms du relevé, gardée si son
//    chantier est annulé ensuite) ; affaire non figée annulée exclue ; affaire tardive sous son mois d'origine, part hors totaux
//    (ex. 4 : 260,00, jamais 480,00) ; sans montant listée avec son motif ; commercial parti gardé ;
//  - § 7 : sans fait générateur réglé, avertissement et montants figés seuls (M7) ; régularisation annulée listée hors totaux
//    (choix par défaut 5).
// Corrections de #1125 (consigne de Claude Code du 29-12-2026) : R-1125-1 de l'avis de l'expert-comptable (voie (a) : complément
// dont aucune affaire comptée ne tombe au plus tard à la date exclu ; complément dont des affaires suivent la date compté entier,
// signalé à cheval) ; R1 du contrôle de cohérence (affaire comptée dans un mois qui commence après son jour : mois retenu dès
// qu'elle tombe au plus tard à la date) ; indicateurs aChevalSurLaDate d'une régularisation, aChevalSurDebut d'une régularisation
// et d'un complément, avantDebutExercice d'une ligne tardive.
//
// Ce que le fichier prouve, par des requêtes HTTP réelles (GET /api/commissions/etat, GET /api/commissions, POST
// /api/commissions/arretes, POST /api/commissions/regularisations et leur annulation, PUT /api/plans-commerciaux/reglages,
// PUT /api/company, POST /api/admin/api-keys) et du SQL direct sur une base PostgreSQL jetable propre au fichier : chaque refus
// avec son statut, son texte exact et sans aucune écriture (empreinte de toute la base) ; chaque montant calculé à la main dans
// le commentaire du test, avec la lecture qu'il écarte.
//
// Scénario (ordre du fichier) : fait générateur « commande », mois civils (aucun jour de coupure), fuseau Europe/Paris.
//  - Phase A, sans affaire : droits, dates, date par défaut.
//  - Phase B : arrêtés de 12-2024, 01-2025, 02-2025 et 03-2025, puis une affaire tardive de 12-2024 (KA) et une de 11-2024,
//    mois réputé arrêté (KR), et cinq régularisations de KG au premier mois ouvert (04-2025) ; affaires de 07-2025 non arrêtées.
//    Exercice déclaré du 01-01-2025 au 31-12-2025 (sauf, le temps de quelques lectures, dans le test des exercices et celui de
//    l'arrêté de 04-2025, qui le remettent en place).
//  - Phase C : arrêté de 04-2025, qui fige les compléments et les régularisations.
//  - Phase D : fait générateur vidé puis rétabli.
//  - Tests de l'audit des montants : arrêté de 05-2025. Corrections de #1125 : arrêté de 06-2025 en fin des travaux (R1), puis
//    de 07-2025 et de 08-2025 à la commande (compléments de KN).
// Jours de création des arrêtés (« creeLe ») : l'API écrit l'instant de l'arrêté ; le fichier les replace à des instants passés,
// en mode réplica, comme les pièces datées des fichiers des commissions (signature, clôture, plans) :
//    12-2024 → 2025-01-05T10:00Z (05-01-2025 à Paris) ; 01-2025 → 2025-02-03T10:00Z (03-02-2025) ;
//    02-2025 → 2025-03-31T22:30Z (01-04-2025 à 00:30 à Paris, heure d'été ; 31-03-2025 en UTC et à Cayenne) ;
//    03-2025 → 2025-04-10T21:59:59Z (10-04-2025 à 23:59:59 à Paris) ; 04-2025 → 2025-05-06T08:00Z (06-05-2025) ;
//    05-2025 → 2025-06-03T10:00Z ; 06-2025 → 2025-07-03T10:00Z ; 07-2025 → 2025-08-04T10:00Z ; 08-2025 → 2025-09-02T10:00Z.
//
// Fichier propre au lot, avec sa base jetable copiée du modèle migré (aides/base-modele.mjs). Sans TEST_DATABASE_URL, il
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Sous-lot I-3c-3a : état des commissions acquises à une date (droits, date, exercice, groupes, mois à cheval, tardive d’un exercice antérieur, arrondi, régularisations, affaires figées et annulées, commercial parti, sans fait générateur, totaux)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts : gardes (http/auth.ts, http/gardes.ts) et code du lot (commissions/etat.ts, calcul.ts).
const REFUS = {
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  desactive: 'Ce compte est désactivé.',
  administration: 'Accès réservé aux administrateurs',
  date: 'La date de l’état est invalide (JJ-MM-AAAA).',
  future: 'La date de l’état ne peut pas suivre aujourd’hui : les affaires à venir ne sont pas connues.',
};
const AVERTISSEMENT_SANS_EXERCICE = 'Aucun exercice renseigné ne contient cette date : l’état ne montre que les montants non arrêtés à la date. Pour y ajouter ceux de l’exercice, le super administrateur renseigne la date de clôture de l’exercice (écran Société).';
const AVERTISSEMENT_SANS_FAIT_GENERATEUR = 'Le fait générateur des commissions n’est pas réglé (Administration > Plans commerciaux) : aucune commission n’est calculée.';
// Barèmes des versions (tranches d'I-1a : plafond en euros, null pour la dernière ; taux en %). PROGRESSIF : barème « PROG » des
// exemples de l'avis (5 % jusqu'à 10 000, 8 % au-delà).
const PROGRESSIF = [{ plafond: 10000, taux: 5 }, { plafond: null, taux: 8 }];
const PLAT = (taux) => [{ plafond: null, taux }];
const SOCIETE = {
  raisonSociale: 'TEST Société état des commissions', nomCommercial: '', siret: '73282932000074', tvaIntra: '',
  adresse: '3 rue des Commissions', codePostal: '14000', ville: 'Caen', codePays: 'FR', telephone: '02 31 00 00 23',
  email: 'societe-etat-commissions@iris.test', siteWeb: '', piedFacture: 'TEST Pied état des commissions', couleurPrimaire: '#0f766e', fuseauHoraire: 'Europe/Paris',
};
const FUSEAU_PAR_DEFAUT = 'Europe/Paris';
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const jourDans = (fuseau, instant = new Date()) => {
  const parties = new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  const v = (type) => parties.find((p) => p.type === type).value;
  return `${v('year')}-${v('month')}-${v('day')}`;
};
const lendemain = (jour) => new Date(Date.parse(`${jour}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);
const fr = (iso) => iso.split('-').reverse().join('-');
// Un test qui lit le jour de la société ne chevauche pas minuit.
const horsDuPassageDeMinuit = async () => {
  const parties = new Intl.DateTimeFormat('en-GB', { timeZone: FUSEAU_PAR_DEFAUT, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date());
  const v = (type) => Number(parties.find((p) => p.type === type).value);
  const reste = 86_400_000 - ((v('hour') * 60 + v('minute')) * 60 + v('second')) * 1000;
  if (reste < 180_000) await pause(reste + 2_000);
};
// Somme exacte de montants au centime (entiers de centimes, puis une seule division) : la valeur attendue d'un total, égale au
// nombre que rend une somme décimale exacte. Une somme binaire (50,10 − 20,20 + 5,00 + 7,00 = 41,900000000000006) en diffère.
const centimes = (...montants) => montants.reduce((s, m) => s + Math.round(m * 100), 0) / 100;
const totaux = ({ au = 0, apres = 0, non = 0, anterieur = 0 } = {}) => ({
  groupes: { ARRETE_AU_PLUS_TARD: au, ARRETE_APRES: apres, NON_ARRETE: non }, total: centimes(au, apres, non), dontExerciceAnterieur: anterieur,
});

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_i3c3a_etat_${randomBytes(6).toString('hex')}`;
    const maintenancePg = new URL(source);
    maintenancePg.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenancePg.toString() });
    let baseCreee = false;
    let sql = null;

    let request; let app; let prisma; let appPrisma; let jwt; let serveur;
    let secours = { id: '', name: '', email: '' };
    let clientId = ''; let clientNom = ''; let categorieId = ''; let fournisseurId = '';
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    let rang = 0;
    const suffixe = () => `${Date.now()}${String((rang += 1)).padStart(4, '0')}`;
    const comptes = {};
    const auth = (cle) => comptes[cle].auth;
    const sa = () => auth('SA');

    const creerCompte = async (role, libelle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `i3c3a.${libelle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${s}@iris.test`, name: `TEST ${libelle} ${s}`, role, ...extra } });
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
    // Date passée en JJ-MM-AAAA, format métier (dateIsoStricte accepte aussi AAAA-MM-JJ, éprouvé à part).
    const lireEtat = (date, en = sa()) => appeler('get', `/commissions/etat${date === undefined ? '' : `?date=${encodeURIComponent(date)}`}`, undefined, en);
    const etat = (jour, en = sa()) => ok(lireEtat(fr(jour), en));
    const calcul = (mois) => ok(appeler('get', `/commissions?mois=${encodeURIComponent(mois)}`));
    const arreter = (mois) => appeler('post', '/commissions/arretes', { mois });
    const regler = (faitGenerateur, jourCoupure = null) => ok(appeler('put', '/plans-commerciaux/reglages', { faitGenerateur, jourCoupure }));
    const regulariser = (corps) => ok(appeler('post', '/commissions/regularisations', corps), 201);

    // --- Lecture de l'état, ramenée aux valeurs que fixe le cadrage ---
    const parType = { MOIS: 0, COMPLEMENT: 1, REGULARISATION: 2 };
    const cleUnite = (u) => `${u.mois ?? u.jour}|${parType[u.type]}|${u.jour ?? ''}`;
    const vueUnite = (u) => ({
      type: u.type, mois: u.mois, jour: u.jour, moisDu: u.moisDu, groupe: u.groupe, arreteLe: u.arreteLe, exerciceAnterieur: u.exerciceAnterieur,
      aChevalSurLaDate: u.aChevalSurLaDate, montantMois: u.montantMois, montantDate: u.montantDate, annulee: u.annulee,
      ...(u.type === 'REGULARISATION' ? { regularisationId: u.regularisationId, motif: u.motif } : {}),
    });
    const unitesDe = (corps, compte) => corps.unites.filter((u) => u.commercialId === compte.id).map(vueUnite).sort((a, b) => (cleUnite(a) < cleUnite(b) ? -1 : 1));
    const triees = (liste) => [...liste].sort((a, b) => (cleUnite(a) < cleUnite(b) ? -1 : 1));
    // Unités attendues.
    const uMois = (mois, { groupe, arreteLe = null, anterieur = false, aCheval = false, montantMois, montantDate = montantMois }) => ({
      type: 'MOIS', mois, jour: null, moisDu: mois, groupe, arreteLe, exerciceAnterieur: anterieur, aChevalSurLaDate: aCheval, montantMois, montantDate, annulee: false,
    });
    const uComplement = (origine, moisDu, { groupe, arreteLe = null, anterieur = false, aCheval = false, montant }) => ({
      type: 'COMPLEMENT', mois: origine, jour: null, moisDu, groupe, arreteLe, exerciceAnterieur: anterieur, aChevalSurLaDate: aCheval, montantMois: montant, montantDate: montant, annulee: false,
    });
    const uRegul = (r, { moisDu = '2025-04', groupe = 'NON_ARRETE', arreteLe = null, anterieur = false, aCheval = false }) => ({
      type: 'REGULARISATION', mois: r.moisOrigine, jour: r.jour, moisDu, groupe, arreteLe, exerciceAnterieur: anterieur, aChevalSurLaDate: aCheval,
      montantMois: r.montant, montantDate: r.montant, annulee: r.annulee, regularisationId: r.id, motif: r.motif,
    });
    const vueLigne = (l) => ({
      chantierId: l.chantierId, chantier: l.chantier, commercialId: l.commercialId, jourFaitGenerateur: l.jourFaitGenerateur, faitGenerateur: l.faitGenerateur,
      mois: l.mois, moisDu: l.moisDu, statutMois: l.statutMois, tardive: l.tardive, nature: l.nature, base: l.base, baseFigeeLe: l.baseFigeeLe,
      partMois: l.partMois, ...(l.tardive ? {} : { partDate: l.partDate }), motifSansMontant: l.motifSansMontant, apresLaDate: l.apresLaDate,
    });
    // Ligne d'une affaire tardive : sa « part à la date » n'est pas fixée par le cadrage (§ 6 : part d'information, hors totaux ;
    // complément non scindé) ; elle n'est pas comparée.
    const lignesDe = (corps, compte) => corps.lignes.filter((l) => l.commercialId === compte.id).map(vueLigne);
    const ligne = (chantier, compte, {
      jour, fait = 'COMMANDE', nature = 'CA', mois, moisDu = mois, statut, tardive = false, base, figeeLe = null, partMois, partDate = partMois, motif = null, apres = false, nom = chantier.nom,
    }) => ({
      chantierId: chantier.id, chantier: nom, commercialId: compte.id, jourFaitGenerateur: jour, faitGenerateur: fait, mois, moisDu, statutMois: statut, tardive, nature, base,
      baseFigeeLe: figeeLe, partMois, ...(tardive ? {} : { partDate }), motifSansMontant: motif, apresLaDate: apres,
    });
    const commercialDe = (corps, compte) => corps.commerciaux.find((c) => c.commercialId === compte.id);
    const totauxDe = (corps, compte) => {
      const c = commercialDe(corps, compte);
      assert.ok(c, `${compte.name} : présent dans les totaux par commercial (${corps.date})`);
      return { partMois: c.partMois, partDate: c.partDate };
    };
    // Totaux recalculés depuis les unités rendues (contrôle de cohérence de la réponse, en plus des valeurs attendues).
    const sommeUnites = (liste, champ, filtre = () => true) => centimes(...liste.filter((u) => !u.annulee && filtre(u)).map((u) => u[champ]));
    const coherents = (corps) => {
      for (const champ of ['montantMois', 'montantDate']) {
        const cle = champ === 'montantMois' ? 'partMois' : 'partDate';
        const t = corps.totaux[cle];
        for (const groupe of ['ARRETE_AU_PLUS_TARD', 'ARRETE_APRES', 'NON_ARRETE']) assert.equal(t.groupes[groupe], sommeUnites(corps.unites, champ, (u) => u.groupe === groupe), `${corps.date} : total ${cle} du groupe ${groupe}`);
        assert.equal(t.total, sommeUnites(corps.unites, champ), `${corps.date} : total général ${cle}`);
        assert.equal(t.dontExerciceAnterieur, sommeUnites(corps.unites, champ, (u) => u.exerciceAnterieur), `${corps.date} : sous-total exercice antérieur ${cle}`);
        for (const c of corps.commerciaux) assert.equal(c[cle].total, sommeUnites(corps.unites.filter((u) => u.commercialId === c.commercialId), champ), `${corps.date} : total ${cle} de ${c.commercial}`);
      }
    };

    // --- État de la base ---
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await sql.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`)).rows.map((t) => t.tablename);
        assert.ok(['ArreteCommission', 'ReleveCommission', 'LigneArreteCommission', 'ComplementCommission', 'RegularisationCommission', 'ExerciceComptable', 'JournalAdministration', 'User'].every((t) => tables.includes(t)) && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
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
    // Exercices déclarés : la liste remplace celle de la base ([début, clôture] en AAAA-MM-JJ).
    const exercices = async (lignes) => {
      await enReplica(['DELETE FROM "ExerciceComptable"'], ...lignes.map(([debut, cloture]) => [
        `INSERT INTO "ExerciceComptable" ("id", "debut", "cloture", "updatedAt") VALUES ($1, $2::date, $3::date, now())`, [randomUUID(), debut, cloture],
      ]));
    };
    const E2025 = ['2025-01-01', '2025-12-31'];
    // Jour de création d'un arrêté (instant UTC, colonne sans fuseau comme les autres instants de Prisma).
    const dater = (mois, instant) => enReplica([`UPDATE "ArreteCommission" SET "creeLe" = $1::timestamp WHERE "mois" = $2`, [instant, mois]]);
    const annulerChantier = (chantier) => enReplica([
      `UPDATE "Chantier" SET "statut" = 'ANNULE', "annuleLe" = now(), "annuleParId" = $2, "motifAnnulation" = 'TEST annulation I3c3a' WHERE "id" = $1`, [chantier.id, secours.id],
    ]);
    // Plans (structure d'I-1a) : un plan, une version datée du 01-01-2024, l'attribution du commercial à la même date.
    const planDe = async (compte, contenu) => {
      const c = { baremeStandard: [], baremeReduit: PLAT(2), objectifCaMensuel: 0, primeObjectifCa: 0, objectifMargeMensuel: 0, primeObjectifMarge: 0, primeSuiviAdministratif: 0, ...contenu };
      const plan = { id: randomUUID(), nom: `TEST Plan I3c3a ${suffixe()}`, version: randomUUID() };
      await enReplica(
        [`INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())`, [plan.id, plan.nom, secours.id]],
        [`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa", "objectifMargeMensuel", "primeObjectifMarge", "primeSuiviAdministratif", "createdById")
          VALUES ($1, $2, '2024-01-01'::date, $3::jsonb, $4::jsonb, $5::numeric, $6::numeric, $7::numeric, $8::numeric, $9::numeric, $10)`,
        [plan.version, plan.id, JSON.stringify(c.baremeStandard), JSON.stringify(c.baremeReduit), String(c.objectifCaMensuel), String(c.primeObjectifCa), String(c.objectifMargeMensuel), String(c.primeObjectifMarge), String(c.primeSuiviAdministratif), secours.id]],
        [`INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, '2024-01-01'::date, $4)`, [randomUUID(), compte.id, plan.id, secours.id]],
      );
      return plan;
    };
    // Affaire : chantier du commercial ; avec `signeLe` (instant), le devis signé (au total HT donné) converti en ce chantier ;
    // sans devis : repli de la commande sur la fin des travaux (première clôture, à défaut date de fin d'un chantier terminé),
    // base marge (vendu − achats) ; `achats` : [[jour, montant HT]].
    const poserAffaire = async ({ commercial, nom, signeLe = null, totalHt = 0, vendu = totalHt, statut = 'EN_COURS', premiereCloture = null, dateFin = null, achats = [] }) => {
      const s = suffixe();
      const chantier = { id: randomUUID(), nom: `TEST I3c3a ${nom} ${s}`, devis: null };
      const requetes = [[
        `INSERT INTO "Chantier" ("id", "nom", "client", "clientId", "dateDebut", "dateFin", "premiereClotureLe", "statut", "budgetGlobalVendu", "baremeReduit", "commercialId", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, '2024-01-02T00:00:00.000Z'::timestamp, $5::timestamp, $6::date, $7, $8::numeric, false, $9, '2024-01-15T09:00:00.000Z'::timestamp, now())`,
        [chantier.id, chantier.nom, clientNom, clientId, dateFin, premiereCloture, statut, String(vendu), commercial.id],
      ]];
      if (signeLe) {
        chantier.devis = { id: randomUUID(), dossierId: randomUUID(), numero: `TEST-D-I3C3A-${s}`, version: 1 };
        requetes.push(
          [`INSERT INTO "Devis" ("id", "dossierId", "numero", "version", "clientId", "objet", "statut", "totalHt", "totalTva", "totalTtc", "commercialId", "updatedAt")
            VALUES ($1, $2, $3, 1, $4, $5, 'ACCEPTE', $6::numeric, round($6::numeric * 0.2, 2), round($6::numeric * 1.2, 2), $7, now())`,
          [chantier.devis.id, chantier.devis.dossierId, chantier.devis.numero, clientId, `TEST Devis I3c3a ${s}`, String(totalHt), commercial.id]],
          [`INSERT INTO "DevisSignature" ("id", "devisId", "enregistreParId", "signataire", "empreinte", "signeLe", "fuseauHoraire") VALUES ($1, $2, $3, 'TEST Signataire I3c3a', $4, $5::timestamp, 'Europe/Paris')`,
            [randomUUID(), chantier.devis.id, secours.id, `empreinte-i3c3a-${s}`, signeLe]],
          [`INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang") VALUES ($1, $2, $3, 'CHANTIER', $4, 1)`,
            [randomUUID(), chantier.devis.id, chantier.devis.dossierId, chantier.id]],
        );
      }
      for (const [jour, montant] of achats) {
        requetes.push([`INSERT INTO "AchatReel" ("id", "chantierId", "categorieId", "fournisseurId", "createdById", "date", "description", "montantHT", "updatedAt", "updatedById")
          VALUES ($1, $2, $3, $4, $5, $6::timestamp, 'TEST achat I3c3a', $7::numeric, now(), $5)`, [randomUUID(), chantier.id, categorieId, fournisseurId, secours.id, `${jour}T00:00:00.000Z`, String(montant)]]);
      }
      await enReplica(...requetes);
      return chantier;
    };
    // Affaire signée au jour donné (09:00 UTC : même jour civil à Paris et à Cayenne), devis au total HT donné.
    const signee = (commercial, nom, jour, totalHt) => poserAffaire({ commercial, nom, signeLe: `${jour}T09:00:00.000Z`, totalHt });
    const de = (corps, compte) => {
      const c = corps.commerciaux.find((x) => x.commercial.id === compte.id);
      assert.ok(c, `${compte.name} : compte calculé en ${corps.mois}`);
      return c;
    };
    const montantLigne = (c, chantier) => c.lignes.find((l) => l.chantierId === chantier.id)?.montantIndicatif;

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
      sql = new pg.Client({ connectionString: cible.toString(), application_name: 'iris-test-commissions-etat' });
      await sql.connect();
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, email: true, role: true } });
      assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
      comptes.SA = { ...secours, auth: entete(jwt.sign({ id: secours.id }, process.env.JWT_SECRET)) };
      comptes.AD = await creerCompte('ADMIN', 'AD');
      comptes['AD-COM'] = await creerCompte('ADMIN', 'AD-COM', { estCommercial: true });
      comptes['AD-DESACTIVE'] = await creerCompte('ADMIN', 'AD-DESACTIVE', { actif: false });
      for (const [cle, role] of [['DIR', 'DIRECTEUR'], ['RESP', 'RESPONSABLE'], ['CT', 'CONDUCTEUR_TRAVAUX'], ['TECH', 'TECHNICIEN'], ['AT', 'ASSISTANTE_TECHNIQUE'], ['COM', 'COMMERCIAL'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE']]) {
        comptes[cle] = await creerCompte(role, cle);
      }
      clientId = randomUUID(); clientNom = `TEST Client état ${suffixe()}`;
      categorieId = randomUUID(); fournisseurId = randomUUID();
      await enReplica(
        [`INSERT INTO "Client" ("id", "raisonSociale", "updatedAt") VALUES ($1, $2, now())`, [clientId, clientNom]],
        [`INSERT INTO "Categorie" ("id", "nom") VALUES ($1, $2)`, [categorieId, `TEST Catégorie I3c3a ${suffixe()}`]],
        [`INSERT INTO "Fournisseur" ("id", "nom", "updatedAt") VALUES ($1, $2, now())`, [fournisseurId, `TEST Fournisseur I3c3a ${suffixe()}`]],
      );
      await ok(appeler('put', '/company', SOCIETE));
      await regler('COMMANDE', null);
      // Réglages et paramètres lus une première fois (leurs lignes se créent à la première lecture) : l'empreinte des lectures
      // ne compte ensuite que ce que l'état écrirait.
      await etat('2025-07-11');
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
    // Phase A : droits, date, date par défaut (aucune affaire)
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, § 2.1 : « mêmes lecteurs que GET /api/commissions (requireAdmin) ; le commercial reçoit 403 » ; route en session
    // seulement (calculRoutes.ts). La réponse est la même pour le super administrateur, l'administrateur (aussi commercial ou non)
    // et le directeur, à l'heure de lecture près ; elle n'écrit rien. Sans affaire ni exercice : aucune unité, totaux nuls,
    // avertissement « sans exercice » ; mois à cheval sur le 11-07-2025 (non arrêté) : du 01-07 au 31-07, 31 jours, 11 écoulés.
    // Écarte : une lecture ouverte au commercial, au directeur commercial, à l'assistante commerciale ou au comptable ; une clé
    // d'intégration admise ; une route /api/v1 ; un refus de date rendu avant le refus de droit ; une lecture qui écrit.
    test('GET /api/commissions/etat : 401 sans session, jeton invalide, compte désactivé ou clé d’intégration ; aucune route /api/v1 ; 403 hors de l’administration (le commercial compris), avant toute lecture de la date ; 200 et même corps pour le super administrateur, l’administrateur (aussi commercial ou non) et le directeur, sans écriture', async () => {
      const chemin = '/api/commissions/etat?date=11-07-2025';
      const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST Clé I3c3a ${suffixe()}`, scopes: ['clients:read', 'chantiers:read'] }), 201);
      await sansEcriture(() => request(app).get(chemin), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => request(app).get(chemin).set('Authorization', 'Bearer jeton-invalide'), 401, REFUS.session, 'jeton invalide');
      await sansEcriture(() => lireEtat('11-07-2025', auth('AD-DESACTIVE')), 401, REFUS.desactive, 'administrateur désactivé');
      await sansEcriture(() => request(app).get(chemin).set('Authorization', `Bearer ${cle.apiKey}`), 401, REFUS.session, 'clé d’intégration');
      const v1 = await request(app).get('/api/v1/commissions/etat?date=11-07-2025').set('Authorization', `Bearer ${cle.apiKey}`);
      assert.equal(v1.status, 404, 'aucune route par clé');
      for (const qui of ['COM', 'DC', 'AC', 'AT', 'CT', 'RESP', 'TECH', 'CPT']) {
        for (const date of ['11-07-2025', '31-02-2025', '31-12-2999', undefined]) await sansEcriture(() => lireEtat(date, auth(qui)), 403, REFUS.administration, `${qui}, date ${date}`);
      }
      const corps = {};
      for (const qui of ['SA', 'AD', 'AD-COM', 'DIR']) {
        const avant = Date.now();
        corps[qui] = (await sansEcriture(() => lireEtat('11-07-2025', auth(qui)), 200, undefined, qui)).body;
        const lu = Date.parse(corps[qui].lectureLe);
        assert.ok(lu >= avant - 1000 && lu <= Date.now() + 1000, `${qui} : heure de lecture rendue (${corps[qui].lectureLe})`);
      }
      const sansHeure = ({ lectureLe: _l, ...reste }) => reste;
      for (const qui of ['AD', 'AD-COM', 'DIR']) assert.deepEqual(sansHeure(corps[qui]), sansHeure(corps.SA), `${qui} : même réponse que le super administrateur`);
      const c = corps.SA;
      assert.deepEqual(Object.keys(c).sort(), ['aujourdhui', 'avertissements', 'commerciaux', 'contrats', 'contratsSansMontant', 'date', 'dateParDefaut', 'exercice', 'lectureLe', 'lignes', 'moisACheval', 'primes', 'reglages', 'totaux', 'unites']);
      assert.deepEqual([c.contrats, c.contratsSansMontant], [[], []], 'aucun contrat (I-4b-3)');
      assert.deepEqual([c.date, c.exercice, c.reglages, c.avertissements, c.unites, c.lignes, c.primes, c.commerciaux], ['2025-07-11', null, { faitGenerateur: 'COMMANDE', jourCoupure: null }, [AVERTISSEMENT_SANS_EXERCICE], [], [], [], []]);
      assert.deepEqual(c.totaux, { partMois: totaux(), partDate: totaux() });
      assert.deepEqual(c.moisACheval, { mois: '2025-07', premierJour: '2025-07-01', dernierJour: '2025-07-31', joursDuMois: 31, joursEcoules: 11, statut: 'OUVERT', arreteLe: null });
    });

    // Cadrage, § 2.2 : « date lue par dateIsoStricte ; invalide : 400. Date future (après le jour de la société) : 400 » ; le jour
    // même est admis. JJ-MM-AAAA (format métier) et AAAA-MM-JJ désignent le même jour ; la réponse rend la date retenue en
    // AAAA-MM-JJ. Écarte : une date impossible acceptée (31-02, 30-02, mois 13, jour 00) ; un autre séparateur ; une date vide lue
    // comme la date par défaut ; une date répétée ; le lendemain du jour de la société accepté ; le jour même refusé ; une écriture.
    test('date : invalide (31-02-2025, 2025-02-30, mois 13, jour 00, séparateur « / », chiffres seuls, vide, répétée) refusée 400 ; lendemain du jour de la société et 31-12-2999 refusés 400 (date future) ; le jour même accepté ; JJ-MM-AAAA et AAAA-MM-JJ lus au même jour', async () => {
      for (const date of ['31-02-2025', '2025-02-30', '2025-13-01', '00-01-2025', '2025/03/01', '1-3-2025', '20250301', 'abc', '']) {
        await sansEcriture(() => lireEtat(date), 400, REFUS.date, `date « ${date} »`);
      }
      await sansEcriture(() => appeler('get', '/commissions/etat?date=2025-01-02&date=2025-01-03'), 400, REFUS.date, 'date répétée');
      await horsDuPassageDeMinuit();
      const aujourdhui = jourDans(FUSEAU_PAR_DEFAUT);
      for (const date of [fr(lendemain(aujourdhui)), lendemain(aujourdhui), '31-12-2999']) await sansEcriture(() => lireEtat(date), 400, REFUS.future, `date future ${date}`);
      const duJour = (await sansEcriture(() => lireEtat(fr(aujourdhui)), 200, undefined, 'jour même')).body;
      assert.deepEqual([duJour.date, duJour.aujourdhui], [aujourdhui, aujourdhui]);
      const [francais, iso] = [await ok(lireEtat('11-07-2025')), await ok(lireEtat('2025-07-11'))];
      assert.deepEqual([francais.date, iso.date], ['2025-07-11', '2025-07-11']);
    });

    // Cadrage, § 2.3 (choix par défaut 1, à confirmer) : « sans date : clôture du dernier exercice clos (listeExercices,
    // statutExercice = CLOS), sinon le jour de la société ; la réponse rend la date retenue ». Exercice clos : clôture antérieure au
    // jour de la société ; au-delà de la ligne saisie, les exercices se déduisent de douze mois. Avec l'exercice saisi du
    // 01-01-2025 au 31-12-2025 et un jour Y de la société (Y ≥ 2026), le dernier exercice clos finit le 31-12 de l'année Y − 1
    // (le 31-12-2025 au 29-12-2026), y compris quand l'exercice 2024 est saisi lui aussi. Écarte : la clôture de l'exercice en
    // cours ; la première clôture close (31-12-2024) au lieu de la dernière ; aucune date par défaut sans exercice ; une date par
    // défaut absente d'une réponse à date explicite.
    test('date par défaut : le jour de la société sans exercice, ou sans exercice clos ; sinon la clôture du dernier exercice clos (31-12 de l’année précédente avec un exercice saisi pour 2025), rendue dans « date » et « dateParDefaut »', async () => {
      await horsDuPassageDeMinuit();
      const aujourdhui = jourDans(FUSEAU_PAR_DEFAUT);
      const annee = Number(aujourdhui.slice(0, 4));
      assert.ok(annee >= 2026, `témoin : jour de la société ${aujourdhui}`);
      await exercices([]);
      let corps = (await sansEcriture(() => lireEtat(undefined), 200, undefined, 'sans exercice')).body;
      assert.deepEqual([corps.date, corps.dateParDefaut, corps.exercice], [aujourdhui, aujourdhui, null]);
      await exercices([[`${annee}-01-01`, `${annee}-12-31`]]);
      corps = await ok(lireEtat(undefined));
      assert.deepEqual([corps.date, corps.dateParDefaut, corps.exercice], [aujourdhui, aujourdhui, { debut: `${annee}-01-01`, cloture: `${annee}-12-31` }], 'exercice en cours seul');
      await exercices([E2025]);
      corps = await ok(lireEtat(undefined));
      const cloture = `${annee - 1}-12-31`;
      assert.deepEqual([corps.date, corps.dateParDefaut, corps.exercice], [cloture, cloture, { debut: `${annee - 1}-01-01`, cloture }], 'dernier exercice clos');
      assert.deepEqual(corps.avertissements, [], 'la date par défaut est dans un exercice');
      await exercices([['2024-01-01', '2024-12-31'], E2025]);
      corps = await ok(lireEtat(undefined));
      assert.deepEqual([corps.date, corps.dateParDefaut], [cloture, cloture], 'deux exercices saisis clos : le dernier (et non le 31-12-2024)');
      await exercices([E2025]);
      corps = await etat('2025-03-31');
      assert.deepEqual([corps.date, corps.dateParDefaut], ['2025-03-31', cloture], 'date explicite : la date par défaut reste rendue');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Phase B : mise en place, puis lectures à plusieurs dates
    // ------------------------------------------------------------------------------------------------------------------

    // Données du scénario (fait générateur « commande », mois civils), avec leurs témoins lus par GET /api/commissions :
    //  - KA (PROG) : A2, 8 000,00 € signé le 10-12-2024 → relevé de 12-2024 : 400,00 € ; puis, après l'arrêté de 03-2025, T,
    //    4 000,00 € signé le 15-12-2024 (affaire tardive de 12-2024, ex. 4) → recalcul 12 000 → 660,00 ; complément 260,00 ; part
    //    de T 220,00 (= 660 × 4 000 / 12 000).
    //  - KR (PROG) : R1, 2 000,00 € signé le 20-11-2024, après l'arrêté de 03-2025 : affaire tardive d'un mois réputé arrêté (11-2024),
    //    complément 100,00 € (montant arrêté nul).
    //  - KD (5 %) : D1 1 234,50 € (08-01-2025), D2 2 469,10 € (09-01-2025) → parts exactes 61,725 et 123,455, mois 185,18 (ex. 3).
    //  - KF (PROG) : F1 5 000,00 € (10-02-2025), F2 3 000,00 € (12-02-2025), F3 sans devis, terminé le 14-02-2025 (date de fin, sans
    //    première clôture : fin des travaux, base marge 2 000,00 €) → total 10 000 → 500,00 ; parts 250,00, 150,00, 100,00 ; F4
    //    1 000,00 € (06-07-2025), non figée.
    //  - KM (PROG, objectif de CA 10 000,00 €, prime 300,00 €) : M1 6 000,00 € (05-03-2025), M2 9 000,00 € (20-03-2025) → relevé de
    //    03-2025 : commission 900,00 + prime 300,00 = 1 200,00 ; parts 360,00 et 540,00.
    //  - KB (comme KM) : B1 6 000,00 € (05-07-2025), B2 9 000,00 € (20-07-2025) (ex. 1 et 6).
    //  - KC (PROG) : C1 6 000,00 € (05-07-2025), C2 sans devis, première clôture le 12-07-2025, vendu 1 000,00 €, achat 3 000,00 €
    //    → marge −2 000,00 (ex. 2) : total 4 000 → 200,00, réparti sur C1 seule (prorata des affaires positives).
    //  - KE (5 %) : E1 1 234,50 € (02-07-2025), E2 2 469,10 € (03-07-2025) : ex. 3 en mois non arrêté.
    //  - KH (PROG), parti (désactivé, fin du contrat le 15-07-2025) : H1 3 000,00 € (03-07-2025) → 150,00 ; H2 2 000,00 €
    //    (18-07-2025), après la fin du contrat : sans montant.
    //  - KS (sans plan) : S1 1 000,00 € (04-07-2025) : sans montant (sans plan).
    //  - KG (sans plan) : régularisations saisies au premier mois ouvert (04-2025) : RG1 +50,10 (28-04-2025, mois d'origine 02-2025),
    //    RG2 −20,20 (25-04-2025, sans mois d'origine), RG3 +30,00 (22-04-2025, annulée), RG4 +5,00 (20-01-2025, mois d'origine
    //    03-2025), RG5 +7,00 (26-04-2025, mois d'origine 12-2024) → montant dû du mois ouvert 41,90 (annulée non comptée).
    // Arrêtés de 12-2024 à 03-2025 (le premier arrêté part du mois le plus ancien qui a une affaire), jours de création replacés.
    test('mise en place : affaires, arrêtés de 12-2024 à 03-2025, affaires tardives, régularisations, exercice 2025 ; témoins des relevés, des compléments et du montant dû lus par GET /api/commissions', async () => {
      s.KA = await nouveauCommercial('KA'); await planDe(s.KA, { baremeStandard: PROGRESSIF });
      s.KB = await nouveauCommercial('KB'); s.PB = await planDe(s.KB, { baremeStandard: PROGRESSIF, objectifCaMensuel: 10000, primeObjectifCa: 300 });
      s.KC = await nouveauCommercial('KC'); await planDe(s.KC, { baremeStandard: PROGRESSIF });
      s.KD = await nouveauCommercial('KD'); await planDe(s.KD, { baremeStandard: PLAT(5) });
      s.KE = await nouveauCommercial('KE'); await planDe(s.KE, { baremeStandard: PLAT(5) });
      s.KF = await nouveauCommercial('KF'); await planDe(s.KF, { baremeStandard: PROGRESSIF });
      s.KG = await nouveauCommercial('KG');
      s.KH = await nouveauCommercial('KH parti', { actif: false, dateFinContrat: new Date('2025-07-15T00:00:00.000Z') }); await planDe(s.KH, { baremeStandard: PROGRESSIF });
      s.KM = await nouveauCommercial('KM'); s.PM = await planDe(s.KM, { baremeStandard: PROGRESSIF, objectifCaMensuel: 10000, primeObjectifCa: 300 });
      s.KR = await nouveauCommercial('KR'); await planDe(s.KR, { baremeStandard: PROGRESSIF });
      s.KS = await nouveauCommercial('KS');
      s.A2 = await signee(s.KA, 'A2', '2024-12-10', 8000);
      s.D1 = await signee(s.KD, 'D1', '2025-01-08', 1234.5);
      s.D2 = await signee(s.KD, 'D2', '2025-01-09', 2469.1);
      s.F1 = await signee(s.KF, 'F1', '2025-02-10', 5000);
      s.F2 = await signee(s.KF, 'F2', '2025-02-12', 3000);
      s.F3 = await poserAffaire({ commercial: s.KF, nom: 'F3', vendu: 2000, statut: 'TERMINE', dateFin: '2025-02-14T00:00:00.000Z' });
      s.M1 = await signee(s.KM, 'M1', '2025-03-05', 6000);
      s.M2 = await signee(s.KM, 'M2', '2025-03-20', 9000);
      s.B1 = await signee(s.KB, 'B1', '2025-07-05', 6000);
      s.B2 = await signee(s.KB, 'B2', '2025-07-20', 9000);
      s.C1 = await signee(s.KC, 'C1', '2025-07-05', 6000);
      s.C2 = await poserAffaire({ commercial: s.KC, nom: 'C2', vendu: 1000, statut: 'TERMINE', premiereCloture: '2025-07-12', dateFin: '2025-07-12T00:00:00.000Z', achats: [['2025-07-01', 3000]] });
      s.E1 = await signee(s.KE, 'E1', '2025-07-02', 1234.5);
      s.E2 = await signee(s.KE, 'E2', '2025-07-03', 2469.1);
      s.H1 = await signee(s.KH, 'H1', '2025-07-03', 3000);
      s.H2 = await signee(s.KH, 'H2', '2025-07-18', 2000);
      s.F4 = await signee(s.KF, 'F4', '2025-07-06', 1000);
      s.S1 = await signee(s.KS, 'S1', '2025-07-04', 1000);

      // Témoins des mois avant leur arrêté (lecture indicative, calcul.ts).
      const decembre = de(await calcul('2024-12'), s.KA);
      assert.deepEqual([decembre.montantCalcule, montantLigne(decembre, s.A2)], [400, 400]);
      const janvier = de(await calcul('2025-01'), s.KD);
      assert.deepEqual([janvier.montantCalcule, montantLigne(janvier, s.D1), montantLigne(janvier, s.D2)], [185.18, 61.725, 123.455]);
      const fevrier = de(await calcul('2025-02'), s.KF);
      assert.deepEqual([fevrier.montantCalcule, montantLigne(fevrier, s.F1), montantLigne(fevrier, s.F2), montantLigne(fevrier, s.F3)], [500, 250, 150, 100]);
      const f3 = fevrier.lignes.find((l) => l.chantierId === s.F3.id);
      assert.deepEqual([f3.faitGenerateur, f3.jourFaitGenerateur, f3.nature, f3.base], ['FIN_TRAVAUX', '2025-02-14', 'MARGE', 2000]);
      const mars = de(await calcul('2025-03'), s.KM);
      assert.deepEqual([mars.commission, mars.objectifs.primeObjectifCa, mars.montantCalcule, montantLigne(mars, s.M1), montantLigne(mars, s.M2)], [900, 300, 1200, 360, 540]);
      const juillet = await calcul('2025-07');
      const kb = de(juillet, s.KB); const kc = de(juillet, s.KC); const ke = de(juillet, s.KE); const kh = de(juillet, s.KH);
      assert.deepEqual([kb.commission, kb.montantCalcule, montantLigne(kb, s.B1), montantLigne(kb, s.B2)], [900, 1200, 360, 540]);
      assert.deepEqual([kc.commission, montantLigne(kc, s.C1), montantLigne(kc, s.C2), kc.lignes.find((l) => l.chantierId === s.C2.id).base], [200, 200, 0, -2000]);
      assert.deepEqual([ke.montantCalcule, montantLigne(ke, s.E1), montantLigne(ke, s.E2)], [185.18, 61.725, 123.455]);
      assert.deepEqual([kh.montantCalcule, montantLigne(kh, s.H1), kh.sansMontant.map((l) => [l.chantierId, l.motif])], [150, 150, [[s.H2.id, 'APRES_FIN_CONTRAT']]]);
      assert.deepEqual(de(juillet, s.KS).sansMontant.map((l) => [l.chantierId, l.motif]), [[s.S1.id, 'SANS_PLAN']]);

      for (const mois of ['2024-12', '2025-01', '2025-02', '2025-03']) await ok(arreter(mois), 201);
      await dater('2024-12', '2025-01-05T10:00:00.000Z');
      await dater('2025-01', '2025-02-03T10:00:00.000Z');
      await dater('2025-02', '2025-03-31T22:30:00.000Z');
      await dater('2025-03', '2025-04-10T21:59:59.000Z');

      s.T = await signee(s.KA, 'T', '2024-12-15', 4000);
      s.R1 = await signee(s.KR, 'R1', '2024-11-20', 2000);
      const corpsRegul = (cle, montant, jour, moisOrigine) => ({ commercialId: s.KG.id, montant, motif: `TEST ${cle} état des commissions`, jour, ...(moisOrigine ? { moisOrigine } : {}) });
      const saisie = async (cle, montant, jour, moisOrigine, valeur) => {
        const r = (await regulariser(corpsRegul(cle, montant, jour, moisOrigine))).regularisation;
        assert.equal(r.mois, '2025-04', `${cle} : au premier mois ouvert`);
        s[cle] = { id: r.id, montant: valeur, jour: `${jour.slice(6, 10)}-${jour.slice(3, 5)}-${jour.slice(0, 2)}`, moisOrigine: moisOrigine ?? null, motif: `TEST ${cle} état des commissions`, annulee: false };
      };
      await saisie('RG1', '50.10', '28-04-2025', '2025-02', 50.1);
      await saisie('RG2', '-20.20', '25-04-2025', null, -20.2);
      await saisie('RG3', '30.00', '22-04-2025', null, 30);
      await saisie('RG4', '5.00', '20-01-2025', '2025-03', 5);
      await saisie('RG5', '7.00', '26-04-2025', '2024-12', 7);
      await ok(appeler('post', `/commissions/regularisations/${s.RG3.id}/annulation`, { motif: 'TEST annulation RG3' }));
      s.RG3.annulee = true;

      // Témoins du premier mois ouvert : compléments (ex. 4, mois réputé arrêté) et régularisations.
      const avril = await calcul('2025-04');
      const ka = de(avril, s.KA);
      assert.deepEqual(ka.complements.map((k) => [k.moisOrigine, k.statutOrigine, k.recalculExact, k.montantArreteOrigine, k.montant, k.lignes.map((l) => [l.chantierId, l.montantIndicatif])]),
        [['2024-12', 'ARRETE', 660, 400, 260, [[s.T.id, 220]]]]);
      assert.deepEqual(de(avril, s.KR).complements.map((k) => [k.moisOrigine, k.statutOrigine, k.montant, k.lignes.map((l) => [l.chantierId, l.montantIndicatif])]),
        [['2024-11', 'REPUTE_ARRETE', 100, [[s.R1.id, 100]]]]);
      const kg = de(avril, s.KG);
      assert.deepEqual([kg.regularisations.length, kg.totalRegularisations, kg.montantDu], [5, 41.9, 41.9]);
      await exercices([E2025]);
    });

    // Cadrage, § 3 et 4 (E1, M1, M2 ; R-I3c3-4) : « arrêtée à la date : son mois dû a un arrêté dont le jour civil de création
    // (creeLe, fuseau de la société) tombe au plus tard à la date ; un mois arrêté le jour même compte comme arrêté à la date ».
    // Exercice 2025, mois arrêtés dans l'exercice, donc retenus quel que soit leur groupe :
    //  - au 31-03-2025 : 01-2025 (arrêté le 03-02) au plus tard ; 02-2025, arrêté le 31-03 à 22:30 UTC, soit le 01-04 à 00:30 à
    //    Paris : après la date (une lecture en UTC le mettrait au plus tard) ; 03-2025 (10-04) après ;
    //  - au 01-04-2025 : 02-2025 au plus tard (arrêté le jour même) ; au 09-04-2025 : 03-2025 après ; au 10-04-2025 : au plus tard
    //    (arrêté à 23:59:59, le jour même ; une comparaison stricte le mettrait après) ;
    //  - société à Cayenne (UTC−3), au 31-03-2025 : 02-2025 arrêté le 31-03 à 19:30, au plus tard (une lecture figée à Paris le
    //    mettrait après).
    // Montants : 185,18 (KD), 500,00 (KF), 1 200,00 (KM, primes comprises : mois terminé à la date).
    test('groupes : mois arrêté au plus tard à la date (le jour même compris), après la date ; jour de l’arrêté lu dans le fuseau de la société (Paris, puis Cayenne), et non en UTC', async () => {
      const groupes = async (jour) => {
        const corps = await etat(jour);
        coherents(corps);
        return [unitesDe(corps, s.KD), unitesDe(corps, s.KF), unitesDe(corps, s.KM)];
      };
      const kd = (groupe = 'ARRETE_AU_PLUS_TARD') => [uMois('2025-01', { groupe, arreteLe: '2025-02-03', montantMois: 185.18 })];
      const kf = (groupe, arreteLe = '2025-04-01') => [uMois('2025-02', { groupe, arreteLe, montantMois: 500 })];
      const km = (groupe) => [uMois('2025-03', { groupe, arreteLe: '2025-04-10', montantMois: 1200 })];
      assert.deepEqual(await groupes('2025-03-31'), [kd(), kf('ARRETE_APRES'), km('ARRETE_APRES')], '31-03-2025');
      assert.deepEqual(await groupes('2025-04-01'), [kd(), kf('ARRETE_AU_PLUS_TARD'), km('ARRETE_APRES')], '01-04-2025');
      assert.deepEqual(await groupes('2025-04-09'), [kd(), kf('ARRETE_AU_PLUS_TARD'), km('ARRETE_APRES')], '09-04-2025');
      assert.deepEqual(await groupes('2025-04-10'), [kd(), kf('ARRETE_AU_PLUS_TARD'), km('ARRETE_AU_PLUS_TARD')], '10-04-2025');
      await ok(appeler('put', '/company', { ...SOCIETE, fuseauHoraire: 'America/Cayenne' }));
      try {
        assert.deepEqual(await groupes('2025-03-31'), [kd(), kf('ARRETE_AU_PLUS_TARD', '2025-03-31'), km('ARRETE_APRES')], 'Cayenne, 31-03-2025');
      } finally {
        await ok(appeler('put', '/company', SOCIETE));
      }
    });

    // Cadrage, § 3 et 4 (R-I3c3-3, E6, ex. 8) : totaux construits à partir des unités (commission du mois, complément,
    // régularisation), par commercial, par groupe et général, avec le sous-total « exercice antérieur ». Au 31-03-2025, exercice
    // 2025, tout ce qui est retenu :
    //  - KD 01-2025 185,18 (au plus tard) ; KF 02-2025 500,00 (après) ; KM 03-2025 1 200,00 (après) ; KA 12-2024 non retenu (avant
    //    l'exercice, arrêté à la date) ;
    //  - KA complément de 12-2024 260,00 et KR complément de 11-2024 100,00 (non arrêtés, dus en 04-2025, exercice antérieur) ;
    //  - KG : RG1 50,10 (mois d'origine 02-2025), RG4 5,00 (03-2025), RG5 7,00 (12-2024, exercice antérieur) ; RG2 et RG3, datées
    //    des 25 et 22-04-2025 sans mois d'origine, non retenues.
    // Totaux : au plus tard 185,18 ; après 1 700,00 ; non arrêtés 422,10 ; total 2 307,28 ; dont exercice antérieur 367,00 ; part
    // à la date identique (aucun mois à cheval). Écarte : une somme binaire (2 307,2799999999997) ; RG2 ou RG3 comptées
    // (2 287,08 ou 2 337,28) ; le mois de KA repris (2 707,28) ; la part de T ajoutée au complément (2 527,28) ; un sous-total
    // d'exercice antérieur sans le complément de KR (267,00).
    test('totaux au 31-03-2025 : par commercial, par groupe (185,18 ; 1 700,00 ; 422,10), général (2 307,28) et dont exercice antérieur (367,00), sommes exactes des unités ; aucun mois à cheval, aucune prime', async () => {
      const corps = await etat('2025-03-31');
      coherents(corps);
      assert.deepEqual(corps.commerciaux.map((c) => c.commercialId), [s.KA, s.KD, s.KF, s.KG, s.KM, s.KR].map((c) => c.id), 'commerciaux présents, triés par nom');
      const attendus = new Map([
        [s.KA, totaux({ non: 260, anterieur: 260 })], [s.KD, totaux({ au: 185.18 })], [s.KF, totaux({ apres: 500 })],
        [s.KG, totaux({ non: 62.1, anterieur: 7 })], [s.KM, totaux({ apres: 1200 })], [s.KR, totaux({ non: 100, anterieur: 100 })],
      ]);
      for (const [compte, t] of attendus) assert.deepEqual(totauxDe(corps, compte), { partMois: t, partDate: t }, compte.name);
      const general = totaux({ au: 185.18, apres: 1700, non: 422.1, anterieur: 367 });
      assert.equal(general.total, 2307.28);
      assert.deepEqual(corps.totaux, { partMois: general, partDate: general });
      assert.equal(corps.unites.length, 8, 'trois commissions du mois, deux compléments, trois régularisations');
      assert.deepEqual([corps.moisACheval, corps.primes], [null, []]);
    });

    // Cadrage, § 5 (R-I3c3-2, E2, E3 ; ex. 1 et 6 sur un mois arrêté) : mois 03-2025 à cheval sur le 11-03-2025, arrêté après la
    // date (10-04-2025) : « part du mois » figée et « part à la date » recalculée sur les bases figées des seules affaires au plus
    // tard à la date. KM : M1 6 000 (05-03) ; M2 9 000 (20-03), postérieure. Commission du mois 900,00 (5 % de 10 000 + 8 % de
    // 5 000), part du mois de M1 = 900 × 6 000 / 15 000 = 360,00 ; part à la date = 5 % de 6 000 = 300,00 ; prime d'objectif
    // (300,00, objectif 10 000 atteint sur le mois, non à la date) listée à part : objectif, CA 6 000 à la date et 15 000 sur le
    // mois, 11 jours écoulés sur 31. Écarte : le relevé entier (1 200,00) ; la commission entière (900,00) ; la prime ajoutée
    // (660,00 ou 600,00) ; la part de M2 ou M2 listée ; une part à la date égale à la part du mois ; un prorata de prime (106,45).
    test('mois arrêté à cheval sur la date (ex. 1 et 6 sur les bases figées) : part du mois 360,00, part à la date 300,00, groupe « arrêté après la date », prime à part (objectif 10 000, CA 6 000 à la date et 15 000 sur le mois, 11 jours sur 31)', async () => {
      const corps = await etat('2025-03-11');
      coherents(corps);
      assert.deepEqual(unitesDe(corps, s.KM), [uMois('2025-03', { groupe: 'ARRETE_APRES', arreteLe: '2025-04-10', aCheval: true, montantMois: 360, montantDate: 300 })]);
      assert.deepEqual(lignesDe(corps, s.KM), [ligne(s.M1, s.KM, { jour: '2025-03-05', mois: '2025-03', statut: 'ARRETE', base: 6000, figeeLe: '2025-04-10', partMois: 360, partDate: 300 })]);
      assert.deepEqual(totauxDe(corps, s.KM), { partMois: totaux({ apres: 360 }), partDate: totaux({ apres: 300 }) });
      assert.deepEqual(corps.primes.filter((p) => p.commercialId === s.KM.id), [{
        commercialId: s.KM.id, commercial: s.KM.name, mois: '2025-03', figees: true, version: { id: s.PM.version, dateEffet: '2024-01-01' },
        objectifCa: 10000, primeObjectifCa: 300, objectifMarge: 0, primeObjectifMarge: 0, objectifMargeSansEffet: true,
        caALaDate: 6000, caDuMois: 15000, margeALaDate: 6000, margeDuMois: 15000, suiviMarque: false, primeSuivi: 0,
      }]);
      assert.deepEqual(corps.moisACheval, { mois: '2025-03', premierJour: '2025-03-01', dernierJour: '2025-03-31', joursDuMois: 31, joursEcoules: 11, statut: 'ARRETE', arreteLe: '2025-04-10' });
    });

    // Cadrage, § 5 (R-I3c3-2, E2, E3 ; ex. 1, 2, 3 et 6 sur un mois non arrêté) et § 6 (tri des lignes : jour du fait générateur,
    // puis commercial). Au 11-07-2025, 07-2025 est à cheval (non arrêté) :
    //  - KB (ex. 1 et 6) : part du mois de B1 360,00, part à la date 300,00 ; prime d'objectif à part (objectif 10 000, CA 6 000 à
    //    la date, 15 000 sur le mois) ; écarte 1 200,00 (mois entier, prime comprise), 900,00, 660,00 ;
    //  - KC (ex. 2) : C2 en perte (−2 000) le 12-07 : commission du mois 200,00, part du mois de C1 200,00, part à la date 300,00 ;
    //    écarte une perte ignorée (300,00 partout) ou une perte déduite à la date ;
    //  - KE (ex. 3 à cheval, affaires toutes à la date) : 185,18 pour les deux montants, parts 61,73 et 123,46 ; écarte la somme
    //    des parts arrondies (185,19) et un arrondi au plus proche pair (61,72) ;
    //  - KH, parti : H1 150,00 ; H2 (18-07) postérieure, non listée ; KS : S1 listée sans montant (sans plan), hors totaux ;
    //  - KF : F4 50,00.
    // Totaux généraux : au plus tard 1 885,18 (KD, KF, KM) ; non arrêtés, part du mois 1 347,08 (KA 260 + KR 100 + KG 41,90 + KB 360
    // + KC 200 + KE 185,18 + KH 150 + KF 50), part à la date 1 387,08 ; les deux estimations ne diffèrent que par le mois à cheval
    // (+40,00 = −60,00 pour KB, +100,00 pour KC). Au 05-07-2025, B1, signée ce jour-là, est « au plus tard à la date » (une
    // comparaison stricte la laisserait hors de l'état).
    test('mois non arrêté à cheval sur la date : ex. 1 (360,00 et 300,00), ex. 2 (200,00 et 300,00), ex. 3 (185,18, parts 61,73 et 123,46), primes à part (ex. 6), lignes au plus tard à la date (jour même compris) triées par jour puis commercial, totaux des deux estimations', async () => {
      const corps = await etat('2025-07-11');
      coherents(corps);
      const juillet = (montantMois, montantDate = montantMois) => [uMois('2025-07', { groupe: 'NON_ARRETE', aCheval: true, montantMois, montantDate })];
      assert.deepEqual(unitesDe(corps, s.KB), juillet(360, 300), 'KB');
      assert.deepEqual(unitesDe(corps, s.KC), juillet(200, 300), 'KC');
      assert.deepEqual(unitesDe(corps, s.KE), juillet(185.18), 'KE');
      assert.deepEqual(unitesDe(corps, s.KH), juillet(150), 'KH');
      const ouvert = { mois: '2025-07', statut: 'OUVERT' };
      assert.deepEqual(lignesDe(corps, s.KB), [ligne(s.B1, s.KB, { ...ouvert, jour: '2025-07-05', base: 6000, partMois: 360, partDate: 300 })]);
      assert.deepEqual(lignesDe(corps, s.KC), [ligne(s.C1, s.KC, { ...ouvert, jour: '2025-07-05', base: 6000, partMois: 200, partDate: 300 })]);
      assert.deepEqual(lignesDe(corps, s.KE), [
        ligne(s.E1, s.KE, { ...ouvert, jour: '2025-07-02', base: 1234.5, partMois: 61.73 }), ligne(s.E2, s.KE, { ...ouvert, jour: '2025-07-03', base: 2469.1, partMois: 123.46 }),
      ]);
      assert.deepEqual(lignesDe(corps, s.KH), [ligne(s.H1, s.KH, { ...ouvert, jour: '2025-07-03', base: 3000, partMois: 150 })]);
      assert.deepEqual(lignesDe(corps, s.KS), [ligne(s.S1, s.KS, { ...ouvert, jour: '2025-07-04', base: 1000, partMois: null, motif: 'SANS_PLAN' })]);
      assert.deepEqual(totauxDe(corps, s.KB), { partMois: totaux({ non: 360 }), partDate: totaux({ non: 300 }) });
      assert.deepEqual(totauxDe(corps, s.KC), { partMois: totaux({ non: 200 }), partDate: totaux({ non: 300 }) });
      if (commercialDe(corps, s.KS)) assert.deepEqual(totauxDe(corps, s.KS), { partMois: totaux(), partDate: totaux() }, 'KS : sans montant, hors totaux');
      assert.deepEqual(corps.primes.filter((p) => p.commercialId === s.KB.id), [{
        commercialId: s.KB.id, commercial: s.KB.name, mois: '2025-07', figees: false, version: { id: s.PB.version, dateEffet: '2024-01-01' },
        objectifCa: 10000, primeObjectifCa: 300, objectifMarge: 0, primeObjectifMarge: 0, objectifMargeSansEffet: true,
        caALaDate: 6000, caDuMois: 15000, margeALaDate: 6000, margeDuMois: 15000, suiviMarque: false, primeSuivi: 0,
      }]);
      assert.deepEqual(corps.moisACheval, { mois: '2025-07', premierJour: '2025-07-01', dernierJour: '2025-07-31', joursDuMois: 31, joursEcoules: 11, statut: 'OUVERT', arreteLe: null });
      // Tri des lignes : jour du fait générateur, puis commercial (07-03 : KE puis KH ; 07-05 : KB puis KC).
      assert.deepEqual(corps.lignes.map((l) => l.chantierId), [s.R1, s.T, s.D1, s.D2, s.F1, s.F2, s.F3, s.M1, s.M2, s.E1, s.E2, s.H1, s.S1, s.B1, s.C1, s.F4].map((c) => c.id));
      assert.deepEqual(corps.totaux, {
        partMois: totaux({ au: 1885.18, non: 1347.08, anterieur: 367 }),
        partDate: totaux({ au: 1885.18, non: 1387.08, anterieur: 367 }),
      });
      assert.equal(centimes(corps.totaux.partDate.total, -corps.totaux.partMois.total), 40, 'écart des deux estimations : le seul mois à cheval');
      // Affaire du jour même : au 05-07-2025, B1 (signée le 05-07) est à la date : mêmes montants qu'au 11-07 (360,00 et 300,00).
      const duJour = await etat('2025-07-05');
      coherents(duJour);
      assert.deepEqual(unitesDe(duJour, s.KB), juillet(360, 300), 'KB au 05-07-2025');
      assert.deepEqual(lignesDe(duJour, s.KB), [ligne(s.B1, s.KB, { ...ouvert, jour: '2025-07-05', base: 6000, partMois: 360, partDate: 300 })], 'B1, du jour même');
    });

    // Cadrage, § 5 : « un mois terminé au plus tard à la date a deux parts égales et un seul montant » ; § 3 : commission du mois
    // arrondie une fois, primes comprises ; § 6 : sans montant (après la fin du contrat, sans plan) listée avec son motif, hors
    // totaux ; commercial parti gardé. Au 10-08-2025 (07-2025 terminé, non arrêté) :
    //  - KB : 900,00 + prime 300,00 = 1 200,00, deux parts égales (B1 360,00 ; B2 540,00) ; écarte 360,00 / 300,00 (mois encore
    //    traité à cheval) ou 900,00 (prime oubliée) ;
    //  - KE : 185,18 (arrondi du total exact, non la somme des parts arrondies 185,19) ;
    //  - KC : C2 en perte listée avec une part nulle ; 200,00 ;
    //  - KH, désactivé, fin du contrat le 15-07-2025 : 150,00 ; H2 listée « après la fin du contrat », sans part ;
    //  - aucune prime de 07-2025 (le mois à cheval est 08-2025, 10 jours écoulés sur 31).
    test('mois terminé à la date : deux parts égales (KB 1 200,00, prime comprise ; KE 185,18 ; KC 200,00 avec la perte de C2 à part nulle) ; commercial parti gardé (KH 150,00) avec son affaire après la fin du contrat listée sans montant ; affaire sans plan listée sans montant', async () => {
      const corps = await etat('2025-08-10');
      coherents(corps);
      const juillet = (montant) => [uMois('2025-07', { groupe: 'NON_ARRETE', montantMois: montant })];
      assert.deepEqual([unitesDe(corps, s.KB), unitesDe(corps, s.KE), unitesDe(corps, s.KC), unitesDe(corps, s.KH)], [juillet(1200), juillet(185.18), juillet(200), juillet(150)]);
      const ouvert = { mois: '2025-07', statut: 'OUVERT' };
      assert.deepEqual(lignesDe(corps, s.KB), [ligne(s.B1, s.KB, { ...ouvert, jour: '2025-07-05', base: 6000, partMois: 360 }), ligne(s.B2, s.KB, { ...ouvert, jour: '2025-07-20', base: 9000, partMois: 540 })]);
      assert.deepEqual(lignesDe(corps, s.KC), [
        ligne(s.C1, s.KC, { ...ouvert, jour: '2025-07-05', base: 6000, partMois: 200 }),
        ligne(s.C2, s.KC, { ...ouvert, jour: '2025-07-12', fait: 'FIN_TRAVAUX', nature: 'MARGE', base: -2000, partMois: 0 }),
      ]);
      assert.deepEqual(lignesDe(corps, s.KH), [
        ligne(s.H1, s.KH, { ...ouvert, jour: '2025-07-03', base: 3000, partMois: 150 }),
        ligne(s.H2, s.KH, { ...ouvert, jour: '2025-07-18', base: 2000, partMois: null, motif: 'APRES_FIN_CONTRAT' }),
      ]);
      assert.equal(commercialDe(corps, s.KH).commercial, s.KH.name, 'commercial parti gardé, sous son nom');
      assert.deepEqual(totauxDe(corps, s.KH), { partMois: totaux({ non: 150 }), partDate: totaux({ non: 150 }) });
      assert.deepEqual(totauxDe(corps, s.KB), { partMois: totaux({ non: 1200 }), partDate: totaux({ non: 1200 }) });
      assert.deepEqual(lignesDe(corps, s.KS), [ligne(s.S1, s.KS, { ...ouvert, jour: '2025-07-04', base: 1000, partMois: null, motif: 'SANS_PLAN' })]);
      assert.deepEqual(corps.primes.filter((p) => p.mois === '2025-07'), [], 'aucune prime d’un mois terminé');
      assert.deepEqual(corps.moisACheval, { mois: '2025-08', premierJour: '2025-08-01', dernierJour: '2025-08-31', joursDuMois: 31, joursEcoules: 10, statut: 'OUVERT', arreteLe: null });
    });

    // Cadrage, § 3 (E6, ex. 3) : « commission du mois arrondie une fois au centime du total exact (relevé figé repris tel quel) » ;
    // « part à la date … arrondie une fois » ; § 6 : noms lus sur le relevé (M6). KD, 5 % : bases 1 234,50 et 2 469,10 ; parts
    // exactes 61,725 et 123,455 → 61,73 et 123,46 (somme 185,19) ; montant du mois 185,18 (5 % de 3 703,60).
    //  - au 09-01-2025 : 01-2025 à cheval, arrêté après la date (03-02) : les deux affaires sont à la date, part du mois et part à la
    //    date 185,18 (somme exacte des parts, arrondie une fois) ;
    //  - au 10-02-2025 : mois terminé, arrêté au plus tard : 185,18, relevé repris tel quel.
    // Le compte de KD est renommé après l'arrêté : l'état garde le nom du relevé. Écarte : la somme des parts arrondies (185,19) ;
    // un arrondi au plus proche pair (61,72) ou par troncature (123,45) ; le nom du jour.
    test('arrondi une fois par commercial et par mois (ex. 3) : 185,18 et non 185,19, parts 61,73 et 123,46, au relevé figé à cheval sur la date et terminé ; nom du commercial lu sur le relevé', async () => {
      const nomFige = s.KD.name;
      await prisma.user.update({ where: { id: s.KD.id }, data: { name: `TEST KD renommé ${suffixe()}` } });
      for (const [jour, groupe, aCheval] of [['2025-01-09', 'ARRETE_APRES', true], ['2025-02-10', 'ARRETE_AU_PLUS_TARD', false]]) {
        const corps = await etat(jour);
        coherents(corps);
        assert.deepEqual(unitesDe(corps, s.KD), [uMois('2025-01', { groupe, arreteLe: '2025-02-03', aCheval, montantMois: 185.18 })], jour);
        const fige = { mois: '2025-01', statut: 'ARRETE', figeeLe: '2025-02-03' };
        assert.deepEqual(lignesDe(corps, s.KD), [
          ligne(s.D1, s.KD, { ...fige, jour: '2025-01-08', base: 1234.5, partMois: 61.73 }), ligne(s.D2, s.KD, { ...fige, jour: '2025-01-09', base: 2469.1, partMois: 123.46 }),
        ], jour);
        assert.deepEqual([...new Set([...corps.unites, ...corps.lignes].filter((x) => x.commercialId === s.KD.id).map((x) => x.commercial)), commercialDe(corps, s.KD).commercial], [nomFige, nomFige], `${jour} : nom du relevé`);
        const t = groupe === 'ARRETE_APRES' ? totaux({ apres: 185.18 }) : totaux({ au: 185.18 });
        assert.deepEqual(totauxDe(corps, s.KD), { partMois: t, partDate: t }, jour);
      }
    });

    // Cadrage, § 3 (R-I3c3-1, R-I3c3-3, E1, E4 ; ex. 4) : complément rattaché à son mois d'origine O, dû au premier mois ouvert ;
    // « exercice antérieur » ; jamais additionné à la part de l'affaire tardive. KA : 12-2024 arrêté le 05-01-2025 (A2 → 400,00) ;
    // T (15-12-2024), non figée : complément 260,00 (recalcul 660,00 − 400,00), part de T 220,00, information hors totaux.
    // R-1125-1 (avis de l'expert-comptable sur #1125, voie (a) ; consigne de Claude Code du 29-12-2026) : un complément dont aucune
    // affaire comptée ne tombe au plus tard à la date est exclu (aucune commission n'était acquise à la date).
    //  - au 11-07-2025 (exercice 2025) : 12-2024, avant l'exercice et arrêté à la date, n'est pas retenu ; le complément l'est
    //    (non arrêté) : KA = 260,00, dont exercice antérieur 260,00 ; écarte 480,00 (complément + part de T), 660,00 (mois repris),
    //    880,00, et un complément absent parce que antérieur à l'exercice ; lignes de T et de R1 (jours des 15-12 et 20-11-2024)
    //    marquées « avant le début de l'exercice » (avantDebutExercice) ;
    //  - au 03-01-2025 : 12-2024 arrêté après la date (05-01) est retenu : 400,00 + 260,00 = 660,00, tout en exercice antérieur ;
    //  - au 12-12-2024 (aucun exercice ne contient la date) : 12-2024 à cheval (A2 au plus tard à la date, 400,00 pour les deux
    //    parts) ; le complément de 12-2024, dont la seule affaire (T, du 15-12) suit la date, est exclu, avec sa ligne : KA =
    //    400,00 (attendu de l'expert-comptable). Écarte : le complément compté entier (660,00) ; une unité de complément listée à
    //    0,00 ; la ligne de T listée sans son unité. KR : R1 (20-11) au plus tard à la date, son complément de 100,00 reste ; sans
    //    exercice, R1 n'est pas « avant le début de l'exercice ».
    // KR : R1 (20-11-2024), mois réputé arrêté 11-2024 : complément 100,00, ligne au statut « réputé arrêté ».
    test('affaire tardive d’un exercice antérieur non figée à la date (ex. 4) : complément 260,00 compté une fois (jamais 480,00), exercice antérieur, part de T 220,00 hors totaux ; mois d’origine retenu tant qu’il n’est pas arrêté à la date ; complément exclu quand son affaire suit la date (au 12-12-2024 : KA 400,00) ; complément d’un mois réputé arrêté (KR, 100,00)', async () => {
      const tardiveT = (extra = {}) => ligne(s.T, s.KA, { jour: '2024-12-15', mois: '2024-12', moisDu: '2025-04', statut: 'ARRETE', tardive: true, base: 4000, partMois: 220, ...extra });
      const r1 = ligne(s.R1, s.KR, { jour: '2024-11-20', mois: '2024-11', moisDu: '2025-04', statut: 'REPUTE_ARRETE', tardive: true, base: 2000, partMois: 100 });
      const marques = (corps) => corps.lignes.filter((l) => [s.T.id, s.R1.id].includes(l.chantierId)).map((l) => [l.chantierId, l.avantDebutExercice, l.exerciceAnterieur]);

      let corps = await etat('2025-07-11');
      coherents(corps);
      assert.deepEqual(unitesDe(corps, s.KA), [uComplement('2024-12', '2025-04', { groupe: 'NON_ARRETE', anterieur: true, montant: 260 })]);
      assert.deepEqual(lignesDe(corps, s.KA), [tardiveT()]);
      assert.deepEqual(totauxDe(corps, s.KA), { partMois: totaux({ non: 260, anterieur: 260 }), partDate: totaux({ non: 260, anterieur: 260 }) });
      assert.deepEqual(unitesDe(corps, s.KR), [uComplement('2024-11', '2025-04', { groupe: 'NON_ARRETE', anterieur: true, montant: 100 })]);
      assert.deepEqual(lignesDe(corps, s.KR), [r1]);
      assert.deepEqual(marques(corps), [[s.R1.id, true, true], [s.T.id, true, true]], 'tardives antérieures au début de l’exercice');

      corps = await etat('2025-01-03');
      coherents(corps);
      assert.deepEqual(unitesDe(corps, s.KA), [
        uMois('2024-12', { groupe: 'ARRETE_APRES', arreteLe: '2025-01-05', anterieur: true, montantMois: 400 }),
        uComplement('2024-12', '2025-04', { groupe: 'NON_ARRETE', anterieur: true, montant: 260 }),
      ]);
      assert.deepEqual(lignesDe(corps, s.KA), [
        ligne(s.A2, s.KA, { jour: '2024-12-10', mois: '2024-12', statut: 'ARRETE', base: 8000, figeeLe: '2025-01-05', partMois: 400 }), tardiveT(),
      ]);
      assert.deepEqual(totauxDe(corps, s.KA), { partMois: totaux({ apres: 400, non: 260, anterieur: 660 }), partDate: totaux({ apres: 400, non: 260, anterieur: 660 }) });

      corps = await etat('2024-12-12');
      coherents(corps);
      assert.deepEqual([corps.exercice, corps.avertissements], [null, [AVERTISSEMENT_SANS_EXERCICE]]);
      assert.deepEqual(unitesDe(corps, s.KA), [uMois('2024-12', { groupe: 'ARRETE_APRES', arreteLe: '2025-01-05', aCheval: true, montantMois: 400 })], 'complément dont l’affaire suit la date : exclu');
      assert.deepEqual(lignesDe(corps, s.KA), [
        ligne(s.A2, s.KA, { jour: '2024-12-10', mois: '2024-12', statut: 'ARRETE', base: 8000, figeeLe: '2025-01-05', partMois: 400 }),
      ]);
      assert.deepEqual(totauxDe(corps, s.KA), { partMois: totaux({ apres: 400 }), partDate: totaux({ apres: 400 }) }, 'KA au 12-12-2024 : 400,00');
      assert.deepEqual(unitesDe(corps, s.KR), [uComplement('2024-11', '2025-04', { groupe: 'NON_ARRETE', montant: 100 })]);
      assert.deepEqual(lignesDe(corps, s.KR), [r1]);
      assert.deepEqual(marques(corps), [[s.R1.id, false, false]], 'sans exercice, aucune ligne n’est avant son début');
    });

    // Cadrage, § 3 (R-I3c3-3, M6, choix par défaut 5) et réponse de l'avis à E4 : « l'état retient une régularisation non annulée
    // dont le mois d'origine commence au plus tard à la date ; à défaut de mois d'origine, si sa date tombe au plus tard à la
    // date » ; due au premier mois ouvert (04-2025, non arrêté) ; une annulée est listée, hors totaux. KG, exercice 2025 :
    //  - au 15-02-2025 : RG1 (origine 02-2025, datée du 28-04) et RG5 (origine 12-2024, exercice antérieur) ; pas RG4 (datée du
    //    20-01, mais d'origine 03-2025) : 57,10 ; écarte la date au lieu du mois d'origine (5,00, ou 62,10) ; RG1, dont le mois
    //    d'origine (01-02 au 28-02) finit après la date, est signalée à cheval sur la date (aChevalSurLaDate, comme une commission
    //    du mois ou un complément à cheval), comptée entière ; RG5 ne l'est pas (12-2024 fini) ; aux 21 et 30-04, aucune ne l'est ;
    //  - au 21-04-2025 : RG1, RG4, RG5 ; pas RG2 ni RG3, datées des 25 et 22-04 : 62,10 ;
    //  - au 30-04-2025 : les cinq, RG3 annulée listée : 50,10 − 20,20 + 5,00 + 7,00 = 41,90, dont exercice antérieur 7,00 ; écarte
    //    l'annulée comptée (71,90), une somme binaire (41,900000000000006).
    test('régularisations : rattachées à leur mois d’origine, à défaut à leur date, dues au mois ouvert ; annulée listée hors totaux ; exercice antérieur (au 15-02-2025 : 57,10 ; au 21-04-2025 : 62,10 ; au 30-04-2025 : 41,90 exactement)', async () => {
      const kg = (r, anterieur = false) => uRegul(s[r], { anterieur });
      const cas = [
        ['2025-02-15', [uRegul(s.RG1, { aCheval: true }), kg('RG5', true)], totaux({ non: 57.1, anterieur: 7 })],
        ['2025-04-21', [kg('RG1'), kg('RG4'), kg('RG5', true)], totaux({ non: 62.1, anterieur: 7 })],
        ['2025-04-30', [kg('RG1'), kg('RG2'), kg('RG3'), kg('RG4'), kg('RG5', true)], totaux({ non: 41.9, anterieur: 7 })],
      ];
      for (const [jour, unites, t] of cas) {
        const corps = await etat(jour);
        coherents(corps);
        assert.deepEqual(unitesDe(corps, s.KG), triees(unites), jour);
        assert.deepEqual(totauxDe(corps, s.KG), { partMois: t, partDate: t }, jour);
        assert.deepEqual(lignesDe(corps, s.KG), [], `${jour} : une régularisation n'a pas de ligne d'affaire`);
      }
      assert.equal(totaux({ non: 41.9 }).total, 41.9);
    });

    // Cadrage, § 6 (B2, B3, M6 ; R-I3c3-3) : « affaire figée : jour et fait générateur figés sur la ligne ; noms lus sur le relevé ;
    // une ligne figée reste même si son chantier est annulé ensuite ; « annulées exclues » ne vise que les affaires non figées ».
    // KF, 02-2025 arrêté (01-04-2025 à Paris) : après l'arrêté, F1 est renommée, F2 annulée, et la date de fin de F3 (fin des
    // travaux, sans première clôture) corrigée au 20-03-2025. Au 10-03-2025 : 500,00 inchangé (arrêté après la date), lignes F1
    // (nom du relevé), F2 (150,00), F3 au jour figé du 14-02-2025 (et non le 20-03, postérieur à la date) ; F3 n'est comptée
    // nulle part ailleurs. F4 (06-07-2025, non figée) : comptée au 11-07-2025 (50,00), puis exclue une fois annulée. Écarte : une
    // ligne figée retirée avec son chantier ; le montant figé recalculé (350,00) ; le jour du jour pour F3 ; le nom du jour ; une
    // affaire annulée non figée gardée.
    test('affaires figées : ligne gardée quand le chantier est annulé ensuite, jour et fait générateur figés, nom du relevé ; affaire non figée annulée exclue (F4 : 50,00 puis rien)', async () => {
      const nomF1 = s.F1.nom;
      await enReplica(
        [`UPDATE "Chantier" SET "nom" = $2 WHERE "id" = $1`, [s.F1.id, `TEST I3c3a F1 renommée ${suffixe()}`]],
        [`UPDATE "Chantier" SET "dateFin" = '2025-03-20T00:00:00.000Z'::timestamp WHERE "id" = $1`, [s.F3.id]],
      );
      await annulerChantier(s.F2);
      assert.equal((await sql.query('SELECT "statut" FROM "Chantier" WHERE "id" = $1', [s.F2.id])).rows[0].statut, 'ANNULE', 'témoin : F2 annulée');
      let corps = await etat('2025-03-10');
      coherents(corps);
      assert.deepEqual(unitesDe(corps, s.KF), [uMois('2025-02', { groupe: 'ARRETE_APRES', arreteLe: '2025-04-01', montantMois: 500 })]);
      const fige = { mois: '2025-02', statut: 'ARRETE', figeeLe: '2025-04-01' };
      assert.deepEqual(lignesDe(corps, s.KF), [
        ligne(s.F1, s.KF, { ...fige, jour: '2025-02-10', base: 5000, partMois: 250, nom: nomF1 }),
        ligne(s.F2, s.KF, { ...fige, jour: '2025-02-12', base: 3000, partMois: 150 }),
        ligne(s.F3, s.KF, { ...fige, jour: '2025-02-14', fait: 'FIN_TRAVAUX', nature: 'MARGE', base: 2000, partMois: 100 }),
      ]);
      corps = await etat('2025-07-11');
      assert.equal(corps.lignes.filter((l) => l.chantierId === s.F3.id).length, 1, 'F3 comptée une seule fois, au relevé');
      assert.deepEqual(unitesDe(corps, s.KF), [
        uMois('2025-02', { groupe: 'ARRETE_AU_PLUS_TARD', arreteLe: '2025-04-01', montantMois: 500 }),
        uMois('2025-07', { groupe: 'NON_ARRETE', aCheval: true, montantMois: 50 }),
      ], 'témoin : F4 comptée avant son annulation');
      assert.deepEqual(lignesDe(corps, s.KF).filter((l) => l.chantierId === s.F4.id), [ligne(s.F4, s.KF, { mois: '2025-07', statut: 'OUVERT', jour: '2025-07-06', base: 1000, partMois: 50 })]);
      await annulerChantier(s.F4);
      corps = await etat('2025-07-11');
      coherents(corps);
      assert.deepEqual(unitesDe(corps, s.KF), [uMois('2025-02', { groupe: 'ARRETE_AU_PLUS_TARD', arreteLe: '2025-04-01', montantMois: 500 })]);
      assert.deepEqual(corps.lignes.filter((l) => l.chantierId === s.F4.id), [], 'F4 annulée, non figée : exclue');
    });

    // Cadrage, § 2.4 (R-I3c3-1 ; choix par défaut 2) : « sans exercice qui la contienne (ou aucun exercice saisi) : l'état ne rend
    // que les montants non arrêtés à la date, avec un avertissement » ; § 3 : mois à cheval sur le premier jour de l'exercice
    // repris entier, ses affaires antérieures marquées (choix par défaut 3) ; « exercice antérieur » d'un mois non arrêté.
    //  - aucun exercice, puis exercice du 01-06-2025 (la date le précède), au 01-04-2025 : 01-2025 (arrêté le 03-02) et 02-2025
    //    (arrêté le jour même) exclus ; 03-2025 (arrêté le 10-04) 1 200,00 ; compléments 260,00 et 100,00 ; RG1, RG4, RG5 62,10 ;
    //    total 1 622,10, aucun exercice antérieur ; écarte un état vide, un refus, ou les mois arrêtés repris (2 307,28) ;
    //  - exercice du 11-02-2025 au 10-02-2026, au 01-04-2025 : 02-2025 à cheval sur le premier jour, repris entier (500,00, et non
    //    les seules affaires des 12 et 14-02, 250,00), F1 (10-02) marquée « antérieure à l'exercice » ; 01-2025 exclu ; total
    //    2 122,10, dont exercice antérieur 367,00 (compléments et RG5 ; RG1, d'origine 02-2025, n'en est pas) ; RG1, dont le mois
    //    d'origine (01-02 au 28-02) est à cheval sur le premier jour de l'exercice, est signalée comme le mois 02-2025
    //    (aChevalSurDebut) ; RG4 (03-2025, après le 11-02), RG5 et le complément de 12-2024 (finis avant) ne le sont pas ;
    //  - exercice du 11-12-2024 au 10-12-2025, au 01-04-2025 : 12-2024 (arrêté, 400,00) et le complément de 12-2024 (260,00), à
    //    cheval sur le premier jour de l'exercice, repris entiers et signalés (aChevalSurDebut), sans exercice antérieur : KA =
    //    660,00 ; A2 (10-12) est avant le début de l'exercice, la tardive T (15-12) ne l'est pas. Écarte : 12-2024 exclu comme
    //    antérieur (260,00) ; le complément marqué « exercice antérieur » ; une tardive marquée d'après son seul mois d'origine ;
    //  - exercice du 01-08-2025 au 31-07-2026, au 10-08-2025 : 07-2025, non arrêté et antérieur, retenu en exercice antérieur
    //    (KB 1 200,00) ; les mois arrêtés antérieurs exclus.
    test('exercice : aucun exercice, ou date hors exercice (au 01-04-2025) : seuls les montants non arrêtés à la date, avertissement ; mois à cheval sur le premier jour de l’exercice repris entier (500,00), affaire antérieure marquée ; mois non arrêté d’un exercice antérieur retenu', async () => {
      const nonArretes = (corps, quoi) => {
        coherents(corps);
        assert.deepEqual([corps.exercice, corps.avertissements], [null, [AVERTISSEMENT_SANS_EXERCICE]], quoi);
        assert.deepEqual([unitesDe(corps, s.KD), unitesDe(corps, s.KF)], [[], []], `${quoi} : mois arrêtés à la date exclus`);
        assert.deepEqual(unitesDe(corps, s.KM), [uMois('2025-03', { groupe: 'ARRETE_APRES', arreteLe: '2025-04-10', montantMois: 1200 })], quoi);
        assert.deepEqual(unitesDe(corps, s.KA), [uComplement('2024-12', '2025-04', { groupe: 'NON_ARRETE', montant: 260 })], quoi);
        assert.deepEqual(unitesDe(corps, s.KR), [uComplement('2024-11', '2025-04', { groupe: 'NON_ARRETE', montant: 100 })], quoi);
        assert.deepEqual(unitesDe(corps, s.KG), triees([uRegul(s.RG1, {}), uRegul(s.RG4, {}), uRegul(s.RG5, {})]), quoi);
        const t = totaux({ apres: 1200, non: 422.1 });
        assert.deepEqual(corps.totaux, { partMois: t, partDate: t }, quoi);
        assert.equal(t.total, 1622.1);
      };
      try {
        await exercices([]);
        nonArretes(await etat('2025-04-01'), 'aucun exercice');
        await exercices([['2025-06-01', '2026-05-31']]);
        nonArretes(await etat('2025-04-01'), 'date hors exercice');

        await exercices([['2025-02-11', '2026-02-10']]);
        let corps = await etat('2025-04-01');
        coherents(corps);
        assert.deepEqual([corps.exercice, corps.avertissements], [{ debut: '2025-02-11', cloture: '2026-02-10' }, []]);
        assert.deepEqual(unitesDe(corps, s.KF), [uMois('2025-02', { groupe: 'ARRETE_AU_PLUS_TARD', arreteLe: '2025-04-01', montantMois: 500 })]);
        assert.equal(corps.unites.find((u) => u.commercialId === s.KF.id).aChevalSurDebut, true, 'mois à cheval sur le premier jour de l’exercice');
        assert.deepEqual(corps.lignes.filter((l) => l.commercialId === s.KF.id).map((l) => [l.chantierId, l.avantDebutExercice, l.exerciceAnterieur]),
          [[s.F1.id, true, false], [s.F2.id, false, false], [s.F3.id, false, false]]);
        assert.deepEqual(unitesDe(corps, s.KD), [], '01-2025, avant l’exercice et arrêté à la date : exclu');
        assert.deepEqual(unitesDe(corps, s.KG), triees([uRegul(s.RG1, {}), uRegul(s.RG4, {}), uRegul(s.RG5, { anterieur: true })]));
        assert.deepEqual(unitesDe(corps, s.KA), [uComplement('2024-12', '2025-04', { groupe: 'NON_ARRETE', anterieur: true, montant: 260 })]);
        const surDebut = Object.fromEntries(corps.unites.filter((u) => [s.KG.id, s.KA.id].includes(u.commercialId)).map((u) => [u.regularisationId ?? `complément ${u.mois}`, u.aChevalSurDebut]));
        assert.deepEqual(surDebut, { [s.RG1.id]: true, [s.RG4.id]: false, [s.RG5.id]: false, 'complément 2024-12': false }, 'rattachement à cheval sur le premier jour de l’exercice : RG1 seule');
        const t = totaux({ au: 500, apres: 1200, non: 422.1, anterieur: 367 });
        assert.deepEqual(corps.totaux, { partMois: t, partDate: t });

        await exercices([['2024-12-11', '2025-12-10']]);
        corps = await etat('2025-04-01');
        coherents(corps);
        assert.deepEqual(corps.unites.filter((u) => u.commercialId === s.KA.id).map((u) => [u.type, u.mois, u.groupe, u.exerciceAnterieur, u.aChevalSurDebut, u.montantMois]),
          [['COMPLEMENT', '2024-12', 'NON_ARRETE', false, true, 260], ['MOIS', '2024-12', 'ARRETE_AU_PLUS_TARD', false, true, 400]], 'KA, exercice ouvert le 11-12-2024 : 12-2024 et son complément à cheval sur le premier jour');
        assert.deepEqual(totauxDe(corps, s.KA), { partMois: totaux({ au: 400, non: 260 }), partDate: totaux({ au: 400, non: 260 }) });
        assert.deepEqual(corps.lignes.filter((l) => l.commercialId === s.KA.id).map((l) => [l.chantierId, l.avantDebutExercice]), [[s.A2.id, true], [s.T.id, false]], 'A2 (10-12) avant le 11-12, T (15-12) après');

        await exercices([['2025-08-01', '2026-07-31']]);
        corps = await etat('2025-08-10');
        coherents(corps);
        assert.deepEqual(unitesDe(corps, s.KB), [uMois('2025-07', { groupe: 'NON_ARRETE', anterieur: true, montantMois: 1200 })]);
        assert.deepEqual(totauxDe(corps, s.KB), { partMois: totaux({ non: 1200, anterieur: 1200 }), partDate: totaux({ non: 1200, anterieur: 1200 }) });
        assert.deepEqual([unitesDe(corps, s.KD), unitesDe(corps, s.KF), unitesDe(corps, s.KM)], [[], [], []], 'mois arrêtés antérieurs à l’exercice, arrêtés à la date : exclus');
      } finally {
        await exercices([E2025]);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Phase C : arrêté de 04-2025 (compléments et régularisations figés)
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, § 3 et 4 : complément et régularisation figés sur le relevé de 04-2025, arrêté le 06-05-2025 ; leur groupe suit
    // l'arrêté du mois dû ; montant figé repris tel quel. Exercice 2025 :
    //  - au 30-04-2025 : arrêté après la date : KA complément de 12-2024 260,00 « arrêté après » (exercice antérieur, ex. 4 figé
    //    après la date), ligne de T à base figée le 06-05-2025, part 220,00 hors totaux ; KR 100,00 ; KG, cinq régularisations
    //    « arrêtées après », 41,90 ; aucune commission du mois de 04-2025 en double (relevés sans affaire du mois) ;
    //  - au 06-05-2025 : arrêtées le jour même : les unités d'avant l'exercice (compléments de KA et KR, RG5) ne sont plus retenues ;
    //    KG : RG1, RG2, RG3 (annulée, listée), RG4 : 34,90 exactement (et non 34,900000000000006, ni 41,90 avec RG5) ;
    //  - au 12-12-2024 (aucun exercice) : R-1125-1 (avis de l'expert-comptable sur #1125, voie (a)) vaut aussi pour un complément
    //    figé : celui de KA, dont la seule affaire (T, du 15-12) suit la date, est exclu avec sa ligne, et KA = 400,00 (12-2024 à
    //    cheval) comme avant l'arrêté de 04-2025 ; celui de KR (R1, du 20-11) reste, « arrêté après la date », 100,00. Écarte : le
    //    complément figé compté parce qu'il est arrêté (660,00), ou listé à 0,00.
    // La ligne figée de T (15-12-2024) reste marquée « avant le début de l'exercice » au 30-04-2025, comme avant l'arrêté ; avec un
    // exercice ouvert le 11-12-2024, le complément figé de 12-2024 est signalé à cheval sur son premier jour (aChevalSurDebut),
    // sans exercice antérieur, et la ligne de T n'est plus avant son début.
    test('arrêté de 04-2025 : complément (ex. 4) et régularisations figés « arrêtés après la date » au 30-04-2025 (KA 260,00, KG 41,90), puis, arrêtés au plus tard au 06-05-2025, les unités d’un exercice antérieur sortent (KG 34,90) ; complément figé exclu quand son affaire suit la date (KA 400,00 au 12-12-2024)', async () => {
      await ok(arreter('2025-04'), 201);
      await dater('2025-04', '2025-05-06T08:00:00.000Z');
      assert.deepEqual((await sql.query(`SELECT r."commercialId", c."moisOrigine", c."montant"::text AS montant FROM "ComplementCommission" c JOIN "ReleveCommission" r ON r."id" = c."releveId" ORDER BY c."moisOrigine"`)).rows,
        [{ commercialId: s.KR.id, moisOrigine: '2024-11', montant: '100.00' }, { commercialId: s.KA.id, moisOrigine: '2024-12', montant: '260.00' }], 'témoin : compléments figés');
      const apres = { moisDu: '2025-04', groupe: 'ARRETE_APRES', arreteLe: '2025-05-06' };
      let corps = await etat('2025-04-30');
      coherents(corps);
      assert.deepEqual(unitesDe(corps, s.KA), [uComplement('2024-12', '2025-04', { ...apres, anterieur: true, montant: 260 })]);
      assert.deepEqual(lignesDe(corps, s.KA), [ligne(s.T, s.KA, { jour: '2024-12-15', mois: '2024-12', moisDu: '2025-04', statut: 'ARRETE', tardive: true, base: 4000, figeeLe: '2025-05-06', partMois: 220 })]);
      assert.deepEqual(corps.lignes.filter((l) => l.chantierId === s.T.id).map((l) => [l.avantDebutExercice, l.exerciceAnterieur]), [[true, true]], 'ligne figée de T : avant le début de l’exercice');
      assert.deepEqual(totauxDe(corps, s.KA), { partMois: totaux({ apres: 260, anterieur: 260 }), partDate: totaux({ apres: 260, anterieur: 260 }) });
      assert.deepEqual(unitesDe(corps, s.KR), [uComplement('2024-11', '2025-04', { ...apres, anterieur: true, montant: 100 })]);
      assert.deepEqual(lignesDe(corps, s.KR).map((l) => [l.chantierId, l.statutMois, l.partMois, l.baseFigeeLe]), [[s.R1.id, 'REPUTE_ARRETE', 100, '2025-05-06']]);
      assert.deepEqual(unitesDe(corps, s.KG), triees(['RG1', 'RG2', 'RG3', 'RG4', 'RG5'].map((r) => uRegul(s[r], { ...apres, anterieur: r === 'RG5' }))));
      assert.deepEqual(totauxDe(corps, s.KG), { partMois: totaux({ apres: 41.9, anterieur: 7 }), partDate: totaux({ apres: 41.9, anterieur: 7 }) });
      assert.deepEqual(corps.unites.filter((u) => u.type === 'MOIS' && u.mois === '2025-04'), [], 'aucune commission du mois de 04-2025');
      await exercices([['2024-12-11', '2025-12-10']]);
      try {
        corps = await etat('2025-04-30');
        coherents(corps);
        assert.deepEqual(corps.unites.filter((u) => u.commercialId === s.KA.id).map((u) => [u.type, u.mois, u.groupe, u.exerciceAnterieur, u.aChevalSurDebut, u.montantMois]),
          [['COMPLEMENT', '2024-12', 'ARRETE_APRES', false, true, 260], ['MOIS', '2024-12', 'ARRETE_AU_PLUS_TARD', false, true, 400]], 'KA, exercice ouvert le 11-12-2024 : complément figé à cheval sur le premier jour');
        assert.deepEqual(corps.lignes.filter((l) => l.commercialId === s.KA.id).map((l) => [l.chantierId, l.avantDebutExercice]), [[s.A2.id, true], [s.T.id, false]], 'ligne figée de T (15-12) après le 11-12');
      } finally {
        await exercices([E2025]);
      }

      corps = await etat('2025-05-06');
      coherents(corps);
      assert.deepEqual([unitesDe(corps, s.KA), unitesDe(corps, s.KR)], [[], []], 'compléments d’un exercice antérieur arrêtés à la date : exclus');
      const auPlusTard = { moisDu: '2025-04', groupe: 'ARRETE_AU_PLUS_TARD', arreteLe: '2025-05-06' };
      assert.deepEqual(unitesDe(corps, s.KG), triees(['RG1', 'RG2', 'RG3', 'RG4'].map((r) => uRegul(s[r], auPlusTard))));
      assert.deepEqual(totauxDe(corps, s.KG), { partMois: totaux({ au: 34.9 }), partDate: totaux({ au: 34.9 }) });
      assert.equal(commercialDe(corps, s.KG).partMois.total, 34.9);

      corps = await etat('2024-12-12');
      coherents(corps);
      assert.deepEqual(unitesDe(corps, s.KA), [uMois('2024-12', { groupe: 'ARRETE_APRES', arreteLe: '2025-01-05', aCheval: true, montantMois: 400 })], 'complément figé dont l’affaire suit la date : exclu');
      assert.deepEqual(lignesDe(corps, s.KA), [ligne(s.A2, s.KA, { jour: '2024-12-10', mois: '2024-12', statut: 'ARRETE', base: 8000, figeeLe: '2025-01-05', partMois: 400 })]);
      assert.deepEqual(totauxDe(corps, s.KA), { partMois: totaux({ apres: 400 }), partDate: totaux({ apres: 400 }) }, 'KA au 12-12-2024, complément figé : 400,00');
      assert.deepEqual(unitesDe(corps, s.KR), [uComplement('2024-11', '2025-04', { ...apres, montant: 100 })], 'complément figé dont l’affaire précède la date : gardé');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Phase D : sans fait générateur
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, § 7 (M7) : « sans fait générateur réglé : AVERTISSEMENT_SANS_FAIT_GENERATEUR, seuls les montants figés sont
    // rendus ». Au 11-07-2025, exercice 2025 : témoin avec le fait générateur « commande » (mois de 07-2025 non arrêté, KB 360,00) ;
    // fait générateur vidé : KD 185,18, KF 500,00, KM 1 200,00, KG (RG1, RG2, RG3 annulée, RG4) 34,90, tous arrêtés au plus tard ;
    // aucune unité non arrêtée, aucune ligne de mois ouvert, aucune prime ; total 1 920,08. Écarte : des montants indicatifs
    // rendus sans fait générateur ; un état vide ; un refus.
    test('sans fait générateur réglé : avertissement, seuls les montants figés (1 920,08 au 11-07-2025), aucune unité non arrêtée ni ligne de mois ouvert ; fait générateur rétabli ensuite', async () => {
      const temoin = await etat('2025-07-11');
      assert.deepEqual(unitesDe(temoin, s.KB), [uMois('2025-07', { groupe: 'NON_ARRETE', aCheval: true, montantMois: 360, montantDate: 300 })], 'témoin : montants indicatifs');
      await regler(null, null);
      try {
        const corps = await etat('2025-07-11');
        coherents(corps);
        assert.deepEqual([corps.reglages, corps.avertissements], [{ faitGenerateur: null, jourCoupure: null }, [AVERTISSEMENT_SANS_FAIT_GENERATEUR]]);
        assert.deepEqual(corps.unites.filter((u) => u.groupe !== 'ARRETE_AU_PLUS_TARD'), [], 'aucune unité non arrêtée');
        assert.deepEqual(corps.lignes.filter((l) => l.statutMois === 'OUVERT'), [], 'aucune ligne de mois ouvert');
        assert.deepEqual(corps.commerciaux.map((c) => c.commercialId), [s.KD, s.KF, s.KG, s.KM].map((c) => c.id));
        const auPlusTard = { groupe: 'ARRETE_AU_PLUS_TARD' };
        assert.deepEqual(unitesDe(corps, s.KD), [uMois('2025-01', { ...auPlusTard, arreteLe: '2025-02-03', montantMois: 185.18 })]);
        assert.deepEqual(unitesDe(corps, s.KF), [uMois('2025-02', { ...auPlusTard, arreteLe: '2025-04-01', montantMois: 500 })]);
        assert.deepEqual(unitesDe(corps, s.KM), [uMois('2025-03', { ...auPlusTard, arreteLe: '2025-04-10', montantMois: 1200 })]);
        assert.deepEqual(unitesDe(corps, s.KG), triees(['RG1', 'RG2', 'RG3', 'RG4'].map((r) => uRegul(s[r], { ...auPlusTard, arreteLe: '2025-05-06' }))));
        const t = totaux({ au: 1920.08 });
        assert.deepEqual(corps.totaux, { partMois: t, partDate: t });
        assert.deepEqual([corps.primes, corps.moisACheval], [[], null]);
      } finally {
        await regler('COMMANDE', null);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Tests ajoutés par l'audit des montants (premier passage, tête 25798b35) : chacun sépare une règle d'une autre lecture
    // plausible, nommée en commentaire. Ils suivent la phase D et ne changent aucun test précédent.
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, § 5 : « L'unité « commission du mois M » a alors deux montants, arrondis une fois chacun : somme des parts du mois
    // des affaires retenues ; commission recalculée à la date. Les primes n'y entrent pas. » ; § 3 : commission du mois
    // « (commission et primes) » une fois le mois terminé ; § 5 : primes listées « avec … le CA et la marge atteints à la date et
    // sur le mois ». Exercice 2025.
    //  - KB, 07-2025 non arrêté (B1 6 000 le 05-07, B2 9 000 le 20-07 ; objectif de CA 10 000, prime 300) : au 25-07-2025, les deux
    //    affaires sont à la date et l'objectif est atteint à la date, mais le mois reste à cheval : 900,00 pour les deux montants,
    //    prime listée à part (CA 15 000 à la date) ; au 31-07-2025, mois terminé le jour même : 1 200,00, prime comprise. Écarte :
    //    la prime atteinte à la date ajoutée à la part à la date (1 200,00 au 25-07) ; un mois encore à cheval le jour de sa fin
    //    (900,00 au 31-07) ;
    //  - KM, 03-2025 arrêté le 10-04 (M1 6 000 le 05-03, M2 9 000 le 20-03) : au 25-03-2025, 900,00 pour les deux montants, sur les
    //    bases figées ; écarte la prime figée ajoutée à la part à la date (1 200,00) ;
    //  - KC, 07-2025 (C1 6 000 le 05-07 ; C2 en perte, base −2 000, CA 1 000, le 12-07) : au 15-07-2025, 200,00 pour les deux
    //    montants ; données des primes : marge à la date et du mois 4 000 (S + R, perte comprise, comme la marge de l'objectif dans
    //    calcul.ts), CA 7 000 ; écarte une marge sur les seules bases positives (6 000) ;
    //  - KQ (10 %, prime de suivi 45,50, aucune affaire), suivi marqué pour 05-2025 et 06-2025 : au 11-07-2025, deux commissions du
    //    mois de 45,50 (05-2025, premier mois ouvert ; 06-2025, mois sans aucune affaire, retenu par sa prime de suivi) ; au
    //    15-06-2025, 05-2025 45,50 ; 06-2025, à cheval, n'a aucun montant (prime exclue) et sa prime de suivi est listée à part.
    //    Écarte : un mois de prime de suivi sans affaire oublié (45,50 au lieu de 91,00) ; un mois sans affaire à la date ignoré
    //    (prime perdue) ; la prime de suivi ajoutée à la part à la date (unité de 06-2025 à 0,00 et 45,50).
    test('audit : primes hors des deux montants d’un mois à cheval même atteintes à la date (KB 900,00 au 25-07, KM 900,00 au 25-03) ; mois terminé le jour même (KB 1 200,00 au 31-07) ; marge des primes perte comprise (KC) ; mois de prime de suivi sans affaire (KQ 45,50)', async () => {
      const k25 = await etat('2025-07-25');
      coherents(k25);
      assert.deepEqual(unitesDe(k25, s.KB), [uMois('2025-07', { groupe: 'NON_ARRETE', aCheval: true, montantMois: 900, montantDate: 900 })], 'KB au 25-07-2025');
      assert.deepEqual(k25.primes.filter((p) => p.commercialId === s.KB.id).map((p) => [p.mois, p.caALaDate, p.caDuMois, p.primeObjectifCa]), [['2025-07', 15000, 15000, 300]], 'KB au 25-07-2025 : prime à part');
      const k31 = await etat('2025-07-31');
      coherents(k31);
      assert.deepEqual(unitesDe(k31, s.KB), [uMois('2025-07', { groupe: 'NON_ARRETE', montantMois: 1200 })], 'KB au 31-07-2025');
      const m25 = await etat('2025-03-25');
      coherents(m25);
      assert.deepEqual(unitesDe(m25, s.KM), [uMois('2025-03', { groupe: 'ARRETE_APRES', arreteLe: '2025-04-10', aCheval: true, montantMois: 900, montantDate: 900 })], 'KM au 25-03-2025');
      const c15 = await etat('2025-07-15');
      coherents(c15);
      assert.deepEqual(unitesDe(c15, s.KC), [uMois('2025-07', { groupe: 'NON_ARRETE', aCheval: true, montantMois: 200, montantDate: 200 })], 'KC au 15-07-2025');
      assert.deepEqual(c15.primes.filter((p) => p.commercialId === s.KC.id).map((p) => [p.caALaDate, p.caDuMois, p.margeALaDate, p.margeDuMois]), [[7000, 7000, 4000, 4000]], 'KC au 15-07-2025 : données des primes');

      s.KQ = await nouveauCommercial('KQ'); await planDe(s.KQ, { baremeStandard: PLAT(10), primeSuiviAdministratif: 45.5 });
      for (const periode of ['2025-05', '2025-06']) await ok(appeler('put', `/commerciaux/${s.KQ.id}/prime-mensuelle`, { periode, suiviAdministratif: true }));
      const q11 = await etat('2025-07-11');
      coherents(q11);
      assert.deepEqual(unitesDe(q11, s.KQ), [uMois('2025-05', { groupe: 'NON_ARRETE', montantMois: 45.5 }), uMois('2025-06', { groupe: 'NON_ARRETE', montantMois: 45.5 })], 'KQ au 11-07-2025');
      assert.deepEqual(totauxDe(q11, s.KQ), { partMois: totaux({ non: 91 }), partDate: totaux({ non: 91 }) }, 'KQ au 11-07-2025 : totaux');
      const q15 = await etat('2025-06-15');
      coherents(q15);
      assert.deepEqual(unitesDe(q15, s.KQ), [uMois('2025-05', { groupe: 'NON_ARRETE', montantMois: 45.5 })], 'KQ au 15-06-2025');
      assert.deepEqual(q15.primes.filter((p) => p.commercialId === s.KQ.id).map((p) => [p.mois, p.figees, p.suiviMarque, p.primeSuivi, p.caALaDate, p.caDuMois]), [['2025-06', false, true, 45.5, 0, 0]], 'KQ au 15-06-2025 : prime de suivi à part');
    });

    // Cadrage, § 3 (commission du mois « arrondi une fois au centime du total exact du mois ») et § 5 (part du mois : « somme des
    // parts du mois des affaires retenues », arrondie une fois) ; § 7 : « Décimal exact côté serveur (précision du calcul des
    // relevés) ». Barème 5 % jusqu'à 10 000 puis 7 % ; affaires de 1 508,00, 7 876,00 et 3 812,50 (exemple R1 de
    // commissions-calcul.test.mjs) : total exact 500 + 7 % × 3 196,50 = 723,755 → 723,76 ; la somme des parts, chacune à 20
    // chiffres significatifs (82,705455234342439283 + 431,95501686053120145 + 209,09452790512635926 = 723,75499999999999999),
    // donnerait 723,75. KP : 05-2025 (02, 05 et 06-05) et 09-2025 (02, 03 et 04-09), exercice 2025.
    //  - mois non arrêtés : au 10-09-2025, 09-2025 à cheval, toutes ses affaires à la date : 723,76 pour les deux montants ; 05-2025
    //    terminé : 723,76 ; au 06-10-2025, 09-2025 terminé : 723,76 ;
    //  - arrêté de 05-2025 (daté du 03-06-2025) : au 10-05-2025, à cheval, arrêté après la date : 723,76 pour les deux montants, sur
    //    les parts figées ; au 10-06-2025, arrêté au plus tard : 723,76 (relevé repris tel quel).
    // Écarte, à chaque fois, la somme des parts à 20 chiffres (723,75), figées ou indicatives, du mois ou à la date.
    // Bornes (§ 3 : rattachement qui « commence au plus tard à la date », qui « finit au plus tôt le premier jour de l'exercice »,
    // « exercice antérieur » s'il « finit avant le premier jour ») : RG6 de KG, 10,00, datée du 01-01-2025 (premier jour de
    // l'exercice), sans mois d'origine, due en 05-2025 : au 01-01-2025, retenue, non antérieure ; au 11-07-2025, une fois 05-2025
    // arrêté au plus tard, toujours retenue (elle chevauche l'exercice). Écarte : un rattachement qui doit commencer avant la date ;
    // une fin le premier jour comptée « exercice antérieur » ; une fin strictement après le premier jour exigée.
    // KQ (prime de suivi seule, test précédent) : relevé de 05-2025 sans affaire ; au 10-05-2025, à cheval, aucun montant, prime
    // figée listée à part ; au 10-06-2025, 45,50. Écarte : un relevé sans affaire à la date ignoré (prime perdue) ; la prime figée
    // ajoutée à la part à la date.
    test('audit : total exact et non somme des parts à 20 chiffres (723,755 → 723,76) au mois ouvert et au relevé figé, à cheval et terminé ; bornes du rattachement au premier jour de l’exercice (RG6) ; relevé d’une prime de suivi seule (KQ 45,50)', async () => {
      s.KP = await nouveauCommercial('KP'); await planDe(s.KP, { baremeStandard: [{ plafond: 10000, taux: 5 }, { plafond: null, taux: 7 }] });
      for (const [nom, jour, totalHt] of [['P1', '2025-05-02', 1508], ['P2', '2025-05-05', 7876], ['P3', '2025-05-06', 3812.5], ['Q1', '2025-09-02', 1508], ['Q2', '2025-09-03', 7876], ['Q3', '2025-09-04', 3812.5]]) {
        s[nom] = await signee(s.KP, nom, jour, totalHt);
      }
      const rg6 = (await regulariser({ commercialId: s.KG.id, montant: '10.00', motif: 'TEST RG6 état des commissions', jour: '01-01-2025' })).regularisation;
      assert.equal(rg6.mois, '2025-05', 'RG6 : au premier mois ouvert');
      s.RG6 = { id: rg6.id, montant: 10, jour: '2025-01-01', moisOrigine: null, motif: 'TEST RG6 état des commissions', annulee: false };

      let corps = await etat('2025-09-10');
      coherents(corps);
      assert.deepEqual(unitesDe(corps, s.KP), [uMois('2025-05', { groupe: 'NON_ARRETE', montantMois: 723.76 }), uMois('2025-09', { groupe: 'NON_ARRETE', aCheval: true, montantMois: 723.76, montantDate: 723.76 })], 'KP au 10-09-2025');
      corps = await etat('2025-10-06');
      coherents(corps);
      assert.deepEqual(unitesDe(corps, s.KP), [uMois('2025-05', { groupe: 'NON_ARRETE', montantMois: 723.76 }), uMois('2025-09', { groupe: 'NON_ARRETE', montantMois: 723.76 })], 'KP au 06-10-2025');
      corps = await etat('2025-01-01');
      coherents(corps);
      assert.deepEqual(unitesDe(corps, s.KG).filter((u) => u.regularisationId === s.RG6.id), [uRegul(s.RG6, { moisDu: '2025-05' })], 'RG6 au 01-01-2025');

      await ok(arreter('2025-05'), 201);
      await dater('2025-05', '2025-06-03T10:00:00.000Z');
      corps = await etat('2025-05-10');
      coherents(corps);
      assert.deepEqual(unitesDe(corps, s.KP), [uMois('2025-05', { groupe: 'ARRETE_APRES', arreteLe: '2025-06-03', aCheval: true, montantMois: 723.76, montantDate: 723.76 })], 'KP au 10-05-2025');
      assert.deepEqual(unitesDe(corps, s.KQ), [], 'KQ au 10-05-2025 : aucun montant');
      assert.deepEqual(corps.primes.filter((p) => p.commercialId === s.KQ.id).map((p) => [p.mois, p.figees, p.suiviMarque, p.primeSuivi]), [['2025-05', true, true, 45.5]], 'KQ au 10-05-2025 : prime figée à part');
      corps = await etat('2025-06-10');
      coherents(corps);
      assert.deepEqual(unitesDe(corps, s.KP), [uMois('2025-05', { groupe: 'ARRETE_AU_PLUS_TARD', arreteLe: '2025-06-03', montantMois: 723.76 })], 'KP au 10-06-2025');
      assert.deepEqual(unitesDe(corps, s.KQ), [uMois('2025-05', { groupe: 'ARRETE_AU_PLUS_TARD', arreteLe: '2025-06-03', montantMois: 45.5 })], 'KQ au 10-06-2025');
      corps = await etat('2025-07-11');
      coherents(corps);
      assert.deepEqual(unitesDe(corps, s.KG).filter((u) => u.regularisationId === s.RG6.id), [uRegul(s.RG6, { moisDu: '2025-05', groupe: 'ARRETE_AU_PLUS_TARD', arreteLe: '2025-06-03' })], 'RG6 au 11-07-2025');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Corrections de #1125 (consigne de Claude Code du 29-12-2026) : R1 du contrôle de cohérence et R-1125-1 de l'avis de
    // l'expert-comptable. Ces tests suivent ceux de l'audit et arrêtent 06-2025, 07-2025 puis 08-2025.
    // ------------------------------------------------------------------------------------------------------------------

    // Lignes figées d'un commercial, par mois arrêté (témoin des arrêtés).
    const figeesDe = async (compte) => (await sql.query(
      `SELECT a."mois", l."chantierId", l."faitGenerateur", l."jourFaitGenerateur"::text AS jour, l."source" FROM "LigneArreteCommission" l
       JOIN "ReleveCommission" r ON r."id" = l."releveId" JOIN "ArreteCommission" a ON a."id" = r."arreteId" WHERE r."commercialId" = $1 ORDER BY a."mois", l."jourFaitGenerateur"`,
      [compte.id],
    )).rows.map((l) => [l.mois, l.chantierId, l.faitGenerateur, l.jour, l.source]);

    // R1 du contrôle de cohérence de #1125 (sonde du contrôleur, versée dans ce fichier) : une affaire comptée dans un mois qui
    // commence après son jour (fait générateur changé après un arrêté : règle 2 d'arretes.ts, premier mois ouvert sans complément)
    // fait retenir son mois dès qu'elle tombe au plus tard à la date, comme un mois à cheval (cadrage, § 3 : unité non arrêtée à
    // la date retenue ; § 5 : part à la date des affaires au plus tard à la date ; § 6 : lignes des affaires au plus tard à la
    // date). KX (5 %) : 06-2025 arrêté en fin des travaux, daté du 03-07-2025, avec X0 (sans devis, première clôture le
    // 10-06-2025, base marge 2 000,00 → 100,00) ; X, devis de 1 000,00 signé le 15-06-2025, première clôture le 20-07-2025, hors
    // de 06-2025 en fin des travaux. Réglage remis ensuite à la commande : X tombe le 15-06, dans un mois arrêté sous un autre
    // fait générateur, et compte en 07-2025, premier mois ouvert (5 % de 1 000 = 50,00).
    //  - au 30-06-2025 : 06-2025 (100,00, arrêté après la date, fini à la date) et 07-2025 (X, 50,00 pour les deux montants, à
    //    cheval) : KX = 150,00 ; aucune prime de 07-2025 (mois qui commence après la date), d'aucun commercial ;
    //  - au 20-06-2025, et au 15-06-2025, jour même de X : 06-2025 à cheval (X0, 100,00) et 07-2025 (X, 50,00) : 150,00 ; prime
    //    figée de 06-2025 seule listée ;
    //  - au 14-06-2025 : X suit la date : 06-2025 seul (100,00), aucune unité ni ligne de 07-2025 ;
    //  - mêmes lectures une fois 07-2025 arrêté (daté du 04-08-2025) : X figée en 07-2025 au jour du 15-06, « arrêté après ».
    // Écarte : X perdue avant le mois où elle compte (KX 100,00 au 30-06, au 20-06 ou le jour même) ; X listée sans son unité ;
    // 07-2025 retenu avant le jour de X (150,00 au 14-06) ; une prime listée pour un mois qui commence après la date.
    test('affaire comptée dans un mois qui commence après son jour (fait générateur changé après l’arrêté, R1 du contrôle de cohérence de #1125) : son mois retenu dès qu’elle tombe au plus tard à la date, ouvert puis arrêté (KX 150,00 au 30-06-2025, 100,00 au 14-06-2025)', async () => {
      s.KX = await nouveauCommercial('KX'); await planDe(s.KX, { baremeStandard: PLAT(5) });
      await regler('FIN_TRAVAUX', null);
      try {
        s.X0 = await poserAffaire({ commercial: s.KX, nom: 'X0', vendu: 2000, premiereCloture: '2025-06-10' });
        s.X = await poserAffaire({ commercial: s.KX, nom: 'X', signeLe: '2025-06-15T09:00:00.000Z', totalHt: 1000, vendu: 1000, premiereCloture: '2025-07-20' });
        await ok(arreter('2025-06'), 201);
        await dater('2025-06', '2025-07-03T10:00:00.000Z');
      } finally {
        await regler('COMMANDE', null);
      }
      assert.deepEqual(await figeesDe(s.KX), [['2025-06', s.X0.id, 'FIN_TRAVAUX', '2025-06-10', 'MOIS']], 'témoin : X0 seule figée en 06-2025');
      const juillet = await calcul('2025-07');
      const lx = de(juillet, s.KX).lignes.find((l) => l.chantierId === s.X.id);
      assert.deepEqual([juillet.premierJour.slice(0, 10), lx.jourFaitGenerateur.slice(0, 10), lx.montantIndicatif], ['2025-07-01', '2025-06-15', 50], 'témoin : X compte en 07-2025 au jour du 15-06-2025');

      const x0 = ligne(s.X0, s.KX, { jour: '2025-06-10', fait: 'FIN_TRAVAUX', nature: 'MARGE', mois: '2025-06', statut: 'ARRETE', base: 2000, figeeLe: '2025-07-03', partMois: 100 });
      const juin = (aCheval) => uMois('2025-06', { groupe: 'ARRETE_APRES', arreteLe: '2025-07-03', aCheval, montantMois: 100 });
      const lire = async (j07, lx07, total) => {
        let corps = await etat('2025-06-30');
        coherents(corps);
        assert.deepEqual(unitesDe(corps, s.KX), [juin(false), j07], 'KX au 30-06-2025');
        assert.deepEqual(lignesDe(corps, s.KX), [x0, lx07], 'KX au 30-06-2025 : lignes');
        assert.deepEqual(totauxDe(corps, s.KX), { partMois: total, partDate: total }, 'KX au 30-06-2025 : 150,00');
        assert.deepEqual(corps.unites.filter((u) => u.mois === '2025-07').map((u) => u.commercialId), [s.KX.id], '30-06-2025 : 07-2025 retenu pour KX seul');
        assert.deepEqual([corps.primes.filter((p) => p.mois === '2025-07'), corps.primes.filter((p) => p.commercialId === s.KX.id)], [[], []], '30-06-2025 : aucune prime de 07-2025');
        for (const jour of ['2025-06-15', '2025-06-20']) {
          corps = await etat(jour);
          coherents(corps);
          assert.deepEqual(unitesDe(corps, s.KX), [juin(true), j07], `KX au ${jour}`);
          assert.deepEqual(lignesDe(corps, s.KX), [x0, lx07], `KX au ${jour} : lignes`);
          assert.deepEqual(totauxDe(corps, s.KX), { partMois: total, partDate: total }, `KX au ${jour} : 150,00`);
          assert.deepEqual(corps.primes.filter((p) => p.commercialId === s.KX.id || p.mois === '2025-07').map((p) => [p.commercialId, p.mois, p.figees]), [[s.KX.id, '2025-06', true]], `${jour} : prime figée de 06-2025 seule`);
        }
        corps = await etat('2025-06-14');
        coherents(corps);
        assert.deepEqual(unitesDe(corps, s.KX), [juin(true)], 'KX au 14-06-2025 : X suit la date');
        assert.deepEqual(lignesDe(corps, s.KX), [x0], 'KX au 14-06-2025 : lignes');
        assert.deepEqual(totauxDe(corps, s.KX), { partMois: totaux({ apres: 100 }), partDate: totaux({ apres: 100 }) }, 'KX au 14-06-2025 : 100,00');
      };
      await lire(
        uMois('2025-07', { groupe: 'NON_ARRETE', aCheval: true, montantMois: 50 }),
        ligne(s.X, s.KX, { jour: '2025-06-15', mois: '2025-07', statut: 'OUVERT', base: 1000, partMois: 50 }),
        totaux({ apres: 100, non: 50 }),
      );

      await ok(arreter('2025-07'), 201);
      await dater('2025-07', '2025-08-04T10:00:00.000Z');
      assert.deepEqual(await figeesDe(s.KX), [['2025-06', s.X0.id, 'FIN_TRAVAUX', '2025-06-10', 'MOIS'], ['2025-07', s.X.id, 'COMMANDE', '2025-06-15', 'MOIS']], 'témoin : X figée en 07-2025 au jour du 15-06-2025');
      await lire(
        uMois('2025-07', { groupe: 'ARRETE_APRES', arreteLe: '2025-08-04', aCheval: true, montantMois: 50 }),
        ligne(s.X, s.KX, { jour: '2025-06-15', mois: '2025-07', statut: 'ARRETE', base: 1000, figeeLe: '2025-08-04', partMois: 50 }),
        totaux({ apres: 150 }),
      );
    });

    // R-1125-1 (avis de l'expert-comptable sur #1125, voie (a) ; consigne de Claude Code du 29-12-2026) : un complément dont des
    // affaires suivent la date compte entier dans les deux estimations, signalé à cheval sur la date (aChevalSurLaDate), sans être
    // scindé ; un complément dont aucune affaire ne tombe au plus tard à la date est exclu. KN (PROG) : N1, 6 000,00 € signée le
    // 10-05-2025, et N2, 9 000,00 € signée le 20-05-2025, posées après l'arrêté de 05-2025 (où KN n'a aucun relevé) : affaires
    // tardives de 05-2025, complément dû au premier mois ouvert (08-2025) = recalcul 900,00 (5 % de 10 000 + 8 % de 5 000) − 0,00 ;
    // parts 360,00 et 540,00 (900 × 6 000 / 15 000 et 900 × 9 000 / 15 000). Exercice 2025.
    //  - au 15-05-2025 (N1 au plus tard à la date, N2 après) : complément de 05-2025, 900,00 pour les deux montants, signalé à
    //    cheval, sans exercice antérieur ; lignes de N1 et de N2 (N2 « après la date »), ni l'une ni l'autre avant le début de
    //    l'exercice. Écarte : un complément scindé à la date (360,00, part de N1 ; 300,00, recalcul de N1 seule) ; un complément
    //    exclu parce qu'une de ses affaires suit la date ; un complément non signalé ;
    //  - au 10-05-2025, jour même de N1 : complément retenu (900,00, à cheval) ; écarte une affaire du jour même tenue pour
    //    postérieure ;
    //  - au 05-05-2025 (N1 et N2 après la date) : complément exclu, aucune ligne ; écarte 900,00 ;
    //  - mêmes lectures une fois 08-2025 arrêté (daté du 02-09-2025) : complément figé, « arrêté après la date ».
    test('complément dont des affaires suivent la date (R-1125-1) : compté entier dans les deux estimations et signalé à cheval (KN 900,00 au 15-05-2025, et non 360,00 ni 300,00) ; exclu quand toutes ses affaires suivent la date (au 05-05-2025) ; indicatif puis figé', async () => {
      s.KN = await nouveauCommercial('KN'); await planDe(s.KN, { baremeStandard: PROGRESSIF });
      s.N1 = await signee(s.KN, 'N1', '2025-05-10', 6000);
      s.N2 = await signee(s.KN, 'N2', '2025-05-20', 9000);
      const aout = await calcul('2025-08');
      assert.deepEqual(de(aout, s.KN).complements.map((k) => [k.moisOrigine, k.statutOrigine, k.recalculExact, k.montantArreteOrigine, k.montant, k.lignes.map((l) => [l.chantierId, l.montantIndicatif])]),
        [['2025-05', 'ARRETE', 900, 0, 900, [[s.N1.id, 360], [s.N2.id, 540]]]], 'témoin : complément de 05-2025 dû en 08-2025');

      const lire = async (du, figeeLe, t) => {
        const tardive = (chantier, jour, base, partMois, apres) => ligne(chantier, s.KN, { jour, mois: '2025-05', moisDu: '2025-08', statut: 'ARRETE', tardive: true, base, figeeLe, partMois, apres });
        let corps = await etat('2025-05-10');
        coherents(corps);
        assert.deepEqual(unitesDe(corps, s.KN), [uComplement('2025-05', '2025-08', { ...du, aCheval: true, montant: 900 })], 'KN au 10-05-2025, jour même de N1 : complément retenu');
        corps = await etat('2025-05-15');
        coherents(corps);
        assert.deepEqual(unitesDe(corps, s.KN), [uComplement('2025-05', '2025-08', { ...du, aCheval: true, montant: 900 })], 'KN au 15-05-2025 : complément entier, à cheval');
        assert.deepEqual(lignesDe(corps, s.KN), [tardive(s.N1, '2025-05-10', 6000, 360, false), tardive(s.N2, '2025-05-20', 9000, 540, true)], 'KN au 15-05-2025 : lignes');
        assert.deepEqual(corps.lignes.filter((l) => l.commercialId === s.KN.id).map((l) => [l.avantDebutExercice, l.exerciceAnterieur]), [[false, false], [false, false]], 'KN au 15-05-2025 : tardives dans l’exercice');
        assert.deepEqual(totauxDe(corps, s.KN), { partMois: t, partDate: t }, 'KN au 15-05-2025 : 900,00');
        corps = await etat('2025-05-05');
        coherents(corps);
        assert.deepEqual([unitesDe(corps, s.KN), lignesDe(corps, s.KN), commercialDe(corps, s.KN)], [[], [], undefined], 'KN au 05-05-2025 : complément exclu');
      };
      await lire({ groupe: 'NON_ARRETE' }, null, totaux({ non: 900 }));

      await ok(arreter('2025-08'), 201);
      await dater('2025-08', '2025-09-02T10:00:00.000Z');
      assert.deepEqual(await figeesDe(s.KN), [['2025-08', s.N1.id, 'COMMANDE', '2025-05-10', 'COMPLEMENT'], ['2025-08', s.N2.id, 'COMMANDE', '2025-05-20', 'COMPLEMENT']], 'témoin : N1 et N2 figées au complément de 08-2025');
      await lire({ groupe: 'ARRETE_APRES', arreteLe: '2025-09-02' }, '2025-09-02', totaux({ apres: 900 }));
    });
  });
}
