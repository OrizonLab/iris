// Lot C-a des durées de conservation : comptes rendus signés, signatures, entrées du journal des chantiers liées à une
// intervention et envois d'un compte rendu ou d'un rapport de chantier (C-1 et C-3 de l'avis de l'expert-comptable du 18-12-2026,
// #953). Base PostgreSQL jetable propre au fichier, copiée du modèle migré.
//
// Sources appliquées :
// - lot choisi par Nelson le 19-12-2026 à 12:55:29 UTC (« Lot C de la conservation ») ; réponse du 18-12-2026 à 15:47:46 UTC,
//   « Oui, toutes les recommandations » : QN-C1 A (dix ans depuis la plus tardive de la signature et des pièces émises
//   rattachées), QN-C2 A (suppression d'un bloc du compte rendu signé, de sa signature et de leurs entrées, l'intervention
//   gardant son statut), QN-C3 A (durée supplémentaire, 0 à l'installation) ;
// - avis de classement du 18-12-2026, point 3 et RB-1 (rattachements : facture de l'intervention, chaîne des suites dans les deux
//   sens, chantier, chantier ouvert par le même devis, contrat de maintenance, échéances d'un contrat récurrent rattaché aujourd'hui
//   ou autrefois ; statuts EMISE, REGLEE, ANNULEE, facture à 0,00 € comprise ; ni brouillon ni brouillon abandonné) ; N-B2,
//   option A (purge d'un bloc de la chaîne close, depuis sa dernière activité), cadrée sans réponse de Nelson (choix par défaut) ;
// - cadrage du lot C-a (sections 1 à 6), qui intègre le contrôle de cohérence : B1 (un compte rendu non signé n'est jamais
//   supprimé, ni son entrée tant qu'il existe), B2 (chaîne close : ni intervention ouverte, ni « à suivre », ni brouillon, ni
//   chantier ou contrat ouvert), B3 (une entrée de rattachement ou de détachement d'un contrat récurrent reste tant qu'un compte
//   rendu signé d'une visite du contrat reste), B4 (textes du PDF), N6 (clôture au 29-02 : supplément ajouté en une fois), N7
//   (date d'une pièce : dateEmission, date seule, sans fuseau), N10 (débuts des messages gardés), N13 (parité de la chaîne avec
//   factures/tempsPasse.ts et du rattachement passé avec clients/siteRenseigne.ts) ;
// - écart au cadrage annoncé par Claude Code le 19-12-2026 : la date d'une facture BROUILLON n'entre pas dans la dernière activité
//   (un brouillon rattaché empêche seulement la chaîne d'être close) ;
// - exemples recalculés de l'avis (section 4, cas 1 à 7) et de l'avis de classement (section 2, cas 2) ;
// - lot C-b (cadrage du 19-12-2026, partie 1) : carte du 19-12-2026, 19:56:58 UTC, « Combien de temps garder un compte rendu
//   d'intervention non signé ? », réponse de Nelson « Comme un compte rendu signé » (QN-962-1 A de l'avis sur #962 : « dix ans
//   depuis la plus tardive de sa création et des pièces rattachées à la chaîne, plus la durée supplémentaire ») ; B1 de C-a
//   remplacé : un compte rendu non signé se supprime à l'échéance, comme un signé, son départ étant sa création ; l'envoi d'un
//   compte rendu ou d'un rapport de chantier attend qu'il ne reste aucun compte rendu (point 3) ; textes du PDF (point 4, N-962-1) ;
//   B3 du contrôle du lot C-b (point 4 bis : contrat_maintenance_retenu compte tout compte rendu) ; textes sans « signés »
//   (point 4 ter, B4) ; journal_saisie_echue à onze arguments (point 8), appelée ici sans les références nouvelles (NULL), que
//   conservation-gel-litige.test.mjs éprouve.
//
// Méthode :
// - fonctions de classement appelées avec « maintenant » injecté, sous trois fuseaux de session : le résultat ne dépend que du
//   fuseau de la société ; exercices posés en SQL (31-12 par défaut ; 30-06, 31-01 et 29-02 dans des transactions annulées) ;
// - pièces créées et émises par l'API, puis datées en base (mode réplica : l'API refuse une date d'émission future, et la
//   chronologie des numéros refuserait toute émission après une pièce datée plus tard) ; toutes les pièces sont donc émises dans
//   le `before`, avant d'être datées ;
// - comptes rendus, signatures, entrées et envois antidatés écrits dans une transaction qui suspend les seuls déclencheurs
//   d'horodatage nécessaires (témoin : réactivés ensuite) ; interventions écrites en SQL avec leurs dates (aucune route ne les
//   antidate) ; gardes et purge à l'horloge réelle, années relatives à l'année courante.
//
// Sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, aplatir, banc, fr, texteDuPdf } from './aides/facture-echeance.mjs';
import { outilsFe2c } from './aides/en-tete-facture.mjs';

const TITRE = 'Lot C-a des durées de conservation : comptes rendus signés, signatures, entrées liées à une intervention et envois, supprimés d’un bloc à l’échéance et jamais avant ; durée supplémentaire réglée par le super administrateur';
const MIGRATION = '20261219140000_conservation_interventions';
const ROUTE = '/journal-administration/conservation-comptes-rendus';
const CHAMP = 'conservationComptesRendusSupplementAns';

// Messages exacts de la migration 20261219140000 (PostgreSQL : apostrophe droite) et de la route (apostrophe typographique).
// N10 : les débuts « Compte rendu d'intervention figé », « Signature d'intervention figée » et « Vidage de « … » interdit » sont
// gardés (api.test.mjs les lit).
const MSG = {
  rapportModification: 'Compte rendu d\'intervention figé : ajout seul, aucune modification ; une correction passe par un nouveau compte rendu.',
  // Lot C-b, « Interfaces fixées » : nouveau message (tout compte rendu se supprime à l'échéance ; jamais pendant un gel).
  rapportSuppression: 'Compte rendu d\'intervention figé : ajout seul ; un compte rendu ne se supprime, avec sa signature, qu\'une fois sa durée de conservation échue, et jamais pendant un gel en cas de litige.',
  signatureModification: 'Signature d\'intervention figée : aucune modification.',
  signatureSuppression: 'Signature d\'intervention figée : elle ne se supprime qu\'avec son compte rendu, une fois sa durée de conservation échue.',
  saisieSuppression: 'Le journal des chantiers, interventions et contrats est en ajout seul : une écriture ne se supprime qu\'une fois sa durée de conservation échue.',
  envoiSuppression: 'Journal des envois : ajout seul, un envoi enregistré ne se supprime qu\'une fois sa durée de conservation échue.',
  vidage: (table) => `Vidage de « ${table} » interdit (TRUNCATE) : une entrée ne se supprime qu'une fois sa durée de conservation échue.`,
  // Lot C-b, point 4 ter (B4) : « comptes rendus » au lieu de « comptes rendus signés » (message de refus de journal.ts).
  duree: 'La durée supplémentaire de conservation des comptes rendus est un nombre entier d’années, de 0 à 10.',
  enregistrement: 'Enregistrement de la durée de conservation impossible.',
  superAdmin: 'Accès réservé au super administrateur',
};
// Textes du PDF (B4 du contrôle de cohérence ; micro-arbitrage d'affichage, choix par défaut, à confirmer). Lot C-b, point 4
// (N-962-1) : « Comptes rendus supprimés… » (et non plus « signés ») ; les deux autres inchangés.
const PDF = {
  nonSigne: 'Non signé par le client',
  aucunConserve: 'Aucun compte rendu signé conservé',
  supprimes: 'Comptes rendus supprimés à l’échéance de leur durée de conservation',
};

// Fonctions de la migration : celles d'échéance prennent « maintenant » en dernier (conventions de conservation-journaux.test.mjs).
const FONCTIONS_ECHEANCE = {
  chaine_intervention_echue: 'intervention text, maintenant timestamp with time zone',
  compte_rendu_echu: 'rapport text, maintenant timestamp with time zone',
  compte_rendu_signe_echu: 'signe timestamp without time zone, intervention text, maintenant timestamp with time zone',
  envoi_document_echu: 'facture text, devis text, contrat text, intervention text, chantier text, envoye timestamp with time zone, maintenant timestamp with time zone',
  // Lot C-b, « Interfaces fixées » : onze arguments, les références nouvelles avant la date de l'entrée.
  journal_saisie_echue: 'cible text, action text, cible_id text, intervention text, contrat text, contrat_recurrent text, chantier text, client text, devis text, cree timestamp without time zone, maintenant timestamp with time zone',
};
const FONCTIONS_AIDES = [
  'chaine_intervention', 'chaine_intervention_close', 'chaine_intervention_derniere_activite', 'contrat_maintenance_retenu',
  'factures_rattachees_chaine_intervention', 'fin_conservation_dix_ans_jour', 'jour_civil_societe', 'pieces_emises_chaine_dernier_jour',
  'rattachements_chaine_intervention',
];
const FUSEAUX_SESSION = ['UTC', 'Europe/Paris', 'Pacific/Kiritimati'];
// Exercices : premier exercice saisi, les suivants déduits (douze mois). 31-12 : configuration du fichier ; les autres, le temps
// d'une transaction annulée.
const EXERCICES = {
  '31-12': ['2010-01-01', '2010-12-31', null],
  '30-06': ['2010-07-01', '2011-06-30', null],
  '31-01': ['2010-02-01', '2011-01-31', null],
  '29-02': ['2019-03-01', '2020-02-29', true],
};
const Q = {
  signe: 'SELECT "compte_rendu_signe_echu"($1::timestamp, $2::text, $3::timestamptz) AS r',
  rapport: 'SELECT "compte_rendu_echu"($1::text, $2::timestamptz) AS r',
  chaine: 'SELECT "chaine_intervention_echue"($1::text, $2::timestamptz) AS r',
  // Les sept valeurs de C-a ; contrat récurrent, chantier, client et devis à NULL (les entrées de ce fichier n'en portent pas).
  saisie: 'SELECT "journal_saisie_echue"($1::text, $2::text, $3::text, $4::text, $5::text, NULL, NULL, NULL, NULL, $6::timestamp, $7::timestamptz) AS r',
  envoi: 'SELECT "envoi_document_echu"($1::text, $2::text, $3::text, $4::text, $5::text, $6::timestamptz, $7::timestamptz) AS r',
  dixAns: 'SELECT "conservation_dix_ans_echue"($1::timestamp, $2::timestamptz) AS r',
};
const paris = (jour, heure = '00:00:00') => `${jour} ${heure} Europe/Paris`;
const veilleDe = (jour) => paris(new Date(Date.parse(`${jour}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10), '23:59:59');

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('consint');
    const o = outilsFe2c(b);
    let conservation; let documentIntervention; let Y;
    // Jeu d'essai du `before` : interventions, pièces et contrats, par scénario.
    const J = {};

    // ------------------------------------------------------------------------------------------------------------------
    // Écritures en base
    // ------------------------------------------------------------------------------------------------------------------
    const DECLENCHEURS_HORODATAGE = {
      InterventionRapport: 'intervention_rapport_horodatage',
      InterventionSignature: 'intervention_signature_horodatage',
      JournalSaisieChantier: 'journal_saisie_chantier_horodatage',
      EnvoiDocument: 'envoi_document_horodatage',
    };
    // Lignes [table, valeurs] écrites dans une seule transaction ; les déclencheurs d'horodatage des seules tables dont une ligne
    // porte une date choisie sont suspendus le temps de la transaction. Témoins : dates écrites telles quelles, déclencheurs
    // réactivés.
    const ecrire = async (lignes, cx0 = null) => {
      const suspendus = [...new Set(lignes.filter(([t, l]) => DECLENCHEURS_HORODATAGE[t] && (l.createdAt || l.accepteLe)).map(([t]) => t))];
      const cx = cx0 ?? await b.pool.connect();
      try {
        if (!cx0) await cx.query('BEGIN');
        for (const t of suspendus) await cx.query(`ALTER TABLE "${t}" DISABLE TRIGGER "${DECLENCHEURS_HORODATAGE[t]}"`);
        for (const [table, ligne] of lignes) {
          const colonnes = Object.keys(ligne);
          await cx.query(`INSERT INTO "${table}" (${colonnes.map((c) => `"${c}"`).join(', ')}) VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(ligne));
        }
        for (const t of suspendus) await cx.query(`ALTER TABLE "${t}" ENABLE TRIGGER "${DECLENCHEURS_HORODATAGE[t]}"`);
        if (!cx0) await cx.query('COMMIT');
      } catch (erreur) {
        if (!cx0) await cx.query('ROLLBACK').catch(() => {});
        throw erreur;
      } finally {
        if (!cx0) cx.release();
      }
      if (suspendus.length && !cx0) {
        const { rows } = await b.sql.query('SELECT tgname::text AS nom, tgenabled::text AS etat FROM pg_trigger WHERE tgname = ANY($1::name[]) ORDER BY 1', [suspendus.map((t) => DECLENCHEURS_HORODATAGE[t])]);
        assert.deepEqual(rows.map((r) => r.etat), suspendus.map(() => 'O'), 'témoin : déclencheurs d’horodatage réactivés');
      }
      return lignes.map(([, l]) => l);
    };
    const maintenantUtc = () => new Date().toISOString().replace('T', ' ').slice(0, 23);

    // Intervention écrite en SQL, avec ses dates (UTC, comme Prisma) : aucune route n'antidate une intervention.
    let rangVisite = 0;
    const intervention = async ({ statut = 'TERMINEE', aSuivre = false, initiale = null, chantier = null, contrat = null, cree = null, maj = null, client = b.client } = {}, cx = null) => {
      const creee = cree ?? maintenantUtc();
      rangVisite += 1;
      const echeance = contrat ? new Date(Date.UTC(2025, 1, 1) + rangVisite * 86_400_000).toISOString().slice(0, 10) : null;
      const ligne = {
        id: randomUUID(), reference: `TEST-CONS-C-${b.suffixe()}`, clientId: client.id, titre: `TEST conservation C-a ${b.suffixe()}`, statut, aSuivre,
        interventionInitialeId: initiale?.id ?? null, chantierId: chantier?.id ?? null, contratMaintenanceId: contrat?.id ?? null,
        dateDemande: echeance ?? creee.slice(0, 10), echeanceContrat: echeance, createdAt: creee, updatedAt: maj ?? creee,
      };
      await ecrire([['Intervention', ligne]], cx);
      return ligne;
    };
    const TRACE = JSON.stringify({ ratio: 2, traits: [[[0.1, 0.6], [0.25, 0.3], [0.4, 0.7]]] });
    // Compte rendu (et sa signature si `signe` n'est pas undefined : null pour l'horodatage de la base, ou un instant UTC).
    const compteRendu = async (interventionId, { cree = null, signe, entrees = false } = {}, cx = null) => {
      const rapport = { id: randomUUID(), interventionId, auteurId: b.secours.id, contenu: 'TEST compte rendu de conservation C-a', ...(cree ? { createdAt: cree } : {}) };
      const lignes = [['InterventionRapport', rapport]];
      let signature = null;
      if (signe !== undefined) {
        signature = { id: randomUUID(), rapportId: rapport.id, signataire: 'TEST Signataire C-a', trace: TRACE, enregistreParId: b.secours.id, empreinte: 'a'.repeat(64), ...(signe ? { accepteLe: signe, createdAt: signe } : {}) };
        lignes.push(['InterventionSignature', signature]);
      }
      if (entrees) {
        lignes.push(['JournalSaisieChantier', saisie('INTERVENTION_RAPPORT', 'CREATION', { interventionId, cibleId: rapport.id, cree })]);
        if (signature) lignes.push(['JournalSaisieChantier', saisie('INTERVENTION_SIGNATURE', 'CREATION', { interventionId, cibleId: signature.id, cree: signe })]);
      }
      await ecrire(lignes, cx);
      return { rapport, signature, entrees: lignes.filter(([t]) => t === 'JournalSaisieChantier').map(([, l]) => l) };
    };
    const saisie = (cible, action, { interventionId = null, contrat = null, cibleId = null, cree = null, avant = null, apres = null } = {}) => ({
      id: randomUUID(), cible, cibleId: cibleId ?? interventionId ?? contrat?.id ?? randomUUID(), action, auteurId: b.secours.id, auteurNom: 'TEST conservation C-a',
      ...(interventionId ? { interventionId } : {}), ...(contrat ? { contratMaintenanceId: contrat.id, motif: 'TEST motif de conservation C-a' } : {}),
      ...(avant ? { avant: JSON.stringify(avant) } : {}), ...(apres ? { apres: JSON.stringify(apres) } : {}), ...(cree ? { createdAt: cree } : {}),
    });
    const envoi = ({ interventionId = null, chantierId = null, cree = null }) => ({
      id: randomUUID(), ...(interventionId ? { interventionId } : { chantierId }), canal: 'MESSAGERIE', destinataire: 'client@conservation-c.test',
      objet: 'TEST envoi conservation C-a', auteurId: b.secours.id, auteurNom: 'TEST conservation C-a', ...(cree ? { createdAt: `${cree}+00` } : {}),
    });
    const presentes = async (table, ids) => new Set((await b.sql.query(`SELECT "id" FROM "${table}" WHERE "id" = ANY($1::text[])`, [ids])).rows.map((r) => r.id));
    const verifierPresence = async (table, gardees, supprimees, quoi) => {
      const restent = await presentes(table, [...gardees, ...supprimees].map((l) => l.id ?? l));
      assert.deepEqual(gardees.map((l) => l.id ?? l).filter((id) => !restent.has(id)), [], `${quoi} : ${table}, lignes qui devaient rester`);
      assert.deepEqual(supprimees.map((l) => l.id ?? l).filter((id) => restent.has(id)), [], `${quoi} : ${table}, lignes qui devaient être supprimées`);
    };
    const refuseeEnBase = async (requete, valeurs, message, quoi) => {
      await assert.rejects(b.sql.query(requete, valeurs), (erreur) => {
        assert.deepEqual([erreur.code, erreur.message], ['P0001', message], quoi);
        return true;
      }, quoi);
    };

    // --- Fonctions, « maintenant » injecté ---
    // Cas : [description, requête, valeurs, attendu] ; les écarts sont rendus ensemble.
    const verifierCas = async (cx, cas, contexte) => {
      const ecarts = [];
      for (const [quoi, requete, valeurs, attendu] of cas) {
        const { rows: [{ r }] } = await cx.query(requete, valeurs);
        if (r !== attendu) ecarts.push(`${quoi} : ${r}, ${attendu} attendu`);
      }
      assert.deepEqual(ecarts, [], contexte);
    };
    // Connexion dédiée dans une transaction toujours annulée : exercices, fuseau, durées ou suppressions posés le temps d'un
    // contrôle ne survivent pas.
    const enTransaction = async (corps) => {
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        return await corps(cx);
      } finally {
        await cx.query('ROLLBACK').catch(() => {});
        await cx.query('RESET TIME ZONE').catch(() => {});
        cx.release();
      }
    };
    const sousTroisFuseaux = async (cas, contexte, preparer = async () => {}) => {
      for (const fuseau of FUSEAUX_SESSION) {
        await enTransaction(async (cx) => {
          await preparer(cx);
          await cx.query(`SET LOCAL TIME ZONE '${fuseau}'`);
          await verifierCas(cx, cas, `${contexte}, session au fuseau ${fuseau}`);
        });
      }
    };
    const poserExercices = async (cx, cle) => {
      const [debut, cloture, finFevrier] = EXERCICES[cle];
      await cx.query('DELETE FROM "ExerciceComptable"');
      await cx.query('INSERT INTO "ExerciceComptable" ("id", "debut", "cloture", "finFevrier", "updatedAt") VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)', [randomUUID(), debut, cloture, finFevrier]);
    };
    const poserSupplement = (cx, ans) => cx.query(`UPDATE "Parametres" SET "${CHAMP}" = $1 WHERE "id" = 'singleton'`, [ans]);
    const supplementEnBase = async () => (await b.sql.query(`SELECT "${CHAMP}" AS ans FROM "Parametres" WHERE "id" = 'singleton'`)).rows[0].ans;
    // Suppression sans garde, le temps d'une transaction annulée : simule ce que la purge aura supprimé avant.
    const supprimerSansGarde = async (cx, table, ids) => {
      const garde = { InterventionRapport: 'intervention_rapport_ajout_seul', JournalSaisieChantier: 'journal_saisie_chantier_ajout_seul', EnvoiDocument: 'envoi_document_ajout_seul' }[table];
      await cx.query(`ALTER TABLE "${table}" DISABLE TRIGGER "${garde}"`);
      const res = await cx.query(`DELETE FROM "${table}" WHERE "id" = ANY($1::text[])`, [ids]);
      await cx.query(`ALTER TABLE "${table}" ENABLE TRIGGER "${garde}"`);
      assert.equal(res.rowCount, ids.length, `${table} : suppression simulée`);
    };

    // --- Pièces : créées et émises par l'API, datées ensuite en base ---
    const datees = [];
    const piece = async ({ affaire = null, statut = 'EMISE', zero = false, jour = null }) => {
      const lignes = [o.ligne('PRESTATION', zero ? { prixUnitaireHt: 0 } : {})];
      const facture = await o.brouillon({ affaire, lignes });
      if (statut !== 'BROUILLON') await o.emise(facture.id);
      if (jour) datees.push([facture.id, jour]);
      return facture;
    };
    const echeance = async (recurrent, { emettre = true, jour = null } = {}) => {
      const facture = await b.facturer(recurrent.id, '2025-01-01');
      if (emettre) await o.emise(facture.id);
      if (jour) datees.push([facture.id, jour]);
      return facture;
    };
    const recurrentRattache = async (contrat) => {
      const recurrent = await b.creerContrat({ client: b.client, type: 'MAINTENANCE', tauxRemise: null, lignes: [b.ligne({ designation: `TEST conservation C-a ${b.suffixe()}` })] });
      await b.ok(b.appeler('post', `/contrats-recurrents/${recurrent.id}/rattachement`, { contratMaintenanceId: contrat.id, motif: 'TEST conservation C-a rattachement' }));
      return recurrent;
    };
    const detacher = (recurrent) => b.ok(b.appeler('post', `/contrats-recurrents/${recurrent.id}/detachement`, { motif: 'TEST conservation C-a détachement' }));
    const avoirDe = async (factureId) => (await b.sql.query('SELECT "id" FROM "Facture" WHERE "factureOrigineId" = $1 ORDER BY "createdAt" DESC LIMIT 1', [factureId])).rows[0].id;
    const AVOIR_PARTIEL = [{ designation: 'TEST avoir partiel C-a', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 5, tauxTva: 20 }];

    before(async () => {
      const module = await import('../dist/src/commun/conservation.js');
      conservation = module.default ?? module;
      const document = await import('../dist/src/domaines/interventions/document.js');
      documentIntervention = document.default ?? document;
      // Pas de passage du 01-01 pendant le fichier : les attendus relatifs à l'année changeraient.
      for (;;) {
        const { rows: [r] } = await b.sql.query(`SELECT extract(year FROM CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Paris')::int AS annee,
          extract(epoch FROM date_trunc('year', CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Paris') + interval '1 year' - (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Paris'))::float8 AS reste`);
        if (r.reste > 900) { Y = r.annee; break; }
        await new Promise((fin) => setTimeout(fin, (r.reste + 2) * 1000));
      }
      await enTransaction(async () => {});
      const cx = await b.pool.connect();
      try { await poserExercices(cx, '31-12'); } finally { cx.release(); }
      assert.equal(await supplementEnBase(), 0, 'aucune durée supplémentaire à l’installation (QN-C3 A)');

      // --- Liens de RB-1 : une chaîne par lien, une pièce du 10-06-2029 ---
      const LIEN = '2029-06-10';
      J.temoin = await intervention();
      await piece({ jour: LIEN }); // facture hors affaire du même client : sans lien
      J.facture = await intervention();
      await piece({ affaire: { origine: 'INTERVENTION', id: J.facture.id }, jour: LIEN });
      J.initialeFacturee = await intervention();
      J.suiteDeLInitiale = await intervention({ initiale: J.initialeFacturee });
      await piece({ affaire: { origine: 'INTERVENTION', id: J.initialeFacturee.id }, jour: LIEN });
      J.initialeDeLaSuite = await intervention();
      J.suiteFacturee = await intervention({ initiale: J.initialeDeLaSuite });
      await piece({ affaire: { origine: 'INTERVENTION', id: J.suiteFacturee.id }, jour: LIEN });
      J.racine = await intervention();
      J.branche = await intervention({ initiale: J.racine });
      J.feuille = await intervention({ initiale: J.branche });
      J.soeur = await intervention({ initiale: J.racine });
      await piece({ affaire: { origine: 'INTERVENTION', id: J.soeur.id }, jour: LIEN });
      J.chantier = await o.chantier(b.client, { statut: 'TERMINE' });
      J.duChantier = await intervention({ chantier: J.chantier });
      await piece({ affaire: { origine: 'CHANTIER', id: J.chantier.id }, jour: LIEN });
      J.devis = await b.ok(b.appeler('post', '/devis', { clientId: b.client.id, objet: `TEST Devis conservation C-a ${b.suffixe()}`, lignes: [{ designation: 'TEST Pose', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }), 201);
      J.duDevis = await intervention();
      J.chantierDuDevis = await o.chantier(b.client, { statut: 'TERMINE' });
      const dossierId = randomUUID();
      await b.prisma.devisConversion.create({ data: { devisId: J.devis.id, dossierId, cibleType: 'INTERVENTION', cibleId: J.duDevis.id, rang: 1 } });
      await b.prisma.devisConversion.create({ data: { devisId: J.devis.id, dossierId, cibleType: 'CHANTIER', cibleId: J.chantierDuDevis.id, rang: 2 } });
      await piece({ affaire: { origine: 'CHANTIER', id: J.chantierDuDevis.id }, jour: LIEN });
      J.contrat = await o.contrat(b.client);
      J.visite = await intervention({ contrat: J.contrat });
      await piece({ affaire: { origine: 'CONTRAT', id: J.contrat.id }, jour: LIEN });
      J.contratRattache = await o.contrat(b.client);
      J.recurrentRattache = await recurrentRattache(J.contratRattache);
      J.visiteRattachee = await intervention({ contrat: J.contratRattache });
      await echeance(J.recurrentRattache, { jour: LIEN });
      J.contratDetache = await o.contrat(b.client);
      J.recurrentDetache = await recurrentRattache(J.contratDetache);
      await echeance(J.recurrentDetache, { jour: LIEN });
      await detacher(J.recurrentDetache);
      J.visiteDetachee = await intervention({ contrat: J.contratDetache });
      J.avoir = await intervention();
      const factureAvoir = await piece({ affaire: { origine: 'INTERVENTION', id: J.avoir.id }, jour: '2027-03-20' });
      await o.avoirPartiel(factureAvoir.id, AVOIR_PARTIEL);
      datees.push([await avoirDe(factureAvoir.id), LIEN]);
      J.annulee = await intervention();
      const factureAnnulee = await piece({ affaire: { origine: 'INTERVENTION', id: J.annulee.id }, jour: LIEN });
      await o.avoirTotal(factureAnnulee.id);
      // Avoir d'annulation daté avant sa facture (état posé en base, irréaliste) : seule la facture ANNULEE porte la date du lien.
      datees.push([await avoirDe(factureAnnulee.id), '2027-03-20']);
      J.reglee = await intervention();
      const factureReglee = await piece({ affaire: { origine: 'INTERVENTION', id: J.reglee.id }, jour: LIEN });
      await b.ok(b.appeler('post', '/reglements', { clientId: b.client.id, dateReglement: fr(b.jour), montant: '12.00', moyen: 'VIREMENT', reference: `TEST-CONS-C-${b.suffixe()}`, affectations: [{ factureId: factureReglee.id, montant: '12.00' }] }), 201);
      J.zero = await intervention();
      await piece({ affaire: { origine: 'INTERVENTION', id: J.zero.id }, zero: true, jour: LIEN });
      J.brouillon = await intervention();
      await piece({ affaire: { origine: 'INTERVENTION', id: J.brouillon.id }, statut: 'BROUILLON', jour: LIEN });
      J.contratAbandon = await o.contrat(b.client);
      J.recurrentAbandon = await recurrentRattache(J.contratAbandon);
      J.visiteAbandon = await intervention({ contrat: J.contratAbandon });
      const abandonnee = await echeance(J.recurrentAbandon, { emettre: false, jour: LIEN });
      await b.ok(b.appeler('post', `/factures/${abandonnee.id}/abandon`, { motif: 'TEST abandon conservation C-a' }));
      // Contrat récurrent jamais rattaché au contrat de la visite témoin : son échéance ne compte pas.
      J.contratLibre = await o.contrat(b.client);
      J.visiteLibre = await intervention({ contrat: J.contratLibre });
      J.recurrentLibre = await b.creerContrat({ client: b.client, type: 'MAINTENANCE', tauxRemise: null, lignes: [b.ligne({ designation: `TEST conservation C-a libre ${b.suffixe()}` })] });
      await echeance(J.recurrentLibre, { jour: LIEN });

      // --- Cas de l'avis (section 4) ---
      J.cas1 = await intervention();
      await piece({ affaire: { origine: 'INTERVENTION', id: J.cas1.id }, jour: '2027-03-20' });
      J.cas2 = await intervention();
      await piece({ affaire: { origine: 'INTERVENTION', id: J.cas2.id }, jour: '2028-01-05' });
      J.cas3 = await intervention();
      await piece({ affaire: { origine: 'INTERVENTION', id: J.cas3.id }, jour: '2027-07-10' });
      J.cas4 = await intervention();
      const facture4 = await piece({ affaire: { origine: 'INTERVENTION', id: J.cas4.id }, jour: '2027-05-20' });
      await o.avoirPartiel(facture4.id, AVOIR_PARTIEL);
      datees.push([await avoirDe(facture4.id), '2029-02-03']);
      J.martinique = await intervention();
      await piece({ affaire: { origine: 'INTERVENTION', id: J.martinique.id }, jour: '2028-01-01' });

      // --- B3 : contrat de maintenance rattaché le 15-01-2027, échéance du 20-06-2036, détaché le 05-07-2036 ---
      J.contratB3 = await o.contrat(b.client);
      J.recurrentB3 = await recurrentRattache(J.contratB3);
      await echeance(J.recurrentB3, { jour: '2036-06-20' });
      await detacher(J.recurrentB3);
      J.visiteB3 = await intervention({ contrat: J.contratB3 });
      J.compteRenduB3 = await compteRendu(J.visiteB3.id, { signe: null });
      const { rows: entreesB3 } = await b.sql.query(`SELECT "id", "action" FROM "JournalSaisieChantier" WHERE "contratMaintenanceId" = $1
        AND "action" IN ('RATTACHEMENT_CONTRAT_RECURRENT', 'DETACHEMENT_CONTRAT_RECURRENT') ORDER BY "createdAt", "id"`, [J.contratB3.id]);
      assert.deepEqual(entreesB3.map((e) => e.action), ['RATTACHEMENT_CONTRAT_RECURRENT', 'DETACHEMENT_CONTRAT_RECURRENT'], 'témoin : entrées du contrat B3');
      [J.rattachementB3, J.detachementB3] = entreesB3;
      // Lot C-b, B3 du contrôle (point 4 bis) : même contrat, même échéance, même détachement ; compte rendu NON signé de la visite,
      // créé le 10-06-2035 ; aucun envoi.
      J.contratB3n = await o.contrat(b.client);
      J.recurrentB3n = await recurrentRattache(J.contratB3n);
      await echeance(J.recurrentB3n, { jour: '2036-06-20' });
      await detacher(J.recurrentB3n);
      J.visiteB3n = await intervention({ contrat: J.contratB3n });
      J.compteRenduB3n = await compteRendu(J.visiteB3n.id, { cree: '2035-06-10 10:00:00' });
      const { rows: entreesB3n } = await b.sql.query(`SELECT "id", "action" FROM "JournalSaisieChantier" WHERE "contratMaintenanceId" = $1
        AND "action" IN ('RATTACHEMENT_CONTRAT_RECURRENT', 'DETACHEMENT_CONTRAT_RECURRENT') ORDER BY "createdAt", "id"`, [J.contratB3n.id]);
      assert.deepEqual(entreesB3n.map((e) => e.action), ['RATTACHEMENT_CONTRAT_RECURRENT', 'DETACHEMENT_CONTRAT_RECURRENT'], 'témoin : entrées du contrat B3, compte rendu non signé');
      [J.rattachementB3n, J.detachementB3n] = entreesB3n;

      // --- Règle 2, avis de classement, cas 2 : création le 01-02-2027, terminée le 10-03-2033, facturée le 20-03-2033 ---
      const cas2 = { cree: '2027-02-01 09:00:00', maj: '2033-03-10 16:00:00' };
      J.classementFacture = await intervention(cas2);
      J.classementSansPiece = await intervention(cas2);
      for (const x of [J.classementFacture, J.classementSansPiece]) {
        await ecrire([
          ['JournalSaisieChantier', saisie('INTERVENTION', 'CREATION', { interventionId: x.id, cree: cas2.cree })],
          ['JournalSaisieChantier', saisie('INTERVENTION', 'CHANGEMENT_STATUT', { interventionId: x.id, cree: cas2.maj })],
        ]);
      }
      await piece({ affaire: { origine: 'INTERVENTION', id: J.classementFacture.id }, jour: '2033-03-20' });

      // --- Règle 2 : chaîne close avec tous ses rattachements (chantier, chantier du même devis, contrat, contrat récurrent
      // détaché), sans pièce ; brouillon rattaché ; pièce émise aujourd'hui ---
      J.racineClose = await intervention({ chantier: await o.chantier(b.client, { statut: 'TERMINE' }) });
      J.suiteClose = await intervention({ initiale: J.racineClose });
      const devisClos = await b.ok(b.appeler('post', '/devis', { clientId: b.client.id, objet: `TEST Devis clos C-a ${b.suffixe()}`, lignes: [{ designation: 'TEST Pose', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }), 201);
      J.chantierDuDevisClos = await o.chantier(b.client, { statut: 'TERMINE' });
      const dossierClos = randomUUID();
      await b.prisma.devisConversion.create({ data: { devisId: devisClos.id, dossierId: dossierClos, cibleType: 'INTERVENTION', cibleId: J.suiteClose.id, rang: 1 } });
      await b.prisma.devisConversion.create({ data: { devisId: devisClos.id, dossierId: dossierClos, cibleType: 'CHANTIER', cibleId: J.chantierDuDevisClos.id, rang: 2 } });
      J.contratClos = await o.contrat(b.client);
      J.recurrentClos = await recurrentRattache(J.contratClos);
      await detacher(J.recurrentClos);
      J.visiteClose = await intervention({ initiale: J.racineClose, contrat: J.contratClos });
      J.avecBrouillon = await intervention();
      await piece({ affaire: { origine: 'INTERVENTION', id: J.avecBrouillon.id }, statut: 'BROUILLON' });
      J.emiseCetteAnnee = await intervention();
      await piece({ affaire: { origine: 'INTERVENTION', id: J.emiseCetteAnnee.id } });

      // --- Purge : chaîne ancienne dont la pièce date de l'an dernier ---
      J.ancienneFacturee = await intervention({ cree: `${Y - 12}-03-01 09:00:00` });
      await piece({ affaire: { origine: 'INTERVENTION', id: J.ancienneFacturee.id }, jour: `${Y - 1}-06-10` });

      // Dates des pièces, posées en une fois en base, après toutes les émissions.
      await o.sqlReplica(datees.map(([id, jour]) => ['UPDATE "Facture" SET "dateEmission" = $2::date, "dateEcheance" = $2::date WHERE "id" = $1', [id, jour]]));
      const { rows: relues } = await b.sql.query('SELECT "id", "dateEmission"::date::text AS jour FROM "Facture" WHERE "id" = ANY($1::text[])', [datees.map(([id]) => id)]);
      assert.deepEqual(Object.fromEntries(relues.map((r) => [r.id, r.jour])), Object.fromEntries(datees), 'témoin : pièces datées');
      // Contrats de maintenance et contrats récurrents rattachés de la chaîne close : terminés (mode réplica pour le récurrent, figé
      // une fois facturé ou rattaché).
      await o.sqlReplica([
        ['UPDATE "ContratMaintenance" SET "statut" = \'TERMINE\' WHERE "id" = $1', [J.contratClos.id]],
        ['UPDATE "ContratRecurrent" SET "statut" = \'TERMINE\' WHERE "id" = $1', [J.recurrentClos.id]],
      ]);
      const { rows: statuts } = await b.sql.query(`SELECT f."statut", count(*)::int AS n FROM "Facture" f WHERE f."id" = ANY($1::text[]) GROUP BY 1 ORDER BY 1`, [datees.map(([id]) => id)]);
      assert.ok(statuts.some((s) => s.statut === 'REGLEE') && statuts.some((s) => s.statut === 'ANNULEE') && statuts.some((s) => s.statut === 'ABANDONNEE') && statuts.some((s) => s.statut === 'BROUILLON'), `témoin : statuts des pièces ${JSON.stringify(statuts)}`);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Contrat de la migration
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, sections 3 et 5 (C7) : colonne en années entières, 0 à l'installation (QN-C3 A), de 0 à 10 ; toutes les fonctions
    // STABLE, sans SECURITY DEFINER, sans lecture de l'horloge ; « maintenant » en dernier, par défaut CURRENT_TIMESTAMP, pour
    // celles qui disent une échéance ; anciennes signatures de journal_saisie_echue et envoi_document_echu retirées ; clé de la
    // signature en cascade (QN-C2 A, « d'un bloc ») ; noms des déclencheurs inchangés (section 2) ; vidage par
    // refuser_vidage_journal_conserve. Lectures écartées : une colonne nullable ou sans défaut ; 11 ou -1 admis ; une fonction
    // VOLATILE ou qui lirait l'horloge de la session (les attendus à « maintenant » injecté ne prouveraient rien) ; deux surcharges
    // de journal_saisie_echue (l'ancienne, à quatre arguments, que la purge pourrait encore appeler) ; une signature qui resterait
    // seule (RESTRICT) ou qui partirait avec l'intervention ; un déclencheur renommé ou désactivé.
    test('migration : durée supplémentaire NOT NULL, 0 par défaut, CHECK de 0 à 10 ; fonctions STABLE sans SECURITY DEFINER ni horloge, « maintenant » en dernier pour celles d’échéance ; signature en cascade avec son compte rendu ; déclencheurs actifs sous leurs noms', async () => {
      const { rows: [migration] } = await b.sql.query('SELECT "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL AS ok FROM "_prisma_migrations" WHERE "migration_name" = $1', [MIGRATION]);
      assert.equal(migration?.ok, true, `migration ${MIGRATION} appliquée`);
      const { rows: [colonne] } = await b.sql.query(`SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'Parametres' AND column_name = $1`, [CHAMP]);
      assert.deepEqual(colonne, { data_type: 'integer', is_nullable: 'NO', column_default: '0' });
      for (const [valeur, refusee] of [[-1, true], [11, true], [0, false], [10, false], [5, false]]) {
        const erreur = await b.essaiSql([[`UPDATE "Parametres" SET "${CHAMP}" = $1 WHERE "id" = 'singleton'`, [valeur]]]);
        assert.deepEqual(erreur && [erreur.code, erreur.constraint], refusee ? ['23514', 'Parametres_conservationComptesRendusSupplementAns_check'] : null, `valeur ${valeur}`);
      }

      const noms = [...Object.keys(FONCTIONS_ECHEANCE), ...FONCTIONS_AIDES];
      const { rows: fonctions } = await b.sql.query(`SELECT p.proname::text AS nom, p.provolatile::text AS volatilite, p.prosecdef AS "securityDefiner",
          p.proconfig AS reglages, pg_get_expr(p.proargdefaults, 0) AS defauts, p.prosrc AS corps, pg_get_function_identity_arguments(p.oid) AS arguments
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = ANY($1::name[]) ORDER BY 1`, [noms]);
      assert.deepEqual(fonctions.map((f) => f.nom), [...noms].sort(), 'une seule surcharge par fonction');
      for (const f of fonctions) {
        assert.deepEqual([f.volatilite, f.securityDefiner, f.reglages], ['s', false, null], `${f.nom} : STABLE, sans SECURITY DEFINER`);
        assert.ok(!/CURRENT_DATE|CURRENT_TIMESTAMP|now\(\)|clock_timestamp|LOCALTIMESTAMP|statement_timestamp|transaction_timestamp/i.test(f.corps), `${f.nom} : aucune horloge lue :\n${f.corps}`);
        if (FONCTIONS_ECHEANCE[f.nom]) {
          assert.deepEqual([f.arguments, f.defauts], [FONCTIONS_ECHEANCE[f.nom], 'CURRENT_TIMESTAMP'], `${f.nom} : arguments, « maintenant » en dernier, par défaut CURRENT_TIMESTAMP`);
        } else {
          assert.ok(!/maintenant/.test(f.arguments), `${f.nom} : aide sans « maintenant » (${f.arguments})`);
        }
      }

      const { rows: cles } = await b.sql.query(`SELECT conname::text AS nom, confdeltype::text AS suppression FROM pg_constraint
        WHERE conname IN ('InterventionSignature_rapportId_fkey', 'InterventionRapport_interventionId_fkey') ORDER BY 1`);
      assert.deepEqual(cles.map((c) => [c.nom, c.suppression]), [['InterventionRapport_interventionId_fkey', 'r'], ['InterventionSignature_rapportId_fkey', 'c']]);

      const { rows: declencheurs } = await b.sql.query(`SELECT c.relname::text AS "table", t.tgname::text AS nom, f.proname::text AS fonction, t.tgenabled::text AS etat
        FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc f ON f.oid = t.tgfoid
        WHERE NOT t.tgisinternal AND c.relname IN ('InterventionRapport', 'InterventionSignature') ORDER BY 1, 2`);
      assert.deepEqual(declencheurs.map((d) => [d.table, d.nom, d.fonction, d.etat]), [
        ['InterventionRapport', 'intervention_rapport_ajout_seul', 'refuser_modification_compte_rendu_intervention', 'O'],
        ['InterventionRapport', 'intervention_rapport_horodatage', 'horodater_compte_rendu_intervention', 'O'],
        ['InterventionRapport', 'intervention_rapport_sans_vidage', 'refuser_vidage_journal_conserve', 'O'],
        ['InterventionSignature', 'intervention_signature_figee', 'figer_signature_intervention', 'O'],
        ['InterventionSignature', 'intervention_signature_horodatage', 'horodater_signature_intervention', 'O'],
        ['InterventionSignature', 'intervention_signature_sans_vidage', 'refuser_vidage_journal_conserve', 'O'],
      ]);
      // Bornes exportées par le serveur, celles de l'API (C7, choix par défaut, à confirmer).
      assert.deepEqual([conservation.CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MIN, conservation.CONSERVATION_COMPTES_RENDUS_SUPPLEMENT_ANS_MAX], [0, 10]);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Rattachements (RB-1), un test par lien
    // ------------------------------------------------------------------------------------------------------------------

    // Avis de classement, section 3, points 1 à 5 (RB-1) ; cadrage, section 3 (« Fonction des pièces rattachées »). Compte rendu
    // signé le 15-03-2027, pièce du lien datée du 10-06-2029, exercices clos au 31-12 :
    //  - règle 1 : sans le lien, dix ans depuis la signature, échu le 01-01-2038 ; avec, dix ans depuis la pièce, échu le
    //    01-01-2040 (la veille, le 31-12-2039 à 23 h 59, n'est pas échue). Lecture écartée par chaque lien : ce lien ignoré
    //    (vrai le 01-01-2038). Les exclusions (brouillon, abandonnée) sont échues le 01-01-2038, comme le témoin ;
    //  - règle 2 (contrats terminés le temps d'une transaction) : chaîne créée cette année ; sans pièce, la durée sans lien
    //    comptable (cinq ans) depuis le 31-12 de cette année ; avec, dix ans depuis la plus tardive de la dernière activité et de
    //    la pièce. Le 01-01 de l'année + 6 sépare les deux lectures.
    // Témoin : une facture hors affaire du même client et l'échéance d'un contrat récurrent jamais rattaché, datées du 10-06-2029,
    // ne comptent pas (lecture écartée : toutes les pièces du client).
    const SIGNE_LIENS = '2027-03-15 10:00:00';
    const LIENS = [
      ['facture de l’intervention (Facture.interventionId)', 'facture', true],
      ['suite dont l’intervention initiale est facturée', 'suiteDeLInitiale', true],
      ['intervention initiale dont une suite est facturée', 'initialeDeLaSuite', true],
      ['feuille d’une chaîne dont une sœur de sa branche est facturée (racine, branche, feuille, sœur)', 'feuille', true],
      ['chantier de l’intervention (Intervention.chantierId)', 'duChantier', true],
      ['chantier ouvert par le même devis (DevisConversion), sans chantierId sur l’intervention', 'duDevis', true],
      ['facture d’origine CONTRAT du contrat de maintenance de la visite', 'visite', true],
      ['échéance du contrat récurrent rattaché aujourd’hui au contrat de la visite', 'visiteRattachee', true],
      ['échéance d’un contrat récurrent rattaché autrefois, puis détaché', 'visiteDetachee', true],
      ['avoir partiel émis du 10-06-2029 sur une facture du 20-03-2027 (l’avoir recopie le rattachement)', 'avoir', true],
      ['facture ANNULEE par son avoir total', 'annulee', true],
      ['facture REGLEE', 'reglee', true],
      ['facture émise à 0,00 €', 'zero', true],
      ['facture BROUILLON exclue', 'brouillon', false],
      ['échéance abandonnée (ABANDONNEE) exclue', 'visiteAbandon', false],
      ['témoin sans lien : facture hors affaire du même client', 'temoin', false],
      ['témoin sans lien : contrat récurrent jamais rattaché au contrat de la visite', 'visiteLibre', false],
    ];
    for (const [quoi, cle, lie] of LIENS) {
      test(`RB-1 : ${quoi} ${lie ? 'compte' : 'ne compte pas'} dans le terme du compte rendu signé et de la chaîne`, async () => {
        const x = J[cle].id;
        await sousTroisFuseaux([
          ['règle 1, 01-01-2038', Q.signe, [SIGNE_LIENS, x, paris('2038-01-01')], !lie],
          ['règle 1, 31-12-2039', Q.signe, [SIGNE_LIENS, x, paris('2039-12-31', '23:59:59')], !lie],
          ['règle 1, 01-01-2040', Q.signe, [SIGNE_LIENS, x, paris('2040-01-01')], true],
        ], quoi);
        // Règle 2 : contrats et contrats récurrents terminés le temps de la transaction (mode réplica pour le récurrent).
        const fin = Math.max(Y, 2029) + 10;
        await enTransaction(async (cx) => {
          await cx.query('SET LOCAL session_replication_role = replica');
          await cx.query('UPDATE "ContratMaintenance" SET "statut" = \'TERMINE\' WHERE "clientId" = $1 AND "statut" <> \'ANNULE\'', [b.client.id]);
          await cx.query('UPDATE "ContratRecurrent" SET "statut" = \'TERMINE\' WHERE "clientId" = $1 AND "statut" <> \'ANNULE\'', [b.client.id]);
          await cx.query('SET LOCAL session_replication_role = origin');
          await verifierCas(cx, cle === 'brouillon' ? [
            ['règle 2, brouillon rattaché : chaîne jamais close', Q.chaine, [x, paris('2100-01-01')], false],
          ] : [
            [`règle 2, 01-01-${Y + 6}`, Q.chaine, [x, paris(`${Y + 6}-01-01`)], !lie],
            [`règle 2, 31-12-${fin}`, Q.chaine, [x, paris(`${fin}-12-31`, '23:59:59')], !lie],
            [`règle 2, 01-01-${fin + 1}`, Q.chaine, [x, paris(`${fin + 1}-01-01`)], true],
          ], `${quoi}, règle 2`);
        });
      });
    }

    // ------------------------------------------------------------------------------------------------------------------
    // Règle 1 : compte rendu signé
    // ------------------------------------------------------------------------------------------------------------------

    // Avis, section 4 (exemples recalculés), cas 1 à 7, avec leurs exercices ; QN-C1 A. Chaque attendu écarte :
    //  - cas 1 (CR 15-03-2027, facture 20-03-2027, clôture 31-12 → 31-12-2037) : dix ans depuis la date elle-même (vrai dès le
    //    16-03-2037 : le 15-06-2037 est attendu faux) ;
    //  - cas 2 (CR 28-12-2027, facture 05-01-2028 → 31-12-2038) : la signature seule (vrai dès le 01-01-2038) ;
    //  - cas 3 (CR 15-06-2027, facture 10-07-2027, clôture 30-06 → 30-06-2038) : le 31-12 seul (vrai dès le 01-01-2038) ;
    //  - cas 4 (CR 10-05-2027, facture 20-05-2027, avoir partiel 03-02-2029 → 31-12-2039) : l'avoir ignoré (vrai dès le 01-01-2038) ;
    //  - cas 5 (CR 01-12-2027, exercice clos le 29-02-2028 → 28-02-2038) : le 31-12 seul (vrai dès le 01-01-2038) ;
    //  - cas 6 (CR 20-01-2027, clôture 31-01 → 31-12-2037) : la clôture seule (vrai dès le 01-02-2037) ;
    //  - cas 7 (CR 31-12-2027 à 23 h 30 UTC, le 01-01-2028 à Paris et à La Réunion → 31-12-2038) : la signature lue en UTC (vrai
    //    dès le 01-01-2038) ; en Martinique (19 h 30 le 31-12-2027), le jour de la société est le 31-12-2027 → 31-12-2037.
    // Sous trois fuseaux de session : seul compte celui de la société.
    test('règle 1, cas 1 à 7 de l’avis : dix ans depuis la plus tardive de la signature et des pièces rattachées, règle (d) au 31-12, au 30-06, au 31-01 et au 29-02, au fuseau de la société', async () => {
      const t = J.temoin.id;
      await sousTroisFuseaux([
        ['cas 1, 15-06-2037', Q.signe, ['2027-03-15 10:00:00', J.cas1.id, paris('2037-06-15')], false],
        ['cas 1, 31-12-2037', Q.signe, ['2027-03-15 10:00:00', J.cas1.id, paris('2037-12-31', '23:59:59')], false],
        ['cas 1, 01-01-2038', Q.signe, ['2027-03-15 10:00:00', J.cas1.id, paris('2038-01-01')], true],
        ['cas 2, 01-01-2038', Q.signe, ['2027-12-28 10:00:00', J.cas2.id, paris('2038-01-01')], false],
        ['cas 2, 31-12-2038', Q.signe, ['2027-12-28 10:00:00', J.cas2.id, paris('2038-12-31', '23:59:59')], false],
        ['cas 2, 01-01-2039', Q.signe, ['2027-12-28 10:00:00', J.cas2.id, paris('2039-01-01')], true],
        ['cas 2 sans la facture (témoin), 01-01-2038', Q.signe, ['2027-12-28 10:00:00', t, paris('2038-01-01')], true],
        ['cas 4, 01-01-2038', Q.signe, ['2027-05-10 10:00:00', J.cas4.id, paris('2038-01-01')], false],
        ['cas 4, 31-12-2039', Q.signe, ['2027-05-10 10:00:00', J.cas4.id, paris('2039-12-31', '23:59:59')], false],
        ['cas 4, 01-01-2040', Q.signe, ['2027-05-10 10:00:00', J.cas4.id, paris('2040-01-01')], true],
        ['cas 7, Paris, 01-01-2038', Q.signe, ['2027-12-31 23:30:00', t, paris('2038-01-01')], false],
        ['cas 7, Paris, 31-12-2038', Q.signe, ['2027-12-31 23:30:00', t, paris('2038-12-31', '23:59:59')], false],
        ['cas 7, Paris, 01-01-2039', Q.signe, ['2027-12-31 23:30:00', t, paris('2039-01-01')], true],
      ], 'clôture au 31-12');
      await sousTroisFuseaux([
        ['cas 3, 01-01-2038', Q.signe, ['2027-06-15 10:00:00', J.cas3.id, paris('2038-01-01')], false],
        ['cas 3, 30-06-2038', Q.signe, ['2027-06-15 10:00:00', J.cas3.id, paris('2038-06-30', '23:59:59')], false],
        ['cas 3, 01-07-2038', Q.signe, ['2027-06-15 10:00:00', J.cas3.id, paris('2038-07-01')], true],
        ['cas 3 sans la facture (témoin), 01-01-2038', Q.signe, ['2027-06-15 10:00:00', t, paris('2038-01-01')], true],
      ], 'clôture au 30-06', (cx) => poserExercices(cx, '30-06'));
      await sousTroisFuseaux([
        ['cas 5, 01-01-2038', Q.signe, ['2027-12-01 10:00:00', t, paris('2038-01-01')], false],
        ['cas 5, 28-02-2038', Q.signe, ['2027-12-01 10:00:00', t, paris('2038-02-28', '23:59:59')], false],
        ['cas 5, 01-03-2038', Q.signe, ['2027-12-01 10:00:00', t, paris('2038-03-01')], true],
      ], 'clôture au 29-02', (cx) => poserExercices(cx, '29-02'));
      await sousTroisFuseaux([
        ['cas 6, 01-02-2037', Q.signe, ['2027-01-20 10:00:00', t, paris('2037-02-01')], false],
        ['cas 6, 31-12-2037', Q.signe, ['2027-01-20 10:00:00', t, paris('2037-12-31', '23:59:59')], false],
        ['cas 6, 01-01-2038', Q.signe, ['2027-01-20 10:00:00', t, paris('2038-01-01')], true],
      ], 'clôture au 31-01', (cx) => poserExercices(cx, '31-01'));
      for (const [fuseau, cas] of [
        ['Indian/Reunion', [
          ['cas 7, La Réunion, 01-01-2038 à La Réunion', Q.signe, ['2027-12-31 23:30:00', t, '2038-01-01 00:00:00 Indian/Reunion'], false],
          ['cas 7, La Réunion, 01-01-2039 à La Réunion', Q.signe, ['2027-12-31 23:30:00', t, '2039-01-01 00:00:00 Indian/Reunion'], true],
        ]],
        ['America/Martinique', [
          ['cas 7, Martinique, 31-12-2037 à 23 h 59', Q.signe, ['2027-12-31 23:30:00', t, '2037-12-31 23:59:59 America/Martinique'], false],
          ['cas 7, Martinique, 01-01-2038 à minuit', Q.signe, ['2027-12-31 23:30:00', t, '2038-01-01 00:00:00 America/Martinique'], true],
        ]],
      ]) {
        await sousTroisFuseaux(cas, `société au fuseau ${fuseau}`, (cx) => cx.query('UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = \'singleton\'', [fuseau]));
      }
    });

    // QN-C3 A (durée supplémentaire, 0 à l'installation) et N6 (« fin10(j) + N ans se calcule GREATEST(31-12, clôture) + (10 + N)
    // ans : la plus tardive des deux écritures, pour une clôture au 29-02 »). Cas 1 à 2 ans : 31-12-2039 ; cas 5 à 2 ans :
    // 29-02-2028 + 12 ans = 29-02-2040. Lectures écartées : la durée ignorée (vrai le 01-01-2038) ; ajoutée à la date de la
    // signature ; ajoutée après les dix ans (28-02-2038 + 2 ans = 28-02-2040 : vrai le 29-02-2040, attendu faux) ; une durée
    // négative ou absente qui raccourcirait (la ligne de paramètres absente garde dix ans).
    test('règle 1 : la durée supplémentaire (0 et 2 ans) s’ajoute aux dix ans ; au 29-02, ajoutée en une fois (29-02-2040, N6) ; sans ligne de paramètres, dix ans', async () => {
      await sousTroisFuseaux([
        ['cas 1, 0 an, 01-01-2038', Q.signe, ['2027-03-15 10:00:00', J.cas1.id, paris('2038-01-01')], true],
      ], 'durée supplémentaire de 0 an', (cx) => poserSupplement(cx, 0));
      await sousTroisFuseaux([
        ['cas 1, 2 ans, 01-01-2038', Q.signe, ['2027-03-15 10:00:00', J.cas1.id, paris('2038-01-01')], false],
        ['cas 1, 2 ans, 31-12-2039', Q.signe, ['2027-03-15 10:00:00', J.cas1.id, paris('2039-12-31', '23:59:59')], false],
        ['cas 1, 2 ans, 01-01-2040', Q.signe, ['2027-03-15 10:00:00', J.cas1.id, paris('2040-01-01')], true],
      ], 'durée supplémentaire de 2 ans', (cx) => poserSupplement(cx, 2));
      await sousTroisFuseaux([
        ['cas 5, 2 ans, 28-02-2040', Q.signe, ['2027-12-01 10:00:00', J.temoin.id, paris('2040-02-28', '23:59:59')], false],
        ['cas 5, 2 ans, 29-02-2040', Q.signe, ['2027-12-01 10:00:00', J.temoin.id, paris('2040-02-29', '23:59:59')], false],
        ['cas 5, 2 ans, 01-03-2040', Q.signe, ['2027-12-01 10:00:00', J.temoin.id, paris('2040-03-01')], true],
      ], 'clôture au 29-02, durée supplémentaire de 2 ans', async (cx) => { await poserExercices(cx, '29-02'); await poserSupplement(cx, 2); });
      await enTransaction(async (cx) => {
        await cx.query('DELETE FROM "Parametres" WHERE "id" = \'singleton\'');
        await verifierCas(cx, [
          ['sans paramètres, 31-12-2037', Q.signe, ['2027-03-15 10:00:00', J.cas1.id, paris('2037-12-31', '23:59:59')], false],
          ['sans paramètres, 01-01-2038', Q.signe, ['2027-03-15 10:00:00', J.cas1.id, paris('2038-01-01')], true],
        ], 'paramètres absents');
      });
    });

    // Cadrage, notations : « NULL si cet exercice est inconnu (alors rien n'est échu) » ; jour civil NULL sous un fuseau invalide ;
    // compte_rendu_echu lit la signature en base (signée aujourd'hui : dix ans depuis le 31-12 de cette année) ; lot C-b, partie 1,
    // point 1 (QN-962-1 A, B1 de C-a remplacé) : un compte rendu non signé créé aujourd'hui l'est aussi le 01-01 de l'année + 11.
    // Lectures écartées : dix ans comptés sans exercice ; un fuseau invalide qui lèverait une erreur ou supprimerait ; un compte
    // rendu non signé jamais échu (B1 de C-a, abandonné) ; une signature lue ailleurs qu'en base.
    test('règle 1 : sans exercice connu ou sous un fuseau invalide, rien n’est échu ; un compte rendu signé ou non signé aujourd’hui l’est le 01-01 de l’année + 11 (lot C-b)', async () => {
      const signe = await compteRendu(J.temoin.id, { signe: null });
      const libre = await compteRendu(J.temoin.id);
      await sousTroisFuseaux([
        ['signé aujourd’hui, 31-12 de l’année + 10', Q.rapport, [signe.rapport.id, paris(`${Y + 10}-12-31`, '23:59:59')], false],
        ['signé aujourd’hui, 01-01 de l’année + 11', Q.rapport, [signe.rapport.id, paris(`${Y + 11}-01-01`)], true],
        ['non signé créé aujourd’hui, 31-12 de l’année + 10', Q.rapport, [libre.rapport.id, paris(`${Y + 10}-12-31`, '23:59:59')], false],
        ['non signé créé aujourd’hui, 01-01 de l’année + 11', Q.rapport, [libre.rapport.id, paris(`${Y + 11}-01-01`)], true],
        ['compte rendu inconnu, en 2100', Q.rapport, [randomUUID(), paris('2100-01-01')], false],
        ['signature nulle, en 2100', Q.signe, [null, J.temoin.id, paris('2100-01-01')], false],
      ], 'comptes rendus en base');
      await enTransaction(async (cx) => {
        await cx.query('DELETE FROM "ExerciceComptable"');
        await verifierCas(cx, [
          ['sans exercice, cas 1, en 2100', Q.signe, ['2027-03-15 10:00:00', J.cas1.id, paris('2100-01-01')], false],
          ['sans exercice, signé aujourd’hui, en 2100', Q.rapport, [signe.rapport.id, paris('2100-01-01')], false],
          ['sans exercice, non signé créé aujourd’hui, en 2100', Q.rapport, [libre.rapport.id, paris('2100-01-01')], false],
        ], 'aucun exercice saisi');
      });
      await enTransaction(async (cx) => {
        await cx.query('UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = \'singleton\'', ['Fuseau/Inexistant']);
        await verifierCas(cx, [
          ['fuseau invalide, cas 1, en 2100', Q.signe, ['2027-03-15 10:00:00', J.cas1.id, '2100-01-01 00:00:00+00'], false],
          ['fuseau invalide, chaîne close, en 2100', Q.chaine, [J.temoin.id, '2100-01-01 00:00:00+00'], false],
        ], 'fuseau invalide');
      });
      // Audit des droits de #962, T2 : fuseau vide ou nul lu à Paris (jour_civil_societe), comme le lot B. Signature du 31-12-2027 à
      // 23 h 30 UTC, le 01-01-2028 à Paris : fin le 31-12-2038 ; lue en UTC, fin le 31-12-2037, échue le 01-01-2038 à midi.
      for (const fuseau of [null, '', '  ']) {
        await enTransaction(async (cx) => {
          await cx.query('UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = \'singleton\'', [fuseau]);
          await verifierCas(cx, [
            ['fuseau vide, 01-01-2038 à midi', Q.signe, ['2027-12-31 23:30:00', J.temoin.id, paris('2038-01-01', '12:00:00')], false],
            ['fuseau vide, 01-01-2039', Q.signe, ['2027-12-31 23:30:00', J.temoin.id, paris('2039-01-01')], true],
          ], `fuseau ${JSON.stringify(fuseau)} lu à Paris`);
        });
      }
      // Avant le premier exercice : inconnu, rien n'est échu.
      await sousTroisFuseaux([
        ['signature de 2009, avant le premier exercice, en 2100', Q.signe, ['2009-06-15 10:00:00', J.temoin.id, paris('2100-01-01')], false],
      ], 'signature antérieure au premier exercice');
    });

    // Lot C-b, partie 1, points 1 et 2 (QN-962-1 A : « La même règle que le compte rendu signé, comptée depuis la date du compte
    // rendu ») : départ = date de la signature (signé, inchangé) ou de création du compte rendu (non signé) ; « jour(maintenant) >
    // fin10(GREATEST(jour(départ), pièces émises de la chaîne), supplément) » ; entrée INTERVENTION_RAPPORT d'un compte rendu non
    // signé : règle de C-a (« compte rendu absent ET règle 1 sur la date de l'entrée »). Comptes rendus écrits pour ce test sur une
    // intervention créée le 01-02-2025, sans pièce, et sur celle du cas 2 (pièce du 05-01-2028) ; exercices clos au 31-12. Chaque
    // attendu écarte :
    //  - non signé créé le 15-03-2027 (fin le 31-12-2037) : départ = création de l'intervention (fin le 31-12-2035 : vrai dès le
    //    01-01-2036, attendu faux) ; règle 2 de la chaîne sans pièce, cinq ans (vrai dès le 01-01-2033) ; dix ans jour pour jour
    //    (vrai dès le 16-03-2037 : le 15-06-2037 est attendu faux) ; un non signé jamais échu (B1 de C-a : le 01-01-2038 est attendu
    //    vrai) ;
    //  - même compte rendu, durée supplémentaire de 2 ans (fin le 31-12-2039) : durée ignorée pour le non signé (vrai le 01-01-2038) ;
    //  - non signé créé le 15-03-2027 sur l'intervention du cas 2 (fin le 31-12-2038) : pièces ignorées (vrai le 01-01-2038) ;
    //  - non signé créé le 31-12-2027 à 23 h 30 UTC (01-01-2028 à Paris ; fin le 31-12-2038) : création lue en UTC ou au fuseau de
    //    la session (vrai le 01-01-2038) ;
    //  - signé le 15-03-2027, créé le 15-03-2025 (fin le 31-12-2037) : départ = création pour un signé aussi (vrai dès le 01-01-2036) ;
    //  - entrée INTERVENTION_RAPPORT du 15-03-2027 d'un non signé : retenue tant qu'il existe (lecture écartée : l'entrée supprimée
    //    avant lui) ; lui parti, échue comme lui (et, sur l'intervention du cas 2, avec la pièce).
    test('lot C-b, compte rendu non signé : dix ans depuis la plus tardive de sa création et des pièces de la chaîne, plus la durée supplémentaire, au fuseau de la société ; le signé part toujours de sa signature ; son entrée suit la règle de C-a', async () => {
      const x25 = await intervention({ cree: '2025-02-01 09:00:00' });
      const libre27 = await compteRendu(x25.id, { cree: '2027-03-15 10:00:00' });
      const libreMinuit = await compteRendu(x25.id, { cree: '2027-12-31 23:30:00' });
      const signe27 = await compteRendu(x25.id, { cree: '2025-03-15 10:00:00', signe: '2027-03-15 10:00:00' });
      const libreCas2 = await compteRendu(J.cas2.id, { cree: '2027-03-15 10:00:00' });
      const cr = (quoi, rapport, jour, heure, attendu) => [quoi, Q.rapport, [rapport.rapport.id, paris(jour, heure)], attendu];
      await sousTroisFuseaux([
        cr('non signé du 15-03-2027, 01-01-2033', libre27, '2033-01-01', undefined, false),
        cr('non signé du 15-03-2027, 01-01-2036', libre27, '2036-01-01', undefined, false),
        cr('non signé du 15-03-2027, 15-06-2037', libre27, '2037-06-15', undefined, false),
        cr('non signé du 15-03-2027, 31-12-2037 à 23 h 59', libre27, '2037-12-31', '23:59:59', false),
        cr('non signé du 15-03-2027, 01-01-2038', libre27, '2038-01-01', undefined, true),
        cr('non signé, pièce du 05-01-2028, 01-01-2038', libreCas2, '2038-01-01', undefined, false),
        cr('non signé, pièce du 05-01-2028, 31-12-2038 à 23 h 59', libreCas2, '2038-12-31', '23:59:59', false),
        cr('non signé, pièce du 05-01-2028, 01-01-2039', libreCas2, '2039-01-01', undefined, true),
        cr('non signé du 31-12-2027 à 23 h 30 UTC, 01-01-2038', libreMinuit, '2038-01-01', undefined, false),
        cr('non signé du 31-12-2027 à 23 h 30 UTC, 31-12-2038 à 23 h 59', libreMinuit, '2038-12-31', '23:59:59', false),
        cr('non signé du 31-12-2027 à 23 h 30 UTC, 01-01-2039', libreMinuit, '2039-01-01', undefined, true),
        cr('signé le 15-03-2027, créé le 15-03-2025, 01-01-2036', signe27, '2036-01-01', undefined, false),
        cr('signé le 15-03-2027, créé le 15-03-2025, 31-12-2037 à 23 h 59', signe27, '2037-12-31', '23:59:59', false),
        cr('signé le 15-03-2027, créé le 15-03-2025, 01-01-2038', signe27, '2038-01-01', undefined, true),
        ['entrée RAPPORT du non signé présent, en 2100', Q.saisie, ['INTERVENTION_RAPPORT', 'CREATION', libre27.rapport.id, x25.id, null, '2027-03-15 10:00:00', paris('2100-01-01')], false],
      ], 'durée supplémentaire de 0 an');
      await sousTroisFuseaux([
        cr('non signé du 15-03-2027, 2 ans, 01-01-2038', libre27, '2038-01-01', undefined, false),
        cr('non signé du 15-03-2027, 2 ans, 31-12-2039 à 23 h 59', libre27, '2039-12-31', '23:59:59', false),
        cr('non signé du 15-03-2027, 2 ans, 01-01-2040', libre27, '2040-01-01', undefined, true),
        cr('signé le 15-03-2027, 2 ans, 31-12-2039 à 23 h 59', signe27, '2039-12-31', '23:59:59', false),
        cr('signé le 15-03-2027, 2 ans, 01-01-2040', signe27, '2040-01-01', undefined, true),
      ], 'durée supplémentaire de 2 ans', (cx) => poserSupplement(cx, 2));
      // Comptes rendus non signés partis (comme la purge l'aura fait) : leur entrée suit la règle 1 depuis sa date.
      const entree = (quoi, rapport, x, jour, attendu) => [quoi, Q.saisie, ['INTERVENTION_RAPPORT', 'CREATION', rapport.rapport.id, x, null, '2027-03-15 10:00:00', paris(jour)], attendu];
      await enTransaction(async (cx) => {
        await supprimerSansGarde(cx, 'InterventionRapport', [libre27.rapport.id, libreCas2.rapport.id]);
        await verifierCas(cx, [
          entree('entrée RAPPORT, non signé parti, 31-12-2037', libre27, x25.id, '2037-12-31', false),
          entree('entrée RAPPORT, non signé parti, 01-01-2038', libre27, x25.id, '2038-01-01', true),
          entree('entrée RAPPORT, non signé parti, pièce du 05-01-2028, 01-01-2038', libreCas2, J.cas2.id, '2038-01-01', false),
          entree('entrée RAPPORT, non signé parti, pièce du 05-01-2028, 01-01-2039', libreCas2, J.cas2.id, '2039-01-01', true),
        ], 'comptes rendus non signés partis');
      });
    });

    // N7 du contrôle de cohérence : « La date d'une pièce est dateEmission::date, sans fuseau ». Facture du 01-01-2028, société en
    // Martinique (UTC − 4), compte rendu signé le 15-06-2027 : fin le 31-12-2038. Lecture écartée : la date de la pièce prise comme
    // un instant (minuit UTC le 01-01-2028, soit le 31-12-2027 à 20 h en Martinique : fin le 31-12-2037, vrai le 01-01-2038).
    test('N7 : une facture du 01-01-2028 compte pour 2028 sous le fuseau America/Martinique (date seule, sans fuseau)', async () => {
      await sousTroisFuseaux([
        ['01-01-2038 à midi en Martinique', Q.signe, ['2027-06-15 12:00:00', J.martinique.id, '2038-01-01 12:00:00 America/Martinique'], false],
        ['31-12-2038 à 23 h 59 en Martinique', Q.signe, ['2027-06-15 12:00:00', J.martinique.id, '2038-12-31 23:59:59 America/Martinique'], false],
        ['01-01-2039 à minuit en Martinique', Q.signe, ['2027-06-15 12:00:00', J.martinique.id, '2039-01-01 00:00:00 America/Martinique'], true],
      ], 'société en Martinique', (cx) => cx.query('UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = \'singleton\'', ['America/Martinique']));
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Règle 2 : chaîne d'interventions
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, section 3, « Chaîne close » (B2) : toutes ses interventions TERMINEE ou ANNULEE, aucune « à suivre », aucune facture
    // BROUILLON rattachée, tout chantier rattaché (le sien ou celui du même devis), contrat de maintenance et contrat récurrent
    // rattaché aujourd'hui ou autrefois TERMINE ou ANNULE ; « Une chaîne ouverte n'est jamais échue ». Chaîne témoin close sans
    // pièce (racine avec son chantier, suite issue d'un devis qui a ouvert un chantier, visite d'un contrat dont le contrat récurrent
    // a été détaché), créée cette année : échue le 01-01 de l'année + 6 (cinq ans sans lien). Une seule condition rompue par
    // transaction annulée : jamais échue (en 2100). Lectures écartées : la lettre de N-B2 A seule (« terminées ou annulées » :
    // le chantier, le contrat, la marque « à suivre » ou le brouillon n'empêcheraient rien) ; le contrat récurrent détaché oublié.
    test('règle 2 : une chaîne ouverte n’est jamais échue (intervention ou suite en cours, « à suivre », brouillon rattaché, chantier ou chantier du même devis en cours, contrat actif ou suspendu, contrat récurrent rattaché aujourd’hui ou autrefois actif) ; close, elle l’est', async () => {
      const racine = J.racineClose.id;
      const cas = (attendu, quoi) => [[`${quoi}, en 2100`, Q.chaine, [racine, paris('2100-01-01')], attendu], [`${quoi}, depuis la visite, en 2100`, Q.chaine, [J.visiteClose.id, paris('2100-01-01')], attendu]];
      await sousTroisFuseaux([
        ...cas(true, 'chaîne close'),
        ['chaîne close, 31-12 de l’année + 5', Q.chaine, [racine, paris(`${Y + 5}-12-31`, '23:59:59')], false],
        ['chaîne close, 01-01 de l’année + 6', Q.chaine, [racine, paris(`${Y + 6}-01-01`)], true],
      ], 'chaîne close');
      const ruptures = [
        ['suite EN_COURS', 'UPDATE "Intervention" SET "statut" = \'EN_COURS\' WHERE "id" = $1', [J.suiteClose.id]],
        ['suite PLANIFIEE', 'UPDATE "Intervention" SET "statut" = \'PLANIFIEE\' WHERE "id" = $1', [J.suiteClose.id]],
        ['racine A_PLANIFIER', 'UPDATE "Intervention" SET "statut" = \'A_PLANIFIER\' WHERE "id" = $1', [racine]],
        ['visite terminée et « à suivre »', 'UPDATE "Intervention" SET "aSuivre" = true WHERE "id" = $1', [J.visiteClose.id]],
        ['chantier de la racine EN_COURS', 'UPDATE "Chantier" SET "statut" = \'EN_COURS\' WHERE "id" = $1', [J.racineClose.chantierId]],
        ['chantier ouvert par le même devis EN_COURS', 'UPDATE "Chantier" SET "statut" = \'EN_COURS\' WHERE "id" = $1', [J.chantierDuDevisClos.id]],
        ['contrat de maintenance ACTIF', 'UPDATE "ContratMaintenance" SET "statut" = \'ACTIF\' WHERE "id" = $1', [J.contratClos.id]],
        ['contrat de maintenance SUSPENDU', 'UPDATE "ContratMaintenance" SET "statut" = \'SUSPENDU\' WHERE "id" = $1', [J.contratClos.id]],
        ['contrat récurrent détaché ACTIF', 'UPDATE "ContratRecurrent" SET "statut" = \'ACTIF\' WHERE "id" = $1', [J.recurrentClos.id]],
      ];
      for (const [quoi, requete, valeurs] of ruptures) {
        await enTransaction(async (cx) => {
          await cx.query('SET LOCAL session_replication_role = replica');
          const res = await cx.query(requete, valeurs);
          assert.equal(res.rowCount, 1, `${quoi} : une ligne changée`);
          await cx.query('SET LOCAL session_replication_role = origin');
          await verifierCas(cx, cas(false, quoi), quoi);
        });
      }
      // Contrat récurrent rattaché aujourd'hui (et non plus seulement autrefois) et actif : chaîne ouverte.
      await enTransaction(async (cx) => {
        await cx.query('SET LOCAL session_replication_role = replica');
        await cx.query('UPDATE "ContratMaintenance" SET "contratRecurrentId" = $2 WHERE "id" = $1', [J.contratClos.id, J.recurrentLibre.id]);
        await cx.query('SET LOCAL session_replication_role = origin');
        await verifierCas(cx, cas(false, 'contrat récurrent rattaché aujourd’hui et actif'), 'rattaché aujourd’hui');
      });
      // Contrat de maintenance ANNULE, intervention ANNULEE : close.
      await enTransaction(async (cx) => {
        await cx.query('SET LOCAL session_replication_role = replica');
        await cx.query('UPDATE "ContratMaintenance" SET "statut" = \'ANNULE\', "annuleLe" = CURRENT_TIMESTAMP, "annuleParId" = $2, "motifAnnulation" = \'TEST annulation\' WHERE "id" = $1', [J.contratClos.id, b.secours.id]);
        await cx.query('UPDATE "Intervention" SET "statut" = \'ANNULEE\' WHERE "id" = $1', [J.suiteClose.id]);
        await cx.query('SET LOCAL session_replication_role = origin');
        await verifierCas(cx, cas(true, 'contrat annulé, suite annulée'), 'annulés');
      });
      // Brouillon rattaché : jamais close ; une fois émise, la pièce du jour donne dix ans (31-12 de l'année + 10).
      await sousTroisFuseaux([
        ['brouillon rattaché, en 2100', Q.chaine, [J.avecBrouillon.id, paris('2100-01-01')], false],
        ['pièce émise cette année, 01-01 de l’année + 6', Q.chaine, [J.emiseCetteAnnee.id, paris(`${Y + 6}-01-01`)], false],
        ['pièce émise cette année, 31-12 de l’année + 10', Q.chaine, [J.emiseCetteAnnee.id, paris(`${Y + 10}-12-31`, '23:59:59')], false],
        ['pièce émise cette année, 01-01 de l’année + 11', Q.chaine, [J.emiseCetteAnnee.id, paris(`${Y + 11}-01-01`)], true],
        ['intervention inconnue, en 2100', Q.chaine, [randomUUID(), paris('2100-01-01')], false],
      ], 'brouillon et pièce émise');
    });

    // Avis de classement, section 2, cas 2 (N-B2) : création le 01-02-2027, intervention restée ouverte, terminée le 10-03-2033,
    // facturée le 20-03-2033. Avec la facture : dix ans dès la facture (fin le 31-12-2043) ; sans pièce : cinq ans depuis la
    // dernière activité (fin le 31-12-2038). Toutes les entrées INTERVENTION de la chaîne, quelle que soit leur action (avis de
    // classement, point 3), suivent la chaîne. Lectures écartées : la purge entrée par entrée (la création, cinq ans depuis 2027 :
    // vrai le 01-01-2033) ; la chaîne sans pièce comptée depuis sa création (vrai le 01-01-2033) ; la facture ignorée (vrai le
    // 01-01-2039) ; une intervention restée ouverte échue (en 2100).
    test('règle 2, cas 2 de l’avis de classement : une chaîne facturée en 2033 garde toutes ses entrées jusqu’au 31-12-2043, sans facture jusqu’au 31-12-2038 ; ouverte, jamais', async () => {
      const cas = [];
      for (const action of ['CREATION', 'CHANGEMENT_STATUT', 'SITE_CORRIGE', 'RETRAIT_PLANNING']) {
        const entree = (x, m) => [x.id === J.classementFacture.id ? 'facturée' : 'sans pièce', Q.saisie, ['INTERVENTION', action, x.id, x.id, null, '2027-02-01 09:00:00', paris(m[0], m[1])]];
        for (const [x, m, attendu] of [
          [J.classementFacture, ['2033-01-01', '00:00:00'], false], [J.classementFacture, ['2039-01-01', '00:00:00'], false],
          [J.classementFacture, ['2043-12-31', '23:59:59'], false], [J.classementFacture, ['2044-01-01', '00:00:00'], true],
          [J.classementSansPiece, ['2033-01-01', '00:00:00'], false], [J.classementSansPiece, ['2038-12-31', '23:59:59'], false],
          [J.classementSansPiece, ['2039-01-01', '00:00:00'], true],
        ]) {
          const [quoi, requete, valeurs] = entree(x, m);
          cas.push([`${action}, ${quoi}, ${m.join(' ')}`, requete, valeurs, attendu]);
        }
      }
      await sousTroisFuseaux(cas, 'cas 2 de l’avis de classement');
      await enTransaction(async (cx) => {
        await cx.query('UPDATE "Intervention" SET "statut" = \'EN_COURS\' WHERE "id" = ANY($1::text[])', [[J.classementFacture.id, J.classementSansPiece.id]]);
        await verifierCas(cx, [
          ['facturée, restée ouverte, en 2100', Q.saisie, ['INTERVENTION', 'CREATION', J.classementFacture.id, J.classementFacture.id, null, '2027-02-01 09:00:00', paris('2100-01-01')], false],
          ['sans pièce, restée ouverte, en 2100', Q.saisie, ['INTERVENTION', 'CREATION', J.classementSansPiece.id, J.classementSansPiece.id, null, '2027-02-01 09:00:00', paris('2100-01-01')], false],
        ], 'chaîne ouverte');
      });
    });

    // Cadrage, section 3, « Dernière activité » et choix C2 (« toutes les dates, y compris updatedAt et les entrées des autres
    // cibles : le plus prudent ») ; caller : la date d'une facture BROUILLON n'y entre pas. Chaîne close sans pièce dont toutes les
    // dates sont du 10-05-2027 (échue le 01-01-2033), sauf une, du 01-06-2029 (échue le 01-01-2035). Lecture écartée pour chaque
    // source : cette date ignorée (vrai le 01-01-2033). Suite créée tard (02-04-2031) : la chaîne repousse au 01-01-2037 ; tant que
    // la suite est ouverte, la chaîne ne l'est jamais (chaîne rouverte, cadrage section 6, « suite créée après une purge »).
    test('règle 2 : la dernière activité est la plus tardive des dates de la chaîne (mise à jour, entrée de toute cible, compte rendu, signature, envoi, sur une suite aussi) ; une suite créée tard repousse la chaîne, et la rouvre tant qu’elle est ouverte', async () => {
      const ancien = '2027-05-10 09:00:00';
      const tard = '2029-06-01 09:00:00';
      const chaine = async (sources) => {
        const x = await intervention({ cree: ancien, maj: sources.maj ?? ancien });
        const lignes = [['JournalSaisieChantier', saisie('INTERVENTION', 'CREATION', { interventionId: x.id, cree: ancien })]];
        if (sources.entree) lignes.push(['JournalSaisieChantier', saisie('COUT_INTERVENTION_HEURE', 'CREATION', { interventionId: x.id, cree: tard })]);
        if (sources.envoi) lignes.push(['EnvoiDocument', envoi({ interventionId: x.id, cree: tard })]);
        await ecrire(lignes);
        if (sources.rapport) await compteRendu(x.id, { cree: tard });
        if (sources.signature) await compteRendu(x.id, { cree: ancien, signe: tard });
        if (sources.suite) {
          const s = await intervention({ initiale: x, cree: ancien });
          await ecrire([['JournalSaisieChantier', saisie('INTERVENTION', 'CHANGEMENT_STATUT', { interventionId: s.id, cree: tard })]]);
        }
        return x;
      };
      const sansSource = await chaine({});
      const sources = [
        ['mise à jour de l’intervention (updatedAt)', await chaine({ maj: tard })],
        ['entrée d’une autre cible (coût d’une heure)', await chaine({ entree: true })],
        ['compte rendu non signé', await chaine({ rapport: true })],
        ['signature d’un compte rendu', await chaine({ signature: true })],
        ['envoi du compte rendu', await chaine({ envoi: true })],
        ['entrée d’une suite', await chaine({ suite: true })],
      ];
      const cas = [
        ['témoin sans source tardive, 31-12-2032', Q.chaine, [sansSource.id, paris('2032-12-31', '23:59:59')], false],
        ['témoin sans source tardive, 01-01-2033', Q.chaine, [sansSource.id, paris('2033-01-01')], true],
      ];
      for (const [quoi, x] of sources) {
        cas.push(
          [`${quoi}, 01-01-2033`, Q.chaine, [x.id, paris('2033-01-01')], false],
          [`${quoi}, 31-12-2034`, Q.chaine, [x.id, paris('2034-12-31', '23:59:59')], false],
          [`${quoi}, 01-01-2035`, Q.chaine, [x.id, paris('2035-01-01')], true],
        );
      }
      await sousTroisFuseaux(cas, 'dernière activité');

      // Suite créée le 02-04-2031, terminée : la chaîne repousse ; ouverte : jamais échue.
      const initiale = await chaine({});
      await enTransaction(async (cx) => {
        await intervention({ initiale, cree: '2031-04-02 09:00:00' }, cx);
        await verifierCas(cx, [
          ['suite terminée créée en 2031, 01-01-2033', Q.chaine, [initiale.id, paris('2033-01-01')], false],
          ['suite terminée créée en 2031, 31-12-2036', Q.chaine, [initiale.id, paris('2036-12-31', '23:59:59')], false],
          ['suite terminée créée en 2031, 01-01-2037', Q.chaine, [initiale.id, paris('2037-01-01')], true],
          ['entrée de l’initiale, 01-01-2033', Q.saisie, ['INTERVENTION', 'CREATION', initiale.id, initiale.id, null, ancien, paris('2033-01-01')], false],
        ], 'suite créée tard');
      });
      await enTransaction(async (cx) => {
        await intervention({ initiale, statut: 'A_PLANIFIER', cree: '2031-04-02 09:00:00' }, cx);
        await verifierCas(cx, [
          ['suite à planifier, en 2100', Q.chaine, [initiale.id, paris('2100-01-01')], false],
          ['entrée de l’initiale, suite à planifier, en 2100', Q.saisie, ['INTERVENTION', 'CREATION', initiale.id, initiale.id, null, ancien, paris('2100-01-01')], false],
        ], 'chaîne rouverte');
      });
      // Durée sans lien réglée à un an : la chaîne sans source part le 01-01-2029.
      await enTransaction(async (cx) => {
        await cx.query('UPDATE "Parametres" SET "conservationSansLienComptableAns" = 1 WHERE "id" = \'singleton\'');
        await verifierCas(cx, [
          ['un an, 31-12-2028', Q.chaine, [sansSource.id, paris('2028-12-31', '23:59:59')], false],
          ['un an, 01-01-2029', Q.chaine, [sansSource.id, paris('2029-01-01')], true],
        ], 'durée sans lien d’un an');
      });
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Entrées d'un compte rendu, envois
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, section 3, gardes du journal des chantiers : INTERVENTION_RAPPORT seulement si le compte rendu n'existe plus et que
    // la règle 1 (date de l'entrée) est échue ; INTERVENTION_SIGNATURE de même pour la signature ; B1 : l'entrée d'un compte rendu
    // non signé ne part pas tant qu'il existe. Entrée du 15-03-2027 d'une intervention dont la pièce est du 10-06-2029 : échue le
    // 01-01-2040 (sans la pièce, le 01-01-2038). Lectures écartées : une entrée supprimée alors que son compte rendu ou sa signature
    // existe encore ; une entrée qui ignorerait les pièces de la chaîne ; la durée supplémentaire ignorée pour les entrées.
    test('entrées d’un compte rendu : jamais tant que le compte rendu (signé ou non) ou la signature existe ; ensuite, règle 1 depuis la date de l’entrée, pièces et durée supplémentaire comprises', async () => {
      const signe = await compteRendu(J.facture.id, { signe: null });
      const libre = await compteRendu(J.facture.id);
      const disparu = randomUUID();
      const cas = (quoi, cible, cibleId, x, m, attendu) => [quoi, Q.saisie, [cible, 'CREATION', cibleId, x, null, '2027-03-15 10:00:00', paris(m)], attendu];
      await sousTroisFuseaux([
        cas('RAPPORT, compte rendu signé existant, 2100', 'INTERVENTION_RAPPORT', signe.rapport.id, J.facture.id, '2100-01-01', false),
        cas('RAPPORT, compte rendu non signé existant, 2100', 'INTERVENTION_RAPPORT', libre.rapport.id, J.facture.id, '2100-01-01', false),
        cas('SIGNATURE, signature existante, 2100', 'INTERVENTION_SIGNATURE', signe.signature.id, J.facture.id, '2100-01-01', false),
        cas('RAPPORT disparu, pièce de 2029, 01-01-2038', 'INTERVENTION_RAPPORT', disparu, J.facture.id, '2038-01-01', false),
        cas('RAPPORT disparu, pièce de 2029, 01-01-2040', 'INTERVENTION_RAPPORT', disparu, J.facture.id, '2040-01-01', true),
        cas('SIGNATURE disparue, pièce de 2029, 31-12-2039', 'INTERVENTION_SIGNATURE', disparu, J.facture.id, '2039-12-31', false),
        cas('SIGNATURE disparue, pièce de 2029, 01-01-2040', 'INTERVENTION_SIGNATURE', disparu, J.facture.id, '2040-01-01', true),
        cas('RAPPORT disparu, sans pièce, 01-01-2038', 'INTERVENTION_RAPPORT', disparu, J.temoin.id, '2038-01-01', true),
        cas('SIGNATURE disparue, sans pièce, 31-12-2037', 'INTERVENTION_SIGNATURE', disparu, J.temoin.id, '2037-12-31', false),
      ], 'entrées d’un compte rendu');
      await sousTroisFuseaux([
        cas('RAPPORT disparu, sans pièce, 2 ans, 01-01-2038', 'INTERVENTION_RAPPORT', disparu, J.temoin.id, '2038-01-01', false),
        cas('RAPPORT disparu, sans pièce, 2 ans, 01-01-2040', 'INTERVENTION_RAPPORT', disparu, J.temoin.id, '2040-01-01', true),
      ], 'durée supplémentaire de 2 ans', (cx) => poserSupplement(cx, 2));
    });

    // Cadrage, section 3, règle 3 (N-V3 b, choix C6) : envoi du compte rendu d'une intervention, échu quand sa chaîne l'est ;
    // envoi d'un rapport de chantier, dix ans depuis l'envoi (règle (d)). Lot C-b, partie 1, point 3 : l'un et l'autre attendent
    // qu'il ne reste **aucun compte rendu** (signé ou non) de l'intervention, ou d'une intervention du chantier
    // (Intervention.chantierId). Envoi du 15-03-2027 (fin le 31-12-2037). Lectures écartées : l'envoi d'un compte rendu supprimé
    // avec un compte rendu (signé ou non) encore présent, ou avant sa chaîne ; l'envoi d'un rapport de chantier supprimé avant dix
    // ans, ou tant qu'un compte rendu du chantier reste (signé ou non : la règle de C-a, qui ne regardait que les signés, rendrait
    // vrai l'envoi du chantier au compte rendu non signé) ; aucun document : jamais.
    test('envois : celui d’un compte rendu suit sa chaîne, une fois tous les comptes rendus de l’intervention supprimés ; celui d’un rapport de chantier, dix ans depuis l’envoi, une fois tous ceux du chantier supprimés (lot C-b)', async () => {
      const chantier = await o.chantier(b.client, { statut: 'TERMINE' });
      await intervention({ chantier });
      const chantierSigne = await o.chantier(b.client, { statut: 'TERMINE' });
      const signeeDuChantier = await intervention({ chantier: chantierSigne });
      await compteRendu(signeeDuChantier.id, { signe: null });
      const chantierNonSigne = await o.chantier(b.client, { statut: 'TERMINE' });
      const nonSigneeDuChantier = await intervention({ chantier: chantierNonSigne });
      await compteRendu(nonSigneeDuChantier.id); // non signé : retient l'envoi du rapport de chantier (lot C-b)
      const signee = await intervention();
      await compteRendu(signee.id, { signe: null });
      const nonSignee = await intervention();
      await compteRendu(nonSignee.id); // non signé : retient l'envoi du compte rendu (lot C-b)
      const close = await intervention();
      const ouverte = await intervention({ statut: 'EN_COURS' });
      // J.reglee : chaîne close, pièce du 10-06-2029, aucun compte rendu.
      const envoye = '2027-03-15 10:00:00+00';
      const cr = (x, m) => [null, null, null, x, null, envoye, m];
      const ch = (c, m) => [null, null, null, null, c, envoye, m];
      await sousTroisFuseaux([
        ['compte rendu, chaîne close sans pièce, 31-12 de l’année + 5', Q.envoi, cr(close.id, paris(`${Y + 5}-12-31`, '23:59:59')), false],
        ['compte rendu, chaîne close sans pièce, 01-01 de l’année + 6', Q.envoi, cr(close.id, paris(`${Y + 6}-01-01`)), true],
        ['compte rendu non signé présent, 01-01 de l’année + 6', Q.envoi, cr(nonSignee.id, paris(`${Y + 6}-01-01`)), false],
        ['compte rendu non signé présent, 2100', Q.envoi, cr(nonSignee.id, paris('2100-01-01')), false],
        ['compte rendu signé présent, 2100', Q.envoi, cr(signee.id, paris('2100-01-01')), false],
        ['compte rendu, chaîne ouverte, 2100', Q.envoi, cr(ouverte.id, paris('2100-01-01')), false],
        ['compte rendu, chaîne avec pièce de 2029, 31-12-2039', Q.envoi, cr(J.reglee.id, paris('2039-12-31', '23:59:59')), false],
        ['compte rendu, chaîne avec pièce de 2029, 01-01-2040', Q.envoi, cr(J.reglee.id, paris('2040-01-01')), true],
        ['rapport de chantier sans compte rendu, 31-12-2037', Q.envoi, ch(chantier.id, paris('2037-12-31', '23:59:59')), false],
        ['rapport de chantier sans compte rendu, 01-01-2038', Q.envoi, ch(chantier.id, paris('2038-01-01')), true],
        ['rapport de chantier, compte rendu signé d’une intervention du chantier, 2100', Q.envoi, ch(chantierSigne.id, paris('2100-01-01')), false],
        ['rapport de chantier, compte rendu non signé d’une intervention du chantier, 2100', Q.envoi, ch(chantierNonSigne.id, paris('2100-01-01')), false],
        ['aucun document, 2100', Q.envoi, [null, null, null, null, null, envoye, paris('2100-01-01')], false],
      ], 'envois');
    });

    // B3 du contrôle de cohérence : « une entrée RATTACHEMENT_CONTRAT_RECURRENT ou DETACHEMENT_CONTRAT_RECURRENT d'un contrat de
    // maintenance ne part, en plus de ses dix ans (lot B), que s'il ne reste, pour aucune chaîne qui contient une intervention de ce
    // contrat, ni compte rendu signé, ni entrée INTERVENTION, ni envoi d'un compte rendu : le terme d'un compte rendu signé ne peut
    // pas raccourcir quand ces entrées partent ». Chiffrage (avis de classement, cas 3) : contrat rattaché le 15-01-2027, échéance
    // du 20-06-2036, détaché le 05-07-2036 ; compte rendu de la visite signé le 10-06-2035.
    //  - Durée supplémentaire de 5 ans : le compte rendu court jusqu'au 31-12-2051 (échéance de 2036) ; l'entrée de détachement, à
    //    dix ans au 31-12-2046, reste tant que le compte rendu reste. Témoin : sans les deux entrées, le compte rendu ne verrait plus
    //    l'échéance et partirait dès le 01-01-2051 (terme raccourci d'un an, ce que B3 interdit).
    //  - Durée supplémentaire de 0 : compte rendu et entrée échus le 01-01-2047 ; l'entrée ne part qu'après le compte rendu.
    // Lectures écartées : le classement du lot B seul (entrée échue le 01-01-2047 avec le compte rendu encore là) ; une rétention
    // qui ignorerait une suite de la visite, une entrée INTERVENTION ou un envoi de compte rendu ; une rétention pour toujours.
    test('B3 : les entrées de rattachement et de détachement d’un contrat récurrent restent tant qu’un compte rendu signé, une entrée ou un envoi d’une chaîne de ses visites reste (durée supplémentaire 0 et 5 ans)', async () => {
      const v = J.visiteB3.id;
      const m = J.contratB3;
      const det = (quand) => [`détachement, ${quand}`, Q.saisie, ['CONTRAT', 'DETACHEMENT_CONTRAT_RECURRENT', J.detachementB3.id, null, m.id, '2036-07-05 10:00:00', paris(quand)]];
      const rat = (quand) => [`rattachement, ${quand}`, Q.saisie, ['CONTRAT', 'RATTACHEMENT_CONTRAT_RECURRENT', J.rattachementB3.id, null, m.id, '2027-01-15 10:00:00', paris(quand)]];
      const crb3 = (quand) => [`compte rendu, ${quand}`, Q.signe, ['2035-06-10 10:00:00', v, paris(quand)]];
      const avec = (c, attendu) => [...c, attendu];
      await sousTroisFuseaux([
        avec(crb3('2051-01-01'), false), avec(crb3('2051-12-31'), false), avec(crb3('2052-01-01'), true),
        avec(det('2047-01-01'), false), avec(det('2060-01-01'), false), avec(rat('2047-01-01'), false),
        ['témoin : dix ans du détachement échus le 01-01-2047 (lot B)', Q.dixAns, ['2036-07-05 10:00:00', paris('2047-01-01')], true],
        ['témoin : dix ans du détachement non échus le 31-12-2046', Q.dixAns, ['2036-07-05 10:00:00', paris('2046-12-31', '23:59:59')], false],
      ].map((c) => (c[2][c[2].length - 1].endsWith('12-31 00:00:00 Europe/Paris') ? [c[0], c[1], [...c[2].slice(0, -1), c[2].at(-1).replace('00:00:00', '23:59:59')], c[3]] : c)), 'durée supplémentaire de 5 ans', (cx) => poserSupplement(cx, 5));
      // Témoin : sans les entrées du contrat, l'échéance n'est plus vue et le terme raccourcit (31-12-2050).
      await enTransaction(async (cx) => {
        await poserSupplement(cx, 5);
        await supprimerSansGarde(cx, 'JournalSaisieChantier', [J.rattachementB3.id, J.detachementB3.id]);
        await verifierCas(cx, [avec(crb3('2051-01-01'), true)], 'témoin : entrées du contrat supprimées');
      });
      // Une seule des deux entrées supprimée (le rattachement, purgé à ses dix ans par le lot B, part avant le détachement) :
      // l'autre suffit à voir l'échéance, comme la garde du site (point 4 a de l'avis de classement). Lecture écartée : un
      // rattachement passé lu dans les seules entrées de rattachement, ou de détachement.
      for (const [quoi, entree] of [['entrée de rattachement supprimée', J.rattachementB3], ['entrée de détachement supprimée', J.detachementB3]]) {
        await enTransaction(async (cx) => {
          await poserSupplement(cx, 5);
          await supprimerSansGarde(cx, 'JournalSaisieChantier', [entree.id]);
          await verifierCas(cx, [avec(crb3('2051-01-01'), false), avec(crb3('2052-01-01'), true)], quoi);
        });
      }
      // Durée supplémentaire de 0 : compte rendu échu le 01-01-2047, entrée retenue tant qu'il existe.
      await sousTroisFuseaux([
        avec(crb3('2047-01-01'), true), avec(det('2047-01-01'), false),
      ], 'durée supplémentaire de 0', (cx) => poserSupplement(cx, 0));
      // Compte rendu supprimé (comme la purge l'aura fait) : les deux entrées partent, sauf si une autre trace de la chaîne reste.
      const retenues = [
        ['aucune autre trace', [], true],
        ['entrée INTERVENTION de la visite', [['JournalSaisieChantier', saisie('INTERVENTION', 'CREATION', { interventionId: v })]], false],
        ['envoi du compte rendu de la visite', [['EnvoiDocument', envoi({ interventionId: v })]], false],
        // Audit des droits de #962, T1 : l'entrée de la signature d'un compte rendu de la visite, restée seule (mutant : cible
        // INTERVENTION_SIGNATURE retirée de contrat_maintenance_retenu).
        ['entrée INTERVENTION_SIGNATURE de la visite', [['JournalSaisieChantier', saisie('INTERVENTION_SIGNATURE', 'CREATION', { interventionId: v })]], false],
        // Lot C-b, point 4 bis (B3 du contrôle) : un compte rendu non signé de la visite retient aussi (mutant : jointure sur la
        // signature gardée dans contrat_maintenance_retenu).
        ['compte rendu non signé de la visite', [['InterventionRapport', { id: randomUUID(), interventionId: v, auteurId: b.secours.id, contenu: 'TEST non signé B3' }]], false],
      ];
      for (const [quoi, lignes, echue] of retenues) {
        await enTransaction(async (cx) => {
          await poserSupplement(cx, 0);
          await supprimerSansGarde(cx, 'InterventionRapport', [J.compteRenduB3.rapport.id]);
          if (lignes.length) await ecrire(lignes, cx);
          await verifierCas(cx, [avec(det('2047-01-01'), echue), avec(rat('2047-01-01'), echue), avec(det('2046-12-31'), false)], `compte rendu supprimé, ${quoi}`);
        });
      }
      // Compte rendu signé d'une suite de la visite (même chaîne) : retient aussi.
      await enTransaction(async (cx) => {
        await supprimerSansGarde(cx, 'InterventionRapport', [J.compteRenduB3.rapport.id]);
        const suite = await intervention({ initiale: J.visiteB3 }, cx);
        await compteRendu(suite.id, { signe: null }, cx);
        await verifierCas(cx, [avec(det('2047-01-01'), false)], 'compte rendu signé d’une suite de la visite');
      });
    });

    // Lot C-b, point 4 bis (B3 du contrôle du lot C-b) : « contrat_maintenance_retenu compte tout compte rendu (signé ou non) » ;
    // scénario du contrôle : durée supplémentaire de 2 ans, aucun envoi, contrat récurrent détaché ; « le compte rendu non signé garde
    // le départ que lui donnent les pièces du contrat ». Contrat rattaché le 15-01-2027, échéance du 20-06-2036, détaché le
    // 05-07-2036 ; compte rendu NON signé de la visite créé le 10-06-2035 :
    //  - le compte rendu court jusqu'au 31-12-2048 (dix ans depuis l'échéance de 2036, plus 2 ans) : faux le 01-01-2048 et le
    //    31-12-2048, vrai le 01-01-2049 ; lecture écartée : l'échéance ignorée (31-12-2047, vrai le 01-01-2048) ;
    //  - l'entrée de détachement, à dix ans au 31-12-2046, reste tant que le compte rendu reste (faux le 01-01-2047 et en 2060) ;
    //    lecture écartée : la rétention de C-a, qui ne voyait que les comptes rendus signés (entrée échue le 01-01-2047, purgée, puis
    //    compte rendu raccourci) ;
    //  - témoin : sans les deux entrées, le compte rendu ne voit plus l'échéance et part dès le 01-01-2048 (terme raccourci d'un an).
    test('lot C-b, B3 : un compte rendu non signé d’une visite retient les entrées de rattachement et de détachement du contrat récurrent, et garde ainsi le départ que lui donne l’échéance du contrat (durée supplémentaire de 2 ans)', async () => {
      const m = J.contratB3n;
      const det = (quand, heure) => [`détachement, ${quand}`, Q.saisie, ['CONTRAT', 'DETACHEMENT_CONTRAT_RECURRENT', J.detachementB3n.id, null, m.id, '2036-07-05 10:00:00', paris(quand, heure)]];
      const rat = (quand, heure) => [`rattachement, ${quand}`, Q.saisie, ['CONTRAT', 'RATTACHEMENT_CONTRAT_RECURRENT', J.rattachementB3n.id, null, m.id, '2027-01-15 10:00:00', paris(quand, heure)]];
      const crb3 = (quand, heure) => [`compte rendu non signé, ${quand}`, Q.rapport, [J.compteRenduB3n.rapport.id, paris(quand, heure)]];
      const avec = (c, attendu) => [...c, attendu];
      await sousTroisFuseaux([
        avec(crb3('2048-01-01'), false), avec(crb3('2048-12-31', '23:59:59'), false), avec(crb3('2049-01-01'), true),
        avec(det('2047-01-01'), false), avec(det('2060-01-01'), false), avec(rat('2047-01-01'), false),
        ['témoin : dix ans du détachement échus le 01-01-2047 (lot B)', Q.dixAns, ['2036-07-05 10:00:00', paris('2047-01-01')], true],
      ], 'durée supplémentaire de 2 ans', (cx) => poserSupplement(cx, 2));
      await enTransaction(async (cx) => {
        await poserSupplement(cx, 2);
        await supprimerSansGarde(cx, 'JournalSaisieChantier', [J.rattachementB3n.id, J.detachementB3n.id]);
        await verifierCas(cx, [avec(crb3('2047-12-31', '23:59:59'), false), avec(crb3('2048-01-01'), true)], 'témoin : entrées du contrat supprimées');
      });
      // Compte rendu non signé parti (comme la purge l'aura fait) : les deux entrées partent à leurs dix ans.
      await enTransaction(async (cx) => {
        await poserSupplement(cx, 2);
        await supprimerSansGarde(cx, 'InterventionRapport', [J.compteRenduB3n.rapport.id]);
        await verifierCas(cx, [avec(det('2046-12-31', '23:59:59'), false), avec(det('2047-01-01'), true), avec(rat('2047-01-01'), true)], 'compte rendu non signé parti');
      });
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Gardes en base, à l'horloge réelle
    // ------------------------------------------------------------------------------------------------------------------

    // Données anciennes (année − 12 : dix ans échus depuis le 01-01 de l'an dernier, exercices clos au 31-12) écrites déclencheurs
    // d'horodatage suspendus ; données du jour horodatées par la base.
    const ANCIEN = () => `${Y - 12}-03-15 10:00:00`;
    const ancienneChaine = async ({ signe = true, chantier = null } = {}) => {
      const x = await intervention({ cree: `${Y - 12}-03-01 09:00:00`, chantier });
      const cr = await compteRendu(x.id, { cree: ANCIEN(), ...(signe ? { signe: `${Y - 12}-03-15 10:05:00` } : {}), entrees: true });
      return { x, ...cr };
    };

    // Cadrage, section 3, gardes : « InterventionSignature : suppression directe refusée tant que son compte rendu existe ; admise
    // dans la cascade » ; QN-C2 A (« d'un bloc », même instruction) ; « la modification reste refusée partout ». Lot C-b, partie 1,
    // point 1 : tout compte rendu, signé ou non, se supprime une fois sa règle échue (B1 de C-a remplacé), au nouveau message
    // sinon. Lectures écartées : un compte rendu non signé de douze ans refusé (B1 de C-a) ; un compte rendu non signé créé
    // aujourd'hui, ou signé aujourd'hui, supprimé ; une signature retirée seule (son compte rendu resterait sans attestation) ; une
    // suppression qui laisserait la signature (RESTRICT) ou qui exigerait deux instructions ; une modification admise sur une ligne
    // échue ; un refus partiel d'une instruction qui mêle échu et non échu.
    test('gardes : un compte rendu échu, signé (avec sa signature, d’un bloc) ou non signé (lot C-b), se supprime ; un compte rendu signé ou non signé aujourd’hui, jamais ; une signature seule, jamais ; aucune modification', async () => {
      const echu = await ancienneChaine();
      const nonSigne = await ancienneChaine({ signe: false });
      const recent = await compteRendu((await intervention()).id, { signe: null });
      const recentNonSigne = await compteRendu((await intervention()).id);
      const echu2 = await ancienneChaine();
      assert.equal((await b.sql.query(Q.rapport, [echu.rapport.id, new Date().toISOString()])).rows[0].r, true, 'témoin : compte rendu ancien échu');
      assert.equal((await b.sql.query(Q.rapport, [nonSigne.rapport.id, new Date().toISOString()])).rows[0].r, true, 'témoin : compte rendu non signé ancien échu (lot C-b)');

      for (const [quoi, cr] of [['signé aujourd’hui', recent], ['non signé aujourd’hui', recentNonSigne]]) {
        await refuseeEnBase('DELETE FROM "InterventionRapport" WHERE "id" = $1', [cr.rapport.id], MSG.rapportSuppression, `suppression du compte rendu ${quoi}`);
      }
      await refuseeEnBase('DELETE FROM "InterventionRapport" WHERE "id" = ANY($1::text[])', [[echu.rapport.id, recent.rapport.id]], MSG.rapportSuppression, 'suppression d’un échu avec un non échu');
      await refuseeEnBase('DELETE FROM "InterventionRapport" WHERE "id" = ANY($1::text[])', [[nonSigne.rapport.id, recentNonSigne.rapport.id]], MSG.rapportSuppression, 'suppression d’un non signé échu avec un non signé récent');
      for (const [quoi, cr] of [['échue', echu], ['récente', recent]]) {
        await refuseeEnBase('DELETE FROM "InterventionSignature" WHERE "id" = $1', [cr.signature.id], MSG.signatureSuppression, `suppression seule de la signature ${quoi}`);
      }
      for (const [quoi, cr] of [['échu', echu], ['non signé', nonSigne], ['récent', recent]]) {
        await refuseeEnBase('UPDATE "InterventionRapport" SET "contenu" = "contenu" WHERE "id" = $1', [cr.rapport.id], MSG.rapportModification, `modification du compte rendu ${quoi}`);
        await refuseeEnBase('UPDATE "InterventionRapport" SET "createdAt" = "createdAt" - interval \'20 years\' WHERE "id" = $1', [cr.rapport.id], MSG.rapportModification, `vieillissement du compte rendu ${quoi}`);
      }
      for (const [quoi, cr] of [['échue', echu], ['récente', recent]]) {
        await refuseeEnBase('UPDATE "InterventionSignature" SET "accepteLe" = "accepteLe" - interval \'20 years\' WHERE "id" = $1', [cr.signature.id], MSG.signatureModification, `vieillissement de la signature ${quoi}`);
      }
      const tous = [echu, nonSigne, recent, recentNonSigne, echu2];
      await verifierPresence('InterventionRapport', tous.map((c) => c.rapport), [], 'après les refus');
      await verifierPresence('InterventionSignature', [echu, recent, echu2].map((c) => c.signature), [], 'après les refus');

      // Une seule instruction : le compte rendu échu et sa signature partent ensemble.
      const res = await b.sql.query('DELETE FROM "InterventionRapport" WHERE "id" = $1', [echu.rapport.id]);
      assert.equal(res.rowCount, 1);
      await verifierPresence('InterventionRapport', [nonSigne.rapport, recent.rapport, recentNonSigne.rapport, echu2.rapport], [echu.rapport], 'après la suppression');
      await verifierPresence('InterventionSignature', [recent.signature, echu2.signature], [echu.signature], 'cascade de la signature');
      // Par Prisma aussi (la route d'une purge future passerait par lui) : la cascade est en base.
      await b.prisma.interventionRapport.delete({ where: { id: echu2.rapport.id } });
      await verifierPresence('InterventionSignature', [recent.signature], [echu2.signature], 'cascade par Prisma');
      // Lot C-b : le compte rendu non signé ancien se supprime, seul (aucune signature).
      assert.equal((await b.sql.query('DELETE FROM "InterventionRapport" WHERE "id" = $1', [nonSigne.rapport.id])).rowCount, 1, 'compte rendu non signé échu supprimé');
      await verifierPresence('InterventionRapport', [recent.rapport, recentNonSigne.rapport], [nonSigne.rapport], 'après la suppression du non signé');
      // L'intervention garde son statut (QN-C2 A).
      assert.equal((await b.sql.query('SELECT "statut" FROM "Intervention" WHERE "id" = $1', [echu.x.id])).rows[0].statut, 'TERMINEE');
      assert.equal((await b.sql.query('SELECT "statut" FROM "Intervention" WHERE "id" = $1', [nonSigne.x.id])).rows[0].statut, 'TERMINEE');
    });

    // Cadrage, section 3 : « Vidage (TRUNCATE) des comptes rendus et des signatures : toujours refusé, avec le message exact du lot
    // B (refuser_vidage_journal_conserve) ». Tentatives dans une transaction annulée. Lecture écartée : l'ancien message (« vidage
    // interdit » de refuser_vidage_sans_suppression), ou un vidage admis.
    test('vidage des comptes rendus et des signatures refusé, au message du lot B', async () => {
      const cr = await compteRendu(J.temoin.id, { signe: null });
      for (const [table, requete] of [['InterventionRapport', 'TRUNCATE "InterventionRapport" CASCADE'], ['InterventionSignature', 'TRUNCATE "InterventionSignature"']]) {
        const erreur = await b.essaiSql([[requete, []]]);
        assert.deepEqual(erreur && [erreur.code, erreur.message], ['P0001', MSG.vidage(table)], `${table} : vidage refusé`);
      }
      await verifierPresence('InterventionRapport', [cr.rapport], [], 'après les vidages refusés');
      await verifierPresence('InterventionSignature', [cr.signature], [], 'après les vidages refusés');
    });

    // Cadrage, section 3 : « Les entrées d'un compte rendu ne partent donc jamais avant lui » ; règle 2 pour INTERVENTION ; règle 3
    // pour les envois. Lot C-b, partie 1 : le compte rendu non signé se supprime à l'échéance (point 1), son entrée RAPPORT suit la
    // règle de C-a (point 2), et l'envoi d'un compte rendu ou d'un rapport de chantier attend qu'il ne reste aucun compte rendu
    // (point 3). Chaînes anciennes closes sans pièce (dix ans et cinq ans échus) : tant que leurs comptes rendus existent, leurs
    // entrées RAPPORT et SIGNATURE et l'envoi de leur compte rendu sont refusés ; l'entrée INTERVENTION part (règle 2). Une fois
    // chaque compte rendu supprimé, ses entrées et l'envoi partent. Rapport de chantier : refusé tant qu'un compte rendu d'une
    // intervention du chantier reste, même à dix ans. Lectures écartées : des entrées ou un envoi supprimés avant le compte rendu ;
    // l'envoi du compte rendu non signé supprimé alors qu'il existe (règle de C-a, « aucun compte rendu signé ») ; l'entrée d'un
    // compte rendu non signé gardée pour toujours (B1 de C-a).
    test('gardes : les entrées d’un compte rendu, signé ou non, et l’envoi de son compte rendu ou du rapport de chantier ne se suppriment qu’après lui (lot C-b)', async () => {
      const chantier = await o.chantier(b.client, { statut: 'TERMINE' });
      const signee = await ancienneChaine({ chantier });
      const libre = await ancienneChaine({ signe: false });
      const [rapportSigne, signatureSigne] = signee.entrees;
      const [rapportLibre] = libre.entrees;
      const [creation, envoiSigne, envoiLibre, envoiChantier] = await ecrire([
        ['JournalSaisieChantier', saisie('INTERVENTION', 'CREATION', { interventionId: signee.x.id, cree: `${Y - 12}-03-01 09:00:00` })],
        ['EnvoiDocument', envoi({ interventionId: signee.x.id, cree: `${Y - 12}-03-20 10:00:00` })],
        ['EnvoiDocument', envoi({ interventionId: libre.x.id, cree: `${Y - 12}-03-20 10:00:00` })],
        ['EnvoiDocument', envoi({ chantierId: chantier.id, cree: `${Y - 12}-04-01 10:00:00` })],
      ]);
      for (const [quoi, entree] of [['RAPPORT, compte rendu signé présent', rapportSigne], ['SIGNATURE, signature présente', signatureSigne], ['RAPPORT, compte rendu non signé présent', rapportLibre]]) {
        await refuseeEnBase('DELETE FROM "JournalSaisieChantier" WHERE "id" = $1', [entree.id], MSG.saisieSuppression, quoi);
      }
      for (const [quoi, e] of [['envoi du compte rendu signé', envoiSigne], ['envoi du compte rendu non signé', envoiLibre], ['envoi du rapport de chantier', envoiChantier]]) {
        await refuseeEnBase('DELETE FROM "EnvoiDocument" WHERE "id" = $1', [e.id], MSG.envoiSuppression, quoi);
      }
      // L'entrée INTERVENTION suit la chaîne close, échue.
      assert.equal((await b.sql.query('DELETE FROM "JournalSaisieChantier" WHERE "id" = $1', [creation.id])).rowCount, 1, 'entrée INTERVENTION échue');
      // Compte rendu signé supprimé : ses entrées et les deux envois partent.
      assert.equal((await b.sql.query('DELETE FROM "InterventionRapport" WHERE "id" = $1', [signee.rapport.id])).rowCount, 1);
      assert.equal((await b.sql.query('DELETE FROM "JournalSaisieChantier" WHERE "id" = ANY($1::text[])', [[rapportSigne.id, signatureSigne.id]])).rowCount, 2);
      assert.equal((await b.sql.query('DELETE FROM "EnvoiDocument" WHERE "id" = ANY($1::text[])', [[envoiSigne.id, envoiChantier.id]])).rowCount, 2);
      // L'entrée et l'envoi du compte rendu non signé, toujours refusés tant qu'il existe ; lui supprimé (échu, lot C-b), ils partent.
      await refuseeEnBase('DELETE FROM "JournalSaisieChantier" WHERE "id" = $1', [rapportLibre.id], MSG.saisieSuppression, 'RAPPORT d’un compte rendu non signé présent, après tout le reste');
      await refuseeEnBase('DELETE FROM "EnvoiDocument" WHERE "id" = $1', [envoiLibre.id], MSG.envoiSuppression, 'envoi d’un compte rendu non signé présent, après tout le reste');
      assert.equal((await b.sql.query('DELETE FROM "InterventionRapport" WHERE "id" = $1', [libre.rapport.id])).rowCount, 1, 'compte rendu non signé échu supprimé');
      assert.equal((await b.sql.query('DELETE FROM "JournalSaisieChantier" WHERE "id" = $1', [rapportLibre.id])).rowCount, 1, 'entrée RAPPORT du non signé, après lui');
      assert.equal((await b.sql.query('DELETE FROM "EnvoiDocument" WHERE "id" = $1', [envoiLibre.id])).rowCount, 1, 'envoi du compte rendu non signé, après lui');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Purge de bout en bout
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, section 3, « Purge » : comptes rendus d'abord (la cascade emporte les signatures), puis journal des chantiers, puis
    // envois ; préfiltres d'un an pour le journal et les envois. Jeu (année − 12 sauf mention) :
    //  A. chaîne close sans pièce, compte rendu signé échu : compte rendu, signature, ses trois entrées et l'envoi partent ;
    //  A2. compte rendu signé le 28-12 de l'année − 11 (fin le 31-12 de l'an dernier) : échu depuis le 01-01, purgé avec sa
    //     signature et ses entrées (un préfiltre de onze ans ou plus le manquerait, sauf du 28 au 31-12) ;
    //  B. chaîne close, compte rendu non signé créé l'année − 12 : lot C-b, il part (dix ans depuis sa création), avec son entrée
    //     RAPPORT, l'entrée INTERVENTION et l'envoi de son compte rendu (qui attend qu'il ne reste aucun compte rendu) ;
    //  C. chaîne ancienne dont la pièce date de l'an dernier : tout reste (dix ans depuis la pièce) ;
    //  D. chaîne ouverte (suite à planifier), compte rendu signé échu : il part avec ses entrées RAPPORT et SIGNATURE (la règle 1 ne
    //     demande pas la chaîne close) ; l'entrée INTERVENTION et l'envoi restent ;
    //  E. chantier dont l'intervention a un compte rendu signé échu : compte rendu et envoi du rapport partent dans la même purge ;
    //     rapport de chantier envoyé il y a cinq ans : reste ;
    //  F. chaîne close sans compte rendu, dernière activité de l'année − 6 : entrée et envoi partent (cinq ans) ; de l'année − 5 :
    //     restent.
    // Une seule purge suffit : l'ordre la rend complète. Lectures écartées : le journal purgé avant les comptes rendus (les entrées
    // RAPPORT et SIGNATURE de A, D et E resteraient) ; les envois avant les comptes rendus (l'envoi de E resterait) ; un préfiltre
    // de dix ans pour les envois ou le journal (F de l'année − 6 resterait) ; un compte rendu non signé gardé (B1 de C-a) ; une
    // seconde purge qui trouverait encore quelque chose.
    test('purgerDonneesEchues : comptes rendus d’abord (signatures en cascade), puis journal, puis envois ; une seule purge suffit, comptes exacts par table, une seconde ne supprime rien', async () => {
      await conservation.purgerDonneesEchues();
      const V = Y - 12;
      const jeu = { InterventionRapport: { purgees: [], gardees: [] }, InterventionSignature: { purgees: [], gardees: [] }, JournalSaisieChantier: { purgees: [], gardees: [] }, EnvoiDocument: { purgees: [], gardees: [] } };
      const ajouter = (table, sens, ...lignes) => jeu[table][sens].push(...lignes);
      // A
      const a = await ancienneChaine();
      ajouter('InterventionRapport', 'purgees', a.rapport); ajouter('InterventionSignature', 'purgees', a.signature); ajouter('JournalSaisieChantier', 'purgees', ...a.entrees);
      // A2
      const xA2 = await intervention({ cree: `${Y - 11}-12-27 09:00:00` });
      const a2 = await compteRendu(xA2.id, { cree: `${Y - 11}-12-28 10:00:00`, signe: `${Y - 11}-12-28 10:05:00`, entrees: true });
      ajouter('InterventionRapport', 'purgees', a2.rapport); ajouter('InterventionSignature', 'purgees', a2.signature); ajouter('JournalSaisieChantier', 'purgees', ...a2.entrees);
      // B
      const bb = await ancienneChaine({ signe: false });
      ajouter('InterventionRapport', 'purgees', bb.rapport); ajouter('JournalSaisieChantier', 'purgees', ...bb.entrees);
      // C
      const c = await compteRendu(J.ancienneFacturee.id, { cree: ANCIEN(), signe: `${V}-03-15 10:05:00`, entrees: true });
      ajouter('InterventionRapport', 'gardees', c.rapport); ajouter('InterventionSignature', 'gardees', c.signature); ajouter('JournalSaisieChantier', 'gardees', ...c.entrees);
      // D
      const d = await ancienneChaine();
      await intervention({ initiale: d.x, statut: 'A_PLANIFIER', cree: `${V}-03-01 09:00:00` });
      ajouter('InterventionRapport', 'purgees', d.rapport); ajouter('InterventionSignature', 'purgees', d.signature); ajouter('JournalSaisieChantier', 'purgees', ...d.entrees);
      // E
      const chantierE = await o.chantier(b.client, { statut: 'TERMINE' });
      const e = await ancienneChaine({ chantier: chantierE });
      const chantierRecent = await o.chantier(b.client, { statut: 'TERMINE' });
      ajouter('InterventionRapport', 'purgees', e.rapport); ajouter('InterventionSignature', 'purgees', e.signature); ajouter('JournalSaisieChantier', 'purgees', ...e.entrees);
      // F
      const f6 = await intervention({ cree: `${Y - 6}-06-15 09:00:00` });
      const f5 = await intervention({ cree: `${Y - 5}-06-15 09:00:00` });
      const [aCreation, aEnvoi, bCreation, bEnvoi, cCreation, cEnvoi, dCreation, dEnvoi, eEnvoi, eEnvoiRecent, f6Creation, f6Envoi, f5Creation, f5Envoi] = await ecrire([
        ['JournalSaisieChantier', saisie('INTERVENTION', 'CREATION', { interventionId: a.x.id, cree: `${V}-03-01 09:00:00` })],
        ['EnvoiDocument', envoi({ interventionId: a.x.id, cree: `${V}-03-20 10:00:00` })],
        ['JournalSaisieChantier', saisie('INTERVENTION', 'CREATION', { interventionId: bb.x.id, cree: `${V}-03-01 09:00:00` })],
        ['EnvoiDocument', envoi({ interventionId: bb.x.id, cree: `${V}-03-20 10:00:00` })],
        ['JournalSaisieChantier', saisie('INTERVENTION', 'CREATION', { interventionId: J.ancienneFacturee.id, cree: `${V}-03-01 09:00:00` })],
        ['EnvoiDocument', envoi({ interventionId: J.ancienneFacturee.id, cree: `${V}-03-20 10:00:00` })],
        ['JournalSaisieChantier', saisie('INTERVENTION', 'CREATION', { interventionId: d.x.id, cree: `${V}-03-01 09:00:00` })],
        ['EnvoiDocument', envoi({ interventionId: d.x.id, cree: `${V}-03-20 10:00:00` })],
        ['EnvoiDocument', envoi({ chantierId: chantierE.id, cree: `${V}-04-01 10:00:00` })],
        ['EnvoiDocument', envoi({ chantierId: chantierRecent.id, cree: `${Y - 5}-04-01 10:00:00` })],
        ['JournalSaisieChantier', saisie('INTERVENTION', 'CREATION', { interventionId: f6.id, cree: `${Y - 6}-06-15 09:00:00` })],
        ['EnvoiDocument', envoi({ interventionId: f6.id, cree: `${Y - 6}-06-15 10:00:00` })],
        ['JournalSaisieChantier', saisie('INTERVENTION', 'CREATION', { interventionId: f5.id, cree: `${Y - 5}-06-15 09:00:00` })],
        ['EnvoiDocument', envoi({ interventionId: f5.id, cree: `${Y - 5}-06-15 10:00:00` })],
      ]);
      ajouter('JournalSaisieChantier', 'purgees', aCreation, bCreation, f6Creation);
      ajouter('JournalSaisieChantier', 'gardees', cCreation, dCreation, f5Creation);
      ajouter('EnvoiDocument', 'purgees', aEnvoi, bEnvoi, eEnvoi, f6Envoi);
      ajouter('EnvoiDocument', 'gardees', cEnvoi, dEnvoi, eEnvoiRecent, f5Envoi);

      const supprimees = await conservation.purgerDonneesEchues();
      // Lot K-2a : les passages de la facturation automatique des contrats récurrents ferment la purge (aucun ici). Lot K-2d : les
      // transmissions notées hors d'Iris suivent les envois (aucune ici ; factures-transmissions.test.mjs les éprouve).
      assert.deepEqual(Object.keys(supprimees), ['InterventionRapport', 'JournalSaisieChantier', 'JournalFacture', 'EnvoiDocument', 'TransmissionFacture', 'JournalCompteComptable', 'JournalRegleComptable', 'ExecutionGenerationVisites', 'ExecutionFacturationAutomatique'], 'ordre des tables de la purge');
      assert.deepEqual(supprimees, {
        InterventionRapport: jeu.InterventionRapport.purgees.length, JournalSaisieChantier: jeu.JournalSaisieChantier.purgees.length, JournalFacture: 0,
        EnvoiDocument: jeu.EnvoiDocument.purgees.length, TransmissionFacture: 0, JournalCompteComptable: 0, JournalRegleComptable: 0, ExecutionGenerationVisites: 0,
        ExecutionFacturationAutomatique: 0,
      }, 'nombre supprimé par table');
      assert.deepEqual([supprimees.InterventionRapport, supprimees.JournalSaisieChantier, supprimees.EnvoiDocument], [5, 12, 4], 'témoin : nombres écrits en dur (lot C-b : le compte rendu non signé B et son entrée RAPPORT en plus)');
      for (const [table, { purgees, gardees }] of Object.entries(jeu)) await verifierPresence(table, gardees, purgees, 'après une purge');
      assert.deepEqual(await conservation.purgerDonneesEchues(), Object.fromEntries(Object.keys(supprimees).map((t) => [t, 0])), 'une seconde purge ne supprime rien');
      // Les interventions restent, avec leur statut (QN-C2 A).
      const { rows } = await b.sql.query('SELECT "statut" FROM "Intervention" WHERE "id" = ANY($1::text[]) ORDER BY 1', [[a.x.id, bb.x.id, d.x.id, e.x.id]]);
      assert.deepEqual(rows.map((r) => r.statut), ['TERMINEE', 'TERMINEE', 'TERMINEE', 'TERMINEE']);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Route du réglage
    // ------------------------------------------------------------------------------------------------------------------

    const regler = (corps, auth = b.par('SA')) => b.appeler('put', ROUTE, corps, auth);
    const entreesDuReglage = async () => (await b.sql.query(`SELECT "id", "domaine", "type", "action", "avant", "apres", "auteurId", "auteurNom"
      FROM "JournalAdministration" WHERE "type" = 'CONSERVATION_JOURNAL' AND "apres" ? $1 ORDER BY "createdAt", "id"`, [CHAMP])).rows;

    // Cadrage, section 4 : PUT (requireAuth, requireSuperAdmin), corps { ans }, entier de 0 à 10 ; journalisé (REGLAGES,
    // CONSERVATION_JOURNAL, MODIFICATION) ; GET qui rend la valeur. Valeurs en nombre ou en chaîne de chiffres (formulaire), bornes
    // comprises. Lectures écartées : 0 refusé (QN-C3 A : 0 à l'installation) ; 10 refusé ; une entrée sans avant ou sans auteur ;
    // une entrée écrite sans changement ; une valeur non rendue à l'administrateur qui lit le journal.
    test('le super administrateur règle la durée supplémentaire (0 à 10, bornes comprises, nombre ou chaîne de chiffres) : réponse, valeur en base, entrée REGLAGES / CONSERVATION_JOURNAL / MODIFICATION ; aucune entrée sans changement ; la lecture du journal rend la valeur', async () => {
      assert.equal(await supplementEnBase(), 0);
      // Audit des droits de #962, T3 : la fonction commune (reglerDureeConservation) n'écrit que son champ ; les deux autres durées
      // restent inchangées (mutant : écriture croisée de conservationSansLienComptableAns).
      const autres = async () => (await b.sql.query('SELECT "conservationSansLienComptableAns" AS "sansLien", "journalConservationJours" AS jours FROM "Parametres" WHERE "id" = \'singleton\'')).rows[0];
      const autresAvant = await autres();
      assert.equal((await b.ok(b.appeler('get', '/journal-administration')))[CHAMP], 0, 'lecture : aucune durée supplémentaire à l’installation');
      try {
        let precedent = 0;
        for (const [envoye, attendu] of [[2, 2], ['10', 10], [0, 0], [' 7 ', 7], [10, 10], ['0', 0]]) {
          const avant = await entreesDuReglage();
          const res = await regler({ ans: envoye });
          assert.deepEqual([res.status, res.body], [200, { [CHAMP]: attendu }], `${JSON.stringify(envoye)} : ${JSON.stringify(res.body)}`);
          assert.equal(await supplementEnBase(), attendu, `${JSON.stringify(envoye)} : valeur en base`);
          const apres = await entreesDuReglage();
          assert.equal(apres.length, avant.length + 1, `${JSON.stringify(envoye)} : une entrée`);
          const { id, ...entree } = apres.at(-1);
          assert.ok(id);
          assert.deepEqual(entree, {
            domaine: 'REGLAGES', type: 'CONSERVATION_JOURNAL', action: 'MODIFICATION', avant: { [CHAMP]: precedent }, apres: { [CHAMP]: attendu },
            auteurId: b.secours.id, auteurNom: entree.auteurNom,
          }, `${JSON.stringify(envoye)} : entrée du journal`);
          assert.ok(entree.auteurNom.trim(), 'auteur nommé');
          assert.deepEqual(await autres(), autresAvant, `${JSON.stringify(envoye)} : autres durées inchangées`);
          precedent = attendu;
        }
        await b.ok(regler({ ans: 4 }));
        const avant = await entreesDuReglage();
        assert.deepEqual((await regler({ ans: 4 })).body, { [CHAMP]: 4 });
        assert.deepEqual(await entreesDuReglage(), avant, 'valeur inchangée : aucune entrée');
        for (const code of ['SA', 'AD', 'DIR']) {
          assert.equal((await b.ok(b.appeler('get', '/journal-administration', undefined, b.par(code))))[CHAMP], 4, `lecture par ${code}`);
        }
      } finally {
        await b.ok(regler({ ans: 0 }));
      }
    });

    // Cadrage, section 4 (« entier de 0 à 10, 400 sinon ») et section 6 (« 400 aux bornes -1, 11, 1,5 et texte »). Chaque refus au
    // message exact, sans aucune écriture (empreinte de toute la base). Lectures écartées : -1 ou 11 admis ; 1,5 arrondi ; « 2 ans »
    // lu par parseInt ; une chaîne vide lue comme 0 (admise, puisque 0 l'est) ; vrai lu comme 1 ; une notation exponentielle ; une
    // valeur absente qui garderait la valeur avec 200 ; le message de la durée sans lien comptable (« de 1 à 5 »).
    test('valeurs refusées (-1, 11, 1,5, « 1,5 », « deux », « 2 ans », « 3e0 », « -1 », « 11 », vide, nul, booléen, tableau, objet, absente) : 400 au message exact « de 0 à 10 », sans écriture', async () => {
      for (const [quoi, corps] of [
        ['-1', { ans: -1 }], ['11', { ans: 11 }], ['1.5', { ans: 1.5 }], ['« 1,5 »', { ans: '1,5' }], ['« 1.5 »', { ans: '1.5' }], ['« deux »', { ans: 'deux' }],
        ['« 2 ans »', { ans: '2 ans' }], ['« 3e0 »', { ans: '3e0' }], ['« -1 »', { ans: '-1' }], ['« 11 »', { ans: '11' }], ['chaîne vide', { ans: '' }],
        ['espaces', { ans: '  ' }], ['nul', { ans: null }], ['vrai', { ans: true }], ['faux', { ans: false }], ['tableau', { ans: [3] }], ['objet', { ans: { ans: 3 } }],
        ['absente', {}], ['autre clé', { jours: 3 }],
      ]) {
        await b.refuse(() => regler(corps), 400, MSG.duree, quoi);
      }
      assert.equal(await supplementEnBase(), 0);
    });

    // Cadrage, section 4 (requireSuperAdmin) et section 6 (« 401, 403 pour un administrateur »). Lectures écartées : une garde
    // requireAdmin ; une route ouverte aux clés d'intégration ou sous /api/v1 ; un contournement par PUT /api/parametres.
    test('droits : administrateur, administrateur aussi commercial, directeur, assistantes et autres types 403 ; sans session et par une clé d’intégration 401 ; aucune route sous /api/v1 ; la route générale des paramètres ne la change pas ; rien d’écrit', async () => {
      for (const code of [...ADMINISTRATION.filter((c) => c !== 'SA'), ...ASSISTANTES, ...AUTRES_TYPES]) {
        await b.refuse(() => regler({ ans: 3 }, b.par(code)), 403, MSG.superAdmin, code);
      }
      await b.refuse(() => regler({ ans: 3 }, null), 401, REFUS.authentification, 'sans session');
      const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
      const cle = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé conservation C-a ${b.suffixe()}`, scopes }), 201);
      await b.refuse(() => regler({ ans: 3 }, b.entete(cle.apiKey)), 401, REFUS.session, 'clé d’intégration');
      await b.refuse(() => b.request(b.app).put(`/api/v1${ROUTE}`).set(b.entete(cle.apiKey)).send({ ans: 3 }), 404, undefined, 'clé d’intégration, /api/v1');
      const avant = await entreesDuReglage();
      for (const code of ['AD', 'SA']) {
        await b.appeler('put', '/parametres', { [CHAMP]: 3 }, b.par(code));
        assert.equal(await supplementEnBase(), 0, `PUT /api/parametres par ${code} : durée inchangée`);
      }
      assert.deepEqual(await entreesDuReglage(), avant, 'PUT /api/parametres : aucune entrée du réglage');
    });

    // Cadrage, section 3 (« Purge […] après un changement de l'une des trois durées ») et section 6 (« baisse de la durée
    // supplémentaire suivie d'une purge »). Compte rendu signé le 15-06 de l'année − 13 : dix ans au 31-12 de l'année − 3 ; avec 5 ans,
    // au 31-12 de l'année + 2 ; avec 3 ans, au 31-12 de cette année ; avec 2 ans, au 31-12 de l'an dernier : purgé aussitôt avec sa
    // signature et son entrée SIGNATURE. Témoin non signé créé le 15-03 de l'année − 12 (lot C-b : la durée supplémentaire vaut
    // aussi pour lui) : dix ans au 31-12 de l'année − 2 ; avec 2 ans, au 31-12 de cette année : gardé à 5, 3 et 2 ans. Lectures
    // écartées : un réglage sans purge (rejouée seulement le lendemain) ; une borne décalée d'un an (purgé à 3 ans) ; une purge qui
    // ignorerait la durée supplémentaire (purgé dès 5 ans), ou qui l'ignorerait pour le non signé (témoin purgé dès 5 ans).
    test('une baisse de la durée supplémentaire purge aussitôt les comptes rendus devenus échus, et eux seuls : à 5 et 3 ans rien, à 2 ans le compte rendu signé de l’année − 13 avec sa signature et ses entrées, le non signé de l’année − 12 restant', async () => {
      const x = await intervention({ cree: `${Y - 13}-06-01 09:00:00` });
      const cr = await compteRendu(x.id, { cree: `${Y - 13}-06-15 10:00:00`, signe: `${Y - 13}-06-15 10:05:00`, entrees: true });
      const temoin = await ancienneChaine({ signe: false });
      try {
        await b.ok(regler({ ans: 5 }));
        await verifierPresence('InterventionRapport', [cr.rapport, temoin.rapport], [], 'à 5 ans');
        await b.ok(regler({ ans: 3 }));
        await verifierPresence('InterventionRapport', [cr.rapport, temoin.rapport], [], 'à 3 ans');
        await verifierPresence('InterventionSignature', [cr.signature], [], 'à 3 ans');
        await b.ok(regler({ ans: 2 }));
        await verifierPresence('InterventionRapport', [temoin.rapport], [cr.rapport], 'à 2 ans');
        await verifierPresence('InterventionSignature', [], [cr.signature], 'à 2 ans');
        await verifierPresence('JournalSaisieChantier', [temoin.entrees[0]], cr.entrees, 'à 2 ans');
      } finally {
        await b.ok(regler({ ans: 0 }));
      }
    });

    // Cadrage, section 4 (« purge ensuite (200 même si elle échoue), comme conservation-sans-lien ») ; règle commune du journal
    // (le réglage et son entrée vont ensemble). Lectures écartées : un 500 alors que le réglage est enregistré ; un réglage
    // enregistré sans son entrée de journal.
    test('une purge en échec après l’enregistrement laisse la réponse 200, valeur enregistrée et journalisée ; une entrée de journal impossible annule le réglage (500, valeur inchangée)', async () => {
      const PANNE = 'test_conservation_c_panne';
      await b.sql.query(`CREATE OR REPLACE FUNCTION ${PANNE}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'TEST panne de la table %', TG_TABLE_NAME; END $$`);
      const avant = await entreesDuReglage();
      await b.sql.query(`CREATE TRIGGER ${PANNE} BEFORE DELETE ON "InterventionRapport" FOR EACH STATEMENT EXECUTE FUNCTION ${PANNE}()`);
      try {
        const res = await regler({ ans: 6 });
        assert.deepEqual([res.status, res.body], [200, { [CHAMP]: 6 }], JSON.stringify(res.body));
      } finally {
        await b.sql.query(`DROP TRIGGER IF EXISTS ${PANNE} ON "InterventionRapport"`);
      }
      try {
        assert.equal(await supplementEnBase(), 6);
        const apres = await entreesDuReglage();
        assert.equal(apres.length, avant.length + 1);
        assert.deepEqual([apres.at(-1).avant, apres.at(-1).apres], [{ [CHAMP]: 0 }, { [CHAMP]: 6 }]);
        await b.sql.query(`CREATE TRIGGER ${PANNE} BEFORE INSERT ON "JournalAdministration" FOR EACH ROW EXECUTE FUNCTION ${PANNE}()`);
        try {
          const res = await regler({ ans: 7 });
          assert.deepEqual([res.status, res.body], [500, { error: MSG.enregistrement }]);
        } finally {
          await b.sql.query(`DROP TRIGGER IF EXISTS ${PANNE} ON "JournalAdministration"`);
        }
        assert.equal(await supplementEnBase(), 6, 'valeur inchangée');
      } finally {
        await b.ok(regler({ ans: 0 }));
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Texte du PDF (B4)
    // ------------------------------------------------------------------------------------------------------------------

    // B4 du contrôle de cohérence (cadrage, section 4 ; choix C11, à confirmer) : « Non signé par le client » tant qu'aucun compte
    // rendu signé n'a pu être supprimé ; au-delà, « Aucun compte rendu signé conservé » s'il reste un compte rendu, « Comptes rendus
    // supprimés à l'échéance de leur durée de conservation » sinon (lot C-b, point 4, N-962-1 : sans « signés », constante
    // TEXTE_COMPTES_RENDUS_SUPPRIMES). Seuil retenu par le code : le 31-12 de la dixième année
    // qui suit l'année de création de l'intervention, au fuseau de la société (un compte rendu signé ne part jamais avant : il est
    // signé après la création, et dure au moins dix ans depuis le 31-12 de l'année de sa signature). Lectures écartées : la création
    // plus dix ans jour pour jour (le 01-06-2037 pour une création du 15-03-2027 : attendu « Non signé ») ; l'année de création lue
    // en UTC (création du 31-12-2027 à 23 h 30 UTC, 2028 à Paris) ; l'instant lu en UTC (le 31-12-2037 à 23 h 30 UTC est le
    // 01-01-2038 à Paris) ; le fuseau de Paris écrit en dur (Martinique).
    test('texte du PDF sans compte rendu signé (B4) : « Non signé par le client » jusqu’au 31-12 de l’année de création + 10, au fuseau de la société ; ensuite « Aucun compte rendu signé conservé » ou « Comptes rendus supprimés… » (lot C-b)', () => {
      const t = documentIntervention.texteSansCompteRenduSigne;
      assert.deepEqual([documentIntervention.TEXTE_NON_SIGNE, documentIntervention.TEXTE_AUCUN_COMPTE_RENDU_SIGNE_CONSERVE, documentIntervention.TEXTE_COMPTES_RENDUS_SUPPRIMES], [PDF.nonSigne, PDF.aucunConserve, PDF.supprimes]);
      assert.equal(documentIntervention.TEXTE_COMPTES_RENDUS_SIGNES_SUPPRIMES, undefined, 'lot C-b : l’ancienne constante est remplacée');
      const cree = new Date('2027-03-15T10:00:00Z');
      const cas = [
        ['création + 10 ans jour pour jour passée, 01-06-2037', [2, cree, 'Europe/Paris', new Date('2037-06-01T10:00:00Z')], PDF.nonSigne],
        ['31-12-2037 à 23 h 59 à Paris, deux comptes rendus', [2, cree, 'Europe/Paris', new Date('2037-12-31T22:59:59Z')], PDF.nonSigne],
        ['31-12-2037 à 23 h 59 à Paris, aucun compte rendu', [0, cree, 'Europe/Paris', new Date('2037-12-31T22:59:59Z')], PDF.nonSigne],
        ['01-01-2038 à minuit à Paris, deux comptes rendus', [2, cree, 'Europe/Paris', new Date('2037-12-31T23:00:00Z')], PDF.aucunConserve],
        ['01-01-2038 à minuit à Paris, un compte rendu', [1, cree, 'Europe/Paris', new Date('2037-12-31T23:30:00Z')], PDF.aucunConserve],
        ['01-01-2038 à minuit à Paris, aucun compte rendu', [0, cree, 'Europe/Paris', new Date('2037-12-31T23:00:00Z')], PDF.supprimes],
        ['création le 31-12-2027 à 23 h 30 UTC (2028 à Paris), 01-06-2038', [1, new Date('2027-12-31T23:30:00Z'), 'Europe/Paris', new Date('2038-06-01T10:00:00Z')], PDF.nonSigne],
        ['création le 01-01-2028 à 02 h UTC (2027 en Martinique), 31-12-2037 à 23 h 59 en Martinique', [1, new Date('2028-01-01T02:00:00Z'), 'America/Martinique', new Date('2038-01-01T03:59:59Z')], PDF.nonSigne],
        ['création le 01-01-2028 à 02 h UTC (2027 en Martinique), 01-01-2038 à minuit en Martinique', [1, new Date('2028-01-01T02:00:00Z'), 'America/Martinique', new Date('2038-01-01T04:00:00Z')], PDF.aucunConserve],
        ['intervention créée aujourd’hui, horloge réelle', [0, new Date(), 'Europe/Paris'], PDF.nonSigne],
      ];
      assert.deepEqual(cas.map(([quoi, args]) => [quoi, t(...args)]), cas.map(([quoi, , attendu]) => [quoi, attendu]));
    });

    // B4, sur le PDF réel (GET /api/interventions/:id/document.pdf et rapport de chantier GET /api/chantiers/:id/document.pdf, rendu
    // commun rendreComptesRendus) : interventions terminées créées l'année − 12, l'une sans compte rendu (seul le rapport de chantier
    // l'imprime : le PDF d'une intervention sans compte rendu est refusé, 409 « Aucun compte rendu à imprimer. »), l'autre avec un
    // compte rendu non signé ; intervention terminée de cette année avec un compte rendu non signé. Lecture écartée : « Non signé
    // par le client » imprimé pour une intervention dont les comptes rendus signés ont pu être supprimés ; le seuil lu sur la
    // création de l'intervention ignoré par l'un des deux documents.
    test('PDF réels : l’intervention ancienne avec un compte rendu non signé imprime « Aucun compte rendu signé conservé », l’intervention récente « Non signé par le client » ; le rapport de chantier imprime aussi « Comptes rendus supprimés… » pour l’ancienne sans compte rendu (lot C-b)', async () => {
      const chantier = await o.chantier(b.client, { statut: 'TERMINE' });
      const sansCompteRendu = await intervention({ cree: `${Y - 12}-03-15 10:00:00`, chantier });
      const avecNonSigne = await intervention({ cree: `${Y - 12}-03-15 10:00:00`, chantier });
      await compteRendu(avecNonSigne.id);
      const recente = await intervention();
      await compteRendu(recente.id);
      // Identité complète de la société (le PDF refuse sinon, 409) : téléphone et adresse électronique.
      await b.ok(b.appeler('put', '/company', { telephone: '02 33 00 00 05', email: 'emetteur-c-a@iris.test' }));
      const lire = async (chemin) => aplatir(await texteDuPdf(await b.ok(b.appeler('get', chemin))));
      for (const [quoi, id, attendu] of [['ancienne, compte rendu non signé', avecNonSigne.id, PDF.aucunConserve], ['récente, compte rendu non signé', recente.id, PDF.nonSigne]]) {
        const texte = await lire(`/interventions/${id}/document.pdf`);
        assert.deepEqual(Object.values(PDF).filter((p) => texte.includes(p)), [attendu], `${quoi} :\n${texte}`);
      }
      const refus = await b.appeler('get', `/interventions/${sansCompteRendu.id}/document.pdf`);
      assert.equal(refus.status, 409, 'témoin : le PDF d’une intervention sans compte rendu est refusé');
      const rapport = await lire(`/chantiers/${chantier.id}/document.pdf`);
      assert.deepEqual(Object.values(PDF).filter((p) => rapport.includes(p)), [PDF.aucunConserve, PDF.supprimes], `rapport de chantier :\n${rapport}`);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Parité (N13)
    // ------------------------------------------------------------------------------------------------------------------

    // N13 du contrôle de cohérence : « parité de la chaîne SQL avec tempsPasse.ts et du rattachement passé avec siteRenseigne.ts ».
    // Les requêtes du code (idsDesSuites et l'ascendance de referenceTempsPasse ; sous-requête des rattachements et détachements de
    // siteCopieParPieceEmise) sont relues dans leurs fichiers et jouées telles quelles sur le même jeu que les fonctions de la
    // migration. Arbre : racine, deux branches, une sous-branche et sa feuille ; une autre chaîne à côté. Contrat de maintenance
    // rattaché à un premier contrat récurrent, détaché, puis rattaché à un second. Lectures écartées : une chaîne SQL qui ne
    // descendrait que depuis l'intervention elle-même (une sœur ou l'initiale manquerait), ou qui suivrait un autre lien ; un
    // rattachement passé qui ne lirait que les rattachements, ou que le rattachement actuel.
    test('N13 : la chaîne de la migration est celle de factures/tempsPasse.ts, et le rattachement passé celui de clients/siteRenseigne.ts, sur un même jeu', async () => {
      const racine = await intervention();
      const branche1 = await intervention({ initiale: racine });
      const branche2 = await intervention({ initiale: racine });
      const sousBranche = await intervention({ initiale: branche1 });
      const feuille = await intervention({ initiale: sousBranche });
      const autre = await intervention();
      const autreSuite = await intervention({ initiale: autre });
      const tempsPasse = readFileSync(new URL('../src/domaines/factures/tempsPasse.ts', import.meta.url), 'utf8');
      const descendantsTs = /async function idsDesSuites[\s\S]*?Prisma\.sql`([\s\S]*?)`\)/.exec(tempsPasse)?.[1];
      const ascendanceTs = /export async function referenceTempsPasse[\s\S]*?Prisma\.sql`\s*(WITH RECURSIVE ascendance AS \([\s\S]*?\n\s*\))/.exec(tempsPasse)?.[1];
      assert.ok(descendantsTs && ascendanceTs, 'requêtes de tempsPasse.ts introuvables');
      const descendants = async (id) => (await b.sql.query(descendantsTs.replaceAll('${interventionId}', '$1'), [id])).rows.map((r) => r.id);
      const ascendants = async (id) => (await b.sql.query(`${ascendanceTs.replaceAll('${interventionId}', '$1')} SELECT "id", "interventionInitialeId" FROM ascendance`, [id])).rows;
      for (const x of [racine, branche1, branche2, sousBranche, feuille, autre, autreSuite]) {
        const asc = await ascendants(x.id);
        const racineTs = asc.find((a) => a.interventionInitialeId === null).id;
        const attendue = [racineTs, ...await descendants(racineTs)].sort();
        const migration = (await b.sql.query('SELECT "id" FROM "chaine_intervention"($1) ORDER BY 1', [x.id])).rows.map((r) => r.id);
        assert.deepEqual(migration, attendue, `chaîne de ${x.titre}`);
      }
      assert.equal((await b.sql.query('SELECT count(*)::int AS n FROM "chaine_intervention"($1)', [feuille.id])).rows[0].n, 5, 'témoin : la feuille voit les cinq interventions de son arbre');

      const contrat = await o.contrat(b.client);
      const premier = await recurrentRattache(contrat);
      await detacher(premier);
      const second = await b.creerContrat({ client: b.client, type: 'MAINTENANCE', tauxRemise: null, lignes: [b.ligne({ designation: `TEST conservation C-a second ${b.suffixe()}` })] });
      await b.ok(b.appeler('post', `/contrats-recurrents/${second.id}/rattachement`, { contratMaintenanceId: contrat.id, motif: 'TEST conservation C-a second rattachement' }));
      const visite = await intervention({ contrat });
      const site = readFileSync(new URL('../src/domaines/clients/siteRenseigne.ts', import.meta.url), 'utf8');
      const passeTs = /(SELECT "apres"->>'contratRecurrentId' FROM "JournalSaisieChantier"[\s\S]*?'DETACHEMENT_CONTRAT_RECURRENT')/.exec(site)?.[1];
      assert.ok(passeTs, 'sous-requête du rattachement passé introuvable dans siteRenseigne.ts');
      const passes = (await b.sql.query(passeTs.replaceAll('${cible.contratMaintenanceId}', '$1'), [contrat.id])).rows.map((r) => Object.values(r)[0]);
      const actuel = (await b.sql.query('SELECT "contratRecurrentId" FROM "ContratMaintenance" WHERE "id" = $1', [contrat.id])).rows[0].contratRecurrentId;
      assert.equal(actuel, second.id, 'témoin : rattaché au second');
      const attendus = [...new Set([actuel, ...passes])].sort();
      const migration = (await b.sql.query('SELECT "id" FROM "rattachements_chaine_intervention"($1) WHERE "nature" = \'CONTRAT_RECURRENT\' ORDER BY 1', [visite.id])).rows.map((r) => r.id);
      assert.deepEqual(migration, attendus, 'contrats récurrents rattachés aujourd’hui ou autrefois');
      assert.deepEqual(attendus, [premier.id, second.id].sort(), 'témoin : les deux contrats récurrents');
    });
  });
}
