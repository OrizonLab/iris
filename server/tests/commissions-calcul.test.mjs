// Lot (i), sous-lot I-2a-2 : moteur du calcul des commissions, en lecture, côté serveur (cadrage d'I-2a sur #1080 : version 1,
// commentaire 8133709552, § 3 ; version 2, commentaire 8133946390, qui la corrige ; cadrage d'I-2, versions 1 et 2 ; consigne de
// Claude Code du 28-12-2026 au rédacteur des tests, commit de code 6a070f67).
//
// Décisions appliquées (réponses de Nelson du 27-12-2026, toutes consignées sur #1080) :
//  - Q-I-2 B : plan en vigueur à la signature du devis ; Q-I-17 A : à défaut, plan en vigueur au fait générateur ;
//  - Q-I-3 : un jour de coupure J pour la société (un jour J ou avant compte dans son mois, après J dans le suivant ; sans J, le
//    mois civil) ;
//  - Q-I-5 A : CA à la commande, marge sinon ; Q-I-18 A : seuls les avoirs partiels sont déduits, pas l'avoir d'annulation ;
//  - Q-I-6 A : paiement complet = affaire terminée et factures payées (R-I2-2 : premier jour où les conditions sont réunies,
//    posé une fois) ;
//  - Q-I-9 A : le commercial voit ses commissions par affaire ;
//  - Q-I-14 A : chaque barème s'applique au total du mois, puis chaque version prend sa part au prorata de ses affaires
//    (exemple de l'avis de l'expert-comptable : 900,00 € et non 750,00 €) ;
//  - Q-I-16 A : fin du contrat, préavis compris ; Q-I-20 A : objectifs et primes de la version du premier jour du mois.
// Réponses de Nelson du 28-12-2026, appliquées par le correctif du moteur (commit de code 7e0269bf ; consigne de Claude Code du
// 28-12-2026 au rédacteur des tests) :
//  - R-1096-1 (avis de l'expert-comptable sur #1096), « Prorata des affaires positives » : « Chaque plan prend sa part au prorata
//    de ses seules affaires positives ; résultat inchangé quand les deux barèmes sont identiques. » Chaque barème s'applique au
//    total du mois (S ou R, affaires en perte comprises) ; part d'une affaire positive = barème_v(total) × base ÷ P, P = somme des
//    bases positives du même barème ; une affaire en perte n'a aucune part ; total exact divisé une seule fois par P ;
//  - Q-I-23, « Oui, comme ceux du chantier » : les avoirs partiels émis sur les factures de l'intervention issue du même devis
//    sont déduits de la base, en HT ; ni ceux d'une suite, ni un avoir d'annulation, ni un brouillon. L'intervention du devis ne
//    compte que rattachée au chantier du devis, comme pour la marge et le paiement complet (consigne de Claude Code du 28-12-2026,
//    choix par défaut, à confirmer).
// Choix du cadrage d'I-2a, version 2 (choix par défaut de Claude Code, à confirmer) : B1 (montant dû arrondi une fois sur le
// total exact, parts non arrondies), B2, B3, M13 (factures du paiement complet : chantier, intervention du même devis, suites ;
// règlement compté de sa date jusqu'à sa contre-passation), B4 (chantier clos : première clôture, à défaut Terminé daté de sa
// date de fin ; un chantier en cours jamais compté), B5 (prime de suivi : refus sur soi et de l'administration sur un super
// administrateur), M1 (l'administration lit les lignes d'un super administrateur « aussi commercial »), M5 (départ), M6
// (affaire annulée exclue), M7 (marge masquée au commercial), M8 (moitié vers le haut, barème nul pour S ≤ 0 ou R ≤ 0), M9
// (clé AAAA-MM du dernier jour du mois de commission, même clé que la prime), M10 (objectif de CA sur la base nette), M14
// (retrait à la signature : « sans plan ce jour-là »).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles (GET /api/commissions, GET /api/commissions/mes-commissions,
// PUT /api/commerciaux/:id/prime-mensuelle, PUT /api/plans-commerciaux/reglages) sur une base PostgreSQL jetable propre au
// fichier : chaque montant, calculé à la main dans le test (et non recopié de la sortie), avec en commentaire la lecture que
// l'attendu écarte ; chaque refus avec son statut, son texte exact, et sans aucune écriture (empreinte de toute la base).
//
// Données : le moteur est en lecture. Ses entrées datées (signature d'un devis, première clôture, émission d'une facture ou d'un
// avoir, règlement, contre-passation, version et attribution d'un plan) sont posées en SQL direct, en mode réplica
// (session_replication_role, SET LOCAL), à des jours passés ou à venir que l'API n'écrit pas (signature à l'instant, émission
// chronologique, déclencheurs d'immutabilité et du lendemain) : elles figurent des pièces enregistrées ces jours-là, comme le
// font plans-commerciaux.test.mjs et dates-calcul-commissions.test.mjs. Un test rejoue en plus la chaîne réelle par l'API
// (devis signé et converti, clôture, facture émise et réglée), dans le mois courant de la société.
//
// Fichier propre au lot, avec sa base jetable copiée du modèle migré (aides/base-modele.mjs). Sans TEST_DATABASE_URL, il
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { creerBaseMigree } from './aides/base-modele.mjs';

const TITRE = 'Sous-lot I-2a-2 : calcul des commissions en lecture (mois de commission, faits générateurs, base nette, plan appliqué, barème du total du mois, objectifs et primes, droits)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Messages exacts : textes du code du lot (src/domaines/commissions/moisCommission.ts, calcul.ts, utilisateurs/equipes.ts) et des
// gardes existantes (http/gardes.ts, http/auth.ts, plansCommerciaux/metier.ts).
const REFUS = {
  mois: 'Mois de commission invalide (attendu « AAAA-MM »).',
  administration: 'Accès réservé aux administrateurs',
  pasCommercial: 'Accès réservé aux commerciaux.',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  desactive: 'Ce compte est désactivé.',
  primeSoi: 'Votre propre prime de suivi se marque par un autre administrateur.',
  primeSuperAdmin: 'La prime de suivi d’un super administrateur se marque par un autre super administrateur.',
  commercialIntrouvable: 'Commercial introuvable.',
  periode: 'Période invalide (attendu "YYYY-MM").',
};
const AVERTISSEMENT = 'Le fait générateur des commissions n’est pas réglé (Administration > Plans commerciaux) : aucune commission n’est calculée.';
const MENTION = 'Montants indicatifs, recalculés à chaque lecture avec les réglages et les données du jour : ils ne sont ni arrêtés ni versés en paie.';
// Sous-lot I-3a (cadrage d'I-3, version 2, #1080, § 3) : note du relevé dès qu'une régularisation négative y figure (R-1104-3 a de
// l'avis de l'expert-comptable sur #1104 ; texte de R-I2b-1, regularisations.ts, AIDE_REGULARISATION_NEGATIVE), rendue avec chaque lecture.
const NOTE_REGULARISATION_NEGATIVE = 'Régularisation négative : à réserver à la correction d\'une erreur ou à l\'application d\'une clause du contrat de travail ; jamais une sanction (C. trav. L. 1331-2). Iris ne vérifie pas les limites des retenues sur salaire, que la paie applique.';
// Barèmes des versions (tranches enregistrées comme celles d'I-1a : plafond en euros, null pour la dernière ; taux en %).
const PROGRESSIF = [{ plafond: 10000, taux: 5 }, { plafond: null, taux: 8 }];
const PLAT = (taux) => [{ plafond: null, taux }];
const SOCIETE = {
  raisonSociale: 'TEST Société calcul des commissions', nomCommercial: '', siret: '73282932000074', tvaIntra: '',
  adresse: '2 rue des Commissions', codePostal: '14000', ville: 'Caen', codePays: 'FR', telephone: '02 31 00 00 22',
  email: 'societe-commissions@iris.test', siteWeb: '', piedFacture: 'TEST Pied calcul des commissions', couleurPrimaire: '#0f766e', fuseauHoraire: 'Europe/Paris',
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const proche = (obtenu, attendu, quoi) => assert.ok(typeof obtenu === 'number' && Math.abs(obtenu - attendu) < 1e-9, `${quoi} : ${obtenu} au lieu de ${attendu}`);

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_i2a2_calcul_${randomBytes(6).toString('hex')}`;
    const maintenancePg = new URL(source);
    maintenancePg.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenancePg.toString() });
    let baseCreee = false;
    let sql = null;

    let request; let app; let prisma; let appPrisma; let jwt;
    let secours = { id: '', name: '', email: '' };
    let client = null; let categorieId = ''; let fournisseurId = '';
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}`;
    const comptes = {};
    const fuseauSociete = 'Europe/Paris';
    const auth = (cle) => comptes[cle].auth;
    const sa = () => auth('SA');

    const creerCompte = async (role, libelle, extra = {}) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `i2a2.${libelle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${s}@iris.test`, name: `TEST ${libelle} ${s}`, role, ...extra } });
      return { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    };
    const nouveauCommercial = (libelle = 'Commercial', extra = {}) => creerCompte('COMMERCIAL', libelle, extra);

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
    const lireCalcul = (mois, en = sa()) => appeler('get', `/commissions?mois=${encodeURIComponent(mois)}`, undefined, en);
    const lireMesCommissions = (mois, en) => appeler('get', `/commissions/mes-commissions?mois=${encodeURIComponent(mois)}`, undefined, en);
    const calcul = (mois, en = sa()) => ok(lireCalcul(mois, en));
    // Ligne d'un commercial dans la lecture de l'administration (comptes triés par nom ; recherche par identifiant).
    const duCommercial = (corps, compte) => corps.commerciaux.find((c) => c.commercial.id === compte.id);
    const pour = async (mois, compte, en = sa()) => {
      const ligne = duCommercial(await calcul(mois, en), compte);
      assert.ok(ligne, `${compte.name} : compte calculé en ${mois}`);
      return ligne;
    };
    const chantiersDes = (lignes) => lignes.map((l) => l.chantierId).sort();
    const regler = (faitGenerateur, jourCoupure = null) => ok(appeler('put', '/plans-commerciaux/reglages', { faitGenerateur, jourCoupure }));
    const marquer = (compte, periode, suiviAdministratif = true, en = auth('AD')) => appeler('put', `/commerciaux/${compte.id}/prime-mensuelle`, { periode, suiviAdministratif }, en);

    // --- Jours de la société (AAAA-MM-JJ et JJ-MM-AAAA) ---
    const jourIso = (decalage = 0, instant = new Date()) => {
      const parties = new Intl.DateTimeFormat('en-CA', { timeZone: fuseauSociete, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
      const v = (type) => Number(parties.find((p) => p.type === type).value);
      return new Date(Date.UTC(v('year'), v('month') - 1, v('day') + decalage)).toISOString().slice(0, 10);
    };
    const fr = (iso) => iso.split('-').reverse().join('-');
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
        assert.ok(['Chantier', 'Facture', 'PrimeMensuelleCommercial', 'JournalAdministration', 'VersionPlanCommercial'].every((t) => tables.includes(t)) && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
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
    const nouvellesEntrees = async (avant) => (await sql.query(`SELECT "id", "domaine", "type", "action", "cibleId", "cibleLibelle", "avant", "apres", "detail", "auteurId", "concerneSuperAdmin" FROM "JournalAdministration" ORDER BY "createdAt", "id"`)).rows
      .filter((e) => !avant.has(e.id)).map(({ id, ...reste }) => reste);
    const numeroFacture = async (id) => (await sql.query('SELECT "numero" FROM "Facture" WHERE "id" = $1', [id])).rows[0].numero;
    const primesEnBase = async (compte) => (await sql.query(`SELECT "periode", "suiviAdministratif" AS "suivi" FROM "PrimeMensuelleCommercial" WHERE "commercialId" = $1 ORDER BY "periode"`, [compte.id])).rows
      .map((r) => [r.periode, r.suivi]);

    // --- Écritures en mode réplica (déclencheurs muets : pièces enregistrées à des jours passés ou à venir) ---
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
    // Plans (structure d'I-1a) : un plan, ses versions datées, l'attribution datée d'un commercial (planId null : retrait).
    const poserPlan = async (nom = `TEST Plan I2a2 ${suffixe()}`) => {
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
    // Plan de versions [[jour, contenu], …] attribué au commercial depuis `depuis`.
    const planDe = async (compte, versions, { depuis = '2026-01-01', nom } = {}) => {
      const plan = await poserPlan(nom);
      const ids = [];
      for (const [jour, contenu] of versions) ids.push(await poserVersion(plan.id, jour, contenu));
      if (compte) await poserAttribution(compte.id, plan.id, depuis);
      return { ...plan, versions: ids };
    };
    // Affaire : chantier du commercial ; avec `signeLe` (instant), le devis signé (au total HT donné) converti en ce chantier.
    const poserAffaire = async ({
      commercial, signeLe = null, totalHt = 0, vendu = totalHt, statut = 'EN_COURS', premiereCloture = null, dateFin = null,
      creeLe = '2026-01-15T09:00:00.000Z', baremeReduit = false, achats = 0, annuleLe = null,
    }) => {
      const s = suffixe();
      const chantier = { id: randomUUID(), nom: `TEST Affaire I2a2 ${s}`, devis: null };
      const requetes = [[
        `INSERT INTO "Chantier" ("id", "nom", "client", "clientId", "dateDebut", "dateFin", "premiereClotureLe", "statut", "budgetGlobalVendu", "baremeReduit", "commercialId", "createdAt", "updatedAt", "annuleLe", "annuleParId", "motifAnnulation")
         VALUES ($1, $2, $3, $4, '2026-01-02T00:00:00.000Z'::timestamp, $5::timestamp, $6::date, $7, $8::numeric, $9, $10, $11::timestamp, now(), $12::timestamp, $13, $14)`,
        [chantier.id, chantier.nom, client.raisonSociale, client.id, dateFin, premiereCloture, statut, String(vendu), baremeReduit, commercial.id, creeLe, annuleLe, annuleLe ? secours.id : null, annuleLe ? 'TEST annulation I2a2' : null],
      ]];
      if (signeLe) {
        chantier.devis = { id: randomUUID(), dossierId: randomUUID(), numero: `TEST-D-${s}`, version: 1 };
        requetes.push(
          [`INSERT INTO "Devis" ("id", "dossierId", "numero", "version", "clientId", "objet", "statut", "totalHt", "totalTva", "totalTtc", "commercialId", "updatedAt")
            VALUES ($1, $2, $3, 1, $4, $5, 'ACCEPTE', $6::numeric, round($6::numeric * 0.2, 2), round($6::numeric * 1.2, 2), $7, now())`,
          [chantier.devis.id, chantier.devis.dossierId, chantier.devis.numero, client.id, `TEST Devis I2a2 ${s}`, String(totalHt), commercial.id]],
          [`INSERT INTO "DevisSignature" ("id", "devisId", "enregistreParId", "signataire", "empreinte", "signeLe", "fuseauHoraire") VALUES ($1, $2, $3, 'TEST Signataire I2a2', $4, $5::timestamp, 'Europe/Paris')`,
            [randomUUID(), chantier.devis.id, secours.id, `empreinte-${s}`, signeLe]],
          [`INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang") VALUES ($1, $2, $3, 'CHANTIER', $4, 1)`,
            [randomUUID(), chantier.devis.id, chantier.devis.dossierId, chantier.id]],
        );
      }
      if (achats) {
        requetes.push([`INSERT INTO "AchatReel" ("id", "chantierId", "categorieId", "fournisseurId", "createdById", "date", "description", "montantHT", "updatedAt", "updatedById")
          VALUES ($1, $2, $3, $4, $5, '2026-01-20T00:00:00.000Z'::timestamp, 'TEST achat I2a2', $6::numeric, now(), $5)`, [randomUUID(), chantier.id, categorieId, fournisseurId, secours.id, String(achats)]]);
      }
      await enReplica(...requetes);
      return chantier;
    };
    // Facture (ou avoir) émise un jour donné, rattachée à un chantier ou à une intervention.
    const poserFacture = async ({ chantierId = null, interventionId = null, jour, ht, ttc, statut = 'EMISE' }) => {
      const id = randomUUID();
      const brouillon = statut === 'BROUILLON';
      await enReplica([
        `INSERT INTO "Facture" ("id", "numero", "annee", "clientId", "clientRaisonSociale", "statut", "type", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc", "origine", "chantierId", "interventionId", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, 'FACTURE', $7::timestamp, $7::timestamp, $8::numeric, $9::numeric - $8::numeric, $9::numeric, $10, $11, $12, now())`,
        [id, brouillon ? null : `TEST-F-${suffixe()}`, brouillon ? null : Number(jour.slice(0, 4)), client.id, client.raisonSociale, statut, `${jour}T00:00:00.000Z`, String(ht), String(ttc), chantierId ? 'CHANTIER' : 'INTERVENTION', chantierId, interventionId],
      ]);
      return { id, chantierId, interventionId };
    };
    const poserAvoir = async (facture, { jour, ht, ttc, annulation = false, statut = 'EMISE' }) => {
      const id = randomUUID();
      const brouillon = statut === 'BROUILLON';
      await enReplica([
        `INSERT INTO "Facture" ("id", "numero", "annee", "clientId", "clientRaisonSociale", "statut", "type", "factureOrigineId", "estAvoirAnnulation", "dateEmission", "dateEcheance", "totalHt", "totalTva", "totalTtc", "origine", "chantierId", "interventionId", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, 'AVOIR', $7, $8, $9::timestamp, $9::timestamp, $10::numeric, $11::numeric - $10::numeric, $11::numeric, $12, $13, $14, now())`,
        [id, brouillon ? null : `TEST-A-${suffixe()}`, brouillon ? null : Number(jour.slice(0, 4)), client.id, client.raisonSociale, statut, facture.id, annulation, `${jour}T00:00:00.000Z`, String(ht), String(ttc), facture.chantierId ? 'CHANTIER' : 'INTERVENTION', facture.chantierId, facture.interventionId],
      ]);
      return { id };
    };
    // Règlement daté, affecté en entier à une facture ; contrePasseLe : instant de sa contre-passation.
    const poserReglement = async (facture, { jour, montant, contrePasseLe = null }) => {
      const id = randomUUID();
      await enReplica(
        [`INSERT INTO "Reglement" ("id", "clientId", "createdById", "dateReglement", "montant", "moyen", "statut", "motifContrepassation", "contrepasseLe", "contrepasseParId")
          VALUES ($1, $2, $3, $4::timestamp, $5::numeric, 'VIREMENT', $6, $7, $8::timestamp, $9)`,
        [id, client.id, secours.id, `${jour}T00:00:00.000Z`, String(montant), contrePasseLe ? 'CONTREPASSE' : 'ENREGISTRE', contrePasseLe ? 'TEST contre-passation I2a2' : null, contrePasseLe, contrePasseLe ? secours.id : null]],
        [`INSERT INTO "AffectationReglement" ("id", "reglementId", "factureId", "montant") VALUES ($1, $2, $3, $4::numeric)`, [randomUUID(), id, facture.id, String(montant)]],
      );
    };
    // Intervention rattachée à un chantier ; `devis` : convertie depuis ce devis (rang 2 de son dossier) ; `initialeId` : suite.
    const poserIntervention = async ({ chantierId = null, initialeId = null, devis = null }) => {
      const id = randomUUID();
      const requetes = [[`INSERT INTO "Intervention" ("id", "reference", "clientId", "titre", "chantierId", "interventionInitialeId", "updatedAt") VALUES ($1, $2, $3, 'TEST intervention I2a2', $4, $5, now())`,
        [id, `TEST-I-${suffixe()}`, client.id, chantierId, initialeId]]];
      if (devis) requetes.push([`INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang") VALUES ($1, $2, $3, 'INTERVENTION', $4, 2)`, [randomUUID(), devis.id, devis.dossierId, id]]);
      await enReplica(...requetes);
      return { id };
    };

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
      const serveur = await import('../dist/index.js');
      app = serveur.app;
      appPrisma = serveur.prisma;
      delete process.env.AZURE_TENANT_ID;
      delete process.env.AZURE_CLIENT_ID;
      const { PrismaClient } = await import('@prisma/client');
      prisma = new PrismaClient({ datasources: { db: { url: cible.toString() } } });
      jwt = (await import('jsonwebtoken')).default;
      sql = new pg.Client({ connectionString: cible.toString(), application_name: 'iris-test-commissions-calcul' });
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
      comptes['AD-COM2'] = await creerCompte('ADMIN', 'AD-COM2', { estCommercial: true });
      comptes['AD-DESACTIVE'] = await creerCompte('ADMIN', 'AD-DESACTIVE', { actif: false });
      for (const [cle, role] of [['DIR', 'DIRECTEUR'], ['RESP', 'RESPONSABLE'], ['CT', 'CONDUCTEUR_TRAVAUX'], ['TECH', 'TECHNICIEN'], ['AT', 'ASSISTANTE_TECHNIQUE'], ['COM', 'COMMERCIAL'], ['COM2', 'COMMERCIAL'], ['DC', 'DIRECTEUR_COMMERCIAL'], ['AC', 'ASSISTANTE_COMMERCIALE'], ['CPT', 'COMPTABLE']]) {
        comptes[cle] = await creerCompte(role, cle);
      }
      // Société (fuseau, identité des pièces), plan comptable et mentions publiées : la chaîne réelle signe, émet et règle.
      await ok(appeler('put', '/company', SOCIETE));
      const compte = (code, libelle, nature) => ok(appeler('post', '/comptabilite/comptes', { code, libelle, nature }), 201);
      const clients = await compte('411000', 'TEST Clients commissions', 'ACTIF');
      const prestations = await compte('706000', 'TEST Prestations commissions', 'PRODUIT');
      const articles = await compte('707000', 'TEST Articles commissions', 'PRODUIT');
      const tva20 = await compte('445710', 'TEST TVA 20 commissions', 'TVA');
      const motif = 'TEST paramétrage comptable des commissions';
      for (const [cle, donnees] of [['CLIENT', { compteId: clients.id }], ['VENTE_PRESTATION', { compteId: prestations.id }], ['VENTE_ARTICLE', { compteId: articles.id }], ['JOURNAL_VENTES', { journal: 'VE' }]]) {
        await ok(appeler('put', `/comptabilite/regles/${cle}`, { ...donnees, motif }));
      }
      await ok(appeler('put', '/comptabilite/tva/20', { compteId: tva20.id, motif }));
      const version = await ok(appeler('post', '/mentions-legales', { mentions: 'TEST mentions commissions', cgv: 'TEST CGV commissions', penalites: 'TEST pénalités commissions', escompte: 'TEST escompte commissions', indemniteForfaitaire: 'TEST indemnité commissions' }), 201);
      await ok(appeler('post', `/mentions-legales/${version.version}/publier`));
      for (let essai = 1; ; essai += 1) {
        const res = await appeler('post', '/clients', { raisonSociale: `TEST Client commissions ${suffixe()}`, siren: String(randomInt(100_000_000, 1_000_000_000)) });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        client = res.body;
        break;
      }
      await ok(appeler('post', `/clients/${client.id}/sites`, { nom: 'TEST Facturation commissions', adresse: '2 rue des Commissions', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
      categorieId = randomUUID();
      fournisseurId = randomUUID();
      await enReplica(
        [`INSERT INTO "Categorie" ("id", "nom") VALUES ($1, $2)`, [categorieId, `TEST Catégorie I2a2 ${suffixe()}`]],
        [`INSERT INTO "Fournisseur" ("id", "nom", "updatedAt") VALUES ($1, $2, now())`, [fournisseurId, `TEST Fournisseur I2a2 ${suffixe()}`]],
      );
      // Paramètres lus une première fois (getParametres crée sa ligne) ; marge commerciale active (valeur par défaut).
      await ok(appeler('put', '/parametres', { margeCommercialeActive: true }));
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
    // Mois de commission (Q-I-3, Q-I-19 ; M9 : clé AAAA-MM du dernier jour du mois de commission)
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage v1 § 3.3 : « sans J, le mois civil ; jours de la société » ; v2 : « Jour de la signature : jour de signeLe dans le
    // fuseau actuel de la société ». Écarte : le jour lu en UTC (la signature de 22 h 30 UTC le 31-03, 00 h 30 à Paris le 01-04,
    // compterait en mars) ; une borne de fin au 30 ou au 1er du mois suivant.
    test('mois de commission sans jour de coupure : le mois civil du jour de la signature, au fuseau de la société (00 h 30 à Paris le 01-04-2026, 22 h 30 UTC la veille, compte en avril) ; bornes du 1er au dernier jour du mois ; réponse marquée indicative', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Mois civil');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const mars = await poserAffaire({ commercial: k, signeLe: '2026-03-31T21:30:00.000Z', totalHt: 1000 });
      const avril = await poserAffaire({ commercial: k, signeLe: '2026-03-31T22:30:00.000Z', totalHt: 2000 });
      const lectureMars = await calcul('2026-03');
      assert.deepEqual(
        { mois: lectureMars.mois, premierJour: lectureMars.premierJour, dernierJour: lectureMars.dernierJour, reglages: lectureMars.reglages, indicatif: lectureMars.indicatif, mention: lectureMars.mention, avertissements: lectureMars.avertissements },
        { mois: '2026-03', premierJour: '2026-03-01', dernierJour: '2026-03-31', reglages: { faitGenerateur: 'COMMANDE', jourCoupure: null }, indicatif: true, mention: MENTION, avertissements: [] },
      );
      const enMars = duCommercial(lectureMars, k);
      assert.deepEqual(enMars.lignes.map((l) => [l.chantierId, l.jourFaitGenerateur]), [[mars.id, '2026-03-31']]);
      assert.equal(enMars.montantDu, 100, '10 % de 1 000,00 €');
      const lectureAvril = await calcul('2026-04');
      assert.deepEqual([lectureAvril.premierJour, lectureAvril.dernierJour], ['2026-04-01', '2026-04-30']);
      const enAvril = duCommercial(lectureAvril, k);
      assert.deepEqual(enAvril.lignes.map((l) => [l.chantierId, l.jourFaitGenerateur]), [[avril.id, '2026-04-01']]);
      assert.equal(enAvril.montantDu, 200, '10 % de 2 000,00 €');
    });

    // Q-I-3 ; cadrage v1 § 3.3 : « un jour J ou avant compte dans son mois, un jour après J dans le mois suivant » et « Tous les
    // mois sont ouverts et recalculés à chaque lecture avec les réglages actuels ». Écarte : le jour J compté dans le mois suivant
    // (« strictement avant J ») ; le jour J + 1 gardé dans son mois ; une coupure figée par une lecture précédente.
    test('jour de coupure 20 : le 20 compte dans son mois, le 21 dans le mois suivant ; bornes du 21 du mois précédent au 20 ; une autre coupure réglée ensuite est appliquée à la lecture suivante', async () => {
      await regler('COMMANDE', 20);
      const k = await nouveauCommercial('Coupure 20');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const le20 = await poserAffaire({ commercial: k, signeLe: '2026-03-20T10:00:00.000Z', totalHt: 1000 });
      const le21 = await poserAffaire({ commercial: k, signeLe: '2026-03-21T10:00:00.000Z', totalHt: 3000 });
      const mars = await calcul('2026-03');
      assert.deepEqual([mars.premierJour, mars.dernierJour, mars.reglages], ['2026-02-21', '2026-03-20', { faitGenerateur: 'COMMANDE', jourCoupure: 20 }]);
      assert.deepEqual(duCommercial(mars, k).lignes.map((l) => l.chantierId), [le20.id]);
      const avril = await calcul('2026-04');
      assert.deepEqual([avril.premierJour, avril.dernierJour], ['2026-03-21', '2026-04-20']);
      assert.deepEqual(duCommercial(avril, k).lignes.map((l) => l.chantierId), [le21.id]);
      assert.equal(duCommercial(avril, k).montantDu, 300);
      await regler('COMMANDE', null);
      const sansCoupure = duCommercial(await calcul('2026-03'), k);
      assert.deepEqual(chantiersDes(sansCoupure.lignes), [le20.id, le21.id].sort(), 'sans coupure, les deux signatures de mars comptent en mars');
      assert.equal(sansCoupure.montantDu, 400);
    });

    // M9 : la clé est le mois civil du dernier jour du mois de commission. Écarte : une clé « 2026-13 » ou une année non avancée
    // (le 26-12-2026 rangé en 2026-01) ; des bornes de janvier calculées dans la même année.
    test('décembre vers janvier : avec un jour de coupure 25, le 25-12-2026 compte en décembre 2026, le 26-12-2026 en janvier 2027 (clé 2027-01, bornes du 26-12-2026 au 25-01-2027)', async () => {
      await regler('COMMANDE', 25);
      const k = await nouveauCommercial('Coupure décembre');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const le25 = await poserAffaire({ commercial: k, signeLe: '2026-12-25T10:00:00.000Z', totalHt: 1000 });
      const le26 = await poserAffaire({ commercial: k, signeLe: '2026-12-26T10:00:00.000Z', totalHt: 2000 });
      const decembre = await calcul('2026-12');
      assert.deepEqual([decembre.premierJour, decembre.dernierJour], ['2026-11-26', '2026-12-25']);
      assert.deepEqual(duCommercial(decembre, k).lignes.map((l) => l.chantierId), [le25.id]);
      const janvier = await calcul('2027-01');
      assert.deepEqual([janvier.mois, janvier.premierJour, janvier.dernierJour], ['2027-01', '2026-12-26', '2027-01-25']);
      assert.deepEqual(duCommercial(janvier, k).lignes.map((l) => [l.chantierId, l.jourFaitGenerateur]), [[le26.id, '2026-12-26']]);
      assert.deepEqual(duCommercial(await calcul('2026-01'), k).lignes, [], 'rien en janvier 2026');
    });

    // Q-I-3 et M9 sur février. Écarte : un mois de février à 28 jours en 2028 (le 29 perdu) ou à 29 jours en 2027 ; avec J = 28,
    // le 29-02-2028 gardé en février.
    test('février : sans coupure, février 2028 (bissextile) va du 01-02 au 29-02 et compte le 29, février 2027 finit le 28 ; avec un jour de coupure 28, le 29-02-2028 compte en mars 2028 (bornes du 29-02 au 28-03)', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Février');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const le29 = await poserAffaire({ commercial: k, signeLe: '2028-02-29T10:00:00.000Z', totalHt: 1000 });
      const fevrier2028 = await calcul('2028-02');
      assert.deepEqual([fevrier2028.premierJour, fevrier2028.dernierJour], ['2028-02-01', '2028-02-29']);
      assert.deepEqual(duCommercial(fevrier2028, k).lignes.map((l) => [l.chantierId, l.jourFaitGenerateur]), [[le29.id, '2028-02-29']]);
      const fevrier2027 = await calcul('2027-02');
      assert.deepEqual([fevrier2027.premierJour, fevrier2027.dernierJour], ['2027-02-01', '2027-02-28']);
      await regler('COMMANDE', 28);
      const mars2028 = await calcul('2028-03');
      assert.deepEqual([mars2028.premierJour, mars2028.dernierJour], ['2028-02-29', '2028-03-28']);
      assert.deepEqual(duCommercial(mars2028, k).lignes.map((l) => l.chantierId), [le29.id]);
      const fevrierCoupe = await calcul('2028-02');
      assert.deepEqual([fevrierCoupe.premierJour, fevrierCoupe.dernierJour], ['2028-01-29', '2028-02-28']);
      assert.deepEqual(duCommercial(fevrierCoupe, k).lignes, []);
    });

    // Q-I-3 et Q-I-20 (« Ceux du premier jour du mois », lu comme le premier jour du mois de commission) ; réserve A de l'avis du
    // 27-12-2026, reprise par
    // I-2a-1 : « Une date au premier jour d'un mois de commission (le lendemain du jour de coupure […]) évite de changer les
    // objectifs et les primes d'un mois déjà commencé. » Avec J = 28, le lendemain du 28-02-2027 est le 01-03-2027 : le mois de
    // mars 2027 commence ce jour-là. Écarte : une borne « 29-02-2027 », jour qui n'existe pas, et les objectifs lus ce jour fictif
    // (avant la version du 01-03-2027 : prime de suivi de 50,00 € au lieu de 70,00 €, montant dû 150,00 € au lieu de 170,00 €).
    test('jour de coupure 28, année non bissextile : mars 2027 commence le 01-03-2027, lendemain du 28-02 (et non un « 29-02-2027 » qui n’existe pas), et ses objectifs et primes sont ceux de la version en vigueur ce jour-là', async () => {
      await regler('COMMANDE', 28);
      const k = await nouveauCommercial('Coupure 28');
      const plan = await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10), primeSuiviAdministratif: 50 }], ['2027-03-01', { baremeStandard: PLAT(10), primeSuiviAdministratif: 70 }]]);
      await ok(marquer(k, '2027-03'));
      await poserAffaire({ commercial: k, signeLe: '2027-03-01T10:00:00.000Z', totalHt: 1000 });
      const mars = await calcul('2027-03');
      const ligne = duCommercial(mars, k);
      // Une seule comparaison : un écart montre à la fois la borne, la version des objectifs et le montant qui en dépend.
      assert.deepEqual(
        { premierJour: mars.premierJour, dernierJour: mars.dernierJour, versionObjectifs: ligne.objectifs.version?.id === plan.versions[1] ? 'version du 01-03-2027' : 'version du 01-01-2026', primeSuiviAdministratif: ligne.objectifs.primeSuiviAdministratif, commission: ligne.commission, montantDu: ligne.montantDu },
        { premierJour: '2027-03-01', dernierJour: '2027-03-28', versionObjectifs: 'version du 01-03-2027', primeSuiviAdministratif: 70, commission: 100, montantDu: 170 },
        'mars 2027 avec J = 28 : bornes réelles, objectifs du 01-03-2027 (100,00 € de commission + 70,00 € de prime de suivi)',
      );
    });

    // Cadrage v1 § 3.1 et consigne : clé AAAA-MM validée, sinon 400 REFUS_MOIS_COMMISSION. Bornes d'année du code (2000 à 2999,
    // moisCommission.ts). Écarte : une clé lue par Date (« 2026-1 », « 2026-01-01 » acceptées), un mois 00 ou 13, une clé en tableau.
    test('clé du mois invalide : 400 au message exact, pour l’administration (GET /api/commissions, mois absent compris) comme pour le commercial (mes-commissions, mois présent), sans écriture', async () => {
      const invalides = ['', '2026-13', '2026-00', '2026-1', '26-01', '2026-01-01', '01-2026', '2026/01', '1999-12', '3000-01', 'AAAA-MM', ' 2026-01', '2026-01 '];
      const routes = [['SA', '/commissions'], ['AD', '/commissions'], ['DIR', '/commissions'], ['COM', '/commissions/mes-commissions'], ['AD-COM', '/commissions/mes-commissions']];
      for (const [qui, chemin] of routes) {
        // Sous-lot I-3c-1 : sans mois, mes-commissions lit le mois de commission du jour (commissions-mes-commissions.test.mjs) ; la
        // lecture de l'administration exige toujours un mois.
        if (chemin === '/commissions') await sansEcriture(() => appeler('get', chemin, undefined, auth(qui)), 400, REFUS.mois, `${qui} ${chemin} sans mois`);
        await sansEcriture(() => appeler('get', `${chemin}?mois=2026-01&mois=2026-02`, undefined, auth(qui)), 400, REFUS.mois, `${qui} ${chemin}, mois en double`);
        for (const mois of invalides) {
          const res = await appeler('get', `${chemin}?mois=${encodeURIComponent(mois)}`, undefined, auth(qui));
          assert.deepEqual([res.status, res.body.error], [400, REFUS.mois], `${qui} ${chemin} mois=« ${mois} »`);
        }
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Faits générateurs (cadrage v1 § 3.4 ; v2 B2 à B4 ; Q-I-5, Q-I-6)
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage v1 § 3.4 : « commande : jour de la signature du devis converti en chantier ; base = total HT de ce devis ». Montant
    // vendu du chantier porté ensuite à 13 500,00 €, achats de 4 000,00 €, clôture en juin. Écarte : base = montant vendu
    // (1 350,00 €) ; base = marge (13 500 − 4 000 = 9 500, soit 950,00 €) ; l'affaire comptée au mois de la clôture.
    test('fait générateur « commande » : jour de la signature du devis converti, base = total HT du devis signé (12 000,00 €, et non le montant vendu du chantier modifié ensuite ni sa marge), nature CA ; ni la clôture ni le montant vendu ne comptent', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Commande');
      const plan = await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const a = await poserAffaire({ commercial: k, signeLe: '2026-05-12T09:00:00.000Z', totalHt: 12000, vendu: 13500, achats: 4000, statut: 'TERMINE', premiereCloture: '2026-06-03', dateFin: '2026-06-03T00:00:00.000Z' });
      const mai = await pour('2026-05', k);
      assert.deepEqual(mai.lignes, [{
        chantierId: a.id, chantier: a.nom, devis: { id: a.devis.id, numero: a.devis.numero, version: 1 }, faitGenerateur: 'COMMANDE', jourFaitGenerateur: '2026-05-12',
        jourPlan: '2026-05-12', nature: 'CA', base: 12000, avoirsPartielsHt: 0, chiffreAffaires: 12000, bareme: 'STANDARD',
        // Détail de la base (I-2b-1, R-I2-5, R-1100-2 a) : à la commande, le total HT du devis signé (12 000,00 €, et non le
        // montant vendu du chantier, 13 500,00 €), aucun avoir, ni dépenses ni marge (base CA).
        detailBase: { vendu: 12000, avoirs: [], depenses: null, marge: null },
        version: { id: plan.versions[0], dateEffet: '2026-01-01', plan: { id: plan.id, nom: plan.nom } }, montantIndicatif: 1200,
      }]);
      assert.deepEqual(mai.sansMontant, []);
      // Poids de la répartition (I-2b-1, R-1100-1) : somme des bases positives de chaque barème.
      assert.deepEqual(mai.totaux, { baseStandard: 12000, baseReduite: 0, chiffreAffaires: 12000, poidsStandard: 12000, poidsReduit: 0 });
      assert.deepEqual([mai.commission, mai.montantDu], [1200, 1200]);
      assert.deepEqual(mai.commercial, { id: k.id, name: k.name, actif: true });
      assert.equal(mai.superAdmin, false);
      assert.deepEqual((await pour('2026-06', k)).lignes, [], 'rien au mois de la clôture');
    });

    // Cadrage v1 § 3.4 : « chantier sans devis (garde de la règle 4) : fin des travaux, sur la marge » ; v2 B4 : « Un chantier en
    // cours n'est jamais compté, quelle que soit sa date de fin ». Chantier sans devis : vendu 8 000,00 €, achats 3 000,00 €.
    // Écarte : base = vendu (800,00 €) ; le chantier sans devis ignoré en mode commande ; le chantier en cours compté à sa date de fin.
    test('repli de la commande vers la fin des travaux : un chantier sans devis signé compte à sa première clôture, sur sa marge (5 000,00 €, nature MARGE, fait générateur FIN_TRAVAUX, plan du jour de sa création) ; un chantier sans devis en cours n’est jamais compté', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Repli');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const sansDevis = await poserAffaire({ commercial: k, vendu: 8000, achats: 3000, statut: 'TERMINE', premiereCloture: '2026-05-20', dateFin: '2026-05-18T00:00:00.000Z', creeLe: '2026-02-10T09:00:00.000Z' });
      await poserAffaire({ commercial: k, vendu: 4000, statut: 'EN_COURS', dateFin: '2026-05-15T00:00:00.000Z' });
      const mai = await pour('2026-05', k);
      assert.deepEqual(mai.lignes.map((l) => ({ chantierId: l.chantierId, devis: l.devis, faitGenerateur: l.faitGenerateur, jourFaitGenerateur: l.jourFaitGenerateur, jourPlan: l.jourPlan, nature: l.nature, base: l.base, chiffreAffaires: l.chiffreAffaires, montantIndicatif: l.montantIndicatif })), [
        { chantierId: sansDevis.id, devis: null, faitGenerateur: 'FIN_TRAVAUX', jourFaitGenerateur: '2026-05-20', jourPlan: '2026-02-10', nature: 'MARGE', base: 5000, chiffreAffaires: 8000, montantIndicatif: 500 },
      ]);
      assert.equal(mai.montantDu, 500);
    });

    // Cadrage v1 § 3.4 et v2 B4 : « première clôture posée ; à défaut, chantier au statut Terminé sans première clôture (clos avant le
    // lot), daté de sa date de fin. Un chantier en cours n'est jamais compté » ; règle 3 : réouverture et date corrigée sans effet ;
    // jours de la société. Écarte : la date de fin saisie (30-07) au lieu de la première clôture (10-06) ; le chantier rouvert écarté ;
    // une date de fin en instant lue en UTC (30-06 au lieu du 01-07 à Paris) ; le chantier en cours compté à sa date de fin ;
    // base = vendu (A : 1 000,00 € au lieu de 750,00 €).
    test('fait générateur « fin des travaux » : la première clôture, même après réouverture et quelle que soit la date de fin saisie ; à défaut, la date de fin d’un chantier Terminé clos avant le lot, au fuseau de la société pour un instant ; un chantier en cours sans première clôture n’est jamais compté ; base = marge réelle', async () => {
      await regler('FIN_TRAVAUX', null);
      const k = await nouveauCommercial('Fin des travaux');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const rouvert = await poserAffaire({ commercial: k, signeLe: '2026-04-02T09:00:00.000Z', totalHt: 10000, vendu: 10000, achats: 2500, statut: 'EN_COURS', premiereCloture: '2026-06-10', dateFin: '2026-07-30T00:00:00.000Z' });
      const ancienJour = await poserAffaire({ commercial: k, vendu: 3000, statut: 'TERMINE', dateFin: '2026-06-30T00:00:00.000Z' });
      const ancienInstant = await poserAffaire({ commercial: k, vendu: 6000, achats: 1000, statut: 'TERMINE', dateFin: '2026-06-30T22:30:00.000Z' });
      await poserAffaire({ commercial: k, signeLe: '2026-04-03T09:00:00.000Z', totalHt: 9000, statut: 'EN_COURS', dateFin: '2026-06-15T00:00:00.000Z' });
      const juin = await pour('2026-06', k);
      const resume = (l) => [l.chantierId, l.faitGenerateur, l.jourFaitGenerateur, l.nature, l.base];
      assert.deepEqual(juin.lignes.map(resume).sort(), [
        [rouvert.id, 'FIN_TRAVAUX', '2026-06-10', 'MARGE', 7500],
        [ancienJour.id, 'FIN_TRAVAUX', '2026-06-30', 'MARGE', 3000],
      ].sort());
      assert.equal(juin.lignes.find((l) => l.chantierId === rouvert.id).jourPlan, '2026-04-02', 'plan du jour de la signature');
      assert.equal(juin.montantDu, 1050, '10 % de 7 500 + 3 000');
      const juillet = await pour('2026-07', k);
      assert.deepEqual(juillet.lignes.map(resume), [[ancienInstant.id, 'FIN_TRAVAUX', '2026-07-01', 'MARGE', 5000]]);
      assert.equal(juillet.montantDu, 500);
    });

    // Q-I-6 A (« Terminée et factures payées ») et cadrage v2 B2 : « Date : jour du règlement qui solde la dernière facture, ou la
    // première clôture si elle est postérieure ». Écarte : la date du dernier règlement même avant la clôture (A en octobre) ; la date
    // du premier règlement (B en octobre) ; une affaire non close comptée (D) ; une affaire close sans facture comptée (E) ; une
    // facture en brouillon bloquante (F en novembre ou jamais) ; un reste dû toléré (C) ; base = vendu (A : 500,00 € au lieu de 400,00 €).
    test('fait générateur « paiement complet » : réglé avant la clôture, il compte au jour de la clôture ; réglé en deux fois, au jour du règlement qui solde ; ni un reste dû, ni une affaire non close, ni une affaire sans facture ne comptent ; une facture en brouillon est ignorée ; base = marge', async () => {
      await regler('PAIEMENT_COMPLET', null);
      const k = await nouveauCommercial('Paiement complet');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const a = await poserAffaire({ commercial: k, vendu: 5000, achats: 1000, statut: 'TERMINE', premiereCloture: '2026-11-03' });
      const fa = await poserFacture({ chantierId: a.id, jour: '2026-10-01', ht: 5000, ttc: 6000 });
      await poserReglement(fa, { jour: '2026-10-05', montant: 6000 });
      const b = await poserAffaire({ commercial: k, vendu: 2000, statut: 'TERMINE', premiereCloture: '2026-10-02' });
      const fb = await poserFacture({ chantierId: b.id, jour: '2026-10-01', ht: 2000, ttc: 2400 });
      await poserReglement(fb, { jour: '2026-10-10', montant: 1200 });
      await poserReglement(fb, { jour: '2026-11-04', montant: 1200 });
      const c = await poserAffaire({ commercial: k, vendu: 1000, statut: 'TERMINE', premiereCloture: '2026-10-02' });
      await poserReglement(await poserFacture({ chantierId: c.id, jour: '2026-10-01', ht: 1000, ttc: 1200 }), { jour: '2026-10-03', montant: 1000 });
      const d = await poserAffaire({ commercial: k, vendu: 1000, statut: 'EN_COURS' });
      await poserReglement(await poserFacture({ chantierId: d.id, jour: '2026-10-01', ht: 1000, ttc: 1200 }), { jour: '2026-10-03', montant: 1200 });
      await poserAffaire({ commercial: k, vendu: 1000, statut: 'TERMINE', premiereCloture: '2026-10-02' });
      const f = await poserAffaire({ commercial: k, vendu: 1000, statut: 'TERMINE', premiereCloture: '2026-10-02' });
      await poserReglement(await poserFacture({ chantierId: f.id, jour: '2026-10-01', ht: 1000, ttc: 1200 }), { jour: '2026-10-06', montant: 1200 });
      await poserFacture({ chantierId: f.id, jour: '2026-10-01', ht: 500, ttc: 600, statut: 'BROUILLON' });
      const resume = (l) => [l.chantierId, l.faitGenerateur, l.jourFaitGenerateur, l.nature, l.base];
      const octobre = await pour('2026-10', k);
      assert.deepEqual(octobre.lignes.map(resume), [[f.id, 'PAIEMENT_COMPLET', '2026-10-06', 'MARGE', 1000]]);
      const novembre = await pour('2026-11', k);
      assert.deepEqual(novembre.lignes.map(resume).sort(), [[a.id, 'PAIEMENT_COMPLET', '2026-11-03', 'MARGE', 4000], [b.id, 'PAIEMENT_COMPLET', '2026-11-04', 'MARGE', 2000]].sort());
      assert.equal(novembre.montantDu, 600, '10 % de 4 000 + 2 000');
      assert.deepEqual((await pour('2026-12', k)).lignes, []);
    });

    // Cadrage v2 B2 : « Un règlement compte de sa date jusqu'à sa contre-passation » ; « posée une fois : une facture émise ou une
    // contre-passation postérieure ne la déplace pas (lecture retenue, R-I2-2) ». Écarte : la contre-passation ignorée (G compté au
    // 20-10, jour de la clôture) ; une date recalculée sur l'état actuel des règlements (H déplacé au 06-11).
    test('paiement complet et contre-passation : un règlement contre-passé avant que le paiement soit complet ne compte plus et le retarde au règlement suivant ; contre-passé après, il ne déplace pas la date déjà atteinte', async () => {
      await regler('PAIEMENT_COMPLET', null);
      const k = await nouveauCommercial('Contre-passation');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const g = await poserAffaire({ commercial: k, vendu: 1000, statut: 'TERMINE', premiereCloture: '2026-10-20' });
      const fg = await poserFacture({ chantierId: g.id, jour: '2026-10-01', ht: 1000, ttc: 1200 });
      await poserReglement(fg, { jour: '2026-10-10', montant: 1200, contrePasseLe: '2026-10-15T08:00:00.000Z' });
      await poserReglement(fg, { jour: '2026-11-06', montant: 1200 });
      const h = await poserAffaire({ commercial: k, vendu: 1000, statut: 'TERMINE', premiereCloture: '2026-10-02' });
      const fh = await poserFacture({ chantierId: h.id, jour: '2026-10-01', ht: 1000, ttc: 1200 });
      await poserReglement(fh, { jour: '2026-10-10', montant: 1200, contrePasseLe: '2026-10-15T08:00:00.000Z' });
      await poserReglement(fh, { jour: '2026-11-06', montant: 1200 });
      assert.deepEqual((await pour('2026-10', k)).lignes.map((l) => [l.chantierId, l.jourFaitGenerateur]), [[h.id, '2026-10-10']]);
      assert.deepEqual((await pour('2026-11', k)).lignes.map((l) => [l.chantierId, l.jourFaitGenerateur]), [[g.id, '2026-11-06']]);
    });

    // Cadrage v2 B2 : « au moins une facture émise dont le total n'est pas couvert en totalité par ses avoirs (total ou partiels ;
    // A3, #524) ; reste dû nul sur toutes les factures émises » ; Q-I-18 A pour la base. Écarte : une facture annulée par son avoir
    // tenue pour soldée (I compté le 05-10) ; un avoir partiel oublié dans le reste dû (J jamais complet) ; l'avoir partiel non déduit
    // de la base (J : 900 au lieu de 700) ; l'avoir d'annulation déduit de la base (I : 0 au lieu de 800).
    test('paiement complet et avoirs : une facture entièrement couverte par son avoir d’annulation n’ouvre pas le paiement complet, qui attend une facture non couverte et réglée ; un avoir partiel réduit le reste dû et la base', async () => {
      await regler('PAIEMENT_COMPLET', null);
      const k = await nouveauCommercial('Paiement et avoirs');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const i = await poserAffaire({ commercial: k, vendu: 800, statut: 'TERMINE', premiereCloture: '2026-10-02' });
      const annulee = await poserFacture({ chantierId: i.id, jour: '2026-10-01', ht: 1000, ttc: 1200, statut: 'ANNULEE' });
      await poserAvoir(annulee, { jour: '2026-10-05', ht: 1000, ttc: 1200, annulation: true });
      const refaite = await poserFacture({ chantierId: i.id, jour: '2026-11-02', ht: 800, ttc: 960 });
      await poserReglement(refaite, { jour: '2026-11-09', montant: 960 });
      const j = await poserAffaire({ commercial: k, vendu: 1000, achats: 100, statut: 'TERMINE', premiereCloture: '2026-10-02' });
      const fj = await poserFacture({ chantierId: j.id, jour: '2026-10-01', ht: 1000, ttc: 1200 });
      await poserAvoir(fj, { jour: '2026-10-12', ht: 200, ttc: 240 });
      await poserReglement(fj, { jour: '2026-10-14', montant: 960 });
      const resume = (l) => [l.chantierId, l.jourFaitGenerateur, l.base, l.avoirsPartielsHt, l.chiffreAffaires];
      const octobre = await pour('2026-10', k);
      assert.deepEqual(octobre.lignes.map(resume), [[j.id, '2026-10-14', 700, 200, 800]]);
      assert.equal(octobre.montantDu, 70);
      const novembre = await pour('2026-11', k);
      assert.deepEqual(novembre.lignes.map(resume), [[i.id, '2026-11-09', 800, 0, 800]]);
      assert.equal(novembre.montantDu, 80);
    });

    // Cadrage v2 B2 (M13) : « factures prises en compte : celles du chantier, de l'intervention issue du même devis et des suites dont
    // les coûts entrent dans sa marge (coutsSuites.ts), et non celles des autres interventions de l'affaire ». Écarte : le chantier
    // seul (complet le 05-10) ; sans les suites (complet le 20-10) ; toutes les interventions de l'affaire (jamais complet).
    test('paiement complet : les factures de l’intervention issue du même devis et des suites du chantier comptent, pas celles d’une autre intervention rattachée à l’affaire', async () => {
      await regler('PAIEMENT_COMPLET', null);
      const k = await nouveauCommercial('Paiement et interventions');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const l = await poserAffaire({ commercial: k, signeLe: '2026-09-01T09:00:00.000Z', totalHt: 1000, vendu: 1000, statut: 'TERMINE', premiereCloture: '2026-10-02' });
      const duDevis = await poserIntervention({ chantierId: l.id, devis: l.devis });
      const suite = await poserIntervention({ chantierId: l.id, initialeId: duDevis.id });
      const autre = await poserIntervention({ chantierId: l.id });
      await poserReglement(await poserFacture({ chantierId: l.id, jour: '2026-10-01', ht: 1000, ttc: 1200 }), { jour: '2026-10-05', montant: 1200 });
      await poserReglement(await poserFacture({ interventionId: duDevis.id, jour: '2026-10-03', ht: 500, ttc: 600 }), { jour: '2026-10-20', montant: 600 });
      await poserReglement(await poserFacture({ interventionId: suite.id, jour: '2026-10-04', ht: 250, ttc: 300 }), { jour: '2026-11-05', montant: 300 });
      await poserFacture({ interventionId: autre.id, jour: '2026-10-06', ht: 750, ttc: 900 });
      assert.deepEqual((await pour('2026-10', k)).lignes, []);
      assert.deepEqual((await pour('2026-11', k)).lignes.map((x) => [x.chantierId, x.faitGenerateur, x.jourFaitGenerateur, x.base]), [[l.id, 'PAIEMENT_COMPLET', '2026-11-05', 1000]]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Base nette, affaires écartées
    // ------------------------------------------------------------------------------------------------------------------

    // Q-I-18 A (« avoirs partiels seulement ») et cadrage v1 § 3.5 : « moins le HT des avoirs partiels émis sur les factures du
    // chantier ; un avoir d'annulation n'est pas déduit » ; M10 : objectif de CA sur la base nette. Devis signé 10 000,00 € HT ;
    // avoir partiel émis 1 500,00 € HT (1 800,00 € TTC) ; avoir partiel en brouillon 700,00 € HT ; facture de 4 000,00 € HT annulée
    // par son avoir. Base nette 8 500,00 € → 850,00 €, objectif de CA (9 000,00 €) non atteint. Écarte : tous les avoirs déduits
    // (4 500 → 450,00 €) ; le TTC (8 200 → 820,00 €) ; le brouillon déduit (7 800 → 780,00 €) ; aucun avoir déduit (10 000 → 1 000,00 €
    // et prime de 400,00 €, soit 1 400,00 €) ; l'objectif de CA lu sur le brut (prime de 400,00 €, soit 1 250,00 €).
    test('base nette des avoirs (Q-I-18) : moins le HT des avoirs partiels émis sur les factures du chantier ; ni l’avoir d’annulation ni l’avoir partiel en brouillon ne sont déduits ; l’objectif de CA se lit sur le CA net', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Avoirs');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10), objectifCaMensuel: 9000, primeObjectifCa: 400 }]]);
      const m = await poserAffaire({ commercial: k, signeLe: '2026-07-08T09:00:00.000Z', totalHt: 10000 });
      const f1 = await poserFacture({ chantierId: m.id, jour: '2026-07-15', ht: 6000, ttc: 7200 });
      const avoirPartiel = await poserAvoir(f1, { jour: '2026-07-20', ht: 1500, ttc: 1800 });
      await poserAvoir(f1, { jour: '2026-07-21', ht: 700, ttc: 840, statut: 'BROUILLON' });
      const f2 = await poserFacture({ chantierId: m.id, jour: '2026-07-16', ht: 4000, ttc: 4800, statut: 'ANNULEE' });
      await poserAvoir(f2, { jour: '2026-07-17', ht: 4000, ttc: 4800, annulation: true });
      const juillet = await pour('2026-07', k);
      assert.deepEqual(juillet.lignes.map((l) => [l.chantierId, l.nature, l.base, l.avoirsPartielsHt, l.chiffreAffaires, l.montantIndicatif]), [[m.id, 'CA', 8500, 1500, 8500, 850]]);
      // Détail de la base (I-2b-1, cadrage d'I-2b v3 § 2.5, R-1100-2 a) : le seul avoir partiel émis, avec son numéro, son jour,
      // son HT (1 500,00 €, et non son TTC de 1 800,00 €) et sa facture d'origine, émise sur le chantier ; ni le brouillon ni
      // l'avoir d'annulation.
      assert.deepEqual(juillet.lignes[0].detailBase, {
        vendu: 10000, depenses: null, marge: null,
        avoirs: [{ numero: await numeroFacture(avoirPartiel.id), jour: '2026-07-20', totalHt: 1500, factureOrigine: await numeroFacture(f1.id), origine: 'CHANTIER' }],
      });
      assert.deepEqual(juillet.totaux, { baseStandard: 8500, baseReduite: 0, chiffreAffaires: 8500, poidsStandard: 8500, poidsReduit: 0 });
      assert.deepEqual([juillet.objectifs.objectifCaMensuel, juillet.objectifs.caAtteint, juillet.objectifs.primeObjectifCa], [9000, false, 0]);
      assert.equal(juillet.montantDu, 850);
    });

    // Cadrage v2 M6 : « Affaire annulée : exclue (règle 5 adoptée) » ; v1 § 3.4 : « un devis converti en intervention ou en contrat
    // seul ne donne aucune commission ». Écarte : l'affaire annulée comptée (+ 300,00 €) ou listée sans montant ; le devis converti
    // en intervention seule compté (+ 500,00 €).
    test('affaires écartées : un chantier annulé n’est listé ni dans les lignes ni parmi les affaires sans montant, à la commande comme à la fin des travaux ; un devis signé converti en intervention seule ne donne aucune commission', async () => {
      const k = await nouveauCommercial('Annulée');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const annulee = await poserAffaire({ commercial: k, signeLe: '2026-08-04T09:00:00.000Z', totalHt: 3000, statut: 'ANNULE', premiereCloture: '2026-08-10', annuleLe: '2026-08-20T09:00:00.000Z' });
      const gardee = await poserAffaire({ commercial: k, signeLe: '2026-08-05T09:00:00.000Z', totalHt: 2000 });
      // Devis signé, converti en intervention seule (aucun chantier).
      const devisId = randomUUID(); const dossierId = randomUUID(); const interventionId = randomUUID(); const s = suffixe();
      await enReplica(
        [`INSERT INTO "Devis" ("id", "dossierId", "numero", "version", "clientId", "objet", "statut", "totalHt", "totalTva", "totalTtc", "commercialId", "updatedAt") VALUES ($1, $2, $3, 1, $4, 'TEST Devis intervention seule', 'ACCEPTE', 5000, 1000, 6000, $5, now())`, [devisId, dossierId, `TEST-D-${s}`, client.id, k.id]],
        [`INSERT INTO "DevisSignature" ("id", "devisId", "enregistreParId", "signataire", "empreinte", "signeLe") VALUES ($1, $2, $3, 'TEST Signataire', $4, '2026-08-06T09:00:00.000Z'::timestamp)`, [randomUUID(), devisId, secours.id, `empreinte-${s}`]],
        [`INSERT INTO "Intervention" ("id", "reference", "clientId", "titre", "updatedAt") VALUES ($1, $2, $3, 'TEST intervention seule', now())`, [interventionId, `TEST-I-${s}`, client.id]],
        [`INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang") VALUES ($1, $2, $3, 'INTERVENTION', $4, 1)`, [randomUUID(), devisId, dossierId, interventionId]],
      );
      await regler('COMMANDE', null);
      const commande = await pour('2026-08', k);
      assert.deepEqual(commande.lignes.map((l) => l.chantierId), [gardee.id]);
      assert.deepEqual(commande.sansMontant, []);
      assert.equal(commande.montantDu, 200);
      await regler('FIN_TRAVAUX', null);
      const fin = await pour('2026-08', k);
      assert.deepEqual([fin.lignes, fin.sansMontant, fin.montantDu], [[], [], 0], `l’affaire annulée ${annulee.id}, close le 10-08, n’est pas comptée`);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Plan appliqué (Q-I-2 B, Q-I-17 A, M14)
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage v1 § 3.6 : « attribution du commercial en vigueur au jour de la signature du devis (chantier sans devis : jour de sa
    // création), et version de ce plan en vigueur ce jour-là ; sans plan ce jour-là, attribution et version en vigueur au jour du fait
    // générateur ; sans plan non plus : affaire listée « sans plan », hors des totaux et des objectifs » ; v2 M14 : un retrait en
    // vigueur au jour de la signature vaut « sans plan ce jour-là ». P1 : 5 % ; P2 : 9 % ; marge 10 000,00 €. Écarte : le plan du fait
    // générateur toujours (a et d : 900,00 € au lieu de 500,00 €) ; aucune commission sans plan à la signature (b et c : 0 au lieu de
    // 900,00 €, lecture stricte de Q-I-2 B) ; le retrait ignoré (c : P1, 500,00 €) ; l'affaire sans plan comptée dans le CA des
    // objectifs (f : prime de 100,00 €) ; le commercial d'une affaire sans aucune attribution omis des comptes calculés (g ; M3).
    test('plan appliqué : celui de la signature, même si un autre est en vigueur au fait générateur ; sans plan à la signature (aucune attribution, ou un retrait), celui du fait générateur ; chantier sans devis : jour de sa création ; sans plan à l’un ni à l’autre : affaire « sans plan », hors des totaux et des objectifs', async () => {
      await regler('FIN_TRAVAUX', null);
      const p1 = await planDe(null, [['2026-01-01', { baremeStandard: PLAT(5) }]]);
      const p2 = await planDe(null, [['2026-01-01', { baremeStandard: PLAT(9) }]]);
      const p3 = await planDe(null, [['2026-01-01', { baremeStandard: PLAT(9), objectifCaMensuel: 5000, primeObjectifCa: 100 }]]);
      const affaire = (k, extra = {}) => poserAffaire({ commercial: k, signeLe: '2026-08-05T09:00:00.000Z', totalHt: 10000, vendu: 10000, statut: 'TERMINE', premiereCloture: '2026-09-12', ...extra });
      const cas = {};
      cas.a = await nouveauCommercial('Plan a');
      await poserAttribution(cas.a.id, p1.id, '2026-01-01'); await poserAttribution(cas.a.id, p2.id, '2026-08-10');
      cas.b = await nouveauCommercial('Plan b');
      await poserAttribution(cas.b.id, p2.id, '2026-08-20');
      cas.c = await nouveauCommercial('Plan c');
      await poserAttribution(cas.c.id, p1.id, '2026-01-01'); await poserAttribution(cas.c.id, null, '2026-08-01'); await poserAttribution(cas.c.id, p2.id, '2026-08-20');
      cas.d = await nouveauCommercial('Plan d');
      await poserAttribution(cas.d.id, p1.id, '2026-01-01'); await poserAttribution(cas.d.id, p2.id, '2026-08-10');
      cas.e = await nouveauCommercial('Plan e');
      await poserAttribution(cas.e.id, p2.id, '2026-10-01');
      cas.f = await nouveauCommercial('Plan f');
      await poserAttribution(cas.f.id, p3.id, '2026-01-01'); await poserAttribution(cas.f.id, null, '2026-08-01'); await poserAttribution(cas.f.id, p3.id, '2026-09-01'); await poserAttribution(cas.f.id, null, '2026-09-05');
      // g : commercial d'une affaire, sans aucune attribution (M3 : compte calculé quand même, affaire « sans plan »).
      cas.g = await nouveauCommercial('Plan g');
      const affaires = {};
      for (const cle of ['a', 'b', 'c', 'e', 'f', 'g']) affaires[cle] = await affaire(cas[cle]);
      affaires.d = await poserAffaire({ commercial: cas.d, vendu: 10000, statut: 'TERMINE', premiereCloture: '2026-09-12', creeLe: '2026-08-05T08:00:00.000Z' });
      const lecture = await calcul('2026-09');
      const attendus = { a: [p1, 500, '2026-08-05'], b: [p2, 900, '2026-08-05'], c: [p2, 900, '2026-08-05'], d: [p1, 500, '2026-08-05'] };
      for (const [cle, [plan, montant, jourPlan]] of Object.entries(attendus)) {
        const ligne = duCommercial(lecture, cas[cle]);
        assert.deepEqual(ligne.lignes.map((l) => [l.chantierId, l.jourPlan, l.version.id, l.version.plan, l.montantIndicatif]), [[affaires[cle].id, jourPlan, plan.versions[0], { id: plan.id, nom: plan.nom }, montant]], `cas ${cle}`);
        assert.equal(ligne.montantDu, montant, `cas ${cle}`);
      }
      for (const cle of ['e', 'f', 'g']) {
        const ligne = duCommercial(lecture, cas[cle]);
        assert.ok(ligne, `cas ${cle} : compte calculé`);
        assert.deepEqual(ligne.lignes, [], `cas ${cle} : aucune ligne comptée`);
        assert.deepEqual(ligne.sansMontant.map((l) => [l.chantierId, l.motif, l.base, l.nature]), [[affaires[cle].id, 'SANS_PLAN', 10000, 'MARGE']], `cas ${cle}`);
        assert.ok(!('montantIndicatif' in ligne.sansMontant[0]), `cas ${cle} : aucun montant sur l’affaire sans plan`);
        assert.deepEqual([ligne.totaux, ligne.commission, ligne.montantDu], [{ baseStandard: 0, baseReduite: 0, chiffreAffaires: 0, poidsStandard: 0, poidsReduit: 0 }, 0, 0], `cas ${cle}`);
        assert.equal(ligne.sansMontant[0].montantParDifference, null, `cas ${cle} : sans plan, aucun montant par différence (R-1096-3 ne vaut qu'après la date de fin du contrat)`);
      }
      for (const cle of ['e', 'g']) assert.equal(duCommercial(lecture, cas[cle]).objectifs.version, null, `cas ${cle} : aucun plan le 01-09`);
      const f = duCommercial(lecture, cas.f);
      assert.equal(f.objectifs.version?.id, p3.versions[0], 'cas f : plan P3 en vigueur le 01-09');
      assert.deepEqual([f.objectifs.caAtteint, f.objectifs.primeObjectifCa], [false, 0], 'cas f : l’affaire sans plan n’entre pas dans le CA des objectifs');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Barème du mois (Q-I-14 A ; M8 ; B1)
    // ------------------------------------------------------------------------------------------------------------------

    // Q-I-14 A : « chaque barème s'applique au total du mois du commercial, puis chaque version prend sa part au prorata de ses
    // affaires ; deux barèmes identiques donnent ce qu'aurait donné un seul (exemple de l'avis : 900,00 €) ». Affaires de 10 000,00 €
    // (version 1) et 5 000,00 € (version 2) ; S = 15 000. Barème 5 % jusqu'à 10 000 puis 8 % : 500 + 400 = 900,00 € ; parts
    // 900 × 10/15 = 600,00 € et 900 × 5/15 = 300,00 €. Écarte : chaque version sur ses seules affaires (500 + 250 = 750,00 €).
    // Seconde paire : version 2 à 6 % puis 10 % : sur S, 600 + 500 = 1 100,00 € ; parts 600,00 € et 1 100 × 5/15 = 366,666… € ;
    // total 966,666… → 966,67 €. Écarte : versions séparées (500 + 300 = 800,00 €) ; le seul barème de la version 1 (900,00 €) ou
    // de la version 2 (1 100,00 €) sur tout le mois.
    test('changement de version dans le mois (Q-I-14) : chaque barème s’applique au total du mois puis se répartit au prorata des affaires de chaque version ; deux barèmes identiques donnent 900,00 € (et non 750,00 €) ; deux barèmes différents donnent 966,67 €', async () => {
      await regler('COMMANDE', null);
      const identiques = await nouveauCommercial('Versions identiques');
      const p = await planDe(identiques, [['2026-01-01', { baremeStandard: PROGRESSIF }], ['2026-03-10', { baremeStandard: PROGRESSIF }]]);
      const a1 = await poserAffaire({ commercial: identiques, signeLe: '2026-03-05T09:00:00.000Z', totalHt: 10000 });
      const a2 = await poserAffaire({ commercial: identiques, signeLe: '2026-03-15T09:00:00.000Z', totalHt: 5000 });
      const differents = await nouveauCommercial('Versions différentes');
      const q = await planDe(differents, [['2026-01-01', { baremeStandard: PROGRESSIF }], ['2026-03-10', { baremeStandard: [{ plafond: 10000, taux: 6 }, { plafond: null, taux: 10 }] }]]);
      const b1 = await poserAffaire({ commercial: differents, signeLe: '2026-03-05T09:00:00.000Z', totalHt: 10000 });
      const b2 = await poserAffaire({ commercial: differents, signeLe: '2026-03-15T09:00:00.000Z', totalHt: 5000 });
      const lecture = await calcul('2026-03');
      const i = duCommercial(lecture, identiques);
      assert.deepEqual(i.lignes.map((l) => [l.chantierId, l.version.id, l.montantIndicatif]).sort(), [[a1.id, p.versions[0], 600], [a2.id, p.versions[1], 300]].sort());
      assert.deepEqual(i.versions.map((v) => [v.version.id, v.baseStandard, v.baremeStandardDuTotal, v.part]).sort(), [[p.versions[0], 10000, 900, 600], [p.versions[1], 5000, 900, 300]].sort());
      assert.deepEqual([i.totaux.baseStandard, i.commission, i.montantDu], [15000, 900, 900]);
      const d = duCommercial(lecture, differents);
      const partV1 = d.lignes.find((l) => l.chantierId === b1.id);
      const partV2 = d.lignes.find((l) => l.chantierId === b2.id);
      assert.deepEqual([partV1.version.id, partV1.montantIndicatif], [q.versions[0], 600]);
      assert.equal(partV2.version.id, q.versions[1]);
      proche(partV2.montantIndicatif, 1100 * 5000 / 15000, 'part de la version 2, non arrondie');
      assert.deepEqual(d.versions.map((v) => [v.version.id, v.baremeStandardDuTotal]).sort(), [[q.versions[0], 900], [q.versions[1], 1100]].sort());
      proche(d.commission, 600 + 1100 * 5000 / 15000, 'commission exacte');
      assert.equal(d.montantDu, 966.67);
    });

    // Réponse de Nelson du 28-12-2026 à R-1096-1 (« Prorata des affaires positives » : « Chaque plan prend sa part au prorata de ses
    // seules affaires positives ») et cadrage v1 § 3.8 (« S ≤ 0 ou R ≤ 0 : barème nul »). Marges 12 000,00 € et − 2 000,00 € : S = 10 000
    // (la perte réduit la base du mois), barème 500,00 € ; P = 12 000 (bases positives) ; parts 500 × 12 000 / 12 000 = 500,00 € et
    // 0,00 € pour la perte. Écarte : la règle d'avant R-1096-1, part négative de la perte (600,00 € et − 100,00 €, même total) ; un
    // barème par affaire en ignorant la perte, ou la perte retirée de S (12 000 → 660,00 €). Second commercial : − 2 000 + 500 =
    // − 1 500 ≤ 0 → 0 ; écarte un barème appliqué à la seule affaire bénéficiaire (25,00 €).
    test('base négative (R-1096-1) : une affaire en perte réduit la base du mois mais ne prend aucune part (500,00 € et 0,00 €, soit 500,00 €, et non 600,00 € et − 100,00 €) ; une base totale négative ne donne aucune commission', async () => {
      await regler('FIN_TRAVAUX', null);
      const k = await nouveauCommercial('Perte');
      const plan = await planDe(k, [['2026-01-01', { baremeStandard: PROGRESSIF }]]);
      const gain = await poserAffaire({ commercial: k, vendu: 12000, statut: 'TERMINE', premiereCloture: '2026-04-10' });
      const perte = await poserAffaire({ commercial: k, vendu: 1000, achats: 3000, statut: 'TERMINE', premiereCloture: '2026-04-12' });
      const avril = await pour('2026-04', k);
      assert.deepEqual(avril.lignes.map((l) => [l.chantierId, l.base, l.montantIndicatif]).sort(), [[gain.id, 12000, 500], [perte.id, -2000, 0]].sort());
      assert.deepEqual(avril.versions.map((v) => [v.version.id, v.baseStandard, v.baremeStandardDuTotal, v.part]), [[plan.versions[0], 10000, 500, 500]]);
      assert.deepEqual([avril.totaux.baseStandard, avril.commission, avril.montantDu], [10000, 500, 500]);
      const n = await nouveauCommercial('Perte totale');
      await planDe(n, [['2026-01-01', { baremeStandard: PROGRESSIF }]]);
      await poserAffaire({ commercial: n, vendu: 1000, achats: 3000, statut: 'TERMINE', premiereCloture: '2026-04-10' });
      await poserAffaire({ commercial: n, vendu: 500, statut: 'TERMINE', premiereCloture: '2026-04-11' });
      const negatif = await pour('2026-04', n);
      assert.deepEqual(negatif.lignes.map((l) => l.montantIndicatif), [0, 0]);
      assert.deepEqual([negatif.totaux.baseStandard, negatif.commission, negatif.montantDu], [-1500, 0, 0]);
    });

    // Réponse de Nelson du 28-12-2026 à R-1096-1 (« Prorata des affaires positives ») ; exemple A5 de l'avis de l'expert-comptable
    // sur #1096. Version 1 : 5 % jusqu'à 10 000,00 € puis 8 % ; version 2 (effet le 10-05) : 2 %. Affaire en perte de − 6 000,00 €
    // (version 1, créée le 05-05) et affaire de 10 000,00 € (version 2, créée le 15-05), closes en mai : S = 4 000. Barème de la
    // version 1 sur S : 200,00 € ; de la version 2 : 80,00 €. P = 10 000 : part de l'affaire positive 80 × 10 000 / 10 000 = 80,00 € ;
    // part de la perte 0,00 € ; commission 80,00 €. Écarte : la règle d'avant R-1096-1, parts sur S et part négative de la perte
    // (200 × (− 6 000) / 4 000 + 80 × 10 000 / 4 000 = − 300 + 200 = − 100,00 €, dû négatif) ; les parts divisées par S sans la perte
    // (80 × 10 000 / 4 000 = 200,00 €) ; chaque version sur ses seules affaires (0 + 2 % × 10 000 = 200,00 €) ; les barèmes appliqués
    // aux seules bases positives (P = 10 000 : 200,00 €). Il ne sépare pas les bases nettes de version ramenées à zéro (version 1 à 0,
    // version 2 à 10 000 : 80,00 € aussi) : le test suivant les sépare.
    test('changement de version et affaire en perte (R-1096-1, exemple A5 de l’expert-comptable) : barèmes différents, perte de 6 000,00 € sous la version 1 et affaire de 10 000,00 € sous la version 2 : 80,00 €, et non − 100,00 €', async () => {
      await regler('FIN_TRAVAUX', null);
      const k = await nouveauCommercial('Exemple A5');
      const plan = await planDe(k, [['2026-01-01', { baremeStandard: PROGRESSIF }], ['2026-05-10', { baremeStandard: PLAT(2) }]]);
      const perte = await poserAffaire({ commercial: k, vendu: 1000, achats: 7000, statut: 'TERMINE', premiereCloture: '2026-05-20', creeLe: '2026-05-05T09:00:00.000Z' });
      const gain = await poserAffaire({ commercial: k, vendu: 10000, statut: 'TERMINE', premiereCloture: '2026-05-21', creeLe: '2026-05-15T09:00:00.000Z' });
      const mai = await pour('2026-05', k);
      assert.deepEqual(mai.lignes.map((l) => [l.chantierId, l.version.id, l.base, l.montantIndicatif]).sort(), [[perte.id, plan.versions[0], -6000, 0], [gain.id, plan.versions[1], 10000, 80]].sort());
      assert.deepEqual(mai.versions.map((v) => [v.version.id, v.baseStandard, v.baremeStandardDuTotal, v.part]).sort(), [[plan.versions[0], -6000, 200, 0], [plan.versions[1], 10000, 80, 80]].sort());
      assert.deepEqual([mai.totaux.baseStandard, mai.commission, mai.montantDu], [4000, 80, 80]);
    });

    // R-1096-1 : « au prorata de ses seules affaires positives », et non des bases nettes de version ramenées à zéro. Version 1
    // (5 % jusqu'à 10 000,00 € puis 8 %) : affaire de 6 000,00 € et perte de − 2 000,00 € ; version 2 (effet le 10-06, 2 %) : affaire
    // de 4 000,00 €. S = 8 000 ; barèmes du total : 400,00 € (version 1) et 160,00 € (version 2) ; P = 6 000 + 4 000 = 10 000. Parts :
    // 400 × 6 000 / 10 000 = 240,00 €, 0,00 € pour la perte, 160 × 4 000 / 10 000 = 64,00 € ; commission (400 × 6 000 + 160 × 4 000)
    // / 10 000 = 304,00 €. Écarte : les bases nettes de version (4 000 et 4 000, poids 8 000 : 200 + 80 = 280,00 €, part de la version 1
    // 200,00 €) ; la règle d'avant R-1096-1, parts sur S et part négative (300 − 100 + 80 = 280,00 €) ; les parts divisées par S sans la
    // perte (300 + 80 = 380,00 €) ; la part négative gardée, divisée par P (240 − 80 + 64 = 224,00 €) ; les barèmes appliqués à P
    // (500 × 0,6 + 200 × 0,4 = 380,00 €) ; chaque version sur ses seules affaires positives (300 + 80 = 380,00 €).
    test('affaires positives et non bases nettes de version (R-1096-1) : une version mêle une affaire de 6 000,00 € et une perte de 2 000,00 €, l’autre une affaire de 4 000,00 €, barèmes différents : 304,00 € (240,00 € + 0,00 € + 64,00 €), et non 280,00 €', async () => {
      await regler('FIN_TRAVAUX', null);
      const k = await nouveauCommercial('Affaires positives');
      const plan = await planDe(k, [['2026-01-01', { baremeStandard: PROGRESSIF }], ['2026-06-10', { baremeStandard: PLAT(2) }]]);
      const gain1 = await poserAffaire({ commercial: k, vendu: 6000, statut: 'TERMINE', premiereCloture: '2026-06-20', creeLe: '2026-06-03T09:00:00.000Z' });
      const perte = await poserAffaire({ commercial: k, vendu: 1000, achats: 3000, statut: 'TERMINE', premiereCloture: '2026-06-21', creeLe: '2026-06-04T09:00:00.000Z' });
      const gain2 = await poserAffaire({ commercial: k, vendu: 4000, statut: 'TERMINE', premiereCloture: '2026-06-22', creeLe: '2026-06-15T09:00:00.000Z' });
      const juin = await pour('2026-06', k);
      assert.deepEqual(juin.lignes.map((l) => [l.chantierId, l.version.id, l.base, l.montantIndicatif]).sort(),
        [[gain1.id, plan.versions[0], 6000, 240], [perte.id, plan.versions[0], -2000, 0], [gain2.id, plan.versions[1], 4000, 64]].sort());
      assert.deepEqual(juin.versions.map((v) => [v.version.id, v.baseStandard, v.baremeStandardDuTotal, v.part]).sort(), [[plan.versions[0], 4000, 400, 240], [plan.versions[1], 4000, 160, 64]].sort());
      assert.deepEqual([juin.totaux.baseStandard, juin.commission, juin.montantDu], [8000, 304, 304]);
    });

    // R-1096-1 : « résultat inchangé quand les deux barèmes sont identiques ». Deux versions au même barème (5 % jusqu'à 10 000,00 €
    // puis 8 %, la seconde à effet le 10-07) : affaire de 12 000,00 € (version 1), perte de − 3 000,00 € et affaire de 6 000,00 €
    // (version 2). S = 15 000 ; barème du total : 500 + 400 = 900,00 € pour chaque version ; P = 18 000. Parts : 900 × 12 / 18 =
    // 600,00 €, 0,00 € pour la perte, 900 × 6 / 18 = 300,00 € ; leur somme vaut le barème de S (900,00 €), comme pour un second
    // commercial au plan d'une seule version et aux mêmes affaires. Écarte : la règle d'avant R-1096-1, parts sur S (720,00 €,
    // − 180,00 €, 360,00 € ; parts de version 720,00 € et 180,00 €, même total) ; les bases nettes de version (12 000 et 3 000 : 720,00 €
    // et 180,00 €) ; les parts divisées par S sans la perte (720 + 360 = 1 080,00 €, plus que le barème du mois) ; les barèmes appliqués
    // à P (500 + 640 = 1 140,00 €) ; chaque version sur ses seules affaires (660 + 150 = 810,00 €).
    test('deux barèmes identiques et une affaire en perte (R-1096-1) : même résultat qu’un plan d’une seule version, 900,00 € (600,00 € + 0,00 € + 300,00 €) ; la somme des parts vaut le barème du total du mois', async () => {
      await regler('FIN_TRAVAUX', null);
      const affaires = async (k) => [
        await poserAffaire({ commercial: k, vendu: 12000, statut: 'TERMINE', premiereCloture: '2026-07-20', creeLe: '2026-07-03T09:00:00.000Z' }),
        await poserAffaire({ commercial: k, vendu: 1000, achats: 4000, statut: 'TERMINE', premiereCloture: '2026-07-21', creeLe: '2026-07-12T09:00:00.000Z' }),
        await poserAffaire({ commercial: k, vendu: 6000, statut: 'TERMINE', premiereCloture: '2026-07-22', creeLe: '2026-07-15T09:00:00.000Z' }),
      ];
      const deux = await nouveauCommercial('Barèmes identiques et perte');
      const p = await planDe(deux, [['2026-01-01', { baremeStandard: PROGRESSIF }], ['2026-07-10', { baremeStandard: PROGRESSIF }]]);
      const [a, perte, b] = await affaires(deux);
      const une = await nouveauCommercial('Une version et perte');
      const q = await planDe(une, [['2026-01-01', { baremeStandard: PROGRESSIF }]]);
      const [c, perteC, d] = await affaires(une);
      const lecture = await calcul('2026-07');
      const x = duCommercial(lecture, deux);
      assert.deepEqual(x.lignes.map((l) => [l.chantierId, l.version.id, l.base, l.montantIndicatif]).sort(),
        [[a.id, p.versions[0], 12000, 600], [perte.id, p.versions[1], -3000, 0], [b.id, p.versions[1], 6000, 300]].sort());
      assert.deepEqual(x.versions.map((v) => [v.version.id, v.baseStandard, v.baremeStandardDuTotal, v.part]).sort(), [[p.versions[0], 12000, 900, 600], [p.versions[1], 3000, 900, 300]].sort());
      assert.deepEqual([x.totaux.baseStandard, x.commission, x.montantDu], [15000, 900, 900]);
      const y = duCommercial(lecture, une);
      assert.deepEqual(y.lignes.map((l) => [l.chantierId, l.version.id, l.montantIndicatif]).sort(), [[c.id, q.versions[0], 600], [perteC.id, q.versions[0], 0], [d.id, q.versions[0], 300]].sort());
      assert.deepEqual(y.versions.map((v) => [v.version.id, v.baseStandard, v.baremeStandardDuTotal, v.part]), [[q.versions[0], 15000, 900, 900]]);
      assert.deepEqual([y.commission, y.montantDu], [x.commission, x.montantDu]);
    });

    // R-1096-1 et cadrage v1 § 3.8 (« S ≤ 0 ou R ≤ 0 : barème nul ») : un total du mois négatif ou nul ne donne ni commission ni part,
    // même à une affaire positive. Premier commercial, deux versions de barèmes différents (5 % jusqu'à 10 000,00 € puis 8 % ; 2 % à
    // effet le 10-08) : affaire de 2 000,00 € (version 1), perte de − 5 000,00 € et affaire de 1 000,00 € (version 2) : S = − 2 000
    // → 0,00 €. Second commercial : 3 000,00 € et − 3 000,00 € : S = 0 → 0,00 €. Écarte : les barèmes appliqués aux seules affaires
    // positives (P = 3 000 : 150 × 2 / 3 + 60 × 1 / 3 = 120,00 € ; second commercial 150,00 €) ; chaque version sur ses seules
    // affaires positives (100 + 20 = 120,00 €).
    test('base totale négative ou nulle (R-1096-1) : aucune commission et aucune part, même pour les affaires positives de chaque version (S = − 2 000,00 € puis S = 0,00 €)', async () => {
      await regler('FIN_TRAVAUX', null);
      const k = await nouveauCommercial('Total négatif deux versions');
      const plan = await planDe(k, [['2026-01-01', { baremeStandard: PROGRESSIF }], ['2026-08-10', { baremeStandard: PLAT(2) }]]);
      await poserAffaire({ commercial: k, vendu: 2000, statut: 'TERMINE', premiereCloture: '2026-08-20', creeLe: '2026-08-03T09:00:00.000Z' });
      await poserAffaire({ commercial: k, vendu: 1000, achats: 6000, statut: 'TERMINE', premiereCloture: '2026-08-21', creeLe: '2026-08-12T09:00:00.000Z' });
      await poserAffaire({ commercial: k, vendu: 1000, statut: 'TERMINE', premiereCloture: '2026-08-22', creeLe: '2026-08-15T09:00:00.000Z' });
      const n = await nouveauCommercial('Total nul');
      await planDe(n, [['2026-01-01', { baremeStandard: PROGRESSIF }]]);
      await poserAffaire({ commercial: n, vendu: 3000, statut: 'TERMINE', premiereCloture: '2026-08-20' });
      await poserAffaire({ commercial: n, vendu: 1000, achats: 4000, statut: 'TERMINE', premiereCloture: '2026-08-21' });
      const lecture = await calcul('2026-08');
      const negatif = duCommercial(lecture, k);
      assert.deepEqual(negatif.lignes.map((l) => [l.base, l.montantIndicatif]).sort(), [[2000, 0], [-5000, 0], [1000, 0]].sort());
      assert.deepEqual(negatif.versions.map((v) => [v.version.id, v.baseStandard, v.baremeStandardDuTotal, v.part]).sort(), [[plan.versions[0], 2000, 0, 0], [plan.versions[1], -4000, 0, 0]].sort());
      assert.deepEqual([negatif.totaux.baseStandard, negatif.commission, negatif.montantDu], [-2000, 0, 0]);
      const nul = duCommercial(lecture, n);
      assert.deepEqual(nul.lignes.map((l) => [l.base, l.montantIndicatif]).sort(), [[3000, 0], [-3000, 0]].sort());
      assert.deepEqual([nul.totaux.baseStandard, nul.commission, nul.montantDu], [0, 0, 0]);
    });

    // R-1096-1, lecture retenue (#1080, commentaire 8144149997 : « divisée par la somme des affaires positives du mois (par barème,
    // standard ou réduit) ») : P est la somme des bases positives du même barème ; chaque barème s'applique à son total (cadrage
    // v1 § 3.8). Une version : standard 5 % jusqu'à 10 000,00 € puis 8 %, réduit 1 % jusqu'à 2 000,00 € puis 3 %.
    // Standard : 8 000,00 € et perte de − 2 000,00 € (S = 6 000 → 300,00 €, P standard = 8 000) ; réduit : 5 000,00 € et perte de
    // − 1 000,00 € (R = 4 000 → 20 + 60 = 80,00 €, P réduit = 5 000). Parts 300,00 €, 0,00 €, 80,00 €, 0,00 € ; commission 380,00 €.
    // Écarte : un poids commun aux deux barèmes (P = 13 000 : 300 × 8 / 13 + 80 × 5 / 13 = 215,38 €) ; les parts divisées par S et R
    // sans les pertes (400 + 100 = 500,00 €) ; les barèmes appliqués aux bases positives (8 000 → 400,00 € et 5 000 → 110,00 €, soit
    // 510,00 €). Second commercial : standard 4 000,00 € (200,00 €) ; réduit 1 000,00 € et perte de − 1 500,00 € : R = − 500 ≤ 0,
    // barème réduit nul et aucune part, même pour l'affaire réduite positive ; commission 200,00 €. Écarte : le barème réduit
    // appliqué à la seule affaire positive (10,00 €, soit 210,00 €) ; un barème unique sur S + R (3 500 → 175,00 €).
    test('barème réduit et pertes (R-1096-1) : le poids de chaque barème est la somme de ses seules bases positives (300,00 € + 80,00 €, soit 380,00 €) ; une base réduite négative ne donne aucune part réduite, la part standard reste entière (200,00 €)', async () => {
      await regler('FIN_TRAVAUX', null);
      const reduitProgressif = [{ plafond: 2000, taux: 1 }, { plafond: null, taux: 3 }];
      const k = await nouveauCommercial('Réduit et pertes');
      const plan = await planDe(k, [['2026-01-01', { baremeStandard: PROGRESSIF, baremeReduit: reduitProgressif }]]);
      const s1 = await poserAffaire({ commercial: k, vendu: 8000, statut: 'TERMINE', premiereCloture: '2026-09-14' });
      const s2 = await poserAffaire({ commercial: k, vendu: 1000, achats: 3000, statut: 'TERMINE', premiereCloture: '2026-09-15' });
      const r1 = await poserAffaire({ commercial: k, vendu: 5000, statut: 'TERMINE', premiereCloture: '2026-09-16', baremeReduit: true });
      const r2 = await poserAffaire({ commercial: k, vendu: 1000, achats: 2000, statut: 'TERMINE', premiereCloture: '2026-09-17', baremeReduit: true });
      const n = await nouveauCommercial('Réduit négatif');
      await planDe(n, [['2026-01-01', { baremeStandard: PROGRESSIF, baremeReduit: reduitProgressif }]]);
      const t1 = await poserAffaire({ commercial: n, vendu: 4000, statut: 'TERMINE', premiereCloture: '2026-09-14' });
      const t2 = await poserAffaire({ commercial: n, vendu: 1000, statut: 'TERMINE', premiereCloture: '2026-09-15', baremeReduit: true });
      const t3 = await poserAffaire({ commercial: n, vendu: 500, achats: 2000, statut: 'TERMINE', premiereCloture: '2026-09-16', baremeReduit: true });
      const lecture = await calcul('2026-09');
      const x = duCommercial(lecture, k);
      assert.deepEqual(x.lignes.map((l) => [l.chantierId, l.bareme, l.base, l.montantIndicatif]).sort(),
        [[s1.id, 'STANDARD', 8000, 300], [s2.id, 'STANDARD', -2000, 0], [r1.id, 'REDUIT', 5000, 80], [r2.id, 'REDUIT', -1000, 0]].sort());
      assert.deepEqual(x.versions.map((v) => [v.version.id, v.baseStandard, v.baseReduite, v.baremeStandardDuTotal, v.baremeReduitDuTotal, v.part]), [[plan.versions[0], 6000, 4000, 300, 80, 380]]);
      assert.deepEqual([x.totaux.baseStandard, x.totaux.baseReduite, x.commission, x.montantDu], [6000, 4000, 380, 380]);
      // Poids rendus (I-2b-1, R-1100-1 : « poids de la répartition (somme des bases positives de chaque barème, P standard et P
      // réduit, et de chaque version) ») : 8 000 et 5 000. Écarte : les totaux S et R (6 000 et 4 000) ; un poids commun (13 000).
      assert.deepEqual([x.totaux.poidsStandard, x.totaux.poidsReduit], [8000, 5000]);
      assert.deepEqual(x.versions.map((v) => [v.poidsStandard, v.poidsReduit]), [[8000, 5000]]);
      const y = duCommercial(lecture, n);
      assert.deepEqual(y.lignes.map((l) => [l.chantierId, l.bareme, l.base, l.montantIndicatif]).sort(),
        [[t1.id, 'STANDARD', 4000, 200], [t2.id, 'REDUIT', 1000, 0], [t3.id, 'REDUIT', -1500, 0]].sort());
      assert.deepEqual([y.totaux.baseStandard, y.totaux.baseReduite, y.commission, y.montantDu], [4000, -500, 200, 200]);
      // Poids réduit : la seule base réduite positive (1 000), et non R (− 500) ni 0.
      assert.deepEqual([y.totaux.poidsStandard, y.totaux.poidsReduit], [4000, 1000]);
    });

    // Cadrage v1 § 3.8 : « base standard totale S et base réduite totale R (Chantier.baremeReduit) ; chaque version applique son
    // barème standard à S et son barème réduit à R ». S = 8 000 (5 %) → 400,00 € ; R = 4 000, barème réduit 1 % jusqu'à 2 000 puis
    // 3 % → 20 + 60 = 80,00 € ; total 480,00 €. Écarte : tout au barème standard (12 000 → 660,00 €) ; R au barème standard (200,00 €,
    // total 600,00 €) ; R au taux de la première tranche seule (40,00 €, total 440,00 €) ; le barème réduit sur S + R.
    test('barème réduit : la base réduite R prend le barème réduit de la version, la base standard S le barème standard, chacun progressif sur son total (400,00 € + 80,00 €)', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Barème réduit');
      const plan = await planDe(k, [['2026-01-01', { baremeStandard: PROGRESSIF, baremeReduit: [{ plafond: 2000, taux: 1 }, { plafond: null, taux: 3 }] }]]);
      const standard = await poserAffaire({ commercial: k, signeLe: '2026-02-03T09:00:00.000Z', totalHt: 8000 });
      const reduit = await poserAffaire({ commercial: k, signeLe: '2026-02-04T09:00:00.000Z', totalHt: 4000, baremeReduit: true });
      const fevrier = await pour('2026-02', k);
      assert.deepEqual(fevrier.lignes.map((l) => [l.chantierId, l.bareme, l.base, l.montantIndicatif]).sort(), [[standard.id, 'STANDARD', 8000, 400], [reduit.id, 'REDUIT', 4000, 80]].sort());
      // Poids de la répartition (I-2b-1, R-1100-1) : somme des bases positives de chaque barème, au total et par version ; le
      // poids réduit (4 000) ne se confond pas avec le poids standard (8 000) ni avec la somme des deux (12 000).
      assert.deepEqual(fevrier.totaux, { baseStandard: 8000, baseReduite: 4000, chiffreAffaires: 12000, poidsStandard: 8000, poidsReduit: 4000 });
      assert.deepEqual(fevrier.versions.map((v) => [v.version.id, v.baseStandard, v.baseReduite, v.poidsStandard, v.poidsReduit, v.baremeStandardDuTotal, v.baremeReduitDuTotal, v.part]), [[plan.versions[0], 8000, 4000, 8000, 4000, 400, 80, 480]]);
      assert.deepEqual([fevrier.commission, fevrier.montantDu], [480, 480]);
    });

    // B1 du cadrage (v2, M8) : « le montant dû est l'arrondi au centime (moitié vers le haut) du total exact du mois […] ; les parts
    // par version et par affaire sont indicatives, non arrondies ». Deux affaires de 100,05 € à 10 % : parts 10,005 € chacune, total
    // 20,01 €. Écarte : la somme des parts arrondies (10,01 + 10,01 = 20,02 €) ; la troncature ou l'arrondi au pair des parts
    // (20,00 €). Une affaire de 1 281,05 € à 10 % : 128,105 € → 128,11 €. Écarte : un calcul en nombres binaires (128,105 vaut
    // 128,10499… : 128,10 €), l'arrondi au pair ou la troncature (128,10 €). Barème à plafond décimal (point 3 de l'avis du
    // 27-12-2026, #1080 commentaire 8121940476 : « Calcul en décimal exact, et non sur les nombres JSON des plafonds » ; M11 :
    // commissionBaremeProgressif, en flottants, n'est pas réutilisé) :
    // 3 % jusqu'à 1 000,10 € puis 6 %, base 1 000,30 € : 30,003 + 0,012 = 30,015 € → 30,02 €. Écarte : le barème en nombres
    // binaires (30,014999… : 30,01 €).
    test('montant dû arrondi une seule fois, au centime, moitié vers le haut, sur le total exact du mois : deux parts de 10,005 € donnent 20,01 € (et non 20,02 €) ; 128,105 € donne 128,11 € (et non 128,10 €) ; un barème à plafond décimal donne 30,02 € (et non 30,01 €)', async () => {
      await regler('COMMANDE', null);
      const deux = await nouveauCommercial('Arrondi deux parts');
      await planDe(deux, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      await poserAffaire({ commercial: deux, signeLe: '2026-02-10T09:00:00.000Z', totalHt: '100.05' });
      await poserAffaire({ commercial: deux, signeLe: '2026-02-11T09:00:00.000Z', totalHt: '100.05' });
      const un = await nouveauCommercial('Arrondi demi-centime');
      await planDe(un, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      await poserAffaire({ commercial: un, signeLe: '2026-02-12T09:00:00.000Z', totalHt: '1281.05' });
      const plafondDecimal = await nouveauCommercial('Plafond décimal');
      await planDe(plafondDecimal, [['2026-01-01', { baremeStandard: [{ plafond: 1000.1, taux: 3 }, { plafond: null, taux: 6 }] }]]);
      await poserAffaire({ commercial: plafondDecimal, signeLe: '2026-02-13T09:00:00.000Z', totalHt: '1000.30' });
      const lecture = await calcul('2026-02');
      const d = duCommercial(lecture, deux);
      assert.deepEqual(d.lignes.map((l) => [l.base, l.montantIndicatif]), [[100.05, 10.005], [100.05, 10.005]], 'parts non arrondies');
      assert.deepEqual([d.commission, d.montantDu], [20.01, 20.01]);
      const u = duCommercial(lecture, un);
      assert.deepEqual([u.commission, u.montantDu], [128.105, 128.11]);
      const pd = duCommercial(lecture, plafondDecimal);
      assert.deepEqual([pd.commission, pd.montantDu], [30.015, 30.02]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Départ, objectifs et primes (Q-I-16 A, Q-I-20 A ; M5, M10)
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage v1 § 3.7 : « un fait générateur au plus tard le jour de fin du contrat compte ; après, l'affaire est listée sans
    // montant » ; v2 M5 : « sort de S, de R et des objectifs ; un mois dont le premier jour suit la date de fin n'a ni objectif ni
    // prime (suivi compris) » ; M3 : compte calculé actif ou non. Juin : A (4 000) et C (3 000, le jour de fin) comptent, S = 7 000
    // → 350,00 € ; B (5 000, le lendemain) sans montant ; CA 7 000 < 10 000 ; suivi 50,00 € ; dû 400,00 €. Écarte : B compté (S = 12 000
    // → 660,00 €, prime de CA 300,00 €, soit 1 010,00 €) ; C écarté (fin exclue : 200,00 € + 50,00 €) ; en juillet, une prime de
    // suivi payée après le départ (50,00 €).
    test('départ (Q-I-16) : une affaire dont le fait générateur suit la date de fin du contrat est listée sans montant, hors de S et des objectifs ; celle du jour de fin compte ; un mois qui commence après la date de fin n’a ni objectif ni prime, suivi compris', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Départ', { actif: false, dateFinContrat: new Date('2026-06-15T00:00:00.000Z') });
      await planDe(k, [['2026-01-01', { baremeStandard: PROGRESSIF, objectifCaMensuel: 10000, primeObjectifCa: 300, primeSuiviAdministratif: 50 }]]);
      const a = await poserAffaire({ commercial: k, signeLe: '2026-06-10T09:00:00.000Z', totalHt: 4000 });
      const c = await poserAffaire({ commercial: k, signeLe: '2026-06-15T09:00:00.000Z', totalHt: 3000 });
      const b = await poserAffaire({ commercial: k, signeLe: '2026-06-16T09:00:00.000Z', totalHt: 5000 });
      const d = await poserAffaire({ commercial: k, signeLe: '2026-07-02T09:00:00.000Z', totalHt: 1000 });
      await ok(marquer(k, '2026-06'));
      await ok(marquer(k, '2026-07'));
      const juin = await pour('2026-06', k);
      assert.deepEqual([juin.commercial.actif, juin.dateFinContrat], [false, '2026-06-15']);
      assert.deepEqual(chantiersDes(juin.lignes), [a.id, c.id].sort());
      assert.deepEqual(juin.sansMontant.map((l) => [l.chantierId, l.motif, l.base]), [[b.id, 'APRES_FIN_CONTRAT', 5000]]);
      assert.deepEqual([juin.totaux.baseStandard, juin.totaux.chiffreAffaires, juin.commission], [7000, 7000, 350]);
      assert.deepEqual([juin.objectifs.caAtteint, juin.objectifs.primeObjectifCa, juin.objectifs.suiviAdministratif, juin.objectifs.primeSuiviAdministratif], [false, 0, true, 50]);
      assert.equal(juin.montantDu, 400);
      // Montant par différence (I-2b-1 ; cadrage d'I-2b v3 § 2.5 ; R-1096-3, méthode de l'avis : « mois recalculé avec l'affaire,
      // moins le même mois sans elle ») : avec B, S = 12 000 → 500 + 160 = 660,00 €, CA 12 000 ≥ 10 000 → prime 300,00 €, suivi
      // 50,00 € : 1 010,00 € ; sans B : 400,00 € ; différence 610,00 €. Écarte : la commission seule (660 − 350 = 310,00 €) ; le
      // barème appliqué à la seule affaire (5 % de 5 000 = 250,00 €) ; une part au prorata (660 × 5 000 / 12 000 = 275,00 €).
      assert.equal(juin.sansMontant[0].montantParDifference, 610);
      const juillet = await pour('2026-07', k);
      assert.deepEqual(juillet.lignes, []);
      assert.deepEqual(juillet.sansMontant.map((l) => [l.chantierId, l.motif]), [[d.id, 'APRES_FIN_CONTRAT']]);
      // Juillet commence après la date de fin : ni objectif ni prime ; D seule, 5 % de 1 000 = 50,00 € moins 0.
      assert.equal(juillet.sansMontant[0].montantParDifference, 50);
      assert.deepEqual([juillet.objectifs.version, juillet.objectifs.primeSuiviAdministratif, juillet.montantDu], [null, 0, 0]);
    });

    // Q-I-20 A : « ceux du plan en vigueur le premier jour du mois de commission » ; cadrage v1 § 3.8 : « objectif de marge sans effet
    // quand la base est le CA ; prime de suivi si le mois est marqué ». Version 1 (01-01) : 5 % puis 8 %, objectif de CA 10 000,00 €
    // (prime 300,00 €), de marge 5 000,00 € (prime 200,00 €), suivi 50,00 € ; version 2 (10-05) : 4 %, objectif de CA 50 000,00 €
    // (prime 999,00 €), de marge 1,00 € (prime 888,00 €), suivi 77,00 €. Affaire de 12 000,00 € signée le 15-05 (version 2) :
    // 480,00 € ; objectifs de la version 1 : CA atteint (300,00 €), marge sans effet, suivi 50,00 € ; dû 830,00 €. Écarte : objectifs
    // du dernier jour (version 2 : 480 + 77 = 557,00 €) ; objectif de marge compté (1 030,00 €) ; barème de la version 1 pour
    // l'affaire (660 + 350 = 1 010,00 €).
    test('objectifs et primes (Q-I-20) : ceux de la version en vigueur le premier jour du mois, même si une autre version prend effet dans le mois ; objectif de marge sans effet quand le fait générateur est la commande ; prime de suivi du mois marqué', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Objectifs');
      const plan = await planDe(k, [
        ['2026-01-01', { baremeStandard: PROGRESSIF, objectifCaMensuel: 10000, primeObjectifCa: 300, objectifMargeMensuel: 5000, primeObjectifMarge: 200, primeSuiviAdministratif: 50 }],
        ['2026-05-10', { baremeStandard: PLAT(4), objectifCaMensuel: 50000, primeObjectifCa: 999, objectifMargeMensuel: 1, primeObjectifMarge: 888, primeSuiviAdministratif: 77 }],
      ]);
      await poserAffaire({ commercial: k, signeLe: '2026-05-15T09:00:00.000Z', totalHt: 12000 });
      await ok(marquer(k, '2026-05'));
      const mai = await pour('2026-05', k);
      assert.deepEqual(mai.lignes.map((l) => [l.version.id, l.montantIndicatif]), [[plan.versions[1], 480]]);
      assert.deepEqual(mai.objectifs, {
        version: { id: plan.versions[0], dateEffet: '2026-01-01', plan: { id: plan.id, nom: plan.nom } },
        objectifCaMensuel: 10000, caAtteint: true, primeObjectifCa: 300,
        objectifMargeMensuel: 5000, margeAtteinte: false, primeObjectifMarge: 0,
        suiviAdministratif: true, primeSuiviAdministratif: 50,
      });
      assert.deepEqual([mai.commission, mai.montantDu], [480, 830]);
    });

    // Cadrage v2 M10 : « Objectif de CA : sur la base nette […] en base marge (vendu) » ; v1 § 3.8 : objectif de marge sur S + R
    // (calcul.ts). A : vendu 12 000,00 €, achats 6 000,00 € → marge 6 000 (S) ; B (barème réduit) : vendu 2 000, achats 1 000 → 1 000
    // (R). Commission 300 + 20 = 320,00 € ; CA 14 000 ≥ 10 000 → 300,00 € ; marge 7 000 ≥ 6 500 → 200,00 € ; dû 820,00 €. Écarte :
    // l'objectif de CA lu sur la marge (7 000 < 10 000 : 520,00 €) ; l'objectif de marge lu sur S seul (6 000 < 6 500 : 620,00 €).
    // Second commercial : objectifs à 0 avec des primes : jamais atteints (comportement actuel, calcul.ts) ; écarte 0 ≥ 0 (+ 250,00 €).
    test('objectifs en fin des travaux : objectif de CA sur le vendu net (et non sur la marge), objectif de marge sur S + R ; un objectif nul n’est jamais atteint', async () => {
      await regler('FIN_TRAVAUX', null);
      const k = await nouveauCommercial('Objectifs marge');
      await planDe(k, [['2026-01-01', { baremeStandard: PROGRESSIF, baremeReduit: PLAT(2), objectifCaMensuel: 10000, primeObjectifCa: 300, objectifMargeMensuel: 6500, primeObjectifMarge: 200 }]]);
      const standard = await poserAffaire({ commercial: k, vendu: 12000, achats: 6000, statut: 'TERMINE', premiereCloture: '2026-04-08' });
      const reduite = await poserAffaire({ commercial: k, vendu: 2000, achats: 1000, statut: 'TERMINE', premiereCloture: '2026-04-09', baremeReduit: true });
      const avril = await pour('2026-04', k);
      // Poids de la répartition (I-2b-1, R-1100-1) : somme des bases positives de chaque barème (6 000 et 1 000, et non 7 000).
      assert.deepEqual(avril.totaux, { baseStandard: 6000, baseReduite: 1000, chiffreAffaires: 14000, poidsStandard: 6000, poidsReduit: 1000 });
      // Détail d'une base marge (I-2b-1, cadrage d'I-2b v3 § 2.5) : vendu du chantier, dépenses par poste (achats en matériel,
      // aucune heure), marge commerciale réelle ; aucun avoir.
      const detail = (chantier) => avril.lignes.find((l) => l.chantierId === chantier.id).detailBase;
      assert.deepEqual(detail(standard), { vendu: 12000, avoirs: [], depenses: { materielReel: 6000, mainOeuvreReelle: 0, totalDepenses: 6000, heuresRealisees: 0 }, marge: 6000 });
      assert.deepEqual(detail(reduite), { vendu: 2000, avoirs: [], depenses: { materielReel: 1000, mainOeuvreReelle: 0, totalDepenses: 1000, heuresRealisees: 0 }, marge: 1000 });
      assert.deepEqual([avril.commission, avril.objectifs.caAtteint, avril.objectifs.primeObjectifCa, avril.objectifs.margeAtteinte, avril.objectifs.primeObjectifMarge, avril.montantDu], [320, true, 300, true, 200, 820]);
      const z = await nouveauCommercial('Objectifs nuls');
      await planDe(z, [['2026-01-01', { baremeStandard: PLAT(10), objectifCaMensuel: 0, primeObjectifCa: 100, objectifMargeMensuel: 0, primeObjectifMarge: 150 }]]);
      await poserAffaire({ commercial: z, vendu: 1000, statut: 'TERMINE', premiereCloture: '2026-04-08' });
      const nuls = await pour('2026-04', z);
      assert.deepEqual([nuls.objectifs.caAtteint, nuls.objectifs.margeAtteinte, nuls.montantDu], [false, false, 100]);
    });

    // Cadrage v1 § 3.8 (« prime de suivi si le mois est marqué (PrimeMensuelleCommercial) ») ; M9 : même clé que le mois de commission ;
    // M3 : titulaire d'une attribution calculé sans affaire. Coupure 20 : la clé 2026-07 désigne le mois du 21-06 au 20-07. Écarte :
    // une prime sans affaire ignorée ; une période retirée (false) encore payée ; la prime d'un autre mois.
    test('prime de suivi : le mois marqué (clé du mois de commission) ouvre la prime de la version du premier jour, même sans affaire ; une période non marquée ou retirée n’ouvre rien', async () => {
      await regler('COMMANDE', 20);
      const k = await nouveauCommercial('Suivi');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10), primeSuiviAdministratif: '45.50' }]]);
      await ok(marquer(k, '2026-07'));
      await ok(marquer(k, '2026-08'));
      await ok(marquer(k, '2026-08', false));
      const juillet = await pour('2026-07', k);
      assert.deepEqual([juillet.lignes, juillet.commission, juillet.objectifs.suiviAdministratif, juillet.objectifs.primeSuiviAdministratif, juillet.montantDu], [[], 0, true, 45.5, 45.5]);
      for (const mois of ['2026-06', '2026-08']) {
        const autre = await pour(mois, k);
        assert.deepEqual([autre.objectifs.suiviAdministratif, autre.objectifs.primeSuiviAdministratif, autre.montantDu], [false, 0, 0], mois);
      }
    });

    // Cadrage v1 § 3.4 : « fait générateur (réglage de la société ; vide : aucune commission et un avertissement dans la réponse) ».
    // Écarte : un calcul avec un fait générateur supposé ; un avertissement absent de la lecture du commercial.
    test('réglages vides : sans fait générateur, aucune commission n’est calculée et la réponse porte l’avertissement, pour l’administration comme pour le commercial ; les bornes suivent le jour de coupure réglé', async () => {
      const k = await nouveauCommercial('Réglages vides');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10), primeSuiviAdministratif: 30 }]]);
      await poserAffaire({ commercial: k, signeLe: '2026-05-12T09:00:00.000Z', totalHt: 1000, statut: 'TERMINE', premiereCloture: '2026-05-13' });
      await regler(null, null);
      const lecture = await calcul('2026-05');
      // Statut du mois (I-2b-1) : sans aucun arrêté, tout mois est ouvert.
      assert.deepEqual(lecture, { mois: '2026-05', premierJour: '2026-05-01', dernierJour: '2026-05-31', reglages: { faitGenerateur: null, jourCoupure: null }, statut: 'OUVERT', indicatif: true, mention: MENTION, transition: false, noteRegularisationNegative: NOTE_REGULARISATION_NEGATIVE, avertissements: [AVERTISSEMENT], commerciaux: [] });
      await horsDuPassageDeMinuit();
      const sienne = await ok(lireMesCommissions('2026-05', k.auth));
      // Sous-lot I-3c-1 : moisDuJour, mois de commission du jour (sans jour de coupure, le mois civil de la société).
      assert.deepEqual(sienne, { mois: '2026-05', premierJour: '2026-05-01', dernierJour: '2026-05-31', reglages: { faitGenerateur: null, jourCoupure: null }, statut: 'OUVERT', indicatif: true, mention: MENTION, transition: false, noteRegularisationNegative: NOTE_REGULARISATION_NEGATIVE, avertissements: [AVERTISSEMENT], moisDuJour: jourIso(0).slice(0, 7), commercial: null });
      await regler(null, 15);
      const coupe = await calcul('2026-05');
      assert.deepEqual([coupe.premierJour, coupe.dernierJour, coupe.avertissements, coupe.commerciaux], ['2026-04-16', '2026-05-15', [AVERTISSEMENT], []]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Chaîne réelle par l'API, dans le mois courant de la société
    // ------------------------------------------------------------------------------------------------------------------

    // Le même calcul sur des pièces écrites par l'API (devis créé, signé et converti ; clôture ; facture émise ; règlement) :
    // jour de la signature, de la première clôture et du règlement au jour de la société. Devis : 4 × 250,00 € HT = 1 000,00 € ;
    // achat de 250,00 € ; marge 750,00 €. Barème 10 % : commande 100,00 €, fin des travaux et paiement complet 75,00 €.
    test('chaîne réelle par l’API : devis signé et converti, clôture, facture émise puis réglée ; l’affaire compte au jour de la signature (commande), de la clôture (fin des travaux) puis du règlement qui solde (paiement complet), dans le mois courant', async () => {
      await horsDuPassageDeMinuit();
      const aujourdhui = jourIso(0);
      const mois = aujourdhui.slice(0, 7);
      const k = await nouveauCommercial('Chaîne réelle');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const devis = await ok(appeler('post', '/devis', { clientId: client.id, objet: `TEST Devis chaîne réelle ${suffixe()}`, acompteExige: false, commercialId: k.id, lignes: [{ designation: 'TEST Pose', nature: 'MAIN_OEUVRE', quantite: 4, prixUnitaireHt: 250, tauxTva: 20 }] }, auth('AD')), 201);
      await ok(appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST Signataire chaîne réelle', confirme: true }, auth('AD')), 201);
      await ok(appeler('post', `/devis/${devis.id}/convertir`, { cible: 'CHANTIER' }, auth('AD')), 201);
      const conversion = await prisma.devisConversion.findFirstOrThrow({ where: { devisId: devis.id, cibleType: 'CHANTIER' } });
      const chantierId = conversion.cibleId;
      await enReplica([`INSERT INTO "AchatReel" ("id", "chantierId", "categorieId", "fournisseurId", "createdById", "date", "description", "montantHT", "updatedAt", "updatedById") VALUES ($1, $2, $3, $4, $5, now(), 'TEST achat chaîne réelle', 250, now(), $5)`, [randomUUID(), chantierId, categorieId, fournisseurId, secours.id]]);
      const resume = (l) => [l.chantierId, l.faitGenerateur, l.jourFaitGenerateur, l.nature, l.base, l.montantIndicatif];
      await regler('COMMANDE', null);
      assert.deepEqual((await pour(mois, k)).lignes.map(resume), [[chantierId, 'COMMANDE', aujourdhui, 'CA', 1000, 100]]);
      await regler('FIN_TRAVAUX', null);
      assert.deepEqual((await pour(mois, k)).lignes, [], 'chantier en cours : pas encore compté');
      await ok(appeler('patch', `/chantiers/${chantierId}/statut`, { statut: 'TERMINE' }, auth('AD')));
      assert.deepEqual((await pour(mois, k)).lignes.map(resume), [[chantierId, 'FIN_TRAVAUX', aujourdhui, 'MARGE', 750, 75]]);
      await regler('PAIEMENT_COMPLET', null);
      assert.deepEqual((await pour(mois, k)).lignes, [], 'aucune facture émise');
      const brouillon = await ok(appeler('post', '/factures', { clientId: client.id, origine: 'CHANTIER', chantierId, dateEmission: fr(aujourdhui), dateEcheance: fr(aujourdhui), lignes: [{ designation: 'TEST Facture chaîne réelle', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 1000, tauxTva: 20 }] }), 201);
      await ok(appeler('post', `/factures/${brouillon.id}/emettre`));
      assert.deepEqual((await pour(mois, k)).lignes, [], 'facture émise, non réglée');
      await ok(appeler('post', '/reglements', { clientId: client.id, dateReglement: fr(aujourdhui), montant: 1200, moyen: 'VIREMENT', reference: `TEST-I2A2-${suffixe()}`, affectations: [{ factureId: brouillon.id, montant: 1200 }] }), 201);
      assert.deepEqual((await pour(mois, k)).lignes.map(resume), [[chantierId, 'PAIEMENT_COMPLET', aujourdhui, 'MARGE', 750, 75]]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Tests ajoutés par l'audit des montants (premier passage, tête 50e34110) : chacun sépare une règle d'une autre lecture
    // plausible, nommée en commentaire ; R1 : constat bloquant du même audit.
    // ------------------------------------------------------------------------------------------------------------------

    // R1 (B1 du cadrage v2 : « le montant dû est l'arrondi au centime du total exact du commercial pour le mois »). Barème 5 %
    // jusqu'à 10 000,00 € puis 7 % ; affaires de 1 508,00 €, 7 876,00 € et 3 812,50 € ; S = 13 196,50 ; total exact
    // 500 + 7 % × 3 196,50 = 723,755 € → 723,76 €. Écarte : la somme des parts, chacune arrondie à 20 chiffres significatifs
    // (723,75499999999999999 €, arrondi à 723,75 €), quel que soit l'ordre des affaires.
    test('audit R1 : montant dû arrondi sur le total exact du barème, et non sur la somme des parts indicatives (723,755 € donne 723,76 €)', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Total exact');
      await planDe(k, [['2026-01-01', { baremeStandard: [{ plafond: 10000, taux: 5 }, { plafond: null, taux: 7 }] }]]);
      for (const [jour, totalHt] of [['2026-09-02', '1508'], ['2026-09-03', '7876'], ['2026-09-04', '3812.50']]) {
        await poserAffaire({ commercial: k, signeLe: `${jour}T09:00:00.000Z`, totalHt });
      }
      const septembre = await pour('2026-09', k);
      assert.deepEqual([septembre.totaux.baseStandard, septembre.versions[0].baremeStandardDuTotal, septembre.montantDu], [13196.5, 723.755, 723.76]);
    });

    // Objectifs atteints à l'égalité (comparaison par ≥, comme l'ancien calcul, commissions/metier.ts, retiré). Vendu 10 000,00 €, achats
    // 4 000,00 € : CA 10 000 = objectif de CA, marge 6 000 = objectif de marge ; 600 + 300 + 200 = 1 100,00 €. Écarte : un objectif
    // « dépassé » (>) : 600,00 €, 800,00 € ou 900,00 €.
    test('audit : objectifs atteints à l’égalité, CA égal à l’objectif de CA et marge égale à l’objectif de marge (1 100,00 €)', async () => {
      await regler('FIN_TRAVAUX', null);
      const k = await nouveauCommercial('Objectifs à l’égalité');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10), objectifCaMensuel: 10000, primeObjectifCa: 300, objectifMargeMensuel: 6000, primeObjectifMarge: 200 }]]);
      await poserAffaire({ commercial: k, vendu: 10000, achats: 4000, statut: 'TERMINE', premiereCloture: '2026-09-08' });
      const septembre = await pour('2026-09', k);
      assert.deepEqual([septembre.totaux.chiffreAffaires, septembre.totaux.baseStandard, septembre.objectifs.caAtteint, septembre.objectifs.margeAtteinte, septembre.montantDu], [10000, 6000, true, true, 1100]);
    });

    // Choix 3 de la PR (« Tous les avoirs partiels émis à la date de la lecture sont déduits, même émis après le mois »). Devis de
    // 10 000,00 € signé en mars, avoir partiel de 1 000,00 € HT émis le 20-04 : mars lu à 900,00 €. Écarte : les seuls avoirs émis au
    // plus tard le dernier jour du mois (cadrage d'I-2 v1, règle 4 : « ceux émis avant l'arrêté du mois ») : 1 000,00 €.
    test('audit : un avoir partiel émis après le mois est déduit de la base du mois à la lecture (choix 3), 900,00 € et non 1 000,00 €', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Avoir tardif');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const a = await poserAffaire({ commercial: k, signeLe: '2026-03-10T09:00:00.000Z', totalHt: 10000 });
      const f = await poserFacture({ chantierId: a.id, jour: '2026-03-15', ht: 10000, ttc: 12000 });
      await poserAvoir(f, { jour: '2026-04-20', ht: 1000, ttc: 1200 });
      const mars = await pour('2026-03', k);
      assert.deepEqual(mars.lignes.map((l) => [l.base, l.avoirsPartielsHt, l.chiffreAffaires]), [[9000, 1000, 9000]]);
      assert.equal(mars.montantDu, 900);
    });

    // Réponse de Nelson du 28-12-2026 à Q-I-23 (« Oui, comme ceux du chantier »), qui remplace le choix 4 de #1096 : les avoirs
    // partiels émis sur les factures de l'intervention issue du même devis sont déduits de la base, en HT, comme ceux des factures du
    // chantier ; ni ceux d'une suite ou d'une autre intervention de l'affaire, ni un avoir d'annulation, ni un brouillon (Q-I-18).
    // Devis signé de 10 000,00 € HT. Déduits : avoirs partiels émis de 200,00 € HT (facture du chantier) et de 500,00 € HT (facture de
    // l'intervention du devis). Non déduits : avoir partiel de 400,00 € HT (suite), de 80,00 € HT (autre intervention), en brouillon
    // de 30,00 € HT (intervention du devis), avoir d'annulation de 1 600,00 € HT (facture de l'intervention du devis annulée). Aucune
    // autre combinaison de ces avoirs ne fait 700. Base 10 000 − 700 = 9 300 → 930,00 € ; CA net 9 300. Écarte : le choix 4 d'avant
    // Q-I-23, chantier seul (9 800 → 980,00 €) ; les suites déduites aussi (8 900 → 890,00 €) ; toutes les interventions de l'affaire
    // (8 820 → 882,00 €) ; le brouillon déduit (9 270 → 927,00 €) ; l'avoir d'annulation déduit (7 700 → 770,00 €) ; le TTC (240 + 600 =
    // 840 : 9 160 → 916,00 €).
    test('base nette (Q-I-23) : les avoirs partiels émis sur les factures de l’intervention issue du même devis sont déduits, comme ceux du chantier, à la commande (930,00 €, et non 980,00 €) ; ni ceux d’une suite ou d’une autre intervention, ni l’avoir d’annulation, ni le brouillon', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Avoirs de l’intervention du devis');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const a = await poserAffaire({ commercial: k, signeLe: '2026-05-04T09:00:00.000Z', totalHt: 10000 });
      const duDevis = await poserIntervention({ chantierId: a.id, devis: a.devis });
      const suite = await poserIntervention({ chantierId: a.id, initialeId: duDevis.id });
      const autre = await poserIntervention({ chantierId: a.id });
      const factureChantier = await poserFacture({ chantierId: a.id, jour: '2026-05-10', ht: 7000, ttc: 8400 });
      const avoirChantier = await poserAvoir(factureChantier, { jour: '2026-05-12', ht: 200, ttc: 240 });
      const factureDevis = await poserFacture({ interventionId: duDevis.id, jour: '2026-05-11', ht: 3000, ttc: 3600 });
      const avoirDevis = await poserAvoir(factureDevis, { jour: '2026-05-13', ht: 500, ttc: 600 });
      await poserAvoir(factureDevis, { jour: '2026-05-15', ht: 30, ttc: 36, statut: 'BROUILLON' });
      const factureDevisAnnulee = await poserFacture({ interventionId: duDevis.id, jour: '2026-05-11', ht: 1600, ttc: 1920, statut: 'ANNULEE' });
      await poserAvoir(factureDevisAnnulee, { jour: '2026-05-16', ht: 1600, ttc: 1920, annulation: true });
      await poserAvoir(await poserFacture({ interventionId: suite.id, jour: '2026-05-11', ht: 1000, ttc: 1200 }), { jour: '2026-05-14', ht: 400, ttc: 480 });
      await poserAvoir(await poserFacture({ interventionId: autre.id, jour: '2026-05-11', ht: 800, ttc: 960 }), { jour: '2026-05-14', ht: 80, ttc: 96 });
      const mai = await pour('2026-05', k);
      assert.deepEqual(mai.lignes.map((l) => [l.chantierId, l.nature, l.base, l.avoirsPartielsHt, l.chiffreAffaires, l.montantIndicatif]), [[a.id, 'CA', 9300, 700, 9300, 930]]);
      // Détail de la base (I-2b-1, cadrage d'I-2b v3 § 2.5 : « facture du chantier ou de l'intervention issue du devis, Q-I-23,
      // R-1100-2 a ») : les deux seuls avoirs déduits, par jour d'émission, chacun avec sa facture d'origine et son origine ; ni la
      // suite, ni l'autre intervention, ni le brouillon, ni l'avoir d'annulation.
      assert.deepEqual(mai.lignes[0].detailBase, {
        vendu: 10000, depenses: null, marge: null,
        avoirs: [
          { numero: await numeroFacture(avoirChantier.id), jour: '2026-05-12', totalHt: 200, factureOrigine: await numeroFacture(factureChantier.id), origine: 'CHANTIER' },
          { numero: await numeroFacture(avoirDevis.id), jour: '2026-05-13', totalHt: 500, factureOrigine: await numeroFacture(factureDevis.id), origine: 'INTERVENTION_DEVIS' },
        ],
      });
      assert.deepEqual(mai.totaux, { baseStandard: 9300, baseReduite: 0, chiffreAffaires: 9300, poidsStandard: 9300, poidsReduit: 0 });
      assert.equal(mai.montantDu, 930);
    });

    // Q-I-23 et consigne de Claude Code du 28-12-2026 (choix par défaut, à confirmer), alignée sur la marge (avecCoutsSuites) et le
    // paiement complet (M13) : l'avoir partiel d'une facture de l'intervention issue du devis n'est déduit que si cette intervention
    // est rattachée au chantier du devis (Intervention.chantierId = ce chantier). Un commercial, quatre affaires signées en novembre,
    // barème à 10 %. A1 (devis de 10 000,00 €) : intervention de son devis sans chantier, avoir partiel de 500,00 € HT non déduit,
    // base 10 000 → 1 000,00 €. A2 (devis de 8 000,00 €) : intervention de son devis rattachée au chantier B (devis de 4 000,00 €,
    // compté le même mois), avoir partiel de 300,00 € HT déduit ni de A2 (8 000 → 800,00 €) ni de B (4 000 → 400,00 €). A3 (devis de
    // 6 000,00 €) : intervention de son devis rattachée à A3, avoir partiel de 150,00 € HT déduit, 5 850 → 585,00 €. Total 27 850 →
    // 2 785,00 €. Écarte : le rattachement ignoré (code de 7e0269bf : A1 9 500 → 950,00 € et A2 7 700 → 770,00 €, total 2 705,00 €) ;
    // l'avoir rattaché au chantier de l'intervention et non à celui du devis (B 3 700 → 370,00 €) ; l'intervention du devis rattachée
    // ignorée (A3 6 000 → 600,00 €).
    test('base nette (Q-I-23, rattachement) : l’avoir partiel d’une facture de l’intervention issue du devis n’est déduit que si elle est rattachée au chantier du devis (585,00 €) ; sans chantier ou rattachée à un autre chantier, il n’est déduit d’aucune affaire (1 000,00 €, 800,00 € et 400,00 €)', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Rattachement de l’intervention du devis');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const a1 = await poserAffaire({ commercial: k, signeLe: '2026-11-03T09:00:00.000Z', totalHt: 10000 });
      const a2 = await poserAffaire({ commercial: k, signeLe: '2026-11-04T09:00:00.000Z', totalHt: 8000 });
      const b = await poserAffaire({ commercial: k, signeLe: '2026-11-05T09:00:00.000Z', totalHt: 4000 });
      const a3 = await poserAffaire({ commercial: k, signeLe: '2026-11-06T09:00:00.000Z', totalHt: 6000 });
      const sansChantier = await poserIntervention({ chantierId: null, devis: a1.devis });
      const autreChantier = await poserIntervention({ chantierId: b.id, devis: a2.devis });
      const rattachee = await poserIntervention({ chantierId: a3.id, devis: a3.devis });
      await poserAvoir(await poserFacture({ interventionId: sansChantier.id, jour: '2026-11-10', ht: 3000, ttc: 3600 }), { jour: '2026-11-12', ht: 500, ttc: 600 });
      await poserAvoir(await poserFacture({ interventionId: autreChantier.id, jour: '2026-11-10', ht: 2000, ttc: 2400 }), { jour: '2026-11-12', ht: 300, ttc: 360 });
      await poserAvoir(await poserFacture({ interventionId: rattachee.id, jour: '2026-11-10', ht: 1000, ttc: 1200 }), { jour: '2026-11-12', ht: 150, ttc: 180 });
      const novembre = await pour('2026-11', k);
      assert.deepEqual(novembre.lignes.map((l) => [l.chantierId, l.base, l.avoirsPartielsHt, l.montantIndicatif]).sort(),
        [[a1.id, 10000, 0, 1000], [a2.id, 8000, 0, 800], [b.id, 4000, 0, 400], [a3.id, 5850, 150, 585]].sort());
      assert.deepEqual([novembre.totaux.baseStandard, novembre.totaux.chiffreAffaires, novembre.montantDu], [27850, 27850, 2785]);
    });

    // Q-I-23 en fin des travaux (base = marge, Q-I-5) : vendu 8 000,00 €, achats 2 000,00 €, marge 6 000,00 €. Déduits : avoirs partiels
    // de 300,00 € HT (facture du chantier) et de 600,00 € HT (facture de l'intervention du devis) ; non déduits : avoir partiel de
    // 250,00 € HT (suite) et avoir d'annulation de 1 000,00 € HT (facture de l'intervention du devis annulée). Base 6 000 − 900 = 5 100
    // → 510,00 € ; CA net 8 000 − 900 = 7 100, sous l'objectif de CA de 7 500,00 € (M10) : pas de prime. Écarte : le choix 4 d'avant
    // Q-I-23 (base 5 700 → 570,00 €, CA 7 700 qui atteint l'objectif : 570 + 100 = 670,00 €) ; la suite déduite aussi (4 850 → 485,00 €) ;
    // l'avoir d'annulation déduit (4 100 → 410,00 €).
    test('base nette (Q-I-23) en fin des travaux : l’avoir partiel de la facture de l’intervention issue du devis est déduit de la marge et du CA net (510,00 €, et non 670,00 €) ; ni celui d’une suite ni l’avoir d’annulation', async () => {
      await regler('FIN_TRAVAUX', null);
      const k = await nouveauCommercial('Avoirs du devis en fin des travaux');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10), objectifCaMensuel: 7500, primeObjectifCa: 100 }]]);
      const a = await poserAffaire({ commercial: k, signeLe: '2026-05-04T09:00:00.000Z', totalHt: 8000, vendu: 8000, achats: 2000, statut: 'TERMINE', premiereCloture: '2026-06-10' });
      const duDevis = await poserIntervention({ chantierId: a.id, devis: a.devis });
      const suite = await poserIntervention({ chantierId: a.id, initialeId: duDevis.id });
      await poserAvoir(await poserFacture({ chantierId: a.id, jour: '2026-06-01', ht: 5000, ttc: 6000 }), { jour: '2026-06-03', ht: 300, ttc: 360 });
      await poserAvoir(await poserFacture({ interventionId: duDevis.id, jour: '2026-06-02', ht: 3000, ttc: 3600 }), { jour: '2026-06-04', ht: 600, ttc: 720 });
      await poserAvoir(await poserFacture({ interventionId: suite.id, jour: '2026-06-02', ht: 1000, ttc: 1200 }), { jour: '2026-06-05', ht: 250, ttc: 300 });
      const annulee = await poserFacture({ interventionId: duDevis.id, jour: '2026-06-02', ht: 1000, ttc: 1200, statut: 'ANNULEE' });
      await poserAvoir(annulee, { jour: '2026-06-06', ht: 1000, ttc: 1200, annulation: true });
      const juin = await pour('2026-06', k);
      assert.deepEqual(juin.lignes.map((l) => [l.chantierId, l.faitGenerateur, l.nature, l.base, l.avoirsPartielsHt, l.chiffreAffaires, l.montantIndicatif]), [[a.id, 'FIN_TRAVAUX', 'MARGE', 5100, 900, 7100, 510]]);
      assert.deepEqual([juin.totaux.baseStandard, juin.totaux.chiffreAffaires, juin.objectifs.caAtteint, juin.objectifs.primeObjectifCa, juin.montantDu], [5100, 7100, false, 0, 510]);
    });

    // Q-I-23 au paiement complet : l'avoir partiel de la facture de l'intervention du devis, qui réduit son reste dû (M13), réduit aussi
    // la base. Vendu 1 000,00 €, clos le 02-06. Facture du chantier 1 000,00 € HT (1 200,00 € TTC), avoir partiel 20,00 € HT (24,00 € TTC),
    // réglée 1 176,00 € le 05-06 ; facture de l'intervention du devis 500,00 € HT (600,00 € TTC), avoir partiel 100,00 € HT (120,00 € TTC),
    // réglée 480,00 € le 08-06 ; facture d'une suite 250,00 € HT (300,00 € TTC), avoir partiel 50,00 € HT (60,00 € TTC), réglée 240,00 € le
    // 12-06 : complet le 12-06. Base 1 000 − 20 − 100 = 880 → 88,00 €. Écarte : le choix 4 d'avant Q-I-23 (980 → 98,00 €) ; la suite déduite
    // aussi (830 → 83,00 €) ; le TTC (1 000 − 144 = 856 → 85,60 €).
    test('base nette (Q-I-23) au paiement complet : l’avoir partiel de la facture de l’intervention issue du devis est déduit de la base (88,00 €, et non 98,00 €) ; celui de la suite, dont la facture compte pour le paiement, ne l’est pas', async () => {
      await regler('PAIEMENT_COMPLET', null);
      const k = await nouveauCommercial('Avoirs du devis au paiement complet');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const a = await poserAffaire({ commercial: k, signeLe: '2026-05-04T09:00:00.000Z', totalHt: 1000, vendu: 1000, statut: 'TERMINE', premiereCloture: '2026-06-02' });
      const duDevis = await poserIntervention({ chantierId: a.id, devis: a.devis });
      const suite = await poserIntervention({ chantierId: a.id, initialeId: duDevis.id });
      const factureChantier = await poserFacture({ chantierId: a.id, jour: '2026-06-01', ht: 1000, ttc: 1200 });
      await poserAvoir(factureChantier, { jour: '2026-06-03', ht: 20, ttc: 24 });
      await poserReglement(factureChantier, { jour: '2026-06-05', montant: 1176 });
      const factureDevis = await poserFacture({ interventionId: duDevis.id, jour: '2026-06-03', ht: 500, ttc: 600 });
      await poserAvoir(factureDevis, { jour: '2026-06-04', ht: 100, ttc: 120 });
      await poserReglement(factureDevis, { jour: '2026-06-08', montant: 480 });
      const factureSuite = await poserFacture({ interventionId: suite.id, jour: '2026-06-04', ht: 250, ttc: 300 });
      await poserAvoir(factureSuite, { jour: '2026-06-05', ht: 50, ttc: 60 });
      await poserReglement(factureSuite, { jour: '2026-06-12', montant: 240 });
      const juin = await pour('2026-06', k);
      assert.deepEqual(juin.lignes.map((l) => [l.chantierId, l.faitGenerateur, l.jourFaitGenerateur, l.base, l.avoirsPartielsHt, l.chiffreAffaires, l.montantIndicatif]), [[a.id, 'PAIEMENT_COMPLET', '2026-06-12', 880, 120, 880, 88]]);
      assert.equal(juin.montantDu, 88);
    });

    // Paiement complet lu sur l'historique daté (cadrage v1 § 3.4 : « lu sur l'historique (émissions, avoirs, règlements et
    // contre-passations datés) ») : une facture émise le 01-10, annulée par son avoir le 03-11, reste due jusque-là. Écarte : les
    // factures retenues d'après leur statut actuel, comme soldesFactures (EMISE, REGLEE) : complet le 05-10, compté en octobre.
    test('audit : paiement complet, une facture émise puis annulée plus tard reste due jusqu’à son avoir d’annulation (03-11), et non ignorée d’après son statut actuel', async () => {
      await regler('PAIEMENT_COMPLET', null);
      const k = await nouveauCommercial('Facture annulée tard');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const a = await poserAffaire({ commercial: k, vendu: 1000, statut: 'TERMINE', premiereCloture: '2026-10-02' });
      await poserReglement(await poserFacture({ chantierId: a.id, jour: '2026-10-01', ht: 1000, ttc: 1200 }), { jour: '2026-10-05', montant: 1200 });
      const annulee = await poserFacture({ chantierId: a.id, jour: '2026-10-01', ht: 500, ttc: 600, statut: 'ANNULEE' });
      await poserAvoir(annulee, { jour: '2026-11-03', ht: 500, ttc: 600, annulation: true });
      assert.deepEqual((await pour('2026-10', k)).lignes, []);
      assert.deepEqual((await pour('2026-11', k)).lignes.map((l) => [l.chantierId, l.jourFaitGenerateur, l.base]), [[a.id, '2026-11-03', 1000]]);
    });

    // Cadrage v2 B2 (M13) : factures de l'intervention issue du même devis comprises. Facture du chantier réglée le 05-10, d'une
    // suite le 08-10, de l'intervention du devis le 04-11 : complet le 04-11. Écarte : l'intervention du devis oubliée (complet le
    // 08-10, compté en octobre), que le test « factures de l'intervention issue du même devis et des suites » ne sépare pas (sa
    // suite est réglée la dernière).
    test('audit : paiement complet, la facture de l’intervention issue du même devis, réglée la dernière, fixe la date (04-11)', async () => {
      await regler('PAIEMENT_COMPLET', null);
      const k = await nouveauCommercial('Intervention du devis réglée tard');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const a = await poserAffaire({ commercial: k, signeLe: '2026-09-01T09:00:00.000Z', totalHt: 1000, vendu: 1000, statut: 'TERMINE', premiereCloture: '2026-10-02' });
      const duDevis = await poserIntervention({ chantierId: a.id, devis: a.devis });
      const suite = await poserIntervention({ chantierId: a.id, initialeId: duDevis.id });
      await poserReglement(await poserFacture({ chantierId: a.id, jour: '2026-10-01', ht: 1000, ttc: 1200 }), { jour: '2026-10-05', montant: 1200 });
      await poserReglement(await poserFacture({ interventionId: suite.id, jour: '2026-10-03', ht: 250, ttc: 300 }), { jour: '2026-10-08', montant: 300 });
      await poserReglement(await poserFacture({ interventionId: duDevis.id, jour: '2026-10-04', ht: 500, ttc: 600 }), { jour: '2026-11-04', montant: 600 });
      assert.deepEqual((await pour('2026-10', k)).lignes, []);
      assert.deepEqual((await pour('2026-11', k)).lignes.map((l) => [l.chantierId, l.jourFaitGenerateur]), [[a.id, '2026-11-04']]);
    });

    // Choix 2 de la PR (« Un reste dû ≤ 0 vaut réglé (trop-perçu compris) ») : facture réglée en entier le 05-10, avoir partiel de
    // 100,00 € HT (120,00 € TTC) le 10-10, clôture le 20-10 : reste dû − 120,00 €, complet le 20-10 ; base 1 000 − 100 = 900 → 90,00 €.
    // Écarte : un reste dû exactement nul (cadrage v2 : « reste dû nul ») : jamais complet.
    test('audit : paiement complet, un trop-perçu après un avoir partiel vaut réglé (choix 2) ; compté au jour de la clôture', async () => {
      await regler('PAIEMENT_COMPLET', null);
      const k = await nouveauCommercial('Trop-perçu');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const a = await poserAffaire({ commercial: k, vendu: 1000, statut: 'TERMINE', premiereCloture: '2026-10-20' });
      const f = await poserFacture({ chantierId: a.id, jour: '2026-10-01', ht: 1000, ttc: 1200 });
      await poserReglement(f, { jour: '2026-10-05', montant: 1200 });
      await poserAvoir(f, { jour: '2026-10-10', ht: 100, ttc: 120 });
      const octobre = await pour('2026-10', k);
      assert.deepEqual(octobre.lignes.map((l) => [l.chantierId, l.jourFaitGenerateur, l.base, l.avoirsPartielsHt]), [[a.id, '2026-10-20', 900, 100]]);
      assert.equal(octobre.montantDu, 90);
    });

    // Cadrage v2 B2 : « Un règlement compte de sa date jusqu'à sa contre-passation, jours de la société ». Contre-passation à
    // 22 h 30 UTC le 20-10-2026, soit 00 h 30 à Paris le 21-10 : le règlement compte encore le 20-10, jour de la clôture, où le
    // paiement est complet (octobre). Écarte : l'instant de la contre-passation lu en UTC (20-10 : complet au règlement du 06-11).
    test('audit : paiement complet, la contre-passation se date au jour de la société (00 h 30 à Paris le 21-10) : complet à la clôture du 20-10, en octobre', async () => {
      await regler('PAIEMENT_COMPLET', null);
      const k = await nouveauCommercial('Contre-passation fuseau');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const a = await poserAffaire({ commercial: k, vendu: 1000, statut: 'TERMINE', premiereCloture: '2026-10-20' });
      const f = await poserFacture({ chantierId: a.id, jour: '2026-10-01', ht: 1000, ttc: 1200 });
      await poserReglement(f, { jour: '2026-10-10', montant: 1200, contrePasseLe: '2026-10-20T22:30:00.000Z' });
      await poserReglement(f, { jour: '2026-11-06', montant: 1200 });
      assert.deepEqual((await pour('2026-10', k)).lignes.map((l) => [l.chantierId, l.jourFaitGenerateur]), [[a.id, '2026-10-20']]);
      assert.deepEqual((await pour('2026-11', k)).lignes, []);
    });

    // Cadrage v1 § 3.4 : « base = marge commerciale réelle (coûts des suites compris, indépendante de `margeCommercialeActive`) » ; coutsSuites.ts : intervention issue du
    // devis comptée avec le chantier ; autres interventions de l'affaire hors de la marge. Vendu 10 000 − achats 1 000 − pointage
    // 10 h × 30 = 300 − intervention du devis 400 − suite 200 + 2 h × 50 = 100 → 8 000 → 800,00 €. Écarte : sans les coûts des suites
    // ni de l'intervention du devis (8 700 → 870,00 €) ; sans la main-d'œuvre des pointages (8 300 → 830,00 €) ; avec l'autre
    // intervention (7 001 → 700,10 €).
    test('audit : marge de la base, main-d’œuvre des pointages et coûts de l’intervention du devis et des suites compris, pas ceux d’une autre intervention (800,00 €)', async () => {
      await regler('FIN_TRAVAUX', null);
      const k = await nouveauCommercial('Marge et coûts');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const a = await poserAffaire({ commercial: k, signeLe: '2026-04-01T09:00:00.000Z', totalHt: 10000, vendu: 10000, achats: 1000, statut: 'TERMINE', premiereCloture: '2026-06-09' });
      const duDevis = await poserIntervention({ chantierId: a.id, devis: a.devis });
      const suite = await poserIntervention({ chantierId: a.id, initialeId: duDevis.id });
      const autre = await poserIntervention({ chantierId: a.id });
      const intervenantId = randomUUID();
      await enReplica(
        [`INSERT INTO "Intervenant" ("id", "nom", "role", "tauxHoraireCharge") VALUES ($1, $2, 'TECHNICIEN', 30)`, [intervenantId, `TEST Intervenant I2a2 ${suffixe()}`]],
        [`INSERT INTO "PointageHeure" ("id", "date", "intervenantId", "chantierId", "nbrHeures", "tauxHoraireApplique", "createdById", "updatedById", "updatedAt") VALUES ($1, '2026-05-04T00:00:00.000Z'::timestamp, $2, $3, 10, 30, $4, $4, now())`, [randomUUID(), intervenantId, a.id, secours.id]],
        ...[[duDevis.id, 400], [suite.id, 200], [autre.id, 999]].map(([interventionId, montant]) => [`INSERT INTO "CoutInterventionAchat" ("id", "interventionId", "fournisseurId", "date", "description", "montantHT", "createdById", "updatedAt") VALUES ($1, $2, $3, '2026-05-05T00:00:00.000Z'::timestamp, 'TEST coût I2a2', $4::numeric, $5, now())`, [randomUUID(), interventionId, fournisseurId, String(montant), secours.id]]),
        [`INSERT INTO "CoutInterventionHeure" ("id", "interventionId", "intervenantId", "date", "nbrHeures", "tauxHoraireApplique", "createdById", "updatedAt") VALUES ($1, $2, $3, '2026-05-06T00:00:00.000Z'::timestamp, 2, 50, $4, now())`, [randomUUID(), suite.id, intervenantId, secours.id]],
      );
      const juin = await pour('2026-06', k);
      assert.deepEqual(juin.lignes.map((l) => [l.chantierId, l.nature, l.base]), [[a.id, 'MARGE', 8000]]);
      assert.equal(juin.montantDu, 800);
    });

    // Cadrage v2 M10 : « Objectif de CA […] en base marge (vendu) ». Devis signé de 9 000,00 € HT, vendu porté à 10 000,00 €,
    // achats 5 000,00 €, objectif de CA 9 500,00 € (prime 100,00 €) : 500 + 100 = 600,00 €. Écarte : le CA lu sur le total du devis
    // dès qu'un devis existe (9 000 < 9 500 : 500,00 €).
    test('audit : objectif de CA en base marge sur le vendu du chantier (10 000,00 €), et non sur le total HT de son devis (9 000,00 €)', async () => {
      await regler('FIN_TRAVAUX', null);
      const k = await nouveauCommercial('CA vendu');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10), objectifCaMensuel: 9500, primeObjectifCa: 100 }]]);
      await poserAffaire({ commercial: k, signeLe: '2026-02-02T09:00:00.000Z', totalHt: 9000, vendu: 10000, achats: 5000, statut: 'TERMINE', premiereCloture: '2026-07-07' });
      const juillet = await pour('2026-07', k);
      assert.deepEqual([juillet.lignes[0].chiffreAffaires, juillet.objectifs.caAtteint, juillet.montantDu], [10000, true, 600]);
    });

    // Cadrage v2 M5 : « un mois dont le premier jour suit la date de fin n'a ni objectif ni prime » ; fin du contrat le 01-08, premier
    // jour d'août : objectifs et primes d'août appliqués ; 100 + 50 = 150,00 €. Écarte : « premier jour au plus tôt la fin » (≥) : 100,00 €.
    test('audit : fin du contrat le premier jour du mois, ce mois garde ses objectifs et primes (150,00 €)', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Départ le 1er', { actif: false, dateFinContrat: new Date('2026-08-01T00:00:00.000Z') });
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10), primeSuiviAdministratif: 50 }]]);
      await poserAffaire({ commercial: k, signeLe: '2026-08-01T09:00:00.000Z', totalHt: 1000 });
      await ok(marquer(k, '2026-08'));
      const aout = await pour('2026-08', k);
      assert.deepEqual([aout.lignes.length, aout.objectifs.primeSuiviAdministratif, aout.montantDu], [1, 50, 150]);
    });

    // Règle 6 (commission au commercial du chantier au calcul ; lecture retenue d'I-1c : « La commission suit toujours le commercial
    // du chantier au calcul »). Devis signé par A (10 %), chantier passé ensuite à B (5 %) : 50,00 € à B, rien à A. Écarte : le
    // commercial du devis signé (Q-I-2 B lu comme « un commercial se choisit sur le devis ») : 100,00 € à A.
    test('audit : commission au commercial du chantier, et non à celui du devis signé, quand le chantier change de commercial après la conversion', async () => {
      await regler('COMMANDE', null);
      const duDevis = await nouveauCommercial('Commercial du devis');
      const duChantier = await nouveauCommercial('Commercial du chantier');
      await planDe(duDevis, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      await planDe(duChantier, [['2026-01-01', { baremeStandard: PLAT(5) }]]);
      const a = await poserAffaire({ commercial: duDevis, signeLe: '2026-03-03T09:00:00.000Z', totalHt: 1000 });
      await enReplica([`UPDATE "Chantier" SET "commercialId" = $1 WHERE "id" = $2`, [duChantier.id, a.id]]);
      const lecture = await calcul('2026-03');
      assert.deepEqual(duCommercial(lecture, duChantier).lignes.map((l) => [l.chantierId, l.montantIndicatif]), [[a.id, 50]]);
      assert.deepEqual(duCommercial(lecture, duDevis).lignes, []);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Droits des deux routes de lecture (cadrage v1 § 3.1 ; v2 M1, M7 ; Q-I-9 A)
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage v1 § 3.1 : « GET /api/commissions?mois=AAAA-MM pour les lecteurs des rémunérations (super administrateur, administrateur,
    // directeur), tous les comptes calculés » ; « interface seule, aucune route /api/v1 » (calculRoutes.ts : en session seulement).
    // Écarte : une lecture ouverte au directeur commercial, au comptable ou au commercial ; une clé d'intégration admise ; une lecture
    // qui écrit.
    test('GET /api/commissions : 401 sans session, avec un jeton invalide, un compte désactivé ou une clé d’intégration ; 403 hors de l’administration ; 200 pour le super administrateur, l’administrateur (aussi commercial ou non) et le directeur, sans écriture ; aucune route /api/v1', async () => {
      await regler('COMMANDE', null);
      await sansEcriture(() => request(app).get('/api/commissions?mois=2026-05'), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => request(app).get('/api/commissions?mois=2026-05').set('Authorization', 'Bearer jeton-invalide'), 401, REFUS.session, 'jeton invalide');
      await sansEcriture(() => lireCalcul('2026-05', auth('AD-DESACTIVE')), 401, REFUS.desactive, 'administrateur désactivé');
      const cle = await ok(appeler('post', '/admin/api-keys', { nom: `TEST Clé I2a2 ${suffixe()}`, scopes: ['clients:read', 'chantiers:read'] }), 201);
      await sansEcriture(() => request(app).get('/api/commissions?mois=2026-05').set('Authorization', `Bearer ${cle.apiKey}`), 401, REFUS.session, 'clé d’intégration');
      for (const chemin of ['/api/v1/commissions?mois=2026-05', '/api/v1/commissions/mes-commissions?mois=2026-05']) {
        const res = await request(app).get(chemin).set('Authorization', `Bearer ${cle.apiKey}`);
        assert.equal(res.status, 404, `${chemin} : aucune route par clé`);
      }
      for (const qui of ['COM', 'COM2', 'DC', 'AC', 'AT', 'CT', 'RESP', 'TECH', 'CPT']) {
        await sansEcriture(() => lireCalcul('2026-05', auth(qui)), 403, REFUS.administration, qui);
      }
      for (const qui of ['SA', 'SA2', 'SA-COM', 'AD', 'AD-COM', 'DIR']) {
        const res = await sansEcriture(() => lireCalcul('2026-05', auth(qui)), 200, undefined, qui);
        assert.equal(res.body.mois, '2026-05', qui);
        assert.ok(Array.isArray(res.body.commerciaux), qui);
      }
    });

    // Cadrage v1 § 3.1 : « GET /api/commissions/mes-commissions?mois=AAAA-MM pour le commercial et l'administrateur « aussi
    // commercial », ses seules lignes » (calculRoutes.ts : isCommercialLike, refus REFUS_PAS_COMMERCIAL avant la lecture du mois).
    // Écarte : l'administration non commerciale admise ; le 400 du mois avant le 403 (un compte non commercial saurait la route
    // ouverte) ; le super administrateur « aussi commercial » refusé.
    test('GET /api/commissions/mes-commissions : 401 sans session ou compte désactivé ; 403 « Accès réservé aux commerciaux. » à tout compte non commercial, administration comprise, avant le 400 du mois ; 200 au commercial et aux administrateur et super administrateur « aussi commercial », sans écriture', async () => {
      await regler('COMMANDE', null);
      await sansEcriture(() => request(app).get('/api/commissions/mes-commissions?mois=2026-05'), 401, REFUS.authentification, 'sans session');
      await sansEcriture(() => lireMesCommissions('2026-05', auth('AD-DESACTIVE')), 401, REFUS.desactive, 'compte désactivé');
      for (const qui of ['SA', 'SA2', 'AD', 'DIR', 'DC', 'AC', 'AT', 'CT', 'RESP', 'TECH', 'CPT']) {
        await sansEcriture(() => lireMesCommissions('2026-05', auth(qui)), 403, REFUS.pasCommercial, qui);
        await sansEcriture(() => appeler('get', '/commissions/mes-commissions?mois=2026-13', undefined, auth(qui)), 403, REFUS.pasCommercial, `${qui}, mois invalide`);
      }
      for (const qui of ['COM', 'AD-COM', 'SA-COM']) {
        const res = await sansEcriture(() => lireMesCommissions('2026-05', auth(qui)), 200, undefined, qui);
        assert.equal(res.body.mois, '2026-05', qui);
        assert.ok(!('commerciaux' in res.body), `${qui} : aucune liste des comptes`);
      }
    });

    // Q-I-9 (« Oui, comme aujourd'hui ») et cadrage v1 § 3.1 : « ses seules lignes, par affaire (Q-I-9 A) ». Écarte : la réponse de
    // l'administration rendue au commercial ; les affaires d'un autre commercial mêlées aux siennes ; un compte sans affaire ni plan
    // qui recevrait la ligne d'un autre.
    test('isolement : le commercial ne lit que ses lignes, par affaire, ni celles d’un autre commercial ni la liste des comptes ; un commercial sans affaire ni plan lit une réponse vide', async () => {
      await regler('COMMANDE', null);
      const moi = await nouveauCommercial('Isolement moi');
      const autre = await nouveauCommercial('Isolement autre');
      const seul = await nouveauCommercial('Isolement seul');
      const planMoi = await planDe(moi, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      await planDe(autre, [['2026-01-01', { baremeStandard: PLAT(20) }]]);
      const sienne = await poserAffaire({ commercial: moi, signeLe: '2026-09-03T09:00:00.000Z', totalHt: 1000 });
      await poserAffaire({ commercial: autre, signeLe: '2026-09-04T09:00:00.000Z', totalHt: 7000 });
      const lecture = await ok(lireMesCommissions('2026-09', moi.auth));
      assert.deepEqual(Object.keys(lecture).sort(), ['avertissements', 'commercial', 'dernierJour', 'indicatif', 'mention', 'mois', 'moisDuJour', 'noteRegularisationNegative', 'premierJour', 'reglages', 'statut', 'transition']);
      assert.equal(lecture.statut, 'OUVERT', 'sans arrêté, le mois est ouvert (I-2b-1)');
      assert.equal(lecture.commercial.commercial.id, moi.id);
      assert.deepEqual(lecture.commercial.lignes.map((l) => [l.chantierId, l.base, l.montantIndicatif, l.version.plan.id]), [[sienne.id, 1000, 100, planMoi.id]]);
      assert.equal(lecture.commercial.montantDu, 100);
      // La même ligne que celle que l'administration lit pour ce compte.
      assert.deepEqual(lecture.commercial, duCommercial(await calcul('2026-09'), moi));
      const vide = await ok(lireMesCommissions('2026-09', seul.auth));
      assert.equal(vide.commercial, null);
      assert.equal(vide.mois, '2026-09');
    });

    // Cadrage v2 M1 : « les lignes d'un super administrateur « aussi commercial » sont lues par l'administrateur et le directeur, comme
    // son plan aujourd'hui ». Écarte : une lecture qui les filtrerait pour l'administrateur ou le directeur (fermeture de la v1).
    test('l’administration lit les lignes d’un super administrateur « aussi commercial » (superAdmin vrai), et lui-même les lit par mes-commissions', async () => {
      await regler('COMMANDE', null);
      const saCom = comptes['SA-COM'];
      const plan = await planDe(saCom, [['2026-01-01', { baremeStandard: PLAT(10) }]], { depuis: '2026-01-01' });
      const affaire = await poserAffaire({ commercial: saCom, signeLe: '2026-10-07T09:00:00.000Z', totalHt: 2500 });
      for (const qui of ['SA2', 'AD', 'AD-COM', 'DIR']) {
        const ligne = await pour('2026-10', saCom, auth(qui));
        assert.equal(ligne.superAdmin, true, qui);
        assert.deepEqual(ligne.lignes.map((l) => [l.chantierId, l.version.plan.id, l.montantIndicatif]), [[affaire.id, plan.id, 250]], qui);
        assert.equal(ligne.montantDu, 250, qui);
      }
      const siennes = await ok(lireMesCommissions('2026-10', saCom.auth));
      assert.deepEqual([siennes.commercial.superAdmin, siennes.commercial.montantDu], [true, 250]);
    });

    // Cadrage v2 M7 : « Marge masquée (margeCommercialeActive décochée) : le montant reste lu ; la base de nature marge n'est pas
    // rendue au commercial, comme sa marge aujourd'hui (Q-I-9 A) ; la marge du calcul est extraite sans cette condition » (règle 13).
    // Commande : affaire signée (CA 3 000,00 €) et chantier sans devis clos (marge 1 600,00 €, repli) : 300 + 160 = 460,00 €.
    // Écarte : la base de marge rendue au commercial (directement, ou par les totaux S et R, ou par les bases par version) ; le
    // montant masqué avec elle ; la base de CA masquée aussi ; l'administration privée de la base ; un calcul qui suivrait le
    // réglage (marge nulle : 300,00 €).
    test('marge masquée (margeCommercialeActive décochée) : le commercial lit son montant, sans base de nature marge ni totaux ou bases par version qui en dépendent ; ses bases de CA restent lues ; l’administration lit tout ; le calcul ne change pas', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Marge masquée');
      const caSeul = await nouveauCommercial('CA seul');
      await planDe(k, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      await planDe(caSeul, [['2026-01-01', { baremeStandard: PLAT(10) }]]);
      const signee = await poserAffaire({ commercial: k, signeLe: '2026-11-03T09:00:00.000Z', totalHt: 3000 });
      const sansDevis = await poserAffaire({ commercial: k, vendu: 2000, achats: 400, statut: 'TERMINE', premiereCloture: '2026-11-05' });
      await poserAffaire({ commercial: caSeul, signeLe: '2026-11-04T09:00:00.000Z', totalHt: 5000 });
      await ok(appeler('put', '/parametres', { margeCommercialeActive: false }));
      try {
        const lecture = (await ok(lireMesCommissions('2026-11', k.auth))).commercial;
        const parChantier = Object.fromEntries(lecture.lignes.map((l) => [l.chantierId, [l.nature, l.base, l.montantIndicatif]]));
        assert.deepEqual(parChantier, { [signee.id]: ['CA', 3000, 300], [sansDevis.id]: ['MARGE', null, 160] });
        // I-2b-1 (calculRoutes.ts, même masquage) : ni le détail d'une base marge (vendu, dépenses, marge), ni les poids de la
        // répartition (somme des bases positives, qui redonnerait la marge) ; le détail d'une base CA reste lu.
        const detailParChantier = Object.fromEntries(lecture.lignes.map((l) => [l.chantierId, l.detailBase]));
        assert.deepEqual(detailParChantier, { [signee.id]: { vendu: 3000, avoirs: [], depenses: null, marge: null }, [sansDevis.id]: null });
        assert.deepEqual([lecture.totaux.baseStandard, lecture.totaux.baseReduite, lecture.totaux.poidsStandard, lecture.totaux.poidsReduit], [null, null, null, null]);
        assert.deepEqual(lecture.versions.map((v) => [v.baseStandard, v.baseReduite, v.poidsStandard, v.poidsReduit]), [[null, null, null, null]]);
        assert.deepEqual([lecture.commission, lecture.montantDu], [460, 460]);
        const caLu = (await ok(lireMesCommissions('2026-11', caSeul.auth))).commercial;
        assert.deepEqual([caLu.lignes.map((l) => l.base), caLu.totaux.baseStandard, caLu.versions[0].baseStandard, caLu.montantDu], [[5000], 5000, 5000, 500], 'sans ligne de marge, rien n’est masqué');
        const admin = await pour('2026-11', k, auth('AD'));
        assert.deepEqual(Object.fromEntries(admin.lignes.map((l) => [l.chantierId, l.base])), { [signee.id]: 3000, [sansDevis.id]: 1600 });
        assert.deepEqual(admin.lignes.find((l) => l.chantierId === sansDevis.id).detailBase, { vendu: 2000, avoirs: [], depenses: { materielReel: 400, mainOeuvreReelle: 0, totalDepenses: 400, heuresRealisees: 0 }, marge: 1600 });
        assert.deepEqual([admin.totaux.baseStandard, admin.totaux.poidsStandard, admin.montantDu], [4600, 4600, 460]);
      } finally {
        await ok(appeler('put', '/parametres', { margeCommercialeActive: true }));
      }
      const active = (await ok(lireMesCommissions('2026-11', k.auth))).commercial;
      assert.deepEqual([active.lignes.find((l) => l.chantierId === sansDevis.id).base, active.totaux.baseStandard], [1600, 4600], 'marge active : bases lues');
    });

    // Cadrage v2 M7, affaires listées sans montant (proposé par l'audit des droits de #1096). Chantier sans devis clos (repli de la
    // commande vers la fin des travaux, nature MARGE), commercial sans plan : affaire « sans plan ». Écarte : la base de marge rendue
    // au commercial par sansMontant (calculRoutes.ts, sansMargeMasquee : sansMontant non masqué) ; l'administration privée de la base.
    test('marge masquée : la base de nature marge d’une affaire listée sans montant (sans plan) n’est pas rendue au commercial ; l’administration la lit', async () => {
      await regler('COMMANDE', null);
      const k = await nouveauCommercial('Marge masquée sans plan');
      const sansDevis = await poserAffaire({ commercial: k, vendu: 2000, achats: 400, statut: 'TERMINE', premiereCloture: '2026-11-05' });
      await ok(appeler('put', '/parametres', { margeCommercialeActive: false }));
      try {
        const lecture = (await ok(lireMesCommissions('2026-11', k.auth))).commercial;
        assert.deepEqual(lecture.lignes, []);
        assert.deepEqual(lecture.sansMontant.map((l) => [l.chantierId, l.nature, l.motif, l.base, l.detailBase]), [[sansDevis.id, 'MARGE', 'SANS_PLAN', null, null]]);
        assert.deepEqual([lecture.totaux.baseStandard, lecture.totaux.baseReduite, lecture.totaux.poidsStandard, lecture.totaux.poidsReduit, lecture.montantDu], [null, null, null, null, 0]);
        const admin = await pour('2026-11', k, auth('AD'));
        assert.deepEqual(admin.sansMontant.map((l) => [l.chantierId, l.base]), [[sansDevis.id, 1600]]);
      } finally {
        await ok(appeler('put', '/parametres', { margeCommercialeActive: true }));
      }
      const active = (await ok(lireMesCommissions('2026-11', k.auth))).commercial;
      assert.deepEqual(active.sansMontant.map((l) => l.base), [1600], 'marge active : base lue');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Prime de suivi (B5 du cadrage v2 : choix par défaut, à confirmer, le plus restrictif)
    // ------------------------------------------------------------------------------------------------------------------

    // B5 : « PUT /api/commerciaux/:id/prime-mensuelle refuse (403) de marquer sa propre prime ». Ordre (equipes.ts) : 400 de la période
    // et du suivi, 404 d'un compte non commercial, puis le refus. Écarte : sa propre prime admise (l'administrateur « aussi
    // commercial » fixerait une prime qui entre dans son calcul) ; le 403 avant les 400 et le 404 existants ; une ligne ou une entrée
    // de journal écrite malgré le refus.
    test('prime de suivi : marquer sa propre prime est refusé (403), pour l’administrateur et le super administrateur « aussi commercial », accordée comme retirée, sans écriture ; les 400 et le 404 restent avant ce refus', async () => {
      for (const qui of ['AD-COM', 'SA-COM']) {
        for (const suivi of [true, false]) {
          await sansEcriture(() => marquer(comptes[qui], '2026-09', suivi, auth(qui)), 403, REFUS.primeSoi, `${qui} sur lui-même, ${suivi}`);
        }
        await sansEcriture(() => appeler('put', `/commerciaux/${comptes[qui].id}/prime-mensuelle`, { periode: '2026-9', suiviAdministratif: true }, auth(qui)), 400, REFUS.periode, `${qui} sur lui-même, période invalide`);
        assert.deepEqual(await primesEnBase(comptes[qui]), [], qui);
      }
      for (const qui of ['AD', 'DIR', 'SA']) {
        await sansEcriture(() => marquer(comptes[qui], '2026-09', true, auth(qui)), 404, REFUS.commercialIntrouvable, `${qui}, non commercial, sur lui-même`);
      }
    });

    // B5 : « refuse à l'administrateur et au directeur la prime d'un super administrateur » ; journal fermé au simple administrateur
    // (concerneSuperAdmin). Écarte : l'administrateur « aussi commercial » admis ; un autre super administrateur refusé ; le 403 avant
    // le 404 d'un super administrateur non commercial.
    test('prime de suivi d’un super administrateur « aussi commercial » : refusée (403) à l’administrateur, à l’administrateur « aussi commercial » et au directeur, sans écriture ; admise pour un autre super administrateur, journalisée comme concernant un super administrateur', async () => {
      const saCom = comptes['SA-COM'];
      for (const qui of ['AD', 'AD-COM', 'DIR']) {
        for (const suivi of [true, false]) {
          await sansEcriture(() => marquer(saCom, '2026-10', suivi, auth(qui)), 403, REFUS.primeSuperAdmin, `${qui} sur le super administrateur « aussi commercial », ${suivi}`);
        }
        await sansEcriture(() => marquer(comptes.SA2, '2026-10', true, auth(qui)), 404, REFUS.commercialIntrouvable, `${qui} sur un super administrateur non commercial`);
      }
      assert.deepEqual(await primesEnBase(saCom), []);
      for (const [qui, periode] of [['SA', '2026-10'], ['SA2', '2026-11']]) {
        const avant = await idsJournal();
        const prime = await ok(marquer(saCom, periode, true, auth(qui)));
        assert.deepEqual([prime.commercialId, prime.periode, prime.suiviAdministratif], [saCom.id, periode, true], qui);
        assert.deepEqual(await nouvellesEntrees(avant), [{
          domaine: 'REGLAGES', type: 'PRIME_COMMERCIAL', action: 'MODIFICATION', cibleId: saCom.id, cibleLibelle: saCom.name,
          avant: { suiviAdministratif: false }, apres: { suiviAdministratif: true }, detail: `Période ${periode.slice(5)}-${periode.slice(0, 4)}`,
          auteurId: comptes[qui].id, concerneSuperAdmin: true,
        }], qui);
      }
      assert.deepEqual(await primesEnBase(saCom), [['2026-10', true], ['2026-11', true]]);
    });

    // B5 ne retire rien d'autre : l'administration marque toujours la prime d'un autre commercial (comportement d'avant le lot).
    // Écarte : un refus étendu à tout administrateur « aussi commercial » ciblé, ou au directeur sur un commercial.
    test('prime de suivi admise : le super administrateur sur un administrateur « aussi commercial », l’administrateur et le directeur sur un commercial, l’administrateur sur un autre administrateur « aussi commercial », l’administrateur « aussi commercial » sur un commercial ; chaque accord journalisé', async () => {
      const cas = [['SA', 'AD-COM', '2026-03'], ['AD', 'COM', '2026-03'], ['DIR', 'COM', '2026-04'], ['AD', 'AD-COM2', '2026-03'], ['AD-COM', 'COM2', '2026-03']];
      for (const [qui, cibleCle, periode] of cas) {
        const cibleCompte = comptes[cibleCle];
        const avant = await idsJournal();
        const prime = await ok(marquer(cibleCompte, periode, true, auth(qui)));
        assert.deepEqual([prime.commercialId, prime.periode, prime.suiviAdministratif], [cibleCompte.id, periode, true], `${qui} sur ${cibleCle}`);
        const entrees = await nouvellesEntrees(avant);
        assert.deepEqual(entrees.map((e) => [e.type, e.cibleId, e.auteurId, e.concerneSuperAdmin, e.apres]), [['PRIME_COMMERCIAL', cibleCompte.id, comptes[qui].id, false, { suiviAdministratif: true }]], `${qui} sur ${cibleCle}`);
      }
      assert.deepEqual(await primesEnBase(comptes.COM), [['2026-03', true], ['2026-04', true]]);
    });
  });
}
