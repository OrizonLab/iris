// Faux validateur officiel de la facture électronique (lot FE-3c-2 ; #1146 : précisions v1 de FE-3c, § « Tests » : « API sur
// PostgreSQL avec un faux service HTTP dans le test » ; précisions v2, N4 : « les tests serveur et les parcours E2E qui activent
// le réglage joignent un faux validateur »).
//
// Ce fichier n'est pas un fichier de tests (pas de suffixe « .test.mjs ») : le lanceur (run.mjs) ne l'exécute pas.
//
// Il imite le service `efacture-validateur` (scripts/efacture/ValiderFactures.java --service, lot FE-3c-1) sur la boucle
// locale : GET /sante rend 200 { etat: 'pret', referentiels } ; POST /valider rend { valide, erreurs, avertissements,
// referentiels }, chaque erreur portant { regle, source, message, variante }. Les référentiels annoncés sont ceux du vrai
// service (REFERENTIELS_SERVICE de scripts/efacture/valider-factures.mjs), que le serveur d'Iris exige à l'identique
// (REFERENTIELS_VALIDATEUR de src/domaines/factures/validateurOfficiel.ts, P-1152-3).
//
// Deux usages :
//  - module : `demarrerValidateurFactice()` le démarre dans le processus du test, sur un port libre tiré par le système.
//    Sa réponse se règle en cours de test : `regler(c)` (toutes les réponses suivantes), `enchainer(c1, c2, …)` (les
//    réponses suivantes, une chacune, puis le réglage durable), `selon(f)` (f({ corps, rang }) rend un comportement, ou
//    undefined pour le réglage durable). Comportement :
//      {}                                  valide (aucune erreur) ;
//      { erreurs: ['BR-CO-15', …] }        refus, une erreur par règle (une chaîne, ou un objet recopié tel quel) ;
//      { valide, erreurs }                 `valide` explicite : réponse incohérente possible (valide avec erreurs, refus sans
//                                          erreur) ;
//      { referentiels: '…' }               autres référentiels annoncés ;
//      { statut: 500 }                     autre statut (413 : « document de plus de 10 Mo », comme le service) ;
//      { statut: 307, location: '…' }      redirection vers `location` ;
//      { corps: '…', type: '…' }           corps brut (illisible), statut 200 sauf `statut` ;
//      { json: valeur }                    corps JSON quelconque (réponse incomplète), statut 200 sauf `statut` ;
//      { lenteurMs: n }                    réponse retardée de n ms (le corps reçu est lu d'abord) ;
//      { coupure: true }                   connexion coupée sans réponse.
//    Il relève chaque appel (`appels` : méthode, chemin, type du contenu, corps reçu, en texte) et le plus grand nombre de
//    requêtes POST /valider en cours à la fois (`maxSimultanes`) ; `reinitialiser()` le remet à « valide » et vide ces
//    relevés. `brancherValidateurFactice()` le démarre dans un `before` du bloc appelant, pose
//    EFACTURE_VALIDATEUR_URL sur lui et retire EFACTURE_VALIDATEUR_DELAI_MS (délai par défaut), puis les remet dans leur
//    état d'avant et l'arrête dans un `after` : le banc de aides/facture-echeance.mjs et les fichiers à base propre qui
//    activent le contrôle de la facture électronique sans éprouver le validateur émettent ainsi comme avant le lot.
//  - script : `node tests/aides/validateur-factice.mjs --port <port>` (depuis server/) le lance sur 127.0.0.1:<port>,
//    toujours « valide » (parcours Playwright, client/playwright.config.ts) ; SIGTERM ou SIGINT l'arrête.
import { createServer } from 'node:http';
import { after, before } from 'node:test';
import { pathToFileURL } from 'node:url';
import { REFERENTIELS_SERVICE } from '../../scripts/efacture/valider-factures.mjs';

export const REFERENTIELS_FACTICES = REFERENTIELS_SERVICE;
const NOMS_ENVIRONNEMENT = ['EFACTURE_VALIDATEUR_URL', 'EFACTURE_VALIDATEUR_DELAI_MS'];

// Erreur au format du service : une chaîne devient { regle, source, message, variante } ; un objet est recopié tel quel
// (règle absente, non textuelle ou porteuse de caractères refusés : assainissement éprouvé par les tests du lot).
const erreurDe = (e) => (typeof e === 'string' ? { regle: e, source: 'TEST-FACTICE', message: `[${e}] TEST règle en échec`, variante: 'fichier' } : e);

function reponseDe(comportement) {
  const c = comportement ?? {};
  if ('json' in c) return { statut: c.statut ?? 200, type: 'application/json; charset=utf-8', texte: JSON.stringify(c.json) };
  if ('corps' in c) return { statut: c.statut ?? 200, type: c.type ?? 'application/json; charset=utf-8', texte: String(c.corps) };
  if (c.statut === 413) return { statut: 413, type: 'application/json; charset=utf-8', texte: JSON.stringify({ erreur: 'document de plus de 10 Mo' }) };
  if (c.statut !== undefined && c.statut !== 200) {
    return { statut: c.statut, type: 'application/json; charset=utf-8', texte: JSON.stringify({ erreur: 'TEST réponse du faux validateur' }), ...(c.location ? { location: c.location } : {}) };
  }
  const erreurs = (c.erreurs ?? []).map(erreurDe);
  const valide = 'valide' in c ? c.valide : erreurs.length === 0;
  return {
    statut: 200,
    type: 'application/json; charset=utf-8',
    texte: JSON.stringify({ valide, erreurs, avertissements: [], referentiels: c.referentiels ?? REFERENTIELS_FACTICES }),
  };
}

// Contrôleur créé sans écouter ; `demarrer(port)` ouvre le serveur sur 127.0.0.1.
export function creerValidateurFactice() {
  let durable = {};
  let file = [];
  let regle = null;
  let rang = 0;
  let enCours = 0;
  let maxSimultanes = 0;
  const appels = [];
  const minuteries = new Set();
  let serveur = null;

  const v = {
    port: null, base: null, url: null,
    get appels() { return appels.slice(); },
    get maxSimultanes() { return maxSimultanes; },
    get nombreAppels() { return appels.filter((a) => a.methode === 'POST' && a.chemin === '/valider').length; },
    // Corps reçus par POST /valider, dans l'ordre.
    get corpsRecus() { return appels.filter((a) => a.methode === 'POST' && a.chemin === '/valider').map((a) => a.corps); },
    regler(comportement = {}) { durable = comportement; file = []; regle = null; return v; },
    enchainer(...comportements) { file = comportements.slice(); return v; },
    selon(fonction) { regle = fonction; return v; },
    reinitialiser() { durable = {}; file = []; regle = null; rang = 0; maxSimultanes = 0; appels.length = 0; return v; },
    async demarrer(port = 0) {
      serveur = createServer((req, res) => {
        const morceaux = [];
        req.on('data', (m) => morceaux.push(m));
        req.on('error', () => {});
        res.on('error', () => {});
        req.on('end', () => {
          const corps = Buffer.concat(morceaux).toString('utf8');
          const chemin = new URL(req.url, 'http://127.0.0.1').pathname;
          appels.push({ methode: req.method, chemin, type: req.headers['content-type'] ?? null, corps });
          if (chemin === '/sante' && req.method === 'GET') {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ etat: 'pret', referentiels: REFERENTIELS_FACTICES }));
            return;
          }
          if (chemin !== '/valider' || req.method !== 'POST') {
            res.writeHead(chemin === '/valider' || chemin === '/sante' ? 405 : 404, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ erreur: chemin === '/valider' || chemin === '/sante' ? 'méthode non admise' : 'introuvable' }));
            return;
          }
          rang += 1;
          enCours += 1;
          maxSimultanes = Math.max(maxSimultanes, enCours);
          let fini = false;
          const terminer = () => { if (!fini) { fini = true; enCours -= 1; } };
          res.on('close', terminer);
          const choisi = (regle ? regle({ corps, rang }) : undefined) ?? (file.length ? file.shift() : durable);
          const repondre = () => {
            if (choisi?.coupure) { terminer(); req.socket.destroy(); return; }
            const r = reponseDe(choisi);
            if (res.destroyed || res.writableEnded) { terminer(); return; }
            res.writeHead(r.statut, { 'Content-Type': r.type, ...(r.location ? { Location: r.location } : {}) });
            res.end(r.texte, terminer);
          };
          if (choisi?.lenteurMs) {
            const m = setTimeout(() => { minuteries.delete(m); repondre(); }, choisi.lenteurMs);
            minuteries.add(m);
          } else {
            repondre();
          }
        });
      });
      await new Promise((resoudre, rejeter) => {
        serveur.once('error', rejeter);
        serveur.listen(port, '127.0.0.1', () => { serveur.off('error', rejeter); resoudre(); });
      });
      v.port = serveur.address().port;
      v.base = `http://127.0.0.1:${v.port}`;
      v.url = `${v.base}/valider`;
      return v;
    },
    async fermer() {
      for (const m of minuteries) clearTimeout(m);
      minuteries.clear();
      if (!serveur) return;
      const s = serveur;
      serveur = null;
      await new Promise((resoudre) => {
        s.close(() => resoudre());
        s.closeAllConnections?.();
      });
    },
  };
  return v;
}

export async function demarrerValidateurFactice({ port = 0 } = {}) {
  return creerValidateurFactice().demarrer(port);
}

// Faux validateur « valide » branché pour le bloc appelant (voir l'en-tête) : rend le contrôleur, démarré par le `before`.
export function brancherValidateurFactice() {
  const v = creerValidateurFactice();
  const avant = {};
  before(async () => {
    await v.demarrer();
    for (const nom of NOMS_ENVIRONNEMENT) avant[nom] = process.env[nom];
    process.env.EFACTURE_VALIDATEUR_URL = v.url;
    delete process.env.EFACTURE_VALIDATEUR_DELAI_MS;
  });
  after(async () => {
    for (const nom of NOMS_ENVIRONNEMENT) { if (avant[nom] === undefined) delete process.env[nom]; else process.env[nom] = avant[nom]; }
    await v.fermer();
  });
  return v;
}

// --- Script : node tests/aides/validateur-factice.mjs --port <port> ---
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--port');
  const valeur = i >= 0 ? args[i + 1] : undefined;
  if (!valeur || !/^[1-9][0-9]{0,4}$/.test(valeur) || Number(valeur) > 65535) {
    console.error('Usage : node tests/aides/validateur-factice.mjs --port <port de 1 à 65535>');
    process.exit(1);
  }
  const v = await demarrerValidateurFactice({ port: Number(valeur) });
  console.log(`Validateur factice de la facture électronique prêt : ${v.url} (toujours valide ; référentiels ${REFERENTIELS_FACTICES})`);
  const arreter = () => { v.fermer().finally(() => process.exit(0)); };
  process.on('SIGTERM', arreter);
  process.on('SIGINT', arreter);
}
