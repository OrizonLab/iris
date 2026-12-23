// Lot (k) : calcul de l'échéancier de facturation prévisionnel d'un contrat récurrent, fonction pure, sans base. Fichier réécrit
// par le correctif des montants du registre et de l'échéancier (cadrage v2 du 05-12-2026, sections « Tests » et « Tableau pour
// Nelson ») ; il remplace les tests de K-1a-4 qui figeaient l'année comptée au jour et le rattrapage (N5 du contrôle de cohérence).
//
// Décision appliquée : ordre de travail de Nelson du 05-12-2026 à 13:51:13 UTC, « RÈGLE DES MONTANTS », mot pour mot :
//  - « L'année ne se compte plus au jour. » ;
//  - A (ABONNEMENT) : « Le prix de base d'une ligne est toujours mensuel. » ; « Une remise dépend de la périodicité de facturation
//    du contrat : trimestrielle, semestrielle, annuelle. Aucune remise en mensuel. » ; « Prix d'une période = prix mensuel × nombre
//    de mois × (1 − remise), arrondi une seule fois. » ; « Sur le contrat, le prix de la période reste modifiable à la main pour
//    tomber sur un prix rond. » ; « La remise ne s'applique qu'au terme « à échoir » (paiement d'avance), jamais à terme échu. » ;
//    « Toutes les périodes entières valent le même prix : plus de rattrapage d'arrondi, plus de facture de régularisation, plus
//    aucun montant négatif. » ; « La remise vaut pour les abonnements seulement, pas pour les contrats de maintenance. » ;
//  - B (MAINTENANCE) : « une période entière vaut toujours le même montant, quel que soit le nombre de jours, année bissextile ou
//    non. » ; « Sur une année entièrement couverte, le total fait pile le prix annuel et la dernière facture de l'année porte
//    l'écart, avec une mention de régularisation. Exemple à 1 000 € par an : onze mois à 83,33 €, le douzième à 83,37 €. » ;
//  - C (commun) : « Une période incomplète (début ou fin en cours de période) est au prorata des jours de cette période, jamais
//    des jours de l'année. Exemple : du 15 au 31 mars, 17 jours sur 31. » ; « Il ne doit plus exister de montant négatif. »
// Règles cibles du cadrage v2 (règles 1, 2, 7 et 9) ; celles marquées [Qn] suivent l'option recommandée de la question, retenue
// par Nelson le 06-12-2026 (« Q2 : A », « Q4: A », « Q6: B », « Q7: A », « Q8: A », « Q9: A ») : F = somme, mois par mois, des
// jours couverts sur les jours du mois [Q4] ; remise appliquée au prorata d'une période incomplète, ligne ajoutée ou close
// comprise [Q7] ; prix saisi à la main = prix d'une unité pour une période entière, × quantité, arrondi une fois [Q2, Q9] ; seule
// une année civile entièrement couverte est régularisée [Q8] ; montant négatif refusé, l'échéancier levant `EcheancierHorsLimites`
// (défense en profondeur), une dernière période à 0,00 € restant admise [Q6 ; Q6-N, « je suis ta recommandation pour
// l'admettre »] ; contrat remisable = abonnement, à échoir, trimestriel, semestriel ou annuel ; une ligne à prix annuel d'un
// abonnement déjà en base suit la règle de la maintenance à prix annuel, sans remise ni prix saisi (règle 9, données de test, N10).
// Décisions antérieures gardées (citées par le cadrage) : périodes civiles (28-11-2026, questions 2 « B » et 6 « C ») ; fin
// d'engagement (29-11-2026, 6 « A ») et de facturation (3a, 3b) ; terme (NK-04) ; montant d'une ligne arrondi au centime le plus
// proche, demi au-dessus, d'un seul tenant, quantité comprise (« 9. A » du 28-11-2026, « 5. A » du 29-11-2026) ; régularisation
// sur l'année civile (confirmation du 28-11-2026 à 17:10:22 UTC) ; choix du cadrage K-1a-4 (contrat annulé, horizon, plafond).
//
// Montants (classés C) : chaque attendu est écrit en dur, recalculé à part en fractions exactes (outil Python hors du dépôt), et
// choisi pour qu'une autre lecture plausible de la règle donne un autre résultat ; le commentaire « Écarte » de chaque test nomme
// ces lectures et leur résultat. Le dernier test compare 600 contrats tirés au hasard à la règle écrite à part (témoin `temoin`),
// en entiers exacts, sans reprendre le code du lot.
//
// Fonctions compilées importées directement (`dist/src/…`), comme perimetre-sans-porteur. Les routes (droits, refus, fiche, 422)
// sont éprouvées sur PostgreSQL par contrats-recurrents-echeancier.test.mjs et contrats-recurrents-remises.test.mjs.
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

// Contrat et ligne de départ (tous les champs lus par le calcul) ; chaque test écrit ce qui compte pour lui. Par défaut : contrat
// de MAINTENANCE mensuel à échoir du 15-03-2027, ligne à 1 000 € par an jusqu'au 31-12-2027.
const contrat = (champs = {}) => ({
  statut: 'ACTIF', type: 'MAINTENANCE', tauxRemise: null, dateDebut: '2027-03-15', periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
  dureeEngagementMois: null, reconductionTacite: null, ...champs,
});
const abonnement = (champs = {}) => contrat({ type: 'ABONNEMENT', ...champs });
const ligne = (champs = {}) => ({
  id: 'L0', ordre: 0, designation: 'Maintenance', quantite: 1, prixUnitaireHt: 1000, periodePrix: 'AN', prixPeriodeHt: null, tauxTva: 20,
  dateDebut: '2027-03-15', dateFin: '2027-12-31', ...champs,
});
const mensuelle = (champs = {}) => ligne({ designation: 'Abonnement', periodePrix: 'MOIS', prixUnitaireHt: 100, ...champs });
// Échéancier réduit à ce qui se compare : une période = [début, fin, date prévue, total HT, lignes], une ligne = [id, début, fin,
// montant HT, régularisation].
const resume = (e) => e.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue, p.totalHt, p.lignes.map((l) => [l.ligneId, l.debut, l.fin, l.montantHt, l.regularisation])]);
const montantsDe = (e, id = 'L0') => e.periodes.flatMap((p) => p.lignes.filter((l) => l.ligneId === id).map((l) => l.montantHt));
// [montant de base HT, remise HT, montant HT] de chaque période d'une ligne (en vue de K-1b, N7).
const basesDe = (e, id = 'L0') => e.periodes.flatMap((p) => p.lignes.filter((l) => l.ligneId === id).map((l) => [l.montantBaseHt, l.remiseHt, l.montantHt]));
const regularisationsDe = (e, id = 'L0') => e.periodes.flatMap((p) => p.lignes.filter((l) => l.ligneId === id).map((l) => l.regularisation));
// Somme en centimes entiers (aucun flottant cumulé).
const somme = (montants) => montants.reduce((s, m) => s + Math.round(m * 100), 0) / 100;
const AUJOURDHUI = '2027-05-10';
const CLES_LIGNE_ECHEANCE = ['debut', 'designation', 'fin', 'ligneId', 'montantBaseHt', 'montantHt', 'ordre', 'regularisation', 'remiseHt', 'tauxTva'];
// Valeur Decimal de Prisma (toFixed), telle que la route la passe.
const decimal = (texte) => ({ toFixed: (n) => Number(texte).toFixed(n), toString: () => texte });
const negatif = (e) => e instanceof EcheancierHorsLimites;

// --- Témoin : la règle écrite à part, en entiers exacts (centimes en BigInt, fractions exactes) ---
const pad = (n) => String(n).padStart(2, '0');
const versDate = (j) => new Date(`${j}T00:00:00.000Z`);
const plusJours = (j, n) => new Date(versDate(j).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const joursMois = (a, m) => new Date(Date.UTC(a, m, 0)).getUTCDate();
const dernierDuMois = (a, m) => `${a}-${pad(m)}-${pad(joursMois(a, m))}`;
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
// Taux en points de base (deux décimales) : 3,33 % → 333.
const pointsDe = (t) => BigInt(Math.round(Number(String(t)) * 100));
// F d'un intervalle : somme exacte, mois par mois, des jours couverts sur les jours du mois.
const fractionMois = (d, f) => {
  let num = 0n; let den = 1n; let j = d;
  while (j <= f) {
    const a = Number(j.slice(0, 4)); const m = Number(j.slice(5, 7));
    const fin = dernierDuMois(a, m) < f ? dernierDuMois(a, m) : f;
    const jm = BigInt(joursMois(a, m));
    num = num * jm + BigInt(Math.round((versDate(fin) - versDate(j)) / 86_400_000) + 1) * den; den *= jm;
    j = plusJours(fin, 1);
  }
  return [num, den];
};
function temoin(c, lignes, aujourdhui) {
  const finEng = finEngagementTemoin(jourSeul(c.dateDebut), c.dureeEngagementMois);
  // Lot K-3a-2a (réponse de Nelson du 22-12-2026, « Oui, la date d'effet arrête tout ») : la date d'effet d'une résiliation
  // notée, dernier jour du service inclus, borne aussi la facturation ; la plus proche des deux bornes l'emporte.
  const finResiliation = c.resiliationEffetLe ? jourSeul(c.resiliationEffetLe) : null;
  const bornes = [c.reconductionTacite === false ? finEng : null, finResiliation].filter((b) => b !== null).sort();
  const finFacturation = bornes.length ? bornes[0] : null;
  const vide = { finEngagement: finEng, finFacturation, finResiliation, calculeJusquAu: null, sansFinConnue: false, periodes: [] };
  if (c.statut === 'ANNULE') return vide;
  const debutContrat = jourSeul(c.dateDebut);
  const p = c.periodiciteFacturationMois;
  const remisable = c.type === 'ABONNEMENT' && c.terme === 'A_ECHOIR' && [3, 6, 12].includes(p);
  const points = remisable && c.tauxRemise !== null && c.tauxRemise !== undefined ? pointsDe(c.tauxRemise) : 0n;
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
      const [fn, fd] = fractionMois(s, e);
      const q = milliemes(l.quantite); const pu = centimesDe(l.prixUnitaireHt);
      let centimes; let base; let regularisation = false;
      if (l.periodePrix === 'MOIS') {
        // q × pu × F ; contrat remisable : prix saisi × q × F / P, sinon q × pu × F × (1 − taux).
        base = arrondiCentimes(q * pu * fn, 1000n * fd);
        if (remisable && l.prixPeriodeHt !== null && l.prixPeriodeHt !== undefined) centimes = arrondiCentimes(q * centimesDe(l.prixPeriodeHt) * fn, 1000n * BigInt(p) * fd);
        else if (remisable) centimes = arrondiCentimes(q * pu * (10000n - points) * fn, 1000n * 10000n * fd);
        else centimes = base;
      } else {
        // Prix annuel A = q × pu (maintenance, ou ligne annuelle d'un abonnement déjà en base) : A × F / 12 ; la période qui finit
        // le 31-12 d'une année civile entièrement couverte (P < 12) vaut arrondi(A) moins les autres périodes de l'année.
        centimes = arrondiCentimes(q * pu * fn, 1000n * 12n * fd);
        const a = Number(s.slice(0, 4));
        const cle = `${l.id}|${a}`;
        const avant = dejaPrevus.get(cle) ?? 0n;
        const couverte = debut <= `${a}-01-01` && (fin === null || fin >= `${a}-12-31`);
        if (p < 12 && couverte && e === `${a}-12-31`) {
          const reste = arrondiCentimes(q * pu, 1000n) - avant;
          regularisation = reste !== centimes;
          centimes = reste;
        }
        dejaPrevus.set(cle, avant + centimes);
        base = centimes;
      }
      if (centimes < 0n) return { negatif: true };
      detail.push({
        ligneId: l.id, ordre: l.ordre, designation: l.designation, debut: s, fin: e, montantHt: Number(centimes) / 100,
        montantBaseHt: Number(base) / 100, remiseHt: Number(base - centimes) / 100, tauxTva: Number(String(l.tauxTva)), regularisation,
      });
    }
    if (detail.length) {
      const total = detail.reduce((t, x) => t + BigInt(Math.round(x.montantHt * 100)), 0n);
      periodes.push({ debut: debutPeriode, fin: finPeriode, dateFacturationPrevue: c.terme === 'A_ECHOIR' ? debutPeriode : finPeriode, lignes: detail, totalHt: Number(total) / 100 });
    }
    debutPeriode = plusJours(bloc.fin, 1);
  }
  return { finEngagement: finEng, finFacturation, finResiliation, calculeJusquAu: horizon, sansFinConnue, periodes };
}

describe('Correctif des montants des contrats récurrents (ordre de Nelson du 05-12-2026, cadrage v2) : calcul de l’échéancier, sans base', () => {
  // --------------------------------------------------------------------------------------------------------------------
  // Fin d'engagement (question 6 « A » du 29-11-2026, gardée).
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
    assert.equal(ajouterMoisUTC(new Date('2027-01-31T00:00:00.000Z'), 1).toISOString(), '2027-02-28T00:00:00.000Z');
    assert.equal(ajouterMoisUTC(new Date('2028-02-29T00:00:00.000Z'), 12).toISOString(), '2029-02-28T00:00:00.000Z');
    assert.equal(ajouterMoisUTC(new Date('2027-08-31T00:00:00.000Z'), 18).toISOString(), '2029-02-28T00:00:00.000Z');
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Abonnement : prix mensuel, remise par périodicité (règle A ; cadrage v2, règle 1 ; tableau, cas 1).
  // --------------------------------------------------------------------------------------------------------------------

  // Tableau pour Nelson, cas 1 : abonnement à 100 € par mois, remises 3, 5 et 10 % (exemple du message : 291,00 €, 570,00 €,
  // 1 080,00 €). Écarte : une remise appliquée en mensuel ; le taux trimestriel appliqué à chaque périodicité (582,00 € le semestre) ;
  // une remise ignorée (300,00 €, 600,00 €, 1 200,00 €) ; des périodes rattrapées en fin d'année (aucune régularisation) ; une année
  // bissextile qui changerait un prix (2028 identique à 2027) ; une remise nulle traitée comme absente ou l'inverse (0 % : 300,00 €).
  test('cas 1 : abonnement à 100 € par mois sur 2027 et 2028 : 100,00 € le mois (aucune remise en mensuel), 291,00 € le trimestre à 3 %, 570,00 € le semestre à 5 %, 1 080,00 € l’année à 10 % ; toutes les périodes entières égales, bissextile comprise, sans régularisation', () => {
    const cas = [[1, null, 100, 24], [3, 3, 291, 8], [6, 5, 570, 4], [12, 10, 1080, 2]];
    for (const [p, taux, prix, n] of cas) {
      const e = calculerEcheancier(abonnement({ dateDebut: '2027-01-01', periodiciteFacturationMois: p, tauxRemise: taux }), [mensuelle({ dateDebut: '2027-01-01', dateFin: '2028-12-31' })], AUJOURDHUI);
      assert.deepEqual(montantsDe(e), Array(n).fill(prix), `périodicité de ${p} mois`);
      assert.deepEqual(regularisationsDe(e), Array(n).fill(false), `périodicité de ${p} mois : aucune régularisation`);
      assert.deepEqual(basesDe(e), Array(n).fill([100 * p, Math.round((100 * p - prix) * 100) / 100, prix]), `périodicité de ${p} mois : base et remise`);
    }
    const zero = calculerEcheancier(abonnement({ dateDebut: '2027-01-01', periodiciteFacturationMois: 3, tauxRemise: 0 }), [mensuelle({ dateDebut: '2027-01-01' })], AUJOURDHUI);
    assert.deepEqual(basesDe(zero), Array(4).fill([300, 0, 300]));
    // Clés exactes d'une ligne d'échéance : `regularisation` remplace `rattrapage`, sans alias ; base et remise exposées.
    const e = calculerEcheancier(abonnement({ dateDebut: '2027-01-01', periodiciteFacturationMois: 12, tauxRemise: 10 }), [mensuelle({ dateDebut: '2027-01-01' })], AUJOURDHUI);
    assert.deepEqual(e.periodes[0].lignes[0], {
      ligneId: 'L0', ordre: 0, designation: 'Abonnement', debut: '2027-01-01', fin: '2027-12-31', montantHt: 1080, montantBaseHt: 1200, remiseHt: 120, tauxTva: 20, regularisation: false,
    });
    assert.deepEqual(Object.keys(e.periodes[0]).sort(), ['dateFacturationPrevue', 'debut', 'fin', 'lignes', 'totalHt'], 'aucun montant de TVA ni TTC');
  });

  // Arrondi une seule fois (« arrondi une seule fois » ; « 5. A » : quantité comprise) : 2,125 × 29,95 € par mois, semestriel à
  // 3,33 % : 2,125 × 29,95 × 6 × 0,9667 = 369,14647875 € → 369,15 €. Écarte : le prix d'une unité arrondi puis multiplié par la
  // quantité (2,125 × 173,71 € = 369,16 €) ; la remise appliquée au prix mensuel arrondi (2,125 × 28,95 € × 6 = 369,11 €) ; la base
  // arrondie puis remisée (381,86 € × 0,9667 = 369,14 €), la remise arrondie puis retranchée (381,86 − 12,72 = 369,14 €) et la
  // troncature (369,14 €) ; le prix mensuel de la ligne arrondi d'abord (63,64 € × 6 × 0,9667 = 369,12 €) ; une remise ignorée
  // (381,86 €). Base 381,86 €, remise 12,71 €. Le taux est aussi lu en Decimal (Prisma), comme la route le passe.
  test('un seul arrondi du prix de la période, quantité comprise : 2,125 × 29,95 € par mois en semestriel à 3,33 %, 369,15 € chaque semestre de 2027 à 2029 (base 381,86 €, remise 12,71 €)', () => {
    const c = abonnement({ dateDebut: '2027-01-01', periodiciteFacturationMois: 6, tauxRemise: 3.33 });
    const l = mensuelle({ quantite: 2.125, prixUnitaireHt: 29.95, dateDebut: '2027-01-01', dateFin: '2029-12-31' });
    const e = calculerEcheancier(c, [l], AUJOURDHUI);
    assert.deepEqual(basesDe(e), Array(6).fill([381.86, 12.71, 369.15]));
    assert.deepEqual(regularisationsDe(e), Array(6).fill(false));
    const viaDecimal = calculerEcheancier({ ...c, tauxRemise: decimal('3.33') }, [{ ...l, quantite: decimal('2.125'), prixUnitaireHt: decimal('29.95'), tauxTva: decimal('5.5') }], AUJOURDHUI);
    assert.deepEqual([montantsDe(viaDecimal), viaDecimal.periodes[0].lignes[0].tauxTva], [Array(6).fill(369.15), 5.5]);
  });

  // Cas 8 du tableau (« La remise ne s'applique qu'au terme « à échoir » ») et « Aucune remise en mensuel », « pas pour les contrats
  // de maintenance » : un taux présent sur un contrat non remisable (impossible en base, CHECK du cadrage) n'est pas appliqué, par la
  // formule même du contrat non remisable (`arrondi(q × pu × P)`). Écarte : une remise appliquée dès qu'un taux existe (291,00 €,
  // 97,00 €, 1 080,00 €) ; une remise qui dépendrait du seul terme, ou de la seule périodicité.
  test('cas 8 : terme échu, contrat mensuel ou contrat de maintenance : aucune remise, même si un taux est présent (300,00 € le trimestre, 100,00 € le mois, 1 200,00 € l’année)', () => {
    const avecTaux = (champs) => calculerEcheancier(contrat({ dateDebut: '2027-01-01', ...champs }), [mensuelle({ dateDebut: '2027-01-01' })], AUJOURDHUI);
    assert.deepEqual(basesDe(avecTaux({ type: 'ABONNEMENT', periodiciteFacturationMois: 3, terme: 'ECHU', tauxRemise: 3 })), Array(4).fill([300, 0, 300]), 'abonnement trimestriel échu');
    assert.deepEqual(basesDe(avecTaux({ type: 'ABONNEMENT', periodiciteFacturationMois: 1, tauxRemise: 3 })), Array(12).fill([100, 0, 100]), 'abonnement mensuel à échoir');
    assert.deepEqual(basesDe(avecTaux({ type: 'MAINTENANCE', periodiciteFacturationMois: 12, tauxRemise: 10 })), [[1200, 0, 1200]], 'maintenance annuelle à échoir');
    assert.deepEqual(basesDe(avecTaux({ type: 'ABONNEMENT', periodiciteFacturationMois: 12, terme: 'ECHU', tauxRemise: 10 })), [[1200, 0, 1200]], 'abonnement annuel échu');
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Période incomplète (règle C ; Q4 et Q7 ; tableau, cas 4 à 6).
  // --------------------------------------------------------------------------------------------------------------------

  // Tableau, cas 4 (début le 15-03-2027, 100 € par mois). Mensuel : 17/31 de 100 € = 54,84 €. Trimestriel à 3 % : 291,00 € × 17/31 / 3
  // = 53,19 € [Q4 A, Q7 A] ; écarte Q4 B (17 jours sur les 90 du trimestre, 54,97 €), Q7 B (sans remise, 54,84 €). Annuel à 10 % :
  // 1 080,00 € × (9 + 17/31) / 12 = 859,35 € ; écarte Q7 B (954,84 €), l'année au jour (292/365 de 1 080,00 €, 864,00 €), le prix
  // annuel entier (1 080,00 €). Bases : 54,84 € et 954,84 € (remises 1,65 € et 95,49 €) ; les périodes suivantes au prix entier.
  test('cas 4 : début le 15-03-2027 à 100 € par mois : mensuel 54,84 €, trimestriel à 3 % 53,19 € puis 291,00 €, annuel à 10 % 859,35 € puis 1 080,00 € (remise au prorata, F = 17/31 + mois entiers)', () => {
    const debut = (p, taux) => calculerEcheancier(abonnement({ periodiciteFacturationMois: p, tauxRemise: taux }), [mensuelle({ dateFin: '2028-12-31' })], AUJOURDHUI);
    assert.deepEqual(basesDe(debut(1, null)).slice(0, 2), [[54.84, 0, 54.84], [100, 0, 100]]);
    assert.deepEqual(basesDe(debut(3, 3)).slice(0, 2), [[54.84, 1.65, 53.19], [300, 9, 291]]);
    assert.deepEqual(resume(debut(12, 10)), [
      ['2027-03-15', '2027-12-31', '2027-03-15', 859.35, [['L0', '2027-03-15', '2027-12-31', 859.35, false]]],
      ['2028-01-01', '2028-12-31', '2028-01-01', 1080, [['L0', '2028-01-01', '2028-12-31', 1080, false]]],
    ]);
    assert.deepEqual(basesDe(debut(12, 10))[0], [954.84, 95.49, 859.35]);
  });

  // Remise au prorata avec quantité (Q7 A ; « arrondi une seule fois ») : 2,125 × 29,95 € par mois, semestriel à 7,5 %, du 15-03-2027 :
  // F = 17/31 + 3 = 110/31 ; 353,2228125 € × (110/31) / 6 = 208,9035… € → 208,90 €. Écarte : le prix de la période arrondi (353,22 €)
  // puis proratisé (208,89 €) ; le prorata de la base arrondi puis remisé (225,83 € × 0,925 = 208,89 €) ; le prorata d'une unité
  // arrondi puis multiplié (208,89 €) ; Q7 B, sans remise (225,83 €) ; les jours de la période sur ceux du semestre (108/181,
  // 210,76 €). Puis 353,22 € (base 381,86 €, remise 28,64 €) ; écarte la remise sur le prix mensuel arrondi (353,18 €).
  test('période incomplète d’un abonnement remisé avec quantité : 2,125 × 29,95 € par mois, semestriel à 7,5 % du 15-03-2027, 208,90 € (base 225,83 €, remise 16,93 €) puis 353,22 €', () => {
    const e = calculerEcheancier(abonnement({ periodiciteFacturationMois: 6, tauxRemise: 7.5 }), [mensuelle({ quantite: 2.125, prixUnitaireHt: 29.95, dateFin: '2027-12-31' })], AUJOURDHUI);
    assert.deepEqual(basesDe(e), [[225.83, 16.93, 208.9], [381.86, 28.64, 353.22]]);
  });

  // Tableau, cas 5 (fin en cours de mois). Ligne mensuelle à 100 € close le 20-06-2027 : 20/30 = 66,67 € ; écarte 20 jours sur 31
  // (64,52 €) ou le mois entier (100,00 €). Ligne trimestrielle à 3 % close le 20-05-2027 : F = 1 + 20/31 = 51/31, 291,00 € × 51/93 =
  // 159,58 € ; écarte Q7 B (sans remise, 164,52 €), les jours du trimestre (50/91 de 291,00 €, 159,89 €), le trimestre entier
  // (291,00 €). Base 164,52 €, remise 4,94 €. Dates prévues à échoir : premier jour de chaque période.
  test('cas 5 : fin en cours de période : ligne mensuelle close le 20-06-2027, juin 66,67 € ; ligne trimestrielle à 3 % close le 20-05-2027, deuxième trimestre 159,58 € (remise au prorata)', () => {
    const m = calculerEcheancier(abonnement({ dateDebut: '2027-01-01' }), [mensuelle({ dateDebut: '2027-01-01', dateFin: '2027-06-20' })], AUJOURDHUI);
    assert.deepEqual(resume(m).at(-1), ['2027-06-01', '2027-06-20', '2027-06-01', 66.67, [['L0', '2027-06-01', '2027-06-20', 66.67, false]]]);
    const t = calculerEcheancier(abonnement({ dateDebut: '2027-01-01', periodiciteFacturationMois: 3, tauxRemise: 3 }), [mensuelle({ dateDebut: '2027-01-01', dateFin: '2027-05-20' })], AUJOURDHUI);
    assert.deepEqual(basesDe(t), [[300, 9, 291], [164.52, 4.94, 159.58]]);
    assert.deepEqual(t.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue]), [['2027-01-01', '2027-03-31', '2027-01-01'], ['2027-04-01', '2027-05-20', '2027-04-01']]);
  });

  // Tableau, cas 6 (ligne ajoutée en cours de période, [Q7 A]) : annuel à 10 % depuis le 01-01-2027, seconde ligne à 100 € par mois
  // ajoutée le 10-04-2027 : F = 21/30 + 8 = 8,7 ; 1 080,00 € × 8,7 / 12 = 783,00 €. Écarte : Q7 B (870,00 €) ; l'année au jour (266/365
  // de 1 080,00 €, 787,07 €) ; la période entière (1 080,00 €) ; une ligne datée du début de la période. Base 870,00 €, remise 87,00 €.
  test('cas 6 : ligne ajoutée le 10-04-2027 à un abonnement annuel à 10 % : 783,00 € pour l’année (base 870,00 €, remise 87,00 €), à côté de la ligne d’origine à 1 080,00 €', () => {
    const e = calculerEcheancier(abonnement({ dateDebut: '2027-01-01', periodiciteFacturationMois: 12, tauxRemise: 10 }), [
      mensuelle({ id: 'A', dateDebut: '2027-01-01' }),
      mensuelle({ id: 'B', ordre: 1, designation: 'Option', dateDebut: '2027-04-10' }),
    ], AUJOURDHUI);
    assert.deepEqual(resume(e), [['2027-01-01', '2027-12-31', '2027-01-01', 1863, [['A', '2027-01-01', '2027-12-31', 1080, false], ['B', '2027-04-10', '2027-12-31', 783, false]]]]);
    assert.deepEqual(basesDe(e, 'B'), [[870, 87, 783]]);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Prix de la période saisi à la main (règle 7 ; Q2, Q9 ; tableau, cas 2).
  // --------------------------------------------------------------------------------------------------------------------

  // Tableau, cas 2 (exemple du message : « 1 000,00 € par an au lieu de 1 200,00 € ») : le prix saisi remplace le prix remisé, le taux
  // du contrat ne s'y ajoute pas. Écarte : le taux appliqué en plus (900,00 €) ; le prix saisi ignoré (1 080,00 €) ; un prix saisi nul
  // lu comme absent (1 080,00 € au lieu de 0,00 €).
  test('cas 2 : prix de la période saisi à 1 000,00 € sur un abonnement annuel à 10 % à 100 € par mois : 1 000,00 € chaque année (base 1 200,00 €, remise 200,00 €) ; prix saisi nul : 0,00 €', () => {
    const c = abonnement({ dateDebut: '2027-01-01', periodiciteFacturationMois: 12, tauxRemise: 10 });
    assert.deepEqual(basesDe(calculerEcheancier(c, [mensuelle({ dateDebut: '2027-01-01', dateFin: '2028-12-31', prixPeriodeHt: 1000 })], AUJOURDHUI)), [[1200, 200, 1000], [1200, 200, 1000]]);
    assert.deepEqual(basesDe(calculerEcheancier(c, [mensuelle({ dateDebut: '2027-01-01', prixPeriodeHt: 0 })], AUJOURDHUI)), [[1200, 1200, 0]]);
    assert.deepEqual(basesDe(calculerEcheancier(c, [mensuelle({ dateDebut: '2027-01-01', prixPeriodeHt: decimal('1000.00') })], AUJOURDHUI)), [[1200, 200, 1000]], 'prix saisi lu en Decimal');
  });

  // Prix saisi par unité, × quantité, arrondi une fois [Q9 A] ; au prorata d'une période incomplète [Q7 A] : 2,333 × 100,01 € par
  // semestre (prix unitaire 20 € par mois, semestriel à 7,5 %, du 15-03-2027). Premier semestre : 2,333 × 100,01 × (110/31) / 6 =
  // 137,9899… € → 137,99 € ; écarte : le prix d'une unité proratisé et arrondi puis multiplié (2,333 × 59,15 € = 138,00 €) ; Q9 B, le
  // prix saisi pour la ligne entière (59,15 €) ; q × prix arrondi puis proratisé (233,32 € × 110/186 = 137,98 €) ; le taux appliqué en
  // plus ; le prix saisi ignoré. Second semestre : 2,333 × 100,01 = 233,32333 € → 233,32 € ; écarte Q9 B (100,01 €), le taux appliqué
  // en plus (215,82 €), le prix saisi ignoré (258,96 €). Bases : 165,57 € et 279,96 € (remises 27,58 € et 46,64 €).
  test('prix saisi par unité et quantité : 2,333 unités à 100,01 € le semestre, semestriel à 7,5 % du 15-03-2027 : 137,99 € (base 165,57 €) puis 233,32 € (base 279,96 €), le taux du contrat ignoré pour cette ligne', () => {
    const e = calculerEcheancier(abonnement({ periodiciteFacturationMois: 6, tauxRemise: 7.5 }), [mensuelle({ quantite: 2.333, prixUnitaireHt: 20, prixPeriodeHt: 100.01, dateFin: '2027-12-31' })], AUJOURDHUI);
    assert.deepEqual(basesDe(e), [[165.57, 27.58, 137.99], [279.96, 46.64, 233.32]]);
  });

  // Règle 7, défense en profondeur (« l'échéancier l'ignore si le contrat n'est plus remisable ») : un prix saisi sur la ligne d'un
  // contrat mensuel, échu ou de maintenance n'est pas appliqué. Écarte un prix saisi appliqué dès qu'il existe (50,00 €).
  test('prix saisi présent sur un contrat qui n’est pas remisable (mensuel, échu, maintenance) : ignoré, la ligne au prix de base', () => {
    const avecPrix = (champs) => basesDe(calculerEcheancier(contrat({ dateDebut: '2027-01-01', ...champs }), [mensuelle({ dateDebut: '2027-01-01', dateFin: '2027-06-30', prixPeriodeHt: 50 })], AUJOURDHUI));
    assert.deepEqual(avecPrix({ type: 'ABONNEMENT', periodiciteFacturationMois: 1 }), Array(6).fill([100, 0, 100]));
    assert.deepEqual(avecPrix({ type: 'ABONNEMENT', periodiciteFacturationMois: 3, terme: 'ECHU' }), [[300, 0, 300], [300, 0, 300]]);
    assert.deepEqual(avecPrix({ type: 'MAINTENANCE', periodiciteFacturationMois: 6 }), [[600, 0, 600]]);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Maintenance à prix annuel (règle B ; cadrage v2, règle 2 ; tableau, cas 3 et 7).
  // --------------------------------------------------------------------------------------------------------------------

  // Tableau, cas 3 (exemple du message : « onze mois à 83,33 €, le douzième à 83,37 € »). Écarte : douze fois 83,33 € sans
  // régularisation (999,96 €) ; décembre au jour (31/365 de 1 000 €, 84,93 €) ; janvier au jour (84,93 €) ; février au jour
  // (76,71 €, ou 79,23 € en 2028) ; une régularisation non signalée, ou signalée sur chaque mois. 2028 bissextile : identique.
  test('cas 3 : maintenance à 1 000 € par an facturée chaque mois sur toute l’année : onze mois à 83,33 €, décembre 83,37 € (régularisation signalée), 1 000,00 € ; 2028 (bissextile) identique', () => {
    for (const a of [2027, 2028]) {
      const e = calculerEcheancier(contrat({ dateDebut: `${a}-01-01` }), [ligne({ dateDebut: `${a}-01-01`, dateFin: `${a}-12-31` })], AUJOURDHUI);
      assert.deepEqual(montantsDe(e), [...Array(11).fill(83.33), 83.37], `${a}`);
      assert.deepEqual(regularisationsDe(e), [...Array(11).fill(false), true], `${a} : seul décembre régularise`);
      assert.deepEqual(basesDe(e).at(-1), [83.37, 0, 83.37], `${a} : base égale au montant, aucune remise en maintenance`);
      assert.equal(somme(montantsDe(e)), 1000);
    }
  });

  // Écarte : la régularisation au trimestre ou au semestre oubliée (250,00 € ou 500,01 €) ; l'écart porté par la première période ;
  // une année civile entière en facturation annuelle découpée (1 000,01 € chaque année, sans régularisation, P = 12).
  test('maintenance à 1 000,01 € par an, année entièrement couverte : trimestres 250,00 € ×3 puis 250,01 € (régularisation) ; semestres 500,01 € puis 500,00 € (régularisation) ; en annuel, 1 000,01 € chaque année', () => {
    const annee = (p, fin = '2027-12-31') => calculerEcheancier(contrat({ dateDebut: '2027-01-01', periodiciteFacturationMois: p }), [ligne({ prixUnitaireHt: 1000.01, dateDebut: '2027-01-01', dateFin: fin })], AUJOURDHUI);
    assert.deepEqual([montantsDe(annee(3)), regularisationsDe(annee(3))], [[250, 250, 250, 250.01], [false, false, false, true]]);
    assert.deepEqual([montantsDe(annee(6, '2028-12-31')), regularisationsDe(annee(6, '2028-12-31'))], [[500.01, 500, 500.01, 500], [false, true, false, true]]);
    assert.deepEqual([montantsDe(annee(12, '2028-12-31')), regularisationsDe(annee(12, '2028-12-31'))], [[1000.01, 1000.01], [false, false]]);
  });

  // Exemple de la question 1 « A » du 29-11-2026, désormais la règle (« jamais des jours de l'année ») : du 15-03 au 31-12,
  // 1 000 € × (9 + 17/31) / 12 = 795,70 €, quelle que soit l'année. Écarte : l'année au jour (292/365, 800,00 € ; 292/366 en 2028,
  // 797,81 €) ; le prix annuel entier (1 000,00 €) ; neuf mois et demi (791,67 €).
  test('maintenance à 1 000 € par an facturée à l’année du 15-03 au 31-12 : 795,70 € en 2027, en 2028 (bissextile) et en 2100 (prorata des jours de chaque mois, jamais de l’année)', () => {
    for (const a of [2027, 2028, 2100]) {
      const e = calculerEcheancier(contrat({ periodiciteFacturationMois: 12, dateDebut: `${a}-03-15` }), [ligne({ dateDebut: `${a}-03-15`, dateFin: `${a}-12-31` })], AUJOURDHUI);
      assert.deepEqual(resume(e), [[`${a}-03-15`, `${a}-12-31`, `${a}-03-15`, 795.7, [['L0', `${a}-03-15`, `${a}-12-31`, 795.7, false]]]], `${a}`);
    }
    // Trimestriel en 2028 : mars 17/31 d'un douzième (45,70 € ; écarte 17/366, 46,45 €), trimestres entiers à 250,00 €, année
    // incomplète non régularisée [Q8 A] (écarte un quatrième trimestre à 251,36 €).
    const t = calculerEcheancier(contrat({ periodiciteFacturationMois: 3, dateDebut: '2028-03-15' }), [ligne({ dateDebut: '2028-03-15', dateFin: '2028-12-31' })], AUJOURDHUI);
    assert.deepEqual([montantsDe(t), regularisationsDe(t)], [[45.7, 250, 250, 250], [false, false, false, false]]);
  });

  // Tableau, cas 7 [Q8 A] : année incomplète non régularisée. Ligne close le 30-06-2027 : six mois à 83,33 €, 499,98 € ; écarte Q8 B
  // (juin 83,35 €, 500,00 €) et l'ancienne règle (juin 79,24 €, 181 jours sur 365). Début le 15-03-2027 : mars 45,70 €, avril à
  // décembre 83,33 €, 795,67 € ; écarte Q8 B (décembre 83,36 €, 795,70 €) et l'ancienne règle (mars 46,58 €, décembre 86,78 €).
  test('cas 7 : maintenance à 1 000 € par an facturée chaque mois sur une année incomplète, aucune régularisation : ligne close le 30-06-2027, 499,98 € ; début le 15-03-2027, mars 45,70 € puis 83,33 €, 795,67 €', () => {
    const close = calculerEcheancier(contrat({ dateDebut: '2027-01-01' }), [ligne({ dateDebut: '2027-01-01', dateFin: '2027-06-30' })], AUJOURDHUI);
    assert.deepEqual([montantsDe(close), regularisationsDe(close), close.calculeJusquAu], [Array(6).fill(83.33), Array(6).fill(false), '2027-06-30']);
    assert.equal(somme(montantsDe(close)), 499.98);
    const debut = calculerEcheancier(contrat(), [ligne()], AUJOURDHUI);
    const mois = ['04', '05', '06', '07', '08', '09', '10', '11', '12'];
    const fin = { '04': '30', '06': '30', '09': '30', '11': '30' };
    assert.deepEqual(resume(debut), [
      ['2027-03-15', '2027-03-31', '2027-03-15', 45.7, [['L0', '2027-03-15', '2027-03-31', 45.7, false]]],
      ...mois.map((m) => [`2027-${m}-01`, `2027-${m}-${fin[m] ?? '31'}`, `2027-${m}-01`, 83.33, [['L0', `2027-${m}-01`, `2027-${m}-${fin[m] ?? '31'}`, 83.33, false]]]),
    ]);
    assert.equal(somme(montantsDe(debut)), 795.67);
  });

  // Écarte : une régularisation qui ne repartirait pas de zéro au 1er janvier ; une année incomplète régularisée [Q8 B] (décembre
  // 2027 à 83,36 €) ; une année entière non régularisée (décembre 2028 à 83,33 €) ; l'ancienne règle de la fin de ligne (2028 du
  // 01-01 au 14-03 : 74/366, 202,19 €).
  test('maintenance à prix annuel sur deux années civiles : 2027 incomplète non régularisée, 2028 entière régularisée en décembre (83,37 €) ; en annuel, du 15-03-2027 au 14-03-2028, 795,70 € puis 204,30 €', () => {
    const mensuel = calculerEcheancier(contrat(), [ligne({ dateFin: '2028-12-31' })], AUJOURDHUI);
    assert.deepEqual(montantsDe(mensuel), [45.7, ...Array(9).fill(83.33), ...Array(11).fill(83.33), 83.37]);
    assert.deepEqual(regularisationsDe(mensuel), [...Array(21).fill(false), true]);
    const annuel = calculerEcheancier(contrat({ periodiciteFacturationMois: 12 }), [ligne({ dateFin: '2028-03-14' })], AUJOURDHUI);
    assert.deepEqual(resume(annuel), [
      ['2027-03-15', '2027-12-31', '2027-03-15', 795.7, [['L0', '2027-03-15', '2027-12-31', 795.7, false]]],
      ['2028-01-01', '2028-03-14', '2028-01-01', 204.3, [['L0', '2028-01-01', '2028-03-14', 204.3, false]]],
    ]);
  });

  // « … plus aucun montant négatif. » : l'ancien cas limite (ligne du 01-02-2027 au 01-03-2027, mars à −3,88 €) donne désormais un jour
  // de mars au prorata, 1/31 d'un douzième, 2,69 €. Écarte l'ancienne règle (rattrapage négatif) et un mois entier (83,33 €).
  test('plus de montant négatif : ligne à 1 000 € par an du 01-02-2027 au 01-03-2027 facturée chaque mois, février 83,33 €, mars 2,69 € (un jour sur 31), sans régularisation', () => {
    const e = calculerEcheancier(contrat({ dateDebut: '2027-02-01' }), [ligne({ dateDebut: '2027-02-01', dateFin: '2027-03-01' })], AUJOURDHUI);
    assert.deepEqual(resume(e), [
      ['2027-02-01', '2027-02-28', '2027-02-01', 83.33, [['L0', '2027-02-01', '2027-02-28', 83.33, false]]],
      ['2027-03-01', '2027-03-01', '2027-03-01', 2.69, [['L0', '2027-03-01', '2027-03-01', 2.69, false]]],
    ]);
  });

  // Q6 [option B] : l'échéancier lève `EcheancierHorsLimites` s'il rencontrait une régularisation négative (défense en profondeur ;
  // le refus à la saisie est éprouvé par l'API). Quinze prix annuels de 0,06 € à 0,54 € facturés au mois, 0,02 € au trimestre
  // (recalcul exhaustif de 0,01 € à 99,99 €). Écarte : un montant négatif rendu (décembre à −0,01 €) ; un refus étendu à une année
  // incomplète (non régularisée : rien de négatif) ; un refus au semestre ; le prix unitaire lu sans la quantité (2 × 0,05 € = 0,10 €
  // par an, refusé) ; un seuil mal placé (0,55 € admis : onze mois à 0,05 €, décembre 0,00 € ; 0,05 € admis : onze mois à 0,00 €,
  // décembre 0,05 €).
  test('Q6 : régularisation négative d’une année entièrement couverte refusée par l’échéancier (EcheancierHorsLimites) pour les quinze prix annuels de 0,06 € à 0,54 € au mois et 0,02 € au trimestre ; admise au-delà, en deçà, au semestre et sur une année incomplète', () => {
    const negatifs = [6, 7, 8, 9, 10, 18, 19, 20, 21, 30, 31, 32, 42, 43, 54];
    const annee = (p, prix, champs = {}) => () => calculerEcheancier(contrat({ dateDebut: '2027-01-01', periodiciteFacturationMois: p }), [ligne({ prixUnitaireHt: prix, dateDebut: '2027-01-01', dateFin: '2027-12-31', ...champs })], AUJOURDHUI);
    for (let c = 1; c <= 99; c += 1) {
      if (negatifs.includes(c)) assert.throws(annee(1, c / 100), negatif, `${c} centimes par an au mois : refusé`);
      else assert.ok(annee(1, c / 100)().periodes.every((p) => p.totalHt >= 0), `${c} centimes par an au mois : admis, sans montant négatif`);
    }
    assert.throws(annee(3, 0.02), negatif, '0,02 € par an au trimestre');
    assert.throws(annee(1, 0.05, { quantite: 2 }), negatif, '2 × 0,05 € par an au mois (0,10 €)');
    assert.deepEqual(montantsDe(annee(1, 0.55)()), [...Array(11).fill(0.05), 0]);
    assert.deepEqual(montantsDe(annee(1, 0.05)()), [...Array(11).fill(0), 0.05]);
    assert.deepEqual(montantsDe(annee(3, 0.01)()), [0, 0, 0, 0.01]);
    assert.deepEqual(montantsDe(annee(6, 0.02)()), [0.01, 0.01]);
    // Année incomplète (début le 15-03-2027) : aucune régularisation, donc rien de négatif (mars 0,00 €, puis 0,01 €).
    const incomplete = calculerEcheancier(contrat(), [ligne({ prixUnitaireHt: 0.1 })], AUJOURDHUI);
    assert.deepEqual(montantsDe(incomplete), [0, ...Array(9).fill(0.01)]);
  });

  // Règle 9 du cadrage (données de test, N10 : aucune reprise) : une ligne à prix annuel d'un abonnement déjà en base suit la règle
  // de la maintenance à prix annuel, sans remise ni prix saisi, même sur un contrat remisable. 1 000,01 € par an au trimestre sur
  // 2027 : 250,00 € ×3 puis 250,01 € (régularisation). Écarte : la remise du contrat appliquée (225,00 €) ; le prix saisi appliqué
  // (100,00 €) ; une ligne annuelle d'abonnement ignorée par le calcul ; l'ancienne règle (année au jour).
  test('ligne à prix annuel d’un abonnement déjà en base (règle 9) : règle de la maintenance à prix annuel, sans la remise ni le prix saisi du contrat remisable (250,00 € ×3 puis 250,01 €)', () => {
    const e = calculerEcheancier(abonnement({ dateDebut: '2027-01-01', periodiciteFacturationMois: 3, tauxRemise: 10 }), [ligne({ prixUnitaireHt: 1000.01, prixPeriodeHt: 100, dateDebut: '2027-01-01', dateFin: '2027-12-31' })], AUJOURDHUI);
    assert.deepEqual(basesDe(e), [[250, 0, 250], [250, 0, 250], [250, 0, 250], [250.01, 0, 250.01]]);
    assert.deepEqual(regularisationsDe(e), [false, false, false, true]);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Prix mensuel hors remise (règle inchangée) et quantité (« 5. A »).
  // --------------------------------------------------------------------------------------------------------------------

  // Exemple de la question 1 (prix mensuel), sur un contrat de maintenance et sur un abonnement échu (non remisable). Écarte : 50
  // jours sur les 90 du trimestre (50,00 €) ; un mois de 30 jours (19/30 : 49,00 €) ; un mois incomplet compté entier (60,00 €).
  // Mois de 28, 29, 30 et 31 jours : écarte février 2028 sur 28 jours (21,43 € au lieu de 20,69 €), avril sur 31 (14,52 € au lieu de
  // 15,00 €), mars sur 30 (17,00 € au lieu de 16,45 €).
  test('prix mensuel hors remise : mois entier au prix, mois incomplet au prorata de ses jours (28, 29, 30 ou 31), sans régularisation ; trimestre démarré le 10-02-2027 à 30 € par mois : 50,36 €', () => {
    for (const type of ['MAINTENANCE', 'ABONNEMENT']) {
      const t = calculerEcheancier(contrat({ type, periodiciteFacturationMois: 3, dateDebut: '2027-02-10', terme: 'ECHU' }), [mensuelle({ prixUnitaireHt: 30, dateDebut: '2027-02-10', dateFin: '2027-12-31' })], AUJOURDHUI);
      assert.deepEqual(resume(t), [
        ['2027-02-10', '2027-03-31', '2027-03-31', 50.36, [['L0', '2027-02-10', '2027-03-31', 50.36, false]]],
        ['2027-04-01', '2027-06-30', '2027-06-30', 90, [['L0', '2027-04-01', '2027-06-30', 90, false]]],
        ['2027-07-01', '2027-09-30', '2027-09-30', 90, [['L0', '2027-07-01', '2027-09-30', 90, false]]],
        ['2027-10-01', '2027-12-31', '2027-12-31', 90, [['L0', '2027-10-01', '2027-12-31', 90, false]]],
      ], type);
    }
    const premierMois = (debut) => calculerEcheancier(contrat({ dateDebut: debut }), [mensuelle({ prixUnitaireHt: 30, dateDebut: debut, dateFin: '2028-12-31' })], AUJOURDHUI).periodes[0].lignes[0].montantHt;
    assert.equal(premierMois('2027-02-10'), 20.36, 'février 2027 : 19 jours sur 28');
    assert.equal(premierMois('2028-02-10'), 20.69, 'février 2028 : 20 jours sur 29');
    assert.equal(premierMois('2027-04-16'), 15, 'avril : 15 jours sur 30');
    assert.equal(premierMois('2027-03-15'), 16.45, 'mars : 17 jours sur 31');
    const annee = calculerEcheancier(contrat({ dateDebut: '2027-01-01' }), [mensuelle({ prixUnitaireHt: 30, dateDebut: '2027-01-01', dateFin: '2027-12-31' })], AUJOURDHUI);
    assert.deepEqual(annee.periodes.map((p) => [p.lignes[0].montantHt, p.lignes[0].regularisation]), Array(12).fill([30, false]));
  });

  // Un seul arrondi du montant de la ligne sur la période, même quand elle couvre deux mois incomplets (10,16 € par mois, du
  // 10-02-2027 au 20-03-2027 : 19/28 + 20/31 de 10,16 € = 13,4491… €). Écarte : un arrondi par mois puis la somme (6,89 € + 6,55 €
  // = 13,44 €) ; les jours de la période sur ceux des deux mois (39/59 : 6,72 €).
  test('prix mensuel sur deux mois incomplets d’une même période : somme exacte des prorata, puis un seul arrondi (13,45 €)', () => {
    const e = calculerEcheancier(contrat({ periodiciteFacturationMois: 3, dateDebut: '2027-02-10' }), [mensuelle({ prixUnitaireHt: 10.16, dateDebut: '2027-02-10', dateFin: '2027-03-20' })], AUJOURDHUI);
    assert.deepEqual(resume(e), [['2027-02-10', '2027-03-20', '2027-02-10', 13.45, [['L0', '2027-02-10', '2027-03-20', 13.45, false]]]]);
  });

  // Exemples de la question 5. Écarte : B, le prix d'une licence arrondi pour la période puis multiplié (7 × 5,48 € = 38,36 € ;
  // 3 × 83,33 € = 249,99 € onze mois puis 250,11 €). Quantité décimale 1,5 × 45,50 € × 15/30 = 34,125 € : écarte l'arrondi au pair et
  // la troncature (34,12 €), une quantité arrondie à l'entier (45,50 € ; 22,75 €).
  test('quantité : un seul arrondi du montant de la ligne, quantité comprise, moitié vers le haut (« 5. A ») : 7 licences à 10 € 38,39 € ; 3 contrats de maintenance à 1 000 € par an 250,00 € chaque mois ; 1,5 × 45,50 € sur un demi-mois 34,13 €', () => {
    const licences = calculerEcheancier(contrat({ dateDebut: '2027-01-15' }), [mensuelle({ quantite: 7, prixUnitaireHt: 10, dateDebut: '2027-01-15', dateFin: '2027-01-31' })], AUJOURDHUI);
    assert.deepEqual(montantsDe(licences), [38.39]);
    const annuelles = calculerEcheancier(contrat({ dateDebut: '2027-01-01' }), [ligne({ quantite: 3, dateDebut: '2027-01-01', dateFin: '2027-12-31' })], AUJOURDHUI);
    assert.deepEqual(montantsDe(annuelles), Array(12).fill(250));
    assert.deepEqual(regularisationsDe(annuelles), Array(12).fill(false), 'rien à régulariser : décembre tombe juste');
    const decimale = calculerEcheancier(contrat({ dateDebut: '2027-04-16' }), [mensuelle({ quantite: 1.5, prixUnitaireHt: 45.5, dateDebut: '2027-04-16', dateFin: '2027-04-30' })], AUJOURDHUI);
    assert.deepEqual(montantsDe(decimale), [34.13]);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Terme (NK-04), fin de la facturation (3a, 3b), horizon (choix du cadrage K-1a-4).
  // --------------------------------------------------------------------------------------------------------------------

  // Écarte : la date prévue d'une première période échue au début du bloc civil (01-01-2027) ou à son début réel en échu ; la
  // dernière période incomplète échue datée de la fin du trimestre civil (30-06-2027) au lieu du dernier jour couvert (20-05-2027).
  test('terme : à échoir, facture prévue au premier jour de la période (10-02-2027 pour la première) ; échu, à son dernier jour, et au dernier jour couvert pour une dernière période incomplète (20-05-2027)', () => {
    const lignes = [mensuelle({ prixUnitaireHt: 30, dateDebut: '2027-02-10', dateFin: '2027-05-20' })];
    const aEchoir = calculerEcheancier(contrat({ periodiciteFacturationMois: 3, dateDebut: '2027-02-10', terme: 'A_ECHOIR' }), lignes, AUJOURDHUI);
    const echu = calculerEcheancier(contrat({ periodiciteFacturationMois: 3, dateDebut: '2027-02-10', terme: 'ECHU' }), lignes, AUJOURDHUI);
    assert.deepEqual(aEchoir.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue, p.totalHt]), [['2027-02-10', '2027-03-31', '2027-02-10', 50.36], ['2027-04-01', '2027-05-20', '2027-04-01', 49.35]]);
    assert.deepEqual(echu.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue, p.totalHt]), [['2027-02-10', '2027-03-31', '2027-03-31', 50.36], ['2027-04-01', '2027-05-20', '2027-05-20', 49.35]]);
    const semestre = calculerEcheancier(contrat({ periodiciteFacturationMois: 6, terme: 'ECHU' }), [ligne({ dateFin: '2028-02-15' })], AUJOURDHUI);
    assert.deepEqual(semestre.periodes.map((p) => p.dateFacturationPrevue), ['2027-06-30', '2027-12-31', '2028-02-15']);
    const an = calculerEcheancier(contrat({ periodiciteFacturationMois: 12, terme: 'ECHU' }), [ligne({ dateFin: '2028-02-15' })], AUJOURDHUI);
    assert.deepEqual(an.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue]), [['2027-03-15', '2027-12-31', '2027-12-31'], ['2028-01-01', '2028-02-15', '2028-02-15']]);
  });

  // Exemple de la question 3a. Écarte : une ligne ouverte facturée au-delà de l'engagement ; une fin le jour anniversaire (mars 2028 à
  // 15/31 : 14,52 €) ; une fin au dernier jour du mois (30,00 €). Prix annuel : dernière période du 01-03-2028 au 14-03-2028, 14/31
  // d'un douzième de 1 000 €, 37,63 €, sans régularisation (2028 incomplète) ; écarte l'ancienne règle (35,53 €, rattrapage).
  test('3a : engagement de 12 mois sans reconduction depuis le 15-03-2027, ligne sans date de fin : dernière période du 01-03-2028 au 14-03-2028 (30 € par mois : 13,55 € ; 1 000 € par an : 37,63 €), rien après', () => {
    const c = contrat({ dureeEngagementMois: 12, reconductionTacite: false, terme: 'ECHU' });
    const e = calculerEcheancier(c, [mensuelle({ prixUnitaireHt: 30, dateFin: null })], AUJOURDHUI);
    assert.deepEqual([e.finEngagement, e.finFacturation, e.calculeJusquAu, e.sansFinConnue], ['2028-03-14', '2028-03-14', '2028-03-14', false]);
    assert.equal(e.periodes.length, 13);
    assert.deepEqual(e.periodes[0].lignes[0].montantHt, 16.45);
    assert.deepEqual(e.periodes.slice(1, 12).map((p) => p.totalHt), Array(11).fill(30));
    assert.deepEqual(resume(e).at(-1), ['2028-03-01', '2028-03-14', '2028-03-14', 13.55, [['L0', '2028-03-01', '2028-03-14', 13.55, false]]]);
    assert.equal(calculerEcheancier(c, [mensuelle({ prixUnitaireHt: 30, dateFin: '2029-06-30' })], AUJOURDHUI).calculeJusquAu, '2028-03-14');
    assert.equal(calculerEcheancier(c, [mensuelle({ prixUnitaireHt: 30, dateFin: '2027-10-31' })], AUJOURDHUI).calculeJusquAu, '2027-10-31');
    const annuel = calculerEcheancier(c, [ligne({ dateFin: null })], AUJOURDHUI);
    assert.deepEqual(resume(annuel).at(-1), ['2028-03-01', '2028-03-14', '2028-03-14', 37.63, [['L0', '2028-03-01', '2028-03-14', 37.63, false]]]);
  });

  // Écarte : 3b lu comme 3a ; une facturation qui s'arrêterait à la fin de l'engagement sans engagement. Engagement de 12 mois depuis
  // le 01-01-2027 sans reconduction : fin le 31-12-2027, l'année 2027 est entièrement couverte après bornage par l'engagement
  // (cadrage v2, règle 2), décembre régularise (83,37 €) ; écarte une ligne ouverte bornée lue comme une année incomplète (83,33 €).
  test('3b : avec reconduction tacite, ou sans engagement, la facturation continue jusqu’à la clôture des lignes ; une année bornée par la fin de l’engagement au 31-12 est entièrement couverte et régularisée', () => {
    const avec = calculerEcheancier(contrat({ dureeEngagementMois: 12, reconductionTacite: true }), [mensuelle({ prixUnitaireHt: 30, dateFin: '2028-05-31' })], AUJOURDHUI);
    assert.deepEqual([avec.finEngagement, avec.finFacturation, avec.calculeJusquAu, avec.sansFinConnue], ['2028-03-14', null, '2028-05-31', false]);
    assert.deepEqual(resume(avec).slice(-3).map((p) => p[3]), [30, 30, 30]);
    const sans = calculerEcheancier(contrat(), [mensuelle({ prixUnitaireHt: 30, dateFin: '2028-05-31' })], AUJOURDHUI);
    assert.deepEqual(resume(sans), resume(avec));
    const ouverte = calculerEcheancier(contrat({ dureeEngagementMois: 12, reconductionTacite: true }), [mensuelle({ prixUnitaireHt: 30, dateFin: null })], AUJOURDHUI);
    assert.deepEqual([ouverte.finFacturation, ouverte.calculeJusquAu, ouverte.sansFinConnue], [null, '2028-05-31', true]);
    const borne = calculerEcheancier(contrat({ dateDebut: '2027-01-01', dureeEngagementMois: 12, reconductionTacite: false }), [ligne({ dateDebut: '2027-01-01', dateFin: null })], AUJOURDHUI);
    assert.deepEqual([borne.finFacturation, montantsDe(borne).at(-1), regularisationsDe(borne).at(-1), borne.periodes.length], ['2027-12-31', 83.37, true, 12]);
  });

  // Écarte : une ligne commencée après la fin de l'engagement sans reconduction facturée, ou comptée « sans fin connue ».
  test('ligne qui commence après la fin d’un engagement sans reconduction : jamais facturée, sans effet sur la fin du calcul ni sur « sans fin connue »', () => {
    const c = contrat({ dureeEngagementMois: 12, reconductionTacite: false });
    const e = calculerEcheancier(c, [
      mensuelle({ id: 'A', prixUnitaireHt: 30, dateFin: '2027-12-31' }),
      mensuelle({ id: 'B', ordre: 1, prixUnitaireHt: 50, dateDebut: '2028-03-15', dateFin: null }),
      mensuelle({ id: 'C', ordre: 2, prixUnitaireHt: 70, dateDebut: '2028-04-01', dateFin: '2029-12-31' }),
    ], AUJOURDHUI);
    assert.deepEqual([e.calculeJusquAu, e.sansFinConnue], ['2027-12-31', false]);
    assert.ok(e.periodes.every((p) => p.lignes.every((l) => l.ligneId === 'A')), 'seule la ligne A est facturée');
    const dernierJour = calculerEcheancier(c, [mensuelle({ id: 'D', prixUnitaireHt: 31, dateDebut: '2028-03-14', dateFin: null })], AUJOURDHUI);
    assert.deepEqual(resume(dernierJour), [['2028-03-01', '2028-03-14', '2028-03-01', 1, [['D', '2028-03-14', '2028-03-14', 1, false]]]]);
  });

  // Écarte : une ligne retirée comptée (jours négatifs, période vide, horizon repoussé) ; un contrat sans ligne facturée doté d'une
  // période ou d'un horizon.
  test('ligne retirée (date de fin la veille du début) : aucune période ni effet sur la fin du calcul ; contrat sans ligne facturée : aucune période, aucun horizon', () => {
    const e = calculerEcheancier(contrat(), [
      mensuelle({ id: 'A', prixUnitaireHt: 30, dateFin: '2027-04-30' }),
      mensuelle({ id: 'R', ordre: 1, prixUnitaireHt: 30, dateDebut: '2027-09-01', dateFin: '2027-08-31' }),
    ], AUJOURDHUI);
    assert.deepEqual(resume(e), [
      ['2027-03-15', '2027-03-31', '2027-03-15', 16.45, [['A', '2027-03-15', '2027-03-31', 16.45, false]]],
      ['2027-04-01', '2027-04-30', '2027-04-01', 30, [['A', '2027-04-01', '2027-04-30', 30, false]]],
    ]);
    assert.equal(e.calculeJusquAu, '2027-04-30');
    for (const lignes of [[], [ligne({ dateDebut: '2027-03-15', dateFin: '2027-03-14' })]]) {
      assert.deepEqual(calculerEcheancier(contrat(), lignes, AUJOURDHUI), { finEngagement: null, finFacturation: null, finResiliation: null, calculeJusquAu: null, sansFinConnue: false, periodes: [] });
    }
  });

  // Choix d'affichage de K-1a-4. Écarte : 11 ou 13 mois au lieu de 12 ; la fin du mois sans la période qui le contient ; un horizon
  // compté depuis le jour même quand le contrat commence plus tard. Ligne ouverte à prix annuel depuis le 01-01-2028 : 2028
  // entièrement couverte (la ligne court sans fin), décembre 2028 régularise (1 100 € par an : 91,63 €, et non 91,67 €).
  test('sans fin connue : calculé jusqu’à la fin de la période qui contient la fin du douzième mois civil après le mois du jour, ou de la date de début si elle est plus tardive ; une ligne ouverte couvre son année entière', () => {
    const horizon = (champs, aujourdhui, lignes = [ligne({ dateFin: null })]) => calculerEcheancier(contrat(champs), lignes, aujourdhui).calculeJusquAu;
    assert.equal(horizon({ periodiciteFacturationMois: 1 }, '2027-05-10'), '2028-05-31');
    assert.equal(horizon({ periodiciteFacturationMois: 3 }, '2027-05-10'), '2028-06-30');
    assert.equal(horizon({ periodiciteFacturationMois: 6 }, '2027-05-10'), '2028-06-30');
    assert.equal(horizon({ periodiciteFacturationMois: 12 }, '2027-05-10'), '2028-12-31');
    assert.equal(horizon({ periodiciteFacturationMois: 3 }, '2027-11-15'), '2028-12-31');
    assert.equal(horizon({ periodiciteFacturationMois: 1 }, '2027-12-31'), '2028-12-31');
    const futur = calculerEcheancier(contrat({ dateDebut: '2028-09-15' }), [mensuelle({ dateDebut: '2028-09-15', dateFin: null, prixUnitaireHt: 30 })], '2027-05-10');
    assert.deepEqual([futur.calculeJusquAu, futur.sansFinConnue, futur.periodes.length, futur.periodes[0].debut, futur.periodes[0].totalHt], ['2029-09-30', true, 13, '2028-09-15', 16]);
    const mixte = calculerEcheancier(contrat({ periodiciteFacturationMois: 3 }), [ligne({ id: 'A', dateFin: null }), mensuelle({ id: 'B', ordre: 1, prixUnitaireHt: 30, dateFin: '2035-12-31' })], '2027-05-10');
    assert.deepEqual(resume(mixte).at(-1), ['2028-04-01', '2028-06-30', '2028-04-01', 340, [['A', '2028-04-01', '2028-06-30', 250, false], ['B', '2028-04-01', '2028-06-30', 90, false]]]);
    assert.deepEqual(montantsDe(mixte, 'A'), [45.7, 250, 250, 250, 250, 250]);
    // Horizon : janvier 2029 (douzième mois après le début, le 01-01-2028) ; décembre 2028 régularise, janvier 2029 reprend la part.
    const ouverte = calculerEcheancier(contrat({ dateDebut: '2028-01-01' }), [ligne({ prixUnitaireHt: 1100, dateDebut: '2028-01-01', dateFin: null })], '2027-12-31');
    assert.deepEqual([ouverte.calculeJusquAu, montantsDe(ouverte), regularisationsDe(ouverte)], ['2029-01-31', [...Array(11).fill(91.67), 91.63, 91.67], [...Array(11).fill(false), true, false]]);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Plusieurs lignes, ligne ajoutée en cours de période, période sans ligne.
  // --------------------------------------------------------------------------------------------------------------------

  // Écarte : une régularisation cumulée sur toutes les lignes de l'année (décembre de la ligne à 1 000 € : 1 000 − 1 925 €, négatif) ;
  // un total de période arrondi sur la somme exacte (68,25 € au lieu de 68,26 €, deux lignes à 34,125 €) ; des lignes dans l'ordre
  // reçu et non par leur ordre ; le taux d'une ligne pris pour celui d'une autre.
  test('plusieurs lignes : chaque ligne arrondie seule et régularisant son propre total de l’année (1 000 € et 1 100 € par an : décembre 83,37 € et 91,63 €), total de la période égal à la somme des lignes, lignes dans leur ordre', () => {
    const e = calculerEcheancier(contrat({ dateDebut: '2027-01-01' }), [
      ligne({ id: 'L1', ordre: 1, designation: 'Supervision', prixUnitaireHt: 1100, tauxTva: 10, dateDebut: '2027-01-01' }),
      ligne({ id: 'L0', ordre: 0, designation: 'Maintenance', prixUnitaireHt: 1000, tauxTva: 20, dateDebut: '2027-01-01' }),
    ], AUJOURDHUI);
    assert.deepEqual(e.periodes.map((p) => p.lignes.map((l) => [l.ordre, l.designation, l.tauxTva, l.montantHt, l.regularisation])), [
      ...Array(11).fill([[0, 'Maintenance', 20, 83.33, false], [1, 'Supervision', 10, 91.67, false]]),
      [[0, 'Maintenance', 20, 83.37, true], [1, 'Supervision', 10, 91.63, true]],
    ]);
    assert.deepEqual(e.periodes.map((p) => p.totalHt), Array(12).fill(175));
    assert.deepEqual([somme(montantsDe(e, 'L0')), somme(montantsDe(e, 'L1'))], [1000, 1100]);
    const demi = calculerEcheancier(contrat({ dateDebut: '2027-04-16' }), [
      mensuelle({ id: 'A', quantite: 1.5, prixUnitaireHt: 45.5, tauxTva: 20, dateDebut: '2027-04-16', dateFin: '2027-04-30' }),
      mensuelle({ id: 'B', ordre: 1, quantite: 1.5, prixUnitaireHt: 45.5, tauxTva: 5.5, dateDebut: '2027-04-16', dateFin: '2027-04-30' }),
    ], AUJOURDHUI);
    assert.deepEqual(resume(demi), [['2027-04-16', '2027-04-30', '2027-04-16', 68.26, [['A', '2027-04-16', '2027-04-30', 34.13, false], ['B', '2027-04-16', '2027-04-30', 34.13, false]]]]);
  });

  // Question 11 « A ». Écarte : une ligne ajoutée en cours de période facturée sur toute la période (T2 : 30,00 €) ; un prorata pris
  // sur les jours de la période (T3 : 41/92 de 30 €, 13,37 € au lieu de 13,23 €) ; une ligne close en cours de période facturée
  // jusqu'à la fin du trimestre (T3 : 30,00 €).
  test('ligne ajoutée en cours de période sans remise : prorata de ses jours dans la période, ses propres dates dans le détail (question 11 « A »)', () => {
    const e = calculerEcheancier(contrat({ periodiciteFacturationMois: 3, dateDebut: '2027-04-01', terme: 'ECHU' }), [
      mensuelle({ id: 'A', prixUnitaireHt: 30, dateDebut: '2027-04-01', dateFin: '2027-09-30' }),
      mensuelle({ id: 'B', ordre: 1, prixUnitaireHt: 10, dateDebut: '2027-05-16', dateFin: '2027-08-10' }),
    ], AUJOURDHUI);
    assert.deepEqual(resume(e), [
      ['2027-04-01', '2027-06-30', '2027-06-30', 105.16, [['A', '2027-04-01', '2027-06-30', 90, false], ['B', '2027-05-16', '2027-06-30', 15.16, false]]],
      ['2027-07-01', '2027-09-30', '2027-09-30', 103.23, [['A', '2027-07-01', '2027-09-30', 90, false], ['B', '2027-07-01', '2027-08-10', 13.23, false]]],
    ]);
  });

  // Écarte : une période vide gardée (total 0,00 €) entre deux lignes ; un échéancier coupé au premier trou.
  test('une période civile sans aucune ligne en cours n’apparaît pas ; la suivante reprend', () => {
    const e = calculerEcheancier(contrat({ periodiciteFacturationMois: 3, dateDebut: '2027-01-01' }), [
      mensuelle({ id: 'A', prixUnitaireHt: 30, dateDebut: '2027-01-01', dateFin: '2027-03-31' }),
      mensuelle({ id: 'B', ordre: 1, prixUnitaireHt: 30, dateDebut: '2027-07-01', dateFin: '2027-09-30' }),
    ], AUJOURDHUI);
    assert.deepEqual(e.periodes.map((p) => [p.debut, p.fin, p.totalHt]), [['2027-01-01', '2027-03-31', 90], ['2027-07-01', '2027-09-30', 90]]);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Statut du contrat, plafond.
  // --------------------------------------------------------------------------------------------------------------------

  // Choix du cadrage K-1a-4. Écarte : un contrat annulé facturé ; un contrat terminé dont l'échéancier serait vidé.
  test('contrat annulé : aucune période (ses lignes ouvertes ignorées), fin d’engagement rappelée ; contrat terminé : échéancier calculé comme actif', () => {
    const c = { dureeEngagementMois: 12, reconductionTacite: false };
    const lignes = [ligne({ dateFin: null }), ligne({ id: 'L1', ordre: 1, dateFin: '2027-12-31' })];
    assert.deepEqual(calculerEcheancier(contrat({ ...c, statut: 'ANNULE' }), lignes, AUJOURDHUI), { finEngagement: '2028-03-14', finFacturation: '2028-03-14', finResiliation: null, calculeJusquAu: null, sansFinConnue: false, periodes: [] });
    const lignesCloses = [ligne({ dateFin: '2027-06-30' })];
    assert.deepEqual(calculerEcheancier(contrat({ statut: 'TERMINE' }), lignesCloses, AUJOURDHUI), calculerEcheancier(contrat({ statut: 'ACTIF' }), lignesCloses, AUJOURDHUI));
    assert.equal(calculerEcheancier(contrat({ statut: 'TERMINE' }), lignesCloses, AUJOURDHUI).periodes.length, 4);
  });

  // Plafond `PLAFOND_MONTANT`. Écarte : un plafond exclusif ; un plafond absent sur le montant d'une ligne ou sur le total de la
  // période ; un calcul en flottants ; un prix de période remisé non borné (3 × 3 333 333 333,34 € = 10 000 000 000,02 €).
  test('plafond : un montant de ligne ou un total de période au-delà de 9 999 999 999,99 € est refusé (EcheancierHorsLimites), le plafond lui-même admis au centime', () => {
    const plafond = (champs) => mensuelle({ prixUnitaireHt: '9999999999.99', dateDebut: '2027-01-01', dateFin: '2027-01-31', ...champs });
    const c = contrat({ dateDebut: '2027-01-01' });
    assert.deepEqual(resume(calculerEcheancier(c, [plafond()], AUJOURDHUI)), [['2027-01-01', '2027-01-31', '2027-01-01', 9999999999.99, [['L0', '2027-01-01', '2027-01-31', 9999999999.99, false]]]]);
    const refus = (e) => e instanceof EcheancierHorsLimites && e.message === MESSAGE_PLAFOND;
    assert.throws(() => calculerEcheancier(c, [plafond({ quantite: '1.001' })], AUJOURDHUI), refus, 'montant de la ligne au-delà du plafond');
    assert.throws(() => calculerEcheancier(c, [plafond(), plafond({ id: 'L1', ordre: 1 })], AUJOURDHUI), refus, 'total de la période au-delà du plafond');
    assert.deepEqual(montantsDe(calculerEcheancier(c, [ligne({ quantite: 12, prixUnitaireHt: '9999999999.99', dateDebut: '2027-01-01', dateFin: '2027-12-31' })], AUJOURDHUI)), Array(12).fill(9999999999.99));
    const trimestre = (prix) => () => calculerEcheancier(abonnement({ dateDebut: '2027-01-01', periodiciteFacturationMois: 3, tauxRemise: 0 }), [mensuelle({ prixUnitaireHt: prix, dateDebut: '2027-01-01', dateFin: '2027-03-31' })], AUJOURDHUI);
    assert.deepEqual(montantsDe(trimestre('3333333333.33')()), [9999999999.99]);
    assert.throws(trimestre('3333333333.34'), refus, 'prix de la période au-delà du plafond');
    assert.deepEqual(montantsDe(calculerEcheancier(c, [mensuelle({ quantite: 0.001, prixUnitaireHt: 0.01, dateDebut: '2027-01-01', dateFin: '2027-01-31' })], AUJOURDHUI)), [0]);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Dernier jour facturé (question 4 « C ») et arrondi commun.
  // --------------------------------------------------------------------------------------------------------------------

  test('dernier jour facturé (réponse 4 « C ») : date de fin la plus tardive des lignes, bornée par la fin d’un engagement sans reconduction ; lignes retirées ou hors engagement ignorées', () => {
    const avec = contrat({ dureeEngagementMois: 12, reconductionTacite: true });
    const sans = contrat({ dureeEngagementMois: 12, reconductionTacite: false });
    const l = (dateDebut, dateFin) => ({ dateDebut, dateFin });
    assert.equal(dernierJourFacture(avec, []), '');
    assert.equal(dernierJourFacture(avec, [l('2027-03-15', '2027-06-30'), l('2027-04-01', '2027-12-31'), l('2027-05-01', '2027-09-30')]), '2027-12-31');
    assert.equal(dernierJourFacture(avec, [l('2027-03-15', '2027-06-30'), l('2027-03-15', null)]), null);
    assert.equal(dernierJourFacture(sans, [l('2027-03-15', null)]), '2028-03-14');
    assert.equal(dernierJourFacture(sans, [l('2027-03-15', '2029-12-31')]), '2028-03-14');
    assert.equal(dernierJourFacture(sans, [l('2027-03-15', '2027-08-31'), l('2028-04-01', '2029-12-31')]), '2027-08-31');
    assert.equal(dernierJourFacture(avec, [l('2027-03-15', '2027-08-31'), l('2028-09-01', '2028-08-31')]), '2027-08-31');
    assert.equal(dernierJourFacture(avec, [l('2028-09-01', '2028-08-31')]), '');
    assert.deepEqual(intervalleFactureLigne(sans, l('2027-04-01', null)), { debut: '2027-04-01', fin: '2028-03-14' });
    assert.deepEqual(intervalleFactureLigne(avec, l('2027-04-01', null)), { debut: '2027-04-01', fin: null });
    assert.deepEqual(intervalleFactureLigne(contrat(), l('2027-01-01', '2027-02-28')), { debut: '2027-03-15', fin: '2027-02-28' });
    assert.deepEqual(intervalleFactureLigne(contrat(), l(new Date('2027-04-01T00:00:00.000Z'), new Date('2027-04-30T00:00:00.000Z'))), { debut: '2027-04-01', fin: '2027-04-30' });
  });

  // Écarte : l'arrondi au pair ; la troncature ; l'arrondi par excès ; un passage par les flottants ; une fraction négative ou nulle.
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
  // Borne de sûreté du calcul (audit des montants de #718, R1) et calendrier borné au 31-12-9999.
  // --------------------------------------------------------------------------------------------------------------------

  // Écarte : une boucle sans fin ; un échéancier démesuré ; une borne exclusive ou décalée d'une période ; un contrat de l'année 9999
  // refusé ou mal calculé (795,70 € du 15-03-9999 au 31-12-9999 ; écarte l'ancienne règle, 800,00 €). Calculs dans un processus à
  // part, borné à 60 s.
  test('borne de sûreté : 1 200 périodes au plus ; une ligne close au 31-12-9999 est refusée (EcheancierHorsLimites) sans bloquer le calcul ; un contrat de l’année 9999 se calcule', () => {
    const module = new URL('../dist/src/domaines/contratsRecurrents/echeancier.js', import.meta.url).href;
    const script = `
      const m = await import(${JSON.stringify(module)});
      const { calculerEcheancier, EcheancierHorsLimites } = m.default ?? m;
      const c = (x = {}) => ({ statut: 'ACTIF', type: 'MAINTENANCE', tauxRemise: null, dateDebut: '2027-01-01', periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, reconductionTacite: null, ...x });
      const l = (x = {}) => ({ id: 'L0', ordre: 0, designation: 'A', quantite: 1, prixUnitaireHt: 30, periodePrix: 'MOIS', prixPeriodeHt: null, tauxTva: 20, dateDebut: '2027-01-01', dateFin: '2126-12-31', ...x });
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
      annee9999: { periodes: 1, premiere: ['9999-03-15', '9999-12-31', '9999-03-15', 795.7], derniere: ['9999-03-15', '9999-12-31', '9999-03-15', 795.7], calculeJusquAu: '9999-12-31' },
      decembre9999: { periodes: 1, premiere: ['9999-12-01', '9999-12-31', '9999-12-31', 30], derniere: ['9999-12-01', '9999-12-31', '9999-12-31', 30], calculeJusquAu: '9999-12-31' },
    });
  });

  // Audit des droits de #718 (R1) : le calendrier s'arrête au 31-12-9999. Montants : décembre 9999 du 01 au 30, 30/31 de 30 € =
  // 29,03 € ; T4 9999 à 1 000 € par an, année entière : régularisation 1 000,00 − 750,00 = 250,00 €.
  test('calendrier borné au 31-12-9999 : contrat et lignes de l’an 9999, ligne ouverte dont l’horizon dépasserait l’an 9999, fin d’engagement au-delà de l’an 9999 bornée au 31-12-9999 ; calcul fini', () => {
    const module = new URL('../dist/src/domaines/contratsRecurrents/echeancier.js', import.meta.url).href;
    const mois = (champs) => ({ periodePrix: 'MOIS', prixUnitaireHt: 30, ...champs });
    const cas = [
      ['mensuel, 30 € par mois du 01-01-9999 au 30-12-9999', { dateDebut: '9999-01-01' }, mois({ dateDebut: '9999-01-01', dateFin: '9999-12-30' }), AUJOURDHUI, [12, '9999-12-30', false, null, null, ['9999-12-01', '9999-12-30', 29.03]]],
      ['mensuel, 30 € par mois du 01-01-9999 au 31-12-9999', { dateDebut: '9999-01-01' }, mois({ dateDebut: '9999-01-01', dateFin: '9999-12-31' }), AUJOURDHUI, [12, '9999-12-31', false, null, null, ['9999-12-01', '9999-12-31', 30]]],
      ['trimestriel, 1 000 € par an du 01-01-9999 au 31-12-9999', { dateDebut: '9999-01-01', periodiciteFacturationMois: 3 }, { dateDebut: '9999-01-01', dateFin: '9999-12-31' }, AUJOURDHUI, [4, '9999-12-31', false, null, null, ['9999-10-01', '9999-12-31', 250]]],
      ['mensuel, ligne ouverte sur un contrat du 01-06-9999', { dateDebut: '9999-06-01' }, mois({ dateDebut: '9999-06-01', dateFin: null }), AUJOURDHUI, [7, '9999-12-31', true, null, null, ['9999-12-01', '9999-12-31', 30]]],
      ['mensuel, ligne ouverte depuis le 01-01-9998, jour du 10-05-9999', { dateDebut: '9998-01-01' }, mois({ dateDebut: '9998-01-01', dateFin: null }), '9999-05-10', [24, '9999-12-31', true, null, null, ['9999-12-01', '9999-12-31', 30]]],
      ['mensuel, ligne ouverte depuis le 01-01-9998, jour du 10-05-9998', { dateDebut: '9998-01-01' }, mois({ dateDebut: '9998-01-01', dateFin: null }), '9998-05-10', [17, '9999-05-31', true, null, null, ['9999-05-01', '9999-05-31', 30]]],
      ['annuel, ligne ouverte depuis le 01-01-9998, jour du 01-02-9998', { dateDebut: '9998-01-01', periodiciteFacturationMois: 12 }, mois({ dateDebut: '9998-01-01', dateFin: null }), '9998-02-01', [2, '9999-12-31', true, null, null, ['9999-01-01', '9999-12-31', 360]]],
      ['mensuel, engagement de 60 mois sans reconduction depuis le 01-01-9998', { dateDebut: '9998-01-01', dureeEngagementMois: 60, reconductionTacite: false }, mois({ dateDebut: '9998-01-01', dateFin: null }), AUJOURDHUI, [24, '9999-12-31', false, '9999-12-31', '9999-12-31', ['9999-12-01', '9999-12-31', 30]]],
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
    assert.deepEqual(engagement, ['9999-12-31', '9999-12-31', '9999-12-30', '9999-12-30', '9999-12-31']);
    assert.equal(dernier, '9999-12-31');
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Comparaison à la règle écrite à part.
  // --------------------------------------------------------------------------------------------------------------------

  // 600 contrats tirés au hasard (graine fixe) : abonnements et contrats de maintenance, début entre 2027 et 2029 (2028 bissextile,
  // débuts au 29, 30, 31, et au premier jour d'un trimestre pour avoir des années entières), chaque périodicité et chaque terme, taux
  // de remise sur les contrats remisables (vide, 0 %, ou de 0,01 % à 99,99 %), sans engagement ou de 12 à 60 mois, avec ou sans
  // reconduction ; une à trois lignes : par mois (prix saisi à la main sur un contrat remisable, de 0 au prix de base de la période),
  // par an pour la maintenance, et par an sur un abonnement (données de test, règle 9) ; quantité au millième, prix au centime
  // (quelques prix annuels de 0,01 € à 0,99 €, dont des seuils du refus Q6) ; lignes retirées, ouvertes ou closes ; contrats actifs,
  // terminés et annulés. Chaque échéancier est comparé en entier à `temoin` (ou le refus `EcheancierHorsLimites` à une régularisation
  // négative du témoin) ; aucun montant rendu n'est négatif, et chaque remise est positive ou nulle.
  test('calcul comparé, sur 600 contrats tirés au hasard, à la règle écrite à part (témoin en entiers exacts) : jamais de montant négatif, remise jamais négative', () => {
    let graine = 0x5e12c;
    const hasard = () => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine / 2147483648; };
    // Lot K-3a-2a : les résiliations sont tirées par un générateur à part, si bien que les contrats tirés avant le lot restent
    // les mêmes ; un contrat sur trois porte une date d'effet, de la veille de son début (aucun jour facturé) à 1 500 jours après.
    let graineResiliation = 0x3a2a;
    const hasardResiliation = () => { graineResiliation = (graineResiliation * 1103515245 + 12345) % 2147483648; return graineResiliation / 2147483648; };
    const entre = (a, b) => a + Math.floor(hasard() * (b - a + 1));
    const choix = (liste) => liste[entre(0, liste.length - 1)];
    const comptes = { periodes: 0, regularisations: 0, remises: 0, prixSaisis: 0, negatifs: 0, sansFin: 0, annules: 0, vides: 0, resilies: 0, coupesParResiliation: 0 };
    for (let n = 0; n < 600; n += 1) {
      const [an, mois] = [entre(2027, 2029), entre(1, 12)];
      const tirage = hasard();
      const debut = tirage < 0.25 ? `${an}-${pad(mois)}-${pad(Math.min(choix([29, 30, 31]), joursMois(an, mois)))}` : tirage < 0.5 ? `${an}-${pad(choix([1, 4, 7, 10]))}-01` : plusJours('2027-01-01', entre(0, 1094));
      const engagement = choix([null, null, 12, 18, 24, 36, 60]);
      const type = choix(['ABONNEMENT', 'MAINTENANCE']);
      const p = choix([1, 3, 6, 12]);
      const terme = choix(['A_ECHOIR', 'A_ECHOIR', 'ECHU']);
      const remisable = type === 'ABONNEMENT' && terme === 'A_ECHOIR' && p > 1;
      const c = contrat({
        statut: hasard() < 0.05 ? 'ANNULE' : hasard() < 0.05 ? 'TERMINE' : 'ACTIF', type, dateDebut: debut, periodiciteFacturationMois: p, terme,
        dureeEngagementMois: engagement, reconductionTacite: engagement === null ? null : hasard() < 0.5,
        tauxRemise: remisable ? choix([null, 0, entre(1, 9999) / 100, entre(1, 9999) / 100]) : null,
      });
      const lignes = [];
      const nombre = entre(1, 3);
      for (let i = 0; i < nombre; i += 1) {
        const dateDebut = plusJours(debut, hasard() < 0.5 ? 0 : entre(0, 500));
        const t = hasard();
        const dateFin = t < 0.3 ? null : t < 0.4 ? plusJours(dateDebut, -1) : plusJours(dateDebut, entre(0, 900));
        const annuelle = type === 'MAINTENANCE' ? hasard() < 0.5 : hasard() < 0.1;
        const prix = annuelle && hasard() < 0.2 ? choix([0.02, 0.06, 0.1, 0.21, 0.32, 0.54, 0.55, 0.05, 0.01, entre(1, 99) / 100]) : entre(0, 2_000_000) / 100;
        const saisi = remisable && !annuelle && hasard() < 0.35 ? entre(0, Math.round(prix * 100) * p) / 100 : null;
        lignes.push(ligne({
          id: `L${i}`, ordre: nombre - 1 - i, designation: `Ligne ${i}`, quantite: entre(1, 25000) / 1000, prixUnitaireHt: prix,
          periodePrix: annuelle ? 'AN' : 'MOIS', prixPeriodeHt: saisi, tauxTva: choix([0, 5.5, 10, 20]), dateDebut, dateFin,
        }));
      }
      // Un contrat sur trente devient une sonde du refus Q6 : maintenance mensuelle ou trimestrielle, ligne à prix annuel couvrant
      // toute l'année civile de son début (01-01), à un prix de seuil.
      if (n % 30 === 0) {
        const debutSonde = `${entre(2027, 2029)}-01-01`;
        Object.assign(c, { type: 'MAINTENANCE', dateDebut: debutSonde, periodiciteFacturationMois: choix([1, 3]), tauxRemise: null, dureeEngagementMois: null, reconductionTacite: null });
        lignes.splice(0, lignes.length, ligne({ prixUnitaireHt: choix([0.02, 0.06, 0.1, 0.54, 0.55, 0.05]), dateDebut: debutSonde, dateFin: choix([null, `${debutSonde.slice(0, 4)}-12-31`]) }));
      }
      if (hasardResiliation() < 1 / 3) c.resiliationEffetLe = plusJours(c.dateDebut, -1 + Math.floor(hasardResiliation() * 1501));
      const aujourdhui = plusJours('2026-06-01', entre(0, 1700));
      const attendu = temoin(c, lignes, aujourdhui);
      const contexte = `contrat ${n} : ${JSON.stringify({ c, lignes, aujourdhui })}`;
      if (attendu.negatif) {
        assert.throws(() => calculerEcheancier(c, lignes, aujourdhui), negatif, contexte);
        comptes.negatifs += 1;
        continue;
      }
      const obtenu = calculerEcheancier(c, lignes, aujourdhui);
      assert.deepEqual(obtenu, attendu, contexte);
      const lignesEcheance = obtenu.periodes.flatMap((x) => x.lignes);
      assert.ok(lignesEcheance.every((l) => l.montantHt >= 0 && l.remiseHt >= 0 && l.montantBaseHt >= l.montantHt), `${contexte} : montants et remises positifs ou nuls`);
      for (const l of lignesEcheance) assert.deepEqual(Object.keys(l).sort(), CLES_LIGNE_ECHEANCE);
      comptes.periodes += obtenu.periodes.length;
      comptes.regularisations += lignesEcheance.filter((l) => l.regularisation).length;
      comptes.remises += lignesEcheance.filter((l) => l.remiseHt > 0).length;
      comptes.prixSaisis += remisable && lignes.some((l) => l.prixPeriodeHt !== null) && obtenu.periodes.length > 0 ? 1 : 0;
      comptes.sansFin += obtenu.sansFinConnue ? 1 : 0;
      comptes.annules += c.statut === 'ANNULE' ? 1 : 0;
      comptes.vides += obtenu.periodes.length === 0 ? 1 : 0;
      comptes.resilies += c.resiliationEffetLe ? 1 : 0;
      // Dernière période coupée par la date d'effet, au jour près, avant la fin de son bloc civil.
      comptes.coupesParResiliation += c.resiliationEffetLe && obtenu.periodes.length > 0 && obtenu.periodes.at(-1).fin === c.resiliationEffetLe
        && obtenu.periodes.at(-1).fin !== blocDe(obtenu.periodes.at(-1).debut, c.periodiciteFacturationMois).fin ? 1 : 0;
    }
    // Le tirage couvre bien les cas : des milliers de périodes, des régularisations, des remises, des prix saisis, des refus Q6,
    // des contrats sans fin connue, annulés et vides.
    assert.ok(comptes.periodes > 3000 && comptes.regularisations > 50 && comptes.remises > 300 && comptes.prixSaisis > 30 && comptes.negatifs > 0
      && comptes.sansFin > 100 && comptes.annules > 10 && comptes.vides > 20 && comptes.resilies > 150 && comptes.coupesParResiliation > 50, JSON.stringify(comptes));
  });
});
