// Lot (k), sous-lot K-1a-4 : calcul de l'échéancier de facturation prévisionnel d'un contrat récurrent, fonction pure, sans
// base (cadrage K-1a-4 ; consigne des tests du 29-11-2026).
//
// Décisions appliquées (réponses de Nelson du 29-11-2026, 20:06:54 UTC, mot pour mot : « 1. B / 2. B / 3a. Oui / 3b. Oui / 4. C
// / 5. A / 6. A » ; questions exactes dans le cadrage) et lectures retenues par Claude Code, à corriger par Nelson si besoin :
//  - 1 « B » : pour un prix ANNUEL, une période incomplète vaut ses jours sur les jours de l'année (365, ou 366 une année
//    bissextile) ; une période civile entière vaut sa part en mois (1/12, 3/12, 6/12, 12/12) ;
//  - 2 « B » : la dernière facture de la ligne dans chaque année civile (31 décembre, ou dernier jour facturé de la ligne)
//    rattrape l'écart avec le total de l'année compté au jour, arrondi, ligne par ligne ;
//  - prix MENSUEL (5 bis « A », lecture montrée à Nelson dans la question 1) : mois entier au prix, mois incomplet au prorata
//    de ses jours, somme exacte puis un seul arrondi, sans rattrapage ;
//  - 3a « Oui » : sans reconduction tacite, plus rien n'est facturé après la fin de l'engagement, même ligne ouverte ; 3b « Oui » :
//    avec reconduction (ou sans engagement), la facturation continue jusqu'à la clôture des lignes ;
//  - 5 « A » : la quantité entre dans le montant de la ligne avant l'unique arrondi (moitié vers le haut) ;
//  - 6 « A » : fin d'engagement la veille du même jour N mois plus tard, le jour ramené au dernier jour d'un mois plus court
//    (`ajouterMoisUTC`, calcul des échéances des contrats de maintenance) ;
//  - décisions du 28-11-2026 : périodes calées sur le calendrier civil (question 2 « B », question 6 « C ») ; dernière période et
//    ligne ajoutée ou close en cours de période au prorata des jours (questions 8 et 11 « A ») ; terme à échoir ou échu (NK-04 ;
//    lecture retenue : facture prévue au premier jour de la période, ou à son dernier jour, et au dernier jour couvert pour une
//    dernière période incomplète) ; date de fin d'une ligne = dernier jour couvert, inclus (29-11-2026, « Date de fin : ok »).
// Choix du cadrage (choix par défaut, à confirmer) : contrat annulé sans échéancier ; ce qui court sans fin connue est calculé
// jusqu'à la fin de la période qui contient la fin du douzième mois civil après le mois du jour (ou de la date de début, si elle
// est plus tardive) ; plafond `PLAFOND_MONTANT` (9 999 999 999,99 €) de chaque montant.
//
// Montants (classés C) : chaque attendu est écrit en dur, recalculé à part (fractions exactes), et choisi pour qu'une autre
// lecture plausible de la règle donne un autre résultat ; le commentaire « Écarte » de chaque test nomme ces lectures. Le
// dernier test compare 600 contrats tirés au hasard à la règle écrite à part, en entiers exacts (témoin `temoin`).
//
// Fonctions compilées importées directement (`dist/src/…`), sans export ajouté à `index.ts`, comme perimetre-sans-porteur.
// Les routes (droits, 404, 422, contrat annulé, clôture) sont éprouvées sur PostgreSQL par contrats-recurrents-echeancier.test.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test, { describe } from 'node:test';

const echeancierJs = await import('../dist/src/domaines/contratsRecurrents/echeancier.js');
const montantsJs = await import('../dist/src/commun/montants.js');
const datesJs = await import('../dist/src/commun/dates.js');
const { calculerEcheancier, finEngagement, intervalleFactureLigne, dernierJourFacture, EcheancierHorsLimites } = echeancierJs.default ?? echeancierJs;
const { centimesProrataLigne } = montantsJs.default ?? montantsJs;
const { ajouterMoisUTC } = datesJs.default ?? datesJs;

const MESSAGE_PLAFOND = 'Montant d’échéance hors des limites acceptées.';

// Contrat et ligne de départ (tous les champs lus par le calcul) ; chaque test écrit ce qui compte pour lui.
const contrat = (champs = {}) => ({
  statut: 'ACTIF', dateDebut: '2027-03-15', periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, reconductionTacite: null, ...champs,
});
const ligne = (champs = {}) => ({
  id: 'L0', ordre: 0, designation: 'Abonnement', quantite: 1, prixUnitaireHt: 1000, periodePrix: 'AN', tauxTva: 20, dateDebut: '2027-03-15', dateFin: '2027-12-31', ...champs,
});
// Échéancier réduit à ce qui se compare : une période = [début, fin, date prévue, total HT, lignes], une ligne = [id, début, fin,
// montant HT, rattrapage].
const resume = (e) => e.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue, p.totalHt, p.lignes.map((l) => [l.ligneId, l.debut, l.fin, l.montantHt, l.rattrapage])]);
const montantsDe = (e, id = 'L0') => e.periodes.flatMap((p) => p.lignes.filter((l) => l.ligneId === id).map((l) => l.montantHt));
// Somme en centimes entiers (aucun flottant cumulé).
const somme = (montants) => montants.reduce((s, m) => s + Math.round(m * 100), 0) / 100;
const AUJOURDHUI = '2027-05-10';

// --- Témoin : la règle écrite à part, en entiers exacts (centimes en BigInt, fractions exactes) ---
const pad = (n) => String(n).padStart(2, '0');
const versDate = (j) => new Date(`${j}T00:00:00.000Z`);
const plusJours = (j, n) => new Date(versDate(j).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const joursMois = (a, m) => new Date(Date.UTC(a, m, 0)).getUTCDate();
const dernierDuMois = (a, m) => `${a}-${pad(m)}-${pad(joursMois(a, m))}`;
const joursAnnee = (a) => ((a % 4 === 0 && a % 100 !== 0) || a % 400 === 0 ? 366 : 365);
const nbJours = (d, f) => Math.round((versDate(f) - versDate(d)) / 86_400_000) + 1;
const jourSeul = (v) => (typeof v === 'string' ? v : v.toISOString()).slice(0, 10);
// Bloc civil de p mois qui contient le jour.
const blocDe = (j, p) => {
  const a = Number(j.slice(0, 4));
  const premier = Math.floor((Number(j.slice(5, 7)) - 1) / p) * p + 1;
  return { debut: `${a}-${pad(premier)}-01`, fin: dernierDuMois(a, premier + p - 1) };
};
// Fin d'engagement : jour J du mois M+N, ramené au dernier jour du mois s'il n'existe pas, moins un jour.
const finEngagementTemoin = (debut, n) => {
  if (n === null) return null;
  const a = Number(debut.slice(0, 4)); const m = Number(debut.slice(5, 7)) - 1 + n; const j = Number(debut.slice(8, 10));
  const ac = a + Math.floor(m / 12); const mc = (m % 12) + 1;
  return plusJours(`${ac}-${pad(mc)}-${pad(Math.min(j, joursMois(ac, mc)))}`, -1);
};
// Arrondi au centime, moitié vers le haut, d'une fraction positive de centimes num/den.
const arrondiCentimes = (num, den) => (2n * num + den) / (2n * den);
const milliemes = (q) => BigInt(Math.round(Number(String(q)) * 1000));
const centimesDe = (p) => BigInt(Math.round(Number(String(p)) * 100));
// Montant exact d'une part de ligne : quantité × prix × num / den, en centimes arrondis.
const part = (l, num, den) => arrondiCentimes(milliemes(l.quantite) * centimesDe(l.prixUnitaireHt) * num, 1000n * den);
// Prix mensuel sur [d, f] : somme exacte, mois par mois, des jours couverts sur les jours du mois (fraction réduite à la fin).
const fractionMois = (d, f) => {
  let num = 0n; let den = 1n; let j = d;
  while (j <= f) {
    const a = Number(j.slice(0, 4)); const m = Number(j.slice(5, 7));
    const fin = dernierDuMois(a, m) < f ? dernierDuMois(a, m) : f;
    const jm = BigInt(joursMois(a, m));
    num = num * jm + BigInt(nbJours(j, fin)) * den; den *= jm;
    j = plusJours(fin, 1);
  }
  return [num, den];
};
function temoin(c, lignes, aujourdhui) {
  const finEng = finEngagementTemoin(jourSeul(c.dateDebut), c.dureeEngagementMois);
  const finFacturation = c.reconductionTacite === false ? finEng : null;
  const vide = { finEngagement: finEng, finFacturation, calculeJusquAu: null, sansFinConnue: false, periodes: [] };
  if (c.statut === 'ANNULE') return vide;
  const debutContrat = jourSeul(c.dateDebut);
  const p = c.periodiciteFacturationMois;
  const facturees = [];
  for (const l of [...lignes].sort((x, y) => x.ordre - y.ordre)) {
    const debut = jourSeul(l.dateDebut) > debutContrat ? jourSeul(l.dateDebut) : debutContrat;
    let fin = l.dateFin ? jourSeul(l.dateFin) : null;
    if (finFacturation && (fin === null || fin > finFacturation)) fin = finFacturation;
    if (fin === null || debut <= fin) facturees.push({ l, debut, fin });
  }
  if (facturees.length === 0) return vide;
  const sansFinConnue = facturees.some((x) => x.fin === null);
  let horizon;
  if (sansFinConnue) {
    const base = aujourdhui > debutContrat ? aujourdhui : debutContrat;
    const mois = Number(base.slice(0, 4)) * 12 + Number(base.slice(5, 7)) - 1 + 12;
    horizon = blocDe(dernierDuMois(Math.floor(mois / 12), (mois % 12) + 1), p).fin;
  } else {
    horizon = facturees.map((x) => x.fin).sort().at(-1);
  }
  const dejaPrevus = new Map();
  const periodes = [];
  for (let debutPeriode = debutContrat; debutPeriode <= horizon;) {
    const bloc = blocDe(debutPeriode, p);
    const finPeriode = bloc.fin < horizon ? bloc.fin : horizon;
    const detail = [];
    for (const { l, debut, fin } of facturees) {
      const s = debut > debutPeriode ? debut : debutPeriode;
      const finLigne = fin ?? horizon;
      const e = finLigne < finPeriode ? finLigne : finPeriode;
      if (s > e) continue;
      let centimes; let rattrapage = false;
      if (l.periodePrix === 'MOIS') {
        const [num, den] = fractionMois(s, e);
        centimes = part(l, num, den);
      } else {
        const a = Number(s.slice(0, 4));
        centimes = s === bloc.debut && e === bloc.fin ? part(l, BigInt(p), 12n) : part(l, BigInt(nbJours(s, e)), BigInt(joursAnnee(a)));
        const derniereDeLAnnee = fin === null ? `${a}-12-31` : (fin < `${a}-12-31` ? fin : `${a}-12-31`);
        const cle = `${l.id}|${a}`;
        const avant = dejaPrevus.get(cle) ?? 0n;
        if (e === derniereDeLAnnee) {
          const debutAnnee = debut > `${a}-01-01` ? debut : `${a}-01-01`;
          const rattrape = part(l, BigInt(nbJours(debutAnnee, derniereDeLAnnee)), BigInt(joursAnnee(a))) - avant;
          rattrapage = rattrape !== centimes;
          centimes = rattrape;
        }
        dejaPrevus.set(cle, avant + centimes);
      }
      detail.push({ ligneId: l.id, ordre: l.ordre, designation: l.designation, debut: s, fin: e, montantHt: Number(centimes) / 100, tauxTva: Number(String(l.tauxTva)), rattrapage });
    }
    if (detail.length) {
      const total = detail.reduce((t, x) => t + BigInt(Math.round(x.montantHt * 100)), 0n);
      periodes.push({ debut: debutPeriode, fin: finPeriode, dateFacturationPrevue: c.terme === 'A_ECHOIR' ? debutPeriode : finPeriode, lignes: detail, totalHt: Number(total) / 100 });
    }
    debutPeriode = plusJours(bloc.fin, 1);
  }
  return { finEngagement: finEng, finFacturation, calculeJusquAu: horizon, sansFinConnue, periodes };
}

describe('Lot K-1a-4 : calcul de l’échéancier de facturation prévisionnel (réponses de Nelson du 29-11-2026, 1 B, 2 B, 3a, 3b, 4 C, 5 A, 6 A), sans base', () => {
  // --------------------------------------------------------------------------------------------------------------------
  // Fin d'engagement (question 6 « A »).
  // --------------------------------------------------------------------------------------------------------------------

  // Écarte : B (dernier jour du mois, « 28-02-2029 » pour un engagement de 18 mois démarré le 31-08-2027) ; une fin le jour même
  // N mois plus tard (« 15-03-2028 ») ; un mois ramené au 30 ou au 1er du mois suivant (« 01-03-2029 » par Date.UTC débordant) ;
  // 29 février gardé une année non bissextile ; une fin d'engagement inventée sans engagement.
  test('fin d’engagement : la veille du même jour N mois plus tard, le jour ramené au dernier jour d’un mois plus court (réponse 6 « A »), aucune sans engagement', () => {
    assert.equal(finEngagement('2027-08-31', 18), '2029-02-27', '31-08-2027 + 18 mois : veille du 28-02-2029');
    assert.equal(finEngagement('2027-03-15', 12), '2028-03-14', '15-03-2027 + 12 mois');
    assert.equal(finEngagement('2028-02-29', 12), '2029-02-27', '29-02-2028 + 12 mois : veille du 28-02-2029');
    assert.equal(finEngagement('2027-01-31', 13), '2028-02-28', '31-01-2027 + 13 mois : veille du 29-02-2028 (bissextile)');
    assert.equal(finEngagement('2027-01-01', 60), '2031-12-31', '01-01-2027 + 60 mois');
    assert.equal(finEngagement('2027-03-01', 12), '2028-02-29', 'veille du 01-03-2028 : le 29 février d’une année bissextile');
    assert.equal(finEngagement(new Date('2027-08-31T00:00:00.000Z'), 18), '2029-02-27', 'date-seule lue telle quelle, sans fuseau');
    assert.equal(finEngagement('2027-03-15', null), null, 'sans engagement');
    // Le calcul partagé avec les échéances des visites d'un contrat de maintenance (déplacé dans commun/dates, non modifié).
    assert.equal(ajouterMoisUTC(new Date('2027-01-31T00:00:00.000Z'), 1).toISOString(), '2027-02-28T00:00:00.000Z');
    assert.equal(ajouterMoisUTC(new Date('2028-02-29T00:00:00.000Z'), 12).toISOString(), '2029-02-28T00:00:00.000Z');
    assert.equal(ajouterMoisUTC(new Date('2027-08-31T00:00:00.000Z'), 18).toISOString(), '2029-02-28T00:00:00.000Z');
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Prix annuel (questions 1 et 2 « B »).
  // --------------------------------------------------------------------------------------------------------------------

  // Exemple de la question 1. Écarte : A, mois par mois (9 mois à 1 000 € ÷ 12 et mars à 17/31, 795,70 €) ; un an de 366 jours
  // (797,81 €) ; le prix annuel entier (1 000,00 €) ; neuf mois et demi (791,67 €) ; une période non coupée au début du contrat.
  test('prix annuel, facturation annuelle, du 15-03-2027 au 31-12-2027 : une seule période de 800,00 € (292 jours sur 365, réponse 1 « B »)', () => {
    const e = calculerEcheancier(contrat({ periodiciteFacturationMois: 12 }), [ligne()], AUJOURDHUI);
    assert.deepEqual(resume(e), [['2027-03-15', '2027-12-31', '2027-03-15', 800, [['L0', '2027-03-15', '2027-12-31', 800, false]]]]);
    assert.deepEqual([e.finEngagement, e.finFacturation, e.calculeJusquAu, e.sansFinConnue], [null, null, '2027-12-31', false]);
    // Détail complet d'une ligne d'échéance : identifiant, ordre, désignation, dates, montant HT, taux rappelé, rattrapage.
    assert.deepEqual(e.periodes[0].lignes[0], { ligneId: 'L0', ordre: 0, designation: 'Abonnement', debut: '2027-03-15', fin: '2027-12-31', montantHt: 800, tauxTva: 20, rattrapage: false });
    assert.deepEqual(Object.keys(e.periodes[0]).sort(), ['dateFacturationPrevue', 'debut', 'fin', 'lignes', 'totalHt'], 'aucun montant de TVA ni TTC');
  });

  // Écarte : 365 jours en 2028 (800,00 € ; T1 du trimestre à 46,58 €) ; une année bissextile lue « divisible par 4 » seulement
  // (2100 compté sur 366 jours : 797,81 € au lieu de 800,00 €).
  test('année bissextile : 2028 comptée sur 366 jours (797,81 € du 15-03-2028 au 31-12-2028), 2100 sur 365 (800,00 €)', () => {
    const annuel = (debut, fin) => resume(calculerEcheancier(contrat({ periodiciteFacturationMois: 12, dateDebut: debut }), [ligne({ dateDebut: debut, dateFin: fin })], AUJOURDHUI));
    assert.deepEqual(annuel('2028-03-15', '2028-12-31'), [['2028-03-15', '2028-12-31', '2028-03-15', 797.81, [['L0', '2028-03-15', '2028-12-31', 797.81, false]]]]);
    assert.deepEqual(annuel('2100-03-15', '2100-12-31'), [['2100-03-15', '2100-12-31', '2100-03-15', 800, [['L0', '2100-03-15', '2100-12-31', 800, false]]]]);
    // Trimestriel en 2028 : 17/366 en mars (46,45 €), trimestres entiers à 250,00 €, le quatrième rattrape 797,81 €.
    const t = calculerEcheancier(contrat({ periodiciteFacturationMois: 3, dateDebut: '2028-03-15' }), [ligne({ dateDebut: '2028-03-15', dateFin: '2028-12-31' })], AUJOURDHUI);
    assert.deepEqual(montantsDe(t), [46.45, 250, 250, 251.36]);
    assert.equal(somme(montantsDe(t)), 797.81);
  });

  // Exemple de la question 2. Écarte : A (mars 45,70 €, décembre 83,36 €, total 795,70 €) ; aucun rattrapage (décembre 83,33 €,
  // total 796,55 €) ; mars au prorata de ses 31 jours sur un douzième (45,70 €) ; un arrondi par excès (avril 83,34 €) ; le
  // rattrapage porté par la première facture plutôt que la dernière ; des dates prévues au premier du mois pour mars.
  test('prix annuel facturé chaque mois du 15-03-2027 au 31-12-2027 : mars 46,58 €, avril à novembre 83,33 €, décembre 86,78 € qui rattrape le total de l’année, 800,00 € (réponse 2 « B »)', () => {
    const e = calculerEcheancier(contrat(), [ligne()], AUJOURDHUI);
    const mois = ['04', '05', '06', '07', '08', '09', '10', '11'];
    const fin = { '04': '30', '06': '30', '09': '30', '11': '30' };
    assert.deepEqual(resume(e), [
      ['2027-03-15', '2027-03-31', '2027-03-15', 46.58, [['L0', '2027-03-15', '2027-03-31', 46.58, false]]],
      ...mois.map((m) => [`2027-${m}-01`, `2027-${m}-${fin[m] ?? '31'}`, `2027-${m}-01`, 83.33, [['L0', `2027-${m}-01`, `2027-${m}-${fin[m] ?? '31'}`, 83.33, false]]]),
      ['2027-12-01', '2027-12-31', '2027-12-01', 86.78, [['L0', '2027-12-01', '2027-12-31', 86.78, true]]],
    ]);
    assert.equal(somme(montantsDe(e)), 800);
  });

  // Écarte : douze fois 83,33 € (999,96 €, sans rattrapage) ; décembre recalculé au jour (31/365, 84,93 €) ; le prix annuel
  // découpé au jour (janvier 84,93 €) ; un rattrapage qui ne serait pas signalé.
  test('prix annuel facturé chaque mois sur toute l’année 2027 : onze mois à 83,33 €, décembre à 83,37 € (rattrapage signalé), 1 000,00 €', () => {
    const e = calculerEcheancier(contrat({ dateDebut: '2027-01-01' }), [ligne({ dateDebut: '2027-01-01', dateFin: '2027-12-31' })], AUJOURDHUI);
    assert.deepEqual(montantsDe(e), [...Array(11).fill(83.33), 83.37]);
    assert.deepEqual(e.periodes.map((p) => p.lignes[0].rattrapage), [...Array(11).fill(false), true]);
    assert.equal(somme(montantsDe(e)), 1000);
  });

  // Exemple de la question 2, sous la réponse « B ». Écarte : le semestre au douzième (juin 83,35 €, total 500,00 €, exemple
  // donné sous A) ; aucun rattrapage pour une ligne close en cours d'année (juin 83,33 €) ; un rattrapage reporté au 31 décembre
  // (aucune période après juin) ; 182 jours (30 juin exclu ou compté deux fois : 498,63 €).
  test('ligne à prix annuel close le 30-06-2027, facturée chaque mois : janvier à mai 83,33 €, juin 79,24 € (sa dernière facture rattrape son total de 181 jours sur 365, 495,89 €)', () => {
    const e = calculerEcheancier(contrat({ dateDebut: '2027-01-01' }), [ligne({ dateDebut: '2027-01-01', dateFin: '2027-06-30' })], AUJOURDHUI);
    assert.deepEqual(montantsDe(e), [83.33, 83.33, 83.33, 83.33, 83.33, 79.24]);
    assert.equal(e.periodes.at(-1).lignes[0].rattrapage, true);
    assert.equal(e.calculeJusquAu, '2027-06-30');
    assert.equal(somme(montantsDe(e)), 495.89);
  });

  // Écarte : un cumul de rattrapage qui ne repartirait pas de zéro au 1er janvier (mars 2028 à −718,03 €) ; 2028 compté sur 365
  // jours (mars 82,06 € ; 202,74 € en annuel) ; une ligne qui ne rattraperait qu'au 31 décembre (mars 2028 au jour, 85,52 €).
  test('ligne à prix annuel sur deux années civiles : chaque année rattrape la sienne (2027 sur 365 jours, 2028 sur 366), en mensuel comme en annuel', () => {
    const mensuel = calculerEcheancier(contrat(), [ligne({ dateFin: '2028-03-31' })], AUJOURDHUI);
    assert.deepEqual(montantsDe(mensuel), [46.58, ...Array(8).fill(83.33), 86.78, 83.33, 83.33, 81.97]);
    assert.deepEqual(mensuel.periodes.map((p) => p.lignes[0].rattrapage), [...Array(9).fill(false), true, false, false, true]);
    const annuel = calculerEcheancier(contrat({ periodiciteFacturationMois: 12 }), [ligne({ dateFin: '2028-03-14' })], AUJOURDHUI);
    assert.deepEqual(resume(annuel), [
      ['2027-03-15', '2027-12-31', '2027-03-15', 800, [['L0', '2027-03-15', '2027-12-31', 800, false]]],
      ['2028-01-01', '2028-03-14', '2028-01-01', 202.19, [['L0', '2028-01-01', '2028-03-14', 202.19, false]]],
    ]);
  });

  // Écarte : une période civile entière comptée au jour (T2 2027 : 91/365, 249,32 € ; S1 2028 : 182/366, 497,27 €) ; une période
  // incomplète comptée en mois (T1 : 17/31 d'un douzième, 45,70 €) ; le dernier trimestre de l'année non rattrapé (250,00 €) ;
  // des blocs comptés depuis le début du contrat, et non civils (15-03 au 14-06).
  test('prix annuel en facturation trimestrielle et semestrielle : période civile entière à sa part en mois (250,00 €, 500,00 €), période incomplète au jour, dernière période de l’année qui rattrape', () => {
    const t = calculerEcheancier(contrat({ periodiciteFacturationMois: 3 }), [ligne()], AUJOURDHUI);
    assert.deepEqual(resume(t), [
      ['2027-03-15', '2027-03-31', '2027-03-15', 46.58, [['L0', '2027-03-15', '2027-03-31', 46.58, false]]],
      ['2027-04-01', '2027-06-30', '2027-04-01', 250, [['L0', '2027-04-01', '2027-06-30', 250, false]]],
      ['2027-07-01', '2027-09-30', '2027-07-01', 250, [['L0', '2027-07-01', '2027-09-30', 250, false]]],
      ['2027-10-01', '2027-12-31', '2027-10-01', 253.42, [['L0', '2027-10-01', '2027-12-31', 253.42, true]]],
    ]);
    const s = calculerEcheancier(contrat({ periodiciteFacturationMois: 6 }), [ligne({ dateFin: '2028-12-31' })], AUJOURDHUI);
    assert.deepEqual(resume(s), [
      ['2027-03-15', '2027-06-30', '2027-03-15', 295.89, [['L0', '2027-03-15', '2027-06-30', 295.89, false]]],
      ['2027-07-01', '2027-12-31', '2027-07-01', 504.11, [['L0', '2027-07-01', '2027-12-31', 504.11, true]]],
      ['2028-01-01', '2028-06-30', '2028-01-01', 500, [['L0', '2028-01-01', '2028-06-30', 500, false]]],
      ['2028-07-01', '2028-12-31', '2028-07-01', 500, [['L0', '2028-07-01', '2028-12-31', 500, false]]],
    ]);
    // Année civile entière en facturation annuelle : le prix entier, une année bissextile comprise (et non 366/365).
    const a = calculerEcheancier(contrat({ periodiciteFacturationMois: 12, dateDebut: '2028-01-01' }), [ligne({ dateDebut: '2028-01-01', dateFin: '2029-12-31' })], AUJOURDHUI);
    assert.deepEqual(montantsDe(a), [1000, 1000]);
  });

  // Cas limite connu (comportement accepté, signalé pour K-1b) : la dernière facture de la ligne, un seul jour en mars, rattrape
  // un mois entier déjà facturé à 83,33 € alors que l'année ne compte que 29 jours (79,45 €). Écarte : un rattrapage borné à zéro
  // (mars 0,00 €) ; aucun rattrapage (mars 2,74 €) ; février au jour (28/365, 76,71 €).
  test('cas limite accepté (signalé pour K-1b) : ligne à prix annuel du 01-02-2027 au 01-03-2027 facturée chaque mois, février 83,33 €, mars −3,88 € (rattrapage négatif)', () => {
    const e = calculerEcheancier(contrat({ dateDebut: '2027-02-01' }), [ligne({ dateDebut: '2027-02-01', dateFin: '2027-03-01' })], AUJOURDHUI);
    assert.deepEqual(resume(e), [
      ['2027-02-01', '2027-02-28', '2027-02-01', 83.33, [['L0', '2027-02-01', '2027-02-28', 83.33, false]]],
      ['2027-03-01', '2027-03-01', '2027-03-01', -3.88, [['L0', '2027-03-01', '2027-03-01', -3.88, true]]],
    ]);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Prix mensuel (5 bis « A ») et quantité (5 « A »).
  // --------------------------------------------------------------------------------------------------------------------

  // Exemple de la question 1 (prix mensuel). Écarte : 50 jours sur les 90 du trimestre (50,00 €) ; 50 jours sur 365 d'un prix
  // ramené à l'année (49,32 €) ; un mois de 30 jours (19/30 : 49,00 €) ; un mois incomplet compté entier (60,00 €).
  // Mois de 28, 29, 30 et 31 jours : écarte un mois de 28 jours pour février 2028 (21,43 € au lieu de 20,69 €), un mois de 31 jours
  // pour avril (14,52 € au lieu de 15,00 €), un mois de 30 jours pour mars (17,00 € au lieu de 16,45 €).
  test('prix mensuel : mois entier au prix, mois incomplet au prorata de ses jours (28, 29, 30 ou 31), sans rattrapage ; trimestre démarré le 10-02-2027 à 30 € par mois : 50,36 €', () => {
    const t = calculerEcheancier(contrat({ periodiciteFacturationMois: 3, dateDebut: '2027-02-10', terme: 'ECHU' }), [ligne({ periodePrix: 'MOIS', prixUnitaireHt: 30, dateDebut: '2027-02-10', dateFin: '2027-12-31' })], AUJOURDHUI);
    assert.deepEqual(resume(t), [
      ['2027-02-10', '2027-03-31', '2027-03-31', 50.36, [['L0', '2027-02-10', '2027-03-31', 50.36, false]]],
      ['2027-04-01', '2027-06-30', '2027-06-30', 90, [['L0', '2027-04-01', '2027-06-30', 90, false]]],
      ['2027-07-01', '2027-09-30', '2027-09-30', 90, [['L0', '2027-07-01', '2027-09-30', 90, false]]],
      ['2027-10-01', '2027-12-31', '2027-12-31', 90, [['L0', '2027-10-01', '2027-12-31', 90, false]]],
    ]);
    const premierMois = (debut) => calculerEcheancier(contrat({ dateDebut: debut }), [ligne({ periodePrix: 'MOIS', prixUnitaireHt: 30, dateDebut: debut, dateFin: '2028-12-31' })], AUJOURDHUI).periodes[0].lignes[0].montantHt;
    assert.equal(premierMois('2027-02-10'), 20.36, 'février 2027 : 19 jours sur 28');
    assert.equal(premierMois('2028-02-10'), 20.69, 'février 2028 : 20 jours sur 29');
    assert.equal(premierMois('2027-04-16'), 15, 'avril : 15 jours sur 30');
    assert.equal(premierMois('2027-03-15'), 16.45, 'mars : 17 jours sur 31');
    // Douze mois entiers à 30,00 €, aucun rattrapage signalé (un prix mensuel ne se découpe pas).
    const annee = calculerEcheancier(contrat({ dateDebut: '2027-01-01' }), [ligne({ periodePrix: 'MOIS', prixUnitaireHt: 30, dateDebut: '2027-01-01', dateFin: '2027-12-31' })], AUJOURDHUI);
    assert.deepEqual(annee.periodes.map((p) => [p.lignes[0].montantHt, p.lignes[0].rattrapage]), Array(12).fill([30, false]));
  });

  // Un seul arrondi du montant de la ligne sur la période, même quand elle couvre deux mois incomplets (10,16 € par mois, du
  // 10-02-2027 au 20-03-2027 : 19/28 + 20/31 de 10,16 € = 13,4491… €). Écarte : un arrondi par mois puis la somme (6,89 € + 6,55 €
  // = 13,44 €) ; les jours de la période sur ceux des deux mois (39/59 : 6,72 €).
  test('prix mensuel sur deux mois incomplets d’une même période : somme exacte des prorata, puis un seul arrondi (13,45 €)', () => {
    const e = calculerEcheancier(contrat({ periodiciteFacturationMois: 3, dateDebut: '2027-02-10' }), [ligne({ periodePrix: 'MOIS', prixUnitaireHt: 10.16, dateDebut: '2027-02-10', dateFin: '2027-03-20' })], AUJOURDHUI);
    assert.deepEqual(resume(e), [['2027-02-10', '2027-03-20', '2027-02-10', 13.45, [['L0', '2027-02-10', '2027-03-20', 13.45, false]]]]);
  });

  // Exemples de la question 5. Écarte : B, le prix d'une licence arrondi pour la période puis multiplié (7 × 5,48 € = 38,36 € ;
  // 3 × 83,33 € = 249,99 € onze mois puis 250,11 €). Quantité décimale 1,5 × 45,50 € × 15/30 = 34,125 € : écarte l'arrondi au
  // pair et la troncature (34,12 €), l'arrondi par excès d'un montant qui tombe juste (aucun), une quantité arrondie à l'entier
  // (2 : 45,50 € ; 1 : 22,75 €).
  test('quantité : un seul arrondi du montant de la ligne, quantité comprise, moitié vers le haut (réponse 5 « A ») : 7 licences à 10 € 38,39 € ; 3 licences à 1 000 € par an 250,00 € chaque mois ; 1,5 × 45,50 € sur un demi-mois 34,13 €', () => {
    const licences = calculerEcheancier(contrat({ dateDebut: '2027-01-15' }), [ligne({ quantite: 7, prixUnitaireHt: 10, periodePrix: 'MOIS', dateDebut: '2027-01-15', dateFin: '2027-01-31' })], AUJOURDHUI);
    assert.deepEqual(montantsDe(licences), [38.39]);
    const annuelles = calculerEcheancier(contrat({ dateDebut: '2027-01-01' }), [ligne({ quantite: 3, dateDebut: '2027-01-01', dateFin: '2027-12-31' })], AUJOURDHUI);
    assert.deepEqual(montantsDe(annuelles), Array(12).fill(250));
    assert.deepEqual(annuelles.periodes.map((p) => p.lignes[0].rattrapage), Array(12).fill(false), 'rien à rattraper : la dernière facture tombe juste');
    const decimale = calculerEcheancier(contrat({ dateDebut: '2027-04-16' }), [ligne({ quantite: 1.5, prixUnitaireHt: 45.5, periodePrix: 'MOIS', dateDebut: '2027-04-16', dateFin: '2027-04-30' })], AUJOURDHUI);
    assert.deepEqual(montantsDe(decimale), [34.13]);
    // Valeurs Decimal de Prisma (toFixed), telles que la route les passe : mêmes montants.
    const decimal = (texte) => ({ toFixed: (n) => Number(texte).toFixed(n), toString: () => texte });
    const viaDecimal = calculerEcheancier(contrat({ dateDebut: '2027-04-16' }), [ligne({ quantite: decimal('1.5'), prixUnitaireHt: decimal('45.5'), tauxTva: decimal('5.5'), periodePrix: 'MOIS', dateDebut: '2027-04-16', dateFin: '2027-04-30' })], AUJOURDHUI);
    assert.deepEqual([montantsDe(viaDecimal), viaDecimal.periodes[0].lignes[0].tauxTva], [[34.13], 5.5]);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Terme (NK-04).
  // --------------------------------------------------------------------------------------------------------------------

  // Écarte : la date prévue d'une première période échue au début du bloc civil (01-01-2027) ou à son début réel en échu ; la
  // dernière période incomplète échue datée de la fin du trimestre civil (30-06-2027) au lieu du dernier jour couvert (20-05-2027) ;
  // les deux termes confondus.
  test('terme : à échoir, facture prévue au premier jour de la période (10-02-2027 pour la première) ; échu, à son dernier jour, et au dernier jour couvert pour une dernière période incomplète (20-05-2027)', () => {
    const lignes = [ligne({ periodePrix: 'MOIS', prixUnitaireHt: 30, dateDebut: '2027-02-10', dateFin: '2027-05-20' })];
    const aEchoir = calculerEcheancier(contrat({ periodiciteFacturationMois: 3, dateDebut: '2027-02-10', terme: 'A_ECHOIR' }), lignes, AUJOURDHUI);
    const echu = calculerEcheancier(contrat({ periodiciteFacturationMois: 3, dateDebut: '2027-02-10', terme: 'ECHU' }), lignes, AUJOURDHUI);
    assert.deepEqual(aEchoir.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue, p.totalHt]), [['2027-02-10', '2027-03-31', '2027-02-10', 50.36], ['2027-04-01', '2027-05-20', '2027-04-01', 49.35]]);
    assert.deepEqual(echu.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue, p.totalHt]), [['2027-02-10', '2027-03-31', '2027-03-31', 50.36], ['2027-04-01', '2027-05-20', '2027-05-20', 49.35]]);
    // Semestriel et annuel échus : fin du bloc civil, ou dernier jour couvert.
    const semestre = calculerEcheancier(contrat({ periodiciteFacturationMois: 6, terme: 'ECHU' }), [ligne({ dateFin: '2028-02-15' })], AUJOURDHUI);
    assert.deepEqual(semestre.periodes.map((p) => p.dateFacturationPrevue), ['2027-06-30', '2027-12-31', '2028-02-15']);
    const an = calculerEcheancier(contrat({ periodiciteFacturationMois: 12, terme: 'ECHU' }), [ligne({ dateFin: '2028-02-15' })], AUJOURDHUI);
    assert.deepEqual(an.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue]), [['2027-03-15', '2027-12-31', '2027-12-31'], ['2028-01-01', '2028-02-15', '2028-02-15']]);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Fin de la facturation (questions 3a et 3b) et horizon d'un échéancier sans fin connue (choix du cadrage).
  // --------------------------------------------------------------------------------------------------------------------

  // Exemple de la question 3a. Écarte : une ligne ouverte facturée au-delà de l'engagement (périodes après le 14-03-2028, et
  // « sans fin connue ») ; une fin le jour anniversaire (mars 2028 à 15/31 : 14,52 €) ; une fin au dernier jour du mois (mars
  // 2028 entier : 30,00 €) ; la dernière période échue datée du 31-03-2028.
  test('3a : engagement de 12 mois sans reconduction depuis le 15-03-2027, ligne à 30 € par mois sans date de fin : dernière période du 01-03-2028 au 14-03-2028, 13,55 €, rien après', () => {
    const c = contrat({ dureeEngagementMois: 12, reconductionTacite: false, terme: 'ECHU' });
    const e = calculerEcheancier(c, [ligne({ periodePrix: 'MOIS', prixUnitaireHt: 30, dateFin: null })], AUJOURDHUI);
    assert.deepEqual([e.finEngagement, e.finFacturation, e.calculeJusquAu, e.sansFinConnue], ['2028-03-14', '2028-03-14', '2028-03-14', false]);
    assert.equal(e.periodes.length, 13);
    assert.deepEqual(e.periodes[0].lignes[0].montantHt, 16.45);
    assert.deepEqual(e.periodes.slice(1, 12).map((p) => p.totalHt), Array(11).fill(30));
    assert.deepEqual(resume(e).at(-1), ['2028-03-01', '2028-03-14', '2028-03-14', 13.55, [['L0', '2028-03-01', '2028-03-14', 13.55, false]]]);
    // Une ligne close après l'engagement s'arrête aussi au 14-03-2028 (la date de fin la plus proche) ; close avant, à sa date.
    assert.equal(calculerEcheancier(c, [ligne({ periodePrix: 'MOIS', prixUnitaireHt: 30, dateFin: '2029-06-30' })], AUJOURDHUI).calculeJusquAu, '2028-03-14');
    assert.equal(calculerEcheancier(c, [ligne({ periodePrix: 'MOIS', prixUnitaireHt: 30, dateFin: '2027-10-31' })], AUJOURDHUI).calculeJusquAu, '2027-10-31');
    // Prix annuel : la dernière facture du contrat, au 14-03-2028, rattrape le total de 2028 (74 jours sur 366, 202,19 € ; 2 × 83,33 €).
    const annuel = calculerEcheancier(c, [ligne({ dateFin: null })], AUJOURDHUI);
    assert.deepEqual(resume(annuel).at(-1), ['2028-03-01', '2028-03-14', '2028-03-14', 35.53, [['L0', '2028-03-01', '2028-03-14', 35.53, true]]]);
  });

  // Écarte : 3b lu comme 3a (fin au 14-03-2028 malgré la reconduction) ; une facturation qui s'arrêterait à la fin de l'engagement
  // sans engagement ; une période coupée au jour anniversaire.
  test('3b : avec reconduction tacite, ou sans engagement, la facturation continue au prix des lignes jusqu’à leur clôture (mars à mai 2028 à 30,00 €)', () => {
    const avec = calculerEcheancier(contrat({ dureeEngagementMois: 12, reconductionTacite: true }), [ligne({ periodePrix: 'MOIS', prixUnitaireHt: 30, dateFin: '2028-05-31' })], AUJOURDHUI);
    assert.deepEqual([avec.finEngagement, avec.finFacturation, avec.calculeJusquAu, avec.sansFinConnue], ['2028-03-14', null, '2028-05-31', false]);
    assert.deepEqual(resume(avec).slice(-3), [
      ['2028-03-01', '2028-03-31', '2028-03-01', 30, [['L0', '2028-03-01', '2028-03-31', 30, false]]],
      ['2028-04-01', '2028-04-30', '2028-04-01', 30, [['L0', '2028-04-01', '2028-04-30', 30, false]]],
      ['2028-05-01', '2028-05-31', '2028-05-01', 30, [['L0', '2028-05-01', '2028-05-31', 30, false]]],
    ]);
    const sans = calculerEcheancier(contrat(), [ligne({ periodePrix: 'MOIS', prixUnitaireHt: 30, dateFin: '2028-05-31' })], AUJOURDHUI);
    assert.deepEqual(resume(sans), resume(avec));
    assert.deepEqual([sans.finEngagement, sans.finFacturation], [null, null]);
    // Reconduction tacite et ligne sans date de fin : calculé jusqu'à l'horizon (mai 2027 + 12 mois), au-delà de l'engagement.
    const ouverte = calculerEcheancier(contrat({ dureeEngagementMois: 12, reconductionTacite: true }), [ligne({ periodePrix: 'MOIS', prixUnitaireHt: 30, dateFin: null })], AUJOURDHUI);
    assert.deepEqual([ouverte.finFacturation, ouverte.calculeJusquAu, ouverte.sansFinConnue], [null, '2028-05-31', true]);
  });

  // Écarte : une ligne commencée après la fin de l'engagement sans reconduction facturée, ou comptée « sans fin connue » (horizon
  // repoussé) ; une période vide gardée pour elle.
  test('ligne qui commence après la fin d’un engagement sans reconduction : jamais facturée, sans effet sur la fin du calcul ni sur « sans fin connue »', () => {
    const c = contrat({ dureeEngagementMois: 12, reconductionTacite: false });
    const e = calculerEcheancier(c, [
      ligne({ id: 'A', periodePrix: 'MOIS', prixUnitaireHt: 30, dateFin: '2027-12-31' }),
      ligne({ id: 'B', ordre: 1, periodePrix: 'MOIS', prixUnitaireHt: 50, dateDebut: '2028-03-15', dateFin: null }),
      ligne({ id: 'C', ordre: 2, periodePrix: 'MOIS', prixUnitaireHt: 70, dateDebut: '2028-04-01', dateFin: '2029-12-31' }),
    ], AUJOURDHUI);
    assert.deepEqual([e.calculeJusquAu, e.sansFinConnue], ['2027-12-31', false]);
    assert.ok(e.periodes.every((p) => p.lignes.every((l) => l.ligneId === 'A')), 'seule la ligne A est facturée');
    // La ligne qui commence le 14-03-2028, dernier jour de l'engagement, est facturée ce seul jour : 1/31 de 31 € par mois, 1,00 €.
    const dernierJour = calculerEcheancier(c, [ligne({ id: 'D', periodePrix: 'MOIS', prixUnitaireHt: 31, dateDebut: '2028-03-14', dateFin: null })], AUJOURDHUI);
    // La période reste celle du calendrier du contrat (01-03-2028, date prévue à échoir), la ligne gardant ses propres dates.
    assert.deepEqual(resume(dernierJour), [['2028-03-01', '2028-03-14', '2028-03-01', 1, [['D', '2028-03-14', '2028-03-14', 1, false]]]]);
  });

  // Écarte : une ligne retirée comptée (jours négatifs, période vide, horizon repoussé à sa date, « sans fin connue ») ; un
  // contrat sans ligne facturée doté d'une période ou d'un horizon.
  test('ligne retirée (date de fin la veille du début) : aucune période ni effet sur la fin du calcul ; contrat sans ligne facturée : aucune période, aucun horizon', () => {
    const e = calculerEcheancier(contrat(), [
      ligne({ id: 'A', periodePrix: 'MOIS', prixUnitaireHt: 30, dateFin: '2027-04-30' }),
      ligne({ id: 'R', ordre: 1, periodePrix: 'MOIS', prixUnitaireHt: 30, dateDebut: '2027-09-01', dateFin: '2027-08-31' }),
    ], AUJOURDHUI);
    assert.deepEqual(resume(e), [
      ['2027-03-15', '2027-03-31', '2027-03-15', 16.45, [['A', '2027-03-15', '2027-03-31', 16.45, false]]],
      ['2027-04-01', '2027-04-30', '2027-04-01', 30, [['A', '2027-04-01', '2027-04-30', 30, false]]],
    ]);
    assert.equal(e.calculeJusquAu, '2027-04-30');
    for (const lignes of [[], [ligne({ dateDebut: '2027-03-15', dateFin: '2027-03-14' })]]) {
      assert.deepEqual(calculerEcheancier(contrat(), lignes, AUJOURDHUI), { finEngagement: null, finFacturation: null, calculeJusquAu: null, sansFinConnue: false, periodes: [] });
    }
  });

  // Choix d'affichage du cadrage. Écarte : 11 ou 13 mois au lieu de 12 ; la fin du mois sans la période qui le contient
  // (trimestriel jusqu'au 31-05-2028) ; un horizon compté depuis le jour même plutôt que la fin du mois ; un horizon compté depuis
  // le jour, même quand le contrat commence plus tard (aucune période pour un contrat qui commence le 15-09-2028) ; une ligne à
  // date de fin lointaine non coupée à l'horizon quand une autre court sans fin.
  test('sans fin connue : calculé jusqu’à la fin de la période qui contient la fin du douzième mois civil après le mois du jour, ou de la date de début si elle est plus tardive', () => {
    const horizon = (champs, aujourdhui, lignes = [ligne({ dateFin: null })]) => calculerEcheancier(contrat(champs), lignes, aujourdhui).calculeJusquAu;
    assert.equal(horizon({ periodiciteFacturationMois: 1 }, '2027-05-10'), '2028-05-31');
    assert.equal(horizon({ periodiciteFacturationMois: 3 }, '2027-05-10'), '2028-06-30');
    assert.equal(horizon({ periodiciteFacturationMois: 6 }, '2027-05-10'), '2028-06-30');
    assert.equal(horizon({ periodiciteFacturationMois: 12 }, '2027-05-10'), '2028-12-31');
    assert.equal(horizon({ periodiciteFacturationMois: 3 }, '2027-11-15'), '2028-12-31');
    assert.equal(horizon({ periodiciteFacturationMois: 1 }, '2027-12-31'), '2028-12-31');
    assert.equal(horizon({ periodiciteFacturationMois: 6 }, '2027-07-01'), '2028-12-31');
    // Contrat qui commence après le jour : compté depuis sa date de début (septembre 2028 + 12 mois).
    const futur = calculerEcheancier(contrat({ dateDebut: '2028-09-15' }), [ligne({ dateDebut: '2028-09-15', dateFin: null, periodePrix: 'MOIS', prixUnitaireHt: 30 })], '2027-05-10');
    assert.deepEqual([futur.calculeJusquAu, futur.sansFinConnue, futur.periodes.length, futur.periodes[0].debut, futur.periodes[0].totalHt], ['2029-09-30', true, 13, '2028-09-15', 16]);
    // Contrat commencé avant le jour : compté depuis le mois du jour, les périodes partant du début du contrat.
    const passe = calculerEcheancier(contrat({ dateDebut: '2026-01-01' }), [ligne({ dateDebut: '2026-01-01', dateFin: null, periodePrix: 'MOIS', prixUnitaireHt: 30 })], '2027-05-10');
    assert.deepEqual([passe.calculeJusquAu, passe.periodes.length, passe.periodes[0].debut], ['2028-05-31', 29, '2026-01-01']);
    // Une ligne close bien plus tard est coupée à l'horizon ; une ligne sans fin à prix annuel ne rattrape pas à l'horizon (elle continue).
    const mixte = calculerEcheancier(contrat({ periodiciteFacturationMois: 3 }), [ligne({ id: 'A', dateFin: null }), ligne({ id: 'B', ordre: 1, periodePrix: 'MOIS', prixUnitaireHt: 30, dateFin: '2035-12-31' })], '2027-05-10');
    assert.deepEqual(resume(mixte).at(-1), ['2028-04-01', '2028-06-30', '2028-04-01', 340, [['A', '2028-04-01', '2028-06-30', 250, false], ['B', '2028-04-01', '2028-06-30', 90, false]]]);
    // Sans fin connue, 2027 rattrape bien au 31 décembre (253,42 €) : l'année civile est entière dans le calcul.
    assert.deepEqual(montantsDe(mixte, 'A'), [46.58, 250, 250, 253.42, 250, 250]);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Plusieurs lignes, ligne ajoutée en cours de période, période sans ligne.
  // --------------------------------------------------------------------------------------------------------------------

  // Écarte : un cumul de rattrapage commun aux lignes d'une même année (décembre de la ligne à 600 € faussé) ; un total de période
  // arrondi sur la somme exacte (68,25 € au lieu de 68,26 €, deux lignes à 34,125 €) ; des lignes dans l'ordre reçu et non par
  // leur ordre ; le taux d'une ligne pris pour celui d'une autre.
  test('plusieurs lignes à prix, quantités et taux différents : chaque ligne arrondie seule et rattrapant son propre total, total de la période égal à la somme des lignes, lignes dans leur ordre', () => {
    const e = calculerEcheancier(contrat(), [
      ligne({ id: 'L1', ordre: 1, designation: 'Supervision', prixUnitaireHt: 600, tauxTva: 10 }),
      ligne({ id: 'L0', ordre: 0, designation: 'Abonnement', prixUnitaireHt: 1000, tauxTva: 20 }),
    ], AUJOURDHUI);
    assert.deepEqual(e.periodes.map((p) => p.lignes.map((l) => [l.ordre, l.designation, l.tauxTva, l.montantHt])), [
      [[0, 'Abonnement', 20, 46.58], [1, 'Supervision', 10, 27.95]],
      ...Array(8).fill([[0, 'Abonnement', 20, 83.33], [1, 'Supervision', 10, 50]]),
      [[0, 'Abonnement', 20, 86.78], [1, 'Supervision', 10, 52.05]],
    ]);
    assert.deepEqual(e.periodes.map((p) => p.totalHt), [74.53, ...Array(8).fill(133.33), 138.83]);
    assert.deepEqual([somme(montantsDe(e, 'L0')), somme(montantsDe(e, 'L1'))], [800, 480]);
    const demi = calculerEcheancier(contrat({ dateDebut: '2027-04-16' }), [
      ligne({ id: 'A', quantite: 1.5, prixUnitaireHt: 45.5, periodePrix: 'MOIS', tauxTva: 20, dateDebut: '2027-04-16', dateFin: '2027-04-30' }),
      ligne({ id: 'B', ordre: 1, quantite: 1.5, prixUnitaireHt: 45.5, periodePrix: 'MOIS', tauxTva: 5.5, dateDebut: '2027-04-16', dateFin: '2027-04-30' }),
    ], AUJOURDHUI);
    assert.deepEqual(resume(demi), [['2027-04-16', '2027-04-30', '2027-04-16', 68.26, [['A', '2027-04-16', '2027-04-30', 34.13, false], ['B', '2027-04-16', '2027-04-30', 34.13, false]]]]);
  });

  // Question 11 « A ». Écarte : une ligne ajoutée en cours de période facturée sur toute la période (T2 : 30,00 €) ; un prorata
  // pris sur les jours de la période (T3 : 41/92 de 30 €, 13,37 € au lieu de 13,23 € ; au T2, 46/91 de 30 € donne aussi 15,16 €,
  // d'où le T3) ; une ligne close en cours de période facturée jusqu'à la fin du trimestre (T3 : 30,00 €) ; des dates de la ligne
  // remplacées par celles de la période ; une période échue datée de la fin de la ligne plutôt que de la période.
  test('ligne ajoutée en cours de période : prorata de ses jours dans la période, ses propres dates dans le détail (question 11 « A »)', () => {
    const e = calculerEcheancier(contrat({ periodiciteFacturationMois: 3, dateDebut: '2027-04-01', terme: 'ECHU' }), [
      ligne({ id: 'A', periodePrix: 'MOIS', prixUnitaireHt: 30, dateDebut: '2027-04-01', dateFin: '2027-09-30' }),
      ligne({ id: 'B', ordre: 1, periodePrix: 'MOIS', prixUnitaireHt: 10, dateDebut: '2027-05-16', dateFin: '2027-08-10' }),
    ], AUJOURDHUI);
    assert.deepEqual(resume(e), [
      ['2027-04-01', '2027-06-30', '2027-06-30', 105.16, [['A', '2027-04-01', '2027-06-30', 90, false], ['B', '2027-05-16', '2027-06-30', 15.16, false]]],
      ['2027-07-01', '2027-09-30', '2027-09-30', 103.23, [['A', '2027-07-01', '2027-09-30', 90, false], ['B', '2027-07-01', '2027-08-10', 13.23, false]]],
    ]);
  });

  // Écarte : une période vide gardée (total 0,00 €) entre deux lignes ; un échéancier coupé au premier trou.
  test('une période civile sans aucune ligne en cours n’apparaît pas ; la suivante reprend', () => {
    const e = calculerEcheancier(contrat({ periodiciteFacturationMois: 3, dateDebut: '2027-01-01' }), [
      ligne({ id: 'A', periodePrix: 'MOIS', prixUnitaireHt: 30, dateDebut: '2027-01-01', dateFin: '2027-03-31' }),
      ligne({ id: 'B', ordre: 1, periodePrix: 'MOIS', prixUnitaireHt: 30, dateDebut: '2027-07-01', dateFin: '2027-09-30' }),
    ], AUJOURDHUI);
    assert.deepEqual(e.periodes.map((p) => [p.debut, p.fin, p.totalHt]), [['2027-01-01', '2027-03-31', 90], ['2027-07-01', '2027-09-30', 90]]);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Statut du contrat, plafond.
  // --------------------------------------------------------------------------------------------------------------------

  // Choix du cadrage (contrat annulé : aucun échéancier ; passation, « un contrat ANNULE garde ses lignes ouvertes, que
  // l'échéancier devra ignorer »). Écarte : un contrat annulé facturé ; un contrat terminé dont l'échéancier serait vidé (il
  // montre ce qui a été prévu jusqu'à sa clôture).
  test('contrat annulé : aucune période (ses lignes ouvertes ignorées), fin d’engagement rappelée ; contrat terminé : échéancier calculé comme actif', () => {
    const c = { dureeEngagementMois: 12, reconductionTacite: false };
    const lignes = [ligne({ dateFin: null }), ligne({ id: 'L1', ordre: 1, dateFin: '2027-12-31' })];
    assert.deepEqual(calculerEcheancier(contrat({ ...c, statut: 'ANNULE' }), lignes, AUJOURDHUI), { finEngagement: '2028-03-14', finFacturation: '2028-03-14', calculeJusquAu: null, sansFinConnue: false, periodes: [] });
    const lignesCloses = [ligne({ dateFin: '2027-06-30' })];
    assert.deepEqual(calculerEcheancier(contrat({ statut: 'TERMINE' }), lignesCloses, AUJOURDHUI), calculerEcheancier(contrat({ statut: 'ACTIF' }), lignesCloses, AUJOURDHUI));
    assert.equal(calculerEcheancier(contrat({ statut: 'TERMINE' }), lignesCloses, AUJOURDHUI).periodes.length, 4);
  });

  // Plafond `PLAFOND_MONTANT` (#713 N1 ; audit des montants de #712 : chaque montant d'échéance borné). Écarte : un plafond
  // exclusif (9 999 999 999,99 € refusé) ; un plafond absent sur le montant d'une ligne (10 009 999 999,98 € rendu) ou sur le total
  // de la période (deux lignes au plafond, 19 999 999 999,98 €) ; un calcul en flottants (10 000 000 000,00 €).
  test('plafond : un montant de ligne ou un total de période au-delà de 9 999 999 999,99 € est refusé (EcheancierHorsLimites), le plafond lui-même admis au centime', () => {
    const plafond = (champs) => ligne({ periodePrix: 'MOIS', prixUnitaireHt: '9999999999.99', dateDebut: '2027-01-01', dateFin: '2027-01-31', ...champs });
    const c = contrat({ dateDebut: '2027-01-01' });
    assert.deepEqual(resume(calculerEcheancier(c, [plafond()], AUJOURDHUI)), [['2027-01-01', '2027-01-31', '2027-01-01', 9999999999.99, [['L0', '2027-01-01', '2027-01-31', 9999999999.99, false]]]]);
    const refus = (e) => e instanceof EcheancierHorsLimites && e.message === MESSAGE_PLAFOND;
    assert.throws(() => calculerEcheancier(c, [plafond({ quantite: '1.001' })], AUJOURDHUI), refus, 'montant de la ligne au-delà du plafond');
    assert.throws(() => calculerEcheancier(c, [plafond(), plafond({ id: 'L1', ordre: 1 })], AUJOURDHUI), refus, 'total de la période au-delà du plafond');
    // Le montant d'une ligne est borné seul, et non par le seul total : 2 × 5 000 000 000,00 € en mars (10 000 000 000,00 €) à côté
    // du rattrapage négatif d'une autre ligne (−3,88 €, cas limite plus bas) : total de 9 999 999 996,12 €, sous le plafond, refusé
    // quand même.
    const depasse = [
      ligne({ id: 'A', quantite: 2, prixUnitaireHt: '5000000000', periodePrix: 'MOIS', dateDebut: '2027-03-01', dateFin: '2027-03-31' }),
      ligne({ id: 'B', ordre: 1, dateDebut: '2027-02-01', dateFin: '2027-03-01' }),
    ];
    assert.throws(() => calculerEcheancier(contrat({ dateDebut: '2027-02-01' }), depasse, AUJOURDHUI), refus, 'ligne au-delà du plafond, total en deçà');
    // 12 × 9 999 999 999,99 € par an facturés chaque mois de 2027 : 9 999 999 999,99 € par mois, décembre compris (rattrapage nul).
    assert.deepEqual(montantsDe(calculerEcheancier(c, [ligne({ quantite: 12, prixUnitaireHt: '9999999999.99', dateDebut: '2027-01-01', dateFin: '2027-12-31' })], AUJOURDHUI)), Array(12).fill(9999999999.99));
    // Quantité au millième d'un prix au centime : 0,001 × 0,01 € = 0,00 € (ligne gardée, montant nul).
    assert.deepEqual(montantsDe(calculerEcheancier(c, [ligne({ quantite: 0.001, prixUnitaireHt: 0.01, periodePrix: 'MOIS', dateDebut: '2027-01-01', dateFin: '2027-01-31' })], AUJOURDHUI)), [0]);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Dernier jour facturé (question 4 « C ») et arrondi commun.
  // --------------------------------------------------------------------------------------------------------------------

  // Écarte : la date de fin de la ligne la plus tardive retenue malgré la fin d'un engagement sans reconduction (3a) ; une ligne
  // retirée ou entièrement hors de l'engagement prise pour la dernière ; la première date de fin au lieu de la dernière ; une
  // ligne ouverte avec reconduction lue comme close.
  test('dernier jour facturé (réponse 4 « C ») : date de fin la plus tardive des lignes, bornée par la fin d’un engagement sans reconduction ; lignes retirées ou hors engagement ignorées', () => {
    const avec = contrat({ dureeEngagementMois: 12, reconductionTacite: true });
    const sans = contrat({ dureeEngagementMois: 12, reconductionTacite: false });
    const l = (dateDebut, dateFin) => ({ dateDebut, dateFin });
    assert.equal(dernierJourFacture(avec, []), '');
    assert.equal(dernierJourFacture(avec, [l('2027-03-15', '2027-06-30'), l('2027-04-01', '2027-12-31'), l('2027-05-01', '2027-09-30')]), '2027-12-31');
    assert.equal(dernierJourFacture(avec, [l('2027-03-15', '2027-06-30'), l('2027-03-15', null)]), null, 'ligne ouverte, reconduction : sans fin connue');
    assert.equal(dernierJourFacture(sans, [l('2027-03-15', null)]), '2028-03-14', 'ligne ouverte sans reconduction : fin de l’engagement');
    assert.equal(dernierJourFacture(sans, [l('2027-03-15', '2029-12-31')]), '2028-03-14', 'ligne close après l’engagement');
    assert.equal(dernierJourFacture(sans, [l('2027-03-15', '2027-08-31'), l('2028-04-01', '2029-12-31')]), '2027-08-31', 'ligne commencée après l’engagement ignorée');
    assert.equal(dernierJourFacture(avec, [l('2027-03-15', '2027-08-31'), l('2028-09-01', '2028-08-31')]), '2027-08-31', 'ligne retirée ignorée');
    assert.equal(dernierJourFacture(avec, [l('2028-09-01', '2028-08-31')]), '', 'seule une ligne retirée');
    assert.deepEqual(intervalleFactureLigne(sans, l('2027-04-01', null)), { debut: '2027-04-01', fin: '2028-03-14' });
    assert.deepEqual(intervalleFactureLigne(avec, l('2027-04-01', null)), { debut: '2027-04-01', fin: null });
    assert.deepEqual(intervalleFactureLigne(contrat(), l('2027-01-01', '2027-02-28')), { debut: '2027-03-15', fin: '2027-02-28' }, 'commencée avant le contrat (posée en base) : aucun jour');
    assert.deepEqual(intervalleFactureLigne(contrat(), l(new Date('2027-04-01T00:00:00.000Z'), new Date('2027-04-30T00:00:00.000Z'))), { debut: '2027-04-01', fin: '2027-04-30' }, 'dates-seules lues telles quelles');
  });

  // Écarte : l'arrondi au pair (0,5 centime à 0 ; 2,5 centimes à 2) ; la troncature (34,125 € à 34,12 €) ; l'arrondi par excès
  // (83,333… € à 83,34 €) ; un passage par les flottants (1,005 × 1 € = 1,00 € en flottant) ; une fraction négative ou nulle
  // admise.
  test('arrondi d’une part de ligne (centimesProrataLigne) : quantité × prix × fraction exacte, un seul arrondi, moitié vers le haut, en centimes', () => {
    assert.equal(centimesProrataLigne('7', '10', 17n, 31n), 3839n);
    assert.equal(centimesProrataLigne('1.5', '45.50', 15n, 30n), 3413n);
    assert.equal(centimesProrataLigne('1', '1000', 1n, 12n), 8333n);
    assert.equal(centimesProrataLigne('1', '0.01', 1n, 2n), 1n);
    assert.equal(centimesProrataLigne('1', '0.05', 1n, 2n), 3n);
    assert.equal(centimesProrataLigne('1.005', '1', 1n, 1n), 101n);
    assert.equal(centimesProrataLigne('0.001', '0.01', 1n, 1n), 0n);
    assert.equal(centimesProrataLigne('3', '1000', 3n, 12n), 75000n);
    assert.equal(centimesProrataLigne('1', '1000', 0n, 365n), 0n);
    assert.throws(() => centimesProrataLigne('1', '1000', -1n, 365n), /Fraction de période invalide/);
    assert.throws(() => centimesProrataLigne('1', '1000', 1n, 0n), /Fraction de période invalide/);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Borne de sûreté du calcul (audit des montants de #718, R1).
  // --------------------------------------------------------------------------------------------------------------------

  // Une date de fin au 31-12-9999 (admise par la clôture d'une ligne, sans borne haute, et qui ne se corrige plus) ne doit ni
  // bloquer le serveur ni rendre un échéancier démesuré. Écarte : une boucle sans fin (le lendemain du 31-12-9999 s'écrit
  // « +010000-01-01 » et se classe avant toute date AAAA-MM-JJ) ; un échéancier de 95 700 périodes rendu ; une borne exclusive ou
  // décalée d'une période (1 200 périodes admises, 1 201 refusées) ; un contrat de l'année 9999 refusé ou mal calculé (800,00 € :
  // 292 jours sur 365). Les calculs tournent dans un processus à part, borné à 60 s : une boucle sans fin fait échouer ce test au
  // lieu de bloquer toute la suite.
  test('borne de sûreté : 1 200 périodes au plus (cent ans de facturation mensuelle) ; une ligne close au 31-12-9999 est refusée (EcheancierHorsLimites) sans bloquer le calcul ; un contrat de l’année 9999 se calcule', () => {
    const module = new URL('../dist/src/domaines/contratsRecurrents/echeancier.js', import.meta.url).href;
    const script = `
      const m = await import(${JSON.stringify(module)});
      const { calculerEcheancier, EcheancierHorsLimites } = m.default ?? m;
      const c = (x = {}) => ({ statut: 'ACTIF', dateDebut: '2027-01-01', periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, reconductionTacite: null, ...x });
      const l = (x = {}) => ({ id: 'L0', ordre: 0, designation: 'A', quantite: 1, prixUnitaireHt: 30, periodePrix: 'MOIS', tauxTva: 20, dateDebut: '2027-01-01', dateFin: '2126-12-31', ...x });
      const essai = (contrat, lignes) => {
        try {
          const e = calculerEcheancier(contrat, lignes, '2027-05-10');
          const bornes = (p) => [p.debut, p.fin, p.dateFacturationPrevue, p.totalHt];
          return { periodes: e.periodes.length, premiere: bornes(e.periodes[0]), derniere: bornes(e.periodes.at(-1)), calculeJusquAu: e.calculeJusquAu };
        } catch (erreur) {
          return { refus: erreur instanceof EcheancierHorsLimites, message: erreur.message };
        }
      };
      console.log(JSON.stringify({
        cent: essai(c(), [l()]),
        centUn: essai(c(), [l({ dateFin: '2127-01-31' })]),
        mensuel9999: essai(c(), [l({ dateFin: '9999-12-31' })]),
        annuel9999: essai(c({ periodiciteFacturationMois: 12 }), [l({ periodePrix: 'AN', prixUnitaireHt: 1000, dateFin: '9999-12-31' })]),
        annee9999: essai(c({ dateDebut: '9999-03-15', periodiciteFacturationMois: 12 }), [l({ periodePrix: 'AN', prixUnitaireHt: 1000, dateDebut: '9999-03-15', dateFin: '9999-12-31' })]),
        decembre9999: essai(c({ dateDebut: '9999-12-01', terme: 'ECHU' }), [l({ dateDebut: '9999-12-01', dateFin: '9999-12-31' })]),
      }));
    `;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.error, undefined, `le calcul doit finir en moins de 60 s : ${r.error?.message}`);
    assert.equal(r.status, 0, r.stderr);
    const refus = { refus: true, message: 'Échéancier trop long : plus de 1 200 périodes à calculer.' };
    assert.deepEqual(JSON.parse(r.stdout), {
      cent: { periodes: 1200, premiere: ['2027-01-01', '2027-01-31', '2027-01-01', 30], derniere: ['2126-12-01', '2126-12-31', '2126-12-01', 30], calculeJusquAu: '2126-12-31' },
      centUn: refus,
      mensuel9999: refus,
      annuel9999: refus,
      annee9999: { periodes: 1, premiere: ['9999-03-15', '9999-12-31', '9999-03-15', 800], derniere: ['9999-03-15', '9999-12-31', '9999-03-15', 800], calculeJusquAu: '9999-12-31' },
      decembre9999: { periodes: 1, premiere: ['9999-12-01', '9999-12-31', '9999-12-31', 30], derniere: ['9999-12-01', '9999-12-31', '9999-12-31', 30], calculeJusquAu: '9999-12-31' },
    });
  });

  // Audit des droits et de la sécurité de #718 (R1 ; tests proposés, adaptés au correctif combiné avec la borne de 1 200 périodes
  // de l'audit des montants) : une date-seule s'arrête au 31-12-9999 (`dateIsoStricte` n'admet pas d'année à cinq chiffres), et le
  // lendemain s'écrit « +010000-01-01 », classé avant toute date. Le calendrier s'arrête donc au 31-12-9999 : dernière période et
  // dernier mois d'une somme mensuelle sans lendemain calculé, horizon « sans fin connue » et fin d'engagement au-delà de l'an 9999
  // bornés à cette date. Les calculs tournent dans un processus à part, borné à 30 s : une boucle sans fin fait échouer le test au
  // lieu de le bloquer. Montants : décembre 9999 du 01 au 30, 30/31 de 30 € = 29,03 € (écarte un mois entier, 30,00 €) ; T4 9999 à
  // 1 000 € par an, 250,00 € (écarte un rattrapage faussé par un lendemain hors calendrier). Écarte aussi : la boucle des périodes
  // qui repart après le 31-12-9999 (refus « trop long » au lieu de 12 périodes) ; la somme mensuelle qui ne s'arrête pas (boucle ou
  // montant faux) ; un horizon au-delà de l'an 9999 (« +010000-… ») ; une fin d'engagement écrite « +010002-12 » (ligne jamais
  // facturée) ; une borne d'un jour trop tôt (fin d'engagement au 30-12-9999 pour un anniversaire en l'an 10000) ; une borne qui
  // s'appliquerait dès l'an 9999 (horizon au 31-12-9999 au lieu du 31-05-9999 pour un douzième mois en mai 9999).
  test('calendrier borné au 31-12-9999 : contrat et lignes de l’an 9999, ligne ouverte dont l’horizon dépasserait l’an 9999, fin d’engagement au-delà de l’an 9999 bornée au 31-12-9999 ; calcul fini', () => {
    const module = new URL('../dist/src/domaines/contratsRecurrents/echeancier.js', import.meta.url).href;
    const cas = [
      // [nom, contrat, ligne, jour, attendu : [périodes, horizon, sans fin connue, fin d'engagement, fin de facturation, dernière période [début, fin, total HT]]]
      ['mensuel, 30 € par mois du 01-01-9999 au 30-12-9999', { dateDebut: '9999-01-01' },
        { periodePrix: 'MOIS', prixUnitaireHt: 30, dateDebut: '9999-01-01', dateFin: '9999-12-30' }, AUJOURDHUI, [12, '9999-12-30', false, null, null, ['9999-12-01', '9999-12-30', 29.03]]],
      ['mensuel, 30 € par mois du 01-01-9999 au 31-12-9999', { dateDebut: '9999-01-01' },
        { periodePrix: 'MOIS', prixUnitaireHt: 30, dateDebut: '9999-01-01', dateFin: '9999-12-31' }, AUJOURDHUI, [12, '9999-12-31', false, null, null, ['9999-12-01', '9999-12-31', 30]]],
      ['trimestriel, 1 000 € par an du 01-01-9999 au 31-12-9999', { dateDebut: '9999-01-01', periodiciteFacturationMois: 3 },
        { dateDebut: '9999-01-01', dateFin: '9999-12-31' }, AUJOURDHUI, [4, '9999-12-31', false, null, null, ['9999-10-01', '9999-12-31', 250]]],
      ['mensuel, ligne ouverte sur un contrat du 01-06-9999 (douzième mois suivant en l’an 10000)', { dateDebut: '9999-06-01' },
        { periodePrix: 'MOIS', prixUnitaireHt: 30, dateDebut: '9999-06-01', dateFin: null }, AUJOURDHUI, [7, '9999-12-31', true, null, null, ['9999-12-01', '9999-12-31', 30]]],
      ['mensuel, ligne ouverte depuis le 01-01-9998, jour du 10-05-9999 (douzième mois suivant en l’an 10000)', { dateDebut: '9998-01-01' },
        { periodePrix: 'MOIS', prixUnitaireHt: 30, dateDebut: '9998-01-01', dateFin: null }, '9999-05-10', [24, '9999-12-31', true, null, null, ['9999-12-01', '9999-12-31', 30]]],
      ['mensuel, ligne ouverte depuis le 01-01-9998, jour du 10-05-9998 (douzième mois suivant en mai 9999, sans borne)', { dateDebut: '9998-01-01' },
        { periodePrix: 'MOIS', prixUnitaireHt: 30, dateDebut: '9998-01-01', dateFin: null }, '9998-05-10', [17, '9999-05-31', true, null, null, ['9999-05-01', '9999-05-31', 30]]],
      ['annuel, ligne ouverte depuis le 01-01-9998, jour du 01-02-9998 (douzième mois suivant en 9999, sans borne)', { dateDebut: '9998-01-01', periodiciteFacturationMois: 12 },
        { periodePrix: 'MOIS', prixUnitaireHt: 30, dateDebut: '9998-01-01', dateFin: null }, '9998-02-01', [2, '9999-12-31', true, null, null, ['9999-01-01', '9999-12-31', 360]]],
      ['mensuel, engagement de 60 mois sans reconduction depuis le 01-01-9998 (anniversaire en l’an 10003), ligne ouverte', { dateDebut: '9998-01-01', dureeEngagementMois: 60, reconductionTacite: false },
        { periodePrix: 'MOIS', prixUnitaireHt: 30, dateDebut: '9998-01-01', dateFin: null }, AUJOURDHUI, [24, '9999-12-31', false, '9999-12-31', '9999-12-31', ['9999-12-01', '9999-12-31', 30]]],
    ];
    const script = `
      const m = await import(${JSON.stringify(module)});
      const { calculerEcheancier, finEngagement, dernierJourFacture } = m.default ?? m;
      const [cas] = JSON.parse(process.argv[1]);
      const resultats = cas.map(([, c, l, jour]) => {
        try {
          const e = calculerEcheancier(c, [l], jour); const d = e.periodes.at(-1);
          return [e.periodes.length, e.calculeJusquAu, e.sansFinConnue, e.finEngagement, e.finFacturation, d && [d.debut, d.fin, d.totalHt]];
        } catch (erreur) { return { erreur: erreur.message }; }
      });
      const engagement = [finEngagement('9998-01-01', 60), finEngagement('9995-01-01', 60), finEngagement('9994-12-31', 60), finEngagement('9995-01-31', 59), finEngagement('9999-12-31', 12)];
      const dernier = dernierJourFacture(cas[7][1], [{ dateDebut: '9998-01-01', dateFin: null }]);
      process.stdout.write(JSON.stringify({ resultats, engagement, dernier }));
    `;
    const entree = JSON.stringify([cas.map(([nom, c, l, jour]) => [nom, contrat(c), ligne(l), jour])]);
    const enfant = spawnSync(process.execPath, ['--input-type=module', '-e', script, entree], { encoding: 'utf8', timeout: 30_000, maxBuffer: 1 << 20 });
    assert.equal(enfant.signal, null, `calcul arrêté au bout de 30 s (boucle sans fin) : ${enfant.signal}`);
    assert.equal(enfant.status, 0, enfant.stderr);
    const { resultats, engagement, dernier } = JSON.parse(enfant.stdout);
    cas.forEach(([nom, , , , attendu], i) => assert.deepEqual(resultats[i], attendu, nom));
    // Fin d'engagement : bornée au 31-12-9999 quand l'anniversaire tombe en l'an 10000 ou après ; juste en deçà, la veille du jour.
    assert.deepEqual(engagement, ['9999-12-31', '9999-12-31', '9999-12-30', '9999-12-30', '9999-12-31']);
    // Dernier jour facturé (clôture, réponse 4 « C ») d'une ligne ouverte sur cet engagement : le 31-12-9999.
    assert.equal(dernier, '9999-12-31');
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Comparaison à la règle écrite à part.
  // --------------------------------------------------------------------------------------------------------------------

  // 600 contrats tirés au hasard (graine fixe) : début entre 2027 et 2029 (2028 bissextile, débuts au 29, 30, 31), chaque
  // périodicité, chaque terme, sans engagement ou de 12 à 60 mois, avec ou sans reconduction, une à trois lignes par mois ou par an,
  // quantité au millième, prix au centime, lignes retirées, ouvertes ou closes, commencées après la fin de l'engagement ; contrats
  // actifs, terminés et annulés ; jour de 2026 à 2030. Chaque échéancier est comparé en entier à `temoin`, qui applique la règle en
  // entiers exacts, écrite sans reprendre le code du lot. Écarte toute divergence hors des exemples (bloc civil, horizon,
  // rattrapage, ordre des lignes, dates prévues).
  test('calcul comparé, sur 600 contrats tirés au hasard, à la règle écrite à part (témoin en entiers exacts)', () => {
    let graine = 0x4b1a4;
    const hasard = () => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine / 2147483648; };
    const entre = (a, b) => a + Math.floor(hasard() * (b - a + 1));
    const choix = (liste) => liste[entre(0, liste.length - 1)];
    const comptes = { periodes: 0, rattrapages: 0, sansFin: 0, annules: 0, vides: 0 };
    for (let n = 0; n < 600; n += 1) {
      // Un début sur trois tombe un 29, un 30 ou un 31 (ramené au dernier jour d'un mois plus court).
      const [an, mois] = [entre(2027, 2029), entre(1, 12)];
      const debut = hasard() < 0.3 ? `${an}-${pad(mois)}-${pad(Math.min(choix([29, 30, 31]), joursMois(an, mois)))}` : plusJours('2027-01-01', entre(0, 1094));
      const engagement = choix([null, null, 12, 18, 24, 36, 60]);
      const c = contrat({
        statut: hasard() < 0.05 ? 'ANNULE' : hasard() < 0.05 ? 'TERMINE' : 'ACTIF', dateDebut: debut, periodiciteFacturationMois: choix([1, 3, 6, 12]),
        terme: choix(['A_ECHOIR', 'ECHU']), dureeEngagementMois: engagement, reconductionTacite: engagement === null ? null : hasard() < 0.5,
      });
      const lignes = [];
      const nombre = entre(1, 3);
      for (let i = 0; i < nombre; i += 1) {
        const dateDebut = plusJours(debut, hasard() < 0.4 ? 0 : entre(0, 500));
        const tirage = hasard();
        const dateFin = tirage < 0.3 ? null : tirage < 0.4 ? plusJours(dateDebut, -1) : plusJours(dateDebut, entre(0, 900));
        lignes.push(ligne({
          id: `L${i}`, ordre: nombre - 1 - i, designation: `Ligne ${i}`, quantite: entre(1, 25000) / 1000, prixUnitaireHt: entre(0, 2_000_000) / 100,
          periodePrix: choix(['MOIS', 'AN']), tauxTva: choix([0, 5.5, 10, 20]), dateDebut, dateFin,
        }));
      }
      const aujourdhui = plusJours('2026-06-01', entre(0, 1700));
      const obtenu = calculerEcheancier(c, lignes, aujourdhui);
      const attendu = temoin(c, lignes, aujourdhui);
      assert.deepEqual(obtenu, attendu, `contrat ${n} : ${JSON.stringify({ c, lignes, aujourdhui })}`);
      comptes.periodes += obtenu.periodes.length;
      comptes.rattrapages += obtenu.periodes.reduce((s, p) => s + p.lignes.filter((l) => l.rattrapage).length, 0);
      comptes.sansFin += obtenu.sansFinConnue ? 1 : 0;
      comptes.annules += c.statut === 'ANNULE' ? 1 : 0;
      comptes.vides += obtenu.periodes.length === 0 ? 1 : 0;
    }
    // Le tirage couvre bien les cas : des milliers de périodes, des rattrapages, des contrats sans fin connue, annulés et vides.
    assert.ok(comptes.periodes > 3000 && comptes.rattrapages > 300 && comptes.sansFin > 100 && comptes.annules > 10 && comptes.vides > 20, JSON.stringify(comptes));
  });
});
