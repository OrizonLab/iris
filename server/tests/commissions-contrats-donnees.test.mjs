// Sous-lot I-4a : données des commissions sur contrats récurrents (cadrage d'I-4, version 2, #1080, commentaire 8185095911,
// section I-4a ; aucun montant calculé, I-4b).
//
// Décisions et cadrage appliqués :
//  - réponse de Nelson du 27-12-2026 à Q-I-7, « Dans le plan, hors maintenance » : réglages des commissions sur contrat dans
//    chaque version de plan, désactivés par défaut, pour les abonnements et pour les locations financées (règle 1 du cadrage :
//    AUCUNE, DEVELOPPE, taux de plus de 0 et d'au plus 100, ou PRISE_COMMANDE, pourcentage du montant mensuel de plus de 0, 150
//    pour 1,5 mois, deux décimales ; N-1 de l'avis de l'expert-comptable) ;
//  - règle 8 du cadrage du lot, validée par Nelson le 27-12-2026 (Q-I-11, « Oui, telles quelles »), et règle 3 du cadrage v2 :
//    commercial facultatif sur le contrat, compte commercial actif comme sur le devis (I-1c), route dédiée, motif obligatoire,
//    refus d'une clé d'intégration, journal CONTRAT_RECURRENT CHANGEMENT_COMMERCIAL ; il ne s'ajoute, ne se change ni ne se
//    retire que tant que le mois de commission de la signature n'est pas arrêté ; sans date de signature, modifiable ; un contrat
//    créé après l'arrêté de son mois garde le commercial saisi à sa création ; pas figé par la première facture (M9) ;
//  - règle 2 : jamais de commercial sur un contrat de maintenance (contrainte en base) ;
//  - conversion K-5 (M12) : commercial du devis copié sur l'abonnement, même inactif ;
//  - règle 15 (M10) : réglages des versions par le super administrateur ; lecture dans « mon plan ».
//
// Prouvé ici, par HTTP réel sur une base PostgreSQL propre au fichier (banc d'aides/facture-echeance.mjs, copie du modèle migré)
// et relecture de la base (empreinte de toute la base pour chaque refus : rien n'est écrit) :
//  1. réglages d'une version (création d'un plan, nouvelle version) : valeurs admises relues en base en texte et dans la réponse ;
//     refus aux messages exacts sans écriture ; contrôles en base (CHECK) en SQL direct ; version figée (déclencheur) ; journal
//     CREATION, VERSION_PLAN et SUPPRESSION ; liste et « mon plan » ; réglages refusés hors super administrateur ;
//  2. commercial à la création : abonnement et location admis (commercial actif, administrateur « aussi commercial ») ; aucun
//     (clé absente, null, vide) ; refus : contrat de maintenance, compte désactivé, non commercial, inconnu, valeur qui n'est pas
//     un texte ; journal CREATION ; contrat créé dans un mois arrêté avec son commercial ;
//  3. changement par PATCH /api/contrats-recurrents/:id/commercial : droits de chaque type de compte (401, 403), clé
//     d'intégration, corps, motif, 404, ordre des refus 409 (maintenance, terminé ou annulé, mois arrêté, inchangé), ajout,
//     remplacement, retrait, commercial désactivé depuis, journal exact, tables écrites ; pas figé par la première facture ;
//     mois arrêté selon le jour de coupure, mois réputés arrêtés compris, sans date de signature admis ; signatureMoisArrete ;
//  4. PATCH /api/contrats-recurrents/:id refuse la clé commercialId ;
//  5. conversion d'un devis en abonnement : commercial du devis repris, même désactivé ; aucun sans commercial ;
//  6. CHECK MAINTENANCE, clé étrangère et index en base ;
//  7. date de signature corrigée (réponse de Nelson du 30-12-2026 à la question N1 de #1133, « Correction motivée, sans second
//     compte », #1080, commentaire 8225451675 ; verrouillée par #1132 auparavant) : PATCH /api/contrats-recurrents/:id déplace ou
//     vide la date d'un abonnement ou d'une location signé dans un mois arrêté (mois réputés arrêtés compris), avec ou sans
//     commercial, pour chaque compte admis, avec le motif de la modification (journal MODIFICATION) ; saisie d'une date manquante,
//     même date renvoyée, autres champs, date d'un mois ouvert et contrat de maintenance ; refus restants (contrat inconnu, terminé ou
//     annulé, résiliation notée, facture d'échéance, version périmée, saisie) ; verrou partagé des arrêtés pris quand le corps porte
//     la date. Les montants (contrat compté jamais recompté, sinon compté selon la nouvelle date) : commissions-contrats-date-corrigee.
//
// Sans TEST_DATABASE_URL, le fichier s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, describe } from 'node:test';
import { banc, fr, jourSociete } from './aides/facture-echeance.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Sous-lot I-4a : réglages des commissions sur contrats dans les versions de plan, commercial d’un contrat récurrent (création, changement motivé, mois arrêté, conversion d’un devis), sans montant calculé';

// Refus, mot pour mot (plansCommerciaux/metier.ts, contratsRecurrents/commercial.ts, contratsRecurrents/routes.ts).
const REFUS = {
  mode: 'Le mode des commissions sur contrat est « Aucune », « En développé » ou « À la prise de commande ».',
  developpe: 'En développé, le taux est un pourcentage de plus de 0 et d’au plus 100, à deux décimales au plus.',
  priseCommande: 'À la prise de commande, le pourcentage du montant mensuel est un nombre de plus de 0, à deux décimales au plus (150 pour 1,5 mois).',
  sansMode: 'Sans commission sur contrat (« Aucune »), aucune valeur n’est attendue.',
  superAdmin: 'Accès réservé au super administrateur',
  cle: 'Une clé d’intégration ne choisit pas le commercial d’un contrat : il se choisit en session.',
  maintenance: 'Un contrat de maintenance n’a pas de commercial : les commissions sur contrat valent pour les abonnements et les locations.',
  inconnu: 'Commercial introuvable ou désactivé : choisissez un commercial actif.',
  invalide: 'Commercial du contrat invalide.',
  moisArrete: 'Le mois de commission de la signature de ce contrat est arrêté : son commercial ne se change plus. Une erreur se corrige par une régularisation motivée.',
  inchange: 'Ce contrat a déjà ce commercial.',
  terminal: 'Un contrat récurrent terminé ou annulé ne se modifie plus.',
  motif: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.',
  introuvable: 'Contrat récurrent introuvable.',
  parSaRoute: 'Le commercial du contrat se change par sa propre action, avec un motif.',
  garde: 'Accès réservé à l’administration et à l’assistante technique.',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  versionModif: 'Une version de plan commercial ne se modifie pas : créez une nouvelle version à partir d\'une date à venir.',
  // Refus restants de la modification, date de signature comprise (section 7 ; contratsRecurrents/routes.ts, metier.ts, location.ts,
  // facturation.ts).
  contratInchange: 'Le contrat est inchangé.',
  dateInvalide: 'La date de signature doit être valide au format JJ-MM-AAAA, ou vide.',
  resiliation: 'Une résiliation est notée : le contrat ne se modifie plus. Annulez d’abord la résiliation.',
  facture: 'Ce contrat a une facture d’échéance : il ne se modifie plus.',
  versionPerimee: 'Le contrat a été modifié depuis l’ouverture de l’éditeur : actualisez la fiche.',
  periodicite: 'Choisissez la périodicité de facturation : mensuelle, trimestrielle, semestrielle ou annuelle.',
  champsLocation: 'Le financeur, le numéro de dossier, le loyer indicatif et le site de livraison ne concernent qu’une location financée.',
};
const ADMIS = ['SA', 'AD', 'AD-COM', 'DIR', 'AT', 'AT2'];
const REFUSES = ['CT', 'RESP', 'DC', 'AC', 'CPT', 'TECH', 'COM'];
const TYPES = ['recurrentAbonnement', 'recurrentLocation'];
const CHECK = { recurrentAbonnement: 'VersionPlanCommercial_recurrent_abonnement_check', recurrentLocation: 'VersionPlanCommercial_recurrent_location_check' };
const CHAMPS_RECURRENTS = ['recurrentAbonnementMode', 'recurrentAbonnementValeur', 'recurrentLocationMode', 'recurrentLocationValeur'];
const choisir = (objet, cles) => Object.fromEntries(cles.map((c) => [c, objet?.[c]]));

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('i4a');
    const SA = () => b.par('SA');
    const acteur = (code) => (code === 'SA' ? b.secours : b.comptes[code]);
    const autres = {};

    // --- Jours de la société (Europe/Paris, réglé par le banc) ---
    const J = (decalage = 0) => {
      const [a, m, j] = jourSociete().split('-').map(Number);
      return new Date(Date.UTC(a, m - 1, j + decalage)).toISOString().slice(0, 10);
    };
    const F = (decalage = 0) => fr(J(decalage));
    // Un cas daté se déroule dans un même jour de la société : à moins de 90 s de minuit, il attend le jour suivant.
    const horsDuPassageDeMinuit = async () => {
      const parties = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date());
      const v = (type) => Number(parties.find((p) => p.type === type).value);
      const reste = 86_400_000 - ((v('hour') * 60 + v('minute')) * 60 + v('second')) * 1000;
      if (reste < 90_000) await new Promise((r) => setTimeout(r, reste + 2_000));
    };

    // --- Écritures et relectures ---
    const ecrit = async (appel, statut, quoi) => {
      const avant = await b.empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      return { res, tables: tablesChangees(avant, await b.empreinte()) };
    };
    const idsJournalAdmin = async () => new Set((await b.sql.query('SELECT "id" FROM "JournalAdministration"')).rows.map((r) => r.id));
    const nouvellesEntreesAdmin = async (avant) => (await b.sql.query('SELECT "id", "action", "cibleId", "avant", "apres", "auteurId" FROM "JournalAdministration" ORDER BY "createdAt", "id"')).rows
      .filter((e) => !avant.has(e.id)).map(({ id: _id, ...reste }) => reste);
    const versionsEnBase = async (planId) => (await b.sql.query(`SELECT "dateEffet"::text AS "dateEffet", "recurrentAbonnementMode", "recurrentAbonnementValeur"::text AS "recurrentAbonnementValeur",
      "recurrentLocationMode", "recurrentLocationValeur"::text AS "recurrentLocationValeur" FROM "VersionPlanCommercial" WHERE "planId" = $1 ORDER BY "dateEffet"`, [planId])).rows;
    const nomPlan = (libelle) => `TEST Plan I-4a ${libelle} ${b.suffixe()}`;
    const versionVide = (extra = {}) => ({ baremeStandard: [], baremeReduit: [], ...extra });
    const creerPlan = (version, nom = nomPlan('plan'), auth = SA()) => b.appeler('post', '/plans-commerciaux', { nom, version: versionVide({ dateEffet: F(1), ...version }) }, auth);
    const nouvelleVersion = (planId, corps, auth = SA()) => b.appeler('post', `/plans-commerciaux/${planId}/versions`, versionVide(corps), auth);

    const changer = (id, corps, auth = SA()) => b.appeler('patch', `/contrats-recurrents/${id}/commercial`, corps, auth);
    const motif = (texte = 'changement du commercial') => `TEST ${texte}`;
    const fiche = (id, auth = SA()) => b.ok(b.appeler('get', `/contrats-recurrents/${id}`, undefined, auth));
    const commercialEnBase = async (id) => (await b.sql.query('SELECT "commercialId" FROM "ContratRecurrent" WHERE "id" = $1', [id])).rows[0].commercialId;
    const journalDuContrat = async (id) => (await b.sql.query(`SELECT "action", "cible", "cibleId", "avant", "apres", "motif", "auteurId", "auteurNom"
      FROM "JournalSaisieChantier" WHERE "contratRecurrentId" = $1 ORDER BY "createdAt", "id"`, [id])).rows;
    const derniereEntree = async (id) => (await journalDuContrat(id)).at(-1);
    const entreeChangement = (id, code, avant, apres, texte) => ({
      action: 'CHANGEMENT_COMMERCIAL', cible: 'CONTRAT_RECURRENT', cibleId: id, auteurId: acteur(code).id, auteurNom: acteur(code).name,
      avant: { commercialId: avant?.id ?? null, commercialNom: avant?.name ?? null }, apres: { commercialId: apres?.id ?? null, commercialNom: apres?.name ?? null }, motif: texte,
    });
    // Abonnement du banc (sans engagement, mensuel, à échoir, début le 01-01-2025, sans date de signature par défaut).
    const abonnement = (extra = {}) => b.creerContrat(extra);
    const corpsLocation = (extra = {}) => ({
      clientId: b.client.id, type: 'LOCATION', libelle: `TEST Location I-4a ${b.suffixe()}`, dateDebut: '15-01-2027', dateSignature: '20-12-2026',
      periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 36, financeurId: autres.financeur.id, numeroDossier: `TEST-DOS-${b.suffixe()}`, loyerHt: '1234,56', ...extra,
    });
    const creerLocation = (extra = {}, auth = SA()) => b.appeler('post', '/contrats-recurrents', corpsLocation(extra), auth);
    const corpsAbonnement = (extra = {}) => ({
      clientId: b.client.id, type: 'ABONNEMENT', libelle: `TEST Abonnement I-4a ${b.suffixe()}`, dateDebut: '01-01-2025', periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
      dureeEngagementMois: null, tauxRemise: null, preavisMois: 1, regimeConsommateur: false, lignes: [], ...extra,
    });
    const creerAbonnement = (extra = {}, auth = SA()) => b.appeler('post', '/contrats-recurrents', corpsAbonnement(extra), auth);
    const commercial = (u) => ({ id: u.id, name: u.name });
    // Modification d'un contrat (PATCH /api/contrats-recurrents/:id), motif valide sauf s'il est donné dans le corps.
    const modifier = (id, corps, auth = SA()) => b.appeler('patch', `/contrats-recurrents/${id}`, { motif: motif('modification du contrat'), ...corps }, auth);
    const signatureEnBase = async (id) => (await b.sql.query('SELECT "dateSignature"::date::text AS d FROM "ContratRecurrent" WHERE "id" = $1', [id])).rows[0].d;
    const enBase = async (id) => (await b.sql.query(`SELECT "dateSignature"::date::text AS "dateSignature", "libelle", "numeroDossier", "loyerHt"::text AS "loyerHt", "commercialId"
      FROM "ContratRecurrent" WHERE "id" = $1`, [id])).rows[0];
    // Premier arrêté du banc (réglages à la commande, jour de coupure le 20 : avril 2025, du 21-03-2025 au 20-04-2025), posé par le
    // test « mois arrêté » ; posé ici s'il manque (test lancé seul).
    const assurerArreteAvril2025 = async () => {
      if (Number((await b.sql.query('SELECT count(*) AS n FROM "ArreteCommission"')).rows[0].n) === 0) {
        await b.ok(b.appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: 20 }));
        await b.ok(b.appeler('post', '/commissions/arretes', { mois: '2025-04' }), 201);
      }
      const { rows } = await b.sql.query('SELECT "mois", "premierJour"::text AS p, "dernierJour"::text AS d FROM "ArreteCommission" ORDER BY "mois"');
      assert.deepEqual(rows, [{ mois: '2025-04', p: '2025-03-21', d: '2025-04-20' }], 'seul arrêté du banc');
    };

    before(async () => {
      // Commerciaux propres au fichier : K1 actif (conversion, puis désactivé), K2 désactivé dès le départ.
      for (const [code, actif] of [['K1', true], ['K2', false], ['K3', true]]) {
        const s = b.suffixe();
        const compte = await b.prisma.user.create({ data: { email: `i4a.${code.toLowerCase()}.${s}@iris.test`, name: `TEST I-4a ${code} ${s}`, role: 'COMMERCIAL', actif } });
        autres[code] = compte;
      }
      // Financeur d'une location financée : un autre client que le locataire.
      const clientFinanceur = await b.nouveauClient('financeur I-4a');
      autres.financeur = await b.ok(b.appeler('post', '/financeurs', { clientId: clientFinanceur.id }), 201);
      const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
      const cle = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé I-4a ${b.suffixe()}`, scopes }), 201);
      autres.cle = b.entete(cle.apiKey);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 1. Réglages des commissions sur contrat d'une version de plan (règle 1 du cadrage v2 ; Q-I-7).
    // ------------------------------------------------------------------------------------------------------------------------
    // Valeurs choisies pour écarter une lecture :
    //  - « 12,5 » en développé : virgule décimale lue (12,50 en base ; lue 125, elle serait refusée au-delà de 100 ; tronquée à
    //    l'entier, 12,00) ;
    //  - 100 en développé : borne haute incluse (« au plus 100 » ; une borne exclue la refuserait) ; 0,01 : plus de 0 (une borne
    //    « au moins 1 » ou un entier la refuserait) ;
    //  - 150 à la prise de commande : plus de 100 admis (1,5 mois ; une borne de 100 commune aux deux modes la refuserait) ;
    //    99 999,99 : plus grande valeur de la colonne DECIMAL(7,2) ; 250,5 en nombre : nombre JSON admis à une décimale ;
    //  - mode absent, vide ou null, sans valeur : « Aucune » (versions créées avant I-4a, écrans qui ne l'envoient pas).
    test('réglages d’une version, valeurs admises : mode et valeur de chaque type relus en base (texte décimal exact) et dans la réponse ; mode absent ou vide = « Aucune » sans valeur ; création d’un plan et nouvelle version', async () => {
      await horsDuPassageDeMinuit();
      const cas = [
        [{ recurrentAbonnementMode: 'DEVELOPPE', recurrentAbonnementValeur: '12,5', recurrentLocationMode: 'PRISE_COMMANDE', recurrentLocationValeur: '150' },
          ['DEVELOPPE', 12.5, 'PRISE_COMMANDE', 150], ['DEVELOPPE', '12.50', 'PRISE_COMMANDE', '150.00']],
        [{ recurrentAbonnementMode: 'DEVELOPPE', recurrentAbonnementValeur: 100, recurrentLocationMode: 'DEVELOPPE', recurrentLocationValeur: '0,01' },
          ['DEVELOPPE', 100, 'DEVELOPPE', 0.01], ['DEVELOPPE', '100.00', 'DEVELOPPE', '0.01']],
        [{ recurrentAbonnementMode: 'PRISE_COMMANDE', recurrentAbonnementValeur: '99999,99', recurrentLocationMode: 'PRISE_COMMANDE', recurrentLocationValeur: 250.5 },
          ['PRISE_COMMANDE', 99999.99, 'PRISE_COMMANDE', 250.5], ['PRISE_COMMANDE', '99999.99', 'PRISE_COMMANDE', '250.50']],
        [{ recurrentAbonnementMode: 'PRISE_COMMANDE', recurrentAbonnementValeur: ' 33.33 ' },
          ['PRISE_COMMANDE', 33.33, 'AUCUNE', null], ['PRISE_COMMANDE', '33.33', 'AUCUNE', null]],
        [{}, ['AUCUNE', null, 'AUCUNE', null], ['AUCUNE', null, 'AUCUNE', null]],
        [{ recurrentAbonnementMode: '', recurrentAbonnementValeur: '', recurrentLocationMode: null, recurrentLocationValeur: null },
          ['AUCUNE', null, 'AUCUNE', null], ['AUCUNE', null, 'AUCUNE', null]],
        [{ recurrentAbonnementMode: 'AUCUNE', recurrentLocationMode: 'AUCUNE', recurrentLocationValeur: '' },
          ['AUCUNE', null, 'AUCUNE', null], ['AUCUNE', null, 'AUCUNE', null]],
      ];
      for (const [envoye, lu, base] of cas) {
        const quoi = JSON.stringify(envoye);
        const { res, tables } = await ecrit(() => creerPlan(envoye), 201, `création ${quoi}`);
        assert.deepEqual(tables, ['JournalAdministration', 'PlanCommercial', 'VersionPlanCommercial'], `${quoi} : tables écrites`);
        assert.deepEqual(CHAMPS_RECURRENTS.map((c) => res.body.versions[0][c]), lu, `${quoi} : réponse`);
        assert.deepEqual((await versionsEnBase(res.body.id)).map((v) => CHAMPS_RECURRENTS.map((c) => v[c])), [base], `${quoi} : base`);
        // Même saisie par une nouvelle version du plan.
        const { res: resVersion } = await ecrit(() => nouvelleVersion(res.body.id, { dateEffet: F(3), ...envoye }), 201, `version ${quoi}`);
        const v3 = resVersion.body.versions.find((v) => v.dateEffet === J(3));
        assert.deepEqual(CHAMPS_RECURRENTS.map((c) => v3[c]), lu, `${quoi} : réponse de la nouvelle version`);
        assert.deepEqual((await versionsEnBase(res.body.id)).map((v) => CHAMPS_RECURRENTS.map((c) => v[c])), [base, base], `${quoi} : base, deux versions`);
      }
    });

    // Chaque refus vaut pour les deux types, à la création d'un plan et sur une nouvelle version. Lectures écartées : 0 admis
    // (« plus de 0 ») ; 100,01 admis en développé ; trois décimales arrondies au lieu d'être refusées ; notation scientifique ou
    // séparateur de milliers lus ; mode en minuscules admis ; valeur ignorée en silence sous « Aucune » ; plus de cinq chiffres
    // avant la virgule tronqués par la colonne.
    test('réglages d’une version, refus 400 aux messages exacts sans rien écrire, pour l’abonnement et la location, à la création d’un plan et sur une nouvelle version : mode inconnu, valeur sans mode, valeur hors bornes ou à plus de deux décimales', async () => {
      await horsDuPassageDeMinuit();
      const plan = await b.ok(creerPlan({}), 201);
      for (const type of TYPES) {
        const cas = [
          [{ Mode: 'developpe', Valeur: '5' }, REFUS.mode],
          [{ Mode: 'MAINTENANCE', Valeur: '5' }, REFUS.mode],
          [{ Mode: 'ACOMPTE' }, REFUS.mode],
          [{ Mode: 1, Valeur: '5' }, REFUS.mode],
          [{ Mode: 'AUCUNE', Valeur: '5' }, REFUS.sansMode],
          [{ Mode: 'AUCUNE', Valeur: 0 }, REFUS.sansMode],
          [{ Valeur: '12,5' }, REFUS.sansMode],
          [{ Mode: 'DEVELOPPE' }, REFUS.developpe],
          [{ Mode: 'DEVELOPPE', Valeur: '' }, REFUS.developpe],
          [{ Mode: 'DEVELOPPE', Valeur: 0 }, REFUS.developpe],
          [{ Mode: 'DEVELOPPE', Valeur: '0,00' }, REFUS.developpe],
          [{ Mode: 'DEVELOPPE', Valeur: '100,01' }, REFUS.developpe],
          [{ Mode: 'DEVELOPPE', Valeur: 150 }, REFUS.developpe],
          [{ Mode: 'DEVELOPPE', Valeur: '12,345' }, REFUS.developpe],
          [{ Mode: 'DEVELOPPE', Valeur: -5 }, REFUS.developpe],
          [{ Mode: 'DEVELOPPE', Valeur: '1e1' }, REFUS.developpe],
          [{ Mode: 'DEVELOPPE', Valeur: '12,5 %' }, REFUS.developpe],
          [{ Mode: 'DEVELOPPE', Valeur: true }, REFUS.developpe],
          [{ Mode: 'PRISE_COMMANDE' }, REFUS.priseCommande],
          [{ Mode: 'PRISE_COMMANDE', Valeur: 0 }, REFUS.priseCommande],
          [{ Mode: 'PRISE_COMMANDE', Valeur: '-1' }, REFUS.priseCommande],
          [{ Mode: 'PRISE_COMMANDE', Valeur: '100000' }, REFUS.priseCommande],
          [{ Mode: 'PRISE_COMMANDE', Valeur: 1.234 }, REFUS.priseCommande],
          [{ Mode: 'PRISE_COMMANDE', Valeur: '1 500' }, REFUS.priseCommande],
        ];
        for (const [saisie, message] of cas) {
          const corps = Object.fromEntries(Object.entries(saisie).map(([suffixe, valeur]) => [`${type}${suffixe}`, valeur]));
          const quoi = `${type} ${JSON.stringify(saisie)}`;
          await b.refuse(() => creerPlan(corps), 400, message, `création d’un plan, ${quoi}`);
          await b.refuse(() => nouvelleVersion(plan.id, { dateEffet: F(4), ...corps }), 400, message, `nouvelle version, ${quoi}`);
        }
      }
    });

    // Règle 15 (M10) : réglages par le super administrateur ; les routes des versions le sont déjà (requireSuperAdmin).
    test('réglages d’une version : refusés (403) à l’administrateur, à l’administrateur « aussi commercial », au directeur et au commercial, 401 sans session, sans rien écrire', async () => {
      await horsDuPassageDeMinuit();
      const plan = await b.ok(creerPlan({}), 201);
      const corps = { recurrentAbonnementMode: 'DEVELOPPE', recurrentAbonnementValeur: '5' };
      for (const code of ['AD', 'AD-COM', 'DIR', 'COM']) {
        await b.refuse(() => creerPlan(corps, nomPlan(code), b.par(code)), 403, REFUS.superAdmin, `création par ${code}`);
        await b.refuse(() => nouvelleVersion(plan.id, { dateEffet: F(4), ...corps }, b.par(code)), 403, REFUS.superAdmin, `version par ${code}`);
      }
      await b.refuse(() => creerPlan(corps, nomPlan('anonyme'), null), 401, REFUS.authentification, 'création sans session');
    });

    test('réglages d’une version, journal : CREATION et VERSION_PLAN portent les quatre réglages tels qu’enregistrés ; SUPPRESSION d’une version à venir garde dans « avant » ses réglages', async () => {
      await horsDuPassageDeMinuit();
      let avant = await idsJournalAdmin();
      const nom = nomPlan('journal');
      const plan = await b.ok(creerPlan({ recurrentAbonnementMode: 'PRISE_COMMANDE', recurrentAbonnementValeur: '150' }, nom), 201);
      let entrees = await nouvellesEntreesAdmin(avant);
      assert.deepEqual(entrees.map((e) => [e.action, e.cibleId, e.auteurId]), [['CREATION', plan.id, b.secours.id]]);
      assert.deepEqual(choisir(entrees[0].apres, CHAMPS_RECURRENTS), { recurrentAbonnementMode: 'PRISE_COMMANDE', recurrentAbonnementValeur: 150, recurrentLocationMode: 'AUCUNE', recurrentLocationValeur: null });
      assert.equal(entrees[0].apres.plan, nom);
      avant = await idsJournalAdmin();
      await b.ok(nouvelleVersion(plan.id, { dateEffet: F(5), recurrentAbonnementMode: 'DEVELOPPE', recurrentAbonnementValeur: '12,5', recurrentLocationMode: 'PRISE_COMMANDE', recurrentLocationValeur: '33,33' }), 201);
      entrees = await nouvellesEntreesAdmin(avant);
      const reglages = { recurrentAbonnementMode: 'DEVELOPPE', recurrentAbonnementValeur: 12.5, recurrentLocationMode: 'PRISE_COMMANDE', recurrentLocationValeur: 33.33 };
      assert.deepEqual(entrees.map((e) => [e.action, e.cibleId]), [['VERSION_PLAN', plan.id]]);
      assert.deepEqual(choisir(entrees[0].apres, CHAMPS_RECURRENTS), reglages);
      assert.equal(entrees[0].apres.dateEffet, J(5));
      // Suppression de la version à venir : la trace garde ce qui disparaît, réglages des contrats compris.
      const liste = await b.ok(b.appeler('get', '/plans-commerciaux'));
      const aVenir = liste.plans.find((p) => p.id === plan.id).versions.find((v) => v.dateEffet === J(5));
      avant = await idsJournalAdmin();
      await b.ok(b.appeler('delete', `/plans-commerciaux/${plan.id}/versions/${aVenir.id}`));
      entrees = await nouvellesEntreesAdmin(avant);
      assert.deepEqual(entrees.map((e) => [e.action, e.cibleId, e.apres]), [['SUPPRESSION', plan.id, null]]);
      assert.equal(entrees[0].avant.dateEffet, J(5));
      assert.deepEqual(choisir(entrees[0].avant, CHAMPS_RECURRENTS), reglages, 'journal SUPPRESSION : réglages des commissions sur contrat de la version supprimée');
    });

    test('réglages d’une version, lectures : liste des plans et « mon plan » du commercial attribué rendent les quatre réglages ; version figée en base (déclencheur), réglages compris', async () => {
      await horsDuPassageDeMinuit();
      const plan = await b.ok(creerPlan({ recurrentAbonnementMode: 'DEVELOPPE', recurrentAbonnementValeur: '7,25', recurrentLocationMode: 'PRISE_COMMANDE', recurrentLocationValeur: '150' }), 201);
      const attendu = { recurrentAbonnementMode: 'DEVELOPPE', recurrentAbonnementValeur: 7.25, recurrentLocationMode: 'PRISE_COMMANDE', recurrentLocationValeur: 150 };
      const liste = await b.ok(b.appeler('get', '/plans-commerciaux'));
      assert.deepEqual(choisir(liste.plans.find((p) => p.id === plan.id).versions[0], CHAMPS_RECURRENTS), attendu, 'liste des plans');
      await b.ok(b.appeler('post', '/plans-commerciaux/attributions', { commercialId: autres.K3.id, planId: plan.id, dateEffet: F(1) }), 201);
      const monPlan = await b.ok(b.appeler('get', '/plans-commerciaux/mon-plan', undefined, b.entete(b.jwt.sign({ id: autres.K3.id }, process.env.JWT_SECRET))));
      const aVenir = monPlan.versionsAVenir.filter((v) => v.planId === plan.id);
      assert.equal(aVenir.length, 1, JSON.stringify(monPlan));
      assert.deepEqual(choisir(aVenir[0], CHAMPS_RECURRENTS), attendu, 'mon plan');
      const [{ id: versionId }] = (await b.sql.query('SELECT "id" FROM "VersionPlanCommercial" WHERE "planId" = $1', [plan.id])).rows;
      for (const reglage of [`"recurrentAbonnementMode" = 'AUCUNE', "recurrentAbonnementValeur" = NULL`, `"recurrentLocationValeur" = 151`]) {
        const erreur = await b.essaiSql([[`UPDATE "VersionPlanCommercial" SET ${reglage} WHERE "id" = $1`, [versionId]]]);
        assert.equal(erreur?.code, 'P0001', `${reglage} : ${JSON.stringify(erreur)}`);
        assert.equal(erreur.message, REFUS.versionModif);
      }
    });

    // Contrôles en base (migration 20261229130000) : le déclencheur de la version est neutralisé (mode réplica) pour atteindre
    // la contrainte elle-même. Écarte : une contrainte qui admettrait 0, 100,01 en développé, une valeur sous « Aucune », un
    // mode inconnu, une valeur absente sous un mode, ou qui bornerait la prise de commande à 100.
    test('réglages d’une version, contraintes en base (CHECK) en SQL direct : combinaisons refusées et admises pour chaque type ; colonne bornée à 99 999,99', async () => {
      await horsDuPassageDeMinuit();
      const plan = await b.ok(creerPlan({}), 201);
      const [{ id: versionId }] = (await b.sql.query('SELECT "id" FROM "VersionPlanCommercial" WHERE "planId" = $1', [plan.id])).rows;
      const essai = (type, mode, valeur) => b.essaiSql([
        ['SET LOCAL session_replication_role = replica', []],
        [`UPDATE "VersionPlanCommercial" SET "${type}Mode" = $2, "${type}Valeur" = $3 WHERE "id" = $1`, [versionId, mode, valeur]],
      ]);
      // Tous les écarts sont relevés, puis comparés à une liste vide : un seul passage les montre tous.
      const ecarts = [];
      for (const type of TYPES) {
        // Un mode « En développé » ou « À la prise de commande » sans valeur est refusé (« valeur vide pour AUCUNE seulement »,
        // commentaire de la migration ; règle 1 du cadrage) : la contrainte doit le refuser, et non le laisser passer parce que
        // NULL > 0 n'est ni vrai ni faux.
        for (const [mode, valeur] of [['DEVELOPPE', '0'], ['DEVELOPPE', '100.01'], ['DEVELOPPE', null], ['DEVELOPPE', '-1'], ['AUCUNE', '5'], ['AUCUNE', '0'], ['PRISE_COMMANDE', '0'], ['PRISE_COMMANDE', null], ['PRISE_COMMANDE', '-0.01'], ['AUTRE', null], ['developpe', '5']]) {
          const erreur = await essai(type, mode, valeur);
          if (erreur?.code !== '23514' || erreur?.constraint !== CHECK[type]) ecarts.push(`${type} ${mode} ${valeur} : refus attendu (${CHECK[type]}), obtenu ${JSON.stringify(erreur)}`);
        }
        for (const [mode, valeur] of [['DEVELOPPE', '100'], ['DEVELOPPE', '0.01'], ['PRISE_COMMANDE', '99999.99'], ['PRISE_COMMANDE', '150'], ['AUCUNE', null]]) {
          const erreur = await essai(type, mode, valeur);
          if (erreur !== null) ecarts.push(`${type} ${mode} ${valeur} : admis attendu, obtenu ${JSON.stringify(erreur)}`);
        }
        const debordement = await essai(type, 'PRISE_COMMANDE', '100000');
        if (debordement?.code !== '22003') ecarts.push(`${type} : six chiffres avant la virgule, 22003 attendu, obtenu ${JSON.stringify(debordement)}`);
      }
      const colonnes = (await b.sql.query(`SELECT column_name, data_type, numeric_precision, numeric_scale, column_default, is_nullable FROM information_schema.columns
        WHERE table_name = 'VersionPlanCommercial' AND column_name LIKE 'recurrent%' ORDER BY column_name`)).rows;
      assert.deepEqual(colonnes.map((c) => [c.column_name, c.data_type, c.numeric_precision, c.numeric_scale, c.column_default, c.is_nullable]), [
        ['recurrentAbonnementMode', 'text', null, null, "'AUCUNE'::text", 'NO'],
        ['recurrentAbonnementValeur', 'numeric', 7, 2, null, 'YES'],
        ['recurrentLocationMode', 'text', null, null, "'AUCUNE'::text", 'NO'],
        ['recurrentLocationValeur', 'numeric', 7, 2, null, 'YES'],
      ]);
      assert.deepEqual(ecarts, [], 'contraintes CHECK des réglages des commissions sur contrat');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 2. Commercial à la création d'un contrat (règles 2 et 3 du cadrage v2).
    // ------------------------------------------------------------------------------------------------------------------------
    test('création : abonnement et location financée avec un commercial actif (commercial, administrateur « aussi commercial »), par l’administration et l’assistante technique ; fiche, liste, base et journal CREATION portent le commercial', async () => {
      const cas = [
        ['abonnement, commercial, SA', () => creerAbonnement({ commercialId: b.comptes.COM.id }), b.comptes.COM],
        ['abonnement, administrateur aussi commercial, AT', () => creerAbonnement({ commercialId: b.comptes['AD-COM'].id }, b.par('AT')), b.comptes['AD-COM']],
        ['location, commercial, AD', () => creerLocation({ commercialId: autres.K3.id }, b.par('AD')), autres.K3],
        ['location, commercial, DIR', () => creerLocation({ commercialId: ` ${b.comptes.COM.id} ` }, b.par('DIR')), b.comptes.COM],
      ];
      for (const [quoi, appel, attendu] of cas) {
        const { res, tables } = await ecrit(appel, 201, quoi);
        assert.deepEqual(tables.filter((t) => !['ContratRecurrent', 'JournalSaisieChantier', 'ContratRecurrentLigne'].includes(t)), [], `${quoi} : tables écrites ${tables}`);
        assert.equal(res.body.commercialId, attendu.id, `${quoi} : réponse`);
        assert.deepEqual(res.body.commercial, commercial(attendu), `${quoi} : commercial de la réponse`);
        assert.equal(await commercialEnBase(res.body.id), attendu.id, `${quoi} : base`);
        const lue = await fiche(res.body.id);
        assert.deepEqual([lue.commercialId, lue.commercial], [attendu.id, commercial(attendu)], `${quoi} : fiche`);
        const liste = await b.ok(b.appeler('get', '/contrats-recurrents'));
        assert.deepEqual(choisir(liste.find((c) => c.id === res.body.id), ['commercialId', 'commercial']), { commercialId: attendu.id, commercial: commercial(attendu) }, `${quoi} : liste`);
        const journal = await journalDuContrat(res.body.id);
        assert.deepEqual(journal.map((e) => e.action), ['CREATION'], `${quoi} : journal`);
        assert.deepEqual([journal[0].apres.commercialId, journal[0].apres.commercial], [attendu.id, commercial(attendu)], `${quoi} : journal CREATION`);
      }
    });

    test('création sans commercial : clé absente, null ou vide, pour un abonnement, une location et un contrat de maintenance ; commercial null partout', async () => {
      const cas = [
        ['abonnement, clé absente', () => creerAbonnement()],
        ['abonnement, null', () => creerAbonnement({ commercialId: null })],
        ['abonnement, vide', () => creerAbonnement({ commercialId: '' })],
        ['location, clé absente', () => creerLocation()],
        ['location, null', () => creerLocation({ commercialId: null })],
        ['maintenance, clé absente', () => creerAbonnement({ type: 'MAINTENANCE' })],
        ['maintenance, null', () => creerAbonnement({ type: 'MAINTENANCE', commercialId: null })],
        ['maintenance, vide', () => creerAbonnement({ type: 'MAINTENANCE', commercialId: '' })],
      ];
      for (const [quoi, appel] of cas) {
        const { res } = await ecrit(appel, 201, quoi);
        assert.deepEqual([res.body.commercialId, res.body.commercial], [null, null], `${quoi} : réponse`);
        assert.equal(await commercialEnBase(res.body.id), null, `${quoi} : base`);
        assert.equal((await fiche(res.body.id)).commercial, null, `${quoi} : fiche`);
      }
    });

    test('création, refus sans rien écrire : contrat de maintenance avec un commercial (400), compte désactivé, non commercial (administrateur, directeur, conducteur de travaux) ou inconnu (400), valeur qui n’est pas un texte (400) ; clé d’intégration (401)', async () => {
      const cas = [
        ['maintenance avec un commercial', () => creerAbonnement({ type: 'MAINTENANCE', commercialId: b.comptes.COM.id }), REFUS.maintenance],
        ['commercial désactivé (abonnement)', () => creerAbonnement({ commercialId: autres.K2.id }), REFUS.inconnu],
        ['commercial désactivé (location)', () => creerLocation({ commercialId: autres.K2.id }), REFUS.inconnu],
        ['administrateur non commercial', () => creerAbonnement({ commercialId: b.comptes.AD.id }), REFUS.inconnu],
        ['directeur', () => creerAbonnement({ commercialId: b.comptes.DIR.id }), REFUS.inconnu],
        ['conducteur de travaux', () => creerLocation({ commercialId: b.comptes.CT.id }), REFUS.inconnu],
        ['compte inconnu', () => creerAbonnement({ commercialId: randomUUID() }), REFUS.inconnu],
        ['nombre', () => creerAbonnement({ commercialId: 12 }), REFUS.invalide],
        ['objet', () => creerLocation({ commercialId: { id: b.comptes.COM.id } }), REFUS.invalide],
        ['tableau', () => creerAbonnement({ commercialId: [b.comptes.COM.id] }), REFUS.invalide],
      ];
      for (const [quoi, appel, message] of cas) await b.refuse(appel, 400, message, quoi);
      await b.refuse(() => creerAbonnement({ commercialId: b.comptes.COM.id }, autres.cle), 401, REFUS.session, 'clé d’intégration');
      await b.refuse(() => creerAbonnement({ commercialId: b.comptes.COM.id }, b.par('COM')), 403, REFUS.garde, 'commercial');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 3. Changement motivé du commercial (règle 3 du cadrage v2).
    // ------------------------------------------------------------------------------------------------------------------------
    test('changement : chaque compte de l’administration et l’assistante technique (SA, AD, AD-COM, DIR, AT, AT2) change le commercial (200) ; seuls le contrat et son journal sont écrits ; entrée CHANGEMENT_COMMERCIAL exacte (avant, après, motif, auteur) ; lue par la route du journal', async () => {
      const contrat = await abonnement();
      let enPlace = null;
      for (const [rang, code] of ADMIS.entries()) {
        const nouveau = rang % 2 === 0 ? b.comptes.COM : b.comptes['AD-COM'];
        const texte = motif(`changement par ${code}`);
        const { res, tables } = await ecrit(() => changer(contrat.id, { commercialId: nouveau.id, motif: texte }, b.par(code)), 200, code);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : tables écrites`);
        assert.deepEqual([res.body.id, res.body.commercialId, res.body.commercial], [contrat.id, nouveau.id, commercial(nouveau)], `${code} : réponse`);
        assert.equal(await commercialEnBase(contrat.id), nouveau.id, `${code} : base`);
        assert.deepEqual(await derniereEntree(contrat.id), entreeChangement(contrat.id, code, enPlace, nouveau, texte), `${code} : journal`);
        enPlace = nouveau;
      }
      const journal = await journalDuContrat(contrat.id);
      assert.deepEqual(journal.map((e) => e.action), ['CREATION', ...ADMIS.map(() => 'CHANGEMENT_COMMERCIAL')]);
      const lu = await b.ok(b.appeler('get', `/contrats-recurrents/${contrat.id}/journal-saisies`));
      assert.deepEqual([lu[0].action, lu[0].apres, lu[0].motif], ['CHANGEMENT_COMMERCIAL', { commercialId: enPlace.id, commercialNom: enPlace.name }, motif('changement par AT2')]);
    });

    test('changement, droits : 403 au conducteur de travaux, au responsable, au directeur commercial, à l’assistante commerciale, au comptable, au technicien et au commercial ; 401 sans session et par une clé d’intégration ; rien n’est écrit', async () => {
      const contrat = await abonnement({ commercialId: b.comptes.COM.id });
      const corps = { commercialId: b.comptes['AD-COM'].id, motif: motif() };
      for (const code of REFUSES) await b.refuse(() => changer(contrat.id, corps, b.par(code)), 403, REFUS.garde, code);
      await b.refuse(() => changer(contrat.id, corps, null), 401, REFUS.authentification, 'sans session');
      await b.refuse(() => changer(contrat.id, corps, autres.cle), 401, REFUS.session, 'clé d’intégration');
      assert.equal(await commercialEnBase(contrat.id), b.comptes.COM.id);
    });

    test('changement, corps et motif : sans la clé commercialId (400), motif absent, trop court, trop long, avec un caractère de contrôle ou de mise en forme, ou qui n’est pas un texte (400), sans rien écrire ; motif de 3 et de 500 caractères admis, enregistré sans ses espaces de bord', async () => {
      const contrat = await abonnement();
      await b.refuse(() => changer(contrat.id, {}), 400, REFUS.invalide, 'corps vide');
      await b.refuse(() => changer(contrat.id, { motif: motif() }), 400, REFUS.invalide, 'sans la clé commercialId');
      // La clé commercialId est contrôlée avant le motif.
      await b.refuse(() => changer(contrat.id, { motif: 'x' }), 400, REFUS.invalide, 'sans la clé ni motif valide');
      for (const [quoi, texte] of [['absent', undefined], ['vide', ''], ['deux caractères', 'ab'], ['espaces', '     '], ['501 caractères', 'a'.repeat(501)],
        ['retour à la ligne', 'TEST motif\nsur deux lignes'], ['espace sans chasse', 'TEST motif\u200b'], ['nombre', 123], ['null', null]]) {
        await b.refuse(() => changer(contrat.id, { commercialId: b.comptes.COM.id, ...(texte === undefined ? {} : { motif: texte }) }), 400, REFUS.motif, `motif ${quoi}`);
      }
      await b.ok(changer(contrat.id, { commercialId: b.comptes.COM.id, motif: '  abc  ' }));
      assert.equal((await derniereEntree(contrat.id)).motif, 'abc');
      const long = `TEST ${'é'.repeat(495)}`;
      await b.ok(changer(contrat.id, { commercialId: null, motif: long }));
      assert.equal((await derniereEntree(contrat.id)).motif, long);
    });

    test('changement : ajout sur un contrat sans commercial, remplacement, retrait (null ou vide), commercial désactivé depuis remplacé ; refus sans rien écrire : contrat inconnu (404), commercial désactivé, non commercial ou inconnu (400), valeur qui n’est pas un texte (400), commercial inchangé (409)', async () => {
      // Location financée sans commercial : ajout, puis retrait par une chaîne vide.
      const location = await b.ok(creerLocation(), 201);
      await b.ok(changer(location.id, { commercialId: autres.K3.id, motif: motif('ajout') }));
      assert.deepEqual(await derniereEntree(location.id), entreeChangement(location.id, 'SA', null, autres.K3, motif('ajout')));
      await b.refuse(() => changer(location.id, { commercialId: autres.K3.id, motif: motif() }), 409, REFUS.inchange, 'même commercial');
      const retrait = await b.ok(changer(location.id, { commercialId: '', motif: motif('retrait') }));
      assert.deepEqual([retrait.commercialId, retrait.commercial, await commercialEnBase(location.id)], [null, null, null]);
      assert.deepEqual(await derniereEntree(location.id), entreeChangement(location.id, 'SA', autres.K3, null, motif('retrait')));
      await b.refuse(() => changer(location.id, { commercialId: null, motif: motif() }), 409, REFUS.inchange, 'aucun sur un contrat sans commercial');
      await b.refuse(() => changer(location.id, { commercialId: '', motif: motif() }), 409, REFUS.inchange, 'vide sur un contrat sans commercial');
      // Abonnement : commercial désactivé après coup, gardé sur le contrat, puis remplacé ; il ne se choisit plus.
      const s = b.suffixe();
      const parti = await b.prisma.user.create({ data: { email: `i4a.parti.${s}@iris.test`, name: `TEST I-4a parti ${s}`, role: 'COMMERCIAL' } });
      const contrat = await abonnement({ commercialId: parti.id });
      await b.prisma.user.update({ where: { id: parti.id }, data: { actif: false } });
      assert.deepEqual((await fiche(contrat.id)).commercial, commercial(parti), 'commercial désactivé gardé sur la fiche');
      for (const [quoi, valeur, statut, message] of [
        ['commercial désactivé', autres.K2.id, 400, REFUS.inconnu], ['le commercial en place, désactivé', parti.id, 400, REFUS.inconnu],
        ['administrateur non commercial', b.comptes.AD.id, 400, REFUS.inconnu], ['technicien', b.comptes.TECH.id, 400, REFUS.inconnu],
        ['compte inconnu', randomUUID(), 400, REFUS.inconnu], ['nombre', 7, 400, REFUS.invalide], ['booléen', true, 400, REFUS.invalide], ['objet', { id: b.comptes.COM.id }, 400, REFUS.invalide],
      ]) await b.refuse(() => changer(contrat.id, { commercialId: valeur, motif: motif() }), statut, message, quoi);
      await b.ok(changer(contrat.id, { commercialId: b.comptes.COM.id, motif: motif('remplacement') }));
      assert.deepEqual(await derniereEntree(contrat.id), entreeChangement(contrat.id, 'SA', parti, b.comptes.COM, motif('remplacement')));
      // Contrat inconnu : 404, avant le contrôle du commercial demandé.
      await b.refuse(() => changer(randomUUID(), { commercialId: b.comptes.COM.id, motif: motif() }), 404, REFUS.introuvable, 'contrat inconnu');
      await b.refuse(() => changer(randomUUID(), { commercialId: 7, motif: motif() }), 404, REFUS.introuvable, 'contrat inconnu, commercial invalide');
    });

    test('changement, refus 409 sans rien écrire et dans l’ordre : contrat de maintenance (même pour aucun commercial), puis contrat terminé ou annulé (même avec un commercial inconnu) ; PATCH /api/contrats-recurrents/:id refuse la clé commercialId (400)', async () => {
      const maintenance = await abonnement({ type: 'MAINTENANCE' });
      for (const valeur of [b.comptes.COM.id, null, '', randomUUID(), 7]) {
        await b.refuse(() => changer(maintenance.id, { commercialId: valeur, motif: motif() }), 409, REFUS.maintenance, `maintenance, ${JSON.stringify(valeur)}`);
      }
      await b.ok(b.changerStatut(maintenance.id, 'TERMINE'));
      await b.refuse(() => changer(maintenance.id, { commercialId: b.comptes.COM.id, motif: motif() }), 409, REFUS.maintenance, 'maintenance terminée');
      for (const statut of ['TERMINE', 'ANNULE']) {
        const contrat = await abonnement({ commercialId: b.comptes.COM.id });
        await b.ok(b.changerStatut(contrat.id, statut));
        for (const valeur of [b.comptes['AD-COM'].id, b.comptes.COM.id, null, randomUUID()]) {
          await b.refuse(() => changer(contrat.id, { commercialId: valeur, motif: motif() }), 409, REFUS.terminal, `${statut}, ${valeur}`);
        }
      }
      const contrat = await abonnement({ commercialId: b.comptes.COM.id });
      for (const corps of [{ commercialId: b.comptes['AD-COM'].id }, { commercialId: null }, { commercialId: b.comptes['AD-COM'].id, libelle: 'TEST nouveau libellé' }]) {
        await b.refuse(() => b.modifierContrat(contrat.id, corps), 400, REFUS.parSaRoute, `PATCH /:id ${JSON.stringify(corps)}`);
      }
      assert.equal(await commercialEnBase(contrat.id), b.comptes.COM.id);
    });

    // M9 du contrôle de cohérence du cadrage : la commission ne dépend pas de la facturation ; le commercial n'est pas dans la
    // liste de garder_contrat_recurrent_facture (migration 20261229130000, point 2).
    test('changement : un abonnement qui a une facture d’échéance émise garde ses options figées (déclencheur) mais son commercial se change (200, et UPDATE admis en base)', async () => {
      const contrat = await abonnement({ commercialId: b.comptes.COM.id, lignes: [b.ligne()] });
      const facture = await b.facturer(contrat.id, '2025-01-01');
      await b.emise(facture.id);
      const terme = await b.essaiSql([['UPDATE "ContratRecurrent" SET "terme" = \'ECHU\' WHERE "id" = $1', [contrat.id]]]);
      assert.equal(terme?.code, '23514', `options figées : ${JSON.stringify(terme)}`);
      assert.equal(await b.essaiSql([['UPDATE "ContratRecurrent" SET "commercialId" = $2 WHERE "id" = $1', [contrat.id, b.comptes['AD-COM'].id]]]), null, 'commercial non figé en base');
      const { tables } = await ecrit(() => changer(contrat.id, { commercialId: b.comptes['AD-COM'].id, motif: motif('après la première facture') }), 200, 'contrat facturé');
      assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier']);
      assert.equal(await commercialEnBase(contrat.id), b.comptes['AD-COM'].id);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 5. Conversion d'un devis en abonnement (K-5 ; M12 : commercial copié même inactif).
    // ------------------------------------------------------------------------------------------------------------------------
    test('conversion d’un devis signé en abonnement : le commercial du devis est repris sur le contrat (fiche, base, journal CREATION), même désactivé entre la signature et la conversion ; sans commercial sur le devis, aucun', async () => {
      const an = Number(jourSociete().slice(0, 4)) + 1;
      const abonnementDevis = {
        periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 0, tauxAugmentation: '0', dateDebutPrevue: `01-01-${an}`,
        lignes: [{ designation: 'TEST Abonnement I-4a', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: '100', tauxTva: '20' }],
      };
      const devisSigne = async (commercialId) => {
        const devis = await b.ok(b.appeler('post', '/devis', {
          clientId: b.client.id, objet: `TEST Devis I-4a ${b.suffixe()}`, commercialId,
          lignes: [{ designation: 'TEST Pose', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 45, tauxTva: 20 }], abonnement: abonnementDevis,
        }), 201);
        assert.equal(devis.commercialId, commercialId, 'commercial du devis');
        await b.ok(b.appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST Signataire I-4a', confirme: true }), 201);
        return devis;
      };
      const convertir = (id) => b.ok(b.appeler('post', `/devis/${id}/convertir`, { cible: 'ABONNEMENT', regimeConsommateur: false }), 201);
      // Commercial actif à la conversion.
      const avecCommercial = await convertir((await devisSigne(autres.K3.id)).id);
      assert.deepEqual([avecCommercial.commercialId, avecCommercial.commercial], [autres.K3.id, commercial(autres.K3)]);
      // Commercial désactivé après la signature : repris tel quel (lecture écartée : refus de la conversion, ou contrat sans
      // commercial parce que le compte n'est plus actif).
      const devis = await devisSigne(autres.K1.id);
      await b.prisma.user.update({ where: { id: autres.K1.id }, data: { actif: false } });
      const contrat = await convertir(devis.id);
      assert.deepEqual([contrat.commercialId, contrat.commercial], [autres.K1.id, commercial(autres.K1)], 'commercial désactivé repris');
      assert.equal(await commercialEnBase(contrat.id), autres.K1.id);
      assert.deepEqual((await fiche(contrat.id)).commercial, commercial(autres.K1));
      const [creation] = await journalDuContrat(contrat.id);
      assert.deepEqual([creation.action, creation.apres.commercialId], ['CREATION', autres.K1.id]);
      // Devis sans commercial : contrat sans commercial.
      const sans = await convertir((await devisSigne(null)).id);
      assert.deepEqual([sans.commercialId, sans.commercial, await commercialEnBase(sans.id)], [null, null, null]);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 6. Contraintes en base du commercial du contrat (migration 20261229130000, point 2).
    // ------------------------------------------------------------------------------------------------------------------------
    test('contraintes en base : jamais de commercial sur un contrat de maintenance (CHECK), commercial qui existe (clé étrangère), compte référencé non supprimable (RESTRICT), index sur commercialId', async () => {
      const maintenance = await abonnement({ type: 'MAINTENANCE' });
      const contrat = await abonnement({ commercialId: b.comptes.COM.id });
      const replica = ['SET LOCAL session_replication_role = replica', []];
      let erreur = await b.essaiSql([replica, ['UPDATE "ContratRecurrent" SET "commercialId" = $2 WHERE "id" = $1', [maintenance.id, b.comptes.COM.id]]]);
      assert.deepEqual([erreur?.code, erreur?.constraint], ['23514', 'ContratRecurrent_commercial_type_check'], JSON.stringify(erreur));
      erreur = await b.essaiSql([replica, ['UPDATE "ContratRecurrent" SET "type" = \'MAINTENANCE\' WHERE "id" = $1', [contrat.id]]]);
      assert.deepEqual([erreur?.code, erreur?.constraint], ['23514', 'ContratRecurrent_commercial_type_check'], JSON.stringify(erreur));
      erreur = await b.essaiSql([['UPDATE "ContratRecurrent" SET "commercialId" = $2 WHERE "id" = $1', [contrat.id, randomUUID()]]]);
      assert.deepEqual([erreur?.code, erreur?.constraint], ['23503', 'ContratRecurrent_commercialId_fkey'], JSON.stringify(erreur));
      const s = b.suffixe();
      const seul = await b.prisma.user.create({ data: { email: `i4a.seul.${s}@iris.test`, name: `TEST I-4a seul ${s}`, role: 'COMMERCIAL' } });
      const sien = await abonnement({ commercialId: seul.id });
      erreur = await b.essaiSql([['DELETE FROM "User" WHERE "id" = $1', [seul.id]]]);
      assert.deepEqual([erreur?.code, erreur?.constraint], ['23503', 'ContratRecurrent_commercialId_fkey'], JSON.stringify(erreur));
      assert.equal(await commercialEnBase(sien.id), seul.id);
      const index = (await b.sql.query(`SELECT indexdef FROM pg_indexes WHERE tablename = 'ContratRecurrent' AND indexname = 'ContratRecurrent_commercialId_idx'`)).rows;
      assert.equal(index.length, 1);
      assert.match(index[0].indexdef, /\("commercialId"\)/);
    });

    // Suppression d'un compte (DELETE /api/users/:id) : un commercial qui ne porte qu'un contrat récurrent reçoit le refus lisible
    // des comptes porteurs de données métier (comme le commercial d'un devis, I-1c), et non le message de course de la clé
    // étrangère (« vient d'être rattaché ») ; rien n'est écrit, le compte reste, le contrat garde son commercial.
    test('suppression d’un compte commercial d’un contrat récurrent : 409 lisible (« auteur de données tracées »), sans rien écrire, le compte et le commercial du contrat restent', async () => {
      const s = b.suffixe();
      const seul = await b.prisma.user.create({ data: { email: `i4a.suppression.${s}@iris.test`, name: `TEST I-4a suppression ${s}`, role: 'COMMERCIAL' } });
      const sien = await abonnement({ commercialId: seul.id });
      const { res, tables } = await ecrit(() => b.appeler('delete', `/users/${seul.id}`, undefined, SA()), 409, 'suppression du commercial d’un contrat');
      assert.equal(res.body.error, 'Ce compte est l’auteur de données tracées : le supprimer effacerait une preuve de traçabilité. Désactivez-le plutôt pour lui retirer l’accès.');
      assert.deepEqual(tables, []);
      assert.ok(await b.prisma.user.findUnique({ where: { id: seul.id } }));
      assert.equal(await commercialEnBase(sien.id), seul.id);
    });

    // Verrou partagé des arrêtés (commercial.ts, verrouillerArretesPartage, pris avant le verrou du contrat) : une connexion distincte
    // tient le verrou exclusif d'un arrêté en cours (pg_advisory_xact_lock(hashtext('commissions-arretes')), celui d'arreteRoutes.ts) ;
    // le changement du commercial l'attend (toujours en cours après 800 ms), puis aboutit (200). Écarte : un changement qui lit les
    // arrêtés sans ce verrou pendant qu'un arrêté fige le mois de la signature (commercial changé dans un mois arrêté).
    test('changement : attend le verrou exclusif d’un arrêté en cours, puis aboutit', async () => {
      const contrat = await abonnement();
      const verrou = await b.pool.connect();
      try {
        await verrou.query('BEGIN');
        await verrou.query(`SELECT pg_advisory_xact_lock(hashtext('commissions-arretes'))`);
        let fini = false;
        const enCours = changer(contrat.id, { commercialId: b.comptes.COM.id, motif: motif('pendant un arrêté') }).then((res) => { fini = true; return res; });
        await new Promise((r) => setTimeout(r, 800));
        const pendant = fini;
        await verrou.query('ROLLBACK');
        const res = await enCours;
        assert.equal(pendant, false, 'le changement attend le verrou des arrêtés');
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.equal(await commercialEnBase(contrat.id), b.comptes.COM.id);
      } finally {
        await verrou.query('ROLLBACK').catch(() => {});
        verrou.release();
      }
    });

    // #1130 (N1 de l'audit des droits de #1129) : PATCH /api/contrats-recurrents/:id prend le verrou partagé des arrêtés, avant celui
    // du contrat, quand son corps porte dateSignature (routes.ts, verrouillerArretesPartage). Une connexion distincte tient le verrou
    // exclusif d'un arrêté en cours (celui d'arreteRoutes.ts) : une modification du seul libellé aboutit sans l'attendre ; une saisie
    // de la date l'attend (toujours en cours après 800 ms), puis aboutit (200). Écarte : une date lue et déplacée sans ce verrou
    // pendant qu'un arrêté fige le mois de la signature ; un verrou pris pour toute modification (la règle codée le limite au corps
    // qui porte la date : une modification qui ne la touche pas n'attend pas un arrêté).
    test('modification de la date de signature (#1130) : attend le verrou exclusif d’un arrêté en cours, puis aboutit ; une modification sans la date ne l’attend pas', async () => {
      const contrat = await abonnement();
      const verrou = await b.pool.connect();
      let sansDate;
      try {
        await verrou.query('BEGIN');
        await verrou.query(`SELECT pg_advisory_xact_lock(hashtext('commissions-arretes'))`);
        const libelle = `TEST Libellé pendant un arrêté ${b.suffixe()}`;
        sansDate = modifier(contrat.id, { libelle }).then((res) => res);
        const resSansDate = await Promise.race([sansDate, new Promise((r) => setTimeout(() => r(null), 5_000))]);
        assert.ok(resSansDate, 'le libellé seul n’attend pas le verrou des arrêtés');
        assert.equal(resSansDate.status, 200, JSON.stringify(resSansDate.body));
        let fini = false;
        const enCours = modifier(contrat.id, { dateSignature: '21-04-2025', motif: motif('date pendant un arrêté') }).then((res) => { fini = true; return res; });
        await new Promise((r) => setTimeout(r, 800));
        const pendant = fini;
        await verrou.query('ROLLBACK');
        const res = await enCours;
        assert.equal(pendant, false, 'la saisie de la date attend le verrou des arrêtés');
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.deepEqual([await signatureEnBase(contrat.id), (await enBase(contrat.id)).libelle], ['2025-04-21', libelle]);
      } finally {
        await verrou.query('ROLLBACK').catch(() => {});
        verrou.release();
        await sansDate?.catch(() => {});
      }
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 3 (suite). Mois de commission arrêté. L'arrêté est définitif dans la base du fichier : seuls les tests de la date de signature
    // corrigée (section 7), qui s'en servent, le suivent.
    // ------------------------------------------------------------------------------------------------------------------------
    // Réglages : fait générateur à la commande, jour de coupure le 20 ; premier arrêté : avril 2025, du 21-03-2025 au 20-04-2025.
    // Lectures écartées : mois civil (le 21-04-2025, dans le mois de commission de mai, serait refusé) ; comparaison stricte (le
    // 20-04-2025, dernier jour arrêté, serait admis) ; seuls les mois qui ont un arrêté (le 15-01-2025, réputé arrêté avant le
    // premier arrêté, serait admis) ; contrôle de la date de création au lieu de la signature (un contrat créé aujourd'hui avec une
    // signature d'avril 2025 serait admis) ; refus de la création avec commercial dans un mois arrêté (la règle la garde).
    test('mois arrêté : signature au plus tard au dernier jour arrêté (mois réputés arrêtés compris, jour de coupure suivi) refusée en 409 sans rien écrire, même pour un retrait, avant le contrôle du commercial et de l’inchangé ; le lendemain admis ; sans date de signature admis ; création dans un mois arrêté avec son commercial admise ; signatureMoisArrete de la fiche', async () => {
      const signes = {};
      for (const [cle, jour] of [['dernierJour', '20-04-2025'], ['lendemain', '21-04-2025'], ['finAvril', '30-04-2025']]) {
        signes[cle] = await abonnement({ dateSignature: jour, commercialId: b.comptes.COM.id });
      }
      // Depuis le sous-lot I-4b-1 (arreteRoutes.ts, moisAnterieurNonVide ; règle 12 du cadrage d'I-4, version 2), un contrat signé
      // d'un commercial dans un mois plus ancien refuse le premier arrêté, comme une affaire : le contrat signé le 15-01-2025 (mois
      // réputé arrêté) n'a pas de commercial avant l'arrêté ; celui qui en porte un est créé après (contrat tardif, admis).
      const reputeSansCommercial = await abonnement({ dateSignature: '15-01-2025' });
      const sansSignature = await abonnement({ commercialId: b.comptes.COM.id });
      const maintenance = await abonnement({ type: 'MAINTENANCE', dateSignature: '15-01-2025' });
      // Avant tout arrêté : rien n'est arrêté.
      for (const [cle, contrat] of Object.entries({ ...signes, reputeSansCommercial, sansSignature, maintenance })) {
        assert.equal((await fiche(contrat.id)).signatureMoisArrete, false, `${cle} : avant tout arrêté`);
      }
      await b.ok(b.appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: 20 }));
      await b.ok(b.appeler('post', '/commissions/arretes', { mois: '2025-04' }), 201);
      const [arrete] = (await b.sql.query('SELECT "mois", "premierJour"::text AS p, "dernierJour"::text AS d FROM "ArreteCommission"')).rows;
      assert.deepEqual(arrete, { mois: '2025-04', p: '2025-03-21', d: '2025-04-20' }, 'bornes du premier arrêté');
      assert.equal((await fiche(reputeSansCommercial.id)).signatureMoisArrete, true, 'mois réputé arrêté, sans commercial');
      signes['reputé'] = await abonnement({ dateSignature: '15-01-2025', commercialId: b.comptes.COM.id });
      // Refusés : mois réputé arrêté et dernier jour arrêté.
      for (const cle of ['reputé', 'dernierJour']) {
        assert.equal((await fiche(signes[cle].id)).signatureMoisArrete, true, `${cle} : fiche`);
        for (const valeur of [b.comptes['AD-COM'].id, null, b.comptes.COM.id, autres.K2.id, randomUUID(), 7]) {
          await b.refuse(() => changer(signes[cle].id, { commercialId: valeur, motif: motif() }), 409, REFUS.moisArrete, `${cle}, ${JSON.stringify(valeur)}`);
        }
        assert.equal(await commercialEnBase(signes[cle].id), b.comptes.COM.id);
      }
      // Un contrat terminé dans un mois arrêté : le refus du statut vient d'abord.
      await b.ok(b.changerStatut(signes.dernierJour.id, 'TERMINE'));
      await b.refuse(() => changer(signes.dernierJour.id, { commercialId: null, motif: motif() }), 409, REFUS.terminal, 'terminé dans un mois arrêté');
      // Admis : lendemain du dernier jour arrêté (même mois civil), fin du mois civil, sans date de signature.
      for (const [cle, contrat] of [['lendemain', signes.lendemain], ['finAvril', signes.finAvril], ['sansSignature', sansSignature]]) {
        assert.equal((await fiche(contrat.id)).signatureMoisArrete, false, `${cle} : fiche`);
        await b.ok(changer(contrat.id, { commercialId: b.comptes['AD-COM'].id, motif: motif(cle) }));
        assert.equal(await commercialEnBase(contrat.id), b.comptes['AD-COM'].id, `${cle} : base`);
      }
      // Contrat de maintenance signé dans un mois arrêté : jamais « signé dans un mois arrêté » (il n'a pas de commercial).
      assert.equal((await fiche(maintenance.id)).signatureMoisArrete, false, 'maintenance');
      // Contrat créé après l'arrêté de son mois : il garde le commercial saisi à sa création, puis ne se change plus.
      const tardif = await b.ok(creerAbonnement({ dateSignature: '10-04-2025', commercialId: b.comptes.COM.id }, b.par('AT')), 201);
      assert.equal(await commercialEnBase(tardif.id), b.comptes.COM.id);
      assert.equal((await fiche(tardif.id)).signatureMoisArrete, true);
      await b.refuse(() => changer(tardif.id, { commercialId: null, motif: motif() }, b.par('AT')), 409, REFUS.moisArrete, 'contrat tardif');
      const location = await b.ok(creerLocation({ dateSignature: '01-04-2025', commercialId: autres.K3.id }), 201);
      assert.deepEqual([await commercialEnBase(location.id), (await fiche(location.id)).signatureMoisArrete], [autres.K3.id, true]);
      await b.refuse(() => changer(location.id, { commercialId: b.comptes.COM.id, motif: motif() }), 409, REFUS.moisArrete, 'location tardive');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 7. Date de signature corrigée dans un mois de commission arrêté (réponse de Nelson du 30-12-2026 à la question N1 de #1133,
    //    « Correction motivée, sans second compte », #1080, commentaire 8225451675 : « Le gestionnaire des contrats corrige la date
    //    avec un motif journalisé. Une commission déjà comptée reste figée et n'est jamais recomptée ; sinon le contrat compte selon
    //    la nouvelle date. »). Le refus 409 de #1132 (REFUS_DATE_SIGNATURE_ARRETEE) est retiré : la correction passe par
    //    PATCH /api/contrats-recurrents/:id, motif obligatoire, journal MODIFICATION. Les montants sont prouvés par
    //    commissions-contrats-date-corrigee.test.mjs ; ici, les contrats ne sont pas comptés (aucun plan pour leurs commerciaux).
    // ------------------------------------------------------------------------------------------------------------------------
    // Écriture admise : 200, seuls le contrat et son journal changent, entrée MODIFICATION (avant, après, motif, auteur) ; la réponse
    // et la base portent la date attendue.
    const iso = (jour) => (jour === null ? null : `${jour}T00:00:00.000Z`);
    const admis = async (quoi, contrat, corps, code, attendue) => {
      const avant = await journalDuContrat(contrat.id);
      const dateAvant = await signatureEnBase(contrat.id);
      const { res, tables } = await ecrit(() => modifier(contrat.id, corps, b.par(code)), 200, quoi);
      assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${quoi} : tables écrites`);
      assert.equal(res.body.dateSignature, iso(attendue), `${quoi} : réponse`);
      assert.equal(await signatureEnBase(contrat.id), attendue, `${quoi} : base`);
      const journal = await journalDuContrat(contrat.id);
      assert.equal(journal.length, avant.length + 1, `${quoi} : une entrée`);
      const entree = journal.at(-1);
      assert.deepEqual(
        [entree.action, entree.motif, entree.auteurId, entree.avant.dateSignature, entree.apres.dateSignature],
        ['MODIFICATION', corps.motif ?? motif('modification du contrat'), acteur(code).id, iso(dateAvant), iso(attendue)],
        `${quoi} : journal`,
      );
      return res.body;
    };

    // Arrêté du banc : avril 2025, du 21-03-2025 au 20-04-2025 (coupure le 20). Chaque contrat signé au plus tard au dernier jour
    // arrêté (réputé arrêté compris) voit sa date déplacée (autre jour du même mois, autre mois arrêté, mois ouvert, écriture
    // AAAA-MM-JJ, date éloignée) ou vidée (null, vide), par un compte admis différent à chaque fois, avec le motif de la modification.
    // Une fois la date dans un mois ouvert (ou vidée), le contrat n'est plus « signé dans un mois arrêté » et, jamais compté, son
    // commercial s'ajoute (règle 8). Lectures écartées : refus de #1132 maintenu (409) ; correction sans entrée de journal ou sans
    // motif ; compte qui échapperait à la correction ; autre champ ignoré quand la date change ; commercial resté figé après la
    // correction d'un contrat jamais compté ; garde du registre affaiblie.
    test('date de signature corrigée : abonnement ou location signé au plus tard au dernier jour arrêté (mois réputé arrêté compris), avec ou sans commercial ; déplacée (dans son mois, vers un autre mois arrêté, vers un mois ouvert) ou vidée (null, vide) par chaque compte de l’administration et l’assistante technique, avec le motif de la modification (journal MODIFICATION) ; autre champ changé avec elle ; garde du registre inchangée (403, 401) ; contrat jamais compté : commercial ajouté une fois la date dans un mois ouvert', async () => {
      await assurerArreteAvril2025();
      const abonnementCom = await abonnement({ dateSignature: '15-01-2025', commercialId: b.comptes.COM.id });
      const abonnementSans = await abonnement({ dateSignature: '20-04-2025' });
      const locationCom = await b.ok(creerLocation({ dateSignature: '01-04-2025', commercialId: autres.K3.id }), 201);
      const locationSans = await b.ok(creerLocation({ dateSignature: '20-04-2025' }), 201);
      for (const [quoi, contrat] of [['abonnement avec commercial', abonnementCom], ['abonnement sans commercial', abonnementSans], ['location avec commercial', locationCom], ['location sans commercial', locationSans]]) {
        assert.equal((await fiche(contrat.id)).signatureMoisArrete, true, `${quoi} : signé dans un mois arrêté`);
      }
      await admis('abonnement réputé arrêté, autre jour du même mois', abonnementCom, { dateSignature: '14-01-2025' }, 'SA', '2025-01-14');
      await admis('abonnement réputé arrêté, vers le dernier jour arrêté', abonnementCom, { dateSignature: '20-04-2025', motif: motif('date de signature erronée') }, 'AD', '2025-04-20');
      await admis('abonnement, vers le mois ouvert (AAAA-MM-JJ)', abonnementCom, { dateSignature: '2025-04-21' }, 'AD-COM', '2025-04-21');
      await admis('abonnement sans commercial, vers une date ouverte éloignée', abonnementSans, { dateSignature: '15-06-2026' }, 'DIR', '2026-06-15');
      await admis('location du mois arrêté, dans son mois', locationCom, { dateSignature: '05-04-2025' }, 'AT', '2025-04-05');
      await admis('location du mois arrêté, vidée (vide)', locationCom, { dateSignature: '' }, 'AT2', null);
      await admis('location sans commercial, vidée (null)', locationSans, { dateSignature: null }, 'SA', null);
      await admis('location sans commercial, vers le mois ouvert', locationSans, { dateSignature: '21-04-2025' }, 'AT', '2025-04-21');
      // Autre champ changé avec la date : les deux sont écrits.
      const libelle = `TEST Libellé changé avec la date ${b.suffixe()}`;
      await admis('abonnement, libellé et date', abonnementCom, { libelle, dateSignature: '15-01-2025' }, 'AT', '2025-01-15');
      assert.equal((await enBase(abonnementCom.id)).libelle, libelle);
      const dossier = `TEST-DOS-${b.suffixe()}`;
      await admis('location, dossier, loyer et date', locationCom, { numeroDossier: dossier, loyerHt: '99', dateSignature: '10-04-2025' }, 'AD', '2025-04-10');
      assert.deepEqual([(await enBase(locationCom.id)).numeroDossier, (await enBase(locationCom.id)).loyerHt], [dossier, '99.00']);
      // Garde du registre inchangée : les autres comptes, sans session et une clé d'intégration sont refusés, rien n'est écrit.
      for (const code of REFUSES) await b.refuse(() => modifier(abonnementCom.id, { dateSignature: '21-04-2025' }, b.par(code)), 403, REFUS.garde, code);
      await b.refuse(() => modifier(abonnementCom.id, { dateSignature: '21-04-2025' }, null), 401, REFUS.authentification, 'sans session');
      await b.refuse(() => modifier(abonnementCom.id, { dateSignature: '21-04-2025' }, autres.cle), 401, REFUS.session, 'clé d’intégration');
      // Contrats jamais comptés, date désormais dans un mois ouvert : plus « signés dans un mois arrêté », commercial ajouté (200).
      for (const [quoi, contrat, commercial] of [['abonnement', abonnementSans, b.comptes.COM], ['location', locationSans, autres.K3]]) {
        assert.equal((await fiche(contrat.id)).signatureMoisArrete, false, `${quoi} : date dans un mois ouvert`);
        await b.ok(changer(contrat.id, { commercialId: commercial.id, motif: motif(`ajout du commercial, ${quoi}`) }));
        assert.equal(await commercialEnBase(contrat.id), commercial.id, `${quoi} : commercial ajouté`);
      }
      // Date ramenée dans un mois arrêté : le commercial s'y fige de nouveau (règle 8).
      await admis('abonnement ramené dans un mois arrêté', abonnementCom, { dateSignature: '16-01-2025' }, 'DIR', '2025-01-16');
      await b.refuse(() => changer(abonnementCom.id, { commercialId: null, motif: motif() }), 409, REFUS.moisArrete, 'commercial figé de nouveau');
    });

    // Cas admis qui précédaient la réponse de Nelson, inchangés : saisie d'une date manquante, même dans un mois arrêté ; même date
    // renvoyée seule (« inchangé ») ou avec un autre champ changé ; autres champs sans la date ; date d'un mois ouvert déplacée ou
    // vidée, y compris vers un mois arrêté ; contrat de maintenance. Depuis la réponse, une date saisie ou déplacée dans un mois arrêté
    // se corrige ensuite (elle n'est plus figée).
    test('date de signature, cas admis : saisir une date sur un contrat qui n’en a pas, même dans un mois arrêté, puis la corriger ; renvoyer la même date seule (409 « inchangé ») ou avec un autre champ changé (200) ; modifier les autres champs sans la date ; déplacer ou vider la date d’un mois ouvert, y compris vers un mois arrêté, puis la corriger encore ; contrat de maintenance', async () => {
      await assurerArreteAvril2025();
      // Saisie d'une date manquante dans un mois arrêté (mois réputé arrêté, dernier jour arrêté), avec ou sans commercial.
      const abonnementSans = await abonnement({ commercialId: b.comptes.COM.id });
      await admis('saisie, abonnement, mois réputé arrêté', abonnementSans, { dateSignature: '15-01-2025' }, 'AT', '2025-01-15');
      const locationSans = await b.ok(creerLocation({ dateSignature: null }), 201);
      await admis('saisie, location, dernier jour arrêté', locationSans, { dateSignature: '20-04-2025' }, 'AD', '2025-04-20');
      for (const [quoi, contrat] of [['abonnement saisi', abonnementSans], ['location saisie', locationSans]]) {
        assert.equal((await fiche(contrat.id)).signatureMoisArrete, true, `${quoi} : fiche`);
      }
      await b.refuse(() => changer(abonnementSans.id, { commercialId: null, motif: motif() }), 409, REFUS.moisArrete, 'abonnement saisi : commercial figé');
      // Même date renvoyée seule, sous chaque écriture admise par lireDateSignature : « inchangé ».
      for (const meme of ['15-01-2025', '2025-01-15', '2025-01-15T00:00:00.000Z']) {
        await b.refuse(() => modifier(abonnementSans.id, { dateSignature: meme }), 409, REFUS.contratInchange, `abonnement, même date ${meme}`);
      }
      await b.refuse(() => modifier(locationSans.id, { dateSignature: '20-04-2025' }), 409, REFUS.contratInchange, 'location, même date');
      // Même date renvoyée avec un autre champ changé (formulaire qui renvoie tout) : admis, la date reste.
      const libelle = `TEST Libellé avec la même date ${b.suffixe()}`;
      await admis('abonnement, libellé et même date', abonnementSans, { libelle, dateSignature: '2025-01-15T00:00:00.000Z' }, 'DIR', '2025-01-15');
      assert.equal((await enBase(abonnementSans.id)).libelle, libelle);
      const dossier = `TEST-DOS-${b.suffixe()}`;
      await admis('location, dossier et même date', locationSans, { numeroDossier: dossier, dateSignature: '20-04-2025' }, 'AT2', '2025-04-20');
      assert.equal((await enBase(locationSans.id)).numeroDossier, dossier);
      // Autres champs sans la date, sur un contrat signé dans un mois arrêté.
      const autreLibelle = `TEST Libellé sans la date ${b.suffixe()}`;
      await admis('abonnement du mois arrêté, libellé seul', abonnementSans, { libelle: autreLibelle }, 'AD-COM', '2025-01-15');
      await admis('location du mois arrêté, loyer seul', locationSans, { loyerHt: '1000,50' }, 'SA', '2025-04-20');
      assert.deepEqual([(await enBase(abonnementSans.id)).libelle, (await enBase(locationSans.id)).loyerHt], [autreLibelle, '1000.50']);
      // Date saisie dans un mois arrêté, corrigée ensuite.
      await admis('abonnement saisi, corrigé ensuite', abonnementSans, { dateSignature: '21-04-2025' }, 'AT', '2025-04-21');
      await admis('location saisie, corrigée ensuite', locationSans, { dateSignature: '19-04-2025' }, 'AT', '2025-04-19');
      // Date d'un mois ouvert : déplacée dans le mois ouvert, puis vers un mois arrêté, puis corrigée de nouveau.
      const ouvert = await abonnement({ dateSignature: '21-04-2025', commercialId: b.comptes.COM.id });
      assert.equal((await fiche(ouvert.id)).signatureMoisArrete, false, 'lendemain du dernier jour arrêté : ouvert');
      await admis('abonnement ouvert, déplacé dans le mois ouvert', ouvert, { dateSignature: '30-04-2025' }, 'AT', '2025-04-30');
      await admis('abonnement ouvert, déplacé vers un mois arrêté', ouvert, { dateSignature: '14-01-2025' }, 'AT', '2025-01-14');
      await admis('abonnement, de nouveau dans le mois ouvert', ouvert, { dateSignature: '30-04-2025' }, 'SA', '2025-04-30');
      const ouvertVide = await abonnement({ dateSignature: '30-04-2025' });
      await admis('abonnement ouvert, date vidée (null)', ouvertVide, { dateSignature: null }, 'AD', null);
      const locationOuverte = await b.ok(creerLocation({ dateSignature: '21-04-2025', commercialId: autres.K3.id }), 201);
      await admis('location ouverte, déplacée vers un mois arrêté', locationOuverte, { dateSignature: '2025-04-20' }, 'AT', '2025-04-20');
      await admis('location du mois arrêté, vidée', locationOuverte, { dateSignature: null }, 'AT', null);
      const locationVide = await b.ok(creerLocation({ dateSignature: '15-06-2026' }), 201);
      await admis('location ouverte, date vidée (vide)', locationVide, { dateSignature: '' }, 'DIR', null);
      // Contrat de maintenance signé dans un mois arrêté : pas de commission, pas concerné.
      const maintenance = await abonnement({ type: 'MAINTENANCE', dateSignature: '15-01-2025' });
      await admis('maintenance, déplacée', maintenance, { dateSignature: '21-04-2025' }, 'AT', '2025-04-21');
      const maintenanceVide = await abonnement({ type: 'MAINTENANCE', dateSignature: '20-04-2025' });
      await admis('maintenance, vidée', maintenanceVide, { dateSignature: null }, 'SA', null);
      assert.equal((await fiche(maintenance.id)).signatureMoisArrete, false, 'maintenance');
    });

    // Refus restants sur une date d'un mois arrêté (15-01-2025, mois réputé arrêté) : contrat inconnu (404), terminé ou annulé,
    // résiliation notée, facture d'échéance (la date est figée avec les options, en base aussi : déclencheur
    // garder_contrat_recurrent_facture), version lue par l'éditeur périmée, saisie invalide ou motif absent ; la date reste en base.
    // Écarte : correction admise sur un contrat facturé, terminé, annulé ou résilié ; déclencheur des options qui ne garderait plus
    // la date. La même demande, valide, sur un contrat actif sans autre refus, aboutit (200).
    test('date de signature dans un mois arrêté, refus restants sans rien écrire : contrat inconnu (404), terminé ou annulé (409), résiliation notée (409), facture d’échéance (409, et déclencheur en base), version périmée (409), saisie invalide ou motif absent (400) ; la même demande valide sur un contrat actif aboutit', async () => {
      await assurerArreteAvril2025();
      await b.refuse(() => modifier(randomUUID(), { dateSignature: '21-04-2025' }), 404, REFUS.introuvable, 'contrat inconnu');
      const termine = await abonnement({ dateSignature: '15-01-2025', commercialId: b.comptes.COM.id });
      await b.ok(b.changerStatut(termine.id, 'TERMINE'));
      await b.refuse(() => modifier(termine.id, { dateSignature: '21-04-2025' }), 409, REFUS.terminal, 'abonnement terminé');
      const annulee = await b.ok(creerLocation({ dateSignature: '15-01-2025' }), 201);
      await b.ok(b.changerStatut(annulee.id, 'ANNULE'));
      await b.refuse(() => modifier(annulee.id, { dateSignature: null }), 409, REFUS.terminal, 'location annulée');
      const resilie = await abonnement({ dateSignature: '15-01-2025' });
      await b.ok(b.appeler('post', `/contrats-recurrents/${resilie.id}/resiliation`, {
        dateDemande: '10-02-2025', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '17-03-2025', motif: motif('résiliation'), canal: 'LETTRE_RECOMMANDEE',
      }));
      await b.refuse(() => modifier(resilie.id, { dateSignature: '21-04-2025' }), 409, REFUS.resiliation, 'résiliation notée');
      const facture = await abonnement({ dateSignature: '15-01-2025', lignes: [b.ligne()] });
      await b.facturer(facture.id, '2025-01-01');
      await b.refuse(() => modifier(facture.id, { dateSignature: null }), 409, REFUS.facture, 'facture d’échéance (brouillon)');
      await b.refuse(() => modifier(facture.id, { dateSignature: '21-04-2025' }), 409, REFUS.facture, 'facture d’échéance, vers un mois ouvert');
      const enSql = await b.essaiSql([['UPDATE "ContratRecurrent" SET "dateSignature" = \'2025-04-21\' WHERE "id" = $1', [facture.id]]]);
      assert.ok(enSql?.message.startsWith('Contrat récurrent : il a une facture d\'échéance'), `déclencheur des options figées : ${JSON.stringify(enSql)}`);
      const actif = await abonnement({ dateSignature: '15-01-2025' });
      await b.refuse(() => modifier(actif.id, { dateSignature: '21-04-2025', expectedUpdatedAt: '2025-01-01T00:00:00.000Z' }), 409, REFUS.versionPerimee, 'version périmée');
      for (const [quoi, corps, message] of [
        ['date impossible', { dateSignature: '31-02-2025' }, REFUS.dateInvalide],
        ['date qui n’est pas un texte', { dateSignature: 20250421 }, REFUS.dateInvalide],
        ['périodicité invalide', { dateSignature: '21-04-2025', periodiciteFacturationMois: 7 }, REFUS.periodicite],
        ['champ de location sur un abonnement', { dateSignature: '21-04-2025', numeroDossier: 'TEST-DOS' }, REFUS.champsLocation],
        ['motif trop court', { dateSignature: '21-04-2025', motif: 'ab' }, REFUS.motif],
      ]) await b.refuse(() => modifier(actif.id, corps), 400, message, quoi);
      const locationActive = await b.ok(creerLocation({ dateSignature: '15-01-2025' }), 201);
      await b.refuse(() => modifier(locationActive.id, { dateSignature: 'pas une date' }), 400, REFUS.dateInvalide, 'location, date invalide');
      for (const [quoi, contrat] of [['terminé', termine], ['annulée', annulee], ['résilié', resilie], ['facturé', facture], ['actif', actif], ['location active', locationActive]]) {
        assert.equal(await signatureEnBase(contrat.id), '2025-01-15', `${quoi} : date en base`);
      }
      // La même demande, valide, sur un contrat actif sans autre refus : admise.
      await admis('abonnement actif, demande valide', actif, { dateSignature: '21-04-2025' }, 'AT', '2025-04-21');
      await admis('location active, demande valide', locationActive, { dateSignature: null }, 'AD', null);
    });
  });
}
