// Lot B des durées de conservation : suppression des journaux échus (C-2 de l'avis de l'expert-comptable du 18-12-2026, #953),
// sans les entrées liées à une intervention, reportées au lot C. Base PostgreSQL jetable propre au fichier.
//
// Sources appliquées :
// - réponse de Nelson du 18-12-2026 à 15:47:46 UTC, « Oui, toutes les recommandations » (QN-C1 à QN-C7, option A) : QN-C4 A, les
//   entrées sans lien comptable se gardent une durée paramétrable, cinq ans par défaut, comptés depuis le 31-12 de l'année de
//   l'entrée ; QN-C5 A, la liste des cibles liées à la comptabilité est dans le code ; QN-C7 A, purges avant la première échéance ;
// - avis de classement de l'expert-comptable du 18-12-2026 : points 1 et 2 (COUT_INTERVENTION_HEURE, COUT_INTERVENTION_ACHAT et les
//   actions MODIFICATION_IDENTITE_FISCALE et CHANGEMENT_PAYS_FACTURATION d'un client : dix ans, règle (d)) ; point 4 a, option A (la
//   garde du site d'un contrat de maintenance lit aussi les entrées DETACHEMENT_CONTRAT_RECURRENT) ; RB-2, option A (l'entrée
//   ANNULATION d'une facture ANNULEE sans avoir n'est jamais supprimée : l'export comptable y lit la date de la contre-passation) ;
// - cadrage du lot B, version 2 : point 2 (classement du journal des chantiers : dix ans pour HEURE, ACHAT, COUT_INTERVENTION_HEURE,
//   COUT_INTERVENTION_ACHAT, CONTRAT, CONTRAT_RECURRENT, CHANTIER, DEVIS et les deux actions d'identité fiscale de CLIENT ; durée
//   sans lien pour CLIENT DESACTIVATION et REACTIVATION ; jamais pour toute autre cible ou action, INTERVENTION,
//   INTERVENTION_RAPPORT et INTERVENTION_SIGNATURE comprises, point 1) ; point 3 (RB-2) ; point 4 (garde du site) ; point 5
//   (passages de la génération des visites : durée sans lien depuis `jour`, sans condition sur `fin`) ; point 6 (un seul point de
//   purge, au démarrage, chaque jour et après un changement de durée) ; point 8 (route, 200 même si la purge échoue : choix par
//   défaut, à confirmer) ; point 9 (modification et vidage toujours refusés, suppression admise une fois la durée échue) ; version
//   1, périmètre 1 (envois : dix ans pour une facture, un avoir, un devis ou un contrat de maintenance, jamais pour un compte rendu
//   ou un rapport de chantier ; journaux des factures, du plan comptable et des règles comptables : dix ans ; colonne
//   conservationSansLienComptableAns, 5 par défaut, CHECK de 1 à 10, ramené à 5 par RB-955-1, plus bas ; bornes : choix par défaut,
//   à confirmer), périmètre 3 (route du super administrateur, journalisée REGLAGES / CONSERVATION_JOURNAL / MODIFICATION, suivie
//   d'une purge ; GET qui rend la valeur) et critères observables ;
// - avis de l'expert-comptable du 18-12-2026 sur #955, réserve RB-955-1 (point 6 : « aucune source lue ne justifie plus de cinq ans
//   pour ces entrées sans lien comptable ») : plafond du réglage ramené de 10 à 5 ans (CHECK de 1 à 5 en base, même contrôle à
//   l'API ; commit 00387481, choix par défaut, à confirmer). 1 et 5 sont admis ; 0, 6 et 10 refusés.
//
// Messages : relus au caractère près dans la migration 20261218170000 et dans la route (le cadrage v2, point 9, en donne le sens :
// « ne se modifie pas », « ne se supprime qu'… sa durée de conservation », « vidage interdit » ; son texte diffère du code livré,
// écart signalé dans le compte rendu des tests).
//
// Méthode :
// - fonctions de classement appelées avec « maintenant » injecté (bornes du 31-12 et de la clôture, fuseau, paramètre absent,
//   fuseau invalide), sous trois fuseaux de session ;
// - gardes et purge à l'horloge réelle, sur des entrées antidatées : le déclencheur d'horodatage (et, pour le journal des règles, la
//   preuve vérifiée au COMMIT, journal_regle_preuve, N5 du contrôle) est suspendu le temps de l'insertion, dans une seule
//   transaction ; années relatives à l'année courante, pour que les attendus restent vrais les années suivantes ;
// - exercices : un premier exercice du 01-07-2010 au 30-06-2011, puis des exercices déduits clos chaque 30-06. Une clôture autre que
//   le 31-12 distingue la règle (d), plus tardive du 31-12 de l'année de l'entrée et de la clôture de son exercice, d'un compte
//   depuis le seul 31-12 ou depuis la seule clôture ; une entrée antérieure au 01-07-2010 a un exercice inconnu.
//
// Lot C-a (migration 20261219140000, cadrage du lot C-a, section 6) : les entrées INTERVENTION, INTERVENTION_RAPPORT et
// INTERVENTION_SIGNATURE et les envois d'un compte rendu ou d'un rapport de chantier ne sont plus « jamais » supprimés ; ils
// suivent les règles 1 à 3 du lot C-a, éprouvées par conservation-interventions.test.mjs. Ici, ces entrées ne portent que des
// identifiants sans ligne en base (intervention, compte rendu ou signature inexistants) : une entrée INTERVENTION d'une chaîne
// inconnue n'est jamais échue (chaîne jamais close) ; une entrée INTERVENTION_RAPPORT ou INTERVENTION_SIGNATURE dont le compte
// rendu ou la signature n'existe plus l'est à dix ans (règle (d)) depuis sa date ; l'envoi du rapport d'un chantier sans compte
// rendu signé l'est à dix ans depuis l'envoi. journal_saisie_echue et envoi_document_echu prennent désormais les identifiants
// (cible, intervention, contrat ; intervention, chantier) : les cas ci-dessous les passent NULL quand la règle ne les lit pas.
//
// Lot K-2c (PR #986) : réponse de Nelson du 22-12-2026 (10:32:15 UTC ; issue #980, commentaire 7948021876) à Q-981-4,
// « Combien de temps garder l'historique des passages de la facturation automatique ? », mot pour mot : « Dix ans, comme les
// factures ». C5 (choix par défaut, à confirmer) : règle (d), comptée depuis le début du passage. Les passages de la facturation
// automatique ne suivent plus la durée des données sans lien comptable (V-K2-8 de K-2a, remplacé) mais conservation_dix_ans_echue,
// comme le journal des factures, appliquée à leur `debut` (horodatage UTC converti au fuseau de la société, et non la colonne
// `jour` : B1 du contrôle avant le code). Déclencheurs de la migration 20261222120000 : un passage terminé ne se modifie plus,
// un passage en cours ne reçoit que sa fin, son statut et son bilan ; suppression refusée avant l'échéance ; vidage refusé. Le
// fuseau de la Martinique (UTC−4) éprouve le bord : un passage commencé à 23 h 50, heure locale, relève du jour local, dont la
// date UTC est le lendemain.
//
// Fichier à base propre (banc d'aides/facture-echeance.mjs, copie de la base modèle) : il écrit des exercices, des entrées
// insupprimables et des factures annulées sans avoir, que les autres fichiers ne doivent pas voir. Sans TEST_DATABASE_URL, il
// s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, describe, mock } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc } from './aides/facture-echeance.mjs';
import { outilsFe2c } from './aides/en-tete-facture.mjs';

const TITRE = 'Lot B des durées de conservation : classement des entrées des journaux, suppression admise une fois la durée échue et refusée avant, purge en un seul point, durée des entrées sans lien comptable réglée par le super administrateur, garde du site qui lit les détachements';
const MIGRATION = '20261218170000_conservation_journaux';
const ROUTE = '/journal-administration/conservation-sans-lien';

// Messages exacts de la migration 20261218170000 (PostgreSQL : apostrophe droite) et de la route (apostrophe typographique).
const MSG = {
  saisieModification: 'Le journal des chantiers, interventions et contrats est en ajout seul : une écriture ne se modifie pas.',
  saisieSuppression: 'Le journal des chantiers, interventions et contrats est en ajout seul : une écriture ne se supprime qu\'une fois sa durée de conservation échue.',
  envoiModification: 'Journal des envois : ajout seul, un envoi enregistré ne se modifie pas.',
  envoiSuppression: 'Journal des envois : ajout seul, un envoi enregistré ne se supprime qu\'une fois sa durée de conservation échue.',
  factureModification: 'Journal des factures immuable : modification interdite.',
  factureSuppression: 'Journal des factures immuable : une entrée ne se supprime qu\'une fois sa durée de conservation échue.',
  compteModification: 'Journal comptable immuable : modification interdite',
  compteSuppression: 'Journal comptable immuable : une entrée ne se supprime qu\'une fois sa durée de conservation échue',
  regleModification: 'Journal des règles immuable',
  regleSuppression: 'Journal des règles immuable : une entrée ne se supprime qu\'une fois sa durée de conservation échue',
  vidage: (table) => `Vidage de « ${table} » interdit (TRUNCATE) : une entrée ne se supprime qu'une fois sa durée de conservation échue.`,
  // Le journal des factures garde la fonction de vidage commune aux pièces (migration 20261018120000), dont le message reste exact.
  vidageFacture: 'Lignes, ventilation, écritures et journal des factures : vidage interdit (TRUNCATE).',
  duree: 'La durée de conservation des entrées sans lien comptable est un nombre entier d’années, de 1 à 5.',
  enregistrement: 'Enregistrement de la durée de conservation impossible.',
  superAdmin: 'Accès réservé au super administrateur',
  // Passages de la facturation automatique (migration 20261222120000, lot K-2c).
  passageTermine: 'Passage de la facturation automatique terminé : il ne se modifie plus.',
  passageIdentite: 'Passage de la facturation automatique : seuls sa fin, son statut et son bilan se renseignent.',
  passageSuppression: 'Passage de la facturation automatique : il ne se supprime qu\'une fois sa durée de conservation échue.',
  // Garde du site d'un contrat de maintenance (lot V-2/R, site-renseigne-apres.test.mjs), inchangée par le lot.
  siteCopieContrat: 'Une facture émise et non annulée a déjà copié ce site comme lieu, ou celui d’un autre contrat de maintenance rattaché au même contrat récurrent : il ne se corrige qu’une fois chacune de ces factures annulée par son avoir total (une facture émise à 0,00 € ne compte pas). Une échéance émise de nouveau copiera le site du contrat de maintenance alors rattaché : ne l’annulez que s’il porte le lieu des travaux de sa période (une facture émise ne change pas ; une facture qui a reçu un règlement ou un avoir partiel ne peut plus être annulée).',
};

// Classement du journal des chantiers (cadrage v2, point 2), une ou deux actions par cible. CONTRAT REACTIVATION : la cible
// décide, et non l'action (lecture écartée : « toute réactivation est sans lien comptable »).
const DIX_ANS = [
  ['HEURE', 'CREATION'], ['HEURE', 'ARCHIVAGE'], ['ACHAT', 'CREATION'], ['COUT_INTERVENTION_HEURE', 'CREATION'],
  ['COUT_INTERVENTION_ACHAT', 'CORRECTION'], ['CONTRAT', 'MODIFICATION'], ['CONTRAT', 'REACTIVATION'], ['CONTRAT_RECURRENT', 'MODIFICATION'],
  ['CHANTIER', 'CHANGEMENT_CLIENT'], ['DEVIS', 'CHANGEMENT_STATUT'], ['CLIENT', 'MODIFICATION_IDENTITE_FISCALE'], ['CLIENT', 'CHANGEMENT_PAYS_FACTURATION'],
];
const SANS_LIEN = [['CLIENT', 'DESACTIVATION'], ['CLIENT', 'REACTIVATION']];
// Jamais : toute autre cible ou action, par prudence (avis de classement, N-B5). Les cibles INTERVENTION, INTERVENTION_RAPPORT et
// INTERVENTION_SIGNATURE, « jamais » jusqu'au lot C-a (cadrage v2, point 1), suivent depuis les règles 1 et 2 de ce lot
// (conservation-interventions.test.mjs).
const JAMAIS = [
  ['CIBLE_INCONNUE', 'CREATION'], ['CLIENT', 'ACTION_INCONNUE'], ['CLIENT', 'MODIFICATION'],
];
// Lot C-a, entrées d'intervention sans ligne en base (voir l'en-tête) : INTERVENTION d'une chaîne inconnue, jamais ; compte rendu
// et signature absents, dix ans depuis la date de l'entrée (règle 1, sans pièce ni durée supplémentaire).
const INTERVENTION_JAMAIS = [['INTERVENTION', 'CREATION'], ['INTERVENTION', 'SITE_CORRIGE']];
const INTERVENTION_DIX_ANS = [['INTERVENTION_RAPPORT', 'CREATION'], ['INTERVENTION_SIGNATURE', 'CREATION']];
// Les mêmes, sauf l'action CLIENT inconnue que la contrainte JournalSaisieChantier_client_check refuse à l'insertion : celles-là
// s'écrivent en base et la purge doit les laisser.
const JAMAIS_INSERABLES = JAMAIS.filter(([cible]) => cible !== 'CLIENT');
const FUSEAUX_SESSION = ['UTC', 'Europe/Paris', 'Pacific/Kiritimati'];

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('conservation');
    const o = outilsFe2c(b);
    let serveur; let conservation; let Y; let compteId;
    // Pièces : facture émise, facture annulée par son avoir total, factures annulées sans avoir (état d'avant la migration
    // 20261019120000, posé en mode réplica), devis, contrat de maintenance, intervention, chantier.
    const p = {};

    // --- Dates des entrées antidatées (UTC, sans fuseau, comme createdAt) ---
    // vieux : exercice clos le 30-06 de l'année suivante, échu depuis le 01-07 de l'an dernier (dix ans) ; recent : échu le 01-07
    // de l'an prochain ; inconnu : avant le premier exercice ; sansLienEchu et sansLienRecent : cinq ans échus le 01-01 de cette
    // année, et le 01-01 de l'an prochain.
    const D = {};

    // --- Entrées, une fabrique par table ---
    const auteurNom = (etiquette) => `TEST conservation ${etiquette}`;
    const saisie = (cible, action, createdAt) => {
      const cibleId = randomUUID();
      const parent = cible === 'CLIENT' ? { clientId: cibleId }
        : cible === 'CONTRAT_RECURRENT' ? { contratRecurrentId: cibleId }
          : cible === 'DEVIS' ? { devisId: cibleId }
            : cible === 'CONTRAT' ? { contratMaintenanceId: cibleId }
              : /^(INTERVENTION|COUT_INTERVENTION)/.test(cible) ? { interventionId: randomUUID() } : { chantierId: randomUUID() };
      return {
        id: randomUUID(), cible, cibleId, action, auteurId: b.secours.id, auteurNom: auteurNom(`${cible} ${action}`), createdAt, ...parent,
        ...(['CONTRAT', 'CONTRAT_RECURRENT'].includes(cible) ? { motif: 'TEST motif de conservation' } : {}),
        ...(cible === 'DEVIS' ? { avant: JSON.stringify({ statut: 'BROUILLON' }), apres: JSON.stringify({ statut: 'ENVOYE' }) } : {}),
      };
    };
    const entreeFacture = (facture, action, createdAt) => ({ id: randomUUID(), factureId: facture.id, acteurId: b.secours.id, action, detail: `TEST conservation ${facture.nom} ${action}`, createdAt });
    // Envoi : `document` est la colonne du document envoyé ; l'instant est écrit en UTC (timestamptz).
    const envoi = (document, id, createdAt) => ({
      id: randomUUID(), [document]: id, canal: 'MESSAGERIE', destinataire: 'client@conservation.test', objet: `TEST envoi ${document}`,
      auteurId: b.secours.id, auteurNom: auteurNom(`envoi ${document}`), createdAt: `${createdAt}+00`,
    });
    const entreeCompte = (createdAt) => ({ id: randomUUID(), compteId, auteurId: b.secours.id, auteurNom: auteurNom('compte'), action: 'DESACTIVATION', avant: true, apres: false, motif: 'TEST motif de conservation', createdAt });
    const entreeRegle = (createdAt) => ({ id: randomUUID(), type: 'REGLE', cible: 'CLIENT', action: 'CREATION', avant: null, apres: compteId, motif: 'TEST motif de conservation', auteurId: b.secours.id, auteurNom: auteurNom('règle'), createdAt });
    const passage = (jour, { debut, fin = `${jour} 06:00:00`, statut = 'REUSSIE' } = {}) => ({
      id: randomUUID(), jour, declenchement: 'MANUEL', auteurId: b.secours.id, auteurNom: auteurNom('passage'), anticipationJours: 0,
      ...(debut ? { debut } : {}), fin, statut,
    });
    // Passages de la facturation automatique des contrats récurrents (lot K-2a ; la table n'a pas de délai d'anticipation),
    // conservés dix ans depuis leur début depuis le lot K-2c (voir l'en-tête). Sans `debut`, la base pose l'instant présent.
    const passageFacturation = (jour, options) => {
      const { anticipationJours, ...ligne } = passage(jour, options);
      return { ...ligne, auteurNom: auteurNom('passage de la facturation automatique') };
    };
    const TABLES_PASSAGES = new Set(['ExecutionGenerationVisites', 'ExecutionFacturationAutomatique']);
    // Lot K-2d (migration 20261222160000) : transmission d'une facture ou d'un avoir notée hors d'Iris, gardée dix ans (règle (d))
    // depuis la saisie ou, si elle est plus tardive, depuis son annulation ; l'instant est écrit en UTC (timestamptz), comme un envoi.
    const transmission = (facture, createdAt, annuleeLe = null) => ({
      id: randomUUID(), factureId: facture.id, canal: 'COURRIER', dateTransmission: createdAt.slice(0, 10), auteurId: b.secours.id,
      auteurNom: auteurNom(`transmission ${facture.nom}`), createdAt: `${createdAt}+00`,
      ...(annuleeLe ? { motifAnnulation: 'TEST annulation de conservation', annuleeLe: `${annuleeLe}+00`, annuleeParId: b.secours.id, annuleeParNom: auteurNom('annulation') } : {}),
    });
    const TABLES_UTC = new Set(['EnvoiDocument', 'TransmissionFacture']);
    const decrire = (l) => [l.detail ?? l.cible, l.detail ? null : l.action, l.objet, l.compteId && (l.type ?? 'compte'), l.statut, l.createdAt ?? l.jour, l.debut].filter(Boolean).join(' ');

    // Insertion antidatée : déclencheurs suspendus le temps d'une seule transaction ; témoins : horodatage demandé, déclencheurs
    // réactivés.
    const SUSPENDUS = {
      InterventionRapport: ['intervention_rapport_horodatage'],
      JournalSaisieChantier: ['journal_saisie_chantier_horodatage'],
      JournalFacture: ['journal_facture_horodatage'],
      EnvoiDocument: ['envoi_document_horodatage'],
      // Lot K-2d : le déclencheur de la table pose l'horodatage et contrôle la pièce et la date à l'ajout.
      TransmissionFacture: ['transmission_facture_protegee'],
      JournalCompteComptable: ['journal_compte_comptable_horodatage'],
      JournalRegleComptable: ['journal_regle_comptable_horodatage', 'journal_regle_preuve'],
      ExecutionGenerationVisites: [],
      ExecutionFacturationAutomatique: [],
    };
    const inserer = async (table, lignes) => {
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        for (const d of SUSPENDUS[table]) await cx.query(`ALTER TABLE "${table}" DISABLE TRIGGER "${d}"`);
        for (const ligne of lignes) {
          const colonnes = Object.keys(ligne);
          await cx.query(`INSERT INTO "${table}" (${colonnes.map((c) => `"${c}"`).join(', ')}) VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(ligne));
        }
        for (const d of SUSPENDUS[table]) await cx.query(`ALTER TABLE "${table}" ENABLE TRIGGER "${d}"`);
        await cx.query('COMMIT');
      } catch (erreur) {
        await cx.query('ROLLBACK').catch(() => {});
        throw erreur;
      } finally {
        cx.release();
      }
      const texte = TABLES_PASSAGES.has(table) ? 'to_char("jour", \'YYYY-MM-DD\')'
        : TABLES_UTC.has(table) ? 'to_char("createdAt" AT TIME ZONE \'UTC\', \'YYYY-MM-DD HH24:MI:SS\')' : 'to_char("createdAt", \'YYYY-MM-DD HH24:MI:SS\')';
      const { rows } = await b.sql.query(`SELECT "id", ${texte} AS t FROM "${table}" WHERE "id" = ANY($1::text[])`, [lignes.map((l) => l.id)]);
      assert.deepEqual(Object.fromEntries(rows.map((r) => [r.id, r.t])), Object.fromEntries(lignes.map((l) => [l.id, TABLES_PASSAGES.has(table) ? l.jour : l.createdAt.replace('+00', '')])), `${table} : entrées écrites à l’horodatage demandé`);
      if (SUSPENDUS[table].length) {
        const { rows: etats } = await b.sql.query('SELECT tgname::text AS nom, tgenabled::text AS etat FROM pg_trigger WHERE tgrelid = $1::regclass AND tgname = ANY($2::name[]) ORDER BY tgname', [`"${table}"`, SUSPENDUS[table]]);
        assert.deepEqual(etats.map((e) => [e.nom, e.etat]), [...SUSPENDUS[table]].sort().map((n) => [n, 'O']), `${table} : déclencheurs réactivés`);
      }
      return lignes;
    };
    const presentes = async (table, lignes) => new Set((await b.sql.query(`SELECT "id" FROM "${table}" WHERE "id" = ANY($1::text[])`, [lignes.map((l) => l.id)])).rows.map((r) => r.id));
    const verifierPresence = async (table, gardees, supprimees, quoi) => {
      const restent = await presentes(table, [...gardees, ...supprimees]);
      assert.deepEqual(gardees.filter((l) => !restent.has(l.id)).map(decrire), [], `${quoi} : ${table}, entrées qui devaient rester`);
      assert.deepEqual(supprimees.filter((l) => restent.has(l.id)).map(decrire), [], `${quoi} : ${table}, entrées qui devaient être supprimées`);
    };
    const refuseeEnBase = async (requete, valeurs, message, quoi) => {
      await assert.rejects(b.sql.query(requete, valeurs), (erreur) => {
        assert.deepEqual([erreur.code, erreur.message], ['P0001', message], quoi);
        return true;
      }, quoi);
    };

    // --- Fonctions de classement, « maintenant » injecté ---
    const Q = {
      // Lot C-a : identifiants de la cible, de l'intervention et du contrat à NULL (règles qui ne les lisent pas) ; lot C-b :
      // contrat récurrent, chantier, client et devis à NULL aussi (références du gel, éprouvées par conservation-gel-litige).
      saisie: 'SELECT "journal_saisie_echue"($1::text, $2::text, NULL, NULL, NULL, NULL, NULL, NULL, NULL, $3::timestamp, $4::timestamptz) AS r',
      facture: 'SELECT "journal_facture_echue"($1::text, $2::text, $3::timestamp, $4::timestamptz) AS r',
      // Lot C-a : intervention et chantier à NULL (envois d'un compte rendu ou d'un rapport de chantier : conservation-interventions).
      envoi: 'SELECT "envoi_document_echu"($1::text, $2::text, $3::text, NULL, NULL, $4::timestamptz, $5::timestamptz) AS r',
      jour: 'SELECT "conservation_sans_lien_echue_jour"($1::date, $2::timestamptz) AS r',
      sansLien: 'SELECT "conservation_sans_lien_echue"($1::timestamp, $2::timestamptz) AS r',
    };
    // Cas : [description, requête, valeurs, attendu] ; les écarts sont rendus ensemble.
    const verifierCas = async (cx, cas, contexte) => {
      const ecarts = [];
      for (const [quoi, requete, valeurs, attendu] of cas) {
        const { rows: [{ r }] } = await cx.query(requete, valeurs);
        if (r !== attendu) ecarts.push(`${quoi} : ${r}, ${attendu} attendu`);
      }
      assert.deepEqual(ecarts, [], contexte);
    };
    // Connexion dédiée, rendue au pool à la fin (fuseau de session remis, transaction annulée s'il y en a une).
    const avecConnexion = async (corps) => {
      const cx = await b.pool.connect();
      try {
        return await corps(cx);
      } finally {
        await cx.query('ROLLBACK').catch(() => {});
        await cx.query('RESET TIME ZONE').catch(() => {});
        cx.release();
      }
    };
    const reglerSansLienSql = (ans) => b.sql.query('UPDATE "Parametres" SET "conservationSansLienComptableAns" = $1 WHERE "id" = \'singleton\'', [ans]);
    const valeurEnBase = async () => (await b.sql.query('SELECT "conservationSansLienComptableAns" AS ans FROM "Parametres" WHERE "id" = \'singleton\'')).rows[0].ans;

    // --- Purge, depuis dist ---
    const purger = () => conservation.purgerDonneesEchues();
    const PANNE = 'test_conservation_panne';
    const poserPanne = async (tables) => {
      await b.sql.query(`CREATE OR REPLACE FUNCTION ${PANNE}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'TEST panne de la table %', TG_TABLE_NAME; END $$`);
      for (const table of tables) await b.sql.query(`CREATE TRIGGER ${PANNE} BEFORE DELETE ON "${table}" FOR EACH STATEMENT EXECUTE FUNCTION ${PANNE}()`);
    };
    const retirerPanne = async (tables) => {
      for (const table of tables) await b.sql.query(`DROP TRIGGER IF EXISTS ${PANNE} ON "${table}"`);
    };

    before(async () => {
      serveur = await import('../dist/index.js');
      const module = await import('../dist/src/commun/conservation.js');
      conservation = module.default ?? module;
      // Pas de passage du 01-01 pendant le fichier : les attendus « cinq ans » changeraient d'année.
      for (;;) {
        const { rows: [r] } = await b.sql.query(`SELECT extract(year FROM CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Paris')::int AS annee,
          extract(epoch FROM date_trunc('year', CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Paris') + interval '1 year' - (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Paris'))::float8 AS reste`);
        if (r.reste > 900) { Y = r.annee; break; }
        await new Promise((fin) => setTimeout(fin, (r.reste + 2) * 1000));
      }
      Object.assign(D, {
        vieux: `${Y - 12}-08-01 10:00:00`, recent: `${Y - 10}-08-01 10:00:00`, inconnu: '2009-05-10 10:00:00',
        sansLienEchu: `${Y - 6}-06-15 10:00:00`, sansLienRecent: `${Y - 5}-06-15 10:00:00`,
      });
      // Exercices écrits en SQL direct : premier exercice du 01-07-2010 au 30-06-2011, les suivants déduits (clos chaque 30-06).
      await b.sql.query('DELETE FROM "ExerciceComptable"');
      await b.sql.query('INSERT INTO "ExerciceComptable" ("id", "debut", "cloture", "finFevrier", "updatedAt") VALUES ($1, \'2010-07-01\', \'2011-06-30\', NULL, CURRENT_TIMESTAMP)', [randomUUID()]);
      const { rows: [clotures] } = await b.sql.query('SELECT to_char("cloture_exercice_du_jour"($1::date), \'YYYY-MM-DD\') AS v, to_char("cloture_exercice_du_jour"($2::date), \'YYYY-MM-DD\') AS r, "cloture_exercice_du_jour"(\'2010-06-30\'::date) AS i', [D.vieux.slice(0, 10), D.recent.slice(0, 10)]);
      assert.deepEqual([clotures.v, clotures.r, clotures.i], [`${Y - 11}-06-30`, `${Y - 9}-06-30`, null], 'témoins : exercices clos le 30-06, inconnu avant le 01-07-2010');
      compteId = (await b.sql.query('SELECT "id" FROM "CompteComptable" WHERE "code" = \'411000\'')).rows[0].id;
      // Pièces.
      const emise = async (nom) => {
        const facture = await o.brouillon();
        await o.emise(facture.id);
        return { id: facture.id, nom };
      };
      p.emise = await emise('émise');
      p.avec = await emise('annulée avec avoir');
      await o.avoirTotal(p.avec.id);
      p.sans = await emise('annulée sans avoir');
      p.sansPurge = await emise('annulée sans avoir (purge)');
      // Annulation sans avoir : état d'avant la migration 20261019120000, posé en mode réplica (déclencheurs coupés).
      await o.sqlReplica([[`UPDATE "Facture" SET "statut" = 'ANNULEE' WHERE "id" = ANY($1::text[])`, [[p.sans.id, p.sansPurge.id]]]]);
      const { rows: etats } = await b.sql.query(`SELECT f."id", f."statut", (SELECT count(*)::int FROM "Facture" a WHERE a."factureOrigineId" = f."id") AS avoirs
        FROM "Facture" f WHERE f."id" = ANY($1::text[])`, [[p.emise.id, p.avec.id, p.sans.id, p.sansPurge.id]]);
      assert.deepEqual(Object.fromEntries(etats.map((e) => [e.id, [e.statut, e.avoirs]])), {
        [p.emise.id]: ['EMISE', 0], [p.avec.id]: ['ANNULEE', 1], [p.sans.id]: ['ANNULEE', 0], [p.sansPurge.id]: ['ANNULEE', 0],
      }, 'témoins : statuts et avoirs des pièces');
      p.devis = await b.ok(b.appeler('post', '/devis', { clientId: b.client.id, objet: `TEST Devis conservation ${b.suffixe()}`, lignes: [{ designation: 'TEST Pose', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }), 201);
      p.contrat = await o.contrat(b.client);
      p.intervention = await o.intervention(b.client);
      p.chantier = await o.chantier(b.client);
      assert.equal(await valeurEnBase(), 5, 'cinq ans à l’installation (QN-C4 A)');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Contrat de la migration
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage v1, périmètre 1 (colonne, CHECK, fonctions avec « maintenant » en dernier paramètre) ; cadrage v2 (noms des
    // déclencheurs inchangés : api.test.mjs les suspend par leur nom ; vidage du journal des factures par refuser_vidage_facture).
    // Plafond de 5 ans : réserve RB-955-1 de l'avis de l'expert-comptable sur #955. Lectures écartées : une colonne nullable ou sans
    // défaut ; une borne autre que 1 et 5 (0 admis, ou le plafond resté à 10 : 6 et 10 admis) ; une fonction VOLATILE ou exécutée
    // avec les droits de son propriétaire ; un « maintenant » sans défaut (les déclencheurs l'appellent sans lui) ou ignoré au
    // profit de l'horloge de la session (les attendus à « maintenant » injecté ne prouveraient rien) ; un déclencheur renommé ou
    // désactivé.
    test('migration : durée sans lien comptable NOT NULL, 5 par défaut, CHECK de 1 à 5 (6 et 10 refusés) ; fonctions de classement STABLE, sans SECURITY DEFINER, « maintenant » par défaut à l’horloge de la base et seule horloge lue ; déclencheurs d’ajout seul et de vidage actifs, sous leurs noms', async () => {
      const { rows: [migration] } = await b.sql.query('SELECT "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL AS ok FROM "_prisma_migrations" WHERE "migration_name" = $1', [MIGRATION]);
      assert.equal(migration?.ok, true, `migration ${MIGRATION} appliquée`);
      const { rows: [colonne] } = await b.sql.query(`SELECT data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_name = 'Parametres' AND column_name = 'conservationSansLienComptableAns'`);
      assert.deepEqual(colonne, { data_type: 'integer', is_nullable: 'NO', column_default: '5' });
      for (const [valeur, refusee] of [[0, true], [6, true], [10, true], [11, true], [-1, true], [1, false], [5, false]]) {
        const erreur = await b.essaiSql([['UPDATE "Parametres" SET "conservationSansLienComptableAns" = $1 WHERE "id" = \'singleton\'', [valeur]]]);
        assert.deepEqual(erreur && [erreur.code, erreur.constraint], refusee ? ['23514', 'Parametres_conservationSansLienComptableAns_check'] : null, `valeur ${valeur}`);
      }

      const { rows: fonctions } = await b.sql.query(`SELECT p.proname::text AS nom, p.provolatile::text AS volatilite, p.prosecdef AS "securityDefiner",
          p.proconfig AS reglages, pg_get_expr(p.proargdefaults, 0) AS defauts, p.prosrc AS corps,
          (SELECT a FROM unnest(p.proargnames) WITH ORDINALITY AS u(a, n) ORDER BY n DESC LIMIT 1) AS dernier
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname IN ('conservation_sans_lien_echue_jour', 'conservation_sans_lien_echue', 'journal_saisie_echue', 'journal_facture_echue', 'envoi_document_echu')
        ORDER BY p.proname`);
      assert.deepEqual(fonctions.map((f) => f.nom), ['conservation_sans_lien_echue', 'conservation_sans_lien_echue_jour', 'envoi_document_echu', 'journal_facture_echue', 'journal_saisie_echue']);
      // Lot C-a : nouvelles signatures de journal_saisie_echue et envoi_document_echu (une seule surcharge chacune, l'ancienne
      // retirée), « maintenant » toujours en dernier ; lot C-b : journal_saisie_echue à onze arguments (« Interfaces fixées »).
      const { rows: signatures } = await b.sql.query(`SELECT p.proname::text AS nom, pg_get_function_identity_arguments(p.oid) AS arguments
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname IN ('journal_saisie_echue', 'envoi_document_echu') ORDER BY 1`);
      assert.deepEqual(signatures.map((f) => [f.nom, f.arguments]), [
        ['envoi_document_echu', 'facture text, devis text, contrat text, intervention text, chantier text, envoye timestamp with time zone, maintenant timestamp with time zone'],
        ['journal_saisie_echue', 'cible text, action text, cible_id text, intervention text, contrat text, contrat_recurrent text, chantier text, client text, devis text, cree timestamp without time zone, maintenant timestamp with time zone'],
      ]);
      for (const f of fonctions) {
        assert.deepEqual([f.volatilite, f.securityDefiner, f.reglages, f.defauts, f.dernier], ['s', false, null, 'CURRENT_TIMESTAMP', 'maintenant'], `${f.nom} : STABLE, sans SECURITY DEFINER, « maintenant » en dernier, par défaut CURRENT_TIMESTAMP`);
        assert.ok(!/CURRENT_DATE|CURRENT_TIMESTAMP|now\(\)|clock_timestamp|LOCALTIMESTAMP/i.test(f.corps), `${f.nom} : le jour courant se lit dans « maintenant », jamais dans l’horloge de la session :\n${f.corps}`);
      }

      const { rows: declencheurs } = await b.sql.query(`SELECT c.relname::text AS "table", t.tgname::text AS nom, f.proname::text AS fonction, t.tgenabled::text AS etat
        FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc f ON f.oid = t.tgfoid
        WHERE NOT t.tgisinternal AND c.relname IN ('JournalSaisieChantier', 'EnvoiDocument', 'JournalFacture', 'JournalCompteComptable', 'JournalRegleComptable')
          AND (t.tgname LIKE '%ajout_seul' OR t.tgname LIKE '%append_only' OR t.tgname LIKE '%sans_vidage' OR t.tgname LIKE '%horodatage')
        ORDER BY 1, 2`);
      assert.deepEqual(declencheurs.map((d) => [d.table, d.nom, d.fonction, d.etat]), [
        ['EnvoiDocument', 'envoi_document_ajout_seul', 'refuser_modification_envoi_document', 'O'],
        ['EnvoiDocument', 'envoi_document_horodatage', 'horodater_envoi_document', 'O'],
        ['EnvoiDocument', 'envoi_document_sans_vidage', 'refuser_vidage_journal_conserve', 'O'],
        ['JournalCompteComptable', 'journal_compte_append_only', 'refuser_mutation_journal_compte', 'O'],
        ['JournalCompteComptable', 'journal_compte_comptable_horodatage', 'horodater_journal_compte_comptable', 'O'],
        ['JournalCompteComptable', 'journal_compte_sans_vidage', 'refuser_vidage_journal_conserve', 'O'],
        ['JournalFacture', 'journal_facture_ajout_seul', 'proteger_journal_facture', 'O'],
        ['JournalFacture', 'journal_facture_horodatage', 'horodater_journal_facture', 'O'],
        ['JournalFacture', 'journal_facture_sans_vidage', 'refuser_vidage_facture', 'O'],
        ['JournalRegleComptable', 'journal_regle_append_only', 'interdire_changement_journal_regle', 'O'],
        ['JournalRegleComptable', 'journal_regle_comptable_horodatage', 'horodater_journal_regle_comptable', 'O'],
        ['JournalRegleComptable', 'journal_regle_sans_vidage', 'refuser_vidage_journal_conserve', 'O'],
        ['JournalSaisieChantier', 'journal_saisie_chantier_ajout_seul', 'refuser_mutation_journal_saisie', 'O'],
        ['JournalSaisieChantier', 'journal_saisie_chantier_horodatage', 'horodater_journal_saisie_chantier', 'O'],
        ['JournalSaisieChantier', 'journal_saisie_chantier_sans_vidage', 'refuser_vidage_journal_conserve', 'O'],
      ]);
    });

    // Cadrage v2, point 6 (purge chaque jour) et version 1, périmètre 2 (minuteur `unref`, qui ne retient pas le processus) ; plafond
    // du réglage : réserve RB-955-1. Lectures écartées : un minuteur qui retiendrait le processus (un arrêt propre attendrait 24 h) ;
    // un autre intervalle ; le plafond de 10 ans d'avant la réserve.
    test('purge quotidienne : bornes du réglage de 1 à 5 ans, minuteur de 24 h qui ne retient pas le processus', () => {
      assert.deepEqual([conservation.CONSERVATION_SANS_LIEN_COMPTABLE_ANS_MIN, conservation.CONSERVATION_SANS_LIEN_COMPTABLE_ANS_MAX, conservation.INTERVALLE_PURGE_CONSERVATION_MS], [1, 5, 86_400_000]);
      const minuteur = conservation.demarrerPurgeConservation();
      try {
        assert.equal(minuteur.hasRef(), false, 'minuteur unref');
      } finally {
        clearInterval(minuteur);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Classement, « maintenant » injecté
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage v2, point 2, et avis de classement, points 1 et 2 : dix ans (règle (d)) pour chaque cible listée et pour les deux
    // actions d'identité fiscale ; durée sans lien comptable (réglée à 3 ans ici, autre que la valeur par défaut) pour la
    // désactivation et la réactivation d'une fiche client, sans exercice requis (cadrage v1, périmètre 1) ; jamais pour les cibles
    // du lot C et toute autre cible ou action. Entrée du 15-08-2020 : exercice clos le 30-06-2021, échue le 01-07-2031 ; entrée du
    // 10-03-2021 : même exercice, mais 31-12-2021 plus tardif, échue le 01-01-2032. Lectures écartées par les bornes : dix ans
    // depuis la date de l'entrée (vrai dès le 16-08-2030), depuis le seul 31-12 (vrai dès le 01-01-2031 : la veille du 01-07-2031
    // est attendue fausse), depuis la seule clôture (vrai dès le 01-07-2031 pour l'entrée de mars : la veille du 01-01-2032 est
    // attendue fausse) ; dix ans sans exercice connu (vrai en 2100 pour l'entrée de 2009) ; durée sans lien de cinq ans (fausse
    // le 01-01-2024) ou depuis la date de l'entrée (vraie le 31-12-2023) ; année civile de l'entrée lue en UTC (l'entrée de
    // 23 h 30 UTC le 31-12-2020 est du 01-01-2021 à Paris : fausse le 01-06-2024) ; jour courant lu en UTC (le 01-01-2025 à
    // 00 h 00 à Paris est encore le 31-12-2024 en UTC) ; une durée sans lien qui exigerait un exercice (entrée de 2009) ; toute
    // réactivation sans lien (CONTRAT REACTIVATION : dix ans). Sous trois fuseaux de session : le résultat ne dépend que de
    // celui de la société.
    test('journal des chantiers : dix ans (règle (d)) pour chaque cible liée à la comptabilité et l’identité fiscale d’un client, durée réglée pour la désactivation et la réactivation d’une fiche client, jamais pour une cible ou une action inconnue ; entrées d’intervention sans ligne en base (lot C-a) : jamais pour une chaîne inconnue, dix ans pour un compte rendu ou une signature absents ; bornes au jour près, au fuseau de la société, sous trois fuseaux de session', async () => {
      await reglerSansLienSql(3);
      try {
        const cas = [];
        for (const [cible, action] of DIX_ANS) {
          const quoi = `${cible} ${action}`;
          cas.push(
            [`${quoi}, 15-08-2020, veille`, Q.saisie, [cible, action, '2020-08-15 10:00:00', '2031-06-30 23:59:59 Europe/Paris'], false],
            [`${quoi}, 15-08-2020, lendemain`, Q.saisie, [cible, action, '2020-08-15 10:00:00', '2031-07-01 00:00:00 Europe/Paris'], true],
            [`${quoi}, 10-03-2021, veille`, Q.saisie, [cible, action, '2021-03-10 10:00:00', '2031-12-31 23:59:59 Europe/Paris'], false],
            [`${quoi}, 10-03-2021, lendemain`, Q.saisie, [cible, action, '2021-03-10 10:00:00', '2032-01-01 00:00:00 Europe/Paris'], true],
            [`${quoi}, exercice inconnu`, Q.saisie, [cible, action, '2009-05-10 10:00:00', '2100-01-01 00:00:00 Europe/Paris'], false],
          );
        }
        for (const [cible, action] of SANS_LIEN) {
          const quoi = `${cible} ${action}`;
          cas.push(
            [`${quoi}, 15-08-2020, veille`, Q.saisie, [cible, action, '2020-08-15 10:00:00', '2023-12-31 23:59:59 Europe/Paris'], false],
            [`${quoi}, 15-08-2020, lendemain`, Q.saisie, [cible, action, '2020-08-15 10:00:00', '2024-01-01 00:00:00 Europe/Paris'], true],
            [`${quoi}, 31-12-2020 23 h 30 UTC (01-01-2021 à Paris), mi-2024`, Q.saisie, [cible, action, '2020-12-31 23:30:00', '2024-06-01 12:00:00 Europe/Paris'], false],
            [`${quoi}, 31-12-2020 23 h 30 UTC, veille`, Q.saisie, [cible, action, '2020-12-31 23:30:00', '2024-12-31 23:59:59 Europe/Paris'], false],
            [`${quoi}, 31-12-2020 23 h 30 UTC, lendemain à minuit, heure de Paris`, Q.saisie, [cible, action, '2020-12-31 23:30:00', '2025-01-01 00:00:00 Europe/Paris'], true],
            [`${quoi}, sans exercice connu, veille`, Q.saisie, [cible, action, '2009-05-10 10:00:00', '2012-12-31 23:59:59 Europe/Paris'], false],
            [`${quoi}, sans exercice connu, lendemain`, Q.saisie, [cible, action, '2009-05-10 10:00:00', '2013-01-01 00:00:00 Europe/Paris'], true],
          );
        }
        for (const [cible, action] of JAMAIS) {
          const quoi = `${cible} ${action}`;
          cas.push(
            [`${quoi}, 15-08-2020, en 2100`, Q.saisie, [cible, action, '2020-08-15 10:00:00', '2100-01-01 00:00:00 Europe/Paris'], false],
            [`${quoi}, 2009, en 2100`, Q.saisie, [cible, action, '2009-05-10 10:00:00', '2100-01-01 00:00:00 Europe/Paris'], false],
          );
        }
        // Lot C-a, identifiants passés : intervention, compte rendu et signature inexistants.
        const Q_INTERVENTION = 'SELECT "journal_saisie_echue"($1::text, $2::text, $3::text, $4::text, NULL, NULL, NULL, NULL, NULL, $5::timestamp, $6::timestamptz) AS r';
        for (const [cible, action] of INTERVENTION_JAMAIS) {
          cas.push([`${cible} ${action}, chaîne inconnue, 15-08-2020, en 2100`, Q_INTERVENTION, [cible, action, randomUUID(), randomUUID(), '2020-08-15 10:00:00', '2100-01-01 00:00:00 Europe/Paris'], false]);
        }
        for (const [cible, action] of INTERVENTION_DIX_ANS) {
          const quoi = `${cible} ${action}, absent`;
          cas.push(
            [`${quoi}, 15-08-2020, veille`, Q_INTERVENTION, [cible, action, randomUUID(), randomUUID(), '2020-08-15 10:00:00', '2031-06-30 23:59:59 Europe/Paris'], false],
            [`${quoi}, 15-08-2020, lendemain`, Q_INTERVENTION, [cible, action, randomUUID(), randomUUID(), '2020-08-15 10:00:00', '2031-07-01 00:00:00 Europe/Paris'], true],
            [`${quoi}, exercice inconnu`, Q_INTERVENTION, [cible, action, randomUUID(), randomUUID(), '2009-05-10 10:00:00', '2100-01-01 00:00:00 Europe/Paris'], false],
          );
        }
        for (const fuseau of FUSEAUX_SESSION) {
          await avecConnexion(async (cx) => {
            await cx.query(`SET TIME ZONE '${fuseau}'`);
            await verifierCas(cx, cas, `session au fuseau ${fuseau}`);
          });
        }
      } finally {
        await reglerSansLienSql(5);
      }
    });

    // QN-C4 A (cinq ans depuis le 31-12 de l'année de l'entrée) et cadrage v1, périmètre 1 (fuseau de la société, faux si invalide,
    // cinq ans sans ligne de paramètres). Jour civil du 31-12-2020, durée réglée à 3 : échue le 01-01-2024 ; à 1 an, une entrée du
    // 29-02-2024 l'est le 01-01-2026 ; à 5 ans, le plafond du réglage (réserve RB-955-1 de l'avis de l'expert-comptable sur #955),
    // celle du 15-06-2020 le 01-01-2026 (veille : le 31-12-2025 à 23 h 59). Lectures écartées : durée comptée depuis le jour
    // lui-même (vraie le 31-12-2025 pour le 29-02-2024) ; borne au 31-12 inclus (vraie le 31-12-2023 à 23 h 59) ; durée par défaut
    // autre que cinq ans ; fuseau de Paris écrit en dur (le 01-01-2024 à 05 h 00 UTC est encore le 31-12-2023 à Tahiti) ; fuseau
    // vide lu en UTC ; fuseau invalide qui lèverait une erreur ou supprimerait ; durée lue ailleurs que dans le paramètre.
    test('durée sans lien comptable : comptée depuis le 31-12 de l’année du jour, à la durée réglée (1, 3 et 5 ans, bornes comprises), cinq ans sans ligne de paramètres, au fuseau de la société (Tahiti, vide lu à Paris), jamais sous un fuseau invalide', async () => {
      const jourCas = (ans) => ({
        3: [
          ['31-12-2020, veille', Q.jour, ['2020-12-31', '2023-12-31 23:59:59 Europe/Paris'], false],
          ['31-12-2020, lendemain', Q.jour, ['2020-12-31', '2024-01-01 00:00:00 Europe/Paris'], true],
          ['01-01-2021, veille', Q.jour, ['2021-01-01', '2024-12-31 23:59:59 Europe/Paris'], false],
          ['01-01-2021, lendemain', Q.jour, ['2021-01-01', '2025-01-01 00:00:00 Europe/Paris'], true],
          ['jour nul', Q.jour, [null, '2100-01-01 00:00:00 Europe/Paris'], false],
          ['entrée 31-12-2020 23 h 30 UTC, veille', Q.sansLien, ['2020-12-31 23:30:00', '2024-12-31 23:59:59 Europe/Paris'], false],
          ['entrée 31-12-2020 23 h 30 UTC, lendemain', Q.sansLien, ['2020-12-31 23:30:00', '2025-01-01 00:00:00 Europe/Paris'], true],
        ],
        1: [
          ['29-02-2024, 31-12-2025', Q.jour, ['2024-02-29', '2025-12-31 23:59:59 Europe/Paris'], false],
          ['29-02-2024, 01-01-2026', Q.jour, ['2024-02-29', '2026-01-01 00:00:00 Europe/Paris'], true],
        ],
        5: [
          ['15-06-2020, veille', Q.jour, ['2020-06-15', '2025-12-31 23:59:59 Europe/Paris'], false],
          ['15-06-2020, lendemain', Q.jour, ['2020-06-15', '2026-01-01 00:00:00 Europe/Paris'], true],
          ['entrée 15-06-2020 10 h 00 UTC, lendemain', Q.sansLien, ['2020-06-15 10:00:00', '2026-01-01 00:00:00 Europe/Paris'], true],
        ],
      })[ans];
      try {
        for (const ans of [3, 1, 5]) {
          await reglerSansLienSql(ans);
          for (const fuseau of FUSEAUX_SESSION) {
            await avecConnexion(async (cx) => {
              await cx.query(`SET TIME ZONE '${fuseau}'`);
              await verifierCas(cx, jourCas(ans), `durée ${ans} ans, session au fuseau ${fuseau}`);
            });
          }
        }
        await reglerSansLienSql(3);
        // Sans ligne de paramètres (supprimée dans une transaction annulée) : cinq ans.
        await avecConnexion(async (cx) => {
          await cx.query('BEGIN');
          await cx.query('DELETE FROM "Parametres" WHERE "id" = \'singleton\'');
          await verifierCas(cx, [
            ['sans paramètres, 31-12-2025', Q.jour, ['2020-06-15', '2025-12-31 23:59:59 Europe/Paris'], false],
            ['sans paramètres, 01-01-2026', Q.jour, ['2020-06-15', '2026-01-01 00:00:00 Europe/Paris'], true],
            ['sans paramètres, DESACTIVATION, 01-01-2026', Q.saisie, ['CLIENT', 'DESACTIVATION', '2020-06-15 10:00:00', '2026-01-01 00:00:00 Europe/Paris'], true],
          ], 'paramètres absents');
        });
        // Fuseaux de la société (transactions annulées).
        for (const [fuseau, cas] of [
          ['Pacific/Tahiti', [
            ['Tahiti, 01-01-2024 05 h 00 UTC (31-12-2023 à Tahiti)', Q.jour, ['2020-12-31', '2024-01-01 05:00:00+00'], false],
            ['Tahiti, 01-01-2024 10 h 00 UTC (minuit à Tahiti)', Q.jour, ['2020-12-31', '2024-01-01 10:00:00+00'], true],
            // 01-01-2021 à 05 h 00 UTC : 31-12-2020 à Tahiti, échue le 01-01-2024 (Tahiti) ; à Paris, du 01-01-2021 (échue en 2025).
            ['Tahiti, entrée du 01-01-2021 05 h 00 UTC', Q.sansLien, ['2021-01-01 05:00:00', '2024-01-01 10:00:00+00'], true],
          ]],
          ['', [
            ['fuseau vide (Paris), 31-12-2023 23 h 30 UTC (01-01-2024 à Paris)', Q.jour, ['2020-12-31', '2023-12-31 23:30:00+00'], true],
            ['fuseau vide (Paris), 31-12-2023 22 h 30 UTC (23 h 30 à Paris)', Q.jour, ['2020-12-31', '2023-12-31 22:30:00+00'], false],
          ]],
          ['Fuseau/Inexistant', [
            ['fuseau invalide, jour', Q.jour, ['2000-01-01', '2100-01-01 00:00:00+00'], false],
            ['fuseau invalide, entrée', Q.sansLien, ['2000-01-01 10:00:00', '2100-01-01 00:00:00+00'], false],
            ['fuseau invalide, DESACTIVATION', Q.saisie, ['CLIENT', 'DESACTIVATION', '2000-01-01 10:00:00', '2100-01-01 00:00:00+00'], false],
            ['fuseau invalide, HEURE', Q.saisie, ['HEURE', 'CREATION', '2015-01-01 10:00:00', '2100-01-01 00:00:00+00'], false],
          ]],
        ]) {
          await avecConnexion(async (cx) => {
            await cx.query('BEGIN');
            await cx.query('UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = \'singleton\'', [fuseau]);
            await verifierCas(cx, cas, `fuseau de la société « ${fuseau} »`);
          });
        }
      } finally {
        await reglerSansLienSql(5);
      }
      assert.equal((await b.sql.query('SELECT "fuseauHoraire" FROM "CompanySettings" WHERE "id" = \'singleton\'')).rows[0].fuseauHoraire, 'Europe/Paris', 'témoin : fuseau de la société inchangé');
    });

    // Journal des factures (cadrage v2, point 3 ; RB-2, option A) : dix ans, sauf l'entrée ANNULATION d'une facture ANNULEE sans
    // avoir, jamais. Lectures écartées : RB-2 ignorée (l'entrée d'annulation de la facture sans avoir échue en 2031) ; toute
    // entrée d'une facture annulée sans avoir gardée (EMISSION de cette facture : dix ans) ; l'exception appliquée à une facture
    // annulée avec son avoir, ou à une facture non annulée (ANNULATION d'une facture émise : dix ans) ; durée sans lien ou depuis
    // la seule date de l'entrée.
    test('journal des factures : dix ans (règle (d)) ; l’entrée ANNULATION d’une facture annulée sans avoir n’est jamais supprimée, celle d’une facture annulée avec son avoir l’est à dix ans, comme toute autre entrée', async () => {
      const veille = '2031-06-30 23:59:59 Europe/Paris';
      const lendemain = '2031-07-01 00:00:00 Europe/Paris';
      const cas = [
        ['annulée sans avoir, ANNULATION, en 2100', Q.facture, [p.sans.id, 'ANNULATION', '2020-08-15 10:00:00', '2100-01-01 00:00:00 Europe/Paris'], false],
        ['annulée sans avoir, EMISSION, veille', Q.facture, [p.sans.id, 'EMISSION', '2020-08-15 10:00:00', veille], false],
        ['annulée sans avoir, EMISSION, lendemain', Q.facture, [p.sans.id, 'EMISSION', '2020-08-15 10:00:00', lendemain], true],
        ['annulée avec avoir, ANNULATION, veille', Q.facture, [p.avec.id, 'ANNULATION', '2020-08-15 10:00:00', veille], false],
        ['annulée avec avoir, ANNULATION, lendemain', Q.facture, [p.avec.id, 'ANNULATION', '2020-08-15 10:00:00', lendemain], true],
        ['émise, ANNULATION, veille', Q.facture, [p.emise.id, 'ANNULATION', '2020-08-15 10:00:00', veille], false],
        ['émise, ANNULATION, lendemain', Q.facture, [p.emise.id, 'ANNULATION', '2020-08-15 10:00:00', lendemain], true],
        ['émise, EMISSION, 10-03-2021, veille du 01-01-2032', Q.facture, [p.emise.id, 'EMISSION', '2021-03-10 10:00:00', '2031-12-31 23:59:59 Europe/Paris'], false],
        ['émise, EMISSION, 10-03-2021, 01-01-2032', Q.facture, [p.emise.id, 'EMISSION', '2021-03-10 10:00:00', '2032-01-01 00:00:00 Europe/Paris'], true],
        ['émise, EMISSION, exercice inconnu', Q.facture, [p.emise.id, 'EMISSION', '2009-05-10 10:00:00', '2100-01-01 00:00:00 Europe/Paris'], false],
      ];
      for (const fuseau of FUSEAUX_SESSION) {
        await avecConnexion(async (cx) => {
          await cx.query(`SET TIME ZONE '${fuseau}'`);
          await verifierCas(cx, cas, `session au fuseau ${fuseau}`);
        });
      }
    });

    // Journal des envois (cadrage v1, périmètre 1 ; v2, point 1) : dix ans (règle (d)) depuis l'instant de l'envoi pour une facture
    // ou un avoir, un devis, un contrat de maintenance ; jamais pour un compte rendu d'intervention ou un rapport de chantier
    // (aucune des trois colonnes). Envoi du 31-12-2020 à 23 h 30 UTC, le 01-01-2021 à Paris : exercice clos le 30-06-2021, 31-12-2021
    // plus tardif, échu le 01-01-2032. Lectures écartées : l'instant lu en UTC (31-12-2020, échu dès le 01-07-2031) ou au fuseau de
    // la session (sous Kiritimati, l'envoi du 30-06-2021 à 15 h 00 UTC serait du 01-07-2021 : exercice suivant, échu le 01-07-2032) ;
    // un envoi d'intervention ou de chantier supprimé à dix ans.
    test('journal des envois : dix ans (règle (d)) depuis l’envoi d’une facture, d’un devis ou d’un contrat de maintenance, au fuseau de la société ; aucun document, jamais (compte rendu et rapport de chantier : lot C-a)', async () => {
      const cas = [];
      for (const [quoi, documents] of [['facture', ['f', null, null]], ['devis', [null, 'd', null]], ['contrat de maintenance', [null, null, 'c']]]) {
        cas.push(
          [`${quoi}, 15-08-2020, veille`, Q.envoi, [...documents, '2020-08-15 10:00:00+00', '2031-06-30 23:59:59 Europe/Paris'], false],
          [`${quoi}, 15-08-2020, lendemain`, Q.envoi, [...documents, '2020-08-15 10:00:00+00', '2031-07-01 00:00:00 Europe/Paris'], true],
          [`${quoi}, 31-12-2020 23 h 30 UTC, 31-12-2031`, Q.envoi, [...documents, '2020-12-31 23:30:00+00', '2031-12-31 23:59:59 Europe/Paris'], false],
          [`${quoi}, 31-12-2020 23 h 30 UTC, 01-01-2032`, Q.envoi, [...documents, '2020-12-31 23:30:00+00', '2032-01-01 00:00:00 Europe/Paris'], true],
          [`${quoi}, 30-06-2021 15 h 00 UTC, 01-01-2032`, Q.envoi, [...documents, '2021-06-30 15:00:00+00', '2032-01-01 00:00:00 Europe/Paris'], true],
          [`${quoi}, exercice inconnu`, Q.envoi, [...documents, '2009-05-10 10:00:00+00', '2100-01-01 00:00:00 Europe/Paris'], false],
        );
      }
      cas.push(['aucun document, en 2100', Q.envoi, [null, null, null, '2020-08-15 10:00:00+00', '2100-01-01 00:00:00 Europe/Paris'], false]);
      for (const fuseau of FUSEAUX_SESSION) {
        await avecConnexion(async (cx) => {
          await cx.query(`SET TIME ZONE '${fuseau}'`);
          await verifierCas(cx, cas, `session au fuseau ${fuseau}`);
        });
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Gardes en base, à l'horloge réelle
    // ------------------------------------------------------------------------------------------------------------------

    // Critère observable du cadrage : « Avant l'échéance, DELETE d'une ligne de chacun des journaux est refusé par la base ; après
    // l'échéance (lignes anciennes, exercice saisi), il est admis ; UPDATE et TRUNCATE restent refusés. » Cadrage v2, point 9 :
    // messages qui disent la règle. Pour chaque journal : une modification (qui vieillirait l'entrée de vingt ans) refusée, même
    // sur une entrée échue ; une suppression non échue refusée, seule ou avec une échue (rien de supprimé) ; les échues supprimées
    // ensemble ; le vidage refusé, sans rien supprimer. Lectures écartées : une garde qui admettrait toute suppression, qui
    // refuserait encore une entrée échue, qui admettrait une modification d'une entrée échue, ou un vidage.
    const eprouverGardes = async ({ table, echues, nonEchues, modification, suppression, vidage }) => {
      for (const l of [...echues, ...nonEchues]) {
        await refuseeEnBase(`UPDATE "${table}" SET "createdAt" = "createdAt" - interval '20 years' WHERE "id" = $1`, [l.id], modification, `${table}, modification de ${decrire(l)}`);
      }
      for (const l of nonEchues) {
        await refuseeEnBase(`DELETE FROM "${table}" WHERE "id" = $1`, [l.id], suppression, `${table}, suppression de ${decrire(l)}`);
      }
      await refuseeEnBase(`DELETE FROM "${table}" WHERE "id" = ANY($1::text[])`, [[echues[0].id, nonEchues[0].id]], suppression, `${table}, suppression d’une entrée échue avec une non échue`);
      await verifierPresence(table, [...echues, ...nonEchues], [], `${table}, après les refus`);
      const erreur = await b.essaiSql([[`TRUNCATE "${table}"`, []]]);
      assert.deepEqual(erreur && [erreur.code, erreur.message], ['P0001', vidage], `${table} : vidage refusé`);
      await verifierPresence(table, [...echues, ...nonEchues], [], `${table}, après le vidage refusé`);
      const res = await b.sql.query(`DELETE FROM "${table}" WHERE "id" = ANY($1::text[])`, [echues.map((l) => l.id)]).catch((e) => assert.fail(`${table} : suppression des échues refusée : ${e.message}`));
      assert.equal(res.rowCount, echues.length, `${table} : entrées échues supprimées`);
      await verifierPresence(table, nonEchues, echues, `${table}, après la suppression des échues`);
    };

    test('journal des chantiers en base : modification et vidage refusés ; suppression admise pour une entrée à dix ans échue (exercice saisi) et pour une désactivation de fiche client de plus de cinq ans (même sans exercice), refusée avant, sans exercice connu, pour une intervention dont la chaîne n’est pas close, et pour l’identité fiscale d’un client à cinq ans ; signature absente : dix ans (lot C-a)', async () => {
      assert.equal(await valeurEnBase(), 5);
      const echues = await inserer('JournalSaisieChantier', [
        saisie('HEURE', 'CREATION', D.vieux), saisie('COUT_INTERVENTION_ACHAT', 'CREATION', D.vieux),
        saisie('CLIENT', 'DESACTIVATION', D.sansLienEchu), saisie('CLIENT', 'REACTIVATION', D.inconnu),
        saisie('INTERVENTION_SIGNATURE', 'CREATION', D.vieux),
      ]);
      const nonEchues = await inserer('JournalSaisieChantier', [
        saisie('HEURE', 'CREATION', D.recent), saisie('HEURE', 'CREATION', D.inconnu), saisie('INTERVENTION', 'CREATION', D.vieux),
        saisie('INTERVENTION_SIGNATURE', 'CREATION', D.recent), saisie('CLIENT', 'REACTIVATION', D.sansLienRecent),
        saisie('CLIENT', 'MODIFICATION_IDENTITE_FISCALE', D.sansLienEchu), saisie('CIBLE_INCONNUE', 'CREATION', D.vieux),
      ]);
      await eprouverGardes({ table: 'JournalSaisieChantier', echues, nonEchues, modification: MSG.saisieModification, suppression: MSG.saisieSuppression, vidage: MSG.vidage('JournalSaisieChantier') });
    });

    test('journal des envois en base : modification et vidage refusés ; suppression admise pour l’envoi échu d’une facture, d’un devis ou d’un contrat de maintenance, refusée avant dix ans, sans exercice connu, et pour le compte rendu d’une intervention ouverte ; rapport d’un chantier sans compte rendu signé : dix ans (lot C-a)', async () => {
      const echues = await inserer('EnvoiDocument', [
        envoi('factureId', p.emise.id, D.vieux), envoi('devisId', p.devis.id, D.vieux), envoi('contratMaintenanceId', p.contrat.id, D.vieux), envoi('chantierId', p.chantier.id, D.vieux),
      ]);
      const nonEchues = await inserer('EnvoiDocument', [
        envoi('factureId', p.emise.id, D.recent), envoi('factureId', p.emise.id, D.inconnu), envoi('interventionId', p.intervention.id, D.vieux), envoi('chantierId', p.chantier.id, D.recent),
      ]);
      await eprouverGardes({ table: 'EnvoiDocument', echues, nonEchues, modification: MSG.envoiModification, suppression: MSG.envoiSuppression, vidage: MSG.vidage('EnvoiDocument') });
    });

    test('journal des factures en base : modification et vidage refusés ; suppression admise à dix ans, refusée avant, sans exercice connu, et pour l’entrée ANNULATION d’une facture annulée sans avoir (RB-2)', async () => {
      const echues = await inserer('JournalFacture', [entreeFacture(p.emise, 'EMISSION', D.vieux), entreeFacture(p.avec, 'ANNULATION', D.vieux), entreeFacture(p.sans, 'EMISSION', D.vieux)]);
      const nonEchues = await inserer('JournalFacture', [entreeFacture(p.sans, 'ANNULATION', D.vieux), entreeFacture(p.emise, 'EMISSION', D.recent), entreeFacture(p.emise, 'EMISSION', D.inconnu)]);
      await eprouverGardes({ table: 'JournalFacture', echues, nonEchues, modification: MSG.factureModification, suppression: MSG.factureSuppression, vidage: MSG.vidageFacture });
    });

    test('journal du plan comptable en base : modification et vidage refusés ; suppression admise à dix ans, refusée avant et sans exercice connu', async () => {
      const echues = await inserer('JournalCompteComptable', [entreeCompte(D.vieux)]);
      const nonEchues = await inserer('JournalCompteComptable', [entreeCompte(D.recent), entreeCompte(D.inconnu)]);
      await eprouverGardes({ table: 'JournalCompteComptable', echues, nonEchues, modification: MSG.compteModification, suppression: MSG.compteSuppression, vidage: MSG.vidage('JournalCompteComptable') });
    });

    test('journal des règles comptables en base : modification et vidage refusés ; suppression admise à dix ans, refusée avant et sans exercice connu', async () => {
      const echues = await inserer('JournalRegleComptable', [entreeRegle(D.vieux)]);
      const nonEchues = await inserer('JournalRegleComptable', [entreeRegle(D.recent), entreeRegle(D.inconnu)]);
      await eprouverGardes({ table: 'JournalRegleComptable', echues, nonEchues, modification: MSG.regleModification, suppression: MSG.regleSuppression, vidage: MSG.vidage('JournalRegleComptable') });
    });

    // Lot K-2c (migration 20261222120000 ; réponse de Nelson à Q-981-4, « Dix ans, comme les factures » ; C5) : un passage terminé
    // ne se modifie plus, quel que soit son âge ; un passage en cours ne reçoit que sa fin, son statut et son bilan (témoin admis),
    // jamais ce qui l'identifie (jour, déclenchement, clé du jour, auteur, début, identifiant) ; il ne se supprime qu'à dix ans
    // depuis son début (règle (d)), jamais sans exercice connu, quel que soit son jour ; une suppression qui mêle un passage échu
    // et un passage non échu est refusée entière ; la table ne se vide pas. Lectures écartées : un passage terminé corrigé après
    // coup (son bilan ne prouverait plus rien) ; un début reculé pour avancer la purge ; une suppression comptée depuis `jour` ;
    // la durée sans lien comptable de K-2a (le passage de six ans partirait) ; un vidage admis.
    test('passages de la facturation automatique en base (K-2c) : passage terminé non modifiable ; passage en cours limité à sa fin, son statut et son bilan ; suppression admise à dix ans depuis le début, refusée avant, sans exercice connu, quel que soit le jour ; vidage refusé', async () => {
      const TABLE = 'ExecutionFacturationAutomatique';
      const { rows: declencheurs } = await b.sql.query(`SELECT t.tgname::text AS nom, f.proname::text AS fonction, t.tgenabled::text AS etat
        FROM pg_trigger t JOIN pg_proc f ON f.oid = t.tgfoid WHERE NOT t.tgisinternal AND t.tgrelid = $1::regclass ORDER BY 1`, [`"${TABLE}"`]);
      assert.deepEqual(declencheurs.map((d) => [d.nom, d.etat]), [['passage_facturation_automatique_protege', 'O'], ['passage_facturation_automatique_sans_vidage', 'O']], 'déclencheurs actifs, sous leurs noms');
      assert.equal(declencheurs[0].fonction, 'proteger_passage_facturation_automatique');
      const jourDe = (horodatage) => horodatage.slice(0, 10);
      const echues = await inserer(TABLE, [
        passageFacturation(jourDe(D.vieux), { debut: D.vieux }),
        passageFacturation(`${Y - 1}-06-15`, { debut: D.vieux, fin: null, statut: 'EN_COURS' }),
      ]);
      const nonEchues = await inserer(TABLE, [
        passageFacturation(jourDe(D.recent), { debut: D.recent }), passageFacturation(jourDe(D.inconnu), { debut: D.inconnu }),
        passageFacturation(jourDe(D.vieux), { debut: D.recent }), passageFacturation(jourDe(D.sansLienEchu), { debut: D.sansLienEchu }),
        passageFacturation(jourDe(D.recent), { debut: D.recent, fin: null, statut: 'EN_COURS' }),
      ]);
      const tous = [...echues, ...nonEchues];
      for (const l of tous.filter((x) => x.statut !== 'EN_COURS')) {
        for (const set of ['"facturesEmises" = "facturesEmises" + 1', '"statut" = \'ECHEC\'', '"fin" = "fin" + interval \'1 minute\'', '"debut" = "debut" - interval \'20 years\'']) {
          await refuseeEnBase(`UPDATE "${TABLE}" SET ${set} WHERE "id" = $1`, [l.id], MSG.passageTermine, `${TABLE}, modification (${set}) de ${decrire(l)}`);
        }
      }
      for (const l of tous.filter((x) => x.statut === 'EN_COURS')) {
        assert.equal(await b.essaiSql([[`UPDATE "${TABLE}" SET "fin" = CURRENT_TIMESTAMP, "statut" = 'ECHEC', "facturesEmises" = 1,
          "periodesRefusees" = '[{"motif":"TEST"}]'::jsonb, "erreurs" = '[{"message":"TEST"}]'::jsonb WHERE "id" = $1`, [l.id]]]), null, `${decrire(l)} : fin, statut et bilan admis`);
        for (const set of ['"debut" = "debut" - interval \'20 years\'', '"jour" = "jour" - 1', '"auteurId" = \'un-autre\'', '"auteurNom" = \'Un autre\'', `"id" = '${randomUUID()}'`,
          `"declenchement" = 'AUTOMATIQUE', "cleJourAutomatique" = to_char("jour", 'YYYY-MM-DD'), "auteurId" = '00000000-0000-4000-8000-000000000001'`]) {
          await refuseeEnBase(`UPDATE "${TABLE}" SET ${set} WHERE "id" = $1`, [l.id], MSG.passageIdentite, `${TABLE}, modification (${set}) de ${decrire(l)}`);
        }
      }
      for (const l of nonEchues) await refuseeEnBase(`DELETE FROM "${TABLE}" WHERE "id" = $1`, [l.id], MSG.passageSuppression, `${TABLE}, suppression de ${decrire(l)}`);
      await refuseeEnBase(`DELETE FROM "${TABLE}" WHERE "id" = ANY($1::text[])`, [[echues[0].id, nonEchues[0].id]], MSG.passageSuppression, `${TABLE}, suppression d’un passage échu avec un non échu`);
      await verifierPresence(TABLE, tous, [], `${TABLE}, après les refus`);
      // Vidage refusé : le message nomme la table (son texte, « ses lignes ne se suppriment pas », est celui des pièces : voir le
      // compte rendu des tests).
      const vidage = await b.essaiSql([[`TRUNCATE "${TABLE}"`, []]]);
      assert.equal(vidage?.code, 'P0001', `${TABLE} : vidage refusé par un déclencheur (${JSON.stringify(vidage)})`);
      assert.match(vidage.message, new RegExp(`^Vidage de « ${TABLE} » interdit \\(TRUNCATE\\)`));
      await verifierPresence(TABLE, tous, [], `${TABLE}, après le vidage refusé`);
      const res = await b.sql.query(`DELETE FROM "${TABLE}" WHERE "id" = ANY($1::text[])`, [echues.map((l) => l.id)]).catch((e) => assert.fail(`${TABLE} : suppression des échus refusée : ${e.message}`));
      assert.equal(res.rowCount, echues.length, `${TABLE} : passages échus supprimés, en cours compris`);
      await verifierPresence(TABLE, nonEchues, echues, `${TABLE}, après la suppression des échus`);
    });

    // B1 du contrôle avant le code de K-2c : la conservation d'un passage se compte depuis le jour civil de son début au fuseau de
    // la société (horodatage UTC converti), et non depuis sa date UTC ni depuis la colonne `jour` (date civile, qu'une conversion
    // depuis UTC ferait reculer d'un jour sous un fuseau négatif). Fuseau de la Martinique (UTC−4), exercices clos le 30-06 :
    //  - fonction, « maintenant » injecté : un passage commencé le 01-01-2027 à 00 h 10, heure locale (04 h 10 UTC), relève de
    //    l'année 2027 (échéance au lendemain du 31-12-2037 : non échu le 01-01-2037 ni le 31-12-2037 au soir, heure locale ; échu
    //    le 01-01-2038) ; commencé le 31-12-2026 à 23 h 50, heure locale (03 h 50 UTC le 01-01-2027), il relève de l'exercice clos
    //    le 30-06-2027 et de l'année 2026 (échu dès le 01-07-2037) ;
    //  - purge réelle et suppression en base, au bord du jour : un passage commencé à 23 h 50, heure locale, la veille du bord, est
    //    purgé ; un passage commencé à 00 h 10, heure locale, le jour du bord, reste. Le bord se déduit du jour local : au second
    //    semestre, la conservation des passages de l'année (A − 11) est échue et celle de l'année (A − 10) ne l'est pas (bord au
    //    01-01) ; au premier semestre, le bord est au 01-07 de l'année (A − 11).
    // Lectures écartées : le jour UTC du début (le passage de 23 h 50 resterait) ; la colonne `jour` lue comme un horodatage UTC
    // (le passage de 00 h 10 partirait) ; le fuseau de Paris au lieu de celui de la société ; « maintenant » lu en UTC.
    test('passages de la facturation automatique, fuseau de la Martinique (B1 du contrôle de K-2c) : conservation comptée depuis le jour local du début, et non sa date UTC ni la colonne « jour » ; purge et suppression en base au même bord', async () => {
      const TABLE = 'ExecutionFacturationAutomatique';
      const { rows: [societe] } = await b.sql.query('SELECT "fuseauHoraire" FROM "CompanySettings" WHERE "id" = \'singleton\'');
      await b.sql.query('UPDATE "CompanySettings" SET "fuseauHoraire" = \'America/Martinique\' WHERE "id" = \'singleton\'');
      try {
        const echue = async (debut, maintenant) => (await b.sql.query('SELECT "conservation_dix_ans_echue"($1::timestamp, $2::timestamptz) AS r', [debut, maintenant])).rows[0].r;
        const cas = [
          ['2027-01-01 04:10:00', '2037-01-01 12:00:00-04', false, '00 h 10 locale le 01-01-2027, lu le 01-01-2037'],
          ['2027-01-01 04:10:00', '2037-07-01 12:00:00-04', false, '00 h 10 locale le 01-01-2027, lu le 01-07-2037 (écarte la colonne « jour » lue en UTC)'],
          ['2027-01-01 04:10:00', '2037-12-31 23:30:00-04', false, '00 h 10 locale le 01-01-2027, lu le 31-12-2037 au soir, heure locale (écarte « maintenant » lu en UTC)'],
          ['2027-01-01 04:10:00', '2038-01-01 00:30:00-04', true, '00 h 10 locale le 01-01-2027, lu le 01-01-2038'],
          ['2027-01-01 03:50:00', '2037-06-30 23:30:00-04', false, '23 h 50 locale le 31-12-2026, lu le 30-06-2037'],
          ['2027-01-01 03:50:00', '2037-07-01 00:30:00-04', true, '23 h 50 locale le 31-12-2026, lu le 01-07-2037 (écarte la date UTC du début)'],
        ];
        const ecarts = [];
        for (const [debut, maintenant, attendu, quoi] of cas) {
          const r = await echue(debut, maintenant);
          if (r !== attendu) ecarts.push(`${quoi} : ${r}, ${attendu} attendu`);
        }
        assert.deepEqual(ecarts, [], 'fonction, « maintenant » injecté');

        // Bord du jour : ni dans les cinq minutes qui précèdent un 01-01 ou un 01-07 à la Martinique (le bord changerait en cours).
        let local;
        for (;;) {
          ({ rows: [local] } = await b.sql.query(`SELECT to_char(CURRENT_TIMESTAMP AT TIME ZONE 'America/Martinique', 'YYYY-MM-DD') AS jour,
            extract(epoch FROM date_trunc('day', CURRENT_TIMESTAMP AT TIME ZONE 'America/Martinique') + interval '1 day' - (CURRENT_TIMESTAMP AT TIME ZONE 'America/Martinique'))::float8 AS reste`));
          if (!['06-30', '12-31'].includes(local.jour.slice(5)) || local.reste > 300) break;
          await new Promise((fin) => setTimeout(fin, (local.reste + 2) * 1000));
        }
        const Ym = Number(local.jour.slice(0, 4));
        const secondSemestre = Number(local.jour.slice(5, 7)) >= 7;
        const [veilleDuBord, bord] = secondSemestre ? [`${Ym - 11}-12-31`, `${Ym - 10}-01-01`] : [`${Ym - 11}-06-30`, `${Ym - 11}-07-01`];
        // `jour` : jour local du début, comme l'écrit le passage.
        const avantBord = passageFacturation(veilleDuBord, { debut: `${bord} 03:50:00`, fin: `${bord} 03:55:00` });
        const apresBord = passageFacturation(bord, { debut: `${bord} 04:10:00`, fin: `${bord} 04:15:00` });
        await inserer(TABLE, [avantBord, apresBord]);
        const { rows: [maintenant] } = await b.sql.query(`SELECT "conservation_dix_ans_echue"($1::timestamp) AS avant, "conservation_dix_ans_echue"($2::timestamp) AS apres`, [avantBord.debut, apresBord.debut]);
        assert.deepEqual([maintenant.avant, maintenant.apres], [true, false], `bord du ${bord} : 23 h 50 la veille, échu ; 00 h 10, non échu`);
        await refuseeEnBase(`DELETE FROM "${TABLE}" WHERE "id" = $1`, [apresBord.id], MSG.passageSuppression, 'suppression du passage de 00 h 10');
        assert.equal(await b.essaiSql([[`DELETE FROM "${TABLE}" WHERE "id" = $1`, [avantBord.id]]]), null, 'suppression du passage de 23 h 50 : admise (essai annulé)');
        const supprimees = await purger();
        assert.equal(supprimees[TABLE], 1, `un passage purgé : ${JSON.stringify(supprimees)}`);
        await verifierPresence(TABLE, [apresBord], [avantBord], `purge au bord du ${bord}, fuseau de la Martinique`);
      } finally {
        await b.sql.query('UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = \'singleton\'', [societe.fuseauHoraire]);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Purge
    // ------------------------------------------------------------------------------------------------------------------

    // Jeu commun : pour chaque table, les entrées échues et celles qui restent (cadrage v2, points 2, 3 et 5 ; v1, périmètre 1).
    const jeuDePurge = () => {
      const jeu = {
        // Lot C-a : comptes rendus d'abord (aucun ici ; conservation-interventions.test.mjs les éprouve).
        InterventionRapport: { purgees: [], gardees: [] },
        JournalSaisieChantier: { purgees: [], gardees: [] },
        JournalFacture: { purgees: [], gardees: [] },
        EnvoiDocument: { purgees: [], gardees: [] },
        // Lot K-2d : après les envois (ordre de la purge).
        TransmissionFacture: { purgees: [], gardees: [] },
        JournalCompteComptable: { purgees: [], gardees: [] },
        JournalRegleComptable: { purgees: [], gardees: [] },
        ExecutionGenerationVisites: { purgees: [], gardees: [] },
        ExecutionFacturationAutomatique: { purgees: [], gardees: [] },
      };
      const s = jeu.JournalSaisieChantier;
      for (const [cible, action] of DIX_ANS) {
        s.purgees.push(saisie(cible, action, D.vieux));
        s.gardees.push(saisie(cible, action, D.recent), saisie(cible, action, D.inconnu));
      }
      for (const [cible, action] of SANS_LIEN) {
        s.purgees.push(saisie(cible, action, D.sansLienEchu), saisie(cible, action, D.inconnu));
        s.gardees.push(saisie(cible, action, D.sansLienRecent));
      }
      for (const [cible, action] of JAMAIS_INSERABLES) s.gardees.push(saisie(cible, action, D.vieux), saisie(cible, action, D.inconnu));
      // Lot C-a : intervention inconnue, jamais ; compte rendu et signature absents, dix ans depuis l'entrée.
      for (const [cible, action] of INTERVENTION_JAMAIS) s.gardees.push(saisie(cible, action, D.vieux), saisie(cible, action, D.inconnu));
      for (const [cible, action] of INTERVENTION_DIX_ANS) {
        s.purgees.push(saisie(cible, action, D.vieux));
        s.gardees.push(saisie(cible, action, D.recent), saisie(cible, action, D.inconnu));
      }
      // Dix ans, et non la durée sans lien, pour une réactivation de contrat et une identité fiscale de plus de cinq ans.
      s.gardees.push(saisie('CONTRAT', 'REACTIVATION', D.sansLienEchu), saisie('CLIENT', 'CHANGEMENT_PAYS_FACTURATION', D.sansLienEchu));
      const f = jeu.JournalFacture;
      f.purgees.push(entreeFacture(p.emise, 'EMISSION', D.vieux), entreeFacture(p.sans, 'EMISSION', D.vieux), entreeFacture(p.avec, 'ANNULATION', D.vieux), entreeFacture(p.emise, 'ANNULATION', D.vieux));
      f.gardees.push(entreeFacture(p.sansPurge, 'ANNULATION', D.vieux), entreeFacture(p.emise, 'EMISSION', D.recent), entreeFacture(p.emise, 'EMISSION', D.inconnu));
      const e = jeu.EnvoiDocument;
      // Lot C-a : rapport d'un chantier sans compte rendu signé, dix ans depuis l'envoi ; compte rendu d'une intervention à
      // planifier (chaîne ouverte), jamais.
      e.purgees.push(envoi('factureId', p.avec.id, D.vieux), envoi('devisId', p.devis.id, D.vieux), envoi('contratMaintenanceId', p.contrat.id, D.vieux), envoi('chantierId', p.chantier.id, D.vieux));
      e.gardees.push(envoi('interventionId', p.intervention.id, D.vieux), envoi('chantierId', p.chantier.id, D.recent), envoi('factureId', p.emise.id, D.recent), envoi('devisId', p.devis.id, D.inconnu));
      // Lot K-2d : dix ans depuis la plus tardive de la saisie et de l'annulation. Lectures écartées : compter depuis la seule saisie
      // (la transmission saisie il y a douze ans et annulée il y a dix ans partirait) ; supprimer sans exercice connu.
      const t = jeu.TransmissionFacture;
      t.purgees.push(transmission(p.emise, D.vieux), transmission(p.avec, D.vieux, `${Y - 12}-09-01 10:00:00`));
      t.gardees.push(transmission(p.emise, D.recent), transmission(p.emise, D.inconnu), transmission(p.emise, D.vieux, D.recent));
      jeu.JournalCompteComptable.purgees.push(entreeCompte(D.vieux));
      jeu.JournalCompteComptable.gardees.push(entreeCompte(D.recent), entreeCompte(D.inconnu));
      jeu.JournalRegleComptable.purgees.push(entreeRegle(D.vieux));
      jeu.JournalRegleComptable.gardees.push(entreeRegle(D.recent), entreeRegle(D.inconnu));
      // Passages : durée sans lien depuis `jour`, sans condition sur `fin` (cadrage v2, point 5). Lectures écartées : compter depuis
      // `debut` (le passage de jour ancien et de début récent resterait, celui de jour récent et de début ancien partirait) ; ne
      // supprimer qu'un passage terminé (le passage en cours ancien resterait).
      const v = jeu.ExecutionGenerationVisites;
      v.purgees.push(
        passage(`${Y - 6}-06-15`),
        passage(`${Y - 6}-12-31`, { fin: null, statut: 'EN_COURS' }),
        passage(`${Y - 6}-03-01`, { debut: `${Y}-01-02 06:00:00`, fin: `${Y}-01-02 06:05:00` }),
      );
      v.gardees.push(passage(`${Y - 5}-01-01`), passage(`${Y - 5}-06-15`, { debut: `${Y - 8}-06-15 06:00:00`, fin: `${Y - 8}-06-15 06:05:00` }));
      // Lot K-2c : passages de la facturation automatique, dix ans (règle (d)) depuis leur début, sans condition sur leur statut.
      // Lectures écartées : compter depuis `jour` (le passage de jour récent et de début ancien resterait, celui de jour ancien et
      // de début récent partirait) ; ne supprimer qu'un passage terminé (le passage en cours ancien resterait) ; garder la durée
      // sans lien comptable de K-2a (le passage de six ans partirait) ; supprimer sans exercice connu.
      const fa = jeu.ExecutionFacturationAutomatique;
      const jourDe = (horodatage) => horodatage.slice(0, 10);
      fa.purgees.push(
        passageFacturation(jourDe(D.vieux), { debut: D.vieux }),
        passageFacturation(jourDe(D.vieux), { debut: D.vieux, fin: null, statut: 'EN_COURS' }),
        passageFacturation(`${Y - 1}-06-15`, { debut: D.vieux }),
      );
      fa.gardees.push(
        passageFacturation(jourDe(D.recent), { debut: D.recent }),
        passageFacturation(jourDe(D.inconnu), { debut: D.inconnu }),
        passageFacturation(jourDe(D.vieux), { debut: D.recent }),
        passageFacturation(jourDe(D.sansLienEchu), { debut: D.sansLienEchu }),
      );
      return jeu;
    };
    const insererJeu = async (jeu) => {
      for (const [table, { purgees, gardees }] of Object.entries(jeu)) await inserer(table, [...purgees, ...gardees]);
    };
    const verifierJeu = async (jeu, quoi, { tablesEnPanne = [] } = {}) => {
      for (const [table, { purgees, gardees }] of Object.entries(jeu)) {
        if (tablesEnPanne.includes(table)) await verifierPresence(table, [...purgees, ...gardees], [], `${quoi}, table en panne`);
        else await verifierPresence(table, gardees, purgees, quoi);
      }
    };

    // Cadrage v2, point 6, et v1, périmètre 2 : la purge supprime, table par table, les entrées que le classement dit échues, et
    // elles seules ; elle rend le nombre supprimé par table ; une seconde purge ne supprime plus rien. RB-2 : après la purge,
    // l'export comptable date toujours la contre-passation de la facture annulée sans avoir du jour de son entrée ANNULATION, et non
    // de la date d'émission. Lectures écartées : une purge qui ignorerait une table, qui supprimerait une entrée gardée (exercice
    // inconnu, intervention, durée non échue), ou qui compterait mal.
    test('purgerDonneesEchues supprime exactement les entrées échues des six tables, garde les autres, rend le nombre supprimé par table ; l’export comptable garde la date de la contre-passation d’une facture annulée sans avoir', async () => {
      assert.equal(await valeurEnBase(), 5);
      await purger();
      const jeu = jeuDePurge();
      await insererJeu(jeu);
      const supprimees = await purger();
      assert.deepEqual(supprimees, Object.fromEntries(Object.entries(jeu).map(([table, { purgees }]) => [table, purgees.length])), 'nombre supprimé par table');
      assert.deepEqual(supprimees, { InterventionRapport: 0, JournalSaisieChantier: 18, JournalFacture: 4, EnvoiDocument: 4, TransmissionFacture: 2, JournalCompteComptable: 1, JournalRegleComptable: 1, ExecutionGenerationVisites: 3, ExecutionFacturationAutomatique: 3 }, 'témoin : nombres écrits en dur');
      // Lot C-a : ordre des tables (comptes rendus, puis journal des chantiers, puis envois), celui du résultat. Lot K-2d : les
      // transmissions notées hors d'Iris suivent les envois.
      assert.deepEqual(Object.keys(supprimees), ['InterventionRapport', 'JournalSaisieChantier', 'JournalFacture', 'EnvoiDocument', 'TransmissionFacture', 'JournalCompteComptable', 'JournalRegleComptable', 'ExecutionGenerationVisites', 'ExecutionFacturationAutomatique'], 'ordre de la purge');
      await verifierJeu(jeu, 'après la purge');
      assert.deepEqual(await purger(), Object.fromEntries(Object.keys(jeu).map((table) => [table, 0])), 'une seconde purge ne supprime rien');

      const facture = (await b.sql.query('SELECT "numero" FROM "Facture" WHERE "id" = $1', [p.sansPurge.id])).rows[0];
      const csv = await b.request(b.app).get('/api/factures/export-comptable.csv').set(b.par('SA'));
      assert.equal(csv.status, 200, csv.text);
      const lignes = csv.text.split('\n').filter((l) => l.includes(`Annulation facture ${facture.numero} `));
      assert.ok(lignes.length > 0, `contre-passation de ${facture.numero} absente de l’export`);
      for (const ligne of lignes) assert.equal(ligne.split(';')[1], `"${Y - 12}0801"`, `contre-passation datée du jour de l’entrée ANNULATION : ${ligne}`);
    });

    // Cadrage v2, point 6 (au démarrage) et v1, périmètre 2 (« un échec n'arrête pas le démarrage »). Lectures écartées : un
    // démarrage qui ne purgerait que le journal des paramètres et des droits (purge d'avant le lot) ; un démarrage qui
    // échouerait avec la purge.
    test('au démarrage (initDb), la purge supprime les entrées échues des six tables ; une purge en échec n’arrête pas le démarrage', async () => {
      const jeu = jeuDePurge();
      await insererJeu(jeu);
      await serveur.initDb();
      await verifierJeu(jeu, 'après initDb');
      const second = jeuDePurge();
      await insererJeu(second);
      await poserPanne(['JournalSaisieChantier']);
      try {
        await serveur.initDb();
      } finally {
        await retirerPanne(['JournalSaisieChantier']);
      }
      await verifierJeu(second, 'initDb, journal des chantiers en panne', { tablesEnPanne: ['JournalSaisieChantier'] });
      await purger();
      await verifierJeu(second, 'purge suivante');
    });

    // Cadrage v2, point 6, et code (« une erreur par table n'arrête pas les autres », AggregateError à la fin). Deux tables en
    // panne, la première de toutes (journal des paramètres et des droits) et la première des journaux (journal des chantiers) :
    // les autres sont purgées, l'erreur nomme les deux. Lectures écartées : une purge qui s'arrêterait à la première erreur ; une
    // erreur avalée (un appelant croirait la purge faite).
    test('une table en échec n’empêche pas la purge des autres : erreur levée à la fin, avec un échec par table ; la purge suivante rattrape', async () => {
      const jeu = jeuDePurge();
      await insererJeu(jeu);
      const enPanne = ['JournalAdministration', 'JournalSaisieChantier'];
      await poserPanne(enPanne);
      try {
        await assert.rejects(purger(), (erreur) => {
          assert.ok(erreur instanceof AggregateError, `AggregateError attendue : ${erreur}`);
          assert.deepEqual(erreur.errors.map((e) => /TEST panne de la table (\w+)/.exec(String(e?.message))?.[1]).sort(), enPanne);
          return true;
        });
      } finally {
        await retirerPanne(enPanne);
      }
      await verifierJeu(jeu, 'tables en panne', { tablesEnPanne: ['JournalSaisieChantier'] });
      const rattrapage = await purger();
      assert.equal(rattrapage.JournalSaisieChantier, jeu.JournalSaisieChantier.purgees.length, 'rattrapage du journal des chantiers');
      await verifierJeu(jeu, 'après le rattrapage');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Route du réglage
    // ------------------------------------------------------------------------------------------------------------------

    const regler = (corps, auth = b.par('SA')) => b.appeler('put', ROUTE, corps, auth);
    const entreesDuReglage = async () => (await b.sql.query(`SELECT "id", "domaine", "type", "action", "avant", "apres", "auteurId", "auteurNom"
      FROM "JournalAdministration" WHERE "type" = 'CONSERVATION_JOURNAL' AND "apres" ? 'conservationSansLienComptableAns' ORDER BY "createdAt", "id"`)).rows;

    // Cadrage v1, périmètre 3, et v2, point 8 : super administrateur, entier de 1 à 10 au cadrage, ramené de 1 à 5 par la réserve
    // RB-955-1 de l'avis de l'expert-comptable sur #955 (choix par défaut, à confirmer), journalisé (REGLAGES / CONSERVATION_JOURNAL
    // / MODIFICATION, avant et après), GET qui rend la valeur (lue aussi par l'administrateur). Valeurs envoyées en nombre ou en
    // chaîne de chiffres (formulaire de l'écran), les deux bornes comprises (1 en nombre, 5 en chaîne). Lectures écartées : une
    // valeur non enregistrée ou non rendue ; une borne exclue (1 ou 5 refusés) ; une entrée sans avant ou sans auteur ; une entrée
    // écrite quand la valeur ne change pas.
    test('le super administrateur règle la durée sans lien comptable (1 à 5, bornes comprises, nombre ou chaîne de chiffres) : réponse, valeur en base, entrée REGLAGES / CONSERVATION_JOURNAL / MODIFICATION avec avant et après ; aucune entrée si la valeur ne change pas ; la lecture du journal rend la valeur, à l’administrateur aussi', async () => {
      assert.equal(await valeurEnBase(), 5);
      assert.equal((await b.ok(b.appeler('get', '/journal-administration'))).conservationSansLienComptableAns, 5, 'lecture : cinq ans à l’installation');
      try {
        let precedent = 5;
        for (const [envoye, attendu] of [[3, 3], ['2', 2], [1, 1], ['5', 5], ['4', 4]]) {
          const avant = await entreesDuReglage();
          const res = await regler({ ans: envoye });
          assert.deepEqual([res.status, res.body], [200, { conservationSansLienComptableAns: attendu }], `${JSON.stringify(envoye)} : ${JSON.stringify(res.body)}`);
          assert.equal(await valeurEnBase(), attendu, `${JSON.stringify(envoye)} : valeur en base`);
          const apres = await entreesDuReglage();
          assert.equal(apres.length, avant.length + 1, `${JSON.stringify(envoye)} : une entrée`);
          const { id, ...entree } = apres.at(-1);
          assert.ok(id);
          assert.deepEqual(entree, {
            domaine: 'REGLAGES', type: 'CONSERVATION_JOURNAL', action: 'MODIFICATION',
            avant: { conservationSansLienComptableAns: precedent }, apres: { conservationSansLienComptableAns: attendu },
            auteurId: b.secours.id, auteurNom: entree.auteurNom,
          }, `${JSON.stringify(envoye)} : entrée du journal`);
          assert.ok(entree.auteurNom.trim(), 'auteur nommé');
          precedent = attendu;
        }
        const avant = await entreesDuReglage();
        const meme = await regler({ ans: 4 });
        assert.deepEqual([meme.status, meme.body], [200, { conservationSansLienComptableAns: 4 }]);
        assert.deepEqual(await entreesDuReglage(), avant, 'valeur inchangée : aucune entrée');
        for (const code of ['SA', 'AD', 'DIR']) {
          assert.equal((await b.ok(b.appeler('get', '/journal-administration', undefined, b.par(code)))).conservationSansLienComptableAns, 4, `lecture par ${code}`);
        }
      } finally {
        await b.ok(regler({ ans: 5 }));
      }
    });

    // Cadrage v1, périmètre 3 (« entier de 1 à 10, sinon 400 ») et critère observable (« refuse 0, 11, 2,5 et un texte ») ; plafond
    // ramené à 5 ans par la réserve RB-955-1 de l'avis de l'expert-comptable sur #955 (message « … de 1 à 5. »). Chaque refus au
    // message exact, sans aucune écriture (empreinte de toute la base). Lectures écartées : le plafond resté à 10 (6 et 10 admis,
    // en nombre ou en chaîne) ; un message qui annoncerait encore « de 1 à 10 » ; un arrondi de 2,5 ; une lecture de « 5 ans » par
    // parseInt ; une chaîne vide lue comme 0 puis refusée sur un autre message ; true lu comme 1 ; une notation exponentielle
    // (« 3e0 », 3 pour Number) ou un tableau acceptés ; une valeur absente qui garderait la valeur actuelle avec 200.
    test('valeurs refusées (0, 6, 10, 11, -1, 2,5, « 6 », « 10 », « 2,5 », « 5 ans », « 3e0 », vide, nul, booléen, tableau, objet, absente) : 400 au message exact « de 1 à 5 », sans écriture', async () => {
      for (const [quoi, corps] of [
        ['0', { ans: 0 }], ['6', { ans: 6 }], ['10', { ans: 10 }], ['11', { ans: 11 }], ['-1', { ans: -1 }], ['« -1 »', { ans: '-1' }], ['2.5', { ans: 2.5 }],
        ['« 2,5 »', { ans: '2,5' }], ['« 2.5 »', { ans: '2.5' }], ['« 5 ans »', { ans: '5 ans' }], ['« 3e0 »', { ans: '3e0' }], ['« 6 »', { ans: '6' }],
        ['« 10 »', { ans: '10' }], ['« 11 »', { ans: '11' }], ['« 0 »', { ans: '0' }],
        ['chaîne vide', { ans: '' }], ['espaces', { ans: '  ' }], ['nul', { ans: null }], ['vrai', { ans: true }], ['faux', { ans: false }],
        ['tableau', { ans: [5] }], ['objet', { ans: { ans: 5 } }], ['absente', {}], ['autre clé', { jours: 5 }],
      ]) {
        await b.refuse(() => regler(corps), 400, MSG.duree, quoi);
      }
      assert.equal(await valeurEnBase(), 5);
    });

    // Cadrage v1, périmètre 3 (super administrateur seul, comme la durée du journal) et critère observable (« 403 pour un
    // administrateur, 401 pour une clé »). Chaque refus sans écriture. Lectures écartées : une garde requireAdmin (l'administrateur
    // et le directeur passeraient) ; une route ouverte aux clés d'intégration ou sous /api/v1.
    test('droits : administrateur, administrateur aussi commercial, directeur, assistantes et autres types 403 ; sans session et par une clé d’intégration 401 ; aucune route sous /api/v1 ; la route générale des paramètres ne la change pas ; rien d’écrit', async () => {
      for (const code of [...ADMINISTRATION.filter((c) => c !== 'SA'), ...ASSISTANTES, ...AUTRES_TYPES]) {
        await b.refuse(() => regler({ ans: 3 }, b.par(code)), 403, MSG.superAdmin, code);
      }
      await b.refuse(() => regler({ ans: 3 }, null), 401, REFUS.authentification, 'sans session');
      const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
      const cle = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé conservation ${b.suffixe()}`, scopes }), 201);
      await b.refuse(() => regler({ ans: 3 }, b.entete(cle.apiKey)), 401, REFUS.session, 'clé d’intégration');
      await b.refuse(() => b.request(b.app).put(`/api/v1${ROUTE}`).set(b.entete(cle.apiKey)).send({ ans: 3 }), 404, undefined, 'clé d’intégration, /api/v1');
      // Aucun autre chemin d'écriture : PUT /api/parametres (administration, requireAdmin) lit ses champs par liste fermée ; la
      // durée sans lien comptable n'y est pas, et y reste sans effet, pour l'administrateur comme pour le super administrateur.
      // Lecture écartée : un réglage réservé au super administrateur, et journalisé à part, modifiable par l'administrateur au
      // détour de la route générale des paramètres.
      const avantParametres = await entreesDuReglage();
      for (const code of ['AD', 'SA']) {
        await b.appeler('put', '/parametres', { conservationSansLienComptableAns: 1 }, b.par(code));
        assert.equal(await valeurEnBase(), 5, `PUT /api/parametres par ${code} : durée inchangée`);
      }
      assert.deepEqual(await entreesDuReglage(), avantParametres, 'PUT /api/parametres : aucune entrée du réglage');
      assert.equal(await valeurEnBase(), 5);
    });

    // Cadrage v1, périmètre 3 (« suivi d'une purge ») et v2, point 6. Désactivation de fiche client et passage de (année − 4) :
    // gardés à 5 et à 4 ans (échus le 01-01 de l'an prochain), purgés à 3 ans ; ceux de (année − 3) gardés à 3 ans. Une heure et
    // une identité fiscale de (année − 4), à dix ans, restent. Lectures écartées : un réglage sans purge (rejouée seulement le
    // lendemain) ; une borne décalée d'un an ; une réduction qui purgerait aussi les entrées liées à la comptabilité.
    // Lot K-2c : les passages de la facturation automatique, conservés dix ans (« Dix ans, comme les factures »), ne suivent plus
    // ce réglage : ceux de (année − 4), commencés ce jour-là, restent à 3 ans. Lecture écartée : la durée sans lien comptable de
    // K-2a (V-K2-8), comptée depuis le jour ou depuis le début.
    test('un changement de durée purge aussitôt les entrées devenues échues, et elles seules : à 4 ans rien, à 3 ans les désactivations et passages de la génération des visites de quatre ans ; les entrées à dix ans et les passages de la facturation automatique restent', async () => {
      assert.equal(await valeurEnBase(), 5);
      const quatreAns = await inserer('JournalSaisieChantier', [saisie('CLIENT', 'DESACTIVATION', `${Y - 4}-06-15 10:00:00`), saisie('CLIENT', 'REACTIVATION', `${Y - 4}-01-01 10:00:00`)]);
      const troisAns = await inserer('JournalSaisieChantier', [saisie('CLIENT', 'DESACTIVATION', `${Y - 3}-06-15 10:00:00`)]);
      const dixAns = await inserer('JournalSaisieChantier', [saisie('HEURE', 'CREATION', `${Y - 4}-06-15 10:00:00`), saisie('CLIENT', 'MODIFICATION_IDENTITE_FISCALE', `${Y - 4}-06-15 10:00:00`)]);
      const passagesQuatre = await inserer('ExecutionGenerationVisites', [passage(`${Y - 4}-06-15`)]);
      const passagesTrois = await inserer('ExecutionGenerationVisites', [passage(`${Y - 3}-06-15`)]);
      // Lot K-2c : passages de la facturation automatique commencés le jour de leur `jour`, gardés quelle que soit cette durée.
      const facturationQuatre = await inserer('ExecutionFacturationAutomatique', [passageFacturation(`${Y - 4}-06-15`, { debut: `${Y - 4}-06-15 06:00:00` })]);
      const facturationTrois = await inserer('ExecutionFacturationAutomatique', [passageFacturation(`${Y - 3}-06-15`, { debut: `${Y - 3}-06-15 06:00:00` })]);
      try {
        await b.ok(regler({ ans: 4 }));
        await verifierPresence('JournalSaisieChantier', [...quatreAns, ...troisAns, ...dixAns], [], 'à 4 ans');
        await verifierPresence('ExecutionGenerationVisites', [...passagesQuatre, ...passagesTrois], [], 'à 4 ans');
        await verifierPresence('ExecutionFacturationAutomatique', [...facturationQuatre, ...facturationTrois], [], 'à 4 ans');
        await b.ok(regler({ ans: 3 }));
        await verifierPresence('JournalSaisieChantier', [...troisAns, ...dixAns], quatreAns, 'à 3 ans');
        await verifierPresence('ExecutionGenerationVisites', passagesTrois, passagesQuatre, 'à 3 ans');
        await verifierPresence('ExecutionFacturationAutomatique', [...facturationQuatre, ...facturationTrois], [], 'à 3 ans');
      } finally {
        await b.ok(regler({ ans: 5 }));
      }
    });

    // Cadrage v2, point 6 (N12) : « Un seul point de purge : purgerDonneesEchues() […] au démarrage, toutes les 24 h, et après un
    // changement d'une des deux durées ». La durée du journal des paramètres (PUT /api/journal-administration/conservation, en
    // jours) est l'autre des deux : son changement rejoue la purge de tous les journaux. Une désactivation de fiche client et un
    // passage de (année − 6), échus à cinq ans, partent ; une heure de (année − 4), à dix ans, reste. Lecture écartée : une route
    // des jours qui n'appellerait que la purge du journal des paramètres (purgerJournalAdministration), les autres journaux
    // attendant le minuteur du lendemain.
    test('un changement de la durée du journal des paramètres (jours) rejoue la purge de tous les journaux : les entrées sans lien comptable échues partent, celles à dix ans restent', async () => {
      const { journalConservationJours: jours } = (await b.sql.query(`SELECT "journalConservationJours" FROM "Parametres" WHERE "id" = 'singleton'`)).rows[0];
      const autre = jours === 90 ? 89 : jours + 1;
      const echues = await inserer('JournalSaisieChantier', [saisie('CLIENT', 'DESACTIVATION', `${Y - 6}-06-15 10:00:00`)]);
      const passagesEchus = await inserer('ExecutionGenerationVisites', [passage(`${Y - 6}-06-15`)]);
      const dixAns = await inserer('JournalSaisieChantier', [saisie('HEURE', 'CREATION', `${Y - 4}-06-15 10:00:00`)]);
      try {
        const res = await b.appeler('put', '/journal-administration/conservation', { jours: autre }, b.par('SA'));
        assert.deepEqual([res.status, res.body], [200, { conservationJours: autre }], JSON.stringify(res.body));
        await verifierPresence('JournalSaisieChantier', dixAns, echues, 'après le changement de la durée en jours');
        await verifierPresence('ExecutionGenerationVisites', [], passagesEchus, 'après le changement de la durée en jours');
      } finally {
        await b.ok(b.appeler('put', '/journal-administration/conservation', { jours }, b.par('SA')));
      }
    });

    // Cadrage v2, point 8 (N18, choix par défaut, à confirmer) : « si la purge échoue après l'enregistrement, la réponse reste 200 »,
    // le réglage enregistré et journalisé. Lecture écartée : un 500 qui ferait croire le réglage perdu, alors qu'il est enregistré.
    test('une purge en échec après l’enregistrement n’empêche pas la réponse 200 : valeur enregistrée et journalisée', async () => {
      const avant = await entreesDuReglage();
      await poserPanne(['JournalSaisieChantier']);
      try {
        const res = await regler({ ans: 2 });
        assert.deepEqual([res.status, res.body], [200, { conservationSansLienComptableAns: 2 }], JSON.stringify(res.body));
      } finally {
        await retirerPanne(['JournalSaisieChantier']);
      }
      try {
        assert.equal(await valeurEnBase(), 2);
        const apres = await entreesDuReglage();
        assert.equal(apres.length, avant.length + 1);
        assert.deepEqual([apres.at(-1).avant, apres.at(-1).apres], [{ conservationSansLienComptableAns: 5 }, { conservationSansLienComptableAns: 2 }]);
      } finally {
        await b.ok(regler({ ans: 5 }));
      }
    });

    // Audit des droits de #955, T1 : la purge de chaque jour est le mécanisme principal du lot (cadrage v1, périmètre 2 ; v2, point 6).
    // Le minuteur est éprouvé ici en tirant son intervalle (setInterval simulé) : rien n'est purgé avant l'échéance du minuteur, les
    // entrées échues le sont à son tir, les autres restent. Lecture écartée : un minuteur armé (unref, 24 h) dont le tir ne purge rien
    // (mutant M26 de l'audit). Patch de l'audit repris ; l'attente après le tir porte sur les deux tables.
    test('le minuteur de la purge quotidienne purge à son tir, et pas avant : désactivation de plus de cinq ans et passage échu supprimés, heure de quatre ans gardée', async () => {
      assert.equal(await valeurEnBase(), 5, 'témoin : cinq ans réglés');
      const echues = await inserer('JournalSaisieChantier', [saisie('CLIENT', 'DESACTIVATION', `${Y - 6}-06-15 10:00:00`)]);
      const passagesEchus = await inserer('ExecutionGenerationVisites', [passage(`${Y - 6}-06-15`)]);
      const gardees = await inserer('JournalSaisieChantier', [saisie('HEURE', 'CREATION', `${Y - 4}-06-15 10:00:00`)]);
      mock.timers.enable({ apis: ['setInterval'] });
      let minuteur;
      try {
        minuteur = conservation.demarrerPurgeConservation();
        mock.timers.tick(conservation.INTERVALLE_PURGE_CONSERVATION_MS - 1);
        await new Promise((fin) => setTimeout(fin, 300));
        await verifierPresence('JournalSaisieChantier', [...echues, ...gardees], [], 'avant le tir du minuteur');
        await verifierPresence('ExecutionGenerationVisites', passagesEchus, [], 'avant le tir du minuteur');
        mock.timers.tick(1);
        const limite = Date.now() + 10_000;
        while (((await presentes('JournalSaisieChantier', echues)).size || (await presentes('ExecutionGenerationVisites', passagesEchus)).size) && Date.now() < limite) {
          await new Promise((fin) => setTimeout(fin, 50));
        }
        await new Promise((fin) => setTimeout(fin, 300));
        await verifierPresence('JournalSaisieChantier', gardees, echues, 'après le tir du minuteur');
        await verifierPresence('ExecutionGenerationVisites', [], passagesEchus, 'après le tir du minuteur');
      } finally {
        if (minuteur) clearInterval(minuteur);
        mock.timers.reset();
      }
    });

    // Audit des droits de #955, T2 : choix par défaut C5 (« vaut aussi pour la durée en jours, qui répondait 500 ») : la durée du
    // journal des paramètres reste enregistrée et la réponse 200 quand la purge qui suit échoue. Lecture écartée : la purge remise
    // dans le bloc de l'enregistrement (500, alors que la durée est enregistrée ; mutant M27 de l'audit). Patch de l'audit repris.
    test('durée du journal des paramètres (jours) : une purge en échec après l’enregistrement n’empêche pas la réponse 200, valeur enregistrée', async () => {
      const { journalConservationJours: jours } = (await b.sql.query(`SELECT "journalConservationJours" FROM "Parametres" WHERE "id" = 'singleton'`)).rows[0];
      const autre = jours === 90 ? 89 : jours + 1;
      await poserPanne(['JournalSaisieChantier']);
      try {
        const res = await b.appeler('put', '/journal-administration/conservation', { jours: autre }, b.par('SA'));
        assert.deepEqual([res.status, res.body], [200, { conservationJours: autre }], JSON.stringify(res.body));
      } finally {
        await retirerPanne(['JournalSaisieChantier']);
      }
      try {
        assert.equal((await b.sql.query(`SELECT "journalConservationJours" FROM "Parametres" WHERE "id" = 'singleton'`)).rows[0].journalConservationJours, autre);
      } finally {
        await b.ok(b.appeler('put', '/journal-administration/conservation', { jours }, b.par('SA')));
      }
    });

    // Règle commune du journal des paramètres (test « un changement dont l'entrée de journal échoue est annulé » d'api.test.mjs) :
    // le réglage et son entrée vont ensemble. Lecture écartée : une valeur enregistrée sans entrée de journal.
    test('une entrée de journal impossible annule le réglage : 500 au message exact, valeur inchangée', async () => {
      const avant = await entreesDuReglage();
      await b.sql.query(`CREATE OR REPLACE FUNCTION ${PANNE}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'TEST panne de la table %', TG_TABLE_NAME; END $$`);
      await b.sql.query(`CREATE TRIGGER ${PANNE} BEFORE INSERT ON "JournalAdministration" FOR EACH ROW EXECUTE FUNCTION ${PANNE}()`);
      try {
        const res = await regler({ ans: 2 });
        assert.deepEqual([res.status, res.body], [500, { error: MSG.enregistrement }]);
      } finally {
        await retirerPanne(['JournalAdministration']);
      }
      assert.equal(await valeurEnBase(), 5, 'valeur inchangée');
      assert.deepEqual(await entreesDuReglage(), avant, 'aucune entrée');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Garde du site d'un contrat de maintenance (cadrage v2, point 4 ; avis de classement, point 4 a, option A)
    // ------------------------------------------------------------------------------------------------------------------

    // Contrat de maintenance M rattaché à un contrat récurrent R, dont une échéance émise a copié le site de M, puis détaché : la
    // correction du site de M reste refusée (409, lot V-2/R) avec les deux entrées (témoin), puis une fois l'entrée de rattachement
    // supprimée (comme le fera la purge à dix ans, déclencheur d'ajout seul suspendu le temps d'une transaction), grâce à l'entrée
    // de détachement ; sans aucune des deux, la garde ne voit plus R et la correction passe (témoin : la garde lit bien le
    // journal). Lecture écartée : une garde qui ne lirait que les rattachements (elle céderait dès la purge de l'entrée de
    // rattachement, alors que l'échéance est encore dans son délai légal).
    test('garde du site : un contrat de maintenance détaché d’un contrat récurrent dont une échéance émise a copié son site reste bloqué après la suppression de l’entrée de rattachement ; bloqué avec les deux entrées ; corrigeable sans aucune', async () => {
      const { client, sites: [, travaux, garage] } = await o.client({
        particulier: true, libelle: 'garde du site',
        sites: [o.SITE_FACTURATION, o.SITE_TRAVAUX_FR, { nom: 'TEST Garage conservation', adresse: '21 chemin du Garage', codePostal: '14400', ville: 'Bayeux' }],
      });
      const recurrent = await b.creerContrat({ client, type: 'MAINTENANCE', tauxRemise: null, lignes: [b.ligne({ designation: `TEST conservation maintenance ${b.suffixe()}`, prixUnitaireHt: '123.45' })] });
      const maintenance = await o.contrat(client, { siteId: garage.id });
      await b.ok(b.appeler('post', `/contrats-recurrents/${recurrent.id}/rattachement`, { contratMaintenanceId: maintenance.id, motif: 'TEST conservation rattachement' }));
      const echeance = await b.facturer(recurrent.id, '2025-03-01');
      await o.emise(echeance.id);
      assert.deepEqual(await o.lieu(echeance.id), o.lieuDuSite(garage), 'témoin : l’échéance émise a copié le site du contrat de maintenance');
      await b.ok(b.appeler('post', `/contrats-recurrents/${recurrent.id}/detachement`, { motif: 'TEST conservation détachement' }));
      assert.equal((await b.sql.query('SELECT "contratRecurrentId" FROM "ContratMaintenance" WHERE "id" = $1', [maintenance.id])).rows[0].contratRecurrentId, null, 'témoin : détaché');
      const { rows: entrees } = await b.sql.query(`SELECT "id", "action", "avant"->>'contratRecurrentId' AS avant, "apres"->>'contratRecurrentId' AS apres FROM "JournalSaisieChantier"
        WHERE "contratMaintenanceId" = $1 AND "action" IN ('RATTACHEMENT_CONTRAT_RECURRENT', 'DETACHEMENT_CONTRAT_RECURRENT') ORDER BY "createdAt", "id"`, [maintenance.id]);
      assert.deepEqual(entrees.map((e) => [e.action, e.avant, e.apres]), [['RATTACHEMENT_CONTRAT_RECURRENT', null, recurrent.id], ['DETACHEMENT_CONTRAT_RECURRENT', recurrent.id, null]], 'témoin : entrées du journal du contrat');
      const [rattachement, detachement] = entrees;
      const corriger = (auth = b.par('SA')) => b.appeler('post', `/contrats-maintenance/${maintenance.id}/site`, { siteId: travaux.id, motif: 'TEST conservation : correction du site' }, auth);
      const supprimerSansGarde = async (ids) => {
        const cx = await b.pool.connect();
        try {
          await cx.query('BEGIN');
          await cx.query('ALTER TABLE "JournalSaisieChantier" DISABLE TRIGGER "journal_saisie_chantier_ajout_seul"');
          const res = await cx.query('DELETE FROM "JournalSaisieChantier" WHERE "id" = ANY($1::text[])', [ids]);
          await cx.query('ALTER TABLE "JournalSaisieChantier" ENABLE TRIGGER "journal_saisie_chantier_ajout_seul"');
          await cx.query('COMMIT');
          assert.equal(res.rowCount, ids.length);
        } catch (erreur) {
          await cx.query('ROLLBACK').catch(() => {});
          throw erreur;
        } finally {
          cx.release();
        }
      };

      await b.refuse(() => corriger(), 409, MSG.siteCopieContrat, 'rattachement et détachement au journal');
      await supprimerSansGarde([rattachement.id]);
      await b.refuse(() => corriger(), 409, MSG.siteCopieContrat, 'entrée de rattachement supprimée, détachement au journal');
      await b.refuse(() => corriger(b.par('AT')), 409, MSG.siteCopieContrat, 'entrée de rattachement supprimée, assistante technique');
      await supprimerSansGarde([detachement.id]);
      const res = await corriger();
      assert.deepEqual([res.status, res.body.siteId], [200, travaux.id], `sans aucune entrée, la correction passe : ${JSON.stringify(res.body)}`);
    });
  });
}
