// Lot K-3a-3a : facture unique de l'engagement restant à courir jusqu'au terme, quand un professionnel résilie avant la fin de son
// engagement (contrats récurrents, serveur ; issue de cadrage #995 ; cadrage révisé après le contrôle de mode 1 et l'avis de
// l'expert-comptable sur le cadrage du 23-12-2026 : réserves RC-1 à RC-4, liste QF 1 à 12 des tests de montant (§ 4.5), exemples
// recalculés E4 à E10 (§ 3), textes (§ 7)).
//
// Réponses de Nelson appliquées, mot pour mot :
//  - 23-12-2026 06:48:04 UTC, « Comment facturer l'engagement restant quand un professionnel résilie avant le terme ? » :
//    « Une facture unique à la date d'effet » ;
//  - 23-12-2026 06:48:12 UTC, « Facturer jusqu'au terme vaut-il aussi pendant une reconduction tacite ? » : « Aussi pendant une
//    reconduction » ;
//  - 23-12-2026 15:30:01 UTC, « Appliquer la remise pour paiement d'avance à l'engagement restant facturé jusqu'au terme ? » :
//    « Oui, au même taux ».
// Tout le reste (textes des refus et des avertissements, option c1 du calcul, ordre des refus, date de la prestation égale à la
// date d'effet, périmètre de l'assistante technique, clôture admise après une facture émise puis annulée, lignes closes au terme,
// brouillon d'échéance au-delà de l'effet à abandonner d'abord) est un choix par défaut, à confirmer, relevé dans le code du lot
// (contratsRecurrents/engagementRestant.ts, engagementRestantCalcul.ts, resiliation.ts, routes.ts, lignes.ts, la migration
// 20261223160000_facture_engagement_restant) et confronté au cadrage révisé.
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, et en SQL direct :
//  - montants (liste QF de l'avis, au centime, contre le témoin exact d'aides/facture-echeance.mjs, en entiers) : E4a, E4b, E4c
//    (reconduction), E4e (effet le jour de la reconduction), E5 (demi-centime), E6a et E6b (remise annuelle, terme qui coupe
//    l'année ; base, remise et net imprimés), E7a et E7b (régularisation, année au prix annuel exact), E7neg (rien à facturer pour
//    la ligne, aucun refus), E7neg avec une seconde ligne, E7neg compensé par l'année suivante, E8a et E8b (deux taux, TVA par
//    taux, arrondi période par période), E9 (avoir de la seule part après le terme) et le même cas sans le choix, E10 (avoir
//    partiel générique), avoir total puis nouvelle facture ; concordance ; prix gelé ; contrôle de la facture électronique ;
//    date de la prestation et période (RC-4) ; numéro de l'année d'émission ; écritures comptables ;
//  - le choix « jusqu'au terme » à la saisie de la résiliation : éligibilité (RC-1), terme (engagement ou période reconduite),
//    refus dans l'ordre, avertissements (RC-1 c, reconduction, ligne d'article), colonnes et journal ;
//  - aperçu et création : refus dans l'ordre, sans écriture ; droits (administration et assistante technique, les sept autres
//    types 403, sans session et clé d'intégration 401) et périmètre du poste ; brouillon (PATCH) ; émission (recalcul) ; abandon
//    puis nouvelle création ; PDF ; modèle canonique ; clé `engagementRestant` de l'échéancier ;
//  - gardes : annulation de la résiliation, annulation du contrat, ajout et clôture d'une ligne, clôture du contrat ; et en base
//    (registre figé, cohérence différée, facture figée, CHECK, index unique partiel, déclencheurs du contrat et des lignes,
//    échéance créditée bornée au terme).
//
// Dates : la date d'une facture n'est jamais future et le jour de la société est le jour réel. Les exemples de l'expert datés de
// 2027 à 2030 se transposent trois ans plus tôt (2024 à 2027 : mêmes années bissextiles pour E4a, E5, E6 et E9) ; E4e, E7 et E8
// sont transposés à des années de même calendrier, dites à chaque test. Les deux premiers tests figent l'horloge (`mock.timers`,
// `Date` seulement, dans le passé : sessions valides) au 10-12-2025 puis au 11-12-2025, pour éprouver la création avant la date
// d'effet et le jour même ; ils viennent d'abord, la chronologie de la numérotation interdisant d'émettre une pièce datée avant la
// dernière émise.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, aides/base-modele.mjs, par le banc
// d'aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { describe, mock } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, UNITE_LIGNE_ECHEANCE, aplatir, banc, centimes, exact, fr, lendemain, randomUUID } from './aides/facture-echeance.mjs';
import { outilsFe2b } from './aides/lignes-tva-zero.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';

const TITRE = 'Lot K-3a-3a : facture unique de l’engagement restant jusqu’au terme (« Une facture unique à la date d’effet », « Aussi pendant une reconduction », « Oui, au même taux ») — montants au centime (QF 1 à 12), saisie, refus, droits, brouillon, émission, gardes en base';

// Montant au format de formatMontantFacture (toLocaleString fr-FR, espace fine insécable des milliers) : « 1 168,05 € ».
const euros = (cts) => `${(Number(cts) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
// --- Textes exacts (apostrophe typographique), relevés dans le code du lot (choix par défaut, à confirmer, sauf mention) ---
const TEXTES = {
  // RC-1 c de l'avis (texte proposé par l'expert-comptable, repris tel quel ; partie entre crochets pour une reconduction).
  avertissement: (termeFr, reconduite = false) => `Engagement restant facturé jusqu’au ${termeFr} par une facture unique, à partir de la date d’effet. À n’utiliser que si le contrat signé prévoit, en cas de résiliation anticipée par le client, le paiement des sommes restant dues jusqu’au terme${reconduite ? ' et, pendant une reconduction, des périodes de reconduction d’une durée déterminée' : ''}.`,
  // V-K3a3-2 de l'avis.
  article: 'Le contrat porte une ligne d’article (livraison de biens) : la facturation jusqu’au terme d’un bien jamais livré reste à confirmer par le cabinet comptable de la société. La facture de l’engagement restant suit le taux de TVA, la nature et la catégorie de chaque ligne.',
  auDelaTerme: (nombre, termeFr, effetFr) => `${nombre === 1 ? 'Une période est déjà facturée' : `${nombre} périodes sont déjà facturées`} au-delà du terme de l’engagement (${termeFr}) ou en brouillon au-delà de la date d’effet : à partir du ${effetFr}, créditez la part qui suit le terme depuis la fiche du contrat (« Créditer la part après la date d’effet ») ; un brouillon s’abandonne avant la facture de l’engagement restant.`,
  // Refus de la saisie (resiliation.ts).
  format: 'Indiquez si l’engagement restant est facturé jusqu’au terme (oui ou non).',
  nature: 'La facturation jusqu’au terme ne vaut que pour une résiliation ordinaire à l’initiative du client.',
  particulier: 'La facturation jusqu’au terme est réservée à un client professionnel : elle ne vaut pas pour un particulier.',
  entitePublique: 'La facturation jusqu’au terme ne vaut pas pour une entité publique : la résiliation d’un marché public suit ses propres règles.',
  // RC-1 a de l'avis (texte repris tel quel).
  regimeVide: 'Renseignez le régime du client (consommateur ou non-professionnel) avant de facturer jusqu’au terme.',
  consommateur: 'La facturation jusqu’au terme est réservée à un client professionnel : le régime du contrat est « consommateur ou non-professionnel ».',
  motifLegalSociete: 'Ces motifs (défaut d’information, rétractation, inexécution ou mauvaise exécution par le prestataire, motif prévu au contrat) se notent à l’initiative du client. Pour une résiliation par la société, choisissez « ordinaire ».',
  sansEngagement: 'Le contrat n’a pas de durée d’engagement : rien ne reste dû jusqu’à un terme. Notez la résiliation sans la facturation jusqu’au terme.',
  sansReconduction: 'La date d’effet suit la fin de l’engagement d’un contrat sans reconduction tacite : il n’y a pas de terme à facturer.',
  dureeReconduction: 'La durée de reconduction du contrat n’est pas renseignée : le terme de la période reconduite ne se calcule pas. Renseignez-la avant de noter la résiliation.',
  horsLimites: 'Le terme de la période reconduite qui contient la date d’effet tombe au-delà de l’année 9999.',
  termeEgalEffet: (termeFr) => `La date d’effet est le terme de l’engagement (${termeFr}) : il ne reste rien à facturer jusqu’au terme. Notez la résiliation sans la facturation jusqu’au terme.`,
  arreteDeja: (finFr) => `Le contrat s’arrête déjà le ${finFr}, à la fin de son engagement sans reconduction tacite : la date d’effet ne peut pas être plus tardive.`,
  // Facture (engagementRestant.ts, engagementRestantCalcul.ts).
  sansChoix: 'Aucune résiliation n’est notée sur ce contrat avec la facturation de l’engagement restant jusqu’au terme.',
  dejaFacture: 'L’engagement restant de ce contrat a déjà une facture (brouillon ou émise).',
  rien: 'Il ne reste rien à facturer jusqu’au terme : aucune facture n’est créée. Le contrat se clôt sans elle.',
  avantEffet: (effetFr) => `La facture de l’engagement restant se crée à partir du ${effetFr}, date d’effet de la résiliation.`,
  dateAvantEffet: (effetFr) => `La facture de l’engagement restant est datée au plus tôt du ${effetFr}, date d’effet de la résiliation.`,
  totalAttendu: 'Le total HT de l’aperçu (totalHtAttendu) est requis : relisez l’aperçu de la facture de l’engagement restant.',
  totalChange: (calcule, attendu) => `L’engagement restant a changé depuis l’aperçu (total HT ${calcule} au lieu de ${attendu}) : relisez l’aperçu.`,
  periodeEffet: (designation, debutFr) => `La période commençant le ${debutFr} n’est pas encore facturée (ligne « ${designation} ») : créez d’abord la facture de cette échéance, raccourcie à la date d’effet, puis celle de l’engagement restant.`,
  brouillonAuDela: (debutFr, effetFr) => `Le brouillon de la période commençant le ${debutFr} couvre des jours après la date d’effet de la résiliation (${effetFr}) : abandonnez-le avant de facturer l’engagement restant, qui couvre ces jours.`,
  engagementChange: (designation) => `L’engagement restant a changé depuis la création de ce brouillon (ligne « ${designation} ») : la facture n’est pas émise. Abandonnez ce brouillon, puis créez-en un nouveau.`,
  periodeFigee: 'La période couverte et la date de la prestation de la facture de l’engagement restant suivent la résiliation : elles ne se modifient pas.',
  datesObligatoires: 'La date de la facture et l’échéance de paiement de la facture de l’engagement restant sont obligatoires.',
  concordance: (designation, debutFr, moment) => `Les montants déjà facturés de ce contrat ne concordent plus avec son échéancier (ligne « ${designation} », période commençant le ${debutFr}) : ${moment === 'creation' ? 'aucune facture n’est créée' : moment === 'emission' ? 'la facture n’est pas émise' : 'aucune facture ne peut être créée ni émise'}. Signalez-le à l’administration.`,
  // § 7 de l'avis : ligne (texte décidé complété) et mention de facture (recommandée).
  ligne: (designation, debutFr, finFr, effetFr) => `${designation} : sommes dues au titre de la période d’engagement restant à courir du ${debutFr} au ${finFr} (résiliation anticipée au ${effetFr})`,
  mention: (libelle, demandeFr, effetFr, termeFr) => `Résiliation anticipée du contrat ${libelle} par le client, reçue le ${demandeFr}, avec effet au ${effetFr} (dernier jour du service). Sommes restant dues jusqu’au terme de l’engagement, le ${termeFr}, en application du contrat.`,
  sousLigne: (base, remise, net) => `Prix de base ${euros(base)} HT · Remise pour paiement d’avance ${euros(remise)} HT · Prix net ${euros(net)} HT`,
  trace: (libelle, termeFr, effetFr, parLigne) => [`Origine CONTRAT_RECURRENT, contrat ${libelle}, engagement restant jusqu’au terme (${termeFr}), résiliation au ${effetFr}`, ...parLigne].join(' ; '),
  // Gardes du contrat et des lignes.
  annulationFacture: (numero) => `L’engagement restant de cette résiliation est facturé par ${numero ? `la facture n° ${numero}` : 'une facture'} : la résiliation ne s’annule plus.`,
  annulationContrat: 'Ce contrat a une facture de l’engagement restant non annulée : abandonnez d’abord son brouillon (écran Factures), ou annulez par un avoir la facture émise.',
  ajoutLigne: 'L’engagement restant de ce contrat est facturé : aucune ligne ne s’ajoute.',
  clotureLigne: (termeFr) => `La résiliation est notée avec la facturation jusqu’au terme, le ${termeFr} : une ligne ne se clôt pas avant ce jour.`,
  clotureBrouillon: 'Le brouillon de la facture de l’engagement restant est en cours : émettez-le ou abandonnez-le avant de clôturer le contrat.',
  clotureNonFacture: (total) => `L’engagement restant jusqu’au terme (${total} HT) n’est pas facturé : créez et émettez sa facture avant de clôturer le contrat.`,
  clotureRefusCalcul: (message) => `L’engagement restant jusqu’au terme n’est pas facturé : ${message}`,
  clotureAuDelaTerme: (debutFr, termeFr) => `La période commençant le ${debutFr} est facturée au-delà du terme de l’engagement (${termeFr}) : créditez la part après cette date depuis la fiche du contrat avant de clôturer le contrat.`,
  // Avoir de #1012 borné au terme (avoirResiliationCalcul.ts, factures/avoirResiliation.ts).
  ligneAvoirTerme: (designation, debutFr, finFr, termeFr) => `${designation} : part du ${debutFr} au ${finFr}, après le terme de l’engagement (${termeFr})`,
  ligneAvoirEffet: (designation, debutFr, finFr, effetFr) => `${designation} : part du ${debutFr} au ${finFr}, après la date d’effet de la résiliation (${effetFr})`,
  rienACrediterTerme: 'Aucune période de cette facture n’est facturée au-delà du terme de l’engagement, facturé jusqu’au terme, ou sa part est déjà créditée.',
  factureeAuDelaTerme: (termeFr) => `facturée au-delà du terme de l’engagement (${termeFr}), facturé jusqu’au terme. À partir de la date d’effet, créditez la part qui le suit (« Créditer la part après la date d’effet »).`,
  // Abandon (factures/abandon.ts).
  abandon: (libelle, debutFr, finFr, motif) => `Brouillon abandonné, contrat ${libelle}, engagement restant du ${debutFr} au ${finFr} ; motif : ${motif}`,
};
// Gardes en base (migration 20261223160000_facture_engagement_restant), apostrophes droites comme dans le SQL.
const BASE = {
  registreModifie: 'Une ligne du registre de l\'engagement restant ne se modifie pas.',
  registreSupprime: 'Une ligne du registre de l\'engagement restant ne se supprime pas.',
  registreVide: 'Vidage de « EngagementRestantFacture » interdit (TRUNCATE) : ses lignes ne se suppriment pas.',
  rattache: 'Le registre de l\'engagement restant ne se rattache qu\'à une facture de l\'engagement restant.',
  sansLigne: 'Une facture de l\'engagement restant porte au moins une ligne.',
  concorde: 'Une ligne du registre de l\'engagement restant ne concorde pas avec sa facture (contrat, quantité 1, prix et total égaux au net, taux de TVA de la ligne du contrat).',
  factureFigee: 'La marque et la mention de l\'engagement restant d\'une facture sont figées dès sa création.',
  nouvelleLigne: 'Une facture de l\'engagement restant ne reçoit pas de nouvelle ligne.',
  ligneFigee: 'La ligne d\'une facture de l\'engagement restant ne se modifie pas.',
  resiliationFacturee: 'Contrat récurrent : l\'engagement restant de sa résiliation est facturé ; la résiliation ne s\'annule plus et ne change plus.',
  // Message réécrit par le lot K-3a-4 (migration 20261223200000_correction_resiliation ; réponse de Nelson du 23-12-2026,
  // « Oui, correction motivée ») : hors d'une correction (horodatage de correction qui avance), rien ne change.
  resiliationNoteeFigee: 'Contrat récurrent : une résiliation notée ne se modifie pas ; seule sa date d\'effet se corrige, avec un motif.',
  contratAnnule: 'Contrat récurrent : il a une facture de l\'engagement restant non annulée ; abandonnez son brouillon, ou annulez par un avoir la facture émise.',
  ligneAjoutee: 'Ligne de contrat récurrent : l\'engagement restant du contrat est facturé ; aucune ligne ne s\'ajoute.',
  ligneAvantTerme: (termeFr) => `Ligne de contrat récurrent : la résiliation est notée avec la facturation jusqu'au terme, le ${termeFr} ; une ligne ne se clôt pas avant.`,
  creditee: 'Une échéance créditée ne concorde pas avec son échéance facturée (non annulée, finie après la borne des sommes dues de la résiliation du contrat, crédit et dû dans son montant).',
};

const MOTIF = 'TEST motif de la résiliation K-3a-3a';
const MOTIF_ABANDON = 'TEST abandon du brouillon K-3a-3a';
const c = (valeur) => centimes(valeur);
const n = (cts) => Number(cts) / 100;
const choisir = (objet, cles) => Object.fromEntries(cles.map((cle) => [cle, objet[cle]]));
// Témoin d'un abonnement au prix mensuel `prix` (taux de remise `taux`), du jour `debut` au jour `fin` : { ht, base } en centimes.
const ab = (prix, debut, fin, taux = '0') => exact.abonnement({ prix, taux, debut, fin });
// Somme des HT d'une suite de `nombre` mois entiers, à partir du mois de `debut` (AAAA-MM-01).
const moisEntiers = (prix, debut, nombre, taux = '0') => {
  let total = 0n;
  let [a, m] = debut.split('-').map(Number);
  for (let i = 0; i < nombre; i += 1) {
    const d = `${a}-${String(m).padStart(2, '0')}-01`;
    const f = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
    total += ab(prix, d, f, taux).ht;
    m += 1; if (m > 12) { m = 1; a += 1; }
  }
  return total;
};

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k3a3a');
    const ADMIS = [...ADMINISTRATION, ...ASSISTANTES];

    // --- Appels ---
    // Lot K-3b-3 : canal obligatoire pour noter une résiliation (option recommandée appliquée, choix par défaut, à confirmer).
    const resilier = (contratId, corps, auth = b.par('SA')) => b.appeler('post', `/contrats-recurrents/${contratId}/resiliation`, { initiative: 'CLIENT', nature: 'ORDINAIRE', motif: MOTIF, canal: 'LETTRE_RECOMMANDEE', jusquAuTerme: true, ...corps }, auth);
    const resilie = (contratId, corps, auth = b.par('SA')) => b.ok(resilier(contratId, corps, auth));
    const annulerResiliation = (contratId, jour, auth = b.par('SA')) => b.appeler('post', `/contrats-recurrents/${contratId}/resiliation/annulation`, {
      motif: 'TEST annulation de la résiliation K-3a-3a', dateAccordClient: fr(jour), moyenAccordClient: 'Courriel du client',
    }, auth);
    const cheminApercu = (contratId) => `/contrats-recurrents/${contratId}/engagement-restant/apercu-facture`;
    const cheminCreation = (contratId) => `/contrats-recurrents/${contratId}/engagement-restant/facture`;
    const apercu = (contratId, auth = b.par('SA')) => b.appeler('get', cheminApercu(contratId), undefined, auth);
    const apercuOk = (contratId, auth = b.par('SA')) => b.sansEcriture(() => apercu(contratId, auth), 200, 'aperçu de la facture de l’engagement restant');
    const creer = (contratId, corps = {}, auth = b.par('SA'), jour = b.jour) => b.appeler('post', cheminCreation(contratId), { dateEmission: fr(jour), dateEcheance: fr(jour), ...corps }, auth);
    // Création admise : l'aperçu lu par son auteur, puis la création au total HT de cet aperçu.
    const facturerEngagement = async (contratId, { auth = b.par('SA'), jour = b.jour, ...corps } = {}) => {
      const a = await b.ok(apercu(contratId, auth));
      return b.ok(creer(contratId, { totalHtAttendu: a.totalHt, ...corps }, auth, jour), 201);
    };
    const abandonner = (factureId, motif = MOTIF_ABANDON, auth = b.par('SA')) => b.appeler('post', `/factures/${factureId}/abandon`, { motif }, auth);
    const avoirResiliation = (factureId, corps = {}, auth = b.par('SA')) => b.appeler('post', `/factures/${factureId}/avoir-resiliation`, corps, auth);
    const apercuAvoirResiliation = (factureId, auth = b.par('SA')) => b.appeler('get', `/factures/${factureId}/avoir-resiliation`, undefined, auth);
    const sousHorloge = async (instant, corps) => {
      mock.timers.enable({ apis: ['Date'], now: instant });
      try { return await corps(); } finally { mock.timers.reset(); }
    };
    let cleIntegration = null;
    const cle = async () => {
      if (!cleIntegration) {
        const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
        cleIntegration = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-3a-3a ${b.suffixe()}`, scopes }), 201);
      }
      return b.entete(cleIntegration.apiKey);
    };
    // Écritures en base, déclencheurs suspendus le temps de la transaction (session_replication_role), comme les tests de
    // concordance de K-3a-2b et de la pose des augmentations : aucune voie de l'API ne permet ces écritures.
    const sousReplica = async (requetes) => {
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        await cx.query('SET LOCAL session_replication_role = replica');
        for (const [texte, valeurs] of requetes) await cx.query(texte, valeurs);
        await cx.query('COMMIT');
      } catch (erreur) { await cx.query('ROLLBACK').catch(() => {}); throw erreur; } finally { cx.release(); }
    };
    const nouveauClient = async (typeClient, extra = {}) => {
      for (let essai = 1; ; essai += 1) {
        const res = await b.appeler('post', '/clients', { raisonSociale: `TEST K-3a-3a ${typeClient} ${b.suffixe()}`, typeClient, ...extra, ...(extra.siren === true ? { siren: b.sirenLibre() } : {}) });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        return res.body;
      }
    };

    // --- Données ---
    // Abonnement à échoir, mensuel par défaut, avec engagement de 36 mois sans reconduction ; client B2B du banc (régime « non »).
    const contrat = ({ lignes, ...extra }) => b.creerContrat({ dureeEngagementMois: 36, reconductionTacite: false, lignes, ...extra });
    const ligne = (nom, prix, extra = {}) => b.ligne({ designation: `TEST ${nom} ${b.suffixe()}`, prixUnitaireHt: prix, ...extra });
    // Contrat de l'exemple E4 transposé : début le 01-02-2024, 36 mois (terme le 31-01-2027), prix mensuel ; préavis du banc (1 mois).
    const contratE4 = (nom, prix = '49.90', extra = {}) => contrat({ dateDebut: '01-02-2024', lignes: [ligne(nom, prix, { dateDebut: '01-02-2024' })], ...extra });
    const resilieE4 = (contratId, corps = {}, auth = b.par('SA')) => resilie(contratId, { dateDemande: '15-05-2025', dateEffet: '15-06-2025', ...corps }, auth);
    // Facture d'échéance créée puis émise ; relue en base.
    const factureEmise = async (contratId, debut, auth = b.par('SA')) => {
      const f = await b.facturer(contratId, debut, { auth });
      await b.emise(f.id, auth);
      return b.facture(f.id);
    };
    // Contrat E4 résilié jusqu'au terme, juin raccourci facturé et émis, facture de l'engagement restant en brouillon (973,05 €).
    const brouillonE4 = async (nom) => {
      const ct = await contratE4(nom);
      await resilieE4(ct.id);
      const juin = await factureEmise(ct.id, '2025-06-01');
      const f = await facturerEngagement(ct.id);
      return { contrat: ct, juin, facture: f };
    };

    // --- Lecture directe en base ---
    const factureEnBase = async (id) => (await b.sql.query(`SELECT "id", "type", "statut", "origine", "numero", "contratRecurrentId", "echeanceDebut"::text AS "echeanceDebut",
      "periodeDebut"::text AS "periodeDebut", "periodeFin"::text AS "periodeFin", "datePrestation"::text AS "datePrestation", "dateEmission"::date::text AS "dateEmission",
      "dateEcheance"::date::text AS "dateEcheance", "totalHt"::text AS "totalHt", "totalTva"::text AS "totalTva", "totalTtc"::text AS "totalTtc", "engagementRestant",
      "mentionEngagementRestant", "mentionRegularisation", "optionDebitsEmission", "creeParType", "categorieOperation"
      FROM "Facture" WHERE "id" = $1`, [id])).rows[0];
    const registre = async (factureId) => (await b.sql.query(`SELECT r."id", r."factureLigneId", r."contratRecurrentId", r."contratRecurrentLigneId", r."debut"::text AS "debut",
      r."fin"::text AS "fin", r."montantBaseHt"::text AS "montantBaseHt", r."remiseHt"::text AS "remiseHt", r."montantBrutHt"::text AS "montantBrutHt", r."montantHt"::text AS "montantHt",
      r."quantite"::text AS "quantite", r."unite", r."prixUnitaireHt"::text AS "prixUnitaireHt", r."periodePrix", r."createdById"
      FROM "EngagementRestantFacture" r JOIN "ContratRecurrentLigne" l ON l."id" = r."contratRecurrentLigneId" WHERE r."factureId" = $1 ORDER BY l."ordre"`, [factureId])).rows;
    const lignesFacture = async (id) => (await b.sql.query(`SELECT "id", "ordre", "designation", "nature", "quantite"::text AS "quantite", "prixUnitaireHt"::text AS "prixUnitaireHt",
      "tauxTva"::text AS "tauxTva", "totalHt"::text AS "totalHt", "totalTtc"::text AS "totalTtc", "unite", "uniteCode", "tvaCategorie"
      FROM "FactureLigne" WHERE "factureId" = $1 ORDER BY "ordre"`, [id])).rows;
    const resiliationEnBase = async (id) => (await b.sql.query(`SELECT "resiliationJusquAuTerme" AS "jusquAuTerme", to_char("resiliationTermeLe", 'YYYY-MM-DD') AS "terme",
      to_char("resiliationEffetLe", 'YYYY-MM-DD') AS "effet", "statut" FROM "ContratRecurrent" WHERE "id" = $1`, [id])).rows[0];
    const lignesContrat = async (contratId) => (await b.sql.query(`SELECT "id", to_char("dateFin", 'YYYY-MM-DD') AS "dateFin" FROM "ContratRecurrentLigne"
      WHERE "contratRecurrentId" = $1 ORDER BY "ordre", "createdAt"`, [contratId])).rows;
    const journalContrat = (contratId) => b.prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: contratId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const facturesEngagement = async (contratId) => (await b.sql.query(`SELECT "id", "statut", "numero" FROM "Facture" WHERE "contratRecurrentId" = $1 AND "engagementRestant"
      AND "type" = 'FACTURE' ORDER BY "createdAt", "id"`, [contratId])).rows;
    const avoirsDe = async (factureId) => (await b.sql.query(`SELECT "id", "numero", "statut", "estAvoirAnnulation", "totalHt"::text AS "totalHt", "totalTva"::text AS "totalTva",
      "totalTtc"::text AS "totalTtc", "engagementRestant", "mentionEngagementRestant", "periodeDebut"::text AS "periodeDebut", "periodeFin"::text AS "periodeFin",
      "datePrestation"::text AS "datePrestation" FROM "Facture" WHERE "factureOrigineId" = $1 AND "type" = 'AVOIR' ORDER BY "createdAt", "id"`, [factureId])).rows;
    const creditsEnBase = async (factureId) => (await b.sql.query(`SELECT c."echeanceFactureeId", c."avoirId", c."effetLe"::text AS "effetLe", c."borneLe"::text AS "borneLe",
      c."montantDuHt"::text AS "montantDuHt", c."montantCrediteHt"::text AS "montantCrediteHt"
      FROM "EcheanceCreditee" c JOIN "EcheanceFacturee" e ON e."id" = c."echeanceFactureeId" WHERE e."factureId" = $1 ORDER BY c."createdAt", c."id"`, [factureId])).rows;
    const ecrituresParCompte = async (pieceId) => Object.fromEntries((await b.sql.query(`SELECT "compteNum", sum("debit" - "credit")::text AS solde FROM "EcritureFacture"
      WHERE "factureId" = $1 GROUP BY "compteNum" ORDER BY "compteNum"`, [pieceId])).rows.map((r) => [r.compteNum, r.solde]));
    // Écriture admise : réponse, tables changées.
    const ecriture = async (appel, statut, quoi) => {
      const avant = await b.empreinte();
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      return { res, tables: tablesChangees(avant, await b.empreinte()) };
    };
    // Pièces partagées entre tests (ordre du fichier).
    const p = {};

    // ==================================================================================================================
    // Avant la date d'effet, puis le jour même (horloge figée ; voir l'en-tête).
    // ==================================================================================================================

    // Contrat C0 : abonnement à 30,00 € HT par mois depuis le 01-01-2025, 24 mois (fin le 31-12-2026), préavis nul ; résiliation
    // reçue le 10-12-2025 à effet du 11-12-2025, jusqu'au terme (31-12-2026). Le 10-12-2025 : aperçu et création 409 tant que
    // décembre 2025 n'est pas facturé (option c1) ; décembre raccourci facturé en brouillon (30 × 11/31 = 10,645… → 10,65 €) ;
    // aperçu 200 avec l'alerte DATE_EFFET_FUTURE, au total 30,00 − 10,65 + 12 × 30,00 = 379,35 € ; création 409 « à partir du
    // 11-12-2025 », une date d'émission future refusée avant (400). Écarte : une facture créée avant la date d'effet ; le brouillon
    // de la période de l'effet refusé (l'option c1 admet un brouillon qui finit à la date d'effet) ; la date d'effet incluse dans la
    // facture (30 × 21/31 = 20,32 €, total 380,32 €).
    test('avant la date d’effet (horloge figée au 10-12-2025) : aperçu 409 tant que la période de l’effet n’est pas facturée (option c1), puis 200 avec l’alerte DATE_EFFET_FUTURE (379,35 € HT) ; création 409 « à partir du … » ; date future 400 d’abord ; rien d’écrit', async () => sousHorloge(Date.UTC(2025, 11, 10, 11), async () => {
      const jour = '2025-12-10';
      const designation = `TEST Avant l’effet ${b.suffixe()}`;
      const ct = await contrat({ dateDebut: '01-01-2025', dureeEngagementMois: 24, preavisMois: 0, lignes: [b.ligne({ designation, prixUnitaireHt: '30', dateDebut: '01-01-2025' })] });
      const notee = await resilie(ct.id, { dateDemande: fr(jour), dateEffet: '11-12-2025' });
      assert.deepEqual(notee.avertissements, [TEXTES.avertissement('31-12-2026')], 'avertissement RC-1 c, terme de l’engagement');
      await b.refuse(() => apercu(ct.id), 409, TEXTES.periodeEffet(designation, '01-12-2025'), 'aperçu avant la facture de décembre');
      await b.refuse(() => creer(ct.id, { totalHtAttendu: 379.35 }, b.par('SA'), jour), 409, TEXTES.periodeEffet(designation, '01-12-2025'), 'création avant la facture de décembre');
      const decembre = await b.facturer(ct.id, '2025-12-01', { dateEmission: fr(jour), dateEcheance: fr(jour) });
      assert.equal(decembre.totalHt, 10.65, 'décembre raccourci à la date d’effet, en brouillon');
      const temoin = ab('30', '2025-12-01', '2025-12-31').ht - ab('30', '2025-12-01', '2025-12-11').ht + 12n * 3000n;
      assert.equal(temoin, 37935n, 'témoin : 379,35 €');
      const a = await apercuOk(ct.id);
      assert.deepEqual([a.totalHt, a.aujourdhui, a.effet, a.terme, a.dateAuPlusTot, a.facture], [n(temoin), jour, '2025-12-11', '2026-12-31', '2025-12-11', null], 'aperçu');
      assert.deepEqual(a.alertes.map((x) => [x.code, x.message]), [['DATE_EFFET_FUTURE', TEXTES.avantEffet('11-12-2025')]], 'alerte de la date d’effet future, seule');
      await b.refuse(() => creer(ct.id, { totalHtAttendu: n(temoin) }, b.par('SA'), jour), 409, TEXTES.avantEffet('11-12-2025'), 'création avant la date d’effet');
      await b.refuse(() => creer(ct.id, { totalHtAttendu: n(temoin) }, b.par('SA'), '2025-12-11'), 400, REFUS.dateFuture, 'date d’émission future, refusée avant la date d’effet');
      p.c0 = { contrat: ct, designation, temoin };
    }));

    // Le jour de l'effet (11-12-2025), même contrat C0 : création datée de la veille 400 ; datée du jour 201 ; annulation de la
    // résiliation refusée (409) dès le brouillon (« par une facture »), puis après l'émission (« par la facture n° … » pour
    // l'administration, « par une facture » pour l'assistante technique, hors de son poste) ; garde en base aussi. Ce refus n'est
    // atteignable que le jour de l'effet : après, l'annulation de la résiliation est refusée d'abord parce que la date d'effet est
    // passée. Un second contrat, résilié jusqu'au terme sans facture, s'annule ce jour-là : le choix et le terme sont effacés avec la
    // résiliation, et le journal garde l'« avant ». Écarte : une annulation admise après la facture (l'engagement facturé resterait
    // sans résiliation) ; le numéro d'une pièce hors du poste montré ; un choix ou un terme gardés après l'annulation.
    test('le jour de l’effet (horloge figée au 11-12-2025) : création datée de la veille 400, du jour 201 ; annulation de la résiliation 409 « par une facture » (brouillon), « par la facture n° … » (émise, administration), « par une facture » (assistante) ; sans facture, l’annulation efface le choix et le terme', async () => sousHorloge(Date.UTC(2025, 11, 11, 11), async () => {
      const jour = '2025-12-11';
      const { contrat: ct, temoin } = p.c0;
      await b.refuse(() => creer(ct.id, { totalHtAttendu: n(temoin) }, b.par('SA'), '2025-12-10'), 400, TEXTES.dateAvantEffet('11-12-2025'), 'datée de la veille de l’effet');
      const f = await facturerEngagement(ct.id, { jour });
      assert.deepEqual([f.totalHt, f.statut, f.numero], [n(temoin), 'BROUILLON', null], 'brouillon créé le jour de l’effet');
      await b.refuse(() => annulerResiliation(ct.id, jour), 409, TEXTES.annulationFacture(null), 'annulation, brouillon');
      await b.emise(f.id);
      const emise = await factureEnBase(f.id);
      assert.match(emise.numero, /2025-\d{4}$/, 'numérotée dans la série de 2025, année de son émission');
      await b.refuse(() => annulerResiliation(ct.id, jour), 409, TEXTES.annulationFacture(emise.numero), 'annulation, administration');
      await b.refuse(() => annulerResiliation(ct.id, jour, b.par('AT')), 409, TEXTES.annulationFacture(null), 'annulation, assistante hors de son poste');
      // Lot K-3b-3 : le canal se vide avec la résiliation (CHECK ContratRecurrent_resiliation_canal_check).
      const effacer = [['UPDATE "ContratRecurrent" SET "resiliationDemandeLe" = NULL, "resiliationInitiative" = NULL, "resiliationNature" = NULL, "resiliationEffetLe" = NULL, "resiliationMotif" = NULL, "resiliationNoteeParId" = NULL, "resiliationNoteeLe" = NULL, "resiliationJusquAuTerme" = false, "resiliationTermeLe" = NULL, "resiliationCanal" = NULL, "resiliationCanalPrecision" = NULL, "resiliationEnvoyeeLe" = NULL WHERE "id" = $1', [ct.id]]];
      assert.equal((await b.essaiSql(effacer))?.message, BASE.resiliationFacturee, 'garde en base : résiliation effacée après la facture');
      // Sans facture : l'annulation efface le choix et le terme.
      const libre = await contrat({ dateDebut: '01-01-2025', dureeEngagementMois: 24, preavisMois: 0, lignes: [ligne('Annulation sans facture', '30', { dateDebut: '01-01-2025' })] });
      const notee = await resilie(libre.id, { dateDemande: fr(jour), dateEffet: fr(jour) });
      assert.deepEqual([notee.resiliationJusquAuTerme, notee.resiliationTermeLe], [true, '2026-12-31T00:00:00.000Z'], 'choix et terme notés');
      const annulee = await b.ok(annulerResiliation(libre.id, jour));
      assert.deepEqual([annulee.resiliationJusquAuTerme, annulee.resiliationTermeLe, annulee.resiliationEffetLe], [false, null, null], 'réponse : choix et terme effacés');
      assert.deepEqual(await resiliationEnBase(libre.id), { jusquAuTerme: false, terme: null, effet: null, statut: 'ACTIF' }, 'en base : choix et terme effacés');
      const [entree] = (await journalContrat(libre.id)).filter((e) => e.action === 'ANNULATION_RESILIATION');
      assert.deepEqual([entree.avant.resiliationJusquAuTerme, entree.avant.resiliationTermeLe, entree.apres.resiliationJusquAuTerme, entree.apres.resiliationTermeLe], [true, '2026-12-31T00:00:00.000Z', false, null], 'journal : avant avec le choix, après sans');
    }));

    // ==================================================================================================================
    // Montants (liste QF de l'expert-comptable), au centime.
    // ==================================================================================================================

    // QF 1 et QF 12, E4a (avis, § 3, E4 ; transposé de 2027-2030 à 2024-2027) : abonnement mensuel à 49,90 € HT, 36 mois à partir du
    // 01-02-2024 (terme le 31-01-2027), résiliation reçue le 15-05-2025 à effet du 15-06-2025, juin facturé raccourci à la date
    // d'effet après la résiliation (24,95 €). Facture unique : juin 49,90 − 24,95 = 24,95 € plus 19 × 49,90 € = 973,05 € HT, TVA
    // 194,61 €, TTC 1 167,66 € ; une ligne, quantité 1, unité « période », période du 16-06-2025 au 31-01-2027, date de la
    // prestation le 15-06-2025 (RC-4), mention de la résiliation (§ 7) ; émise dans la série de l'année du jour, et non de l'année
    // de la date d'effet (QF 12) ; écritures 411 au débit, 706 et 44571 au crédit. Écarte : le terme compté depuis la date d'effet
    // (31-05-2028) ou la fin de l'année ; la date d'effet incluse dans la facture (16 jours de juin : 26,61 €, total 974,71 €) ;
    // juin recompté en entier (998,00 €) ; le mois de l'effet omis (948,10 €, RC-2) ; la date de la prestation au terme ou au
    // lendemain de l'effet ; une facture sans mention ; une régularisation imprimée.
    test('QF 1 et 12, E4a : 973,05 € HT, TVA 194,61 €, TTC 1 167,66 € ; ligne « sommes dues au titre de la période d’engagement restant à courir du 16-06-2025 au 31-01-2027 (résiliation anticipée au 15-06-2025) », quantité 1, unité « période » ; période et date de la prestation (RC-4) ; registre, journal ; total changé 409 ; double 409 ; série de l’année d’émission ; écritures ; PDF', async () => {
      const juin = ab('49.90', '2025-06-01', '2025-06-30').ht - ab('49.90', '2025-06-01', '2025-06-15').ht;
      const total = juin + moisEntiers('49.90', '2025-07-01', 19);
      assert.deepEqual([juin, total, exact.tva(total, '20')], [2495n, 97305n, 19461n], 'témoin E4a');
      assert.notEqual(total, ab('49.90', '2025-06-01', '2025-06-30').ht - ab('49.90', '2025-06-01', '2025-06-14').ht + moisEntiers('49.90', '2025-07-01', 19), 'lecture écartée : date d’effet incluse');
      const ct = await contratE4('Abonnement E4a');
      const designation = ct.lignes[0].designation;
      const { res, tables } = await ecriture(() => resilier(ct.id, { dateDemande: '15-05-2025', dateEffet: '15-06-2025' }), 200, 'résiliation jusqu’au terme');
      assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], 'résiliation : seuls le contrat et son journal sont écrits');
      assert.deepEqual(res.body.avertissements, [TEXTES.avertissement('31-01-2027')], 'avertissement RC-1 c seul (aucune période facturée, aucune ligne d’article)');
      assert.deepEqual([res.body.resiliationJusquAuTerme, res.body.resiliationTermeLe, res.body.resiliationEffetLe], [true, '2027-01-31T00:00:00.000Z', '2025-06-15T00:00:00.000Z'], 'réponse : choix et terme');
      assert.deepEqual(await resiliationEnBase(ct.id), { jusquAuTerme: true, terme: '2027-01-31', effet: '2025-06-15', statut: 'ACTIF' }, 'en base : choix et terme');
      const [entree] = (await journalContrat(ct.id)).filter((e) => e.action === 'RESILIATION');
      assert.deepEqual([entree.avant.resiliationJusquAuTerme, entree.avant.resiliationTermeLe, entree.apres.resiliationJusquAuTerme, entree.apres.resiliationTermeLe], [false, null, true, '2027-01-31T00:00:00.000Z'], 'journal RESILIATION : le choix et le terme dans l’après');
      let e = await b.echeancier(ct.id);
      assert.deepEqual([e.finResiliation, e.engagementRestant, e.periodes.at(-1).debut, e.periodes.at(-1).fin], ['2025-06-15', { terme: '2027-01-31', facture: null }, '2025-06-01', '2025-06-15'], 'échéancier : arrêté à la date d’effet, engagement restant sans facture');
      await b.refuse(() => apercu(ct.id), 409, TEXTES.periodeEffet(designation, '01-06-2025'), 'aperçu avant la facture de juin (option c1)');
      const fJuin = await factureEmise(ct.id, '2025-06-01');
      assert.equal(fJuin.totalHt, '24.95', 'juin raccourci, émis');
      const a = await apercuOk(ct.id);
      const designationLigne = TEXTES.ligne(designation, '16-06-2025', '31-01-2027', '15-06-2025');
      const mention = TEXTES.mention(ct.libelle, '15-05-2025', '15-06-2025', '31-01-2027');
      assert.deepEqual(choisir(a, ['aujourdhui', 'effet', 'terme', 'dateAuPlusTot', 'facture', 'totalHt', 'totalTva', 'totalTtc', 'mentions', 'mentionResiliation']), {
        aujourdhui: b.jour, effet: '2025-06-15', terme: '2027-01-31', dateAuPlusTot: '2025-06-15', facture: null, totalHt: n(total), totalTva: 194.61, totalTtc: 1167.66,
        mentions: { periodeDebut: '2025-06-16', periodeFin: '2027-01-31', datePrestation: '2025-06-15' }, mentionResiliation: mention,
      }, 'aperçu : totaux et mentions');
      assert.deepEqual(a.alertes.filter((x) => ['DEJA_FACTUREE', 'DATE_EFFET_FUTURE', 'RIEN_A_FACTURER'].includes(x.code)), [], 'aperçu : aucune alerte du lot');
      assert.deepEqual(a.contrat, { id: ct.id, libelle: ct.libelle, type: 'ABONNEMENT', client: { id: b.client.id, raisonSociale: b.client.raisonSociale } }, 'aperçu : contrat');
      assert.equal(a.ventilationTva.length, 1, 'aperçu : un taux');
      assert.deepEqual([a.ventilationTva[0].tauxTva, a.ventilationTva[0].totalHt, a.ventilationTva[0].totalTva], [20, 973.05, 194.61], 'aperçu : ventilation');
      assert.equal(a.lignes.length, 1);
      const [l] = a.lignes;
      assert.deepEqual(choisir(l, ['ligneId', 'designationContrat', 'designation', 'debut', 'fin', 'montantBaseHt', 'remiseHt', 'montantBrutHt', 'montantHt', 'tauxTva', 'totalTtc', 'aFacturer', 'sousLigne']), {
        ligneId: ct.lignes[0].id, designationContrat: designation, designation: designationLigne, debut: '2025-06-16', fin: '2027-01-31',
        montantBaseHt: 973.05, remiseHt: 0, montantBrutHt: 973.05, montantHt: 973.05, tauxTva: 20, totalTtc: 1167.66, aFacturer: true, sousLigne: null,
      }, 'aperçu : ligne');
      assert.equal(l.parts.length, 20, 'parts : juin et 19 mois entiers');
      assert.deepEqual(l.parts[0], { periodeDebut: '2025-06-01', debut: '2025-06-16', fin: '2025-06-30', netHt: 24.95, baseHt: 24.95, remiseHt: 0, deduitHt: 24.95 }, 'part de juin : dû jusqu’au terme moins le montant figé');
      assert.deepEqual(l.parts.at(-1), { periodeDebut: '2027-01-01', debut: '2027-01-01', fin: '2027-01-31', netHt: 49.9, baseHt: 49.9, remiseHt: 0, deduitHt: 0 }, 'dernière part : janvier 2027');
      await b.refuse(() => creer(ct.id, { totalHtAttendu: 973.06 }), 409, TEXTES.totalChange(euros(97305n), euros(97306n)), 'total HT différent de l’aperçu d’un centime');
      const creation = await ecriture(() => creer(ct.id, { totalHtAttendu: 973.05 }), 201, 'création de la facture de l’engagement restant');
      for (const t of ['Facture', 'FactureLigne', 'FactureVentilationTva', 'EngagementRestantFacture', 'JournalFacture']) assert.ok(creation.tables.includes(t), `table écrite : ${t} (${creation.tables.join(', ')})`);
      for (const t of ['EcheanceFacturee', 'ContratRecurrent', 'ContratRecurrentLigne', 'SequenceFacture']) assert.ok(!creation.tables.includes(t), `table non écrite : ${t}`);
      const f = creation.res.body;
      assert.deepEqual(choisir(f, ['type', 'statut', 'numero', 'origine', 'contratRecurrentId', 'engagementRestant', 'echeanceDebut', 'totalHt', 'totalTva', 'totalTtc']),
        { type: 'FACTURE', statut: 'BROUILLON', numero: null, origine: 'CONTRAT_RECURRENT', contratRecurrentId: ct.id, engagementRestant: true, echeanceDebut: null, totalHt: 973.05, totalTva: 194.61, totalTtc: 1167.66 }, 'réponse de la création');
      assert.equal(f.engagementsRestants.length, 1, 'réponse : le registre');
      assert.deepEqual(choisir(await factureEnBase(f.id), ['statut', 'numero', 'echeanceDebut', 'periodeDebut', 'periodeFin', 'datePrestation', 'dateEmission', 'dateEcheance', 'totalHt', 'totalTva', 'totalTtc', 'engagementRestant', 'mentionEngagementRestant', 'creeParType']), {
        statut: 'BROUILLON', numero: null, echeanceDebut: null, periodeDebut: '2025-06-16', periodeFin: '2027-01-31', datePrestation: '2025-06-15', dateEmission: b.jour, dateEcheance: b.jour,
        totalHt: '973.05', totalTva: '194.61', totalTtc: '1167.66', engagementRestant: true, mentionEngagementRestant: mention, creeParType: 'SUPERADMIN',
      }, 'facture en base');
      const [lf] = await lignesFacture(f.id);
      assert.deepEqual(choisir(lf, ['ordre', 'designation', 'nature', 'quantite', 'prixUnitaireHt', 'tauxTva', 'totalHt', 'totalTtc', 'unite']),
        { ordre: 0, designation: designationLigne, nature: 'PRESTATION', quantite: '1.000', prixUnitaireHt: '973.05', tauxTva: '20.00', totalHt: '973.05', totalTtc: '1167.66', unite: UNITE_LIGNE_ECHEANCE }, 'ligne en base');
      assert.deepEqual(await b.ventilation(f.id), [{ tauxTva: '20.00', totalHt: '973.05', totalTva: '194.61', totalTtc: '1167.66' }], 'ventilation en base');
      const [r] = await registre(f.id);
      assert.deepEqual({ ...r, id: undefined }, {
        id: undefined, factureLigneId: lf.id, contratRecurrentId: ct.id, contratRecurrentLigneId: ct.lignes[0].id, debut: '2025-06-16', fin: '2027-01-31',
        montantBaseHt: '973.05', remiseHt: '0.00', montantBrutHt: '973.05', montantHt: '973.05', quantite: '1.000', unite: null, prixUnitaireHt: '49.90', periodePrix: 'MOIS', createdById: b.secours.id,
      }, 'registre en base : une ligne, copies de la ligne du contrat');
      const journal = (await b.journalEnBase(f.id)).filter((j) => j.action === 'CREATION_BROUILLON');
      assert.deepEqual(journal.map((j) => [j.detail, j.acteurId]), [[TEXTES.trace(ct.libelle, '31-01-2027', '15-06-2025', [`« ${designation} » du 16-06-2025 au 31-01-2027 : ${euros(97305n)} HT`]), b.secours.id]], 'journal de la création');
      e = await b.echeancier(ct.id);
      assert.deepEqual(e.engagementRestant, { terme: '2027-01-31', facture: { id: f.id, numero: null, statut: 'BROUILLON' } }, 'échéancier : facture vivante en brouillon');
      const apres = await apercuOk(ct.id);
      assert.deepEqual([apres.facture, apres.alertes.filter((x) => x.code === 'DEJA_FACTUREE').map((x) => x.message)], [{ id: f.id, numero: null, statut: 'BROUILLON' }, [TEXTES.dejaFacture]], 'aperçu : facture vivante, alerte DEJA_FACTUREE');
      await b.refuse(() => creer(ct.id, { totalHtAttendu: 973.05 }), 409, TEXTES.dejaFacture, 'seconde création');
      // Émission : numéro de l'année du jour (QF 12), option des débits copiée, aucune régularisation, écritures.
      const annee = Number(b.jour.slice(0, 4));
      assert.ok(annee > 2025, 'l’année d’émission suit celle de la date d’effet (2025)');
      await b.emise(f.id);
      const emise = await factureEnBase(f.id);
      assert.match(emise.numero, new RegExp(`${annee}-\\d{4}$`), 'numéro de la série de l’année d’émission');
      assert.deepEqual([emise.statut, emise.optionDebitsEmission, emise.mentionRegularisation, emise.periodeDebut, emise.periodeFin, emise.datePrestation, emise.mentionEngagementRestant], ['EMISE', 'NON', null, '2025-06-16', '2027-01-31', '2025-06-15', mention], 'émise : mentions inchangées, sans régularisation');
      assert.deepEqual(await ecrituresParCompte(f.id), { 411000: '1167.66', 445710: '-194.61', 706000: '-973.05' }, 'écritures : client au débit, prestation et TVA au crédit');
      e = await b.echeancier(ct.id);
      assert.deepEqual(e.engagementRestant.facture, { id: f.id, numero: emise.numero, statut: 'EMISE' }, 'échéancier : facture émise nommée');
      // PDF : période, date de la prestation, mention, désignation ; ni « indemnité » ni « pénalité » dans les textes du lot (§ 2.3).
      const texte = await b.pdf(f.id);
      // La cellule de la désignation se replie : le texte extrait du PDF intercale quantité, prix et taux après sa première ligne ;
      // la désignation recopiée et la suite du texte du lot sont cherchées chacune.
      const suiteLigne = ': sommes dues au titre de la période d’engagement restant à courir du 16-06-2025 au 31-01-2027 (résiliation anticipée au 15-06-2025)';
      assert.equal(designationLigne, `${designation} ${suiteLigne}`, 'désignation : recopiée, puis le texte du lot');
      for (const t of ['Période couverte : du 16-06-2025 au 31-01-2027', 'Date de la prestation : 15-06-2025', aplatir(mention), 'TEST Abonnement E4a', suiteLigne, '1 période 973,05 € 20 % 973,05 €']) assert.ok(texte.includes(t), `PDF : « ${t} » absent de ${texte}`);
      assert.ok(!texte.includes('Régularisation de fin d’année'), 'PDF : aucune mention de régularisation');
      assert.ok(texte.includes('PU HT') && !texte.includes('PU HT net'), 'PDF : en-tête « PU HT » (aucune remise)');
      for (const t of [designationLigne, mention]) assert.ok(!/indemnit|pénalit|dédommag/i.test(t), `aucun mot proscrit (§ 2.3 de l’avis) : ${t}`);
      p.e4a = { contrat: ct, facture: emise, designation };
    });

    // QF 7, E10 : avoir partiel générique de 100,00 € HT à 20 % sur la facture unique de E4a : TVA 20,00 € ; reste 873,05 € HT et
    // 174,61 € de TVA (194,61 − 20,00). Admis : la facture unique ne porte aucune échéance, donc aucune part après l'effet à
    // créditer d'abord (QE de #1012). Ce cas ne sépare pas « TVA de l'avoir » et « TVA recalculée sur le reste » (174,61 € dans les
    // deux lectures) : il prouve que la route générique s'applique à la facture unique, sans blocage, et que son avoir porte la
    // marque de l'engagement restant sans sa mention, avec la période et la date de la prestation recopiées (AVO-2).
    test('QF 7, E10 : avoir partiel générique de 100,00 € HT sur la facture unique — TVA 20,00 €, reste 873,05 € HT et 174,61 € ; l’avoir porte la marque de l’engagement restant, sans la mention, période et date de la prestation recopiées', async () => {
      const { facture: f } = p.e4a;
      const avoir = await b.ok(b.avoirPartiel(f.id, [{ ordre: 0, designation: 'TEST geste sur l’engagement restant', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }]), 201);
      assert.deepEqual([avoir.totalHt, avoir.totalTva, avoir.totalTtc], [100, 20, 120], 'avoir partiel');
      const [enBase] = await avoirsDe(f.id);
      assert.deepEqual(choisir(enBase, ['estAvoirAnnulation', 'engagementRestant', 'mentionEngagementRestant', 'periodeDebut', 'periodeFin', 'datePrestation']),
        { estAvoirAnnulation: false, engagementRestant: true, mentionEngagementRestant: null, periodeDebut: '2025-06-16', periodeFin: '2027-01-31', datePrestation: '2025-06-15' }, 'avoir : marque sans mention, en-tête recopié');
      const reste = (await b.sql.query(`SELECT sum(CASE WHEN f."type" = 'AVOIR' THEN -v."totalHt" ELSE v."totalHt" END)::text AS ht, sum(CASE WHEN f."type" = 'AVOIR' THEN -v."totalTva" ELSE v."totalTva" END)::text AS tva
        FROM "FactureVentilationTva" v JOIN "Facture" f ON f."id" = v."factureId" WHERE f."id" = $1 OR f."factureOrigineId" = $1`, [f.id])).rows[0];
      assert.deepEqual([reste.ht, reste.tva], ['873.05', '174.61'], 'reste de la facture unique');
    });

    // QF 1 et 7, E4b : même contrat, juin facturé en entier (49,90 €) et émis avant la résiliation : il reste dû au titre de
    // l'engagement, sans avoir ni nouvelle facture (§ 2.1 de l'avis, P6) ; facture unique du 01-07-2025 (premier jour non facturé)
    // au 31-01-2027 : 19 × 49,90 = 948,10 € HT, TVA 189,62 €, TTC 1 137,72 €. Aucune période « facturée au-delà » (juin finit avant
    // le terme). Puis avoir total de la facture unique émise, nouvelle facture admise (index partiel) ; clôture refusée tant qu'un
    // brouillon est en cours, admise après son abandon (une facture émise puis annulée par son avoir suffit : N-4 de l'avis, choix
    // par défaut, à confirmer) ; lignes closes au terme. Écarte : juin recompté (973,05 €) ou crédité (avoir de 24,95 €) ; la période
    // commencée au lendemain de l'effet (16-06-2025) ; une seconde facture refusée après l'avoir total ; une clôture admise avec un
    // brouillon ; des lignes closes à la date d'effet.
    test('QF 1 et 7, E4b : juin facturé en entier avant la résiliation, gardé — 948,10 € HT, TVA 189,62 €, TTC 1 137,72 €, du 01-07-2025 ; aucune période au-delà ; avoir total puis nouvelle facture admise ; clôture refusée avec un brouillon, admise après son abandon, lignes closes au terme', async () => {
      const total = moisEntiers('49.90', '2025-07-01', 19);
      assert.deepEqual([total, exact.tva(total, '20')], [94810n, 18962n], 'témoin E4b');
      const ct = await contratE4('Abonnement E4b');
      const designation = ct.lignes[0].designation;
      await factureEmise(ct.id, '2025-06-01');
      const notee = await resilieE4(ct.id);
      assert.deepEqual(notee.avertissements, [TEXTES.avertissement('31-01-2027')], 'aucune période au-delà du terme : avertissement RC-1 c seul');
      const e = await b.echeancier(ct.id);
      assert.deepEqual([e.periodesFactureesAuDelaResiliation, e.ecartConcordance], [[], null], 'juin, facturé en entier, n’est pas à créditer (il finit avant le terme)');
      const a = await apercuOk(ct.id);
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc, a.mentions.periodeDebut, a.lignes[0].designation, a.lignes[0].parts.length, a.lignes[0].parts[0].periodeDebut],
        [948.1, 189.62, 1137.72, '2025-07-01', TEXTES.ligne(designation, '01-07-2025', '31-01-2027', '15-06-2025'), 19, '2025-07-01'], 'aperçu E4b');
      const f = await facturerEngagement(ct.id);
      assert.deepEqual(choisir(await factureEnBase(f.id), ['periodeDebut', 'periodeFin', 'datePrestation', 'totalHt', 'totalTva', 'totalTtc']),
        { periodeDebut: '2025-07-01', periodeFin: '2027-01-31', datePrestation: '2025-06-15', totalHt: '948.10', totalTva: '189.62', totalTtc: '1137.72' }, 'facture : date de la prestation avant la période');
      await b.emise(f.id);
      await b.ok(b.avoirTotal(f.id));
      assert.equal((await factureEnBase(f.id)).statut, 'ANNULEE', 'facture unique annulée par son avoir total');
      const [avoir] = await avoirsDe(f.id);
      assert.deepEqual([avoir.estAvoirAnnulation, avoir.engagementRestant, avoir.totalHt, avoir.mentionEngagementRestant], [true, true, '948.10', null], 'avoir total : marque de l’engagement restant');
      const relue = await apercuOk(ct.id);
      assert.deepEqual([relue.facture, relue.alertes.some((x) => x.code === 'DEJA_FACTUREE'), relue.totalHt], [null, false, 948.1], 'après l’avoir total : aucune facture vivante');
      const seconde = await facturerEngagement(ct.id);
      assert.equal(seconde.totalHt, 948.1, 'nouvelle facture admise après l’avoir total');
      await b.refuse(() => b.changerStatut(ct.id, 'TERMINE'), 409, TEXTES.clotureBrouillon, 'clôture avec un brouillon en cours');
      await b.ok(abandonner(seconde.id));
      const journal = (await b.journalEnBase(seconde.id)).filter((j) => j.action === 'ABANDON_BROUILLON');
      assert.deepEqual(journal.map((j) => j.detail), [TEXTES.abandon(ct.libelle, '01-07-2025', '31-01-2027', MOTIF_ABANDON)], 'journal de l’abandon : l’engagement restant nommé');
      await b.ok(b.changerStatut(ct.id, 'TERMINE'));
      assert.deepEqual((await lignesContrat(ct.id)).map((x) => x.dateFin), ['2027-01-31'], 'ligne close au terme, et non à la date d’effet');
    });

    // QF 1, E4c (« Aussi pendant une reconduction ») : 12 mois d'engagement à partir du 01-02-2024, reconduction tacite de 12 mois ;
    // effet le 15-06-2025, dans la première période reconduite (01-02-2025 → 31-01-2026) : terme le 31-01-2026. Juin raccourci
    // facturé ; facture unique : 24,95 € + 7 × 49,90 € = 374,25 € HT, TVA 74,85 €, TTC 449,10 €. Avertissement avec la partie de la
    // reconduction (RC-1 c, entre crochets). Écarte : le terme à la fin de l'engagement initial (31-01-2025, avant l'effet) ou à la
    // fin de la période suivante (31-01-2027 : 973,05 €) ; l'avertissement sans la partie de la reconduction.
    test('QF 1, E4c (reconduction) : terme le 31-01-2026, fin de la période reconduite qui contient l’effet — 374,25 € HT, TVA 74,85 €, TTC 449,10 € ; avertissement avec la partie de la reconduction', async () => {
      const total = ab('49.90', '2025-06-01', '2025-06-30').ht - ab('49.90', '2025-06-01', '2025-06-15').ht + moisEntiers('49.90', '2025-07-01', 7);
      assert.deepEqual([total, exact.tva(total, '20')], [37425n, 7485n], 'témoin E4c');
      const ct = await contratE4('Abonnement E4c', '49.90', { dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12 });
      const notee = await resilieE4(ct.id);
      assert.deepEqual([notee.avertissements, notee.resiliationTermeLe], [[TEXTES.avertissement('31-01-2026', true)], '2026-01-31T00:00:00.000Z'], 'terme et avertissement de la reconduction');
      await factureEmise(ct.id, '2025-06-01');
      const a = await apercuOk(ct.id);
      assert.deepEqual([a.terme, a.totalHt, a.totalTva, a.totalTtc, a.mentions], ['2026-01-31', 374.25, 74.85, 449.1, { periodeDebut: '2025-06-16', periodeFin: '2026-01-31', datePrestation: '2025-06-15' }], 'aperçu E4c');
      const f = await facturerEngagement(ct.id);
      assert.deepEqual([f.totalHt, f.totalTva, f.totalTtc], [374.25, 74.85, 449.1], 'facture E4c');
    });

    // QF 1, E4e (effet le jour de la reconduction ; N-6) : transposé de 2027-2029 à 2023-2025 (février 2024 de 29 jours, comme
    // février 2028) : 12 mois à partir du 01-02-2023, reconduction de 12 mois, effet le 01-02-2024 (premier jour de la période
    // reconduite) : terme le 31-01-2025. Février raccourci : 49,90 × 1/29 = 1,72 € ; part 48,18 € ; plus 11 × 49,90 € = 597,08 € HT,
    // TVA 119,42 €, TTC 716,50 €. Écarte : le terme à la fin de l'engagement (31-01-2024, veille de l'effet : rien à facturer) ;
    // février compté sur 28 jours ou aux jours de l'année.
    test('QF 1, E4e : effet le premier jour de la période reconduite (01-02-2024), terme le 31-01-2025 — 597,08 € HT, TVA 119,42 €, TTC 716,50 €', async () => {
      const fevrier = ab('49.90', '2024-02-01', '2024-02-29').ht - ab('49.90', '2024-02-01', '2024-02-01').ht;
      const total = fevrier + moisEntiers('49.90', '2024-03-01', 11);
      assert.deepEqual([ab('49.90', '2024-02-01', '2024-02-01').ht, fevrier, total, exact.tva(total, '20')], [172n, 4818n, 59708n, 11942n], 'témoin E4e');
      const ct = await contrat({ dateDebut: '01-02-2023', dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12, preavisMois: 0, lignes: [ligne('Abonnement E4e', '49.90', { dateDebut: '01-02-2023' })] });
      const notee = await resilie(ct.id, { dateDemande: '01-02-2024', dateEffet: '01-02-2024' });
      assert.deepEqual([notee.resiliationTermeLe, notee.avertissements], ['2025-01-31T00:00:00.000Z', [TEXTES.avertissement('31-01-2025', true)]], 'terme de la période reconduite');
      await factureEmise(ct.id, '2024-02-01');
      const a = await apercuOk(ct.id);
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc, a.lignes[0].parts[0].netHt, a.mentions.periodeDebut], [597.08, 119.42, 716.5, 48.18, '2024-02-02'], 'aperçu E4e');
    });

    // Terme dans la deuxième période reconduite, reconduction plus longue que l'engagement (audit des montants de #1016 ;
    // « Aussi pendant une reconduction » : « Le terme est la fin de la période, d'engagement ou reconduite, qui contient la date
    // d'effet ») : 12 mois d'engagement à partir du 01-02-2023 (fin le 31-01-2024), reconduction tacite de 24 mois : périodes
    // reconduites du 01-02-2024 au 31-01-2026, puis du 01-02-2026 au 31-01-2028 ; effet le 15-06-2026, dans la seconde : terme le
    // 31-01-2028. Juin 2026 raccourci facturé ; facture unique : 24,95 € + 19 × 49,90 € = 973,05 € HT, TVA 194,61 €, TTC
    // 1 167,66 €. Écarte : le terme de la seule première période reconduite (31-01-2026, avant l'effet : refus) ; des périodes
    // reconduites de la durée de l'engagement (terme le 31-01-2027 : 374,25 €).
    test('terme dans la deuxième période reconduite (reconduction de 24 mois après 12 mois d’engagement) : terme le 31-01-2028 — 973,05 € HT, TVA 194,61 €, TTC 1 167,66 €', async () => {
      const total = ab('49.90', '2026-06-01', '2026-06-30').ht - ab('49.90', '2026-06-01', '2026-06-15').ht + moisEntiers('49.90', '2026-07-01', 19);
      assert.deepEqual([total, exact.tva(total, '20')], [97305n, 19461n], 'témoin');
      const ct = await contrat({ dateDebut: '01-02-2023', dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 24, lignes: [ligne('Abonnement reconduit deux fois', '49.90', { dateDebut: '01-02-2023' })] });
      const notee = await resilie(ct.id, { dateDemande: '15-05-2026', dateEffet: '15-06-2026' });
      assert.deepEqual([notee.resiliationTermeLe, notee.avertissements.includes(TEXTES.avertissement('31-01-2028', true))], ['2028-01-31T00:00:00.000Z', true], 'terme de la deuxième période reconduite, avertissement de la reconduction');
      await factureEmise(ct.id, '2026-06-01');
      const a = await apercuOk(ct.id);
      assert.deepEqual([a.terme, a.totalHt, a.totalTva, a.totalTtc, a.mentions.periodeDebut, a.mentions.periodeFin], ['2028-01-31', 973.05, 194.61, 1167.66, '2026-06-16', '2028-01-31'], 'aperçu');
      const f = await facturerEngagement(ct.id);
      assert.deepEqual([f.totalHt, f.totalTva, f.totalTtc], [973.05, 194.61, 1167.66], 'facture');
    });

    // TVA par taux et ligne nulle (audit des montants de #1016 ; RC-2 d et e de l'avis : « Une somme négative ou nulle donne rien à
    // facturer pour cette ligne » ; « TVA : par taux, sur le HT du taux ») : abonnement mensuel à échoir de 12 mois à partir du
    // 01-01-2025 (terme le 31-12-2025), trois lignes à 20 % : A 49,91 €, B 19,91 €, C 0,00 € ; effet le 30-09-2025, dernier jour
    // d'une période (septembre, qui finit à l'effet, n'entre pas dans la facture unique et n'a pas à être facturée d'abord).
    // Facture unique d'octobre à décembre : A 149,73 €, B 59,73 €, C 0,00 € (rien à facturer pour elle, gardée au registre sans
    // ligne de facture) ; TVA du taux 209,46 × 20 % = 41,892 → 41,89 €, TTC 251,35 €. Écarte : la TVA comme somme des TVA de
    // ligne (29,946 → 29,95 € et 11,946 → 11,95 € : 41,90 €) ; une ligne à 0,00 € sur la facture.
    test('TVA par taux sur deux lignes au même taux (41,89 €, et non 41,90 €) et ligne nulle sans ligne de facture ; effet le dernier jour d’une période', async () => {
      const ha = moisEntiers('49.91', '2025-10-01', 3);
      const hb = moisEntiers('19.91', '2025-10-01', 3);
      assert.deepEqual([ha, hb, exact.tva(ha + hb, '20'), exact.tva(ha, '20') + exact.tva(hb, '20')], [14973n, 5973n, 4189n, 4190n], 'témoin : TVA du taux, et somme des TVA de ligne écartée');
      const [da, db, dc] = ['A', 'B', 'C'].map((x) => `TEST TVA du taux ${x} ${b.suffixe()}`);
      const ct = await contrat({ dateDebut: '01-01-2025', dureeEngagementMois: 12, preavisMois: 0, lignes: [
        b.ligne({ designation: da, prixUnitaireHt: '49.91', dateDebut: '01-01-2025' }), b.ligne({ designation: db, prixUnitaireHt: '19.91', dateDebut: '01-01-2025' }),
        b.ligne({ designation: dc, prixUnitaireHt: '0', dateDebut: '01-01-2025' }),
      ] });
      const notee = await resilie(ct.id, { dateDemande: '15-08-2025', dateEffet: '30-09-2025' });
      assert.equal(notee.resiliationTermeLe, '2025-12-31T00:00:00.000Z', 'terme : fin de l’engagement');
      const a = await apercuOk(ct.id);
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc, a.mentions.periodeDebut, a.mentions.periodeFin], [209.46, 41.89, 251.35, '2025-10-01', '2025-12-31'], 'aperçu : TVA du taux');
      assert.deepEqual(a.lignes.map((x) => [x.montantBrutHt, x.montantHt, x.aFacturer, x.totalTtc]), [[149.73, 149.73, true, 179.68], [59.73, 59.73, true, 71.68], [0, 0, false, 0]], 'aperçu : lignes, la ligne nulle sans rien à facturer');
      assert.deepEqual(a.ventilationTva.map((v) => [v.tauxTva, v.totalHt, v.totalTva]), [[20, 209.46, 41.89]], 'aperçu : ventilation par taux');
      const f = await facturerEngagement(ct.id);
      assert.deepEqual(choisir(await factureEnBase(f.id), ['totalHt', 'totalTva', 'totalTtc', 'periodeDebut', 'periodeFin']), { totalHt: '209.46', totalTva: '41.89', totalTtc: '251.35', periodeDebut: '2025-10-01', periodeFin: '2025-12-31' }, 'facture : TVA du taux');
      const lignes = await lignesFacture(f.id);
      assert.deepEqual(lignes.map((x) => [x.designation, x.totalHt, x.totalTtc]), [[TEXTES.ligne(da, '01-10-2025', '31-12-2025', '30-09-2025'), '149.73', '179.68'], [TEXTES.ligne(db, '01-10-2025', '31-12-2025', '30-09-2025'), '59.73', '71.68']], 'deux lignes de facture, aucune pour la ligne nulle');
      assert.deepEqual((await registre(f.id)).map((r) => [r.factureLigneId, r.montantBrutHt, r.montantHt]), [[lignes[0].id, '149.73', '149.73'], [lignes[1].id, '59.73', '59.73'], [null, '0.00', '0.00']], 'registre : la ligne nulle gardée, sans ligne de facture');
    });

    // QF 2, E5 (demi-centime) : 49,99 € HT par mois, dates de E4a. Juin raccourci : 49,99 × 15/30 = 24,995 → 25,00 € ; part de la
    // facture unique 49,99 − 25,00 = 24,99 €, et non la part non couverte arrondie seule (24,995 → 25,00 €, un centime de trop) ;
    // total 24,99 + 19 × 49,99 = 974,80 € HT, TVA 194,96 €, TTC 1 169,76 €. Écarte : la part arrondie seule (974,81 €) ; un calcul
    // d'un seul tenant (49,99 × 19,5 = 974,805 → 974,81 €).
    test('QF 2, E5 (demi-centime) : part de juin 24,99 € (et non 25,00 €) — 974,80 € HT, TVA 194,96 €, TTC 1 169,76 €', async () => {
      const raccourcie = ab('49.99', '2025-06-01', '2025-06-15').ht;
      const part = ab('49.99', '2025-06-01', '2025-06-30').ht - raccourcie;
      const total = part + moisEntiers('49.99', '2025-07-01', 19);
      assert.deepEqual([raccourcie, part, total, exact.tva(total, '20')], [2500n, 2499n, 97480n, 19496n], 'témoin E5');
      assert.equal(ab('49.99', '2025-06-16', '2025-06-30').ht, 2500n, 'lecture écartée : part non couverte arrondie seule, 25,00 €');
      assert.equal(exact.arrondi(4999n * 195n, 10n), 97481n, 'lecture écartée : d’un seul tenant, 974,81 €');
      const ct = await contratE4('Abonnement E5', '49.99');
      await resilieE4(ct.id);
      const fJuin = await factureEmise(ct.id, '2025-06-01');
      assert.equal(fJuin.totalHt, '25.00', 'juin raccourci : 25,00 €');
      const a = await apercuOk(ct.id);
      assert.deepEqual([a.lignes[0].parts[0].netHt, a.totalHt, a.totalTva, a.totalTtc], [24.99, 974.8, 194.96, 1169.76], 'aperçu E5');
      const f = await facturerEngagement(ct.id);
      assert.deepEqual(choisir(await factureEnBase(f.id), ['totalHt', 'totalTva', 'totalTtc']), { totalHt: '974.80', totalTva: '194.96', totalTtc: '1169.76' }, 'facture E5');
      assert.deepEqual((await registre(f.id)).map((r) => [r.montantBaseHt, r.remiseHt, r.montantBrutHt, r.montantHt]), [['974.80', '0.00', '974.80', '974.80']], 'registre E5');
    });

    // QF 3, E6a (remise annuelle à échoir ; « Oui, au même taux », réponse de Nelson du 23-12-2026) : abonnement annuel, remise de
    // 8 %, 87,37 € HT par mois, 36 mois à partir du 15-03-2023 (terme le 14-03-2026, qui coupe 2026), 2024 facturée en entier et
    // émise ; résiliation à effet du 23-06-2024. Facture unique : 2025, 87,37 × 12 × 0,92 = 964,5648 → 964,56 € ; 2026, du 01-01
    // au 14-03, F = 2 + 14/31 : 197,06 € ; net 1 161,62 €, base 1 262,64 €, remise 101,02 € ; TVA 232,32 €, TTC 1 393,94 € ;
    // sous-ligne « Prix de base 1 262,64 € HT · Remise pour paiement d’avance 101,02 € HT · Prix net 1 161,62 € HT » à l'aperçu, au
    // PDF et dans le modèle canonique (BT-147, BT-148), depuis le registre (RC-3). Écarte : la remise retirée (1 262,64 € HT) ; la
    // remise appliquée au total arrondi une fois (1 262,64 × 0,92 = 1 161,63 €) ; 2026 aux jours de l'année ; une facture sans la
    // remise imprimée ; 2024, facturée en entier, recomptée ou créditée.
    test('QF 3, E6a (remise annuelle, terme qui coupe l’année) : net 1 161,62 €, base 1 262,64 €, remise 101,02 €, TVA 232,32 €, TTC 1 393,94 € ; sous-ligne imprimée à l’aperçu, au PDF et au modèle canonique ; 2024 facturée en entier gardée', async () => {
      const an2025 = ab('87.37', '2025-01-01', '2025-12-31', '8');
      const an2026 = ab('87.37', '2026-01-01', '2026-03-14', '8');
      assert.deepEqual([an2025.ht, an2026.ht, an2025.ht + an2026.ht, an2025.base + an2026.base, exact.tva(an2025.ht + an2026.ht, '20')], [96456n, 19706n, 116162n, 126264n, 23232n], 'témoin E6a');
      assert.equal(exact.arrondi((an2025.base + an2026.base) * 92n, 100n), 116163n, 'lecture écartée : remise sur le total, 1 161,63 €');
      const designation = `TEST Annuel E6a ${b.suffixe()}`;
      const ct = await contrat({ dateDebut: '15-03-2023', periodiciteFacturationMois: 12, tauxRemise: '8', lignes: [b.ligne({ designation, prixUnitaireHt: '87.37', dateDebut: '15-03-2023' })] });
      await factureEmise(ct.id, '2024-01-01');
      const notee = await resilie(ct.id, { dateDemande: '23-05-2024', dateEffet: '23-06-2024' });
      assert.deepEqual(notee.avertissements, [TEXTES.avertissement('14-03-2026')], '2024 finit avant le terme : rien à créditer');
      const a = await apercuOk(ct.id);
      const sousLigne = TEXTES.sousLigne(126264n, 10102n, 116162n);
      assert.deepEqual(choisir(a.lignes[0], ['debut', 'fin', 'montantBaseHt', 'remiseHt', 'montantBrutHt', 'montantHt', 'sousLigne']),
        { debut: '2025-01-01', fin: '2026-03-14', montantBaseHt: 1262.64, remiseHt: 101.02, montantBrutHt: 1161.62, montantHt: 1161.62, sousLigne }, 'aperçu E6a : ligne');
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc, a.lignes[0].parts.map((x) => [x.periodeDebut, x.netHt, x.baseHt, x.remiseHt])], [1161.62, 232.32, 1393.94, [['2025-01-01', 964.56, 1048.44, 83.88], ['2026-01-01', 197.06, 214.2, 17.14]]], 'aperçu E6a : totaux et parts');
      const f = await facturerEngagement(ct.id);
      assert.deepEqual((await registre(f.id)).map((r) => [r.debut, r.fin, r.montantBaseHt, r.remiseHt, r.montantBrutHt, r.montantHt]), [['2025-01-01', '2026-03-14', '1262.64', '101.02', '1161.62', '1161.62']], 'registre E6a');
      await b.emise(f.id);
      const texte = await b.pdf(f.id);
      assert.ok(texte.includes(aplatir(sousLigne)), `PDF : sous-ligne de la remise (${sousLigne}) absente de ${texte}`);
      assert.ok(texte.includes('PU HT net'), 'PDF : en-tête « PU HT net » d’une ligne remisée');
      const { lireModeleCanonique } = await import('../dist/src/domaines/factures/modeleCanonique.js');
      const modele = await lireModeleCanonique(b.prisma, f.id);
      assert.deepEqual(modele.lignes.map((x) => [x.montantNet, x.remisePrix, x.prixBrut, x.periode]), [[1161.62, 101.02, 1262.64, { debut: '2025-01-01', fin: '2026-03-14' }]], 'modèle canonique : remise, prix brut et période de la ligne, depuis le registre');
      assert.deepEqual([modele.livraison.datePrestation, modele.livraison.periode], ['2024-06-23', { debut: '2025-01-01', fin: '2026-03-14' }], 'modèle canonique : date de la prestation (BT-72) = date d’effet, période (BG-14)');
      p.e6a = { contrat: ct, designation };
    });

    // QF 3, E6b : même contrat, 2024 facturée raccourcie à la date d'effet après la résiliation (463,53 €, base 503,83 €) : facture
    // unique 2024 (964,56 − 463,53 = 501,03 €) + 2025 + 2026 ; net 1 662,65 €, base 1 807,25 €, remise 144,60 € ; TVA 332,53 €, TTC
    // 1 995,18 €. Écarte : la part de 2024 omise (RC-2 b, 1 161,62 € : 501,03 € perdus) ; la part de 2024 recalculée sans déduire le
    // montant figé (964,56 €) ; la part arrondie seule (87,37 × (6 + 7/30 + … ) × 0,92 recalculée d'un tenant).
    test('QF 3, E6b : 2024 facturée raccourcie à l’effet (463,53 €) — part de 2024 501,03 € ; net 1 662,65 €, base 1 807,25 €, remise 144,60 €, TVA 332,53 €, TTC 1 995,18 €', async () => {
      const an2024 = ab('87.37', '2024-01-01', '2024-12-31', '8');
      const court = ab('87.37', '2024-01-01', '2024-06-23', '8');
      const an2025 = ab('87.37', '2025-01-01', '2025-12-31', '8');
      const an2026 = ab('87.37', '2026-01-01', '2026-03-14', '8');
      const net = an2024.ht - court.ht + an2025.ht + an2026.ht;
      const base = an2024.base - court.base + an2025.base + an2026.base;
      assert.deepEqual([court.ht, court.base, an2024.ht - court.ht, net, base, base - net, exact.tva(net, '20')], [46353n, 50383n, 50103n, 166265n, 180725n, 14460n, 33253n], 'témoin E6b');
      const designation = `TEST Annuel E6b ${b.suffixe()}`;
      const ct = await contrat({ dateDebut: '15-03-2023', periodiciteFacturationMois: 12, tauxRemise: '8', lignes: [b.ligne({ designation, prixUnitaireHt: '87.37', dateDebut: '15-03-2023' })] });
      await resilie(ct.id, { dateDemande: '23-05-2024', dateEffet: '23-06-2024' });
      const f2024 = await factureEmise(ct.id, '2024-01-01');
      assert.equal(f2024.totalHt, '463.53', '2024 raccourcie');
      const a = await apercuOk(ct.id);
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc, a.lignes[0].montantBaseHt, a.lignes[0].remiseHt, a.lignes[0].debut, a.lignes[0].parts[0]],
        [1662.65, 332.53, 1995.18, 1807.25, 144.6, '2024-06-24', { periodeDebut: '2024-01-01', debut: '2024-06-24', fin: '2024-12-31', netHt: 501.03, baseHt: n(an2024.base - court.base), remiseHt: n(an2024.base - court.base - 50103n), deduitHt: 463.53 }], 'aperçu E6b');
      assert.equal(a.lignes[0].sousLigne, TEXTES.sousLigne(180725n, 14460n, 166265n), 'sous-ligne E6b');
    });

    // QF 4, E7a (maintenance au prix annuel facturée par mois, terme échu ; transposé de 2027-2029 à 2023-2025) : 1 000,00 € HT par
    // an, 36 mois à partir du 01-01-2023 (terme le 31-12-2025), effet le 10-12-2024. Janvier à novembre 2024 facturés (11 × 83,33 €),
    // décembre raccourci (1 000/12 × 10/31 = 26,88 €). Facture unique : décembre 83,37 € (régularisation sous le terme) − 26,88 € =
    // 56,49 € ; plus 2025, 1 000,00 € ; 1 056,49 € HT, TVA 211,30 €, TTC 1 267,79 €. Total de 2024 (factures et part) : 1 000,00 €,
    // le prix annuel exact. Écarte : décembre au prorata sous le terme aussi (83,33 − 26,88 = 56,45 € : 2024 à 999,96 €) ; la
    // régularisation déduite au lieu du montant figé ; 2025 à 12 × 83,33 € (999,96 €).
    test('QF 4, E7a (régularisation) : décembre 56,49 € + 2025 1 000,00 € = 1 056,49 € HT, TVA 211,30 €, TTC 1 267,79 € ; 2024 totalise le prix annuel exact (1 000,00 €)', async () => {
      const mensuel = exact.partAnnuelle({ prix: '1000', debut: '2024-01-01', fin: '2024-01-31' });
      const regul = exact.prixAnnuel({ prix: '1000' }) - 11n * mensuel;
      const court = exact.partAnnuelle({ prix: '1000', debut: '2024-12-01', fin: '2024-12-10' });
      const total = regul - court + 100000n;
      assert.deepEqual([mensuel, regul, court, regul - court, total, exact.tva(total, '20')], [8333n, 8337n, 2688n, 5649n, 105649n, 21130n], 'témoin E7a');
      const designation = `TEST Maintenance E7a ${b.suffixe()}`;
      const ct = await contrat({ type: 'MAINTENANCE', dateDebut: '01-01-2023', terme: 'ECHU', lignes: [b.ligne({ designation, prixUnitaireHt: '1000', periodePrix: 'AN', dateDebut: '01-01-2023' })] });
      await resilie(ct.id, { dateDemande: '10-11-2024', dateEffet: '10-12-2024' });
      for (let mois = 1; mois <= 12; mois += 1) await b.facturer(ct.id, `2024-${String(mois).padStart(2, '0')}-01`);
      assert.equal(await b.sommeFigee(ct.id, 2024), '943.51', 'janvier à novembre (916,63 €) et décembre raccourci (26,88 €)');
      const a = await apercuOk(ct.id);
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc, a.lignes[0].parts.length, a.lignes[0].parts[0], a.lignes[0].parts.at(-1).netHt],
        [1056.49, 211.3, 1267.79, 13, { periodeDebut: '2024-12-01', debut: '2024-12-11', fin: '2024-12-31', netHt: 56.49, baseHt: 56.49, remiseHt: 0, deduitHt: 26.88 }, 83.37], 'aperçu E7a');
      assert.equal(c(await b.sommeFigee(ct.id, 2024)) + c(a.lignes[0].parts[0].netHt), 100000n, '2024 : factures et part de la facture unique = 1 000,00 €');
    });

    // QF 4, E7b : même contrat, effet le 10-08-2024 : août 83,33 − 26,88 = 56,45 € ; septembre à novembre 3 × 83,33 € ; décembre
    // 83,37 € (régularisation) ; 2025 1 000,00 € ; 1 389,81 € HT, TVA 277,96 €, TTC 1 667,77 €. Écarte : décembre à 83,33 €
    // (1 389,77 €) ; août recompté en entier (1 416,69 €).
    test('QF 4, E7b : effet le 10-08-2024 — 56,45 + 3 × 83,33 + 83,37 + 1 000,00 = 1 389,81 € HT, TVA 277,96 €, TTC 1 667,77 €', async () => {
      const court = exact.partAnnuelle({ prix: '1000', debut: '2024-08-01', fin: '2024-08-10' });
      const total = (8333n - court) + 3n * 8333n + 8337n + 100000n;
      assert.deepEqual([court, total, exact.tva(total, '20')], [2688n, 138981n, 27796n], 'témoin E7b');
      const ct = await contrat({ type: 'MAINTENANCE', dateDebut: '01-01-2023', terme: 'ECHU', lignes: [ligne('Maintenance E7b', '1000', { periodePrix: 'AN', dateDebut: '01-01-2023' })] });
      await resilie(ct.id, { dateDemande: '10-07-2024', dateEffet: '10-08-2024' });
      await b.facturer(ct.id, '2024-08-01');
      const a = await apercuOk(ct.id);
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc, a.lignes[0].parts.slice(0, 5).map((x) => x.netHt)], [1389.81, 277.96, 1667.77, [56.45, 83.33, 83.33, 83.33, 83.37]], 'aperçu E7b');
    });

    // QF 4, E7neg (RC-2 d) : 12,06 € HT par an facturés par mois (échu), 36 mois à partir du 01-01-2022 (terme le 31-12-2024 ;
    // transposé de 2026-2028), effet le 30-12-2024 ; décembre raccourci 12,06/12 × 30/31 = 0,97 € ; sous le terme, décembre porte
    // la régularisation 12,06 − 11 × 1,01 = 0,95 € ; ligne −0,02 € : rien à facturer pour la ligne, aucun refus ni ligne négative ;
    // aperçu à 0,00 € (RIEN_A_FACTURER), ligne gardée avec son montant brut ; création 409 ; clôture admise sans facture, ligne
    // close au terme. Avec une seconde ligne de 1 200,00 € par an (décembre : 100,00 € − 96,77 € = 3,23 €) : facture de la seule
    // seconde ligne, 3,23 € HT, TVA 0,65 € ; registre des deux lignes (brut −0,02 € gardé, sans ligne de facture). Terme au
    // 31-12-2025 (48 mois) : la première ligne compense, −0,02 + 12,06 = 12,04 €. Écarte : un refus ou une ligne négative
    // (impasse de clôture) ; un négatif ramené à zéro période par période (12,06 € au lieu de 12,04 €) ; la ligne négative
    // déduite de la seconde (3,21 €) ; une facture à 0,00 €.
    test('QF 4, E7neg : ligne à −0,02 € — rien à facturer pour la ligne (aperçu 0,00 €, RIEN_A_FACTURER, création 409, clôture admise) ; avec une seconde ligne, facture de la seule seconde (3,23 € HT, TVA 0,65 €), brut −0,02 € au registre ; terme un an plus tard : 12,04 €', async () => {
      const mensuel = exact.partAnnuelle({ prix: '12.06', debut: '2024-01-01', fin: '2024-01-31' });
      const regul = exact.prixAnnuel({ prix: '12.06' }) - 11n * mensuel;
      const court = exact.partAnnuelle({ prix: '12.06', debut: '2024-12-01', fin: '2024-12-30' });
      assert.deepEqual([mensuel, regul, court, regul - court], [101n, 95n, 97n, -2n], 'témoin E7neg');
      const court2 = exact.partAnnuelle({ prix: '1200', debut: '2024-12-01', fin: '2024-12-30' });
      assert.deepEqual([court2, 10000n - court2, exact.tva(10000n - court2, '20')], [9677n, 323n, 65n], 'témoin de la seconde ligne');
      const maintenance = (lignes, extra = {}) => contrat({ type: 'MAINTENANCE', dateDebut: '01-01-2022', terme: 'ECHU', preavisMois: 0, lignes, ...extra });
      const l1 = (nom) => ligne(nom, '12.06', { periodePrix: 'AN', dateDebut: '01-01-2022' });
      // Ligne seule.
      const ct = await maintenance([l1('E7neg seule')]);
      const notee = await resilie(ct.id, { dateDemande: '30-12-2024', dateEffet: '30-12-2024' });
      assert.equal(notee.resiliationTermeLe, '2024-12-31T00:00:00.000Z');
      await b.facturer(ct.id, '2024-12-01');
      const a = await apercuOk(ct.id);
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc, a.mentions.periodeDebut, a.mentions.periodeFin, a.alertes.filter((x) => x.code === 'RIEN_A_FACTURER').map((x) => x.message)], [0, 0, 0, null, null, [TEXTES.rien]], 'aperçu à 0,00 €, rien à facturer');
      assert.deepEqual(choisir(a.lignes[0], ['montantBrutHt', 'montantHt', 'aFacturer', 'designation', 'sousLigne', 'totalTtc']), { montantBrutHt: -0.02, montantHt: 0, aFacturer: false, designation: null, sousLigne: null, totalTtc: 0 }, 'ligne gardée avec son montant brut, sans rien à facturer');
      await b.refuse(() => creer(ct.id, { totalHtAttendu: 0 }), 409, TEXTES.rien, 'création : rien à facturer');
      await b.ok(b.changerStatut(ct.id, 'TERMINE'));
      assert.deepEqual((await lignesContrat(ct.id)).map((x) => x.dateFin), ['2024-12-31'], 'clôture sans facture, ligne close au terme');
      // Avec une seconde ligne positive.
      const designation2 = `TEST E7neg seconde ${b.suffixe()}`;
      const deux = await maintenance([l1('E7neg première'), b.ligne({ designation: designation2, prixUnitaireHt: '1200', periodePrix: 'AN', dateDebut: '01-01-2022' })]);
      await resilie(deux.id, { dateDemande: '30-12-2024', dateEffet: '30-12-2024' });
      await b.facturer(deux.id, '2024-12-01');
      const a2 = await apercuOk(deux.id);
      assert.deepEqual([a2.totalHt, a2.totalTva, a2.totalTtc, a2.lignes.map((x) => [x.montantBrutHt, x.montantHt, x.aFacturer])], [3.23, 0.65, 3.88, [[-0.02, 0, false], [3.23, 3.23, true]]], 'aperçu : seule la seconde ligne est facturée');
      const f = await facturerEngagement(deux.id);
      const lignes = await lignesFacture(f.id);
      assert.deepEqual(lignes.map((x) => [x.designation, x.prixUnitaireHt, x.totalHt]), [[TEXTES.ligne(designation2, '31-12-2024', '31-12-2024', '30-12-2024'), '3.23', '3.23']], 'facture de la seule seconde ligne');
      assert.deepEqual((await registre(f.id)).map((r) => [r.factureLigneId, r.montantBaseHt, r.remiseHt, r.montantBrutHt, r.montantHt]), [[null, '-0.02', '0.00', '-0.02', '0.00'], [lignes[0].id, '3.23', '0.00', '3.23', '3.23']], 'registre : la ligne négative gardée, sans ligne de facture');
      const [creation] = (await b.journalEnBase(f.id)).filter((j) => j.action === 'CREATION_BROUILLON');
      assert.ok(creation.detail.includes(`montant brut ${euros(-2n)} HT, rien à facturer pour cette ligne`), `journal : montant brut de la ligne négative (${creation.detail})`);
      // Terme un an plus tard (48 mois) : la ligne compense.
      const longue = await maintenance([l1('E7neg compensée')], { dureeEngagementMois: 48 });
      await resilie(longue.id, { dateDemande: '30-12-2024', dateEffet: '30-12-2024' });
      await b.facturer(longue.id, '2024-12-01');
      const a3 = await apercuOk(longue.id);
      assert.deepEqual([a3.terme, a3.totalHt, a3.lignes[0].montantBrutHt, a3.lignes[0].parts[0].netHt], ['2025-12-31', 12.04, 12.04, -0.02], 'terme au 31-12-2025 : −0,02 + 12,06 = 12,04 €');
    });

    // QF 5, E8a (deux taux ; transposé de 2027-2028 à 2025-2026) : trimestriel à échoir, remise de 4 % ; A 119,99 € HT par mois à
    // 20 %, B 29,99 € à 10 % ; 24 mois à partir du 01-01-2025 ; T2 2025 facturé en entier et émis ; effet le 15-05-2025 : six
    // trimestres (T3 2025 à T4 2026). A : 119,99 × 3 × 0,96 = 345,5712 → 345,57 € × 6 = 2 073,42 € (et non 2 073,43 € d'un seul
    // tenant), base 2 159,82 €, remise 86,40 € ; B : 86,37 € × 6 = 518,22 €, base 539,82 €, remise 21,60 € ; TVA 414,68 € + 51,82 €
    // = 466,50 € ; TTC 3 058,14 €. Écarte : un arrondi d'un seul tenant par ligne (2 073,43 €) ; la TVA au taux unique ; T2, facturé
    // en entier, recompté.
    test('QF 5, E8a (deux taux) : A 2 073,42 € (et non 2 073,43 €) à 20 %, B 518,22 € à 10 % ; TVA 414,68 € + 51,82 € = 466,50 € ; TTC 3 058,14 € ; remises 86,40 € et 21,60 €', async () => {
      const trimA = ab('119.99', '2025-07-01', '2025-09-30', '4');
      const trimB = ab('29.99', '2025-07-01', '2025-09-30', '4');
      assert.deepEqual([trimA.ht, trimB.ht, 6n * trimA.ht, 6n * trimB.ht, exact.tva(6n * trimA.ht, '20'), exact.tva(6n * trimB.ht, '10')], [34557n, 8637n, 207342n, 51822n, 41468n, 5182n], 'témoin E8a');
      assert.equal(exact.arrondi(11999n * 18n * 96n, 100n), 207343n, 'lecture écartée : d’un seul tenant, 2 073,43 €');
      const ct = await contrat({ dateDebut: '01-01-2025', dureeEngagementMois: 24, periodiciteFacturationMois: 3, tauxRemise: '4', lignes: [ligne('E8a A', '119.99'), ligne('E8a B', '29.99', { tauxTva: '10' })] });
      await factureEmise(ct.id, '2025-04-01');
      await resilie(ct.id, { dateDemande: '15-04-2025', dateEffet: '15-05-2025' });
      const a = await apercuOk(ct.id);
      assert.deepEqual(a.lignes.map((x) => [x.tauxTva, x.debut, x.fin, x.montantBaseHt, x.remiseHt, x.montantHt, x.parts.length]), [[20, '2025-07-01', '2026-12-31', 2159.82, 86.4, 2073.42, 6], [10, '2025-07-01', '2026-12-31', 539.82, 21.6, 518.22, 6]], 'aperçu E8a : lignes');
      assert.deepEqual([a.totalHt, a.totalTva, a.totalTtc], [2591.64, 466.5, 3058.14], 'aperçu E8a : totaux');
      assert.deepEqual(a.ventilationTva.map((v) => [v.tauxTva, v.totalHt, v.totalTva]).sort((x, y) => x[0] - y[0]), [[10, 518.22, 51.82], [20, 2073.42, 414.68]], 'aperçu E8a : TVA par taux');
      const f = await facturerEngagement(ct.id);
      assert.deepEqual((await lignesFacture(f.id)).map((x) => [x.tauxTva, x.totalHt]), [['20.00', '2073.42'], ['10.00', '518.22']], 'facture E8a : une ligne par ligne du contrat, au taux de la ligne');
      assert.deepEqual(await b.ventilation(f.id), [{ tauxTva: '10.00', totalHt: '518.22', totalTva: '51.82', totalTtc: '570.04' }, { tauxTva: '20.00', totalHt: '2073.42', totalTva: '414.68', totalTtc: '2488.10' }], 'ventilation E8a');
    });

    // QF 5, E8b : même contrat, T2 facturé raccourci à l'effet (A 170,93 €, B 42,72 €) : A 345,57 − 170,93 = 174,64 € + 2 073,42 € =
    // 2 248,06 € ; B 86,37 − 42,72 = 43,65 € + 518,22 € = 561,87 € ; TVA 449,61 € + 56,19 € = 505,80 € ; TTC 3 315,73 €. Écarte : la
    // part de T2 omise (E8a) ; la TVA arrondie sur le total des deux taux (505,79 €).
    test('QF 5, E8b : T2 facturé raccourci (170,93 € et 42,72 €) — A 2 248,06 €, B 561,87 € ; TVA 449,61 € + 56,19 € = 505,80 € ; TTC 3 315,73 €', async () => {
      const t2A = ab('119.99', '2025-04-01', '2025-05-15', '4');
      const t2B = ab('29.99', '2025-04-01', '2025-05-15', '4');
      const netA = 34557n - t2A.ht + 207342n;
      const netB = 8637n - t2B.ht + 51822n;
      assert.deepEqual([t2A.ht, t2B.ht, netA, netB, exact.tva(netA, '20') + exact.tva(netB, '10')], [17093n, 4272n, 224806n, 56187n, 50580n], 'témoin E8b');
      const ct = await contrat({ dateDebut: '01-01-2025', dureeEngagementMois: 24, periodiciteFacturationMois: 3, tauxRemise: '4', lignes: [ligne('E8b A', '119.99'), ligne('E8b B', '29.99', { tauxTva: '10' })] });
      await resilie(ct.id, { dateDemande: '15-04-2025', dateEffet: '15-05-2025' });
      await factureEmise(ct.id, '2025-04-01');
      const a = await apercuOk(ct.id);
      assert.deepEqual([a.lignes.map((x) => x.montantHt), a.totalTva, a.totalTtc, a.ventilationTva.map((v) => [v.tauxTva, v.totalTva]).sort((x, y) => x[0] - y[0])], [[2248.06, 561.87], 505.8, 3315.73, [[10, 56.19], [20, 449.61]]], 'aperçu E8b');
    });

    // QF 6, E9 (#1012 avec la borne du terme ; § 2.6 de l'avis) : annuel, remise de 8 %, 87,37 € par mois, 12 mois à partir du
    // 15-03-2023 avec reconduction de 12 mois ; 2024 facturée (964,56 €, TVA 192,91 €) et émise ; résiliation à effet du
    // 10-02-2024 jusqu'au terme (14-03-2024, fin de l'engagement). Facture unique : rien à facturer (2024 est facturée en entier).
    // Avoir de la seule part après le terme : dû jusqu'au terme 87,37 × (2 + 14/31) × 0,92 = 197,06 € ; avoir 767,50 € HT, TVA
    // 192,91 − 39,41 = 153,50 €, TTC 921,00 € ; ligne « … : part du 15-03-2024 au 31-12-2024, après le terme de l’engagement
    // (14-03-2024) » ; échéance créditée avec effetLe = date d'effet et borneLe = terme ; liste « facturée au-delà » au message du
    // terme ; clôture refusée avant l'avoir, admise après, ligne close au terme. Sans le choix (même contrat) : avoir de la part après
    // l'effet, 856,46 € HT et 171,29 €, inchangé. Écarte : la part après l'effet créditée malgré le choix (856,46 €) ; une borne égale
    // à la date d'effet en base ; une clôture admise avant l'avoir.
    test('QF 6, E9 : rien à facturer ; avoir de la seule part après le terme — 767,50 € HT, TVA 153,50 €, TTC 921,00 €, « après le terme de l’engagement (14-03-2024) », borneLe = terme ; clôture refusée avant, admise après ; sans le choix : 856,46 € et 171,29 €', async () => {
      const annee = ab('87.37', '2024-01-01', '2024-12-31', '8').ht;
      const duTerme = ab('87.37', '2024-01-01', '2024-03-14', '8').ht;
      const duEffet = ab('87.37', '2024-01-01', '2024-02-10', '8').ht;
      const tva = exact.tva(annee, '20');
      assert.deepEqual([annee, tva, duTerme, annee - duTerme, tva - exact.tva(duTerme, '20'), duEffet, annee - duEffet, tva - exact.tva(duEffet, '20')], [96456n, 19291n, 19706n, 76750n, 15350n, 10810n, 85646n, 17129n], 'témoin E9');
      const e9 = async (nom) => {
        const designation = `TEST Annuel ${nom} ${b.suffixe()}`;
        const ct = await contrat({ dateDebut: '15-03-2023', periodiciteFacturationMois: 12, tauxRemise: '8', dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12, preavisMois: 0, lignes: [b.ligne({ designation, prixUnitaireHt: '87.37', dateDebut: '15-03-2023' })] });
        const f = await factureEmise(ct.id, '2024-01-01');
        assert.deepEqual([f.totalHt, f.totalTva], ['964.56', '192.91'], '2024 facturée');
        return { ct, f, designation };
      };
      const { ct, f, designation } = await e9('E9');
      const notee = await resilie(ct.id, { dateDemande: '10-02-2024', dateEffet: '10-02-2024' });
      assert.deepEqual([notee.resiliationTermeLe, notee.avertissements], ['2024-03-14T00:00:00.000Z', [TEXTES.auDelaTerme(1, '14-03-2024', '10-02-2024'), TEXTES.avertissement('14-03-2024')]], 'avertissements : période au-delà du terme, puis RC-1 c');
      let e = await b.echeancier(ct.id);
      assert.deepEqual(e.periodesFactureesAuDelaResiliation.map((x) => [x.periodeDebut, x.message, x.factures.map((y) => y.avoirResiliation)]), [['2024-01-01', TEXTES.factureeAuDelaTerme('14-03-2024'), [{ aPartirDu: '2024-02-10', possible: true }]]], 'liste « facturée au-delà » : message du terme');
      const a = await apercuOk(ct.id);
      assert.deepEqual([a.totalHt, a.lignes, a.alertes.filter((x) => x.code === 'RIEN_A_FACTURER').length], [0, [], 1], 'facture unique : rien à facturer');
      await b.refuse(() => b.changerStatut(ct.id, 'TERMINE'), 409, TEXTES.clotureAuDelaTerme('01-01-2024', '14-03-2024'), 'clôture avant l’avoir');
      const ap = await b.sansEcriture(() => apercuAvoirResiliation(f.id), 200, 'aperçu de l’avoir');
      assert.deepEqual([ap.effetLe, ap.borneLe, ap.termeLe, ap.totalHt, ap.totalTva, ap.totalTtc], ['2024-02-10', '2024-03-14', '2024-03-14', 767.5, 153.5, 921], 'aperçu de l’avoir : borne au terme');
      const ligneFacture = `${designation} du 01-01-2024 au 31-12-2024`;
      assert.deepEqual(ap.lignes.map((x) => x.designation), [TEXTES.ligneAvoirTerme(ligneFacture, '15-03-2024', '31-12-2024', '14-03-2024')], 'désignation « après le terme »');
      const r = await b.ok(avoirResiliation(f.id, { totalTtcAttendu: 921 }), 201);
      assert.deepEqual([r.avoir.totalHt, r.avoir.totalTva, r.avoir.totalTtc], [767.5, 153.5, 921], 'avoir émis');
      const [credit] = await creditsEnBase(f.id);
      assert.deepEqual([credit.effetLe, credit.borneLe, credit.montantDuHt, credit.montantCrediteHt], ['2024-02-10', '2024-03-14', '197.06', '767.50'], 'échéance créditée : date d’effet et borne du terme');
      const [trace] = (await b.journalEnBase(f.id)).filter((j) => j.action === 'CREDIT_RESILIATION');
      assert.ok(trace.detail.startsWith(`Avoir de résiliation ${r.avoir.numero} de la facture ${f.numero} (part après le 14-03-2024, terme de l’engagement ; résiliation au 10-02-2024)`), `journal : terme et date d’effet (${trace.detail})`);
      e = await b.echeancier(ct.id);
      assert.deepEqual(e.periodesFactureesAuDelaResiliation, [], 'liste vidée après l’avoir');
      await b.refuse(() => avoirResiliation(f.id, { totalTtcAttendu: 921 }), 409, TEXTES.rienACrediterTerme, 'second avoir : rien à créditer après le terme');
      await b.ok(b.changerStatut(ct.id, 'TERMINE'));
      assert.deepEqual((await lignesContrat(ct.id)).map((x) => x.dateFin), ['2024-03-14'], 'ligne close au terme');
      // Sans le choix : avoir de la part après la date d'effet, inchangé.
      const sans = await e9('E9 sans le choix');
      await resilie(sans.ct.id, { dateDemande: '10-02-2024', dateEffet: '10-02-2024', jusquAuTerme: false });
      const ap2 = await b.sansEcriture(() => apercuAvoirResiliation(sans.f.id), 200, 'aperçu de l’avoir sans le choix');
      assert.deepEqual([ap2.borneLe, ap2.termeLe, ap2.totalHt, ap2.totalTva, ap2.lignes[0].designation], ['2024-02-10', null, 856.46, 171.29, TEXTES.ligneAvoirEffet(`${sans.designation} du 01-01-2024 au 31-12-2024`, '11-02-2024', '31-12-2024', '10-02-2024')], 'sans le choix : borne à la date d’effet');
      await b.ok(avoirResiliation(sans.f.id, { totalTtcAttendu: 1027.75 }), 201);
      assert.deepEqual((await creditsEnBase(sans.f.id)).map((x) => [x.effetLe, x.borneLe]), [['2024-02-10', '2024-02-10']], 'sans le choix : borne = date d’effet');
    });

    // QF 8, concordance (RC-2 b) : la période de l'effet facturée raccourcie (24,95 €) puis le prix de la ligne changé en base
    // (aucune voie de l'API) : l'aperçu et la création refusent (409), au texte de la ligne et de la période, rien n'est écrit.
    // Écarte : une facture calculée sur un prix qui n'est plus celui de l'échéance figée.
    test('QF 8, concordance : prix de la ligne changé en base après la facture de la période de l’effet → aperçu et création 409 au texte de la ligne et de la période ; rien d’écrit', async () => {
      const ct = await contratE4('Concordance');
      const designation = ct.lignes[0].designation;
      await resilieE4(ct.id);
      await b.facturer(ct.id, '2025-06-01');
      await sousReplica([['UPDATE "ContratRecurrentLigne" SET "prixUnitaireHt" = 50 WHERE "contratRecurrentId" = $1', [ct.id]]]);
      await b.refuse(() => apercu(ct.id), 409, TEXTES.concordance(designation, '01-06-2025', 'lecture'), 'aperçu');
      await b.refuse(() => creer(ct.id, { totalHtAttendu: 975 }), 409, TEXTES.concordance(designation, '01-06-2025', 'creation'), 'création');
    });

    // QF 9, prix gelé (« Non, prix gelé à la résiliation », réponse de Nelson du 22-12-2026 ; RC-2) : abonnement à 2,5 %
    // d'augmentation, ligne de 100,00 € HT par mois depuis le 01-01-2025, contrat vieilli (créé le 01-06-2025) : l'augmentation du
    // 01-01-2026 est due. Résilié jusqu'au terme (24 mois : 31-12-2026) à effet du 15-06-2026 : juin raccourci 50,00 € ; facture
    // unique 50,00 + 6 × 100,00 = 650,00 € ; l'aperçu et la création ne posent aucune augmentation (lignes et journal inchangés).
    // Une augmentation posée avant la résiliation reste : 102,50 € (juin raccourci 51,25 €, facture unique 51,25 + 6 × 102,50 =
    // 666,25 €, sur la seule ligne ouverte). Écarte : 666,25 € sur le contrat gelé ; une ligne posée par la création ; l'augmentation
    // déjà posée retirée (650,00 €).
    // Horloge figée au 01-07-2026 (`Date` seulement, dans le passé, comme les deux premiers tests) : l'augmentation du 01-01-2026
    // est due et juin 2026 est passé quel que soit le jour réel ; dates des pièces au jour figé ; aucune pièce émise.
    test('QF 9, prix gelé : aucune augmentation posée par l’aperçu ni par la création (650,00 €, et non 666,25 €) ; une augmentation posée avant la résiliation reste (666,25 €)', async () => sousHorloge(Date.UTC(2026, 6, 1, 11), async () => {
      const jour = '2026-07-01';
      const dates = { dateEmission: fr(jour), dateEcheance: fr(jour) };
      const vieilli = async (nom) => {
        const ct = await contrat({ tauxAugmentation: '2,5', preavisMois: 0, dureeEngagementMois: 24, dateDebut: '01-01-2025', lignes: [ligne(nom, '100', { dateDebut: '01-01-2025' })] });
        await sousReplica([
          ['UPDATE "ContratRecurrent" SET "createdAt" = $2::timestamp WHERE "id" = $1', [ct.id, '2025-06-01 10:00:00']],
          ['UPDATE "ContratRecurrentLigne" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [ct.id, '2025-06-01 10:00:00']],
          ['UPDATE "JournalSaisieChantier" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [ct.id, '2025-06-01 10:00:00']],
        ]);
        return ct;
      };
      const gele = await vieilli('Prix gelé');
      assert.deepEqual((await b.echeancier(gele.id)).augmentation.dues.map((x) => x.dateEffet), ['2026-01-01'], 'avant la résiliation : augmentation due');
      await resilie(gele.id, { dateDemande: '15-06-2026', dateEffet: '15-06-2026' });
      const fJuin = await b.facturer(gele.id, '2026-06-01', dates);
      assert.equal(fJuin.totalHt, 50, 'juin raccourci au prix gelé');
      assert.equal((await apercuOk(gele.id)).totalHt, 650, 'aperçu au prix gelé : 650,00 €');
      await facturerEngagement(gele.id, { jour });
      assert.equal((await lignesContrat(gele.id)).length, 1, 'aucune ligne posée');
      assert.ok(!(await journalContrat(gele.id)).some((x) => /AUGMENTATION/.test(x.action)), 'aucune augmentation au journal');
      // Augmentation posée avant la résiliation.
      const augmente = await vieilli('Prix augmenté');
      const pose = await import('../dist/src/domaines/contratsRecurrents/augmentationsPose.js');
      await pose.poserAugmentationsDues({ aujourdhui: jour });
      assert.deepEqual((await lignesContrat(augmente.id)).map((x) => x.dateFin), ['2025-12-31', null], 'augmentation posée : ligne close, ligne nouvelle');
      await resilie(augmente.id, { dateDemande: '15-06-2026', dateEffet: '15-06-2026' });
      await b.facturer(augmente.id, '2026-06-01', dates);
      const a2 = await apercuOk(augmente.id);
      assert.deepEqual([a2.totalHt, a2.lignes.length, a2.lignes[0].parts[0].deduitHt], [666.25, 1, 51.25], 'aperçu : prix déjà augmenté gardé (102,50 €)');
    }));

    // QF 11, contrôle de la facture électronique activé (FE-2d-3b) et correspondance « période » → C62 saisie (FE-2b Q4 A) ;
    // identité électronique de la société et du client complétée comme dans contrats-recurrents-resiliation.test.mjs. Client
    // « B2B France » : facture unique émise (contrôle passé), ligne au code C62, catégorie S au modèle canonique, aucun manque.
    // Client « B2B UE » (numéro de TVA renseigné, RI-1) : ligne à 0 %, cas de TVA « autoliquidation » posé sur le brouillon de la
    // facture unique (colonnes de FE-2b permises par le déclencheur des lignes figées), copié à l'émission. Réglage et
    // correspondance remis à la fin. Écarte : une ligne sans code d'unité (BT-130, refusée par le contrôle) ; une ligne de facture
    // unique dont le cas de TVA ne se pose pas (émission impossible d'une ligne à 0 % sans cas, FE-2d-1).
    test('QF 11, contrôle de la facture électronique : client « B2B France », code d’unité C62 et catégorie S, émise ; client « B2B UE », ligne à 0 % avec son cas de TVA posé sur le brouillon, copié à l’émission', async () => {
      const o = outilsFe2b(b);
      const SIREN = '732829320';
      const corr = await b.ok(b.appeler('post', '/correspondances-unites', { unite: UNITE_LIGNE_ECHEANCE, uniteCode: 'C62' }), 201);
      try {
        await b.ok(b.appeler('put', '/company', { siren: SIREN, tvaIntra: `FR44${SIREN}`, adresseReceptionStatuts: `${SIREN}_STATUTS` }));
        await b.ok(b.appeler('put', `/clients/${b.client.id}`, { adresseFacturationElectronique: b.client.siren }));
        const cas = await o.creerCas('AE');
        const ue = await nouveauClient('B2B_UE', { tvaIntra: 'DE123456789' });
        await b.ok(b.appeler('post', `/clients/${ue.id}/sites`, { nom: 'TEST Facturation UE', adresse: '1 Hauptstraße', codePostal: '10115', ville: 'Berlin', codePays: 'DE', estSiteFacturation: true }), 201);
        await b.ok(b.appeler('put', '/company', { controleFactureElectronique: true }));
        try {
          const ct = await contratE4('Contrôle FE');
          await resilieE4(ct.id);
          await factureEmise(ct.id, '2025-06-01');
          const f = await facturerEngagement(ct.id);
          await b.emise(f.id);
          assert.deepEqual((await lignesFacture(f.id)).map((x) => [x.unite, x.uniteCode]), [[UNITE_LIGNE_ECHEANCE, 'C62']], 'ligne : unité « période » et son code');
          const { lireModeleCanonique, donneesObligatoiresManquantes } = await import('../dist/src/domaines/factures/modeleCanonique.js');
          const modele = await lireModeleCanonique(b.prisma, f.id);
          assert.deepEqual([modele.lignes.map((x) => [x.codeUnite, x.categorie]), donneesObligatoiresManquantes(modele)], [[['C62', 'S']], []], 'modèle canonique : code C62, catégorie S, aucun manque');
          // Client « B2B UE », ligne à 0 %.
          const ctUe = await contratE4('Contrôle FE UE', '49.90', { client: ue, lignes: [ligne('Contrôle FE UE', '49.90', { dateDebut: '01-02-2024', tauxTva: '0' })] });
          await resilieE4(ctUe.id);
          await b.facturer(ctUe.id, '2025-06-01');
          const fUe = await facturerEngagement(ctUe.id);
          assert.deepEqual([fUe.totalHt, fUe.totalTva], [973.05, 0], 'facture unique à 0 %');
          const [lu] = await lignesFacture(fUe.id);
          await b.ok(o.patch(fUe.id, lu.id, { casTvaZeroId: cas.id }));
          await b.emise(fUe.id);
          const [emiseUe] = await lignesFacture(fUe.id);
          assert.deepEqual([emiseUe.tauxTva, emiseUe.tvaCategorie, emiseUe.uniteCode], ['0.00', 'AE', 'C62'], 'ligne à 0 % : cas et code copiés à l’émission');
        } finally {
          await b.ok(b.appeler('put', '/company', { controleFactureElectronique: false }));
        }
      } finally {
        assert.equal((await b.appeler('delete', `/correspondances-unites/${corr.id}`)).status, 204, 'correspondance retirée');
      }
    });

    // ==================================================================================================================
    // Saisie de la résiliation : éligibilité (RC-1), terme, refus dans l'ordre.
    // ==================================================================================================================

    // Refus de saisie (400), avant la recherche du contrat : forme du choix ; motif légal à l'initiative de la société (texte
    // d'avant, avant le choix) ; initiative de la société ou nature légale avec le choix. Puis, sur le contrat (400) : particulier,
    // client devenu particulier (régime « non » resté), entité publique, régime vide, régime « oui » (entreprise ou association).
    // Admis : association au régime « non » (régime « Non » exprès ; cadrage révisé) ; l'assistante technique note aussi le choix.
    // Chaque refus sans écriture. Écarte : un choix admis pour un consommateur, un non-professionnel ou une entité publique (R-K3-3,
    // RC-1 a et b) ; un régime vide pris pour « non » ; le refus du particulier lu sur le seul régime ; un refus rendu après la
    // recherche du contrat (404).
    test('QF 10, éligibilité : forme du choix, nature et initiative refusées avant le contrat (400) ; particulier, client devenu particulier, entité publique, régime vide, régime « oui » (400, textes exacts) ; association au régime « non » et assistante technique admises ; rien d’écrit à chaque refus', async () => {
      const ct = await contratE4('Éligibilité');
      const corps = { dateDemande: '15-05-2025', dateEffet: '15-06-2025' };
      for (const valeur of ['true', 1, 'oui', [true], {}]) await b.refuse(() => resilier(ct.id, { ...corps, jusquAuTerme: valeur }), 400, TEXTES.format, `forme ${JSON.stringify(valeur)}`);
      await b.refuse(() => resilier(ct.id, { ...corps, initiative: 'SOCIETE', nature: 'RETRACTATION' }), 400, TEXTES.motifLegalSociete, 'motif légal de la société : texte d’avant');
      await b.refuse(() => resilier(ct.id, { ...corps, initiative: 'SOCIETE' }), 400, TEXTES.nature, 'initiative de la société');
      for (const nature of ['DEFAUT_INFORMATION', 'RETRACTATION', 'FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT']) await b.refuse(() => resilier(ct.id, { ...corps, nature }), 400, TEXTES.nature, `nature ${nature}`);
      await b.refuse(() => resilier(randomUUID(), { ...corps, initiative: 'SOCIETE' }), 400, TEXTES.nature, 'contrat inexistant : 400 avant le 404');
      const particulier = await contratE4('Particulier', '49.90', { client: await nouveauClient('PARTICULIER') });
      await b.refuse(() => resilier(particulier.id, corps), 400, TEXTES.particulier, 'particulier');
      const devenu = await contratE4('Devenu particulier', '49.90', { client: await nouveauClient('B2B_UE') });
      assert.equal(devenu.regimeConsommateur, false);
      await b.ok(b.appeler('put', `/clients/${devenu.clientId}`, { typeClient: 'PARTICULIER' }));
      await b.refuse(() => resilier(devenu.id, corps), 400, TEXTES.particulier, 'client devenu particulier, régime « non »');
      const publique = await contratE4('Entité publique', '49.90', { client: await nouveauClient('ENTITE_PUBLIQUE', { siren: true }) });
      await b.refuse(() => resilier(publique.id, corps), 400, TEXTES.entitePublique, 'entité publique');
      const vide = await contratE4('Régime vide');
      await b.sql.query('UPDATE "ContratRecurrent" SET "regimeConsommateur" = NULL WHERE "id" = $1', [vide.id]);
      await b.refuse(() => resilier(vide.id, corps), 400, TEXTES.regimeVide, 'régime vide (RC-1 a)');
      const oui = await contratE4('Régime oui', '49.90', { regimeConsommateur: true });
      await b.refuse(() => resilier(oui.id, corps), 400, TEXTES.consommateur, 'entreprise au régime « oui »');
      const association = await contratE4('Association oui', '49.90', { client: await nouveauClient('ASSOCIATION') });
      assert.equal(association.regimeConsommateur, true, 'association : régime « oui » proposé');
      await b.refuse(() => resilier(association.id, corps), 400, TEXTES.consommateur, 'association au régime « oui »');
      const associationNon = await contratE4('Association non', '49.90', { client: await nouveauClient('ASSOCIATION'), regimeConsommateur: false });
      const admise = await resilie(associationNon.id, corps);
      assert.deepEqual([admise.resiliationJusquAuTerme, admise.resiliationTermeLe], [true, '2027-01-31T00:00:00.000Z'], 'association au régime « non » : admise');
      const parAt = await contratE4('Par l’assistante');
      const at = await resilieE4(parAt.id, {}, b.par('AT'));
      assert.deepEqual([at.resiliationJusquAuTerme, at.resiliationNoteeParId], [true, b.comptes.AT.id], 'assistante technique : admise');
    });

    // Terme (« Aussi pendant une reconduction ») et ses refus : contrat sans engagement (409) ; effet égal à la fin de l'engagement
    // (400) ; effet après la fin d'un engagement sans reconduction tacite (400 de la saisie existante, avant le calcul du terme) ;
    // reconduction non renseignée (409, par un appel direct du calcul du terme : aucune requête ne l'atteint) ; durée de
    // reconduction vide (409, posée en SQL comme un contrat d'avant K-3a-1) ; effet égal à la fin d'une période reconduite (400) ; terme au-delà de l'année 9999
    // (409). Ligne d'article : avertissement V-K3a3-2. Écarte : un terme inventé sans engagement ; une reconduction sans durée prise
    // pour 12 mois ; le choix admis quand il ne reste rien à facturer ; la ligne d'article passée sous silence.
    test('QF 10, terme : sans engagement 409 ; effet = fin de l’engagement 400 ; après un engagement sans reconduction 400 (saisie existante) ; reconduction non renseignée 409 ; durée de reconduction vide 409 ; effet = fin de période reconduite 400 ; au-delà de 9999 409 ; ligne d’article : avertissement', async () => {
      const resilieE4Brut = (contratId) => resilier(contratId, { dateDemande: '15-05-2025', dateEffet: '15-06-2025' });
      const sansEngagement = await contrat({ dateDebut: '01-02-2024', dureeEngagementMois: null, reconductionTacite: null, lignes: [ligne('Sans engagement', '49.90', { dateDebut: '01-02-2024' })] });
      await b.refuse(() => resilieE4Brut(sansEngagement.id), 409, TEXTES.sansEngagement, 'sans engagement');
      const egal = await contratE4('Effet égal au terme', '49.90', { dureeEngagementMois: 12 });
      await b.refuse(() => resilier(egal.id, { dateDemande: '31-12-2024', dateEffet: '31-01-2025' }), 400, TEXTES.termeEgalEffet('31-01-2025'), 'effet = fin de l’engagement');
      const fini = await contratE4('Engagement fini', '49.90', { dureeEngagementMois: 12 });
      await b.refuse(() => resilieE4Brut(fini.id), 400, TEXTES.arreteDeja('31-01-2025'), 'effet après un engagement sans reconduction : refus de la saisie');
      // Effet après la fin d'un engagement sans reconduction : la saisie le refuse avant (ci-dessus), et une reconduction non
      // renseignée avec un engagement est exclue en base (ContratRecurrent_reconduction_check) ; le refus du calcul du terme ne
      // s'atteint donc par aucune requête : il est éprouvé par un appel direct de la fonction compilée.
      const calcul = await import('../dist/src/domaines/contratsRecurrents/engagementRestantCalcul.js');
      for (const reconductionTacite of [false, null]) {
        assert.throws(() => calcul.termeEngagementRestant({ dateDebut: '2024-02-01', dureeEngagementMois: 12, reconductionTacite, dureeReconductionMois: null }, '2025-06-15'),
          (erreur) => erreur.statut === 409 && erreur.message === TEXTES.sansReconduction, `reconduction ${reconductionTacite} : refus du calcul du terme`);
      }
      assert.equal((await b.essaiSql([['UPDATE "ContratRecurrent" SET "reconductionTacite" = NULL WHERE "id" = $1', [fini.id]]]))?.constraint, 'ContratRecurrent_reconduction_check', 'reconduction non renseignée avec un engagement : exclue en base');
      const dureeVide = await contratE4('Durée de reconduction vide', '49.90', { dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12 });
      await b.sql.query('UPDATE "ContratRecurrent" SET "dureeReconductionMois" = NULL WHERE "id" = $1', [dureeVide.id]);
      await b.refuse(() => resilieE4Brut(dureeVide.id), 409, TEXTES.dureeReconduction, 'durée de reconduction vide');
      const finReconduite = await contratE4('Fin de période reconduite', '49.90', { dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12 });
      await b.refuse(() => resilier(finReconduite.id, { dateDemande: '31-12-2025', dateEffet: '31-01-2026' }), 400, TEXTES.termeEgalEffet('31-01-2026'), 'effet = fin de la période reconduite');
      const loin = await contrat({ dateDebut: '01-01-2025', dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 60, preavisMois: 0, lignes: [ligne('Terme lointain', '10', { dateDebut: '01-01-2025' })] });
      await b.refuse(() => resilier(loin.id, { dateDemande: fr(b.jour), dateEffet: '31-12-9998' }), 409, TEXTES.horsLimites, 'terme au-delà de 9999');
      const article = await contrat({ dateDebut: '01-02-2024', lignes: [ligne('Prestation', '49.90', { dateDebut: '01-02-2024' }), ligne('Article', '10', { dateDebut: '01-02-2024', nature: 'ARTICLE' })] });
      const notee = await resilie(article.id, { dateDemande: '15-05-2025', dateEffet: '15-06-2025' });
      assert.deepEqual(notee.avertissements, [TEXTES.avertissement('31-01-2027'), TEXTES.article], 'avertissements : RC-1 c puis ligne d’article');
    });

    // ==================================================================================================================
    // Aperçu et création : refus dans l'ordre, droits, périmètre.
    // ==================================================================================================================

    // Ordre de la création : dates (400) ; échéance avant la date (400) ; total attendu absent ou mal formé (400) ; date future
    // (400), tous avant la recherche du contrat ; contrat introuvable (404) ; contrat annulé (409) ; client inactif (404) ; sans le
    // choix (409) ; brouillon d'échéance au-delà de l'effet (409, à abandonner d'abord) ; période de l'effet non facturée (409,
    // option c1). L'aperçu répond aux mêmes refus du contrat ; la clôture du contrat les nomme. Écarte : un refus servi après une
    // écriture ; un brouillon d'échéance au-delà de l'effet compté deux fois (dans sa période et dans la facture unique) ; une
    // facture sur un contrat annulé ou d'un client inactif ; une clôture admise quand l'engagement restant n'est pas facturé.
    test('QF 10, refus de l’aperçu et de la création dans l’ordre : dates, échéance, total attendu, date future, contrat introuvable, contrat annulé, client inactif, sans le choix, brouillon au-delà de l’effet, période de l’effet non facturée ; clôture refusée ; rien d’écrit', async () => {
      const demain = lendemain(b.jour);
      const cas = [
        ['date absente', { dateEmission: undefined }, 400, REFUS.dates],
        ['date mal formée', { dateEmission: '31-02-2026', totalHtAttendu: 'x' }, 400, REFUS.dates],
        ['échéance mal formée', { dateEcheance: 'demain' }, 400, REFUS.dates],
        ['échéance avant la date', { dateEcheance: '14-06-2025', totalHtAttendu: 'x' }, 400, REFUS.echeanceAvantEmission],
        ['total absent', { totalHtAttendu: undefined }, 400, TEXTES.totalAttendu],
        ['total booléen', { totalHtAttendu: true }, 400, TEXTES.totalAttendu],
        ['total en notation scientifique', { totalHtAttendu: '1e3' }, 400, TEXTES.totalAttendu],
        ['total à trois décimales', { totalHtAttendu: '973.051' }, 400, TEXTES.totalAttendu],
        ['total négatif', { totalHtAttendu: -1 }, 400, TEXTES.totalAttendu],
        ['date future', { dateEmission: fr(demain), dateEcheance: fr(demain) }, 400, REFUS.dateFuture],
      ];
      for (const [quoi, corps, statut, message] of cas) {
        const envoye = Object.fromEntries(Object.entries({ dateEmission: fr(b.jour), dateEcheance: fr(b.jour), totalHtAttendu: 1, ...corps }).filter(([, v]) => v !== undefined));
        await b.refuse(() => b.appeler('post', cheminCreation(randomUUID()), envoye), statut, message, `${quoi}, contrat inexistant`);
      }
      await b.refuse(() => creer(randomUUID(), { totalHtAttendu: 1 }), 404, REFUS.contratIntrouvable, 'contrat introuvable');
      await b.refuse(() => apercu(randomUUID()), 404, REFUS.contratIntrouvable, 'aperçu, contrat introuvable');
      // Contrat annulé (avant toute facture).
      const annule = await contratE4('Contrat annulé');
      await resilieE4(annule.id);
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      await b.refuse(() => apercu(annule.id), 409, REFUS.contratAnnule, 'aperçu, contrat annulé');
      await b.refuse(() => creer(annule.id, { totalHtAttendu: 1 }), 409, REFUS.contratAnnule, 'création, contrat annulé');
      // Client inactif (N17) : client propre au cas, désactivé.
      const inactif = await b.nouveauClient('inactif K-3a-3a');
      const surInactif = await contratE4('Client inactif', '49.90', { client: inactif });
      await resilieE4(surInactif.id);
      await b.facturer(surInactif.id, '2025-06-01');
      await b.ok(b.appeler('delete', `/clients/${inactif.id}`));
      await b.refuse(() => apercu(surInactif.id), 404, REFUS.clientIntrouvable, 'aperçu, client inactif');
      await b.refuse(() => creer(surInactif.id, { totalHtAttendu: 973.05 }), 404, REFUS.clientIntrouvable, 'création, client inactif');
      // Sans le choix : aucune résiliation, puis une résiliation sans lui.
      const sans = await contratE4('Sans le choix');
      await b.refuse(() => apercu(sans.id), 409, TEXTES.sansChoix, 'aperçu, sans résiliation');
      await resilieE4(sans.id, { jusquAuTerme: false });
      await b.refuse(() => creer(sans.id, { totalHtAttendu: 1 }), 409, TEXTES.sansChoix, 'création, résiliation sans le choix');
      await b.refuse(() => apercu(sans.id), 409, TEXTES.sansChoix, 'aperçu, résiliation sans le choix');
      // Brouillon d'échéance au-delà de l'effet : juin facturé en entier en brouillon avant la résiliation.
      const ct = await contratE4('Ordre des refus');
      const designation = ct.lignes[0].designation;
      const juinEntier = await b.facturer(ct.id, '2025-06-01');
      const notee = await resilieE4(ct.id);
      assert.deepEqual(notee.avertissements, [TEXTES.auDelaTerme(1, '31-01-2027', '15-06-2025'), TEXTES.avertissement('31-01-2027')], 'avertissement : brouillon au-delà de la date d’effet');
      await b.refuse(() => apercu(ct.id), 409, TEXTES.brouillonAuDela('01-06-2025', '15-06-2025'), 'aperçu, brouillon au-delà de l’effet');
      await b.refuse(() => creer(ct.id, { totalHtAttendu: 973.05 }), 409, TEXTES.brouillonAuDela('01-06-2025', '15-06-2025'), 'création, brouillon au-delà de l’effet');
      await b.refuse(() => b.changerStatut(ct.id, 'TERMINE'), 409, TEXTES.clotureRefusCalcul(TEXTES.brouillonAuDela('01-06-2025', '15-06-2025')), 'clôture, brouillon au-delà de l’effet');
      await b.ok(abandonner(juinEntier.id));
      await b.refuse(() => apercu(ct.id), 409, TEXTES.periodeEffet(designation, '01-06-2025'), 'aperçu, période de l’effet non facturée');
      await b.refuse(() => creer(ct.id, { totalHtAttendu: 973.05 }), 409, TEXTES.periodeEffet(designation, '01-06-2025'), 'création, période de l’effet non facturée');
      await b.refuse(() => b.changerStatut(ct.id, 'TERMINE'), 409, TEXTES.clotureRefusCalcul(TEXTES.periodeEffet(designation, '01-06-2025')), 'clôture, refus du calcul nommé');
      await b.facturer(ct.id, '2025-06-01');
      await b.refuse(() => b.changerStatut(ct.id, 'TERMINE'), 409, TEXTES.clotureNonFacture(euros(97305n)), 'clôture, engagement restant non facturé');
    });

    // Droits (gardes de la facture d'échéance) : administration (SA, AD, AD-COM, DIR) et assistante technique : aperçu 200 et
    // création 201 ; les sept autres types 403 au message de la garde, même sur un contrat inexistant ; sans session 401 ; par une
    // clé d'intégration 401. Périmètre du poste (N8, choix par défaut, à confirmer) : la facture de l'assistante technique porte
    // creeParType ASSISTANTE_TECHNIQUE et se voit de l'autre assistante ; celle de l'administration est réduite pour elle à son
    // statut (identifiant et numéro nuls) à l'aperçu et dans l'échéancier, sans fuite par le refus « déjà facturée » ; elle ne
    // l'émet pas (404). Écarte : une garde ouverte à un autre compte ; une clé admise ; le numéro d'une pièce hors du poste montré.
    test('droits : administration et assistante technique admises (aperçu 200, création 201) ; sept autres types 403, même sur un contrat inexistant ; sans session et clé d’intégration 401 ; périmètre du poste (facture réduite à son statut hors du poste, émission 404)', async () => {
      const parCle = await cle();
      const prets = {};
      for (const code of ADMIS) {
        const ct = await contratE4(`Droits ${code}`);
        await resilieE4(ct.id);
        await factureEmise(ct.id, '2025-06-01');
        prets[code] = ct;
      }
      for (const code of AUTRES_TYPES) {
        await b.refuse(() => apercu(prets.SA.id, b.par(code)), 403, REFUS.garde, `aperçu par ${code}`);
        await b.refuse(() => creer(prets.SA.id, { totalHtAttendu: 973.05 }, b.par(code)), 403, REFUS.garde, `création par ${code}`);
        await b.refuse(() => creer(randomUUID(), {}, b.par(code)), 403, REFUS.garde, `création par ${code}, contrat inexistant`);
      }
      for (const [quoi, auth, message] of [['sans session', null, REFUS.authentification], ['clé d’intégration', parCle, REFUS.session]]) {
        await b.refuse(() => apercu(prets.SA.id, auth), 401, message, `aperçu, ${quoi}`);
        await b.refuse(() => creer(prets.SA.id, { totalHtAttendu: 973.05 }, auth), 401, message, `création, ${quoi}`);
      }
      const factures = {};
      for (const code of ADMIS) {
        const auth = b.par(code);
        assert.equal((await apercuOk(prets[code].id, auth)).totalHt, 973.05, `${code} : aperçu`);
        factures[code] = await facturerEngagement(prets[code].id, { auth });
        assert.equal((await factureEnBase(factures[code].id)).creeParType, code === 'SA' ? 'SUPERADMIN' : b.comptes[code].role, `${code} : creeParType`);
      }
      assert.deepEqual((await apercuOk(prets.AT.id, b.par('AT2'))).facture, { id: factures.AT.id, numero: null, statut: 'BROUILLON' }, 'AT2 voit la facture d’AT');
      assert.deepEqual((await apercuOk(prets.SA.id, b.par('AT'))).facture, { id: null, numero: null, statut: 'BROUILLON' }, 'AT : facture de l’administration réduite à son statut');
      assert.deepEqual((await b.echeancier(prets.SA.id, b.par('AT'))).engagementRestant, { terme: '2027-01-31', facture: { id: null, numero: null, statut: 'BROUILLON' } }, 'échéancier lu par AT : facture réduite');
      await b.refuse(() => creer(prets.SA.id, { totalHtAttendu: 973.05 }, b.par('AT')), 409, TEXTES.dejaFacture, 'AT : « déjà facturée », sans numéro');
      await b.refuse(() => b.emettre(factures.SA.id, b.par('AT')), 404, REFUS.factureIntrouvable, 'AT n’émet pas la facture de l’administration');
      await b.emise(factures.SA.id);
      assert.deepEqual((await apercuOk(prets.SA.id, b.par('AT'))).facture, { id: null, numero: null, statut: 'EMISE' }, 'AT : facture émise de l’administration, sans numéro');
      await b.emise(factures.AT.id, b.par('AT'));
      assert.match((await factureEnBase(factures.AT.id)).numero, /\d{4}-\d{4}$/, 'AT émet sa facture');
    });

    // ==================================================================================================================
    // Brouillon, émission, abandon.
    // ==================================================================================================================

    // PATCH /api/factures/:id/brouillon (choix par défaut, à confirmer) : date de la facture et échéance de paiement modifiables
    // (journal MODIFICATION_BROUILLON_ECHEANCE), référence et catégorie aussi ; période ou date de la prestation 400 ; dates
    // effacées 400 ; date future 400 ; date avant l'effet 400 ; échéance avant la date 400. Émission : engagement recalculé et
    // comparé au registre — prix de la ligne changé en base après la création → 409, rien d'écrit ; abandon puis nouvelle création
    // au nouveau montant, émise. Écarte : une période ou une date de la prestation modifiée (RC-4) ; une facture émise sur un
    // engagement qui n'est plus celui du registre ; un abandon qui bloquerait une nouvelle facture.
    test('brouillon : dates, référence et catégorie modifiables ; période et date de la prestation 400 ; dates effacées, future, avant l’effet, échéance avant la date 400 ; émission refusée (409) si l’engagement recalculé diffère du registre ; abandon puis nouvelle création', async () => {
      const ct = await contratE4('Brouillon');
      const designation = ct.lignes[0].designation;
      await factureEmise(ct.id, '2025-06-01');
      await resilieE4(ct.id);
      const f = await facturerEngagement(ct.id);
      const modifie = await b.ok(b.modifierBrouillon(f.id, { dateEmission: '01-12-2026', dateEcheance: '31-12-2026', referenceAchat: 'BC-K3A3A', categorieOperation: 'S' }));
      assert.deepEqual(choisir(await factureEnBase(f.id), ['dateEmission', 'dateEcheance', 'periodeDebut', 'periodeFin', 'datePrestation']), { dateEmission: '2026-12-01', dateEcheance: '2026-12-31', periodeDebut: '2025-07-01', periodeFin: '2027-01-31', datePrestation: '2025-06-15' }, 'dates modifiées, période inchangée');
      assert.deepEqual(modifie.avertissements, [], 'aucun avertissement');
      const [entree] = (await b.journalEnBase(f.id)).filter((j) => j.action === 'MODIFICATION_BROUILLON_ECHEANCE');
      assert.ok(entree?.detail.includes(`Date de la facture : ${fr(b.jour)} → 01-12-2026`), `journal de la modification (${entree?.detail})`);
      const demain = lendemain(b.jour);
      for (const [quoi, corps, message] of [
        ['période', { periodeDebut: '01-07-2025', periodeFin: '31-01-2027' }, TEXTES.periodeFigee],
        ['date de la prestation', { datePrestation: '30-06-2025' }, TEXTES.periodeFigee],
        ['date effacée', { dateEmission: null }, TEXTES.datesObligatoires],
        ['échéance effacée', { dateEcheance: null }, TEXTES.datesObligatoires],
        ['date future', { dateEmission: fr(demain), dateEcheance: fr(demain) }, REFUS.dateFuture],
        ['date avant l’effet', { dateEmission: '14-06-2025' }, TEXTES.dateAvantEffet('15-06-2025')],
        ['échéance avant la date', { dateEcheance: '30-11-2026' }, REFUS.echeanceAvantEmission],
      ]) await b.refuse(() => b.modifierBrouillon(f.id, corps), 400, message, quoi);
      // Date du jour reprise (chronologie de la numérotation), puis prix changé en base : juin, facturé en entier, finit après la
      // date d'effet et n'entre pas dans la concordance ; seul le recalcul de l'engagement le voit.
      await b.ok(b.modifierBrouillon(f.id, { dateEmission: fr(b.jour), dateEcheance: fr(b.jour) }));
      await sousReplica([['UPDATE "ContratRecurrentLigne" SET "prixUnitaireHt" = 50 WHERE "contratRecurrentId" = $1', [ct.id]]]);
      await b.refuse(() => b.emettre(f.id), 409, TEXTES.engagementChange(designation), 'émission, engagement changé depuis la création');
      await b.ok(abandonner(f.id));
      const g = await facturerEngagement(ct.id);
      assert.equal(g.totalHt, 950, 'nouvelle facture au prix changé : 19 × 50,00 €');
      await b.emise(g.id);
      assert.deepEqual((await facturesEngagement(ct.id)).map((x) => x.statut), ['ABANDONNEE', 'EMISE'], 'abandonnée puis émise');
    });

    // ==================================================================================================================
    // Gardes du contrat et des lignes par l'API.
    // ==================================================================================================================

    // Deux lignes (49,90 € et 10,00 € par mois), juin raccourci émis : clôture d'une ligne avant le terme 409 (dès le choix, sans
    // facture), au terme admise ; facture unique 973,05 + 195,00 = 1 168,05 € (B : 10,00 − 5,00 + 19 × 10,00) ; ajout d'une ligne
    // 409 ; clôture du contrat refusée avec le brouillon, admise après l'émission, lignes ouvertes closes au terme. Annulation du
    // contrat (autre contrat, sa seule facture d'échéance annulée par avoir pour atteindre la garde du lot) : 409 tant que la
    // facture unique est vivante. Écarte : une ligne ajoutée ou close qui changerait l'engagement facturé ; un contrat annulé sous
    // une facture vivante ; des lignes closes à la date d'effet.
    test('gardes : clôture d’une ligne avant le terme 409 (dès le choix), au terme admise ; ajout d’une ligne 409 ; clôture refusée avec le brouillon, admise après l’émission, lignes closes au terme ; annulation du contrat 409 sous une facture vivante', async () => {
      const ct = await contrat({ dateDebut: '01-02-2024', lignes: [ligne('Garde A', '49.90', { dateDebut: '01-02-2024' }), ligne('Garde B', '10', { dateDebut: '01-02-2024' })] });
      await resilieE4(ct.id);
      const [la, lb] = ct.lignes;
      await b.refuse(() => b.cloturerLigne(ct.id, lb.id, '30-01-2027'), 409, TEXTES.clotureLigne('31-01-2027'), 'clôture d’une ligne la veille du terme, sans facture');
      await b.ok(b.cloturerLigne(ct.id, lb.id, '31-01-2027'));
      await factureEmise(ct.id, '2025-06-01');
      const f = await facturerEngagement(ct.id);
      assert.equal(f.totalHt, n(97305n + 19500n), 'deux lignes : 973,05 € + 195,00 €');
      await b.refuse(() => b.ajouterLigne(ct.id, ligne('Ajoutée', '5', { dateDebut: '15-06-2025' })), 409, TEXTES.ajoutLigne, 'ajout d’une ligne');
      await b.refuse(() => b.changerStatut(ct.id, 'TERMINE'), 409, TEXTES.clotureBrouillon, 'clôture avec le brouillon');
      await b.emise(f.id);
      await b.ok(b.changerStatut(ct.id, 'TERMINE'));
      assert.deepEqual((await lignesContrat(ct.id)).map((x) => [x.id, x.dateFin]), [[la.id, '2027-01-31'], [lb.id, '2027-01-31']], 'lignes closes au terme');
      // Annulation du contrat.
      const { contrat: ann, juin } = await brouillonE4('Annulation du contrat');
      await b.ok(b.avoirTotal(juin.id));
      await b.refuse(() => b.changerStatut(ann.id, 'ANNULE'), 409, TEXTES.annulationContrat, 'annulation du contrat sous une facture unique vivante');
    });

    // Suivi de l'audit des droits de #1016 (T1) : une facture de l'engagement restant de l'administration, émise puis réglée, reste
    // réduite au statut « EMISE » pour l'assistante technique (aperçu et échéancier), sans identifiant ni numéro, comme les factures
    // d'une période (CR-S3 C7). Écarte un statut REGLEE rendu hors du poste (mutant « statut: vivante.statut »).
    test('suivi T1 : facture de l’engagement restant de l’administration réglée, réduite à « EMISE » pour l’assistante (aperçu et échéancier)', async () => {
      const { contrat: ct, facture: f } = await brouillonE4('Suivi T1 réglée');
      await b.emise(f.id);
      const ttc = Number((await factureEnBase(f.id)).totalTtc);
      await b.ok(b.appeler('post', '/reglements', { clientId: b.client.id, dateReglement: fr(b.jour), montant: ttc, moyen: 'VIREMENT', reference: `TEST-K3A3A-${b.suffixe()}`, affectations: [{ factureId: f.id, montant: ttc }] }), 201);
      assert.equal((await factureEnBase(f.id)).statut, 'REGLEE', 'facture réglée en base');
      assert.deepEqual((await apercuOk(ct.id, b.par('AT'))).facture, { id: null, numero: null, statut: 'EMISE' }, 'aperçu lu par AT : statut réduit');
      assert.deepEqual((await b.echeancier(ct.id, b.par('AT'))).engagementRestant.facture, { id: null, numero: null, statut: 'EMISE' }, 'échéancier lu par AT : statut réduit');
      assert.equal((await apercuOk(ct.id)).facture.statut, 'REGLEE', 'administration : statut réel');
    });

    // Suivi de l'audit des droits de #1016 (T2) : la création prend le verrou du contrat avant de lire la résiliation. Une transaction
    // du test tient le contrat (FOR UPDATE, comme l'annulation de la résiliation) et y efface la résiliation : la création l'attend,
    // puis relit le contrat et refuse (409, sans le choix), sans rien écrire. Écarte une création qui lirait la résiliation sans
    // verrou et créerait une facture sur un contrat dont la résiliation vient d'être annulée (mutant « verrou retiré »).
    test('suivi T2 : la création attend le verrou du contrat ; résiliation annulée pendant l’attente, création refusée 409 sans écriture', async () => {
      const ct = await contratE4('Suivi T2 verrou');
      await resilieE4(ct.id);
      await factureEmise(ct.id, '2025-06-01');
      const tenue = await tenirVerrou(b.prisma, async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "ContratRecurrent" WHERE "id" = ${ct.id} FOR UPDATE`;
        // Lot K-3b-3 : le canal se vide avec la résiliation.
        await tx.$executeRaw`UPDATE "ContratRecurrent" SET "resiliationDemandeLe" = NULL, "resiliationInitiative" = NULL, "resiliationNature" = NULL, "resiliationEffetLe" = NULL, "resiliationMotif" = NULL, "resiliationNoteeParId" = NULL, "resiliationNoteeLe" = NULL, "resiliationJusquAuTerme" = false, "resiliationTermeLe" = NULL, "resiliationCanal" = NULL, "resiliationCanalPrecision" = NULL, "resiliationEnvoyeeLe" = NULL WHERE "id" = ${ct.id}`;
      }, { contexte: 'verrou du contrat tenu par le test' });
      let reponse;
      try {
        const enCours = creer(ct.id, { totalHtAttendu: 973.05 }).then((r) => r);
        assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), 'la création attend le verrou du contrat');
        tenue.liberer();
        await tenue.fin;
        reponse = await enCours;
      } finally {
        tenue.liberer();
        await tenue.fin.catch(() => {});
      }
      assert.equal(reponse.status, 409, JSON.stringify(reponse.body));
      assert.equal(reponse.body.error, TEXTES.sansChoix);
      assert.deepEqual(await facturesEngagement(ct.id), [], 'aucune facture de l’engagement restant');
    });

    // ==================================================================================================================
    // Gardes en base (migration 20261223160000_facture_engagement_restant), en SQL direct, dans une transaction annulée.
    // ==================================================================================================================

    // Écarte : un registre modifiable, supprimable ou vidé ; un registre rattaché à une autre facture ou à une ligne d'un autre
    // contrat ; une facture de l'engagement restant sans ligne ; une marque ou une mention changée ; une seconde facture vivante ;
    // une facture à la fois d'échéance et de l'engagement restant ; une date de la prestation dans la période ; un choix sans terme,
    // un terme sans choix, un choix pour la société, une nature légale ou un régime vide ; une résiliation déplacée ou dont le choix
    // change après la facture ; un contrat annulé sous une facture vivante ; une ligne ajoutée, une ligne de facture ajoutée ou
    // modifiée ; une ligne close avant le terme ; une échéance créditée bornée à la date d'effet d'un contrat jusqu'au terme ; une
    // borne avant la date d'effet.
    test('gardes en base : registre figé (UPDATE, DELETE, TRUNCATE), cohérence différée, facture figée, CHECK, index unique partiel, résiliation figée après la facture, contrat ANNULE refusé, lignes du contrat et de la facture figées, échéance créditée bornée au terme (témoins admis)', async () => {
      const refus = async (requetes, quoi, options) => {
        const erreur = await b.essaiSql(requetes, options);
        assert.ok(erreur, `${quoi} : refusé`);
        return erreur;
      };
      const admis = async (requetes, quoi) => assert.equal(await b.essaiSql(requetes), null, `${quoi} : témoin admis`);
      const inserer = (table, valeurs) => {
        const cles = Object.keys(valeurs);
        return [`INSERT INTO "${table}" (${cles.map((k) => `"${k}"`).join(', ')}) VALUES (${cles.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(valeurs)];
      };
      const { contrat: ct, juin, facture: fb } = await brouillonE4('Base, brouillon');
      const [r] = await registre(fb.id);
      const [lf] = await lignesFacture(fb.id);
      // Registre en ajout seul.
      assert.equal((await refus([['UPDATE "EngagementRestantFacture" SET "montantHt" = 1 WHERE "id" = $1', [r.id]]], 'registre modifié')).message, BASE.registreModifie);
      assert.equal((await refus([['DELETE FROM "EngagementRestantFacture" WHERE "id" = $1', [r.id]]], 'registre supprimé')).message, BASE.registreSupprime);
      assert.equal((await refus([['TRUNCATE "EngagementRestantFacture"', []]], 'registre vidé')).message, BASE.registreVide);
      // CHECK du registre (ligne d'essai à −1,00 € de brut, sans ligne de facture).
      const ligneRegistre = (extra) => inserer('EngagementRestantFacture', {
        id: randomUUID(), factureId: fb.id, factureLigneId: null, contratRecurrentId: ct.id, contratRecurrentLigneId: ct.lignes[0].id, debut: '2025-06-16', fin: '2027-01-31',
        montantBaseHt: '-1.00', remiseHt: '0', montantBrutHt: '-1.00', montantHt: '0', quantite: '1', prixUnitaireHt: '49.90', periodePrix: 'MOIS', createdById: b.secours.id, ...extra,
      });
      for (const [quoi, extra, contrainte] of [
        ['net ≠ max(brut ; 0)', { montantHt: '1.00' }, 'EngagementRestantFacture_montants_check'],
        ['brut ≠ base − remise', { montantBaseHt: '0' }, 'EngagementRestantFacture_montants_check'],
        ['ligne de facture sans brut positif', { factureLigneId: lf.id }, 'EngagementRestantFacture_montants_check'],
        ['début après la fin', { debut: '2027-02-01' }, 'EngagementRestantFacture_dates_check'],
        ['prix par semaine', { periodePrix: 'SEMAINE' }, 'EngagementRestantFacture_prix_check'],
      ]) assert.equal((await refus([ligneRegistre(extra)], quoi, { immediat: false })).constraint, contrainte, quoi);
      // Cohérence différée : registre d'une facture d'échéance ; registre d'une ligne d'un autre contrat.
      assert.equal((await refus([ligneRegistre({ factureId: juin.id })], 'registre d’une facture d’échéance')).message, BASE.rattache);
      assert.equal((await refus([ligneRegistre({ contratRecurrentLigneId: p.e6a.contrat.lignes[0].id })], 'registre d’une ligne d’un autre contrat')).message, BASE.concorde);
      // Facture figée : marque et mention.
      assert.equal((await refus([['UPDATE "Facture" SET "mentionEngagementRestant" = \'TEST autre mention\' WHERE "id" = $1', [fb.id]]], 'mention changée')).message, BASE.factureFigee);
      assert.equal((await refus([['UPDATE "Facture" SET "engagementRestant" = false, "mentionEngagementRestant" = NULL WHERE "id" = $1', [fb.id]]], 'marque retirée')).message, BASE.factureFigee);
      // Ligne de la facture : ajout refusé ; modification refusée hors des colonnes de FE-2b ; unité admise.
      const nouvelle = inserer('FactureLigne', { id: randomUUID(), factureId: fb.id, ordre: 1, designation: 'TEST', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 1, tauxTva: 20, totalHt: 1, totalTtc: 1.2 });
      assert.equal((await refus([nouvelle], 'ligne ajoutée à la facture')).message, BASE.nouvelleLigne);
      assert.equal((await refus([['UPDATE "FactureLigne" SET "designation" = \'TEST autre\' WHERE "id" = $1', [lf.id]]], 'ligne de facture modifiée')).message, BASE.ligneFigee);
      await admis([['UPDATE "FactureLigne" SET "unite" = \'forfait\' WHERE "id" = $1', [lf.id]]], 'unité de la ligne (FE-2b)');
      // CHECK de la facture et index unique, sur un contrat résilié jusqu'au terme sans facture (`libre`).
      const libre = await contratE4('Base, sans facture');
      await resilieE4(libre.id);
      const facture = (extra) => inserer('Facture', {
        id: randomUUID(), clientId: b.client.id, clientRaisonSociale: 'TEST SQL', statut: 'BROUILLON', type: 'FACTURE', dateEmission: b.jour, dateEcheance: b.jour, totalHt: 0, totalTva: 0, totalTtc: 0,
        origine: 'CONTRAT_RECURRENT', contratRecurrentId: libre.id, engagementRestant: true, mentionEngagementRestant: 'TEST mention', periodeDebut: '2025-06-16', periodeFin: '2027-01-31',
        datePrestation: '2025-06-15', creeParType: 'SUPERADMIN', createdById: b.secours.id, updatedAt: new Date().toISOString(), ...extra,
      });
      for (const [quoi, extra, contrainte] of [
        ['marque hors contrat récurrent', { origine: 'HORS_AFFAIRE', contratRecurrentId: null, motifHorsAffaire: 'TEST' }, 'Facture_engagement_restant_check'],
        ['mention sans marque', { engagementRestant: false, echeanceDebut: '2025-06-01', datePrestation: '2025-06-16' }, 'Facture_engagement_restant_check'],
        ['échéance et engagement restant à la fois', { echeanceDebut: '2025-06-01' }, 'Facture_echeance_debut_check'],
        ['date de la prestation dans la période', { datePrestation: '2025-06-16' }, 'Facture_date_prestation_periode_check'],
      ]) assert.equal((await refus([facture(extra)], quoi, { immediat: false })).constraint, contrainte, quoi);
      assert.equal((await refus([facture({})], 'facture de l’engagement restant sans ligne')).message, BASE.sansLigne);
      const seconde = await refus([facture({ contratRecurrentId: ct.id })], 'seconde facture vivante', { immediat: false });
      assert.deepEqual([seconde.code, seconde.constraint], ['23505', 'Facture_engagement_restant_unique'], 'index unique partiel');
      // Contrat : CHECK du choix (contrat sans résiliation : les gardes d'une résiliation notée ne jouent pas).
      const neuf = await contratE4('Base, CHECK');
      const surNeuf = (cols) => [`UPDATE "ContratRecurrent" SET ${cols} WHERE "id" = $1`, [neuf.id]];
      // Lot K-3b-3 : une résiliation nouvellement notée porte son canal (déclencheur, avant les CHECK).
      const complet = `"resiliationDemandeLe" = '2025-05-15', "resiliationInitiative" = 'CLIENT', "resiliationNature" = 'ORDINAIRE', "resiliationEffetLe" = '2025-06-15', "resiliationMotif" = 'TEST motif SQL', "resiliationNoteeParId" = '${b.secours.id}', "resiliationNoteeLe" = now(), "resiliationCanal" = 'LETTRE_RECOMMANDEE'`;
      const choix = '"resiliationJusquAuTerme" = true, "resiliationTermeLe" = \'2027-01-31\'';
      for (const [quoi, requetes] of [
        ['choix sans terme', [surNeuf(`${complet}, "resiliationJusquAuTerme" = true`)]],
        ['terme sans choix', [surNeuf(`${complet}, "resiliationTermeLe" = '2027-01-31'`)]],
        ['terme à la date d’effet', [surNeuf(`${complet}, "resiliationJusquAuTerme" = true, "resiliationTermeLe" = '2025-06-15'`)]],
        ['initiative de la société', [surNeuf(`${complet.replace("'CLIENT'", "'SOCIETE'")}, ${choix}`)]],
        ['nature légale', [surNeuf(`${complet.replace("'ORDINAIRE'", "'FAUTE_PRESTATAIRE'")}, ${choix}`)]],
        ['régime vide', [surNeuf('"regimeConsommateur" = NULL'), surNeuf(`${complet}, ${choix}`)]],
        ['choix sans résiliation', [surNeuf(choix)]],
      ]) assert.equal((await refus(requetes, quoi)).constraint, 'ContratRecurrent_resiliation_jusqu_au_terme_check', quoi);
      await admis([surNeuf(`${complet}, ${choix}`)], 'choix complet');
      // Résiliation notée sans facture : figée par la garde d'avant le lot ; après la facture, par celle du lot (déclencheur
      // contrat_recurrent_engagement_restant, qui précède dans l'ordre des noms).
      assert.equal((await refus([['UPDATE "ContratRecurrent" SET "resiliationTermeLe" = \'2027-02-28\' WHERE "id" = $1', [libre.id]]], 'terme changé, sans facture')).message, BASE.resiliationNoteeFigee);
      for (const [quoi, cols] of [['terme changé', '"resiliationTermeLe" = \'2027-02-28\''], ['choix retiré', '"resiliationJusquAuTerme" = false, "resiliationTermeLe" = NULL']]) {
        assert.equal((await refus([[`UPDATE "ContratRecurrent" SET ${cols} WHERE "id" = $1`, [ct.id]]], quoi)).message, BASE.resiliationFacturee, `${quoi}, après la facture`);
      }
      assert.equal((await refus([['UPDATE "ContratRecurrent" SET "statut" = \'ANNULE\' WHERE "id" = $1', [ct.id]]], 'contrat annulé sous une facture vivante')).message, BASE.contratAnnule);
      // Lignes du contrat : ajout refusé après la facture (ligne commencée au plus tard à la date d'effet, pour passer la garde
      // d'avant le lot) ; clôture avant le terme refusée avec le choix, au terme admise.
      const ajout = inserer('ContratRecurrentLigne', { id: randomUUID(), contratRecurrentId: ct.id, ordre: 9, designation: 'TEST', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 1, periodePrix: 'MOIS', tauxTva: 20, dateDebut: '2025-06-15', createdById: b.secours.id });
      assert.equal((await refus([ajout], 'ligne ajoutée après la facture')).message, BASE.ligneAjoutee);
      const clore = (id, jour) => ['UPDATE "ContratRecurrentLigne" SET "dateFin" = $2 WHERE "id" = $1', [id, jour]];
      assert.equal((await refus([clore(libre.lignes[0].id, '2027-01-30')], 'ligne close la veille du terme')).message, BASE.ligneAvantTerme('31-01-2027'));
      await admis([clore(libre.lignes[0].id, '2027-01-31')], 'ligne close au terme');
      // Échéance créditée : contrat de l'exemple E9 (terme 14-03-2024, effet 10-02-2024), 2024 facturée et émise, non créditée.
      const designation9 = `TEST Annuel base E9 ${b.suffixe()}`;
      const ct9 = await contrat({ dateDebut: '15-03-2023', periodiciteFacturationMois: 12, tauxRemise: '8', dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12, preavisMois: 0, lignes: [b.ligne({ designation: designation9, prixUnitaireHt: '87.37', dateDebut: '15-03-2023' })] });
      const f9 = await factureEmise(ct9.id, '2024-01-01');
      await resilie(ct9.id, { dateDemande: '10-02-2024', dateEffet: '10-02-2024' });
      const [ech] = await b.echeancesDeFacture(f9.id);
      // Crédit noté sans avoir (montant crédité nul, EcheanceCreditee_avoir_ou_rien de #1012), dû recalculé jusqu'à la borne.
      const credit = (extra) => inserer('EcheanceCreditee', { id: randomUUID(), echeanceFactureeId: ech.id, avoirId: null, avoirLigneId: null, effetLe: '2024-02-10', borneLe: '2024-03-14', montantDuHt: '197.06', montantCrediteHt: '0', createdById: b.secours.id, ...extra });
      assert.equal((await refus([credit({ borneLe: '2024-02-10', montantDuHt: '108.10' })], 'borne à la date d’effet d’un contrat jusqu’au terme')).message, BASE.creditee);
      assert.equal((await refus([credit({ borneLe: '2024-02-09' })], 'borne avant la date d’effet', { immediat: false })).constraint, 'EcheanceCreditee_borne_check');
      await admis([credit({})], 'crédit borné au terme, dû dans le montant');
    });
  });
}
