// Aides communes des tests du sous-lot FE-2c-1, côté serveur : en-tête de la facture (période et date de la prestation sur
// toute facture, catégorie d'opération, référence du bon de commande, lieu d'exécution) et indemnité forfaitaire des mentions
// légales (cadrage FE-2c v2 du 13-12-2026, § 2.1 à § 2.8, critères du § 7, tests du § 8.1 ; contrat de l'API transmis par
// Claude Code au rédacteur des tests le 13-12-2026, amendé le même jour après l'avis de l'expert-comptable : préremplissage
// d'une intervention par ses heures puis son planning, d'un chantier terminé seulement, libellé « Référence du bon de
// commande » ; messages exacts transmis avec le code). Ce fichier n'est pas un fichier de tests (pas de suffixe
// « .test.mjs ») : le lanceur (run.mjs) ne l'exécute pas. Il sert aux fichiers du lot (en-tete-facture,
// mentions-legales-indemnite, montants-fe2c-invariance ; depuis FE-2c-1b, date-prestation-particulier et
// impression-reference-indemnite), chacun sur sa propre base jetable, ouverte par le banc de K-1b-1
// (aides/facture-echeance.mjs) : comptes de chaque type, société complète (fuseau de Paris), paramétrage comptable, mentions
// légales publiées, client professionnel complet.
//
// Il porte, en un seul endroit, le contrat de l'API que les tests exigent : un écart entre le code et le cadrage se corrige
// ici et se signale dans le compte rendu des tests, sans affaiblir un attendu.
import assert from 'node:assert/strict';
import { REFUS, fr } from './facture-echeance.mjs';

// ---------------------------------------------------------------------------------------------------------------------
// Contrat de l'API
// ---------------------------------------------------------------------------------------------------------------------
// Colonnes nouvelles de `Facture` (§ 2.7) : la catégorie, la référence, puis les six colonnes du lieu d'exécution.
export const COLONNES_LIEU = [
  'lieuExecutionAdresse', 'lieuExecutionComplementAdresse', 'lieuExecutionCodePostal', 'lieuExecutionVille', 'lieuExecutionCodePays', 'lieuExecutionTexte',
];
export const COLONNES_LOT = ['categorieOperation', 'referenceAchat', ...COLONNES_LIEU];
// Champs d'en-tête recopiés par un avoir (§ 2.6) : la période, la date, et les huit colonnes nouvelles.
export const CHAMPS_EN_TETE = ['periodeDebut', 'periodeFin', 'datePrestation', ...COLONNES_LOT];
export const LIEU_NUL = Object.fromEntries(COLONNES_LIEU.map((c) => [c, null]));
export const EN_TETE_NUL = Object.fromEntries(CHAMPS_EN_TETE.map((c) => [c, null]));

// Libellés de la catégorie (BT-23), au journal. Depuis FE-2c-1b (« Qf-3:A »), aucun refus ne les cite : le choix se pose sur
// tout brouillon.
export const LIBELLES_CATEGORIE = { B: 'Livraison de biens', S: 'Prestation de services', M: 'Livraison de biens et prestation de services' };

// Messages exacts (apostrophe typographique), transmis avec le code le 13-12-2026, ou du code existant.
export const MESSAGES = {
  // Déclencheurs existants, étendus par la migration du lot.
  figee: 'Les mentions et liens figés d’une facture émise sont immuables.',
  versionFigee: 'Une version légale publiée est immuable.',
  // Route du brouillon : inchangés depuis K-1b.
  seulBrouillon: REFUS.seulBrouillon,
  inchange: 'Le brouillon est inchangé.',
  introuvable: REFUS.factureIntrouvable,
  garde: REFUS.garde,
  dates: REFUS.dates,
  datePrestationHorsPeriode: REFUS.datePrestationHorsPeriode,
  periodeInversee: 'La période couverte commence au plus tard le jour où elle finit.',
  // Route du brouillon : nouveaux (FE-2c-1).
  // Lot K-6d-1 : la location financée liée d'un brouillon hors affaire se modifie aussi par cette route (`locationFinanceeId`).
  cles: 'Seules la période couverte, la date de la prestation, la référence du bon de commande, la catégorie d’opération, la date de la facture, l’échéance de paiement et la location financée d’un brouillon se modifient ici.',
  vide: 'Aucune modification : indiquez la période couverte, la date de la prestation, la référence du bon de commande, la catégorie d’opération, la date de la facture, l’échéance de paiement ou la location financée.',
  datesHorsEcheance: 'La date de la facture et l’échéance de paiement ne se modifient ici que sur le brouillon d’une facture d’échéance d’un contrat récurrent.',
  dateObligatoireEcheance: 'La période couverte, la date de la prestation, la date de la facture et l’échéance de paiement d’une facture d’échéance sont obligatoires.',
  periodePaire: 'La période couverte se donne par ses deux bornes, début et fin, ou pas du tout.',
  referenceTexte: 'La référence du bon de commande doit être un texte.',
  referenceLongueur: 'La référence du bon de commande compte au plus 100 caractères.',
  referenceControle: 'La référence du bon de commande ne doit pas contenir de caractère de contrôle.',
  categorieValeur: 'La catégorie d’opération est B (livraison de biens), S (prestation de services) ou M (les deux).',
  // Émission (FE-2c-1b ; « Qf-4: A », « QF-4: ok » et « QB-1: B » de Nelson du 13-12-2026 ; message de MC-21, choix par défaut,
  // à confirmer, cadrage FE-2c-1b v2, périmètre 3).
  datePrestationParticulier: 'La facture d’un client particulier doit porter la date de la prestation : renseignez-la sur le brouillon avant de l’émettre.',
  // Mentions légales (§ 2.5 ; Q10 A).
  mentionsObligatoires: 'Les mentions, les CGV, les pénalités, les conditions d’escompte et l’indemnité forfaitaire sont obligatoires.',
};

// Journal de la facture (§ 2.1 ; MC-4) : action et libellés de chaque champ, dans l'ordre du détail (periodeDebut,
// periodeFin, datePrestation, dateEmission, dateEcheance, referenceAchat, categorieOperation).
export const ACTION_BROUILLON = 'MODIFICATION_BROUILLON';
export const ACTION_BROUILLON_ECHEANCE = 'MODIFICATION_BROUILLON_ECHEANCE';
export const LIBELLES = {
  periodeDebut: 'Début de la période couverte',
  periodeFin: 'Fin de la période couverte',
  datePrestation: 'Date de la prestation',
  dateEmission: 'Date de la facture',
  dateEcheance: 'Échéance de paiement',
  referenceAchat: 'Référence du bon de commande',
  categorieOperation: 'Catégorie d’opération',
};
// Une partie du détail : « <libellé> : <avant> → <après> », « — » pour une valeur vide (dates déjà en JJ-MM-AAAA).
export const partie = (champ, avant, apres) => `${LIBELLES[champ]} : ${avant ?? '—'} → ${apres ?? '—'}`;
export const detail = (...lesParties) => lesParties.join(' ; ');

// Impression (§ 2.4, NC-3 ; MC-7) : « Lieu des travaux : <adresse> », sur une ligne, morceaux séparés par « , », sans
// « France ».
export const LIEU_DES_TRAVAUX = 'Lieu des travaux';
export const ligneLieu = (morceaux) => `${LIEU_DES_TRAVAUX} : ${morceaux.filter(Boolean).join(', ')}`;
export const ligneLieuSite = (site, libellePays = null) => ligneLieu([site.adresse, site.complementAdresse, `${site.codePostal} ${site.ville}`, libellePays]);

// FE-2c-1b (« QF-1: A » de Nelson du 13-12-2026 ; cadrage FE-2c-1b v2, périmètre 2) : ligne de la référence du bon de commande
// (libellé de la norme, MC-11) et ligne de l'indemnité forfaitaire (libellé de l'écran des mentions, MC-20), choix d'affichage
// par défaut, à confirmer.
export const ligneReference = (reference) => `Référence du bon de commande : ${reference}`;
export const LIBELLE_INDEMNITE = 'Indemnité forfaitaire pour frais de recouvrement';
export const ligneIndemnite = (texte) => `${LIBELLE_INDEMNITE} : ${texte}`;
// Signal du lieu des travaux du brouillon d'un particulier (`signalLieuTravaux` de GET /api/factures), apostrophe
// typographique. FE-2d-1 (QF-2 A de Nelson du 13-12-2026) : textes du chantier (cadrage FE-2d-1 v2, § 2.4) ; lot QL-1 (option
// « Rappel et site du contrat » de la carte QL-1, choisie par Nelson le 14-12-2026 ; cadrage QL-1, section 7, « Textes ») :
// textes de l'intervention et du contrat de maintenance repris de l'avis de l'expert-comptable sur #884 (N-28), qui
// remplacent ceux de FE-2d-1 ; textes de l'échéance sur ce modèle ; rappel du hors affaire repris de l'avis (option B de
// QL-1). Choix par défaut, à confirmer. Lot QL-2 (réponse de Nelson du 14-12-2026 à la carte QL-2, option « Lot pour renseigner
// le site après » ; cadrage QL-2, section 3.4) : les textes de l'intervention, du contrat de maintenance et de l'échéance « sans
// site » disent désormais le remède, sur le modèle du chantier (« Renseigner le site », puis la suite d'avant) ; textes du code
// livré, soumis à l'avis de l'expert-comptable (N-28), choix par défaut, à confirmer.
const SUITE_SANS_LIEU = 'la facture n’imprimera que l’adresse du client, ce qui ne suffit que si les travaux y ont été exécutés.';
export const SIGNAL_LIEU = {
  INTERVENTION: `Lieu des travaux absent : l’intervention n’a pas de site ; renseignez-le sur l’intervention (« Renseigner le site »), sinon ${SUITE_SANS_LIEU}`,
  CONTRAT: `Lieu des travaux absent : le contrat de maintenance n’a pas de site ; renseignez-le sur le contrat (« Renseigner le site »), sinon ${SUITE_SANS_LIEU}`,
  CHANTIER: 'Lieu des travaux absent : renseignez l’adresse du chantier avant d’émettre.',
  ECHEANCE_SANS_CONTRAT_MAINTENANCE: `Lieu des travaux absent : aucun contrat de maintenance n’est rattaché au contrat récurrent (rattachez celui des visites) ; ${SUITE_SANS_LIEU}`,
  ECHEANCE_SANS_SITE: `Lieu des travaux absent : le contrat de maintenance rattaché au contrat récurrent n’a pas de site ; renseignez-le sur le contrat de maintenance (« Renseigner le site ») ou rattachez un contrat de maintenance qui en a un, sinon ${SUITE_SANS_LIEU}`,
  HORS_AFFAIRE: 'Si cette facture porte des travaux exécutés ailleurs qu’à l’adresse du client, facturez-les depuis l’intervention, le contrat de maintenance ou le chantier qui porte ce lieu.',
};

// Origines dont la facture d'un particulier exige la date de la prestation (MC-18 confirmée par « QF-4: ok », étendue par
// « QB-1: B ») ; la facture d'échéance d'un contrat récurrent n'en est pas (règles K-1b).
export const ORIGINES_DATE_EXIGEE = ['HORS_AFFAIRE', 'INTERVENTION', 'CONTRAT', 'CHANTIER'];

// Mentions légales : les cinq textes d'une version nouvelle (Q10 A).
export const TEXTES_MENTIONS = ['mentions', 'cgv', 'penalites', 'escompte', 'indemniteForfaitaire'];

// ---------------------------------------------------------------------------------------------------------------------
// Outils liés à un banc (aides/facture-echeance.mjs, `banc`)
// ---------------------------------------------------------------------------------------------------------------------
export function outilsFe2c(b) {
  const o = {};
  const sa = () => b.par('SA');
  o.sa = sa;
  o.minuit = (jourIso) => new Date(`${jourIso}T00:00:00.000Z`);

  // --- Refus : statut, message exact (s'il est donné), rien d'écrit (empreinte de toute la base) ---
  o.refus = (appel, statut, quoi, message) => b.refuse(appel, statut, message, quoi);

  // --- Clients et sites ---
  // Client professionnel (raison sociale et SIREN tiré au hasard, sans type) ou particulier (nom complet, sans SIREN), et ses
  // sites, créés par l'API dans l'ordre donné ; chaque site rendu porte ce que l'API a enregistré.
  o.client = async ({ particulier = false, sites = [], libelle = 'client' } = {}) => {
    let client;
    for (let essai = 1; ; essai += 1) {
      const corps = particulier
        ? { raisonSociale: `TEST FE-2c-1 particulier ${libelle} ${b.suffixe()}`, typeClient: 'PARTICULIER' }
        : { raisonSociale: `TEST FE-2c-1 ${libelle} ${b.suffixe()}`, siren: b.sirenLibre() };
      const res = await b.appeler('post', '/clients', corps);
      if (res.status === 409 && essai < 5 && !particulier) continue;
      assert.equal(res.status, 201, JSON.stringify(res.body));
      client = res.body;
      break;
    }
    const crees = [];
    for (const site of sites) crees.push(await b.ok(b.appeler('post', `/clients/${client.id}/sites`, site), 201));
    return { client, sites: crees };
  };
  o.modifierSite = (clientId, siteId, corps) => b.ok(b.appeler('put', `/clients/${clientId}/sites/${siteId}`, corps));
  // Sites types : le site de facturation, et des sites de travaux distincts (en Belgique ou en France, avec complément).
  o.SITE_FACTURATION = { nom: 'TEST Siège FE-2c-1', adresse: '3 rue des Factures', codePostal: '14000', ville: 'Caen', estSiteFacturation: true };
  o.SITE_TRAVAUX_BE = { nom: 'TEST Travaux BE FE-2c-1', adresse: '12 rue du Chantier', complementAdresse: 'Bâtiment B', codePostal: '1000', ville: 'Bruxelles', codePays: 'BE' };
  o.SITE_TRAVAUX_FR = { nom: 'TEST Travaux FR FE-2c-1', adresse: '8 allée des Travaux', complementAdresse: 'Porte 2', codePostal: '50000', ville: 'Saint-Lô' };

  // --- Affaires ---
  o.intervention = async (client, { siteId = null, titre = 'intervention' } = {}) => b.ok(b.appeler('post', '/interventions', {
    clientId: client.id, titre: `TEST FE-2c-1 ${titre} ${b.suffixe()}`, ...(siteId ? { siteId } : {}),
  }), 201);
  // Suite d'une intervention (chaîne `interventionInitialeId`), écrite par Prisma : la route des suites exige une intervention
  // terminée marquée « à suivre » ; la base admet la suite d'une intervention non annulée du même client. Le statut demandé
  // est posé après la création (une suite naît « à planifier »).
  o.suite = async (initiale, { statut = null } = {}) => {
    const suite = await b.prisma.intervention.create({ data: {
      reference: `TEST-FE2C1-${b.suffixe()}`, clientId: initiale.clientId, titre: `TEST FE-2c-1 suite ${b.suffixe()}`, interventionInitialeId: initiale.id,
    } });
    if (statut) await b.prisma.intervention.update({ where: { id: suite.id }, data: { statut } });
    return { ...suite, ...(statut ? { statut } : {}) };
  };
  o.annuler = (intervention) => b.prisma.intervention.update({ where: { id: intervention.id }, data: { statut: 'ANNULEE' } });
  // Événement du planning d'une intervention (un seul par intervention) : premier et dernier jour couverts (inclus), stockés à
  // minuit UTC, comme le planning.
  o.planning = (interventionId, debutIso, finIso) => b.prisma.planningEvent.create({ data: {
    categorie: 'HORS_CHANTIER', dateDebut: o.minuit(debutIso), dateFin: o.minuit(finIso), interventionId, titre: 'TEST FE-2c-1 planning',
  } });
  // Heure saisie sur une intervention : `date` est un jour AAAA-MM-JJ (stocké à minuit UTC, comme la route des heures) ou un
  // instant (Date), comme une saisie d'avant la date seule ; archivée sur demande.
  let intervenantId = null;
  o.heure = async (interventionId, date, { archivee = false } = {}) => {
    if (!intervenantId) {
      intervenantId = (await b.prisma.intervenant.create({ data: { nom: `TEST FE-2c-1 technicien ${b.suffixe()}`, role: 'Technicien', tauxHoraireCharge: 40 } })).id;
    }
    return b.prisma.coutInterventionHeure.create({ data: {
      interventionId, intervenantId, date: date instanceof Date ? date : o.minuit(date), nbrHeures: 1, tauxHoraireApplique: 40, createdById: b.secours.id,
      ...(archivee ? { archivedAt: new Date(), archivedById: b.secours.id, motifArchivage: 'TEST heure archivée FE-2c-1' } : {}),
    } });
  };
  // Chantier écrit par Prisma (la seule porte de l'API est la conversion d'un devis) : jours à minuit UTC, ou instants (Date)
  // pour un début d'avant #130.
  o.chantier = (client, { dateDebut = '2025-02-03', dateFin = null, statut = 'TERMINE', adresse = null } = {}) => b.prisma.chantier.create({ data: {
    nom: `TEST FE-2c-1 chantier ${b.suffixe()}`, client: client.raisonSociale, clientId: client.id, statut, adresse,
    dateDebut: dateDebut instanceof Date ? dateDebut : o.minuit(dateDebut),
    dateFin: dateFin === null ? null : (dateFin instanceof Date ? dateFin : o.minuit(dateFin)),
    budgetGlobalVendu: 1000,
  } });
  o.contrat = async (client, { siteId = null } = {}) => b.ok(b.appeler('post', '/contrats-maintenance', {
    clientId: client.id, titre: `TEST FE-2c-1 contrat ${b.suffixe()}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2025', ...(siteId ? { siteId } : {}),
  }), 201);

  // --- Factures ---
  o.ligne = (nature = 'PRESTATION', extra = {}) => ({ designation: `TEST FE-2c-1 ${nature.toLowerCase()} ${b.suffixe()}`, nature, quantite: 1, prixUnitaireHt: 10, tauxTva: 20, ...extra });
  // Brouillon par POST /api/factures : `affaire` = { origine, id } (INTERVENTION, CHANTIER, CONTRAT), sinon hors affaire.
  o.creerBrouillon = ({ client = b.client, affaire = null, lignes = [o.ligne()], auth = sa(), dateEmission = fr(b.jour) } = {}) => {
    const rattachement = !affaire ? { origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST facture hors affaire FE-2c-1' }
      : affaire.origine === 'INTERVENTION' ? { origine: 'INTERVENTION', interventionId: affaire.id }
        : affaire.origine === 'CHANTIER' ? { origine: 'CHANTIER', chantierId: affaire.id }
          : { origine: 'CONTRAT', contratMaintenanceId: affaire.id };
    return b.appeler('post', '/factures', { clientId: client.id, dateEmission, dateEcheance: dateEmission, ...rattachement, lignes }, auth);
  };
  o.brouillon = async (options = {}) => b.ok(o.creerBrouillon(options), 201);
  o.patch = (factureId, corps, auth = sa()) => b.modifierBrouillon(factureId, corps, auth);
  o.emise = (factureId, auth = sa()) => b.emise(factureId, auth);
  o.avoirTotal = async (factureId, auth = sa()) => (await b.ok(b.avoirTotal(factureId, auth))).avoir;
  o.avoirPartiel = async (factureId, lignes, auth = sa()) => b.ok(b.avoirPartiel(factureId, lignes, auth), 201);

  // --- Lecture directe en base (SQL brut, dates en texte AAAA-MM-JJ) ---
  o.enTete = async (id) => (await b.sql.query(`SELECT "periodeDebut"::text, "periodeFin"::text, "datePrestation"::text, "categorieOperation", "referenceAchat",
    "lieuExecutionAdresse", "lieuExecutionComplementAdresse", "lieuExecutionCodePostal", "lieuExecutionVille", "lieuExecutionCodePays", "lieuExecutionTexte"
    FROM "Facture" WHERE "id" = $1`, [id])).rows[0];
  o.lieu = async (id) => {
    const e = await o.enTete(id);
    return Object.fromEntries(COLONNES_LIEU.map((c) => [c, e[c]]));
  };
  o.dates = async (id) => {
    const e = await o.enTete(id);
    return { periodeDebut: e.periodeDebut, periodeFin: e.periodeFin, datePrestation: e.datePrestation };
  };
  // Lieu attendu : copie structurée d'un site (tel que l'API l'a enregistré).
  o.lieuDuSite = (site) => ({
    lieuExecutionAdresse: site.adresse, lieuExecutionComplementAdresse: site.complementAdresse ?? null, lieuExecutionCodePostal: site.codePostal,
    lieuExecutionVille: site.ville, lieuExecutionCodePays: site.codePays, lieuExecutionTexte: null,
  });
  o.journal = (id) => b.journalEnBase(id);
  o.dernierJournal = async (id) => (await b.journalEnBase(id)).at(-1);
  o.ecritures = async (id) => (await b.sql.query(`SELECT "cle", "compteNum", "debit"::text, "credit"::text FROM "EcritureFacture" WHERE "factureId" = $1 ORDER BY "ordre"`, [id])).rows;
  // Essai SQL en mode réplica (déclencheurs coupés, contraintes CHECK actives), dans une transaction annulée.
  o.essaiReplica = (requetes) => b.essaiSql([['SET LOCAL session_replication_role = replica', []], ...requetes]);
  // Écriture SQL validée en mode réplica : pose une pièce telle qu'une base d'avant le lot la portait.
  o.sqlReplica = async (requetes) => {
    const connexion = await b.pool.connect();
    try {
      await connexion.query('BEGIN');
      await connexion.query('SET LOCAL session_replication_role = replica');
      for (const [texte, valeurs] of requetes) await connexion.query(texte, valeurs);
      await connexion.query('COMMIT');
    } catch (erreur) {
      await connexion.query('ROLLBACK').catch(() => {});
      throw erreur;
    } finally {
      connexion.release();
    }
  };

  // --- Société : fuseau horaire (rétabli par l'appelant) ---
  o.fuseau = (fuseauHoraire) => b.ok(b.appeler('put', '/company', { fuseauHoraire }));

  // --- Journal d'administration ---
  o.instant = async () => (await b.sql.query('SELECT clock_timestamp() AS t')).rows[0].t;
  o.journalAdmin = async (depuis) => (await b.sql.query(`SELECT "id", "domaine", "type", "action", "cibleId", "cibleLibelle", "avant", "apres", "auteurId",
    "createdAt" FROM "JournalAdministration" WHERE "createdAt" >= $1 ORDER BY "createdAt", "id"`, [depuis])).rows;

  // --- Clé d'intégration (toute la liste des scopes) ---
  o.cleIntegration = async () => {
    const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
    return b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé FE-2c-1 ${b.suffixe()}`, scopes }), 201);
  };

  return o;
}
