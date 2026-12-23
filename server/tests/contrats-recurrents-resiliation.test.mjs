// Lot (k), sous-lot K-3a-2a : résiliation d'un contrat récurrent, notée sur le contrat et annulable avant son effet (issue de
// cadrage #995 ; spécification telle qu'implémentée au commit 66bb9e8b de la branche feat/k3a2a-resiliation, qui prime sur le
// cadrage d'avant le contrôle de cohérence : B1 « jusqu'au terme » hors du lot, B2 périodes facturées au-delà listées à part, B3
// borne unique, B4 clôture d'un contrat résilié, B5 contrat de maintenance « actif ou suspendu »).
//
// Décisions appliquées, mot pour mot (réponses de Nelson du 22-12-2026 aux cartes de K-3, consignées dans l'issue #995) :
//  - « Noter la résiliation sur le contrat, avec les motifs légaux d'un particulier ? » : « Oui, motifs légaux compris » ;
//  - « Comment fixer la date d'effet d'une résiliation de contrat récurrent ? » : « Au jour près » ;
//  - « Après une résiliation, garder les lignes du contrat ouvertes jusqu'à sa clôture ? » : « Oui, la date d'effet arrête tout » ;
//  - « Appliquer la hausse annuelle à un contrat résilié qui court encore ? » : « Non, prix gelé à la résiliation » ;
//  - « Résilier aussi le contrat de maintenance rattaché à un abonnement résilié ? » : « Non, Iris avertit seulement » ;
//  - « Que faire quand la date d'effet tombe dans une période déjà facturée ? » : « La lister jusqu'à son avoir » ;
//  - « Clôturer un contrat résilié à la main ou automatiquement ? » : « À la main » ;
//  - « Peut-on annuler une résiliation déjà notée sur un contrat ? » : « Avant l'effet, accord noté ».
// Avis de l'expert-comptable du 22-12-2026 avant le code (R-K3-3 : motif légal à la date demandée, sans préavis ; R-K3-5 : un
// seul préavis, et R212-2, 4° pour une résiliation par la société d'un contrat de consommateur ; R-K3-6 : annulation avant
// l'effet avec l'accord du client noté ; exemple E2 : demande le 10-03-2027, préavis de 1 mois, dernier jour le 09-04-2027,
// transposé ici en 2025, la date de la demande ne pouvant pas être future).
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, chaque refus sans
// aucune écriture (empreinte de toute la base) :
//  - modèle : sept colonnes facultatives, sans valeur par défaut, vides sur un contrat neuf, rendues null ;
//  - noter (POST …/:id/resiliation) : chaque compte du registre, journal RESILIATION (avant, après, motif) ; chaque refus de la
//    spécification, son statut, son message et son ordre ; préavis au jour près (E2, mois plafonnés, sans préavis, motif légal) ;
//    bornes de la date d'effet (veille du début, fin d'engagement sans reconduction) ; motifs du consommateur ; défaut
//    d'information (L215-1) ; avertissements (contrat de maintenance actif ou suspendu, périodes déjà facturées au-delà, R212-2) ;
//  - annuler (POST …/:id/resiliation/annulation) : chaque compte, journal ANNULATION_RESILIATION (accord du client), chaque refus,
//    jusqu'au jour d'effet inclus (horloge figée), refus qui casserait la concordance, échéancier hors limites (422) ;
//  - droits : 403 aux sept autres types de compte, 401 sans session et par une clé d'intégration, aucune route /api/v1 ;
//  - borne de la facturation : dernière période raccourcie au jour près, au prorata existant (montants au centime), échéancier
//    (`finFacturation`, `finResiliation`), aperçu, facture, facturation automatique (K-2) ; périodes facturées au-delà listées
//    sans écart de concordance, brouillon au-delà non émis, jusqu'à l'avoir total ou l'abandon ;
//  - prix gelé (K-4b) : aucune augmentation posée ni prévue, raison RESILIATION, dans l'échéancier, la liste des augmentations et
//    la tâche ; les augmentations déjà posées restent ; annulation : de nouveau due ;
//  - options figées (PATCH 409), ajout d'une ligne après l'effet (409), clôture d'un contrat résilié (lignes ouvertes closes à
//    max(effet, veille de leur début), CLOTURE_LIGNE par ligne ; refus avant l'effet, avec une échéance au-delà, avec un contrat
//    de maintenance actif) ;
//  - base : les CHECK de la migration 20261222230000_resiliation_contrat_recurrent et ses deux déclencheurs, en SQL direct.
//
// Montants : chaque attendu est écrit en dur, recalculé à part en fractions exactes (témoin `exact` d'aides/facture-echeance.mjs,
// vérifié aussi dans le test), et choisi pour qu'une autre lecture plausible de la règle donne un autre résultat ; le commentaire
// « Écarte » de chaque test nomme ces lectures et leur résultat.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, aides/base-modele.mjs, par le banc
// d'aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { describe, mock } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS as REFUS_BANC, banc, centimes, exact, fr } from './aides/facture-echeance.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot K-3a-2a : résiliation d’un contrat récurrent — noter, annuler, borne de la facturation, prix gelé, clôture (réponses de Nelson du 22-12-2026)';

// Messages exacts (apostrophe typographique), relevés dans le code du lot (contratsRecurrents/resiliation.ts, routes.ts,
// lignes.ts, facturationCalcul.ts, augmentation.ts et la migration, apostrophe droite du SQL).
const REFUS = {
  garde: REFUS_BANC.garde,
  authentification: REFUS_BANC.authentification,
  session: REFUS_BANC.session,
  motif: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.',
  introuvable: 'Contrat récurrent introuvable.',
  terminal: 'Un contrat récurrent terminé ou annulé ne se modifie plus.',
  dateDemande: 'La date de la demande doit être valide au format JJ-MM-AAAA.',
  dateEffet: 'La date d’effet (dernier jour du service, inclus) doit être valide au format JJ-MM-AAAA.',
  initiative: 'Indiquez l’initiative de la résiliation : le client ou la société.',
  nature: 'Indiquez la nature de la résiliation : ordinaire, avec le préavis du contrat, ou un motif légal (défaut d’information, rétractation, faute du prestataire, motif prévu au contrat).',
  jusquAuTerme: 'La facturation jusqu’au terme n’est pas encore disponible : notez la résiliation sans elle.',
  dejaNotee: 'Une résiliation est déjà notée sur ce contrat : annulez-la avant d’en noter une autre.',
  demandeFuture: 'La date de la demande ne peut pas être future.',
  motifLegalSociete: 'Un motif légal de résiliation est à l’initiative du client.',
  motifConsommateur: 'Ce motif (défaut d’information ou rétractation) ne vaut que pour un client consommateur ou non-professionnel.',
  preavisNonRenseigne: 'Le préavis du contrat n’est pas renseigné : renseignez-le avant de noter une résiliation ordinaire.',
  defautInformationSansReconduction: 'Le défaut d’information avant reconduction (L215-1) ne vaut que pour un contrat à reconduction tacite.',
  defautInformationAvant: (finFr) => `Le défaut d’information avant reconduction (L215-1) ne vaut qu’à compter de la reconduction tacite du contrat, après le ${finFr}.`,
  effetAvantPreavis: (jourFr, mois) => `La date d’effet est au plus tôt le ${jourFr} (la demande plus le préavis de ${mois} mois).`,
  effetAvantDemande: (jourFr) => `La date d’effet est au plus tôt le ${jourFr} (le jour de la demande).`,
  effetAvantDebut: (jourFr) => `La date d’effet est au plus tôt la veille de la date de début du contrat, le ${jourFr}.`,
  effetApresEngagement: (finFr) => `Le contrat s’arrête déjà le ${finFr}, à la fin de son engagement sans reconduction tacite : la date d’effet ne peut pas être plus tardive.`,
  aucuneResiliation: 'Aucune résiliation n’est notée sur ce contrat.',
  dateAccord: 'La date de l’accord du client doit être valide au format JJ-MM-AAAA.',
  moyenAccord: 'Indiquez le moyen de l’accord du client (de 3 à 100 caractères, sans caractère de contrôle), par exemple « courriel du client ».',
  effetPasse: (effetFr) => `La date d’effet de la résiliation, le ${effetFr}, est passée : elle ne s’annule plus.`,
  accordHorsBornes: (demandeFr) => `La date de l’accord du client est comprise entre la date de la demande, le ${demandeFr}, et aujourd’hui.`,
  annulationFacturee: (designation, debutFr) => `Une facture d’échéance couvre la période raccourcie par la résiliation (ligne « ${designation} », période commençant le ${debutFr}) : annulez-la par un avoir total, ou abandonnez son brouillon, avant d’annuler la résiliation.`,
  tropLong: 'Échéancier trop long : plus de 1 200 périodes à calculer.',
  modificationNotee: 'Une résiliation est notée : le contrat ne se modifie plus. Annulez d’abord la résiliation.',
  ligneApresEffet: (effetFr) => `Une résiliation est notée au ${effetFr} : aucune ligne ne commence après cette date.`,
  ligneApresEffetBase: (effetFr) => `Ligne de contrat récurrent : une résiliation est notée au ${effetFr} ; aucune ligne ne commence après cette date.`,
  baseModifiee: 'Contrat récurrent : une résiliation notée ne se modifie pas ; annulez-la, puis notez-en une autre.',
  baseOptions: 'Contrat récurrent : une résiliation est notée ; ses options ne changent plus (annulez d\'abord la résiliation).',
  emissionAuDela: (effetFr) => `Ce brouillon couvre des jours après la date d’effet de la résiliation (${effetFr}) : la facture n’est pas émise. Abandonnez ce brouillon, puis créez la facture de la période raccourcie.`,
  clotureAuDela: (debutFr, effetFr) => `La période commençant le ${debutFr} est facturée au-delà de la date d’effet de la résiliation (${effetFr}) : annulez sa facture par un avoir total, ou abandonnez son brouillon, avant de clôturer le contrat.`,
  encoreFacturee: (finFr) => `Une ligne se facture encore jusqu’au ${finFr} : le contrat se clôt à partir de cette date.`,
  maintenanceVivante: 'Un contrat de maintenance actif ou suspendu est rattaché : détachez-le ou clôturez-le d’abord.',
  lignesOuvertes: 'Clôturez d’abord les lignes du contrat.',
  echeanceIntrouvable: REFUS_BANC.echeanceIntrouvable,
};
const TEXTES = {
  factureeAuDela: (effetFr) => `Facturée au-delà de la date d’effet de la résiliation (${effetFr}) : annulez la facture par un avoir total, ou abandonnez son brouillon, puis créez la facture de la période raccourcie.`,
  avertissementMaintenance: (titre) => `Le contrat de maintenance « ${titre} » est rattaché : il n’est pas résilié. Résiliez-le ou détachez-le avant la clôture de ce contrat.`,
  avertissementUnePeriode: 'Une période est déjà facturée au-delà de la date d’effet : annulez leur facture par un avoir total, ou abandonnez leur brouillon, puis créez la facture de la période raccourcie.',
  avertissementPeriodes: (n) => `${n} périodes sont déjà facturées au-delà de la date d’effet : annulez leur facture par un avoir total, ou abandonnez leur brouillon, puis créez la facture de la période raccourcie.`,
  avertissementR2122: 'Résiliation par la société d’un contrat de consommateur ou de non-professionnel sans préavis : le code de la consommation exige un préavis raisonnable (R212-2, 4°). Vérifiez-le avec votre conseil.',
  prixGele: 'Une résiliation est notée sur ce contrat : son prix est gelé, aucune augmentation n’est posée.',
};
// Les sept colonnes de la résiliation ; clés exactes d'un contrat rendu par le registre (sans ses lignes) depuis le lot.
const RESIL = ['resiliationDemandeLe', 'resiliationInitiative', 'resiliationNature', 'resiliationEffetLe', 'resiliationMotif', 'resiliationNoteeParId', 'resiliationNoteeLe'];
const CLES_CONTRAT = ['client', 'clientId', 'contratMaintenance', 'createdAt', 'createdById', 'dateDebut', 'dateSignature', 'dureeEngagementMois', 'dureeReconductionMois', 'id', 'libelle',
  'periodiciteFacturationMois', 'preavisMois', 'reconductionTacite', 'regimeConsommateur', ...RESIL, 'statut', 'tauxAugmentation', 'tauxRemise', 'terme', 'type', 'updatedAt'].sort();
const NATURES_LEGALES = ['DEFAUT_INFORMATION', 'RETRACTATION', 'FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT'];
const sans = (objet, cles) => Object.fromEntries(Object.entries(objet).filter(([cle]) => !cles.includes(cle)));
const choisir = (objet, cles) => Object.fromEntries(cles.map((cle) => [cle, objet[cle]]));
const plusJours = (jourIso, n) => new Date(Date.parse(`${jourIso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const minuit = (jourIso) => `${jourIso}T00:00:00.000Z`;
// Instant figé de l'horloge (mock.timers sur Date seulement) : le 10-06-2026 à midi à Paris, jour de la société le 10-06-2026.
const LE_10_JUIN_2026 = Date.UTC(2026, 5, 10, 10);

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k3a2a');
    const auteur = (code) => (code === 'SA' ? b.secours : b.comptes[code]);
    const ADMIS = [...ADMINISTRATION, ...ASSISTANTES];
    const MOTIF = 'TEST motif de la résiliation K-3a-2a';

    // --- Données ---
    // Contrat de départ : abonnement mensuel à échoir du 01-01-2025, sans engagement, une ligne de 100,00 € HT par mois ouverte,
    // préavis de 1 mois et régime « non » (valeurs de banc, aides/options-cycle-de-vie.mjs), client B2B France du banc.
    const contrat = ({ lignes, ...extra } = {}) => b.creerContrat({ lignes: lignes ?? [b.ligne({ designation: `TEST Ligne K-3a-2a ${b.suffixe()}` })], ...extra });
    // Corps de résiliation valide sur ce contrat : demande du 10-02-2025, au plus tôt le 09-03-2025 avec 1 mois de préavis.
    const corpsResiliation = (extra = {}) => ({ dateDemande: '10-02-2025', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '17-03-2025', motif: MOTIF, ...extra });
    const resilier = (id, corps = corpsResiliation(), auth = b.par('SA')) => b.appeler('post', `/contrats-recurrents/${id}/resiliation`, corps, auth);
    const resilie = (id, extra = {}, auth = b.par('SA')) => b.ok(resilier(id, corpsResiliation(extra), auth));
    const corpsAnnulation = (extra = {}) => ({ motif: 'TEST annulation de la résiliation', dateAccordClient: fr(b.jour), moyenAccordClient: 'Courriel du client', ...extra });
    const annuler = (id, corps = corpsAnnulation(), auth = b.par('SA')) => b.appeler('post', `/contrats-recurrents/${id}/resiliation/annulation`, corps, auth);
    // Résiliation à partir d'aujourd'hui (préavis 0 sur le contrat) : la date d'effet donnée en jours après aujourd'hui.
    const resilieDepuisAujourdhui = (id, joursEffet, extra = {}, auth = b.par('SA')) => resilie(id, { dateDemande: fr(b.jour), dateEffet: fr(plusJours(b.jour, joursEffet)), ...extra }, auth);
    const fiche = (id, auth = b.par('SA')) => b.ok(b.appeler('get', `/contrats-recurrents/${id}`, undefined, auth));
    // Les sept colonnes relues en base : dates en AAAA-MM-JJ, horodatage de la notation tel quel.
    const enBase = async (id) => (await b.sql.query(`SELECT to_char("resiliationDemandeLe", 'YYYY-MM-DD') AS "demande", "resiliationInitiative" AS "initiative",
      "resiliationNature" AS "nature", to_char("resiliationEffetLe", 'YYYY-MM-DD') AS "effet", "resiliationMotif" AS "motif", "resiliationNoteeParId" AS "noteeParId",
      "resiliationNoteeLe" AS "noteeLe", "statut" FROM "ContratRecurrent" WHERE "id" = $1`, [id])).rows[0];
    const VIDE_EN_BASE = { demande: null, initiative: null, nature: null, effet: null, motif: null, noteeParId: null, noteeLe: null };
    const lignesEnBase = async (id) => (await b.sql.query(`SELECT "id", "ordre", to_char("dateDebut", 'YYYY-MM-DD') AS "dateDebut", to_char("dateFin", 'YYYY-MM-DD') AS "dateFin"
      FROM "ContratRecurrentLigne" WHERE "contratRecurrentId" = $1 ORDER BY "ordre"`, [id])).rows;
    const journal = (id) => b.prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    // Écriture admise : statut, tables changées et entrées nouvelles du journal des contrats.
    const ecriture = async (appel, statut, quoi) => {
      const avant = await b.empreinte();
      const anciennes = new Set((await b.prisma.journalSaisieChantier.findMany({ select: { id: true } })).map((e) => e.id));
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      const tables = tablesChangees(avant, await b.empreinte());
      const nouvelles = (await b.prisma.journalSaisieChantier.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).filter((e) => !anciennes.has(e.id));
      return { res, tables, nouvelles };
    };
    const nouveauClient = async (typeClient, libelle) => b.ok(b.appeler('post', '/clients', { raisonSociale: `TEST K-3a-2a ${libelle} ${b.suffixe()}`, typeClient }), 201);
    const maintenanceRattachee = async (contratRecurrent, statut = 'ACTIF') => {
      const maintenance = await b.ok(b.appeler('post', '/contrats-maintenance', {
        clientId: contratRecurrent.clientId, titre: `TEST Maintenance K-3a-2a ${b.suffixe()}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-03-2099',
      }), 201);
      await b.ok(b.appeler('post', `/contrats-recurrents/${contratRecurrent.id}/rattachement`, { contratMaintenanceId: maintenance.id, motif: 'TEST rattachement K-3a-2a' }));
      if (statut !== 'ACTIF') await b.ok(b.appeler('patch', `/contrats-maintenance/${maintenance.id}/statut`, { statut, motif: `TEST passage à ${statut}` }));
      return maintenance;
    };
    const abandonner = (factureId, auth = b.par('SA')) => b.ok(b.appeler('post', `/factures/${factureId}/abandon`, { motif: 'TEST abandon du brouillon K-3a-2a' }, auth));
    let cleIntegration = null;
    const cle = async () => {
      if (!cleIntegration) {
        const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
        cleIntegration = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-3a-2a ${b.suffixe()}`, scopes }), 201);
      }
      return b.entete(cleIntegration.apiKey);
    };
    // Horloge figée (mock.timers sur Date seulement), remise dans un finally ; les jetons des comptes du banc sont sans expiration.
    const sousHorloge = async (instant, corps) => {
      mock.timers.enable({ apis: ['Date'], now: instant });
      try { return await corps(); } finally { mock.timers.reset(); }
    };
    // Écriture SQL déclencheurs suspendus, le temps d'une transaction (dates de création vieillies, comme
    // contrats-recurrents-augmentation-pose.test.mjs).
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

    // ==================================================================================================================
    // Modèle (migration 20261222230000_resiliation_contrat_recurrent).
    // ==================================================================================================================

    // Écarte : une migration absente ou annulée ; une colonne obligatoire ou dotée d'une valeur par défaut (un contrat neuf serait
    // « résilié ») ; une date de type texte ; une fiche ou une liste qui omettrait les colonnes ou les rendrait autrement que null.
    test('modèle : migration enregistrée ; sept colonnes facultatives sans valeur par défaut (trois horodatages, quatre textes) ; vides sur un contrat neuf, rendues null par la fiche et la liste à chaque compte admis', async () => {
      const { rows: migration } = await b.sql.query(`SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '20261222230000_resiliation_contrat_recurrent'`);
      assert.equal(migration.length, 1, 'migration du lot enregistrée');
      assert.ok(migration[0].finished_at && !migration[0].rolled_back_at, 'migration terminée, sans retour arrière');
      const colonnes = (await b.sql.query(`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_name = 'ContratRecurrent' AND column_name LIKE 'resiliation%' ORDER BY column_name`)).rows;
      const horodatage = 'timestamp without time zone';
      assert.deepEqual(colonnes, [
        ['resiliationDemandeLe', horodatage], ['resiliationEffetLe', horodatage], ['resiliationInitiative', 'text'], ['resiliationMotif', 'text'],
        ['resiliationNature', 'text'], ['resiliationNoteeLe', horodatage], ['resiliationNoteeParId', 'text'],
      ].map(([column_name, data_type]) => ({ column_name, data_type, is_nullable: 'YES', column_default: null })));
      const c = await contrat();
      assert.deepEqual(sans(await enBase(c.id), ['statut']), VIDE_EN_BASE, 'contrat neuf : colonnes vides');
      assert.deepEqual(choisir(c, RESIL), Object.fromEntries(RESIL.map((k) => [k, null])), 'réponse de la création');
      for (const code of ADMIS) {
        assert.deepEqual(choisir(await fiche(c.id, b.par(code)), RESIL), Object.fromEntries(RESIL.map((k) => [k, null])), `${code} : fiche`);
        const liste = await b.ok(b.appeler('get', '/contrats-recurrents', undefined, b.par(code)));
        assert.deepEqual(choisir(liste.find((x) => x.id === c.id), RESIL), Object.fromEntries(RESIL.map((k) => [k, null])), `${code} : liste`);
      }
    });

    // ==================================================================================================================
    // Noter une résiliation : comptes, journal, droits.
    // ==================================================================================================================

    // Un cas par compte admis, chacun avec une autre saisie admise (nature, initiative, forme des dates, motif rogné). Écarte : un
    // compte du registre refusé ; une colonne non écrite ou écrite autrement que saisie (date décalée d'un jour par un fuseau, motif
    // non rogné) ; un auteur pris ailleurs que dans la session ; une écriture hors du contrat et du journal ; une entrée absente,
    // en double, sans motif, dont l'« avant » serait déjà résilié ou dont d'autres champs que la résiliation changeraient ; des
    // avertissements inventés.
    test('noter : chaque compte admis (SA, AD, AD-COM, DIR, AT, AT2) — 200, réponse = le contrat avec ses sept colonnes et ses avertissements (aucun), colonnes en base, une seule entrée RESILIATION (auteur, motif rogné, avant sans résiliation, après avec, rien d’autre ne change) ; seuls le contrat et le journal sont écrits', async () => {
      const cas = {
        SA: [{}, {}, ['2025-02-10', 'CLIENT', 'ORDINAIRE', '2025-03-17', MOTIF]],
        // Au plus tôt exact (préavis de 1 mois), à l'initiative de la société.
        AD: [{}, { initiative: 'SOCIETE', dateEffet: '09-03-2025' }, ['2025-02-10', 'SOCIETE', 'ORDINAIRE', '2025-03-09', MOTIF]],
        // Motifs légaux : au plus tôt le jour de la demande, sans préavis.
        'AD-COM': [{}, { nature: 'FAUTE_PRESTATAIRE', dateEffet: '10-02-2025' }, ['2025-02-10', 'CLIENT', 'FAUTE_PRESTATAIRE', '2025-02-10', MOTIF]],
        DIR: [{}, { nature: 'MOTIF_CONTRAT', dateDemande: '01-07-2025', dateEffet: '15-08-2025' }, ['2025-07-01', 'CLIENT', 'MOTIF_CONTRAT', '2025-08-15', MOTIF]],
        AT: [{ regimeConsommateur: true }, { nature: 'RETRACTATION', dateDemande: '05-01-2025', dateEffet: '05-01-2025' }, ['2025-01-05', 'CLIENT', 'RETRACTATION', '2025-01-05', MOTIF]],
        // Dates en AAAA-MM-JJ, « jusqu'au terme » à false, motif entouré d'espaces.
        AT2: [{}, { dateDemande: '2025-02-10', dateEffet: '2025-03-31', jusquAuTerme: false, motif: '  TEST motif entouré d’espaces  ' }, ['2025-02-10', 'CLIENT', 'ORDINAIRE', '2025-03-31', 'TEST motif entouré d’espaces']],
      };
      for (const code of ADMIS) {
        const [extraContrat, extraCorps, [demande, initiative, nature, effet, motif]] = cas[code];
        const c = await contrat(extraContrat);
        const avantAppel = Date.now();
        const { res, tables, nouvelles } = await ecriture(() => resilier(c.id, corpsResiliation(extraCorps), b.par(code)), 200, `noter par ${code}`);
        const apresAppel = Date.now();
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : seuls le contrat et le journal sont écrits`);
        assert.deepEqual(Object.keys(res.body).sort(), [...CLES_CONTRAT, 'avertissements'].sort(), `${code} : clés de la réponse`);
        assert.deepEqual(res.body.avertissements, [], `${code} : aucun avertissement`);
        assert.deepEqual(sans(choisir(res.body, RESIL), ['resiliationNoteeLe']), {
          resiliationDemandeLe: minuit(demande), resiliationInitiative: initiative, resiliationNature: nature, resiliationEffetLe: minuit(effet),
          resiliationMotif: motif, resiliationNoteeParId: auteur(code).id,
        }, `${code} : réponse`);
        const lu = await enBase(c.id);
        assert.deepEqual(sans(lu, ['noteeLe']), { demande, initiative, nature, effet, motif, noteeParId: auteur(code).id, statut: 'ACTIF' }, `${code} : en base`);
        const notee = new Date(lu.noteeLe).getTime();
        assert.ok(notee >= avantAppel - 1000 && notee <= apresAppel + 1000, `${code} : notée à l’instant de l’appel (${lu.noteeLe.toISOString()})`);
        assert.equal(res.body.resiliationNoteeLe, lu.noteeLe.toISOString(), `${code} : horodatage rendu`);
        assert.equal(nouvelles.length, 1, `${code} : une seule entrée`);
        const [e] = nouvelles;
        assert.deepEqual([e.action, e.cible, e.cibleId, e.contratRecurrentId, e.auteurId, e.motif], ['RESILIATION', 'CONTRAT_RECURRENT', c.id, c.id, auteur(code).id, motif], `${code} : entrée`);
        assert.deepEqual(choisir(e.avant, RESIL), Object.fromEntries(RESIL.map((k) => [k, null])), `${code} : avant sans résiliation`);
        assert.deepEqual(choisir(e.apres, RESIL), choisir(res.body, RESIL), `${code} : après = la réponse`);
        assert.deepEqual(sans(e.avant, [...RESIL, 'updatedAt']), sans(e.apres, [...RESIL, 'updatedAt']), `${code} : rien d’autre ne change`);
      }
    });

    // Mêmes droits que le registre (requireGestionContratsRecurrents), en session seulement, pour les deux routes. Écarte : une
    // garde ouverte par le lot à un autre type de compte (commercial, comptable, conducteur de travaux…) ; une clé d'intégration
    // admise ; une route /api/v1 ; un refus de droit écrit après une lecture du contrat (un 404 ou un 409 servi à un compte refusé).
    test('droits des deux routes : 403 au message de la garde pour les sept autres types de compte, 401 sans session, par un jeton d’un autre secret et par une clé d’intégration ; aucune route /api/v1 (404) ; rien d’écrit', async () => {
      const libre = await contrat();
      const resiliee = await contrat({ preavisMois: 0 });
      await resilieDepuisAujourdhui(resiliee.id, 20);
      const parCle = await cle();
      for (const [route, id, corps] of [['noter', libre.id, corpsResiliation()], ['annuler', resiliee.id, corpsAnnulation()]]) {
        const appel = (cible, auth) => (route === 'noter' ? resilier(cible, corps, auth) : annuler(cible, corps, auth));
        for (const code of AUTRES_TYPES) {
          await b.refuse(() => appel(id, b.par(code)), 403, REFUS.garde, `${route} par ${code}`);
          await b.refuse(() => appel(randomUUID(), b.par(code)), 403, REFUS.garde, `${route} par ${code}, contrat inexistant`);
        }
        await b.refuse(() => appel(id, null), 401, REFUS.authentification, `${route} sans session`);
        await b.refuse(() => appel(id, b.entete(b.jwt.sign({ id: b.comptes.AD.id }, 'autre-secret'))), 401, REFUS.session, `${route} par un jeton d’un autre secret`);
        await b.refuse(() => appel(id, parCle), 401, REFUS.session, `${route} par une clé d’intégration`);
        const chemin = route === 'noter' ? `/v1/contrats-recurrents/${id}/resiliation` : `/v1/contrats-recurrents/${id}/resiliation/annulation`;
        await b.refuse(() => b.appeler('post', chemin, corps, parCle), 404, undefined, `${route} par une clé d’intégration sur /api/v1 : route absente`);
      }
      assert.deepEqual(sans(await enBase(libre.id), ['statut']), VIDE_EN_BASE, 'contrat libre : toujours sans résiliation');
      assert.equal((await enBase(resiliee.id)).effet, plusJours(b.jour, 20), 'contrat résilié : résiliation toujours notée');
    });

    // ==================================================================================================================
    // Noter : refus de saisie (400, avant toute lecture du contrat) et leur ordre.
    // ==================================================================================================================

    // Ordre : date de la demande, initiative, nature, date d'effet, « jusqu'au terme », motif, motif légal à l'initiative de la
    // société ; chaque cas rend aussi invalides les champs qui suivent, pour prouver l'ordre. Écarte : une date au format libre ou
    // impossible (31-02) acceptée ; une liste ouverte (minuscules, valeur inconnue) ; « jusqu'au terme » accepté sous une autre
    // forme que l'absence, null ou false (B1 : hors du lot) ; un motif trop court, trop long, ou avec un caractère de contrôle ou
    // invisible ; un motif légal noté à l'initiative de la société ; un refus de saisie rendu après la recherche du contrat (404).
    test('noter, saisie : chaque refus 400 au message exact, dans l’ordre (demande, initiative, nature, effet, jusqu’au terme, motif, motif légal de la société), avant la recherche du contrat ; rien d’écrit', async () => {
      const c = await contrat();
      const tout = { dateDemande: 'hier', initiative: 'client', nature: 'ordinaire', dateEffet: 'fin du mois', jusquAuTerme: true, motif: 'ab' };
      const cas = [];
      for (const valeur of [undefined, null, '', '31-02-2025', '2025-02-30', '10/02/2025', '10-02-25', 'demain', 20250210]) cas.push([`demande ${JSON.stringify(valeur)}`, { ...tout, dateDemande: valeur }, REFUS.dateDemande]);
      const demandeOk = { ...tout, dateDemande: '10-02-2025' };
      for (const valeur of [undefined, null, '', 'client', 'Client', 'AUTRE', 'SOCIETE ']) cas.push([`initiative ${JSON.stringify(valeur)}`, { ...demandeOk, initiative: valeur }, REFUS.initiative]);
      const initiativeOk = { ...demandeOk, initiative: 'CLIENT' };
      for (const valeur of [undefined, null, '', 'ordinaire', 'JUSQU_AU_TERME', 'RESILIATION', 'FAUTE']) cas.push([`nature ${JSON.stringify(valeur)}`, { ...initiativeOk, nature: valeur }, REFUS.nature]);
      const natureOk = { ...initiativeOk, nature: 'ORDINAIRE' };
      for (const valeur of [undefined, null, '', '32-03-2025', '2025-13-17', '17-03', 'fin du mois']) cas.push([`effet ${JSON.stringify(valeur)}`, { ...natureOk, dateEffet: valeur }, REFUS.dateEffet]);
      const effetOk = { ...natureOk, dateEffet: '17-03-2025' };
      for (const valeur of [true, 'true', 'false', 'oui', 1, 0, '']) cas.push([`jusqu’au terme ${JSON.stringify(valeur)}`, { ...effetOk, jusquAuTerme: valeur }, REFUS.jusquAuTerme]);
      const termeOk = { ...effetOk, jusquAuTerme: false };
      for (const valeur of [undefined, null, '', 'ab', '  ab  ', 'x'.repeat(501), 'TEST\u0007motif', 'TEST\u200Bmotif', 42]) cas.push([`motif ${JSON.stringify(valeur)?.slice(0, 20)}`, { ...termeOk, motif: valeur }, REFUS.motif]);
      for (const nature of NATURES_LEGALES) cas.push([`société, ${nature}`, { ...termeOk, motif: MOTIF, initiative: 'SOCIETE', nature }, REFUS.motifLegalSociete]);
      for (const [quoi, corps, message] of cas) {
        const envoye = Object.fromEntries(Object.entries(corps).filter(([, v]) => v !== undefined));
        await b.refuse(() => resilier(c.id, envoye), 400, message, quoi);
      }
      // Avant la recherche du contrat : un contrat inexistant avec une saisie invalide répond 400, avec une saisie valide 404.
      await b.refuse(() => resilier(randomUUID(), { ...tout }), 400, REFUS.dateDemande, 'contrat inexistant, saisie invalide');
      await b.refuse(() => resilier(randomUUID(), { ...termeOk, motif: 'ab' }), 400, REFUS.motif, 'contrat inexistant, motif invalide');
      await b.refuse(() => resilier(randomUUID(), corpsResiliation()), 404, REFUS.introuvable, 'contrat inexistant, saisie valide');
      await b.refuse(() => resilier('pas-un-uuid', corpsResiliation()), 404, REFUS.introuvable, 'identifiant quelconque');
      assert.deepEqual(sans(await enBase(c.id), ['statut']), VIDE_EN_BASE);
    });

    // Écarte : un motif de 3 ou de 500 caractères refusé (bornes exclusives) ; un motif gardé avec ses espaces ; « jusqu'au terme »
    // absent ou null refusé ; une date avec heure (forme que l'API rend elle-même) refusée ou lue au jour UTC décalé.
    test('noter, saisie admise aux bornes : motif de 3 et de 500 caractères (rogné), « jusqu’au terme » absent ou null, dates avec heure lues au jour écrit', async () => {
      for (const [quoi, extra, attendu] of [
        ['motif de 3 caractères', { motif: ' abc ' }, { motif: 'abc' }],
        ['motif de 500 caractères', { motif: 'é'.repeat(500) }, { motif: 'é'.repeat(500) }],
        ['jusqu’au terme null', { jusquAuTerme: null }, {}],
        ['dates avec heure', { dateDemande: '2025-02-10T23:30:00+02:00', dateEffet: '2025-03-17T00:00:00.000Z' }, {}],
      ]) {
        const c = await contrat();
        await resilie(c.id, extra);
        assert.deepEqual(choisir(await enBase(c.id), ['demande', 'effet', 'motif']), { demande: '2025-02-10', effet: '2025-03-17', motif: MOTIF, ...attendu }, quoi);
      }
    });

    // ==================================================================================================================
    // Noter : refus liés au contrat, dans la transaction.
    // ==================================================================================================================

    // Écarte : une résiliation notée sur un contrat terminé ou annulé ; une seconde résiliation qui remplacerait la première ; une
    // demande datée de demain (jour de la société) acceptée ; une demande du jour refusée comme « future » (comparaison d'une date
    // avec heure au jour) ; un 404 qui écrirait.
    test('noter, contrat : 404 inexistant ; 409 terminé ou annulé ; 409 résiliation déjà notée (la première reste) ; 400 demande de demain ; demande et effet du jour admis', async () => {
      const termine = await contrat();
      await b.ok(b.cloturerLigne(termine.id, termine.lignes[0].id, '31-01-2025'));
      await b.ok(b.changerStatut(termine.id, 'TERMINE'));
      await b.refuse(() => resilier(termine.id), 409, REFUS.terminal, 'contrat terminé');
      const annule = await contrat();
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      await b.refuse(() => resilier(annule.id), 409, REFUS.terminal, 'contrat annulé');
      const deja = await contrat();
      await resilie(deja.id);
      await b.refuse(() => resilier(deja.id, corpsResiliation({ dateEffet: '31-03-2025', motif: 'TEST seconde résiliation' })), 409, REFUS.dejaNotee, 'seconde résiliation');
      await b.refuse(() => resilier(deja.id, corpsResiliation({ dateEffet: 'invalide' })), 400, REFUS.dateEffet, 'seconde résiliation, saisie invalide : 400 d’abord');
      assert.deepEqual(choisir(await enBase(deja.id), ['effet', 'motif']), { effet: '2025-03-17', motif: MOTIF }, 'la première résiliation reste');
      const sansPreavis = await contrat({ preavisMois: 0 });
      const demain = fr(plusJours(b.jour, 1));
      await b.refuse(() => resilier(sansPreavis.id, corpsResiliation({ dateDemande: demain, dateEffet: demain })), 400, REFUS.demandeFuture, 'demande de demain');
      await b.refuse(() => resilier(sansPreavis.id, corpsResiliation({ dateDemande: fr(plusJours(b.jour, 400)), dateEffet: fr(plusJours(b.jour, 400)) })), 400, REFUS.demandeFuture, 'demande dans plus d’un an');
      await resilie(sansPreavis.id, { dateDemande: fr(b.jour), dateEffet: fr(b.jour) });
      assert.deepEqual(choisir(await enBase(sansPreavis.id), ['demande', 'effet']), { demande: b.jour, effet: b.jour }, 'demande et effet du jour');
    });

    // « Oui, motifs légaux compris » ; lecture retenue (choix par défaut, à confirmer) : le défaut d'information et la rétractation
    // ne valent que pour un client consommateur ou non-professionnel, régime « Oui » du contrat ou client actuellement particulier.
    // Écarte : ces motifs admis pour une entreprise ou une association au régime « Non » ; un régime lu sur le seul contrat (un
    // client devenu particulier refusé) ; la faute du prestataire ou le motif prévu au contrat réservés au consommateur.
    test('motifs du consommateur : défaut d’information et rétractation refusés (400) pour une entreprise ou une association au régime « Non » ; rétractation admise au régime « Oui » et pour un client devenu particulier ; faute du prestataire et motif prévu au contrat admis pour une entreprise ; rien d’écrit à chaque refus', async () => {
      const entreprise = await contrat({ dureeEngagementMois: 12, reconductionTacite: true });
      const association = await contrat({ client: await nouveauClient('ASSOCIATION', 'association'), regimeConsommateur: false });
      for (const [quoi, c] of [['entreprise', entreprise], ['association, régime non', association]]) {
        for (const nature of ['DEFAUT_INFORMATION', 'RETRACTATION']) {
          await b.refuse(() => resilier(c.id, corpsResiliation({ nature, dateDemande: '10-01-2026', dateEffet: '10-01-2026' })), 400, REFUS.motifConsommateur, `${quoi}, ${nature}`);
        }
      }
      const regimeOui = await contrat({ regimeConsommateur: true });
      await resilie(regimeOui.id, { nature: 'RETRACTATION', dateEffet: '10-02-2025' });
      const client = await nouveauClient('B2B_FRANCE', 'devenu particulier');
      const devenuParticulier = await contrat({ client, regimeConsommateur: false });
      assert.equal((await b.ok(b.appeler('put', `/clients/${client.id}`, { typeClient: 'PARTICULIER' }))).typeClient, 'PARTICULIER');
      await resilie(devenuParticulier.id, { nature: 'RETRACTATION', dateEffet: '10-02-2025' });
      assert.deepEqual(choisir(await enBase(devenuParticulier.id), ['nature', 'effet']), { nature: 'RETRACTATION', effet: '2025-02-10' });
      for (const nature of ['FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT']) {
        const c = await contrat({ preavisMois: 2 });
        await resilie(c.id, { nature, dateEffet: '10-02-2025' });
        assert.deepEqual(choisir(await enBase(c.id), ['nature', 'effet']), { nature, effet: '2025-02-10' }, `${nature} : entreprise au régime « Non », sans préavis`);
      }
    });

    // L215-1 (avis de l'expert-comptable, R-K3-3) : la résiliation à tout moment pour défaut d'information ne vaut qu'à compter de
    // la reconduction tacite. Contrat du 01-01-2025 engagé 12 mois : fin d'engagement le 31-12-2025. Écarte : un défaut
    // d'information admis sans reconduction tacite, sans engagement, ou demandé le jour même de la fin d'engagement (comparaison
    // d'une date avec heure au jour : le 31-12-2025 passerait) ; un préavis appliqué à ce motif (3 mois : effet au 31-03-2026).
    test('défaut d’information (L215-1) : refusé sans reconduction tacite ou sans engagement ; refusé pour une demande au plus tard le dernier jour de l’engagement (31-12-2025), message à cette date ; admis le lendemain, effet le jour de la demande malgré 3 mois de préavis', async () => {
      const tacite = await contrat({ regimeConsommateur: true, dureeEngagementMois: 12, reconductionTacite: true, preavisMois: 3 });
      for (const demande of ['15-06-2025', '31-12-2025']) {
        await b.refuse(() => resilier(tacite.id, corpsResiliation({ nature: 'DEFAUT_INFORMATION', dateDemande: demande, dateEffet: demande })), 400, REFUS.defautInformationAvant('31-12-2025'), `demande du ${demande}`);
      }
      for (const [quoi, extra] of [['sans reconduction tacite', { dureeEngagementMois: 12, reconductionTacite: false }], ['sans engagement', {}]]) {
        const c = await contrat({ regimeConsommateur: true, ...extra });
        await b.refuse(() => resilier(c.id, corpsResiliation({ nature: 'DEFAUT_INFORMATION', dateDemande: '10-01-2026', dateEffet: '10-01-2026' })), 400, REFUS.defautInformationSansReconduction, quoi);
      }
      await resilie(tacite.id, { nature: 'DEFAUT_INFORMATION', dateDemande: '01-01-2026', dateEffet: '01-01-2026' });
      assert.deepEqual(choisir(await enBase(tacite.id), ['demande', 'nature', 'effet']), { demande: '2026-01-01', nature: 'DEFAUT_INFORMATION', effet: '2026-01-01' });
    });

    // « Au jour près » ; date d'effet au plus tôt la veille du même jour, préavis mois plus tard, mois plafonnés (lecture retenue,
    // choix par défaut, à confirmer ; exemple E2 de l'avis de l'expert-comptable). Chaque attendu écarte :
    //  - E2 (10-03-2025, 1 mois) → 09-04-2025 : le même jour un mois plus tard (10-04), le dernier jour du mois (30-04) ;
    //  - 31-01-2025, 1 mois → 27-02-2025 : 30 jours plus tard (02-03), le débordement de Date.UTC (03-03, veille 02-03), le dernier
    //    jour du mois suivant sans la veille (28-02) ; 26-02 refusé, 27-02 admis ;
    //  - 31-12-2024, 2 mois → 27-02-2025 (anniversaire plafonné au 28-02) : 28-02 ou 01-03 par débordement ;
    //  - préavis 0 et motif légal (préavis de 2 mois ignoré) : le jour de la demande, la veille refusée ;
    //  - préavis non renseigné (contrat d'avant K-3a-1) : 409 pour une résiliation ordinaire, un motif légal admis ;
    //  - comparaison inversée (un effet plus tardif refusé).
    test('préavis au jour près : au plus tôt la veille du même jour, préavis mois plus tard, mois plafonnés (E2 : 09-04-2025 ; 31-01 → 27-02 ; 31-12, 2 mois → 27-02) ; préavis 0 ou motif légal : le jour de la demande ; préavis non renseigné : 409 pour une résiliation ordinaire ; refus 400 au message exact, admis à la borne et au-delà', async () => {
      for (const [preavis, demande, borne, veilleBorne, plusTard] of [
        [1, '10-03-2025', '09-04-2025', '08-04-2025', '10-04-2025'],
        [1, '31-01-2025', '27-02-2025', '26-02-2025', '28-02-2025'],
        [2, '31-12-2024', '27-02-2025', '26-02-2025', '01-03-2025'],
      ]) {
        const c = await contrat({ preavisMois: preavis });
        await b.refuse(() => resilier(c.id, corpsResiliation({ dateDemande: demande, dateEffet: veilleBorne })), 400, REFUS.effetAvantPreavis(borne, preavis), `préavis ${preavis}, demande ${demande}, effet ${veilleBorne}`);
        await b.refuse(() => resilier(c.id, corpsResiliation({ dateDemande: demande, dateEffet: demande })), 400, REFUS.effetAvantPreavis(borne, preavis), `préavis ${preavis}, effet le jour de la demande`);
        await resilie(c.id, { dateDemande: demande, dateEffet: borne });
        assert.equal(fr((await enBase(c.id)).effet), borne, `préavis ${preavis}, demande ${demande} : borne admise`);
        const tard = await contrat({ preavisMois: preavis });
        await resilie(tard.id, { dateDemande: demande, dateEffet: plusTard });
        assert.equal(fr((await enBase(tard.id)).effet), plusTard, `préavis ${preavis}, demande ${demande} : effet plus tardif admis`);
      }
      const sansPreavis = await contrat({ preavisMois: 0 });
      await b.refuse(() => resilier(sansPreavis.id, corpsResiliation({ dateEffet: '09-02-2025' })), 400, REFUS.effetAvantDemande('10-02-2025'), 'préavis 0, effet la veille de la demande');
      await resilie(sansPreavis.id, { dateEffet: '10-02-2025' });
      for (const nature of ['FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT']) {
        const c = await contrat({ preavisMois: 2 });
        await b.refuse(() => resilier(c.id, corpsResiliation({ nature, dateEffet: '09-02-2025' })), 400, REFUS.effetAvantDemande('10-02-2025'), `${nature}, effet la veille de la demande`);
        await resilie(c.id, { nature, dateEffet: '10-02-2025' });
      }
      // Contrat d'avant K-3a-1 : préavis vide en base (aucune facture : l'écriture directe est admise).
      const ancien = await contrat();
      await b.sql.query('UPDATE "ContratRecurrent" SET "preavisMois" = NULL WHERE "id" = $1', [ancien.id]);
      await b.refuse(() => resilier(ancien.id), 409, REFUS.preavisNonRenseigne, 'préavis non renseigné, résiliation ordinaire');
      await b.refuse(() => resilier(ancien.id, corpsResiliation({ dateEffet: 'invalide' })), 400, REFUS.dateEffet, 'préavis non renseigné, saisie invalide : 400 d’abord');
      await resilie(ancien.id, { nature: 'FAUTE_PRESTATAIRE', dateEffet: '10-02-2025' });
      assert.equal((await enBase(ancien.id)).nature, 'FAUTE_PRESTATAIRE', 'motif légal admis sans préavis renseigné');
    });

    // Écarte : une date d'effet avant la veille du début admise (CHECK en base : 500 au lieu de 400) ; la veille du début refusée
    // (une résiliation avant le premier jour, qui ne facture rien, doit pouvoir se noter) ; une date d'effet après la fin d'un
    // engagement sans reconduction admise ; la fin d'engagement elle-même refusée (comparaison d'une date avec heure au jour) ;
    // une borne appliquée à un contrat à reconduction tacite.
    test('bornes de la date d’effet : au plus tôt la veille du début (30-05-2025 refusé, 31-05-2025 admis, aucune période facturée) ; sans reconduction tacite, au plus tard la fin de l’engagement (31-12-2025 admis, 01-01-2026 refusé) ; avec reconduction tacite, pas de borne', async () => {
      const futur = await contrat({ preavisMois: 0, dateDebut: '01-06-2025', lignes: [b.ligne({ dateDebut: '01-06-2025' })] });
      await b.refuse(() => resilier(futur.id, corpsResiliation({ dateEffet: '30-05-2025' })), 400, REFUS.effetAvantDebut('31-05-2025'), 'effet avant la veille du début');
      await resilie(futur.id, { dateEffet: '31-05-2025' });
      const e = await b.echeancier(futur.id);
      assert.deepEqual([e.finFacturation, e.finResiliation, e.periodes.length, e.calculeJusquAu, e.sansFinConnue], ['2025-05-31', '2025-05-31', 0, null, false], 'aucune période facturée');
      const engage = await contrat({ dureeEngagementMois: 12, reconductionTacite: false });
      await b.refuse(() => resilier(engage.id, corpsResiliation({ dateEffet: '01-01-2026' })), 400, REFUS.effetApresEngagement('31-12-2025'), 'effet après la fin d’engagement');
      await resilie(engage.id, { dateEffet: '31-12-2025' });
      const ee = await b.echeancier(engage.id);
      assert.deepEqual([ee.finEngagement, ee.finFacturation, ee.finResiliation], ['2025-12-31', '2025-12-31', '2025-12-31'], 'effet à la fin de l’engagement');
      const tacite = await contrat({ dureeEngagementMois: 12, reconductionTacite: true });
      await resilie(tacite.id, { dateEffet: '01-01-2026' });
      const et = await b.echeancier(tacite.id);
      assert.deepEqual([et.finEngagement, et.finFacturation, et.finResiliation, et.calculeJusquAu], ['2025-12-31', '2026-01-01', '2026-01-01', '2026-01-01'], 'reconduction tacite : effet après l’engagement');
    });

    // « Non, Iris avertit seulement » (contrat de maintenance actif ou suspendu, B5) ; R212-2, 4° (avertissement seul, choix par
    // défaut, à confirmer) ; périodes déjà facturées au-delà (B2). Ordre : maintenance, périodes, R212-2. Écarte : un contrat de
    // maintenance résilié ou refusant la notation ; un avertissement pour un contrat de maintenance terminé ; l'avertissement
    // R212-2 sans préavis nul, pour une entreprise au régime « Non » ou à l'initiative du client ; une période facturée qui finit à
    // la date d'effet comptée au-delà ; un compte de périodes qui compterait les factures ou les lignes.
    test('avertissements de la notation : contrat de maintenance actif ou suspendu (rien pour un terminé, qui reste actif ou suspendu en base) ; R212-2 pour la société, un consommateur (régime oui, particulier) et un préavis nul ; une période au-delà ; les trois ensemble, dans l’ordre', async () => {
      for (const statut of ['ACTIF', 'SUSPENDU', 'TERMINE']) {
        const c = await contrat();
        const maintenance = await maintenanceRattachee(c, statut);
        const res = await resilie(c.id);
        assert.deepEqual(res.avertissements, statut === 'TERMINE' ? [] : [TEXTES.avertissementMaintenance(maintenance.titre)], `contrat de maintenance ${statut}`);
        const { rows: [lu] } = await b.sql.query('SELECT "statut" FROM "ContratMaintenance" WHERE "id" = $1', [maintenance.id]);
        assert.equal(lu.statut, statut, `contrat de maintenance ${statut} : non résilié`);
      }
      const particulier = await nouveauClient('PARTICULIER', 'particulier');
      for (const [quoi, extraContrat, initiative, attendu] of [
        ['société, régime oui, préavis 0', { regimeConsommateur: true, preavisMois: 0 }, 'SOCIETE', [TEXTES.avertissementR2122]],
        ['société, particulier, préavis 0', { client: particulier, preavisMois: 0 }, 'SOCIETE', [TEXTES.avertissementR2122]],
        ['société, régime oui, préavis 1', { regimeConsommateur: true, preavisMois: 1 }, 'SOCIETE', []],
        ['société, régime non, préavis 0', { regimeConsommateur: false, preavisMois: 0 }, 'SOCIETE', []],
        ['client, régime oui, préavis 0', { regimeConsommateur: true, preavisMois: 0 }, 'CLIENT', []],
      ]) {
        const c = await contrat(extraContrat);
        assert.deepEqual((await resilie(c.id, { initiative, dateEffet: '10-03-2025' })).avertissements, attendu, quoi);
      }
      // Les trois ensemble : février facturé (fin le 28-02, avant l'effet), mars facturé (au-delà du 17-03) ; maintenance active.
      const tout = await contrat({ regimeConsommateur: true, preavisMois: 0 });
      const maintenance = await maintenanceRattachee(tout);
      await b.facturer(tout.id, '2025-02-01');
      await b.facturer(tout.id, '2025-03-01');
      const res = await resilie(tout.id, { initiative: 'SOCIETE' });
      assert.deepEqual(res.avertissements, [TEXTES.avertissementMaintenance(maintenance.titre), TEXTES.avertissementUnePeriode, TEXTES.avertissementR2122]);
      // Une période qui finit le jour même de l'effet n'est pas au-delà.
      const aLaBorne = await contrat();
      await b.facturer(aLaBorne.id, '2025-02-01');
      assert.deepEqual((await resilie(aLaBorne.id, { dateEffet: '28-02-2025', dateDemande: '20-01-2025' })).avertissements, [], 'février facturé, effet le 28-02-2025');
    });

    // ==================================================================================================================
    // Borne de la facturation : échéancier, montants, aperçu, facture, facturation automatique.
    // ==================================================================================================================

    // « Oui, la date d'effet arrête tout » ; « Au jour près » ; prorata existant (« Une période incomplète […] est au prorata des
    // jours de cette période », F mois par mois, Q4 A ; remise au prorata, Q7 A ; arrondi une seule fois). Abonnement trimestriel
    // à échoir remisé de 10 %, 100,00 € HT par mois, effet le 17-05-2025 : T2 du 01-04 au 17-05, F = 1 + 17/31 = 48/31 mois ;
    // HT = 270 × 48/93 = 139,354… → 139,35 € ; base 100 × 48/31 = 154,838… → 154,84 € ; remise 15,49 €. Contrat de maintenance
    // trimestriel échu au même prix : 154,84 €, facturé le 17-05-2025. Chaque attendu écarte :
    //  - la période non bornée : 270,00 € (300,00 € pour la maintenance), et des périodes après l'effet ;
    //  - la date d'effet exclue (dernier jour le 16-05) : F = 47/31, 136,45 € (151,61 €) ;
    //  - un prorata sur les jours de la période (47 j sur 91) : 139,45 € (154,95 €) ;
    //  - une borne à la fin du mois de l'effet (31-05) : 180,00 € (200,00 €) ;
    //  - la remise appliquée au montant de base déjà arrondi (154,84 × 0,9 = 139,356) : 139,36 € ; la remise arrondie à part
    //    (15,4838… → 15,48 €, HT = 154,84 − 15,48 = 139,36 €) ;
    //  - une troncature au lieu de l'arrondi : base 154,83 € ;
    //  - pour le contrat échu, une facturation prévue à la fin du trimestre (30-06) au lieu du dernier jour facturé ;
    //  - TVA de l'aperçu calculée sur la période entière (54,00 €) : 27,87 € attendus, TTC 167,22 €.
    test('échéancier borné au jour près : dernière période raccourcie à la date d’effet incluse, au prorata (abonnement trimestriel remisé : 139,35 €, base 154,84 €, remise 15,49 € ; maintenance trimestrielle échue : 154,84 € facturés le 17-05-2025) ; finFacturation et finResiliation ; aperçu et facture de la période raccourcie ; période après l’effet introuvable ; facturation automatique bornée', async () => {
      const abonnement = await contrat({ periodiciteFacturationMois: 3, tauxRemise: '10', lignes: [b.ligne({ designation: 'TEST Abonnement trimestriel K-3a-2a' })] });
      const maintenance = await contrat({ type: 'MAINTENANCE', periodiciteFacturationMois: 3, terme: 'ECHU', lignes: [b.ligne({ designation: 'TEST Maintenance trimestrielle K-3a-2a' })] });
      const avant = await b.echeancier(abonnement.id);
      assert.deepEqual([avant.finFacturation, avant.finResiliation, avant.sansFinConnue, avant.periodes[1].totalHt], [null, null, true, 270], 'avant la résiliation : T2 entier, sans fin connue');
      for (const c of [abonnement, maintenance]) await resilie(c.id, { dateDemande: '10-03-2025', dateEffet: '17-05-2025' });
      // Témoin exact, hors du code de l'application.
      const t2 = exact.abonnement({ prix: '100', taux: '10', debut: '2025-04-01', fin: '2025-05-17' });
      assert.deepEqual([t2.ht, t2.base], [13935n, 15484n], 'témoin : 139,35 € et 154,84 €');
      assert.equal(exact.abonnement({ prix: '100', debut: '2025-04-01', fin: '2025-05-17' }, exact.tronque).base, 15483n, 'témoin : la troncature donnerait 154,83 €');
      const ligneDe = (e) => e.periodes.map((p) => [p.debut, p.fin, p.dateFacturationPrevue, p.totalHt, p.lignes.map((l) => [l.debut, l.fin, l.montantHt, l.montantBaseHt, l.remiseHt])]);
      const ea = await b.echeancier(abonnement.id);
      assert.deepEqual([ea.finEngagement, ea.finFacturation, ea.finResiliation, ea.calculeJusquAu, ea.sansFinConnue, ea.ecartConcordance, ea.periodesFactureesAuDelaResiliation],
        [null, '2025-05-17', '2025-05-17', '2025-05-17', false, null, []], 'abonnement : bornes de l’échéancier');
      assert.deepEqual(ligneDe(ea), [
        ['2025-01-01', '2025-03-31', '2025-01-01', 270, [['2025-01-01', '2025-03-31', 270, 300, 30]]],
        ['2025-04-01', '2025-05-17', '2025-04-01', 139.35, [['2025-04-01', '2025-05-17', 139.35, 154.84, 15.49]]],
      ], 'abonnement : périodes');
      const em = await b.echeancier(maintenance.id);
      assert.deepEqual([em.finFacturation, em.finResiliation, em.calculeJusquAu], ['2025-05-17', '2025-05-17', '2025-05-17'], 'maintenance : bornes');
      assert.deepEqual(ligneDe(em), [
        ['2025-01-01', '2025-03-31', '2025-03-31', 300, [['2025-01-01', '2025-03-31', 300, 300, 0]]],
        ['2025-04-01', '2025-05-17', '2025-05-17', 154.84, [['2025-04-01', '2025-05-17', 154.84, 154.84, 0]]],
      ], 'maintenance : périodes, la dernière facturée le jour de l’effet');
      // Facturation automatique (K-2) : mêmes périodes sans facture, bornées.
      const automatique = await b.ok(b.appeler('get', '/contrats-recurrents/facturation-automatique'));
      const sansFacture = (id) => automatique.periodesSansFacture.filter((p) => p.contrat.id === id).map((p) => [p.periodeDebut, p.periodeFin, p.totalHt]);
      assert.deepEqual(sansFacture(abonnement.id), [['2025-01-01', '2025-03-31', 270], ['2025-04-01', '2025-05-17', 139.35]], 'facturation automatique : abonnement');
      assert.deepEqual(sansFacture(maintenance.id), [['2025-01-01', '2025-03-31', 300], ['2025-04-01', '2025-05-17', 154.84]], 'facturation automatique : maintenance');
      // Aperçu et facture de la période raccourcie (TVA à 20 % sur 139,35 € : 27,87 €).
      const apercu = await b.ok(b.apercu(abonnement.id, '2025-04-01'));
      assert.deepEqual([apercu.periode.debut, apercu.periode.fin, apercu.totalHt, apercu.totalTva, apercu.totalTtc], ['2025-04-01', '2025-05-17', 139.35, 27.87, 167.22], 'aperçu');
      const facture = await b.facturer(abonnement.id, '2025-04-01');
      const [echeance] = await b.echeancesDeFacture(facture.id);
      assert.deepEqual([echeance.periodeDebut, echeance.debut, echeance.fin, echeance.montantHt, echeance.montantBaseHt, echeance.remiseHt],
        ['2025-04-01', '2025-04-01', '2025-05-17', '139.35', '154.84', '15.49'], 'échéance figée');
      const enBaseFacture = await b.facture(facture.id);
      assert.deepEqual([enBaseFacture.totalHt, enBaseFacture.totalTva, enBaseFacture.totalTtc, enBaseFacture.periodeDebut, enBaseFacture.periodeFin],
        ['139.35', '27.87', '167.22', '2025-04-01', '2025-05-17'], 'facture en base');
      assert.equal(centimes(apercu.totalHt), t2.ht, 'aperçu égal au témoin');
      await b.emise(facture.id);
      assert.equal((await b.facture(facture.id)).statut, 'EMISE', 'la facture de la période raccourcie s’émet');
      for (const debut of ['2025-05-18', '2025-07-01']) await b.refuse(() => b.creer(abonnement.id, debut, { totalHtAttendu: 270 }), 404, REFUS.echeanceIntrouvable, `période du ${debut}`);
    });

    // Lignes d'un contrat résilié : chacune bornée par sa propre fin ou par l'effet ; une ligne qui commence après l'effet
    // (ajoutée avant la notation) n'est pas facturée. Mensuel, effet le 17-03-2025 : A ouverte, 17/31 de 100,00 € = 54,84 € en
    // mars ; B close le 10-03-2025, 10/31 de 31,00 € = 10,00 € ; C du 01-06-2025, absente. Écarte : une ligne close facturée jusqu'à
    // l'effet (17/31 de 31 € = 17,00 €) ; une ligne d'après l'effet facturée, ou qui repousserait l'horizon.
    test('lignes d’un contrat résilié : chacune bornée par sa fin ou par l’effet (mars : 54,84 € et 10,00 €), une ligne qui commence après l’effet n’est pas facturée ; horizon à la date d’effet', async () => {
      const c = await contrat({ lignes: [
        b.ligne({ designation: 'TEST A K-3a-2a' }), b.ligne({ designation: 'TEST B K-3a-2a', prixUnitaireHt: '31' }), b.ligne({ designation: 'TEST C K-3a-2a', dateDebut: '01-06-2025' }),
      ] });
      await b.ok(b.cloturerLigne(c.id, c.lignes[1].id, '10-03-2025'));
      await resilie(c.id);
      const e = await b.echeancier(c.id);
      assert.deepEqual([e.calculeJusquAu, e.sansFinConnue, e.periodes.map((p) => p.debut)], ['2025-03-17', false, ['2025-01-01', '2025-02-01', '2025-03-01']]);
      assert.deepEqual(e.periodes[2].lignes.map((l) => [l.designation, l.debut, l.fin, l.montantHt]), [
        ['TEST A K-3a-2a', '2025-03-01', '2025-03-17', 54.84], ['TEST B K-3a-2a', '2025-03-01', '2025-03-10', 10],
      ]);
      assert.equal(e.periodes[2].totalHt, 64.84);
    });

    // « La lister jusqu'à son avoir » (B2) : une échéance non annulée (brouillon compris) qui couvre un jour après l'effet n'est pas
    // un écart de concordance ; elle est listée à part, son brouillon n'est pas émis, la clôture attend son avoir total ou
    // l'abandon du brouillon. Mensuel, 100,00 € HT par mois : février émise, mars en brouillon, avril émise, puis effet le
    // 17-03-2025. Écarte : un écart de concordance (mars figé à 100,00 € face aux 54,84 € calculés) qui bloquerait la lecture,
    // la création et l'émission d'autres factures ; une liste qui oublierait le brouillon, ou garderait une facture annulée par
    // avoir ou un brouillon abandonné ; l'émission du brouillon de mars ; une clôture ou une annulation qui passerait outre ; la
    // facture de la période raccourcie à un autre montant que 54,84 € (17/31 de 100 €).
    test('périodes facturées au-delà de l’effet : listées (brouillon et facture émise, numéros), sans écart de concordance ; création et émission des autres admises ; brouillon au-delà non émis (409) ; clôture refusée (409) ; listées jusqu’à l’avoir total ou l’abandon ; puis facture de la période raccourcie (54,84 €) et clôture', async () => {
      const designation = `TEST Ligne au-delà ${b.suffixe()}`;
      const c = await contrat({ lignes: [b.ligne({ designation })] });
      const fevrier = await b.facturer(c.id, '2025-02-01');
      await b.emise(fevrier.id);
      const mars = await b.facturer(c.id, '2025-03-01');
      const avril = await b.facturer(c.id, '2025-04-01');
      await b.emise(avril.id);
      const numeroAvril = (await b.facture(avril.id)).numero;
      assert.ok(numeroAvril, 'avril numérotée');
      const res = await resilie(c.id);
      assert.deepEqual(res.avertissements, [TEXTES.avertissementPeriodes(2)], 'deux périodes au-delà');
      const message = TEXTES.factureeAuDela('17-03-2025');
      let e = await b.echeancier(c.id);
      assert.equal(e.ecartConcordance, null, 'aucun écart de concordance');
      assert.deepEqual(e.periodesFactureesAuDelaResiliation, [
        { periodeDebut: '2025-03-01', fin: '2025-03-31', factures: [{ id: mars.id, numero: null, statut: 'BROUILLON' }], message },
        { periodeDebut: '2025-04-01', fin: '2025-04-30', factures: [{ id: avril.id, numero: numeroAvril, statut: 'EMISE' }], message },
      ], 'périodes facturées au-delà');
      assert.deepEqual([e.finFacturation, e.finResiliation], ['2025-03-17', '2025-03-17']);
      // Le brouillon de mars ne s'émet pas ; janvier se crée et s'émet (les échéances au-delà sont exemptées de la concordance).
      await b.refuse(() => b.emettre(mars.id), 409, REFUS.emissionAuDela('17-03-2025'), 'émission du brouillon de mars');
      const janvier = await b.facturer(c.id, '2025-01-01');
      await b.emise(janvier.id);
      // Avoir total d'avril : la période sort de la liste.
      await b.ok(b.avoirTotal(avril.id));
      e = await b.echeancier(c.id);
      assert.deepEqual(e.periodesFactureesAuDelaResiliation.map((p) => [p.periodeDebut, p.factures.map((f) => f.id)]), [['2025-03-01', [mars.id]]], 'avril sorti de la liste après son avoir');
      await b.refuse(() => b.changerStatut(c.id, 'TERMINE'), 409, REFUS.clotureAuDela('01-03-2025', '17-03-2025'), 'clôture avec mars au-delà');
      await b.refuse(() => annuler(c.id), 409, REFUS.effetPasse('17-03-2025'), 'annulation après l’effet');
      // Abandon du brouillon de mars : la liste se vide ; mars raccourci se facture à 54,84 € et s'émet.
      await abandonner(mars.id);
      e = await b.echeancier(c.id);
      assert.deepEqual(e.periodesFactureesAuDelaResiliation, [], 'liste vide après l’abandon');
      const marsRaccourci = e.periodes.find((p) => p.debut === '2025-03-01');
      assert.deepEqual([marsRaccourci.fin, marsRaccourci.totalHt, marsRaccourci.statutFacturation], ['2025-03-17', 54.84, 'A_FACTURER'], 'mars raccourci à facturer');
      const nouvelle = await b.facturer(c.id, '2025-03-01');
      assert.equal((await b.facture(nouvelle.id)).totalHt, '54.84');
      await b.emise(nouvelle.id);
      const { tables } = await ecriture(() => b.changerStatut(c.id, 'TERMINE'), 200, 'clôture');
      assert.deepEqual(tables, ['ContratRecurrent', 'ContratRecurrentLigne', 'JournalSaisieChantier']);
      assert.deepEqual((await lignesEnBase(c.id)).map((l) => l.dateFin), ['2025-03-17'], 'ligne close à la date d’effet');
    });

    // Cas limite de « au-delà » : une échéance qui finit le jour même de l'effet (mars facturé, effet le 31-03-2025) ne couvre
    // aucun jour après lui (« la date d'effet incluse », réponse de Nelson du 22-12-2026). Écarte une comparaison large (≥) à
    // chacun des trois endroits : liste des périodes au-delà, refus d'émettre le brouillon, refus de clôturer (mutant M15 du
    // rapport, survivant avant ce test).
    test('échéance qui finit le jour de l’effet : ni listée au-delà, ni refusée à l’émission (brouillon de mars émis, 100,00 €), ni bloquante pour la clôture (ligne close le 31-03-2025)', async () => {
      const c = await contrat();
      const mars = await b.facturer(c.id, '2025-03-01');
      const res = await resilie(c.id, { dateEffet: '31-03-2025' });
      assert.deepEqual(res.avertissements, [], 'aucun avertissement : mars ne dépasse pas l’effet');
      const e = await b.echeancier(c.id);
      assert.deepEqual([e.finResiliation, e.ecartConcordance, e.periodesFactureesAuDelaResiliation], ['2025-03-31', null, []], 'aucune période au-delà');
      assert.deepEqual(e.periodes.map((p) => [p.debut, p.fin, p.totalHt]).slice(-1), [['2025-03-01', '2025-03-31', 100]], 'mars entier, dernière période');
      await b.emise(mars.id);
      const relue = await b.facture(mars.id);
      assert.deepEqual([relue.statut, relue.totalHt], ['EMISE', '100.00'], 'brouillon de mars émis à 100,00 €');
      const { tables } = await ecriture(() => b.changerStatut(c.id, 'TERMINE'), 200, 'clôture');
      assert.deepEqual(tables, ['ContratRecurrent', 'ContratRecurrentLigne', 'JournalSaisieChantier']);
      assert.deepEqual((await lignesEnBase(c.id)).map((l) => l.dateFin), ['2025-03-31'], 'ligne close à la date d’effet');
      assert.equal((await enBase(c.id)).statut, 'TERMINE');
    });

    // ==================================================================================================================
    // Prix gelé (K-4b) : « Non, prix gelé à la résiliation ».
    // ==================================================================================================================

    // Abonnement à 2,5 % d'augmentation annuelle, ligne de 100,00 € HT par mois depuis le 01-01 de l'an dernier, vieilli (créé
    // le 01-06 de l'an dernier) : l'augmentation du 01-01 de cette année est due (102,50 €). Résiliation à effet du 31-12 de cette
    // année, après la date de l'augmentation (« quelle que soit la date »). Écarte : une augmentation posée ou montrée sur un
    // contrat résilié (102,50 € dans l'échéancier, une ligne nouvelle posée par la tâche ou à la facture) ; la raison
    // FIN_ENGAGEMENT (la borne seule ne gèle pas un prix dont la date d'effet la précède) ; un gel qui survivrait à l'annulation ;
    // une augmentation déjà posée retirée à la notation.
    test('prix gelé : sur un contrat résilié, l’augmentation due n’est ni montrée (échéancier à 100,00 €, alerte RESILIATION) ni listée à poser (NON_POSEE, raison RESILIATION), ni posée par la tâche ou à la facture ; une augmentation déjà posée reste ; après l’annulation, de nouveau due', async () => {
      const A = Number(b.jour.slice(0, 4));
      const vieilli = async (designation) => {
        const c = await contrat({ tauxAugmentation: '2,5', preavisMois: 0, dateDebut: `01-01-${A - 1}`, lignes: [b.ligne({ designation, dateDebut: `01-01-${A - 1}` })] });
        await sousReplica([
          ['UPDATE "ContratRecurrent" SET "createdAt" = $2::timestamp WHERE "id" = $1', [c.id, `${A - 1}-06-01 10:00:00`]],
          ['UPDATE "ContratRecurrentLigne" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [c.id, `${A - 1}-06-01 10:00:00`]],
          ['UPDATE "JournalSaisieChantier" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [c.id, `${A - 1}-06-01 10:00:00`]],
        ]);
        return c;
      };
      const designation = `TEST Ligne gelée ${b.suffixe()}`;
      const gele = await vieilli(designation);
      const ligneId = gele.lignes[0].id;
      const janvier = (e) => e.periodes.find((p) => p.debut === `${A}-01-01`).lignes.map((l) => l.montantHt);
      let e = await b.echeancier(gele.id);
      assert.deepEqual([e.augmentation.dues, janvier(e)], [[{ ligneId, dateEffet: `${A}-01-01` }], [102.5]], 'avant la résiliation : augmentation due, montrée à 102,50 €');
      const effet = `31-12-${A}`;
      await resilie(gele.id, { dateDemande: fr(b.jour), dateEffet: effet });
      e = await b.echeancier(gele.id);
      assert.deepEqual(e.augmentation, { tauxAugmentation: 2.5, prochaineDateEffet: `${A + 1}-01-01`, dues: [], alertes: [{ ligneId, designation, dateEffet: `${A}-01-01`, message: TEXTES.prixGele }] }, 'échéancier : alerte RESILIATION');
      assert.ok(e.periodes.filter((p) => p.debut >= `${A}-01-01`).every((p) => p.totalHt === 100), 'échéancier : toute l’année à 100,00 €');
      assert.equal(e.periodes.at(-1).fin, `${A}-12-31`);
      const liste = (await b.ok(b.appeler('get', '/contrats-recurrents/augmentations'))).lignes.filter((l) => l.contrat.id === gele.id);
      assert.deepEqual(liste.map((l) => [l.ligne.id, l.dateEffet, l.etat, l.raison, l.message]), [[ligneId, `${A}-01-01`, 'NON_POSEE', 'RESILIATION', TEXTES.prixGele]], 'liste des augmentations');
      // La tâche pose l'augmentation d'un autre contrat, non résilié, et pas celle du contrat résilié.
      const libre = await vieilli(`TEST Ligne libre ${b.suffixe()}`);
      const pose = await import('../dist/src/domaines/contratsRecurrents/augmentationsPose.js');
      const bilan = await (pose.default ?? pose).poserAugmentationsDues({ aujourdhui: b.jour });
      assert.equal(bilan.erreurs, 0);
      assert.equal((await lignesEnBase(gele.id)).length, 1, 'contrat résilié : aucune ligne posée');
      assert.deepEqual((await lignesEnBase(libre.id)).map((l) => l.dateFin), [`${A - 1}-12-31`, null], 'contrat non résilié : augmentation posée');
      assert.deepEqual((await journal(gele.id)).map((x) => x.action), ['CREATION', 'RESILIATION'], 'journal du contrat résilié');
      // La facture de janvier se crée à 100,00 €, sans augmentation posée.
      const apercu = await b.ok(b.apercu(gele.id, `${A}-01-01`));
      assert.equal(apercu.totalHt, 100, 'aperçu de janvier à 100,00 €');
      // Une augmentation déjà posée reste à la notation.
      await resilie(libre.id, { dateDemande: fr(b.jour), dateEffet: effet });
      const posees = await lignesEnBase(libre.id);
      assert.deepEqual(posees.map((l) => [l.dateDebut, l.dateFin]), [[`${A - 1}-01-01`, `${A - 1}-12-31`], [`${A}-01-01`, null]], 'lignes posées inchangées');
      assert.deepEqual(janvier(await b.echeancier(libre.id)), [102.5], 'prix déjà augmenté gardé');
      // Annulation : l'augmentation redevient due.
      await b.ok(annuler(gele.id));
      e = await b.echeancier(gele.id);
      assert.deepEqual([e.augmentation.dues, e.augmentation.alertes, janvier(e)], [[{ ligneId, dateEffet: `${A}-01-01` }], [], [102.5]], 'après l’annulation : de nouveau due');
    });

    // ==================================================================================================================
    // Options, lignes, clôture d'un contrat résilié.
    // ==================================================================================================================

    // « Le contrat ne se modifie plus » (choix par défaut, à confirmer) : PATCH refusé (409) pour chaque champ, avant le refus d'un
    // contrat facturé ; l'annulation de la résiliation lève le refus. Écarte : une option qui changerait la borne ou le préavis
    // après la notation ; le refus « contrat facturé » servi à sa place ; un refus qui survivrait à l'annulation.
    test('options : PATCH refusé 409 « Une résiliation est notée… » pour chaque champ (libellé, signature, périodicité, terme, engagement, reconduction, remise, préavis, durée de reconduction, régime), par l’administration et l’assistante, même avec une facture ; après l’annulation, admis ; rien d’écrit à chaque refus', async () => {
      const c = await contrat({ preavisMois: 0, dureeEngagementMois: 12, reconductionTacite: true });
      await b.facturer(c.id, '2025-01-01');
      await resilieDepuisAujourdhui(c.id, 30);
      for (const [quoi, envoi] of [
        ['libellé', { libelle: 'TEST Libellé après résiliation' }], ['signature', { dateSignature: '01-12-2024' }], ['périodicité', { periodiciteFacturationMois: 3 }],
        ['terme', { terme: 'ECHU' }], ['engagement', { dureeEngagementMois: 24 }], ['reconduction', { reconductionTacite: false }], ['remise', { tauxRemise: '5' }],
        ['préavis', { preavisMois: 2 }], ['durée de reconduction', { dureeReconductionMois: 24 }], ['régime', { regimeConsommateur: true }],
      ]) {
        for (const code of ['SA', 'AT']) await b.refuse(() => b.modifierContrat(c.id, envoi, b.par(code)), 409, REFUS.modificationNotee, `${quoi} par ${code}`);
      }
      await b.refuse(() => b.modifierContrat(randomUUID(), { libelle: 'TEST' }), 404, REFUS.introuvable, 'contrat inexistant');
      const libre = await contrat({ preavisMois: 0 });
      await resilieDepuisAujourdhui(libre.id, 30);
      await b.refuse(() => b.modifierContrat(libre.id, { libelle: 'TEST Libellé' }), 409, REFUS.modificationNotee, 'contrat sans facture');
      await b.ok(annuler(libre.id));
      const modifie = await b.ok(b.modifierContrat(libre.id, { libelle: 'TEST Libellé après annulation', preavisMois: 2 }));
      assert.deepEqual([modifie.libelle, modifie.preavisMois], ['TEST Libellé après annulation', 2], 'modifiable après l’annulation');
    });

    // « Oui, la date d'effet arrête tout » : aucune ligne nouvelle ne commence après la date d'effet (API et base). La ligne du jour
    // d'effet est admise et facturée ce seul jour : 1/31 de 100,00 € = 3,23 € (mars : 54,84 + 3,23 = 58,07 €). Écarte : une ligne
    // du lendemain admise ; la ligne du jour d'effet refusée (borne exclusive) ou facturée jusqu'à la fin du mois (48,39 €).
    test('ajout d’une ligne : après la date d’effet, refusé 409 par l’API et par la base (déclencheur) ; le jour de l’effet, admis et facturé ce seul jour (3,23 €)', async () => {
      const c = await contrat();
      await resilie(c.id);
      await b.refuse(() => b.ajouterLigne(c.id, b.ligne({ dateDebut: '18-03-2025' })), 409, REFUS.ligneApresEffet('17-03-2025'), 'ligne du lendemain de l’effet');
      await b.refuse(() => b.ajouterLigne(c.id, b.ligne({ dateDebut: '01-01-2026' }), b.par('AT')), 409, REFUS.ligneApresEffet('17-03-2025'), 'ligne de l’an prochain, par AT');
      const ajout = await b.ok(b.ajouterLigne(c.id, b.ligne({ designation: 'TEST Ligne du jour d’effet', dateDebut: '17-03-2025' })), 201);
      const mars = (await b.echeancier(c.id)).periodes.find((p) => p.debut === '2025-03-01');
      assert.deepEqual([mars.fin, mars.lignes.map((l) => [l.designation, l.debut, l.fin, l.montantHt]).at(-1), mars.totalHt], ['2025-03-17', ['TEST Ligne du jour d’effet', '2025-03-17', '2025-03-17', 3.23], 58.07]);
      assert.deepEqual([ajout.designation, ajout.dateDebut], ['TEST Ligne du jour d’effet', minuit('2025-03-17')], 'ligne créée');
      const insertion = (dateDebut) => b.essaiSql([[`INSERT INTO "ContratRecurrentLigne" ("id", "contratRecurrentId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt",
        "periodePrix", "tauxTva", "dateDebut", "createdById") VALUES ($1, $2, 90, 'TEST Ligne SQL K-3a-2a', 'PRESTATION', 1, 100, 'MOIS', 20, $3::timestamp, $4)`, [randomUUID(), c.id, `${dateDebut} 00:00:00`, b.secours.id]]]);
      const erreur = await insertion('2025-03-18');
      assert.deepEqual([erreur?.code, erreur?.message], ['23514', REFUS.ligneApresEffetBase('17-03-2025')], `SQL, ligne du lendemain : ${JSON.stringify(erreur)}`);
      assert.equal(await insertion('2025-03-17'), null, 'SQL, ligne du jour d’effet : admise');
    });

    // « À la main » (B4) : la clôture d'un contrat résilié clôt ses lignes ouvertes à max(effet, veille de leur début), chacune
    // journalisée (CLOTURE_LIGNE, motif de la clôture), avant le passage à TERMINE ; une ligne déjà close garde sa date. Refus :
    // avant l'effet (409 au message existant, à la date d'effet), contrat de maintenance actif rattaché. Écarte : « Clôturez
    // d'abord les lignes » servi à un contrat résilié, ou plus servi à un contrat non résilié ; une ligne d'après l'effet close à
    // l'effet (date de fin avant son début) ; une ligne déjà close réécrite ; des entrées CLOTURE_LIGNE absentes, sans motif, ou
    // après CLOTURE ; une clôture admise avant l'effet.
    test('clôture d’un contrat résilié : refusée avant l’effet (409, à la date d’effet) et avec un contrat de maintenance actif ; admise ensuite : lignes ouvertes closes à l’effet ou à la veille de leur début, ligne déjà close inchangée, CLOTURE_LIGNE par ligne puis CLOTURE ; un contrat non résilié garde « Clôturez d’abord les lignes »', async () => {
      const futur = await contrat({ preavisMois: 0 });
      await resilieDepuisAujourdhui(futur.id, 10);
      await b.refuse(() => b.changerStatut(futur.id, 'TERMINE'), 409, REFUS.encoreFacturee(fr(plusJours(b.jour, 10))), 'avant l’effet');
      const c = await contrat({ lignes: [
        b.ligne({ designation: 'TEST L1 ouverte' }), b.ligne({ designation: 'TEST L2 close' }), b.ligne({ designation: 'TEST L3 après l’effet', dateDebut: '01-06-2025' }),
      ] });
      await b.ok(b.cloturerLigne(c.id, c.lignes[1].id, '28-02-2025'));
      await maintenanceRattachee(c);
      await resilie(c.id);
      await b.refuse(() => b.changerStatut(c.id, 'TERMINE'), 409, REFUS.maintenanceVivante, 'contrat de maintenance actif rattaché');
      await b.ok(b.appeler('post', `/contrats-recurrents/${c.id}/detachement`, { motif: 'TEST détachement K-3a-2a' }));
      const echeancierAvant = await b.echeancier(c.id);
      const { res, tables, nouvelles } = await ecriture(() => b.changerStatut(c.id, 'TERMINE', b.par('AT')), 200, 'clôture par AT');
      assert.deepEqual(tables, ['ContratRecurrent', 'ContratRecurrentLigne', 'JournalSaisieChantier']);
      assert.equal(res.body.statut, 'TERMINE');
      const [l1, l2, l3] = c.lignes;
      assert.deepEqual((await lignesEnBase(c.id)).map((l) => [l.id, l.dateDebut, l.dateFin]), [
        [l1.id, '2025-01-01', '2025-03-17'], [l2.id, '2025-01-01', '2025-02-28'], [l3.id, '2025-06-01', '2025-05-31'],
      ], 'lignes closes');
      const motif = 'TEST passage à TERMINE';
      assert.deepEqual(nouvelles.map((e) => [e.action, e.auteurId, e.motif, e.avant?.id ?? e.avant?.statut, e.avant?.dateFin ?? null, e.apres.dateFin ?? e.apres.statut]), [
        ['CLOTURE_LIGNE', b.comptes.AT.id, motif, l1.id, null, minuit('2025-03-17')],
        ['CLOTURE_LIGNE', b.comptes.AT.id, motif, l3.id, null, minuit('2025-05-31')],
        ['CLOTURE', b.comptes.AT.id, motif, c.id, null, 'TERMINE'],
      ], 'journal de la clôture');
      const echeancierApres = await b.echeancier(c.id);
      assert.deepEqual(echeancierApres.periodes.map((p) => [p.debut, p.fin, p.totalHt]), echeancierAvant.periodes.map((p) => [p.debut, p.fin, p.totalHt]), 'échéancier inchangé par la clôture');
      const nonResilie = await contrat();
      await b.refuse(() => b.changerStatut(nonResilie.id, 'TERMINE'), 409, REFUS.lignesOuvertes, 'contrat non résilié, ligne ouverte');
    });

    // ==================================================================================================================
    // Annuler une résiliation : « Avant l'effet, accord noté ».
    // ==================================================================================================================

    // Écarte : un compte du registre refusé ; des colonnes gardées (même une seule) ; un accord du client non journalisé ou sans son
    // moyen ; un motif non rogné ; une écriture hors du contrat et du journal ; une résiliation qui ne pourrait plus se noter
    // ensuite.
    test('annuler : chaque compte admis — 200, réponse = le contrat sans résiliation, colonnes vidées en base, une seule entrée ANNULATION_RESILIATION (avant : la résiliation ; après : vide, avec l’accord du client, date et moyen rognés ; motif rogné) ; une nouvelle résiliation se note ensuite', async () => {
      for (const code of ADMIS) {
        const c = await contrat({ preavisMois: 0 });
        const notee = await resilieDepuisAujourdhui(c.id, 20);
        const motif = `TEST annulation par ${code}`;
        const { res, tables, nouvelles } = await ecriture(() => annuler(c.id, corpsAnnulation({ motif: `  ${motif}  `, moyenAccordClient: '  Courriel du client  ' }), b.par(code)), 200, `annulation par ${code}`);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : seuls le contrat et le journal sont écrits`);
        assert.deepEqual(Object.keys(res.body).sort(), CLES_CONTRAT, `${code} : clés de la réponse`);
        assert.deepEqual(choisir(res.body, RESIL), Object.fromEntries(RESIL.map((k) => [k, null])), `${code} : réponse sans résiliation`);
        assert.deepEqual(sans(await enBase(c.id), ['statut']), VIDE_EN_BASE, `${code} : colonnes vidées`);
        assert.equal(nouvelles.length, 1, `${code} : une seule entrée`);
        const [e] = nouvelles;
        assert.deepEqual([e.action, e.cible, e.contratRecurrentId, e.auteurId, e.motif], ['ANNULATION_RESILIATION', 'CONTRAT_RECURRENT', c.id, auteur(code).id, motif], `${code} : entrée`);
        assert.deepEqual(choisir(e.avant, RESIL), choisir(notee, RESIL), `${code} : avant = la résiliation notée`);
        assert.deepEqual(choisir(e.apres, RESIL), Object.fromEntries(RESIL.map((k) => [k, null])), `${code} : après sans résiliation`);
        assert.deepEqual(Object.keys(e.apres.accordClient).sort(), ['date', 'moyen'], `${code} : accord du client`);
        assert.equal(e.apres.accordClient.moyen, 'Courriel du client', `${code} : moyen rogné`);
        // Date de l'accord en AAAA-MM-JJ, jour seul (spécification : « dateAccordClient (AAAA-MM-JJ) »).
        assert.equal(e.apres.accordClient.date, b.jour, `${code} : date de l’accord, jour seul`);
        assert.deepEqual(sans(e.avant, [...RESIL, 'updatedAt']), sans(e.apres, [...RESIL, 'updatedAt', 'accordClient']), `${code} : rien d’autre ne change`);
        await resilieDepuisAujourdhui(c.id, 10, { motif: 'TEST nouvelle résiliation' });
        assert.deepEqual((await journal(c.id)).map((x) => x.action), ['CREATION', 'RESILIATION', 'ANNULATION_RESILIATION', 'RESILIATION'], `${code} : journal`);
      }
    });

    // Ordre : motif, date de l'accord, moyen (400, avant la recherche du contrat) ; puis 404, 409 terminé ou annulé, 409 aucune
    // résiliation, 409 effet passé, 400 accord hors bornes. Écarte : un accord non daté ou daté avant la demande ou après
    // aujourd'hui accepté ; l'accord du jour refusé (comparaison d'une date avec heure au jour) ; une annulation après l'effet ;
    // une annulation le jour même de l'effet refusée ; une résiliation d'un contrat terminé ou annulé effacée.
    test('annuler, refus : saisie (motif, date de l’accord, moyen : 400 dans cet ordre, avant le 404) ; 404 ; 409 contrat terminé ou annulé ; 409 aucune résiliation ; 409 effet passé ; 400 accord avant la demande ou après aujourd’hui ; accord le jour de la demande ou aujourd’hui admis ; annulation le jour même de l’effet admise ; rien d’écrit à chaque refus', async () => {
      const c = await contrat({ preavisMois: 0 });
      await resilie(c.id, { dateDemande: fr(plusJours(b.jour, -5)), dateEffet: fr(plusJours(b.jour, 5)) });
      const tout = { motif: 'ab', dateAccordClient: 'hier', moyenAccordClient: 'ab' };
      for (const valeur of [undefined, '', 'ab', 'x'.repeat(501), 'TEST\u0007motif']) await b.refuse(() => annuler(c.id, { ...tout, motif: valeur }), 400, REFUS.motif, `motif ${JSON.stringify(valeur)?.slice(0, 20)}`);
      for (const valeur of [undefined, '', '31-02-2026', 'hier', '2026/06/10']) await b.refuse(() => annuler(c.id, { ...tout, motif: 'TEST motif', dateAccordClient: valeur }), 400, REFUS.dateAccord, `date ${JSON.stringify(valeur)}`);
      for (const valeur of [undefined, '', 'ab', '  ab  ', 'x'.repeat(101), 'courriel\u0007', 12]) {
        await b.refuse(() => annuler(c.id, { motif: 'TEST motif', dateAccordClient: fr(b.jour), moyenAccordClient: valeur }), 400, REFUS.moyenAccord, `moyen ${JSON.stringify(valeur)?.slice(0, 20)}`);
      }
      await b.refuse(() => annuler(randomUUID(), tout), 400, REFUS.motif, 'contrat inexistant, saisie invalide');
      await b.refuse(() => annuler(randomUUID()), 404, REFUS.introuvable, 'contrat inexistant');
      const sansResiliation = await contrat();
      await b.refuse(() => annuler(sansResiliation.id), 409, REFUS.aucuneResiliation, 'aucune résiliation notée');
      const annule = await contrat({ preavisMois: 0 });
      await resilieDepuisAujourdhui(annule.id, 20);
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      await b.refuse(() => annuler(annule.id), 409, REFUS.terminal, 'contrat annulé');
      const termine = await contrat({ preavisMois: 0 });
      await resilieDepuisAujourdhui(termine.id, 0);
      await b.ok(b.changerStatut(termine.id, 'TERMINE'));
      await b.refuse(() => annuler(termine.id), 409, REFUS.terminal, 'contrat terminé le jour de l’effet');
      assert.equal((await enBase(termine.id)).effet, b.jour, 'résiliation du contrat terminé gardée');
      const passee = await contrat();
      await resilie(passee.id);
      await b.refuse(() => annuler(passee.id, corpsAnnulation({ dateAccordClient: '15-02-2025' })), 409, REFUS.effetPasse('17-03-2025'), 'effet passé');
      const demandeFr = fr(plusJours(b.jour, -5));
      for (const accord of [plusJours(b.jour, -6), plusJours(b.jour, 1)]) await b.refuse(() => annuler(c.id, corpsAnnulation({ dateAccordClient: fr(accord) })), 400, REFUS.accordHorsBornes(demandeFr), `accord du ${accord}`);
      await b.ok(annuler(c.id, corpsAnnulation({ dateAccordClient: demandeFr })));
      const duJour = await contrat({ preavisMois: 0 });
      await resilieDepuisAujourdhui(duJour.id, 0);
      await b.ok(annuler(duJour.id, corpsAnnulation({ dateAccordClient: fr(b.jour) })));
      assert.deepEqual(sans(await enBase(duJour.id), ['statut']), VIDE_EN_BASE, 'annulée le jour même de l’effet, accord du jour');
    });

    // Horloge figée au 10-06-2026 (jour de la société), pour qu'une période raccourcie se facture avant l'effet quel que soit le
    // jour du passage. Mensuel, 100,00 € HT par mois ; effet le 20-06-2026 : juin raccourci du 01-06 au 20-06, 20/30 de 100 € =
    // 66,67 €. Écarte : une annulation qui rallongerait juin malgré sa facture (concordance cassée) ; un refus qui ne nommerait pas
    // la ligne et la période ; un échéancier sans fin connue (ligne close au 31-12-9999) calculé sans borne et non refusé (422) ;
    // une annulation refusée le jour de l'effet, ou admise le lendemain.
    test('annuler sous horloge figée : refusée (409) si une facture couvre la période raccourcie (juin 2026, 66,67 €), admise après l’abandon de son brouillon ; 422 si l’échéancier sans la borne est trop long ; admise le jour de l’effet, refusée (409) le lendemain', async () => {
      const AD = b.par('AD');
      const designation = `TEST Ligne horloge ${b.suffixe()}`;
      const c = await contrat({ preavisMois: 0, lignes: [b.ligne({ designation })] });
      const long = await contrat({ preavisMois: 0 });
      await b.ok(b.cloturerLigne(long.id, long.lignes[0].id, '31-12-9999'));
      const corps = { dateDemande: '10-06-2026', dateEffet: '20-06-2026' };
      await sousHorloge(LE_10_JUIN_2026, async () => {
        await resilie(c.id, corps, AD);
        const juin = (await b.echeancier(c.id, AD)).periodes.at(-1);
        assert.deepEqual([juin.debut, juin.fin, juin.totalHt], ['2026-06-01', '2026-06-20', 66.67], 'juin raccourci');
        const brouillon = await b.facturer(c.id, '2026-06-01', { auth: AD, dateEmission: '10-06-2026', dateEcheance: '10-06-2026' });
        assert.equal((await b.facture(brouillon.id)).totalHt, '66.67');
        await b.refuse(() => annuler(c.id, corpsAnnulation({ dateAccordClient: '10-06-2026' }), AD), 409, REFUS.annulationFacturee(designation, '01-06-2026'), 'facture de la période raccourcie');
        await b.refuse(() => annuler(c.id, corpsAnnulation({ dateAccordClient: '09-06-2026' }), AD), 400, REFUS.accordHorsBornes('10-06-2026'), 'accord la veille de la demande');
        await b.refuse(() => annuler(c.id, corpsAnnulation({ dateAccordClient: '11-06-2026' }), AD), 400, REFUS.accordHorsBornes('10-06-2026'), 'accord le lendemain');
        await abandonner(brouillon.id, AD);
        await b.ok(annuler(c.id, corpsAnnulation({ dateAccordClient: '10-06-2026' }), AD));
        assert.equal((await b.echeancier(c.id, AD)).periodes.find((p) => p.debut === '2026-06-01').fin, '2026-06-30', 'juin rallongé après l’annulation');
        await resilie(long.id, corps, AD);
        await b.refuse(() => annuler(long.id, corpsAnnulation({ dateAccordClient: '10-06-2026' }), AD), 422, REFUS.tropLong, 'échéancier sans borne trop long');
        await resilie(c.id, corps, AD);
        mock.timers.setTime(Date.UTC(2026, 5, 20, 10));
        await b.ok(annuler(c.id, corpsAnnulation({ dateAccordClient: '20-06-2026' }), AD));
        await resilie(c.id, corps, AD);
        mock.timers.setTime(Date.UTC(2026, 5, 21, 10));
        await b.refuse(() => annuler(c.id, corpsAnnulation({ dateAccordClient: '21-06-2026' }), AD), 409, REFUS.effetPasse('20-06-2026'), 'le lendemain de l’effet');
      });
    });

    // ==================================================================================================================
    // Base : contraintes et déclencheurs de la migration.
    // ==================================================================================================================

    // Écriture directe, dans une transaction annulée, sur un contrat sans résiliation (abonnement du 01-01-2025, sans engagement).
    // Écarte : une résiliation partielle admise ; une liste ouverte ; un motif légal à l'initiative de la société ; une date d'effet
    // avant la demande ou avant la veille du début ; un défaut d'information sans reconduction tacite ; un motif rogné trop court ou
    // trop long ; une contrainte trop stricte qui refuserait les cas admis (effet le jour de la demande ou la veille du début,
    // société et nature ordinaire, motif de 3 ou de 500 caractères).
    test('base : CHECK de la résiliation (complète ou vide, initiative, nature et motif légal du client, dates, défaut d’information, motif rogné de 3 à 500) refusent leurs cas sous leur nom et admettent les autres', async () => {
      const c = await contrat();
      const tacite = await contrat({ dureeEngagementMois: 12, reconductionTacite: true, regimeConsommateur: true });
      const complet = (extra = {}) => ({ resiliationDemandeLe: '2025-02-10', resiliationInitiative: 'CLIENT', resiliationNature: 'ORDINAIRE', resiliationEffetLe: '2025-03-17',
        resiliationMotif: 'TEST motif SQL', resiliationNoteeParId: b.secours.id, resiliationNoteeLe: '2025-02-10 10:00:00', ...extra });
      const essai = (id, valeurs) => {
        const cles = Object.keys(valeurs);
        return b.essaiSql([[`UPDATE "ContratRecurrent" SET ${cles.map((k, i) => `"${k}" = $${i + 2}`).join(', ')} WHERE "id" = $1`, [id, ...cles.map((k) => valeurs[k])]]]);
      };
      for (const [contrainte, id, valeurs] of [
        ['ContratRecurrent_resiliation_complete_check', c.id, { resiliationEffetLe: '2025-03-17' }],
        ['ContratRecurrent_resiliation_complete_check', c.id, complet({ resiliationNoteeLe: null })],
        ['ContratRecurrent_resiliation_complete_check', c.id, complet({ resiliationMotif: null })],
        ['ContratRecurrent_resiliation_initiative_check', c.id, complet({ resiliationInitiative: 'AUTRE' })],
        ['ContratRecurrent_resiliation_nature_check', c.id, complet({ resiliationNature: 'AUTRE' })],
        ['ContratRecurrent_resiliation_nature_check', c.id, complet({ resiliationNature: 'FAUTE_PRESTATAIRE', resiliationInitiative: 'SOCIETE' })],
        ['ContratRecurrent_resiliation_nature_check', c.id, complet({ resiliationNature: 'MOTIF_CONTRAT', resiliationInitiative: 'SOCIETE' })],
        ['ContratRecurrent_resiliation_nature_check', tacite.id, complet({ resiliationNature: 'RETRACTATION', resiliationInitiative: 'SOCIETE' })],
        ['ContratRecurrent_resiliation_dates_check', c.id, complet({ resiliationEffetLe: '2025-02-09' })],
        ['ContratRecurrent_resiliation_dates_check', c.id, complet({ resiliationDemandeLe: '2024-12-01', resiliationEffetLe: '2024-12-30' })],
        ['ContratRecurrent_resiliation_defaut_information_check', c.id, complet({ resiliationNature: 'DEFAUT_INFORMATION' })],
        ['ContratRecurrent_resiliation_motif_check', c.id, complet({ resiliationMotif: '  ab  ' })],
        ['ContratRecurrent_resiliation_motif_check', c.id, complet({ resiliationMotif: 'x'.repeat(501) })],
      ]) {
        const erreur = await essai(id, valeurs);
        assert.deepEqual([erreur?.code, erreur?.constraint], ['23514', contrainte], `${JSON.stringify(valeurs).slice(0, 160)} : ${erreur?.message}`);
      }
      for (const [id, valeurs] of [
        [c.id, complet()], [c.id, complet({ resiliationEffetLe: '2025-02-10' })], [c.id, complet({ resiliationInitiative: 'SOCIETE' })],
        [c.id, complet({ resiliationDemandeLe: '2024-12-01', resiliationEffetLe: '2024-12-31' })], [c.id, complet({ resiliationMotif: '  abc  ' })],
        [c.id, complet({ resiliationMotif: 'x'.repeat(500) })], [c.id, complet({ resiliationNature: 'FAUTE_PRESTATAIRE' })],
        [tacite.id, complet({ resiliationNature: 'DEFAUT_INFORMATION' })], [tacite.id, complet({ resiliationNature: 'RETRACTATION' })],
      ]) assert.equal(await essai(id, valeurs), null, `${JSON.stringify(valeurs).slice(0, 160)} admis`);
    });

    // Déclencheur contrat_recurrent_resiliation sur un contrat résilié par l'API. Écarte : une résiliation modifiée en place (une
    // seule colonne suffit) ; une option qui changerait sous une résiliation notée (chacune des huit colonnes gardées) ; une garde
    // qui empêcherait l'annulation (colonnes vidées ensemble), la réécriture des mêmes valeurs ou un changement de libellé en base.
    test('base : une résiliation notée ne se modifie pas en place (chacune des sept colonnes) ; ses huit options ne changent pas (déclencheur, messages exacts) ; vidée entièrement, réécrite à l’identique ou libellé changé : admis', async () => {
      const c = await contrat();
      await resilie(c.id);
      const essai = (ensemble, valeurs = []) => b.essaiSql([[`UPDATE "ContratRecurrent" SET ${ensemble} WHERE "id" = $1`, [c.id, ...valeurs]]]);
      for (const ensemble of [
        `"resiliationDemandeLe" = '2025-02-11'`, `"resiliationInitiative" = 'SOCIETE'`, `"resiliationNature" = 'FAUTE_PRESTATAIRE'`, `"resiliationEffetLe" = '2025-03-18'`,
        `"resiliationMotif" = 'TEST autre motif'`, `"resiliationNoteeParId" = '${b.comptes.AD.id}'`, `"resiliationNoteeLe" = now()`,
      ]) {
        const erreur = await essai(ensemble);
        assert.deepEqual([erreur?.code, erreur?.message], ['23514', REFUS.baseModifiee], `${ensemble} : ${JSON.stringify(erreur)}`);
      }
      for (const ensemble of [
        '"periodiciteFacturationMois" = 3', `"terme" = 'ECHU'`, '"dureeEngagementMois" = 12, "reconductionTacite" = FALSE', '"reconductionTacite" = TRUE', '"tauxRemise" = 5',
        '"preavisMois" = 2', '"dureeReconductionMois" = 12', '"regimeConsommateur" = TRUE',
      ]) {
        const erreur = await essai(ensemble);
        assert.deepEqual([erreur?.code, erreur?.message], ['23514', REFUS.baseOptions], `${ensemble} : ${JSON.stringify(erreur)}`);
      }
      assert.equal(await essai(RESIL.map((k) => `"${k}" = NULL`).join(', ')), null, 'colonnes vidées ensemble : admis');
      assert.equal(await essai(RESIL.map((k) => `"${k}" = "${k}"`).join(', ') + ', "preavisMois" = "preavisMois"'), null, 'mêmes valeurs réécrites : admis');
      assert.equal(await essai(`"libelle" = 'TEST Libellé changé en base'`), null, 'libellé : la base ne le garde pas (l’API le refuse)');
    });
  });
}
