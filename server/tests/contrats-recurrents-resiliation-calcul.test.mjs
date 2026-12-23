// Lot (k), sous-lot K-3a-2a : calcul pur de la résiliation d'un contrat récurrent (fonctions compilées importées de `dist`, sans
// base de données) — borne de la facturation (echeancier.ts : finFacturationContrat, intervalleFactureLigne, dernierJourFacture,
// calculerEcheancier), exemption de la concordance au-delà de la date d'effet (facturationCalcul.ts : ecartConcordance), date
// d'effet au plus tôt (resiliation.ts : dateEffetAuPlusTot), période d'un abonnement remisé coupée par la date d'effet, facturée
// au prorata, remise au même taux (echeancier.ts : calculerEcheancier), prix gelé (augmentation.ts : evaluerAugmentation) et textes. Les
// routes, la base et les montants rendus par l'API sont éprouvés sur PostgreSQL par contrats-recurrents-resiliation.test.mjs.
//
// Décisions appliquées, mot pour mot (réponses de Nelson du 22-12-2026 aux cartes de K-3, issue #995) : « Au jour près » ;
// « Oui, la date d'effet arrête tout » ; « La lister jusqu'à son avoir » ; « Non, prix gelé à la résiliation ». Spécification
// du lot (commit 66bb9e8b) : B2 (une échéance au-delà de la date d'effet n'est pas un écart de concordance, elle est listée à
// part), B3 (finFacturationContrat = min(fin d'engagement sans reconduction, date d'effet) ; garde RESILIATION dans
// evaluerAugmentation, après NON_CONCERNEE et DATE_DE_FIN, avant FIN_ENGAGEMENT et PERIODE_FACTUREE). Corrections du commit
// ce7a1410 (avis de l'expert-comptable du 23-12-2026), qui priment (le préavis « de date à date » qu'il posait, R-1000-3, est
// remplacé par la réponse de Nelson du 23-12-2026 à 06:48:57 UTC, « La veille du même jour » : exemple E2, réception le
// 10-03-2027, préavis de 1 mois, dernier jour du service le 09-04-2027, et non le 10-04). Date d'effet qui coupe une période
// d'un abonnement payé d'avance avec remise (message de Nelson du 05-12-2026 : « Ne code pas le cas d'une résiliation en cours de
// période payée d'avance avec remise : pose-moi la question au cadrage de la résiliation. ») : réponse de Nelson du 23-12-2026 à
// 06:48:25 UTC, « Remise au prorata, même taux » (lot K-3 « remise au prorata », qui retire periodeRemiseeCoupee et le refus
// provisoire de #1000, R10) : la période coupée se facture par le calcul existant, comme pour un motif légal (relecture de
// l'avis de l'expert-comptable du 23-12-2026, R-1000-8).
//
// Montants : chaque attendu est un entier de centimes recalculé par un témoin écrit ici (fractions exactes en BigInt, sans
// importer le code), et choisi pour qu'une autre lecture plausible donne un autre résultat (commentaires « Écarte »).
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';

// resiliation.ts charge le module des droits, qui lit JWT_SECRET à l'import (aucune connexion n'est ouverte).
process.env.JWT_SECRET ??= 'secret-de-test-uniquement';
const echeancierJs = await import('../dist/src/domaines/contratsRecurrents/echeancier.js');
const calculJs = await import('../dist/src/domaines/contratsRecurrents/facturationCalcul.js');
const resiliationJs = await import('../dist/src/domaines/contratsRecurrents/resiliation.js');
const augmentationJs = await import('../dist/src/domaines/contratsRecurrents/augmentation.js');
const { calculerEcheancier, finFacturationContrat, intervalleFactureLigne, dernierJourFacture } = echeancierJs.default ?? echeancierJs;
const { ecartConcordance, factureeAuDelaResiliation, refusEmissionAuDelaResiliation } = calculJs.default ?? calculJs;
const { dateEffetAuPlusTot, INITIATIVES_RESILIATION, NATURES_RESILIATION } = resiliationJs.default ?? resiliationJs;
const { evaluerAugmentation, MESSAGES_SANS_AUGMENTATION } = augmentationJs.default ?? augmentationJs;

const TITRE = 'Lot K-3a-2a : calcul pur de la résiliation d’un contrat récurrent — borne de la facturation au jour près, concordance au-delà de l’effet, date d’effet au plus tôt, prix gelé (réponses de Nelson du 22-12-2026)';

// --- Données : contrat et lignes (tous les champs lus par le calcul) ---
// Abonnement mensuel à échoir du 01-01-2027, sans engagement ; ligne de 100,00 € HT par mois ouverte ; aujourd'hui le
// 10-05-2027 (horizon d'une ligne sans fin : douze mois plus loin).
const contrat = (champs = {}) => ({
  statut: 'ACTIF', type: 'ABONNEMENT', tauxRemise: null, dateDebut: '2027-01-01', periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
  dureeEngagementMois: null, reconductionTacite: null, resiliationEffetLe: null, ...champs,
});
const ligne = (champs = {}) => ({
  id: 'L0', ordre: 0, designation: 'Abonnement', quantite: 1, prixUnitaireHt: 100, periodePrix: 'MOIS', prixPeriodeHt: null, tauxTva: 20,
  dateDebut: '2027-01-01', dateFin: null, ...champs,
});
const AUJOURDHUI = '2027-05-10';
const minuit = (jour) => new Date(`${jour}T00:00:00.000Z`);
const resume = (e) => e.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue, p.totalHt]);

// --- Témoin : fraction F de mois couverts du jour `debut` au jour `fin` (inclus), mois par mois ; arrondi demi au-dessus ---
const fraction = (debut, fin) => {
  let n = 0n; let d = 1n; let curseur = debut;
  for (;;) {
    const [a, m] = curseur.split('-').map(Number);
    const jours = new Date(Date.UTC(a, m, 0)).getUTCDate();
    const finMois = `${a}-${String(m).padStart(2, '0')}-${String(jours).padStart(2, '0')}`;
    const borne = finMois < fin ? finMois : fin;
    const couverts = BigInt((Date.parse(`${borne}T00:00:00Z`) - Date.parse(`${curseur}T00:00:00Z`)) / 86_400_000 + 1);
    n = n * BigInt(jours) + couverts * d; d *= BigInt(jours);
    if (borne >= fin) return [n, d];
    curseur = new Date(Date.parse(`${borne}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  }
};
const arrondi = (n, d) => (2n * n + d) / (2n * d);
// Prix mensuel en centimes × F, arrondi une fois ; prix annuel en centimes / 12 × F.
const mensuel = (centimes, debut, fin) => { const [n, d] = fraction(debut, fin); return arrondi(centimes * n, d); };
const annuel = (centimes, debut, fin) => { const [n, d] = fraction(debut, fin); return arrondi(centimes * n, 12n * d); };
const enCentimes = (euros) => BigInt(Math.round(euros * 100));
// Abonnement remisable, en centimes : q (millièmes) × pu (centimes) × F × (1 − t) (t en centièmes de pour cent), et prix de
// période saisi S (centimes, par unité) × q × F / P ; base q × pu × F ; arrondi une fois. Lecture écartée : la base (remise
// ignorée), et les jours de la période (prix de la période entière × jours couverts / jours du bloc civil).
const remisee = (q, pu, t, debut, fin) => { const [n, d] = fraction(debut, fin); return arrondi(q * pu * n * (10000n - t), 1000n * d * 10000n); };
const saisie = (q, s, p, debut, fin) => { const [n, d] = fraction(debut, fin); return arrondi(q * s * n, 1000n * d * p); };
const base = (q, pu, debut, fin) => { const [n, d] = fraction(debut, fin); return arrondi(q * pu * n, 1000n * d); };
const jours = (debut, fin) => BigInt((Date.parse(`${fin}T00:00:00Z`) - Date.parse(`${debut}T00:00:00Z`)) / 86_400_000 + 1);

describe(TITRE, () => {
  // Écarte : la borne la plus tardive (max) au lieu de la plus proche ; une borne d'engagement appliquée avec reconduction
  // tacite ; une date d'effet ignorée ; une date relue dans un fuseau (Date à minuit UTC lue la veille).
  test('finFacturationContrat : la plus proche de la fin d’engagement sans reconduction et de la date d’effet ; l’une seule ; aucune : null ; date d’effet en Date ou en texte', () => {
    assert.equal(finFacturationContrat(contrat()), null, 'sans engagement ni résiliation');
    assert.equal(finFacturationContrat(contrat({ dureeEngagementMois: 12, reconductionTacite: true })), null, 'reconduction tacite');
    assert.equal(finFacturationContrat(contrat({ dureeEngagementMois: 12, reconductionTacite: false })), '2027-12-31', 'engagement sans reconduction');
    for (const effet of [minuit('2027-05-17'), '2027-05-17', '2027-05-17T00:00:00.000Z']) {
      assert.equal(finFacturationContrat(contrat({ resiliationEffetLe: effet })), '2027-05-17', `effet ${String(effet)}`);
      assert.equal(finFacturationContrat(contrat({ resiliationEffetLe: effet, dureeEngagementMois: 12, reconductionTacite: true })), '2027-05-17', 'reconduction tacite et effet');
      assert.equal(finFacturationContrat(contrat({ resiliationEffetLe: effet, dureeEngagementMois: 12, reconductionTacite: false })), '2027-05-17', 'effet avant la fin d’engagement');
    }
    assert.equal(finFacturationContrat(contrat({ resiliationEffetLe: minuit('2028-02-10'), dureeEngagementMois: 12, reconductionTacite: false })), '2027-12-31', 'fin d’engagement avant l’effet');
    assert.equal(finFacturationContrat(contrat({ resiliationEffetLe: minuit('2027-12-31'), dureeEngagementMois: 12, reconductionTacite: false })), '2027-12-31', 'égalité');
    assert.equal(finFacturationContrat(contrat({ resiliationEffetLe: minuit('2027-01-01') })), '2027-01-01', 'premier janvier, sans recul d’un jour');
  });

  // « Oui, la date d'effet arrête tout ». Écarte : une ligne ouverte sans fin sur un contrat résilié ; une ligne close avant
  // l'effet rallongée jusqu'à l'effet ; une ligne qui commence après l'effet facturée ; un dernier jour facturé null (« sans
  // fin connue ») pour un contrat résilié.
  test('intervalleFactureLigne et dernierJourFacture : chaque ligne bornée par la date d’effet ; close avant, garde sa fin ; commencée après, aucun jour ; dernier jour facturé : l’effet, ou aucun (chaîne vide)', () => {
    const resilie = contrat({ resiliationEffetLe: minuit('2027-03-17') });
    assert.deepEqual(intervalleFactureLigne(resilie, ligne()), { debut: '2027-01-01', fin: '2027-03-17' }, 'ligne ouverte');
    assert.deepEqual(intervalleFactureLigne(resilie, ligne({ dateFin: '2027-03-10' })), { debut: '2027-01-01', fin: '2027-03-10' }, 'ligne close avant');
    assert.deepEqual(intervalleFactureLigne(resilie, ligne({ dateFin: '2027-12-31' })), { debut: '2027-01-01', fin: '2027-03-17' }, 'ligne close après');
    assert.deepEqual(intervalleFactureLigne(resilie, ligne({ dateDebut: '2027-06-01' })), { debut: '2027-06-01', fin: '2027-03-17' }, 'ligne commencée après : aucun jour');
    assert.deepEqual(intervalleFactureLigne(contrat(), ligne()), { debut: '2027-01-01', fin: null }, 'sans résiliation : sans fin');
    assert.equal(dernierJourFacture(resilie, [ligne(), ligne({ dateFin: '2027-02-28' })]), '2027-03-17');
    assert.equal(dernierJourFacture(resilie, [ligne({ dateDebut: '2027-06-01' })]), '', 'aucun jour facturé');
    assert.equal(dernierJourFacture(contrat(), [ligne()]), null, 'sans résiliation : sans fin connue');
  });

  // « Au jour près » ; prorata existant, arrondi une fois. Abonnement mensuel à 100,00 € HT par mois, effet le 17-03-2027 :
  // mars du 01-03 au 17-03, 17/31 de 100 € = 54,838… → 54,84 €. Contrat de maintenance trimestriel échu, ligne à 1 000,00 € HT
  // par an, effet le 17-05-2027 : T2 du 01-04 au 17-05, 1 000 / 12 × (1 + 17/31) = 129,032… → 129,03 €, facturé le 17-05.
  // Écarte : la date d'effet exclue (16/31 : 51,61 € ; 1 000 / 12 × 47/31 = 126,34 €) ; la période non bornée (100,00 € ;
  // 250,00 €) ; un prorata sur les jours de la période (47/91 de 250 € = 129,12 €) ; la borne à la fin du mois de l'effet
  // (166,67 €) ; une facturation prévue à la fin du trimestre (30-06) pour un contrat échu ; des périodes après l'effet ;
  // une régularisation annuelle posée sur une période qui ne finit pas le 31-12.
  test('calculerEcheancier : dernière période raccourcie à la date d’effet incluse (mars : 54,84 € ; T2 échu à prix annuel : 129,03 € facturés le 17-05-2027), aucune période après ; finFacturation, finResiliation, calculeJusquAu, sansFinConnue', () => {
    const m = calculerEcheancier(contrat({ resiliationEffetLe: minuit('2027-03-17') }), [ligne()], AUJOURDHUI);
    assert.deepEqual([m.finEngagement, m.finFacturation, m.finResiliation, m.calculeJusquAu, m.sansFinConnue], [null, '2027-03-17', '2027-03-17', '2027-03-17', false]);
    assert.deepEqual(resume(m), [['2027-01-01', '2027-01-31', '2027-01-01', 100], ['2027-02-01', '2027-02-28', '2027-02-01', 100], ['2027-03-01', '2027-03-17', '2027-03-01', 54.84]]);
    assert.equal(enCentimes(m.periodes[2].totalHt), mensuel(10000n, '2027-03-01', '2027-03-17'), 'témoin');
    for (const ecartee of [mensuel(10000n, '2027-03-01', '2027-03-16'), 10000n]) assert.notEqual(ecartee, 5484n);
    const t = calculerEcheancier(contrat({ type: 'MAINTENANCE', periodiciteFacturationMois: 3, terme: 'ECHU', resiliationEffetLe: minuit('2027-05-17') }),
      [ligne({ designation: 'Maintenance', periodePrix: 'AN', prixUnitaireHt: 1000 })], AUJOURDHUI);
    assert.deepEqual(resume(t), [['2027-01-01', '2027-03-31', '2027-03-31', 250], ['2027-04-01', '2027-05-17', '2027-05-17', 129.03]]);
    assert.deepEqual(t.periodes[1].lignes.map((l) => [l.debut, l.fin, l.montantHt, l.regularisation]), [['2027-04-01', '2027-05-17', 129.03, false]]);
    assert.equal(enCentimes(129.03), annuel(100000n, '2027-04-01', '2027-05-17'), 'témoin');
    for (const ecartee of [annuel(100000n, '2027-04-01', '2027-05-16'), 25000n, 12912n, 16667n]) assert.notEqual(ecartee, 12903n);
  });

  // Écarte : un échéancier sans fin connue pour un contrat résilié ; un horizon à douze mois (périodes après l'effet) ; une
  // résiliation à la veille du début qui facturerait un jour ; un contrat annulé qui perdrait sa borne ; une date d'effet plus
  // tardive que la fin d'un engagement sans reconduction qui prolongerait la facturation.
  test('calculerEcheancier, cas limites : effet la veille du début (aucune période) ; effet le premier jour (un jour, 3,23 €) ; contrat annulé (vide, bornes rendues) ; effet après la fin d’engagement sans reconduction (borne : l’engagement) ; clé absente (contrat d’avant le lot) : aucune borne', () => {
    const veille = calculerEcheancier(contrat({ resiliationEffetLe: minuit('2026-12-31') }), [ligne()], AUJOURDHUI);
    assert.deepEqual([veille.finFacturation, veille.finResiliation, veille.calculeJusquAu, veille.sansFinConnue, veille.periodes], ['2026-12-31', '2026-12-31', null, false, []]);
    const unJour = calculerEcheancier(contrat({ resiliationEffetLe: minuit('2027-01-01') }), [ligne()], AUJOURDHUI);
    assert.deepEqual(resume(unJour), [['2027-01-01', '2027-01-01', '2027-01-01', 3.23]]);
    assert.equal(mensuel(10000n, '2027-01-01', '2027-01-01'), 323n, 'témoin : 100 / 31');
    const annule = calculerEcheancier(contrat({ statut: 'ANNULE', resiliationEffetLe: minuit('2027-03-17') }), [ligne()], AUJOURDHUI);
    assert.deepEqual(annule, { finEngagement: null, finFacturation: '2027-03-17', finResiliation: '2027-03-17', calculeJusquAu: null, sansFinConnue: false, periodes: [] });
    const engage = calculerEcheancier(contrat({ dureeEngagementMois: 3, reconductionTacite: false, resiliationEffetLe: minuit('2027-05-17') }), [ligne()], AUJOURDHUI);
    assert.deepEqual([engage.finEngagement, engage.finFacturation, engage.finResiliation, engage.periodes.at(-1).fin], ['2027-03-31', '2027-03-31', '2027-05-17', '2027-03-31']);
    const { resiliationEffetLe: _sans, ...avantLeLot } = contrat();
    const ancien = calculerEcheancier(avantLeLot, [ligne()], AUJOURDHUI);
    assert.deepEqual([ancien.finFacturation, ancien.finResiliation, ancien.sansFinConnue], [null, null, true]);
  });

  // « La lister jusqu'à son avoir » (B2). Mars facturé entier (100,00 €, du 01-03 au 31-03) puis effet le 17-03 : l'échéance
  // figée couvre des jours après l'effet ; elle n'est pas un écart de concordance quand la date d'effet est passée en
  // argument, et l'est sans elle (annulation de la résiliation : la concordance se vérifie sans la borne). Écarte : une
  // exemption de toute échéance (février faux toujours signalé) ; une exemption d'une échéance qui finit le jour même de
  // l'effet (comparaison large) ; une exemption sans date d'effet.
  test('ecartConcordance : une échéance figée qui finit après la date d’effet est exemptée (null) ; signalée sans date d’effet ; une échéance qui finit à la date d’effet, ou avant, reste comparée', () => {
    const resilie = calculerEcheancier(contrat({ resiliationEffetLe: minuit('2027-03-17') }), [ligne()], AUJOURDHUI);
    const figee = (periodeDebut, debut, fin, montant, extra = {}) => ({
      contratRecurrentLigneId: 'L0', designation: 'Abonnement', periodeDebut, debut, fin, montantHt: montant, montantBaseHt: montant, remiseHt: 0, regularisation: false, ...extra,
    });
    const marsEntier = figee('2027-03-01', '2027-03-01', '2027-03-31', 100);
    const fevrier = figee('2027-02-01', '2027-02-01', '2027-02-28', 100);
    assert.equal(ecartConcordance(resilie.periodes, [fevrier, marsEntier], '2027-03-17'), null, 'mars entier exempté');
    assert.deepEqual(ecartConcordance(resilie.periodes, [fevrier, marsEntier], null), { ligneId: 'L0', designation: 'Abonnement', periodeDebut: '2027-03-01' }, 'sans date d’effet : écart');
    assert.deepEqual(ecartConcordance(resilie.periodes, [fevrier, marsEntier]), { ligneId: 'L0', designation: 'Abonnement', periodeDebut: '2027-03-01' }, 'date d’effet absente : écart');
    assert.equal(ecartConcordance(resilie.periodes, [figee('2027-03-01', '2027-03-01', '2027-03-17', 54.84)], '2027-03-17'), null, 'mars raccourci concordant');
    assert.deepEqual(ecartConcordance(resilie.periodes, [figee('2027-03-01', '2027-03-01', '2027-03-17', 54.83)], '2027-03-17'), { ligneId: 'L0', designation: 'Abonnement', periodeDebut: '2027-03-01' }, 'fin à l’effet, montant faux : comparé');
    assert.deepEqual(ecartConcordance(resilie.periodes, [figee('2027-02-01', '2027-02-01', '2027-02-28', 99), marsEntier], '2027-03-17'), { ligneId: 'L0', designation: 'Abonnement', periodeDebut: '2027-02-01' }, 'février faux : signalé');
    // Annulation de la résiliation : l'échéancier sans la borne concorde avec mars entier, pas avec mars raccourci.
    const sansBorne = calculerEcheancier(contrat(), [ligne()], AUJOURDHUI);
    assert.equal(ecartConcordance(sansBorne.periodes, [fevrier, marsEntier]), null);
    assert.deepEqual(ecartConcordance(sansBorne.periodes, [figee('2027-03-01', '2027-03-01', '2027-03-17', 54.84)]), { ligneId: 'L0', designation: 'Abonnement', periodeDebut: '2027-03-01' });
  });

  // Textes du lot, apostrophes typographiques, date en JJ-MM-AAAA. Écarte : une date en AAAA-MM-JJ ou relue dans un fuseau.
  test('textes : facturée au-delà de l’effet (échéancier) et refus d’émission du brouillon, date JJ-MM-AAAA', () => {
    // Texte de l'échéancier, sans majuscule : l'écran le place après « Période du … au … (pièces) ». Reformulé par le lot K-3a-2b
    // (la part après la date d'effet se crédite à partir de cette date ; un brouillon s'abandonne).
    assert.equal(factureeAuDelaResiliation('2027-03-17'), 'facturée au-delà de la date d’effet de la résiliation (17-03-2027). À partir de cette date, créditez la part qui la suit (« Créditer la part après la date d’effet ») ; un brouillon s’abandonne, puis la période raccourcie se facture.');
    assert.equal(refusEmissionAuDelaResiliation('2027-01-01'), 'Ce brouillon couvre des jours après la date d’effet de la résiliation (01-01-2027) : la facture n’est pas émise. Abandonnez ce brouillon, puis créez la facture de la période raccourcie.');
    assert.deepEqual([...INITIATIVES_RESILIATION], ['CLIENT', 'SOCIETE']);
    assert.deepEqual([...NATURES_RESILIATION], ['ORDINAIRE', 'DEFAUT_INFORMATION', 'RETRACTATION', 'FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT']);
  });

  // Préavis compté « la veille du même jour » : réponse de Nelson du 23-12-2026 à 06:48:57 UTC à la carte « Comment compter un
  // préavis en mois, sachant qu'il fixe aussi la date limite de non-reconduction ? » (commentaire 7983657576 de #995 ; exemple de
  // la carte : « Reçue le 15-01, préavis 2 mois : fin au plus tôt le 14-03 »). Cadrage du lot K-3 « préavis veille », périmètre 1 :
  // date d'effet au plus tôt = finEngagement(réception, préavis), la veille du même jour préavis mois après la réception, le jour
  // ramené au dernier jour d'un mois plus court (même règle que la fin d'engagement, réponse 6 « A » du 29-11-2026 :
  // « 18 mois depuis le 31-08-2027 finissent le 27-02-2029 » ; lecture retenue pour le préavis, à confirmer) ; le jour de la
  // réception sans préavis ou pour un autre motif légal (R-K3-3). Dates recalculées à part (/tmp/k3pv/ctrl/verif_dates.py).
  // Chaque attendu écarte :
  //  - « de date à date », règle d'avant ce lot (R-1000-3) : un jour plus tard (E2 : 10-04 ; 15-01 + 2 mois : 15-03 ; 31-01 :
  //    28-02 ; 31-01-2024 : 29-02 ; 01-01 + 3 mois : 01-04 ; 01-01-2027 + 2 mois : 01-03) ;
  //  - la fin de mois sans ramener le jour (débordement de Date.UTC, puis la veille : 31-01 + 1 mois → 02-03 ; 31-03 → 30-04 ;
  //    31-12 + 2 mois → 02-03 ; 29-02-2024 + 12 mois → 28-02-2025) ;
  //  - la veille de la réception, puis préavis mois plafonnés (31-01 → 30-01 + 1 mois = 28-02 ; 31-03 → 30-04) ;
  //  - 30 jours par mois (31-01 : 01-03) ; le dernier jour du mois (E2 : 30-04 ; 15-01 + 2 mois : 31-03) ;
  //  - un février de 28 jours en année bissextile (31-01-2024 : 27-02) ;
  //  - un préavis appliqué à un motif légal ou à un préavis nul.
  test('dateEffetAuPlusTot, la veille du même jour : E2 (10-03-2027, 1 mois → 09-04-2027) ; 15-01-2027, 2 mois → 14-03-2027 (carte) ; jour ramené au dernier jour du mois, puis la veille (31-01-2027 → 27-02-2027 ; 31-01-2024, bissextile → 28-02-2024 ; 31-03 → 29-04 ; 31-12-2024, 2 mois → 27-02-2025 ; 31-12-2023, 2 mois → 28-02-2024) ; veille qui change de mois (01-01, 3 mois → 31-03 ; 01-01-2027, 2 mois → 28-02-2027) ; 12 et 18 mois (31-08-2027 → 27-02-2029, réponse 6 « A ») ; préavis 0 et motifs légaux : le jour de la réception', () => {
    for (const [demande, preavis, attendu] of [
      ['2027-03-10', 1, '2027-04-09'], ['2025-03-10', 1, '2025-04-09'], ['2027-01-15', 2, '2027-03-14'], ['2025-01-15', 2, '2025-03-14'],
      ['2027-01-31', 1, '2027-02-27'], ['2025-01-31', 1, '2025-02-27'], ['2024-01-31', 1, '2024-02-28'], ['2025-03-31', 1, '2025-04-29'],
      ['2024-12-31', 2, '2025-02-27'], ['2023-12-31', 2, '2024-02-28'], ['2025-02-28', 12, '2026-02-27'], ['2024-02-29', 12, '2025-02-27'],
      ['2025-01-01', 3, '2025-03-31'], ['2027-01-01', 2, '2027-02-28'], ['2025-12-15', 1, '2026-01-14'], ['2027-08-31', 18, '2029-02-27'],
      ['2025-03-10', 0, '2025-03-10'],
    ]) assert.equal(dateEffetAuPlusTot(demande, 'ORDINAIRE', preavis), attendu, `${demande}, ${preavis} mois`);
    // Réceptions du 27 au 31-01-2027 avec 1 mois : le jour ramené au 28-02, puis la veille, d'où le 27-02 pour les quatre
    // dernières. Écarte « de date à date » (27, 28, 28, 28 et 28-02) et la veille prise avant de ramener le jour (26, 27, 28, 28
    // et 28-02).
    assert.deepEqual(['2027-01-27', '2027-01-28', '2027-01-29', '2027-01-30', '2027-01-31'].map((d) => dateEffetAuPlusTot(d, 'ORDINAIRE', 1)),
      ['2027-02-26', '2027-02-27', '2027-02-27', '2027-02-27', '2027-02-27']);
    assert.equal(dateEffetAuPlusTot('2027-02-01', 'ORDINAIRE', 1), '2027-02-28', 'reçue le 01-02-2027 : la veille du 01-03');
    for (const nature of ['DEFAUT_INFORMATION', 'RETRACTATION', 'FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT']) {
      assert.equal(dateEffetAuPlusTot('2025-03-10', nature, 3), '2025-03-10', `${nature} : sans préavis`);
    }
  });

  // Réponse de Nelson du 23-12-2026 à 06:48:25 UTC, carte « Comment facturer une période remisée coupée par une résiliation ? » :
  // « Remise au prorata, même taux » (lot K-3 « remise au prorata » ; periodeRemiseeCoupee et le refus 409 de #1000 sont retirés).
  // La date d'effet coupe une période d'un abonnement à échoir remisé (trimestriel, semestriel, annuel ; taux ou prix de période
  // saisi) : calculerEcheancier la borne et la facture par le calcul existant, prix exact de la période entière × F / P (F mois par
  // mois, Q4 A), remise au même taux ou prix saisi au même rapport (Q7 A, Q9 A), arrondi une seule fois ; base q × pu × F, remise
  // = base − net. Mêmes cas que contrats-recurrents-resiliation.test.mjs (calculs et lectures écartées détaillés en tête de son
  // test « période remisée coupée par une résiliation ordinaire »), recalculés par le témoin de ce fichier. Écarte : la remise
  // ignorée sur la période coupée (la base : 330,73 € ; 225,67 € ; 259,97 € ; 661,47 € ; 309,65 € ; 98,19 €) ; un prorata aux
  // jours de la période (annuel : 170/365 de 669,29 €, 311,73 €) ; le taux du contrat appliqué au lieu du prix saisi ; la fin
  // d'engagement retenue au lieu de l'effet (89,98 €) ; une période après l'effet ; un montant qui dépendrait de la nature de la
  // résiliation (ordinaire ou motif légal : même calcul).
  test('calculerEcheancier, période remisée coupée par la date d’effet : au prorata, remise au même taux ou prix saisi au même rapport, arrondi une fois (annuel 5 % : 314,20 € ; trimestriel 4 % coupé aux deux bouts : 216,65 € ; semestriel 6 % : 244,38 € ; prix saisi annuel : 610,28 € ; prix saisi trimestriel : 294,93 € ; avant la fin d’un engagement : 88,38 €), base et remise ; même calcul quelle que soit la nature', () => {
    const detail = (e) => e.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue, p.totalHt, p.lignes.map((l) => [l.montantHt, l.montantBaseHt, l.remiseHt])]);
    for (const [quoi, champs, lignes, attendu, temoin] of [
      ['annuel, 5 %, effet le 19-06-2025', { tauxRemise: '5', periodiciteFacturationMois: 12, dateDebut: '2025-01-01', resiliationEffetLe: minuit('2025-06-19') },
        [ligne({ prixUnitaireHt: 58.71, dateDebut: '2025-01-01' })],
        [['2025-01-01', '2025-06-19', '2025-01-01', 314.2, [[314.2, 330.73, 16.53]]]],
        [remisee(1000n, 5871n, 500n, '2025-01-01', '2025-06-19'), base(1000n, 5871n, '2025-01-01', '2025-06-19')]],
      ['trimestriel, 4 %, 2 unités, contrat du 10-02-2025, effet le 19-03-2025', { tauxRemise: '4', periodiciteFacturationMois: 3, dateDebut: '2025-02-10', resiliationEffetLe: minuit('2025-03-19') },
        [ligne({ quantite: 2, prixUnitaireHt: 87.37, dateDebut: '2025-02-10' })],
        [['2025-02-10', '2025-03-19', '2025-02-10', 216.65, [[216.65, 225.67, 9.02]]]],
        [remisee(2000n, 8737n, 400n, '2025-02-10', '2025-03-19'), base(2000n, 8737n, '2025-02-10', '2025-03-19')]],
      ['semestriel, 6 %, effet le 18-09-2025', { tauxRemise: '6', periodiciteFacturationMois: 6, dateDebut: '2025-01-01', resiliationEffetLe: minuit('2025-09-18') },
        [ligne({ prixUnitaireHt: 99.99, dateDebut: '2025-01-01' })],
        [['2025-01-01', '2025-06-30', '2025-01-01', 563.94, [[563.94, 599.94, 36]]], ['2025-07-01', '2025-09-18', '2025-07-01', 244.38, [[244.38, 259.97, 15.59]]]],
        [remisee(1000n, 9999n, 600n, '2025-07-01', '2025-09-18'), base(1000n, 9999n, '2025-07-01', '2025-09-18')]],
      ['annuel, prix saisi de 650,00 € l’unité (taux de 5 % non appliqué), 2 unités, effet le 19-06-2025', { tauxRemise: '5', periodiciteFacturationMois: 12, dateDebut: '2025-01-01', resiliationEffetLe: minuit('2025-06-19') },
        [ligne({ quantite: 2, prixUnitaireHt: 58.71, prixPeriodeHt: 650, dateDebut: '2025-01-01' })],
        [['2025-01-01', '2025-06-19', '2025-01-01', 610.28, [[610.28, 661.47, 51.19]]]],
        [saisie(2000n, 65000n, 12n, '2025-01-01', '2025-06-19'), base(2000n, 5871n, '2025-01-01', '2025-06-19')]],
      ['trimestriel sans taux, prix saisi de 285,71 €, 2 unités, effet le 17-05-2025', { tauxRemise: null, periodiciteFacturationMois: 3, dateDebut: '2025-01-01', resiliationEffetLe: minuit('2025-05-17') },
        [ligne({ quantite: 2, prixUnitaireHt: 99.99, prixPeriodeHt: 285.71, dateDebut: '2025-01-01' })],
        [['2025-01-01', '2025-03-31', '2025-01-01', 571.42, [[571.42, 599.94, 28.52]]], ['2025-04-01', '2025-05-17', '2025-04-01', 294.93, [[294.93, 309.65, 14.72]]]],
        [saisie(2000n, 28571n, 3n, '2025-04-01', '2025-05-17'), base(2000n, 9999n, '2025-04-01', '2025-05-17')]],
      ['annuel, 10 %, engagement de 14 mois sans reconduction (fin le 28-02-2026), effet le 27-02-2026', { tauxRemise: '10', periodiciteFacturationMois: 12, dateDebut: '2025-01-01', dureeEngagementMois: 14, reconductionTacite: false, resiliationEffetLe: minuit('2026-02-27') },
        [ligne({ prixUnitaireHt: 49.99, dateDebut: '2025-01-01' })],
        [['2025-01-01', '2025-12-31', '2025-01-01', 539.89, [[539.89, 599.88, 59.99]]], ['2026-01-01', '2026-02-27', '2026-01-01', 88.38, [[88.38, 98.19, 9.81]]]],
        [remisee(1000n, 4999n, 1000n, '2026-01-01', '2026-02-27'), base(1000n, 4999n, '2026-01-01', '2026-02-27')]],
    ]) {
      const e = calculerEcheancier(contrat(champs), lignes, AUJOURDHUI);
      const fin = attendu.at(-1)[1];
      assert.deepEqual([e.finFacturation, e.finResiliation, e.calculeJusquAu, e.sansFinConnue], [fin, fin, fin, false], `${quoi} : bornes`);
      assert.deepEqual(detail(e), attendu, `${quoi} : périodes, la dernière coupée`);
      const [l] = e.periodes.at(-1).lignes;
      assert.deepEqual([enCentimes(l.montantHt), enCentimes(l.montantBaseHt)], temoin, `${quoi} : témoin (net, base)`);
      assert.notEqual(temoin[1], temoin[0], `${quoi} : la remise ignorée donnerait le même montant`);
      for (const nature of ['ORDINAIRE', 'FAUTE_PRESTATAIRE']) {
        assert.deepEqual(detail(calculerEcheancier(contrat({ ...champs, resiliationNature: nature }), lignes, AUJOURDHUI)), attendu, `${quoi} : même calcul pour la nature ${nature}`);
      }
    }
    // Prorata aux jours de la période, écarté (annuel à 5 %) : 669,29 € × 170/365.
    const joursPeriode = arrondi(5871n * 12n * 9500n * jours('2025-01-01', '2025-06-19'), 10000n * jours('2025-01-01', '2025-12-31'));
    assert.deepEqual([joursPeriode, joursPeriode !== 31420n], [31173n, true], 'lecture écartée : les jours de la période donneraient 311,73 €');
  });

  // « Non, prix gelé à la résiliation » (B3 : garde après NON_CONCERNEE et DATE_DE_FIN, avant FIN_ENGAGEMENT et
  // PERIODE_FACTUREE). Écarte : un prix augmenté sur un contrat résilié, quelle que soit la date d'effet de la résiliation (la
  // borne seule, effet après le 01-01, ne gèle rien) ; la raison FIN_ENGAGEMENT ou PERIODE_FACTUREE servie à la place ; une
  // ligne non concernée (maintenance, délai non atteint) ou close « gelée » ; un gel sans résiliation notée.
  test('evaluerAugmentation : résiliation notée → SANS_AUGMENTATION, raison RESILIATION, avant FIN_ENGAGEMENT et PERIODE_FACTUREE, après NON_CONCERNEE et DATE_DE_FIN ; sans résiliation, due', () => {
    const l = (extra = {}) => ({ id: 'l-1', dateDebut: '2025-03-15', dateFin: null, prixUnitaireHt: '49.90', prixPeriodeHt: null, jourCreation: '2025-03-10', dernierJourFacture: '2026-12-31', ...extra });
    const c = (extra = {}) => ({ type: 'ABONNEMENT', statut: 'ACTIF', tauxAugmentation: '2.50', periodiciteFacturationMois: 1, jourTauxDepuis: '2025-03-10', finFacturation: null, premierJourDernierePeriodeFacturee: '2026-12-01', ...extra });
    const EFFET = '2027-01-01';
    const RESILIATION = { statut: 'SANS_AUGMENTATION', raison: 'RESILIATION' };
    assert.equal(evaluerAugmentation(l(), c(), EFFET).statut, 'DUE', 'sans résiliation');
    assert.equal(evaluerAugmentation(l(), c({ resiliationNotee: false }), EFFET).statut, 'DUE', 'résiliation non notée');
    assert.deepEqual(evaluerAugmentation(l(), c({ resiliationNotee: true, finFacturation: '2027-12-31' }), EFFET), RESILIATION, 'effet après la date d’augmentation');
    assert.deepEqual(evaluerAugmentation(l(), c({ resiliationNotee: true, finFacturation: '2026-12-31' }), EFFET), RESILIATION, 'avant FIN_ENGAGEMENT');
    assert.deepEqual(evaluerAugmentation(l({ dernierJourFacture: '2027-01-31' }), c({ resiliationNotee: true }), EFFET), RESILIATION, 'avant PERIODE_FACTUREE');
    assert.deepEqual(evaluerAugmentation(l(), c({ resiliationNotee: true, premierJourDernierePeriodeFacturee: '2027-02-01' }), EFFET), RESILIATION, 'avant PERIODE_FACTUREE (contrat)');
    assert.deepEqual(evaluerAugmentation(l({ dateFin: '2027-06-30' }), c({ resiliationNotee: true }), EFFET), { statut: 'SANS_AUGMENTATION', raison: 'DATE_DE_FIN' }, 'après DATE_DE_FIN');
    assert.deepEqual(evaluerAugmentation(l({ dateFin: '2026-06-30' }), c({ resiliationNotee: true }), EFFET), { statut: 'NON_CONCERNEE' }, 'ligne close avant');
    for (const extra of [{ type: 'MAINTENANCE' }, { tauxAugmentation: '0' }, { statut: 'TERMINE' }]) {
      assert.deepEqual(evaluerAugmentation(l(), c({ resiliationNotee: true, ...extra }), EFFET), { statut: 'NON_CONCERNEE' }, JSON.stringify(extra));
    }
    assert.deepEqual(evaluerAugmentation(l(), c({ resiliationNotee: true }), '2026-01-01'), { statut: 'NON_CONCERNEE' }, 'délai de douze mois non atteint');
    assert.equal(MESSAGES_SANS_AUGMENTATION.RESILIATION, 'Une résiliation est notée sur ce contrat : son prix est gelé, aucune augmentation n’est posée.');
  });
});
