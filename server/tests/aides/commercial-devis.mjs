// Aide des fichiers de tests écrits avant le sous-lot I-1c du lot (i) (commercial du devis ; réponses de Nelson du 27-12-2026 à
// I-1c, « Oui, obligatoire pour signer », et à Q-I-13, « Le commercial, lui-même seulement » ; issue #1080).
//
// Depuis I-1c, la signature d'un devis sans commercial est refusée (409 par l'API, puis garde en base
// exiger_commercial_devis_signe sur DevisSignature) tant que le réglage de la société
// ParametresRemuneration.commercialObligatoireDevis est activé, sa valeur par défaut, et qu'un commercial actif existe. Les
// fichiers écrits avant le lot signent des devis sans commercial alors que leurs comptes de test comptent des commerciaux : ils
// désactivent ce réglage une fois, dans leur préparation, ce qui rend le comportement d'avant le lot (consigne de Claude Code du
// 27-12-2026 au rédacteur des tests : la méthode la moins coûteuse sans affaiblir le contrôle ; aucun d'eux ne porte sur I-1c).
// Les règles du lot, réglage activé, sont prouvées par commercial-devis.test.mjs, sur sa propre base : aucun fichier ne réactive
// le réglage sur la base partagée (api.test.mjs), où plusieurs fichiers tournent en même temps.
//
// Écrit en SQL direct, et non par PUT /api/plans-commerciaux/reglages : la préparation ne laisse aucune entrée au journal
// d'administration, que des tests comptent, et ne touche ni au fait générateur ni au jour de coupure. La ligne singleton est
// posée par la migration 20260904210000_parametres_remuneration ; si elle manquait, elle est créée avec ses valeurs par défaut
// (comme assurerReglagesRemuneration, plansCommerciaux/routes.ts ; les barèmes de la ligne sont retirés de la base par la
// migration 20261229080000_retrait_regles_generales_remuneration, lot (i)). La valeur relue est vérifiée.
//
// Ce fichier n'est pas un fichier de tests (pas de suffixe « .test.mjs ») : le lanceur (run.mjs) ne l'exécute pas.
import assert from 'node:assert/strict';

const DESACTIVATION = `INSERT INTO "ParametresRemuneration" ("id", "commercialObligatoireDevis", "updatedAt")
  VALUES ('singleton', false, CURRENT_TIMESTAMP)
  ON CONFLICT ("id") DO UPDATE SET "commercialObligatoireDevis" = false`;
const LECTURE = `SELECT "commercialObligatoireDevis" AS "valeur" FROM "ParametresRemuneration" WHERE "id" = 'singleton'`;

// `db` : un client Prisma (méthodes $executeRawUnsafe et $queryRawUnsafe) ou un client ou une réserve pg (méthode query).
export async function desactiverCommercialObligatoireDevis(db) {
  let lignes;
  if (typeof db?.$executeRawUnsafe === 'function') {
    await db.$executeRawUnsafe(DESACTIVATION);
    lignes = await db.$queryRawUnsafe(LECTURE);
  } else if (typeof db?.query === 'function') {
    await db.query(DESACTIVATION);
    lignes = (await db.query(LECTURE)).rows;
  } else {
    throw new Error('desactiverCommercialObligatoireDevis : client Prisma ou pg attendu.');
  }
  assert.deepEqual(lignes, [{ valeur: false }], 'réglage « commercial obligatoire pour signer un devis » désactivé pour ce fichier (sous-lot I-1c)');
}
