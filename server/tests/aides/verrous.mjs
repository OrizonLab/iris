// Aides communes des tests de verrou (lot « Tests instables et tests de suivi », amendement C2 du contrôle de cohérence
// du 01-12-2026 ; #291, #305 point 3, #447, #505, #584, #758 N6). Ce fichier n'est pas un fichier de tests (pas de
// suffixe « .test.mjs ») : le lanceur (run.mjs) ne l'exécute pas.
//
// Cause commune des tests de verrou instables sous charge (C2) :
//   (i)   `node --test` exécute tous les fichiers à la fois, plusieurs sur la même base : un compteur large
//         (`wait_event_type = 'Lock'` sur toute la base) compte les attentes des autres fichiers, et des attentes de la
//         même application sans lien avec le verrou du test (dernière utilisation d'une clé d'intégration, par exemple) ;
//   (ii)  le pid de la transaction qui tient le verrou était publié avant la prise du verrou : la requête testée pouvait
//         passer avant lui ;
//   (iii) les attentes étaient bornées par un nombre de tours, dont la durée s'allonge sous charge.
// Méthode : la transaction qui tient le verrou publie son pid une fois le verrou pris et ses écritures faites
// (`tenirVerrou`) ; le test compte l'arbre de blocage de cette transaction (`arbreDeBlocage`), et non toutes les attentes
// de la base ; les attentes sont bornées par une durée (`ECHEANCE_VERROU_MS`) ; l'attente du pid échoue, avec un message,
// si la transaction qui tient le verrou échoue avant de le publier, au lieu de tourner sans fin (#758 N6).

// Échéance des attentes (#447 : « une échéance en temps, par exemple 30 s »). Elle ne borne qu'un échec : un test qui
// passe n'attend que le temps de voir la requête bloquée.
export const ECHEANCE_VERROU_MS = 30_000;
const PAUSE_MS = 20;

const pause = (ms) => new Promise((resoudre) => setTimeout(resoudre, ms));

// Une lecture d'une ligne, par un client Prisma (`$queryRawUnsafe`) ou par un client `pg` (`query`).
async function lireLigne(base, sql, parametres) {
  if (typeof base?.$queryRawUnsafe === 'function') return (await base.$queryRawUnsafe(sql, ...parametres))[0];
  if (typeof base?.query === 'function') return (await base.query(sql, parametres)).rows[0];
  throw new TypeError('arbreDeBlocage : un client Prisma ou un client pg est attendu');
}

// Arbre de blocage de la transaction `pid` (inventaire du contrôle de cohérence, requête récursive sur
// `pg_blocking_pids`) : les sessions qu'elle bloque directement, puis celles que bloquent ces sessions, et ainsi de suite.
// Une seconde requête qui attend la même ligne n'est pas bloquée par la transaction qui la tient, mais par la première
// requête en attente, qui détient le verrou de file de la ligne (« tuple ») : elle n'est comptée que par l'arbre, ce qui
// interdisait jusqu'ici de filtrer par pid les attentes à deux requêtes (#505, commentaire 4). Seules les sessions qui
// attendent un verrou (`wait_event_type = 'Lock'`) peuvent avoir un bloqueur : ce filtre ne retire rien à l'arbre, il
// évite d'appeler `pg_blocking_pids` sur chaque session de l'instance. `pg_stat_activity` couvre toutes les bases : une
// session d'une autre base ne peut pas attendre un verrou de celle-ci.
// `requete` (expression rationnelle POSIX) ne compte que les sessions de l'arbre dont la requête en cours y répond
// (#291, point 2 : verrou attendu par une requête `FOR UPDATE` ou `FOR NO KEY UPDATE` de la ligne, et non `FOR SHARE`).
export async function arbreDeBlocage(base, pid, { requete = null } = {}) {
  const arbre = `WITH RECURSIVE arbre(pid) AS (
    SELECT $1::int
    UNION
    SELECT a.pid FROM pg_stat_activity a JOIN arbre ON arbre.pid = ANY(pg_blocking_pids(a.pid)) WHERE a.wait_event_type = 'Lock'
  )`;
  const ligne = requete === null
    ? await lireLigne(base, `${arbre} SELECT (count(*) - 1)::int AS n FROM arbre`, [pid])
    : await lireLigne(base, `${arbre} SELECT count(*)::int AS n FROM arbre JOIN pg_stat_activity s ON s.pid = arbre.pid WHERE arbre.pid <> $1::int AND s.query ~ $2`, [pid, requete]);
  return Number(ligne.n);
}

// Attend qu'au moins `auMoins` sessions soient dans l'arbre de blocage de `pid`. Rend vrai dès qu'elles y sont ; faux si
// `fini()` devient vrai avant (la requête a répondu sans attendre : le test le dit par son propre message), ou à
// l'échéance. Le test garde son assertion et son message.
export async function attendreArbre(base, pid, { auMoins = 1, fini = () => false, echeanceMs = ECHEANCE_VERROU_MS, requete = null } = {}) {
  const limite = Date.now() + echeanceMs;
  for (;;) {
    if (fini()) return false;
    if (await arbreDeBlocage(base, pid, { requete }) >= auMoins) return true;
    if (Date.now() >= limite) return false;
    await pause(PAUSE_MS);
  }
}

// #758 N6 : attend la valeur publiée par la transaction qui tient le verrou, en course avec l'échec de cette transaction
// et une échéance. Rend la valeur publiée ; sinon lève une erreur qui dit pourquoi (transaction échouée avant de publier,
// terminée sans publier, ou échéance), au lieu de tourner sans fin.
export async function attendrePublication(publiee, transaction, { echeanceMs = ECHEANCE_VERROU_MS, contexte = 'transaction qui tient le verrou' } = {}) {
  let minuterie;
  const echeance = new Promise((_, rejeter) => {
    minuterie = setTimeout(() => rejeter(new Error(`${contexte} : aucun pid publié après ${echeanceMs} ms`)), echeanceMs);
  });
  const echec = Promise.resolve(transaction).then(
    () => { throw new Error(`${contexte} : la transaction s’est terminée sans publier son pid`); },
    (erreur) => { throw new Error(`${contexte} : la transaction a échoué avant de publier son pid (${erreur?.message ?? erreur})`, { cause: erreur }); },
  );
  // La course tranchée, l'issue ultérieure de la transaction n'est plus une erreur de cette attente.
  echec.catch(() => {});
  try {
    return await Promise.race([publiee, echec, echeance]);
  } finally {
    clearTimeout(minuterie);
  }
}

// Transaction de test qui tient un verrou jusqu'à son relâchement. `travail(tx)` prend le verrou et fait les écritures
// concurrentes ; le pid n'est publié qu'ensuite (C2, ii), si bien que la requête testée, lancée après `tenirVerrou`, part
// forcément après le verrou. Rend `{ pid, valeur, liberer, fin }` : `valeur` est ce que rend `travail`, `liberer()` laisse
// la transaction se valider, `fin` est sa promesse. Le délai de la transaction (`timeout`) dépasse l'échéance des attentes.
export async function tenirVerrou(prisma, travail, { timeout = ECHEANCE_VERROU_MS + 10_000, echeanceMs = ECHEANCE_VERROU_MS, contexte } = {}) {
  let liberer;
  const retenue = new Promise((resoudre) => { liberer = resoudre; });
  let publier;
  const publiee = new Promise((resoudre) => { publier = resoudre; });
  // Pid de la session, lu avant le travail pour la seule annulation ci-dessous : le signal reste la publication, après le
  // verrou (C2, ii).
  let pidSession = null;
  let terminee = false;
  const fin = prisma.$transaction(async (tx) => {
    [{ pid: pidSession }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
    const valeur = await travail(tx);
    publier({ pid: pidSession, valeur });
    await retenue;
  }, { timeout });
  fin.then(() => { terminee = true; }, () => { terminee = true; });
  try {
    const { pid, valeur } = await attendrePublication(publiee, fin, { echeanceMs, contexte });
    return { pid, valeur, liberer, fin };
  } catch (erreur) {
    liberer();
    // Échéance : une transaction retenue par un autre verrou avant de publier ne se termine qu'avec lui (le délai de Prisma
    // n'annule pas la requête en cours) ; sa requête est annulée, pour que le test échoue avec le message d'attendrePublication
    // au lieu de rester suspendu (N4 de l'audit des droits de #761).
    if (!terminee && pidSession !== null) await prisma.$queryRaw`SELECT pg_cancel_backend(${pidSession}::int)`.catch(() => undefined);
    await fin.catch(() => undefined);
    throw erreur;
  }
}
