// Lot K-3a-4 : correction motivée de la date d'effet d'une résiliation passée (contrats récurrents, serveur ; issue de cadrage
// #995). Réponse de Nelson du 23-12-2026 à 06:48:42 UTC, « Oui, correction motivée », à la carte « Permettre de corriger une date
// d'effet de résiliation passée, saisie par erreur ? » ; conséquence lue sur la carte : « Une date d'effet passée se corrige avec
// un motif, journalisé ; la facturation suit la nouvelle date (lot à part, avec audit des montants). »
//
// Tout le reste est un choix par défaut, à confirmer, du cadrage du lot révisé après le contrôle de cohérence (B1 à B4, C1 à C5,
// N3 à N14), relevé dans le code de la branche feat/k3-correction-date-effet (contratsRecurrents/correctionResiliation.ts,
// resiliation.ts, engagementRestantCalcul.ts, la migration 20261223200000_correction_resiliation) :
//  - B1 : correction ouverte seulement quand la date notée est passée (aujourd'hui de la société > date notée) ; avant, l'annulation
//    avec l'accord du client reste la voie ; la date corrigée peut être future (l'annulation redevient alors possible) ;
//  - B2 / C3 : refus après un crédit de la part après la date d'effet ou une facture de l'engagement restant (non abandonnée).
//    C'est un refus provisoire : une carte est posée à Nelson le 23-12-2026 et n'a pas de réponse ;
//  - B3 / C4 : refus si une facture d'échéance ne concorde plus (échéance qui finit au plus tard à la date corrigée : échéancier à
//    cette date ; échéance qui finit après : échéancier sans résiliation) ; une période facturée au-delà est seulement signalée ;
//  - B4 : une date plus tardive rend des jours dus, au prix gelé à la résiliation (N10), que la facturation automatique facture à
//    son prochain passage ; avertissement dans la réponse ;
//  - C2 : seule la date d'effet se corrige (et le terme qui en découle, avec la facturation jusqu'au terme, N4, N14) ; nombre de
//    corrections non limité, chacune journalisée ;
//  - C5 : mêmes règles de date qu'à la saisie, appliquées à la réception, à l'initiative et à la nature notées ;
//  - N5 : avertissement d'une ligne close à l'ancienne date ou avant le nouveau terme ; N8 : avertissements qui dépendent de la
//    date recalculés (périodes facturées au-delà, terme, articles, contrat de maintenance) ; N9 : une date plus tardive au-delà
//    d'une reconduction remet le contrat dans « Reconductions à informer » ; N13 : CHECK et garde en base.
//
// Ce que le fichier prouve, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier, chaque refus sans
// aucune écriture (empreinte de toute la base), et en SQL direct :
//  - modèle : deux colonnes facultatives sans valeur par défaut, vides sur un contrat neuf et rendues null ;
//  - chaque compte admis (administration et assistante technique), colonnes en base (date, horodatage, auteur), journal
//    CORRECTION_RESILIATION (avant, après, motif), tables écrites, avertissements ; droits (403 aux sept autres types, 401 sans
//    session et par une clé d'intégration, aucune route /api/v1) ;
//  - chaque refus, son statut, son message et son ordre ;
//  - montants (borne de la facturation à la date corrigée, au centime, contre le témoin exact d'aides/facture-echeance.mjs) ;
//    terme recalculé et engagement restant ; prix gelé ; concordance ; facturation automatique (état et passage) ;
//  - refus après un crédit et après une facture de l'engagement restant, gardes en base existantes ;
//  - annulation après une correction vers une date future (colonnes remises à null) ; corrections successives ;
//  - garde en base garder_resiliation_contrat_recurrent et CHECK ContratRecurrent_resiliation_correction_check.
//
// Montants : chaque attendu est écrit en dur, recalculé à part en fractions exactes (témoin `exact`), et choisi pour qu'une autre
// lecture plausible de la règle donne un autre résultat ; le commentaire « Écarte » de chaque test nomme ces lectures et leur
// résultat.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, aides/base-modele.mjs, par le banc
// d'aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { describe } from 'node:test';
import {
  ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS as REFUS_BANC, banc, centimes, exact, fr,
} from './aides/facture-echeance.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot K-3a-4 : correction motivée de la date d’effet d’une résiliation passée (réponse de Nelson du 23-12-2026, « Oui, correction motivée »)';

// Messages exacts (apostrophe typographique), relevés dans le code du lot (correctionResiliation.ts, resiliation.ts,
// engagementRestantCalcul.ts, echeancier.ts ; apostrophe droite des messages SQL de la migration et des gardes existantes).
const REFUS = {
  garde: REFUS_BANC.garde,
  authentification: REFUS_BANC.authentification,
  session: REFUS_BANC.session,
  dateCorrigee: 'La date d’effet corrigée (dernier jour du service, inclus) doit être valide au format JJ-MM-AAAA.',
  motif: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.',
  introuvable: 'Contrat récurrent introuvable.',
  terminal: 'Un contrat récurrent terminé ou annulé ne se modifie plus.',
  aucuneResiliation: 'Aucune résiliation n’est notée sur ce contrat.',
  pasEncorePassee: (effetFr) => `La date d’effet notée, le ${effetFr}, n’est pas encore passée : pour la changer, annulez la résiliation avec l’accord du client, puis notez-la de nouveau.`,
  memeDate: 'La date d’effet corrigée est celle déjà notée : rien n’est corrigé.',
  // Règles de la date d'effet, communes à la saisie (C5) : textes de la saisie, inchangés.
  effetAvantPreavis: (jourFr, mois) => `La date d’effet est au plus tôt le ${jourFr} (veille du même jour, ${mois} mois après la réception de la résiliation).`,
  effetAvantDemande: (jourFr) => `La date d’effet est au plus tôt le ${jourFr} (le jour de la réception de la résiliation).`,
  effetAvantDebut: (jourFr) => `La date d’effet est au plus tôt la veille de la date de début du contrat, le ${jourFr}.`,
  retractationApresReception: (receptionFr) => `La date d’effet d’une rétractation est au plus tard le jour de sa réception, le ${receptionFr} (la veille du début du contrat si rien n’est dû).`,
  retractationAvantDebut: (veilleFr) => `Rétractation reçue avant le début du contrat : la date d’effet est la veille du début, le ${veilleFr} (rien n’est dû).`,
  effetApresEngagement: (finFr) => `Le contrat s’arrête déjà le ${finFr}, à la fin de son engagement sans reconduction tacite : la date d’effet ne peut pas être plus tardive.`,
  // B2 (refus provisoire, choix par défaut à confirmer : carte posée à Nelson le 23-12-2026, sans réponse).
  creditAvoir: (numero) => `Une période de ce contrat a été créditée par l’avoir n° ${numero} après la date d’effet : la date d’effet ne se corrige plus, la date notée fait foi.`,
  creditUnAvoir: 'Une période de ce contrat a été créditée par un avoir après la date d’effet : la date d’effet ne se corrige plus, la date notée fait foi.',
  creditSansAvoir: 'Une période de ce contrat est notée créditée après la date d’effet : la date d’effet ne se corrige plus, la date notée fait foi.',
  engagementFacture: (numero) => `L’engagement restant de cette résiliation est facturé par la facture n° ${numero} : la date d’effet ne se corrige plus, la date notée fait foi.`,
  engagementUneFacture: 'L’engagement restant de cette résiliation est facturé par une facture : la date d’effet ne se corrige plus, la date notée fait foi.',
  // N4 : textes du terme propres à la correction.
  termeEgal: (termeFr) => `La date d’effet corrigée est le terme de l’engagement (${termeFr}) : il ne resterait rien à facturer jusqu’au terme, alors que la facturation jusqu’au terme est notée. La correction n’est pas enregistrée.`,
  dureeReconduction: 'La date d’effet corrigée tombe dans une période reconduite dont la durée n’est pas renseignée : le terme ne se calcule pas, et les options du contrat ne changent plus tant qu’une résiliation est notée. La correction n’est pas enregistrée.',
  // B3, avec la contrepassation d'un règlement réservée à l'administration (N12).
  concordance: (designation, debutFr) => `Une facture d’échéance ne concorderait plus avec la date d’effet corrigée (ligne « ${designation} », période commençant le ${debutFr}) : annulez-la par un avoir total (la contrepassation d’un règlement reçu est réservée à l’administration), ou abandonnez son brouillon, avant de corriger la date d’effet.`,
  tropLong: 'Échéancier trop long : plus de 1 200 périodes à calculer.',
  // Messages SQL (apostrophe droite).
  baseModifiee: 'Contrat récurrent : une résiliation notée ne se modifie pas ; seule sa date d\'effet se corrige, avec un motif.',
  baseNouvelle: 'Contrat récurrent : une résiliation nouvellement notée n\'a pas de correction.',
  baseCreditee: 'Contrat récurrent : une part facturée au-delà de la date d\'effet de sa résiliation est créditée ; la résiliation ne s\'annule plus et sa date d\'effet ne change plus.',
  baseEngagement: 'Contrat récurrent : l\'engagement restant de sa résiliation est facturé ; la résiliation ne s\'annule plus et ne change plus.',
};
const TEXTES = {
  // B4 (texte corrigé après l'audit des montants de #1023 : « deviennent dus » et « les facturera » étaient faux pour des jours déjà
  // facturés en entier, ou déjà dus au titre de l'engagement restant ; choix par défaut, à confirmer).
  joursDus: (depuisFr, jusquaFr) => `Les jours du ${depuisFr} au ${jusquaFr} relèvent désormais des échéances du contrat, au prix gelé à la résiliation : ceux qui ne sont pas encore facturés le seront par leur facture d’échéance. Vérifiez qu’elle est créée : la facturation automatique, si elle est activée, ne la crée qu’à partir de sa date de facturation prévue, jamais pour une période qui a déjà porté une facture (même abandonnée ou annulée) ou prévue avant son activation, ni tant que le client est désactivé.`,
  // R-1023-1 de l'avis de l'expert-comptable sur #1023 : terme déplacé par la correction, dit avant les jours qui changent de pièce.
  termeDeplace: (avantFr, apresFr) => `Le terme de l’engagement passe du ${avantFr} au ${apresFr} : les sommes restant dues courent jusqu’à cette nouvelle date.`,
  ligneClose: (designation, finFr) => `La ligne « ${designation} », close le ${finFr}, n’est pas facturée au-delà de cette date, même avec la date d’effet corrigée.`,
  unePeriode: (effetFr) => `Une période est déjà facturée au-delà de la date d’effet : à partir du ${effetFr}, créditez la part qui suit cette date depuis la fiche du contrat (« Créditer la part après la date d’effet »), ou abandonnez son brouillon puis facturez la période raccourcie.`,
  periodes: (n, effetFr) => `${n} périodes sont déjà facturées au-delà de la date d’effet : à partir du ${effetFr}, créditez la part qui suit cette date depuis la fiche du contrat (« Créditer la part après la date d’effet »), ou abandonnez leurs brouillons puis facturez les périodes raccourcies.`,
  jusquAuTerme: (termeFr, reconduite) => `Engagement restant facturé jusqu’au ${termeFr} par une facture unique, à partir de la date d’effet. À n’utiliser que si le contrat signé prévoit, en cas de résiliation anticipée par le client, le paiement des sommes restant dues jusqu’au terme${reconduite ? ' et, pendant une reconduction, des périodes de reconduction d’une durée déterminée' : ''}.`,
  article: 'Le contrat porte une ligne d’article (livraison de biens) : la facturation jusqu’au terme d’un bien jamais livré reste à confirmer par le cabinet comptable de la société. La facture de l’engagement restant suit le taux de TVA, la nature et la catégorie de chaque ligne.',
  maintenance: (titre) => `Le contrat de maintenance « ${titre} » est rattaché : il n’est pas résilié. Résiliez-le ou détachez-le avant la clôture de ce contrat.`,
  alerteInformation: (reconductionFr) => `Aucune information conforme n’est notée pour la reconduction du ${reconductionFr} : le client peut mettre fin gratuitement au contrat, à tout moment à compter de cette date (code de la consommation, art. L215-1, al. 2).`,
};
// Clés exactes d'un contrat rendu par le registre (sans ses lignes), comme contrats-recurrents-resiliation.test.mjs.
const RESIL = ['resiliationDemandeLe', 'resiliationInitiative', 'resiliationNature', 'resiliationEffetLe', 'resiliationMotif', 'resiliationNoteeParId', 'resiliationNoteeLe'];
const CORRECTION = ['resiliationCorrigeeLe', 'resiliationCorrigeeParId'];
// Lot K-3b-3 : canal, précision et date d'envoi de la résiliation, gardés par la correction (contrats-recurrents-confirmation-resiliation.test.mjs).
const CANAL = ['resiliationCanal', 'resiliationCanalPrecision', 'resiliationEnvoyeeLe'];
// Lot K-6a : le financeur, son identifiant, le numéro de dossier et le loyer indicatif d'une location financée, null pour un
// autre type (contrats-recurrents-location.test.mjs).
// Lot K-6d-1 (adresse de livraison du locataire sur la facture au financeur ; réserve R-K6-3, #1049) : le site de livraison
// d'une location (`siteLivraison`, `siteLivraisonId`), null pour un autre type (location-facture-financeur.test.mjs).
const LOCATION = ['financeur', 'financeurId', 'numeroDossier', 'loyerHt', 'siteLivraison', 'siteLivraisonId'];
// Lot K-6c : la location de matériel en propre d'un abonnement (`locationMateriel`, faux pour un autre type), éprouvée par
// contrats-recurrents-location-materiel.test.mjs.
// Sous-lot I-4a (cadrage d'I-4, version 2, règle 3) : commercial du contrat, identifiant et { id, name }, rendus par chaque réponse.
const CLES_CONTRAT = ['client', 'clientId', 'commercial', 'commercialId', 'contratMaintenance', 'createdAt', 'createdById', 'dateDebut', 'dateSignature', 'dureeEngagementMois', 'dureeReconductionMois', ...LOCATION, 'id', 'libelle', 'locationMateriel',
  'periodiciteFacturationMois', 'preavisMois', 'reconductionTacite', 'regimeConsommateur', 'remplaceContratId', ...RESIL, ...CORRECTION, ...CANAL, 'resiliationJusquAuTerme', 'resiliationTermeLe', 'statut', 'tauxAugmentation', 'tauxRemise', 'terme', 'type', 'updatedAt'].sort();
const sans = (objet, cles) => Object.fromEntries(Object.entries(objet).filter(([cle]) => !cles.includes(cle)));
const choisir = (objet, cles) => Object.fromEntries(cles.map((cle) => [cle, objet[cle]]));
const plusJours = (jourIso, n) => new Date(Date.parse(`${jourIso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const minuit = (jourIso) => `${jourIso}T00:00:00.000Z`;
const ht = (prix, debut, fin) => exact.abonnement({ prix, debut, fin }).ht;

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k3a4');
    const auteur = (code) => (code === 'SA' ? b.secours : b.comptes[code]);
    const ADMIS = [...ADMINISTRATION, ...ASSISTANTES];
    const MOTIF = 'TEST motif de la résiliation K-3a-4';
    const MOTIF_CORRECTION = 'TEST date d’effet saisie par erreur K-3a-4';
    // Année du jour civil de la société (b.jour, posé par le banc avant les tests), comme contrats-recurrents-augmentation-pose.test.mjs.
    const A = () => Number(b.jour.slice(0, 4));

    // --- Données et appels ---
    // Contrat de départ : abonnement mensuel à échoir du 01-01-2025, sans engagement, une ligne de 100,00 € HT par mois ouverte,
    // préavis de 1 mois et régime « non » (valeurs de banc), client B2B France du banc.
    const contrat = ({ lignes, designation, ...extra } = {}) => b.creerContrat({ lignes: lignes ?? [b.ligne({ designation: designation ?? `TEST Ligne K-3a-4 ${b.suffixe()}` })], ...extra });
    // Résiliation reçue le 10-02-2025 (au plus tôt le 09-03-2025 avec 1 mois de préavis, la veille du même jour), effet le 17-03-2025.
    // Lot K-3b-3 : canal obligatoire pour noter une résiliation (option recommandée appliquée, choix par défaut, à confirmer).
    const corpsResiliation = (extra = {}) => ({ dateDemande: '10-02-2025', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '17-03-2025', motif: MOTIF, canal: 'LETTRE_RECOMMANDEE', ...extra });
    const resilie = (id, extra = {}, auth = b.par('SA')) => b.ok(b.appeler('post', `/contrats-recurrents/${id}/resiliation`, corpsResiliation(extra), auth));
    const corpsCorrection = (extra = {}) => ({ dateEffet: '20-03-2025', motif: MOTIF_CORRECTION, ...extra });
    const corriger = (id, corps = corpsCorrection(), auth = b.par('SA')) => b.appeler('post', `/contrats-recurrents/${id}/resiliation/correction`, corps, auth);
    const corrige = (id, extra = {}, auth = b.par('SA')) => b.ok(corriger(id, corpsCorrection(extra), auth));
    const annuler = (id, auth = b.par('SA')) => b.appeler('post', `/contrats-recurrents/${id}/resiliation/annulation`, {
      motif: 'TEST annulation de la résiliation K-3a-4', dateAccordClient: fr(b.jour), moyenAccordClient: 'Courriel du client',
    }, auth);
    const fiche = (id, auth = b.par('SA')) => b.ok(b.appeler('get', `/contrats-recurrents/${id}`, undefined, auth));
    const abandonner = (factureId, auth = b.par('SA')) => b.ok(b.appeler('post', `/factures/${factureId}/abandon`, { motif: 'TEST abandon du brouillon K-3a-4' }, auth));
    const avoirResiliation = (factureId) => b.ok(b.appeler('post', `/factures/${factureId}/avoir-resiliation`, {}), 201);
    const apercuEngagement = (id) => b.ok(b.appeler('get', `/contrats-recurrents/${id}/engagement-restant/apercu-facture`));
    const facturerEngagement = async (id) => {
      const a = await apercuEngagement(id);
      return b.ok(b.appeler('post', `/contrats-recurrents/${id}/engagement-restant/facture`, { dateEmission: fr(b.jour), dateEcheance: fr(b.jour), totalHtAttendu: a.totalHt }), 201);
    };
    // Facture d'échéance créée (brouillon), puis émise si demandé.
    const factureEcheance = async (id, debut, { emise = false } = {}) => {
      const f = await b.facturer(id, debut);
      if (emise) await b.emise(f.id);
      return f;
    };
    // Colonnes de la résiliation relues en base : dates en AAAA-MM-JJ, horodatages en texte ISO (aucun fuseau de lecture).
    const enBase = async (id) => (await b.sql.query(`SELECT to_char("resiliationDemandeLe", 'YYYY-MM-DD') AS "demande", "resiliationInitiative" AS "initiative",
      "resiliationNature" AS "nature", to_char("resiliationEffetLe", 'YYYY-MM-DD') AS "effet", "resiliationMotif" AS "motif", "resiliationNoteeParId" AS "noteeParId",
      to_char("resiliationNoteeLe", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "noteeLe", "resiliationJusquAuTerme" AS "jusquAuTerme", to_char("resiliationTermeLe", 'YYYY-MM-DD') AS "terme",
      to_char("resiliationCorrigeeLe", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "corrigeeLe", "resiliationCorrigeeParId" AS "corrigeeParId", "statut"
      FROM "ContratRecurrent" WHERE "id" = $1`, [id])).rows[0];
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
    let cleIntegration = null;
    const cle = async () => {
      if (!cleIntegration) {
        const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
        cleIntegration = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-3a-4 ${b.suffixe()}`, scopes }), 201);
      }
      return b.entete(cleIntegration.apiKey);
    };
    // Écriture SQL déclencheurs suspendus, le temps d'une transaction (aucune voie de l'API ne permet ces écritures).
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
    const periodes = async (id) => (await b.echeancier(id)).periodes.map((p) => [p.debut, p.fin, p.totalHt]);

    // ==================================================================================================================
    // Modèle (migration 20261223200000_correction_resiliation).
    // ==================================================================================================================

    // Écarte : une migration absente ou annulée ; une colonne obligatoire ou dotée d'une valeur par défaut (un contrat neuf serait
    // « corrigé ») ; un horodatage de type texte ou date ; une fiche ou une liste qui omettrait les colonnes ou les rendrait
    // autrement que null ; un CHECK absent.
    test('modèle : migration enregistrée ; deux colonnes facultatives sans valeur par défaut (horodatage et texte) et le CHECK de la correction ; vides sur un contrat neuf, rendues null par la fiche et la liste à chaque compte admis', async () => {
      const { rows: migration } = await b.sql.query(`SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = '20261223200000_correction_resiliation'`);
      assert.equal(migration.length, 1, 'migration du lot enregistrée');
      assert.ok(migration[0].finished_at && !migration[0].rolled_back_at, 'migration terminée, sans retour arrière');
      const colonnes = (await b.sql.query(`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_name = 'ContratRecurrent' AND column_name IN ('resiliationCorrigeeLe', 'resiliationCorrigeeParId') ORDER BY column_name`)).rows;
      assert.deepEqual(colonnes, [
        { column_name: 'resiliationCorrigeeLe', data_type: 'timestamp without time zone', is_nullable: 'YES', column_default: null },
        { column_name: 'resiliationCorrigeeParId', data_type: 'text', is_nullable: 'YES', column_default: null },
      ]);
      const { rows: check } = await b.sql.query(`SELECT conname FROM pg_constraint WHERE conname = 'ContratRecurrent_resiliation_correction_check' AND contype = 'c'`);
      assert.equal(check.length, 1, 'CHECK de la correction');
      const c = await contrat();
      const lu = await enBase(c.id);
      assert.deepEqual([lu.corrigeeLe, lu.corrigeeParId], [null, null], 'contrat neuf : colonnes vides');
      assert.deepEqual(choisir(c, CORRECTION), { resiliationCorrigeeLe: null, resiliationCorrigeeParId: null }, 'réponse de la création');
      for (const code of ADMIS) {
        assert.deepEqual(choisir(await fiche(c.id, b.par(code)), CORRECTION), { resiliationCorrigeeLe: null, resiliationCorrigeeParId: null }, `${code} : fiche`);
        const liste = await b.ok(b.appeler('get', '/contrats-recurrents', undefined, b.par(code)));
        assert.deepEqual(choisir(liste.find((x) => x.id === c.id), CORRECTION), { resiliationCorrigeeLe: null, resiliationCorrigeeParId: null }, `${code} : liste`);
      }
    });

    // ==================================================================================================================
    // Corriger : comptes admis, colonnes, journal, avertissements.
    // ==================================================================================================================

    // Un cas par compte admis (mêmes droits que noter et annuler), chacun sur un contrat résilié à effet du 17-03-2025, avec une
    // autre saisie admise : date plus tardive, au plus tôt exact (09-03-2025, la veille du même jour un mois après la réception
    // du 10-02-2025), AAAA-MM-JJ, date-heure lue au jour écrit, motif entouré d'espaces, date future (B1 : la date corrigée peut
    // être future) avec des clés en trop. Écarte : un compte admis refusé ; une date écrite décalée d'un jour (fuseau) ; un motif non
    // rogné ; un horodatage ou un auteur pris ailleurs que dans l'instant et la session ; une autre colonne de la résiliation qui
    // changerait (réception, initiative, nature, motif, auteur et instant de la saisie) ou une clé en trop écrite ; une écriture
    // hors du contrat et du journal ; une entrée absente, en double, sans motif, ou dont d'autres champs changeraient ;
    // l'avertissement des jours dus absent pour une date plus tardive, ou présent pour une date plus précoce ; un échéancier qui
    // garderait l'ancienne borne.
    test('corriger : chaque compte admis (SA, AD, AD-COM, DIR, AT, AT2) — 200, réponse = le contrat et ses avertissements, date, horodatage et auteur en base, le reste de la résiliation inchangé, une seule entrée CORRECTION_RESILIATION (motif rogné, avant, après) ; seuls le contrat et le journal sont écrits ; échéancier borné à la date corrigée', async () => {
      const futur = plusJours(b.jour, 30);
      const cas = {
        SA: [{ dateEffet: '31-03-2025' }, '2025-03-31', MOTIF_CORRECTION, [TEXTES.joursDus('18-03-2025', '31-03-2025')]],
        AD: [{ dateEffet: '09-03-2025' }, '2025-03-09', MOTIF_CORRECTION, []],
        'AD-COM': [{ dateEffet: '2025-04-15' }, '2025-04-15', MOTIF_CORRECTION, [TEXTES.joursDus('18-03-2025', '15-04-2025')]],
        DIR: [{ dateEffet: '2025-03-10T23:30:00+01:00' }, '2025-03-10', MOTIF_CORRECTION, []],
        AT: [{ dateEffet: '20-03-2025', motif: '  TEST motif entouré d’espaces  ' }, '2025-03-20', 'TEST motif entouré d’espaces', [TEXTES.joursDus('18-03-2025', '20-03-2025')]],
        AT2: [{
          dateEffet: fr(futur), resiliationDemandeLe: '01-01-2025', resiliationNature: 'RETRACTATION', resiliationInitiative: 'SOCIETE', resiliationMotif: 'TEST autre',
          resiliationCorrigeeParId: b.comptes.AD.id, resiliationCorrigeeLe: '2020-01-01T00:00:00.000Z', resiliationTermeLe: '31-12-2030', jusquAuTerme: true, statut: 'TERMINE',
        }, futur, MOTIF_CORRECTION, null],
      };
      for (const code of ADMIS) {
        const [extra, effet, motif, avertissements] = cas[code];
        const c = await contrat();
        await resilie(c.id);
        const avant = await enBase(c.id);
        const avantAppel = Date.now();
        const { res, tables, nouvelles } = await ecriture(() => corriger(c.id, corpsCorrection(extra), b.par(code)), 200, `corriger par ${code}`);
        const apresAppel = Date.now();
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : seuls le contrat et le journal sont écrits`);
        assert.deepEqual(Object.keys(res.body).sort(), [...CLES_CONTRAT, 'avertissements'].sort(), `${code} : clés de la réponse`);
        assert.deepEqual(res.body.avertissements, avertissements ?? [TEXTES.joursDus('18-03-2025', fr(futur))], `${code} : avertissements`);
        const lu = await enBase(c.id);
        assert.deepEqual(sans(lu, ['effet', 'corrigeeLe', 'corrigeeParId']), sans(avant, ['effet', 'corrigeeLe', 'corrigeeParId']), `${code} : le reste de la résiliation et le statut ne changent pas`);
        assert.deepEqual([lu.effet, lu.corrigeeParId], [effet, auteur(code).id], `${code} : date corrigée et auteur en base`);
        const corrigee = Date.parse(lu.corrigeeLe);
        assert.ok(corrigee >= avantAppel - 1000 && corrigee <= apresAppel + 1000, `${code} : corrigée à l’instant de l’appel (${lu.corrigeeLe})`);
        assert.ok(lu.corrigeeLe > lu.noteeLe, `${code} : corrigée après la saisie`);
        assert.deepEqual(choisir(res.body, ['resiliationEffetLe', ...CORRECTION, 'resiliationJusquAuTerme', 'resiliationTermeLe', 'statut']), {
          resiliationEffetLe: minuit(effet), resiliationCorrigeeLe: lu.corrigeeLe, resiliationCorrigeeParId: auteur(code).id, resiliationJusquAuTerme: false, resiliationTermeLe: null, statut: 'ACTIF',
        }, `${code} : réponse`);
        assert.equal(nouvelles.length, 1, `${code} : une seule entrée`);
        const [e] = nouvelles;
        assert.deepEqual([e.action, e.cible, e.cibleId, e.contratRecurrentId, e.auteurId, e.motif], ['CORRECTION_RESILIATION', 'CONTRAT_RECURRENT', c.id, c.id, auteur(code).id, motif], `${code} : entrée`);
        assert.deepEqual(choisir(e.avant, ['resiliationEffetLe', ...CORRECTION]), { resiliationEffetLe: minuit('2025-03-17'), resiliationCorrigeeLe: null, resiliationCorrigeeParId: null }, `${code} : avant`);
        assert.deepEqual(choisir(e.apres, ['resiliationEffetLe', ...CORRECTION]), choisir(res.body, ['resiliationEffetLe', ...CORRECTION]), `${code} : après = la réponse`);
        const changeantes = ['resiliationEffetLe', ...CORRECTION, 'updatedAt'];
        assert.deepEqual(sans(e.avant, changeantes), sans(e.apres, changeantes), `${code} : rien d’autre ne change`);
        const ech = await b.echeancier(c.id);
        assert.deepEqual([ech.finResiliation, ech.finFacturation], [effet, effet], `${code} : échéancier borné à la date corrigée`);
      }
    });

    // Mêmes droits que noter et annuler (requireGestionContratsRecurrents), en session seulement. Écarte : une garde ouverte à un
    // autre type de compte ; un refus de droit rendu après la lecture du corps ou du contrat (400, 404 ou 409 servis à un compte
    // refusé) ; une clé d'intégration admise ; une route /api/v1.
    test('droits : 403 au message de la garde pour les sept autres types de compte (contrat résilié, contrat inexistant, corps invalide), 401 sans session, par un jeton d’un autre secret et par une clé d’intégration ; aucune route /api/v1 (404) ; rien d’écrit', async () => {
      const c = await contrat();
      await resilie(c.id);
      const parCle = await cle();
      for (const code of AUTRES_TYPES) {
        await b.refuse(() => corriger(c.id, corpsCorrection(), b.par(code)), 403, REFUS.garde, `${code}`);
        await b.refuse(() => corriger(randomUUID(), corpsCorrection(), b.par(code)), 403, REFUS.garde, `${code}, contrat inexistant`);
        await b.refuse(() => corriger(c.id, {}, b.par(code)), 403, REFUS.garde, `${code}, corps vide`);
      }
      await b.refuse(() => corriger(c.id, corpsCorrection(), null), 401, REFUS.authentification, 'sans session');
      await b.refuse(() => corriger(c.id, corpsCorrection(), b.entete(b.jwt.sign({ id: b.comptes.AD.id }, 'autre-secret'))), 401, REFUS.session, 'jeton d’un autre secret');
      await b.refuse(() => corriger(c.id, corpsCorrection(), parCle), 401, REFUS.session, 'clé d’intégration');
      await b.refuse(() => b.appeler('post', `/v1/contrats-recurrents/${c.id}/resiliation/correction`, corpsCorrection(), parCle), 404, undefined, 'clé d’intégration sur /api/v1 : route absente');
      const lu = await enBase(c.id);
      assert.deepEqual([lu.effet, lu.corrigeeLe, lu.corrigeeParId], ['2025-03-17', null, null], 'résiliation inchangée');
    });

    // ==================================================================================================================
    // Refus et leur ordre.
    // ==================================================================================================================

    // Saisie d'abord (400), avant la recherche du contrat (404) : date, puis motif. Écarte : une date au format libre ou impossible
    // acceptée ; un motif trop court, trop long (rogné), avec un caractère de contrôle ou invisible, ou d'un autre type ; un refus
    // de saisie rendu après la recherche du contrat ; le motif contrôlé avant la date.
    test('saisie : date d’effet corrigée puis motif, 400 au message exact, avant la recherche du contrat (404 seulement pour une saisie valide) ; rien d’écrit', async () => {
      const c = await contrat();
      await resilie(c.id);
      const inconnu = randomUUID();
      for (const dateEffet of [undefined, null, '', 'hier', '31-02-2025', '2025-02-31', '17/03/2025', '17-3-2025', 17032025, '2025-03-17T25:00:00Z']) {
        await b.refuse(() => corriger(inconnu, { dateEffet, motif: 'ab' }), 400, REFUS.dateCorrigee, `date ${JSON.stringify(dateEffet)}, motif invalide aussi, contrat inexistant`);
        await b.refuse(() => corriger(c.id, { dateEffet, motif: MOTIF_CORRECTION }), 400, REFUS.dateCorrigee, `date ${JSON.stringify(dateEffet)}, contrat résilié`);
      }
      for (const motif of [undefined, null, '', 'ab', '  ab  ', 'x'.repeat(501), `  ${'x'.repeat(501)}  `, 'abc\u0007def', 'abc\u200Bdef', 123]) {
        await b.refuse(() => corriger(inconnu, { dateEffet: '20-03-2025', motif }), 400, REFUS.motif, `motif ${JSON.stringify(motif)?.slice(0, 20)}, contrat inexistant`);
        await b.refuse(() => corriger(c.id, { dateEffet: '20-03-2025', motif }), 400, REFUS.motif, `motif ${JSON.stringify(motif)?.slice(0, 20)}, contrat résilié`);
      }
      await b.refuse(() => corriger(inconnu, corpsCorrection()), 404, REFUS.introuvable, 'saisie valide, contrat inexistant');
    });

    // Ordre sous le verrou : introuvable (404), terminé ou annulé (409), aucune résiliation (409), date notée pas encore passée
    // (409, B1), même date (400). Écarte : une correction d'un contrat clos ou annulé ; d'un contrat sans résiliation ; avant ou le
    // jour même de la date notée (l'annulation, avec l'accord du client, reste la voie) ; une même date admise (écriture et journal
    // sans changement) ; le refus « même date » ou une règle de date rendus avant « pas encore passée » ; « même date » lu
    // autrement qu'au jour (AAAA-MM-JJ, date-heure).
    test('ordre des refus du contrat : terminé ou annulé (409) avant aucune résiliation (409) ; date notée du jour ou future : 409 « pas encore passée », même pour la même date ou une date contraire aux règles ; même date sous trois formes (400) ; rien d’écrit', async () => {
      const clos = await contrat();
      await resilie(clos.id);
      await b.ok(b.changerStatut(clos.id, 'TERMINE'));
      await b.refuse(() => corriger(clos.id, corpsCorrection()), 409, REFUS.terminal, 'contrat résilié puis clos');
      await b.refuse(() => corriger(clos.id, corpsCorrection({ dateEffet: '17-03-2025' })), 409, REFUS.terminal, 'contrat clos, même date');
      const annule = await contrat();
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      await b.refuse(() => corriger(annule.id, corpsCorrection()), 409, REFUS.terminal, 'contrat annulé, sans résiliation');
      const libre = await contrat();
      await b.refuse(() => corriger(libre.id, corpsCorrection()), 409, REFUS.aucuneResiliation, 'contrat actif sans résiliation');
      const duJour = await contrat({ preavisMois: 0 });
      await resilie(duJour.id, { dateDemande: fr(b.jour), dateEffet: fr(b.jour) });
      for (const dateEffet of [fr(plusJours(b.jour, 5)), fr(b.jour), '01-01-2020']) {
        await b.refuse(() => corriger(duJour.id, corpsCorrection({ dateEffet })), 409, REFUS.pasEncorePassee(fr(b.jour)), `effet noté aujourd’hui, correction au ${dateEffet}`);
      }
      const futur = await contrat({ preavisMois: 0 });
      await resilie(futur.id, { dateDemande: fr(b.jour), dateEffet: fr(plusJours(b.jour, 20)) });
      for (const dateEffet of [fr(plusJours(b.jour, 20)), fr(plusJours(b.jour, 30)), fr(plusJours(b.jour, -1))]) {
        await b.refuse(() => corriger(futur.id, corpsCorrection({ dateEffet })), 409, REFUS.pasEncorePassee(fr(plusJours(b.jour, 20))), `effet futur, correction au ${dateEffet}`);
      }
      const passe = await contrat();
      await resilie(passe.id);
      for (const dateEffet of ['17-03-2025', '2025-03-17', '2025-03-17T08:00:00.000Z']) {
        await b.refuse(() => corriger(passe.id, corpsCorrection({ dateEffet })), 400, REFUS.memeDate, `même date (${dateEffet})`);
      }
    });

    // C5 : mêmes règles qu'à la saisie, appliquées à la réception, à la nature et aux options notées ; chaque borne admise juste
    // après son refus. Écarte : une correction qui contournerait le préavis (le 08-03-2025 au lieu du 09-03-2025, veille du même
    // jour un mois après la réception) ou le jour de réception d'un motif légal ; une date avant la veille du début ; une
    // rétractation à effet après sa réception, ou, reçue avant le début, ailleurs qu'à la veille du début ; une date après la fin
    // d'un engagement sans reconduction ; des règles jugées sur la date notée au lieu de la date corrigée ; « même date » jugé après
    // les règles (rétractation reçue avant le début : la seule date admise est la date notée).
    test('règles de date (C5) : préavis, réception d’un motif légal, veille du début, rétractation (après sa réception ; reçue avant le début), fin d’engagement sans reconduction — 400 au message de la saisie, puis la borne admise', async () => {
      const ordinaire = await contrat();
      await resilie(ordinaire.id);
      await b.refuse(() => corriger(ordinaire.id, corpsCorrection({ dateEffet: '08-03-2025' })), 400, REFUS.effetAvantPreavis('09-03-2025', 1), 'avant le préavis');
      assert.equal((await corrige(ordinaire.id, { dateEffet: '09-03-2025' })).resiliationEffetLe, minuit('2025-03-09'), 'au plus tôt exact');
      const faute = await contrat();
      await resilie(faute.id, { nature: 'FAUTE_PRESTATAIRE', dateEffet: '20-02-2025' });
      await b.refuse(() => corriger(faute.id, corpsCorrection({ dateEffet: '09-02-2025' })), 400, REFUS.effetAvantDemande('10-02-2025'), 'motif légal, veille de la réception');
      assert.equal((await corrige(faute.id, { dateEffet: '10-02-2025' })).resiliationEffetLe, minuit('2025-02-10'), 'motif légal, jour de la réception');
      const avantDebut = await contrat();
      await resilie(avantDebut.id, { nature: 'MOTIF_CONTRAT', dateDemande: '15-12-2024', dateEffet: '31-12-2024' });
      await b.refuse(() => corriger(avantDebut.id, corpsCorrection({ dateEffet: '30-12-2024' })), 400, REFUS.effetAvantDebut('31-12-2024'), 'avant la veille du début');
      assert.equal((await corrige(avantDebut.id, { dateEffet: '05-01-2025' })).resiliationEffetLe, minuit('2025-01-05'), 'après le début');
      const retractation = await contrat({ regimeConsommateur: true });
      await resilie(retractation.id, { nature: 'RETRACTATION', dateDemande: '05-01-2025', dateEffet: '03-01-2025' });
      await b.refuse(() => corriger(retractation.id, corpsCorrection({ dateEffet: '06-01-2025' })), 400, REFUS.retractationApresReception('05-01-2025'), 'rétractation, lendemain de sa réception');
      assert.equal((await corrige(retractation.id, { dateEffet: '05-01-2025' })).resiliationEffetLe, minuit('2025-01-05'), 'rétractation, jour de sa réception');
      const retractationAvant = await contrat({ regimeConsommateur: true });
      await resilie(retractationAvant.id, { nature: 'RETRACTATION', dateDemande: '15-12-2024', dateEffet: '31-12-2024' });
      for (const dateEffet of ['30-12-2024', '01-01-2025', '15-12-2024']) {
        await b.refuse(() => corriger(retractationAvant.id, corpsCorrection({ dateEffet })), 400, REFUS.retractationAvantDebut('31-12-2024'), `rétractation reçue avant le début, ${dateEffet}`);
      }
      await b.refuse(() => corriger(retractationAvant.id, corpsCorrection({ dateEffet: '31-12-2024' })), 400, REFUS.memeDate, 'rétractation reçue avant le début, même date : « même date » d’abord');
      const engagement = await contrat({ dureeEngagementMois: 12, reconductionTacite: false });
      await resilie(engagement.id);
      await b.refuse(() => corriger(engagement.id, corpsCorrection({ dateEffet: '01-01-2026' })), 400, REFUS.effetApresEngagement('31-12-2025'), 'après la fin d’un engagement sans reconduction');
      assert.equal((await corrige(engagement.id, { dateEffet: '31-12-2025' })).resiliationEffetLe, minuit('2025-12-31'), 'fin de l’engagement');
    });

    // ==================================================================================================================
    // Montants : la facturation suit la date corrigée (« la facturation suit la nouvelle date »).
    // ==================================================================================================================

    // M1 : mensuel, 100,00 € HT par mois ; effet noté le 17-03-2025, corrigé au 20-03-2025 : mars raccourci au 20 inclus,
    // arrondi(100 × 20 / 31) = 64,52 € HT, TVA 20 % 12,90 €, TTC 77,42 €. Écarte : 54,84 € (ancienne borne, 17 jours) ; 61,29 €
    // (date corrigée exclue, 19 jours) ; 67,74 € (lendemain inclus, 21 jours) ; 66,67 € (prorata sur 30 jours) ; 100,00 € (mois
    // entier) ; une facture créée à l'ancienne borne ou refusée.
    test('M1 : date d’effet corrigée du 17-03-2025 au 20-03-2025 — mars raccourci à 64,52 € HT (12,90 € de TVA, 77,42 € TTC) dans l’échéancier, l’aperçu et la facture', async () => {
      assert.equal(ht('100', '2025-03-01', '2025-03-20'), 6452n, 'témoin exact');
      for (const [lecture, montant] of [['ancienne borne', ht('100', '2025-03-01', '2025-03-17')], ['date corrigée exclue', ht('100', '2025-03-01', '2025-03-19')],
        ['lendemain inclus', ht('100', '2025-03-01', '2025-03-21')], ['prorata sur 30 jours', exact.arrondi(100n * 100n * 20n, 30n)], ['mois entier', 10000n]]) {
        assert.notEqual(montant, 6452n, `la lecture « ${lecture} » donnerait le même montant`);
      }
      const c = await contrat();
      await resilie(c.id);
      assert.deepEqual((await periodes(c.id)).at(-1), ['2025-03-01', '2025-03-17', 54.84], 'avant : mars au 17');
      await corrige(c.id);
      assert.deepEqual(await periodes(c.id), [['2025-01-01', '2025-01-31', 100], ['2025-02-01', '2025-02-28', 100], ['2025-03-01', '2025-03-20', 64.52]], 'échéancier');
      const apercu = await b.ok(b.apercu(c.id, '2025-03-01'));
      assert.deepEqual([apercu.periode.debut, apercu.periode.fin, apercu.totalHt, apercu.totalTva, apercu.totalTtc], ['2025-03-01', '2025-03-20', 64.52, 12.9, 77.42], 'aperçu');
      const f = await b.facturer(c.id, '2025-03-01');
      assert.deepEqual(choisir(await b.facture(f.id), ['totalHt', 'totalTva', 'totalTtc', 'periodeDebut', 'periodeFin']),
        { totalHt: '64.52', totalTva: '12.90', totalTtc: '77.42', periodeDebut: '2025-03-01', periodeFin: '2025-03-20' }, 'facture en base');
      assert.deepEqual((await b.echeancesDeFacture(f.id)).map((x) => [x.debut, x.fin, x.montantHt]), [['2025-03-01', '2025-03-20', '64.52']], 'échéance figée');
      assert.equal(centimes((await b.facture(f.id)).totalHt), ht('100', '2025-03-01', '2025-03-20'), 'au témoin');
    });

    // M2 et B4 : effet noté le 17-03-2025, corrigé au 10-04-2025 : mars redevient entier (100,00 €) et avril raccourci au 10 inclus,
    // arrondi(100 × 10 / 30) = 33,33 € ; la facturation automatique (état) liste ces périodes, plus mars au 17. Écarte : mars gardé à
    // 54,84 € ou avril absent (ancienne borne) ; 36,67 € (lendemain inclus) ; 30,00 € (date exclue) ; 32,26 € (avril sur 31 jours) ;
    // 100,00 € (avril entier) ; un état de la facturation automatique tiré de l'ancienne borne.
    test('M2 et B4 : date plus tardive (10-04-2025) — mars entier et avril raccourci à 33,33 € dans l’échéancier et l’état de la facturation automatique ; avertissement des jours dus', async () => {
      assert.equal(ht('100', '2025-04-01', '2025-04-10'), 3333n, 'témoin exact');
      for (const [lecture, montant] of [['lendemain inclus', ht('100', '2025-04-01', '2025-04-11')], ['date exclue', ht('100', '2025-04-01', '2025-04-09')],
        ['31 jours', exact.arrondi(100n * 100n * 10n, 31n)], ['avril entier', 10000n]]) {
        assert.notEqual(montant, 3333n, `la lecture « ${lecture} » donnerait le même montant`);
      }
      const c = await contrat();
      await resilie(c.id);
      const etat = async () => (await b.ok(b.appeler('get', '/contrats-recurrents/facturation-automatique'))).periodesSansFacture
        .filter((p) => p.contrat.id === c.id).map((p) => [p.periodeDebut, p.periodeFin, p.totalHt]);
      assert.deepEqual(await etat(), [['2025-01-01', '2025-01-31', 100], ['2025-02-01', '2025-02-28', 100], ['2025-03-01', '2025-03-17', 54.84]], 'état avant');
      const r = await corrige(c.id, { dateEffet: '10-04-2025' });
      assert.deepEqual(r.avertissements, [TEXTES.joursDus('18-03-2025', '10-04-2025')], 'avertissement B4');
      const attendu = [['2025-01-01', '2025-01-31', 100], ['2025-02-01', '2025-02-28', 100], ['2025-03-01', '2025-03-31', 100], ['2025-04-01', '2025-04-10', 33.33]];
      assert.deepEqual(await periodes(c.id), attendu, 'échéancier');
      assert.deepEqual(await etat(), attendu, 'état de la facturation automatique');
    });

    // M3 (demi-centime) : prix 100,01 € par mois, préavis nul ; effet noté le 17-02-2025 (60,72 €), corrigé au 14-02-2025 (date plus
    // précoce) : février au 14 inclus, 100,01 × 14 / 28 = 50,005 → 50,01 € (arrondi au demi supérieur, une seule fois). Écarte :
    // 50,00 € (troncature, ou arrondi au pair) ; 60,72 € (ancienne borne) ; 53,58 € (lendemain inclus).
    test('M3 : date plus précoce (14-02-2025) au demi-centime — février à 50,01 € (et non 50,00 €) dans l’échéancier, l’aperçu et la facture ; aucun avertissement', async () => {
      const temoin = exact.abonnement({ prix: '100.01', debut: '2025-02-01', fin: '2025-02-14' });
      assert.equal(temoin.ht, 5001n, 'témoin exact');
      assert.equal(exact.abonnement({ prix: '100.01', debut: '2025-02-01', fin: '2025-02-14' }, exact.tronque).ht, 5000n, 'troncature écartée');
      assert.equal(exact.abonnement({ prix: '100.01', debut: '2025-02-01', fin: '2025-02-14' }, exact.auPair).ht, 5000n, 'arrondi au pair écarté');
      assert.notEqual(ht('100.01', '2025-02-01', '2025-02-17'), 5001n);
      assert.notEqual(ht('100.01', '2025-02-01', '2025-02-15'), 5001n);
      const c = await contrat({ preavisMois: 0, lignes: [b.ligne({ prixUnitaireHt: '100.01' })] });
      await resilie(c.id, { dateEffet: '17-02-2025' });
      assert.deepEqual((await periodes(c.id)).at(-1), ['2025-02-01', '2025-02-17', 60.72], 'avant : février au 17');
      const r = await corrige(c.id, { dateEffet: '14-02-2025' });
      assert.deepEqual(r.avertissements, [], 'date plus précoce : aucun avertissement');
      assert.deepEqual(await periodes(c.id), [['2025-01-01', '2025-01-31', 100.01], ['2025-02-01', '2025-02-14', 50.01]], 'échéancier');
      const apercu = await b.ok(b.apercu(c.id, '2025-02-01'));
      assert.deepEqual([apercu.totalHt, apercu.totalTva, apercu.totalTtc], [50.01, 10, 60.01], 'aperçu');
      const f = await b.facturer(c.id, '2025-02-01');
      assert.deepEqual(choisir(await b.facture(f.id), ['totalHt', 'totalTva', 'totalTtc']), { totalHt: '50.01', totalTva: '10.00', totalTtc: '60.01' }, 'facture en base');
    });

    // M4 (facturation jusqu'au terme, N4, N5, N14) : contrat du 01-01-2024, engagement de 12 mois, reconduction tacite de 12 mois,
    // 100,00 € HT par mois (ligne 1), et une ligne de 10,00 € close le 30-09-2024 (ligne 2). Résiliation jusqu'au terme à effet du
    // 15-06-2024 (terme : 31-12-2024), corrigée au 20-01-2025 : le terme est recalculé, fin de la période reconduite qui contient la
    // date corrigée, 31-12-2025 ; janvier 2025 raccourci au 20 (ligne 1 seule) : 64,52 € ; engagement restant (option c1, après la
    // facture de janvier) : 100,00 − 64,52 + 11 × 100,00 = 1 135,48 €. Écarte : le terme gardé (31-12-2024 : la date corrigée le
    // suivrait) ; un terme d'une période de plus (31-12-2026 : 2 335,48 €) ; l'engagement restant de la date notée (650,00 € pour la
    // ligne 1 seule, 685,00 € avec la ligne 2) ; l'avertissement de la reconduction absent ; la ligne 2, close avant le nouveau terme,
    // non signalée (N5) ; le choix jusqu'au terme rejugé ou perdu (N14).
    test('M4 : facturation jusqu’au terme — terme recalculé au 31-12-2025 (période reconduite), avertissements (terme reconduit, jours dus, ligne close avant le terme), janvier 2025 à 64,52 €, engagement restant à 1 135,48 €', async () => {
      const ligne1 = `TEST Ligne terme ${b.suffixe()}`;
      const ligne2 = `TEST Ligne close ${b.suffixe()}`;
      const c = await contrat({ dateDebut: '01-01-2024', dureeEngagementMois: 12, reconductionTacite: true, lignes: [
        b.ligne({ designation: ligne1, dateDebut: '01-01-2024' }), b.ligne({ designation: ligne2, prixUnitaireHt: '10', dateDebut: '01-01-2024' }),
      ] });
      await b.ok(b.cloturerLigne(c.id, c.lignes[1].id, '30-09-2024'));
      const notee = await resilie(c.id, { dateDemande: '15-05-2024', dateEffet: '15-06-2024', jusquAuTerme: true });
      assert.equal(notee.resiliationTermeLe, minuit('2024-12-31'), 'terme noté : fin de l’engagement');
      const { res, nouvelles } = await ecriture(() => corriger(c.id, corpsCorrection({ dateEffet: '20-01-2025' })), 200, 'correction jusqu’au terme');
      assert.deepEqual(choisir(res.body, ['resiliationEffetLe', 'resiliationJusquAuTerme', 'resiliationTermeLe']),
        { resiliationEffetLe: minuit('2025-01-20'), resiliationJusquAuTerme: true, resiliationTermeLe: minuit('2025-12-31') }, 'réponse');
      assert.deepEqual(res.body.avertissements, [TEXTES.jusquAuTerme('31-12-2025', true), TEXTES.termeDeplace('31-12-2024', '31-12-2025'), TEXTES.joursDus('16-06-2024', '20-01-2025'), TEXTES.ligneClose(ligne2, '30-09-2024')], 'avertissements');
      const lu = await enBase(c.id);
      assert.deepEqual([lu.effet, lu.jusquAuTerme, lu.terme], ['2025-01-20', true, '2025-12-31'], 'en base');
      assert.deepEqual([choisir(nouvelles[0].avant, ['resiliationEffetLe', 'resiliationTermeLe']), choisir(nouvelles[0].apres, ['resiliationEffetLe', 'resiliationTermeLe'])],
        [{ resiliationEffetLe: minuit('2024-06-15'), resiliationTermeLe: minuit('2024-12-31') }, { resiliationEffetLe: minuit('2025-01-20'), resiliationTermeLe: minuit('2025-12-31') }], 'journal : date et terme');
      assert.deepEqual((await periodes(c.id)).at(-1), ['2025-01-01', '2025-01-20', 64.52], 'janvier 2025 raccourci');
      const janvier = await b.facturer(c.id, '2025-01-01');
      assert.equal((await b.facture(janvier.id)).totalHt, '64.52');
      const a = await apercuEngagement(c.id);
      assert.equal(centimes(a.totalHt), (10000n - 6452n) + 11n * 10000n, 'engagement restant : 1 135,48 €');
      assert.equal(a.totalHt, 1135.48);
    });

    // N10 (« Non, prix gelé à la résiliation ») : abonnement à 2,5 % d'augmentation annuelle, ligne de 100,00 € HT par mois depuis le
    // 01-01-(A − 1), vieilli (créé le 01-06-(A − 1)) : l'augmentation du 01-01-A est due avant la résiliation (102,50 €). Effet noté
    // le 17-03-(A − 1), corrigé au 20-01-A : janvier A au prix gelé, arrondi(100 × 20 / 31) = 64,52 €. Écarte : l'augmentation
    // appliquée aux jours redevenus dus, arrondi(102,50 × 20 / 31) = 66,13 € ; une augmentation de nouveau due après la correction.
    // A est l'année du jour civil de la société (A(), plus haut) : le code ne rend due que l'augmentation à la date d'effet de l'année
    // du jour (augmentationsDues, augmentationsPose.ts). Écrit avec des années fixes (2025 et 2026), le test échouait depuis le
    // 01-01-2027, l'augmentation de 2026, jamais posée, n'y étant plus due (audit des montants de #1159). L'effet noté, en A − 1, est
    // toujours passé (B1) ; la date corrigée, le 20-01-A, est encore à venir du 01-01-A au 19-01-A (B1 : la date corrigée peut être
    // future) et passée ensuite : le scénario tient dans les deux cas.
    test('N10, prix gelé : date corrigée au 20-01 de l’année du jour, au-delà de la date d’augmentation du 01-01 — janvier de cette année à 64,52 € au prix gelé, et non 66,13 € ; aucune augmentation due', async () => {
      const annee = A();
      const janvier = `${annee}-01-01`;
      const vieilli = `${annee - 1}-06-01 10:00:00`;
      assert.equal(ht('100', janvier, `${annee}-01-20`), 6452n);
      assert.equal(ht('102.50', janvier, `${annee}-01-20`), 6613n, 'lecture écartée : prix augmenté');
      const c = await contrat({ tauxAugmentation: '2,5', dateDebut: `01-01-${annee - 1}`, lignes: [b.ligne({ designation: `TEST Ligne K-3a-4 ${b.suffixe()}`, dateDebut: `01-01-${annee - 1}` })] });
      await sousReplica([
        ['UPDATE "ContratRecurrent" SET "createdAt" = $2::timestamp WHERE "id" = $1', [c.id, vieilli]],
        ['UPDATE "ContratRecurrentLigne" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [c.id, vieilli]],
        ['UPDATE "JournalSaisieChantier" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [c.id, vieilli]],
      ]);
      const ligneId = c.lignes[0].id;
      let e = await b.echeancier(c.id);
      assert.deepEqual([e.augmentation.dues, e.periodes.find((p) => p.debut === janvier).totalHt], [[{ ligneId, dateEffet: janvier }], 102.5], 'avant la résiliation : augmentation due');
      await resilie(c.id, { dateDemande: `10-02-${annee - 1}`, dateEffet: `17-03-${annee - 1}` });
      await corrige(c.id, { dateEffet: `20-01-${annee}` });
      e = await b.echeancier(c.id);
      assert.deepEqual(e.augmentation.dues, [], 'aucune augmentation due');
      assert.equal(e.periodes.at(-1).debut, janvier);
      assert.deepEqual([e.periodes.at(-1).fin, e.periodes.at(-1).totalHt, e.periodes.at(-1).lignes.map((l) => l.montantHt)], [`${annee}-01-20`, 64.52, [64.52]], `janvier ${annee} au prix gelé`);
      assert.deepEqual((await b.ok(b.apercu(c.id, janvier))).totalHt, 64.52, `aperçu de janvier ${annee} au prix gelé`);
    });

    // ==================================================================================================================
    // Concordance des factures d'échéance (B3, C4).
    // ==================================================================================================================

    // Mars raccourci au 17 facturé (54,84 €). Écarte : une correction qui ferait mentir une facture d'échéance (brouillon ou émise),
    // pour une date plus tardive (échéancier à la date corrigée : 64,52 €) comme plus précoce (échéance qui finit après : échéancier
    // sans résiliation, 100,00 €) ; un refus qui demeurerait après l'avoir total ou l'abandon ; une règle de date jugée après la
    // concordance ; un texte sans la consigne.
    test('concordance : mars raccourci facturé (brouillon, puis émis) — date plus tardive comme plus précoce refusées (409, ligne et période citées) ; règle de date d’abord (400) ; admise après l’avoir total, ou après l’abandon du brouillon', async () => {
      const designation = `TEST Ligne concordance ${b.suffixe()}`;
      const c = await contrat({ designation });
      await resilie(c.id);
      const mars = await factureEcheance(c.id, '2025-03-01');
      assert.equal((await b.facture(mars.id)).totalHt, '54.84');
      await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet: '08-03-2025' })), 400, REFUS.effetAvantPreavis('09-03-2025', 1), 'règle de date avant la concordance');
      for (const dateEffet of ['20-03-2025', '10-03-2025']) {
        await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet })), 409, REFUS.concordance(designation, '01-03-2025'), `brouillon, correction au ${dateEffet}`);
      }
      await b.emise(mars.id);
      for (const dateEffet of ['20-03-2025', '10-03-2025']) {
        await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet })), 409, REFUS.concordance(designation, '01-03-2025'), `émise, correction au ${dateEffet}`);
      }
      await b.ok(b.avoirTotal(mars.id));
      await corrige(c.id);
      assert.deepEqual((await periodes(c.id)).at(-1), ['2025-03-01', '2025-03-20', 64.52], 'après l’avoir total : mars au 20');
      const nouvelle = await b.facturer(c.id, '2025-03-01');
      assert.equal((await b.facture(nouvelle.id)).totalHt, '64.52', 'refacturée à la date corrigée');
      const designation2 = `TEST Ligne abandon ${b.suffixe()}`;
      const c2 = await contrat({ designation: designation2 });
      await resilie(c2.id);
      const brouillon = await factureEcheance(c2.id, '2025-03-01');
      await b.refuse(() => corriger(c2.id, corpsCorrection({ dateEffet: '10-03-2025' })), 409, REFUS.concordance(designation2, '01-03-2025'), 'brouillon');
      await abandonner(brouillon.id);
      assert.equal((await corrige(c2.id, { dateEffet: '10-03-2025' })).resiliationEffetLe, minuit('2025-03-10'), 'après l’abandon');
    });

    // Périodes facturées en entier avant la résiliation : elles concordent avec l'échéancier sans résiliation et sont seulement
    // signalées (C4, même règle que la saisie). Écarte : un refus de concordance pour une période entière qui couvre la date corrigée ;
    // l'avertissement des périodes au-delà absent, au singulier pour deux, ou daté de la date notée ; une période qui finit à la date
    // corrigée signalée au-delà.
    test('périodes facturées en entier : date plus tardive dans mars émis (avertissement d’une période au-delà, à partir de la date corrigée), puis fin de mars (plus rien au-delà) ; date plus précoce dans février (deux périodes au-delà)', async () => {
      const c = await contrat();
      const mars = await factureEcheance(c.id, '2025-03-01', { emise: true });
      const notee = await resilie(c.id);
      assert.deepEqual(notee.avertissements, [TEXTES.unePeriode('17-03-2025')], 'saisie : mars au-delà');
      const r1 = await corrige(c.id, { dateEffet: '20-03-2025' });
      assert.deepEqual(r1.avertissements, [TEXTES.unePeriode('20-03-2025'), TEXTES.joursDus('18-03-2025', '20-03-2025')], 'mars au-delà du 20');
      assert.deepEqual((await b.echeancier(c.id)).periodesFactureesAuDelaResiliation.map((p) => [p.periodeDebut, p.factures.map((f) => f.id)]), [['2025-03-01', [mars.id]]], 'mars listée');
      const r2 = await corrige(c.id, { dateEffet: '31-03-2025' });
      assert.deepEqual(r2.avertissements, [TEXTES.joursDus('21-03-2025', '31-03-2025')], 'fin de mars : plus rien au-delà');
      assert.deepEqual((await b.echeancier(c.id)).periodesFactureesAuDelaResiliation, [], 'plus aucune période au-delà');
      const d = await contrat({ preavisMois: 0 });
      const fevrier = await factureEcheance(d.id, '2025-02-01', { emise: true });
      const marsD = await factureEcheance(d.id, '2025-03-01', { emise: true });
      await resilie(d.id, { dateEffet: '31-03-2025' });
      const r3 = await corrige(d.id, { dateEffet: '20-02-2025' });
      assert.deepEqual(r3.avertissements, [TEXTES.periodes(2, '20-02-2025')], 'date plus précoce : deux périodes au-delà');
      assert.deepEqual((await b.echeancier(d.id)).periodesFactureesAuDelaResiliation.map((p) => [p.periodeDebut, p.factures.map((f) => f.id)]),
        [['2025-02-01', [fevrier.id]], ['2025-03-01', [marsD.id]]], 'février et mars listées');
    });

    // Échéance qui finit après la date corrigée : comparée à l'échéancier sans résiliation, qui ne se calcule pas pour une ligne
    // close le 31-12-9999 (422) ; une date corrigée après la fin de l'échéance ne l'exige pas. Écarte : une erreur 500 ; un
    // échéancier sans résiliation calculé sans échéance qui finit après.
    test('échéancier hors limites : février facturé, ligne close le 31-12-9999 — correction au 20-02-2025 : 422 ; au 01-03-2025 : admise', async () => {
      const c = await contrat({ preavisMois: 0 });
      await b.ok(b.cloturerLigne(c.id, c.lignes[0].id, '31-12-9999'));
      // Résiliation d'abord : sans elle, l'échéancier (aperçu compris) est lui-même trop long.
      await resilie(c.id);
      await factureEcheance(c.id, '2025-02-01', { emise: true });
      await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet: '20-02-2025' })), 422, REFUS.tropLong, 'échéance qui finit après la date corrigée');
      assert.equal((await corrige(c.id, { dateEffet: '01-03-2025' })).resiliationEffetLe, minuit('2025-03-01'), 'admise');
    });

    // Audit des montants de #1023 (ajout) : facturation jusqu'au terme et échéance figée qui dépasse le terme. Contrat du
    // 15-01-2024, engagement de 12 mois (fin le 14-01-2025), reconduction tacite de 12 mois, 100,00 € HT par mois ; janvier 2025
    // facturé en entier et émis avant la résiliation ; résiliation jusqu'au terme à effet du 30-11-2024 (terme : 14-01-2025),
    // corrigée au 15-12-2024 (même terme). B3 : l'échéance de janvier finit après la date corrigée, elle se compare à l'échéancier
    // sans résiliation (100,00 €) et concorde : la correction est admise, et la part qui suit le terme reste à créditer. Puis
    // décembre raccourci au 15 : arrondi(100 × 15 / 31) = 48,39 € ; engagement restant : 100,00 − 48,39 = 51,61 € (janvier,
    // facturé en entier, n'y entre pas) ; avoir de janvier : 100,00 − arrondi(100 × 14 / 31) = 100,00 − 45,16 = 54,84 € HT.
    // Écarte : l'échéance comparée à l'échéancier au terme (janvier au 14 : 45,16 €, refus 409 à tort) ; un engagement restant qui
    // compterait encore janvier (96,77 €) ; un avoir calculé à l'ancienne date ou à la date corrigée au lieu du terme.
    test('audit : jusqu’au terme, échéance qui dépasse le terme — correction admise (échéancier sans résiliation, et non au terme), décembre à 48,39 €, engagement restant à 51,61 €, avoir de janvier à 54,84 € HT', async () => {
      assert.equal(ht('100', '2024-12-01', '2024-12-15'), 4839n, 'témoin : décembre au 15');
      assert.equal(ht('100', '2025-01-01', '2025-01-14'), 4516n, 'témoin : janvier au terme (lecture écartée pour la concordance)');
      const designation = `TEST Ligne audit terme ${b.suffixe()}`;
      const c = await contrat({ dateDebut: '15-01-2024', dureeEngagementMois: 12, reconductionTacite: true, lignes: [b.ligne({ designation, dateDebut: '15-01-2024' })] });
      const janvier = await factureEcheance(c.id, '2025-01-01', { emise: true });
      assert.equal((await b.facture(janvier.id)).totalHt, '100.00', 'janvier 2025 facturé en entier');
      const notee = await resilie(c.id, { dateDemande: '15-10-2024', dateEffet: '30-11-2024', jusquAuTerme: true });
      assert.equal(notee.resiliationTermeLe, minuit('2025-01-14'), 'terme noté : fin de l’engagement');
      const r = await corrige(c.id, { dateEffet: '15-12-2024' });
      assert.deepEqual([r.resiliationEffetLe, r.resiliationTermeLe], [minuit('2024-12-15'), minuit('2025-01-14')], 'correction admise, terme inchangé');
      assert.equal(r.avertissements[0], 'Une période est déjà facturée au-delà du terme de l’engagement (14-01-2025) ou en brouillon au-delà de la date d’effet : à partir du 15-12-2024, créditez la part qui suit le terme depuis la fiche du contrat (« Créditer la part après la date d’effet ») ; un brouillon s’abandonne avant la facture de l’engagement restant.', 'janvier au-delà du terme');
      assert.equal(r.avertissements[1], TEXTES.jusquAuTerme('14-01-2025', false));
      assert.ok(r.avertissements[2]?.startsWith('Les jours du 01-12-2024 au 15-12-2024 '), JSON.stringify(r.avertissements));
      const decembre = await factureEcheance(c.id, '2024-12-01', { emise: true });
      assert.equal((await b.facture(decembre.id)).totalHt, '48.39', 'décembre raccourci à la date corrigée');
      const a = await apercuEngagement(c.id);
      assert.equal(centimes(a.totalHt), 10000n - 4839n, 'engagement restant : 51,61 €');
      const { avoir } = await avoirResiliation(janvier.id);
      assert.equal(centimes(avoir.totalHt), 10000n - 4516n, 'avoir de janvier : part après le terme, 54,84 € HT');
    });


    // ==================================================================================================================
    // Refus après un crédit ou une facture de l'engagement restant (B2, C3 : refus provisoire, choix par défaut à confirmer ;
    // carte posée à Nelson le 23-12-2026, sans réponse).
    // ==================================================================================================================

    // Mars facturé en entier et émis, effet le 17-03-2025, part après la date d'effet créditée par l'avoir de résiliation. Puis
    // facture annuelle à 0,00 € (prix de période saisi nul), notée créditée sans avoir. Écarte : une correction qui ferait mentir
    // l'avoir de résiliation (son montant suit la date notée) ; le numéro d'un avoir hors du périmètre montré à l'assistante ; une
    // règle de date ou « même date » jugées après le crédit ; une garde en base absente (correction SQL complète admise).
    test('après un crédit : 409 « créditée par l’avoir n° … » (administration), « par un avoir » (assistante, hors de son poste), « notée créditée » sans avoir ; règles de date et même date d’abord (400) ; garde en base', async () => {
      const c = await contrat();
      const mars = await factureEcheance(c.id, '2025-03-01', { emise: true });
      await resilie(c.id);
      const { avoir } = await avoirResiliation(mars.id);
      assert.ok(avoir?.numero, 'avoir numéroté');
      for (const code of ['SA', 'AD']) await b.refuse(() => corriger(c.id, corpsCorrection(), b.par(code)), 409, REFUS.creditAvoir(avoir.numero), `${code} : avoir lisible`);
      for (const code of ASSISTANTES) await b.refuse(() => corriger(c.id, corpsCorrection(), b.par(code)), 409, REFUS.creditUnAvoir, `${code} : avoir hors de son poste`);
      await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet: '08-03-2025' })), 400, REFUS.effetAvantPreavis('09-03-2025', 1), 'règle de date d’abord');
      await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet: '17-03-2025' })), 400, REFUS.memeDate, 'même date d’abord');
      const erreur = await b.essaiSql([[`UPDATE "ContratRecurrent" SET "resiliationEffetLe" = '2025-03-20', "resiliationCorrigeeLe" = "resiliationNoteeLe" + interval '1 hour',
        "resiliationCorrigeeParId" = $2 WHERE "id" = $1`, [c.id, b.secours.id]]]);
      assert.deepEqual([erreur?.code, erreur?.message], ['23514', REFUS.baseCreditee], `garde en base : ${JSON.stringify(erreur)}`);
      const nul = await contrat({ periodiciteFacturationMois: 12, tauxRemise: '5', lignes: [b.ligne({ designation: `TEST Prix saisi nul ${b.suffixe()}`, prixUnitaireHt: '58.71', prixPeriodeHt: '0' })] });
      const annuelle = await factureEcheance(nul.id, '2025-01-01', { emise: true });
      assert.equal((await b.facture(annuelle.id)).totalHt, '0.00');
      await resilie(nul.id, { dateDemande: '31-05-2025', dateEffet: '30-06-2025' });
      assert.equal((await avoirResiliation(annuelle.id)).sansAvoir, true, 'notée créditée sans avoir');
      await b.refuse(() => corriger(nul.id, corpsCorrection({ dateEffet: '01-07-2025' })), 409, REFUS.creditSansAvoir, 'crédit sans avoir');
    });

    // Contrat du 01-01-2024, engagement de 12 mois reconduit tacitement, résilié jusqu'au terme à effet du 30-06-2024 (terme :
    // 31-12-2024), juin facturé en entier. Écarte : une correction après la facture de l'engagement restant, brouillon, émise ou
    // annulée par un avoir (son montant suit la date notée) ; le numéro montré pour un brouillon ou hors du périmètre ; une facture
    // abandonnée qui bloquerait encore ; le refus du terme ou une règle de date rendus dans le mauvais ordre ; une garde en base
    // absente ; une ligne close entre la date corrigée et le terme non signalée (borne des lignes prise à la date corrigée).
    test('après une facture de l’engagement restant : brouillon « une facture », émise « la facture n° … » (« une facture » pour l’assistante), annulée par un avoir toujours refusée ; règle de date d’abord, terme ensuite ; garde en base ; abandonnée : correction admise', async () => {
      const contratTerme = async () => {
        const c = await contrat({ dateDebut: '01-01-2024', dureeEngagementMois: 12, reconductionTacite: true, lignes: [b.ligne({ designation: `TEST Ligne engagement ${b.suffixe()}`, dateDebut: '01-01-2024' })] });
        await resilie(c.id, { dateDemande: '15-05-2024', dateEffet: '30-06-2024', jusquAuTerme: true });
        await factureEcheance(c.id, '2024-06-01', { emise: true });
        return c;
      };
      const c = await contratTerme();
      const engagement = await facturerEngagement(c.id);
      assert.equal(engagement.totalHt, 600, 'engagement restant : juillet à décembre');
      await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet: '31-07-2024' })), 409, REFUS.engagementUneFacture, 'brouillon');
      await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet: '13-06-2024' })), 400, REFUS.effetAvantPreavis('14-06-2024', 1), 'règle de date d’abord');
      await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet: '31-12-2024' })), 409, REFUS.engagementUneFacture, 'facture de l’engagement avant le terme égal');
      const erreur = await b.essaiSql([[`UPDATE "ContratRecurrent" SET "resiliationEffetLe" = '2024-07-31', "resiliationCorrigeeLe" = "resiliationNoteeLe" + interval '1 hour',
        "resiliationCorrigeeParId" = $2 WHERE "id" = $1`, [c.id, b.secours.id]]]);
      assert.deepEqual([erreur?.code, erreur?.message], ['23514', REFUS.baseEngagement], `garde en base : ${JSON.stringify(erreur)}`);
      await b.emise(engagement.id);
      const numero = (await b.facture(engagement.id)).numero;
      assert.ok(numero, 'facture numérotée');
      for (const code of ['SA', 'DIR']) await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet: '31-07-2024' }), b.par(code)), 409, REFUS.engagementFacture(numero), `${code} : émise`);
      await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet: '31-07-2024' }), b.par('AT')), 409, REFUS.engagementUneFacture, 'AT : hors de son poste');
      await b.ok(b.avoirTotal(engagement.id));
      await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet: '31-07-2024' })), 409, REFUS.engagementFacture(numero), 'annulée par un avoir');
      // Témoin, avec une seconde ligne close le 30-09-2024 : après la date corrigée (31-07-2024) mais avant le terme, elle est
      // signalée (N5 : la borne est le terme avec la facturation jusqu'au terme, et non la date corrigée).
      const close = `TEST Ligne close avant le terme ${b.suffixe()}`;
      const temoin = await contrat({ dateDebut: '01-01-2024', dureeEngagementMois: 12, reconductionTacite: true, lignes: [
        b.ligne({ designation: `TEST Ligne témoin ${b.suffixe()}`, dateDebut: '01-01-2024' }), b.ligne({ designation: close, prixUnitaireHt: '10', dateDebut: '01-01-2024' }),
      ] });
      await b.ok(b.cloturerLigne(temoin.id, temoin.lignes[1].id, '30-09-2024'));
      await resilie(temoin.id, { dateDemande: '15-05-2024', dateEffet: '30-06-2024', jusquAuTerme: true });
      await factureEcheance(temoin.id, '2024-06-01', { emise: true });
      const abandonnee = await facturerEngagement(temoin.id);
      await abandonner(abandonnee.id);
      const r = await corrige(temoin.id, { dateEffet: '31-07-2024' });
      assert.deepEqual([r.resiliationEffetLe, r.resiliationTermeLe], [minuit('2024-07-31'), minuit('2024-12-31')], 'abandonnée : correction admise, terme inchangé');
      assert.deepEqual(r.avertissements, [TEXTES.jusquAuTerme('31-12-2024', false), TEXTES.joursDus('01-07-2024', '31-07-2024'), TEXTES.ligneClose(close, '30-09-2024')], 'avertissements');
    });

    // N4 : refus du terme propres à la correction. Écarte : une date corrigée égale au terme (fin de l'engagement, ou fin d'une
    // période reconduite) admise ; le texte de la saisie (« Notez la résiliation sans… », « Renseignez-la… ») ; la concordance jugée
    // avant le terme ; une durée de reconduction manquante qui bloquerait une date dans l'engagement ; l'avertissement de la ligne
    // d'article absent à la correction (N8).
    test('terme : date corrigée égale au terme (31-12-2024, 31-12-2025) : 400, avant la concordance ; durée de reconduction vide : 409 pour une date dans une période reconduite, admise dans l’engagement avec l’avertissement de la ligne d’article', async () => {
      const designation = `TEST Ligne terme égal ${b.suffixe()}`;
      const c = await contrat({ dateDebut: '01-01-2024', dureeEngagementMois: 12, reconductionTacite: true, lignes: [b.ligne({ designation, dateDebut: '01-01-2024' })] });
      await resilie(c.id, { dateDemande: '15-05-2024', dateEffet: '15-06-2024', jusquAuTerme: true });
      for (const terme of ['31-12-2024', '31-12-2025']) {
        await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet: terme })), 400, REFUS.termeEgal(terme), `date corrigée = terme ${terme}`);
      }
      await factureEcheance(c.id, '2024-06-01');
      await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet: '31-12-2024' })), 400, REFUS.termeEgal('31-12-2024'), 'terme avant la concordance');
      await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet: '20-06-2024' })), 409, REFUS.concordance(designation, '01-06-2024'), 'concordance');
      const vide = await contrat({ dateDebut: '01-01-2024', dureeEngagementMois: 12, reconductionTacite: true, lignes: [
        b.ligne({ designation: `TEST Prestation ${b.suffixe()}`, dateDebut: '01-01-2024' }), b.ligne({ designation: `TEST Article ${b.suffixe()}`, nature: 'ARTICLE', dateDebut: '01-01-2024' }),
      ] });
      await resilie(vide.id, { dateDemande: '15-05-2024', dateEffet: '15-06-2024', jusquAuTerme: true });
      await sousReplica([['UPDATE "ContratRecurrent" SET "dureeReconductionMois" = NULL WHERE "id" = $1', [vide.id]]]);
      await b.refuse(() => corriger(vide.id, corpsCorrection({ dateEffet: '20-01-2025' })), 409, REFUS.dureeReconduction, 'durée de reconduction vide, période reconduite');
      const r = await corrige(vide.id, { dateEffet: '20-07-2024' });
      assert.deepEqual([r.resiliationEffetLe, r.resiliationTermeLe], [minuit('2024-07-20'), minuit('2024-12-31')], 'dans l’engagement : admise, terme inchangé');
      assert.deepEqual(r.avertissements, [TEXTES.jusquAuTerme('31-12-2024', false), TEXTES.article, TEXTES.joursDus('16-06-2024', '20-07-2024')], 'avertissements');
    });

    // ==================================================================================================================
    // Avertissements (N5, N8, N9).
    // ==================================================================================================================

    // N5 : ligne close à l'ancienne date ou entre les deux dates, sans facturation jusqu'au terme. Écarte : une ligne close avant les
    // deux dates, ou le jour de la date corrigée, signalée ; une ligne close à l'ancienne date ou entre les deux non signalée ; un
    // avertissement pour une date plus précoce (la borne est la date corrigée).
    test('N5 : lignes closes le 10-03, le 17-03 (date notée), le 25-03 et le 31-03-2025 ; correction au 31-03-2025 : celles du 17-03 et du 25-03 signalées, dans l’ordre des lignes ; puis au 09-03-2025 : aucune', async () => {
      const noms = ['ouverte', 'close à la date notée', 'close entre les dates', 'close avant', 'close à la date corrigée'].map((n) => `TEST Ligne ${n} ${b.suffixe()}`);
      const c = await contrat({ lignes: noms.map((designation) => b.ligne({ designation })) });
      for (const [i, fin] of [[1, '17-03-2025'], [2, '25-03-2025'], [3, '10-03-2025'], [4, '31-03-2025']]) await b.ok(b.cloturerLigne(c.id, c.lignes[i].id, fin));
      await resilie(c.id);
      const r = await corrige(c.id, { dateEffet: '31-03-2025' });
      assert.deepEqual(r.avertissements, [TEXTES.joursDus('18-03-2025', '31-03-2025'), TEXTES.ligneClose(noms[1], '17-03-2025'), TEXTES.ligneClose(noms[2], '25-03-2025')]);
      assert.deepEqual((await corrige(c.id, { dateEffet: '09-03-2025' })).avertissements, [], 'date plus précoce : aucun avertissement');
    });

    // N8 (cadrage, périmètre 1 : « les mêmes avertissements qu'à la saisie, calculés à la nouvelle date (périodes facturées au-delà,
    // terme, contrat de maintenance rattaché, etc.) » ; N8 : « périodes facturées au-delà, terme, articles, maintenance »). Écarte :
    // une correction qui tairait le contrat de maintenance rattaché, que la saisie signale.
    test('N8 : un contrat de maintenance actif rattaché est signalé à la correction comme à la saisie', async () => {
      const c = await contrat();
      const titre = `TEST Maintenance K-3a-4 ${b.suffixe()}`;
      const maintenance = await b.ok(b.appeler('post', '/contrats-maintenance', { clientId: c.clientId, titre, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-03-2099' }), 201);
      await b.ok(b.appeler('post', `/contrats-recurrents/${c.id}/rattachement`, { contratMaintenanceId: maintenance.id, motif: 'TEST rattachement K-3a-4' }));
      const notee = await resilie(c.id);
      assert.deepEqual(notee.avertissements, [TEXTES.maintenance(titre)], 'saisie');
      const r = await corrige(c.id);
      assert.equal(r.avertissements.length, 2, `correction : ${JSON.stringify(r.avertissements)}`);
      assert.ok(r.avertissements.includes(TEXTES.maintenance(titre)), 'correction : contrat de maintenance signalé');
      assert.ok(r.avertissements.includes(TEXTES.joursDus('18-03-2025', '20-03-2025')), 'correction : jours dus');
    });

    // N9 : abonnement d'un consommateur, engagement de 12 mois du 01-01-2025 reconduit tacitement (reconduction le 01-01-2026),
    // résilié à effet du 17-03-2025 : aucune alerte ; corrigé au 15-02-2026 : la reconduction du 01-01-2026 est atteinte, sans
    // information notée. Écarte : des reconductions lues sur la date notée (aucune alerte) ; une alerte pour la reconduction du
    // 01-01-2027, après la date corrigée.
    test('N9 : date corrigée au-delà d’une reconduction (15-02-2026) — le contrat revient dans les alertes des reconductions (01-01-2026, aucune information notée)', async () => {
      const c = await contrat({ dureeEngagementMois: 12, reconductionTacite: true, regimeConsommateur: true });
      await resilie(c.id);
      const alertes = async () => (await b.ok(b.appeler('get', '/contrats-recurrents/reconductions'))).alertes.filter((a) => a.contratId === c.id).map((a) => [a.dateReconduction, a.message]);
      assert.deepEqual(await alertes(), [], 'avant : résilié avant la reconduction');
      await corrige(c.id, { dateEffet: '15-02-2026' });
      assert.deepEqual(await alertes(), [['2026-01-01', TEXTES.alerteInformation('01-01-2026')]], 'après : reconduction du 01-01-2026 à informer');
    });

    // ==================================================================================================================
    // Corrections successives (C2), annulation après une correction vers une date future (B1).
    // ==================================================================================================================

    // Écarte : une seconde correction refusée ; un horodatage ou un auteur qui garderait la première correction ; une entrée de
    // journal qui manquerait ; un motif de 3 ou de 500 caractères refusé ; une seconde correction admise alors que la date corrigée
    // n'est pas encore passée (B1) ; une annulation refusée après une correction vers une date future ; des colonnes de correction
    // laissées par l'annulation ; une correction après l'annulation ; une résiliation notée de nouveau qui garderait la correction.
    test('corrections successives (horodatage croissant, dernier auteur, une entrée chacune), puis vers une date future : refus « pas encore passée », annulation admise qui vide les colonnes de la correction ; nouvelle résiliation sans correction, corrigeable', async () => {
      const c = await contrat();
      await resilie(c.id);
      await corrige(c.id, { dateEffet: '31-03-2025', motif: 'abc' });
      const premiere = await enBase(c.id);
      const r2 = await corrige(c.id, { dateEffet: '10-04-2025', motif: 'y'.repeat(500) }, b.par('AT'));
      const seconde = await enBase(c.id);
      assert.deepEqual([seconde.effet, seconde.corrigeeParId], ['2025-04-10', b.comptes.AT.id], 'dernière correction');
      assert.ok(seconde.corrigeeLe > premiere.corrigeeLe, 'horodatage croissant');
      assert.deepEqual(r2.avertissements, [TEXTES.joursDus('01-04-2025', '10-04-2025')], 'jours dus depuis la dernière date');
      const corrections = (await journal(c.id)).filter((e) => e.action === 'CORRECTION_RESILIATION');
      assert.deepEqual(corrections.map((e) => [e.avant.resiliationEffetLe, e.apres.resiliationEffetLe, e.motif, e.auteurId]), [
        [minuit('2025-03-17'), minuit('2025-03-31'), 'abc', b.secours.id], [minuit('2025-03-31'), minuit('2025-04-10'), 'y'.repeat(500), b.comptes.AT.id],
      ], 'une entrée par correction');
      const futur = plusJours(b.jour, 30);
      await corrige(c.id, { dateEffet: fr(futur) });
      await b.refuse(() => corriger(c.id, corpsCorrection({ dateEffet: '20-03-2025' })), 409, REFUS.pasEncorePassee(fr(futur)), 'date corrigée future : pas encore passée');
      const { res, nouvelles } = await ecriture(() => annuler(c.id), 200, 'annulation après une correction future');
      assert.deepEqual(choisir(res.body, [...RESIL, ...CORRECTION, 'resiliationTermeLe']), Object.fromEntries([...RESIL, ...CORRECTION, 'resiliationTermeLe'].map((k) => [k, null])), 'réponse : tout vidé');
      const lu = await enBase(c.id);
      assert.deepEqual([lu.effet, lu.corrigeeLe, lu.corrigeeParId, lu.noteeLe, lu.jusquAuTerme], [null, null, null, null, false], 'en base : tout vidé');
      assert.equal(nouvelles.length, 1);
      assert.deepEqual([nouvelles[0].action, nouvelles[0].avant.resiliationCorrigeeParId, nouvelles[0].apres.resiliationCorrigeeLe, nouvelles[0].apres.resiliationCorrigeeParId],
        ['ANNULATION_RESILIATION', b.secours.id, null, null], 'journal de l’annulation');
      await b.refuse(() => corriger(c.id, corpsCorrection()), 409, REFUS.aucuneResiliation, 'après l’annulation');
      const renotee = await resilie(c.id);
      assert.deepEqual(choisir(renotee, CORRECTION), { resiliationCorrigeeLe: null, resiliationCorrigeeParId: null }, 'nouvelle résiliation sans correction');
      assert.equal((await corrige(c.id)).resiliationEffetLe, minuit('2025-03-20'), 'nouvelle résiliation corrigeable');
    });

    // ==================================================================================================================
    // Base : garde garder_resiliation_contrat_recurrent et CHECK de la correction (N13), en SQL direct, transaction annulée.
    // ==================================================================================================================

    // Sur un contrat résilié puis corrigé par l'API. Écarte : une date d'effet ou un terme modifiés sans correction ; un horodatage
    // qui recule ou reste égal ; une correction effacée ou un auteur changé seul ; une autre colonne de la résiliation changée avec
    // une correction ; une résiliation nouvelle portant une correction ; une garde qui empêcherait une correction complète, un
    // horodatage qui avance seul ou l'annulation.
    test('base, garde : date ou terme sans correction, horodatage égal ou qui recule, correction effacée, auteur seul, chacune des sept autres colonnes avec une correction, résiliation nouvelle avec une correction — refusés (message exact) ; correction complète, horodatage qui avance, annulation complète — admis', async () => {
      const c = await contrat();
      await resilie(c.id);
      await corrige(c.id);
      const AD = b.comptes.AD.id;
      const essai = (id, ensemble) => b.essaiSql([[`UPDATE "ContratRecurrent" SET ${ensemble} WHERE "id" = $1`, [id]]]);
      const correction = `"resiliationEffetLe" = '2025-03-25', "resiliationCorrigeeLe" = "resiliationCorrigeeLe" + interval '1 hour', "resiliationCorrigeeParId" = '${AD}'`;
      for (const ensemble of [
        `"resiliationEffetLe" = '2025-03-25'`,
        `"resiliationTermeLe" = '2025-12-31'`,
        `"resiliationEffetLe" = '2025-03-25', "resiliationCorrigeeLe" = "resiliationCorrigeeLe", "resiliationCorrigeeParId" = '${AD}'`,
        `"resiliationEffetLe" = '2025-03-25', "resiliationCorrigeeLe" = "resiliationCorrigeeLe" - interval '1 millisecond', "resiliationCorrigeeParId" = '${AD}'`,
        '"resiliationCorrigeeLe" = NULL, "resiliationCorrigeeParId" = NULL',
        `"resiliationCorrigeeParId" = '${AD}'`,
        `"resiliationDemandeLe" = '2025-02-11', ${correction}`,
        `"resiliationInitiative" = 'SOCIETE', ${correction}`,
        `"resiliationNature" = 'FAUTE_PRESTATAIRE', ${correction}`,
        `"resiliationMotif" = 'TEST autre motif', ${correction}`,
        `"resiliationNoteeParId" = '${AD}', ${correction}`,
        `"resiliationNoteeLe" = "resiliationNoteeLe" - interval '1 second', ${correction}`,
        `"resiliationJusquAuTerme" = TRUE, ${correction}`,
      ]) {
        const erreur = await essai(c.id, ensemble);
        assert.deepEqual([erreur?.code, erreur?.message], ['23514', REFUS.baseModifiee], `${ensemble} : ${JSON.stringify(erreur)}`);
      }
      const libre = await contrat();
      const nouvelle = `"resiliationDemandeLe" = '2025-02-10', "resiliationInitiative" = 'CLIENT', "resiliationNature" = 'ORDINAIRE', "resiliationEffetLe" = '2025-03-17',
        "resiliationMotif" = 'TEST motif SQL', "resiliationNoteeParId" = '${AD}', "resiliationNoteeLe" = '2025-02-10 10:00:00', "resiliationCanal" = 'LETTRE_RECOMMANDEE'`;
      for (const ensemble of [`${nouvelle}, "resiliationCorrigeeLe" = '2025-02-11 10:00:00', "resiliationCorrigeeParId" = '${AD}'`, `${nouvelle}, "resiliationCorrigeeParId" = '${AD}'`,
        `${nouvelle}, "resiliationCorrigeeLe" = '2025-02-11 10:00:00'`]) {
        const erreur = await essai(libre.id, ensemble);
        assert.deepEqual([erreur?.code, erreur?.message], ['23514', REFUS.baseNouvelle], `résiliation nouvelle : ${ensemble.slice(-90)} : ${JSON.stringify(erreur)}`);
      }
      assert.equal(await essai(libre.id, nouvelle), null, 'témoin : résiliation nouvelle sans correction admise');
      assert.equal(await essai(c.id, correction), null, 'correction complète admise');
      assert.equal(await essai(c.id, `"resiliationEffetLe" = '2025-03-25', "resiliationCorrigeeLe" = "resiliationCorrigeeLe" + interval '1 millisecond', "resiliationCorrigeeParId" = '${AD}'`), null, 'horodatage plus tardif d’une milliseconde admis');
      assert.equal(await essai(c.id, `"resiliationCorrigeeLe" = "resiliationCorrigeeLe" + interval '1 hour'`), null, 'horodatage qui avance seul admis');
      assert.equal(await essai(c.id, `${[...RESIL, ...CANAL].map((k) => `"${k}" = NULL`).join(', ')}, "resiliationJusquAuTerme" = FALSE, "resiliationTermeLe" = NULL, "resiliationCorrigeeLe" = NULL, "resiliationCorrigeeParId" = NULL`), null, 'annulation complète admise');
    });

    // CHECK ContratRecurrent_resiliation_correction_check : les deux colonnes ou aucune, aucune sans résiliation, horodatage après
    // la saisie. Écarte : une correction datée de l'instant de la saisie ou avant ; un horodatage sans auteur, ou un auteur sans
    // horodatage ; une correction sur un contrat sans résiliation ; une annulation qui laisserait une colonne de la correction ; un
    // CHECK trop strict (horodatage une milliseconde après la saisie).
    test('base, CHECK de la correction : horodatage égal à la saisie ou avant, horodatage sans auteur, correction sans résiliation, annulation qui laisse l’horodatage ou l’auteur — refusés sous son nom ; une milliseconde après la saisie : admis', async () => {
      const c = await contrat();
      await resilie(c.id);
      const AD = b.comptes.AD.id;
      const essai = (id, ensemble) => b.essaiSql([[`UPDATE "ContratRecurrent" SET ${ensemble} WHERE "id" = $1`, [id]]]);
      const vider = `${[...RESIL, ...CANAL].map((k) => `"${k}" = NULL`).join(', ')}, "resiliationJusquAuTerme" = FALSE, "resiliationTermeLe" = NULL`;
      const libre = await contrat();
      const corrigeAvecAuteur = await contrat();
      await resilie(corrigeAvecAuteur.id);
      await corrige(corrigeAvecAuteur.id);
      for (const [id, ensemble] of [
        [c.id, `"resiliationEffetLe" = '2025-03-20', "resiliationCorrigeeLe" = "resiliationNoteeLe", "resiliationCorrigeeParId" = '${AD}'`],
        [c.id, `"resiliationEffetLe" = '2025-03-20', "resiliationCorrigeeLe" = "resiliationNoteeLe" - interval '1 second', "resiliationCorrigeeParId" = '${AD}'`],
        [c.id, `"resiliationEffetLe" = '2025-03-20', "resiliationCorrigeeLe" = "resiliationNoteeLe" + interval '1 hour'`],
        [libre.id, `"resiliationCorrigeeLe" = now(), "resiliationCorrigeeParId" = '${AD}'`],
        [libre.id, `"resiliationCorrigeeParId" = '${AD}'`],
        [corrigeAvecAuteur.id, vider],
        [corrigeAvecAuteur.id, `${vider}, "resiliationCorrigeeLe" = NULL`],
      ]) {
        const erreur = await essai(id, ensemble);
        assert.deepEqual([erreur?.code, erreur?.constraint], ['23514', 'ContratRecurrent_resiliation_correction_check'], `${ensemble.slice(0, 140)} : ${JSON.stringify(erreur)}`);
      }
      assert.equal(await essai(c.id, `"resiliationEffetLe" = '2025-03-20', "resiliationCorrigeeLe" = "resiliationNoteeLe" + interval '1 millisecond', "resiliationCorrigeeParId" = '${AD}'`), null, 'une milliseconde après la saisie : admis');
    });

    // Proposé par l'audit des droits de #1023 (T) : le numéro de l'avoir ou de la facture de l'engagement restant est nommé à
    // l'assistante technique quand la pièce est dans son périmètre (pièces créées par une assistante technique, quelle qu'elle soit).
    // Écarte : un refus qui cacherait toujours le numéro à l'assistante (périmètre lu comme vide), ou qui ne le montrerait qu'à
    // l'assistante qui a créé la pièce (périmètre nominatif, contraire au point 33 du 24-10-2026, « non nomminative »).
    test('après un crédit ou une facture de l’engagement restant de son poste : le numéro est nommé à chaque assistante technique, comme à l’administration', async () => {
      const c = await contrat();
      const mars = await b.facturer(c.id, '2025-03-01', { auth: b.par('AT') });
      await b.emise(mars.id, b.par('AT'));
      await resilie(c.id);
      const { avoir } = await b.ok(b.appeler('post', `/factures/${mars.id}/avoir-resiliation`, {}, b.par('AT')), 201);
      assert.ok(avoir?.numero, 'avoir numéroté');
      for (const code of ['SA', ...ASSISTANTES]) await b.refuse(() => corriger(c.id, corpsCorrection(), b.par(code)), 409, REFUS.creditAvoir(avoir.numero), `${code} : avoir de son poste`);
      const t = await contrat({ dateDebut: '01-01-2024', dureeEngagementMois: 12, reconductionTacite: true, lignes: [b.ligne({ designation: `TEST Ligne engagement AT ${b.suffixe()}`, dateDebut: '01-01-2024' })] });
      await resilie(t.id, { dateDemande: '15-05-2024', dateEffet: '30-06-2024', jusquAuTerme: true });
      await factureEcheance(t.id, '2024-06-01', { emise: true });
      const a = await apercuEngagement(t.id);
      const engagement = await b.ok(b.appeler('post', `/contrats-recurrents/${t.id}/engagement-restant/facture`, { dateEmission: fr(b.jour), dateEcheance: fr(b.jour), totalHtAttendu: a.totalHt }, b.par('AT')), 201);
      await b.emise(engagement.id, b.par('AT'));
      const numero = (await b.facture(engagement.id)).numero;
      assert.ok(numero, 'facture numérotée');
      for (const code of ['SA', ...ASSISTANTES]) await b.refuse(() => corriger(t.id, corpsCorrection({ dateEffet: '31-07-2024' }), b.par(code)), 409, REFUS.engagementFacture(numero), `${code} : facture de son poste`);
    });

    // ==================================================================================================================
    // B4 : la facturation automatique facture les jours redevenus dus à son prochain passage. Dernier test du fichier : le passage
    // facture toutes les périodes dues de la base (aucun autre test ne dépend de ce qu'il écrit).
    // ==================================================================================================================

    // Mois précédant celui d'aujourd'hui (toujours passé) : abonnement mensuel à échoir du 1er, 100,00 € HT par mois, préavis nul,
    // résilié à effet du 10, corrigé au 20. L'état montre la période du 1er au 20 au montant du témoin, arrondi(100 × 20 / jours du
    // mois), et le passage la facture et l'émet au nom d'Iris. Écarte : la période à l'ancienne borne (du 1er au 10) ; le mois
    // entier ; la date corrigée exclue (19 jours) ou le lendemain inclus (21 jours) ; une période refusée par le passage.
    test('B4 : après une correction vers une date plus tardive, le passage de la facturation automatique facture et émet la période jusqu’à la date corrigée, au prorata (témoin exact)', async () => {
      const [a, m] = b.jour.split('-').map(Number);
      const premier = new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 10);
      const mois = premier.slice(0, 7);
      const effetNote = `${mois}-10`;
      const corrigee = `${mois}-20`;
      const temoin = ht('100', premier, corrigee);
      for (const [lecture, montant] of [['ancienne borne', ht('100', premier, effetNote)], ['mois entier', 10000n], ['date exclue', ht('100', premier, `${mois}-19`)], ['lendemain inclus', ht('100', premier, `${mois}-21`)]]) {
        assert.notEqual(montant, temoin, `témoin : la lecture « ${lecture} » donnerait le même montant`);
      }
      const SIREN = '732829320';
      await b.ok(b.appeler('put', '/company', { siren: SIREN, tvaIntra: `FR44${SIREN}`, adresseReceptionStatuts: `${SIREN}_STATUTS` }));
      await b.ok(b.appeler('put', `/clients/${b.client.id}`, { adresseFacturationElectronique: b.client.siren }));
      if (!(await b.ok(b.appeler('get', '/correspondances-unites'))).some((x) => x.unite === 'période')) {
        await b.ok(b.appeler('post', '/correspondances-unites', { unite: 'période', uniteCode: 'C62' }), 201);
      }
      await b.sql.query(`UPDATE "Parametres" SET "joursOuvres" = '{1,2,3,4,5,6,7}'::int[], "joursFeries" = '{}'::text[], "facturationAutomatiqueDepuis" = $1::date WHERE "id" = 'singleton'`, [premier]);
      const AD = b.par('AD');
      const c = await contrat({ auth: AD, preavisMois: 0, dateDebut: fr(premier), lignes: [b.ligne({ designation: `TEST Ligne K-2 corrigée ${b.suffixe()}`, dateDebut: fr(premier) })] });
      await resilie(c.id, { dateDemande: fr(effetNote), dateEffet: fr(effetNote) }, AD);
      const r = await corrige(c.id, { dateEffet: fr(corrigee) }, AD);
      assert.deepEqual(r.avertissements, [TEXTES.joursDus(fr(`${mois}-11`), fr(corrigee))], 'avertissement B4');
      const etat = (await b.ok(b.appeler('get', '/contrats-recurrents/facturation-automatique', undefined, AD))).periodesSansFacture
        .filter((p) => p.contrat.id === c.id).map((p) => [p.periodeDebut, p.periodeFin, centimes(p.totalHt), p.statutFacturation, p.repriseAutomatique]);
      assert.deepEqual(etat, [[premier, corrigee, temoin, 'A_FACTURER', true]], 'état : la période jusqu’à la date corrigée, au témoin');
      const execution = await b.ok(b.appeler('post', '/contrats-recurrents/facturation-automatique/passages', {}, AD), 201);
      const passage = execution.execution ?? execution;
      assert.deepEqual(passage.periodesRefusees.filter((p) => p.contratId === c.id), [], 'aucune période refusée pour ce contrat');
      const { rows } = await b.sql.query(`SELECT "statut", "creeParType", to_char("echeanceDebut", 'YYYY-MM-DD') AS "echeance", to_char("periodeFin", 'YYYY-MM-DD') AS "fin",
        "totalHt"::text AS "ht" FROM "Facture" WHERE "contratRecurrentId" = $1 AND "type" = 'FACTURE'`, [c.id]);
      assert.deepEqual(rows, [{ statut: 'EMISE', creeParType: 'SYSTEME', echeance: premier, fin: corrigee, ht: `${temoin / 100n}.${String(temoin % 100n).padStart(2, '0')}` }], 'une facture, émise par Iris, jusqu’à la date corrigée');
    });
  });
}
