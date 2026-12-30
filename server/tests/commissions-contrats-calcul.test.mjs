// Sous-lot I-4b-1 : calcul des commissions sur contrats récurrents, en lecture (cadrage d'I-4, version 2, #1080, commentaire
// 8185095911, règles 4 à 10, 15 et 16 ; avis de l'expert-comptable sur le cadrage, commentaire 8185077143, exemples 1 à 11 du § 4
// et textes T19 à T25 du § 5).
//
// Décisions appliquées :
//  - Q-I-7 A (« Dans le plan, hors maintenance ») : mode et valeur de la version du plan, par type de contrat (abonnement,
//    location financée) ; « Aucune » : ni compté ni listé ;
//  - Q-I-2 B et règle 5 : version du plan du commercial du contrat au jour de signature ; règle 4 : mois de commission du jour de
//    signature selon le jour de coupure, sans le fait générateur des affaires ;
//  - réponse de Nelson du 30-12-2026 à la carte C-1, « Celles du début, tout l'engagement » (règle 6) : lignes dont la validité
//    couvre le jour du début, chacune sur tout l'engagement ; augmentation exclue ; base = prix de la période de chaque ligne tel
//    que le contrat l'affiche (arrondi une fois par ligne) × engagement ÷ périodicité (fraction exacte, C-2 en lecture retenue) ;
//  - règle 7 (C-3 en lecture retenue) : à la prise de commande, montant mensuel = prix de la période ÷ mois de la période, remise
//    comprise ; possible sans engagement ;
//  - règle 8 (C-4 en lecture retenue) : hors barème, hors objectifs, hors CA des statistiques ; dans le montant dû et la
//    commission des statistiques ;
//  - règle 9 et avis, § 3.2 (choix par défaut, à confirmer) : base (ou montant mensuel) arrondie au centime, demi au-dessus, puis
//    commission arrondie une fois, contrat par contrat (T25), avant de s'ajouter au montant dû ;
//  - règle 10 et réponse de Nelson du 30-12-2026 à la carte C-5, « Selon une case du plan » : case de la version, décochée par
//    défaut ; cochée, une rétractation exclut le contrat (ni compté ni listé) ; décochée, elle vaut résiliation ; une résiliation de
//    toute autre nature, la fin du contrat (TERMINE) ne changent rien ; seul le statut ANNULE exclut ;
//  - Q-I-16 : signature après la fin du contrat du commercial : listé sans montant (T22) ;
//  - règle 15 : le commercial lit ses contrats dans « Mes commissions », sans accès au registre des contrats ;
//  - règle 16 : l'abonnement porté par un devis est hors du total du devis : aucun double compte avec l'affaire (K-5) ;
//  - règle 12 et choix par défaut du code (en attendant l'arrêté des contrats, I-4b-2) : premier arrêté refusé tant qu'un mois
//    plus ancien a un contrat signé d'un commercial ; un mois qui compte une commission de contrat ne s'arrête pas encore ; un
//    contrat listé sans montant ne bloque pas.
//
// Montants : les exemples de l'avis sont repris à 1 % (unité de calcul de l'avis, aucun taux proposé), à 150 % et à 33,33 % à la
// prise de commande ; chaque attendu est choisi pour qu'une autre lecture plausible donne un autre résultat, nommée dans le
// commentaire du test (« Écarte : … »).
//
// Données : plans, versions et attributions datés du passé, posés en SQL direct en mode réplica (déclencheurs muets), comme
// commissions-mes-commissions.test.mjs ; contrats, lignes, résiliations, devis par l'API. Un commercial par cas, pour que chaque
// relevé ne lise que ses contrats. Toutes les signatures tombent après juin 2024, sauf celles du dernier test (premier arrêté), qui
// arrête juin 2024 : les tests forment un scénario joué dans l'ordre, l'arrêté en dernier.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, banc d'aides/facture-echeance.mjs). Sans TEST_DATABASE_URL,
// il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, describe } from 'node:test';
import { banc, fr, jourSociete } from './aides/facture-echeance.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Sous-lot I-4b-1 : commissions sur contrats récurrents en lecture (bases en développé et à la prise de commande, motifs sans montant, version et mois de la signature, case de la rétractation, hors barème et hors objectifs, Mes commissions, statistiques, premier arrêté)';

// Messages exacts (commissions/arreteRoutes.ts, plansCommerciaux/metier.ts, http/gardes.ts, plansCommerciaux et versions figées).
const REFUS = {
  caseRetractation: 'La case « la rétractation du client annule la commission » attend vrai ou faux.',
  arreteContrats: 'Ce mois compte des commissions sur contrats, que l\'arrêté ne sait pas encore figer : il pourra s\'arrêter quand l\'arrêté des contrats sera livré.',
  premierArrete: (mmaaaa) => `Le premier arrêté part du mois le plus ancien qui a une affaire, un contrat signé d'un commercial ou une prime de suivi marquée : arrêtez d'abord le mois ${mmaaaa}.`,
  administrateurs: 'Accès réservé aux administrateurs',
  registre: 'Accès réservé à l’administration et à l’assistante technique.',
  versionModif: 'Une version de plan commercial ne se modifie pas : créez une nouvelle version à partir d\'une date à venir.',
};
const PLAT = (taux) => [{ plafond: null, taux }];
const COUPURE = 20;

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('i4b1');
    const SA = () => b.par('SA');
    const autres = {};
    let pose;

    // --- Jours et mois de la société (Europe/Paris, réglé par le banc), réécrits ici sans importer le code ---
    const J = (decalage = 0) => {
      const [a, m, j] = jourSociete().split('-').map(Number);
      return new Date(Date.UTC(a, m - 1, j + decalage)).toISOString().slice(0, 10);
    };
    const F = (decalage = 0) => fr(J(decalage));
    const deux = (n) => String(n).padStart(2, '0');
    const moisSuivant = (cle) => { const [a, m] = cle.split('-').map(Number); return m === 12 ? `${a + 1}-01` : `${a}-${deux(m + 1)}`; };
    // Le jour J compte dans le mois de sa date jusqu'au jour de coupure inclus, dans le mois suivant au-delà.
    const moisDe = (jour, coupure = COUPURE) => (coupure === null || Number(jour.slice(8, 10)) <= coupure ? jour.slice(0, 7) : moisSuivant(jour.slice(0, 7)));
    const iso = (jourFr) => `${jourFr.slice(6, 10)}-${jourFr.slice(3, 5)}-${jourFr.slice(0, 2)}`;
    const horsDuPassageDeMinuit = async () => {
      const parties = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date());
      const v = (type) => Number(parties.find((p) => p.type === type).value);
      const reste = 86_400_000 - ((v('hour') * 60 + v('minute')) * 60 + v('second')) * 1000;
      if (reste < 90_000) await new Promise((r) => setTimeout(r, reste + 2_000));
    };

    // --- Écritures en mode réplica (déclencheurs muets : plans et attributions datés du passé) ---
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
    // Plan du commercial : versions datées (2024-01-01 par défaut), attribution à `attribution`.
    const planPour = async (compte, versions, { attribution = '2024-01-01' } = {}) => {
      const plan = { id: randomUUID(), nom: `TEST Plan I-4b-1 ${b.suffixe()}`, versions: [] };
      const requetes = [[`INSERT INTO "PlanCommercial" ("id", "nom", "createdById", "updatedAt") VALUES ($1, $2, $3, now())`, [plan.id, plan.nom, b.secours.id]]];
      for (const v of versions) {
        const c = {
          dateEffet: '2024-01-01', baremeStandard: [], baremeReduit: [], objectifCaMensuel: 0, primeObjectifCa: 0, objectifMargeMensuel: 0, primeObjectifMarge: 0,
          primeSuiviAdministratif: 0, abonnement: ['AUCUNE', null], location: ['AUCUNE', null], retractation: false, ...v,
        };
        const id = randomUUID();
        plan.versions.push({ id, dateEffet: c.dateEffet });
        requetes.push([`INSERT INTO "VersionPlanCommercial" ("id", "planId", "dateEffet", "baremeStandard", "baremeReduit", "objectifCaMensuel", "primeObjectifCa",
          "objectifMargeMensuel", "primeObjectifMarge", "primeSuiviAdministratif", "createdById", "recurrentAbonnementMode", "recurrentAbonnementValeur", "recurrentLocationMode",
          "recurrentLocationValeur", "retractationAnnuleCommission")
          VALUES ($1, $2, $3::date, $4::jsonb, $5::jsonb, $6::numeric, $7::numeric, $8::numeric, $9::numeric, $10::numeric, $11, $12, $13::numeric, $14, $15::numeric, $16)`,
        [id, plan.id, c.dateEffet, JSON.stringify(c.baremeStandard), JSON.stringify(c.baremeReduit), String(c.objectifCaMensuel), String(c.primeObjectifCa),
          String(c.objectifMargeMensuel), String(c.primeObjectifMarge), String(c.primeSuiviAdministratif), b.secours.id, c.abonnement[0], c.abonnement[1], c.location[0], c.location[1], c.retractation]]);
      }
      requetes.push([`INSERT INTO "AttributionPlanCommercial" ("id", "commercialId", "planId", "dateEffet", "createdById") VALUES ($1, $2, $3, $4::date, $5)`,
        [randomUUID(), compte.id, plan.id, attribution, b.secours.id]]);
      await enReplica(requetes);
      return plan;
    };
    // Commercial propre au cas, avec son plan (versions données) ; jeton sans expiration.
    const nouveauCommercial = async (libelle, versions = null, { attribution, ...donnees } = {}) => {
      const s = b.suffixe();
      const compte = await b.prisma.user.create({ data: { email: `i4b1.${s}@iris.test`, name: `TEST I-4b-1 ${libelle} ${s}`, role: 'COMMERCIAL', ...donnees } });
      const k = { ...compte, auth: b.entete(b.jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
      if (versions) k.plan = await planPour(k, versions, { attribution });
      return k;
    };
    const versionLue = (k, rang = 0) => ({ id: k.plan.versions[rang].id, dateEffet: k.plan.versions[rang].dateEffet, plan: { id: k.plan.id, nom: k.plan.nom } });

    // --- Contrats ---
    // Ligne « par mois » d'un abonnement, datée du début du contrat sauf mention.
    const L = (prix, extra = {}) => ({ prixUnitaireHt: prix, ...extra });
    // Abonnement : début le 01-01-2025, mensuel, à échoir, sans engagement par défaut ; une ligne de 100,00 € par mois ; taux
    // d'augmentation nul (la pose des augmentations de l'exemple 8 ne touche que son contrat).
    const abonnement = async ({ commercial = null, signature = null, debut = '01-01-2025', periodicite = 1, terme = 'A_ECHOIR', engagement = null, remise = null,
      lignes = [L('100')], ...extra } = {}) => b.creerContrat({
      commercialId: commercial?.id ?? null, dateSignature: signature, dateDebut: debut, periodiciteFacturationMois: periodicite, terme, dureeEngagementMois: engagement,
      ...(engagement === null ? {} : { reconductionTacite: false }), tauxRemise: remise, tauxAugmentation: '0',
      lignes: lignes.map((l) => b.ligne({ dateDebut: debut, ...l })), ...extra,
    });
    // Location financée : loyer HT par période, 60 mois, trimestrielle, à échoir par défaut.
    const location = async ({ commercial = null, signature = null, debut = '01-01-2025', periodicite = 3, engagement = 60, loyer = '289,50' } = {}) => b.ok(b.appeler('post', '/contrats-recurrents', {
      clientId: b.client.id, type: 'LOCATION', libelle: `TEST Location I-4b-1 ${b.suffixe()}`, dateDebut: debut, dateSignature: signature, periodiciteFacturationMois: periodicite,
      terme: 'A_ECHOIR', dureeEngagementMois: engagement, financeurId: autres.financeur.id, numeroDossier: `TEST-DOS-${b.suffixe()}`, loyerHt: loyer, commercialId: commercial?.id ?? null,
    }), 201);

    // --- Lectures (chaque lecture sans écriture : empreinte de toute la base) ---
    const lireMois = (mois, auth = SA()) => b.sansEcriture(() => b.appeler('get', `/commissions?mois=${mois}`, undefined, auth), 200, `commissions ${mois}`);
    const releveDe = async (k, mois) => {
      const corps = await lireMois(mois);
      const ligne = corps.commerciaux.find((c) => c.commercial.id === k.id);
      assert.ok(ligne, `${k.name} absent du calcul de ${mois}`);
      return ligne;
    };
    const mesCommissions = (k, mois) => b.sansEcriture(() => b.appeler('get', `/commissions/mes-commissions${mois ? `?mois=${mois}` : ''}`, undefined, k.auth), 200, `Mes commissions ${mois ?? 'du jour'}`);
    const client = () => ({ id: b.client.id, nom: b.client.raisonSociale });
    // Ligne attendue d'un contrat compté.
    const compte = (contrat, k, { rang = 0, signature, mode, valeur, detail, commission }) => ({
      contratId: contrat.id, libelle: contrat.libelle, type: contrat.type, client: client(), jourSignature: iso(signature), jourDebut: contrat.dateDebut.slice(0, 10),
      version: versionLue(k, rang), mode, valeur, detail, commission,
    });
    // Ligne attendue d'un contrat listé sans montant.
    const sansMontant = (contrat, k, { rang = 0, signature = null, motif, levable }) => ({
      contratId: contrat.id, libelle: contrat.libelle, type: contrat.type, client: client(), jourSignature: signature ? iso(signature) : null, jourDebut: contrat.dateDebut.slice(0, 10),
      version: rang === null ? null : versionLue(k, rang), motif, levable,
    });
    const ids = (liste) => liste.map((c) => c.contratId);
    const tousLesContrats = (corps) => corps.commerciaux.flatMap((c) => [...c.contrats, ...c.contratsSansMontant].map((x) => x.contratId));

    before(async () => {
      // Réglages des commissions : à la commande, jour de coupure le 20 (sans fait générateur, aucun calcul).
      await b.ok(b.appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: COUPURE }));
      const clientFinanceur = await b.nouveauClient('financeur I-4b-1');
      autres.financeur = await b.ok(b.appeler('post', '/financeurs', { clientId: clientFinanceur.id }), 201);
      pose = await import('../dist/src/domaines/contratsRecurrents/augmentationsPose.js');
      const db = await import('../dist/src/db.js');
      assert.equal(db.prisma, b.appPrisma, 'la tâche des augmentations écrit dans la base du banc');
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 1. Bases et commissions : exemples de l'avis de l'expert-comptable (§ 4), règles 6, 7 et 9.
    // ------------------------------------------------------------------------------------------------------------------------
    // Exemple 1 : (3 × 19,90) + (1 × 45,00) par mois, mensuel, engagement 36 mois. Prix de la période 59,70 + 45,00 = 104,70 ;
    // en développé, base 104,70 × 36 = 3 769,20, à 1 % : 37,692 → 37,69 ; à la prise de commande, montant mensuel 104,70, à 150 % :
    // 157,05 ; à 33,33 % (exemple 11) : 34,896 → 34,90.
    // Écarte : quantité oubliée (64,90 × 36 = 2 336,40 → 23,36) ; engagement ignoré (104,70 → 1,05) ; pourcentage lu en mois à deux
    // décimales (0,33 mois → 34,55) ; base de la prise de commande sur tout l'engagement (3 769,20 × 150 % = 5 653,80).
    // Copie figée : une version à venir du même plan (prise de commande, case cochée) et une nouvelle attribution à venir ne
    // changent rien au mois passé (version du jour de signature, règle 5).
    test('exemple 1 de l’avis : abonnement mensuel 104,70 € sur 36 mois, 37,69 € à 1 % en développé (base 3 769,20 €), 157,05 € à 150 % et 34,90 € à 33,33 % à la prise de commande ; ligne du relevé exacte ; une version ou une attribution à venir ne change pas le mois passé', async () => {
      const lignes = [L('19,90', { quantite: '3' }), L('45')];
      const detailCommun = { periodiciteMois: 1, dureeEngagementMois: 36, tauxRemise: null, prixPeriode: 104.7 };
      const kDev = await nouveauCommercial('Ex. 1 développé', [{ abonnement: ['DEVELOPPE', '1'] }]);
      const kPc = await nouveauCommercial('Ex. 1 prise de commande', [{ abonnement: ['PRISE_COMMANDE', '150'] }]);
      const kTiers = await nouveauCommercial('Ex. 11 tiers de mois', [{ abonnement: ['PRISE_COMMANDE', '33.33'] }]);
      const signature = '10-01-2025';
      const cDev = await abonnement({ commercial: kDev, signature, engagement: 36, lignes });
      const cPc = await abonnement({ commercial: kPc, signature, engagement: 36, lignes });
      const cTiers = await abonnement({ commercial: kTiers, signature, engagement: 36, lignes });
      const lignesDetail = (c) => c.lignes.map((l, i) => ({ designation: l.designation, quantite: [3, 1][i], prixPeriode: [59.7, 45][i] }));
      const dev = await releveDe(kDev, '2025-01');
      assert.deepEqual(dev.contrats, [compte(cDev, kDev, {
        signature, mode: 'DEVELOPPE', valeur: 1, commission: 37.69,
        detail: { ...detailCommun, lignes: lignesDetail(cDev), periodes: 36, base: 3769.2, montantMensuel: null },
      })], 'développé : ligne exacte du relevé');
      assert.deepEqual([dev.contratsSansMontant, dev.totalContrats, dev.montantDu], [[], 37.69, 37.69]);
      const pc = await releveDe(kPc, '2025-01');
      assert.deepEqual(pc.contrats, [compte(cPc, kPc, {
        signature, mode: 'PRISE_COMMANDE', valeur: 150, commission: 157.05,
        detail: { ...detailCommun, lignes: lignesDetail(cPc), periodes: null, base: null, montantMensuel: 104.7 },
      })], 'prise de commande : ligne exacte du relevé');
      assert.deepEqual([pc.totalContrats, pc.montantDu], [157.05, 157.05]);
      const tiers = await releveDe(kTiers, '2025-01');
      assert.deepEqual([tiers.contrats.map((c) => [c.valeur, c.commission]), tiers.montantDu], [[[33.33, 34.9]], 34.9], 'exemple 11 : 33,33 % = 0,3333 mois');
      // Paramètre changé après coup : version à venir (prise de commande, case cochée) et attribution à venir d'un autre plan.
      await b.ok(b.appeler('post', `/plans-commerciaux/${kDev.plan.id}/versions`, {
        dateEffet: F(2), baremeStandard: PLAT(50), baremeReduit: [], recurrentAbonnementMode: 'PRISE_COMMANDE', recurrentAbonnementValeur: '200', retractationAnnuleCommission: true,
      }), 201);
      await b.ok(b.appeler('post', '/plans-commerciaux/attributions', { commercialId: kDev.id, planId: kPc.plan.id, dateEffet: F(3) }), 201);
      const apres = await releveDe(kDev, '2025-01');
      assert.deepEqual([apres.contrats, apres.montantDu], [dev.contrats, 37.69], 'version et attribution à venir : mois passé inchangé');
    });

    // Exemple 2 : (1 × 33,33) et (1,5 × 12,35) par mois, trimestriel à échoir, remise 3 %, engagement 24 mois. Prix de la période par
    // ligne, arrondi une fois : 33,33 × 3 × 0,97 = 96,9903 → 96,99 ; 1,5 × 12,35 × 3 × 0,97 = 53,90775 → 53,91 ; somme 150,90 ; base
    // 150,90 × 24 ÷ 3 = 1 207,20, à 1 % : 12,072 → 12,07 ; à la prise de commande, mensuel 150,90 ÷ 3 = 50,30, à 150 % : 75,45.
    // Écarte : arrondi unique de la base (150,89805 × 8 = 1 207,1844 → 1 207,18) ; remise non déduite (155,57 → 51,86 × 1,5 = 77,79
    // à la prise de commande ; 1 244,56 → 12,45 en développé) ; quantité 1,5 arrondie à l'entier.
    test('exemple 2 de l’avis : trimestriel à échoir, remise 3 %, deux lignes arrondies chacune (96,99 € et 53,91 €), base 1 207,20 €, 12,07 € à 1 % ; à la prise de commande, remise comprise, 50,30 € par mois, 75,45 € à 150 %', async () => {
      const lignes = [L('33,33'), L('12,35', { quantite: '1,5' })];
      const kDev = await nouveauCommercial('Ex. 2 développé', [{ abonnement: ['DEVELOPPE', '1'] }]);
      const kPc = await nouveauCommercial('Ex. 2 prise de commande', [{ abonnement: ['PRISE_COMMANDE', '150'] }]);
      const signature = '12-02-2025';
      const cDev = await abonnement({ commercial: kDev, signature, periodicite: 3, engagement: 24, remise: '3', lignes });
      const cPc = await abonnement({ commercial: kPc, signature, periodicite: 3, engagement: 24, remise: '3', lignes });
      const lignesDetail = (c) => c.lignes.map((l, i) => ({ designation: l.designation, quantite: [1, 1.5][i], prixPeriode: [96.99, 53.91][i] }));
      const dev = await releveDe(kDev, '2025-02');
      assert.deepEqual(dev.contrats, [compte(cDev, kDev, {
        signature, mode: 'DEVELOPPE', valeur: 1, commission: 12.07,
        detail: { periodiciteMois: 3, dureeEngagementMois: 24, tauxRemise: 3, lignes: lignesDetail(cDev), prixPeriode: 150.9, periodes: 8, base: 1207.2, montantMensuel: null },
      })]);
      const pc = await releveDe(kPc, '2025-02');
      assert.deepEqual(pc.contrats, [compte(cPc, kPc, {
        signature, mode: 'PRISE_COMMANDE', valeur: 150, commission: 75.45,
        detail: { periodiciteMois: 3, dureeEngagementMois: 24, tauxRemise: 3, lignes: lignesDetail(cPc), prixPeriode: 150.9, periodes: null, base: null, montantMensuel: 50.3 },
      })]);
      assert.deepEqual([dev.montantDu, pc.montantDu], [12.07, 75.45]);
    });

    // Exemple 3 : annuel à échoir, remise 5 %, prix de la période saisi 465,00 par unité, quantité 2, prix mensuel 41,00 ; engagement
    // 36 mois. Prix de la période 2 × 465,00 = 930,00 (le taux du contrat ne s'applique pas à un prix saisi) ; base 930,00 × 36 ÷ 12 =
    // 2 790,00 ; à 1 % : 27,90.
    // Écarte : remise appliquée en plus du prix saisi (883,50 → 2 650,50 → 26,51) ; quantité oubliée (1 395,00 → 13,95) ; prix saisi
    // ignoré (2 × 41 × 12 × 0,95 = 934,80 → 2 804,40 → 28,04).
    test('exemple 3 de l’avis : prix de la période saisi (465,00 € par unité, quantité 2) sur un contrat annuel remisé à 5 % : base 2 790,00 €, 27,90 € à 1 %, sans remise en plus du prix saisi', async () => {
      const k = await nouveauCommercial('Ex. 3', [{ abonnement: ['DEVELOPPE', '1'] }]);
      const signature = '14-02-2025';
      const c = await abonnement({ commercial: k, signature, periodicite: 12, engagement: 36, remise: '5', lignes: [L('41', { quantite: '2', prixPeriodeHt: '465' })] });
      const r = await releveDe(k, '2025-02');
      assert.deepEqual(r.contrats, [compte(c, k, {
        signature, mode: 'DEVELOPPE', valeur: 1, commission: 27.9,
        detail: { periodiciteMois: 12, dureeEngagementMois: 36, tauxRemise: 5, lignes: [{ designation: c.lignes[0].designation, quantite: 2, prixPeriode: 930 }], prixPeriode: 930, periodes: 3, base: 2790, montantMensuel: null },
      })]);
    });

    // Exemple 4 : engagement qui n'est pas un multiple de la périodicité, fraction exacte (C-2, recommandation (a)). 100,00 par mois,
    // trimestriel échu (non remisable) : prix de la période 300,00 ; 13 mois : 300,00 × 13 ÷ 3 = 1 300,00 → 13,00 à 1 % ; annuel échu,
    // 18 mois : 1 200,00 × 18 ÷ 12 = 1 800,00 → 18,00.
    // Écarte : périodes entières (1 200,00 → 12,00 ; 1 200,00 → 12,00) ; périodes commencées (1 500,00 → 15,00 ; 2 400,00 → 24,00) ;
    // somme de l'échéancier (1 198,28 pour un début en cours de période) ; nombre de périodes lu à l'entier dans le détail.
    test('exemple 4 de l’avis : engagement de 13 mois en trimestriel (4,3333 périodes, base 1 300,00 €, 13,00 €) et de 18 mois en annuel (1,5 période, base 1 800,00 €, 18,00 €), fraction exacte et non périodes entières ou commencées', async () => {
      const k = await nouveauCommercial('Ex. 4', [{ abonnement: ['DEVELOPPE', '1'] }]);
      const signature = '05-03-2025';
      const trimestriel = await abonnement({ commercial: k, signature, debut: '01-03-2025', periodicite: 3, terme: 'ECHU', engagement: 13 });
      const annuel = await abonnement({ commercial: k, signature, debut: '01-03-2025', periodicite: 12, terme: 'ECHU', engagement: 18 });
      const r = await releveDe(k, '2025-03');
      const detail = (c, P, E, prix, periodes, base) => ({ periodiciteMois: P, dureeEngagementMois: E, tauxRemise: null, lignes: [{ designation: c.lignes[0].designation, quantite: 1, prixPeriode: prix }], prixPeriode: prix, periodes, base, montantMensuel: null });
      const attendus = [
        compte(trimestriel, k, { signature, mode: 'DEVELOPPE', valeur: 1, commission: 13, detail: detail(trimestriel, 3, 13, 300, 4.3333, 1300) }),
        compte(annuel, k, { signature, mode: 'DEVELOPPE', valeur: 1, commission: 18, detail: detail(annuel, 12, 18, 1200, 1.5, 1800) }),
      ];
      assert.deepEqual([...r.contrats].sort((x, y) => x.commission - y.commission), attendus);
      assert.deepEqual([r.totalContrats, r.montantDu], [31, 31]);
    });

    // Exemple 5 : location financée, loyer HT 289,50 par trimestre. 60 mois : 289,50 × 60 ÷ 3 = 5 790,00 → 57,90 à 1 % ; 13 mois :
    // 289,50 × 13 ÷ 3 = 1 254,50 → 12,545 → 12,55 (demi-centime) ; à la prise de commande, mensuel 289,50 ÷ 3 = 96,50, à 150 % : 144,75.
    // Loyer 100,04 par trimestre à la prise de commande : mensuel 33,34667 → 33,35, puis 150 % → 50,025 → 50,03.
    // Écarte : demi au pair ou troncature (12,54) ; mensuel non arrondi avant le pourcentage (100,04 × 1,5 ÷ 3 = 50,02) ; loyer pris
    // pour un loyer mensuel (289,50 × 60 = 17 370,00) ; périodes entières (4 loyers → 1 158,00).
    test('exemple 5 de l’avis : location financée, loyer de 289,50 € par trimestre : 57,90 € sur 60 mois, 12,55 € sur 13 mois (demi-centime au-dessus), 144,75 € à 150 % à la prise de commande ; loyer de 100,04 € : montant mensuel arrondi (33,35 €) avant le pourcentage, 50,03 €', async () => {
      const kDev = await nouveauCommercial('Ex. 5 développé', [{ location: ['DEVELOPPE', '1'] }]);
      const kPc = await nouveauCommercial('Ex. 5 prise de commande', [{ location: ['PRISE_COMMANDE', '150'] }]);
      const signature = '15-04-2025';
      const longue = await location({ commercial: kDev, signature });
      const courte = await location({ commercial: kDev, signature, engagement: 13 });
      const pc = await location({ commercial: kPc, signature });
      const arrondie = await location({ commercial: kPc, signature, loyer: '100,04' });
      const detail = (E, prix, extra) => ({ periodiciteMois: 3, dureeEngagementMois: E, tauxRemise: null, lignes: [], prixPeriode: prix, ...extra });
      const dev = await releveDe(kDev, '2025-04');
      assert.deepEqual([...dev.contrats].sort((x, y) => x.commission - y.commission), [
        compte(courte, kDev, { signature, mode: 'DEVELOPPE', valeur: 1, commission: 12.55, detail: detail(13, 289.5, { periodes: 4.3333, base: 1254.5, montantMensuel: null }) }),
        compte(longue, kDev, { signature, mode: 'DEVELOPPE', valeur: 1, commission: 57.9, detail: detail(60, 289.5, { periodes: 20, base: 5790, montantMensuel: null }) }),
      ]);
      assert.deepEqual([dev.totalContrats, dev.montantDu], [70.45, 70.45]);
      const prise = await releveDe(kPc, '2025-04');
      assert.deepEqual([...prise.contrats].sort((x, y) => x.commission - y.commission), [
        compte(arrondie, kPc, { signature, mode: 'PRISE_COMMANDE', valeur: 150, commission: 50.03, detail: detail(60, 100.04, { periodes: null, base: null, montantMensuel: 33.35 }) }),
        compte(pc, kPc, { signature, mode: 'PRISE_COMMANDE', valeur: 150, commission: 144.75, detail: detail(60, 289.5, { periodes: null, base: null, montantMensuel: 96.5 }) }),
      ]);
      assert.deepEqual([prise.totalContrats, prise.montantDu], [194.78, 194.78]);
    });

    // Exemple 6 : double arrondi et demi-centime. Prix de la période saisi 109,38 (annuel à échoir), engagement 13 mois : base exacte
    // 109,38 × 13 ÷ 12 = 118,495 → 118,50, à 1 % : 1,185 → 1,19. Mensuel 41,15 sur 30 mois : base 1 234,50, à 1 % : 12,345 → 12,35 ;
    // deux contrats de ce montant dans le mois : 12,35 + 12,35 = 24,70 au montant dû (règle 9, T25 : arrondi contrat par contrat).
    // Écarte : commission sur la base exacte (1,18495 → 1,18) ; demi au pair ou troncature (12,34) ; arrondi unique du total des
    // contrats (24,69).
    test('exemple 6 de l’avis : base arrondie au centime avant la commission (118,495 € → 118,50 €, 1,19 € et non 1,18 €), demi-centime au-dessus (12,345 € → 12,35 €), deux commissions arrondies chacune puis ajoutées (24,70 € et non 24,69 €)', async () => {
      const k = await nouveauCommercial('Ex. 6 annuel', [{ abonnement: ['DEVELOPPE', '1'] }]);
      const kDemi = await nouveauCommercial('Ex. 6 demi-centime', [{ abonnement: ['DEVELOPPE', '1'] }]);
      const signature = '06-05-2025';
      const annuel = await abonnement({ commercial: k, signature, periodicite: 12, engagement: 13, remise: '5', lignes: [L('10', { prixPeriodeHt: '109,38' })] });
      const r = await releveDe(k, '2025-05');
      assert.deepEqual(r.contrats, [compte(annuel, k, {
        signature, mode: 'DEVELOPPE', valeur: 1, commission: 1.19,
        detail: { periodiciteMois: 12, dureeEngagementMois: 13, tauxRemise: 5, lignes: [{ designation: annuel.lignes[0].designation, quantite: 1, prixPeriode: 109.38 }], prixPeriode: 109.38, periodes: 1.0833, base: 118.5, montantMensuel: null },
      })]);
      const premier = await abonnement({ commercial: kDemi, signature, engagement: 30, lignes: [L('41,15')] });
      const second = await abonnement({ commercial: kDemi, signature, engagement: 30, lignes: [L('41,15')] });
      const d = await releveDe(kDemi, '2025-05');
      assert.deepEqual(d.contrats.map((c) => [c.contratId, c.detail.base, c.commission]).sort(), [[premier.id, 1234.5, 12.35], [second.id, 1234.5, 12.35]].sort());
      assert.deepEqual([d.totalContrats, d.montantCalcule, d.montantDu], [24.7, 0, 24.7], 'chaque commission arrondie, puis ajoutée au montant dû');
    });

    // Exemple 7 (carte C-1, « Celles du début, tout l'engagement ») : début 01-03-2025, engagement 36 mois ; L1 100,00 tout
    // l'engagement ; L2 50,00 close le 31-08-2025 ; L3 30,00 à partir du 01-06-2025. Base (100 + 50) × 36 = 5 400,00 → 54,00 à 1 %.
    // Puis L4 20,00 ajoutée après coup, datée du début : comptée (6 120,00 → 61,20) ; L5 70,00 ajoutée puis retirée (fin la veille de
    // son début) : aucun jour couvert, non comptée.
    // Écarte : toutes les lignes (180 × 36 = 6 480,00 → 64,80) ; paiements de l'échéancier (4 890,00 → 48,90) ; lignes ouvertes à ce
    // jour seulement (130 × 36 = 4 680,00 → 46,80) ; ligne saisie après coup écartée (54,00 au lieu de 61,20) ; ligne retirée comptée
    // (8 640,00 → 86,40).
    test('exemple 7 de l’avis (carte C-1) : lignes en vigueur au début du contrat, chacune sur tout l’engagement (5 400,00 €, 54,00 €), ligne close comprise, ligne commençant plus tard exclue ; ligne ajoutée après coup datée du début comptée (61,20 €), ligne retirée non comptée', async () => {
      const k = await nouveauCommercial('Ex. 7', [{ abonnement: ['DEVELOPPE', '1'] }]);
      const signature = '20-02-2025';
      const c = await abonnement({ commercial: k, signature, debut: '01-03-2025', engagement: 36, lignes: [L('100'), L('50'), L('30', { dateDebut: '01-06-2025' })] });
      await b.ok(b.cloturerLigne(c.id, c.lignes[1].id, '31-08-2025'));
      let r = await releveDe(k, '2025-02');
      assert.deepEqual(r.contrats.map((x) => [x.detail.lignes.map((l) => [l.designation, l.prixPeriode]), x.detail.prixPeriode, x.detail.base, x.commission]),
        [[[[c.lignes[0].designation, 100], [c.lignes[1].designation, 50]], 150, 5400, 54]], 'lignes du début, L2 close comprise, L3 exclue');
      const ajoutee = await b.ok(b.ajouterLigne(c.id, b.ligne({ prixUnitaireHt: '20', dateDebut: '01-03-2025' })), 201);
      const retiree = await b.ok(b.ajouterLigne(c.id, b.ligne({ prixUnitaireHt: '70', dateDebut: '01-03-2025' })), 201);
      await b.ok(b.cloturerLigne(c.id, retiree.id, '28-02-2025'));
      r = await releveDe(k, '2025-02');
      assert.deepEqual(r.contrats.map((x) => [x.detail.lignes.map((l) => l.designation), x.detail.prixPeriode, x.detail.base, x.commission]),
        [[[c.lignes[0].designation, c.lignes[1].designation, ajoutee.designation], 170, 6120, 61.2]], 'ligne ajoutée datée du début comptée, ligne retirée non comptée');
      assert.equal(r.montantDu, 61.2);
    });

    // Exemple 8 : augmentation exclue. 100,00 par mois, taux d'augmentation 3 %, début le 01-01 de l'an passé, engagement 36 mois ;
    // la tâche réelle pose l'augmentation du 01-01 de cette année (ligne close la veille, ligne nouvelle à 103,00). La base reste
    // 100,00 × 36 = 3 600,00 → 36,00 à 1 %.
    // Écarte : prix du jour (103,00 × 36 = 3 708,00 → 37,08) ; les deux lignes (203,00 × 36 → 73,08) ; échéancier augmenté.
    test('exemple 8 de l’avis : l’augmentation annuelle posée par la tâche (ligne nouvelle à 103,00 €) n’entre pas dans la base, qui reste de 3 600,00 € (36,00 € à 1 %)', async () => {
      const A = Number(b.jour.slice(0, 4));
      const k = await nouveauCommercial('Ex. 8', [{ abonnement: ['DEVELOPPE', '1'] }]);
      const signature = `15-12-${A - 2}`;
      const c = await abonnement({ commercial: k, signature, debut: `01-01-${A - 1}`, engagement: 36, tauxAugmentation: '3' });
      // Contrat, ligne et journal créés l'an passé (aucune augmentation rétroactive : la date d'effet suit la création de la ligne).
      await enReplica([
        ['UPDATE "ContratRecurrent" SET "createdAt" = $2::timestamp WHERE "id" = $1', [c.id, `${A - 1}-06-01 10:00:00`]],
        ['UPDATE "ContratRecurrentLigne" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [c.id, `${A - 1}-06-01 10:00:00`]],
        ['UPDATE "JournalSaisieChantier" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [c.id, `${A - 1}-06-01 10:00:00`]],
      ]);
      await pose.poserAugmentationsDues({ aujourdhui: b.jour });
      const { rows } = await b.sql.query(`SELECT "prixUnitaireHt"::text AS prix, to_char("dateDebut", 'YYYY-MM-DD') AS debut, to_char("dateFin", 'YYYY-MM-DD') AS fin
        FROM "ContratRecurrentLigne" WHERE "contratRecurrentId" = $1 ORDER BY "ordre"`, [c.id]);
      assert.deepEqual(rows, [{ prix: '100.00', debut: `${A - 1}-01-01`, fin: `${A - 1}-12-31` }, { prix: '103.00', debut: `${A}-01-01`, fin: null }], 'augmentation posée par la tâche');
      const r = await releveDe(k, `${A - 2}-12`);
      assert.deepEqual(r.contrats.map((x) => [x.detail.lignes.map((l) => l.prixPeriode), x.detail.base, x.commission]), [[[100], 3600, 36]]);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 2. Version et mois de la signature (règles 4 et 5).
    // ------------------------------------------------------------------------------------------------------------------------
    // Plan à deux versions : V1 du 01-01-2024 en développé à 1 %, V2 du 01-06-2025 à la prise de commande à 150 %. Avec la coupure du
    // 20, le 31-05-2025 et le 01-06-2025 tombent tous deux en juin 2025. A, signé le 31-05-2025, qui débute le 01-07-2025 : V1,
    // 100,00 × 24 = 2 400,00 → 24,00. B, signé le 01-06-2025, débuté le 01-05-2025 : V2, 100,00 × 150 % = 150,00.
    // Écarte : version du début du contrat (A → V2, 150,00 ; B → V1, 24,00) ; version du premier jour du mois (21-05-2025 : V1 pour
    // les deux) ; version du jour (V2 pour les deux).
    test('version au jour de signature (règle 5) : deux contrats du même mois suivent chacun la version en vigueur à leur signature, et non celle de leur début, du premier jour du mois ou du jour', async () => {
      const k = await nouveauCommercial('Version de la signature', [
        { abonnement: ['DEVELOPPE', '1'] }, { dateEffet: '2025-06-01', abonnement: ['PRISE_COMMANDE', '150'] },
      ]);
      const a = await abonnement({ commercial: k, signature: '31-05-2025', debut: '01-07-2025', engagement: 24 });
      const bb = await abonnement({ commercial: k, signature: '01-06-2025', debut: '01-05-2025', engagement: 24 });
      const r = await releveDe(k, '2025-06');
      const detail = (c, extra) => ({ periodiciteMois: 1, dureeEngagementMois: 24, tauxRemise: null, lignes: [{ designation: c.lignes[0].designation, quantite: 1, prixPeriode: 100 }], prixPeriode: 100, ...extra });
      assert.deepEqual([...r.contrats].sort((x, y) => x.commission - y.commission), [
        compte(a, k, { rang: 0, signature: '31-05-2025', mode: 'DEVELOPPE', valeur: 1, commission: 24, detail: detail(a, { periodes: 24, base: 2400, montantMensuel: null }) }),
        compte(bb, k, { rang: 1, signature: '01-06-2025', mode: 'PRISE_COMMANDE', valeur: 150, commission: 150, detail: detail(bb, { periodes: null, base: null, montantMensuel: 100 }) }),
      ]);
      assert.deepEqual([r.totalContrats, r.montantDu], [174, 174]);
      // Objectifs : version du premier jour du mois (Q-I-20), sans lien avec les contrats.
      assert.deepEqual(r.objectifs.version, versionLue(k, 0));
    });

    // Règle 4 : mois de commission du jour de signature selon le jour de coupure (20) ; le 20-03-2025 en mars 2025 (du 21-02 au 20-03),
    // le 21-03-2025 en avril 2025. Le fait générateur des affaires ne s'applique pas : à la fin des travaux, même répartition. Sans
    // jour de coupure (mois civil), les deux tombent en mars.
    // Écarte : mois civil malgré la coupure ; coupure exclue (le 20 en avril) ; contrat lu à sa date de début (01-01-2025, janvier) ;
    // contrat ignoré ou déplacé quand le fait générateur est la fin des travaux.
    test('mois de commission par le jour de coupure (règle 4) : signé le 20-03-2025, mars ; le 21-03-2025, avril ; même répartition à la fin des travaux ; sans coupure, mois civil ; bornes du mois rendues', async () => {
      const k = await nouveauCommercial('Coupure', [{ abonnement: ['DEVELOPPE', '1'] }]);
      const le20 = await abonnement({ commercial: k, signature: '20-03-2025', engagement: 12 });
      const le21 = await abonnement({ commercial: k, signature: '21-03-2025', engagement: 24 });
      const repartition = async () => {
        const mars = await lireMois('2025-03');
        const avril = await lireMois('2025-04');
        const de = (corps) => corps.commerciaux.find((c) => c.commercial.id === k.id);
        return { mars: [mars.premierJour, mars.dernierJour, ids(de(mars).contrats), de(mars).montantDu], avril: [avril.premierJour, avril.dernierJour, ids(de(avril).contrats), de(avril).montantDu] };
      };
      const attendu = { mars: ['2025-02-21', '2025-03-20', [le20.id], 12], avril: ['2025-03-21', '2025-04-20', [le21.id], 24] };
      assert.deepEqual(await repartition(), attendu, 'à la commande, coupure le 20');
      try {
        await b.ok(b.appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: 'FIN_TRAVAUX', jourCoupure: COUPURE }));
        assert.deepEqual(await repartition(), attendu, 'à la fin des travaux : mêmes mois');
        await b.ok(b.appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null }));
        const sans = await repartition();
        assert.deepEqual([sans.mars[0], sans.mars[1], [...sans.mars[2]].sort(), sans.mars[3]], ['2025-03-01', '2025-03-31', [le20.id, le21.id].sort(), 36], 'sans coupure : mois civil');
        assert.deepEqual(sans.avril.slice(2), [[], 0]);
      } finally {
        await b.ok(b.appeler('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: COUPURE }));
      }
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 3. Contrats listés sans montant (T21, T22) et contrats ni comptés ni listés (règles 5, 6 et 10).
    // ------------------------------------------------------------------------------------------------------------------------
    // Motifs levables (T21) : loyer HT à saisir (location financée, quel que soit le mode) ; signature à saisir (au mois de commission
    // du jour seulement, si la version du jour commissionne le type). Une saisie dans un mois ouvert lève le motif : le contrat est
    // compté dans le mois de sa signature (loyer de 289,50 € par trimestre, location à la prise de commande à 150 % : 96,50 × 1,5 →
    // 144,75 € ; signature saisie, abonnement en développé à 1 % : 100,00 × 12 → 12,00 €).
    // Motif définitif (T22) : sans engagement en développé ; compté à la prise de commande (100,00 × 150 % = 150,00).
    // Écarte : contrat sans signature listé à chaque mois, ou à aucun ; loyer manquant lu comme 0 (commission 0,00 comptée) ;
    // contrat sans engagement compté sur une durée nulle ou par défaut ; motif levable marqué définitif.
    test('sans montant : loyer à saisir et signature à saisir (levables, T21), sans engagement en développé (définitif, T22) ; la signature à saisir n’est listée qu’au mois de commission du jour ; la saisie dans un mois ouvert lève le motif', async () => {
      await horsDuPassageDeMinuit();
      const moisDuJour = moisDe(J(0));
      const k = await nouveauCommercial('Motifs', [{ abonnement: ['DEVELOPPE', '1'], location: ['PRISE_COMMANDE', '150'] }]);
      const kPc = await nouveauCommercial('Motifs prise de commande', [{ abonnement: ['PRISE_COMMANDE', '150'] }]);
      const signature = '10-07-2025';
      const sansLoyer = await location({ commercial: k, signature, loyer: null });
      const sansEngagement = await abonnement({ commercial: k, signature });
      const sansEngagementPc = await abonnement({ commercial: kPc, signature });
      const sansSignature = await abonnement({ commercial: k, engagement: 12 });
      let r = await releveDe(k, '2025-07');
      assert.deepEqual(r.contrats, [], 'aucun contrat compté');
      assert.deepEqual([...r.contratsSansMontant].sort((x, y) => x.motif.localeCompare(y.motif)), [
        sansMontant(sansLoyer, k, { signature, motif: 'LOYER_A_SAISIR', levable: true }),
        sansMontant(sansEngagement, k, { signature, motif: 'SANS_ENGAGEMENT', levable: false }),
      ]);
      assert.deepEqual([r.totalContrats, r.montantDu], [0, 0]);
      const pc = await releveDe(kPc, '2025-07');
      assert.deepEqual(pc.contrats.map((c) => [c.contratId, c.mode, c.detail.dureeEngagementMois, c.detail.montantMensuel, c.commission]), [[sansEngagementPc.id, 'PRISE_COMMANDE', null, 100, 150]], 'sans engagement, à la prise de commande : compté');
      // Signature à saisir : au mois de commission du jour, et à lui seul.
      const duJour = await releveDe(k, moisDuJour);
      assert.deepEqual(duJour.contratsSansMontant, [sansMontant(sansSignature, k, { motif: 'SIGNATURE_A_SAISIR', levable: true })]);
      assert.deepEqual([duJour.contrats, duJour.totalContrats], [[], 0]);
      for (const autre of ['2025-07', moisSuivant(moisDuJour)]) {
        assert.ok(!tousLesContrats(await lireMois(autre)).includes(sansSignature.id), `signature à saisir absente de ${autre}`);
      }
      // Saisies : loyer, puis date de signature ; chaque contrat est compté dans le mois de sa signature.
      await b.ok(b.modifierContrat(sansLoyer.id, { loyerHt: '289,50' }));
      await b.ok(b.modifierContrat(sansSignature.id, { dateSignature: signature }));
      r = await releveDe(k, '2025-07');
      assert.deepEqual(r.contrats.map((c) => [c.contratId, c.mode, c.commission]).sort(), [[sansLoyer.id, 'PRISE_COMMANDE', 144.75], [sansSignature.id, 'DEVELOPPE', 12]].sort());
      assert.deepEqual(r.contratsSansMontant.map((c) => [c.contratId, c.motif]), [[sansEngagement.id, 'SANS_ENGAGEMENT']]);
      assert.deepEqual([r.totalContrats, r.montantDu], [156.75, 156.75]);
      assert.ok(!tousLesContrats(await lireMois(moisDuJour)).includes(sansSignature.id), 'signé : plus listé au mois du jour');
    });

    // Sans plan à la signature (attribution du 01-06-2025, signature du 10-05-2025) : listé SANS_PLAN, sans version ; signé le
    // 10-06-2025, compté. Commercial parti le 15-05-2025 (Q-I-16) : signé le 20-05-2025, APRES_FIN_CONTRAT avec la version ; signé le
    // 15-05-2025, compté (le jour de fin compte encore).
    // Écarte : repli sur une version postérieure (Q-I-17 vaut pour les affaires) ; jour de fin exclu ; contrat d'un commercial parti
    // compté.
    test('sans montant (T22) : aucun plan en vigueur à la signature, sans version ; signature après la fin du contrat du commercial, avec la version ; le jour de fin compte encore', async () => {
      const kSans = await nouveauCommercial('Sans plan', [{ abonnement: ['DEVELOPPE', '1'] }], { attribution: '2025-06-01' });
      const avant = await abonnement({ commercial: kSans, signature: '10-05-2025', engagement: 12 });
      const apres = await abonnement({ commercial: kSans, signature: '10-06-2025', engagement: 12 });
      let r = await releveDe(kSans, '2025-05');
      assert.deepEqual([r.contrats, r.contratsSansMontant, r.montantDu], [[], [sansMontant(avant, kSans, { rang: null, signature: '10-05-2025', motif: 'SANS_PLAN', levable: false })], 0]);
      r = await releveDe(kSans, '2025-06');
      assert.deepEqual([ids(r.contrats), r.contratsSansMontant, r.montantDu], [[apres.id], [], 12]);

      const kParti = await nouveauCommercial('Parti', [{ abonnement: ['DEVELOPPE', '1'] }], { dateFinContrat: new Date('2025-05-15T00:00:00.000Z') });
      const jourDeFin = await abonnement({ commercial: kParti, signature: '15-05-2025', engagement: 12 });
      const apresFin = await abonnement({ commercial: kParti, signature: '20-05-2025', engagement: 24 });
      r = await releveDe(kParti, '2025-05');
      assert.equal(r.dateFinContrat, '2025-05-15');
      assert.deepEqual(ids(r.contrats), [jourDeFin.id], 'signé le jour de fin : compté');
      assert.deepEqual(r.contratsSansMontant, [sansMontant(apresFin, kParti, { signature: '20-05-2025', motif: 'APRES_FIN_CONTRAT', levable: false })]);
      assert.deepEqual([r.totalContrats, r.montantDu], [12, 12]);
    });

    // Ni comptés ni listés : contrat sans commercial ; contrat annulé (ANNULE) ; type au mode « Aucune » (location), signé ou non ;
    // contrat de maintenance (aucun commercial possible : contrainte en base, éprouvée par commissions-contrats-donnees.test.mjs).
    // Écarte : contrat sans commercial attribué à quelqu'un ; contrat annulé compté ou listé ; mode « Aucune » listé sans montant ;
    // signature à saisir listée pour un type que la version du jour ne commissionne pas.
    test('ni comptés ni listés : contrat sans commercial, contrat annulé, location sous le mode « Aucune » (signée ou sans signature) ; l’abonnement sans signature du même commercial reste listé', async () => {
      await horsDuPassageDeMinuit();
      const moisDuJour = moisDe(J(0));
      const k = await nouveauCommercial('Ni compté ni listé', [{ abonnement: ['DEVELOPPE', '1'] }]);
      const signature = '12-08-2025';
      const sansCommercial = await abonnement({ signature, engagement: 12 });
      const annule = await abonnement({ commercial: k, signature, engagement: 12 });
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      const aucune = await location({ commercial: k, signature });
      const aucuneSansSignature = await location({ commercial: k });
      const compteAbonnement = await abonnement({ commercial: k, signature, engagement: 12 });
      const abonnementSansSignature = await abonnement({ commercial: k, engagement: 12 });
      const aout = await lireMois('2025-08');
      for (const id of [sansCommercial.id, annule.id, aucune.id]) assert.ok(!tousLesContrats(aout).includes(id), `août 2025 : ${id} ni compté ni listé`);
      const r = aout.commerciaux.find((c) => c.commercial.id === k.id);
      assert.deepEqual([ids(r.contrats), r.contratsSansMontant, r.montantDu], [[compteAbonnement.id], [], 12]);
      const duJour = await lireMois(moisDuJour);
      assert.ok(!tousLesContrats(duJour).includes(aucuneSansSignature.id), 'location sans signature sous « Aucune » : non listée');
      assert.deepEqual(duJour.commerciaux.find((c) => c.commercial.id === k.id).contratsSansMontant.map((c) => [c.contratId, c.motif]), [[abonnementSansSignature.id, 'SIGNATURE_A_SAISIR']]);
    });

    // Rétractation (carte C-5, « Selon une case du plan ») : V1 du 01-01-2024, case cochée ; V2 du 01-06-2025, case décochée ; V3 du
    // 01-01-2026, case cochée (version du jour). Chaque contrat : 100,00 par mois sur 24 mois en développé à 1 % = 24,00.
    //  - signé le 10-05-2025 (V1) : rétracté → non compté, listé sans montant au motif définitif RETRACTATION (recommandation 2 de
    //    l'avis de l'expert-comptable sur #1134 ; « Aucune commission : rétractation du client, selon le plan. »), à l'administration
    //    comme au commercial ; résilié (ORDINAIRE) → compté ; terminé (TERMINE) → compté ;
    //  - signé le 10-06-2025 (V2, case décochée) : rétracté → compté, la rétractation vaut résiliation ;
    //  - sans signature, version du jour V3 : rétracté → non listé ; non rétracté → listé « signature à saisir ».
    // Écarte : case lue sur la version du jour (V3 cochée : le contrat de juin exclu) ou du début du contrat ; toute résiliation
    // exclue ; contrat terminé exclu ; rétractation exclue même case décochée ; contrat rétracté ignoré sans être listé (lecture
    // d'avant l'avis sur #1134), compté (72,00 au lieu de 48,00) ou listé comme levable ; contrat sans signature rétracté listé.
    test('rétractation (carte C-5) : case cochée sur la version de la signature, le contrat rétracté n’est pas compté et se liste sans montant au motif définitif RETRACTATION ; case décochée, il reste compté ; une résiliation ordinaire ou un contrat terminé restent comptés ; signature à saisir selon la case de la version du jour', async () => {
      await horsDuPassageDeMinuit();
      const k = await nouveauCommercial('Rétractation', [
        { abonnement: ['DEVELOPPE', '1'], retractation: true },
        { dateEffet: '2025-06-01', abonnement: ['DEVELOPPE', '1'], retractation: false },
        { dateEffet: '2026-01-01', abonnement: ['DEVELOPPE', '1'], retractation: true },
      ]);
      const MOTIF = 'TEST résiliation notée I-4b-1';
      const resilier = (id, corps) => b.ok(b.appeler('post', `/contrats-recurrents/${id}/resiliation`, { initiative: 'CLIENT', motif: MOTIF, canal: 'LETTRE_RECOMMANDEE', ...corps }));
      const retracteMai = await abonnement({ commercial: k, signature: '10-05-2025', debut: '01-06-2025', engagement: 24 });
      const resilieMai = await abonnement({ commercial: k, signature: '10-05-2025', debut: '01-06-2025', engagement: 24 });
      const termineMai = await abonnement({ commercial: k, signature: '10-05-2025', debut: '01-06-2025', engagement: 24 });
      const retracteJuin = await abonnement({ commercial: k, signature: '10-06-2025', debut: '01-07-2025', engagement: 24 });
      const retracteSansSignature = await abonnement({ commercial: k, debut: '01-07-2025', engagement: 24 });
      const sansSignature = await abonnement({ commercial: k, debut: '01-07-2025', engagement: 24 });
      const avant = await releveDe(k, '2025-05');
      assert.deepEqual([[...ids(avant.contrats)].sort(), avant.montantDu], [[retracteMai.id, resilieMai.id, termineMai.id].sort(), 72], 'avant toute résiliation');
      // Rétractations reçues avant le début : effet la veille du début (rien n'est dû).
      await resilier(retracteMai.id, { nature: 'RETRACTATION', dateDemande: '20-05-2025', dateEffet: '31-05-2025' });
      await resilier(retracteJuin.id, { nature: 'RETRACTATION', dateDemande: '15-06-2025', dateEffet: '30-06-2025' });
      await resilier(retracteSansSignature.id, { nature: 'RETRACTATION', dateDemande: '15-06-2025', dateEffet: '30-06-2025' });
      await resilier(resilieMai.id, { nature: 'ORDINAIRE', dateDemande: '10-06-2025', dateEffet: '31-07-2025' });
      await b.ok(b.cloturerLigne(termineMai.id, termineMai.lignes[0].id, '31-12-2025'));
      await b.ok(b.changerStatut(termineMai.id, 'TERMINE'));
      const { rows } = await b.sql.query('SELECT "id", "statut", "resiliationNature" FROM "ContratRecurrent" WHERE "id" = ANY($1::text[]) ORDER BY "id"', [[retracteMai.id, resilieMai.id, termineMai.id]]);
      assert.deepEqual(Object.fromEntries(rows.map((x) => [x.id, [x.statut, x.resiliationNature]])), {
        [retracteMai.id]: ['ACTIF', 'RETRACTATION'], [resilieMai.id]: ['ACTIF', 'ORDINAIRE'], [termineMai.id]: ['TERMINE', null],
      }, 'états des contrats en base');
      const rMai = await releveDe(k, '2025-05');
      const retractationListee = sansMontant(retracteMai, k, { rang: 0, signature: '10-05-2025', motif: 'RETRACTATION', levable: false });
      assert.deepEqual([[...ids(rMai.contrats)].sort(), rMai.contratsSansMontant, rMai.totalContrats, rMai.montantDu], [[resilieMai.id, termineMai.id].sort(), [retractationListee], 48, 48],
        'case cochée à la signature : rétracté non compté, listé au motif RETRACTATION, définitif');
      const luMai = await mesCommissions(k, '2025-05');
      assert.deepEqual([luMai.commercial.contratsSansMontant, luMai.commercial.totalContrats, luMai.commercial.montantDu], [[retractationListee], 48, 48], 'même ligne dans « Mes commissions »');
      const juin = await releveDe(k, '2025-06');
      assert.deepEqual(juin.contrats.map((c) => [c.contratId, c.version.id, c.commission]), [[retracteJuin.id, k.plan.versions[1].id, 24]], 'case décochée à la signature : rétracté compté');
      assert.equal(juin.montantDu, 24);
      const duJour = await lireMois(moisDe(J(0)));
      assert.ok(!tousLesContrats(duJour).includes(retracteSansSignature.id), 'sans signature, rétracté, case du jour cochée : non listé');
      assert.deepEqual(duJour.commerciaux.find((c) => c.commercial.id === k.id).contratsSansMontant.map((c) => [c.contratId, c.motif, c.version.id]), [[sansSignature.id, 'SIGNATURE_A_SAISIR', k.plan.versions[2].id]]);
    });

    // Rétractation sous le mode « Aucune » (recommandation 2 de l'avis sur #1134 : le mode « Aucune » reste prioritaire). Version du
    // 01-01-2024 : abonnements « Aucune », locations en développé à 1 %, case cochée. Abonnement signé le 12-05-2025, rétracté avant
    // son début : ni compté ni listé, comme un abonnement non rétracté du même mois.
    // Écarte : rétractation lue avant le mode (contrat listé RETRACTATION alors que le plan ne commissionne pas les abonnements).
    test('rétractation sous le mode « Aucune » : le mode prime, le contrat rétracté n’est ni compté ni listé, comme un contrat non rétracté du même type', async () => {
      const k = await nouveauCommercial('Rétractation sous « Aucune »', [{ abonnement: ['AUCUNE', null], location: ['DEVELOPPE', '1'], retractation: true }]);
      const retracte = await abonnement({ commercial: k, signature: '12-05-2025', debut: '01-06-2025', engagement: 24 });
      const actif = await abonnement({ commercial: k, signature: '12-05-2025', debut: '01-06-2025', engagement: 24 });
      await b.ok(b.appeler('post', `/contrats-recurrents/${retracte.id}/resiliation`, {
        initiative: 'CLIENT', motif: 'TEST rétractation sous « Aucune »', canal: 'LETTRE_RECOMMANDEE', nature: 'RETRACTATION', dateDemande: '20-05-2025', dateEffet: '31-05-2025',
      }));
      const { rows } = await b.sql.query('SELECT "resiliationNature" FROM "ContratRecurrent" WHERE "id" = $1', [retracte.id]);
      assert.deepEqual(rows, [{ resiliationNature: 'RETRACTATION' }], 'rétractation enregistrée');
      const mai = await lireMois('2025-05');
      for (const id of [retracte.id, actif.id]) assert.ok(!tousLesContrats(mai).includes(id), `mode « Aucune » : ${id} ni compté ni listé`);
      const r = await releveDe(k, '2025-05');
      assert.deepEqual([r.contrats, r.contratsSansMontant, r.totalContrats, r.montantDu], [[], [], 0, 0]);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 4. Hors barème et hors objectifs (règle 8) ; aucun double compte avec l'affaire d'un devis (règle 16, K-5).
    // ------------------------------------------------------------------------------------------------------------------------
    // Plan : barème standard plat à 10 %, objectif de CA mensuel 1 000,00 avec une prime de 500,00 ; abonnement en développé à 1 %.
    // Contrat 100,00 × 36 = 3 600,00 → 36,00. Montant calculé des affaires 0,00 ; montant dû 36,00.
    // Écarte : contrat dans la base du barème (360,00 en plus) ; dans le CA des objectifs (prime de 500,00) ; dans le montant calculé.
    test('hors barème et hors objectifs (règle 8) : la commission du contrat (36,00 €) s’ajoute au montant dû, sans entrer dans la base du barème (10 %), le CA ni l’objectif de CA (1 000,00 €, prime de 500,00 €)', async () => {
      const k = await nouveauCommercial('Hors barème', [{ abonnement: ['DEVELOPPE', '1'], baremeStandard: PLAT(10), objectifCaMensuel: 1000, primeObjectifCa: 500 }]);
      const c = await abonnement({ commercial: k, signature: '15-09-2025', engagement: 36 });
      const r = await releveDe(k, '2025-09');
      assert.deepEqual(r.contrats.map((x) => [x.contratId, x.detail.base, x.commission]), [[c.id, 3600, 36]]);
      assert.deepEqual({ lignes: r.lignes, commission: r.commission, montantCalcule: r.montantCalcule, baseStandard: r.totaux.baseStandard, baseReduite: r.totaux.baseReduite, chiffreAffaires: r.totaux.chiffreAffaires },
        { lignes: [], commission: 0, montantCalcule: 0, baseStandard: 0, baseReduite: 0, chiffreAffaires: 0 }, 'aucune affaire : barème et CA nuls');
      assert.deepEqual([r.objectifs.objectifCaMensuel, r.objectifs.caAtteint, r.objectifs.primeObjectifCa], [1000, false, 0], 'objectif de CA non atteint');
      assert.deepEqual([r.totalContrats, r.montantDu], [36, 36]);
    });

    // Devis signé ce jour par le commercial : une ligne de 1 000,05 € HT et un abonnement de 41,15 € par mois sur 30 mois ; converti
    // en chantier et en abonnement (fait générateur à la commande). Affaire : CA 1 000,05 (l'abonnement est hors du total du devis),
    // barème 10 % → 100,005 → montant calculé 100,01. Contrat : base 41,15 × 30 = 1 234,50 → 12,345 → 12,35. Montant dû 100,01 +
    // 12,35 = 112,36. Statistiques du mois : CA 1 000,05, commission 112,36.
    // Écarte : abonnement compté dans le CA de l'affaire (2 234,55 → barème 223,46) ; contrat compté deux fois ; un seul arrondi du
    // total exact affaires et contrats (100,005 + 12,345 = 112,35) ; commission du contrat dans le CA des statistiques.
    test('devis signé converti en chantier et en abonnement (règle 16, K-5) : l’affaire compte le seul total du devis (1 000,05 €), le contrat sa commission (12,35 €), une seule fois ; montant dû 112,36 € (chaque part arrondie) ; statistiques du mois', async () => {
      await horsDuPassageDeMinuit();
      const A = Number(J(0).slice(0, 4));
      const k = await nouveauCommercial('K-5', [{ abonnement: ['DEVELOPPE', '1'], baremeStandard: PLAT(10) }]);
      const devis = await b.ok(b.appeler('post', '/devis', {
        clientId: b.client.id, objet: `TEST Devis I-4b-1 ${b.suffixe()}`, commercialId: k.id,
        lignes: [{ designation: 'TEST Pose I-4b-1', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 1000.05, tauxTva: 20 }],
        abonnement: {
          periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: 30, reconductionTacite: false, preavisMois: 0, tauxAugmentation: '0', dateDebutPrevue: `01-01-${A + 1}`,
          lignes: [{ designation: 'TEST Abonnement I-4b-1', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: '41.15', tauxTva: '20' }],
        },
      }), 201);
      assert.equal(Number(devis.totalHt), 1000.05, 'total du devis sans l’abonnement');
      await b.ok(b.appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST Signataire I-4b-1', confirme: true }), 201);
      const chantier = await b.ok(b.appeler('post', `/devis/${devis.id}/convertir`, { cible: 'CHANTIER' }), 201);
      const contrat = await b.ok(b.appeler('post', `/devis/${devis.id}/convertir`, { cible: 'ABONNEMENT', regimeConsommateur: false }), 201);
      assert.deepEqual([contrat.commercialId, contrat.dateSignature.slice(0, 10)], [k.id, J(0)], 'abonnement du devis : commercial et signature repris');
      const mois = moisDe(J(0));
      const r = await releveDe(k, mois);
      assert.deepEqual(r.lignes.map((l) => [l.chantierId, l.nature, l.chiffreAffaires, l.base]), [[chantier.id, 'CA', 1000.05, 1000.05]], 'une affaire : le devis sans l’abonnement');
      assert.deepEqual([r.totaux.chiffreAffaires, r.montantCalcule], [1000.05, 100.01]);
      assert.deepEqual(r.contrats.map((c) => [c.contratId, c.jourSignature, c.detail.base, c.commission]), [[contrat.id, J(0), 1234.5, 12.35]], 'le contrat, une fois');
      assert.deepEqual([r.totalContrats, r.montantDu], [12.35, 112.36]);
      // Statistiques du mois de commission (règle 8 : la commission compte, le CA reste celui des affaires).
      const ref = `period=month&ref=${J(0)}`;
      const statsAdmin = await b.sansEcriture(() => b.appeler('get', `/stats/commerciaux?${ref}`), 200, 'statistiques, administration');
      const ligneAdmin = statsAdmin.commerciaux.find((c) => c.id === k.id);
      assert.deepEqual([ligneAdmin.nbAffaires, ligneAdmin.caTotal, ligneAdmin.commissionTotal], [1, 1000.05, 112.36]);
      const statsK = await b.sansEcriture(() => b.appeler('get', `/stats/commerciaux?${ref}`, undefined, k.auth), 200, 'statistiques, commercial');
      assert.deepEqual(statsK.commerciaux.map((c) => [c.id, c.caTotal, c.commissionTotal]), [[k.id, 1000.05, 112.36]], 'le commercial : sa seule ligne');
      const globalK = await b.sansEcriture(() => b.appeler('get', `/stats/global?${ref}`, undefined, k.auth), 200, 'statistiques globales, commercial');
      assert.equal(globalK.commissionTotal, 112.36);
      const globalAdmin = await b.sansEcriture(() => b.appeler('get', `/stats/global?${ref}`), 200, 'statistiques globales, administration');
      const somme = statsAdmin.commerciaux.reduce((s, c) => s + Math.round(c.commissionTotal * 100), 0) / 100;
      assert.equal(globalAdmin.commissionCommercialeTotal, somme, 'administration : somme des commissions des commerciaux, contrat compris');
      assert.ok(globalAdmin.commissionCommercialeTotal >= 112.36);
    });

    // Statistiques d'un mois sans affaire : le commercial de l'exemple 1 (développé, janvier 2025) a une commission de 37,69 € et un CA
    // nul ; « Mes commissions » lui rend ses seuls contrats, avec le détail de la base, sans accès au registre (règle 15).
    // Écarte : CA des statistiques qui compte la base du contrat (3 769,20) ; commissions d'un autre commercial lues ; registre ouvert.
    test('Mes commissions (règle 15) : le commercial lit ses seuls contrats, client, libellé, signature et détail de la base compris ; le registre des contrats et le relevé de l’administration lui restent fermés (403) ; statistiques d’un mois sans affaire : CA nul, commission du contrat', async () => {
      const k = await nouveauCommercial('Mes commissions', [{ abonnement: ['DEVELOPPE', '1'] }]);
      const kAutre = await nouveauCommercial('Mes commissions, autre', [{ abonnement: ['DEVELOPPE', '1'] }]);
      const signature = '10-10-2025';
      const sien = await abonnement({ commercial: k, signature, engagement: 36, lignes: [L('19,90', { quantite: '3' }), L('45')] });
      const autre = await abonnement({ commercial: kAutre, signature, engagement: 12 });
      const admin = await releveDe(k, '2025-10');
      const lu = await mesCommissions(k, '2025-10');
      assert.equal(lu.commercial.commercial.id, k.id);
      assert.deepEqual(lu.commercial.contrats, admin.contrats, 'même ligne que l’administration');
      assert.deepEqual(lu.commercial.contrats.map((c) => [c.contratId, c.client, c.libelle, c.jourSignature, c.detail.base, c.commission]), [[sien.id, client(), sien.libelle, '2025-10-10', 3769.2, 37.69]]);
      assert.deepEqual([lu.commercial.totalContrats, lu.commercial.montantDu], [37.69, 37.69]);
      assert.ok(!JSON.stringify(lu).includes(autre.id), 'le contrat d’un autre commercial n’est pas rendu');
      const luAutre = await mesCommissions(kAutre, '2025-10');
      assert.deepEqual(luAutre.commercial.contrats.map((c) => [c.contratId, c.commission]), [[autre.id, 12]]);
      // Registre des contrats et relevé de l'administration : refusés, sans écriture.
      await b.refuse(() => b.appeler('get', '/contrats-recurrents', undefined, k.auth), 403, REFUS.registre, 'registre des contrats');
      await b.refuse(() => b.appeler('get', `/contrats-recurrents/${sien.id}`, undefined, k.auth), 403, REFUS.registre, 'fiche de son contrat');
      await b.refuse(() => b.appeler('get', '/commissions?mois=2025-10', undefined, k.auth), 403, REFUS.administrateurs, 'relevé de l’administration');
      // Statistiques d'octobre 2025 : aucune affaire.
      const stats = await b.sansEcriture(() => b.appeler('get', '/stats/commerciaux?period=month&ref=2025-10-10', undefined, k.auth), 200, 'statistiques d’octobre');
      assert.deepEqual(stats.commerciaux.map((c) => [c.id, c.nbAffaires, c.caTotal, c.commissionTotal]), [[k.id, 0, 0, 37.69]]);
    });

    // Mois de commission du jour sans paramètre : la signature à saisir y est listée pour le commercial (T21) ; `moisDuJour` rendu.
    test('Mes commissions du jour (sans mois) : le contrat sans signature du commercial y est listé « signature à saisir », mois du jour rendu selon la coupure', async () => {
      await horsDuPassageDeMinuit();
      const k = await nouveauCommercial('Mes commissions du jour', [{ abonnement: ['PRISE_COMMANDE', '150'] }]);
      const c = await abonnement({ commercial: k });
      const lu = await mesCommissions(k);
      assert.deepEqual([lu.mois, lu.moisDuJour], [moisDe(J(0)), moisDe(J(0))]);
      assert.deepEqual([lu.commercial.contrats, lu.commercial.contratsSansMontant], [[], [sansMontant(c, k, { motif: 'SIGNATURE_A_SAISIR', levable: true })]]);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 5. Case de la rétractation dans une version de plan (C-5) : saisie, valeur par défaut, lecture, journal, version figée.
    // ------------------------------------------------------------------------------------------------------------------------
    test('case de la rétractation d’une version : vrai ou faux ; absente, nulle ou vide = décochée ; tout autre valeur refusée (400, message exact, rien d’écrit) à la création d’un plan et sur une nouvelle version ; relue en base et dans la réponse', async () => {
      const nom = () => `TEST Plan I-4b-1 case ${b.suffixe()}`;
      const version = (extra) => ({ dateEffet: F(1), baremeStandard: [], baremeReduit: [], ...extra });
      const caseEnBase = async (planId) => (await b.sql.query('SELECT "dateEffet"::text AS d, "retractationAnnuleCommission" AS r FROM "VersionPlanCommercial" WHERE "planId" = $1 ORDER BY "dateEffet"', [planId])).rows.map((x) => x.r);
      const plan = await b.ok(b.appeler('post', '/plans-commerciaux', { nom: nom(), version: version({}) }), 201);
      for (const valeur of ['oui', 'true', 1, 0, {}, [], 'false']) {
        await b.refuse(() => b.appeler('post', '/plans-commerciaux', { nom: nom(), version: version({ retractationAnnuleCommission: valeur }) }), 400, REFUS.caseRetractation, `création, ${JSON.stringify(valeur)}`);
        await b.refuse(() => b.appeler('post', `/plans-commerciaux/${plan.id}/versions`, version({ dateEffet: F(4), retractationAnnuleCommission: valeur })), 400, REFUS.caseRetractation, `nouvelle version, ${JSON.stringify(valeur)}`);
      }
      const cas = [[{ retractationAnnuleCommission: true }, true], [{ retractationAnnuleCommission: false }, false], [{}, false], [{ retractationAnnuleCommission: null }, false], [{ retractationAnnuleCommission: '' }, false]];
      for (const [extra, attendu] of cas) {
        const cree = await b.ok(b.appeler('post', '/plans-commerciaux', { nom: nom(), version: version(extra) }), 201);
        assert.equal(cree.versions[0].retractationAnnuleCommission, attendu, `création ${JSON.stringify(extra)} : réponse`);
        assert.deepEqual(await caseEnBase(cree.id), [attendu], `création ${JSON.stringify(extra)} : base`);
        const avecVersion = await b.ok(b.appeler('post', `/plans-commerciaux/${cree.id}/versions`, version({ dateEffet: F(3), ...extra })), 201);
        assert.equal(avecVersion.versions.find((v) => v.dateEffet === J(3)).retractationAnnuleCommission, attendu, `nouvelle version ${JSON.stringify(extra)} : réponse`);
        assert.deepEqual(await caseEnBase(cree.id), [attendu, attendu], `nouvelle version ${JSON.stringify(extra)} : base`);
      }
    });

    test('case de la rétractation, lecture et journal : liste des plans et « mon plan » (version en vigueur et à venir) ; CREATION, VERSION_PLAN et SUPPRESSION portent la case ; une version reste figée en base (déclencheur)', async () => {
      await horsDuPassageDeMinuit();
      const idsJournal = async () => new Set((await b.sql.query('SELECT "id" FROM "JournalAdministration"')).rows.map((r) => r.id));
      const nouvelles = async (avant) => (await b.sql.query('SELECT "id", "action", "cibleId", "avant", "apres" FROM "JournalAdministration" ORDER BY "createdAt", "id"')).rows.filter((e) => !avant.has(e.id));
      // Création par l'API, case cochée : journal CREATION.
      let avant = await idsJournal();
      const cree = await b.ok(b.appeler('post', '/plans-commerciaux', { nom: `TEST Plan I-4b-1 journal ${b.suffixe()}`, version: { dateEffet: F(1), baremeStandard: [], baremeReduit: [], retractationAnnuleCommission: true } }), 201);
      let entrees = await nouvelles(avant);
      assert.deepEqual(entrees.map((e) => [e.action, e.cibleId, e.apres.retractationAnnuleCommission]), [['CREATION', cree.id, true]]);
      // Plan en vigueur du commercial (case décochée), version à venir cochée : VERSION_PLAN, liste, « mon plan ».
      const k = await nouveauCommercial('Mon plan', [{ abonnement: ['DEVELOPPE', '1'], retractation: false }]);
      avant = await idsJournal();
      await b.ok(b.appeler('post', `/plans-commerciaux/${k.plan.id}/versions`, { dateEffet: F(2), baremeStandard: [], baremeReduit: [], retractationAnnuleCommission: true }), 201);
      entrees = await nouvelles(avant);
      assert.deepEqual(entrees.map((e) => [e.action, e.cibleId, e.apres.dateEffet, e.apres.retractationAnnuleCommission]), [['VERSION_PLAN', k.plan.id, J(2), true]]);
      const liste = await b.sansEcriture(() => b.appeler('get', '/plans-commerciaux'), 200, 'liste des plans');
      assert.deepEqual(liste.plans.find((p) => p.id === k.plan.id).versions.map((v) => [v.dateEffet, v.retractationAnnuleCommission]), [['2024-01-01', false], [J(2), true]]);
      const monPlan = await b.sansEcriture(() => b.appeler('get', '/plans-commerciaux/mon-plan', undefined, k.auth), 200, 'mon plan');
      assert.deepEqual([monPlan.version.retractationAnnuleCommission, monPlan.versionsAVenir.map((v) => [v.dateEffet, v.retractationAnnuleCommission])], [false, [[J(2), true]]]);
      // Suppression de la version à venir : la trace garde la case.
      const aVenir = liste.plans.find((p) => p.id === k.plan.id).versions.find((v) => v.dateEffet === J(2));
      avant = await idsJournal();
      await b.ok(b.appeler('delete', `/plans-commerciaux/${k.plan.id}/versions/${aVenir.id}`));
      entrees = await nouvelles(avant);
      assert.deepEqual(entrees.map((e) => [e.action, e.cibleId, e.avant.dateEffet, e.avant.retractationAnnuleCommission, e.apres]), [['SUPPRESSION', k.plan.id, J(2), true, null]]);
      // Version figée : la case ne se change pas en base.
      const erreur = await b.essaiSql([['UPDATE "VersionPlanCommercial" SET "retractationAnnuleCommission" = true WHERE "id" = $1', [k.plan.versions[0].id]]]);
      assert.deepEqual([erreur?.code, erreur?.message], ['P0001', REFUS.versionModif], JSON.stringify(erreur));
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 5 bis. Audit des montants (#1134) : bornes et arrondi unique que les tests ci-dessus ne séparaient pas d'une autre lecture.
    // ------------------------------------------------------------------------------------------------------------------------
    // Carte C-1, borne de la date de fin : une ligne close le jour même du début du contrat couvre ce jour ; elle compte donc sur
    // tout l'engagement. Début 01-03-2025, mensuel, engagement 12 mois ; L1 100,00 ; L2 50,00 close le 01-03-2025. Base
    // (100 + 50) × 12 = 1 800,00 → 18,00 à 1 %.
    // Écarte : date de fin exclue de la validité (« fin après le début » : 100 × 12 = 1 200,00 → 12,00).
    test('ligne close le jour du début du contrat (C-1) : sa validité couvre ce jour, elle compte sur tout l’engagement (base 1 800,00 €, 18,00 € à 1 %)', async () => {
      const k = await nouveauCommercial('Borne de fin C-1', [{ abonnement: ['DEVELOPPE', '1'] }]);
      const signature = '18-02-2025';
      const c = await abonnement({ commercial: k, signature, debut: '01-03-2025', engagement: 12, lignes: [L('100'), L('50')] });
      await b.ok(b.cloturerLigne(c.id, c.lignes[1].id, '01-03-2025'));
      const r = await releveDe(k, '2025-02');
      assert.deepEqual(r.contrats.map((x) => [x.detail.lignes.map((l) => [l.designation, l.prixPeriode]), x.detail.prixPeriode, x.detail.base, x.commission]),
        [[[[c.lignes[0].designation, 100], [c.lignes[1].designation, 50]], 150, 1800, 18]], 'ligne close le jour du début comprise');
      assert.deepEqual([r.totalContrats, r.montantDu], [18, 18]);
    });

    // Règles 6 et 7, avis § 3.2 : un seul arrondi, sur la somme des prix de période des lignes (chacun déjà arrondi comme sur la fiche).
    // En développé : annuel à échoir, remise 5 %, trois lignes à prix de période saisi 109,38 (prix mensuel 10,00), engagement
    // 13 mois : 328,14 × 13 ÷ 12 = 355,485 → 355,49, à 1 % : 3,5549 → 3,55.
    // À la prise de commande : trimestriel à échoir, remise 2 %, deux lignes à prix de période saisi 100,01 (prix mensuel 40,00),
    // 150 % : 200,02 ÷ 3 = 66,6733 → 66,67, × 150 % = 100,005 → 100,01.
    // Écarte : base arrondie ligne par ligne puis ajoutée (3 × 118,50 = 355,50 → 3,56) ; base = équivalent mensuel arrondi ×
    // engagement (27,35 × 13 = 355,55 → 3,56) ; montant mensuel = somme des équivalents mensuels de chaque ligne, tels que la fiche
    // les affiche (33,34 + 33,34 = 66,68 → 100,02).
    test('un seul arrondi sur la somme des lignes : base de 355,49 € (3,55 € à 1 %) et non 355,50 € ligne par ligne ; montant mensuel de 66,67 € (100,01 € à 150 %) et non 66,68 € par les équivalents de chaque ligne', async () => {
      const kDev = await nouveauCommercial('Arrondi unique, développé', [{ abonnement: ['DEVELOPPE', '1'] }]);
      const kPc = await nouveauCommercial('Arrondi unique, prise de commande', [{ abonnement: ['PRISE_COMMANDE', '150'] }]);
      const signature = '08-04-2025';
      const ligne = (mensuel, periode) => L(mensuel, { prixPeriodeHt: periode });
      const cDev = await abonnement({ commercial: kDev, signature, periodicite: 12, engagement: 13, remise: '5', lignes: [ligne('10', '109,38'), ligne('10', '109,38'), ligne('10', '109,38')] });
      const cPc = await abonnement({ commercial: kPc, signature, periodicite: 3, engagement: 12, remise: '2', lignes: [ligne('40', '100,01'), ligne('40', '100,01')] });
      const dev = await releveDe(kDev, '2025-04');
      assert.deepEqual(dev.contrats.map((x) => [x.contratId, x.detail.lignes.map((l) => l.prixPeriode), x.detail.prixPeriode, x.detail.periodes, x.detail.base, x.commission]),
        [[cDev.id, [109.38, 109.38, 109.38], 328.14, 1.0833, 355.49, 3.55]], 'développé : base arrondie une fois');
      const pc = await releveDe(kPc, '2025-04');
      assert.deepEqual(pc.contrats.map((x) => [x.contratId, x.detail.lignes.map((l) => l.prixPeriode), x.detail.prixPeriode, x.detail.montantMensuel, x.commission]),
        [[cPc.id, [100.01, 100.01], 200.02, 66.67, 100.01]], 'prise de commande : montant mensuel arrondi une fois');
      assert.deepEqual([dev.montantDu, pc.montantDu], [3.55, 100.01]);
    });

    // ------------------------------------------------------------------------------------------------------------------------
    // 6. Premier arrêté et arrêté d'un mois qui compte une commission de contrat (règle 12 ; choix par défaut du code, en attendant
    //    I-4b-2). Dernier test du fichier : un arrêté ne s'annule jamais.
    // ------------------------------------------------------------------------------------------------------------------------
    // Juin 2024 (du 21-05 au 20-06, coupure du 20) : contrat du commercial sans plan à cette date (SANS_PLAN, attribution du
    // 01-01-2025) et contrat compté d'un autre commercial (100,00 × 12 → 12,00). Juillet 2024 : un contrat compté. Mars 2024 : un
    // contrat sans commercial et un contrat annulé, qui ne bloquent pas le premier arrêté.
    // Écarte : premier mois proposé ou exigé selon un contrat annulé ou sans commercial (03-2024) ; mois ouvert arrêté avec une
    // commission de contrat qui ne serait pas figée (perdue) ; contrat sans montant qui bloquerait l'arrêté ; relevé figé qui
    // inventerait des lignes de contrat.
    test('premier arrêté : proposé et exigé au mois le plus ancien qui a un contrat signé d’un commercial (sans montant compris, ni annulé ni sans commercial) ; un mois qui compte une commission de contrat est refusé (409, rien d’écrit) ; le relevé figé n’a aucune ligne de contrat', async () => {
      await horsDuPassageDeMinuit();
      assert.equal(Number((await b.sql.query('SELECT count(*) AS n FROM "ArreteCommission"')).rows[0].n), 0, 'aucun arrêté avant ce test');
      const kSansPlan = await nouveauCommercial('Premier arrêté, sans plan', [{ abonnement: ['DEVELOPPE', '1'] }], { attribution: '2025-01-01' });
      const kCompte = await nouveauCommercial('Premier arrêté, compté', [{ abonnement: ['DEVELOPPE', '1'] }]);
      await abonnement({ signature: '10-03-2024', engagement: 12 });
      const annule = await abonnement({ commercial: kCompte, signature: '15-03-2024', engagement: 12 });
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      const sansPlan = await abonnement({ commercial: kSansPlan, signature: '10-06-2024', engagement: 12 });
      const compteJuin = await abonnement({ commercial: kCompte, signature: '12-06-2024', engagement: 12 });
      const compteJuillet = await abonnement({ commercial: kCompte, signature: '10-07-2024', engagement: 12 });
      const juin = await lireMois('2024-06');
      const de = (corps, k) => corps.commerciaux.find((c) => c.commercial.id === k.id);
      assert.deepEqual(de(juin, kSansPlan).contratsSansMontant.map((c) => [c.contratId, c.motif]), [[sansPlan.id, 'SANS_PLAN']]);
      assert.deepEqual(de(juin, kCompte).contrats.map((c) => [c.contratId, c.commission]), [[compteJuin.id, 12]]);
      const prochain = await b.sansEcriture(() => b.appeler('get', '/commissions/prochain-arrete'), 200, 'prochain arrêté');
      assert.deepEqual(prochain, { mois: '2024-06', premierJour: '2024-05-21', dernierJour: '2024-06-20', termine: true, moisDuJour: moisDe(J(0)), premier: true });
      const arreter = (mois) => () => b.appeler('post', '/commissions/arretes', { mois });
      await b.refuse(arreter('2024-07'), 409, REFUS.premierArrete('06-2024'), 'premier arrêté d’un mois postérieur');
      await b.refuse(arreter('2024-06'), 409, REFUS.arreteContrats, 'mois qui compte une commission de contrat');
      // Le contrat compté de juin annulé : juin n'a plus qu'un contrat sans montant, qui ne bloque pas l'arrêté.
      await b.ok(b.changerStatut(compteJuin.id, 'ANNULE'));
      assert.equal((await b.sansEcriture(() => b.appeler('get', '/commissions/prochain-arrete'), 200, 'prochain arrêté')).mois, '2024-06', 'contrat sans montant : toujours le premier mois');
      await b.ok(arreter('2024-06')(), 201);
      const releve = await lireMois('2024-06');
      assert.equal(releve.statut, 'ARRETE');
      for (const k of [kSansPlan, kCompte]) {
        const ligne = de(releve, k);
        assert.ok(ligne, `${k.name} : relevé figé`);
        assert.deepEqual([ligne.contrats, ligne.contratsSansMontant, ligne.totalContrats, ligne.montantDu], [[], [], 0, 0], `${k.name} : aucune ligne de contrat figée`);
      }
      assert.equal((await b.sansEcriture(() => b.appeler('get', '/commissions/prochain-arrete'), 200, 'prochain arrêté')).mois, '2024-07');
      const juillet = await lireMois('2024-07');
      assert.deepEqual([juillet.premierJour, de(juillet, kCompte).contrats.map((c) => c.contratId)], ['2024-06-21', [compteJuillet.id]]);
      await b.refuse(arreter('2024-07'), 409, REFUS.arreteContrats, 'juillet : commission de contrat');
    });
  });
}
