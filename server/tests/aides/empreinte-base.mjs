// Empreinte complète d'une base PostgreSQL, partagée par restauration-sauvegarde.test.mjs (lot #618, qui l'a écrite) et
// base-modele.test.mjs (mesure 3 de la décision de Nelson du 12-12-2026, cadrage v2, point 3, C3 du contrôle de cohérence
// en mode 1 : la preuve d'équivalence entre une copie du modèle et une base migrée par `prisma migrate deploy` passe par
// cette empreinte, et non par une seconde écriture plus étroite).
//
// Extraite sans changement de restauration-sauvegarde.test.mjs : mêmes requêtes, mêmes parties, même comparaison. Ce
// fichier n'est pas un fichier de tests (pas de suffixe « .test.mjs ») : tests/run.mjs ne le lance pas seul.
import assert from 'node:assert/strict';

// Empreinte de la base : données de chaque table (to_jsonb de toutes les lignes), `_prisma_migrations` ligne à ligne,
// déclencheurs, fonctions, contraintes (nom, type, état et noms des colonnes ; N4 : pas leur texte ; ni les numéros des
// colonnes, que la base restaurée renumérote après les colonnes supprimées par les migrations), index, séquences, droits
// (N4 : aclexplode du droit effectif, ACL par défaut comprise).
export async function empreinte(db) {
  const lire = async (requete) => (await db.query(requete)).rows;
  const tables = (await lire(`SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p') ORDER BY relname`)).map((r) => r.relname);
  const donnees = {};
  for (const table of tables) {
    const [r] = await lire(`SELECT count(*)::int AS lignes, md5(coalesce(string_agg(to_jsonb(t)::text, E'\\n' ORDER BY to_jsonb(t)::text), '')) AS md5 FROM public.${db.escapeIdentifier(table)} t`);
    donnees[table] = r;
  }
  return {
    donnees,
    migrations: tables.includes('_prisma_migrations') ? (await lire('SELECT to_jsonb(m) AS ligne FROM public."_prisma_migrations" m ORDER BY m."id"')).map((r) => r.ligne) : null,
    declencheurs: await lire(`SELECT c.relname AS table, t.tgname AS nom, t.tgenabled AS etat, t.tgtype::int AS type, p.proname AS fonction, pg_get_triggerdef(t.oid) AS definition
      FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_proc p ON p.oid = t.tgfoid WHERE NOT t.tgisinternal ORDER BY 1, 2`),
    fonctions: await lire(`SELECT p.proname AS nom, pg_get_function_identity_arguments(p.oid) AS arguments, p.prosrc AS source, p.prosecdef AS definisseur,
        p.proconfig AS reglages, p.provolatile AS volatilite, l.lanname AS langage
      FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.pronamespace = 'public'::regnamespace ORDER BY 1, 2`),
    contraintes: await lire(`SELECT c.conrelid::regclass::text AS table, c.conname AS nom, c.contype AS type, c.convalidated AS validee, c.condeferrable AS differable,
        c.condeferred AS differee, c.confrelid::regclass::text AS reference, c.confupdtype AS "surModification", c.confdeltype AS "surSuppression",
        (SELECT array_agg(a.attname::text ORDER BY k.rang) FROM unnest(c.conkey) WITH ORDINALITY k(numero, rang)
          JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.numero) AS colonnes,
        (SELECT array_agg(a.attname::text ORDER BY k.rang) FROM unnest(c.confkey) WITH ORDINALITY k(numero, rang)
          JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.numero) AS "colonnesReferencees"
      FROM pg_constraint c WHERE c.connamespace = 'public'::regnamespace ORDER BY 1, 2`),
    index: await lire(`SELECT i.indrelid::regclass::text AS table, c.relname AS nom, pg_get_indexdef(i.indexrelid) AS definition
      FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE c.relnamespace = 'public'::regnamespace ORDER BY 1, 2`),
    sequences: await lire(`SELECT sequencename AS nom, last_value::text AS valeur FROM pg_sequences WHERE schemaname = 'public' ORDER BY 1`),
    droits: await lire(`SELECT d.objet, coalesce(g.rolname, a.grantor::text) AS concedant, CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE coalesce(b.rolname, a.grantee::text) END AS beneficiaire,
        a.privilege_type AS droit, a.is_grantable AS transmissible
      FROM (
        SELECT 'relation ' || c.relname AS objet, coalesce(c.relacl, acldefault(CASE WHEN c.relkind = 'S' THEN 's' ELSE 'r' END::"char", c.relowner)) AS acl
          FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'S', 'v', 'm')
        UNION ALL SELECT 'fonction ' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', coalesce(p.proacl, acldefault('f', p.proowner))
          FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        UNION ALL SELECT 'schéma ' || n.nspname, coalesce(n.nspacl, acldefault('n', n.nspowner)) FROM pg_namespace n WHERE n.nspname = 'public'
      ) d CROSS JOIN LATERAL aclexplode(d.acl) a
      LEFT JOIN pg_roles g ON g.oid = a.grantor LEFT JOIN pg_roles b ON b.oid = a.grantee
      ORDER BY 1, 2, 3, 4`),
  };
}
export const PARTIES_EMPREINTE = ['migrations', 'declencheurs', 'fonctions', 'contraintes', 'index', 'sequences', 'droits', 'donnees'];
// Comparaison partie par partie, pour un message qui nomme la partie, puis complète.
export function memeEmpreinte(obtenue, attendue, contexte) {
  assert.deepEqual(Object.keys(obtenue).sort(), [...PARTIES_EMPREINTE].sort(), `${contexte} : parties de l’empreinte`);
  for (const partie of PARTIES_EMPREINTE) assert.deepEqual(obtenue[partie], attendue[partie], `${contexte} : ${partie}`);
  assert.deepEqual(obtenue, attendue, `${contexte} : empreinte complète`);
}
