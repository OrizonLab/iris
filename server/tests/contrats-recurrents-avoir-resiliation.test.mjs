// Lot K-3a-2b : avoir de la part d'une période facturée au-delà de la date d'effet d'une résiliation (contrats récurrents ; issue
// de cadrage #995 ; réserve R-1010-1 de l'avis de l'expert-comptable sur #1010, conditions 1 à 7 ; avis de l'expert-comptable sur
// le cadrage du 23-12-2026, réserves RC-1 à RC-6, liste QF des tests de montant et exemples recalculés E1 à E12 de sa section 3).
//
// Décisions appliquées, mot pour mot :
//  - réponse de Nelson du 22-12-2026 à 20:58:40 UTC, « La lister jusqu'à son avoir » : l'avoir n'est jamais automatique, une
//    personne le déclenche (route POST /api/factures/:id/avoir-resiliation, bouton de la fiche du contrat) ;
//  - « À la main » (clôture) et « Avant l'effet, accord noté » (annulation de la résiliation jusqu'au jour de l'effet inclus) ;
//  - réponse de Nelson du 23-12-2026 à 06:48:25 UTC, « Remise au prorata, même taux » (#1010) : le dû recalculé d'une période coupée ;
//  - R-K3-4 de l'avis de cadrage de K-3 : « facturé moins dû recalculé » ;
//  - avoirs déjà émis sur la facture : « Seulement ceux que je désigne », réponse de Nelson du 23-12-2026 à 15:29:43 UTC,
//    option recommandée et codée par #1012 (QA de l'avis : (c) aucune
//    déduction présumée, plus (d) la désignation par la personne ; sans désignation, le HT est plafonné au reste de la facture).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, et en SQL direct :
//  - montants (liste QF de l'expert, au centime, contre le témoin indépendant ci-dessous, en entiers exacts) : E1 réglée (aperçu =
//    avoir émis = 501,03 € HT, 100,20 € de TVA, 601,23 € TTC ; trop-perçu 601,23 € ; PDF « après réduction » 463,53 € et 92,71 €) et
//    non réglée (reste dû 556,24 €) ; E2 deux taux ; E3 demi-centime du HT ; E3b demi-centime de la TVA (différence ≠ route
//    générique) ; E4 changement d'année (numéro dans la série des avoirs de l'année d'émission) ; E6 geste antérieur non désigné,
//    et le geste de 0,01 € qui écarte la formule du premier cadrage (RC-1) ; E7 avoir désigné qui couvre tout : notée créditée sans
//    avoir ; E8 plafond (rétractation après un geste) ; cas résiduel HT > 0 et TVA < 0 (TVA ramenée à 0,00 €) ; facture à 0,00 € ;
//    taux sans crédit hors de l'avoir et ligne entièrement après l'effet ; imputation par nature d'un avoir désigné (RC-4) ;
//    dû recalculé supérieur au montant figé (R-1012-1 de l'avis sur #1012 : dû retenu = montant figé ; ligne seule notée créditée
//    sans avoir, ou avoir pour la seule autre ligne, 1,37 € HT et 0,28 €) ;
//    invariant « facture − tous ses avoirs = facture du reste » à chaque taux ; rejeu ; jamais refacturée (K-2) ;
//  - refus dans l'ordre du code (factures/avoirResiliation.ts), textes exacts, chacun sans écriture (empreinte de toute la base) ;
//  - rejeu par clé d'envoi (même compte : 200 `dejaEnregistre` ; autre compte, clé d'une autre opération ou d'une autre facture :
//    409) ; total TTC attendu différent (409) ou mal formé (400) ; avoirs désignés invalides (400) ;
//  - droits : administration (SA, AD, AD-COM, DIR) 201 ; assistante technique 201 sur une facture de son poste, 404 hors de son
//    poste ; les sept autres types 403 ; sans session et par une clé d'intégration 401 ;
//  - effets : période retirée de la liste « facturée au-delà », mention de l'échéancier (numéro nul hors du périmètre), clôture
//    admise, annulation de la résiliation refusée (avec et sans numéro lisible, et sans avoir), avoir partiel saisi bloqué et
//    avoir total d'une facture réglée refusé (textes de QE) tant que la part reste à créditer, puis débloqués ;
//  - base (migration 20261223120000_avoir_resiliation) : EcheanceCreditee en ajout seul (UPDATE, DELETE, TRUNCATE refusés), CHECK,
//    cohérence différée (avoir d'une autre facture, montant ≠ ligne, dû + crédit > montant figé, date d'effet différente,
//    échéance annulée ou finie avant l'effet), date d'effet non effaçable après un crédit, ligne qui finit à la date d'effet
//    une fois l'échéance créditée.
//
// Dates : la date d'une facture n'est jamais future et l'avoir s'émet au jour réel de la société. Les exemples de l'expert datés de
// 2028 (bissextile) se transposent en 2024 (bissextile : mêmes fractions F mois par mois) ; E4 (« trimestre 2027, avoir numéroté
// dans la série des avoirs 2027 ») se transpose au premier trimestre 2025, facturé sous une horloge figée au 15-12-2025
// (`mock.timers`, `Date` seulement, horloge dans le passé : sessions valides), son avoir émis au jour réel : la facture porte un
// numéro de 2025 et l'avoir un numéro de l'année du jour. Seul le test « avant la date d'effet », sous une horloge figée au
// 10-12-2025 (voir son commentaire), le précède : la chronologie interdit d'émettre une pièce datée avant la dernière émise.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, aides/base-modele.mjs, par le banc
// d'aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { describe, mock } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc, centimes, exact, fr, lendemain, randomUUID } from './aides/facture-echeance.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';

const TITRE = 'Lot K-3a-2b : avoir de la part d’une période facturée au-delà de la date d’effet d’une résiliation (R-1010-1, QF de l’expert-comptable) — montants au centime, refus, rejeu, droits, effets, gardes en base';

// --- Textes exacts (apostrophe typographique), relevés dans le code du lot (choix par défaut, à confirmer) ---
const TEXTES = {
  nature: 'Seule une facture d’échéance d’un contrat récurrent reçoit l’avoir de la part après la date d’effet d’une résiliation.',
  brouillon: 'Ce brouillon n’est pas émis : abandonnez-le, puis facturez la période raccourcie.',
  annulee: 'Cette facture est annulée par son avoir total : il ne reste rien à créditer.',
  statut: 'Seule une facture émise ou réglée reçoit l’avoir de la part après la date d’effet.',
  sansResiliation: 'Le contrat de cette facture n’a pas de résiliation notée.',
  rienACrediter: 'Aucune période de cette facture n’est facturée au-delà de la date d’effet de la résiliation, ou sa part est déjà créditée.',
  cleServie: 'Cette clé d’envoi a déjà servi pour une autre demande d’avoir : rouvrez le formulaire.',
  designes: 'Un avoir désigné n’est pas un avoir partiel émis de cette facture.',
  apercuPerime: 'Le montant de l’avoir a changé depuis l’aperçu : relisez-le avant de l’émettre.',
  totalAttendu: 'Total attendu de l’avoir invalide : rouvrez l’aperçu.',
  cleInvalide: 'Clé d’envoi de l’avoir invalide : rouvrez le formulaire.',
  avantEffet: (effetFr) => `L’avoir de la part après la date d’effet s’émet à partir du ${effetFr}, date d’effet de la résiliation.`,
  concordance: (designation, debutFr) => `Les montants de cette facture ne concordent plus avec l’échéancier du contrat (ligne « ${designation} », période commençant le ${debutFr}) : l’avoir de la part après la date d’effet ne se calcule pas. Signalez-le à l’administration ; un avoir partiel saisi reste possible sur cette facture.`,
  // QE de l'avis sur le cadrage (textes proposés par l'expert-comptable).
  generiqueBloque: (effetFr) => `Cette facture couvre une période au-delà de la date d’effet de la résiliation du contrat : créditez d’abord cette part depuis la fiche du contrat (à partir du ${effetFr}). Un autre avoir partiel sera ensuite possible.`,
  reglementPartApresEffet: (effetFr) => `Cette facture a reçu un règlement : elle ne s’annule pas en totalité. À partir du ${effetFr}, créditez la part après la date d’effet de la résiliation depuis la fiche du contrat ; ne contre-passez pas un règlement réellement reçu (seul un règlement saisi par erreur se contre-passe, par l’administration).`,
  // Textes existants, inchangés hors de ce cas.
  reglementRecu: 'Cette facture a reçu un règlement : elle ne peut plus être annulée en totalité. Émettez un avoir partiel ou, si le règlement a été saisi par erreur, l’administration doit d’abord le contre-passer.',
  avoirsPartielsExistent: 'Cette facture porte déjà un ou plusieurs avoirs partiels : elle ne peut plus être annulée en totalité.',
  // Désignation de la ligne d'avoir (QD de l'avis) et suffixes.
  ligne: (designation, debutFr, finFr, effetFr, suffixe = '') => `${designation} : part du ${debutFr} au ${finFr}, après la date d’effet de la résiliation (${effetFr})${suffixe}`,
  deduction: (numero, jourFr) => `, déduction faite de l’avoir n° ${numero} du ${jourFr}`,
  plafond: (numero, jourFr) => `, dans la limite du montant restant à créditer sur la facture (avoir n° ${numero} du ${jourFr} déjà émis)`,
  // Annulation de la résiliation refusée après un crédit (resiliation.ts ; B3 du contrôle du cadrage).
  annulationAvoir: (numero) => `Une période de ce contrat a été créditée par l’avoir n° ${numero} après la date d’effet : la résiliation ne s’annule plus.`,
  annulationUnAvoir: 'Une période de ce contrat a été créditée par un avoir après la date d’effet : la résiliation ne s’annule plus.',
  annulationSansAvoir: 'Une période de ce contrat est notée créditée après la date d’effet : la résiliation ne s’annule plus.',
  // Clôture refusée tant qu'une part reste à créditer (contratsRecurrents/routes.ts).
  clotureAuDela: (debutFr, effetFr) => `La période commençant le ${debutFr} est facturée au-delà de la date d’effet de la résiliation (${effetFr}) : créditez la part après cette date depuis la fiche du contrat, ou abandonnez son brouillon, avant de clôturer le contrat.`,
  // Message de la liste « facturée au-delà » (facturationCalcul.ts).
  factureeAuDela: (effetFr) => `facturée au-delà de la date d’effet de la résiliation (${effetFr}). À partir de cette date, créditez la part qui la suit (« Créditer la part après la date d’effet ») ; un brouillon s’abandonne, puis la période raccourcie se facture.`,
};
// Gardes en base (migration 20261223120000_avoir_resiliation).
const BASE = {
  modifiee: 'Une échéance créditée ne se modifie pas.',
  supprimee: 'Une échéance créditée ne se supprime pas.',
  vidage: 'Vidage de « EcheanceCreditee » interdit (TRUNCATE) : ses lignes ne se suppriment pas.',
  // Texte modifié par le lot K-3a-3a (migration 20261223160000_facture_engagement_restant : borne des sommes dues `borneLe`).
  concorde: 'Une échéance créditée ne concorde pas avec son échéance facturée (non annulée, finie après la borne des sommes dues de la résiliation du contrat, crédit et dû dans son montant).',
  rattachee: 'Une échéance créditée se rattache à une ligne d\'un avoir partiel émis de sa facture, au montant crédité.',
  resiliationCreditee: 'Contrat récurrent : une part facturée au-delà de la date d\'effet de sa résiliation est créditée ; la résiliation ne s\'annule plus et sa date d\'effet ne change plus.',
  // Message réécrit par le lot K-3a-4 (migration 20261223200000_correction_resiliation ; réponse de Nelson du 23-12-2026,
  // « Oui, correction motivée ») : hors d'une correction (horodatage de correction qui avance), rien ne change.
  resiliationNoteeFigee: 'Contrat récurrent : une résiliation notée ne se modifie pas ; seule sa date d\'effet se corrige, avec un motif.',
  ligneFacturee: (finFr) => `Ligne de contrat récurrent : elle est facturée jusqu'au ${finFr} ; sa date de fin ne peut pas être antérieure.`,
};

// ---------------------------------------------------------------------------------------------------------------------
// Témoin indépendant des montants de l'avoir, en centimes (BigInt), hors de l'application (aucun import du code) : formule
// générale de l'avis (QA, RC-1 à RC-3), à un taux t qui porte un crédit brut C(t) :
//   R_ht, R_tva : HT et TVA restant sur la facture après tous ses avoirs déjà émis ; D : HT des avoirs désignés (0 par défaut) ;
//   HT de l'avoir = max(0 ; min(C − D ; R_ht)) ; TVA de l'avoir = R_tva − TVA arrondie une fois de (R_ht − HT de l'avoir) ;
//   HT > 0 et TVA < 0 : TVA ramenée à 0,00 € ; HT nul : taux hors de l'avoir (RC-2).
// Lectures écartées, calculées à part pour les commentaires « Écarte » :
//   - `generique` : TVA de la route POST /api/factures/:id/avoirs (TVA du cumul HT après − TVA du cumul HT avant) ;
//   - `cadrage` : formule du premier cadrage, « TVA facturée − TVA des avoirs déduits − TVA du dû » (RC-1) ;
//   - `toutDeduire` : option (a), tous les avoirs déjà émis déduits sans désignation.
// ---------------------------------------------------------------------------------------------------------------------
const tvaDe = (ht, taux) => (ht <= 0n ? 0n : exact.tva(ht, taux));
const temoin = {
  avoir: ({ factureHt, factureTva, anterieursHt = 0n, anterieursTva = 0n, designesHt = 0n, credit, taux }) => {
    const resteHt = factureHt - anterieursHt;
    const resteTva = factureTva - anterieursTva;
    let ht = credit - designesHt;
    if (ht > resteHt) ht = resteHt;
    if (ht < 0n) ht = 0n;
    if (ht === 0n) return { ht: 0n, tva: 0n, horsAvoir: true, tvaRameneeAZero: false, reliquatTva: resteTva - tvaDe(resteHt, taux) };
    const tva = resteTva - tvaDe(resteHt - ht, taux);
    return { ht, tva: tva < 0n ? 0n : tva, horsAvoir: false, tvaRameneeAZero: tva < 0n, reliquatTva: 0n };
  },
  generique: ({ anterieursHt = 0n, ht, taux }) => tvaDe(anterieursHt + ht, taux) - tvaDe(anterieursHt, taux),
  cadrage: ({ factureTva, deduitsTva = 0n, du, taux }) => factureTva - deduitsTva - tvaDe(du, taux),
};
// Montant d'une colonne relue (« 501.03 » ou 501.03) → centimes ; centimes → nombre rendu par l'API.
const c = (valeur) => centimes(valeur);
const n = (cts) => Number(cts) / 100;
// Texte d'un montant au journal de la facture (traceAvoirResiliation : nombre français à deux décimales, puis « € »).
const eurosJournal = (cts) => `${n(cts).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

const choisir = (objet, cles) => Object.fromEntries(cles.map((cle) => [cle, objet[cle]]));
const plusJours = (jourIso, k) => new Date(Date.parse(`${jourIso}T00:00:00Z`) + k * 86_400_000).toISOString().slice(0, 10);
const MOTIF = 'TEST motif de la résiliation K-3a-2b';

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k3a2b');
    const ADMIS = [...ADMINISTRATION, ...ASSISTANTES];

    // --- Appels ---
    const chemin = (factureId) => `/factures/${factureId}/avoir-resiliation`;
    const apercu = (factureId, designes = [], auth = b.par('SA')) => b.appeler('get', `${chemin(factureId)}${designes.length ? `?designes=${designes.join(',')}` : ''}`, undefined, auth);
    const apercuOk = (factureId, designes = [], auth = b.par('SA')) => b.sansEcriture(() => apercu(factureId, designes, auth), 200, 'aperçu de l’avoir de résiliation');
    const crediter = (factureId, corps = {}, auth = b.par('SA')) => b.appeler('post', chemin(factureId), corps, auth);
    const credite = async (factureId, corps = {}, auth = b.par('SA')) => b.ok(crediter(factureId, corps, auth), 201);
    // Lot K-3b-3 : canal obligatoire pour noter une résiliation (option recommandée appliquée, choix par défaut, à confirmer).
    const resilier = (contratId, corps, auth = b.par('SA')) => b.appeler('post', `/contrats-recurrents/${contratId}/resiliation`, { initiative: 'CLIENT', nature: 'ORDINAIRE', motif: MOTIF, canal: 'LETTRE_RECOMMANDEE', ...corps }, auth);
    const resilie = (contratId, corps, auth = b.par('SA')) => b.ok(resilier(contratId, corps, auth));
    const annulerResiliation = (contratId, auth = b.par('SA'), jour = b.jour) => b.appeler('post', `/contrats-recurrents/${contratId}/resiliation/annulation`, {
      motif: 'TEST annulation de la résiliation K-3a-2b', dateAccordClient: fr(jour), moyenAccordClient: 'Courriel du client',
    }, auth);
    const avoirGenerique = (factureId, lignes, auth = b.par('SA'), cleEnvoi = undefined) => b.appeler('post', `/factures/${factureId}/avoirs`, {
      lignes: lignes.map(([designation, prix, taux, nature = 'PRESTATION'], ordre) => ({ ordre, designation, nature, quantite: 1, prixUnitaireHt: prix, tauxTva: taux })), ...(cleEnvoi ? { cleEnvoi } : {}),
    }, auth);
    const regler = (facture, jour = b.jour) => b.ok(b.appeler('post', '/reglements', {
      clientId: facture.clientId ?? b.client.id, dateReglement: fr(jour), montant: Number(facture.totalTtc), moyen: 'VIREMENT', reference: `TEST-K3A2B-${b.suffixe()}`,
      affectations: [{ factureId: facture.id, montant: Number(facture.totalTtc) }],
    }), 201);
    const solde = async (factureId) => (await b.ok(b.appeler('get', `/factures/${factureId}/reglements`))).solde;

    // --- Données ---
    // Abonnement à échoir, sans engagement, client B2B du banc ; préavis de 1 mois sauf mention (valeurs de banc).
    const contrat = ({ lignes, dateDebut = '01-01-2025', ...extra }) => b.creerContrat({ dateDebut, lignes, ...extra });
    const ligne = (designation, prix, extra = {}) => b.ligne({ designation: `TEST ${designation} ${b.suffixe()}`, prixUnitaireHt: prix, ...extra });
    // Facture d'une échéance créée puis émise par `auth` ; relue en base. Lignes de natures mêlées : catégorie d'opération « M »
    // (livraison de biens et prestation de services, BT-23) choisie sur le brouillon, comme l'exige l'émission.
    const factureEmise = async (contratId, debut, auth = b.par('SA'), { categorie = null, ...corps } = {}) => {
      const f = await b.facturer(contratId, debut, { auth, ...corps });
      if (categorie) await b.ok(b.modifierBrouillon(f.id, { categorieOperation: categorie }, auth));
      await b.emise(f.id, auth);
      return { ...(await b.facture(f.id)), clientId: b.client.id };
    };
    // Exemple de #1010 (E1) : annuel à 87,37 € HT par mois, remise de 8 %, 2026 facturée et émise (964,56 € HT, TVA 192,91 €).
    const contratE1 = async (extra = {}) => {
      const designation = `TEST Annuel E1 K-3a-2b ${b.suffixe()}`;
      const ct = await contrat({ periodiciteFacturationMois: 12, tauxRemise: '8', lignes: [b.ligne({ designation, prixUnitaireHt: '87.37' })], ...extra });
      return { contrat: ct, designation };
    };
    const resilieE1 = (contratId) => resilie(contratId, { initiative: 'SOCIETE', dateDemande: '23-05-2026', dateEffet: '23-06-2026' });

    // --- Lecture directe en base ---
    const creditsEnBase = async (factureId) => (await b.sql.query(`SELECT c."id", c."echeanceFactureeId", c."avoirId", c."avoirLigneId", c."effetLe"::text AS "effetLe",
      c."montantDuHt"::text AS "montantDuHt", c."montantCrediteHt"::text AS "montantCrediteHt", c."cleEnvoi"::text AS "cleEnvoi", c."createdById"
      FROM "EcheanceCreditee" c JOIN "EcheanceFacturee" e ON e."id" = c."echeanceFactureeId" WHERE e."factureId" = $1 ORDER BY c."createdAt", c."id"`, [factureId])).rows;
    const avoirsDe = async (factureId) => (await b.sql.query(`SELECT "id", "numero", "statut", "estAvoirAnnulation", "dateEmission"::date::text AS "dateEmission", "totalHt"::text,
      "totalTva"::text, "totalTtc"::text, "cleEnvoi"::text AS "cleEnvoi" FROM "Facture" WHERE "factureOrigineId" = $1 AND "type" = 'AVOIR' ORDER BY "createdAt", "id"`, [factureId])).rows;
    const sequenceAvoirs = async (annee) => (await b.sql.query('SELECT "dernierNumero" FROM "SequenceAvoir" WHERE "annee" = $1', [annee])).rows[0]?.dernierNumero ?? 0;
    const ecrituresParCompte = async (pieceId) => Object.fromEntries((await b.sql.query(`SELECT "compteNum", sum("debit" - "credit")::text AS solde FROM "EcritureFacture"
      WHERE "factureId" = $1 GROUP BY "compteNum" ORDER BY "compteNum"`, [pieceId])).rows.map((r) => [r.compteNum, r.solde]));
    const lignesContrat = async (contratId) => (await b.sql.query(`SELECT "id", "dateFin"::date::text AS "dateFin" FROM "ContratRecurrentLigne"
      WHERE "contratRecurrentId" = $1 ORDER BY "ordre"`, [contratId])).rows;
    // Invariant (QF, point 12) : à chaque taux, facture − tous ses avoirs émis (HT, TVA) ; rend { taux: [ht, tva] } en centimes.
    const resteParTaux = async (factureId) => {
      const lignes = (await b.sql.query(`SELECT v."tauxTva"::text AS taux, f."type", v."totalHt"::text AS ht, v."totalTva"::text AS tva FROM "FactureVentilationTva" v
        JOIN "Facture" f ON f."id" = v."factureId" WHERE f."id" = $1 OR (f."factureOrigineId" = $1 AND f."type" = 'AVOIR' AND f."statut" <> 'BROUILLON')`, [factureId])).rows;
      const reste = {};
      for (const l of lignes) {
        const cle = String(Number(l.taux));
        const signe = l.type === 'AVOIR' ? -1n : 1n;
        reste[cle] = [(reste[cle]?.[0] ?? 0n) + signe * c(l.ht), (reste[cle]?.[1] ?? 0n) + signe * c(l.tva)];
      }
      return reste;
    };
    const journalDe = async (factureId, action) => (await b.journalEnBase(factureId)).filter((j) => j.action === action);

    // Écriture admise : statut, tables changées.
    const ecriture = async (appel, statut, quoi) => {
      const avant = await b.empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      return { res, tables: tablesChangees(avant, await b.empreinte()) };
    };
    const sousHorloge = async (instant, corps) => {
      mock.timers.enable({ apis: ['Date'], now: instant });
      try { return await corps(); } finally { mock.timers.reset(); }
    };
    let cleIntegration = null;
    const cle = async () => {
      if (!cleIntegration) {
        const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
        cleIntegration = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-3a-2b ${b.suffixe()}`, scopes }), 201);
      }
      return b.entete(cleIntegration.apiKey);
    };
    // Pièces partagées entre tests (ordre du fichier) : E1 réglée, E2, la facture avant l'effet et ses gestes, pour les gardes.
    const p = {};

    // ==================================================================================================================
    // Montants (liste QF de l'expert-comptable), au centime.
    // ==================================================================================================================

    // Avant la date d'effet (choix par défaut du cadrage, comme la clôture B4) : contrat annuel commençant le premier du mois en
    // cours, préavis nul, sa période facturée et émise, résiliation reçue aujourd'hui à effet de demain : l'échéancier dit « à partir
    // du » (possible faux), l'avoir est refusé (409), l'avoir partiel saisi est déjà bloqué (QE), et l'avoir total d'une facture non
    // réglée reste possible (QE, P9 de l'avis sur #1010 : l'avoir total puis la refacturation reste une voie). Le jour même de
    // l'effet (borne incluse) : admis. Écarte : « à partir du lendemain » ; un avoir possible avant l'effet ; l'avoir total bloqué.
    // Horloge figée au 10-12-2025 (`mock.timers`, `Date` seulement) : au jour réel, un 30-12 ou un 31-12, aucune période civile ne
    // finit après le lendemain (et la facture d'une période ne se date pas avant son début), le cas serait impossible. Ce test
    // est donc le premier du fichier, avant E4 (15-12-2025) : la chronologie interdit d'émettre une pièce datée avant la dernière.
    test('avant la date d’effet (horloge figée au 10-12-2025) : bouton « à partir du » (possible faux), 409 ; avoir partiel saisi déjà bloqué ; avoir total d’une facture non réglée possible ; le jour même de l’effet : admis', async () => sousHorloge(Date.UTC(2025, 11, 10, 11), async () => {
      const jour = '2025-12-10';
      const premier = '2025-12-01';
      const demain = plusJours(jour, 1);
      const dates = { dateEmission: fr(jour), dateEcheance: fr(jour) };
      const ct = await contrat({ dateDebut: fr(premier), periodiciteFacturationMois: 12, preavisMois: 0, lignes: [ligne('Avant l’effet', '100', { dateDebut: fr(premier) })] });
      const f = await factureEmise(ct.id, premier, b.par('SA'), dates);
      // Geste émis avant la résiliation (sert aux gardes en base, plus bas).
      const geste = await b.ok(avoirGenerique(f.id, [['TEST geste avant l’effet', 10, 20]]), 201);
      await resilie(ct.id, { dateDemande: fr(jour), dateEffet: fr(demain) });
      const e = await b.echeancier(ct.id);
      assert.deepEqual(e.periodesFactureesAuDelaResiliation.map((x) => x.factures.map((y) => y.avoirResiliation)), [[{ aPartirDu: demain, possible: false }]], 'à partir de la date d’effet, pas encore');
      await b.refuse(() => apercu(f.id), 409, TEXTES.avantEffet(fr(demain)), 'aperçu avant l’effet');
      await b.refuse(() => crediter(f.id), 409, TEXTES.avantEffet(fr(demain)), 'émission avant l’effet');
      await b.refuse(() => avoirGenerique(f.id, [['TEST geste bloqué', 1, 20]]), 409, TEXTES.generiqueBloque(fr(demain)), 'avoir partiel saisi bloqué dès la résiliation notée');
      const [echeance] = await b.echeancesDeFacture(f.id);
      p.avant = { contrat: ct, facture: f, geste, echeance, effet: demain };
      // Le jour même de l'effet : un second contrat, résilié à effet d'aujourd'hui.
      const ct2 = await contrat({ dateDebut: fr(premier), periodiciteFacturationMois: 12, preavisMois: 0, lignes: [ligne('Le jour de l’effet', '100', { dateDebut: fr(premier) })] });
      const f2 = await factureEmise(ct2.id, premier, b.par('SA'), dates);
      await resilie(ct2.id, { dateDemande: fr(jour), dateEffet: fr(jour) });
      assert.deepEqual((await b.echeancier(ct2.id)).periodesFactureesAuDelaResiliation[0].factures[0].avoirResiliation, { aPartirDu: jour, possible: true });
      const r = await credite(f2.id);
      assert.equal(r.sansAvoir, false, 'admis le jour de l’effet');
      p.jourEffet = { contrat: ct2, facture: f2, avoir: r.avoir };
      // Avoir total d'une facture non réglée, part au-delà non créditée : possible (dernier acte : la facture est annulée).
      const ct3 = await contrat({ dateDebut: fr(premier), periodiciteFacturationMois: 12, preavisMois: 0, lignes: [ligne('Avoir total', '100', { dateDebut: fr(premier) })] });
      const f3 = await factureEmise(ct3.id, premier, b.par('SA'), dates);
      await resilie(ct3.id, { dateDemande: fr(jour), dateEffet: fr(demain) });
      await b.ok(b.avoirTotal(f3.id));
      assert.equal((await b.facture(f3.id)).statut, 'ANNULEE', 'avoir total admis sur une facture non réglée');
      // Avoir total d'une facture réglée sans part à créditer : texte d'avant, inchangé.
      const ct4 = await contrat({ lignes: [ligne('Réglée sans résiliation', '100')] });
      const f4 = await factureEmise(ct4.id, '2025-01-01', b.par('SA'), dates);
      await regler(f4, jour);
      await b.refuse(() => b.avoirTotal(f4.id), 409, TEXTES.reglementRecu, 'facture réglée sans part à créditer : texte inchangé');
    }));

    // ==================================================================================================================
    // Annulation de la résiliation refusée après un crédit (cadrage § 5 ; B3 du contrôle : texte distinct, numéro omis hors du
    // périmètre du lecteur), le jour même de l'effet (avant, l'avoir est refusé ; après, la date d'effet est passée). Sous l'horloge
    // figée au 10-12-2025, juste après le test « avant la date d'effet » qui note la résiliation de ce jour-là (même raison).
    // ==================================================================================================================

    // Écarte : une annulation admise qui laisserait la période raccourcie sous-facturée ; le numéro d'un avoir hors du périmètre
    // montré à l'assistante ; le texte de la concordance ou de la date passée à la place.
    test('annulation de la résiliation après un crédit, le jour de l’effet (horloge figée au 10-12-2025) : 409 « créditée par l’avoir n° … » (administration), « par un avoir » (assistante hors de son poste), « notée créditée » sans avoir ; garde en base aussi', async () => sousHorloge(Date.UTC(2025, 11, 10, 11), async () => {
      const jour = '2025-12-10';
      const { contrat: ct, avoir } = p.jourEffet;
      await b.refuse(() => annulerResiliation(ct.id, b.par('SA'), jour), 409, TEXTES.annulationAvoir(avoir.numero), 'administration');
      await b.refuse(() => annulerResiliation(ct.id, b.par('AT'), jour), 409, TEXTES.annulationUnAvoir, 'assistante, avoir hors de son poste');
      // Crédit sans avoir le jour de l'effet : facture à 0,00 € d'un contrat qui commence le premier du mois.
      const premier = '2025-12-01';
      const ct0 = await contrat({ dateDebut: fr(premier), periodiciteFacturationMois: 12, tauxRemise: '5', preavisMois: 0, lignes: [b.ligne({ designation: `TEST Nul jour de l’effet ${b.suffixe()}`, prixUnitaireHt: '58.71', prixPeriodeHt: '0', dateDebut: fr(premier) })] });
      const f0 = await factureEmise(ct0.id, premier, b.par('SA'), { dateEmission: fr(jour), dateEcheance: fr(jour) });
      await resilie(ct0.id, { dateDemande: fr(jour), dateEffet: fr(jour) });
      assert.equal((await credite(f0.id)).sansAvoir, true);
      await b.refuse(() => annulerResiliation(ct0.id, b.par('SA'), jour), 409, TEXTES.annulationSansAvoir, 'crédit sans avoir');
      // Témoin : un contrat résilié à effet d'aujourd'hui, sans crédit, s'annule.
      const ct1 = await contrat({ dateDebut: fr(premier), periodiciteFacturationMois: 12, preavisMois: 0, lignes: [ligne('Témoin annulation', '100', { dateDebut: fr(premier) })] });
      await resilie(ct1.id, { dateDemande: fr(jour), dateEffet: fr(jour) });
      await b.ok(annulerResiliation(ct1.id, b.par('SA'), jour));
    }));

    // QF, point 5 (E4, changement d'année), transposé (voir l'en-tête) : trimestre du 01-01-2025 au 31-03-2025, 80,00 € HT par mois,
    // remise de 5 %, préavis nul, résiliation reçue et à effet le 15-01-2025 ; la facture du trimestre est émise le 15-12-2025
    // (horloge figée), l'avoir au jour réel. Facturé 80 × 3 × 0,95 = 228,00 € HT, TVA 45,60 € ; dû 228 × (15/31) / 3 = 36,774… →
    // 36,77 € (TVA 7,35 €) ; avoir 191,23 € HT, TVA 45,60 − 7,35 = 38,25 €, TTC 229,48 €. Écarte : un avoir numéroté dans la série
    // de l'année de la facture (2025) ou daté de la facture ; le prorata aux jours du trimestre (15/90 : dû 38,00 €, avoir 190,00 €) ;
    // la date d'effet exclue (14/31 : dû 34,32 €, avoir 193,68 €) ; une TVA calculée sur le crédit (tva(191,23) = 38,25 € : même
    // valeur, écartée par E1 et E3b).
    test('E4, changement d’année : facture du trimestre émise en 2025, avoir émis au jour réel dans la série des avoirs de son année (premier numéro), 191,23 € HT, TVA 38,25 €, TTC 229,48 € ; aperçu = avoir', async () => {
      const temoinDu = exact.abonnement({ prix: '80', taux: '5', debut: '2025-01-01', fin: '2025-01-15' }).ht;
      const facture = exact.abonnement({ prix: '80', taux: '5', debut: '2025-01-01', fin: '2025-03-31' }).ht;
      assert.deepEqual([facture, exact.tva(facture, '20'), temoinDu, exact.tva(temoinDu, '20')], [22800n, 4560n, 3677n, 735n], 'témoin : facturé 228,00 € (45,60 €), dû 36,77 € (7,35 €)');
      const t = temoin.avoir({ factureHt: facture, factureTva: 4560n, credit: facture - temoinDu, taux: '20' });
      assert.deepEqual([t.ht, t.tva], [19123n, 3825n], 'témoin : avoir 191,23 € et 38,25 €');
      const designation = `TEST Trimestre E4 ${b.suffixe()}`;
      const ct = await contrat({ periodiciteFacturationMois: 3, tauxRemise: '5', preavisMois: 0, lignes: [b.ligne({ designation, prixUnitaireHt: '80' })] });
      const f = await sousHorloge(Date.UTC(2025, 11, 15, 11), async () => {
        const brouillon = await b.facturer(ct.id, '2025-01-01', { dateEmission: '15-12-2025', dateEcheance: '15-12-2025' });
        await b.emise(brouillon.id);
        return b.facture(brouillon.id);
      });
      assert.deepEqual([f.dateEmission, f.totalHt, f.totalTva, f.totalTtc], ['2025-12-15', '228.00', '45.60', '273.60'], 'facture du trimestre émise le 15-12-2025');
      assert.match(f.numero, /2025-\d{4}$/, 'facture numérotée en 2025');
      await resilie(ct.id, { dateDemande: '15-01-2025', dateEffet: '15-01-2025' });
      const a = await apercuOk(f.id);
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc, a.effetLe, a.sansAvoir], [191.23, 38.25, 229.48, '2025-01-15', false], 'aperçu');
      assert.deepEqual(a.echeances.map((e) => [e.debut, e.fin, e.montantHt, e.duHt, e.creditBrutHt, e.crediteHt]), [['2025-01-01', '2025-03-31', 228, 36.77, 191.23, 191.23]], 'aperçu : échéance');
      const annee = Number(b.jour.slice(0, 4));
      const r = await credite(f.id, { totalTtcAttendu: 229.48 });
      assert.deepEqual([r.avoir.totalHt, r.avoir.totalTva, r.avoir.totalTtc, r.sansAvoir, r.echeancesCreditees], [191.23, 38.25, 229.48, false, 1], 'avoir émis');
      const [avoir] = await avoirsDe(f.id);
      assert.equal(avoir.dateEmission, b.jour, 'avoir daté du jour réel de la société');
      assert.match(avoir.numero, new RegExp(`${annee}-0001$`), 'premier avoir de l’année du jour, et non de 2025');
      assert.ok(!/2025-/.test(avoir.numero) || annee === 2025, 'pas dans la série de 2025');
      assert.deepEqual((await b.lignesFacture(avoir.id)).map((l) => [l.designation, l.quantite, l.prixUnitaireHt, l.tauxTva, l.totalHt]),
        [[TEXTES.ligne(`${designation} du 01-01-2025 au 31-03-2025`, '16-01-2025', '31-03-2025', '15-01-2025'), '1.000', '191.23', '20.00', '191.23']], 'ligne de l’avoir');
    });

    // QF, point 1 (E1, facture réglée ; critère observable du cadrage) : annuel 2026 à 87,37 € HT par mois, remise de 8 %, facturé et
    // émis 964,56 € HT (87,37 × 12 × 0,92 = 964,5648), TVA 192,91 €, TTC 1 157,47 €, réglé en entier ; résiliation par la société
    // reçue le 23-05-2026, à effet du 23-06-2026 : dû 87,37 × 0,92 × (5 + 23/30) = 463,526… → 463,53 € HT, TVA 92,71 € ; crédit brut
    // 501,03 € ; avoir 501,03 € HT, TVA 192,91 − 92,71 = 100,20 €, TTC 601,23 € ; trop-perçu 601,23 € ; PDF de l'avoir « après
    // réduction » 463,53 € HT, TVA 92,71 €. Écarte : la TVA de la route générique ou calculée sur le crédit (tva(501,03) = 100,21 €,
    // TTC 601,24 €) ; un dû tronqué (463,52 € : avoir 501,04 €) ; aux jours de l'année (174/365 : dû 459,82 €, avoir 504,74 €) ;
    // la date d'effet exclue (dû 460,85 €, avoir 503,71 €) ; un dû sans remise (503,83 € : avoir 460,73 €) ; l'avoir total
    // (1 157,47 €) ; un avoir automatique (rien n'est écrit avant l'appel) ; une période laissée « facturée au-delà », une clôture
    // ou une annulation de la résiliation encore admises, une période refacturable par la facturation automatique.
    test('E1, facture réglée : aperçu = avoir émis = 501,03 € HT, TVA 100,20 €, TTC 601,23 € (et non 100,21 €) ; trop-perçu 601,23 € ; PDF « après réduction » 463,53 € et 92,71 € ; journal ; période retirée de la liste, jamais refacturée (K-2), clôture admise ; avoir total refusé', async () => {
      const du = exact.abonnement({ prix: '87.37', taux: '8', debut: '2026-01-01', fin: '2026-06-23' }).ht;
      const annee = exact.abonnement({ prix: '87.37', taux: '8', debut: '2026-01-01', fin: '2026-12-31' }).ht;
      const t = temoin.avoir({ factureHt: annee, factureTva: exact.tva(annee, '20'), credit: annee - du, taux: '20' });
      assert.deepEqual([annee, exact.tva(annee, '20'), du, exact.tva(du, '20'), t.ht, t.tva], [96456n, 19291n, 46353n, 9271n, 50103n, 10020n], 'témoin E1');
      assert.equal(temoin.generique({ ht: t.ht, taux: '20' }), 10021n, 'lecture écartée : TVA de la route générique, 100,21 €');
      assert.equal(exact.abonnement({ prix: '87.37', taux: '8', debut: '2026-01-01', fin: '2026-06-23' }, exact.tronque).ht, 46352n, 'lecture écartée : dû tronqué');
      const { contrat: ct, designation } = await contratE1();
      const f = await factureEmise(ct.id, '2026-01-01');
      assert.deepEqual([f.totalHt, f.totalTva, f.totalTtc], ['964.56', '192.91', '1157.47'], '2026 facturée et émise');
      await regler(f);
      assert.equal((await b.facture(f.id)).statut, 'REGLEE', 'facture réglée');
      // Avant la résiliation : rien à créditer (409), aucun avoir automatique.
      await b.refuse(() => crediter(f.id), 409, TEXTES.sansResiliation, 'avant la résiliation');
      const notee = await resilieE1(ct.id);
      assert.deepEqual(notee.avertissements, ['Une période est déjà facturée au-delà de la date d’effet : à partir du 23-06-2026, créditez la part qui suit cette date depuis la fiche du contrat (« Créditer la part après la date d’effet »), ou abandonnez son brouillon puis facturez la période raccourcie.'], 'avertissement reformulé');
      assert.deepEqual(await avoirsDe(f.id), [], 'aucun avoir émis par la résiliation (P4 : jamais automatique)');
      let e = await b.echeancier(ct.id);
      assert.deepEqual(e.periodesFactureesAuDelaResiliation, [{
        periodeDebut: '2026-01-01', fin: '2026-12-31', factures: [{ id: f.id, numero: f.numero, statut: 'REGLEE', avoirResiliation: { aPartirDu: '2026-06-23', possible: true } }], message: TEXTES.factureeAuDela('23-06-2026'),
      }], 'liste avant l’avoir : bouton possible (aujourd’hui ≥ date d’effet)');
      // Tant que la part n'est pas créditée : avoir partiel saisi bloqué, avoir total refusé avec le texte de QE, clôture refusée.
      await b.refuse(() => avoirGenerique(f.id, [['TEST geste bloqué', 10, 20]]), 409, TEXTES.generiqueBloque('23-06-2026'), 'avoir partiel saisi bloqué');
      await b.refuse(() => b.avoirTotal(f.id), 409, TEXTES.reglementPartApresEffet('23-06-2026'), 'avoir total d’une facture réglée');
      await b.refuse(() => b.changerStatut(ct.id, 'TERMINE'), 409, TEXTES.clotureAuDela('01-01-2026', '23-06-2026'), 'clôture avant l’avoir');

      const a = await apercuOk(f.id);
      assert.deepEqual(choisir(a, ['factureId', 'numeroFacture', 'statutFacture', 'effetLe', 'totalHt', 'totalTva', 'totalTtc', 'sansAvoir', 'resteDuAvant', 'resteDuApres', 'avoirsAnterieurs', 'avoirsDesignes']), {
        factureId: f.id, numeroFacture: f.numero, statutFacture: 'REGLEE', effetLe: '2026-06-23', totalHt: 501.03, totalTva: 100.2, totalTtc: 601.23, sansAvoir: false,
        resteDuAvant: 0, resteDuApres: -601.23, avoirsAnterieurs: [], avoirsDesignes: [],
      }, 'aperçu : totaux et trop-perçu');
      const designationLigne = TEXTES.ligne(`${designation} du 01-01-2026 au 31-12-2026`, '24-06-2026', '31-12-2026', '23-06-2026');
      assert.deepEqual(a.lignes, [{ ordre: 0, designation: designationLigne, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 501.03, tauxTva: 20, totalHt: 501.03, unite: 'période' }], 'aperçu : ligne (unité de la ligne de la facture)');
      assert.deepEqual(a.ventilationTva, [{ tauxTva: 20, totalHt: 501.03, totalTva: 100.2, totalTtc: 601.23 }], 'aperçu : ventilation');
      assert.deepEqual(a.echeances.map((x) => [x.designation, x.periodeDebut, x.debut, x.fin, x.montantHt, x.duHt, x.creditBrutHt, x.crediteHt]),
        [[designation, '2026-01-01', '2026-01-01', '2026-12-31', 964.56, 463.53, 501.03, 501.03]], 'aperçu : échéance, dû et crédit');
      assert.deepEqual(a.taux, [{ tauxTva: 20, creditBrutHt: 501.03, duHt: 463.53, designeHt: 0, resteHt: 964.56, resteTva: 192.91, totalHt: 501.03, totalTva: 100.2, tvaRameneeAZero: false, horsAvoir: false, reliquatTva: 0 }], 'aperçu : détail du taux');

      const cleEnvoi = randomUUID();
      const sequenceAvant = await sequenceAvoirs(Number(b.jour.slice(0, 4)));
      const { res, tables } = await ecriture(() => crediter(f.id, { cleEnvoi, totalTtcAttendu: 601.23 }), 201, 'émission de l’avoir de résiliation');
      assert.deepEqual(choisir(res.body, ['sansAvoir', 'echeancesCreditees']), { sansAvoir: false, echeancesCreditees: 1 });
      assert.deepEqual(choisir(res.body.avoir, ['type', 'statut', 'estAvoirAnnulation', 'factureOrigineId', 'totalHt', 'totalTva', 'totalTtc', 'contratRecurrentId']),
        { type: 'AVOIR', statut: 'EMISE', estAvoirAnnulation: false, factureOrigineId: f.id, totalHt: 501.03, totalTva: 100.2, totalTtc: 601.23, contratRecurrentId: ct.id }, 'avoir rendu');
      for (const t2 of ['EcheanceCreditee', 'Facture', 'FactureLigne', 'FactureVentilationTva', 'EcritureFacture', 'JournalFacture']) assert.ok(tables.includes(t2), `table écrite : ${t2} (${tables.join(', ')})`);
      for (const t2 of ['EcheanceFacturee', 'ContratRecurrent', 'ContratRecurrentLigne', 'Reglement', 'AffectationReglement']) assert.ok(!tables.includes(t2), `table non écrite : ${t2}`);
      const [avoir] = await avoirsDe(f.id);
      p.e1 = { contrat: ct, facture: f, avoir, cleEnvoi, designation };
      assert.deepEqual(choisir(avoir, ['statut', 'estAvoirAnnulation', 'dateEmission', 'totalHt', 'totalTva', 'totalTtc', 'cleEnvoi']),
        { statut: 'EMISE', estAvoirAnnulation: false, dateEmission: b.jour, totalHt: '501.03', totalTva: '100.20', totalTtc: '601.23', cleEnvoi }, 'avoir en base');
      assert.equal(await sequenceAvoirs(Number(b.jour.slice(0, 4))), sequenceAvant + 1, 'un numéro d’avoir consommé');
      const lignesAvoir = await b.lignesFacture(avoir.id);
      assert.deepEqual(lignesAvoir.map((l) => [l.designation, l.nature, l.quantite, l.prixUnitaireHt, l.tauxTva, l.totalHt]), [[designationLigne, 'PRESTATION', '1.000', '501.03', '20.00', '501.03']], 'ligne de l’avoir en base');
      assert.deepEqual(await b.ventilation(avoir.id), [{ tauxTva: '20.00', totalHt: '501.03', totalTva: '100.20', totalTtc: '601.23' }], 'ventilation de l’avoir en base');
      const [echeance] = await b.echeancesDeFacture(f.id);
      assert.deepEqual((await creditsEnBase(f.id)).map((x) => ({ ...x, id: undefined })), [{
        id: undefined, echeanceFactureeId: echeance.id, avoirId: avoir.id, avoirLigneId: lignesAvoir[0].id, effetLe: '2026-06-23', montantDuHt: '463.53', montantCrediteHt: '501.03', cleEnvoi, createdById: b.secours.id,
      }], 'échéance créditée en base');
      assert.equal(echeance.annulee, false, 'l’échéance reste non annulée (jamais refacturée)');
      // Journal de la facture d'origine (RC-5) et de l'avoir.
      assert.deepEqual((await journalDe(f.id, 'CREDIT_RESILIATION')).map((j) => [j.detail, j.acteurId]), [[
        `Avoir de résiliation ${avoir.numero} de la facture ${f.numero} (part après le 23-06-2026) ; période du 01-01-2026 au 31-12-2026 ; TVA 20 % : dû ${eurosJournal(46353n)}, crédit brut ${eurosJournal(50103n)}, crédité ${eurosJournal(50103n)} HT et ${eurosJournal(10020n)} de TVA`,
        b.secours.id,
      ]], 'journal de la facture d’origine');
      assert.deepEqual((await journalDe(avoir.id, 'CREATION_AVOIR_PARTIEL')).map((j) => j.detail), [`Avoir de résiliation de la facture ${f.numero} (part après le 23-06-2026)`], 'journal de l’avoir');
      // Trop-perçu : 1 157,47 − 601,23 − 1 157,47 = −601,23 € ; la facture reste réglée.
      assert.deepEqual([(await solde(f.id)).resteDu, (await b.facture(f.id)).statut], [-601.23, 'REGLEE'], 'trop-perçu de 601,23 € à rembourser');
      // Invariant : facture − avoir = facture du dû (463,53 € HT, TVA du reste 92,71 €).
      assert.deepEqual(await resteParTaux(f.id), { 20: [46353n, 9271n] }, 'reste de la facture = facture du dû');
      assert.equal(tvaDe(46353n, '20'), 9271n);
      // PDF de l'avoir : totaux dus après la réduction.
      const pdf = await b.pdf(avoir.id);
      assert.ok(pdf.includes('Total après réduction : 463,53 € HT, TVA 92,71 €'), `PDF après réduction : ${pdf.slice(0, 400)}`);
      assert.ok(pdf.includes('Taux 20 % : 463,53 € HT, TVA 92,71 €') || pdf.includes('Taux 20,00 % : 463,53 € HT, TVA 92,71 €'), 'PDF : reste au taux');
      // Effets sur le contrat : liste vidée, mention de l'échéancier, jamais refacturée, avoir total refusé, clôture admise.
      e = await b.echeancier(ct.id);
      assert.deepEqual([e.periodesFactureesAuDelaResiliation, e.ecartConcordance], [[], null], 'période retirée de la liste, sans écart de concordance');
      const figee = e.periodes.flatMap((x) => x.lignes).find((l) => l.creditee);
      // `borneLe` (lot K-3a-3a) : la borne des sommes dues, ici la date d'effet (résiliation sans la facturation jusqu'au terme).
      assert.deepEqual(figee?.creditee, { avoirId: avoir.id, avoirNumero: avoir.numero, avecAvoir: true, montantCrediteHt: 501.03, effetLe: '2026-06-23', borneLe: '2026-06-23' }, 'ligne figée : créditée par l’avoir');
      const etat = await b.ok(b.appeler('get', '/contrats-recurrents/facturation-automatique'));
      assert.ok(!etat.periodesSansFacture.some((x) => x.contrat.id === ct.id && x.periodeDebut === '2026-01-01'), 'facturation automatique : 2026 n’est pas à refacturer');
      await b.refuse(() => b.creer(ct.id, '2026-01-01', { totalHtAttendu: 463.53 }), 409, REFUS.dejaFacturee, 'aucune seconde facture de 2026');
      await b.refuse(() => b.avoirTotal(f.id), 409, TEXTES.avoirsPartielsExistent, 'avoir total refusé après l’avoir de résiliation');
      await b.refuse(() => crediter(f.id), 409, TEXTES.rienACrediter, 'second avoir : rien à créditer');
      // Rejeu par la même clé et le même compte : le même avoir, rien d'écrit.
      const rejeu = await b.sansEcriture(() => crediter(f.id, { cleEnvoi, totalTtcAttendu: 601.23 }), 200, 'rejeu');
      assert.deepEqual([rejeu.dejaEnregistre, rejeu.sansAvoir, rejeu.echeancesCreditees, rejeu.avoir.id, rejeu.avoir.numero, rejeu.avoir.totalTtc], [true, false, 1, avoir.id, avoir.numero, 601.23], 'rejeu : même avoir');
      const { tables: tablesCloture } = await ecriture(() => b.changerStatut(ct.id, 'TERMINE'), 200, 'clôture après l’avoir');
      assert.deepEqual(tablesCloture, ['ContratRecurrent', 'ContratRecurrentLigne', 'JournalSaisieChantier'], 'clôture : contrat, ligne, journal');
      assert.deepEqual((await lignesContrat(ct.id)).map((l) => l.dateFin), ['2026-06-23'], 'ligne close à la date d’effet (garde en base admise)');
    });

    // QF, point 1, même cas non réglé (critère observable du cadrage) : la facture d'origine reste émise, réglée par l'avoir en
    // partie, reste dû 1 157,47 − 601,23 = 556,24 € (TTC d'une facture du dû : 463,53 + 92,71). Puis l'avoir partiel saisi, bloqué
    // avant, est de nouveau possible (QE : « Un autre avoir partiel sera ensuite possible »), à la TVA de la route générique sur le
    // cumul (geste de 10,00 € : tva(511,03) − tva(501,03) = 102,21 − 100,21 = 2,00 €). Écarte : un reste dû de 556,23 € (avoir à
    // 100,21 € de TVA) ; une facture passée réglée ; l'avoir partiel saisi toujours bloqué après le crédit.
    test('E1, facture non réglée : reste dû 556,24 € après l’avoir (601,23 € TTC), facture toujours émise ; avoir partiel saisi bloqué avant, possible après', async () => {
      const { contrat: ct } = await contratE1();
      const f = await factureEmise(ct.id, '2026-01-01');
      await resilieE1(ct.id);
      await b.refuse(() => avoirGenerique(f.id, [['TEST geste bloqué', 10, 20]]), 409, TEXTES.generiqueBloque('23-06-2026'), 'avoir partiel saisi bloqué');
      const a = await apercuOk(f.id);
      assert.deepEqual([a.statutFacture, a.totalHt, a.totalTva, a.totalTtc, a.resteDuAvant, a.resteDuApres], ['EMISE', 501.03, 100.2, 601.23, 1157.47, 556.24], 'aperçu : reste dû après');
      const r = await credite(f.id, { totalTtcAttendu: 601.23 });
      assert.deepEqual([r.avoir.totalHt, r.avoir.totalTva, r.avoir.totalTtc], [501.03, 100.2, 601.23]);
      assert.deepEqual([(await solde(f.id)).resteDu, (await b.facture(f.id)).statut], [556.24, 'EMISE'], 'reste dû 556,24 €, facture émise');
      assert.equal(556_24n, 46353n + 9271n, 'TTC d’une facture du dû');
      const geste = await b.ok(avoirGenerique(f.id, [['TEST geste après le crédit', 10, 20]]), 201);
      assert.deepEqual([geste.totalHt, geste.totalTva], [10, 2], 'avoir partiel saisi débloqué, TVA de la route générique');
      assert.equal(temoin.generique({ anterieursHt: 50103n, ht: 1000n, taux: '20' }), 200n);
    });

    // QF, point 2 (E2, deux taux ; exemple 4.5 de l'expert, transposé de 2028 en 2024, bissextiles) : annuel 2024 à 120 € HT par mois
    // à 20 % et 30 € à 10 %, remise de 10 % ; facturé 1 296,00 € (TVA 259,20 €) et 324,00 € (TVA 32,40 €) ; effet le 15-03-2024,
    // F = 2 + 15/31 : dû 268,26 € (TVA 53,65 €) et 67,06 € (TVA 6,71 €) ; avoir 1 027,74 € HT, TVA 205,55 € à 20 % ; 256,94 € HT,
    // TVA 25,69 € à 10 % ; total 1 284,68 € HT, TVA 231,24 €, TTC 1 515,92 €. Écarte : une TVA globale au seul taux de 20 % (256,94
    // € à 20 % : 51,39 € au lieu de 25,69 €) ; un taux oublié ; un prorata aux jours de l'année (75/366 : crédits 1 030,43 € et
    // 257,61 €) ; la date d'effet exclue (F = 2 + 14/31 : crédits 1 031,23 € et 257,81 €) ; les taux inversés entre les lignes.
    test('E2, deux taux : 1 027,74 € HT et 205,55 € de TVA à 20 %, 256,94 € et 25,69 € à 10 % ; TTC 1 515,92 € ; deux lignes, ventilation par taux ; reste de la facture = facture du dû à chaque taux', async () => {
      const lignesT = [['120', '20'], ['30', '10']].map(([prix, taux]) => {
        const fa = exact.abonnement({ prix, taux: '10', debut: '2024-01-01', fin: '2024-12-31' }).ht;
        const du = exact.abonnement({ prix, taux: '10', debut: '2024-01-01', fin: '2024-03-15' }).ht;
        return { taux, fa, du, ...temoin.avoir({ factureHt: fa, factureTva: exact.tva(fa, taux), credit: fa - du, taux }) };
      });
      assert.deepEqual(lignesT.map((x) => [x.fa, x.du, x.ht, x.tva]), [[129600n, 26826n, 102774n, 20555n], [32400n, 6706n, 25694n, 2569n]], 'témoin E2');
      const d20 = `TEST Abonnement 20 % E2 ${b.suffixe()}`; const d10 = `TEST Option 10 % E2 ${b.suffixe()}`;
      const ct = await contrat({ dateDebut: '01-01-2024', periodiciteFacturationMois: 12, tauxRemise: '10', lignes: [
        b.ligne({ designation: d20, prixUnitaireHt: '120', dateDebut: '01-01-2024' }), b.ligne({ designation: d10, prixUnitaireHt: '30', tauxTva: '10', dateDebut: '01-01-2024' }),
      ] });
      const f = await factureEmise(ct.id, '2024-01-01');
      assert.deepEqual(await b.ventilation(f.id), [
        { tauxTva: '10.00', totalHt: '324.00', totalTva: '32.40', totalTtc: '356.40' }, { tauxTva: '20.00', totalHt: '1296.00', totalTva: '259.20', totalTtc: '1555.20' },
      ], 'facture 2024');
      await resilie(ct.id, { dateDemande: '15-02-2024', dateEffet: '15-03-2024' });
      const a = await apercuOk(f.id);
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc], [1284.68, 231.24, 1515.92], 'aperçu : totaux');
      assert.deepEqual(a.ventilationTva, [{ tauxTva: 10, totalHt: 256.94, totalTva: 25.69, totalTtc: 282.63 }, { tauxTva: 20, totalHt: 1027.74, totalTva: 205.55, totalTtc: 1233.29 }], 'aperçu : ventilation');
      const r = await credite(f.id, { totalTtcAttendu: 1515.92 });
      const avoirId = r.avoir.id;
      assert.deepEqual(await b.ventilation(avoirId), [
        { tauxTva: '10.00', totalHt: '256.94', totalTva: '25.69', totalTtc: '282.63' }, { tauxTva: '20.00', totalHt: '1027.74', totalTva: '205.55', totalTtc: '1233.29' },
      ], 'ventilation de l’avoir en base');
      assert.deepEqual((await b.lignesFacture(avoirId)).map((l) => [l.designation, l.tauxTva, l.totalHt]), [
        [TEXTES.ligne(`${d20} du 01-01-2024 au 31-12-2024`, '16-03-2024', '31-12-2024', '15-03-2024'), '20.00', '1027.74'],
        [TEXTES.ligne(`${d10} du 01-01-2024 au 31-12-2024`, '16-03-2024', '31-12-2024', '15-03-2024'), '10.00', '256.94'],
      ], 'une ligne par échéance, dans l’ordre des lignes de la facture');
      assert.deepEqual(await resteParTaux(f.id), { 10: [6706n, 671n], 20: [26826n, 5365n] }, 'reste = facture du dû à chaque taux');
      assert.deepEqual([tvaDe(6706n, '10'), tvaDe(26826n, '20')], [671n, 5365n], 'TVA du reste arrondie une fois par taux');
      assert.deepEqual((await creditsEnBase(f.id)).map((x) => [x.montantDuHt, x.montantCrediteHt]).sort(), [['268.26', '1027.74'], ['67.06', '256.94']], 'deux échéances créditées');
      p.e2 = { contrat: ct, facture: f, avoirId };
    });

    // QF, point 3 (E3, demi-centime du HT ; transposé de 2028 en 2024) : 50,10 € HT par mois, remise de 10 %, effet le 15-06-2024 :
    // facturé 541,08 € (TVA 108,22 €) ; dû 45,09 × 5,5 = 247,995 € → 248,00 € (demi au-dessus) ; avoir 293,08 € HT, TVA 108,22 −
    // 49,60 = 58,62 €, TTC 351,70 €. Écarte : un dû tronqué (247,99 € : avoir 293,09 €).
    test('E3, demi-centime du HT : dû 248,00 € (et non 247,99 €) ; avoir 293,08 € HT, TVA 58,62 €, TTC 351,70 €', async () => {
      const fa = exact.abonnement({ prix: '50.10', taux: '10', debut: '2024-01-01', fin: '2024-12-31' }).ht;
      const du = exact.abonnement({ prix: '50.10', taux: '10', debut: '2024-01-01', fin: '2024-06-15' }).ht;
      const tronque = exact.abonnement({ prix: '50.10', taux: '10', debut: '2024-01-01', fin: '2024-06-15' }, exact.tronque).ht;
      const t = temoin.avoir({ factureHt: fa, factureTva: exact.tva(fa, '20'), credit: fa - du, taux: '20' });
      assert.deepEqual([fa, exact.tva(fa, '20'), du, tronque, t.ht, t.tva], [54108n, 10822n, 24800n, 24799n, 29308n, 5862n], 'témoin E3');
      const ct = await contrat({ dateDebut: '01-01-2024', periodiciteFacturationMois: 12, tauxRemise: '10', lignes: [ligne('Demi-centime E3', '50.10', { dateDebut: '01-01-2024' })] });
      const f = await factureEmise(ct.id, '2024-01-01');
      assert.deepEqual([f.totalHt, f.totalTva], ['541.08', '108.22']);
      await resilie(ct.id, { dateDemande: '15-05-2024', dateEffet: '15-06-2024' });
      const a = await apercuOk(f.id);
      assert.deepEqual([a.echeances[0].duHt, a.totalHt, a.totalTva, a.totalTtc], [248, 293.08, 58.62, 351.7], 'aperçu');
      const r = await credite(f.id, { totalTtcAttendu: 351.7 });
      assert.deepEqual([r.avoir.totalHt, r.avoir.totalTva, r.avoir.totalTtc], [293.08, 58.62, 351.7], 'avoir émis');
      assert.deepEqual((await creditsEnBase(f.id)).map((x) => [x.montantDuHt, x.montantCrediteHt]), [['248.00', '293.08']]);
    });

    // QF, point 4 (E3b, demi-centime de la TVA du dû, à 10 % ; transposé de 2028 en 2024) : 20,02 € HT par mois, remise de 10 %,
    // effet le 15-03-2024 : facturé 216,22 € (TVA 21,62 €) ; dû 18,018 × 77/31 = 44,754… → 44,75 €, TVA exacte 4,475 € → 4,48 € ;
    // avoir 171,47 € HT, TVA 21,62 − 4,48 = 17,14 €, TTC 188,61 €. Écarte : la TVA de la route générique ou calculée sur le crédit
    // (tva(171,47) = 17,15 € ; TTC 188,62 €) ; une TVA du dû tronquée (4,47 € : 17,15 €).
    test('E3b, demi-centime de la TVA à 10 % : avoir 171,47 € HT, TVA 17,14 € (la route générique donnerait 17,15 €), TTC 188,61 €', async () => {
      const fa = exact.abonnement({ prix: '20.02', taux: '10', debut: '2024-01-01', fin: '2024-12-31' }).ht;
      const du = exact.abonnement({ prix: '20.02', taux: '10', debut: '2024-01-01', fin: '2024-03-15' }).ht;
      const t = temoin.avoir({ factureHt: fa, factureTva: exact.tva(fa, '10'), credit: fa - du, taux: '10' });
      assert.deepEqual([fa, exact.tva(fa, '10'), du, exact.tva(du, '10'), exact.tva(du, '10', exact.tronque), t.ht, t.tva], [21622n, 2162n, 4475n, 448n, 447n, 17147n, 1714n], 'témoin E3b');
      assert.equal(temoin.generique({ ht: t.ht, taux: '10' }), 1715n, 'lecture écartée : route générique 17,15 €');
      const ct = await contrat({ dateDebut: '01-01-2024', periodiciteFacturationMois: 12, tauxRemise: '10', lignes: [ligne('Demi-centime TVA E3b', '20.02', { tauxTva: '10', dateDebut: '01-01-2024' })] });
      const f = await factureEmise(ct.id, '2024-01-01');
      assert.deepEqual([f.totalHt, f.totalTva], ['216.22', '21.62']);
      await resilie(ct.id, { dateDemande: '15-02-2024', dateEffet: '15-03-2024' });
      const a = await apercuOk(f.id);
      assert.deepEqual([a.echeances[0].duHt, a.totalHt, a.totalTva, a.totalTtc], [44.75, 171.47, 17.14, 188.61], 'aperçu');
      const r = await credite(f.id, { totalTtcAttendu: 188.61 });
      assert.deepEqual([r.avoir.totalHt, r.avoir.totalTva, r.avoir.totalTtc], [171.47, 17.14, 188.61], 'avoir émis');
      assert.deepEqual(await resteParTaux(f.id), { 10: [4475n, 448n] }, 'reste = facture du dû (TVA 4,48 €)');
    });

    // QF, point 6 (E6, geste commercial antérieur non désigné ; option (c) de QA, recommandée, codée en attendant la réponse de Nelson : aucune déduction présumée) :
    // E1 avec un geste de 50,00 € HT émis par la route générique avant la résiliation (TVA 10,00 €). Avoir 501,03 € HT, TVA (192,91 −
    // 10,00) − tva(413,53) = 182,91 − 82,71 = 100,20 € ; reste 413,53 € HT, 82,71 € de TVA, TTC 496,24 €. Écarte l'option (a) « tout
    // déduire » (451,03 € et 90,20 € : 60,00 € TTC de geste repris au client). Plus le geste de 0,01 € (TVA 0,00 €) : avoir 501,03
    // € HT, TVA 192,91 − tva(463,52) = 192,91 − 92,70 = 100,21 € ; écarte la formule du premier cadrage (RC-1 : 192,91 − 0 −
    // tva(463,53) = 100,20 €), dont le reste (463,52 € et 92,71 €) ne serait plus une facture du reste (92,70 €).
    test('E6, gestes antérieurs non désignés : geste de 50,00 € → avoir 501,03 € et 100,20 €, reste 413,53 € et 82,71 € (TTC 496,24 €) ; geste de 0,01 € → TVA 100,21 € (formule générale, RC-1) ; l’aperçu liste les avoirs déjà émis', async () => {
      const fa = 96456n; const tvaF = 19291n; const credit = 50103n;
      const t50 = temoin.avoir({ factureHt: fa, factureTva: tvaF, anterieursHt: 5000n, anterieursTva: 1000n, credit, taux: '20' });
      const ta = temoin.avoir({ factureHt: fa, factureTva: tvaF, anterieursHt: 5000n, anterieursTva: 1000n, designesHt: 5000n, credit, taux: '20' });
      const t001 = temoin.avoir({ factureHt: fa, factureTva: tvaF, anterieursHt: 1n, anterieursTva: 0n, credit, taux: '20' });
      assert.deepEqual([t50.ht, t50.tva, ta.ht, ta.tva, t001.ht, t001.tva], [50103n, 10020n, 45103n, 9020n, 50103n, 10021n], 'témoin E6 : (c), (a) écartée, geste de 0,01 €');
      assert.equal(temoin.cadrage({ factureTva: tvaF, du: 46353n, taux: '20' }), 10020n, 'lecture écartée (RC-1) : formule du premier cadrage, 100,20 €');
      for (const [geste, tvaGeste, attendu, reste] of [['50', 10, { ht: 501.03, tva: 100.2, ttc: 601.23 }, { 20: [41353n, 8271n] }], ['0.01', 0, { ht: 501.03, tva: 100.21, ttc: 601.24 }, { 20: [46352n, 9270n] }]]) {
        const { contrat: ct } = await contratE1();
        const f = await factureEmise(ct.id, '2026-01-01');
        const g = await b.ok(avoirGenerique(f.id, [[`TEST geste commercial de ${geste} €`, Number(geste), 20]]), 201);
        assert.deepEqual([g.totalHt, g.totalTva], [Number(geste), tvaGeste], `geste de ${geste} € émis par la route générique`);
        await resilieE1(ct.id);
        const a = await apercuOk(f.id);
        assert.deepEqual(a.avoirsAnterieurs.map((x) => [x.id, x.numero, x.totalHt, x.totalTva]), [[g.id, g.numero, Number(geste), tvaGeste]], 'aperçu : avoir déjà émis listé');
        assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc, a.avoirsDesignes], [attendu.ht, attendu.tva, attendu.ttc, []], `aperçu après un geste de ${geste} €`);
        assert.deepEqual(a.lignes.map((l) => l.designation.includes('déduction faite') || l.designation.includes('dans la limite')), [false], 'pas de suffixe sans désignation ni plafond');
        const r = await credite(f.id, { totalTtcAttendu: attendu.ttc });
        assert.deepEqual([r.avoir.totalHt, r.avoir.totalTva, r.avoir.totalTtc], [attendu.ht, attendu.tva, attendu.ttc], `avoir après un geste de ${geste} €`);
        assert.deepEqual(await resteParTaux(f.id), reste, 'reste de la facture');
        const [[ht, tva]] = Object.values(reste);
        assert.equal(tvaDe(ht, '20'), tva, 'reste = facture du reste (TVA du HT restant)');
        if (geste === '50') {
          assert.equal((await solde(f.id)).resteDu, 496.24, 'reste dû 496,24 € TTC');
          p.e6 = { facture: f, geste: g };
        }
      }
    });

    // QF, point 7 (E8, plafond ; RC-3 : jamais de refus) : annuel du 01-01-2026 (87,37 € HT par mois, remise de 8 %), 2026 facturée
    // et émise, geste de 50,00 € (TVA 10,00 €), puis rétractation reçue le 10-01-2026 à effet de la veille du début : tout est
    // crédité (dû 0, la période est absente de l'échéancier raccourci), crédit brut 964,56 € ; HT plafonné au reste de la facture,
    // 914,56 € ; TVA 182,91 − tva(0) = 182,91 € ; TTC 1 097,47 € ; reste nul, facture réglée par ses avoirs. La ligne dit le plafond
    // (QD). Écarte : un refus (409, impasse de B1) ; un avoir de 964,56 € (plafond dépassé, refusé par la garde en base) ; la TVA
    // sur le crédit (182,91 € : même valeur ; écartée ailleurs) ; une période créditée commençant le lendemain de la date d'effet
    // (01-01-2026 : la ligne commence après la date d'effet, la part va de son début à sa fin).
    test('E8, plafond : rétractation après un geste de 50,00 € → avoir 914,56 € HT, TVA 182,91 €, reste nul, aucun 409 ; ligne « dans la limite du montant restant à créditer » nommant le geste', async () => {
      const t = temoin.avoir({ factureHt: 96456n, factureTva: 19291n, anterieursHt: 5000n, anterieursTva: 1000n, credit: 96456n, taux: '20' });
      assert.deepEqual([t.ht, t.tva], [91456n, 18291n], 'témoin E8');
      const designation = `TEST Annuel E8 K-3a-2b ${b.suffixe()}`;
      const ct2 = await contrat({ dateDebut: '01-01-2026', periodiciteFacturationMois: 12, tauxRemise: '8', lignes: [b.ligne({ designation, prixUnitaireHt: '87.37', dateDebut: '01-01-2026' })] });
      const f2 = await factureEmise(ct2.id, '2026-01-01');
      assert.deepEqual([f2.totalHt, f2.totalTva], ['964.56', '192.91']);
      const g = await b.ok(avoirGenerique(f2.id, [['TEST geste avant la rétractation', 50, 20]]), 201);
      await resilie(ct2.id, { nature: 'RETRACTATION', dateDemande: '10-01-2026', dateEffet: '31-12-2025' });
      const a = await apercuOk(f2.id);
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc, a.resteDuApres, a.echeances[0].duHt, a.echeances[0].creditBrutHt, a.echeances[0].crediteHt], [914.56, 182.91, 1097.47, 0, 0, 964.56, 914.56], 'aperçu plafonné');
      const designationLigne = TEXTES.ligne(`${designation} du 01-01-2026 au 31-12-2026`, '01-01-2026', '31-12-2026', '31-12-2025', TEXTES.plafond(g.numero, fr(b.jour)));
      assert.deepEqual(a.lignes.map((l) => [l.designation, l.totalHt]), [[designationLigne, 914.56]], 'ligne : part du début de la ligne, plafond nommé');
      const r = await credite(f2.id, { totalTtcAttendu: 1097.47 });
      assert.deepEqual([r.avoir.totalHt, r.avoir.totalTva, r.avoir.totalTtc], [914.56, 182.91, 1097.47], 'avoir émis');
      assert.deepEqual(await resteParTaux(f2.id), { 20: [0n, 0n] }, 'reste nul');
      assert.deepEqual([(await solde(f2.id)).resteDu, (await b.facture(f2.id)).statut], [0, 'REGLEE'], 'facture réglée par ses avoirs');
      assert.deepEqual((await creditsEnBase(f2.id)).map((x) => [x.montantDuHt, x.montantCrediteHt]), [['0.00', '914.56']]);
    });

    // QF, point 8 (E7, avoir désigné qui couvre tout ; option (d)) : E1 avec un crédit manuel de la part émis par la route générique
    // avant la résiliation (501,03 € HT, TVA tva(501,03) = 100,21 €). Sans désignation, l'aperçu montre l'avoir déjà émis et un
    // avoir de 463,53 € et 92,70 € (plafond : double crédit, que la personne évite en désignant). Désigné : HT max(0 ; min(501,03 −
    // 501,03 ; 463,53)) = 0 → taux hors de l'avoir (QB : HT nul, reliquat de TVA −0,01 €) → notée créditée sans avoir : aucun
    // numéro consommé, EcheanceCreditee sans avoir (dû 463,53 €, crédité 0,00 €), trace au journal (RC-5). Reste 463,53 € et 92,70
    // € (écart préexistant d'un centime, laissé par l'avoir manuel). Écarte : une pièce de TVA seule (0,00 € HT, −0,01 €) ; un refus ;
    // le double crédit (556,23 € TTC) émis malgré la désignation ; un numéro consommé.
    test('E7, avoir désigné qui couvre toute la part : aperçu sans avoir, « Noter la part créditée » — 201 sans avoir, aucun numéro consommé, échéance créditée à 0,00 €, trace au journal (reliquat −0,01 €) ; sans désignation, l’aperçu montrait 463,53 € et 92,70 €', async () => {
      const { contrat: ct, designation } = await contratE1();
      const f = await factureEmise(ct.id, '2026-01-01');
      const manuel = await b.ok(avoirGenerique(f.id, [['TEST crédit manuel de la part', 501.03, 20]]), 201);
      assert.deepEqual([manuel.totalHt, manuel.totalTva], [501.03, 100.21], 'crédit manuel, TVA de la route générique');
      await resilieE1(ct.id);
      const sans = await apercuOk(f.id);
      const designationPlafond = TEXTES.ligne(`${designation} du 01-01-2026 au 31-12-2026`, '24-06-2026', '31-12-2026', '23-06-2026', TEXTES.plafond(manuel.numero, fr(b.jour)));
      assert.deepEqual([sans.totalHt, sans.totalTva, sans.totalTtc, sans.lignes.map((l) => l.designation)], [463.53, 92.7, 556.23, [designationPlafond]], 'sans désignation : plafond (double crédit évitable)');
      const avec = await apercuOk(f.id, [manuel.id]);
      assert.deepEqual([avec.sansAvoir, avec.lignes, avec.ventilationTva, avec.totalHt, avec.totalTva, avec.totalTtc, avec.avoirsDesignes], [true, [], [], 0, 0, 0, [manuel.id]], 'désigné : rien à créditer');
      assert.deepEqual(avec.taux.map((x) => [x.designeHt, x.totalHt, x.horsAvoir, x.reliquatTva]), [[501.03, 0, true, -0.01]], 'taux hors de l’avoir, reliquat −0,01 €');
      assert.deepEqual(avec.echeances.map((x) => [x.duHt, x.creditBrutHt, x.crediteHt]), [[463.53, 501.03, 0]]);
      const annee = Number(b.jour.slice(0, 4));
      const sequenceAvant = await sequenceAvoirs(annee);
      const cleEnvoi = randomUUID();
      const { res, tables } = await ecriture(() => crediter(f.id, { avoirsDesignes: [manuel.id], cleEnvoi, totalTtcAttendu: 0 }), 201, 'crédit sans avoir');
      assert.deepEqual(res.body, { avoir: null, sansAvoir: true, echeancesCreditees: 1 }, 'réponse : aucun avoir');
      assert.deepEqual(tables, ['EcheanceCreditee', 'JournalFacture'], 'seules l’échéance créditée et la trace au journal sont écrites');
      assert.equal(await sequenceAvoirs(annee), sequenceAvant, 'aucun numéro consommé');
      assert.deepEqual((await avoirsDe(f.id)).map((x) => x.id), [manuel.id], 'aucun nouvel avoir');
      assert.deepEqual((await creditsEnBase(f.id)).map((x) => [x.avoirId, x.avoirLigneId, x.montantDuHt, x.montantCrediteHt, x.cleEnvoi]), [[null, null, '463.53', '0.00', cleEnvoi]], 'échéance créditée sans avoir');
      assert.deepEqual((await journalDe(f.id, 'CREDIT_RESILIATION')).map((j) => j.detail), [
        `Part après la date d’effet de la résiliation (23-06-2026) de la facture ${f.numero} notée créditée sans avoir ; période du 01-01-2026 au 31-12-2026 ; TVA 20 % : dû ${eurosJournal(46353n)}, crédit brut ${eurosJournal(50103n)}, crédité ${eurosJournal(0n)} HT et ${eurosJournal(0n)} de TVA ; rien à créditer, écart de TVA restant ${eurosJournal(-1n)} ; cause : part déjà couverte par l’avoir n° ${manuel.numero} du ${fr(b.jour)}`,
      ], 'trace au journal (RC-5)');
      assert.deepEqual(await resteParTaux(f.id), { 20: [46353n, 9270n] }, 'reste 463,53 € et 92,70 € (écart préexistant)');
      // Rejeu d'un crédit sans avoir : 200, rien d'écrit.
      const rejeu = await b.sansEcriture(() => crediter(f.id, { avoirsDesignes: [manuel.id], cleEnvoi }), 200, 'rejeu du crédit sans avoir');
      assert.deepEqual(rejeu, { avoir: null, sansAvoir: true, echeancesCreditees: 1, dejaEnregistre: true });
      const e = await b.echeancier(ct.id);
      assert.deepEqual([e.periodesFactureesAuDelaResiliation, e.periodes.flatMap((x) => x.lignes).find((l) => l.creditee)?.creditee],
        [[], { avoirId: null, avoirNumero: null, avecAvoir: false, montantCrediteHt: 0, effetLe: '2026-06-23', borneLe: '2026-06-23' }], 'liste vidée, ligne notée créditée sans avoir');
    });

    // QF, point 9 (cas résiduel HT > 0 et TVA < 0 ; RC-2), construit par un contrat (exemple de l'avis : facture 1,02 € HT et
    // 0,20 € de TVA, avoir générique de 0,03 € et 0,01 €, part de 0,01 €) : annuel 2025 à 0,10 € HT par mois, remise de 15 % (prix
    // exact de l'année 1,02 €, TVA 0,204 → 0,20 €) ; geste de 0,03 € (TVA tva(0,03) = 0,01 €) ; résiliation à effet du 29-12-2025 :
    // dû 0,085 × (11 + 29/31) = 1,0145… → 1,01 € ; crédit 0,01 € ; HT 0,01 € ; TVA 0,19 − tva(0,98) = 0,19 − 0,20 = −0,01 € →
    // ramenée à 0,00 € ; reste 0,98 € et 0,19 € (écart préexistant, dans la tolérance de BR-CO-17). Écarte : un refus ; une TVA
    // négative (refusée par la garde en base) ; un taux ignoré (le client perdrait 0,01 € HT) ; la TVA sur le crédit (0,00 € :
    // même valeur, d'où le drapeau et la trace vérifiés).
    test('cas résiduel HT > 0 et TVA < 0 : avoir de 0,01 € HT, TVA ramenée à 0,00 €, émis sans refus ; trace « TVA ramenée à 0,00 € » au journal', async () => {
      const fa = exact.abonnement({ prix: '0.10', taux: '15', debut: '2025-01-01', fin: '2025-12-31' }).ht;
      const du = exact.abonnement({ prix: '0.10', taux: '15', debut: '2025-01-01', fin: '2025-12-29' }).ht;
      const t = temoin.avoir({ factureHt: fa, factureTva: exact.tva(fa, '20'), anterieursHt: 3n, anterieursTva: temoin.generique({ ht: 3n, taux: '20' }), credit: fa - du, taux: '20' });
      assert.deepEqual([fa, exact.tva(fa, '20'), du, temoin.generique({ ht: 3n, taux: '20' }), t.ht, t.tva, t.tvaRameneeAZero], [102n, 20n, 101n, 1n, 1n, 0n, true], 'témoin du cas résiduel');
      const ct = await contrat({ periodiciteFacturationMois: 12, tauxRemise: '15', lignes: [ligne('Résiduel', '0.10')] });
      const f = await factureEmise(ct.id, '2025-01-01');
      assert.deepEqual([f.totalHt, f.totalTva], ['1.02', '0.20']);
      const g = await b.ok(avoirGenerique(f.id, [['TEST geste de 0,03 €', 0.03, 20]]), 201);
      assert.deepEqual([g.totalHt, g.totalTva], [0.03, 0.01]);
      await resilie(ct.id, { dateDemande: '30-11-2025', dateEffet: '29-12-2025' });
      const a = await apercuOk(f.id);
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc, a.taux[0].tvaRameneeAZero, a.taux[0].horsAvoir, a.echeances[0].duHt], [0.01, 0, 0.01, true, false, 1.01], 'aperçu');
      const r = await credite(f.id, { totalTtcAttendu: 0.01 });
      assert.deepEqual([r.avoir.totalHt, r.avoir.totalTva, r.avoir.totalTtc], [0.01, 0, 0.01], 'avoir émis');
      assert.deepEqual(await resteParTaux(f.id), { 20: [98n, 19n] }, 'reste 0,98 € et 0,19 €');
      const [trace] = await journalDe(f.id, 'CREDIT_RESILIATION');
      assert.ok(trace.detail.endsWith(`TVA 20 % : dû ${eurosJournal(101n)}, crédit brut ${eurosJournal(1n)}, crédité ${eurosJournal(1n)} HT et ${eurosJournal(0n)} de TVA ; TVA ramenée à 0,00 €`), trace.detail);
    });

    // QF, point 10 (E9, facture à 0,00 € ; N-1010-2, RC-5) : annuel 2025 au prix de période saisi nul (prix mensuel 58,71 €, remise de
    // 5 %), 2025 facturée et émise à 0,00 € ; résiliation à effet du 30-06-2025 : rien à créditer → notée créditée sans avoir (Iris
    // n'émet pas d'avoir à 0,00 €, décision du 10-11-2026), aucun numéro, cause « montant facturé au-delà de la date d'effet nul » ;
    // la période sort de la liste et la clôture est admise. Écarte : un avoir à 0,00 € ; un refus qui laisserait la clôture
    // impossible ; un numéro consommé.
    test('E9, facture à 0,00 € : notée créditée sans avoir, aucun numéro consommé, trace « montant … nul » ; période retirée de la liste, clôture admise', async () => {
      const designation = `TEST Prix saisi nul E9 ${b.suffixe()}`;
      const ct = await contrat({ periodiciteFacturationMois: 12, tauxRemise: '5', lignes: [b.ligne({ designation, prixUnitaireHt: '58.71', prixPeriodeHt: '0' })] });
      const f = await factureEmise(ct.id, '2025-01-01');
      assert.deepEqual([f.totalHt, f.totalTtc, f.statut], ['0.00', '0.00', 'EMISE'], 'facture à 0,00 € émise');
      await resilie(ct.id, { dateDemande: '31-05-2025', dateEffet: '30-06-2025' });
      const a = await apercuOk(f.id);
      assert.deepEqual([a.sansAvoir, a.lignes, a.taux, a.totalTtc, a.echeances.map((x) => [x.montantHt, x.duHt, x.creditBrutHt])], [true, [], [], 0, [[0, 0, 0]]], 'aperçu : rien à créditer');
      const annee = Number(b.jour.slice(0, 4));
      const sequenceAvant = await sequenceAvoirs(annee);
      const r = await credite(f.id);
      assert.deepEqual(r, { avoir: null, sansAvoir: true, echeancesCreditees: 1 });
      assert.equal(await sequenceAvoirs(annee), sequenceAvant, 'aucun numéro');
      assert.deepEqual(await avoirsDe(f.id), [], 'aucun avoir');
      assert.deepEqual((await creditsEnBase(f.id)).map((x) => [x.avoirId, x.montantDuHt, x.montantCrediteHt, x.cleEnvoi]), [[null, '0.00', '0.00', null]]);
      assert.deepEqual((await journalDe(f.id, 'CREDIT_RESILIATION')).map((j) => j.detail), [
        `Part après la date d’effet de la résiliation (30-06-2025) de la facture ${f.numero} notée créditée sans avoir ; période du 01-01-2025 au 31-12-2025 ; cause : montant facturé au-delà de la date d’effet nul`,
      ]);
      assert.deepEqual((await b.echeancier(ct.id)).periodesFactureesAuDelaResiliation, [], 'liste vidée');
      await b.ok(b.changerStatut(ct.id, 'TERMINE'));
      assert.deepEqual((await lignesContrat(ct.id)).map((l) => l.dateFin), ['2025-06-30'], 'clôture admise, ligne close à la date d’effet');
    });

    // R-1012-1 de l'avis de l'expert-comptable sur #1012 (« Une ligne dont le dû recalculé atteint ou dépasse le montant figé n'a
    // rien à créditer. On ne la refuse jamais, et on ne la refacture jamais. » ; QB de l'avis sur le cadrage), exemple de l'avis :
    // maintenance à prix annuel de 12,06 € HT facturée par mois, année 2025 entièrement couverte ; les onze premiers mois valent
    // arrondi(12,06 / 12) = 1,01 € (1,005), décembre porte la régularisation, 12,06 − 11 × 1,01 = 0,95 € (figé à la facture) ;
    // résiliation à effet du 30-12-2025 : l'année n'est plus entière, donc plus régularisée (Q8 A), et le dû de décembre vaut
    // arrondi(12,06 / 12 × 30/31) = 0,97 € (0,9725…) > 0,95 €. Dû retenu = montant figé, crédit brut 0 : notée créditée sans avoir,
    // aucun numéro consommé ; EcheanceCreditee au dû retenu 0,95 € (montantDuHt) et crédité 0,00 € ; trace au journal avec le dû
    // recalculé et la cause ; la période sort de la liste, l'avoir partiel saisi se débloque, la clôture est admise.
    // Écarte : le refus 409 « Le dû recalculé dépasse le montant facturé d’une ligne. » (avant le correctif : impasse de la liste,
    // de la clôture et de l'avoir saisi) ; la date d'effet exclue (29/31 : dû 0,94 €, avoir de 0,01 € HT) ; le dû recalculé de
    // 0,97 € stocké (la garde en base « dû + crédit ≤ montant figé » le refuserait) ; l'écart de 0,02 € refacturé ou repris par une
    // pièce (aucune facture ni aucun avoir nouveaux) ; un avoir à 0,00 € (décision du 10-11-2026).
    test('R-1012-1, ligne seule à prix annuel dont décembre régularisé (0,95 €) vaut moins que le dû recalculé (0,97 €) : aperçu 200 sans avoir, 201 « notée créditée sans avoir », aucun numéro, dû retenu 0,95 € et crédité 0,00 € en base, trace « dû recalculé 0,97 € supérieur au montant facturé 0,95 € » ; liste vidée, avoir saisi débloqué, clôture admise', async () => {
      const mois = Array.from({ length: 11 }, (_, i) => {
        const debut = `2025-${String(i + 1).padStart(2, '0')}-01`;
        return exact.partAnnuelle({ prix: '12.06', debut, fin: plusJours(`2025-${String(i + 2).padStart(2, '0')}-01`, -1) });
      });
      const figeTemoin = exact.prixAnnuel({ prix: '12.06' }) - mois.reduce((s, x) => s + x, 0n);
      const duTemoin = exact.partAnnuelle({ prix: '12.06', debut: '2025-12-01', fin: '2025-12-30' });
      assert.deepEqual([mois[0], mois[10], figeTemoin, duTemoin], [101n, 101n, 95n, 97n], 'témoin : mois ordinaire 1,01 €, décembre régularisé 0,95 €, dû recalculé 0,97 €');
      assert.equal(exact.partAnnuelle({ prix: '12.06', debut: '2025-12-01', fin: '2025-12-29' }), 94n, 'lecture écartée : date d’effet exclue (dû 0,94 €, crédit 0,01 €)');
      const designation = `TEST Maintenance annuelle R-1012-1 ${b.suffixe()}`;
      const ct = await contrat({ type: 'MAINTENANCE', periodiciteFacturationMois: 1, lignes: [b.ligne({ designation, prixUnitaireHt: '12.06', periodePrix: 'AN' })] });
      const f = await factureEmise(ct.id, '2025-12-01');
      assert.deepEqual([f.totalHt, f.totalTva, f.totalTtc], ['0.95', '0.19', '1.14'], 'décembre 2025 facturé et émis, régularisation comprise');
      const [echeance] = await b.echeancesDeFacture(f.id);
      assert.deepEqual([echeance.debut, echeance.fin, echeance.montantHt, echeance.regularisation, echeance.periodePrix, echeance.prixAnnuelHt], ['2025-12-01', '2025-12-31', '0.95', true, 'AN', '12.06'], 'échéance figée : régularisation de fin d’année');
      await resilie(ct.id, { dateDemande: '30-11-2025', dateEffet: '30-12-2025' });
      // Avant le crédit : listée, avoir saisi bloqué, clôture refusée (l'impasse que le refus rendait définitive).
      assert.deepEqual((await b.echeancier(ct.id)).periodesFactureesAuDelaResiliation.map((x) => [x.periodeDebut, x.factures.map((y) => [y.id, y.avoirResiliation])]),
        [['2025-12-01', [[f.id, { aPartirDu: '2025-12-30', possible: true }]]]], 'période listée, bouton possible');
      await b.refuse(() => avoirGenerique(f.id, [['TEST geste bloqué R-1012-1', 0.01, 20]]), 409, TEXTES.generiqueBloque('30-12-2025'), 'avoir partiel saisi bloqué');
      await b.refuse(() => b.changerStatut(ct.id, 'TERMINE'), 409, TEXTES.clotureAuDela('01-12-2025', '30-12-2025'), 'clôture avant le crédit');

      const a = await apercuOk(f.id);
      assert.deepEqual([a.sansAvoir, a.lignes, a.ventilationTva, a.taux, a.totalHt, a.totalTva, a.totalTtc, a.resteDuAvant, a.resteDuApres], [true, [], [], [], 0, 0, 0, 1.14, 1.14], 'aperçu : rien à créditer, totaux à 0');
      assert.deepEqual(a.echeances.map((x) => [x.designation, x.debut, x.fin, x.montantHt, x.duHt, x.creditBrutHt, x.crediteHt]), [[designation, '2025-12-01', '2025-12-31', 0.95, 0.95, 0, 0]], 'aperçu : dû retenu = montant figé, crédit brut 0');
      const annee = Number(b.jour.slice(0, 4));
      const sequenceAvant = await sequenceAvoirs(annee);
      const cleEnvoi = randomUUID();
      const { res, tables } = await ecriture(() => crediter(f.id, { cleEnvoi, totalTtcAttendu: 0 }), 201, 'part notée créditée sans avoir');
      assert.deepEqual(res.body, { avoir: null, sansAvoir: true, echeancesCreditees: 1 }, 'réponse : aucun avoir');
      assert.deepEqual(tables, ['EcheanceCreditee', 'JournalFacture'], 'seules l’échéance créditée et la trace au journal sont écrites');
      assert.equal(await sequenceAvoirs(annee), sequenceAvant, 'aucun numéro d’avoir consommé');
      assert.deepEqual(await avoirsDe(f.id), [], 'aucun avoir');
      assert.deepEqual((await b.facturesDuContrat(ct.id)).map((x) => [x.id, x.totalHt]), [[f.id, '0.95']], 'aucune facture nouvelle : l’écart n’est pas refacturé');
      assert.deepEqual((await creditsEnBase(f.id)).map((x) => [x.echeanceFactureeId, x.avoirId, x.avoirLigneId, x.effetLe, x.montantDuHt, x.montantCrediteHt, x.cleEnvoi]),
        [[echeance.id, null, null, '2025-12-30', '0.95', '0.00', cleEnvoi]], 'échéance créditée : dû retenu 0,95 € (et non 0,97 €), crédité 0,00 €');
      assert.deepEqual((await journalDe(f.id, 'CREDIT_RESILIATION')).map((j) => j.detail), [
        `Part après la date d’effet de la résiliation (30-12-2025) de la facture ${f.numero} notée créditée sans avoir ; période du 01-12-2025 au 31-12-2025 ; dû recalculé ${eurosJournal(97n)} supérieur au montant facturé ${eurosJournal(95n)} : rien à créditer sur cette ligne ; cause : dû recalculé supérieur au montant facturé`,
      ], 'trace au journal : dû recalculé et cause');
      const e = await b.echeancier(ct.id);
      assert.deepEqual([e.periodesFactureesAuDelaResiliation, e.periodes.flatMap((x) => x.lignes).filter((l) => l.creditee).map((l) => l.creditee)],
        [[], [{ avoirId: null, avoirNumero: null, avecAvoir: false, montantCrediteHt: 0, effetLe: '2025-12-30', borneLe: '2025-12-30' }]], 'liste vidée, ligne notée créditée sans avoir');
      // L'impasse est levée : l'avoir partiel saisi redevient possible, puis la clôture est admise (lignes closes à la date d'effet).
      await b.ok(avoirGenerique(f.id, [['TEST geste après le crédit R-1012-1', 0.01, 20]]), 201);
      await b.ok(b.changerStatut(ct.id, 'TERMINE'));
      assert.deepEqual((await lignesContrat(ct.id)).map((l) => l.dateFin), ['2025-12-30'], 'clôture admise, ligne close à la date d’effet');
    });

    // R-1012-1, second cas de l'avis (« le même cas avec une seconde ligne qui a un crédit : avoir pour la seule seconde ligne ») :
    // même contrat de maintenance (ligne A à prix annuel de 12,06 €, première), plus une ligne M à prix mensuel de 42,48 € HT, même
    // taux de 20 %. Facture de décembre 2025 : A 0,95 € (régularisée), M 42,48 € ; 43,43 € HT, TVA 8,69 € (8,686), TTC 52,12 €.
    // Effet le 30-12-2025 : A dû recalculé 0,97 € > 0,95 € → dû retenu 0,95 €, crédit brut 0, sans ligne d'avoir ; M dû arrondi(42,48 ×
    // 30/31) = 41,11 € (41,1096…), crédit 1,37 €. Avoir : HT min(1,37 ; 43,43) = 1,37 € ; TVA 8,69 − tva(43,43 − 1,37 = 42,06) =
    // 8,69 − 8,41 = 0,28 € ; TTC 1,65 € ; une seule ligne (celle de M, ordre 0) ; trace : au taux, dû 42,06 € (0,95 + 41,11), crédit
    // brut 1,37 €, puis le dû recalculé de A. Reste 42,06 € et 8,41 € = facture du dû retenu.
    // Écarte : le refus 409 de toute la facture (avant le correctif : la part de M restait sans issue) ; le crédit brut négatif de A
    // (−0,02 €) compensé sur M (HT 1,35 €, TVA 0,27 €) ; le dû de 0,97 € gardé dans la TVA (8,69 − tva(42,08) = 0,27 €, TTC 1,64 €, et
    // dû 42,08 € dans la trace) ; la TVA calculée sur le crédit, tva(1,37) = 0,27 € ; le dû de M tronqué (41,10 € : HT 1,38 €) ; la
    // date d'effet exclue (dû de M 39,74 € : HT 2,74 €) ; une ligne d'avoir à 0,00 € pour A.
    test('R-1012-1, avec une seconde ligne qui a un crédit : avoir pour la seule seconde ligne, 1,37 € HT, TVA 0,28 € (et non 0,27 €), TTC 1,65 € ; la ligne plafonnée sans ligne d’avoir (dû retenu 0,95 €, crédité 0,00 €) ; trace qui dit son dû recalculé', async () => {
      const duA = exact.partAnnuelle({ prix: '12.06', debut: '2025-12-01', fin: '2025-12-30' });
      const duM = exact.abonnement({ prix: '42.48', debut: '2025-12-01', fin: '2025-12-30' }).ht;
      const factureHt = 95n + 4248n;
      const factureTva = exact.tva(factureHt, '20');
      assert.deepEqual([duA, duM, factureHt, factureTva], [97n, 4111n, 4343n, 869n], 'témoin : dû de A 0,97 €, dû de M 41,11 €, facture 43,43 € et 8,69 €');
      const t = temoin.avoir({ factureHt, factureTva, credit: 4248n - duM, taux: '20' });
      assert.deepEqual([t.ht, t.tva], [137n, 28n], 'témoin : avoir 1,37 € et 0,28 €');
      const compense = temoin.avoir({ factureHt, factureTva, credit: 4248n - duM + (95n - duA), taux: '20' });
      assert.deepEqual([compense.ht, compense.tva], [135n, 27n], 'lecture écartée : crédit négatif de A compensé (1,35 € et 0,27 €)');
      assert.equal(temoin.cadrage({ factureTva, du: duA + duM, taux: '20' }), 27n, 'lecture écartée : dû de 0,97 € gardé dans la TVA (0,27 €)');
      assert.equal(temoin.generique({ ht: t.ht, taux: '20' }), 27n, 'lecture écartée : TVA du crédit (0,27 €)');
      assert.deepEqual([exact.abonnement({ prix: '42.48', debut: '2025-12-01', fin: '2025-12-30' }, exact.tronque).ht, exact.abonnement({ prix: '42.48', debut: '2025-12-01', fin: '2025-12-29' }).ht], [4110n, 3974n], 'lectures écartées : dû de M tronqué, date d’effet exclue');
      const dA = `TEST Maintenance annuelle A ${b.suffixe()}`; const dM = `TEST Maintenance mensuelle M ${b.suffixe()}`;
      const ct = await contrat({ type: 'MAINTENANCE', periodiciteFacturationMois: 1, lignes: [b.ligne({ designation: dA, prixUnitaireHt: '12.06', periodePrix: 'AN' }), b.ligne({ designation: dM, prixUnitaireHt: '42.48' })] });
      const f = await factureEmise(ct.id, '2025-12-01');
      assert.deepEqual([f.totalHt, f.totalTva, f.totalTtc], ['43.43', '8.69', '52.12'], 'décembre 2025 facturé et émis');
      const ligneDe = Object.fromEntries((await b.echeancesDeFacture(f.id)).map((x) => [x.contratRecurrentLigneId, x]));
      const [echA, echM] = [ligneDe[ct.lignes[0].id], ligneDe[ct.lignes[1].id]];
      assert.deepEqual([[echA.montantHt, echA.regularisation], [echM.montantHt, echM.regularisation]], [['0.95', true], ['42.48', false]], 'échéances figées');
      await resilie(ct.id, { dateDemande: '30-11-2025', dateEffet: '30-12-2025' });

      const a = await apercuOk(f.id);
      assert.deepEqual([a.sansAvoir, a.totalHt, a.totalTva, a.totalTtc, a.resteDuAvant, a.resteDuApres], [false, 1.37, 0.28, 1.65, 52.12, 50.47], 'aperçu : totaux');
      assert.deepEqual(a.echeances.map((x) => [x.designation, x.montantHt, x.duHt, x.creditBrutHt, x.crediteHt]).sort(), [[dA, 0.95, 0.95, 0, 0], [dM, 42.48, 41.11, 1.37, 1.37]].sort(), 'aperçu : A plafonnée, M créditée');
      const designationLigne = TEXTES.ligne(`${dM} du 01-12-2025 au 31-12-2025`, '31-12-2025', '31-12-2025', '30-12-2025');
      assert.deepEqual(a.lignes, [{ ordre: 0, designation: designationLigne, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 1.37, tauxTva: 20, totalHt: 1.37, unite: 'période' }], 'aperçu : une seule ligne, celle de M');
      assert.deepEqual(a.taux, [{ tauxTva: 20, creditBrutHt: 1.37, duHt: 42.06, designeHt: 0, resteHt: 43.43, resteTva: 8.69, totalHt: 1.37, totalTva: 0.28, tvaRameneeAZero: false, horsAvoir: false, reliquatTva: 0 }], 'aperçu : taux (dû retenu 42,06 €)');
      const annee = Number(b.jour.slice(0, 4));
      const sequenceAvant = await sequenceAvoirs(annee);
      const cleEnvoi = randomUUID();
      const r = await credite(f.id, { cleEnvoi, totalTtcAttendu: 1.65 });
      assert.deepEqual([r.sansAvoir, r.echeancesCreditees, r.avoir.totalHt, r.avoir.totalTva, r.avoir.totalTtc], [false, 2, 1.37, 0.28, 1.65], 'avoir émis');
      assert.equal(await sequenceAvoirs(annee), sequenceAvant + 1, 'un numéro d’avoir consommé');
      const [avoir] = await avoirsDe(f.id);
      assert.deepEqual([avoir.id, avoir.totalHt, avoir.totalTva, avoir.totalTtc, avoir.cleEnvoi], [r.avoir.id, '1.37', '0.28', '1.65', cleEnvoi], 'avoir en base');
      const lignesAvoir = await b.lignesFacture(avoir.id);
      assert.deepEqual(lignesAvoir.map((l) => [l.ordre, l.designation, l.quantite, l.prixUnitaireHt, l.tauxTva, l.totalHt]), [[0, designationLigne, '1.000', '1.37', '20.00', '1.37']], 'une seule ligne d’avoir, celle de M');
      assert.deepEqual((await b.sql.query('SELECT "unite" FROM "FactureLigne" WHERE "factureId" = $1', [avoir.id])).rows, [{ unite: 'période' }], 'unité de la ligne de la facture');
      assert.deepEqual(await b.ventilation(avoir.id), [{ tauxTva: '20.00', totalHt: '1.37', totalTva: '0.28', totalTtc: '1.65' }], 'ventilation de l’avoir');
      const credits = Object.fromEntries((await creditsEnBase(f.id)).map((x) => [x.echeanceFactureeId, [x.avoirId, x.avoirLigneId, x.montantDuHt, x.montantCrediteHt]]));
      assert.deepEqual(credits, { [echA.id]: [null, null, '0.95', '0.00'], [echM.id]: [avoir.id, lignesAvoir[0].id, '41.11', '1.37'] }, 'échéances créditées : A sans ligne d’avoir (dû retenu 0,95 €), M rattachée à la ligne d’avoir');
      assert.deepEqual((await journalDe(f.id, 'CREDIT_RESILIATION')).map((j) => j.detail), [
        `Avoir de résiliation ${avoir.numero} de la facture ${f.numero} (part après le 30-12-2025) ; période du 01-12-2025 au 31-12-2025 ; TVA 20 % : dû ${eurosJournal(4206n)}, crédit brut ${eurosJournal(137n)}, crédité ${eurosJournal(137n)} HT et ${eurosJournal(28n)} de TVA ; dû recalculé ${eurosJournal(97n)} supérieur au montant facturé ${eurosJournal(95n)} : rien à créditer sur cette ligne`,
      ], 'trace : dû retenu au taux, dû recalculé de la ligne plafonnée');
      assert.deepEqual(await resteParTaux(f.id), { 20: [4206n, 841n] }, 'reste 42,06 € et 8,41 € = facture du dû retenu');
      assert.deepEqual((await b.echeancier(ct.id)).periodesFactureesAuDelaResiliation, [], 'liste vidée');
    });

    // QF, point 11 (taux sans crédit portant un avoir antérieur ; ligne entièrement après l'effet) : annuel 2025 sans remise, trois
    // lignes : A (prestation, 100,00 € par mois, 20 %), B (prestation, 30,00 € par mois, 10 %, close au 31-03-2025), C (article, 50,00 €
    // par mois, 20 %, du 01-09-2025). Facture 2025 : A 1 200,00 €, B 90,00 €, C 200,00 € ; 20 % : 1 400,00 € et 280,00 € ; 10 % : 90,00 € et
    // 9,00 €. Geste de 10,00 € à 10 % (TVA 1,00 €). Effet le 30-06-2025 : A dû 600,00 €, crédit 600,00 € ; B finie avant l'effet, non
    // concernée ; C absente de l'échéancier raccourci, dû 0, crédit = net figé 200,00 €, part du 01-09-2025 (son début) au 31-12-2025.
    // Avoir au seul taux de 20 % : 800,00 € HT, TVA 280 − tva(600) = 160,00 €, TTC 960,00 € ; écritures par nature 706 600,00 € et
    // 707 200,00 €. Écarte : un taux de 10 % dans l'avoir (ou le geste déduit) ; une part de C datée du lendemain de la date d'effet
    // (01-07-2025) ; un dû de C au prorata (C coupée ou comptée) ; une nature recopiée d'une autre ligne.
    test('taux sans crédit hors de l’avoir, ligne entièrement après l’effet créditée en entier : 800,00 € HT au seul taux de 20 %, TVA 160,00 € ; part de la ligne C du 01-09-2025 ; écritures 706 et 707 par nature', async () => {
      const dA = `TEST Prestation A ${b.suffixe()}`; const dB = `TEST Option B ${b.suffixe()}`; const dC = `TEST Location C ${b.suffixe()}`;
      const ct = await contrat({ periodiciteFacturationMois: 12, lignes: [
        b.ligne({ designation: dA, prixUnitaireHt: '100' }), b.ligne({ designation: dB, prixUnitaireHt: '30', tauxTva: '10' }), b.ligne({ designation: dC, nature: 'ARTICLE', prixUnitaireHt: '50', dateDebut: '01-09-2025' }),
      ] });
      await b.ok(b.cloturerLigne(ct.id, ct.lignes[1].id, '31-03-2025'));
      const f = await factureEmise(ct.id, '2025-01-01', b.par('SA'), { categorie: 'M' });
      assert.deepEqual(await b.ventilation(f.id), [{ tauxTva: '10.00', totalHt: '90.00', totalTva: '9.00', totalTtc: '99.00' }, { tauxTva: '20.00', totalHt: '1400.00', totalTva: '280.00', totalTtc: '1680.00' }]);
      await b.ok(avoirGenerique(f.id, [['TEST geste sur l’option', 10, 10]]), 201);
      await resilie(ct.id, { dateDemande: '31-05-2025', dateEffet: '30-06-2025' });
      const t = temoin.avoir({ factureHt: 140000n, factureTva: 28000n, credit: 80000n, taux: '20' });
      assert.deepEqual([t.ht, t.tva], [80000n, 16000n], 'témoin');
      const a = await apercuOk(f.id);
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc, a.ventilationTva.map((v) => v.tauxTva), a.taux.map((x) => x.tauxTva)], [800, 160, 960, [20], [20]], 'au seul taux de 20 %');
      assert.deepEqual(a.echeances.map((x) => [x.designation, x.duHt, x.creditBrutHt]).sort(), [[dA, 600, 600], [dC, 0, 200]].sort(), 'B non concernée ; C créditée en entier');
      const r = await credite(f.id, { totalTtcAttendu: 960 });
      assert.deepEqual((await b.lignesFacture(r.avoir.id)).map((l) => [l.designation, l.nature, l.tauxTva, l.totalHt]), [
        [TEXTES.ligne(`${dA} du 01-01-2025 au 31-12-2025`, '01-07-2025', '31-12-2025', '30-06-2025'), 'PRESTATION', '20.00', '600.00'],
        [TEXTES.ligne(`${dC} du 01-09-2025 au 31-12-2025`, '01-09-2025', '31-12-2025', '30-06-2025'), 'ARTICLE', '20.00', '200.00'],
      ], 'lignes de l’avoir');
      assert.deepEqual(await b.ventilation(r.avoir.id), [{ tauxTva: '20.00', totalHt: '800.00', totalTva: '160.00', totalTtc: '960.00' }]);
      const ecritures = await ecrituresParCompte(r.avoir.id);
      assert.deepEqual([ecritures['706000'], ecritures['707000']], ['600.00', '200.00'], 'ventes par nature');
    });

    // RC-4 (imputation d'une déduction désignée par nature, puis dans l'ordre des lignes ; E11 de l'avis) : annuel 2025 sans remise,
    // deux lignes à 20 % : P (prestation, 100,00 € par mois, première) et L (article, 50,00 € par mois). Facture 1 800,00 € HT, TVA
    // 360,00 €. Avoir manuel antérieur de 150,00 € sur une ligne « article » (TVA 30,00 €), désigné. Effet le 30-06-2025 : crédits P
    // 600,00 € et L 300,00 € (C = 900,00 €) ; HT min(900 − 150 ; 1 650) = 750,00 € ; TVA 330 − tva(900) = 150,00 € ; TTC 900,00 €.
    // Imputation sur la nature de l'avoir désigné : L 150,00 € (avec la déduction nommée), P 600,00 € ; écritures 706 600,00 € et
    // 707 150,00 €. Écarte : l'imputation dans l'ordre des lignes seul (P 450,00 €, L 300,00 € : 150,00 € changent de compte de
    // ventes) ; la déduction non nommée sur la ligne ; un avoir non désigné déduit (aucun ici : témoin sans désignation 900,00 €).
    test('RC-4, avoir désigné imputé par nature : 750,00 € HT, TVA 150,00 € ; la ligne « article » réduite de 150,00 € et nommant l’avoir désigné, la prestation entière ; écritures 706 600,00 € et 707 150,00 €', async () => {
      const dP = `TEST Prestation P ${b.suffixe()}`; const dL = `TEST Location L ${b.suffixe()}`;
      const ct = await contrat({ periodiciteFacturationMois: 12, lignes: [b.ligne({ designation: dP, prixUnitaireHt: '100' }), b.ligne({ designation: dL, nature: 'ARTICLE', prixUnitaireHt: '50' })] });
      const f = await factureEmise(ct.id, '2025-01-01', b.par('SA'), { categorie: 'M' });
      assert.deepEqual([f.totalHt, f.totalTva], ['1800.00', '360.00']);
      const manuel = await b.ok(avoirGenerique(f.id, [['TEST crédit manuel de la location', 150, 20, 'ARTICLE']]), 201);
      await resilie(ct.id, { dateDemande: '31-05-2025', dateEffet: '30-06-2025' });
      const t = temoin.avoir({ factureHt: 180000n, factureTva: 36000n, anterieursHt: 15000n, anterieursTva: 3000n, designesHt: 15000n, credit: 90000n, taux: '20' });
      assert.deepEqual([t.ht, t.tva], [75000n, 15000n], 'témoin');
      const sans = await apercuOk(f.id);
      assert.deepEqual([sans.totalHt, sans.totalTva], [900, 180], 'sans désignation : rien de déduit (900,00 € et 330 − tva(750) = 180,00 €)');
      const a = await apercuOk(f.id, [manuel.id]);
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc], [750, 150, 900], 'désigné');
      const r = await credite(f.id, { avoirsDesignes: [manuel.id], totalTtcAttendu: 900 });
      assert.deepEqual((await b.lignesFacture(r.avoir.id)).map((l) => [l.designation, l.nature, l.totalHt]), [
        [TEXTES.ligne(`${dP} du 01-01-2025 au 31-12-2025`, '01-07-2025', '31-12-2025', '30-06-2025'), 'PRESTATION', '600.00'],
        [TEXTES.ligne(`${dL} du 01-01-2025 au 31-12-2025`, '01-07-2025', '31-12-2025', '30-06-2025', TEXTES.deduction(manuel.numero, fr(b.jour))), 'ARTICLE', '150.00'],
      ], 'imputation sur la nature de l’avoir désigné');
      const ecritures = await ecrituresParCompte(r.avoir.id);
      assert.deepEqual([ecritures['706000'], ecritures['707000']], ['600.00', '150.00'], 'ventes par nature');
      assert.ok((await journalDe(f.id, 'CREDIT_RESILIATION'))[0].detail.endsWith(`avoirs désignés : ${manuel.numero}`), 'avoirs désignés au journal');
      assert.deepEqual(await resteParTaux(f.id), { 20: [90000n, 18000n] }, 'reste = facture du dû');
    });

    // ==================================================================================================================
    // Refus, dans l'ordre du code, chacun sans écriture.
    // ==================================================================================================================

    // Ordre (factures/avoirResiliation.ts, preparer) : périmètre (404) ; nature (409) ; brouillon, annulée, autre statut (409) ;
    // sans résiliation (409) ; rien à créditer (409) ; avant la date d'effet (409) ; avoirs désignés (400) ; concordance (409). Écarte :
    // un refus qui écrirait ; un 400 des avoirs désignés qui passerait avant un refus de la pièce ; un aperçu qui répondrait
    // autrement que l'émission.
    test('refus dans l’ordre, aperçu et émission, sans écriture : nature, brouillon, abandonnée, annulée, sans résiliation, rien à créditer, avant la date d’effet (et le bouton « à partir du »), avoirs désignés invalides ; facture inexistante 404', async () => {
      const deux = async (factureId, statut, message, quoi, corps = {}, designes = []) => {
        await b.refuse(() => apercu(factureId, designes), statut, message, `${quoi} (aperçu)`);
        await b.refuse(() => crediter(factureId, corps), statut, message, `${quoi} (émission)`);
      };
      await deux(randomUUID(), 404, REFUS.factureIntrouvable, 'facture inexistante');
      const horsContrat = await b.factureHorsAffaire();
      await deux(horsContrat.id, 409, TEXTES.nature, 'facture hors contrat (brouillon)');
      // Contrat mensuel du 01-01-2025 à 100,00 € HT : mars en brouillon, avril abandonné, mai annulé par son avoir total, juin émis.
      const ct = await contrat({ lignes: [ligne('Refus', '100')] });
      const brouillon = await b.facturer(ct.id, '2025-03-01');
      const abandonne = await b.facturer(ct.id, '2025-04-01');
      await b.ok(b.appeler('post', `/factures/${abandonne.id}/abandon`, { motif: 'TEST abandon K-3a-2b' }));
      const annulee = await factureEmise(ct.id, '2025-05-01');
      await b.ok(b.avoirTotal(annulee.id));
      const juin = await factureEmise(ct.id, '2025-06-01');
      // Juillet émis puis annulé par son avoir total avant la résiliation : échéance annulée qui finit après la date d'effet (gardes).
      const juillet = await factureEmise(ct.id, '2025-07-01');
      await b.ok(b.avoirTotal(juillet.id));
      p.refus = { contrat: ct, janvier: null, juillet };
      const janvier = await factureEmise(ct.id, '2025-01-01');
      p.refus.janvier = janvier;
      await deux(brouillon.id, 409, TEXTES.brouillon, 'brouillon', { avoirsDesignes: 'pas une liste' }, ['x']);
      await deux(abandonne.id, 409, TEXTES.statut, 'brouillon abandonné');
      await deux(annulee.id, 409, TEXTES.annulee, 'facture annulée');
      await deux(juin.id, 409, TEXTES.sansResiliation, 'sans résiliation');
      // Résiliation à effet du 17-06-2025 : janvier finit avant (rien à créditer), juin la dépasse (à créditer).
      await resilie(ct.id, { dateDemande: '10-05-2025', dateEffet: '17-06-2025' });
      await deux(janvier.id, 409, TEXTES.rienACrediter, 'période finie avant la date d’effet');
      // Avoirs désignés : après les refus de la pièce, avant le calcul (400).
      const desordre = [
        ['avoir inconnu', { avoirsDesignes: [randomUUID()] }, [randomUUID()]],
        ['avoir d’une autre facture', { avoirsDesignes: [p.e6.geste.id] }, [p.e6.geste.id]],
        ['l’avoir total d’une autre facture', { avoirsDesignes: [(await avoirsDe(annulee.id))[0].id] }, [(await avoirsDe(annulee.id))[0].id]],
      ];
      for (const [quoi, corps, designes] of desordre) await deux(juin.id, 400, TEXTES.designes, quoi, corps, designes);
      for (const [quoi, corps] of [['une chaîne', { avoirsDesignes: 'x' }], ['un nombre dans la liste', { avoirsDesignes: [1] }], ['un doublon', { avoirsDesignes: [p.e6.geste.id, p.e6.geste.id] }], ['un objet', { avoirsDesignes: {} }]]) {
        await b.refuse(() => crediter(juin.id, corps), 400, TEXTES.designes, `avoirs désignés : ${quoi}`);
      }
      // Paramètre `designes` de l'aperçu répété ou en doublon : 400 ; vide : aucun.
      await b.refuse(() => b.appeler('get', `${chemin(juin.id)}?designes=${randomUUID()}&designes=${randomUUID()}`), 400, TEXTES.designes, 'paramètre répété');
      const id = randomUUID();
      await b.refuse(() => b.appeler('get', `${chemin(juin.id)}?designes=${id},${id}`), 400, TEXTES.designes, 'paramètre en doublon');
      const vide = await b.sansEcriture(() => b.appeler('get', `${chemin(juin.id)}?designes=`), 200, 'paramètre vide');
      // Juin à 100,00 € HT, effet le 17-06-2025 : dû 100 × 17/30 = 56,666… → 56,67 € ; crédit 43,33 € ; TVA 20,00 − 11,33 = 8,67 €.
      assert.deepEqual([vide.avoirsDesignes, vide.totalHt, vide.totalTva], [[], 43.33, 8.67], 'aucun avoir désigné');
    });

    // Concordance (RC-6) : l'échéancier recalculé sans la résiliation doit redonner la ligne figée ; un prix changé en base (aucune
    // voie de l'API ne le permet : gardes du contrat facturé) donne 409, et l'avoir partiel saisi reste ouvert sur cette facture
    // (aucune impasse). Écarte : un avoir calculé sur un prix qui n'est plus celui de la facture ; l'avoir saisi bloqué alors.
    test('concordance (RC-6) : prix de la ligne changé en base → 409 avec le texte de la ligne et de la période ; l’avoir partiel saisi reste possible sur cette facture', async () => {
      const designation = `TEST Concordance ${b.suffixe()}`;
      const ct = await contrat({ periodiciteFacturationMois: 12, lignes: [b.ligne({ designation, prixUnitaireHt: '100' })] });
      const f = await factureEmise(ct.id, '2025-01-01');
      await resilie(ct.id, { dateDemande: '31-05-2025', dateEffet: '30-06-2025' });
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        await cx.query('SET LOCAL session_replication_role = replica');
        await cx.query('UPDATE "ContratRecurrentLigne" SET "prixUnitaireHt" = 101 WHERE "contratRecurrentId" = $1', [ct.id]);
        await cx.query('COMMIT');
      } catch (erreur) { await cx.query('ROLLBACK').catch(() => {}); throw erreur; } finally { cx.release(); }
      await b.refuse(() => apercu(f.id), 409, TEXTES.concordance(designation, '01-01-2025'), 'aperçu, non-concordance');
      await b.refuse(() => crediter(f.id), 409, TEXTES.concordance(designation, '01-01-2025'), 'émission, non-concordance');
      const g = await b.ok(avoirGenerique(f.id, [['TEST avoir saisi, facture non concordante', 10, 20]]), 201);
      assert.equal(g.totalHt, 10, 'avoir partiel saisi admis');
    });

    // ==================================================================================================================
    // Rejeu et clé d'envoi ; total TTC attendu.
    // ==================================================================================================================

    // Cadrage § 1 (même contrat que POST /api/factures/:id/avoirs) et N9 du contrôle : la clé d'un avoir de résiliation, rejouée par
    // un autre compte, ou servie par la route générique, ou par une autre facture, répond 409 ; la route générique refuse une clé de
    // l'avoir de résiliation (avec ou sans avoir). Total TTC attendu : différent de l'aperçu, 409 ; mal formé, 400 ; clé mal formée,
    // 400. Écarte : un second avoir sous la même clé ; un rejeu qui rendrait l'avoir d'un autre ; une clé reprise par l'autre route.
    test('clé d’envoi et total attendu : autre compte, clé de la route générique, clé d’une autre facture → 409 ; route générique avec une clé de l’avoir de résiliation (avec ou sans avoir) → 409 ; total TTC différent 409, mal formé ou négatif 400, clé mal formée 400', async () => {
      const { contrat: ct } = await contratE1();
      const f = await factureEmise(ct.id, '2026-01-01');
      const cleGenerique = randomUUID();
      await b.ok(avoirGenerique(f.id, [['TEST geste avec clé', 1, 20]], b.par('SA'), cleGenerique), 201);
      await resilieE1(ct.id);
      await b.refuse(() => crediter(f.id, { cleEnvoi: cleGenerique }), 409, TEXTES.cleServie, 'clé de la route générique');
      await b.refuse(() => crediter(f.id, { cleEnvoi: p.e1.cleEnvoi }), 409, TEXTES.cleServie, 'clé d’une autre facture');
      await b.refuse(() => crediter(f.id, { cleEnvoi: 'pas-une-cle' }), 400, TEXTES.cleInvalide, 'clé mal formée');
      for (const total of ['601.23', -1, true]) await b.refuse(() => crediter(f.id, { totalTtcAttendu: total }), 400, TEXTES.totalAttendu, `total attendu ${JSON.stringify(total)}`);
      const a = await apercuOk(f.id);
      await b.refuse(() => crediter(f.id, { totalTtcAttendu: a.totalTtc + 0.01 }), 409, TEXTES.apercuPerime, 'total attendu différent d’un centime');
      const cleEnvoi = randomUUID();
      const cree = await credite(f.id, { cleEnvoi, totalTtcAttendu: a.totalTtc });
      await b.refuse(() => crediter(f.id, { cleEnvoi }, b.par('AD')), 409, TEXTES.cleServie, 'même clé, autre compte');
      const rejeu = await b.sansEcriture(() => crediter(f.id, { cleEnvoi }), 200, 'même clé, même compte');
      assert.deepEqual([rejeu.dejaEnregistre, rejeu.avoir.id, rejeu.avoir.updatedAt], [true, cree.avoir.id, cree.avoir.updatedAt], 'rejeu : le même avoir, au même corps');
      await b.refuse(() => avoirGenerique(f.id, [['TEST clé reprise', 1, 20]], b.par('SA'), cleEnvoi), 409, TEXTES.cleServie, 'route générique, clé de l’avoir de résiliation');
      // Clé d'un crédit sans avoir (E9 à 0,00 €) reprise par la route générique sur sa facture : 409 aussi.
      const designation = `TEST Prix saisi nul clé ${b.suffixe()}`;
      const ct0 = await contrat({ periodiciteFacturationMois: 12, tauxRemise: '5', lignes: [b.ligne({ designation, prixUnitaireHt: '58.71', prixPeriodeHt: '0' })] });
      const f0 = await factureEmise(ct0.id, '2025-01-01');
      await resilie(ct0.id, { dateDemande: '31-05-2025', dateEffet: '30-06-2025' });
      const cleSansAvoir = randomUUID();
      assert.equal((await credite(f0.id, { cleEnvoi: cleSansAvoir })).sansAvoir, true);
      await b.refuse(() => crediter(f0.id, { cleEnvoi: cleSansAvoir }, b.par('AD')), 409, TEXTES.cleServie, 'crédit sans avoir : même clé, autre compte');
      await b.refuse(() => avoirGenerique(f.id, [['TEST clé d’un crédit sans avoir', 1, 20]], b.par('SA'), cleSansAvoir), 409, TEXTES.cleServie, 'route générique, clé d’un crédit sans avoir');
      // Clé d'un crédit sans avoir reprise par le même compte sur une autre facture : 409, et non un rejeu en 200 qui annoncerait
      // un crédit jamais fait sur cette facture (audit des droits de #1012, T1).
      await b.refuse(() => crediter(f.id, { cleEnvoi: cleSansAvoir }), 409, TEXTES.cleServie, 'crédit sans avoir : même clé, même compte, autre facture');
    });

    // ==================================================================================================================
    // Droits : ceux de l'avoir partiel, sans droit nouveau (cadrage § 1 ; N4 : les deux gardes de l'abandon d'un brouillon).
    // ==================================================================================================================

    // Écarte : un compte de l'administration refusé ; l'assistante technique admise hors de son poste (périmètre du poste, AT-4) ou
    // refusée sur le sien ; un autre type de compte admis ou recevant un autre refus ; une clé d'intégration admise ; un aperçu plus
    // ouvert que l'émission.
    test('droits : administration (SA, AD, AD-COM, DIR) 201 et aperçu 200 ; assistante technique 201 sur une facture de son poste, 404 hors de son poste ; sept autres types 403 ; sans session et clé d’intégration 401 ; échéancier lu par l’assistante : numéro de l’avoir masqué hors de son poste', async () => {
      for (const code of ADMIS) {
        const auteurFacture = ASSISTANTES.includes(code) ? b.par(code) : b.par('SA');
        const { contrat: ct } = await contratE1();
        const f = await factureEmise(ct.id, '2026-01-01', auteurFacture);
        await resilieE1(ct.id);
        const a = await apercuOk(f.id, [], b.par(code));
        assert.equal(a.totalTtc, 601.23, `${code} : aperçu`);
        const r = await credite(f.id, { totalTtcAttendu: 601.23 }, b.par(code));
        assert.equal(r.avoir.totalTtc, 601.23, `${code} : 201`);
        const auteur = code === 'SA' ? b.secours.id : b.comptes[code].id;
        assert.deepEqual((await creditsEnBase(f.id)).map((x) => x.createdById), [auteur], `${code} : auteur du crédit`);
      }
      // Assistante technique hors de son poste (facture de l'administration) : 404, aperçu comme émission.
      const { contrat: ct } = await contratE1();
      const f = await factureEmise(ct.id, '2026-01-01');
      await resilieE1(ct.id);
      for (const code of ASSISTANTES) {
        await b.refuse(() => apercu(f.id, [], b.par(code)), 404, REFUS.factureIntrouvable, `${code} hors de son poste (aperçu)`);
        await b.refuse(() => crediter(f.id, {}, b.par(code)), 404, REFUS.factureIntrouvable, `${code} hors de son poste (émission)`);
        // Validation du corps avant le périmètre (validation-avant-droit de la matrice) : une clé mal formée répond 400.
        await b.refuse(() => crediter(f.id, { cleEnvoi: 'x' }, b.par(code)), 400, TEXTES.cleInvalide, `${code} hors de son poste, clé mal formée`);
      }
      for (const code of AUTRES_TYPES) {
        await b.refuse(() => apercu(f.id, [], b.par(code)), 403, REFUS.garde, `${code} (aperçu)`);
        await b.refuse(() => crediter(f.id, {}, b.par(code)), 403, REFUS.garde, `${code} (émission)`);
      }
      const parCle = await cle();
      await b.refuse(() => apercu(f.id, [], parCle), 401, REFUS.session, 'clé d’intégration (aperçu)');
      await b.refuse(() => crediter(f.id, {}, parCle), 401, REFUS.session, 'clé d’intégration (émission)');
      await b.refuse(() => apercu(f.id, [], null), 401, REFUS.authentification, 'sans session (aperçu)');
      await b.refuse(() => crediter(f.id, {}, null), 401, REFUS.authentification, 'sans session (émission)');
      // Échéancier du contrat E1 (facture et avoir de l'administration) lu par l'assistante : liste vidée, avoir sans identifiant ni
      // numéro (N4) ; lu par l'administration : tout.
      const ligneAt = (await b.echeancier(p.e1.contrat.id, b.par('AT'))).periodes.flatMap((x) => x.lignes).find((l) => l.creditee);
      assert.deepEqual(ligneAt.creditee, { avoirId: null, avoirNumero: null, avecAvoir: true, montantCrediteHt: 501.03, effetLe: '2026-06-23', borneLe: '2026-06-23' }, 'assistante : avoir hors de son poste non nommé');
    });

    // ==================================================================================================================
    // Gardes en base (migration 20261223120000_avoir_resiliation), en SQL direct, dans des transactions annulées.
    // ==================================================================================================================

    // Écarte : une échéance créditée modifiable, supprimable ou vidée ; une trace qui pointerait l'avoir d'une autre facture, une
    // ligne d'un autre montant, un dû et un crédit au-delà du montant figé, une autre date d'effet, une échéance annulée ou finie
    // avant l'effet ; des montants négatifs ou un avoir sans ligne ; une résiliation effacée ou déplacée après un crédit ; une
    // ligne close avant la date d'effet ou, sans crédit, avant la fin de l'échéance.
    test('gardes en base : EcheanceCreditee en ajout seul (UPDATE, DELETE, TRUNCATE), CHECK, cohérence différée (témoins admis) ; résiliation non effaçable après un crédit ; ligne close à la date d’effet une fois créditée, pas avant', async () => {
      const [credit] = await creditsEnBase(p.e1.facture.id);
      const refus = async (requetes, quoi) => {
        const erreur = await b.essaiSql(requetes);
        assert.ok(erreur, `${quoi} : refusé`);
        return erreur;
      };
      const admis = async (requetes, quoi) => assert.equal(await b.essaiSql(requetes), null, `${quoi} : témoin admis`);
      assert.equal((await refus([['UPDATE "EcheanceCreditee" SET "montantCrediteHt" = 1 WHERE "id" = $1', [credit.id]]], 'modification')).message, BASE.modifiee);
      assert.equal((await refus([['DELETE FROM "EcheanceCreditee" WHERE "id" = $1', [credit.id]]], 'suppression')).message, BASE.supprimee);
      assert.equal((await refus([['TRUNCATE "EcheanceCreditee"', []]], 'vidage')).message, BASE.vidage);
      // Insertion directe, à partir de l'échéance de la facture « avant l'effet » et de son geste de 10,00 € (même facture).
      const { echeance, geste, effet } = p.avant;
      const ligneGeste = (await b.lignesFacture(geste.id))[0];
      // `borneLe` (lot K-3a-3a, colonne obligatoire) : la borne des sommes dues, égale à la date d'effet sans la facturation jusqu'au
      // terme (sa garde propre est éprouvée par contrats-recurrents-engagement-restant.test.mjs).
      const inserer = (extra) => {
        const ligneCredit = { id: randomUUID(), echeanceFactureeId: echeance.id, avoirId: geste.id, avoirLigneId: ligneGeste.id, effetLe: effet, borneLe: effet, montantDuHt: '0', montantCrediteHt: '10.00', createdById: b.secours.id, ...extra };
        const cles = Object.keys(ligneCredit);
        return [[`INSERT INTO "EcheanceCreditee" (${cles.map((k) => `"${k}"`).join(', ')}) VALUES (${cles.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(ligneCredit)]];
      };
      await admis(inserer({}), 'avoir partiel émis de sa facture, ligne au montant crédité');
      await admis(inserer({ avoirId: null, avoirLigneId: null, montantCrediteHt: '0' }), 'sans avoir, crédit nul');
      assert.equal((await refus(inserer({ montantCrediteHt: '9.99' }), 'montant ≠ ligne')).message, BASE.rattachee);
      const ligneAutre = (await b.lignesFacture(p.e6.geste.id))[0];
      assert.equal((await refus(inserer({ avoirId: p.e6.geste.id, avoirLigneId: ligneAutre.id, montantCrediteHt: '50.00' }), 'avoir d’une autre facture')).message, BASE.rattachee);
      assert.equal((await refus(inserer({ effetLe: plusJours(effet, -1) }), 'autre date d’effet')).message, BASE.concorde);
      assert.equal((await refus(inserer({ montantDuHt: echeance.montantHt }), 'dû + crédit > montant figé')).message, BASE.concorde);
      // Échéance finie avant la date d'effet (janvier 2025 du contrat des refus, résilié à effet du 17-06-2025) et échéance annulée
      // qui finit après elle (juillet 2025, annulé par son avoir total).
      const [finieAvant] = await b.echeancesDeFacture(p.refus.janvier.id);
      const [annulee] = await b.echeancesDeFacture(p.refus.juillet.id);
      assert.deepEqual([finieAvant.fin, finieAvant.annulee, annulee.fin, annulee.annulee], ['2025-01-31', false, '2025-07-31', true], 'échéances témoins');
      for (const [quoi, ech] of [['échéance finie avant l’effet', finieAvant], ['échéance annulée', annulee]]) {
        assert.ok(ech, `${quoi} : présente dans le jeu de données`);
        assert.equal((await refus(inserer({ echeanceFactureeId: ech.id, effetLe: '2025-06-17', borneLe: '2025-06-17', avoirId: null, avoirLigneId: null, montantCrediteHt: '0' }), quoi)).message, BASE.concorde);
      }
      for (const [quoi, extra, contrainte] of [
        ['montant négatif', { avoirId: null, avoirLigneId: null, montantCrediteHt: '0', montantDuHt: '-1' }, 'EcheanceCreditee_montants'],
        ['avoir sans crédit', { montantCrediteHt: '0' }, 'EcheanceCreditee_avoir_ou_rien'],
        ['ligne sans avoir', { avoirId: null, montantCrediteHt: '0' }, 'EcheanceCreditee_avoir_ou_rien'],
      ]) assert.equal((await refus(inserer(extra), quoi)).constraint, contrainte, quoi);
      // Résiliation : effacée (annulation) refusée après un crédit (E2, contrat toujours actif) ; témoin sur le contrat « avant l'effet ».
      // Lot K-3b-3 : le canal de la résiliation se vide avec elle (CHECK ContratRecurrent_resiliation_canal_check).
      const effacer = (id) => [['UPDATE "ContratRecurrent" SET "resiliationDemandeLe" = NULL, "resiliationInitiative" = NULL, "resiliationNature" = NULL, "resiliationEffetLe" = NULL, "resiliationMotif" = NULL, "resiliationNoteeParId" = NULL, "resiliationNoteeLe" = NULL, "resiliationCanal" = NULL, "resiliationCanalPrecision" = NULL, "resiliationEnvoyeeLe" = NULL WHERE "id" = $1', [id]]];
      assert.equal((await refus(effacer(p.e2.contrat.id), 'résiliation effacée après un crédit')).message, BASE.resiliationCreditee);
      await admis(effacer(p.avant.contrat.id), 'résiliation sans crédit effacée');
      assert.equal((await refus([['UPDATE "ContratRecurrent" SET "resiliationEffetLe" = \'2024-03-16\' WHERE "id" = $1', [p.e2.contrat.id]]], 'date d’effet déplacée')).message, BASE.resiliationNoteeFigee);
      // Ligne : close à la date d'effet une fois créditée (E2 : 15-03-2024), pas la veille ; sans crédit (avant l'effet), pas avant la
      // fin de l'échéance.
      const [l20] = await lignesContrat(p.e2.contrat.id);
      const clore = (id, jour) => [['UPDATE "ContratRecurrentLigne" SET "dateFin" = $2 WHERE "id" = $1', [id, jour]]];
      await admis(clore(l20.id, '2024-03-15'), 'ligne créditée close à la date d’effet');
      assert.equal((await refus(clore(l20.id, '2024-03-14'), 'ligne créditée close la veille de l’effet')).message, BASE.ligneFacturee('15-03-2024'));
      const [lAvant] = await lignesContrat(p.avant.contrat.id);
      assert.equal((await refus(clore(lAvant.id, effet), 'ligne non créditée close à la date d’effet')).message, BASE.ligneFacturee(fr(echeance.fin)));
    });

    // ==================================================================================================================
    // Compléments de l'audit des montants (premier passage sur e1149d94) : règles du calcul que rien ne séparait encore d'une
    // autre lecture plausible.
    // ==================================================================================================================

    // RC-4, second volet (« Pour le plafond, il faut imputer d'abord sur la nature des avoirs antérieurs », avis sur le cadrage) :
    // annuel 2026 sans remise, deux lignes à 20 % : P (prestation, 100,00 € par mois, première) et L (article, 50,00 € par mois).
    // Facture 1 800,00 € HT, TVA 360,00 €. Avoir antérieur de 150,00 € sur une ligne « article » (TVA 30,00 €), non désigné, puis
    // rétractation à effet de la veille du début (comme E8) : crédits P 1 200,00 € et L 600,00 € (dû 0) ; HT plafonné au reste,
    // min(1 800 ; 1 650) = 1 650,00 € ; TVA 330 − tva(0) = 330,00 € ; TTC 1 980,00 €. Réduction du plafond (150,00 €) imputée
    // d'abord sur la nature de l'avoir non désigné : L 450,00 € (ligne qui dit le plafond), P 1 200,00 € entière ; écritures 706
    // 1 200,00 € et 707 450,00 €. Écarte : l'imputation du plafond dans l'ordre des lignes seul, lecture du premier cadrage (P
    // 1 050,00 €, L 600,00 € : 150,00 € changent de compte de ventes) ; l'imputation sur la nature des avoirs désignés (aucun).
    test('RC-4, plafond imputé sur la nature de l’avoir non désigné : 1 650,00 € HT, TVA 330,00 € ; la ligne « article » réduite de 150,00 € et disant le plafond, la prestation entière ; écritures 706 1 200,00 € et 707 450,00 €', async () => {
      const t = temoin.avoir({ factureHt: 180000n, factureTva: 36000n, anterieursHt: 15000n, anterieursTva: 3000n, credit: 180000n, taux: '20' });
      assert.deepEqual([t.ht, t.tva], [165000n, 33000n], 'témoin');
      const dP = `TEST Prestation plafond P ${b.suffixe()}`; const dL = `TEST Location plafond L ${b.suffixe()}`;
      const ct = await contrat({ dateDebut: '01-01-2026', periodiciteFacturationMois: 12, lignes: [
        b.ligne({ designation: dP, prixUnitaireHt: '100', dateDebut: '01-01-2026' }), b.ligne({ designation: dL, nature: 'ARTICLE', prixUnitaireHt: '50', dateDebut: '01-01-2026' }),
      ] });
      const f = await factureEmise(ct.id, '2026-01-01', b.par('SA'), { categorie: 'M' });
      assert.deepEqual([f.totalHt, f.totalTva], ['1800.00', '360.00']);
      const g = await b.ok(avoirGenerique(f.id, [['TEST geste sur la location', 150, 20, 'ARTICLE']]), 201);
      await resilie(ct.id, { nature: 'RETRACTATION', dateDemande: '10-01-2026', dateEffet: '31-12-2025' });
      const a = await apercuOk(f.id);
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc], [1650, 330, 1980], 'aperçu plafonné');
      const r = await credite(f.id, { totalTtcAttendu: 1980 });
      assert.deepEqual((await b.lignesFacture(r.avoir.id)).map((l) => [l.designation, l.nature, l.totalHt]), [
        [TEXTES.ligne(`${dP} du 01-01-2026 au 31-12-2026`, '01-01-2026', '31-12-2026', '31-12-2025'), 'PRESTATION', '1200.00'],
        [TEXTES.ligne(`${dL} du 01-01-2026 au 31-12-2026`, '01-01-2026', '31-12-2026', '31-12-2025', TEXTES.plafond(g.numero, fr(b.jour))), 'ARTICLE', '450.00'],
      ], 'plafond imputé sur la nature de l’avoir non désigné');
      const ecritures = await ecrituresParCompte(r.avoir.id);
      assert.deepEqual([ecritures['706000'], ecritures['707000']], ['1200.00', '450.00'], 'ventes par nature');
      assert.deepEqual(await resteParTaux(f.id), { 20: [0n, 0n] }, 'reste nul');
    });

    // Dû d'une ligne qui commence en cours de période, avant la date d'effet (« la même ligne, dans la même période » de
    // l'échéancier raccourci, cadrage § 3) : annuel 2025 sans remise, A (100,00 € par mois, 20 %) et D (60,00 € par mois, 20 %, du
    // 01-03-2025). Facture 2025 : A 1 200,00 €, D 600,00 € (10 mois) ; 1 800,00 € HT, TVA 360,00 €. Effet le 30-06-2025 : A dû
    // 600,00 €, crédit 600,00 € ; D dû 240,00 € (mars à juin), crédit 360,00 € ; avoir 960,00 € HT, TVA 360 − tva(840) = 192,00 €,
    // TTC 1 152,00 €. Écarte : un dû cherché par le début de l'échéance (01-03-2025) et non par celui de la période (01-01-2025),
    // qui ne trouve pas D dans l'échéancier raccourci (dû 0 : crédit 600,00 €, avoir 1 200,00 € et 240,00 €).
    test('ligne commencée en cours de période, avant la date d’effet : dû 240,00 € de la période raccourcie, crédit 360,00 € ; avoir 960,00 € HT, TVA 192,00 €', async () => {
      const duD = exact.abonnement({ prix: '60', debut: '2025-03-01', fin: '2025-06-30' }).ht;
      const faD = exact.abonnement({ prix: '60', debut: '2025-03-01', fin: '2025-12-31' }).ht;
      assert.deepEqual([duD, faD], [24000n, 60000n], 'témoin : D facturée 600,00 €, dû 240,00 €');
      const t = temoin.avoir({ factureHt: 180000n, factureTva: 36000n, credit: 60000n + (faD - duD), taux: '20' });
      assert.deepEqual([t.ht, t.tva], [96000n, 19200n], 'témoin : avoir 960,00 € et 192,00 €');
      const dA = `TEST Prestation A en cours ${b.suffixe()}`; const dD = `TEST Option D en cours ${b.suffixe()}`;
      const ct = await contrat({ periodiciteFacturationMois: 12, lignes: [b.ligne({ designation: dA, prixUnitaireHt: '100' }), b.ligne({ designation: dD, prixUnitaireHt: '60', dateDebut: '01-03-2025' })] });
      const f = await factureEmise(ct.id, '2025-01-01');
      assert.deepEqual([f.totalHt, f.totalTva], ['1800.00', '360.00']);
      await resilie(ct.id, { dateDemande: '31-05-2025', dateEffet: '30-06-2025' });
      const a = await apercuOk(f.id);
      assert.deepEqual(a.echeances.map((x) => [x.designation, x.periodeDebut, x.debut, x.duHt, x.creditBrutHt]).sort(), [[dA, '2025-01-01', '2025-01-01', 600, 600], [dD, '2025-01-01', '2025-03-01', 240, 360]].sort(), 'dû de D dans la période raccourcie');
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc], [960, 192, 1152], 'aperçu');
      const r = await credite(f.id, { totalTtcAttendu: 1152 });
      assert.deepEqual([r.avoir.totalHt, r.avoir.totalTva, r.avoir.totalTtc], [960, 192, 1152], 'avoir émis');
      assert.deepEqual(await resteParTaux(f.id), { 20: [84000n, 16800n] }, 'reste = facture du dû');
    });

    // Demi-centime de la TVA du reste, au chiffre pair (E3b le pose au chiffre impair, où l'arrondi au demi pair donne le même
    // résultat) : annuel 2025 sans remise, 20,01 € par mois à 10 % ; facturé 240,12 € HT, TVA 24,01 € (24,012) ; effet le 31-05-2025 :
    // dû 100,05 € (5 mois), TVA exacte 10,005 € → 10,01 € au demi supérieur ; crédit 140,07 € ; avoir 140,07 € HT, TVA 24,01 −
    // 10,01 = 14,00 €, TTC 154,07 €. Écarte : l'arrondi au demi pair (10,00 € : TVA de l'avoir 14,01 €) ; la troncature (même
    // effet) ; la TVA de la route générique, tva(140,07) = 14,01 €.
    test('demi-centime de la TVA du reste au chiffre pair : dû 100,05 € (TVA 10,005 → 10,01 €), avoir 140,07 € HT, TVA 14,00 € (et non 14,01 €)', async () => {
      const fa = exact.abonnement({ prix: '20.01', debut: '2025-01-01', fin: '2025-12-31' }).ht;
      const du = exact.abonnement({ prix: '20.01', debut: '2025-01-01', fin: '2025-05-31' }).ht;
      assert.deepEqual([fa, exact.tva(fa, '10'), du, exact.tva(du, '10'), exact.tva(du, '10', exact.tronque)], [24012n, 2401n, 10005n, 1001n, 1000n], 'témoin : demi-centime au chiffre pair');
      const t = temoin.avoir({ factureHt: fa, factureTva: 2401n, credit: fa - du, taux: '10' });
      assert.deepEqual([t.ht, t.tva], [14007n, 1400n], 'témoin : avoir 140,07 € et 14,00 €');
      assert.equal(temoin.generique({ ht: t.ht, taux: '10' }), 1401n, 'lecture écartée : route générique 14,01 €');
      const ct = await contrat({ periodiciteFacturationMois: 12, lignes: [ligne('Demi-centime pair', '20.01', { tauxTva: '10' })] });
      const f = await factureEmise(ct.id, '2025-01-01');
      assert.deepEqual([f.totalHt, f.totalTva], ['240.12', '24.01']);
      await resilie(ct.id, { dateDemande: '30-04-2025', dateEffet: '31-05-2025' });
      const a = await apercuOk(f.id);
      assert.deepEqual([a.echeances[0].duHt, a.totalHt, a.totalTva, a.totalTtc], [100.05, 140.07, 14, 154.07], 'aperçu');
      const r = await credite(f.id, { totalTtcAttendu: 154.07 });
      assert.deepEqual([r.avoir.totalHt, r.avoir.totalTva, r.avoir.totalTtc], [140.07, 14, 154.07], 'avoir émis');
      assert.deepEqual(await resteParTaux(f.id), { 10: [10005n, 1001n] }, 'reste = facture du dû (TVA 10,01 €)');
    });

    // Contrôle de la facture électronique activé (FE-2d-3b, réglage de la société) et code d'unité de « période » saisi à
    // l'installation (FE-2b Q4 A : unité des lignes d'échéance) : la ligne de la facture porte l'unité et son code (BT-130) ;
    // l'avoir de résiliation reprend l'unité de la ligne de la facture (QD 4 de l'avis sur le cadrage), son code se tire de la
    // correspondance, et l'avoir est émis (201). Écarte : une ligne d'avoir sans unité, refusée par le contrôle pour un manque
    // propre (« code d'unité de la ligne 1 (BT-130) »), alors que l'avoir partiel saisi est bloqué (impasse de R-1010-1).
    // Réglage et correspondance remis à leur état d'avant à la fin.
    test('contrôle de la facture électronique activé, unité « période » codée : avoir de résiliation émis, ligne d’avoir avec l’unité et le code de la ligne de la facture', async () => {
      const corr = await b.ok(b.appeler('post', '/correspondances-unites', { unite: 'période', uniteCode: 'C62' }), 201);
      try {
        const designation = `TEST Contrôle FE ${b.suffixe()}`;
        const ct = await contrat({ dateDebut: '01-01-2026', periodiciteFacturationMois: 12, lignes: [b.ligne({ designation, prixUnitaireHt: '100', dateDebut: '01-01-2026' })] });
        const f = await factureEmise(ct.id, '2026-01-01');
        assert.deepEqual((await b.sql.query('SELECT "unite", "uniteCode" FROM "FactureLigne" WHERE "factureId" = $1', [f.id])).rows, [{ unite: 'période', uniteCode: 'C62' }], 'ligne de la facture : unité et code');
        await regler(f);
        await b.ok(b.appeler('put', '/company', { controleFactureElectronique: true }));
        try {
          await resilie(ct.id, { dateDemande: '30-05-2026', dateEffet: '30-06-2026' });
          const r = await credite(f.id, { totalTtcAttendu: 720 });
          assert.deepEqual([r.avoir.totalHt, r.avoir.totalTva, r.avoir.totalTtc], [600, 120, 720], 'avoir émis');
          assert.deepEqual((await b.sql.query('SELECT "unite", "uniteCode" FROM "FactureLigne" WHERE "factureId" = $1', [r.avoir.id])).rows, [{ unite: 'période', uniteCode: 'C62' }], 'ligne de l’avoir : unité et code repris');
        } finally {
          await b.ok(b.appeler('put', '/company', { controleFactureElectronique: false }));
        }
      } finally {
        assert.equal((await b.appeler('delete', `/correspondances-unites/${corr.id}`)).status, 204, 'correspondance retirée');
      }
    });

    // ==================================================================================================================
    // Concurrence (verrous : la facture FOR UPDATE, puis le contrat FOR SHARE ; audit des droits de #1012, T2).
    // ==================================================================================================================

    // Écarte : un avoir calculé sur une résiliation que l'annulation efface pendant l'émission (contrat lu sans verrou : 500 au
    // COMMIT, garde différée) ; deux émissions simultanées de la même facture qui créditent deux fois ou finissent en 500.
    test('concurrence : émission pendant l’effacement de la résiliation (contrat tenu FOR UPDATE) → 409 « pas de résiliation notée », rien d’écrit ; deux émissions simultanées de la même facture → 201 et 409, un seul avoir', async () => {
      const lancer = (requete) => requete.then((r) => r);
      const { contrat: ct } = await contratE1();
      const f = await factureEmise(ct.id, '2026-01-01');
      await resilieE1(ct.id);
      const tenue = await tenirVerrou(b.prisma, async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "ContratRecurrent" WHERE "id" = ${ct.id} FOR UPDATE`;
        // Lot K-3b-3 : le canal se vide avec la résiliation.
        await tx.$executeRaw`UPDATE "ContratRecurrent" SET "resiliationDemandeLe" = NULL, "resiliationInitiative" = NULL, "resiliationNature" = NULL, "resiliationEffetLe" = NULL, "resiliationMotif" = NULL, "resiliationNoteeParId" = NULL, "resiliationNoteeLe" = NULL, "resiliationCanal" = NULL, "resiliationCanalPrecision" = NULL, "resiliationEnvoyeeLe" = NULL WHERE "id" = ${ct.id}`;
      }, { contexte: 'effacement de la résiliation tenu par le test' });
      let reponse;
      try {
        const demande = lancer(crediter(f.id, {}));
        assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), 'l’émission attend le verrou du contrat');
        tenue.liberer();
        await tenue.fin;
        reponse = await demande;
      } finally {
        tenue.liberer();
        await tenue.fin.catch(() => {});
      }
      assert.deepEqual([reponse.status, reponse.body.error], [409, TEXTES.sansResiliation], JSON.stringify(reponse.body));
      assert.deepEqual([await creditsEnBase(f.id), await avoirsDe(f.id)], [[], []], 'aucun crédit ni avoir');
      const { contrat: ct2 } = await contratE1();
      const f2 = await factureEmise(ct2.id, '2026-01-01');
      await resilieE1(ct2.id);
      const tenue2 = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT 1 FROM "Facture" WHERE "id" = ${f2.id} FOR UPDATE`, { contexte: 'verrou de la facture tenu par le test' });
      let deux;
      try {
        const d1 = lancer(crediter(f2.id, { cleEnvoi: randomUUID() }));
        assert.ok(await attendreArbre(b.sql, tenue2.pid, { auMoins: 1 }), 'la première émission attend le verrou de la facture');
        const d2 = lancer(crediter(f2.id, { cleEnvoi: randomUUID() }));
        assert.ok(await attendreArbre(b.sql, tenue2.pid, { auMoins: 2 }), 'la seconde aussi');
        tenue2.liberer();
        await tenue2.fin;
        deux = await Promise.all([d1, d2]);
      } finally {
        tenue2.liberer();
        await tenue2.fin.catch(() => {});
      }
      assert.deepEqual(deux.map((r) => r.status).sort(), [201, 409], JSON.stringify(deux.map((r) => r.body)));
      assert.equal(deux.find((r) => r.status === 409).body.error, TEXTES.rienACrediter);
      assert.deepEqual([(await avoirsDe(f2.id)).length, (await creditsEnBase(f2.id)).length], [1, 1], 'un seul avoir, une seule échéance créditée');
    });
  });
}
