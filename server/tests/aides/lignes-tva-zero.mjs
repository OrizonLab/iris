// Aides communes des tests du sous-lot FE-2b-1, côté serveur : unité et cas de TVA à 0 % des lignes de facture et d'avoir,
// réglages des cas et de la correspondance des unités, listes officielles (cadrage FE-2b v3 du 13-12-2026, jugé « prêt à
// coder » par le contrôleur de cohérence ; § 2, § 4 à § 7, critères C1 à C12 du § 10.1, tests du § 10.2, verrous du § 13).
// Ce fichier n'est pas un fichier de tests (pas de suffixe « .test.mjs ») : le lanceur (run.mjs) ne l'exécute pas. Il sert
// aux fichiers du lot (reglages-tva-zero-unites, lignes-unite-cas-tva-zero, montants-fe2b-invariance, pdf-mention-tva-zero),
// chacun sur sa propre base jetable, ouverte par le banc des tests de K-1b-1 (aides/facture-echeance.mjs), repris sans rien y
// changer : comptes de chaque type, société complète, paramétrage comptable, mentions légales publiées, client complet.
//
// Options du cadrage (§ 12.1) : FE-2b Q1 A (au plus un cas de 0 % par facture, refusé à la création, au PATCH et à
// l'émission) ; Q2 A, réponse de Nelson du 13-12-2026 (« Q2:A ») et correctif FE-2b Q2 A (cadrage v2 du 13-12-2026) : le
// mélange, à 0 %, de lignes avec et sans cas est refusé à la création d'un brouillon saisi (400) et à l'émission (409), et non
// au PATCH d'une ligne (MQ-3) ; la mention s'imprime une fois sous « TVA 0 % sur … » si toutes les lignes à 0 % portent le
// cas, sous chaque ligne qui la porte pour une pièce émise avant le correctif (règle 4 : sans portée faute de données
// réelles) ; Q3 B (unité non imprimée) et Q4 B (unité d'une ligne d'échéance vide à la création), appliquées jusqu'à leurs
// lots (depuis le lot « PDF des factures et des avoirs », Q3 A : l'unité s'imprime après la quantité) ; M-13 (« le refus de deux catégories de TVA au même taux reste actif dès maintenant », « Oui » de Nelson du
// 13-12-2026 : le refus d'un second cas sur une facture agit sans réglage). FE-2d-1 (cadrage v2 du 13-12-2026, § 2.1 et
// § 2.5) : une ligne à 0 % sans cas refuse l'émission (409, avant la séquence), sans réglage (réponse de Nelson du
// 13-12-2026 : « Refus toujours actif », option (b)) ; textes des refus réécrits (N-24 et N6 de #881, choix par défaut, à
// confirmer).
//
// Il porte, en un seul endroit, le contrat de l'API que les tests exigent. Écrit avant le code d'après le cadrage seul, il a été
// confronté au code du lot une fois celui-ci livré (13-12-2026). Chemins et champs viennent du cadrage (§ 2.1, § 2.3, § 4.2,
// § 4.3, § 7). Les statuts que le cadrage ne fixe pas, la forme des réponses et les noms des exports sont ceux du code, vérifiés
// par les tests du lot : ils restent nommés ici, en un seul endroit, pour qu'un changement du code s'y lise. Un écart à venir
// se corrige ici et se signale dans le compte rendu des tests, sans affaiblir un attendu.
import assert from 'node:assert/strict';
import { REFUS, fr, randomUUID } from './facture-echeance.mjs';

// ---------------------------------------------------------------------------------------------------------------------
// Contrat de l'API (cadrage § 7)
// ---------------------------------------------------------------------------------------------------------------------
export const ROUTES_FE2B = {
  casActifs: '/cas-tva-zero/actifs',
  cas: '/cas-tva-zero',
  unCas: (id) => `/cas-tva-zero/${id}`,
  correspondances: '/correspondances-unites',
  uneCorrespondance: (id) => `/correspondances-unites/${id}`,
  listes: '/listes-officielles',
  ligne: (factureId, ligneId) => `/factures/${factureId}/lignes/${ligneId}`,
};

// Colonnes ajoutées à FactureLigne (§ 4.1) : les deux choisies sur le brouillon, puis les cinq copies posées à l'émission.
export const CHOIX_LIGNE = ['unite', 'casTvaZeroId'];
export const COPIES_LIGNE = ['uniteCode', 'tvaCategorie', 'tvaMotifCode', 'tvaMotifTexte', 'tvaMention'];
export const COLONNES_LOT = [...CHOIX_LIGNE, ...COPIES_LIGNE];
export const COPIES_NULLES = Object.fromEntries(COPIES_LIGNE.map((c) => [c, null]));
// Champs d'un cas (§ 4.2), nommés comme les copies de la ligne.
export const CHAMPS_CAS = ['libelle', 'tvaCategorie', 'tvaMotifCode', 'tvaMotifTexte', 'tvaMention'];

// Statuts que le cadrage ne fixe pas, choisis par le code et vérifiés par les tests du lot :
//  - contrôle de version d'un cas « comme les règles TVA » (§ 4.2, comptabilite/routes.ts:398-400) : version absente 400,
//    version périmée 409 ;
//  - libellé de cas ou unité déjà pris (colonnes `@unique`) : 409 ;
//  - suppression d'une correspondance : 204, sans corps ;
//  - cas inactif ou inconnu choisi sur une ligne : 400 à la création (ligne invalide), 400 au PATCH (donnée saisie invalide) ;
//  - cas choisi sur une ligne dont le taux n'est pas 0 % : 400 à la création (C5) comme au PATCH.
export const STATUTS = {
  versionManquante: 400,
  versionPerimee: 409,
  doublon: 409,
  suppression: 204,
  casInactifCreation: 400,
  casInactifPatch: 400,
  casSurTauxNonNul: 400,
};

// Messages déjà fixés par le code existant (gardes, 404 des factures, 401) ; les refus nouveaux du lot ne sont pas fixés par le
// cadrage : les tests vérifient leur statut, un message non vide, et l'absence de toute écriture.
export const MESSAGES = {
  admin: 'Accès réservé aux administrateurs',
  gestion: REFUS.garde,
  introuvable: REFUS.factureIntrouvable,
  authentification: REFUS.authentification,
  session: REFUS.session,
  // Déclencheur facture_ligne_figee (migration 20261018120000).
  lignesFigees: 'Les lignes d’une facture émise sont immuables.',
  // Rejeu d'un avoir partiel pour une autre demande (factures/routes.ts, repondreExistant).
  cleDejaServie: 'Cette clé d’envoi a déjà servi pour une autre demande d’avoir : rouvrez le formulaire.',
  emissionNonBrouillon: REFUS.emissionNonBrouillon,
  // Textes réécrits par FE-2d-1 (cadrage FE-2d-1 v2 du 13-12-2026, § 2.5 : propositions N-24 et N6 de l'avis de
  // l'expert-comptable sur #880, issue #881 ; choix par défaut, à confirmer ; apostrophe typographique). Le remède ne suggère
  // plus de poser « le même cas » sur une ligne qu'il ne justifie pas (N-24), et les deux refus disent la même chose (N6).
  // Refus d'un second cas (FE-2b Q1 A ; M-13) : création 400, PATCH et émission 409.
  plusieursCas: 'Une facture porte au plus un cas de TVA à 0 % : indiquez sur chaque ligne à 0 % le cas qui la justifie (le même pour toute la facture), ou facturez à part l’opération qui relève d’un autre cas.',
  // Refus du mélange, à 0 %, de lignes avec et sans cas (correctif FE-2b Q2 A) : création d'un brouillon saisi 400, émission 409.
  melangeCas: 'Une facture ne mêle pas, à 0 %, des lignes avec et sans cas de TVA à 0 % : indiquez sur chaque ligne à 0 % le cas qui la justifie (le même pour toute la facture), ou facturez à part l’opération qui relève d’un autre cas.',
  // FE-2d-1 (cadrage v2, § 2.1 ; réponse de Nelson du 13-12-2026, « Refus toujours actif » : sans réglage, par exception à
  // FE-2 Q1 A sur le modèle de QF-4) : une ligne à 0 % au moins sans cas refuse l'émission (409, avant la séquence), après le refus d'un
  // second cas puis celui du mélange. Aucun refus à la création ni au PATCH d'une ligne. Texte soumis à l'avis.
  sansCas: 'Chaque ligne à 0 % porte le cas de TVA à 0 % qui la justifie : indiquez-le (le même pour toute la facture) ; si aucun cas ne convient, l’administration l’ajoute dans « TVA à 0 % et unités ».',
};

// Action du journal de la facture pour le PATCH d'une ligne (§ 2.3, N14 du contrôle).
export const ACTION_LIGNE = 'MODIFICATION_BROUILLON_LIGNE';

// Texte comparé sans les espaces insécables ni fines (U+00A0, U+202F) et avec l'apostrophe droite : le libellé du journal et le
// détail peuvent les porter (« Cas de TVA à 0 % « … » »), le cadrage les écrit avec des espaces ordinaires.
export const normal = (texte) => String(texte ?? '').replace(/[  ]/g, ' ').replace(/’/g, '\'').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------------------------------------------------
// Données d'essai. « Cas A », « cas B » et « AE-BTP » sont des libellés de test, non des valeurs fiscales (§ 6) ; aucun contenu
// proposé à l'installation (§ 5) n'est présenté ici comme une règle : chaque test saisit ses propres cas et correspondances.
// ---------------------------------------------------------------------------------------------------------------------
// Code VATEX de chaque catégorie, choisi parmi les paires sourcées du § 4.2 (un code réservé à sa catégorie).
export const CODE_DE_CATEGORIE = { E: 'VATEX-EU-D', AE: 'VATEX-EU-AE', K: 'VATEX-EU-IC', G: 'VATEX-EU-G', O: 'VATEX-EU-O' };
export function donneesCas(suffixe, categorie = 'AE', extra = {}) {
  const motif = categorie === 'Z' ? { tvaMotifCode: null, tvaMotifTexte: null } : { tvaMotifCode: CODE_DE_CATEGORIE[categorie], tvaMotifTexte: `TEST motif d’essai ${categorie} ${suffixe}` };
  // La mention d'un cas AE contient « Autoliquidation » (N-2) ; les autres mentions aussi n'en gênent aucune.
  return { libelle: `TEST Cas ${categorie} ${suffixe}`, tvaCategorie: categorie, ...motif, tvaMention: `TEST Autoliquidation : mention d’essai ${categorie} ${suffixe}`, ...extra };
}

// Ligne de facture saisie : `unite` et `casTvaZeroId` ne sont envoyés que s'ils sont donnés, pour que la série « sans unité ni
// cas » envoie exactement le corps d'avant le lot.
export function ligneSaisie({ designation, quantite, prixUnitaireHt, tauxTva, nature = 'PRESTATION', unite, casTvaZeroId }) {
  return { designation, nature, quantite, prixUnitaireHt, tauxTva, ...(unite !== undefined ? { unite } : {}), ...(casTvaZeroId !== undefined ? { casTvaZeroId } : {}) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Outils liés à un banc (aides/facture-echeance.mjs, `banc`)
// ---------------------------------------------------------------------------------------------------------------------
export function outilsFe2b(b) {
  const o = {};
  const sa = () => b.par('SA');

  // --- Refus ---
  // Refus sans écriture (b.refuse : statut, puis empreinte de toute la base inchangée) ; le message, quand le cadrage ne le fixe
  // pas, est seulement exigé non vide.
  o.refus = async (appel, statut, quoi, message) => {
    const res = await b.refuse(appel, statut, message, quoi);
    assert.equal(typeof res.body?.error, 'string', `${quoi} : message d’erreur attendu (${JSON.stringify(res.body)})`);
    assert.ok(res.body.error.trim().length > 0, `${quoi} : message d’erreur vide`);
    return res;
  };

  // --- Cas de TVA à 0 % ---
  o.ecrireCas = (corps, auth = sa()) => b.appeler('post', ROUTES_FE2B.cas, corps, auth);
  o.creerCas = async (categorie = 'AE', extra = {}, auth = sa()) => b.ok(o.ecrireCas(donneesCas(b.suffixe(), categorie, extra), auth), 201);
  // PUT complet (§ 7) : chaque appel envoie l'état entier du cas, avec `actif` et `expectedUpdatedAt`. Le code admet aussi un corps
  // partiel (un champ absent garde sa valeur) : il reçoit ici les mêmes valeurs dans les deux lectures.
  o.corpsPut = (cas, changements = {}) => ({ ...Object.fromEntries(CHAMPS_CAS.map((c) => [c, cas[c]])), actif: cas.actif, expectedUpdatedAt: cas.updatedAt, ...changements });
  o.putCas = (cas, changements = {}, auth = sa()) => b.appeler('put', ROUTES_FE2B.unCas(cas.id), o.corpsPut(cas, changements), auth);
  o.modifierCas = async (cas, changements, auth = sa()) => b.ok(o.putCas(cas, changements, auth));
  o.desactiver = (cas, auth = sa()) => o.putCas(cas, { actif: false }, auth);
  o.reactiver = (cas, auth = sa()) => o.putCas(cas, { actif: true }, auth);
  // Cas relu en base (SQL brut, indépendant du client Prisma).
  o.casEnBase = async (id) => (await b.sql.query('SELECT "id", "libelle", "tvaCategorie", "tvaMotifCode", "tvaMotifTexte", "tvaMention", "actif" FROM "CasTvaZero" WHERE "id" = $1', [id])).rows[0];
  o.nombreDeCas = async () => Number((await b.sql.query('SELECT count(*)::int AS n FROM "CasTvaZero"')).rows[0].n);

  // --- Correspondance des unités ---
  o.ecrireCorrespondance = (unite, uniteCode, auth = sa()) => b.appeler('post', ROUTES_FE2B.correspondances, { unite, uniteCode }, auth);
  o.creerCorrespondance = async (unite, uniteCode, auth = sa()) => b.ok(o.ecrireCorrespondance(unite, uniteCode, auth), 201);
  o.modifierCorrespondance = (id, unite, uniteCode, auth = sa()) => b.appeler('put', ROUTES_FE2B.uneCorrespondance(id), { unite, uniteCode }, auth);
  o.supprimerCorrespondance = (id, auth = sa()) => b.appeler('delete', ROUTES_FE2B.uneCorrespondance(id), undefined, auth);
  o.correspondancesEnBase = async () => (await b.sql.query('SELECT "id", "unite", "uniteCode" FROM "CorrespondanceUnite" ORDER BY "unite"')).rows;
  // Unités d'essai propres à un test : la correspondance est unique par unité, la base est partagée par les tests d'un fichier.
  o.unite = (nom) => `${nom}-${b.suffixe()}`.slice(0, 40);

  // --- Factures ---
  // Brouillon hors affaire saisi par POST /api/factures (origine la plus simple, § 2.2 : la règle est la même pour chantier,
  // intervention et contrat).
  o.creerBrouillon = (lignes, auth = sa(), client = b.client) => b.appeler('post', '/factures', {
    clientId: client.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST facture hors affaire FE-2b-1', lignes,
  }, auth);
  o.brouillon = async (lignes, auth = sa(), client = b.client) => b.ok(o.creerBrouillon(lignes, auth, client), 201);
  o.patch = (factureId, ligneId, corps, auth = sa()) => b.appeler('patch', ROUTES_FE2B.ligne(factureId, ligneId), corps, auth);
  // Lignes relues en base, colonnes du lot comprises (montants en texte : aucun flottant).
  o.lignes = async (factureId) => (await b.sql.query(`SELECT "id", "ordre", "designation", "nature", "quantite"::text, "prixUnitaireHt"::text, "tauxTva"::text,
    "totalHt"::text, "totalTtc"::text, "unite", "casTvaZeroId", "uniteCode", "tvaCategorie", "tvaMotifCode", "tvaMotifTexte", "tvaMention"
    FROM "FactureLigne" WHERE "factureId" = $1 ORDER BY "ordre"`, [factureId])).rows;
  // Colonnes du lot d'une ligne, et ses copies seules.
  o.choixEtCopies = (ligne) => Object.fromEntries(COLONNES_LOT.map((c) => [c, ligne[c]]));
  o.copies = (ligne) => Object.fromEntries(COPIES_LIGNE.map((c) => [c, ligne[c]]));
  // Copies attendues d'une ligne qui porte le cas `cas` (valeurs du cas), avec le code d'unité `uniteCode`.
  o.copiesDuCas = (cas, uniteCode = null) => ({ uniteCode, tvaCategorie: cas.tvaCategorie, tvaMotifCode: cas.tvaMotifCode, tvaMotifTexte: cas.tvaMotifTexte, tvaMention: cas.tvaMention });
  o.facturesDuClient = async (clientId) => Number((await b.sql.query('SELECT count(*)::int AS n FROM "Facture" WHERE "clientId" = $1', [clientId])).rows[0].n);
  o.avoirsDe = async (factureId) => (await b.sql.query('SELECT "id", "numero", "estAvoirAnnulation", "cleEnvoi" FROM "Facture" WHERE "factureOrigineId" = $1 ORDER BY "createdAt", "id"', [factureId])).rows;
  o.avoirPartiel = (factureId, lignes, extra = {}, auth = sa()) => b.appeler('post', `/factures/${factureId}/avoirs`, { lignes, ...extra }, auth);
  o.annee = () => Number(b.jour.slice(0, 4));

  // --- Journal d'administration (type PARAMETRES, § 5) ---
  o.instant = async () => (await b.sql.query('SELECT clock_timestamp() AS t')).rows[0].t;
  o.journalAdmin = async (depuis) => (await b.sql.query(`SELECT "id", "domaine", "type", "action", "cibleId", "cibleLibelle", "avant", "apres", "auteurId"
    FROM "JournalAdministration" WHERE "createdAt" >= $1 ORDER BY "createdAt", "id"`, [depuis])).rows;

  // --- Clé d'intégration (toute la liste des scopes) : refusée par requireAuth sur les routes de session ---
  o.cleIntegration = async () => {
    const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
    return b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé FE-2b-1 ${b.suffixe()}`, scopes }), 201);
  };

  // --- Facture au temps passé (§ 2.2 : la ligne reprend DevisLigne.unite) ---
  // Préparée une fois par fichier (`preparerTempsPasse` dans un `before`) : pas et minimum de 15 minutes figés sur chaque devis,
  // main d'œuvre du catalogue (unité « heure », catalogue/main-oeuvre.ts), technicien affecté qui saisit ses heures.
  let tp = null;
  o.preparerTempsPasse = async ({ prixHeure = '45', tauxTva = '20' } = {}) => {
    await b.ok(b.appeler('put', '/parametres', { pasTempsPasseMinutes: 15, tempsMinimumMinutes: 15 }));
    const mo = await b.ok(b.appeler('post', '/catalogue/prestations', {
      estMainOeuvre: true, reference: `TEST-FE2B1-${b.suffixe()}`, nom: `TEST FE-2b-1 main d’œuvre ${b.suffixe()}`, tauxTva,
      prixVenteHt: prixHeure, prixJourHorsContratHt: '0', prixHeureSousContratHt: '0', prixJourSousContratHt: '0', heuresParJour: '7',
    }), 201);
    const s = b.suffixe();
    const compte = await b.prisma.user.create({ data: { email: `fe2b1.tech-saisie.${s}@iris.test`, name: `TEST FE-2b-1 technicien ${s}`, role: 'TECHNICIEN' } });
    const intervenant = await b.prisma.intervenant.create({ data: { nom: `TEST FE-2b-1 technicien ${s}`, role: 'Technicien', tauxHoraireCharge: 40, userId: compte.id } });
    tp = { mo, intervenantId: intervenant.id, auth: b.entete(b.jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
    return tp;
  };
  // Intervention au temps passé terminée, `heures` saisies : devis d'une ligne au temps passé (main d'œuvre) suivie de `autres`
  // lignes ordinaires (unité saisie sur le devis), signé et converti.
  o.interventionTempsPasse = async (objet, heures, autres = []) => {
    assert.ok(tp, 'preparerTempsPasse doit être appelé dans un before');
    const devis = await b.ok(b.appeler('post', '/devis', { clientId: b.client.id, objet: `TEST FE-2b-1 ${objet} ${b.suffixe()}`, auTempsPasse: true, lignes: [
      { tempsPasse: true, designation: `TEST FE-2b-1 main d’œuvre ${objet}`, quantite: 0.25, tarifTempsPasse: 'HORS_CONTRAT', catalogueFamille: 'prestations', catalogueId: tp.mo.id },
      ...autres,
    ] }), 201);
    await b.ok(b.appeler('post', `/devis/${devis.id}/signature`, { signataire: `TEST signataire ${objet}`, confirme: true }), 201);
    const intervention = await b.ok(b.appeler('post', `/devis/${devis.id}/convertir`, { cible: 'INTERVENTION' }), 201);
    assert.equal(intervention.auTempsPasse, true);
    await b.prisma.interventionAffectation.create({ data: { interventionId: intervention.id, intervenantId: tp.intervenantId } });
    await b.ok(b.appeler('post', `/interventions/${intervention.id}/couts/heures`, { date: fr(b.jour), nbrHeures: Number(heures) }, tp.auth), 201);
    await b.ok(b.appeler('patch', `/interventions/${intervention.id}/statut`, { statut: 'PLANIFIEE' }));
    await b.ok(b.appeler('patch', `/interventions/${intervention.id}/statut`, { statut: 'EN_COURS' }));
    await b.ok(b.appeler('post', `/interventions/${intervention.id}/rapports`, { contenu: `TEST compte rendu FE-2b-1 ${objet}`, cleEnvoi: randomUUID() }), 201);
    const fin = await b.ok(b.appeler('patch', `/interventions/${intervention.id}/statut`, { statut: 'TERMINEE', motifSansSignature: 'CLIENT_ABSENT' }));
    assert.equal(fin.statut, 'TERMINEE');
    return { devis, intervention };
  };
  // Facture au temps passé de l'intervention, créée au total HT de son aperçu.
  o.factureTempsPasse = async (interventionId, auth = sa()) => {
    const apercu = await b.ok(b.appeler('get', `/interventions/${interventionId}/facture-temps-passe`, undefined, auth));
    return b.ok(b.appeler('post', `/interventions/${interventionId}/facture-temps-passe`, { dateEmission: fr(b.jour), dateEcheance: fr(b.jour), totalHtAttendu: apercu.totalHt }, auth), 201);
  };

  return o;
}

// ---------------------------------------------------------------------------------------------------------------------
// Listes officielles gardées dans le code (§ 4.4)
// ---------------------------------------------------------------------------------------------------------------------
// Le cadrage nomme le fichier « par exemple » `server/src/commun/listesFacturationElectronique.ts`. Noms des exports : ceux du
// code, vérifiés par listes-facturation-electronique.test.mjs. `vatex` : les 88 codes retenus ; `vatexCas` : les 87 admis pour
// un cas ; `categories` : les sept de BR-FR-15 ; `categoriesCas` : les six admises pour un cas (sans S) ; `paires` : code
// VATEX → catégorie.
export const FICHIER_LISTES = 'src/commun/listesFacturationElectronique.ts';
export const MODULE_LISTES = '../../dist/src/commun/listesFacturationElectronique.js';
export const NOMS_LISTES = {
  unites: 'CODES_UNITE', vatex: 'CODES_VATEX', vatexCas: 'CODES_VATEX_CAS', categories: 'CATEGORIES_TVA', categoriesCas: 'CATEGORIES_TVA_CAS', paires: 'PAIRES_VATEX_CATEGORIE',
};
// Paires lues sous l'une des formes usuelles (objet code → catégorie, Map, tableau de couples ou d'objets
// { tvaMotifCode, tvaCategorie }), rendues en objet trié par code ; toute autre forme fait échouer le test.
export function normaliserPaires(paires) {
  let couples;
  if (paires instanceof Map) couples = [...paires.entries()];
  else if (Array.isArray(paires)) couples = paires.map((p) => (Array.isArray(p) ? p : [p?.tvaMotifCode ?? p?.code, p?.tvaCategorie ?? p?.categorie]));
  else if (paires && typeof paires === 'object') couples = Object.entries(paires);
  else assert.fail(`paires catégorie ↔ code : forme inattendue (${JSON.stringify(paires)})`);
  for (const [code, categorie] of couples) assert.ok(typeof code === 'string' && typeof categorie === 'string', `paire illisible : ${JSON.stringify([code, categorie])}`);
  return Object.fromEntries(couples.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
export async function chargerListes() {
  const module = await import(MODULE_LISTES);
  const lu = {};
  for (const [cle, nom] of Object.entries(NOMS_LISTES)) {
    assert.ok(nom in module, `${FICHIER_LISTES} : export ${nom} absent (exports : ${Object.keys(module).join(', ')})`);
    lu[cle] = module[nom];
  }
  lu.paires = normaliserPaires(lu.paires);
  return lu;
}
// Paires sourcées dans [A] et citées par l'avis du 13-12-2026 (§ 4.2 du cadrage, N-2) : code réservé → sa catégorie.
export const PAIRES_AVIS = {
  'VATEX-EU-AE': 'AE', 'VATEX-EU-D': 'E', 'VATEX-EU-F': 'E', 'VATEX-EU-G': 'G', 'VATEX-EU-I': 'E', 'VATEX-EU-IC': 'K', 'VATEX-EU-J': 'E', 'VATEX-EU-O': 'O',
};
export const CATEGORIES_CAS = ['AE', 'E', 'G', 'K', 'O', 'Z'];

// Insertion SQL d'un cas (fixture des tests en base : la table et ses colonnes sont celles du § 4.2 ; `updatedAt` n'a pas de
// valeur par défaut en base, Prisma la pose).
export function insererCasSql(id, { libelle, tvaCategorie = 'AE', tvaMotifCode = 'VATEX-EU-AE', tvaMotifTexte = 'TEST motif SQL', tvaMention = 'TEST Autoliquidation SQL', actif = true } = {}) {
  return [`INSERT INTO "CasTvaZero" ("id", "libelle", "tvaCategorie", "tvaMotifCode", "tvaMotifTexte", "tvaMention", "actif", "updatedAt")
    VALUES ($1, $2, $3, $4, $5, $6, $7, now())`, [id, libelle, tvaCategorie, tvaMotifCode, tvaMotifTexte, tvaMention, actif]];
}
