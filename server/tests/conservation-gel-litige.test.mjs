// Lot C-b des durées de conservation : gel en cas de litige (RGPD art. 17, 3, e), posé et levé à la main par le super
// administrateur. Base PostgreSQL jetable propre au fichier, copiée du modèle migré.
//
// Sources appliquées :
// - carte du 19-12-2026, 19:57:03 UTC, « Quel lot dois-je commencer après le lot C-a de la conservation ? », réponse de Nelson
//   « Lot C-b : gel en cas de litige » (« le super administrateur suspend et lève à la main la purge d'une donnée en litige, avec
//   journal ») ;
// - avis de l'expert-comptable du 18-12-2026 (#953) : « un gel en cas de litige (RGPD art. 17, 3, e), L), levé à la main » ;
// - cadrage du lot C-b (contrôle de cohérence en mode 1, remarques B1 à B8 intégrées), partie 2, points 6 à 10, et « Interfaces
//   fixées pour le code et les tests » (Claude Code, 19-12-2026) :
//   - point 6 et B1 : unité du gel, le client (décision de Nelson du 19-12-2026, « Toutes les données d'un client ») ; N8 : le client retenu est le client courant ;
//   - point 7 : table GelConservation, une ligne par gel actif ; lever supprime la ligne, dans la transaction de son entrée de
//     journal ; UPDATE et TRUNCATE refusés en base, DELETE admis ;
//   - point 8 et B2 : client retenu table par table (un test par ligne du tableau) ; chaine_intervention_gelee vraie si un gel
//     porte sur un client des interventions de la chaîne, de ses rattachements ou de ses factures rattachées (un test par lien) ;
//     le test du gel est dans les fonctions *_echue, communes au déclencheur et à la purge ; le bloc d'une chaîne close reste
//     entier ; à la levée, les données échues redeviennent supprimables, sans délai ajouté (choix par défaut, à confirmer) ;
//   - point 9 et B5, B7, N1 : routes du super administrateur seul, 403 aux autres comptes, 401 « Session expirée ou invalide » à
//     une clé d'intégration ; 404 client inconnu, 409 client déjà gelé, client désactivé accepté ; levée : 404 si inconnu ou déjà
//     levé, purge ensuite, 200 même si elle échoue ; journal GEL_CONSERVATION (CREATION, LEVEE), réservé au super administrateur ;
// - réponses de Claude Code du 19-12-2026 aux points ambigus du rédacteur (le code les suit) : motif enregistré après trim,
//   longueur en points de code, de 1 à 500 ; refus de la pose dans cet ordre : client (absent, non texte ou vide après trim),
//   motif, 404, 409 ; purge après la levée attendue avant la réponse (200 même si elle échoue) ; erreurs 500 « Lecture des gels
//   impossible. », « Enregistrement du gel impossible. », « Levée du gel impossible. » ; poseParNom : nom du compte après trim,
//   à défaut son identifiant ; entrée LEVEE : avant.poseLe, instant ISO ; une facture rattachée en brouillon ou annulée, d'un
//   client gelé, gèle la chaîne (factures_rattachees_chaine_intervention rend tous les statuts).
//
// Méthode (celle de conservation-interventions.test.mjs, lot C-a, dont les fabriques sont reprises) :
// - fonctions appelées avec « maintenant » injecté ; gels posés en SQL dans des transactions toujours annulées ; liens que la base
//   ou l'API gardent aujourd'hui sur le client de l'intervention (contrat de maintenance, contrat récurrent) posés en base, en
//   mode réplica, pour isoler chaque lien : la fonction ne doit pas dépendre de cette égalité ;
// - gardes en base et purge à l'horloge réelle, sur des données antidatées (année − 12 : dix ans et cinq ans échus), écrites dans
//   une transaction qui suspend les seuls déclencheurs d'horodatage nécessaires ;
// - routes par HTTP sur l'application montée en mémoire ; chaque refus : statut et message exacts, empreinte de la base inchangée.
//
// Sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc } from './aides/facture-echeance.mjs';
import { outilsFe2c } from './aides/en-tete-facture.mjs';

const TITRE = 'Lot C-b des durées de conservation : gel en cas de litige, posé et levé par le super administrateur ; une donnée d’un client gelé n’est ni purgée ni supprimable, et le redevient à la levée';
const MIGRATION = '20261219200000_conservation_gel_litige';
const ROUTE = '/journal-administration/gels-conservation';

// Messages exacts (cadrage, « Interfaces fixées ») : ceux de la base avec l'apostrophe droite de PostgreSQL ; ceux des routes
// tels qu'écrits au cadrage.
const MSG = {
  choisir: 'Choisissez un client.',
  motif: 'Le motif du gel est obligatoire, de 1 à 500 caractères.',
  clientIntrouvable: 'Client introuvable.',
  dejaGele: 'Ce client est déjà gelé.',
  gelIntrouvable: 'Gel introuvable ou déjà levé.',
  lectureImpossible: 'Lecture des gels impossible.',
  enregistrementImpossible: 'Enregistrement du gel impossible.',
  leveeImpossible: 'Levée du gel impossible.',
  superAdmin: 'Accès réservé au super administrateur',
  gelModification: 'Gel en cas de litige : un gel ne se modifie pas ; le lever, puis en poser un nouveau.',
  gelVidage: 'Gel en cas de litige : la table ne se vide pas ; chaque gel se lève un par un.',
  rapportSuppression: 'Compte rendu d\'intervention figé : ajout seul ; un compte rendu ne se supprime, avec sa signature, qu\'une fois sa durée de conservation échue, et jamais pendant un gel en cas de litige.',
  saisieSuppression: 'Le journal des chantiers, interventions et contrats est en ajout seul : une écriture ne se supprime qu\'une fois sa durée de conservation échue.',
  factureSuppression: 'Journal des factures immuable : une entrée ne se supprime qu\'une fois sa durée de conservation échue.',
  envoiSuppression: 'Journal des envois : ajout seul, un envoi enregistré ne se supprime qu\'une fois sa durée de conservation échue.',
};

// Fonctions de la migration (cadrage, « Interfaces fixées ») : arguments au mot près.
const FONCTIONS_GEL = {
  chaine_intervention_gelee: 'intervention text',
  client_conservation_gele: 'client text',
  envoi_document_gele: 'facture text, devis text, contrat text, intervention text, chantier text',
  journal_saisie_gelee: 'intervention text, contrat text, contrat_recurrent text, chantier text, client text, devis text',
};
const FONCTIONS_ECHEANCE = {
  compte_rendu_echu: 'rapport text, maintenant timestamp with time zone',
  compte_rendu_signe_echu: 'signe timestamp without time zone, intervention text, maintenant timestamp with time zone',
  envoi_document_echu: 'facture text, devis text, contrat text, intervention text, chantier text, envoye timestamp with time zone, maintenant timestamp with time zone',
  journal_facture_echue: 'facture text, action text, cree timestamp without time zone, maintenant timestamp with time zone',
  journal_saisie_echue: 'cible text, action text, cible_id text, intervention text, contrat text, contrat_recurrent text, chantier text, client text, devis text, cree timestamp without time zone, maintenant timestamp with time zone',
};
const EXERCICES_31_12 = ['2010-01-01', '2010-12-31', null];
const Q = {
  clientGele: 'SELECT "client_conservation_gele"($1::text) AS r',
  chaineGelee: 'SELECT "chaine_intervention_gelee"($1::text) AS r',
  saisieGelee: 'SELECT "journal_saisie_gelee"($1::text, $2::text, $3::text, $4::text, $5::text, $6::text) AS r',
  envoiGele: 'SELECT "envoi_document_gele"($1::text, $2::text, $3::text, $4::text, $5::text) AS r',
  rapport: 'SELECT "compte_rendu_echu"($1::text, $2::timestamptz) AS r',
  saisie: 'SELECT "journal_saisie_echue"($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::text, $10::timestamp, $11::timestamptz) AS r',
  facture: 'SELECT "journal_facture_echue"($1::text, $2::text, $3::timestamp, $4::timestamptz) AS r',
  envoi: 'SELECT "envoi_document_echu"($1::text, $2::text, $3::text, $4::text, $5::text, $6::timestamptz, $7::timestamptz) AS r',
};
const paris = (jour, heure = '00:00:00') => `${jour} ${heure} Europe/Paris`;
// Instants de contrôle des fonctions : 2040 (dix ans et cinq ans échus depuis 2027) ; 2100 (tout est échu, sauf ce qui est gelé ou
// encore retenu).
const EN_2040 = paris('2040-01-01');
const EN_2100 = paris('2100-01-01');
const CREE_2027 = '2027-03-15 10:00:00';
// Arguments de journal_saisie_echue, dans l'ordre fixé par le cadrage : cible, action, identifiant de la cible, puis les six
// références de l'entrée (intervention, contrat de maintenance, contrat récurrent, chantier, client, devis), la date de l'entrée et
// « maintenant ».
const saisieArgs = (cible, action, refs, cree, maintenant) => [
  cible, action, refs.cibleId ?? refs.intervention ?? refs.contrat ?? refs.recurrent ?? refs.chantier ?? refs.client ?? refs.devis ?? randomUUID(),
  refs.intervention ?? null, refs.contrat ?? null, refs.recurrent ?? null, refs.chantier ?? null, refs.client ?? null, refs.devis ?? null, cree, maintenant,
];
const geleArgs = (refs) => [refs.intervention ?? null, refs.contrat ?? null, refs.recurrent ?? null, refs.chantier ?? null, refs.client ?? null, refs.devis ?? null];
const envoiArgs = (refs, envoye, maintenant) => [refs.facture ?? null, refs.devis ?? null, refs.contrat ?? null, refs.intervention ?? null, refs.chantier ?? null, envoye, maintenant];

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('gellit');
    const o = outilsFe2c(b);
    let conservation; let Y;
    // Jeu d'essai du `before`, par scénario.
    const J = { liens: {} };

    // ------------------------------------------------------------------------------------------------------------------
    // Écritures en base (fabriques de conservation-interventions.test.mjs)
    // ------------------------------------------------------------------------------------------------------------------
    const DECLENCHEURS_HORODATAGE = {
      InterventionRapport: 'intervention_rapport_horodatage',
      InterventionSignature: 'intervention_signature_horodatage',
      JournalSaisieChantier: 'journal_saisie_chantier_horodatage',
      JournalFacture: 'journal_facture_horodatage',
      EnvoiDocument: 'envoi_document_horodatage',
    };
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

    // Intervention écrite en SQL, avec ses dates (UTC) : aucune route n'antidate une intervention.
    let rangVisite = 0;
    const intervention = async ({ statut = 'TERMINEE', initiale = null, chantier = null, contrat = null, cree = null, client = b.client } = {}, cx = null) => {
      const creee = cree ?? maintenantUtc();
      rangVisite += 1;
      const echeance = contrat ? new Date(Date.UTC(2025, 1, 1) + rangVisite * 86_400_000).toISOString().slice(0, 10) : null;
      const ligne = {
        id: randomUUID(), reference: `TEST-GEL-${b.suffixe()}`, clientId: client.id, titre: `TEST gel C-b ${b.suffixe()}`, statut, aSuivre: false,
        interventionInitialeId: initiale?.id ?? null, chantierId: chantier?.id ?? null, contratMaintenanceId: contrat?.id ?? null,
        dateDemande: echeance ?? creee.slice(0, 10), echeanceContrat: echeance, createdAt: creee, updatedAt: creee,
      };
      await ecrire([['Intervention', ligne]], cx);
      return ligne;
    };
    const TRACE = JSON.stringify({ ratio: 2, traits: [[[0.1, 0.6], [0.25, 0.3], [0.4, 0.7]]] });
    // Compte rendu (et sa signature si `signe` n'est pas undefined : null pour l'horodatage de la base, ou un instant UTC), avec
    // ses entrées du journal des chantiers si `entrees`.
    const compteRendu = async (interventionId, { cree = null, signe, entrees = false } = {}, cx = null) => {
      const rapport = { id: randomUUID(), interventionId, auteurId: b.secours.id, contenu: 'TEST compte rendu du gel C-b', ...(cree ? { createdAt: cree } : {}) };
      const lignes = [['InterventionRapport', rapport]];
      let signature = null;
      if (signe !== undefined) {
        signature = { id: randomUUID(), rapportId: rapport.id, signataire: 'TEST Signataire C-b', trace: TRACE, enregistreParId: b.secours.id, empreinte: 'b'.repeat(64), ...(signe ? { accepteLe: signe, createdAt: signe } : {}) };
        lignes.push(['InterventionSignature', signature]);
      }
      if (entrees) {
        lignes.push(['JournalSaisieChantier', saisie('INTERVENTION_RAPPORT', 'CREATION', { interventionId, cibleId: rapport.id, cree })]);
        if (signature) lignes.push(['JournalSaisieChantier', saisie('INTERVENTION_SIGNATURE', 'CREATION', { interventionId, cibleId: signature.id, cree: signe })]);
      }
      await ecrire(lignes, cx);
      return { rapport, signature, entrees: lignes.filter(([t]) => t === 'JournalSaisieChantier').map(([, l]) => l) };
    };
    // Entrée du journal des chantiers : un seul parent (contrainte JournalSaisieChantier_parent_unique_check).
    const saisie = (cible, action, { interventionId = null, chantierId = null, contrat = null, recurrentId = null, clientId = null, devisId = null, cibleId = null, cree = null } = {}) => ({
      id: randomUUID(), cible, action, auteurId: b.secours.id, auteurNom: 'TEST gel C-b',
      cibleId: cibleId ?? interventionId ?? chantierId ?? contrat?.id ?? recurrentId ?? clientId ?? devisId ?? randomUUID(),
      ...(interventionId ? { interventionId } : {}), ...(chantierId ? { chantierId } : {}), ...(clientId ? { clientId } : {}),
      ...(contrat ? { contratMaintenanceId: contrat.id, motif: 'TEST motif du gel C-b' } : {}),
      ...(recurrentId ? { contratRecurrentId: recurrentId, motif: 'TEST motif du gel C-b' } : {}),
      ...(devisId ? { devisId, avant: JSON.stringify({ statut: 'BROUILLON' }), apres: JSON.stringify({ statut: 'ENVOYE' }) } : {}),
      ...(cree ? { createdAt: cree } : {}),
    });
    const envoi = (document, id, cree = null) => ({
      id: randomUUID(), [document]: id, canal: 'MESSAGERIE', destinataire: 'client@gel-c-b.test', objet: `TEST envoi gel C-b ${document}`,
      auteurId: b.secours.id, auteurNom: 'TEST gel C-b', ...(cree ? { createdAt: `${cree}+00` } : {}),
    });
    const entreeFacture = (factureId, cree) => ({ id: randomUUID(), factureId, acteurId: b.secours.id, action: 'CREATION', detail: 'TEST entrée de facture du gel C-b', createdAt: cree });
    const presentes = async (table, ids) => new Set((await b.sql.query(`SELECT "id" FROM "${table}" WHERE "id" = ANY($1::text[])`, [ids])).rows.map((r) => r.id));
    const verifierPresence = async (table, gardees, supprimees, quoi) => {
      const restent = await presentes(table, [...gardees, ...supprimees].map((l) => l.id ?? l));
      assert.deepEqual(gardees.map((l) => l.id ?? l).filter((id) => !restent.has(id)), [], `${quoi} : ${table}, lignes qui devaient rester`);
      assert.deepEqual(supprimees.map((l) => l.id ?? l).filter((id) => restent.has(id)), [], `${quoi} : ${table}, lignes qui devaient être supprimées`);
    };

    // --- Fonctions, « maintenant » injecté ; transactions toujours annulées ---
    const verifierCas = async (cx, cas, contexte) => {
      const ecarts = [];
      for (const [quoi, requete, valeurs, attendu] of cas) {
        const { rows: [{ r }] } = await cx.query(requete, valeurs);
        if (r !== attendu) ecarts.push(`${quoi} : ${r}, ${attendu} attendu`);
      }
      assert.deepEqual(ecarts, [], contexte);
    };
    const enTransaction = async (corps) => {
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        return await corps(cx);
      } finally {
        await cx.query('ROLLBACK').catch(() => {});
        cx.release();
      }
    };
    // Gel posé en SQL, dans la transaction de `cx` (annulée à la fin du contrôle).
    const gelerSql = async (cx, client) => {
      const id = randomUUID();
      await cx.query('INSERT INTO "GelConservation" ("id", "clientId", "motif", "poseParId", "poseParNom") VALUES ($1, $2, $3, $4, $5)', [id, client.id, 'TEST motif du gel posé en base', b.secours.id, 'TEST secours']);
      return id;
    };
    // Mode réplica le temps d'une instruction : pose un état que les gardes de la base ou de l'API ne produiraient pas.
    const enReplica = async (cx, requete, valeurs) => {
      await cx.query('SET LOCAL session_replication_role = replica');
      const res = await cx.query(requete, valeurs);
      await cx.query('SET LOCAL session_replication_role = origin');
      return res;
    };
    // Suppression sans garde, le temps d'une transaction annulée : simule ce que la purge aura supprimé avant.
    const supprimerSansGarde = async (cx, table, ids) => {
      const garde = { InterventionRapport: 'intervention_rapport_ajout_seul' }[table];
      await cx.query(`ALTER TABLE "${table}" DISABLE TRIGGER "${garde}"`);
      const res = await cx.query(`DELETE FROM "${table}" WHERE "id" = ANY($1::text[])`, [ids]);
      await cx.query(`ALTER TABLE "${table}" ENABLE TRIGGER "${garde}"`);
      assert.equal(res.rowCount, ids.length, `${table} : suppression simulée`);
    };
    // Suppression dans une transaction : refusée (code et message exacts, sous un point de sauvegarde) ou admise (une ligne).
    const suppressionRefusee = async (cx, table, ligne, message, quoi) => {
      await cx.query('SAVEPOINT essai');
      await assert.rejects(cx.query(`DELETE FROM "${table}" WHERE "id" = $1`, [ligne.id]), (erreur) => {
        assert.deepEqual([erreur.code, erreur.message], ['P0001', message], quoi);
        return true;
      }, quoi);
      await cx.query('ROLLBACK TO SAVEPOINT essai');
    };
    const suppressionAdmise = async (cx, table, ligne, quoi) => {
      const res = await cx.query(`DELETE FROM "${table}" WHERE "id" = $1`, [ligne.id]);
      assert.equal(res.rowCount, 1, `${quoi} : une ligne supprimée`);
    };

    // --- Clients, pièces, contrats (API) ---
    const nouveauClient = (libelle) => b.nouveauClient(`gel ${libelle}`);
    const devisDe = (client, objet) => b.ok(b.appeler('post', '/devis', { clientId: client.id, objet: `TEST Devis gel C-b ${objet} ${b.suffixe()}`, lignes: [{ designation: 'TEST Pose', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }), 201);
    const recurrentDe = (client) => b.creerContrat({ client, type: 'MAINTENANCE', tauxRemise: null, lignes: [b.ligne({ designation: `TEST gel C-b ${b.suffixe()}` })] });
    const recurrentRattache = async (contrat) => {
      const recurrent = await recurrentDe(b.client);
      await b.ok(b.appeler('post', `/contrats-recurrents/${recurrent.id}/rattachement`, { contratMaintenanceId: contrat.id, motif: 'TEST gel C-b rattachement' }));
      return recurrent;
    };
    const factureEmise = async ({ client, affaire = null }) => {
      const facture = await o.brouillon({ client, affaire });
      await o.emise(facture.id);
      return facture;
    };

    // --- Routes ---
    const poser = (corps, auth = b.par('SA')) => b.appeler('post', ROUTE, corps, auth);
    const lever = (id, auth = b.par('SA')) => b.request(b.app).delete(`/api${ROUTE}/${id}`).set(auth ?? {});
    const lister = (auth = b.par('SA')) => b.appeler('get', ROUTE, undefined, auth);
    const gelsEnBase = async () => (await b.sql.query('SELECT "id", "clientId", "motif", "poseParId", "poseParNom", "poseLe" FROM "GelConservation" ORDER BY "poseLe", "id"')).rows;
    const entreesGel = async () => (await b.sql.query(`SELECT "id", "domaine", "type", "action", "cibleId", "cibleLibelle", "avant", "apres", "detail",
      "auteurId", "auteurNom", "reserveSuperAdmin", "concerneSuperAdmin" FROM "JournalAdministration" WHERE "type" = 'GEL_CONSERVATION' ORDER BY "createdAt", "id"`)).rows;

    before(async () => {
      const module = await import('../dist/src/commun/conservation.js');
      conservation = module.default ?? module;
      // Pas de passage du 01-01 pendant le fichier : les données de l'année − 12 changeraient d'échéance.
      for (;;) {
        const { rows: [r] } = await b.sql.query(`SELECT extract(year FROM CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Paris')::int AS annee,
          extract(epoch FROM date_trunc('year', CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Paris') + interval '1 year' - (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Paris'))::float8 AS reste`);
        if (r.reste > 900) { Y = r.annee; break; }
        await new Promise((fin) => setTimeout(fin, (r.reste + 2) * 1000));
      }
      // Exercices clos au 31-12 depuis 2010 : dix ans échus calculables.
      await b.sql.query('DELETE FROM "ExerciceComptable"');
      await b.sql.query('INSERT INTO "ExerciceComptable" ("id", "debut", "cloture", "finFevrier", "updatedAt") VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)', [randomUUID(), ...EXERCICES_31_12]);
      assert.deepEqual(await gelsEnBase(), [], 'aucun gel à l’installation');

      // --- Liens de chaine_intervention_gelee (point 8, B2) : une chaîne par lien, et le client que seul ce lien atteint ---
      // Chaque chaîne porte un compte rendu signé et un compte rendu non signé de 2027, sans pièce émise rattachée (sauf le lien
      // de la facture) : échus en 2100 sans gel.
      const lien = async (cle, client, x, extra = {}) => {
        const signe = await compteRendu(x.id, { cree: CREE_2027, signe: '2027-03-15 10:05:00' });
        const libre = await compteRendu(x.id, { cree: '2027-03-16 10:00:00' });
        J.liens[cle] = { client, x, signe, libre, ...extra };
      };
      // 1. Client de l'intervention elle-même.
      {
        const k = await nouveauClient('lien intervention');
        await lien('intervention', k, await intervention({ client: k }));
      }
      // 2. Chantier de l'intervention, d'un autre client (après un changement de client du chantier, par exemple).
      {
        const k = await nouveauClient('lien chantier');
        const chantier = await o.chantier(k, { statut: 'TERMINE' });
        await lien('chantier', k, await intervention({ chantier }));
      }
      // 3. Chantier de l'intervention initiale, vu depuis une suite (chaîne remontée).
      {
        const k = await nouveauClient('lien chantier de l’initiale');
        const chantier = await o.chantier(k, { statut: 'TERMINE' });
        const initiale = await intervention({ chantier });
        await lien('chantierInitiale', k, await intervention({ initiale }));
      }
      // 4. Chantier d'une suite, vu depuis l'intervention initiale (chaîne descendue).
      {
        const k = await nouveauClient('lien chantier de la suite');
        const chantier = await o.chantier(k, { statut: 'TERMINE' });
        const initiale = await intervention();
        await intervention({ initiale, chantier });
        await lien('chantierSuite', k, initiale);
      }
      // 5. Chantier ouvert par le même devis (DevisConversion), sans chantierId sur l'intervention.
      {
        const k = await nouveauClient('lien chantier du devis');
        const devis = await devisDe(b.client, 'lien');
        const x = await intervention();
        const chantier = await o.chantier(k, { statut: 'TERMINE' });
        const dossierId = randomUUID();
        await b.prisma.devisConversion.create({ data: { devisId: devis.id, dossierId, cibleType: 'INTERVENTION', cibleId: x.id, rang: 1 } });
        await b.prisma.devisConversion.create({ data: { devisId: devis.id, dossierId, cibleType: 'CHANTIER', cibleId: chantier.id, rang: 2 } });
        await lien('chantierDevis', k, x);
      }
      // 6 à 8. Contrat de maintenance de la visite, contrat récurrent rattaché aujourd'hui, rattaché autrefois puis détaché :
      // créés pour le client principal, puis portés en base sur le client du lien (mode réplica, voir l'en-tête), et terminés.
      const reglages = [];
      {
        const k = await nouveauClient('lien contrat');
        const contrat = await o.contrat(b.client);
        await lien('contrat', k, await intervention({ contrat }));
        reglages.push(['UPDATE "ContratMaintenance" SET "clientId" = $2, "statut" = \'TERMINE\' WHERE "id" = $1', [contrat.id, k.id]]);
      }
      {
        const k = await nouveauClient('lien contrat récurrent');
        const contrat = await o.contrat(b.client);
        const recurrent = await recurrentRattache(contrat);
        await lien('recurrent', k, await intervention({ contrat }));
        reglages.push(['UPDATE "ContratMaintenance" SET "statut" = \'TERMINE\' WHERE "id" = $1', [contrat.id]]);
        reglages.push(['UPDATE "ContratRecurrent" SET "clientId" = $2, "statut" = \'TERMINE\' WHERE "id" = $1', [recurrent.id, k.id]]);
      }
      {
        const k = await nouveauClient('lien contrat récurrent détaché');
        const contrat = await o.contrat(b.client);
        const recurrent = await recurrentRattache(contrat);
        await b.ok(b.appeler('post', `/contrats-recurrents/${recurrent.id}/detachement`, { motif: 'TEST gel C-b détachement' }));
        await lien('recurrentDetache', k, await intervention({ contrat }));
        reglages.push(['UPDATE "ContratMaintenance" SET "statut" = \'TERMINE\' WHERE "id" = $1', [contrat.id]]);
        reglages.push(['UPDATE "ContratRecurrent" SET "clientId" = $2, "statut" = \'TERMINE\' WHERE "id" = $1', [recurrent.id, k.id]]);
      }
      // 9. Facture rattachée : chantier facturé à son premier client, puis passé à un autre client (N8 : le chantier ne retient plus
      // que son client courant ; la facture garde le sien).
      {
        const k = await nouveauClient('lien facture');
        const suivant = await nouveauClient('lien facture, client suivant du chantier');
        const chantier = await o.chantier(k, { statut: 'TERMINE' });
        await factureEmise({ client: k, affaire: { origine: 'CHANTIER', id: chantier.id } });
        reglages.push(['UPDATE "Chantier" SET "clientId" = $2, "client" = $3 WHERE "id" = $1', [chantier.id, suivant.id, suivant.raisonSociale]]);
        await lien('facture', k, await intervention({ chantier }), { suivant, chantier });
      }
      // 10 et 11 (réponse de Claude Code du 19-12-2026) : facture rattachée restée en brouillon, ou annulée par son avoir total, du
      // client d'origine d'un chantier passé depuis à un autre client.
      for (const [cle, annulee] of [['factureBrouillon', false], ['factureAnnulee', true]]) {
        const k = await nouveauClient(`lien ${cle}`);
        const suivant = await nouveauClient(`lien ${cle}, client suivant du chantier`);
        const chantier = await o.chantier(k, { statut: 'TERMINE' });
        const facture = await o.brouillon({ client: k, affaire: { origine: 'CHANTIER', id: chantier.id } });
        if (annulee) {
          await o.emise(facture.id);
          await o.avoirTotal(facture.id);
        }
        reglages.push(['UPDATE "Chantier" SET "clientId" = $2, "client" = $3 WHERE "id" = $1', [chantier.id, suivant.id, suivant.raisonSociale]]);
        await lien(cle, k, await intervention({ chantier }), { suivant, chantier, facture });
      }
      await o.sqlReplica(reglages);
      // Témoin : un client gelé sans lien avec la chaîne.
      J.sansLien = await nouveauClient('sans lien');

      // --- Tableau du point 8 : objets d'un client à geler (K3) et d'un client jamais gelé (K4) ---
      for (const cle of ['K3', 'K4']) {
        const client = await nouveauClient(`tableau ${cle}`);
        const chantier = await o.chantier(client, { statut: 'TERMINE' });
        const contrat = await o.contrat(client);
        const recurrent = await recurrentDe(client);
        const devis = await devisDe(client, cle);
        const facture = await factureEmise({ client });
        const x = await intervention({ client });
        J[cle] = { client, chantier, contrat, recurrent, devis, facture, x };
      }

      // --- Gardes et purge à l'horloge réelle : un jeu ancien (année − 12) par client, gelé (KF) ou non (KT) ---
      const V = Y - 12;
      const jeuAncien = async (libelle) => {
        const client = await nouveauClient(libelle);
        const chantier = await o.chantier(client, { statut: 'TERMINE' });
        const contrat = await o.contrat(client);
        const recurrent = await recurrentDe(client);
        const devis = await devisDe(client, libelle);
        const facture = await factureEmise({ client });
        const x = await intervention({ client, chantier, cree: `${V}-03-01 09:00:00` });
        const signe = await compteRendu(x.id, { cree: `${V}-03-15 10:00:00`, signe: `${V}-03-15 10:05:00`, entrees: true });
        const libre = await compteRendu(x.id, { cree: `${V}-03-16 10:00:00`, entrees: true });
        const [entreeIntervention, entreeChantier, entreeClient, entreeDevis, entreeContrat, entreeRecurrent, journalFacture,
          envoiCompteRendu, envoiChantier, envoiFacture, envoiDevis, envoiContrat] = await ecrire([
          ['JournalSaisieChantier', saisie('INTERVENTION', 'CREATION', { interventionId: x.id, cree: `${V}-03-01 09:00:00` })],
          ['JournalSaisieChantier', saisie('CHANTIER', 'CHANGEMENT_STATUT', { chantierId: chantier.id, cree: `${V}-03-02 09:00:00` })],
          ['JournalSaisieChantier', saisie('CLIENT', 'DESACTIVATION', { clientId: client.id, cree: `${V}-03-03 09:00:00` })],
          ['JournalSaisieChantier', saisie('DEVIS', 'CHANGEMENT_STATUT', { devisId: devis.id, cree: `${V}-03-04 09:00:00` })],
          ['JournalSaisieChantier', saisie('CONTRAT', 'MODIFICATION', { contrat, cree: `${V}-03-05 09:00:00` })],
          ['JournalSaisieChantier', saisie('CONTRAT_RECURRENT', 'MODIFICATION', { recurrentId: recurrent.id, cree: `${V}-03-06 09:00:00` })],
          ['JournalFacture', entreeFacture(facture.id, `${V}-03-07 09:00:00`)],
          ['EnvoiDocument', envoi('interventionId', x.id, `${V}-03-20 10:00:00`)],
          ['EnvoiDocument', envoi('chantierId', chantier.id, `${V}-03-21 10:00:00`)],
          ['EnvoiDocument', envoi('factureId', facture.id, `${V}-03-22 10:00:00`)],
          ['EnvoiDocument', envoi('devisId', devis.id, `${V}-03-23 10:00:00`)],
          ['EnvoiDocument', envoi('contratMaintenanceId', contrat.id, `${V}-03-24 10:00:00`)],
        ]);
        return {
          client, x, signe, libre,
          InterventionRapport: [signe.rapport, libre.rapport],
          InterventionSignature: [signe.signature],
          JournalSaisieChantier: [...signe.entrees, ...libre.entrees, entreeIntervention, entreeChantier, entreeClient, entreeDevis, entreeContrat, entreeRecurrent],
          JournalFacture: [journalFacture],
          EnvoiDocument: [envoiCompteRendu, envoiChantier, envoiFacture, envoiDevis, envoiContrat],
        };
      };
      J.KF = await jeuAncien('ancien gelé');
      J.KT = await jeuAncien('ancien témoin');
      // Bloc d'une chaîne close dont un seul client est gelé : initiale et suite d'un client non gelé ; seule la suite porte un
      // chantier du client gelé (KF), ou, pour le témoin, du client témoin (KT).
      const bloc = async (chantierDe) => {
        const client = await nouveauClient('bloc');
        const chantier = await o.chantier(chantierDe, { statut: 'TERMINE' });
        const initiale = await intervention({ client, cree: `${V}-04-01 09:00:00` });
        const suite = await intervention({ client, initiale, chantier, cree: `${V}-04-02 09:00:00` });
        const crInitiale = await compteRendu(initiale.id, { cree: `${V}-04-10 10:00:00`, signe: `${V}-04-10 10:05:00`, entrees: true });
        const crSuite = await compteRendu(suite.id, { cree: `${V}-04-11 10:00:00`, entrees: true });
        const lignes = await ecrire([
          ['JournalSaisieChantier', saisie('INTERVENTION', 'CREATION', { interventionId: initiale.id, cree: `${V}-04-01 09:00:00` })],
          ['JournalSaisieChantier', saisie('INTERVENTION', 'CREATION', { interventionId: suite.id, cree: `${V}-04-02 09:00:00` })],
          ['EnvoiDocument', envoi('interventionId', initiale.id, `${V}-04-20 10:00:00`)],
          ['EnvoiDocument', envoi('interventionId', suite.id, `${V}-04-21 10:00:00`)],
        ]);
        return {
          client, initiale, suite,
          InterventionRapport: [crInitiale.rapport, crSuite.rapport],
          InterventionSignature: [crInitiale.signature],
          JournalSaisieChantier: [...crInitiale.entrees, ...crSuite.entrees, lignes[0], lignes[1]],
          JournalFacture: [],
          EnvoiDocument: [lignes[2], lignes[3]],
        };
      };
      J.blocGele = await bloc(J.KF.client);
      J.blocTemoin = await bloc(J.KT.client);
      assert.deepEqual(await gelsEnBase(), [], 'aucun gel à la fin du jeu d’essai');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Contrat de la migration
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, point 7 et « Interfaces fixées » : table GelConservation (id texte, clientId unique vers Client RESTRICT, motif de 1 à
    // 500 caractères après btrim, poseLe timestamp(3) par défaut maintenant, poseParId obligatoire vers User RESTRICT, poseParNom) ;
    // déclencheurs gel_conservation_sans_modification (BEFORE UPDATE) et gel_conservation_sans_vidage (BEFORE TRUNCATE), DELETE
    // admis ; quatre fonctions nouvelles, STABLE, sans SECURITY DEFINER ni horloge (un gel se lit à l'instant de la requête, sans
    // « maintenant ») ; journal_saisie_echue à onze arguments, l'ancienne surcharge retirée ; signatures inchangées pour les autres.
    // Lectures écartées : un gel par client non unique (deux lignes, une levée laisserait le client gelé) ; une clé en cascade (un
    // client ou un compte supprimé effacerait le gel) ; un motif vide ou blanc admis ; une fonction VOLATILE ou SECURITY DEFINER ;
    // deux surcharges de journal_saisie_echue (l'ancienne, que la purge ou un déclencheur appellerait encore sans les colonnes).
    test('migration : table GelConservation (client unique, clés RESTRICT, motif de 1 à 500 caractères), déclencheurs UPDATE et TRUNCATE, fonctions du gel STABLE, journal_saisie_echue à onze arguments, une seule surcharge par fonction', async () => {
      const { rows: [migration] } = await b.sql.query('SELECT "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL AS ok FROM "_prisma_migrations" WHERE "migration_name" = $1', [MIGRATION]);
      assert.equal(migration?.ok, true, `migration ${MIGRATION} appliquée`);
      const { rows: colonnes } = await b.sql.query(`SELECT column_name AS nom, data_type AS type, is_nullable AS nul, datetime_precision AS precision, column_default AS defaut
        FROM information_schema.columns WHERE table_name = 'GelConservation' ORDER BY column_name`);
      const parNom = Object.fromEntries(colonnes.map((c) => [c.nom, c]));
      assert.deepEqual(Object.keys(parNom).sort(), ['clientId', 'id', 'motif', 'poseLe', 'poseParId', 'poseParNom'], 'colonnes de la table');
      for (const nom of ['id', 'clientId', 'motif', 'poseParId', 'poseParNom']) assert.equal(parNom[nom].type, 'text', `${nom} : texte`);
      for (const nom of ['id', 'clientId', 'motif', 'poseLe', 'poseParId']) assert.equal(parNom[nom].nul, 'NO', `${nom} : obligatoire`);
      assert.deepEqual([parNom.poseLe.type, parNom.poseLe.precision, parNom.poseLe.defaut], ['timestamp without time zone', 3, 'CURRENT_TIMESTAMP'], 'poseLe : timestamp(3), maintenant par défaut');

      const { rows: cles } = await b.sql.query(`SELECT c.conname::text AS nom, c.contype::text AS type, c.confdeltype::text AS suppression, cf.relname::text AS cible,
          pg_get_constraintdef(c.oid) AS definition
        FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid LEFT JOIN pg_class cf ON cf.oid = c.confrelid
        WHERE t.relname = 'GelConservation' AND c.contype = 'f' ORDER BY 1`);
      assert.deepEqual(cles.map((c) => [c.cible, c.suppression]).sort(), [['Client', 'r'], ['User', 'r']], `clés étrangères RESTRICT vers Client et User : ${JSON.stringify(cles)}`);
      const { rows: uniques } = await b.sql.query(`SELECT indexdef FROM pg_indexes WHERE tablename = 'GelConservation' AND indexdef ILIKE '%UNIQUE%' AND indexdef LIKE '%"clientId"%'`);
      assert.equal(uniques.length, 1, 'un index unique sur clientId : un seul gel par client');

      // Motif : 1 à 500 caractères après btrim (caractères, et non octets : « é » compte pour un ; « 𝄞 », hors du plan multilingue
      // de base, aussi) ; contrôlé en base.
      const inserer = (motif, client = J.sansLien) => [['INSERT INTO "GelConservation" ("id", "clientId", "motif", "poseParId", "poseParNom") VALUES ($1, $2, $3, $4, $5)', [randomUUID(), client.id, motif, b.secours.id, 'TEST secours']]];
      for (const [quoi, motif, refuse] of [
        ['vide', '', true], ['blanc', '   ', true], ['501 « é »', 'é'.repeat(501), true], ['501 caractères entourés d’espaces', `  ${'a'.repeat(501)}  `, true],
        ['un caractère', 'x', false], ['500 « é »', 'é'.repeat(500), false], ['500 caractères entourés d’espaces', `  ${'a'.repeat(500)}  `, false],
        ['501 « 𝄞 »', '𝄞'.repeat(501), true], ['500 « 𝄞 »', '𝄞'.repeat(500), false],
      ]) {
        const erreur = await b.essaiSql(inserer(motif));
        assert.equal(erreur?.code ?? null, refuse ? '23514' : null, `motif ${quoi} : ${JSON.stringify(erreur)}`);
      }
      // Un seul gel par client.
      const double = await b.essaiSql([...inserer('TEST premier gel'), ...inserer('TEST second gel')]);
      assert.equal(double?.code, '23505', `second gel du même client : ${JSON.stringify(double)}`);

      // Déclencheurs actifs, sous leurs noms ; aucun déclencheur ne refuse DELETE (la levée).
      const { rows: declencheurs } = await b.sql.query(`SELECT t.tgname::text AS nom, t.tgtype::int AS evenements, t.tgenabled::text AS etat
        FROM pg_trigger t WHERE t.tgrelid = '"GelConservation"'::regclass AND NOT t.tgisinternal ORDER BY 1`);
      // tgtype : BEFORE (2) + UPDATE (16) + ROW (1) ou STATEMENT (0) ; BEFORE (2) + TRUNCATE (32), STATEMENT.
      assert.deepEqual(declencheurs.map((d) => [d.nom, d.etat]), [['gel_conservation_sans_modification', 'O'], ['gel_conservation_sans_vidage', 'O']]);
      const evenements = Object.fromEntries(declencheurs.map((d) => [d.nom, d.evenements]));
      assert.ok((evenements.gel_conservation_sans_modification & 16) && !(evenements.gel_conservation_sans_modification & 8) && (evenements.gel_conservation_sans_modification & 2), 'BEFORE UPDATE, sans DELETE');
      assert.ok((evenements.gel_conservation_sans_vidage & 32) && !(evenements.gel_conservation_sans_vidage & 8) && (evenements.gel_conservation_sans_vidage & 2), 'BEFORE TRUNCATE, sans DELETE');

      // Fonctions : une seule surcharge, arguments au mot près, STABLE, sans SECURITY DEFINER ni réglage ni horloge.
      const noms = [...Object.keys(FONCTIONS_GEL), ...Object.keys(FONCTIONS_ECHEANCE)];
      const { rows: fonctions } = await b.sql.query(`SELECT p.proname::text AS nom, p.provolatile::text AS volatilite, p.prosecdef AS "securityDefiner",
          p.proconfig AS reglages, p.prosrc AS corps, pg_get_function_identity_arguments(p.oid) AS arguments, format_type(p.prorettype, NULL) AS retour
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = ANY($1::name[]) ORDER BY 1`, [noms]);
      assert.deepEqual(fonctions.map((f) => f.nom).sort(), [...noms].sort(), 'une seule surcharge par fonction');
      for (const f of fonctions) {
        assert.deepEqual([f.volatilite, f.securityDefiner, f.reglages, f.retour], ['s', false, null, 'boolean'], `${f.nom} : STABLE, booléen, sans SECURITY DEFINER`);
        assert.equal(f.arguments, FONCTIONS_GEL[f.nom] ?? FONCTIONS_ECHEANCE[f.nom], `${f.nom} : arguments`);
        assert.ok(!/CURRENT_DATE|CURRENT_TIMESTAMP|now\(\)|clock_timestamp|LOCALTIMESTAMP|statement_timestamp|transaction_timestamp/i.test(f.corps), `${f.nom} : aucune horloge lue :\n${f.corps}`);
      }
    });

    // Point 7 : « Garde en base : UPDATE refusé (le motif ne se réécrit pas : lever puis reposer) ; TRUNCATE refusé » ; DELETE admis
    // (c'est la levée) ; clés RESTRICT (R-C4 pour l'auteur). Messages exacts des « Interfaces fixées ». Lectures écartées : un motif
    // ou une date de pose réécrits ; un gel déplacé sur un autre client ; un vidage qui lèverait tous les gels d'un coup ; une levée
    // refusée en base ; un client ou un compte supprimés qui emporteraient le gel.
    test('garde de GelConservation : UPDATE refusé (motif, date, client, auteur), TRUNCATE refusé, aux messages exacts ; DELETE admis ; un client ou un compte qui portent un gel ne se suppriment pas', async () => {
      await enTransaction(async (cx) => {
        const id = await gelerSql(cx, J.sansLien);
        for (const [quoi, requete, valeurs] of [
          ['motif réécrit', 'UPDATE "GelConservation" SET "motif" = \'TEST motif réécrit\' WHERE "id" = $1', [id]],
          ['même motif', 'UPDATE "GelConservation" SET "motif" = "motif" WHERE "id" = $1', [id]],
          ['date de pose vieillie', 'UPDATE "GelConservation" SET "poseLe" = "poseLe" - interval \'1 year\' WHERE "id" = $1', [id]],
          ['client changé', 'UPDATE "GelConservation" SET "clientId" = $2 WHERE "id" = $1', [id, J.K4.client.id]],
          ['auteur renommé', 'UPDATE "GelConservation" SET "poseParNom" = \'TEST autre\' WHERE "id" = $1', [id]],
        ]) {
          await cx.query('SAVEPOINT essai');
          await assert.rejects(cx.query(requete, valeurs), (erreur) => {
            assert.deepEqual([erreur.code, erreur.message], ['P0001', MSG.gelModification], quoi);
            return true;
          }, quoi);
          await cx.query('ROLLBACK TO SAVEPOINT essai');
        }
        const { rows: [relu] } = await cx.query('SELECT "clientId", "motif" FROM "GelConservation" WHERE "id" = $1', [id]);
        assert.deepEqual(relu, { clientId: J.sansLien.id, motif: 'TEST motif du gel posé en base' }, 'gel inchangé');
        // Client ou compte qui porte un gel : suppression refusée par la clé (23503).
        for (const [quoi, requete, valeurs] of [['client', 'DELETE FROM "Client" WHERE "id" = $1', [J.sansLien.id]], ['compte', 'DELETE FROM "User" WHERE "id" = $1', [b.secours.id]]]) {
          await cx.query('SAVEPOINT essai');
          await assert.rejects(cx.query(requete, valeurs), (erreur) => {
            assert.equal(erreur.code, '23503', `${quoi} : ${erreur.message}`);
            return true;
          }, quoi);
          await cx.query('ROLLBACK TO SAVEPOINT essai');
        }
        // DELETE : la levée, admise.
        assert.equal((await cx.query('DELETE FROM "GelConservation" WHERE "id" = $1', [id])).rowCount, 1, 'levée admise en base');
      });
      const vidage = await b.essaiSql([
        ['INSERT INTO "GelConservation" ("id", "clientId", "motif", "poseParId", "poseParNom") VALUES ($1, $2, $3, $4, $5)', [randomUUID(), J.sansLien.id, 'TEST gel à vider', b.secours.id, 'TEST secours']],
        ['TRUNCATE "GelConservation"', []],
      ]);
      assert.deepEqual(vidage && [vidage.code, vidage.message], ['P0001', MSG.gelVidage], 'vidage refusé');
      assert.deepEqual(await gelsEnBase(), []);
    });

    // client_conservation_gele : vrai pour le seul client gelé. Lectures écartées : un gel qui couvrirait tous les clients ; un
    // identifiant nul ou inconnu lu comme gelé.
    test('client_conservation_gele : vrai pour le client gelé seulement ; faux sans gel, pour un autre client, un identifiant nul ou inconnu', async () => {
      await enTransaction(async (cx) => {
        await verifierCas(cx, [
          ['sans aucun gel', Q.clientGele, [J.K3.client.id], false],
        ], 'sans gel');
        await gelerSql(cx, J.K3.client);
        await verifierCas(cx, [
          ['client gelé', Q.clientGele, [J.K3.client.id], true],
          ['autre client', Q.clientGele, [J.K4.client.id], false],
          ['identifiant nul', Q.clientGele, [null], false],
          ['identifiant inconnu', Q.clientGele, [randomUUID()], false],
        ], 'un gel');
      });
    });

    // ------------------------------------------------------------------------------------------------------------------
    // chaine_intervention_gelee : un test par lien (point 8, B2)
    // ------------------------------------------------------------------------------------------------------------------

    // Point 8 : « chaine_intervention_gelee(intervention), vraie si un gel porte sur un client parmi les interventions de la chaîne,
    // ses rattachements (rattachements_chaine_intervention : chantiers, contrats de maintenance, contrats récurrents) et ses
    // factures rattachées » ; le test du gel va dans les fonctions *_echue. Pour chaque lien, seul le client que ce lien atteint est
    // gelé ; sans gel (et sous le gel d'un client sans lien, qui écarte le raccourci « aucun gel »), tout est échu en 2100 ; avec, rien.
    // Effets vérifiés sur la même chaîne : compte rendu signé et non signé (compte_rendu_echu), entrée INTERVENTION et entrée d'un
    // compte rendu disparu (journal_saisie_echue), envoi du compte rendu une fois les comptes rendus supprimés (envoi_document_echu),
    // et envoi_document_gele. Lecture écartée par chaque lien : ce lien ignoré (la chaîne échue malgré le gel).
    const LIENS = [
      ['client de l’intervention elle-même', 'intervention'],
      ['client du chantier de l’intervention (Intervention.chantierId), autre que celui de l’intervention', 'chantier'],
      ['client du chantier de l’intervention initiale, depuis une suite (chaîne remontée)', 'chantierInitiale'],
      ['client du chantier d’une suite, depuis l’intervention initiale (chaîne descendue)', 'chantierSuite'],
      ['client du chantier ouvert par le même devis (DevisConversion)', 'chantierDevis'],
      ['client du contrat de maintenance de la visite (posé en base)', 'contrat'],
      ['client du contrat récurrent rattaché aujourd’hui au contrat de la visite (posé en base)', 'recurrent'],
      ['client d’un contrat récurrent rattaché autrefois, puis détaché (posé en base)', 'recurrentDetache'],
      ['client d’une facture émise rattachée (chantier passé depuis à un autre client)', 'facture'],
    ];
    for (const [quoi, cle] of LIENS) {
      test(`lien du gel d’une chaîne : ${quoi}`, async () => {
        const { client, x, signe, libre } = J.liens[cle];
        const absent = randomUUID();
        const cas = (attendu) => [
          ['chaine_intervention_gelee', Q.chaineGelee, [x.id], !attendu],
          ['compte rendu signé, en 2100', Q.rapport, [signe.rapport.id, EN_2100], attendu],
          ['compte rendu non signé, en 2100', Q.rapport, [libre.rapport.id, EN_2100], attendu],
          ['entrée INTERVENTION, en 2100', Q.saisie, saisieArgs('INTERVENTION', 'CREATION', { intervention: x.id }, CREE_2027, EN_2100), attendu],
          ['entrée INTERVENTION_RAPPORT d’un compte rendu disparu, en 2100', Q.saisie, saisieArgs('INTERVENTION_RAPPORT', 'CREATION', { cibleId: absent, intervention: x.id }, CREE_2027, EN_2100), attendu],
          ['entrée COUT_INTERVENTION_HEURE, en 2100', Q.saisie, saisieArgs('COUT_INTERVENTION_HEURE', 'CREATION', { cibleId: absent, intervention: x.id }, CREE_2027, EN_2100), attendu],
          ['envoi_document_gele du compte rendu', Q.envoiGele, [null, null, null, x.id, null], !attendu],
        ];
        // Envoi du compte rendu : échu seulement une fois les comptes rendus de l'intervention supprimés (partie 1, point 3).
        const casEnvoi = (attendu) => [['envoi du compte rendu, comptes rendus supprimés, en 2100', Q.envoi, envoiArgs({ intervention: x.id }, `${CREE_2027}+00`, EN_2100), attendu]];
        await enTransaction(async (cx) => {
          await verifierCas(cx, cas(true), `${quoi} : sans aucun gel`);
          await gelerSql(cx, J.sansLien);
          await verifierCas(cx, cas(true), `${quoi} : gel d’un client sans lien`);
          await gelerSql(cx, client);
          await verifierCas(cx, cas(false), `${quoi} : client du lien gelé`);
          await supprimerSansGarde(cx, 'InterventionRapport', [signe.rapport.id, libre.rapport.id]);
          await verifierCas(cx, casEnvoi(false), `${quoi} : client du lien gelé`);
          await cx.query('DELETE FROM "GelConservation" WHERE "clientId" = $1', [client.id]);
          await verifierCas(cx, casEnvoi(true), `${quoi} : gel levé`);
        });
      });
    }

    // Réponse de Claude Code du 19-12-2026 : « Une facture rattachée en brouillon ou annulée à un client gelé gèle la chaîne
    // (factures_rattachees_chaine_intervention rend tous les statuts) ». Le chantier est passé à un autre client : seule la
    // facture relie la chaîne au client gelé. Sans gel de ce client (et sous le gel d'un client sans lien), les comptes rendus de
    // 2027 sont échus en 2100 (le brouillon n'est pas une pièce émise ; la facture annulée et son avoir, émis cette année, ne
    // reportent l'échéance que de dix ans) ; avec, rien.
    // La chaîne au brouillon n'est pas close : ses entrées ne sont pas éprouvées ici. Lecture écartée : les seules factures émises
    // ou réglées lues par le gel (le brouillon ou la facture annulée d'un client en litige laisseraient purger la chaîne).
    for (const [quoi, cle, statut] of [['restée en brouillon', 'factureBrouillon', 'BROUILLON'], ['annulée par son avoir total', 'factureAnnulee', 'ANNULEE']]) {
      test(`lien du gel d’une chaîne : client d’une facture rattachée ${quoi} (chantier passé depuis à un autre client)`, async () => {
        const { client, x, signe, libre, facture } = J.liens[cle];
        const { rows: [relue] } = await b.sql.query('SELECT "statut"::text AS statut, "clientId" FROM "Facture" WHERE "id" = $1', [facture.id]);
        assert.deepEqual([relue.statut, relue.clientId], [statut, client.id], 'témoin : statut et client de la facture');
        const cas = (attendu) => [
          ['chaine_intervention_gelee', Q.chaineGelee, [x.id], !attendu],
          ['compte rendu signé, en 2100', Q.rapport, [signe.rapport.id, EN_2100], attendu],
          ['compte rendu non signé, en 2100', Q.rapport, [libre.rapport.id, EN_2100], attendu],
          ['journal_saisie_gelee de l’intervention', Q.saisieGelee, geleArgs({ intervention: x.id }), !attendu],
          ['envoi_document_gele du compte rendu', Q.envoiGele, [null, null, null, x.id, null], !attendu],
          ...(statut === 'ANNULEE' ? [['entrée INTERVENTION de la chaîne close, en 2100', Q.saisie, saisieArgs('INTERVENTION', 'CREATION', { intervention: x.id }, CREE_2027, EN_2100), attendu]] : []),
        ];
        await enTransaction(async (cx) => {
          await gelerSql(cx, J.sansLien);
          await verifierCas(cx, cas(true), `${quoi} : gel d’un client sans lien`);
          await gelerSql(cx, client);
          await verifierCas(cx, cas(false), `${quoi} : client de la facture gelé`);
        });
      });
    }

    // N8 du contrôle : « le client retenu est le client courant ; après un changement de client d'une affaire, l'ancien client n'en
    // couvre plus les données ». Le chantier du lien de la facture a changé de client : son client suivant gèle la chaîne (lien du
    // chantier) ; l'ancien client ne la gèle plus que par sa facture émise (lien des factures). Sans la facture (même chantier, client
    // changé), l'ancien client ne gèle plus rien : entrée CHANTIER et envoi du rapport du chantier suivent le client courant.
    // Lectures écartées : le client d'origine du chantier gardé (journal CHANGEMENT_CLIENT relu) ; le nouveau client ignoré.
    test('N8 : le client retenu est le client courant ; après un changement de client du chantier, l’ancien client ne gèle plus le chantier, le nouveau le gèle', async () => {
      const { client: ancien, suivant, chantier } = J.liens.facture;
      const cas = (gele, quoi) => [
        [`${quoi} : journal_saisie_gelee du chantier`, Q.saisieGelee, geleArgs({ chantier: chantier.id }), gele],
        [`${quoi} : entrée CHANTIER, en 2040`, Q.saisie, saisieArgs('CHANTIER', 'CHANGEMENT_STATUT', { chantier: chantier.id }, CREE_2027, EN_2040), !gele],
        [`${quoi} : envoi_document_gele du rapport`, Q.envoiGele, [null, null, null, null, chantier.id], gele],
      ];
      await enTransaction(async (cx) => {
        await gelerSql(cx, ancien);
        await verifierCas(cx, cas(false, 'ancien client gelé'), 'ancien client du chantier');
      });
      await enTransaction(async (cx) => {
        await gelerSql(cx, suivant);
        await verifierCas(cx, cas(true, 'client courant gelé'), 'client courant du chantier');
      });
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Tableau du point 8 : un test par ligne
    // ------------------------------------------------------------------------------------------------------------------

    // Ligne « Journal des chantiers, entrée qui porte une intervention (interventionId non nul : INTERVENTION,
    // INTERVENTION_RAPPORT, INTERVENTION_SIGNATURE, coûts d'intervention) » → chaine_intervention_gelee. Intervention du client K3,
    // créée aujourd'hui, sans pièce : chaque entrée de 2027 est échue en 2100 (règle 1, règle 2 ou dix ans). Lecture écartée : une
    // cible de la liste qui ne lirait pas le gel.
    test('point 8, entrées qui portent une intervention (INTERVENTION, INTERVENTION_RAPPORT, INTERVENTION_SIGNATURE, coûts d’heures et d’achats) : gelées avec la chaîne', async () => {
      const x = J.K3.x.id;
      const cas = (attendu) => [
        ['INTERVENTION', 'CREATION'], ['INTERVENTION', 'CHANGEMENT_STATUT'], ['INTERVENTION_RAPPORT', 'CREATION'], ['INTERVENTION_SIGNATURE', 'CREATION'],
        ['COUT_INTERVENTION_HEURE', 'CREATION'], ['COUT_INTERVENTION_ACHAT', 'ARCHIVAGE'],
      ].map(([cible, action]) => [`${cible} ${action}`, Q.saisie, saisieArgs(cible, action, { cibleId: randomUUID(), intervention: x }, CREE_2027, EN_2100), attendu]);
      await enTransaction(async (cx) => {
        await gelerSql(cx, J.K4.client);
        await verifierCas(cx, cas(true), 'client de l’intervention non gelé');
        await gelerSql(cx, J.K3.client);
        await verifierCas(cx, cas(false), 'client de l’intervention gelé');
      });
    });

    // Ligne « Journal des chantiers, autre entrée » → « client de la première référence non nulle : clientId, chantier, contrat de
    // maintenance, contrat récurrent, devis (toutes vérifiées : gelée si l'une l'est) ». Une entrée par référence, de 2027, échue en
    // 2040 (dix ans ; cinq ans pour la désactivation d'une fiche client) ; le rattachement d'un contrat récurrent d'un contrat sans
    // visite (libre, B3). Lectures écartées pour chaque référence : la référence ignorée, ou lue dans la mauvaise table (le contrat de
    // maintenance cherché parmi les contrats récurrents, par exemple) ; la seule première référence lue (COALESCE), quand deux sont
    // passées et que seule la seconde est gelée.
    test('point 8, autres entrées du journal des chantiers : gelées par le client de leur référence (fiche client, chantier, heures et achats, contrat de maintenance, contrat récurrent, devis), toutes les références vérifiées', async () => {
      const k = J.K3;
      const entrees = [
        ['CLIENT DESACTIVATION', 'CLIENT', 'DESACTIVATION', { client: k.client.id }],
        ['CLIENT MODIFICATION_IDENTITE_FISCALE', 'CLIENT', 'MODIFICATION_IDENTITE_FISCALE', { client: k.client.id }],
        ['CHANTIER CHANGEMENT_STATUT', 'CHANTIER', 'CHANGEMENT_STATUT', { chantier: k.chantier.id }],
        ['HEURE CREATION (chantier)', 'HEURE', 'CREATION', { cibleId: randomUUID(), chantier: k.chantier.id }],
        ['ACHAT CORRECTION (chantier)', 'ACHAT', 'CORRECTION', { cibleId: randomUUID(), chantier: k.chantier.id }],
        ['CONTRAT MODIFICATION', 'CONTRAT', 'MODIFICATION', { contrat: k.contrat.id }],
        ['CONTRAT RATTACHEMENT_CONTRAT_RECURRENT (contrat libre)', 'CONTRAT', 'RATTACHEMENT_CONTRAT_RECURRENT', { contrat: k.contrat.id }],
        ['CONTRAT_RECURRENT MODIFICATION', 'CONTRAT_RECURRENT', 'MODIFICATION', { recurrent: k.recurrent.id }],
        ['DEVIS CHANGEMENT_STATUT', 'DEVIS', 'CHANGEMENT_STATUT', { devis: k.devis.id }],
      ];
      const cas = (attendu) => entrees.map(([quoi, cible, action, refs]) => [quoi, Q.saisie, saisieArgs(cible, action, refs, CREE_2027, EN_2040), attendu]);
      const geles = (attendu) => entrees.map(([quoi, , , refs]) => [`journal_saisie_gelee, ${quoi}`, Q.saisieGelee, geleArgs(refs), attendu]);
      const autre = J.K4;
      const plusieurs = [
        ['chantier non gelé, puis devis gelé', { chantier: autre.chantier.id, devis: k.devis.id }],
        ['fiche client non gelée, puis contrat récurrent gelé', { client: autre.client.id, recurrent: k.recurrent.id }],
        ['contrat de maintenance non gelé, puis chantier gelé', { contrat: autre.contrat.id, chantier: k.chantier.id }],
        ['intervention non gelée, puis fiche client gelée', { intervention: autre.x.id, client: k.client.id }],
      ];
      await enTransaction(async (cx) => {
        await gelerSql(cx, J.sansLien);
        await verifierCas(cx, [...cas(true), ...geles(false)], 'client des références non gelé');
        await gelerSql(cx, k.client);
        await verifierCas(cx, [
          ...cas(false), ...geles(true),
          ...plusieurs.map(([quoi, refs]) => [`plusieurs références : ${quoi}`, Q.saisieGelee, geleArgs(refs), true]),
          ['références d’un client non gelé', Q.saisieGelee, geleArgs({ chantier: autre.chantier.id, contrat: autre.contrat.id, recurrent: autre.recurrent.id, client: autre.client.id, devis: autre.devis.id, intervention: autre.x.id }), false],
          ['aucune référence', Q.saisieGelee, geleArgs({}), false],
          ['références inconnues', Q.saisieGelee, geleArgs({ chantier: randomUUID(), contrat: randomUUID(), recurrent: randomUUID(), client: randomUUID(), devis: randomUUID(), intervention: randomUUID() }), false],
        ], 'client des références gelé');
      });
    });

    // Ligne « Journal des factures » → client de la facture. Entrée de 2027 d'une facture du client K3, échue en 2040 (dix ans).
    // Lecture écartée : le journal des factures oublié par le gel ; le client de la facture d'un autre client.
    test('point 8, journal des factures : gelé par le client de la facture', async () => {
      const cas = (gele) => [
        ['facture du client gelé', Q.facture, [J.K3.facture.id, 'CREATION', CREE_2027, EN_2040], !gele],
        ['facture d’un autre client', Q.facture, [J.K4.facture.id, 'CREATION', CREE_2027, EN_2040], true],
      ];
      await enTransaction(async (cx) => {
        await gelerSql(cx, J.sansLien);
        await verifierCas(cx, cas(false), 'sans gel du client de la facture');
        await gelerSql(cx, J.K3.client);
        await verifierCas(cx, cas(true), 'client de la facture gelé');
      });
    });

    // Lignes « Envoi d'une facture, d'un devis, d'un contrat de maintenance » → client du document, et « Envoi d'un rapport de
    // chantier » → client du chantier (sans compte rendu sur ses interventions). Envois de 2027, échus en 2040 (dix ans). L'envoi
    // d'un compte rendu (chaîne) est éprouvé par les liens, plus haut. Lecture écartée : un document oublié, ou lu par la colonne
    // d'un autre.
    test('point 8, envois d’une facture, d’un devis, d’un contrat de maintenance et d’un rapport de chantier : gelés par le client du document', async () => {
      const documents = (k) => [['facture', { facture: k.facture.id }], ['devis', { devis: k.devis.id }], ['contrat de maintenance', { contrat: k.contrat.id }], ['rapport de chantier', { chantier: k.chantier.id }]];
      const cas = (k, gele, quoi) => documents(k).flatMap(([document, refs]) => [
        [`${quoi}, envoi ${document}, en 2040`, Q.envoi, envoiArgs(refs, `${CREE_2027}+00`, EN_2040), !gele],
        [`${quoi}, envoi_document_gele ${document}`, Q.envoiGele, [refs.facture ?? null, refs.devis ?? null, refs.contrat ?? null, null, refs.chantier ?? null], gele],
      ]);
      await enTransaction(async (cx) => {
        await gelerSql(cx, J.sansLien);
        await verifierCas(cx, cas(J.K3, false, 'client non gelé'), 'sans gel du client des documents');
        await gelerSql(cx, J.K3.client);
        await verifierCas(cx, [...cas(J.K3, true, 'client gelé'), ...cas(J.K4, false, 'autre client')], 'client des documents gelé');
      });
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Gardes en base et purge, à l'horloge réelle
    // ------------------------------------------------------------------------------------------------------------------

    // Point 8 : « une donnée gelée n'est ni purgée ni supprimable » (test du gel dans les fonctions *_echue, communes au déclencheur
    // et à la purge) ; nouveau message du compte rendu ; « À la levée, les données échues redeviennent supprimables, sans délai
    // ajouté ». Jeu de l'année − 12 du client KF, échu (dix ans et cinq ans) ; tout dans une transaction annulée :
    // 1. sous le gel, chaque compte rendu (signé ou non) refusé au nouveau message ; gel retiré, chacun se supprime (sa signature avec
    //    lui) ;
    // 2. gel reposé : chaque entrée du journal des chantiers, l'entrée du journal des factures et chaque envoi refusés, au message
    //    exact ; les comptes rendus déjà partis, aucun de ces refus ne tient à un compte rendu restant (entrée d'un compte rendu,
    //    envoi d'un compte rendu ou d'un rapport de chantier) : seul le gel les retient ; gel retiré, chacun se supprime.
    // Lectures écartées : une table que le gel ne protège pas ; le message d'avant le lot pour le compte rendu ; un délai ajouté à la
    // levée (la suppression admise dans la même transaction que la levée).
    test('gardes : sous le gel, aucune donnée échue du client ne se supprime (compte rendu signé ou non, entrées du journal des chantiers, journal des factures, envois), au message exact ; gel levé, chacune se supprime aussitôt', async () => {
      const k = J.KF;
      await enTransaction(async (cx) => {
        await gelerSql(cx, k.client);
        for (const rapport of k.InterventionRapport) await suppressionRefusee(cx, 'InterventionRapport', rapport, MSG.rapportSuppression, 'compte rendu gelé');
        assert.equal((await cx.query('DELETE FROM "GelConservation" WHERE "clientId" = $1', [k.client.id])).rowCount, 1);
        for (const rapport of k.InterventionRapport) await suppressionAdmise(cx, 'InterventionRapport', rapport, 'compte rendu, gel levé');
        assert.deepEqual((await cx.query('SELECT "id" FROM "InterventionSignature" WHERE "id" = $1', [k.signe.signature.id])).rows, [], 'signature partie avec son compte rendu');

        await gelerSql(cx, k.client);
        for (const entree of k.JournalSaisieChantier) await suppressionRefusee(cx, 'JournalSaisieChantier', entree, MSG.saisieSuppression, `entrée ${entree.cible} ${entree.action}`);
        for (const entree of k.JournalFacture) await suppressionRefusee(cx, 'JournalFacture', entree, MSG.factureSuppression, 'entrée du journal des factures');
        for (const e of k.EnvoiDocument) await suppressionRefusee(cx, 'EnvoiDocument', e, MSG.envoiSuppression, `envoi ${e.objet}`);
        assert.equal((await cx.query('DELETE FROM "GelConservation" WHERE "clientId" = $1', [k.client.id])).rowCount, 1);
        for (const entree of k.JournalSaisieChantier) await suppressionAdmise(cx, 'JournalSaisieChantier', entree, `entrée ${entree.cible} ${entree.action}, gel levé`);
        for (const entree of k.JournalFacture) await suppressionAdmise(cx, 'JournalFacture', entree, 'journal des factures, gel levé');
        for (const e of k.EnvoiDocument) await suppressionAdmise(cx, 'EnvoiDocument', e, `envoi ${e.objet}, gel levé`);
      });
      // Rien n'a changé hors de la transaction annulée.
      for (const table of ['InterventionRapport', 'InterventionSignature', 'JournalSaisieChantier', 'JournalFacture', 'EnvoiDocument']) await verifierPresence(table, k[table], [], 'après la transaction annulée');
    });

    // Point 8 (« une donnée gelée n'est ni purgée ni supprimable » ; « Le bloc d'une chaîne close reste entier ») et point 9
    // (« purge lancée après la levée ») ; « À la levée, les données échues redeviennent supprimables, sans délai ajouté » ; réponse
    // de Claude Code du 19-12-2026 : la purge est attendue avant la réponse (vérifiée dès la réponse reçue, sans attente). Gel posé
    // par la route sur KF ; une purge garde tout le jeu de KF et tout le bloc dont seule la suite porte un chantier de KF (l'initiale
    // comprise), et supprime le jeu du témoin KT et son bloc ; la levée par la route purge aussitôt KF et son bloc ; une seconde purge
    // ne trouve plus rien ; le gel n'est jamais purgé. Lectures écartées : la purge qui ignorerait le gel (une seule table suffit) ; le
    // bloc coupé (l'initiale purgée, la suite gardée) ; une levée sans purge (rejouée le lendemain), ou une purge lancée sans être
    // attendue (données encore présentes à la réponse) ; un délai ajouté à la levée.
    test('purge : rien du client gelé ni du bloc de sa chaîne n’est purgé, le témoin l’est ; la levée par la route purge aussitôt les données échues du client et du bloc', async () => {
      const tables = ['InterventionRapport', 'InterventionSignature', 'JournalSaisieChantier', 'JournalFacture', 'EnvoiDocument'];
      const jeu = (...parties) => Object.fromEntries(tables.map((t) => [t, parties.flatMap((p) => p[t])]));
      const geles = jeu(J.KF, J.blocGele);
      const temoins = jeu(J.KT, J.blocTemoin);
      for (const table of tables) await verifierPresence(table, [...geles[table], ...temoins[table]], [], 'témoin : jeu présent avant la purge');
      const pose = await b.ok(poser({ clientId: J.KF.client.id, motif: 'TEST litige en cours sur le client ancien' }), 201);
      try {
        const supprimees = await conservation.purgerDonneesEchues();
        for (const table of tables) await verifierPresence(table, geles[table], temoins[table], 'purge sous le gel');
        assert.deepEqual(
          [supprimees.InterventionRapport, supprimees.JournalSaisieChantier, supprimees.JournalFacture, supprimees.EnvoiDocument],
          [temoins.InterventionRapport.length, temoins.JournalSaisieChantier.length, temoins.JournalFacture.length, temoins.EnvoiDocument.length],
          `nombres supprimés : ${JSON.stringify(supprimees)}`,
        );
        // Témoin : nombres écrits en dur (jeu ancien : 2 comptes rendus, 9 entrées, 1 entrée de facture, 5 envois ; bloc : 2, 5, 0, 2).
        assert.deepEqual([temoins.InterventionRapport.length, temoins.JournalSaisieChantier.length, temoins.JournalFacture.length, temoins.EnvoiDocument.length], [4, 14, 1, 7]);
        assert.equal((await gelsEnBase()).length, 1, 'le gel n’est pas purgé');
      } finally {
        const levee = await lever(pose.gel.id);
        assert.deepEqual([levee.status, levee.body], [200, { id: pose.gel.id }], JSON.stringify(levee.body));
      }
      // Purge attendue avant la réponse : tout est déjà supprimé quand la levée répond.
      for (const table of tables) await verifierPresence(table, [], geles[table], 'dès la réponse de la levée');
      assert.deepEqual(await gelsEnBase(), []);
      const seconde = await conservation.purgerDonneesEchues();
      assert.deepEqual([seconde.InterventionRapport, seconde.JournalSaisieChantier, seconde.JournalFacture, seconde.EnvoiDocument], [0, 0, 0, 0], 'une seconde purge ne supprime rien');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Routes
    // ------------------------------------------------------------------------------------------------------------------

    // Point 9 et « Interfaces fixées » : POST → 201 { gel } ; GET → 200 { gels: [{ id, clientId, clientNom, motif, poseLe, poseParNom }] },
    // plus récent d'abord ; DELETE → 200 { id } ; journal (B5) : REGLAGES, GEL_CONSERVATION, CREATION (apres { clientId, motif }) et
    // LEVEE (avant { clientId, motif, poseLe }), cibleId = client, cibleLibelle = raison sociale, reserveSuperAdmin ; point 7 : la
    // ligne n'existe que tant que le gel est actif (lever supprime la ligne) ; lever puis reposer. Lectures écartées : un gel gardé
    // en base après la levée (statut « levé ») ; une entrée de journal sans motif, ou visible du simple administrateur ; une liste
    // dans l'ordre de pose ; des champs en trop dans la liste (auteur, identifiant du compte).
    test('le super administrateur pose un gel (201), le lit dans la liste (plus récent d’abord), le lève (200) puis en repose un autre : ligne en base tant que le gel est actif, entrées GEL_CONSERVATION CREATION et LEVEE réservées au super administrateur', async () => {
      const c1 = await nouveauClient('route nominale 1');
      const c2 = await nouveauClient('route nominale 2');
      assert.deepEqual(await b.ok(lister()), { gels: [] }, 'aucun gel actif');
      const avant = (await entreesGel()).length;
      const motif1 = 'TEST Litige sur la facture de mars : mise en demeure reçue';
      const r1 = await poser({ clientId: c1.id, motif: motif1 });
      assert.equal(r1.status, 201, JSON.stringify(r1.body));
      assert.deepEqual(Object.keys(r1.body), ['gel']);
      assert.equal(r1.body.gel.clientId, c1.id);
      assert.equal(r1.body.gel.motif, motif1);
      const [ligne1] = await gelsEnBase();
      assert.deepEqual({ ...ligne1, poseLe: undefined }, { id: r1.body.gel.id, clientId: c1.id, motif: motif1, poseParId: b.secours.id, poseParNom: b.secours.name, poseLe: undefined });
      const r2 = await b.ok(poser({ clientId: c2.id, motif: 'TEST Contestation des travaux' }), 201);
      const liste = await b.ok(lister());
      assert.deepEqual(Object.keys(liste), ['gels']);
      assert.deepEqual(liste.gels.map((g) => g.id), [r2.gel.id, r1.body.gel.id], 'plus récent d’abord');
      for (const g of liste.gels) assert.deepEqual(Object.keys(g).sort(), ['clientId', 'clientNom', 'id', 'motif', 'poseLe', 'poseParNom'], 'champs de la liste');
      const premier = liste.gels[1];
      assert.deepEqual({ ...premier, poseLe: undefined }, { id: r1.body.gel.id, clientId: c1.id, clientNom: c1.raisonSociale, motif: motif1, poseLe: undefined, poseParNom: b.secours.name });
      const { rows: [{ pose }] } = await b.sql.query('SELECT to_char("poseLe", \'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"\') AS pose FROM "GelConservation" WHERE "id" = $1', [premier.id]);
      assert.equal(premier.poseLe, pose, 'poseLe : instant ISO de la base');
      assert.ok(Math.abs(Date.parse(pose) - Date.now()) < 120_000, `posé à l’instant de la demande : ${pose}`);

      let entrees = (await entreesGel()).slice(avant);
      assert.equal(entrees.length, 2, 'une entrée par pose');
      const champs = (e) => ({ domaine: e.domaine, type: e.type, action: e.action, cibleId: e.cibleId, cibleLibelle: e.cibleLibelle, avant: e.avant, apres: e.apres, auteurId: e.auteurId, reserveSuperAdmin: e.reserveSuperAdmin });
      assert.deepEqual(champs(entrees[0]), {
        domaine: 'REGLAGES', type: 'GEL_CONSERVATION', action: 'CREATION', cibleId: c1.id, cibleLibelle: c1.raisonSociale,
        avant: null, apres: { clientId: c1.id, motif: motif1 }, auteurId: b.secours.id, reserveSuperAdmin: true,
      });
      assert.ok(entrees[0].auteurNom.trim(), 'auteur nommé');

      // Levée : 200 { id }, ligne supprimée, entrée LEVEE (avant : client, motif, date de pose).
      const levee = await lever(r1.body.gel.id);
      assert.deepEqual([levee.status, levee.body], [200, { id: r1.body.gel.id }]);
      assert.deepEqual((await gelsEnBase()).map((g) => g.id), [r2.gel.id], 'la ligne levée n’existe plus');
      entrees = (await entreesGel()).slice(avant);
      assert.equal(entrees.length, 3);
      assert.deepEqual(champs(entrees[2]), {
        domaine: 'REGLAGES', type: 'GEL_CONSERVATION', action: 'LEVEE', cibleId: c1.id, cibleLibelle: c1.raisonSociale,
        avant: { clientId: c1.id, motif: motif1, poseLe: pose }, apres: null, auteurId: b.secours.id, reserveSuperAdmin: true,
      });
      // Lever puis reposer, avec un autre motif.
      const repose = await b.ok(poser({ clientId: c1.id, motif: 'TEST Nouveau motif après la levée' }), 201);
      assert.deepEqual((await b.ok(lister())).gels.map((g) => [g.clientId, g.motif]), [[c1.id, 'TEST Nouveau motif après la levée'], [c2.id, 'TEST Contestation des travaux']]);
      for (const id of [repose.gel.id, r2.gel.id]) await b.ok(lever(id));
      assert.deepEqual(await b.ok(lister()), { gels: [] });
    });

    // Point 9 et « Interfaces fixées » : 400 « Choisissez un client. » (clientId absent ou non texte) ; 400 « Le motif du gel est
    // obligatoire, de 1 à 500 caractères. » (après trim) ; 404 « Client introuvable. » ; 409 « Ce client est déjà gelé. » ; DELETE :
    // 404 « Gel introuvable ou déjà levé. » (inconnu, ou levé deux fois). Chaque refus sans écriture (empreinte de toute la base). Bornes
    // admises : un caractère, 500 « é » (caractères, et non octets), 500 « 𝄞 » (points de code, et non unités UTF-16 : réponse de
    // Claude Code du 19-12-2026, « longueur en points de code »), 500 caractères entourés d'espaces (trim). Lectures écartées : un
    // motif blanc admis ; 501 caractères admis ; le trim oublié (500 caractères et deux espaces refusés) ; une longueur en octets
    // (500 « é » refusés) ; une longueur en unités UTF-16, String.length (500 « 𝄞 » refusés) ; un identifiant de client numérique admis ; une double levée qui répondrait 200 ou écrirait une seconde
    // entrée LEVEE. Réponses de Claude Code du 19-12-2026 : client vide après trim refusé comme absent ; ordre des refus (client,
    // motif, 404, 409 : un corps faux sur les deux points dit « Choisissez un client. », un motif faux sur un client inconnu ou
    // déjà gelé dit le motif) ; motif enregistré après trim, en base, dans la réponse et au journal (lecture écartée : les espaces
    // gardés, le motif ne se relisant plus tel que saisi au journal).
    test('refus de la pose et de la levée, aux messages exacts et dans l’ordre fixé, sans écriture : client absent, vide ou non texte, motif absent, vide, blanc, non texte ou de 501 caractères, client inconnu, client déjà gelé, gel inconnu ou déjà levé ; bornes du motif admises, motif enregistré sans ses espaces', async () => {
      const client = await nouveauClient('refus');
      const motif = 'TEST motif valide';
      for (const [quoi, corps] of [
        ['client absent', { motif }], ['client nul', { clientId: null, motif }], ['client vide', { clientId: '', motif }], ['client blanc', { clientId: '   ', motif }],
        ['client nombre', { clientId: 42, motif }], ['client booléen', { clientId: true, motif }],
        ['client tableau', { clientId: [client.id], motif }], ['client objet', { clientId: { id: client.id }, motif }],
        ['client et motif absents', {}], ['client blanc et motif de 501 caractères', { clientId: ' ', motif: 'a'.repeat(501) }],
      ]) {
        await b.refuse(() => poser(corps), 400, MSG.choisir, quoi);
      }
      for (const [quoi, valeur] of [
        ['motif absent', undefined], ['motif nul', null], ['motif vide', ''], ['motif blanc', '   '], ['motif de blancs et retours', ' \n\t '],
        ['motif nombre', 42], ['motif tableau', ['TEST']], ['501 caractères', 'a'.repeat(501)], ['501 « é »', 'é'.repeat(501)],
        ['501 « 𝄞 » (hors du plan multilingue de base)', '𝄞'.repeat(501)],
      ]) {
        await b.refuse(() => poser({ clientId: client.id, ...(valeur === undefined ? {} : { motif: valeur }) }), 400, MSG.motif, quoi);
      }
      await b.refuse(() => poser({ clientId: randomUUID(), motif: '   ' }), 400, MSG.motif, 'client inconnu et motif blanc : le motif d’abord');
      await b.refuse(() => poser({ clientId: randomUUID(), motif }), 404, MSG.clientIntrouvable, 'client inconnu');
      const avant = (await entreesGel()).length;
      for (const [quoi, valeur, enregistre] of [['un caractère', 'x', 'x'], ['500 « é »', 'é'.repeat(500), 'é'.repeat(500)], ['500 « 𝄞 », deux unités UTF-16 chacun', '𝄞'.repeat(500), '𝄞'.repeat(500)], ['500 caractères entourés d’espaces', `  ${'b'.repeat(500)}  `, 'b'.repeat(500)], ['motif entouré de blancs et retours', '\n  TEST motif à rogner \t', 'TEST motif à rogner']]) {
        const pose = await poser({ clientId: client.id, motif: valeur });
        assert.equal(pose.status, 201, `${quoi} : ${JSON.stringify(pose.body)}`);
        assert.equal(pose.body.gel.motif, enregistre, `${quoi} : motif rendu`);
        assert.deepEqual((await gelsEnBase()).map((g) => g.motif), [enregistre], `${quoi} : motif en base`);
        assert.deepEqual((await entreesGel()).at(-1).apres, { clientId: client.id, motif: enregistre }, `${quoi} : motif au journal`);
        if (quoi === 'un caractère') {
          await b.refuse(() => poser({ clientId: client.id, motif: 'TEST second gel' }), 409, MSG.dejaGele, 'client déjà gelé');
          await b.refuse(() => poser({ clientId: client.id, motif: '' }), 400, MSG.motif, 'client déjà gelé et motif vide : le motif d’abord');
        }
        await b.ok(lever(pose.body.gel.id));
        await b.refuse(() => lever(pose.body.gel.id), 404, MSG.gelIntrouvable, `${quoi} : gel déjà levé`);
      }
      assert.deepEqual((await entreesGel()).slice(avant).map((e) => e.action), ['CREATION', 'LEVEE', 'CREATION', 'LEVEE', 'CREATION', 'LEVEE', 'CREATION', 'LEVEE', 'CREATION', 'LEVEE'], 'une entrée par pose et par levée admises, aucune pour un refus');
      await b.refuse(() => lever(randomUUID()), 404, MSG.gelIntrouvable, 'gel inconnu');
      assert.deepEqual(await gelsEnBase(), []);
    });

    // Réponse de Claude Code du 19-12-2026 : « poseParNom : nom du compte, après trim (à défaut son identifiant) ». Deux super
    // administrateurs écrits en base pour l'occasion : l'un au nom entouré d'espaces, l'autre au nom blanc. Lectures écartées : le
    // nom gardé avec ses espaces ; un nom vide affiché « Posé le … par » ; le nom du compte de secours pris à la place de l'auteur.
    test('poseParNom : nom de l’auteur sans ses espaces, ou son identifiant si son nom est blanc ; en base et dans la liste', async () => {
      const client = await nouveauClient('auteur du gel');
      for (const [quoi, nom, attendu] of [['nom entouré d’espaces', '  TEST Jeanne Gel  ', 'TEST Jeanne Gel'], ['nom blanc', '   ', null]]) {
        const compte = await b.prisma.user.create({ data: { email: `gel.auteur.${b.suffixe()}@iris.test`, name: nom, role: 'SUPERADMIN' }, select: { id: true } });
        const auth = b.entete(b.jwt.sign({ id: compte.id }, process.env.JWT_SECRET));
        const pose = await b.ok(poser({ clientId: client.id, motif: `TEST ${quoi}` }, auth), 201);
        const nomAttendu = attendu ?? compte.id;
        assert.equal(pose.gel.poseParNom, nomAttendu, `${quoi} : réponse`);
        assert.deepEqual((await gelsEnBase()).map((g) => [g.poseParId, g.poseParNom]), [[compte.id, nomAttendu]], `${quoi} : en base`);
        assert.deepEqual((await b.ok(lister(auth))).gels.map((g) => g.poseParNom), [nomAttendu], `${quoi} : liste`);
        await b.ok(lever(pose.gel.id, auth));
      }
      assert.deepEqual(await gelsEnBase(), []);
    });

    // B7 du contrôle : « un client désactivé est accepté » (le litige survit à la désactivation de la fiche). Lecture écartée : la
    // pose refusée (404) pour un client désactivé, comme la fiche l'est au technicien.
    test('un client désactivé se gèle (B7) : 201, puis levée', async () => {
      const client = await nouveauClient('désactivé');
      await b.ok(b.appeler('delete', `/clients/${client.id}`));
      assert.equal((await b.sql.query('SELECT "actif" FROM "Client" WHERE "id" = $1', [client.id])).rows[0].actif, false, 'témoin : client désactivé');
      const pose = await b.ok(poser({ clientId: client.id, motif: 'TEST litige d’un ancien client' }), 201);
      assert.deepEqual((await b.ok(lister())).gels.map((g) => [g.clientId, g.clientNom]), [[client.id, client.raisonSociale]]);
      await b.ok(lever(pose.gel.id));
    });

    // Point 9 (« super administrateur seul ; 403 aux autres comptes, 401 « Session expirée ou invalide » à une clé d'intégration,
    // N1 ») et « Interfaces fixées » (requireAuth, requireSuperAdmin). Lectures écartées : une garde requireAdmin (l'administrateur ou
    // le directeur liraient ou poseraient un gel) ; une route ouverte aux clés d'intégration, ou sous /api/v1 ; un refus qui écrirait.
    test('droits : administrateur, administrateur aussi commercial, directeur, assistantes et autres types 403 sur la lecture, la pose et la levée ; sans session 401 ; clé d’intégration 401 « Session expirée ou invalide » ; aucune route sous /api/v1 ; rien d’écrit', async () => {
      const client = await nouveauClient('droits');
      const pose = await b.ok(poser({ clientId: client.id, motif: 'TEST gel des droits' }), 201);
      try {
        for (const code of [...ADMINISTRATION.filter((c) => c !== 'SA'), ...ASSISTANTES, ...AUTRES_TYPES]) {
          await b.refuse(() => lister(b.par(code)), 403, MSG.superAdmin, `${code} : lecture`);
          await b.refuse(() => poser({ clientId: J.K4.client.id, motif: 'TEST pose refusée' }, b.par(code)), 403, MSG.superAdmin, `${code} : pose`);
          await b.refuse(() => lever(pose.gel.id, b.par(code)), 403, MSG.superAdmin, `${code} : levée`);
        }
        await b.refuse(() => lister(null), 401, REFUS.authentification, 'sans session : lecture');
        await b.refuse(() => poser({ clientId: J.K4.client.id, motif: 'TEST' }, null), 401, REFUS.authentification, 'sans session : pose');
        await b.refuse(() => lever(pose.gel.id, null), 401, REFUS.authentification, 'sans session : levée');
        const cle = await o.cleIntegration();
        const parCle = b.entete(cle.apiKey);
        await b.refuse(() => lister(parCle), 401, REFUS.session, 'clé : lecture');
        await b.refuse(() => poser({ clientId: J.K4.client.id, motif: 'TEST' }, parCle), 401, REFUS.session, 'clé : pose');
        await b.refuse(() => lever(pose.gel.id, parCle), 401, REFUS.session, 'clé : levée');
        await b.refuse(() => b.request(b.app).get(`/api/v1${ROUTE}`).set(parCle), 404, undefined, 'clé, /api/v1 : lecture');
        await b.refuse(() => b.request(b.app).post(`/api/v1${ROUTE}`).set(parCle).send({ clientId: J.K4.client.id, motif: 'TEST' }), 404, undefined, 'clé, /api/v1 : pose');
        await b.refuse(() => b.request(b.app).delete(`/api/v1${ROUTE}/${pose.gel.id}`).set(parCle), 404, undefined, 'clé, /api/v1 : levée');
        assert.deepEqual((await gelsEnBase()).map((g) => g.id), [pose.gel.id], 'gel toujours actif');
      } finally {
        await b.ok(lever(pose.gel.id));
      }
    });

    // B5 : « reserveSuperAdmin: true » ; tests attendus : « entrée GEL_CONSERVATION invisible pour l'administrateur et le directeur
    // dans GET /api/journal-administration ». Filtre par type et par cible, et export CSV. Lectures écartées : une entrée lisible du
    // simple administrateur ou du directeur (le motif d'un litige est réservé) ; un filtre « Type » qui refuserait le type (400).
    test('journal : les entrées GEL_CONSERVATION sont lues par le super administrateur, et jamais par l’administrateur, l’administrateur aussi commercial ni le directeur (liste, filtre par type et par cible, export)', async () => {
      const client = await nouveauClient('journal réservé');
      const pose = await b.ok(poser({ clientId: client.id, motif: 'TEST motif réservé au super administrateur' }), 201);
      await b.ok(lever(pose.gel.id));
      const lire = (code, query) => b.request(b.app).get('/api/journal-administration').query(query).set(b.par(code));
      const sa = await lire('SA', { type: 'GEL_CONSERVATION', cible: client.id });
      assert.equal(sa.status, 200, JSON.stringify(sa.body));
      assert.deepEqual(sa.body.entrees.map((e) => [e.type, e.action, e.cibleId, e.cibleLibelle]), [['GEL_CONSERVATION', 'LEVEE', client.id, client.raisonSociale], ['GEL_CONSERVATION', 'CREATION', client.id, client.raisonSociale]]);
      const exportSa = await b.request(b.app).get('/api/journal-administration/export.csv').query({ type: 'GEL_CONSERVATION' }).set(b.par('SA'));
      assert.equal(exportSa.status, 200);
      assert.ok(exportSa.text.includes('TEST motif réservé au super administrateur'), 'export du super administrateur : motif présent');
      for (const code of ['AD', 'AD-COM', 'DIR']) {
        for (const query of [{ type: 'GEL_CONSERVATION' }, { cible: client.id }, {}]) {
          const res = await lire(code, query);
          assert.equal(res.status, 200, `${code} ${JSON.stringify(query)} : ${JSON.stringify(res.body)}`);
          assert.deepEqual(res.body.entrees.filter((e) => e.type === 'GEL_CONSERVATION'), [], `${code} ${JSON.stringify(query)} : aucune entrée du gel`);
          if (query.type || query.cible) assert.equal(res.body.total, 0, `${code} ${JSON.stringify(query)} : total`);
        }
        const csv = await b.request(b.app).get('/api/journal-administration/export.csv').query({ type: 'GEL_CONSERVATION' }).set(b.par(code));
        assert.equal(csv.status, 200, code);
        assert.ok(!csv.text.includes('GEL_CONSERVATION') && !csv.text.includes('TEST motif réservé'), `${code} : export sans entrée du gel`);
      }
    });

    // Clé RESTRICT de l'auteur d'un gel vers son compte (cadrage, point 7) et décompte des données tracées de la suppression d'un
    // compte (#256, T2 d'api.test.mjs) : tant qu'un gel qu'il a posé est actif, la suppression du compte répond le refus lisible
    // des données tracées, sans écriture ; une fois le gel levé, le compte se supprime. Lecture écartée : le refus de course
    // « vient d'être rattaché à des données métier » (clé non comptée par le décompte, P2003 dans la transaction).
    test('un super administrateur auteur d’un gel actif ne se supprime pas (409 des données tracées, rien d’écrit) ; gel levé, il se supprime', async () => {
      const client = await nouveauClient('auteur supprimé');
      const compte = await b.prisma.user.create({ data: { email: `gel.supprime.${b.suffixe()}@iris.test`, name: 'TEST Auteur du gel', role: 'SUPERADMIN' }, select: { id: true } });
      const auth = b.entete(b.jwt.sign({ id: compte.id }, process.env.JWT_SECRET));
      const pose = await b.ok(poser({ clientId: client.id, motif: 'TEST gel de l’auteur supprimé' }, auth), 201);
      try {
        await b.refuse(() => b.request(b.app).delete(`/api/users/${compte.id}`).set(b.par('SA')), 409,
          'Ce compte est l’auteur de données tracées : le supprimer effacerait une preuve de traçabilité. Désactivez-le plutôt pour lui retirer l’accès.',
          'suppression de l’auteur d’un gel actif');
      } finally {
        await b.ok(lever(pose.gel.id));
      }
      assert.deepEqual(await b.ok(b.request(b.app).delete(`/api/users/${compte.id}`).set(b.par('SA'))), { success: true });
      assert.equal(await b.prisma.user.count({ where: { id: compte.id } }), 0, 'compte supprimé une fois le gel levé');
    });

    // Point 9 : « 409 si le client est déjà gelé » et « 404 si inconnu ou déjà levé », y compris quand deux demandes arrivent
    // ensemble (contrainte unique en base, levée sous verrou). Lectures écartées : un 500 au second appel simultané ; deux entrées
    // CREATION pour un seul gel ; deux entrées LEVEE pour une seule levée.
    test('deux poses simultanées du même client : 201 et 409, un seul gel et une seule entrée ; deux levées simultanées : 200 et 404, une seule entrée LEVEE', async () => {
      const client = await nouveauClient('simultané');
      const avant = (await entreesGel()).length;
      const poses = await Promise.all([poser({ clientId: client.id, motif: 'TEST pose A' }), poser({ clientId: client.id, motif: 'TEST pose B' })]);
      assert.deepEqual(poses.map((r) => r.status).sort(), [201, 409], JSON.stringify(poses.map((r) => r.body)));
      assert.equal(poses.find((r) => r.status === 409).body.error, MSG.dejaGele);
      const gels = (await gelsEnBase()).filter((g) => g.clientId === client.id);
      assert.equal(gels.length, 1);
      assert.deepEqual((await entreesGel()).slice(avant).map((e) => [e.action, e.cibleId]), [['CREATION', client.id]]);
      const levees = await Promise.all([lever(gels[0].id), lever(gels[0].id)]);
      assert.deepEqual(levees.map((r) => r.status).sort(), [200, 404], JSON.stringify(levees.map((r) => r.body)));
      assert.equal(levees.find((r) => r.status === 404).body.error, MSG.gelIntrouvable);
      assert.deepEqual((await entreesGel()).slice(avant).map((e) => e.action), ['CREATION', 'LEVEE']);
      assert.deepEqual(await gelsEnBase(), []);
    });

    // Point 7 (« lever le gel supprime la ligne, dans la même transaction que son entrée de journal ») et point 9 (« purge lancée après
    // la levée, 200 même si elle échoue ») ; messages des erreurs 500 (réponse de Claude Code du 19-12-2026). Pannes simulées par
    // un déclencheur, et, pour la lecture, par la table renommée le temps d'un appel. Lectures écartées : une pose ou une levée
    // enregistrée sans son entrée ; un 500 quand seule la purge échoue ; une levée annulée par l'échec de la purge ; le message
    // technique de la base rendu au navigateur.
    test('une purge en échec après la levée laisse la réponse 200, gel levé et journalisé ; une entrée de journal impossible annule la pose et la levée (500, rien de changé) ; messages des erreurs 500 de la lecture, de la pose et de la levée', async () => {
      const PANNE = 'test_gel_c_b_panne';
      await b.sql.query(`CREATE OR REPLACE FUNCTION ${PANNE}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'TEST panne de la table %', TG_TABLE_NAME; END $$`);
      const client = await nouveauClient('pannes');
      // Purge en panne.
      const pose = await b.ok(poser({ clientId: client.id, motif: 'TEST purge en panne' }), 201);
      const avant = (await entreesGel()).length;
      await b.sql.query(`CREATE TRIGGER ${PANNE} BEFORE DELETE ON "EnvoiDocument" FOR EACH STATEMENT EXECUTE FUNCTION ${PANNE}()`);
      try {
        const res = await lever(pose.gel.id);
        assert.deepEqual([res.status, res.body], [200, { id: pose.gel.id }], JSON.stringify(res.body));
      } finally {
        await b.sql.query(`DROP TRIGGER IF EXISTS ${PANNE} ON "EnvoiDocument"`);
      }
      assert.deepEqual(await gelsEnBase(), []);
      assert.deepEqual((await entreesGel()).slice(avant).map((e) => e.action), ['LEVEE']);
      // Journal en panne : la pose est annulée.
      await b.sql.query(`CREATE TRIGGER ${PANNE} BEFORE INSERT ON "JournalAdministration" FOR EACH ROW EXECUTE FUNCTION ${PANNE}()`);
      try {
        const res = await poser({ clientId: client.id, motif: 'TEST journal en panne' });
        assert.deepEqual([res.status, res.body], [500, { error: MSG.enregistrementImpossible }]);
      } finally {
        await b.sql.query(`DROP TRIGGER IF EXISTS ${PANNE} ON "JournalAdministration"`);
      }
      assert.deepEqual(await gelsEnBase(), [], 'pose annulée');
      // Journal en panne : la levée est annulée, le gel reste.
      const second = await b.ok(poser({ clientId: client.id, motif: 'TEST levée avec journal en panne' }), 201);
      const avantLevee = (await entreesGel()).length;
      await b.sql.query(`CREATE TRIGGER ${PANNE} BEFORE INSERT ON "JournalAdministration" FOR EACH ROW EXECUTE FUNCTION ${PANNE}()`);
      try {
        const res = await lever(second.gel.id);
        assert.deepEqual([res.status, res.body], [500, { error: MSG.leveeImpossible }]);
      } finally {
        await b.sql.query(`DROP TRIGGER IF EXISTS ${PANNE} ON "JournalAdministration"`);
      }
      assert.deepEqual((await gelsEnBase()).map((g) => g.id), [second.gel.id], 'levée annulée : le gel reste');
      assert.equal((await entreesGel()).length, avantLevee, 'aucune entrée LEVEE');
      await b.ok(lever(second.gel.id));
      await b.sql.query(`DROP FUNCTION IF EXISTS ${PANNE}()`);
      // Lecture en panne : table renommée le temps d'un appel.
      await b.sql.query('ALTER TABLE "GelConservation" RENAME TO "GelConservation_test_panne"');
      try {
        const res = await lister();
        assert.deepEqual([res.status, res.body], [500, { error: MSG.lectureImpossible }]);
      } finally {
        await b.sql.query('ALTER TABLE "GelConservation_test_panne" RENAME TO "GelConservation"');
      }
      assert.deepEqual(await b.ok(lister()), { gels: [] }, 'lecture rétablie');
    });
  });
}
