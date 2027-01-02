// Aides communes des tests du sous-lot K-1b-1, facture d'une échéance d'un contrat récurrent, côté serveur (cadrage K-1b
// v4.1 du 11-12-2026, § 3.2 et § 3.3, qui renvoie à la v3 du 05-12-2026 pour ce qui est inchangé). Ce fichier n'est pas un
// fichier de tests (pas de suffixe « .test.mjs ») : le lanceur (run.mjs) ne l'exécute pas. Il sert aux trois fichiers d'API
// du lot (contrats-recurrents-facture-echeance.test.mjs, -brouillon et -registre), et aussi au fichier du correctif NC-A,
// avoir-date-facture-origine.test.mjs (date de la facture d'origine sur le PDF d'un avoir), chacun sur sa propre base jetable.
// Ce dernier y prend le banc et ses aides, sans rien y changer ; il date ses factures d'origine d'un jour passé, émises les
// premières de sa base (voir son en-tête).
//
// Il porte, en un seul endroit, ce qui dépend du contrat de l'API livrée (chemins, champs, messages) : un écart entre le
// code et le cadrage se corrige ici, et se signale dans le compte rendu des tests.
//
// Préalables communs du cadrage (§ 3.2.9, « Préalables communs ») :
//  - dates passées : la date d'une facture n'est jamais future, et le jour de la société est le jour réel
//    (`aujourdhuiSociete`) ; les cas datés de 2027 se transposent en 2025, le cas D de 2028 (bissextile) en 2024 ;
//  - chronologie de la numérotation (toutes origines) : chaque facture émise par ces fichiers est datée du jour de la
//    société, si bien que l'ordre des émissions n'est jamais refusé par la chronologie (date égale admise, « < » strict de
//    factures/routes.ts) ; seul le test qui éprouve la chronologie date un brouillon plus tôt (et, hors du lot K-1b-1, le
//    fichier du correctif NC-A, qui date ses factures de J-3 et les émet avant toute autre facture de sa base) ;
//  - client complet au sens de FE-1c (raison sociale, SIREN, site de facturation), société complète, paramétrage comptable
//    complet (comptes 411, 706, 707, TVA à 20 % et à 10 %), mentions légales publiées avec un texte d'escompte (K-1b Q8,
//    sans réponse : option A) ; réglage des débits à « Non » (K-1b Q1 A ; depuis K-1b Q5 C, lot CR-S1, « Oui » s'émet aussi
//    et se copie `OUI`), sauf dans les tests des débits.
import assert from 'node:assert/strict';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
import pg from 'pg';
import { PDFParse } from 'pdf-parse';
import { empreinteBase, tablesChangees, tablesDeLaBase } from '../matrice-droits/outils.mjs';
import { creerBaseMigree } from './base-modele.mjs';
import { desactiverCommercialObligatoireDevis } from './commercial-devis.mjs';
import { avecOptionsCycleDeVie } from './options-cycle-de-vie.mjs';
import { brancherValidateurFactice } from './validateur-factice.mjs';

export const FUSEAU = 'Europe/Paris';

// ---------------------------------------------------------------------------------------------------------------------
// Contrat de l'API (cadrage v4.1, § 3.2.4 ; à aligner sur le compte rendu du code).
// ---------------------------------------------------------------------------------------------------------------------
// Le paramètre `:periodeDebut` des deux routes nouvelles : le premier jour de la période de l'échéancier. Le cadrage ne fixe
// pas sa forme ; l'échéancier le rend en AAAA-MM-JJ (`periodes[].debut`), et c'est cette forme qui est envoyée.
export const ROUTES = {
  apercu: (contratId, debut) => `/contrats-recurrents/${contratId}/echeances/${debut}/apercu-facture`,
  creation: (contratId, debut) => `/contrats-recurrents/${contratId}/echeances/${debut}/facture`,
  // Le cadrage (§ 3.2.4) nomme la route `PATCH /api/factures/:id/brouillon-echeance` ; le code suit la note N2 du contrôle de
  // cohérence (chemin générique, que FE-2 élargira) : `PATCH /api/factures/:id/brouillon`.
  brouillon: (factureId) => `/factures/${factureId}/brouillon`,
  echeancier: (contratId) => `/contrats-recurrents/${contratId}/echeancier`,
  emission: (factureId) => `/factures/${factureId}/emettre`,
  pdf: (factureId) => `/factures/${factureId}/document.pdf`,
  journal: (factureId) => `/factures/${factureId}/journal`,
};

// Messages exacts, apostrophe typographique, tirés du cadrage (§ 3.2.4, § 3.2.6, § 3.3 de la v3) ou du code existant.
export const REFUS = {
  garde: 'Accès réservé à l’administration et à l’assistante technique.',
  authentification: 'Authentification requise',
  session: 'Session expirée ou invalide',
  contratIntrouvable: 'Contrat récurrent introuvable.',
  factureIntrouvable: 'Facture introuvable.',
  clientIntrouvable: 'Client introuvable.',
  // § 3.2.4, création, point 1 (mêmes refus que POST /api/factures, factures/routes.ts:223-229), sauf l'échéance de paiement :
  // depuis K-1b-3 (cadrage K-1b-3 v2, § 3.8 ; N3 de #822 ; P2 a, choix par défaut, à confirmer), les routes d'échéance (création
  // et mentions du brouillon) disent « L’échéance de paiement ne peut pas précéder la date de la facture. », mots de leurs écrans ;
  // POST /api/factures garde son message (`echeanceAvantEmissionGenerique`).
  dates: 'Les dates doivent être valides au format JJ-MM-AAAA.',
  echeanceAvantEmission: 'L’échéance de paiement ne peut pas précéder la date de la facture.',
  echeanceAvantEmissionGenerique: 'L’échéance ne peut pas précéder la date d’émission.',
  dateFuture: 'La date d’émission ne peut pas être future.',
  // § 3.2.4, création, point 2.
  contratAnnule: 'Un contrat récurrent annulé ne se facture pas.',
  // § 3.2.4, création, point 3.
  echeanceIntrouvable: 'Échéance introuvable dans l’échéancier de ce contrat.',
  tropLong: 'Échéancier trop long : plus de 1 200 périodes à calculer.',
  // § 3.2.4, création, point 4 (V-1). À l'émission (§ 3.2.4, émission, point 2 : « Concordance V-1, comme à la création. 409 »), le
  // cadrage ne donne pas de message propre : seul le début, qui nomme la ligne et la période, est vérifié.
  concordance: (designation, debutFr) => `Les montants déjà facturés de ce contrat ne concordent plus avec son échéancier (ligne « ${designation} », période commençant le ${debutFr}) : aucune facture n’est créée. Signalez-le à l’administration.`,
  concordanceDebut: (designation, debutFr) => `Les montants déjà facturés de ce contrat ne concordent plus avec son échéancier (ligne « ${designation} », période commençant le ${debutFr}) : `,
  // § 3.2.4, création, point 5 (v3, point 4 : texte de la v3, lecture retenue de NK-04).
  avantDatePrevue: (prevueFr) => `La facture de cette échéance est datée au plus tôt du ${prevueFr} (date de facturation prévue).`,
  // § 3.2.4, création, points 6 et 10. Depuis le lot CR-S3 (K-1b Q3, réponse A de Nelson du 13-12-2026, « Q3: A » ; règle « une
  // ligne et une période, une seule facture »), le refus ne vient que quand toutes les lignes de la période ont déjà une facture
  // vivante (texte : choix C6, à confirmer, relevé dans contratsRecurrents/facturation.ts). Avant CR-S3 : « Cette échéance a déjà
  // une facture (brouillon ou émise). »
  dejaFacturee: 'Toutes les lignes de cette échéance ont déjà une facture (brouillon ou émise).',
  // Lot CR-S3 (B2 du contrôle de son cadrage) : date au plus tôt d'une facture complémentaire, à la création et sur le brouillon.
  avantDateComplement: (jourFr) => `La facture complémentaire de cette échéance est datée au plus tôt du ${jourFr} (premier jour facturé de ses lignes).`,
  // § 3.2.4, création, point 7 (v3, point 6).
  totalChange: (calcule, attendu) => `L’échéance a changé depuis l’aperçu (total HT ${calcule} au lieu de ${attendu}) : relisez l’aperçu.`,
  // POST /api/factures, liste des origines (factures/routes.ts:238), inchangée.
  origine: 'L’origine de la facture doit être déclarée et cohérente.',
  // § 3.2.4, modification du brouillon.
  seulBrouillon: 'Seul un brouillon se modifie.',
  datePrestationHorsPeriode: (debutFr, finFr) => `La date de la prestation doit tomber dans la période couverte (du ${debutFr} au ${finFr}).`,
  // QN-1 A (réponse de Nelson du 13-12-2026, « QN-1: A » ; lot CR-S1) : la période couverte d'un brouillon d'échéance reste dans
  // celle de l'échéancier et contient les jours facturés de chaque ligne (textes : choix par défaut, à confirmer, relevés dans
  // contratsRecurrents/facturation.ts).
  periodeHorsEcheancier: (debutFr, finFr) => `La période couverte doit rester dans celle de l’échéancier (du ${debutFr} au ${finFr}).`,
  periodeSansLignes: (debutFr, finFr) => `La période couverte doit contenir les jours facturés de chaque ligne (du ${debutFr} au ${finFr}).`,
  periodeInversee: 'La période couverte commence au plus tard le jour où elle finit.',
  // § 3.2.4, émission, point 3 (K-1b Q8, sans réponse : A).
  escompte: 'Les mentions légales en vigueur ne portent pas de conditions d’escompte : l’administration doit en publier une version qui les indique (écran Mentions & CGV) avant d’émettre une facture d’échéance.',
  // § 3.2.6 (K-1b Q1 A ; le refus de « Oui » est retiré par K-1b Q5 C, lot CR-S1 : voir RAPPEL_MENTION_DEBITS, plus bas).
  debitsNonRenseigne: 'Renseignez le réglage « Option pour les débits » de la société (super administrateur) avant d’émettre une facture d’échéance.',
  // Émission existante (factures/emission.ts). Émission manuelle : depuis le lot V1 de #352 (cadrage v2, « Textes »), le refus
  // renvoie à l'abandon (état d'avant : « … Ce brouillon ne peut plus être numéroté. »).
  chronologie: (limiteFr) => `La numérotation est chronologique : la dernière facture émise porte la date du ${limiteFr}. Ce brouillon ne peut plus être numéroté : abandonnez-le, puis recréez la facture.`,
  emissionNonBrouillon: 'Seul un brouillon peut être émis.',
  // § 3.2.3, paramètre `mentionRegularisation`.
  jeton: 'Le texte de la mention de régularisation n’admet que le repère {prix annuel}, une fois au plus.',
  // Même paramètre : longueur, caractère de contrôle ou de mise en forme invisible (\p{Cc}, \p{Cf}) ; message du code existant.
  mentionTexte: 'Le texte de la mention de régularisation doit contenir de 1 à 300 caractères, sans caractère de contrôle.',
  // § 3.2.4, gardes du registre (v3, inchangées, et borne corrigée de la v4).
  contratFacture: 'Ce contrat a une facture d’échéance : il ne se modifie plus.',
  // Ajout d'une ligne depuis le lot CR-S3 (K-1b Q3 A, borne restrictive C4 ; texte N5 du contrôle de son cadrage) : au plus tôt
  // le premier jour de la dernière période qui porte une échéance facturée non annulée. Avant CR-S3 (option C, borne du bloc
  // civil) : « Le contrat est facturé jusqu’au … : la ligne commence au plus tôt le …. »
  ligneAvantFacture: (borneFr) => `Le contrat est facturé pour la période qui commence le ${borneFr} : une ligne nouvelle commence au plus tôt ce jour-là ; sa part de cette période se facture par une facture complémentaire.`,
  // Même borne en base (garder_ligne_contrat_recurrent_facturee, migration 20261215210000).
  ligneAvantFactureBase: (borneFr) => `Ligne de contrat récurrent : le contrat est facturé pour la période qui commence le ${borneFr} ; une ligne nouvelle commence au plus tôt ce jour-là.`,
  clotureAvantFacture: (finFr) => `Cette ligne est facturée jusqu’au ${finFr} : sa date de fin ne peut pas être antérieure.`,
  // Lot CR-S2 (B5 du contrôle de son cadrage, #827) : le texte distingue le brouillon, qui s'abandonne depuis Factures, de la
  // facture émise, qui s'annule par un avoir (texte : choix par défaut C6, à confirmer, relevé dans
  // contratsRecurrents/facturation.ts). Avant CR-S2 : « … : annulez-la d’abord par un avoir. »
  annulationContrat: 'Ce contrat a une facture d’échéance non annulée : abandonnez d’abord son brouillon (écran Factures), ou annulez par un avoir la facture émise.',
  // Annulation existante d'une facture à 0,00 € (factures/routes.ts, ZERO_TOTAL).
  annulationZero: 'Une facture à 0,00 € ne s’annule pas : Iris n’émet pas d’avoir à 0,00 €. Elle reste émise, sans rien à payer.',
};

// Option pour les débits « Oui » (K-1b Q5, réponse C de Nelson du 13-12-2026, « Q5: C » ; B1 du contrôle du cadrage CR-S1) :
// l'émission n'est plus refusée ; l'aperçu porte ce rappel, sans refus, sous le code RAPPEL_MENTION_DEBITS (texte : choix par
// défaut, à confirmer, relevé dans contratsRecurrents/facturation.ts).
// Lot CR-S3 (K-1b Q3 A ; point 7 du cadrage, texte C6, à confirmer) : rappel sans refus de l'aperçu d'une facture
// complémentaire, code FACTURE_COMPLEMENTAIRE.
export const RAPPEL_FACTURE_COMPLEMENTAIRE = 'Cette échéance a déjà une facture : celle-ci facture à part les seules lignes qui n’y figurent pas.';
export const RAPPEL_MENTION_DEBITS = 'La société a opté pour le paiement de la TVA d’après les débits : vérifiez que les mentions légales en vigueur portent la mention « Option pour le paiement de la taxe d’après les débits ».';

// Textes imprimés (§ 3.2.3 et § 3.2.5). Défaut de la mention de régularisation : texte (a') de l'avis de l'expert-comptable sur
// #821, retenu par Nelson le 13-12-2026 (K-1b Q2, « Q2: a' » ; lot CR-S1), à la place de (c), « Régularisation de fin d'année
// (prix annuel : {prix annuel} HT) », livré sans réponse ; le jeton est remplacé par formatMontantFacture(prixAnnuelHt).
export const MENTION_REGULARISATION_DEFAUT = 'Régularisation de fin d’année : cette échéance porte l’écart d’arrondi entre le prix annuel de {prix annuel} HT et les autres échéances de l’année.';
// Unité de la ligne d'une facture d'échéance (FE-2b Q4, réponse A de Nelson du 13-12-2026 ; lot CR-S1) : texte fixe dès la
// création, imprimé après la quantité (« 1 période »).
export const UNITE_LIGNE_ECHEANCE = 'période';
export const TEXTES = {
  periodeCouverte: (debutFr, finFr) => `Période couverte : du ${debutFr} au ${finFr}`,
  datePrestation: (jourFr) => `Date de la prestation : ${jourFr}`,
  // Sous-ligne d'une ligne remisée ou d'une quantité différente de 1 (§ 3.2.5) : « 3 × 100,00 € HT par mois · Prix de base
  // 900,00 € HT · Remise pour paiement d'avance 27,00 € HT · Prix net 873,00 € HT ».
  quantitePrix: (quantiteFr, prix, periode) => `${quantiteFr} × ${prix} HT par ${periode}`,
  baseRemiseNet: (base, remise, net) => `Prix de base ${base} HT · Remise pour paiement d’avance ${remise} HT · Prix net ${net} HT`,
  regularisation: (prixAnnuel) => MENTION_REGULARISATION_DEFAUT.replace('{prix annuel}', prixAnnuel),
  escompte: (texte) => `Escompte : ${texte}`,
};

// ---------------------------------------------------------------------------------------------------------------------
// Témoin des montants, en décimal exact (BigInt), hors de l'application (aucun import du code).
// ---------------------------------------------------------------------------------------------------------------------
// Règle des montants de Nelson du 05-12-2026 (« Prix d'une période = prix mensuel × nombre de mois × (1 − remise), arrondi une
// seule fois. » ; « Une période incomplète (début ou fin en cours de période) est au prorata des jours de cette période,
// jamais des jours de l'année. ») et Q4 A du 06-12-2026 (fraction F mois par mois) ; arrondi au centime le plus proche, demi
// au-dessus ; TVA par taux sur la base HT cumulée du taux (règle existante des factures).
export const exact = {
  // Montant décimal écrit en texte (« 49,50 », « 1000.02 ») en unités de 10^-echelle.
  unites: (texte, echelle) => {
    const [entier, fraction = ''] = String(texte).replace(',', '.').split('.');
    assert.ok(fraction.length <= echelle, `${texte} : plus de ${echelle} décimales`);
    return BigInt(entier) * 10n ** BigInt(echelle) + BigInt((fraction + '0'.repeat(echelle)).slice(0, echelle));
  },
  // Arrondi d'une fraction positive n / d, demi au-dessus.
  arrondi: (n, d) => (2n * n + d) / (2n * d),
  // Lectures écartées : troncature, et arrondi au pair (demi vers le centime pair).
  tronque: (n, d) => n / d,
  auPair: (n, d) => {
    const q = n / d; const r = n - q * d;
    if (2n * r < d) return q;
    if (2n * r > d) return q + 1n;
    return q % 2n === 0n ? q : q + 1n;
  },
  // Fraction F de mois couverts du jour `debut` au jour `fin` (AAAA-MM-JJ, inclus), mois par mois : [numérateur, dénominateur].
  fraction: (debut, fin) => {
    let n = 0n; let d = 1n;
    let curseur = debut;
    while (curseur <= fin) {
      const [a, m] = curseur.split('-').map(Number);
      const joursMois = new Date(Date.UTC(a, m, 0)).getUTCDate();
      const finMois = `${a}-${String(m).padStart(2, '0')}-${String(joursMois).padStart(2, '0')}`;
      const borne = finMois < fin ? finMois : fin;
      const couverts = BigInt(Math.round((Date.parse(`${borne}T00:00:00Z`) - Date.parse(`${curseur}T00:00:00Z`)) / 86_400_000) + 1);
      n = n * BigInt(joursMois) + couverts * d;
      d *= BigInt(joursMois);
      if (borne >= fin) break;
      const lendemain = new Date(Date.parse(`${borne}T00:00:00Z`) + 86_400_000);
      curseur = lendemain.toISOString().slice(0, 10);
    }
    return [n, d];
  },
  // Abonnement, prix par mois : HT = arrondi(q × pu × F × (1 − t)), base = arrondi(q × pu × F) ; q en millièmes, pu en centimes,
  // t en centièmes de pour cent. Rend des centimes.
  abonnement: ({ quantite = '1', prix, taux = '0', debut, fin }, arrondir = exact.arrondi) => {
    const [n, d] = exact.fraction(debut, fin);
    const qp = exact.unites(quantite, 3) * exact.unites(prix, 2);
    const t = exact.unites(taux, 2);
    return { ht: arrondir(qp * n * (10000n - t), 1000n * d * 10000n), base: arrondir(qp * n, 1000n * d) };
  },
  // Abonnement au prix de période saisi `prixPeriode` (par unité, contrat remisable de `periodicite` mois P ; le taux du contrat
  // ne s'y applique pas) : HT = arrondi(q × prix saisi × F / P), base = arrondi(q × pu × F), la remise valant base − HT ; le prix
  // saisi vaut au prorata, au même rapport que sur une période entière (Q9 et Q7, option A, du 06-12-2026 ; « Remise au prorata,
  // même taux », réponse de Nelson du 23-12-2026). Rend des centimes.
  prixSaisi: ({ quantite = '1', prixPeriode, prix, periodicite, debut, fin }, arrondir = exact.arrondi) => {
    const [n, d] = exact.fraction(debut, fin);
    const q = exact.unites(quantite, 3);
    return { ht: arrondir(q * exact.unites(prixPeriode, 2) * n, 1000n * d * BigInt(periodicite)), base: arrondir(q * exact.unites(prix, 2) * n, 1000n * d) };
  },
  // Maintenance, prix par an A = q × pu : part = arrondi(A / 12 × F). Rend des centimes.
  partAnnuelle: ({ quantite = '1', prix, debut, fin }, arrondir = exact.arrondi) => {
    const [n, d] = exact.fraction(debut, fin);
    return arrondir(exact.unites(quantite, 3) * exact.unites(prix, 2) * n, 1000n * 12n * d);
  },
  prixAnnuel: ({ quantite = '1', prix }) => exact.arrondi(exact.unites(quantite, 3) * exact.unites(prix, 2), 1000n),
  // TVA d'une base HT (centimes) au taux (« 20 », « 5,5 ») : arrondi(base × taux / 100).
  tva: (base, taux, arrondir = exact.arrondi) => arrondir(base * exact.unites(taux, 3), 100000n),
  // Texte d'un montant en euros, comme formatMontantFacture : « 1 000,00 € » (espace fine des milliers remplacée par une
  // espace ordinaire, comme dans le texte lu d'un PDF).
  texte: (centimes) => `${(Number(centimes) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`.replace(/\s/g, ' '),
};
// Nombre (lu en base ou dans une réponse) → centimes, sans flottant dans la comparaison : la valeur est relue en texte à deux
// décimales (une colonne Decimal(12,2) n'en a pas davantage).
export const centimes = (valeur) => exact.unites(typeof valeur === 'string' ? valeur : Number(valeur).toFixed(2), 2);

// Dates : AAAA-MM-JJ ↔ JJ-MM-AAAA.
export const fr = (iso) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
export const iso = (jourFr) => `${jourFr.slice(6, 10)}-${jourFr.slice(3, 5)}-${jourFr.slice(0, 2)}`;
export const lendemain = (jourIso) => new Date(Date.parse(`${jourIso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
export const veille = (jourIso) => new Date(Date.parse(`${jourIso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
// Jour civil de la société (Europe/Paris), comme aujourdHuiEntreprise.
export const jourSociete = (instant = new Date()) => {
  const parties = new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  const v = (t) => parties.find((p) => p.type === t).value;
  return `${v('year')}-${v('month')}-${v('day')}`;
};
// Date-seule lue en base (minuit UTC) → AAAA-MM-JJ.
export const jourDe = (valeur) => (valeur === null || valeur === undefined ? valeur : (valeur instanceof Date ? valeur.toISOString() : String(valeur)).slice(0, 10));

// Texte d'un PDF, espaces regroupées (une ligne repliée se relit d'un seul tenant), sans les séparateurs de page.
export async function texteDuPdf(octets) {
  const lecteur = new PDFParse({ data: new Uint8Array(octets) });
  try {
    const { text } = await lecteur.getText();
    return text.split('\n').filter((l) => !/^-- \d+ of \d+ --$/.test(l.trim())).join('\n').replace(/\s+/g, ' ').trim();
  } finally { await lecteur.destroy(); }
}
export const aplatir = (texte) => String(texte).replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------------------------------------------------
// Banc d'essai : base jetable propre au fichier, application montée en mémoire, comptes, société, paramétrage comptable,
// mentions légales, clients. Inscrit ses `before` et `after` dans le `describe` appelant.
// ---------------------------------------------------------------------------------------------------------------------
// Comptes : l'administration (super administrateur par l'accès de secours, administrateur, administrateur aussi commercial,
// directeur), deux assistantes techniques (périmètre du poste, non nominatif : correctif T1 de la v3), et les sept autres types.
export const ADMINISTRATION = ['SA', 'AD', 'AD-COM', 'DIR'];
export const ASSISTANTES = ['AT', 'AT2'];
export const AUTRES_TYPES = ['CT', 'RESP', 'DC', 'AC', 'CPT', 'TECH', 'COM'];
const ROLES = {
  AD: ['ADMIN'], 'AD-COM': ['ADMIN', { estCommercial: true }], DIR: ['DIRECTEUR'], AT: ['ASSISTANTE_TECHNIQUE'], AT2: ['ASSISTANTE_TECHNIQUE'],
  CT: ['CONDUCTEUR_TRAVAUX'], RESP: ['RESPONSABLE'], DC: ['DIRECTEUR_COMMERCIAL'], AC: ['ASSISTANTE_COMMERCIALE'], CPT: ['COMPTABLE'], TECH: ['TECHNICIEN'], COM: ['COMMERCIAL'],
};
export const ESCOMPTE = 'TEST Pas d’escompte pour paiement anticipé.';
// Indemnité forfaitaire pour frais de recouvrement (lot FE-2c-1, cadrage FE-2c, § 2.5 ; Q10 A de Nelson du 06-12-2026) :
// depuis FE-2c-1, toute version nouvelle créée par l'API porte les cinq textes.
export const INDEMNITE = 'TEST Indemnité forfaitaire pour frais de recouvrement : texte de test.';

export function banc(nomCourt) {
  const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
  const source = new URL(TEST_DATABASE_URL);
  // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
  const nomBase = `iris_test_k1b1_${nomCourt}_${randomBytes(5).toString('hex')}`;
  const maintenancePg = new URL(source); maintenancePg.pathname = '/postgres';
  const cible = new URL(source); cible.pathname = `/${nomBase}`;
  const administrationPg = new pg.Client({ connectionString: maintenancePg.toString() });
  const NOMS_ENVIRONNEMENT = ['DATABASE_URL', 'NODE_ENV', 'JWT_SECRET', 'BREAK_GLASS_EMAIL', 'BREAK_GLASS_TOKEN', 'SUPERADMIN_EMAILS', 'AZURE_TENANT_ID', 'AZURE_CLIENT_ID'];
  const environnementAvant = {};
  let baseCreee = false;
  let tables = [];
  let rang = 0;

  const b = {
    nomBase, comptes: {}, cles: {}, jour: null, app: null, request: null, prisma: null, appPrisma: null, sql: null, jwt: null, secours: null, client: null, mentions: null,
    suffixe: () => `${Date.now().toString(36)}${(rang += 1)}${randomBytes(2).toString('hex')}`,
  };
  const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
  b.entete = entete;
  // Jetons sans expiration : requireAuth relit le compte et son rôle en base à chaque requête.
  b.par = (code) => (code === 'SA' ? b.secours.auth : b.comptes[code].auth);

  // --- Appels ---
  b.appeler = (methode, chemin, corps, auth = b.par('SA')) => {
    const requete = b.request(b.app)[methode](`/api${chemin}`);
    if (auth) requete.set(auth);
    if (methode === 'get') return chemin.endsWith('.pdf') ? requete.buffer(true).parse((res, fin) => { const morceaux = []; res.on('data', (m) => morceaux.push(m)); res.on('end', () => fin(null, Buffer.concat(morceaux))); }) : requete;
    return requete.send(corps ?? {});
  };
  b.ok = async (reponse, statut = 200) => {
    const res = await reponse;
    assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${res.status} ${Buffer.isBuffer(res.body) ? '' : JSON.stringify(res.body)}`);
    return res.body;
  };

  // --- État de la base : empreinte de toute la base (chaque table, contenu compris) ---
  b.empreinte = () => empreinteBase(b.prisma, tables, { colonnesIgnorees: { ApiAccessKey: ['dernierUsageLe'] } });
  // Refus sans écriture : statut et message exacts, puis empreinte inchangée.
  b.refuse = async (appel, statut, message, quoi) => {
    const avant = await b.empreinte();
    const res = await appel();
    assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
    if (message !== undefined) assert.equal(res.body?.error, message, `${quoi} : message`);
    assert.deepEqual(tablesChangees(avant, await b.empreinte()), [], `${quoi} : rien ne doit être écrit`);
    return res;
  };
  // Lecture sans écriture (aperçu, échéancier, PDF, journal).
  b.sansEcriture = async (appel, statut, quoi) => {
    const avant = await b.empreinte();
    const res = await appel();
    assert.equal(res.status, statut, `${quoi} : ${res.status} ${Buffer.isBuffer(res.body) ? '' : JSON.stringify(res.body)}`);
    assert.deepEqual(tablesChangees(avant, await b.empreinte()), [], `${quoi} : une lecture n’écrit rien`);
    return res.body;
  };

  // --- Données ---
  b.sirenLibre = () => String(randomInt(100_000_000, 1_000_000_000));
  // Client complet au sens de FE-1c : raison sociale, SIREN, site de facturation avec adresse.
  b.nouveauClient = async (libelle = 'client') => {
    let client;
    for (let essai = 1; ; essai += 1) {
      const res = await b.appeler('post', '/clients', { raisonSociale: `TEST K-1b-1 ${libelle} ${b.suffixe()}`, siren: b.sirenLibre() });
      if (res.status === 409 && essai < 5) continue;
      assert.equal(res.status, 201, JSON.stringify(res.body));
      client = res.body;
      break;
    }
    await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: `TEST Facturation ${libelle}`, adresse: '3 rue des Échéances', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
    return client;
  };
  // Ligne de contrat : chaque champ écrit (aucune valeur par défaut côté serveur), dates JJ-MM-AAAA.
  b.ligne = (extra = {}) => ({ designation: `TEST L ${b.suffixe()}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025', ...extra });
  // Contrat récurrent sans engagement, à échoir, mensuel par défaut ; `tauxRemise` toujours écrit (null hors abonnement remisable).
  // Lot K-3a-1 : préavis, durée de reconduction et régime du client complétés par `avecOptionsCycleDeVie` (valeurs de banc).
  b.creerContrat = async ({ client = b.client, auth = b.par('SA'), lignes = [], ...extra } = {}) => b.ok(b.appeler('post', '/contrats-recurrents', avecOptionsCycleDeVie({
    clientId: client.id, type: 'ABONNEMENT', libelle: `TEST Contrat K-1b-1 ${b.suffixe()}`, dateDebut: '01-01-2025',
    periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, ...extra, lignes,
  }, client.typeClient), auth), 201);
  b.ajouterLigne = (contratId, ligne, auth = b.par('SA')) => b.appeler('post', `/contrats-recurrents/${contratId}/lignes`, { ...ligne, motif: 'TEST ajout de la ligne' }, auth);
  b.cloturerLigne = (contratId, ligneId, dateFin, auth = b.par('SA')) => b.appeler('post', `/contrats-recurrents/${contratId}/lignes/${ligneId}/cloture`, { dateFin, motif: 'TEST clôture de la ligne' }, auth);
  b.modifierContrat = (contratId, corps, auth = b.par('SA')) => b.appeler('patch', `/contrats-recurrents/${contratId}`, { motif: 'TEST modification du contrat', ...corps }, auth);
  b.changerStatut = (contratId, statut, auth = b.par('SA')) => b.appeler('patch', `/contrats-recurrents/${contratId}/statut`, { statut, motif: `TEST passage à ${statut}` }, auth);
  b.echeancier = (contratId, auth = b.par('SA')) => b.ok(b.appeler('get', ROUTES.echeancier(contratId), undefined, auth));
  b.periode = async (contratId, debut) => {
    const e = await b.echeancier(contratId);
    const p = e.periodes.find((x) => x.debut === debut);
    assert.ok(p, `période du ${debut} absente de l’échéancier : ${e.periodes.map((x) => x.debut).join(', ')}`);
    return p;
  };

  // --- Facture d'une échéance ---
  b.apercu = (contratId, debut, auth = b.par('SA')) => b.appeler('get', ROUTES.apercu(contratId, debut), undefined, auth);
  b.creer = (contratId, debut, corps = {}, auth = b.par('SA')) => b.appeler('post', ROUTES.creation(contratId, debut), { dateEmission: fr(b.jour), dateEcheance: fr(b.jour), ...corps }, auth);
  // Création admise : l'aperçu lu par son auteur, puis la création au total HT de cet aperçu.
  b.facturer = async (contratId, debut, { auth = b.par('SA'), ...corps } = {}) => {
    const apercu = await b.ok(b.apercu(contratId, debut, auth));
    return b.ok(b.creer(contratId, debut, { totalHtAttendu: apercu.totalHt, ...corps }, auth), 201);
  };
  b.emettre = (factureId, auth = b.par('SA')) => b.appeler('post', ROUTES.emission(factureId), {}, auth);
  b.emise = async (factureId, auth = b.par('SA')) => b.ok(b.emettre(factureId, auth));
  b.modifierBrouillon = (factureId, corps, auth = b.par('SA')) => b.appeler('patch', ROUTES.brouillon(factureId), corps, auth);
  b.pdf = async (factureId, auth = b.par('SA')) => texteDuPdf(await b.ok(b.appeler('get', ROUTES.pdf(factureId), undefined, auth)));
  b.journal = (factureId, auth = b.par('SA')) => b.ok(b.appeler('get', ROUTES.journal(factureId), undefined, auth));
  b.avoirTotal = (factureId, auth = b.par('SA')) => b.appeler('post', `/factures/${factureId}/annuler`, {}, auth);
  b.avoirPartiel = (factureId, lignes, auth = b.par('SA')) => b.appeler('post', `/factures/${factureId}/avoirs`, { lignes }, auth);
  // Facture « Hors affaire » d'une autre origine (critère 14, « Une facture d'une autre origine s'émet comme avant »).
  b.factureHorsAffaire = (auth = b.par('SA'), client = b.client) => b.ok(b.appeler('post', '/factures', {
    clientId: client.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST facture hors affaire K-1b-1',
    lignes: [{ designation: 'TEST Prestation hors affaire', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }],
  }, auth), 201);

  // --- Lecture directe en base (SQL brut : indépendante des noms du client Prisma) ---
  // Montants relus en texte (numeric::text) et dates en texte (date::text, AAAA-MM-JJ) : aucun flottant, aucun fuseau.
  b.facture = async (id) => (await b.sql.query(`SELECT "id", "type", "statut", "origine", "numero", "contratRecurrentId", "echeanceDebut"::text, "periodeDebut"::text,
    "periodeFin"::text, "datePrestation"::text, "dateEmission"::date::text AS "dateEmission", "dateEcheance"::date::text AS "dateEcheance", "totalHt"::text, "totalTva"::text,
    "totalTtc"::text, "mentionRegularisation", "optionDebitsEmission", "creeParType", "factureOrigineId", "estAvoirAnnulation", "mentionsLegalesVersionId"
    FROM "Facture" WHERE "id" = $1`, [id])).rows[0];
  b.lignesFacture = async (id) => (await b.sql.query(`SELECT "id", "ordre", "designation", "nature", "quantite"::text, "prixUnitaireHt"::text, "tauxTva"::text, "totalHt"::text,
    "totalTtc"::text FROM "FactureLigne" WHERE "factureId" = $1 ORDER BY "ordre"`, [id])).rows;
  b.ventilation = async (id) => (await b.sql.query(`SELECT "tauxTva"::text, "totalHt"::text, "totalTva"::text, "totalTtc"::text FROM "FactureVentilationTva"
    WHERE "factureId" = $1 ORDER BY "tauxTva"`, [id])).rows;
  const COLONNES_ECHEANCE = `"id", "contratRecurrentId", "contratRecurrentLigneId", "factureId", "factureLigneId", "periodeDebut"::text, "periodeFin"::text,
    "dateFacturationPrevue"::text, "debut"::text, "fin"::text, "montantBaseHt"::text, "remiseHt"::text, "montantHt"::text, "regularisation", "quantite"::text, "unite",
    "prixUnitaireHt"::text, "periodePrix", "prixAnnuelHt"::text, "annulee", "createdById"`;
  b.echeancesDeFacture = async (id) => (await b.sql.query(`SELECT ${COLONNES_ECHEANCE} FROM "EcheanceFacturee" WHERE "factureId" = $1 ORDER BY "debut", "contratRecurrentLigneId"`, [id])).rows;
  b.echeancesDuContrat = async (contratId) => (await b.sql.query(`SELECT ${COLONNES_ECHEANCE} FROM "EcheanceFacturee" WHERE "contratRecurrentId" = $1 ORDER BY "periodeDebut", "debut", "id"`, [contratId])).rows;
  b.facturesDuContrat = async (contratId) => (await b.sql.query(`SELECT "id", "type", "statut", "numero", "echeanceDebut"::text, "totalHt"::text FROM "Facture"
    WHERE "contratRecurrentId" = $1 ORDER BY "createdAt", "id"`, [contratId])).rows;
  // Somme exacte, en base, des montants figés non annulés d'un contrat sur une année (V-1) : numeric::text.
  b.sommeFigee = async (contratId, annee) => (await b.sql.query(`SELECT coalesce(sum("montantHt"), 0)::text AS s FROM "EcheanceFacturee"
    WHERE "contratRecurrentId" = $1 AND NOT "annulee" AND extract(year FROM "periodeDebut") = $2`, [contratId, annee])).rows[0].s;
  b.journalEnBase = async (id) => (await b.sql.query('SELECT "action", "detail", "acteurId" FROM "JournalFacture" WHERE "factureId" = $1 ORDER BY "createdAt", "id"', [id])).rows;
  b.sequence = async (annee) => (await b.sql.query('SELECT "dernierNumero" FROM "SequenceFacture" WHERE "annee" = $1', [annee])).rows[0]?.dernierNumero ?? 0;
  // Essai SQL dans une transaction toujours annulée : rend l'erreur PostgreSQL ({ code, constraint, message }) ou null.
  b.essaiSql = async (requetes, { immediat = true } = {}) => {
    const connexion = await b.pool.connect();
    try {
      await connexion.query('BEGIN');
      for (const [texte, valeurs] of requetes) await connexion.query(texte, valeurs);
      if (immediat) await connexion.query('SET CONSTRAINTS ALL IMMEDIATE');
      return null;
    } catch (erreur) {
      return { code: erreur.code, constraint: erreur.constraint, message: erreur.message };
    } finally {
      await connexion.query('ROLLBACK').catch(() => {});
      connexion.release();
    }
  };

  // --- Mentions légales ---
  // Version créée par l'API avec les cinq textes (FE-2c-1, Q10 A), puis publiée par l'API. Une version sans escompte
  // (`escompte: null`) ne se crée plus par l'API depuis FE-2c-1 : elle s'écrit en base, sans escompte ni indemnité, comme une
  // version d'avant le lot (les versions existantes ne changent pas, cadrage FE-2c, § 2.5), puis se publie par l'API.
  b.publierMentions = async ({ escompte = ESCOMPTE, nom = 'mentions' } = {}) => {
    const textes = { mentions: `TEST ${nom} K-1b-1`, cgv: `TEST CGV ${nom} K-1b-1`, penalites: `TEST pénalités ${nom} K-1b-1` };
    let version;
    if (escompte) {
      version = await b.ok(b.appeler('post', '/mentions-legales', { ...textes, escompte, indemniteForfaitaire: INDEMNITE }), 201);
    } else {
      const derniere = await b.prisma.mentionsLegalesVersion.aggregate({ _max: { version: true } });
      version = await b.prisma.mentionsLegalesVersion.create({ data: { version: (derniere._max.version || 0) + 1, ...textes } });
    }
    await b.ok(b.appeler('post', `/mentions-legales/${version.version}/publier`));
    return version;
  };
  b.republier = (version) => b.ok(b.appeler('post', `/mentions-legales/${version.version}/publier`));
  b.reglerDebits = (optionDebits) => b.ok(b.appeler('put', '/company', { optionDebits }));

  // Lot FE-3c-2 (précisions v2 de FE-3c, N4) : faux validateur officiel de la facture électronique, « valide », démarré pour le
  // fichier, EFACTURE_VALIDATEUR_URL posée sur lui et délai par défaut (aides/validateur-factice.mjs) : un fichier qui active le
  // contrôle de la facture électronique émet une pièce du circuit comme avant le lot. Les tests du lot le règlent par
  // `b.validateur` (validateur-officiel-fe3c2.test.mjs).
  b.validateur = brancherValidateurFactice();

  before(async () => {
    assert.ok(['127.0.0.1', 'localhost'].includes(source.hostname), 'seul un PostgreSQL local est autorisé');
    assert.notEqual(source.pathname.slice(1), nomBase);
    await administrationPg.connect();
    // Copie de la base modèle migrée une fois, sous verrou (mesure 3 du 12-12-2026, aides/base-modele.mjs).
    await creerBaseMigree(administrationPg, nomBase);
    baseCreee = true;
    for (const nom of NOMS_ENVIRONNEMENT) environnementAvant[nom] = process.env[nom];
    delete process.env.AZURE_TENANT_ID;
    delete process.env.AZURE_CLIENT_ID;
    process.env.DATABASE_URL = cible.toString();
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'secret-de-test-uniquement';
    process.env.BREAK_GLASS_EMAIL = 'secours@iris.test';
    process.env.BREAK_GLASS_TOKEN = 'jeton-de-secours-de-test-au-moins-32-caracteres';
    process.env.SUPERADMIN_EMAILS = 'secours@iris.test';
    b.request = (await import('supertest')).default;
    const serveur = await import('../../dist/index.js');
    b.app = serveur.app;
    b.appPrisma = serveur.prisma;
    const { PrismaClient } = await import('@prisma/client');
    b.prisma = new PrismaClient({ datasources: { db: { url: cible.toString() } } });
    b.pool = new pg.Pool({ connectionString: cible.toString(), max: 4 });
    b.sql = b.pool;
    b.jwt = (await import('jsonwebtoken')).default;
    await serveur.initDb();
    await serveur.ensureSuperAdmins();
    // Sous-lot I-1c (#1080) : les fichiers du banc signent des devis sans commercial alors que ses comptes comptent un
    // commercial ; le réglage « commercial obligatoire pour signer un devis », activé par défaut, est désactivé sur la base du
    // fichier (comportement d'avant le lot ; aides/commercial-devis.mjs).
    await desactiverCommercialObligatoireDevis(b.prisma);
    const connexion = await b.request(b.app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
    assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
    const secours = await b.prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' }, select: { id: true, name: true, role: true } });
    assert.equal(secours.role, 'SUPERADMIN', 'le compte de secours est super administrateur');
    b.secours = { ...secours, auth: entete(connexion.body.token) };
    for (const [code, [role, extra = {}]] of Object.entries(ROLES)) {
      const s = b.suffixe();
      const compte = await b.prisma.user.create({ data: { email: `k1b1.${code.toLowerCase()}.${s}@iris.test`, name: `TEST K-1b-1 ${code} ${s}`, role, ...extra } });
      b.comptes[code] = { ...compte, auth: entete(b.jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    }
    // Société complète (identité de l'émetteur), fuseau de Paris, option pour les débits à « Non ».
    await b.ok(b.appeler('put', '/company', { raisonSociale: 'TEST Émetteur K-1b-1', siret: '73282932000074', adresse: '1 place des Contrats', codePostal: '14000', ville: 'Caen', fuseauHoraire: FUSEAU, optionDebits: false }));
    await b.ok(b.appeler('get', '/parametres'));
    // Paramétrage comptable complet : clients, ventes de prestations et d'articles, TVA à 20 % et à 10 %, journal des ventes.
    const compte = (code, libelle, nature) => b.ok(b.appeler('post', '/comptabilite/comptes', { code, libelle, nature }), 201);
    const clients = await compte('411000', 'TEST Clients K-1b-1', 'ACTIF');
    const prestations = await compte('706000', 'TEST Prestations K-1b-1', 'PRODUIT');
    const articles = await compte('707000', 'TEST Articles K-1b-1', 'PRODUIT');
    const tva20 = await compte('445710', 'TEST TVA 20 K-1b-1', 'TVA');
    const tva10 = await compte('445711', 'TEST TVA 10 K-1b-1', 'TVA');
    const motif = 'TEST paramétrage comptable du lot K-1b-1';
    for (const [regle, donnees] of [['CLIENT', { compteId: clients.id }], ['VENTE_PRESTATION', { compteId: prestations.id }], ['VENTE_ARTICLE', { compteId: articles.id }], ['JOURNAL_VENTES', { journal: 'VE' }]]) {
      await b.ok(b.appeler('put', `/comptabilite/regles/${regle}`, { ...donnees, motif }));
    }
    await b.ok(b.appeler('put', '/comptabilite/tva/20', { compteId: tva20.id, motif }));
    await b.ok(b.appeler('put', '/comptabilite/tva/10', { compteId: tva10.id, motif }));
    // Mentions légales publiées, avec un texte d'escompte (K-1b Q8, sans réponse : option A).
    b.mentions = await b.publierMentions();
    b.client = await b.nouveauClient('principal');
    b.jour = jourSociete();
    tables = await tablesDeLaBase(b.prisma);
    assert.ok(['Facture', 'FactureLigne', 'EcheanceFacturee', 'ContratRecurrent', 'ContratRecurrentLigne', 'JournalFacture', 'SequenceFacture'].every((t) => tables.includes(t)), `tables relevées : ${tables.join(', ')}`);
  });

  // La connexion administrative est fermée même si la suppression de la base échoue (#552) ; la suppression est retentée.
  after(async () => {
    await b.pool?.end().catch(() => {});
    await b.prisma?.$disconnect().catch(() => {});
    await b.appPrisma?.$disconnect().catch(() => {});
    for (const nom of NOMS_ENVIRONNEMENT) { if (environnementAvant[nom] === undefined) delete process.env[nom]; else process.env[nom] = environnementAvant[nom]; }
    try {
      for (let essai = 1; baseCreee; essai += 1) {
        try {
          await administrationPg.query(`DROP DATABASE IF EXISTS "${nomBase}" WITH (FORCE)`);
          baseCreee = false;
        } catch (erreur) {
          if (essai >= 5) throw erreur;
          await new Promise((r) => setTimeout(r, 500 * essai));
        }
      }
    } finally {
      await administrationPg.end().catch(() => {});
    }
  });

  return b;
}

export { randomUUID };
