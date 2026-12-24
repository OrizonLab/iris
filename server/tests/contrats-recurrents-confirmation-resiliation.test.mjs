// Lot (k), sous-lot K-3b-3 : canal de la résiliation d'un contrat récurrent et confirmation notée au client (code de la
// consommation, art. L215-1-1 ; report de N5 de l'audit de #1000 vers K-3b, issue #995). Spécification telle qu'implémentée au
// commit a3123f58 de la branche feat/k3-canal-confirmation-resiliation, lue avec le cadrage révisé du lot (v2, après le contrôle
// de cohérence et l'avis de l'expert-comptable du 24-12-2026 sur le cadrage : R-K3b3-1 à R-K3b3-4, N-K3b3-2 et N-K3b3-4), section
// « Critères observables et tests (B5) », puis corrigée au commit 3e32040d d'après l'avis de l'expert-comptable sur la PR #1029 :
// R-1029-1 (seule la dernière confirmation non annulée de la résiliation en cours, par date d'envoi puis par saisie, fait foi,
// même quand la date d'effet revient à une date déjà annoncée ; refus 409 seulement si elle annonce déjà le dernier jour noté ;
// index unique partiel remplacé par le déclencheur, sous le verrou du contrat ; portée « Remplacée par une confirmation plus
// récente »), R-1029-2, N-1029-1 à N-1029-3 (textes mot pour mot) et N2 du contrôle de cohérence.
//
// Quatre cartes posées à Nelson le 24-12-2026, sans réponse à l'écriture de ces tests : le code applique l'option recommandée de
// chacune (option recommandée appliquée, choix par défaut, à confirmer), et ces tests éprouvent ce comportement tel quel :
//  - « Noter le canal de chaque résiliation dans une liste fixe et obligatoire ? » : liste fixe et obligatoire ;
//  - « Alerter aussi quand un client professionnel résilie sans confirmation notée ? » : non, noter seulement ;
//  - « Combien de temps garder la trace des confirmations de résiliation ? » : fin du contrat plus 5 ans (aucune purge écrite :
//    suppression refusée en base) ;
//  - « Signez-vous des contrats par voie électronique (signature, courriel, site) ? » : « Je ne sais pas » ; l'alerte rappelle la
//    condition de l'article L215-1-1 (texte A).
// Autres choix par défaut du code, à confirmer, éprouvés tels quels : canal de la confirmation « lettre » ou « courriel »
// (N-K3b3-2) ; confirmation d'un contrat actif ou terminé (N-K3b3-4) ; date d'envoi de la confirmation entre la réception de la
// résiliation et aujourd'hui (fuseau de la société) ; référence facultative de 3 à 100 caractères ; aucune entrée au journal du
// contrat pour une confirmation (la table, en ajout seul, est la trace) ; avertissement quand la société résilie par un moyen qui
// ne prouve pas la réception (lettre simple, courriel, résiliation en ligne, autre ; R-K3b3-4) ; aucun refus ni avertissement
// selon le canal reçu du client (R-K3b3-3) ; mêmes droits que la résiliation (administration et assistante technique, session).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, chaque refus sans
// aucune écriture (empreinte de toute la base) :
//  - canal de la résiliation (POST …/:id/resiliation) : chaque canal admis à chaque compte du registre, précision et date
//    d'envoi, copiés en base, sur la fiche, la liste et l'entrée RESILIATION du journal ; chaque refus 400, son message exact
//    et son ordre (après les refus d'avant le lot, avant la recherche du contrat) ; avertissement « canal sans preuve » ;
//  - confirmation notée (quatre routes) : droits (six comptes admis, 403 aux sept autres types, 401 sans session, par un jeton
//    d'un autre secret et par une clé d'intégration, aucune route /api/v1) ; saisie, copie de la résiliation (instant de saisie,
//    dernier jour du service), refus 400, 404 et 409 dans l'ordre ; seule la dernière confirmation fait foi (R-1029-1 : ordre
//    par date d'envoi puis par saisie, retour à une date déjà annoncée, portée « Remplacée ») ; concurrence ; annulation
//    motivée ; fuseau de la société ;
//  - états et alerte : particulier, régime « Oui », client devenu particulier ; confirmation, annulation, correction de la date
//    d'effet (« à confirmer de nouveau »), annulation de la résiliation ; jamais pour un professionnel ni pour une résiliation de
//    la société ; texte B de la rétractation ; liste des résiliations à confirmer (contrat actif et terminé, jamais annulé) ;
//  - base : CHECK du canal, déclencheur de la résiliation (canal obligatoire, figé, même par une correction, vidé par
//    l'annulation) ; table ConfirmationResiliation en ajout seul (déclencheur, CHECK, vidage refusé), sans index unique, et
//    refus par le déclencheur d'un ajout quand la dernière confirmation annonce déjà ce dernier jour (verrou du contrat :
//    deux ajouts simultanés, un seul passe).
//
// Textes : chaque message attendu est écrit en dur d'après le code du lot (contratsRecurrents/canalResiliation.ts,
// confirmationResiliation.ts et la migration 20261224100000_canal_confirmation_resiliation, apostrophe droite du SQL) ; le
// commentaire « Écarte » de chaque test nomme les lectures fausses qu'il refuse. Dates : réception de la résiliation et dates
// d'envoi passées (le déclencheur compare la date d'envoi à l'horloge réelle de la base) ; « aujourd'hui » est relu au jour de la
// société (aides/facture-echeance.mjs, jourSociete).
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, aides/base-modele.mjs, par le banc
// d'aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS as REFUS_BANC, banc, fr, jourSociete, lendemain } from './aides/facture-echeance.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot K-3b-3 : canal de la résiliation d’un contrat récurrent et confirmation notée au client (L215-1-1) — saisie, refus, droits, états et alerte, gardes en base (options recommandées appliquées, choix par défaut, à confirmer)';
const TABLE = 'ConfirmationResiliation';
const MIGRATION = '20261224100000_canal_confirmation_resiliation';

// Messages exacts (apostrophe typographique), relevés dans le code du lot au commit a3123f58, et au commit 3e32040d pour ceux
// qu'il change (refus 409, avertissement, textes de l'alerte, mot pour mot ceux de l'avis sur la PR #1029).
const REFUS = {
  garde: REFUS_BANC.garde,
  authentification: REFUS_BANC.authentification,
  session: REFUS_BANC.session,
  // Refus de la résiliation d'avant le lot (resiliation.ts), pour l'ordre.
  motif: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.',
  motifLegalSociete: 'Ces motifs (défaut d’information, rétractation, inexécution ou mauvaise exécution par le prestataire, motif prévu au contrat) se notent à l’initiative du client. Pour une résiliation par la société, choisissez « ordinaire ».',
  jusquAuTermeNature: 'La facturation jusqu’au terme ne vaut que pour une résiliation ordinaire à l’initiative du client.',
  introuvable: 'Contrat récurrent introuvable.',
  // Canal de la résiliation (canalResiliation.ts).
  canal: 'Choisissez le canal de la résiliation : lettre recommandée, lettre simple, courriel, remise en main propre, acte de commissaire de justice, résiliation en ligne ou autre.',
  precision: 'Précisez le canal « autre » (3 à 100 caractères, sans caractère de contrôle).',
  precisionInattendue: 'La précision du canal ne se donne que pour le canal « autre ».',
  dateEnvoiResiliation: 'La date d’envoi de la résiliation doit être valide au format JJ-MM-AAAA (ou laissée vide).',
  envoiApresReception: 'La date d’envoi de la résiliation ne peut pas suivre sa date de réception.',
  // Confirmation (confirmationResiliation.ts).
  contratAnnule: 'Un contrat récurrent annulé ne reçoit pas de confirmation de résiliation.',
  aucuneResiliation: 'Aucune résiliation n’est notée sur ce contrat.',
  resiliationSociete: 'La confirmation se note pour une résiliation à l’initiative du client ; ce contrat est résilié par la société.',
  dejaConfirmee: 'La dernière confirmation notée annonce déjà ce dernier jour du service : annulez-la d’abord si elle a été notée par erreur.',
  canalConfirmation: 'Choisissez le canal de la confirmation : lettre ou courriel.',
  dateEnvoiConfirmation: 'La date d’envoi de la confirmation doit être valide au format JJ-MM-AAAA.',
  reference: 'La référence de la confirmation compte de 3 à 100 caractères, sans caractère de contrôle (ou laissez-la vide).',
  motifAnnulation: 'Indiquez le motif de l’annulation de la confirmation (3 à 500 caractères, sans caractère de contrôle).',
  confirmationIntrouvable: 'Confirmation introuvable.',
  dejaAnnulee: 'Cette confirmation est déjà annulée.',
  avantReception: (receptionFr) => `La confirmation ne peut pas être datée avant la réception de la résiliation, le ${receptionFr}.`,
  apresAujourdhui: (jourFr) => `La confirmation ne peut pas être datée après aujourd’hui, le ${jourFr}.`,
};
// Avertissement de la résiliation par la société par un moyen qui ne prouve pas la réception (R-K3b3-4 ; texte de R-1029-2 de
// l'avis sur la PR #1029, mot pour mot).
const AVERTISSEMENT_SANS_PREUVE = 'La société résilie par un moyen qui ne prouve pas, à lui seul, la date à laquelle le client a reçu la résiliation ; or Iris compte le préavis depuis cette date. Gardez une preuve de la réception (accusé de réception, réponse du client).';
// Textes de l'alerte (R-K3b3-1 et R-K3b3-2 de l'avis sur le cadrage), mot pour mot ceux de l'avis sur la PR #1029 : N-1029-1
// (texte A), N-1029-3 (texte B), R-1029-1 (à confirmer de nouveau : la date que la dernière confirmation annonçait).
const TEXTES = {
  // Texte A : résiliation (toute nature sauf la rétractation), avec la condition de l'article L215-1-1.
  a: (receptionFr, finFr) => `Résiliation reçue le ${receptionFr} d’un client consommateur ou non-professionnel, sans confirmation notée. Si le contrat a été conclu par voie électronique, ou si, le jour de la résiliation, la société proposait aux consommateurs de conclure des contrats par voie électronique, confirmez au client la réception de sa résiliation et informez-le, sur un support durable et dans des délais raisonnables, de la date à laquelle le contrat prend fin (dernier jour du service : le ${finFr}) et des effets de la résiliation (code de la consommation, art. L215-1-1). Notez ensuite la confirmation.`,
  // Texte B : rétractation, sans article.
  b: (receptionFr) => `Rétractation reçue le ${receptionFr} d’un client consommateur ou non-professionnel, sans confirmation notée. Confirmez-lui la réception de sa rétractation, de préférence sur un support durable ; s’il l’a remplie et transmise sur le site internet de la société, un accusé de réception lui est dû. Notez ensuite la confirmation.`,
  // Après une correction de la date d'effet : la date qu'annonçait la dernière confirmation notée.
  renouveler: (annonceFr, finFr) => `Date d’effet corrigée : la dernière confirmation notée annonçait le ${annonceFr} comme dernier jour du service ; le dernier jour noté est désormais le ${finFr}. Informez le client de cette nouvelle date sur un support durable, puis notez la nouvelle confirmation.`,
};
const LIBELLES = { SANS_OBJET: 'Sans objet', A_CONFIRMER: 'À confirmer', A_RENOUVELER: 'À confirmer de nouveau (date d’effet corrigée)', CONFIRMEE: 'Confirmation notée' };
const PORTEE = {
  enVigueur: 'En vigueur', annulee: 'Annulée', resiliationAnnulee: 'Résiliation annulée ou notée de nouveau depuis', corrigee: 'Plus en vigueur : date d’effet corrigée depuis',
  // R-1029-1 : confirmation valide de la résiliation en cours qui n'est pas la dernière.
  remplacee: 'Remplacée par une confirmation plus récente',
};
// Messages des déclencheurs (migration du lot ; fonction commune du vidage, 20261218170000), apostrophe droite.
const BASE = {
  canalRequis: 'Contrat récurrent : une résiliation se note avec son canal de réception ou d\'envoi.',
  resiliationFigee: 'Contrat récurrent : une résiliation notée ne se modifie pas ; seule sa date d\'effet se corrige, avec un motif.',
  sansAnnulation: 'Confirmation de résiliation : une confirmation est notée sans annulation ; l\'annulation est une modification à part.',
  incoherente: 'Confirmation de résiliation : elle porte sur la résiliation notée du contrat, à l\'initiative du client, et en copie le dernier jour du service.',
  // R-1029-1 : remplace l'index unique partiel ConfirmationResiliation_en_vigueur_unique (commit 3e32040d).
  derniere: 'Confirmation de résiliation : la dernière confirmation notée annonce déjà ce dernier jour du service.',
  dateEnvoi: 'Confirmation de résiliation : la date d\'envoi est entre la réception de la résiliation et aujourd\'hui.',
  annulationSeule: 'Confirmation de résiliation : seule l\'annulation motivée d\'une confirmation non annulée est permise.',
  suppression: 'Confirmation de résiliation : une confirmation notée ne se supprime pas (aucune purge écrite).',
  vidage: 'Vidage de « ConfirmationResiliation » interdit (TRUNCATE) : une entrée ne se supprime qu\'une fois sa durée de conservation échue.',
};
const CANAUX = ['LETTRE_RECOMMANDEE', 'LETTRE_SIMPLE', 'COURRIEL', 'REMISE_EN_MAIN_PROPRE', 'ACTE_COMMISSAIRE_JUSTICE', 'RESILIATION_EN_LIGNE', 'AUTRE'];
const SANS_PREUVE = ['LETTRE_SIMPLE', 'COURRIEL', 'RESILIATION_EN_LIGNE', 'AUTRE'];
const CANAL = ['resiliationCanal', 'resiliationCanalPrecision', 'resiliationEnvoyeeLe'];
const SANS_CANAL = { resiliationCanal: null, resiliationCanalPrecision: null, resiliationEnvoyeeLe: null };
const CLES_CONFIRMATION = ['annulation', 'auteurNom', 'canal', 'createdAt', 'dateEnvoi', 'dateFinAnnoncee', 'id', 'portee', 'reference'];
const CLES_ETAT = ['alerte', 'code', 'dateFin', 'libelle'];
const CLES_LECTURE = ['aujourdhui', 'confirmations', 'etat'];
const CLES_LIGNE_LISTE = ['client', 'contratId', 'dateFin', 'dateReception', 'libelle', 'libelleStatut', 'message', 'statut'];
const choisir = (objet, cles) => Object.fromEntries(cles.map((cle) => [cle, objet[cle]]));
const sans = (objet, cles) => Object.fromEntries(Object.entries(objet).filter(([cle]) => !cles.includes(cle)));
const minuit = (jourIso) => `${jourIso}T00:00:00.000Z`;
const plusJours = (jourIso, n) => new Date(Date.parse(`${jourIso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
// Jour civil d'un fuseau à l'instant présent (témoin du jour de la société, indépendant du code).
const jourDans = (fuseau) => {
  const parties = new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const v = (t) => parties.find((p) => p.type === t).value;
  return `${v('year')}-${v('month')}-${v('day')}`;
};
// Instant posé par la base entre deux lectures de son horloge (une milliseconde de marge, colonnes en TIMESTAMPTZ(3)).
const entre = (instant, debut, fin) => instant.getTime() >= debut.getTime() - 1 && instant.getTime() <= fin.getTime() + 1;

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k3b3');
    const auteur = (code) => (code === 'SA' ? { ...b.secours, email: 'secours@iris.test' } : b.comptes[code]);
    const nomCopie = (code) => auteur(code).name?.trim() || auteur(code).email;
    const ADMIS = [...ADMINISTRATION, ...ASSISTANTES];
    const MOTIF = 'TEST motif de la résiliation K-3b-3';

    // --- Clients et contrats ---
    // Contrat de départ : abonnement mensuel à échoir du 01-01-2025, sans engagement ni ligne, préavis de 1 mois (valeurs de banc).
    // Genres de client : « pro » (client B2B France du banc, régime « Non » : professionnel), « regime » (entreprise au régime
    // « Oui » : consommateur ou non-professionnel), « particulier » (client particulier, régime imposé).
    const nouveauClient = async (typeClient, libelle) => b.ok(b.appeler('post', '/clients', { raisonSociale: `TEST K-3b-3 ${libelle} ${b.suffixe()}`, typeClient }), 201);
    const clients = {};
    const clientDe = async (genre) => {
      if (genre === 'pro') return b.client;
      if (genre === 'regime') return (clients.regime ??= await nouveauClient('B2B_FRANCE', 'régime oui'));
      if (genre === 'particulier') return (clients.particulier ??= await nouveauClient('PARTICULIER', 'particulier'));
      throw new Error(`genre de client inconnu : ${genre}`);
    };
    const contrat = async ({ genre = 'pro', ...extra } = {}) => b.creerContrat({
      client: await clientDe(genre), libelle: `TEST Contrat K-3b-3 ${b.suffixe()}`, ...(genre === 'regime' ? { regimeConsommateur: true } : {}), ...extra,
    });

    // --- Résiliation ---
    // Réception le 10-02-2025, effet le 17-03-2025 (au plus tôt le 09-03-2025 avec 1 mois de préavis, la veille du même jour).
    const corpsResiliation = (extra = {}) => ({ dateDemande: '10-02-2025', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '17-03-2025', motif: MOTIF, canal: 'LETTRE_RECOMMANDEE', ...extra });
    const resilier = (id, corps = corpsResiliation(), auth = b.par('SA')) => b.appeler('post', `/contrats-recurrents/${id}/resiliation`, corps, auth);
    const resilie = (id, extra = {}, auth = b.par('SA')) => b.ok(resilier(id, corpsResiliation(extra), auth));
    // Résiliation annulable (effet à venir) : contrat sans préavis, réception aujourd'hui, effet dans vingt jours.
    const resilieAnnulable = (id, extra = {}) => resilie(id, { dateDemande: fr(b.jour), dateEffet: fr(plusJours(b.jour, 20)), ...extra });
    const annulerResiliation = (id) => b.appeler('post', `/contrats-recurrents/${id}/resiliation/annulation`, {
      motif: 'TEST annulation de la résiliation K-3b-3', dateAccordClient: fr(b.jour), moyenAccordClient: 'Courriel du client',
    });
    const corriger = (id, dateEffet) => b.appeler('post', `/contrats-recurrents/${id}/resiliation/correction`, { dateEffet, motif: 'TEST date d’effet saisie par erreur K-3b-3' });
    const fiche = (id, auth = b.par('SA')) => b.ok(b.appeler('get', `/contrats-recurrents/${id}`, undefined, auth));

    // --- Confirmation ---
    const chemin = (id) => `/contrats-recurrents/${id}/resiliation/confirmations`;
    const lire = (id, auth = b.par('SA')) => b.appeler('get', chemin(id), undefined, auth);
    const lu = (id, auth = b.par('SA')) => b.sansEcriture(() => lire(id, auth), 200, 'lecture des confirmations');
    const corpsConfirmation = (extra = {}) => ({ dateEnvoi: '12-02-2025', canal: 'LETTRE', ...extra });
    const confirmer = (id, corps = corpsConfirmation(), auth = b.par('SA')) => b.appeler('post', chemin(id), corps, auth);
    const confirme = (id, extra = {}, auth = b.par('SA')) => b.ok(confirmer(id, corpsConfirmation(extra), auth), 201);
    const annulerConfirmation = (id, confirmationId, corps = { motif: 'TEST confirmation notée par erreur' }, auth = b.par('SA')) => b.appeler('post', `${chemin(id)}/${confirmationId}/annulation`, corps, auth);
    const liste = (auth = b.par('SA')) => b.appeler('get', '/contrats-recurrents/resiliations-a-confirmer', undefined, auth);
    const ligneDe = async (id) => (await b.sansEcriture(() => liste(), 200, 'liste des résiliations à confirmer')).alertes.find((a) => a.contratId === id) ?? null;
    const etat = async (id) => (await lu(id)).etat;

    // --- Lectures directes en base ---
    const canalEnBase = async (id) => (await b.sql.query(`SELECT "resiliationCanal" AS "canal", "resiliationCanalPrecision" AS "precision",
      to_char("resiliationEnvoyeeLe", 'YYYY-MM-DD"T"HH24:MI:SS.MS') AS "envoi", to_char("resiliationEffetLe", 'YYYY-MM-DD') AS "effet",
      to_char("resiliationNoteeLe", 'YYYY-MM-DD"T"HH24:MI:SS.MS') AS "noteeLe", "statut" FROM "ContratRecurrent" WHERE "id" = $1`, [id])).rows[0];
    const confirmationsEnBase = async (id) => (await b.sql.query(`SELECT "id", to_char("resiliationNoteeLe", 'YYYY-MM-DD"T"HH24:MI:SS.MS') AS "resiliationNoteeLe",
      "dateFinAnnoncee"::text AS "dateFinAnnoncee", "dateEnvoi"::text AS "dateEnvoi", "canal", "reference", "auteurId", "auteurNom", "createdAt", "motifAnnulation",
      "annuleeLe", "annuleeParId", "annuleeParNom" FROM "ConfirmationResiliation" WHERE "contratRecurrentId" = $1 ORDER BY "createdAt", "id"`, [id])).rows;
    const journal = (id) => b.prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const horlogeBase = async () => (await b.sql.query('SELECT clock_timestamp() AS t')).rows[0].t;
    // Écriture admise : statut, tables changées, entrées nouvelles du journal des contrats.
    const ecriture = async (appel, statut, quoi) => {
      const avant = await b.empreinte();
      const anciennes = new Set((await b.prisma.journalSaisieChantier.findMany({ select: { id: true } })).map((e) => e.id));
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      const tables = tablesChangees(avant, await b.empreinte());
      const nouvelles = (await b.prisma.journalSaisieChantier.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).filter((e) => !anciennes.has(e.id));
      return { res, tables, nouvelles };
    };
    let cleIntegration = null;
    const cle = async () => {
      if (!cleIntegration) {
        const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
        cleIntegration = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-3b-3 ${b.suffixe()}`, scopes }), 201);
      }
      return b.entete(cleIntegration.apiKey);
    };
    // Essai SQL dans une transaction toujours annulée : lignes de la dernière requête, ou l'erreur PostgreSQL.
    const essaiRetour = async (requetes) => {
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        let dernier = null;
        for (const [texte, valeurs] of requetes) dernier = await cx.query(texte, valeurs);
        await cx.query('SET CONSTRAINTS ALL IMMEDIATE');
        return { lignes: dernier?.rows ?? [] };
      } catch (erreur) {
        return { erreur: { code: erreur.code, constraint: erreur.constraint, message: erreur.message } };
      } finally {
        await cx.query('ROLLBACK').catch(() => {});
        cx.release();
      }
    };
    // Écriture SQL déclencheurs suspendus, le temps d'une transaction validée (aucune voie de l'API ne permet ces écritures).
    const sousReplica = async (requetes) => {
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        await cx.query('SET LOCAL session_replication_role = replica');
        for (const [texte, valeurs] of requetes) await cx.query(texte, valeurs);
        await cx.query('COMMIT');
      } catch (erreur) {
        await cx.query('ROLLBACK').catch(() => {});
        throw erreur;
      } finally { cx.release(); }
    };
    // Insertion directe d'une confirmation : par défaut, la copie exacte de la résiliation notée du contrat (instant de saisie,
    // dernier jour du service), envoyée le jour de la réception, par lettre ; chaque colonne se remplace par une expression SQL.
    const insertion = (contratId, surcharges = {}) => {
      const valeurs = {
        id: `'${randomUUID()}'`, contratRecurrentId: 'c."id"', resiliationNoteeLe: 'c."resiliationNoteeLe"', dateFinAnnoncee: 'c."resiliationEffetLe"::date',
        dateEnvoi: 'c."resiliationDemandeLe"::date', canal: '\'LETTRE\'', reference: 'NULL', auteurId: `'${b.secours.id}'`, auteurNom: '\'TEST auteur SQL K-3b-3\'', ...surcharges,
      };
      const colonnes = Object.keys(valeurs);
      return [`INSERT INTO "${TABLE}" (${colonnes.map((c) => `"${c}"`).join(', ')}) SELECT ${colonnes.map((c) => valeurs[c]).join(', ')} FROM "ContratRecurrent" c WHERE c."id" = $1 RETURNING *`, [contratId]];
    };
    // Annulation directe d'une confirmation (seule modification admise par le déclencheur), dans une transaction d'essai.
    const surConfirmation = (confirmationId) => [`UPDATE "${TABLE}" SET "motifAnnulation" = 'TEST annulation SQL', "annuleeParId" = $2, "annuleeParNom" = 'TEST auteur SQL' WHERE "id" = $1`, [confirmationId, b.secours.id]];

    // ==================================================================================================================
    // Modèle (migration 20261224100000_canal_confirmation_resiliation).
    // ==================================================================================================================

    // Écarte : une migration absente ou annulée ; une colonne du canal obligatoire ou dotée d'une valeur par défaut (un contrat
    // neuf aurait un canal) ; une date d'envoi de type texte ; une fiche ou une liste qui omettrait les colonnes ; un index
    // d'unicité gardé sur la table (R-1029-1 : il refuserait une nouvelle confirmation d'une date déjà annoncée par une
    // confirmation que la dernière a remplacée ; le déclencheur en tient lieu, test « base, dernière confirmation »).
    test('modèle : migration enregistrée ; trois colonnes du canal facultatives, sans valeur par défaut, vides sur un contrat neuf (fiche et liste, chaque compte admis) ; table ConfirmationResiliation sans index unique hors sa clé (index ConfirmationResiliation_en_vigueur_unique retiré, R-1029-1)', async () => {
      const { rows: migration } = await b.sql.query('SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = $1', [MIGRATION]);
      assert.equal(migration.length, 1, 'migration du lot enregistrée');
      assert.ok(migration[0].finished_at && !migration[0].rolled_back_at, 'migration terminée, sans retour arrière');
      const colonnes = (await b.sql.query(`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_name = 'ContratRecurrent' AND column_name = ANY($1) ORDER BY column_name`, [CANAL])).rows;
      assert.deepEqual(colonnes, [
        ['resiliationCanal', 'text'], ['resiliationCanalPrecision', 'text'], ['resiliationEnvoyeeLe', 'timestamp without time zone'],
      ].map(([column_name, data_type]) => ({ column_name, data_type, is_nullable: 'YES', column_default: null })));
      const c = await contrat();
      assert.deepEqual(choisir(c, CANAL), SANS_CANAL, 'réponse de la création');
      for (const code of ADMIS) {
        assert.deepEqual(choisir(await fiche(c.id, b.par(code)), CANAL), SANS_CANAL, `${code} : fiche`);
        const registre = await b.ok(b.appeler('get', '/contrats-recurrents', undefined, b.par(code)));
        assert.deepEqual(choisir(registre.find((x) => x.id === c.id), CANAL), SANS_CANAL, `${code} : liste`);
      }
      const index = (await b.sql.query('SELECT indexname, indexdef FROM pg_indexes WHERE tablename = $1 ORDER BY indexname', [TABLE])).rows;
      assert.deepEqual(index.map((i) => i.indexname), ['ConfirmationResiliation_contratRecurrentId_idx', 'ConfirmationResiliation_pkey'], 'index de la table : la clé et l’index du contrat seulement');
      assert.deepEqual(index.filter((i) => /^CREATE UNIQUE INDEX/.test(i.indexdef)).map((i) => i.indexname), ['ConfirmationResiliation_pkey'], 'seule la clé est unique');
    });

    // ==================================================================================================================
    // Canal de la résiliation (POST …/:id/resiliation).
    // ==================================================================================================================

    // Un canal par cas, chacun noté par un autre compte du registre, avec une autre forme de la précision et de la date d'envoi.
    // Écarte : un canal de la liste refusé ; un canal, une précision ou une date d'envoi non écrits, ou écrits autrement que saisis
    // (précision non rognée, date décalée d'un jour par un fuseau, date AAAA-MM-JJ refusée) ; une précision ou une date d'envoi
    // vide (chaîne vide, null) refusée alors qu'elle est facultative ; une date d'envoi le jour de la réception refusée (borne
    // incluse) ; une entrée RESILIATION du journal sans le canal ; une fiche ou une liste qui ne le rendrait pas.
    test('noter une résiliation, canal : chacun des sept canaux admis (un compte du registre par cas), précision rognée pour « autre », date d’envoi facultative (vide, null, AAAA-MM-JJ, le jour de la réception) ; en base, dans la réponse, la fiche, la liste et l’entrée RESILIATION du journal (avant sans canal, après avec)', async () => {
      const cas = [
        ['SA', { canal: 'LETTRE_RECOMMANDEE', dateEnvoi: '08-02-2025' }, { canal: 'LETTRE_RECOMMANDEE', precision: null, envoi: '2025-02-08' }],
        ['AD', { canal: 'LETTRE_SIMPLE' }, { canal: 'LETTRE_SIMPLE', precision: null, envoi: null }],
        ['AD-COM', { canal: 'COURRIEL', dateEnvoi: '10-02-2025' }, { canal: 'COURRIEL', precision: null, envoi: '2025-02-10' }],
        ['DIR', { canal: 'REMISE_EN_MAIN_PROPRE', canalPrecision: '', dateEnvoi: '' }, { canal: 'REMISE_EN_MAIN_PROPRE', precision: null, envoi: null }],
        ['AT', { canal: 'ACTE_COMMISSAIRE_JUSTICE', canalPrecision: null, dateEnvoi: null }, { canal: 'ACTE_COMMISSAIRE_JUSTICE', precision: null, envoi: null }],
        ['AT2', { canal: 'RESILIATION_EN_LIGNE', dateEnvoi: '2025-02-09' }, { canal: 'RESILIATION_EN_LIGNE', precision: null, envoi: '2025-02-09' }],
        ['SA', { canal: 'AUTRE', canalPrecision: '  Dépôt au guichet de l’agence  ', dateEnvoi: '01-01-2025' }, { canal: 'AUTRE', precision: 'Dépôt au guichet de l’agence', envoi: '2025-01-01' }],
      ];
      for (const [code, extra, attendu] of cas) {
        const quoi = `${attendu.canal} par ${code}`;
        const c = await contrat();
        const { res, tables, nouvelles } = await ecriture(() => resilier(c.id, corpsResiliation(extra), b.par(code)), 200, quoi);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${quoi} : seuls le contrat et le journal sont écrits`);
        const rendu = { resiliationCanal: attendu.canal, resiliationCanalPrecision: attendu.precision, resiliationEnvoyeeLe: attendu.envoi && minuit(attendu.envoi) };
        assert.deepEqual(choisir(res.body, CANAL), rendu, `${quoi} : réponse`);
        assert.deepEqual(res.body.avertissements, [], `${quoi} : aucun avertissement selon le canal reçu du client (R-K3b3-3)`);
        const enBase = await canalEnBase(c.id);
        assert.deepEqual([enBase.canal, enBase.precision, enBase.envoi], [attendu.canal, attendu.precision, attendu.envoi && `${attendu.envoi}T00:00:00.000`], `${quoi} : en base (date d’envoi à minuit, jour écrit)`);
        assert.deepEqual(choisir(await fiche(c.id, b.par(code)), CANAL), rendu, `${quoi} : fiche`);
        const registre = await b.ok(b.appeler('get', '/contrats-recurrents', undefined, b.par(code)));
        assert.deepEqual(choisir(registre.find((x) => x.id === c.id), CANAL), rendu, `${quoi} : liste`);
        assert.equal(nouvelles.length, 1, `${quoi} : une seule entrée`);
        const [e] = nouvelles;
        assert.equal(e.action, 'RESILIATION', `${quoi} : entrée RESILIATION`);
        assert.deepEqual(choisir(e.avant, CANAL), SANS_CANAL, `${quoi} : avant sans canal`);
        assert.deepEqual(choisir(e.apres, CANAL), rendu, `${quoi} : après avec le canal (contrat entier)`);
      }
    });

    // Écarte : des bornes exclusives (3 ou 100 caractères refusés) ; une longueur comptée en octets (« é » vaut deux octets) ; une
    // précision gardée avec ses espaces.
    test('noter une résiliation, bornes admises : précision « autre » de 3 et de 100 caractères (points de code, rognée)', async () => {
      for (const [saisie, attendue] of [[' abc ', 'abc'], ['é'.repeat(100), 'é'.repeat(100)]]) {
        const c = await contrat();
        await resilie(c.id, { canal: 'AUTRE', canalPrecision: saisie });
        assert.equal((await canalEnBase(c.id)).precision, attendue, `précision ${JSON.stringify(saisie).slice(0, 12)}`);
      }
    });

    // Ordre : canal, précision (« autre » sans précision valide, ou précision avec un autre canal), date d'envoi invalide, date
    // d'envoi après la réception ; tous après les refus de la saisie d'avant le lot (motif, motif légal de la société, jusqu'au
    // terme) et avant la recherche du contrat. Chaque cas rend aussi invalides les champs qui suivent, pour prouver l'ordre.
    // Écarte : un canal absent, vide, en minuscules, d'une autre liste (canal de la confirmation) ou non textuel admis ; « autre »
    // sans précision, avec une précision trop courte après rognage, trop longue, avec un caractère de contrôle ou invisible ; une
    // précision acceptée et ignorée pour un autre canal (y compris faite d'espaces) ; une date d'envoi au format libre, impossible ou
    // non textuelle ; une date d'envoi le lendemain de la réception ; un refus de canal rendu après le 404 du contrat ou avant le
    // refus du motif.
    test('noter une résiliation, canal : chaque refus 400 au message exact, dans l’ordre (canal, précision, date d’envoi, envoi après la réception), après les refus d’avant le lot et avant la recherche du contrat ; rien d’écrit', async () => {
      const c = await contrat();
      const cas = [];
      const tout = corpsResiliation({ canal: 'lettre', canalPrecision: 'ab', dateEnvoi: 'hier' });
      for (const valeur of [undefined, null, '', 'lettre_recommandee', 'LETTRE', 'Lettre recommandée', 'LETTRE_RECOMMANDEE ', 42, ['LETTRE_RECOMMANDEE'], { canal: 'COURRIEL' }]) {
        cas.push([`canal ${JSON.stringify(valeur)}`, { ...tout, canal: valeur }, REFUS.canal]);
      }
      for (const valeur of [undefined, null, '', 'ab', '  ab  ', 'x'.repeat(101), 'TEST\u0007canal', 'TEST\u200Bcanal', 42]) {
        cas.push([`autre, précision ${JSON.stringify(valeur)?.slice(0, 20)}`, { ...tout, canal: 'AUTRE', canalPrecision: valeur }, REFUS.precision]);
      }
      for (const [canal, valeur] of [['LETTRE_SIMPLE', 'courrier simple'], ['LETTRE_RECOMMANDEE', '   '], ['COURRIEL', 0]]) {
        cas.push([`${canal}, précision ${JSON.stringify(valeur)}`, { ...tout, canal, canalPrecision: valeur }, REFUS.precisionInattendue]);
      }
      const canalOk = { ...tout, canal: 'AUTRE', canalPrecision: 'Dépôt au guichet' };
      for (const valeur of ['hier', '31-02-2025', '2025-02-30', '10/02/2025', '10-02-25', 20250210, 'le 08-02-2025']) {
        cas.push([`date d’envoi ${JSON.stringify(valeur)}`, { ...canalOk, dateEnvoi: valeur }, REFUS.dateEnvoiResiliation]);
      }
      for (const valeur of ['11-02-2025', '2025-02-11', '10-03-2025']) cas.push([`envoi le ${valeur}, après la réception du 10-02-2025`, { ...canalOk, dateEnvoi: valeur }, REFUS.envoiApresReception]);
      // Refus d'avant le lot, avant le canal invalide.
      cas.push(['motif invalide et canal invalide', { ...tout, motif: 'ab' }, REFUS.motif]);
      cas.push(['motif légal de la société et canal invalide', { ...tout, initiative: 'SOCIETE', nature: 'FAUTE_PRESTATAIRE' }, REFUS.motifLegalSociete]);
      cas.push(['jusqu’au terme d’une société et canal invalide', { ...tout, initiative: 'SOCIETE', jusquAuTerme: true }, REFUS.jusquAuTermeNature]);
      for (const [quoi, corps, message] of cas) {
        const envoye = Object.fromEntries(Object.entries(corps).filter(([, v]) => v !== undefined));
        await b.refuse(() => resilier(c.id, envoye), 400, message, quoi);
      }
      // Avant la recherche du contrat : canal invalide sur un contrat inexistant → 400 ; saisie valide → 404.
      await b.refuse(() => resilier(randomUUID(), { ...tout }), 400, REFUS.canal, 'contrat inexistant, canal invalide');
      await b.refuse(() => resilier(randomUUID(), { ...canalOk, dateEnvoi: '11-02-2025' }), 400, REFUS.envoiApresReception, 'contrat inexistant, envoi après la réception');
      await b.refuse(() => resilier(randomUUID(), corpsResiliation()), 404, REFUS.introuvable, 'contrat inexistant, saisie valide');
      assert.deepEqual(choisir(await fiche(c.id), [...CANAL, 'resiliationEffetLe']), { ...SANS_CANAL, resiliationEffetLe: null }, 'contrat toujours sans résiliation');
    });

    // R-K3b3-4 : seule la société qui résilie par un moyen sans preuve de la réception est avertie ; R-K3b3-3 : aucun refus ni
    // avertissement selon le canal reçu du client. Client professionnel (régime « Non ») et préavis de 1 mois : aucun autre
    // avertissement ne s'ajoute (R212-2 ne vaut que sans préavis pour un consommateur). Écarte : l'avertissement servi au client
    // qui résilie ; une liste des moyens sans preuve qui omettrait « autre » ou la résiliation en ligne, ou qui compterait la
    // lettre recommandée, la remise en main propre ou l'acte de commissaire de justice ; un texte approché.
    test('avertissement « canal sans preuve » : la société qui résilie par lettre simple, courriel, résiliation en ligne ou autre — avertissement au texte exact, seul ; par lettre recommandée, remise en main propre ou acte de commissaire de justice — aucun ; le client, par chacun des sept canaux — aucun', async () => {
      for (const initiative of ['SOCIETE', 'CLIENT']) {
        for (const canal of CANAUX) {
          const c = await contrat();
          const res = await resilie(c.id, { initiative, canal, ...(canal === 'AUTRE' ? { canalPrecision: 'Message vocal' } : {}) });
          const attendu = initiative === 'SOCIETE' && SANS_PREUVE.includes(canal) ? [AVERTISSEMENT_SANS_PREUVE] : [];
          assert.deepEqual(res.avertissements, attendu, `${initiative}, ${canal}`);
          assert.equal((await canalEnBase(c.id)).canal, canal, `${initiative}, ${canal} : canal noté`);
        }
      }
    });

    // ==================================================================================================================
    // Confirmation notée : droits.
    // ==================================================================================================================

    // Chaque compte du registre lit la liste, lit l'état d'un contrat, note une confirmation et l'annule. Écarte : un compte du
    // registre refusé ; un auteur pris ailleurs que dans la session ; l'identifiant de l'auteur exposé ; un nom d'auteur non copié.
    test('droits, comptes admis (SA, AD, AD-COM, DIR, AT, AT2) : liste des résiliations à confirmer, état d’un contrat, confirmation notée (auteur de la session, nom copié) et son annulation (auteur de l’annulation copié)', async () => {
      for (const code of ADMIS) {
        const c = await contrat({ genre: 'particulier' });
        await resilie(c.id);
        assert.ok(await ligneDe(c.id), `${code} : contrat listé avant la confirmation`);
        assert.equal((await b.ok(liste(b.par(code)))).alertes.some((a) => a.contratId === c.id), true, `${code} : liste lue`);
        assert.equal((await lu(c.id, b.par(code))).etat.code, 'A_CONFIRMER', `${code} : état lu`);
        const cree = await confirme(c.id, {}, b.par(code));
        assert.equal(cree.auteurNom, nomCopie(code), `${code} : nom de l’auteur copié`);
        const [enBase] = await confirmationsEnBase(c.id);
        assert.deepEqual([enBase.auteurId, enBase.auteurNom], [auteur(code).id, nomCopie(code)], `${code} : auteur en base`);
        const annulee = await b.ok(annulerConfirmation(c.id, cree.id, { motif: `TEST annulation par ${code}` }, b.par(code)));
        assert.deepEqual([annulee.annulation.motif, annulee.annulation.parNom], [`TEST annulation par ${code}`, nomCopie(code)], `${code} : annulation`);
        assert.equal((await confirmationsEnBase(c.id))[0].annuleeParId, auteur(code).id, `${code} : auteur de l’annulation en base`);
      }
    });

    // Mêmes droits que la résiliation (requireGestionContratsRecurrents), en session seulement, pour les quatre routes. Écarte :
    // une garde ouverte à un autre type de compte ; un refus de droit rendu après la lecture du corps ou du contrat (400, 404 ou 409
    // servis à un compte refusé) ; une clé d'intégration admise ; une route /api/v1.
    test('droits des quatre routes : 403 au message de la garde pour les sept autres types de compte (contrat existant ou inexistant, corps vide) ; 401 sans session, par un jeton d’un autre secret et par une clé d’intégration ; aucune route /api/v1 (404) ; rien d’écrit', async () => {
      const c = await contrat({ genre: 'particulier' });
      await resilie(c.id);
      const confirmation = await confirme(c.id);
      const parCle = await cle();
      const routes = [
        ['liste', () => '/contrats-recurrents/resiliations-a-confirmer', 'get', () => undefined],
        ['lecture', (id) => chemin(id), 'get', () => undefined],
        ['saisie', (id) => chemin(id), 'post', () => corpsConfirmation()],
        ['annulation', (id) => `${chemin(id)}/${confirmation.id}/annulation`, 'post', () => ({ motif: 'TEST annulation refusée' })],
      ];
      for (const [nom, cheminDe, methode, corps] of routes) {
        for (const code of AUTRES_TYPES) {
          await b.refuse(() => b.appeler(methode, cheminDe(c.id), corps(), b.par(code)), 403, REFUS.garde, `${nom} par ${code}`);
          await b.refuse(() => b.appeler(methode, cheminDe(randomUUID()), corps(), b.par(code)), 403, REFUS.garde, `${nom} par ${code}, contrat inexistant`);
          if (methode === 'post') await b.refuse(() => b.appeler(methode, cheminDe(c.id), {}, b.par(code)), 403, REFUS.garde, `${nom} par ${code}, corps vide`);
        }
        await b.refuse(() => b.appeler(methode, cheminDe(c.id), corps(), null), 401, REFUS.authentification, `${nom} sans session`);
        await b.refuse(() => b.appeler(methode, cheminDe(c.id), corps(), b.entete(b.jwt.sign({ id: b.comptes.AD.id }, 'autre-secret'))), 401, REFUS.session, `${nom} par un jeton d’un autre secret`);
        await b.refuse(() => b.appeler(methode, cheminDe(c.id), corps(), parCle), 401, REFUS.session, `${nom} par une clé d’intégration`);
        await b.refuse(() => b.appeler(methode, `/v1${cheminDe(c.id)}`, corps(), parCle), 404, undefined, `${nom} par une clé d’intégration sur /api/v1 : route absente`);
      }
      const [enBase] = await confirmationsEnBase(c.id);
      assert.equal(enBase.motifAnnulation, null, 'confirmation toujours en vigueur');
    });

    // ==================================================================================================================
    // Confirmation notée : saisie, lecture, refus.
    // ==================================================================================================================

    // Écarte : une confirmation qui ne copierait pas l'instant de saisie de la résiliation ou son dernier jour du service (lien B2,
    // R-K3b3-2) ; une date d'envoi décalée d'un jour ; une référence non rognée ; un horodatage pris du client ; une réponse qui
    // exposerait l'identifiant de l'auteur ; une entrée au journal du contrat ou une écriture hors de la table ; un nom d'auteur relu
    // au compte (et non copié) après un changement de nom.
    test('confirmation notée : 201, réponse aux clés exactes (sans identifiant d’auteur), copie de l’instant de saisie de la résiliation et de son dernier jour du service, date d’envoi, canal, référence rognée ; seule la table ConfirmationResiliation est écrite, aucune entrée au journal ; horodatage posé par la base ; nom de l’auteur copié', async () => {
      const c = await contrat({ genre: 'particulier' });
      await resilie(c.id);
      const resiliation = await canalEnBase(c.id);
      const debut = await horlogeBase();
      const { res, tables, nouvelles } = await ecriture(() => confirmer(c.id, corpsConfirmation({ dateEnvoi: '2025-02-14', canal: 'COURRIEL', reference: '  Courriel n° 42 du service client  ', createdAt: '2000-01-01T00:00:00.000Z', auteurNom: 'Usurpateur' }), b.par('AD')), 201, 'confirmation');
      const fin = await horlogeBase();
      assert.deepEqual(tables, [TABLE], 'seule la table des confirmations est écrite');
      assert.deepEqual(nouvelles, [], 'aucune entrée au journal du contrat');
      assert.deepEqual(Object.keys(res.body).sort(), CLES_CONFIRMATION, 'clés de la réponse');
      assert.deepEqual(sans(res.body, ['id', 'createdAt']), {
        dateFinAnnoncee: '2025-03-17', dateEnvoi: '2025-02-14', canal: 'COURRIEL', reference: 'Courriel n° 42 du service client', auteurNom: nomCopie('AD'), portee: PORTEE.enVigueur, annulation: null,
      }, 'réponse');
      const [enBase] = await confirmationsEnBase(c.id);
      assert.deepEqual(sans(enBase, ['id', 'createdAt']), {
        resiliationNoteeLe: resiliation.noteeLe, dateFinAnnoncee: '2025-03-17', dateEnvoi: '2025-02-14', canal: 'COURRIEL', reference: 'Courriel n° 42 du service client',
        auteurId: b.comptes.AD.id, auteurNom: nomCopie('AD'), motifAnnulation: null, annuleeLe: null, annuleeParId: null, annuleeParNom: null,
      }, 'en base : copie de l’instant de saisie et du dernier jour');
      assert.equal(enBase.id, res.body.id, 'identifiant rendu');
      assert.ok(entre(enBase.createdAt, debut, fin), `horodatage posé par la base (${enBase.createdAt.toISOString()})`);
      assert.equal(res.body.createdAt, enBase.createdAt.toISOString(), 'horodatage rendu');
      // Lecture : la confirmation, en vigueur, et l'état « Confirmation notée ».
      const lecture = await lu(c.id);
      assert.deepEqual(Object.keys(lecture).sort(), CLES_LECTURE, 'clés de la lecture');
      assert.equal(lecture.aujourdhui, jourSociete(), 'jour de la société');
      assert.deepEqual(Object.keys(lecture.etat).sort(), CLES_ETAT, 'clés de l’état');
      assert.deepEqual(lecture.etat, { code: 'CONFIRMEE', libelle: LIBELLES.CONFIRMEE, alerte: null, dateFin: '2025-03-17' }, 'état');
      assert.deepEqual(lecture.confirmations, [res.body], 'confirmation lue telle que rendue à la saisie');
      // Copie figée du nom de l'auteur : un changement de nom du compte ne la change pas.
      const nomAvant = b.comptes.AD.name;
      await b.prisma.user.update({ where: { id: b.comptes.AD.id }, data: { name: 'TEST Nom changé K-3b-3' } });
      try {
        assert.equal((await lu(c.id)).confirmations[0].auteurNom, nomCopie('AD'), 'nom copié inchangé');
      } finally {
        await b.prisma.user.update({ where: { id: b.comptes.AD.id }, data: { name: nomAvant } });
      }
    });

    // Ordre : canal, date d'envoi, référence (400, avant toute lecture) ; puis contrat introuvable (404), contrat annulé (409),
    // aucune résiliation (409), résiliation de la société (409), date d'envoi avant la réception ou après aujourd'hui (400). Écarte :
    // un canal de la résiliation (lettre recommandée) ou en minuscules admis ; une date au format libre ; une référence trop courte
    // après rognage, trop longue ou avec un caractère de contrôle ; un refus de saisie rendu après le 404 ; une confirmation d'un
    // contrat annulé, sans résiliation, ou d'une résiliation de la société ; une date d'envoi avant la réception (le 09-02-2025)
    // ou demain admise ; la réception elle-même ou aujourd'hui refusés (bornes incluses) ; une référence vide refusée.
    test('confirmation, saisie : chaque refus au message exact et dans l’ordre (canal, date d’envoi, référence : 400 avant la recherche du contrat ; 404 ; 409 contrat annulé, aucune résiliation, résiliation de la société ; 400 avant la réception ou après aujourd’hui) ; bornes admises ; rien d’écrit à chaque refus', async () => {
      const c = await contrat({ genre: 'particulier' });
      await resilie(c.id);
      const tout = { canal: 'lettre', dateEnvoi: 'hier', reference: 'ab' };
      const cas = [];
      for (const valeur of [undefined, null, '', 'lettre', 'LETTRE_RECOMMANDEE', 'COURRIER', 'LETTRE ', 7, ['LETTRE']]) cas.push([`canal ${JSON.stringify(valeur)}`, { ...tout, canal: valeur }, REFUS.canalConfirmation]);
      const canalOk = { ...tout, canal: 'COURRIEL' };
      for (const valeur of [undefined, null, '', 'hier', '31-02-2025', '12/02/2025', '12-02-25', 20250212]) cas.push([`date ${JSON.stringify(valeur)}`, { ...canalOk, dateEnvoi: valeur }, REFUS.dateEnvoiConfirmation]);
      const dateOk = { ...canalOk, dateEnvoi: '12-02-2025' };
      for (const valeur of ['ab', '  ab  ', 'x'.repeat(101), 'REF\u0007', 'REF\u200B12', 12]) cas.push([`référence ${JSON.stringify(valeur)?.slice(0, 20)}`, { ...dateOk, reference: valeur }, REFUS.reference]);
      for (const [quoi, corps, message] of cas) {
        const envoye = Object.fromEntries(Object.entries(corps).filter(([, v]) => v !== undefined));
        await b.refuse(() => confirmer(c.id, envoye), 400, message, quoi);
      }
      await b.refuse(() => confirmer(randomUUID(), tout), 400, REFUS.canalConfirmation, 'contrat inexistant, saisie invalide');
      await b.refuse(() => confirmer(randomUUID(), corpsConfirmation()), 404, REFUS.introuvable, 'contrat inexistant, saisie valide');
      await b.refuse(() => confirmer('pas-un-uuid', corpsConfirmation()), 404, REFUS.introuvable, 'identifiant quelconque');
      // Contrat annulé (avec une résiliation du client), sans résiliation, résilié par la société.
      const annule = await contrat({ genre: 'particulier', preavisMois: 0 });
      await resilieAnnulable(annule.id);
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      await b.refuse(() => confirmer(annule.id, corpsConfirmation({ dateEnvoi: fr(b.jour) })), 409, REFUS.contratAnnule, 'contrat annulé');
      const libre = await contrat({ genre: 'particulier' });
      await b.refuse(() => confirmer(libre.id), 409, REFUS.aucuneResiliation, 'aucune résiliation');
      const parSociete = await contrat({ genre: 'particulier' });
      await resilie(parSociete.id, { initiative: 'SOCIETE' });
      await b.refuse(() => confirmer(parSociete.id), 409, REFUS.resiliationSociete, 'résiliation de la société');
      // Bornes de la date d'envoi : la réception et aujourd'hui inclus.
      await b.refuse(() => confirmer(c.id, corpsConfirmation({ dateEnvoi: '09-02-2025' })), 400, REFUS.avantReception('10-02-2025'), 'la veille de la réception');
      const demain = lendemain(jourSociete());
      await b.refuse(() => confirmer(c.id, corpsConfirmation({ dateEnvoi: fr(demain) })), 400, REFUS.apresAujourdhui(fr(jourSociete())), 'demain');
      // Ordre dans la transaction : un contrat annulé passe avant la date ; une résiliation de la société avant la date.
      await b.refuse(() => confirmer(annule.id, corpsConfirmation({ dateEnvoi: '01-01-2020' })), 409, REFUS.contratAnnule, 'contrat annulé, date hors bornes');
      await b.refuse(() => confirmer(parSociete.id, corpsConfirmation({ dateEnvoi: '01-01-2020' })), 409, REFUS.resiliationSociete, 'résiliation de la société, date hors bornes');
      assert.deepEqual(await confirmationsEnBase(c.id), [], 'aucune confirmation écrite');
      for (const [dateEnvoi, reference, attendue] of [['10-02-2025', ' abc ', 'abc'], [fr(jourSociete()), 'é'.repeat(100), 'é'.repeat(100)], ['11-02-2025', '', null]]) {
        const x = await contrat({ genre: 'particulier' });
        await resilie(x.id);
        const cree = await confirme(x.id, { dateEnvoi, reference });
        assert.deepEqual([fr(cree.dateEnvoi), cree.reference], [dateEnvoi, attendue], `admise : envoi le ${dateEnvoi}, référence ${JSON.stringify(reference).slice(0, 8)}`);
      }
    });

    // R-1029-1 : une nouvelle confirmation est refusée quand la dernière confirmation notée annonce déjà le dernier jour noté
    // (état « Confirmation notée ») ; sous le verrou du contrat. Écarte : une seconde confirmation du même dernier jour admise ; deux
    // saisies simultanées toutes deux admises (verrou absent) ou toutes deux refusées ; une erreur 500 au lieu du 409 ; le texte
    // du refus d'avant l'avis (« Une confirmation non annulée … »).
    test('confirmation : 409 au texte de R-1029-1 quand la dernière confirmation annonce déjà le dernier jour noté (rien d’écrit) ; deux saisies simultanées — 201 et 409, une seule confirmation', async () => {
      const c = await contrat({ genre: 'regime' });
      await resilie(c.id);
      await confirme(c.id);
      await b.refuse(() => confirmer(c.id, corpsConfirmation({ canal: 'COURRIEL', dateEnvoi: '13-02-2025' })), 409, REFUS.dejaConfirmee, 'seconde confirmation');
      const d = await contrat({ genre: 'regime' });
      await resilie(d.id);
      const reponses = await Promise.all([confirmer(d.id), confirmer(d.id, corpsConfirmation({ canal: 'COURRIEL' }))]);
      assert.deepEqual(reponses.map((r) => r.status).sort(), [201, 409], JSON.stringify(reponses.map((r) => r.body)));
      assert.equal(reponses.find((r) => r.status === 409).body.error, REFUS.dejaConfirmee);
      assert.equal((await confirmationsEnBase(d.id)).length, 1, 'une seule confirmation');
    });

    // Ordre : motif (400) ; contrat introuvable (404) ; contrat annulé (409) ; confirmation introuvable ou d'un autre contrat (404) ;
    // déjà annulée (409). Écarte : un motif trop court, trop long ou avec un caractère de contrôle admis ; une confirmation d'un autre
    // contrat annulée par ce chemin ; une seconde annulation qui écraserait le motif ; l'annulation refusée sur un contrat terminé
    // (N-K3b3-4) ; la confirmation effacée au lieu d'être marquée ; un instant d'annulation pris du client.
    test('annulation d’une confirmation : 200, motif rogné, auteur et instant posés, la confirmation reste listée (« Annulée ») ; refus 400 motif, 404 contrat, 409 contrat annulé, 404 confirmation inexistante ou d’un autre contrat, 409 déjà annulée ; contrat terminé admis ; rien d’écrit à chaque refus', async () => {
      const c = await contrat({ genre: 'particulier' });
      await resilie(c.id);
      const x = await confirme(c.id);
      for (const valeur of [undefined, '', 'ab', '  ab  ', 'x'.repeat(501), 'TEST\u0007motif', 42]) {
        await b.refuse(() => annulerConfirmation(c.id, x.id, valeur === undefined ? {} : { motif: valeur }), 400, REFUS.motifAnnulation, `motif ${JSON.stringify(valeur)?.slice(0, 20)}`);
      }
      await b.refuse(() => annulerConfirmation(randomUUID(), x.id), 404, REFUS.introuvable, 'contrat inexistant');
      await b.refuse(() => annulerConfirmation(randomUUID(), x.id, { motif: 'ab' }), 400, REFUS.motifAnnulation, 'contrat inexistant, motif invalide');
      await b.refuse(() => annulerConfirmation(c.id, randomUUID()), 404, REFUS.confirmationIntrouvable, 'confirmation inexistante');
      await b.refuse(() => annulerConfirmation(c.id, 'pas-un-uuid'), 404, REFUS.confirmationIntrouvable, 'identifiant quelconque');
      const autre = await contrat({ genre: 'particulier' });
      await resilie(autre.id);
      const y = await confirme(autre.id);
      await b.refuse(() => annulerConfirmation(c.id, y.id), 404, REFUS.confirmationIntrouvable, 'confirmation d’un autre contrat');
      const debut = await horlogeBase();
      const { res, tables } = await ecriture(() => annulerConfirmation(c.id, x.id, { motif: '  TEST notée sur le mauvais contrat  ', annuleeLe: '2000-01-01T00:00:00.000Z' }), 200, 'annulation');
      const fin = await horlogeBase();
      assert.deepEqual(tables, [TABLE], 'seule la table des confirmations est écrite');
      assert.deepEqual(Object.keys(res.body).sort(), CLES_CONFIRMATION, 'clés de la réponse');
      assert.deepEqual(res.body.portee, PORTEE.annulee, 'portée');
      assert.deepEqual([res.body.annulation.motif, res.body.annulation.parNom], ['TEST notée sur le mauvais contrat', nomCopie('SA')], 'annulation rendue');
      const [enBase] = await confirmationsEnBase(c.id);
      assert.deepEqual([enBase.motifAnnulation, enBase.annuleeParId, enBase.annuleeParNom], ['TEST notée sur le mauvais contrat', b.secours.id, nomCopie('SA')], 'annulation en base');
      assert.ok(entre(enBase.annuleeLe, debut, fin), `instant posé par la base (${enBase.annuleeLe.toISOString()})`);
      assert.equal(res.body.annulation.le, enBase.annuleeLe.toISOString(), 'instant rendu');
      assert.deepEqual((await lu(c.id)).confirmations.map((z) => [z.id, z.portee]), [[x.id, PORTEE.annulee]], 'la confirmation annulée reste listée');
      await b.refuse(() => annulerConfirmation(c.id, x.id, { motif: 'TEST seconde annulation' }), 409, REFUS.dejaAnnulee, 'déjà annulée');
      assert.equal((await confirmationsEnBase(c.id))[0].motifAnnulation, 'TEST notée sur le mauvais contrat', 'motif de la première annulation gardé');
      // Contrat annulé : 409 avant la confirmation ; contrat terminé : admis.
      const annule = await contrat({ genre: 'particulier', preavisMois: 0 });
      await resilieAnnulable(annule.id);
      const z = await confirme(annule.id, { dateEnvoi: fr(b.jour) });
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      await b.refuse(() => annulerConfirmation(annule.id, z.id), 409, REFUS.contratAnnule, 'contrat annulé');
      await b.refuse(() => annulerConfirmation(annule.id, randomUUID()), 409, REFUS.contratAnnule, 'contrat annulé, confirmation inexistante');
      const termine = await contrat({ genre: 'particulier' });
      await resilie(termine.id);
      const t = await confirme(termine.id);
      await b.ok(b.changerStatut(termine.id, 'TERMINE'));
      assert.equal((await b.ok(annulerConfirmation(termine.id, t.id))).portee, PORTEE.annulee, 'contrat terminé : annulation admise');
    });

    // ==================================================================================================================
    // États et alerte (client consommateur ou non-professionnel : critère consommateur() de reconduction.ts, B1).
    // ==================================================================================================================

    // Écarte : une alerte réservée au particulier (régime « Oui » oublié) ou au régime (particulier oublié) ; une alerte qui
    // survivrait à la confirmation, ou ne reviendrait pas après son annulation ; une confirmation annulée qui compterait encore ; un
    // texte approché (condition de l'article, dernier jour du service, date de réception en JJ-MM-AAAA) ; une ligne de liste aux clés
    // en trop ou en moins ; une nouvelle confirmation refusée après l'annulation de la précédente (index unique non partiel).
    test('états et alerte : particulier et régime « Oui » sans confirmation — « À confirmer », texte A au texte exact, listé ; confirmation notée — « Confirmation notée », ni alerte ni ligne ; confirmation annulée — de nouveau « À confirmer » et listé ; nouvelle confirmation admise', async () => {
      for (const genre of ['particulier', 'regime']) {
        const c = await contrat({ genre });
        await resilie(c.id);
        const alerte = TEXTES.a('10-02-2025', '17-03-2025');
        assert.deepEqual(await etat(c.id), { code: 'A_CONFIRMER', libelle: LIBELLES.A_CONFIRMER, alerte, dateFin: '2025-03-17' }, `${genre} : à confirmer`);
        const ligne = await ligneDe(c.id);
        assert.deepEqual(Object.keys(ligne).sort(), CLES_LIGNE_LISTE, `${genre} : clés de la ligne`);
        const client = await clientDe(genre);
        assert.deepEqual(ligne, {
          contratId: c.id, libelle: c.libelle, client: { id: client.id, raisonSociale: client.raisonSociale }, dateReception: '2025-02-10', dateFin: '2025-03-17',
          statut: 'A_CONFIRMER', libelleStatut: LIBELLES.A_CONFIRMER, message: alerte,
        }, `${genre} : ligne de la liste`);
        const x = await confirme(c.id);
        assert.deepEqual(await etat(c.id), { code: 'CONFIRMEE', libelle: LIBELLES.CONFIRMEE, alerte: null, dateFin: '2025-03-17' }, `${genre} : confirmée`);
        assert.equal(await ligneDe(c.id), null, `${genre} : plus listé`);
        await b.ok(annulerConfirmation(c.id, x.id));
        assert.deepEqual(await etat(c.id), { code: 'A_CONFIRMER', libelle: LIBELLES.A_CONFIRMER, alerte, dateFin: '2025-03-17' }, `${genre} : à confirmer après l’annulation`);
        assert.equal((await ligneDe(c.id))?.message, alerte, `${genre} : listé de nouveau`);
        const y = await confirme(c.id, { canal: 'COURRIEL', dateEnvoi: '20-02-2025' });
        assert.equal((await etat(c.id)).code, 'CONFIRMEE', `${genre} : nouvelle confirmation`);
        assert.deepEqual((await lu(c.id)).confirmations.map((z) => [z.id, z.portee]), [[y.id, PORTEE.enVigueur], [x.id, PORTEE.annulee]], `${genre} : la plus récente d’abord`);
      }
    });

    // R-K3b3-2 : la confirmation garde le dernier jour du service qu'elle annonçait ; après une correction de la date d'effet,
    // elle n'est plus en vigueur, l'alerte revient (« à renouveler ») et une nouvelle confirmation se note. N6 du contrôle du
    // cadrage : la correction garde le canal. R-1029-1 de l'avis sur la PR #1029 (A → B → A) : seule la dernière confirmation
    // notée fait foi, même quand la date d'effet revient à une date déjà annoncée ; la confirmation qu'elle remplace est
    // « Remplacée par une confirmation plus récente ». Écarte : une confirmation qui suivrait la date corrigée (dernier jour relu
    // sur le contrat) ; un état « À confirmer » sans mention de la date annoncée ; une nouvelle confirmation refusée ; une
    // correction qui effacerait ou changerait le canal ; la lecture d'avant l'avis, où la première confirmation (17-03) redevenait
    // en vigueur au retour de la date et la saisie était refusée (409), alors que le client a reçu en dernier l'annonce du 31-03 ;
    // un texte qui citerait le 17-03 ; une égalité de date d'envoi départagée contre l'ordre de saisie.
    test('correction de la date d’effet : confirmation « Plus en vigueur », état « À confirmer de nouveau », texte « Date d’effet corrigée … » au texte exact, listé ; canal gardé (base, entrée CORRECTION_RESILIATION) ; nouvelle confirmation admise, qui annonce la date corrigée, la première « Remplacée » ; retour à la date d’origine (R-1029-1) : « À confirmer de nouveau » citant la dernière (31-03), puis nouvelle confirmation admise (201), puis 409', async () => {
      const c = await contrat({ genre: 'particulier' });
      await resilie(c.id, { canal: 'AUTRE', canalPrecision: 'Dépôt à l’accueil', dateEnvoi: '07-02-2025' });
      const x = await confirme(c.id);
      const canalAvant = await canalEnBase(c.id);
      const { res, nouvelles } = await ecriture(() => corriger(c.id, '31-03-2025'), 200, 'correction');
      assert.deepEqual(choisir(res.body, CANAL), { resiliationCanal: 'AUTRE', resiliationCanalPrecision: 'Dépôt à l’accueil', resiliationEnvoyeeLe: minuit('2025-02-07') }, 'canal rendu après la correction');
      const canalApres = await canalEnBase(c.id);
      assert.deepEqual(sans(canalApres, ['effet']), sans(canalAvant, ['effet']), 'canal, précision, date d’envoi et instant de saisie gardés en base');
      assert.equal(canalApres.effet, '2025-03-31', 'date d’effet corrigée');
      assert.deepEqual(nouvelles.map((e) => e.action), ['CORRECTION_RESILIATION'], 'entrée de la correction');
      assert.deepEqual(choisir(nouvelles[0].apres, CANAL), choisir(nouvelles[0].avant, CANAL), 'journal : canal inchangé par la correction');
      const renouveler = TEXTES.renouveler('17-03-2025', '31-03-2025');
      assert.deepEqual(await etat(c.id), { code: 'A_RENOUVELER', libelle: LIBELLES.A_RENOUVELER, alerte: renouveler, dateFin: '2025-03-31' }, 'à confirmer de nouveau');
      assert.deepEqual((await lu(c.id)).confirmations.map((z) => [z.id, z.dateFinAnnoncee, z.portee]), [[x.id, '2025-03-17', PORTEE.corrigee]], 'la confirmation garde le dernier jour annoncé');
      assert.deepEqual(choisir(await ligneDe(c.id), ['statut', 'libelleStatut', 'dateFin', 'message']), {
        statut: 'A_RENOUVELER', libelleStatut: LIBELLES.A_RENOUVELER, dateFin: '2025-03-31', message: renouveler,
      }, 'listé « à confirmer de nouveau »');
      const y = await confirme(c.id, { dateEnvoi: fr(b.jour) });
      assert.equal(y.dateFinAnnoncee, '2025-03-31', 'nouvelle confirmation : dernier jour corrigé');
      assert.deepEqual(await etat(c.id), { code: 'CONFIRMEE', libelle: LIBELLES.CONFIRMEE, alerte: null, dateFin: '2025-03-31' }, 'confirmée de nouveau');
      assert.deepEqual((await lu(c.id)).confirmations.map((z) => [z.id, z.portee]), [[y.id, PORTEE.enVigueur], [x.id, PORTEE.remplacee]], 'la première, remplacée par la seconde');
      assert.equal(await ligneDe(c.id), null, 'plus listé');
      assert.equal((await confirmationsEnBase(c.id))[1].resiliationNoteeLe, canalAvant.noteeLe, 'même résiliation : même instant de saisie copié');
      // Retour à la date d'origine (R-1029-1) : la dernière confirmation (celle du 31-03) fait foi, et non la première, qui
      // annonçait le 17-03 : à confirmer de nouveau, le texte cite le 31-03.
      await b.ok(corriger(c.id, '17-03-2025'));
      const retour = TEXTES.renouveler('31-03-2025', '17-03-2025');
      assert.deepEqual(await etat(c.id), { code: 'A_RENOUVELER', libelle: LIBELLES.A_RENOUVELER, alerte: retour, dateFin: '2025-03-17' }, 'retour au 17-03-2025 : à confirmer de nouveau, texte citant le 31-03-2025');
      assert.deepEqual((await lu(c.id)).confirmations.map((z) => [z.id, z.dateFinAnnoncee, z.portee]), [[y.id, '2025-03-31', PORTEE.corrigee], [x.id, '2025-03-17', PORTEE.remplacee]], 'portées après le retour');
      assert.deepEqual(choisir(await ligneDe(c.id), ['statut', 'libelleStatut', 'dateFin', 'message']), {
        statut: 'A_RENOUVELER', libelleStatut: LIBELLES.A_RENOUVELER, dateFin: '2025-03-17', message: retour,
      }, 'retour au 17-03-2025 : listé « à confirmer de nouveau »');
      // Nouvelle confirmation du 17-03 admise (201), envoyée le même jour que celle du 31-03 : l'ordre de saisie la fait dernière.
      const { res: nouvelle, tables, nouvelles: entrees } = await ecriture(() => confirmer(c.id, corpsConfirmation({ dateEnvoi: fr(b.jour), canal: 'COURRIEL' })), 201, 'retour au 17-03-2025 : nouvelle confirmation');
      assert.deepEqual([tables, entrees], [[TABLE], []], 'seule la table des confirmations est écrite');
      const z = nouvelle.body;
      assert.deepEqual([z.dateFinAnnoncee, z.dateEnvoi, z.portee], ['2025-03-17', b.jour, PORTEE.enVigueur], 'nouvelle confirmation : le 17-03 annoncé de nouveau');
      assert.deepEqual(await etat(c.id), { code: 'CONFIRMEE', libelle: LIBELLES.CONFIRMEE, alerte: null, dateFin: '2025-03-17' }, 'retour au 17-03-2025 : confirmée par la nouvelle confirmation');
      assert.deepEqual((await lu(c.id)).confirmations.map((w) => [w.id, w.portee]), [[z.id, PORTEE.enVigueur], [y.id, PORTEE.remplacee], [x.id, PORTEE.remplacee]], 'les deux précédentes remplacées');
      assert.equal(await ligneDe(c.id), null, 'plus listé');
      await b.refuse(() => confirmer(c.id, corpsConfirmation({ dateEnvoi: fr(b.jour) })), 409, REFUS.dejaConfirmee, 'la dernière annonce déjà le 17-03-2025');
    });

    // R-1029-1, cas 2 de l'avis de l'expert-comptable sur la PR #1029 : 31-03 confirmé, corrigé en 15-03 confirmé, corrigé en
    // 20-03. Le texte cite le 15-03, annoncé par la dernière confirmation, et non le 31-03. Écarte : la date la plus tardive parmi
    // les confirmations valides (lecture du code d'avant l'avis : « la plus tardive » donnerait le 31-03) ; la plus ancienne ; une
    // confirmation remplacée encore dite « Plus en vigueur » ou « En vigueur ».
    test('dernière confirmation (R-1029-1, cas 2 de l’avis) : 31-03 confirmé, corrigé en 15-03 confirmé, corrigé en 20-03 — « À confirmer de nouveau », le texte cite le 15-03 (dernière confirmation), pas le 31-03 ; la plus ancienne « Remplacée par une confirmation plus récente »', async () => {
      const c = await contrat({ genre: 'regime' });
      await resilie(c.id, { dateEffet: '31-03-2025' });
      const x = await confirme(c.id, { dateEnvoi: '12-02-2025' });
      await b.ok(corriger(c.id, '15-03-2025'));
      assert.deepEqual(await etat(c.id), { code: 'A_RENOUVELER', libelle: LIBELLES.A_RENOUVELER, alerte: TEXTES.renouveler('31-03-2025', '15-03-2025'), dateFin: '2025-03-15' }, '15-03 : à confirmer de nouveau, texte citant le 31-03');
      const y = await confirme(c.id, { dateEnvoi: '14-02-2025', canal: 'COURRIEL' });
      assert.equal((await etat(c.id)).code, 'CONFIRMEE', '15-03 confirmé');
      await b.ok(corriger(c.id, '20-03-2025'));
      const alerte = TEXTES.renouveler('15-03-2025', '20-03-2025');
      assert.deepEqual(await etat(c.id), { code: 'A_RENOUVELER', libelle: LIBELLES.A_RENOUVELER, alerte, dateFin: '2025-03-20' }, '20-03 : le texte cite le 15-03 (dernière confirmation)');
      assert.ok(!alerte.includes('31-03-2025'), 'le 31-03 n’est pas cité');
      assert.deepEqual((await lu(c.id)).confirmations.map((z) => [z.id, z.dateFinAnnoncee, z.portee]), [
        [y.id, '2025-03-15', PORTEE.corrigee], [x.id, '2025-03-31', PORTEE.remplacee],
      ], 'portées : la dernière plus en vigueur, la plus ancienne remplacée');
      assert.equal((await ligneDe(c.id))?.message, alerte, 'listé avec le texte citant le 15-03');
      const z = await confirme(c.id, { dateEnvoi: '15-02-2025' });
      assert.deepEqual([z.dateFinAnnoncee, (await etat(c.id)).code], ['2025-03-20', 'CONFIRMEE'], '20-03 confirmé');
      assert.deepEqual((await lu(c.id)).confirmations.map((w) => w.portee), [PORTEE.enVigueur, PORTEE.remplacee, PORTEE.remplacee], 'une seule confirmation en vigueur');
    });

    // R-1029-1 : la dernière confirmation est la plus récente par sa date d'envoi, puis par sa saisie (date d'envoi égale), et non
    // la dernière saisie. Réception le 10-02-2025, effet le 17-03-2025 ; X (17-03) envoyée le 20-02 ; correction au 31-03 ; Y
    // (31-03) envoyée le 15-02, saisie après X mais envoyée avant : X reste la dernière ; W (31-03) envoyée le 21-02 la remplace ;
    // correction au 17-03 ; V (17-03) envoyée aussi le 21-02, saisie après W : la saisie départage. Écarte : la dernière saisie
    // (Y ferait « Confirmation notée ») ; la date d'envoi seule, l'égalité départagée par la saisie la plus ancienne (W resterait
    // la dernière : « À confirmer de nouveau ») ; un ordre pris sur le dernier jour annoncé.
    test('dernière confirmation (R-1029-1) : classée par date d’envoi, puis par saisie — une confirmation envoyée avant la dernière ne la remplace pas (« À confirmer de nouveau », texte inchangé, portée « Remplacée ») ; à date d’envoi égale, la dernière saisie fait foi', async () => {
      const c = await contrat({ genre: 'particulier' });
      await resilie(c.id);
      const x = await confirme(c.id, { dateEnvoi: '20-02-2025' });
      await b.ok(corriger(c.id, '31-03-2025'));
      const alerteX = TEXTES.renouveler('17-03-2025', '31-03-2025');
      assert.equal((await etat(c.id)).alerte, alerteX, 'correction au 31-03 : texte citant le 17-03');
      // Y, envoyée le 15-02, avant X : admise (l'état n'est pas « Confirmation notée »), mais X reste la dernière.
      const y = await confirme(c.id, { dateEnvoi: '15-02-2025', canal: 'COURRIEL' });
      assert.equal(y.dateFinAnnoncee, '2025-03-31', 'Y annonce le 31-03');
      assert.deepEqual(await etat(c.id), { code: 'A_RENOUVELER', libelle: LIBELLES.A_RENOUVELER, alerte: alerteX, dateFin: '2025-03-31' }, 'Y envoyée avant X : X reste la dernière');
      assert.deepEqual((await lu(c.id)).confirmations.map((z) => [z.id, z.portee]), [[y.id, PORTEE.remplacee], [x.id, PORTEE.corrigee]], 'Y remplacée par X, plus récente par sa date d’envoi');
      assert.equal((await ligneDe(c.id))?.statut, 'A_RENOUVELER', 'toujours listé');
      // W, envoyée le 21-02 : la dernière.
      const w = await confirme(c.id, { dateEnvoi: '21-02-2025' });
      assert.deepEqual(await etat(c.id), { code: 'CONFIRMEE', libelle: LIBELLES.CONFIRMEE, alerte: null, dateFin: '2025-03-31' }, 'W envoyée après X : confirmée');
      assert.deepEqual((await lu(c.id)).confirmations.map((z) => [z.id, z.portee]), [[w.id, PORTEE.enVigueur], [y.id, PORTEE.remplacee], [x.id, PORTEE.remplacee]], 'W en vigueur');
      await b.refuse(() => confirmer(c.id, corpsConfirmation({ dateEnvoi: '10-02-2025' })), 409, REFUS.dejaConfirmee, 'W annonce déjà le 31-03 : refus, même daté avant elle');
      // Correction au 17-03 ; V, envoyée le même jour que W et saisie après elle : la dernière.
      await b.ok(corriger(c.id, '17-03-2025'));
      assert.equal((await etat(c.id)).alerte, TEXTES.renouveler('31-03-2025', '17-03-2025'), 'retour au 17-03 : texte citant le 31-03 de W');
      const v = await confirme(c.id, { dateEnvoi: '21-02-2025', canal: 'COURRIEL' });
      assert.deepEqual(await etat(c.id), { code: 'CONFIRMEE', libelle: LIBELLES.CONFIRMEE, alerte: null, dateFin: '2025-03-17' }, 'V, même date d’envoi que W, saisie après : confirmée');
      assert.deepEqual((await lu(c.id)).confirmations.map((z) => [z.id, z.portee]), [
        [v.id, PORTEE.enVigueur], [w.id, PORTEE.remplacee], [y.id, PORTEE.remplacee], [x.id, PORTEE.remplacee],
      ], 'V en vigueur, les autres remplacées');
      assert.equal(await ligneDe(c.id), null, 'plus listé');
    });

    // R-1029-1, portée exposée : la réponse de la saisie rend la confirmation telle que la lecture la rend ensuite (convention du
    // test « confirmation notée » : « confirmation lue telle que rendue à la saisie »). Une confirmation envoyée avant la dernière
    // n'est pas la dernière : elle est « Remplacée par une confirmation plus récente » dès sa saisie. Écarte : une réponse « En
    // vigueur » pour une confirmation que la lecture dit remplacée (portée calculée comme si la confirmation saisie était
    // toujours la dernière).
    test('portée rendue à la saisie (R-1029-1) : une confirmation envoyée avant la dernière est rendue « Remplacée par une confirmation plus récente », comme à la lecture', async () => {
      const c = await contrat({ genre: 'particulier' });
      await resilie(c.id);
      await confirme(c.id, { dateEnvoi: '20-02-2025' });
      await b.ok(corriger(c.id, '31-03-2025'));
      const y = await confirme(c.id, { dateEnvoi: '15-02-2025' });
      const lue = (await lu(c.id)).confirmations.find((z) => z.id === y.id);
      assert.equal(lue?.portee, PORTEE.remplacee, 'lecture : remplacée par la confirmation envoyée le 20-02');
      assert.deepEqual(y, lue, 'réponse de la saisie identique à la lecture');
    });

    // Réponse à la carte « Alerter aussi quand un client professionnel résilie sans confirmation notée ? » en attente : option
    // recommandée appliquée, « Non, noter seulement » (choix par défaut, à confirmer). Écarte : une alerte pour un professionnel
    // (régime « Non ») ; une confirmation refusée à un professionnel ; une alerte ou une saisie pour une résiliation de la société ;
    // le texte A pour une rétractation (B sans article) ; un contrat terminé exclu de la liste, un contrat annulé listé ; un régime
    // lu sur le seul contrat (client devenu particulier oublié).
    test('jamais d’alerte pour un professionnel ni pour une résiliation de la société : professionnel — « À confirmer » sans alerte, non listé, confirmation admise ; société (consommateur) — « Sans objet », non listé, confirmation 409 ; rétractation d’un consommateur — texte B ; contrat terminé listé, contrat annulé « Sans objet » et non listé ; client devenu particulier listé', async () => {
      const pro = await contrat();
      await resilie(pro.id);
      assert.deepEqual(await etat(pro.id), { code: 'A_CONFIRMER', libelle: LIBELLES.A_CONFIRMER, alerte: null, dateFin: '2025-03-17' }, 'professionnel : à confirmer, sans alerte');
      assert.equal(await ligneDe(pro.id), null, 'professionnel : non listé');
      await confirme(pro.id);
      assert.equal((await etat(pro.id)).code, 'CONFIRMEE', 'professionnel : confirmation admise');
      for (const genre of ['particulier', 'regime']) {
        const societe = await contrat({ genre });
        await resilie(societe.id, { initiative: 'SOCIETE' });
        assert.deepEqual(await lu(societe.id), { aujourdhui: jourSociete(), etat: { code: 'SANS_OBJET', libelle: LIBELLES.SANS_OBJET, alerte: null, dateFin: null }, confirmations: [] }, `${genre}, société : sans objet`);
        assert.equal(await ligneDe(societe.id), null, `${genre}, société : non listé`);
        await b.refuse(() => confirmer(societe.id), 409, REFUS.resiliationSociete, `${genre}, société : confirmation refusée`);
      }
      // Rétractation d'un consommateur reçue le 05-01-2025, effet le 03-01-2025 (entre la veille du début et la réception).
      const retractation = await contrat({ genre: 'particulier' });
      await resilie(retractation.id, { nature: 'RETRACTATION', dateDemande: '05-01-2025', dateEffet: '03-01-2025' });
      assert.deepEqual(await etat(retractation.id), { code: 'A_CONFIRMER', libelle: LIBELLES.A_CONFIRMER, alerte: TEXTES.b('05-01-2025'), dateFin: '2025-01-03' }, 'rétractation : texte B');
      assert.equal((await ligneDe(retractation.id))?.message, TEXTES.b('05-01-2025'), 'rétractation : listée avec le texte B');
      // Motif légal autre que la rétractation : texte A.
      const faute = await contrat({ genre: 'regime' });
      await resilie(faute.id, { nature: 'FAUTE_PRESTATAIRE', dateEffet: '10-02-2025' });
      assert.equal((await etat(faute.id)).alerte, TEXTES.a('10-02-2025', '10-02-2025'), 'inexécution par le prestataire : texte A');
      // Contrat terminé (résiliation passée, clôturé) : listé ; contrat annulé : sans objet, non listé.
      const termine = await contrat({ genre: 'particulier' });
      await resilie(termine.id);
      await b.ok(b.changerStatut(termine.id, 'TERMINE'));
      assert.equal((await ligneDe(termine.id))?.statut, 'A_CONFIRMER', 'contrat terminé : listé');
      await confirme(termine.id);
      assert.equal((await etat(termine.id)).code, 'CONFIRMEE', 'contrat terminé : confirmation admise (N-K3b3-4)');
      const annule = await contrat({ genre: 'particulier', preavisMois: 0 });
      await resilieAnnulable(annule.id);
      assert.ok(await ligneDe(annule.id), 'contrat actif résilié : listé');
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      assert.deepEqual((await etat(annule.id)).code, 'SANS_OBJET', 'contrat annulé : sans objet');
      assert.equal(await ligneDe(annule.id), null, 'contrat annulé : non listé');
      // Client devenu particulier : contrat au régime « Non », client passé au type particulier ensuite.
      const devenu = await nouveauClient('B2B_FRANCE', 'devenu particulier');
      const c = await b.creerContrat({ client: devenu, regimeConsommateur: false });
      await resilie(c.id);
      assert.equal(await ligneDe(c.id), null, 'entreprise au régime « Non » : non listée');
      assert.equal((await b.ok(b.appeler('put', `/clients/${devenu.id}`, { typeClient: 'PARTICULIER' }))).typeClient, 'PARTICULIER');
      assert.equal((await ligneDe(c.id))?.message, TEXTES.a('10-02-2025', '17-03-2025'), 'client devenu particulier : listé');
    });

    // Lien B2 : la confirmation porte sur la résiliation notée à l'instant qu'elle copie. Écarte : un canal gardé après l'annulation
    // (CHECK : refus 500) ; des confirmations effacées par l'annulation de la résiliation ; une confirmation d'une résiliation annulée
    // qui vaudrait pour une résiliation notée de nouveau, même au même dernier jour du service.
    test('annulation de la résiliation : canal, précision et date d’envoi vidés (base, réponse, journal ANNULATION_RESILIATION) ; confirmations gardées, portée « Résiliation annulée ou notée de nouveau depuis », état « Sans objet » ; résiliation notée de nouveau au même dernier jour : « À confirmer », l’ancienne confirmation ne vaut pas pour elle', async () => {
      const c = await contrat({ genre: 'particulier', preavisMois: 0 });
      const effet = plusJours(b.jour, 20);
      await resilieAnnulable(c.id, { canal: 'AUTRE', canalPrecision: 'Appel enregistré', dateEnvoi: fr(b.jour) });
      const x = await confirme(c.id, { dateEnvoi: fr(b.jour) });
      const { res, nouvelles } = await ecriture(() => annulerResiliation(c.id), 200, 'annulation de la résiliation');
      assert.deepEqual(choisir(res.body, CANAL), SANS_CANAL, 'réponse : canal vidé');
      assert.deepEqual(sans(await canalEnBase(c.id), ['statut']), { canal: null, precision: null, envoi: null, effet: null, noteeLe: null }, 'en base : canal vidé avec la résiliation');
      assert.deepEqual(nouvelles.map((e) => e.action), ['ANNULATION_RESILIATION'], 'entrée de l’annulation');
      assert.deepEqual(choisir(nouvelles[0].avant, CANAL), { resiliationCanal: 'AUTRE', resiliationCanalPrecision: 'Appel enregistré', resiliationEnvoyeeLe: minuit(b.jour) }, 'journal : avant avec le canal');
      assert.deepEqual(choisir(nouvelles[0].apres, CANAL), SANS_CANAL, 'journal : après sans canal');
      assert.deepEqual(await lu(c.id), {
        aujourdhui: jourSociete(), etat: { code: 'SANS_OBJET', libelle: LIBELLES.SANS_OBJET, alerte: null, dateFin: null },
        confirmations: [{ ...x, portee: PORTEE.resiliationAnnulee }],
      }, 'confirmation gardée, sans objet');
      assert.equal(await ligneDe(c.id), null, 'non listé');
      await resilieAnnulable(c.id, { canal: 'COURRIEL' });
      assert.equal((await canalEnBase(c.id)).effet, effet, 'même dernier jour du service');
      assert.deepEqual(await etat(c.id), { code: 'A_CONFIRMER', libelle: LIBELLES.A_CONFIRMER, alerte: TEXTES.a(fr(b.jour), fr(effet)), dateFin: effet }, 'résiliation notée de nouveau : à confirmer');
      assert.deepEqual((await lu(c.id)).confirmations.map((z) => z.portee), [PORTEE.resiliationAnnulee], 'l’ancienne confirmation ne vaut pas pour la nouvelle résiliation');
      const y = await confirme(c.id, { dateEnvoi: fr(b.jour) });
      assert.equal(y.portee, PORTEE.enVigueur, 'nouvelle confirmation admise');
    });

    // Fuseau de la société, parmi les fuseaux français admis : Pacific/Wallis (UTC+12) et Pacific/Tahiti (UTC−10). Pour chacun,
    // la date d'envoi du jour de ce fuseau est admise et celle du lendemain refusée, par l'API et par la base ; leurs jours
    // civils diffèrent 22 heures sur 24 (de 12:00 à 10:00 UTC), et le jour de Wallis est alors refusé à Tahiti. Écarte : un
    // « aujourd'hui » pris en UTC, au fuseau du serveur ou à Paris, par l'API ou par le déclencheur (hors de 10:00 à 12:00 UTC, où
    // ces jours coïncident tous).
    test('fuseau de la société : la date d’envoi de la confirmation est au plus tard aujourd’hui au fuseau de la société, pour l’API et pour la base (Wallis, Tahiti) ; témoin de la base indépendant de l’heure du passage (Kiritimati et Pago Pago posés en base, T1 de l’audit des droits de #1029)', async () => {
      const c = await contrat({ genre: 'particulier' });
      await resilie(c.id);
      try {
        for (const fuseau of ['Pacific/Wallis', 'Pacific/Tahiti']) {
          await b.ok(b.appeler('put', '/company', { fuseauHoraire: fuseau }));
          const jour = jourDans(fuseau);
          assert.equal((await lu(c.id)).aujourdhui, jour, `${fuseau} : aujourd’hui`);
          await b.refuse(() => confirmer(c.id, corpsConfirmation({ dateEnvoi: fr(lendemain(jour)) })), 400, REFUS.apresAujourdhui(fr(jour)), `${fuseau} : lendemain refusé`);
          assert.equal((await essaiRetour([insertion(c.id, { dateEnvoi: `'${lendemain(jour)}'` })])).erreur?.message, BASE.dateEnvoi, `${fuseau} : base, lendemain refusé`);
          assert.equal((await essaiRetour([insertion(c.id, { dateEnvoi: `'${jour}'` })])).lignes?.length, 1, `${fuseau} : base, jour du fuseau admis`);
          const x = await confirme(c.id, { dateEnvoi: fr(jour) });
          await b.ok(annulerConfirmation(c.id, x.id));
        }
        // Témoin indépendant de l'heure du passage (audit droits et sécurité de #1029, mutant « aujourd'hui » de la base pris en
        // UTC) : entre 10:00 et 12:00 UTC, Wallis et Tahiti ont le jour civil d'UTC et de Paris, et ne départagent rien. Deux fuseaux
        // posés en base, hors de la liste de l'écran (UTC+14 et UTC−11), dont l'un au moins n'a, à tout instant, ni le jour d'UTC
        // ni celui de Paris : la base doit lire le fuseau de la société.
        for (const fuseau of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
          await b.sql.query('UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = \'singleton\'', [fuseau]);
          const jour = jourDans(fuseau);
          assert.equal((await essaiRetour([insertion(c.id, { dateEnvoi: `'${lendemain(jour)}'` })])).erreur?.message, BASE.dateEnvoi, `${fuseau} (en base) : lendemain refusé`);
          assert.equal((await essaiRetour([insertion(c.id, { dateEnvoi: `'${jour}'` })])).lignes?.length, 1, `${fuseau} (en base) : jour du fuseau admis`);
        }
        await b.sql.query('UPDATE "CompanySettings" SET "fuseauHoraire" = \'Pacific/Tahiti\' WHERE "id" = \'singleton\'');
        const wallis = jourDans('Pacific/Wallis');
        const tahiti = jourDans('Pacific/Tahiti');
        if (wallis !== tahiti) {
          await b.refuse(() => confirmer(c.id, corpsConfirmation({ dateEnvoi: fr(wallis) })), 400, REFUS.apresAujourdhui(fr(tahiti)), 'jour de Wallis refusé à Tahiti');
          assert.equal((await essaiRetour([insertion(c.id, { dateEnvoi: `'${wallis}'` })])).erreur?.message, BASE.dateEnvoi, 'base : jour de Wallis refusé à Tahiti');
        }
      } finally {
        await b.ok(b.appeler('put', '/company', { fuseauHoraire: 'Europe/Paris' }));
      }
    });

    // ==================================================================================================================
    // Base : canal de la résiliation.
    // ==================================================================================================================

    // Écarte : un canal hors liste ; « autre » sans précision, ou une précision pour un autre canal ; une précision trop courte ou
    // trop longue après rognage ; une date d'envoi après la réception ; un canal, une précision ou une date d'envoi sans résiliation ;
    // une résiliation nouvelle sans canal admise par une écriture directe ; une contrainte trop stricte (précision de 3 ou de 100
    // caractères rognée, envoi le jour de la réception, canal sans date d'envoi).
    test('base, canal : CHECK ContratRecurrent_resiliation_canal_check (liste, précision pour « autre » seulement, bornes rognées, date d’envoi au plus tard la réception, rien sans résiliation) ; déclencheur : résiliation nouvelle sans canal refusée (message exact) ; témoins admis', async () => {
      const c = await contrat();
      const complet = (extra = {}) => ({ resiliationDemandeLe: '2025-02-10', resiliationInitiative: 'CLIENT', resiliationNature: 'ORDINAIRE', resiliationEffetLe: '2025-03-17',
        resiliationMotif: 'TEST motif SQL', resiliationNoteeParId: b.secours.id, resiliationNoteeLe: '2025-02-10 10:00:00', resiliationCanal: 'LETTRE_RECOMMANDEE', ...extra });
      const essai = (valeurs) => {
        const cles = Object.keys(valeurs);
        return b.essaiSql([[`UPDATE "ContratRecurrent" SET ${cles.map((k, i) => `"${k}" = $${i + 2}`).join(', ')} WHERE "id" = $1`, [c.id, ...cles.map((k) => valeurs[k])]]]);
      };
      for (const [quoi, valeurs] of [
        ['canal hors liste', complet({ resiliationCanal: 'LETTRE' })],
        ['canal en minuscules', complet({ resiliationCanal: 'courriel' })],
        ['autre sans précision', complet({ resiliationCanal: 'AUTRE' })],
        ['précision avec un autre canal', complet({ resiliationCanalPrecision: 'abc' })],
        ['précision de 2 caractères rognée', complet({ resiliationCanal: 'AUTRE', resiliationCanalPrecision: '  ab  ' })],
        ['précision de 101 caractères', complet({ resiliationCanal: 'AUTRE', resiliationCanalPrecision: 'x'.repeat(101) })],
        ['envoi après la réception', complet({ resiliationEnvoyeeLe: '2025-02-11' })],
        ['canal sans résiliation', { resiliationCanal: 'LETTRE_RECOMMANDEE' }],
        ['précision sans résiliation', { resiliationCanalPrecision: 'abc' }],
        ['date d’envoi sans résiliation', { resiliationEnvoyeeLe: '2025-02-01' }],
      ]) {
        const erreur = await essai(valeurs);
        assert.deepEqual([erreur?.code, erreur?.constraint], ['23514', 'ContratRecurrent_resiliation_canal_check'], `${quoi} : ${erreur?.message}`);
      }
      const sansCanal = await essai(complet({ resiliationCanal: null }));
      assert.deepEqual([sansCanal?.code, sansCanal?.message], ['23514', BASE.canalRequis], 'résiliation nouvelle sans canal');
      const sansCanalAvecEnvoi = await essai(complet({ resiliationCanal: null, resiliationEnvoyeeLe: '2025-02-01' }));
      assert.equal(sansCanalAvecEnvoi?.message, BASE.canalRequis, 'résiliation nouvelle sans canal, avec une date d’envoi');
      for (const [quoi, valeurs] of [
        ['lettre recommandée, sans date d’envoi', complet()],
        ['autre, précision de 3 caractères rognée', complet({ resiliationCanal: 'AUTRE', resiliationCanalPrecision: '  abc  ' })],
        ['autre, précision de 100 caractères', complet({ resiliationCanal: 'AUTRE', resiliationCanalPrecision: 'x'.repeat(100) })],
        ['envoi le jour de la réception', complet({ resiliationEnvoyeeLe: '2025-02-10' })],
        ['envoi avant la réception', complet({ resiliationCanal: 'COURRIEL', resiliationEnvoyeeLe: '2024-12-31' })],
        ...CANAUX.filter((k) => k !== 'AUTRE').map((k) => [`canal ${k}`, complet({ resiliationCanal: k })]),
      ]) assert.equal(await essai(valeurs), null, `${quoi} : admis`);
    });

    // N6 du contrôle du cadrage : le canal, la précision et la date d'envoi sont figés tant que la résiliation est notée, même par
    // une correction de la date d'effet. Écarte : un canal modifiable en place ; un canal changé en même temps qu'une correction
    // valide ; une garde qui bloquerait la correction qui garde le canal ou l'annulation (vidage complet).
    test('base, canal figé : canal, précision et date d’envoi ne changent pas tant que la résiliation est notée (message exact), même avec une correction de la date d’effet ; correction qui garde le canal et vidage complet admis', async () => {
      const c = await contrat();
      await resilie(c.id, { canal: 'AUTRE', canalPrecision: 'Dépôt à l’accueil', dateEnvoi: '07-02-2025' });
      const AD = b.comptes.AD.id;
      const essai = (ensemble) => b.essaiSql([[`UPDATE "ContratRecurrent" SET ${ensemble} WHERE "id" = $1`, [c.id]]]);
      const correction = `"resiliationEffetLe" = '2025-03-25', "resiliationCorrigeeLe" = "resiliationNoteeLe" + interval '1 hour', "resiliationCorrigeeParId" = '${AD}'`;
      for (const ensemble of [
        `"resiliationCanal" = 'COURRIEL', "resiliationCanalPrecision" = NULL`,
        `"resiliationCanalPrecision" = 'Dépôt au guichet'`,
        `"resiliationEnvoyeeLe" = '2025-02-08'`,
        '"resiliationEnvoyeeLe" = NULL',
        `"resiliationCanal" = 'COURRIEL', "resiliationCanalPrecision" = NULL, ${correction}`,
        `"resiliationCanalPrecision" = 'Dépôt au guichet', ${correction}`,
        `"resiliationEnvoyeeLe" = '2025-02-09', ${correction}`,
      ]) {
        const erreur = await essai(ensemble);
        assert.deepEqual([erreur?.code, erreur?.message], ['23514', BASE.resiliationFigee], `${ensemble.slice(0, 120)} : ${JSON.stringify(erreur)}`);
      }
      assert.equal(await essai(correction), null, 'correction qui garde le canal : admise');
      assert.equal(await essai(`"resiliationCanal" = "resiliationCanal", "resiliationCanalPrecision" = "resiliationCanalPrecision", "resiliationEnvoyeeLe" = "resiliationEnvoyeeLe"`), null, 'mêmes valeurs réécrites : admis');
      const vider = ['resiliationDemandeLe', 'resiliationInitiative', 'resiliationNature', 'resiliationEffetLe', 'resiliationMotif', 'resiliationNoteeParId', 'resiliationNoteeLe', ...CANAL].map((k) => `"${k}" = NULL`).join(', ');
      assert.equal(await essai(vider), null, 'vidage complet (annulation) : admis');
      const garde = await essai(vider.replace('"resiliationCanal" = NULL, ', ''));
      assert.deepEqual([garde?.code, garde?.constraint], ['23514', 'ContratRecurrent_resiliation_canal_check'], 'annulation qui garderait le canal : refusée');
    });

    // Règle 4 de la méthode : une résiliation notée avant le lot garde un canal vide (écrite ici déclencheurs suspendus, comme
    // avant le lot). Écarte : un canal exigé après coup (correction refusée) ; un canal posé en place sur une résiliation existante ;
    // une confirmation refusée faute de canal.
    test('résiliation notée avant le lot (canal vide, écrite déclencheurs suspendus) : fiche sans canal, correction admise qui le garde vide, canal posé en place refusé, confirmation admise', async () => {
      const c = await contrat({ genre: 'particulier' });
      await sousReplica([[`UPDATE "ContratRecurrent" SET "resiliationDemandeLe" = '2025-02-10', "resiliationInitiative" = 'CLIENT', "resiliationNature" = 'ORDINAIRE',
        "resiliationEffetLe" = '2025-03-17', "resiliationMotif" = 'TEST résiliation d’avant le lot', "resiliationNoteeParId" = $2, "resiliationNoteeLe" = '2025-02-10 10:00:00' WHERE "id" = $1`, [c.id, b.secours.id]]]);
      assert.deepEqual(choisir(await fiche(c.id), [...CANAL, 'resiliationEffetLe']), { ...SANS_CANAL, resiliationEffetLe: minuit('2025-03-17') }, 'fiche : résiliation sans canal');
      const erreur = await b.essaiSql([['UPDATE "ContratRecurrent" SET "resiliationCanal" = \'LETTRE_RECOMMANDEE\' WHERE "id" = $1', [c.id]]]);
      assert.equal(erreur?.message, BASE.resiliationFigee, 'canal posé en place : refusé');
      const corrige = await b.ok(corriger(c.id, '31-03-2025'));
      assert.deepEqual(choisir(corrige, [...CANAL, 'resiliationEffetLe']), { ...SANS_CANAL, resiliationEffetLe: minuit('2025-03-31') }, 'correction admise, canal toujours vide');
      const x = await confirme(c.id);
      assert.deepEqual([x.dateFinAnnoncee, x.portee], ['2025-03-31', PORTEE.enVigueur], 'confirmation admise');
    });

    // ==================================================================================================================
    // Base : table ConfirmationResiliation (déclencheur proteger_confirmation_resiliation, CHECK ; plus d'index unique partiel
    // depuis le commit 3e32040d, R-1029-1).
    // ==================================================================================================================

    // Écarte : un horodatage pris de l'écriture ; une confirmation créée annulée ; une confirmation qui ne copierait pas la
    // résiliation notée (autre instant de saisie, autre dernier jour), d'une résiliation de la société ou d'un contrat sans
    // résiliation ; une date d'envoi avant la réception ou future ; un canal, une référence ou un nom d'auteur hors bornes.
    test('base, ajout : horodatage imposé ; annulation à la création refusée ; incohérence avec la résiliation (instant, dernier jour, résiliation de la société, contrat sans résiliation) refusée ; date d’envoi avant la réception ou future refusée ; CHECK canal, référence, auteur ; témoins admis', async () => {
      const c = await contrat({ genre: 'particulier' });
      await resilie(c.id);
      const societe = await contrat({ genre: 'particulier' });
      await resilie(societe.id, { initiative: 'SOCIETE' });
      const libre = await contrat({ genre: 'particulier' });
      const debut = await horlogeBase();
      const temoin = await essaiRetour([insertion(c.id, { createdAt: '\'2000-01-01 00:00:00+00\'' })]);
      assert.equal(temoin.lignes?.length, 1, `témoin admis : ${JSON.stringify(temoin.erreur)}`);
      assert.ok(entre(temoin.lignes[0].createdAt, debut, await horlogeBase()), `horodatage imposé (${temoin.lignes[0].createdAt.toISOString()})`);
      const aujourdhuiParis = jourDans('Europe/Paris');
      for (const [quoi, contratId, surcharges, message] of [
        ['créée annulée (motif)', c.id, { motifAnnulation: '\'TEST motif\'' }, BASE.sansAnnulation],
        ['créée annulée (instant)', c.id, { annuleeLe: 'now()' }, BASE.sansAnnulation],
        ['créée annulée (auteur)', c.id, { annuleeParId: `'${b.secours.id}'`, annuleeParNom: '\'TEST\'' }, BASE.sansAnnulation],
        ['autre instant de saisie', c.id, { resiliationNoteeLe: 'c."resiliationNoteeLe" + interval \'1 millisecond\'' }, BASE.incoherente],
        ['autre dernier jour', c.id, { dateFinAnnoncee: '(c."resiliationEffetLe" + interval \'1 day\')::date' }, BASE.incoherente],
        ['résiliation de la société', societe.id, {}, BASE.incoherente],
        ['contrat sans résiliation', libre.id, { resiliationNoteeLe: '\'2025-02-10 10:00:00\'', dateFinAnnoncee: '\'2025-03-17\'', dateEnvoi: '\'2025-02-12\'' }, BASE.incoherente],
        ['envoi la veille de la réception', c.id, { dateEnvoi: '\'2025-02-09\'' }, BASE.dateEnvoi],
        ['envoi demain (Paris)', c.id, { dateEnvoi: `'${lendemain(aujourdhuiParis)}'` }, BASE.dateEnvoi],
      ]) {
        const { erreur } = await essaiRetour([insertion(contratId, surcharges)]);
        assert.equal(erreur?.message, message, `${quoi} : ${JSON.stringify(erreur)}`);
      }
      for (const [quoi, surcharges, contrainte] of [
        ['canal hors liste', { canal: '\'COURRIER\'' }, 'ConfirmationResiliation_canal_check'],
        ['canal de la résiliation', { canal: '\'LETTRE_RECOMMANDEE\'' }, 'ConfirmationResiliation_canal_check'],
        ['référence de 2 caractères rognée', { reference: '\'  ab  \'' }, 'ConfirmationResiliation_reference_check'],
        ['référence de 101 caractères', { reference: `'${'x'.repeat(101)}'` }, 'ConfirmationResiliation_reference_check'],
        ['auteur sans nom', { auteurNom: '\'   \'' }, 'ConfirmationResiliation_auteur_nomme'],
      ]) {
        const { erreur } = await essaiRetour([insertion(c.id, surcharges)]);
        assert.deepEqual([erreur?.code, erreur?.constraint], ['23514', contrainte], `${quoi} : ${JSON.stringify(erreur)}`);
      }
      for (const [quoi, surcharges] of [
        ['courriel, référence de 3 caractères rognée', { canal: '\'COURRIEL\'', reference: '\'  abc  \'' }],
        ['référence de 100 caractères', { reference: `'${'x'.repeat(100)}'` }],
        ['envoi aujourd’hui (Paris)', { dateEnvoi: `'${aujourdhuiParis}'` }],
      ]) assert.equal((await essaiRetour([insertion(c.id, surcharges)])).lignes?.length, 1, `${quoi} : admis`);
    });

    // Écarte : une confirmation modifiable en place (chaque colonne copiée ou saisie) ; une annulation qui changerait aussi une
    // autre colonne ; une annulation d'une confirmation annulée (motif écrasé) ; un retour de l'annulation ; un instant
    // d'annulation pris de l'écriture ; une annulation incomplète (CHECK) ; une suppression ou un vidage admis ; un déclencheur qui
    // compterait les confirmations annulées, ou n'empêcherait pas une seconde confirmation du dernier jour que la dernière annonce.
    test('base, ajout seul : toute modification autre que l’annulation motivée refusée (chaque colonne, annulation d’une annulée, retour de l’annulation) ; annulation admise, instant imposé ; CHECK de l’annulation ; DELETE et TRUNCATE refusés ; seconde confirmation du même dernier jour refusée par le déclencheur, admise après l’annulation de la première', async () => {
      const c = await contrat({ genre: 'particulier' });
      await resilie(c.id);
      const x = await confirme(c.id, { reference: 'REF-001' });
      const autre = await contrat({ genre: 'particulier' });
      const surX = (ensemble) => [`UPDATE "${TABLE}" SET ${ensemble} WHERE "id" = '${x.id}' RETURNING *`, []];
      const annulation = `"motifAnnulation" = 'TEST annulation SQL', "annuleeParId" = '${b.secours.id}', "annuleeParNom" = 'TEST auteur SQL'`;
      for (const ensemble of [
        `"canal" = 'COURRIEL'`, `"reference" = 'REF-002'`, '"reference" = NULL', `"dateEnvoi" = '2025-02-13'`, `"dateFinAnnoncee" = '2025-03-18'`,
        `"resiliationNoteeLe" = "resiliationNoteeLe" + interval '1 second'`, `"auteurId" = '${b.comptes.AD.id}'`, `"auteurNom" = 'TEST autre auteur'`,
        `"createdAt" = "createdAt" - interval '1 day'`, `"contratRecurrentId" = '${autre.id}'`, `"id" = '${randomUUID()}'`, '"canal" = "canal"',
        `${annulation}, "reference" = 'REF-002'`, `${annulation}, "canal" = 'COURRIEL'`,
      ]) {
        const { erreur } = await essaiRetour([surX(ensemble)]);
        assert.equal(erreur?.message, BASE.annulationSeule, `${ensemble.slice(0, 80)} : ${JSON.stringify(erreur)}`);
      }
      // Annulation admise, instant imposé.
      const debut = await horlogeBase();
      const admise = await essaiRetour([surX(`${annulation}, "annuleeLe" = '2000-01-01 00:00:00+00'`)]);
      assert.equal(admise.lignes?.length, 1, `annulation admise : ${JSON.stringify(admise.erreur)}`);
      assert.ok(entre(admise.lignes[0].annuleeLe, debut, await horlogeBase()), `instant imposé (${admise.lignes[0].annuleeLe.toISOString()})`);
      // CHECK de l'annulation : motif trop court, auteur absent ou sans nom.
      for (const [quoi, ensemble] of [
        ['motif de 2 caractères', `"motifAnnulation" = 'ab', "annuleeParId" = '${b.secours.id}', "annuleeParNom" = 'TEST'`],
        ['sans auteur', `"motifAnnulation" = 'TEST motif SQL', "annuleeParNom" = 'TEST'`],
        ['auteur sans nom', `"motifAnnulation" = 'TEST motif SQL', "annuleeParId" = '${b.secours.id}', "annuleeParNom" = '  '`],
      ]) {
        const { erreur } = await essaiRetour([surX(ensemble)]);
        assert.deepEqual([erreur?.code, erreur?.constraint], ['23514', 'ConfirmationResiliation_annulation_check'], `${quoi} : ${JSON.stringify(erreur)}`);
      }
      // Une confirmation annulée ne se modifie plus : ni seconde annulation, ni retour.
      for (const [quoi, ensemble] of [
        ['seconde annulation', `"motifAnnulation" = 'TEST autre motif', "annuleeParId" = '${b.secours.id}', "annuleeParNom" = 'TEST'`],
        ['retour de l’annulation', '"motifAnnulation" = NULL, "annuleeLe" = NULL, "annuleeParId" = NULL, "annuleeParNom" = NULL'],
      ]) {
        const { erreur } = await essaiRetour([surX(annulation), surX(ensemble)]);
        assert.equal(erreur?.message, BASE.annulationSeule, `${quoi} : ${JSON.stringify(erreur)}`);
      }
      // Suppression et vidage refusés.
      assert.equal((await essaiRetour([[`DELETE FROM "${TABLE}" WHERE "id" = $1`, [x.id]]])).erreur?.message, BASE.suppression, 'DELETE');
      assert.equal((await essaiRetour([[`TRUNCATE "${TABLE}"`, []]])).erreur?.message, BASE.vidage, 'TRUNCATE');
      // Déclencheur (R-1029-1, à la place de l'index unique partiel) : une seconde confirmation du même dernier jour refusée, la
      // dernière l'annonçant déjà, même datée avant elle ; admise après l'annulation de la première.
      const doublon = await essaiRetour([insertion(c.id)]);
      assert.equal(doublon.erreur?.message, BASE.derniere, `doublon : ${JSON.stringify(doublon.erreur)}`);
      assert.equal((await essaiRetour([surX(annulation), insertion(c.id)])).lignes?.length, 1, 'après l’annulation : admise');
      assert.equal((await confirmationsEnBase(c.id)).length, 1, 'base inchangée (transactions annulées)');
    });

    // R-1029-1 (commit 3e32040d) : le déclencheur proteger_confirmation_resiliation refuse un ajout quand la dernière confirmation
    // non annulée de la résiliation (par date d'envoi, puis par saisie) annonce déjà ce dernier jour, la ligne du contrat
    // verrouillée (FOR UPDATE). Écarte : l'index unique d'avant l'avis (une confirmation plus ancienne du même jour refuserait
    // l'ajout) ; un refus jugé sur la dernière saisie au lieu de la dernière envoyée, dans un sens ou dans l'autre ; un refus qui
    // compterait une confirmation annulée ; un déclencheur sans verrou ou sans ce refus (deux ajouts simultanés, aucun ne voyant
    // l'autre, passeraient tous deux).
    test('base, dernière confirmation : ajout direct refusé quand la dernière (par date d’envoi, puis saisie) annonce déjà le dernier jour noté ; admis quand elle en annonce un autre, même si une plus ancienne l’annonce, et après son annulation ; deux ajouts simultanés, un seul passe (verrou du contrat)', async () => {
      // A → B → A : X (17-03) envoyée le 12-02 ; correction au 31-03 ; Y (31-03) envoyée le 13-02 ; retour au 17-03.
      const c = await contrat({ genre: 'particulier' });
      await resilie(c.id);
      await confirme(c.id);
      assert.equal((await essaiRetour([insertion(c.id)])).erreur?.message, BASE.derniere, 'X annonce déjà le 17-03 : refusé');
      await b.ok(corriger(c.id, '31-03-2025'));
      assert.equal((await essaiRetour([insertion(c.id)])).lignes?.length, 1, 'correction au 31-03 : X, la dernière, annonce le 17-03 ; ajout du 31-03 admis');
      await confirme(c.id, { dateEnvoi: '13-02-2025' });
      assert.equal((await essaiRetour([insertion(c.id, { dateEnvoi: '\'2025-02-14\'' })])).erreur?.message, BASE.derniere, 'Y annonce déjà le 31-03 : refusé');
      await b.ok(corriger(c.id, '17-03-2025'));
      const retour = await essaiRetour([insertion(c.id)]);
      assert.equal(retour.lignes?.length, 1, `retour au 17-03 : X l’annonce, mais la dernière (Y) annonce le 31-03 ; admis (${JSON.stringify(retour.erreur)})`);
      // Dernière par date d'envoi et non par saisie : X (17-03) envoyée le 20-02, puis Y (31-03) envoyée le 15-02, saisie après X.
      const d = await contrat({ genre: 'particulier' });
      await resilie(d.id);
      const x = await confirme(d.id, { dateEnvoi: '20-02-2025' });
      await b.ok(corriger(d.id, '31-03-2025'));
      await confirme(d.id, { dateEnvoi: '15-02-2025', canal: 'COURRIEL' });
      assert.equal((await essaiRetour([insertion(d.id)])).lignes?.length, 1, 'la dernière envoyée (X) annonce le 17-03 : ajout du 31-03 admis, bien que la dernière saisie (Y) l’annonce');
      await b.ok(corriger(d.id, '17-03-2025'));
      assert.equal((await etat(d.id)).code, 'CONFIRMEE', 'retour au 17-03 : X, la dernière envoyée, l’annonce');
      assert.equal((await essaiRetour([insertion(d.id)])).erreur?.message, BASE.derniere, 'X annonce déjà le 17-03 : refusé, bien que la dernière saisie (Y) annonce le 31-03');
      await b.refuse(() => confirmer(d.id), 409, REFUS.dejaConfirmee, 'API : même refus');
      // Annulation de X : la dernière non annulée est Y (31-03) ; l'ajout du 17-03 est admis.
      assert.equal((await essaiRetour([surConfirmation(x.id), insertion(d.id)])).lignes?.length, 1, 'X annulée : la dernière (Y) annonce le 31-03 ; admis');
      assert.equal((await confirmationsEnBase(d.id)).length, 2, 'base inchangée (transactions annulées)');

      // Deux ajouts simultanés sur un contrat sans confirmation : le second attend le verrou du contrat, puis voit le premier.
      const e = await contrat({ genre: 'particulier' });
      await resilie(e.id);
      const premier = await b.pool.connect();
      const second = await b.pool.connect();
      let enCours = null;
      try {
        await premier.query('BEGIN');
        await second.query('BEGIN');
        assert.equal((await premier.query(...insertion(e.id))).rows.length, 1, 'premier ajout');
        const pid = (await second.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        let fini = false;
        enCours = second.query(...insertion(e.id, { canal: '\'COURRIEL\'' })).then((r) => ({ lignes: r.rows }), (erreur) => ({ erreur })).finally(() => { fini = true; });
        let attente = false;
        for (let essai = 0; essai < 100 && !fini && !attente; essai += 1) {
          attente = (await b.sql.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1', [pid])).rows[0]?.wait_event_type === 'Lock';
          if (!attente) await new Promise((r) => setTimeout(r, 50));
        }
        assert.ok(attente && !fini, `le second ajout attend le verrou du contrat (terminé : ${fini})`);
        await premier.query('COMMIT');
        const resultat = await enCours;
        assert.equal(resultat.erreur?.message, BASE.derniere, `le second ajout, après le premier : refusé (${JSON.stringify(resultat.lignes ?? resultat.erreur?.message)})`);
      } finally {
        await premier.query('ROLLBACK').catch(() => {});
        await enCours?.catch(() => {});
        await second.query('ROLLBACK').catch(() => {});
        premier.release();
        second.release();
      }
      assert.equal((await confirmationsEnBase(e.id)).length, 1, 'une seule confirmation');
      assert.equal((await etat(e.id)).code, 'CONFIRMEE', 'confirmée par le premier ajout');
    });
  });
}
