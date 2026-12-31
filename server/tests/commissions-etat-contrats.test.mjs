// Sous-lot I-4b-3 : état des commissions acquises à une date, avec les commissions de contrats (GET /api/commissions/etat ; cadrage
// d'I-4b-3, version 2, #1080, commentaire 8239484092, § 2 règles 1 à 9, § 4 critères 1 à 6, § 5 tests ; réserve R-I4-5 et textes
// T30 à T33 de l'avis de l'expert-comptable sur le cadrage d'I-4, commentaire 8185077143 ; N-1136-2, N-1138-6 et N-1140-3 des avis
// sur #1136, #1138 et #1140 ; consigne de Claude Code du 31-12-2026 au rédacteur des tests, commit de code 8a63c3e8).
//
// Termes du cadrage (§ 1) : figé (compté avec un montant à un arrêté, contratCompteId), chiffré (non figé, avec un montant au calcul
// indicatif de son mois non arrêté), compté (l'un ou l'autre), sans montant (ni l'un ni l'autre).
//
// Règles éprouvées (cadrage, § 2) :
//  - règle 1 : une unité CONTRAT par contrat compté, hors barème, distincte de la commission du mois ; montant de la ligne figée ou
//    du calcul indicatif, la différence seule pour un contrat qui en remplace un autre, jamais négative ; même montant dans les deux
//    estimations (R-I4-5) ;
//  - règle 2 : retenu si signé au plus tard à la date, le jour même compris, contrat tardif compris ; rattaché au jour de signature :
//    retenu si la signature tombe dans l'exercice de la date ou si son mois dû n'est pas arrêté à la date ; « exercice antérieur »
//    si la signature précède le premier jour de l'exercice ; conséquence M7 ;
//  - règle 3 : groupe selon l'arrêté du mois dû ; ligne figée lue même quand le mois du relevé commence après la date (M6) ;
//  - règle 4 : ligne figée retenue même si le contrat est annulé ensuite ; date retenue : la date actuelle du contrat, la date figée
//    signalée quand elle diffère ; date vidée après le compte : la date figée, signalée ;
//  - règle 5 : « Contrats sans montant », hors des totaux, chaque contrat une fois ; a. tout contrat sans montant signé au plus tard
//    à la date, tardifs déjà listés compris (motif recalculé, M4) ; b. contrat non figé sans date de signature, si la version du
//    jour commissionne son type ; c. contrat sans commercial signé dans un mois non arrêté au plus tard à la date, ou sans date
//    (« commercial à saisir ») ; un contrat sans commercial signé dans un mois arrêté n'est pas listé ; seuls les motifs levables
//    (signature, loyer HT, commercial à saisir) sont marqués ; « exercice antérieur » ;
//  - règle 6 : mois du calcul indicatif étendu au mois de chaque contrat non figé signé au plus tard à la date (mois sans affaire) ;
//  - règle 7 : sans fait générateur réglé, seuls les contrats figés ;
//  - règle 9 : droits inchangés (requireAdmin ; commercial refusé, clé d'intégration refusée).
// Critère 6 : pour un mois non arrêté terminé à la date, commission du mois + commissions de contrat dues à ce mois = montant dû de
// son relevé indicatif − compléments − régularisations ; dans un mois à cheval sur la date, seuls les contrats signés au plus tard
// à la date, égaux dans les deux estimations.
//
// Montants (K1 : version V1 du 01-01-2023, barème plat de 10 % sur les affaires, abonnements en développé à 1 %, locations
// financées à la prise de commande à 150 % ; K2 : abonnements « Aucune », locations à 150 % ; K3 : sans plan). Chaque contrat a une
// commission propre, pour que sa présence, son absence ou son double compte se lisent dans les totaux ; chaque attendu porte en
// commentaire les lectures qu'il écarte. Toutes les sommes attendues sont exactes au centime (entiers de centimes).
//
// Scénario joué dans l'ordre (les arrêtés ne s'annulent pas) : mois civils (« Commande », sans jour de coupure), fuseau de Paris,
// exercice saisi du 01-01-2024 au 31-12-2024 (2025 s'en déduit ; aucun exercice avant le 01-01-2024).
//  1. 01-2024 : contrats et affaire A0, lus chiffrés au mois ouvert, puis premier arrêté (créé le 05-02-2024, jour réécrit en SQL).
//  2. Contrats tardifs (T1 signé dans 01-2024, T2 dans 12-2023, réputé arrêté), mois 02-2024 (affaire A1, contrats, régularisation),
//     contrats sans montant ; arrêté de 02-2024 (créé le 04-03-2024).
//  3. Date corrigée (D1) et vidée (D2), contrats annulés (R1, Q1, E1), ligne ajoutée à C1, contrats qui en remplacent un autre (R2,
//     Q2), alerte du contrat peut-être recréé (C3, C4), mois 03-2024 sans affaire, jamais arrêté ; C5 en 04-2024 (règle 6).
//  4. Sans fait générateur ; état qui ne contient que des contrats sans montant ; droits.
// Plans, versions, attributions, affaires, exercices et jour de création des arrêtés en SQL (mode réplica limité à la transaction),
// comme les fichiers des commissions ; contrats, corrections, annulations, désignations, régularisation et arrêtés par l'API.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, banc d'aides/facture-echeance.mjs). Sans TEST_DATABASE_URL,
// il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, describe } from 'node:test';
import { banc, fr } from './aides/facture-echeance.mjs';

const TITRE = 'Sous-lot I-4b-3 : état des commissions à une date avec les commissions de contrats (figés, chiffrés, tardifs, remplacés, date corrigée ou vidée, sans montant, sans commercial, exercice antérieur, critère 6, sans fait générateur, droits)';

// Messages exacts (gardes, commissions/etat.ts, calcul.ts).
const REFUS = { administration: 'Accès réservé aux administrateurs', session: 'Session expirée ou invalide', authentification: 'Authentification requise' };
const AVERTISSEMENT_SANS_EXERCICE = 'Aucun exercice renseigné ne contient cette date : l’état ne montre que les montants non arrêtés à la date. Pour y ajouter ceux de l’exercice, le super administrateur renseigne la date de clôture de l’exercice (écran Société).';
const AVERTISSEMENT_SANS_FAIT_GENERATEUR = 'Le fait générateur des commissions n’est pas réglé (Administration > Plans commerciaux) : aucune commission n’est calculée.';
// Motifs levables (règle 5 du cadrage : « signature, loyer HT ou commercial à saisir ») ; les autres sont définitifs (T22).
const LEVABLES = ['SIGNATURE_A_SAISIR', 'LOYER_A_SAISIR', 'COMMERCIAL_A_SAISIR'];
const GROUPES = ['ARRETE_AU_PLUS_TARD', 'ARRETE_APRES', 'NON_ARRETE'];
// Somme exacte de montants au centime (entiers de centimes, une seule division) : 11,98 + 12,00 + 18,00 + 14,40 + 36,00 + 11,40
// en flottants binaires n'est pas toujours le nombre décimal attendu.
const centimes = (...montants) => montants.reduce((s, m) => s + Math.round(m * 100), 0) / 100;
const totaux = ({ au = 0, apres = 0, non = 0, anterieur = 0 } = {}) => ({
  groupes: { ARRETE_AU_PLUS_TARD: au, ARRETE_APRES: apres, NON_ARRETE: non }, total: centimes(au, apres, non), dontExerciceAnterieur: anterieur,
});

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('i4b3');
    const SA = () => b.par('SA');
    const autres = {};
    // Comptes, contrats et affaires du scénario, partagés d'un test à l'autre ; noms des contrats par identifiant.
    const s = {};
    const noms = new Map();
    const nom = (id) => noms.get(id) ?? `?${id}`;

    // --- Écritures en mode réplica (déclencheurs muets : plans, affaires, exercices et arrêtés datés du passé) ---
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
    // Exercices déclarés : la liste remplace celle de la base ([début, clôture] en AAAA-MM-JJ).
    const E2024 = ['2024-01-01', '2024-12-31'];
    const exercices = (lignes) => enReplica([['DELETE FROM "ExerciceComptable"'], ...lignes.map(([debut, cloture]) => [
      'INSERT INTO "ExerciceComptable" ("id", "debut", "cloture", "updatedAt") VALUES ($1, $2::date, $3::date, now())', [randomUUID(), debut, cloture],
    ])]);
    // Jour de création d'un arrêté (instant UTC ; jour civil à Paris).
    const dater = (mois, instant) => enReplica([['UPDATE "ArreteCommission" SET "creeLe" = $1::timestamp WHERE "mois" = $2', [instant, mois]]]);
    // Plan du commercial : une version du 01-01-2023, attribuée le même jour.
    const planPour = async (compte, { bareme = [], abonnement, location }) => {
      const plan = { id: randomUUID(), nom: `TEST Plan I-4b-3 ${b.suffixe()}`, version: randomUUID() };
      await enReplica([
        ['INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())', [plan.id, plan.nom, b.secours.id]],
        [`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa",
          "objectifMargeMensuel", "primeObjectifMarge", "primeSuiviAdministratif", "createdById", "recurrentAbonnementMode", "recurrentAbonnementValeur", "recurrentLocationMode",
          "recurrentLocationValeur", "retractationAnnuleCommission")
          VALUES ($1, $2, '2023-01-01'::date, $3::jsonb, '[]'::jsonb, 0, 0, 0, 0, 0, $4, $5, $6::numeric, $7, $8::numeric, false)`,
        [plan.version, plan.id, JSON.stringify(bareme), b.secours.id, abonnement[0], abonnement[1], location[0], location[1]]],
        ['INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, \'2023-01-01\'::date, $4)',
          [randomUUID(), compte.id, plan.id, b.secours.id]],
      ]);
      return plan;
    };
    const nouveauCommercial = async (libelle, plan = null) => {
      const suffixe = b.suffixe();
      const compte = await b.prisma.user.create({ data: { email: `i4b3.${suffixe}@iris.test`, name: `TEST I-4b-3 ${libelle} ${suffixe}`, role: 'COMMERCIAL' } });
      const k = { ...compte, auth: b.entete(b.jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
      if (plan) k.plan = await planPour(k, plan);
      return k;
    };
    // Affaire signée au jour donné (devis accepté, signé à 09:00 UTC, converti en chantier) : chiffre d'affaires à la commande.
    const affaire = async (commercial, libelle, jour, totalHt) => {
      const n = b.suffixe();
      const chantier = { id: randomUUID(), nom: `TEST I-4b-3 ${libelle} ${n}` };
      const devisId = randomUUID(), dossierId = randomUUID();
      await enReplica([
        [`INSERT INTO "Chantier" ("id", "nom", "client", "clientId", "dateDebut", "statut", "budgetGlobalVendu", "baremeReduit", "commercialId", "createdAt", "updatedAt")
          VALUES ($1, $2, $3, $4, $5::timestamp, 'EN_COURS', $6::numeric, false, $7, $5::timestamp, now())`,
        [chantier.id, chantier.nom, b.client.raisonSociale, b.client.id, `${jour}T00:00:00.000Z`, totalHt, commercial.id]],
        [`INSERT INTO "Devis" ("id", "dossierId", "numero", "version", "clientId", "objet", "statut", "totalHt", "totalTva", "totalTtc", "commercialId", "createdAt", "updatedAt")
          VALUES ($1, $2, $3, 1, $4, $5, 'ACCEPTE', $6::numeric, round($6::numeric * 0.2, 2), round($6::numeric * 1.2, 2), $7, $8::timestamp, now())`,
        [devisId, dossierId, `TEST-I4B3-${n}`, b.client.id, `TEST Devis I-4b-3 ${n}`, totalHt, commercial.id, `${jour}T08:00:00.000Z`]],
        ['INSERT INTO "DevisSignature" ("id", "devisId", "enregistreParId", "signataire", "empreinte", "signeLe", "fuseauHoraire") VALUES ($1, $2, $3, \'TEST Signataire I-4b-3\', $4, $5::timestamp, \'Europe/Paris\')',
          [randomUUID(), devisId, b.secours.id, `empreinte-i4b3-${n}`, `${jour}T09:00:00.000Z`]],
        ['INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang") VALUES ($1, $2, $3, \'CHANTIER\', $4, 1)', [randomUUID(), devisId, dossierId, chantier.id]],
      ]);
      return chantier;
    };

    // --- Contrats (l'API) ---
    const L = (prix, quantite = '1') => ({ prixUnitaireHt: prix, quantite });
    // Abonnement mensuel, à échoir, lignes datées du début ; engagement de 12 mois par défaut (null : sans engagement).
    const abonnement = async (cle, { commercial, signature = null, debut, engagement = 12, lignes = [L('100')] }) => {
      const c = await b.creerContrat({
        libelle: `TEST Abonnement I-4b-3 ${cle} ${b.suffixe()}`, commercialId: commercial?.id ?? null, dateSignature: signature, dateDebut: debut, periodiciteFacturationMois: 1,
        terme: 'A_ECHOIR', dureeEngagementMois: engagement, ...(engagement === null ? {} : { reconductionTacite: false }), tauxRemise: null, tauxAugmentation: '0',
        lignes: lignes.map((l) => b.ligne({ dateDebut: debut, ...l })),
      });
      s[cle] = c;
      noms.set(c.id, cle);
      return c;
    };
    // Location financée trimestrielle, 60 mois ; loyer HT par période (null : à saisir).
    const location = async (cle, { commercial, signature, debut, loyer }) => {
      const c = await b.ok(b.appeler('post', '/contrats-recurrents', {
        clientId: b.client.id, type: 'LOCATION', libelle: `TEST Location I-4b-3 ${cle} ${b.suffixe()}`, dateDebut: debut, dateSignature: signature, periodiciteFacturationMois: 3,
        terme: 'A_ECHOIR', dureeEngagementMois: 60, financeurId: autres.financeur.id, numeroDossier: `TEST-DOS-${b.suffixe()}`, loyerHt: loyer, commercialId: commercial.id,
      }), 201);
      s[cle] = c;
      noms.set(c.id, cle);
      return c;
    };
    const annuler = (cle) => b.ok(b.changerStatut(s[cle].id, 'ANNULE'));
    const arreter = async (mois, instant) => {
      await b.ok(b.appeler('post', '/commissions/arretes', { mois }), 201);
      await dater(mois, instant);
    };

    // --- Lectures ---
    const lireEtat = (jour, auth = SA()) => b.appeler('get', `/commissions/etat?date=${fr(jour)}`, undefined, auth);
    // Invariants de toute réponse (cadrage, § 2 règles 1, 3 et 5) : chaque contrat une fois, dans un seul des deux tableaux ; une
    // unité CONTRAT par contrat compté, au montant de sa commission dans les deux estimations, rattachée à son jour de signature,
    // à son mois dû et à son groupe ; aucun contrat signé après la date ; contrats triés par date de signature ; marque « à
    // examiner » sur les seuls motifs levables ; totaux égaux à la somme exacte des unités (hors annulées).
    const invariants = (corps) => {
      const ids = corps.contrats.map((k) => k.contratId), sans = corps.contratsSansMontant.map((k) => k.contratId);
      assert.equal(new Set(ids).size, ids.length, `${corps.date} : chaque contrat compté une fois (${ids.map(nom)})`);
      assert.equal(new Set(sans).size, sans.length, `${corps.date} : chaque contrat sans montant une fois (${sans.map(nom)})`);
      assert.deepEqual(ids.filter((id) => sans.includes(id)).map(nom), [], `${corps.date} : aucun contrat dans les deux tableaux`);
      const unites = corps.unites.filter((u) => u.type === 'CONTRAT');
      assert.deepEqual(unites.map((u) => nom(u.contratId)).sort(), ids.map(nom).sort(), `${corps.date} : une unité CONTRAT par contrat compté`);
      for (const k of corps.contrats) {
        const u = unites.find((x) => x.contratId === k.contratId);
        assert.deepEqual(
          [u.commercialId, u.commercial, u.mois, u.jour, u.moisDu, u.groupe, u.arreteLe, u.exerciceAnterieur, u.aChevalSurLaDate, u.montantMois, u.montantDate, u.annulee],
          [k.commercialId, k.commercial, null, k.jourSignature, k.moisDu, k.groupe, k.arreteLe, k.exerciceAnterieur, false, k.commission, k.commission, false],
          `${corps.date} : unité de ${nom(k.contratId)}`,
        );
        assert.ok(k.jourSignature <= corps.date, `${corps.date} : ${nom(k.contratId)} signé le ${k.jourSignature}`);
      }
      const jours = corps.contrats.map((k) => k.jourSignature);
      assert.deepEqual(jours, [...jours].sort(), `${corps.date} : contrats par date de signature`);
      for (const k of corps.contratsSansMontant) {
        assert.ok(k.jourSignature === null || k.jourSignature <= corps.date, `${corps.date} : ${nom(k.contratId)} sans montant signé le ${k.jourSignature}`);
        assert.equal(k.levable, LEVABLES.includes(k.motif), `${corps.date} : marque de ${nom(k.contratId)} (${k.motif})`);
      }
      const signes = corps.contratsSansMontant.map((k) => k.jourSignature);
      const premierSansDate = signes.indexOf(null);
      assert.ok(premierSansDate === -1 || signes.slice(premierSansDate).every((j) => j === null), `${corps.date} : contrats sans date de signature en dernier`);
      assert.deepEqual(signes.filter((j) => j !== null), signes.filter((j) => j !== null).sort(), `${corps.date} : contrats sans montant par date de signature`);
      const somme = (champ, filtre = () => true) => centimes(...corps.unites.filter((u) => !u.annulee && filtre(u)).map((u) => u[champ]));
      for (const [cle, champ] of [['partMois', 'montantMois'], ['partDate', 'montantDate']]) {
        const t = corps.totaux[cle];
        for (const g of GROUPES) assert.equal(t.groupes[g], somme(champ, (u) => u.groupe === g), `${corps.date} : total ${cle} ${g}`);
        assert.equal(t.total, somme(champ), `${corps.date} : total ${cle}`);
        assert.equal(t.dontExerciceAnterieur, somme(champ, (u) => u.exerciceAnterieur), `${corps.date} : exercice antérieur ${cle}`);
      }
    };
    // État lu par le super administrateur, sans écriture (empreinte de toute la base), invariants vérifiés.
    const etat = async (jour) => {
      const corps = await b.sansEcriture(() => lireEtat(jour), 200, `état au ${fr(jour)}`);
      invariants(corps);
      return corps;
    };
    // Vues comparées aux attendus.
    const vueContrat = (k) => ({
      cle: nom(k.contratId), jour: k.jourSignature, figee: k.jourSignatureFigee, videe: k.signatureVidee, mois: k.mois, moisDu: k.moisDu, statut: k.statutMois,
      tardif: k.tardif, fige: k.fige, groupe: k.groupe, arreteLe: k.arreteLe, anterieur: k.exerciceAnterieur, commission: k.commission,
    });
    const contrats = (corps) => corps.contrats.map(vueContrat);
    const attendu = (cle, { jour = s[cle].dateSignature.slice(0, 10), figee = null, videe = false, mois, moisDu = mois, statut, tardif = false, fige, groupe, arreteLe = null, anterieur = false, commission }) => ({
      cle, jour, figee, videe, mois, moisDu, statut, tardif, fige, groupe, arreteLe, anterieur, commission,
    });
    // Contrats sans montant : comparés triés par date de signature puis par nom (l'ordre des contrats sans date entre eux est un choix
    // de présentation du code, que le cadrage ne fixe pas).
    const vueSans = (k) => ({ cle: nom(k.contratId), jour: k.jourSignature, motif: k.motif, levable: k.levable, mois: k.mois, anterieur: k.exerciceAnterieur, commercialId: k.commercialId });
    const ordreSans = (x, y) => (x.jour ?? '9999').localeCompare(y.jour ?? '9999') || x.cle.localeCompare(y.cle);
    const sansMontant = (corps) => corps.contratsSansMontant.map(vueSans).sort(ordreSans);
    const sans = (cle, motif, { mois = null, anterieur = false, commercial = s.K1 } = {}) => ({
      cle, jour: s[cle].dateSignature ? s[cle].dateSignature.slice(0, 10) : null, motif, levable: LEVABLES.includes(motif), mois, anterieur, commercialId: commercial?.id ?? null,
    });
    const tries = (liste) => [...liste].sort(ordreSans);
    const unitesDe = (corps, compte, moisDu) => corps.unites.filter((u) => u.commercialId === compte.id && (moisDu === undefined || u.moisDu === moisDu))
      .map((u) => [u.type, u.type === 'CONTRAT' ? nom(u.contratId) : u.mois, u.moisDu, u.groupe, u.montantMois, u.montantDate, u.exerciceAnterieur])
      .sort((x, y) => `${x[0]}|${x[1]}`.localeCompare(`${y[0]}|${y[1]}`));
    const totauxDe = (corps, compte) => {
      const c = corps.commerciaux.find((x) => x.commercialId === compte.id);
      assert.ok(c, `${compte.name} : présent dans les totaux (${corps.date})`);
      return { partMois: c.partMois, partDate: c.partDate };
    };
    // Relevé indicatif d'un mois non arrêté (GET /api/commissions), lu sans écriture.
    const releve = async (mois, compte) => {
      const corps = await b.sansEcriture(() => b.appeler('get', `/commissions?mois=${mois}`, undefined, SA()), 200, `relevé ${mois}`);
      const c = corps.commerciaux.find((x) => x.commercial.id === compte.id);
      assert.ok(c, `${compte.name} : relevé ${mois}`);
      return c;
    };
    // Critère 6 : somme exacte des unités MOIS et CONTRAT dues au mois.
    const sommeDuMois = (corps, compte, mois, champ = 'montantMois') =>
      centimes(...corps.unites.filter((u) => u.commercialId === compte.id && u.moisDu === mois && ['MOIS', 'CONTRAT'].includes(u.type)).map((u) => u[champ]));

    before(async () => {
      await b.ok(b.appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null }));
      await exercices([E2024]);
      const clientFinanceur = await b.nouveauClient('financeur I-4b-3');
      autres.financeur = await b.ok(b.appeler('post', '/financeurs', { clientId: clientFinanceur.id }), 201);
      s.K1 = await nouveauCommercial('K1', { bareme: [{ plafond: null, taux: 10 }], abonnement: ['DEVELOPPE', '1'], location: ['PRISE_COMMANDE', '150'] });
      s.K2 = await nouveauCommercial('K2 abonnements à « Aucune »', { abonnement: ['AUCUNE', null], location: ['PRISE_COMMANDE', '150'] });
      s.K3 = await nouveauCommercial('K3 sans plan');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 1. 01-2024 : contrats chiffrés au mois ouvert, puis figés par le premier arrêté.
    // ------------------------------------------------------------------------------------------------------------------------
    // K1, version V1 (1 % en développé), contrats signés en 01-2024, début le 01-02-2024 :
    //  - C1 le 10-01 : 2 × 24,95 € par mois, 24 mois : base 49,90 × 24 = 1 197,60 ; 1 % = 11,976 → 11,98 (écarte : quantité ignorée
    //    5,99 ; commission tronquée 11,97) ;
    //  - D1 le 15-01 : 100,00 × 12 = 1 200,00 → 12,00 ; D2 le 18-01 : 150,00 × 12 → 18,00 ; R1 le 20-01 : 120,00 × 12 → 14,40 ; Q1 le
    //    22-01 : 300,00 × 12 → 36,00 ; E1 le 24-01 : 95,00 × 12 = 1 140,00 → 11,40 ;
    //  - L0 le 25-01 : location financée, loyer HT à saisir (motif levable) ; N2 le 12-01 : abonnement sans commercial ;
    //  - affaire A0 le 05-01-2024, 1 000,00 € au barème plat de 10 % : commission du mois 100,00.
    // Commissions de contrat du mois : 11,98 + 12,00 + 18,00 + 14,40 + 36,00 + 11,40 = 103,78 ; montant dû du relevé indicatif de
    // K1 : 100,00 + 103,78 = 203,78 (critère 6, mois terminé au 31-01-2024 et non arrêté).
    // Écarte : contrats absents de l'état (somme 100,00) ; contrats fondus dans la commission du mois (une seule unité de 203,78) ;
    // contrat sans commercial compté (aucune unité possible) ; N2 non listé alors que son mois est ouvert (règle 5 c).
    test('01-2024 non arrêté : chaque contrat compté est une unité CONTRAT « non arrêtée » à sa commission (11,98 € à 36,00 €), la commission du mois reste à part (100,00 €) ; somme des unités du mois = montant dû du relevé indicatif (203,78 €) ; loyer à saisir et contrat sans commercial listés sans montant, marqués levables', async () => {
      s.A0 = await affaire(s.K1, 'A0', '2024-01-05', '1000.00');
      await abonnement('C1', { commercial: s.K1, signature: '10-01-2024', debut: '01-02-2024', engagement: 24, lignes: [L('24,95', '2')] });
      await abonnement('D1', { commercial: s.K1, signature: '15-01-2024', debut: '01-02-2024', lignes: [L('100')] });
      await abonnement('D2', { commercial: s.K1, signature: '18-01-2024', debut: '01-02-2024', lignes: [L('150')] });
      await abonnement('R1', { commercial: s.K1, signature: '20-01-2024', debut: '01-02-2024', lignes: [L('120')] });
      await abonnement('Q1', { commercial: s.K1, signature: '22-01-2024', debut: '01-02-2024', lignes: [L('300')] });
      await abonnement('E1', { commercial: s.K1, signature: '24-01-2024', debut: '01-02-2024', lignes: [L('95')] });
      await location('L0', { commercial: s.K1, signature: '25-01-2024', debut: '01-02-2024', loyer: null });
      await abonnement('N2', { commercial: null, signature: '12-01-2024', debut: '01-02-2024' });

      const e = await etat('2024-01-31');
      const chiffre = (cle, commission) => attendu(cle, { mois: '2024-01', statut: 'OUVERT', fige: false, groupe: 'NON_ARRETE', commission });
      assert.deepEqual(contrats(e), [chiffre('C1', 11.98), chiffre('D1', 12), chiffre('D2', 18), chiffre('R1', 14.4), chiffre('Q1', 36), chiffre('E1', 11.4)]);
      assert.deepEqual(sansMontant(e), tries([sans('N2', 'COMMERCIAL_A_SAISIR', { mois: '2024-01', commercial: null }), sans('L0', 'LOYER_A_SAISIR', { mois: '2024-01' })]));
      const n2 = e.contratsSansMontant.find((k) => k.contratId === s.N2.id);
      assert.deepEqual([n2.commercial, n2.version, n2.client.id], [null, null, b.client.id], 'N2 : sans commercial ni version');
      // Contrat lu comme au relevé (règle 9) : client, libellé, détail de la base, version.
      const c1 = e.contrats.find((k) => k.contratId === s.C1.id);
      assert.deepEqual([c1.libelle, c1.type, c1.client, c1.commercialId, c1.commercial, c1.jourDebut, c1.mode, c1.valeur, c1.version.id, c1.version.plan.nom],
        [s.C1.libelle, 'ABONNEMENT', { id: b.client.id, nom: b.client.raisonSociale }, s.K1.id, s.K1.name, '2024-02-01', 'DEVELOPPE', 1, s.K1.plan.version, s.K1.plan.nom]);
      // Prix de la période de la ligne : quantité comprise (2 × 24,95 = 49,90), comme au relevé.
      assert.deepEqual([c1.detail.prixPeriode, c1.detail.periodes, c1.detail.base, c1.detail.lignes.map((l) => [l.quantite, l.prixPeriode])], [49.9, 24, 1197.6, [[2, 49.9]]]);
      assert.deepEqual(unitesDe(e, s.K1), [
        ['CONTRAT', 'C1', '2024-01', 'NON_ARRETE', 11.98, 11.98, false], ['CONTRAT', 'D1', '2024-01', 'NON_ARRETE', 12, 12, false], ['CONTRAT', 'D2', '2024-01', 'NON_ARRETE', 18, 18, false],
        ['CONTRAT', 'E1', '2024-01', 'NON_ARRETE', 11.4, 11.4, false], ['CONTRAT', 'Q1', '2024-01', 'NON_ARRETE', 36, 36, false], ['CONTRAT', 'R1', '2024-01', 'NON_ARRETE', 14.4, 14.4, false],
        ['MOIS', '2024-01', '2024-01', 'NON_ARRETE', 100, 100, false],
      ]);
      assert.deepEqual(totauxDe(e, s.K1), { partMois: totaux({ non: 203.78 }), partDate: totaux({ non: 203.78 }) });
      // Critère 6 : unités du mois = montant dû du relevé indicatif, sans complément ni régularisation.
      const r = await releve('2024-01', s.K1);
      assert.deepEqual([r.montantDu, r.totalContrats, r.montantCalcule, r.totalComplements, r.totalRegularisations], [203.78, 103.78, 100, 0, 0]);
      assert.equal(sommeDuMois(e, s.K1, '2024-01'), centimes(r.montantDu, -r.totalComplements, -r.totalRegularisations), 'critère 6 : part du mois');
      assert.equal(sommeDuMois(e, s.K1, '2024-01', 'montantDate'), 203.78, 'critère 6 : part à la date');
    });

    // Premier arrêté (01-2024), créé le 05-02-2024 à Paris. Critère 1 : le contrat figé figure à l'état de toute date égale ou
    // postérieure à sa signature, au groupe de son mois, au même montant ; il n'y figure pas si sa signature suit la date.
    //  - 09-01-2024 (veille de la première signature) : aucun contrat ; 10-01-2024 (jour de la signature de C1) : C1 seul ;
    //  - 04-02-2024 : les six, « arrêté après la date » (arrêté du 05-02) ; 05-02-2024 : les six, « arrêté au plus tard » (jour même) ;
    //  - N2, sans commercial, signé dans un mois désormais arrêté : plus listé (règle 5 c) ; L0, déjà listé sans montant au relevé
    //    figé de 01-2024, reste listé avec son motif recalculé (M4), sous son mois de signature.
    // Écarte : un contrat retenu dès qu'il est figé, quelle que soit sa signature (C1 au 09-01) ; le lendemain exigé (C1 absent au
    // 10-01) ; le groupe du jour de lecture au lieu de celui de la date ; une ligne figée relue au calcul du jour (montants) ; un
    // tardif déjà listé oublié (L0 absent) ; un contrat sans commercial listé à jamais (N2).
    test('critère 1 : contrats figés à l’arrêté de 01-2024 retenus dès leur jour de signature (jour même compris, pas la veille), au groupe de l’arrêté selon la date (après le 04-02, au plus tard le 05-02), au même montant dans les deux estimations ; contrat sans commercial d’un mois arrêté plus listé ; loyer à saisir déjà listé au relevé figé encore listé (M4)', async () => {
      await arreter('2024-01', '2024-02-05T10:00:00.000Z');
      const fige = (cle, commission, groupe) => attendu(cle, { mois: '2024-01', statut: 'ARRETE', fige: true, groupe, arreteLe: '2024-02-05', commission });
      const six = (groupe) => [fige('C1', 11.98, groupe), fige('D1', 12, groupe), fige('D2', 18, groupe), fige('R1', 14.4, groupe), fige('Q1', 36, groupe), fige('E1', 11.4, groupe)];

      const veille = await etat('2024-01-09');
      assert.deepEqual([contrats(veille), sansMontant(veille)], [[], []], 'veille de la signature de C1');
      assert.deepEqual(veille.unites.filter((u) => u.type === 'CONTRAT'), []);
      const jour = await etat('2024-01-10');
      assert.deepEqual(contrats(jour), [fige('C1', 11.98, 'ARRETE_APRES')], 'jour de la signature de C1');
      const avant = await etat('2024-02-04');
      assert.deepEqual(contrats(avant), six('ARRETE_APRES'));
      assert.deepEqual(totauxDe(avant, s.K1), { partMois: totaux({ apres: 203.78 }), partDate: totaux({ apres: 203.78 }) });
      const le = await etat('2024-02-05');
      assert.deepEqual(contrats(le), six('ARRETE_AU_PLUS_TARD'));
      assert.deepEqual(sansMontant(le), [sans('L0', 'LOYER_A_SAISIR', { mois: '2024-01' })]);
      assert.deepEqual(totauxDe(le, s.K1), { partMois: totaux({ au: 203.78 }), partDate: totaux({ au: 203.78 }) });
      // Ligne figée telle que le relevé : version et nom du plan figés, détail.
      const c1 = le.contrats.find((k) => k.contratId === s.C1.id);
      assert.deepEqual([c1.version.id, c1.version.plan.nom, c1.detail.base, c1.commercial], [s.K1.plan.version, s.K1.plan.nom, 1197.6, s.K1.name]);
    });

    // M7 (conséquence de la règle 2) : exercice saisi, le temps du test, du 15-01-2024 au 14-01-2025 ; 01-2024 est à cheval sur son
    // premier jour et arrêté au plus tard le 05-02-2024. La commission du mois (A0, signée le 05-01) est reprise entière, marquée à
    // cheval sur le début ; C1, signé le 10-01, avant le début, n'est pas retenu ; D1, signé le premier jour de l'exercice, l'est,
    // sans marque, comme D2 à E1 : 100,00 + 91,80 = 191,80. Au 04-02-2024 (arrêté après la date), C1 est retenu et marqué
    // « exercice antérieur » (critère 4 pour un contrat figé), D1 non.
    // Écarte : le contrat rattaché à son mois (repris entier comme les affaires, 203,78) ; « exercice antérieur » sans exercice ou
    // pour un contrat signé dans l'exercice ; le premier jour de l'exercice exclu ou marqué (comparaison large, 179,80 au 05-02) ;
    // un contrat exclu alors que son mois dû n'est pas arrêté à la date.
    test('M7 et critère 4 : exercice commencé le 15-01-2024, mois à cheval sur ce début arrêté au plus tard à la date : la commission du mois est reprise entière, le contrat signé le 10-01 n’est pas retenu, celui du premier jour de l’exercice l’est, sans marque ; arrêté après la date, le premier est retenu, marqué « exercice antérieur »', async () => {
      try {
        await exercices([['2024-01-15', '2025-01-14']]);
        const e = await etat('2024-02-05');
        assert.deepEqual(contrats(e).map((k) => [k.cle, k.anterieur]), [['D1', false], ['D2', false], ['R1', false], ['Q1', false], ['E1', false]]);
        const mois = e.unites.find((u) => u.type === 'MOIS' && u.commercialId === s.K1.id);
        assert.deepEqual([mois.mois, mois.groupe, mois.aChevalSurDebut, mois.exerciceAnterieur, mois.montantMois], ['2024-01', 'ARRETE_AU_PLUS_TARD', true, false, 100]);
        assert.deepEqual(totauxDe(e, s.K1), { partMois: totaux({ au: 191.8 }), partDate: totaux({ au: 191.8 }) });
        const apres = await etat('2024-02-04');
        assert.deepEqual(contrats(apres).map((k) => [k.cle, k.groupe, k.anterieur]),
          [['C1', 'ARRETE_APRES', true], ['D1', 'ARRETE_APRES', false], ['D2', 'ARRETE_APRES', false], ['R1', 'ARRETE_APRES', false], ['Q1', 'ARRETE_APRES', false], ['E1', 'ARRETE_APRES', false]]);
        assert.deepEqual(totauxDe(apres, s.K1), { partMois: totaux({ apres: 203.78, anterieur: 11.98 }), partDate: totaux({ apres: 203.78, anterieur: 11.98 }) });
      } finally {
        await exercices([E2024]);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 2. Contrats tardifs, mois 02-2024, contrats sans montant ; arrêté de 02-2024.
    // ------------------------------------------------------------------------------------------------------------------------
    // Créés après l'arrêté de 01-2024 :
    //  - T1, abonnement de K1 signé le 28-01-2024 (mois arrêté) : 80,00 × 12 = 960,00 → 9,60, compté au premier mois ouvert 02-2024 ;
    //  - T2, location de K1 signée le 20-12-2023 (mois réputé arrêté, avant l'exercice) : loyer 300,00 par trimestre, 100,00 par
    //    mois × 150 % = 150,00, compté en 02-2024 ;
    //  - Z1, abonnement de K3 (sans plan) signé le 15-12-2022 : sans montant (SANS_PLAN), jamais listé ;
    //  - 02-2024 : affaire A1 de K1 le 05-02, 2 000,00 € → 200,00 ; C2 de K1 le 12-02, (3 × 19,90 + 45,00) × 36 = 104,70 × 36 =
    //    3 769,20 → 37,692 → 37,69 ; S1 location de K1 le 14-02, loyer à saisir ; S2 abonnement de K1 le 16-02, sans engagement
    //    (SANS_ENGAGEMENT) ; K2A abonnement de K2 le 10-02 (mode « Aucune ») ; K3A abonnement de K3 le 11-02 (SANS_PLAN) ; N1
    //    abonnement sans commercial le 20-02 ; N5 sans commercial le 21-02, annulé ; N3 sans commercial ni signature ; S3 de K1 sans
    //    signature ; K2U de K2 sans signature ; régularisation de K1, +25,50 €, datée du 20-02-2024.
    // Au 29-02-2024 (dernier jour de 02-2024, non arrêté) : unités dues en 02-2024, commission du mois 200,00 + T2 150,00 + T1 9,60 +
    // C2 37,69 = 397,29 ; relevé indicatif : montant dû 422,79 = 397,29 + 25,50 de régularisation (critère 6).
    // Écarte (critère 6) : régularisation comptée parmi les unités du mois (422,79) ; tardifs omis (237,69) ; T2 exclu pour exercice
    // antérieur alors que son mois dû n'est pas arrêté (247,29) ; quantité de C2 ignorée (19,90 + 45,00 = 64,90 × 36 → 23,36).
    // Totaux de K1 : arrêté au plus tard 203,78 (01-2024) ; non arrêté 397,29 + 25,50 = 422,79 ; total 626,57 ; dont exercice
    // antérieur 150,00 (T2, signé avant le 01-01-2024).
    test('contrats tardifs chiffrés au premier mois ouvert (critère 2) : groupe « non arrêté », rattachés à leur jour de signature (T1 en 01-2024, T2 en 12-2023, « exercice antérieur ») ; critère 6 sur 02-2024 (397,29 € = 422,79 € − 25,50 € de régularisation) ; contrats sans montant : définitifs et levables, tardifs, sans plan, sans engagement, sans signature, sans commercial ; version « Aucune » et contrat annulé non listés', async () => {
      await abonnement('T1', { commercial: s.K1, signature: '28-01-2024', debut: '01-02-2024', lignes: [L('80')] });
      await location('T2', { commercial: s.K1, signature: '20-12-2023', debut: '01-01-2024', loyer: '300' });
      await abonnement('Z1', { commercial: s.K3, signature: '15-12-2022', debut: '01-01-2023' });
      s.A1 = await affaire(s.K1, 'A1', '2024-02-05', '2000.00');
      await abonnement('C2', { commercial: s.K1, signature: '12-02-2024', debut: '01-03-2024', engagement: 36, lignes: [L('19,90', '3'), L('45')] });
      await location('S1', { commercial: s.K1, signature: '14-02-2024', debut: '01-03-2024', loyer: null });
      await abonnement('S2', { commercial: s.K1, signature: '16-02-2024', debut: '01-03-2024', engagement: null });
      await abonnement('K2A', { commercial: s.K2, signature: '10-02-2024', debut: '01-03-2024' });
      await abonnement('K3A', { commercial: s.K3, signature: '11-02-2024', debut: '01-03-2024' });
      await abonnement('N1', { commercial: null, signature: '20-02-2024', debut: '01-03-2024' });
      await abonnement('N5', { commercial: null, signature: '21-02-2024', debut: '01-03-2024' });
      await annuler('N5');
      await abonnement('N3', { commercial: null, debut: '01-03-2024' });
      await abonnement('S3', { commercial: s.K1, debut: '01-03-2024' });
      await abonnement('K2U', { commercial: s.K2, debut: '01-03-2024' });
      s.REG = (await b.ok(b.appeler('post', '/commissions/regularisations', { commercialId: s.K1.id, montant: '25.50', motif: 'TEST régularisation I-4b-3', jour: '20-02-2024' }), 201)).regularisation;

      const e = await etat('2024-02-29');
      const fige = (cle, commission) => attendu(cle, { mois: '2024-01', statut: 'ARRETE', fige: true, groupe: 'ARRETE_AU_PLUS_TARD', arreteLe: '2024-02-05', commission });
      assert.deepEqual(contrats(e), [
        attendu('T2', { mois: '2023-12', moisDu: '2024-02', statut: 'REPUTE_ARRETE', tardif: true, fige: false, groupe: 'NON_ARRETE', anterieur: true, commission: 150 }),
        fige('C1', 11.98), fige('D1', 12), fige('D2', 18), fige('R1', 14.4), fige('Q1', 36), fige('E1', 11.4),
        attendu('T1', { mois: '2024-01', moisDu: '2024-02', statut: 'ARRETE', tardif: true, fige: false, groupe: 'NON_ARRETE', commission: 9.6 }),
        attendu('C2', { mois: '2024-02', statut: 'OUVERT', fige: false, groupe: 'NON_ARRETE', commission: 37.69 }),
      ]);
      assert.deepEqual(sansMontant(e), tries([
        sans('Z1', 'SANS_PLAN', { mois: '2022-12', anterieur: true, commercial: s.K3 }), sans('L0', 'LOYER_A_SAISIR', { mois: '2024-01' }),
        sans('K3A', 'SANS_PLAN', { mois: '2024-02', commercial: s.K3 }), sans('S1', 'LOYER_A_SAISIR', { mois: '2024-02' }), sans('S2', 'SANS_ENGAGEMENT', { mois: '2024-02' }),
        sans('N1', 'COMMERCIAL_A_SAISIR', { mois: '2024-02', commercial: null }), sans('N3', 'COMMERCIAL_A_SAISIR', { commercial: null }), sans('S3', 'SIGNATURE_A_SAISIR'),
      ]));
      const s3 = e.contratsSansMontant.find((k) => k.contratId === s.S3.id);
      assert.deepEqual([s3.commercial, s3.version?.id, s3.jourSignature, s3.mois], [s.K1.name, s.K1.plan.version, null, null], 'S3 : version du jour, sans mois');
      assert.deepEqual(unitesDe(e, s.K1, '2024-02'), [
        ['CONTRAT', 'C2', '2024-02', 'NON_ARRETE', 37.69, 37.69, false], ['CONTRAT', 'T1', '2024-02', 'NON_ARRETE', 9.6, 9.6, false], ['CONTRAT', 'T2', '2024-02', 'NON_ARRETE', 150, 150, true],
        ['MOIS', '2024-02', '2024-02', 'NON_ARRETE', 200, 200, false], ['REGULARISATION', null, '2024-02', 'NON_ARRETE', 25.5, 25.5, false],
      ]);
      assert.deepEqual(totauxDe(e, s.K1), { partMois: totaux({ au: 203.78, non: 422.79, anterieur: 150 }), partDate: totaux({ au: 203.78, non: 422.79, anterieur: 150 }) });
      // Aucune unité pour K2 ni K3 (mode « Aucune », sans plan).
      assert.deepEqual(e.unites.filter((u) => [s.K2.id, s.K3.id].includes(u.commercialId)), []);
      // Critère 6.
      const r = await releve('2024-02', s.K1);
      assert.deepEqual([r.montantDu, r.totalContrats, r.montantCalcule, r.totalComplements, r.totalRegularisations], [422.79, 197.29, 200, 0, 25.5]);
      assert.equal(sommeDuMois(e, s.K1, '2024-02'), centimes(r.montantDu, -r.totalComplements, -r.totalRegularisations), 'critère 6 : part du mois');
      assert.equal(sommeDuMois(e, s.K1, '2024-02'), 397.29);
      assert.equal(sommeDuMois(e, s.K1, '2024-02', 'montantDate'), 397.29, 'critère 6 : part à la date');
    });

    // Critère 2, première partie, et règle 2 : au 31-01-2024, T1 (signé le 28-01, compté en 02-2024, mois qui commence après la date)
    // est retenu, rattaché à son jour ; T2 aussi, « exercice antérieur ». C2 (12-02), A1 et la régularisation (20-02) suivent la date.
    // Totaux de K1 : arrêté après 203,78 ; non arrêté 150,00 + 9,60 = 159,60 ; dont exercice antérieur 150,00.
    // Au 31-12-2023, aucun exercice ne contient la date : seuls les montants non arrêtés (T2), sans marque « exercice antérieur ».
    // Écarte : un contrat tardif rattaché au mois où il est compté (absent au 31-01) ; « exercice antérieur » sans exercice.
    test('critère 2 et règle 2 : au 31-01-2024, les contrats tardifs comptés en 02-2024 sont retenus d’après leur jour de signature ; au 31-12-2023, sans exercice, seul le contrat non arrêté signé au plus tard à la date, sans marque « exercice antérieur »', async () => {
      const e = await etat('2024-01-31');
      assert.deepEqual(contrats(e).map((k) => [k.cle, k.groupe, k.anterieur, k.commission]), [
        ['T2', 'NON_ARRETE', true, 150], ['C1', 'ARRETE_APRES', false, 11.98], ['D1', 'ARRETE_APRES', false, 12], ['D2', 'ARRETE_APRES', false, 18], ['R1', 'ARRETE_APRES', false, 14.4],
        ['Q1', 'ARRETE_APRES', false, 36], ['E1', 'ARRETE_APRES', false, 11.4], ['T1', 'NON_ARRETE', false, 9.6],
      ]);
      assert.deepEqual(sansMontant(e), tries([sans('Z1', 'SANS_PLAN', { mois: '2022-12', anterieur: true, commercial: s.K3 }), sans('L0', 'LOYER_A_SAISIR', { mois: '2024-01' }),
        sans('N3', 'COMMERCIAL_A_SAISIR', { commercial: null }), sans('S3', 'SIGNATURE_A_SAISIR')]));
      assert.deepEqual(totauxDe(e, s.K1), { partMois: totaux({ apres: 203.78, non: 159.6, anterieur: 150 }), partDate: totaux({ apres: 203.78, non: 159.6, anterieur: 150 }) });

      const sansExercice = await etat('2023-12-31');
      assert.deepEqual([sansExercice.exercice, sansExercice.avertissements], [null, [AVERTISSEMENT_SANS_EXERCICE]]);
      assert.deepEqual(contrats(sansExercice), [attendu('T2', { mois: '2023-12', moisDu: '2024-02', statut: 'REPUTE_ARRETE', tardif: true, fige: false, groupe: 'NON_ARRETE', commission: 150 })]);
      assert.deepEqual(sansMontant(sansExercice), tries([sans('Z1', 'SANS_PLAN', { mois: '2022-12', commercial: s.K3 }), sans('N3', 'COMMERCIAL_A_SAISIR', { commercial: null }), sans('S3', 'SIGNATURE_A_SAISIR')]));
    });

    // Sans exercice saisi (le temps du test) : au 29-02-2024, seuls les contrats dont le mois dû n'est pas arrêté à la date (T2, T1,
    // C2), sans marque « exercice antérieur » ; les contrats figés à l'arrêté du 05-02 ne sont pas retenus. Totaux de K1 : non
    // arrêté 422,79, rien d'autre. Écarte : des contrats figés retenus sans exercice (+103,78) ; T2 marqué sans exercice.
    test('sans exercice saisi : seuls les contrats non arrêtés à la date, sans marque « exercice antérieur », avec l’avertissement', async () => {
      try {
        await exercices([]);
        const e = await etat('2024-02-29');
        assert.deepEqual([e.exercice, e.avertissements], [null, [AVERTISSEMENT_SANS_EXERCICE]]);
        assert.deepEqual(contrats(e).map((k) => [k.cle, k.groupe, k.anterieur]), [['T2', 'NON_ARRETE', false], ['T1', 'NON_ARRETE', false], ['C2', 'NON_ARRETE', false]]);
        assert.deepEqual(totauxDe(e, s.K1), { partMois: totaux({ non: 422.79 }), partDate: totaux({ non: 422.79 }) });
        assert.ok(e.contratsSansMontant.every((k) => !k.exerciceAnterieur), 'aucune marque sans exercice');
      } finally {
        await exercices([E2024]);
      }
    });

    // Arrêté de 02-2024, créé le 04-03-2024 : T1 et T2 figés (TARDIF) au relevé de 02-2024, mois qui commence après le 31-01-2024.
    //  - 31-01-2024 : T1 et T2 au groupe « arrêté après la date » (M6), figés, tardifs, mois d'origine et mois dû ;
    //  - 03-03-2024 : T2 retenu (arrêté après la date), « exercice antérieur » ;
    //  - 04-03-2024 : T2 n'est plus retenu (signé avant l'exercice, mois dû arrêté au plus tard à la date : règle 2) ; T1 et C2 « arrêté
    //    au plus tard ».
    // Écarte : une ligne figée lue seulement si son mois commence au plus tard à la date (T1 absent au 31-01) ; T2 retenu pour toute
    // date (rattaché au mois dû de 02-2024, dans l'exercice) ; groupe de T1 « non arrêté » après son arrêté.
    test('critère 2, seconde partie (M6) : contrat tardif figé au relevé de 02-2024, arrêté le 04-03-2024, au groupe « arrêté après la date » au 31-01-2024 ; le contrat signé avant l’exercice n’est plus retenu dès que son mois dû est arrêté au plus tard à la date', async () => {
      await arreter('2024-02', '2024-03-04T10:00:00.000Z');
      const t1 = (groupe) => attendu('T1', { mois: '2024-01', moisDu: '2024-02', statut: 'ARRETE', tardif: true, fige: true, groupe, arreteLe: '2024-03-04', commission: 9.6 });
      const t2 = (groupe) => attendu('T2', { mois: '2023-12', moisDu: '2024-02', statut: 'REPUTE_ARRETE', tardif: true, fige: true, groupe, arreteLe: '2024-03-04', anterieur: true, commission: 150 });
      const e31 = await etat('2024-01-31');
      assert.deepEqual(contrats(e31).filter((k) => ['T1', 'T2'].includes(k.cle)), [t2('ARRETE_APRES'), t1('ARRETE_APRES')]);
      assert.deepEqual(totauxDe(e31, s.K1), { partMois: totaux({ apres: 363.38, anterieur: 150 }), partDate: totaux({ apres: 363.38, anterieur: 150 }) });
      const e03 = await etat('2024-03-03');
      assert.deepEqual(contrats(e03).filter((k) => ['T1', 'T2', 'C2'].includes(k.cle)).map((k) => [k.cle, k.groupe, k.anterieur]), [['T2', 'ARRETE_APRES', true], ['T1', 'ARRETE_APRES', false], ['C2', 'ARRETE_APRES', false]]);
      const e04 = await etat('2024-03-04');
      assert.deepEqual(contrats(e04).filter((k) => ['T1', 'T2', 'C2'].includes(k.cle)), [t1('ARRETE_AU_PLUS_TARD'),
        attendu('C2', { mois: '2024-02', statut: 'ARRETE', fige: true, groupe: 'ARRETE_AU_PLUS_TARD', arreteLe: '2024-03-04', commission: 37.69 })]);
      // N1, sans commercial, signé dans 02-2024 désormais arrêté : plus listé (règle 5 c).
      assert.ok(!e04.contratsSansMontant.some((k) => k.contratId === s.N1.id), 'N1 plus listé après l’arrêté de son mois');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 3. Date corrigée et vidée, contrats annulés, copie figée, remplacement, alerte, mois 03-2024 sans affaire.
    // ------------------------------------------------------------------------------------------------------------------------
    // Après l'arrêté de 02-2024 (03-2024 ouvert) :
    //  - D1 (figé, signé le 15-01) : date corrigée au 05-03-2024 ; D2 (figé, signé le 18-01) : date vidée ;
    //  - C1 : une ligne de 500,00 € par mois ajoutée au début (recalculé, il vaudrait (49,90 + 500,00) × 24 × 1 % = 131,98) ;
    //  - R1, Q1 et E1 annulés ; R2 (08-03-2024, 210,00 × 12 = 2 520,00 → 25,20) désigne R1 (14,40) : différence 10,80 ; Q2 (09-03-2024,
    //    100,00 × 12 → 12,00) désigne Q1 (36,00) : différence −24,00, comptée 0,00 ; C4 (10-03-2024, 75,00 × 12 → 9,00) et C3 (11-03-2024,
    //    59,90 × 24 = 1 437,60 → 14,376 → 14,38) ne désignent rien : alerte du contrat E1, annulé, compté en 01-2024, remplacé par aucun ;
    //  - N4 : sans commercial, signé le 25-03-2024.
    // Au 04-03-2024 : D1 n'est pas retenu (signature actuelle le 05-03), alors que sa date figée (15-01) précède la date ; D2 retenu à sa
    // date figée, signalée « vidée » ; R1, Q1 et E1, annulés ensuite, restent retenus à leur montant figé ; C1 à 11,98.
    // Écarte : la date figée retenue pour D1 (présent au 04-03) ; D2 omis faute de date, ou listé « signature à saisir » ; une ligne
    // figée d'un contrat annulé retirée (R1, Q1, E1) ; C1 relu au calcul du jour (131,98).
    test('date corrigée et date vidée après le compte (N-1140-3) : date actuelle retenue, date figée signalée ; ligne figée d’un contrat annulé ensuite retenue ; ligne figée inchangée par une modification du contrat', async () => {
      const corriger = (cle, dateSignature) => b.ok(b.modifierContrat(s[cle].id, { dateSignature }));
      await corriger('D1', '05-03-2024');
      await corriger('D2', null);
      await b.ok(b.ajouterLigne(s.C1.id, b.ligne({ prixUnitaireHt: '500', dateDebut: '01-02-2024' })), 201);
      for (const cle of ['R1', 'Q1', 'E1']) await annuler(cle);

      const e = await etat('2024-03-04');
      const fige = (cle, commission, extra = {}) => attendu(cle, { mois: '2024-01', statut: 'ARRETE', fige: true, groupe: 'ARRETE_AU_PLUS_TARD', arreteLe: '2024-02-05', commission, ...extra });
      assert.deepEqual(contrats(e).filter((k) => k.moisDu === '2024-01'), [
        fige('C1', 11.98), fige('D2', 18, { jour: '2024-01-18', figee: '2024-01-18', videe: true }), fige('R1', 14.4), fige('Q1', 36), fige('E1', 11.4),
      ]);
      const c1 = e.contrats.find((k) => k.contratId === s.C1.id);
      assert.deepEqual([c1.detail.prixPeriode, c1.detail.base, c1.detail.lignes.length], [49.9, 1197.6, 1], 'C1 : détail figé');
      assert.ok(!e.contratsSansMontant.some((k) => [s.D1.id, s.D2.id].includes(k.contratId)), 'D1 et D2, figés, jamais listés sans montant');

      const e05 = await etat('2024-03-05');
      assert.deepEqual(contrats(e05).find((k) => k.cle === 'D1'), fige('D1', 12, { jour: '2024-03-05', figee: '2024-01-15' }));
    });

    // Au 10-03-2024 (03-2024 non arrêté, à cheval sur la date) : R2 (10,80, différence seule, critère 3), Q2 (0,00, jamais négative),
    // C4 (signé le jour même, 9,00) retenus ; C3, signé le lendemain, non. Chaque unité de contrat vaut sa commission dans les deux
    // estimations ; aucune commission du mois pour 03-2024 (mois sans affaire). R1 + R2 = 25,20, la commission de R2 ; Q1 + Q2 =
    // 36,00. Totaux de K1 : arrêté au plus tard 203,78 (01-2024) + 200,00 + 9,60 + 37,69 + 25,50 (02-2024, sans T2) = 476,57 ; non
    // arrêté 10,80 + 0,00 + 9,00 = 19,80 ; total 496,37.
    // Écarte : R2 à sa commission entière (25,20 : total 510,77) ; Q2 négatif (−24,00) ; C3 retenu (14,38) ; C4 exclu le jour de sa
    // signature ; part à la date d'un contrat calculée au prorata des jours du mois ; T2 retenu (+150,00).
    test('critère 3 et mois à cheval (critère 6) : contrat qui en remplace un autre compté pour la différence (10,80 €), jamais négative (0,00 €) ; contrat signé le jour même retenu, le lendemain non ; montants égaux dans les deux estimations ; mois sans affaire avec des contrats ; alerte du contrat peut-être recréé', async () => {
      const motif = 'TEST désignation du contrat remplacé I-4b-3';
      await abonnement('R2', { commercial: s.K1, signature: '08-03-2024', debut: '01-04-2024', lignes: [L('210')] });
      await b.ok(b.appeler('patch', `/contrats-recurrents/${s.R2.id}/remplacement`, { remplaceContratId: s.R1.id, motif }));
      await abonnement('Q2', { commercial: s.K1, signature: '09-03-2024', debut: '01-04-2024', lignes: [L('100')] });
      await b.ok(b.appeler('patch', `/contrats-recurrents/${s.Q2.id}/remplacement`, { remplaceContratId: s.Q1.id, motif }));
      await abonnement('C4', { commercial: s.K1, signature: '10-03-2024', debut: '01-04-2024', lignes: [L('75')] });
      await abonnement('C3', { commercial: s.K1, signature: '11-03-2024', debut: '01-04-2024', engagement: 24, lignes: [L('59,90')] });
      await abonnement('N4', { commercial: null, signature: '25-03-2024', debut: '01-04-2024' });

      const e = await etat('2024-03-10');
      assert.equal(e.moisACheval?.mois, '2024-03', '03-2024 à cheval sur la date');
      const chiffre = (cle, commission) => attendu(cle, { mois: '2024-03', statut: 'OUVERT', fige: false, groupe: 'NON_ARRETE', commission });
      assert.deepEqual(contrats(e).filter((k) => k.moisDu === '2024-03'), [chiffre('R2', 10.8), chiffre('Q2', 0), chiffre('C4', 9)]);
      const lu = (cle) => e.contrats.find((k) => k.contratId === s[cle].id);
      assert.deepEqual(lu('R2').detail.remplacement, { contratId: s.R1.id, libelle: s.R1.libelle, mois: '2024-01', commissionCalculee: 25.2, commissionComptee: 14.4, difference: 10.8 });
      assert.deepEqual(lu('Q2').detail.remplacement, { contratId: s.Q1.id, libelle: s.Q1.libelle, mois: '2024-01', commissionCalculee: 12, commissionComptee: 36, difference: -24 });
      assert.equal(centimes(lu('R1').commission, lu('R2').commission), 25.2, 'R1 + R2 : la commission de R2');
      assert.equal(centimes(lu('Q1').commission, lu('Q2').commission), 36, 'Q1 + Q2 : la commission déjà comptée');
      // Alerte (T27 a et I-4b-2b) : C4 ne désigne rien ; E1, annulé, compté pour K1 chez le même client, remplacé par aucun.
      assert.deepEqual(lu('C4').alerteRemplacement, { libelle: s.E1.libelle, mois: '2024-01' });
      assert.equal(lu('R2').alerteRemplacement, undefined, 'R2 désigne R1 : aucune alerte');
      assert.deepEqual(contrats(e).find((k) => k.cle === 'D1'), attendu('D1', { jour: '2024-03-05', figee: '2024-01-15', mois: '2024-01', statut: 'ARRETE', fige: true, groupe: 'ARRETE_AU_PLUS_TARD', arreteLe: '2024-02-05', commission: 12 }));
      assert.ok(!contrats(e).some((k) => ['C3', 'T2'].includes(k.cle)), 'C3 (lendemain) et T2 (exercice antérieur, mois arrêté) non retenus');
      assert.deepEqual(unitesDe(e, s.K1, '2024-03'), [
        ['CONTRAT', 'C4', '2024-03', 'NON_ARRETE', 9, 9, false], ['CONTRAT', 'Q2', '2024-03', 'NON_ARRETE', 0, 0, false], ['CONTRAT', 'R2', '2024-03', 'NON_ARRETE', 10.8, 10.8, false],
      ]);
      assert.deepEqual(totauxDe(e, s.K1), { partMois: totaux({ au: 476.57, non: 19.8 }), partDate: totaux({ au: 476.57, non: 19.8 }) });
      // N4, signé après la date : non listé.
      assert.ok(!e.contratsSansMontant.some((k) => k.contratId === s.N4.id), 'N4 signé après la date');
    });

    // Au 31-03-2024 (03-2024 terminé, non arrêté) : unités dues en 03-2024 = R2 10,80 + Q2 0,00 + C4 9,00 + C3 14,38 = 34,18 = montant
    // dû du relevé indicatif (aucune affaire, aucun complément, aucune régularisation ; critère 6). D1, dont la date corrigée tombe en
    // 03-2024, n'y est pas recompté (34,18, et non 46,18). Contrats sans montant : tardifs déjà listés (Z1, L0, K3A, S1, S2) avec leur
    // motif recalculé, N4 (sans commercial, mois ouvert), N3 et S3 sans signature ; ni N1 ni N2 (mois arrêtés), ni K2A ni K2U (mode
    // « Aucune »), ni N5 (annulé), ni D1 ni D2 (figés).
    // Écarte : D1 recompté au mois de sa nouvelle date (46,18) ; C3 sans son alerte ; un tardif déjà listé omis.
    test('critère 6 sur 03-2024, mois sans affaire : unités des contrats = montant dû du relevé indicatif (34,18 €), contrat à la date corrigée jamais recompté ; critère 5 : chaque contrat sans montant une fois, motifs levables seuls marqués', async () => {
      const e = await etat('2024-03-31');
      const r = await releve('2024-03', s.K1);
      assert.deepEqual([r.montantDu, r.totalContrats, r.montantCalcule, r.totalComplements, r.totalRegularisations], [34.18, 34.18, 0, 0, 0]);
      assert.equal(sommeDuMois(e, s.K1, '2024-03'), centimes(r.montantDu, -r.totalComplements, -r.totalRegularisations), 'critère 6');
      assert.equal(sommeDuMois(e, s.K1, '2024-03'), 34.18);
      assert.ok(!e.unites.some((u) => u.type === 'MOIS' && u.mois === '2024-03'), 'aucune commission du mois pour 03-2024');
      const c3 = e.contrats.find((k) => k.contratId === s.C3.id);
      assert.deepEqual([c3.commission, c3.alerteRemplacement], [14.38, { libelle: s.E1.libelle, mois: '2024-01' }]);
      assert.deepEqual(sansMontant(e), tries([
        sans('Z1', 'SANS_PLAN', { mois: '2022-12', anterieur: true, commercial: s.K3 }), sans('L0', 'LOYER_A_SAISIR', { mois: '2024-01' }),
        sans('K3A', 'SANS_PLAN', { mois: '2024-02', commercial: s.K3 }), sans('S1', 'LOYER_A_SAISIR', { mois: '2024-02' }), sans('S2', 'SANS_ENGAGEMENT', { mois: '2024-02' }),
        sans('N4', 'COMMERCIAL_A_SAISIR', { mois: '2024-03', commercial: null }), sans('N3', 'COMMERCIAL_A_SAISIR', { commercial: null }), sans('S3', 'SIGNATURE_A_SAISIR'),
      ]));
    });

    // Règle 6 : C5, abonnement de K1 signé le 15-04-2024, 66,00 × 12 = 792,00 → 7,92. Au 15-05-2024, le premier mois ouvert est
    // 03-2024 et la date tombe en 05-2024 : 04-2024 n'est calculé que parce qu'un contrat non figé y est signé au plus tard à la date.
    // C5 y figure, non arrêté ; aucune commission du mois pour 04-2024 (mois sans affaire) ; unités dues en 04-2024 = 7,92 = montant
    // dû de son relevé indicatif (critère 6). Écarte : le mois du contrat non calculé (C5 absent, total non arrêté 34,18) ; C5
    // rattaché au premier mois ouvert ou au mois de la date.
    test('règle 6 : un mois sans affaire, ni premier mois ouvert ni mois de la date, est calculé pour le contrat qui y est signé (7,92 €, critère 6)', async () => {
      await abonnement('C5', { commercial: s.K1, signature: '15-04-2024', debut: '01-05-2024', lignes: [L('66')] });
      const e = await etat('2024-05-15');
      assert.equal(e.moisACheval?.mois, '2024-05', '05-2024 à cheval sur la date');
      assert.deepEqual(contrats(e).filter((k) => !k.fige).map((k) => [k.cle, k.moisDu, k.groupe, k.commission]),
        [['R2', '2024-03', 'NON_ARRETE', 10.8], ['Q2', '2024-03', 'NON_ARRETE', 0], ['C4', '2024-03', 'NON_ARRETE', 9], ['C3', '2024-03', 'NON_ARRETE', 14.38], ['C5', '2024-04', 'NON_ARRETE', 7.92]]);
      assert.deepEqual(contrats(e).find((k) => k.cle === 'C5'), attendu('C5', { mois: '2024-04', statut: 'OUVERT', fige: false, groupe: 'NON_ARRETE', commission: 7.92 }));
      assert.deepEqual(unitesDe(e, s.K1, '2024-04'), [['CONTRAT', 'C5', '2024-04', 'NON_ARRETE', 7.92, 7.92, false]]);
      const r = await releve('2024-04', s.K1);
      assert.deepEqual([r.montantDu, r.totalContrats, r.montantCalcule], [7.92, 7.92, 0]);
      assert.equal(sommeDuMois(e, s.K1, '2024-04'), centimes(r.montantDu, -r.totalComplements, -r.totalRegularisations), 'critère 6');
      assert.deepEqual(totauxDe(e, s.K1), { partMois: totaux({ au: 476.57, non: 42.1 }), partDate: totaux({ au: 476.57, non: 42.1 }) });
    });

    // Critère 4 : au 31-01-2025 (exercice 2025, déduit), R2, Q2, C4 et C3, signés en 2024 et comptés au mois 03-2024 non arrêté, et C5
    // (04-2024, non arrêté) sont retenus et marqués « exercice antérieur » : 34,18 + 7,92 = 42,10 en tout, dont 42,10 d'exercice
    // antérieur ; les contrats figés à des mois arrêtés au plus tard à la date ne le sont pas. Les contrats sans montant signés en
    // 2024 et avant sont marqués « exercice antérieur » ; ceux sans signature ne le sont pas.
    // Écarte : contrats de l'exercice antérieur exclus quel que soit leur mois dû (0,00) ; figés repris (+476,57) ; marque absente.
    test('critère 4 : au 31-01-2025, les contrats signés en 2024 et comptés à un mois non arrêté sont retenus, marqués « exercice antérieur » ; les contrats figés à un mois arrêté au plus tard à la date ne le sont pas', async () => {
      const e = await etat('2025-01-31');
      assert.deepEqual(e.exercice, { debut: '2025-01-01', cloture: '2025-12-31' });
      const chiffre = (cle, commission) => attendu(cle, { mois: '2024-03', statut: 'OUVERT', fige: false, groupe: 'NON_ARRETE', anterieur: true, commission });
      assert.deepEqual(contrats(e), [chiffre('R2', 10.8), chiffre('Q2', 0), chiffre('C4', 9), chiffre('C3', 14.38),
        attendu('C5', { mois: '2024-04', statut: 'OUVERT', fige: false, groupe: 'NON_ARRETE', anterieur: true, commission: 7.92 })]);
      assert.deepEqual(totauxDe(e, s.K1), { partMois: totaux({ non: 42.1, anterieur: 42.1 }), partDate: totaux({ non: 42.1, anterieur: 42.1 }) });
      assert.deepEqual(sansMontant(e).map((k) => [k.cle, k.anterieur]), [['Z1', true], ['L0', true], ['K3A', true], ['S1', true], ['S2', true], ['N4', true], ['N3', false], ['S3', false]]);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 4. Sans fait générateur ; état qui ne contient que des contrats sans montant ; droits.
    // ------------------------------------------------------------------------------------------------------------------------
    // Règle 7 : fait générateur vidé le temps du test ; au 31-03-2024, aucun calcul indicatif : ni contrat chiffré (R2, Q2, C4, C3) ni
    // contrat sans montant, sans commercial compris ; les contrats figés restent (C1, D1, D2, R1, Q1, E1, T1, C2 ; T2 non retenu, règle
    // 2). Totaux de K1 : 100,00 + 103,78 + 200,00 + 9,60 + 37,69 + 25,50 = 476,57, tout « arrêté au plus tard ».
    // Écarte : contrats figés retirés sans fait générateur ; contrats chiffrés ou sans montant gardés.
    test('sans fait générateur réglé (règle 7) : seuls les contrats figés, aucun contrat chiffré ni sans montant', async () => {
      try {
        await b.ok(b.appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: null, jourCoupure: null }));
        const e = await etat('2024-03-31');
        assert.deepEqual(e.avertissements, [AVERTISSEMENT_SANS_FAIT_GENERATEUR]);
        assert.deepEqual(contrats(e).map((k) => [k.cle, k.fige]), [['C1', true], ['D2', true], ['R1', true], ['Q1', true], ['E1', true], ['T1', true], ['C2', true], ['D1', true]]);
        assert.deepEqual(e.contratsSansMontant, []);
        assert.deepEqual(totauxDe(e, s.K1), { partMois: totaux({ au: 476.57 }), partDate: totaux({ au: 476.57 }) });
      } finally {
        await b.ok(b.appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null }));
      }
    });

    // Au 31-12-2022, avant tout exercice et tout contrat compté : l'état ne contient que des contrats sans montant (Z1, signé le
    // 15-12-2022, N3 et S3 sans signature) ; aucune unité, aucune ligne, aucun contrat compté, totaux nuls. Écarte : contrats sans
    // montant tus faute d'unité ; un contrat signé après la date listé (L0, K3A, S1, S2, N4).
    test('état qui ne contient que des contrats sans montant : aucune unité ni contrat compté, totaux nuls, contrats sans montant listés', async () => {
      const e = await etat('2022-12-31');
      assert.deepEqual([e.unites, e.lignes, e.contrats, e.commerciaux], [[], [], [], []]);
      assert.deepEqual(e.totaux, { partMois: totaux(), partDate: totaux() });
      assert.deepEqual(sansMontant(e), tries([sans('Z1', 'SANS_PLAN', { mois: '2022-12', commercial: s.K3 }), sans('N3', 'COMMERCIAL_A_SAISIR', { commercial: null }), sans('S3', 'SIGNATURE_A_SAISIR')]));
    });

    // Règle 9 : droits inchangés (requireAdmin, en session). Le commercial des contrats (K1), le commercial du banc et les autres
    // comptes hors de l'administration : 403, rien d'écrit ; sans session et par une clé d'intégration : 401 ; aucune route /api/v1 ;
    // l'administrateur (aussi commercial ou non) et le directeur lisent le même état que le super administrateur, contrats compris.
    // Écarte : le commercial qui lirait ses contrats dans l'état ; une clé admise ; une réponse différente selon le compte.
    test('droits (règle 9) : 403 au commercial des contrats et aux comptes hors de l’administration, 401 sans session et par une clé d’intégration, sans écriture ; même état, contrats compris, pour le super administrateur, l’administrateur et le directeur', async () => {
      const cle = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé I-4b-3 ${b.suffixe()}`, scopes: ['clients:read', 'chantiers:read'] }), 201);
      const chemin = '/api/commissions/etat?date=31-03-2024';
      await b.refuse(() => b.request(b.app).get(chemin), 401, REFUS.authentification, 'sans session');
      await b.refuse(() => b.request(b.app).get(chemin).set('Authorization', `Bearer ${cle.apiKey}`), 401, REFUS.session, 'clé d’intégration');
      const v1 = await b.request(b.app).get('/api/v1/commissions/etat?date=31-03-2024').set('Authorization', `Bearer ${cle.apiKey}`);
      assert.equal(v1.status, 404, 'aucune route par clé');
      await b.refuse(() => lireEtat('2024-03-31', s.K1.auth), 403, REFUS.administration, 'K1, commercial des contrats');
      for (const code of ['COM', 'DC', 'AC', 'AT', 'CT', 'RESP', 'TECH', 'CPT']) await b.refuse(() => lireEtat('2024-03-31', b.par(code)), 403, REFUS.administration, code);
      const reference = await etat('2024-03-31');
      assert.ok(reference.contrats.length > 0 && reference.contratsSansMontant.length > 0, 'état avec des contrats');
      const sansHeure = ({ lectureLe: _l, ...reste }) => reste;
      for (const code of ['AD', 'AD-COM', 'DIR']) {
        const corps = await b.sansEcriture(() => lireEtat('2024-03-31', b.par(code)), 200, code);
        assert.deepEqual(sansHeure(corps), sansHeure(reference), `${code} : même état que le super administrateur`);
      }
    });

    // Tests proposés par l'audit des droits et de la sécurité de #1143 (joués après le scénario, qu'ils ne modifient pas avant).
    // Règle 9 : du contrat, l'état montre ce que montre le relevé, et rien d'autre. Chaque contrat compté porte exactement ces clés ;
    // ses champs communs avec la ligne du relevé de son mois dû (indicatif ou figé) sont égaux (date de signature exceptée pour une
    // ligne figée : l'état lit la date actuelle, N-1140-3) ; chaque contrat sans montant porte exactement ses clés.
    // Écarte : un champ ajouté au contrat de l'état (donnée du client, du registre ou du compte) ; un détail de base différent du relevé.
    test('audit des droits, règle 9 : du contrat, l’état rend exactement les champs prévus, égaux à ceux du relevé de son mois dû', async () => {
      const e = await etat('2024-03-31');
      const CLES_CONTRAT = ['arreteLe', 'client', 'commercial', 'commercialId', 'commission', 'contratId', 'detail', 'exerciceAnterieur', 'fige', 'groupe', 'jourDebut',
        'jourSignature', 'jourSignatureFigee', 'libelle', 'mode', 'mois', 'moisDu', 'signatureVidee', 'statutMois', 'tardif', 'type', 'valeur', 'version'];
      const CLES_SANS = ['client', 'commercial', 'commercialId', 'contratId', 'exerciceAnterieur', 'jourDebut', 'jourSignature', 'levable', 'libelle', 'mois', 'motif', 'type', 'version'];
      const CLES_DETAIL = ['base', 'dureeEngagementMois', 'lignes', 'montantMensuel', 'periodes', 'periodiciteMois', 'prixPeriode', 'tauxRemise'];
      assert.ok(e.contrats.some((k) => k.fige) && e.contrats.some((k) => !k.fige) && e.contratsSansMontant.length > 0, 'contrats figés, chiffrés et sans montant');
      const releves = new Map();
      for (const k of e.contrats) {
        assert.deepEqual(Object.keys(k).filter((c) => c !== 'alerteRemplacement').sort(), CLES_CONTRAT, `${nom(k.contratId)} : clés du contrat`);
        assert.deepEqual(Object.keys(k.client).sort(), ['id', 'nom'], `${nom(k.contratId)} : clés du client`);
        assert.deepEqual(Object.keys(k.detail).filter((c) => c !== 'remplacement').sort(), CLES_DETAIL, `${nom(k.contratId)} : clés du détail de la base`);
        if (!releves.has(k.moisDu)) releves.set(k.moisDu, await b.sansEcriture(() => b.appeler('get', `/commissions?mois=${k.moisDu}`, undefined, SA()), 200, `relevé ${k.moisDu}`));
        const ligne = releves.get(k.moisDu).commerciaux.find((c) => c.commercial.id === k.commercialId)?.contrats.find((l) => l.contratId === k.contratId);
        assert.ok(ligne, `${nom(k.contratId)} : ligne du relevé ${k.moisDu}`);
        const communs = (l) => ({ libelle: l.libelle, type: l.type, client: l.client, jourDebut: l.jourDebut, version: l.version, mode: l.mode, valeur: l.valeur, detail: l.detail, commission: l.commission,
          ...(k.fige ? {} : { jourSignature: l.jourSignature }) });
        assert.deepEqual(communs(k), communs(ligne), `${nom(k.contratId)} : mêmes champs que le relevé ${k.moisDu}`);
      }
      for (const k of e.contratsSansMontant) {
        assert.deepEqual(Object.keys(k).sort(), CLES_SANS, `${nom(k.contratId)} : clés du contrat sans montant`);
        assert.deepEqual(Object.keys(k.client).sort(), ['id', 'nom'], `${nom(k.contratId)} : clés du client`);
      }
    });

    // Règle 5 c : « son commercial peut encore se saisir ». Un contrat sans commercial terminé ne peut plus en recevoir (409, statut
    // terminal) : il n'est pas listé, comme celui d'un mois arrêté ; un contrat de maintenance, jamais commissionné ni doté d'un
    // commercial, ne l'est jamais. N5 et M5 : signés le 20-03-2024, dans le mois ouvert 03-2024.
    // Écarte : un contrat terminé marqué « à examiner » avec un texte qui dit son commercial encore saisissable ; un contrat de
    // maintenance listé « commercial à saisir ».
    test('audit des droits, règle 5 c : contrat sans commercial terminé, puis contrat de maintenance, non listés « commercial à saisir »', async () => {
      await abonnement('N5', { commercial: null, signature: '20-03-2024', debut: '01-04-2024' });
      const avant = await etat('2024-03-31');
      assert.deepEqual(sansMontant(avant).filter((k) => k.cle === 'N5'), [sans('N5', 'COMMERCIAL_A_SAISIR', { mois: '2024-03', commercial: null })], 'N5 actif : listé');
      for (const l of s.N5.lignes) await b.ok(b.cloturerLigne(s.N5.id, l.id, '30-04-2024'));
      await b.ok(b.changerStatut(s.N5.id, 'TERMINE'));
      const saisie = await b.appeler('patch', `/contrats-recurrents/${s.N5.id}/commercial`, { commercialId: s.K1.id, motif: 'TEST commercial d’un contrat terminé' });
      assert.deepEqual([saisie.status, saisie.body.error], [409, 'Un contrat récurrent terminé ou annulé ne se modifie plus.'], 'commercial d’un contrat terminé refusé');
      const apres = await etat('2024-03-31');
      assert.ok(!apres.contratsSansMontant.some((k) => k.contratId === s.N5.id), 'N5 terminé : plus listé');
      const maintenance = await b.creerContrat({ type: 'MAINTENANCE', libelle: `TEST Maintenance I-4b-3 M5 ${b.suffixe()}`, dateSignature: '20-03-2024', dateDebut: '01-04-2024',
        lignes: [b.ligne({ dateDebut: '01-04-2024' })] });
      noms.set(maintenance.id, 'M5');
      const e = await etat('2024-03-31');
      assert.ok(!e.contratsSansMontant.some((k) => k.contratId === maintenance.id), 'contrat de maintenance jamais listé');
      assert.deepEqual(sansMontant(e), sansMontant(apres), 'liste inchangée par le contrat de maintenance');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 5. Tests ajoutés par l'audit des montants (premier passage sur cb25598f) : règles de montant que les tests ci-dessus ne
    //    séparaient pas d'une autre lecture plausible. Joués en dernier : ils arrêtent 03-2024, changent le jour de coupure le temps
    //    d'un test et corrigent encore la date de D1.
    // ------------------------------------------------------------------------------------------------------------------------
    // Critère 3 et règle 1 sur une ligne figée : arrêté de 03-2024 créé le 04-04-2024. R2 (qui remplace R1) et Q2 (qui remplace Q1)
    // sont figés à leur différence (10,80 ; 0,00), qui est la commission de la ligne ; l'état la reprend telle quelle. Au
    // 04-04-2024 : R1 + R2 = 25,20, la commission de R2 ; Q1 + Q2 = 36,00. Totaux de K1 : arrêté au plus tard 476,57 + 34,18 =
    // 510,75 (aucune commission du mois pour 03-2024, mois sans affaire) ; rien de non arrêté (C5, signé le 15-04, suit la date).
    // Écarte : la commission calculée du détail reprise pour une ligne figée (R2 à 25,20, Q2 à 12,00 : total 524,35) ; la commission
    // déjà comptée déduite une seconde fois de la ligne figée (R2 à 0,00 : total 499,95).
    test('critère 3 après l’arrêté : ligne figée d’un contrat qui en remplace un autre reprise à sa différence figée (10,80 €, 0,00 €), ni la commission calculée ni une seconde déduction', async () => {
      await arreter('2024-03', '2024-04-04T10:00:00.000Z');
      const e = await etat('2024-04-04');
      const fige = (cle, commission) => attendu(cle, { mois: '2024-03', statut: 'ARRETE', fige: true, groupe: 'ARRETE_AU_PLUS_TARD', arreteLe: '2024-04-04', commission });
      assert.deepEqual(contrats(e).filter((k) => k.moisDu === '2024-03'), [fige('R2', 10.8), fige('Q2', 0), fige('C4', 9), fige('C3', 14.38)]);
      const lu = (cle) => e.contrats.find((k) => k.contratId === s[cle].id);
      assert.deepEqual(lu('R2').detail.remplacement, { contratId: s.R1.id, libelle: s.R1.libelle, mois: '2024-01', commissionCalculee: 25.2, commissionComptee: 14.4, difference: 10.8 });
      assert.equal(centimes(lu('R1').commission, lu('R2').commission), 25.2, 'R1 + R2 figés : la commission de R2');
      assert.equal(centimes(lu('Q1').commission, lu('Q2').commission), 36, 'Q1 + Q2 figés : la commission déjà comptée');
      assert.deepEqual(unitesDe(e, s.K1, '2024-03'), [
        ['CONTRAT', 'C3', '2024-03', 'ARRETE_AU_PLUS_TARD', 14.38, 14.38, false], ['CONTRAT', 'C4', '2024-03', 'ARRETE_AU_PLUS_TARD', 9, 9, false],
        ['CONTRAT', 'Q2', '2024-03', 'ARRETE_AU_PLUS_TARD', 0, 0, false], ['CONTRAT', 'R2', '2024-03', 'ARRETE_AU_PLUS_TARD', 10.8, 10.8, false],
      ]);
      assert.deepEqual(totauxDe(e, s.K1), { partMois: totaux({ au: 510.75 }), partDate: totaux({ au: 510.75 }) });
    });

    // Règle 6 avec un jour de coupure (réglé à 20 le temps du test) : C6, abonnement de K1 signé le 25-05-2024, 85,00 × 12 = 1 020,00
    // → 10,20, appartient au mois de commission 06-2024 (25 > 20). Au 15-08-2024 (mois de la date : 08-2024 ; premier mois ouvert :
    // 04-2024), 06-2024 n'est calculé que pour C6 ; C6 y figure, non arrêté, à 10,20 = montant dû du relevé indicatif de 06-2024
    // (critère 6). Totaux de K1 : arrêté au plus tard 510,75 ; non arrêté C5 7,92 + C6 10,20 = 18,12.
    // Écarte : le mois des contrats pris au mois civil de la signature (05-2024 calculé à la place de 06-2024 : C6 absent, non
    // arrêté 7,92).
    test('règle 6 avec un jour de coupure : le mois calculé pour un contrat est son mois de commission (06-2024 pour une signature le 25-05 avec une coupure au 20), et non le mois civil', async () => {
      try {
        await b.ok(b.appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: 20 }));
        await abonnement('C6', { commercial: s.K1, signature: '25-05-2024', debut: '01-07-2024', lignes: [L('85')] });
        const e = await etat('2024-08-15');
        assert.deepEqual(contrats(e).find((k) => k.cle === 'C6'), attendu('C6', { mois: '2024-06', statut: 'OUVERT', fige: false, groupe: 'NON_ARRETE', commission: 10.2 }));
        assert.deepEqual(unitesDe(e, s.K1, '2024-06'), [['CONTRAT', 'C6', '2024-06', 'NON_ARRETE', 10.2, 10.2, false]]);
        const r = await releve('2024-06', s.K1);
        assert.deepEqual([r.montantDu, r.totalContrats, r.montantCalcule], [10.2, 10.2, 0]);
        assert.equal(sommeDuMois(e, s.K1, '2024-06'), centimes(r.montantDu, -r.totalComplements, -r.totalRegularisations), 'critère 6');
        assert.deepEqual(totauxDe(e, s.K1), { partMois: totaux({ au: 510.75, non: 18.12 }), partDate: totaux({ au: 510.75, non: 18.12 }) });
      } finally {
        await b.ok(b.appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null }));
      }
    });

    // Règle 4 (date retenue : la date actuelle du contrat) pour le rattachement à l'exercice : D1, figé à l'arrêté de 01-2024 (relevé :
    // 15-01-2024), date corrigée au 28-12-2023, avant le début de l'exercice. Au 04-02-2024 (01-2024 arrêté après la date), D1 est
    // retenu et marqué « exercice antérieur », sa date figée signalée ; au 04-03-2024 (arrêté au plus tard), il n'est plus retenu.
    // Totaux de K1 au 04-02-2024 : arrêté après 203,78 (01-2024) + 9,60 (T1) + 150,00 (T2) = 363,38, dont exercice antérieur
    // 150,00 + 12,00 = 162,00.
    // Écarte : la date figée au relevé retenue pour l'exercice (D1 sans marque, dont exercice antérieur 150,00 ; D1 retenu au
    // 04-03-2024).
    test('règle 4 et exercice : un contrat figé dont la date est corrigée avant le début de l’exercice est rattaché à sa date actuelle (« exercice antérieur », non retenu une fois son mois arrêté au plus tard à la date)', async () => {
      await b.ok(b.modifierContrat(s.D1.id, { dateSignature: '28-12-2023' }));
      const e = await etat('2024-02-04');
      assert.deepEqual(contrats(e).find((k) => k.cle === 'D1'),
        attendu('D1', { jour: '2023-12-28', figee: '2024-01-15', mois: '2024-01', statut: 'ARRETE', fige: true, groupe: 'ARRETE_APRES', arreteLe: '2024-02-05', anterieur: true, commission: 12 }));
      assert.deepEqual(totauxDe(e, s.K1), { partMois: totaux({ apres: 363.38, anterieur: 162 }), partDate: totaux({ apres: 363.38, anterieur: 162 }) });
      const e04 = await etat('2024-03-04');
      assert.ok(!e04.contrats.some((k) => k.contratId === s.D1.id), 'D1, signé avant l’exercice, mois arrêté au plus tard à la date : non retenu');
    });
  });
}
