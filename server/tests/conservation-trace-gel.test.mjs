// Lot « trace d'un gel gardée cinq ans » (QN-964-1) : les entrées GEL_CONSERVATION du journal des paramètres et des droits (pose,
// motif, levée d'un gel en cas de litige) sont gardées la durée des données sans lien comptable, comptée depuis le 31-12 de leur
// année au fuseau de la société, et jamais supprimées tant que le client est gelé. Base PostgreSQL jetable propre au fichier,
// copiée du modèle migré.
//
// Sources appliquées :
// - réponse de Nelson du 21-12-2026 à 08:02:02 UTC à la question QN-964-1 (carte du 19-12-2026 à 22:40:22 UTC, « Combien de temps
//   garder la trace d'un gel (pose, motif, levée) dans le journal ? ») : « Cinq ans, gardée pendant le gel » ; conséquence affichée
//   de l'option : « trace gardée comme les données sans lien comptable (1 à 5 ans réglables), jamais purgée tant que le gel est
//   actif » (option B de l'avis de l'expert-comptable du 19-12-2026 sur #964 ; RGPD art. 5, 2) ;
// - cadrage du lot (Claude Code, 21-12-2026), périmètre 1 et 2 et « Interfaces fixées » : fonction
//   trace_gel_echue(client text, cree timestamp, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP) =
//   conservation_sans_lien_echue(cree, maintenant) AND NOT client_conservation_gele(client) ; fonction du déclencheur
//   proteger_journal_administration : contrôles existants inchangés au mot près, plus le refus de supprimer une entrée
//   GEL_CONSERVATION non échue, au message fixé mot pour mot ; purge purgerJournalAdministration (signature inchangée) qui ne
//   supprime une entrée GEL_CONSERVATION que si trace_gel_echue ; constante TYPE_JOURNAL_TRACE_GEL = 'GEL_CONSERVATION' ;
// - compléments du cadrage après le contrôle de cohérence : B1 et N4 (le déclencheur teste OLD."type" = 'GEL_CONSERVATION', sans
//   IN, sans make_interval(years =>) ; une entrée de gel plus jeune que la durée en jours reçoit le message existant, premier
//   contrôle) ; B5 (la purge reste une seule requête ; une entrée de gel non échue ne fait jamais échouer la purge des autres
//   entrées : lecture du journal en 200, autres types purgés dans le même passage) ; N3 (la trace suit le réglage des données
//   sans lien comptable, 1 à 5 ans) ;
// - choix par défaut, à confirmer : C1 (tant qu'un client est gelé, toutes ses entrées GEL_CONSERVATION sont gardées, y compris
//   celles d'un gel antérieur ; effet : la levée d'un gel plus long que la durée réglée purge aussitôt l'ancienne entrée de pose,
//   l'entrée de levée garde le motif et poseLe) ; C2 (la levée garde son entrée comme la pose) ; C3 (une entrée sans cibleId
//   suit la seule durée : client_conservation_gele(NULL) est faux).
//
// Méthode (celle de conservation-gel-litige.test.mjs et conservation-journaux.test.mjs) :
// - fonction appelée avec « maintenant » injecté, sous trois fuseaux de session, dans des transactions toujours annulées (gel,
//   durée et fuseau de la société posés en SQL) ;
// - déclencheur et purge à l'horloge réelle, sur des entrées antidatées : l'horodatage forcé du journal
//   (journal_administration_horodatage) est suspendu le temps de l'insertion, dans une seule transaction ; années relatives à
//   l'année courante (Y), pour que les attendus restent vrais les années suivantes. À l'installation : 90 jours pour les autres
//   entrées, cinq ans pour les données sans lien comptable, fuseau Europe/Paris (banc) ; Y − 6 est échu à cinq ans, Y − 5 ne
//   l'est qu'au 01-01 de l'an prochain ;
// - routes par HTTP sur l'application montée en mémoire ; chaque refus : statut, message, empreinte de la base inchangée.
//
// Sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { before, describe } from 'node:test';
import { banc } from './aides/facture-echeance.mjs';

const TITRE = 'Trace d’un gel en cas de litige (QN-964-1) : les entrées de pose et de levée sont gardées la durée des données sans lien comptable, comptée depuis le 31-12 de leur année au fuseau de la société, et jamais supprimées tant que le client est gelé, par la base comme par la purge';
const MIGRATION = '20261221090000_conservation_trace_gel';
const MIGRATION_PRECEDENTE = '20261217200000_journal_conservation_date_plus_tardive';
// Migration postérieure qui redéfinit la fonction du déclencheur (sous-lot I-2b-1, cadrage d'I-2b, version 3, § 4, #1080 ; R-C6) :
// elle ajoute un seul contrôle, les entrées REMUNERATION et PRIME_COMMERCIAL gardées dix ans, entre celui des référentiels de
// facturation et celui du gel (commissions-arrete.test.mjs, api.test.mjs, bloc NC-2). Ce fichier le retire avant de comparer.
const MIGRATION_REMUNERATION = '20261228120000_arretes_commissions';
const GEL = 'GEL_CONSERVATION';
const DOSSIER_MIGRATIONS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'prisma', 'migrations');

// Messages de la fonction du déclencheur, au mot près (apostrophe droite de PostgreSQL) : les trois existants, inchangés, puis
// celui du cadrage (« Interfaces fixées »).
const MSG = {
  immuable: 'Journal des paramètres et des droits immuable : modification interdite',
  duree: 'Journal des paramètres et des droits : une entrée ne se supprime qu\'au-delà de la durée de conservation',
  exercice: 'Journal des paramètres et des droits : une entrée d\'un référentiel de facturation ne se supprime qu\'au-delà de dix ans après la plus tardive de deux dates, le 31-12 de son année ou la clôture de l\'exercice qui la contient, une fois cet exercice connu',
  gel: 'Journal des paramètres et des droits : une entrée d\'un gel en cas de litige ne se supprime qu\'au-delà de la durée des données sans lien comptable, comptée depuis le 31-12 de son année, et jamais tant que le client est gelé',
  superAdmin: 'Accès réservé au super administrateur',
};
const Q = {
  trace: 'SELECT "trace_gel_echue"($1::text, $2::timestamp, $3::timestamptz) AS r',
  traceMaintenant: 'SELECT "trace_gel_echue"($1::text, $2::timestamp) AS r',
};
const paris = (jour, heure = '00:00:00') => `${jour} ${heure} Europe/Paris`;
const JOUR_MS = 86_400_000;
const ilYA = (jours) => new Date(Date.now() - jours * JOUR_MS).toISOString().slice(0, 19).replace('T', ' ');
const FUSEAUX_SESSION = ['UTC', 'Europe/Paris', 'Pacific/Kiritimati'];

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('tracegel');
    let conservation; let journal; let Y;

    // --- Entrées du journal des paramètres et des droits ---
    // `cree` : horodatage UTC sans fuseau, comme createdAt. Une entrée GEL_CONSERVATION porte le contenu qu'écrit la route
    // (apres { clientId, motif } à la pose, avant { clientId, motif, poseLe } à la levée) ; les autres, une modification.
    const entree = (etiquette, { type = GEL, action = 'CREATION', client = null, cree, cibleId } = {}) => ({
      id: randomUUID(), domaine: type === 'COMPTE' ? 'DROITS' : 'REGLAGES', type, action,
      cibleId: cibleId !== undefined ? cibleId : (client?.id ?? null), cibleLibelle: client?.raisonSociale ?? null,
      avant: type === GEL && action === 'LEVEE' ? JSON.stringify({ clientId: client?.id ?? null, motif: `TEST motif ${etiquette}`, poseLe: '2014-03-01T09:00:00.000Z' }) : null,
      apres: type !== GEL ? JSON.stringify({ valeur: etiquette }) : action === 'CREATION' ? JSON.stringify({ clientId: client?.id ?? null, motif: `TEST motif ${etiquette}` }) : null,
      reserveSuperAdmin: type === GEL || type === 'CLE_INTEGRATION', auteurNom: `TEST trace gel ${etiquette}`, createdAt: cree,
    });
    // Écriture dans la transaction de `cx`, horodatage forcé suspendu le temps de l'insertion.
    const ecrireDans = async (cx, lignes) => {
      await cx.query('ALTER TABLE "JournalAdministration" DISABLE TRIGGER "journal_administration_horodatage"');
      for (const ligne of lignes) {
        const colonnes = Object.keys(ligne);
        await cx.query(`INSERT INTO "JournalAdministration" (${colonnes.map((c) => `"${c}"`).join(', ')}) VALUES (${colonnes.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(ligne));
      }
      await cx.query('ALTER TABLE "JournalAdministration" ENABLE TRIGGER "journal_administration_horodatage"');
      const { rows } = await cx.query('SELECT "id", to_char("createdAt", \'YYYY-MM-DD HH24:MI:SS\') AS t FROM "JournalAdministration" WHERE "id" = ANY($1::text[])', [lignes.map((l) => l.id)]);
      assert.deepEqual(Object.fromEntries(rows.map((r) => [r.id, r.t])), Object.fromEntries(lignes.map((l) => [l.id, l.createdAt])), 'témoin : entrées écrites à l’horodatage demandé');
      return lignes;
    };
    // Écriture validée (purge par l'application, qui a ses propres connexions) ; témoin : horodatage forcé réactivé.
    const inserer = async (lignes) => {
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        await ecrireDans(cx, lignes);
        await cx.query('COMMIT');
      } catch (erreur) {
        await cx.query('ROLLBACK').catch(() => {});
        throw erreur;
      } finally {
        cx.release();
      }
      const { rows: [etat] } = await b.sql.query('SELECT tgenabled::text AS e FROM pg_trigger WHERE tgrelid = \'"JournalAdministration"\'::regclass AND tgname = \'journal_administration_horodatage\'');
      assert.equal(etat.e, 'O', 'témoin : horodatage forcé réactivé');
      return lignes;
    };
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
    const gelerSql = async (cx, client, poseLe = null) => {
      const id = randomUUID();
      await cx.query(`INSERT INTO "GelConservation" ("id", "clientId", "motif", "poseParId", "poseParNom"${poseLe ? ', "poseLe"' : ''}) VALUES ($1, $2, $3, $4, $5${poseLe ? ', $6' : ''})`,
        [id, client.id, 'TEST motif du gel posé en base', b.secours.id, 'TEST secours', ...(poseLe ? [poseLe] : [])]);
      return id;
    };
    // Suppression dans une transaction : refusée (code et message exacts, sous un point de sauvegarde, entrée toujours là) ou
    // admise (une ligne).
    const suppressionRefusee = async (cx, ligne, message, quoi) => {
      await cx.query('SAVEPOINT essai');
      await assert.rejects(cx.query('DELETE FROM "JournalAdministration" WHERE "id" = $1', [ligne.id]), (erreur) => {
        assert.deepEqual([erreur.code, erreur.message], ['P0001', message], quoi);
        return true;
      }, quoi);
      await cx.query('ROLLBACK TO SAVEPOINT essai');
      const { rows: [{ n }] } = await cx.query('SELECT count(*)::int AS n FROM "JournalAdministration" WHERE "id" = $1', [ligne.id]);
      assert.equal(n, 1, `${quoi} : entrée toujours là`);
    };
    const suppressionAdmise = async (cx, ligne, quoi) => {
      await cx.query('SAVEPOINT essai');
      const res = await cx.query('DELETE FROM "JournalAdministration" WHERE "id" = $1', [ligne.id]).catch((erreur) => ({ erreur }));
      assert.equal(res.erreur?.message ?? null, null, `${quoi} : suppression admise`);
      assert.equal(res.rowCount, 1, `${quoi} : une ligne supprimée`);
      await cx.query('ROLLBACK TO SAVEPOINT essai');
    };
    const modificationRefusee = async (cx, ligne, quoi) => {
      await cx.query('SAVEPOINT essai');
      await assert.rejects(cx.query('UPDATE "JournalAdministration" SET "auteurNom" = \'TEST falsifié\' WHERE "id" = $1', [ligne.id]), (erreur) => {
        assert.deepEqual([erreur.code, erreur.message], ['P0001', MSG.immuable], quoi);
        return true;
      }, quoi);
      await cx.query('ROLLBACK TO SAVEPOINT essai');
    };
    const presentes = async (lignes) => new Set((await b.sql.query('SELECT "id" FROM "JournalAdministration" WHERE "id" = ANY($1::text[])', [lignes.map((l) => l.id)])).rows.map((r) => r.id));
    const verifierPresence = async (gardees, supprimees, quoi) => {
      const restent = await presentes([...gardees, ...supprimees]);
      const nom = (l) => l.auteurNom.replace('TEST trace gel ', '');
      assert.deepEqual(gardees.filter((l) => !restent.has(l.id)).map(nom), [], `${quoi} : entrées qui devaient rester`);
      assert.deepEqual(supprimees.filter((l) => restent.has(l.id)).map(nom), [], `${quoi} : entrées qui devaient être supprimées`);
    };
    const verifierCas = async (cx, cas, contexte) => {
      const ecarts = [];
      for (const [quoi, requete, valeurs, attendu] of cas) {
        const { rows: [{ r }] } = await cx.query(requete, valeurs);
        if (r !== attendu) ecarts.push(`${quoi} : ${r}, ${attendu} attendu`);
      }
      assert.deepEqual(ecarts, [], contexte);
    };
    const reglerSansLienSql = (cx, ans) => cx.query('UPDATE "Parametres" SET "conservationSansLienComptableAns" = $1 WHERE "id" = \'singleton\'', [ans]);
    const valeursParametres = async () => (await b.sql.query('SELECT "journalConservationJours" AS jours, "conservationSansLienComptableAns" AS ans FROM "Parametres" WHERE "id" = \'singleton\'')).rows[0];
    const poser = (client, motif, auth = b.par('SA')) => b.appeler('post', '/journal-administration/gels-conservation', { clientId: client.id, motif }, auth);

    before(async () => {
      const moduleConservation = await import('../dist/src/commun/conservation.js');
      conservation = moduleConservation.default ?? moduleConservation;
      const moduleJournal = await import('../dist/src/commun/journal-administration.js');
      journal = moduleJournal.default ?? moduleJournal;
      // Pas de passage du 01-01 (au fuseau de la société) pendant le fichier : les entrées de l'année Y − 5 changeraient d'échéance.
      for (;;) {
        const { rows: [r] } = await b.sql.query(`SELECT extract(year FROM CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Paris')::int AS annee,
          extract(epoch FROM date_trunc('year', CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Paris') + interval '1 year' - (CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Paris'))::float8 AS reste`);
        if (r.reste > 900) { Y = r.annee; break; }
        await new Promise((fin) => setTimeout(fin, (r.reste + 2) * 1000));
      }
      // Témoins de l'installation : 90 jours, cinq ans, fuseau de Paris, aucun gel, aucun exercice (les entrées des référentiels de
      // facturation ne sont alors jamais supprimées : repli d'E6 (2)).
      assert.deepEqual(await valeursParametres(), { jours: 90, ans: 5 }, 'témoin : 90 jours et cinq ans à l’installation');
      assert.equal((await b.sql.query('SELECT "fuseauHoraire" FROM "CompanySettings" WHERE "id" = \'singleton\'')).rows[0].fuseauHoraire, 'Europe/Paris', 'témoin : fuseau de la société');
      assert.equal((await b.sql.query('SELECT count(*)::int AS n FROM "GelConservation"')).rows[0].n, 0, 'témoin : aucun gel');
      assert.equal((await b.sql.query('SELECT count(*)::int AS n FROM "ExerciceComptable"')).rows[0].n, 0, 'témoin : aucun exercice');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Contrat de la migration
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, « Interfaces fixées » et B1, N4. Lectures écartées : une fonction sans « maintenant », ou dont « maintenant » n'a pas
    // l'horloge de la base pour défaut (le déclencheur l'appelle sans lui) ; une fonction VOLATILE ou SECURITY DEFINER ; deux
    // surcharges ; un contrôle par IN (une liste de plus dans la fonction du déclencheur, que le test de structure de NC-2 lirait
    // comme la liste des types protégés) ; une durée en années écrite dans le déclencheur ; un message existant retouché ; le
    // nouveau contrôle placé avant celui de la modification ou de la durée en jours ; un appel sur d'autres colonnes que cibleId
    // et createdAt ; la constante du code différente du type de la base.
    test('migration : trace_gel_echue(client text, cree timestamp, maintenant timestamptz DEFAULT CURRENT_TIMESTAMP), SQL, STABLE, sans SECURITY DEFINER ; fonction du déclencheur : contrôles existants inchangés au mot près, puis OLD."type" = \'GEL_CONSERVATION\' AND NOT trace_gel_echue(OLD."cibleId", OLD."createdAt") ; constante TYPE_JOURNAL_TRACE_GEL', async () => {
      const { rows: [migration] } = await b.sql.query('SELECT "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL AS ok FROM "_prisma_migrations" WHERE "migration_name" = $1', [MIGRATION]);
      assert.equal(migration?.ok, true, `migration ${MIGRATION} appliquée`);

      const { rows: fonctions } = await b.sql.query(`SELECT l.lanname::text AS langage, p.provolatile::text AS volatilite, p.prosecdef AS "securityDefiner", p.proconfig AS reglages,
          pg_get_function_identity_arguments(p.oid) AS arguments, pg_get_expr(p.proargdefaults, 0) AS defauts, format_type(p.prorettype, NULL) AS retour, p.prosrc AS corps
        FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'trace_gel_echue'`);
      assert.equal(fonctions.length, 1, 'une seule surcharge de trace_gel_echue');
      const [fonction] = fonctions;
      assert.deepEqual({ ...fonction, corps: undefined }, {
        langage: 'sql', volatilite: 's', securityDefiner: false, reglages: null, arguments: 'client text, cree timestamp without time zone, maintenant timestamp with time zone',
        defauts: 'CURRENT_TIMESTAMP', retour: 'boolean', corps: undefined,
      });
      assert.match(fonction.corps, /"?conservation_sans_lien_echue"?\s*\(\s*cree\s*,\s*maintenant\s*\)\s+AND\s+NOT\s+"?client_conservation_gele"?\s*\(\s*client\s*\)/, `corps de trace_gel_echue :\n${fonction.corps}`);

      const lues = (await b.sql.query(`SELECT p.proname::text AS fonction, l.lanname::text AS langage, p.prosecdef AS "securityDefiner", p.proconfig AS reglages,
          p.prosrc AS corps, t.tgtype::int AS evenements, t.tgenabled::text AS actif
        FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid JOIN pg_language l ON l.oid = p.prolang
        WHERE t.tgrelid = '"JournalAdministration"'::regclass AND t.tgname = 'journal_administration_ajout_seul' AND NOT t.tgisinternal`)).rows;
      assert.equal(lues.length, 1, 'un seul déclencheur journal_administration_ajout_seul');
      const [declencheur] = lues;
      // tgtype : ROW (1) + BEFORE (2) + DELETE (8) + UPDATE (16) = 27, déclencheur inchangé.
      assert.deepEqual({ ...declencheur, corps: undefined }, { fonction: 'proteger_journal_administration', langage: 'plpgsql', securityDefiner: false, reglages: null, corps: undefined, evenements: 27, actif: 'O' });
      const corps = declencheur.corps;
      // Le nouveau contrôle, une seule fois, par égalité (B1).
      const blocs = [...corps.matchAll(/\n[ \t]*IF OLD\."type" = 'GEL_CONSERVATION' AND NOT "?trace_gel_echue"?\(OLD\."cibleId", OLD\."createdAt"\) THEN\s*RAISE EXCEPTION '([^]*?)';\s*END IF;/g)];
      assert.equal(blocs.length, 1, `un seul contrôle de l’entrée d’un gel :\n${corps}`);
      assert.equal(blocs[0][1].replaceAll('\'\'', '\''), MSG.gel, 'message du contrôle, au mot près');
      assert.equal([...corps.matchAll(/GEL_CONSERVATION/g)].length, 1, 'GEL_CONSERVATION nommé une seule fois');
      assert.equal([...corps.matchAll(/trace_gel_echue/g)].length, 1, 'un seul appel de trace_gel_echue');
      // Deux listes IN depuis I-2b-1 : celle des référentiels de facturation et celle de la rémunération des commerciaux ; aucune ne
      // nomme le gel.
      assert.equal([...corps.matchAll(/OLD\."type"\s+IN\s*\(/g)].length, 2, 'deux listes IN : référentiels de facturation, puis rémunération des commerciaux (I-2b-1)');
      assert.ok(!/IN\s*\([^)]*GEL_CONSERVATION/.test(corps), 'GEL_CONSERVATION hors des listes IN');
      assert.equal([...corps.matchAll(/make_interval\(\s*years\s*=>/g)].length, 0, 'aucune durée en années dans la fonction du déclencheur (N5)');
      // Bloc ajouté ensuite par la migration d'I-2b-1, une seule fois, retiré avant la comparaison.
      const remuneration = [...corps.matchAll(/\n[ \t]*IF OLD\."type" IN \('REMUNERATION', 'PRIME_COMMERCIAL'\) AND NOT "?conservation_dix_ans_echue"?\(OLD\."createdAt"\) THEN\s*RAISE EXCEPTION '[^]*?';\s*END IF;/g)];
      assert.equal(remuneration.length, 1, `un seul contrôle de la rémunération des commerciaux (${MIGRATION_REMUNERATION}) :\n${corps}`);
      assert.ok(readFileSync(path.join(DOSSIER_MIGRATIONS, MIGRATION_REMUNERATION, 'migration.sql'), 'utf8').includes(remuneration[0][0].trim()), `bloc de la rémunération lu dans ${MIGRATION_REMUNERATION}`);
      // Contrôles existants inchangés au mot près : sans le nouveau bloc (et sans celui d'I-2b-1), le corps est celui de la migration
      // précédente.
      const sql = readFileSync(path.join(DOSSIER_MIGRATIONS, MIGRATION_PRECEDENTE, 'migration.sql'), 'utf8');
      const precedent = /CREATE OR REPLACE FUNCTION "proteger_journal_administration"\(\) RETURNS trigger AS \$\$([^]*?)\$\$ LANGUAGE plpgsql;/.exec(sql);
      assert.ok(precedent, `fonction lue dans ${MIGRATION_PRECEDENTE}`);
      assert.equal(corps.replace(blocs[0][0], '').replace(remuneration[0][0], '').trim(), precedent[1].trim(), 'contrôles existants inchangés au mot près');
      assert.ok(readdirSync(DOSSIER_MIGRATIONS).filter((d) => d > MIGRATION_PRECEDENTE && d < MIGRATION).every((d) => !readFileSync(path.join(DOSSIER_MIGRATIONS, d, 'migration.sql'), 'utf8').includes('proteger_journal_administration')), 'aucune autre version de la fonction entre les deux migrations');
      assert.deepEqual(readdirSync(DOSSIER_MIGRATIONS).filter((d) => /^\d{14}_/.test(d) && d > MIGRATION && readFileSync(path.join(DOSSIER_MIGRATIONS, d, 'migration.sql'), 'utf8').includes('FUNCTION "proteger_journal_administration"')), [MIGRATION_REMUNERATION], 'une seule redéfinition postérieure de la fonction, celle d’I-2b-1');
      // Ordre des contrôles : modification, durée en jours, référentiels de facturation, puis gel.
      const rangs = [MSG.immuable, MSG.duree, MSG.exercice, MSG.gel].map((m) => corps.indexOf(m.replaceAll('\'', '\'\'')));
      assert.ok(rangs.every((r) => r >= 0) && rangs[0] < rangs[1] && rangs[1] < rangs[2] && rangs[2] < rangs[3], `quatre contrôles, dans l’ordre : ${rangs.join(', ')}`);

      // Constante du code (cadrage, « Interfaces fixées ») : le type de la base, un type du journal, non protégé dix ans.
      assert.equal(journal.TYPE_JOURNAL_TRACE_GEL, GEL);
      assert.ok(journal.TYPES_JOURNAL_ADMINISTRATION.includes(journal.TYPE_JOURNAL_TRACE_GEL), 'type du journal');
      assert.ok(!journal.TYPES_JOURNAL_REFERENTIELS_FACTURATION.includes(journal.TYPE_JOURNAL_TRACE_GEL), 'hors des référentiels de facturation');
      assert.equal(journal.purgerJournalAdministration.length, 0, 'purgerJournalAdministration() : signature inchangée');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // trace_gel_echue, « maintenant » injecté
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, périmètre 1 : conservation_sans_lien_echue (31-12 de l'année de l'entrée au fuseau de la société, plus la durée
    // réglée, cinq ans à l'installation) et client non gelé. Entrée du 15-03-2027 : échue le 01-01-2033 à 00 h 00 à Paris.
    // Lectures écartées, chacune par un cas qui la contredit :
    // - date anniversaire (cinq ans après l'entrée : échue le 16-03-2032) : le 16-03-2032 rend faux ;
    // - échue dès le 31-12 de la cinquième année (>= au lieu de >) : le 31-12-2032 à 23 h 59 rend faux ;
    // - six ans, ou un an de marge : le 01-01-2033 à 00 h 00 rend vrai ;
    // - « maintenant » lu en UTC : le 31-12-2032 à 23 h 30 UTC (01-01-2033 à 00 h 30 à Paris) rend vrai ;
    // - jour de l'entrée lu en UTC : l'entrée du 31-12-2027 à 23 h 30 UTC (01-01-2028 à Paris) rend faux le 01-06-2033 ;
    // - « maintenant » ignoré au profit de l'horloge de la base (2026) : tous les cas vrais rendraient faux ;
    // - un résultat qui dépendrait du fuseau de la session : les mêmes cas sous UTC, Paris et Kiritimati.
    // C3 : une entrée sans client suit la même durée ; un client inconnu n'est pas gelé.
    test('trace_gel_echue, sans gel : vrai au lendemain du 31-12 de l’année de l’entrée plus cinq ans, au fuseau de la société, pour « maintenant » comme pour la date de l’entrée ; même résultat sans client (C3) ou pour un client inconnu, sous trois fuseaux de session', async () => {
      const client = await b.nouveauClient('trace fonction');
      for (const fuseauSession of FUSEAUX_SESSION) {
        await enTransaction(async (cx) => {
          await cx.query(`SET LOCAL TIME ZONE '${fuseauSession}'`);
          const cas = [];
          for (const [libelle, cible] of [['client', client.id], ['sans client (C3)', null], ['client inconnu', randomUUID()]]) {
            cas.push(
              [`${libelle}, 15-03-2027, le 16-03-2032 (anniversaire)`, Q.trace, [cible, '2027-03-15 10:00:00', paris('2032-03-16')], false],
              [`${libelle}, 15-03-2027, le 31-12-2032 à 23:59:59`, Q.trace, [cible, '2027-03-15 10:00:00', paris('2032-12-31', '23:59:59')], false],
              [`${libelle}, 15-03-2027, le 01-01-2033 à 00:00`, Q.trace, [cible, '2027-03-15 10:00:00', paris('2033-01-01')], true],
              [`${libelle}, 15-03-2027, le 31-12-2032 à 23:30 UTC`, Q.trace, [cible, '2027-03-15 10:00:00', '2032-12-31 23:30:00+00'], true],
              [`${libelle}, 15-03-2027, le 31-12-2032 à 22:59:59 UTC`, Q.trace, [cible, '2027-03-15 10:00:00', '2032-12-31 22:59:59+00'], false],
              [`${libelle}, 31-12-2027 à 23:30 UTC (2028 à Paris), le 01-06-2033`, Q.trace, [cible, '2027-12-31 23:30:00', paris('2033-06-01')], false],
              [`${libelle}, 31-12-2027 à 23:30 UTC, le 31-12-2033 à 23:59:59`, Q.trace, [cible, '2027-12-31 23:30:00', paris('2033-12-31', '23:59:59')], false],
              [`${libelle}, 31-12-2027 à 23:30 UTC, le 01-01-2034`, Q.trace, [cible, '2027-12-31 23:30:00', paris('2034-01-01')], true],
              [`${libelle}, 31-12-2027 à 22:59:59 UTC (encore 2027 à Paris), le 01-01-2033`, Q.trace, [cible, '2027-12-31 22:59:59', paris('2033-01-01')], true],
              [`${libelle}, 15-03-2010, en 2100`, Q.trace, [cible, '2010-03-15 10:00:00', paris('2100-01-01')], true],
            );
          }
          await verifierCas(cx, cas, `session ${fuseauSession}`);
        });
      }
    });

    // Fuseau de la société (et non Paris figé, ni celui de la session) : Kiritimati (UTC + 14) et Martinique (UTC − 4). Lectures
    // écartées : jour de l'entrée pris à Paris (l'entrée du 31-12-2027 à 10 h 30 UTC, déjà le 01-01-2028 à Kiritimati, rendrait vrai le
    // 01-06-2033 ; celle du 01-01-2028 à 02 h 00 UTC, encore le 31-12-2027 en Martinique, rendrait faux le 01-01-2033 en Martinique) ;
    // « maintenant » pris à Paris (le 01-01-2033 à 03 h 30 UTC, encore le 31-12-2032 en Martinique, rendrait vrai).
    test('trace_gel_echue suit le fuseau de la société, pour la date de l’entrée et pour « maintenant » : Kiritimati et Martinique', async () => {
      await enTransaction(async (cx) => {
        await cx.query('UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = \'singleton\'', ['Pacific/Kiritimati']);
        await verifierCas(cx, [
          ['31-12-2027 à 10:30 UTC (2028 à Kiritimati), le 01-06-2033', Q.trace, [null, '2027-12-31 10:30:00', '2033-06-01 12:00:00+00'], false],
          ['31-12-2027 à 10:30 UTC, le 01-01-2034 à Kiritimati', Q.trace, [null, '2027-12-31 10:30:00', '2034-01-01 00:00:00 Pacific/Kiritimati'], true],
          ['31-12-2027 à 09:59:59 UTC (encore 2027 à Kiritimati), le 01-01-2033 à Kiritimati', Q.trace, [null, '2027-12-31 09:59:59', '2033-01-01 00:00:00 Pacific/Kiritimati'], true],
        ], 'Kiritimati');
        await cx.query('UPDATE "CompanySettings" SET "fuseauHoraire" = $1 WHERE "id" = \'singleton\'', ['America/Martinique']);
        await verifierCas(cx, [
          ['01-01-2028 à 02:00 UTC (2027 en Martinique), le 01-01-2033 en Martinique', Q.trace, [null, '2028-01-01 02:00:00', '2033-01-01 00:00:00 America/Martinique'], true],
          ['01-01-2028 à 02:00 UTC, le 01-01-2033 à 03:30 UTC (encore 2032 en Martinique)', Q.trace, [null, '2028-01-01 02:00:00', '2033-01-01 03:30:00+00'], false],
          ['01-01-2028 à 02:00 UTC, le 01-01-2033 à 04:00 UTC (00:00 en Martinique)', Q.trace, [null, '2028-01-01 02:00:00', '2033-01-01 04:00:00+00'], true],
        ], 'Martinique');
      });
      assert.equal((await b.sql.query('SELECT "fuseauHoraire" FROM "CompanySettings" WHERE "id" = \'singleton\'')).rows[0].fuseauHoraire, 'Europe/Paris', 'témoin : fuseau de la société inchangé');
    });

    // N3 : la trace suit le réglage des données sans lien comptable, de un à cinq ans. Lectures écartées : cinq ans écrits en dur
    // (les durées de un à quatre ans rendraient faux à leur échéance) ; la durée en jours des autres entrées (90) ; un écart d'un an
    // (n − 1 ou n + 1 : le 31-12 de l'année n ou le 01-01 de l'année n + 2 trancheraient autrement).
    test('trace_gel_echue suit la durée réglée des données sans lien comptable, de un à cinq ans : faux le 31-12 de la dernière année, vrai le lendemain', async () => {
      for (let ans = 1; ans <= 5; ans += 1) {
        await enTransaction(async (cx) => {
          await reglerSansLienSql(cx, ans);
          await verifierCas(cx, [
            [`${ans} an(s), le 31-12-${2027 + ans} à 23:59:59`, Q.trace, [null, '2027-03-15 10:00:00', paris(`${2027 + ans}-12-31`, '23:59:59')], false],
            [`${ans} an(s), le 01-01-${2028 + ans}`, Q.trace, [null, '2027-03-15 10:00:00', paris(`${2028 + ans}-01-01`)], true],
            [`${ans} an(s), le 31-12-${2026 + ans} (un an de moins)`, Q.trace, [null, '2027-03-15 10:00:00', paris(`${2026 + ans}-12-31`)], false],
          ], `durée de ${ans} an(s)`);
        });
      }
      assert.equal((await valeursParametres()).ans, 5, 'témoin : réglage inchangé hors des transactions');
    });

    // Cadrage, périmètre 1 : « AND NOT client_conservation_gele(client) » ; C1 : le gel retient toutes les entrées de son client,
    // quelle que soit leur ancienneté. Lectures écartées : un gel ignoré (l'entrée de 2010 du client gelé rendrait vrai en 2100) ; un
    // gel qui retiendrait les entrées des autres clients ou sans client ; un gel qui survivrait à sa levée. « maintenant » par défaut :
    // l'horloge de la base (l'entrée de l'année Y − 12 est échue, celle de Y − 1 ne l'est pas).
    test('trace_gel_echue, client gelé : faux pour chaque entrée de ce client, même de 2010 et en 2100 ; vrai pour un autre client, sans client ou un client inconnu ; de nouveau vrai une fois le gel levé ; « maintenant » par défaut, l’horloge de la base', async () => {
      const gele = await b.nouveauClient('trace fonction gelé');
      const autre = await b.nouveauClient('trace fonction autre');
      await enTransaction(async (cx) => {
        const vieux = `${Y - 12}-03-15 10:00:00`;
        const recent = `${Y - 1}-03-15 10:00:00`;
        await verifierCas(cx, [
          ['client à geler, sans gel, en 2100', Q.trace, [gele.id, '2010-03-15 10:00:00', paris('2100-01-01')], true],
          ['client à geler, sans gel, maintenant par défaut, Y − 12', Q.traceMaintenant, [gele.id, vieux], true],
          ['client à geler, sans gel, maintenant par défaut, Y − 1', Q.traceMaintenant, [gele.id, recent], false],
        ], 'avant le gel');
        const id = await gelerSql(cx, gele);
        await verifierCas(cx, [
          ['client gelé, 2010, en 2100', Q.trace, [gele.id, '2010-03-15 10:00:00', paris('2100-01-01')], false],
          ['client gelé, 15-03-2027, le 01-01-2033', Q.trace, [gele.id, '2027-03-15 10:00:00', paris('2033-01-01')], false],
          ['client gelé, maintenant par défaut, Y − 12', Q.traceMaintenant, [gele.id, vieux], false],
          ['autre client, 2010, en 2100', Q.trace, [autre.id, '2010-03-15 10:00:00', paris('2100-01-01')], true],
          ['autre client, maintenant par défaut, Y − 12', Q.traceMaintenant, [autre.id, vieux], true],
          ['sans client (C3), 2010, en 2100', Q.trace, [null, '2010-03-15 10:00:00', paris('2100-01-01')], true],
          ['client inconnu, 2010, en 2100', Q.trace, [randomUUID(), '2010-03-15 10:00:00', paris('2100-01-01')], true],
        ], 'pendant le gel');
        await cx.query('DELETE FROM "GelConservation" WHERE "id" = $1', [id]);
        await verifierCas(cx, [
          ['client levé, 2010, en 2100', Q.trace, [gele.id, '2010-03-15 10:00:00', paris('2100-01-01')], true],
          ['client levé, maintenant par défaut, Y − 12', Q.traceMaintenant, [gele.id, vieux], true],
          ['client levé, maintenant par défaut, Y − 1', Q.traceMaintenant, [gele.id, recent], false],
        ], 'après la levée');
      });
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Déclencheur journal_administration_ajout_seul, horloge réelle
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, périmètre 1, et B1 (N4) : ordre des contrôles, message du nouveau refus mot pour mot. Entrées écrites dans une
    // transaction annulée, gel posé dans la même transaction (90 jours, cinq ans, Paris). Lectures écartées :
    // - le nouveau contrôle absent (l'entrée de gel de Y − 1, ou de Y − 5, se supprimerait) ;
    // - le gel ignoré (l'entrée de Y − 12 du client gelé se supprimerait) ; C1 : seule l'entrée de pose du gel en cours gardée
    //   (l'entrée de pose et celle de levée d'un gel antérieur du même client se supprimeraient) ;
    // - le nouveau contrôle placé avant celui de la durée en jours (l'entrée de gel de dix jours recevrait le nouveau message) ou
    //   avant celui de la modification (la modification d'une entrée de gel non échue recevrait le nouveau message) ;
    // - le jour de l'entrée pris en UTC (l'entrée du 31-12 de Y − 6 à 23 h 30 UTC, déjà Y − 5 à Paris, se supprimerait) ;
    // - la levée traitée autrement que la pose (C2) ; une entrée sans client refusée à vie (C3) ;
    // - le contrôle étendu aux autres types (une entrée COMPTE ou CLE_INTEGRATION ancienne dont la cible est le client gelé serait
    //   refusée) ; le contrôle d'un référentiel de facturation affaibli (l'entrée SOCIETE ancienne se supprimerait sans exercice
    //   connu) ;
    // - toute entrée modifiable, même échue.
    test('la base refuse la suppression d’une entrée de gel avant l’échéance de la durée sans lien comptable, et tant que son client est gelé (pose et levée, gel en cours ou antérieur), au message du cadrage ; une entrée plus jeune que la durée en jours reçoit le message existant ; une entrée échue d’un client non gelé ou sans client se supprime ; aucune ne se modifie ; les autres types sont inchangés', async () => {
      const gele = await b.nouveauClient('trace base gelé');
      const libre = await b.nouveauClient('trace base libre');
      await enTransaction(async (cx) => {
        await gelerSql(cx, gele);
        const e = {
          dixJoursLibre: entree('dix jours, client libre', { client: libre, cree: ilYA(10) }),
          dixJoursGele: entree('dix jours, client gelé', { client: gele, cree: ilYA(10) }),
          anneeMoinsUn: entree('Y − 1, client libre', { client: libre, cree: `${Y - 1}-01-15 10:00:00` }),
          anneeMoinsUnLevee: entree('Y − 1, levée, client libre', { client: libre, action: 'LEVEE', cree: `${Y - 1}-01-16 10:00:00` }),
          anneeMoinsCinq: entree('Y − 5, client libre', { client: libre, cree: `${Y - 5}-06-15 10:00:00` }),
          bordFuseau: entree('31-12 de Y − 6 à 23:30 UTC (Y − 5 à Paris), client libre', { client: libre, cree: `${Y - 6}-12-31 23:30:00` }),
          bordFuseauAvant: entree('31-12 de Y − 6 à 22:30 UTC (encore Y − 6 à Paris), client libre', { client: libre, cree: `${Y - 6}-12-31 22:30:00` }),
          anneeMoinsSix: entree('Y − 6, client libre', { client: libre, cree: `${Y - 6}-06-15 10:00:00` }),
          anneeMoinsSixLevee: entree('Y − 6, levée, client libre', { client: libre, action: 'LEVEE', cree: `${Y - 6}-06-16 10:00:00` }),
          poseAnterieure: entree('Y − 12, pose d’un gel antérieur, client gelé', { client: gele, cree: `${Y - 12}-03-01 09:00:00` }),
          leveeAnterieure: entree('Y − 12, levée d’un gel antérieur, client gelé', { client: gele, action: 'LEVEE', cree: `${Y - 12}-09-01 09:00:00` }),
          sansClient: entree('Y − 12, sans client (C3)', { cree: `${Y - 12}-03-01 09:00:00` }),
          sansClientRecent: entree('Y − 1, sans client (C3)', { cree: `${Y - 1}-03-01 09:00:00` }),
          compte: entree('COMPTE de 100 jours', { type: 'COMPTE', action: 'MODIFICATION', cree: ilYA(100) }),
          compteDixJours: entree('COMPTE de dix jours', { type: 'COMPTE', action: 'MODIFICATION', cree: ilYA(10) }),
          compteCibleGelee: entree('COMPTE de Y − 1 dont la cible est le client gelé', { type: 'COMPTE', action: 'MODIFICATION', cree: `${Y - 1}-01-15 10:00:00`, cibleId: gele.id }),
          cleCibleGelee: entree('CLE_INTEGRATION de Y − 12 dont la cible est le client gelé', { type: 'CLE_INTEGRATION', action: 'CREATION', cree: `${Y - 12}-03-01 09:00:00`, cibleId: gele.id }),
          societe: entree('SOCIETE de 100 jours', { type: 'SOCIETE', action: 'MODIFICATION', cree: ilYA(100) }),
          societeCibleGelee: entree('SOCIETE de Y − 12 dont la cible est le client gelé', { type: 'SOCIETE', action: 'MODIFICATION', cree: `${Y - 12}-03-01 09:00:00`, cibleId: gele.id }),
          societeEchue: entree('SOCIETE de 2012, exercice connu', { type: 'SOCIETE', action: 'MODIFICATION', cree: '2012-06-15 10:00:00', cibleId: gele.id }),
        };
        await ecrireDans(cx, Object.values(e));

        // Aucune entrée ne se modifie : le contrôle de la modification passe le premier.
        for (const cle of ['anneeMoinsUn', 'anneeMoinsSix', 'poseAnterieure', 'dixJoursGele']) await modificationRefusee(cx, e[cle], `modification de l’entrée « ${e[cle].auteurNom} »`);
        // Plus jeune que la durée en jours : message existant (premier contrôle de la suppression), client gelé ou non.
        for (const cle of ['dixJoursLibre', 'dixJoursGele', 'compteDixJours']) await suppressionRefusee(cx, e[cle], MSG.duree, e[cle].auteurNom);
        // Durée sans lien comptable non échue : nouveau message.
        for (const cle of ['anneeMoinsUn', 'anneeMoinsUnLevee', 'anneeMoinsCinq', 'bordFuseau', 'sansClientRecent']) await suppressionRefusee(cx, e[cle], MSG.gel, e[cle].auteurNom);
        // Client gelé : refusée, même échue, pose comme levée, gel en cours ou antérieur (C1, C2).
        for (const cle of ['poseAnterieure', 'leveeAnterieure']) await suppressionRefusee(cx, e[cle], MSG.gel, e[cle].auteurNom);
        // Échue, client non gelé ou sans client : admise.
        for (const cle of ['bordFuseauAvant', 'anneeMoinsSix', 'anneeMoinsSixLevee', 'sansClient']) await suppressionAdmise(cx, e[cle], e[cle].auteurNom);
        // Autres types : le gel du client ne les touche pas ; un référentiel de facturation garde sa règle (sans exercice connu, jamais).
        for (const cle of ['compte', 'compteCibleGelee', 'cleCibleGelee']) await suppressionAdmise(cx, e[cle], e[cle].auteurNom);
        for (const cle of ['societe', 'societeCibleGelee', 'societeEchue']) await suppressionRefusee(cx, e[cle], MSG.exercice, e[cle].auteurNom);
        // Exercices clos chaque 31-12 depuis 2010 : l'entrée SOCIETE de 2012, dix ans échus, se supprime, même si sa cible est un
        // client gelé ; celle de Y − 12 aussi (dix ans échus depuis le 31-12 de son année) ; celle de 100 jours, non.
        await cx.query('INSERT INTO "ExerciceComptable" ("id", "debut", "cloture", "finFevrier", "updatedAt") VALUES ($1, \'2010-01-01\', \'2010-12-31\', NULL, CURRENT_TIMESTAMP)', [randomUUID()]);
        for (const cle of ['societeEchue', 'societeCibleGelee']) await suppressionAdmise(cx, e[cle], `${e[cle].auteurNom}, exercice connu`);
        await suppressionRefusee(cx, e.societe, MSG.exercice, `${e.societe.auteurNom}, exercice connu`);
        // Gel levé dans la même transaction : les entrées échues du client se suppriment aussitôt, sans délai ajouté.
        await cx.query('DELETE FROM "GelConservation" WHERE "clientId" = $1', [gele.id]);
        for (const cle of ['poseAnterieure', 'leveeAnterieure']) await suppressionAdmise(cx, e[cle], `${e[cle].auteurNom}, gel levé`);
        await suppressionRefusee(cx, e.dixJoursGele, MSG.duree, `${e.dixJoursGele.auteurNom}, gel levé`);
      });
    });

    // N3 : la base lit la durée réglée (un an) et non cinq ans écrits en dur ; l'entrée de Y − 2, échue à un an, se supprime ; celle
    // de Y − 1, non (échue le 01-01 de l'an prochain). À cinq ans (installation), celle de Y − 2 est refusée. Lecture écartée : la
    // durée de la trace confondue avec la durée en jours des autres entrées (réglée à un jour ici : l'entrée de dix jours, refusée
    // à 90 jours, ne le serait plus par ce contrôle, mais l'est par le nouveau).
    test('la base suit la durée réglée des données sans lien comptable : à un an, l’entrée de gel de Y − 2 se supprime et celle de Y − 1 reste refusée ; à cinq ans, celle de Y − 2 est refusée ; une durée en jours d’un jour ne libère pas une entrée de gel de dix jours', async () => {
      const libre = await b.nouveauClient('trace base durée');
      for (const [ans, jours] of [[1, 90], [5, 90], [1, 1]]) {
        await enTransaction(async (cx) => {
          await reglerSansLienSql(cx, ans);
          await cx.query('UPDATE "Parametres" SET "journalConservationJours" = $1 WHERE "id" = \'singleton\'', [jours]);
          const deux = entree(`Y − 2, ${ans} an(s)`, { client: libre, cree: `${Y - 2}-06-15 10:00:00` });
          const un = entree(`Y − 1, ${ans} an(s)`, { client: libre, cree: `${Y - 1}-01-15 10:00:00` });
          const dix = entree(`dix jours, ${jours} jour(s)`, { client: libre, cree: ilYA(10) });
          await ecrireDans(cx, [deux, un, dix]);
          if (ans === 1) await suppressionAdmise(cx, deux, deux.auteurNom); else await suppressionRefusee(cx, deux, MSG.gel, deux.auteurNom);
          await suppressionRefusee(cx, un, MSG.gel, un.auteurNom);
          await suppressionRefusee(cx, dix, jours === 1 ? MSG.gel : MSG.duree, dix.auteurNom);
        });
      }
      assert.deepEqual(await valeursParametres(), { jours: 90, ans: 5 }, 'témoin : réglages inchangés hors des transactions');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Purge, horloge réelle
    // ------------------------------------------------------------------------------------------------------------------

    // Cadrage, périmètre 2, et B5 : purgerJournalAdministration ne supprime une entrée de gel que si trace_gel_echue ; les autres
    // types suivent la durée en jours ; une entrée de gel non échue, plus ancienne que la durée en jours, ne fait pas échouer la
    // purge. Lectures écartées :
    // - la purge sans condition sur les entrées de gel (elle tenterait de supprimer l'entrée de Y − 1, que la base refuse : toute
    //   la purge échouerait, l'entrée COMPTE de 100 jours resterait) ;
    // - le gel ignoré par la purge (les entrées de Y − 12 du client gelé, pose et levée, partiraient) ;
    // - le jour de l'entrée pris en UTC (l'entrée du 31-12 de Y − 6 à 23 h 30 UTC partirait) ; cinq ans comptés depuis l'entrée
    //   (l'entrée de Y − 6 au 15-06 partirait aussi, sans effet ; celle de Y − 5 au 15-06, échue au 15-06 de cette année, partirait) ;
    // - les entrées de gel purgées à 90 jours, comme avant le lot (toutes celles de plus de 90 jours partiraient) ;
    // - une entrée sans client gardée à vie (C3 : celle de Y − 12 resterait).
    test('purgerJournalAdministration : garde les entrées de gel récentes, non échues ou d’un client gelé (gel en cours ou antérieur), supprime les échues d’un client non gelé ou sans client, et purge les autres types à la durée en jours dans le même passage, sans échouer', async () => {
      const gele = await b.nouveauClient('trace purge gelé');
      const libre = await b.nouveauClient('trace purge libre');
      await b.ok(poser(gele, 'TEST gel de la purge du journal'), 201);
      const gardees = await inserer([
        entree('purge : dix jours', { client: libre, cree: ilYA(10) }),
        entree('purge : 100 jours', { client: libre, cree: ilYA(100) }),
        entree('purge : Y − 1', { client: libre, cree: `${Y - 1}-01-15 10:00:00` }),
        entree('purge : Y − 5', { client: libre, action: 'LEVEE', cree: `${Y - 5}-06-15 10:00:00` }),
        entree('purge : 31-12 de Y − 6 à 23:30 UTC (Y − 5 à Paris)', { client: libre, cree: `${Y - 6}-12-31 23:30:00` }),
        entree('purge : Y − 12, pose d’un gel antérieur du client gelé', { client: gele, cree: `${Y - 12}-03-01 09:00:00` }),
        entree('purge : Y − 12, levée d’un gel antérieur du client gelé', { client: gele, action: 'LEVEE', cree: `${Y - 12}-09-01 09:00:00` }),
        entree('purge : COMPTE de dix jours', { type: 'COMPTE', action: 'MODIFICATION', cree: ilYA(10) }),
        entree('purge : SOCIETE de 100 jours', { type: 'SOCIETE', action: 'MODIFICATION', cree: ilYA(100) }),
      ]);
      const supprimees = await inserer([
        entree('purge : Y − 6', { client: libre, cree: `${Y - 6}-06-15 10:00:00` }),
        entree('purge : Y − 6, levée', { client: libre, action: 'LEVEE', cree: `${Y - 6}-06-16 10:00:00` }),
        entree('purge : 31-12 de Y − 6 à 22:30 UTC (encore Y − 6 à Paris)', { client: libre, cree: `${Y - 6}-12-31 22:30:00` }),
        entree('purge : Y − 12, sans client (C3)', { cree: `${Y - 12}-03-01 09:00:00` }),
        entree('purge : COMPTE de 100 jours', { type: 'COMPTE', action: 'MODIFICATION', cree: ilYA(100) }),
        entree('purge : COMPTE de Y − 1 dont la cible est le client gelé', { type: 'COMPTE', action: 'MODIFICATION', cree: `${Y - 1}-01-15 10:00:00`, cibleId: gele.id }),
      ]);
      await journal.purgerJournalAdministration();
      await verifierPresence(gardees, supprimees, 'purgerJournalAdministration');
      // La pose par la route a écrit une entrée récente, gardée.
      const { rows: poses } = await b.sql.query('SELECT "action" FROM "JournalAdministration" WHERE "type" = $1 AND "cibleId" = $2 AND "createdAt" > (CURRENT_TIMESTAMP AT TIME ZONE \'UTC\') - interval \'1 hour\'', [GEL, gele.id]);
      assert.deepEqual(poses.map((p) => p.action), ['CREATION'], 'entrée de la pose, gardée');
    });

    // B5 : purgerDonneesEchues (démarrage, chaque jour, après un changement de durée ou une levée) se termine sans erreur avec des
    // entrées de gel non échues plus anciennes que la durée en jours, et purge les autres types ; la lecture et l'export du journal
    // répondent 200, à chaque compte qui lit le journal (super administrateur, administrateur, directeur), l'entrée de gel restant
    // réservée au super administrateur. Lecture écartée : la purge sans condition sur le type, qui ferait échouer la purge entière
    // (AggregateError) et la lecture du journal (500 « Lecture du journal impossible. »).
    test('purgerDonneesEchues et la lecture du journal n’échouent pas sur une entrée de gel non échue : purge terminée, autres types purgés, GET /api/journal-administration et l’export en 200 pour le super administrateur, l’administrateur et le directeur, l’entrée de gel lue par le seul super administrateur', async () => {
      const gele = await b.nouveauClient('trace B5 gelé');
      const libre = await b.nouveauClient('trace B5 libre');
      await b.ok(poser(gele, 'TEST gel de B5'), 201);
      const [nonEchue, gelee] = await inserer([
        entree('B5 : Y − 1 non échue', { client: libre, cree: `${Y - 1}-01-15 10:00:00` }),
        entree('B5 : Y − 12 du client gelé', { client: gele, cree: `${Y - 12}-03-01 09:00:00` }),
      ]);
      const [compte, echue] = await inserer([
        entree('B5 : COMPTE de 100 jours', { type: 'COMPTE', action: 'MODIFICATION', cree: ilYA(100) }),
        entree('B5 : Y − 12 échue', { client: libre, cree: `${Y - 12}-03-02 09:00:00` }),
      ]);
      const resultat = await conservation.purgerDonneesEchues();
      assert.equal(typeof resultat, 'object', 'purge terminée sans erreur');
      await verifierPresence([nonEchue, gelee], [compte, echue], 'purgerDonneesEchues');

      const [autreCompte] = await inserer([entree('B5 : COMPTE de 100 jours, avant la lecture', { type: 'COMPTE', action: 'MODIFICATION', cree: ilYA(100) })]);
      for (const code of ['SA', 'AD', 'DIR']) {
        const lecture = await b.appeler('get', '/journal-administration', undefined, b.par(code)).query({ type: GEL, cible: libre.id });
        assert.equal(lecture.status, 200, `${code} : ${JSON.stringify(lecture.body)}`);
        assert.deepEqual(lecture.body.entrees.map((x) => x.id), code === 'SA' ? [nonEchue.id] : [], `${code} : entrées du gel lues`);
        const exportCsv = await b.request(b.app).get('/api/journal-administration/export.csv').set(b.par(code));
        assert.equal(exportCsv.status, 200, `${code} : export`);
      }
      await verifierPresence([nonEchue, gelee], [autreCompte], 'lecture du journal');
    });

    // C1 (effet écrit au cadrage) : « après un gel plus long que la durée réglée, la levée purge aussitôt l'ancienne entrée de pose ;
    // l'entrée de levée garde le motif et poseLe ». Gel posé en base à Y − 12 avec son entrée de pose, pour simuler un gel ancien ;
    // levée par la route DELETE /api/journal-administration/gels-conservation/:id. Lectures écartées : l'entrée de pose gardée à
    // vie (elle resterait après la levée) ; la purge qui ne suivrait pas la levée (idem) ; l'entrée de levée purgée ou immédiatement
    // supprimable ; une entrée non échue du même client purgée à la levée (celle de Y − 1) ; la levée qui libérerait les entrées
    // d'un autre client gelé.
    test('levée par la route puis purge : l’ancienne entrée de pose d’un gel plus long que la durée réglée part aussitôt, l’entrée de levée garde le client, le motif et poseLe, et reste ; une entrée non échue du client et l’entrée ancienne d’un autre client gelé restent', async () => {
      const client = await b.nouveauClient('trace levée');
      const autre = await b.nouveauClient('trace levée, autre gelé');
      const poseLe = `${Y - 12}-03-01 09:00:00`;
      const id = randomUUID();
      await b.sql.query('INSERT INTO "GelConservation" ("id", "clientId", "motif", "poseParId", "poseParNom", "poseLe") VALUES ($1, $2, $3, $4, $5, $6)',
        [id, client.id, 'TEST motif d’un gel ancien', b.secours.id, 'TEST secours', poseLe]);
      await b.ok(poser(autre, 'TEST gel d’un autre client'), 201);
      const [pose] = await inserer([entree('levée : pose du gel ancien', { client, cree: poseLe })]);
      const [nonEchue, autreAncienne] = await inserer([
        entree('levée : Y − 1 du client', { client, cree: `${Y - 1}-01-15 10:00:00` }),
        entree('levée : Y − 12 de l’autre client gelé', { client: autre, cree: `${Y - 12}-03-01 09:00:00` }),
      ]);
      await conservation.purgerDonneesEchues();
      await verifierPresence([pose, nonEchue, autreAncienne], [], 'avant la levée');

      const res = await b.request(b.app).delete(`/api/journal-administration/gels-conservation/${id}`).set(b.par('SA'));
      assert.deepEqual([res.status, res.body], [200, { id }], 'levée');
      await verifierPresence([nonEchue, autreAncienne], [pose], 'après la levée');
      const { rows: levees } = await b.sql.query('SELECT "id", "domaine", "action", "cibleId", "cibleLibelle", "avant", "apres", "reserveSuperAdmin" FROM "JournalAdministration" WHERE "type" = $1 AND "action" = \'LEVEE\' AND "cibleId" = $2', [GEL, client.id]);
      assert.equal(levees.length, 1, 'une entrée de levée');
      assert.deepEqual({ ...levees[0], id: undefined }, {
        id: undefined, domaine: 'REGLAGES', action: 'LEVEE', cibleId: client.id, cibleLibelle: client.raisonSociale,
        avant: { clientId: client.id, motif: 'TEST motif d’un gel ancien', poseLe: `${poseLe.replace(' ', 'T')}.000Z` }, apres: null, reserveSuperAdmin: true,
      });
      assert.equal((await b.sql.query('SELECT count(*)::int AS n FROM "GelConservation" WHERE "id" = $1', [id])).rows[0].n, 0, 'gel levé');
      // L'entrée de levée, récente, est refusée par la base (durée en jours) et reste après une nouvelle purge.
      await assert.rejects(b.sql.query('DELETE FROM "JournalAdministration" WHERE "id" = $1', [levees[0].id]), (erreur) => erreur.message === MSG.duree);
      await conservation.purgerDonneesEchues();
      await verifierPresence([nonEchue, autreAncienne, { id: levees[0].id, auteurNom: 'TEST trace gel levée : entrée de levée' }], [], 'après une nouvelle purge');
    });

    // N3 : la purge suit la durée réglée des données sans lien comptable, changée par PUT /api/journal-administration/conservation-
    // sans-lien (super administrateur seul), puis la durée en jours par PUT /api/journal-administration/conservation. Lectures
    // écartées : cinq ans écrits en dur dans la purge (les entrées de Y − 2 et Y − 4 resteraient à un an) ; le gel ignoré (celle
    // du client gelé partirait) ; la date de l'entrée comptée sans le 31-12 (celle de Y − 1 partirait à un an, échue au 15-01) ;
    // une réduction en jours qui purgerait les entrées de gel (celle de deux jours partirait) ; un administrateur ou un directeur
    // qui réglerait la durée (403 sans écriture, rien de purgé).
    test('changer la durée sans lien comptable par la route purge aussitôt les entrées de gel devenues échues, sauf celles d’un client gelé ; l’administrateur et le directeur sont refusés sans écriture ; réduire la durée en jours ne purge aucune entrée de gel', async () => {
      const libre = await b.nouveauClient('trace durée libre');
      const gele = await b.nouveauClient('trace durée gelé');
      await b.ok(poser(gele, 'TEST gel de la durée'), 201);
      const [deux, quatre, un, deuxGele, deuxJours] = await inserer([
        entree('durée : Y − 2', { client: libre, cree: `${Y - 2}-06-15 10:00:00` }),
        entree('durée : Y − 4', { client: libre, action: 'LEVEE', cree: `${Y - 4}-06-15 10:00:00` }),
        entree('durée : Y − 1', { client: libre, cree: `${Y - 1}-01-15 10:00:00` }),
        entree('durée : Y − 2 du client gelé', { client: gele, cree: `${Y - 2}-06-15 10:00:00` }),
        entree('durée : deux jours', { client: libre, cree: ilYA(2) }),
      ]);
      const [compteDeuxJours] = await inserer([entree('durée : COMPTE de deux jours', { type: 'COMPTE', action: 'MODIFICATION', cree: ilYA(2) })]);
      try {
        await conservation.purgerDonneesEchues();
        await verifierPresence([deux, quatre, un, deuxGele, deuxJours, compteDeuxJours], [], 'à cinq ans');
        for (const code of ['AD', 'DIR']) {
          await b.refuse(() => b.appeler('put', '/journal-administration/conservation-sans-lien', { ans: 1 }, b.par(code)), 403, MSG.superAdmin, `${code} : réglage refusé`);
        }
        await verifierPresence([deux, quatre, un, deuxGele], [], 'après les refus');
        const reglage = await b.appeler('put', '/journal-administration/conservation-sans-lien', { ans: 1 });
        assert.deepEqual([reglage.status, reglage.body], [200, { conservationSansLienComptableAns: 1 }]);
        await verifierPresence([un, deuxGele, deuxJours], [deux, quatre], 'à un an');
        const jours = await b.appeler('put', '/journal-administration/conservation', { jours: 1 });
        assert.deepEqual([jours.status, jours.body], [200, { conservationJours: 1 }]);
        await verifierPresence([un, deuxGele, deuxJours], [compteDeuxJours], 'durée en jours réduite à un jour');
      } finally {
        assert.equal((await b.appeler('put', '/journal-administration/conservation', { jours: 90 })).status, 200);
        assert.equal((await b.appeler('put', '/journal-administration/conservation-sans-lien', { ans: 5 })).status, 200);
      }
      assert.deepEqual(await valeursParametres(), { jours: 90, ans: 5 }, 'réglages rendus');
    });
  });
}
